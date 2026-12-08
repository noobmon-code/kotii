// O caminho de um pedido ao Jev, com o que vem de fora injetado (banco, Jev) para dar para testar a ordem das portas:
// login (401) -> liberação do beta 'jev' (403) -> chave da OpenRouter (503) -> pedido (400) -> Jev. Sem a liberação,
// nada vai ao Jev.

import { ALLOWED_HEADERS } from '../_shared/caller.ts';
import type { DecisionAnswer, DecisionRequest } from '../_shared/decisions.ts';
import { buildCalls, type Match, parseRequest, readAnswers } from './match.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': ALLOWED_HEADERS,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export const NOT_ALLOWED_MESSAGE = 'O Kotii beta com o Jev não está liberado para você nesta casa.';
export const NO_KEY_MESSAGE = 'O Jev ainda não está configurado (falta a OPENROUTER_API_KEY).';
export const JEV_FAILED_MESSAGE = 'O Jev não respondeu agora.';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

/** O pedaço do cliente do Supabase que a função usa. */
export interface CallerClient {
  auth: { getUser(): PromiseLike<{ data: { user: unknown } }> };
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}

export interface MatchDeps {
  /** Cliente agindo como quem chamou, na casa aberta no aparelho (has_beta). */
  callerClient(req: Request): CallerClient;
  /** OPENROUTER_API_KEY; null sem ela. */
  apiKey: string | null;
  model: string;
  decide(request: DecisionRequest): Promise<Record<string, DecisionAnswer>>;
}

export function matchProductsHandler(deps: MatchDeps): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (req.method !== 'POST') return json({ error: 'Método não suportado.' }, 405);

    const db = deps.callerClient(req);
    const { data: userData } = await db.auth.getUser();
    if (!userData.user) return json({ error: 'Entre na sua conta.' }, 401);

    const { data: allowed, error: betaError } = await db.rpc('has_beta', { p_feature: 'jev' });
    if (betaError) {
      console.error('has_beta failed', betaError);
      return json({ error: 'Não consegui conferir a liberação agora. Tente de novo.' }, 503);
    }
    if (allowed !== true) return json({ error: NOT_ALLOWED_MESSAGE }, 403);

    if (!deps.apiKey) return json({ error: NO_KEY_MESSAGE }, 503);

    const lines = parseRequest(await req.json().catch(() => null));
    if (typeof lines === 'string') return json({ error: lines }, 400);

    const calls = buildCalls(lines, deps.model);
    const results = await Promise.allSettled(calls.map((call) => deps.decide(call.request)));
    const matches: Match[] = [];
    let failed = 0;
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') matches.push(...readAnswers(calls[index], result.value));
      else {
        failed += 1;
        // Só o erro vai para o log: nada das linhas nem dos produtos.
        console.error('jev failed', result.reason instanceof Error ? result.reason.message : result.reason);
      }
    });
    // Uma parte que falhou só deixa as linhas dela sem resposta; nenhuma resposta é erro.
    if (failed === calls.length) return json({ error: JEV_FAILED_MESSAGE }, 502);
    return json({ matches });
  };
}
