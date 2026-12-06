// Para onde vai o item que acabou na despensa: a lista de mercado padrão da casa, quando serve para ele
// (domain/marketListDefault); senão, a lista aberta mais nova que serve (a última criada); ou outra que a pessoa
// escolhe.

import type { ListKind } from '@/lib/types';

import { newestFirst } from './marketListDefault';
import { fitsList } from './recentPurchases';

export interface ListChoice {
  id: string;
  name: string;
  kind: ListKind;
  created_at: string;
  archived_at?: string | null;
  /** A lista de mercado padrão da casa (ausente num banco de antes da escolha). */
  market_default?: boolean;
}

/** A lista de mercado padrão da casa (domain/marketListDefault). */
const isHouseDefault = (list: ListChoice) => list.kind === 'mercado' && list.market_default === true;

/**
 * As listas abertas em que o item cabe (fitsList: remédio não vai para a de
 * mercado, arroz não vai para a da farmácia): a padrão da casa primeiro, quando
 * cabe, e as outras da mais nova para a mais antiga. A primeira é para onde o
 * item vai sem escolha.
 */
export function listsFor<T extends ListChoice>(category: string, lists: readonly T[]): T[] {
  return lists
    .filter((list) => !list.archived_at && fitsList(category, list.kind))
    .sort((a, b) => Number(isHouseDefault(b)) - Number(isHouseDefault(a)) || newestFirst(a, b));
}

/** O que o menu da despensa diz de para onde o item vai sem escolha (`first`: a primeira de listsFor). */
export function pantryListTarget(first: ListChoice | undefined, category: string): string {
  if (!first) return `pôr na lista ${newListKind(category) === 'farmacia' ? 'da farmácia' : 'de mercado'}`;
  const which = isHouseDefault(first) ? 'na lista padrão' : 'na última lista';
  return `pôr ${which} (“${first.name}”)`;
}

/**
 * Os nomes das listas em "escolher a lista", na ordem de listsFor: a padrão da casa diz que é a padrão, e a primeira
 * das outras, que é a mais nova.
 */
export function pantryChoiceLabels(choices: readonly ListChoice[]): string[] {
  const newest = choices.find((list) => !isHouseDefault(list));
  return choices.map((list) =>
    isHouseDefault(list) ? `${list.name} (a padrão)` : list === newest ? `${list.name} (a mais nova)` : list.name,
  );
}

/** Sem lista aberta em que o item caiba, a lista nova é de farmácia para o que só cabe nela, e de mercado para o resto. */
export function newListKind(category: string): Extract<ListKind, 'mercado' | 'farmacia'> {
  return fitsList(category, 'mercado') ? 'mercado' : 'farmacia';
}

/** A lista escolhida foi arquivada (ou apagada) em outro aparelho entre abrir o menu e tocar. */
export const PANTRY_LIST_GONE = 'Essa lista não está mais aberta. Escolha outra.';
