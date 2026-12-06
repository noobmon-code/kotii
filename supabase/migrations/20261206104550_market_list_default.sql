-- A lista de mercado padrão da casa. Até aqui, "a lista de mercado" (o atalho "Lista de mercado" do Hoje, "Acho que
-- acabou", a despensa, o Nuke, o Escanear, o cardápio, "Gás, água e ração", os prazos de troca e o começo) era a
-- aberta criada por último: quem criava uma lista para o churrasco mudava, sem saber, para onde ia tudo isso.
-- Decisão do dono (2026-12-05): a casa tem uma lista padrão, que qualquer morador troca pelo menu da lista; sem
-- escolha (as casas de hoje, ou a padrão arquivada), a primeira que o app usar (a única aberta, ou a mais recente)
-- fica sendo a padrão e não muda quando alguém cria outra lista.
--
-- household_market_list guarda a escolha, uma linha por casa. A FK é só para a lista (com a casa junto, a composta de
-- sempre): a lista apagada leva a linha, e a casa apagada também, pelas listas. Sem FK direta para households, apagar
-- a casa (o último morador saindo) só chega aqui depois de travar a lista, na mesma ordem do arquivar abaixo (lista,
-- depois esta linha), e os dois não se cruzam.
--
-- O app pode chegar antes desta migração: sem a tabela, as listas não dizem qual é a padrão, o menu não oferece a
-- escolha e tudo segue indo para a aberta mais recente, como antes. Nenhum código NK novo.

-- =============================================================================
-- 1. A escolha da casa
-- =============================================================================
create table public.household_market_list (
  household_id uuid primary key default public.current_household_id(),
  list_id uuid not null,
  foreign key (list_id, household_id) references public.shopping_lists (id, household_id) on delete cascade
);

-- Privilégios explícitos (desde 30/10/2026 a tabela nova não ganha os do padrão). Sem delete: a escolha só muda.
revoke all on public.household_market_list from anon, authenticated;
grant select, insert, update on public.household_market_list to authenticated;
grant all on public.household_market_list to service_role;

alter table public.household_market_list enable row level security;
create policy "household members manage household_market_list" on public.household_market_list
  for all to authenticated
  using (household_id = (select public.current_household_id()))
  with check (household_id = (select public.current_household_id()));

-- Só uma lista de mercado é a padrão (a de farmácia e a "outros" têm outros caminhos). Quem conta é a gravação: a
-- lista que depois mudasse de tipo (o app não muda) só deixa de valer em open_market_list, que pede kind 'mercado'.
create function public.household_market_list_is_market()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.shopping_lists l
     where l.id = new.list_id and l.household_id = new.household_id and l.kind = 'mercado'
  ) then
    raise exception 'a lista padrão da casa é uma lista de mercado' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function public.household_market_list_is_market() from public, anon, authenticated;

create trigger household_market_list_is_market
  before insert or update on public.household_market_list
  for each row execute function public.household_market_list_is_market();

-- As casas de hoje: a lista que o atalho abria (a aberta mais recente) passa a ser a padrão, que é o que a primeira
-- vez sem escolha faria (open_market_list, abaixo). Quem queria outra troca pelo menu da lista.
insert into public.household_market_list (household_id, list_id)
select distinct on (l.household_id) l.household_id, l.id
  from public.shopping_lists l
 where l.kind = 'mercado' and l.archived_at is null
 order by l.household_id, l.created_at desc, l.id;

-- =============================================================================
-- 2. A lista de mercado da casa
-- =============================================================================
-- A padrão, se ainda está aberta. Sem ela, a aberta mais recente, ou uma nova; e a que sair daqui passa a ser a
-- padrão: a próxima lista criada não muda mais para onde as coisas vão. A trava por casa de sempre: duas pessoas ao
-- mesmo tempo não criam duas "Mercado", e a escolha feita pelo menu (set_market_list_default, com a mesma trava)
-- não é desfeita por esta.
create or replace function public.open_market_list(p_name text default 'Mercado')
returns table (id uuid, name text)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  hid uuid := public.current_household_id();
  chosen uuid;
begin
  if hid is null then
    raise exception 'sem casa' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('open_market_list:' || hid::text, 0));
  return query
    select l.id, l.name
      from public.household_market_list d
      join public.shopping_lists l on l.id = d.list_id and l.household_id = d.household_id
     where d.household_id = hid and l.kind = 'mercado' and l.archived_at is null;
  if found then
    return;
  end if;
  select l.id into chosen
    from public.shopping_lists l
   where l.household_id = hid and l.kind = 'mercado' and l.archived_at is null
   order by l.created_at desc, l.id
   limit 1;
  if chosen is null then
    insert into public.shopping_lists as l (name, kind)
    values (coalesce(nullif(trim(p_name), ''), 'Mercado'), 'mercado')
    returning l.id into chosen;
  end if;
  insert into public.household_market_list as d (household_id, list_id)
  values (hid, chosen)
  on conflict (household_id) do update set list_id = excluded.list_id;
  return query select l.id, l.name from public.shopping_lists l where l.id = chosen;
end;
$$;

-- =============================================================================
-- 3. "Usar como lista padrão"
-- =============================================================================
-- A lista precisa ser de mercado, desta casa e estar aberta; senão P0002 (a de outra casa também: não se sabe dela).
create function public.set_market_list_default(p_list_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  hid uuid := public.current_household_id();
begin
  if hid is null then
    raise exception 'sem casa' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('open_market_list:' || hid::text, 0));
  if not exists (
    select 1 from public.shopping_lists l
     where l.id = p_list_id and l.household_id = hid and l.kind = 'mercado' and l.archived_at is null
  ) then
    raise exception 'list not open' using errcode = 'P0002';
  end if;
  insert into public.household_market_list as d (household_id, list_id)
  values (hid, p_list_id)
  on conflict (household_id) do update set list_id = excluded.list_id;
end;
$$;
revoke execute on function public.set_market_list_default(uuid) from public, anon;
grant execute on function public.set_market_list_default(uuid) to authenticated;

-- =============================================================================
-- 4. A padrão arquivada
-- =============================================================================
-- Arquivar a padrão passa a escolha, na hora, para a aberta mais recente das outras de mercado: uma lista criada
-- depois disso não a toma. Sem outra aberta, a escolha fica na arquivada, e reabri-la a traz de volta como padrão
-- (open_market_list só a usa aberta). Arquivar é um update do app, também dos instalados antes desta migração.
--
-- Sem a trava por casa: quem arquiva já trava a lista, e esperar a trava aqui cruzaria com open_market_list, que a
-- segura e espera esta linha. Com set_market_list_default ao mesmo tempo, o update abaixo confere de novo
-- `list_id = new.id` depois de esperar: a escolha feita no meio fica. A trava da linha desta tabela vem depois da
-- lista, como no apagar da casa (ver o começo).
create function public.shopping_lists_move_market_default()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  next_id uuid;
begin
  if new.kind <> 'mercado' then
    return null;
  end if;
  select l.id into next_id
    from public.shopping_lists l
   where l.household_id = new.household_id and l.kind = 'mercado' and l.archived_at is null and l.id <> new.id
   order by l.created_at desc, l.id
   limit 1;
  if next_id is not null then
    update public.household_market_list d set list_id = next_id
     where d.household_id = new.household_id and d.list_id = new.id;
  end if;
  return null;
end;
$$;
revoke execute on function public.shopping_lists_move_market_default() from public, anon, authenticated;

create trigger shopping_lists_move_market_default
  after update of archived_at on public.shopping_lists
  for each row
  when (old.archived_at is null and new.archived_at is not null)
  execute function public.shopping_lists_move_market_default();
