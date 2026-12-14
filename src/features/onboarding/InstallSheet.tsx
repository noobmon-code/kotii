import { INSTALL_ACTION, INSTALL_IOS_OK, INSTALL_IOS_SIGN_IN, INSTALL_IOS_STEPS, INSTALL_SKIP, installSays } from '@/domain/onboarding';
import { useInstallApp } from '@/lib/install';
import { ActionSheet } from '@/ui/ActionSheet';
import { Text } from '@/ui/primitives';

import { NukeSays } from './NukeSays';

/** Se o passo de pôr o Kotii na tela de início vale aqui: no navegador, ainda fora da tela de início. */
export function useInstallStep(): boolean {
  return useInstallApp().mode !== 'hidden';
}

/**
 * Pôr o Kotii na tela de início, no fim do começo, com o Nuke dizendo o porquê: no Android e no computador, "Instalar"
 * num toque (o convite do navegador); no iPhone, o passo a passo do Safari e o aviso de entrar de novo pelo ícone (o
 * app da tela de início não vê a conta aberta no Safari). "Agora não" não esconde o cartão de instalar da Hoje.
 * `onClosed`: como no InviteSheet (ui/ActionSheet).
 */
export function InstallSheet({ visible, onClose, onClosed }: { visible: boolean; onClose: () => void; onClosed?: () => void }) {
  const { mode, install } = useInstallApp();
  if (mode === 'hidden') return null;
  if (mode === 'prompt') {
    return (
      <ActionSheet
        visible={visible}
        actions={[{ label: INSTALL_ACTION, icon: 'download', onPress: () => void install() }]}
        cancelLabel={INSTALL_SKIP}
        onClose={onClose}
        onClosed={onClosed}>
        <NukeSays line={installSays(false)} layout="side" on="sheet" />
      </ActionSheet>
    );
  }
  // No iPhone: o porquê no balão; o passo a passo do Safari e o de entrar pelo ícone, embaixo, na voz do app.
  return (
    <ActionSheet visible={visible} actions={[]} cancelLabel={INSTALL_IOS_OK} onClose={onClose} onClosed={onClosed}>
      <NukeSays line={installSays(true)} layout="side" on="sheet" />
      <Text variant="body">{INSTALL_IOS_STEPS}</Text>
      <Text variant="body">{INSTALL_IOS_SIGN_IN}</Text>
    </ActionSheet>
  );
}
