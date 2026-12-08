-- A moderação dos nomes dos mercados sem os números de poucas casas (decisão do dono em 08/12/2026: com a base
-- pequena de hoje, um número que vem de menos de 5 casas ou pessoas é um vazamento).
--
-- A store_names_for_review (20261023120000_store_standard_names.sql) devolvia, de cada CNPJ, em quantas casas o
-- mercado está (também 1) e cada apelido que uma casa deu a ele, com quantas casas deram cada um. Com poucas casas,
-- isso diz à moderação que uma casa conhecida compra naquele endereço, e como ela chama o mercado (um texto que a
-- casa escreveu). Agora:
-- 1. Abaixo de 5 casas, o número de casas sai null ("menos de 5" no app). Zero não acontece: a lista só tem CNPJ
--    de mercado de alguma casa. De 5 em diante, o número.
-- 2. O apelido que menos de 5 casas deram não sai. Os apelidos se juntam pelo texto que a moderação vê: sem
--    diferença de maiúsculas, como antes, e agora depois de tirar o CPF ("Zé" e "Zé CPF 123..." são o mesmo
--    apelido); cada casa conta uma vez, e o texto que sai é o jeito que mais casas escreveram (antes, o menor).
--    Os que saem vêm com o número, sempre 5 ou mais.
-- O resto é o de antes, conferido de novo: o nome e o endereço impressos nas notas são os da loja (vêm da leitura
-- da nota, pela Sefaz ou pela foto; a casa só renomeia o mercado, e o nome da nota fica guardado em printed_name;
-- o endereço o app nunca muda), o mais comum entre as casas, sem dizer quantas; o que a Receita disse é do CNPJ; e
-- os nomes padrão das outras lojas da mesma empresa foram escolhidos pela Receita ou pela moderação, com o número
-- de lojas (CNPJs), não de casas. As outras funções da moderação (is_moderator, review_store_name,
-- lookup_store_name_again) não devolvem nada das casas.
--
-- A assinatura, a conferência da moderação e as permissões são as de antes (create or replace mantém as
-- permissões; elas vão escritas de novo abaixo mesmo assim). O app de antes recebe null no número sem quebrar: ele
-- escreve "em null casas" até ser atualizado (só a moderação vê a tela).

create or replace function public.store_names_for_review()
returns table (
  cnpj text,
  name text,
  source text,
  reviewed_at timestamptz,
  receita_status text,
  receita_name text,
  receita_trade_name text,
  receita_activity text,
  note_name text,
  address text,
  households int,
  nicknames jsonb,
  company_names jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_moderator() then
    raise exception 'Só a moderação vê os nomes dos mercados.' using errcode = '42501';
  end if;
  return query
    select n.cnpj, n.name, n.source, n.reviewed_at, n.receita_status, n.receita_name, n.receita_trade_name,
      n.receita_activity,
      (select x.note
         from (
           select public.shared_store_name(coalesce(s.printed_name, case when s.named_by <> 'padrao' then s.name end), n.cnpj) as note
             from public.stores s where s.cnpj = n.cnpj
         ) x
         where x.note <> 'CNPJ ' || n.cnpj
         group by x.note order by count(*) desc, x.note limit 1),
      (select s.address from public.stores s
         where s.cnpj = n.cnpj and nullif(trim(s.address), '') is not null
         group by s.address order by count(*) desc, s.address limit 1),
      -- Em quantas casas: só de 5 em diante. (Uma casa tem um mercado por CNPJ, mas conta a casa, não o mercado.)
      (select case when count(distinct s.household_id) >= 5 then count(distinct s.household_id)::int end
         from public.stores s where s.cnpj = n.cnpj),
      coalesce((
        select jsonb_agg(jsonb_build_object('name', k.name, 'households', k.households) order by k.households desc, k.name)
          from (
            -- O texto do apelido: o jeito que mais casas escreveram (no empate, o menor).
            select mode() within group (order by g.name) as name, count(distinct g.household_id)::int as households
              from (
                select public.shared_store_name(s.name, n.cnpj) as name, s.household_id
                  from public.stores s
                  where s.cnpj = n.cnpj and s.named_by = 'casa' and s.printed_name is not null
              ) g
              where g.name <> 'CNPJ ' || n.cnpj
              group by lower(g.name)
              -- O apelido de menos de 5 casas não sai.
              having count(distinct g.household_id) >= 5
          ) k
      ), '[]'::jsonb),
      coalesce((
        select jsonb_agg(jsonb_build_object('name', c.name, 'stores', c.stores) order by c.stores desc, c.name)
          from (
            select o.name, count(*)::int as stores
              from public.store_names o
              where left(o.cnpj, 8) = left(n.cnpj, 8) and o.cnpj <> n.cnpj and o.name is not null
              group by o.name
          ) c
      ), '[]'::jsonb)
    from public.store_names n
    where exists (select 1 from public.stores s where s.cnpj = n.cnpj)
    order by n.cnpj;
end;
$$;

revoke execute on function public.store_names_for_review() from public, anon;
grant execute on function public.store_names_for_review() to authenticated;
