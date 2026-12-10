import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, create } from 'react-test-renderer';

import { useImportNfce } from '../receipts';

// "mock" no nome: o jest.mock só enxerga variáveis assim. O banco de mentira guarda o mercado gravado; a função
// `nfce` de mentira devolve o nome da página como uma função publicada antes desta mudança o devolveria (com o CPF).
const mockDb = { storeName: '', stores: [] as Record<string, unknown>[] };

jest.mock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: {} }));
jest.mock('expo-image-picker', () => ({}));
jest.mock('@/lib/session', () => ({ endSessionIfGone: async () => false }));
jest.mock('../learnedAbbreviations', () => ({ loadLearnedAbbreviations: async () => undefined }));

jest.mock('@/lib/supabase', () => {
  const table = (name: string) => {
    let verb: 'select' | 'insert' | 'delete' = 'select';
    let values: unknown;
    const answer = () => {
      if (name === 'stores' && verb === 'insert') {
        mockDb.stores.push(values as Record<string, unknown>);
        return { data: { id: 's-novo' }, error: null };
      }
      if (name === 'receipts' && verb === 'insert') return { data: { id: 'n1' }, error: null };
      // Nenhum mercado com este CNPJ na casa, nenhuma nota com a chave: o mercado é criado.
      return { data: null, error: null };
    };
    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: () => builder,
      in: () => builder,
      limit: () => builder,
      insert: (rows: unknown) => {
        verb = 'insert';
        values = rows;
        return builder;
      },
      delete: () => {
        verb = 'delete';
        return builder;
      },
      maybeSingle: async () => answer(),
      single: async () => answer(),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(answer()).then(resolve),
    };
    return builder;
  };
  return {
    supabase: {
      from: table,
      rpc: async () => ({ data: [], error: null }),
      functions: {
        invoke: async () => ({
          data: {
            store: { name: mockDb.storeName, cnpj: null, address: null },
            issuedAtLocal: null,
            total: 9.9,
            items: [{ description: 'TOALHA', code: null, quantity: 1, unit: 'UN', unitPrice: 9.9, totalPrice: 9.9 }],
          },
          error: null,
        }),
      },
    },
    unwrap: (result: { data: unknown; error: unknown }) => {
      if (result.error) throw result.error;
      return result.data;
    },
  };
});

async function importWithStoreName(storeName: string) {
  mockDb.storeName = storeName;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  let importNfce: ReturnType<typeof useImportNfce> | undefined;
  function Probe() {
    importNfce = useImportNfce();
    return null;
  }
  let renderer: ReturnType<typeof create> | undefined;
  await act(async () => {
    renderer = create(
      <QueryClientProvider client={queryClient}>
        <Probe />
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await importNfce!.mutateAsync({
      url: 'https://nfce.fazenda.sp.gov.br/qr?p=1',
      accessKey: '35261012345678000199650010000123451000012347',
      uf: '35',
      cnpj: '12345678000199',
      month: '2026-10',
    });
  });
  await act(async () => renderer?.unmount());
  queryClient.clear();
  return mockDb.stores.at(-1);
}

afterEach(() => {
  mockDb.stores = [];
});

describe('leitura do QR code: o mercado novo nasce sem o CPF que a razão social do MEI traz', () => {
  it('o nome vai sem o CPF, como o banco o guarda', async () => {
    const store = await importWithStoreName('JOAO DA SILVA 123.456.789-01');
    expect(store).toEqual({ name: 'JOAO DA SILVA', cnpj: '12345678000199', address: null });
  });

  it('só o CPF não é nome: o mercado leva o CNPJ, como o mercado sem nome', async () => {
    const store = await importWithStoreName('CPF 12345678901');
    expect(store).toEqual({ name: 'CNPJ 12345678000199', cnpj: '12345678000199', address: null });
  });

  it('sem CPF, o nome segue como a página mostra', async () => {
    const store = await importWithStoreName('SUPERMERCADO BOM PREÇO LTDA');
    expect(store).toEqual({ name: 'SUPERMERCADO BOM PREÇO LTDA', cnpj: '12345678000199', address: null });
  });
});
