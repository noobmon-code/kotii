-- As fotos das notas não ficam depois de lidas (decisão do dono, 2026-12-08: "As fotos das notas podem ser
-- apagadas depois de lidas, sempre que ler o CPF de alguém, apague"; e depois: "apague todas logo depois da
-- leitura, economiza servidor tb"). A parse-receipt desta versão apaga as fotos do bucket logo depois que a IA as
-- lê, com CPF ou sem, e a nota nasce sem foto; a revisão do rascunho não mostra mais a foto.
--
-- 1. receipts_forget_photos: nenhuma nota aponta para foto. Vale em toda gravação de nota, rascunho ou
--    confirmada, de qualquer versão do app ou da função (a parse-receipt de antes grava o caminho no rascunho).
--    Só mexe na linha que está sendo gravada (NEW), então roda como quem grava.
-- 2. As notas de antes perdem as referências uma vez, aqui (os rascunhos também).
-- 3. receipt_photos_to_forget: as fotos do bucket "receipts" com mais de uma hora (a da leitura cuja remoção
--    falhou, a da parse-receipt de antes, a enviada sem que nascesse nota). Nenhuma nota aponta para foto (1),
--    então basta a idade; a hora de folga é a da leitura em curso. O banco não deixa apagar uma linha de
--    storage.objects direto (só pela API do Storage, que apaga o arquivo também): quem apaga é a função
--    leave-household, no modo drain, com a chave secreta.
-- 4. request_household_file_cleanup, que o pg_cron (household-file-cleanup, de hora em hora) já chama, também
--    chama a função quando há foto assim, e não só quando há casa apagada na fila.
--
-- Publique a parse-receipt e a leave-household desta versão junto com esta migração. Em qualquer ordem nada
-- quebra: a leave-household de antes ignora as fotos (só limpa a fila das casas), e a desta versão, sem a função
-- do banco, não varre nada; a parse-receipt de antes grava o caminho, que o gatilho tira, e a varredura apaga o
-- arquivo uma hora depois.

-- 1. Nenhuma nota aponta para foto -------------------------------------------------------------------------

create function public.receipts_forget_photos()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.image_path := null;
  new.extra_image_paths := '{}';
  return new;
end;
$$;

revoke execute on function public.receipts_forget_photos() from public, anon, authenticated;

-- No insert e no update, de qualquer status. Os checks de image_path e extra_image_paths (no máximo 5, todas na
-- pasta da casa) ficam, e aceitam o vazio.
create trigger receipts_forget_photos
  before insert or update on public.receipts
  for each row
  when (new.image_path is not null or cardinality(new.extra_image_paths) > 0)
  execute function public.receipts_forget_photos();

-- 2. As notas de antes ------------------------------------------------------------------------------------
-- Só image_path e extra_image_paths: o gatilho do comparativo (receipts_share_prices, depois de mudar status) e o
-- de quem pagou (receipts_paid_by_member, de paid_by) não disparam. Os arquivos saem na próxima varredura.

update public.receipts
   set image_path = null, extra_image_paths = '{}'
 where image_path is not null or cardinality(extra_image_paths) > 0;

-- 3. As fotos que sobraram --------------------------------------------------------------------------------

/**
 * Os caminhos (storage.objects.name) do bucket "receipts" criados há mais de uma hora, dos mais antigos para os
 * mais novos, até p_limit (de 1 a 1000). Nenhuma nota aponta para foto (receipts_forget_photos), então nenhum
 * desses arquivos serve mais: a hora de folga é a da leitura (o app envia as fotos e a parse-receipt as lê depois).
 * Só para a função leave-household, com a chave secreta.
 */
create function public.receipt_photos_to_forget(p_limit integer default 200)
returns setof text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'p_limit must be between 1 and 1000' using errcode = '22023';
  end if;
  return query
    select o.name
      from storage.objects o
     where o.bucket_id = 'receipts'
       and o.created_at < now() - interval '1 hour'
     order by o.created_at, o.name
     limit p_limit;
end;
$$;

revoke execute on function public.receipt_photos_to_forget(integer) from public, anon, authenticated;
grant execute on function public.receipt_photos_to_forget(integer) to service_role;

-- 4. O agendamento também chama pelas fotos ---------------------------------------------------------------
-- O corpo de 20261007180000_cron_calls_without_api_key.sql, com a pergunta das fotos: sem casa na fila e sem foto
-- esquecida, nada é chamado (nem os segredos são lidos).

create or replace function public.request_household_file_cleanup()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  base_url text;
  secret text;
begin
  if not exists (select 1 from public.household_file_cleanup)
    and not exists (select 1 from public.receipt_photos_to_forget(1)) then
    return null;
  end if;
  select s.decrypted_secret into base_url from vault.decrypted_secrets s where s.name = 'project_url';
  select s.decrypted_secret into secret from vault.decrypted_secrets s where s.name = 'cleanup_cron_secret';
  if coalesce(base_url, '') = '' or coalesce(secret, '') = '' then
    raise exception 'Faltam os segredos project_url e cleanup_cron_secret no Vault para limpar as fotos das casas apagadas e das notas já lidas (ver README, "Limpeza das fotos")';
  end if;
  return net.http_post(
    url := rtrim(base_url, '/') || '/functions/v1/leave-household',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cleanup-secret', secret),
    body := '{"drain": true}'::jsonb,
    timeout_milliseconds := 10000
  );
end;
$$;

revoke all on function public.request_household_file_cleanup() from public, anon, authenticated;
