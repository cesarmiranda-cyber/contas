'use strict';
// Roteiro de navegador do módulo "funil": #funil (Funil trabalhista, página 17) e #followup (Agenda de follow-up, página 18).
// Modo de exemplo como comercial (906), diretoria (901), advogada (907) e coordenação administrativa (903, só lê), o CRM
// sem dados de exemplo (Bitrix24 de mentira) e HTML no dado. Cada botão, pílula, formulário e link é exercitado; o que a tela grava é
// conferido no Bitrix24 de mentira e no banco.
//   node crm/testes/funil.navegador.js            FUNIL_IMAGENS=/pasta guarda imagens das telas
const path = require('node:path');
const { abrir, conferidor } = require('./navegador');
const Demo = require('../demo');
const R = require('../../lib/regras');

const MODULOS = ['funil'];
const IMAGENS = process.env.FUNIL_IMAGENS || '';
const c = conferidor();

const esperar = (n, fn, arg) => n.pagina.waitForFunction(fn, arg, { timeout: 10000 }).then(() => true, () => false);
const avisou = (n, trecho) => esperar(n, (t) => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => a.textContent.includes(t)), trecho);
const comTexto = (n, seletor, trecho) => esperar(n, ([s, t]) => { const e = document.querySelector(s); return !!e && e.innerText.includes(t); }, [seletor, trecho]);
const semModal = (n) => esperar(n, () => !document.querySelector('.dx-modal'));
const pronta = (n) => esperar(n, () => document.body.dataset.pronto === '1');
const texto = (n, seletor) => n.pagina.locator(seletor).first().innerText().catch(() => '');
const quantos = (n, seletor) => n.pagina.locator(seletor).count();
const semTransbordo = (n) => n.pagina.evaluate(() => { const t = document.getElementById('tela'); return t.scrollWidth <= t.clientWidth + 1; });
const semLixo = async (n) => !/undefined|NaN|\[object /.test(await texto(n, 'main#tela'));
const imagem = async (n, nome) => { if (IMAGENS) await n.imagem(path.join(IMAGENS, nome)); };
const limparAvisos = (n) => n.pagina.evaluate(() => document.querySelectorAll('#dx-avisos .dx-aviso').forEach((a) => a.remove()));
async function calado(fazer) {
  const original = console.error;
  console.error = () => {};
  try { return await fazer(); } finally { console.error = original; }
}

// O exemplo é criado pelo servidor; guardar a instância deixa o roteiro conferir o que a tela gravou nela.
function comExemplo(opcoes) {
  const guardado = {};
  return abrir({ modulos: MODULOS, ...opcoes, montar: { demo: { criar: async (o) => Object.assign(guardado, await Demo.criar({ ...o, extensoes: MODULOS })) } } })
    .then((n) => Object.assign(n, { exemplo: guardado }));
}
const escritas = (f) => f.chamadas.filter((x) => /\.(add|update|delete|complete)$/.test(x.metodo)).length;
const retrato = (m) => JSON.stringify({ bitrix: escritas(m.f), followups: m.db.all('SELECT id, status, quando FROM followups ORDER BY id'), eventos: m.db.get('SELECT COUNT(*) AS n FROM eventos').n });
// o negócio do funil Trabalhista (as etapas dele começam com o mesmo prefixo) cujo título começa pelo nome do cliente
const idDoLead = (m, nome) => {
  const prefixo = m.f.etapa('Trabalhista', 'Novo lead').split(':')[0];
  for (const [id, d] of m.f.negocios) if (String(d.STAGE_ID).split(':')[0] === prefixo && String(d.TITLE || '').startsWith(nome)) return Number(id);
  return 0;
};
const etapaDo = (m, id) => m.f.negocios.get(id).STAGE_ID;
const etapa = (m, nome) => m.f.etapa('Trabalhista', nome);

const colunaDe = (n, nomeEtapa) => n.pagina.locator('.funil-quadro .dx-qcol', { has: n.pagina.locator('h3', { hasText: nomeEtapa }) }).first();
const cartaoDe = (n, nomeEtapa, cliente) => colunaDe(n, nomeEtapa).locator('.dx-ficha', { hasText: cliente }).first();
const noQuadro = (n, nomeEtapa, cliente) => esperar(n, ([e, nome]) => Array.from(document.querySelectorAll('.funil-quadro .dx-qcol')).some((col) => col.querySelector('h3').textContent.startsWith(e) && col.textContent.includes(nome)), [nomeEtapa, cliente]);
const linhaDe = (n, trecho) => n.pagina.locator('.funil-agenda tbody tr', { hasText: trecho }).first();
const semLinha = (n, trecho) => esperar(n, (t) => !Array.from(document.querySelectorAll('.funil-agenda tbody tr')).some((tr) => tr.textContent.includes(t)), trecho);
const idDaLinha = async (n, trecho) => Number(await linhaDe(n, trecho).locator('[data-a="funil.fu.adiar"]').getAttribute('data-id'));
const followupDe = (m, id) => m.db.get('SELECT * FROM followups WHERE id = ?', id);

/* ───────────── comercial (906): #funil ───────────── */

async function comercialFunil() {
  const n = await comExemplo({ persona: 906, rota: '#funil' });
  try {
    const p = n.pagina, m = n.exemplo;
    const hoje = await p.evaluate(() => DX.hoje());
    const amanha = await p.evaluate((d) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); }, hoje);

    // ----- cabeçalho e indicadores -----
    c.igual(await texto(n, 'main#tela h1'), 'Funil trabalhista', '#funil: título');
    c.ok((await texto(n, 'main#tela .dx-cab-sobre')).includes('Tese trabalhista · leads do tráfego pago do escritório'), '#funil: linha de cima do título como na página 17');
    c.igual(await p.locator('.dx-cab-acoes a', { hasText: '+ Cadastro manual' }).getAttribute('href'), '#cadastro?tese=Trabalhista', '#funil: "+ Cadastro manual" abre o cadastro já na tese trabalhista');
    c.igual(await p.locator('.dx-cab-acoes a', { hasText: 'Agenda de follow-up' }).getAttribute('href'), '#followup', '#funil: "Agenda de follow-up" leva à agenda');
    const rotulos = await p.locator('main#tela .dx-kpi-r').allInnerTexts();
    c.igual(rotulos, ['Leads no mês', 'Qualificados', 'Contratos assinados', 'Follow-ups vencendo hoje', 'Pastas com a advogada'], '#funil: os cinco indicadores da página 17 (sem a IA conectada, "Qualificados")');
    const kpis = await texto(n, 'main#tela .dx-kpis');
    c.ok(kpis.includes('protocolo em até [N] dias'), '#funil: prazo de protocolo sem parâmetro aparece como [N]');
    c.ok(kpis.includes('dos leads') && !kpis.includes('por lead'), '#funil: a comercial vê a taxa de qualificação, mas não o custo por lead (só quem vê as despesas)');
    c.igual(await p.locator('main#tela a.dx-kpi', { hasText: 'Follow-ups vencendo hoje' }).getAttribute('href'), '#followup', '#funil: o indicador de follow-ups leva à agenda');

    // ----- quadro -----
    const titulos = await p.locator('.funil-quadro .dx-qcol h3').allInnerTexts();
    c.igual(titulos.map((t) => t.replace(/\s*·\s*\d+$/, '').trim()), ['Novo lead', 'Em qualificação', 'Contrato enviado', 'Assinado · reunião', 'Documentos pendentes', 'Pasta com a advogada'], '#funil: as seis colunas da página 17');
    for (const t of titulos) {
      const total = Number((/(\d+)$/.exec(t) || [])[1]);
      const cartoes = await colunaDe(n, t.replace(/\s*·\s*\d+$/, '').trim()).locator('.dx-ficha').count();
      c.igual(cartoes, total, `#funil: a coluna "${t}" tem os cartões que o número diz`);
    }
    const carlos = idDoLead(m, 'Carlos E. Souza');
    c.igual(await cartaoDe(n, 'Novo lead', 'Carlos E. Souza').locator('a.dx-ficha-n').getAttribute('href'), `#trabalhista/${carlos}`, '#funil: o nome no cartão abre a pasta trabalhista do lead');
    c.ok((await cartaoDe(n, 'Contrato enviado', 'Mateus A. Silva').innerText()).includes('sem assinatura há'), '#funil: contrato sem assinatura diz há quanto tempo');
    c.ok(((await cartaoDe(n, 'Contrato enviado', 'Mateus A. Silva').getAttribute('class')) || '').includes('t-vermelho'), '#funil: contrato parado há mais de 24h fica vermelho');
    c.ok((await cartaoDe(n, 'Documentos pendentes', 'Diego F. Lima').innerText()).includes('faltam CTPS e holerites'), '#funil: o cartão diz os documentos que faltam');
    c.igual(await cartaoDe(n, 'Documentos pendentes', 'Diego F. Lima').locator('[data-acao="enviar-pasta"]').count(), 0, '#funil: com documento faltando não há "Enviar pasta"');
    c.ok((await cartaoDe(n, 'Pasta com a advogada', 'Renata S. Costa').innerText()).includes('protocolo até'), '#funil: a pasta com a advogada mostra o limite do protocolo');
    c.igual(await quantos(n, '.funil-quadro [data-a="funil.mover"][data-acao="qualificar"]'), await colunaDe(n, 'Novo lead').locator('.dx-ficha').count(), '#funil: todo lead novo tem "Qualificar"');
    c.ok(await semTransbordo(n), '#funil 1500 px: a página não rola de lado (o quadro rola dentro dele)');
    c.ok(await semLixo(n), '#funil: nenhum "undefined" ou "NaN" na tela');
    await imagem(n, 'funil-906-1500.png');

    // ----- Qualificar -----
    await cartaoDe(n, 'Novo lead', 'Carlos E. Souza').locator('[data-acao="qualificar"]').click();
    c.ok(await comTexto(n, '.dx-modal', 'Passar Carlos E. Souza para "Em qualificação"?'), 'Qualificar: pede confirmação');
    await p.click('.dx-modal [data-dx-sim]');
    c.ok(await avisou(n, 'Carlos E. Souza: Em qualificação.'), 'Qualificar: aviso na tela');
    c.ok(await noQuadro(n, 'Em qualificação', 'Carlos E. Souza'), 'Qualificar: o cartão vai para "Em qualificação"');
    c.igual(etapaDo(m, carlos), etapa(m, 'Em qualificação'), 'Qualificar: a etapa mudou no Bitrix24');

    // ----- Modelo e contrato em Word -----
    const ivan = idDoLead(m, 'Ivan O. Cunha');
    await p.click('[data-a="funil.modelo"]');
    c.ok(await comTexto(n, '.dx-modal', 'O escritório ainda não enviou o modelo'), 'Modelo: diz que falta enviar');
    c.igual(await quantos(n, '[data-a="funil.modelo-enviar"]'), 0, 'Modelo: o comercial não troca o modelo');
    const [ex] = await Promise.all([p.waitForEvent('download'), p.click('[data-a="funil.modelo-exemplo"]')]);
    c.igual(ex.suggestedFilename(), 'Exemplo de modelo de contrato.docx', 'Modelo: baixa o exemplo');
    await p.click('.dx-modal .dx-modal-x');
    await semModal(n);
    const abrirGerar = async () => {
      await cartaoDe(n, 'Em qualificação', 'Ivan O. Cunha').locator('[data-acao="enviar-contrato"]').click();
      await comTexto(n, '.dx-modal h2', 'Registrar envio do contrato');
      await p.click('[data-a="funil.contrato-gerar"]');
      await esperar(n, () => !!document.querySelector('input[name="profissao"]'));
      await p.fill('input[name="profissao"]', 'Vendedor');
    };
    await abrirGerar();
    await calado(async () => {
      await p.locator('.dx-pergunta button[type=submit]').click();
      c.ok(await esperar(n, () => [...document.querySelectorAll('.dx-pergunta-e')].some((e) => !e.hidden && e.textContent.includes('ainda não enviou o modelo'))), 'Gerar contrato sem modelo: explica no próprio formulário');
    });
    // a diretoria põe o modelo na pasta, direto no Bitrix24
    const { contrato } = require('../dominio'), pastaM = m.f.pasta(require('../../bitrix/ids.json').drive['Modelos de peça'], 'Contratos');
    m.f.arquivo(pastaM, 'Contrato de honorários.docx', contrato.exemplo());
    const [ct] = await Promise.all([p.waitForEvent('download'), p.locator('.dx-pergunta button[type=submit]').click()]);
    c.ok(/^Contrato de honorários - .*\.docx$/.test(ct.suggestedFilename()), 'Gerar contrato: baixa o Word');
    c.ok(await avisou(n, 'Contrato gerado'), 'Gerar contrato: aviso na tela');
    await p.locator('.dx-modal [data-a="funil.fechar"]').click();
    await semModal(n); await limparAvisos(n);

    // ----- Enviar contrato (assinatura eletrônica não conectada) -----
    await cartaoDe(n, 'Em qualificação', 'Ivan O. Cunha').locator('[data-acao="enviar-contrato"]').click();
    c.ok(await comTexto(n, '.dx-modal h2', 'Registrar envio do contrato'), 'Enviar contrato: abre o registro do envio');
    const nc = await texto(n, '.dx-modal .dx-nc');
    c.ok(nc.includes('Assinatura eletrônica') && nc.includes('não conectado') && nc.includes('registre o envio'), 'Enviar contrato: diz que a assinatura eletrônica não está conectada e o que fazer à mão');
    let antes = retrato(m);
    await p.click('.dx-modal [data-a="funil.fechar"]');
    c.ok(await semModal(n), 'Enviar contrato: "Cancelar" fecha');
    c.igual(retrato(m), antes, 'Enviar contrato: cancelar não grava nada');
    await cartaoDe(n, 'Em qualificação', 'Ivan O. Cunha').locator('[data-acao="enviar-contrato"]').click();
    await comTexto(n, '.dx-modal h2', 'Registrar envio do contrato');
    const hojeBr = await p.evaluate(() => window.DX.hoje()), ontemBr = new Date(Date.parse(`${hojeBr}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
    c.igual([await p.inputValue('.dx-modal input[name="enviadoEm"]'), await p.getAttribute('.dx-modal input[name="enviadoEm"]', 'max')], [hojeBr, hojeBr], 'Enviar contrato: a data vem com hoje e não aceita futura');
    await p.fill('.dx-modal input[name="enviadoEm"]', ontemBr);
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Envio registrado'), 'Enviar contrato: aviso na tela');
    c.ok(await noQuadro(n, 'Contrato enviado', 'Ivan O. Cunha'), 'Enviar contrato: o cartão vai para "Contrato enviado"');
    c.ok(!!m.f.negocios.get(ivan).UF_CRM_DX_CONTENVEM && etapaDo(m, ivan) === etapa(m, 'Contrato enviado'), 'Enviar contrato: a data do envio e a etapa ficam no Bitrix24');

    c.igual(Date.parse(m.f.negocios.get(ivan).UF_CRM_DX_CONTENVEM), Date.parse(`${ontemBr}T12:00:00-03:00`), 'Enviar contrato: vale a data informada');

    // ----- Contrato assinado, com a reunião -----
    const paulo = idDoLead(m, 'Paulo T. Ramos');
    await pronta(n);
    await cartaoDe(n, 'Contrato enviado', 'Paulo T. Ramos').locator('[data-acao="contrato-assinado"]').click();
    c.ok(await comTexto(n, '.dx-modal h2', 'Registrar contrato assinado'), 'Contrato assinado: abre o registro');
    c.ok((await texto(n, '.dx-modal .dx-nc')).includes('não conectado'), 'Contrato assinado: diz que a assinatura eletrônica não está conectada');
    await p.fill('.dx-modal input[name="reuniaoEm"]', `${amanha}T14:00`);
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Assinatura registrada'), 'Contrato assinado: aviso na tela');
    c.ok(await noQuadro(n, 'Assinado · reunião', 'Paulo T. Ramos'), 'Contrato assinado: o cartão vai para "Assinado · reunião"');
    c.igual(Date.parse(m.f.negocios.get(paulo).UF_CRM_DX_REUNIAOEM), Date.parse(`${amanha}T14:00:00-03:00`), 'Contrato assinado: a reunião fica no Bitrix24 na hora de Brasília');
    c.ok((await cartaoDe(n, 'Assinado · reunião', 'Paulo T. Ramos').innerText()).includes('reunião amanhã 14h'), 'Contrato assinado: o cartão mostra a reunião');

    // ----- Pedir documentos -----
    const cristiano = idDoLead(m, 'Cristiano G. Schmidt');
    await pronta(n);
    await cartaoDe(n, 'Assinado · reunião', 'Cristiano G. Schmidt').locator('[data-acao="pedir-documentos"]').click();
    c.ok(await comTexto(n, '.dx-modal', 'Pedir os documentos a Cristiano G. Schmidt?'), 'Pedir documentos: pede confirmação');
    await p.click('.dx-modal [data-dx-sim]');
    c.ok(await noQuadro(n, 'Documentos pendentes', 'Cristiano G. Schmidt'), 'Pedir documentos: o cartão vai para "Documentos pendentes"');
    c.igual(etapaDo(m, cristiano), etapa(m, 'Documentos pendentes'), 'Pedir documentos: a etapa mudou no Bitrix24');

    // ----- Enviar pasta (documentos completos) -----
    const rebeca = idDoLead(m, 'Rebeca S. Costa');
    await pronta(n);
    await cartaoDe(n, 'Documentos pendentes', 'Rebeca S. Costa').locator('[data-acao="enviar-pasta"]').click();
    c.ok(await comTexto(n, '.dx-modal h2', 'Enviar pasta para a advogada'), 'Enviar pasta: pede a advogada');
    await p.selectOption('.dx-modal select[name="advogadoId"]', '907');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Pasta de Rebeca S. Costa enviada para a advogada.'), 'Enviar pasta: aviso na tela');
    c.ok(await noQuadro(n, 'Pasta com a advogada', 'Rebeca S. Costa'), 'Enviar pasta: o cartão vai para "Pasta com a advogada"');
    c.igual(String(m.f.negocios.get(rebeca).UF_CRM_DX_ADVOGADO), '907', 'Enviar pasta: a advogada escolhida fica no Bitrix24');

    // ----- Desqualificar -----
    const tatiane = idDoLead(m, 'Tatiane M. Rocha');
    const desqAntes = Number((/(\d+)/.exec(await texto(n, '.dx-cartao h2:has-text("Desqualificados")')) || [])[1]);
    await pronta(n);
    await cartaoDe(n, 'Novo lead', 'Tatiane M. Rocha').locator('[data-acao="desqualificar"]').click();
    c.ok(await comTexto(n, '.dx-modal h2', 'Desqualificar lead'), 'Desqualificar: abre a escolha do motivo');
    c.igual(await quantos(n, '.dx-modal input[name="motivo"]'), 4, 'Desqualificar: os quatro motivos da lista');
    await p.check('.dx-modal input[name="motivo"][value="Outro"]');
    antes = retrato(m);
    await p.click('.dx-modal button[type=submit]');
    c.ok(await comTexto(n, '.dx-modal .dx-pergunta-e', 'Com o motivo "Outro"'), 'Desqualificar: "Outro" sem detalhe é recusado dentro da janela');
    c.igual(retrato(m), antes, 'Desqualificar: a recusa não grava nada');
    await p.fill('.dx-modal textarea[name="detalhe"]', 'Já tem advogado em outra cidade');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Tatiane M. Rocha desqualificado: Outro.'), 'Desqualificar: aviso na tela');
    c.igual(etapaDo(m, tatiane), etapa(m, 'Desqualificado'), 'Desqualificar: a etapa mudou no Bitrix24');
    c.ok(await comTexto(n, 'main#tela', `Desqualificados · ${desqAntes + 1}`), 'Desqualificar: o total de desqualificados sobe');

    // ----- Desqualificados por motivo -----
    await pronta(n);
    await p.click('[data-a="funil.desq"][data-motivo="Prazo prescricional vencido"]');
    c.ok(await comTexto(n, '.dx-modal h2', 'Prazo prescricional vencido · 1'), 'Desqualificados: o motivo abre a lista dos leads');
    const simone = await texto(n, '.dx-modal');
    c.ok(simone.includes('Simone A. Brito') && simone.includes('desqualificado há'), 'Desqualificados: o lead e há quanto tempo');
    c.ok((await p.locator('.dx-modal a.dx-ficha, .dx-modal a.dx-ficha-n').first().getAttribute('href')).startsWith('#trabalhista/'), 'Desqualificados: o lead abre a pasta trabalhista');
    c.igual(await quantos(n, '.dx-modal [data-a="funil.reabrir"]'), 0, 'Desqualificados: a comercial não reabre (só advogada, coordenação técnica ou diretoria)');
    await p.click('.dx-modal .dx-modal-x');
    c.ok(await semModal(n), 'Desqualificados: a janela fecha');

    // ----- links e largura -----
    c.igual(await p.locator('.dx-cartao a', { hasText: 'Abrir uma pasta' }).getAttribute('href'), '#trabalhista', '"Abrir uma pasta" leva à lista de pastas trabalhistas');
    c.ok((await texto(n, 'main#tela .dx-barra')).includes('Distribuído'), 'Fase dos processos: a barra com as fases e a legenda');
    await n.largura(1070);
    c.ok(await semTransbordo(n), '#funil 1070 px: a página não rola de lado');
    await imagem(n, 'funil-906-1070.png');
    await n.largura(1500);
    await p.click('main#tela a.dx-kpi');
    c.ok(await esperar(n, () => location.hash === '#followup' && document.body.dataset.pronto === '1'), 'o indicador "Follow-ups vencendo hoje" abre a agenda');
    const problemas = await n.problemas();
    // o 409 provocado de propósito acima (gerar contrato sem modelo) sai uma vez no console
    const provocado = problemas.findIndex((x) => x.includes('status of 409'));
    if (provocado >= 0) problemas.splice(provocado, 1);
    c.ok(!problemas.length, `comercial #funil: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

/* ───────────── comercial (906): #followup ───────────── */

async function comercialAgenda() {
  const n = await comExemplo({ persona: 906, rota: '#followup' });
  try {
    const p = n.pagina, m = n.exemplo;
    const hoje = await p.evaluate(() => DX.hoje());
    const depois = await p.evaluate((d) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + 2); return x.toISOString().slice(0, 10); }, hoje);

    c.igual(await texto(n, 'main#tela h1'), 'Agenda de follow-up', '#followup: título');
    c.ok((await texto(n, 'main#tela .dx-cab-sobre')).includes('comercial pós-venda e IA Fernanda'), '#followup: linha de cima do título como na página 18');
    c.igual(await p.locator('[data-a="funil.periodo"][data-id="hoje"]').getAttribute('aria-pressed'), 'true', '#followup: abre em "Hoje"');
    c.igual(await p.locator('[data-a="funil.escopo"][data-id="meus"]').getAttribute('aria-pressed'), 'true', '#followup: a comercial abre na agenda dela');
    c.igual(await p.locator('main#tela .dx-kpi-r').allInnerTexts(), ['Cobrar assinatura', 'Reuniões agendadas', 'Cobrar documentos', 'Pastas prontas para enviar'], '#followup: os quatro indicadores da página 18');
    c.igual(await p.locator('.funil-agenda thead th').allInnerTexts(), ['Feito', 'Quando', 'O quê', 'Responsável', 'Canal', 'Ação'], '#followup: as colunas da tabela');
    const api = await p.evaluate(() => DX.api('/api/funil/followups'));
    c.igual(await quantos(n, '.funil-agenda tbody tr'), api.itens.length, '#followup: uma linha por follow-up atrasado ou de hoje');
    c.ok(api.itens.every((f) => f.responsavelId === '906'), '#followup: só os da comercial');
    c.ok(await esperar(n, (q) => { const s = document.querySelector('#menu [data-selo="followup"]'); return !!s && !s.hidden && s.textContent.trim() === String(q); }, api.itens.length), '#followup: o selo do menu conta os atrasados e os de hoje');
    c.ok((await linhaDe(n, 'Taís M. Rocha').innerText()).includes('Atrasado ·'), '#followup: o atrasado diz que está atrasado');
    c.ok((await linhaDe(n, 'Paula R. Dias').innerText()).includes('Hoje 14h'), '#followup: o de hoje mostra a hora');
    c.ok((await linhaDe(n, 'Mateus A. Silva').innerText()).includes('pela regra automática'), '#followup: o follow-up automático diz que veio da regra');
    const regras = await p.locator('.funil-regras li').allInnerTexts();
    c.igual(regras.length, 4, '#followup: as quatro regras automáticas da página 18');
    c.ok(regras.every((r) => r.includes('ligada')), '#followup: cada regra com o estado real (no exemplo, a automação está ligada)');
    c.ok(regras.some((r) => r.startsWith('Pasta completa') && r.includes('marca como feito quando ela dá o aceite na pasta trabalhista')), '#followup: a regra da pasta completa diz que o aceite na pasta conclui o "Conferir a pasta"');
    const docs = await texto(n, '.funil-docs');
    c.ok(['CTPS (física ou digital)', 'holerites', 'termo de rescisão', 'extrato do FGTS', 'documento com foto', 'comprovante de residência', 'provas (conversas, fotos, testemunhas)'].every((d) => docs.includes(d)), '#followup: os documentos pedidos ao cliente');
    const esperando = await p.locator('.funil-esperando a').count();
    c.ok(esperando > 0 && (await texto(n, '.funil-esperando h3')).includes(`· ${esperando}`), '#followup: os leads esperando documentos, com o número');
    c.ok((await p.locator('.funil-esperando a').first().getAttribute('href')).startsWith('#trabalhista/'), '#followup: o lead esperando documentos abre a pasta');
    c.ok((await linhaDe(n, 'Diego F. Lima').locator('.funil-oque a').getAttribute('href')).startsWith('#trabalhista/'), '#followup: o nome do cliente na tabela abre a pasta');
    c.ok(await semTransbordo(n), '#followup 1500 px: a página não rola de lado');
    c.ok(await semLixo(n), '#followup: nenhum "undefined" ou "NaN" na tela');
    await imagem(n, 'followup-906-1500.png');

    // ----- pílulas -----
    await p.click('[data-a="funil.periodo"][data-id="semana"]');
    c.ok(await esperar(n, () => location.hash.includes('periodo=semana') && document.body.dataset.pronto === '1' && document.querySelector('[data-a="funil.periodo"][data-id="semana"]').getAttribute('aria-pressed') === 'true'), '"Semana": fica no endereço e marcada');
    const semana = await p.evaluate(() => DX.api('/api/funil/followups?periodo=semana'));
    c.igual(await quantos(n, '.funil-agenda tbody tr'), semana.itens.length, '"Semana": a lista vai até 6 dias');
    c.ok(semana.itens.length > api.itens.length, '"Semana": mais follow-ups que "Hoje"');
    await p.click('[data-a="funil.escopo"][data-id="todos"]');
    c.ok(await esperar(n, () => location.hash.includes('escopo=todos') && document.querySelector('[data-a="funil.escopo"][data-id="todos"]').getAttribute('aria-pressed') === 'true'), '"Todos": fica no endereço e marcada');
    c.ok(await comTexto(n, '.funil-agenda', 'Conferir a pasta e dar o aceite'), '"Todos": aparece o follow-up da advogada');
    await p.click('[data-a="funil.escopo"][data-id="meus"]');
    c.ok(await esperar(n, () => location.hash.includes('escopo=meus') && !document.querySelector('.funil-agenda').textContent.includes('Conferir a pasta e dar o aceite')), '"Meus": volta só aos da comercial');
    await p.click('[data-a="funil.periodo"][data-id="hoje"]');
    c.ok(await esperar(n, (q) => !location.hash.includes('periodo=semana') && document.querySelectorAll('.funil-agenda tbody tr').length === q, api.itens.length), '"Hoje": volta aos atrasados e de hoje');

    // ----- caixinha de feito -----
    const tais = await idDaLinha(n, 'Taís M. Rocha');
    let antes = retrato(m);
    await linhaDe(n, 'Taís M. Rocha').locator('input.funil-feito').check();
    c.ok(await comTexto(n, '.dx-modal', 'Marcar como feito: Retomar o lead · Taís M. Rocha?'), 'Feito: pede confirmação');
    await p.click('.dx-modal [data-dx-nao]');
    c.ok(await esperar(n, () => !document.querySelector('.dx-modal')) && !(await linhaDe(n, 'Taís M. Rocha').locator('input.funil-feito').isChecked()), 'Feito: desistir desmarca a caixinha');
    c.igual(retrato(m), antes, 'Feito: desistir não grava nada');
    await linhaDe(n, 'Taís M. Rocha').locator('input.funil-feito').check();
    await p.click('.dx-modal [data-dx-sim]');
    c.ok(await avisou(n, 'Follow-up marcado como feito.'), 'Feito: aviso na tela');
    c.ok(await semLinha(n, 'Taís M. Rocha'), 'Feito: a linha sai da agenda');
    c.igual(followupDe(m, tais).status, 'feito', 'Feito: gravado no banco');

    // ----- Registrar contato -----
    const diego = await idDaLinha(n, 'Diego F. Lima');
    await linhaDe(n, 'Diego F. Lima').locator('[data-a="funil.fu.contato"]').click();
    c.ok(await comTexto(n, '.dx-modal h2', 'Registrar contato'), 'Registrar contato: abre a nota');
    await p.fill('.dx-modal textarea[name="nota"]', 'Falei com o cliente; manda a CTPS amanhã');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Contato registrado.'), 'Registrar contato: aviso na tela');
    c.ok(await semLinha(n, 'Diego F. Lima'), 'Registrar contato: a linha sai da agenda');
    c.ok(followupDe(m, diego).status === 'feito' && followupDe(m, diego).detalhe.includes('Conclusão: Falei com o cliente; manda a CTPS amanhã'), 'Registrar contato: a nota fica no follow-up');

    // ----- Automático (WhatsApp não conectado) -----
    const mateus = await idDaLinha(n, 'Mateus A. Silva');
    await linhaDe(n, 'Mateus A. Silva').locator('[data-a="funil.fu.auto"]').click();
    c.ok(await comTexto(n, '.dx-modal h2', 'Follow-up automático'), 'Automático: abre a explicação');
    const ncAuto = await texto(n, '.dx-modal .dx-nc');
    c.ok(ncAuto.includes('WhatsApp') && ncAuto.includes('não conectado') && ncAuto.includes('WhatsApp do escritório'), 'Automático: diz que o WhatsApp não está conectado e o que fazer à mão');
    antes = retrato(m);
    await p.click('.dx-modal [data-a="funil.fechar"]');
    c.ok(await semModal(n), 'Automático: "Fechar" fecha');
    c.igual(retrato(m), antes, 'Automático: fechar não grava nada');
    await linhaDe(n, 'Mateus A. Silva').locator('[data-a="funil.fu.auto"]').click();
    await comTexto(n, '.dx-modal h2', 'Follow-up automático');
    await p.fill('.dx-modal textarea[name="nota"]', 'Mandei o lembrete pelo WhatsApp do escritório');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Registrado: o follow-up ficou como feito.'), 'Automático: registrar o contato feito à mão');
    c.igual(followupDe(m, mateus).status, 'feito', 'Automático: gravado no banco');

    // ----- Entrar (videochamada não conectada) -----
    const paula = await idDaLinha(n, 'Paula R. Dias');
    await linhaDe(n, 'Paula R. Dias').locator('[data-a="funil.fu.entrar"]').click();
    c.ok(await comTexto(n, '.dx-modal h2', 'Entrar na reunião'), 'Entrar: abre a explicação');
    c.ok((await texto(n, '.dx-modal .dx-nc')).includes('Videochamada e agenda'), 'Entrar: diz que a videochamada não está ligada ao CRM');
    c.ok((await p.locator('.dx-modal a', { hasText: 'Abrir a pasta' }).getAttribute('href')).startsWith('#trabalhista/'), 'Entrar: "Abrir a pasta" leva à pasta do lead');
    await p.fill('.dx-modal textarea[name="nota"]', 'Reunião feita; contrato explicado');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Registrado: o follow-up ficou como feito.'), 'Entrar: registrar a reunião feita');
    c.igual(followupDe(m, paula).status, 'feito', 'Entrar: gravado no banco');

    // ----- Enviar pasta pela agenda -----
    const rebecaFu = await idDaLinha(n, 'Rebeca S. Costa');
    const rebeca = followupDe(m, rebecaFu).caso_id;
    await linhaDe(n, 'Rebeca S. Costa').locator('[data-a="funil.fu.pasta"]').click();
    c.ok(await comTexto(n, '.dx-modal h2', 'Enviar pasta para a advogada'), 'Enviar pasta (agenda): pede a advogada');
    await p.selectOption('.dx-modal select[name="advogadoId"]', '907');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Pasta de Rebeca S. Costa enviada para a advogada.'), 'Enviar pasta (agenda): aviso na tela');
    c.igual(etapaDo(m, rebeca), etapa(m, 'Pasta com a advogada'), 'Enviar pasta (agenda): a etapa mudou no Bitrix24');
    c.igual(followupDe(m, rebecaFu).status, 'feito', 'Enviar pasta (agenda): o follow-up ficou como feito');

    // ----- Adiar -----
    const juliana = await idDaLinha(n, 'Juliana A. Neves');
    await pronta(n);
    await linhaDe(n, 'Juliana A. Neves').locator('[data-a="funil.fu.adiar"]').click();
    c.ok(await comTexto(n, '.dx-modal h2', 'Adiar follow-up'), 'Adiar: abre a nova data');
    antes = retrato(m);
    await p.fill('.dx-modal input[name="dia"]', depois);
    await p.fill('.dx-modal textarea[name="motivo"]', 'ok');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await esperar(n, () => Array.from(document.querySelectorAll('.dx-modal .dx-erro')).some((e) => !e.hidden && e.textContent.trim())), 'Adiar: motivo curto é recusado embaixo do campo');
    c.igual(retrato(m), antes, 'Adiar: a recusa não grava nada');
    await p.fill('.dx-modal textarea[name="motivo"]', 'A cliente pediu para ligar depois');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Follow-up adiado para'), 'Adiar: aviso na tela');
    c.igual(followupDe(m, juliana).quando, depois, 'Adiar: a nova data fica no banco');

    // ----- Cancelar -----
    const flavia = await idDaLinha(n, 'Flávia L. Azevedo');
    await pronta(n);
    await linhaDe(n, 'Flávia L. Azevedo').locator('[data-a="funil.fu.cancelar"]').click();
    c.ok(await comTexto(n, '.dx-modal h2', 'Cancelar follow-up'), 'Cancelar: pede o motivo');
    antes = retrato(m);
    await p.click('.dx-modal [data-dx-nao]');
    c.ok(await semModal(n), 'Cancelar: "Voltar" fecha');
    c.igual(retrato(m), antes, 'Cancelar: voltar não grava nada');
    await linhaDe(n, 'Flávia L. Azevedo').locator('[data-a="funil.fu.cancelar"]').click();
    await comTexto(n, '.dx-modal h2', 'Cancelar follow-up');
    await p.fill('.dx-modal textarea[name="motivo"]', 'A cliente assinou pelo papel');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Follow-up cancelado.'), 'Cancelar: aviso na tela');
    c.igual(followupDe(m, flavia).status, 'cancelado', 'Cancelar: gravado no banco');

    // ----- + Novo follow-up -----
    await pronta(n);
    await p.click('[data-a="funil.fu.novo"]');
    c.ok(await comTexto(n, '.dx-modal h2', 'Novo follow-up'), '+ Novo follow-up: abre o formulário');
    const opcoes = await p.locator('.dx-modal select[name="casoId"] option').allInnerTexts();
    const aline = opcoes.find((o) => o.startsWith('Aline D. Pereira'));
    c.ok(!!aline && aline.includes('Documentos pendentes'), '+ Novo follow-up: os leads em aberto, com a etapa');
    c.igual(await p.inputValue('.dx-modal select[name="responsavelId"]'), '906', '+ Novo follow-up: a responsável começa sendo quem agenda');
    await p.selectOption('.dx-modal select[name="casoId"]', { label: aline });
    await p.fill('.dx-modal input[name="oque"]', 'Cobrar o extrato do FGTS');
    await p.fill('.dx-modal input[name="hora"]', '18:30');
    await p.selectOption('.dx-modal select[name="canal"]', 'Telefone');
    await p.fill('.dx-modal textarea[name="detalhe"]', 'Pedir também os holerites');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Follow-up agendado.'), '+ Novo follow-up: aviso na tela');
    const novo = m.db.get("SELECT * FROM followups WHERE oque = 'Cobrar o extrato do FGTS'");
    c.ok(!!novo && novo.responsavel_id === '906' && novo.canal === 'Telefone' && novo.auto === 0 && Date.parse(novo.quando) === Date.parse(`${hoje}T18:30:00-03:00`), '+ Novo follow-up: gravado no banco com o lead, a hora de Brasília, o canal e a responsável');
    c.ok(await comTexto(n, '.funil-agenda', 'Cobrar o extrato do FGTS'), '+ Novo follow-up: aparece na agenda de hoje');

    // ----- "Enviar pasta" de lead com documento faltando: a janela diz por que não dá e nada é gravado -----
    await pronta(n);
    await p.click('[data-a="funil.fu.novo"]');
    await comTexto(n, '.dx-modal h2', 'Novo follow-up');
    await p.selectOption('.dx-modal select[name="casoId"]', { label: aline });
    await p.fill('.dx-modal input[name="oque"]', 'Enviar a pasta à advogada');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Follow-up agendado.') && await comTexto(n, '.funil-agenda', 'Enviar a pasta à advogada · Aline D. Pereira'), 'Enviar pasta (incompleta): o follow-up entra na agenda com o botão "Enviar pasta"');
    await pronta(n);
    antes = retrato(m);
    await linhaDe(n, 'Enviar a pasta à advogada · Aline D. Pereira').locator('[data-a="funil.fu.pasta"]').click();
    c.ok(await comTexto(n, '.dx-modal', 'a pasta só vai para a advogada completa'), 'Enviar pasta (incompleta): a janela diz que faltam documentos');
    c.ok((await p.locator('.dx-modal a', { hasText: 'Abrir a pasta' }).getAttribute('href')).startsWith('#trabalhista/'), 'Enviar pasta (incompleta): "Abrir a pasta" leva à pasta do lead');
    await p.click('.dx-modal [data-a="funil.fechar"]');
    c.ok(await semModal(n), 'Enviar pasta (incompleta): "Fechar" fecha');
    c.igual(retrato(m), antes, 'Enviar pasta (incompleta): nada gravado');

    await n.largura(1070);
    c.ok(await semTransbordo(n), '#followup 1070 px: a página não rola de lado');
    await imagem(n, 'followup-906-1070.png');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `comercial #followup: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

/* ───────────── diretoria (901) ───────────── */

async function diretoria() {
  const n = await comExemplo({ persona: 901, rota: '#funil' });
  try {
    const p = n.pagina, m = n.exemplo;
    const kpis = await texto(n, 'main#tela .dx-kpis');
    c.ok(/R\$ [\d.,]+ por lead/.test(kpis) && /R\$ [\d.,]+ por contrato/.test(kpis), 'diretoria: o custo do tráfego pago por lead e por contrato');
    c.ok(await semLixo(n), 'diretoria: nenhum "undefined" ou "NaN" na tela');
    await p.click('[data-a="funil.desq"][data-motivo="Sem vínculo de emprego"]');
    c.ok(await comTexto(n, '.dx-modal h2', 'Sem vínculo de emprego'), 'diretoria: o motivo abre a lista');
    const botao = p.locator('.dx-modal [data-a="funil.reabrir"]').first();
    c.ok(await botao.count() === 1, 'diretoria: "Reabrir lead" na lista dos desqualificados');
    const id = Number(await botao.getAttribute('data-id'));
    await botao.click();
    c.ok(await comTexto(n, '.dx-modal[role="alertdialog"]', 'volta para "Em qualificação"'), 'Reabrir lead: pede confirmação');
    await p.click('.dx-modal[role="alertdialog"] [data-dx-sim]');
    c.ok(await avisou(n, 'voltou para "Em qualificação"'), 'Reabrir lead: aviso na tela');
    c.igual(etapaDo(m, id), etapa(m, 'Em qualificação'), 'Reabrir lead: a etapa mudou no Bitrix24');
    await n.ir('#followup');
    c.igual(await p.locator('[data-a="funil.escopo"][data-id="todos"]').getAttribute('aria-pressed'), 'true', 'diretoria: a agenda abre com a equipe toda');
    await imagem(n, 'followup-901-1500.png');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `diretoria: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

/* ───────────── advogada (907) e coordenação administrativa (903) ───────────── */

async function advogada() {
  const n = await comExemplo({ persona: 907, rota: '#funil' });
  try {
    const p = n.pagina;
    const colunas = await p.locator('.funil-quadro .dx-qcol').evaluateAll((cs) => cs.map((col) => [col.querySelector('h3').textContent.replace(/\s*·\s*\d+$/, '').trim(), col.querySelectorAll('.dx-ficha').length]));
    c.ok(colunas.filter(([, k]) => k).map(([e]) => e).join() === 'Pasta com a advogada', `advogada: só os casos dela, que estão na pasta com a advogada (veio ${JSON.stringify(colunas)})`);
    c.igual(await quantos(n, '.dx-cab-acoes a:has-text("Cadastro manual")'), 0, 'advogada: sem "+ Cadastro manual" (não faz cadastro)');
    c.igual(await quantos(n, '[data-a="funil.mover"]'), 0, 'advogada: sem botões de etapa no funil (as ações dela ficam na pasta trabalhista)');
    c.ok((await texto(n, '.dx-cartao:has(h2:has-text("Desqualificados"))')).includes('Nenhum lead desqualificado'), 'advogada: desqualificados vazio, com a explicação');
    await n.ir('#followup');
    c.igual(await quantos(n, '[data-a="funil.escopo"]'), 0, 'advogada: a agenda é só a dela, sem "Meus/Todos"');
    c.ok(await comTexto(n, '.funil-agenda', 'Conferir a pasta e dar o aceite'), 'advogada: o follow-up dela aparece');
    const abrir = p.locator('.funil-agenda tr', { hasText: 'Conferir a pasta e dar o aceite' }).locator('.funil-botoes a', { hasText: 'Abrir a pasta' });
    c.ok((await abrir.count()) === 1 && (await abrir.getAttribute('href')).startsWith('#trabalhista/'), 'advogada: "Conferir a pasta" abre a pasta do caso, onde ela dá o aceite');
    await p.click('[data-a="funil.fu.novo"]');
    await comTexto(n, '.dx-modal h2', 'Novo follow-up');
    c.igual(await p.locator('.dx-modal select[name="responsavelId"] option').allInnerTexts(), ['Dra. Renata Moura (advocacia)'], 'advogada: só agenda para ela mesma');
    await p.click('.dx-modal [data-dx-nao]');
    await imagem(n, 'followup-907-1500.png');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `advogada: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

async function coordenacaoAdm() {
  const n = await comExemplo({ persona: 903, rota: '#funil' });
  try {
    c.igual(await quantos(n, '[data-a="funil.mover"]'), 0, 'coordenação administrativa: lê o funil sem botões de etapa');
    c.ok((await quantos(n, '.funil-quadro .dx-ficha')) > 0, 'coordenação administrativa: vê os cartões');
    await n.ir('#followup');
    c.igual(await quantos(n, 'input.funil-feito'), 0, 'coordenação administrativa: sem a caixinha de feito');
    c.igual(await quantos(n, '[data-a="funil.fu.novo"]'), 0, 'coordenação administrativa: sem "+ Novo follow-up"');
    c.ok(!(await n.pagina.locator('.funil-agenda thead th').allInnerTexts()).includes('Ação'), 'coordenação administrativa: sem a coluna de ações');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `coordenação administrativa: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

/* ───────────── sem dados de exemplo (Bitrix24 de mentira vazio) ───────────── */

async function semExemplo() {
  const n = await abrir({ real: true, usuario: 906, rota: '#funil', modulos: MODULOS });
  try {
    const p = n.pagina;
    c.igual(await quantos(n, '.funil-quadro .dx-qvazio'), 6, 'sem dados: as seis colunas dizem o que entraria nelas');
    c.ok((await texto(n, '.funil-quadro')).includes('Os leads do tráfego pago e do cadastro manual entram aqui.'), 'sem dados: a coluna "Novo lead" explica o que aparece ali');
    c.ok((await texto(n, '.dx-cartao:has(h2:has-text("Fase dos processos"))')).includes('Quando um lead vira processo'), 'sem dados: fases dos processos vazio, com a explicação (sem gráfico sem eixo)');
    c.ok((await texto(n, '.dx-cartao:has(h2:has-text("Desqualificados"))')).includes('Nenhum lead desqualificado'), 'sem dados: desqualificados vazio, com a explicação');
    c.ok(await semLixo(n), 'sem dados: nenhum "undefined" ou "NaN" no funil');
    await imagem(n, 'funil-real-906.png');
    await n.ir('#followup');
    c.ok((await texto(n, '.funil-agenda')).includes('Nenhum follow-up atrasado nem marcado para hoje na sua agenda'), 'sem dados: a agenda vazia diz o que apareceria');
    c.ok((await p.locator('.funil-regras li').allInnerTexts()).every((r) => r.includes('desligada')), 'sem dados: as regras dizem que estão desligadas (parâmetro desligado)');
    c.ok((await texto(n, '.dx-cartao:has(h2:has-text("Regras automáticas"))')).includes('Perfis e permissões › Parâmetros'), 'sem dados: diz onde ligar as regras');
    c.ok((await texto(n, '.funil-esperando')).includes('Nenhum lead esperando documentos agora'), 'sem dados: ninguém esperando documentos, com a explicação');
    await p.click('[data-a="funil.fu.novo"]');
    c.ok(await comTexto(n, '.dx-modal', 'Não há lead em aberto no funil trabalhista para agendar.'), 'sem dados: "+ Novo follow-up" diz por que não dá para agendar');
    c.igual(await p.locator('.dx-modal a', { hasText: 'Abrir o funil' }).getAttribute('href'), '#funil', 'sem dados: e leva ao funil');
    await p.click('.dx-modal .dx-modal-x');
    c.ok(await semLixo(n), 'sem dados: nenhum "undefined" ou "NaN" na agenda');
    await imagem(n, 'followup-real-906.png');

    // Bitrix24 fora do ar ao abrir: erro claro e "Tentar de novo".
    n.f.novo('Trabalhista', 'Novo lead', { TITLE: 'Bruno K. Dias — Reclamação trabalhista', CONTACT_ID: n.f.contato({ nome: 'Bruno K. Dias' }), COMERCIAL: '906' });
    n.f.falhar('crm.deal.list', 1);
    await calado(() => n.ir('#funil'));
    const tela = await texto(n, 'main#tela');
    c.ok(tela.includes('Tentar de novo'), `Bitrix24 fora do ar: a tela diz o que houve e oferece "Tentar de novo" (veio: ${tela.replace(/\n+/g, ' / ').slice(0, 140)})`);
    await p.click('main#tela .dx-erro-cx button');
    c.ok(await esperar(n, () => document.body.dataset.pronto === '1' && !!document.querySelector('.funil-quadro') && document.querySelector('.funil-quadro').textContent.includes('Bruno K. Dias')), 'Bitrix24 de volta: "Tentar de novo" abre o funil com o lead');
    c.igual(await quantos(n, 'main#tela .dx-nota:has-text("Leitura parcial do funil")'), 0, 'funil pequeno: sem aviso de leitura parcial');

    // Histórico que passou do teto de uma leitura (3.000 encerrados mais novos que o lead): o lead em aberto continua no quadro
    // e na agenda, e a tela avisa que os números contam os mais recentes.
    for (let i = 0; i < 3001; i++) n.f.novo('Trabalhista', 'Desqualificado', { TITLE: `Lead ${i} — Reclamação trabalhista` });
    await calado(() => n.ir('#funil'));
    c.ok((await texto(n, '.funil-quadro')).includes('Bruno K. Dias'), 'mais de 3.000 encerrados: o lead em aberto mais antigo continua no quadro');
    c.ok((await texto(n, 'main#tela .dx-nota:has-text("Leitura parcial do funil")')).includes('contam os 3.000 mais recentes de cada grupo'), 'mais de 3.000 encerrados: a tela avisa que a leitura é parcial');
    c.ok(await semLixo(n), 'mais de 3.000 encerrados: nenhum "undefined" ou "NaN" no funil');
    await calado(() => n.ir('#followup'));
    await p.click('[data-a="funil.fu.novo"]');
    c.ok(await esperar(n, () => Array.from(document.querySelectorAll('.dx-modal select option')).some((o) => o.textContent.includes('Bruno K. Dias'))), 'mais de 3.000 encerrados: "+ Novo follow-up" oferece o lead em aberto');
    await p.click('.dx-modal .dx-modal-x');

    // Coluna com mais leads do que cabem nela (60 cartões): o resto é contado e o link leva à lista das pastas trabalhistas.
    for (let i = 0; i < 60; i++) n.f.novo('Trabalhista', 'Novo lead', { TITLE: `Lead novo ${i} — Reclamação trabalhista`, COMERCIAL: '906' });
    await calado(() => n.ir('#funil'));
    const novos = colunaDe(n, 'Novo lead');
    c.ok((await novos.locator('h3').innerText()).includes('61'), 'mais de 60 leads na etapa: o título da coluna conta todos');
    c.igual(await novos.locator('.dx-ficha').count(), 60, 'mais de 60 leads na etapa: a coluna mostra 60 cartões');
    c.ok((await novos.locator('.funil-mais').innerText()).includes('+ 1 lead nesta etapa'), 'mais de 60 leads na etapa: a coluna diz quantos ficaram de fora');
    c.igual(await novos.locator('.funil-mais a').getAttribute('href'), '#trabalhista', 'mais de 60 leads na etapa: "Pasta trabalhista" leva à lista das pastas');
    const problemas = await n.problemas([/502|503/]);
    c.ok(!problemas.length, `sem dados: sem erro de JavaScript nem violação de CSP além da falha provocada: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

/* ───────────── HTML no dado (CRM sem exemplo, diretoria de verdade) ───────────── */

// Nome de cliente, título, campanha, follow-up e responsável com HTML no Bitrix24 e no banco: tudo aparece como texto, nenhum
// elemento é criado e nenhum diálogo dispara. A diretoria de verdade (fora do exemplo) vê também "Ver os parâmetros".
async function injecao() {
  const XSS = ['<img src=x onerror=alert(1)>', '"><script>alert(1)</script>'];
  let dialogos = 0;
  const n = await abrir({
    real: true, usuario: 901, rota: '#funil', modulos: MODULOS,
    antes: async (pagina, t) => {
      pagina.on('dialog', () => { dialogos++; });
      const contato = (nome) => t.f.contato({ nome });
      const novo = t.f.novo('Trabalhista', 'Novo lead', { TITLE: `${XSS[1]} — Reclamação trabalhista`, CONTACT_ID: contato(XSS[0]), COMERCIAL: '906', CAMPANHA: `${XSS[1]} · Rescisão` });
      t.f.novo('Trabalhista', 'Documentos pendentes', { TITLE: 'Pasta — Reclamação trabalhista', CONTACT_ID: contato(`Docs ${XSS[1]}`), COMERCIAL: '906', CAMPANHA: XSS[0] });
      t.f.novo('Trabalhista', 'Desqualificado', { TITLE: XSS[0], CONTACT_ID: contato(`Desq ${XSS[0]}`), MOTDESQ: 'Outro' });
      t.db.ins('followups', { caso_id: novo, cliente: XSS[0], quando: R.hojeBR(), oque: `Ligar ${XSS[1]}`, detalhe: XSS[0], responsavel_id: '901', responsavel_nome: `${XSS[1]} Diretoria`, canal: XSS[0], auto: 0, status: 'aberto', criado_em: new Date().toISOString() });
    },
  });
  try {
    const p = n.pagina, injetado = 'main#tela img[src="x"], main#tela script, .dx-modal img[src="x"], .dx-modal script';
    const quadro = await texto(n, '.funil-quadro');
    c.ok(quadro.includes(XSS[0]) && quadro.includes(XSS[1]) && quadro.includes(`Docs ${XSS[1]}`), 'HTML no dado: nome e campanha com HTML aparecem como texto nos cartões');
    c.igual(await quantos(n, injetado), 0, 'HTML no dado: nenhuma imagem nem script criado no funil');
    await p.click('[data-a="funil.desq"][data-motivo="Outro"]');
    c.ok(await comTexto(n, '.dx-modal', `Desq ${XSS[0]}`), 'HTML no dado: o desqualificado aparece como texto na lista do motivo');
    c.igual(await quantos(n, injetado), 0, 'HTML no dado: nada criado na lista dos desqualificados');
    await p.click('.dx-modal .dx-modal-x');
    await semModal(n);
    await n.ir('#followup');
    const agenda = await texto(n, '.funil-agenda');
    c.ok(agenda.includes(`Ligar ${XSS[1]}`) && agenda.includes(XSS[0]), 'HTML no dado: o follow-up com HTML aparece como texto na agenda');
    c.ok((await texto(n, '.funil-esperando')).includes(`Docs ${XSS[1]}`), 'HTML no dado: o lead esperando documentos aparece como texto');
    c.igual(await quantos(n, injetado), 0, 'HTML no dado: nenhuma imagem nem script criado na agenda');
    await linhaDe(n, 'Ligar').locator('[data-a="funil.fu.contato"]').click();
    c.ok(await comTexto(n, '.dx-modal', `Ligar ${XSS[1]}`), 'HTML no dado: a janela de "Registrar contato" mostra o texto como texto');
    c.igual(await quantos(n, injetado), 0, 'HTML no dado: nada criado na janela');
    await p.click('.dx-modal [data-dx-nao]');
    await semModal(n);
    c.igual(await p.locator('.dx-cartao a', { hasText: 'Ver os parâmetros' }).getAttribute('href'), '#perfis/parametros', 'diretoria de verdade: "Ver os parâmetros" leva aos parâmetros do escritório');
    c.igual(dialogos, 0, 'HTML no dado: nenhum diálogo disparou');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `HTML no dado: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

// Orçamento recusado pela parceira (com o motivo, como o Portal grava no MOTENC): a rotina indicacoes.recusas agenda o follow-up
// de recuperação para o comercial do caso; a agenda mostra "recusado · motivo", o detalhe como texto e os botões Recuperado/Perdido.
async function recusa() {
  const XSS = '<img src=x onerror=alert(1)>';
  let dialogos = 0, casoId = 0;
  const n = await abrir({
    real: true, usuario: 906, rota: '#followup?periodo=semana', modulos: ['funil', 'indicacoes'],
    antes: async (pagina, t) => {
      pagina.on('dialog', () => { dialogos++; });
      casoId = t.f.novo('Indicações', 'Orçamento recusado', { TITLE: 'Defesa — Banco Gama', COMPANY_ID: t.empresas['Revisa Mais Consultoria'], CONTACT_ID: t.f.contato({ nome: `Cliente ${XSS}` }), TESE: 'Defesa da empresa', ORIGEM: 'Defesa captada', NUMERO: 'SOL-2026-0950', ORCVALOR: 2100, ORCSIT: 'Recusado', MOTENC: `Recusa do orçamento: Outro — ${XSS} quer parcelar`, COMERCIAL: '906' });
      t.db.run("INSERT OR REPLACE INTO config (k, v) VALUES ('auto_followups', 'true')");
      await t.rotina('indicacoes.recusas');
    },
  });
  try {
    const p = n.pagina, injetado = 'main#tela img[src="x"], main#tela script, .dx-modal img[src="x"], .dx-modal script';
    const linha = linhaDe(n, 'Recuperar orçamento recusado');
    c.ok(await linha.count() === 1, 'recusa: o follow-up de recuperação aparece na agenda do comercial');
    const t = await linha.innerText();
    c.ok(t.includes('recusado · Outro'), `recusa: a linha mostra "recusado · motivo" (${t.replace(/\n/g, ' | ')})`);
    c.ok(t.includes(`${XSS} quer parcelar`), 'recusa: o detalhe com HTML aparece como texto');
    c.igual(await quantos(n, injetado), 0, 'recusa: nenhuma imagem nem script criado');
    await linha.locator('[data-a="funil.recusa"][data-decisao="perdido"]').click();
    c.ok(await comTexto(n, '.dx-modal', 'Orçamento perdido'), 'recusa: Perdido pede a nota');
    await p.fill('.dx-modal textarea', 'A parceira fechou com outro escritório.');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await semModal(n), 'recusa: Perdido fecha a janela');
    const r = n.db.get('SELECT situacao, nota, decidido_por_id FROM recusas WHERE caso_id = ?', casoId);
    c.igual(r, { situacao: 'perdido', nota: 'A parceira fechou com outro escritório.', decidido_por_id: '906' }, 'recusa: a decisão fica no banco do CRM');
    c.igual(n.f.negocios.get(casoId).STAGE_ID, n.f.etapa('Indicações', 'Orçamento recusado'), 'recusa: Perdido não mexe no Bitrix24');
    await esperar(n, () => !document.querySelector('[data-a="funil.recusa"]'));       // a janela fecha antes de a tela recarregar
    c.igual(await quantos(n, '[data-a="funil.recusa"]'), 0, 'recusa: decidida, os botões somem');
    c.igual(dialogos, 0, 'recusa: nenhum diálogo disparou');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `recusa: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

(async () => {
  for (const [nome, parte] of [['recusa do orçamento', recusa], ['comercial #funil', comercialFunil], ['comercial #followup', comercialAgenda], ['diretoria', diretoria], ['advogada', advogada], ['coordenação administrativa', coordenacaoAdm], ['sem exemplo', semExemplo], ['HTML no dado', injecao]]) {
    try { await parte(); } catch (e) { c.ok(false, `${nome}: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  }
  // Auditoria do front: no celular (390 × 844) a tela não pode rolar de lado (etiqueta, botão ou grade que passava da borda).
  try {
    const cel = await abrir({ persona: 906, rota: '#funil', modulos: MODULOS, largura: 390, altura: 844 });
    try {
      c.igual(await cel.rolagemDeLado(['#funil', '#followup']), [], 'celular 390 × 844: nenhuma rota da tela rola de lado');
      c.ok(cel.semErros(), 'celular 390 × 844: sem erro de JavaScript: ' + cel.erros.join(' | '));
    } finally { await cel.fechar(); }
  } catch (e) { c.ok(false, `celular: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  c.fim();
})();
