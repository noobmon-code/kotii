// A lista de mercado padrão da casa (decisão do dono, 2026-12-05): o atalho "Lista de mercado" do Hoje e tudo o que
// vai "para a lista de mercado" (o "Acho que acabou", a despensa, o Nuke, o Escanear, o cardápio, "Gás, água e ração",
// os prazos de troca; e a que as compras da dieta já trazem marcada) usam a mesma lista, escolhida pela casa no menu
// da lista. Antes era a aberta criada por último, e quem criava uma lista para o churrasco mudava sem saber para onde
// tudo isso ia.
//
// A escolha fica no banco (household_market_list, supabase/migrations/20261206104550_market_list_default.sql), e a
// regra é a de open_market_list: a escolhida, enquanto aberta; sem ela, a aberta mais recente (que o servidor, na
// primeira vez que a usa, passa a guardar como a escolhida). As listas que o app lê dizem qual é a escolhida em
// `market_default`; num banco de antes da migração o campo não vem, e nada aqui muda o que o app fazia.

/** O que as regras daqui leem de uma lista (o resumo das listas, ou a leitura da despensa). */
export interface MarketListLike {
  id: string;
  kind: string;
  archived_at?: string | null;
  created_at: string;
  /** É a padrão da casa; ausente num banco de antes da escolha. */
  market_default?: boolean;
}

/** A mais nova primeiro e, no empate, a de menor id: a mesma ordem de open_market_list. */
export function newestFirst(a: MarketListLike, b: MarketListLike): number {
  return b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id);
}

/** O banco guarda a escolha (as listas vieram com `market_default`). */
export function marketDefaultKnown(lists: readonly MarketListLike[] | undefined): boolean {
  return (lists ?? []).some((list) => typeof list.market_default === 'boolean');
}

/**
 * A lista de mercado da casa, como open_market_list a acha: a escolhida, se está aberta; senão, a aberta mais
 * recente. Nenhuma lista de mercado aberta: null (o servidor criaria uma "Mercado").
 */
export function houseMarketList<T extends MarketListLike>(lists: readonly T[] | undefined): T | null {
  const open = (lists ?? []).filter((list) => list.kind === 'mercado' && !list.archived_at);
  return open.find((list) => list.market_default === true) ?? [...open].sort(newestFirst)[0] ?? null;
}

/**
 * A lista que já vem marcada numa tela que pergunta em qual lista pôr (as compras da dieta): a de mercado da casa;
 * sem lista de mercado aberta, a primeira das que a tela oferece. O toque num chip escolhe outra.
 */
export function preselectedList<T extends MarketListLike>(lists: readonly T[]): T | undefined {
  return houseMarketList(lists) ?? lists[0];
}

/**
 * O menu da lista oferece "Usar como lista padrão": só com o banco que guarda a escolha, numa lista de mercado
 * aberta que ainda não é a da casa.
 */
export function canBeMarketDefault(list: MarketListLike | undefined, lists: readonly MarketListLike[] | undefined): boolean {
  if (!list || list.kind !== 'mercado' || list.archived_at || !marketDefaultKnown(lists)) return false;
  return houseMarketList(lists)?.id !== list.id;
}

/** A ação do menu da lista. */
export const MARKET_DEFAULT_ACTION = 'Usar como lista padrão';

/** O selo da padrão em Compras → Listas. */
export const MARKET_DEFAULT_BADGE = 'Padrão';

/** O que o leitor de tela diz da linha da padrão: o selo sozinho ("Padrão") diria pouco. */
export function marketDefaultRowLabel(name: string, subtitle: string): string {
  return `${name}, lista padrão da casa, ${subtitle}`;
}

export const MARKET_DEFAULT_DONE_TITLE = 'Lista padrão';

/** Depois de escolher: para onde as coisas vão agora (a tela da lista não mostra o selo). */
export function marketDefaultDone(name: string): string {
  return `Agora o atalho "Lista de mercado", o "Acho que acabou" e a despensa usam "${name}", para toda a casa.`;
}

/** Escolher sem internet: não fica esperando na fila (só os itens da lista têm fila). */
export const MARKET_DEFAULT_OFFLINE = 'Sem internet agora. Escolha a lista padrão quando a conexão voltar.';

/** A lista foi arquivada (ou apagada) em outro aparelho antes do toque. */
export const MARKET_DEFAULT_GONE = 'Esta lista não está mais aberta e não pode ser a padrão.';

/** O banco ainda não tem a função (o cache do PostgREST de antes da migração). */
export const MARKET_DEFAULT_NOT_READY = 'A lista padrão ainda não está disponível. Tente de novo mais tarde.';
