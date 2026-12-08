// Kotii beta com o Jev: a pergunta à função match-products, só para quem tem a liberação 'jev' na casa aberta
// (beta_access, dada à mão). As regras do que vai e do que volta ficam em domain/jevMatch.
//
// Só na memória: a chave 'jevMatches' não entra em PERSISTED (lib/queryClient). Uma falha não aparece na tela (é um
// beta, e a revisão segue igual sem ele); a função ainda não publicada (404) responde null.

import { FunctionsHttpError, FunctionsRelayError } from '@supabase/supabase-js';
import { useQuery } from '@tanstack/react-query';

import { useBeta } from '@/data/financeBeta';
import { parseJevMatches, type JevLine, type JevMatch } from '@/domain/jevMatch';
import { supabase } from '@/lib/supabase';

const statusOf = (error: { context?: unknown }): number | undefined => (error.context as Response | undefined)?.status;

/** Função não publicada: a plataforma responde 404 (a função nunca responde 404), às vezes como erro do relay. */
function functionMissing(error: unknown): boolean {
  return (error instanceof FunctionsHttpError || error instanceof FunctionsRelayError) && statusOf(error) === 404;
}

/** Pergunta ao Jev; null quando a função ainda não foi publicada. */
export async function fetchJevMatches(lines: readonly JevLine[]): Promise<JevMatch[] | null> {
  const body = { lines: lines.map(({ id, text, options }) => ({ id, text, options })) };
  const { data, error } = await supabase.functions.invoke('match-products', { body });
  if (error) {
    if (functionMissing(error)) return null;
    throw error;
  }
  return parseJevMatches(data, lines);
}

/** A pessoa tem o Kotii beta com o Jev nesta casa (has_beta). */
export function useJevAllowed(): boolean {
  return useBeta('jev').data === true;
}

/**
 * As escolhas do Jev para as linhas da nota (domain/jevMatch, jevLines). Pergunta uma vez por nota e conjunto de
 * linhas: os candidatos vão como estão na hora da pergunta, e o catálogo que muda depois não pergunta de novo.
 */
export function useJevMatches(receiptId: string | undefined, lines: readonly JevLine[] | null) {
  const allowed = useJevAllowed();
  const signature = (lines ?? []).map((line) => `${line.id}\u0001${line.text}`).join('\u0002');
  return useQuery({
    queryKey: ['jevMatches', receiptId, signature],
    enabled: allowed && Boolean(receiptId) && Boolean(lines?.length),
    staleTime: Infinity,
    retry: false,
    queryFn: () => fetchJevMatches(lines ?? []),
  });
}
