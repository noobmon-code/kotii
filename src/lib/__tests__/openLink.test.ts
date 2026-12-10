import { afterEach, describe, expect, it, jest } from '@jest/globals';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { openDocument, openDocumentTab, openExternal } from '../openLink';

jest.mock('expo-linking', () => ({ openURL: jest.fn() }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));

const openURL = jest.mocked(Linking.openURL);
const webWindow = globalThis as unknown as { window: { open?: (...args: unknown[]) => unknown } };

afterEach(() => {
  jest.restoreAllMocks();
  openURL.mockReset();
  jest.mocked(WebBrowser.openBrowserAsync).mockReset();
  delete webWindow.window.open;
});

describe('abrir o WhatsApp ou o discador', () => {
  it('no celular, entrega o link ao sistema', async () => {
    openURL.mockResolvedValue(true);
    expect(await openExternal('https://wa.me/5511987654321')).toBe(true);
    expect(await openExternal('tel:+5511987654321')).toBe(true);
    expect(openURL.mock.calls).toEqual([['https://wa.me/5511987654321'], ['tel:+5511987654321']]);
  });

  it('ninguém abre o link (aparelho que não liga): devolve false, sem estourar', async () => {
    openURL.mockRejectedValue(new Error('Unable to open URL: tel:+5511987654321'));
    expect(await openExternal('tel:+5511987654321')).toBe(false);
  });

  it('no navegador, o WhatsApp abre em outra aba (o Kotii continua na dele) e a ligação segue pelo sistema', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const open = jest.fn();
    webWindow.window.open = open;
    openURL.mockResolvedValue(true);
    expect(await openExternal('https://wa.me/5511987654321')).toBe(true);
    expect(open.mock.calls).toEqual([['https://wa.me/5511987654321', '_blank', 'noopener,noreferrer']]);
    expect(openURL).not.toHaveBeenCalled();
    expect(await openExternal('tel:+5511987654321')).toBe(true);
    expect(openURL.mock.calls).toEqual([['tel:+5511987654321']]);
  });

  it('no navegador, o e-mail pronto também abre em outra aba: com o Gmail cuidando do mailto, ele não toma a aba do Kotii', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const open = jest.fn();
    webWindow.window.open = open;
    const url = 'mailto:ana@exemplo.com?subject=Oi';
    expect(await openExternal(url)).toBe(true);
    expect(open.mock.calls).toEqual([[url, '_blank', 'noopener,noreferrer']]);
    expect(openURL).not.toHaveBeenCalled();
  });
});

describe('abrir o PDF de um exame', () => {
  const url = 'https://projeto.supabase.co/storage/v1/object/sign/health/h1/123-abc.pdf?token=t';

  it('no navegador, em outra aba, que mostra o PDF', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const open = jest.fn();
    webWindow.window.open = open;
    expect(await openDocument(url)).toBe(true);
    expect(open.mock.calls).toEqual([[url, '_blank', 'noopener,noreferrer']]);
    expect(WebBrowser.openBrowserAsync).not.toHaveBeenCalled();
  });

  it('no navegador, a aba abre vazia no toque (sem noopener, para ver se foi bloqueada), sem o caminho de volta, e vai ao PDF', () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const replace = jest.fn();
    const close = jest.fn();
    const opened = { opener: 'kotii' as unknown, location: { replace }, close };
    const open = jest.fn(() => opened);
    webWindow.window.open = open;
    const tab = openDocumentTab()!;
    expect(open.mock.calls).toEqual([['', '_blank']]);
    expect(opened.opener).toBeNull();
    expect(tab.show(url)).toBe(true);
    expect(replace).toHaveBeenCalledWith(url);
    tab.close();
    expect(close).toHaveBeenCalled();
  });

  it('a aba bloqueada pelo navegador é null; a que não deu para levar ao PDF é fechada; fora do navegador, nada abre', () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    webWindow.window.open = jest.fn(() => null);
    expect(openDocumentTab()).toBeNull();
    const close = jest.fn();
    const opened = {
      opener: null,
      location: {
        replace: () => {
          throw new Error('bloqueado');
        },
      },
      close,
    };
    webWindow.window.open = jest.fn(() => opened);
    expect(openDocumentTab()!.show(url)).toBe(false);
    expect(close).toHaveBeenCalled();
    jest.replaceProperty(Platform, 'OS', 'ios');
    const open = jest.fn();
    webWindow.window.open = open;
    expect(openDocumentTab()).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('no aparelho, no navegador dentro do app; se ele falhar, pelo sistema', async () => {
    jest.mocked(WebBrowser.openBrowserAsync).mockResolvedValueOnce({ type: 'dismiss' } as never);
    expect(await openDocument(url)).toBe(true);
    expect(jest.mocked(WebBrowser.openBrowserAsync).mock.calls).toEqual([[url]]);
    expect(openURL).not.toHaveBeenCalled();
    jest.mocked(WebBrowser.openBrowserAsync).mockRejectedValueOnce(new Error('no browser'));
    openURL.mockResolvedValue(true);
    expect(await openDocument(url)).toBe(true);
    expect(openURL.mock.calls).toEqual([[url]]);
  });
});
