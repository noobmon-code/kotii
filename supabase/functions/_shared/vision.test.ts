import type Anthropic from '@anthropic-ai/sdk';
import { assertEquals, assertRejects } from '@std/assert';
import { z } from 'zod';

import {
  ExtractionError,
  extractStructured,
  isPdfPath,
  looksLikePdf,
  MAX_PDF_BYTES,
  mediaTypeOf,
  parseModelJson,
  PDF_LOCKED,
  pdfIsEncrypted,
  toVisionPdf,
  type VisionConfig,
  visionConfig,
  type VisionImage,
} from './vision.ts';

const Schema = z.object({ ok: z.boolean(), items: z.array(z.string()) });
const answer = { ok: true, items: ['a', 'b'] };

const openRouter: VisionConfig = {
  provider: 'openrouter',
  model: 'deepseek/deepseek-v4.1-flash',
  modelEnv: 'RECEIPT_MODEL',
  apiKey: 'k',
};

const images = [
  { base64: 'AAAA', mediaType: 'image/jpeg' as const },
  { base64: 'BBBB', mediaType: 'image/png' as const },
];

const base = { schema: Schema, schemaName: 'test', system: 'Sistema.', prompt: 'Leia.', images, subject: 'a nota' };

function fakeFetch(status: number, body: unknown, seen: { request?: Record<string, unknown> } = {}) {
  return ((_url: string, init?: RequestInit) => {
    seen.request = JSON.parse(String(init?.body));
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  }) as typeof fetch;
}

Deno.test('visionConfig: OpenRouter (DeepSeek) whenever its key is set; prefixes fall back in order', () => {
  const env = (vars: Record<string, string>) => (name: string) => vars[name];

  const onlyOpenRouter = visionConfig(['HEALTH', 'RECEIPT'], env({ OPENROUTER_API_KEY: 'or' }));
  assertEquals(onlyOpenRouter.provider, 'openrouter');
  assertEquals(onlyOpenRouter.model, 'deepseek/deepseek-v4.1-flash');
  assertEquals(onlyOpenRouter.modelEnv, 'HEALTH_MODEL');
  assertEquals(onlyOpenRouter.apiKey, 'or');

  const inherited = visionConfig(
    ['HEALTH', 'RECEIPT'],
    env({ OPENROUTER_API_KEY: 'or', ANTHROPIC_API_KEY: 'an', RECEIPT_PROVIDER: 'anthropic', RECEIPT_MODEL: 'claude-x' }),
  );
  assertEquals(inherited.provider, 'anthropic');
  assertEquals(inherited.model, 'claude-x');
  assertEquals(inherited.modelEnv, 'RECEIPT_MODEL');
  assertEquals(inherited.apiKey, 'an');

  const both = visionConfig(['HEALTH', 'RECEIPT'], env({ OPENROUTER_API_KEY: 'or', ANTHROPIC_API_KEY: 'an' }));
  assertEquals(both.provider, 'openrouter', 'with both keys and no provider set, OpenRouter wins');
  assertEquals(both.model, 'deepseek/deepseek-v4.1-flash');
  assertEquals(both.apiKey, 'or');

  const onlyAnthropic = visionConfig(['NUKE', 'RECEIPT'], env({ ANTHROPIC_API_KEY: 'an' }));
  assertEquals([onlyAnthropic.provider, onlyAnthropic.model], ['anthropic', 'claude-opus-5']);

  const none = visionConfig(['RECEIPT'], env({}));
  assertEquals(none.provider, 'anthropic');
  assertEquals(none.apiKey, undefined);
});

Deno.test('fails with 503 when no key is configured', async () => {
  const err = await assertRejects(
    () => extractStructured({ ...base, config: { ...openRouter, apiKey: undefined } }),
    ExtractionError,
  );
  assertEquals(err.status, 503);
});

Deno.test('OpenRouter: reads a fenced JSON answer; images and instructions go in one user message', async () => {
  const seen: { request?: Record<string, unknown> } = {};
  const body = { choices: [{ finish_reason: 'stop', message: { content: '```json\n' + JSON.stringify(answer) + '\n```' } }] };
  const result = await extractStructured({ ...base, config: openRouter, fetchImpl: fakeFetch(200, body, seen) });
  assertEquals(result, answer);

  const messages = seen.request?.messages as { role: string; content: { type: string }[] }[];
  assertEquals(seen.request?.model, 'deepseek/deepseek-v4.1-flash');
  assertEquals(messages.map((m) => m.role), ['user'], 'no system role (Gemma rejects it)');
  assertEquals(messages[0].content.map((p) => p.type), ['image_url', 'image_url', 'text']);
  const format = seen.request?.response_format as { json_schema: { name: string; schema: Record<string, unknown> } };
  assertEquals(format.json_schema.name, 'test');
  assertEquals('$schema' in format.json_schema.schema, false);
});

Deno.test('OpenRouter: maps rate limit, missing credits and provider errors inside a 200', async () => {
  const cases: [number, unknown, RegExp, number][] = [
    [429, { error: { code: 429, message: 'rate limited' } }, /Limite/, 429],
    [402, { error: { code: 402, message: 'insufficient credits' } }, /créditos/, 502],
    [200, { error: { code: 400, message: 'bad model' } }, /RECEIPT_MODEL/, 502],
    [500, { error: { code: 500, message: 'boom' } }, /ler a nota/, 502],
  ];
  for (const [status, body, message, expectedStatus] of cases) {
    const err = await assertRejects(
      () => extractStructured({ ...base, config: openRouter, fetchImpl: fakeFetch(status, body) }),
      ExtractionError,
    );
    assertEquals(message.test(err.message), true, err.message);
    assertEquals(err.status, expectedStatus);
  }
});

Deno.test('OpenRouter: rejects answers outside the schema and truncated answers', async () => {
  const wrong = { choices: [{ finish_reason: 'stop', message: { content: '{"ok": true, "items": "nada"}' } }] };
  await assertRejects(
    () => extractStructured({ ...base, config: openRouter, fetchImpl: fakeFetch(200, wrong) }),
    ExtractionError,
  );
  const cut = { choices: [{ finish_reason: 'length', message: { content: '{"ok": tr' } }] };
  const err = await assertRejects(
    () => extractStructured({ ...base, config: openRouter, fetchImpl: fakeFetch(200, cut) }),
    ExtractionError,
  );
  assertEquals(err.status, 422);
});

Deno.test('Anthropic: sends every image and returns the parsed output', async () => {
  let request: { system?: string; messages: { content: { type: string }[] }[] } | undefined;
  const client = {
    beta: {
      messages: {
        parse: (params: typeof request) => {
          request = params;
          return Promise.resolve({ stop_reason: 'end_turn', parsed_output: answer });
        },
      },
    },
  } as unknown as Anthropic;
  const config: VisionConfig = { provider: 'anthropic', model: 'claude-x', modelEnv: 'RECEIPT_MODEL', apiKey: 'k' };
  const result = await extractStructured({ ...base, config, anthropic: client });
  assertEquals(result, answer);
  assertEquals(request?.system, 'Sistema.');
  assertEquals(request?.messages[0].content.map((p) => p.type), ['image', 'image', 'text']);
});

Deno.test('parseModelJson tolerates text around the object', () => {
  assertEquals(parseModelJson('Aqui está:\n{"a": 1}\nPronto.'), { a: 1 });
});

Deno.test('Anthropic: refusal fallback on Opus 5, Fable 5 and Sonnet 5.5 only', async () => {
  const cases: [string, boolean][] = [
    ['claude-opus-5', true],
    ['claude-fable-5', true],
    ['claude-sonnet-5-5', true],
    ['claude-sonnet-5', false],
    ['claude-x', false],
  ];
  for (const [model, expected] of cases) {
    let request: Record<string, unknown> = {};
    const client = {
      beta: {
        messages: {
          parse: (params: Record<string, unknown>) => {
            request = params;
            return Promise.resolve({ stop_reason: 'end_turn', parsed_output: answer });
          },
        },
      },
    } as unknown as Anthropic;
    const config: VisionConfig = { provider: 'anthropic', model, modelEnv: 'RECEIPT_MODEL', apiKey: 'k' };
    await extractStructured({ ...base, config, anthropic: client });
    assertEquals(request.fallbacks === 'default', expected, model);
    assertEquals(Array.isArray(request.betas) && request.betas.includes('server-side-fallback-2026-07-01'), expected, model);
  }
});

// ---------------------------------------------------------------------------
// O laudo de um exame em PDF

const PDF = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');
const pdfImage: VisionImage = { base64: 'UERG', mediaType: 'application/pdf' };

Deno.test('PDF: the path says it, and a photo path is still only a photo', () => {
  assertEquals(isPdfPath('h1/123-abc.pdf'), true);
  assertEquals(isPdfPath('h1/123-abc.PDF'), true);
  assertEquals(isPdfPath('h1/123-abc.jpg'), false);
  assertEquals(isPdfPath('h1/laudo.pdf.jpg'), false);
  // As notas (parse-receipt) usam mediaTypeOf, que segue só com fotos: um .pdf no bucket delas não vira documento.
  assertEquals(mediaTypeOf('h1/123-abc.pdf'), null);
});

Deno.test('PDF: the header may come after up to 1024 bytes of junk, not later', () => {
  assertEquals(looksLikePdf(PDF), true);
  const junk = (n: number) => new Uint8Array([...new Uint8Array(n).fill(0x20), ...PDF]);
  assertEquals(looksLikePdf(junk(1019)), true);
  assertEquals(looksLikePdf(junk(1020)), false);
  assertEquals(looksLikePdf(new TextEncoder().encode('<html>%PDF-')), true);
  assertEquals(looksLikePdf(new TextEncoder().encode('\x89PNG')), false);
  assertEquals(looksLikePdf(new Uint8Array()), false);
});

Deno.test('PDF: toVisionPdf refuses what is too big or not a PDF, and keeps the bytes as they came', async () => {
  const image = await toVisionPdf(new Blob([PDF]));
  assertEquals(image.mediaType, 'application/pdf');
  assertEquals(atob(image.base64), new TextDecoder().decode(PDF));
  const notPdf = await assertRejects(() => toVisionPdf(new Blob(['\x89PNG fake'])), ExtractionError);
  assertEquals(notPdf.status, 400);
  const big = new Blob([PDF, new Uint8Array(MAX_PDF_BYTES)]);
  const tooBig = await assertRejects(() => toVisionPdf(big), ExtractionError);
  assertEquals(tooBig.status, 413);
});

Deno.test('Anthropic: a PDF goes as a document block, next to the photos', async () => {
  let request: { messages: { content: { type: string; source?: { media_type: string; data: string } }[] }[] } | undefined;
  const client = {
    beta: {
      messages: {
        parse: (params: typeof request) => {
          request = params;
          return Promise.resolve({ stop_reason: 'end_turn', parsed_output: answer });
        },
      },
    },
  } as unknown as Anthropic;
  const config: VisionConfig = { provider: 'anthropic', model: 'claude-x', modelEnv: 'HEALTH_MODEL', apiKey: 'k' };
  await extractStructured({ ...base, images: [images[0], pdfImage], config, anthropic: client });
  const content = request!.messages[0].content;
  assertEquals(content.map((p) => p.type), ['image', 'document', 'text']);
  assertEquals(content[1].source, { type: 'base64', media_type: 'application/pdf', data: 'UERG' } as never);
});

Deno.test('OpenRouter: a PDF goes as a file part with a data URL, next to the photos', async () => {
  const seen: { request?: Record<string, unknown> } = {};
  const body = { choices: [{ message: { content: JSON.stringify(answer) } }] };
  await extractStructured({ ...base, images: [pdfImage, images[1]], config: openRouter, fetchImpl: fakeFetch(200, body, seen) });
  const messages = seen.request!.messages as { content: Record<string, unknown>[] }[];
  const content = messages[0].content;
  assertEquals(content[0], {
    type: 'file',
    file: { filename: 'documento-1.pdf', file_data: 'data:application/pdf;base64,UERG' },
  });
  assertEquals(content[1], { type: 'image_url', image_url: { url: 'data:image/png;base64,BBBB' } });
  assertEquals(content[2].type, 'text');
  // Só o leitor do próprio modelo: nunca o OCR de um terceiro.
  assertEquals(seen.request!.plugins, [{ id: 'file-parser', pdf: { engine: 'native' } }]);
});

Deno.test('OpenRouter: only photos go without plugins', async () => {
  const seen: { request?: Record<string, unknown> } = {};
  const body = { choices: [{ message: { content: JSON.stringify(answer) } }] };
  await extractStructured({ ...base, config: openRouter, fetchImpl: fakeFetch(200, body, seen) });
  assertEquals('plugins' in seen.request!, false);
});

Deno.test('OpenRouter: a model that does not read PDF says so, names the setting, and offers photos', async () => {
  for (const status of [400, 404, 413]) {
    const err = await assertRejects(
      () =>
        extractStructured({
          ...base,
          images: [pdfImage],
          config: openRouter,
          fetchImpl: fakeFetch(status, { error: { code: status, message: 'no endpoint supports file input' } }),
        }),
      ExtractionError,
    );
    assertEquals(err.status, 502, 'a 502 gives the quota back');
    assertEquals(err.message.includes('não leu o PDF'), true, err.message);
    assertEquals(err.message.includes('RECEIPT_MODEL'), true, err.message);
    assertEquals(err.message.includes('fotos das páginas'), true, err.message);
  }
});

Deno.test('PDF: one with a password (/Encrypt in the trailer or in the xref stream) is refused before the AI, with why', async () => {
  const trailer = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<< /Size 9 /Root 1 0 R /Encrypt 8 0 R >>\n%%EOF');
  const xrefStream = new TextEncoder().encode('%PDF-1.7\n9 0 obj\n<</Type/XRef/Size 10/Encrypt<</Filter/Standard>>/Root 1 0 R>>stream\n..');
  assertEquals(pdfIsEncrypted(trailer), true);
  assertEquals(pdfIsEncrypted(xrefStream), true);
  assertEquals(pdfIsEncrypted(PDF), false);
  // Uma palavra que só começa como a entrada não conta.
  assertEquals(pdfIsEncrypted(new TextEncoder().encode('%PDF-1.4\n/EncryptMetadata false')), false);
  const locked = await assertRejects(() => toVisionPdf(new Blob([trailer])), ExtractionError);
  assertEquals(locked.status, 422);
  assertEquals(locked.message, PDF_LOCKED);
});
