// "Iniciar treino": a sessão de uma ficha feita na hora, série por série. As regras e as frases ficam em
// domain/workoutRun; aqui, o relógio que anda, a vibração no fim de cada tempo, a tela acesa e a saída.

import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Stack, useNavigation } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Vibration } from 'react-native';

import { useToggleWorkoutLog } from '@/data/health';
import { todayISO } from '@/domain/dates';
import type { WorkoutSession } from '@/domain/health';
import {
  ADD_REST,
  ADD_REST_LABEL,
  addToTimer,
  exerciseProgress,
  FINISH_AND_MARK,
  FINISH_WITHOUT_MARK,
  finishedText,
  FINISHED_TITLE,
  formatClock,
  formatDuration,
  FREE_REST,
  freeRestButton,
  LEAVE_MESSAGE,
  LEAVE_TITLE,
  nextExerciseStep,
  PAUSE_TIMER,
  pauseTimer,
  REST_EXTRA_SECONDS,
  restNext,
  RESUME_TIMER,
  resumeTimer,
  runSteps,
  SET_DONE,
  setLabel,
  SKIP_EXERCISE,
  SKIP_REST,
  spokenSeconds,
  START_TIMER,
  startTimer,
  stepAnnouncement,
  timerLeftMs,
  workDetail,
  type RunStep,
  type RunTimer,
} from '@/domain/workoutRun';
import { goBackOr } from '@/lib/navigation';
import { errorMessage } from '@/lib/supabase';
import { useAnnounce } from '@/ui/announce';
import { confirmAction, notify } from '@/ui/dialogs';
import { Button, Card, Row, Screen, Text } from '@/ui/primitives';
import { fonts, space } from '@/ui/theme';

/** De quanto em quanto tempo o relógio da tela anda. */
const TICK_MS = 250;
/** A vibração do fim de um tempo (no iPhone, uma só). */
const END_VIBRATION = [0, 300, 150, 300];
const KEEP_AWAKE_TAG = 'kotii-workout';

/** O relógio de um passo, quando ele começa: o descanso com tempo já corre; a série de tempo espera o "Começar". */
function timerFor(step: RunStep | undefined, now: number): RunTimer | null {
  if (!step?.seconds) return null;
  return step.kind === 'rest' ? startTimer(step.seconds, now) : { running: false, left: step.seconds * 1000 };
}

export function WorkoutRun({ planId, session }: { planId: string; session: WorkoutSession }) {
  // A sessão como estava ao começar: a ficha mudar em outro aparelho não mexe no treino em andamento.
  const [started] = useState(() => {
    const now = Date.now();
    const steps = runSteps(session);
    return { session, steps, at: now, timer: timerFor(steps[0], now) };
  });
  const { steps } = started;
  const exercises = started.session.exercises;
  const [index, setIndex] = useState(0);
  const [timer, setTimer] = useState<RunTimer | null>(started.timer);
  const [stepAt, setStepAt] = useState(started.at);
  const [now, setNow] = useState(started.at);
  const [finishedAt, setFinishedAt] = useState<number | null>(null);
  const toggle = useToggleWorkoutLog();
  const navigation = useNavigation();
  const leaving = useRef(false);
  const spoken = useAnnounce();

  const step = steps[index] as RunStep | undefined;
  const finished = finishedAt !== null;
  const exerciseName = (i: number | undefined) => (i === undefined ? null : exercises[i]?.name ?? null);
  const nextName = (i: number) => exerciseName(steps.slice(i + 1).find((s) => s.kind === 'work' && s.exercise !== steps[i].exercise)?.exercise);

  // A tela fica acesa durante o treino (no navegador, onde dá); uma falha aqui não atrapalha o treino.
  useEffect(() => {
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
    };
  }, []);


  function goTo(next: number, at = Date.now()) {
    if (next >= steps.length) {
      setIndex(steps.length);
      setTimer(null);
      setFinishedAt(at);
      spoken.announce(`${FINISHED_TITLE} ${finishedText(started.session.name, at - started.at)}`);
      return;
    }
    setIndex(next);
    setTimer(timerFor(steps[next], at));
    setStepAt(at);
    setNow(at);
    spoken.announce(stepAnnouncement(steps[next], exerciseName(steps[next].exercise) ?? '', nextName(next)));
  }

  // O relógio da tela anda até o fim do treino (o tempo total e o descanso livre contam para cima). O tempo que
  // acaba (a série de tempo ou o descanso) vibra e passa para o passo seguinte, na hora do tique: o tique lê o passo
  // e o relógio de agora, que cada desenho deixa em `live`.
  const live = useRef({ timer, index, goTo });
  useEffect(() => {
    live.current = { timer, index, goTo };
  });
  useEffect(() => {
    if (finished) return;
    const id = setInterval(() => {
      const at = Date.now();
      const { timer: current, index: currentIndex, goTo: go } = live.current;
      if (current?.running && timerLeftMs(current, at) === 0) {
        // Até o próximo desenho, o tique seguinte não vê de novo o mesmo tempo acabado.
        live.current = { ...live.current, timer: null };
        Vibration.vibrate(END_VIBRATION);
        go(currentIndex + 1, at);
      } else setNow(at);
    }, TICK_MS);
    return () => clearInterval(id);
  }, [finished]);

  // No meio do treino, sair pergunta antes (o gesto de voltar e o botão do aparelho também).
  const inProgress = !finished && (index > 0 || timer?.running === true);
  usePreventRemove(inProgress, ({ data }) => {
    if (leaving.current) navigation.dispatch(data.action);
    else confirmAction(LEAVE_TITLE, LEAVE_MESSAGE, 'Sair', () => navigation.dispatch(data.action), false);
  });

  function leave() {
    leaving.current = true;
    goBackOr({ pathname: '/treino/[id]', params: { id: planId } });
  }

  function finishAndMark() {
    toggle.mutate(
      { planId, sessionName: started.session.name, date: todayISO(), done: true },
      { onSuccess: leave, onError: (err) => notify('Erro', errorMessage(err)) },
    );
  }

  const header = <Stack.Screen options={{ title: started.session.name }} />;

  if (finished || !step) {
    return (
      <Screen edges={[]}>
        {header}
        <Card style={styles.center}>
          <Text variant="title" style={styles.centerText}>
            {FINISHED_TITLE}
          </Text>
          <Text variant="muted" style={styles.centerText}>
            {finishedText(started.session.name, (finishedAt ?? now) - started.at)}
          </Text>
        </Card>
        <Button title={FINISH_AND_MARK} icon="check" onPress={finishAndMark} loading={toggle.isPending} />
        <Button title={FINISH_WITHOUT_MARK} variant="secondary" onPress={leave} disabled={toggle.isPending} />
        {spoken.region}
      </Screen>
    );
  }

  const exercise = exercises[step.exercise];
  const left = timer ? timerLeftMs(timer, now) : null;
  const freeRest = step.kind === 'rest' && !step.seconds;
  const clock = left !== null ? formatClock(left) : freeRest ? formatClock(now - stepAt) : null;
  const clockLabel =
    left !== null ? `Faltam ${spokenSeconds(Math.ceil(left / 1000))}` : freeRest ? `Descansando há ${spokenSeconds(Math.floor((now - stepAt) / 1000))}` : '';
  const timedNotStarted = step.kind === 'work' && timer !== null && !timer.running && left === (step.seconds ?? 0) * 1000;
  const lastExercise = nextExerciseStep(steps, index) >= steps.length;

  return (
    <Screen edges={[]}>
      {header}
      <Row>
        <Text variant="muted" style={styles.flex}>
          {exerciseProgress(steps, index)}
        </Text>
        <Text variant="muted">{formatDuration(now - started.at)}</Text>
      </Row>

      <Card style={styles.center}>
        {step.kind === 'work' ? (
          <>
            <Text variant="title" style={styles.centerText}>
              {exercise.name}
            </Text>
            <Text variant="label" style={styles.centerText}>
              {setLabel(step)}
            </Text>
            {workDetail(exercise, step.seconds !== null) ? (
              <Text variant="muted" style={styles.centerText}>
                {workDetail(exercise, step.seconds !== null)}
              </Text>
            ) : null}
          </>
        ) : (
          <>
            <Text variant="label" style={styles.centerText}>
              Descanso
            </Text>
            <Text variant="muted" style={styles.centerText}>
              {restNext(step, nextName(index))}
            </Text>
          </>
        )}
        {clock !== null ? (
          <Text variant="display" style={styles.clock} accessibilityRole="timer" accessibilityLabel={clockLabel}>
            {clock}
          </Text>
        ) : null}
        {freeRest ? (
          <Text variant="small" style={styles.centerText}>
            {FREE_REST}
          </Text>
        ) : null}
        {step.kind === 'work' && exercise.notes ? (
          <Text variant="small" style={styles.centerText}>
            {exercise.notes}
          </Text>
        ) : null}
      </Card>

      {step.kind === 'work' && step.seconds === null ? (
        <Button title={SET_DONE} icon="check" onPress={() => goTo(index + 1)} />
      ) : null}

      {step.kind === 'work' && timer ? (
        timedNotStarted ? (
          <Button title={START_TIMER} icon="play" onPress={() => setTimer(resumeTimer(timer, Date.now()))} />
        ) : (
          <>
            <Button
              title={timer.running ? PAUSE_TIMER : RESUME_TIMER}
              icon={timer.running ? 'pause' : 'play'}
              variant={timer.running ? 'secondary' : 'primary'}
              onPress={() => setTimer(timer.running ? pauseTimer(timer, Date.now()) : resumeTimer(timer, Date.now()))}
            />
            <Button title={SET_DONE} icon="check" variant="ghost" onPress={() => goTo(index + 1)} />
          </>
        )
      ) : null}

      {step.kind === 'rest' && timer ? (
        <>
          <Button title={SKIP_REST} icon="skip-next" onPress={() => goTo(index + 1)} />
          <Row>
            <Button
              title={ADD_REST}
              accessibilityLabel={ADD_REST_LABEL}
              variant="secondary"
              style={styles.flex}
              onPress={() => setTimer(addToTimer(timer, REST_EXTRA_SECONDS))}
            />
            <Button
              title={timer.running ? PAUSE_TIMER : RESUME_TIMER}
              icon={timer.running ? 'pause' : 'play'}
              variant="secondary"
              style={styles.flex}
              onPress={() => setTimer(timer.running ? pauseTimer(timer, Date.now()) : resumeTimer(timer, Date.now()))}
            />
          </Row>
        </>
      ) : null}

      {freeRest && step.kind === 'rest' ? <Button title={freeRestButton(step)} icon="skip-next" onPress={() => goTo(index + 1)} /> : null}

      {!lastExercise ? (
        <Button title={SKIP_EXERCISE} variant="ghost" icon="debug-step-over" onPress={() => goTo(nextExerciseStep(steps, index))} />
      ) : null}
      {spoken.region}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { alignItems: 'center', gap: space.sm, paddingVertical: space.xl },
  centerText: { textAlign: 'center' },
  clock: { fontFamily: fonts.heavy, fontSize: 64, lineHeight: 72, fontVariant: ['tabular-nums'], textAlign: 'center' },
});
