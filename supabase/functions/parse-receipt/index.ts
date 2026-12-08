// POST { image_paths } (ou { image_path }) -> lê as fotos da nota (já enviadas
// ao bucket "receipts", em ordem; nota comprida vem em partes, até MAX_PHOTOS),
// extrai os itens com IA e cria um rascunho de nota para o usuário revisar.
// As imagens podem ser fotos do papel ou prints da página da Sefaz com a nota.
// `access_key` (opcional): a chave do QR code, quando a Sefaz pediu o "não
// sou robô" e a nota veio pelos prints ou pela foto. Se a casa já tem uma nota com ela,
// devolve a existente (duplicate), sem gastar a IA; senão a nota guarda essa
// chave, a menos que a foto seja de outra nota, e o CNPJ dela acha o mercado
// quando a IA não leu um CNPJ válido (regras em accessKey.ts). Com a chave, a
// leitura sem nenhum item (só o topo ou o rodapé) não vira nota: 422 `no_items`,
// e a pendente continua no app; sem a data lida, a nota fica no mês da chave.
//
// Roda com o JWT do usuário: todas as leituras e escritas passam pela RLS,
// menos uma. O que a IA leu também vai para receipt_reads, com a chave secreta,
// e a nota guarda o id dessa leitura (read_id): só assim ela compartilha preço
// com outras casas (_shared/receiptRead.ts).
// Cada linha leva também o item genérico que a IA leu ("café em pó"), em
// receipt_items.generic_name, só para a revisão casar a nota com a lista;
// ele não vai para receipt_reads nem para os preços compartilhados.
// E o código do produto impresso na linha, em receipt_items.store_code: a nota
// confirmada o ensina à casa, e o produto que ele já ensinou (match_store_codes)
// vence o apelido e a sugestão da IA. Para receipt_reads (e os preços
// compartilhados) vai só o código de barras de 13 ou 14 dígitos (gtin), nunca
// o código interno.
//
// `classify` (opcional; true, 'any' ou 'products'): o "Escanear" do app, que não sabe o que fotografou. A IA diz
// primeiro se a foto é nota, produtos ou nada (products.ts). Produtos e nada voltam como { kind, products }, sem
// nada gravado e com as fotos apagadas; a nota segue para a leitura de sempre (com 'products', nem ela é lida).
// Essa primeira leitura conta na cota das fotos de produto ('product'), e a contagem só volta quando a nota que
// ela achou conta na cota das fotos: assim nenhuma chamada à IA sai de graça. Com a cota de produto no fim, o
// 'any' pula a classificação e lê como nota. Com `access_key` o pedido é sempre de nota, e `classify` não vale.
//
// As fotos da nota não ficam depois de lidas. A IA diz se alguma imagem mostra o CPF de alguém (shows_cpf): aí
// elas saem do bucket logo depois da leitura, e a nota nasce sem foto (photosAfterRead). As outras ficam só no
// rascunho, para a revisão: o banco tira as referências da nota confirmada (receipts_forget_photos), e a
// varredura de hora em hora (leave-household, modo drain) apaga o arquivo que nenhuma nota aponta. Se a remoção
// daqui falha, a mesma varredura o pega.
// Secrets: ANTHROPIC_API_KEY ou OPENROUTER_API_KEY (uma das duas);
// RECEIPT_MODEL e RECEIPT_PROVIDER ("anthropic" | "openrouter") opcionais.
// Com a chave da OpenRouter, ela é usada (padrão: DeepSeek V4.1 Flash).

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { type AiTicket, QuotaError, refundAiQuota, takeAiQuota } from '../_shared/aiQuota.ts';
import { publishableKey, secretKey } from '../_shared/apiKeys.ts';
import { ExtractionError, extractStructured, mediaTypeOf, toVisionImage, visionConfig } from '../_shared/vision.ts';
import { ALLOWED_HEADERS, callerHeaders } from '../_shared/caller.ts';
import { forgetReceiptRead, insertWithRead, receiptRead, saoPauloDay, saveReceiptRead } from '../_shared/receiptRead.ts';
import { noteStoreName } from '../_shared/storeNameCpf.ts';
import {
  duplicateBeforeRead,
  existingOnConflict,
  fallbackPurchasedAt,
  keyAfterRead,
  NO_ITEMS,
  photoIds,
  readWithoutItems,
  requestedAccessKey,
} from './accessKey.ts';
import {
  BOUGHT_RECEIPTS,
  type BoughtReceipt,
  boughtProducts,
  CATALOG_LIMIT,
  cleanReceipt,
  ExtractedReceiptSchema,
  imagePathsError,
  insertItems,
  instructions,
  isMissingColumn,
  itemStoreCodes,
  MAX_TOTAL_IMAGE_BYTES,
  photosAfterRead,
  promptCatalog,
  storeCodeMatches,
  storeWithName,
  SYSTEM,
  withStoreCodes,
} from './extract.ts';
import { afterClassification, classifyMode, cleanPhoto, PHOTO_SYSTEM, photoInstructions, PhotoSchema } from './products.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': ALLOWED_HEADERS,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

const config = visionConfig(['RECEIPT']);

/** O código do erro quando as fotos de produto do mês acabaram (o app mostra o aviso do limite). */
const PRODUCT_QUOTA = 'product_quota';

const STORE_PAGE = 1000;

const serverDb = () => createClient(Deno.env.get('SUPABASE_URL')!, secretKey());

async function findOrCreateStore(
  db: SupabaseClient,
  store: { name: string | null; cnpj: string | null; address: string | null },
): Promise<string | null> {
  // O nome como o banco o guarda, sem o CPF do MEI (_shared/storeNameCpf.ts): a loja sem CNPJ só é achada de novo
  // pelo nome guardado.
  const name = noteStoreName(store.name);
  if (!name && !store.cnpj) return null;

  // Sem CNPJ, pelo nome, comparado aqui: num ILIKE, "%", "_" e "*" no nome
  // que a IA leu seriam curingas e casariam com qualquer loja da casa.
  if (store.cnpj) {
    const { data: existing, error } = await db.from('stores').select('id').eq('cnpj', store.cnpj).limit(1).maybeSingle();
    if (error) throw error;
    if (existing) return existing.id;
  } else {
    // Página a página: a API devolve até 1000 linhas por pedido. Vale também o nome impresso da loja que a casa
    // renomeou (stores.printed_name); o banco antes da coluna só tem o nome.
    let columns = 'id, name, printed_name';
    for (let from = 0; ; from += STORE_PAGE) {
      const read = () => db.from('stores').select(columns).is('cnpj', null).order('id').range(from, from + STORE_PAGE - 1);
      let result = await read();
      if (result.error && columns.includes('printed_name') && isMissingColumn(result.error, 'printed_name')) {
        columns = 'id, name';
        result = await read();
      }
      if (result.error) throw result.error;
      const unnamed = (result.data ?? []) as unknown as { id: string; name: string; printed_name?: string | null }[];
      const existing = storeWithName(unnamed, name!);
      if (existing) return existing.id;
      if (unnamed.length < STORE_PAGE) break;
    }
  }

  const { data, error } = await db
    .from('stores')
    .insert({ name: name ?? `CNPJ ${store.cnpj}`, cnpj: store.cnpj, address: store.address })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}

/** A nota da casa com esta chave de acesso (a RLS só mostra as da casa). */
async function receiptWithKey(db: SupabaseClient, accessKey: string): Promise<string | null> {
  const { data, error } = await db.from('receipts').select('id').eq('access_key', accessKey).maybeSingle();
  if (error) throw error;
  return data?.id ?? null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Método não suportado.' }, 405);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, publishableKey(), { global: { headers: callerHeaders(req) } });

  const { data: auth } = await db.auth.getUser();
  if (!auth.user) return json({ error: 'Não autenticado.' }, 401);

  const { data: householdId } = await db.rpc('current_household_id');
  if (!householdId) return json({ error: 'Crie ou entre em uma família primeiro.' }, 403);

  if (!config.apiKey) {
    return json({ error: 'Leitura de nota não configurada: falta a chave da IA no Supabase.' }, 503);
  }

  let body: { image_path?: unknown; image_paths?: unknown; access_key?: unknown; classify?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Corpo inválido.' }, 400);
  }
  const imagePaths = Array.isArray(body.image_paths) ? body.image_paths : [body.image_path];
  const pathsError = imagePathsError(imagePaths, householdId);
  if (pathsError) return json(pathsError, 400);
  const givenKey = requestedAccessKey(body.access_key);
  if (givenKey === 'invalid') return json({ error: 'Chave de acesso inválida.' }, 400);
  // Com a chave do QR, a foto é de uma nota: não há o que classificar.
  const classify = givenKey ? null : classifyMode(body.classify);
  const findByKey = (key: string) => receiptWithKey(db, key);
  // Nota do QR já na casa (lida por outra pessoa enquanto esta fotografava):
  // abre a existente, antes de baixar as fotos e gastar a IA.
  let existingBefore;
  try {
    existingBefore = await duplicateBeforeRead(givenKey, findByKey);
  } catch (err) {
    console.error('db error', err);
    return json({ error: 'Falha ao ler as notas.' }, 500);
  }
  if (existingBefore) return json({ receipt_id: existingBefore, duplicate: true });
  const images = [];
  let totalBytes = 0;
  for (const path of imagePaths as string[]) {
    const mediaType = mediaTypeOf(path);
    if (!mediaType) return json({ error: 'Formato de imagem não suportado.' }, 400);
    const { data: blob, error: downloadError } = await db.storage.from('receipts').download(path);
    if (downloadError || !blob) return json({ error: 'Imagem não encontrada.' }, 404);
    // Todas juntas vão num pedido só à IA: passando do que ele aceita, o app apaga as fotos e a pessoa manda menos.
    totalBytes += blob.size;
    if (totalBytes > MAX_TOTAL_IMAGE_BYTES) {
      return json({ error: 'As fotos juntas ficaram grandes demais para uma leitura. Mande menos fotos de uma vez.' }, 413);
    }
    try {
      images.push(await toVisionImage(blob, mediaType));
    } catch (err) {
      // Foto grande demais: responde com o motivo, e o app apaga as fotos enviadas.
      if (err instanceof ExtractionError) return json({ error: err.message }, err.status);
      throw err;
    }
  }

  // O "Escanear" não sabe o que fotografou: a IA diz primeiro o que é. Conta na cota das fotos de produto, e essa
  // contagem só volta mais abaixo, quando a nota achada conta na cota das fotos.
  let productTicket: AiTicket | null = null;
  // A cota de produto acabou e a foto foi lida direto como nota: se não for nota, é este o aviso que volta.
  let productQuotaOver: string | null = null;
  if (classify) {
    try {
      productTicket = await takeAiQuota(db, 'product');
    } catch (err) {
      if (!(err instanceof QuotaError)) throw err;
      if (err.status !== 429 || classify === 'products') return json({ error: err.message, code: err.status === 429 ? PRODUCT_QUOTA : undefined }, err.status);
      productQuotaOver = err.message;
    }
  }
  if (classify && productTicket) {
    let photo;
    try {
      photo = cleanPhoto(
        await extractStructured({
          config,
          schema: PhotoSchema,
          schemaName: 'photo',
          system: PHOTO_SYSTEM,
          prompt: photoInstructions(images.length),
          images,
          subject: 'a foto',
        }),
      );
    } catch (err) {
      // A IA falhou (ou recusou por engano): a foto não conta no limite do mês.
      if (!(err instanceof ExtractionError && err.status === 422)) await refundAiQuota(productTicket);
      if (err instanceof ExtractionError) return json({ error: err.message }, err.status);
      throw err;
    }
    if (afterClassification(classify, photo.kind) === 'answer') {
      // Produtos, ou nada: as fotos não ficam guardadas (o app também as apaga; falha aqui só fica no log).
      const { error: removeError } = await db.storage.from('receipts').remove(imagePaths as string[]);
      if (removeError) console.warn('parse-receipt: photos not removed after the product read');
      return json({ kind: photo.kind, products: photo.products });
    }
  }

  // Os produtos que a IA vê: os mais comprados nas notas mais novas e, depois,
  // os cadastrados por último (promptCatalog). Sem as compras, só os mais novos.
  // As compras vêm pelas notas da casa (índice household_id + purchased_at) e
  // os itens de cada uma (índice receipt_id + position): pela receipt_items
  // direto, sem índice na casa nem na data, a busca varreria as linhas de todas as casas.
  const [newestResult, boughtResult] = await Promise.all([
    db.from('products').select('id, name').order('created_at', { ascending: false }).order('id').limit(CATALOG_LIMIT),
    db
      .from('receipts')
      .select('receipt_items(position, product:products(id, name))')
      .eq('household_id', householdId)
      .order('purchased_at', { ascending: false })
      .order('id')
      .limit(BOUGHT_RECEIPTS),
  ]);
  if (newestResult.error) return json({ error: 'Falha ao ler produtos.' }, 500);
  if (boughtResult.error) console.warn('parse-receipt: purchases not read for the catalog', boughtResult.error.code);
  const catalog = promptCatalog(boughtProducts((boughtResult.data ?? []) as unknown as BoughtReceipt[]), newestResult.data ?? []);

  let ticket;
  try {
    ticket = await takeAiQuota(db, 'photo');
  } catch (err) {
    if (err instanceof QuotaError) return json({ error: err.message }, err.status);
    throw err;
  }
  // A nota conta na cota das fotos: a classificação que a achou deixa de contar na de produto.
  if (productTicket) await refundAiQuota(productTicket);

  let extracted;
  try {
    extracted = await extractStructured({
      config,
      schema: ExtractedReceiptSchema,
      schemaName: 'receipt',
      system: SYSTEM,
      prompt: instructions(catalog, images.length),
      images,
      subject: 'a nota',
    });
  } catch (err) {
    // A IA falhou (ou recusou por engano): a leitura não conta no limite do mês.
    if (!(err instanceof ExtractionError && err.status === 422)) await refundAiQuota(ticket);
    if (err instanceof ExtractionError) return json({ error: err.message }, err.status);
    throw err;
  }

  // A foto com o CPF de alguém não fica nem no rascunho: sai do bucket já, logo depois da leitura, e a nota nasce
  // sem ela. Também quando a leitura não vira nota (a imagem que não é nota, os prints sem os itens): o app apaga
  // as fotos de uma resposta de erro, mas o CPF não fica esperando por ele. A falha fica só no log, sem caminho nem
  // CPF (a varredura de hora em hora apaga o arquivo que nenhuma nota aponta).
  const photos = photosAfterRead(imagePaths as string[], extracted.shows_cpf);
  if (photos.remove.length) {
    // Nem a falha que o Storage joga, em vez de devolver, derruba a leitura que já deu certo.
    const removed = await db.storage.from('receipts').remove(photos.remove).catch((error: unknown) => ({ error }));
    if (removed.error) console.warn(`parse-receipt: ${photos.remove.length} photos showing a CPF not removed after the read`);
  }

  if (!extracted.is_receipt) {
    if (productQuotaOver) return json({ error: `${productQuotaOver} Esta foto foi lida como nota, e não parece ser uma.`, code: PRODUCT_QUOTA }, 422);
    return json({ error: 'A imagem não parece ser uma nota fiscal de compra.' }, 422);
  }

  const descriptions = extracted.items.map((i) => i.raw_description.trim()).filter(Boolean);
  const { data: aliasRows } = await db.rpc('match_aliases', { p_descriptions: descriptions });
  const aliasMatches = new Map<string, string>(
    ((aliasRows ?? []) as { description: string; product_id: string }[]).map((r) => [r.description, r.product_id]),
  );
  const receipt = cleanReceipt(extracted, new Set(catalog.map((p) => p.id)), aliasMatches);
  // A nota do QR sem itens (os prints só do topo ou do rodapé) não vira nota: a pendente fica no app, para os
  // prints da lista de itens. A leitura conta no limite do mês, como a imagem que não é nota (a IA leu; só a
  // falha da IA devolve o uso, senão daria para pedir leituras sem fim sem gastar a cota).
  if (readWithoutItems(givenKey, receipt.items.length)) {
    return json(
      { error: 'Não achei os itens da nota nas imagens. Mande de novo junto com a lista de itens (nos prints da Sefaz ou na foto do papel).', code: NO_ITEMS },
      422,
    );
  }

  try {
    // A chave do QR vale mais que a lida na foto, menos quando a foto é de outra nota.
    const { key: accessKey, existing, mismatch } = await keyAfterRead(givenKey, receipt.accessKey, findByKey);
    if (mismatch) console.warn('parse-receipt: the photo is not the note whose QR code was read; keeping the key read from the photo');
    if (existing) return json({ receipt_id: existing, duplicate: true });

    // Sem CNPJ lido, o da chave do QR acha o mercado da casa; a leitura do servidor fica só com o que a IA leu.
    const ids = photoIds({ accessKey: receipt.accessKey, cnpj: receipt.cnpj }, givenKey, mismatch);
    const storeId = await findOrCreateStore(db, {
      name: receipt.storeName,
      cnpj: ids.storeCnpj,
      address: receipt.address,
    });

    // O produto que o código de cada linha já ensinou à casa vence o apelido e a sugestão da IA: o daquele
    // mercado (o CNPJ da loja da nota, com que a confirmação aprende) e, sem ele, o do código de barras.
    // O banco de antes da função, ou uma falha nela: a nota fica como antes.
    let items = receipt.items;
    const codes = itemStoreCodes(items);
    if (codes.length) {
      const { data: codeRows, error: codeError } = await db.rpc('match_store_codes', { p_store_cnpj: ids.storeCnpj, p_codes: codes });
      items = withStoreCodes(items, storeCodeMatches(codeRows as { code: string; product_id: string }[] | null, codeError));
    }

    // A leitura antes da nota: a nota nasce apontando para ela. Sem leitura
    // (o banco ainda sem a tabela, a chave secreta faltando), a nota é salva do
    // mesmo jeito, só não compartilha preço.
    let readId = await saveReceiptRead(
      serverDb,
      receiptRead({
        householdId,
        source: 'ai',
        // A chave e o CNPJ que a IA leu na foto, não os da chave que o app mandou (essa é do QR que o celular
        // leu: a nota guarda, o mercado usa o CNPJ dela, mas o servidor não a viu).
        accessKey: ids.read.accessKey,
        cnpj: ids.read.cnpj,
        storeName: receipt.storeName,
        purchasedOn: saoPauloDay(receipt.purchasedAt),
        // Sem a linha de preço que a nota não imprimiu (quantidade e preço unitário ilegíveis): ela não compartilha.
        lines: receipt.readLines,
      }),
    );
    const dropRead = () => (readId ? forgetReceiptRead(serverDb, readId) : Promise.resolve());

    const saved = await insertWithRead<{ id: string }>(
      (withRead) =>
        db
          .from('receipts')
          .insert({
            ...(withRead ? { read_id: withRead } : {}),
            store_id: storeId,
            // Sem a data lida (os prints sem o rodapé), o mês da chave: a nota pendente de outro mês não cai no de hoje.
            purchased_at: receipt.purchasedAt ?? fallbackPurchasedAt(accessKey),
            total: receipt.total,
            access_key: accessKey,
            ...photos.row,
            source: 'ai',
            status: 'draft',
          })
          .select('id')
          .single(),
      readId,
      dropRead,
    );
    readId = saved.readId;
    const { data: created, error: receiptError } = saved;
    if (receiptError || !created) {
      await dropRead();
      // Mesma chave gravada ao mesmo tempo por outra leitura: vale a que chegou antes.
      const first = await existingOnConflict(receiptError, accessKey, findByKey);
      if (first) return json({ receipt_id: first, duplicate: true });
      throw receiptError ?? new Error('receipt not returned');
    }

    if (items.length) {
      // Com o item genérico e o código de cada linha; o banco de antes de cada coluna recebe as linhas sem ela (insertItems).
      const { error: itemsError } = await insertItems(
        (rows) => db.from('receipt_items').insert(rows),
        items.map((item) => ({ ...item, receipt_id: created.id })),
      );
      if (itemsError) {
        await db.from('receipts').delete().eq('id', created.id);
        await dropRead();
        throw itemsError;
      }
    }

    return json({ receipt_id: created.id, duplicate: false, items: items.length });
  } catch (err) {
    console.error('db error', err);
    // Nenhuma nota ficou desta leitura (se os itens falharam, ela foi apagada acima): ela não conta no limite do mês.
    await refundAiQuota(ticket).catch((e) => console.error('refund_ai failed', e));
    return json({ error: 'Falha ao salvar a nota.' }, 500);
  }
});
