import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { MARKET_DEFAULT_GONE, MARKET_DEFAULT_NOT_READY, MARKET_DEFAULT_OFFLINE } from '@/domain/marketListDefault';

import { useSetMarketListDefault } from '../market';

// "Usar como lista padrão": a função do banco, o resumo das listas na hora e os avisos de cada recusa.

// "mock" no nome: o jest.mock só enxerga variáveis assim.
const mockRpc = {
  calls: [] as { name: string; args: Record<string, unknown> }[],
  reply: { data: null, error: null } as { data: unknown; error: unknown },
};

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (name: string, args: Record<string, unknown>) => {
      mockRpc.calls.push({ name, args });
      return mockRpc.reply;
    },
  },
  unwrap: (result: { data: unknown; error: unknown }) => {
    if (result.error) throw result.error;
    return result.data;
  },
}));

const summary = (id: string, market_default?: boolean) => ({
  id,
  name: id,
  kind: 'mercado',
  archived_at: null,
  created_at: '2026-12-01T10:00:00Z',
  pending: 0,
  total: 0,
  items: [],
  ...(market_default === undefined ? {} : { market_default }),
});

let renderer: ReactTestRenderer | undefined;

async function choose(client: QueryClient, listId: string) {
  let setDefault: ReturnType<typeof useSetMarketListDefault> | undefined;
  function Probe() {
    setDefault = useSetMarketListDefault(listId);
    return null;
  }
  await act(async () => {
    renderer = create(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    );
  });
  let result: Promise<void> | undefined;
  await act(async () => {
    result = setDefault!.mutateAsync();
    await result.catch(() => undefined);
  });
  return result!;
}

const newClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false, networkMode: 'always' } } });

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  mockRpc.calls = [];
  mockRpc.reply = { data: null, error: null };
  onlineManager.setOnline(true);
});

describe('"Usar como lista padrão"', () => {
  it('chama a função com a lista e marca a escolhida no resumo na hora (só ela)', async () => {
    const client = newClient();
    client.setQueryData(['lists'], [summary('feira', true), summary('mercado', false)]);
    await choose(client, 'mercado');
    expect(mockRpc.calls).toEqual([{ name: 'set_market_list_default', args: { p_list_id: 'mercado' } }]);
    expect((client.getQueryData<{ id: string; market_default?: boolean }[]>(['lists']) ?? []).map((l) => [l.id, l.market_default])).toEqual([
      ['feira', false],
      ['mercado', true],
    ]);
    expect(client.getQueryState(['lists'])?.isInvalidated).toBe(true);
  });

  it('sem internet: não chama e diz para escolher quando a conexão voltar', async () => {
    onlineManager.setOnline(false);
    await expect(choose(newClient(), 'mercado')).rejects.toThrow(MARKET_DEFAULT_OFFLINE);
    expect(mockRpc.calls).toEqual([]);
  });

  it('a lista arquivada em outro aparelho (P0002): o aviso diz que ela não pode ser a padrão, e as listas são buscadas de novo', async () => {
    const client = newClient();
    client.setQueryData(['lists'], [summary('feira', true), summary('mercado', false)]);
    mockRpc.reply = { data: null, error: { code: 'P0002', message: 'list not open' } };
    await expect(choose(client, 'mercado')).rejects.toThrow(MARKET_DEFAULT_GONE);
    expect(client.getQueryState(['lists'])?.isInvalidated).toBe(true);
  });

  it('a função que o PostgREST ainda não vê: ainda não está disponível', async () => {
    mockRpc.reply = {
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function public.set_market_list_default(p_list_id) in the schema cache' },
    };
    await expect(choose(newClient(), 'mercado')).rejects.toThrow(MARKET_DEFAULT_NOT_READY);
  });

  it('a cópia guardada sem o campo (de antes da escolha) não ganha o campo na hora: a busca traz', async () => {
    const client = newClient();
    client.setQueryData(['lists'], [summary('feira'), summary('mercado')]);
    await choose(client, 'mercado');
    expect((client.getQueryData<Record<string, unknown>[]>(['lists']) ?? []).every((l) => !('market_default' in l))).toBe(true);
  });
});
