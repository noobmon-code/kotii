// O CPF no nome do mercado. A razão social do MEI aberto antes de 2019 é o nome completo mais o CPF, e é assim que
// ela sai impressa na nota ("JOAO DA SILVA 12345678901"). O banco não guarda o CPF: os gatilhos de stores e de
// receipt_reads o tiram com public.name_without_cpf
// (supabase/migrations/20261210002225_store_names_without_cpf.sql), a mesma limpeza que a base de preços comum já
// fazia. O mercado sem CNPJ é achado pelo nome (src/data/receipts.ts, na leitura do QR code), então o app procura e
// cria o mercado com o nome já sem CPF: o nome que ele procura é o que o banco guardou, e a nota seguinte do mesmo
// mercado não cria outro.
//
// Espelho de supabase/functions/_shared/storeNameCpf.ts (a leitura do QR e a da foto). Os dois e o banco passam
// pelos mesmos casos (supabase/functions/_shared/storeNameCpf.cases.json, repetidos em scripts/db/test.sql), e um
// teste (src/domain/__tests__/storeNameCpf.test.ts) falha se os dois arquivos divergirem do marcador em diante.
// Sem import: o espelho é o mesmo texto. Sem lookbehind também (o Safari de antes do iOS 16.4 não o lê, e a
// expressão derrubaria o app inteiro na web): o começo de cada CPF é conferido à mão, como o \m do banco e o "sem
// dígito antes" que lá é um lookbehind.

/**
 * O espaço do banco: o \s do Postgres na base em UTF-8 (o [[:space:]] da glibc), que é o do JavaScript sem os
 * espaços que não quebram a linha (U+00A0, U+2007, U+202F) e sem o U+FEFF. Com ele, o espelho limpa o mesmo que o
 * banco também nesses nomes (e as leituras já trocam esses espaços por um espaço comum antes de chegar aqui). Escrito
 * com \u, sem caractere invisível no arquivo: o U+2028 é uma quebra de linha para muito editor e ferramenta.
 */
const SPACE = String.raw`\t\n\v\f\r \u1680\u2000-\u2006\u2008-\u200a\u2028\u2029\u205f\u3000`;

// O "CPF" escrito antes do número, com o que vier entre os dois; só no começo de uma palavra (o \m do banco, que o
// cpfEnd confere).
const CPF_LABEL = new RegExp(String.raw`CPF[${SPACE}:.-]*`, 'iy');
// 11 dígitos em grupos de 3, 3, 3 e 2, juntos ou separados por ponto, traço ou espaço (e barra antes dos 2
// últimos), que não seguem com outro dígito (o CNPJ tem 14). Que eles não continuem um número de antes, o cpfEnd
// confere.
const CPF_DIGITS = new RegExp(
  String.raw`[0-9]{3}[${SPACE}.-]?[0-9]{3}[${SPACE}.-]?[0-9]{3}(?:[${SPACE}]?[./-][${SPACE}]?|[${SPACE}])?[0-9]{2}(?![0-9])`,
  'y',
);
// Os parênteses ou colchetes em volta do CPF, que ficaram vazios.
const EMPTY_BRACKETS = new RegExp(String.raw`[([][${SPACE}.,;:/|-]*[)\]]`, 'g');
const SPACES = new RegExp(`[${SPACE}]+`, 'g');
// Um traço ou dois-pontos pendurado nas pontas.
const LOOSE_ENDS = new RegExp(String.raw`^[${SPACE}.,;:/|-]+|[${SPACE}.,;:/|-]+$`, 'g');

const isDigit = (char: string | undefined) => char !== undefined && char >= '0' && char <= '9';
// O caractere de palavra do banco: letra, dígito ou "_".
const isWordChar = (char: string | undefined) => char !== undefined && /[\p{L}0-9_]/u.test(char);

/** Onde acaba o CPF que começa em `at` (com o "CPF" escrito antes, quando há), ou null se nenhum começa ali. */
function cpfEnd(text: string, at: number): number | null {
  let digits = at;
  if (!isWordChar(text[at - 1])) {
    CPF_LABEL.lastIndex = at;
    if (CPF_LABEL.test(text)) digits = CPF_LABEL.lastIndex;
  }
  // O número não pode ser o fim de um número maior.
  if (isDigit(text[digits - 1])) return null;
  CPF_DIGITS.lastIndex = digits;
  return CPF_DIGITS.test(text) ? CPF_DIGITS.lastIndex : null;
}

function hasCpf(text: string): boolean {
  for (let at = 0; at < text.length; at++) if (cpfEnd(text, at) !== null) return true;
  return false;
}

/** Cada CPF, da esquerda para a direita, trocado por um espaço (o regexp_replace com 'g' do banco). */
function replaceCpfs(text: string): string {
  let out = '';
  let from = 0;
  let at = 0;
  while (at < text.length) {
    const end = cpfEnd(text, at);
    if (end === null) {
      at++;
      continue;
    }
    out += `${text.slice(from, at)} `;
    from = at = end;
  }
  return out + text.slice(from);
}

/**
 * O nome sem CPF, como o banco o guarda (name_without_cpf): sai o CPF, com o "CPF" escrito antes, os parênteses
 * que ficaram vazios, os espaços repetidos e a pontuação pendurada nas pontas; o que não tem mais letra nenhuma
 * vira ''. Repete até não sobrar CPF (tirar um pode juntar o que sobrou em outro). O nome sem CPF volta como veio,
 * nem aparado.
 */
export function storeNameWithoutCpf(name: string): string {
  let clean = name;
  while (hasCpf(clean)) {
    clean = replaceCpfs(clean).replace(EMPTY_BRACKETS, ' ').replace(SPACES, ' ').replace(LOOSE_ENDS, '');
    if (!/\p{L}/u.test(clean)) clean = '';
  }
  return clean;
}

/**
 * O nome do mercado lido na nota, como o app e as funções o usam para achar e criar o mercado: aparado, sem CPF e
 * null quando não sobra nome (só o CPF não é nome).
 */
export function noteStoreName(name: string | null | undefined): string | null {
  return storeNameWithoutCpf((name ?? '').trim()) || null;
}
