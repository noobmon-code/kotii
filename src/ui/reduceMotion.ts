// "Reduzir movimento" do aparelho, para quem decide se há movimento sem desenhar com o reanimated (o NukeLive lê a
// mesma preferência pelo reanimated, que não roda nos testes). No navegador a resposta sai na hora (a mesma consulta
// de mídia que o reanimated faz); no aparelho ela chega um instante depois, e até lá é `null`: quem usa trata como
// "ainda não sei" e não começa movimento nenhum.

import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

const QUERY = '(prefers-reduced-motion: reduce)';

/**
 * A última resposta do aparelho, para quem monta depois: sem ela, cada balão novo (cada passo, cada menu) começaria em
 * "não sei", mostraria o humor, e só depois falaria. A consulta continua a cada montagem, e a resposta nova vale.
 */
let lastAnswer: boolean | null = null;

function readNow(): boolean | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  return window.matchMedia(QUERY).matches;
}

/** Esquece a última resposta (para os testes, que trocam a resposta do aparelho entre um caso e outro). */
export function forgetReduceMotionAnswer() {
  lastAnswer = null;
}

/** true com "reduzir movimento" ligado, false desligado, null enquanto o aparelho não respondeu. */
export function useReduceMotion(): boolean | null {
  const [reduced, setReduced] = useState<boolean | null>(() => readNow() ?? lastAnswer);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (on) => {
        lastAnswer = on;
        if (alive) setReduced(on);
      },
      // Sem resposta, vale o que já se sabia; sem nada, o padrão do aparelho (desligado).
      () => {
        if (alive) setReduced((known) => known ?? false);
      },
    );
    const changed = AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => {
      lastAnswer = on;
      if (alive) setReduced(on);
    });
    return () => {
      alive = false;
      changed.remove();
    };
  }, []);
  return reduced;
}
