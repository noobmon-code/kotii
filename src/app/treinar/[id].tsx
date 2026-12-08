// "Iniciar treino" (Saúde → Planos → a ficha → o botão de cada treino): a sessão `sessao` da ficha `id`, série por
// série, com o descanso contado e o tempo dos exercícios de tempo (features/health/WorkoutRun, domain/workoutRun).

import { Stack, useLocalSearchParams } from 'expo-router';

import { useWorkoutPlan } from '@/data/health';
import { NO_EXERCISES, runSteps, SESSION_GONE } from '@/domain/workoutRun';
import { WorkoutRun } from '@/features/health/WorkoutRun';
import { EmptyState, ErrorNotice, Loading, Screen } from '@/ui/primitives';

export default function WorkoutRunScreen() {
  const { id, sessao } = useLocalSearchParams<{ id: string; sessao?: string }>();
  const plan = useWorkoutPlan(id);
  if (plan.isPending) return <Loading />;
  if (plan.isError) return <ErrorNotice error={plan.error} onRetry={() => plan.refetch()} />;
  const session = plan.data.sessions.find((s) => s.name === sessao);
  if (!session || !runSteps(session).length) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: sessao || 'Treino' }} />
        <EmptyState icon="dumbbell" title={session ? NO_EXERCISES : SESSION_GONE} />
      </Screen>
    );
  }
  return <WorkoutRun planId={plan.data.id} session={session} />;
}
