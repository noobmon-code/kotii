import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { usePantry } from '@/data/home';
import { useProducts } from '@/data/market';
import { todayISO } from '@/domain/dates';
import { FREEZER_SECTION, thawedSuffix } from '@/domain/freezer';
import { formatQuantity } from '@/domain/money';
import { expiryBadge, expiryStatus, groupPantry, type ExpiryStatus, type PantryGroup } from '@/domain/pantry';
import { usePantryActions } from '@/features/PantryActions';
import type { PantryItem } from '@/lib/types';
import {
  Badge,
  Button,
  CategoryIcon,
  EmptyState,
  ErrorNotice,
  ListCard,
  ListRow,
  Loading,
  Section,
  type Tone,
} from '@/ui/primitives';
import { space } from '@/ui/theme';

// Na ordem da tela. O que está no congelador fica numa seção só, qualquer que seja a validade (também a que já
// tinha passado quando foi congelado): é o lugar dele, e o selo diz a validade.
type SectionKind = ExpiryStatus['kind'] | 'congelado';
const SECTIONS: { kind: SectionKind; title: string }[] = [
  { kind: 'vencido', title: 'Vencidos' },
  { kind: 'vence_logo', title: 'Vencem em breve' },
  { kind: 'ok', title: 'Em dia' },
  { kind: 'congelado', title: FREEZER_SECTION },
  { kind: 'sem_validade', title: 'Sem validade' },
];

/** A cor do selo da validade certa; a estimada é neutra (expiryBadge). */
const STATUS_TONE: Record<ExpiryStatus['kind'], Tone> = { vencido: 'danger', vence_logo: 'warning', ok: 'primary', sem_validade: 'neutral' };

type Group = PantryGroup<PantryItem>;

/** "2 un", "0,75 kg e 2 un". */
const describeTotals = (group: Group) => group.totals.map((t) => formatQuantity(t.quantity, t.unit)).join(' e ');

/** O subtítulo da linha: quanto há, quantas compras e, na compra que decide a validade, quando saiu do congelador. */
function rowSubtitle(group: Group, today: string): string {
  const base = group.lots.length > 1 ? `${describeTotals(group)} · ${group.lots.length} compras` : describeTotals(group);
  return group.thawedOn ? `${base}${thawedSuffix(group.thawedOn, today)}` : base;
}

/**
 * A ação principal de Compras → Despensa, no alto da parte (antes de "Gás, água e ração"): um botão primário, como
 * o de cada parte. Fica na tela também com a despensa carregando ou com erro.
 */
export function PantryAddButton() {
  return (
    <Button title="Adicionar à despensa" icon="plus" onPress={() => router.push({ pathname: '/despensa/[id]', params: { id: 'novo' } })} />
  );
}

export function PantryPanel() {
  const today = todayISO();
  const pantry = usePantry();
  const products = useProducts();
  const actions = usePantryActions();

  if (pantry.isPending) return <Loading />;
  if (pantry.isError) return <ErrorNotice error={pantry.error} onRetry={() => pantry.refetch()} />;

  const productNames = new Map((products.data ?? []).map((p) => [p.id, p.name]));
  const withStatus = groupPantry(pantry.data, productNames).map((group) => {
    const status = expiryStatus(group.expiresOn, today);
    return { group, status, section: (group.frozen ? 'congelado' : status.kind) as SectionKind };
  });

  return (
    <View style={styles.gap}>
      {pantry.data.length === 0 ? (
        <EmptyState
          icon="fridge-outline"
          title="Despensa vazia"
          message="Ao confirmar uma nota fiscal, os alimentos entram aqui com validade estimada automaticamente."
        />
      ) : (
        SECTIONS.map((section) => {
          const rows = withStatus.filter((r) => r.section === section.kind);
          if (!rows.length) return null;
          return (
            <Section key={section.kind} title={`${section.title} (${rows.length})`}>
              <ListCard>
                {rows.map(({ group, status }) => {
                  const subtitle = rowSubtitle(group, today);
                  // A validade estimada (pela categoria, pelo congelador, depois de descongelar) é neutra, com "~";
                  // a vermelha e a laranja ficam para a que alguém digitou ou o produto aprendeu.
                  const badge = expiryBadge(status, group.expiryEstimated);
                  return (
                    <ListRow
                      key={group.key}
                      left={<CategoryIcon category={group.category} name={group.name} />}
                      title={group.name}
                      subtitle={subtitle}
                      right={badge ? <Badge label={badge.label} tone={badge.estimated ? 'neutral' : STATUS_TONE[status.kind]} /> : null}
                      accessibilityLabel={badge ? `${group.name}, ${subtitle}, ${badge.accessibilityLabel}` : undefined}
                      onPress={() => actions.open(group)}
                    />
                  );
                })}
              </ListCard>
            </Section>
          );
        })
      )}
      {actions.element}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: space.lg },
});
