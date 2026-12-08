// Kotii beta com o Jev (o modelo de decisão da TypeSafe, pela OpenRouter): na revisão da nota, o item que ficou como
// produto novo e não ganhou sugestão das regras do app (receiptNameSuggestion) pergunta ao Jev qual produto da casa
// ele é. A função match-products (supabase/functions/match-products) faz a pergunta; aqui fica o que vai (as linhas e
// os candidatos de cada uma) e o que volta vira sugestão (a mesma do item: a frase, o "Usar" e o "Desfazer", e entra
// no "Usar as N sugestões"). Só sugere: nada muda sem o toque.
//
// O Jev erra de dois jeitos que as regras do app pegam, e a sugestão dele passa pelas duas: a marca do produto da casa
// que não está na linha ("OLEO SOJA SOYA" não é o "Óleo de Soja Liza") e o tipo que não bate ("LTE UHT DESN" não é o
// "Leite Integral", sameItemFit).

import { sameItemFit } from './sameItem';
import { normalizeSearch } from './search';
import { similarNameKey, type SimilarName } from './similarNames';
import { lineHasWord, lineWords, productBrandWords } from './receiptNames';

/** Abaixo disto o Jev não está certo o bastante para sugerir sem a pessoa pedir. */
export const JEV_MIN_PROBABILITY = 0.9;
/** Linhas por pedido: o mesmo MAX_LINES da função (um teste confere). */
export const JEV_MAX_LINES = 40;
/** Candidatos por linha: o mesmo MAX_OPTIONS da função (um teste confere). */
export const JEV_MAX_OPTIONS = 80;
/** Os limites de texto da função (MAX_TEXT, MAX_OPTION_TEXT). */
const MAX_TEXT = 200;
const MAX_OPTION_TEXT = 120;

export interface JevProduct {
  id: string;
  name: string;
  category: string;
}

export interface JevItem {
  id: string;
  raw_description: string;
  suggested_name: string | null;
  suggested_category: string | null;
  product_id: string | null;
}

/** Uma linha que vai ao Jev: o texto da nota e os produtos da casa que podem ser ela. */
export interface JevLine {
  id: string;
  text: string;
  /** Os nomes dos candidatos, na ordem que vai à função. */
  options: string[];
  /** O produto de cada nome de `options`, no mesmo índice. */
  productIds: string[];
}

/** O que o Jev escolheu para uma linha: o produto, ou null (ele acha que é outro produto). */
export interface JevMatch {
  itemId: string;
  productId: string | null;
  probability: number;
}

const words = (text: string) => normalizeSearch(text).split(/[^a-z0-9]+/).filter((word) => word.length >= 2);

/** Quanto o nome do produto lembra a linha: palavras iguais e abreviações (o começo de uma é a outra). */
function score(line: readonly string[], product: JevProduct): number {
  let total = 0;
  for (const word of words(product.name)) {
    if (line.includes(word)) total += 3;
    else if (line.some((other) => (other.length >= 3 && word.startsWith(other)) || (word.length >= 3 && other.startsWith(word)))) total += 2;
  }
  return total;
}

/**
 * Os produtos da casa que vão como candidatos de uma linha (nomes da nota e o que o leitor sugeriu). Com até
 * JEV_MAX_OPTIONS produtos, vão todos (o Jev lê abreviações que a conta de palavras não pega); com mais, os
 * JEV_MAX_OPTIONS que mais lembram a linha, nenhum que não lembre nada. Um nome repetido vai uma vez só (o primeiro),
 * para a certeza do Jev não se dividir entre dois iguais.
 */
export function jevCandidates(names: readonly string[], products: readonly JevProduct[]): JevProduct[] {
  const line = [...new Set(names.flatMap(words))];
  const ranked = products
    .map((product, index) => ({ product, index, score: score(line, product) }))
    .filter((entry) => products.length <= JEV_MAX_OPTIONS || entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);
  const seen = new Set<string>();
  const out: JevProduct[] = [];
  for (const { product } of ranked) {
    const name = product.name.trim().slice(0, MAX_OPTION_TEXT);
    const key = normalizeSearch(name);
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push({ ...product, name });
    if (out.length === JEV_MAX_OPTIONS) break;
  }
  return out;
}

/** O texto da linha para o Jev: a descrição da nota e, quando o leitor sugeriu outro nome, ele também. */
export function jevText(item: Pick<JevItem, 'raw_description' | 'suggested_name'>): string {
  const raw = item.raw_description.trim();
  const suggested = item.suggested_name?.trim();
  const text = suggested && normalizeSearch(suggested) !== normalizeSearch(raw) ? `${raw} (${suggested})` : raw;
  return text.slice(0, MAX_TEXT);
}

/**
 * As linhas da nota que vão ao Jev: as que chegaram sem produto da casa (nem código, nem apelido, nem a sugestão da
 * leitura), no máximo JEV_MAX_LINES, cada uma com os candidatos dela. Depende só da nota e do catálogo, não do que a
 * pessoa já mexeu na revisão: tocar em "Usar" não refaz a pergunta.
 */
export function jevLines(items: readonly JevItem[], products: readonly JevProduct[]): JevLine[] {
  const known = new Set(products.map((product) => product.id));
  const lines: JevLine[] = [];
  for (const item of items) {
    if (item.product_id && known.has(item.product_id)) continue;
    const text = jevText(item);
    if (!text) continue;
    const candidates = jevCandidates([item.raw_description, item.suggested_name ?? ''], products);
    if (!candidates.length) continue;
    lines.push({ id: item.id, text, options: candidates.map((p) => p.name), productIds: candidates.map((p) => p.id) });
    if (lines.length === JEV_MAX_LINES) break;
  }
  return lines;
}

/** A resposta da função, conferida contra as linhas que foram: índice fora dos candidatos ou linha estranha sai. */
export function parseJevMatches(raw: unknown, lines: readonly JevLine[]): JevMatch[] {
  const matches = (raw as { matches?: unknown } | null)?.matches;
  if (!Array.isArray(matches)) return [];
  const byId = new Map(lines.map((line) => [line.id, line]));
  const out: JevMatch[] = [];
  for (const entry of matches) {
    const { id, option, probability } = (entry ?? {}) as { id?: unknown; option?: unknown; probability?: unknown };
    const line = typeof id === 'string' ? byId.get(id) : undefined;
    if (!line || typeof probability !== 'number' || !Number.isFinite(probability)) continue;
    if (option === null) {
      out.push({ itemId: line.id, productId: null, probability });
      continue;
    }
    if (typeof option !== 'number' || !Number.isInteger(option) || !line.productIds[option]) continue;
    out.push({ itemId: line.id, productId: line.productIds[option], probability });
  }
  return out;
}

/**
 * A escolha do Jev como sugestão do item (a mesma forma das regras do app), ou null: sem escolha, abaixo de
 * JEV_MIN_PROBABILITY, com o produto fora do catálogo, com a marca do produto da casa ausente da linha, ou com o tipo
 * que não bate (sameItemFit "outro").
 */
export function jevSuggestion(
  match: JevMatch | undefined,
  catalog: ReadonlyMap<string, JevProduct>,
  item: Pick<JevItem, 'raw_description' | 'suggested_name'>,
  category: string | null,
): SimilarName | null {
  if (!match?.productId || match.probability < JEV_MIN_PROBABILITY) return null;
  const product = catalog.get(match.productId);
  if (!product) return null;
  const names = [item.raw_description, item.suggested_name].filter((name): name is string => Boolean(name?.trim()));
  const brand = productBrandWords(product.name, product.category);
  if (brand?.length) {
    const line = names.flatMap(lineWords);
    if (!brand.some((word) => lineHasWord(line, word))) return null;
  }
  if (sameItemFit({ name: product.name, category: product.category }, { names, category }) === 'outro') return null;
  return {
    name: product.name,
    category: product.category,
    productId: product.id,
    source: 'produto',
    listItemIds: [],
    key: similarNameKey(product.name),
    closeness: 'parecido',
    confident: true,
    jev: match.probability,
  };
}
