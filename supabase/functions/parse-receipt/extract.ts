import { z } from 'zod';

import { CATEGORY_KEYS } from '../_shared/categories.ts';
import { cnpjFromAccessKey, isValidAccessKey, isValidCnpj } from '../_shared/fiscalIds.ts';
import { sharedGtin } from '../_shared/gtin.ts';
import type { ReadLine } from '../_shared/receiptRead.ts';
import { storeCodeKey } from '../_shared/storeCode.ts';
import { noteStoreName } from '../_shared/storeNameCpf.ts';

export const UNITS = ['un', 'kg', 'g', 'l', 'ml'] as const;

export const ExtractedReceiptSchema = z.object({
  is_receipt: z.boolean(),
  // Alguma imagem mostra o CPF de alguém (o do consumidor, inteiro ou mascarado, ou o do dono no nome do mercado): as
  // fotos saem do bucket logo depois da leitura, e a nota nasce sem elas (photosAfterRead). Obrigatório no schema
  // enviado, sem default (a saída estrita recusa "default"); o modelo que o esquece, ou manda outra coisa que não um
  // booleano, vale true: na dúvida, a foto é apagada.
  shows_cpf: z.preprocess((value) => (typeof value === 'boolean' ? value : true), z.boolean()),
  store_name: z.string().nullable(),
  cnpj: z.string().nullable(),
  address: z.string().nullable(),
  purchased_at: z.string().nullable(),
  access_key: z.string().nullable(),
  total: z.number().nullable(),
  items: z.array(
    z.object({
      raw_description: z.string(),
      // O código do produto impresso na linha ("Código"), que a casa aprende ao confirmar a nota. Mesma tolerância
      // do generic_name: obrigatório e nullable no schema enviado, sem default; o que não for texto vale null.
      code: z.preprocess((value) => (typeof value === 'string' ? value : null), z.string().nullable()),
      normalized_name: z.string(),
      // O item sem marca nem tamanho ("café em pó"), só para casar com a lista de compras. Pedido no schema, mas um
      // modelo que o esquece (ou manda outra coisa) não derruba a nota: vale null. A tolerância fica só na leitura
      // (preprocess): um .catch() viraria "default" no schema enviado, que a saída estrita de alguns provedores recusa.
      generic_name: z.preprocess((value) => (typeof value === 'string' ? value : null), z.string().nullable()),
      category: z.enum(CATEGORY_KEYS),
      // Número ilegível vem null, nos dois provedores: exigir número derrubava a
      // nota inteira (OpenRouter) ou fazia o modelo inventar um (saída estrita).
      quantity: z.number().nullable(),
      unit: z.enum(UNITS),
      unit_price: z.number().nullable(),
      total_price: z.number().nullable(),
      matched_product_id: z.string().nullable(),
    }),
  ),
});
export type ExtractedReceipt = z.infer<typeof ExtractedReceiptSchema>;

export interface CatalogProduct {
  id: string;
  name: string;
}

/** Quantos produtos da casa vão para a IA: a lista entra no pedido e custa a cada leitura. */
export const CATALOG_LIMIT = 400;

/** Quantas notas da casa, das mais novas, contam como "mais comprados" (umas mil linhas). */
export const BOUGHT_RECEIPTS = 50;

/** Uma nota como a busca do catálogo a traz: os itens com o produto (objeto, muitos para um; a lista que o tipo promete também serve). */
export interface BoughtReceipt {
  receipt_items: { position: number; product: CatalogProduct | CatalogProduct[] | null }[] | null;
}

/**
 * Os produtos das linhas de nota, da nota mais nova para a mais antiga e, em
 * cada nota, na ordem impressa, com repetição: o `bought` de `promptCatalog`.
 * Linha sem produto fica de fora.
 */
export function boughtProducts(receipts: BoughtReceipt[]): CatalogProduct[] {
  return receipts.flatMap((receipt) =>
    [...(receipt.receipt_items ?? [])].sort((a, b) => a.position - b.position).flatMap((line) => line.product ?? [])
  );
}

/**
 * Os produtos da casa que a IA vê, até `limit`: primeiro os mais comprados nas
 * linhas de nota mais novas (`bought`, da mais nova para a mais antiga, com
 * repetição; no empate, o comprado por último), depois os cadastrados por
 * último (`newest`). Em ordem alfabética, os do fim do alfabeto nunca eram
 * reconhecidos numa casa com mais de `limit` produtos.
 */
export function promptCatalog(bought: CatalogProduct[], newest: CatalogProduct[], limit = CATALOG_LIMIT): CatalogProduct[] {
  const tally = new Map<string, { product: CatalogProduct; count: number; latest: number }>();
  bought.forEach((product, index) => {
    const seen = tally.get(product.id);
    if (seen) seen.count++;
    else tally.set(product.id, { product, count: 1, latest: index });
  });
  const ranked = [...tally.values()].sort((a, b) => b.count - a.count || a.latest - b.latest).map((t) => t.product);
  const chosen = new Map<string, CatalogProduct>();
  for (const product of [...ranked, ...newest]) {
    if (chosen.size >= limit) break;
    if (!chosen.has(product.id)) chosen.set(product.id, product);
  }
  return [...chosen.values()];
}

export const SYSTEM = `Você lê notas fiscais de compra brasileiras (NFC-e, cupom fiscal, DANFE) e devolve os dados estruturados. Cada imagem é a foto do papel ou um print (captura de tela) da página de consulta da nota no site da Sefaz, que mostra a mesma nota em outro leiaute. Os dados alimentam um comparativo de preços entre mercados, então preço e quantidade de cada item precisam bater com o que está na nota.`;

/**
 * Até 6 imagens por nota: a nota comprida, fotografada em partes, e os prints da página da Sefaz (o topo, a lista
 * de itens em até quatro telas e o rodapé). A primeira vai em receipts.image_path e as outras em
 * extra_image_paths, que o banco limita a 5: passar de 6 pede uma migração antes do deploy. O app tem o mesmo
 * limite (src/domain/receiptPhotos.ts; um teste do app confere este número e o do banco).
 */
export const MAX_PHOTOS = 6;

/** O código da recusa por fotos demais: o app mostra a mensagem, que diz o limite. */
export const TOO_MANY_PHOTOS = 'too_many_photos';

/**
 * Quanto as imagens de uma nota podem somar. Vão em base64 (um terço a mais) num pedido só à IA, e o pedido da
 * Anthropic aceita até 32 MB: cada foto tem até MAX_IMAGE_BYTES (_shared/vision.ts), e 6 no máximo, com o texto do pedido, ficariam no limite.
 */
export const MAX_TOTAL_IMAGE_BYTES = 22_000_000;

/**
 * Os caminhos das imagens do pedido: entre 1 e MAX_PHOTOS, todos da pasta da casa. null quando estão certos; senão
 * o corpo do 400 (com o código TOO_MANY_PHOTOS quando são imagens demais).
 */
export function imagePathsError(paths: unknown[], householdId: string): { error: string; code?: string } | null {
  if (paths.length > MAX_PHOTOS) return { error: `Mande até ${MAX_PHOTOS} fotos ou prints por nota.`, code: TOO_MANY_PHOTOS };
  if (!paths.length || paths.some((p) => typeof p !== 'string' || !p.startsWith(`${householdId}/`))) return { error: 'Imagem inválida.' };
  return null;
}

/** O que a linha da nota guarda das fotos (receipts.image_path e extra_image_paths) e o que sai do bucket agora. */
export interface PhotosAfterRead {
  row: { image_path: string | null; extra_image_paths: string[] };
  /** As fotos a apagar do bucket "receipts" logo depois da leitura, antes de gravar a nota ou de recusá-la. */
  remove: string[];
}

/**
 * As fotos depois da leitura. A que mostra o CPF de alguém (shows_cpf) não fica nem no rascunho: todas saem do
 * bucket na hora, também quando a leitura não vira nota, e a nota nasce sem foto. As outras ficam no rascunho, a
 * primeira em image_path e as demais, em ordem, em extra_image_paths, só até a confirmação: o banco tira da nota
 * confirmada a referência às fotos (receipts_forget_photos), e a varredura de hora em hora apaga o arquivo que
 * nenhuma nota aponta (receipt_photos_to_forget).
 */
export function photosAfterRead(paths: readonly string[], showsCpf: boolean): PhotosAfterRead {
  if (showsCpf || !paths.length) return { row: { image_path: null, extra_image_paths: [] }, remove: [...paths] };
  return { row: { image_path: paths[0], extra_image_paths: paths.slice(1) }, remove: [] };
}

export function instructions(catalog: CatalogProduct[], photos = 1): string {
  const catalogText = catalog.length
    ? catalog.map((p) => `${p.id} | ${p.name}`).join('\n')
    : '(nenhum ainda)';
  const parts =
    photos > 1
      ? `\nA nota veio em ${photos} imagens, em ordem, e todas são partes da mesma nota: fotos do papel, de cima para baixo, ou prints da página da Sefaz (o topo com o mercado, a lista de itens, o rodapé com a data e a chave). As partes podem se sobrepor: um item que aparece no fim de uma imagem e no começo da seguinte entra uma vez só. Junte tudo numa nota só.\n`
      : '';
  return `Extraia os dados desta nota.
${parts}
- A imagem pode ser a foto do papel ou um print da página de consulta da NFC-e no site da Sefaz (com o nome do mercado, os itens, os totais ou a chave de acesso). Os dois são a nota de compra: leia o print como leria o papel. Um print com só uma parte da nota (só os itens, só o topo ou só o rodapé) também é nota: leia o que estiver nele e deixe null o que não aparecer.
- Na página da Sefaz, cada item costuma vir com "Qtde.", "UN", "Vl. Unit." e "Vl. Total": use esses valores. Ignore os dados do consumidor (CPF, nome), os botões e os textos do site.
- shows_cpf: true quando alguma imagem mostra um CPF, de qualquer pessoa: o do consumidor ("CPF do consumidor", "CPF na nota"), inteiro ou mascarado (como ***.456.789-**), ou o CPF que vem no nome ou no topo do mercado (o MEI cuja razão social traz o nome e o CPF do dono). Não copie o número em lugar nenhum: só diga se ele aparece. Nenhum CPF em nenhuma imagem: false. Na dúvida, true.
- No print, a coluna da direita (o "Vl. Total") pode sair cortada na borda da tela. Número cortado, com algum dígito faltando ou pela metade, é ilegível: null. Nunca complete o número.
- items: um por produto, na ordem impressa. Não inclua descontos gerais, troco, formas de pagamento nem tributos.
- Desconto de um item específico entra no total_price dele (valor líquido), também quando vem impresso numa linha separada logo abaixo do item; a linha do desconto não vira item.
- Item cancelado fica de fora, junto com a linha que o cancela (cancelamento, estorno). Nenhum item tem valor negativo.
- raw_description: a descrição exatamente como impressa.
- code: o código do produto impresso na linha, como está na nota: na página da Sefaz, o "Código" do item; no papel, o número que vem antes da descrição, logo depois do número do item (001, 002...). Ex.: "001 7891000100103 LEITE ITALAC 1L" -> "7891000100103"; "002 250474 BANANA PRATA KG" -> "250474"; na página da Sefaz, "(Código: 250474 )" -> "250474", sem a palavra "Código". O número do item (001, 002...) nunca é o código; a linha que só tem o número do item: null. Só o que está impresso e legível: nunca complete nem invente um código. A linha que não mostra código: null.
- normalized_name: nome legível em português com marca e tamanho quando houver. Ex.: "ARROZ T.JOAO TP1 5KG" -> "Arroz Tio João Tipo 1 5kg".
- generic_name: o item como alguém escreveria na lista de compras, em português e em minúsculas, sem marca, tamanho nem embalagem, com o tipo, o sabor ou o corte só quando a nota diz. Ex.: "CAF TORR MOIDO 3COR 500G" -> "café em pó"; "PAP HIG NEVE FD 12X30M" -> "papel higiênico"; "GILLETTE MACH3 APARELHO" -> "aparelho de barbear"; "NESCAU 2.0 400G" -> "achocolatado em pó"; "VEJA MULTIUSO 500ML" -> "limpador multiuso"; "LTE UHT ITALAC DESN 1L" -> "leite desnatado"; "LEITE UHT PARMALAT 1L" -> "leite" (a nota não diz se é integral ou desnatado: não acrescente); "PATINHO MOIDO KG" -> "patinho moído"; "IOG GREGO VIGOR MOR 100G" -> "iogurte grego de morango". Não dá para saber o que é: null.
- quantity/unit: itens pesados usam "kg" com a quantidade pesada (ex.: 0,535 kg de banana); demais usam a unidade impressa, ou "un".
- unit_price: preço por unidade de "unit"; total_price: valor do item.
- Preço ou quantidade que não dá para ler: null. Nunca estime nem invente um número que não está legível na nota.
- matched_product_id: o id de um produto da lista abaixo se for o mesmo produto (mesma marca e mesmo tamanho); senão null. Na dúvida, null.
- purchased_at: data/hora de emissão em ISO 8601; sem fuso impresso, use -03:00.
- total: o valor pago pela nota, já com os descontos ("Valor a pagar", "TOTAL NOTA"). Quando a nota mostra também o total dos produtos antes do desconto, use o valor a pagar.
- cnpj: 14 dígitos do emitente, sem pontuação. access_key: os 44 dígitos da chave de acesso, se visível.
- Outro campo ilegível: null. Não invente valores.
- Se nenhuma imagem for de uma nota de compra (nem foto do papel nem print da nota na Sefaz), is_receipt=false e items vazio.

Produtos já cadastrados (id | nome):
${catalogText}`;
}

export interface CleanItem {
  position: number;
  raw_description: string;
  suggested_name: string;
  suggested_category: string;
  /** O item genérico (genericName), gravado em receipt_items.generic_name; null quando a IA não soube. */
  generic_name: string | null;
  /** O código do produto impresso na linha, pela chave do banco (storeCodeKey), em receipt_items.store_code; null sem código. */
  store_code: string | null;
  product_id: string | null;
  quantity: number;
  unit: (typeof UNITS)[number];
  unit_price: number;
  total_price: number;
}

/** O banco recusa mais que isso (check de receipt_items.generic_name): "papel higiênico" cabe com folga. */
export const MAX_GENERIC_NAME = 60;

/**
 * O item genérico como o banco guarda: sem espaços nas pontas nem repetidos e
 * em minúsculas. Vazio ou comprido demais (a IA repetiu a descrição inteira, com
 * marca e tamanho) vira null: cortar deixaria meia palavra, que casaria errado.
 */
export function genericName(value: string | null | undefined): string | null {
  const name = (value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
  return name && name.length <= MAX_GENERIC_NAME ? name : null;
}

export interface CleanReceipt {
  storeName: string | null;
  cnpj: string | null;
  address: string | null;
  purchasedAt: string | null;
  accessKey: string | null;
  total: number | null;
  items: CleanItem[];
  /**
   * As linhas para a leitura do servidor (receipt_reads): só as de preço
   * unitário lido na nota, ou tirado do total e da quantidade lida, maior que
   * zero. A linha sem os dois fica no rascunho com 1 × total, mas esse preço
   * não foi impresso e não pode ir para a base comum. A linha pesada que a
   * conta não confere também fica de fora (unsharedWeighedLine).
   */
  readLines: ReadLine[];
}

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

/**
 * A quantidade da linha: a lida; sem ela, a que sai do total e do preço
 * unitário lidos (inteira em "un", em que um desconto deixa a conta quebrada);
 * sem nenhum dos dois, 1.
 */
function lineQuantity(quantity: number | null, unit: (typeof UNITS)[number], unitPrice: number | null, total: number): number {
  if (quantity != null && quantity > 0) return round(quantity, 3);
  if (unitPrice == null || !(unitPrice > 0) || !(total > 0)) return 1;
  const derived = unit === 'un' ? Math.round(total / unitPrice) : round(total / unitPrice, 3);
  return derived > 0 ? derived : 1;
}

/** As unidades em que a NFC-e imprime o preço por unidade com até 4 casas, o que a conta abaixo cobre. */
const COMPUTED_UNITS: ReadonlySet<string> = new Set(['un', 'kg', 'l']);

/**
 * O valor do item que não deu para ler (o "Vl. Total" cortado na borda do
 * print da Sefaz, por exemplo), quando a quantidade e o preço unitário foram
 * lidos: na NFC-e o valor do item é a quantidade vezes o preço unitário, com
 * até 1 centavo de diferença (o caixa arredonda ou trunca). A conta é feita em
 * inteiros (até 4 casas na quantidade e no preço), para o centavo não depender
 * do ponto flutuante. Sem um dos dois, ou em g e ml (preço por grama com mais
 * casas do que a leitura guarda), 0: a revisão pergunta. Quem usa confere a
 * soma com o total da nota (cleanReceipt).
 */
export function lineTotalFromPrinted(quantity: number | null, unit: string, unitPrice: number | null): number {
  if (quantity == null || !(quantity > 0) || unitPrice == null || !(unitPrice > 0) || !COMPUTED_UNITS.has(unit)) return 0;
  const scaledQuantity = Math.round(quantity * 10000);
  const scaledPrice = Math.round(unitPrice * 10000);
  if (!Number.isFinite(scaledQuantity) || !Number.isFinite(scaledPrice)) return 0;
  const product = BigInt(scaledQuantity) * BigInt(scaledPrice);
  return Number((product + 500000n) / 1000000n) / 100;
}

/** Até quanto a soma das linhas pode passar do total da nota (o arredondamento que a revisão também aceita), em centavos. */
const SUM_TOLERANCE_CENTS = 5;

/** O caixa arredonda ou trunca o valor da linha pesada: até isto de diferença, em centavos, a conta fecha. */
const WEIGHED_TOLERANCE_CENTS = 2;

/** Quanto vale cada unidade de tamanho escrita na descrição, em kg (peso) ou litro (volume); toda unidade de printedSizes está aqui. */
const SIZE_UNITS: Record<string, { unit: 'kg' | 'l'; inBase: number }> = {
  kg: { unit: 'kg', inBase: 1 },
  g: { unit: 'kg', inBase: 0.001 },
  gr: { unit: 'kg', inBase: 0.001 },
  grs: { unit: 'kg', inBase: 0.001 },
  grama: { unit: 'kg', inBase: 0.001 },
  gramas: { unit: 'kg', inBase: 0.001 },
  l: { unit: 'l', inBase: 1 },
  lt: { unit: 'l', inBase: 1 },
  lts: { unit: 'l', inBase: 1 },
  litro: { unit: 'l', inBase: 1 },
  litros: { unit: 'l', inBase: 1 },
  ml: { unit: 'l', inBase: 0.001 },
};

/**
 * Todos os tamanhos escritos na descrição, em kg ou litro, com quantas bandejas de cada um vêm na embalagem.
 * printedSize junta os tamanhos e dá null com dois diferentes; unsharedWeighedLine precisa de todos.
 */
function printedSizes(description: string): { unit: 'kg' | 'l'; amount: number; count: number }[] {
  // "1.000G" é mil gramas, não um.
  const text = description.toLowerCase().replace(/(\d)[.,](\d{3})(?=\s*(?:g|grs?|gramas?|ml)(?![a-z]))/g, '$1$2');
  // O tamanho pode vir colado a um ponto depois de letra ("SADIA.200G"); um número depois de dígito, com ou sem ponto
  // ou vírgula no meio ("1.234,5KG", "0.5X"), não é tamanho nem contagem. A contagem vem antes ("2X200G", "2 x 200 g",
  // "QJ.MUSS.2X200G", também colada a um ponto depois de letra) ou depois ("200G C/2", "200G.C/2").
  const sizes = [
    ...text.matchAll(
      /(?:(?:(?<![\d.,])|(?<=[^\d\s.,]\.))(\d+)\s*x\s*)?(?<![0-9][.,]?)(\d+(?:[.,]\d+)?)\s*(kg|grs?|gramas?|g|lts?|litros?|l|ml)(?![a-z])(?:\s*\.?\s*(?:x|c\s*\/)\s*(\d+)(?![\d.,a-z]))?/g,
    ),
  ].map((m) => {
    const scale = SIZE_UNITS[m[3]];
    return { unit: scale.unit, amount: Number(m[2].replace(',', '.')) * scale.inBase, count: Number(m[1] ?? m[4] ?? 1) };
  });
  return sizes;
}

/**
 * O tamanho escrito na descrição ("200g", "1,5 kg", "500 ML"), em kg ou litro, e quantas bandejas dele vêm na
 * embalagem ("C/2", "2X200G", "200G X 2": 2; sem nada disso, 1). null sem tamanho ou com dois diferentes. Uma versão
 * curta da regra de src/domain/packageSize.ts (o Deno não importa de src/): mudar uma pede rever a outra.
 */
function printedSize(description: string): { unit: 'kg' | 'l'; amount: number; count: number } | null {
  const sizes = printedSizes(description);
  const [first] = sizes;
  if (!first || !(first.amount > 0)) return null;
  const otherSize = sizes.some((s) => s.unit !== first.unit || s.count !== first.count || Math.abs(s.amount - first.amount) > 1e-9);
  return otherSize ? null : first;
}

/**
 * O preço por kg (ou litro) da linha pesada. Nela o valor do item é o peso
 * vezes o preço por kg; um desconto só o deixa menor. Alguns pedidos imprimem,
 * no lugar do preço por kg, o da bandeja do tamanho que o mercado anuncia
 * ("Queijo Muçarela Fatiado 200g", 0,202 kg × R$ 14,58 = R$ 14,73): R$ 14,58 é
 * o preço dos 200 g, e guardado como preço por kg ele faz a lista contar o kg
 * de queijo por R$ 14,58. Quando o valor passa da conta e o tamanho escrito na
 * descrição a explica (R$ 14,58 ÷ 0,2 kg = R$ 72,90 por kg, e 0,202 kg ×
 * R$ 72,90 dá os R$ 14,73), o preço é o da bandeja sobre o tamanho dela. Sem o
 * tamanho na descrição, ou com uma conta que ele não fecha, o preço lido fica:
 * a diferença pode ser um peso mal lido, e o valor sobre o peso seria um preço
 * errado com cara de certo. Com mais de uma bandeja na embalagem ("QJ MUSS 200G
 * C/2"), o tamanho é o da bandeja ou o do pacote todo, o que fechar a conta.
 */
export function weighedUnitPrice(description: string, quantity: number | null, unit: string, unitPrice: number, total: number): number {
  if ((unit !== 'kg' && unit !== 'l') || quantity == null || !(quantity > 0) || !(unitPrice > 0) || !(total > 0)) return unitPrice;
  const cents = (value: number) => Math.round(value * 100);
  if (cents(total) - cents(lineTotalFromPrinted(quantity, unit, unitPrice)) <= WEIGHED_TOLERANCE_CENTS) return unitPrice;
  const size = printedSize(description);
  if (!size || size.unit !== unit) return unitPrice;
  // Se nenhum dos dois tamanhos fecha a conta, ou se os dois fecham (não há como saber qual), o preço lido fica.
  const amounts = size.count > 1 ? [size.amount, size.amount * size.count] : [size.amount];
  const closing = amounts
    .map((amount) => round(unitPrice / amount, 4))
    .filter((perBase) => Math.abs(cents(lineTotalFromPrinted(quantity, unit, perBase)) - cents(total)) <= WEIGHED_TOLERANCE_CENTS);
  return closing.length === 1 ? closing[0] : unitPrice;
}

/**
 * A linha pesada (kg ou l) que fica na nota, com o preço lido ou corrigido, mas não vai para a leitura do servidor
 * (os preços das outras casas). Com a quantidade e o valor lidos (o 0 é o sem valor), ela fica de fora só se o valor
 * passa de quantidade × preço: a conta não fecha para cima, e o preço pode ser o da bandeja. O preço derivado (o valor
 * sobre a quantidade) fecha a conta por construção, e cleanReceipt não confere essa linha. Com a quantidade ou o valor
 * tirados da conta, ela fica de fora quando a descrição imprime um tamanho na mesma unidade, salvo uma bandeja de
 * exatamente 1 kg ou 1 l (sem "C/2" nem "2X"): não dá para saber se o preço é o da bandeja, do pacote ou do kg.
 */
function unsharedWeighedLine(description: string, unit: string, quantity: number | null, total: number | null, unitPrice: number): boolean {
  if (unit !== 'kg' && unit !== 'l') return false;
  if (quantity != null && quantity > 0 && total != null && total > 0) {
    const cents = (value: number) => Math.round(value * 100);
    return cents(total) - cents(lineTotalFromPrinted(quantity, unit, unitPrice)) > WEIGHED_TOLERANCE_CENTS;
  }
  return printedSizes(description).some((s) => s.unit === unit && (s.count > 1 || Math.abs(s.amount - 1) > 1e-9));
}

/**
 * Normaliza o que veio da IA para o que o banco aceita: chave e CNPJ só com
 * os dígitos verificadores certos (com a chave válida, o CNPJ é o dela), data
 * válida, quantidades positivas, preço unitário coerente e ids de produto que
 * realmente existem na família (alias exato tem prioridade). Valor do item
 * ilegível (null) é a quantidade vezes o preço unitário, quando os dois foram
 * lidos (lineTotalFromPrinted), o total da nota foi lido, nenhuma outra linha
 * ficou sem valor e a soma das linhas não passa do total (mais o
 * arredondamento de cada conta): um desconto do item que não teve onde entrar
 * ou um número mal lido (642 kg, um preço de pacote em gramas) passa do
 * total, e aí nenhuma conta fica. Sem a conta, o valor
 * vira 0, o "sem valor" que a revisão pergunta à pessoa; linha negativa
 * (cancelamento, desconto que a IA pôs como item) fica de fora. Quantidade
 * ilegível sai do total e do preço unitário; sem o preço unitário, a linha
 * fica de fora de `readLines` (nunca compartilha um preço por kg inventado), e
 * a linha pesada que a conta não confere também (unsharedWeighedLine).
 * O item genérico vai limpo (genericName) para a linha da nota, nunca para a
 * leitura do servidor: ele só serve ao casamento com a lista da casa. O código
 * do produto vai pela chave do banco (storeCodeKey) para a linha (o produto que
 * ele já ensinou entra depois, em withStoreCodes); para a leitura do servidor
 * vai só quando é um código de barras de 13 ou 14 dígitos (sharedGtin), nunca
 * o código interno.
 */
export function cleanReceipt(
  extracted: ExtractedReceipt,
  catalogIds: Set<string>,
  aliasMatches: Map<string, string>,
): CleanReceipt {
  const digits = (s: string | null) => (s ?? '').replace(/\D/g, '');
  const readKey = digits(extracted.access_key);
  const accessKey = isValidAccessKey(readKey) ? readKey : null;
  const readCnpj = digits(extracted.cnpj);
  const cnpj = cnpjFromAccessKey(accessKey) ?? (isValidCnpj(readCnpj) ? readCnpj : null);
  const purchasedAt =
    extracted.purchased_at && !Number.isNaN(Date.parse(extracted.purchased_at))
      ? new Date(extracted.purchased_at).toISOString()
      : null;

  const receiptTotal = extracted.total != null && extracted.total >= 0 ? round(extracted.total, 2) : null;
  const items: CleanItem[] = [];
  const readLines: ReadLine[] = [];
  const computed: CleanItem[] = [];
  for (const it of extracted.items) {
    const raw = it.raw_description.trim();
    if (!raw) continue;
    // Zerar a linha negativa faria a revisão pedir o preço de um "CANCELAMENTO".
    if ((it.total_price ?? 0) < 0 || (it.unit_price ?? 0) < 0) continue;
    const fromPrinted = it.total_price == null && receiptTotal != null ? lineTotalFromPrinted(it.quantity, it.unit, it.unit_price) : 0;
    const total = it.total_price == null ? fromPrinted : round(it.total_price, 2);
    const quantity = lineQuantity(it.quantity, it.unit, it.unit_price, total);
    const readPrice = it.unit_price != null && it.unit_price > 0 ? it.unit_price : null;
    const unitPrice =
      readPrice != null ? weighedUnitPrice(raw, it.quantity, it.unit, round(readPrice, 4), total) : round(total / quantity, 4);
    // O rótulo que a IA copiou do print ("Código: 250474") sai até o último ":", como afterLabel faz no QR: um
    // código impresso nunca tem ":". Tirar "COD" do começo sem os dois-pontos estragaria um código como "CODA123".
    const storeCode = storeCodeKey(it.code?.replace(/^.*:/s, ''));
    // Sem preço unitário nem quantidade lidos, o preço é o total sobre 1, que a nota não imprimiu;
    // sem valor nenhum (preço 0), não há o que a leitura guardar; a linha pesada cuja conta não confere, também não
    // (unsharedWeighedLine, só com o preço lido: o derivado fecha a conta por construção). Do código, só o de barras
    // vai para a leitura.
    const shareable = unitPrice > 0 && (readPrice != null || (it.quantity != null && it.quantity > 0));
    if (shareable && (readPrice == null || !unsharedWeighedLine(raw, it.unit, it.quantity, it.total_price, unitPrice))) {
      const gtin = sharedGtin(storeCode);
      readLines.push({ description: raw, unit: it.unit, unit_price: unitPrice, ...(gtin ? { gtin } : {}) });
    }
    const suggested = it.matched_product_id && catalogIds.has(it.matched_product_id) ? it.matched_product_id : null;
    const item: CleanItem = {
      position: items.length,
      raw_description: raw,
      suggested_name: it.normalized_name.trim() || raw,
      suggested_category: it.category,
      generic_name: genericName(it.generic_name),
      store_code: storeCode,
      product_id: aliasMatches.get(raw) ?? suggested,
      quantity,
      unit: it.unit,
      unit_price: unitPrice,
      total_price: total,
    };
    items.push(item);
    if (fromPrinted > 0) computed.push(item);
  }
  // A conferência das contas: a soma de todas as linhas não passa do total da nota; o que passa é desconto que ficou
  // de fora ou número mal lido. Com outra linha ainda sem valor, a soma não confere nada (o valor que falta nela
  // esconderia um desconto perdido), e a revisão pergunta todas.
  if (computed.length && receiptTotal != null) {
    const sumCents = items.reduce((sum, i) => sum + Math.round(i.total_price * 100), 0);
    const unread = items.some((i) => i.total_price === 0 && !computed.includes(i));
    if (unread || sumCents > Math.round(receiptTotal * 100) + SUM_TOLERANCE_CENTS + computed.length) {
      for (const item of computed) item.total_price = 0;
    }
  }

  return {
    // Sem o CPF que a razão social do MEI às vezes traz (_shared/storeNameCpf.ts): nem a loja da casa nem a leitura
    // do servidor o guardam. Só o CPF não é nome.
    storeName: noteStoreName(extracted.store_name),
    cnpj,
    address: extracted.address?.trim() || null,
    purchasedAt,
    accessKey,
    total: receiptTotal,
    items,
    readLines,
  };
}

/**
 * As colunas dos itens que chegaram por migrações recentes: o item genérico
 * (generic_name) e o código do produto na nota (store_code). A função pode ser
 * publicada antes de cada uma.
 */
export const OPTIONAL_ITEM_COLUMNS = ['generic_name', 'store_code'] as const;
export type OptionalItemColumn = (typeof OPTIONAL_ITEM_COLUMNS)[number];

/**
 * A coluna recente que ainda não chegou ao banco (a função publicada antes da
 * migração): o PostgREST recusa a gravação que a traz com PGRST204 ("Could not
 * find the 'store_code' column"), e o Postgres, com 42703. Só vale se a
 * mensagem fala dela, com o nome inteiro (o check "receipt_items_store_code_check"
 * não conta): outra coluna que falte é erro de verdade. null quando não é isso.
 */
export function missingItemColumn(
  error: { code?: string; message?: string } | null | undefined,
  columns: readonly OptionalItemColumn[] = OPTIONAL_ITEM_COLUMNS,
): OptionalItemColumn | null {
  if (!error || (error.code !== 'PGRST204' && error.code !== '42703')) return null;
  const words = (error.message ?? '').split(/[^A-Za-z0-9_]+/);
  return columns.find((column) => words.includes(column)) ?? null;
}

/**
 * Grava os itens da nota com o item genérico e o código e, se o banco ainda não
 * tem uma das colunas, grava de novo sem ela (uma de cada vez: o erro fala de
 * uma só). A nota não se perde por isso: casa com a lista e reconhece os
 * produtos como antes. Qualquer outro erro volta como veio.
 */
export async function insertItems<R extends Partial<Record<OptionalItemColumn, unknown>>, E extends { code?: string; message?: string }>(
  insert: (rows: Partial<R>[]) => PromiseLike<{ error: E | null }>,
  rows: R[],
): Promise<{ error: E | null }> {
  let batch: Partial<R>[] = rows;
  let columns: readonly OptionalItemColumn[] = OPTIONAL_ITEM_COLUMNS;
  for (;;) {
    const result = await insert(batch);
    const missing = missingItemColumn(result.error, columns);
    if (!missing) return result;
    console.warn(`receipt items saved without ${missing}: the column is not in the database yet`);
    columns = columns.filter((column) => column !== missing);
    batch = batch.map(({ [missing]: _dropped, ...row }) => row as Partial<R>);
  }
}

/**
 * Os produtos já aprendidos pelos códigos da nota (match_store_codes), por
 * código. O banco de antes da função (PGRST202, 42883) ou outro erro: nenhum,
 * e a nota fica com o apelido e a sugestão da IA, como antes.
 */
export function storeCodeMatches(
  rows: { code: string; product_id: string }[] | null,
  error: { code?: string; message?: string } | null,
): Map<string, string> {
  if (error) {
    const missing = error.code === 'PGRST202' || error.code === '42883';
    console.warn(missing ? 'match_store_codes is not in the database yet' : `match_store_codes failed: ${error.code ?? 'no code'}`);
    return new Map();
  }
  return new Map((rows ?? []).map((row) => [row.code, row.product_id]));
}

/**
 * O produto que o código da linha já ensinou à casa (do mercado da nota, depois
 * o de barras) vence o apelido e a sugestão da IA: o mercado imprime o mesmo
 * código para o mesmo produto, mesmo quando muda a descrição. O produto é da
 * casa (match_store_codes só vê a dela) e não precisa estar no catálogo que a
 * IA viu. A linha sem código, ou com um que a casa ainda não aprendeu, fica
 * como estava.
 */
export function withStoreCodes(items: CleanItem[], matches: ReadonlyMap<string, string>): CleanItem[] {
  return items.map((item) => {
    const learned = item.store_code ? matches.get(item.store_code) : undefined;
    return learned ? { ...item, product_id: learned } : item;
  });
}

/** Os códigos das linhas, sem repetir: o que se pergunta a match_store_codes. */
export function itemStoreCodes(items: CleanItem[]): string[] {
  return [...new Set(items.flatMap((item) => (item.store_code ? [item.store_code] : [])))];
}

/**
 * Mesmo nome de loja, sem diferença de caixa nem espaços nas pontas. A
 * comparação é feita aqui, e não num ILIKE: o nome lido da nota pode trazer
 * "%", "_" ou "*" (que o PostgREST trata como curinga) e casar com qualquer loja.
 */
export const sameStoreName = (a: string, b: string) => a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR');

/**
 * A loja com este nome: o dela ou, quando a casa a renomeou, o impresso na nota (stores.printed_name). Assim a
 * nota seguinte da loja renomeada vai para ela, em vez de criar outra com o nome da nota.
 */
export function storeWithName<S extends { name: string; printed_name?: string | null }>(stores: readonly S[], name: string): S | undefined {
  return stores.find((s) => sameStoreName(s.name, name) || (s.printed_name != null && sameStoreName(s.printed_name, name)));
}

/**
 * A coluna ainda não chegou ao banco (a função publicada antes da migração): 42703 numa leitura, PGRST204 numa
 * gravação, com o nome inteiro dela na mensagem. Outra coluna que falte é erro de verdade.
 */
export function isMissingColumn(error: { code?: string; message?: string } | null | undefined, column: string): boolean {
  if (!error || (error.code !== 'PGRST204' && error.code !== '42703')) return false;
  return (error.message ?? '').split(/[^A-Za-z0-9_]+/).includes(column);
}
