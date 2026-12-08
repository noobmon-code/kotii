import { describe, expect, it, jest } from '@jest/globals';
import { FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';

import { fetchJevMatches } from '../jevMatch';

jest.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: jest.fn() } } }));
jest.mock('@/data/financeBeta', () => ({ useBeta: jest.fn() }));

const invoke = supabase.functions.invoke as unknown as jest.Mock<(...args: unknown[]) => Promise<{ data: unknown; error: unknown }>>;
const lines = [{ id: 'a', text: 'BISC OREO 90G', options: ['Biscoito Recheado Oreo', 'Queijo Prato'], productIds: ['p-oreo', 'p-prato'] }];

describe('a pergunta ao Jev (match-products)', () => {
  it('manda só o texto e os nomes; a resposta vira o produto de cada linha', async () => {
    invoke.mockResolvedValueOnce({ data: { matches: [{ id: 'a', option: 0, probability: 0.97 }] }, error: null });
    expect(await fetchJevMatches(lines)).toEqual([{ itemId: 'a', productId: 'p-oreo', probability: 0.97 }]);
    expect(invoke).toHaveBeenLastCalledWith('match-products', {
      body: { lines: [{ id: 'a', text: 'BISC OREO 90G', options: ['Biscoito Recheado Oreo', 'Queijo Prato'] }] },
    });
  });

  it('a função ainda não publicada (404) responde null; outro erro sobe', async () => {
    invoke.mockResolvedValueOnce({ data: null, error: new FunctionsHttpError(new Response('', { status: 404 })) });
    expect(await fetchJevMatches(lines)).toBeNull();
    const refused = new FunctionsHttpError(new Response('', { status: 403 }));
    invoke.mockResolvedValueOnce({ data: null, error: refused });
    await expect(fetchJevMatches(lines)).rejects.toBe(refused);
  });
});
