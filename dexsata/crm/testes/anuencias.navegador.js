'use strict';
// Roteiro de navegador do módulo "anuencias": #anuencias (Anuências, documentos e cobranças, página 15 do layout).
// Modo de exemplo como coordenação administrativa (903) e diretoria (901); o CRM sem dados (Bitrix24 de mentira) como 903,
// vazio e depois com um pedido e uma fatura (fora do exemplo os links do WhatsApp e do e-mail levam o destinatário); e o
// financeiro (904), que não entra. Cada pílula, caixa de marcar, botão, link e formulário é exercitado, e o que a tela
// grava é conferido no Bitrix24 de mentira e no banco.
//   node crm/testes/anuencias.navegador.js            ANUENCIAS_IMAGENS=/pasta guarda imagens das telas
//   ANUENCIAS_RELOGIO=2026-12-18T15:00:00Z node crm/testes/anuencias.navegador.js   o servidor (e o exemplo, que nasce do relógio
//   dele) começa nesse instante e anda dali: confere a agenda numa sexta-feira ou numa véspera de feriado.
const path = require('node:path');
const { abrir, conferidor } = require('./navegador');
const Demo = require('../demo');
const B = require('../dominio/base');
const R = require('../../lib/regras');

const MODULOS = ['anuencias'];
const IMAGENS = process.env.ANUENCIAS_IMAGENS || '';
const DESLOCAMENTO = process.env.ANUENCIAS_RELOGIO ? Date.parse(process.env.ANUENCIAS_RELOGIO) - Date.now() : 0;
if (Number.isNaN(DESLOCAMENTO)) { console.error('ANUENCIAS_RELOGIO: instante inválido (ex.: 2026-12-18T15:00:00Z).'); process.exit(2); }
const agora = () => new Date(Date.now() + DESLOCAMENTO);
const COM_RELOGIO = DESLOCAMENTO ? { relogio: agora } : {};
// O item do exemplo que a etapa precisa: sem ele a etapa para com o motivo, em vez de um TypeError mais adiante.
const exige = (valor, oQue) => { if (!valor) throw new Error(`o painel não trouxe ${oQue}`); return valor; };
const TITULO_AVISO = 'Aviso à parceira: cliente sem anuência', TITULO_DOCS = 'Cobrança à parceira: documentos pendentes';
const c = conferidor();

const esperar = (n, fn, arg) => n.pagina.waitForFunction(fn, arg, { timeout: 10000 }).then(() => true, () => false);
const avisou = (n, trecho) => esperar(n, (t) => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => a.textContent.includes(t)), trecho);
// A casca só renova o tempo de um aviso igual que ainda está na tela: antes de cada ação, os avisos da anterior saem.
const limparAvisos = (n) => n.pagina.evaluate(() => document.querySelectorAll('#dx-avisos .dx-aviso').forEach((a) => a.remove()));
const clicar = async (n, seletor) => { await limparAvisos(n); await n.pagina.click(seletor); };
const comTexto = (n, seletor, trecho) => esperar(n, ([s, t]) => { const e = document.querySelector(s); return !!e && e.innerText.includes(t); }, [seletor, trecho]);
const semModal = (n) => esperar(n, () => !document.querySelector('.dx-modal'));
const texto = (n, seletor) => n.pagina.locator(seletor).first().innerText().catch(() => '');
const quantos = (n, seletor) => n.pagina.locator(seletor).count();
const semTransbordo = (n) => n.pagina.evaluate(() => { const t = document.getElementById('tela'); return t.scrollWidth <= t.clientWidth + 1; });
const imagem = async (n, nome) => { if (IMAGENS) await n.imagem(path.join(IMAGENS, nome)); };
const api = (n, caminho) => n.pagina.evaluate((cm) => window.DX.api(cm), caminho);
const AGENDA = '#anuencias-agenda tbody tr';
// O chip da coluna "Quando", pela mesma regra da tela: os dados do exemplo andam com a data de hoje.
function rotuloQuando(vence, hoje) {
  const d = Math.round((Date.parse(`${vence}T12:00:00Z`) - Date.parse(`${hoje}T12:00:00Z`)) / 864e5);
  return d < 0 ? 'Atrasada' : d === 0 ? 'Vence hoje' : d === 1 ? 'Amanhã' : `Em ${d} dias`;
}
const linha = (n, trecho) => n.pagina.locator(AGENDA, { hasText: trecho }).first();
// O modal de cima é o único fundo sem "inert" (a casca trava os de baixo).
const MODAL = '.dx-modal-fundo:not([inert]) .dx-modal';
const comModal = (n, titulo) => comTexto(n, `${MODAL} .dx-modal-cab h2`, titulo);
const enviarModal = (n) => clicar(n, `${MODAL} button[type=submit]`);
const cancelarModal = (n) => n.pagina.click(`${MODAL} [data-dx-nao]`);
const fecharModal = (n) => n.pagina.click(`${MODAL} .dx-modal-x`);
const confirmar = async (n) => { await n.pagina.waitForSelector(`${MODAL} [data-dx-sim]`, { timeout: 10000 }); await clicar(n, `${MODAL} [data-dx-sim]`); };

// O exemplo é criado pelo servidor; guardar a instância deixa o roteiro conferir o que a tela gravou nela.
function comExemplo(opcoes) {
  const guardado = {};
  return abrir({ modulos: MODULOS, ...COM_RELOGIO, ...opcoes, montar: { demo: { criar: async (o) => Object.assign(guardado, await Demo.criar({ ...o, extensoes: MODULOS })) } } })
    .then((n) => Object.assign(n, { exemplo: guardado }));
}
const eventos = (m, casoId, titulo) => m.db.all('SELECT titulo, texto, quem_nome FROM eventos WHERE caso_id = ? AND titulo = ? ORDER BY id', casoId, titulo);
const comentarios = (m, id) => [...m.f.comentarios.values()].filter((x) => Number(x.ENTITY_ID) === Number(id)).map((x) => x.COMMENT);
const etapaNoBitrix = (m, funil, id, nome) => m.f.negocios.get(id).STAGE_ID === m.f.etapa(funil, nome);
async function noWhatsApp(n, seletor) {
  const [popup] = await Promise.all([n.pagina.waitForEvent('popup', { timeout: 10000 }), n.pagina.click(seletor)]);
  const url = popup.url();
  await popup.close();
  return url;
}
async function copiou(n, campo) {
  await clicar(n, `${MODAL} [data-a="anuencias.copiar"]`);
  const ok = await avisou(n, 'Texto copiado.');
  const area = await n.pagina.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  const valor = await n.pagina.locator(`#${campo}`).inputValue();
  return ok && area === valor && valor.length > 20;
}

async function coordenacao() {
  const n = await comExemplo({ persona: 903, rota: '#anuencias' });
  try {
    const p = n.pagina, m = n.exemplo;
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await p.context().route(/^https:\/\/wa\.me\//, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<title>WhatsApp</title>' }));
    // O e-mail abriria o programa de e-mail: o roteiro guarda o endereço montado e não segue o link.
    await p.evaluate(() => window.addEventListener('click', (e) => { const a = e.target instanceof Element && e.target.closest('a[href^="mailto:"]'); if (a) { e.preventDefault(); window.__mailto = a.getAttribute('href'); } }));
    let d = await api(n, '/api/anuencias/painel');
    const hoje = d.hoje;
    c.igual(hoje, R.hojeBR(agora()), 'o servidor usa o relógio do roteiro (ANUENCIAS_RELOGIO)');
    c.igual(d.ate, R.somaUteis(hoje, 2), `"Hoje" vai até o segundo dia útil seguinte (${hoje} → ${d.ate})`);

    // ----- cabeçalho e indicadores -----
    c.igual(await texto(n, 'main#tela h1'), 'Anuências, documentos e cobranças', 'título da tela');
    c.igual(await texto(n, '.dx-cab-sobre'), 'Coordenação administrativa · financeiro somente leitura', 'linha de cima do cabeçalho (página 15)');
    const kpis = await p.locator('.dx-kpi').allInnerTexts();
    const rotulos = ['Indicações sem anuência', 'Contratos sem assinatura', 'Pastas trabalhistas incompletas', 'Parcelas de acordo atrasadas', 'Parceiras em débito'];
    const valores = ['semAnuencia', 'contratosSemAssinatura', 'pastasIncompletas', 'parcelasAtrasadas', 'parceirasEmDebito'].map((k) => String(d.indicadores[k]));
    c.igual(kpis.map((k) => k.replace(/\s+/g, ' ').trim()).join(' | '), rotulos.map((r, i) => `${r} ${valores[i]}`).join(' | '), 'os cinco indicadores, com os números do painel');
    c.ok(Object.values(d.indicadores).every((v) => v > 0), 'no exemplo todos os indicadores têm número');
    c.ok(await p.locator('.dx-kpi').nth(0).evaluate((e) => e.classList.contains('t-laranja') && !e.classList.contains('realce')), 'indicações sem anuência em laranja, sem moldura (página 15)');
    c.ok(await p.locator('.dx-kpi').nth(3).evaluate((e) => e.classList.contains('t-vermelho') && e.classList.contains('realce')), 'parcelas atrasadas em vermelho, com moldura');
    c.ok(await p.locator('.dx-kpi').nth(4).evaluate((e) => e.classList.contains('t-vermelho') && e.classList.contains('realce')), 'parceiras em débito em vermelho, com moldura');

    // ----- agenda -----
    const k = d.agenda.contagem;
    c.igual(await texto(n, '#anuencias-agenda h2'), 'Agenda diária de providências', 'título da agenda');
    c.igual(await texto(n, '#anuencias-agenda .dx-sub'), 'Ordenada pelo vencimento. Marcar como feito registra no histórico do cliente.', 'subtítulo da agenda (página 15)');
    c.igual((await p.locator('#anuencias-agenda .anuencias-chips .dx-chip').allInnerTexts()).join(' | '), `${k.hoje} hoje | ${k.amanha} amanhã | ${k.depois} depois`, 'chips de hoje, amanhã e depois');
    c.igual((await p.locator('#anuencias-agenda thead th').allInnerTexts()).map((t) => t.trim()).join(' | '), 'Feita | Quando | Providência | Origem | Ação', 'colunas da agenda');
    c.igual(await quantos(n, AGENDA), d.agenda.itens.length, `a agenda tem as ${d.agenda.itens.length} providências do painel`);
    c.igual(await quantos(n, `${AGENDA} input.anuencias-caixa:checked`), k.feitas, 'a providência já feita (extensão do exemplo) vem marcada');
    c.ok((await texto(n, `${AGENDA}:has(input:checked)`)).includes('Feita por Patrícia Rocha'), 'a feita diz quem marcou');
    const ordem = d.agenda.itens.map((i) => i.vence);
    c.ok(ordem.every((v, i) => !i || ordem[i - 1] <= v), 'a agenda vem ordenada pelo vencimento');
    const joao = exige(d.anuencias.find((a) => a.cliente === 'João P. Lima'), 'a anuência de João P. Lima');
    const itemJoao = d.agenda.itens.find((i) => i.tipo === 'anuencia' && i.acao.id === joao.id);
    c.ok(!!itemJoao, 'a indicação de João P. Lima (72h sem anuência) está na agenda');
    c.ok((await linha(n, 'Indicação sem anuência').innerText()).includes(`Indicação sem anuência há ${joao.horas}h · João P. Lima`), 'linha da anuência como na página 15');
    c.ok((await linha(n, 'Indicação sem anuência').innerText()).includes(rotuloQuando(itemJoao.vence, hoje)), `a anuência de João: "${rotuloQuando(itemJoao.vence, hoje)}"`);
    c.ok((await p.locator(AGENDA).first().innerText()).includes(rotuloQuando(d.agenda.itens[0].vence, hoje)), 'o que vence primeiro vem no topo, com o chip do vencimento');
    c.ok(await semTransbordo(n), 'nada transborda a 1500 px');
    await imagem(n, 'anuencias-903-1500.png');

    // ----- pílulas Hoje / Mês -----
    await p.click('[data-a="anuencias.periodo"][data-id="mes"]');
    await n.pronto();
    const mes = await api(n, '/api/anuencias/painel?periodo=mes');
    c.ok((await p.evaluate(() => location.hash)).includes('periodo=mes'), '"Mês" fica no endereço');
    c.igual(await p.locator('[data-a="anuencias.periodo"][data-id="mes"]').getAttribute('aria-pressed'), 'true', 'a pílula "Mês" fica marcada');
    c.ok(await comTexto(n, '#anuencias-agenda .dx-sub', 'Próximos 30 dias'), 'no mês, o subtítulo diz o período');
    c.igual(await quantos(n, AGENDA), mes.agenda.itens.length, 'no mês, a agenda tem as providências dos próximos 30 dias');
    c.ok(mes.agenda.itens.length >= d.agenda.itens.length, 'o mês tem pelo menos as providências de hoje');
    await p.click('[data-a="anuencias.periodo"][data-id="hoje"]');
    await n.pronto();
    c.ok(!(await p.evaluate(() => location.hash)).includes('periodo'), '"Hoje" limpa o endereço');
    c.igual(await quantos(n, AGENDA), d.agenda.itens.length, '"Hoje" volta à agenda do dia');

    // ----- marcar e desmarcar uma providência -----
    const caixaJoao = `${AGENDA} input[data-chave="${itemJoao.chave}"]`;
    await clicar(n, caixaJoao);
    c.ok(await avisou(n, 'Providência marcada como feita.'), 'marcar avisa');
    await n.pronto();
    const marca = m.db.get('SELECT * FROM providencias WHERE chave = ?', itemJoao.chave);
    c.ok(!!marca && marca.feito_por_nome === 'Patrícia Rocha', 'a marca fica no banco com quem marcou');
    c.ok(eventos(m, joao.id, `Providência feita: ${itemJoao.titulo}`).length === 1, 'marcar registra no histórico do cliente');
    c.ok(await p.locator(caixaJoao).isChecked(), 'a caixa fica marcada depois de recarregar');
    c.ok((await linha(n, 'Indicação sem anuência').innerText()).includes('Feita por Patrícia Rocha'), 'a linha diz quem fez');
    await p.click(caixaJoao);
    c.ok(await comModal(n, 'Confirmar'), 'desmarcar pede confirmação');
    await cancelarModal(n);
    await semModal(n);
    c.ok(await p.locator(caixaJoao).isChecked() && !!m.db.get('SELECT 1 AS ok FROM providencias WHERE chave = ?', itemJoao.chave), 'cancelar mantém a providência feita');
    await p.click(caixaJoao);
    await confirmar(n);
    c.ok(await avisou(n, 'Providência reaberta.'), 'reabrir avisa');
    await n.pronto();
    c.ok(!m.db.get('SELECT 1 AS ok FROM providencias WHERE chave = ?', itemJoao.chave) && !(await p.locator(caixaJoao).isChecked()), 'reabrir apaga a marca');
    c.ok(eventos(m, joao.id, `Providência reaberta: ${itemJoao.titulo}`).length === 1, 'reabrir também fica no histórico');

    // ----- "Avisar parceira" (anuência) -----
    await linha(n, 'Indicação sem anuência').locator('[data-a="anuencias.agir"]').click();
    c.ok(await comModal(n, 'Avisar parceira'), '"Avisar parceira" abre a mensagem');
    c.ok((await p.locator(`${MODAL} textarea`).inputValue()).includes('João P. Lima'), 'a mensagem já vem com o nome do cliente');
    const avisoAoPortal = () => comentarios(m, joao.id).filter((x) => x.startsWith(B.MARCA_DEXSATA) && x.includes('João P. Lima')).length;
    const noPortalAntes = avisoAoPortal();
    await limparAvisos(n);
    await p.dblclick(`${MODAL} button[type=submit]`);
    c.ok(await avisou(n, 'Mensagem enviada à parceira pelo Portal.'), 'aviso à parceira enviado');
    await n.pronto();
    c.igual(avisoAoPortal(), noPortalAntes + 1, 'clique duplo em "Enviar à parceira": o aviso chega uma vez só à conversa do pedido no Portal (comentário com a marca)');
    c.igual(eventos(m, joao.id, TITULO_AVISO).length, 1, 'o aviso fica no histórico com o título que #ia também lê');

    // ----- "Cobrar parceira" (documentos e diligência) -----
    d = await api(n, '/api/anuencias/painel');
    const docCaso = exige(d.agenda.itens.find((i) => i.tipo === 'documentos'), 'documentos com a parceira na agenda de hoje');
    const docDil = exige(d.agenda.itens.find((i) => i.tipo === 'diligencia'), 'diligência na agenda de hoje (vence no 1º ou 2º dia útil)');
    await p.click(`${AGENDA} [data-a="anuencias.agir"][data-chave="${docCaso.chave}"]`);
    c.ok(await comModal(n, 'Cobrar documentos da parceira'), '"Cobrar parceira" abre a mensagem');
    await p.fill(`${MODAL} textarea`, 'curto');
    await enviarModal(n);
    c.ok(await comTexto(n, MODAL, 'pelo menos 10'), 'mensagem curta é recusada na tela');
    await p.fill(`${MODAL} textarea`, 'Olá! Ainda faltam os documentos deste pedido. Por favor, enviem pelo Portal do Parceiro.');
    await enviarModal(n);
    c.ok(await avisou(n, 'Mensagem enviada à parceira pelo Portal.'), 'cobrança de documentos enviada');
    await n.pronto();
    c.igual(eventos(m, docCaso.acao.id, TITULO_DOCS).length, 1, 'a cobrança de documentos fica no histórico do pedido');
    c.ok(comentarios(m, docCaso.acao.id).some((x) => x.includes('Ainda faltam os documentos')), 'a cobrança chega ao Portal');
    await p.click(`${AGENDA} [data-a="anuencias.agir"][data-chave="${docDil.chave}"]`);
    c.ok(await comModal(n, 'Cobrar documentos da parceira'), 'a diligência também se cobra da parceira');
    c.ok((await p.locator(`${MODAL} textarea`).inputValue()).includes('diligência'), 'a mensagem fala da diligência');
    await enviarModal(n);
    c.ok(await avisou(n, 'Mensagem enviada à parceira pelo Portal.'), 'cobrança da diligência enviada');
    await n.pronto();
    c.ok(eventos(m, docDil.acao.id, TITULO_DOCS).length >= 1, 'a cobrança da diligência fica no histórico do caso dela');

    // ----- "Avisar advogada" (parcela) e "Cobrar comercial" (follow-up) -----
    const parcela = exige(d.agenda.itens.find((i) => i.tipo === 'parcela'), 'parcela de acordo na agenda'), daParcela = d.cobrancas.find((f) => f.id === parcela.acao.id);
    const avisosAntes = m.db.get('SELECT COUNT(*) AS n FROM avisos').n;
    await p.click(`${AGENDA} [data-a="anuencias.agir"][data-chave="${parcela.chave}"]`);
    c.ok(await comModal(n, `Avisar ${daParcela.advogado}`), `"${parcela.acao.rotulo}" abre o aviso para ${daParcela.advogado}`);
    c.igual(await p.locator(`${MODAL} textarea`).getAttribute('maxlength'), '350', 'a mensagem do aviso tem até 350 caracteres (com o começo, o aviso cabe nos 500)');
    c.ok((await p.locator(`${MODAL} textarea`).inputValue()).length <= 350, 'o texto sugerido cabe na mensagem');
    await enviarModal(n);
    c.ok(await avisou(n, `Aviso enviado a ${daParcela.advogado}.`), 'aviso à advogada enviado');
    await n.pronto();
    c.ok(!!m.db.get('SELECT 1 AS ok FROM avisos WHERE alvo = ? AND texto LIKE ?', String(daParcela.advogadoId), 'Parcela de acordo%'), 'o aviso fica para a advogada do caso');
    const fup = exige(d.agenda.itens.find((i) => i.tipo === 'followup'), 'follow-up atrasado na agenda');
    await p.click(`${AGENDA} [data-a="anuencias.agir"][data-chave="${fup.chave}"]`);
    c.ok(await comModal(n, 'Cobrar comercial'), '"Cobrar comercial" abre o aviso');
    c.igual(await p.locator(`${MODAL} textarea`).getAttribute('maxlength'), '350', 'a cobrança ao comercial também tem até 350 caracteres');
    c.ok((await p.locator(`${MODAL} textarea`).inputValue()).length <= 350, 'o texto sugerido da cobrança cabe na mensagem');
    await enviarModal(n);
    const doFup = d.followups.find((l) => l.id === fup.acao.id);
    c.ok(await avisou(n, `Aviso enviado a ${doFup.responsavel}.`), 'aviso ao comercial enviado');
    await n.pronto();
    c.ok(!!m.db.get("SELECT 1 AS ok FROM avisos WHERE alvo = ? AND texto LIKE 'Follow-up atrasado%'", String(doFup.responsavelId)), 'o aviso fica para o comercial responsável');
    c.igual(m.db.get('SELECT COUNT(*) AS n FROM avisos').n, avisosAntes + 2, 'um aviso por envio');

    // ----- "Conferir lista" (repasse) -----
    const repasse = exige(d.agenda.itens.find((i) => i.tipo === 'repasse'), 'repasse na agenda');
    c.igual(await linha(n, repasse.titulo).locator('a.dx-bt').getAttribute('href'), '#acordos', '"Conferir lista" leva a Acordos e repasses');
    await linha(n, repasse.titulo).locator('a.dx-bt').click();
    c.ok(await esperar(n, () => location.hash === '#acordos'), '"Conferir lista" abre #acordos');
    await n.ir('#anuencias');

    // ----- "Cobrar ou suspender" (fatura) -----
    const fat = exige(d.agenda.itens.find((i) => i.tipo === 'fatura'), 'fatura vencida na agenda');
    await p.click(`${AGENDA} [data-a="anuencias.agir"][data-chave="${fat.chave}"]`);
    c.ok(await comModal(n, 'Cobrar ou suspender'), '"Cobrar ou suspender" abre a cobrança');
    const corpoFat = await texto(n, MODAL);
    c.ok(corpoFat.includes('Asaas') && corpoFat.includes('não conectado'), 'a cobrança diz que o Asaas não está conectado');
    c.ok(corpoFat.includes('[MULTA]') && corpoFat.includes('[JUROS]'), 'sem multa e juros nos parâmetros, ficam os colchetes do layout');
    c.ok(await copiou(n, 'anuencias-cobranca-texto'), '"Copiar texto" põe a mensagem de cobrança na área de transferência');
    c.ok((await noWhatsApp(n, `${MODAL} [data-a="anuencias.whats"]`)).startsWith('https://wa.me/?text=Ol'), 'WhatsApp do financeiro abre com o texto (exemplo: sem destinatário)');
    await p.click(`${MODAL} [data-a="anuencias.email"]`);
    c.ok(String(await p.evaluate(() => window.__mailto)).startsWith('mailto:?subject=Fatura'), 'e-mail do financeiro monta assunto e texto (exemplo: sem destinatário)');
    c.igual(await p.locator(`${MODAL} .dx-nota a`).getAttribute('href'), '#faturas', 'suspender aponta para Faturas e cobrança');
    await clicar(n, `${MODAL} [data-a="anuencias.marcarNota"]`);
    c.ok(await avisou(n, 'Providência marcada como feita.'), '"Marquei como cobrada" marca a providência');
    await n.pronto();
    c.igual((m.db.get('SELECT nota FROM providencias WHERE chave = ?', fat.chave) || {}).nota, 'Cobrança enviada à parceira por fora do CRM.', 'a marca guarda que a cobrança foi por fora do CRM');

    // ----- "Pedir novo aceite" (termos) -----
    const termos = d.agenda.itens.filter((i) => i.tipo === 'termos'), aceitar = exige(termos.find((i) => !i.feito), 'termos a pedir na agenda'), feito = termos.find((i) => i.feito);
    await p.click(`${AGENDA} [data-a="anuencias.agir"][data-chave="${aceitar.chave}"]`);
    c.ok(await comModal(n, 'Pedir novo aceite'), '"Pedir novo aceite" abre o pedido');
    c.ok((await p.locator('#anuencias-termos-texto').inputValue()).includes(aceitar.empresa.nome), 'o texto do pedido traz a parceira');
    c.ok(await copiou(n, 'anuencias-termos-texto'), '"Copiar texto" do pedido de aceite');
    c.ok((await noWhatsApp(n, `${MODAL} [data-a="anuencias.whats"]`)).startsWith('https://wa.me/?text='), 'WhatsApp do pedido de aceite');
    await clicar(n, `${MODAL} [data-a="anuencias.marcarNota"]`);
    c.ok(await avisou(n, 'Providência marcada como feita.'), '"Marquei como pedido" marca a providência');
    await n.pronto();
    c.ok(!!m.db.get('SELECT 1 AS ok FROM providencias WHERE chave = ?', aceitar.chave), 'o pedido de aceite fica marcado');
    if (feito) {
      await p.click(`${AGENDA} [data-a="anuencias.agir"][data-chave="${feito.chave}"]`);
      c.ok(await comTexto(n, MODAL, 'já marcada como feita'), 'termos já pedidos: o modal diz quem marcou e não oferece marcar de novo');
      c.igual(await quantos(n, `${MODAL} [data-a="anuencias.marcarNota"]`), 0, 'sem botão de marcar na providência feita');
      await fecharModal(n);
    }

    // ----- "Responder" (chamado) e resolver -----
    const ch = exige(d.agenda.itens.find((i) => i.tipo === 'chamado'), 'chamado sem resposta na agenda');
    await p.click(`${AGENDA} [data-a="anuencias.agir"][data-chave="${ch.chave}"]`);
    c.ok(await comModal(n, 'Chamado CH-'), '"Responder" abre o chamado');
    c.ok(await quantos(n, `${MODAL} .dx-msg:not(.de-data)`) >= 1, 'o chamado mostra a conversa com a parceira');
    await enviarModal(n);
    c.ok(await comTexto(n, MODAL, 'Preencha este campo'), 'resposta vazia é recusada na tela');
    await p.fill(`${MODAL} textarea[name="texto"]`, 'Pode mandar uma indicação para cada contrato.');
    await enviarModal(n);
    c.ok(await avisou(n, 'Resposta enviada à parceira pelo Portal.'), 'resposta enviada');
    await n.pronto();
    c.ok(etapaNoBitrix(m, 'Chamados', ch.acao.id, 'Respondido'), 'o chamado fica "Respondido" no Bitrix24');
    c.ok(comentarios(m, ch.acao.id).some((x) => x.includes('uma indicação para cada contrato')), 'a resposta chega à parceira');
    d = await api(n, '/api/anuencias/painel');
    const outro = exige(d.chamados.find((h) => h.etapa === 'Aberto'), 'outro chamado aberto');
    await p.locator('#anuencias-chamados [data-a="anuencias.chamado"]', { hasText: outro.numero }).click();
    c.ok(await comModal(n, `Chamado ${outro.numero}`), 'o chamado também abre pela lista');
    await p.click(`${MODAL} [data-a="anuencias.resolver"]`);
    await confirmar(n);
    c.ok(await avisou(n, 'Chamado marcado como resolvido.'), '"Marcar como resolvido" avisa');
    await n.pronto();
    c.ok(etapaNoBitrix(m, 'Chamados', outro.id, 'Resolvido'), 'o chamado fica "Resolvido" no Bitrix24');

    // ----- Anuências pendentes: reenviar a mensagem 1, registrar resposta, NÃO -----
    const lembretes = Number(m.f.negocios.get(joao.id)['UF_CRM_DX_LEMBRETES']) || 0;
    await p.locator('#anuencias-anuencias [data-a="anuencias.anuencia"]', { hasText: 'João P. Lima' }).click();
    c.ok(await comModal(n, 'Anuência · João P. Lima'), 'o cliente da lista abre a anuência');
    c.ok((await texto(n, MODAL)).includes('Parceira avisada'), 'a anuência diz se a parceira foi avisada');
    await p.click(`${MODAL} [data-a="anuencias.mensagem"]`);
    c.ok(await comModal(n, 'Reenviar mensagem 1'), '"Reenviar mensagem" abre a mensagem 1');
    const msg = await p.locator('#anuencias-msg-texto').inputValue();
    c.ok(msg.startsWith('Olá, João! Tudo bem?') && msg.includes('Crédito Justo Assessoria'), 'a mensagem 1 vem com os nomes do cliente e da parceira (página 24)');
    c.ok((await texto(n, MODAL)).includes('não conectado'), 'a mensagem diz que o WhatsApp não está conectado');
    c.ok(await copiou(n, 'anuencias-msg-texto'), '"Copiar texto" da mensagem 1');
    c.ok((await noWhatsApp(n, `${MODAL} [data-a="anuencias.whats"]`)).startsWith('https://wa.me/?text=Ol%C3%A1%2C%20Jo%C3%A3o'), '"Abrir no WhatsApp" leva o texto (exemplo: sem destinatário)');
    await p.click(`${MODAL} [data-a="anuencias.enviada"]`);
    await confirmar(n);
    c.ok(await avisou(n, `Envio registrado como lembrete ${lembretes + 1}.`), '"Marquei como enviada" registra o lembrete');
    await n.pronto();
    c.igual(Number(m.f.negocios.get(joao.id)['UF_CRM_DX_LEMBRETES']), lembretes + 1, 'LEMBRETES soma 1 no Bitrix24');
    c.ok(eventos(m, joao.id, `Mensagem 1 reenviada ao cliente (lembrete ${lembretes + 1}, envio manual)`).length === 1, 'o histórico diz que foi envio manual');

    const bruno = exige(d.anuencias.find((a) => a.cliente === 'Bruno C. Viana'), 'a anuência de Bruno C. Viana');
    await p.locator('#anuencias-anuencias [data-a="anuencias.anuencia"]', { hasText: 'Bruno C. Viana' }).click();
    await p.click(`${MODAL} [data-a="anuencias.resposta"]`);
    c.ok(await comModal(n, 'Registrar resposta do cliente'), '"Registrar resposta" abre o formulário');
    c.igual(await quantos(n, `${MODAL} input[name="resposta"]`), 2, 'SIM e NÃO para quem ainda não respondeu');
    await p.check(`${MODAL} input[name="resposta"][value="sim"]`);
    await p.fill(`${MODAL} textarea[name="como"]`, 'curto');
    await enviarModal(n);
    c.ok(await comTexto(n, MODAL, 'pelo menos 10'), 'no SIM, "como respondeu" curto é recusado');
    await p.fill(`${MODAL} textarea[name="como"]`, 'Respondeu "1" no WhatsApp do escritório às 9h12.');
    await enviarModal(n);
    c.ok(await avisou(n, 'Anuência registrada'), 'SIM registrado');
    await n.pronto();
    c.ok(!etapaNoBitrix(m, 'Indicações', bruno.id, 'Aguardando anuência do cliente'), 'o pedido de Bruno sai de "Aguardando anuência"');
    c.ok(!(await texto(n, '#anuencias-anuencias')).includes('Bruno C. Viana'), 'Bruno sai das anuências pendentes');

    const lia = exige(d.anuencias.find((a) => a.cliente === 'Lia S. Prates'), 'a resposta NÃO de Lia S. Prates');
    await p.locator('#anuencias-anuencias [data-a="anuencias.anuencia"]', { hasText: 'Lia S. Prates' }).click();
    c.ok(await comModal(n, 'Anuência · Lia S. Prates'), 'a resposta NÃO também abre');
    c.igual(await quantos(n, `${MODAL} [data-a="anuencias.mensagem"]`), 0, 'quem respondeu NÃO não recebe a mensagem 1 de novo');
    await p.click(`${MODAL} [data-a="anuencias.avisar"]`);
    c.ok(await comModal(n, 'Avisar parceira'), 'o NÃO pode ser levado à parceira');
    c.ok((await p.locator(`${MODAL} textarea`).inputValue()).includes('respondeu NÃO'), 'a mensagem fala do NÃO');
    const antesLia = comentarios(m, lia.id).length;
    await cancelarModal(n);
    await semModal(n);
    c.igual(comentarios(m, lia.id).length, antesLia, 'cancelar não envia nada');
    await p.locator('#anuencias-anuencias [data-a="anuencias.anuencia"]', { hasText: 'Lia S. Prates' }).click();
    await p.click(`${MODAL} [data-a="anuencias.resposta"]`);
    c.igual(await quantos(n, `${MODAL} input[name="resposta"]`), 1, 'depois do NÃO, só o SIM pode ser registrado');
    await cancelarModal(n);
    await semModal(n);

    await p.locator('#anuencias-anuencias [data-a="anuencias.anuencia"]', { hasText: 'João P. Lima' }).click();
    await p.click(`${MODAL} [data-a="anuencias.resposta"]`);
    await p.check(`${MODAL} input[name="resposta"][value="nao"]`);
    await p.fill(`${MODAL} textarea[name="como"]`, 'Respondeu "2" no WhatsApp do escritório.');
    await enviarModal(n);
    c.ok(await avisou(n, 'Resposta NÃO registrada.'), 'NÃO registrado');
    await n.pronto();
    c.ok(etapaNoBitrix(m, 'Indicações', joao.id, 'Cliente respondeu NÃO'), 'o pedido de João vai para "Cliente respondeu NÃO"');
    c.ok((await p.locator('#anuencias-anuencias .dx-lista > div', { hasText: 'João P. Lima' }).innerText()).includes('respondeu NÃO'), 'na lista, João passa a "respondeu NÃO"');
    c.ok(!(await texto(n, '#anuencias-agenda')).includes('Indicação sem anuência'), 'quem respondeu NÃO sai de "Indicação sem anuência"');
    c.ok((await texto(n, '#anuencias-agenda')).includes('Cliente respondeu NÃO: esclarecer ou cancelar'), 'o NÃO entra na agenda para esclarecer ou cancelar');

    // ----- as outras listas -----
    await p.locator('#anuencias-followups [data-a="anuencias.followup"]').first().click();
    c.ok(await comModal(n, 'Cobrar comercial'), 'o follow-up da lista abre a cobrança');
    await cancelarModal(n);
    await semModal(n);
    const cobs = d.cobrancas, deParceira = exige(cobs.find((f) => !f.parcelaDeAcordo), 'fatura de parceira vencida'), deAcordo = exige(cobs.find((f) => f.parcelaDeAcordo), 'parcela de acordo vencida');
    await p.click(`#anuencias-cobrancas [data-a="anuencias.cobranca"][data-id="${deParceira.id}"]`);
    c.ok(await comModal(n, 'Cobrar ou suspender'), 'a fatura da parceira abre a cobrança');
    await fecharModal(n);
    await semModal(n);
    await p.click(`#anuencias-cobrancas [data-a="anuencias.cobranca"][data-id="${deAcordo.id}"]`);
    c.ok(await comModal(n, `Avisar ${deAcordo.advogado}`), 'a parcela de acordo abre o aviso ao advogado');
    await cancelarModal(n);
    await semModal(n);
    c.ok((await texto(n, '#anuencias-cobrancas')).includes('[MULTA]'), 'a lista de cobranças mostra o colchete da multa');
    c.ok(await p.locator('#anuencias-cobrancas').evaluate((e) => e.classList.contains('contorno') && e.classList.contains('t-vermelho')), 'com fatura vencida, o cartão de cobranças tem a borda vermelha (página 15)');
    c.igual(await p.locator('#anuencias-cobrancas .dx-cartao-acoes a').getAttribute('href'), '#faturas', 'atalho para Faturas e cobrança');
    await p.locator('#anuencias-cobrancas .dx-cartao-acoes a').click();
    c.ok(await esperar(n, () => location.hash === '#faturas'), 'o atalho abre #faturas');
    await n.ir('#anuencias');
    await p.locator('#anuencias-documentos [data-a="anuencias.documento"]').first().click();
    c.ok(await comModal(n, 'Cobrar documentos da parceira'), 'o documento da lista abre a cobrança à parceira');
    await cancelarModal(n);
    await semModal(n);
    const respondido = exige((await api(n, '/api/anuencias/painel')).chamados.find((h) => h.etapa === 'Respondido'), 'chamado respondido');
    await p.click(`#anuencias-chamados [data-a="anuencias.chamado"][data-id="${respondido.id}"]`);
    c.ok(await comModal(n, `Chamado ${respondido.numero}`), 'o chamado respondido abre com a conversa');
    await fecharModal(n);
    await semModal(n);

    // ----- larguras -----
    for (const px of [1070, 820]) {
      await n.largura(px);
      c.ok(await semTransbordo(n), `nada transborda a ${px} px`);
      await imagem(n, `anuencias-903-${px}.png`);
    }
    c.ok(await p.locator('#anuencias-agenda td small.anuencias-origem-curta').first().isVisible(), 'em tela estreita a origem vai para baixo da providência');
    await n.largura(1500);
    c.ok(!(await p.locator('#anuencias-agenda td small.anuencias-origem-curta').first().isVisible()), 'em tela larga a origem fica na coluna própria');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `903: sem erro de JavaScript nem violação de CSP ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

async function diretoria() {
  const n = await comExemplo({ persona: 901, rota: '#anuencias' });
  try {
    c.igual(await texto(n, 'main#tela h1'), 'Anuências, documentos e cobranças', 'diretoria: abre a tela');
    c.igual(await texto(n, '.dx-cab-sobre'), 'Diretoria', 'diretoria: sem "financeiro somente leitura"');
    c.ok(await quantos(n, AGENDA) > 0, 'diretoria: vê a agenda');
    // cancelar o pedido de quem respondeu NÃO, direto da agenda
    const p = n.pagina, m = n.exemplo;
    await p.locator('#anuencias-agenda [data-a="anuencias.agir"]', { hasText: 'Esclarecer ou cancelar' }).first().click();
    c.ok(await comModal(n, 'Anuência · '), 'diretoria: a providência do NÃO abre a anuência');
    const id = Number(await p.locator(`${MODAL} [data-a="anuencias.cancelar"]`).getAttribute('data-id'));
    await p.click(`${MODAL} [data-a="anuencias.cancelar"]`);
    c.ok(await comModal(n, 'Cancelar pedido'), 'diretoria: "Cancelar pedido" pede o motivo');
    await p.fill(`${MODAL} textarea[name="motivo"]`, 'O cliente não quer entrar com a ação.');
    await enviarModal(n);
    c.ok(await avisou(n, 'Pedido cancelado.'), 'diretoria: pedido cancelado');
    await n.pronto();
    c.ok(etapaNoBitrix(m, 'Indicações', id, 'Cancelada'), 'diretoria: o pedido vai para "Cancelada"');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `901: sem erro de JavaScript nem violação de CSP ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

async function vazio() {
  const n = await abrir({ ...COM_RELOGIO, real: true, usuario: 903, rota: '#anuencias', modulos: MODULOS });
  try {
    const p = n.pagina;
    c.igual(await texto(n, 'main#tela h1'), 'Anuências, documentos e cobranças', 'sem dados: a tela abre');
    c.igual((await p.locator('.dx-kpi .dx-kpi-v').allInnerTexts()).join(' '), '0 0 0 0 0', 'sem dados: indicadores zerados');
    c.ok(await comTexto(n, '#anuencias-agenda', 'Nenhuma providência para hoje e os próximos dois dias úteis.'), 'sem dados: a agenda diz que não há providência no horizonte de hoje');
    c.ok(await comTexto(n, '#anuencias-agenda', 'Entram aqui, pelo vencimento: a indicação sem a mensagem 1, a que está sem resposta do cliente'), 'sem dados: a agenda explica o que faz um item aparecer');
    for (const [id, t, porque] of [['anuencias', 'Nenhuma indicação aguardando', 'Aguardando anuência do cliente'], ['followups', 'Nenhum follow-up atrasado', 'agenda do comercial'],
      ['cobrancas', 'Nenhuma fatura vencida', 'passam do vencimento'], ['documentos', 'Nenhum documento parado', 'diligência aberta'], ['chamados', 'Nenhum chamado em aberto', 'Portal do Parceiro']]) {
      c.ok(await comTexto(n, `#anuencias-${id}`, t), `sem dados: "${t}"`);
      c.ok(await comTexto(n, `#anuencias-${id}`, porque), `sem dados: "${t}" explica o que aparece ali ("${porque}")`);
    }
    c.ok(await p.locator('#anuencias-cobrancas').evaluate((e) => !e.classList.contains('t-vermelho')), 'sem dados: sem fatura vencida, o cartão de cobranças não fica vermelho');
    await p.click('[data-a="anuencias.periodo"][data-id="mes"]');
    await n.pronto();
    c.ok(await comTexto(n, '#anuencias-agenda', 'Nenhuma providência nos próximos 30 dias'), 'sem dados: o mês também explica');
    c.ok(await semTransbordo(n), 'sem dados: nada transborda');
    await imagem(n, 'anuencias-real-1500.png');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `real: sem erro de JavaScript nem violação de CSP ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

// Fora do exemplo os telefones e e-mails são os do cadastro: os links do WhatsApp e do e-mail levam o destinatário.
async function realComDados() {
  const ids = {};
  const n = await abrir({
    ...COM_RELOGIO, real: true, usuario: 903, rota: '#anuencias', modulos: MODULOS,
    antes: async (pagina, t) => {
      const ha = (horas) => new Date(agora().getTime() - horas * 36e5).toISOString();
      ids.caio = t.f.novo('Indicações', 'Aguardando anuência do cliente', {
        TITLE: 'Caio S. Nunes — Revisão de veículos', CONTACT_ID: t.f.contato({ nome: 'Caio S. Nunes', telefone: '(51) 99876-5432' }),
        DATE_CREATE: ha(81), ENVEM: ha(81), NUMERO: 'SOL-2026-0991', TESE: 'Revisão de veículos', ANURESP: 'Sem resposta',
      });
      ids.zeta = t.f.empresa({ nome: 'Zeta Revisional', FINWHATS: '(11) 98888-7777', FINEMAIL: 'financeiro@zeta.exemplo' });
      ids.fatura = t.f.novo('Faturas', 'Vencida', {
        TITLE: 'Pacote mensal · novembro', COMPANY_ID: ids.zeta, OPPORTUNITY: 900, CURRENCY_ID: 'BRL', FATTIPO: 'Pacote mensal', VENCE: ha(6 * 24).slice(0, 10),
      });
      await pagina.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await pagina.context().route(/^https:\/\/wa\.me\//, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<title>WhatsApp</title>' }));
    },
  });
  try {
    const p = n.pagina;
    await p.evaluate(() => window.addEventListener('click', (e) => { const a = e.target instanceof Element && e.target.closest('a[href^="mailto:"]'); if (a) { e.preventDefault(); window.__mailto = a.getAttribute('href'); } }));
    c.ok((await texto(n, '#anuencias-agenda')).includes('Enviar mensagem 1 · Caio S. Nunes'), 'real: o pedido sem a mensagem 1 está na agenda para enviar');
    const enviar = linha(n, 'Caio S. Nunes').locator('[data-a="anuencias.agir"]');
    c.igual((await enviar.innerText()).trim(), 'Enviar mensagem', 'real: sem parceira para avisar, a ação é enviar a mensagem 1');
    await enviar.click();
    c.ok(await comModal(n, 'Enviar mensagem 1'), 'real: "Enviar mensagem" abre a mensagem 1');
    c.igual(await p.locator(`${MODAL} [data-a="anuencias.whats"]`).getAttribute('data-fone'), '5551998765432', 'real: o telefone do cliente vai para o link, com o 55');
    const zap = new URL(await noWhatsApp(n, `${MODAL} [data-a="anuencias.whats"]`));
    c.ok(zap.pathname === '/5551998765432' && (zap.searchParams.get('text') || '').startsWith('Olá, Caio! Tudo bem?'), `real: "Abrir no WhatsApp" leva o número e o texto (veio ${zap.origin}${zap.pathname})`);
    c.ok((await p.locator('#anuencias-msg-texto').inputValue()).includes('O seu caso chegou ao nosso escritório'), 'real: sem parceira, o texto da mensagem 1 se adapta');
    await p.click(`${MODAL} [data-a="anuencias.enviada"]`);
    await confirmar(n);
    c.ok(await avisou(n, 'Mensagem 1 registrada como enviada.'), 'real: o primeiro envio é registrado');
    await n.pronto();
    const bruto = n.f.negocios.get(ids.caio);
    c.ok(Math.abs(Date.parse(bruto.UF_CRM_DX_MSG1EM) - agora().getTime()) < 120000 && !Number(bruto.UF_CRM_DX_LEMBRETES), 'real: o primeiro envio grava a hora da mensagem 1 no Bitrix24 e não conta lembrete');
    c.ok(!!n.db.get("SELECT 1 AS ok FROM eventos WHERE caso_id = ? AND titulo = 'Mensagem 1 enviada ao cliente (envio manual)'", ids.caio), 'real: o histórico diz que o envio foi manual');
    c.ok(!(await texto(n, '#anuencias-agenda')).includes('Caio S. Nunes') && (await texto(n, '#anuencias-anuencias')).includes('Caio S. Nunes'), 'real: com a mensagem enviada agora, o pedido sai da agenda e segue nas anuências pendentes');

    c.igual((await p.locator('.dx-kpi .dx-kpi-v').allInnerTexts())[4], '1', 'real: a parceira com fatura vencida conta em débito');
    await linha(n, 'Zeta Revisional').locator('[data-a="anuencias.agir"]').click();
    c.ok(await comModal(n, 'Cobrar ou suspender'), 'real: "Cobrar ou suspender" abre a cobrança');
    c.ok(new URL(await noWhatsApp(n, `${MODAL} [data-a="anuencias.whats"]`)).pathname === '/5511988887777', 'real: o WhatsApp do financeiro da parceira vai no link');
    await p.click(`${MODAL} [data-a="anuencias.email"]`);
    c.ok(String(await p.evaluate(() => window.__mailto)).startsWith('mailto:financeiro@zeta.exemplo?subject=Fatura%20em%20aberto'), 'real: o e-mail do financeiro da parceira vai no link');
    await clicar(n, `${MODAL} [data-a="anuencias.marcarNota"]`);
    c.ok(await avisou(n, 'Providência marcada como feita.'), 'real: "Marquei como cobrada"');
    await n.pronto();
    c.ok((await linha(n, 'Zeta Revisional').innerText()).includes('Feita por Patrícia Rocha'), 'real: a cobrança fica marcada como feita');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `real com dados: sem erro de JavaScript nem violação de CSP ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

// O e-mail do financeiro vai para um link mailto:. O que não é endereço comum ("?bcc=" escondido no cadastro do Bitrix24) não chega
// à tela, e o endereço que chega entra codificado (o "+" não vira espaço nem separa nada).
async function emailsDoCadastro() {
  const ids = {};
  const hoje = R.hojeBR(agora());
  const n = await abrir({
    ...COM_RELOGIO, real: true, usuario: 903, rota: '#anuencias', modulos: MODULOS,
    antes: async (pagina, t) => {
      ids.oculta = t.f.empresa({ nome: 'Parceira Oculta Ltda.', termosVenc: hoje, FINEMAIL: 'financeiro@oculta.example?bcc=espiao%40fora.example&x=' });
      ids.mais = t.f.empresa({ nome: 'Parceira Mais Ltda.', termosVenc: R.somaDias(hoje, 1), FINEMAIL: 'Fin.Mais+cobranca@mais.example' });
    },
  });
  try {
    const p = n.pagina;
    await p.evaluate(() => window.addEventListener('click', (e) => { const a = e.target instanceof Element && e.target.closest('a[href^="mailto:"]'); if (a) { e.preventDefault(); window.__mailto = a.getAttribute('href'); } }));
    await p.click(`${AGENDA} [data-a="anuencias.agir"][data-chave^="termos:${ids.oculta}:"]`);
    c.ok(await comModal(n, 'Pedir novo aceite'), 'e-mail do cadastro: o pedido de aceite da parceira abre');
    c.igual(await quantos(n, `${MODAL} a[href^="mailto:"]`), 0, 'e-mail com "?bcc=" escondido no cadastro: a tela não oferece o link do e-mail');
    await fecharModal(n);
    await semModal(n);
    await p.click(`${AGENDA} [data-a="anuencias.agir"][data-chave^="termos:${ids.mais}:"]`);
    c.ok(await comModal(n, 'Pedir novo aceite'), 'e-mail do cadastro: o pedido de aceite da outra parceira abre');
    c.igual(await p.locator(`${MODAL} [data-a="anuencias.email"]`).getAttribute('href'), 'mailto:Fin.Mais%2Bcobranca@mais.example', 'e-mail com "+": o link já nasce com o endereço codificado');
    await p.click(`${MODAL} [data-a="anuencias.email"]`);
    const u = new URL(String(await p.evaluate(() => window.__mailto)));
    c.ok(u.pathname === 'Fin.Mais%2Bcobranca@mais.example' && [...u.searchParams.keys()].join(',') === 'subject,body', `e-mail com "+": no clique, só o endereço, o assunto e o texto (veio ${u.pathname}?${[...u.searchParams.keys()].join('&')})`);
    const problemas = await n.problemas();
    c.ok(!problemas.length, `e-mail do cadastro: sem erro de JavaScript nem violação de CSP ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

// Injeção de HTML pelos dados do Bitrix24 e do banco: nome do cliente e da parceira, título de negócio (pedido, diligência,
// chamado, fatura), texto de comentário da parceira e follow-up com marcação. Tudo tem de aparecer como texto, sem elemento
// novo na página e sem diálogo (um alert entraria em n.problemas() como "diálogo nativo"). O telefone com sujeira vira só dígitos no wa.me.
async function injecao() {
  const X1 = '<img src=x onerror=alert(1)>', X2 = '"><script>alert(1)</script>';
  const ids = {};
  const n = await abrir({
    ...COM_RELOGIO, real: true, usuario: 903, rota: '#anuencias', modulos: MODULOS,
    antes: async (pagina, t) => {
      const ms = agora().getTime(), ha = (h) => new Date(ms - h * 36e5).toISOString(), hoje = R.hojeBR(agora());
      ids.parceira = t.f.empresa({ nome: `Parceira ${X2}`, termosVenc: hoje, finEmail: 'financeiro@parceira.example', finWhats: '(11) 98888-7777' });
      ids.caso = t.f.novo('Indicações', 'Aguardando anuência do cliente', {
        TITLE: `Pedido ${X2}`, COMPANY_ID: ids.parceira, CONTACT_ID: t.f.contato({ nome: `Ana ${X1} Souza`, PHONE: [{ VALUE: '+55 (51) 99876-5432 <b>ramal</b>', VALUE_TYPE: 'MOBILE' }] }),
        DATE_CREATE: ha(90), ENVEM: ha(90), MSG1EM: ha(80), NUMERO: 'SOL-2026-0901', TESE: 'Revisão de veículos', ANURESP: 'Sem resposta',
      });
      ids.outro = t.f.novo('Indicações', 'Aguardando distribuição', {
        TITLE: `Outro ${X1}`, COMPANY_ID: ids.parceira, CONTACT_ID: t.f.contato({ nome: `Bia ${X2} Lima` }), DATE_CREATE: ha(200), NUMERO: 'SOL-2026-0902', TESE: 'Revisão de veículos',
      });
      ids.dilig = t.f.novo('Diligências da parceira', 'Em andamento', { TITLE: `Extratos ${X1}`, COMPANY_ID: ids.parceira, DATE_CREATE: ha(30), CASO: ids.outro, PEDIDO: X2, ITENS: [X1], VENCE: R.somaUteis(hoje, 1) });
      ids.chamado = t.f.novo('Chamados', 'Aberto', { TITLE: `Boleto ${X1}`, COMPANY_ID: ids.parceira, DATE_CREATE: ha(3), NUMERO: 'CH-0900', DESTINO: 'Financeiro' });
      t.f.comentario(ids.chamado, `${B.MARCA_PARCEIRA} ${X2}\nO boleto ${X1} veio errado.`, { quando: ha(3) });
      ids.fatura = t.f.novo('Faturas', 'Vencida', { TITLE: `Orçamento ${X1}`, COMPANY_ID: ids.parceira, OPPORTUNITY: 900, CURRENCY_ID: 'BRL', FATTIPO: 'Orçamento', VENCE: R.somaDias(hoje, -6) });
      ids.followup = t.db.ins('followups', { caso_id: null, cliente: `Cliente ${X2}`, quando: `${R.somaDias(hoje, -3)}T12:00:00.000Z`, oque: `Ligar ${X1}`, responsavel_id: '906', responsavel_nome: 'Lúcia Andrade', canal: 'WhatsApp', status: 'aberto', criado_em: ha(300) });
      await pagina.context().route(/^https:\/\/wa\.me\//, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<title>WhatsApp</title>' }));
    },
  });
  try {
    const p = n.pagina;
    const injetado = () => p.evaluate(() => document.querySelectorAll('img[src="x"], main#tela script, .dx-modal script, [onerror]').length);
    const abrirPelaAgenda = async (prefixo, titulo) => { await p.click(`${AGENDA} [data-a="anuencias.agir"][data-chave^="${prefixo}"]`); return comModal(n, titulo); };
    const fechar = async () => { await fecharModal(n); await semModal(n); };
    c.igual(await injetado(), 0, 'injeção: nenhum elemento vindo dos dados na tela');
    const tela = await texto(n, 'main#tela');
    c.ok(tela.includes(`Ana ${X1} Souza`) && tela.includes(`Parceira ${X2}`), 'injeção: o nome do cliente e o da parceira aparecem como texto');
    c.ok(tela.includes(`Ligar ${X1}`) && tela.includes(`Cliente ${X2}`), 'injeção: o follow-up aparece como texto');
    c.ok(tela.includes(`Boleto ${X1}`) && tela.includes(`Extratos ${X1}`), 'injeção: o assunto do chamado e o título da diligência aparecem como texto');
    await p.locator('#anuencias-anuencias [data-a="anuencias.anuencia"]').first().click();
    c.ok(await comModal(n, `Anuência · Ana ${X1} Souza`), 'injeção: o título do modal da anuência leva o nome como texto');
    await p.click(`${MODAL} [data-a="anuencias.mensagem"]`);
    c.ok(await comModal(n, 'Reenviar mensagem 1'), 'injeção: a mensagem 1 abre');
    c.ok((await p.locator('#anuencias-msg-texto').inputValue()).startsWith('Olá, Ana! Tudo bem?'), 'injeção: a mensagem 1 usa só o primeiro nome');
    c.igual(await p.locator(`${MODAL} [data-a="anuencias.whats"]`).getAttribute('data-fone'), '5551998765432', 'injeção: o telefone com sujeira vira só dígitos');
    const zap = new URL(await noWhatsApp(n, `${MODAL} [data-a="anuencias.whats"]`));
    c.ok(zap.origin === 'https://wa.me' && zap.pathname === '/5551998765432', `injeção: o wa.me leva só os dígitos (veio ${zap.origin}${zap.pathname})`);
    await fechar();
    c.ok(await abrirPelaAgenda(`anuencia:${ids.caso}:`, 'Avisar parceira'), 'injeção: "Avisar parceira" abre');
    c.ok((await p.locator(`${MODAL} textarea`).inputValue()).includes(`Ana ${X1} Souza`), 'injeção: a mensagem à parceira traz o nome como texto');
    c.ok((await texto(n, MODAL)).includes(`Mensagem para Parceira ${X2}`), 'injeção: o rótulo do campo traz a parceira como texto');
    await fechar();
    c.ok(await abrirPelaAgenda(`chamado:${ids.chamado}:`, 'Chamado CH-0900'), 'injeção: o chamado abre');
    c.ok((await texto(n, MODAL)).includes(`O boleto ${X1} veio errado.`), 'injeção: a mensagem da parceira na conversa aparece como texto');
    c.igual(await injetado(), 0, 'injeção: nada de elemento novo com a conversa aberta');
    await fechar();
    c.ok(await abrirPelaAgenda(`fatura:${ids.fatura}:`, 'Cobrar ou suspender'), 'injeção: a cobrança abre');
    c.ok((await texto(n, MODAL)).includes(`Orçamento ${X1}`) && (await p.locator('#anuencias-cobranca-texto').inputValue()).includes(`"Orçamento ${X1}"`), 'injeção: o título da fatura aparece como texto, no quadro e na mensagem');
    await fechar();
    c.ok(await abrirPelaAgenda(`termos:${ids.parceira}:`, 'Pedir novo aceite'), 'injeção: o pedido de aceite abre');
    c.ok((await p.locator('#anuencias-termos-texto').inputValue()).includes(`Parceira ${X2}`), 'injeção: o nome da parceira entra como texto na mensagem');
    await fechar();
    c.ok(await abrirPelaAgenda(`followup:${ids.followup}:`, 'Cobrar comercial'), 'injeção: a cobrança ao comercial abre');
    c.ok((await p.locator(`${MODAL} textarea`).inputValue()).includes(`Ligar ${X1}`), 'injeção: o follow-up entra como texto na cobrança');
    await fechar();
    c.ok(await abrirPelaAgenda(`diligencia:${ids.dilig}:`, 'Cobrar documentos da parceira'), 'injeção: a cobrança da diligência abre');
    await fechar();
    c.igual(await injetado(), 0, 'injeção: depois de abrir cada modal, nenhum elemento vindo dos dados');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `injeção: nenhum diálogo, erro de JavaScript ou violação de CSP ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

async function semAcesso() {
  const n = await abrir({ ...COM_RELOGIO, real: true, usuario: 904, rota: '#anuencias', modulos: MODULOS });
  try {
    c.ok(await comTexto(n, 'main#tela', 'não está disponível'), 'financeiro: #anuencias não abre');
    c.igual(await quantos(n, '#menu a[href="#anuencias"]'), 0, 'financeiro: o item não aparece no menu');
    c.igual(await quantos(n, '#anuencias-agenda'), 0, 'financeiro: nenhum dado da tela');
  } finally {
    await n.fechar();
  }
}

(async () => {
  for (const etapa of [coordenacao, diretoria, vazio, realComDados, emailsDoCadastro, injecao, semAcesso]) {
    try { await etapa(); } catch (e) { c.ok(false, `${etapa.name}: ${(e && e.stack) || e}`); }
  }
  // Auditoria do front: no celular (390 × 844) a tela não pode rolar de lado (etiqueta, botão ou grade que passava da borda).
  try {
    const cel = await abrir({ persona: 903, rota: '#anuencias', modulos: MODULOS, largura: 390, altura: 844 });
    try {
      c.igual(await cel.rolagemDeLado(['#anuencias']), [], 'celular 390 × 844: nenhuma rota da tela rola de lado');
      c.ok(cel.semErros(), 'celular 390 × 844: sem erro de JavaScript: ' + cel.erros.join(' | '));
    } finally { await cel.fechar(); }
  } catch (e) { c.ok(false, `celular: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  c.fim();
})();
