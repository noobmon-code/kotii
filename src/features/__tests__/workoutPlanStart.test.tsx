import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { router } from 'expo-router';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import WorkoutPlanScreen from '@/app/treino/[id]';
import type { WorkoutPlan } from '@/lib/types';
import { Button, ListRow } from '@/ui/primitives';

// "mock" no nome: o jest.mock só enxerga variáveis assim.
const mockPlan: { value: WorkoutPlan | null } = { value: null };
const loaded = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: jest.fn() });
const mutation = () => ({ mutate: jest.fn(), isPending: false });

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: 'plano-1' }),
}));
jest.mock('@/data/health', () => ({
  useWorkoutPlan: () => loaded(mockPlan.value),
  usePeople: () => loaded([]),
  useWorkoutLogs: () => loaded([]),
  useUpdateWorkoutPlan: () => mutation(),
  useDeleteWorkoutPlan: () => mutation(),
  useToggleWorkoutLog: () => mutation(),
}));
jest.mock('@/lib/auth', () => ({ useHousehold: () => ({ data: { members: [] } }) }));
jest.mock('@/features/PhotoStrip', () => ({ PhotoStrip: () => null }));
jest.mock('@/lib/supabase', () => ({ errorMessage: (err: Error) => err.message }));
jest.mock('@/ui/dialogs', () => ({ confirmAction: jest.fn(), notify: jest.fn() }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('@/ui/Backdrop', () => ({ Backdrop: () => null }));

const plan = (status: WorkoutPlan['status']): WorkoutPlan =>
  ({
    id: 'plano-1',
    person_id: 'p1',
    title: 'Hipertrofia',
    professional: null,
    valid_until: null,
    notes: null,
    status,
    file_paths: [],
    created_at: '2026-12-01T10:00:00Z',
    sessions: [
      { name: 'Treino A', weekdays: [], exercises: [{ name: 'Supino', sets: '3', reps: '10', load: null, rest: '60s', notes: null }] },
      { name: 'Treino B', weekdays: [], exercises: [] },
      { name: 'Treino C', weekdays: [], exercises: [{ name: 'Remada', sets: '3', reps: '12', load: null, rest: '60s', notes: null }] },
    ],
  }) as unknown as WorkoutPlan;

let renderer: ReactTestRenderer | undefined;

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  jest.mocked(router.push).mockClear();
});

async function open(value: WorkoutPlan) {
  mockPlan.value = value;
  await act(async () => {
    renderer = create(<WorkoutPlanScreen />);
  });
}

const buttons = (title: string) => renderer!.root.findAllByType(Button).filter((node) => node.props.title === title);

describe('"Iniciar treino" na ficha', () => {
  it('o treino de hoje começa no alto da ficha, como botão principal, e abre o treino em andamento', async () => {
    await open(plan('active'));
    const today = buttons('Iniciar Treino A');
    expect(today).toHaveLength(1);
    expect(today[0].props.variant ?? 'primary').toBe('primary');
    // Ele vem antes de qualquer sessão: é o primeiro botão da tela.
    expect(renderer!.root.findAllByType(Button)[0].props.title).toBe('Iniciar Treino A');
    await act(async () => today[0].props.onPress());
    expect(router.push).toHaveBeenCalledWith({ pathname: '/treinar/[id]', params: { id: 'plano-1', sessao: 'Treino A' } });
  });

  it('os outros treinos começam no alto da sessão de cada um, antes dos exercícios; sem exercício, nada', async () => {
    await open(plan('active'));
    const start = buttons('Iniciar treino');
    // Só o Treino C: o A já está no alto da ficha, e o B não tem exercícios.
    expect(start.map((node) => node.props.accessibilityLabel)).toEqual(['Iniciar Treino C']);
    expect(start[0].props.variant).toBe('secondary');
    const order = renderer!.root
      .findAll((node) => node.type === Button || node.type === ListRow)
      .map((node) => (node.type === Button ? `botão:${node.props.title}` : `linha:${node.props.title}`));
    expect(order.indexOf('botão:Iniciar treino')).toBeLessThan(order.indexOf('linha:Remada'));
    // Com o "Iniciar" na tela, "Marcar feito hoje" fica secundário (o fim do treino já marca); no B, principal.
    expect(buttons('Marcar feito hoje').map((node) => node.props.variant)).toEqual(['secondary', 'primary', 'secondary']);
    await act(async () => start[0].props.onPress());
    expect(router.push).toHaveBeenCalledWith({ pathname: '/treinar/[id]', params: { id: 'plano-1', sessao: 'Treino C' } });
  });

  it('a ficha em rascunho não começa treino', async () => {
    await open(plan('draft'));
    expect(buttons('Iniciar treino')).toHaveLength(0);
    expect(buttons('Iniciar Treino A')).toHaveLength(0);
  });
});
