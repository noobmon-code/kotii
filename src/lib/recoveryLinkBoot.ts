// Roda antes de o expo-router carregar (ver index.js, na raiz). O router guarda o endereço da página
// assim que o módulo dele é avaliado e, mais tarde, regrava a barra de endereço com o fragmento que
// viu: se os tokens do link de recuperação ainda estivessem lá, voltariam. Por isso o endereço é lido
// e limpo aqui, e o que foi lido fica na memória para lib/auth (nada em `window`).
// No celular não há endereço nem histórico: não faz nada.

import { LINK_REJECTED, parseRecoveryLink, type CapturedLink } from './recoveryLink';

/** Só o que este módulo usa da janela. */
interface BootWindow {
  location?: { href?: string; reload?: () => void };
  history?: { state: unknown; replaceState?: (state: unknown, unused: string, url: string) => void };
  addEventListener?: (type: 'hashchange', listener: () => void) => void;
}

/** Lê o link do endereço e o limpa. Sem endereço ou histórico (celular), ou sem link, null. */
export function captureRecoveryLink(win: BootWindow | undefined): CapturedLink | null {
  try {
    const href = win?.location?.href;
    const history = win?.history;
    if (!href || typeof history?.replaceState !== 'function') return null;
    const link = parseRecoveryLink(href);
    if (!link) return null;
    try {
      history.replaceState(history.state, '', link.cleanUrl);
    } catch {
      // Não estabelece uma sessão deixando os tokens no endereço.
      return { error: LINK_REJECTED };
    }
    if (link.tokens) return { tokens: link.tokens };
    if (link.error) return { error: link.error };
    // A sessão de outro link de e-mail (a confirmação do cadastro): saiu do endereço; lib/auth a encerra.
    return link.discard ? { discard: link.discard } : null;
  } catch {
    return null;
  }
}

/**
 * O link colado numa aba em que o app já está aberto só troca o fragmento: a página não recarrega, e
 * o router regravaria os tokens no endereço. Recarrega, e o link passa pelo caminho de sempre (acima).
 * Não entra em laço: limpar o endereço (replaceState) não dispara este evento.
 */
export function watchRecoveryLink(win: BootWindow | undefined): void {
  try {
    const location = win?.location;
    if (typeof win?.addEventListener !== 'function' || typeof location?.reload !== 'function') return;
    win.addEventListener('hashchange', () => {
      try {
        if (location.href && parseRecoveryLink(location.href)) location.reload?.();
      } catch {
        // Endereço que não dá para ler não é o link.
      }
    });
  } catch {
    // Sem como ouvir (celular): nada a fazer.
  }
}

const page = typeof window !== 'undefined' ? window : undefined;
let captured = captureRecoveryLink(page);
watchRecoveryLink(page);

/** O link que o endereço trazia quando o app abriu. Entrega uma vez: os tokens não ficam guardados aqui. */
export function takeRecoveryLink(): CapturedLink | null {
  const link = captured;
  captured = null;
  return link;
}
