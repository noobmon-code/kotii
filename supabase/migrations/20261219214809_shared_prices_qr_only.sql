-- Preços compartilhados só da nota lida pelo QR code (auditoria de segurança de
-- dezembro de 2026, achado médio 9).
--
-- A leitura da foto (source 'ai') vinha do que a IA leu numa imagem que a
-- própria casa manda: CNPJ, chave de acesso, data, nome da loja, descrições e
-- preços. Nada de fora conferia. Desde a leitura aberta (20261124181819), uma
-- foto inventada chegava a todas as casas do estado pela palavra, entrava nas
-- contas das listas e tomava o lugar de uma linha de verdade ainda não lida.
-- Agora só a leitura do QR code compartilha: a página da Sefaz, buscada pelo
-- servidor num endereço oficial (nfce/official.ts), é a fonte independente.
-- A foto continua lida e guardada na casa como sempre; só não vai para a base
-- comum. A nota da PB (CAPTCHA da Sefaz, onde a foto era o caminho) deixa de
-- compartilhar: é o custo aceito.
--
-- Confere a origem da nota E a da leitura: a casa grava a própria nota, e uma
-- nota marcada 'qrcode' podia apontar (read_id) para uma leitura de foto dela.
--
-- O que fotos já gravaram fica até sair da janela de 13 semanas
-- (forget_old_shared_prices): a linha não guarda de onde veio.
--
-- A share_receipt_prices de 20261124181819_shared_prices_open.sql, igual, com
-- só esta mudança (o teste da origem e as listas v_gtin_sources/v_pack_sources).

create or replace function public.share_receipt_prices()
returns trigger
language plpgsql
security definer
set search_path = ''
set lock_timeout = '200ms'
as $$
declare
  -- O que se compartilha. A mesma lista está em src/domain/sharedPrices.ts
  -- (SHARED_CATEGORIES), e um teste do app falha se as duas divergirem.
  -- Higiene fica de fora porque mistura xampu com item íntimo.
  v_shared constant text[] := array[
    'hortifruti', 'carnes', 'peixes', 'laticinios', 'ovos', 'padaria', 'graos',
    'congelados', 'frios', 'doces', 'snacks', 'temperos', 'oleos', 'bebidas',
    'alcoolicas', 'cafe_cha', 'limpeza', 'papel', 'bebe', 'pet'
  ];
  -- Uma linha de remédio na nota e a nota inteira fica na casa (ver a migração
  -- 20261014120000_shared_prices.sql, camada b).
  v_medicine constant text := 'medicamentos';
  -- Nome de farmácia (camada c da mesma migração).
  v_pharmacy constant text := '(DROG|FARM|PHARM|MEDICAMENT|PANVEL)';
  v_pague_menos constant text := 'PAGUE ?MENOS';
  v_market constant text := '(SUPERMERC|MERCADO|ALIMENT)';
  -- As leituras cujo código de barras vai para a base comum: só a do QR code (a
  -- página da Sefaz). A foto não compartilha mais nada (ver o topo).
  v_gtin_sources constant text[] := array['qrcode'];
  -- As leituras cujo tamanho de embalagem vai: só a do QR code. Na foto, a IA
  -- põe "un" também no fardo e na caixa, e o tamanho escrito pode ser o de cada
  -- um. A função de hoje já não manda tamanho na foto; isto vale também para
  -- uma de outra versão.
  v_pack_sources constant text[] := array['qrcode'];
  v_read public.receipt_reads%rowtype;
  v_key text;
  v_name text;
  v_store text;
  v_own_name text;
  v_own_printed text;
  v_own_cnpj text;
  v_day date;
  v_today constant date := (now() at time zone 'America/Sao_Paulo')::date;
  -- A segunda-feira depois desta semana: tudo o que for gravado nesta semana, por qualquer casa, passa a ser
  -- lido junto, nesse dia (20261122150000_shared_prices_open.sql).
  v_visible constant date := public.shared_week((now() at time zone 'America/Sao_Paulo')::date) + 7;
begin
  -- Sair do bloco (exit share) é não compartilhar; a leitura é apagada do mesmo jeito.
  <<share>>
  begin
    -- Só nota lida pelo QR code E com a leitura do servidor (da mesma casa),
    -- também do QR code: a foto fica na casa (ver o topo).
    if new.source <> 'qrcode' or new.read_id is null then
      exit share;
    end if;
    select * into v_read
      from public.receipt_reads rr
      where rr.id = new.read_id and rr.household_id = new.household_id;
    if v_read.id is not null and v_read.source <> 'qrcode' then
      exit share;
    end if;
    -- Sem CNPJ lido, o mercado não tem como ser o mesmo para duas casas; sem o
    -- dia lido, a data seria a que a casa digitou.
    if v_read.id is null or v_read.store_cnpj is null or v_read.purchased_on is null then
      exit share;
    end if;
    -- A chave lida na foto só vale com o dígito verificador certo (a IA pode
    -- errar um dígito); a errada é como foto sem chave. A do QR code a página
    -- da Sefaz já mostrou.
    v_key := v_read.access_key;
    if v_read.source = 'ai' and not public.access_key_valid(v_key) then
      v_key := null;
    end if;
    -- A chave de acesso traz o CNPJ de quem emitiu (dígitos 7 a 20).
    if v_key is not null and substr(v_key, 7, 14) <> v_read.store_cnpj then
      exit share;
    end if;

    select s.name, s.printed_name, s.cnpj into v_own_name, v_own_printed, v_own_cnpj
      from public.stores s
      where s.id = new.store_id and s.household_id = new.household_id;
    -- Foto: a IA pode ter lido errado o CNPJ ou a data. Se a casa trocou o
    -- mercado ou a data na revisão, não se sabe qual dos dois vale, e nada sai.
    -- O dia da nota é o de São Paulo, como o da leitura.
    if v_read.source = 'ai' and (
      v_own_cnpj is distinct from v_read.store_cnpj
      or (new.purchased_at at time zone 'America/Sao_Paulo')::date is distinct from v_read.purchased_on
    ) then
      exit share;
    end if;

    -- O nome impresso, sem CPF (MEI); sem ele, o "CNPJ ..." do app.
    v_name := public.shared_store_name(v_read.store_name, v_read.store_cnpj);
    -- Camada (c): farmácia pelo nome impresso E pelo nome que a casa deu ao
    -- mercado da nota (na dúvida, compartilha-se menos). E pelo nome da nota
    -- que a casa trocou: a farmácia renomeada ("Pacheco") cuja leitura de
    -- agora não trouxe nome (só os itens e o rodapé) continua farmácia.
    foreach v_store in array array[public.normalize_alias(v_name), public.normalize_alias(v_own_name), public.normalize_alias(v_own_printed)] loop
      if v_store ~ v_pharmacy or (v_store ~ v_pague_menos and v_store !~ v_market) then
        exit share;
      end if;
    end loop;

    v_day := v_read.purchased_on;
    -- Data no futuro é data errada, e ficaria como "a mais recente" por meses.
    if v_day > v_today then
      exit share;
    end if;

    -- O teto de 300 linhas por nota.
    if (select count(*) from public.receipt_items ri where ri.receipt_id = new.id) > 300 then
      exit share;
    end if;

    -- Camada (b): uma linha de remédio, pela categoria do produto ou pela
    -- sugerida, e nada desta nota sai da casa.
    if exists (
      select 1
        from public.receipt_items ri
        left join public.products p on p.id = ri.product_id and p.household_id = ri.household_id
        where ri.receipt_id = new.id
          and (p.category = v_medicine or ri.suggested_category = v_medicine)
    ) then
      exit share;
    end if;

    -- A linha só entra quando a leitura do servidor tem uma linha com a mesma
    -- chave, a mesma unidade e o mesmo preço unitário. Uma leitura malformada
    -- dá erro aqui, e o bloco não grava nada. O GTIN é o da linha lida (o que
    -- não passa na gtin_key não conta, nem o de 8 ou 12 dígitos, como em
    -- sharedGtin nas funções, para uma função de antes não o deixar passar): o
    -- da casa (receipt_items.store_code) ela pode ter mexido, o lido não. O
    -- tamanho também é o da linha lida: lido em texto e conferido aqui (um
    -- número que não tem a forma certa, ou fora dos limites do check, deixa a
    -- linha lida sem tamanho, e ela vale do mesmo jeito: o check nunca é
    -- tocado, e a nota inteira nunca deixa de compartilhar por isso), juntado
    -- numa chave só ("kg|5.000000|") para as linhas lidas que batem dizerem o
    -- mesmo.
    insert into public.shared_prices (store_cnpj, store_uf, store_name, item_key, unit, seen_on, unit_price, visible_on, gtin,
                                      pack_unit, pack_amount, pack_of)
    with read_lines as materialized (
      select distinct public.normalize_alias(x.description) as item_key, x.unit, round(x.unit_price, 4) as unit_price,
          case when v_read.source = any (v_gtin_sources) and x.gtin not like '00%' and public.gtin_key(x.gtin) = x.gtin
            then x.gtin end as gtin,
          -- Primeiro a forma (o texto), depois o valor: um case por vez, porque o Postgres não promete a
          -- ordem de um "and", e o número convertido antes da forma conferida daria erro.
          case when v_read.source = any (v_pack_sources) and x.unit = 'un'
              and x.pack_unit in ('kg', 'l', 'un')
              and x.pack_amount ~ '^[0-9]{1,6}(\.[0-9]{1,6})?$'
              and (x.pack_of is null or (x.pack_unit <> 'un' and x.pack_of ~ '^[0-9]{1,4}$'))
            then case when x.pack_amount::numeric > 0 and x.pack_amount::numeric <= 100000
                and (x.pack_unit <> 'un' or (x.pack_amount::numeric = trunc(x.pack_amount::numeric) and x.pack_amount::numeric >= 2))
                and (x.pack_of is null or x.pack_of::int between 2 and 1000)
              then x.pack_unit || '|' || round(x.pack_amount::numeric, 6)::text || '|' || coalesce(x.pack_of::int::text, '')
            end
          end as pack_key
        from jsonb_to_recordset(v_read.lines)
          as x (description text, unit text, unit_price numeric, gtin text, pack_unit text, pack_amount text, pack_of text)
    )
    select v_read.store_cnpj, substr(v_key, 1, 2), v_name, l.item_key, l.unit, v_day, l.unit_price, v_visible, l.gtin,
        nullif(split_part(l.pack_key, '|', 1), ''),
        nullif(split_part(l.pack_key, '|', 2), '')::numeric,
        nullif(split_part(l.pack_key, '|', 3), '')::smallint
      from (
        select m.item_key, m.unit, m.unit_price,
            -- As linhas lidas que batem: um GTIN só entre elas (a que veio sem ele não conta); dois diferentes, nenhum.
            (select case when count(distinct rl.gtin) = 1 then min(rl.gtin) end
               from read_lines rl
               where rl.item_key = m.item_key and rl.unit = m.unit and rl.unit_price = m.unit_price) as gtin,
            -- O tamanho, mais estrito: todas as que batem dizem o mesmo (a que veio sem ele conta como outro).
            (select case when count(*) = count(rl.pack_key) and count(distinct rl.pack_key) = 1 then min(rl.pack_key) end
               from read_lines rl
               where rl.item_key = m.item_key and rl.unit = m.unit and rl.unit_price = m.unit_price) as pack_key
          from (
            select distinct on (k.item_key, ri.unit) k.item_key, ri.unit, ri.unit_price
              from public.receipt_items ri
              left join public.products p on p.id = ri.product_id and p.household_id = ri.household_id
              cross join lateral (select public.normalize_alias(ri.raw_description) as item_key) k
              where ri.receipt_id = new.id
                and ri.unit_price > 0
                and length(k.item_key) between 1 and 200
                and (p.id is not null or ri.suggested_category is not null)
                and (p.id is null or p.category = any (v_shared))
                and (ri.suggested_category is null or ri.suggested_category = any (v_shared))
                and exists (
                  select 1 from read_lines rl
                    where rl.item_key = k.item_key and rl.unit = ri.unit and rl.unit_price = ri.unit_price
                )
              order by k.item_key, ri.unit, ri.position desc, ri.id desc
          ) m
      ) l
      order by l.item_key, l.unit
    on conflict (store_cnpj, item_key, unit, seen_on) do update
      set unit_price = excluded.unit_price,
          store_name = case when excluded.store_name ~ '^CNPJ [0-9]{14}$' then public.shared_prices.store_name else excluded.store_name end,
          store_uf = coalesce(excluded.store_uf, public.shared_prices.store_uf),
          -- Como o estado: a gravação sem código de barras não apaga o que a linha já tinha.
          gtin = coalesce(excluded.gtin, public.shared_prices.gtin),
          -- O tamanho vai com o preço (as três colunas juntas; o set lê a linha como estava). Outro preço: o
          -- tamanho de quem gravou, ou nenhum (o fardo de "CERV 350ML" não fica com os 350 ml da lata). O mesmo
          -- preço: quem não diz tamanho não apaga o que a linha tinha, e dois tamanhos diferentes dão nenhum.
          pack_unit = case
              when excluded.unit_price is distinct from public.shared_prices.unit_price then excluded.pack_unit
              when excluded.pack_unit is null then public.shared_prices.pack_unit
              when public.shared_prices.pack_unit is null
                or (excluded.pack_unit, excluded.pack_amount, excluded.pack_of)
                  is not distinct from (public.shared_prices.pack_unit, public.shared_prices.pack_amount, public.shared_prices.pack_of)
                then excluded.pack_unit
            end,
          pack_amount = case
              when excluded.unit_price is distinct from public.shared_prices.unit_price then excluded.pack_amount
              when excluded.pack_unit is null then public.shared_prices.pack_amount
              when public.shared_prices.pack_unit is null
                or (excluded.pack_unit, excluded.pack_amount, excluded.pack_of)
                  is not distinct from (public.shared_prices.pack_unit, public.shared_prices.pack_amount, public.shared_prices.pack_of)
                then excluded.pack_amount
            end,
          pack_of = case
              when excluded.unit_price is distinct from public.shared_prices.unit_price then excluded.pack_of
              when excluded.pack_unit is null then public.shared_prices.pack_of
              when public.shared_prices.pack_unit is null
                or (excluded.pack_unit, excluded.pack_amount, excluded.pack_of)
                  is not distinct from (public.shared_prices.pack_unit, public.shared_prices.pack_amount, public.shared_prices.pack_of)
                then excluded.pack_of
            end
      where public.shared_prices.visible_on > v_today;
  exception
    when query_canceled then
      raise log 'share_receipt_prices: nada compartilhado (%)', sqlstate;
    when others then
      raise log 'share_receipt_prices: nada compartilhado (%)', sqlstate;
  end;
  -- A leitura já serviu. À parte: se apagar falhar, o que foi compartilhado
  -- fica, e a limpeza diária a leva depois.
  if new.read_id is not null then
    begin
      delete from public.receipt_reads rr where rr.id = new.read_id and rr.household_id = new.household_id;
    exception
      when query_canceled then
        raise log 'share_receipt_prices: leitura não apagada (%)', sqlstate;
      when others then
        raise log 'share_receipt_prices: leitura não apagada (%)', sqlstate;
    end;
  end if;
  return new;
end;
$$;

revoke execute on function public.share_receipt_prices() from public, anon, authenticated;
