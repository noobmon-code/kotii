// POST { householdId, deleteIfLast?: boolean } -> { status: 'left' | 'deleted' }
//                                               | 409 { code: 'last_member' }
//                                               | 404 { code: 'not_member' }
// POST { drain: true } -> { done, failed, photos_removed, photos_failed }
//                                             (pg_cron, de hora em hora,
//                                               com o segredo x-cleanup-secret)
//
// Tira quem chamou da casa que ela confirmou. A regra fica em
// public.leave_household (roda como a pessoa, com RLS): o dono passa
// adiante; o último só apaga a casa se confirmou (deleteIfLast), senão volta
// 409 para o app perguntar; já não é dessa casa, 404.
// A casa apagada entra numa fila no banco; esta função apaga as fotos da
// fila com a service role, que o app não tem, a cada saída e no modo drain,
// chamado pelo agendamento. O drain só limpa casas que já foram apagadas, e
// só roda com o segredo do agendamento (cleanup_cron_secret, no Vault).
// O drain também apaga as fotos do bucket "receipts" com mais de uma hora
// (receipt_photos_to_forget): nenhuma nota guarda foto (receipts_forget_photos)
// e a parse-receipt apaga as fotos logo depois de baixá-las para a leitura,
// então aqui só sai o que ficou para trás. O agendamento chama quando há casa
// na fila ou foto assim; a falha de uma limpeza não segura a outra, e o log só
// leva as contas.
// A plataforma não confere o token (verify_jwt = false: o agendamento não
// manda chave do Supabase); quem confere é a função, a pessoa pelo token dela
// (auth.getUser) e o agendamento pelo segredo.

import { createClient } from '@supabase/supabase-js';

import { publishableKey, secretKey } from '../_shared/apiKeys.ts';
import { ALLOWED_HEADERS, callerHeaders } from '../_shared/caller.ts';
import { drainHouseholdFiles, forgetReadReceiptPhotos } from '../_shared/householdFiles.ts';
import { sameSecret } from '../_shared/secret.ts';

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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Método não suportado.' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, secretKey());
  const drain = () => drainHouseholdFiles(admin);

  const body = (await req.json().catch(() => null)) as { drain?: unknown; householdId?: unknown; deleteIfLast?: unknown } | null;
  if (body?.drain === true) {
    const { data: secret, error: secretError } = await admin.rpc('cleanup_config');
    if (secretError || typeof secret !== 'string' || !secret) {
      console.error('cleanup secret missing', secretError);
      return json({ error: 'Limpeza agendada não configurada.' }, 503);
    }
    if (!sameSecret(req.headers.get('x-cleanup-secret'), secret)) return json({ error: 'Não autorizado.' }, 401);
    const result = await drain().catch((err) => {
      console.error('cleanup queue failed', err);
      return null;
    });
    // As fotos das notas já lidas: também quando a fila das casas falhou. Do erro, só o código (nada de caminho).
    const photos = await forgetReadReceiptPhotos(admin).catch((err: { code?: unknown }) => {
      console.error('receipt photo sweep failed', typeof err?.code === 'string' ? err.code : 'no code');
      return null;
    });
    if (photos?.removed) console.log(`receipt photo sweep: ${photos.removed} removed`);
    return result
      ? json({ done: result.done.length, failed: result.failed.length, photos_removed: photos?.removed ?? 0, photos_failed: photos?.failed ?? 0 })
      : json({ error: 'Falhou.' }, 500);
  }

  const asUser = createClient(url, publishableKey(), {
    global: { headers: callerHeaders(req) },
  });
  const { data: userData } = await asUser.auth.getUser();
  if (!userData.user) return json({ error: 'Entre na sua conta para sair da casa.' }, 401);

  const householdId = typeof body?.householdId === 'string' ? body.householdId : null;
  if (!householdId) return json({ error: 'Diga de qual casa sair.' }, 400);
  const { data, error } = await asUser.rpc('leave_household', {
    p_household_id: householdId,
    p_delete_if_last: body?.deleteIfLast === true,
  });
  if (error) {
    if (error.code === 'P0002') return json({ error: 'Você já não está nessa casa.', code: 'not_member' }, 404);
    if (error.code === 'NK001') {
      return json({ error: 'Você é a última pessoa da casa: sair apaga a casa.', code: 'last_member' }, 409);
    }
    console.error('leave_household failed', error);
    return json({ error: 'Não deu para sair da casa agora. Tente de novo.' }, 500);
  }
  const { status } = data as { status: 'left' | 'deleted'; household_id: string };

  // Limpa as fotos da fila: a casa que acabou de ser apagada e alguma que
  // tenha falhado antes. A saída já valeu; a limpeza não muda a resposta
  // (o que sobrar, o agendamento pega).
  if (status === 'deleted') await drain().catch((err) => console.error('cleanup queue failed', err));
  return json({ status });
});
