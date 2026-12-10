-- Painel do app: um número que vem de menos de 5 casas ou pessoas não sai mais da app_dashboard (decisão do dono de
-- 2026-12-08). Com a base pequena de hoje, "1 casa usa Exames", "2 pets", "1 pessoa no beta do consultor" ou "1 casa
-- perto do limite da IA" apontam para uma família conhecida. A regra é uma só e fica aqui no banco, para o JSON nunca
-- levar o número pequeno: um número sai quando é zero ou quando vem de pelo menos v_min (5) casas ou pessoas; senão
-- vai null, e o app escreve "menos de 5" (APP_MIN_COUNT em src/domain/appDashboard.ts, que um teste compara com o
-- v_min daqui). Zero continua zero.
--
-- Continuam exatos os totais da base: contas (total, novas em 7 e em 30 dias), casas (total, novas em 30 dias),
-- pessoas ativas em 1, 7 e 30 dias, as contas que voltariam a contar (criadas há mais de 7 dias, que é o total menos
-- as novas em 7 dias), as contas criadas por dia, os dias guardados (contas, ativas e casas de app_daily_stats) e os
-- limites da IA (são do app, não das casas).
--
-- Passam pela regra (o número entre parênteses é o grupo que precisa ter 5 ou mais para o número sair):
--   accounts.confirmed            contas com o e-mail confirmado (elas mesmas; a tela não mostra, e o total menos
--                                 elas, as que não confirmaram, também vai null quando é de 1 a 4: sem confirmar não
--                                 se entra numa casa, então elas seriam um piso para as sem casa)
--   accounts.in_household         contas em alguma casa: a base, mas a tela mostra "sem casa" = total menos estas,
--                                 então vai null quando as sem casa são de 1 a 4 (a diferença daria o número)
--   households.members            pessoas nas casas, uma vez por casa de cada uma: a tela não mostra, e ao lado dos
--                                 totais ela daria de volta três números pequenos, então vai null quando algum deles é
--                                 de 1 a 4: as sem casa (o total de contas menos ela, quando ninguém tem duas casas),
--                                 as casas com 2 ou mais pessoas (no máximo ela menos o total de casas: uma pessoa a
--                                 mais é uma casa só) e as casas a mais de quem tem mais de uma (ela menos as contas
--                                 em alguma casa)
--   retention.returned            contas que voltaram depois do primeiro dia (elas mesmas)
--   households.shared             casas com 2 ou mais pessoas (elas mesmas)
--   households.people_without_app fichas de pessoa sem o app (as casas que têm alguma: 6 crianças de 1 casa não saem)
--   households.pets               fichas de pet (as casas que têm algum)
--   daily[].ai                    o uso da IA acumulado no mês do dia, tipo por tipo (as casas que já tinham usado
--                                 aquele tipo naquele mês na hora da foto do dia, guardadas na própria foto, em
--                                 ai_month_households: as casas de agora em ai_usage incluiriam as que só usaram
--                                 depois, e o acumulado de um dia 1º de uma casa só sairia); dele sai a conta do Nuke
--                                 por dia. Um dia guardado antes desta migração não tem as casas e vai null
--   ai.months[]                   casas e usos de cada mês e tipo (as casas que usaram)
--   ai.near_limit[], at_limit[]   casas perto do limite e no limite, por tipo (elas mesmas)
--   features[]                    casas que já usaram, casas em 30 dias (elas mesmas) e registros em 30 dias (as
--                                 casas de 30 dias)
--   receipt_sources[]             notas confirmadas em 30 dias por origem (as casas de cada origem); quando uma origem
--                                 com notas fica escondida, todas as com notas ficam, porque as três somam as notas da
--                                 função "notas" e a diferença daria a escondida
--   platforms[], clients[]        pessoas por aparelho e por jeito de abrir (elas mesmas)
--   push                          pessoas com os avisos do navegador (elas mesmas) e navegadores inscritos (as pessoas)
--   terms[], beta[]               pessoas por versão aceita dos termos e por beta (elas mesmas)
--   shared_prices.rows            linhas dos preços compartilhados: a tabela não diz quem escreveu, então o grupo são
--                                 as casas que confirmaram, nas semanas que a base guarda, uma nota lida pelo app (QR
--                                 code ou foto), as únicas que escrevem nela. É um teto: uma nota de farmácia, com
--                                 remédio ou de um app sem a leitura do servidor não escreve, então as linhas podem
--                                 vir de menos casas. Aceito: as linhas mesmas são abertas a toda casa do estado
--                                 (a leitura aberta), e a contagem não diz de quem são
--
-- O que fica de fora da regra, de propósito: o complemento de um número que sai (o total menos ele) não é escondido.
-- "9 de 10 contas voltaram" diz que 1 não voltou; esconder os dois lados apagaria quase todo o painel com a base de
-- hoje, e o que esses complementos contam (quem não voltou, quem não aceitou os termos novos, as casas que não usaram
-- uma função) é da mesma natureza das pessoas ativas, que o dono decidiu deixar exatas. As exceções são "sem casa",
-- que é o número que a tela mostra, e os números que a tela não mostra (as contas confirmadas e as pessoas nas
-- casas): esconder estes não custa nada na tela, e eles dariam de volta as sem casa e as casas com 2 ou mais pessoas.
--
-- O mesmo vale para a diferença de dois números que saem: as mensagens com o Nuke de um dia são o acumulado do dia
-- menos o da véspera, e podem vir de uma casa só, como as pessoas ativas de um dia podem ser uma só. Contam usos, não
-- quem usou.
--
-- A ordem das linhas também não entrega o número: entre as escondidas, a ordem é a do nome.
--
-- A foto do dia (snapshot_app_stats) passa a guardar, ao lado do uso da IA somado, quantas casas tinham usado cada
-- tipo no mês até ali (app_daily_stats.ai_month_households); é esta leitura que esconde. O portão (is_app_admin,
-- 42501) e as permissões não mudam.

-- =============================================================================
-- A regra, numa peça só (sem permissão para o app: roda dentro de app_dashboard, como dono)
-- =============================================================================

-- O número, quando é zero ou quando vem de pelo menos p_min casas ou pessoas (p_from); senão null. p_from é o próprio
-- número quando ele conta casas ou pessoas, e o grupo de onde ele vem quando conta outra coisa (mensagens, registros,
-- fichas). Um número acima de zero de um grupo vazio (o uso de uma casa que já foi apagada) também não sai.
create or replace function public.app_shown_count(p_value bigint, p_from bigint, p_min integer)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case when p_value = 0 or p_from >= p_min then p_value end;
$$;

revoke execute on function public.app_shown_count(bigint, bigint, integer) from public, anon, authenticated;

-- =============================================================================
-- A foto do dia: também as casas que usaram cada tipo de IA no mês até ali
-- =============================================================================

-- '{}' nos dias guardados antes (e nos reconstruídos): sem as casas, o uso daquele dia não sai.
alter table public.app_daily_stats add column ai_month_households jsonb not null default '{}'::jsonb;

-- O corpo de 20261121013508, com ai_month_households: as casas com uso acima de zero de cada tipo no mês, com zero
-- nos tipos que ninguém usou, como ai_month.
create or replace function public.snapshot_app_stats()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_start timestamptz := v_today::timestamp at time zone 'America/Sao_Paulo';
  v_end timestamptz := (v_today + 1)::timestamp at time zone 'America/Sao_Paulo';
begin
  insert into public.app_daily_stats as s (day, accounts, active_users, households, ai_month, ai_month_households, backfilled, updated_at)
  values (
    v_today,
    (select count(*) from public.app_last_seen() l where l.created_at < v_end),
    (select count(*) from public.app_activity_users(v_start, v_end)),
    (select count(*) from public.households h where h.created_at < v_end),
    '{"chat": 0, "photo": 0, "menu": 0, "nfce": 0, "finance": 0, "product": 0}'::jsonb
      || coalesce(
        (select jsonb_object_agg(m.kind, m.uses)
         from (select u.kind, sum(u.count) as uses from public.ai_usage u where u.month = public.ai_month() group by u.kind) m),
        '{}'::jsonb
      ),
    '{"chat": 0, "photo": 0, "menu": 0, "nfce": 0, "finance": 0, "product": 0}'::jsonb
      || coalesce(
        (select jsonb_object_agg(m.kind, m.households)
         from (select u.kind, count(*) filter (where u.count > 0) as households
               from public.ai_usage u where u.month = public.ai_month() group by u.kind) m),
        '{}'::jsonb
      ),
    false,
    now()
  )
  on conflict (day) do update set
    accounts = excluded.accounts,
    active_users = greatest(s.active_users, excluded.active_users),
    households = excluded.households,
    ai_month = excluded.ai_month,
    ai_month_households = excluded.ai_month_households,
    backfilled = false,
    updated_at = now();

  -- O dia anterior também só sobe: a rodada das 0h59 ainda pega quem a das 23h59 não pegou (ou se ela falhou).
  -- Só as pessoas ativas; um dia sem linha continua sem registro.
  update public.app_daily_stats s
  set active_users = v.n, updated_at = now()
  from (select count(*)::integer as n
        from public.app_activity_users((v_today - 1)::timestamp at time zone 'America/Sao_Paulo', v_start)) v
  where s.day = v_today - 1 and s.active_users < v.n;
end;
$$;

revoke execute on function public.snapshot_app_stats() from public, anon, authenticated;
grant execute on function public.snapshot_app_stats() to service_role;

-- =============================================================================
-- O painel
-- =============================================================================

create or replace function public.app_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_month text := public.ai_month();
  v_since timestamptz := now() - interval '30 days';
  -- O mínimo de casas ou pessoas para um número sair (APP_MIN_COUNT no app). Abaixo dele e acima de zero, vai null.
  v_min constant integer := 5;
begin
  if not public.is_app_admin() then
    raise exception 'Este painel é só para quem mantém o app.' using errcode = '42501';
  end if;

  return (
    with accounts as (
      select l.user_id, l.created_at, l.last_seen, u.email_confirmed_at
      from public.app_last_seen() l
      join auth.users u on u.id = l.user_id
    ),
    account_totals as (
      select
        count(*) as total,
        count(*) filter (where a.created_at >= now() - interval '7 days') as new_7d,
        count(*) filter (where a.created_at >= v_since) as new_30d,
        count(*) filter (where a.email_confirmed_at is not null) as confirmed,
        count(*) filter (where exists (select 1 from public.household_members m where m.user_id = a.user_id)) as in_household,
        count(*) filter (where not exists (select 1 from public.household_members m where m.user_id = a.user_id)) as without_household,
        count(*) filter (where a.last_seen >= now() - interval '1 day') as active_d1,
        count(*) filter (where a.last_seen >= now() - interval '7 days') as active_d7,
        count(*) filter (where a.last_seen >= v_since) as active_d30,
        -- Voltou: algum sinal num dia depois do dia em que criou a conta.
        count(*) filter (where a.created_at < now() - interval '7 days') as eligible,
        count(*) filter (
          where a.created_at < now() - interval '7 days'
            and (a.last_seen at time zone 'America/Sao_Paulo')::date > (a.created_at at time zone 'America/Sao_Paulo')::date
        ) as returned
      from accounts a
    ),
    household_totals as (
      select
        (select count(*) from public.households) as total,
        (select count(*) from (
          select 1 from public.household_members m group by m.household_id having count(*) >= 2
        ) as two_or_more) as shared,
        (select count(*) from public.household_members) as members,
        w.records as without_app,
        w.households as without_app_households,
        p.records as pets,
        p.households as pet_households,
        (select count(*) from public.households h where h.created_at >= v_since) as new_30d
      from
        (select count(*) as records, count(distinct x.household_id) as households
         from public.people x where x.kind = 'pessoa' and x.member_user_id is null) w,
        (select count(*) as records, count(distinct x.household_id) as households
         from public.people x where x.kind = 'pet') p
    ),
    -- Os 30 dias que terminam hoje, todos, também os sem conta nova.
    signups as (
      select jsonb_agg(jsonb_build_object('day', to_char(d.day, 'YYYY-MM-DD'), 'count', d.created) order by d.day) as list
      from (
        select v_today - n as day,
          (select count(*) from accounts a where (a.created_at at time zone 'America/Sao_Paulo')::date = v_today - n) as created
        from generate_series(0, 29) as n
      ) d
    ),
    -- O uso da IA dos 6 meses que terminam no de agora, por mês e tipo, com as casas que usaram (contagem acima de
    -- zero): são elas que decidem se o uso de um mês e tipo sai (o de cada dia tem as casas guardadas na foto dele).
    ai_households as (
      select u.month, u.kind, sum(u.count) as uses, count(*) filter (where u.count > 0) as households
      from public.ai_usage u
      where u.month >= to_char(date_trunc('month', v_today::timestamp) - interval '5 months', 'YYYY-MM')
        and u.month <= v_month
      group by u.month, u.kind
    ),
    daily as (
      select coalesce(jsonb_agg(jsonb_build_object(
          'day', to_char(s.day, 'YYYY-MM-DD'),
          'accounts', s.accounts,
          'active_users', s.active_users,
          'households', s.households,
          -- O uso acumulado do mês daquele dia, tipo por tipo: o zero sai zero; o resto, só quando 5 casas ou mais
          -- já tinham usado aquele tipo no mês até aquele dia (guardado na foto do dia; um dia de antes desta
          -- migração não tem e vai null). O dia reconstruído continua '{}'.
          'ai', (
            select coalesce(jsonb_object_agg(e.key, case
                when e.value = '0'::jsonb then e.value
                when coalesce((
                  case when jsonb_typeof(s.ai_month_households -> e.key) = 'number' then (s.ai_month_households ->> e.key)::bigint end
                ), 0) >= v_min then e.value
                else 'null'::jsonb
              end), '{}'::jsonb)
            from jsonb_each(s.ai_month) e
          ),
          'backfilled', s.backfilled
        ) order by s.day), '[]'::jsonb) as list
      from public.app_daily_stats s
      -- Os 30 dias do gráfico e mais o anterior (hoje − 30): esse vai só como véspera do primeiro dia, para a
      -- conta das mensagens do Nuke por dia.
      where s.day >= v_today - 30 and s.day <= v_today
    ),
    -- Uma linha por mês e tipo que tem uso registrado.
    ai_months as (
      select coalesce(jsonb_agg(jsonb_build_object(
          'month', m.month,
          'kind', m.kind,
          'uses', public.app_shown_count(m.uses, m.households, v_min),
          'households', public.app_shown_count(m.households, m.households, v_min)
        ) order by m.month, m.kind), '[]'::jsonb) as list
      from ai_households m
    ),
    -- Os tipos de IA na ordem da tela, com o limite de cada casa no mês.
    ai_kinds as (
      select k.pos, k.kind, public.ai_limit(k.kind) as monthly_limit
      from unnest(array['chat', 'photo', 'menu', 'nfce', 'finance', 'product']) with ordinality as k (kind, pos)
    ),
    ai_limit_counts as (
      select k.pos, k.kind, k.monthly_limit,
        (select count(*) from public.ai_usage u
         where u.month = v_month and u.kind = k.kind and u.count >= ceil(0.8 * k.monthly_limit) and u.count < k.monthly_limit
        ) as near,
        (select count(*) from public.ai_usage u
         where u.month = v_month and u.kind = k.kind and u.count >= k.monthly_limit
        ) as reached
      from ai_kinds k
    ),
    ai_limits as (
      select
        jsonb_object_agg(c.kind, c.monthly_limit) as limits,
        jsonb_agg(jsonb_build_object('kind', c.kind, 'households', public.app_shown_count(c.near, c.near, v_min))
          order by c.pos) as near,
        jsonb_agg(jsonb_build_object('kind', c.kind, 'households', public.app_shown_count(c.reached, c.reached, v_min))
          order by c.pos) as reached
      from ai_limit_counts c
    ),
    -- Cada função: as casas que já usaram (a tabela do que fica) e o uso dos 30 dias (a tabela do que acontece).
    ever (key, household_id) as (
      select distinct 'lista'::text, i.household_id from public.shopping_list_items i
      union all select distinct 'notas', r.household_id from public.receipts r where r.status = 'confirmed'
      union all select distinct 'despensa', p.household_id from public.pantry_items p
      union all select distinct 'gastos', e.household_id from public.expenses e
      union all select distinct 'contas', b.household_id from public.bills b
      union all select distinct 'orcamento', b.household_id from public.budgets b
      union all select distinct 'remedios', m.household_id from public.medications m
      union all select distinct 'consultas', a.household_id from public.appointments a
      union all select distinct 'exames', e.household_id from public.exams e
      union all select distinct 'vacinas', v.household_id from public.vaccines v
      union all select distinct 'tarefas', c.household_id from public.chores c
      union all select distinct 'compromissos', f.household_id from public.family_events f
      union all select distinct 'cardapio', m.household_id from public.menu_items m
      union all select distinct 'suprimentos', s.household_id from public.supplies s
      union all select distinct 'aparelhos', e.household_id from public.equipment e
      union all select distinct 'documentos', d.household_id from public.documents d
      union all select distinct 'prestadores', s.household_id from public.service_providers s
      union all select distinct 'treinos', w.household_id from public.workout_plans w
      union all select distinct 'dieta', d.household_id from public.diet_plans d
    ),
    recent (key, household_id) as (
      select 'lista'::text, i.household_id from public.shopping_list_items i where i.created_at >= v_since
      union all select 'notas', r.household_id from public.receipts r where r.status = 'confirmed' and r.created_at >= v_since
      union all select 'despensa', p.household_id from public.pantry_items p where p.created_at >= v_since
      union all select 'gastos', e.household_id from public.expenses e where e.created_at >= v_since
      union all select 'contas', b.household_id from public.bill_payments b where b.created_at >= v_since
      union all select 'orcamento', b.household_id from public.budgets b where b.updated_at >= v_since
      union all select 'remedios', d.household_id from public.medication_doses d where d.taken_at >= v_since
      union all select 'consultas', a.household_id from public.appointments a where a.created_at >= v_since
      union all select 'exames', e.household_id from public.exams e where e.created_at >= v_since
      union all select 'vacinas', v.household_id from public.vaccines v where v.created_at >= v_since
      union all select 'tarefas', c.household_id from public.chore_completions c where c.completed_at >= v_since
      union all select 'compromissos', f.household_id from public.family_events f where f.created_at >= v_since
      union all select 'cardapio', m.household_id from public.menu_items m where m.created_at >= v_since
      union all select 'suprimentos', s.household_id from public.supply_refills s where s.created_at >= v_since
      union all select 'aparelhos', e.household_id from public.equipment e where e.created_at >= v_since
      union all select 'documentos', d.household_id from public.documents d where d.created_at >= v_since
      union all select 'prestadores', j.household_id from public.service_jobs j where j.created_at >= v_since
      union all select 'treinos', w.household_id from public.workout_logs w where w.created_at >= v_since
      union all select 'dieta', d.household_id from public.diet_plans d where d.created_at >= v_since
    ),
    feature_counts as (
      select f.key, f.pos,
        (select count(distinct e.household_id) from ever e where e.key = f.key) as households,
        (select count(distinct r.household_id) from recent r where r.key = f.key) as households_30d,
        (select count(*) from recent r where r.key = f.key) as events_30d
      from unnest(array[
        'lista', 'notas', 'despensa', 'gastos', 'contas', 'orcamento', 'remedios', 'consultas', 'exames', 'vacinas',
        'tarefas', 'compromissos', 'cardapio', 'suprimentos', 'aparelhos', 'documentos', 'prestadores', 'treinos', 'dieta'
      ]) with ordinality as f (key, pos)
    ),
    features as (
      select jsonb_agg(jsonb_build_object(
          'key', c.key,
          'households', public.app_shown_count(c.households, c.households, v_min),
          'households_30d', public.app_shown_count(c.households_30d, c.households_30d, v_min),
          'events_30d', public.app_shown_count(c.events_30d, c.households_30d, v_min)
        ) order by c.pos) as list
      from feature_counts c
    ),
    -- As notas confirmadas em 30 dias, por origem, com as casas de cada uma. As três somam os registros da função
    -- "notas" (o mesmo filtro), então uma origem escondida sozinha sairia na diferença: quando alguma origem com notas
    -- fica escondida, todas as com notas ficam (o que sobra, o total da função, vem de 5 casas ou mais, ou também
    -- fica escondido).
    receipt_counts as (
      select s.source, s.pos, count(r.id) as receipts, count(distinct r.household_id) as households
      from unnest(array['qrcode', 'ai', 'manual']) with ordinality as s (source, pos)
      left join public.receipts r on r.status = 'confirmed' and r.source = s.source and r.created_at >= v_since
      group by s.source, s.pos
    ),
    receipt_sources as (
      select jsonb_agg(jsonb_build_object('source', c.source, 'receipts_30d', case
          when c.receipts = 0 then 0
          when exists (select 1 from receipt_counts o where o.receipts > 0 and o.households < v_min) then null
          else c.receipts
        end) order by c.pos) as list
      from receipt_counts c
    ),
    -- As sessões vivas com uso nos 30 dias. Quem usa em dois aparelhos conta nos dois.
    live_sessions as (
      select s.user_id, s.user_agent
      from auth.sessions s
      where greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'UTC') >= v_since
        and exists (select 1 from accounts a where a.user_id = s.user_id)
    ),
    -- Nas listas por pessoa, as escondidas vão depois e na ordem do nome: a ordem não diz qual é maior.
    platforms as (
      select coalesce(jsonb_agg(jsonb_build_object('platform', p.platform, 'users', p.shown)
          order by p.shown desc nulls last, p.platform), '[]'::jsonb) as list
      from (
        select public.app_platform(l.user_agent) as platform,
          public.app_shown_count(count(distinct l.user_id), count(distinct l.user_id), v_min) as shown
        from live_sessions l
        group by 1
      ) p
    ),
    clients as (
      select coalesce(jsonb_agg(jsonb_build_object('client', c.client, 'users', c.shown)
          order by c.shown desc nulls last, c.client), '[]'::jsonb) as list
      from (
        select public.app_client(l.user_agent) as client,
          public.app_shown_count(count(distinct l.user_id), count(distinct l.user_id), v_min) as shown
        from live_sessions l
        group by 1
      ) c
    ),
    terms as (
      select coalesce(jsonb_agg(jsonb_build_object('version', t.version, 'users', public.app_shown_count(t.users, t.users, v_min))
          order by t.version desc), '[]'::jsonb) as list
      from (select a.version, count(distinct a.user_id) as users from public.terms_acceptances a group by a.version) t
    ),
    beta as (
      select coalesce(jsonb_agg(jsonb_build_object('feature', b.feature, 'users', public.app_shown_count(b.users, b.users, v_min))
          order by b.feature), '[]'::jsonb) as list
      from (select a.feature, count(distinct a.user_id) as users from public.beta_access a group by a.feature) b
    ),
    -- As casas que podem ter escrito nos preços compartilhados: as que confirmaram uma nota lida pelo app (QR code ou
    -- foto) desde o começo das semanas que a base guarda (as linhas mais velhas são apagadas todo dia). A nota é lida
    -- depois da compra, então quem escreveu uma linha guardada está aqui.
    shared_writers as (
      select count(distinct r.household_id) as households
      from public.receipts r
      where r.status = 'confirmed' and r.source in ('qrcode', 'ai')
        and r.created_at >= (public.shared_week(v_today) - 91)::timestamp at time zone 'America/Sao_Paulo'
    )
    select jsonb_build_object(
      'generated_at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'today', to_char(v_today, 'YYYY-MM-DD'),
      'accounts', jsonb_build_object(
        'total', t.total, 'new_7d', t.new_7d, 'new_30d', t.new_30d,
        -- As confirmadas (a tela não mostra): o total menos elas são as contas que não confirmaram o e-mail, que sem
        -- confirmar não entram e ficam sem casa (um piso para as sem casa). Sai só quando nem elas nem as sem
        -- confirmar são de 1 a 4, como as em casa.
        'confirmed', case
          when public.app_shown_count(t.total - t.confirmed, t.total - t.confirmed, v_min) is null then null
          else public.app_shown_count(t.confirmed, t.confirmed, v_min)
        end,
        -- A tela mostra as sem casa (o total menos estas): quando elas são de 1 a 4, esta também não sai.
        'in_household', case
          when public.app_shown_count(t.without_household, t.without_household, v_min) is null then null
          else t.in_household
        end
      ),
      'active', jsonb_build_object('d1', t.active_d1, 'd7', t.active_d7, 'd30', t.active_d30),
      'retention', jsonb_build_object('eligible', t.eligible, 'returned', public.app_shown_count(t.returned, t.returned, v_min)),
      'households', jsonb_build_object(
        'total', h.total,
        'shared', public.app_shown_count(h.shared, h.shared, v_min),
        -- Pessoas nas casas (a tela não mostra): com o total de contas daria as sem casa, com o total de casas daria
        -- um teto para as com 2 ou mais pessoas (1 a mais é uma casa só) e com as contas em alguma casa daria as
        -- casas a mais de quem tem mais de uma. Sai só quando nenhum dos três é de 1 a 4.
        'members', case
          when public.app_shown_count(t.without_household, t.without_household, v_min) is null
            or public.app_shown_count(h.shared, h.shared, v_min) is null
            or public.app_shown_count(h.members - t.in_household, h.members - t.in_household, v_min) is null then null
          else h.members
        end,
        'people_without_app', public.app_shown_count(h.without_app, h.without_app_households, v_min),
        'pets', public.app_shown_count(h.pets, h.pet_households, v_min),
        'new_30d', h.new_30d
      ),
      'signups', (select list from signups),
      'daily', (select list from daily),
      'ai', jsonb_build_object(
        'month', v_month,
        'limits', (select limits from ai_limits),
        'months', (select list from ai_months),
        'near_limit', (select near from ai_limits),
        'at_limit', (select reached from ai_limits)
      ),
      'features', (select list from features),
      'receipt_sources', (select list from receipt_sources),
      'platforms', (select list from platforms),
      'clients', (select list from clients),
      'push', (
        select jsonb_build_object(
          'subscriptions', public.app_shown_count(count(*), count(distinct s.user_id), v_min),
          'users', public.app_shown_count(count(distinct s.user_id), count(distinct s.user_id), v_min)
        )
        from public.push_subscriptions s
      ),
      'terms', (select list from terms),
      'beta', (select list from beta),
      'shared_prices', jsonb_build_object('rows', public.app_shown_count(
        (select count(*) from public.shared_prices), (select households from shared_writers), v_min
      ))
    )
    from account_totals t, household_totals h
  );
end;
$$;

revoke execute on function public.app_dashboard() from public, anon;
grant execute on function public.app_dashboard() to authenticated;
