// A API de decisões da OpenRouter (POST /api/alpha/decisions): perguntas de escolha a um modelo de decisão (o Jev, da
// TypeSafe). Ele não escreve texto: para cada pergunta devolve a opção escolhida e a probabilidade de cada uma. É
// outra rota, não a de conversa (chat/completions); a chave é a mesma OPENROUTER_API_KEY.

import { z } from 'zod';

export const DECISIONS_URL = 'https://openrouter.ai/api/alpha/decisions';

/** O Jev aceita até 255 opções numa pergunta. */
export const MAX_CHOICE_OPTIONS = 255;

export interface ChoiceQuestion {
  type: 'choice';
  /** O que decidir, em uma ou duas frases. */
  instructions: string;
  /** Chave da opção -> o que ela é. */
  criteria: Record<string, string>;
}

export interface DecisionRequest {
  model: string;
  /** O contexto comum a todas as perguntas. */
  state: string;
  questions: Record<string, ChoiceQuestion>;
}

export type DecisionAnswer =
  | { type: 'choice'; choice: string; probabilities: Record<string, number> }
  /** O modelo não respondeu esta pergunta (recusa, ou um tipo de resposta que este código não lê). */
  | { type: 'refusal' };

export class DecisionError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const ChoiceSchema = z.object({
  type: z.literal('choice'),
  choice: z.string(),
  probabilities: z.record(z.string(), z.number()),
});

const ReplySchema = z.object({ answers: z.record(z.string(), z.unknown()) });

export interface DecideOptions {
  apiKey: string;
  fetch?: typeof fetch;
  /** Depois disso a chamada é abortada (o Jev responde em menos de um segundo). */
  timeoutMs?: number;
}

/**
 * Faz as perguntas e devolve a resposta de cada uma, pela chave. Uma escolha fora das opções, ou uma resposta que não
 * é escolha, vira `refusal`: quem chama não precisa conferir de novo. Falha de rede, tempo esgotado ou resposta fora
 * do formato é DecisionError (502, ou 504 para o tempo).
 */
export async function decide(request: DecisionRequest, options: DecideOptions): Promise<Record<string, DecisionAnswer>> {
  const doFetch = options.fetch ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);
  let response: Response;
  try {
    response = await doFetch(DECISIONS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${options.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal: controller.signal,
    });
  } catch (err) {
    if (controller.signal.aborted) throw new DecisionError('O Jev demorou demais para responder.', 504);
    throw new DecisionError(`Não consegui falar com o Jev: ${err instanceof Error ? err.message : String(err)}`, 502);
  } finally {
    clearTimeout(timer);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    // Só o código e a mensagem do provedor vão para quem chama: nada das perguntas.
    const message = (body as { error?: { message?: unknown } } | null)?.error?.message;
    throw new DecisionError(`O Jev respondeu ${response.status}${typeof message === 'string' ? `: ${message}` : ''}`, 502);
  }
  const parsed = ReplySchema.safeParse(body);
  if (!parsed.success) throw new DecisionError('A resposta do Jev veio fora do formato.', 502);
  const out: Record<string, DecisionAnswer> = {};
  for (const [key, question] of Object.entries(request.questions)) {
    const answer = ChoiceSchema.safeParse(parsed.data.answers[key]);
    out[key] =
      answer.success && Object.hasOwn(question.criteria, answer.data.choice)
        ? { type: 'choice', choice: answer.data.choice, probabilities: answer.data.probabilities }
        : { type: 'refusal' };
  }
  return out;
}
