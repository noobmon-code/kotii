// "Mesmo item": a lista diz "Leite" e a nota traz "LEITE UHT PARMALAT CX". A
// marca, a embalagem e o tamanho não mudam o item; o tipo e o sabor mudam
// (integral não é desnatado, Coca não é Guaraná, batata doce não é batata).
// Cada nome vira um item (`itemIdentity`) com o vocabulário dos desenhos
// (domain/itemArt), separando aqui o que lá divide um desenho só ("margarina"
// e "manteiga", "peito de peru" e "presunto"), mais alguns itens sem desenho
// (salsa, cebolinha, papel toalha…). Serve à revisão da nota (que item da
// lista a compra cumpriu, em domain/listLinks) e à despensa (a mesma compra
// pelo carrinho e pela nota, em domain/cartPantry).

import { categoryGroup, isHouseArt, ITEM_ART_EXCEPTIONS, ITEM_ART_RULES } from './itemArt';
import { compileTerms, firstMention, firstProductTerm, isConnector, productTerms, termRegex, termText, wordForms } from './itemTerms';
import { LOOSE_UNITS, OTHER_THING, PACKAGING, singular, SPELLINGS } from './nameWords';
import { packageSize, samePackageSize } from './packageSize';

// ---------------------------------------------------------------------------
// Abreviações e outros nomes

// Trechos de nota fiscal e nomes regionais, por extenso. Casam palavras inteiras do texto de termText, na ordem
// (o mais longo antes). Não é para cobrir toda abreviação: só as comuns e sem outra leitura ("SAB" pode ser sabão
// ou sabonete, "COND" pode ser condensado ou condicionador: ficam de fora sozinhas).
// Nomes regionais do mesmo item: valem no casamento, mas o nome sugerido fica como a casa fala ("Pão de caixa").
const REGIONAL_NAMES: readonly (readonly [string, string])[] = [
  ['pao de caixa', 'pao de forma'],
  ['pao caixa', 'pao de forma'],
  ['pao de sal', 'pao frances'],
  ['pao carioquinha', 'pao frances'],
  ['cacetinho', 'pao frances'],
  ['jerimum', 'abobora'],
  ['salsinha', 'salsa'],
  ['lava loucas', 'detergente'],
  ['lava louca', 'detergente'],
];
const SPELLED_OUT: readonly (readonly [string, string])[] = [
  ...REGIONAL_NAMES,
  // Abreviações de NFC-e.
  ['refrig', 'refrigerante'],
  ['refri', 'refrigerante'],
  ['lte cond', 'leite condensado'],
  ['leite cond', 'leite condensado'],
  ['condens', 'condensado'],
  ['lt longa vida', 'leite longa vida'],
  ['lte', 'leite'],
  // Só depois de leite: sozinho, "FERM" é fermento.
  ['leite ferm', 'leite fermentado'],
  ['leite ferment', 'leite fermentado'],
  ['cr leite', 'creme de leite'],
  ['cr dental', 'creme dental'],
  ['cr dent', 'creme dental'],
  ['sab po', 'sabao em po'],
  ['sab barra', 'sabao em barra'],
  ['lava roup', 'lava roupas'],
  ['lava roupa', 'lava roupas'],
  ['papel hig', 'papel higienico'],
  ['pap hig', 'papel higienico'],
  ['papel toal', 'papel toalha'],
  ['pap toalha', 'papel toalha'],
  ['ag sanit', 'agua sanitaria'],
  ['agua sanit', 'agua sanitaria'],
  ['esc dental', 'escova dental'],
  ['esc dent', 'escova dental'],
  ['esp barb', 'espuma de barbear'],
  ['espuma barb', 'espuma de barbear'],
  ['gel barb', 'gel de barbear'],
  ['liq', 'liquido'],
  ['det', 'detergente'],
  ['deterg', 'detergente'],
  ['amac', 'amaciante'],
  ['desinf', 'desinfetante'],
  ['iog', 'iogurte'],
  ['marg', 'margarina'],
  ['margar', 'margarina'],
  ['mant', 'manteiga'],
  ['req', 'requeijao'],
  // Logo depois do requeijão, "LT" é o light; em outro lugar, é litro.
  ['requeijao lt', 'requeijao light'],
  ['requeijao crem lt', 'requeijao cremoso light'],
  ['requeijao cremoso lt', 'requeijao cremoso light'],
  ['qj', 'queijo'],
  ['qjo', 'queijo'],
  ['muss', 'mussarela'],
  ['bisc', 'biscoito'],
  ['rech', 'recheado'],
  ['achoc', 'achocolatado'],
  ['choc', 'chocolate'],
  ['frg', 'frango'],
  ['fgo', 'frango'],
  ['sobrec', 'sobrecoxa'],
  ['bov', 'bovina'],
  ['resf', 'resfriado'],
  ['cong', 'congelado'],
  ['pres', 'presunto'],
  ['mort', 'mortadela'],
  ['ling', 'linguica'],
  ['feij', 'feijao'],
  ['mac', 'macarrao'],
  ['espag', 'espaguete'],
  ['inst', 'instantaneo'],
  ['far', 'farinha'],
  ['acuc', 'acucar'],
  ['caf', 'cafe'],
  ['torr', 'torrado'],
  ['moid', 'moido'],
  // Antes do "DESN" sozinho: "SEMI DESN" é o semidesnatado, e não o desnatado.
  ['semi desn', 'semidesnatado'],
  ['semi desnatado', 'semidesnatado'],
  ['desn', 'desnatado'],
  ['semidesn', 'semidesnatado'],
  ['int', 'integral'],
  ['integ', 'integral'],
  ['cerv', 'cerveja'],
  ['desod', 'desodorante'],
  ['shamp', 'shampoo'],
  ['esponj', 'esponja'],
  ['espo', 'esponja'],
  ['sabon', 'sabonete'],
  ['s acucar', 'sem acucar'],
  // No começo do nome e antes do tipo do leite (já por extenso, acima), "LT" é o leite ("LT INTEG PIRAC 1L"); em
  // outro lugar, é litro, lata ou light ("PAO FORMA LT INTEG" não é leite). "^": só no começo.
  ['^lt integral', 'leite integral'],
  ['^lt desnatado', 'leite desnatado'],
  ['^lt semidesnatado', 'leite semidesnatado'],
  ['^lt uht', 'leite uht'],
  // A mesma palavra em outra grafia ("MOZARELA" é a mussarela): a lista de nameWords, a mesma dos nomes parecidos.
  ...Object.entries(SPELLINGS),
];
const SPELLED_OUT_WORDS = SPELLED_OUT.map(([from, to], at) => ({
  from: from.replace(/^\^/, '').split(' '),
  to: to.split(' '),
  atStart: from.startsWith('^'),
  regional: at < REGIONAL_NAMES.length,
}));

/**
 * Uma palavra do texto e as palavras do texto original (de termText) de onde ela veio, da primeira à última:
 * "lt integ" vira "leite" e "integral", as duas de [0, 1]. Quem escreve o nome por extenso sabe o que trocar.
 */
export interface SpelledWord {
  word: string;
  from: readonly [first: number, last: number];
}

/** As palavras de termText, cada uma de si mesma. */
export function termWords(name: string): SpelledWord[] {
  const text = termText(name);
  return text ? text.split(' ').map((word, at) => ({ word, from: [at, at] })) : [];
}

/**
 * As abreviações e os nomes regionais por extenso, na ordem da tabela, palavra por palavra (como em spelledOut).
 * `regional: false`: só as abreviações (o nome sugerido não troca o nome que a casa usa).
 */
export function spellOut(words: readonly SpelledWord[], { regional = true }: { regional?: boolean } = {}): SpelledWord[] {
  let current = [...words];
  for (const { from, to, atStart, regional: isRegional } of SPELLED_OUT_WORDS) {
    if (isRegional && !regional) continue;
    if (!current.some(({ word }) => word === from[0])) continue;
    const next: SpelledWord[] = [];
    let at = 0;
    while (at < current.length) {
      if ((!atStart || at === 0) && from.every((word, k) => current[at + k]?.word === word)) {
        const span = [current[at].from[0], current[at + from.length - 1].from[1]] as const;
        next.push(...to.map((word) => ({ word, from: span })));
        at += from.length;
      } else next.push(current[at++]);
    }
    current = next;
  }
  return current;
}

/** O nome sem acento, só com letras e números, e com as abreviações e os nomes regionais por extenso. */
export function spelledOut(name: string): string {
  return spellOut(termWords(name))
    .map(({ word }) => word)
    .join(' ');
}

/**
 * As palavras que, no começo do texto (termText), spelledOut pode trocar por uma destas ("esc" de "esc dent" vira
 * "escova"), com as próprias. Só lê a tabela (não muda o vocabulário): diz à leitura do servidor dos prazos de troca
 * (domain/longCycle) que primeiras palavras pedir. A mais (os nomes regionais, as correntes fechadas): uma palavra a
 * mais só traz mais linhas, que o app lê e filtra.
 */
export function spelledOutFirstWords(words: Iterable<string>): string[] {
  const found = new Set(words);
  for (let grew = true; grew; ) {
    grew = false;
    for (const { from, to } of SPELLED_OUT_WORDS) {
      if (found.has(to[0]) && !found.has(from[0])) {
        found.add(from[0]);
        grew = true;
      }
    }
  }
  return [...found].sort();
}

// ---------------------------------------------------------------------------
// O vocabulário

type Group = 'casa' | 'comida' | 'pet';

// O termo dos desenhos que aqui é outro item; os outros termos ficam com a chave do desenho.
const ART_TERM_KEYS: Readonly<Record<string, string>> = {
  'extrato de tomate': 'extrato_tomate',
  'polpa de tomate': 'polpa_tomate',
  sassami: 'sassami',
  'pao integral': 'pao_forma',
  bisnaguinha: 'bisnaguinha',
  'pao de hamburguer': 'pao_hamburguer',
  baguete: 'baguete',
  pao: 'pao',
  paes: 'pao',
  'sabao em po': 'sabao',
  'sabao liquido': 'sabao',
  'lava roupas': 'sabao',
  sabao: 'sabao',
  lima: 'lima',
  rucula: 'rucula',
  'couve flor': 'couve_flor',
  couve: 'couve',
  salsicha: 'salsicha',
  coxa: 'coxa',
  sobrecoxa: 'sobrecoxa',
  galeto: 'galeto',
  bife: 'carne',
  'bombom de alcatra': 'alcatra',
  'bombom de picanha': 'picanha',
  'bombom de contrafile': 'contrafile',
  'file mignon': 'file_mignon',
  tilapia: 'tilapia',
  salmao: 'salmao',
  merluza: 'merluza',
  pescada: 'pescada',
  bacalhau: 'bacalhau',
  camaroes: 'camarao',
  sardinha: 'sardinha',
  'cream cheese': 'cream_cheese',
  'bebida lactea': 'bebida_lactea',
  margarina: 'margarina',
  mucarela: 'mussarela',
  mussarela: 'mussarela',
  parmesao: 'parmesao',
  rosca: 'rosca',
  'peito de peru': 'peito_peru',
  mortadela: 'mortadela',
  salame: 'salame',
  espaguete: 'espaguete',
  penne: 'penne',
  talharim: 'talharim',
  fuba: 'fuba',
  'amido de milho': 'amido_milho',
  adocante: 'adocante',
  bombom: 'bombom',
  achocolatado: 'achocolatado',
  cookie: 'biscoito',
  'cream cracker': 'biscoito',
  'palha de aco': 'palha_aco',
  condicionador: 'condicionador',
  aveia: 'aveia',
  granola: 'granola',
  mostarda: 'mostarda',
  alvejante: 'alvejante',
  cloro: 'cloro',
  picole: 'picole',
  limoes: 'limao',
};
// Os cortes de carne viram cada um o seu item, da família "carne".
const MEAT_CUTS = [
  'patinho', 'alcatra', 'contrafile', 'picanha', 'acem', 'costela', 'maminha', 'fraldinha', 'musculo', 'coxao', 'lagarto',
  'cupim', 'bisteca', 'lombo', 'pernil', 'figado',
];

type Def = readonly [key: string, terms: readonly string[], group?: Group];

// Antes dos desenhos: no mesmo lugar, vencem ("batata palha" não é batata; "carne seca" não é a carne fresca).
const FIRST: readonly Def[] = [
  ...ITEM_ART_EXCEPTIONS.map((term): Def => [term.replace(/ (?:de |da |do )?/g, '_'), [term]]),
  ['filtro_cafe', ['filtro de papel']],
  ['ovo_codorna', ['ovo de codorna']],
  ['ovo_pascoa', ['ovo de pascoa']],
  ['barra_cereal', ['barra de cereal']],
  ['carne_seca', ['carne seca', 'carne de sol', 'charque']],
  ['mandioquinha', ['batata baroa', 'batata salsa', 'mandioquinha']],
  // O item pronto ou processado que começa pelo nome de outro ("Leite achocolatado", "Molho de pizza", "Pão de mel").
  ['leite_achocolatado', ['leite achocolatado', 'leite com chocolate', 'leite c chocolate']],
  ['molho_pizza', ['molho de pizza']],
  ['pao_mel', ['pao de mel']],
  ['feijao_tropeiro', ['feijao tropeiro']],
  ['tomate_pelado', ['tomate pelado']],
  ['batata_frita', ['batata pre frita', 'batata palito']],
  ['batata_chips', ['batata ruffles', 'batata pringles', 'batata lays', 'ruffles', 'pringles']],
  ['papel_toalha', ['papel toalha', 'toalha de papel'], 'casa'],
  ['papel_aluminio', ['papel aluminio'], 'casa'],
  ['filme_plastico', ['papel filme', 'filme plastico'], 'casa'],
];
// Depois dos desenhos: itens sem desenho próprio.
const LAST: readonly Def[] = [
  ['salsa', ['salsa']],
  ['cebolinha', ['cebolinha']],
  ['coentro', ['coentro']],
  ['cheiro_verde', ['cheiro verde']],
  ['manjericao', ['manjericao']],
  ['hortela', ['hortela']],
  ['polpa_fruta', ['polpa de fruta', 'polpa']],
  ['margarina', ['creme vegetal']],
  ['ricota', ['ricota']],
  ['cheddar', ['cheddar']],
  ['provolone', ['provolone']],
  ['gorgonzola', ['gorgonzola']],
  ['cottage', ['cottage']],
  ['azeite', ['azeite']],
  ['vinagre', ['vinagre']],
  ['tempero', ['tempero']],
  ['fermento', ['fermento']],
  ['gelatina', ['gelatina']],
  ['tapioca', ['tapioca']],
  ['cuscuz', ['cuscuz', 'flocao', 'flocos de milho']],
  ['abobora', ['abobora']],
  ['chuchu', ['chuchu']],
  ['quiabo', ['quiabo']],
  ['berinjela', ['berinjela']],
  ['inhame', ['inhame']],
  ['goiaba', ['goiaba']],
  ['maracuja', ['maracuja']],
  ['kiwi', ['kiwi']],
  ['pera', ['pera']],
  ['coco', ['coco']],
  ['vinho', ['vinho']],
  ['pipoca', ['pipoca']],
  ['salgadinho', ['salgadinho']],
  ['torrada', ['torrada']],
  ['guardanapo', ['guardanapo'], 'casa'],
  ['luva', ['luva'], 'casa'],
  // Antes do aparelho: a espuma e o pós-barba não são a lâmina ("ESPUMA DE BARBEAR GILETE").
  ['espuma_barbear', ['espuma de barbear', 'gel de barbear', 'creme de barbear'], 'casa'],
  ['pos_barba', ['pos barba', 'pos barbear'], 'casa'],
  // "Gilete" (assim, com um L) é o nome comum da lâmina, o que a lista diz; o "GILLETTE" da nota é a marca, que
  // também faz espuma e desodorante, e fica para o item genérico da leitura por foto. Com outro produto de barbear
  // no nome ("ESPUMA GILETE", "Gel gilete"), "gilete" é a marca (GILETE_IS_BRAND, em identify).
  ['barbear', ['aparelho de barbear', 'barbeador', 'lamina de barbear', 'gilete'], 'casa'],
  ['limpador', ['limpador', 'multiuso'], 'casa'],
  ['desinfetante', ['desinfetante'], 'casa'],
  ['absorvente', ['absorvente', 'protetor diario'], 'casa'],
  ['fralda', ['fralda'], 'casa'],
  ['lenco_umedecido', ['lenco umedecido'], 'casa'],
  ['racao', ['racao'], 'pet'],
];

const DEFS: readonly Def[] = [
  ...FIRST,
  ...ITEM_ART_RULES.flatMap(([artKey, terms]) =>
    terms.map((term): Def => [ART_TERM_KEYS[term] ?? (MEAT_CUTS.includes(term) ? term : artKey), [term], isHouseArt(artKey) ? 'casa' : 'comida']),
  ),
  ...LAST,
];
const COMPILED = compileTerms(DEFS.map(([key, terms]) => [key, terms] as const));
const GROUPS = new Map<string, Group>(DEFS.map(([key, , group]) => [key, group ?? 'comida']));

// Famílias: o nome genérico da lista ("Carne", "Frango", "Queijo") e um corte
// ou uma variedade dela na nota ("Bombom da Alcatra", "Filé de peito",
// "Mussarela") podem ser a mesma compra, mas não com certeza: só sugestão.
// `context`: palavras que só dizem a parte junto do nome da família ("queijo
// prato", "asa de frango"), não sozinhas.
const FAMILIES: Readonly<Record<string, { members: readonly string[]; context?: Readonly<Record<string, readonly string[]>> }>> = {
  carne: { members: [...MEAT_CUTS, 'file_mignon', 'carne_seca'], context: { paleta: ['paleta'] } },
  frango: {
    members: ['peito_frango', 'sassami', 'coxa', 'sobrecoxa', 'galeto'],
    context: { peito_frango: ['peito', 'file de peito'], asa: ['asa', 'asinha'], coracao: ['coracao'], moela: ['moela'] },
  },
  peixe: { members: ['tilapia', 'salmao', 'merluza', 'pescada', 'bacalhau'], context: { cacao: ['cacao'], pintado: ['pintado'] } },
  queijo: {
    members: ['mussarela', 'parmesao', 'ricota', 'cheddar', 'provolone', 'gorgonzola', 'cottage'],
    context: { prato: ['prato'], coalho: ['coalho'], minas: ['minas'], reino: ['reino'], brie: ['brie'] },
  },
  pao: { members: ['pao_frances', 'pao_forma', 'pao_hamburguer', 'baguete', 'bisnaguinha'] },
  macarrao: { members: ['espaguete', 'penne', 'talharim'], context: { parafuso: ['parafuso'], fusilli: ['fusilli'], lasanha: ['lasanha'] } },
  chocolate: { members: ['bombom'] },
};
const FAMILY_OF = new Map<string, string>();
for (const [head, { members, context }] of Object.entries(FAMILIES)) {
  FAMILY_OF.set(head, head);
  for (const member of [...members, ...Object.keys(context ?? {})]) FAMILY_OF.set(member, head);
}
// Onde cada parte da família aparece no nome, sabor ou não ("Bife de lagarto", "Carne moída de patinho").
const MEMBER_TERMS = new Map<string, { key: string; re: RegExp }[]>(
  Object.entries(FAMILIES).map(([head, { members, context }]) => [
    head,
    [
      ...DEFS.filter(([key]) => members.includes(key)).flatMap(([key, terms]) => terms.map((term) => ({ key, re: termRegex(term) }))),
      ...Object.entries(context ?? {}).flatMap(([key, terms]) => terms.map((term) => ({ key, re: termRegex(term) }))),
    ],
  ]),
);

// ---------------------------------------------------------------------------
// Tipo, sabor e versão

interface KindDimension {
  /** Os itens (ou famílias) em que o tipo vale; "*": todos. */
  keys: readonly string[] | '*';
  values: Readonly<Record<string, readonly string[]>>;
  /**
   * Valores que fazem outra versão do item: dito só na nota, o item da lista genérico fica em dúvida ("Coca" e
   * "COCA ZERO"); pedido pela lista e calado na nota, é outra coisa, porque a nota calada é a versão comum ("Coca
   * zero" e "COCA COLA 2L", "Leite sem lactose" e "LEITE UHT").
   */
  strict?: readonly string[];
  /** A nota calada não diz qual é ("LAVA ROUPAS" pode ser o sabão em pó ou o líquido): o tipo pedido fica em dúvida. */
  silenceSaysNothing?: boolean;
  /** O que a nota quer dizer quando não diz o tipo: café é em pó, água é sem gás. */
  lineDefault?: string;
  /** Variedades da mesma fruta ou verdura ("Banana prata" e "BANANA NANICA"): se não batem, pode ser, mas não com certeza. */
  soft?: boolean;
  /**
   * A forma do item (o café em pó, solúvel, em cápsula ou em grão; o sabão em pó ou líquido): na base aberta de preços
   * (domain/openPrices), a descrição que diz uma forma que a lista não diz, e que não é a de quando a nota cala, fica
   * de fora (addsForm). Não muda o "mesmo item" da revisão da nota.
   */
  form?: boolean;
  /**
   * Valores que são a marca, não um tipo de qualquer marca (a Coca, a Pepsi do refrigerante): a chave com um deles já diz
   * a marca, e toda descrição com essa chave é dela (keyNamesBrand). Não muda o "mesmo item".
   */
  brands?: readonly string[];
  /**
   * Palavras de um valor que são uma marca, num tipo de qualquer marca: o Kuat é um guaraná, a Sukita uma laranja e o
   * Sprite um limão, e a chave ("i:refrigerante|4=guarana") não diz a marca; mas no nome de um produto da casa a
   * palavra é a marca dele (brandHead, em domain/cheaperBrand: a descrição da base aberta com "KUAT" é da própria
   * casa, não "outra marca"). Não muda o "mesmo item" nem a chave.
   */
  brandTerms?: readonly string[];
  /**
   * Valores que só dizem como o mesmo alimento vem (a muçarela fatiada ou em peça): para as faixas de compras
   * ("Acho que acabou", "Comprados recentemente"), comprar um é comprar o item (stockKey). Não muda o "mesmo item".
   */
  sameStock?: readonly string[];
}

const FLAVORS: Readonly<Record<string, readonly string[]>> = {
  natural: ['natural'],
  morango: ['morango'],
  uva: ['uva'],
  laranja: ['laranja'],
  limao: ['limao'],
  maracuja: ['maracuja'],
  abacaxi: ['abacaxi'],
  manga: ['manga'],
  pessego: ['pessego'],
  goiaba: ['goiaba'],
  caju: ['caju'],
  acerola: ['acerola'],
  banana: ['banana'],
  maca: ['maca'],
  coco: ['coco'],
  chocolate: ['chocolate'],
  baunilha: ['baunilha'],
  ameixa: ['ameixa'],
  frutas_vermelhas: ['frutas vermelhas'],
  creme: ['creme'],
  flocos: ['flocos'],
  napolitano: ['napolitano'],
};

// A ordem conta: o que uma dimensão leu sai do texto para as seguintes ("zero lactose" não é "zero" açúcar).
const KINDS: readonly KindDimension[] = [
  {
    keys: ['leite', 'iogurte', 'bebida_lactea', 'queijo', 'requeijao', 'manteiga', 'creme_leite', 'leite_condensado', 'leite+po', 'doce_leite', 'cream_cheese'],
    // Como a nota escreve: "S/LACTOSE", "ZERO LAC", "ZERO LACT", "0 LACT", "LAC FREE".
    values: {
      sem_lactose: [
        'sem lactose', 'zero lactose', 'lactose free', 'lactose zero', 's lactose', '0 lactose', 'sem lac', 's lac', 'zero lac',
        'lac free', 'sem lact', 's lact', 'zero lact', '0 lact', 'lact free',
      ],
    },
    strict: ['sem_lactose'],
  },
  {
    keys: ['cerveja'],
    // Na cerveja, "zero" é sem álcool ("BRAHMA ZERO", "HEINEKEN 0,0"); lido aqui, sai do texto antes do zero açúcar.
    values: { sem_alcool: ['sem alcool', 'zero alcool', 's alcool', 'sem alc', 's alc', 'zero', '0 0'] },
    strict: ['sem_alcool'],
  },
  {
    keys: ['leite', 'iogurte', 'leite+po'],
    // "INT" já vem por extenso (spelledOut); "INTEG" é o integral também.
    values: { integral: ['integral', 'integ'], desnatado: ['desnatado'], semidesnatado: ['semidesnatado', 'semi desnatado'] },
  },
  {
    keys: '*',
    values: { zero: ['zero', 'zr', 'sem acucar', 'zero acucar', 'diet'], light: ['light', 'lite'], normal: ['original'] },
    strict: ['zero', 'light'],
  },
  {
    keys: ['refrigerante'],
    values: {
      coca: ['coca', 'coca cola'],
      guarana: ['guarana', 'kuat'],
      pepsi: ['pepsi'],
      // A marca, à parte do sabor: há Fanta de laranja, de uva, de guaraná.
      fanta: ['fanta'],
      schweppes: ['schweppes'],
      laranja: ['laranja', 'sukita'],
      uva: ['uva'],
      limao: ['limao', 'sprite', 'soda limonada'],
      tonica: ['tonica'],
    },
    brands: ['coca', 'pepsi', 'fanta', 'schweppes'],
    brandTerms: ['kuat', 'sukita', 'sprite'],
  },
  { keys: ['suco', 'iogurte', 'bebida_lactea', 'biscoito', 'sorvete', 'picole', 'bolo', 'gelatina'], values: FLAVORS },
  // O biscoito que a lista diz: o recheado não é o de maisena. Um "Biscoito" só, sem tipo, é qualquer um.
  {
    keys: ['biscoito'],
    values: {
      recheado: ['recheado'],
      maisena: ['maisena', 'maizena'],
      salgado: ['cream cracker', 'agua e sal', 'agua sal'],
      wafer: ['wafer'],
      rosquinha: ['rosquinha'],
      polvilho: ['polvilho'],
      amanteigado: ['amanteigado'],
    },
  },
  // O nome sozinho é o de pó ("Achocolatado" e "ACHOC PO NESCAU"). O líquido é outra versão: dito só na nota
  // ("ACHOC LIQ TODDYNHO" para "Achocolatado"), pode ser, mas não com certeza; pedido pela lista, a nota calada é o pó.
  { keys: ['achocolatado', 'gelatina', 'fermento'], values: { po: ['po'], liquido: ['liquido'] }, strict: ['liquido'], lineDefault: 'po', form: true },
  // "Suco" é o pronto; o de pó pode ser, mas não com certeza ("SUCO TANG" não diz).
  { keys: ['suco'], values: { po: ['po'] }, strict: ['po'], silenceSaysNothing: true, form: true },
  { keys: ['iogurte', 'bebida_lactea'], values: { grego: ['grego'] }, strict: ['grego'] },
  {
    keys: ['feijao'],
    values: {
      carioca: ['carioca', 'carioquinha'],
      preto: ['preto'],
      branco: ['branco'],
      fradinho: ['fradinho'],
      verde: ['verde'],
      macassar: ['macassar', 'macacar', 'corda'],
      jalo: ['jalo'],
      rajado: ['rajado'],
      vermelho: ['vermelho'],
      bolinha: ['bolinha'],
    },
  },
  {
    keys: ['arroz'],
    values: {
      integral: ['integral', 'integ'],
      parboilizado: ['parboilizado', 'parbolizado', 'parboil', 'parbo', 'parb'],
      arboreo: ['arboreo', 'risoto'],
      japones: ['japones', 'gohan', 'sushi'],
      negro: ['negro', 'preto', 'selvagem'],
      sete_graos: ['7 graos', 'sete graos'],
    },
    strict: ['integral', 'parboilizado', 'arboreo', 'japones', 'negro', 'sete_graos'],
  },
  { keys: ['pao', 'macarrao', 'biscoito', 'farinha', 'torrada'], values: { integral: ['integral', 'integ'] }, strict: ['integral'] },
  {
    keys: ['farinha'],
    values: { trigo: ['trigo'], mandioca: ['mandioca'], milho: ['milho'], rosca: ['rosca'], aveia: ['aveia'], arroz: ['arroz'], panko: ['panko'] },
  },
  {
    keys: ['acucar'],
    // Só aqui "MASC" é mascavo (no desodorante, é masculino).
    values: {
      refinado: ['refinado', 'ref'],
      cristal: ['cristal'],
      mascavo: ['mascavo', 'masc'],
      demerara: ['demerara', 'demer'],
      confeiteiro: ['confeiteiro', 'confeit'],
    },
    strict: ['mascavo', 'demerara', 'confeiteiro'],
  },
  { keys: ['sal'], values: { grosso: ['grosso'], refinado: ['refinado'], rosa: ['rosa', 'himalaia'], marinho: ['marinho'] }, strict: ['grosso', 'rosa'] },
  {
    keys: ['cafe'],
    values: {
      po: ['po', 'moido'],
      capsula: ['capsula', 'caps', 'dolce gusto', 'nespresso'],
      soluvel: ['soluvel', 'instantaneo'],
      grao: ['grao', 'graos'],
    },
    lineDefault: 'po',
    form: true,
  },
  { keys: ['cafe'], values: { descafeinado: ['descafeinado'] }, strict: ['descafeinado'] },
  // À parte do pó e da cápsula: há cápsula de café com leite.
  { keys: ['cafe'], values: { com_leite: ['com leite', 'c leite'] }, strict: ['com_leite'] },
  {
    keys: ['sabao'],
    values: { po: ['po'], liquido: ['liquido'], barra: ['barra'], pasta: ['pasta'] },
    strict: ['po', 'liquido', 'barra', 'pasta'],
    silenceSaysNothing: true,
    form: true,
  },
  { keys: ['sabonete'], values: { intimo: ['intimo'], liquido: ['liquido'], barra: ['barra'], infantil: ['infantil'] }, strict: ['intimo'] },
  {
    keys: ['oleo'],
    values: { soja: ['soja'], girassol: ['girassol'], milho: ['milho'], canola: ['canola'], algodao: ['algodao'], vegetal: ['vegetal'], coco: ['coco'] },
    strict: ['coco'],
  },
  {
    keys: ['agua'],
    values: { com_gas: ['com gas', 'c gas', 'gaseificada', 'gaseific', 'gaseif'], sem_gas: ['sem gas', 's gas'] },
    strict: ['com_gas'],
    lineDefault: 'sem_gas',
  },
  { keys: ['ovos'], values: { caipira: ['caipira'], branco: ['branco'], vermelho: ['vermelho'] } },
  {
    keys: ['carne'],
    values: { moida: ['moida', 'moido'], bife: ['bife'], cubos: ['cubos', 'picadinho'], iscas: ['iscas', 'tiras'], peca: ['peca'] },
  },
  { keys: ['carne'], values: { bovina: ['bovina', 'bovino', 'boi'], suina: ['suina', 'suino', 'porco'] } },
  // A muçarela fatiada e a em peça são a mesma compra para as faixas (decisão do dono, 2026-12-07: "comprei muçarela
  // ontem e ele diz que não compro há 56 dias"); a ralada (o parmesão do macarrão) é outra.
  {
    keys: ['queijo', 'presunto', 'peito_peru', 'mortadela', 'salame'],
    values: { ralado: ['ralado', 'ralada'], fatiado: ['fatiado', 'fatiada', 'fatias', 'fat'], peca: ['peca'] },
    sameStock: ['fatiado', 'peca'],
  },
  { keys: ['tomate'], values: { cereja: ['cereja', 'grape'], italiano: ['italiano'] }, strict: ['cereja'] },
  // O sabor do tempero pronto: "TEMPERO ALHO E SAL" é tempero, e não alho.
  { keys: ['tempero'], values: { alho_sal: ['alho e sal', 'alho'], baiano: ['baiano'], completo: ['completo'] } },
  // "BATATA INGLES KG" é a batata comum, e a nota calada também.
  {
    keys: ['batata'],
    values: { inglesa: ['inglesa', 'ingles'], asterix: ['asterix'], monalisa: ['monalisa'], bolinha: ['bolinha'] },
    soft: true,
    lineDefault: 'inglesa',
  },
  { keys: ['banana'], values: { prata: ['prata'], nanica: ['nanica', 'dagua'], maca: ['maca'], terra: ['terra'], ouro: ['ouro'] }, soft: true },
  { keys: ['laranja'], values: { pera: ['pera'], lima: ['lima'], bahia: ['bahia'], seleta: ['seleta'] }, soft: true },
  { keys: ['limao'], values: { tahiti: ['tahiti', 'taiti'], siciliano: ['siciliano'], galego: ['galego'], cravo: ['cravo'] }, soft: true },
  { keys: ['maca'], values: { fuji: ['fuji'], gala: ['gala'], verde: ['verde'] }, soft: true },
  { keys: ['uva'], values: { verde: ['verde', 'italia', 'thompson'], roxa: ['roxa', 'preta', 'niagara', 'rubi', 'crimson', 'vitoria'] }, soft: true },
  { keys: ['mexerica'], values: { murcote: ['murcote', 'murkot', 'murcott'], ponkan: ['ponkan'] }, soft: true },
  { keys: ['alface'], values: { americana: ['americana'], crespa: ['crespa'], lisa: ['lisa'], roxa: ['roxa'], romana: ['romana'] }, soft: true },
  { keys: ['cebola'], values: { roxa: ['roxa'], branca: ['branca'] }, soft: true },
  { keys: ['pimentao'], values: { verde: ['verde'], vermelho: ['vermelho'], amarelo: ['amarelo'] }, soft: true },
  { keys: ['milho'], values: { verde: ['verde'], pipoca: ['pipoca'], canjica: ['canjica'] } },
  // No fim: a chave do item genérico (domain/genericItem) guarda o lugar de cada tipo aqui. O tipo que muda a compra
  // e que a lista sem marca não pode tirar do nome: a calabresa da feijoada não é a toscana do churrasco.
  { keys: ['linguica'], values: { calabresa: ['calabresa', 'calabreza'], toscana: ['toscana'], paio: ['paio'], cuiabana: ['cuiabana'] } },
  { keys: ['minas'], values: { frescal: ['frescal'], padrao: ['padrao'], meia_cura: ['meia cura'] } },
  {
    keys: ['pizza'],
    values: {
      calabresa: ['calabresa', 'calabreza'],
      portuguesa: ['portuguesa'],
      margherita: ['margherita', 'marguerita', 'margarita'],
      pepperoni: ['pepperoni', 'peperoni'],
      napolitana: ['napolitana'],
    },
  },
  { keys: ['shampoo'], values: { anticaspa: ['anticaspa', 'anti caspa'] } },
  {
    keys: ['desodorante'],
    values: { aerosol: ['aerosol', 'aerossol', 'aero', 'spray'], roll_on: ['roll on', 'rollon'], creme: ['creme'], bastao: ['bastao', 'stick'] },
  },
];
const COMPILED_KINDS = KINDS.map((dimension) => ({
  ...dimension,
  values: Object.entries(dimension.values).map(([value, terms]) => ({ value, res: terms.map(termRegex) })),
}));

// ---------------------------------------------------------------------------
// O que as regras fixas já sabem (para as abreviações aprendidas, em domain/learnedAbbreviations)

// Palavras inteiras: os nomes dos itens, o que a tabela escreve por extenso e o nome de cada tipo.
const FIXED_WORDS: ReadonlySet<string> = new Set([
  ...DEFS.flatMap(([, terms]) => terms.flatMap((term) => term.split(' '))),
  ...SPELLED_OUT.flatMap(([, to]) => to.split(' ')),
  ...KINDS.flatMap((dimension) => Object.keys(dimension.values).flatMap((value) => value.split('_'))),
]);

/** Uma palavra que as regras fixas já conhecem inteira ("pao", "integral"): não é abreviação de outra. */
export const isFixedWord = (word: string) => FIXED_WORDS.has(word);

// Cada palavra solta que diz um tipo ("parb", "masc", "fat") e os tipos que ela diz.
const KIND_TERM_VALUES = new Map<string, Set<string>>();
for (const dimension of KINDS) {
  for (const [value, terms] of Object.entries(dimension.values)) {
    for (const term of terms) {
      if (term.includes(' ')) continue;
      KIND_TERM_VALUES.set(term, new Set([...(KIND_TERM_VALUES.get(term) ?? []), value.replace(/_/g, ' ')]));
    }
  }
}

/** Os tipos que a palavra solta já diz em algum item ("parb": parboilizado; "masc": mascavo); vazio se nenhum. */
export function kindTermValues(word: string): ReadonlySet<string> {
  return KIND_TERM_VALUES.get(word) ?? new Set();
}

// ---------------------------------------------------------------------------
// O item de cada nome

export interface ItemIdentity {
  /** O item, o mesmo para marcas e embalagens diferentes: "leite", "pao_forma", "alcatra", "batata+doce". */
  key: string;
  /** A família, quando o item é ela ("carne") ou uma parte dela ("alcatra"). */
  family: string | null;
  /** O que o nome diz de cada tipo (pelo lugar do tipo em KINDS): integral, zero, Coca, em pó… */
  kinds: ReadonlyMap<number, ReadonlySet<string>>;
  /** O tamanho da embalagem, quando o nome diz sem dúvida. */
  size: ReturnType<typeof packageSize>;
}

// Ligações que a nota pode trazer entre o item e a palavra que faz outra coisa ("Leite em pó", "Batata doce").
const LINK_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'em']);

const dimensionFits = (dimension: Pick<KindDimension, 'keys'>, key: string, family: string | null) =>
  dimension.keys === '*' || dimension.keys.includes(key) || (family != null && dimension.keys.includes(family));

/** Os tipos que o texto diz para este item; o que uma dimensão leu sai do texto das seguintes. */
function readKinds(text: string, key: string, family: string | null): Map<number, Set<string>> {
  const kinds = new Map<number, Set<string>>();
  let rest = ` ${text} `;
  COMPILED_KINDS.forEach((dimension, at) => {
    if (!dimensionFits(dimension, key, family)) return;
    const found = new Set<string>();
    for (const { value, res } of dimension.values) {
      for (const re of res) {
        if (!re.test(rest)) continue;
        found.add(value);
        rest = rest.replace(re, ' ');
      }
      for (const re of res) re.lastIndex = 0;
    }
    if (found.size) kinds.set(at, found);
  });
  return kinds;
}

/** Um valor de tipo que este item conhece ("pó" do café, "soja" do óleo): aí a palavra não faz outra coisa. */
function isKindWord(word: string, key: string, family: string | null): boolean {
  return KINDS.some((dimension) => dimensionFits(dimension, key, family) && Object.values(dimension.values).some((terms) => terms.includes(word)));
}

/**
 * A chave sem marca (genericItem, "i:refrigerante|4=coca") já diz a marca: um tipo dela é uma marca (`brands`). Aí
 * outra descrição com a mesma chave é a mesma marca, nunca "outra marca".
 */
export function keyNamesBrand(key: string): boolean {
  return key
    .split('|')
    .slice(1)
    .some((part) => {
      const [at, values = ''] = part.split('=');
      const brands = /^\d+$/.test(at) ? KINDS[Number(at)]?.brands : undefined;
      return brands != null && values.split(',').some((value) => brands.includes(value));
    });
}

/**
 * A chave do item para as faixas de compras (genericItem, sem os tipos `sameStock`): "i:mussarela|26=fatiado" é
 * "i:mussarela", porque a muçarela fatiada comprada ontem é a muçarela que a casa compra. O resto da chave fica.
 */
export function stockKey(key: string): string {
  const [head, ...parts] = key.split('|');
  const kept = parts.flatMap((part) => {
    const [at, values = ''] = part.split('=');
    const same = /^\d+$/.test(at) ? KINDS[Number(at)]?.sameStock : undefined;
    if (!same) return [part];
    const left = values.split(',').filter((value) => !same.includes(value));
    return left.length ? [`${at}=${left.join(',')}`] : [];
  });
  return [head, ...kept].join('|');
}

/** As palavras que são uma marca dentro de um tipo de qualquer marca (`brandTerms`: o Kuat, a Sukita, o Sprite). */
export const KIND_BRAND_TERMS: ReadonlySet<string> = new Set(KINDS.flatMap((dimension) => dimension.brandTerms ?? []));

/** O grupo do item, pela chave de itemIdentity ("papel_toalha" é de casa, "presunto" é comida). */
export function itemGroup(key: string): 'casa' | 'comida' | 'pet' {
  return GROUPS.get(key.split('+')[0]) ?? 'comida';
}

function fitsGroup(key: string, category: string | null | undefined): boolean {
  if (!category || category === 'outros') return true;
  const group = itemGroup(key);
  const of = categoryGroup(category);
  return group === 'pet' ? category === 'pet' : of === group;
}

// Com uma destas palavras no nome, "gilete" é a marca de outro produto (espuma, gel, pós-barba, desodorante), não a
// lâmina: vale o próximo item do nome, se houver.
const GILETE_IS_BRAND = new Set([
  'espuma', 'esp', 'gel', 'creme', 'cr', 'pos', 'locao', 'balm', 'desodorante', 'antitranspirante', 'aero', 'aerosol',
  'spray', 'roll',
]);

/** O nome diz outro produto de barbear ou o desodorante: aí "gilete" é marca. */
const giletIsBrand = (text: string) => text.split(' ').some((word) => GILETE_IS_BRAND.has(word));

/** O termo que diz o item do nome, sem o "gilete" que ali é marca. */
function itemTerm(text: string) {
  const first = firstProductTerm(COMPILED, text);
  if (first?.term !== 'gilete' || !giletIsBrand(text)) return first;
  return productTerms(COMPILED, text).find((hit) => hit.term !== 'gilete') ?? null;
}

/**
 * O item de um nome e onde ele está escrito: as palavras do texto (de
 * spelledOut) que dizem o item e os tipos dele. É o que o nome genérico da
 * lista guarda do nome do produto (domain/genericItem).
 */
export interface ItemReading {
  identity: ItemIdentity;
  /** As palavras do texto de spelledOut. */
  words: readonly string[];
  /** As palavras que dizem o item (o termo, a parte da família, a palavra que faz outra coisa) e os tipos dele. */
  kept: ReadonlySet<number>;
  /** A primeira e a última palavra do termo do item. */
  term: readonly [first: number, last: number];
  /**
   * As palavras que o nome usa como marca, mesmo sendo o nome de um item: o "gilete" da "Espuma de barbear
   * Gilete" (GILETE_IS_BRAND). Quem tira a marca do nome não as lê como outro item.
   */
  brand: ReadonlySet<number>;
}

/** As palavras do texto, com onde cada uma começa e termina. */
function wordSpans(text: string): { word: string; start: number; end: number }[] {
  return [...text.matchAll(/[a-z0-9]+/g)].map((match) => ({ word: match[0], start: match.index, end: match.index + match[0].length }));
}

function identify(name: string, category: string | null | undefined): ItemReading | null {
  const text = spelledOut(name);
  if (!text) return null;
  const first = itemTerm(text);
  if (!first) return null;
  let key: string = first.key;
  let family = FAMILY_OF.get(key) ?? null;
  // Os trechos do texto que dizem o item; os dos tipos entram no fim.
  const spans: [number, number][] = [[first.index, first.end]];
  // O nome genérico da família com a parte escrita depois: "Carne moída de patinho" é patinho, "Queijo prato" é prato.
  if (family === key) {
    const members = (MEMBER_TERMS.get(family) ?? []).map(({ key: member, re }) => ({ member, re, at: firstMention([re], text) }));
    const part = members.filter(({ at }) => at < Infinity).sort((a, b) => a.at - b.at)[0];
    if (part) {
      key = part.member;
      const match = text.matchAll(part.re).next().value;
      if (match) spans.push([match.index, match.index + match[0].length]);
    }
  }
  // Logo depois do item, uma palavra que faz outra coisa ("Batata doce", "Alho poró", "Leite em pó"): outro item,
  // a não ser que seja um tipo que o próprio item conhece (o café em pó é café).
  const words = wordSpans(text);
  const after = words.filter(({ start }) => start >= first.end);
  while (after.length && LINK_WORDS.has(after[0].word)) after.shift();
  const next = after[0] ? singular(after[0].word) : '';
  if (next && (OTHER_THING.has(next) || OTHER_THING.has(after[0].word)) && !isKindWord(next, key, family) && !isKindWord(after[0].word, key, family)) {
    key = `${key}+${next}`;
    family = null;
    spans.push([first.end, after[0].end]);
  }
  if (!fitsGroup(key, category)) return null;
  const kinds = readKinds(text, key, family);
  for (const [at, values] of kinds) {
    for (const { value, res } of COMPILED_KINDS[at].values) {
      if (!values.has(value)) continue;
      for (const re of res) for (const match of text.matchAll(re)) spans.push([match.index, match.index + match[0].length]);
    }
  }
  const touches = (word: { start: number; end: number }, [start, end]: [number, number]) => word.start < end && word.end > start;
  const kept = new Set(words.flatMap((word, at) => (spans.some((span) => touches(word, span)) ? [at] : [])));
  const termWords = words.flatMap((word, at) => (touches(word, spans[0]) ? [at] : []));
  const brand = new Set(
    giletIsBrand(text) ? words.flatMap(({ word }, at) => (!kept.has(at) && singular(word) === 'gilete' ? [at] : [])) : [],
  );
  return {
    identity: { key, family, kinds, size: packageSize(name) },
    words: words.map(({ word }) => word),
    kept,
    term: [termWords[0], termWords[termWords.length - 1]],
    brand,
  };
}

const READINGS = new Map<string, ItemReading | null>();
const IDENTITIES_LIMIT = 4000;

/** O item do nome e as palavras que o dizem (ver itemIdentity), ou null quando o app não sabe que item é. */
export function readItem(name: string, category?: string | null): ItemReading | null {
  // A revisão da nota compara os mesmos nomes a cada toque: o resultado fica guardado.
  const cacheKey = `${category ?? ''}\u0000${name}`;
  const known = READINGS.get(cacheKey);
  if (known !== undefined) return known;
  const reading = identify(name, category);
  if (READINGS.size >= IDENTITIES_LIMIT) READINGS.clear();
  READINGS.set(cacheKey, reading);
  return reading;
}

/**
 * Que item o nome diz, sem a marca, a embalagem nem o tamanho, ou null quando
 * o app não sabe ("Pastilha Mentos"). Com `category`, só vale um item do
 * mesmo grupo (comida, casa ou pet), como nos desenhos.
 */
export function itemIdentity(name: string, category?: string | null): ItemIdentity | null {
  return readItem(name, category)?.identity ?? null;
}

// ---------------------------------------------------------------------------
// As palavras com que a nota escreve o item (a busca na base aberta de preços, domain/openPrices)

/** As palavras com que uma descrição de nota deste item pode começar (`first`) e vir em segundo lugar (`second`). */
export interface ItemSearchWords {
  first: string[];
  second: string[];
}

/**
 * As palavras com que a descrição de uma nota deste item pode começar, em minúsculas, sem repetir e em ordem: as
 * formas (singular e plural, `wordForms`) da primeira palavra de cada termo do item ("leite", "leites") e as
 * abreviações da nota que a tabela escreve por extenso como ela ("lte", "lt"). `second`: as que podem vir em segundo
 * ("CX LEITE NINHO"), só as de 3 letras ou mais e sem as abreviações que só valem no começo ("^lt integral"). null
 * quando o app não sabe que item é ("Pastilha Mentos"). Para "Ovos": "ovo" e "ovos".
 */
export function itemSearchWords(name: string, category?: string | null): ItemSearchWords | null {
  const words = searchWords(name, category);
  if (!words) return null;
  const sorted = (list: Iterable<string>) => [...new Set(list)].sort();
  return { first: sorted([...words.forms, ...words.abbreviations]), second: sorted([...words.forms.filter((w) => w.length >= 3), ...words.secondAbbreviations]) };
}

/** As palavras de itemSearchWords, com as formas do item à parte (quem corta a lista as guarda primeiro). */
export function searchWords(
  name: string,
  category?: string | null,
): { forms: string[]; abbreviations: string[]; secondAbbreviations: string[] } | null {
  const reading = readItem(name, category);
  if (!reading) return null;
  const base = reading.identity.key.split('+')[0];
  const heads = new Set(COMPILED.terms.filter((term) => term.key === base).map((term) => term.term.split(' ')[0]));
  const forms = [...new Set([...heads].flatMap(wordForms))].sort();
  const abbreviations = new Set<string>();
  const secondAbbreviations = new Set<string>();
  for (const { from, to, atStart } of SPELLED_OUT_WORDS) {
    if (!heads.has(to[0])) continue;
    abbreviations.add(from[0]);
    if (from[0].length >= 3 && !atStart) secondAbbreviations.add(from[0]);
  }
  return { forms, abbreviations: [...abbreviations].sort(), secondAbbreviations: [...secondAbbreviations].sort() };
}

/**
 * As outras palavras do nome, que só ordenam as descrições achadas (as que soletram mais delas vêm antes): as de
 * termText sem a primeira, sem as de ligação e com 2 letras ou mais, na ordem do nome, sem repetir, até `limit`.
 * "Leite sem lactose": sem, lactose. "Papel higiênico": higienico.
 */
export function itemExtraWords(name: string, limit = 12): string[] {
  const words = termText(name).split(' ').slice(1);
  return [...new Set(words.filter((word) => word.length >= 2 && word.length <= 40 && !isConnector(word)))].slice(0, limit);
}

/** Um valor de tipo que este item conhece, para quem lê as palavras de fora (o nome genérico da lista). */
export function isItemKindWord(word: string, identity: Pick<ItemIdentity, 'key' | 'family'>): boolean {
  return isKindWord(word, identity.key, identity.family) || isKindWord(singular(word), identity.key, identity.family);
}

// ---------------------------------------------------------------------------
// O item da lista e o da nota

/**
 * `mesmo`: o mesmo item, de qualquer marca. `talvez`: pode ser (um corte ou
 * uma variedade da família, um tipo que a lista pede e a nota não diz, outro
 * tamanho). `outro`: com certeza outra coisa (outro item, ou um tipo que não
 * bate: integral e desnatado, Coca e Guaraná).
 */
export type ItemFit = 'mesmo' | 'talvez' | 'outro';

/** Os tipos do item da lista contra os do item da nota: bate, fica em dúvida ou não bate. */
function kindsFit(wanted: ItemIdentity, found: ItemIdentity): 'mesmo' | 'talvez' | 'outro' {
  let fit: 'mesmo' | 'talvez' = 'mesmo';
  const dimensions = new Set([...wanted.kinds.keys(), ...found.kinds.keys()]);
  for (const at of dimensions) {
    const { strict = [], lineDefault, soft } = KINDS[at];
    const want = wanted.kinds.get(at);
    const have = found.kinds.get(at);
    if (want && have) {
      if ([...want].some((value) => have.has(value))) continue;
      if (!soft) return 'outro';
      fit = 'talvez';
    } else if (want) {
      // A lista pede um tipo que a nota não diz: só se a nota, calada, quer dizer esse mesmo (café em pó). Uma
      // versão (zero, sem lactose) que a nota não diz é outra coisa, mas isso vale para todos os nomes do item da
      // nota juntos (silentOnStrict, em sameItemFit).
      if (!(lineDefault && want.has(lineDefault))) fit = 'talvez';
    } else if (have && [...have].some((value) => strict.includes(value))) {
      // A nota diz uma versão que a lista não pediu ("COCA ZERO" para "Coca"): pode ser, mas não com certeza.
      fit = 'talvez';
    }
  }
  return fit;
}

/**
 * A lista pede uma versão (zero, sem lactose, integral, com gás…) e este nome
 * da nota não diz nada desse tipo: calada, a nota é a versão comum.
 */
function silentOnStrict(wanted: ItemIdentity, found: ItemIdentity): boolean {
  for (const [at, want] of wanted.kinds) {
    if (found.kinds.has(at)) continue;
    const { strict = [], lineDefault, silenceSaysNothing } = KINDS[at];
    if (silenceSaysNothing) continue;
    if ([...want].some((value) => strict.includes(value) && value !== lineDefault)) return true;
  }
  return false;
}

// Vendidos a peso: o tamanho escrito é o desta compra, não da embalagem ("Banana 700g" e "BANANA KG").
const WEIGHED = new Set(['hortifruti', 'carnes', 'peixes']);

function identityFit(wanted: ItemIdentity, found: ItemIdentity, weighed: boolean): ItemFit {
  let fit: ItemFit;
  if (wanted.key === found.key) fit = kindsFit(wanted, found);
  else if (wanted.family != null && wanted.family === found.family && (wanted.key === wanted.family || found.key === found.family)) {
    // O nome da família de um lado e uma parte dela do outro ("Carne" e "Bombom da Alcatra"): só pode ser.
    fit = kindsFit(wanted, found) === 'outro' ? 'outro' : 'talvez';
  } else return 'outro';
  // Os dois dizem o tamanho, e não é o mesmo ("Arroz 5kg" e "ARROZ 1KG"): pode ser, mas não com certeza.
  if (fit === 'mesmo' && !weighed && wanted.size && found.size && !samePackageSize(wanted.size, found.size)) fit = 'talvez';
  return fit;
}

/**
 * O item da lista e o item da nota (com todos os nomes dele: o produto, a
 * sugestão da leitura e o texto da nota) são o mesmo item? null quando um
 * dos dois não diz que item é. Um nome da nota que diz outra coisa decide
 * ("LEITE PIRAC INT" com o produto "Leite Piracanjuba" não é leite
 * desnatado): na dúvida, não junta. A versão que a lista pede ("Coca zero",
 * "Leite sem lactose") precisa estar em algum dos nomes: com todos calados,
 * é a comum, outra coisa.
 *
 * `generic` é o item que a IA disse da linha na leitura por foto ("aparelho
 * de barbear" para "GILLETTE APARELHO"). Ele só diz o item quando nenhum dos
 * nomes diz e o texto da nota, lido como o item da lista, não diz outra coisa
 * ("BAT DOCE KG" com o genérico "batata" continua não sendo a batata). Quando
 * algum nome já diz o item, o genérico só pode dizer que é outra coisa: não
 * acrescenta a versão que a nota calou ("LEITE UHT PARMALAT 1L" com
 * "leite desnatado" continua calado) nem tira o tipo ou o corte que ela diz.
 * Quando só ele diz o item, o tipo ou a versão que a lista pede e só ele diz
 * ("ITALAC 1L" com "leite desnatado") faz da linha no máximo `talvez`: uma
 * sugestão, nunca marcada sozinha; o genérico que só diz o item ("leite")
 * vale inteiro.
 */
export function sameItemFit(
  wanted: { name: string; category?: string | null },
  found: { names: readonly string[]; generic?: string | null; category?: string | null },
): ItemFit | null {
  const want = itemIdentity(wanted.name, wanted.category);
  if (!want) return null;
  const weighed = WEIGHED.has(wanted.category ?? '') || WEIGHED.has(found.category ?? '');
  let best: ItemFit | null = null;
  let stated = false;
  for (const name of found.names) {
    const have = itemIdentity(name, found.category);
    if (!have) continue;
    const fit = identityFit(want, have, weighed);
    if (fit === 'outro') return 'outro';
    if (fit === 'mesmo' || best == null) best = fit;
    if (!silentOnStrict(want, have)) stated = true;
  }
  const generic = found.generic?.trim() ? itemIdentity(found.generic, found.category) : null;
  if (generic) {
    const fit = identityFit(want, generic, weighed);
    if (fit === 'outro') return 'outro';
    if (best == null) {
      if (readsAsOther(wanted, found.names)) return 'outro';
      best = fit;
      if (!silentOnStrict(want, generic)) stated = true;
      // O tipo ou a versão que a lista pede e só o genérico diz ("ITALAC 1L" com "leite desnatado" ou "ITALAC ZL 1L"
      // com "leite sem lactose"): a nota não diz, então pode ser, mas não com certeza. Fica como sugestão, nunca
      // marcada sozinha. O texto da nota que diz o tipo sem dizer o item ("ITALAC ZERO LAC") vale.
      if (best === 'mesmo' && !found.names.some((name) => printedKindsFit(want, name))) best = 'talvez';
    }
  }
  return best != null && !stated ? 'outro' : best;
}

/** O nome da nota, lido como o item da lista, diz os tipos que ela pede (ou o que a nota calada quer dizer, o café em pó)? */
const printedKindsFit = (want: ItemIdentity, name: string) =>
  kindsFit(want, { ...want, kinds: readKinds(spelledOut(name), want.key, want.family) }) === 'mesmo';

/**
 * O item da nota diz uma forma (`form` em KINDS: o café solúvel, em cápsula ou em grão; o sabão em pó) que o da
 * lista não diz, e que não é a de quando a nota cala (o café em pó)? Para "Café", "CAFE SOLUVEL NESCAFE" é outra
 * compra, mesmo que sameItemFit diga `mesmo` (a forma não é estrita lá). Só a base aberta de preços usa isto.
 */
export function addsForm(wanted: ItemIdentity, found: ItemIdentity): boolean {
  for (const [at, values] of found.kinds) {
    const { form, lineDefault } = KINDS[at];
    if (!form || wanted.kinds.has(at)) continue;
    if ([...values].some((value) => value !== lineDefault)) return true;
  }
  return false;
}

/**
 * Uma linha da nota que o app não sabe que item é ("SAB LIQ OMO 3L", "BAT
 * DOCE KG"), lida como o item da lista, diz outra coisa? Depois da palavra do
 * item (ou da abreviação dela), uma palavra que faz outra coisa ("doce"), ou
 * um tipo que não bate ("liquido" para o sabão em pó). Serve às palavras em
 * comum e à regra do carrinho, que não leem o item.
 */
export function readsAsOther(wanted: { name: string; category?: string | null }, names: readonly string[]): boolean {
  const want = itemIdentity(wanted.name, wanted.category);
  const head = wordsOf(wanted.name)[0];
  if (!want || !head) return false;
  const isKind = (word: string) => isKindWord(word, want.key, want.family) || isKindWord(singular(word), want.key, want.family);
  return names.some((name) => {
    const text = spelledOut(name);
    const words = text.split(' ');
    const at = words.findIndex((word) => wordHit(head, [singular(word)]));
    if (at < 0) return false;
    const after = words.slice(at + 1);
    while (after.length && LINK_WORDS.has(after[0])) after.shift();
    const next = after[0] ?? '';
    if (next && (OTHER_THING.has(next) || OTHER_THING.has(singular(next))) && !isKind(next)) return true;
    return kindsFit(want, { ...want, kinds: readKinds(text, want.key, want.family) }) === 'outro';
  });
}

/**
 * A linha que o app não sabe que item é começa pela palavra do item da lista
 * (ou uma abreviação dela: "BAT INGLESA KG" para "Batata") e, lida como ele,
 * não diz outra coisa: pode ser ele.
 */
export function startsAsItem(wanted: { name: string; category?: string | null }, names: readonly string[]): boolean {
  const head = wordsOf(wanted.name)[0];
  if (!head) return false;
  return names.some((name) => {
    const first = wordsOf(name)[0];
    return first != null && wordHit(head, [first]);
  }) && !readsAsOther(wanted, names);
}

// ---------------------------------------------------------------------------
// Palavras em comum

/** As duas categorias podem ser do mesmo item: alguma é "outros", ou as duas são de comida, ou as duas de casa. */
export function categoriesMayMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b || a === 'outros' || b === 'outros' || a === b) return true;
  const group = categoryGroup(a);
  return group != null && group === categoryGroup(b);
}

// Não dizem o que é o item: ligações, tamanho, embalagem e o que a loja online acrescenta ("Peso variável").
const NOT_THE_ITEM = new Set([
  'de', 'da', 'do', 'das', 'dos', 'e', 'com', 'sem', 'para', 'em', 'a', 'o', 'g', 'l', 'un', 'maco', 'peso', 'variavel', 'aprox',
  'tradicional', 'organico', 'organica', 'grande', 'pequeno', 'medio', 'tipo', 'cada', 'leve', 'pague', 'gratis', 'unidade',
]);

function itemWords(name: string): string[] {
  return spelledOut(name)
    .split(' ')
    .filter((word) => word.length > 1 && !/\d/.test(word) && !NOT_THE_ITEM.has(word) && !PACKAGING.has(word) && !LOOSE_UNITS.has(word))
    .map(singular);
}
const WORDS = new Map<string, string[]>();
const wordsOf = (name: string) => {
  let words = WORDS.get(name);
  if (!words) {
    if (WORDS.size >= IDENTITIES_LIMIT) WORDS.clear();
    words = itemWords(name);
    WORDS.set(name, words);
  }
  return words;
};

// A palavra do item da lista, inteira ou abreviada na nota com 3 letras ou mais ("DET" e "detergente", "MARGAR" e
// "margarina"). Só nessa direção: a palavra curta da lista não é o começo de outra da nota ("Chá" não é "Chantilly",
// "Pimenta" não é "Pimentão").
const wordHit = (word: string, have: readonly string[]) => have.some((other) => other === word || (other.length >= 3 && word.startsWith(other)));

/**
 * Quanto das palavras do item da lista está num dos nomes do item da nota
 * (de 0 a 1), contando abreviação; a primeira palavra da lista é o item
 * ("Salsa" de "Salsa maço") e precisa estar lá.
 */
export function wordOverlap(listName: string, receiptNames: readonly string[]): number {
  const want = wordsOf(listName);
  if (!want.length) return 0;
  let best = 0;
  for (const name of receiptNames) {
    const have = wordsOf(name);
    if (!wordHit(want[0], have)) continue;
    best = Math.max(best, want.filter((word) => wordHit(word, have)).length / want.length);
  }
  return best;
}
