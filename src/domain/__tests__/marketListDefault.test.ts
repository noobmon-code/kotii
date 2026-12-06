import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';

import {
  canBeMarketDefault,
  houseMarketList,
  MARKET_DEFAULT_ACTION,
  marketDefaultDone,
  marketDefaultKnown,
  marketDefaultRowLabel,
  preselectedList,
  type MarketListLike,
} from '../marketListDefault';

const list = (id: string, created_at: string, extra: Partial<MarketListLike> = {}): MarketListLike => ({
  id,
  kind: 'mercado',
  archived_at: null,
  created_at,
  ...extra,
});

describe('a lista que já vem marcada (as compras da dieta)', () => {
  it('a padrão da casa, não a de mercado mais nova', () => {
    const lists = [
      list('farmacia', '2026-12-05T10:00:00Z', { kind: 'farmacia', market_default: false }),
      list('churrasco', '2026-12-04T10:00:00Z', { market_default: false }),
      list('mercado', '2026-10-01T10:00:00Z', { market_default: true }),
    ];
    expect(preselectedList(lists)?.id).toBe('mercado');
  });

  it('sem lista de mercado aberta, a primeira oferecida; sem nenhuma, nada (o chip "Nova lista")', () => {
    expect(preselectedList([list('farmacia', '2026-12-05T10:00:00Z', { kind: 'farmacia' })])?.id).toBe('farmacia');
    expect(preselectedList([])).toBeUndefined();
  });
});

describe('a lista de mercado da casa', () => {
  it('a escolhida, mesmo com outra criada depois (o pedido: não é a última criada)', () => {
    const lists = [
      list('churrasco', '2026-12-04T10:00:00Z', { market_default: false }),
      list('mercado', '2026-10-01T10:00:00Z', { market_default: true }),
    ];
    expect(houseMarketList(lists)?.id).toBe('mercado');
  });

  it('a escolhida arquivada, ou nenhuma escolhida: a aberta mais recente, como open_market_list', () => {
    const lists = [
      list('mercado', '2026-10-01T10:00:00Z', { market_default: true, archived_at: '2026-12-01T10:00:00Z' }),
      list('feira', '2026-11-01T10:00:00Z', { market_default: false }),
      list('churrasco', '2026-12-04T10:00:00Z', { market_default: false }),
      list('farmacia', '2026-12-05T10:00:00Z', { kind: 'farmacia', market_default: false }),
    ];
    expect(houseMarketList(lists)?.id).toBe('churrasco');
    // Banco de antes da escolha: sem o campo, a de sempre.
    expect(houseMarketList(lists.map(({ market_default: _, ...rest }) => rest))?.id).toBe('churrasco');
  });

  it('no empate da hora, o menor id (a ordem do servidor)', () => {
    expect(houseMarketList([list('b', '2026-12-04T10:00:00Z'), list('a', '2026-12-04T10:00:00Z')])?.id).toBe('a');
  });

  it('sem lista de mercado aberta: nenhuma (o servidor cria uma "Mercado")', () => {
    expect(houseMarketList([list('farmacia', '2026-12-05T10:00:00Z', { kind: 'farmacia' })])).toBeNull();
    expect(houseMarketList(undefined)).toBeNull();
  });

  it('a escolha só é conhecida quando as listas vêm com o campo', () => {
    expect(marketDefaultKnown([list('a', '2026-12-04T10:00:00Z')])).toBe(false);
    expect(marketDefaultKnown([list('a', '2026-12-04T10:00:00Z', { market_default: false })])).toBe(true);
    expect(marketDefaultKnown(undefined)).toBe(false);
  });
});

describe('"Usar como lista padrão" no menu da lista', () => {
  const lists = [
    list('mercado', '2026-10-01T10:00:00Z', { market_default: true }),
    list('churrasco', '2026-12-04T10:00:00Z', { market_default: false }),
    list('farmacia', '2026-12-05T10:00:00Z', { kind: 'farmacia', market_default: false }),
  ];

  it('nas outras listas de mercado abertas', () => {
    expect(canBeMarketDefault(lists[1], lists)).toBe(true);
  });

  it('não na que já é a da casa, nem na de farmácia, nem na arquivada, nem sem o banco da escolha', () => {
    expect(canBeMarketDefault(lists[0], lists)).toBe(false);
    expect(canBeMarketDefault(lists[2], lists)).toBe(false);
    expect(canBeMarketDefault({ ...lists[1], archived_at: '2026-12-05T10:00:00Z' }, lists)).toBe(false);
    const before = lists.map(({ market_default: _, ...rest }) => rest);
    expect(canBeMarketDefault(before[0], before)).toBe(false);
    expect(canBeMarketDefault(undefined, lists)).toBe(false);
  });

  it('a da casa por ser a mais nova (nenhuma escolhida aberta) também já é a padrão', () => {
    const none = lists.map((l) => ({ ...l, market_default: false }));
    expect(canBeMarketDefault(none[1], none)).toBe(false);
    expect(canBeMarketDefault(none[0], none)).toBe(true);
  });

  it('os textos', () => {
    expect(MARKET_DEFAULT_ACTION).toBe('Usar como lista padrão');
    expect(marketDefaultDone('Mercado')).toBe(
      'Agora o atalho "Lista de mercado", o "Acho que acabou" e a despensa usam "Mercado", para toda a casa.',
    );
    expect(marketDefaultRowLabel('Mercado', '2 de 3 itens pendentes')).toBe('Mercado, lista padrão da casa, 2 de 3 itens pendentes');
  });
});

describe('a mesma regra que o servidor', () => {
  const sql = readFileSync(join(__dirname, '../../../supabase/migrations/20261206104550_market_list_default.sql'), 'utf8');

  it('open_market_list e o arquivar escolhem a mais nova com o mesmo desempate (created_at desc, id)', () => {
    expect(sql.match(/order by l\.created_at desc, l\.id\b/g)).toHaveLength(2);
    expect(sql).toMatch(/order by l\.household_id, l\.created_at desc, l\.id;/);
  });
});
