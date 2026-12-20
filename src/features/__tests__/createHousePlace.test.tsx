import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { AccessibilityInfo } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import WelcomeScreen from '@/app/bem-vindo';
import HouseholdsScreen from '@/app/casas';
import { SWITCH_OFFLINE } from '@/data/household';
import type { HouseholdLocation } from '@/data/weather';
import {
  CEP_INCOMPLETE_TITLE,
  CEP_LOOKUP_FAILED_TITLE,
  cepIncompleteOnCreate,
  cepLookupFailedMessage,
  cepUnreachableMessage,
  HOUSE_PLACE_OPTIONAL,
  HOUSE_PLACE_PRICES,
  HOUSE_PLACE_PRIVACY,
  HOUSE_PLACE_REMOVE,
  PLACE_NOT_SAVED_OFFLINE,
  PLACE_NOT_SAVED_TITLE,
  placeFoundAnnouncement,
  placeNotSavedMessage,
} from '@/domain/housePlace';
import { CHOICE_INVITE, CHOICE_NEW, HOUSE_PLACE_ROW } from '@/domain/onboarding';
import { FEATURES } from '@/lib/features';
import { notify } from '@/ui/dialogs';

// Criar uma casa (bem-vindo e Suas casas) com a parte opcional "Onde fica a casa": sem o bairro, como antes; com o
// bairro achado, ele vai para a casa nova (pelo id dela), uma casa só; o CEP digitado e não buscado é buscado antes
// e, se não for achado, nada é criado; o bairro que não foi salvo não desfaz a casa, e a pessoa fica sabendo.
// Entrar com um código não pergunta o lugar. O bem-vindo é o do começo novo (a chave ligada, como o app sai: o lugar
// fechado numa linha, no passo do nome da casa) e o de antes (a chave desligada: um formulário só).

// O lugar achado pelo CEP leva o estado (o código do IBGE): ele vai junto para a casa nova, e a lista acha os preços
// dos mercados de lá.
const PINHEIROS: HouseholdLocation = { label: 'Pinheiros, São Paulo', latitude: -23.56, longitude: -46.69, source: 'cep', state_code: '35' };
const PERTO: HouseholdLocation = { label: 'Vila Madalena, São Paulo', latitude: -23.55, longitude: -46.69, source: 'gps' };

// "mock" no nome: o jest.mock só enxerga variáveis assim.
const mockWeather = {
  findPlaceByCep: jest.fn(async (_cep: string): Promise<HouseholdLocation> => PINHEIROS),
  findPlaceByDevice: jest.fn(async (): Promise<HouseholdLocation> => PERTO),
  saveHouseholdLocationFor: jest.fn(async (_householdId: string, _place: HouseholdLocation): Promise<void> => undefined),
};
// O começo novo (lib/onboarding) guarda no aparelho o que precisa: aqui, o armazenamento de mentira.
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@/data/weather', () => ({
  LOCATION_KEY: ['householdLocation'],
  findPlaceByCep: (cep: string) => mockWeather.findPlaceByCep(cep),
  findPlaceByDevice: () => mockWeather.findPlaceByDevice(),
  saveHouseholdLocationFor: (id: string, place: HouseholdLocation) => mockWeather.saveHouseholdLocationFor(id, place),
}));

/** O banco: create_household devolve a casa nova; join_household, a casa do código. */
const mockRpc = jest.fn(async (name: string, _args: Record<string, unknown>): Promise<{ data: unknown; error: unknown }> => ({
  data: { id: name === 'create_household' ? 'nova' : 'dela', name: 'Casa' },
  error: null,
}));
jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: (name: string, args: Record<string, unknown>) => mockRpc(name, args) },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));
const mockOpened: string[] = [];
jest.mock('@/lib/activeHousehold', () => ({
  setActiveHousehold: async (_userId: string, id: string) => {
    mockOpened.push(id);
  },
}));
// O que data/household traz e não entra aqui (fila da lista, fotos, Nuke, lembretes).
jest.mock('@/data/images', () => ({ functionErrorMessage: async () => 'erro' }));
jest.mock('@/data/listPhotos', () => ({ photoQueueBusy: () => false, waitingCounts: () => ({}) }));
jest.mock('@/data/market', () => ({ listQueueBusy: () => false }));
jest.mock('@/features/nuke/conversation', () => ({ clearConversation: jest.fn(), conversationOwner: jest.fn() }));
jest.mock('@/lib/pendingReceipts', () => ({ forgetPendingReceiptsOf: jest.fn() }));
jest.mock('@/lib/queryClient', () => ({ saveNow: jest.fn() }));
jest.mock('@/lib/reminders', () => ({ disableHouseholdReminders: jest.fn() }));
jest.mock('@/lib/auth', () => {
  const me = { household_id: 'h1', user_id: 'ana', display_name: 'Ana', role: 'owner' };
  const household = { id: 'h1', name: 'Casa da Ana', invite_code: 'ABCD2345', created_by: 'ana' };
  return {
    signOut: jest.fn(),
    useAuth: () => ({ session: { user: { id: 'ana' } } }),
    useHousehold: () => ({ data: { household, members: [me], me, households: [{ id: 'h1', name: 'Casa da Ana', role: 'owner' }] } }),
  };
});
jest.mock('@/ui/dialogs', () => ({ confirmAction: jest.fn(), notify: jest.fn() }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn() }, useLocalSearchParams: () => ({}) }));
jest.mock('@/ui/NukeLive', () => ({ NukeLive: () => null }));
jest.mock('@/ui/Backdrop', () => ({ Backdrop: () => null }));

let renderer: ReactTestRenderer | undefined;
let queryClient: QueryClient;

const rawText = (node: ReactTestInstance | string): string => (typeof node === 'string' ? node : node.children.map(rawText).join(''));
const page = () => rawText(renderer!.root);

async function settle() {
  for (let i = 0; i < 5; i += 1) await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function mount(screen: React.ReactElement) {
  await act(async () => {
    renderer = create(<QueryClientProvider client={queryClient}>{screen}</QueryClientProvider>);
  });
  await settle();
}

const field = (label: string) =>
  renderer!.root.findAll((node) => node.props.label === label && typeof node.props.onChangeText === 'function')[0];
const type = async (label: string, text: string) => {
  await act(async () => field(label).props.onChangeText(text));
};
const button = (title: string) =>
  renderer!.root.findAll((node) => node.props.title === title && typeof node.props.onPress === 'function')[0];
const press = async (title: string) => {
  await act(async () => button(title).props.onPress());
  await settle();
};
const creates = () => mockRpc.mock.calls.filter(([name]) => name === 'create_household');
/** O seletor criar / entrar. */
const segmented = () =>
  renderer!.root.findAll((node) => Array.isArray(node.props.options) && typeof node.props.onChange === 'function')[0];

/** Uma busca de CEP que só responde quando o teste manda. */
function pendingCep() {
  let answer: (place: HouseholdLocation) => void = () => undefined;
  mockWeather.findPlaceByCep.mockImplementation(
    () =>
      new Promise<HouseholdLocation>((resolve) => {
        answer = resolve;
      }),
  );
  return (place: HouseholdLocation) => answer(place);
}

/** Uma busca pela localização que só responde quando o teste manda (o pedido de permissão e o GPS podem demorar). */
function pendingGps() {
  let answer: (place: HouseholdLocation) => void = () => undefined;
  mockWeather.findPlaceByDevice.mockImplementation(
    () =>
      new Promise<HouseholdLocation>((resolve) => {
        answer = resolve;
      }),
  );
  return (place: HouseholdLocation) => answer(place);
}

/** Uma busca pela localização que só falha quando o teste manda. */
function failingGps() {
  let fail: (err: Error) => void = () => undefined;
  mockWeather.findPlaceByDevice.mockImplementation(
    () =>
      new Promise<HouseholdLocation>((_resolve, reject) => {
        fail = reject;
      }),
  );
  return (err: Error) => fail(err);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockOpened.length = 0;
  mockWeather.findPlaceByCep.mockImplementation(async () => PINHEIROS);
  mockWeather.findPlaceByDevice.mockImplementation(async () => PERTO);
  mockWeather.saveHouseholdLocationFor.mockImplementation(async () => undefined);
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  queryClient.clear();
});

describe('bem-vindo (o começo novo): criar a casa com o lugar', () => {
  beforeEach(() => {
    jest.replaceProperty(FEATURES, 'onboarding', true);
  });

  /** O nome, "Não, vou começar a casa" e o nome da casa: o passo em que o lugar fica. */
  async function fill() {
    await mount(<WelcomeScreen />);
    await type('Seu nome', 'Ana');
    await press('Continuar');
    const card = renderer!.root.findAll(
      (node) => node.props.accessibilityLabel === `${CHOICE_NEW.title}. ${CHOICE_NEW.subtitle}` && typeof node.props.onPress === 'function',
    )[0];
    await act(async () => card.props.onPress());
    await settle();
    await type('Nome da casa', 'Casa da Ana');
  }

  /** Do passo da casa para o do código: "Voltar" e "Sim, tenho um convite". */
  async function toCode() {
    await press('Voltar');
    const card = renderer!.root.findAll(
      (node) => node.props.accessibilityLabel === `${CHOICE_INVITE.title}. ${CHOICE_INVITE.subtitle}` && typeof node.props.onPress === 'function',
    )[0];
    await act(async () => card.props.onPress());
    await settle();
  }

  it('o lugar fica fechado numa linha; aberto, diz que é opcional e o que fica guardado; sem ele, cria e abre a casa', async () => {
    await fill();
    expect(page()).toContain(HOUSE_PLACE_ROW.title);
    expect(field('CEP')).toBeUndefined();
    await press(HOUSE_PLACE_ROW.title);
    expect(page()).toContain(HOUSE_PLACE_PRIVACY);
    expect(page()).toContain(HOUSE_PLACE_PRICES);
    expect(page()).toContain(HOUSE_PLACE_OPTIONAL);
    expect(field('CEP')).toBeDefined();
    await press('Criar casa');
    expect(creates()).toEqual([['create_household', { p_name: 'Casa da Ana', p_display_name: 'Ana' }]]);
    expect(mockWeather.findPlaceByCep).not.toHaveBeenCalled();
    expect(mockWeather.saveHouseholdLocationFor).not.toHaveBeenCalled();
    expect(mockOpened).toEqual(['nova']);
    expect(notify).not.toHaveBeenCalled();
  });

  it('com o bairro achado pelo CEP: uma casa só, e o lugar salvo nela, pelo id dela, antes de abri-la', async () => {
    const order: string[] = [];
    mockWeather.saveHouseholdLocationFor.mockImplementation(async () => {
      order.push(`lugar (aberta: ${mockOpened.join(',') || 'outra'})`);
    });
    await fill();
    await press(HOUSE_PLACE_ROW.title);
    await type('CEP', '05422030');
    await press('Buscar pelo CEP');
    expect(page()).toContain('Pinheiros, São PauloPelo CEP');
    // A busca é opcional: o botão cheio continua sendo o de criar.
    expect(button('Buscar pelo CEP').props.variant).toBe('secondary');
    expect(button('Criar casa').props.variant).toBeUndefined();
    await press('Criar casa');
    expect(creates()).toHaveLength(1);
    expect(mockWeather.saveHouseholdLocationFor).toHaveBeenCalledWith('nova', PINHEIROS);
    expect(order).toEqual(['lugar (aberta: outra)']);
    expect(mockOpened).toEqual(['nova']);
    expect(notify).not.toHaveBeenCalled();
  });

  it('o CEP digitado e não buscado é buscado no toque de criar: não achado, nada é criado; achado, vale ele', async () => {
    mockWeather.findPlaceByCep.mockImplementationOnce(async () => {
      throw new Error('CEP não encontrado. Confira os números.');
    });
    await fill();
    await press(HOUSE_PLACE_ROW.title);
    await type('CEP', '00000000');
    await press('Criar casa');
    expect(notify).toHaveBeenCalledWith(CEP_LOOKUP_FAILED_TITLE, cepLookupFailedMessage('CEP não encontrado. Confira os números.'));
    expect(creates()).toHaveLength(0);
    expect(mockOpened).toEqual([]);
    // O CEP fica no campo para corrigir.
    expect(field('CEP').props.value).toBe('00000-000');
    await type('CEP', '05422-030');
    await press('Criar casa');
    expect(mockWeather.findPlaceByCep).toHaveBeenLastCalledWith('05422030');
    expect(creates()).toHaveLength(1);
    expect(mockWeather.saveHouseholdLocationFor).toHaveBeenCalledWith('nova', PINHEIROS);
  });

  it('o lugar que não foi salvo: a casa fica criada e aberta, e a pessoa sabe onde definir depois', async () => {
    mockWeather.saveHouseholdLocationFor.mockImplementation(async () => {
      throw new Error('Sem internet agora.');
    });
    await fill();
    await press(HOUSE_PLACE_ROW.title);
    await press('Usar a localização do celular');
    await press('Criar casa');
    expect(creates()).toHaveLength(1);
    expect(mockOpened).toEqual(['nova']);
    expect(notify).toHaveBeenCalledWith(PLACE_NOT_SAVED_TITLE, placeNotSavedMessage('Sem internet agora.'));
    expect(notify).not.toHaveBeenCalledWith('Não foi possível criar a casa', expect.anything());
  });

  it('dois toques seguidos criam uma casa só', async () => {
    await fill();
    await press(HOUSE_PLACE_ROW.title);
    await type('CEP', '05422030');
    await act(async () => {
      button('Criar casa').props.onPress();
      button('Criar casa').props.onPress();
    });
    await settle();
    expect(creates()).toHaveLength(1);
    expect(mockWeather.saveHouseholdLocationFor).toHaveBeenCalledTimes(1);
  });

  it('o lugar achado em "Criar casa" não vai para a casa em que se entra pelo código', async () => {
    await fill();
    await press(HOUSE_PLACE_ROW.title);
    await press('Usar a localização do celular');
    expect(page()).toContain('Vila Madalena, São Paulo');
    await press('Voltar');
    const card = renderer!.root.findAll(
      (node) => node.props.accessibilityLabel === `${CHOICE_INVITE.title}. ${CHOICE_INVITE.subtitle}` && typeof node.props.onPress === 'function',
    )[0];
    await act(async () => card.props.onPress());
    await settle();
    expect(page()).not.toContain('Onde fica a casa');
    await type('Código de convite', 'abcd2345');
    await press('Entrar na casa');
    expect(mockRpc).toHaveBeenCalledWith('join_household', { p_invite_code: 'ABCD2345', p_display_name: 'Ana' });
    expect(creates()).toHaveLength(0);
    expect(mockWeather.saveHouseholdLocationFor).not.toHaveBeenCalled();
    expect(mockOpened).toEqual(['dela']);
  });

  it('a busca do CEP no toque de criar: o andamento fica no botão tocado, e o passo trava (também o "Voltar")', async () => {
    await fill();
    await press(HOUSE_PLACE_ROW.title);
    await type('CEP', '05422030');
    const answer = pendingCep();
    await act(async () => {
      button('Criar casa').props.onPress();
    });
    expect(button('Criar casa').props.loading).toBe(true);
    expect(button('Buscar pelo CEP').props.loading).toBe(false);
    expect(field('Nome da casa').props.editable).toBe(false);
    expect(field('CEP').props.editable).toBe(false);
    expect(button('Voltar').props.disabled).toBe(true);
    await act(async () => answer(PINHEIROS));
    await settle();
    expect(creates()).toHaveLength(1);
    expect(mockWeather.saveHouseholdLocationFor).toHaveBeenCalledWith('nova', PINHEIROS);
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(placeFoundAnnouncement('Pinheiros, São Paulo'));
  });

  it('uma busca do bairro em andamento segura o criar: o botão espera, e um toque nele não cria nada', async () => {
    await fill();
    await press(HOUSE_PLACE_ROW.title);
    const answer = pendingGps();
    await act(async () => {
      button('Usar a localização do celular').props.onPress();
    });
    expect(button('Criar casa').props.disabled).toBe(true);
    await act(async () => {
      button('Criar casa').props.onPress();
    });
    await settle();
    expect(creates()).toHaveLength(0);
    await act(async () => answer(PERTO));
    await settle();
    expect(button('Criar casa').props.disabled).toBe(false);
    await press('Criar casa');
    expect(creates()).toHaveLength(1);
    expect(mockWeather.saveHouseholdLocationFor).toHaveBeenCalledWith('nova', PERTO);
  });

  it('uma busca do bairro em andamento não segura entrar com um código, e o lugar achado depois não é anunciado', async () => {
    await fill();
    await press(HOUSE_PLACE_ROW.title);
    const answer = pendingGps();
    await act(async () => {
      button('Usar a localização do celular').props.onPress();
    });
    // Só o envio trava o passo: a busca não segura o "Voltar".
    expect(button('Voltar').props.disabled).toBe(false);
    await toCode();
    await type('Código de convite', 'abcd2345');
    await press('Entrar na casa');
    expect(mockRpc).toHaveBeenCalledWith('join_household', { p_invite_code: 'ABCD2345', p_display_name: 'Ana' });
    await act(async () => answer(PERTO));
    await settle();
    expect(creates()).toHaveLength(0);
    expect(mockWeather.saveHouseholdLocationFor).not.toHaveBeenCalled();
    // O lugar achado não é de casa nenhuma: o leitor de tela não o anuncia.
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled();
  });

  it('uma busca do bairro que falha depois de sair do passo da casa (para entrar com um código) não avisa nada', async () => {
    await fill();
    await press(HOUSE_PLACE_ROW.title);
    const fail = failingGps();
    await act(async () => {
      button('Usar a localização do celular').props.onPress();
    });
    await toCode();
    await type('Código de convite', 'abcd2345');
    await press('Entrar na casa');
    expect(mockRpc).toHaveBeenCalledWith('join_household', { p_invite_code: 'ABCD2345', p_display_name: 'Ana' });
    await act(async () => fail(new Error('Não deu para usar a localização.')));
    await settle();
    expect(notify).not.toHaveBeenCalled();
  });

  it('uma busca do bairro que termina com a tela já fechada não avisa nem anuncia nada', async () => {
    await fill();
    await press(HOUSE_PLACE_ROW.title);
    const answer = pendingGps();
    await act(async () => {
      button('Usar a localização do celular').props.onPress();
    });
    await act(async () => renderer!.unmount());
    renderer = undefined;
    await act(async () => answer(PERTO));
    await settle();
    expect(notify).not.toHaveBeenCalled();
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled();
  });
});

describe('bem-vindo (o de antes, com a chave do começo desligada): criar a casa', () => {
  beforeEach(() => {
    jest.replaceProperty(FEATURES, 'onboarding', false);
  });

  async function fill() {
    await mount(<WelcomeScreen />);
    await type('Seu nome', 'Ana');
    await type('Nome da casa', 'Casa da Ana');
  }

  it('a parte "Onde fica a casa" é opcional e diz o que fica guardado; sem ela, cria a casa como antes', async () => {
    await fill();
    expect(page()).toContain('Onde fica a casa (opcional)');
    expect(page()).toContain(HOUSE_PLACE_PRIVACY);
    expect(page()).toContain(HOUSE_PLACE_OPTIONAL);
    await press('Criar casa');
    expect(creates()).toHaveLength(1);
    expect(mockWeather.findPlaceByCep).not.toHaveBeenCalled();
    expect(mockWeather.saveHouseholdLocationFor).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('com o bairro achado pelo CEP: mostra o lugar, cria uma casa e salva o lugar nela, antes de buscar a casa de novo', async () => {
    await fill();
    await type('CEP', '05422030');
    expect(field('CEP').props.value).toBe('05422-030');
    await press('Buscar pelo CEP');
    expect(mockWeather.findPlaceByCep).toHaveBeenCalledWith('05422030');
    // Achado: o nome e como foi achado, com o campo para mudar e o "Tirar".
    expect(page()).toContain('Pinheiros, São PauloPelo CEP');
    expect(field('Mudar pelo CEP').props.value).toBe('');
    expect(button(HOUSE_PLACE_REMOVE)).toBeDefined();
    // O leitor de tela ouve o lugar achado; a busca é opcional, então o botão cheio é o de criar.
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(placeFoundAnnouncement('Pinheiros, São Paulo'));
    expect(button('Buscar pelo CEP').props.variant).toBe('secondary');
    expect(button('Criar casa').props.variant).toBeUndefined();
    expect(mockWeather.saveHouseholdLocationFor).not.toHaveBeenCalled();

    const order: string[] = [];
    mockWeather.saveHouseholdLocationFor.mockImplementation(async () => {
      order.push('lugar');
    });
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries').mockImplementation(async (filters) => {
      if (filters?.queryKey?.[0] === 'household') order.push('casa');
    });
    await press('Criar casa');
    expect(creates()).toHaveLength(1);
    expect(mockWeather.saveHouseholdLocationFor).toHaveBeenCalledWith('nova', PINHEIROS);
    expect(order).toEqual(['lugar', 'casa']);
    expect(notify).not.toHaveBeenCalled();
    invalidate.mockRestore();
  });

  it('pela localização do celular, e "Tirar o local" volta a criar sem ele', async () => {
    await fill();
    await press('Usar a localização do celular');
    expect(page()).toContain('Vila Madalena, São PauloPela localização do celular');
    await press(HOUSE_PLACE_REMOVE);
    expect(page()).not.toContain('Vila Madalena');
    await press('Criar casa');
    expect(creates()).toHaveLength(1);
    expect(mockWeather.saveHouseholdLocationFor).not.toHaveBeenCalled();
  });

  it('o CEP digitado e não buscado é buscado no toque de criar, e vale ele', async () => {
    await fill();
    await type('CEP', '05422-030');
    await press('Criar casa');
    expect(mockWeather.findPlaceByCep).toHaveBeenCalledWith('05422030');
    expect(creates()).toHaveLength(1);
    expect(mockWeather.saveHouseholdLocationFor).toHaveBeenCalledWith('nova', PINHEIROS);
  });

  it('o CEP que não é achado no toque de criar: diz o motivo e não cria nada', async () => {
    mockWeather.findPlaceByCep.mockImplementation(async () => {
      throw new Error('CEP não encontrado. Confira os números.');
    });
    await fill();
    await type('CEP', '00000000');
    await press('Criar casa');
    expect(notify).toHaveBeenCalledWith(CEP_LOOKUP_FAILED_TITLE, cepLookupFailedMessage('CEP não encontrado. Confira os números.'));
    expect(creates()).toHaveLength(0);
    // O CEP fica no campo para corrigir.
    expect(field('CEP').props.value).toBe('00000-000');
  });

  it('o CEP com números faltando: avisa e não cria nada', async () => {
    await fill();
    await type('CEP', '0542');
    await press('Criar casa');
    expect(notify).toHaveBeenCalledWith(CEP_INCOMPLETE_TITLE, cepIncompleteOnCreate(null));
    expect(mockWeather.findPlaceByCep).not.toHaveBeenCalled();
    expect(creates()).toHaveLength(0);
  });

  it('com um lugar achado antes, o aviso do CEP diz que apagá-lo fica com o achado, e é o que acontece', async () => {
    await fill();
    await press('Usar a localização do celular');
    await type('Mudar pelo CEP', '0542');
    await press('Criar casa');
    expect(notify).toHaveBeenCalledWith(CEP_INCOMPLETE_TITLE, cepIncompleteOnCreate('Vila Madalena, São Paulo'));
    expect(creates()).toHaveLength(0);

    mockWeather.findPlaceByCep.mockImplementation(async () => {
      throw new Error('CEP não encontrado. Confira os números.');
    });
    await type('Mudar pelo CEP', '00000000');
    await press('Criar casa');
    expect(notify).toHaveBeenCalledWith(
      CEP_LOOKUP_FAILED_TITLE,
      cepLookupFailedMessage('CEP não encontrado. Confira os números.', 'Vila Madalena, São Paulo'),
    );
    expect(creates()).toHaveLength(0);

    // Apagado o CEP, a casa é criada com o lugar achado antes, como o aviso disse.
    await type('Mudar pelo CEP', '');
    await press('Criar casa');
    expect(creates()).toHaveLength(1);
    expect(mockWeather.saveHouseholdLocationFor).toHaveBeenCalledWith('nova', PERTO);
  });

  it('a busca do CEP no toque de criar: o andamento fica no botão tocado, e o formulário trava', async () => {
    await fill();
    await type('CEP', '05422030');
    const answer = pendingCep();
    await act(async () => {
      button('Criar casa').props.onPress();
    });
    expect(button('Criar casa').props.loading).toBe(true);
    expect(button('Buscar pelo CEP').props.loading).toBe(false);
    expect(field('Seu nome').props.editable).toBe(false);
    expect(field('Nome da casa').props.editable).toBe(false);
    expect(field('CEP').props.editable).toBe(false);
    await act(async () => answer(PINHEIROS));
    await settle();
    expect(creates()).toHaveLength(1);
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(placeFoundAnnouncement('Pinheiros, São Paulo'));
  });

  it('trocar para "Tenho um código" durante a busca do CEP do toque de criar não vale: o toque já decidiu', async () => {
    await fill();
    await type('CEP', '05422030');
    const answer = pendingCep();
    await act(async () => {
      button('Criar casa').props.onPress();
    });
    await act(async () => segmented().props.onChange('entrar'));
    expect(page()).toContain('Onde fica a casa');
    expect(page()).not.toContain('Código de convite');
    await act(async () => answer(PINHEIROS));
    await settle();
    expect(creates()).toHaveLength(1);
    expect(mockRpc).not.toHaveBeenCalledWith('join_household', expect.anything());
    // Terminado o envio, dá para trocar de novo.
    await act(async () => segmented().props.onChange('entrar'));
    expect(page()).toContain('Código de convite');
  });

  it('o lugar que não foi salvo: a casa fica criada e a pessoa sabe onde definir depois', async () => {
    mockWeather.saveHouseholdLocationFor.mockImplementation(async () => {
      throw new Error('Sem internet agora.');
    });
    await fill();
    await type('CEP', '05422030');
    await press('Buscar pelo CEP');
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
    await press('Criar casa');
    expect(creates()).toHaveLength(1);
    expect(notify).toHaveBeenCalledWith(PLACE_NOT_SAVED_TITLE, placeNotSavedMessage('Sem internet agora.'));
    expect(notify).not.toHaveBeenCalledWith('Não foi possível continuar', expect.anything());
    // A casa é buscada de novo mesmo assim: é o que leva desta tela para a casa nova (a guarda do _layout).
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['household'] });
    expect(mockWeather.saveHouseholdLocationFor.mock.invocationCallOrder[0]).toBeLessThan(
      invalidate.mock.invocationCallOrder[invalidate.mock.calls.findIndex(([filters]) => filters?.queryKey?.[0] === 'household')],
    );
    invalidate.mockRestore();
  });

  it('o lugar que não chegou ao servidor: o aviso diz "sem internet" sem mandar tentar de novo', async () => {
    mockWeather.saveHouseholdLocationFor.mockImplementation(async () => {
      throw new TypeError('Network request failed');
    });
    await fill();
    await press('Usar a localização do celular');
    await press('Criar casa');
    expect(creates()).toHaveLength(1);
    expect(notify).toHaveBeenCalledWith(PLACE_NOT_SAVED_TITLE, placeNotSavedMessage(PLACE_NOT_SAVED_OFFLINE));
    expect(JSON.stringify((notify as jest.Mock).mock.calls)).not.toContain('Tente de novo');
  });

  it('a casa que o banco não criou: o lugar não é salvo e a pessoa sabe', async () => {
    mockRpc.mockImplementationOnce(async () => ({ data: null, error: { message: 'falhou' } }));
    await fill();
    await press('Usar a localização do celular');
    await press('Criar casa');
    expect(creates()).toHaveLength(1);
    expect(mockWeather.saveHouseholdLocationFor).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('Não foi possível continuar', expect.anything());
  });

  it('dois toques seguidos criam uma casa só', async () => {
    await fill();
    await type('CEP', '05422030');
    await act(async () => {
      button('Criar casa').props.onPress();
      button('Criar casa').props.onPress();
    });
    await settle();
    expect(creates()).toHaveLength(1);
    expect(mockWeather.saveHouseholdLocationFor).toHaveBeenCalledTimes(1);
  });

  it('durante uma busca, o campo do CEP fica travado: nada digitado nela é apagado quando ela termina', async () => {
    await fill();
    await type('CEP', '05422030');
    const answer = pendingCep();
    await act(async () => {
      button('Buscar pelo CEP').props.onPress();
    });
    expect(field('CEP').props.editable).toBe(false);
    await act(async () => answer(PINHEIROS));
    await settle();
    expect(field('Mudar pelo CEP').props.editable).toBe(true);
    expect(field('Mudar pelo CEP').props.value).toBe('');
  });

  it('o CEP do toque de criar sem resposta: a frase de sem internet, que a casa não foi criada e a saída sem o CEP', async () => {
    // Na web, o serviço do CEP bloqueado (ou uma resposta sem CORS) também chega como "Failed to fetch", com a internet
    // funcionando: o aviso não pode ficar só no "tente de novo quando a conexão voltar".
    mockWeather.findPlaceByCep.mockImplementation(async () => {
      throw new TypeError('Network request failed');
    });
    await fill();
    await type('CEP', '05422030');
    await press('Criar casa');
    expect(notify).toHaveBeenCalledWith(CEP_LOOKUP_FAILED_TITLE, cepUnreachableMessage('Network request failed'));
    expect(JSON.stringify((notify as jest.Mock).mock.calls)).not.toMatch(/confira o CEP/i);
    expect(creates()).toHaveLength(0);
  });

  it('uma busca do bairro em andamento não segura entrar com um código', async () => {
    await fill();
    const answer = pendingGps();
    await act(async () => {
      button('Usar a localização do celular').props.onPress();
    });
    await act(async () => segmented().props.onChange('entrar'));
    await type('Código de convite', 'abcd2345');
    expect(button('Entrar na casa').props.disabled).toBe(false);
    await press('Entrar na casa');
    expect(mockRpc).toHaveBeenCalledWith('join_household', { p_invite_code: 'ABCD2345', p_display_name: 'Ana' });
    await act(async () => answer(PERTO));
    await settle();
    expect(creates()).toHaveLength(0);
    expect(mockWeather.saveHouseholdLocationFor).not.toHaveBeenCalled();
    // O lugar achado não é de casa nenhuma: o leitor de tela não o anuncia.
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled();
  });

  it('uma busca do bairro que falha depois de entrar com um código não avisa nada', async () => {
    await fill();
    const fail = failingGps();
    await act(async () => {
      button('Usar a localização do celular').props.onPress();
    });
    await act(async () => segmented().props.onChange('entrar'));
    await type('Código de convite', 'abcd2345');
    await press('Entrar na casa');
    expect(mockRpc).toHaveBeenCalledWith('join_household', { p_invite_code: 'ABCD2345', p_display_name: 'Ana' });
    await act(async () => fail(new Error('Não deu para usar a localização.')));
    await settle();
    expect(notify).not.toHaveBeenCalled();
  });

  it('uma busca do bairro que termina com a tela já fechada não avisa nem anuncia nada', async () => {
    await fill();
    const answer = pendingGps();
    await act(async () => {
      button('Usar a localização do celular').props.onPress();
    });
    await act(async () => renderer!.unmount());
    renderer = undefined;
    await act(async () => answer(PERTO));
    await settle();
    expect(notify).not.toHaveBeenCalled();
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled();
  });

  it('entrar com um código não pergunta onde fica a casa', async () => {
    await mount(<WelcomeScreen />);
    await act(async () => renderer!.root.findAll((node) => node.props.value === 'criar' && typeof node.props.onChange === 'function')[0].props.onChange('entrar'));
    expect(page()).not.toContain('Onde fica a casa');
    await type('Seu nome', 'Ana');
    await type('Código de convite', 'abcd2345');
    await press('Entrar na casa');
    expect(mockRpc).toHaveBeenCalledWith('join_household', { p_invite_code: 'ABCD2345', p_display_name: 'Ana' });
    expect(mockWeather.saveHouseholdLocationFor).not.toHaveBeenCalled();
  });

  it('o lugar achado em "Criar casa" (e um CEP não buscado) não vai para a casa em que se entra pelo código', async () => {
    await fill();
    await press('Usar a localização do celular');
    await type('Mudar pelo CEP', '05422030');
    await act(async () => segmented().props.onChange('entrar'));
    await type('Código de convite', 'abcd2345');
    await press('Entrar na casa');
    expect(mockRpc).toHaveBeenCalledWith('join_household', { p_invite_code: 'ABCD2345', p_display_name: 'Ana' });
    expect(creates()).toHaveLength(0);
    expect(mockWeather.findPlaceByCep).not.toHaveBeenCalled();
    expect(mockWeather.saveHouseholdLocationFor).not.toHaveBeenCalled();
  });
});

describe('Suas casas: criar outra casa', () => {
  async function fill() {
    await mount(<HouseholdsScreen />);
    await type('Nome da casa', 'Casa da praia');
  }

  it('sem o bairro: cria e abre a casa nova, como antes', async () => {
    await fill();
    expect(page()).toContain('Onde fica a casa (opcional)');
    await press('Criar e abrir');
    expect(creates()).toHaveLength(1);
    expect(mockWeather.saveHouseholdLocationFor).not.toHaveBeenCalled();
    expect(mockOpened).toEqual(['nova']);
    expect(router.replace).toHaveBeenCalledWith('/');
    expect(notify).not.toHaveBeenCalled();
  });

  it('com o bairro: salvo na casa nova, pelo id dela, antes de abri-la', async () => {
    const order: string[] = [];
    mockWeather.saveHouseholdLocationFor.mockImplementation(async () => {
      order.push(`lugar (aberta: ${mockOpened.join(',') || 'outra'})`);
    });
    await fill();
    await type('CEP', '05422030');
    await press('Buscar pelo CEP');
    expect(page()).toContain('Pinheiros, São PauloPelo CEP');
    await press('Criar e abrir');
    expect(creates()).toHaveLength(1);
    expect(mockWeather.saveHouseholdLocationFor).toHaveBeenCalledWith('nova', PINHEIROS);
    expect(order).toEqual(['lugar (aberta: outra)']);
    expect(mockOpened).toEqual(['nova']);
    expect(router.replace).toHaveBeenCalledWith('/');
  });

  it('o CEP que não é achado no toque de criar: nada é criado nem aberto', async () => {
    mockWeather.findPlaceByCep.mockImplementation(async () => {
      throw new Error('Não foi possível consultar o CEP agora. Tente de novo em instantes.');
    });
    await fill();
    await type('CEP', '05422030');
    await press('Criar e abrir');
    expect(notify).toHaveBeenCalledWith(
      CEP_LOOKUP_FAILED_TITLE,
      cepLookupFailedMessage('Não foi possível consultar o CEP agora. Tente de novo em instantes.'),
    );
    expect(creates()).toHaveLength(0);
    expect(mockOpened).toEqual([]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('o lugar que não foi salvo: a casa fica criada e aberta, e o aviso diz onde definir depois', async () => {
    mockWeather.saveHouseholdLocationFor.mockImplementation(async () => {
      throw new Error('Sem internet agora.');
    });
    await fill();
    await type('CEP', '05422030');
    await press('Criar e abrir');
    expect(creates()).toHaveLength(1);
    expect(mockOpened).toEqual(['nova']);
    expect(router.replace).toHaveBeenCalledWith('/');
    expect(notify).toHaveBeenCalledWith(PLACE_NOT_SAVED_TITLE, placeNotSavedMessage('Sem internet agora.'));
  });

  it('o lugar que não chegou ao servidor: o aviso diz "sem internet" sem mandar tentar de novo', async () => {
    mockWeather.saveHouseholdLocationFor.mockImplementation(async () => {
      throw new TypeError('Network request failed');
    });
    await fill();
    await press('Usar a localização do celular');
    await press('Criar e abrir');
    expect(creates()).toHaveLength(1);
    expect(mockOpened).toEqual(['nova']);
    expect(notify).toHaveBeenCalledWith(PLACE_NOT_SAVED_TITLE, placeNotSavedMessage(PLACE_NOT_SAVED_OFFLINE));
    expect(JSON.stringify((notify as jest.Mock).mock.calls)).not.toContain('Tente de novo');
  });

  it('dois toques seguidos criam uma casa só', async () => {
    await fill();
    await type('CEP', '05422030');
    await act(async () => {
      button('Criar e abrir').props.onPress();
      button('Criar e abrir').props.onPress();
    });
    await settle();
    expect(creates()).toHaveLength(1);
    expect(mockWeather.findPlaceByCep).toHaveBeenCalledTimes(1);
    expect(mockWeather.saveHouseholdLocationFor).toHaveBeenCalledTimes(1);
    expect(mockOpened).toEqual(['nova']);
  });

  it('a busca do CEP no toque de criar: o andamento fica no botão tocado, o formulário trava e o modo não troca', async () => {
    await fill();
    await type('CEP', '05422030');
    const answer = pendingCep();
    await act(async () => {
      button('Criar e abrir').props.onPress();
    });
    expect(button('Criar e abrir').props.loading).toBe(true);
    expect(button('Buscar pelo CEP').props.loading).toBe(false);
    expect(field('Nome da casa').props.editable).toBe(false);
    expect(field('Seu nome').props.editable).toBe(false);
    await act(async () => segmented().props.onChange('entrar'));
    expect(page()).not.toContain('Código de convite');
    await act(async () => answer(PINHEIROS));
    await settle();
    expect(creates()).toHaveLength(1);
    expect(mockOpened).toEqual(['nova']);
  });

  it('uma busca do bairro em andamento segura só o criar: entrar com um código segue', async () => {
    await fill();
    const answer = pendingGps();
    await act(async () => {
      button('Usar a localização do celular').props.onPress();
    });
    expect(button('Criar e abrir').props.disabled).toBe(true);
    await act(async () => segmented().props.onChange('entrar'));
    await type('Código de convite', 'abcd2345');
    expect(button('Entrar e abrir').props.disabled).toBe(false);
    await press('Entrar e abrir');
    expect(mockRpc).toHaveBeenCalledWith('join_household', { p_invite_code: 'ABCD2345', p_display_name: 'Ana' });
    expect(mockOpened).toEqual(['dela']);
    await act(async () => answer(PERTO));
    await settle();
    expect(creates()).toHaveLength(0);
    expect(mockWeather.saveHouseholdLocationFor).not.toHaveBeenCalled();
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled();
  });

  it('uma busca do bairro que falha depois de entrar com um código, ou com a tela já fechada, não avisa nada', async () => {
    await fill();
    let fail = failingGps();
    await act(async () => {
      button('Usar a localização do celular').props.onPress();
    });
    await act(async () => segmented().props.onChange('entrar'));
    await type('Código de convite', 'abcd2345');
    await press('Entrar e abrir');
    expect(mockOpened).toEqual(['dela']);
    await act(async () => fail(new Error('Não deu para usar a localização.')));
    await settle();
    expect(notify).not.toHaveBeenCalled();
    // Abrir outra casa troca de tela (router.replace('/')): a busca que termina depois disso também fica quieta.
    await act(async () => segmented().props.onChange('criar'));
    fail = failingGps();
    await act(async () => {
      button('Usar a localização do celular').props.onPress();
    });
    await act(async () => renderer!.unmount());
    renderer = undefined;
    await act(async () => fail(new Error('Não deu para usar a localização.')));
    await settle();
    expect(notify).not.toHaveBeenCalled();
  });

  it('sem internet, nada chega ao banco, e o aviso é o de trocar de casa (aqui a pessoa já tem casa)', async () => {
    // Como no app (lib/queryClient): sem internet, a ação falha na hora e avisa, em vez de esperar a conexão.
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false, networkMode: 'always' } } });
    onlineManager.setOnline(false);
    try {
      await fill();
      await press('Criar e abrir');
      expect(creates()).toHaveLength(0);
      expect(notify).toHaveBeenLastCalledWith('Não foi possível continuar', SWITCH_OFFLINE);
      await act(async () => segmented().props.onChange('entrar'));
      await type('Código de convite', 'abcd2345');
      await press('Entrar e abrir');
      expect(mockRpc).not.toHaveBeenCalledWith('join_household', expect.anything());
      expect(notify).toHaveBeenLastCalledWith('Não foi possível continuar', SWITCH_OFFLINE);
      expect(mockOpened).toEqual([]);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('entrar com um código não pergunta onde fica a casa', async () => {
    await mount(<HouseholdsScreen />);
    await act(async () => renderer!.root.findAll((node) => node.props.value === 'criar' && typeof node.props.onChange === 'function')[0].props.onChange('entrar'));
    expect(page()).not.toContain('Onde fica a casa');
  });

  it('o lugar achado em "Criar casa" (e um CEP não buscado) não vai para a casa em que se entra pelo código', async () => {
    await fill();
    await press('Usar a localização do celular');
    await type('Mudar pelo CEP', '05422030');
    await act(async () => segmented().props.onChange('entrar'));
    await type('Código de convite', 'abcd2345');
    await press('Entrar e abrir');
    expect(mockRpc).toHaveBeenCalledWith('join_household', { p_invite_code: 'ABCD2345', p_display_name: 'Ana' });
    expect(creates()).toHaveLength(0);
    expect(mockWeather.findPlaceByCep).not.toHaveBeenCalled();
    expect(mockWeather.saveHouseholdLocationFor).not.toHaveBeenCalled();
    expect(mockOpened).toEqual(['dela']);
  });
});
