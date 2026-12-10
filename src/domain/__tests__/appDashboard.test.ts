import { describe, expect, it } from '@jest/globals';
import { readdirSync, readFileSync } from 'fs';
import path from 'path';

import { AI_KIND_LABELS } from '../aiUsage';
import {
  APP_AI_KINDS,
  APP_DASHBOARD_ACTIVITY_NOTE,
  APP_DASHBOARD_INVALID,
  APP_DASHBOARD_PRIVACY,
  APP_DASHBOARD_SMALL_NOTE,
  APP_FEATURES,
  APP_MIN_COUNT,
  APP_WITHHELD,
  DASHBOARD_DAYS,
  dashboardView,
  nukeMessagesByDay,
  parseAppDashboard,
  wholePercent,
  type AppDashboardDay,
  type DashboardView,
} from '../appDashboard';
import { addDays, formatShortDate, toISODate } from '../dates';

const TODAY = '2026-10-23';
const TERMS = '2026-10-22';
const NOW = new Date('2026-10-23T15:00:00Z');

type Raw = Record<string, unknown>;

/**
 * A resposta de app_dashboard do contrato, com os números de um banco pequeno, todos exatos, como um servidor de
 * antes de 20261210002436_app_dashboard_small_counts mandava (também os de menos de 5 casas ou pessoas): o app
 * mostra como vierem. A resposta do servidor de agora, com os números pequenos escondidos, é `withheldDashboard`.
 */
function rawDashboard(): Raw {
  return {
    generated_at: '2026-10-23T14:05:00Z',
    today: TODAY,
    accounts: { total: 5, new_7d: 1, new_30d: 3, confirmed: 5, in_household: 4 },
    active: { d1: 2, d7: 3, d30: 5 },
    retention: { eligible: 4, returned: 3 },
    households: { total: 4, shared: 1, members: 5, people_without_app: 2, pets: 1, new_30d: 2 },
    signups: Array.from({ length: 30 }, (_, index) => ({
      day: addDays(TODAY, index - 29),
      count: index === 29 ? 1 : index === 10 ? 2 : 0,
    })),
    daily: [
      { day: '2026-10-20', accounts: 4, active_users: 1, households: 3, ai: {}, backfilled: true },
      { day: '2026-10-21', accounts: 4, active_users: 2, households: 3, ai: {}, backfilled: true },
      { day: '2026-10-22', accounts: 5, active_users: 3, households: 4, ai: { chat: 4, photo: 8 }, backfilled: false },
      { day: '2026-10-23', accounts: 5, active_users: 2, households: 4, ai: { chat: 7, photo: 8 }, backfilled: false },
    ],
    // Os seis tipos de IA, como app_dashboard manda desde 20261121013508_app_dashboard_product_kind: o limite de
    // cada um e uma linha de cada nas casas perto do limite e no limite, também com zero. Uma casa chegou às 50
    // fotos de produto do mês.
    ai: {
      month: '2026-10',
      limits: { chat: 300, photo: 100, menu: 20, nfce: 200, finance: 100, product: 50 },
      months: [
        { month: '2026-09', kind: 'chat', uses: 10, households: 2 },
        { month: '2026-10', kind: 'chat', uses: 7, households: 1 },
        { month: '2026-10', kind: 'photo', uses: 8, households: 2 },
        { month: '2026-10', kind: 'product', uses: 50, households: 1 },
      ],
      near_limit: [
        { kind: 'chat', households: 0 },
        { kind: 'photo', households: 1 },
        { kind: 'menu', households: 0 },
        { kind: 'nfce', households: 0 },
        { kind: 'finance', households: 0 },
        { kind: 'product', households: 0 },
      ],
      at_limit: [
        { kind: 'chat', households: 0 },
        { kind: 'photo', households: 0 },
        { kind: 'menu', households: 2 },
        { kind: 'nfce', households: 0 },
        { kind: 'finance', households: 0 },
        { kind: 'product', households: 1 },
      ],
    },
    features: APP_FEATURES.map((feature) => {
      if (feature.key === 'lista') return { key: 'lista', households: 3, households_30d: 2, events_30d: 7 };
      if (feature.key === 'notas') return { key: 'notas', households: 2, households_30d: 2, events_30d: 1 };
      if (feature.key === 'remedios') return { key: 'remedios', households: 1, households_30d: 0, events_30d: 0 };
      return { key: feature.key, households: 0, households_30d: 0, events_30d: 0 };
    }),
    receipt_sources: [
      { source: 'qrcode', receipts_30d: 0 },
      { source: 'ai', receipts_30d: 5 },
      { source: 'manual', receipts_30d: 0 },
    ],
    platforms: [
      { platform: 'ios', users: 2 },
      { platform: 'computador', users: 2 },
      { platform: 'android', users: 1 },
    ],
    clients: [{ client: 'navegador', users: 3 }],
    push: { subscriptions: 6, users: 3 },
    terms: [
      { version: '2026-10-22', users: 3 },
      { version: '2026-10-18', users: 1 },
    ],
    beta: [{ feature: 'finance', users: 1 }],
    shared_prices: { rows: 15 },
  };
}

/** Um banco recém-criado: tudo zero, listas vazias. */
function emptyDashboard(): Raw {
  return {
    generated_at: '2026-10-23T14:05:00Z',
    today: TODAY,
    accounts: { total: 0, new_7d: 0, new_30d: 0, confirmed: 0, in_household: 0 },
    active: { d1: 0, d7: 0, d30: 0 },
    retention: { eligible: 0, returned: 0 },
    households: { total: 0, shared: 0, members: 0, people_without_app: 0, pets: 0, new_30d: 0 },
    signups: Array.from({ length: 30 }, (_, index) => ({ day: addDays(TODAY, index - 29), count: 0 })),
    daily: [],
    ai: {
      month: '2026-10',
      limits: { chat: 300, photo: 100, menu: 20, nfce: 200, finance: 100, product: 50 },
      months: [],
      near_limit: [
        { kind: 'chat', households: 0 },
        { kind: 'photo', households: 0 },
        { kind: 'menu', households: 0 },
        { kind: 'nfce', households: 0 },
        { kind: 'finance', households: 0 },
        { kind: 'product', households: 0 },
      ],
      at_limit: [
        { kind: 'chat', households: 0 },
        { kind: 'photo', households: 0 },
        { kind: 'menu', households: 0 },
        { kind: 'nfce', households: 0 },
        { kind: 'finance', households: 0 },
        { kind: 'product', households: 0 },
      ],
    },
    features: APP_FEATURES.map((feature) => ({ key: feature.key, households: 0, households_30d: 0, events_30d: 0 })),
    receipt_sources: [
      { source: 'qrcode', receipts_30d: 0 },
      { source: 'ai', receipts_30d: 0 },
      { source: 'manual', receipts_30d: 0 },
    ],
    platforms: [],
    clients: [],
    push: { subscriptions: 0, users: 0 },
    terms: [],
    beta: [],
    shared_prices: { rows: 0 },
  };
}

/**
 * A resposta de app_dashboard desde 20261210002436_app_dashboard_small_counts num banco pequeno: os totais da base
 * exatos, e null no lugar de todo número que vem de menos de 5 casas ou pessoas (zero continua zero).
 */
function withheldDashboard(): Raw {
  const ai = (chat: number | null) => ({ chat, photo: null, menu: 0, nfce: 0, finance: 0, product: null });
  return {
    generated_at: '2026-10-23T14:05:00Z',
    today: TODAY,
    // As 10 confirmadas dariam as 2 sem confirmar: escondidas.
    accounts: { total: 12, new_7d: 2, new_30d: 4, confirmed: null, in_household: null },
    active: { d1: 3, d7: 6, d30: 9 },
    retention: { eligible: 10, returned: null },
    // As pessoas nas casas dariam de volta as sem casa e as casas com 2 ou mais pessoas: escondidas também.
    households: { total: 6, shared: null, members: null, people_without_app: null, pets: 0, new_30d: 2 },
    signups: Array.from({ length: 30 }, (_, index) => ({ day: addDays(TODAY, index - 29), count: index === 29 ? 2 : 0 })),
    daily: [
      { day: '2026-10-20', accounts: 11, active_users: 4, households: 6, ai: {}, backfilled: true },
      { day: '2026-10-21', accounts: 11, active_users: 5, households: 6, ai: ai(0), backfilled: false },
      { day: '2026-10-22', accounts: 12, active_users: 6, households: 6, ai: ai(null), backfilled: false },
      { day: '2026-10-23', accounts: 12, active_users: 4, households: 6, ai: ai(null), backfilled: false },
    ],
    ai: {
      month: '2026-10',
      limits: { chat: 300, photo: 100, menu: 20, nfce: 200, finance: 100, product: 50 },
      months: [
        { month: '2026-09', kind: 'chat', uses: 120, households: 5 },
        { month: '2026-10', kind: 'chat', uses: null, households: null },
        { month: '2026-10', kind: 'photo', uses: null, households: null },
        { month: '2026-10', kind: 'product', uses: null, households: null },
      ],
      near_limit: APP_AI_KINDS.map((kind) => ({ kind, households: kind === 'chat' ? null : 0 })),
      at_limit: APP_AI_KINDS.map((kind) => ({ kind, households: kind === 'product' ? null : 0 })),
    },
    features: APP_FEATURES.map((feature) => {
      if (feature.key === 'lista') return { key: 'lista', households: 6, households_30d: 5, events_30d: 40 };
      if (feature.key === 'notas') return { key: 'notas', households: null, households_30d: null, events_30d: null };
      if (feature.key === 'tarefas') return { key: 'tarefas', households: 5, households_30d: null, events_30d: null };
      if (feature.key === 'exames') return { key: 'exames', households: null, households_30d: 0, events_30d: 0 };
      return { key: feature.key, households: 0, households_30d: 0, events_30d: 0 };
    }),
    // Uma origem com notas escondida esconde todas as com notas.
    receipt_sources: [
      { source: 'qrcode', receipts_30d: null },
      { source: 'ai', receipts_30d: null },
      { source: 'manual', receipts_30d: 0 },
    ],
    // As escondidas depois, na ordem do nome, como o servidor manda.
    platforms: [
      { platform: 'android', users: 6 },
      { platform: 'computador', users: null },
      { platform: 'ios', users: null },
    ],
    clients: [
      { client: 'navegador', users: 5 },
      { client: 'app', users: null },
    ],
    push: { subscriptions: null, users: null },
    terms: [
      { version: '2026-10-22', users: 8 },
      { version: '2026-10-18', users: null },
    ],
    beta: [{ feature: 'finance', users: null }],
    shared_prices: { rows: null },
  };
}

const view = (raw: Raw = rawDashboard(), now: Date = NOW) => dashboardView(parseAppDashboard(raw), { termsVersion: TERMS, now });

/** Uma cópia com um caminho trocado ("ai.limits.chat"); `undefined` apaga a chave. */
function withValue(raw: Raw, path: string, value: unknown): Raw {
  const copy = JSON.parse(JSON.stringify(raw)) as Raw;
  const keys = path.split('.');
  let target = copy as Record<string, unknown>;
  for (const key of keys.slice(0, -1)) target = target[key] as Record<string, unknown>;
  const last = keys[keys.length - 1];
  if (value === undefined) delete target[last];
  else target[last] = value;
  return copy;
}

/** Todos os textos de uma visão, para as conferências que valem para qualquer frase. */
function allTexts(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(allTexts);
  if (value && typeof value === 'object') return Object.values(value).flatMap(allTexts);
  return [];
}

describe('parseAppDashboard', () => {
  it('lê a resposta do contrato em camelCase', () => {
    const d = parseAppDashboard(rawDashboard());
    expect(d.generatedAt).toBe('2026-10-23T14:05:00Z');
    expect(d.today).toBe(TODAY);
    expect(d.accounts).toEqual({ total: 5, new7d: 1, new30d: 3, confirmed: 5, inHousehold: 4 });
    expect(d.active).toEqual({ d1: 2, d7: 3, d30: 5 });
    expect(d.retention).toEqual({ eligible: 4, returned: 3 });
    expect(d.households).toEqual({ total: 4, shared: 1, members: 5, peopleWithoutApp: 2, pets: 1, new30d: 2 });
    expect(d.signups).toHaveLength(30);
    expect(d.daily[2]).toEqual({ day: '2026-10-22', accounts: 5, activeUsers: 3, households: 4, ai: { chat: 4, photo: 8 }, backfilled: false });
    expect(d.ai.month).toBe('2026-10');
    expect(d.ai.limits).toEqual({ chat: 300, photo: 100, menu: 20, nfce: 200, finance: 100, product: 50 });
    expect(d.ai.months[0]).toEqual({ month: '2026-09', kind: 'chat', uses: 10, households: 2 });
    expect(d.ai.months.find((row) => row.kind === 'product')).toEqual({ month: '2026-10', kind: 'product', uses: 50, households: 1 });
    expect(d.ai.nearLimit.map((row) => row.kind)).toEqual([...APP_AI_KINDS]);
    expect(d.ai.atLimit.map((row) => row.kind)).toEqual([...APP_AI_KINDS]);
    expect(d.ai.nearLimit.find((row) => row.kind === 'photo')).toEqual({ kind: 'photo', households: 1 });
    expect(d.ai.atLimit.find((row) => row.kind === 'menu')).toEqual({ kind: 'menu', households: 2 });
    expect(d.ai.atLimit.find((row) => row.kind === 'product')).toEqual({ kind: 'product', households: 1 });
    expect(d.features).toHaveLength(APP_FEATURES.length);
    expect(d.features[0]).toEqual({ key: 'lista', households: 3, households30d: 2, events30d: 7 });
    expect(d.receiptSources).toEqual([
      { source: 'qrcode', receipts30d: 0 },
      { source: 'ai', receipts30d: 5 },
      { source: 'manual', receipts30d: 0 },
    ]);
    expect(d.platforms[0]).toEqual({ platform: 'ios', users: 2 });
    expect(d.clients).toEqual([{ client: 'navegador', users: 3 }]);
    expect(d.push).toEqual({ subscriptions: 6, users: 3 });
    expect(d.terms[0]).toEqual({ version: '2026-10-22', users: 3 });
    expect(d.beta).toEqual([{ feature: 'finance', users: 1 }]);
    expect(d.sharedPrices).toEqual({ rows: 15 });
  });

  it('lê o banco recém-criado (tudo zero, listas vazias)', () => {
    const d = parseAppDashboard(emptyDashboard());
    expect(d.daily).toEqual([]);
    expect(d.platforms).toEqual([]);
    expect(d.ai.months).toEqual([]);
  });

  it('o uso da IA guardado como {} vira null; um objeto só com tipos novos sabe que o Nuke deu zero', () => {
    const raw = withValue(rawDashboard(), 'daily', [
      { day: '2026-10-22', accounts: 5, active_users: 3, households: 4, ai: {}, backfilled: false },
      { day: '2026-10-23', accounts: 5, active_users: 2, households: 4, ai: { video: 3 }, backfilled: false },
    ]);
    const d = parseAppDashboard(raw);
    expect(d.daily.map((row) => row.ai)).toEqual([null, {}]);
  });

  it('deixa de fora, sempre do mesmo jeito, o que esta versão do app não conhece', () => {
    let raw = rawDashboard();
    raw = withValue(raw, 'features', [...(raw.features as Raw[]), { key: 'jardim', households: 1, households_30d: 1, events_30d: 3 }]);
    raw = withValue(raw, 'platforms', [{ platform: 'tv', users: 1 }, { platform: 'ios', users: 2 }]);
    raw = withValue(raw, 'clients', [{ client: 'robo', users: 1 }, { client: 'app', users: 1 }]);
    raw = withValue(raw, 'receipt_sources', [{ source: 'email', receipts_30d: 1 }, { source: 'ai', receipts_30d: 2 }]);
    raw = withValue(raw, 'ai.months', [{ month: '2026-10', kind: 'video', uses: 1, households: 1 }]);
    raw = withValue(raw, 'ai.near_limit', [{ kind: 'video', households: 1 }]);
    raw = withValue(raw, 'ai.limits', { chat: 300, video: 5 });
    const d = parseAppDashboard(raw);
    expect(d.features.map((row) => row.key)).not.toContain('jardim');
    expect(d.platforms).toEqual([{ platform: 'ios', users: 2 }]);
    expect(d.clients).toEqual([{ client: 'app', users: 1 }]);
    expect(d.receiptSources).toEqual([{ source: 'ai', receipts30d: 2 }]);
    expect(d.ai.months).toEqual([]);
    expect(d.ai.nearLimit).toEqual([]);
    expect(d.ai.limits).toEqual({ chat: 300 });
  });

  it('as linhas desconhecidas também precisam de números válidos', () => {
    const raw = rawDashboard();
    expect(() =>
      parseAppDashboard(withValue(raw, 'features', [{ key: 'jardim', households: -1, households_30d: 0, events_30d: 0 }])),
    ).toThrow(APP_DASHBOARD_INVALID);
    expect(() => parseAppDashboard(withValue(raw, 'ai.limits', { chat: 300, video: 'muito' }))).toThrow(APP_DASHBOARD_INVALID);
  });

  it('lê null nos números que o servidor esconde (menos de 5 casas ou pessoas), e o zero continua zero', () => {
    const d = parseAppDashboard(withheldDashboard());
    expect(d.accounts).toEqual({ total: 12, new7d: 2, new30d: 4, confirmed: null, inHousehold: null });
    expect(d.retention).toEqual({ eligible: 10, returned: null });
    expect(d.households).toEqual({ total: 6, shared: null, members: null, peopleWithoutApp: null, pets: 0, new30d: 2 });
    expect(d.daily[2].ai).toEqual({ chat: null, photo: null, menu: 0, nfce: 0, finance: 0, product: null });
    // O dia reconstruído continua sem o uso.
    expect(d.daily[0].ai).toBeNull();
    expect(d.ai.months.find((row) => row.month === '2026-10' && row.kind === 'chat')).toEqual({
      month: '2026-10',
      kind: 'chat',
      uses: null,
      households: null,
    });
    expect(d.ai.nearLimit.find((row) => row.kind === 'chat')).toEqual({ kind: 'chat', households: null });
    expect(d.ai.nearLimit.find((row) => row.kind === 'photo')).toEqual({ kind: 'photo', households: 0 });
    expect(d.features.find((row) => row.key === 'notas')).toEqual({ key: 'notas', households: null, households30d: null, events30d: null });
    expect(d.receiptSources).toEqual([
      { source: 'qrcode', receipts30d: null },
      { source: 'ai', receipts30d: null },
      { source: 'manual', receipts30d: 0 },
    ]);
    expect(d.platforms[1]).toEqual({ platform: 'computador', users: null });
    expect(d.clients[1]).toEqual({ client: 'app', users: null });
    expect(d.push).toEqual({ subscriptions: null, users: null });
    expect(d.terms[1]).toEqual({ version: '2026-10-18', users: null });
    expect(d.beta).toEqual([{ feature: 'finance', users: null }]);
    expect(d.sharedPrices).toEqual({ rows: null });
  });

  it('-0 vira 0 (nunca "-0" na tela)', () => {
    const d = parseAppDashboard(withValue(rawDashboard(), 'accounts.new_7d', -0));
    expect(Object.is(d.accounts.new7d, 0)).toBe(true);
  });

  const broken: [string, (raw: Raw) => unknown][] = [
    ['não é objeto', () => null],
    ['é uma lista', () => []],
    ['sem o objeto de contas', (raw) => withValue(raw, 'accounts', undefined)],
    ['sem a lista de cadastros', (raw) => withValue(raw, 'signups', undefined)],
    ['lista que não é lista', (raw) => withValue(raw, 'daily', {})],
    ['sem a lista de funções', (raw) => withValue(raw, 'features', null)],
    ['sem a lista de aparelhos', (raw) => withValue(raw, 'platforms', undefined)],
    ['sem near_limit', (raw) => withValue(raw, 'ai.near_limit', undefined)],
    ['sem os limites', (raw) => withValue(raw, 'ai.limits', undefined)],
    ['contagem negativa', (raw) => withValue(raw, 'accounts.total', -1)],
    ['contagem quebrada', (raw) => withValue(raw, 'active.d7', 2.5)],
    ['contagem em texto', (raw) => withValue(raw, 'households.total', '4')],
    ['contagem que falta', (raw) => withValue(raw, 'push.users', undefined)],
    ['contagem infinita', (raw) => ({ ...raw, shared_prices: { rows: Infinity } })],
    ['contagem NaN', (raw) => ({ ...raw, shared_prices: { rows: NaN } })],
    ['contagem enorme', (raw) => withValue(raw, 'accounts.total', 2 ** 60)],
    ['dia que não existe', (raw) => withValue(raw, 'today', '2026-02-30')],
    ['dia em outro formato', (raw) => withValue(raw, 'today', '23/10/2026')],
    ['mês inválido', (raw) => withValue(raw, 'ai.month', '2026-13')],
    ['hora inválida', (raw) => withValue(raw, 'generated_at', 'ontem')],
    ['sem a hora', (raw) => withValue(raw, 'generated_at', undefined)],
    ['backfilled que não é booleano', (raw) => withValue(raw, 'daily.0.backfilled', 'true')],
    ['uso da IA do dia que não é objeto', (raw) => withValue(raw, 'daily.0.ai', [])],
    ['linha que não é objeto', (raw) => withValue(raw, 'signups', [1, 2])],
    ['dia repetido', (raw) => withValue(raw, 'daily', [(raw.daily as Raw[])[2], (raw.daily as Raw[])[2]])],
    ['cadastro repetido', (raw) => withValue(raw, 'signups', [(raw.signups as Raw[])[0], (raw.signups as Raw[])[0]])],
    [
      'mês e tipo repetidos',
      (raw) =>
        withValue(raw, 'ai.months', [
          { month: '2026-10', kind: 'chat', uses: 1, households: 1 },
          { month: '2026-10', kind: 'chat', uses: 2, households: 1 },
        ]),
    ],
    ['função repetida', (raw) => withValue(raw, 'features', [(raw.features as Raw[])[0], (raw.features as Raw[])[0]])],
    ['versão dos termos vazia', (raw) => withValue(raw, 'terms', [{ version: ' ', users: 1 }])],
    ['chave da função que não é texto', (raw) => withValue(raw, 'features', [{ key: 3, households: 0, households_30d: 0, events_30d: 0 }])],
    // Só os números que o servidor esconde podem vir null: os totais da base, nunca.
    ['total de contas null', (raw) => withValue(raw, 'accounts.total', null)],
    ['contas novas null', (raw) => withValue(raw, 'accounts.new_7d', null)],
    ['pessoas ativas null', (raw) => withValue(raw, 'active.d7', null)],
    ['contas que voltariam null', (raw) => withValue(raw, 'retention.eligible', null)],
    ['total de casas null', (raw) => withValue(raw, 'households.total', null)],
    ['casas novas null', (raw) => withValue(raw, 'households.new_30d', null)],
    ['conta nova do dia null', (raw) => withValue(raw, 'signups.0.count', null)],
    ['ativas do dia guardado null', (raw) => withValue(raw, 'daily.0.active_users', null)],
    ['limite da IA null', (raw) => withValue(raw, 'ai.limits.chat', null)],
  ];
  it.each(broken)('recusa a resposta quebrada: %s', (_, make) => {
    expect(() => parseAppDashboard(make(rawDashboard()))).toThrow(APP_DASHBOARD_INVALID);
  });
});

describe('nukeMessagesByDay', () => {
  const row = (day: string, ai: AppDashboardDay['ai'], backfilled = false): AppDashboardDay => ({
    day,
    accounts: 1,
    activeUsers: 1,
    households: 1,
    ai,
    backfilled,
  });

  it('é o acumulado do dia menos o do dia anterior', () => {
    const days = nukeMessagesByDay([row('2026-10-21', { chat: 2 }), row('2026-10-22', { chat: 5 }), row('2026-10-23', { chat: 9 })]);
    expect([...days]).toEqual([
      ['2026-10-22', 3],
      ['2026-10-23', 4],
    ]);
  });

  it('no dia 1º, é o acumulado do próprio dia (o mês começou do zero)', () => {
    const days = nukeMessagesByDay([row('2026-09-30', { chat: 40 }), row('2026-10-01', { chat: 3 }), row('2026-10-02', { chat: 5 })]);
    expect(days.get('2026-10-01')).toBe(3);
    expect(days.get('2026-10-02')).toBe(2);
    // O 30/09 não tem o dia anterior.
    expect(days.has('2026-09-30')).toBe(false);
  });

  it('sem o tipo chat, mas com o uso da IA conhecido, o Nuke deu zero', () => {
    const days = nukeMessagesByDay([row('2026-10-21', { photo: 3 }), row('2026-10-22', { chat: 2, photo: 3 })]);
    expect(days.get('2026-10-22')).toBe(2);
  });

  it('não sabe o dia quando o anterior falta ou foi reconstruído', () => {
    const days = nukeMessagesByDay([
      row('2026-10-10', { chat: 1 }),
      // 11 falta
      row('2026-10-12', { chat: 4 }),
      row('2026-10-13', { chat: 6 }, true),
      row('2026-10-14', { chat: 7 }),
      row('2026-10-15', { chat: 9 }),
    ]);
    expect([...days]).toEqual([['2026-10-15', 2]]);
  });

  it('num dia contado de verdade, o uso guardado como {} é zero: ninguém tinha usado a IA no mês', () => {
    // 1º/11 sem uso nenhum; 2/11 com 3 mensagens: os dois dias têm valor.
    const days = nukeMessagesByDay([row('2026-11-01', null), row('2026-11-02', { chat: 3 }), row('2026-11-03', { chat: 3 })]);
    expect([...days]).toEqual([
      ['2026-11-01', 0],
      ['2026-11-02', 3],
      ['2026-11-03', 0],
    ]);
    // No meio do mês também: o painel instalado num mês em que ninguém usou a IA ainda.
    const mid = nukeMessagesByDay([row('2026-10-14', null), row('2026-10-15', null), row('2026-10-16', { photo: 1, chat: 2 })]);
    expect([...mid]).toEqual([
      ['2026-10-15', 0],
      ['2026-10-16', 2],
    ]);
  });

  it('no gráfico, a linha do dia antes da janela dá o valor do primeiro dia e não vira barra', () => {
    // app_dashboard manda 31 dias: o 30º antes de hoje só serve de dia anterior do primeiro dia do gráfico.
    const daily = Array.from({ length: 31 }, (_, index) => ({
      day: addDays(TODAY, index - 30),
      accounts: 5,
      active_users: 1,
      households: 4,
      ai: { chat: index },
      backfilled: false,
    }));
    const perDay = view(withValue(rawDashboard(), 'daily', daily)).nuke.perDay;
    expect(perDay?.bars).toHaveLength(30);
    expect(perDay?.bars[0]).toMatchObject({ key: addDays(TODAY, -29), value: 1 });
    expect(perDay?.bars.every((bar) => bar.value != null)).toBe(true);
    expect(perDay?.note).toBeNull();
  });

  it('o dia reconstruído nunca tem valor, nem no dia 1º, nem serve de dia anterior', () => {
    const days = nukeMessagesByDay([
      row('2026-10-01', { chat: 5 }, true),
      row('2026-10-02', { chat: 6 }),
      row('2026-11-01', null, true),
      row('2026-11-02', null),
    ]);
    expect(days.size).toBe(0);
  });

  it('um acumulado escondido (o Nuke de menos de 5 casas no mês) dá um dia com valor, mas sem número', () => {
    const days = nukeMessagesByDay([
      row('2026-10-01', { chat: null }),
      row('2026-10-02', { chat: null }),
      row('2026-10-03', { chat: null }, true),
      row('2026-10-04', { chat: null }),
      row('2026-11-01', { photo: 1 }),
      row('2026-11-02', { chat: null }),
    ]);
    expect([...days]).toEqual([
      ['2026-10-01', null],
      ['2026-10-02', null],
      // 4/10 tem a véspera reconstruída: não há como saber.
      ['2026-11-01', 0],
      // O zero da véspera sai, mas o acumulado do dia está escondido.
      ['2026-11-02', null],
    ]);
  });

  it('uma queda (uso devolvido) conta zero', () => {
    const days = nukeMessagesByDay([row('2026-10-21', { chat: 5 }), row('2026-10-22', { chat: 3 })]);
    expect(days.get('2026-10-22')).toBe(0);
  });
});

describe('wholePercent', () => {
  it('arredonda sem dizer "todos" ou "nenhum" quando não é', () => {
    expect(wholePercent(3, 4)).toBe('75%');
    expect(wholePercent(1, 3)).toBe('33%');
    expect(wholePercent(199, 200)).toBe('99%');
    expect(wholePercent(1, 1000)).toBe('1%');
    expect(wholePercent(0, 5)).toBe('0%');
    expect(wholePercent(5, 5)).toBe('100%');
    expect(wholePercent(0, 0)).toBe('0%');
  });
});

describe('dashboardView', () => {
  it('monta o topo: contas, ativas, casas e Nuke no mês', () => {
    const v = view();
    expect(v.title).toBe('Painel do app');
    expect(v.stats.title).toBe('Agora');
    expect(v.stats.items.map(({ key, label, value, unit, detail }) => ({ key, label, value, unit, detail }))).toEqual([
      { key: 'contas', label: 'Contas', value: '5', unit: null, detail: '+1 em 7 dias' },
      { key: 'ativas', label: 'Ativas em 7 dias', value: '3', unit: null, detail: '2 em 24 h · 5 em 30 dias' },
      { key: 'casas', label: 'Casas', value: '4', unit: null, detail: '1 com 2 ou mais pessoas' },
      { key: 'nuke', label: 'Nuke no mês', value: '7', unit: 'mensagens', detail: '1 casa · mês passado 10' },
    ]);
    expect(v.stats.items[1].accessibilityLabel).toBe('Pessoas ativas em 7 dias: 3. Em 24 horas: 2. Em 30 dias: 5.');
    expect(v.stats.items[3].accessibilityLabel).toBe('Nuke no mês: 7 mensagens, de 1 casa. Mês passado: 10.');
  });

  it('escreve os números à brasileira e acerta o singular', () => {
    let raw = withValue(rawDashboard(), 'accounts.total', 1234);
    raw = withValue(raw, 'accounts.new_7d', 1500);
    raw = withValue(raw, 'ai.months', [{ month: '2026-10', kind: 'chat', uses: 1, households: 1 }]);
    raw = withValue(raw, 'households.shared', 0);
    const v = view(raw);
    expect(v.stats.items[0].value).toBe('1.234');
    expect(v.stats.items[0].detail).toBe('+1.500 em 7 dias');
    expect(v.stats.items[2].detail).toBe('Nenhuma com 2 ou mais pessoas');
    expect(v.stats.items[3].unit).toBe('mensagem');
    expect(v.stats.items[3].detail).toBe('1 casa · mês passado 0');
    expect(v.nuke.facts[0].value).toBe('1 mensagem');
  });

  describe('uso por dia', () => {
    it('tem os 30 dias até hoje: sem linha é sem registro, o reconstruído é estimativa e hoje está pela metade', () => {
      const chart = view().activity.chart;
      expect(chart.bars).toHaveLength(DASHBOARD_DAYS);
      expect(chart.bars[0].key).toBe('2026-09-24');
      expect(chart.bars[29].key).toBe(TODAY);
      expect(chart.bars.slice(-5).map(({ key, value, partial, estimate }) => ({ key, value, partial, estimate }))).toEqual([
        { key: '2026-10-19', value: null, partial: false, estimate: false },
        { key: '2026-10-20', value: 1, partial: false, estimate: true },
        { key: '2026-10-21', value: 2, partial: false, estimate: true },
        { key: '2026-10-22', value: 3, partial: false, estimate: false },
        { key: '2026-10-23', value: 2, partial: true, estimate: false },
      ]);
      expect(chart.bars.every((bar) => bar.label === null && bar.short === null)).toBe(true);
      expect(chart.max).toBe(3);
      expect(chart.startLabel).toBe('24/09');
      expect(chart.endLabel).toBe('hoje, até agora');
      expect(chart.note).toBe('Antes de 22/10, é um piso: conta só quem deixou naquele dia um registro que ainda está guardado.');
      expect(chart.empty).toBeNull();
      expect(chart.accessibilityLabel).toBe(
        'Pessoas ativas por dia, de 24/09 a hoje. Hoje, até agora: 2 pessoas. Maior dia: 3 pessoas, em 22/10. ' +
          '26 dias sem registro. Antes de 22/10, é um piso: conta só quem deixou naquele dia um registro que ainda está guardado.',
      );
    });

    it('linhas de fora dos 30 dias não entram', () => {
      const raw = withValue(rawDashboard(), 'daily', [
        { day: '2026-09-23', accounts: 1, active_users: 9, households: 1, ai: {}, backfilled: true },
        { day: TODAY, accounts: 1, active_users: 1, households: 1, ai: {}, backfilled: false },
      ]);
      const chart = view(raw).activity.chart;
      expect(chart.max).toBe(1);
      // O dia reconstruído ficou fora da janela: não há nota.
      expect(chart.note).toBeNull();
      expect(chart.accessibilityLabel).toContain('Maior dia: 1 pessoa, hoje.');
    });

    it('sem nenhum registro, uma frase no lugar do gráfico', () => {
      const chart = view(emptyDashboard()).activity.chart;
      expect(chart.empty).toBe('O primeiro registro por dia aparece depois que a contagem diária rodar.');
      expect(chart.bars.every((bar) => bar.value === null)).toBe(true);
      expect(chart.max).toBe(0);
      expect(chart.accessibilityLabel).toBe('Pessoas ativas por dia, de 24/09 a hoje. Hoje: sem registro. 30 dias sem registro.');
    });

    it('só dias reconstruídos: a nota fala do tom mais claro', () => {
      const raw = withValue(rawDashboard(), 'daily', [{ day: '2026-10-22', accounts: 1, active_users: 1, households: 1, ai: {}, backfilled: true }]);
      expect(view(raw).activity.chart.note).toBe(
        'Os dias em tom mais claro são um piso: contam só quem deixou naquele dia um registro que ainda está guardado.',
      );
    });
  });

  describe('novas contas', () => {
    it('tem os 30 dias, com zero no dia sem conta nova, e soma o período', () => {
      const v = view();
      expect(v.signups.title).toBe('Novas contas');
      expect(v.signups.chart.bars).toHaveLength(30);
      expect(v.signups.chart.bars[10]).toMatchObject({ key: '2026-10-04', value: 2 });
      expect(v.signups.chart.bars[29]).toMatchObject({ key: TODAY, value: 1, partial: true });
      expect(v.signups.chart.max).toBe(2);
      expect(v.signups.summary).toBe('3 contas novas nos últimos 30 dias.');
    });

    it('um dia que a rpc não mandou conta zero, e o singular sai certo', () => {
      const raw = withValue(rawDashboard(), 'signups', [{ day: TODAY, count: 1 }]);
      const v = view(raw);
      expect(v.signups.chart.bars[0].value).toBe(0);
      expect(v.signups.summary).toBe('1 conta nova nos últimos 30 dias.');
      expect(v.signups.chart.accessibilityLabel).toContain('Hoje, até agora: 1 conta.');
    });

    it('sem nenhuma conta nova', () => {
      const v = view(emptyDashboard());
      expect(v.signups.summary).toBe('Nenhuma conta nova nos últimos 30 dias.');
      expect(v.signups.chart.accessibilityLabel).toContain('Nenhuma conta nova no período.');
    });
  });

  describe('Nuke', () => {
    it('mostra o mês, o mês passado e os 6 meses', () => {
      const nuke = view().nuke;
      expect(nuke.facts.map(({ label, value, detail }) => [label, value, detail])).toEqual([
        ['Outubro, até agora', '7 mensagens', 'De 1 casa'],
        ['Setembro', '10 mensagens', 'De 2 casas'],
      ]);
      expect(nuke.months.bars.map(({ key, value, label, short, partial }) => [key, value, label, short, partial])).toEqual([
        ['2026-05', 0, 'mai', '0', false],
        ['2026-06', 0, 'jun', '0', false],
        ['2026-07', 0, 'jul', '0', false],
        ['2026-08', 0, 'ago', '0', false],
        ['2026-09', 10, 'set', '10', false],
        ['2026-10', 7, 'out', '7', true],
      ]);
      expect(nuke.months.max).toBe(10);
      expect(nuke.months.empty).toBeNull();
      expect(nuke.months.accessibilityLabel).toBe(
        'Mensagens com o Nuke por mês. Maio: 0 mensagens; junho: 0 mensagens; julho: 0 mensagens; agosto: 0 mensagens; ' +
          'setembro: 10 mensagens; outubro até agora: 7 mensagens.',
      );
    });

    it('na virada do ano, o leitor de tela diz o ano', () => {
      let raw = withValue(rawDashboard(), 'ai.month', '2027-02');
      raw = withValue(raw, 'ai.months', [{ month: '2026-12', kind: 'chat', uses: 1, households: 1 }]);
      const nuke = view(raw).nuke;
      expect(nuke.months.bars.map((bar) => bar.key)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']);
      expect(nuke.months.accessibilityLabel).toContain('dezembro de 2026: 1 mensagem;');
      expect(nuke.months.accessibilityLabel).toContain('fevereiro de 2027 até agora: 0 mensagens.');
    });

    it('o gráfico por dia só aparece com 2 dias ou mais que dá para saber', () => {
      // Só 23/10 tem o dia anterior contado de verdade (o 22, com { chat: 4 }).
      expect(view().nuke.perDay).toBeNull();

      const raw = withValue(rawDashboard(), 'daily', [
        { day: '2026-10-20', accounts: 4, active_users: 1, households: 3, ai: {}, backfilled: true },
        { day: '2026-10-21', accounts: 4, active_users: 2, households: 3, ai: { chat: 1 }, backfilled: false },
        { day: '2026-10-22', accounts: 5, active_users: 3, households: 4, ai: { chat: 4 }, backfilled: false },
        { day: '2026-10-23', accounts: 5, active_users: 2, households: 4, ai: { chat: 7 }, backfilled: false },
      ]);
      const perDay = view(raw).nuke.perDay;
      expect(perDay).not.toBeNull();
      expect(perDay!.bars.slice(-3).map(({ value, partial }) => [value, partial])).toEqual([
        [null, false],
        [3, false],
        [3, true],
      ]);
      expect(perDay!.max).toBe(3);
      expect(perDay!.note).toBe('Um dia sem valor não tem a contagem dele ou a do dia anterior.');
      expect(perDay!.accessibilityLabel).toBe(
        'Mensagens com o Nuke por dia, de 24/09 a hoje. Hoje, até agora: 3 mensagens. Maior dia: 3 mensagens, hoje. ' +
          '28 dias sem como saber. Um dia sem valor não tem a contagem dele ou a do dia anterior.',
      );
    });

    it('sem uso nenhum: zero mensagens e uma frase no lugar das barras', () => {
      const nuke = view(emptyDashboard()).nuke;
      expect(nuke.facts.map(({ value, detail }) => [value, detail])).toEqual([
        ['0 mensagens', 'Nenhuma casa usou'],
        ['0 mensagens', 'Nenhuma casa usou'],
      ]);
      expect(nuke.months.empty).toBe('Nenhuma mensagem com o Nuke nos últimos 6 meses.');
      expect(nuke.perDay).toBeNull();
    });
  });

  describe('IA', () => {
    it('uma linha por uso neste mês, com as casas e o limite', () => {
      const ai = view().ai;
      expect(ai.intro).toBe('Em outubro, somando todas as casas. O limite é de cada casa e volta a zero no dia 1º.');
      expect(ai.rows.map(({ key, label, value, detail, ratio }) => [key, label, value, detail, ratio])).toEqual([
        ['chat', 'Mensagens com o Nuke', '7', '1 de 4 casas · limite de 300 por casa', 0.25],
        ['photo', 'Leituras de foto (notas e saúde)', '8', '2 de 4 casas · limite de 100 por casa', 0.5],
        ['menu', 'Cardápios montados pelo Nuke', '0', '0 de 4 casas · limite de 20 por casa', 0],
        ['nfce', 'Notas lidas pelo QR code', '0', '0 de 4 casas · limite de 200 por casa', 0],
        ['finance', 'Mensagens com o consultor financeiro', '0', '0 de 4 casas · limite de 100 por casa', 0],
        // A foto de produto (o "Escanear"): o uso vem por mês como os outros, e o limite dela vem do painel no
        // servidor desde 20261121013508_app_dashboard_product_kind.
        ['product', 'Fotos de produto (Escanear)', '50', '1 de 4 casas · limite de 50 por casa', 0.25],
      ]);
      expect(ai.rows[0].accessibilityLabel).toBe('Mensagens com o Nuke: 7 neste mês. 1 de 4 casas. Limite de 300 por casa.');
      expect(ai.rows[5].accessibilityLabel).toBe('Fotos de produto (Escanear): 50 neste mês. 1 de 4 casas. Limite de 50 por casa.');
      expect(ai.limitNote).toBe(
        'No limite: 2 casas em cardápios do Nuke e 1 casa em fotos de produto. Perto do limite: 1 casa em leituras de foto.',
      );
    });

    it('a foto de produto perto do limite também entra no aviso', () => {
      let raw = withValue(rawDashboard(), 'ai.at_limit', APP_AI_KINDS.map((kind) => ({ kind, households: 0 })));
      raw = withValue(raw, 'ai.near_limit', [
        ...APP_AI_KINDS.filter((kind) => kind !== 'product').map((kind) => ({ kind, households: 0 })),
        { kind: 'product', households: 2 },
      ]);
      expect(view(raw).ai.limitNote).toBe('Perto do limite: 2 casas em fotos de produto.');
    });

    it('sem casa perto do limite, sem aviso; sem o limite na resposta (um servidor de antes), a linha não fala dele', () => {
      let raw = withValue(rawDashboard(), 'ai.near_limit', []);
      raw = withValue(raw, 'ai.at_limit', [{ kind: 'chat', households: 0 }]);
      raw = withValue(raw, 'ai.limits', { photo: 100 });
      const ai = view(raw).ai;
      expect(ai.limitNote).toBeNull();
      expect(ai.rows[0].detail).toBe('1 de 4 casas');
      // Antes de 20261121013508_app_dashboard_product_kind, o painel no servidor não mandava o limite da foto de
      // produto: a linha mostra só o uso.
      raw = withValue(rawDashboard(), 'ai.limits', { chat: 300, photo: 100, menu: 20, nfce: 200, finance: 100 });
      expect(view(raw).ai.rows.find((row) => row.key === 'product')?.detail).toBe('1 de 4 casas');
    });

    it('junta os usos no mesmo aviso', () => {
      const raw = withValue(rawDashboard(), 'ai.near_limit', [
        { kind: 'chat', households: 1 },
        { kind: 'photo', households: 3 },
        { kind: 'finance', households: 1 },
      ]);
      expect(view(raw).ai.limitNote).toBe(
        'No limite: 2 casas em cardápios do Nuke e 1 casa em fotos de produto. Perto do limite: 1 casa em mensagens com o ' +
          'Nuke, 3 casas em leituras de foto e 1 casa em mensagens com o consultor financeiro.',
      );
    });
  });

  describe('o que as casas usam', () => {
    it('ordena por casas em 30 dias, depois casas que já usaram, depois o nome', () => {
      const features = view().features;
      expect(features.title).toBe('O que as casas usam');
      expect(features.active.map(({ key, value, detail, ratio }) => [key, value, detail, ratio])).toEqual([
        ['lista', '2 de 4 casas', '7 registros em 30 dias · 3 casas já usaram', 0.5],
        ['notas', '2 de 4 casas', '1 registro em 30 dias', 0.5],
      ]);
      expect(features.active[0].label).toBe('Lista de compras');
      expect(features.active[0].accessibilityLabel).toBe(
        'Lista de compras: 2 de 4 casas em 30 dias. 7 registros em 30 dias. 3 casas já usaram.',
      );
      // Remédios já foi usado e vem antes das que nunca foram; as outras, em ordem alfabética.
      expect(features.idle.map((row) => row.label)).toEqual([
        'Remédios',
        'Aparelhos',
        'Cardápio',
        'Compromissos',
        'Consultas',
        'Contas a pagar',
        'Despensa',
        'Dieta',
        'Documentos',
        'Exames',
        'Gás, água e ração',
        'Gastos',
        'Orçamento',
        'Prestadores',
        'Tarefas',
        'Treinos',
        'Vacinas',
      ]);
      expect(features.idle[0]).toMatchObject({ value: '0 de 4 casas', detail: '1 casa já usou, nenhuma em 30 dias', ratio: 0 });
      expect(features.idle[1].detail).toBe('Nenhuma casa usou ainda');
      expect(features.idleSummary).toBe(
        'Sem uso nos últimos 30 dias: Remédios, Aparelhos, Cardápio, Compromissos, Consultas, Contas a pagar, Despensa, ' +
          'Dieta, Documentos, Exames, Gás, água e ração, Gastos, Orçamento, Prestadores, Tarefas, Treinos e Vacinas.',
      );
      expect(features.showAll).toBe('Ver todas');
      expect(features.empty).toBeNull();
    });

    it('uma função que a rpc não mandou conta como sem uso', () => {
      const raw = withValue(rawDashboard(), 'features', [{ key: 'lista', households: 1, households_30d: 1, events_30d: 1 }]);
      const features = view(raw).features;
      expect(features.active.map((row) => row.key)).toEqual(['lista']);
      expect(features.idle).toHaveLength(APP_FEATURES.length - 1);
      expect(features.active[0].detail).toBe('1 registro em 30 dias');
    });

    it('todas usadas: sem resumo das paradas', () => {
      const raw = withValue(
        rawDashboard(),
        'features',
        APP_FEATURES.map((feature) => ({ key: feature.key, households: 1, households_30d: 1, events_30d: 2 })),
      );
      const features = view(raw).features;
      expect(features.idle).toEqual([]);
      expect(features.idleSummary).toBeNull();
    });

    it('as notas confirmadas em 30 dias, por origem', () => {
      const sources = (qrcode: number, ai: number, manual: number) =>
        view(
          withValue(rawDashboard(), 'receipt_sources', [
            { source: 'qrcode', receipts_30d: qrcode },
            { source: 'ai', receipts_30d: ai },
            { source: 'manual', receipts_30d: manual },
          ]),
        ).features.receipts;
      expect(sources(0, 5, 0)).toBe('5 notas confirmadas nos últimos 30 dias, todas por foto.');
      expect(sources(1, 0, 0)).toBe('1 nota confirmada nos últimos 30 dias, pelo QR code.');
      expect(sources(3, 5, 1)).toBe('9 notas confirmadas nos últimos 30 dias: 3 pelo QR code, 5 por foto e 1 à mão.');
      expect(sources(2, 0, 1)).toBe('3 notas confirmadas nos últimos 30 dias: 2 pelo QR code e 1 à mão.');
      expect(sources(0, 0, 0)).toBe('Nenhuma nota confirmada nos últimos 30 dias.');
    });

    it('sem casas, uma frase no lugar das linhas', () => {
      const features = view(emptyDashboard()).features;
      expect(features.empty).toBe('Ainda não há casas.');
      expect(features.active).toEqual([]);
      expect(features.idle[0]).toMatchObject({ value: 'Nenhuma casa', ratio: 0 });
    });
  });

  describe('entrada', () => {
    it('contas sem casa, quem voltou depois do primeiro dia e os termos atuais', () => {
      const funnel = view().funnel;
      expect(funnel.title).toBe('Entrada');
      expect(funnel.facts.map(({ key, label, value, detail }) => [key, label, value, detail])).toEqual([
        ['sem-casa', 'Contas sem casa', '1 de 5 contas (20%)', 'Criaram a conta e ainda não entraram em nenhuma casa.'],
        ['voltaram', 'Voltaram depois do primeiro dia', '3 de 4 contas (75%)', 'Entre as contas criadas há mais de 7 dias.'],
        ['termos', 'Aceitaram os termos atuais', '3 de 5 contas (60%)', 'Versão de 22/10/2026.'],
      ]);
      expect(funnel.facts[0].accessibilityLabel).toBe(
        'Contas sem casa: 1 de 5 contas (20%). Criaram a conta e ainda não entraram em nenhuma casa.',
      );
    });

    it('os termos contam só a versão pedida', () => {
      const v = dashboardView(parseAppDashboard(rawDashboard()), { termsVersion: '2026-10-18', now: NOW });
      expect(v.funnel.facts[2].value).toBe('1 de 5 contas (20%)');
      expect(v.funnel.facts[2].detail).toBe('Versão de 18/10/2026.');
      const unknown = dashboardView(parseAppDashboard(rawDashboard()), { termsVersion: '2027-01-01', now: NOW });
      expect(unknown.funnel.facts[2].value).toBe('0 de 5 contas (0%)');
    });

    it('banco novo: sem contas', () => {
      const funnel = view(emptyDashboard()).funnel;
      expect(funnel.facts.map(({ value, detail }) => [value, detail])).toEqual([
        ['Nenhuma conta', 'Criaram a conta e ainda não entraram em nenhuma casa.'],
        ['Nenhuma conta ainda', 'Aparece quando houver conta criada há mais de 7 dias.'],
        ['Nenhuma conta', 'Versão de 22/10/2026.'],
      ]);
    });

    it('uma conta só: singular', () => {
      let raw = withValue(rawDashboard(), 'accounts', { total: 1, new_7d: 1, new_30d: 1, confirmed: 1, in_household: 1 });
      raw = withValue(raw, 'retention', { eligible: 1, returned: 0 });
      const facts = view(raw).funnel.facts;
      expect(facts[0].value).toBe('0 de 1 conta (0%)');
      expect(facts[1].value).toBe('0 de 1 conta (0%)');
    });
  });

  describe('aparelhos', () => {
    it('uma linha por plataforma, mais gente primeiro, e a frase de navegador e app', () => {
      const raw = withValue(rawDashboard(), 'clients', [
        { client: 'app', users: 1 },
        { client: 'navegador', users: 3 },
      ]);
      const devices = view(raw).devices;
      expect(devices.rows.map(({ key, label, value, ratio }) => [key, label, value, ratio])).toEqual([
        ['computador', 'Computador', '2 pessoas', 0.4],
        ['ios', 'iPhone/iPad', '2 pessoas', 0.4],
        ['android', 'Android', '1 pessoa', 0.2],
      ]);
      expect(devices.clients).toBe('3 pessoas pelo navegador e 1 pessoa pelo app instalado.');
      expect(devices.note).toBe('Conta quem usou o app nos últimos 30 dias sem sair da conta. Quem usa mais de um aparelho conta em cada um.');
      expect(devices.empty).toBeNull();
    });

    it('a barra nunca passa do cheio, mesmo com mais pessoas num aparelho do que ativas em 30 dias', () => {
      const raw = withValue(rawDashboard(), 'platforms', [{ platform: 'outro', users: 8 }]);
      const devices = view(raw).devices;
      expect(devices.rows).toEqual([expect.objectContaining({ label: 'Outro', value: '8 pessoas', ratio: 1 })]);
    });

    it('sem sessão em 30 dias', () => {
      const devices = view(emptyDashboard()).devices;
      expect(devices.rows).toEqual([]);
      expect(devices.clients).toBeNull();
      expect(devices.empty).toBe('Nenhum aparelho conectado nos últimos 30 dias.');
    });
  });

  it('outros: avisos do navegador, consultor e preços compartilhados', () => {
    expect(view().extras.facts.map(({ label, value, detail }) => [label, value, detail])).toEqual([
      ['Avisos do navegador', '3 pessoas', '6 navegadores inscritos'],
      ['Consultor financeiro (beta)', '1 pessoa', 'Com o acesso liberado.'],
      ['Preços compartilhados', '15 registros', 'Somando todas as casas.'],
    ]);
    expect(view(emptyDashboard()).extras.facts.map((row) => row.value)).toEqual(['0 pessoas', '0 pessoas', '0 registros']);
  });

  describe('rodapé', () => {
    it('diz a hora da atualização no relógio do aparelho, e as notas', () => {
      // A hora e o dia são os do fuso do aparelho, qualquer que seja o da máquina que roda o teste.
      const generated = new Date('2026-10-23T14:05:00Z');
      const pad = (value: number) => String(value).padStart(2, '0');
      const time = `${pad(generated.getHours())}:${pad(generated.getMinutes())}`;
      const after = (hours: number) => new Date(generated.getTime() + hours * 3_600_000);
      expect(view(rawDashboard(), generated).footer).toEqual({
        updated: `Atualizado hoje às ${time}.`,
        notes: [APP_DASHBOARD_PRIVACY, APP_DASHBOARD_SMALL_NOTE, APP_DASHBOARD_ACTIVITY_NOTE],
      });
      expect(view(rawDashboard(), after(24)).footer.updated).toBe(`Atualizado ontem às ${time}.`);
      const day = toISODate(generated);
      expect(view(rawDashboard(), after(24 * 7)).footer.updated).toBe(`Atualizado em ${formatShortDate(day, 2026)} às ${time}.`);
      expect(view(rawDashboard(), after(24 * 80)).footer.updated).toBe(`Atualizado em ${formatShortDate(day, 2027)} às ${time}.`);
      expect(view(rawDashboard(), after(24 * 80)).footer.updated).toMatch(/^Atualizado em 2[34] out 2026 às \d\d:05\.$/);
    });
  });

  describe('números de menos de 5 casas ou pessoas', () => {
    const hidden = () => view(withheldDashboard());

    it('o topo: os totais exatos; as casas com 2 ou mais pessoas e o Nuke do mês, "menos de 5"', () => {
      const stats = hidden().stats.items;
      expect(stats.map(({ key, value, unit, detail }) => ({ key, value, unit, detail }))).toEqual([
        { key: 'contas', value: '12', unit: null, detail: '+2 em 7 dias' },
        { key: 'ativas', value: '6', unit: null, detail: '3 em 24 h · 9 em 30 dias' },
        { key: 'casas', value: '6', unit: null, detail: 'Menos de 5 com 2 ou mais pessoas' },
        { key: 'nuke', value: 'Menos de 5', unit: 'casas', detail: 'Mensagens sem número · mês passado 120' },
      ]);
      expect(stats[2].accessibilityLabel).toBe('Casas: 6. Menos de 5 com 2 ou mais pessoas.');
      expect(stats[3].accessibilityLabel).toBe(
        'Nuke no mês: menos de 5 casas usaram; as mensagens ficam sem número. Mês passado: 120.',
      );
      // O mês passado escondido, com o deste mês exato.
      let raw = withValue(withheldDashboard(), 'ai.months', [
        { month: '2026-09', kind: 'chat', uses: null, households: null },
        { month: '2026-10', kind: 'chat', uses: 80, households: 6 },
      ]);
      raw = withValue(raw, 'daily', []);
      const nuke = view(raw).stats.items[3];
      expect(nuke.detail).toBe('6 casas · mês passado: menos de 5 casas');
      expect(nuke.accessibilityLabel).toBe('Nuke no mês: 80 mensagens, de 6 casas. Mês passado: menos de 5 casas usaram.');
    });

    it('o Nuke: o mês escondido fica sem número, sem altura no gráfico e com o toco de "menos de 5"', () => {
      const nuke = hidden().nuke;
      expect(nuke.facts.map(({ label, value, detail }) => [label, value, detail])).toEqual([
        ['Outubro, até agora', 'Menos de 5 casas usaram', 'O número de mensagens fica escondido.'],
        ['Setembro', '120 mensagens', 'De 5 casas'],
      ]);
      expect(nuke.facts[0].accessibilityLabel).toBe(
        'Outubro, até agora: Menos de 5 casas usaram. O número de mensagens fica escondido.',
      );
      expect(nuke.months.bars.slice(-2).map(({ key, value, short, withheld }) => [key, value, short, withheld])).toEqual([
        ['2026-09', 120, '120', false],
        ['2026-10', null, 'menos de 5 casas', true],
      ]);
      expect(nuke.months.bars.slice(0, 4).every((bar) => bar.value === 0 && !bar.withheld)).toBe(true);
      expect(nuke.months.max).toBe(120);
      expect(nuke.months.empty).toBeNull();
      expect(nuke.months.note).toBe('Um mês sem número é um mês em que menos de 5 casas usaram o Nuke.');
      expect(nuke.months.accessibilityLabel).toBe(
        'Mensagens com o Nuke por mês. Maio: 0 mensagens; junho: 0 mensagens; julho: 0 mensagens; agosto: 0 mensagens; ' +
          'setembro: 120 mensagens; outubro até agora: menos de 5 casas usaram. ' +
          'Um mês sem número é um mês em que menos de 5 casas usaram o Nuke.',
      );
      // Só meses escondidos: não é "nenhuma mensagem".
      const only = view(withValue(withheldDashboard(), 'ai.months', [{ month: '2026-10', kind: 'chat', uses: null, households: null }]));
      expect(only.nuke.months.empty).toBeNull();
      expect(only.nuke.months.max).toBe(0);
    });

    it('o Nuke por dia: os dias escondidos são tocos sem número, e o leitor de tela diz quantos', () => {
      const perDay = hidden().nuke.perDay;
      expect(perDay).not.toBeNull();
      expect(perDay!.bars.slice(-3).map(({ key, value, withheld }) => [key, value, withheld])).toEqual([
        ['2026-10-21', null, false],
        ['2026-10-22', null, true],
        ['2026-10-23', null, true],
      ]);
      expect(perDay!.max).toBe(0);
      expect(perDay!.note).toBe(
        'Um dia sem valor não tem a contagem dele ou a do dia anterior. ' +
          'Um dia sem número é um dia em que menos de 5 casas tinham usado o Nuke no mês.',
      );
      expect(perDay!.accessibilityLabel).toBe(
        'Mensagens com o Nuke por dia, de 24/09 a hoje. Hoje: sem número. 28 dias sem como saber. 2 dias sem número. ' +
          'Um dia sem valor não tem a contagem dele ou a do dia anterior. ' +
          'Um dia sem número é um dia em que menos de 5 casas tinham usado o Nuke no mês.',
      );
      // Os outros gráficos por dia nunca têm dia escondido.
      expect(hidden().activity.chart.bars.some((bar) => bar.withheld)).toBe(false);
      expect(hidden().signups.chart.bars.some((bar) => bar.withheld)).toBe(false);
    });

    it('a IA: o uso escondido sai como "menos de 5 de N casas", sem barra; o aviso de limite também', () => {
      const ai = hidden().ai;
      expect(ai.rows.map(({ key, value, detail, ratio, withheld }) => [key, value, detail, ratio, withheld])).toEqual([
        ['chat', 'Menos de 5 de 6 casas', 'Uso sem número · limite de 300 por casa', 0, true],
        ['photo', 'Menos de 5 de 6 casas', 'Uso sem número · limite de 100 por casa', 0, true],
        ['menu', '0', '0 de 6 casas · limite de 20 por casa', 0, false],
        ['nfce', '0', '0 de 6 casas · limite de 200 por casa', 0, false],
        ['finance', '0', '0 de 6 casas · limite de 100 por casa', 0, false],
        ['product', 'Menos de 5 de 6 casas', 'Uso sem número · limite de 50 por casa', 0, true],
      ]);
      expect(ai.rows[0].accessibilityLabel).toBe(
        'Mensagens com o Nuke: menos de 5 de 6 casas neste mês. Uso sem número. Limite de 300 por casa.',
      );
      expect(ai.limitNote).toBe(
        'No limite: menos de 5 casas em fotos de produto. Perto do limite: menos de 5 casas em mensagens com o Nuke.',
      );
      // Com menos de 5 casas no total, o todo também é pequeno: só "menos de 5 casas".
      const few = view(withValue(withheldDashboard(), 'households.total', 3)).ai.rows[0];
      expect(few.value).toBe('Menos de 5 casas');
    });

    it('as funções: as escondidas vêm depois das que saíram, na ordem do nome, sem barra e sem registros', () => {
      const features = hidden().features;
      expect(features.active.map(({ key, value, detail, ratio, withheld }) => [key, value, detail, ratio, withheld])).toEqual([
        ['lista', '5 de 6 casas', '40 registros em 30 dias · 6 casas já usaram', 5 / 6, false],
        ['tarefas', 'Menos de 5 de 6 casas', 'Registros sem número · 5 casas já usaram', 0, true],
        ['notas', 'Menos de 5 de 6 casas', 'Registros sem número', 0, true],
      ]);
      expect(features.active[2].accessibilityLabel).toBe('Notas fiscais: menos de 5 de 6 casas em 30 dias. Registros sem número.');
      expect(features.idle[0]).toMatchObject({
        key: 'exames',
        value: '0 de 6 casas',
        detail: 'Menos de 5 casas já usaram, nenhuma em 30 dias',
        ratio: 0,
        withheld: false,
      });
      // A ordem entre as escondidas é a do nome, qualquer que seja o tamanho de verdade.
      const raw = withValue(
        withheldDashboard(),
        'features',
        APP_FEATURES.map((feature) => ({ key: feature.key, households: null, households_30d: null, events_30d: null })),
      );
      expect(view(raw).features.active.map((row) => row.label)).toEqual(
        [...APP_FEATURES.map((feature) => feature.label)].sort((a, b) => a.localeCompare(b, 'pt-BR')),
      );
    });

    it('as notas por origem: escondidas, a frase diz o total da função "notas" quando ele saiu, sem número por origem', () => {
      expect(hidden().features.receipts).toBe(
        'As notas confirmadas nos últimos 30 dias vêm de menos de 5 casas: o número fica escondido.',
      );
      const raw = withValue(withheldDashboard(), 'features', [{ key: 'notas', households: 7, households_30d: 6, events_30d: 9 }]);
      expect(view(raw).features.receipts).toBe(
        '9 notas confirmadas nos últimos 30 dias, pelo QR code e por foto. ' +
          'Quantas de cada jeito fica sem número: menos de 5 casas usaram algum deles.',
      );
    });

    it('a entrada: sem casa e quem voltou saem como "menos de 5", sem porcentagem', () => {
      const funnel = hidden().funnel;
      expect(funnel.facts.map(({ key, value }) => [key, value])).toEqual([
        ['sem-casa', 'Menos de 5 de 12 contas'],
        ['voltaram', 'Menos de 5 de 10 contas'],
        ['termos', '8 de 12 contas (67%)'],
      ]);
      expect(funnel.facts[0].accessibilityLabel).toBe(
        'Contas sem casa: Menos de 5 de 12 contas. Criaram a conta e ainda não entraram em nenhuma casa.',
      );
      const old = dashboardView(parseAppDashboard(withheldDashboard()), { termsVersion: '2026-10-18', now: NOW });
      expect(old.funnel.facts[2].value).toBe('Menos de 5 de 12 contas');
      // Com menos de 5 contas no total, o todo também é pequeno.
      const small = view(withValue(withheldDashboard(), 'accounts.total', 3)).funnel.facts[0];
      expect(small.value).toBe('Menos de 5 contas');
    });

    it('os aparelhos: as escondidas depois, sem barra; a frase de navegador e app diz "menos de 5"', () => {
      const devices = hidden().devices;
      expect(devices.rows.map(({ key, value, ratio, withheld }) => [key, value, ratio, withheld])).toEqual([
        ['android', '6 pessoas', 6 / 9, false],
        ['computador', 'Menos de 5 de 9 pessoas', 0, true],
        ['ios', 'Menos de 5 de 9 pessoas', 0, true],
      ]);
      expect(devices.rows[1].accessibilityLabel).toBe('Computador: Menos de 5 de 9 pessoas.');
      expect(devices.clients).toBe('5 pessoas pelo navegador e menos de 5 pessoas pelo app instalado.');
      const onlyHidden = view(withValue(withheldDashboard(), 'clients', [{ client: 'app', users: null }])).devices;
      expect(onlyHidden.clients).toBe('Menos de 5 pessoas pelo app instalado.');
    });

    it('outros: avisos, consultor e preços compartilhados saem como "menos de 5"', () => {
      expect(hidden().extras.facts.map(({ label, value, detail }) => [label, value, detail])).toEqual([
        ['Avisos do navegador', 'Menos de 5 pessoas', 'Navegadores inscritos sem número'],
        ['Consultor financeiro (beta)', 'Menos de 5 pessoas', 'Com o acesso liberado.'],
        [
          'Preços compartilhados',
          'Menos de 5 casas',
          'Mandaram notas lidas pelo app nas semanas que a base guarda. Os registros ficam sem número.',
        ],
      ]);
      expect(hidden().extras.facts[0].accessibilityLabel).toBe(
        'Avisos do navegador: Menos de 5 pessoas. Navegadores inscritos sem número.',
      );
    });

    it('o rodapé explica o "menos de 5"', () => {
      expect(APP_WITHHELD).toBe(`menos de ${APP_MIN_COUNT}`);
      expect(hidden().footer.notes).toEqual([APP_DASHBOARD_PRIVACY, APP_DASHBOARD_SMALL_NOTE, APP_DASHBOARD_ACTIVITY_NOTE]);
      expect(APP_DASHBOARD_SMALL_NOTE).toContain('menos de 5');
    });

    it('nenhum número de 1 a 4 aparece onde o servidor escondeu, e toda linha escondida diz "menos de 5"', () => {
      const v = hidden();
      const rows = [...v.ai.rows, ...v.features.active, ...v.features.idle, ...v.devices.rows];
      expect(rows.filter((entry) => entry.withheld).length).toBeGreaterThan(0);
      for (const row of rows.filter((entry) => entry.withheld)) {
        expect(row.ratio).toBe(0);
        expect(row.value).toMatch(/^Menos de 5/);
        expect(row.accessibilityLabel).toMatch(/menos de 5/i);
      }
      for (const bar of [...v.nuke.months.bars, ...(v.nuke.perDay?.bars ?? [])].filter((entry) => entry.withheld)) {
        expect(bar.value).toBeNull();
      }
      // Os números pequenos que o servidor mandaria antes: nenhum aparece (fora os totais da base, que são exatos: as
      // pessoas ativas por dia, as contas novas).
      const counted = [v.stats.items[2], v.stats.items[3], v.nuke.facts, v.nuke.months, v.ai, v.features, v.funnel, v.devices, v.extras];
      for (const text of allTexts(counted)) expect(text).not.toMatch(/(^|[^\d.,/])[1-4] (casa|casas|pessoa|pessoas|conta|contas)\b/);
    });
  });

  it('nenhum texto diz "usuário", grita ou mostra um número quebrado', () => {
    const texts = (v: DashboardView) => allTexts(v);
    for (const v of [view(), view(emptyDashboard()), view(withheldDashboard())]) {
      for (const text of texts(v)) {
        expect(text).not.toMatch(/usu[aá]ri/i);
        expect(text).not.toContain('!');
        expect(text).not.toMatch(/NaN|undefined|null|Infinity|-0\b/);
        expect(text).not.toMatch(/\b1 (pessoas|casas|contas|mensagens|registros|dias)\b/);
      }
    }
  });
});

// As migrações em ordem. De cada função, vale a definição da última migração que a (re)cria.
const dir = path.resolve(__dirname, '../../../supabase/migrations');
const sources = readdirSync(dir)
  .filter((name) => name.endsWith('.sql'))
  .sort()
  .map((name) => readFileSync(path.join(dir, name), 'utf8'));
const quoted = (text: string) => [...text.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
const sorted = (kinds: readonly string[]) => [...kinds].sort();

/** O corpo da definição em vigor de public.<nome>(…): da última migração que a cria até o fim do $$. */
function newestBody(name: string): string {
  const created = new RegExp(`create\\s+(or\\s+replace\\s+)?function\\s+public\\.${name}\\s*\\(`, 'gi');
  const sql = sources.filter((text) => new RegExp(created.source, 'i').test(text)).at(-1) ?? '';
  const start = [...sql.matchAll(created)].at(-1)?.index ?? -1;
  if (start < 0) throw new Error(`nenhuma migração cria public.${name}`);
  return sql.slice(start, sql.indexOf('$$;', start));
}

/** Os argumentos de cada chamada de public.<nome>(…) num corpo, separados nas vírgulas de fora dos parênteses. */
function callArguments(body: string, name: string): string[][] {
  const calls: string[][] = [];
  const head = new RegExp(`public\\.${name}\\s*\\(`, 'gi');
  for (const match of body.matchAll(head)) {
    let depth = 1;
    let current = '';
    const args: string[] = [];
    for (let index = match.index! + match[0].length; index < body.length && depth > 0; index += 1) {
      const char = body[index];
      if (char === '(') depth += 1;
      if (char === ')') depth -= 1;
      if (depth === 0) break;
      if (char === ',' && depth === 1) {
        args.push(current.trim());
        current = '';
      } else current += char;
    }
    args.push(current.trim());
    calls.push(args);
  }
  return calls;
}

describe('o mínimo do painel é o mesmo no banco e no app', () => {
  // app_dashboard esconde (manda null) todo número de menos de v_min casas ou pessoas; o app escreve "menos de
  // APP_MIN_COUNT". Os dois têm de ser o mesmo número, e toda regra do painel tem de usar o v_min, nunca um 5 solto.
  const body = newestBody('app_dashboard');

  it('o v_min de app_dashboard é APP_MIN_COUNT', () => {
    const declared = /v_min\s+constant\s+integer\s*:=\s*(\d+)\s*;/i.exec(body);
    expect(declared).not.toBeNull();
    expect(Number(declared![1])).toBe(APP_MIN_COUNT);
  });

  it('toda chamada de app_shown_count passa o v_min, e ela esconde só o que não é zero', () => {
    const calls = callArguments(body, 'app_shown_count');
    // Contas, retenção, casas, fichas, IA por mês e no limite, funções, aparelhos, avisos, termos, beta e preços.
    expect(calls.length).toBeGreaterThanOrEqual(17);
    for (const args of calls) {
      expect(args).toHaveLength(3);
      expect(args[2]).toBe('v_min');
    }
    const rule = newestBody('app_shown_count').replace(/\s+/g, ' ');
    expect(rule).toContain('case when p_value = 0 or p_from >= p_min then p_value end');
  });

  it('o uso da IA de cada dia e as notas por origem também comparam com o v_min', () => {
    const flat = body.replace(/\s+/g, ' ');
    expect(flat).toMatch(/\), 0\) >= v_min then e\.value/);
    expect(flat).toContain('o.receipts > 0 and o.households < v_min');
    // Nenhum número solto que pareça o mínimo: só o da declaração.
    expect(flat.match(/(>=|<|>)\s*5\b/g)).toBeNull();
  });
});

describe('os tipos de IA do painel são os que o banco conhece', () => {
  // As migrações em ordem. De cada função, vale a definição da última migração que a (re)cria; do check de
  // ai_usage, o último que alguma migração escreve. Os tipos estão escritos à mão nas duas funções do painel (a
  // lista ai_kinds de app_dashboard e o objeto de zeros de snapshot_app_stats): um tipo novo que entre no check,
  // em ai_limit e no app sem uma migração que recrie as duas faria o painel ficar sem o limite dele e o total do
  // dia sem o zero dele, como aconteceu com a foto de produto até 20261121013508_app_dashboard_product_kind.

  const checks = sources.flatMap((text) =>
    [...text.matchAll(/constraint\s+ai_usage_kind_check\s+check\s*\(\s*kind\s+in\s*\(([^)]*)\)\s*\)/gi)].map((match) =>
      quoted(match[1]),
    ),
  );
  const limits = [...newestBody('ai_limit').matchAll(/when\s+'([a-z_]+)'\s+then\s+(\d+)/gi)].map(
    (match) => [match[1], Number(match[2])] as const,
  );

  it('o check de ai_usage, ai_limit e os nomes do app têm os mesmos tipos', () => {
    expect(checks.length).toBeGreaterThan(0);
    expect(sorted(checks.at(-1)!)).toEqual(sorted(APP_AI_KINDS));
    expect(sorted(Object.keys(AI_KIND_LABELS))).toEqual(sorted(APP_AI_KINDS));
    expect(sorted(limits.map(([kind]) => kind))).toEqual(sorted(APP_AI_KINDS));
    for (const [, limit] of limits) expect(limit).toBeGreaterThan(0);
    // O uso do mês em Configurações (ai_usage_summary) também lista cada tipo.
    const summary = /\(\s*values\s*((?:\(\s*'[a-z_]+'\s*\)\s*,?\s*)+)\)\s*as\s+k\s*\(\s*kind\s*\)/i.exec(newestBody('ai_usage_summary'));
    expect(sorted(quoted(summary?.[1] ?? ''))).toEqual(sorted(APP_AI_KINDS));
  });

  it('app_dashboard dá o limite e as casas perto e no limite de cada tipo, na ordem da tela', () => {
    const kinds = /unnest\(\s*array\[([^\]]*)\]\s*\)\s*with\s+ordinality\s+as\s+k\s*\(\s*kind\s*,\s*pos\s*\)/i.exec(
      newestBody('app_dashboard'),
    );
    expect(quoted(kinds?.[1] ?? '')).toEqual([...APP_AI_KINDS]);
    // As respostas de exemplo destes testes são as do servidor: o limite de cada tipo é o de ai_limit.
    expect((rawDashboard().ai as Raw).limits).toEqual(Object.fromEntries(limits));
    expect((emptyDashboard().ai as Raw).limits).toEqual(Object.fromEntries(limits));
  });

  it('snapshot_app_stats escreve cada tipo com zero no total do dia, mesmo sem uso no mês', () => {
    const zeros = /'(\{[^']*\})'::jsonb\s*\|\|/.exec(newestBody('snapshot_app_stats'));
    expect(zeros).not.toBeNull();
    const written = JSON.parse(zeros![1]) as Record<string, unknown>;
    expect(sorted(Object.keys(written))).toEqual(sorted(APP_AI_KINDS));
    expect(new Set(Object.values(written))).toEqual(new Set([0]));
  });
});
