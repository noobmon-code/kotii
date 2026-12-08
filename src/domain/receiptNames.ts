// Revisão da nota: o que cada toque faz com o nome do produto de um item
// (usar um nome que a casa já tem, digitar um nome) e os nomes que a pessoa
// já deu a outros itens desta mesma nota. A tela só aplica o que sai daqui.

import { genericItem } from './genericItem';
import { LOOSE_UNITS, PACKAGING } from './nameWords';
import type { ItemOverride, ProductChoice } from './receiptReview';
import { normalizeSearch } from './search';
import {
  knownName,
  nameSizes,
  sameSizes,
  similarNameKey,
  similarNames,
  suggestedName,
  type NameCandidate,
  type NameIndex,
  type SimilarName,
} from './similarNames';

/** Os produtos que existem (o catálogo da tela): só dá para ligar o item a um deles. */
interface Products {
  has(id: string): boolean;
}

/** O item como está na revisão: a categoria dele vale quando o nome escolhido não traz uma. */
interface CurrentItem {
  category: string;
}

/**
 * O item passa a usar um nome que a casa já tem: o que muda nele. Com
 * produto, liga o item a ele. Sem produto, é um produto novo com o nome
 * escrito como a casa escreve e a categoria desse nome; se é o nome de um item
 * de lista aberta, esse item passa a vir marcado em "Lista de compras"
 * enquanto o nome for esse (matchListItems).
 */
export function houseNameOverride(
  chosen: Pick<NameCandidate, 'name' | 'category' | 'productId'>,
  current: CurrentItem,
  products: Products,
): ItemOverride {
  if (chosen.productId && products.has(chosen.productId)) return { product: { kind: 'existing', productId: chosen.productId } };
  // Item de lista digitado solto fica em "Outros": vale mais a categoria que a nota já tinha.
  const category = chosen.category === 'outros' ? current.category : chosen.category;
  // A despensa segue a categoria: só volta ao padrão dela se a categoria mudou.
  return { product: { kind: 'new', name: chosen.name, category }, ...(category !== current.category ? { pantry: undefined } : {}) };
}

/** Tudo minúsculo ou tudo maiúsculo: digitado sem cuidar da grafia. */
const plainCase = (text: string) => text === text.toLowerCase() || text === text.toUpperCase();

/**
 * A pessoa digitou o nome do produto: o que muda no item. Com as mesmas
 * letras de um produto da casa, é ele (dois produtos não têm o mesmo nome).
 * Com as mesmas letras de um nome sem produto (da lista, de uma compra, do
 * catálogo ou de outro item desta nota), fica o que a pessoa digitou e a
 * categoria do item; a grafia da casa só entra no lugar de um texto todo
 * minúsculo ou todo maiúsculo, quando ela mesma não é assim. `indexes`: onde
 * procurar, na ordem.
 */
export function typedNameOverride(typed: string, indexes: readonly NameIndex[], current: CurrentItem, products: Products): ItemOverride {
  const name = typed.trim();
  for (const index of indexes) {
    const known = knownName(name, index);
    if (!known || known.name.toLowerCase() !== name.toLowerCase()) continue;
    if (known.productId && products.has(known.productId)) return { product: { kind: 'existing', productId: known.productId } };
    const spelled = plainCase(name) && !plainCase(known.name) ? known.name : name;
    return { product: { kind: 'new', name: spelled, category: current.category } };
  }
  return { product: { kind: 'new', name, category: current.category } };
}

/** A escolha de produto é a mesma: "Usar" o que o item já tem não muda nada, e não há o que desfazer. */
export function sameProduct(a: ProductChoice | undefined, b: ProductChoice | undefined): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'existing') return b.kind === 'existing' && a.productId === b.productId;
  if (a.kind === 'new') return b.kind === 'new' && a.name === b.name && a.category === b.category;
  return true;
}

/** O nome de produto novo que a mudança deixa no item: a pessoa decidiu, o item não sugere outro de novo. */
export function keptName(change: ItemOverride): string | null {
  return change.product?.kind === 'new' ? change.product.name : null;
}

/** Os botões do seletor de produto para o texto digitado. */
export interface TypedNameActions {
  /** O mesmo nome com outra grafia que já existe (na casa, nesta nota ou no catálogo): usar vem antes de criar. */
  existing: SimilarName | null;
  /** Criar o produto com o texto digitado; null quando o texto já é um produto da casa. */
  create: { title: string; override: ItemOverride } | null;
}

/**
 * O que o seletor oferece para o texto digitado: usar o nome que já existe
 * ("Bananas", com "Banana" na casa) e criar o produto. O botão de criar diz
 * o nome que vai ficar, e só é "mesmo assim" quando a casa já usa o nome.
 */
export function typedNameActions(typed: string, house: NameIndex, note: NameIndex, current: CurrentItem, products: Products): TypedNameActions {
  const name = typed.trim();
  if (!name) return { existing: null, create: null };
  const [existing = null] = similarNames(name, house, { onlySame: true, limit: 1, also: note });
  const override = typedNameOverride(name, [house, note], current, products);
  const created = keptName(override);
  if (created == null) return { existing, create: null };
  const title = existing && existing.source !== 'comum' ? `Criar "${created}" mesmo assim` : `Novo produto "${created}"`;
  return { existing, create: { title, override } };
}

/**
 * Os nomes que a pessoa deu a produtos novos em outros itens desta nota
 * (digitados, escolhidos ou mantidos: `keptNames`), para o seletor oferecer o
 * mesmo nome em vez de criar outro ("Pitaya" e "Pitayas" na mesma nota). A
 * leitura que ninguém tocou não entra.
 */
export function noteNames(
  items: readonly { id: string; product: ProductChoice }[],
  keptNames: Readonly<Record<string, string>>,
  exceptItemId: string,
): NameCandidate[] {
  return items.flatMap(({ id, product }): NameCandidate[] =>
    id !== exceptItemId && product.kind === 'new' && keptNames[id] === product.name
      ? [{ name: product.name, category: product.category, productId: null, source: 'nota', listItemIds: [] }]
      : [],
  );
}

/** O registro com `key` valendo `value`; sem valor, sem a chave (para desfazer: o item volta a não ter nada guardado). */
export function withEntry<T>(record: Readonly<Record<string, T>>, key: string, value: NoInfer<T> | undefined): Record<string, T> {
  const next = { ...record };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next;
}

// ---------------------------------------------------------------------------
// A sugestão de cada item e o "Usar as N sugestões"

/** Um produto da casa, como o catálogo da tela tem. */
interface HouseProduct {
  id: string;
  name: string;
  category: string;
}

/** Os produtos da casa por item sem a marca (genericItem: "i:mussarela|26=fatiado"), só dos itens que o app conhece. */
export type ProductsByItem = ReadonlyMap<string, readonly HouseProduct[]>;

export function productsByItem(products: readonly HouseProduct[]): ProductsByItem {
  const byItem = new Map<string, HouseProduct[]>();
  for (const product of products) {
    const { key } = genericItem(product.name, product.category);
    if (key.startsWith('i:')) byItem.set(key, [...(byItem.get(key) ?? []), product]);
  }
  return byItem;
}

/** As palavras do nome (sem acento), sem número, tamanho, embalagem nem unidade solta. */
const plainWords = (name: string) =>
  normalizeSearch(name)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1 && !/\d/.test(word) && !PACKAGING.has(word) && !LOOSE_UNITS.has(word));

/** As palavras de um nome lido da nota, para conferir a marca (sem tamanho, embalagem nem unidade). */
export const lineWords = (name: string): string[] => plainWords(name);

/**
 * As palavras da marca de um produto da casa ("italac" em "Leite Integral Italac 1L"): null quando o nome não diz
 * marca nenhuma; vazia quando não deu para separá-la do item (uma abreviação no nome).
 */
export function productBrandWords(name: string, category: string): string[] | null {
  const generic = genericItem(name, category);
  if (!generic.branded) return null;
  const itemWords = new Set(plainWords(generic.name));
  return plainWords(name).filter((word) => !itemWords.has(word));
}

/** A linha tem a palavra, inteira ou abreviada como na nota (o começo dela, com 4 letras ou mais). */
export function lineHasWord(line: readonly string[], word: string): boolean {
  return line.some((other) => other === word || (other.length >= 4 && word.startsWith(other)));
}

/**
 * O produto da casa que é o mesmo item do nome lido ("QJO MUSS FAT" e "Queijo Mussarela Fatiado"), quando a casa tem
 * um só desse item (genericItem: o mesmo item e o mesmo tipo; dois produtos do item, como duas marcas de arroz, não
 * dizem qual). Com tamanho nos dois nomes, só o mesmo tamanho. Um produto com marca ("Queijo Mussarela Tirolez") só
 * para o nome que traz a marca dele (cada palavra, ou o começo dela com 4 letras ou mais); um produto sem marca
 * ("Queijo Mussarela") é o item de qualquer marca, como a casa compra. Na dúvida, nada.
 */
export function sameItemProduct(name: string, category: string, byItem: ProductsByItem): SimilarName | null {
  const { key } = genericItem(name, category);
  if (!key.startsWith('i:')) return null;
  const found = byItem.get(key);
  if (found?.length !== 1) return null;
  const [product] = found;
  const sizes = [nameSizes(name).sizes, nameSizes(product.name).sizes];
  if (sizes[0].length && sizes[1].length && !sameSizes(sizes[0], sizes[1])) return null;
  const brand = productBrandWords(product.name, product.category);
  if (brand) {
    // O nome do produto não deu para separar do item (uma abreviação nele): sem saber a marca, nada.
    if (!brand.length) return null;
    const line = lineWords(name);
    if (!brand.every((word) => lineHasWord(line, word))) return null;
  }
  return {
    name: product.name,
    category: product.category,
    productId: product.id,
    source: 'produto',
    listItemIds: [],
    key: similarNameKey(product.name),
    closeness: 'parecido',
    confident: true,
  };
}

// As sugestões já feitas, por índice da casa e catálogo (os mesmos objetos enquanto a tela não os refaz): a tela pede a
// de cada item a cada desenho, e a conta passa pelo índice inteiro.
const SUGGESTIONS = new WeakMap<NameIndex, WeakMap<ProductsByItem, Map<string, SimilarName | null>>>();

/**
 * A sugestão do item da nota que ficou como produto novo: o nome que a casa já usa e cabe nele (suggestedName) ou, sem
 * ele, o único produto da casa do mesmo item (sameItemProduct). Só sugere: nada muda sem o toque.
 */
export function receiptNameSuggestion(name: string, category: string, house: NameIndex, byItem: ProductsByItem): SimilarName | null {
  let byCatalog = SUGGESTIONS.get(house);
  if (!byCatalog) SUGGESTIONS.set(house, (byCatalog = new WeakMap()));
  let known = byCatalog.get(byItem);
  if (!known) byCatalog.set(byItem, (known = new Map()));
  const cacheKey = `${category}\u0000${name}`;
  if (!known.has(cacheKey)) known.set(cacheKey, suggestedName(name, house, { category }) ?? sameItemProduct(name, category, byItem));
  return known.get(cacheKey) ?? null;
}

/** O cartão de cima, com dois ou mais itens com sugestão: "3 itens têm um produto da casa sugerido." */
export function bulkSuggestionText(count: number): string {
  return `${count} itens têm um nome da casa sugerido. Confira e use todos de uma vez.`;
}

/** O botão que usa todas as sugestões: "Usar as 3 sugestões". */
export const bulkSuggestionButton = (count: number) => `Usar as ${count} sugestões`;

/** Depois do "Usar as N sugestões": o que mudou (também o que o leitor de tela ouve). */
export function bulkUsedText(count: number): string {
  return count === 1 ? '1 item passou a usar o nome da casa.' : `${count} itens passaram a usar o nome da casa.`;
}

/** Desfaz o que o "Usar as N sugestões" fez, nos itens que ainda estão como ele deixou. */
export const bulkUndoButton = (count: number) => (count === 1 ? 'Desfazer' : `Desfazer os ${count}`);

/** O "Usar as N sugestões" só aparece com duas ou mais: com uma, o próprio item já tem o "Usar". */
export const BULK_SUGGESTIONS_FROM = 2;
