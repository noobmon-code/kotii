import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import path from 'path';

import CASES from '../../../supabase/functions/_shared/storeNameCpf.cases.json';
import * as server from '../../../supabase/functions/_shared/storeNameCpf';
import { noteStoreName, storeNameWithoutCpf } from '../storeNameCpf';

// O nome do mercado sem o CPF do MEI. O banco (name_without_cpf, nos gatilhos de stores e de receipt_reads), o app
// (a leitura do QR code acha o mercado sem CNPJ pelo nome) e as funções (QR e foto) limpam o nome do mesmo jeito: se
// divergirem, o nome que o app procura não é o que o banco guardou, e cada nota do mesmo mercado cria outro.
const cases = CASES as [string, string][];
const root = path.resolve(__dirname, '../../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

/** Nomes aleatórios com pedaços de CPF, de CNPJ, rótulos, pontuação, parênteses e espaços (sempre os mesmos). */
function sweep(count: number): string[] {
  let seed = 20261208;
  const next = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const pieces = [
    '1', '2', '0', '9', '12345678901', '123.456.789-01', '123 456 789 01', '123456789', '01', '11.222.333/0001-81',
    ' ', ' ', '.', '-', '/', ':', '(', ')', '[', ']', 'CPF', 'cpf', 'Cpf', 'JOAO', 'Ã', 'ç', '_', 'LTDA', ',', '|', ';',
    '\t', '\u00a0', '\u2003',
  ];
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    let name = '';
    const length = 1 + Math.floor(next() * 9);
    for (let j = 0; j < length; j++) name += pieces[Math.floor(next() * pieces.length)];
    names.push(name);
  }
  return names;
}

describe('storeNameWithoutCpf', () => {
  it.each(cases)('%j fica %j', (name, clean) => {
    expect(storeNameWithoutCpf(name)).toBe(clean);
  });

  it('limpar de novo não muda nada (o nome que o app manda limpo o banco guarda como veio)', () => {
    for (const name of [...cases.map(([name]) => name), ...sweep(3000)]) {
      const clean = storeNameWithoutCpf(name);
      expect([name, storeNameWithoutCpf(clean)]).toEqual([name, clean]);
    }
  });

  it('o espaço é o do banco: o espaço sem quebra não separa o CPF nem sai das pontas (conferido no Postgres)', () => {
    expect(storeNameWithoutCpf('JOAO\u00a012345678901')).toBe('JOAO\u00a0');
    expect(storeNameWithoutCpf('JOAO 123\u00a0456\u00a0789\u00a001')).toBe('JOAO 123\u00a0456\u00a0789\u00a001');
    expect(storeNameWithoutCpf('JOAO\t123.456.789-01\tME')).toBe('JOAO ME');
    expect(storeNameWithoutCpf('JOAO\u2003123\u2003456\u2003789\u200301')).toBe('JOAO');
  });
});

describe('noteStoreName', () => {
  it('o nome lido na nota: aparado, sem CPF e null quando não sobra nome', () => {
    expect(noteStoreName('  JOAO DA SILVA 123.456.789-01 ')).toBe('JOAO DA SILVA');
    expect(noteStoreName('  Mercado  Bom  ')).toBe('Mercado  Bom');
    expect(noteStoreName('CPF 123.456.789-01')).toBeNull();
    expect(noteStoreName('   ')).toBeNull();
    expect(noteStoreName('')).toBeNull();
    expect(noteStoreName(null)).toBeNull();
    expect(noteStoreName(undefined)).toBeNull();
  });
});

describe('o espelho das funções (supabase/functions/_shared/storeNameCpf.ts)', () => {
  it('limpa igual ao app, nos casos e em nomes aleatórios', () => {
    for (const name of [...cases.map(([name]) => name), ...sweep(5000)]) {
      expect([name, server.storeNameWithoutCpf(name)]).toEqual([name, storeNameWithoutCpf(name)]);
      expect([name, server.noteStoreName(name)]).toEqual([name, noteStoreName(name)]);
    }
  });

  describe('o texto dos dois arquivos', () => {
    const MARKER = '/**\n * O espaço do banco:';
    const app = read('src/domain/storeNameCpf.ts');
    const mirror = read('supabase/functions/_shared/storeNameCpf.ts');
    /** O começo do arquivo, até o marcador, sem os comentários: nada de código antes do corpo comum. */
    const head = (source: string) =>
      source
        .slice(0, source.indexOf(MARKER))
        .replace(/^\s*\/\/.*$/gm, '')
        .trim();

    it('os dois têm o marcador, uma vez só, e antes dele só comentários', () => {
      for (const source of [app, mirror]) {
        expect(source.indexOf(MARKER)).toBeGreaterThan(0);
        expect(source.indexOf(MARKER)).toBe(source.lastIndexOf(MARKER));
        expect(head(source)).toBe('');
      }
    });

    it('é o mesmo arquivo do marcador em diante', () => {
      expect(mirror.slice(mirror.indexOf(MARKER))).toBe(app.slice(app.indexOf(MARKER)));
    });

    it('sem lookbehind no app: o Safari de antes do iOS 16.4 não lê a expressão, e o app não abriria na web', () => {
      expect(app).not.toMatch(/\(\?<[!=]/);
    });

    it('os espaços da expressão escritos com \\u: nenhum caractere invisível nos dois arquivos nem neste teste', () => {
      const invisible = /[\u0085\u00a0\u1680\u180e\u2000-\u200f\u2028-\u202f\u205f-\u206f\u3000\ufeff]/;
      for (const source of [app, mirror, read('src/domain/__tests__/storeNameCpf.test.ts')]) {
        expect(source).not.toMatch(invisible);
      }
    });
  });
});

describe('o banco', () => {
  const migration = read('supabase/migrations/20261208130100_store_names_without_cpf.sql');
  const cpfPattern = (sql: string) => sql.match(/v_cpf constant text := '([^']*)';/)?.[1];

  it('name_without_cpf acha o CPF com o mesmo padrão que shared_store_name já usava', () => {
    const before = read('supabase/migrations/20261020120000_shared_prices_fixes.sql');
    expect(cpfPattern(migration)).toBeDefined();
    expect(cpfPattern(migration)).toBe(cpfPattern(before));
  });

  it('o teste do banco (scripts/db/test.sql) passa name_without_cpf pelos mesmos casos', () => {
    const sql = read('scripts/db/test.sql');
    const start = sql.indexOf('-- storeNameCpf.cases.json: início');
    const end = sql.indexOf('-- storeNameCpf.cases.json: fim');
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const unquote = (text: string) => text.replace(/''/g, "'");
    const rows = [...sql.slice(start, end).matchAll(/\('((?:[^']|'')*)', '((?:[^']|'')*)'\)/g)].map(
      ([, name, clean]) => [unquote(name), unquote(clean)],
    );
    expect(rows).toEqual(cases);
  });
});
