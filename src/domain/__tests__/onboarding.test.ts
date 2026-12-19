import { describe, expect, it } from '@jest/globals';

import * as onboarding from '../onboarding';
import {
  CHOICE_INVITE,
  CHOICE_SAYS,
  CODE_HINT,
  codeSays,
  confirmEmailSays,
  FIRST_LIST_SAYS,
  HOUSE_SAYS,
  INSTALL_IOS_WHY,
  INVITE_CODE_LENGTH,
  installSays,
  INVITE_COPY_FAILED,
  INVITE_SAYS,
  inviteCodeFrom,
  inviteLink,
  inviteMessage,
  isInviteCode,
  joinedSays,
  JOINED_WRONG,
  NAME_SAYS,
  NUKE_TALK_MAX_MS,
  NUKE_TALK_MIN_MS,
  NUKE_TALK_MS_PER_CHAR,
  nukeTalkMs,
  type NukeLine,
  PENDING_INVITE_DAYS,
  pendingInviteValid,
  readDisplayName,
  readHouseName,
  readInviteCode,
  resendLabel,
  SIGN_IN_SAYS,
  SIGN_UP_SAYS,
  spokenText,
  typedInviteCode,
  welcomeLines,
  welcomeSays,
} from '../onboarding';
import { PROFILE_NAME_MAX } from '../profile';

/** Todos os textos fixos do começo (as constantes e os campos dos objetos de texto). */
function fixedTexts(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (value && typeof value === 'object') return Object.values(value).flatMap(fixedTexts);
  return [];
}

describe('as boas-vindas', () => {
  it('três linhas, com as artes dos atalhos da Hoje', () => {
    expect(welcomeLines(true).map((line) => line.art)).toEqual(['carrinho', 'camera', 'tarefa']);
  });

  it('as contas só entram com Finanças', () => {
    expect(welcomeLines(true)[2].text).toContain('contas');
    expect(welcomeLines(false)[2].text).not.toContain('contas');
    expect(welcomeLines(false)[2].text).toContain('agenda');
  });
});

describe('onde as coisas ficam', () => {
  it('a área chama "Configurações", como no resto do app e na barra lateral do computador ("Ajustes" é só a pílula do celular)', () => {
    const texts = Object.values(onboarding).flatMap(fixedTexts);
    expect(texts.filter((text) => text.includes('Ajustes'))).toEqual([]);
    expect(CODE_HINT).toContain('Configurações → Convidar');
    expect(INVITE_COPY_FAILED).toContain('Configurações → Convidar');
    expect(JOINED_WRONG).toContain('Configurações → Conta');
  });
});

describe('o código do convite', () => {
  it('8 letras e números desde 19/12/2026 (eram 6: o chute ficou mil vezes mais difícil)', () => {
    expect(INVITE_CODE_LENGTH).toBe(8);
    expect(CHOICE_INVITE.subtitle).toContain(`${INVITE_CODE_LENGTH} letras`);
  });

  it('digitado: maiúsculas, sem espaço nem traço, até 8', () => {
    expect(typedInviteCode('abcd 2345')).toBe('ABCD2345');
    expect(typedInviteCode('abcd-2345-xyz')).toBe('ABCD2345');
  });

  it('só as letras do banco (sem 0, O, 1, I), e as 8', () => {
    expect(isInviteCode('ABCD2345')).toBe(true);
    expect(isInviteCode('ABCD2045')).toBe(false);
    expect(isInviteCode('ABCI2345')).toBe(false);
    expect(isInviteCode('ABCD234')).toBe(false);
    // O código de 6 de antes não vale mais (o banco trocou todos).
    expect(isInviteCode('ABC234')).toBe(false);
  });

  it('readInviteCode diz o que falta ou o que está errado', () => {
    expect(readInviteCode('abcd2345')).toEqual({ ok: true, value: 'ABCD2345' });
    expect(readInviteCode('abc234')).toMatchObject({ ok: false, title: 'Código incompleto', message: 'O código de convite tem 8 letras e números.' });
    expect(readInviteCode('abcd0234')).toMatchObject({ ok: false, title: 'Confira o código' });
  });

  it('acha o código no link, na mensagem ou sozinho', () => {
    expect(inviteCodeFrom('Entre na nossa casa: https://kotii.app/convite/abcd2345 (ou use o código ABCD2345).')).toBe('ABCD2345');
    expect(inviteCodeFrom('Entre na nossa casa "Casa" no Kotii com o código XYZW7892.')).toBe('XYZW7892');
    expect(inviteCodeFrom('  xyzw 7892 ')).toBe('XYZW7892');
    expect(inviteCodeFrom('Código: KM2P9QRS')).toBe('KM2P9QRS');
  });

  it('não inventa código de um texto qualquer', () => {
    expect(inviteCodeFrom('Compra pão e leite, por favor')).toBeNull();
    expect(inviteCodeFrom('')).toBeNull();
    // Oito letras que o banco nunca gera.
    expect(inviteCodeFrom('código OI0101OI')).toBeNull();
    expect(inviteCodeFrom('https://kotii.app/convite/ABCD23456')).toBeNull();
    // O link de um convite de antes (6 letras) não tem código que sirva.
    expect(inviteCodeFrom('https://kotii.app/convite/ABC234')).toBeNull();
  });
});

describe('a mensagem do convite', () => {
  it('no navegador, com o link do site e o código', () => {
    expect(inviteLink('https://kotii.app/', 'ABC234')).toBe('https://kotii.app/convite/ABC234');
    const message = inviteMessage('Casa da Ana', 'ABC234', 'https://kotii.app');
    expect(message).toContain('https://kotii.app/convite/ABC234');
    expect(message).toContain('código ABC234');
    expect(message).toContain('"Casa da Ana"');
    // Você, como o resto do app (e como a mensagem sem o link): "Entre … use", nunca "Entra … use".
    expect(message).toBe('Entre na nossa casa "Casa da Ana" no Kotii: https://kotii.app/convite/ABC234 (ou use o código ABC234).');
  });

  it('sem o endereço do site, só o código (como antes)', () => {
    expect(inviteMessage('Casa da Ana', 'ABC234', null)).toBe('Entre na nossa casa "Casa da Ana" no Kotii com o código ABC234.');
  });

  it('o código da mensagem é o que inviteCodeFrom acha nela', () => {
    expect(inviteCodeFrom(inviteMessage('Casa', 'KM2P9QRS', 'https://kotii.app'))).toBe('KM2P9QRS');
    expect(inviteCodeFrom(inviteMessage('Casa', 'KM2P9QRS', null))).toBe('KM2P9QRS');
  });
});

describe('o código guardado de um link', () => {
  const now = Date.parse('2026-11-15T12:00:00Z');
  const day = 24 * 60 * 60 * 1000;

  it(`vale por ${PENDING_INVITE_DAYS} dias`, () => {
    expect(pendingInviteValid(now - day, now)).toBe(true);
    expect(pendingInviteValid(now - PENDING_INVITE_DAYS * day + 1, now)).toBe(true);
    expect(pendingInviteValid(now - PENDING_INVITE_DAYS * day, now)).toBe(false);
  });

  it('uma data no futuro (relógio mexido) ou estragada não vale', () => {
    expect(pendingInviteValid(now + day, now)).toBe(false);
    expect(pendingInviteValid(Number.NaN, now)).toBe(false);
  });
});

describe('os campos', () => {
  it('o nome: sem os espaços das pontas, de 1 a 60 letras', () => {
    expect(readDisplayName('  Ana  ')).toEqual({ ok: true, value: 'Ana' });
    expect(readDisplayName('   ').ok).toBe(false);
    expect(readDisplayName('a'.repeat(PROFILE_NAME_MAX)).ok).toBe(true);
    expect(readDisplayName('a'.repeat(PROFILE_NAME_MAX + 1)).ok).toBe(false);
  });

  it('o nome da casa não fica vazio', () => {
    expect(readHouseName(' Casa da Ana ')).toEqual({ ok: true, value: 'Casa da Ana' });
    expect(readHouseName('  ').ok).toBe(false);
  });

  it('reenviar mostra a espera', () => {
    expect(resendLabel(0)).toBe('Reenviar o e-mail');
    expect(resendLabel(12)).toBe('Reenviar o e-mail em 12 s');
  });
});

describe('a fala do Nuke', () => {
  it('cresce com o tamanho da fala, entre o mínimo e o máximo', () => {
    expect(nukeTalkMs('Oi.', false)).toBe(NUKE_TALK_MIN_MS);
    const medium = 'a'.repeat(50);
    expect(nukeTalkMs(medium, false)).toBe(50 * NUKE_TALK_MS_PER_CHAR);
    expect(nukeTalkMs('a'.repeat(60), false)).toBeGreaterThan(nukeTalkMs(medium, false));
    expect(nukeTalkMs('a'.repeat(500), false)).toBe(NUKE_TALK_MAX_MS);
  });

  it('com "reduzir movimento" (ou ainda sem saber), sem texto ou só com espaços, não fala', () => {
    expect(nukeTalkMs('Oi, eu sou o Nuke.', true)).toBe(0);
    expect(nukeTalkMs('', false)).toBe(0);
    expect(nukeTalkMs('   \n ', false)).toBe(0);
  });

  it('conta letras, não espaços repetidos nem pedaços de um caractere', () => {
    expect(nukeTalkMs(`${'a'.repeat(40)}     ${'b'.repeat(40)}`, false)).toBe(81 * NUKE_TALK_MS_PER_CHAR);
    expect(nukeTalkMs('ã'.normalize('NFC').repeat(40), false)).toBe(40 * NUKE_TALK_MS_PER_CHAR);
  });

  it('a fala é a frase principal e a seguinte, numa linha', () => {
    expect(spokenText({ title: ' Oi,  eu sou o Nuke. ', text: 'Eu ajudo.\n' })).toBe('Oi, eu sou o Nuke. Eu ajudo.');
    expect(spokenText({ text: 'Só o texto.' })).toBe('Só o texto.');
    expect(spokenText({ title: '  ', text: 'Sem título.' })).toBe('Sem título.');
    expect(spokenText({})).toBe('');
  });
});

describe('o que o Nuke diz em cada passo', () => {
  const lines: Record<string, NukeLine> = {
    boasVindas: welcomeSays(false),
    convidado: welcomeSays(true),
    criarConta: SIGN_UP_SAYS,
    entrar: SIGN_IN_SAYS,
    confirmar: confirmEmailSays('ana@exemplo.com'),
    nome: NAME_SAYS,
    escolha: CHOICE_SAYS,
    casa: HOUSE_SAYS,
    codigo: codeSays(false),
    codigoErrado: codeSays(true),
    entrou: joinedSays('Casa da Ana'),
    primeiraLista: FIRST_LIST_SAYS,
    convite: INVITE_SAYS,
    telaDeInicio: installSays(false),
    telaDeInicioIphone: installSays(true),
  };

  it('cada um tem o que dizer e termina num humor do passo ("talk" é só enquanto fala)', () => {
    for (const [step, line] of Object.entries(lines)) {
      expect([step, spokenText(line).length > 0]).toEqual([step, true]);
      expect([step, line.mood]).not.toEqual([step, 'talk']);
    }
  });

  it('sem emoji e com poucos pontos de exclamação', () => {
    for (const [step, line] of Object.entries(lines)) {
      const spoken = spokenText(line);
      expect([step, /\p{Extended_Pictographic}/u.test(spoken)]).toEqual([step, false]);
      expect([step, (spoken.match(/!/g) ?? []).length <= 1]).toEqual([step, true]);
    }
  });

  it('ele se apresenta só nas boas-vindas', () => {
    const introduces = Object.entries(lines)
      .filter(([, line]) => /eu sou o Nuke/i.test(spokenText(line)))
      .map(([step]) => step);
    expect(introduces).toEqual(['boasVindas', 'convidado']);
  });

  it('nada do que os textos de antes diziam se perde', () => {
    expect(spokenText(lines.boasVindas)).toContain('casa em ordem, sem esforço');
    expect(spokenText(lines.convidado)).toContain('convite');
    expect(spokenText(lines.convidado)).toContain('o código do convite já vem preenchido');
    const confirm = spokenText(lines.confirmar);
    for (const fact of ['ana@exemplo.com', 'link de confirmação', 'entrar com o e-mail e a senha', 'alguns minutos', 'spam']) {
      expect([fact, confirm.includes(fact)]).toEqual([fact, true]);
    }
    expect(spokenText(lines.nome)).toContain('outros moradores');
    expect(spokenText(lines.codigo)).toContain('Configurações → Convidar');
    expect(spokenText(lines.entrou)).toContain('"Casa da Ana"');
    expect(spokenText(lines.entrou)).toContain('listas, as tarefas, a saúde');
    expect(spokenText(lines.primeiraLista)).toContain('Quem você chamar vai ver e marcar na hora');
    expect(spokenText(lines.telaDeInicio)).toContain('tela cheia');
    expect(spokenText(lines.telaDeInicio)).toContain('internet fraca');
    expect(lines.telaDeInicioIphone.text).toBe(INSTALL_IOS_WHY);
  });

  it('humores: alegre ao se apresentar e ao entrar na casa, pensando na escolha e no e-mail, "ops" depois de um código errado', () => {
    expect(lines.boasVindas.mood).toBe('joy');
    expect(lines.convidado.mood).toBe('joy');
    expect(lines.entrar.mood).toBe('joy');
    expect(lines.entrou.mood).toBe('joy');
    expect(lines.escolha.mood).toBe('think');
    expect(lines.confirmar.mood).toBe('think');
    expect(lines.codigo.mood).toBe('idle');
    expect(lines.codigoErrado.mood).toBe('oops');
  });
});
