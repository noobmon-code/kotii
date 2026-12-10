-- Exames: o laudo em PDF, além das fotos.
--
-- O bucket "health" (fotos de exames, fichas de treino e planos de dieta)
-- aceitava só fotos de até 5 MB (20261007130000_storage_limits.sql). O
-- laboratório costuma mandar o resultado em PDF, e o exame passa a aceitar o
-- arquivo como veio, sem print nem foto da tela. 10 MB cobrem um laudo
-- escaneado de várias páginas. O app reduz as fotos antes de enviar (bem
-- abaixo de 5 MB), então na prática o limite maior só vale para o PDF. Os
-- outros buckets (notas e documentos) continuam só com fotos de até 5 MB.
--
-- As colunas que apontam para os arquivos não mudam: o check de
-- 20261007130000 só confere a pasta da casa, e o PDF fica nela como as fotos.

update storage.buckets
  set file_size_limit = 10 * 1024 * 1024,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
  where id = 'health';
