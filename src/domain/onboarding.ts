// O começo de quem chega (o onboarding): as boas-vindas, criar a conta, o nome, a casa (criar ou entrar com o
// convite), a primeira lista, chamar a casa e pôr o Kotii na tela de início. Aqui ficam os textos e as regras
// puras; as telas ficam em src/features/onboarding. Entrar com o código é direto, como sempre foi (sem aceite de
// ninguém: a pessoa ficaria parada esperando), e antes de entrar nada da casa aparece (nem o nome, nem quem mora
// nela): decisões do dono.
//
// O Nuke é o personagem do começo: o topo de cada passo é ele falando, num balão (features/onboarding/NukeSays),
// em primeira pessoa, curto e sem tatibitate. Ele se apresenta uma vez, nas boas-vindas. Fica na voz do app (fora do
// balão) o que é da tela: rótulos, botões, dicas embaixo dos campos, avisos e erros, as três linhas das boas-vindas e
// o aviso da prévia.

import { cleanName, PROFILE_MESSAGES, PROFILE_NAME_MAX } from './profile';

/**
 * Os humores do Nuke (os de ui/NukeLive, repetidos aqui porque o domínio não importa a tela; o NukeSays só aceita
 * humores que o desenho tem).
 */
export type NukeMoodName = 'idle' | 'joy' | 'think' | 'talk' | 'wow' | 'sleep' | 'oops';

/**
 * O que o Nuke diz num lugar do começo: a frase principal (`title`, que no topo de um passo é o cabeçalho da tela), a
 * que vem depois (`text`) e o humor em que ele fica quando termina de falar.
 */
export interface NukeLine {
  title?: string;
  text?: string;
  mood: NukeMoodName;
}

/** O tempo mínimo e o máximo da fala, e quanto cada letra soma: uma frase curta ainda dá umas sílabas. */
export const NUKE_TALK_MIN_MS = 1000;
export const NUKE_TALK_MAX_MS = 3200;
export const NUKE_TALK_MS_PER_CHAR = 32;

/** O que ele diz, numa linha só (a frase principal e a seguinte), como a fala conta. */
export function spokenText(line: Pick<NukeLine, 'title' | 'text'>): string {
  return [line.title, line.text]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Quanto tempo o Nuke fica falando (o humor 'talk') quando uma fala aparece ou muda, antes de ir para o humor do
 * passo: cresce com o tamanho da fala, entre o mínimo e o máximo. Com "reduzir movimento" no aparelho (ou enquanto
 * isso não foi lido), não há fala: ele fica parado no humor do passo. Sem texto, também não.
 */
export function nukeTalkMs(spoken: string, reduceMotion: boolean): number {
  if (reduceMotion) return 0;
  const letters = [...spoken.replace(/\s+/g, ' ').trim()].length;
  if (letters === 0) return 0;
  return Math.min(NUKE_TALK_MAX_MS, Math.max(NUKE_TALK_MIN_MS, Math.round(letters * NUKE_TALK_MS_PER_CHAR)));
}

/** As boas-vindas, para quem nunca entrou neste aparelho: o Nuke se apresenta (a única vez). */
export const WELCOME_TITLE = 'Oi, eu sou o Nuke.';
export const WELCOME_TEXT = 'Eu ajudo a deixar a casa em ordem, sem esforço.';

/** A arte de vidro de cada linha das boas-vindas: as mesmas dos atalhos da Hoje (src/ui/iconArt). */
export type WelcomeArt = 'carrinho' | 'camera' | 'tarefa';

/** As três linhas do que o Kotii faz. As contas são de Finanças: sem ela, a linha não as promete. */
export function welcomeLines(finance: boolean): { art: WelcomeArt; text: string }[] {
  return [
    { art: 'carrinho', text: 'Uma lista de mercado que a casa toda vê e marca na hora.' },
    { art: 'camera', text: 'Escaneie a nota: o Kotii guarda os preços e o que entrou na despensa.' },
    {
      art: 'tarefa',
      text: finance
        ? 'Tarefas, contas e saúde da família, com aviso no celular.'
        : 'Tarefas, agenda e saúde da família, com aviso no celular.',
    },
  ];
}

export const WELCOME_CREATE = 'Criar conta';
export const WELCOME_SIGN_IN = 'Já tenho conta';

/** As boas-vindas de quem chegou pelo link de um convite. */
export const INVITED_TITLE = 'Oi! Você recebeu um convite para uma casa no Kotii.';
export const INVITED_TEXT = 'Eu sou o Nuke. Crie sua conta, ou entre, e o código do convite já vem preenchido.';

/** O que o Nuke diz nas boas-vindas (com o convite, quando a pessoa chegou por um link). */
export function welcomeSays(invited: boolean): NukeLine {
  return invited ? { title: INVITED_TITLE, text: INVITED_TEXT, mood: 'joy' } : { title: WELCOME_TITLE, text: WELCOME_TEXT, mood: 'joy' };
}

/** Os botões de criar a conta e de entrar (e o seletor da tela de antes). */
export const SIGN_UP_TITLE = 'Criar conta';
export const SIGN_IN_TITLE = 'Entrar';
/** O Nuke no formulário da conta: criar, ou entrar de novo. */
export const SIGN_UP_SAYS: NukeLine = { title: 'Vamos criar a sua conta.', text: 'Só preciso de um e-mail e de uma senha.', mood: 'idle' };
export const SIGN_IN_SAYS: NukeLine = { title: 'Que bom te ver de novo.', text: 'Entre com o e-mail e a senha da sua conta.', mood: 'joy' };
/** O tamanho mínimo da senha, à vista antes do erro (o Supabase recusa menos de 6). */
export const PASSWORD_MIN = 6;
export const PASSWORD_HINT = `Pelo menos ${PASSWORD_MIN} caracteres.`;
export const SHOW_PASSWORD = 'Mostrar a senha';
export const HIDE_PASSWORD = 'Esconder a senha';
export const SWITCH_TO_SIGN_UP = 'Ainda não tenho conta';

/**
 * Criou a conta e o Supabase pede a confirmação do e-mail (por link: o e-mail ainda não traz código). O título é o dos
 * avisos de reenviar (na voz do app); no topo do passo, quem fala é o Nuke.
 */
export const CONFIRM_EMAIL_TITLE = 'Confirme seu e-mail';
/** Sem "e-mail" no fim da frase: numa tela estreita o navegador quebraria a linha no hífen ("e-" / "mail"). */
export const CONFIRM_EMAIL_HEADING = 'Agora, confira a sua caixa de entrada.';
export function confirmEmailText(email: string): string {
  return `Mandei um link de confirmação para ${email}. Abra o link e depois volte aqui para entrar com o e-mail e a senha. Se não chegar em alguns minutos, olhe o spam.`;
}
export function confirmEmailSays(email: string): NukeLine {
  return { title: CONFIRM_EMAIL_HEADING, text: confirmEmailText(email), mood: 'think' };
}
export const CONFIRM_EMAIL_DONE = 'Já confirmei, entrar';
export const CONFIRM_EMAIL_RESEND = 'Reenviar o e-mail';
export const CONFIRM_EMAIL_CHANGE = 'Usar outro e-mail';
export const CONFIRM_EMAIL_RESENT = 'Mandamos de novo. Use o link do e-mail mais recente.';
/** Pedido cedo demais: o Supabase não mandou outro, e o link do e-mail anterior continua valendo. */
export const CONFIRM_EMAIL_NOT_YET =
  'Ainda não deu para mandar outro. O link do e-mail que já mandamos continua valendo; o botão mostra quando dá para pedir de novo.';
/** O Supabase só manda outro e-mail para o mesmo endereço depois disso. */
export const RESEND_SECONDS = 60;
export function resendLabel(waitSeconds: number): string {
  return waitSeconds > 0 ? `${CONFIRM_EMAIL_RESEND} em ${waitSeconds} s` : CONFIRM_EMAIL_RESEND;
}

export const NAME_TITLE = 'Como a casa vai te chamar?';
export const NAME_HINT = 'É o nome que eu mostro para os outros moradores nas listas e nas tarefas.';
export const NAME_SAYS: NukeLine = { title: NAME_TITLE, text: NAME_HINT, mood: 'idle' };

export const CHOICE_TITLE = 'Alguém da sua casa já usa o Kotii?';
export const CHOICE_TEXT = 'Se já usa, é melhor entrar na mesma casa do que começar outra.';
export const CHOICE_SAYS: NukeLine = { title: CHOICE_TITLE, text: CHOICE_TEXT, mood: 'think' };
export const CHOICE_NEW = { title: 'Não, vou começar a casa', subtitle: 'Você cria a casa e depois chama quem mora com você.' } as const;
export const CHOICE_INVITE = { title: 'Sim, tenho um convite', subtitle: 'Use o link ou o código de 8 letras e números que te mandaram.' } as const;

/** O título do aviso de nome vazio (na voz do app); no topo do passo, quem pergunta é o Nuke. */
export const HOUSE_TITLE = 'Dê um nome para a casa';
export const HOUSE_SAYS: NukeLine = {
  title: 'Que nome vamos dar para a casa?',
  text: 'É o nome que vai no convite para quem mora com você.',
  mood: 'idle',
};
export const HOUSE_PLACEHOLDER = 'Casa da família Silva';
/** A linha que abre a parte "Onde fica a casa": fechada de começo, porque é opcional. */
export const HOUSE_PLACE_ROW = {
  title: 'Onde fica a casa (opcional)',
  subtitle: 'Para o céu da tela Hoje seguir o tempo daí e a lista achar preços do seu estado.',
} as const;
export const HOUSE_CREATE = 'Criar casa';

export const CODE_TITLE = 'Qual é o código do convite?';
export const CODE_HINT = 'Está na mensagem que te mandaram. Quem te convidou também acha em Configurações → Convidar.';
/** Depois de uma tentativa que não deu certo, o mesmo texto com o Nuke em "ops" (o erro vem no aviso). */
export function codeSays(failed: boolean): NukeLine {
  return { title: CODE_TITLE, text: CODE_HINT, mood: failed ? 'oops' : 'idle' };
}
export const CODE_PASTE = 'Colar';
export const CODE_JOIN = 'Entrar na casa';
export const CODE_NOTHING_TO_PASTE = 'Copie a mensagem do convite (ou só o código) e toque em "Colar" de novo.';

/** Depois de entrar na casa pelo código: agora a pessoa é moradora, e o nome da casa já pode aparecer. */
export const JOINED_TITLE = 'Pronto, você entrou na casa!';
export function joinedText(houseName: string): string {
  return `Agora você também faz parte de "${houseName}". Já trouxe para cá as listas, as tarefas, a saúde e o que mais a casa tiver.`;
}
export function joinedSays(houseName: string): NukeLine {
  return { title: JOINED_TITLE, text: joinedText(houseName), mood: 'joy' };
}
export const JOINED_WRONG = 'Entrou na casa errada? Em Configurações → Conta, toque em "Sair desta casa".';
export const JOINED_OK = 'Começar';

/** A faixa da lista de mercado logo depois de criar a casa. */
export const FIRST_LIST_TEXT = 'Toque no que está faltando em casa, e eu ponho na lista. Quem você chamar vai ver e marcar na hora.';
export const FIRST_LIST_SAYS: NukeLine = { text: FIRST_LIST_TEXT, mood: 'idle' };
export const FIRST_LIST_DONE = 'Pronto';
export const FIRST_LIST_SKIP = 'Agora não';
export const FIRST_LIST_CATALOG = 'Itens comuns';

/** Chamar a casa: o convite pelo WhatsApp, por outro app ou copiado. */
export const INVITE_TITLE = 'Quem faz compras com você?';
export const INVITE_TEXT = 'Mande o convite: quem entrar vê a lista na hora e marca o que pegou.';
export const INVITE_SAYS: NukeLine = { title: INVITE_TITLE, text: INVITE_TEXT, mood: 'idle' };
export const INVITE_WHATSAPP = 'Mandar pelo WhatsApp';
export const INVITE_OTHER = 'Outras opções';
export const INVITE_COPY = 'Copiar o convite';
export const INVITE_SKIP = 'Agora não';
export const INVITE_COPIED_TITLE = 'Convite copiado';
export const INVITE_COPIED = 'É só colar na conversa.';
export const INVITE_COPY_FAILED = 'Não deu para copiar. O código da casa está em Configurações → Convidar.';

/** Pôr o Kotii na tela de início (só no navegador, quando ainda não está). */
export const INSTALL_TITLE = 'Que tal pôr o Kotii na tela de início?';
export const INSTALL_PROMPT_TEXT = 'Ele abre em tela cheia, como um app, e a lista de compras abre mesmo com a internet fraca.';
export const INSTALL_ACTION = 'Instalar';
export const INSTALL_IOS_STEPS = 'No Safari, toque em Compartilhar (o quadrado com a seta) e depois em "Adicionar à Tela de Início".';
/** No iPhone o app da tela de início não vê o que foi feito no Safari: a conta aberta lá fica lá. */
export const INSTALL_IOS_SIGN_IN = 'Depois, abra o Kotii pelo ícone e entre com o mesmo e-mail e senha. É só desta vez.';
export const INSTALL_IOS_WHY = 'No iPhone, os avisos do Kotii só chegam com ele na tela de início.';
/** O Nuke no passo de pôr na tela de início: o porquê. O passo a passo do iPhone fica embaixo, na voz do app. */
export function installSays(ios: boolean): NukeLine {
  return { title: INSTALL_TITLE, text: ios ? INSTALL_IOS_WHY : INSTALL_PROMPT_TEXT, mood: 'idle' };
}
export const INSTALL_IOS_OK = 'Entendi';
export const INSTALL_SKIP = 'Agora não';

/** A prévia do começo, para quem mantém o app ver como uma conta nova veria. */
export const PREVIEW_TITLE = 'Ver o começo como conta nova';
export const PREVIEW_SUBTITLE = 'Das boas-vindas à primeira lista, como uma pessoa nova vê';
export const PREVIEW_NOTICE =
  'Prévia: as telas de conta não criam nada. A casa criada aqui é de verdade e fica em Suas casas; para apagar, abra ela e use Configurações → Conta → Sair desta casa.';
export const PREVIEW_ONLY_ADMINS = 'Esta prévia é só para quem mantém o app.';

/** Quanto tempo o código de um link de convite fica guardado no aparelho, esperando a conta. */
export const PENDING_INVITE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** O código guardado ainda vale (foi guardado há menos de PENDING_INVITE_DAYS). */
export function pendingInviteValid(savedAt: number, now: number): boolean {
  return Number.isFinite(savedAt) && now >= savedAt && now - savedAt < PENDING_INVITE_DAYS * DAY_MS;
}

/** As letras do código de convite: sem 0/O e 1/I (generate_invite_code, no banco). */
export const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** O tamanho do código (generate_invite_code: 8 desde 19/12/2026, eram 6). */
export const INVITE_CODE_LENGTH = 8;
const CODE = new RegExp(`^[${INVITE_ALPHABET}]{${INVITE_CODE_LENGTH}}$`);

/** O código como a pessoa digitou: em maiúsculas, sem espaços nem traços, no máximo INVITE_CODE_LENGTH letras. */
export function typedInviteCode(text: string): string {
  return text
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, INVITE_CODE_LENGTH);
}

/** Um código com as INVITE_CODE_LENGTH letras do convite. */
export function isInviteCode(text: string): boolean {
  return CODE.test(text);
}

/**
 * O código dentro de um texto colado: o link do convite (…/convite/ABC234), a mensagem ("… com o código ABC234.")
 * ou só o código. null quando não há um código que sirva.
 */
export function inviteCodeFrom(text: string): string | null {
  const link = new RegExp(`/convite/([A-Za-z0-9]{${INVITE_CODE_LENGTH}})(?![A-Za-z0-9])`).exec(text);
  if (link && isInviteCode(link[1].toUpperCase())) return link[1].toUpperCase();
  const said = new RegExp(`c[oó]digo:?\\s+([A-Za-z0-9]{${INVITE_CODE_LENGTH}})(?![A-Za-z0-9])`, 'i').exec(text);
  if (said && isInviteCode(said[1].toUpperCase())) return said[1].toUpperCase();
  const alone = typedInviteCode(text.trim());
  return text.trim().length <= INVITE_CODE_LENGTH + 2 && isInviteCode(alone) ? alone : null;
}

/** O link do convite, no site do Kotii (origin: o endereço do site, sem barra no fim). */
export function inviteLink(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, '')}/convite/${code}`;
}

/** A mensagem do convite: com o link quando há o endereço do site (no navegador), e sempre com o código. */
export function inviteMessage(houseName: string, code: string, origin: string | null): string {
  return origin
    ? `Entre na nossa casa "${houseName}" no Kotii: ${inviteLink(origin, code)} (ou use o código ${code}).`
    : `Entre na nossa casa "${houseName}" no Kotii com o código ${code}.`;
}

type Check<T> = { ok: true; value: T } | { ok: false; title: string; message: string };

/** O nome da pessoa: o mesmo limite do perfil (1 a 60 letras, sem os espaços das pontas). */
export function readDisplayName(text: string): Check<string> {
  const name = cleanName(text);
  if (!name) return { ok: false, title: NAME_TITLE, message: 'Escreva o seu nome: é como os moradores da casa veem você.' };
  if ([...name].length > PROFILE_NAME_MAX) return { ok: false, title: 'Nome comprido', message: PROFILE_MESSAGES.nameLong };
  return { ok: true, value: name };
}

/** O nome da casa: só não pode ficar vazio. */
export function readHouseName(text: string): Check<string> {
  const name = cleanName(text);
  return name ? { ok: true, value: name } : { ok: false, title: HOUSE_TITLE, message: 'Ex.: "Casa da Ana e do Beto".' };
}

/** O código digitado: as INVITE_CODE_LENGTH letras do convite. */
export function readInviteCode(text: string): Check<string> {
  const code = typedInviteCode(text);
  if (code.length < INVITE_CODE_LENGTH) return { ok: false, title: 'Código incompleto', message: `O código de convite tem ${INVITE_CODE_LENGTH} letras e números.` };
  if (!isInviteCode(code)) {
    return { ok: false, title: 'Confira o código', message: 'O código não usa 0, O, 1 nem I. Confira com quem te convidou.' };
  }
  return { ok: true, value: code };
}

/** O que vem depois de a casa nascer, na tela Hoje: abrir a primeira lista (quem criou) ou dizer que entrou. */
export type OnboardingNext = 'lista' | 'entrou';
