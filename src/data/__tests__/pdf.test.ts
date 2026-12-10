import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { MAX_PDF_BYTES, NOT_A_PDF, PDF_NOT_READY, PDF_TOO_BIG } from '@/domain/pdfFiles';

import { knownPdfSize, pickPdf, uploadPdf, type PickedPdf } from '../pdf';

// O PDF do exame com o seletor e o storage de mentira: o que é recusado antes de ler ou de enviar, o caminho e o tipo
// com que vai, e o bucket de antes da migração, que recusa o PDF.

type Upload = { error: unknown };
const mockUpload = jest.fn(async (_bucket: string, _path: string, _body: unknown, _options: unknown): Promise<Upload> => ({ error: null }));
jest.mock('@/lib/supabase', () => ({
  supabase: {
    storage: {
      from: (bucket: string) => ({
        upload: (path: string, body: unknown, options: unknown) => mockUpload(bucket, path, body, options),
      }),
    },
  },
}));

const mockGetDocument = jest.fn(async (_options: unknown): Promise<unknown> => ({ canceled: true, assets: null }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: (options: unknown) => mockGetDocument(options) }));

// O arquivo copiado para o cache, no aparelho: só o tamanho (null, ou 0 nos tipos, quando não dá para ler).
let mockDeviceSize: number | null = 0;
const mockDeviceFile = jest.fn((uri: string) => ({ uri, size: mockDeviceSize }));
jest.mock('expo-file-system', () => ({
  File: function DeviceFile(this: unknown, uri: string) {
    return mockDeviceFile(uri);
  },
}));

const PDF_TEXT = '%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF';

function file(text: string, size?: number): PickedPdf {
  const content = new TextEncoder().encode(text);
  // O File do navegador: só o que o upload usa.
  const fake = { arrayBuffer: async () => content.buffer.slice(0) } as unknown as File;
  return { uri: 'blob:laudo', name: 'laudo.pdf', size: size ?? content.length, file: fake };
}

beforeEach(() => {
  mockUpload.mockClear();
  mockGetDocument.mockClear();
});

describe('escolher o PDF', () => {
  it('abre o seletor só com PDF, um arquivo, sem ler em base64 no navegador', async () => {
    expect(await pickPdf()).toBeNull();
    expect(mockGetDocument).toHaveBeenCalledWith({
      type: 'application/pdf',
      copyToCacheDirectory: true,
      multiple: false,
      base64: false,
    });
  });

  it('devolve o arquivo escolhido; sem tamanho, fica null', async () => {
    mockGetDocument.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/laudo.pdf', name: 'laudo.pdf', lastModified: 1 }],
    });
    expect(await pickPdf()).toEqual({ uri: 'file:///cache/laudo.pdf', name: 'laudo.pdf', size: null, file: null });
  });
});

describe('enviar o PDF', () => {
  it('vai como está, para <casa>/<arquivo>.pdf, com o tipo application/pdf', async () => {
    const path = await uploadPdf('health', 'h1', file(PDF_TEXT));
    expect(path).toMatch(/^h1\/\d+-[a-z0-9]+\.pdf$/);
    const [bucket, sent, body, options] = mockUpload.mock.calls[0];
    expect(bucket).toBe('health');
    expect(sent).toBe(path);
    expect(new TextDecoder().decode(body as ArrayBuffer)).toBe(PDF_TEXT);
    expect(options).toEqual({ contentType: 'application/pdf' });
  });

  it('no aparelho, lê o arquivo pelo endereço que o seletor deu', async () => {
    const content = new TextEncoder().encode(PDF_TEXT);
    const fetchMock = jest.fn(async (_uri: string) => ({ arrayBuffer: async () => content.buffer.slice(0) }));
    const original = global.fetch;
    global.fetch = fetchMock as unknown as typeof fetch;
    try {
      await uploadPdf('health', 'h1', { uri: 'file:///cache/laudo.pdf', name: 'laudo.pdf', size: null, file: null });
    } finally {
      global.fetch = original;
    }
    expect(fetchMock).toHaveBeenCalledWith('file:///cache/laudo.pdf');
    expect(mockUpload).toHaveBeenCalledTimes(1);
  });

  it('no aparelho, sem o tamanho do seletor, o tamanho do arquivo no cache recusa o PDF grande antes de lê-lo', async () => {
    const fetchMock = jest.fn(async (_uri: string) => ({ arrayBuffer: async () => new ArrayBuffer(0) }));
    const original = global.fetch;
    global.fetch = fetchMock as unknown as typeof fetch;
    mockDeviceSize = MAX_PDF_BYTES + 1;
    try {
      await expect(
        uploadPdf('health', 'h1', { uri: 'file:///cache/enorme.pdf', name: 'enorme.pdf', size: null, file: null }),
      ).rejects.toThrow(PDF_TOO_BIG);
    } finally {
      global.fetch = original;
      mockDeviceSize = 0;
    }
    expect(mockDeviceFile).toHaveBeenCalledWith('file:///cache/enorme.pdf');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it('o tamanho sem ler o arquivo: o do seletor, o do File do navegador, o do cache do aparelho; 0 não é tamanho', () => {
    mockDeviceFile.mockClear();
    const picked = { uri: 'file:///cache/laudo.pdf', name: 'laudo.pdf', file: null };
    expect(knownPdfSize({ ...picked, size: 1234 })).toBe(1234);
    expect(knownPdfSize({ ...picked, size: null, file: { size: 99 } as File })).toBe(99);
    expect(mockDeviceFile).not.toHaveBeenCalled();
    mockDeviceSize = 5000;
    expect(knownPdfSize({ ...picked, size: null })).toBe(5000);
    mockDeviceSize = 0;
    expect(knownPdfSize({ ...picked, size: null })).toBeNull();
    mockDeviceSize = null;
    expect(knownPdfSize({ ...picked, size: null })).toBeNull();
    mockDeviceSize = 0;
    mockDeviceFile.mockImplementationOnce(() => {
      throw new Error('sem acesso');
    });
    expect(knownPdfSize({ ...picked, size: null })).toBeNull();
  });

  it('recusa sem enviar o que passa de 10 MB (pelo tamanho informado, sem ler) e o que não é PDF', async () => {
    const big = file(PDF_TEXT, MAX_PDF_BYTES + 1);
    const read = jest.spyOn(big.file as File, 'arrayBuffer');
    await expect(uploadPdf('health', 'h1', big)).rejects.toThrow(PDF_TOO_BIG);
    expect(read).not.toHaveBeenCalled();
    await expect(uploadPdf('health', 'h1', file('<html>oi</html>'))).rejects.toThrow(NOT_A_PDF);
    await expect(uploadPdf('health', 'h1', file(''))).rejects.toThrow(NOT_A_PDF);
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it('o bucket de antes da migração recusa o tipo ou o tamanho: diz que ainda não aceita PDF', async () => {
    mockUpload.mockResolvedValueOnce({ error: { statusCode: '415', message: 'mime type application/pdf is not supported' } });
    await expect(uploadPdf('health', 'h1', file(PDF_TEXT))).rejects.toThrow(PDF_NOT_READY);
    mockUpload.mockResolvedValueOnce({ error: { statusCode: '413', message: 'The object exceeded the maximum allowed size' } });
    await expect(uploadPdf('health', 'h1', file(PDF_TEXT))).rejects.toThrow(PDF_NOT_READY);
  });

  it('outro erro do storage segue como veio', async () => {
    const error = Object.assign(new Error('new row violates row-level security policy'), { statusCode: '403' });
    mockUpload.mockResolvedValueOnce({ error });
    await expect(uploadPdf('health', 'h1', file(PDF_TEXT))).rejects.toBe(error);
  });
});
