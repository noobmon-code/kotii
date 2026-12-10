-- "Estou indo ao mercado": as idas e o registro do limite saem do banco todo
-- dia, de todas as casas.
--
-- Decisão do dono (08/12/2026): o Kotii guarda menos. Uma ida diz quem foi às
-- compras, quando e com qual lista; o app só a mostra por 2 horas, e nada lê a
-- ida antiga (não há histórico de idas). Até aqui, a ida de mais de 7 dias só
-- saía dentro de announce_market_trip, e só a da casa que avisava: a casa que
-- nunca mais avisava ficava com as idas dela para sempre. E o registro do
-- limite (market_trip_log: quem avisou, em que casa e quando), que só serve
-- por 24 horas, só saía no próximo aviso de qualquer casa.
--
-- Agora uma limpeza diária, pelo pg_cron, tira das duas tabelas o que passou
-- do prazo, com os mesmos cortes de announce_market_trip (a ida criada há mais
-- de 7 dias; a linha do registro com 24 horas ou mais). A função de aviso não
-- muda: ela continua tirando as idas antigas da casa que avisa e o registro
-- velho de todas, como antes.

/**
 * Tira as idas criadas há mais de 7 dias, com os avisos delas que ainda estão
 * na fila, e as linhas do registro do limite com 24 horas ou mais, de todas as
 * casas. Devolve quantas idas saíram.
 *
 * Nunca espera uma linha que outra transação segura: cada passo escolhe as
 * linhas com FOR UPDATE SKIP LOCKED, em ordem de id, e só apaga o que travou.
 * Assim a limpeza não cruza com um aviso (que apaga as idas antigas da casa e
 * o registro velho), com a saída de um morador ou o arquivamento de uma lista
 * (que encerram idas e tiram os avisos delas da fila), com quem desliga a
 * opção no navegador nem com a entrega dos avisos (send-push): o que alguém
 * segura fica para o dia seguinte.
 *
 * Os avisos da ida saem aqui, antes dela, e não pelo gatilho market_trips_gone,
 * que espera o aviso que outro segura. Quem tira vários avisos de uma vez, na
 * ordem dele (a saída de um morador, que tira da fila dos navegadores dele os
 * avisos da casa; quem desliga a opção no navegador), podia segurar um aviso
 * que o gatilho ia apagar e esperar outro que o gatilho já tinha apagado, e o
 * banco derrubaria um dos dois. A ida com um aviso que outra transação segura
 * fica, com os avisos dela, para a próxima limpeza; quando a ida sai, o
 * gatilho não acha mais aviso nenhum dela (os avisos de uma ida só nascem no
 * aviso que a criou, 7 dias atrás). Quase nunca há aviso: a send-push tira da
 * fila o aviso entregue, e o que passou de uma hora sem sair.
 */
create function public.forget_old_market_trips()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  trips uuid[];
  keys text[];
  notices uuid[];
  busy text[];
  gone integer;
begin
  -- 1. As idas de mais de 7 dias que ninguém segura agora. A tabela tem só uns poucos dias de idas de cada casa:
  -- ler a tabela inteira uma vez por dia não pesa.
  select coalesce(array_agg(o.id order by o.id), '{}') into trips
    from (
      select t.id from public.market_trips t
        where t.created_at < now() - interval '7 days'
        order by t.id
        for update skip locked
    ) o;
  keys := array(select 'ida:' || x.id::text from unnest(trips) x(id));

  -- 2. Os avisos delas que ainda estão na fila, pelo índice das linhas do servidor (o `data ? 'server'` dele vai
  -- escrito, como nas outras buscas). A ida que tem um aviso que outro segura (o que este passo pulou e ainda está
  -- lá) não sai hoje.
  select coalesce(array_agg(n.id order by n.id), '{}') into notices
    from (
      select p.id from public.push_schedule p
        where p.data ? 'server' and p.data ->> 'reminder' = any (keys)
        order by p.id
        for update skip locked
    ) n;
  select coalesce(array_agg(distinct p.data ->> 'reminder'), '{}') into busy
    from public.push_schedule p
    where p.data ? 'server' and p.data ->> 'reminder' = any (keys) and not (p.id = any (notices));

  delete from public.push_schedule p
    where p.id = any (notices) and not (p.data ->> 'reminder' = any (busy));
  delete from public.market_trips t
    where t.id = any (trips) and not ('ida:' || t.id::text = any (busy));
  get diagnostics gone = row_count;

  -- 3. O registro do limite: com 24 horas ou mais a linha não conta mais (o mesmo corte de announce_market_trip).
  delete from public.market_trip_log g
    where g.id = any (array(
      select l.id from public.market_trip_log l
        where l.created_at <= now() - interval '24 hours'
        order by l.id
        for update skip locked
    ));

  return gone;
end;
$$;
revoke all on function public.forget_old_market_trips() from public, anon, authenticated;

-- Todo dia às 4h57 UTC (1h57 em São Paulo), depois das limpezas das leituras de nota (4h41), dos preços
-- compartilhados (4h47) e das marcas de item apagado (4h53). Com o mesmo nome, uma segunda aplicação troca o
-- agendamento em vez de duplicar. Sem o pg_cron (o banco dos testes não tem), não há o que agendar: cron.job é a
-- tabela dele.
do $$
begin
  if to_regclass('cron.job') is null then
    return;
  end if;
  if exists (select 1 from cron.job where jobname = 'market-trips-cleanup') then
    perform cron.unschedule('market-trips-cleanup');
  end if;
  perform cron.schedule('market-trips-cleanup', '57 4 * * *', 'select public.forget_old_market_trips()');
end;
$$;
