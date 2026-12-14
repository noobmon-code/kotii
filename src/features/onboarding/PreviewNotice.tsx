import { StyleSheet } from 'react-native';

import { Card, Icon, Row, Text } from '@/ui/primitives';

// O topo de cada passo do começo é o Nuke falando (NukeSays). Aqui fica o aviso da prévia, que é da voz do app.

/** O aviso da prévia, em cima de cada passo: o que é de mentira e o que é de verdade. */
export function PreviewNotice({ text }: { text: string }) {
  return (
    <Card>
      <Row style={styles.top}>
        <Icon name="eye-outline" color="primary" />
        <Text variant="small" style={styles.flex}>
          {text}
        </Text>
      </Row>
    </Card>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: 'flex-start' },
  flex: { flex: 1 },
});
