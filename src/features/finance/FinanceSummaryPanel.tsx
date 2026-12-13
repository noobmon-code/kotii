import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useBills, useBudgets, useSpending, useSpendingReceipts } from '@/data/finance';
import { memberName } from '@/domain/account';
import { formatShortDate, todayISO } from '@/domain/dates';
import {
  describeMonthDelta,
  getFinanceCategory,
  LATER_ENTRIES_TITLE,
  monthLabel,
  monthlyTotals,
  monthShortLabel,
  monthSpending,
  previousMonth,
  shiftMonth,
  stillToPay,
  summarize,
  type Entry,
  type FinanceCategory,
} from '@/domain/finance';
import { formatBRL } from '@/domain/money';
import { financeAddress } from '@/domain/tabs';
import { BarRow } from '@/features/market/BarRow';
import { BudgetSection } from '@/features/finance/BudgetSection';
import { MarketMonthTotal } from '@/features/finance/MarketMonthTotal';
import { SplitSection } from '@/features/finance/SplitSection';
import { useHousehold } from '@/lib/auth';
import { Actions } from '@/ui/desktop';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorNotice,
  Icon,
  IconBadge,
  IconButton,
  ListCard,
  ListRow,
  Loading,
  Row,
  Section,
  Text,
} from '@/ui/primitives';
import { fonts, space, useColors } from '@/ui/theme';

const MONTHS_SHOWN = 6;
const COLUMN_HEIGHT = 72;
const ENTRIES_SHOWN = 30;

const SOURCE_LABEL: Record<Entry['source'], string> = {
  nota: 'Nota fiscal',
  conta: 'Conta paga',
  gasto: 'Gasto avulso',
};

const capitalizeFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function openEntry(entry: Entry) {
  if (entry.source === 'nota') router.push({ pathname: '/nota/[id]', params: { id: entry.refId } });
  else if (entry.source === 'conta') router.push({ pathname: '/conta/[id]', params: { id: entry.refId } });
  else router.push({ pathname: '/gasto/[id]', params: { id: entry.refId } });
}

/**
 * `billsBeside`: as contas estão na tela, ao lado (o computador): o cartão "Ainda vence este mês", que leva até
 * elas, não aparece (o das contas diz o mesmo).
 */
export function FinanceSummaryPanel({ billsBeside }: { billsBeside?: boolean } = {}) {
  const today = todayISO();
  const current = today.slice(0, 7);
  // As colunas mostram os 6 meses até `windowEnd`; o mês escolhido fica dentro delas.
  const [month, setMonth] = useState(current);
  const [windowEnd, setWindowEnd] = useState(current);
  const [category, setCategory] = useState<FinanceCategory | null>(null);
  // Um mês a mais que as colunas, para comparar o primeiro com o anterior.
  const spending = useSpending(shiftMonth(windowEnd, -MONTHS_SHOWN), windowEnd);
  // As notas dessa mesma busca, para o total do "Mercado do mês": não é outra leitura.
  const marketReceipts = useSpendingReceipts(shiftMonth(windowEnd, -MONTHS_SHOWN), windowEnd);
  const bills = useBills();
  const budgets = useBudgets();
  const members = useHousehold().data?.members ?? [];
  const payerName = (id: string | null | undefined) =>
    (members.length > 1 && memberName(members, id)) || undefined;

  function goTo(target: string) {
    if (target > current) return;
    setMonth(target);
    setCategory(null);
    if (target > windowEnd) setWindowEnd(target);
    else if (target <= shiftMonth(windowEnd, -MONTHS_SHOWN)) setWindowEnd(shiftMonth(target, MONTHS_SHOWN - 1));
  }

  const newExpense = (
    <Button
      title="Registrar gasto"
      icon="plus"
      onPress={() => router.push({ pathname: '/gasto/[id]', params: { id: 'novo' } })}
    />
  );

  if (spending.isPending) return <Loading />;
  if (spending.isError) return <ErrorNotice error={spending.error} onRetry={() => spending.refetch()} />;

  const entries = spending.data;
  // No mês corrente só conta até hoje (domain/finance, countedRange): o que tem data depois de hoje fica de fora do
  // total, das colunas, das categorias, do orçamento, da divisão e dos lançamentos, e aparece à parte (`later`).
  const view = monthSpending(entries, month, today);
  const { summary, counted } = view;
  const months = Array.from({ length: MONTHS_SHOWN }, (_, i) => shiftMonth(windowEnd, i - MONTHS_SHOWN + 1));
  const totals = monthlyTotals(entries, months, today);
  const delta = describeMonthDelta(summary.total, previousMonth(entries, month, today));
  const visible = category ? counted.filter((e) => e.category === category) : counted;
  const places = summarize(visible, view.range).byPlace.slice(0, 5);
  const due = month === current && bills.data ? stillToPay(bills.data, today) : null;
  const monthName = monthLabel(month).split(' ')[0];
  const entryRow = (entry: Entry, showCategory: boolean) => (
    <ListRow
      key={entry.id}
      left={<IconBadge icon={getFinanceCategory(entry.category).icon} />}
      title={entry.description}
      subtitle={[
        formatShortDate(entry.date),
        SOURCE_LABEL[entry.source],
        showCategory ? getFinanceCategory(entry.category).label : null,
        payerName(entry.paidBy),
      ]
        .filter(Boolean)
        .join(' · ')}
      right={<Text variant="label">{formatBRL(entry.amount)}</Text>}
      onPress={() => openEntry(entry)}
    />
  );

  return (
    <View style={styles.gap}>
      <Actions>{newExpense}</Actions>

      <Row style={styles.monthNav}>
        <IconButton icon="chevron-left" label="Mês anterior" onPress={() => goTo(shiftMonth(month, -1))} />
        <Text variant="label" style={styles.monthTitle}>
          {capitalizeFirst(monthLabel(month))}
        </Text>
        {month < current ? (
          <IconButton icon="chevron-right" label="Próximo mês" onPress={() => goTo(shiftMonth(month, 1))} />
        ) : (
          <View style={styles.navPlaceholder} />
        )}
      </Row>

      <Card style={styles.hero}>
        <Text variant="muted">{view.title}</Text>
        <Text variant="title">{formatBRL(summary.total)}</Text>
        {delta ? <Text variant="small">{delta}</Text> : null}
        <MonthColumns totals={totals} selected={month} onSelect={goTo} />
      </Card>

      {!billsBeside && due && (due.amount > 0 || due.variable > 0) ? (
        <Card style={styles.dueCard}>
          <View style={styles.flex}>
            <Text variant="muted">Ainda vence este mês</Text>
            <Text variant="heading">{formatBRL(due.amount)}</Text>
            {due.variable ? (
              <Text variant="small">
                + {due.variable} {due.variable === 1 ? 'conta de valor variável' : 'contas de valor variável'}
              </Text>
            ) : null}
          </View>
          {/* As contas são a outra parte de Casa → Finanças: o painel está dentro da aba, e só troca o parâmetro. */}
          <Button title="Ver contas" variant="ghost" compact onPress={() => router.setParams(financeAddress('contas').params)} />
        </Card>
      ) : null}

      {counted.length === 0 ? (
        <EmptyState
          icon="wallet-outline"
          title={view.emptyTitle}
          message="Os gastos aparecem aqui quando você confirma uma nota fiscal, marca uma conta como paga ou registra um gasto avulso."
        />
      ) : (
        <>
          {budgets.data ? <BudgetSection budgets={budgets.data} byCategory={summary.byCategory} /> : null}

          <Section title="Por categoria">
            <Card style={styles.bars}>
              <CategoryBars items={summary.byCategory} total={summary.total} selected={category} onSelect={setCategory} />
            </Card>
          </Section>

          <MarketMonthTotal month={month} receipts={marketReceipts.data} entries={entries} />

          {places.length > 1 ? (
            <Section title="Onde mais gastou">
              <ListCard>
                {places.map((p) => (
                  <ListRow key={p.name} title={p.name} right={<Text variant="label">{formatBRL(p.amount)}</Text>} />
                ))}
              </ListCard>
            </Section>
          ) : null}

          <SplitSection entries={counted} month={month} monthName={monthName} />

          <Section
            title="Lançamentos"
            action={
              category ? (
                <Chip label={getFinanceCategory(category).label} icon="close" selected onPress={() => setCategory(null)} />
              ) : null
            }>
            <ListCard>{visible.slice(0, ENTRIES_SHOWN).map((entry) => entryRow(entry, !category))}</ListCard>
            {visible.length > ENTRIES_SHOWN ? (
              <Text variant="small">
                Mostrando os {ENTRIES_SHOWN} mais recentes de {visible.length}.
              </Text>
            ) : null}
          </Section>
        </>
      )}

      {/* Também com o mês vazio até hoje: o que tem data depois de hoje não some, entra na conta no dia. */}
      {view.later.length ? (
        <Section title={LATER_ENTRIES_TITLE}>
          <Text variant="small">{view.laterNote}</Text>
          <ListCard>{view.later.map((entry) => entryRow(entry, true))}</ListCard>
        </Section>
      ) : null}

      <ListCard>
        <ListRow
          left={<IconBadge icon="file-document-outline" tone="info" />}
          title="Despesas médicas para o IR"
          subtitle="Consultas, exames e plano de saúde do ano, por quem atendeu"
          right={<Icon name="chevron-right" color="textMuted" />}
          onPress={() => router.push('/imposto-de-renda')}
        />
      </ListCard>
    </View>
  );
}

/** Total de cada mês; o escolhido em destaque, os outros em cinza. Toque escolhe o mês. */
function MonthColumns({
  totals,
  selected,
  onSelect,
}: {
  totals: { month: string; total: number }[];
  selected: string;
  onSelect: (month: string) => void;
}) {
  const c = useColors();
  const max = Math.max(0, ...totals.map((t) => t.total));
  return (
    <View style={styles.columns}>
      {totals.map((t) => {
        const isSelected = t.month === selected;
        const height = max > 0 && t.total > 0 ? Math.max(2, (t.total / max) * COLUMN_HEIGHT) : 0;
        return (
          <Pressable
            key={t.month}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            accessibilityLabel={`${monthLabel(t.month)}: ${formatBRL(t.total)}`}
            onPress={() => onSelect(t.month)}
            style={styles.columnSlot}>
            <View style={[styles.columnArea, { borderBottomColor: c.border }]}>
              <View
                style={[
                  styles.column,
                  { height, backgroundColor: isSelected ? c.primary : c.textMuted, opacity: isSelected ? 1 : 0.35 },
                ]}
              />
            </View>
            <Text variant="small" color={isSelected ? 'text' : 'textMuted'} style={isSelected && styles.bold}>
              {monthShortLabel(t.month)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Barras horizontais de uma cor só; toque filtra os lançamentos pela categoria. */
function CategoryBars({
  items,
  total,
  selected,
  onSelect,
}: {
  items: { category: FinanceCategory; amount: number }[];
  total: number;
  selected: FinanceCategory | null;
  onSelect: (category: FinanceCategory | null) => void;
}) {
  const max = items[0]?.amount ?? 0;
  return items.map(({ category, amount }) => {
    const info = getFinanceCategory(category);
    const isSelected = selected === category;
    const share = total > 0 ? Math.round((amount / total) * 100) : 0;
    return (
      <BarRow
        key={category}
        left={<Icon name={info.icon} size={18} color="textMuted" />}
        label={info.label}
        amount={formatBRL(amount)}
        share={`${share}%`}
        value={amount}
        max={max}
        selected={isSelected}
        muted={selected !== null && !isSelected}
        accessibilityLabel={`${info.label}: ${formatBRL(amount)}, ${share}% do mês`}
        onPress={() => onSelect(isSelected ? null : category)}
      />
    );
  });
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: space.lg },
  bold: { fontFamily: fonts.heavy },
  monthNav: { justifyContent: 'space-between' },
  monthTitle: { flex: 1, textAlign: 'center' },
  navPlaceholder: { width: 30 },
  hero: { gap: space.xs },
  dueCard: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  columns: { flexDirection: 'row', marginTop: space.md },
  columnSlot: { flex: 1, alignItems: 'center', gap: space.xs },
  columnArea: {
    alignSelf: 'stretch',
    height: COLUMN_HEIGHT,
    justifyContent: 'flex-end',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  // Topo arredondado (ponta do dado), base reta no eixo.
  column: { width: 20, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  bars: { gap: space.md },
});
