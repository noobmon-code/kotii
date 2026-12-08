// Termos de uso e privacidade: o texto que a tela app/termos mostra e a versão dele. O texto descreve o que o
// app faz de verdade (quem vê o quê, o que vai para a IA, o que entra na base de preços comum); mudou o app,
// muda o texto e a versão. O aceite de cada pessoa fica no banco (terms_acceptances, pela accept_terms, ver
// data/terms): é um aviso, nunca uma trava.

import { formatBRDate } from './dates';

/** Data da versão do texto (AAAA-MM-DD). Muda a cada mudança no texto. */
export const TERMS_VERSION = '2026-12-08';

/**
 * A versão que a pessoa aceita (AAAA-MM-DD). Só muda numa mudança importante (o que é guardado, compartilhado
 * entre casas ou mandado para a IA ou outros serviços, quem responde pelos dados, quem pode ter conta): aí o
 * aviso da tela Hoje volta para todo mundo. Corrigir uma palavra muda só a TERMS_VERSION.
 */
export const TERMS_ACCEPT_VERSION = '2026-11-24';

/** O aviso dos termos: para quem nunca aceitou nenhuma versão, ou para quem aceitou uma anterior. */
export type TermsNotice = 'primeira' | 'mudou';

/**
 * Qual aviso mostrar, pelas versões que a pessoa já aceitou; null: nenhum. Uma versão mais nova que a deste
 * app (aceita num app mais novo, em outro aparelho) também vale: as versões são datas e se comparam como texto.
 */
export function termsNotice(accepted: readonly string[], version: string = TERMS_ACCEPT_VERSION): TermsNotice | null {
  if (accepted.some((v) => v >= version)) return null;
  return accepted.length ? 'mudou' : 'primeira';
}

export const TERMS_NOTICE_TEXT: Record<TermsNotice, { title: string; message: string }> = {
  primeira: {
    title: 'Leia os termos de uso e privacidade',
    message:
      'Eles contam o que o Kotii guarda, quem da casa vê o quê, o que vai para a IA e o que entra na base de preços comum. Continuar usando o app é concordar com eles.',
  },
  mudou: {
    title: 'Os termos de uso e privacidade mudaram',
    message: 'Veja o que o Kotii diz agora sobre os seus dados. Continuar usando o app é concordar com a versão nova.',
  },
};

export const TERMS_TITLE = 'Termos de uso e privacidade';

/** O e-mail para dúvidas, pedidos da LGPD e para apagar a conta. */
export const TERMS_CONTACT = 'andrebarbusci@gmail.com';

/** "Versão de 18/10/2026". */
export function termsVersionLabel(version: string = TERMS_VERSION): string {
  return `Versão de ${formatBRDate(version)}`;
}

/** O aviso da tela de entrar e criar conta, antes do link para os termos. */
export const TERMS_CONSENT = 'Ao continuar, você confirma que tem 18 anos ou mais e concorda com os';

export interface TermsSection {
  title: string;
  paragraphs: string[];
}

export const TERMS_SECTIONS: TermsSection[] = [
  {
    title: 'O que é o Kotii',
    paragraphs: [
      'O Kotii é um app para organizar a casa em família: listas de compras, notas fiscais e preços, despensa, tarefas, aparelhos, documentos, saúde e finanças. Ao criar uma conta ou continuar usando o app, você concorda com estes termos.',
      'O app está em desenvolvimento e é oferecido como está. As contas e previsões (preços, estimativas da lista, validade, gás, remédios acabando, resumo de gastos) ajudam a decidir, mas podem errar: confira o que for importante. O Kotii não dá orientação médica nem consultoria financeira profissional.',
    ],
  },
  {
    title: 'Sua conta e sua casa',
    paragraphs: [
      'Só quem tem 18 anos ou mais pode criar uma conta. Os dados de crianças e adolescentes, e de quem não usa o app, entram pela conta de um adulto da casa, que responde por eles.',
      'A conta é feita com e-mail e senha. Guarde a senha só com você; se esquecer, o app manda uma mensagem para o seu e-mail para criar uma senha nova.',
      'O app guarda na sua conta quais versões destes termos você aceitou e quando (ao criar a conta, ao entrar sem ter aceitado nenhuma ou ao tocar em "Entendi"), e guarda essas versões também neste aparelho.',
      'Em Configurações (a aba "Ajustes") ficam o seu perfil e o tema do app. O seu nome é como os moradores veem você, e ele muda em todas as suas casas. A data de nascimento e o telefone são opcionais e ficam só na sua conta: os outros moradores não veem, e eles não vão para a IA nem para a base de preços compartilhados. O tema (claro, escuro ou o do celular) fica guardado só neste aparelho.',
      'Os dados ficam numa casa. Quem entra com o código de convite vê e edita tudo o que é da casa: listas, notas, despensa, tarefas, saúde, documentos e finanças. Só convide quem pode ver isso. Uma conta pode estar em até 5 casas, e cada casa só vê os próprios dados.',
      'Quem cria a casa é o responsável por ela: pode trocar o código de convite e tirar moradores. Se o responsável sai, a casa passa para o morador mais antigo.',
      `O que um morador registrou continua com a casa depois que ele sai, é tirado dela ou apaga a conta, inclusive a ficha de saúde dele: ela vira a ficha de um dependente, que os outros moradores continuam vendo e editando, e que quem saiu não consegue mais apagar. Se não quiser que fique, apague antes de sair o que o app deixa apagar (veja "Apagar dados e sair") e peça o resto pelo e-mail ${TERMS_CONTACT}.`,
    ],
  },
  {
    title: 'O que o app guarda e para quê',
    paragraphs: [
      'O app guarda o que você e a sua casa registram, para mostrar de volta e fazer as contas dele: notas fiscais (mercado, CNPJ, data, itens e preços; o nome do mercado sem o CPF que a nota de um microempreendedor às vezes traz nele), listas de compras, despensa (com o que foi para o congelador), cardápio, os prazos de troca dos itens da casa (escova de dente, refil do filtro…), tarefas e pontos, aparelhos e prestadores, documentos (número, validade e fotos), saúde (fichas das pessoas e dos pets, remédios, consultas, vacinas, exames, treino e dieta) e finanças (gastos, contas, orçamento e quem pagou o quê).',
      'Tudo fica no Supabase, o serviço de banco de dados e de login que o Kotii usa, com regras que deixam cada casa ler só o que é dela. As fotos ficam num armazenamento privado da casa. A foto de uma nota fiscal sai de lá depois que a nota é confirmada ou descartada, ou logo depois da leitura, quando mostra o CPF de alguém. O aparelho guarda uma cópia do que você abriu, para o app abrir sem internet.',
      'Dados de saúde são sensíveis. Qualquer morador da casa pode registrá-los, inclusive sobre você ou sobre quem não usa o app (crianças, idosos, pets), e todos os moradores os veem. Eles servem às funções de saúde do app e ao Nuke, como explicado abaixo.',
      'Para a previsão do tempo, a casa pode informar o CEP ou usar a localização do aparelho. O app guarda a localização da casa só aproximada (cerca de 1 km), o nome do bairro e o estado, não o endereço. Para isso ele consulta serviços públicos de CEP e de mapa (ViaCEP, BrasilAPI e OpenStreetMap) e de previsão do tempo (Open-Meteo), mandando só o CEP ou as coordenadas. O estado também serve para mostrar os preços de outras casas do mesmo estado (veja "Preços compartilhados").',
      'Para ler uma nota pelo QR code, o app consulta a página pública da Sefaz daquela nota.',
      'Quem mantém o Kotii vê só números totais de uso (quantas contas e casas existem, quantas pessoas abriram o app nos últimos dias, quantas voltaram depois do primeiro dia e de que tipo de aparelho, quanto a IA foi usada, quantas casas usam cada função e quantos registros cada função recebeu nos últimos 30 dias, e quantas pessoas aceitaram os termos, ligaram os avisos do navegador ou estão num beta), contados a partir dos registros de entrada do serviço de login e do que o app já guarda para funcionar (quando cada pessoa abriu a casa no app, os avisos do navegador, os aceites dos termos e o que as casas registram), sem nomes, sem e-mails e sem o que cada casa registrou. Ficam exatos só os totais da base (quantas contas e casas existem, quantas são novas, também por dia, quantas pessoas abriram o app em cada dia e nos últimos dias e quantas mensagens o Nuke recebeu em cada dia); qualquer outro número que vem de menos de 5 casas ou pessoas aparece para ele só como “menos de 5”, para não apontar uma família. A exceção são os recados que você mesmo mandar, pelo Nuke ou em Configurações, que chegam com o seu e-mail (veja "Inteligência artificial").',
      'O Kotii não vende os seus dados e não mostra anúncios.',
    ],
  },
  {
    title: 'Inteligência artificial',
    paragraphs: [
      'Algumas funções usam IA: ler a foto de uma nota fiscal, de um exame, de uma ficha de treino ou de um plano de dieta, dizer o que há na foto que você tira no "Escanear" (uma nota, um produto ou uma prateleira com vários produtos), sugerir o produto de cada item da nota e conversar com o Nuke (que também monta o cardápio da semana). Nesses casos a foto, ou a sua mensagem, é enviada a um provedor de IA para ser lida: a Anthropic (Claude) ou a OpenRouter, que repassa ao modelo configurado. Esses provedores ficam fora do Brasil, então essas fotos e mensagens são tratadas no exterior.',
      'Junto com cada mensagem ao Nuke vai um resumo da casa: o nome da casa, o seu nome e os dos moradores; os remédios do dia e quem toma cada um, o estoque e as receitas dos remédios; as consultas e de quem é cada uma; os compromissos e aniversários da semana; as tarefas e quem faz; a despensa e os itens vencendo; gás, água e ração; as listas e o cardápio; as contas, os gastos do mês e o orçamento; os documentos e as garantias.',
      'A IA pode errar. O que ela lê de uma foto vira um rascunho, que a casa vê e que você revisa antes de valer (a foto de um exame, de uma ficha de treino ou de um plano de dieta fica guardada; a de uma nota fiscal, só enquanto a nota é rascunho: descartada a nota, ela é apagada na hora, e confirmada, na limpeza que roda de hora em hora; e nem isso quando a IA vê nela o CPF de alguém: aí ela é apagada logo depois da leitura), e o Nuke só põe algo na lista, cria uma tarefa ou lança um gasto quando você toca para confirmar. A conversa com o Nuke fica guardada só no seu aparelho. As fotos de documentos não passam por IA.',
      'A foto de um produto ou de uma prateleira, tirada no "Escanear", vai para a IA só para ela dizer quais produtos aparecem. Essa foto pode mostrar o que há na sua casa, então enquadre só os produtos. Ela não fica guardada: é apagada logo depois de lida. Os produtos achados aparecem na tela para você conferir, e só entram na despensa ou na lista quando você toca para guardar.',
      'Um recado a quem faz o Kotii (um problema, uma sugestão ou um elogio sobre o app) pode sair de dois jeitos. Quando você fala do próprio app com o Nuke, ou pede para mandar um recado, ele prepara o recado e mostra o texto, que só vai depois do seu toque em "Enviar". Em Configurações, você mesmo escreve o recado, e ele vai direto, sem passar por IA. Dos dois jeitos, o recado fica guardado com a sua conta, e quem mantém o Kotii lê o texto, o tipo de aparelho e a versão do app, e vê o seu e-mail para poder responder. Nada da casa vai junto além do que estiver escrito no recado.',
      'O uso de IA tem limite por mês; Configurações mostra quanto já foi usado, em "Uso da IA neste mês".',
    ],
  },
  {
    title: 'Consultor financeiro (beta)',
    paragraphs: [
      'O consultor só existe para quem foi convidado para o beta. Os extratos chegam pela Pluggy, pelo app MeuPluggy, onde você mesmo conecta os seus bancos; o Kotii só lê, não faz pagamentos nem transferências. Esses dados só você vê: o resto da casa, não.',
      'Os CPFs que aparecem nos lançamentos não são guardados: o app guarda um código embaralhado que não volta a ser o CPF e tira o CPF das descrições.',
      'A conversa do consultor usa só a Anthropic (Claude) e recebe números já calculados, sem CPF, número de conta ou agência, linha de boleto ou o nome de quem recebeu Pix ou transferência; gastos de saúde vão só como total. Essa conversa não é gravada: fica na memória do app enquanto ele está aberto.',
      'Desconectar um banco no consultor apaga do Kotii os lançamentos dele. No MeuPluggy a conexão continua: para encerrá-la, é lá.',
    ],
  },
  {
    title: 'Preços compartilhados',
    paragraphs: [
      'Toda casa contribui e toda casa vê. Quando você confirma uma nota lida pelo app (pelo QR code ou pela foto), os preços que o app leu nela entram numa base de preços aberta a todas as casas do Kotii: o mercado (pelo CNPJ, com o nome impresso na nota, sem o CPF que às vezes vem nele, e, quando a nota tem chave de acesso, o estado), a descrição de cada item padronizada (sem acentos e em maiúsculas), o código de barras do produto, quando a nota traz, a unidade, o tamanho da embalagem que o app leu na descrição (só na nota lida pelo QR code, quando ela diz, como "5 kg" ou "12 x 350 ml"), o preço e o dia da compra, que a base guarda mas não mostra a ninguém: as outras casas veem só a semana da compra. A base apaga sozinha, todo dia, o preço de uma compra de antes das últimas 13 semanas inteiras (de segunda a domingo), que ninguém vê mais. O código de barras é o número impresso na embalagem, o mesmo em qualquer loja: com ele, o app acha o mesmo produto em outra rede, mesmo quando a nota de lá o descreve de outro jeito. O código que o mercado dá aos próprios produtos (como o da balança) não entra.',
      'Qualquer casa vê esses preços, também os de itens que ela nunca comprou: para o item da sua lista de compras que ainda não tem preço na casa, o app procura na base o mesmo item, de qualquer marca, nos mercados do estado onde a casa compra (o das notas lidas pelo app ou o do local da casa, em Configurações → Clima da casa), e mostra o menor preço que achou em cada mercado na semana mais recente, marcado como de outras casas. No item sem marca da lista, com o mercado escolhido e no "Onde comprar", o app também procura ali as outras marcas do mesmo item que a casa já compra, para fazer a conta pela mais barata por kg ou por litro; a marca que só outras casas compraram aparece como "outra marca". Para isso, a descrição padronizada dos itens da base chega ao app de quem procura, que a usa só para reconhecer o mesmo item e não a mostra na tela; a descrição que tem um número comprido (como um CPF ou um telefone) não sai da base.',
      'Ninguém vê de qual casa veio um preço: não entra quem comprou, nem de qual casa, nem a nota, a quantidade que você levou, o total ou a hora, e ninguém vê o dia da compra, só a semana (de segunda a domingo). Cada preço só aparece na segunda-feira depois da semana em que a nota foi confirmada. A mesma coisa comprada no mesmo mercado no mesmo dia por duas casas vira uma linha só: não dá para saber quem são as casas que viram um preço, nem quantas são.',
      'Mas, numa semana em que só a sua casa, entre as que usam o Kotii, comprou num mercado (o que é comum num mercado pequeno, e mais ainda enquanto poucas casas usam o app), os preços daquele mercado naquela semana são os da sua compra: qualquer pessoa que use o Kotii pode ver esses preços e deduzir o que foi comprado lá naquela semana.',
      'Ficam de fora as notas digitadas à mão, os remédios (e a nota inteira que tenha remédio), as compras em farmácia, os suplementos, os primeiros socorros, os itens de higiene pessoal e o que o app não reconheceu. Também fica na casa o que você corrige na revisão: a linha redigitada, o preço ou a unidade corrigidos, a linha acrescentada e quantos vêm na embalagem, quando você responde; e a nota lida pela foto em que você troca o mercado ou a data não entra.',
      'Os preços de outras casas não são em tempo real: cada um aparece com a semana em que foi visto. Eles vêm das notas de outras pessoas e podem não valer mais.',
      'O compartilhamento faz parte do app e não tem como desligar; a nota digitada à mão não entra na base. Excluir uma nota não retira os preços que ela já deu, porque nada liga uma coisa à outra.',
    ],
  },
  {
    title: 'Nomes dos mercados',
    paragraphs: [
      'A nota traz o mercado com a razão social do CNPJ, que nem sempre é o nome que a gente conhece. Por isso, cada mercado com CNPJ ganha um nome padrão, o mesmo em todas as casas do Kotii que não deram outro nome a ele. O nome que a sua casa der a um mercado vale para ela acima do nome padrão.',
      'Para achar o nome padrão, o app consulta o cadastro público da Receita Federal pela BrasilAPI, mandando só o CNPJ do mercado. Quando a empresa tem nome fantasia, ele vira o nome padrão. Quando não tem, quem mantém o Kotii escolhe o nome, ou fica com o da nota. Do cadastro de MEI, de empresário individual e dos outros cadastros de pessoa, o app não guarda nada, porque eles trazem o nome da pessoa.',
      'Para escolher, quem mantém o Kotii vê de cada mercado o CNPJ, o nome e o endereço impressos nas notas, o que a Receita diz da empresa. Em quantas casas o mercado aparece, só vê quando são 5 ou mais (com menos, vê só que são menos de 5). Dos nomes que as casas deram a ele, só vê os que 5 casas ou mais deram, com quantas casas deram cada nome. Não vê quais casas são.',
      'Os preços de outras casas aparecem com o nome padrão do mercado, quando ele tem um.',
    ],
  },
  {
    title: 'Avisos',
    paragraphs: [
      'No celular, os avisos (remédios, contas, tarefas, consultas, clima e outros) são agendados no próprio aparelho. No navegador, se você ligar os avisos, a agenda deles, com o texto de cada um, fica guardada no servidor para ser entregue na hora pelo serviço de notificações do navegador. Sair da conta tira os avisos daquele aparelho.',
      'O "Estou indo ao mercado" guarda no servidor quem avisou, quando e de qual lista, para a casa ver a ida por 2 horas e para mandar o aviso aos navegadores dos outros moradores. Não há histórico de idas: uma vez por dia, o servidor apaga sozinho a ida que já passou de 7 dias e o registro de quem avisou que já passou de 24 horas (ele só serve para o limite de avisos). A ida fica no máximo uns 8 dias, e o registro, uns 2.',
    ],
  },
  {
    title: 'Apagar dados e sair',
    paragraphs: [
      'Nas telas do app dá para excluir notas fiscais e itens delas, itens das listas, tarefas, aparelhos, prestadores e serviços, documentos, gastos, contas, consultas, vacinas, exames, fichas de treino e de dieta, compromissos, fichas de pessoas e pets, gás, água e ração, e os produtos que não estão em nenhuma nota.',
      'Nem tudo sai assim: os remédios só são arquivados; apagar a ficha de uma pessoa não apaga os remédios dela; o item da despensa fica marcado como consumido; e os produtos que estão em alguma nota, os mercados e os históricos (compras, tarefas feitas, pontos trocados e treinos feitos) ficam com a casa.',
      `Para apagar tudo o que é seu, escreva para ${TERMS_CONTACT}.`,
      'Sair da casa ("Sair desta casa", em Configurações) tira o seu acesso a ela; o que você registrou continua com a casa. Se você é a última pessoa, sair apaga a casa e tudo o que ela tem, para sempre: listas, notas, despensa, tarefas, saúde, documentos e fotos.',
      'Sair da conta só desconecta este aparelho; não apaga nada.',
      'Para apagar a conta, use "Apagar minha conta" em Configurações, confirmando com a sua senha. Antes, o app mostra o que acontece com cada casa. A conta sai de todas as suas casas, como ao sair de cada uma: o que você registrou continua com a casa, e nos acertos da divisão de gastos você aparece como "Ex-morador". A casa em que você é a última pessoa é apagada, com tudo o que ela tem. Saem também o seu login, o seu perfil (data de nascimento e telefone), o consultor financeiro (os bancos conectados e os lançamentos), os avisos do navegador e os recados que você mandou (pelo Nuke ou em Configurações). Não tem volta.',
      `Se não conseguir apagar a conta pelo app, escreva para ${TERMS_CONTACT} a partir do e-mail da conta.`,
      'Os preços que já entraram na base compartilhada não saem com a casa nem com a conta, porque não estão ligados a você nem à casa; saem sozinhos, como todos, quando a semana da compra fica antes das últimas 13 semanas inteiras.',
    ],
  },
  {
    title: 'Seus direitos (LGPD)',
    paragraphs: [
      `Quem responde pelos dados: o Kotii vai ser mantido por uma empresa que ainda está sendo criada. Quando ela existir, o nome e o CNPJ dela entram aqui. Até lá, pedidos e dúvidas sobre os seus dados vão para o e-mail ${TERMS_CONTACT}.`,
      `Pela Lei Geral de Proteção de Dados (Lei 13.709/2018), você pode pedir a confirmação de que tratamos os seus dados, o acesso a eles, a correção, a cópia em formato portátil, a informação de com quem são compartilhados, a exclusão e a revogação do consentimento. Peça pelo e-mail ${TERMS_CONTACT}.`,
    ],
  },
  {
    title: 'Mudanças e contato',
    paragraphs: [
      'Quando estes termos mudarem, a data da versão abaixo muda junto. Se a mudança for importante, o app avisa na tela Hoje, com um link para o texto novo.',
      `Dúvidas, pedidos ou problemas: ${TERMS_CONTACT}.`,
    ],
  },
];
