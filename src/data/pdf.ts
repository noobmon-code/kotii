// O PDF de um exame: escolher no aparelho, conferir e enviar ao storage como
// está (sem reduzir, como se faz com as fotos). As regras e os textos ficam em
// domain/pdfFiles.ts.

import * as DocumentPicker from 'expo-document-picker';
import { File as DeviceFile } from 'expo-file-system';
import { Platform } from 'react-native';

import { MAX_PDF_BYTES, PDF_HEADER_WINDOW, PDF_NOT_READY, PDF_TOO_BIG, pdfFileError } from '@/domain/pdfFiles';
import { supabase } from '@/lib/supabase';

export interface PickedPdf {
  uri: string;
  name: string;
  /** O tamanho que o seletor informou (pode faltar no Android). */
  size: number | null;
  /** No navegador, o próprio arquivo escolhido. */
  file: File | null;
}

/** Abre o seletor de arquivos do aparelho só com PDFs; null se a pessoa desistir. */
export async function pickPdf(): Promise<PickedPdf | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: 'application/pdf',
    // Copiado para o cache, o arquivo pode ser lido logo (no iOS e no Android).
    copyToCacheDirectory: true,
    multiple: false,
    // No navegador, o arquivo vem como File e não é lido inteiro em base64 só para escolher.
    base64: false,
  });
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  return { uri: asset.uri, name: asset.name, size: asset.size ?? null, file: asset.file ?? null };
}

/**
 * O tamanho do arquivo sem lê-lo: o que o seletor informou; no navegador, o do próprio File; no aparelho, o do
 * arquivo copiado para o cache (o seletor do Android às vezes não diz o tamanho). null só quando nada disso responde:
 * aí o arquivo é lido e o tamanho conferido depois, como antes.
 */
export function knownPdfSize(pdf: PickedPdf): number | null {
  if (pdf.size != null) return pdf.size;
  if (pdf.file) return pdf.file.size;
  if (Platform.OS === 'web') return null;
  try {
    // Sem arquivo, ou sem como lê-lo, o módulo nativo dá null (os tipos dizem 0): nenhum dos dois é um tamanho.
    const size: number | null = new DeviceFile(pdf.uri).size;
    return typeof size === 'number' && size > 0 ? size : null;
  } catch {
    return null;
  }
}

async function pdfBytes(pdf: PickedPdf): Promise<ArrayBuffer> {
  if (pdf.file) return pdf.file.arrayBuffer();
  const response = await fetch(pdf.uri);
  return response.arrayBuffer();
}

/** O storage recusou o tipo do arquivo: o bucket ainda não aceita PDF. */
function refusedType(error: { message?: string; statusCode?: string | number }): boolean {
  return String(error.statusCode) === '415' || /mime/i.test(error.message ?? '');
}

function refusedSize(error: { message?: string; statusCode?: string | number }): boolean {
  return String(error.statusCode) === '413' || /maximum allowed size|too large/i.test(error.message ?? '');
}

/** Confere o arquivo e o envia para <bucket>/<casa>/<arquivo>.pdf; devolve o caminho. */
export async function uploadPdf(bucket: string, householdId: string, pdf: PickedPdf): Promise<string> {
  // O tamanho, lido sem abrir o arquivo, já basta para recusar: um PDF enorme não chega a ser carregado na memória.
  const size = knownPdfSize(pdf);
  if (size != null && size > MAX_PDF_BYTES) throw new Error(PDF_TOO_BIG);
  const bytes = await pdfBytes(pdf);
  const head = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, PDF_HEADER_WINDOW));
  const problem = pdfFileError(bytes.byteLength, head);
  if (problem) throw new Error(problem);
  const path = `${householdId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.pdf`;
  const { error } = await supabase.storage.from(bucket).upload(path, bytes, { contentType: 'application/pdf' });
  if (error) {
    const details = error as { message?: string; statusCode?: string | number };
    // O arquivo já passou pelo limite do app: recusado pelo tipo ou pelo tamanho, é o bucket de antes da
    // migração 20261210003156_health_pdf.sql (só fotos, até 5 MB).
    if (refusedType(details) || refusedSize(details)) throw new Error(PDF_NOT_READY);
    throw error;
  }
  return path;
}
