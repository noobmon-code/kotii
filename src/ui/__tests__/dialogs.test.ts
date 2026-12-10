import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Alert, Platform } from 'react-native';

import { notifyWhenVisible } from '../dialogs';

// O aviso que espera a aba do Kotii voltar à frente, com um documento e um alert de mentira.

type Listener = () => void;
const page = globalThis as unknown as {
  window: { alert?: (text: string) => void };
  document?: {
    visibilityState: string;
    addEventListener: (type: string, listener: Listener) => void;
    removeEventListener: (type: string, listener: Listener) => void;
  };
};

function fakeDocument(visibilityState: string) {
  const listeners = new Set<Listener>();
  const doc = {
    visibilityState,
    addEventListener: jest.fn((type: string, listener: Listener) => {
      if (type === 'visibilitychange') listeners.add(listener);
    }),
    removeEventListener: jest.fn((type: string, listener: Listener) => {
      if (type === 'visibilitychange') listeners.delete(listener);
    }),
    change(state: string) {
      doc.visibilityState = state;
      for (const listener of [...listeners]) listener();
    },
    listeners,
  };
  page.document = doc;
  return doc;
}

afterEach(() => {
  jest.restoreAllMocks();
  delete page.document;
  delete page.window.alert;
});

describe('notifyWhenVisible', () => {
  it('no navegador, com a aba do Kotii escondida, o aviso espera ela voltar à frente, e sai uma vez só', () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const alert = jest.fn();
    page.window.alert = alert;
    const doc = fakeDocument('hidden');
    notifyWhenVisible('Não deu para abrir o PDF', 'Confira a internet e tente de novo.');
    expect(alert).not.toHaveBeenCalled();
    doc.change('hidden');
    expect(alert).not.toHaveBeenCalled();
    doc.change('visible');
    expect(alert.mock.calls).toEqual([['Não deu para abrir o PDF\n\nConfira a internet e tente de novo.']]);
    expect(doc.listeners.size).toBe(0);
    doc.change('visible');
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it('com a aba à vista, avisa já; fora do navegador, também', () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const alert = jest.fn();
    page.window.alert = alert;
    fakeDocument('visible');
    notifyWhenVisible('Título');
    expect(alert.mock.calls).toEqual([['Título']]);

    jest.replaceProperty(Platform, 'OS', 'ios');
    const native = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    notifyWhenVisible('Título', 'Texto');
    expect(native).toHaveBeenCalledWith('Título', 'Texto');
  });
});
