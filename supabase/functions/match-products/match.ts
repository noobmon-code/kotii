// O que a função match-products pergunta ao Jev e como lê a resposta, sem rede nem banco (testável).
//
// O app manda as linhas da nota que ficaram como produto novo, cada uma com os produtos da casa que podem ser ela (os
// candidatos já escolhidos no app, src/domain/jevMatch.ts); cada linha vira uma pergunta de escolha, com os candidatos
// e "novo" como opções. A resposta é, por linha, qual candidato (ou nenhum) e a probabilidade. Quem decide o que
// mostrar é o app: aqui nada é gravado.

import { z } from 'zod';

import type { DecisionAnswer, DecisionRequest } from '../_shared/decisions.ts';

/** Linhas por pedido (o app manda no máximo isto: JEV_MAX_LINES em src/domain/jevMatch.ts). */
export const MAX_LINES = 40;
/** Candidatos por linha (JEV_MAX_OPTIONS no app); o Jev aceita até 255. */
export const MAX_OPTIONS = 80;
/** Linhas por chamada ao Jev: as chamadas vão em paralelo. */
export const LINES_PER_CALL = 10;
export const MAX_TEXT = 200;
export const MAX_OPTION_TEXT = 120;

export const DEFAULT_JEV_MODEL = 'typesafe/jev-1.14';

/** A opção "nenhum destes" de cada pergunta. */
export const NONE = 'novo';

export const STATE =
  'Revisão de uma nota fiscal de supermercado brasileiro. Cada pergunta é uma linha da nota, abreviada como no ' +
  'cupom; as opções são os produtos que a casa já tem cadastrados.';

/** A pergunta de uma linha. Testado contra notas de verdade: sem a regra da marca, o Jev junta marcas diferentes. */
export function instructions(text: string): string {
  return (
    `Linha da nota: "${text}". Qual produto da casa é exatamente este item? Na nota a marca pode faltar, mas marca, ` +
    'tipo, sabor, variedade, versão (integral, desnatado, zero) ou tamanho diferentes dos do produto da casa fazem ' +
    'outro produto; um produto da casa sem marca ou sem tamanho no nome aceita qualquer um. Se nenhum for o mesmo ' +
    `produto, escolha ${NONE}.`
  );
}

const LineSchema = z.object({
  id: z.string().min(1).max(64),
  text: z.string().trim().min(1).max(MAX_TEXT),
  options: z.array(z.string().trim().min(1).max(MAX_OPTION_TEXT)).min(1).max(MAX_OPTIONS),
});

const RequestSchema = z.object({ lines: z.array(LineSchema).min(1).max(MAX_LINES) });

export type MatchLine = z.infer<typeof LineSchema>;

/** O pedido do app, conferido; o texto do erro quando não serve. */
export function parseRequest(body: unknown): MatchLine[] | string {
  const parsed = RequestSchema.safeParse(body);
  if (!parsed.success) return 'Pedido inválido.';
  const ids = new Set(parsed.data.lines.map((line) => line.id));
  if (ids.size !== parsed.data.lines.length) return 'Pedido inválido.';
  return parsed.data.lines;
}

export interface MatchCall {
  lines: MatchLine[];
  request: DecisionRequest;
}

const lineKey = (index: number) => `l${index + 1}`;
const optionKey = (index: number) => `p${index + 1}`;

/** As chamadas ao Jev: LINES_PER_CALL linhas em cada uma. */
export function buildCalls(lines: readonly MatchLine[], model: string): MatchCall[] {
  const calls: MatchCall[] = [];
  for (let start = 0; start < lines.length; start += LINES_PER_CALL) {
    const chunk = lines.slice(start, start + LINES_PER_CALL);
    const questions: DecisionRequest['questions'] = {};
    chunk.forEach((line, index) => {
      const criteria: Record<string, string> = {};
      line.options.forEach((option, i) => (criteria[optionKey(i)] = option));
      criteria[NONE] = 'Nenhum destes: é outro produto';
      questions[lineKey(index)] = { type: 'choice', instructions: instructions(line.text), criteria };
    });
    calls.push({ lines: chunk, request: { model, state: STATE, questions } });
  }
  return calls;
}

export interface Match {
  id: string;
  /** O índice do candidato escolhido em `options`; null: nenhum (o Jev acha que é outro produto). */
  option: number | null;
  /** A probabilidade que o Jev dá à escolha, de 0 a 1. */
  probability: number;
}

/** A resposta de uma chamada: uma por linha que o Jev respondeu (a recusa fica de fora). */
export function readAnswers(call: MatchCall, answers: Record<string, DecisionAnswer>): Match[] {
  return call.lines.flatMap((line, index): Match[] => {
    const answer = answers[lineKey(index)];
    if (!answer || answer.type !== 'choice') return [];
    const probability = Math.min(1, Math.max(0, answer.probabilities[answer.choice] ?? 0));
    if (answer.choice === NONE) return [{ id: line.id, option: null, probability }];
    const option = Number(answer.choice.slice(1)) - 1;
    if (!Number.isInteger(option) || option < 0 || option >= line.options.length) return [];
    return [{ id: line.id, option, probability }];
  });
}
