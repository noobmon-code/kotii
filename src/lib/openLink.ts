// Abre um link fora do app: a conversa no WhatsApp (https://wa.me/…), o
// discador do telefone (tel:…), um e-mail pronto (mailto:…) ou um arquivo
// guardado (o PDF de um exame).

import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

/**
 * Abre o link com o app que cuida dele e devolve false se não deu (aparelho
 * que não faz ligação, por exemplo). Sem `canOpenURL` antes: para `tel:` ele
 * só responde com o esquema declarado no iOS (LSApplicationQueriesSchemes) e
 * a consulta no manifesto do Android; o `openURL` já rejeita quando ninguém
 * abre o link.
 *
 * No navegador, o `openURL` do expo-linking troca o endereço da própria aba:
 * o Kotii sairia da tela para dar lugar ao WhatsApp. Por isso o link https
 * abre em outra aba, e o `mailto:` também (com um serviço de e-mail da web,
 * como o Gmail, cuidando do mailto, o e-mail tomaria a aba do app); o `tel:`
 * segue pelo `openURL`, que só chama o discador.
 */
export async function openExternal(url: string): Promise<boolean> {
  try {
    if (Platform.OS === 'web' && /^(https?|mailto):/i.test(url)) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return true;
    }
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}

/** Uma aba aberta no toque, à espera da URL do arquivo (só no navegador). */
export interface DocumentTab {
  /** Leva a aba ao arquivo; false se não deu (e a aba é fechada). */
  show(url: string): boolean;
  /** Fecha a aba que ficou sem arquivo. */
  close(): void;
}

/**
 * No navegador, abre a aba do arquivo, ainda vazia, no próprio toque. A URL assinada pode precisar ser buscada antes, e
 * uma aba aberta depois dessa espera já não conta como pedida pelo toque: o navegador a bloqueia como janela não pedida.
 * Aberta sem `noopener` (com ele, o `window.open` devolve null também quando abre), a aba bloqueada aparece como null;
 * o `opener` é cortado em seguida, antes de a aba ir ao arquivo. Fora do navegador, ou com a aba bloqueada, null.
 */
export function openDocumentTab(): DocumentTab | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  let tab: Window | null;
  try {
    tab = window.open('', '_blank');
  } catch {
    tab = null;
  }
  if (!tab) return null;
  const opened = tab;
  try {
    opened.opener = null;
  } catch {
    // Só corta o caminho de volta ao Kotii; a aba abre do mesmo jeito.
  }
  const close = () => {
    try {
      opened.close();
    } catch {
      // Já fechada.
    }
  };
  return {
    show(url) {
      try {
        opened.location.replace(url);
        return true;
      } catch {
        close();
        return false;
      }
    },
    close,
  };
}

/**
 * Abre um arquivo guardado (o PDF de um exame, pela URL assinada): no
 * navegador, em outra aba, que mostra o PDF; no aparelho, no navegador dentro
 * do app (no iPhone ele mostra o PDF; no Android, o Chrome costuma baixar e
 * oferecer o leitor de PDF). Devolve false se não deu.
 */
export async function openDocument(url: string): Promise<boolean> {
  if (Platform.OS === 'web') return openExternal(url);
  try {
    await WebBrowser.openBrowserAsync(url);
    return true;
  } catch {
    return openExternal(url);
  }
}
