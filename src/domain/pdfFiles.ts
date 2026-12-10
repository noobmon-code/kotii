// O laudo de um exame em PDF, junto com as fotos: o que vale como PDF, o
// tamanho que o servidor aceita e todo texto que as telas mostram sobre ele.
// Puro: escolher, ler e enviar o arquivo ficam em data/pdf.ts.

/**
 * O maior PDF que o app manda: o limite do bucket "health" na migração
 * 20261210003156_health_pdf.sql e o `MAX_PDF_BYTES` de
 * supabase/functions/_shared/vision.ts (um teste confere os três).
 */
export const MAX_PDF_BYTES = 10 * 1024 * 1024;

/**
 * Onde o cabeçalho "%PDF-" pode estar: o padrão o põe no começo, mas os
 * leitores aceitam um pouco de lixo antes (até 1024 bytes), e alguns
 * geradores deixam.
 */
export const PDF_HEADER_WINDOW = 1024;

const HEADER = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

/** O arquivo guardado é um PDF (pelo nome que o app dá a ele: <casa>/<arquivo>.pdf). */
export function isPdfPath(path: string): boolean {
  return /\.pdf$/i.test(path);
}

/** Os primeiros bytes do arquivo têm o cabeçalho de um PDF. */
export function looksLikePdf(head: Uint8Array): boolean {
  const end = Math.min(head.length, PDF_HEADER_WINDOW) - HEADER.length;
  for (let start = 0; start <= end; start++) {
    if (HEADER.every((byte, i) => head[start + i] === byte)) return true;
  }
  return false;
}

/** Por que o arquivo não pode ir como o PDF do exame, ou null quando pode. */
export function pdfFileError(size: number, head: Uint8Array): string | null {
  if (size > MAX_PDF_BYTES) return PDF_TOO_BIG;
  if (size === 0 || !looksLikePdf(head)) return NOT_A_PDF;
  return null;
}

/**
 * O número de cada foto entre as fotos da faixa ("Foto 2 de 3"), sem contar
 * os PDFs, que não abrem no visor de fotos. Null para um PDF.
 */
export function photoPosition(paths: readonly string[], path: string): { index: number; total: number } | null {
  if (isPdfPath(path)) return null;
  const photos = paths.filter((p) => !isPdfPath(p));
  const index = photos.indexOf(path);
  return index === -1 ? null : { index, total: photos.length };
}

export const EXAM_FILES_LABEL = 'Fotos ou PDF do pedido ou laudo';
export const EXAM_FILES_SHEET_TITLE = 'Pedido ou laudo';
export const EXAM_FILES_SHEET_MESSAGE = 'Fotos de todas as páginas, ou o PDF que o laboratório mandou.';
export const CHOOSE_PDF = 'Escolher PDF';
/** A casinha de adicionar, numa faixa que aceita PDF: o texto curto e o que o leitor de tela diz. */
export const ADD_FILES_SHORT = 'Adicionar';
export const ADD_FILES_LABEL = 'Adicionar fotos ou PDF';

/** A miniatura de um PDF (ele não tem prévia): o texto na casinha, o nome e o que o toque faz. */
export const PDF_TILE_TEXT = 'PDF';
export const PDF_TILE_LABEL = 'PDF do laudo';
export const PDF_TILE_HINT = 'Abre o PDF';
export const PDF_TILE_HINT_REMOVABLE = 'Abre ou remove o PDF';
export const PDF_MENU_TITLE = 'PDF do laudo';
export const OPEN_PDF = 'Abrir o PDF';
export const REMOVE_PDF = 'Remover o PDF';

export const PDF_TOO_BIG = 'O PDF tem mais de 10 MB. Mande um arquivo menor ou fotos das páginas.';
export const NOT_A_PDF = 'Este arquivo não é um PDF. Escolha o PDF do laudo ou mande fotos das páginas.';
/** O servidor ainda não aceita PDF (antes da migração 20261210003156_health_pdf.sql). */
export const PDF_NOT_READY = 'O Kotii ainda não aceita PDF aqui. Por enquanto, mande fotos das páginas.';
export const PDF_UPLOAD_FAILED_TITLE = 'Não foi possível enviar o PDF';
export const PDF_PICK_FAILED_TITLE = 'Não foi possível abrir o arquivo';
export const PDF_OPEN_FAILED_TITLE = 'Não deu para abrir o PDF';
export const PDF_OPEN_FAILED = 'Confira a internet e tente de novo.';
/** Quanto a assinatura de uma URL nova espera antes de desistir (com a aba do PDF aberta em branco, no navegador). */
export const PDF_SIGN_TIMEOUT_MS = 15_000;
/** No navegador, a aba do PDF não abriu: ele bloqueou a janela. */
export const PDF_TAB_BLOCKED = 'O navegador não deixou abrir outra aba. Permita janelas do Kotii e toque de novo.';
