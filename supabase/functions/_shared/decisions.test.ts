import { assertEquals, assertRejects } from '@std/assert';

import { decide, DECISIONS_URL, DecisionError, type DecisionRequest } from './decisions.ts';

const request: DecisionRequest = {
  model: 'typesafe/jev-1.14',
  state: 'Nota de mercado.',
  questions: {
    l1: { type: 'choice', instructions: 'Qual produto?', criteria: { p1: 'Queijo Mussarela Fatiado', novo: 'Nenhum' } },
    l2: { type: 'choice', instructions: 'Qual produto?', criteria: { p1: 'Leite Integral', novo: 'Nenhum' } },
  },
};

function reply(body: unknown, status = 200): typeof fetch {
  return () => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

Deno.test('manda as perguntas com a chave e lê a escolha de cada uma', async () => {
  let sent: { url: string; init: RequestInit } | null = null;
  const fetcher: typeof fetch = (url, init) => {
    sent = { url: String(url), init: init ?? {} };
    return reply({
      answers: {
        l1: { type: 'choice', choice: 'p1', probabilities: { p1: 0.97, novo: 0.03 }, confidence: 0.97 },
        l2: { type: 'choice', choice: 'novo', probabilities: { p1: 0.1, novo: 0.9 } },
      },
    })(url, init);
  };
  const answers = await decide(request, { apiKey: 'k', fetch: fetcher });
  assertEquals(answers, {
    l1: { type: 'choice', choice: 'p1', probabilities: { p1: 0.97, novo: 0.03 } },
    l2: { type: 'choice', choice: 'novo', probabilities: { p1: 0.1, novo: 0.9 } },
  });
  assertEquals(sent!.url, DECISIONS_URL);
  assertEquals((sent!.init.headers as Record<string, string>).Authorization, 'Bearer k');
  assertEquals(JSON.parse(String(sent!.init.body)), request);
});

Deno.test('recusa, escolha fora das opções e pergunta sem resposta viram refusal', async () => {
  const answers = await decide(request, {
    apiKey: 'k',
    fetch: reply({ answers: { l1: { type: 'refusal' }, l2: { type: 'choice', choice: 'p9', probabilities: {} } } }),
  });
  assertEquals(answers, { l1: { type: 'refusal' }, l2: { type: 'refusal' } });
});

Deno.test('erro do provedor é DecisionError 502, com o código dele', async () => {
  const err = await assertRejects(
    () => decide(request, { apiKey: 'k', fetch: reply({ error: { message: 'No credits' } }, 402) }),
    DecisionError,
  );
  assertEquals(err.status, 502);
  assertEquals(err.message, 'O Jev respondeu 402: No credits');
});

Deno.test('resposta fora do formato é DecisionError', async () => {
  await assertRejects(() => decide(request, { apiKey: 'k', fetch: reply({ nada: true }) }), DecisionError);
});

Deno.test('tempo esgotado aborta com 504', async () => {
  const slow: typeof fetch = (_url, init) =>
    new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
  const err = await assertRejects(() => decide(request, { apiKey: 'k', fetch: slow, timeoutMs: 10 }), DecisionError);
  assertEquals(err.status, 504);
});
