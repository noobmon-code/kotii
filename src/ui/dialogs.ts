import { Alert, Platform } from 'react-native';

// Alert do React Native não aparece na web; lá usamos os diálogos do navegador.

export function notify(title: string, message?: string) {
  if (Platform.OS === 'web') window.alert(message ? `${title}\n\n${message}` : title);
  else Alert.alert(title, message);
}

/**
 * No navegador, o aviso só aparece com a aba do Kotii à vista: um alert pedido por uma aba escondida (atrás da aba
 * que ela mesma abriu, como a do PDF) fica esperando sem ninguém ver, e a pessoa segue olhando a outra aba. Escondida,
 * a aba avisa quando voltar a aparecer. Fora do navegador, avisa já.
 */
export function notifyWhenVisible(title: string, message?: string) {
  if (Platform.OS !== 'web' || typeof document === 'undefined' || document.visibilityState !== 'hidden') {
    notify(title, message);
    return;
  }
  const show = () => {
    if (document.visibilityState === 'hidden') return;
    document.removeEventListener('visibilitychange', show);
    notify(title, message);
  };
  document.addEventListener('visibilitychange', show);
}

/**
 * Roda no quadro seguinte ao que o React acabou de desenhar e, na web, só depois de esse quadro ser pintado: o
 * alert e o confirm do navegador travam a página como ela estava pintada, e o navegador pode ainda não ter pintado
 * o que o React acabou de desenhar (a tela de antes continuaria na frente do aviso).
 */
export function afterPaint(run: () => void) {
  requestAnimationFrame(() => {
    if (Platform.OS === 'web') setTimeout(run, 0);
    else run();
  });
}

/** O aviso que fala do que a tela mostra, chamado depois de o React desenhá-la (ver afterPaint). */
export function notifyAfterPaint(title: string, message?: string) {
  afterPaint(() => notify(title, message));
}

export function confirmAction(
  title: string,
  message: string,
  confirmLabel: string,
  onConfirm: () => void,
  destructive = true,
) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancelar', style: 'cancel' },
    { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: onConfirm },
  ]);
}

/** Pergunta sim/não; resolve true para `yesLabel`. */
export function askYesNo(title: string, message: string, yesLabel: string, noLabel: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: noLabel, style: 'cancel', onPress: () => resolve(false) },
        { text: yesLabel, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
