import { describe, expect, it } from '@jest/globals';

import {
  TERMS_ACCEPT_VERSION,
  TERMS_CONSENT,
  TERMS_CONTACT,
  TERMS_NOTICE_TEXT,
  TERMS_SECTIONS,
  TERMS_VERSION,
  termsNotice,
  termsVersionLabel,
} from '../terms';

const all = TERMS_SECTIONS.flatMap((section) => [section.title, ...section.paragraphs]).join('\n');
const section = (title: string) => TERMS_SECTIONS.find((s) => s.title === title)?.paragraphs.join('\n') ?? '';

describe('termos de uso', () => {
  it('a versão é uma data e aparece como dia/mês/ano', () => {
    expect(TERMS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(termsVersionLabel('2026-10-18')).toBe('Versão de 18/10/2026');
  });

  it('a versão do aceite é uma data e nunca passa da versão do texto', () => {
    expect(TERMS_ACCEPT_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Mudança importante muda o texto: a data do aceite é a de uma versão do texto, a atual ou uma anterior.
    expect(TERMS_ACCEPT_VERSION <= TERMS_VERSION).toBe(true);
  });

  it('cada seção tem título único e texto', () => {
    expect(new Set(TERMS_SECTIONS.map((s) => s.title)).size).toBe(TERMS_SECTIONS.length);
    for (const s of TERMS_SECTIONS) expect(s.paragraphs.every((p) => p.trim().length > 0)).toBe(true);
  });

  it('o contato é um e-mail, nos pedidos da LGPD e no fim, e não sobra marcador para preencher', () => {
    expect(TERMS_CONTACT).toMatch(/^[^\s@]+@[^\s@]+\.[a-z]+$/);
    expect(all).not.toMatch(/\[[^\]]*\]/);
    expect(section('Seus direitos (LGPD)')).toContain(TERMS_CONTACT);
    expect(section('Mudanças e contato')).toContain(TERMS_CONTACT);
  });

  it('os preços compartilhados: sempre ligados, sem identificar a casa e com o dia em que foram vistos', () => {
    const prices = section('Preços compartilhados');
    expect(prices).toContain('Toda casa contribui e toda casa vê');
    // Não há escolha: "por padrão" daria a entender que dá para desligar.
    expect(prices.toLowerCase()).not.toContain('por padrão');
    expect(prices).toContain('CNPJ');
    expect(prices).toContain('não são em tempo real');
    expect(prices).toContain('não tem como desligar');
    expect(prices).toContain('nem quantas são');
  });

  it('os preços compartilhados: o que fica de fora, o que a revisão segura e o nome do mercado sem CPF', () => {
    const prices = section('Preços compartilhados');
    for (const part of ['os suplementos', 'os primeiros socorros', 'os itens de higiene pessoal', 'o que você corrige na revisão']) {
      expect(prices).toContain(part);
    }
    expect(prices).toContain('sem o CPF');
  });

  it('os preços compartilhados (19/12/2026): só a nota lida pelo QR code entra; a da foto fica na casa, e o aviso não volta', () => {
    // A foto é lida pela IA numa imagem que a própria casa manda, e nada de fora a confere (auditoria de segurança,
    // achado 9): só a página da Sefaz, buscada pelo servidor, alimenta a base comum. É compartilhar menos: a versão do
    // texto muda, a do aceite não.
    expect(TERMS_VERSION).toBe('2026-12-19');
    expect(TERMS_ACCEPT_VERSION).toBe('2026-11-24');
    const prices = section('Preços compartilhados');
    expect(prices).toContain('Quando você confirma uma nota lida pelo QR code, os preços que o app leu nela, na página da Sefaz, entram');
    expect(prices).not.toContain('pelo QR code ou pela foto');
    expect(prices).toContain('A nota lida pela foto também fica toda na casa');
  });

  it('os preços compartilhados: o código de barras do produto vai, e para quê; o código do próprio mercado não', () => {
    const prices = section('Preços compartilhados');
    expect(prices).toContain('o código de barras do produto, quando a nota traz');
    expect(prices).toContain('o app acha o mesmo produto em outra rede, mesmo quando a nota de lá o descreve de outro jeito');
    expect(prices).toContain('O código que o mercado dá aos próprios produtos (como o da balança) não entra.');
  });

  it('os preços compartilhados: o tamanho da embalagem lido na descrição vai; quanto você levou e o que você responde, não', () => {
    expect(TERMS_VERSION >= '2026-11-24').toBe(true);
    const prices = section('Preços compartilhados');
    expect(prices).toContain('o tamanho da embalagem que o app leu na descrição (só na nota lida pelo QR code, quando ela diz, como "5 kg" ou "12 x 350 ml")');
    expect(prices).toContain('a quantidade que você levou');
    expect(prices).toContain('quantos vêm na embalagem, quando você responde');
  });

  it('a marca mais barata: a base também compara as marcas do item sem marca, por kg ou litro, e a de fora é "outra marca"', () => {
    expect(TERMS_VERSION >= '2026-11-24').toBe(true);
    const prices = section('Preços compartilhados');
    expect(prices).toContain('No item sem marca da lista, com o mercado escolhido e no "Onde comprar"');
    expect(prices).toContain('por kg ou por litro');
    expect(prices).toContain('aparece como "outra marca"');
  });

  it('não promete o que não cumpre: na semana em que só uma casa comprou num mercado, os preços contam o que ela comprou', () => {
    const prices = section('Preços compartilhados');
    expect(prices).toContain('Ninguém vê de qual casa veio um preço');
    expect(prices).not.toContain('Não entra nada que identifique você');
    // O risco é por semana (as leituras mostram só a semana da compra, e a base junta as casas no mesmo mercado,
    // item e dia de compra), não só no mercado em que nenhuma outra casa compra: um mercado com outras casas em
    // outras semanas também entra.
    expect(prices).toContain('numa semana em que só a sua casa, entre as que usam o Kotii, comprou num mercado');
    expect(prices).not.toContain('num mercado em que só a sua casa usa o Kotii');
    expect(prices).toContain('deduzir o que foi comprado lá naquela semana');
    expect(prices).not.toContain('naquele dia');
  });

  it('a lista aberta: toda casa vê toda a base do estado, a semana e não o dia, e as descrições chegam ao app de quem procura', () => {
    const prices = section('Preços compartilhados');
    for (const part of [
      'base de preços aberta a todas as casas',
      'também os de itens que ela nunca comprou',
      'o dia da compra, que a base guarda mas não mostra a ninguém',
      'ninguém vê o dia da compra, só a semana',
      'Cada preço só aparece na segunda-feira depois da semana em que a nota foi confirmada',
      'a descrição padronizada dos itens da base chega ao app de quem procura',
      'a descrição que tem um número comprido (como um CPF ou um telefone) não sai da base',
      'o do local da casa, em Configurações → Clima da casa',
      'cada um aparece com a semana em que foi visto',
      // A limpeza diária (forget_old_shared_prices): o que as leituras não devolvem mais sai da base.
      'A base apaga sozinha, todo dia, o preço de uma compra de antes das últimas 13 semanas inteiras',
    ]) {
      expect(prices).toContain(part);
    }
    expect(section('Apagar dados e sair')).toContain('saem sozinhos, como todos, quando a semana da compra fica antes das últimas 13 semanas inteiras');
    // O local da casa agora também guarda o estado, e o texto diz para quê.
    const stored = section('O que o app guarda e para quê');
    expect(stored).toContain('o nome do bairro e o estado');
    expect(stored).toContain('O estado também serve para mostrar os preços de outras casas do mesmo estado');
  });

  it('diz que guarda o aceite destes termos: quais versões e quando', () => {
    const account = section('Sua conta e sua casa');
    expect(account).toContain('O app guarda na sua conta quais versões destes termos você aceitou e quando');
    expect(account).toContain('também neste aparelho');
  });

  it('idade: conta só com 18 anos ou mais; crianças entram pela conta de um adulto da casa', () => {
    const account = section('Sua conta e sua casa');
    expect(account).toContain('Só quem tem 18 anos ou mais pode criar uma conta');
    expect(account).toContain('crianças e adolescentes');
    expect(account).toContain('entram pela conta de um adulto da casa, que responde por eles');
    // A tela de entrar e criar conta diz o mesmo antes do link para os termos.
    expect(TERMS_CONSENT).toContain('18 anos ou mais');
  });

  it('diz quem responde pelos dados: a empresa que está sendo criada, e o contato até lá', () => {
    const rights = section('Seus direitos (LGPD)');
    expect(rights).toContain('uma empresa que ainda está sendo criada');
    expect(rights).toContain('o nome e o CNPJ dela entram aqui');
    expect(rights).toContain(`Até lá, pedidos e dúvidas sobre os seus dados vão para o e-mail ${TERMS_CONTACT}.`);
  });

  it('diz para quem vão as fotos e as conversas lidas por IA, e o Pluggy do consultor', () => {
    expect(all).toContain('Anthropic');
    expect(all).toContain('OpenRouter');
    expect(section('Consultor financeiro (beta)')).toContain('MeuPluggy');
    expect(section('Inteligência artificial')).toContain('fora do Brasil');
  });

  it('o resumo que vai ao Nuke diz que leva nomes, remédios e consultas de cada pessoa', () => {
    const ai = section('Inteligência artificial');
    for (const part of ['o seu nome e os dos moradores', 'quem toma cada um', 'de quem é cada uma', 'aniversários', 'orçamento']) {
      expect(ai).toContain(part);
    }
  });

  it('apagar: diz o que não sai pelo app e manda o resto para o contato', () => {
    const erase = section('Apagar dados e sair');
    expect(erase).toContain('os remédios só são arquivados');
    expect(erase).toContain(`Para apagar tudo o que é seu, escreva para ${TERMS_CONTACT}.`);
    // Quem sai deixa a ficha de saúde como dependente.
    expect(section('Sua conta e sua casa')).toContain('vira a ficha de um dependente');
  });

  it('apagar a conta: pelo app, com a senha, o que fica com a casa e o contato para quem não conseguir', () => {
    const erase = section('Apagar dados e sair');
    expect(erase).not.toContain('ainda não tem um botão');
    expect(erase).toContain('use "Apagar minha conta" em Configurações, confirmando com a sua senha');
    expect(erase).toContain('você aparece como "Ex-morador"');
    expect(erase).toContain('A casa em que você é a última pessoa é apagada');
    expect(erase).toContain('Não tem volta.');
    expect(erase).toContain(`Se não conseguir apagar a conta pelo app, escreva para ${TERMS_CONTACT}`);
    expect(section('Sua conta e sua casa')).toContain('sai, é tirado dela ou apaga a conta');
  });

  it('o perfil: data de nascimento e telefone opcionais, só na conta da pessoa, fora da IA e da base de preços', () => {
    const account = section('Sua conta e sua casa');
    expect(account).toContain('A data de nascimento e o telefone são opcionais e ficam só na sua conta');
    expect(account).toContain('os outros moradores não veem');
    expect(account).toContain('não vão para a IA nem para a base de preços compartilhados');
    // O nome é um por pessoa: trocar muda em todas as casas.
    expect(account).toContain('ele muda em todas as suas casas');
    // Apagar a conta leva o perfil junto.
    expect(section('Apagar dados e sair')).toContain('o seu perfil (data de nascimento e telefone)');
    // O resumo que vai ao Nuke não fala de nenhum dos dois.
    expect(section('Inteligência artificial')).not.toMatch(/nascimento|telefone/);
  });

  it('o painel do app: quem mantém o Kotii vê só totais de uso, sem nomes, e-mails ou o que cada casa registrou', () => {
    const stored = section('O que o app guarda e para quê');
    expect(stored).toContain('Quem mantém o Kotii vê só números totais de uso');
    for (const part of [
      'quantas contas e casas existem',
      'de que tipo de aparelho',
      'quanto a IA foi usada',
      'quantas casas usam cada função',
      'quantos registros cada função recebeu nos últimos 30 dias',
    ]) {
      expect(stored).toContain(part);
    }
    expect(stored).toContain('registros de entrada do serviço de login');
    // A abertura da casa (household_sessions) é a fonte principal de "ativa": os termos dizem que ela é usada.
    expect(stored).toContain('quando cada pessoa abriu a casa no app');
    for (const part of ['quantas voltaram depois do primeiro dia', 'os avisos do navegador', 'os aceites dos termos']) {
      expect(stored).toContain(part);
    }
    expect(stored).toContain('sem nomes, sem e-mails e sem o que cada casa registrou');
    // Os recados são outro canal, que a própria pessoa usa (pelo Nuke ou em Configurações): os números continuam só totais.
    expect(stored).toContain('A exceção são os recados que você mesmo mandar, pelo Nuke ou em Configurações, que chegam com o seu e-mail');
  });

  it('os recados, pelo Nuke ou em Configurações: só com o toque, guardados com a conta, o que quem mantém o Kotii lê, e saem com ela', () => {
    const ai = section('Inteligência artificial');
    // Pelo Nuke: ele prepara, e nada vai sem o toque.
    expect(ai).toContain('ou pede para mandar um recado, ele prepara o recado e mostra o texto, que só vai depois do seu toque em "Enviar"');
    // Em Configurações: a pessoa escreve, e o texto não passa por IA.
    expect(ai).toContain('Em Configurações, você mesmo escreve o recado, e ele vai direto, sem passar por IA');
    // O que fica guardado e quem lê é o mesmo dos dois jeitos.
    expect(ai).toContain('Dos dois jeitos, o recado fica guardado com a sua conta');
    expect(ai).toContain('quem mantém o Kotii lê o texto, o tipo de aparelho e a versão do app, e vê o seu e-mail para poder responder');
    expect(ai).toContain('Nada da casa vai junto além do que estiver escrito no recado');
    expect(ai).not.toContain('pelo Nuke');
    // A conversa continua só no aparelho; o recado é a parte que a pessoa manda.
    expect(ai).toContain('A conversa com o Nuke fica guardada só no seu aparelho');
    expect(section('Apagar dados e sair')).toContain(
      'os avisos do navegador e os recados que você mandou (pelo Nuke ou em Configurações). Não tem volta.',
    );
  });

  it('o nome padrão dos mercados: só o CNPJ vai à BrasilAPI, nada de pessoa, e a moderação não sabe de qual casa', () => {
    const names = section('Nomes dos mercados');
    expect(names).toContain('mandando só o CNPJ do mercado');
    expect(names).toContain('BrasilAPI');
    expect(names).toContain('Quando a empresa tem nome fantasia, ele vira o nome padrão');
    expect(names).toContain('quem mantém o Kotii escolhe o nome');
    expect(names).toContain('Do cadastro de MEI, de empresário individual e dos outros cadastros de pessoa, o app não guarda nada');
    expect(names).toContain('Em quantas casas o mercado aparece, só vê quando são 5 ou mais');
    expect(names).toContain('só vê os que 5 casas ou mais deram, com quantas casas deram cada nome. Não vê quais casas são.');
    expect(names).toContain('O nome que a sua casa der a um mercado vale para ela acima do nome padrão');
  });

  it('a lista aberta de preços (24/11/2026) é uma mudança importante: o aviso volta para todo mundo', () => {
    // O que se compartilha entre casas e quem vê mudou (toda casa vê toda a base do estado, e as descrições chegam ao
    // app de quem procura): o aceite é o da mesma data do texto.
    expect(TERMS_ACCEPT_VERSION).toBe('2026-11-24');
    expect(TERMS_VERSION >= '2026-11-24').toBe(true);
    expect(termsNotice(['2026-11-14'])).toBe('mudou');
    expect(termsNotice(['2026-11-24'])).toBeNull();
  });

  it('a foto de produto no "Escanear" é um envio novo à IA: o texto diz', () => {
    // Quem aceitou a versão de antes (a do código de barras) via o aviso de novo: a foto de produto ou de prateleira
    // também vai para a IA.
    expect(termsNotice(['2026-10-24'])).toBe('mudou');
    const ai = section('Inteligência artificial');
    expect(ai).toContain('dizer o que há na foto que você tira no "Escanear" (uma nota, um produto ou uma prateleira com vários produtos)');
    // O que a foto pode mostrar, que ela não fica guardada, e que nada entra sem o toque.
    expect(ai).toContain('Essa foto pode mostrar o que há na sua casa, então enquadre só os produtos');
    expect(ai).toContain('Ela não fica guardada: é apagada logo depois de lida');
    expect(ai).toContain('só entram na despensa ou na lista quando você toca para guardar');
  });

  it('os prazos de troca da casa são dado guardado, mas não mudam o que é compartilhado nem o que vai para a IA', () => {
    // A mesma data de excluir produto e da lista aberta de preços (2026-11-24, o dia do merge): as frases saem juntas.
    // Os prazos de troca, sozinhos, não trariam o aviso de volta; quem traz é a lista aberta.
    expect(TERMS_VERSION >= '2026-11-24').toBe(true);
    expect(termsNotice([TERMS_ACCEPT_VERSION])).toBeNull();
    const stored = section('O que o app guarda e para quê');
    expect(stored).toContain('despensa (com o que foi para o congelador), cardápio, os prazos de troca dos itens da casa (escova de dente, refil do filtro…), tarefas e pontos');
  });

  it('excluir o produto que não está em nenhuma nota é uma mudança de texto: a versão muda, e o aceite que volta o aviso é o da lista aberta', () => {
    expect(TERMS_VERSION >= '2026-11-24').toBe(true);
    // Excluir produto, sozinho, não traria o aviso de volta: o aceite de 2026-11-24 é o da lista aberta de preços.
    expect(termsNotice(['2026-11-24'])).toBeNull();
    const erase = section('Apagar dados e sair');
    expect(erase).toContain('gás, água e ração, e os produtos que não estão em nenhuma nota.');
    expect(erase).toContain('e os produtos que estão em alguma nota, os mercados e os históricos');
  });

  it('guardar menos (08/12/2026) é mudança de texto: a versão muda, e o aviso não volta', () => {
    // As fotos das notas saem logo depois da leitura, o CPF sai do nome do mercado, as idas ao mercado expiram e o painel e a
    // moderação não mostram números de menos de 5 casas: o app passa a guardar e a mostrar menos, nada novo.
    expect(TERMS_VERSION >= '2026-12-08').toBe(true);
    expect(TERMS_ACCEPT_VERSION).toBe('2026-11-24');
    expect(termsNotice(['2026-11-24'])).toBeNull();
    const stored = section('O que o app guarda e para quê');
    expect(stored).toContain('o nome do mercado sem o CPF que a nota de um microempreendedor às vezes traz nele');
    expect(stored).toContain('A foto de uma nota fiscal sai de lá logo depois que a IA a lê: a nota não guarda foto.');
    expect(stored).toContain('qualquer outro número que vem de menos de 5 casas ou pessoas aparece para ele só como “menos de 5”');
    // Os totais da base ficam exatos de propósito (app_dashboard): os termos não prometem esconder esses.
    expect(stored).toContain('Ficam exatos só os totais da base (quantas contas e casas existem, quantas são novas, também por dia, quantas pessoas abriram o app em cada dia e nos últimos dias e quantas mensagens o Nuke recebeu em cada dia)');
    const ai = section('Inteligência artificial');
    expect(ai).toContain('a de uma nota fiscal é apagada logo depois da leitura, e o rascunho fica só com o que a IA leu)');
    expect(ai).not.toContain('enquanto a nota é rascunho');
    expect(ai).not.toContain('(a foto fica guardada)');
    const reminders = section('Avisos');
    expect(reminders).toContain('Não há histórico de idas: uma vez por dia, o servidor apaga sozinho a ida que já passou de 7 dias');
    expect(reminders).toContain('A ida fica no máximo uns 8 dias, e o registro, uns 2.');
    expect(section('Apagar dados e sair')).not.toContain('idas ao mercado');
  });

  it('o PDF do exame (09/12/2026): guardado como as fotos e lido pela IA como elas; a versão muda, e o aviso não volta', () => {
    // O exame já mandava o laudo (em foto) à IA e o guardava: o PDF é o mesmo documento em outro formato. O texto diz que
    // o PDF vai inteiro ao modelo: a função trava o leitor do próprio modelo, nunca o OCR de um terceiro.
    expect(TERMS_ACCEPT_VERSION).toBe('2026-11-24');
    expect(termsNotice(['2026-11-24'])).toBeNull();
    expect(section('O que o app guarda e para quê')).toContain(
      'As fotos, e o PDF que a casa anexa a um exame, ficam num armazenamento privado da casa.',
    );
    const ai = section('Inteligência artificial');
    expect(ai).toContain('de um exame (ou o PDF do exame)');
    expect(ai).toContain('Nesses casos a foto (ou o PDF), ou a sua mensagem, é enviada a um provedor de IA');
    expect(ai).toContain('o PDF vai inteiro a esse modelo, sem passar por outro leitor de PDF.');
    expect(ai).not.toContain('leitor de PDF dela');
    expect(ai).toContain('(a foto ou o PDF de um exame, e a foto de uma ficha de treino ou de um plano de dieta, ficam guardados;');
  });

  it('manda a pessoa para Configurações (a aba "Ajustes"), não mais para a aba Família, que deixou de existir', () => {
    expect(all).not.toContain('aba Família');
    // A primeira vez que o texto fala de Configurações diz o nome que a barra de abas mostra.
    expect(all.slice(all.indexOf('Configurações')).startsWith('Configurações (a aba "Ajustes")')).toBe(true);
    expect(section('Inteligência artificial')).toContain('Configurações mostra quanto já foi usado, em "Uso da IA neste mês"');
    expect(section('Apagar dados e sair')).toContain('Sair da casa ("Sair desta casa", em Configurações) tira o seu acesso a ela');
  });

  it('diz que uma mudança importante é avisada no app', () => {
    expect(section('Mudanças e contato')).toContain('o app avisa na tela Hoje');
  });
});

describe('aviso dos termos', () => {
  it('quem nunca aceitou vê "Leia os termos"; quem aceitou uma versão anterior, "mudaram"', () => {
    expect(termsNotice([], '2026-10-20')).toBe('primeira');
    expect(termsNotice(['2026-10-19'], '2026-10-20')).toBe('mudou');
    expect(TERMS_NOTICE_TEXT.primeira.title).toBe('Leia os termos de uso e privacidade');
    expect(TERMS_NOTICE_TEXT.mudou.title).toBe('Os termos de uso e privacidade mudaram');
  });

  it('com o aceite desta versão, ou de uma mais nova (aceita num app mais novo), não há aviso', () => {
    expect(termsNotice(['2026-10-19', '2026-10-20'], '2026-10-20')).toBeNull();
    expect(termsNotice(['2026-12-01'], '2026-10-20')).toBeNull();
    expect(termsNotice([TERMS_ACCEPT_VERSION])).toBeNull();
  });
});
