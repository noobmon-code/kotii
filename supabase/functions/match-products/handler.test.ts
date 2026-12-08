import { assertEquals } from '@std/assert';

import type { DecisionAnswer, DecisionRequest } from '../_shared/decisions.ts';
import { type CallerClient, JEV_FAILED_MESSAGE, matchProductsHandler, NO_KEY_MESSAGE, NOT_ALLOWED_MESSAGE } from './handler.ts';
import { LINES_PER_CALL } from './match.ts';

interface Fake {
  user?: unknown;
  beta?: { data: unknown; error: unknown };
  apiKey?: string | null;
  decide?: (request: DecisionRequest) => Promise<Record<string, DecisionAnswer>>;
}

function setup(fake: Fake = {}) {
  const asked: DecisionRequest[] = [];
  const rpcs: unknown[] = [];
  const client: CallerClient = {
    auth: { getUser: () => Promise.resolve({ data: { user: 'user' in fake ? fake.user : { id: 'u' } } }) },
    rpc: (fn, args) => {
      rpcs.push([fn, args]);
      return Promise.resolve(fake.beta ?? { data: true, error: null });
    },
  };
  const handler = matchProductsHandler({
    callerClient: () => client,
    apiKey: 'apiKey' in fake ? fake.apiKey! : 'key',
    model: 'typesafe/jev-1.14',
    decide: (request) => {
      asked.push(request);
      return fake.decide
        ? fake.decide(request)
        : Promise.resolve({ l1: { type: 'choice', choice: 'p1', probabilities: { p1: 0.97, novo: 0.03 } } });
    },
  });
  return { handler, asked, rpcs };
}

const post = (body: unknown) => new Request('http://x/match-products', { method: 'POST', body: JSON.stringify(body) });
const body = { lines: [{ id: 'a', text: 'QJO MUSS FAT', options: ['Queijo Mussarela Fatiado'] }] };

Deno.test('responde a escolha do Jev para quem tem a liberação', async () => {
  const { handler, asked, rpcs } = setup();
  const res = await handler(post(body));
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { matches: [{ id: 'a', option: 0, probability: 0.97 }] });
  assertEquals(rpcs, [['has_beta', { p_feature: 'jev' }]]);
  assertEquals(asked.length, 1);
});

Deno.test('a ordem das portas: login, liberação, chave, pedido; nada vai ao Jev antes', async () => {
  const cases: [Fake, unknown, number, string?][] = [
    [{ user: null }, body, 401],
    [{ beta: { data: false, error: null } }, body, 403, NOT_ALLOWED_MESSAGE],
    [{ beta: { data: null, error: new Error('x') } }, body, 503],
    [{ apiKey: null }, body, 503, NO_KEY_MESSAGE],
    [{}, { lines: [] }, 400],
  ];
  for (const [fake, sent, status, message] of cases) {
    const { handler, asked } = setup(fake);
    const res = await handler(post(sent));
    assertEquals(res.status, status);
    if (message) assertEquals((await res.json()).error, message);
    assertEquals(asked.length, 0);
  }
});

Deno.test('uma parte que falha só deixa as linhas dela sem resposta; todas falhando é 502', async () => {
  const lines = Array.from({ length: LINES_PER_CALL + 1 }, (_, i) => ({ id: `i${i}`, text: `L${i}`, options: ['P'] }));
  let calls = 0;
  const partial = setup({
    decide: () => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new Error('down'))
        : Promise.resolve({ l1: { type: 'choice', choice: 'novo', probabilities: { novo: 0.9 } } });
    },
  });
  const res = await partial.handler(post({ lines }));
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { matches: [{ id: `i${LINES_PER_CALL}`, option: null, probability: 0.9 }] });

  const down = setup({ decide: () => Promise.reject(new Error('down')) });
  const failed = await down.handler(post(body));
  assertEquals(failed.status, 502);
  assertEquals((await failed.json()).error, JEV_FAILED_MESSAGE);
});

Deno.test('OPTIONS responde o CORS e GET não serve', async () => {
  const { handler } = setup();
  assertEquals((await handler(new Request('http://x', { method: 'OPTIONS' }))).status, 200);
  assertEquals((await handler(new Request('http://x', { method: 'GET' }))).status, 405);
});
