import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { WELCOME_CREATE, WELCOME_SIGN_IN, welcomeLines, welcomeSays } from '@/domain/onboarding';
import { TERMS_TITLE } from '@/domain/terms';
import { FEATURES } from '@/lib/features';
import { Logo } from '@/ui/art';
import { IconArt } from '@/ui/iconArt';
import { Button, Card, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/theme';

import { NukeSays } from './NukeSays';

/**
 * As boas-vindas de quem nunca entrou neste aparelho: a marca, o Nuke se apresentando (a única vez), o que o Kotii faz
 * em três linhas com as artes dos atalhos da Hoje (na voz do app) e as duas portas (criar a conta ou entrar). Quem
 * chegou por um link de convite ouve do Nuke que há um convite e que o código já vem preenchido. Não pede nada.
 */
export function WelcomeStep({ invited, onCreate, onSignIn }: { invited: boolean; onCreate: () => void; onSignIn: () => void }) {
  return (
    <View style={styles.step}>
      <NukeSays line={welcomeSays(invited)} size={112} top={<Logo size={32} />} />
      <Card style={styles.lines}>
        {welcomeLines(FEATURES.finance).map((line) => (
          <Row key={line.art} style={styles.line}>
            <IconArt name={line.art} scale={0.85} />
            <Text variant="body" style={styles.flex}>
              {line.text}
            </Text>
          </Row>
        ))}
      </Card>
      <Button title={WELCOME_CREATE} onPress={onCreate} />
      <Button title={WELCOME_SIGN_IN} variant="secondary" onPress={onSignIn} />
      <Button title={TERMS_TITLE} variant="ghost" compact onPress={() => router.push('/termos')} />
    </View>
  );
}

const styles = StyleSheet.create({
  step: { gap: space.lg },
  lines: { gap: space.md },
  line: { gap: space.md },
  flex: { flex: 1 },
});
