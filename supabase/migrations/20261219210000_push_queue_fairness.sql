-- Fila dos avisos do navegador justa entre as contas (auditoria de segurança
-- de dezembro de 2026, achados médios 1, 4 e 6).
--
-- take_due_pushes pegava os 500 avisos vencidos mais antigos de todas as
-- contas, pela hora que o próprio navegador escreve. Uma conta podia encher
-- esse lote todo minuto: com avisos 'once' datados no passado (o lote os
-- apagava sem devolver nada, e a send-push parava ali), ou com avisos que
-- nunca chegam (endereço inventado, chave que não serve), que voltavam para a
-- cabeça da fila a cada minuto sem contar as tentativas. Os avisos das outras
-- casas (remédios, contas, o "indo ao mercado") não entravam e, passada uma
-- hora, saíam sem tocar.
--
-- Agora:
-- 1. Um aviso 'once' com a hora mais de uma hora no passado não entra na
--    agenda (o lote o apagaria sem enviar do mesmo jeito): a linha é
--    ignorada, sem erro, para não derrubar o resto do plano do app.
-- 2. Os vencidos há mais de uma hora saem (ou andam para a próxima vez) num
--    passo à parte, antes do lote, sem ocupar lugar nele.
-- 3. Cada conta tem no máximo max_pushes_per_account_run() avisos por lote; o
--    que passar disso sai no minuto seguinte. Encher o lote pede dezenas de
--    contas, e mesmo assim cada conta de verdade ainda tem a sua parte.
-- 4. Falha sem resposta definitiva conta tentativa (attempts) e espera mais a
--    cada vez (1, 2 minutos); na terceira, o aviso é dado por resolvido
--    (o 'once' sai, o repetido anda para a próxima vez). A send-push não muda.

alter table public.push_schedule add column if not exists attempts smallint not null default 0;

create function public.max_pushes_per_account_run()
returns int
language sql
immutable
set search_path = ''
as $$ select 25 $$;
revoke execute on function public.max_pushes_per_account_run() from public, anon, authenticated;

create function public.max_push_attempts()
returns int
language sql
immutable
set search_path = ''
as $$ select 3 $$;
revoke execute on function public.max_push_attempts() from public, anon, authenticated;

create or replace function public.push_schedule_prepare()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  tz text;
begin
  -- Já passou da hora em que ainda iria (take_due_pushes o apagaria sem enviar):
  -- não entra. Sem erro: o app grava o plano inteiro de uma vez.
  if new.repeat = 'once' and new.fire_at < now() - interval '1 hour' then
    return null;
  end if;
  select s.timezone into tz from public.push_subscriptions s where s.id = new.subscription_id;
  if (select count(*) from public.push_schedule p where p.subscription_id = new.subscription_id) >= public.max_push_schedule() then
    raise exception 'too many scheduled notifications' using errcode = 'NK003';
  end if;
  new.next_at := public.push_next_at(new.repeat, new.fire_at, new.hour, new.minute, new.weekday, coalesce(tz, 'America/Sao_Paulo'), now());
  new.attempts := 0;
  return new;
end;
$$;
revoke execute on function public.push_schedule_prepare() from public, anon, authenticated;

create or replace function public.take_due_pushes(p_now timestamptz default now())
returns table (
  push_id uuid,
  subscription_id uuid,
  endpoint text,
  p256dh text,
  auth_secret text,
  title text,
  body text,
  data jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Vencidos há mais de uma hora (o envio ficou parado): não vão mais. Fora do
  -- lote, para não tomar o lugar de quem ainda está na hora. Até 5000 por vez
  -- (cada conta tem no máximo 10 navegadores de 200 avisos).
  delete from public.push_schedule p
   where p.id in (
     select q.id from public.push_schedule q
      where q.repeat = 'once' and q.next_at <= p_now - interval '1 hour'
      order by q.next_at
      limit 5000
      for update skip locked
   );
  update public.push_schedule p
     set next_at = public.push_next_at(p.repeat, p.fire_at, p.hour, p.minute, p.weekday, s.timezone, p_now),
         claimed_at = null,
         attempts = 0
    from public.push_subscriptions s
   where s.id = p.subscription_id
     and p.id in (
       select q.id from public.push_schedule q
        where q.repeat <> 'once' and q.next_at <= p_now - interval '1 hour'
        order by q.next_at
        limit 5000
        for update skip locked
     );

  -- O lote: os mais antigos da última hora, com uma parte por conta.
  return query
  with ranked as (
    select p.id, p.next_at,
           row_number() over (partition by s.user_id order by p.next_at, p.id) as n
      from public.push_schedule p
      join public.push_subscriptions s on s.id = p.subscription_id
     where p.next_at <= p_now and p.next_at > p_now - interval '1 hour'
       and (p.claimed_at is null or p.claimed_at < p_now - interval '5 minutes')
  ),
  picked as (
    select p.id from public.push_schedule p
     where p.id in (
       select r.id from ranked r
        where r.n <= public.max_pushes_per_account_run()
        order by r.next_at, r.id
        limit 500
     )
     for update of p skip locked
  ),
  claimed as (
    update public.push_schedule p set claimed_at = p_now
      from picked
     where p.id = picked.id
    returning p.id, p.subscription_id, p.title, p.body, p.data, p.next_at
  )
  select c.id, c.subscription_id, s.endpoint, s.p256dh, s.auth, c.title, c.body, c.data
    from claimed c
    join public.push_subscriptions s on s.id = c.subscription_id
   order by c.next_at;
end;
$$;
revoke execute on function public.take_due_pushes(timestamptz) from public, anon, authenticated;
grant execute on function public.take_due_pushes(timestamptz) to service_role;

/**
 * Depois do envio: os entregues (ou recusados de vez) saem da agenda ou andam
 * para a próxima vez; os que falharam por um instante esperam e tentam de
 * novo, até max_push_attempts() vezes, e depois são dados por resolvidos.
 */
create or replace function public.finish_pushes(p_done uuid[], p_retry uuid[], p_now timestamptz default now())
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  exhausted uuid[];
begin
  -- Os que já tentaram o bastante: resolvidos, como se tivessem ido.
  select coalesce(array_agg(p.id), '{}') into exhausted
    from public.push_schedule p
   where p.id = any (coalesce(p_retry, '{}')) and p.attempts + 1 >= public.max_push_attempts();
  p_done := coalesce(p_done, '{}') || exhausted;

  delete from public.push_schedule p where p.id = any (p_done) and p.repeat = 'once';
  update public.push_schedule p
     set next_at = public.push_next_at(p.repeat, p.fire_at, p.hour, p.minute, p.weekday, s.timezone, p_now),
         claimed_at = null,
         attempts = 0
    from public.push_subscriptions s
   where p.id = any (p_done) and p.repeat <> 'once' and s.id = p.subscription_id;
  -- Os outros esperam 1 minuto, depois 2: saem do começo da fila.
  update public.push_schedule p
     set claimed_at = null,
         attempts = p.attempts + 1,
         next_at = greatest(p.next_at, p_now) + make_interval(mins => 1 << p.attempts)
   where p.id = any (coalesce(p_retry, '{}')) and not (p.id = any (exhausted));
end;
$$;
revoke execute on function public.finish_pushes(uuid[], uuid[], timestamptz) from public, anon, authenticated;
grant execute on function public.finish_pushes(uuid[], uuid[], timestamptz) to service_role;
