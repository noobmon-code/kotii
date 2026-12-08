// POST { lines: [{ id, text, options: [nome do produto] }] } -> { matches: [{ id, option, probability }] }
//
// Kotii beta com o Jev: na revisão da nota, as linhas que ficaram como produto novo vão ao Jev (modelo de decisão da
// TypeSafe, pela API de decisões da OpenRouter), que escolhe entre os produtos da casa que o app mandou como
// candidatos, ou nenhum. Só para quem tem a liberação 'jev' em beta_access na casa aberta. Nada é gravado: o app
// mostra a escolha como sugestão, e nada muda sem o toque.
//
// Secrets: OPENROUTER_API_KEY (a mesma da leitura de fotos, quando ela usa a OpenRouter) e JEV_MODEL opcional
// (padrão typesafe/jev-1.14). Não conta no limite mensal de IA: é um beta só de quem a gente libera.

import { createClient } from '@supabase/supabase-js';

import { publishableKey } from '../_shared/apiKeys.ts';
import { callerHeaders } from '../_shared/caller.ts';
import { decide } from '../_shared/decisions.ts';
import { matchProductsHandler } from './handler.ts';
import { DEFAULT_JEV_MODEL } from './match.ts';

const apiKey = Deno.env.get('OPENROUTER_API_KEY')?.trim() || null;

Deno.serve(
  matchProductsHandler({
    callerClient: (req) =>
      createClient(Deno.env.get('SUPABASE_URL')!, publishableKey(), { global: { headers: callerHeaders(req) } }),
    apiKey,
    model: Deno.env.get('JEV_MODEL')?.trim() || DEFAULT_JEV_MODEL,
    decide: (request) => decide(request, { apiKey: apiKey ?? '' }),
  }),
);
