import { assertEquals } from '@std/assert';

import { buildCalls, LINES_PER_CALL, MAX_LINES, MAX_OPTIONS, NONE, parseRequest, readAnswers } from './match.ts';

const line = (id: string, options = ['Queijo Mussarela Fatiado', 'Queijo Prato']) => ({ id, text: `QJO ${id}`, options });

Deno.test('parseRequest aceita linhas com candidatos e recusa o resto', () => {
  assertEquals(parseRequest({ lines: [line('a')] }), [line('a')]);
  assertEquals(parseRequest({ lines: [{ ...line('a'), text: '  QJO MUSS  ' }] }), [{ ...line('a'), text: 'QJO MUSS' }]);
  assertEquals(parseRequest(null), 'Pedido inválido.');
  assertEquals(parseRequest({ lines: [] }), 'Pedido inválido.');
  assertEquals(parseRequest({ lines: [{ ...line('a'), options: [] }] }), 'Pedido inválido.');
  assertEquals(parseRequest({ lines: [{ ...line('a'), text: ' ' }] }), 'Pedido inválido.');
  assertEquals(parseRequest({ lines: [line('a'), line('a')] }), 'Pedido inválido.');
  const many = Array.from({ length: MAX_LINES + 1 }, (_, i) => line(String(i)));
  assertEquals(parseRequest({ lines: many }), 'Pedido inválido.');
  const options = Array.from({ length: MAX_OPTIONS + 1 }, (_, i) => `P${i}`);
  assertEquals(parseRequest({ lines: [{ ...line('a'), options }] }), 'Pedido inválido.');
});

Deno.test('buildCalls faz uma pergunta por linha, com os candidatos e "novo", em partes', () => {
  const lines = Array.from({ length: LINES_PER_CALL + 2 }, (_, i) => line(String(i)));
  const calls = buildCalls(lines, 'typesafe/jev-1.14');
  assertEquals(calls.map((c) => c.lines.length), [LINES_PER_CALL, 2]);
  const first = calls[0].request;
  assertEquals(first.model, 'typesafe/jev-1.14');
  assertEquals(Object.keys(first.questions).length, LINES_PER_CALL);
  assertEquals(first.questions.l1.criteria, {
    p1: 'Queijo Mussarela Fatiado',
    p2: 'Queijo Prato',
    [NONE]: 'Nenhum destes: é outro produto',
  });
  assertEquals(first.questions.l1.instructions.startsWith('Linha da nota: "QJO 0".'), true);
  assertEquals(Object.keys(calls[1].request.questions), ['l1', 'l2']);
});

Deno.test('readAnswers devolve o índice do candidato, null para "novo", e deixa a recusa de fora', () => {
  const [call] = buildCalls([line('a'), line('b'), line('c'), line('d')], 'm');
  const matches = readAnswers(call, {
    l1: { type: 'choice', choice: 'p2', probabilities: { p1: 0.01, p2: 0.95, novo: 0.04 } },
    l2: { type: 'choice', choice: 'novo', probabilities: { p1: 0.1, p2: 0, novo: 0.9 } },
    l3: { type: 'refusal' },
    l4: { type: 'choice', choice: 'p9', probabilities: { p9: 1 } },
  });
  assertEquals(matches, [
    { id: 'a', option: 1, probability: 0.95 },
    { id: 'b', option: null, probability: 0.9 },
  ]);
});
