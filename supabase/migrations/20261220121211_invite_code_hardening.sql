-- Código de convite mais difícil de chutar (auditoria de segurança de
-- dezembro de 2026, achados médios 2, 5, 7 e 8).
--
-- 1. O código passa de 6 para 8 símbolos do mesmo alfabeto de 32 (sem 0/O e
--    1/I): de 2^30 para 2^40 combinações. O limite de erros continua por conta
--    (max_join_attempts por hora), e com muitas contas o chute em paralelo
--    acertava, numa casa qualquer, mil vezes mais do que agora. Todos os
--    códigos de agora são trocados: um código de 6 deixaria a casa no risco de
--    antes até o dono trocá-lo à mão. Convites mandados antes desta migração
--    deixam de valer (quem convidou manda o novo).
--
-- 2. Tirar um morador (remove_member) troca o código da casa na mesma
--    transação: quem foi tirado leu o código enquanto morava lá e voltava na
--    hora com ele.
--
-- 3. join_household passa a devolver jsonb (a casa, ou nulo para o código
--    errado) em vez do registro da casa. Com o registro, quem chama podia pôr
--    um filtro na URL (?id=not.is.null) e pedir um objeto só
--    (Accept: application/vnd.pgrst.object+json): o código errado viraria
--    zero linhas, o PostgREST responderia 406 e desfaria a transação, e com
--    ela a contagem do erro em join_attempts. Era chute sem limite. Um valor
--    escalar é sempre uma linha: não há filtro que o tire, e o erro conta.
--    O app lê `data?.id` nos dois formatos (src/data/household.ts e
--    src/app/bem-vindo.tsx), então os apps instalados seguem funcionando.

create or replace function public.generate_invite_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- sem 0/O, 1/I
  -- Bytes de um uuid v4 cujos 5 bits de baixo são todos aleatórios: o 6 leva
  -- a versão (0100 xxxx, o bit 4 é sempre 0) e fica de fora; o 8 leva a
  -- variante só nos 2 bits de cima.
  positions constant int[] := array[0, 1, 2, 3, 4, 5, 7, 8];
  random_bytes bytea;
  code text;
begin
  loop
    -- 32 símbolos dividem 256 exatamente: sem viés no módulo.
    random_bytes := uuid_send(gen_random_uuid());
    code := '';
    for i in 1..8 loop
      code := code || substr(alphabet, 1 + get_byte(random_bytes, positions[i]) % 32, 1);
    end loop;
    exit when not exists (select 1 from public.households h where h.invite_code = code);
  end loop;
  return code;
end;
$$;
revoke execute on function public.generate_invite_code() from public, anon, authenticated;

-- Os códigos de 6 de hoje saem todos.
update public.households set invite_code = public.generate_invite_code();

drop function public.join_household(text, text);

create function public.join_household(p_invite_code text, p_display_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  h public.households;
  attempts public.join_attempts;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('households:' || auth.uid()::text, 0));

  select * into attempts from public.join_attempts a where a.user_id = auth.uid() for update;
  if found and attempts.failed >= public.max_join_attempts() and attempts.window_started_at > now() - interval '1 hour' then
    raise exception 'too many invite attempts' using errcode = 'NK004';
  end if;

  -- FOR UPDATE: quem chega com o código antigo enquanto o dono o troca
  -- (regenerate_invite_code, remove_member) espera a troca e, aí, não acha mais a casa.
  select * into h from public.households where invite_code = upper(trim(p_invite_code)) for update;
  if not found then
    insert into public.join_attempts as a (user_id, failed, window_started_at)
    values (auth.uid(), 1, now())
    on conflict (user_id) do update
      set failed = case when a.window_started_at > now() - interval '1 hour' then a.failed + 1 else 1 end,
          window_started_at = case when a.window_started_at > now() - interval '1 hour' then a.window_started_at else now() end;
    -- Nulo escalar: uma linha para o PostgREST, que filtro nenhum tira (ver o topo).
    return null;
  end if;
  if exists (select 1 from public.household_members m where m.user_id = auth.uid() and m.household_id = h.id) then
    raise exception 'already a member of this household' using errcode = '23505';
  end if;
  if (select count(*) from public.household_members m where m.user_id = auth.uid()) >= public.max_households_per_user() then
    raise exception 'household limit reached' using errcode = 'NK002';
  end if;

  insert into public.household_members (household_id, user_id, display_name, role, selected_at)
  values (h.id, auth.uid(), trim(p_display_name), 'member', now());
  -- Entrar não zera os erros: senão bastaria entrar numa casa conhecida (e
  -- sair) a cada nove erros para tentar sem parar.

  return to_jsonb(h);
end;
$$;
revoke execute on function public.join_household(text, text) from public, anon;
grant execute on function public.join_household(text, text) to authenticated;

create or replace function public.remove_member(p_household_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_household_owner(p_household_id);
  if p_user_id = auth.uid() then
    raise exception 'use leave_household to leave' using errcode = '22023';
  end if;
  delete from public.household_members m where m.household_id = p_household_id and m.user_id = p_user_id;
  if not found then
    raise exception 'user does not belong to this household' using errcode = 'P0002';
  end if;
  -- Quem foi tirado sabe o código: ele muda já, senão a pessoa voltava na hora.
  -- Os moradores que ficam veem o código novo em Configurações.
  update public.households h set invite_code = public.generate_invite_code() where h.id = p_household_id;
  -- A sessão dele que estava nesta casa cai para a primeira casa que ainda tem.
  delete from public.household_sessions s where s.household_id = p_household_id and s.user_id = p_user_id;
  -- Os avisos desta casa agendados nos navegadores dele não tocam mais. Os
  -- de antes de o aviso levar a casa (sem householdId) são atribuídos pelo
  -- remédio ou pela conta, documento, tarefa, consulta ou vacina a que se
  -- referem; os de outras casas ficam. O que não dá para atribuir (o aviso
  -- do clima, que não aponta para registro nenhum, ou um aviso cujo registro
  -- já foi apagado) pode ser desta casa: sai também, e o app refaz o que
  -- ainda vale, já marcado, na próxima vez que abre nesse navegador.
  delete from public.push_schedule p
    using public.push_subscriptions s
    where p.subscription_id = s.id and s.user_id = p_user_id
      and (
        public.reminder_household(p.data) = p_household_id
        or (p.data ->> 'householdId' is null and public.reminder_household(p.data) is null)
      );
end;
$$;
revoke execute on function public.remove_member(uuid, uuid) from public, anon;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
