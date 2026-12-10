import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';

import {
  isPdfPath,
  looksLikePdf,
  MAX_PDF_BYTES,
  NOT_A_PDF,
  PDF_HEADER_WINDOW,
  PDF_TOO_BIG,
  pdfFileError,
  photoPosition,
} from '../pdfFiles';

// O laudo de um exame em PDF: o que vale como PDF, o tamanho que passa, a numeração das fotos ao lado dele e o
// mesmo limite no app, no bucket e na função que manda o PDF para a IA.

const root = join(__dirname, '..', '..', '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const bytes = (text: string) => new TextEncoder().encode(text);
const PDF = bytes('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');

describe('o PDF do exame', () => {
  it('é PDF pelo nome que o app dá ao arquivo', () => {
    expect(isPdfPath('h1/1733-abc.pdf')).toBe(true);
    expect(isPdfPath('h1/1733-abc.PDF')).toBe(true);
    expect(isPdfPath('h1/1733-abc.jpg')).toBe(false);
    expect(isPdfPath('h1/laudo.pdf.jpg')).toBe(false);
  });

  it('tem o cabeçalho %PDF- no começo ou depois de um pouco de lixo, até 1024 bytes', () => {
    expect(looksLikePdf(PDF)).toBe(true);
    const after = (junk: number) => new Uint8Array([...new Uint8Array(junk).fill(0x20), ...PDF]);
    expect(looksLikePdf(after(PDF_HEADER_WINDOW - 5))).toBe(true);
    expect(looksLikePdf(after(PDF_HEADER_WINDOW - 4))).toBe(false);
    expect(looksLikePdf(bytes('\x89PNG\r\n'))).toBe(false);
    expect(looksLikePdf(bytes('%PDF'))).toBe(false);
    expect(looksLikePdf(new Uint8Array())).toBe(false);
  });

  it('passa com até 10 MB e sendo PDF; o tamanho é conferido primeiro', () => {
    expect(pdfFileError(PDF.length, PDF)).toBeNull();
    expect(pdfFileError(MAX_PDF_BYTES, PDF)).toBeNull();
    expect(pdfFileError(MAX_PDF_BYTES + 1, PDF)).toBe(PDF_TOO_BIG);
    expect(pdfFileError(MAX_PDF_BYTES + 1, bytes('não é pdf'))).toBe(PDF_TOO_BIG);
    expect(pdfFileError(9, bytes('não é pdf'))).toBe(NOT_A_PDF);
    expect(pdfFileError(0, new Uint8Array())).toBe(NOT_A_PDF);
  });

  it('não conta na numeração das fotos: "Foto 2 de 2" com um PDF entre elas', () => {
    const paths = ['h1/a.jpg', 'h1/laudo.pdf', 'h1/b.jpg'];
    expect(photoPosition(paths, 'h1/a.jpg')).toEqual({ index: 0, total: 2 });
    expect(photoPosition(paths, 'h1/b.jpg')).toEqual({ index: 1, total: 2 });
    expect(photoPosition(paths, 'h1/laudo.pdf')).toBeNull();
    expect(photoPosition(paths, 'h1/sumiu.jpg')).toBeNull();
  });

  it('tem o mesmo limite no app, no bucket "health" e na função que o manda para a IA', () => {
    expect(MAX_PDF_BYTES).toBe(10 * 1024 * 1024);
    const migration = read('supabase/migrations/20261210003156_health_pdf.sql');
    expect(migration).toMatch(/set file_size_limit = 10 \* 1024 \* 1024,/);
    expect(migration).toContain("allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']");
    expect(migration).toMatch(/where id = 'health';/);
    const vision = read('supabase/functions/_shared/vision.ts');
    expect(vision).toContain('export const MAX_PDF_BYTES = 10 * 1024 * 1024;');
    expect(vision).toContain('const PDF_HEADER_WINDOW = 1024;');
    expect(PDF_HEADER_WINDOW).toBe(1024);
  });

  it('só o exame manda PDF para a IA: a função de leitura recusa o .pdf de uma ficha de treino ou de um plano', () => {
    const fn = read('supabase/functions/parse-health/index.ts');
    expect(fn).toContain("const pdf = kind === 'exam' && isPdfPath(path);");
  });
});
