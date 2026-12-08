import { describe, expect, it } from '@jest/globals';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import {
  canLookupAgain,
  cnpjSearchUrl,
  companyNameOptions,
  decisionLine,
  legalNameLine,
  mapsUrl,
  nicknamesLine,
  receitaLine,
  REVIEW_MIN_HOUSEHOLDS,
  reviewCounts,
  reviewFromServer,
  reviewGroup,
  reviewRows,
  reviewSubtitle,
  reviewTitle,
  suggestedName,
  type ReceitaStatus,
  type StoreNameReview,
} from '../storeModeration';

const CBD = 'COMPANHIA BRASILEIRA DE DISTRIBUICAO';

const row = (cnpj: string, patch: Partial<StoreNameReview> = {}): StoreNameReview => ({
  cnpj,
  name: null,
  source: null,
  reviewed_at: null,
  receita_status: 'sem_fantasia',
  receita_name: null,
  receita_trade_name: null,
  receita_activity: null,
  note_name: null,
  address: null,
  households: null,
  nicknames: [],
  company_names: [],
  ...patch,
});

describe('as abas da moderação', () => {
  it('com nome padrão, ou já revisado (também sem nome), "Com nome"; esperando a Receita, "Na Receita"; o resto, revisar', () => {
    expect(reviewGroup(row('1', { name: 'Assaí', source: 'receita', receita_status: 'ok' }))).toBe('decididos');
    expect(reviewGroup(row('1', { source: 'revisao', reviewed_at: '2026-10-23T10:00:00Z' }))).toBe('decididos');
    // Consultando de novo um CNPJ que já tem nome: continua com nome.
    expect(reviewGroup(row('1', { name: 'Assaí', source: 'revisao', receita_status: 'pendente' }))).toBe('decididos');
    expect(reviewGroup(row('1', { receita_status: 'pendente' }))).toBe('consultando');
    for (const status of ['sem_fantasia', 'pessoa', 'sem_dados', 'nao_achou', 'erro'] as ReceitaStatus[]) {
      expect(reviewGroup(row('1', { receita_status: status }))).toBe('revisar');
    }
  });

  it('cada aba, primeiro o que está em mais casas, depois pelo nome; e quantos há em cada uma', () => {
    const rows = [
      row('3', { note_name: 'MERCADINHO BOA VISTA' }),
      row('1', { note_name: CBD, households: 7 }),
      row('6', { note_name: 'ZONA SUL', households: 5 }),
      row('2', { note_name: 'ATACADAO S.A.' }),
      row('4', { name: 'Assaí', source: 'receita', receita_status: 'ok' }),
      row('5', { receita_status: 'pendente' }),
    ];
    expect(reviewRows(rows, 'revisar').map((r) => r.cnpj)).toEqual(['1', '6', '2', '3']);
    expect(reviewCounts(rows)).toEqual({ revisar: 4, consultando: 1, decididos: 1 });
  });

  it('os de menos de 5 casas ficam juntos, pelo nome, mesmo quando um banco de antes manda o número', () => {
    const rows = [
      row('3', { note_name: 'CCC', households: 4 }),
      row('1', { note_name: 'BBB', households: 1 }),
      row('2', { note_name: 'AAA' }),
    ];
    expect(reviewRows(rows, 'revisar').map((r) => r.cnpj)).toEqual(['2', '1', '3']);
  });
});

describe('as poucas casas (decisão do dono em 08/12/2026)', () => {
  it('abaixo de 5 casas, o número não aparece e o apelido que menos de 5 casas deram também não', () => {
    expect(REVIEW_MIN_HOUSEHOLDS).toBe(5);
    // Como o banco de antes da migração mandava: o número de casas e cada apelido, também de uma casa só.
    const old = row('47508411000156', {
      households: 4,
      nicknames: [
        { name: 'Pão de Açúcar', households: 6 },
        { name: 'Pão de Açúcar Miramar', households: 5 },
        { name: 'Mercado da Tia', households: 4 },
        { name: 'Casa da sogra', households: 1 },
      ],
    });
    const shown = reviewFromServer(old);
    expect(shown.households).toBeNull();
    expect(shown.nicknames).toEqual([
      { name: 'Pão de Açúcar', households: 6 },
      { name: 'Pão de Açúcar Miramar', households: 5 },
    ]);
    expect(reviewFromServer({ ...old, households: 5 }).households).toBe(5);
    expect(reviewFromServer({ ...old, households: 12 }).households).toBe(12);
  });

  it('o que o banco novo manda passa igual, e as listas que faltam viram vazias', () => {
    const fresh = row('1', {
      households: null,
      nicknames: [{ name: 'Bemais', households: 9 }],
      company_names: [{ name: 'Bemais', stores: 2 }],
    });
    expect(reviewFromServer(fresh)).toEqual(fresh);
    const bare = { ...row('1'), nicknames: null, company_names: null } as unknown as StoreNameReview;
    expect(reviewFromServer(bare)).toMatchObject({ nicknames: [], company_names: [] });
  });

  it('a store_names_for_review em vigor só dá o número e o apelido de 5 casas ou mais', () => {
    // A definição que vale é a da última migração que cria a função.
    const dir = join(__dirname, '../../../supabase/migrations');
    const sources = readdirSync(dir)
      .filter((name) => name.endsWith('.sql'))
      .sort()
      .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));
    const created = /create\s+(or\s+replace\s+)?function\s+public\.store_names_for_review\s*\(/i;
    const newest = sources.filter((source) => created.test(source.sql)).at(-1)!;
    expect(newest.name).toBe('20261208130400_store_review_small_counts.sql');
    const start = newest.sql.search(created);
    const body = newest.sql.slice(start, newest.sql.indexOf('$$;', start));
    // As duas contagens de casas (o número e cada apelido) passam pelo mínimo; a contagem de antes, sem ele, não volta.
    expect([...body.matchAll(/count\(distinct [a-z]\.household_id\)\s*>=\s*(\d+)/g)].map((match) => Number(match[1]))).toEqual([
      REVIEW_MIN_HOUSEHOLDS,
      REVIEW_MIN_HOUSEHOLDS,
    ]);
    expect(body).toMatch(/having count\(distinct g\.household_id\) >= \d+/);
    expect(body).not.toMatch(/count\(\*\)::int from public\.stores/);
  });
});

describe('o cartão de um CNPJ', () => {
  it('o título: o nome padrão, o da nota ou o CNPJ; embaixo, o CNPJ e em quantas casas', () => {
    expect(reviewTitle(row('47508411000156', { name: 'Pão de Açúcar', note_name: CBD }))).toBe('Pão de Açúcar');
    expect(reviewTitle(row('47508411000156', { note_name: CBD }))).toBe(CBD);
    expect(reviewTitle(row('47508411000156'))).toBe('CNPJ 47.508.411/0001-56');
    expect(reviewSubtitle(row('47508411000156'))).toBe('CNPJ 47.508.411/0001-56 · em menos de 5 casas');
    expect(reviewSubtitle(row('47508411000156', { households: 5 }))).toBe('CNPJ 47.508.411/0001-56 · em 5 casas');
    expect(reviewSubtitle(row('47508411000156', { households: 12 }))).toBe('CNPJ 47.508.411/0001-56 · em 12 casas');
    // O número de um banco de antes da migração, abaixo de 5, também não aparece.
    expect(reviewSubtitle(row('47508411000156', { households: 1 }))).toBe('CNPJ 47.508.411/0001-56 · em menos de 5 casas');
  });

  it('o que a Receita disse, em palavras', () => {
    const line = (receita_status: ReceitaStatus, receita_trade_name: string | null = null) => receitaLine({ receita_status, receita_trade_name });
    expect(line('pendente')).toBe('Consultando a Receita…');
    expect(line('ok', 'ASSAI ATACADISTA')).toBe('Nome fantasia na Receita: ASSAI ATACADISTA');
    expect(line('sem_fantasia')).toBe('Sem nome fantasia na Receita.');
    expect(line('sem_fantasia', CBD)).toBe(`Nome fantasia na Receita: ${CBD} (igual à razão social ou longo demais)`);
    expect(line('pessoa')).toBe('Cadastro de pessoa (MEI ou individual): nada da Receita é guardado.');
    expect(line('sem_dados')).toBe('A Receita não disse se é empresa ou pessoa.');
    expect(line('nao_achou')).toBe('CNPJ não encontrado na Receita.');
    expect(line('erro')).toBe('A Receita não respondeu depois de 5 tentativas.');
  });

  it('a razão social só quando não é o nome da nota', () => {
    expect(legalNameLine({ receita_name: CBD, note_name: CBD })).toBeNull();
    expect(legalNameLine({ receita_name: CBD, note_name: 'CIA BRASILEIRA DE DISTRIB' })).toBe(`Razão social: ${CBD}`);
    expect(legalNameLine({ receita_name: null, note_name: CBD })).toBeNull();
  });

  it('os apelidos das casas, só os de 5 casas ou mais, com quantas deram cada um', () => {
    expect(nicknamesLine({ nicknames: [] })).toBeNull();
    expect(
      nicknamesLine({
        nicknames: [
          { name: 'Pão de Açúcar', households: 7 },
          { name: 'Pão de Açúcar Miramar', households: 5 },
        ],
      }),
    ).toBe('Apelidos nas casas: Pão de Açúcar (7 casas), Pão de Açúcar Miramar (5 casas)');
    // O que um banco de antes ainda mandasse de menos de 5 casas fica de fora.
    expect(nicknamesLine({ nicknames: [{ name: 'Casa da sogra', households: 1 }] })).toBeNull();
    expect(
      nicknamesLine({
        nicknames: [
          { name: 'Pão de Açúcar', households: 5 },
          { name: 'Mercado da Tia', households: 4 },
        ],
      }),
    ).toBe('Apelidos nas casas: Pão de Açúcar (5 casas)');
  });

  it('a decisão de agora', () => {
    expect(decisionLine({ name: 'Assaí', source: 'receita', reviewed_at: null })).toBe('Nome padrão: Assaí (da Receita)');
    expect(decisionLine({ name: 'Assaí', source: 'revisao', reviewed_at: '2026-10-23T10:00:00Z' })).toBe('Nome padrão: Assaí (revisado)');
    expect(decisionLine({ name: null, source: 'revisao', reviewed_at: '2026-10-23T10:00:00Z' })).toBe('Revisado: fica o nome da nota.');
    expect(decisionLine({ name: null, source: null, reviewed_at: null })).toBeNull();
  });

  it('o campo já vem com o nome de agora, o apelido mais comum ou o nome fantasia que cabe', () => {
    const nick = [{ name: 'Pão de Açúcar', households: 6 }];
    expect(suggestedName(row('1', { name: 'Assaí', nicknames: nick }))).toBe('Assaí');
    expect(suggestedName(row('1', { nicknames: nick, receita_trade_name: 'PAO DE ACUCAR' }))).toBe('Pão de Açúcar');
    expect(suggestedName(row('1', { receita_trade_name: 'PAO DE ACUCAR' }))).toBe('PAO DE ACUCAR');
    // O apelido de menos de 5 casas não é sugerido (um banco de antes da migração ainda o mandaria).
    expect(suggestedName(row('1', { nicknames: [{ name: 'Casa da sogra', households: 2 }], receita_trade_name: 'PAO DE ACUCAR' }))).toBe(
      'PAO DE ACUCAR',
    );
    expect(suggestedName(row('1', { receita_trade_name: 'M'.repeat(61) }))).toBe('');
    expect(suggestedName(row('1'))).toBe('');
  });

  it('consultar de novo só quando a Receita não deu o nome e não está consultando', () => {
    expect(canLookupAgain({ receita_status: 'ok' })).toBe(false);
    expect(canLookupAgain({ receita_status: 'pendente' })).toBe(false);
    for (const status of ['sem_fantasia', 'pessoa', 'sem_dados', 'nao_achou', 'erro'] as ReceitaStatus[]) {
      expect(canLookupAgain({ receita_status: status })).toBe(true);
    }
  });

  it('os nomes padrão das outras lojas da empresa, com quantas lojas quando é mais de uma', () => {
    expect(companyNameOptions(row('1'))).toEqual([]);
    expect(
      companyNameOptions(
        row('1', {
          company_names: [
            { name: 'Pão de Açúcar', stores: 3 },
            { name: 'Extra', stores: 1 },
          ],
        }),
      ),
    ).toEqual([
      { name: 'Pão de Açúcar', label: 'Pão de Açúcar (3 lojas)' },
      { name: 'Extra', label: 'Extra' },
    ]);
  });

  it('o mapa só com o endereço (o nome da nota de um MEI é o da pessoa); a busca do CNPJ formatado', () => {
    expect(mapsUrl({ address: null })).toBeNull();
    expect(mapsUrl({ address: 'Av. Epitácio Pessoa, 4200' })).toBe(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('Av. Epitácio Pessoa, 4200')}`,
    );
    expect(cnpjSearchUrl({ cnpj: '47508411000156' })).toBe(`https://www.google.com/search?q=${encodeURIComponent('CNPJ 47.508.411/0001-56')}`);
  });
});
