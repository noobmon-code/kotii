import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { buildEntries, type Entry, type ExpenseForSpending } from '@/domain/finance';
import { FEATURES } from '@/lib/features';
import { BarRow } from '@/features/market/BarRow';
import { FinanceSummaryPanel } from '@/features/finance/FinanceSummaryPanel';
import { SplitSection } from '@/features/finance/SplitSection';
import { IconButton, ListRow } from '@/ui/primitives';

// O Resumo de Casa → Finanças de verdade, com as buscas trocadas por respostas prontas: no mês corrente a conta vai
// até hoje (domain/finance, countedRange), e o lançamento com data depois de hoje fica de fora do total, das colunas,
// da comparação, das categorias, do orçamento, de "Onde mais gastou", da divisão e dos lançamentos, e aparece à
// parte, com as mesmas linhas, até o dia chegar. O orçamento e o total do Mercado do mês são os de verdade.

// "mock" no nome: o jest.mock só enxerga variáveis assim.
const mockState = { entries: [] as Entry[], budgets: [] as { category: string; monthly_limit: number }[] };
const mockRouter = { push: jest.fn(), setParams: jest.fn() };

jest.mock('expo-router', () => ({
  router: {
    push: (...args: unknown[]) => mockRouter.push(...args),
    setParams: (...args: unknown[]) => mockRouter.setParams(...args),
  },
}));
jest.mock('@/data/finance', () => {
  const answer = <T,>(data: T) => ({ data, isPending: false, isError: false, error: null, refetch: jest.fn() });
  return {
    useSpending: () => answer(mockState.entries),
    // Sem nota: o Mercado do mês conta só os gastos de Mercado lançados sem nota.
    useSpendingReceipts: () => answer([]),
    useBills: () => answer([]),
    useBudgets: () => answer(mockState.budgets),
  };
});
jest.mock('@/lib/auth', () => ({ useHousehold: () => ({ data: { members: [] } }) }));
// A divisão tem os testes dela: aqui, só com quais lançamentos ela faz a conta.
jest.mock('@/features/finance/SplitSection', () => ({ SplitSection: () => null }));
jest.mock('@/ui/Backdrop', () => ({ Backdrop: () => null }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => ({ __esModule: true, default: () => null }));

const expense = (id: string, spent_on: string, amount: number, category = 'mercado'): ExpenseForSpending => ({
  id,
  spent_on,
  amount,
  category,
  description: id,
});

/** Hoje é 13 de dezembro: o Churrasco foi lançado com a data de amanhã, e a Ceia, com a do dia 31. */
const DECEMBER = buildEntries(
  [],
  [],
  [
    expense('Feira', '2026-12-13', 40),
    expense('Farmácia', '2026-12-02', 25, 'saude'),
    expense('Churrasco', '2026-12-14', 200),
    expense('Ceia', '2026-12-31', 150, 'alimentacao'),
    expense('Sacolão', '2026-11-05', 30),
    // Depois do dia 13: só o mês fechado inteiro a conta.
    expense('Feira grande', '2026-11-28', 70),
  ],
);

let renderer: ReactTestRenderer | undefined;

type Rendered = ReturnType<ReactTestRenderer['toJSON']> | string;
const texts = (node: Rendered): string[] =>
  node == null ? [] : typeof node === 'string' ? [node] : Array.isArray(node) ? node.flatMap(texts) : (node.children ?? []).flatMap(texts);
const page = () => texts(renderer!.toJSON()).join('\n');

async function mount() {
  await act(async () => {
    renderer = create(<FinanceSummaryPanel />);
  });
  return page();
}

const rowTitles = () => renderer!.root.findAllByType(ListRow).map((row) => row.props.title);
const row = (title: string) => renderer!.root.findAllByType(ListRow).find((candidate) => candidate.props.title === title)!;
const bars = () => renderer!.root.findAllByType(BarRow).map((bar) => bar.props.accessibilityLabel);

beforeAll(() => {
  // Só o relógio é de mentira; os temporizadores seguem de verdade.
  jest.useFakeTimers({
    now: new Date(2026, 11, 13, 12),
    doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
  });
});

afterAll(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  // O Resumo só existe com a chave de Finanças ligada.
  jest.replaceProperty(FEATURES, 'finance', true);
  mockState.entries = DECEMBER;
  mockState.budgets = [{ category: 'mercado', monthly_limit: 100 }];
  mockRouter.push.mockClear();
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  jest.restoreAllMocks();
});

describe('o mês corrente vai até hoje', () => {
  it('o total, a coluna do mês e a comparação deixam de fora o que tem data depois de hoje', async () => {
    const text = await mount();
    // 40 da feira de hoje e 25 da farmácia; os 350 de depois de hoje ficam de fora.
    expect(text).toContain(['Gastos de dezembro até hoje', 'R$ 65,00', 'R$ 35,00 a mais que até o dia 13 de novembro'].join('\n'));
    // As colunas dos meses: o que o leitor de tela diz de cada uma (sem repetir o nó de cada camada do botão).
    const columns = new Set(
      renderer!.root
        .findAll((node) => node.props.accessibilityRole === 'button' && /de 2026: /.test(node.props.accessibilityLabel ?? ''))
        .map((column) => column.props.accessibilityLabel),
    );
    expect([...columns].slice(-2)).toEqual(['novembro de 2026: R$ 100,00', 'dezembro de 2026: R$ 65,00']);
  });

  it('as categorias, o orçamento, "Onde mais gastou", a divisão e os lançamentos contam só até hoje', async () => {
    const text = await mount();
    expect(bars()).toEqual(['Mercado: R$ 40,00, 62% do mês', 'Saúde: R$ 25,00, 38% do mês']);
    // O orçamento de Mercado (100): só a feira de hoje, longe do limite.
    expect(text).toContain('R$ 40,00 de R$ 100,00 · faltam R$ 60,00');
    expect(text).not.toContain('Passou do limite');
    // O Mercado do mês, que já contava até hoje, bate com a barra.
    expect(row('Mercado do mês').props.subtitle).toBe('R$ 40,00 em 1 ida');
    const lancamentos = text.slice(text.indexOf('Lançamentos'), text.indexOf('Depois de hoje'));
    expect(lancamentos).toContain('Feira');
    expect(lancamentos).toContain('Farmácia');
    expect(lancamentos).not.toContain('Churrasco');
    expect(lancamentos).not.toContain('Ceia');
    const where = text.slice(text.indexOf('Onde mais gastou'), text.indexOf('Lançamentos'));
    expect(where).not.toContain('Churrasco');
    expect(renderer!.root.findByType(SplitSection).props.entries.map((e: Entry) => e.description)).toEqual(['Feira', 'Farmácia']);
  });

  it('o que tem data depois de hoje aparece à parte, depois dos lançamentos, com as mesmas linhas, e abre o gasto', async () => {
    const text = await mount();
    expect(text.indexOf('Depois de hoje')).toBeGreaterThan(text.indexOf('Lançamentos'));
    expect(text).toContain('Com data depois de hoje: R$ 350,00 em 2 lançamentos. Entram na conta no dia de cada um.');
    // O mais próximo primeiro, depois das linhas dos lançamentos.
    expect(rowTitles().slice(-3)).toEqual(['Churrasco', 'Ceia', 'Despesas médicas para o IR']);
    expect(row('Churrasco').props.subtitle).toBe('14 dez · Gasto avulso · Mercado');
    await act(async () => row('Churrasco').props.onPress());
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/gasto/[id]', params: { id: 'Churrasco' } });
  });

  it('o filtro por categoria vale para os lançamentos que contam', async () => {
    await mount();
    const mercado = renderer!.root.findAllByType(BarRow).find((bar) => bar.props.label === 'Mercado')!;
    await act(async () => mercado.props.onPress());
    const text = page();
    const lancamentos = text.slice(text.indexOf('Lançamentos'), text.indexOf('Depois de hoje'));
    expect(lancamentos).toContain('Feira');
    expect(lancamentos).not.toContain('Farmácia');
    expect(lancamentos).not.toContain('Churrasco');
  });

  it('com só lançamentos depois de hoje, o mês está vazio até hoje, e as linhas deles não somem', async () => {
    mockState.entries = buildEntries([], [], [expense('Churrasco', '2026-12-14', 200)]);
    const text = await mount();
    expect(text).toContain(['Gastos de dezembro até hoje', 'R$ 0,00'].join('\n'));
    expect(text).toContain('Nada lançado em dezembro até hoje');
    expect(text).toContain('Com data depois de hoje: R$ 200,00 em 1 lançamento. Entra na conta no dia.');
    expect(rowTitles()).toContain('Churrasco');
    expect(text).not.toContain('Por categoria');
  });

  it('um mês fechado conta inteiro e não tem nada à parte', async () => {
    await mount();
    const previous = renderer!.root.findAllByType(IconButton).find((button) => button.props.label === 'Mês anterior')!;
    await act(async () => previous.props.onPress());
    const text = page();
    expect(text).toContain(['Gastos de novembro', 'R$ 100,00'].join('\n'));
    expect(text).not.toContain('Depois de hoje');
    expect(rowTitles()).not.toContain('Churrasco');
  });
});
