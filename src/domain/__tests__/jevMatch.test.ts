import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  JEV_MAX_LINES,
  JEV_MAX_OPTIONS,
  JEV_MIN_PROBABILITY,
  jevCandidates,
  jevLines,
  jevSuggestion,
  jevText,
  parseJevMatches,
  type JevProduct,
} from '../jevMatch';
import { similarNameHint } from '../similarNames';

const product = (id: string, name: string, category = 'outros'): JevProduct => ({ id, name, category });
const item = (id: string, raw: string, patch: Partial<{ suggested_name: string | null; product_id: string | null }> = {}) => ({
  id,
  raw_description: raw,
  suggested_name: null,
  suggested_category: null,
  product_id: null,
  ...patch,
});

const house = [
  product('p-queijo', 'Queijo Mussarela Fatiado', 'laticinios'),
  product('p-leite', 'Leite Integral Italac 1L', 'laticinios'),
  product('p-oleo', 'Óleo de Soja Liza 900ml', 'oleos'),
  product('p-oreo', 'Biscoito Recheado Oreo', 'snacks'),
];
const catalog = new Map(house.map((p) => [p.id, p]));

describe('o que vai ao Jev', () => {
  it('os limites são os da função match-products', () => {
    const source = readFileSync(join(__dirname, '../../../supabase/functions/match-products/match.ts'), 'utf8');
    const constant = (name: string) => Number(new RegExp(`export const ${name} = (\\d+);`).exec(source)?.[1]);
    expect(JEV_MAX_LINES).toBe(constant('MAX_LINES'));
    expect(JEV_MAX_OPTIONS).toBe(constant('MAX_OPTIONS'));
  });

  it('com poucos produtos, vão todos, os que lembram a linha primeiro e um nome repetido uma vez', () => {
    const products = [...house, product('dup', 'leite integral italac 1l')];
    const names = jevCandidates(['LTE UHT INT ITALAC 1L'], products).map((p) => p.id);
    expect(names[0]).toBe('p-leite');
    expect(names).toHaveLength(4);
    expect(names).not.toContain('dup');
  });

  it('com muitos produtos, só os que lembram a linha (abreviação incluída), no máximo JEV_MAX_OPTIONS', () => {
    const many = Array.from({ length: JEV_MAX_OPTIONS + 20 }, (_, i) => product(`x${i}`, `Produto ${i}`));
    const found = jevCandidates(['QJO MUSS FAT TIROLEZ KG'], [...many, ...house]).map((p) => p.id);
    expect(found).toEqual(['p-queijo']);
    const alike = Array.from({ length: JEV_MAX_OPTIONS + 5 }, (_, i) => product(`q${i}`, `Queijo ${i}`));
    expect(jevCandidates(['QUEIJO'], alike)).toHaveLength(JEV_MAX_OPTIONS);
  });

  it('o texto leva o nome que o leitor sugeriu quando ele diz outra coisa', () => {
    expect(jevText({ raw_description: 'QJO MUSS FAT', suggested_name: 'Queijo Mussarela Fatiado' })).toBe(
      'QJO MUSS FAT (Queijo Mussarela Fatiado)',
    );
    expect(jevText({ raw_description: 'BAN PRATA KG', suggested_name: 'ban prata kg' })).toBe('BAN PRATA KG');
    expect(jevText({ raw_description: 'X'.repeat(300), suggested_name: null })).toHaveLength(200);
  });

  it('vão as linhas sem produto da casa (ou com um que saiu do catálogo), no máximo JEV_MAX_LINES', () => {
    const lines = jevLines(
      [item('a', 'QJO MUSS FAT'), item('b', 'LTE INT ITALAC', { product_id: 'p-leite' }), item('c', 'BISC OREO', { product_id: 'sumiu' })],
      house,
    );
    expect(lines.map((line) => line.id)).toEqual(['a', 'c']);
    expect(lines[0].options).toHaveLength(house.length);
    expect(lines[0].productIds[lines[0].options.indexOf('Queijo Mussarela Fatiado')]).toBe('p-queijo');
    const many = Array.from({ length: JEV_MAX_LINES + 3 }, (_, i) => item(`i${i}`, `QUEIJO ${i}`));
    expect(jevLines(many, house)).toHaveLength(JEV_MAX_LINES);
    expect(jevLines([item('a', 'QJO')], [])).toEqual([]);
  });
});

describe('o que volta do Jev', () => {
  const lines = jevLines([item('a', 'QJO MUSS FAT'), item('b', 'BATATA DOCE KG')], house);

  it('a resposta da função vira o produto de cada linha; o que não serve sai', () => {
    const queijo = lines[0].options.indexOf('Queijo Mussarela Fatiado');
    expect(
      parseJevMatches(
        {
          matches: [
            { id: 'a', option: queijo, probability: 0.97 },
            { id: 'b', option: null, probability: 0.99 },
            { id: 'z', option: 0, probability: 1 },
            { id: 'a', option: 99, probability: 1 },
            { id: 'a', option: 0, probability: 'muito' },
          ],
        },
        lines,
      ),
    ).toEqual([
      { itemId: 'a', productId: 'p-queijo', probability: 0.97 },
      { itemId: 'b', productId: null, probability: 0.99 },
    ]);
    expect(parseJevMatches(null, lines)).toEqual([]);
  });

  it('vira sugestão acima de JEV_MIN_PROBABILITY, com a frase do Jev e a certeza dele', () => {
    const line = { raw_description: 'QJO MUSS FAT TIROLEZ KG', suggested_name: null };
    const similar = jevSuggestion({ itemId: 'a', productId: 'p-queijo', probability: 0.95 }, catalog, line, 'laticinios');
    expect(similar).toEqual(expect.objectContaining({ name: 'Queijo Mussarela Fatiado', productId: 'p-queijo', jev: 0.95 }));
    expect(similarNameHint(similar!)).toBe('O Jev (beta) acha que é este produto (95%):');
    const unsure = { itemId: 'a', productId: 'p-queijo', probability: JEV_MIN_PROBABILITY - 0.01 };
    expect(jevSuggestion(unsure, catalog, line, 'laticinios')).toBeNull();
    expect(jevSuggestion({ itemId: 'a', productId: null, probability: 1 }, catalog, line, null)).toBeNull();
    expect(jevSuggestion({ itemId: 'a', productId: 'sumiu', probability: 1 }, catalog, line, null)).toBeNull();
    expect(jevSuggestion(undefined, catalog, line, null)).toBeNull();
  });

  it('a marca do produto da casa que não está na linha barra: o óleo Soya não é o Liza', () => {
    const soya = { raw_description: 'OLEO SOJA SOYA 900ML', suggested_name: null };
    expect(jevSuggestion({ itemId: 'a', productId: 'p-oleo', probability: 0.94 }, catalog, soya, 'oleos')).toBeNull();
    const liza = { raw_description: 'OLEO SOJA LIZA 900ML', suggested_name: null };
    expect(jevSuggestion({ itemId: 'a', productId: 'p-oleo', probability: 0.94 }, catalog, liza, 'oleos')?.productId).toBe('p-oleo');
  });

  it('o tipo que não bate barra: o leite desnatado não é o integral', () => {
    const desnatado = { raw_description: 'LTE UHT DESNATADO ITALAC 1L', suggested_name: null };
    expect(jevSuggestion({ itemId: 'a', productId: 'p-leite', probability: 0.95 }, catalog, desnatado, 'laticinios')).toBeNull();
  });
});
