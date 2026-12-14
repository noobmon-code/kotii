import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { FIRST_LIST_CATALOG, FIRST_LIST_DONE, FIRST_LIST_SAYS, FIRST_LIST_SKIP } from '@/domain/onboarding';
import { useHousehold } from '@/lib/auth';
import { Button, Row } from '@/ui/primitives';
import { space } from '@/ui/theme';

import { InstallSheet, useInstallStep } from './InstallSheet';
import { InviteSheet } from './InviteSheet';
import { NukeSays } from './NukeSays';

/** `fim`: a faixa já saiu da tela, e o último menu ainda desce (no iOS) antes do `onFinish`. */
type Part = 'faixa' | 'convite' | 'instalar' | 'fim';

/**
 * A primeira lista, logo depois de criar a casa (a lista de mercado abre com `primeira=1`, e o catálogo de itens
 * comuns já aberto): uma faixa com o Nuke dizendo o que fazer, "Pronto" (que chama a casa e, no navegador sem o app na
 * tela de início, oferece pôr lá) e "Agora não". No fim a pessoa fica na lista, com o que pôs nela (`onFinish` tira a
 * faixa).
 *
 * `onFinish` desmonta esta parte, e com ela o menu que estiver na tela. No iOS a escolha do menu (o WhatsApp, o menu de
 * compartilhar, copiar) só roda quando ele acaba de descer (ui/ActionSheet): por isso, depois de um menu, a faixa some
 * já (`fim`) e o `onFinish` espera o menu sair (`onClosed`), senão o convite escolhido nunca sairia.
 */
export function FirstListFlow({ onCatalog, onFinish }: { onCatalog: () => void; onFinish: () => void }) {
  const house = useHousehold().data?.household;
  const installs = useInstallStep();
  const [part, setPart] = useState<Part>('faixa');

  return (
    <>
      {part === 'fim' ? null : (
        <View style={styles.banner}>
          <NukeSays line={FIRST_LIST_SAYS} layout="side" size={44} />
          <Row style={styles.actions}>
            <Button title={FIRST_LIST_CATALOG} icon="format-list-bulleted" variant="secondary" compact onPress={onCatalog} />
            {/* "Agora não" e "Pronto" quebram juntos, à direita: sozinho na linha de baixo, o "Pronto" ficava solto. */}
            <Row style={styles.end}>
              <Button title={FIRST_LIST_SKIP} variant="ghost" compact onPress={onFinish} />
              <Button title={FIRST_LIST_DONE} compact onPress={() => (house ? setPart('convite') : onFinish())} />
            </Row>
          </Row>
        </View>
      )}
      {house ? (
        <InviteSheet
          visible={part === 'convite'}
          house={house}
          onClose={() => setPart(installs ? 'instalar' : 'fim')}
          onClosed={installs ? undefined : onFinish}
        />
      ) : null}
      <InstallSheet visible={part === 'instalar'} onClose={() => setPart('fim')} onClosed={onFinish} />
    </>
  );
}

const styles = StyleSheet.create({
  banner: { gap: space.md },
  actions: { flexWrap: 'wrap', alignItems: 'center', rowGap: space.sm },
  end: { marginLeft: 'auto', alignItems: 'center' },
});
