import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { signedImageUrl } from '@/data/images';
import {
  ADD_FILES_LABEL,
  ADD_FILES_SHORT,
  isPdfPath,
  OPEN_PDF,
  PDF_MENU_TITLE,
  PDF_OPEN_FAILED,
  PDF_OPEN_FAILED_TITLE,
  PDF_SIGN_TIMEOUT_MS,
  PDF_TAB_BLOCKED,
  PDF_TILE_HINT,
  PDF_TILE_HINT_REMOVABLE,
  PDF_TILE_LABEL,
  PDF_TILE_TEXT,
  photoPosition,
  REMOVE_PDF,
} from '@/domain/pdfFiles';
import { openDocument, openDocumentTab } from '@/lib/openLink';
import { ActionSheet } from '@/ui/ActionSheet';
import { notify, notifyWhenVisible } from '@/ui/dialogs';
import { Icon, IconButton, Row, Text } from '@/ui/primitives';
import { SheetModal } from '@/ui/SheetModal';
import { radius, space, useColors } from '@/ui/theme';

const THUMB = 84;
// A URL assinada vale 10 minutos.
const URL_STALE_MS = 8 * 60_000;

function photoUrlKey(bucket: string, path: string | null) {
  return ['photoUrl', bucket, path] as const;
}

function usePhotoUrl(bucket: string, path: string | null, { keepFresh = false }: { keepFresh?: boolean } = {}) {
  return useQuery({
    queryKey: photoUrlKey(bucket, path),
    enabled: Boolean(path),
    staleTime: URL_STALE_MS,
    // O PDF abre pela URL guardada, sem esperar uma assinatura nova: assinada de novo a cada 8 minutos, ela não vence
    // com a tela aberta, como venceria só com o staleTime (que só volta a buscar ao montar, focar ou reconectar).
    refetchInterval: keepFresh ? URL_STALE_MS : false,
    queryFn: async () => signedImageUrl(bucket, path!),
  });
}

/** A promessa, ou null se ela não responder em `ms` (o que ela der depois é ignorado). */
function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}

/** A URL assinada de fato e há menos de `URL_STALE_MS`: ainda vale para abrir agora. */
function validUrl(state: { data?: string | null; dataUpdatedAt: number } | undefined): string | null {
  return state?.data && Date.now() - state.dataUpdatedAt < URL_STALE_MS ? state.data : null;
}

/**
 * Miniaturas das fotos de um documento; toque abre em tela cheia (no computador, numa caixa grande no meio da janela).
 * Um PDF (só o exame aceita: `pdf`) aparece como uma casinha sem prévia e abre fora do app, no leitor de PDF.
 */
export function PhotoStrip({
  bucket,
  paths,
  onAdd,
  onRemove,
  busy,
  pdf = false,
}: {
  /** Bucket privado onde as fotos estão ("health", "documents"). */
  bucket: string;
  paths: string[];
  onAdd?: () => void;
  onRemove?: (path: string) => void;
  busy?: boolean;
  /** A faixa aceita PDF (o exame): a casinha de adicionar diz "fotos ou PDF". */
  pdf?: boolean;
}) {
  const c = useColors();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [pdfMenu, setPdfMenu] = useState<string | null>(null);
  const position = open ? photoPosition(paths, open) : null;

  async function openPdf(path: string) {
    const key = photoUrlKey(bucket, path);
    // No navegador, a aba abre já no toque, antes de qualquer espera: aberta depois de assinar a URL, o navegador a
    // bloquearia como janela não pedida, sem aviso (openDocumentTab). Bloqueada mesmo assim, a pessoa fica sabendo.
    const web = Platform.OS === 'web';
    const tab = web ? openDocumentTab() : null;
    if (web && !tab) {
      notify(PDF_OPEN_FAILED_TITLE, PDF_TAB_BLOCKED);
      return;
    }
    // A URL já veio com a miniatura. Só vale a que foi assinada de fato e há menos de 8 minutos (ela vence em 10);
    // senão, assina de novo agora, sem o cache: uma assinatura que falhou fica guardada como null e não pode
    // responder ao "tente de novo". A assinatura vai mesmo sem internet (networkMode 'always': falha na hora, em vez
    // de esperar parada a conexão e a aba do Kotii voltar à vista) e tem um tempo para responder, para a aba aberta
    // em branco não ficar esperando.
    const url =
      validUrl(queryClient.getQueryState<string | null>(key)) ??
      (await within(
        queryClient.fetchQuery({
          queryKey: key,
          queryFn: () => signedImageUrl(bucket, path),
          staleTime: 0,
          networkMode: 'always',
        }),
        PDF_SIGN_TIMEOUT_MS,
      ));
    if (tab) {
      if (url && tab.show(url)) return;
      // A aba em branco sai (o show que falha já a fechou), e o aviso espera a aba do Kotii voltar à frente.
      if (!url) tab.close();
      notifyWhenVisible(PDF_OPEN_FAILED_TITLE, PDF_OPEN_FAILED);
      return;
    }
    if (!url || !(await openDocument(url))) notify(PDF_OPEN_FAILED_TITLE, PDF_OPEN_FAILED);
  }

  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
        {paths.map((path) =>
          isPdfPath(path) ? (
            <PdfThumb
              key={path}
              bucket={bucket}
              path={path}
              removable={Boolean(onRemove)}
              onPress={() => {
                if (onRemove) setPdfMenu(path);
                else openPdf(path);
              }}
            />
          ) : (
            <Thumb key={path} bucket={bucket} path={path} onPress={() => setOpen(path)} />
          ),
        )}
        {onAdd ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={pdf ? ADD_FILES_LABEL : 'Adicionar fotos'}
            onPress={onAdd}
            disabled={busy}
            style={[styles.thumb, styles.add, { borderColor: c.border, backgroundColor: c.glassStrong }]}>
            {busy ? (
              <ActivityIndicator color={c.primary} />
            ) : (
              <Icon name={pdf ? 'paperclip' : 'camera-plus-outline'} color="primary" />
            )}
            <Text variant="small">{busy ? 'Enviando' : pdf ? ADD_FILES_SHORT : 'Fotos'}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
      <Viewer
        bucket={bucket}
        path={position ? open : null}
        title={position ? `Foto ${position.index + 1} de ${position.total}` : ''}
        onClose={() => setOpen(null)}
        onRemove={
          onRemove && open !== null
            ? () => {
                onRemove(open);
                setOpen(null);
              }
            : undefined
        }
      />
      {onRemove ? (
        <ActionSheet
          visible={pdfMenu !== null}
          onClose={() => setPdfMenu(null)}
          title={PDF_MENU_TITLE}
          actions={
            pdfMenu
              ? [
                  { label: OPEN_PDF, icon: 'open-in-new', onPress: () => openPdf(pdfMenu) },
                  { label: REMOVE_PDF, icon: 'trash-can-outline', destructive: true, onPress: () => onRemove(pdfMenu) },
                ]
              : []
          }
        />
      ) : null}
    </>
  );
}

function Thumb({ bucket, path, onPress }: { bucket: string; path: string; onPress: () => void }) {
  const c = useColors();
  const url = usePhotoUrl(bucket, path);
  return (
    <Pressable accessibilityRole="imagebutton" accessibilityLabel="Ver foto" onPress={onPress}>
      <View style={[styles.thumb, { backgroundColor: c.surfaceAlt, borderColor: c.border }]}>
        {url.data ? <Image source={{ uri: url.data }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      </View>
    </Pressable>
  );
}

function PdfThumb({
  bucket,
  path,
  removable,
  onPress,
}: {
  bucket: string;
  path: string;
  removable: boolean;
  onPress: () => void;
}) {
  const c = useColors();
  // Sem prévia: a URL só é buscada para já estar pronta (e valendo) no toque.
  usePhotoUrl(bucket, path, { keepFresh: true });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={PDF_TILE_LABEL}
      accessibilityHint={removable ? PDF_TILE_HINT_REMOVABLE : PDF_TILE_HINT}
      onPress={onPress}>
      <View style={[styles.thumb, styles.pdf, { backgroundColor: c.surfaceAlt, borderColor: c.border }]}>
        <Icon name="file-pdf-box" size={34} color="primary" />
        <Text variant="small">{PDF_TILE_TEXT}</Text>
      </View>
    </Pressable>
  );
}

function Viewer({
  bucket,
  path,
  title,
  onClose,
  onRemove,
}: {
  bucket: string;
  path: string | null;
  title: string;
  onClose: () => void;
  onRemove?: () => void;
}) {
  const url = usePhotoUrl(bucket, path);
  return (
    // Fecha pelo X e, no navegador, pelo Esc (e pelo voltar do Android).
    <SheetModal visible={Boolean(path)} photo onClose={onClose}>
      <Row style={styles.header}>
        <Text variant="heading" style={styles.flex}>
          {title}
        </Text>
        {onRemove ? <IconButton icon="trash-can-outline" label="Remover foto" color="danger" onPress={onRemove} /> : null}
        <IconButton icon="close" label="Fechar" onPress={onClose} />
      </Row>
      {path && url.data ? <Image source={{ uri: url.data }} style={styles.flex} contentFit="contain" /> : null}
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  strip: { gap: space.sm },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  pdf: { alignItems: 'center', justifyContent: 'center', gap: space.xs },
  add: { alignItems: 'center', justifyContent: 'center', gap: space.xs, borderStyle: 'dashed', borderWidth: 1 },
  header: { padding: space.lg },
});
