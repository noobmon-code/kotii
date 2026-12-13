// Nuke: monta o retrato da casa com o que o app já carrega e conversa com a
// função `nuke`. As ações sugeridas usam as mesmas mutações das telas.

import { useMutation, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';

import { sendAppFeedback } from '@/data/appFeedback';
import { useFamilyCalendar } from '@/data/family';
import { useBills, useBudgets, useRecentBillPayments, useSaveExpense, useSpending } from '@/data/finance';
import { toSchedules, useChoreRotations, useChores, useDoses, useMedications, usePantry, useSaveChore } from '@/data/home';
import { useDocuments, useEquipmentList } from '@/data/house';
import { useAppointments, usePeople } from '@/data/health';
import { useAddToMarketList } from '@/data/market';
import { useMenu } from '@/data/menu';
import { useSupplies } from '@/data/supplies';
import { functionErrorMessage } from '@/data/images';
import { FEEDBACK_SENT } from '@/domain/appFeedback';
import { billsAboveUsual, describeAboveForNuke } from '@/domain/billUsual';
import { budgetProgress } from '@/domain/budget';
import { rotationLabel, rotationOf, rotationPeople } from '@/domain/choreRotation';
import { addDays } from '@/domain/dates';
import { describeDocumentStatus, documentsNeedingAttention } from '@/domain/documents';
import { describeWarranty, warrantyStatus } from '@/domain/equipment';
import { calendarLines } from '@/domain/familyEvents';
import { monthLabel, monthRange, monthSpending, previousMonth, shiftMonth, summarize } from '@/domain/finance';
import { financeAddress } from '@/domain/tabs';
import { upcomingAppointments } from '@/domain/health';
import { doseKey, dosesForDay } from '@/domain/medications';
import { refillSummary } from '@/domain/medicationStock';
import { menuLines } from '@/domain/menu';
import {
  actionAvailable,
  buildNukeContext,
  NUKE_ACTION_UNAVAILABLE,
  NUKE_FEATURES,
  NUKE_LIST_LIMIT,
  parseActions,
  type NukeAction,
  type NukeScreen,
  type NukeSnapshot,
} from '@/domain/nuke';
import { expiryStatus, groupPantry } from '@/domain/pantry';
import { supplyLines } from '@/domain/supplies';
import { useHousehold } from '@/lib/auth';
import { FEATURES } from '@/lib/features';
import { settledData } from '@/lib/settledData';
import { supabase, unwrap } from '@/lib/supabase';

type PendingItem = { name: string; quantity: number; unit: string; list: { name: string; archived_at: string | null } | null };

/** Itens ainda não comprados, por lista ativa. */
function usePendingListItems() {
  return useQuery({
    queryKey: ['lists', 'pending-items'],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('shopping_list_items')
          .select('name, quantity, unit, list:shopping_lists(name, archived_at)')
          .is('checked_at', null)
          .order('created_at')
          .limit(120),
      ) as unknown as PendingItem[],
  });
}

export type NukeContextState =
  | { status: 'loading' }
  | { status: 'error'; retry: () => void }
  | { status: 'ready'; context: string };

/**
 * Retrato da casa para o Nuke. Só fica pronto com todos os dados carregados:
 * com uma consulta faltando, ele diria "nada" onde não sabe.
 */
export function useNukeContext(today: string): NukeContextState {
  const household = useHousehold();
  const medications = useMedications();
  const doses = useDoses(today);
  const chores = useChores();
  // Fora de `queries`: sem as ordens do rodízio, a tarefa vai com o responsável de sempre.
  const rotations = useChoreRotations();
  const pantry = usePantry();
  const pending = usePendingListItems();
  // Contas, gastos e orçamento são de Finanças: com a chave desligada (lib/features), não buscam, não entram no
  // retrato e ficam fora de `queries` (desligadas, nunca chegam, e o retrato ficaria esperando por elas).
  const finance = FEATURES.finance;
  const bills = useBills(finance);
  const recentPayments = useRecentBillPayments(today, finance);
  const month = today.slice(0, 7);
  const spending = useSpending(shiftMonth(month, -1), month, finance);
  const budgets = useBudgets(finance);
  const appointments = useAppointments();
  const people = usePeople();
  const documents = useDocuments();
  const equipment = useEquipmentList();
  const menu = useMenu(today, addDays(today, 6));
  // Fora de `queries`: sem os compromissos (não carregaram, ou as tabelas ainda
  // não existem), o retrato sai com os aniversários, que vêm das fichas.
  const family = useFamilyCalendar();
  // Fora de `queries`: o retrato não espera pelas reposições nem falha com
  // elas. Se ainda não chegaram (ou o banco não tem as tabelas), a linha fica de fora.
  const supplies = useSupplies();

  const queries = [
    household,
    medications,
    doses,
    chores,
    pantry,
    pending,
    ...(finance ? [bills, recentPayments, spending, budgets] : []),
    appointments,
    people,
    documents,
    equipment,
    menu,
  ];
  const missing = queries.filter((q) => q.data === undefined);
  if (missing.some((q) => q.isError)) {
    return { status: 'error', retry: () => missing.forEach((q) => q.refetch()) };
  }
  // Os compromissos são um extra: o Nuke não espera por eles (sem eles, o retrato sai só com os aniversários).
  if (missing.length || !household.data) return { status: 'loading' };
  const { household: house, members, me } = household.data;
  const memberName = (id: string | null) => members.find((m) => m.user_id === id)?.display_name ?? null;
  const who = rotationPeople(members, people.data ?? []);

  const taken = new Set((doses.data ?? []).map((d) => doseKey(d.medication_id, d.scheduled_on, d.scheduled_time)));
  const weekAhead = addDays(today, 7);
  const monthAhead = addDays(today, 30);
  const inTwoWeeks = addDays(today, 14);

  const shopping = new Map<string, { name: string; quantity: number; unit: string }[]>();
  for (const item of pending.data ?? []) {
    if (!item.list || item.list.archived_at) continue;
    shopping.set(item.list.name, [...(shopping.get(item.list.name) ?? []), item]);
  }

  const entries = finance ? spending.data : undefined;
  const previous = entries ? previousMonth(entries, month, today) : null;
  const pantryGroups = groupPantry(pantry.data ?? []);
  // Contas com o valor já conhecido acima do normal: o Nuke sabe dizer por que a luz veio alta.
  // Só com os pagamentos em dia: depois de pagar ou desfazer, os de antes diriam o que já não vale.
  const billsAbove = finance ? billsAboveUsual(bills.data ?? [], settledData(recentPayments) ?? [], today) : new Map();

  // Com as doses de hoje já marcadas: o estoque que o Nuke lê é o mesmo das telas.
  const schedules = toSchedules(medications.data ?? [], today, doses.data);

  const snapshot: NukeSnapshot = {
    today,
    household: house.name,
    me: me.display_name,
    members: members.map((m) => m.display_name),
    doses: dosesForDay(schedules, today, taken).map((d) => ({
      time: d.time,
      name: d.name,
      person: d.personName,
      taken: taken.has(doseKey(d.medicationId, d.date, d.time)),
    })),
    refills: refillSummary(schedules, today),
    chores: (chores.data ?? [])
      .filter((c) => c.due_on <= weekAhead)
      // No rodízio, de quem é a vez (também a de quem não tem o app) e quem vem depois.
      .map((c) => ({
        title: c.title,
        due_on: c.due_on,
        assignee: rotationLabel(c, rotationOf(rotations.data, c.id), who) ?? memberName(c.assigned_to),
      })),
    // Um produto por linha, pela validade mais próxima entre as compras (o que está no congelador é outra linha), e
    // se ela é estimada: o Nuke diz "por volta de".
    expiring: pantryGroups
      .filter((g) => g.expiresOn && ['vencido', 'vence_logo'].includes(expiryStatus(g.expiresOn, today).kind))
      .map((g) => ({ name: g.name, expires_on: g.expiresOn!, estimated: g.expiryEstimated, frozen: g.frozen })),
    pantry: pantryGroups.map((group) => (group.frozen ? `${group.name} (no congelador)` : group.name)),
    supplies: supplies.data ? supplyLines(supplies.data.supplies, today) : undefined,
    shopping: [...shopping].map(([list, items]) => ({ list, items })),
    menu: menuLines(menu.data ?? []),
    bills: finance
      ? (bills.data ?? [])
          .filter((b) => b.active && b.next_due_on <= monthAhead)
          .map((b) => {
            const above = billsAbove.get(b.id);
            return {
              name: b.name,
              amount: b.amount,
              next_due_on: b.next_due_on,
              autopay: b.autopay,
              aboveUsual: above ? describeAboveForNuke(above) : undefined,
            };
          })
      : undefined,
    spending:
      entries && previous
        ? (() => {
            // A conta do resumo de Finanças: no mês corrente, só até hoje (a linha diz "até hoje").
            const summary = monthSpending(entries, month, today).summary;
            return {
              month: monthLabel(month).split(' ')[0],
              total: summary.total,
              byCategory: summary.byCategory,
              previousMonth: monthLabel(previous.month).split(' ')[0],
              previousTotal: summarize(entries, monthRange(previous.month)).total,
              budgets: budgetProgress(budgets.data ?? [], summary.byCategory).map((b) => ({
                category: b.category,
                limit: b.limit,
                spent: b.spent,
              })),
            };
          })()
        : null,
    appointments: upcomingAppointments(appointments.data ?? [], today)
      .filter((a) => a.starts_at.slice(0, 10) <= inTwoWeeks)
      .map((a) => ({
        starts_at: a.starts_at,
        title: a.title,
        person: people.data?.find((p) => p.id === a.person_id)?.name ?? '',
      })),
    // Com mais linhas que o retrato escreve, a rotina é que fica para o "e mais N".
    events: calendarLines(family.calendar, today, 7, NUKE_LIST_LIMIT),
    documents: documentsNeedingAttention(documents.data ?? [], today).map(({ document, status }) => ({
      title: document.title,
      status: describeDocumentStatus(status, document.expires_on),
    })),
    warranties: (equipment.data ?? [])
      .map((item) => ({ item, status: warrantyStatus(item.warranty_until, today) }))
      .filter(({ status }) => status.kind === 'acabando')
      .map(({ item, status }) => ({ name: item.name, status: describeWarranty(status) })),
  };
  return { status: 'ready', context: buildNukeContext(snapshot) };
}

export interface NukeAnswer {
  reply: string;
  actions: NukeAction[];
}

export function useAskNuke() {
  return useMutation({
    mutationFn: async (input: { messages: { role: 'user' | 'assistant'; text: string }[]; context: string; today: string }) => {
      const { data, error } = await supabase.functions.invoke<{ reply: string; actions: unknown }>('nuke', {
        body: { ...input, features: NUKE_FEATURES },
      });
      if (error || !data) throw new Error(await functionErrorMessage(error, 'Não consegui responder agora. Tente de novo.'));
      return { reply: String(data.reply ?? ''), actions: parseActions(data.actions, { finance: FEATURES.finance }) } satisfies NukeAnswer;
    },
  });
}

// As telas têm os nomes que a função `nuke` conhece (não muda com o app): "compras", "despensa" e "notas" são as
// partes da aba Compras; "tarefas" é Casa → Dia a dia, "financas" e "contas" são Casa → Finanças (o resumo e as
// contas); e "familia" é a aba Configurações, que juntou a Família e a tela de Configurações. A parte vai sempre no
// endereço, para abrir nela mesmo com a aba já montada em outra.
const SCREEN_ROUTES: Record<NukeScreen, () => void> = {
  hoje: () => router.navigate('/'),
  compras: () => router.navigate({ pathname: '/compras', params: { aba: 'listas' } }),
  cardapio: () => router.navigate('/cardapio'),
  despensa: () => router.navigate({ pathname: '/compras', params: { aba: 'despensa' } }),
  tarefas: () => router.navigate({ pathname: '/casa', params: { aba: 'dia', dia: 'tarefas' } }),
  aparelhos: () => router.navigate({ pathname: '/casa', params: { aba: 'aparelhos' } }),
  financas: () => router.navigate(financeAddress('resumo')),
  contas: () => router.navigate(financeAddress('contas')),
  notas: () => router.navigate({ pathname: '/compras', params: { aba: 'notas' } }),
  precos: () => router.navigate('/precos'),
  saude: () => router.navigate('/saude'),
  familia: () => router.navigate('/configuracoes'),
};

/** Executa a ação que a pessoa confirmou, com as mesmas regras das telas. */
export function useRunNukeAction() {
  const addToList = useAddToMarketList();
  const saveChore = useSaveChore();
  const saveExpense = useSaveExpense();
  return async (action: NukeAction): Promise<string> => {
    // Segunda guarda, depois da tela: uma ação guardada na conversa de antes da chave de Finanças (lib/features)
    // não grava nos gastos nem tenta abrir uma tela que não existe.
    if (!actionAvailable(action, { finance: FEATURES.finance })) throw new Error(NUKE_ACTION_UNAVAILABLE);
    switch (action.type) {
      case 'add_to_list': {
        let added = 0;
        let listName = 'Mercado';
        for (const item of action.items) {
          const result = await addToList.mutateAsync({
            name: item.name,
            category: item.category,
            productId: null,
            quantity: item.quantity,
            unit: item.unit,
          });
          listName = result.name;
          if (result.added) added += 1;
        }
        const skipped = action.items.length - added;
        if (!added) return `Já estava tudo na lista "${listName}".`;
        return `${added} ${added === 1 ? 'item adicionado' : 'itens adicionados'} em "${listName}"${skipped ? ` (${skipped} já estava${skipped === 1 ? '' : 'm'} lá)` : ''}.`;
      }
      case 'create_chore':
        await saveChore.mutateAsync({
          values: {
            title: action.title,
            notes: null,
            recurrence: action.recurrence,
            interval_count: 1,
            due_on: action.due_on,
            assigned_to: null,
          },
        });
        return 'Tarefa criada.';
      case 'add_expense':
        await saveExpense.mutateAsync({
          values: {
            description: action.description,
            amount: action.amount,
            spent_on: action.spent_on,
            category: action.category,
            notes: null,
          },
        });
        return 'Gasto registrado.';
      case 'open_screen':
        router.back();
        SCREEN_ROUTES[action.screen]();
        return '';
      case 'send_feedback':
        // O texto que o cartão mostrou, exatamente: o recado só sai com este toque.
        await sendAppFeedback({ kind: action.kind, message: action.text });
        return FEEDBACK_SENT;
    }
  };
}
