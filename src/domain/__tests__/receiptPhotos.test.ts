import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import path from 'path';

import { MAX_RECEIPT_PHOTOS, PREVIOUS_MAX_RECEIPT_PHOTOS, TOO_MANY_PHOTOS, tooManyPhotosMessage } from '../receiptPhotos';

describe('quantas fotos por nota', () => {
  it('o app e a função parse-receipt têm o mesmo limite e o mesmo código de recusa', () => {
    const source = readFileSync(path.resolve(__dirname, '../../../supabase/functions/parse-receipt/extract.ts'), 'utf8');
    expect(source).toMatch(new RegExp(`export const MAX_PHOTOS = ${MAX_RECEIPT_PHOTOS};`));
    expect(source).toContain(`export const TOO_MANY_PHOTOS = '${TOO_MANY_PHOTOS}';`);
    expect(MAX_RECEIPT_PHOTOS).toBe(6);
  });

  it('a função apaga as fotos do bucket assim que as baixa, antes da cota e da IA (nenhuma nota guarda foto)', () => {
    // Decisão do dono (2026-12-08): toda foto de nota sai logo depois da leitura, com CPF ou sem. A remoção fica
    // logo depois do laço que baixa as fotos e antes de qualquer outra saída: a cota no fim, a falha da IA, a foto
    // de produto do Escanear e a imagem que não é nota também não deixam foto no bucket.
    const source = readFileSync(path.resolve(__dirname, '../../../supabase/functions/parse-receipt/index.ts'), 'utf8');
    const removal = ".from('receipts').remove(imagePaths";
    expect(source.split(removal)).toHaveLength(2);
    const at = source.indexOf(removal);
    const downloaded = source.indexOf('images.push(await toVisionImage(');
    expect(downloaded).toBeGreaterThan(0);
    expect(at).toBeGreaterThan(downloaded);
    // Entre o laço e a remoção, só a saída do próprio laço (a foto grande demais, que o app apaga).
    expect(source.slice(downloaded, at).split('return json(')).toHaveLength(2);
    for (const later of ['if (classify)', 'takeAiQuota(db', 'extractStructured({', 'if (!extracted.is_receipt)']) {
      expect(source.indexOf(later)).toBeGreaterThan(at);
    }
    // A nota nasce sem foto: a função não grava os caminhos.
    expect(source).not.toMatch(/image_path:|extra_image_paths/);
  });

  it('a função de antes recusa mais de 4 fotos sem dizer por quê: o app diz quantas mandar', () => {
    const message = tooManyPhotosMessage(6, { status: 400, code: null });
    expect(message).toContain(`até ${PREVIOUS_MAX_RECEIPT_PHOTOS} fotos por nota`);
  });

  it('nos outros casos, vale a mensagem da função', () => {
    // A função de agora já diz o limite dela.
    expect(tooManyPhotosMessage(9, { status: 400, code: TOO_MANY_PHOTOS })).toBeNull();
    // Até 4 fotos, o 400 não é pelo número de fotos.
    expect(tooManyPhotosMessage(4, { status: 400, code: null })).toBeNull();
    expect(tooManyPhotosMessage(6, { status: 422, code: null })).toBeNull();
    expect(tooManyPhotosMessage(6, { status: null, code: null })).toBeNull();
  });
});
