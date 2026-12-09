import { afterEach, describe, expect, it, jest } from '@jest/globals';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { openDocument, openExternal } from '../openLink';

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
