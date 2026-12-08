// Apaga as fotos de uma casa (<bucket>/<casa>/<arquivo>) depois que o banco
// já apagou a casa, a partir da fila household_file_cleanup (quem falhar
// fica para a próxima vez). Usado por leave-household (sair da casa e o
// agendamento) e por delete-account (as casas em que a pessoa era a última).
// E, só no agendamento (leave-household, modo drain), as fotos do bucket
// "receipts" com mais de uma hora (forgetReceiptPhotos): nenhuma nota guarda
// foto, e a parse-receipt apaga as fotos logo depois de baixá-las, então ali só
// sobra o que ela não conseguiu apagar.
// Sem rede: testado em householdFiles.test.ts com um Storage e uma fila falsos.

import type { SupabaseClient } from '@supabase/supabase-js';

export const BUCKETS = ['receipts', 'health', 'documents'] as const;

/** O pedaço da API de Storage que a limpeza usa. */
export interface BucketApi {
  list(prefix: string, options: { limit: number }): Promise<{ data: { name: string; id: string | null }[] | null; error: unknown }>;
  remove(paths: string[]): Promise<{ data: unknown[] | null; error: unknown }>;
}

const PAGE = 100;

/** Apaga tudo em <bucket>/<casa>/ em cada bucket. Devolve quantos arquivos saíram. */
export async function removeHouseholdFiles(bucket: (name: string) => BucketApi, householdId: string): Promise<number> {
  let removed = 0;
  for (const name of BUCKETS) {
    const api = bucket(name);
    for (;;) {
      const listed = await api.list(householdId, { limit: PAGE });
      if (listed.error) throw listed.error;
      // Pastas vêm sem id; as fotos ficam direto na pasta da casa.
      const paths = (listed.data ?? []).filter((file) => file.id).map((file) => `${householdId}/${file.name}`);
      if (!paths.length) break;
      const result = await api.remove(paths);
      if (result.error) throw result.error;
      const count = result.data?.length ?? 0;
      removed += count;
      // Nada apagado: não fica em laço.
      if (!count) break;
    }
  }
  return removed;
}

/** A fila household_file_cleanup, vista pela função. */
export interface CleanupQueue {
  pending(limit: number): Promise<{ householdId: string; attempts: number }[]>;
  done(householdId: string): Promise<void>;
  failed(householdId: string, attempts: number): Promise<void>;
}

/** Limpa as casas da fila (as que falharam menos vezes primeiro). */
export async function drainCleanupQueue(
  queue: CleanupQueue,
  bucket: (name: string) => BucketApi,
  limit = 5,
): Promise<{ done: string[]; failed: string[] }> {
  const result = { done: [] as string[], failed: [] as string[] };
  for (const { householdId, attempts } of await queue.pending(limit)) {
    try {
      await removeHouseholdFiles(bucket, householdId);
      await queue.done(householdId);
      result.done.push(householdId);
    } catch (err) {
      console.error('file cleanup failed', householdId, err);
      await queue.failed(householdId, attempts + 1);
      result.failed.push(householdId);
    }
  }
  return result;
}

/** A fila household_file_cleanup no banco, pela chave secreta (o app não a lê). */
export function adminCleanupQueue(admin: SupabaseClient): CleanupQueue {
  return {
    pending: async (limit) => {
      const { data: rows, error } = await admin
        .from('household_file_cleanup')
        .select('household_id, attempts')
        .order('attempts')
        .order('requested_at')
        .limit(limit);
      if (error) throw error;
      return (rows ?? []).map((row) => ({ householdId: row.household_id as string, attempts: row.attempts as number }));
    },
    done: async (householdId) => {
      await admin.from('household_file_cleanup').delete().eq('household_id', householdId);
    },
    failed: async (householdId, attempts) => {
      await admin.from('household_file_cleanup').update({ attempts }).eq('household_id', householdId);
    },
  };
}

/** Limpa as fotos das casas da fila com a chave secreta. */
export function drainHouseholdFiles(admin: SupabaseClient, limit?: number): Promise<{ done: string[]; failed: string[] }> {
  return drainCleanupQueue(adminCleanupQueue(admin), (name) => admin.storage.from(name), limit);
}

// As fotos das notas já lidas -----------------------------------------------------------------------------

/** Quantos caminhos a varredura pede ao banco de uma vez (receipt_photos_to_forget aceita de 1 a 1000). */
export const FORGOTTEN_PHOTOS_LIMIT = 1000;

/** Quantos caminhos vão em cada pedido de remoção ao Storage. */
export const PHOTO_REMOVE_BATCH = 100;

/** As fotos do bucket "receipts" com mais de uma hora (todas: nenhuma nota aponta para foto), vistas pela função. */
export interface ForgottenPhotos {
  /** Até `limit` caminhos, dos mais antigos (receipt_photos_to_forget); null com o banco ainda sem a função. */
  list(limit: number): Promise<string[] | null>;
  remove(paths: string[]): Promise<{ data: unknown[] | null; error: unknown }>;
}

/**
 * Apaga do bucket "receipts" as fotos com mais de uma hora, sem olhar nota (receipt_photos_to_forget; nenhuma nota
 * guarda foto, receipts_forget_photos): a da leitura cuja remoção falhou, com CPF ou sem, a da parse-receipt de
 * antes, a enviada sem chegar a ser lida (a falha de rede no meio do caminho). Um pedido ao banco,
 * de até `limit`, e as remoções em lotes de `batch`: o lote que falha só conta, e o resto segue; o que sobrar, a
 * próxima hora pega. Devolve só as contas, que é o que vai para o log (nada de caminho).
 */
export async function forgetReceiptPhotos(
  photos: ForgottenPhotos,
  limit = FORGOTTEN_PHOTOS_LIMIT,
  batch = PHOTO_REMOVE_BATCH,
): Promise<{ removed: number; failed: number }> {
  const paths = await photos.list(limit);
  if (paths === null) {
    console.warn('receipt_photos_to_forget is not in the database yet');
    return { removed: 0, failed: 0 };
  }
  let removed = 0;
  let failed = 0;
  for (let start = 0; start < paths.length; start += batch) {
    const part = paths.slice(start, start + batch);
    const result = await photos.remove(part).catch((error: unknown) => ({ data: null, error }));
    if (result.error) failed += part.length;
    // O que o Storage não devolve já tinha saído (outra remoção chegou antes): não é falha.
    else removed += result.data?.length ?? 0;
  }
  if (failed) console.warn(`receipt photo sweep: ${failed} of ${paths.length} photos not removed`);
  return { removed, failed };
}

/** As fotos esquecidas no banco e no Storage, pela chave secreta (o app não chama receipt_photos_to_forget). */
export function adminForgottenPhotos(admin: SupabaseClient): ForgottenPhotos {
  return {
    list: async (limit) => {
      const { data, error } = await admin.rpc('receipt_photos_to_forget', { p_limit: limit });
      if (error) {
        // A função publicada antes da migração: nada a varrer ainda.
        if (error.code === 'PGRST202' || error.code === '42883') return null;
        throw error;
      }
      return ((data ?? []) as unknown[]).filter((path): path is string => typeof path === 'string');
    },
    remove: (paths) => admin.storage.from('receipts').remove(paths),
  };
}

/** Varre as fotos das notas já lidas com a chave secreta. */
export function forgetReadReceiptPhotos(admin: SupabaseClient, limit?: number): Promise<{ removed: number; failed: number }> {
  return forgetReceiptPhotos(adminForgottenPhotos(admin), limit);
}
