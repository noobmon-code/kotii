import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import type { Gaze } from '@/domain/nukeGaze';
import { nukeTalkMs, spokenText, type NukeLine, type NukeMoodName } from '@/domain/onboarding';
import { NukeLive } from '@/ui/NukeLive';
import { Text, useGlassStyle } from '@/ui/primitives';
import { useReduceMotion } from '@/ui/reduceMotion';
import { radius, space, useColors } from '@/ui/theme';

/** Em cima (o Nuke no alto, o balão embaixo: o topo dos passos) ou ao lado (o Nuke à esquerda: faixa e menus). */
export type NukeSaysLayout = 'stacked' | 'side';

/** O biquinho do balão: a largura da base e quanto ele sai do balão. */
const TAIL = { base: 20, out: 10 };
/** Numa coluna larga (o computador), o balão não passa disto: linhas compridas cansam a leitura. */
const BUBBLE_MAX_WIDTH = 520;
/** Enquanto fala, ele olha para o balão: embaixo dele, ou à direita. */
const LOOK_AT_BUBBLE: Record<NukeSaysLayout, Gaze> = { stacked: { x: 0, y: 1 }, side: { x: 1, y: 0 } };

/**
 * O Nuke fala e depois assenta: quando a fala aparece (ou muda), ele fica em 'talk' pelo tempo da regra
 * (domain/onboarding: cresce com o tamanho, até um teto) e então vai para o humor do passo. Com "reduzir movimento",
 * ou enquanto o aparelho não respondeu, não há fala: ele fica no humor do passo, parado (o NukeLive para sozinho).
 */
export function useNukeTalk(line: NukeLine): { state: NukeMoodName; talking: boolean } {
  const spoken = spokenText(line);
  const reduceMotion = useReduceMotion();
  const talkMs = nukeTalkMs(spoken, reduceMotion !== false);
  // A fala na tela e a última que ele terminou de dizer. Quando a fala muda (também de volta para uma anterior, mesmo
  // que ele tenha sido cortado no meio dela), ele fala de novo; só o humor mudar (o oops do código) não faz falar.
  const [shown, setShown] = useState(spoken);
  const [said, setSaid] = useState<string | null>(null);
  if (shown !== spoken) {
    setShown(spoken);
    setSaid(null);
  }
  const talking = talkMs > 0 && said !== spoken;
  useEffect(() => {
    if (!talking) return;
    const timer = setTimeout(() => setSaid(spoken), talkMs);
    return () => clearTimeout(timer);
  }, [talking, spoken, talkMs]);
  return { state: talking ? 'talk' : line.mood, talking };
}

/**
 * "O Nuke diz": o Nuke vivo e um balão de vidro com o biquinho apontando para ele. O balão é texto de verdade, lido na
 * ordem (a frase principal com `accessibilityRole="header"`: no topo de um passo, é o cabeçalho da tela); o desenho
 * do Nuke e o biquinho ficam fora do leitor de tela. `on="sheet"`: dentro de um menu (fundo branco liso), onde o vidro
 * claro sumiria, o balão é da cor de superfície alternativa, sem transparência. `top` vai acima do Nuke (a marca, nas
 * boas-vindas).
 */
export function NukeSays({
  line,
  layout = 'stacked',
  size = layout === 'stacked' ? 88 : 56,
  hop = layout === 'stacked',
  on = 'screen',
  top,
}: {
  line: NukeLine;
  layout?: NukeSaysLayout;
  size?: number;
  hop?: boolean;
  on?: 'screen' | 'sheet';
  top?: ReactNode;
}) {
  const { state, talking } = useNukeTalk(line);
  const stacked = layout === 'stacked';
  return (
    <View style={stacked ? styles.stacked : styles.side}>
      {top}
      <View aria-hidden style={stacked ? null : styles.sideNuke}>
        <NukeLive size={size} state={state} hop={hop} gaze={talking ? LOOK_AT_BUBBLE[layout] : null} />
      </View>
      <Bubble line={line} layout={layout} on={on} />
    </View>
  );
}

function Bubble({ line, layout, on }: { line: NukeLine; layout: NukeSaysLayout; on: 'screen' | 'sheet' }) {
  const c = useColors();
  const glass = useGlassStyle();
  const stacked = layout === 'stacked';
  const sheet = on === 'sheet';
  const fill = sheet ? c.surfaceAlt : c.glass;
  const align = stacked ? styles.center : null;
  // O vidro tem borda de 1 (a de luz em cima e à esquerda). Do lado do biquinho o balão fica sem borda: com ela, a linha
  // atravessaria a base do biquinho (no tema Noite ela aparece), e ele pareceria um triângulo colado, não parte do balão.
  return (
    <View
      style={[
        styles.bubble,
        stacked ? styles.bubbleStacked : styles.bubbleSide,
        sheet ? { backgroundColor: fill } : [glass, stacked ? styles.noTopEdge : styles.noLeftEdge],
      ]}>
      <View aria-hidden pointerEvents="none" style={stacked ? styles.tailUp : styles.tailLeft}>
        <Tail up={stacked} fill={fill} />
      </View>
      {line.title ? (
        <Text variant="heading" accessibilityRole="header" style={align}>
          {line.title}
        </Text>
      ) : null}
      {line.text ? (
        <Text variant="body" style={align}>
          {line.text}
        </Text>
      ) : null}
    </View>
  );
}

/** O biquinho: um triângulo da cor do balão, sem contorno, encostado no lado do balão que não tem borda. */
function Tail({ up, fill }: { up: boolean; fill: string }) {
  const { base, out } = TAIL;
  const d = up ? `M0 ${out} L${base / 2} 0 L${base} ${out} Z` : `M${out} 0 L0 ${base / 2} L${out} ${base} Z`;
  return (
    <Svg width={up ? base : out} height={up ? out : base} viewBox={`0 0 ${up ? base : out} ${up ? out : base}`}>
      <Path d={d} fill={fill} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  stacked: { alignItems: 'center', gap: space.md, paddingTop: space.lg },
  side: { flexDirection: 'row', alignItems: 'center' },
  sideNuke: { marginRight: space.sm + TAIL.out },
  bubble: { borderRadius: radius.tile, borderCurve: 'continuous', paddingVertical: space.md, paddingHorizontal: space.lg, gap: space.xs },
  // Em cima: o balão abraça o texto, no meio, até a largura da coluna (e não mais que BUBBLE_MAX_WIDTH).
  bubbleStacked: { alignSelf: 'center', maxWidth: BUBBLE_MAX_WIDTH, marginTop: TAIL.out - space.xs },
  bubbleSide: { flex: 1 },
  noTopEdge: { borderTopWidth: 0 },
  noLeftEdge: { borderLeftWidth: 0 },
  tailUp: { position: 'absolute', top: -TAIL.out, left: '50%', marginLeft: -TAIL.base / 2 },
  tailLeft: { position: 'absolute', left: -TAIL.out, top: '50%', marginTop: -TAIL.base / 2 },
  center: { textAlign: 'center' },
});
