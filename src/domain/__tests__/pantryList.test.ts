import { describe, expect, it } from '@jest/globals';

import { listsFor, newListKind, pantryChoiceLabels, pantryListTarget } from '../pantryList';

const list = (id: string, kind: 'mercado' | 'farmacia' | 'outros', created_at: string, archived_at: string | null = null) => ({
  id,
  name: id,
  kind,
  created_at,
  archived_at,
});

describe('para qual lista vai o que acabou na despensa', () => {
  const lists = [
    list('Mercado', 'mercado', '2026-10-01T10:00:00Z'),
    list('Feira', 'mercado', '2026-10-15T10:00:00Z'),
    list('Farmácia', 'farmacia', '2026-10-17T10:00:00Z'),
    list('Churrasco', 'outros', '2026-10-16T10:00:00Z'),
    list('Velha', 'mercado', '2026-10-18T10:00:00Z', '2026-10-18T11:00:00Z'),
  ];

  it('a última lista criada em que o item cabe vem primeiro; a arquivada fica de fora', () => {
    expect(listsFor('mercearia', lists).map((l) => l.id)).toEqual(['Churrasco', 'Feira', 'Mercado']);
  });

  it('remédio só cabe na farmácia e nas listas de "outros"', () => {
    expect(listsFor('medicamentos', lists).map((l) => l.id)).toEqual(['Farmácia', 'Churrasco']);
  });

  it('higiene cabe em todas', () => {
    expect(listsFor('higiene', lists).map((l) => l.id)).toEqual(['Farmácia', 'Churrasco', 'Feira', 'Mercado']);
  });

  it('a padrão da casa vem primeiro quando o item cabe nela, mesmo com outras mais novas', () => {
    const withDefault = lists.map((l) => ({ ...l, market_default: l.id === 'Mercado' }));
    expect(listsFor('mercearia', withDefault).map((l) => l.id)).toEqual(['Mercado', 'Churrasco', 'Feira']);
    expect(listsFor('higiene', withDefault).map((l) => l.id)).toEqual(['Mercado', 'Farmácia', 'Churrasco', 'Feira']);
    // Remédio não cabe nela: a de sempre.
    expect(listsFor('medicamentos', withDefault).map((l) => l.id)).toEqual(['Farmácia', 'Churrasco']);
    // A padrão arquivada não conta.
    const archived = withDefault.map((l) => (l.id === 'Mercado' ? { ...l, archived_at: '2026-10-19T10:00:00Z' } : l));
    expect(listsFor('mercearia', archived).map((l) => l.id)).toEqual(['Churrasco', 'Feira']);
  });

  it('o menu diz para onde vai: a lista padrão, a última lista ou a que será criada', () => {
    const [mercado, feira] = lists;
    expect(pantryListTarget({ ...mercado, market_default: true }, 'mercearia')).toBe('pôr na lista padrão (“Mercado”)');
    expect(pantryListTarget({ ...feira, market_default: false }, 'mercearia')).toBe('pôr na última lista (“Feira”)');
    expect(pantryListTarget(feira, 'mercearia')).toBe('pôr na última lista (“Feira”)');
    expect(pantryListTarget(undefined, 'mercearia')).toBe('pôr na lista de mercado');
    expect(pantryListTarget(undefined, 'medicamentos')).toBe('pôr na lista da farmácia');
  });

  it('"escolher a lista" diz qual é a padrão e qual é a mais nova das outras', () => {
    const withDefault = lists.map((l) => ({ ...l, market_default: l.id === 'Mercado' }));
    expect(pantryChoiceLabels(listsFor('mercearia', withDefault))).toEqual(['Mercado (a padrão)', 'Churrasco (a mais nova)', 'Feira']);
    expect(pantryChoiceLabels(listsFor('mercearia', lists))).toEqual(['Churrasco (a mais nova)', 'Feira', 'Mercado']);
  });

  it('não mexe na ordem de quem passou as listas', () => {
    const copy = [...lists];
    listsFor('mercearia', copy);
    expect(copy).toEqual(lists);
  });

  it('sem lista aberta: farmácia para o que só cabe nela, mercado para o resto', () => {
    expect(newListKind('medicamentos')).toBe('farmacia');
    expect(newListKind('mercearia')).toBe('mercado');
    expect(newListKind('higiene')).toBe('mercado');
  });
});
