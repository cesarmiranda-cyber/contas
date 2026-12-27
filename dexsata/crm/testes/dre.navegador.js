'use strict';
// Roteiro de navegador do módulo "dre": #dre (Receitas e despesas · resultado da empresa, página 22).
// Modo de exemplo como setor financeiro (904) e diretoria (901); o CRM sem dados de exemplo (Bitrix24 de mentira vazio) como
// financeiro e diretoria; a coordenação técnica (902), sem acesso. Cada botão, pílula, filtro, formulário, download e link
// da tela é exercitado; o que a tela grava é conferido no Bitrix24 de mentira e no banco.
//   node crm/testes/dre.navegador.js            DRE_IMAGENS=/pasta guarda imagens das telas pelo caminho
const path = require('node:path');
const { abrir, conferidor, pdfMinimo } = require('./navegador');
const Demo = require('../demo');
const R = require('../../lib/regras');

const MODULOS = ['dre'];
const IMAGENS = process.env.DRE_IMAGENS || '';
const c = conferidor();
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const HOJE = R.hojeBR(new Date()), ATUAL = HOJE.slice(0, 7);
const somaMes = (mes, n) => { const t = Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
const nomeDoMes = (mes) => MESES[Number(mes.slice(5, 7)) - 1];
const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const REF = somaMes(ATUAL, -1);                                          // a DRE abre no último mês fechado
const rotuloDoMes = (mes) => `${nomeDoMes(mes)}/${mes.slice(0, 4)}`;     // "novembro/2026"
const TRIMESTRE = `${Math.floor((Number(REF.slice(5, 7)) - 1) / 3) + 1}º trimestre/${REF.slice(0, 4)}`;
const ultimoDia = (mes) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
const dentroDoMes = (n) => { const d = R.somaDias(HOJE, n); return d <= ultimoDia(ATUAL) ? d : ultimoDia(ATUAL); };

const esperar = (n, fn, arg) => n.pagina.waitForFunction(fn, arg, { timeout: 10000 }).then(() => true, () => false);
const avisou = (n, trecho) => esperar(n, (t) => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => a.textContent.includes(t)), trecho);
const comTexto = (n, seletor, trecho) => esperar(n, ([s, t]) => { const e = document.querySelector(s); return !!e && e.innerText.includes(t); }, [seletor, trecho]);
const comQuantos = (n, seletor, quantos) => esperar(n, ([s, q]) => document.querySelectorAll(s).length === q, [seletor, quantos]);
const comModal = (n, trecho) => esperar(n, (t) => { const m = document.querySelectorAll('.dx-modal'); return !!m.length && m[m.length - 1].innerText.includes(t); }, trecho);
const semModal = (n) => esperar(n, () => !document.querySelector('.dx-modal'));
const texto = (n, seletor) => n.pagina.locator(seletor).first().innerText().catch(() => '');
const quantos = (n, seletor) => n.pagina.locator(seletor).count();
const semTransbordo = (n) => n.pagina.evaluate(() => { const t = document.getElementById('tela'); return t.scrollWidth <= t.clientWidth + 1; });
const semLixo = async (n) => { const t = await texto(n, 'main#tela'); return !/\bNaN\b|undefined|\bnull\b|\[object /.test(t); };
const imagem = async (n, nome) => { if (IMAGENS) await n.imagem(path.join(IMAGENS, nome)); };
const api = (n, caminho) => n.pagina.evaluate((cm) => window.DX.api(cm), caminho);
const dinheiro = (n, v) => n.pagina.evaluate((x) => window.DX.fmt.dinheiro(x), v);
const LINHAS = '#dre-lancamentos tbody tr';
const MODAL = '.dx-modal';
const kpi = (n, rotulo) => n.pagina.locator('main#tela .dx-kpi', { hasText: rotulo }).first();
const tituloDre = (n) => texto(n, '#dre-dre h2');
// Notas do gráfico "Entradas × saídas" (o resultado de cada mês): cada uma com a cor do próprio resultado — verde no lucro,
// vermelho no prejuízo, na cor de texto do tom da base (como na página 22); resultado zero fica na cor comum da nota.
const CORES_DA_NOTA = { verde: 'rgb(10, 107, 60)', vermelho: 'rgb(179, 36, 36)', '': 'rgb(102, 112, 133)' };
const tomDaNota = (v) => (v > 0 ? 'verde' : v < 0 ? 'vermelho' : '');
const tomDasNotas = (meses) => meses.filter((x) => x.entradas || x.saidas).map((x) => tomDaNota(x.resultado) || 'sem cor').join(', ');
const notasDe = (grafico) => grafico.locator('.dx-g-rn').evaluateAll((l) => l.map((e) => [e.textContent, e.getAttribute('class'), getComputedStyle(e).fill]));
// Cada nota termina pelo menos 2 px antes de a seguinte começar (a do lado não vira uma palavra só com ela).
const notasSeparadas = (n) => n.pagina.evaluate(() => {
  const r = [...document.querySelectorAll('main#tela .dre-meses .dx-g-rn')].map((e) => e.getBoundingClientRect());
  return r.length > 1 && r.slice(1).every((b, i) => b.left - r[i].right >= 2);
});
async function notasPintadas(grafico, meses) {
  const comMovimento = meses.filter((x) => x.entradas || x.saidas), notas = await notasDe(grafico);
  return notas.length === comMovimento.length && notas.length > 0 && notas.every(([, classe, cor], i) => {
    const tom = tomDaNota(comMovimento[i].resultado);
    return classe === (tom ? `dx-g-rn tom t-${tom}` : 'dx-g-rn') && cor === CORES_DA_NOTA[tom];
  });
}

// O exemplo é criado pelo servidor; guardar a instância deixa o roteiro conferir o que a tela gravou nela.
function comExemplo(opcoes) {
  const guardado = {};
  return abrir({ modulos: MODULOS, ...opcoes, montar: { demo: { criar: async (o) => Object.assign(guardado, await Demo.criar({ ...o, extensoes: MODULOS })) } } })
    .then((n) => Object.assign(n, { exemplo: guardado }));
}
const escritas = (f) => f.chamadas.filter((x) => /\.(add|update|delete|upload|uploadfile|addsubfolder)$/i.test(x.metodo)).length;
const etapaDe = (f, funil, id) => {
  const d = f.negocios.get(Number(id));
  for (const nome of ETAPAS[funil]) if (d && f.etapa(funil, nome) === d.STAGE_ID) return nome;
  return d ? d.STAGE_ID : 'não existe';
};
const ETAPAS = { Despesas: ['A pagar', 'Agendada', 'Atrasada', 'Paga', 'Cancelada'], Faturas: ['A vencer', 'Vence em breve', 'Vencida', 'Recebida · aguardando repasse', 'Paga', 'Cancelada'] };
const campo = (d, codigo) => d[`UF_CRM_DX_${codigo}`];
const diaDe = (v) => String(v || '').slice(0, 10);
const negocioPorTitulo = (f, titulo) => [...f.negocios.values()].find((d) => d.TITLE === titulo) || null;

async function financeiro() {
  const n = await comExemplo({ persona: 904, rota: '#dre' });
  try {
    const p = n.pagina, m = n.exemplo;
    const P = await api(n, '/api/dre/painel');
    const L = P.lancamentos.itens;

    // ----- topo e indicadores -----
    c.igual(await texto(n, 'main#tela h1'), 'Receitas e despesas · resultado da empresa', 'título da tela');
    const topo = await texto(n, 'main#tela .dx-cab');
    c.ok(topo.includes('Financeiro e diretoria · visão completa'), 'sobretítulo "Financeiro e diretoria · visão completa"');
    c.ok(topo.includes(`Regime de caixa · ${rotuloDoMes(REF)}`) && topo.includes('(valores de exemplo)'), 'o subtítulo diz o regime de caixa, o mês da DRE e que os valores são de exemplo');
    c.ok(await quantos(n, 'main#tela [data-a="dre.exportar"]') === 1 && await quantos(n, 'main#tela .dx-cab [data-a="dre.lancar"]') === 1, 'botões "Exportar DRE (Excel / PDF)" e "+ Lançar despesa ou receita" no topo');
    const rotulosKpi = await p.locator('main#tela .dx-kpi .dx-kpi-r').allInnerTexts();
    c.igual(rotulosKpi, ['Receita bruta', 'Remunerações, impostos e taxas', 'Despesas operacionais', 'Resultado do mês', 'Saldo em conta hoje'], 'os cinco indicadores da página 22, na ordem');
    const I = P.indicadores;
    c.ok((await kpi(n, 'Receita bruta').innerText()).includes(await dinheiro(n, I.receitaBruta.valor)), 'indicador "Receita bruta" com o valor da API');
    c.ok((await kpi(n, 'Receita bruta').innerText()).includes(`${I.receitaBruta.variacao > 0 ? '+' : ''}${I.receitaBruta.variacao}% vs. ${nomeDoMes(somaMes(REF, -1))}`), 'a receita bruta compara com o mês anterior');
    c.ok((await kpi(n, 'Remunerações, impostos').innerText()).includes(await dinheiro(n, -I.deducoes.valor)), 'indicador de remunerações, impostos e taxas, negativo');
    c.ok((await kpi(n, 'Despesas operacionais').innerText()).includes(await dinheiro(n, -I.despesas.valor)), 'indicador de despesas operacionais, negativo');
    const resultado = await kpi(n, 'Resultado do mês').innerText();
    c.ok(resultado.includes(await dinheiro(n, I.resultado.valor)) && resultado.includes('margem de') && resultado.includes('da receita bruta'), 'indicador do resultado com a margem');
    c.ok(/\bforte\b/.test(await kpi(n, 'Resultado do mês').getAttribute('class')), 'o resultado é o indicador em destaque');
    const saldo = await kpi(n, 'Saldo em conta hoje').innerText();
    c.ok(saldo.includes('—') && saldo.includes('não conectados'), 'saldo em conta: "—" e o aviso de que Asaas e banco não estão conectados (nada inventado)');

    // ----- DRE gerencial -----
    c.igual(await tituloDre(n), `DRE gerencial · ${rotuloDoMes(REF)}`, 'cartão "DRE gerencial" do último mês fechado');
    c.ok((await texto(n, '#dre-dre .dx-sub')).includes('Regime de caixa'), 'a DRE diz que é em regime de caixa');
    c.igual(await p.locator('#dre-dre thead th').allInnerTexts(), ['Conta', 'Valor', '% da receita'], 'colunas da DRE: Conta, Valor, % da receita');
    c.igual(await p.locator('#dre-dre tbody tr.secao').allInnerTexts(), ['Receitas (entradas)', '(−) Remuneração sobre honorários trabalhistas', '(−) Impostos e taxas', '(−) Despesas operacionais'], 'as quatro seções da DRE, na ordem do PDF');
    const contas = (await p.locator('#dre-dre tbody tr:not(.secao) td:first-child').allInnerTexts()).map((t) => t.split('\n')[0]);
    const esperadas = ['Pacotes mensais das parceiras', 'Orçamentos aprovados (defesas, imóveis, agro)', 'Honorários trabalhistas recebidos', 'Multas e juros recebidos', 'Receita bruta',
      'Advogada trabalhista', 'Comercial', 'Impostos sobre a receita', 'Taxas Asaas', 'Receita líquida', 'Folha de salários e encargos', 'Pró-labore', 'Tráfego pago e marketing (trabalhista)',
      'Aluguel e condomínio', 'Sistemas: CRM, IAs, WhatsApp, Asaas', 'Contabilidade', 'Energia, internet e telefonia', 'Outras despesas', 'Total de despesas', 'Resultado do mês'];
    c.ok(esperadas.every((e, i) => (contas[i] || '').startsWith(e)), `linhas da DRE na ordem do PDF (veio ${contas.join(' | ')})`);
    const linhaDre = (rotulo) => p.locator('#dre-dre tbody tr', { hasText: rotulo }).first().innerText();
    const rb = P.dre.linhas.find((l) => l.id === 'receitaBruta'), res = P.dre.linhas.find((l) => l.id === 'resultado');
    c.ok((await linhaDre('Receita bruta')).includes(await dinheiro(n, rb.valor)) && (await linhaDre('Receita bruta')).includes('100,0%'), 'linha "Receita bruta" com o valor e 100,0%');
    c.ok((await linhaDre('Resultado do mês')).includes(await dinheiro(n, res.valor)), 'linha do resultado com o valor da API');
    c.ok((await linhaDre('Advogada trabalhista')).includes('do lucro dos honorários'), 'remuneração da advogada sobre os honorários');
    c.ok((await linhaDre('Impostos sobre a receita')).includes(P.parametros.aliquota === null ? '[ALÍQUOTA]' : `${String(P.parametros.aliquota).replace('.', ',')}%`), 'impostos pela alíquota de Parâmetros');
    c.ok((await texto(n, '#dre-dre')).includes('Parcela de acordo entra só pelos honorários'), 'nota sob a DRE: parcela de acordo entra só pelos honorários');
    c.ok(await semLixo(n), 'nenhum NaN, undefined ou null na tela');

    // ----- coluna lateral -----
    const titulos = await p.locator('main#tela .dx-cartao > .dx-cartao-cab h2').allInnerTexts();
    c.igual(titulos.slice(1), ['Entradas × saídas · 6 meses', 'Para onde vai cada R$ 100 recebido', 'Tráfego pago · tese trabalhista', 'Conta de terceiros · acordos', 'Comparativo', 'Lançamentos · entradas e saídas'], 'cartões da página 22, na ordem');
    const grafico = p.locator('main#tela .dx-cartao', { hasText: 'Entradas × saídas' }).first();
    c.igual(await grafico.locator('.dx-g-rx').allTextContents(), P.meses.map((x) => maiuscula(MESES[Number(x.mes.slice(5, 7)) - 1].slice(0, 3))), 'gráfico com os seis meses que terminam no mês da DRE');
    c.igual(await grafico.locator('.dx-leg span').allInnerTexts(), ['Entradas', 'Saídas'], 'colunas agrupadas: entradas e saídas');
    c.igual(await grafico.locator('.dx-g-rn').count(), P.meses.filter((x) => x.entradas || x.saidas).length, 'o resultado de cada mês embaixo das colunas');
    c.ok(await notasPintadas(grafico, P.meses), `cada nota do gráfico tem a cor do resultado do mês: verde no lucro, vermelho no prejuízo (aqui: ${tomDasNotas(P.meses)})`);
    c.ok(await notasSeparadas(n), 'as notas do gráfico não encostam umas nas outras');
    const dicasDasColunas = await grafico.locator('.dx-g-grupo').evaluateAll((l) => l.map((g) => g.getAttribute('data-dica')));
    const resultadosCheios = [];
    for (const x of P.meses) resultadosCheios.push(x.entradas || x.saidas ? await dinheiro(n, x.resultado) : null);
    c.ok(dicasDasColunas.length === P.meses.length && dicasDasColunas.every((d, i) => (resultadosCheios[i] ? d.endsWith(`\nResultado: ${resultadosCheios[i]}`) : !d.includes('Resultado'))),
      'a dica de cada coluna traz o resultado cheio do mês (a nota embaixo dela pode sair sem a casa decimal)');
    await grafico.locator('summary', { hasText: 'Ver números' }).click();
    c.ok(await esperar(n, () => { const d = document.querySelector('.dx-g-num'); return !!d && d.open && d.querySelectorAll('tbody tr').length === 6; }), '"Ver números" abre a tabela dos seis meses');
    const cem = await texto(n, 'main#tela .dx-cartao:has(h2:text-is("Para onde vai cada R$ 100 recebido"))');
    c.ok(['Remunerações', 'Impostos e taxas', 'Folha e pró-labore', 'Tráfego pago', 'Aluguel e outros', 'Lucro'].every((t) => cem.includes(t)), '"Para onde vai cada R$ 100": as seis partes da página 22');
    const trafego = await texto(n, 'main#tela .dx-cartao:has(h2:text-is("Tráfego pago · tese trabalhista"))');
    c.ok(trafego.includes(`Investido em ${nomeDoMes(REF)}`) && trafego.includes(await dinheiro(n, P.trafego.investido)), 'tráfego pago: investido no mês');
    c.ok(trafego.includes('Leads recebidos') && trafego.includes('por lead') && trafego.includes('Contratos assinados') && trafego.includes('por contrato'), 'tráfego pago: custo por lead e por contrato assinado');
    c.ok(trafego.includes('Provimento 205/2021'), 'tráfego pago: nota do Provimento 205/2021');
    await p.click('[data-a="dre.campanhas"]');
    c.ok(await comModal(n, 'Tráfego pago por campanha'), '"Ver por campanha" abre a tabela por campanha');
    c.igual(await quantos(n, `${MODAL} tbody tr`), P.trafego.campanhas.length, 'uma linha por campanha');
    c.ok((await texto(n, MODAL)).includes(P.trafego.campanhas[0].campanha), 'a campanha de maior investimento aparece');
    await p.click(`${MODAL} .dx-modal-x`);
    c.ok(await semModal(n), 'o modal das campanhas fecha no X');
    const terceiros = await texto(n, 'main#tela .dx-cartao:has(h2:text-is("Conta de terceiros · acordos"))');
    c.ok(terceiros.includes('Recebido das reclamadas') && terceiros.includes(await dinheiro(n, P.terceiros.recebido)), 'conta de terceiros: recebido das reclamadas');
    c.ok(terceiros.includes('Repassado aos clientes') && terceiros.includes(await dinheiro(n, P.terceiros.repassado)), 'conta de terceiros: repassado aos clientes');
    c.ok(terceiros.includes('Honorários (entram na receita)') && terceiros.includes(await dinheiro(n, P.terceiros.honorarios)), 'conta de terceiros: honorários');
    c.ok(terceiros.includes('Dinheiro dos clientes não entra como receita'), 'conta de terceiros: não é receita');
    c.igual(await p.locator('main#tela a', { hasText: 'Ver acordos e repasses' }).getAttribute('href'), '#acordos', 'link "Ver acordos e repasses" leva à tela de acordos');
    const comparativo = await p.locator('main#tela .dx-cartao:has(h2:text-is("Comparativo")) dt').allInnerTexts();
    c.igual(comparativo, P.comparativo.map((x) => x.rotulo), 'comparativo com o mês e os dois anteriores');
    c.ok((await texto(n, 'main#tela .dx-cartao:has(h2:text-is("Comparativo"))')).includes(await dinheiro(n, P.comparativo[2].receita)), 'comparativo com a receita do mês');

    // ----- saldo em conta (não conectado) -----
    await kpi(n, 'Saldo em conta hoje').click();
    c.ok(await comModal(n, 'não conectado'), 'o saldo em conta abre o aviso "não conectado"');
    const aviso = await texto(n, MODAL);
    c.ok(aviso.includes('Asaas') && aviso.includes('banco') && aviso.includes('internet banking'), 'o aviso diz o que falta conectar e o que fazer à mão');
    await p.keyboard.press('Escape');
    await semModal(n);
    await imagem(n, 'dre-904-1500.png');

    // ----- leituras não gravam -----
    const antesDeLer = escritas(m.f);

    // ----- período da DRE: mês, trimestre, ano e o mês de referência -----
    await p.click('[data-a="dre.periodo"][data-id="trimestre"]');
    c.ok(await comTexto(n, '#dre-dre h2', TRIMESTRE), `pílula "Trimestre" mostra a DRE do ${TRIMESTRE}`);
    c.ok((await p.evaluate(() => location.hash)).includes('periodo=trimestre'), 'o período fica no endereço');
    c.igual(await p.locator('[data-a="dre.periodo"][data-id="trimestre"]').getAttribute('aria-pressed'), 'true', 'a pílula "Trimestre" fica marcada');
    c.ok((await kpi(n, 'Resultado do trimestre').count()) === 1, 'o indicador passa a "Resultado do trimestre"');
    const T = await api(n, `/api/dre/painel?periodo=trimestre&ref=${REF}`);
    c.ok((await kpi(n, 'Receita bruta').innerText()).includes(await dinheiro(n, T.indicadores.receitaBruta.valor)), 'receita bruta do trimestre');
    c.ok((await linhaDre('Resultado do trimestre')).length > 0 || !T.dre.movimento, 'linha "Resultado do trimestre"');
    await p.click('[data-a="dre.periodo"][data-id="ano"]');
    c.ok(await comTexto(n, '#dre-dre h2', `DRE gerencial · ${REF.slice(0, 4)}`), 'pílula "Ano" mostra a DRE do ano');
    c.ok((await kpi(n, 'Resultado do ano').count()) === 1, 'o indicador passa a "Resultado do ano"');
    await p.click('[data-a="dre.periodo"][data-id="mes"]');
    c.ok(await comTexto(n, '#dre-dre h2', rotuloDoMes(REF)), 'pílula "Mês" volta ao mês');
    c.ok(!(await p.evaluate(() => location.hash)).includes('periodo='), 'no mês, o endereço fica limpo');
    const outro = somaMes(REF, -1);
    await p.selectOption('select[data-a="dre.ref"]', outro);
    c.ok(await comTexto(n, '#dre-dre h2', rotuloDoMes(outro)), `trocar o mês de referência mostra a DRE de ${rotuloDoMes(outro)}`);
    const O = await api(n, `/api/dre/painel?ref=${outro}`);
    c.ok((await kpi(n, 'Receita bruta').innerText()).includes(await dinheiro(n, O.indicadores.receitaBruta.valor)), 'a receita bruta acompanha o mês escolhido');
    c.ok(await notasPintadas(grafico, O.meses), `o gráfico acompanha o mês escolhido, com as notas pintadas pela mesma regra (${tomDasNotas(O.meses)})`);
    await p.selectOption('select[data-a="dre.ref"]', ATUAL);
    c.ok(await comTexto(n, '#dre-dre h2', rotuloDoMes(ATUAL)), 'o mês corrente também pode ser escolhido');
    const A = await api(n, `/api/dre/painel?ref=${ATUAL}`);
    c.ok(await notasPintadas(grafico, A.meses), `no mês corrente o gráfico vai até ele, com as notas pintadas pela mesma regra (${tomDasNotas(A.meses)})`);
    await p.selectOption('select[data-a="dre.ref"]', REF);
    c.ok(await comTexto(n, '#dre-dre h2', rotuloDoMes(REF)), 'volta ao último mês fechado');

    // ----- exportar DRE (Excel e PDF) -----
    await p.click('[data-a="dre.exportar"]');
    c.ok(await comModal(n, 'Exportar DRE'), '"Exportar DRE (Excel / PDF)" abre a escolha do formato');
    const csv = await n.baixar(() => p.click('[data-a="dre.exportar.excel"]'));
    const textoCsv = csv.bytes.toString('utf8');
    c.igual(csv.nome, `DRE ${rotuloDoMes(REF).replace('/', '-')}.csv`, 'Excel: nome do arquivo com o período');
    c.ok(textoCsv.charCodeAt(0) === 0xfeff && textoCsv.includes('"Conta";"Valor (R$)";"% da receita"') && textoCsv.includes('"Receita bruta";') && textoCsv.includes('"Resultado do mês (lucro)"'), `Excel: planilha com as linhas da DRE (veio ${textoCsv.slice(0, 120)})`);
    c.igual(textoCsv.trim().split('\n').length, P.dre.linhas.length + 1, 'Excel: uma linha por linha da DRE, mais o cabeçalho');
    await semModal(n);
    await p.click('[data-a="dre.exportar"]');
    await comModal(n, 'Exportar DRE');
    const pdf = await n.baixar(() => p.click('[data-a="dre.exportar.pdf"]'));
    c.ok(pdf.nome === `DRE ${REF}.pdf` && pdf.bytes.subarray(0, 5).toString('latin1') === '%PDF-' && pdf.bytes.toString('latin1').includes('DRE gerencial'), 'PDF: arquivo PDF com a DRE do período');
    c.ok(await semModal(n), 'o modal de exportar fecha depois do download');

    // ----- lançamentos: pílulas, filtros, mês e exportar -----
    c.igual(await quantos(n, LINHAS), L.length, 'lançamentos do mês corrente: todos na tabela');
    c.igual(await p.locator('#dre-lancamentos thead th').allInnerTexts().then((a) => a.slice(0, 7)), ['Data', 'Tipo', 'Descrição', 'Favorecido / origem', 'Valor', 'Situação', 'Recorrência'], 'colunas dos lançamentos como no PDF');
    c.igual(await p.locator('[data-a="dre.grupo"]').allInnerTexts(), ['Todos', 'Entradas', 'Saídas', 'Folha', 'Leads', 'Aluguel', 'Acordos'], 'pílulas dos lançamentos como no PDF');
    const porGrupo = { entradas: (i) => i.tipo === 'entrada', saidas: (i) => i.tipo === 'saida', folha: (i) => i.grupo === 'folha', leads: (i) => i.grupo === 'leads', aluguel: (i) => i.grupo === 'aluguel', acordos: (i) => i.grupo === 'acordos' };
    for (const [grupo, filtro] of Object.entries(porGrupo)) {
      await p.click(`[data-a="dre.grupo"][data-id="${grupo}"]`);
      const esperado = L.filter(filtro).length;
      c.ok(await comQuantos(n, esperado ? LINHAS : '#dre-lancamentos .dx-vazio', esperado || 1), `pílula "${grupo}": ${esperado} lançamento(s)`);
      if (grupo === 'entradas') c.ok((await p.locator(`${LINHAS} td:nth-child(2)`).allInnerTexts()).every((t) => t.trim() === 'Entrada'), 'pílula "Entradas": só entradas');
      if (grupo === 'saidas') c.ok((await p.locator(`${LINHAS} td:nth-child(2)`).allInnerTexts()).every((t) => t.trim() === 'Saída'), 'pílula "Saídas": só saídas');
    }
    c.ok((await p.evaluate(() => location.hash)).includes('grupo=acordos'), 'a pílula escolhida fica no endereço');
    await p.click('[data-a="dre.grupo"][data-id="todos"]');
    c.ok(await comQuantos(n, LINHAS, L.length), 'pílula "Todos" volta a todos');
    await p.selectOption('select[data-a="dre.categoria"]', 'Aluguel e condomínio');
    c.ok(await comQuantos(n, LINHAS, L.filter((i) => i.categoria === 'Aluguel e condomínio').length), 'filtro por categoria');
    await p.selectOption('select[data-a="dre.categoria"]', '');
    await p.selectOption('select[data-a="dre.situacao"]', 'agendado');
    c.ok(await comQuantos(n, LINHAS, L.filter((i) => i.situacao === 'agendado').length), 'filtro por situação ("Agendado")');
    c.ok((await p.locator(`${LINHAS} td:nth-child(6)`).allInnerTexts()).every((t) => t.trim() === 'Agendado'), 'filtro por situação: só os agendados');
    await p.selectOption('select[data-a="dre.categoria"]', 'Pró-labore');
    await p.selectOption('select[data-a="dre.situacao"]', 'arepassar');
    c.ok(await comTexto(n, '#dre-lancamentos', 'com esses filtros'), 'filtros sem resultado explicam e oferecem "Limpar filtros"');
    await p.click('[data-a="dre.limpar"]');
    c.ok(await comQuantos(n, LINHAS, L.length), '"Limpar filtros" volta a todos os lançamentos');
    c.ok(!/grupo=|categoria=|situacao=/.test(await p.evaluate(() => location.hash)), 'sem filtro, o endereço fica limpo');
    await p.click('[data-a="dre.grupo"][data-id="saidas"]');
    await comQuantos(n, LINHAS, L.filter(porGrupo.saidas).length);
    const planilha = await n.baixar(() => p.click('[data-a="dre.exportarLancamentos"]'));
    const linhasCsv = planilha.bytes.toString('utf8').replace(/^﻿/, '').trim().split('\n');
    c.igual(planilha.nome, `Lançamentos ${ATUAL}.csv`, 'exportar lançamentos: nome com o mês');
    c.ok(linhasCsv[0].startsWith('"Data";"Tipo";"Descrição";"Categoria";"Favorecido / origem";"Valor (R$)";"Situação";"Recorrência"') && linhasCsv.length === L.filter(porGrupo.saidas).length + 1, `exportar lançamentos: os lançamentos filtrados (as saídas), com cabeçalho (veio ${linhasCsv[0]} e ${linhasCsv.length} linhas)`);
    c.ok(linhasCsv.slice(1).every((l) => l.split(';')[1] === '"Saída"' && /;"'?-\d/.test(l)), 'exportar lançamentos: só as saídas filtradas, com o valor negativo');
    await p.click('[data-a="dre.grupo"][data-id="todos"]');
    await p.selectOption('select[data-a="dre.mes"]', REF);
    c.ok(await comTexto(n, '#dre-lancamentos .dx-sub', maiuscula(`${nomeDoMes(REF)} de ${REF.slice(0, 4)}`)), 'o mês dos lançamentos troca para o mês fechado');
    const LR = (await api(n, `/api/dre/painel?mes=${REF}`)).lancamentos.itens;
    c.igual(await quantos(n, LINHAS), LR.length, 'lançamentos do mês fechado');
    c.igual(await quantos(n, '[data-a="dre.recorrentes"]'), 0, 'em mês fechado não se geram recorrentes');
    c.ok((await p.evaluate(() => location.hash)).includes(`mes=${REF}`), 'o mês dos lançamentos fica no endereço');
    await p.selectOption('select[data-a="dre.mes"]', ATUAL);
    c.ok(await comQuantos(n, LINHAS, L.length), 'volta ao mês corrente');
    c.igual(escritas(m.f), antesDeLer, 'períodos, filtros e exportações não gravam nada no Bitrix24');

    // ----- links e detalhes das linhas -----
    const fatura = L.find((i) => i.origem === 'fatura' && i.tela === 'faturas');
    if (fatura) c.igual(await p.locator(`${LINHAS} a[href="#faturas"]`).count() > 0, true, 'fatura de parceira: "Abrir" leva a Faturas e cobrança');
    const acordo = L.find((i) => i.tela === 'acordos');
    if (acordo) c.igual(await p.locator(`${LINHAS} a[href="#acordos"]`).count() > 0, true, 'parcela de acordo e repasse: "Abrir" leva a Acordos e repasses');
    // Nos primeiros dias do mês o exemplo ainda não pagou nenhuma despesa do mês corrente: a paga vem do mês fechado.
    const pagaNoMes = L.find((i) => i.origem === 'despesa' && i.situacao === 'pago');
    const paga = pagaNoMes || LR.find((i) => i.origem === 'despesa' && i.situacao === 'pago');
    if (!pagaNoMes) { await p.selectOption('select[data-a="dre.mes"]', REF); await comQuantos(n, LINHAS, LR.length); }
    await p.click(`[data-a="dre.despesa"][data-id="${paga.id}"]`);
    c.ok(await comModal(n, 'Pago em'), '"Ver" de uma despesa paga mostra o pagamento');
    c.igual(await quantos(n, `${MODAL} [data-a="dre.pagar"]`), 0, 'despesa paga não oferece "Pagar"');
    await p.keyboard.press('Escape');
    await semModal(n);
    if (!pagaNoMes) { await p.selectOption('select[data-a="dre.mes"]', ATUAL); await comQuantos(n, LINHAS, L.length); }

    // ----- lançar despesa -----
    const auditoria = () => m.db.get('SELECT COUNT(*) AS n FROM auditoria').n;
    let auditadas = auditoria();
    await p.click('main#tela .dx-cab [data-a="dre.lancar"]');
    c.ok(await comModal(n, 'Lançar despesa ou receita'), '"+ Lançar despesa ou receita" abre o formulário');
    const nomes = await p.locator(`${MODAL} form [name]`).evaluateAll((els) => [...new Set(els.map((e) => e.name))]);
    c.ok(['tipo', 'titulo', 'valor', 'vence', 'competencia', 'categoria', 'favorecido', 'recorrencia', 'origem'].every((k) => nomes.includes(k)), `o formulário de despesa tem título, valor, vencimento, competência, categoria, favorecido, recorrência e origem (veio ${nomes.join(', ')})`);
    const negociosAntes = m.f.negocios.size;
    await p.click(`${MODAL} button[type=submit]`);
    c.ok(await esperar(n, () => document.querySelectorAll('.dx-modal .dx-erro:not([hidden]), .dx-modal [aria-invalid="true"]').length > 0), 'enviar vazio mostra o erro nos campos obrigatórios');
    c.igual(m.f.negocios.size, negociosAntes, 'formulário incompleto não grava');
    const venceDespesa = dentroDoMes(5);
    await p.fill(`${MODAL} input[name=titulo]`, 'Manutenção da impressora do escritório');
    await p.fill(`${MODAL} input[name=valor]`, '350,00');
    await p.fill(`${MODAL} input[name=vence]`, venceDespesa);
    await p.selectOption(`${MODAL} select[name=competencia]`, ATUAL);
    await p.selectOption(`${MODAL} select[name=categoria]`, 'Outras');
    await p.fill(`${MODAL} input[name=favorecido]`, 'Assistência Técnica Delta');
    await p.selectOption(`${MODAL} select[name=recorrencia]`, 'Não repete');
    await p.click(`${MODAL} button[type=submit]`);
    c.ok(await avisou(n, 'Despesa lançada'), 'lançar despesa avisa');
    await semModal(n);
    await n.pronto();
    const nova = negocioPorTitulo(m.f, 'Manutenção da impressora do escritório');
    c.ok(!!nova && etapaDe(m.f, 'Despesas', nova.ID) === 'A pagar', 'a despesa nasceu no funil Despesas, em "A pagar"');
    c.ok(!!nova && Number(String(nova.OPPORTUNITY).split('|')[0]) === 350 && diaDe(campo(nova, 'VENCE')) === venceDespesa, 'com o valor e o vencimento digitados');
    c.ok(!!nova && String(campo(nova, 'DESPCAT')) === String(m.f.lista('DESPCAT', 'Outras')) && campo(nova, 'FAVOREC') === 'Assistência Técnica Delta' && String(campo(nova, 'RECORR')) === String(m.f.lista('RECORR', 'Não repete')), 'com a categoria, o favorecido e a recorrência');
    c.ok(!!nova && String(campo(nova, 'COMPET')).startsWith(ATUAL), 'com a competência do mês');
    c.ok(auditoria() > auditadas, 'lançar despesa ficou na auditoria');
    c.ok(await comTexto(n, '#dre-lancamentos', 'Manutenção da impressora do escritório'), 'a despesa lançada aparece nos lançamentos');

    // ----- lançar receita avulsa -----
    auditadas = auditoria();
    await p.click('main#tela .dx-cab [data-a="dre.lancar"]');
    await comModal(n, 'Lançar despesa ou receita');
    await p.selectOption(`${MODAL} select[name=tipo]`, 'receita');
    c.ok(await esperar(n, () => document.querySelector('.dx-modal .dre-so-despesa').hidden && !document.querySelector('.dx-modal .dre-so-receita').hidden), 'receita avulsa esconde os campos de despesa e explica onde ela entra');
    await p.fill(`${MODAL} input[name=titulo]`, 'Consultoria avulsa · contrato social');
    await p.fill(`${MODAL} input[name=valor]`, '1.200,00');
    await p.fill(`${MODAL} input[name=vence]`, dentroDoMes(6));
    await p.click(`${MODAL} button[type=submit]`);
    c.ok(await avisou(n, 'Receita lançada em Faturas como "Outras receitas"'), 'lançar receita avulsa avisa onde ela ficou');
    await semModal(n);
    await n.pronto();
    const receita = negocioPorTitulo(m.f, 'Consultoria avulsa · contrato social');
    c.ok(!!receita && etapaDe(m.f, 'Faturas', receita.ID) !== 'não existe' && !campo(receita, 'FATTIPO') && !Number(receita.COMPANY_ID), 'a receita avulsa é fatura sem tipo e sem parceira ("Outras receitas")');
    c.ok(!!receita && Number(String(receita.OPPORTUNITY).split('|')[0]) === 1200, 'com o valor digitado');
    c.ok(auditoria() > auditadas, 'lançar receita ficou na auditoria');

    // ----- receber receita avulsa -----
    c.ok(await comTexto(n, '#dre-lancamentos', 'Consultoria avulsa · contrato social'), 'a receita lançada aparece nos lançamentos');
    await p.click(`[data-a="dre.receber"][data-id="${receita.ID}"]`);
    c.ok(await comModal(n, 'Receber'), '"Receber" pede a data e o valor recebido');
    await p.click(`${MODAL} button[type=submit]`);
    c.ok(await avisou(n, 'Recebimento registrado'), 'receber avisa');
    await semModal(n);
    await n.pronto();
    c.igual(etapaDe(m.f, 'Faturas', receita.ID), 'Paga', 'a receita avulsa ficou paga no Bitrix24');
    c.igual(diaDe(campo(m.f.negocios.get(Number(receita.ID)), 'PAGOEM')), HOJE, 'recebida hoje');
    c.igual(await quantos(n, `[data-a="dre.receber"][data-id="${receita.ID}"]`), 0, 'recebida, sai o botão "Receber"');
    const daExtensao = L.find((i) => i.receber);
    c.ok(!!daExtensao, 'o exemplo tem uma receita avulsa a receber no mês');

    // ----- pagar despesa com comprovante -----
    const P2 = await api(n, '/api/dre/painel');
    const abertas = P2.lancamentos.itens.filter((i) => i.origem === 'despesa' && i.aberta);
    const aPagar = abertas.find((i) => i.situacao !== 'agendado') || abertas[0];
    const antesDeDesistir = escritas(m.f);
    await p.click(`[data-a="dre.pagar"][data-id="${aPagar.id}"]`);
    await comModal(n, 'Registrar pagamento');
    await p.click(`${MODAL} [data-a="dre.fechar"]`);
    c.ok(await semModal(n), '"Cancelar" no pagamento fecha o modal');
    c.igual(escritas(m.f), antesDeDesistir, 'desistir do pagamento não grava nada');
    await p.click(`[data-a="dre.pagar"][data-id="${aPagar.id}"]`);
    c.ok(await comModal(n, 'Registrar pagamento'), '"Pagar" abre o pagamento com data, valor e comprovante');
    c.igual(await p.inputValue(`${MODAL} input[name=pagoEm]`), HOJE, 'pago em: hoje, já preenchido');
    await n.escolherArquivo(() => p.click('[data-a="dre.pagar.anexar"]'), { nome: 'comprovante-pagamento.pdf', bytes: pdfMinimo('Comprovante de pagamento') });
    c.ok(await comTexto(n, '#dre-comprovante-nome', 'comprovante-pagamento.pdf'), 'o comprovante escolhido aparece antes de enviar');
    await p.click(`${MODAL} button[type=submit]`);
    c.ok(await avisou(n, 'Pagamento registrado'), 'pagar avisa');
    await semModal(n);
    await n.pronto();
    c.igual(etapaDe(m.f, 'Despesas', aPagar.id), 'Paga', 'a despesa ficou paga no Bitrix24');
    const anexo = m.db.get("SELECT * FROM anexos WHERE tipo = 'comprovante_despesa' AND negocio_id = ?", aPagar.id);
    c.ok(!!anexo && anexo.nome.includes('comprovante-pagamento') && anexo.nome.endsWith('.pdf'), `o comprovante ficou guardado (anexos) com o nome do arquivo (veio ${anexo && anexo.nome})`);
    c.ok(!!anexo && m.f.arquivos.has(Number(anexo.arquivo_id)), 'o comprovante foi para o Drive');
    c.ok(await esperar(n, (id) => !!document.querySelector(`[data-a="dre.comprovante"][data-id="${id}"]`), String(aPagar.id)), 'paga com comprovante, a linha oferece "Baixar comprovante"');
    const baixado = await n.baixar(() => p.click(`[data-a="dre.comprovante"][data-id="${aPagar.id}"]`));
    c.ok(baixado.bytes.subarray(0, 5).toString('latin1') === '%PDF-' && baixado.nome.endsWith('.pdf'), 'o comprovante baixa pela rota do módulo');

    // ----- agendar e cancelar (pelo "Mais") -----
    const restantes = abertas.filter((i) => i.id !== aPagar.id && i.situacao !== 'agendado');
    const aAgendar = restantes[0], aCancelar = restantes[1];
    await p.click(`[data-a="dre.despesa"][data-id="${aAgendar.id}"]`);
    c.ok(await comModal(n, aAgendar.descricao), '"Mais" abre a despesa');
    c.ok(await quantos(n, `${MODAL} [data-a="dre.pagar"]`) === 1 && await quantos(n, `${MODAL} [data-a="dre.agendar"]`) === 1 && await quantos(n, `${MODAL} [data-a="dre.cancelar"]`) === 1, 'despesa em aberto: pagar, agendar e cancelar');
    await p.click(`${MODAL} [data-a="dre.agendar"]`);
    c.ok(await comModal(n, 'Agendar'), '"Agendar pagamento" pede a data');
    const para = R.somaDias(HOJE, 3);
    await p.fill(`${MODAL} input[name=para]`, para);
    await p.click(`${MODAL} button[type=submit]`);
    c.ok(await avisou(n, 'Pagamento agendado'), 'agendar avisa');
    await semModal(n);
    await n.pronto();
    c.igual(etapaDe(m.f, 'Despesas', aAgendar.id), 'Agendada', 'a despesa ficou agendada no Bitrix24');
    c.igual(diaDe(campo(m.f.negocios.get(Number(aAgendar.id)), 'PAGOEM')), para, 'com a data escolhida');

    await p.click(`[data-a="dre.despesa"][data-id="${aCancelar.id}"]`);
    await comModal(n, aCancelar.descricao);
    await p.click(`${MODAL} [data-a="dre.cancelar"]`);
    c.ok(await comModal(n, 'Motivo'), '"Cancelar despesa" pede o motivo');
    const antesDoCurto = escritas(m.f);
    await p.fill(`${MODAL} textarea[name=motivo]`, 'curto');
    await p.click(`${MODAL} button[type=submit]`);
    c.ok(await esperar(n, () => !!document.querySelector('.dx-modal [aria-invalid="true"], .dx-modal .dx-erro:not([hidden])')), 'motivo curto é recusado na tela');
    c.igual(escritas(m.f), antesDoCurto, 'motivo curto não grava');
    await p.fill(`${MODAL} textarea[name=motivo]`, 'Lançada em duplicidade pelo financeiro.');
    await p.click(`${MODAL} button[type=submit]`);
    c.ok(await avisou(n, 'Despesa cancelada'), 'cancelar avisa');
    await semModal(n);
    await n.pronto();
    c.igual(etapaDe(m.f, 'Despesas', aCancelar.id), 'Cancelada', 'a despesa ficou cancelada no Bitrix24');

    // ----- despesas recorrentes do mês -----
    const previa = await api(n, `/api/dre/recorrentes?mes=${ATUAL}`);
    const aGerar = previa.itens.filter((x) => !x.jaLancada);
    await p.click('[data-a="dre.recorrentes"]');
    c.ok(await comModal(n, 'Prévia'), '"Gerar as despesas recorrentes do mês" mostra a prévia antes');
    c.igual(await quantos(n, `${MODAL} input[name=ids]`), aGerar.length, 'a prévia lista as recorrentes que faltam');
    c.ok(aGerar.length > 0, 'o exemplo tem recorrentes do mês anterior a gerar');
    const antesDeGerar = m.f.negocios.size;
    await p.click(`${MODAL} button[type=submit]`);
    c.ok(await avisou(n, aGerar.length === 1 ? 'despesa gerada' : 'despesas geradas'), 'gerar avisa quantas foram criadas');
    await semModal(n);
    await n.pronto();
    c.igual(m.f.negocios.size, antesDeGerar + aGerar.length, 'uma despesa nova por recorrente marcada');
    const geradas = [...m.f.negocios.values()].slice(-aGerar.length);
    c.ok(geradas.every((d) => String(campo(d, 'COMPET')).startsWith(ATUAL) && String(campo(d, 'RECORR')) === String(m.f.lista('RECORR', 'Mensal'))), 'as geradas são "Mensal", na competência do mês');
    await p.click('[data-a="dre.recorrentes"]');
    c.ok(await comModal(n, 'Nada a gerar'), 'pedir de novo não duplica: "Nada a gerar"');
    await p.keyboard.press('Escape');
    await semModal(n);

    // ----- larguras -----
    const notasLargas = await notasDe(p.locator('main#tela .dre-meses').first());
    await n.largura(1070);
    c.ok(await semTransbordo(n), 'em 1070 px a tela não transborda para os lados');
    c.ok(await notasSeparadas(n), 'em 1070 px as notas do gráfico não encostam umas nas outras');
    // sem espaço, a nota passa à forma curta — sem a casa decimal ("+2,8 mil" → "+3 mil") ou, abaixo de mil, sem o "R$" ("−R$ 566" →
    // "−566") —: o mesmo mês, o mesmo sinal, a mesma cor
    const notasEstreitas = await notasDe(p.locator('main#tela .dre-meses').first());
    const curta = (t) => t.replace(/^([+−])(\d+),(\d) mil$/, (_, sinal, a, b) => `${sinal}${Math.round(Number(`${a}.${b}`))} mil`).replace(/^([+−])R\$ (\d+)$/, '$1$2');
    c.ok(notasEstreitas.length === notasLargas.length && notasEstreitas.every(([t, classe], i) => classe === notasLargas[i][1] && (t === notasLargas[i][0] || t === curta(notasLargas[i][0]))),
      `em 1070 px a nota que não cabe passa à forma curta (${notasLargas.map((x) => x[0]).join(' ')} → ${notasEstreitas.map((x) => x[0]).join(' ')})`);
    await imagem(n, 'dre-904-1070.png');
    await n.largura(884);
    c.igual(await p.evaluate(() => document.getElementById('tela').clientWidth), 820, 'janela de 884 px: a área da tela fica com 820 px, o mínimo do Bitrix24');
    c.ok(await semTransbordo(n), 'com a área da tela em 820 px, nada transborda para os lados');
    const rolagens = await p.evaluate(() => [...document.querySelectorAll('main#tela .dx-tabela-rol')].filter((e) => e.scrollWidth > e.clientWidth + 1).length);
    c.igual(rolagens, 0, 'com a área da tela em 820 px, a DRE e os lançamentos cabem sem rolar para o lado');
    c.ok(await p.locator('#dre-lancamentos .dre-rec-curta').first().isVisible() && !(await p.locator('#dre-lancamentos thead th:nth-child(7)').isVisible()), 'na área estreita a recorrência vai para baixo da descrição');
    await imagem(n, 'dre-904-820.png');
    await n.largura(1500);
    c.ok(await p.locator('#dre-lancamentos thead th:nth-child(7)').isVisible(), 'na área larga a recorrência tem a coluna dela, como no PDF');
    c.ok(await semLixo(n), 'depois das ações, nenhum NaN, undefined ou null na tela');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `sem erro de JavaScript nem violação de CSP (financeiro): ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

async function diretoria() {
  const n = await comExemplo({ persona: 901, rota: '#dre' });
  try {
    const p = n.pagina;
    c.igual(await texto(n, 'main#tela h1'), 'Receitas e despesas · resultado da empresa', 'diretoria: título da tela');
    const P = await api(n, '/api/dre/painel');
    c.ok((await kpi(n, 'Receita bruta').innerText()).includes(await dinheiro(n, P.indicadores.receitaBruta.valor)), 'diretoria: a mesma DRE do financeiro');
    c.ok(await quantos(n, '[data-a="dre.pagar"]') > 0 && await quantos(n, 'main#tela .dx-cab [data-a="dre.lancar"]') === 1, 'diretoria: lança e paga');
    c.igual(await p.locator('#menu a[data-m="dre"]').count(), 1, 'diretoria: "Receitas e despesas" no menu');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `sem erro de JavaScript nem violação de CSP (diretoria): ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

// CRM do cliente hoje: Bitrix24 vazio. Cada bloco explica o que vai aparecer ali; o primeiro lançamento já monta a DRE.
async function vazio(usuario) {
  const n = await abrir({ real: true, usuario, rota: '#dre', modulos: MODULOS });
  try {
    const p = n.pagina;
    c.igual(await texto(n, 'main#tela h1'), 'Receitas e despesas · resultado da empresa', `vazio (${usuario}): título da tela`);
    const tela = await texto(n, 'main#tela');
    c.ok(!tela.includes('valores de exemplo'), `vazio (${usuario}): sem "valores de exemplo" no modo real`);
    c.ok(tela.includes('Ainda não há faturas nem despesas no Bitrix24'), `vazio (${usuario}): a faixa explica de onde os números vão sair`);
    for (const t of ['Sem movimento no período', 'Nenhuma entrada nem saída paga nestes seis meses', 'não há o que dividir', 'Nenhum gasto com tráfego pago', 'Nenhuma parcela de acordo recebida', 'Sem entradas nem saídas pagas', 'Sem lançamentos no mês']) {
      c.ok(tela.includes(t), `vazio (${usuario}): estado vazio "${t}"`);
    }
    c.ok((await kpi(n, 'Remunerações, impostos').innerText()).includes('[ALÍQUOTA]'), `vazio (${usuario}): sem alíquota em Parâmetros, o indicador mostra [ALÍQUOTA]`);
    c.ok((await kpi(n, 'Saldo em conta hoje').innerText()).includes('—'), `vazio (${usuario}): saldo em conta "—"`);
    c.ok(await semLixo(n), `vazio (${usuario}): nenhum NaN, undefined ou null`);
    c.ok(await p.locator('[data-a="dre.exportarLancamentos"]').isDisabled(), `vazio (${usuario}): sem lançamentos, "Exportar lançamentos" fica desligado`);
    if (usuario === 901) {
      // Os botões dos estados vazios (DRE e lançamentos) abrem o mesmo formulário; "Cancelar" fecha sem gravar.
      c.igual(await quantos(n, 'main#tela .dx-vazio [data-a="dre.lancar"]'), 2, 'vazio (901): a DRE e os lançamentos vazios oferecem "+ Lançar despesa ou receita"');
      await p.click('#dre-lancamentos .dx-vazio [data-a="dre.lancar"]');
      c.ok(await comModal(n, 'Lançar despesa ou receita'), 'vazio (901): o botão do estado vazio abre o formulário');
      await p.click(`${MODAL} [data-a="dre.fechar"]`);
      c.ok(await semModal(n), 'vazio (901): "Cancelar" fecha o formulário');
      c.igual(escritas(n.f), 0, 'vazio (901): abrir e cancelar o formulário não grava nada');
    }
    if (usuario === 904) {
      await imagem(n, 'dre-vazio-904.png');
      await p.click('[data-a="dre.recorrentes"]');
      c.ok(await comModal(n, 'Nada a gerar'), 'vazio: sem despesas mensais no mês anterior, a prévia diz que não há o que gerar');
      await p.keyboard.press('Escape');
      await semModal(n);
      // A primeira despesa, lançada e paga pela tela, já monta a DRE do mês corrente — sem alíquota, os impostos ficam em [ALÍQUOTA].
      await p.click('main#tela .dx-cab [data-a="dre.lancar"]');
      await comModal(n, 'Lançar despesa ou receita');
      await p.fill(`${MODAL} input[name=titulo]`, 'Aluguel e condomínio da sede');
      await p.fill(`${MODAL} input[name=valor]`, '4.500,00');
      await p.fill(`${MODAL} input[name=vence]`, HOJE);
      await p.selectOption(`${MODAL} select[name=categoria]`, 'Aluguel e condomínio');
      await p.fill(`${MODAL} input[name=favorecido]`, 'Imobiliária');
      await p.selectOption(`${MODAL} select[name=recorrencia]`, 'Mensal');
      await p.click(`${MODAL} button[type=submit]`);
      c.ok(await avisou(n, 'Despesa lançada'), 'vazio: lançar a primeira despesa');
      await semModal(n);
      await n.pronto();
      const d = negocioPorTitulo(n.f, 'Aluguel e condomínio da sede');
      c.ok(!!d && etapaDe(n.f, 'Despesas', d.ID) === 'A pagar', 'vazio: a despesa foi para o Bitrix24 (de mentira), em "A pagar"');
      c.ok(await comQuantos(n, LINHAS, 1), 'vazio: a despesa aparece nos lançamentos');
      await p.click(`[data-a="dre.pagar"][data-id="${d.ID}"]`);
      await comModal(n, 'Registrar pagamento');
      await p.click(`${MODAL} button[type=submit]`);
      c.ok(await avisou(n, 'Pagamento registrado'), 'vazio: pagar sem comprovante (é opcional)');
      await semModal(n);
      await n.pronto();
      c.igual(etapaDe(n.f, 'Despesas', d.ID), 'Paga', 'vazio: a despesa ficou paga');
      c.igual(n.db.get('SELECT COUNT(*) AS n FROM anexos').n, 0, 'vazio: sem comprovante, nada em anexos');
      await p.selectOption('select[data-a="dre.ref"]', ATUAL);
      c.ok(await comTexto(n, '#dre-dre h2', rotuloDoMes(ATUAL)), 'vazio: a DRE do mês corrente');
      const imp = await p.locator('#dre-dre tbody tr', { hasText: 'Impostos sobre a receita' }).first().innerText();
      c.ok(imp.includes('[ALÍQUOTA]') && imp.includes('—') && imp.includes('Sem alíquota definida'), 'vazio: sem alíquota, a linha de impostos mostra [ALÍQUOTA], fica sem valor e explica');
      const aluguel = await p.locator('#dre-dre tbody tr', { hasText: 'Aluguel e condomínio' }).first().innerText();
      c.ok(aluguel.includes('4.500,00') && aluguel.includes('—'), 'vazio: o aluguel pago entra na DRE; sem receita, a porcentagem fica "—"');
      c.ok((await p.locator('#dre-dre tbody tr', { hasText: 'Resultado do mês' }).first().innerText()).includes('prejuízo'), 'vazio: só despesa, o resultado é prejuízo');
      c.ok((await kpi(n, 'Resultado do mês').innerText()).includes('margem —'), 'vazio: sem receita, a margem fica "—"');
      c.ok(await semLixo(n), 'vazio: depois de lançar e pagar, nenhum NaN, undefined ou null');
      await imagem(n, 'dre-vazio-904-pago.png');
      // A nota do gráfico é o resultado do mês, pintado pela própria nota: só a despesa paga (prejuízo) → vermelha.
      const grafico = p.locator('main#tela .dx-cartao', { hasText: 'Entradas × saídas' }).first();
      c.igual(await notasDe(grafico), [['−4,5 mil', 'dx-g-rn tom t-vermelho', CORES_DA_NOTA.vermelho]], 'vazio: só a despesa paga no mês, a nota do gráfico sai vermelha, na cor de texto do tom');
      // Uma receita avulsa maior que a despesa, lançada e recebida pela tela: o mês passa ao lucro e a nota fica verde.
      await p.click('main#tela .dx-cab [data-a="dre.lancar"]');
      await comModal(n, 'Lançar despesa ou receita');
      await p.selectOption(`${MODAL} select[name=tipo]`, 'receita');
      await p.fill(`${MODAL} input[name=titulo]`, 'Palestra na associação comercial');
      await p.fill(`${MODAL} input[name=valor]`, '6.000,00');
      await p.fill(`${MODAL} input[name=vence]`, HOJE);
      await p.click(`${MODAL} button[type=submit]`);
      c.ok(await avisou(n, 'Receita lançada'), 'vazio: lançar uma receita avulsa');
      await semModal(n);
      await n.pronto();
      const receita = negocioPorTitulo(n.f, 'Palestra na associação comercial');
      c.ok(!!receita && Number(receita.OPPORTUNITY) === 6000, 'vazio: a receita foi para Faturas no Bitrix24 (de mentira), com o valor digitado');
      await p.click(`[data-a="dre.receber"][data-id="${receita.ID}"]`);
      await comModal(n, 'Registrar recebimento');
      await p.click(`${MODAL} button[type=submit]`);
      c.ok(await avisou(n, 'Recebimento registrado'), 'vazio: receber a receita avulsa');
      await semModal(n);
      await n.pronto();
      c.igual(await notasDe(grafico), [['+1,5 mil', 'dx-g-rn tom t-verde', CORES_DA_NOTA.verde]], 'vazio: com o mês no lucro, a nota do gráfico fica verde');
      c.ok(await semLixo(n), 'vazio: depois de receber, nenhum NaN, undefined ou null');
    }
    const problemas = await n.problemas();
    c.ok(!problemas.length, `sem erro de JavaScript nem violação de CSP (vazio, ${usuario}): ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

async function semAcesso() {
  const n = await abrir({ real: true, usuario: 902, rota: '#dre', modulos: MODULOS });
  try {
    const p = n.pagina;
    c.ok((await texto(n, 'main#tela')).includes('Esta tela não está disponível'), 'coordenação técnica: #dre não está disponível para o perfil');
    c.igual(await p.locator('#menu a[data-m="dre"]').count(), 0, 'coordenação técnica: sem "Receitas e despesas" no menu');
    const status = await p.evaluate(() => window.DX.api('/api/dre/painel').then(() => 200, (e) => e.status));
    c.igual(status, 403, 'coordenação técnica: a API do DRE responde 403');
    const problemas = await n.problemas([/status of 403/]);
    c.ok(!problemas.length, `sem erro de JavaScript nem violação de CSP (sem acesso): ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

// Texto do Bitrix24 com cara de HTML (nome de parceira, título, favorecido, origem, campanha, nome de arquivo, motivo) aparece
// como texto na tela, nos modais e na planilha: nenhuma imagem nasce, nenhum script entra na página, nenhum diálogo abre.
const IMG = '<img src=x onerror=alert(1)>', SCRIPT = '"><script>alert(1)</script>';
const FORMULA = '=HYPERLINK("https://exemplo.invalid";"clique")';
const semInjecao = (n) => n.pagina.evaluate(() => !document.querySelector('img[src="x"], [onerror], main#tela script, .dx-modal script') && [...document.scripts].every((s) => s.src));
async function injecao() {
  const ids = {};
  const n = await abrir({ real: true, usuario: 904, rota: '#dre', modulos: MODULOS, antes: async (pagina, t) => {
    const f = t.f, emRef = `${REF}-10`;
    const parceira = f.empresa({ nome: IMG });
    ids.pacote = f.novo('Faturas', 'A vencer', { TITLE: `Pacote mensal ${SCRIPT}`, OPPORTUNITY: 3000, VENCE: dentroDoMes(3), COMPET: ATUAL, FATTIPO: 'Pacote mensal', COMPANY_ID: parceira });
    ids.avulsa = f.novo('Faturas', 'A vencer', { TITLE: IMG, OPPORTUNITY: 800, VENCE: dentroDoMes(4), COMPET: ATUAL });
    ids.acordo = f.novo('Faturas', 'Recebida · aguardando repasse', { TITLE: `Parcela 1/3 · ${IMG} × ${SCRIPT}`, OPPORTUNITY: 3000, VENCE: HOJE, COMPET: ATUAL, FATTIPO: 'Parcela de acordo', HONOR: 900, PAGOEM: HOJE, RECEBEM: HOJE, VLPAGO: 3000, PARCELA: '1/3' });
    ids.aPagar = f.novo('Despesas', 'A pagar', { TITLE: `${SCRIPT} aluguel`, OPPORTUNITY: 1500, VENCE: dentroDoMes(5), COMPET: ATUAL, DESPCAT: 'Aluguel e condomínio', FAVOREC: IMG, RECORR: 'Não repete', DESPORIG: SCRIPT });
    ids.aCancelar = f.novo('Despesas', 'A pagar', { TITLE: FORMULA, OPPORTUNITY: 90, VENCE: dentroDoMes(6), COMPET: ATUAL, DESPCAT: 'Outras', FAVOREC: SCRIPT, RECORR: 'Não repete' });
    ids.trafego = f.novo('Despesas', 'Paga', { TITLE: `Tráfego pago · ${SCRIPT}`, OPPORTUNITY: 1000, VENCE: emRef, COMPET: REF, DESPCAT: 'Tráfego pago', FAVOREC: IMG, RECORR: 'Mensal', DESPORIG: `Campanha ${IMG}`, PAGOEM: emRef, VLPAGO: 1000 });
    f.novo('Trabalhista', 'Novo lead', { TITLE: 'Lead trabalhista', ORIGEM: 'Lead de tráfego', CAMPANHA: SCRIPT, DATE_CREATE: `${REF}-05T15:00:00.000Z` });
  } });
  try {
    const p = n.pagina;
    const tela = await texto(n, 'main#tela');
    c.ok(tela.includes(`Pacote mensal ${SCRIPT}`) && tela.includes(`Parcela 1/3 · ${IMG} × ${SCRIPT}`) && tela.includes(`${SCRIPT} aluguel`), 'injeção: títulos com HTML aparecem como texto nos lançamentos');
    c.ok((await p.locator(`${LINHAS} td:nth-child(4)`).allInnerTexts()).filter((t) => t.trim() === IMG).length >= 2, 'injeção: nome da parceira e favorecido com HTML aparecem como texto em "Favorecido / origem"');
    c.ok((await p.locator(`${LINHAS} td:nth-child(3)`).allInnerTexts()).some((t) => t.split('\n')[0].trim() === IMG), 'injeção: receita avulsa com título em HTML aparece como texto');
    c.ok(await semInjecao(n), 'injeção: nenhum <img> nem <script> vindo dos dados entrou na página');

    // "Mais" da despesa: título, favorecido e origem
    await p.click(`[data-a="dre.despesa"][data-id="${ids.aPagar}"]`);
    c.ok(await comModal(n, 'Origem ou campanha'), 'injeção: "Mais" abre a despesa');
    c.igual(await texto(n, `${MODAL} h2`), `${SCRIPT} aluguel`, 'injeção: o título do modal é o título da despesa, como texto');
    const valorDoMais = (rotulo) => p.locator(`${MODAL} .dx-lista > div`, { has: p.locator('dt', { hasText: new RegExp(`^${rotulo}$`) }) }).locator('dd').first().innerText().catch(() => '');
    c.igual(await valorDoMais('Favorecido'), IMG, 'injeção: favorecido com HTML, como texto, no "Mais"');
    c.igual(await valorDoMais('Origem ou campanha'), SCRIPT, 'injeção: origem com HTML, como texto, no "Mais"');
    c.ok(await semInjecao(n), 'injeção: o modal "Mais" não cria elemento a partir dos dados');

    // Pagar com um comprovante cujo nome de arquivo é HTML
    await p.click(`${MODAL} [data-a="dre.pagar"]`);
    c.ok(await comModal(n, 'Registrar pagamento'), 'injeção: "Pagar" abre o pagamento');
    c.ok((await texto(n, `${MODAL} h2`)).includes(`Pagar · ${SCRIPT} aluguel`) && (await texto(n, MODAL)).includes(IMG), 'injeção: título e favorecido no modal de pagamento, como texto');
    await n.escolherArquivo(() => p.click('[data-a="dre.pagar.anexar"]'), { nome: `${IMG}.pdf`, bytes: pdfMinimo('Comprovante de pagamento') });
    c.ok(await comTexto(n, '#dre-comprovante-nome', `${IMG}.pdf`), 'injeção: nome de arquivo com HTML aparece como texto antes de enviar');
    c.ok(await semInjecao(n), 'injeção: o nome do arquivo não vira elemento');
    await p.click(`${MODAL} button[type=submit]`);
    c.ok(await avisou(n, 'Pagamento registrado'), 'injeção: pagar com o comprovante de nome estranho funciona');
    await semModal(n);
    await n.pronto();
    c.igual(etapaDe(n.f, 'Despesas', ids.aPagar), 'Paga', 'injeção: a despesa ficou paga no Bitrix24');
    const anexo = n.db.get("SELECT nome FROM anexos WHERE tipo = 'comprovante_despesa' AND negocio_id = ?", ids.aPagar);
    c.ok(!!anexo && anexo.nome.endsWith('.pdf'), `injeção: o comprovante ficou guardado (nome ${anexo && JSON.stringify(anexo.nome)})`);
    const baixado = await n.baixar(() => p.click(`[data-a="dre.comprovante"][data-id="${ids.aPagar}"]`));
    c.ok(baixado.bytes.subarray(0, 5).toString('latin1') === '%PDF-' && !/[<>"]/.test(baixado.nome), `injeção: o comprovante baixa, com nome de arquivo sem < > " (veio ${baixado.nome})`);

    // Receber a receita avulsa: o título vai no modal
    await p.click(`[data-a="dre.receber"][data-id="${ids.avulsa}"]`);
    c.ok(await comModal(n, 'Registrar recebimento'), 'injeção: "Receber" abre o recebimento');
    c.igual(await texto(n, `${MODAL} h2`), `Receber · ${IMG}`, 'injeção: título da receita no modal de recebimento, como texto');
    c.ok(await semInjecao(n), 'injeção: o modal de recebimento não cria elemento a partir dos dados');
    await p.keyboard.press('Escape');
    await semModal(n);

    // Campanhas do tráfego pago (da despesa e do lead)
    await p.click('[data-a="dre.campanhas"]');
    c.ok(await comModal(n, 'Tráfego pago por campanha'), 'injeção: "Ver por campanha" abre');
    const campanhas = await p.locator(`${MODAL} tbody tr td:first-child`).allInnerTexts();
    c.ok(campanhas.some((t) => t.trim() === IMG) && campanhas.some((t) => t.trim() === SCRIPT), `injeção: campanhas com HTML (origem da despesa e campanha do lead) aparecem como texto (veio ${JSON.stringify(campanhas)})`);
    c.ok(await semInjecao(n), 'injeção: a tabela de campanhas não cria elemento a partir dos dados');
    await p.keyboard.press('Escape');
    await semModal(n);

    // Planilha dos lançamentos: HTML fica como texto; fórmula vira texto
    const planilha = (await n.baixar(() => p.click('[data-a="dre.exportarLancamentos"]'))).bytes.toString('utf8');
    c.ok(planilha.includes(`"${IMG}"`) && planilha.includes(`"${SCRIPT.replace(/"/g, '""')} aluguel"`), 'injeção: a planilha traz os textos com HTML como estão (texto, não marcação)');
    c.ok(planilha.includes(`"'${FORMULA.replace(/"/g, '""')}"`), 'injeção: título que começa com "=" sai na planilha com apóstrofo (texto, não fórmula)');

    // Cancelar com motivo em HTML: o motivo vai para a linha do tempo do Bitrix24 como texto
    await p.click(`[data-a="dre.despesa"][data-id="${ids.aCancelar}"]`);
    c.ok(await comModal(n, 'Origem ou campanha'), 'injeção: "Mais" da despesa com título de fórmula');
    c.igual(await texto(n, `${MODAL} h2`), FORMULA, 'injeção: título que parece fórmula aparece como está');
    await p.click(`${MODAL} [data-a="dre.cancelar"]`);
    c.ok(await comModal(n, 'Motivo'), 'injeção: "Cancelar despesa" pede o motivo');
    const motivo = `Lançada em duplicidade ${IMG} ${SCRIPT}`;
    await p.fill(`${MODAL} textarea[name=motivo]`, motivo);
    await p.click(`${MODAL} button[type=submit]`);
    c.ok(await avisou(n, 'Despesa cancelada'), 'injeção: cancelar com motivo em HTML funciona');
    await semModal(n);
    await n.pronto();
    c.igual(etapaDe(n.f, 'Despesas', ids.aCancelar), 'Cancelada', 'injeção: a despesa ficou cancelada');
    c.ok([...n.f.comentarios.values()].some((x) => Number(x.ENTITY_ID) === ids.aCancelar && x.COMMENT.includes(motivo)), 'injeção: o motivo foi para a linha do tempo do Bitrix24 exatamente como digitado');

    // Recorrentes: a prévia mostra título e favorecido como texto; dois cliques em "Gerar" criam uma despesa só
    await p.click('[data-a="dre.recorrentes"]');
    c.ok(await comModal(n, 'Prévia'), 'injeção: a prévia das recorrentes abre');
    const previa = await texto(n, MODAL);
    c.ok(previa.includes(`Tráfego pago · ${SCRIPT}`) && previa.includes(IMG), 'injeção: a prévia mostra título e favorecido com HTML como texto');
    c.ok(await semInjecao(n), 'injeção: a prévia não cria elemento a partir dos dados');
    const antesDeGerar = n.f.negocios.size;
    await p.dblclick(`${MODAL} button[type=submit]`);
    c.ok(await avisou(n, 'despesa gerada'), 'injeção: gerar a recorrente avisa');
    await semModal(n);
    await n.pronto();
    c.igual(n.f.negocios.size, antesDeGerar + 1, 'dois cliques em "Gerar as despesas marcadas" criam a despesa uma vez só');
    const gerada = [...n.f.negocios.values()].slice(-1)[0];
    c.igual(gerada.TITLE, `Tráfego pago · ${SCRIPT}`, 'injeção: a despesa gerada guarda o título exatamente como estava');
    c.ok(await comTexto(n, '#dre-lancamentos', `Tráfego pago · ${SCRIPT}`), 'injeção: a despesa gerada aparece como texto nos lançamentos');
    c.ok(await semInjecao(n), 'injeção: depois de tudo, nenhum elemento vindo dos dados na página');
    await imagem(n, 'dre-injecao-904.png');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `injeção: nenhum diálogo, erro de JavaScript, pedido a "x" nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

// Mais registros do que uma leitura traz (o teto): a tela avisa o corte e a prévia das recorrentes não propõe nada.
async function corte() {
  const n = await abrir({ real: true, usuario: 904, rota: '#dre', modulos: MODULOS, antes: async (pagina, t) => {
    for (let i = 0; i <= 3000; i++) t.f.novo('Despesas', 'Paga', { TITLE: `Reembolso de despesa ${i + 1}`, OPPORTUNITY: 10, VENCE: `${REF}-10`, COMPET: REF, DESPCAT: 'Outras', FAVOREC: 'Equipe', RECORR: 'Mensal', PAGOEM: `${REF}-10`, VLPAGO: 10 });
  } });
  try {
    const p = n.pagina;
    const aviso = await texto(n, 'main#tela .dre-corte');
    c.ok(aviso.includes('Há registros demais para uma leitura só do Bitrix24 (mais de 3.000 numa lista).'), `corte: a tela avisa que a leitura passou do teto (veio ${JSON.stringify(aviso)})`);
    const dia = await p.evaluate((d) => window.DX.fmt.data(d), `${REF}-10`);
    c.ok(aviso.includes(`até ${dia} podem estar incompletos, inclusive nesta DRE`), `corte: o aviso diz até que dia (${dia}) os valores podem estar incompletos e que a DRE do período é alcançada`);
    c.igual(await quantos(n, 'main#tela .dre-corte .dx-nota.t-laranja'), 1, 'corte: o aviso é uma faixa laranja');
    c.ok(await p.evaluate(() => !!(document.querySelector('main#tela .dre-corte').compareDocumentPosition(document.querySelector('main#tela .dx-kpi')) & Node.DOCUMENT_POSITION_FOLLOWING)), 'corte: a faixa fica acima dos indicadores');
    const antesDeLer = escritas(n.f);
    await p.click('[data-a="dre.periodo"][data-id="trimestre"]');
    c.ok(await comTexto(n, 'main#tela .dre-corte', 'Escolha "Mês" para ler menos de uma vez.'), 'corte: no trimestre, o aviso sugere voltar ao mês');
    await p.click('[data-a="dre.periodo"][data-id="mes"]');
    c.ok(await esperar(n, () => !(document.querySelector('main#tela .dre-corte') || { innerText: '' }).innerText.includes('Escolha "Mês"')), 'corte: no mês, sem a sugestão');
    await p.click('[data-a="dre.recorrentes"]');
    c.ok(await comModal(n, 'uma a uma'), 'corte: com despesas demais nos dois meses, a prévia das recorrentes não propõe nada e explica');
    c.igual(await quantos(n, `${MODAL} input[name=ids]`), 0, 'corte: nenhuma recorrente marcada para gerar');
    await p.keyboard.press('Escape');
    await semModal(n);
    c.igual(escritas(n.f), antesDeLer, 'corte: ler, trocar o período e abrir a prévia não gravam nada');
    c.ok(await semLixo(n), 'corte: nenhum NaN, undefined ou null');
    await imagem(n, 'dre-corte-904.png');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `sem erro de JavaScript nem violação de CSP (corte): ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

// O Bitrix24 falha. Ao abrir: a tela diz o que houve e oferece "Tentar de novo". No meio da geração das recorrentes: o aviso
// diz quantas saíram, a prévia velha fecha, a lista mostra a gerada e a prévia seguinte traz só a que falta.
async function falha() {
  const n = await abrir({ real: true, usuario: 904, rota: '#dre', modulos: MODULOS, antes: async (pagina, t) => {
    for (const nome of ['Sistema de gestão', 'Plano de internet']) t.f.novo('Despesas', 'Paga', { TITLE: nome, OPPORTUNITY: 200, VENCE: `${REF}-08`, COMPET: REF, DESPCAT: 'Sistemas', FAVOREC: 'Fornecedor', RECORR: 'Mensal', PAGOEM: `${REF}-08`, VLPAGO: 200 });
  } });
  const original = console.error;
  console.error = () => {};                // o servidor registra as falhas de propósito; o roteiro confere o que a tela mostra
  try {
    const p = n.pagina;
    n.f.falhar('crm.deal.list', 1);
    await n.ir('#dre');
    const erro = await texto(n, 'main#tela');
    c.ok(erro.includes('Não foi possível abrir esta tela') && erro.includes('Bitrix24'), `falha: o Bitrix24 fora do ar ao abrir, a tela diz o que houve (veio ${JSON.stringify(erro.slice(0, 160))})`);
    c.ok(!/crm\.deal|https?:|stack/i.test(erro), 'falha: sem detalhe interno na mensagem');
    await p.click('main#tela [data-a="dx.recarregar"]');
    c.ok(await comTexto(n, 'main#tela h1', 'Receitas e despesas'), 'falha: "Tentar de novo" abre a tela quando o Bitrix24 volta');
    await n.pronto();

    const segunda = /crm\.deal\.add/;
    let criacoes = 0;
    segunda.test = (metodo) => metodo === 'crm.deal.add' && ++criacoes === 2;   // a primeira criação passa, a segunda falha
    n.f.falhar(segunda, 1);
    await p.click('[data-a="dre.recorrentes"]');
    c.ok(await comModal(n, 'Prévia'), 'falha: a prévia das recorrentes abre');
    c.igual(await quantos(n, `${MODAL} input[name=ids]`), 2, 'falha: duas recorrentes a gerar');
    const antes = n.f.negocios.size;
    await p.click(`${MODAL} button[type=submit]`);
    c.ok(await avisou(n, '1 de 2 despesas foram geradas antes da falha'), 'falha no meio: o aviso diz quantas saíram');
    c.ok(await semModal(n), 'falha no meio: a prévia velha fecha');
    await n.pronto();
    c.igual(n.f.negocios.size, antes + 1, 'falha no meio: uma das duas foi criada no Bitrix24');
    c.ok(await comQuantos(n, LINHAS, 1), 'falha no meio: a gerada já aparece nos lançamentos');
    await p.click('[data-a="dre.recorrentes"]');
    c.ok(await comModal(n, 'Prévia'), 'falha: a prévia abre de novo');
    c.igual(await quantos(n, `${MODAL} input[name=ids]`), 1, 'falha: a prévia seguinte traz só a que falta');
    await p.click(`${MODAL} button[type=submit]`);
    c.ok(await avisou(n, '1 despesa gerada'), 'falha: gerar de novo cria a que faltava');
    await semModal(n);
    await n.pronto();
    c.igual(n.f.negocios.size, antes + 2, 'falha: no fim, as duas existem, cada uma uma vez');
    c.ok(await comQuantos(n, LINHAS, 2), 'falha: as duas aparecem nos lançamentos');
    const problemas = await n.problemas([/status of 502/]);
    c.ok(!problemas.length, `sem erro de JavaScript nem violação de CSP (falha): ${problemas.join(' | ')}`);
  } finally { console.error = original; await n.fechar(); }
}

// ---------- despesa agendada com o dia já passado e o estorno do pagamento ----------
async function confirmarEDesfazer() {
  const ontem = R.somaDias(HOJE, -1);
  let id = 0;
  const n = await abrir({ real: true, usuario: 904, rota: '#dre', modulos: MODULOS, antes: async (pagina, t) => {
    id = t.f.novo('Despesas', 'Agendada', { TITLE: 'Internet da sede', OPPORTUNITY: 320, DESPCAT: 'Outras', VENCE: ontem, PAGOEM: ontem });
  } });
  try {
    const p = n.pagina;
    await p.selectOption('select[data-a="dre.mes"]', ontem.slice(0, 7));
    const chip = p.locator(LINHAS, { hasText: 'Internet da sede' }).locator('.dx-chip', { hasText: 'Confirmar pagamento' });
    await chip.waitFor({ timeout: 10000 }).catch(() => {});
    c.ok(await chip.count() === 1 && (await chip.getAttribute('class')).includes('vermelho'), 'agendada vencida: "Confirmar pagamento" em vermelho');
    c.igual(etapaDe(n.f, 'Despesas', id), 'Agendada', 'agendada vencida: a etapa não muda sozinha');
    await imagem(n, 'dre-confirmar.png');
    n.f.negocios.get(id).STAGE_ID = n.f.etapa('Despesas', 'Paga');
    Object.assign(n.f.negocios.get(id), { UF_CRM_DX_PAGOEM: ontem, UF_CRM_DX_VLPAGO: '320|BRL' });
    await n.ir('#dre');
    await p.selectOption('select[data-a="dre.mes"]', ontem.slice(0, 7));
    await p.click(`[data-a="dre.despesa"][data-id="${id}"]`);
    await comModal(n, 'Internet da sede');
    await p.click(`${MODAL} [data-a="dre.desfazer"]`);
    await comModal(n, 'Desfazer pagamento ·');
    await p.fill(`${MODAL} textarea[name=motivo]`, 'Registrado na despesa errada.');
    await p.locator(`${MODAL} form.dx-pergunta button[type=submit]`).last().click();
    c.ok(await avisou(n, 'desfeito'), 'desfazer pagamento: aviso');
    c.ok(etapaDe(n.f, 'Despesas', id) === 'Atrasada' && !campo(n.f.negocios.get(id), 'PAGOEM'), 'desfazer pagamento: volta a "Atrasada", sem data de pagamento');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `confirmar e desfazer: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

(async () => {
  for (const [nome, roteiro] of [['confirmar e desfazer', confirmarEDesfazer], ['financeiro', financeiro], ['diretoria', diretoria], ['vazio 904', () => vazio(904)], ['vazio 901', () => vazio(901)], ['sem acesso', semAcesso], ['injeção', injecao], ['corte', corte], ['falha', falha]]) {
    try { await roteiro(); } catch (e) { c.ok(false, `roteiro "${nome}" parou: ${e && e.stack ? e.stack.split('\n').slice(0, 3).join(' ') : e}`); }
  }
  // Auditoria do front: no celular (390 × 844) a tela não pode rolar de lado (etiqueta, botão ou grade que passava da borda).
  try {
    const cel = await abrir({ persona: 904, rota: '#dre', modulos: MODULOS, largura: 390, altura: 844 });
    try {
      c.igual(await cel.rolagemDeLado(['#dre']), [], 'celular 390 × 844: nenhuma rota da tela rola de lado');
      c.ok(cel.semErros(), 'celular 390 × 844: sem erro de JavaScript: ' + cel.erros.join(' | '));
    } finally { await cel.fechar(); }
  } catch (e) { c.ok(false, `celular: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  c.fim();
})();
