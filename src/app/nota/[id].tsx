import { onlineManager, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { useFreezePantryItems, useFreezer } from '@/data/freezer';
import { fetchPantryNear } from '@/data/home';
import { loadLearnedAbbreviations, useLearnedAbbreviations } from '@/data/learnedAbbreviations';
import {
  useListLinks,
  useOpenListItems,
  usePriceObservations,
  useProducts,
  usePurchaseRecords,
  useStores,
} from '@/data/market';
import {
  newReceiptItemId,
  ReceiptCorrectionRefused,
  receiptImageUrl,
  useAddConfirmedReceiptItem,
  useChangeReceiptItemProduct,
  useConfirmedNear,
  useConfirmReceipt,
  useCorrectReceipt,
  useDeleteReceipt,
  useDeleteReceiptItem,
  useFillReceiptItemValue,
  useReceipt,
  useReceiptCorrectionsAvailable,
  useReceiptReadAt,
  useSaveReceiptItem,
  useSaveReceiptWeight,
  useSetReceiptItemPack,
  useSetReceiptStore,
  useSetReceiptTotal,
  useUpdateReceipt,
  type ItemValues,
  type ReceiptCorrection,
  type StoreChoice,
} from '@/data/receipts';
import { useJevAllowed, useJevMatches } from '@/data/jevMatch';
import { joinNames, receiptPantryRepeats } from '@/domain/cartPantry';
import { CATEGORIES, getCategory } from '@/domain/categories';
import { COMMON_ITEMS } from '@/domain/commonItems';
import { formatBRDate, formatShortDate, toISODate } from '@/domain/dates';
import { DESKTOP_PANEL_SIDE_WIDTH } from '@/domain/desktop';
import { duplicateReceiptNotice, findDuplicateReceipt } from '@/domain/duplicateReceipt';
import { receiptSavedText } from '@/domain/finishPurchase';
import { repeatFreezeFailedText, repeatFreezes, type FreezeDays, type RepeatFreeze } from '@/domain/freezer';
import { jevLines, jevSuggestion } from '@/domain/jevMatch';
import {
  applyListChoices,
  forgottenLinks,
  LinkIndex,
  listRemovals,
  matchListItems,
  receiptLineName,
  receiptLineNames,
  type ListChoice,
  type ReceiptLine,
} from '@/domain/listLinks';
import { formatBRL } from '@/domain/money';
import { describePriceAlert, priceAlerts, totalSaving, type AlertItem, type PriceAlert } from '@/domain/priceAlert';
import {
  addedItemHint,
  confirmUnpricedQuestion,
  gapNotices,
  hasReceiptTotal,
  ITEM_SAVED_NOT_SHOWN,
  OTHER_ITEM_SAVING,
  pendingUnpriced,
  quantityText,
  readReceiptTotal,
  RECEIPT_BEING_UPDATED,
  RECEIPT_CAUGHT_UP,
  RECEIPT_REREAD_FAILED,
  RECEIPT_STILL_BEHIND,
  RECEIPT_TOTAL_HINT,
  RECEIPT_TOTAL_LABEL,
  receiptGap,
  receiptTotalAccess,
  receiptTotalField,
  receiptTotalText,
  SAVE_TOTAL_LABEL,
  unpricedPrompt,
  UNPRICED_LABEL,
  VALUE_NOT_SAVED,
  VALUE_SAVED_NOT_SHOWN,
  type GapSuggestion,
  type UnpricedPrompt,
} from '@/domain/receiptGap';
import {
  CONFIRMED_EDIT_NOTE,
  CORRECTION_NOT_SAVED,
  INVALID_DATE,
  purchaseDateChange,
  RECEIPT_GONE,
  receiptEditing,
  receiptTotalChange,
} from '@/domain/receiptEdit';
import { asksPackCount, packCountOf, packLabel, packLine, PACK_CHOICES, PACK_LINE_CHANGED, PACK_QUESTION, PACK_SAVED_NOT_SHOWN, PACK_UNREADABLE, readPackCount } from '@/domain/packCount';
import {
  ADD_ITEM_ACCESSIBILITY,
  ADD_ITEM_NEEDS_VALUE,
  ADD_ITEM_PICKER_TITLE,
  addedItemPantry,
  addedItemPantryDefault,
  addedItemRequest,
  addedProduct,
  ADDED_BEFORE,
  addItemPickerMessage,
  addItemProductLine,
  addItemSummary,
  CHANGE_PRODUCT_TITLE,
  changeProductButton,
  changeProductMessage,
  CORRECTION_STALE,
  correctionActions,
  correctionCatchUp,
  correctionNameChoice,
  correctionNotice,
  correctionOffline,
  leftProductShown,
  newProductCategory,
  NO_NOTE_NAMES,
  PRODUCT_SAVED_NOT_SHOWN,
  productCorrection,
  suggestionSubtitle,
  type AddedItemPantryChoice,
  type AddedItemRequest,
  type AddedProduct,
  type CorrectionAction,
  type CorrectionLine,
} from '@/domain/receiptCorrection';
import { hasNoValue } from '@/domain/receiptItem';
import {
  asksWeight,
  readWeight,
  weighedLine,
  weightQuestion,
  WEIGHT_LINE_CHANGED,
  WEIGHT_NOT_READ,
  WEIGHT_PLACEHOLDER,
  WEIGHT_SAVED_NOT_SHOWN,
  WEIGHT_UNREADABLE,
} from '@/domain/receiptWeight';
import {
  BULK_SUGGESTIONS_FROM,
  bulkSuggestionButton,
  bulkSuggestionText,
  bulkUndoButton,
  bulkUsedText,
  houseNameOverride,
  keptName,
  noteNames,
  productsByItem,
  receiptNameSuggestion,
  sameProduct,
  typedNameActions,
  withEntry,
} from '@/domain/receiptNames';
import {
  buildConfirmPayload,
  allArrived,
  confirmBlock,
  GONE_CHOICE_HINT,
  goneProducts,
  REFRESH_FAILED_NOTICE,
  resolveItem,
  toggleFrozen,
  type CatalogProduct,
  type ConfirmItem,
  type ItemOverride,
  type ProductChoice,
  type ResolvedItem,
} from '@/domain/receiptReview';
import {
  existingNameLabel,
  indexNames,
  nameCandidates,
  nameSourceLabel,
  sameListedName,
  similarNameHint,
  similarNames,
  type NameCandidate,
  type SimilarName,
} from '@/domain/similarNames';
import { canRenameStore, printedNameLine } from '@/domain/storeName';
import { PayerChips } from '@/features/finance/PayerChips';
import { StaleNotice } from '@/features/health/StaleNotice';
import { LeftProductOffer, useLeftProductOffer } from '@/features/LeftProductOffer';
import { ReceiptItemEditor } from '@/features/ReceiptItemEditor';
import { ReceiptListSection } from '@/features/ReceiptListSection';
import { ReceiptPantryChoice } from '@/features/ReceiptPantryChoice';
import { RenameStoreModal } from '@/features/RenameStoreModal';
import { FEATURES } from '@/lib/features';
import { handConfirmedReceipt } from '@/lib/finishPurchase';
import { goBackOr } from '@/lib/navigation';
import { errorMessage } from '@/lib/supabase';
import type { ReceiptItem } from '@/lib/types';
import { useAnnounce } from '@/ui/announce';
import { Actions, Columns, useDesktop } from '@/ui/desktop';
import { askYesNo, confirmAction, notify } from '@/ui/dialogs';
import { moveFocus } from '@/ui/focus';
import { PickerModal } from '@/ui/PickerModal';
import { SheetModal } from '@/ui/SheetModal';
import {
  Badge,
  Button,
  Card,
  CategoryIcon,
  Chip,
  DateField,
  ErrorNotice,
  Icon,
  IconButton,
  ListRow,
  Loading,
  Row,
  Screen,
  Section,
  Text,
  TextField,
} from '@/ui/primitives';
import { space } from '@/ui/theme';

/**
 * O seletor aberto. O de produto serve a três modos: `product` na revisão (o de sempre), `product` na nota confirmada
 * ("Trocar produto", domain/receiptCorrection) e `addProduct` (o produto do item que faltou numa nota confirmada).
 */
type Picker =
  | { kind: 'store' }
  | { kind: 'product'; itemId: string; query: string }
  | { kind: 'addProduct' }
  | { kind: 'category'; itemId: string };

/**
 * O formulário do item aberto: um item da nota (ou um novo, na revisão), ou o item que faltou numa nota confirmada,
 * com o produto já escolhido e o id feito no aparelho (o mesmo em cada envio deste formulário).
 */
type Editing = { item?: ReceiptItem } | { adding: AddedProduct; id: string } | null;

type Notice = { title: string; message: string };

/** No seletor de produto: opção que é só um nome da casa (sem produto), pela chave do nome. */
const NAME_OPTION = 'nome:';
/** Idem, para um nome que a pessoa deu a outro item desta nota. */
const NOTE_OPTION = 'nota:';

/** Como o item estava antes de "Usar": é o que "Desfazer" põe de volta. */
type BeforeUse = { override: ItemOverride | undefined; keptName: string | undefined };

/** A linha do total tem 20 de altura: com a folga, o toque pega 44, sem mexer no desenho. */
const TOTAL_ROW_SLOP = { top: 12, bottom: 12 };

/** Quanto a tela espera pela nota relida depois de gravar o valor de um item, antes de soltar "Confirmar nota". */
const SETTLE_WAIT_MS = 4000;

/** A nota que sumiu em outro aparelho: o `.single()` do banco não acha a linha (PGRST116). */
const receiptGone = (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'PGRST116');
/**
 * "Confirmar nota" numa nota que sumiu: o `confirm_receipt` responde P0002 com "receipt not found". O mesmo código vem
 * quando uma linha já não é da nota ("item … does not belong to receipt"): essa não diz que a nota sumiu.
 */
const confirmGone = (error: unknown) =>
  Boolean(
    error && typeof error === 'object' && 'code' in error && error.code === 'P0002' && 'message' in error && error.message === 'receipt not found',
  );

export default function ReceiptScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // No computador (ui/desktop), a revisão em duas colunas: os itens de um lado, o resto do outro, e as ações no rodapé.
  const desktop = useDesktop();
  const receiptQuery = useReceipt(id);
  const receiptReadAt = useReceiptReadAt(id);
  const products = useProducts();
  const stores = useStores();
  const setStore = useSetReceiptStore(id);
  const updateReceipt = useUpdateReceipt(id);
  // O total tem a gravação dele (só na revisão): a da data ou a de quem pagou em andamento não a segura.
  const saveTotal = useSetReceiptTotal(id);
  // Na nota confirmada, cada correção tem a gravação dela (com o próprio "salvando" e os próprios avisos): a da data
  // a caminho não engole o erro da do mercado, nem segura o total.
  const correctDate = useCorrectReceipt(id);
  const correctStore = useCorrectReceipt(id);
  const correctTotal = useCorrectReceipt(id);
  const saveItem = useSaveReceiptItem(id);
  const saveWeightItem = useSaveReceiptWeight(id);
  const fillValue = useFillReceiptItemValue(id);
  const setPack = useSetReceiptItemPack(id);
  const deleteItem = useDeleteReceiptItem(id);
  const confirm = useConfirmReceipt(id);
  const deleteReceipt = useDeleteReceipt(id);
  const openList = useOpenListItems();
  const links = useListLinks();
  const reviewing = receiptQuery.data?.receipt.status === 'draft';
  // As abreviações dos mercados da casa, que as notas confirmadas ensinaram ("AZ GALLO" é o azeite): só a nota em
  // revisão casa com a lista e confere a despensa.
  const learned = useLearnedAbbreviations({ enabled: reviewing });
  // O congelador: só com ele no banco a linha de carne ou peixe pergunta "Congelou?" (domain/freezer).
  const freezer = useFreezer().days;
  const freezeItems = useFreezePantryItems();
  // As correções da nota confirmada ("Trocar produto" e "Item"): só aparecem com o banco que as tem (a pergunta só
  // na nota confirmada, e a resposta guardada na memória).
  const confirmed = receiptQuery.data?.receipt.status === 'confirmed';
  const corrections = useReceiptCorrectionsAvailable(confirmed);
  const changeItem = useChangeReceiptItemProduct(id);
  const addItem = useAddConfirmedReceiptItem(id);
  // Depois de "Trocar produto", o produto de antes que ficou sem nada: "Excluir o produto de antes" na linha.
  const leftOffer = useLeftProductOffer();
  const queryClient = useQueryClient();
  // As notas confirmadas perto do dia do rascunho: a mesma compra lida duas vezes ganha um aviso (domain/duplicateReceipt).
  const nearby = useConfirmedNear(receiptQuery.data?.receipt.purchased_at, reviewing);

  const [overrides, setOverrides] = useState<Record<string, ItemOverride>>({});
  const [listChoices, setListChoices] = useState<Record<string, ListChoice>>({});
  // Nome que a pessoa digitou para um produto novo, já vendo os parecidos: o item não sugere outro de novo.
  const [keptNames, setKeptNames] = useState<Record<string, string>>({});
  // Itens em que a pessoa acabou de usar um nome da casa, com o que havia antes (para "Desfazer").
  const [beforeUse, setBeforeUse] = useState<Record<string, BeforeUse>>({});
  const [picker, setPicker] = useState<Picker | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  // Uma correção da nota confirmada aberta (o seletor da troca ou do item que faltou, ou o formulário do item): os
  // nomes parecidos precisam das compras recentes, como na revisão.
  const correcting = confirmed && (picker?.kind === 'product' || picker?.kind === 'addProduct' || Boolean(editing && 'adding' in editing));
  // As compras recentes só servem aos nomes parecidos: na revisão e numa correção da nota confirmada.
  const purchases = usePurchaseRecords({ enabled: reviewing || correcting });
  // O item que faltou, escolhido no seletor que ainda está descendo (iOS): o formulário abre no onDismiss dele.
  const pendingAdd = useRef<{ adding: AddedProduct; id: string } | null>(null);
  // O id do item que faltou que já foi mandado uma vez: o envio de novo do mesmo formulário não confere a nota antes
  // (a decisão foi a do primeiro envio, e o banco compara o pedido).
  const addSent = useRef<string | null>(null);
  // A trava do toque de "Incluir item", da conferência da despensa até as perguntas responderem.
  const addLock = useRef(false);
  const [checkingAdd, setCheckingAdd] = useState(false);
  // O nome do mercado da nota sendo trocado (para toda a casa).
  const [renamingStore, setRenamingStore] = useState(false);
  const [dateText, setDateText] = useState<string | null>(null);
  // A data que a nota confirmada está gravando. A tecla de enviar e a saída do campo chegam juntas (no celular, enviar
  // tira o foco), e o campo continua com o que foi digitado até a gravação voltar: a mesma data não grava de novo.
  const savingDate = useRef<string | null>(null);
  // A data que a busca que falhou recusou, e a leitura da nota de então: a saída do campo que vem logo depois de enviar
  // não avisa de novo enquanto o texto e essa leitura forem os mesmos (ver commitDate).
  const warnedStaleDate = useRef<{ text: string; read: number } | null>(null);
  // O total da nota em edição (null: fechado). Só na revisão.
  const [totalText, setTotalText] = useState<string | null>(null);
  // Itens que a pessoa decidiu deixar sem valor nesta revisão. Não é guardado: abrir a nota de novo pergunta de novo.
  const [leftUnpriced, setLeftUnpriced] = useState<ReadonlySet<string>>(new Set());
  // O mesmo conjunto também fora do estado: a confirmação que esperou uma gravação (a do total) lê o de agora,
  // e não o do instante do toque.
  const leftNow = useRef<ReadonlySet<string>>(new Set());
  // Itens pesáveis que a pessoa disse que vieram em embalagem ("É embalagem"): só nesta revisão, como o "sem valor".
  const [packaged, setPackaged] = useState<ReadonlySet<string>>(new Set());
  // Ovos em que a pessoa disse "Não sei" quantos vêm: só nesta tela.
  const [packSkipped, setPackSkipped] = useState<ReadonlySet<string>>(new Set());
  const [imageUrls, setImageUrls] = useState<string[] | null>(null);
  const [checkingPantry, setCheckingPantry] = useState(false);
  // Trava já no toque: o estado só muda no próximo render.
  const confirming = useRef(false);
  // Os itens cujo produto sumiu do catálogo e para os quais a busca nova dos produtos E da nota já chegou.
  const refreshedGone = useRef<string[]>([]);
  // Valores de item a caminho, do toque ("Usar R$ …" ou salvar no formulário) até a nota voltar do banco com
  // eles. A conta é a trava do toque; o estado é o que deixa "Confirmar nota" ocupado.
  const valueWrites = useRef(0);
  // Quantas gravações de valor já saíram desta tela: quem esperou outra coisa sabe se alguma saiu nesse meio.
  const valueSeq = useRef(0);
  const [settlingValue, setSettlingValue] = useState(false);
  // A leitura da nota que ficou atrás do que esta tela gravou (de quando ela é): uma gravação de item cuja nota
  // relida não voltou, ou que ficou sem resposta do banco. Enquanto a nota em tela for essa leitura
  // (`dataUpdatedAt`), "Confirmar nota" não vai com os itens dela. A busca que falhou com a nota na tela (`isError`)
  // também faz "Confirmar nota" buscar a nota antes de seguir, mesmo sem esta marca.
  const staleRead = useRef(0);
  // Os itens cujo valor esta tela gravou sem a nota voltar, cada um com a leitura que ficou para trás: enquanto a
  // nota em tela for essa leitura, o item não pergunta de novo (nem na nota já confirmada).
  const [savedAt, setSavedAt] = useState<Readonly<Record<string, number>>>({});
  // Os itens cujo valor esta tela está gravando, do toque até a nota voltar: a pergunta do peso e os chips da
  // embalagem deles ficam escondidos nesse meio. O estado esconde; a referência é o que o toque lê na hora.
  const [writingIds, setWritingIds] = useState<ReadonlySet<string>>(new Set());
  const writingNow = useRef<ReadonlySet<string>>(new Set());

  const catalog = useMemo(
    () => new Map<string, CatalogProduct>((products.data ?? []).map((p) => [p.id, p])),
    [products.data],
  );

  // Os nomes que a casa já usa (produtos, listas abertas, compras recentes e
  // itens comuns): o nome de um produto novo é conferido com eles, para a
  // mesma coisa não virar vários itens (domain/similarNames).
  const houseNames = useMemo(
    () =>
      indexNames(
        nameCandidates({
          products: products.data ?? [],
          listItems: openList.data ?? [],
          purchases: purchases.data ?? [],
          common: COMMON_ITEMS,
        }),
      ),
    [products.data, openList.data, purchases.data],
  );

  // Os produtos da casa por item sem a marca: a sugestão do mesmo item, quando a casa tem um só dele (domain/receiptNames).
  const sameItems = useMemo(() => productsByItem(products.data ?? []), [products.data]);
  // Kotii beta com o Jev (só com a liberação 'jev', domain/jevMatch): as linhas do rascunho que chegaram sem produto da
  // casa vão ao Jev, e a escolha dele vira a sugestão do item que as regras do app deixaram sem nenhuma.
  const jevAllowed = useJevAllowed();
  const jevInput = useMemo(() => {
    const data = receiptQuery.data;
    if (!jevAllowed || !data || data.receipt.status !== 'draft' || !products.data) return null;
    return jevLines(data.items, products.data);
  }, [jevAllowed, receiptQuery.data, products.data]);
  const jev = useJevMatches(id, jevInput);
  const jevByItem = useMemo(() => new Map((jev.data ?? []).map((match) => [match.itemId, match])), [jev.data]);
  // Os itens que o "Usar as N sugestões" mudou: o "Desfazer" deles fica no cartão de cima, com o foco.
  const [bulkUsed, setBulkUsed] = useState<string[]>([]);
  const bulkUseRef = useRef<View>(null);
  const bulkUndoRef = useRef<View>(null);
  // Para onde vai o foco depois do toque, quando o botão do outro lado já estiver na tela (o efeito abaixo).
  const bulkFocus = useRef<'undo' | 'use' | null>(null);
  const bulkAnnounce = useAnnounce();
  useEffect(() => {
    const target = bulkFocus.current;
    if (!target) return;
    bulkFocus.current = null;
    moveFocus(target === 'undo' ? bulkUndoRef : bulkUseRef);
  });

  // Produtos ligados aos itens (os escolhidos na revisão valem): o histórico
  // deles alimenta o alerta de preço.
  const linkedProducts = useMemo(() => {
    const ids = new Set<string>();
    for (const item of receiptQuery.data?.items ?? []) {
      const chosen = overrides[item.id]?.product;
      const productId = chosen ? (chosen.kind === 'existing' ? chosen.productId : null) : item.product_id;
      if (productId) ids.add(productId);
    }
    return [...ids].sort();
  }, [receiptQuery.data, overrides]);
  const priceHistory = usePriceObservations(linkedProducts, receiptQuery.data?.receipt.purchased_at);

  const onError = (err: unknown) => notify('Erro', errorMessage(err));

  if (receiptQuery.isPending || products.isPending) return <Loading />;
  // Com a nota na tela, a busca que falha fica acima dela (StaleNotice). A tela do erro é para quando não há nota para
  // mostrar, e a nota que sumiu em outro aparelho também: é a tela sem "Tentar de novo", porque buscar de novo não a traz.
  if (!receiptQuery.data || receiptGone(receiptQuery.error)) {
    return receiptGone(receiptQuery.error) ? (
      <ErrorNotice error={new Error(RECEIPT_GONE)} />
    ) : (
      <ErrorNotice error={receiptQuery.error} onRetry={() => receiptQuery.refetch()} />
    );
  }

  const { receipt, items } = receiptQuery.data;
  const isDraft = receipt.status === 'draft';
  // O que dá para corrigir em cada momento (domain/receiptEdit).
  const can = receiptEditing(receipt.status);
  const purchasedOn = toISODate(new Date(receipt.purchased_at));
  // A soma, a diferença para o total e os itens sem valor: contas e frases em domain/receiptGap.
  const gap = receiptGap(receipt.total, items);
  const notices = gapNotices(gap);
  // Os itens cujo valor foi gravado e que a nota em tela (a leitura de antes da gravação) ainda mostra sem ele.
  const savedUnshown = new Set(Object.keys(savedAt).filter((itemId) => receiptQuery.dataUpdatedAt <= savedAt[itemId]));
  const totalAccess = receiptTotalAccess(receipt.total);
  // O item do formulário aberto (undefined: o item novo da revisão, ou o item que faltou numa nota confirmada).
  const editingItem = editing && !('adding' in editing) ? editing.item : undefined;

  const resolvedItems = new Map(items.map((item) => [item.id, resolveItem(item, overrides[item.id], catalog, purchasedOn, freezer)]));
  // Na revisão, a sugestão de cada produto novo cujo nome a pessoa não decidiu (domain/receiptNames): o nome que a
  // casa já usa e cabe nele, ou o único produto da casa do mesmo item; sem nenhum, a escolha do Jev (beta). O item mostra a dele; com duas ou mais, o
  // cartão de cima usa todas de uma vez.
  const suggestions = new Map<string, SimilarName>();
  for (const item of isDraft ? items : []) {
    const resolved = resolvedItems.get(item.id)!;
    if (resolved.product.kind !== 'new' || keptNames[item.id] === resolved.productName) continue;
    const similar =
      receiptNameSuggestion(resolved.product.name, resolved.category, houseNames, sameItems) ??
      jevSuggestion(jevByItem.get(item.id), catalog, item, resolved.category);
    if (similar) suggestions.set(item.id, similar);
  }
  // Os itens que o "Usar as N sugestões" mudou e que ainda estão como ele deixou (cada um pode ter sido desfeito).
  const bulkLeft = bulkUsed.filter((itemId) => beforeUse[itemId] && resolvedItems.has(itemId));
  // Produto que sumiu do catálogo com a revisão aberta (foi juntado com outro em outro aparelho).
  const gone = goneProducts(items, overrides, catalog);
  // A oferta de excluir o produto de antes (ou o aviso de excluído): some enquanto uma linha em tela aponta para ele.
  const leftShown = leftProductShown(leftOffer.left, items);
  // A descrição da nota traz o tamanho da embalagem: o pacote de 5 kg se compara pelo preço por kg. Sem ele na
  // descrição, vale a mesma contagem que a tela mostra (packCountOf: a descrição, o nome do produto, depois a resposta da
  // revisão em pack_count): a cartela de 30 não se compara com a de 10 pelo preço.
  const alertItems: AlertItem[] = items.flatMap((item) => {
    const resolved = resolvedItems.get(item.id)!;
    const product = resolved.product;
    return product.kind === 'existing'
      ? [
          {
            id: item.id,
            productId: product.productId,
            unit: item.unit,
            unitPrice: item.unit_price,
            quantity: item.quantity,
            description: item.raw_description,
            // O mesmo nome de produto que a pergunta e a linha da embalagem recebem (packPart).
            packCount: packCountOf(item, resolved.productName),
          },
        ]
      : [];
  });
  const alerts = priceAlerts(alertItems, priceHistory.data ?? [], { receiptId: receipt.id, storeId: receipt.store_id, purchasedOn });
  const saving = totalSaving(alerts);
  const storeName = (storeId: string) => stores.data?.find((s) => s.id === storeId)?.name;
  // O mercado da nota, como a lista da casa o tem: o nome impresso, quando a casa deu outro, e se dá para renomear.
  const noteStore = receipt.store_id ? stores.data?.find((s) => s.id === receipt.store_id) : undefined;
  const notePrinted = noteStore ? printedNameLine(noteStore) : null;
  // Só aviso: confirmar continua possível (duas compras iguais no mesmo dia acontecem).
  const duplicate =
    isDraft && nearby.data
      ? findDuplicateReceipt(
          {
            id: receipt.id,
            storeId: receipt.store_id,
            storeCnpj: noteStore?.cnpj ?? null,
            storeName: receipt.store?.name ?? null,
            purchasedAt: receipt.purchased_at,
            total: receipt.total,
          },
          nearby.data,
        )
      : null;
  const alertText = (alert: PriceAlert | undefined) =>
    alert ? describePriceAlert(alert, alert.kind === 'cheaper_elsewhere' ? storeName(alert.storeId) : undefined) : null;

  // Itens das listas abertas que esta compra cumpre (ver domain/listLinks).
  const receiptLines: ReceiptLine[] = items.map((item) => {
    const resolved = resolvedItems.get(item.id)!;
    return {
      id: item.id,
      productId: resolved.product.kind === 'existing' ? resolved.product.productId : null,
      name: receiptLineName({
        source: receipt.source,
        productName: resolved.productName,
        isNew: resolved.product.kind === 'new',
        suggestedName: item.suggested_name,
        rawDescription: item.raw_description,
      }),
      names: receiptLineNames(
        { productName: resolved.productName, suggestedName: item.suggested_name, rawDescription: item.raw_description },
        learned,
      ),
      generic: item.generic_name,
      category: resolved.category,
    };
  });
  // O item com "Marca preferida" (`brand`, a escolha guardada no item) só sai com o produto dele ou com o mesmo nome;
  // os outros, com qualquer marca do mesmo item, também os de antes que têm o nome de um produto.
  const listItems = isDraft ? (openList.data ?? []) : [];
  // A confirmação tira itens da lista e aprende ligações: só com as duas
  // carregadas e atualizadas (o que estava guardado pode ter mudado em outro
  // aparelho; o banco ainda confere o nome de cada item antes de tirar).
  const listPending = isDraft && (openList.isPending || links.isPending || openList.isFetching || links.isFetching);
  const listFailed = isDraft && (openList.isError || links.isError);
  // "Mesmo nome" aqui é o dos nomes parecidos: "Limões" da lista sai marcado com o produto "Limão"; "Molho de
  // tomate" não sai com "Tomate para molho". O mesmo item de outra marca ("Leite" e "LEITE UHT PARMALAT") sai
  // marcado só se estava no carrinho e uma linha só da nota é ele; senão, vem como sugestão (domain/sameItem).
  const suggestedMatches = matchListItems(listItems, receiptLines, links.data ?? new LinkIndex(), sameListedName);
  const listMatches = applyListChoices(suggestedMatches, listChoices);

  const override = (itemId: string, patch: ItemOverride) =>
    setOverrides((prev) => ({ ...prev, [itemId]: { ...prev[itemId], ...patch } }));

  /** O produto ou a categoria do item mudou por outro caminho: o "Desfazer" de antes não vale mais. */
  const forgetUndo = (itemId: string) => setBeforeUse((prev) => (itemId in prev ? withEntry(prev, itemId, undefined) : prev));

  /** Nome de produto novo que a pessoa digitou ou escolheu: o item não sugere outro de novo. */
  const keepName = (itemId: string, change: ItemOverride) => {
    const name = keptName(change);
    if (name != null) setKeptNames((prev) => ({ ...prev, [itemId]: name }));
  };

  /**
   * "Usar": o item fica com um nome que a casa já usa (o que muda está em
   * domain/receiptNames). Como o item estava fica guardado, para "Desfazer".
   */
  function applyHouseName(itemId: string, chosen: Pick<NameCandidate, 'name' | 'category' | 'productId'>): boolean {
    const current = resolvedItems.get(itemId);
    if (!current) return false;
    const change = houseNameOverride(chosen, current, catalog);
    keepName(itemId, change);
    // O item já estava com esse produto: nada muda, nada a desfazer.
    if (sameProduct(change.product, current.product)) return false;
    setBeforeUse((prev) => ({ ...prev, [itemId]: { override: overrides[itemId], keptName: keptNames[itemId] } }));
    override(itemId, change);
    return true;
  }

  /**
   * "Usar as N sugestões": cada item com sugestão fica com ela, como no "Usar" dele (cada um com o seu "Desfazer"), e
   * o cartão de cima diz quantos mudaram, com o "Desfazer" de todos, que recebe o foco (o botão tocado sai da tela).
   */
  function applyAllSuggestions() {
    const used = [...suggestions].filter(([itemId, similar]) => applyHouseName(itemId, similar)).map(([itemId]) => itemId);
    if (!used.length) return;
    setBulkUsed(used);
    bulkAnnounce.announce(bulkUsedText(used.length));
    bulkFocus.current = 'undo';
  }

  /** O "Desfazer" do cartão de cima: os itens que ainda estão como o "Usar as N sugestões" deixou voltam a como eram. */
  function undoAllSuggestions() {
    bulkLeft.forEach(undoHouseName);
    setBulkUsed([]);
    bulkAnnounce.clear();
    bulkFocus.current = 'use';
  }

  /**
   * "Desfazer": o item volta exatamente a como estava antes de "Usar". Não
   * passa por `override`, que mistura com o que há agora e deixaria a
   * categoria e a despensa novas; sem nada guardado antes, a chave sai.
   */
  function undoHouseName(itemId: string) {
    const before = beforeUse[itemId];
    if (!before) return;
    setOverrides((prev) => withEntry(prev, itemId, before.override));
    // Com o nome de antes de volta, a sugestão volta junto (se a pessoa não a tinha dispensado).
    setKeptNames((prev) => withEntry(prev, itemId, before.keptName));
    forgetUndo(itemId);
  }

  /** O produto do item muda por outro caminho que não "Usar": nome digitado, produto da lista, não acompanhar. */
  function changeProduct(itemId: string, change: ItemOverride) {
    override(itemId, change);
    keepName(itemId, change);
    forgetUndo(itemId);
  }

  /** Corrige a nota confirmada; a nota que sumiu em outro aparelho avisa que não salvou. */
  function correctReceipt(mutation: typeof correctDate, change: ReceiptCorrection, onSettled?: () => void) {
    mutation.mutate(change, {
      onSuccess: ({ saved }) => {
        if (!saved) notify(CORRECTION_NOT_SAVED.title, CORRECTION_NOT_SAVED.message);
      },
      onError,
      onSettled,
    });
  }

  /**
   * Com a busca de fundo que falhou, a nota em tela é a de antes do que outro aparelho gravou: o total, a data, o
   * mercado, quem pagou, "Usar R$ 12,90", a embalagem, excluir ou descartar a nota e o "Remover item" do editor
   * não gravam por ela (a data, o mercado e o total da nota confirmada comparam o valor novo com o da tela). O peso não
   * passa por aqui (o banco só grava se a linha ainda é a lida), nem salvar o editor do item. Avisa e devolve `true`; a
   * busca que falhou tem "Tentar de novo" acima.
   */
  const refuseStale = () => {
    if (!receiptQuery.isError) return false;
    notify(RECEIPT_REREAD_FAILED.title, RECEIPT_REREAD_FAILED.message);
    return true;
  };

  function commitDate() {
    if (dateText == null) return;
    const change = purchaseDateChange(dateText, purchasedOn);
    if (change.kind === 'invalid') {
      notify(INVALID_DATE.title, INVALID_DATE.message);
      return;
    }
    // Com a busca que falhou, a nota em tela pode estar atrás do que outro aparelho gravou: avisa, e o campo fica como está.
    // Enviar e sair do campo chegam juntos (ver savingDate): a mesma data com a mesma busca avisa uma vez só.
    if (receiptQuery.isError) {
      const again = warnedStaleDate.current?.text === dateText && warnedStaleDate.current.read === receiptQuery.dataUpdatedAt;
      if (again) return;
      warnedStaleDate.current = { text: dateText, read: receiptQuery.dataUpdatedAt };
    }
    if (refuseStale()) return;
    if (change.kind === 'same') {
      setDateText(null);
      return;
    }
    if (isDraft) {
      updateReceipt.mutate({ purchased_at: change.purchasedAt }, { onError });
      setDateText(null);
    } else {
      // Até a nota gravada voltar, o campo continua com o que foi digitado (e não com a data de antes); o que a
      // pessoa digitar nesse meio fica. Outra data digitada nesse meio grava; a mesma, não.
      const purchasedAt = change.purchasedAt;
      if (savingDate.current === purchasedAt) return;
      savingDate.current = purchasedAt;
      const typed = dateText;
      correctReceipt(correctDate, { purchased_at: purchasedAt }, () => {
        if (savingDate.current === purchasedAt) savingDate.current = null;
        setDateText((now) => (now === typed ? null : now));
      });
    }
  }

  /** O mercado escolhido ou criado no seletor: na revisão, como sempre; na nota confirmada, uma correção. */
  function chooseStore(store: StoreChoice) {
    setPicker(null);
    // Até o mesmo mercado avisa com a busca que falhou: a nota em tela pode estar atrás do que outro aparelho gravou.
    if (refuseStale()) return;
    if ('id' in store && store.id === receipt.store_id) return;
    if (isDraft) {
      setStore.mutate(store, { onError });
    } else correctReceipt(correctStore, { store });
  }

  /**
   * Grava o total que está no campo e o fecha. Devolve se a nota ficou com
   * ele: `false` é o que não deu para ler (avisa, e o campo continua aberto)
   * ou a gravação que falhou. Com o campo fechado não há o que gravar.
   */
  async function commitTotal(): Promise<boolean> {
    if (totalText == null) return true;
    const result = readReceiptTotal(totalText);
    if (!result.ok) {
      notify(result.title, result.message);
      return false;
    }
    // Sem a busca, a nota em tela pode já estar confirmada em outro aparelho: o total não acharia o rascunho, e o
    // campo fecharia sem aviso. Fica aberto, com o que foi digitado.
    if (refuseStale()) return false;
    let saved: boolean;
    try {
      ({ saved } = await saveTotal.mutateAsync(result.total));
    } catch (err) {
      onError(err);
      return false;
    }
    setTotalText(null);
    // Nada gravado: a nota deixou de ser rascunho (foi confirmada em outro aparelho). A tela já está buscando a
    // nota de novo e passa a mostrar a confirmada; quem chamou não segue como se ela ainda fosse rascunho.
    return saved;
  }

  /**
   * O total da nota confirmada: o mesmo campo da revisão, gravado como
   * correção. O que não dá para ler avisa e o campo continua aberto; o mesmo
   * valor só fecha o campo; a gravação que falha deixa o campo com o que foi
   * digitado.
   */
  async function correctTypedTotal() {
    if (totalText == null) return;
    const change = receiptTotalChange(totalText, receipt.total);
    if (change.kind === 'invalid') {
      notify(change.title, change.message);
      return;
    }
    // Com a busca que falhou, o total digitado fica no campo, também quando é o mesmo da nota em tela (ver refuseStale).
    if (refuseStale()) return;
    if (change.kind === 'changed') {
      try {
        const { saved } = await correctTotal.mutateAsync({ total: change.total });
        if (!saved) notify(CORRECTION_NOT_SAVED.title, CORRECTION_NOT_SAVED.message);
      } catch (err) {
        onError(err);
        return;
      }
    }
    setTotalText(null);
  }

  /** "Salvar total" (ou a tecla de enviar do campo): um salvamento por vez. */
  function saveTypedTotal() {
    if (isDraft) {
      if (!saveTotal.isPending) void commitTotal();
    } else if (!correctTotal.isPending) {
      void correctTypedTotal();
    }
  }

  const leaveUnpriced = (ids: string[]) => {
    leftNow.current = new Set([...leftNow.current, ...ids]);
    setLeftUnpriced(leftNow.current);
  };

  /** Marca (ou solta) o item como gravando; ver `writingIds`. */
  const markWriting = (itemId: string, on: boolean) => {
    const next = new Set(writingNow.current);
    if (on) next.add(itemId);
    else next.delete(itemId);
    writingNow.current = next;
    setWritingIds(next);
  };

  /**
   * Espera a nota voltar do banco, sem começar outra busca se já há uma a
   * caminho. A espera tem limite: sem internet a busca fica parada (e a rede
   * muda não responde), e o botão giraria sem explicação. Devolve a leitura,
   * ou nada se ela não voltou a tempo.
   */
  async function rereadReceipt() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reread = async () => {
      let read = await receiptQuery.refetch({ cancelRefetch: false });
      // Outra gravação que termine no meio troca a releitura por uma mais nova: vale a última.
      while (read.isFetching) read = await receiptQuery.refetch({ cancelRefetch: false });
      return read;
    };
    try {
      return await Promise.race([reread(), new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), SETTLE_WAIT_MS)))]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Uma gravação de item a caminho, do toque até a nota voltar do banco com
   * ela. A gravação termina antes da releitura que ela mesma pede
   * (data/receipts), e nesse meio a tela ainda mostra a nota de antes:
   * "Confirmar nota" perguntaria pelo item que acabou de ganhar valor, ou iria
   * sem o item novo. Aqui só se espera por essa mesma releitura, sem começar
   * outra. `onWritten` roda assim que o banco responde, e devolve `false`
   * quando a gravação não achou o item (nada desta tela foi gravado). `shown`
   * é o que avisar se a nota não voltar, e o item que ganhou valor (`value`
   * falso: a gravação não é de valor, como a troca de produto, e o item fica
   * "gravando" sem deixar de perguntar pelo valor). `onFailed` diz o erro
   * (o aviso de sempre, se não vier).
   */
  async function settleValue<T>(
    write: Promise<T>,
    onWritten?: (result: T) => boolean | void,
    shown?: { itemId?: string; saved: Notice; value?: boolean },
    onFailed: (err: unknown) => void = onError,
  ) {
    valueWrites.current += 1;
    valueSeq.current += 1;
    setSettlingValue(true);
    // O item fica "gravando" do toque até a nota voltar (ou a busca desistir): a pergunta dele não volta no meio.
    const writingItem = shown?.itemId;
    if (writingItem) markWriting(writingItem, true);
    try {
      // Fora da chamada opcional: sem `onWritten`, o que vai dentro dos parênteses dela nem chega a ser esperado.
      const result = await write;
      const written = onWritten?.(result) !== false;
      const read = await rereadReceipt();
      if (!read || read.isError) {
        // A nota não voltou (a busca falhou, ou não respondeu a tempo): a tela ficou atrás do que foi gravado, e
        // "Confirmar nota" busca a nota antes de seguir.
        const behind = receiptReadAt();
        staleRead.current = behind;
        // O valor está gravado, e a tela ainda mostra o item como antes. O item deixa de perguntar enquanto a
        // nota em tela for essa leitura (outro "Usar" ou "Preencher" acharia o item já com valor e diria que
        // não salvou), e, se a busca falhou de vez, a pessoa fica sabendo; a que só demora ainda atualiza a
        // tela. Com nada gravado (o item já tinha valor, ou saiu da nota), o aviso foi o de que não salvou, e
        // nenhum "salvo" vem por cima dele.
        if (written && shown) {
          const { itemId } = shown;
          if (itemId && shown.value !== false) setSavedAt((prev) => ({ ...prev, [itemId]: behind }));
          // A nota que sumiu em outro aparelho é a tela dela (ver o gate), sem o "Tentar de novo" que este aviso manda usar.
          if (read?.isError && !receiptGone(read.error)) notify(shown.saved.title, shown.saved.message);
        }
      }
    } catch (err) {
      // Sem resposta do banco não dá para saber se gravou: a tela pode ter ficado para trás. A correção recusada teve
      // resposta (nada foi gravado), e o hook já pediu a nota de novo.
      if (!(err instanceof ReceiptCorrectionRefused)) staleRead.current = receiptReadAt();
      onFailed(err);
    } finally {
      valueWrites.current -= 1;
      if (!valueWrites.current) setSettlingValue(false);
      if (writingItem) markWriting(writingItem, false);
    }
  }

  /**
   * "Confirmar nota" com a tela atrás do que foi gravado, ou com a busca de fundo que falhou: em vez de confirmar
   * com os itens de antes (o item novo ficaria sem produto, fora da despensa e
   * da lista, e a nota confirmada não se corrige), busca a nota e diz o que
   * houve. A confirmação fica para o toque seguinte, já com os itens de agora.
   * As correções da nota confirmada fazem o mesmo, com as frases delas
   * (correctionCatchUp).
   */
  async function catchUp(
    notices: { caughtUp: Notice; behind: Notice; failed: Notice } = {
      caughtUp: RECEIPT_CAUGHT_UP,
      behind: RECEIPT_STILL_BEHIND,
      failed: RECEIPT_REREAD_FAILED,
    },
  ) {
    valueWrites.current += 1;
    setSettlingValue(true);
    try {
      const read = await rereadReceipt();
      // A busca que falha deixa a nota na tela, com o aviso de cima: sem outro aviso, o toque não faria nada. A nota que
      // sumiu vira a tela dela (ver o gate), e aí não há "Tentar de novo" para avisar.
      if (read?.isError) {
        if (!receiptGone(read.error)) notify(notices.failed.title, notices.failed.message);
        return;
      }
      const notice = read ? notices.caughtUp : notices.behind;
      notify(notice.title, notice.message);
    } finally {
      valueWrites.current -= 1;
      if (!valueWrites.current) setSettlingValue(false);
    }
  }

  /**
   * O item já tinha valor (ou saiu da nota) em outro aparelho: a pessoa fica sabendo que o dela não foi gravado.
   * Devolve se gravou.
   */
  const tellIfNotFilled = ({ filled }: { filled: boolean }) => {
    if (!filled) notify(VALUE_NOT_SAVED.title, VALUE_NOT_SAVED.message);
    return filled;
  };

  /**
   * "Usar R$ 12,90": grava no item o que falta para o total. Só depois do
   * toque, nunca sozinho, e só no item que ainda está sem valor (na revisão
   * também: a tela pode estar atrás do que outro aparelho já gravou).
   */
  function applySuggestion(suggestion: GapSuggestion) {
    // A conta do "falta" sai dos itens em tela: com a busca que falhou, outro item gravado no aparelho de lá a muda.
    if (refuseStale()) return;
    // Um valor por vez: com a nota ainda por voltar, o segundo toque acharia o item já com valor.
    if (valueWrites.current) return;
    void settleValue(fillValue.mutateAsync({ id: suggestion.itemId, values: suggestion.values }), tellIfNotFilled, {
      itemId: suggestion.itemId,
      saved: VALUE_SAVED_NOT_SHOWN,
    });
  }

  /**
   * O que já foi para a despensa pelo carrinho (ou à mão) numa data próxima:
   * pergunta antes de repetir. Sem repetir, esses itens salvam só na nota, e a
   * compra do carrinho que uma linha "Congelei" repete vai para o congelador
   * depois da confirmação (`freezeAfter`, domain/freezer repeatFreezes).
   */
  async function skipPantryRepeats<T extends { id: string; product_id?: string; pantry?: ConfirmItem['pantry'] }>(
    payload: T[],
    learnedNow = learned,
  ): Promise<{ payload: T[]; freezeAfter: RepeatFreeze[] }> {
    const repeats = receiptPantryRepeats(payload, purchasedOn, await fetchPantryNear(purchasedOn), links.data, learnedNow);
    if (!repeats.length) return { payload, freezeAfter: [] };
    const dates = new Set(repeats.map((r) => r.since));
    const names = joinNames(repeats.map((r) => r.name));
    const again = await askYesNo(
      'Já está na despensa',
      `${names} ${repeats.length === 1 ? 'já está' : 'já estão'} na despensa, ${
        dates.size === 1 ? `da compra de ${formatShortDate([...dates][0])}` : 'de compras destes dias'
      }. Colocar de novo?`,
      'Colocar de novo',
      'Não colocar',
    );
    if (again) return { payload, freezeAfter: [] };
    const skip = new Set(repeats.map((r) => r.id));
    const freezeAfter = repeatFreezes(repeats, payload);
    return { payload: payload.map((p) => (skip.has(p.id) ? { ...p, pantry: undefined } : p)), freezeAfter };
  }

  /**
   * Congela, depois da confirmação, a compra do carrinho que cada linha "Congelei" que não foi de novo repete. A
   * revisão já pode ter saído (a pessoa voltou enquanto a nota confirmava, ou o fim da confirmação a fechou): por
   * isso corre na promessa de mutateAsync, não no onSuccess de cada chamada, que só roda com a tela montada, e o
   * aviso da falha sai de qualquer jeito (mutateAsync e notify seguem sem a tela). Menos compras (a do carrinho já
   * foi consumida ou já está no congelador) fica calado.
   */
  async function freezeRepeated(groups: RepeatFreeze[]) {
    const failed: string[] = [];
    for (const group of groups) {
      try {
        await freezeItems.mutateAsync({ ids: group.ids, kind: group.kind, frozenOn: group.frozenOn });
      } catch {
        failed.push(...group.names);
      }
    }
    if (failed.length) notify('Não deu certo', repeatFreezeFailedText(failed));
  }

  /**
   * "Confirmar nota". Antes das outras perguntas: o total que ficou digitado
   * no campo aberto é gravado (o que não dá para ler avisa, e nada mais
   * acontece), e os itens sem valor que a pessoa nem preencheu nem deixou
   * assim de propósito ganham a pergunta deles. Respondido "Confirmar", é
   * decisão dela: se uma pergunta seguinte for cancelada, o próximo toque não
   * pergunta de novo. Tudo sob a trava do toque, para o segundo toque não
   * abrir a pergunta outra vez; com um valor de item a caminho, o toque não
   * faz nada (perguntaria pelo item que acabou de ganhar valor).
   */
  async function doConfirm() {
    if (confirming.current || valueWrites.current || confirm.isPending || listPending || listFailed) return;
    // A nota em tela é a leitura que ficou atrás do que esta tela gravou, ou a busca de fundo que falhou (a nota fica
    // na tela, com o aviso de cima): os itens daqui não são os do banco.
    if (receiptQuery.isError || receiptQuery.dataUpdatedAt <= staleRead.current) {
      void catchUp();
      return;
    }
    confirming.current = true;
    try {
      const valuesBefore = valueSeq.current;
      if (!(await commitTotal())) return;
      // A gravação do total leva um tempo, e a tela seguiu viva: um valor de item gravado nesse meio (a caminho
      // ou já de volta) para a confirmação, porque o que este toque sabe dos itens é de antes dele e perguntaria
      // pelo item que acabou de ganhar valor. "Deixar sem valor" dado nesse meio vale.
      if (valueWrites.current || valueSeq.current !== valuesBefore) return;
      const pending = pendingUnpriced(gap, leftNow.current);
      if (pending.length) {
        const question = confirmUnpricedQuestion(pending.length);
        // askYesNo responde "não" também quando a pergunta é dispensada: a trava nunca fica presa.
        if (!(await askYesNo(question.title, question.message, question.confirmLabel, question.cancelLabel))) return;
        leaveUnpriced(pending);
      }
    } finally {
      // Solta antes de seguir: a confirmação tem a trava dela, para a conferência da despensa.
      confirming.current = false;
    }
    await confirmReviewed();
  }

  async function confirmReviewed() {
    if (confirming.current || confirm.isPending || listPending || listFailed) return;
    // Um produto desta nota foi juntado com outro: confirmar agora criaria de novo, pelo nome da nota, o
    // produto que deixou de existir. A escolha que sumiu é refeita pela pessoa; o produto do próprio item
    // volta com uma busca nova da nota e dos produtos.
    const block = confirmBlock(gone, refreshedGone.current);
    if (block) {
      if (block.kind === 'refresh') {
        const asked = gone.own;
        confirming.current = true;
        let arrived = false;
        try {
          arrived = await allArrived([() => products.refetch(), () => receiptQuery.refetch()]);
        } finally {
          confirming.current = false;
        }
        // Só com as duas buscas na mão o item deixa de pedir a busca: com uma delas falhando, o catálogo pode
        // continuar sem o produto, e a próxima confirmação o criaria de novo.
        if (!arrived) {
          notify(REFRESH_FAILED_NOTICE.title, REFRESH_FAILED_NOTICE.message);
          return;
        }
        refreshedGone.current = [...new Set([...refreshedGone.current, ...asked])];
      }
      notify(block.title, block.message);
      return;
    }
    const removals = listRemovals(listMatches, listItems, receiptLines);
    const forgotten = forgottenLinks(suggestedMatches, listChoices, listItems);
    let payload = buildConfirmPayload(items, overrides, catalog, purchasedOn, freezer).map((entry) => ({
      ...entry,
      ...(removals.has(entry.id) ? { list_items: removals.get(entry.id) } : {}),
      ...(forgotten.has(entry.id) ? { forget_links: forgotten.get(entry.id) } : {}),
    }));
    const listCount = [...removals.values()].reduce((n, list) => n + list.length, 0);
    confirming.current = true;
    setCheckingPantry(true);
    let freezeAfter: RepeatFreeze[] = [];
    try {
      ({ payload, freezeAfter } = await skipPantryRepeats(payload));
    } catch (err) {
      onError(err);
      return;
    } finally {
      confirming.current = false;
      setCheckingPantry(false);
    }
    const run = () => {
      // A pergunta de encerrar a ida, no fim do "Finalizar compra", segue as regras do "Limpar": o toque com internet
      // e a resposta em até 30 s (domain/finishPurchase).
      const tappedAt = Date.now();
      const onlineAtTap = onlineManager.isOnline();
      const confirmed = confirm.mutateAsync(payload, {
        onSuccess: () => {
          const pantryCount = payload.filter((p) => p.pantry).length;
          // Aberta pelo "Finalizar compra" da lista: quem diz o que a nota fez é a lista, para onde a revisão volta
          // (com o que ficou no carrinho e a pergunta de encerrar a ida). Senão, o aviso é daqui, como sempre.
          const removedListItems = [...removals.values()].flatMap((list) => list.map((entry) => entry.id));
          if (!handConfirmedReceipt({ tappedAt, onlineAtTap, pantryCount, removedListItems })) {
            notify('Nota salva', receiptSavedText(pantryCount, listCount));
          }
          // Volta para quem abriu a revisão (a lista, no "Finalizar compra"; o QR code e a pendente já saíram do
          // caminho). Sem tela para voltar (no navegador, a página recarregada), as notas da casa.
          goBackOr({ pathname: '/compras', params: { aba: 'notas' } });
        },
        onError: (err) => {
          // A nota sumiu em outro aparelho (P0002): a tela busca a nota de novo, e vira a da nota que sumiu.
          if (!confirmGone(err)) return onError(err);
          notify('Nota não confirmada', RECEIPT_GONE);
          void receiptQuery.refetch();
        },
      });
      // A compra do carrinho vai para o congelador mesmo com a revisão já fora da tela (freezeRepeated). A falha da
      // confirmação já foi dita no onError acima, com a tela; sem ela, nada a congelar.
      void confirmed.then(
        () => (freezeAfter.length ? freezeRepeated(freezeAfter) : undefined),
        () => undefined,
      );
    };
    if (!receipt.store_id) {
      confirmAction(
        'Nota sem mercado',
        'Sem o mercado, os preços desta nota não entram no comparativo. Salvar mesmo assim?',
        'Salvar',
        run,
        false,
      );
    } else {
      run();
    }
  }

  const photos = receipt.image_path ? [receipt.image_path, ...(receipt.extra_image_paths ?? [])] : [];

  async function showImages() {
    const urls = (await Promise.all(photos.map((path) => receiptImageUrl(path)))).filter((url): url is string => Boolean(url));
    if (urls.length) setImageUrls(urls);
    else notify('Imagem indisponível');
  }

  /**
   * Com um valor a caminho, o toque que pediria outra gravação não entra (uma por vez: o segundo gravaria sobre a
   * linha de antes). No mesmo item é o toque repetido, o mesmo valor: calado. Com outro item gravando, a pessoa fica
   * sabendo; com a nota só voltando (a busca de "Confirmar nota", uma remoção), o aviso é o da nota.
   */
  function refuseWhileSaving(itemId: string): boolean {
    if (!valueWrites.current) return false;
    if (!writingNow.current.has(itemId)) {
      const notice = writingNow.current.size ? OTHER_ITEM_SAVING : RECEIPT_BEING_UPDATED;
      notify(notice.title, notice.message);
    }
    return true;
  }

  /**
   * O peso da etiqueta do item pesado no balcão (domain/receiptWeight): a
   * linha vira por kg, com o valor da nota sobre o peso como preço. Só a
   * quantidade e o preço por kg são gravados (`useSaveReceiptWeight`), pela
   * mesma espera da nota.
   */
  function saveWeight(item: ReceiptItem, text: string): boolean {
    const weight = readWeight(text);
    if (weight == null) {
      notify(WEIGHT_UNREADABLE.title, WEIGHT_UNREADABLE.message);
      return false;
    }
    if (refuseWhileSaving(item.id)) return false;
    void settleValue(
      saveWeightItem.mutateAsync({ item, weightKg: weight }),
      ({ saved }) => {
        // Sem a linha de volta, este pedido não gravou nada (a linha já tinha mudado): a nota já é buscada de novo,
        // e a pessoa confere e informa o peso outra vez, se ainda precisar.
        if (!saved) notify(WEIGHT_LINE_CHANGED.title, WEIGHT_LINE_CHANGED.message);
        return saved;
      },
      { itemId: item.id, saved: WEIGHT_SAVED_NOT_SHOWN },
    );
    return true;
  }

  /**
   * Quantos vêm na embalagem (domain/packCount): só o que o preço diz, sem
   * mexer no valor, na quantidade nem na despensa, e por isso também na nota
   * confirmada. Pela mesma espera da nota que as outras gravações de item.
   */
  function savePack(item: ReceiptItem, count: number | null): boolean {
    if (count == null) {
      notify(PACK_UNREADABLE.title, PACK_UNREADABLE.message);
      return false;
    }
    // A linha pode ter saído em outro aparelho: sem a busca, a gravação não acharia o item e nada avisaria.
    if (refuseStale()) return false;
    if (refuseWhileSaving(item.id)) return false;
    void settleValue(
      // Com o produto que a tela mostrava: a linha que passou para outro produto (em outro aparelho, ou pela troca desta
      // tela cuja nota ainda não voltou) não leva a contagem.
      setPack.mutateAsync({ id: item.id, productId: item.product_id ?? null, count }),
      ({ saved }) => {
        // Sem a linha de volta, a resposta não gravou nada (a linha saiu ou mudou, aqui ou em outro aparelho): a pessoa
        // fica sabendo, sem a frase culpar outro aparelho.
        if (!saved) notify(PACK_LINE_CHANGED.title, PACK_LINE_CHANGED.message);
        return saved;
      },
      { itemId: item.id, saved: PACK_SAVED_NOT_SHOWN },
    );
    return true;
  }

  /** A pergunta (ou o que já se sabe) de quantos vêm na embalagem do item, nos dois cartões. */
  function packPart(item: ReceiptItem, category: string, productName: string | null) {
    if (category !== 'ovos' || item.unit !== 'un') return null;
    // Na nota confirmada, a linha cujo produto o catálogo ainda não tem (o criado agora por "Trocar produto", com os
    // produtos ainda voltando) não pergunta: a categoria seria a da descrição ("OVOS BRANCOS" é ovo), e a linha pode
    // estar em outro produto. A pergunta volta quando os produtos chegam, se ele for ovo.
    if (!isDraft && item.product_id && !catalog.has(item.product_id)) return null;
    // Gravando, ou gravado sem a nota de volta: a pergunta e os chips não voltam no meio.
    if (savedUnshown.has(item.id) || writingIds.has(item.id)) return null;
    const count = packCountOf(item, productName);
    if (count != null) {
      // A conta que veio da descrição não se muda aqui; a resposta da revisão, sim.
      const answered = count === item.pack_count && packCountOf({ raw_description: item.raw_description }, productName) == null;
      return <PackAnswer item={item} count={count} category={category} onChange={answered ? (next) => savePack(item, next) : undefined} />;
    }
    if (packSkipped.has(item.id) || !asksPackCount(item, category, productName)) return null;
    return (
      <PackQuestion
        item={item}
        category={category}
        onSave={(next) => savePack(item, next)}
        onSkip={() => setPackSkipped((prev) => new Set([...prev, item.id]))}
        skipLabel="Não sei"
      />
    );
  }

  function saveEditedItem(values: ItemValues) {
    const itemId = editingItem?.id;
    // Nota confirmada: o formulário só abre no item sem valor, e só o valor é gravado.
    if (!isDraft) {
      // Um valor por vez, como no "Usar": o segundo toque, antes de o botão virar "carregando", acharia o item
      // já com valor e diria que não salvou.
      if (!itemId || valueWrites.current) return;
      // Só o preço e o total: a quantidade e a unidade da nota confirmada já estão na despensa.
      const prices = { unit_price: values.unit_price, total_price: values.total_price };
      void settleValue(
        fillValue.mutateAsync({ id: itemId, values: prices }),
        (result) => {
          setEditing(null);
          return tellIfNotFilled(result);
        },
        { itemId, saved: VALUE_SAVED_NOT_SHOWN },
      );
      return;
    }
    void settleValue(
      saveItem.mutateAsync({ id: itemId, values, position: items.length }),
      (saved) => {
        // Zero digitado de propósito é a resposta da pessoa: o item não pergunta de novo. Vale também no item
        // novo, pelo id que o banco deu a ele (a nota relida ainda vai trazê-lo).
        if (hasNoValue(values)) leaveUnpriced([saved.id]);
        setEditing(null);
      },
      { itemId, saved: itemId ? VALUE_SAVED_NOT_SHOWN : ITEM_SAVED_NOT_SHOWN },
    );
  }

  /** O erro de uma correção da nota confirmada: a recusa com o aviso dela; o resto, o aviso de sempre. */
  const notifyCorrectionError = (action: CorrectionAction) => (err: unknown) => {
    if (!(err instanceof ReceiptCorrectionRefused)) return onError(err);
    const notice = correctionNotice(err.kind, action);
    notify(notice.title, notice.message);
  };

  /**
   * A tela está atrás do que ela gravou (a nota relida não voltou, ou a gravação ficou sem resposta), ou a busca de
   * fundo falhou: a correção busca a nota antes, e o toque fica para depois, com os itens de agora. Sem isso, a troca
   * mandaria o produto de antes da troca que já foi (e o banco diria que o item mudou), e o item que faltou entraria
   * duas vezes.
   */
  const behind = () => receiptQuery.isError || receiptQuery.dataUpdatedAt <= staleRead.current;

  /** "Trocar produto" (ou "Escolher produto") num item da nota confirmada: abre o seletor de produto. */
  function startChange(item: ReceiptItem) {
    if (!onlineManager.isOnline()) {
      const notice = correctionOffline('change');
      notify(notice.title, notice.message);
      return;
    }
    if (refuseWhileSaving(item.id)) return;
    if (behind()) {
      void catchUp(correctionCatchUp('change'));
      return;
    }
    const current = item.product_id ? catalog.get(item.product_id)?.name : undefined;
    setPicker({ kind: 'product', itemId: item.id, query: current ?? item.suggested_name ?? '' });
  }

  /**
   * O produto escolhido para a linha da nota confirmada (domain/receiptCorrection productCorrection). O mesmo produto
   * não grava nada; o que saiu do catálogo avisa e busca os produtos de novo; o resto grava pela espera da nota, com o
   * item "gravando" (o chip desligado) até ela voltar.
   */
  function chooseCorrection(item: ReceiptItem, choice: ProductChoice) {
    setPicker(null);
    const pick = productCorrection(item, choice, catalog);
    if (pick.kind === 'nothing') return;
    if (pick.kind === 'gone') {
      const notice = correctionNotice('productGone', 'change');
      notify(notice.title, notice.message);
      void products.refetch();
      return;
    }
    // A resposta da troca: com ela, depois de a nota voltar, a oferta de excluir o produto de antes.
    let answer: { productId: string; changed: boolean } | undefined;
    void settleValue(
      changeItem.mutateAsync({ item, target: pick.target, freezeKind: pick.freezeKind }),
      (result) => {
        answer = result;
      },
      { itemId: item.id, saved: PRODUCT_SAVED_NOT_SHOWN, value: false },
      notifyCorrectionError('change'),
    ).then(() => {
      // Só depois da espera pela nota (a linha já com o produto novo, se ela voltou), e só com a troca que respondeu:
      // a recusa e a falta de resposta não deixam `answer`. Se dá para excluir, quem diz é a leitura de lá.
      if (answer) leftOffer.check(item.id, item.product_id, answer);
    });
  }

  /** "Item" na nota confirmada: primeiro o produto do item que faltou. */
  function startAdd() {
    if (!onlineManager.isOnline()) {
      const notice = correctionOffline('add');
      notify(notice.title, notice.message);
      return;
    }
    if (valueWrites.current) {
      const notice = writingNow.current.size ? OTHER_ITEM_SAVING : RECEIPT_BEING_UPDATED;
      notify(notice.title, notice.message);
      return;
    }
    // A decisão de incluir vem do que a tela mostra: depois de um envio cuja resposta se perdeu, a nota relida mostra
    // se a linha chegou, e a pessoa não a inclui duas vezes.
    if (behind()) {
      void catchUp(correctionCatchUp('add'));
      return;
    }
    pendingAdd.current = null;
    setPicker({ kind: 'addProduct' });
  }

  /**
   * O produto do item que faltou: o formulário abre com ele e com o id feito aqui, o mesmo em todo envio. No iOS, um
   * modal aberto enquanto outro fecha falha: o formulário espera o onDismiss do seletor (openPendingAdd).
   */
  function chooseAdded(choice: ProductChoice) {
    const pick = addedProduct(choice, catalog);
    setPicker(null);
    if (pick.kind === 'nothing') return;
    if (pick.kind === 'gone') {
      const notice = correctionNotice('productGone', 'add');
      notify(notice.title, notice.message);
      void products.refetch();
      return;
    }
    const open = { adding: pick.product, id: newReceiptItemId() };
    addSent.current = null;
    if (Platform.OS === 'ios') pendingAdd.current = open;
    else setEditing(open);
  }

  /** O seletor de produto acabou de sumir (só no iOS): o formulário do item que faltou, se um produto foi escolhido. */
  function openPendingAdd() {
    const open = pendingAdd.current;
    pendingAdd.current = null;
    if (open) setEditing(open);
  }

  /**
   * "Incluir item": o item que faltou, com o que foi pago por ele (zero não entra: o brinde vai pela despensa). Antes
   * de gravar, a mesma pergunta da confirmação quando já está na despensa, e a de incluir, porque a linha não muda nem
   * sai depois. Tudo sob a trava do toque. Gravado pela espera da nota, com o mesmo id: o envio de novo depois de uma
   * falha não cria outra linha.
   */
  async function saveAddedItem(values: ItemValues, choice: AddedItemPantryChoice) {
    if (!editing || !('adding' in editing)) return;
    const { adding: product, id: addId } = editing;
    if (hasNoValue(values)) {
      notify(ADD_ITEM_NEEDS_VALUE.title, ADD_ITEM_NEEDS_VALUE.message);
      return;
    }
    if (addLock.current || valueWrites.current) return;
    // A busca de fundo falhou: a nota em tela pode estar atrás (outro aparelho pode já ter incluído o item). O envio de
    // novo do mesmo formulário passa: a decisão foi a do primeiro, e o banco compara o pedido.
    if (addSent.current !== addId && receiptQuery.isError) {
      notify(CORRECTION_STALE.title, CORRECTION_STALE.message);
      return;
    }
    addLock.current = true;
    setCheckingAdd(true);
    let request: AddedItemRequest;
    let freezeAfter: RepeatFreeze[] = [];
    try {
      request = addedItemRequest({ id: addId, values, product, choice, purchasedOn, freezer });
      if (request.pantry) {
        // As abreviações aprendidas, mesmo com o hook desligado na nota confirmada.
        const repeats = await skipPantryRepeats([request], await loadLearnedAbbreviations(queryClient));
        [request] = repeats.payload;
        freezeAfter = repeats.freezeAfter;
      }
      const question = addItemSummary(request, product.name);
      if (!(await askYesNo(question.title, question.message, question.confirmLabel, question.cancelLabel))) return;
    } catch (err) {
      onError(err);
      return;
    } finally {
      addLock.current = false;
      setCheckingAdd(false);
    }
    addSent.current = addId;
    void settleValue(
      addItem.mutateAsync(request),
      ({ added, same }) => {
        // O primeiro envio tinha chegado, e a pessoa mudou algo antes de mandar de novo: nada desta vez foi gravado.
        if (!added && !same) notify(ADDED_BEFORE.title, ADDED_BEFORE.message);
        setEditing(null);
        // A compra do carrinho que a linha "Congelei" repete vai para o congelador, como na confirmação.
        if ((added || same) && freezeAfter.length) void freezeRepeated(freezeAfter);
        return added || same;
      },
      { saved: ITEM_SAVED_NOT_SHOWN },
      notifyCorrectionError('add'),
    );
  }

  // O seletor de produto: na revisão, o de sempre; na nota confirmada, a troca (`product`) ou o item que faltou.
  const pickerMode: 'review' | 'change' | 'add' | null =
    picker?.kind === 'addProduct' ? 'add' : picker?.kind === 'product' ? (isDraft ? 'review' : 'change') : null;
  const pickerItem = picker && (picker.kind === 'product' || picker.kind === 'category') ? items.find((i) => i.id === picker.itemId) : undefined;
  // Os nomes que a pessoa já deu a outros itens desta nota: o seletor confere com eles também ("Pitaya" e
  // "Pitayas" na mesma nota). Ficam num índice pequeno à parte, para o da casa não ser refeito a cada escolha.
  const noteIndex = indexNames(
    pickerItem && pickerMode === 'review'
      ? noteNames(
          items.map((item) => ({ id: item.id, product: resolvedItems.get(item.id)!.product })),
          keptNames,
          pickerItem.id,
        )
      : [],
  );

  const confirmButton = isDraft ? (
    <Button
      title={`Confirmar nota (${items.length} ${items.length === 1 ? 'item' : 'itens'})`}
      icon="check"
      onPress={doConfirm}
      loading={confirm.isPending || checkingPantry || listPending || saveTotal.isPending || settlingValue}
      disabled={!items.length || listFailed}
    />
  ) : null;
  const removeButton = (
    <Button
      title={isDraft ? 'Descartar nota' : 'Excluir nota'}
      variant="danger"
      icon="trash-can-outline"
      onPress={() => {
        // O texto da pergunta vem do status em tela: com a busca que falhou, a nota pode já estar confirmada lá.
        if (refuseStale()) return;
        confirmAction(
          isDraft ? 'Descartar nota' : 'Excluir nota',
          isDraft ? 'Os itens lidos serão apagados.' : 'Os preços desta nota saem do comparativo. Itens já na despensa continuam.',
          isDraft ? 'Descartar' : 'Excluir',
          () => deleteReceipt.mutate(photos, { onSuccess: () => router.back(), onError }),
        );
      }}
    />
  );

  return (
    // "Confirmar nota" fica no rodapé fixo, sempre à vista. No computador, o rodapé leva também o "Descartar nota"
    // (no celular, ele vem no fim, depois dos itens), os dois encostados à direita, embaixo da coluna do lado: a ordem
    // do teclado e do leitor de tela continua a do celular, os itens antes das duas ações.
    <Screen
      edges={[]}
      wide
      footer={
        desktop ? (
          <Actions end>
            {removeButton}
            {confirmButton}
          </Actions>
        ) : (
          (confirmButton ?? undefined)
        )
      }>
      <Stack.Screen options={{ title: isDraft ? 'Revisar nota' : 'Nota fiscal' }} />

      {receiptQuery.isError ? <StaleNotice onRetry={() => receiptQuery.refetch()} /> : null}

      {/* No computador, os itens ficam na coluna principal, e o que vem antes deles no celular (o cabeçalho com o
          mercado, a data e o total, os avisos, a lista de compras) na do lado, que vem antes na ordem do teclado e do
          leitor de tela, como no celular. As duas rolam com a tela: nada fica escondido numa rolagem de dentro. */}
      <Columns
        sideFirst
        sideWidth={DESKTOP_PANEL_SIDE_WIDTH}
        side={
          <>
            {duplicate ? (
              <Card style={styles.gapSm}>
                <Row>
                  <Icon name="content-duplicate" color="warning" />
                  <Text variant="body" style={styles.flex}>
                    {duplicateReceiptNotice(duplicate)}
                  </Text>
                </Row>
                <Row>
                  <Button
                    title="Ver a outra nota"
                    variant="secondary"
                    compact
                    onPress={() => router.push({ pathname: '/nota/[id]', params: { id: duplicate.id } })}
                  />
                  <Button
                    title="Excluir esta"
                    variant="ghost"
                    icon="trash-can-outline"
                    compact
                    onPress={() => {
                      // A nota em tela pode já estar confirmada em outro aparelho: sem a busca, não se apaga às cegas.
                      if (refuseStale()) return;
                      confirmAction(
                        'Excluir esta nota?',
                        'Os itens lidos nesta revisão serão apagados. A outra nota continua como está.',
                        'Excluir',
                        () => deleteReceipt.mutate(photos, { onSuccess: () => router.back(), onError }),
                      );
                    }}
                  />
                </Row>
              </Card>
            ) : null}

            <Card style={styles.gap}>
              {/* O cabeçalho (mercado, data, total e quem pagou) se corrige na revisão e na nota confirmada. */}
              <View style={styles.storeRow}>
                <Pressable onPress={() => setPicker({ kind: 'store' })} style={[styles.storeRow, styles.flex]}>
                  <Icon name="store-outline" color="primary" />
                  <View style={styles.flex}>
                    <Text variant="small">Mercado</Text>
                    <Text variant="heading">{receipt.store?.name ?? 'Toque para escolher'}</Text>
                    {notePrinted ? <Text variant="muted">{notePrinted}</Text> : null}
                  </View>
                  <Icon name="chevron-right" color="textMuted" />
                </Pressable>
                {noteStore && canRenameStore(noteStore) ? (
                  <IconButton icon="pencil-outline" label="Renomear o mercado" onPress={() => setRenamingStore(true)} />
                ) : null}
              </View>
              <DateField
                label="Data da compra"
                value={dateText ?? formatBRDate(purchasedOn)}
                onChangeText={setDateText}
                onBlur={commitDate}
                onSubmitEditing={commitDate}
              />
              <Row style={styles.between}>
                <Text variant="muted">Soma dos itens</Text>
                <Text variant="label">{formatBRL(gap.itemsTotal)}</Text>
              </Row>
              {totalText != null ? (
                <View style={styles.gapSm}>
                  <TextField
                    label={RECEIPT_TOTAL_LABEL}
                    value={totalText}
                    onChangeText={setTotalText}
                    onSubmitEditing={saveTypedTotal}
                    keyboardType="decimal-pad"
                    placeholder="0,00"
                    hint={RECEIPT_TOTAL_HINT}
                    autoFocus
                  />
                  <Row>
                    <Button
                      title={SAVE_TOTAL_LABEL}
                      compact
                      onPress={saveTypedTotal}
                      loading={isDraft ? saveTotal.isPending : correctTotal.isPending}
                    />
                    <Button title="Cancelar" variant="ghost" compact onPress={() => setTotalText(null)} />
                  </Row>
                </View>
              ) : (
                // O total dá para corrigir (a leitura também erra o total) ou informar, também depois de confirmar; nunca
                // é obrigatório.
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={totalAccess.label}
                  accessibilityHint={totalAccess.hint}
                  hitSlop={TOTAL_ROW_SLOP}
                  onPress={() => setTotalText(receiptTotalField(receipt.total))}
                  style={[styles.totalRow, styles.between]}>
                  <Text variant="muted">{RECEIPT_TOTAL_LABEL}</Text>
                  <Row gap={space.xs}>
                    <Text variant="label" color={hasReceiptTotal(receipt.total) ? undefined : 'primary'}>
                      {receiptTotalText(receipt.total)}
                    </Text>
                    <Icon name="pencil-outline" size={16} color="textMuted" />
                  </Row>
                </Pressable>
              )}
              {notices.length ? (
                <View style={styles.gapXs}>
                  {notices.map((text) => (
                    <Badge key={text} label={text} tone="warning" />
                  ))}
                </View>
              ) : null}
              {/* "Quem pagou" só serve à divisão de gastos de Finanças: com a chave desligada (lib/features), uma pergunta
                a menos na revisão. */}
              {FEATURES.finance ? (
                <PayerChips
                  value={receipt.paid_by}
                  onChange={(paidBy) => {
                    if (!refuseStale()) updateReceipt.mutate({ paid_by: paidBy }, { onError });
                  }}
                />
              ) : null}
              {isDraft ? null : <Text variant="small">{CONFIRMED_EDIT_NOTE}</Text>}
              {photos.length ? (
                <Button
                  title={photos.length > 1 ? `Ver fotos da nota (${photos.length})` : 'Ver foto da nota'}
                  icon="image-outline"
                  variant="secondary"
                  compact
                  onPress={showImages}
                />
              ) : null}
            </Card>

            {alerts.size ? (
              <Card style={styles.gapSm}>
                <Row>
                  <Icon name="tag-arrow-up-outline" color="warning" />
                  <Text variant="heading" style={styles.flex}>
                    {alerts.size === 1 ? 'Um item saiu mais caro' : `${alerts.size} itens saíram mais caros`}
                  </Text>
                </Row>
                <Text variant="muted">
                  Comparando com o que a casa pagou nos últimos meses, dava para economizar cerca de {formatBRL(saving)}. Os avisos estão
                  nos itens.
                </Text>
              </Card>
            ) : null}

            {listFailed ? (
              <Card style={styles.gapSm}>
                <Text variant="muted">
                  Não deu para carregar a lista de compras. A nota é confirmada junto com o que sai da lista: tente de novo.
                </Text>
                <Button
                  title="Tentar de novo"
                  icon="refresh"
                  variant="secondary"
                  compact
                  onPress={() => {
                    if (openList.isError) void openList.refetch();
                    if (links.isError) void links.refetch();
                  }}
                />
              </Card>
            ) : null}

            {listItems.length && !listFailed ? (
              <ReceiptListSection
                listItems={listItems}
                matches={listMatches}
                receipt={items.map((item) => {
                  const resolved = resolvedItems.get(item.id)!;
                  return {
                    id: item.id,
                    name: resolved.productName ?? item.suggested_name ?? item.raw_description,
                    category: resolved.category,
                  };
                })}
                onChoose={(listItemId, choice) => setListChoices((prev) => ({ ...prev, [listItemId]: choice }))}
              />
            ) : null}
          </>
        }>
        {isDraft ? (
          <Text variant="muted">
            Confira cada item. Produtos ligam a mesma coisa entre mercados diferentes — é isso que permite comparar preços.
          </Text>
        ) : null}

        {/* As sugestões de nome de uma vez só, em vez de item por item; depois, o "Desfazer" de todas, com o foco. */}
        {isDraft && (bulkLeft.length > 0 || suggestions.size >= BULK_SUGGESTIONS_FROM) ? (
          <Card style={styles.gapSm}>
            {bulkLeft.length > 0 ? (
              <>
                <Text variant="small">{bulkUsedText(bulkLeft.length)}</Text>
                <Button
                  ref={bulkUndoRef}
                  title={bulkUndoButton(bulkLeft.length)}
                  icon="undo-variant"
                  variant="secondary"
                  compact
                  onPress={undoAllSuggestions}
                />
              </>
            ) : null}
            {suggestions.size >= BULK_SUGGESTIONS_FROM ? (
              <>
                <Text variant="small">{bulkSuggestionText(suggestions.size)}</Text>
                <Button
                  ref={bulkUseRef}
                  title={bulkSuggestionButton(suggestions.size)}
                  icon="check-all"
                  variant="secondary"
                  onPress={applyAllSuggestions}
                />
              </>
            ) : null}
          </Card>
        ) : null}

        <Section
          title={`Itens (${items.length})`}
          action={
            !can.addItem ? null : isDraft ? (
              <Button title="Item" icon="plus" variant="ghost" compact onPress={() => setEditing({})} />
            ) : corrections ? (
              // Na nota confirmada, o item que a leitura perdeu (só com o banco que tem as correções).
              <Button
                title="Item"
                icon="plus"
                variant="ghost"
                compact
                accessibilityLabel={ADD_ITEM_ACCESSIBILITY}
                onPress={startAdd}
              />
            ) : null
          }>
          {items.map((item) => {
            const resolved = resolvedItems.get(item.id)!;
            const alert = alertText(alerts.get(item.id));
            const before = beforeUse[item.id];
            const prompt = unpricedPrompt(gap, item.id, receipt, leftUnpriced, savedUnshown);
            const chosenName = resolved.productName ?? (resolved.product.kind === 'new' ? resolved.product.name : null);
            // O peso gravado (ou que está gravando) que a nota em tela ainda não mostra também não pergunta de novo.
            const weighing =
              isDraft &&
              !packaged.has(item.id) &&
              !savedUnshown.has(item.id) &&
              !writingIds.has(item.id) &&
              asksWeight(item, resolved.category, chosenName);
            return isDraft ? (
              <DraftItemCard
                key={item.id}
                item={item}
                resolved={resolved}
                alert={gone.chosen.includes(item.id) ? GONE_CHOICE_HINT : alert}
                prompt={prompt}
                weighing={weighing}
                onSaveWeight={(text) => saveWeight(item, text)}
                onPackaged={() => setPackaged((prev) => new Set([...prev, item.id]))}
                pack={packPart(item, resolved.category, chosenName)}
                onUseSuggestion={applySuggestion}
                onLeaveUnpriced={() => leaveUnpriced([item.id])}
                onEdit={() => setEditing({ item })}
                onPickProduct={() =>
                  setPicker({ kind: 'product', itemId: item.id, query: resolved.productName ?? item.suggested_name ?? '' })
                }
                onPickCategory={() => setPicker({ kind: 'category', itemId: item.id })}
                onTogglePantry={() => override(item.id, { pantry: !resolved.pantry })}
                onChangeExpiry={(iso) => override(item.id, { expiryManual: true, expiresOn: iso })}
                freezer={freezer}
                onToggleFrozen={(on) => setOverrides((prev) => ({ ...prev, [item.id]: toggleFrozen(prev[item.id], on) }))}
                similar={suggestions.get(item.id) ?? null}
                onUseName={(name) => applyHouseName(item.id, name)}
                onKeepName={() => {
                  const name = resolved.productName;
                  if (name) setKeptNames((prev) => ({ ...prev, [item.id]: name }));
                }}
                previousName={before ? resolveItem(item, before.override, catalog, purchasedOn).productName : undefined}
                onUndoName={() => undoHouseName(item.id)}
              />
            ) : (
              <ConfirmedItemCard
                key={item.id}
                item={item}
                title={item.product_id ? (catalog.get(item.product_id)?.name ?? item.raw_description) : item.raw_description}
                category={resolved.category}
                artName={catalog.get(item.product_id ?? '')?.name ?? item.raw_description}
                alert={alert}
                change={can.changeProduct && corrections ? { writing: writingIds.has(item.id), onPress: () => startChange(item) } : null}
                changeRef={leftOffer.chipRef(item.id)}
                left={
                  leftShown?.itemId === item.id ? (
                    <LeftProductOffer
                      left={leftShown}
                      name={catalog.get(leftShown.productId)?.name ?? leftShown.name}
                      busy={leftOffer.busy}
                      onDelete={leftOffer.remove}
                      onKeep={leftOffer.keep}
                      onShown={leftOffer.shown}
                    />
                  ) : null
                }
                prompt={prompt}
                onUse={applySuggestion}
                onFill={() => setEditing({ item })}
                pack={packPart(item, resolved.category, item.product_id ? (catalog.get(item.product_id)?.name ?? null) : null)}
              />
            );
          })}
        </Section>
      </Columns>

      {desktop ? null : removeButton}
      {/* O anúncio da oferta de excluir o produto de antes, no navegador: fora do cartão, que ela deixa quando sai. */}
      {leftOffer.region}
      {/* O anúncio do "Usar as N sugestões", no navegador: fora do cartão, que muda quando ele age. */}
      {bulkAnnounce.region}

      {renamingStore && noteStore ? (
        <RenameStoreModal store={noteStore} stores={stores.data ?? []} onClose={() => setRenamingStore(false)} />
      ) : null}

      <PickerModal
        visible={picker?.kind === 'store'}
        title="Mercado"
        placeholder="Buscar ou criar mercado"
        options={(stores.data ?? []).map((s) => ({
          id: s.id,
          title: s.name,
          subtitle: s.address ?? undefined,
          keywords: s.printed_name ?? undefined,
        }))}
        onClose={() => setPicker(null)}
        onSelect={(storeId) => chooseStore({ id: storeId })}
        extraActions={(query) =>
          query ? (
            <Button title={`Criar "${query}"`} icon="plus" variant="secondary" compact onPress={() => chooseStore({ name: query })} />
          ) : null
        }
      />

      <PickerModal
        visible={pickerMode != null}
        title={pickerMode === 'add' ? ADD_ITEM_PICKER_TITLE : pickerMode === 'change' ? CHANGE_PRODUCT_TITLE : 'Qual produto é este?'}
        message={pickerMode === 'add' ? addItemPickerMessage(receipt.source) : pickerMode === 'change' ? changeProductMessage(pickerItem) : undefined}
        initialQuery={picker?.kind === 'product' ? picker.query : ''}
        options={(products.data ?? []).map((p) => ({
          id: p.id,
          title: p.name,
          subtitle: getCategory(p.category).label,
          left: <CategoryIcon category={p.category} name={p.name} size={32} />,
        }))}
        onClose={() => setPicker(null)}
        // Só no iOS: o formulário do item que faltou abre depois que o seletor sumiu.
        onDismiss={openPendingAdd}
        suggestionsTitle="Nomes parecidos"
        suggestions={(query) => {
          if (!query) return [];
          if (pickerMode === 'change' || pickerMode === 'add') {
            // Na nota confirmada: sem os nomes de outros itens desta nota, e o nome sem produto diz a categoria que o
            // produto novo teria (a mesma que vai para o banco).
            const line: CorrectionLine | null = pickerMode === 'change' ? (pickerItem ?? null) : null;
            return similarNames(query, houseNames, {
              category: newProductCategory(query, line),
              exceptProductId: pickerMode === 'change' ? (pickerItem?.product_id ?? null) : null,
              also: NO_NOTE_NAMES,
            }).map((name) => {
              const choice = correctionNameChoice(name, line, catalog);
              return {
                id: name.productId ?? `${NAME_OPTION}${name.key}`,
                title: name.name,
                subtitle: choice.kind === 'new' ? suggestionSubtitle(nameSourceLabel(name), choice.category) : nameSourceLabel(name),
                left: <CategoryIcon category={choice.kind === 'new' ? choice.category : name.category} name={name.name} size={32} />,
              };
            });
          }
          if (!pickerItem) return [];
          const current = resolvedItems.get(pickerItem.id);
          return similarNames(query, houseNames, {
            category: current?.category,
            exceptProductId: current?.product.kind === 'existing' ? current.product.productId : null,
            also: noteIndex,
          }).map((name) => ({
            id: name.productId ?? `${name.source === 'nota' ? NOTE_OPTION : NAME_OPTION}${name.key}`,
            title: name.name,
            subtitle: nameSourceLabel(name),
            left: <CategoryIcon category={name.category} name={name.name} size={32} />,
          }));
        }}
        onSelect={(optionId) => {
          if (pickerMode === 'change') {
            if (pickerItem) chooseCorrection(pickerItem, { kind: 'existing', productId: optionId });
            else setPicker(null);
            return;
          }
          if (pickerMode === 'add') return chooseAdded({ kind: 'existing', productId: optionId });
          if (pickerItem) changeProduct(pickerItem.id, { product: { kind: 'existing', productId: optionId } });
          setPicker(null);
        }}
        onSelectSuggestion={(optionId) => {
          // Um nome parecido: produto da casa, nome da casa sem produto ou nome dado a outro item desta nota.
          const product = catalog.get(optionId);
          if (pickerMode === 'change' || pickerMode === 'add') {
            const chosen = product
              ? { name: product.name, category: product.category, productId: product.id }
              : houseNames.byKey.get(optionId.slice(NAME_OPTION.length));
            const line = pickerMode === 'change' ? (pickerItem ?? null) : null;
            const choice: ProductChoice = chosen ? correctionNameChoice(chosen, line, catalog) : { kind: 'none' };
            if (pickerMode === 'add') return chooseAdded(choice);
            if (pickerItem) chooseCorrection(pickerItem, choice);
            else setPicker(null);
            return;
          }
          const chosen = product
            ? { name: product.name, category: product.category, productId: product.id }
            : optionId.startsWith(NOTE_OPTION)
              ? noteIndex.byKey.get(optionId.slice(NOTE_OPTION.length))
              : houseNames.byKey.get(optionId.slice(NAME_OPTION.length));
          if (pickerItem && chosen) applyHouseName(pickerItem.id, chosen);
          setPicker(null);
        }}
        extraActions={(query) => {
          if (pickerMode === 'change' || pickerMode === 'add') {
            // Usar o nome que já existe e criar o produto, com a categoria dita no botão; sem "Não acompanhar".
            const line = pickerMode === 'change' ? (pickerItem ?? null) : null;
            const { existing, create } = correctionActions(query, houseNames, line, catalog);
            const choose = (choice: ProductChoice) => {
              if (pickerMode === 'add') chooseAdded(choice);
              else if (pickerItem) chooseCorrection(pickerItem, choice);
              else setPicker(null);
            };
            if (!existing && !create) return null;
            return (
              <View style={styles.gapSm}>
                {existing ? (
                  <Button
                    title={existing.label}
                    icon="swap-horizontal"
                    variant="secondary"
                    compact
                    onPress={() => choose(existing.choice)}
                  />
                ) : null}
                {create ? (
                  <Button
                    title={create.title}
                    icon="plus"
                    variant={existing ? 'ghost' : 'secondary'}
                    compact
                    onPress={() => choose(create.choice)}
                  />
                ) : null}
              </View>
            );
          }
          const current = pickerItem ? resolvedItems.get(pickerItem.id) : undefined;
          if (!pickerItem || !current) return null;
          // O mesmo nome com outra grafia ("Bananas", com "Banana" na casa): usar o que já existe vem antes de criar outro.
          const { existing, create } = typedNameActions(query, houseNames, noteIndex, current, catalog);
          return (
            <View style={styles.gapSm}>
              {existing ? (
                <Button
                  title={existingNameLabel(existing)}
                  icon="swap-horizontal"
                  variant="secondary"
                  compact
                  onPress={() => {
                    applyHouseName(pickerItem.id, existing);
                    setPicker(null);
                  }}
                />
              ) : null}
              {create ? (
                <Button
                  title={create.title}
                  icon="plus"
                  variant={existing ? 'ghost' : 'secondary'}
                  compact
                  onPress={() => {
                    changeProduct(pickerItem.id, create.override);
                    setPicker(null);
                  }}
                />
              ) : null}
              <Button
                title="Não acompanhar preço deste item"
                icon="eye-off-outline"
                variant="ghost"
                compact
                onPress={() => {
                  changeProduct(pickerItem.id, { product: { kind: 'none' }, pantry: false });
                  setPicker(null);
                }}
              />
            </View>
          );
        }}
      />

      <PickerModal
        visible={picker?.kind === 'category'}
        title="Categoria"
        options={CATEGORIES.map((cat) => ({ id: cat.key, title: cat.label, left: <CategoryIcon category={cat.key} size={32} /> }))}
        onClose={() => setPicker(null)}
        onSelect={(category) => {
          if (pickerItem) {
            const current = resolveItem(pickerItem, overrides[pickerItem.id], catalog, purchasedOn);
            if (current.product.kind === 'new') {
              override(pickerItem.id, { product: { ...current.product, category }, pantry: undefined });
              forgetUndo(pickerItem.id);
            }
          }
          setPicker(null);
        }}
      />

      {editing && 'adding' in editing ? (
        // O item que faltou numa nota confirmada: o produto já escolhido, e o id deste formulário em todo envio.
        <ReceiptItemEditor
          key={editing.id}
          adding={{
            productLine: addItemProductLine(editing.adding),
            description: editing.adding.name,
            pantryDefault: addedItemPantryDefault(editing.adding),
            pantryOf: (choice, description, unit) =>
              addedItemPantry({ product: editing.adding, description, unit, choice, purchasedOn, freezer }),
            freezer,
          }}
          gapHint={addedItemHint(gap)}
          saving={addItem.isPending || checkingAdd}
          onClose={() => setEditing(null)}
          onSave={(values, choice) => void saveAddedItem(values, choice)}
        />
      ) : editing ? (
        <ReceiptItemEditor
          initial={editingItem}
          valueOnly={can.items === 'missingValue'}
          saving={saveItem.isPending || fillValue.isPending}
          onClose={() => setEditing(null)}
          onSave={saveEditedItem}
          onDelete={
            editingItem && isDraft
              ? () => {
                  if (refuseStale()) return;
                  const target = editingItem;
                  setEditing(null);
                  // Pelo mesmo caminho das outras gravações de item: até a nota voltar sem ele, "Confirmar nota"
                  // espera (iria com o item apagado, ou perguntaria pelo valor dele).
                  void settleValue(deleteItem.mutateAsync(target.id));
                }
              : undefined
          }
        />
      ) : null}

      <ImageViewer urls={imageUrls} onClose={() => setImageUrls(null)} />
    </Screen>
  );
}

function DraftItemCard({
  item,
  resolved,
  alert,
  prompt,
  weighing,
  onSaveWeight,
  onPackaged,
  pack,
  onUseSuggestion,
  onLeaveUnpriced,
  onEdit,
  onPickProduct,
  onPickCategory,
  onTogglePantry,
  onChangeExpiry,
  freezer,
  onToggleFrozen,
  similar,
  onUseName,
  onKeepName,
  previousName,
  onUndoName,
}: {
  item: ReceiptItem;
  resolved: ResolvedItem;
  /** Aviso de preço já descrito (describePriceAlert). */
  alert: string | null;
  /** A pergunta do item sem valor (domain/receiptGap); null se ele tem valor ou se a pessoa já respondeu. */
  prompt: UnpricedPrompt | null;
  /** O item pode ter sido pesado no balcão (domain/receiptWeight) e a pessoa ainda não respondeu. */
  weighing: boolean;
  /** Grava o peso digitado; false quando não gravou (o peso não deu para ler), e o campo continua aberto. */
  onSaveWeight: (text: string) => boolean;
  onPackaged: () => void;
  /** A pergunta (ou a resposta) de quantos vêm na embalagem dos ovos; null nas outras linhas. */
  pack: ReactNode;
  onUseSuggestion: (suggestion: GapSuggestion) => void;
  onLeaveUnpriced: () => void;
  onEdit: () => void;
  onPickProduct: () => void;
  onPickCategory: () => void;
  onTogglePantry: () => void;
  onChangeExpiry: (iso: string | null) => void;
  /** Os dias do congelador (useFreezer): null sem ele no banco. */
  freezer: FreezeDays | null;
  onToggleFrozen: (on: boolean) => void;
  /** A sugestão de nome deste produto novo (domain/receiptNames, receiptNameSuggestion); null sem nenhuma. */
  similar: SimilarName | null;
  onUseName: (name: SimilarName) => void;
  onKeepName: () => void;
  /** Depois de "Usar": o nome que o item tinha antes (null se não tinha produto); undefined sem nada a desfazer. */
  previousName?: string | null;
  onUndoName: () => void;
}) {
  const { product } = resolved;

  const productLabel =
    product.kind === 'existing'
      ? resolved.productName ?? 'Produto'
      : product.kind === 'new'
        ? `Novo: ${product.name}`
        : 'Sem acompanhamento de preço';
  // O desenho segue o produto escolhido: "LT INT ITALAC" ligado a "Leite integral" vira leite.
  const artName =
    product.kind === 'existing'
      ? resolved.productName ?? item.raw_description
      : product.kind === 'new'
        ? product.name
        : item.raw_description;

  return (
    <Card style={styles.gapSm}>
      <Row>
        <CategoryIcon category={resolved.category} name={artName} size={36} />
        <View style={styles.flex}>
          <Text variant="small">{item.raw_description}</Text>
          <Text variant="muted">{quantityText(item)}</Text>
        </View>
        <ItemValue item={item} />
        <IconButton icon="pencil-outline" label={`Editar ${item.raw_description}`} onPress={onEdit} />
      </Row>
      {alert ? <Badge label={alert} tone="warning" /> : null}
      <Row style={styles.wrap}>
        <Chip
          label={productLabel}
          icon={product.kind === 'existing' ? 'link-variant' : product.kind === 'new' ? 'plus-circle-outline' : 'eye-off-outline'}
          selected={product.kind === 'existing'}
          onPress={onPickProduct}
        />
        {product.kind === 'new' ? (
          <Chip label={getCategory(resolved.category).label} icon="tag-outline" onPress={onPickCategory} />
        ) : null}
      </Row>
      {prompt ? <ValueQuestion prompt={prompt} onUse={onUseSuggestion} onFill={onEdit} onLeave={onLeaveUnpriced} /> : null}
      {weighing ? <WeightQuestion item={item} onSave={onSaveWeight} onPackaged={onPackaged} /> : null}
      {pack}
      {similar ? (
        <View style={styles.gapXs}>
          <Text variant="small">{similarNameHint(similar)}</Text>
          <Row style={styles.wrap}>
            <Chip label={`Usar "${similar.name}"`} icon="swap-horizontal" onPress={() => onUseName(similar)} />
            <Chip label="Manter o nome" onPress={onKeepName} />
          </Row>
        </View>
      ) : null}
      {previousName !== undefined ? (
        <Row style={styles.wrap}>
          {previousName ? <Text variant="small">{`Antes: "${previousName}"`}</Text> : null}
          <Chip label="Desfazer" icon="undo-variant" onPress={onUndoName} />
        </Row>
      ) : null}
      {product.kind !== 'none' ? (
        <ReceiptPantryChoice
          rawDescription={item.raw_description}
          resolved={resolved}
          freezer={freezer}
          onTogglePantry={onTogglePantry}
          onChangeExpiry={onChangeExpiry}
          onToggleFrozen={onToggleFrozen}
        />
      ) : null}
    </Card>
  );
}

/**
 * O item da nota confirmada: o produto (o toque abre a tela dele), a quantidade e o valor, e o que ainda se corrige
 * nele (domain/receiptEdit): o produto ("Trocar produto", com o banco que tem as correções), o valor do que ficou sem
 * e quantos vêm na embalagem, que não mexe no valor nem na despensa.
 */
function ConfirmedItemCard({
  item,
  title,
  category,
  artName,
  alert,
  change,
  changeRef,
  left,
  prompt,
  onUse,
  onFill,
  pack,
}: {
  item: ReceiptItem;
  /** O nome do produto, ou a descrição da nota. */
  title: string;
  category: string;
  artName: string;
  /** Aviso de preço já descrito (describePriceAlert). */
  alert: string | null;
  /** "Trocar produto": null sem o banco que tem as correções; `writing` desliga o chip até a nota voltar. */
  change: { writing: boolean; onPress: () => void } | null;
  /** O chip "Trocar produto": o foco volta a ele quando a oferta de excluir o produto de antes sai. */
  changeRef: Ref<View>;
  /** A oferta de excluir o produto de antes, quando é desta linha (features/LeftProductOffer). */
  left: ReactNode;
  prompt: UnpricedPrompt | null;
  onUse: (suggestion: GapSuggestion) => void;
  onFill: () => void;
  pack: ReactNode;
}) {
  const button = changeProductButton(title, Boolean(item.product_id));
  return (
    <Card>
      <ListRow
        left={<CategoryIcon category={category} name={artName} size={36} />}
        title={title}
        subtitle={
          <View style={styles.gapXs}>
            <Text variant="muted">{quantityText(item)}</Text>
            {alert ? <Badge label={alert} tone="warning" /> : null}
          </View>
        }
        right={<ItemValue item={item} />}
        onPress={item.product_id ? () => router.push({ pathname: '/produto/[id]', params: { id: item.product_id! } }) : undefined}
      />
      {change ? (
        // Um chip, e não um botão largo: a nota comprida não cresce muito.
        <Row style={styles.wrap}>
          <Chip
            ref={changeRef}
            label={button.title}
            accessibilityLabel={button.accessibilityLabel}
            icon="swap-horizontal"
            disabled={change.writing}
            onPress={change.onPress}
          />
        </Row>
      ) : null}
      {left}
      {/* O valor do que ficou sem (domain/receiptEdit). */}
      {prompt ? <ValueQuestion prompt={prompt} onUse={onUse} onFill={onFill} /> : null}
      {pack}
    </Card>
  );
}

/** O valor do item; o que não tem valor diz "sem valor", baixinho, em vez de "R$ 0,00". */
function ItemValue({ item }: { item: ReceiptItem }) {
  return hasNoValue(item) ? <Text variant="muted">{UNPRICED_LABEL}</Text> : <Text variant="label">{formatBRL(item.total_price)}</Text>;
}

/**
 * A pergunta do item sem valor, no jeito da sugestão de nome: frase pequena e
 * botões. O app pergunta e sugere; nada é gravado sem o toque da pessoa.
 */
function ValueQuestion({
  prompt,
  onUse,
  onFill,
  onLeave,
}: {
  prompt: UnpricedPrompt;
  onUse: (suggestion: GapSuggestion) => void;
  onFill: () => void;
  onLeave?: () => void;
}) {
  const { suggestion } = prompt;
  return (
    <View style={styles.gapXs}>
      {prompt.text ? <Text variant="small">{prompt.text}</Text> : null}
      <Row style={styles.wrap}>
        {suggestion && prompt.useLabel ? <Chip label={prompt.useLabel} icon="check" onPress={() => onUse(suggestion)} /> : null}
        <Chip label={prompt.fillLabel} icon="pencil-outline" onPress={onFill} />
        {prompt.leaveLabel && onLeave ? <Chip label={prompt.leaveLabel} onPress={onLeave} /> : null}
      </Row>
      {prompt.caveat ? <Text variant="small">{prompt.caveat}</Text> : null}
    </View>
  );
}

/**
 * A pergunta do item que pode ter sido pesado no balcão: o peso da etiqueta,
 * ou "É embalagem". Como a do valor, nada é gravado sem o toque.
 */
function WeightQuestion({ item, onSave, onPackaged }: { item: ReceiptItem; onSave: (text: string) => boolean; onPackaged: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const save = () => {
    if (text != null && onSave(text)) setText(null);
  };
  // O que "Salvar peso" grava, enquanto a pessoa digita: o mesmo texto que o cartão da linha pesada vai mostrar.
  const kg = text ? readWeight(text) : null;
  return (
    <View style={styles.gapXs}>
      <Text variant="small">{weightQuestion(item)}</Text>
      {text != null ? (
        <>
          <Row style={styles.wrap}>
            <View style={styles.weight}>
              <TextField
                value={text}
                onChangeText={setText}
                placeholder={WEIGHT_PLACEHOLDER}
                keyboardType="decimal-pad"
                autoFocus
                onSubmitEditing={save}
                accessibilityLabel={`Peso de ${item.raw_description}`}
              />
            </View>
            <Chip label="Salvar peso" icon="check" onPress={save} />
            <Chip label="Cancelar" onPress={() => setText(null)} />
          </Row>
          {text.trim() ? <Text variant="small">{kg != null ? quantityText(weighedLine(item, kg)) : WEIGHT_NOT_READ}</Text> : null}
        </>
      ) : (
        <Row style={styles.wrap}>
          <Chip label="Informar o peso" icon="scale" onPress={() => setText('')} />
          <Chip label="É embalagem" onPress={onPackaged} />
        </Row>
      )}
    </View>
  );
}

/**
 * Quantos ovos vêm na embalagem: os tamanhos de sempre num toque, "Outro"
 * para digitar e `skipLabel` para não responder (ou desistir de mudar).
 */
function PackQuestion({
  item,
  category,
  onSave,
  onSkip,
  skipLabel,
}: {
  item: ReceiptItem;
  category: string;
  onSave: (count: number | null) => boolean;
  onSkip: () => void;
  skipLabel: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const saveTyped = () => {
    if (text != null && onSave(readPackCount(text))) setText(null);
  };
  return (
    <View style={styles.gapXs}>
      <Text variant="small">{PACK_QUESTION}</Text>
      {text != null ? (
        <Row style={styles.wrap}>
          <View style={styles.weight}>
            <TextField
              value={text}
              onChangeText={setText}
              placeholder="Quantos vêm"
              keyboardType="number-pad"
              autoFocus
              onSubmitEditing={saveTyped}
              accessibilityLabel={`Quantos vêm em ${item.raw_description}`}
            />
          </View>
          <Chip label="Salvar" icon="check" onPress={saveTyped} />
          <Chip label="Cancelar" onPress={() => setText(null)} />
        </Row>
      ) : (
        <Row style={styles.wrap}>
          {PACK_CHOICES.map((count) => (
            // Sem o rótulo, o leitor de tela diz só "10": com a categoria, diz "10 ovos" (de qual item é, pelo cartão).
            <Chip key={count} label={String(count)} accessibilityLabel={packLabel(count, category)} onPress={() => onSave(count)} />
          ))}
          <Chip label="Outro" icon="pencil-outline" onPress={() => setText('')} />
          <Chip label={skipLabel} onPress={onSkip} />
        </Row>
      )}
    </View>
  );
}

/** O que já se sabe de quantos vêm ("10 ovos na embalagem: R$ 1,40 o ovo"); a resposta da revisão se muda aqui. */
function PackAnswer({
  item,
  count,
  category,
  onChange,
}: {
  item: ReceiptItem;
  count: number;
  category: string;
  onChange?: (count: number | null) => boolean;
}) {
  const [changing, setChanging] = useState(false);
  if (changing && onChange) {
    return (
      <PackQuestion
        item={item}
        category={category}
        onSave={(next) => {
          const saved = onChange(next);
          if (saved) setChanging(false);
          return saved;
        }}
        onSkip={() => setChanging(false)}
        skipLabel="Cancelar"
      />
    );
  }
  return (
    <Row style={styles.wrap}>
      <Text variant="small">{packLine(item, count, category)}</Text>
      {onChange ? (
        <Chip
          label="Mudar"
          icon="pencil-outline"
          accessibilityLabel={`Mudar a quantidade de ${item.raw_description}`}
          onPress={() => setChanging(true)}
        />
      ) : null}
    </Row>
  );
}

/**
 * Fotos da nota; nota comprida vem em partes, uma embaixo da outra. No celular, a tela inteira; no computador, uma
 * caixa grande no meio da janela (SheetModal). Fecha pelo X e, no navegador, pelo Esc. A foto fica só na memória
 * (`RECEIPT_PHOTO_CACHE`): o servidor a apaga quando a nota é confirmada ou descartada, e o aparelho não guarda cópia.
 */
/** Nunca no disco: o padrão do expo-image ('disk') guardaria a foto no aparelho depois de o servidor a apagar. */
const RECEIPT_PHOTO_CACHE = 'memory';

function ImageViewer({ urls, onClose }: { urls: string[] | null; onClose: () => void }) {
  return (
    <SheetModal visible={Boolean(urls?.length)} photo onClose={onClose}>
      <Row style={styles.viewerHeader}>
        <Text variant="heading" style={styles.flex}>
          {urls && urls.length > 1 ? `Fotos da nota (${urls.length})` : 'Foto da nota'}
        </Text>
        <IconButton icon="close" label="Fechar" onPress={onClose} />
      </Row>
      {urls?.length === 1 ? (
        <Image source={{ uri: urls[0] }} style={styles.flex} contentFit="contain" cachePolicy={RECEIPT_PHOTO_CACHE} />
      ) : (
        <ScrollView contentContainerStyle={styles.photos}>
          {urls?.map((url, index) => (
            <Image
              key={url}
              source={{ uri: url }}
              style={styles.photo}
              contentFit="contain"
              cachePolicy={RECEIPT_PHOTO_CACHE}
              accessibilityLabel={`Parte ${index + 1} da nota`}
            />
          ))}
        </ScrollView>
      )}
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: space.md },
  gapSm: { gap: space.sm },
  gapXs: { gap: space.xs },
  wrap: { flexWrap: 'wrap' },
  between: { justifyContent: 'space-between' },
  storeRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  totalRow: { flexDirection: 'row', alignItems: 'center' },
  weight: { width: 190 },
  viewerHeader: { padding: space.lg },
  photos: { gap: space.sm, paddingBottom: space.xl },
  photo: { width: '100%', aspectRatio: 3 / 4 },
});
