-- O CPF fora do nome do mercado que a casa guarda (decisão do dono em 08/12/2026: o que mostra o CPF de alguém
-- não fica guardado).
--
-- A razão social do MEI aberto antes de 2019 é o nome completo mais o CPF, e é assim que ela sai impressa na
-- nota ("JOAO DA SILVA 12345678901"). Desde 20261020120000_shared_prices_fixes.sql o CPF sai do nome que vai
-- para a base de preços comum (shared_store_name), mas a casa ainda guardava o nome inteiro: em stores.name e
-- stores.printed_name (o mercado da nota, e o nome da nota guardado quando o mercado tem outro nome) e em
-- receipt_reads.store_name (a leitura do servidor, até ser usada ou esquecida). Agora:
--
-- 1. name_without_cpf: a limpeza de shared_store_name à parte, igual (o mesmo padrão de CPF e os mesmos restos
--    tirados em volta dele), mas sem o corte em 120 letras e sem o "CNPJ ...": quando não sobra nome com letra,
--    ela devolve ''. O nome sem CPF volta como veio (nem é aparado). E ela repete a limpeza até não sobrar CPF:
--    tirar um pode juntar o que sobrou em outro ("LOJA 123 456 789 12345678901 01" vira "LOJA 123 456 789 01",
--    que ainda é um CPF). Assim, limpar de novo um nome limpo não muda nada, e o nome que o app manda já limpo
--    é o nome que o banco guarda. shared_store_name passa a chamá-la; o que ela devolve não muda (os casos de
--    scripts/db/test.sql continuam os mesmos), fora o nome em que sobrava um segundo CPF, que agora sai também.
-- 2. stores: um gatilho antes de gravar tira o CPF de name e de printed_name. O nome que fica sem nada vira o
--    "CNPJ ..." que o app põe no mercado sem nome (com CNPJ) ou "Mercado" (sem ele: o nome não pode ficar
--    vazio). Ele roda antes de stores_keep_printed_name (os gatilhos de uma tabela rodam na ordem alfabética do
--    nome, e "stores_clean_cpf" vem antes): aquele recebe o nome já limpo, e o nome guardado, o named_by e o
--    nome padrão seguem como antes.
-- 3. receipt_reads: o mesmo, em store_name (o que fica vazio vira null). O compartilhamento de preços já
--    tirava o CPF do nome; o nome de farmácia, que segura a nota em casa, não tem CPF e continua lá.
-- 4. Os nomes já gravados saem limpos, uma vez, no fim. Nos mercados, sem passar por stores_keep_printed_name,
--    que guardaria o nome com CPF em printed_name e marcaria o mercado como renomeado pela casa. E a base de
--    preços comum passa pela limpeza de novo, só pelo nome em que sobrava um segundo CPF.
--
-- O app e as funções (nfce, parse-receipt) também mandam o nome já sem CPF (src/domain/storeNameCpf.ts e o
-- espelho supabase/functions/_shared/storeNameCpf.ts, que passam pelos mesmos casos do teste do banco): o
-- mercado sem CNPJ é achado pelo nome, e o nome procurado tem de ser o guardado, senão cada nota do mesmo
-- mercado criaria outro.

-- =============================================================================
-- A limpeza
-- =============================================================================

create function public.name_without_cpf(p_name text)
returns text
language plpgsql
immutable
strict
set search_path = ''
as $$
declare
  -- 11 dígitos (CPF) em grupos de 3, 3, 3 e 2, juntos ou separados por ponto,
  -- traço ou espaço (e barra antes dos 2 últimos), que não são pedaço de um
  -- número maior (o CNPJ tem 14); o "CPF" escrito antes vai junto. Na dúvida,
  -- sai mais texto, nunca menos. O mesmo padrão de shared_store_name em
  -- 20261020120000_shared_prices_fixes.sql.
  v_cpf constant text := '(\mCPF[\s:.-]*)?(?<![0-9])[0-9]{3}[\s.-]?[0-9]{3}[\s.-]?[0-9]{3}(\s?[./-]\s?|\s)?[0-9]{2}(?![0-9])';
  v_name text := p_name;
begin
  -- Cada volta tira pelo menos 11 dígitos: a repetição acaba.
  while v_name ~* v_cpf loop
    v_name := regexp_replace(v_name, v_cpf, ' ', 'gi');
    -- Os parênteses ou colchetes em volta do CPF, que ficaram vazios.
    v_name := regexp_replace(v_name, '[(\[][\s.,;:/|-]*[)\]]', ' ', 'g');
    -- O que sobrou em volta do número: espaços repetidos e um traço ou dois-pontos pendurado.
    v_name := regexp_replace(v_name, '\s+', ' ', 'g');
    v_name := regexp_replace(v_name, '^[\s.,;:/|-]+|[\s.,;:/|-]+$', '', 'g');
    -- Sem nenhuma letra, não é nome.
    if v_name !~ '[[:alpha:]]' then
      v_name := '';
    end if;
  end loop;
  return v_name;
end;
$$;

revoke execute on function public.name_without_cpf(text) from public, anon, authenticated;

-- O nome do mercado como entra na base comum: o impresso, sem CPF, aparado e com até 120 letras; sem nome, o
-- "CNPJ ..." (o mesmo do app no mercado novo). A de 20261020120000_shared_prices_fixes.sql, com a limpeza agora
-- em name_without_cpf.
create or replace function public.shared_store_name(p_name text, p_cnpj text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := trim(left(public.name_without_cpf(trim(coalesce(p_name, ''))), 120));
  if v_name = '' then
    v_name := 'CNPJ ' || p_cnpj;
  end if;
  return v_name;
end;
$$;

revoke execute on function public.shared_store_name(text, text) from public, anon, authenticated;

-- =============================================================================
-- Os mercados da casa
-- =============================================================================

-- Roda com a permissão do dono do banco: quem grava o mercado (a casa, pela API) não chama name_without_cpf.
-- Só mexe na linha que está sendo gravada.
create function public.stores_clean_cpf()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text;
begin
  v_clean := public.name_without_cpf(new.name);
  if v_clean is distinct from new.name then
    new.name := case
      when v_clean <> '' then v_clean
      when new.cnpj is not null then 'CNPJ ' || new.cnpj
      else 'Mercado'
    end;
  end if;
  -- O nome da nota guardado: sem nome com letra, a nota não trouxe nome, e o banco guarda o "CNPJ ..." (ou nada,
  -- no mercado sem CNPJ). Numa gravação comum, stores_keep_printed_name (que roda depois) o refaz a partir dos
  -- nomes; isto vale para a limpeza dos nomes já gravados, abaixo.
  if new.printed_name is not null then
    v_clean := public.name_without_cpf(new.printed_name);
    if v_clean is distinct from new.printed_name then
      new.printed_name := case
        when v_clean <> '' then v_clean
        when new.cnpj is not null then 'CNPJ ' || new.cnpj
      end;
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.stores_clean_cpf() from public, anon, authenticated;

-- O nome vem antes de stores_keep_printed_name na ordem alfabética: este roda primeiro.
create trigger stores_clean_cpf
  before insert or update of name, printed_name on public.stores
  for each row execute function public.stores_clean_cpf();

-- =============================================================================
-- A leitura do servidor
-- =============================================================================

create function public.receipt_reads_clean_cpf()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text;
begin
  v_clean := public.name_without_cpf(new.store_name);
  if v_clean is distinct from new.store_name then
    new.store_name := nullif(v_clean, '');
  end if;
  return new;
end;
$$;

revoke execute on function public.receipt_reads_clean_cpf() from public, anon, authenticated;

create trigger receipt_reads_clean_cpf
  before insert or update of store_name on public.receipt_reads
  for each row execute function public.receipt_reads_clean_cpf();

-- =============================================================================
-- Limpeza única: o CPF sai dos nomes já gravados
-- =============================================================================

-- Os mercados: pelo gatilho novo (stores_clean_cpf), sem stores_keep_printed_name, que tomaria a troca pela casa
-- dando outro nome ao mercado (o nome com CPF iria para printed_name, e o mercado passaria a 'casa'). Gravar uma
-- coluna com o valor que ela tem faz o gatilho novo limpar as duas.
alter table public.stores disable trigger stores_keep_printed_name;

update public.stores s
  set name = s.name, printed_name = s.printed_name
  where public.name_without_cpf(s.name) is distinct from s.name
     or public.name_without_cpf(s.printed_name) is distinct from s.printed_name;

-- O nome guardado que ficou igual ao nome (a casa tinha tirado o CPF à mão, e agora o da nota também saiu) não é
-- outro nome: ele sai, e o mercado volta a ser 'nota', como stores_keep_printed_name faz quando a casa volta ao
-- nome da nota, salvo quando o CNPJ tem outro nome padrão (a casa escolheu o da nota). Fora desta limpeza, o nome
-- guardado nunca é igual ao nome.
update public.stores s
  set printed_name = null,
      named_by = case
        when exists (
          select 1 from public.store_names n
            where n.cnpj = s.cnpj and n.name is not null and n.name is distinct from s.name
        ) then s.named_by
        else 'nota'
      end
  where s.printed_name = s.name;

alter table public.stores enable trigger stores_keep_printed_name;

-- As leituras ainda guardadas (as de mais de 30 dias a limpeza diária já apaga), pelo gatilho novo.
update public.receipt_reads rr
  set store_name = rr.store_name
  where public.name_without_cpf(rr.store_name) is distinct from rr.store_name;

-- A base comum já não tinha CPF (20261020120000); só o nome em que sobrava um segundo CPF muda. Também nas
-- linhas que já podem ser lidas, como na limpeza daquela migração: a troca é desta migração, a mesma para toda a
-- base, e não diz nada de confirmação nenhuma. O dia em que a linha passa a ser lida fica como estava.
update public.shared_prices sp
  set store_name = public.shared_store_name(sp.store_name, sp.store_cnpj)
  where sp.store_name ~ '[0-9]{2}'
    and sp.store_name <> public.shared_store_name(sp.store_name, sp.store_cnpj);
