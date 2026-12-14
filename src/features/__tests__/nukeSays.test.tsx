import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { AccessibilityInfo, Platform, Text as RNText } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import { codeSays, nukeTalkMs, spokenText, welcomeSays, type NukeLine } from '@/domain/onboarding';
import { NukeSays } from '@/features/onboarding/NukeSays';
import { NukeLive } from '@/ui/NukeLive';
import { forgetReduceMotionAnswer } from '@/ui/reduceMotion';

// "O Nuke diz" (features/onboarding/NukeSays): quando a fala aparece ou muda, ele fala (o humor 'talk') pelo tempo
// da regra (domain/onboarding) e depois assenta no humor do passo. Com "reduzir movimento", ou enquanto o aparelho
// não respondeu, não fala: fica no humor do passo. O balão é texto de verdade, com a frase principal como cabeçalho, e
// o desenho fica fora do leitor de tela.

/** O que o NukeLive recebeu em cada desenho (o de verdade é do reanimated, que não roda aqui). */
type NukeProps = { state: string; gaze?: { x: number; y: number } | null; size: number };
// "mock" no nome: o jest.mock só enxerga variáveis assim.
const mockNukeProps: NukeProps[] = [];
jest.mock('@/ui/NukeLive', () => ({
  NukeLive: (props: NukeProps) => {
    mockNukeProps.push(props);
    return null;
  },
}));

let renderer: ReactTestRenderer | undefined;

beforeEach(() => {
  mockNukeProps.length = 0;
  forgetReduceMotionAnswer();
  jest.useFakeTimers();
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** O aparelho com "reduzir movimento" ligado, desligado, ou sem responder ainda. */
function reduceMotion(answer: boolean | 'sem resposta') {
  jest
    .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
    .mockReturnValue(answer === 'sem resposta' ? new Promise<boolean>(() => undefined) : Promise.resolve(answer));
}

async function mount(element: ReactElement) {
  await act(async () => {
    renderer = create(element);
  });
  return renderer!.root;
}

async function wait(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

/** O último desenho do Nuke. */
const nuke = () => mockNukeProps[mockNukeProps.length - 1];
const states = () => mockNukeProps.map((props) => props.state);

/** Os textos do balão, na ordem em que o leitor de tela os lê. */
function bubbleTexts(root: ReactTestInstance) {
  return root.findAllByType(RNText).map((text) => ({ text: String(text.props.children), role: text.props.accessibilityRole }));
}

describe('o Nuke fala e depois assenta', () => {
  it('fala pelo tempo da regra, olhando para o balão, e então fica no humor do passo', async () => {
    reduceMotion(false);
    const line = welcomeSays(false);
    const talkMs = nukeTalkMs(spokenText(line), false);
    await mount(<NukeSays line={line} />);
    expect(nuke().state).toBe('talk');
    expect(nuke().gaze).toEqual({ x: 0, y: 1 });

    await wait(talkMs - 1);
    expect(nuke().state).toBe('talk');
    await wait(1);
    expect(nuke().state).toBe('joy');
    expect(nuke().gaze).toBeNull();
  });

  it('uma fala nova fala de novo; a mesma fala desenhada outra vez, não', async () => {
    reduceMotion(false);
    const first = codeSays(false);
    await mount(<NukeSays line={first} />);
    await wait(nukeTalkMs(spokenText(first), false));
    expect(nuke().state).toBe('idle');

    // A mesma fala num objeto novo (outro desenho da tela): ele não recomeça.
    await act(async () => renderer!.update(<NukeSays line={{ ...first }} />));
    expect(nuke().state).toBe('idle');

    // Depois de um código que não deu certo, a fala é a mesma, mas o humor muda: ele vai direto para "ops".
    await act(async () => renderer!.update(<NukeSays line={codeSays(true)} />));
    expect(nuke().state).toBe('oops');

    const other: NukeLine = { title: 'Pronto, você entrou na casa!', text: 'Outra fala.', mood: 'joy' };
    await act(async () => renderer!.update(<NukeSays line={other} />));
    expect(nuke().state).toBe('talk');
    await wait(nukeTalkMs(spokenText(other), false));
    expect(nuke().state).toBe('joy');
  });

  it('ao lado (a faixa e os menus), olha para a direita enquanto fala', async () => {
    reduceMotion(false);
    await mount(<NukeSays line={{ text: 'Toque no que está faltando em casa.', mood: 'idle' }} layout="side" size={44} />);
    expect(nuke()).toMatchObject({ state: 'talk', gaze: { x: 1, y: 0 }, size: 44 });
  });

  it('com "reduzir movimento", não fala: fica parado no humor do passo desde o começo', async () => {
    reduceMotion(true);
    await mount(<NukeSays line={welcomeSays(true)} />);
    await wait(10_000);
    expect(states()).not.toContain('talk');
    expect(nuke().state).toBe('joy');
    expect(nuke().gaze).toBeNull();
  });

  it('o próximo balão já sabe a resposta do aparelho: fala desde o primeiro desenho, sem passar pelo humor', async () => {
    reduceMotion(false);
    await mount(<NukeSays line={welcomeSays(false)} />);
    await act(async () => renderer?.unmount());
    mockNukeProps.length = 0;
    reduceMotion('sem resposta');
    await mount(<NukeSays line={welcomeSays(true)} />);
    expect(states()[0]).toBe('talk');
  });

  it('uma fala cortada no meio fala de novo quando volta (o passo de antes, pelo "Voltar")', async () => {
    reduceMotion(false);
    const first = welcomeSays(false);
    const other = codeSays(false);
    await mount(<NukeSays line={first} />);
    await wait(nukeTalkMs(spokenText(first), false));
    expect(nuke().state).toBe('joy');
    await act(async () => renderer!.update(<NukeSays line={other} />));
    expect(nuke().state).toBe('talk');
    await wait(100);
    await act(async () => renderer!.update(<NukeSays line={first} />));
    expect(nuke().state).toBe('talk');
    await wait(nukeTalkMs(spokenText(first), false));
    expect(nuke().state).toBe('joy');
  });

  it('enquanto o aparelho não respondeu, também não começa a falar', async () => {
    reduceMotion('sem resposta');
    await mount(<NukeSays line={welcomeSays(false)} />);
    await wait(10_000);
    expect(states()).not.toContain('talk');
    expect(nuke().state).toBe('joy');
  });

  it('no navegador, a preferência sai na hora: com "reduzir movimento", nem o primeiro desenho fala', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const matchMedia = jest.fn(() => ({ matches: true }));
    Object.defineProperty(window, 'matchMedia', { value: matchMedia, configurable: true, writable: true });
    reduceMotion('sem resposta');
    try {
      await mount(<NukeSays line={welcomeSays(false)} />);
      expect(matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
      expect(states()).not.toContain('talk');
    } finally {
      Reflect.deleteProperty(window, 'matchMedia');
    }
  });
});

describe('o balão para quem usa leitor de tela', () => {
  it('a frase principal é o cabeçalho, e o texto vem depois dela', async () => {
    reduceMotion(false);
    const line = welcomeSays(false);
    const root = await mount(<NukeSays line={line} />);
    expect(bubbleTexts(root)).toEqual([
      { text: line.title, role: 'header' },
      { text: line.text, role: undefined },
    ]);
  });

  it('só com o texto (a faixa da primeira lista), nenhum cabeçalho', async () => {
    reduceMotion(false);
    const root = await mount(<NukeSays line={{ text: 'Só o texto.', mood: 'idle' }} layout="side" />);
    expect(bubbleTexts(root)).toEqual([{ text: 'Só o texto.', role: undefined }]);
  });

  it('o desenho do Nuke e o biquinho ficam fora do leitor de tela; nada fala sozinho', async () => {
    reduceMotion(false);
    const root = await mount(<NukeSays line={welcomeSays(false)} />);
    expect(root.findByType(NukeLive).parent?.props['aria-hidden']).toBe(true);
    const hidden = root.findAll((node) => typeof node.type === 'string' && node.props['aria-hidden'] === true);
    // O desenho e o biquinho.
    expect(hidden).toHaveLength(2);
    const live = root.findAll(
      (node) => node.props.accessibilityLiveRegion !== undefined || node.props['aria-live'] !== undefined,
    );
    expect(live).toEqual([]);
  });
});
