import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { router } from 'expo-router';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import WorkoutPlanScreen from '@/app/treino/[id]';
import type { WorkoutPlan } from '@/lib/types';
import { Button } from '@/ui/primitives';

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
  it('na ficha ativa, no treino com exercícios: o de hoje é o botão principal e abre o treino em andamento', async () => {
    await open(plan('active'));
    const start = buttons('Iniciar treino');
    expect(start).toHaveLength(1);
    expect(start[0].props.accessibilityLabel).toBe('Iniciar Treino A');
    expect(start[0].props.variant).toBe('primary');
    // Com o botão de começar na tela, "Marcar feito hoje" fica secundário (o fim do treino já marca).
    expect(buttons('Marcar feito hoje').map((node) => node.props.variant)).toEqual(['secondary', 'primary']);
    await act(async () => start[0].props.onPress());
    expect(router.push).toHaveBeenCalledWith({ pathname: '/treinar/[id]', params: { id: 'plano-1', sessao: 'Treino A' } });
  });

  it('a ficha em rascunho não começa treino', async () => {
    await open(plan('draft'));
    expect(buttons('Iniciar treino')).toHaveLength(0);
  });
});
