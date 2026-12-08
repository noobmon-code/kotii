import { assert, assertEquals } from '@std/assert';

import { isSefazUrl, pageAccessKey, parseBRNumber, parseNfceHtml } from './parse.ts';

// Leiaute do Portal da NFC-e (consulta pelo QR code), resumido.
const PAGE = `
<div id="conteudo">
  <div class="txtCenter">
    <div id="u20" class="txtTopo">SUPERMERCADO BOM PRE&Ccedil;O LTDA</div>
    <div class="text">CNPJ:  12.345.678/0001-99</div>
    <div class="text">RUA DAS FLORES, 100, , CENTRO, S&Atilde;O PAULO, SP</div>
  </div>
  <table id="tabResult" cellspacing="0" cellpadding="0" align="center">
    <tr id="Item + 1">
      <td valign="top"><span class="txtTit">ARROZ T.JOAO TP1 5KG</span><span class="RCod">(Código: 7891234567890 )</span><br />
        <span class="Rqtd"><strong>Qtde.:</strong>1</span><span class="RUN"><strong>UN: </strong>UN</span>
        <span class="RvlUnit"><strong>Vl. Unit.:</strong>&nbsp;24,9</span></td>
      <td align="right" valign="top" class="txtTit noWrap">Vl. Total<br /><span class="valor">24,90</span></td>
    </tr>
    <tr id="Item + 2">
      <td valign="top"><span class="txtTit">P&Atilde;O FRANC&Ecirc;S KG</span><span class="RCod">(Código: 2000123 )</span><br />
        <span class="Rqtd"><strong>Qtde.:</strong>0,325</span><span class="RUN"><strong>UN: </strong>KG</span>
        <span class="RvlUnit"><strong>Vl. Unit.:</strong>&nbsp;16,9</span></td>
      <td align="right" valign="top" class="txtTit noWrap">Vl. Total<br /><span class="valor">5,49</span></td>
    </tr>
  </table>
  <div id="totalNota" class="txtRight">
    <div id="linhaTotal"><label>Qtd. total de itens:</label><span class="totalNumb">2</span></div>
    <div id="linhaTotal"><label>Valor total R$:</label><span class="totalNumb">1.030,39</span></div>
    <div id="linhaTotal" class="linhaShade"><label>Valor a pagar R$:</label><span class="totalNumb txtMax">1.030,39</span></div>
  </div>
  <div id="infos"><ul><li><strong>Número: </strong>12345<strong> Série: </strong>1<strong> Emissão: </strong>20/09/2026 10:15:32 - Via Consumidor</li></ul></div>
</div>`;

Deno.test('lê mercado, itens, total e data da consulta pública', () => {
  const page = parseNfceHtml(PAGE);
  assertEquals(page.store, {
    name: 'SUPERMERCADO BOM PREÇO LTDA',
    cnpj: '12345678000199',
    address: 'RUA DAS FLORES, 100, , CENTRO, SÃO PAULO, SP',
  });
  assertEquals(page.issuedAtLocal, '2026-09-20T10:15:32');
  assertEquals(page.total, 1030.39);
  assertEquals(page.items, [
    { description: 'ARROZ T.JOAO TP1 5KG', code: '7891234567890', quantity: 1, unit: 'UN', unitPrice: 24.9, totalPrice: 24.9 },
    { description: 'PÃO FRANCÊS KG', code: '2000123', quantity: 0.325, unit: 'KG', unitPrice: 16.9, totalPrice: 5.49 },
  ]);
});

Deno.test('o nome do mercado sai sem o CPF que a razão social do MEI traz; só o CPF não é nome', () => {
  const named = (topo: string) => parseNfceHtml(PAGE.replace('SUPERMERCADO BOM PRE&Ccedil;O LTDA', topo)).store.name;
  assertEquals(named('JO&Atilde;O DA SILVA 12345678901'), 'JOÃO DA SILVA');
  // O espaço sem quebra da página (&nbsp;) vira espaço antes: o CPF também é achado assim.
  assertEquals(named('JOAO DA SILVA&nbsp;123&nbsp;456&nbsp;789&nbsp;01'), 'JOAO DA SILVA');
  assertEquals(named('JOAO DA SILVA (CPF: 123.456.789-01)'), 'JOAO DA SILVA');
  assertEquals(named('123.456.789-01'), null);
  // O CNPJ e o resto do nome ficam como a página mostra.
  assertEquals(named('MERCADO BOM 12.345.678/0001-99'), 'MERCADO BOM 12.345.678/0001-99');
});

Deno.test('o código do produto vem pela chave do banco, com as letras: dois códigos diferentes não viram o mesmo', () => {
  const row = (code: string) => `
    <tr><td><span class="txtTit">ITEM</span><span class="RCod">${code}</span>
      <span class="Rqtd"><strong>Qtde.:</strong>1</span><span class="RUN"><strong>UN: </strong>UN</span>
      <span class="RvlUnit"><strong>Vl. Unit.:</strong>&nbsp;1</span></td>
      <td class="txtTit noWrap">Vl. Total<br /><span class="valor">1,00</span></td></tr>`;
  const html = `<table id="tabResult">${
    [
      '(Código: 250474 )',
      '(Código: A-123 )',
      '(Código: B123)',
      '(C&oacute;digo: pç 7 )',
      'X9',
      '(Código: )',
      `(Código: ${'9'.repeat(61)} )`,
    ].map(row).join('')
  }</table>`;
  assertEquals(parseNfceHtml(html).items.map((item) => item.code), ['250474', 'A123', 'B123', 'PC7', 'X9', null, null]);
});

Deno.test('página sem itens (verificação, erro) volta vazia', () => {
  const page = parseNfceHtml('<html><body><h1>Digite o código da imagem</h1></body></html>');
  assertEquals(page.items, []);
  assertEquals(page.total, null);
});

Deno.test('números no formato brasileiro', () => {
  assertEquals(parseBRNumber('1.234,56'), 1234.56);
  assertEquals(parseBRNumber('Qtde.: 0,325'), 0.325);
  assertEquals(parseBRNumber('abc'), null);
});

Deno.test('só busca em sites de Sefaz', () => {
  assert(isSefazUrl('https://www.nfce.fazenda.sp.gov.br/NFCeConsultaPublica/Paginas/ConsultaQRCode.aspx?p=1'));
  assert(isSefazUrl('http://www4.fazenda.rj.gov.br/consultaNFCe/QRCode?p=1'));
  assert(!isSefazUrl('https://example.com/?p=1'));
  assert(!isSefazUrl('https://gov.br.example.com/'));
  assert(!isSefazUrl('https://sefaz.gov.br:8443/x'));
  // A única porta aceita: a 444 da consulta de Pernambuco, em https.
  assert(isSefazUrl('https://nfce.sefaz.pe.gov.br:444/nfce/consulta?p=1'));
  assert(!isSefazUrl('http://nfce.sefaz.pe.gov.br:444/nfce/consulta?p=1'));
  assert(!isSefazUrl('https://www.sefaz.pb.gov.br:444/nfce'));
  assert(!isSefazUrl('file:///etc/passwd'));
});

Deno.test('pageAccessKey: a chave impressa, em grupos de 4, ou null', () => {
  const key = '35261011222333000181650010000123451000012347';
  const grouped = key.match(/.{4}/g)!.join(' ');
  assertEquals(pageAccessKey(`<div><strong>Chave de acesso:</strong><br><span class="chave">${grouped}</span></div>`), key);
  assertEquals(pageAccessKey(`<p>CHAVE DE ACESSO ${key}</p>`), key);
  // Curta demais, ou só no link (não é o que a página mostra): null.
  assertEquals(pageAccessKey('<p>Chave de acesso: 3526 1011</p>'), null);
  assertEquals(pageAccessKey(`<a href="ver.jsp?chave=${key}">Ver</a>`), null);
});

Deno.test('item sem o campo da unidade: a unidade fica vazia (não passa por UN; o rascunho e a leitura a leem como "un")', () => {
  const html = `
  <table id="tabResult">
    <tr><td><span class="txtTit">CERV SKOL LT 350ML</span>
      <span class="Rqtd"><strong>Qtde.:</strong>1</span>
      <span class="RvlUnit"><strong>Vl. Unit.:</strong>&nbsp;39,9</span></td>
      <td class="txtTit noWrap">Vl. Total<br /><span class="valor">39,90</span></td></tr>
  </table>`;
  assertEquals(parseNfceHtml(html).items, [{ description: 'CERV SKOL LT 350ML', code: null, quantity: 1, unit: '', unitPrice: 39.9, totalPrice: 39.9 }]);
});

Deno.test('item sem valor legível fica, com total 0, para a revisão perguntar; título solto não vira item', () => {
  const html = `
  <table id="tabResult">
    <tr><td><span class="txtTit">CAFE PILAO 500G</span><span class="RCod">(Código: 789 )</span>
      <span class="Rqtd"><strong>Qtde.:</strong>2</span><span class="RUN"><strong>UN: </strong>UN</span>
      <span class="RvlUnit"><strong>Vl. Unit.:</strong>&nbsp;18,9</span></td>
      <td class="txtTit noWrap">Vl. Total<br /><span class="valor"></span></td></tr>
    <tr><td><span class="txtTit">AÇÚCAR 1KG</span>
      <span class="Rqtd"><strong>Qtde.:</strong>1</span><span class="RUN"><strong>UN: </strong>UN</span></td></tr>
  </table>
  <div><span class="txtTit">Informações gerais da Nota</span></div>`;
  assertEquals(parseNfceHtml(html).items, [
    { description: 'CAFE PILAO 500G', code: '789', quantity: 2, unit: 'UN', unitPrice: 18.9, totalPrice: 0 },
    { description: 'AÇÚCAR 1KG', code: null, quantity: 1, unit: 'UN', unitPrice: 0, totalPrice: 0 },
  ]);
});
