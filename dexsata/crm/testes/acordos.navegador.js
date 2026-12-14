'use strict';
// Roteiro de navegador do módulo "acordos": #acordos (Acordos, repasses e remuneração, página 20 do layout).
// Modo de exemplo como financeiro (904), diretoria (901), advogada (907), comercial (906) e coordenação técnica (902), e o
// CRM sem dados de exemplo (Bitrix24 de mentira). Cada botão, filtro, formulário, download e link é exercitado; o que a tela
// grava é conferido no Bitrix24 de mentira e no banco.
//   node crm/testes/acordos.navegador.js            ACORDOS_IMAGENS=/pasta guarda imagens das telas pelo caminho
const path = require('node:path');
const { abrir, conferidor, pdfMinimo } = require('./navegador');
const Demo = require('../demo');

const MODULOS = ['acordos'];
const IMAGENS = process.env.ACORDOS_IMAGENS || '';
const c = conferidor();
const V = Demo.VITRINE;
const dx = (codigo) => `UF_CRM_DX_${codigo}`;

const esperar = (n, fn, arg) => n.pagina.waitForFunction(fn, arg, { timeout: 10000 }).then(() => true, () => false);
const avisou = (n, trecho) => esperar(n, (t) => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => a.textContent.includes(t)), trecho);
const comTexto = (n, seletor, trecho) => esperar(n, ([s, t]) => { const e = document.querySelector(s); return !!e && e.innerText.includes(t); }, [seletor, trecho]);
const comQuantos = (n, seletor, quantos) => esperar(n, ([s, q]) => document.querySelectorAll(s).length === q, [seletor, quantos]);
const semModal = (n) => esperar(n, () => !document.querySelector('.dx-modal'));
const texto = (n, seletor) => n.pagina.locator(seletor).first().innerText().catch(() => '');
const quantos = (n, seletor) => n.pagina.locator(seletor).count();
const semTransbordo = (n) => n.pagina.evaluate(() => { const t = document.getElementById('tela'); return t.scrollWidth <= t.clientWidth + 1; });
const imagem = async (n, nome) => { if (IMAGENS) await n.imagem(path.join(IMAGENS, nome)); };
const LINHAS = 'main#tela [data-a="acordos.parcela"]';
const MODAL = '.dx-modal';

// O exemplo é criado pelo servidor; guardar a instância deixa o roteiro conferir o que a tela gravou nela.
function comExemplo(opcoes) {
  const guardado = {};
  return abrir({ modulos: MODULOS, ...opcoes, montar: { demo: { criar: async (o) => Object.assign(guardado, await Demo.criar({ ...o, extensoes: MODULOS })) } } })
    .then((n) => Object.assign(n, { exemplo: guardado }));
}
async function confirmar(n) {
  const b = n.pagina.locator(`${MODAL} [data-dx-sim]`).last();
  await b.waitFor({ timeout: 10000 });
  await b.click();
}
async function fecharModais(n) {
  for (let i = 0; i < 4 && await quantos(n, MODAL); i += 1) await n.pagina.locator(`${MODAL} .dx-modal-x`).last().click();
  return semModal(n);
}
async function abrirParcela(n, id) {
  await n.pagina.locator(`${LINHAS}[data-id="${id}"]`).first().click();
  return comTexto(n, MODAL, 'Parcela ');
}
// Preenche o formulário de DX.perguntar (o de cima) e envia.
async function responder(n, valores) {
  const f = n.pagina.locator(`${MODAL} form.dx-pergunta`).last();
  await f.waitFor({ timeout: 10000 });
  for (const [nome, valor] of Object.entries(valores)) await f.locator(`[name="${nome}"]`).first().fill(String(valor));
  await f.locator('button[type=submit]').click();
}
async function baixou(n, clicar, descricao) {
  try { return await n.baixar(clicar); } catch (e) { c.ok(false, `${descricao}: o download não aconteceu — ${String(e.message).split('\n')[0]}`); return null; }
}
const etapa = (m, id) => (m.f.negocios.get(Number(id)) || m.f.negocios.get(String(id)) || {}).STAGE_ID;
// tolerados: a recusa que o roteiro provoca de propósito (o navegador anota no console o 409 da resposta).
const sem = async (n, descricao, tolerados = []) => { const p = await n.problemas(tolerados); c.ok(!p.length, `${descricao}: sem erro de JavaScript, pedido falho nem violação de CSP${p.length ? ` — ${p.join(' | ')}` : ''}`); };

// ---------- financeiro: a tela inteira e todas as ações ----------
async function financeiro() {
  const n = await comExemplo({ persona: 904, rota: '#acordos' });
  try {
    const p = n.pagina, m = n.exemplo;
    c.igual(await texto(n, 'main#tela h1'), 'Acordos, repasses e remuneração', '904: título da tela');
    const topo = await texto(n, 'main#tela .dx-cab');
    c.ok(topo.includes('Tese trabalhista · financeiro, diretor e coordenadores') && topo.includes('Parcelas recebidas das reclamadas, repasse mensal aos clientes e remuneração sobre os honorários'), '904: rótulo de cima e subtítulo da página 20');
    c.igual(await quantos(n, 'main#tela .dx-kpi'), 5, '904: os cinco indicadores');
    const kpis = await p.locator('main#tela .dx-kpi').allInnerTexts();
    c.ok(kpis[0].includes('Acordos ativos') && kpis[1].includes('A receber em dezembro') && kpis[1].includes('das reclamadas') && kpis[2].includes('Repasse aos clientes') && kpis[2].includes('70% · até 5 dias após receber')
      && kpis[3].includes('Honorários do mês') && kpis[3].includes('30% do recebido') && kpis[4].includes('Parcelas atrasadas'), `904: rótulos dos indicadores (veio ${kpis.join(' | ').replace(/\n/g, ' ')})`);
    c.ok(/\n2$/.test(kpis[4].trim()), '904: duas parcelas atrasadas no exemplo');
    c.ok(await comTexto(n, 'main#tela', 'Calendário de parcelas · dezembro'), '904: calendário de dezembro');
    const total = await quantos(n, LINHAS);
    c.ok(total >= 6, `904: o calendário mostra as parcelas do mês (${total})`);
    const cab = await p.locator('main#tela #acordos-calendario thead th').allInnerTexts();
    c.igual(cab.map((x) => x.replace(/\s+/g, ' ').trim()).join(' | '), 'Cliente | Reclamada | Acordo | Vencimento · parcela | Valor | Repasse ao cliente | Honorários | Situação', '904: colunas do calendário como na página 20');
    c.ok((await texto(n, `${LINHAS}[data-id="${V.parcelaAtrasadaId}"]`)).includes('Clínica Vida') && !(await texto(n, `${LINHAS}[data-id="${V.parcelaAtrasadaId}"]`)).includes('Ltda'), '904: reclamada sem "Ltda.", como na página');
    c.ok((await texto(n, `${LINHAS}[data-id="${V.parcelaAtrasadaId}"]`)).includes('Atrasada 2 dias'), '904: a parcela da vitrine aparece "Atrasada 2 dias"');
    c.ok((await texto(n, `${LINHAS}[data-id="${V.parcelaRepasseId}"]`)).includes('Recebida'), '904: a parcela recebida aguardando repasse aparece "Recebida"');
    await imagem(n, 'acordos-904-1500.png');

    // ----- pílulas -----
    for (const [id, regra] of [['atrasadas', /Atrasada/], ['receber', /A receber/], ['recebidas', /Recebida/]]) {
      await p.click(`main#tela [data-a="acordos.filtro"][data-id="${id}"]`);
      await esperar(n, (s) => document.querySelector(`main#tela [data-a="acordos.filtro"][data-id="${s}"]`).getAttribute('aria-pressed') === 'true', id);
      const linhas = await p.locator(LINHAS).allInnerTexts();
      c.ok(linhas.length > 0 && linhas.length < total && linhas.every((l) => regra.test(l)), `904: pílula "${id}" deixa só as parcelas dela (${linhas.length})`);
    }
    await p.click('main#tela [data-a="acordos.filtro"][data-id=""]');
    c.ok(await comQuantos(n, LINHAS, total), '904: pílula "Todas" volta a lista inteira');
    await p.click('main#tela [data-a="acordos.atrasadas"]');
    c.ok(await comQuantos(n, LINHAS, 2), '904: o indicador "Parcelas atrasadas" filtra o calendário');
    await p.click('main#tela [data-a="acordos.filtro"][data-id=""]');
    await comQuantos(n, LINHAS, total);

    // ----- exportar -----
    const csv = await baixou(n, () => p.click('main#tela [data-a="acordos.exportar"]'), '904: exportar');
    if (csv) {
      const t = csv.bytes.toString('utf8');
      c.ok(/^acordos-\d{4}-\d{2}\.csv$/.test(csv.nome), `904: exportar baixa acordos-AAAA-MM.csv (veio ${csv.nome})`);
      const linhas = t.split('\n').filter((l) => l.trim());
      c.ok(t.includes('"Cliente";"Caso";"Reclamada"') && t.includes('"Priscila R. Dias"') && linhas.length === total + 1, `904: o arquivo tem o cabeçalho e uma linha por parcela do calendário (${linhas.length} linhas para ${total} parcelas)`);
    }

    // ----- parcela atrasada: avisar a advogada -----
    c.ok(await abrirParcela(n, V.parcelaAtrasadaId), '904: clicar na linha abre a parcela');
    const modal = await texto(n, MODAL);
    c.ok(modal.includes('Parcela 2/4 · Priscila R. Dias') && modal.includes('Registrar recebimento') && modal.includes('Avisar a advogada') && modal.includes('Ver as parcelas do acordo'), '904: a parcela atrasada oferece receber, avisar e ver o acordo');
    await p.click(`${MODAL} [data-a="acordos.avisar"]`);
    await confirmar(n);
    c.ok(await avisou(n, 'Advogada avisada'), '904: "Avisar a advogada" confirma o aviso');
    c.ok(await semModal(n), '904: as janelas fecham depois do aviso');
    const aviso = m.db.get('SELECT alvo, texto FROM avisos ORDER BY id DESC LIMIT 1');
    c.ok(aviso && aviso.alvo === '907' && aviso.texto.includes('Parcela 2/4') && aviso.texto.includes('execução do acordo'), '904: o aviso foi gravado para a Dra. Renata (907)');
    c.ok(!!m.db.get("SELECT 1 AS ok FROM auditoria WHERE acao = 'acordos.avisarAdvogada' AND alvo = ?", `fatura:${V.parcelaAtrasadaId}`), '904: o aviso ficou na auditoria');
    await abrirParcela(n, V.parcelaAtrasadaId);
    c.ok(await comTexto(n, MODAL, 'Advogada avisada do atraso em'), '904: a parcela mostra quando a advogada foi avisada');
    await p.click(`${MODAL} [data-a="acordos.avisar"]`);
    await confirmar(n);
    c.ok(await avisou(n, 'já foi avisada hoje'), '904: avisar de novo no mesmo dia é recusado com a explicação');

    // ----- registrar recebimento -----
    await p.click(`${MODAL} [data-a="acordos.receber"]`);
    const pergunta = await texto(n, `${MODAL} form.dx-pergunta`);
    c.ok(pergunta.includes('Recebido em') && pergunta.includes('Valor recebido'), '904: o recebimento pede a data e o valor');
    c.igual(await p.locator(`${MODAL} form.dx-pergunta [name="valorPago"]`).inputValue(), '3.000,00', '904: o valor vem preenchido com o da parcela');
    await responder(n, { valorPago: '3.000,00' });
    c.ok(await avisou(n, 'Recebimento registrado'), '904: recebimento registrado');
    c.ok(await semModal(n), '904: as janelas fecham depois do recebimento');
    c.igual(etapa(m, V.parcelaAtrasadaId), m.f.etapa('Faturas', 'Recebida · aguardando repasse'), '904: no Bitrix24 a parcela foi para "Recebida · aguardando repasse"');
    c.ok(await esperar(n, () => /\n1$/.test(document.querySelectorAll('main#tela .dx-kpi')[4].innerText.trim())), '904: o indicador de atrasadas cai para 1');

    // ----- registrar repasse com comprovante -----
    const botaoRepasse = `main#tela [data-a="acordos.repasse"][data-id="${V.parcelaAtrasadaId}"]`;
    c.ok(await esperar(n, (s) => !!document.querySelector(s), botaoRepasse), '904: a parcela recebida entra em "Aguardando repasse"');
    await p.click(botaoRepasse);
    c.ok(await comTexto(n, MODAL, 'Comprovante da transferência (PDF)'), '904: o repasse pede o comprovante em PDF');
    c.igual(await p.locator(`${MODAL} [name="valor"]`).inputValue(), '2.100,00', '904: o valor do repasse vem com a parte do cliente');
    await p.click(`${MODAL} form[data-f="acordos.repassar"] button[type=submit]`);
    c.ok(await avisou(n, 'Anexe o comprovante'), '904: sem o PDF, o repasse não é enviado');
    c.igual(etapa(m, V.parcelaAtrasadaId), m.f.etapa('Faturas', 'Recebida · aguardando repasse'), '904: sem o PDF nada muda no Bitrix24');
    await n.escolherArquivo(() => p.click(`${MODAL} [data-a="acordos.anexar"]`), { nome: 'pix-priscila.pdf', bytes: pdfMinimo('Comprovante de transferencia') });
    c.ok(await comTexto(n, '#acordos-anexo', 'pix-priscila.pdf'), '904: o nome do PDF escolhido aparece');
    await p.click(`${MODAL} form[data-f="acordos.repassar"] button[type=submit]`);
    c.ok(await avisou(n, 'Repasse registrado'), '904: repasse registrado');
    c.ok(await semModal(n), '904: a janela do repasse fecha');
    c.igual(etapa(m, V.parcelaAtrasadaId), m.f.etapa('Faturas', 'Paga'), '904: no Bitrix24 a parcela foi para "Paga"');
    c.ok(!!m.db.get("SELECT 1 AS ok FROM anexos WHERE tipo = 'comprovante_repasse' AND negocio_id = ?", V.parcelaAtrasadaId), '904: o comprovante ficou registrado em anexos');
    const comprovante = `main#tela [data-a="acordos.comprovante"][data-id="${V.parcelaAtrasadaId}"]`;
    c.ok(await esperar(n, (s) => !!document.querySelector(s), comprovante), '904: o repasse aparece em "Feitos em dezembro" com o comprovante');
    const pdf = await baixou(n, () => p.click(comprovante), '904: baixar comprovante');
    if (pdf) c.ok(pdf.bytes.subarray(0, 5).toString('latin1') === '%PDF-' && pdf.nome.endsWith('.pdf'), `904: o comprovante baixado é o PDF enviado (${pdf.nome})`);

    // ----- repasse atrasado (Atenção · OAB) -----
    const oab = await texto(n, 'main#tela .dx-cartao.t-laranja');
    c.ok(oab.includes('Atenção · OAB') && oab.includes('partilha de honorários') && oab.includes('passou de 5 dias do recebimento'), '904: "Atenção · OAB" com o texto da página e o repasse fora do prazo');

    // ----- remuneração -----
    const rem = await texto(n, 'main#tela', '');
    c.ok(rem.includes('Remuneração sobre os honorários · dezembro') && rem.includes('Dra. Renata Moura · advogada') && rem.includes('Lúcia Andrade · comercial') && rem.includes('Fica no escritório'), '904: remuneração com a advogada, o comercial e o que fica no escritório');
    c.ok(rem.includes('validar') && rem.includes('Percentual a validar pela diretoria em Parâmetros.'), '904: o percentual do comercial vem marcado para validar, com a nota');
    const lancar = 'main#tela [data-a="acordos.lancar"][data-papel="advogado"]';
    await p.click(lancar);
    c.ok(await comTexto(n, MODAL, 'Remuneração sobre honorários'), '904: lançar explica a despesa que vai ser criada');
    await responder(n, { vence: '2027-01-05' });
    c.ok(await avisou(n, 'Remuneração lançada como despesa'), '904: remuneração lançada');
    const despesa = [...m.f.negocios.values()].find((d) => d.TITLE === 'Remuneração da advogada · honorários de dezembro de 2026');
    c.ok(!!despesa && despesa[dx('FAVOREC')] === 'Dra. Renata Moura' && despesa[dx('DESPCAT')] === m.f.lista('DESPCAT', 'Remuneração sobre honorários'), '904: a despesa foi criada no Bitrix24, para a Dra. Renata, na categoria certa');
    c.ok(await esperar(n, () => document.querySelector('main#tela').innerText.includes('Despesa lançada · A pagar')), '904: a linha passa a mostrar "Despesa lançada"');
    c.igual(await quantos(n, lancar), 0, '904: o botão de lançar some da linha já lançada');

    // ----- registrar acordo -----
    await p.click('main#tela [data-a="acordos.registrar"]');
    c.ok(await comTexto(n, MODAL, 'Caso trabalhista'), '904: "+ Registrar acordo" abre o formulário');
    c.igual(await p.locator(`${MODAL} [name="honorariosPct"]`).inputValue(), '30', '904: honorários vêm com o padrão do escritório');
    await p.click(`${MODAL} form[data-f="acordos.registrar"] button[type=submit]`);
    c.ok(await esperar(n, () => document.querySelectorAll('.dx-modal .dx-erro:not([hidden])').length >= 3), '904: sem preencher, a tela aponta os campos obrigatórios');
    const casoId = await p.locator(`${MODAL} select[name="casoId"] option`).nth(1).getAttribute('value');
    const antes = [...m.f.negocios.values()].filter((d) => Number(d[dx('CASO')]) === Number(casoId)).length;
    await p.locator(`${MODAL} select[name="casoId"]`).selectOption(casoId);
    await p.locator(`${MODAL} [name="valor"]`).fill('9.000,00');
    await p.locator(`${MODAL} [name="parcelas"]`).fill('3');
    await p.locator(`${MODAL} [name="primeiroVencimento"]`).fill('2027-01-15');
    await p.click(`${MODAL} form[data-f="acordos.registrar"] button[type=submit]`);
    c.ok(await avisou(n, 'Acordo registrado: 3 parcelas lançadas'), '904: acordo registrado com 3 parcelas');
    c.ok(await comTexto(n, 'main#tela', 'Parcelas do acordo · '), '904: depois de registrar, a tela mostra as parcelas do acordo');
    await n.pronto();
    c.ok((await p.evaluate(() => location.hash)) === `#acordos?caso=${casoId}`, '904: o endereço passa a ser #acordos?caso=<id>');
    c.igual(await quantos(n, LINHAS), 3, '904: as três parcelas aparecem no acordo');
    const caso = m.f.negocios.get(Number(casoId));
    c.ok(caso[dx('ACVALOR')] === '9000|BRL' && Number(caso[dx('ACPARC')]) === 3 && Number(caso[dx('ACPERC')]) === 30, '904: o acordo foi gravado no caso (valor, parcelas e percentual)');
    c.igual([...m.f.negocios.values()].filter((d) => Number(d[dx('CASO')]) === Number(casoId)).length - antes, 3, '904: três faturas "Parcela de acordo" criadas no Bitrix24');
    const foco = await texto(n, 'main#tela');
    c.ok(foco.includes('15/01/2027 · 1/3') && foco.includes('15/03/2027 · 3/3') && foco.includes('R$ 3.000,00'), '904: as parcelas vencem todo mês no dia do primeiro vencimento');
    const csvAcordo = await baixou(n, () => p.click('main#tela [data-a="acordos.exportar"]'), '904: exportar o acordo');
    if (csvAcordo) c.igual(csvAcordo.nome, `acordo-${casoId}.csv`, '904: no acordo aberto, exportar baixa as parcelas dele');
    await p.click('main#tela a[href="#acordos"]');
    await n.pronto();
    c.ok(await comTexto(n, 'main#tela', 'Calendário de parcelas · dezembro'), '904: "Voltar ao calendário" volta ao mês');

    // ----- meses -----
    await p.click('main#tela .acordos-mes a:first-child');
    c.ok(await comTexto(n, 'main#tela', 'Calendário de parcelas · novembro'), '904: "‹ Nov" mostra o calendário de novembro');
    await n.pronto();
    c.ok(await comTexto(n, 'main#tela', 'Despesa lançada'), '904: em novembro a remuneração já lançada aparece como despesa');
    c.ok((await p.evaluate(() => location.hash)) === '#acordos?mes=2026-11', '904: o mês fica no endereço');
    await p.click('main#tela .acordos-mes a:has-text("Mês atual")');
    c.ok(await comTexto(n, 'main#tela', 'Calendário de parcelas · dezembro'), '904: "Mês atual" volta a dezembro');
    await n.pronto();

    // ----- lista de acordos -----
    await p.click('main#tela [data-a="acordos.verLista"]');
    c.ok(await comTexto(n, '#acordos-lista', 'Acordos'), '904: "Acordos ativos" leva à lista de acordos');
    await p.click(`main#tela [data-a="acordos.caso"][data-id="${V.casoAcordoId}"]`);
    c.ok(await comTexto(n, 'main#tela', 'Parcelas do acordo · Priscila R. Dias'), '904: clicar no acordo mostra as parcelas dele');
    await n.pronto();
    await abrirParcela(n, V.parcelaAtrasadaId);
    c.ok(await comTexto(n, MODAL, 'Repassada ao cliente em'), '904: a parcela paga mostra o repasse');
    c.igual(await quantos(n, `${MODAL} [data-a="acordos.caso"]`), 0, '904: dentro do acordo, a parcela não oferece "Ver as parcelas do acordo"');
    await fecharModais(n);
    await n.ir('#acordos');
    await abrirParcela(n, V.parcelaRepasseId);
    await p.click(`${MODAL} [data-a="acordos.caso"]`);
    c.ok(await comTexto(n, 'main#tela', 'Parcelas do acordo · Sérgio T. Lima'), '904: "Ver as parcelas do acordo" leva ao acordo da parcela');
    c.ok(await semModal(n), '904: a janela fecha ao navegar');
    await n.pronto();

    // ----- 1070 px -----
    await n.ir('#acordos');
    await n.largura(1070);
    c.ok(await semTransbordo(n), '904: a 1070 px a tela não transborda para os lados');
    await imagem(n, 'acordos-904-1070.png');
    await sem(n, '904', [/status of 409 \(Conflict\)/]);
  } finally { await n.fechar(); }
}

// ---------- diretoria: o mesmo poder e o atalho para Parâmetros ----------
async function diretoria() {
  const n = await comExemplo({ persona: 901, rota: '#acordos' });
  try {
    c.igual(await quantos(n, 'main#tela [data-a="acordos.registrar"]'), 1, '901: a diretoria registra acordo');
    c.ok(await quantos(n, 'main#tela [data-a="acordos.lancar"]') >= 1, '901: a diretoria lança a remuneração');
    c.igual(await n.pagina.locator('main#tela a[href="#perfis/parametros"]').count(), 1, '901: a nota do percentual leva a Parâmetros');
    await abrirParcela(n, V.parcelaRepasseId);
    c.ok((await texto(n, MODAL)).includes('Registrar repasse ao cliente'), '901: a parcela recebida oferece o repasse');
    await fecharModais(n);
    await sem(n, '901');
  } finally { await n.fechar(); }
}

// ---------- advogada: só os casos dela, só a remuneração dela, nenhuma ação ----------
async function advogada() {
  const n = await comExemplo({ persona: 907, rota: '#acordos' });
  try {
    const p = n.pagina;
    c.ok((await texto(n, 'main#tela .dx-cab')).includes('Tese trabalhista · os seus casos'), '907: rótulo de cima diz que são os casos dela');
    c.igual(await quantos(n, 'main#tela [data-a="acordos.registrar"]'), 0, '907: a advogada não registra acordo');
    c.igual(await quantos(n, 'main#tela [data-a="acordos.lancar"]'), 0, '907: a advogada não lança remuneração');
    c.igual(await quantos(n, 'main#tela [data-a="acordos.repasse"]'), 0, '907: a advogada não registra repasse');
    const tela = await texto(n, 'main#tela');
    c.ok(tela.includes('Dra. Renata Moura · advogada') && !tela.includes('Lúcia Andrade · comercial') && !tela.includes('Fica no escritório'), '907: a remuneração mostra só a dela');
    await abrirParcela(n, V.parcelaAtrasadaId);
    const modal = await texto(n, MODAL);
    c.ok(!modal.includes('Registrar recebimento') && !modal.includes('Avisar a advogada') && modal.includes('Só a diretoria e o financeiro'), '907: a parcela abre só para leitura');
    await fecharModais(n);
    const csv = await baixou(n, () => p.click('main#tela [data-a="acordos.exportar"]'), '907: exportar');
    if (csv) c.ok(csv.bytes.toString('utf8').includes('Priscila R. Dias'), '907: a advogada exporta as parcelas dos casos dela');
    const botao = 'main#tela [data-a="acordos.comprovante"]';
    if (await quantos(n, botao)) {
      const pdf = await baixou(n, () => p.locator(botao).first().click(), '907: comprovante');
      if (pdf) c.ok(pdf.bytes.subarray(0, 5).toString('latin1') === '%PDF-', '907: a advogada baixa o comprovante do repasse do caso dela');
    } else c.ok(false, '907: o exemplo tem repasse feito no mês com comprovante');
    await sem(n, '907');
  } finally { await n.fechar(); }
}

// ---------- comercial: só a própria remuneração, com o percentual a validar ----------
async function comercial() {
  const n = await comExemplo({ persona: 906, rota: '#acordos' });
  try {
    const tela = await texto(n, 'main#tela');
    c.ok(tela.includes('Lúcia Andrade · comercial') && !tela.includes('Dra. Renata Moura · advogada'), '906: a remuneração mostra só a do comercial');
    c.ok(tela.includes('validar') && tela.includes('Percentual a validar pela diretoria em Parâmetros.'), '906: o percentual do comercial vem marcado para validar');
    c.igual(await quantos(n, 'main#tela [data-a="acordos.registrar"]'), 0, '906: o comercial não registra acordo');
    await sem(n, '906');
  } finally { await n.fechar(); }
}

// ---------- coordenação técnica: lê tudo, não age ----------
async function coordenacao() {
  const n = await comExemplo({ persona: 902, rota: '#acordos' });
  try {
    const tela = await texto(n, 'main#tela');
    c.ok(tela.includes('Fica no escritório') && tela.includes('Lúcia Andrade · comercial') && tela.includes('Dra. Renata Moura · advogada'), '902: a coordenação vê a remuneração inteira');
    c.igual(await quantos(n, 'main#tela [data-a="acordos.registrar"], main#tela [data-a="acordos.lancar"], main#tela [data-a="acordos.repasse"]'), 0, '902: nenhum botão de ação');
    await abrirParcela(n, V.parcelaRepasseId);
    c.ok(!(await texto(n, MODAL)).includes('Registrar repasse ao cliente'), '902: a parcela abre só para leitura');
    await fecharModais(n);
    await sem(n, '902');
  } finally { await n.fechar(); }
}

// ---------- sem dados de exemplo: vazio com dignidade, nada inventado ----------
async function semExemplo() {
  const n = await abrir({ real: true, usuario: 904, rota: '#acordos', modulos: MODULOS });
  try {
    const p = n.pagina;
    const tela = await texto(n, 'main#tela');
    c.ok(tela.includes('Nenhuma parcela de acordo vence em dezembro') || /Nenhuma parcela de acordo vence em \w+/.test(tela), 'real: o calendário vazio explica o que apareceria ali');
    c.ok(tela.includes('Nenhum acordo registrado.') && tela.includes('Nenhum repasse aos clientes passou de [5] dias do recebimento'), 'real: lista de acordos e "Atenção · OAB" vazios, com o parâmetro entre colchetes');
    c.ok(tela.includes('[30%] do recebido') && tela.includes('[70%] · até [5] dias após receber'), 'real: parâmetros que o escritório não gravou aparecem entre colchetes');
    c.ok(!/undefined|NaN|null/.test(tela), 'real: nada de "undefined", "NaN" ou "null" na tela');
    await p.click('main#tela [data-a="acordos.registrar"]');
    c.ok(await comTexto(n, MODAL, 'Nenhum caso pode receber acordo agora'), 'real: sem caso com processo ativo, "+ Registrar acordo" explica o que falta');
    await fecharModais(n);
    const csv = await baixou(n, () => p.click('main#tela [data-a="acordos.exportar"]'), 'real: exportar');
    if (csv) c.igual(csv.bytes.toString('utf8').split('\n').filter((l) => l.trim()).length, 1, 'real: exportar sem parcelas baixa só o cabeçalho');
    await imagem(n, 'acordos-real-904.png');
    await sem(n, 'real');
  } finally { await n.fechar(); }
  // Com um caso de verdade no Bitrix24 de mentira: o acordo registrado pela tela vira parcelas.
  let caso = 0;
  const r = await abrir({ real: true, usuario: 904, rota: '#acordos', modulos: MODULOS, antes: async (pagina, t) => {
    caso = t.f.novo('Trabalhista', 'Protocolada · processo ativo', { TITLE: 'Teste', CONTACT_ID: t.f.contato({ nome: 'Wagner T. Lopes' }), RECLAMADA: 'Gráfica Ponto Ltda.', ADVOGADO: '907' });
  } });
  try {
    const p = r.pagina;
    await p.click('main#tela [data-a="acordos.registrar"]');
    await p.locator(`${MODAL} select[name="casoId"]`).selectOption(String(caso));
    await p.locator(`${MODAL} [name="valor"]`).fill('4.500,00');
    await p.locator(`${MODAL} [name="parcelas"]`).fill('1');
    await p.locator(`${MODAL} [name="primeiroVencimento"]`).fill('2027-02-10');
    await p.locator(`${MODAL} [name="honorariosPct"]`).fill('25');
    await p.click(`${MODAL} form[data-f="acordos.registrar"] button[type=submit]`);
    c.ok(await avisou(r, 'Acordo registrado: 1 parcela lançada'), 'real: acordo à vista registrado');
    c.ok(await comTexto(r, 'main#tela', 'Parcelas do acordo · Wagner T. Lopes'), 'real: a tela mostra o acordo registrado');
    const parcela = [...r.f.negocios.values()].find((d) => Number(d[dx('CASO')]) === caso);
    c.ok(!!parcela && Number(parcela.OPPORTUNITY) === 4500 && parcela[dx('HONOR')] === '1125|BRL' && parcela[dx('PARCELA')] === '1/1', 'real: a parcela única tem o valor e os honorários de 25%');
    c.ok((await texto(r, 'main#tela')).includes('R$ 4.500 · à vista') || (await texto(r, 'main#tela')).includes('à vista'), 'real: acordo à vista aparece como "à vista"');
    await sem(r, 'real com caso');
  } finally { await r.fechar(); }
  // Reclamada enorme gravada no Bitrix24 (o campo não tem limite de tamanho): a tela tira o sufixo societário em tempo linear e
  // abre sem travar o navegador de quem olha.
  const g = await abrir({ real: true, usuario: 904, rota: '#acordos', modulos: MODULOS, antes: async (pagina, t) => {
    const id = t.f.novo('Trabalhista', 'Protocolada · processo ativo', { TITLE: 'Teste', CONTACT_ID: t.f.contato({ nome: 'Xavier R. Nunes' }), RECLAMADA: `Comércio Alfa${', '.repeat(40000)}x`, ADVOGADO: '907' });
    const feito = await t.post('/api/acordos/registrar', { casoId: id, valor: '3.000,00', parcelas: 2, primeiroVencimento: '2027-02-10', honorariosPct: 25 }, { usuario: 904 });
    if (feito.status !== 200) throw new Error(`registrar: ${feito.status} ${JSON.stringify(feito.corpo).slice(0, 200)}`);
  } });
  try {
    const t0 = Date.now();
    await g.ir('#acordos');
    const ms = Date.now() - t0;
    c.ok(ms < 3000, `reclamada enorme: a tela de acordos abre sem travar (levou ${ms} ms)`);
    c.ok((await texto(g, 'main#tela')).includes('Xavier R. Nunes'), 'reclamada enorme: o acordo aparece na lista');
    await sem(g, 'reclamada enorme');
  } finally { await g.fechar(); }
}

(async () => {
  for (const [nome, parte] of [['financeiro', financeiro], ['diretoria', diretoria], ['advogada', advogada], ['comercial', comercial], ['coordenação', coordenacao], ['sem exemplo', semExemplo]]) {
    try { await parte(); } catch (e) { c.ok(false, `${nome}: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  }
  c.fim();
})();
