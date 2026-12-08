import { describe, expect, it } from '@jest/globals';

import type { Exercise } from '../health';
import {
  addToTimer,
  exerciseProgress,
  formatClock,
  formatDuration,
  nextExerciseStep,
  parseSeconds,
  pauseTimer,
  restNext,
  resumeTimer,
  runSteps,
  setCount,
  spokenSeconds,
  startTimer,
  stepAnnouncement,
  timerLeftMs,
  workDetail,
  type RunStep,
} from '../workoutRun';

const exercise = (name: string, patch: Partial<Exercise> = {}): Exercise => ({
  name,
  sets: null,
  reps: null,
  load: null,
  rest: null,
  notes: null,
  ...patch,
});

describe('os tempos da ficha (texto livre)', () => {
  it.each([
    ['60s', 60],
    ['60 s', 60],
    ['60 seg', 60],
    ['60 segundos', 60],
    ['45"', 45],
    ['1 min', 60],
    ['1min', 60],
    ['2 minutos', 120],
    ['1,5 min', 90],
    ["2'", 120],
    ["1'30", 90],
    ['1\'30"', 90],
    ['1:30', 90],
    ['1min30s', 90],
    ['1 min e 30 s', 90],
    ['60-90s', 60],
    ['30 a 45 seg', 30],
    ['Descanso 90s', 90],
  ])('%s é %i segundos', (text, seconds) => {
    expect(parseSeconds(text, false)).toBe(seconds);
    expect(parseSeconds(text, true)).toBe(seconds);
  });

  it('um número sozinho só é segundo no descanso; nas repetições é a contagem', () => {
    expect(parseSeconds('60', true)).toBe(60);
    expect(parseSeconds('60-90', true)).toBe(60);
    expect(parseSeconds('12', false)).toBeNull();
    expect(parseSeconds('10-12', false)).toBeNull();
  });

  it('sem tempo, ou um tempo fora do que faz sentido, é null', () => {
    expect(parseSeconds(null, true)).toBeNull();
    expect(parseSeconds('', true)).toBeNull();
    expect(parseSeconds('até a falha', false)).toBeNull();
    expect(parseSeconds('500 m', false)).toBeNull();
    expect(parseSeconds('2 séries', true)).toBeNull();
    expect(parseSeconds('120 min', true)).toBeNull();
    expect(parseSeconds('0s', true)).toBeNull();
  });

  it('as séries: o primeiro número, uma sem número', () => {
    expect(setCount({ sets: '4' })).toBe(4);
    expect(setCount({ sets: '3x' })).toBe(3);
    expect(setCount({ sets: '3 a 4' })).toBe(3);
    expect(setCount({ sets: null })).toBe(1);
    expect(setCount({ sets: 'drop set' })).toBe(1);
    expect(setCount({ sets: '50' })).toBe(1);
  });
});

describe('os passos do treino', () => {
  const session = {
    exercises: [
      exercise('Supino reto', { sets: '2', reps: '10-12', load: '20 kg', rest: '60s' }),
      exercise(''),
      exercise('Prancha', { sets: '2', reps: '30s', rest: '45s' }),
      exercise('Abdominal', { sets: '1', reps: '15' }),
    ],
  };
  const steps = runSteps(session);

  it('cada série, com o descanso do exercício depois dela; entre exercícios também; nada depois da última', () => {
    expect(steps).toEqual([
      { kind: 'work', exercise: 0, set: 1, sets: 2, seconds: null },
      { kind: 'rest', exercise: 0, set: 1, sets: 2, seconds: 60, next: 'set' },
      { kind: 'work', exercise: 0, set: 2, sets: 2, seconds: null },
      { kind: 'rest', exercise: 0, set: 2, sets: 2, seconds: 60, next: 'exercise' },
      { kind: 'work', exercise: 2, set: 1, sets: 2, seconds: 30 },
      { kind: 'rest', exercise: 2, set: 1, sets: 2, seconds: 45, next: 'set' },
      { kind: 'work', exercise: 2, set: 2, sets: 2, seconds: 30 },
      { kind: 'rest', exercise: 2, set: 2, sets: 2, seconds: 45, next: 'exercise' },
      { kind: 'work', exercise: 3, set: 1, sets: 1, seconds: null },
    ]);
  });

  it('a posição e o pular exercício', () => {
    expect(exerciseProgress(steps, 0)).toBe('Exercício 1 de 3');
    expect(exerciseProgress(steps, 5)).toBe('Exercício 2 de 3');
    expect(nextExerciseStep(steps, 1)).toBe(4);
    expect(nextExerciseStep(steps, 4)).toBe(8);
    expect(nextExerciseStep(steps, 8)).toBe(steps.length);
  });

  it('as frases', () => {
    expect(workDetail(session.exercises[0], false)).toBe('10-12 repetições · 20 kg');
    expect(workDetail(exercise('X', { reps: 'até a falha' }), false)).toBe('até a falha');
    expect(workDetail(session.exercises[2], true)).toBe('');
    expect(restNext(steps[1] as Extract<RunStep, { kind: 'rest' }>, null)).toBe('Próxima: série 2 de 2');
    expect(restNext(steps[3] as Extract<RunStep, { kind: 'rest' }>, 'Prancha')).toBe('Próximo: Prancha');
    expect(stepAnnouncement(steps[3], 'Supino reto', 'Prancha')).toBe('Descanso de 1 minuto. Próximo: Prancha.');
    expect(stepAnnouncement(steps[4], 'Prancha', null)).toBe('Prancha, série 1 de 2, 30 segundos.');
  });
});

describe('o relógio', () => {
  it('conta pela hora em que acaba: pausa, continua e soma', () => {
    let timer = startTimer(60, 1_000);
    expect(timerLeftMs(timer, 31_000)).toBe(30_000);
    timer = pauseTimer(timer, 31_000);
    expect(timerLeftMs(timer, 999_999)).toBe(30_000);
    timer = resumeTimer(timer, 100_000);
    expect(timerLeftMs(timer, 110_000)).toBe(20_000);
    timer = addToTimer(timer, 15);
    expect(timerLeftMs(timer, 110_000)).toBe(35_000);
    expect(timerLeftMs(timer, 999_999)).toBe(0);
  });

  it('o que a tela escreve', () => {
    expect(formatClock(65_000)).toBe('1:05');
    expect(formatClock(29_001)).toBe('0:30');
    expect(formatClock(0)).toBe('0:00');
    expect(formatDuration(30_000)).toBe('menos de 1 min');
    expect(formatDuration(42 * 60_000)).toBe('42 min');
    expect(formatDuration(65 * 60_000)).toBe('1 h 05 min');
    expect(spokenSeconds(90)).toBe('1 minuto e 30 segundos');
    expect(spokenSeconds(45)).toBe('45 segundos');
  });
});
