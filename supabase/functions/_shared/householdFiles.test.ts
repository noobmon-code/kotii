import { assertEquals, assertRejects } from '@std/assert';
import type { SupabaseClient } from '@supabase/supabase-js';

import {
  adminForgottenPhotos,
  type BucketApi,
  type CleanupQueue,
  drainCleanupQueue,
  forgetReceiptPhotos,
  type ForgottenPhotos,
  PHOTO_REMOVE_BATCH,
  removeHouseholdFiles,
} from './householdFiles.ts';

function fakeStorage(files: Record<string, string[]>, { stuck = false } = {}) {
  const calls: string[] = [];
  const bucket = (name: string): BucketApi => ({
    list: (prefix, { limit }) => {
      calls.push(`list ${name}/${prefix}`);
      const inFolder = (files[name] ?? []).filter((path) => path.startsWith(`${prefix}/`));
      const data = inFolder.slice(0, limit).map((path) => ({ name: path.slice(prefix.length + 1), id: path }));
      return Promise.resolve({ data, error: null });
    },
    remove: (paths) => {
      calls.push(`remove ${name} ${paths.length}`);
      if (stuck) return Promise.resolve({ data: [], error: null });
      files[name] = (files[name] ?? []).filter((path) => !paths.includes(path));
      return Promise.resolve({ data: paths, error: null });
    },
  });
  return { bucket, calls, files };
}

Deno.test('apaga só a pasta da casa, em todos os buckets, página por página', async () => {
  const many = Array.from({ length: 150 }, (_, i) => `casa-1/${i}.jpg`);
  const storage = fakeStorage({
    receipts: [...many, 'casa-2/fica.jpg'],
    health: ['casa-1/exame.jpg'],
    documents: ['casa-2/rg.jpg'],
  });
  assertEquals(await removeHouseholdFiles(storage.bucket, 'casa-1'), 151);
  assertEquals(storage.files.receipts, ['casa-2/fica.jpg']);
  assertEquals(storage.files.health, []);
  assertEquals(storage.files.documents, ['casa-2/rg.jpg']);
});

Deno.test('para quando nada é apagado, em vez de ficar em laço', async () => {
  const storage = fakeStorage({ receipts: ['casa-1/a.jpg'] }, { stuck: true });
  assertEquals(await removeHouseholdFiles(storage.bucket, 'casa-1'), 0);
  assertEquals(storage.calls.filter((c) => c.startsWith('remove')).length, 1);
});

Deno.test('erro do Storage sobe', async () => {
  const bucket = (): BucketApi => ({
    list: () => Promise.resolve({ data: null, error: new Error('falhou') }),
    remove: () => Promise.resolve({ data: null, error: null }),
  });
  await assertRejects(() => removeHouseholdFiles(bucket, 'casa-1'), Error, 'falhou');
});

Deno.test('fila: tira da fila o que limpou e conta a falha do resto', async () => {
  const rows = new Map([['casa-1', 0], ['casa-2', 2]]);
  const queue: CleanupQueue = {
    pending: (limit) =>
      Promise.resolve([...rows].sort((a, b) => a[1] - b[1]).slice(0, limit).map(([householdId, attempts]) => ({ householdId, attempts }))),
    done: (id) => Promise.resolve(void rows.delete(id)),
    failed: (id, attempts) => Promise.resolve(void rows.set(id, attempts)),
  };
  const storage = fakeStorage({ receipts: ['casa-1/a.jpg', 'casa-2/b.jpg'] });
  const flaky = (name: string): BucketApi => {
    const api = storage.bucket(name);
    return {
      list: (prefix, options) =>
        prefix === 'casa-2' ? Promise.resolve({ data: null, error: new Error('fora do ar') }) : api.list(prefix, options),
      remove: api.remove,
    };
  };
  assertEquals(await drainCleanupQueue(queue, flaky), { done: ['casa-1'], failed: ['casa-2'] });
  assertEquals([...rows], [['casa-2', 3]]);
  assertEquals(storage.files.receipts, ['casa-2/b.jpg']);
});

// As fotos das notas já lidas ------------------------------------------------------------------------------

function fakeForgotten(paths: string[], { failing = new Set<number>(), gone = new Set<string>() } = {}) {
  const asked: number[] = [];
  const batches: string[][] = [];
  const photos: ForgottenPhotos = {
    list: (limit) => {
      asked.push(limit);
      return Promise.resolve(paths.slice(0, limit));
    },
    remove: (part) => {
      batches.push(part);
      if (failing.has(batches.length)) return Promise.resolve({ data: null, error: new Error('fora do ar') });
      return Promise.resolve({ data: part.filter((path) => !gone.has(path)), error: null });
    },
  };
  return { photos, asked, batches };
}

const many = (n: number) => Array.from({ length: n }, (_, i) => `casa-1/${i}.jpg`);

Deno.test('fotos esquecidas: um pedido ao banco e as remoções em lotes, com as contas', async () => {
  const fake = fakeForgotten(many(250));
  assertEquals(await forgetReceiptPhotos(fake.photos), { removed: 250, failed: 0 });
  assertEquals(fake.asked, [1000]);
  assertEquals(fake.batches.map((b) => b.length), [PHOTO_REMOVE_BATCH, PHOTO_REMOVE_BATCH, 50]);
  // Em ordem, sem repetir nem pular.
  assertEquals(fake.batches.flat(), many(250));
});

Deno.test('fotos esquecidas: até o limite pedido, e nada a fazer sem foto', async () => {
  const fake = fakeForgotten(many(30));
  assertEquals(await forgetReceiptPhotos(fake.photos, 20, 10), { removed: 20, failed: 0 });
  assertEquals(fake.asked, [20]);
  const none = fakeForgotten([]);
  assertEquals(await forgetReceiptPhotos(none.photos), { removed: 0, failed: 0 });
  assertEquals(none.batches, []);
});

Deno.test('fotos esquecidas: o lote que falha só conta, e os outros seguem; o que já tinha saído não é falha', async () => {
  const fake = fakeForgotten(many(30), { failing: new Set([2]), gone: new Set(['casa-1/0.jpg']) });
  assertEquals(await forgetReceiptPhotos(fake.photos, 1000, 10), { removed: 19, failed: 10 });
  assertEquals(fake.batches.length, 3);
  // O Storage que joga em vez de responder com o erro conta igual.
  const throwing: ForgottenPhotos = {
    list: () => Promise.resolve(['casa-1/a.jpg']),
    remove: () => Promise.reject(new Error('rede')),
  };
  assertEquals(await forgetReceiptPhotos(throwing), { removed: 0, failed: 1 });
});

Deno.test('fotos esquecidas: o banco sem a função não varre nada; outro erro do banco sobe', async () => {
  const before: ForgottenPhotos = {
    list: () => Promise.resolve(null),
    remove: () => Promise.reject(new Error('não devia remover')),
  };
  assertEquals(await forgetReceiptPhotos(before), { removed: 0, failed: 0 });
  const broken: ForgottenPhotos = {
    list: () => Promise.reject(new Error('banco fora do ar')),
    remove: () => Promise.reject(new Error('não devia remover')),
  };
  await assertRejects(() => forgetReceiptPhotos(broken), Error, 'banco fora do ar');
});

Deno.test('fotos esquecidas pela chave secreta: a função do banco, o bucket "receipts" e os caminhos que ela devolve', async () => {
  const asked: { name: string; args: unknown }[] = [];
  const removed: { bucket: string; paths: string[] }[] = [];
  let answer: { data: unknown; error: { code?: string; message?: string } | null } = { data: [], error: null };
  const admin = {
    rpc: (name: string, args: unknown) => {
      asked.push({ name, args });
      return Promise.resolve(answer);
    },
    storage: {
      from: (bucket: string) => ({
        remove: (paths: string[]) => {
          removed.push({ bucket, paths });
          return Promise.resolve({ data: paths.map((name) => ({ name })), error: null });
        },
      }),
    },
  } as unknown as SupabaseClient;
  const photos = adminForgottenPhotos(admin);

  answer = { data: ['casa-1/a.jpg', 7, null, 'casa-1/b.jpg'], error: null };
  assertEquals(await photos.list(20), ['casa-1/a.jpg', 'casa-1/b.jpg']);
  assertEquals(asked, [{ name: 'receipt_photos_to_forget', args: { p_limit: 20 } }]);
  await photos.remove(['casa-1/a.jpg']);
  assertEquals(removed, [{ bucket: 'receipts', paths: ['casa-1/a.jpg'] }]);

  // O banco antes da migração (o cache da API sem a função, ou o Postgres sem ela): nada a varrer.
  answer = { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
  assertEquals(await photos.list(20), null);
  answer = { data: null, error: { code: '42883', message: 'function does not exist' } };
  assertEquals(await photos.list(20), null);
  // Outro erro sobe: a varredura não finge que acabou.
  answer = { data: null, error: { code: '22023', message: 'p_limit must be between 1 and 1000' } };
  await assertRejects(() => photos.list(20));
});
