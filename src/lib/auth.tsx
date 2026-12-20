import AsyncStorage from '@react-native-async-storage/async-storage';
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import { useIsRestoring, useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { askYesNo } from '@/ui/dialogs';

import { forgetActiveHousehold, getActiveHousehold, loadActiveHousehold, setActiveHousehold } from './activeHousehold';
import { setLinkNotice } from './linkNotice';
import {
  beginRecovery,
  ensureRecovery,
  finishRecovery,
  forgetRecoveryInMemory,
  readRecovery,
  startRecovery,
} from './passwordRecovery';
import { cacheHousehold, cacheOwners, forgetCache, queryClient, resumeQueue, setSessionValid } from './queryClient';
import { createRecoveryLinkHandler, linkOwnerLookup, linkSessionRevoke } from './recoveryLink';
import { takeRecoveryLink } from './recoveryLinkBoot';
import { disableAllReminders, pruneHouseholdReminders } from './reminders';
import { noteSignedIn, noteSignedOut, signOut } from './session';
import { supabase, SUPABASE_ANON_KEY, SUPABASE_URL, unwrap } from './supabase';
import type { Household, Member } from './types';

// Sair fica em lib/session (só neste aparelho); as telas seguem importando daqui.
export { signOut };

/** O app só usa quem entrou; os tokens ficam com o Supabase. */
export type AppSession = Pick<Session, 'user' | 'expires_at'>;

interface AuthState {
  session: AppSession | null;
  loading: boolean;
  /** O Supabase confirmou a sessão e o token não venceu desde então. */
  valid?: boolean;
}

const AuthContext = createContext<AuthState>({ session: null, loading: true });

/** O maior intervalo que o setTimeout aceita. */
const MAX_TIMEOUT = 2 ** 31 - 1;

// Última conta que entrou neste aparelho. Sem internet e com o token vencido
// (mais de 1 h sem conexão, comum no mercado), o Supabase tenta renovar por
// ~30 s e responde sem sessão, embora a conta continue guardada. Com ela, o
// app abre na hora com o que está no aparelho; o Supabase confirma quando a
// conexão volta.
const LAST_SESSION_KEY = 'kotii:last-session';

async function readLastSession(): Promise<AppSession | null> {
  try {
    const raw = await AsyncStorage.getItem(LAST_SESSION_KEY);
    return raw ? (JSON.parse(raw) as AppSession) : null;
  } catch {
    return null;
  }
}

function saveLastSession({ user, expires_at }: AppSession) {
  AsyncStorage.setItem(LAST_SESSION_KEY, JSON.stringify({ user, expires_at })).catch(() => undefined);
}

function forgetLastSession() {
  AsyncStorage.removeItem(LAST_SESSION_KEY).catch(() => undefined);
}

// O link do e-mail de recuperação: lib/recoveryLinkBoot já o leu e tirou do endereço, antes de o router
// carregar (sem link, como no celular, nada disto roda). Os tokens só chegam ao cliente do app depois
// de o Supabase dizer de quem são, num pedido à parte, e de a marca da recuperação estar posta.
const recoveryLink = createRecoveryLinkHandler(takeRecoveryLink(), {
  identify: linkOwnerLookup((url, init) => fetch(url, init), SUPABASE_URL, SUPABASE_ANON_KEY),
  currentAccount: async () => {
    const { data, error } = await supabase.auth.getSession();
    if (data.session) return data.session.user;
    // Não renovou por falta de conexão: a conta continua guardada (a última que entrou).
    return error && isAuthRetryableFetchError(error) ? ((await readLastSession())?.user ?? null) : null;
  },
  ask: (title, message) => askYesNo(title, message, 'Trocar de conta', 'Cancelar'),
  signOut,
  beginRecovery,
  ensureRecovery,
  setSession: (tokens) => supabase.auth.setSession(tokens),
  isConnectionError: isAuthRetryableFetchError,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  notice: setLinkNotice,
  revoke: linkSessionRevoke((url, init) => fetch(url, init), SUPABASE_URL, SUPABASE_ANON_KEY),
});

/** O app abriu pelo link do e-mail: enquanto ele é conferido, a tela diz o que está esperando (app/_layout). */
export const openedByRecoveryLink = recoveryLink.pending;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ session: null, loading: true });
  const isRestoring = useIsRestoring();
  const userId = state.session?.user.id;

  useEffect(() => {
    let active = true;
    let confirmed = false;
    const last = readLastSession();
    // Token vencido: o Supabase precisa da internet para responder. Entra já
    // com a última conta, em vez de esperar.
    last.then(async (session) => {
      if (active && !recoveryLink.pending && !confirmed && session?.expires_at && session.expires_at * 1000 < Date.now()) {
        // Sem internet para o cache antes de mostrar a conta: as consultas que
        // ela libera já nascem esperando a sessão ser renovada.
        setSessionValid(false);
        // A casa aberta neste aparelho antes de qualquer consulta da conta.
        await loadActiveHousehold(session.user.id);
        if (active && !confirmed) setState({ session, loading: false, valid: false });
      }
    });
    recoveryLink.run().then(() => supabase.auth.getSession()).then(async ({ data, error }) => {
      if (!active) return;
      confirmed = true;
      if (data.session) {
        await loadActiveHousehold(data.session.user.id);
        setState({ session: data.session, loading: false, valid: true });
        saveLastSession(data.session);
      } else if (error && isAuthRetryableFetchError(error)) {
        // Não renovou por falta de conexão: a conta continua; segue com a última
        // (e o cache, como sem internet, antes de ela aparecer).
        setSessionValid(false);
        const session = await last;
        if (session) await loadActiveHousehold(session.user.id);
        setState({ session, loading: false, valid: false });
      } else {
        setState({ session: null, loading: false });
        forgetLastSession();
        // A sessão acabou (sem ser por falta de internet): os lembretes de quem estava aqui saem.
        disableAllReminders().catch(() => undefined);
      }
    });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      // Link de recuperação em andamento: nenhuma sessão vai para o router antes de ele terminar
      // (inclusive a de uma conta que já estava aqui); quem a entrega é o getSession acima. Uma saída
      // nesse meio (a conta que a pessoa aceitou trocar, a sessão revogada) não se perde: a limpeza de
      // sempre roda, só o estado espera.
      const held = recoveryLink.pending;
      if (held && event !== 'SIGNED_OUT') return;
      // A sessão inicial vem do getSession acima, que diz se faltou internet.
      if (event === 'INITIAL_SESSION') return;
      // Entrou pelo código do e-mail de recuperação (aqui ou em outra aba): antes da casa, a senha nova; a
      // senha salva (USER_UPDATED) tira a marca (lib/passwordRecovery). Pelo link, a marca já veio antes da sessão.
      if (event === 'PASSWORD_RECOVERY' && session) startRecovery(session.user.id);
      if (event === 'USER_UPDATED') void finishRecovery();
      if (!held) setState({ session, loading: false, valid: Boolean(session) });
      if (session) saveLastSession(session);
      if (event === 'SIGNED_IN' || event === 'PASSWORD_RECOVERY') noteSignedIn();
      if (event === 'SIGNED_OUT') {
        // A marca da recuperação fica no aparelho; a memória (desta aba) esquece e a próxima conta a relê.
        forgetRecoveryInMemory();
        // Sem ser pelo botão "Sair" (a sessão acabou no servidor): a tela de entrar avisa.
        noteSignedOut();
        forgetLastSession();
        forgetActiveHousehold();
        forgetCache();
        // Qualquer saída (o botão, a sessão revogada): os lembretes deste aparelho
        // saem. No navegador, sem a sessão, o servidor não apaga a agenda, mas o
        // navegador desfaz a inscrição e o servidor deixa de mandar (410).
        disableAllReminders().catch(() => undefined);
      }
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  // A conta que apareceu (guardada, de outra aba, reaberta) pode estar no meio da recuperação de senha:
  // até ler a marca do aparelho, a tela espera (useRecovery).
  useEffect(() => {
    if (userId) void readRecovery(userId);
  }, [userId]);

  // Cache restaurado: se é de outra conta (o app fechou antes de apagar, ou a
  // saída aconteceu antes de o cache terminar de ser lido), apaga antes de a
  // casa da conta nova carregar, com a fila junto. Se é de quem entrou, a
  // fila guardada pode sair. Vem antes do efeito da sessão válida: na mesma
  // renderização, a fila de outra conta some antes de a conexão liberar a fila.
  useEffect(() => {
    if (isRestoring || !userId) return;
    // Cache de outra casa (a troca não chegou a ser gravada): também não serve.
    const cached = cacheHousehold();
    const active = getActiveHousehold();
    if (cacheOwners().some((owner) => owner !== userId) || (cached && active && cached !== active)) forgetCache();
    else {
      // Cache de antes das várias casas: era da única casa, que fica aberta.
      if (cached && !active) setActiveHousehold(userId, cached);
      resumeQueue();
    }
  }, [isRestoring, userId]);

  // Sessão vencida à espera de renovação: o cache fica como sem internet
  // (setSessionValid) até o Supabase renovar o token (TOKEN_REFRESHED).
  const { valid, session } = state;
  const expiresAt = session?.expires_at;
  useEffect(() => {
    setSessionValid(!session || Boolean(valid));
    if (!session || !valid || !expiresAt) return;
    const ms = expiresAt * 1000 - Date.now();
    // Relógio do aparelho adiantado: vale o que o Supabase confirmou.
    if (ms <= 0) return;
    const timer = setTimeout(() => setState((s) => ({ ...s, valid: false })), Math.min(ms, MAX_TIMEOUT));
    return () => clearTimeout(timer);
  }, [session, valid, expiresAt]);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

/** Uma das casas da pessoa. */
export interface HouseholdSummary {
  id: string;
  name: string;
  role: Member['role'];
}

export interface HouseholdState {
  household: Household;
  members: Member[];
  me: Member;
  /** Todas as casas da pessoa, da aberta mais recentemente para a menos. */
  households: HouseholdSummary[];
}

/** Guardada no aparelho antes das várias casas, a casa vem sem a lista: era a única. */
function withHouseholds(state: HouseholdState | null): HouseholdState | null {
  if (!state || state.households) return state;
  return { ...state, households: [{ id: state.household.id, name: state.household.name, role: state.me.role }] };
}

/**
 * A casa aberta neste aparelho (e as outras da pessoa); null enquanto ela não
 * criou nem entrou em nenhuma. Se o aparelho estava numa casa de que a
 * pessoa saiu (por outro aparelho) ou nunca abriu uma, abre a mais recente.
 */
/** De quanto em quanto tempo a lista de casas é conferida com o app aberto. */
const HOUSEHOLD_REFETCH_MS = 5 * 60 * 1000;

export function useHousehold() {
  const { session } = useAuth();
  const userId = session?.user.id;
  return useQuery({
    queryKey: ['household', userId],
    enabled: Boolean(userId),
    select: withHouseholds,
    // Com o app aberto direto, a lista de casas é conferida de tempos em
    // tempos: quem foi tirado de uma casa perde os lembretes dela em minutos,
    // sem precisar fechar e abrir o app (ao voltar para ele, confere na hora).
    refetchInterval: HOUSEHOLD_REFETCH_MS,
    queryFn: async (): Promise<HouseholdState | null> => {
      await loadActiveHousehold(userId!);
      const houses = (unwrap(await supabase.rpc('my_households')) ?? []) as HouseholdSummary[];
      // Casa de que a pessoa saiu por outro aparelho, ou de que foi tirada:
      // os lembretes dela saem deste aparelho. Sem casa nenhuma, saem todos,
      // inclusive os de antes das várias casas (sem casa marcada).
      (houses.length ? pruneHouseholdReminders(houses.map((h) => h.id)) : disableAllReminders()).catch(() => undefined);
      const current = getActiveHousehold();
      const pick = houses.find((h) => h.id === current) ?? houses[0];
      if (pick?.id !== current) {
        await setActiveHousehold(userId!, pick?.id ?? null);
        // O que foi buscado até aqui era de outra casa (ou de nenhuma).
        queryClient.resetQueries({ predicate: (query) => query.queryKey[0] !== 'household' }).catch(() => undefined);
      }
      if (!pick) return null;
      // A casa aberta também fica registrada para esta sessão: a lista ao vivo
      // (tempo real) não leva o cabeçalho da casa. Falhar aqui não impede abrir.
      supabase.rpc('select_household', { p_household_id: pick.id }).then(
        () => undefined,
        () => undefined,
      );
      const households = unwrap(await supabase.from('households').select('id, name, invite_code, created_by'));
      const household = (households as Household[]).find((h) => h.id === pick.id);
      // Saiu da casa entre as duas buscas: a próxima tentativa abre outra.
      if (!household) throw new Error('Não foi possível abrir a casa. Tente de novo.');
      const members = unwrap(
        await supabase
          .from('household_members')
          .select('household_id, user_id, display_name, role')
          .order('joined_at'),
      ) as Member[];
      const me = members.find((m) => m.user_id === userId)!;
      return { household, members, me, households: houses };
    },
  });
}

/** Atalho para telas que só existem dentro de uma família. */
export function useHouseholdId(): string | undefined {
  return useHousehold().data?.household.id;
}
