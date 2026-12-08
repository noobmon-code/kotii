import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AccessibilityInfo, Vibration } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import type { Exercise, WorkoutSession } from '@/domain/health';
import { WorkoutRun } from '@/features/health/WorkoutRun';
import { goBackOr } from '@/lib/navigation';
import { confirmAction } from '@/ui/dialogs';
import { Button, Text } from '@/ui/primitives';

// "mock" no nome: o jest.mock só enxerga variáveis assim.
const mockToggle = { calls: [] as unknown[], fail: false };
const mockPrevent: { on: boolean; attempt: ((options: { data: { action: unknown } }) => void) | null } = { on: false, attempt: null };
const mockDispatch = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  Stack: { Screen: () => null },
  useNavigation: () => ({ dispatch: mockDispatch }),
}));
jest.mock('expo-router/react-navigation', () => ({
  usePreventRemove: (on: boolean, attempt: (options: { data: { action: unknown } }) => void) => {
    mockPrevent.on = on;
    mockPrevent.attempt = attempt;
  },
}));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(async () => undefined),
  deactivateKeepAwake: jest.fn(async () => undefined),
}));
jest.mock('@/data/health', () => ({
  useToggleWorkoutLog: () => ({
    isPending: false,
    mutate: (values: unknown, options: { onSuccess?: () => void; onError?: (err: unknown) => void }) => {
      mockToggle.calls.push(values);
      if (mockToggle.fail) options.onError?.(new Error('sem rede'));
      else options.onSuccess?.();
    },
  }),
}));
jest.mock('@/lib/navigation', () => ({ goBackOr: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ errorMessage: (err: Error) => err.message }));
jest.mock('@/ui/dialogs', () => ({ confirmAction: jest.fn(), notify: jest.fn() }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('@/ui/Backdrop', () => ({ Backdrop: () => null }));

const exercise = (name: string, patch: Partial<Exercise> = {}): Exercise => ({
  name,
  sets: null,
  reps: null,
  load: null,
  rest: null,
  notes: null,
  ...patch,
});

const session: WorkoutSession = {
  name: 'Treino A',
  weekdays: [],
  exercises: [
    exercise('Supino reto', { sets: '2', reps: '10-12', load: '20 kg', rest: '60s' }),
    exercise('Prancha', { sets: '1', reps: '30s' }),
  ],
};

let renderer: ReactTestRenderer | undefined;

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-12-08T10:00:00-03:00') });
  jest.spyOn(Vibration, 'vibrate').mockImplementation(() => undefined).mockClear();
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined).mockClear();
  mockToggle.calls = [];
  mockToggle.fail = false;
  jest.mocked(goBackOr).mockClear();
  jest.mocked(confirmAction).mockClear();
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  jest.useRealTimers();
});

async function open(value: WorkoutSession = session) {
  await act(async () => {
    renderer = create(<WorkoutRun planId="plano-1" session={value} />);
  });
}

const texts = () =>
  renderer!.root
    .findAllByType(Text)
    .map((node) => [node.props.children].flat().join(''))
    .filter(Boolean);
const page = () => texts().join(' | ');
const button = (title: string): ReactTestInstance | undefined =>
  renderer!.root.findAllByType(Button).find((node) => node.props.title === title);
const press = async (title: string) => {
  const found = button(title);
  if (!found) throw new Error(`Sem o botão "${title}". Na tela: ${page()}`);
  await act(async () => found.props.onPress());
};
const wait = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};
const announced = () => jest.mocked(AccessibilityInfo.announceForAccessibility).mock.calls.map(([text]) => text);

describe('Iniciar treino: série, descanso contado e o tempo da prancha', () => {
  it('a série por repetição espera o "Série feita"; o descanso corre sozinho e passa para a próxima série', async () => {
    await open();
    expect(page()).toContain('Exercício 1 de 2');
    expect(page()).toContain('Supino reto');
    expect(page()).toContain('Série 1 de 2');
    expect(page()).toContain('10-12 repetições · 20 kg');
    // Antes de começar, sair não pergunta nada.
    expect(mockPrevent.on).toBe(false);

    await press('Série feita');
    expect(page()).toContain('Descanso');
    expect(page()).toContain('Próxima: série 2 de 2');
    expect(page()).toContain('1:00');
    expect(announced()).toContain('Descanso de 1 minuto. Próxima: série 2 de 2.');
    expect(mockPrevent.on).toBe(true);

    await wait(20_000);
    expect(page()).toContain('0:40');
    // "+15s" soma ao descanso; pausar segura o relógio.
    await press('+15s');
    expect(page()).toContain('0:55');
    await press('Pausar');
    await wait(30_000);
    expect(page()).toContain('0:55');
    await press('Continuar');
    await wait(55_000);
    // Acabou: vibra e já está na série seguinte.
    expect(Vibration.vibrate).toHaveBeenCalledTimes(1);
    expect(page()).toContain('Série 2 de 2');
    expect(announced()).toContain('Supino reto, série 2 de 2.');
  });

  it('entre exercícios também descansa; a prancha conta o tempo dela depois do "Começar"', async () => {
    await open();
    await press('Série feita');
    await press('Pular descanso');
    await press('Série feita');
    expect(page()).toContain('Próximo: Prancha');
    await press('Pular descanso');

    expect(page()).toContain('Exercício 2 de 2');
    expect(page()).toContain('Prancha');
    expect(page()).toContain('0:30');
    // O tempo da prancha só anda depois do "Começar".
    await wait(10_000);
    expect(page()).toContain('0:30');
    await press('Começar');
    await wait(10_000);
    expect(page()).toContain('0:20');
    await wait(20_000);
    // Última série do treino: acabou o tempo, acabou o treino.
    expect(Vibration.vibrate).toHaveBeenCalledTimes(1);
    expect(page()).toContain('Treino concluído!');
    expect(page()).toContain('Treino A em menos de 1 min.');
    expect(mockPrevent.on).toBe(false);
  });

  it('o fim marca o treino feito hoje e volta; ou sai sem marcar', async () => {
    await open({ ...session, exercises: [exercise('Abdominal', { sets: '1', reps: '15' })] });
    await press('Série feita');
    await press('Concluir e marcar feito hoje');
    expect(mockToggle.calls).toEqual([{ planId: 'plano-1', sessionName: 'Treino A', date: '2026-12-08', done: true }]);
    expect(goBackOr).toHaveBeenCalledTimes(1);

    await act(async () => renderer?.unmount());
    await open({ ...session, exercises: [exercise('Abdominal', { sets: '1', reps: '15' })] });
    await press('Série feita');
    await press('Sair sem marcar');
    expect(mockToggle.calls).toHaveLength(1);
    expect(goBackOr).toHaveBeenCalledTimes(2);
  });

  it('sem descanso na ficha, o relógio conta o tempo parado até a pessoa seguir', async () => {
    await open({ ...session, exercises: [exercise('Remada', { sets: '2', reps: '12' })] });
    await press('Série feita');
    expect(page()).toContain('A ficha não diz o descanso');
    await wait(42_000);
    expect(page()).toContain('0:42');
    await press('Próxima série');
    expect(page()).toContain('Série 2 de 2');
  });

  it('"Pular exercício" vai para o primeiro passo do próximo; sair no meio pergunta antes', async () => {
    await open();
    await press('Pular exercício');
    expect(page()).toContain('Prancha');
    expect(button('Pular exercício')).toBeUndefined();
    expect(mockPrevent.on).toBe(true);
    mockPrevent.attempt?.({ data: { action: { type: 'GO_BACK' } } });
    expect(confirmAction).toHaveBeenCalledWith('Sair do treino?', 'O andamento deste treino não fica guardado.', 'Sair', expect.any(Function), false);
  });

  it('a ficha que muda no meio não mexe no treino em andamento', async () => {
    await open();
    await act(async () => renderer!.update(<WorkoutRun planId="plano-1" session={{ ...session, exercises: [exercise('Outro')] }} />));
    expect(page()).toContain('Supino reto');
  });
});
