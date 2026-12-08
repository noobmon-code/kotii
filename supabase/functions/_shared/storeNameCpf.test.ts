import { assertEquals } from '@std/assert';

import CASES from './storeNameCpf.cases.json' with { type: 'json' };
import { noteStoreName, storeNameWithoutCpf } from './storeNameCpf.ts';

// Os mesmos casos do teste do app (src/domain/__tests__/storeNameCpf.test.ts) e do banco (name_without_cpf em
// scripts/db/test.sql).
const cases = CASES as [string, string][];

Deno.test('storeNameWithoutCpf: o nome como o banco o guarda', () => {
  for (const [name, clean] of cases) {
    assertEquals([name, storeNameWithoutCpf(name)], [name, clean]);
  }
});

Deno.test('storeNameWithoutCpf: limpar de novo não muda nada', () => {
  for (const [name] of cases) {
    const clean = storeNameWithoutCpf(name);
    assertEquals([name, storeNameWithoutCpf(clean)], [name, clean]);
  }
});

Deno.test('noteStoreName: aparado, sem CPF e null quando não sobra nome', () => {
  assertEquals(noteStoreName('  JOAO DA SILVA 123.456.789-01 '), 'JOAO DA SILVA');
  assertEquals(noteStoreName('  Mercado Bom  '), 'Mercado Bom');
  assertEquals(noteStoreName('CPF 123.456.789-01'), null);
  assertEquals(noteStoreName('   '), null);
  assertEquals(noteStoreName(''), null);
  assertEquals(noteStoreName(null), null);
  assertEquals(noteStoreName(undefined), null);
});
