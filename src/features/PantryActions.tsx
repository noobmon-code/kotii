import { router } from 'expo-router';
import { useState, type ReactElement } from 'react';

import { useFreezePantryItems, useFreezer, useThawPantryItems } from '@/data/freezer';
import { useConsumePantryItems, useTakeOneFromPantry } from '@/data/home';
import { useAddToPantryList, useShoppingLists } from '@/data/market';
import { deviceDayError, formatShortDate, todayISO } from '@/domain/dates';
import {
  FREEZER_DAY_PURPOSE,
  freezeChoices,
  freezeKindOf,
  freezeNotice,
  frozenSheetText,
  hasFreezerFields,
  THAW_ACTION,
  thawedFormLine,
  thawNotice,
  type FreezeKind,
} from '@/domain/freezer';
import { genericItem } from '@/domain/genericItem';
import { formatQuantity } from '@/domain/money';
import { describeLots, PANTRY_CONSUMED_ACTION, takeOne, type PantryGroup } from '@/domain/pantry';
import { listsFor, pantryChoiceLabels, pantryListTarget } from '@/domain/pantryList';
import { errorMessage } from '@/lib/supabase';
import type { PantryItem } from '@/lib/types';
import { ActionSheet, type SheetAction } from '@/ui/ActionSheet';
import { notify } from '@/ui/dialogs';

export type PantryActionGroup = PantryGroup<PantryItem>;

/** O texto do menu do grupo: as compras, a descongelada e, no congelador, o que descongelar hoje faria. */
function sheetMessage(group: PantryActionGroup, today: string): string | undefined {
  const parts: string[] = [];
  if (group.lots.length > 1) parts.push(describeLots(group, today));
  else if (group.lots[0]?.thawed_on) parts.push(thawedFormLine(group.lots[0].thawed_on, today));
  if (group.frozen) parts.push(frozenSheetText(group.lots, today));
  return parts.join(' ') || undefined;
}

/**
 * O menu de um item da despensa ("Acabou", "Está acabando", "Usei 1", o congelador, "Consumido / descartado", "Ver
 * preços", "Editar"), o mesmo em Compras → Despensa (o grupo inteiro) e no Hoje (a compra da linha, que é o que vence:
 * um grupo de uma compra só). `open` abre o menu do grupo; `element` são os dois menus (o do item e o "escolher a
 * lista"), que a tela desenha uma vez.
 */
export function usePantryActions(): { open: (group: PantryActionGroup) => void; element: ReactElement } {
  const today = todayISO();
  const consume = useConsumePantryItems();
  const takeOneFrom = useTakeOneFromPantry();
  const lists = useShoppingLists();
  const addToList = useAddToPantryList();
  const freezer = useFreezer();
  const freeze = useFreezePantryItems();
  const thaw = useThawPantryItems();
  const [selected, setSelected] = useState<PantryActionGroup | null>(null);
  // "Escolher a lista": o segundo menu, com as listas abertas em que o item cabe. `consume`: "Acabou" (dá baixa)
  // ou "Está acabando" (o item continua na despensa).
  const [picking, setPicking] = useState<{ group: PantryActionGroup; consume: boolean } | null>(null);
  const onError = (err: unknown) => notify('Erro', errorMessage(err));
  const choicesFor = (group: PantryActionGroup) => listsFor(group.category, lists.data ?? []);

  // Primeiro a lista, depois a baixa: se a baixa falhar, o item continua na
  // despensa e repetir não duplica (a lista ignora item já pendente).
  // Sem `listId`, a lista é a que o menu mostrou (`shownListId`: a padrão da casa ou a última), se ainda está aberta;
  // senão, a primeira em que o item cabe (a padrão, senão a mais nova), conferida no servidor na hora.
  // O item vai sem a marca ("Leite desnatado", e não o "Leite IL Desnatado" do produto), com o produto como dica de
  // preço, como na lista e na tela do produto: a marca se escolhe na hora, ou em "Marca preferida" (domain/genericItem).
  // "Está acabando" (`consume` falso) põe na lista do mesmo jeito, sem a baixa: o que sobrou continua na despensa.
  async function putOnList(group: PantryActionGroup, consumeLots: boolean, listId?: string, shownListId?: string) {
    const newest = group.lots[group.lots.length - 1];
    const itemName = genericItem(group.name, group.category).name;
    try {
      const list = await addToList.mutateAsync({
        name: itemName,
        category: group.category,
        productId: group.productId,
        quantity: newest.quantity,
        unit: newest.unit,
        listId,
        shownListId,
      });
      if (consumeLots) await consume.mutateAsync(group.lots.map((lot) => lot.id));
      const stays = consumeLots ? '' : ' Continua na despensa até acabar.';
      notify(
        list.added ? 'Adicionado à lista' : 'Já estava na lista',
        list.added ? `${itemName} foi para "${list.name}".${stays}` : `${itemName} já estava pendente em "${list.name}".${stays}`,
      );
    } catch (err) {
      onError(err);
    }
  }

  /** "Congelar": as compras do grupo, no dia escolhido (o banco não congela antes da compra). */
  async function freezeGroup(group: PantryActionGroup, kind: FreezeKind, frozenOn: string) {
    const clock = deviceDayError(today, FREEZER_DAY_PURPOSE);
    if (clock) return notify(clock.title, clock.message);
    const ids = group.lots.map((lot) => lot.id);
    try {
      const notice = freezeNotice(group.name, ids.length, await freeze.mutateAsync({ ids, kind, frozenOn }), today);
      notify(notice.title, notice.message);
    } catch (err) {
      onError(err);
    }
  }

  /** "Descongelei": o grupo inteiro sai do congelador hoje. */
  async function thawGroup(group: PantryActionGroup) {
    const clock = deviceDayError(today, FREEZER_DAY_PURPOSE);
    if (clock) return notify(clock.title, clock.message);
    const ids = group.lots.map((lot) => lot.id);
    try {
      const notice = thawNotice(group.name, ids.length, await thaw.mutateAsync({ ids, thawedOn: today }), today);
      notify(notice.title, notice.message);
    } catch (err) {
      onError(err);
    }
  }

  /**
   * As ações do congelador no menu. No congelador: "Descongelei", sempre (a linha só está aqui depois da migração).
   * Fora dele: congelar, só com o congelador no banco, um tipo que vai ao congelador e compras que trazem as colunas
   * dele (a cópia guardada de antes desta versão, não: congelaria o que talvez já esteja no congelador).
   */
  function freezerActions(group: PantryActionGroup): SheetAction[] {
    if (group.frozen) return [{ label: THAW_ACTION, icon: 'snowflake-off', onPress: () => void thawGroup(group) }];
    if (freezer.available !== true || !group.lots.every(hasFreezerFields)) return [];
    const newest = group.lots[group.lots.length - 1];
    const kind = freezeKindOf([group.name, newest.name], group.category, newest.unit);
    if (!kind) return [];
    return freezeChoices(group.lots, today).map((choice) => ({
      label: choice.label,
      icon: 'snowflake' as const,
      onPress: () => void freezeGroup(group, kind, choice.frozenOn),
    }));
  }

  function groupActions(group: PantryActionGroup): SheetAction[] {
    const ids = group.lots.map((lot) => lot.id);
    const take = takeOne(group.lots);
    const oldest = group.lots[0];
    const several = group.lots.length > 1;
    const choices = choicesFor(group);
    // Sem escolha: a padrão da casa, quando o item cabe nela; senão, a última lista criada (domain/pantryList).
    const firstList = choices[0];
    const target = pantryListTarget(firstList, group.category);
    const actions: SheetAction[] = [];
    // "Acabou" dá baixa; "Está acabando" só põe na lista, e o item continua na despensa até acabar.
    for (const [when, consumeLots, icon] of [
      ['Acabou', true, 'cart-plus'],
      ['Está acabando', false, 'cart-arrow-down'],
    ] as const) {
      actions.push({ label: `${when} — ${target}`, icon, onPress: () => putOnList(group, consumeLots, undefined, firstList?.id) });
      if (choices.length > 1) {
        actions.push({
          label: `${when} — escolher a lista`,
          icon: 'format-list-bulleted',
          onPress: () => setPicking({ group, consume: consumeLots }),
        });
      }
    }
    if (take) {
      const units = group.totals.find((t) => t.unit === 'un')?.quantity ?? 0;
      const left = Math.round((units - 1) * 1000) / 1000;
      actions.push({
        label:
          oldest.unit === 'un'
            ? `Usei 1 (${left === 1 ? 'fica' : 'ficam'} ${formatQuantity(left, 'un')})`
            : `Acabou a compra de ${formatShortDate(oldest.purchased_on)}`,
        icon: 'minus-circle-outline',
        onPress: () => takeOneFrom.mutate(take, { onError }),
      });
    }
    actions.push(...freezerActions(group));
    actions.push({
      label: several ? `${PANTRY_CONSUMED_ACTION} (tudo)` : PANTRY_CONSUMED_ACTION,
      icon: 'check',
      onPress: () => consume.mutate(ids, { onError }),
    });
    // Item ligado a um produto: a tela dele tem o histórico de preço.
    const { productId } = group;
    if (productId) {
      actions.push({
        label: 'Ver preços',
        icon: 'chart-line',
        onPress: () => router.push({ pathname: '/produto/[id]', params: { id: productId } }),
      });
    }
    // Uma por compra, da mais nova para a mais antiga; duas no mesmo dia e com a
    // mesma quantidade ganham um número para não confundir.
    const lots = several ? [...group.lots].reverse() : group.lots;
    const labels = lots.map((lot) =>
      several
        ? `Editar a compra de ${formatShortDate(lot.purchased_on)} (${formatQuantity(lot.quantity, lot.unit)})`
        : 'Editar validade e quantidade',
    );
    lots.forEach((lot, index) => {
      const same = labels.filter((label) => label === labels[index]).length;
      const nth = labels.slice(0, index + 1).filter((label) => label === labels[index]).length;
      actions.push({
        label: same > 1 ? `${labels[index]} · ${nth}ª` : labels[index],
        icon: 'pencil-outline',
        onPress: () => router.push({ pathname: '/despensa/[id]', params: { id: lot.id } }),
      });
    });
    return actions;
  }

  function open(group: PantryActionGroup) {
    // O menu diz para qual lista o item vai: confere as listas de novo enquanto ele abre.
    lists.refetch?.();
    setSelected(group);
  }

  // "Escolher a lista": as listas em que o item cabe, a padrão da casa primeiro, com o que cada uma é.
  const pickChoices = picking ? choicesFor(picking.group) : [];
  const pickLabels = pantryChoiceLabels(pickChoices);

  const element = (
    <>
      <ActionSheet
        visible={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.name}
        message={selected ? sheetMessage(selected, today) : undefined}
        actions={selected ? groupActions(selected) : []}
      />
      <ActionSheet
        visible={Boolean(picking)}
        onClose={() => setPicking(null)}
        title={picking ? `${picking.group.name}: para qual lista?` : undefined}
        message={picking && !picking.consume ? 'O item continua na despensa até acabar.' : undefined}
        actions={
          picking
            ? pickChoices.map((list, index) => ({
                label: pickLabels[index],
                icon: 'cart-plus',
                onPress: () => putOnList(picking.group, picking.consume, list.id),
              }))
            : []
        }
      />
    </>
  );

  return { open, element };
}
