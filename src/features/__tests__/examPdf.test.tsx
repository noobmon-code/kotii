import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import ExamScreen from '@/app/exame/[id]';
import { readHealthDocument, useSaveExam } from '@/data/health';
import { removeImages } from '@/data/images';
import { pickPdf, uploadPdf } from '@/data/pdf';
import {
  ADD_FILES_LABEL,
  CHOOSE_PDF,
  EXAM_FILES_LABEL,
  OPEN_PDF,
  PDF_MENU_TITLE,
  PDF_NOT_READY,
  PDF_TILE_LABEL,
  PDF_UPLOAD_FAILED_TITLE,
  REMOVE_PDF,
} from '@/domain/pdfFiles';
import { PhotoStrip } from '@/features/PhotoStrip';
import { openDocument } from '@/lib/openLink';
import { ActionSheet, type SheetAction } from '@/ui/ActionSheet';
import { askYesNo, notify } from '@/ui/dialogs';
import { SheetModal } from '@/ui/SheetModal';

// O laudo do exame em PDF: a opção no menu de fotos do exame, o envio, a leitura com IA que vem junto, a casinha do
// PDF na faixa (abrir e remover) e as fotos ao lado dele. O seletor, o storage e a IA são de mentira.

const mockExam = {
  id: 'e1',
  person_id: 'p1',
  title: 'Hemograma',
  status: 'realizado',
  exam_date: '2026-12-01',
  requested_by: null,
  lab: null,
  notes: null,
  file_paths: ['h1/foto.jpg'],
  results: [],
  created_at: '2026-12-01T10:00:00Z',
};
const mockPerson = {
  id: 'p1',
  name: 'Ana',
  kind: 'pessoa',
  birth_date: null,
  species: null,
  blood_type: null,
  allergies: null,
  conditions: null,
  health_plan: null,
  health_plan_number: null,
  notes: null,
  member_user_id: null,
};
const mockSave = { mutate: jest.fn(), isPending: false };

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: 'e1' }),
}));
jest.mock('@/data/health', () => ({
  useExam: () => ({ isPending: false, isError: false, data: mockExam }),
  usePeople: () => ({ isPending: false, isError: false, data: [mockPerson] }),
  useSaveExam: jest.fn(() => mockSave),
  useDeleteExam: () => ({ mutate: jest.fn() }),
  readHealthDocument: jest.fn(async () => ({
    kind: 'laudo',
    title: 'Hemograma',
    exam_date: null,
    lab: null,
    requested_by: null,
    requested_exams: [],
    results: [],
  })),
}));
jest.mock('@/data/images', () => ({
  signedImageUrl: async (_bucket: string, path: string) => `https://arquivos/${path}`,
  uploadImages: jest.fn(async () => []),
  removeImages: jest.fn(async () => undefined),
  pickImages: jest.fn(async () => []),
}));
jest.mock('@/data/pdf', () => ({
  pickPdf: jest.fn(async () => ({ uri: 'blob:laudo', name: 'laudo.pdf', size: 1000, file: null })),
  uploadPdf: jest.fn(async () => 'h1/123-abc.pdf'),
}));
jest.mock('@/lib/auth', () => ({ useHouseholdId: () => 'h1' }));
jest.mock('@/lib/supabase', () => ({ errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)) }));
jest.mock('@/lib/openLink', () => ({ openDocument: jest.fn(async () => true) }));
jest.mock('@/ui/dialogs', () => ({
  askYesNo: jest.fn(async () => false),
  notify: jest.fn(),
  confirmAction: jest.fn(),
}));
jest.mock('@/ui/Backdrop', () => ({ Backdrop: () => null }));
// A tela de espera da leitura usa o reanimated, que não roda aqui.
jest.mock('@/ui/NukeLive', () => ({ NukeLive: () => null }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => ({ __esModule: true, default: () => null }));

let client: QueryClient;
let tree: ReactTestRenderer;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  notifyManager.setScheduler(queueMicrotask);
  jest.mocked(askYesNo).mockClear();
  jest.mocked(notify).mockClear();
  jest.mocked(openDocument).mockClear();
  jest.mocked(uploadPdf).mockClear();
  jest.mocked(pickPdf).mockClear();
  jest.mocked(readHealthDocument).mockClear();
  jest.mocked(removeImages).mockClear();
  mockSave.mutate.mockClear();
});

afterEach(() => {
  act(() => tree?.unmount());
  client.clear();
});

async function render(element: ReactElement) {
  await act(async () => {
    tree = create(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
  });
}

const labelled = (label: string) =>
  tree.root.findAll((node) => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function');
const sheets = () => tree.root.findAllByType(ActionSheet);
const sheetTitled = (title: string) => sheets().find((sheet) => sheet.props.title === title)!;
const action = (sheet: ReactTestInstance, label: string) =>
  (sheet.props.actions as SheetAction[]).find((a) => a.label === label);
const texts = (node: ReactTestInstance) =>
  node.findAll((n) => typeof n.props.children === 'string').map((n) => n.props.children as string);

describe('o PDF no exame', () => {
  it('o menu do exame oferece "Escolher PDF"; o PDF vai para o exame e a leitura com IA é oferecida com ele', async () => {
    await render(<ExamScreen />);
    expect(texts(tree.root)).toContain(EXAM_FILES_LABEL);
    await act(async () => labelled(ADD_FILES_LABEL)[0].props.onPress());
    const menu = sheetTitled('Pedido ou laudo');
    expect(menu.props.visible).toBe(true);
    expect((menu.props.actions as SheetAction[]).map((a) => a.label)).toEqual([
      'Tirar fotos',
      'Escolher da galeria',
      CHOOSE_PDF,
    ]);
    jest.mocked(askYesNo).mockResolvedValueOnce(true);
    await act(async () => action(menu, CHOOSE_PDF)!.onPress());
    await act(async () => undefined);
    expect(uploadPdf).toHaveBeenCalledWith('health', 'h1', { uri: 'blob:laudo', name: 'laudo.pdf', size: 1000, file: null });
    expect(jest.mocked(askYesNo).mock.calls[0].slice(0, 2)).toEqual(['PDF adicionado', 'Ler o documento com IA e preencher os campos?']);
    // A leitura leva a foto que já estava e o PDF novo.
    expect(readHealthDocument).toHaveBeenCalledWith('exam', ['h1/foto.jpg', 'h1/123-abc.pdf']);
    expect(labelled(PDF_TILE_LABEL)).toHaveLength(1);

    // Salvo, o exame guarda o PDF junto com as fotos.
    const button = tree.root.findAll((n) => n.props.title === 'Salvar exame' && typeof n.props.onPress === 'function')[0];
    await act(async () => button.props.onPress());
    expect(jest.mocked(useSaveExam)).toHaveBeenCalled();
    expect(mockSave.mutate.mock.calls[0][0]).toMatchObject({ values: { file_paths: ['h1/foto.jpg', 'h1/123-abc.pdf'] } });
  });

  it('desistir do seletor não envia nada; o envio recusado diz por quê e não oferece leitura', async () => {
    await render(<ExamScreen />);
    await act(async () => labelled(ADD_FILES_LABEL)[0].props.onPress());
    jest.mocked(pickPdf).mockResolvedValueOnce(null);
    await act(async () => action(sheetTitled('Pedido ou laudo'), CHOOSE_PDF)!.onPress());
    expect(uploadPdf).not.toHaveBeenCalled();

    jest.mocked(uploadPdf).mockRejectedValueOnce(new Error(PDF_NOT_READY));
    await act(async () => action(sheetTitled('Pedido ou laudo'), CHOOSE_PDF)!.onPress());
    await act(async () => undefined);
    expect(notify).toHaveBeenCalledWith(PDF_UPLOAD_FAILED_TITLE, PDF_NOT_READY);
    expect(askYesNo).not.toHaveBeenCalled();
    expect(labelled(PDF_TILE_LABEL)).toHaveLength(0);
  });
});

describe('a casinha do PDF na faixa', () => {
  it('no formulário, abre um menu: "Abrir o PDF" abre a URL assinada fora do app, "Remover o PDF" tira da faixa', async () => {
    const onRemove = jest.fn();
    await render(<PhotoStrip bucket="health" paths={['h1/a.jpg', 'h1/laudo.pdf', 'h1/b.jpg']} onRemove={onRemove} pdf />);
    await act(async () => undefined);
    await act(async () => labelled(PDF_TILE_LABEL)[0].props.onPress());
    const menu = sheetTitled(PDF_MENU_TITLE);
    expect(menu.props.visible).toBe(true);
    await act(async () => action(menu, OPEN_PDF)!.onPress());
    expect(openDocument).toHaveBeenCalledWith('https://arquivos/h1/laudo.pdf');
    expect(action(menu, REMOVE_PDF)!.destructive).toBe(true);
    await act(async () => action(menu, REMOVE_PDF)!.onPress());
    expect(onRemove).toHaveBeenCalledWith('h1/laudo.pdf');
    // O PDF não abre no visor de fotos.
    expect(tree.root.findByType(SheetModal).props.visible).toBe(false);
  });

  it('só para ver (sem remover), o toque abre o PDF direto; sem conseguir abrir, avisa', async () => {
    await render(<PhotoStrip bucket="health" paths={['h1/laudo.pdf']} />);
    await act(async () => undefined);
    await act(async () => labelled(PDF_TILE_LABEL)[0].props.onPress());
    expect(openDocument).toHaveBeenCalledWith('https://arquivos/h1/laudo.pdf');
    expect(sheets()).toHaveLength(0);
    jest.mocked(openDocument).mockResolvedValueOnce(false);
    await act(async () => labelled(PDF_TILE_LABEL)[0].props.onPress());
    expect(notify).toHaveBeenCalledWith('Não deu para abrir o PDF', 'Confira a internet e tente de novo.');
  });

  it('as fotos ao lado do PDF contam só entre elas: "Foto 2 de 2"', async () => {
    await render(<PhotoStrip bucket="health" paths={['h1/a.jpg', 'h1/laudo.pdf', 'h1/b.jpg']} />);
    const photos = labelled('Ver foto');
    expect(photos).toHaveLength(2);
    await act(async () => photos[1].props.onPress());
    const viewer = tree.root.findByType(SheetModal);
    expect(viewer.props.visible).toBe(true);
    expect(texts(viewer)).toContain('Foto 2 de 2');
  });

  it('a faixa que não aceita PDF segue dizendo "Fotos"', async () => {
    await render(<PhotoStrip bucket="documents" paths={[]} onAdd={jest.fn()} />);
    expect(labelled('Adicionar fotos')).toHaveLength(1);
    expect(labelled(ADD_FILES_LABEL)).toHaveLength(0);
  });
});
