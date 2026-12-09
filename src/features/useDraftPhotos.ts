import { useEffect, useRef, useState } from 'react';

import { removeImages, uploadImages } from '@/data/images';
import { type PickedPdf, uploadPdf } from '@/data/pdf';
import { PDF_UPLOAD_FAILED_TITLE } from '@/domain/pdfFiles';
import { useHouseholdId } from '@/lib/auth';
import { errorMessage } from '@/lib/supabase';
import { notify } from '@/ui/dialogs';

/**
 * Fotos (e, no exame, o PDF do laudo) de um formulário que ainda pode ser
 * cancelado. As enviadas nesta edição somem do storage se a pessoa sair sem
 * salvar; as removidas só somem depois de salvar (`commit`).
 */
export function useDraftPhotos(bucket: string, initial: string[]) {
  const householdId = useHouseholdId();
  const [paths, setPathsState] = useState(initial);
  // A lista de agora, também para quem a lê depois de esperar: um envio que termina monta a lista nova sobre ela, e
  // não sobre a do toque que o começou (o que se removeu durante o envio, e um PDF de 10 MB demora, voltaria).
  const latest = useRef(initial);
  const setPaths = (next: string[]) => {
    latest.current = next;
    setPathsState(next);
  };
  const [uploading, setUploading] = useState(false);
  const unsaved = useRef<string[]>([]);
  const removed = useRef<string[]>([]);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      removeImages(bucket, unsaved.current).catch(() => undefined);
    };
  }, [bucket]);

  /** Envia e devolve a lista nova de arquivos, ou null se falhar. */
  async function addWith(upload: (householdId: string) => Promise<string[]>, failedTitle: string): Promise<string[] | null> {
    if (!householdId) return null;
    setUploading(true);
    try {
      const added = await upload(householdId);
      // Saiu da tela durante o envio: ninguém vai salvar esses arquivos.
      if (!mounted.current) {
        await removeImages(bucket, added).catch(() => undefined);
        return null;
      }
      unsaved.current.push(...added);
      const next = [...latest.current, ...added];
      setPaths(next);
      return next;
    } catch (err) {
      if (mounted.current) notify(failedTitle, errorMessage(err));
      return null;
    } finally {
      if (mounted.current) setUploading(false);
    }
  }

  /** Envia as fotos e devolve a lista nova, ou null se falhar. */
  function add(uris: string[]): Promise<string[] | null> {
    return addWith((household) => uploadImages(bucket, household, uris), 'Não foi possível enviar as fotos');
  }

  /** Envia o PDF como está e devolve a lista nova, ou null se falhar. */
  function addPdf(pdf: PickedPdf): Promise<string[] | null> {
    return addWith(async (household) => [await uploadPdf(bucket, household, pdf)], PDF_UPLOAD_FAILED_TITLE);
  }

  function remove(path: string) {
    setPaths(latest.current.filter((p) => p !== path));
    if (unsaved.current.includes(path)) {
      unsaved.current = unsaved.current.filter((p) => p !== path);
      removeImages(bucket, [path]).catch(() => undefined);
    } else {
      removed.current.push(path);
    }
  }

  /** Depois de salvar: as novas passam a ser do registro; as removidas saem. */
  function commit() {
    unsaved.current = [];
    removeImages(bucket, removed.current).catch(() => undefined);
    removed.current = [];
  }

  /** Enviadas nesta edição e ainda não salvas (para apagar junto com o registro). */
  function pending(): string[] {
    return unsaved.current;
  }

  return { paths, uploading, add, addPdf, remove, commit, pending };
}
