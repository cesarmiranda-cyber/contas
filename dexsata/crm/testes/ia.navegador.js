'use strict';
// Roteiro de navegador do módulo "ia": #ia (IA Caroline · WhatsApp) e #simulacao (Simulação de conversa).
// Modo de exemplo como coordenação administrativa (903), diretoria (901), advogada (905) e comercial (906), e o CRM
// sem dados de exemplo (Bitrix24 de mentira). Cada botão, filtro, formulário e link é exercitado; o que a tela grava é
// conferido no Bitrix24 de mentira e no banco.
//   node crm/testes/ia.navegador.js            IA_IMAGENS=/pasta guarda imagens das telas pelo caminho
const path = require('node:path');
const { abrir, conferidor } = require('./navegador');
const Demo = require('../demo');

const MODULOS = ['ia'];
const IMAGENS = process.env.IA_IMAGENS || '';
const c = conferidor();
const HORA = 3600000;

const esperar = (n, fn, arg) => n.pagina.waitForFunction(fn, arg, { timeout: 10000 }).then(() => true, () => false);
const avisou = (n, trecho) => esperar(n, (t) => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => a.textContent.includes(t)), trecho);
const comTexto = (n, seletor, trecho) => esperar(n, ([s, t]) => { const e = document.querySelector(s); return !!e && e.innerText.includes(t); }, [seletor, trecho]);
const comQuantos = (n, seletor, quantos) => esperar(n, ([s, q]) => document.querySelectorAll(s).length === q, [seletor, quantos]);
const semModal = (n) => esperar(n, () => !document.querySelector('.dx-modal'));
const texto = (n, seletor) => n.pagina.locator(seletor).first().innerText().catch(() => '');
const quantos = (n, seletor) => n.pagina.locator(seletor).count();
const desabilitado = (n, seletor) => n.pagina.locator(seletor).first().isDisabled();
const semTransbordo = (n) => n.pagina.evaluate(() => { const t = document.getElementById('tela'); return t.scrollWidth <= t.clientWidth + 1; });
const imagem = async (n, nome) => { if (IMAGENS) await n.imagem(path.join(IMAGENS, nome)); };
const BALOES = '.dx-msg:not(.de-data)';
const FILA = '.ia-fila .dx-ficha', PEDIDOS = '#ia-anuencias .ia-pedidos .dx-ficha';
// O pedido que respondeu NÃO fica no bloco até o cliente esclarecer (contrato, seção 4), com esta etiqueta.
const ESCLARECIMENTO = 'Cliente respondeu NÃO · aguardando esclarecimento';
const NAOS = `${PEDIDOS}:has-text("${ESCLARECIMENTO}")`;
const pedidoCom = (n, nome, trecho) => esperar(n, ([s, nm, t]) => Array.from(document.querySelectorAll(s)).some((f) => f.innerText.includes(nm) && f.innerText.includes(t)), [PEDIDOS, nome, trecho]);

// O exemplo é criado pelo servidor; guardar a instância deixa o roteiro conferir o que a tela gravou nela.
function comExemplo(opcoes) {
  const guardado = {};
  return abrir({ modulos: MODULOS, ...opcoes, montar: { demo: { criar: async (o) => Object.assign(guardado, await Demo.criar({ ...o, extensoes: MODULOS })) } } })
    .then((n) => Object.assign(n, { exemplo: guardado }));
}
const escritas = (f) => f.chamadas.filter((x) => /\.(add|update|delete|complete)$/.test(x.metodo)).length;
const retrato = (m) => JSON.stringify({ bitrix: escritas(m.f), eventos: m.db.get('SELECT COUNT(*) AS n FROM eventos').n, auditoria: m.db.get('SELECT COUNT(*) AS n FROM auditoria').n, mensagens: m.db.get('SELECT COUNT(*) AS n FROM ia_mensagens').n, conversas: m.db.all('SELECT id, estado, assumida_por_id FROM ia_conversas ORDER BY id') });
const clicarNaFila = (n, nome) => n.pagina.locator(FILA, { hasText: nome }).first().click();
const pedidoDe = (n, nome) => n.pagina.locator(PEDIDOS, { hasText: nome }).first();

async function coordenacao() {
  const n = await comExemplo({ persona: 903, rota: '#ia' });
  try {
    const p = n.pagina, m = n.exemplo, V = Demo.VITRINE;
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await p.context().route(/^https:\/\/wa\.me\//, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<title>WhatsApp</title>' }));
    const conversaDe = (casoId) => m.db.get('SELECT * FROM ia_conversas WHERE caso_id = ? ORDER BY id DESC', casoId);

    // ----- estado da conexão -----
    c.igual(await texto(n, 'main#tela h1'), 'IA Caroline · WhatsApp', '#ia: título da tela');
    const conexao = await texto(n, 'main#tela .dx-nc');
    c.ok(conexao.includes('não conectado'), '#ia: o estado da conexão diz "não conectado"');
    c.ok(['número de WhatsApp Business', 'provedor de API', 'ligação desse provedor com o CRM'].every((t) => conexao.includes(t)), '#ia: o aviso diz o que falta para conectar (número, provedor e ligação com o CRM)');
    c.ok(conexao.includes('O que já funciona à mão') && conexao.includes('Pedidos aguardando anuência'), '#ia: o aviso diz o que já funciona à mão');
    c.ok(conexao.includes('dados de exemplo'), '#ia: no modo de exemplo o aviso diz que as conversas são de exemplo');
    c.igual(await p.locator('main#tela .dx-nc a').first().getAttribute('href'), '#simulacao', '#ia: link "Ver a simulação de conversa"');

    // ----- fila -----
    c.igual(await quantos(n, FILA), 7, '#ia: a fila tem as 7 conversas do exemplo');
    const nomes = await p.locator(`${FILA} .dx-ficha-n`).allInnerTexts();
    // "Aguardando agora": logo depois da meia-noite o exemplo espreme o dia em poucos segundos e a espera tem menos de um minuto.
    const aguardando = (t) => /aguardando (há \d|agora)/i.test(t);
    c.ok(nomes[0].includes('Ana C. Prado') && aguardando(nomes[0]) && nomes[1].includes('Juliana A. Neves') && aguardando(nomes[1]), `#ia: quem aguarda uma pessoa vem primeiro (veio ${nomes.slice(0, 2).join(' | ')})`);
    c.ok(nomes[2].includes('Otávio B. Ramos') && nomes[2].includes('Com você'), '#ia: depois, a conversa que está com a coordenação ("Com você")');
    c.ok(nomes[6].includes('Encerrada'), '#ia: a conversa encerrada fica por último');
    const selo = (acao, id) => texto(n, `[data-a="${acao}"][data-id="${id}"] .dx-nselo`);
    c.igual([await selo('ia.filtro.ia', ''), await selo('ia.filtro.ia', 'caroline'), await selo('ia.filtro.ia', 'fernanda')].join(' '), '7 5 2', '#ia: contagem nos filtros por IA');
    c.igual([await selo('ia.filtro.estado', 'aguarda_humano'), await selo('ia.filtro.estado', 'humano'), await selo('ia.filtro.estado', 'ativa'), await selo('ia.filtro.estado', 'encerrada')].join(' '), '2 1 3 1', '#ia: contagem nos filtros por estado');

    // ----- conversa aberta (a primeira da fila) -----
    let aberta = await texto(n, '#ia-aberta');
    c.ok(aberta.includes('IA Caroline · conversa') && aberta.includes('Ana C. Prado'), '#ia: a conversa de quem espera há mais tempo abre sozinha');
    c.ok(aberta.includes('Cliente pediu atendimento') && aguardando(aberta), '#ia: a conversa diz há quanto tempo o cliente aguarda');
    c.igual(await quantos(n, `#ia-aberta ${BALOES}`), 4, '#ia: as 4 mensagens da conversa de Ana C. Prado');
    c.ok(aberta.includes('Quero falar com a advogada sobre a liminar'), '#ia: a fala do cliente aparece na conversa');
    c.ok(!(await desabilitado(n, '[data-a="ia.assumir"]')) && await desabilitado(n, '[data-a="ia.devolver"]'), '#ia: conversa aguardando humano — "Assumir" ligado e "Devolver à IA" desligado');
    c.ok(((await p.locator('[data-a="ia.devolver"]').getAttribute('title')) || '').includes('Ninguém assumiu esta conversa'), '#ia: o botão "Devolver à IA" desligado diz o motivo');
    c.igual(await quantos(n, 'form[data-f="ia.responder"]'), 0, '#ia: sem assumir, não há campo de resposta');
    c.igual(await p.locator('#ia-aberta .dx-cartao-acoes a').first().getAttribute('href'), `#pasta/${V.casoId}`, '#ia: "Abrir a pasta" leva à pasta do caso');
    c.ok(aberta.includes('Enquanto você conduz, a IA não responde. Tudo fica no histórico.'), '#ia: nota da página 13 sob os botões');
    await imagem(n, 'ia-903-1500.png');

    // ----- filtros -----
    await p.click('[data-a="ia.filtro.ia"][data-id="fernanda"]');
    c.ok(await comQuantos(n, FILA, 2), '#ia: filtro "Fernanda" deixa 2 conversas');
    c.ok((await p.evaluate(() => location.hash)).includes('ia=fernanda'), '#ia: o filtro fica no endereço');
    c.igual(await p.locator('[data-a="ia.filtro.ia"][data-id="fernanda"]').getAttribute('aria-pressed'), 'true', '#ia: a pílula "Fernanda" fica marcada');
    aberta = await texto(n, '#ia-aberta');
    c.ok(aberta.includes('IA Fernanda · conversa') && aberta.includes('Juliana A. Neves'), '#ia: com o filtro, abre a primeira conversa da IA Fernanda');
    c.ok(aberta.includes('A IA não avalia chances de ganho nem promete valores.'), '#ia: nota da página 19 na conversa da IA Fernanda');
    await p.click('[data-a="ia.filtro.estado"][data-id="encerrada"]');
    c.ok(await comQuantos(n, FILA, 1), '#ia: "Fernanda" + "Encerradas" deixa 1 conversa');
    c.ok(await comTexto(n, '#ia-aberta', 'Conversa encerrada'), '#ia: a conversa encerrada diz que a IA não responde mais');
    c.ok(await desabilitado(n, '[data-a="ia.assumir"]') && await desabilitado(n, '[data-a="ia.devolver"]'), '#ia: conversa encerrada — os dois botões desligados');
    c.ok(((await p.locator('[data-a="ia.assumir"]').getAttribute('title')) || '').includes('Conversa encerrada'), '#ia: conversa encerrada — o botão "Assumir" desligado diz o motivo');
    await p.click('[data-a="ia.filtro.ia"][data-id="caroline"]');
    c.ok(await comQuantos(n, FILA, 0), '#ia: "Caroline" + "Encerradas" não tem conversa');
    c.ok((await texto(n, '.ia-painel')).includes('Nenhuma conversa com este filtro'), '#ia: filtro sem resultado explica e mantém os filtros na tela');
    c.igual(await quantos(n, '[data-a="ia.filtro.estado"]'), 5, '#ia: os filtros continuam na tela com a fila vazia');
    await p.click('[data-a="ia.filtro.estado"][data-id=""]');
    c.ok(await comQuantos(n, FILA, 5), '#ia: "Todos os estados" com "Caroline" mostra 5 conversas');
    await p.click('[data-a="ia.filtro.ia"][data-id=""]');
    c.ok(await comQuantos(n, FILA, 7), '#ia: "Todas" volta às 7 conversas');
    for (const [id, esperado, nome] of [['aguarda_humano', 2, 'Juliana A. Neves'], ['humano', 1, 'Otávio B. Ramos'], ['ativa', 3, 'Carla M. Ribeiro']]) {
      await p.click(`[data-a="ia.filtro.estado"][data-id="${id}"]`);
      c.ok(await comQuantos(n, FILA, esperado), `#ia: o filtro de estado "${id}" deixa ${esperado} conversa(s)`);
      c.ok((await p.locator(`${FILA} .dx-ficha-n`).allInnerTexts()).join(' | ').includes(nome), `#ia: o filtro de estado "${id}" mostra ${nome}`);
    }
    await p.click('[data-a="ia.filtro.estado"][data-id=""]');
    await comQuantos(n, FILA, 7);
    c.ok(!(await texto(n, '.ia-fila')).includes('*'), '#ia: a prévia da última mensagem não mostra os asteriscos do negrito do WhatsApp');
    c.ok(!/ia=|estado=/.test(await p.evaluate(() => location.hash)), '#ia: sem filtro, o endereço fica limpo');
    await n.ir('#ia?estado=aguarda_humano');
    c.igual(await quantos(n, FILA), 2, '#ia: abrir o endereço com filtro já mostra a fila filtrada');
    c.igual(await p.locator('[data-a="ia.filtro.estado"][data-id="aguarda_humano"]').getAttribute('aria-pressed'), 'true', '#ia: a pílula do filtro do endereço vem marcada');
    await n.ir('#ia');

    // ----- abrir uma conversa da fila (clique e teclado) -----
    await clicarNaFila(n, 'João P. Lima');
    c.ok(await comTexto(n, '#ia-aberta', 'João P. Lima'), '#ia: clicar na fila abre a conversa');
    c.igual(await quantos(n, `#ia-aberta ${BALOES}`), 5, '#ia: conversa de João P. Lima com a mensagem 1, os lembretes e a dúvida dele');
    c.ok((await texto(n, '#ia-aberta')).includes('Quem são vocês? Não lembro de ter contratado advogado'), '#ia: a fala do cenário B está na conversa');
    c.ok((await p.evaluate(() => location.hash)).includes('conversa='), '#ia: a conversa aberta fica no endereço');
    await p.locator(FILA, { hasText: 'Bruno C. Viana' }).first().focus();
    await p.keyboard.press('Enter');
    c.ok(await comTexto(n, '#ia-aberta', 'Bruno C. Viana'), '#ia: Enter na fila também abre a conversa');

    // ----- assumir, responder, devolver -----
    await clicarNaFila(n, 'Ana C. Prado');
    await comTexto(n, '#ia-aberta', 'Ana C. Prado');
    await p.click('[data-a="ia.assumir"]');
    c.ok(await avisou(n, 'Conversa assumida'), '#ia: "Assumir conversa" avisa que a IA está em pausa');
    c.ok(await esperar(n, () => !!document.querySelector('form[data-f="ia.responder"]')), '#ia: depois de assumir aparece o campo de resposta');
    aberta = await texto(n, '#ia-aberta');
    c.ok(aberta.includes('Com você') && aberta.includes('a IA está em pausa'), '#ia: a conversa passa a dizer "Com você · a IA está em pausa"');
    c.ok(await desabilitado(n, '[data-a="ia.assumir"]') && !(await desabilitado(n, '[data-a="ia.devolver"]')), '#ia: assumida — "Assumir" desligado e "Devolver à IA" ligado');
    let ana = conversaDe(V.casoId);
    c.ok(ana.estado === 'humano' && ana.assumida_por_id === '903', '#ia: assumir gravou a conversa como da coordenação');
    c.ok(!!m.db.get("SELECT id FROM eventos WHERE caso_id = ? AND titulo LIKE 'Conversa da IA Caroline assumida%'", V.casoId), '#ia: assumir ficou no histórico do caso');
    c.ok((await texto(n, `${FILA} >> nth=0`)).length > 0 && (await p.locator(FILA, { hasText: 'Ana C. Prado' }).first().innerText()).includes('Com você'), '#ia: na fila, a conversa passa a "Com você"');
    c.ok(aberta.includes('O WhatsApp não está conectado: a resposta fica registrada aqui'), '#ia: o campo de resposta avisa que a mensagem não chega ao cliente pelo CRM');
    c.igual(await texto(n, 'form[data-f="ia.responder"] button[type=submit]'), 'Registrar resposta', '#ia: sem WhatsApp, o botão é "Registrar resposta" (não "Enviar")');

    let antes = retrato(m);
    await p.click('form[data-f="ia.responder"] button[type=submit]');
    c.ok(await esperar(n, () => !!document.querySelector('form[data-f="ia.responder"] .dx-erro:not([hidden])')), '#ia: resposta vazia mostra o erro no campo');
    c.igual(retrato(m), antes, '#ia: resposta vazia não grava nada');
    const resposta = 'Ana, aqui é a Patrícia, da coordenação. A Dra. Beatriz fala com você ainda hoje sobre a liminar.';
    await p.fill('form[data-f="ia.responder"] textarea[name="texto"]', resposta);
    await p.click('form[data-f="ia.responder"] button[type=submit]');
    c.ok(await avisou(n, 'Resposta registrada no histórico'), '#ia: responder avisa que a resposta foi registrada (e que falta enviar pelo WhatsApp do escritório)');
    c.ok(await comQuantos(n, `#ia-aberta ${BALOES}`, 5), '#ia: a resposta entra na conversa');
    c.ok((await texto(n, '#ia-aberta .dx-msg.de-humano')).includes(resposta), '#ia: a resposta aparece como mensagem da equipe');
    c.igual(await p.inputValue('form[data-f="ia.responder"] textarea[name="texto"]'), '', '#ia: o campo de resposta volta vazio');
    const gravada = m.db.get('SELECT de, texto FROM ia_mensagens WHERE conversa_id = ? ORDER BY id DESC', ana.id);
    c.ok(gravada.de === 'humano' && gravada.texto === resposta, '#ia: a resposta foi gravada na conversa');

    antes = retrato(m);
    await p.click('[data-a="ia.devolver"]');
    c.ok(await comTexto(n, '.dx-modal', 'Devolver esta conversa à IA?'), '#ia: "Devolver à IA" pede confirmação');
    await p.click('.dx-modal [data-dx-nao]');
    await semModal(n);
    c.igual(retrato(m), antes, '#ia: cancelar a confirmação não devolve a conversa');
    await p.click('[data-a="ia.devolver"]');
    await p.click('.dx-modal [data-dx-sim]');
    c.ok(await avisou(n, 'Conversa devolvida à IA'), '#ia: devolver avisa que a conversa voltou para a IA');
    c.ok(await esperar(n, () => !document.querySelector('form[data-f="ia.responder"]')), '#ia: devolvida, o campo de resposta some');
    ana = conversaDe(V.casoId);
    c.ok(ana.estado === 'ativa' && ana.assumida_por_id === null, '#ia: devolver gravou a conversa de volta com a IA');
    c.ok(await comTexto(n, '#ia-aberta', 'A IA está conduzindo esta conversa.'), '#ia: a conversa volta a dizer que a IA conduz');

    await clicarNaFila(n, 'Otávio B. Ramos');
    c.ok(await comTexto(n, '#ia-aberta', 'Otávio B. Ramos'), '#ia: abre a conversa que já estava com a coordenação');
    c.igual(await quantos(n, 'form[data-f="ia.responder"]'), 1, '#ia: quem assumiu encontra o campo de resposta pronto');

    // ----- pedidos aguardando anuência -----
    c.igual(await quantos(n, PEDIDOS), 4, '#ia: os 4 pedidos pendentes do exemplo — os 2 sem resposta do documento e os 2 que responderam NÃO');
    c.igual(await quantos(n, NAOS), 2, `#ia: os que responderam NÃO aparecem como "${ESCLARECIMENTO}"`);
    const titulos = await p.locator(`${PEDIDOS} .dx-ficha-n`).allInnerTexts();
    c.ok(titulos.slice(2).every((x) => x.includes(ESCLARECIMENTO)) && titulos.slice(0, 2).every((x) => !x.includes('NÃO')), '#ia: os pedidos do NÃO vêm depois dos que ainda aguardam a resposta');
    const lia = pedidoDe(n, 'Lia S. Prates'), liaTexto = await lia.innerText();
    c.ok(liaTexto.includes(ESCLARECIMENTO) && liaTexto.includes('Respondeu NÃO') && liaTexto.includes('Próximo passo: aguardar o esclarecimento do cliente'), `#ia: pedido do NÃO com a hora da resposta e o próximo passo (veio: ${liaTexto.replace(/\n/g, ' / ')})`);
    c.igual((await lia.locator('.dx-ficha-a button').allInnerTexts()).filter((x) => x !== 'Ver conversa').join(' | '), 'Avisar parceira agora | Registrar resposta do cliente', '#ia: no pedido do NÃO não há "Reenviar mensagem 1"; ficam avisar a parceira e registrar a resposta');
    const joao = await pedidoDe(n, 'João P. Lima').innerText(), bruno = await pedidoDe(n, 'Bruno C. Viana').innerText();
    c.ok(['SOL-', 'Aguardando anuência · 72h', '2 lembretes', 'Crédito Justo Assessoria', 'Próximo passo: avisar a parceira'].every((t) => joao.includes(t)), `#ia: pedido de João P. Lima com 72h, 2 lembretes e o próximo passo (veio: ${joao.replace(/\n/g, ' / ')})`);
    c.ok(['Aguardando anuência · 26h', '1 lembrete', 'Revisa Mais Consultoria', 'Próximo passo: lembrete 2 às 48h'].every((t) => bruno.includes(t)), `#ia: pedido de Bruno C. Viana com 26h e 1 lembrete (veio: ${bruno.replace(/\n/g, ' / ')})`);
    c.igual((await p.locator(`${PEDIDOS} .dx-ficha-n`).allInnerTexts())[0].includes('João P. Lima'), true, '#ia: quem espera há mais tempo vem primeiro');
    const regua = await p.locator('#ia-anuencias .ia-regua .dx-tempo.regua li').allInnerTexts();
    c.ok(regua.length === 4 && regua[0].includes('24h') && regua[1].includes('48h') && regua[2].includes('72h') && regua[2].includes('Aviso à parceira') && regua[3].includes('NÃO'), '#ia: régua da página 24 (24h, 48h, 72h e NÃO)');
    c.ok((await texto(n, '#ia-anuencias')).includes('4 pedidos'), '#ia: o bloco conta os pedidos');
    const idJoao = Number(await pedidoDe(n, 'João P. Lima').locator('[data-a="ia.resposta"]').getAttribute('data-id'));
    const idBruno = Number(await pedidoDe(n, 'Bruno C. Viana').locator('[data-a="ia.resposta"]').getAttribute('data-id'));
    c.igual(idJoao, V.casoAnuenciaId, '#ia: o pedido de João P. Lima é o da vitrine do exemplo');
    const brutoDe = (id) => m.f.negocios.get(id), comentarios = (id) => [...m.f.comentarios.values()].filter((x) => Number(x.ENTITY_ID) === id).map((x) => x.COMMENT);
    // O que a parceira lê no Portal: só o comentário que começa com a marca.
    const paraParceira = (id) => comentarios(id).filter((x) => x.startsWith('[Para a parceira]'));

    await pedidoDe(n, 'João P. Lima').locator('[data-a="ia.abrir"]').click();
    c.ok(await comTexto(n, '#ia-aberta', 'João P. Lima'), '#ia: "Ver conversa" abre a conversa do pedido');
    c.ok(await p.evaluate(() => { const a = document.getElementById('ia-aberta').getBoundingClientRect(), t = document.getElementById('tela').getBoundingClientRect(); return a.top >= t.top - 2 && a.top < t.bottom - 100; }), '#ia: "Ver conversa" rola a tela até a conversa');

    // "Reenviar mensagem 1": texto para copiar, link do WhatsApp e "Marquei como enviada"
    await pedidoDe(n, 'João P. Lima').locator('[data-a="ia.msg1"]').click();
    c.ok(await comTexto(n, '.dx-modal h2', 'Reenviar mensagem 1'), '#ia: "Reenviar mensagem 1" abre a mensagem');
    const mensagem = await p.inputValue('#ia-msg1-texto');
    c.ok(mensagem.startsWith('Olá, João! Tudo bem?\n\nMeu nome é Caroline, sou a assistente virtual do escritório DEXSATA.'), '#ia: a mensagem 1 começa como no documento, com o nome do cliente');
    c.ok(mensagem.includes('A empresa Crédito Justo Assessoria indicou o seu caso ao nosso escritório para uma *ação judicial de revisão de contrato*.'), '#ia: a mensagem 1 traz a parceira e o tipo de ação');
    c.ok(mensagem.includes('*1 - SIM*\n*2 - NÃO*') && mensagem.includes('– Contato: [TELEFONE]') && mensagem.endsWith('Estamos à disposição para auxiliá-lo(a)!'), '#ia: a mensagem 1 traz SIM/NÃO, os advogados com [TELEFONE] e o fecho');
    const janela = await texto(n, '.dx-modal');
    c.ok(janela.includes('Mensagem 1 enviada') && janela.includes('2 lembretes') && janela.includes('Confira antes de enviar'), '#ia: a janela diz quando a mensagem 1 saiu, os lembretes e o que conferir');
    c.ok(janela.includes('O envio pelo CRM ainda não existe (WhatsApp não conectado)'), '#ia: a janela diz que o CRM não envia a mensagem');
    await p.click('[data-a="ia.msg1.copiar"]');
    c.ok(await avisou(n, 'Texto copiado'), '#ia: "Copiar texto" avisa que copiou');
    c.igual(await p.evaluate(() => navigator.clipboard.readText()), mensagem, '#ia: o texto copiado é o da mensagem');
    await p.fill('#ia-msg1-texto', mensagem.replace('[ADVOGADO(A)]', 'Dra. Beatriz Lopes'));
    const [aba] = await Promise.all([p.context().waitForEvent('page', { timeout: 10000 }), p.click('[data-a="ia.msg1.whats"]')]);
    const endereco = new URL(aba.url());
    c.ok(endereco.origin === 'https://wa.me' && endereco.pathname === '/', `#ia: no modo de exemplo "Abrir no WhatsApp" abre o wa.me sem destinatário, porque o telefone é fictício (veio ${endereco.origin}${endereco.pathname})`);
    c.ok(janela.includes('Dados de exemplo: o telefone é fictício'), '#ia: a janela avisa que, no exemplo, o link abre sem destinatário');
    c.ok((endereco.searchParams.get('text') || '').includes('- Dra. Beatriz Lopes – Contato: [TELEFONE]') && (endereco.searchParams.get('text') || '').startsWith('Olá, João!'), '#ia: o link leva o texto como está no campo, com a correção feita');
    await aba.close();
    antes = retrato(m);
    await p.click('[data-a="ia.msg1.enviada"]');
    c.ok(await comTexto(n, '.dx-modal[role="alertdialog"]', 'Confirma que a mensagem foi enviada'), '#ia: "Marquei como enviada" pede confirmação');
    await p.click('.dx-modal[role="alertdialog"] [data-dx-nao]');
    c.ok(await comQuantos(n, '.dx-modal', 1), '#ia: cancelar volta para a mensagem');
    c.ok(retrato(m) === antes && Number(brutoDe(idJoao).UF_CRM_DX_LEMBRETES) === 2, '#ia: cancelar a confirmação não registra o envio');
    await p.click('[data-a="ia.msg1.enviada"]');
    await p.click('.dx-modal[role="alertdialog"] [data-dx-sim]');
    c.ok(await avisou(n, 'Envio registrado como lembrete 3'), '#ia: o reenvio é registrado como lembrete 3');
    c.ok(await semModal(n), '#ia: a janela da mensagem fecha depois do registro');
    c.ok(await comTexto(n, '#ia-anuencias', '3 lembretes'), '#ia: o pedido passa a mostrar 3 lembretes');
    c.igual(Number(brutoDe(idJoao).UF_CRM_DX_LEMBRETES), 3, '#ia: o lembrete foi gravado no Bitrix24 (de exemplo)');
    c.ok(!!m.db.get("SELECT id FROM eventos WHERE caso_id = ? AND titulo LIKE 'Mensagem 1 reenviada%lembrete 3%'", idJoao), '#ia: o reenvio ficou no histórico do caso');
    c.ok(comentarios(idJoao).some((x) => x.includes('Mensagem 1 reenviada')) && paraParceira(idJoao).length === 0, '#ia: a cópia do reenvio na linha do tempo do negócio é interna (a parceira não lê)');

    // "Avisar parceira agora"
    await pedidoDe(n, 'João P. Lima').locator('[data-a="ia.avisar"]').click();
    c.ok(await comTexto(n, '.dx-modal h2', 'Avisar parceira agora'), '#ia: "Avisar parceira agora" abre a mensagem para a parceira');
    const sugestao = await p.inputValue('.dx-modal textarea[name="texto"]');
    c.ok(sugestao.includes('João P. Lima') && sugestao.includes('SOL-') && sugestao.includes('72h'), '#ia: a mensagem sugerida traz o cliente, o número do pedido e as horas de espera');
    c.ok((await texto(n, '.dx-modal')).includes('Portal do Parceiro'), '#ia: a janela diz onde a parceira lê a mensagem');
    antes = retrato(m);
    await p.fill('.dx-modal textarea[name="texto"]', 'curto');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await esperar(n, () => !!document.querySelector('.dx-modal .dx-erro:not([hidden])')), '#ia: mensagem curta demais mostra o erro e não envia');
    await p.click('.dx-modal [data-dx-nao]');
    await semModal(n);
    c.ok(retrato(m) === antes && paraParceira(idJoao).length === 0, '#ia: cancelar o aviso não grava nada');
    await pedidoDe(n, 'João P. Lima').locator('[data-a="ia.avisar"]').click();
    await comTexto(n, '.dx-modal h2', 'Avisar parceira agora');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Parceira avisada pelo Portal'), '#ia: o aviso à parceira é confirmado');
    c.ok(await comTexto(n, '#ia-anuencias', 'parceira avisada'), '#ia: o pedido passa a mostrar quando a parceira foi avisada');
    c.ok((await pedidoDe(n, 'João P. Lima').innerText()).includes('Próximo passo: aguardar a resposta do cliente'), '#ia: o próximo passo deixa de ser avisar a parceira');
    const enviados = paraParceira(idJoao);
    c.ok(enviados.length === 1 && enviados[0].includes('João P. Lima') && enviados[0].includes('72h'), '#ia: a mensagem foi para a conversa do pedido com a marca que o Portal lê');
    await imagem(n, 'ia-903-depois-das-acoes.png');

    // "Registrar resposta do cliente": SIM (Bruno) e NÃO (João)
    await pedidoDe(n, 'Bruno C. Viana').locator('[data-a="ia.resposta"]').click();
    c.ok(await comTexto(n, '.dx-modal h2', 'Registrar resposta do cliente'), '#ia: "Registrar resposta do cliente" abre a pergunta');
    antes = retrato(m);
    await p.click('.dx-modal button[type=submit]');
    c.ok(await esperar(n, () => !!document.querySelector('.dx-modal .dx-erro:not([hidden])')), '#ia: sem escolher SIM ou NÃO, a janela pede a resposta');
    await p.check('.dx-modal input[name="resposta"][value="sim"]');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await comTexto(n, '.dx-modal .dx-pergunta-e', 'descreva como o cliente respondeu'), '#ia: SIM sem dizer como respondeu é recusado na janela');
    c.igual(retrato(m), antes, '#ia: as recusas da janela não gravam nada');
    await p.fill('.dx-modal textarea[name="como"]', 'Respondeu "1" no WhatsApp do escritório às 9h12; print salvo na pasta.');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Anuência registrada: o pedido seguiu para "Aguardando distribuição"'), '#ia: o SIM é confirmado, dizendo para qual etapa o pedido foi');
    c.ok(await comQuantos(n, PEDIDOS, 3) && !(await texto(n, '#ia-anuencias')).includes('Bruno C. Viana'), '#ia: o pedido com SIM sai do bloco');
    c.igual(brutoDe(idBruno).STAGE_ID, m.f.etapa('Indicações', 'Aguardando distribuição'), '#ia: com o SIM o pedido foi para "Aguardando distribuição"');
    c.ok(!!m.db.get("SELECT id FROM eventos WHERE caso_id = ? AND titulo = 'Anuência do cliente: SIM' AND texto LIKE '%print salvo na pasta%'", idBruno), '#ia: o "como respondeu" ficou no histórico como prova');
    await pedidoDe(n, 'João P. Lima').locator('[data-a="ia.resposta"]').click();
    await comTexto(n, '.dx-modal h2', 'Registrar resposta do cliente');
    c.ok((await texto(n, '.dx-modal')).includes('o pedido fica pendente e a parceira é avisada'), '#ia: a opção NÃO diz que o pedido fica pendente (não que ele para)');
    await p.check('.dx-modal input[name="resposta"][value="nao"]');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Resposta NÃO registrada: o pedido fica pendente até o cliente esclarecer. A parceira foi avisada.'), '#ia: o NÃO é confirmado, dizendo que o pedido fica pendente e que a parceira foi avisada');
    c.ok(!(await p.locator('#dx-avisos .dx-aviso').allInnerTexts()).some((x) => /encerrad/i.test(x)), '#ia: a tela não diz que o pedido foi encerrado');
    c.igual(brutoDe(idJoao).STAGE_ID, m.f.etapa('Indicações', 'Cliente respondeu NÃO'), '#ia: com o NÃO o pedido foi para "Cliente respondeu NÃO"');
    c.ok(paraParceira(idJoao).some((x) => x.includes('respondeu NÃO')), '#ia: a parceira foi avisada do NÃO na conversa do pedido');
    c.ok(await pedidoCom(n, 'João P. Lima', ESCLARECIMENTO), `#ia: com o NÃO, o pedido de João continua no bloco como "${ESCLARECIMENTO}"`);
    c.ok((await pedidoDe(n, 'João P. Lima').innerText()).includes('Próximo passo: aguardar o esclarecimento do cliente'), '#ia: o próximo passo do pedido do NÃO é aguardar o esclarecimento');
    c.igual(await pedidoDe(n, 'João P. Lima').locator('[data-a="ia.msg1"]').count(), 0, '#ia: no pedido que respondeu NÃO some o "Reenviar mensagem 1"');
    c.ok((await texto(n, '#ia-anuencias')).includes('3 pedidos'), '#ia: a contagem do bloco continua contando o pedido do NÃO');
    // O cliente esclareceu e concordou: o SIM depois do NÃO leva o pedido adiante.
    antes = retrato(m);
    await pedidoDe(n, 'João P. Lima').locator('[data-a="ia.resposta"]').click();
    await comTexto(n, '.dx-modal h2', 'Registrar resposta do cliente');
    c.igual(await quantos(n, '.dx-modal input[name="resposta"]'), 1, '#ia: depois do NÃO a janela só oferece o SIM');
    c.ok(await p.isChecked('.dx-modal input[name="resposta"][value="sim"]'), '#ia: e o SIM já vem marcado');
    c.ok((await texto(n, '.dx-modal')).includes('O NÃO não encerra o pedido'), '#ia: a janela explica que o NÃO não encerra o pedido');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await comTexto(n, '.dx-modal .dx-pergunta-e', 'descreva como o cliente respondeu'), '#ia: o SIM depois do NÃO também pede como o cliente respondeu');
    c.igual(retrato(m), antes, '#ia: a recusa da janela não grava nada');
    await p.fill('.dx-modal textarea[name="como"]', 'Ligou para o escritório, esclareceu a dúvida e confirmou: SIM.');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Anuência registrada: o pedido seguiu para "Aguardando distribuição"'), '#ia: o SIM depois do NÃO é confirmado');
    c.ok(await comQuantos(n, PEDIDOS, 2) && !(await texto(n, '#ia-anuencias')).includes('João P. Lima'), '#ia: com o SIM, o pedido de João sai do bloco; ficam os 2 do exemplo que responderam NÃO');
    c.igual(brutoDe(idJoao).STAGE_ID, m.f.etapa('Indicações', 'Aguardando distribuição'), '#ia: o SIM depois do NÃO foi para "Aguardando distribuição"');
    c.ok(!!m.db.get("SELECT id FROM eventos WHERE caso_id = ? AND titulo = 'Anuência do cliente: SIM' AND texto LIKE '%esclareceu a dúvida%'", idJoao), '#ia: o "como respondeu" do SIM depois do NÃO ficou no histórico');
    // "Avisar parceira agora" no pedido do NÃO: a mensagem sugerida pede que a parceira converse com o cliente.
    const idLia = Number(await pedidoDe(n, 'Lia S. Prates').locator('[data-a="ia.resposta"]').getAttribute('data-id'));
    const avisosLia = paraParceira(idLia).length;
    await pedidoDe(n, 'Lia S. Prates').locator('[data-a="ia.avisar"]').click();
    await comTexto(n, '.dx-modal h2', 'Avisar parceira agora');
    const sugestaoNao = await p.inputValue('.dx-modal textarea[name="texto"]');
    c.ok(sugestaoNao.includes('Lia S. Prates') && sugestaoNao.includes('respondeu NÃO') && sugestaoNao.includes('segue pendente até ser esclarecido ou cancelado'), `#ia: no pedido do NÃO, a mensagem sugerida pede que a parceira converse com o cliente (veio: ${sugestaoNao})`);
    c.ok((await texto(n, '.dx-modal')).includes('O pedido continua pendente até o cliente esclarecer.'), '#ia: a janela diz que o pedido do NÃO continua pendente');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Parceira avisada pelo Portal'), '#ia: o aviso à parceira no pedido do NÃO é confirmado');
    c.ok(paraParceira(idLia).length === avisosLia + 1 && paraParceira(idLia).at(-1).includes('respondeu NÃO à mensagem de confirmação do escritório'), '#ia: o aviso do pedido do NÃO foi para a conversa do pedido, com a marca que o Portal lê');
    c.igual(brutoDe(idLia).STAGE_ID, m.f.etapa('Indicações', 'Cliente respondeu NÃO'), '#ia: avisar a parceira não muda a etapa do pedido do NÃO');
    c.ok(await pedidoCom(n, 'Lia S. Prates', 'parceira avisada'), '#ia: o pedido do NÃO passa a mostrar quando a parceira foi avisada');

    // ----- larguras -----
    for (const largura of [1070, 820]) {
      await p.setViewportSize({ width: largura, height: 950 });
      await n.ir('#ia');
      c.ok(await semTransbordo(n), `#ia: cabe em ${largura} px sem rolagem lateral`);
      await imagem(n, `ia-903-${largura}.png`);
    }
    const problemas = await n.problemas();
    c.ok(!problemas.length, `#ia (903): sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

async function diretoria() {
  const n = await comExemplo({ persona: 901, rota: '#ia' });
  try {
    const p = n.pagina, m = n.exemplo, V = Demo.VITRINE;
    c.igual(await quantos(n, FILA), 7, '#ia (diretoria): vê as 7 conversas');
    c.igual(await quantos(n, PEDIDOS), 4, '#ia (diretoria): vê os pedidos aguardando anuência, com os que responderam NÃO');
    c.igual(await quantos(n, NAOS), 2, '#ia (diretoria): os que responderam NÃO aparecem aguardando esclarecimento');
    await clicarNaFila(n, 'Otávio B. Ramos');
    c.ok(await comTexto(n, '#ia-aberta', 'Com Patrícia Rocha'), '#ia (diretoria): a conversa diz com quem está');
    c.igual(await quantos(n, 'form[data-f="ia.responder"]'), 0, '#ia (diretoria): quem não assumiu não responde');
    c.ok(await desabilitado(n, '[data-a="ia.assumir"]') && !(await desabilitado(n, '[data-a="ia.devolver"]')), '#ia (diretoria): pode devolver à IA a conversa que está com outra pessoa');
    c.ok(((await p.locator('[data-a="ia.assumir"]').getAttribute('title')) || '').includes('já está com Patrícia Rocha'), '#ia (diretoria): o botão "Assumir" desligado diz com quem a conversa está');
    await p.click('[data-a="ia.devolver"]');
    await p.click('.dx-modal [data-dx-sim]');
    c.ok(await avisou(n, 'Conversa devolvida à IA'), '#ia (diretoria): devolve a conversa de outra pessoa');
    c.igual(m.db.get('SELECT estado FROM ia_conversas WHERE caso_id = ?', V.casoUrgenteId).estado, 'ativa', '#ia (diretoria): a conversa voltou para a IA no banco');
    await n.ir('#ia?conversa=999999');
    c.ok((await texto(n, '#ia-aberta')).includes('Ana C. Prado'), '#ia: conversa que não existe no endereço cai na primeira da fila');
    await n.ir('#ia?estado=inventado');
    c.ok((await texto(n, 'main#tela')).includes('Estado: valor inválido'), '#ia: filtro inválido no endereço mostra o erro do servidor, com "Tentar de novo"');
    const problemas = await n.problemas([/400/]);
    c.ok(!problemas.length, `#ia (901): sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

async function advogada() {
  const n = await comExemplo({ persona: 905, rota: '#ia' });
  try {
    c.igual(await quantos(n, '#ia-anuencias'), 0, '#ia (advogada): não vê os pedidos sem anuência');
    c.ok((await texto(n, 'main#tela .dx-nc')).includes('Enquanto isso, fale com o cliente pelo WhatsApp do escritório'), '#ia (advogada): o aviso de conexão orienta o que fazer enquanto isso');
    const nomes = (await n.pagina.locator(`${FILA} .dx-ficha-n`).allInnerTexts()).join(' | ');
    c.ok(nomes.includes('Ana C. Prado') && !nomes.includes('João P. Lima') && !nomes.includes('Juliana A. Neves'), `#ia (advogada): só as conversas dos casos dela (veio ${nomes})`);
    c.ok(!(await desabilitado(n, '[data-a="ia.assumir"]')), '#ia (advogada): pode assumir a conversa do caso dela');
    await n.pagina.click('[data-a="ia.assumir"]');
    c.ok(await avisou(n, 'Conversa assumida'), '#ia (advogada): assume a conversa do caso dela');
    c.ok(await esperar(n, () => !!document.querySelector('form[data-f="ia.responder"]')), '#ia (advogada): depois de assumir, encontra o campo de resposta');
    c.igual(n.exemplo.db.get('SELECT assumida_por_id FROM ia_conversas WHERE caso_id = ?', Demo.VITRINE.casoId).assumida_por_id, '905', '#ia (advogada): a conversa ficou no nome dela');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `#ia (905): sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

async function simulacao() {
  const n = await comExemplo({ persona: 906, rota: '#simulacao' });
  try {
    const p = n.pagina, m = n.exemplo, antes = retrato(m);
    const A = '#ia-sim-a', B = '#ia-sim-b';
    const passo = (cx) => texto(n, `${cx} .ia-sim-n`);
    const ir = async (cx, para, esperado) => { await p.click(`${cx} [data-a="ia.sim.passo"][data-para="${para}"]`); return comTexto(n, `${cx} .ia-sim-n`, esperado); };
    c.igual(await texto(n, 'main#tela h1'), 'Simulação: conversa da IA Caroline com o cliente final', '#simulacao: título da página 24');
    c.ok((await texto(n, 'main#tela .dx-cab, main#tela header')).includes('Aguardando anuência do cliente'), '#simulacao: a regra da anuência no cabeçalho');
    c.ok((await texto(n, 'main#tela .dx-nota')).includes('Simulação — nenhuma mensagem é enviada e nada é gravado'), '#simulacao: faixa "nenhuma mensagem é enviada e nada é gravado"');
    c.igual(await quantos(n, 'main#tela .dx-trilha a'), 0, '#simulacao (comercial): a trilha não oferece #ia a quem não tem a tela');
    c.igual(await quantos(n, '.ia-fone'), 2, '#simulacao: os dois roteiros como conversa de WhatsApp');
    const cabecalhos = (await p.locator('.ia-fone-cab').allInnerTexts()).join(' | ');
    c.ok(cabecalhos.includes('DEXSATA · Caroline') && cabecalhos.includes('Cenário A · cliente aceita') && cabecalhos.includes('Cenário B · cliente ainda não aceitou'), '#simulacao: cabeçalhos dos dois cenários');

    // Cenário A: abre completo, como no documento
    c.igual(await passo(A), 'Passo 6 de 6', '#simulacao A: abre no último passo (conversa completa)');
    c.igual(await quantos(n, `${A} ${BALOES}`), 7, '#simulacao A: as 7 falas da conversa');
    c.igual(await quantos(n, `${A} .ia-sim-tempo li`), 6, '#simulacao A: os 6 marcos de "O que acontece no CRM"');
    let lado = await texto(n, `${A} .ia-sim-lado`);
    c.ok(['O que acontece no CRM · Carla M. Ribeiro', 'Parceira envia o pedido', 'SOL-', 'Revisão veicular · 21 documentos conferidos', 'D+1 07:00', 'até 5 d.u.', 'Parceira vê', 'Advogado vê'].every((t) => lado.includes(t)), '#simulacao A: linha do tempo e as duas visões, como na página 24');
    c.ok(await desabilitado(n, `${A} [data-para="avancar"]`) && !(await desabilitado(n, `${A} [data-para="voltar"]`)), '#simulacao A: no fim, "Avançar" desligado e "Voltar" ligado');
    const conversaA = await texto(n, `${A} .ia-fone`);
    c.ok(['Olá, Carla! Tudo bem?', 'A empresa Revisa Mais Consultoria indicou o seu caso', '- Dra. Beatriz Lopes – Contato: [TELEFONE]', 'Oi Caroline, tudo bem? Sim, estou ciente. 1', 'Anuência registrada · contrato enviado para assinatura', 'ATENÇÃO AOS GOLPES!', 'POSSÍVEL VISITA DO OFICIAL DE JUSTIÇA', 'Obrigada! Vou ficar atenta.', 'Nós que agradecemos, Carla!'].every((t) => conversaA.includes(t)), '#simulacao A: as falas são as do documento');
    c.ok(await p.locator(`${A} .dx-msg.de-ia b`, { hasText: 'ação judicial de revisão de contrato' }).count() === 1, '#simulacao A: o negrito do WhatsApp aparece como negrito');
    await imagem(n, 'simulacao-906-1500.png');

    c.ok(await ir(A, 'reiniciar', 'Passo 1 de 6'), '#simulacao A: "Reiniciar" volta ao passo 1');
    c.igual(await quantos(n, `${A} ${BALOES}`), 0, '#simulacao A: no passo 1 a conversa ainda não começou');
    c.ok((await texto(n, `${A} .ia-fone`)).includes('A conversa começa quando a IA Caroline envia a mensagem 1'), '#simulacao A: o telefone vazio explica o que vem');
    c.ok((await texto(n, `${A} .ia-sim-agora`)).includes('Parceira envia o pedido'), '#simulacao A: o marco do passo fica aceso');
    c.igual(await quantos(n, `${A} .ia-sim-depois li`), 5, '#simulacao A: os marcos que ainda não aconteceram ficam apagados');
    c.ok(await desabilitado(n, `${A} [data-para="reiniciar"]`) && await desabilitado(n, `${A} [data-para="voltar"]`) && !(await desabilitado(n, `${A} [data-para="avancar"]`)), '#simulacao A: no começo, só "Avançar" ligado');
    const roteiro = [['Passo 2 de 6', 1, 'Status: Aguardando anuência do cliente'], ['Passo 3 de 6', 3, 'Anuência confirmada'], ['Passo 4 de 6', 7, 'Mensagens de segurança'], ['Passo 5 de 6', 7, 'Enviada ao advogado']];
    for (const [rotulo, falas, marco] of roteiro) {
      c.ok(await ir(A, 'avancar', rotulo), `#simulacao A: "Avançar" chega ao ${rotulo.toLowerCase()}`);
      c.igual(await quantos(n, `${A} ${BALOES}`), falas, `#simulacao A: ${rotulo.toLowerCase()} mostra ${falas} falas`);
      c.ok((await texto(n, `${A} .ia-sim-agora`)).includes(marco), `#simulacao A: ${rotulo.toLowerCase()} acende "${marco}"`);
    }
    c.ok(await ir(A, 'avancar', 'Passo 6 de 6'), '#simulacao A: o último "Avançar" fecha o roteiro');
    c.ok(await quantos(n, `${A} .ia-sim-agora`) === 0 && await quantos(n, `${A} .ia-sim-depois`) === 0, '#simulacao A: no fim, todos os marcos acesos');
    c.ok(await ir(A, 'voltar', 'Passo 5 de 6'), '#simulacao A: "Voltar" recua um passo');

    // Cenário B: o pedido aguardando anuência
    c.igual(await passo(B), 'Passo 3 de 3', '#simulacao B: abre no último passo');
    lado = await texto(n, `${B} .ia-sim-lado`);
    c.ok(['No CRM: pedido aguardando anuência', 'João P. Lima', 'Aguardando anuência · 32h', 'Mensagem 1 enviada', 'lembrete', 'cliente pediu esclarecimento', 'Não aparece para nenhum advogado até o cliente responder SIM.'].every((t) => lado.includes(t)), '#simulacao B: o pedido como aparece no CRM, com 32h de espera');
    const reguaB = await p.locator(`${B} .dx-tempo.regua li`).allInnerTexts();
    c.ok(reguaB.length === 4 && reguaB[0].includes('24h') && reguaB[0].includes('enviado') && reguaB[1].includes('48h') && !reguaB[1].includes('enviado') && reguaB[2].includes('72h') && reguaB[3].includes('NÃO'), '#simulacao B: régua 24h/48h/72h/NÃO, com o lembrete de 24h já enviado');
    c.igual(await quantos(n, `${B} ${BALOES}`), 6, '#simulacao B: as 6 falas e avisos da conversa');
    const conversaB = await texto(n, `${B} .ia-fone`);
    c.ok(['(mensagem 1 completa)', 'Sem resposta · pedido aguardando anuência', 'Ainda não recebemos sua confirmação', 'Quem são vocês? Não lembro de ter contratado advogado', 'Somos o escritório DEXSATA, parceiro da Crédito Justo', 'Segue aguardando anuência · Crédito Justo avisada no CRM'].every((t) => conversaB.includes(t)), '#simulacao B: as falas são as do documento');
    c.ok(await ir(B, 'reiniciar', 'Passo 1 de 3'), '#simulacao B: "Reiniciar" volta ao passo 1');
    lado = await texto(n, `${B} .ia-sim-lado`);
    c.ok(lado.includes('Aguardando anuência · 0h') && !lado.includes('enviado ') && !lado.includes('cliente pediu esclarecimento'), '#simulacao B: no passo 1, 0h de espera e nenhum lembrete');
    c.igual(await quantos(n, `${B} ${BALOES}`), 2, '#simulacao B: passo 1 com a mensagem 1 e o aviso "Sem resposta"');
    c.ok(await ir(B, 'avancar', 'Passo 2 de 3'), '#simulacao B: "Avançar" chega ao lembrete');
    lado = await texto(n, `${B} .ia-sim-lado`);
    c.ok(lado.includes('Aguardando anuência · 24h') && lado.includes('enviado '), '#simulacao B: no passo 2 a régua acende o lembrete de 24h');
    c.ok(await ir(B, 'avancar', 'Passo 3 de 3'), '#simulacao B: "Avançar" chega à dúvida do cliente');
    c.igual(await passo(A), 'Passo 5 de 6', '#simulacao: cada cenário anda sozinho');

    // Os dois botões do cartão explicam o que fazem no CRM (nada é enviado)
    await p.click(`${B} [data-a="ia.sim.botao"][data-qual="msg1"]`);
    c.ok(await comTexto(n, '.dx-modal h2', 'Reenviar mensagem 1 · simulação'), '#simulacao: "Reenviar mensagem 1" abre a explicação');
    let janela = await texto(n, '.dx-modal');
    c.ok(janela.includes('Simulação — nenhuma mensagem é enviada e nada é gravado') && janela.includes('Olá, João! Tudo bem?') && janela.includes('A empresa Crédito Justo indicou o seu caso'), '#simulacao: a explicação mostra a mensagem 1 completa do cenário, sem enviar');
    c.ok(janela.includes('quem usa este botão é a diretoria e a coordenação'), '#simulacao (comercial): a explicação diz quem usa o botão no CRM');
    c.ok(await p.evaluate(() => { const cx = document.querySelector('.dx-modal .dx-conversa'), b = cx.querySelector('.dx-balao'); return cx.scrollHeight > cx.clientHeight && b.getBoundingClientRect().top >= cx.getBoundingClientRect().top; }), '#simulacao: a mensagem 1 da explicação abre do começo (e rola dentro da janela)');
    c.ok(await p.evaluate(() => { const cx = document.querySelector('.dx-modal .dx-conversa'); return cx.classList.contains('comeco') && getComputedStyle(cx).flexDirection === 'column' && cx.scrollTop === 0 && cx.style.maxHeight === '340px' && cx.getAttribute('aria-label') === 'Mensagem 1 completa'; }),
      '#simulacao: a mensagem 1 da explicação é a conversa da base aberta no começo (DX.ui.conversa com comeco), com 340px e o rótulo dela');
    await p.click('.dx-modal .dx-modal-x');
    await semModal(n);
    await p.click(`${B} [data-a="ia.sim.botao"][data-qual="avisar"]`);
    c.ok(await comTexto(n, '.dx-modal h2', 'Avisar parceira agora · simulação'), '#simulacao: "Avisar parceira agora" abre a explicação');
    janela = await texto(n, '.dx-modal');
    c.ok(janela.includes('Crédito Justo') && janela.includes('João P. Lima') && janela.includes('Portal do Parceiro'), '#simulacao: a explicação diz para quem vai o aviso e por onde');
    await p.keyboard.press('Escape');
    c.ok(await semModal(n), '#simulacao: Esc fecha a explicação');
    c.igual(retrato(m), antes, '#simulacao: nada foi gravado no banco nem no Bitrix24 de exemplo');

    // Os controles acompanham a rolagem (o telefone é comprido)
    await ir(A, 'avancar', 'Passo 6 de 6');
    await p.evaluate(() => { document.getElementById('tela').scrollTop = 900; });
    c.ok(await p.evaluate(() => { const b = document.querySelector('#ia-sim-a .ia-sim-passos').getBoundingClientRect(), t = document.getElementById('tela').getBoundingClientRect(); return b.top >= t.top && b.bottom <= t.bottom; }), '#simulacao: os botões de passo continuam à vista ao rolar a conversa');
    for (const largura of [1070, 820]) {
      await p.setViewportSize({ width: largura, height: 950 });
      await n.ir('#simulacao');
      c.ok(await semTransbordo(n), `#simulacao: cabe em ${largura} px sem rolagem lateral`);
      await imagem(n, `simulacao-906-${largura}.png`);
    }
    // Em 820 px a tela fica numa coluna só: os botões de passo continuam à vista enquanto a conversa rola.
    await p.evaluate(() => { document.getElementById('tela').scrollTop = 1600; });
    c.ok(await p.evaluate(() => { const b = document.querySelector('#ia-sim-a .ia-sim-passos').getBoundingClientRect(), t = document.getElementById('tela').getBoundingClientRect(), f = document.querySelector('#ia-sim-a .ia-fone').getBoundingClientRect(); return b.top >= t.top && b.bottom <= t.bottom && f.top < t.top; }), '#simulacao (820 px): os botões de passo acompanham a rolagem da conversa');
    await p.click('#ia-sim-a [data-a="ia.sim.passo"][data-para="voltar"]');
    c.ok(await comTexto(n, '#ia-sim-a .ia-sim-n', 'Passo 5 de 6'), '#simulacao (820 px): os botões de passo funcionam com a tela rolada');
    await n.ir('#ia');
    c.ok((await texto(n, 'main#tela')).includes('Esta tela não está disponível'), '#ia (comercial): o perfil não tem a tela');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `#simulacao (906): sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }

  // Como coordenação: a trilha e a explicação levam aos pedidos de verdade.
  const n2 = await comExemplo({ persona: 903, rota: '#simulacao' });
  try {
    const p = n2.pagina;
    c.igual(await p.locator('main#tela .dx-trilha a').first().getAttribute('href'), '#ia', '#simulacao (coordenação): a trilha leva a #ia');
    await p.click('#ia-sim-b [data-a="ia.sim.botao"][data-qual="avisar"]');
    await comTexto(n2, '.dx-modal h2', 'Avisar parceira agora · simulação');
    await p.click('.dx-modal a[href="#ia"]');
    c.ok(await esperar(n2, () => location.hash === '#ia' && document.body.dataset.pronto === '1' && !document.querySelector('.dx-modal')), '#simulacao (coordenação): "Abrir os pedidos aguardando anuência" leva a #ia');
    c.igual(await texto(n2, 'main#tela h1'), 'IA Caroline · WhatsApp', '#simulacao → #ia: a tela abre');
    await p.click('main#tela .dx-nc a[href="#simulacao"]');
    c.ok(await esperar(n2, () => location.hash === '#simulacao' && document.body.dataset.pronto === '1'), '#ia: "Ver a simulação de conversa" leva a #simulacao');
    await p.click('main#tela .dx-trilha a');
    c.ok(await esperar(n2, () => location.hash === '#ia' && document.body.dataset.pronto === '1'), '#simulacao (coordenação): o link "IA Caroline" da trilha abre #ia');
    const problemas = await n2.problemas();
    c.ok(!problemas.length, `#simulacao (903): sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n2.fechar(); }
}

// O CRM como está hoje no cliente: sem WhatsApp, sem conversa; os pedidos vêm do Bitrix24 (aqui, o de mentira).
async function semExemplo() {
  let n = await abrir({ real: true, usuario: 903, rota: '#ia', modulos: MODULOS });
  try {
    const tela = await texto(n, 'main#tela');
    c.ok(tela.includes('não conectado') && !tela.includes('dados de exemplo'), '#ia (real): o aviso de conexão aparece, sem falar em dados de exemplo');
    c.ok(tela.includes('Nenhuma conversa ainda') && tela.includes('aparecem aqui quando o WhatsApp estiver conectado'), '#ia (real): fila vazia explica quando as conversas aparecem');
    c.ok(tela.includes('A conversa escolhida na fila abre aqui'), '#ia (real): o cartão da conversa explica o que abre ali');
    c.ok(tela.includes('Nenhum pedido aguardando anuência') && tela.includes('o pedido fica aqui até o cliente responder SIM') && tela.includes('quem responde NÃO continua aqui até esclarecer'), '#ia (real): bloco de pedidos vazio explica o que aparece ali (e que o NÃO não tira o pedido dali)');
    c.ok((await texto(n, '#ia-anuencias')).includes('0 pedidos'), '#ia (real): sem pedidos, a contagem do bloco é zero');
    c.igual(await quantos(n, '#ia-anuencias .ia-regua .dx-tempo.regua li'), 4, '#ia (real): a régua aparece mesmo sem pedidos');
    c.igual(await quantos(n, '[data-a="ia.filtro.ia"]'), 0, '#ia (real): sem conversa nenhuma, não há filtro a mostrar');
    await imagem(n, 'ia-real-vazio-1500.png');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `#ia (real, vazio): sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }

  const ids = {};
  n = await abrir({
    real: true, usuario: 903, rota: '#ia', modulos: MODULOS,
    antes: async (pagina, t) => {
      const ha = (horas) => new Date(Date.now() - horas * HORA).toISOString();
      const etapa = 'Aguardando anuência do cliente';
      ids.novo = t.f.novo('Indicações', etapa, {
        TITLE: 'Helena R. Duarte — Revisão de veículos', COMPANY_ID: t.empresas['Revisa Mais Consultoria'], CONTACT_ID: t.f.contato({ nome: 'Helena R. Duarte', telefone: '(51) 99876-5432' }),
        DATE_CREATE: ha(3.4), ENVEM: ha(3.2), NUMERO: 'SOL-2026-0990', TESE: 'Revisão de veículos', ANURESP: 'Sem resposta',
      });
      ids.avulso = t.f.novo('Indicações', etapa, {
        TITLE: 'Caio S. Nunes — Outra', CONTACT_ID: t.f.contato({ nome: 'Caio S. Nunes' }), DATE_CREATE: ha(81), ENVEM: ha(80.5), NUMERO: 'SOL-2026-0991', TESE: 'Outra', ANURESP: 'Sem resposta', MSG1EM: ha(80), LEMBRETES: 2,
      });
      await pagina.context().route(/^https:\/\/wa\.me\//, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<title>WhatsApp</title>' }));
    },
  });
  try {
    const p = n.pagina;
    c.igual(await quantos(n, PEDIDOS), 2, '#ia (real): os pedidos do Bitrix24 que aguardam anuência aparecem');
    const novo = await pedidoDe(n, 'Helena R. Duarte').innerText(), avulso = await pedidoDe(n, 'Caio S. Nunes').innerText();
    c.ok(['SOL-2026-0990', 'Mensagem 1 não enviada · pedido há 3h', 'Mensagem 1 ainda não enviada', 'Revisa Mais Consultoria', 'Próximo passo: enviar a mensagem 1', 'Enviar mensagem 1'].every((t) => novo.includes(t)), `#ia (real): pedido novo, sem mensagem 1 (veio: ${novo.replace(/\n/g, ' / ')})`);
    c.ok(!novo.includes('Reenviar mensagem 1') && !novo.includes('Ver conversa'), '#ia (real): antes do primeiro envio o botão é "Enviar mensagem 1", e sem conversa não há "Ver conversa"');
    c.ok((await p.locator(`${PEDIDOS} .dx-ficha-n`).allInnerTexts())[0].includes('Helena R. Duarte'), '#ia (real): o pedido sem mensagem 1 vem primeiro');
    c.ok(['Aguardando anuência · 80h', '2 lembretes', 'Sem empresa parceira', 'Próximo passo: aguardar a resposta do cliente'].every((t) => avulso.includes(t)), `#ia (real): pedido sem parceira (veio: ${avulso.replace(/\n/g, ' / ')})`);
    c.ok(await pedidoDe(n, 'Caio S. Nunes').locator('[data-a="ia.avisar"]').isDisabled(), '#ia (real): sem empresa parceira, "Avisar parceira agora" fica desligado');
    c.ok(((await pedidoDe(n, 'Caio S. Nunes').locator('[data-a="ia.avisar"]').getAttribute('title')) || '').includes('não há quem avisar'), '#ia (real): o botão desligado diz o motivo');
    c.ok(await p.evaluate(() => Array.from(document.querySelectorAll('#ia-anuencias .ia-pedidos .dx-ficha')).every((f) => f.querySelector('.dx-ficha-a').getBoundingClientRect().top >= f.querySelector('.dx-ficha-t').getBoundingClientRect().bottom - 1)), '#ia (real): no pedido, os botões ficam abaixo do texto (como no cartão da página 24)');
    await imagem(n, 'ia-real-pedidos-1500.png');

    await pedidoDe(n, 'Caio S. Nunes').locator('[data-a="ia.msg1"]').click();
    await comTexto(n, '.dx-modal h2', 'Reenviar mensagem 1');
    let janela = await texto(n, '.dx-modal');
    c.ok(janela.includes('O cliente está sem telefone no cadastro'), '#ia (real): cliente sem telefone — a janela avisa');
    c.igual(await p.locator('[data-a="ia.msg1.whats"]').getAttribute('href'), 'https://wa.me/', '#ia (real): sem telefone, o link do WhatsApp abre sem destinatário');
    c.ok((await p.inputValue('#ia-msg1-texto')).includes('O seu caso chegou ao nosso escritório para uma *ação judicial*.') && janela.includes('"Outra"'), '#ia (real): sem parceira e com tese "Outra", o texto é adaptado e a janela manda conferir');
    // Outra pessoa registra um envio com a janela ainda aberta: o "Marquei como enviada" desta janela não entra em dobro.
    const deOutra = await p.evaluate(async (id) => (await fetch('/api/ia/msg1-enviada', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DX': '1' }, body: JSON.stringify({ id, envios: 3 }) })).status, ids.avulso);
    c.igual(deOutra, 200, '#ia (real): outra sessão registra o lembrete 3 do mesmo pedido');
    await p.click('[data-a="ia.msg1.enviada"]');
    await p.click('.dx-modal[role="alertdialog"] [data-dx-sim]');
    c.ok(await avisou(n, 'Outra pessoa registrou um envio'), '#ia (real): com a janela desatualizada, a tela avisa em vez de contar o envio em dobro');
    c.igual(Number(n.f.negocios.get(ids.avulso).UF_CRM_DX_LEMBRETES), 3, '#ia (real): o envio recusado não mexeu nos lembretes');
    await p.click('.dx-modal .dx-modal-x');
    await semModal(n);

    await pedidoDe(n, 'Helena R. Duarte').locator('[data-a="ia.msg1"]').click();
    c.ok(await comTexto(n, '.dx-modal h2', 'Enviar mensagem 1'), '#ia (real): "Enviar mensagem 1" abre a mensagem');
    c.ok((await p.inputValue('#ia-msg1-texto')).startsWith('Olá, Helena! Tudo bem?') && (await p.inputValue('#ia-msg1-texto')).includes('A empresa Revisa Mais Consultoria indicou o seu caso'), '#ia (real): a mensagem 1 vem com os nomes do pedido');
    c.igual(await p.locator('[data-a="ia.msg1.whats"]').getAttribute('data-fone'), '5551998765432', '#ia (real): o telefone do cliente vai para o link, com o 55');
    const [aba] = await Promise.all([p.context().waitForEvent('page', { timeout: 10000 }), p.click('[data-a="ia.msg1.whats"]')]);
    const endereco = new URL(aba.url());
    c.ok(endereco.origin === 'https://wa.me' && endereco.pathname === '/5551998765432' && (endereco.searchParams.get('text') || '').startsWith('Olá, Helena! Tudo bem?'), `#ia (real): "Abrir no WhatsApp" abre o wa.me com o número do cliente e o texto da mensagem (veio ${endereco.origin}${endereco.pathname})`);
    await aba.close();
    await p.click('[data-a="ia.msg1.enviada"]');
    await p.click('.dx-modal[role="alertdialog"] [data-dx-sim]');
    c.ok(await avisou(n, 'Mensagem 1 registrada como enviada'), '#ia (real): o primeiro envio é confirmado');
    c.ok(await comTexto(n, '#ia-anuencias', 'Aguardando anuência · 0h'), '#ia (real): o pedido passa a contar as horas desde a mensagem 1');
    const depois = await pedidoDe(n, 'Helena R. Duarte').innerText();
    c.ok(depois.includes('Reenviar mensagem 1') && depois.includes('Próximo passo: lembrete 1 às 24h'), '#ia (real): depois do envio o botão vira "Reenviar mensagem 1" e o próximo passo é o lembrete');
    const gravado = n.f.negocios.get(ids.novo).UF_CRM_DX_MSG1EM;
    c.ok(!!gravado && Math.abs(Date.parse(gravado) - Date.now()) < 120000, `#ia (real): a hora da mensagem 1 foi gravada no Bitrix24 de mentira (${gravado})`);
    c.ok(!!n.db.get("SELECT id FROM eventos WHERE caso_id = ? AND titulo = 'Mensagem 1 enviada ao cliente (envio manual)'", ids.novo), '#ia (real): o envio ficou no histórico do caso');
    c.ok(!!n.db.get("SELECT id FROM auditoria WHERE acao = 'ia.msg1' AND quem_id = '903'"), '#ia (real): o envio ficou na auditoria');
    const problemas = await n.problemas([/409/]);          // a recusa provocada acima
    c.ok(!problemas.length, `#ia (real, com pedidos): sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }

  n = await abrir({ real: true, usuario: 906, rota: '#simulacao', modulos: MODULOS, largura: 1070 });
  try {
    const tela = await texto(n, 'main#tela');
    c.ok(tela.includes('Simulação — nenhuma mensagem é enviada e nada é gravado') && tela.includes('até 5 d.u.') && tela.includes('72h'), '#simulacao (real): abre sem dados de exemplo, com os parâmetros do escritório');
    c.igual(await quantos(n, '.ia-fone'), 2, '#simulacao (real): os dois roteiros');
    c.igual(n.f.chamadas.filter((x) => /\.(add|update|delete)$/.test(x.metodo)).length, 0, '#simulacao (real): nada foi gravado no Bitrix24');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `#simulacao (real): sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

// ---------------------------------------------------------------------------------------------------------------------
// Revisão do módulo: o que a conferência com o PDF e com "olho de quem quer achar defeito" acrescentou ao roteiro —
// fidelidade fina à página 24, HTML vindo de fora, o Bitrix24 falhando no meio, clique duplo e dados vazios.
// ---------------------------------------------------------------------------------------------------------------------

// O servidor roda neste mesmo processo: cala o registro de erro dele enquanto a falha é provocada de propósito.
async function calado(fazer) {
  const original = console.error;
  console.error = () => {};
  try { return await fazer(); } finally { console.error = original; }
}
const cores = (n, seletor) => n.pagina.locator(seletor).evaluateAll((l) => l.map((e) => getComputedStyle(e).color));
const textos = (n, seletor) => n.pagina.locator(seletor).allInnerTexts().then((l) => l.map((t) => t.replace(/\s+/g, ' ').trim()));
const horasDe = (t) => t.match(/\b\d{2}:\d{2}\b/g) || [];
// Cabe numa linha só? Compara a altura do elemento com a que ele teria sem poder quebrar.
const numaLinha = (n, seletor) => n.pagina.locator(seletor).evaluateAll((l) => l.map((e) => { const como = e.getBoundingClientRect().height, antes = e.style.whiteSpace; e.style.whiteSpace = 'nowrap'; const semQuebra = e.getBoundingClientRect().height; e.style.whiteSpace = antes; return como <= semQuebra + 1; }));

// A página 24 bloco a bloco: ordem, rótulos, horários e cores do cartão "O que acontece no CRM" e do cartão do pedido.
async function fidelidade() {
  const n = await comExemplo({ persona: 901, rota: '#simulacao' });
  try {
    const p = n.pagina, A = '#ia-sim-a', B = '#ia-sim-b';
    c.igual((await textos(n, 'main#tela .dx-trilha')).join(''), 'IA Caroline / Simulação', '#simulacao (página 24): trilha "IA Caroline / Simulação"');
    c.igual((await textos(n, 'main#tela .dx-cab-sub')).join(''), 'Regra: nada é protocolado sem a anuência expressa do cliente. Sem anuência, a indicação fica Aguardando anuência do cliente.', '#simulacao (página 24): a regra sob o título, com as palavras do documento');
    c.ok((await numaLinha(n, 'main#tela .dx-cab-sub')).join() === 'true', '#simulacao (página 24): na largura do documento a regra sob o título cabe numa linha só');
    const notas = await numaLinha(n, '.ia-fone .dx-msg.de-sistema > span');
    c.ok(notas.length === 3 && notas.every(Boolean), `#simulacao (página 24): os três avisos do CRM dentro dos telefones cabem numa linha, como no documento (veio ${notas.join()})`);
    c.ok(await p.evaluate(() => ['a', 'b'].every((id) => { const f = document.querySelector(`#ia-sim-${id} .ia-fone`).getBoundingClientRect(), l = document.querySelector(`#ia-sim-${id} .ia-sim-lado`).getBoundingClientRect(); return f.right <= l.left && Math.abs(f.top - l.top) < 4 && l.width > f.width; })), '#simulacao (página 24): em cada cenário o telefone fica à esquerda e o cartão do CRM, mais largo, à direita');
    c.ok(await p.evaluate(() => document.querySelector('#ia-sim-a').getBoundingClientRect().bottom <= document.querySelector('#ia-sim-b').getBoundingClientRect().top), '#simulacao (página 24): o cenário A vem antes do cenário B');

    // Cenário A
    c.igual((await textos(n, `${A} .ia-sim-tempo .dx-tempo-q`)).join(' | '), '09:00 | 09:05 | 09:12 | 09:13 | D+1 07:00 | até 5 d.u.', '#simulacao A (página 24): os marcos da linha do tempo, na ordem do documento');
    c.igual((await textos(n, `${A} .ia-sim-tempo .dx-tempo-c b`)).join(' | '), 'Parceira envia o pedido | Status: Aguardando anuência do cliente | Anuência confirmada | Mensagens de segurança | Enviada ao advogado | Protocolo', '#simulacao A (página 24): os títulos dos marcos');
    const titulos = await cores(n, `${A} .ia-sim-tempo .dx-tempo-c b`);
    c.ok(titulos.length === 6 && new Set(titulos).size === 1, `#simulacao A (página 24): o título do marco é escuro em todos, com ou sem tom — a cor fica na caixa (veio ${[...new Set(titulos)].join(' / ')})`);
    const caixas = await p.locator(`${A} .ia-sim-tempo li .dx-tempo-c`).evaluateAll((l) => l.map((e) => getComputedStyle(e).backgroundColor));
    const branca = 'rgb(255, 255, 255)';
    c.ok(caixas.length === 6 && caixas[0] === branca && caixas[3] === branca && [1, 2, 4, 5].every((i) => caixas[i] !== branca) && caixas[2] === caixas[5] && caixas[1] !== caixas[2] && caixas[4] !== caixas[2], `#simulacao A (página 24): caixas brancas (pedido e segurança), laranja (aguardando), verdes (anuência e protocolo) e azul (advogado) (veio ${caixas.join(' / ')})`);
    c.igual((await textos(n, `${A} .dx-fatos > div`)).join(' | '), 'Parceira vê Aguardando anuência do cliente → Anuência confirmada → Com o advogado | Advogado vê Só pastas com aceite, com o print da confirmação anexado', '#simulacao A (página 24): os quadros "Parceira vê" e "Advogado vê"');
    const foneA = await texto(n, `${A} .ia-fone`);
    c.igual(horasDe(foneA).join(' '), '09:05 09:12 09:12 09:13 09:15 09:15', '#simulacao A (página 24): os horários das falas');
    c.igual(await quantos(n, `${A} .dx-msg.de-data`), 1, '#simulacao A (página 24): a conversa acontece num dia só');
    c.ok(['Em caso de qualquer dúvida, entre em contato exclusivamente pelos canais oficiais do escritório', '- Dr. André Melo – Contato: [TELEFONE]', 'Nosso escritório não solicita pagamentos inesperados por WhatsApp ou por terceiros para liberar valores judiciais.', 'Não é necessário decorar respostas ou afirmar algo que não corresponda à verdade.', 'Atenciosamente,\nEquipe Jurídica.'].every((t) => foneA.includes(t)), '#simulacao A (página 24): as mensagens 1, 2 e 3 vêm inteiras');

    // Cenário B
    c.igual((await textos(n, `${B} .ia-sim-lado .dx-cartao h2, ${B} .ia-sim-lado .dx-cartao h3`))[0], 'No CRM: pedido aguardando anuência', '#simulacao B (página 24): título do cartão');
    c.igual((await textos(n, `${B} .dx-tempo.regua .dx-tempo-q`)).join(' | '), '24h | 48h | 72h | NÃO', '#simulacao B (página 24): os marcos da régua');
    const regua = (await textos(n, `${B} .dx-tempo.regua li`)).join(' | ');
    c.ok(['Lembrete 1 ao cliente', 'Lembrete 2 ao cliente', 'Aviso à parceira para contatar o cliente', 'Parceira avisada; pedido segue pendente até ser esclarecido ou cancelado por ela'].every((t) => regua.includes(t)), '#simulacao B (página 24): os textos da régua');
    c.igual((await textos(n, `${B} .ia-sim-pedido button`)).join(' | '), 'Reenviar mensagem 1 | Avisar parceira agora', '#simulacao B (página 24): os dois botões do cartão, na ordem do documento');
    const ficha = await texto(n, `${B} .ia-sim-pedido .dx-ficha`);
    // Como DX.fmt.dataHora escreve: dd/mm no ano corrente e dd/mm/aaaa em outro ano (nos primeiros dias de janeiro a conversa
    // do exemplo começou em dezembro).
    const dia = `\\d{2}\\/\\d{2}(?:\\/(?!${await p.evaluate(() => window.DX.hoje().slice(0, 4))})\\d{4})?`;
    c.ok(/^SOL-\d{4}-0986 · João P\. Lima/.test(ficha.trim()) && new RegExp(`Mensagem 1 enviada ${dia} 10:02 · lembrete ${dia} 10:02 · cliente pediu esclarecimento`).test(ficha), `#simulacao B (página 24): a ficha do pedido (veio: ${ficha.replace(/\n/g, ' / ')})`);
    const linhas = [...await cores(n, `${B} .ia-sim-pedido .dx-ficha p`), ...await cores(n, `${B} .ia-sim-pedido .dx-ficha small`)];
    c.ok(linhas.length === 2 && linhas[0] === linhas[1] && linhas[0] === 'rgb(71, 84, 103)', `#simulacao B (página 24): as duas linhas da ficha são texto cinza; o tom fica na moldura e na etiqueta (veio ${linhas.join(' / ')})`);
    const foneB = await texto(n, `${B} .ia-fone`);
    c.igual(horasDe(foneB).join(' '), '10:02 10:02 18:40 18:41', '#simulacao B (página 24): os horários das falas');
    c.igual(await quantos(n, `${B} .dx-msg.de-data`), 2, '#simulacao B (página 24): a conversa passa de um dia para o outro');
    c.ok(!/undefined|NaN|\[object/.test(await texto(n, 'main#tela')), '#simulacao: nenhum "undefined" nem NaN na tela');
    await imagem(n, 'simulacao-901-1500.png');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `#simulacao (901): sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }

  // #ia: a conversa como na página 13 e o pedido como a ficha da página 24.
  const n2 = await comExemplo({ persona: 903, rota: '#ia' });
  try {
    const p = n2.pagina;
    c.igual((await textos(n2, '#ia-aberta .ia-botoes button')).join(' | '), 'Assumir conversa (pausa a IA) | Devolver à IA', '#ia (página 13): os dois botões da conversa, nesta ordem');
    c.ok(await p.evaluate(() => { const cx = document.querySelector('#ia-aberta .ia-botoes').getBoundingClientRect(); return Array.from(document.querySelectorAll('#ia-aberta .ia-botoes button')).every((b) => b.getBoundingClientRect().width >= cx.width - 2); }), '#ia (página 13): os dois botões ocupam a largura do cartão');
    c.ok(await p.evaluate(() => { const lado = (s) => Array.from(document.querySelectorAll(`#ia-aberta .dx-msg.${s} .dx-balao`)).map((b) => b.getBoundingClientRect()); const cx = document.querySelector('#ia-aberta .dx-conversa').getBoundingClientRect(), meio = cx.left + cx.width / 2; return lado('de-cliente').length === 2 && lado('de-ia').length === 2 && lado('de-cliente').every((r) => r.right > meio && r.left > cx.left + 40) && lado('de-ia').every((r) => r.left < cx.left + 40); }), '#ia (página 13): as falas do cliente ficam à direita e as da IA à esquerda');
    c.igual((await textos(n2, `${PEDIDOS} >> nth=0 >> .dx-ficha-a button`)).join(' | '), 'Reenviar mensagem 1 | Avisar parceira agora | Registrar resposta do cliente | Ver conversa', '#ia (página 24): os botões do pedido — os dois do documento primeiro');
    const linha = await cores(n2, `${PEDIDOS} >> nth=0 >> p`);
    c.ok(linha.length === 1 && linha[0] === 'rgb(71, 84, 103)', `#ia (página 24): a linha "Mensagem 1 enviada…" do pedido é texto cinza, como na ficha do documento (veio ${linha.join(' / ')})`);
    c.ok(!/undefined|NaN|\[object/.test(await texto(n2, 'main#tela')), '#ia: nenhum "undefined" nem NaN na tela');
  } finally { await n2.fechar(); }
}

// Nome de cliente, título, número, parceira, mensagem e comentário vêm de fora (Bitrix24, WhatsApp, Portal): HTML dentro
// deles aparece como texto, não vira elemento nem roda script, e não entra em endereço de link.
async function injecao() {
  const IMG = '<img src=x onerror=alert(1)>', SCRIPT = '"><script>alert(1)</script>';
  const ids = {};
  const n = await abrir({
    real: true, usuario: 903, rota: '#ia', modulos: MODULOS,
    antes: async (pagina, t) => {
      const ha = (horas) => new Date(Date.now() - horas * HORA).toISOString();
      ids.pedido = t.f.novo('Indicações', 'Aguardando anuência do cliente', {
        TITLE: `${SCRIPT} ${IMG}`, COMPANY_ID: t.f.empresa({ nome: `Parceira ${IMG}` }), CONTACT_ID: t.f.contato({ nome: `${IMG} ${SCRIPT}`, telefone: '(51) 99876-5432' }),
        DATE_CREATE: ha(30), ENVEM: ha(29), NUMERO: `SOL-${SCRIPT}`, TESE: 'Outra', ANURESP: 'Sem resposta', MSG1EM: ha(28), LEMBRETES: 1,
      });
      t.f.comentario(ids.pedido, `[Portal do Parceiro] ${IMG}\n${SCRIPT}`);
      ids.espera = t.db.ins('ia_conversas', { caso_id: null, ia: 'fernanda', cliente: SCRIPT, telefone: '', estado: 'aguarda_humano', aguarda_desde: ha(3), atualizado_em: ha(3) });
      t.db.ins('ia_mensagens', { conversa_id: ids.espera, de: 'cliente', texto: `${SCRIPT} javascript:alert(1)`, quando: ha(3) });
      ids.comOutra = t.db.ins('ia_conversas', { caso_id: ids.pedido, ia: 'caroline', cliente: `${IMG} ${SCRIPT}`, telefone: `5551998765432${SCRIPT}`, estado: 'humano', assumida_por_id: '901', assumida_por_nome: `Diretoria ${IMG}`, assumida_em: ha(1), atualizado_em: ha(1) });
      t.db.ins('ia_mensagens', { conversa_id: ids.comOutra, de: 'cliente', texto: `${IMG}\n${SCRIPT}\n*${IMG}*`, quando: ha(2) });
      t.db.ins('ia_mensagens', { conversa_id: ids.comOutra, de: 'ia', texto: `Resposta com *negrito ${SCRIPT}* e <b>marcação</b> <a href="javascript:alert(1)">link</a>`, quando: ha(1.5) });
      t.db.ins('ia_mensagens', { conversa_id: ids.comOutra, de: 'humano', texto: `<iframe src="javascript:alert(1)"></iframe> ${IMG}`, quando: ha(1) });
      await pagina.context().route(/^https:\/\/wa\.me\//, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<title>WhatsApp</title>' }));
    },
  });
  try {
    const p = n.pagina;
    // O que nenhum dado de fora pode criar na página: imagem, script, moldura, atributo de evento, negrito ou link de marcação digitada.
    const sujeira = () => p.evaluate(() => {
      const onde = 'main#tela, .dx-modal, #dx-avisos';
      const conta = (s) => Array.from(document.querySelectorAll(onde)).reduce((n, raiz) => n + raiz.querySelectorAll(s).length, 0);
      const marcacao = Array.from(document.querySelectorAll(onde)).reduce((n, raiz) => n + Array.from(raiz.querySelectorAll('b, a')).filter((e) => e.textContent === 'marcação' || e.textContent === 'link').length, 0);
      return conta('img[src="x"]') + conta('script') + conta('iframe') + conta('[onerror]') + conta('a[href^="javascript"]') + marcacao + (window.__xss ? 1 : 0);
    });
    const limpa = async (onde) => c.igual(await sujeira(), 0, `injeção (${onde}): nenhum elemento nasceu do texto de fora`);
    const hrefs = () => p.evaluate(() => Array.from(document.querySelectorAll('main#tela a[href], .dx-modal a[href]')).map((a) => a.getAttribute('href')));

    await limpa('#ia ao abrir');
    let tela = await texto(n, 'main#tela');
    c.ok(tela.includes(SCRIPT) && tela.includes(IMG), 'injeção: o nome com HTML aparece na tela como texto, inteiro');
    c.ok((await texto(n, FILA)).includes(SCRIPT) && (await texto(n, '#ia-aberta')).includes(`${SCRIPT} javascript:alert(1)`), 'injeção: nome do cliente na fila e mensagem na conversa aberta são texto');
    c.ok((await pedidoDe(n, 'SOL-').innerText()).includes(`SOL-${SCRIPT} · ${IMG} ${SCRIPT}`) && (await pedidoDe(n, 'SOL-').innerText()).includes(`Parceira ${IMG}`), 'injeção: número, cliente e parceira do pedido são texto');
    c.ok((await hrefs()).every((h) => /^#[a-z]/.test(h)), `injeção: os links da tela só levam a rotas do CRM (veio ${(await hrefs()).join(' ')})`);

    // A conversa que está com outra pessoa: o nome dela entra em texto, em rótulo e na dica do botão desligado.
    await clicarNaFila(n, 'Diretoria');
    c.ok(await comTexto(n, '#ia-aberta', `Com Diretoria ${IMG}`), 'injeção: quem assumiu a conversa aparece como texto');
    await limpa('conversa aberta');
    const aberta = await texto(n, '#ia-aberta');
    c.ok(aberta.includes('e <b>marcação</b> <a href="javascript:alert(1)">link</a>') && aberta.includes('<iframe src="javascript:alert(1)"></iframe>'), 'injeção: marcação digitada numa mensagem aparece como foi escrita');
    c.igual((await p.locator('#ia-aberta .dx-msg.de-ia b').allInnerTexts()).join(' | '), `negrito ${SCRIPT}`, 'injeção: só o *negrito* do WhatsApp vira negrito, com o texto de dentro ainda como texto');
    c.ok(((await p.locator('[data-a="ia.assumir"]').getAttribute('title')) || '').includes(`Diretoria ${IMG}`), 'injeção: a dica do botão desligado leva o nome como texto do atributo');
    c.igual(await p.locator('#ia-aberta .dx-cartao-acoes a').first().getAttribute('href'), `#pasta/${ids.pedido}`, 'injeção: "Abrir a pasta" continua levando só o número do caso');
    c.ok((await p.evaluate(() => location.hash)) === `#ia?conversa=${ids.comOutra}`, 'injeção: o endereço da tela só leva o número da conversa');

    // Janelas do pedido
    await pedidoDe(n, 'SOL-').locator('[data-a="ia.msg1"]').click();
    await comTexto(n, '.dx-modal h2', 'Reenviar mensagem 1');
    await limpa('janela da mensagem 1');
    c.ok((await texto(n, '.dx-modal')).includes(`SOL-${SCRIPT} · ${IMG} ${SCRIPT}`), 'injeção: a janela da mensagem 1 mostra número e cliente como texto');
    const mensagem = await p.inputValue('#ia-msg1-texto');
    c.ok(mensagem.startsWith('Olá, <img! Tudo bem?') && mensagem.includes(`A empresa Parceira ${IMG} indicou o seu caso`), 'injeção: no texto da mensagem 1 os nomes entram como texto do campo');
    c.igual([await p.locator('[data-a="ia.msg1.whats"]').getAttribute('href'), await p.locator('[data-a="ia.msg1.whats"]').getAttribute('data-fone')].join(' '), 'https://wa.me/5551998765432 5551998765432', 'injeção: o link do WhatsApp leva só os dígitos do telefone');
    const [aba] = await Promise.all([p.context().waitForEvent('page', { timeout: 10000 }), p.click('[data-a="ia.msg1.whats"]')]);
    const endereco = new URL(aba.url());
    c.ok(endereco.origin === 'https://wa.me' && endereco.pathname === '/5551998765432' && endereco.searchParams.get('text') === mensagem && [...endereco.searchParams.keys()].join() === 'text', `injeção: o texto com HTML vai codificado no endereço do wa.me, num parâmetro só (veio ${endereco.origin}${endereco.pathname} com ${[...endereco.searchParams.keys()].join()})`);
    await aba.close();
    await p.click('.dx-modal .dx-modal-x');
    await semModal(n);

    await pedidoDe(n, 'SOL-').locator('[data-a="ia.avisar"]').click();
    await comTexto(n, '.dx-modal h2', 'Avisar parceira agora');
    await limpa('janela do aviso');
    c.ok((await texto(n, '.dx-modal')).includes(`Mensagem para Parceira ${IMG}`) && (await p.inputValue('.dx-modal textarea[name="texto"]')).includes(`O cliente ${IMG} ${SCRIPT} (SOL-${SCRIPT})`), 'injeção: a janela do aviso mostra a parceira e o cliente como texto');
    c.ok((await texto(n, '.dx-modal .dx-confirma')).startsWith(`SOL-${SCRIPT} · ${IMG} ${SCRIPT}. A mensagem aparece para a parceira`), 'injeção: a frase do aviso identifica o pedido com número e cliente como texto, sem escape aparecendo (&lt; &amp;)');
    // Clique duplo no envio: um aviso só.
    const antes = n.f.comentarios.size;
    await p.evaluate(() => { const b = document.querySelector('.dx-modal button[type=submit]'); b.click(); b.click(); });
    c.ok(await avisou(n, 'Parceira avisada pelo Portal'), 'clique duplo: o aviso à parceira é confirmado');
    await semModal(n);
    c.igual(n.f.comentarios.size - antes, 1, 'clique duplo em "Enviar aviso à parceira": um comentário só chega à parceira');
    c.igual(n.db.get("SELECT COUNT(*) AS n FROM eventos WHERE caso_id = ? AND tipo = 'parceira'", ids.pedido).n, 1, 'clique duplo em "Enviar aviso à parceira": um registro só no histórico');
    c.ok([...n.f.comentarios.values()].at(-1).COMMENT.startsWith(`[Para a parceira] Olá! O cliente ${IMG} ${SCRIPT}`), 'injeção: o que foi para a parceira é o texto digitado, sem nada a mais');
    await comTexto(n, '#ia-anuencias', 'parceira avisada');
    await limpa('depois do aviso');

    await pedidoDe(n, 'SOL-').locator('[data-a="ia.resposta"]').click();
    await comTexto(n, '.dx-modal h2', 'Registrar resposta do cliente');
    await limpa('janela da resposta');
    c.ok((await texto(n, '.dx-modal')).includes(`SOL-${SCRIPT} · ${IMG} ${SCRIPT}`), 'injeção: a janela da resposta mostra número e cliente como texto');
    await p.click('.dx-modal [data-dx-nao]');
    await semModal(n);

    // Texto com HTML digitado pela equipe: gravado como está e mostrado como texto.
    await clicarNaFila(n, SCRIPT.slice(0, 12));
    await comTexto(n, '#ia-aberta', 'IA Fernanda · conversa');
    await p.click('[data-a="ia.assumir"]');
    await esperar(n, () => !!document.querySelector('form[data-f="ia.responder"]'));
    await p.fill('form[data-f="ia.responder"] textarea[name="texto"]', `Olá! ${IMG} ${SCRIPT}`);
    await p.click('form[data-f="ia.responder"] button[type=submit]');
    c.ok(await comTexto(n, '#ia-aberta .dx-msg.de-humano', `Olá! ${IMG} ${SCRIPT}`), 'injeção: a resposta digitada com HTML aparece na conversa como texto');
    await limpa('depois de responder');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `injeção: nenhum diálogo, erro de JavaScript ou violação de CSP (${problemas.join(' | ')})`);
    c.ok(!n.erros.some((e) => e.startsWith('diálogo nativo')), 'injeção: nenhum alert foi disparado');
  } finally { await n.fechar(); }
}

// O Bitrix24 falhando no meio do uso, clique duplo nos botões que gravam e pedido sem contato.
async function tropecos() {
  const ids = {};
  const n = await abrir({
    real: true, usuario: 903, rota: '#ia', modulos: MODULOS,
    antes: async (pagina, t) => {
      const ha = (horas) => new Date(Date.now() - horas * HORA).toISOString();
      const etapa = 'Aguardando anuência do cliente';
      ids.helena = t.f.novo('Indicações', etapa, {
        TITLE: 'Helena R. Duarte — Revisão de veículos', COMPANY_ID: t.empresas['Revisa Mais Consultoria'], CONTACT_ID: t.f.contato({ nome: 'Helena R. Duarte', telefone: '(51) 99876-5432' }),
        DATE_CREATE: ha(30), ENVEM: ha(29), NUMERO: 'SOL-2026-0990', TESE: 'Revisão de veículos', ANURESP: 'Sem resposta', MSG1EM: ha(28), LEMBRETES: 1,
      });
      ids.vazio = t.f.novo('Indicações', etapa, { TITLE: 'Sem contato', DATE_CREATE: ha(5), ANURESP: 'Sem resposta' });
      ids.conversa = t.db.ins('ia_conversas', { caso_id: ids.helena, ia: 'caroline', cliente: 'Helena R. Duarte', telefone: '5551998765432', estado: 'aguarda_humano', aguarda_desde: ha(2), atualizado_em: ha(2) });
      t.db.ins('ia_mensagens', { conversa_id: ids.conversa, de: 'cliente', texto: 'Quero falar com uma pessoa', quando: ha(2) });
      ids.semNome = t.db.ins('ia_conversas', { caso_id: null, ia: null, cliente: null, telefone: null, estado: 'ativa', atualizado_em: ha(4) });
    },
  });
  try {
    const p = n.pagina;
    const conta = (sql, ...a) => n.db.get(sql, ...a).n;
    const doisCliques = (seletor) => p.evaluate((s) => { const b = document.querySelector(s); b.click(); b.click(); }, seletor);

    // ----- dados vazios -----
    let tela = await texto(n, 'main#tela');
    c.ok(!/undefined|NaN|null|\[object/.test(tela), '#ia (dados vazios): nenhum "undefined", "null" nem NaN na tela');
    c.ok((await texto(n, `${FILA} >> nth=1`)).includes('Cliente sem nome') && (await texto(n, `${FILA} >> nth=1`)).includes('Sem mensagens ainda.'), '#ia (dados vazios): conversa sem nome e sem mensagem aparece como "Cliente sem nome · Sem mensagens ainda."');
    const vazio = await pedidoDe(n, 'Cliente sem nome').innerText();
    c.ok(vazio.includes('Mensagem 1 não enviada · pedido há 5h') && vazio.includes('Sem empresa parceira') && vazio.includes('Próximo passo: enviar a mensagem 1'), `#ia (dados vazios): pedido sem contato, sem parceira e sem tese (veio: ${vazio.replace(/\n/g, ' / ')})`);
    await pedidoDe(n, 'Cliente sem nome').locator('[data-a="ia.msg1"]').click();
    await comTexto(n, '.dx-modal h2', 'Enviar mensagem 1');
    c.ok(/^\S+ · Cliente sem nome$/.test((await texto(n, '.dx-modal p b')).trim()), `#ia (dados vazios): a janela da mensagem 1 identifica o pedido sem deixar o separador solto (veio "${await texto(n, '.dx-modal p b')}")`);
    c.ok((await p.inputValue('#ia-msg1-texto')).startsWith('Olá! Tudo bem?') && !/undefined|null/.test(await p.inputValue('#ia-msg1-texto')), '#ia (dados vazios): sem nome do cliente, a mensagem 1 começa com "Olá! Tudo bem?"');
    await p.click('.dx-modal .dx-modal-x');
    await semModal(n);
    await pedidoDe(n, 'Cliente sem nome').locator('[data-a="ia.resposta"]').click();
    await comTexto(n, '.dx-modal h2', 'Registrar resposta do cliente');
    c.ok(/^\S+ · Cliente sem nome$/.test((await texto(n, '.dx-modal .dx-confirma')).trim()), '#ia (dados vazios): a janela da resposta identifica o pedido como "… · Cliente sem nome"');
    await p.click('.dx-modal [data-dx-nao]');
    await semModal(n);

    // ----- clique duplo -----
    await doisCliques('[data-a="ia.assumir"]');
    c.ok(await esperar(n, () => !!document.querySelector('form[data-f="ia.responder"]')), 'clique duplo em "Assumir conversa": a conversa é assumida');
    c.igual([conta("SELECT COUNT(*) AS n FROM eventos WHERE titulo LIKE 'Conversa da IA Caroline assumida%'"), conta("SELECT COUNT(*) AS n FROM auditoria WHERE acao = 'ia.assumir'")].join(' '), '1 1', 'clique duplo em "Assumir conversa": um registro só no histórico e na auditoria');
    await p.fill('form[data-f="ia.responder"] textarea[name="texto"]', 'Olá, Helena! Já vou te atender.');
    await doisCliques('form[data-f="ia.responder"] button[type=submit]');
    c.ok(await comQuantos(n, '#ia-aberta .dx-msg.de-humano', 1), 'clique duplo em "Registrar resposta": a resposta entra na conversa uma vez');
    await esperar(n, () => document.body.dataset.pronto === '1');
    c.igual(conta("SELECT COUNT(*) AS n FROM ia_mensagens WHERE de = 'humano'"), 1, 'clique duplo em "Registrar resposta": uma mensagem só foi gravada');
    await pedidoDe(n, 'Helena R. Duarte').locator('[data-a="ia.msg1"]').click();
    await comTexto(n, '.dx-modal h2', 'Reenviar mensagem 1');
    await doisCliques('[data-a="ia.msg1.enviada"]');
    c.ok(await comQuantos(n, '.dx-modal[role="alertdialog"]', 1), 'clique duplo em "Marquei como enviada": uma confirmação só');
    await doisCliques('.dx-modal[role="alertdialog"] [data-dx-sim]');
    c.ok(await avisou(n, 'Envio registrado como lembrete 2'), 'clique duplo na confirmação: o envio é registrado');
    await semModal(n);
    await esperar(n, () => document.body.dataset.pronto === '1');
    c.igual(Number(n.f.negocios.get(ids.helena).UF_CRM_DX_LEMBRETES), 2, 'clique duplo na confirmação: o lembrete é contado uma vez só');
    c.ok(!(await p.locator('#dx-avisos .dx-aviso').allInnerTexts()).some((t) => t.includes('Outra pessoa registrou')), 'clique duplo na confirmação: a pessoa não recebe o aviso de envio em dobro');

    // ----- Bitrix24 falhando no meio -----
    await pedidoDe(n, 'Helena R. Duarte').locator('[data-a="ia.avisar"]').click();
    await comTexto(n, '.dx-modal h2', 'Avisar parceira agora');
    const digitado = 'Texto que a coordenação escreveu com cuidado para a parceira.';
    await p.fill('.dx-modal textarea[name="texto"]', digitado);
    n.f.falhar('crm.timeline.comment.add', 1);
    await calado(async () => {
      await p.click('.dx-modal button[type=submit]');
      c.ok(await esperar(n, () => { const e = document.querySelector('.dx-modal .dx-pergunta-e'); return !!e && !e.hidden && e.textContent.includes('O Bitrix24 não respondeu'); }), 'Bitrix24 fora no aviso à parceira: a janela diz que o Bitrix24 não respondeu');
    });
    c.igual(await p.inputValue('.dx-modal textarea[name="texto"]'), digitado, 'Bitrix24 fora no aviso à parceira: a janela continua aberta com o texto digitado');
    c.igual(conta("SELECT COUNT(*) AS n FROM eventos WHERE tipo = 'parceira'"), 0, 'Bitrix24 fora no aviso à parceira: nada entrou no histórico');
    c.ok(!(await p.locator('#dx-avisos .dx-aviso').allInnerTexts()).some((t) => t.includes('Parceira avisada')), 'Bitrix24 fora no aviso à parceira: a tela não diz que avisou');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await avisou(n, 'Parceira avisada pelo Portal'), 'Bitrix24 de volta: enviar de novo entrega o aviso');
    await semModal(n);
    c.igual([...n.f.comentarios.values()].filter((x) => x.COMMENT.startsWith('[Para a parceira]')).map((x) => x.COMMENT).join(' | '), `[Para a parceira] ${digitado}`, 'Bitrix24 de volta: a parceira recebeu o aviso uma vez, com o texto digitado');

    // Resposta NÃO com a mensagem para a parceira falhando: o pedido muda de etapa e a tela mostra a pendência.
    await esperar(n, () => document.body.dataset.pronto === '1');
    await p.evaluate(() => document.querySelectorAll('#dx-avisos .dx-aviso').forEach((a) => a.remove()));
    await pedidoDe(n, 'Helena R. Duarte').locator('[data-a="ia.resposta"]').click();
    await comTexto(n, '.dx-modal h2', 'Registrar resposta do cliente');
    await p.check('.dx-modal input[name="resposta"][value="nao"]');
    n.f.falhar('crm.timeline.comment.add', 9);
    await calado(async () => {
      await p.click('.dx-modal button[type=submit]');
      c.ok(await avisou(n, 'A mensagem para a parceira não foi gravada'), 'resposta NÃO com o aviso à parceira falhando: a pendência aparece na tela');
    });
    const ditos = (await p.locator('#dx-avisos .dx-aviso').allInnerTexts()).join(' | ');
    c.ok(ditos.includes('Resposta NÃO registrada: o pedido fica pendente até o cliente esclarecer.') && !/a parceira foi avisada/i.test(ditos), `resposta NÃO com o aviso à parceira falhando: a tela não diz que a parceira foi avisada (disse: ${ditos.replace(/\n×/g, '')})`);
    c.igual(n.f.negocios.get(ids.helena).STAGE_ID, n.f.etapa('Indicações', 'Cliente respondeu NÃO'), 'resposta NÃO com o aviso à parceira falhando: o pedido mudou de etapa');
    c.ok(await pedidoCom(n, 'Helena R. Duarte', ESCLARECIMENTO) && await comQuantos(n, PEDIDOS, 2), 'resposta NÃO: o pedido fica no bloco, aguardando esclarecimento');

    // A tela abrindo com o Bitrix24 fora do ar: erro claro e "Tentar de novo".
    n.f.falhar('crm.deal.list', 1);
    await calado(() => n.ir('#ia'));
    tela = await texto(n, 'main#tela');
    c.ok(tela.includes('O Bitrix24 não respondeu. Tente de novo em instantes.') && tela.includes('Tentar de novo'), `#ia com o Bitrix24 fora do ar: a tela diz o que houve e oferece "Tentar de novo" (veio: ${tela.replace(/\n+/g, ' / ').slice(0, 160)})`);
    await p.click('main#tela .dx-erro-cx button');
    c.ok(await esperar(n, () => !!document.querySelector('#ia-anuencias') && document.body.dataset.pronto === '1'), '#ia com o Bitrix24 de volta: "Tentar de novo" abre a tela');
    c.igual(await quantos(n, PEDIDOS), 2, '#ia com o Bitrix24 de volta: os pedidos pendentes aparecem');
    c.igual(await quantos(n, NAOS), 1, '#ia com o Bitrix24 de volta: o do NÃO, aguardando esclarecimento');
    const problemas = await n.problemas([/502/]);          // as falhas provocadas acima
    c.ok(!problemas.length, `tropeços: sem erro de JavaScript nem violação de CSP além das falhas provocadas: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

(async () => {
  for (const [nome, parte] of [['coordenação', coordenacao], ['diretoria', diretoria], ['advogada', advogada], ['simulação', simulacao], ['sem exemplo', semExemplo], ['fidelidade', fidelidade], ['injeção', injecao], ['tropeços', tropecos]]) {
    try { await parte(); } catch (e) { c.ok(false, `${nome}: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  }
  // Auditoria do front: no celular (390 × 844) a tela não pode rolar de lado (etiqueta, botão ou grade que passava da borda).
  try {
    const cel = await abrir({ persona: 901, rota: '#ia', modulos: MODULOS, largura: 390, altura: 844 });
    try {
      c.igual(await cel.rolagemDeLado(['#ia', '#simulacao']), [], 'celular 390 × 844: nenhuma rota da tela rola de lado');
      c.ok(cel.semErros(), 'celular 390 × 844: sem erro de JavaScript: ' + cel.erros.join(' | '));
    } finally { await cel.fechar(); }
  } catch (e) { c.ok(false, `celular: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  c.fim();
})();
