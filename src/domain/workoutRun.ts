// "Iniciar treino": o treino de uma ficha feito na hora, série por série, com o descanso contado e o tempo dos
// exercícios de tempo (a prancha). Tudo o que a tela mostra sai daqui: a leitura dos tempos da ficha (que é texto
// livre, como o profissional escreveu: "60s", "1'30", "1 min"), os passos, o relógio e as frases.
//
// O relógio guarda a hora em que acaba (`endsAt`), não um contador: com o app em segundo plano ou a tela travada, o
// tempo continua certo quando a pessoa volta.

import type { Exercise, WorkoutSession } from './health';
import { normalizeSearch } from './search';

/** Um tempo da ficha acima disto (uma hora) não é tempo de série nem de descanso: é engano de leitura. */
const MAX_SECONDS = 3600;
/** Séries de um exercício: além disto, a ficha não diz séries (é outro número). */
const MAX_SETS = 20;
/** O "+15s" do descanso. */
export const REST_EXTRA_SECONDS = 15;

const inRange = (seconds: number) => (seconds >= 1 && seconds <= MAX_SECONDS ? Math.round(seconds) : null);
const num = (text: string) => Number(text.replace(',', '.'));

/**
 * Os segundos de um tempo escrito na ficha: "60s", "60 seg", "45\"", "1 min", "1,5 min", "2'", "1'30", "1:30",
 * "1min30s", "1 min e 30 s"; numa faixa ("60-90s", "30 a 45 seg"), o primeiro (a pessoa soma com "+15s"). Um número
 * sozinho ("60", "60-90") só vale segundos com `bareIsSeconds` (o descanso; nas repetições é a contagem). "m" sozinho
 * não é minuto (pode ser metro: "500 m" no remo). Null quando não há tempo.
 */
export function parseSeconds(text: string | null | undefined, bareIsSeconds: boolean): number | null {
  if (!text) return null;
  const t = normalizeSearch(text).replace(/[”″]/g, '"').replace(/[’′]/g, "'").trim();
  if (!t) return null;
  const clock = /(\d+)\s*[:']\s*(\d{2})(?!\d)/.exec(t);
  if (clock) return inRange(num(clock[1]) * 60 + num(clock[2]));
  const both = /(\d+)\s*m(?:in(?:utos?)?)?\.?\s*(?:e\s*)?(\d+)\s*(?:s|seg|segundos?)(?![a-z])/.exec(t);
  if (both) return inRange(num(both[1]) * 60 + num(both[2]));
  const unit =
    /(\d+(?:[.,]\d+)?)(?:\s*(?:-|a|ate|ou|\/)\s*\d+(?:[.,]\d+)?)?\s*(min(?:utos?)?|'|seg(?:undos?)?|s|")(?![a-z])/.exec(t);
  if (unit) return inRange(num(unit[1]) * (unit[2].startsWith('min') || unit[2] === "'" ? 60 : 1));
  if (!bareIsSeconds) return null;
  const bare = /^(\d+)(?:\s*(?:-|a|ate)\s*\d+)?$/.exec(t);
  return bare ? inRange(num(bare[1])) : null;
}

/** Quantas séries a ficha pede: o primeiro número ("4", "3x", "3 a 4" dá 3); sem número, uma. */
export function setCount(exercise: Pick<Exercise, 'sets'>): number {
  const found = /\d+/.exec(exercise.sets ?? '');
  const sets = found ? Number(found[0]) : 1;
  return sets >= 1 && sets <= MAX_SETS ? sets : 1;
}

/** O tempo de cada série de um exercício de tempo (a prancha: "30s", "1 min" nas repetições); null nos de repetição. */
export const workSeconds = (exercise: Pick<Exercise, 'reps'>): number | null => parseSeconds(exercise.reps, false);

/** O descanso depois de cada série do exercício; null quando a ficha não diz (a tela conta o tempo livre). */
export const restSeconds = (exercise: Pick<Exercise, 'rest'>): number | null => parseSeconds(exercise.rest, true);

export type RunStep =
  | {
      kind: 'work';
      /** O índice do exercício na sessão. */
      exercise: number;
      /** A série, de 1 a `sets`. */
      set: number;
      sets: number;
      /** O tempo da série num exercício de tempo; null: é por repetição, e a pessoa diz quando acabou. */
      seconds: number | null;
    }
  | {
      kind: 'rest';
      exercise: number;
      /** A série que acabou de ser feita. */
      set: number;
      sets: number;
      /** O descanso da ficha; null: ela não diz, e o relógio conta o tempo livre até a pessoa seguir. */
      seconds: number | null;
      /** Depois do descanso vem outra série do mesmo exercício ou o próximo exercício. */
      next: 'set' | 'exercise';
    };

/**
 * Os passos de uma sessão: cada série de cada exercício e, entre uma série e outra (e entre um exercício e o
 * próximo), o descanso do exercício que acabou. Depois da última série do treino não há descanso. Exercício sem
 * nome fica de fora.
 */
export function runSteps(session: Pick<WorkoutSession, 'exercises'>): RunStep[] {
  const named = session.exercises.map((exercise, index) => ({ exercise, index })).filter(({ exercise }) => exercise.name.trim());
  const steps: RunStep[] = [];
  named.forEach(({ exercise, index }, position) => {
    const sets = setCount(exercise);
    const seconds = workSeconds(exercise);
    const rest = restSeconds(exercise);
    for (let set = 1; set <= sets; set++) {
      steps.push({ kind: 'work', exercise: index, set, sets, seconds });
      const last = set === sets && position === named.length - 1;
      if (!last) steps.push({ kind: 'rest', exercise: index, set, sets, seconds: rest, next: set < sets ? 'set' : 'exercise' });
    }
  });
  return steps;
}

/** O primeiro passo do exercício seguinte ao do passo `index` (o "Pular exercício"); o fim quando não há mais. */
export function nextExerciseStep(steps: readonly RunStep[], index: number): number {
  const current = steps[index]?.exercise;
  const next = steps.findIndex((step, i) => i > index && step.kind === 'work' && step.exercise !== current);
  return next === -1 ? steps.length : next;
}

// ---------------------------------------------------------------------------
// O relógio

/** Correndo: a hora em que acaba. Parado: quanto falta. */
export type RunTimer = { running: true; endsAt: number } | { running: false; left: number };

export const startTimer = (seconds: number, now: number): RunTimer => ({ running: true, endsAt: now + seconds * 1000 });

/** Quanto falta, em milissegundos (nunca negativo). */
export const timerLeftMs = (timer: RunTimer, now: number): number => (timer.running ? Math.max(0, timer.endsAt - now) : timer.left);

export const pauseTimer = (timer: RunTimer, now: number): RunTimer =>
  timer.running ? { running: false, left: timerLeftMs(timer, now) } : timer;

export const resumeTimer = (timer: RunTimer, now: number): RunTimer =>
  timer.running ? timer : { running: true, endsAt: now + timer.left };

export const addToTimer = (timer: RunTimer, seconds: number): RunTimer =>
  timer.running ? { running: true, endsAt: timer.endsAt + seconds * 1000 } : { running: false, left: timer.left + seconds * 1000 };

/** O relógio na tela: "1:05", "0:30", "12:00". Conta para cima o que falta, como um cronômetro de academia. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** O tempo de treino até agora: "12 min", "1 h 05 min"; menos de um minuto, "menos de 1 min". */
export function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return 'menos de 1 min';
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** O tempo dito por extenso, para o leitor de tela: "1 minuto e 30 segundos". */
export function spokenSeconds(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const parts = [
    minutes ? `${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}` : null,
    rest ? `${rest} ${rest === 1 ? 'segundo' : 'segundos'}` : null,
  ].filter(Boolean);
  return parts.join(' e ') || '0 segundos';
}

// ---------------------------------------------------------------------------
// As frases

export const START_WORKOUT = 'Iniciar treino';
export const SET_DONE = 'Série feita';
export const START_TIMER = 'Começar';
export const PAUSE_TIMER = 'Pausar';
export const RESUME_TIMER = 'Continuar';
export const SKIP_REST = 'Pular descanso';
export const SKIP_EXERCISE = 'Pular exercício';
export const ADD_REST = `+${REST_EXTRA_SECONDS}s`;
export const ADD_REST_LABEL = `Mais ${REST_EXTRA_SECONDS} segundos de descanso`;
export const FREE_REST = 'A ficha não diz o descanso: o relógio conta o tempo parado.';
export const FINISHED_TITLE = 'Treino concluído!';
export const FINISH_AND_MARK = 'Concluir e marcar feito hoje';
export const FINISH_WITHOUT_MARK = 'Sair sem marcar';
export const LEAVE_TITLE = 'Sair do treino?';
export const LEAVE_MESSAGE = 'O andamento deste treino não fica guardado.';
export const NO_EXERCISES = 'Este treino não tem exercícios. Adicione os exercícios na ficha.';
export const SESSION_GONE = 'Este treino não está mais na ficha.';

/** O botão de começar uma sessão, com o nome dela para o leitor de tela. */
export const startLabel = (session: string) => `Iniciar ${session}`;

/** "Exercício 2 de 6". */
export function exerciseProgress(steps: readonly RunStep[], index: number): string {
  const order = [...new Set(steps.map((step) => step.exercise))];
  const current = steps[Math.min(index, steps.length - 1)]?.exercise;
  return `Exercício ${order.indexOf(current) + 1} de ${order.length}`;
}

/** "Série 2 de 4". */
export const setLabel = (step: Pick<RunStep, 'set' | 'sets'>) => `Série ${step.set} de ${step.sets}`;

/** O que a série pede, numa linha: "10-12 repetições · 20 kg"; num exercício de tempo, só a carga, se houver. */
export function workDetail(exercise: Pick<Exercise, 'reps' | 'load'>, timed: boolean): string {
  const reps = exercise.reps?.trim();
  const repsText = !timed && reps ? (/^\d+(\s*(-|a)\s*\d+)?$/.test(reps) ? `${reps} repetições` : reps) : null;
  return [repsText, exercise.load?.trim() || null].filter(Boolean).join(' · ');
}

/** O que vem depois do descanso: "Próxima: série 3 de 4" ou "Próximo: Remada curvada". */
export function restNext(step: Extract<RunStep, { kind: 'rest' }>, nextExerciseName: string | null): string {
  if (step.next === 'set') return `Próxima: série ${step.set + 1} de ${step.sets}`;
  return nextExerciseName ? `Próximo: ${nextExerciseName}` : 'Próximo exercício';
}

/** O botão que encerra o descanso livre (sem tempo na ficha). */
export const freeRestButton = (step: Extract<RunStep, { kind: 'rest' }>) => (step.next === 'set' ? 'Próxima série' : 'Próximo exercício');

/** O que o leitor de tela ouve quando o passo muda. */
export function stepAnnouncement(step: RunStep, exerciseName: string, nextExerciseName: string | null): string {
  if (step.kind === 'rest') {
    const time = step.seconds ? `Descanso de ${spokenSeconds(step.seconds)}.` : 'Descanso.';
    return `${time} ${restNext(step, nextExerciseName)}.`;
  }
  const timed = step.seconds ? `, ${spokenSeconds(step.seconds)}` : '';
  return `${exerciseName}, ${setLabel(step).toLowerCase()}${timed}.`;
}

/** "Treino A em 42 min." */
export const finishedText = (session: string, ms: number) => `${session} em ${formatDuration(ms)}.`;
