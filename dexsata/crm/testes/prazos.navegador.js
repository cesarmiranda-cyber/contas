'use strict';
// Roteiro de navegador do módulo "prazos": #prazos (Meus prazos, página 11 do layout).
// Modo de exemplo como a advogada (905), a coordenação técnica (902) e o comercial (906); e o CRM sem dados de exemplo
// (Bitrix24 de mentira), vazio, com um caso montado na hora e com mais casos ativos que o teto da lista das ferramentas.
// Cada botão, filtro, formulário, download e link da página é exercitado; o que a tela grava é conferido no banco e no
// Bitrix24 de mentira.
//   node crm/testes/prazos.navegador.js            PRAZOS_IMAGENS=/pasta guarda imagens das telas pelo caminho
const path = require('node:path');
const { abrir, conferidor } = require('./navegador');
const Demo = require('../demo');
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');
const { dx } = require('../dominio/base');

const MODULOS = ['prazos'];
const IMAGENS = process.env.PRAZOS_IMAGENS || '';
const c = conferidor();
const V = Demo.VITRINE;
const Portal = require('../../portal/bitrix');
const Falso = require('../bitrix-falso');
const MARCA = Portal.MARCA_DEXSATA;

const esperar = (n, fn, arg) => n.pagina.waitForFunction(fn, arg, { timeout: 10000 }).then(() => true, () => false);
const avisou = (n, trecho) => esperar(n, (t) => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => a.textContent.includes(t)), trecho);
const comTexto = (n, seletor, trecho) => esperar(n, ([s, t]) => { const e = document.querySelector(s); return !!e && e.innerText.includes(t); }, [seletor, trecho]);
const semModal = (n) => esperar(n, () => !document.querySelector('.dx-modal'));
const comModal = (n, titulo) => esperar(n, (t) => Array.from(document.querySelectorAll('.dx-modal h2')).some((h) => h.textContent.includes(t)), titulo);
const texto = (n, seletor) => n.pagina.locator(seletor).first().innerText().catch(() => '');
const quantos = (n, seletor) => n.pagina.locator(seletor).count();
const atributo = (n, seletor, nome) => n.pagina.locator(seletor).first().getAttribute(nome).catch(() => null);
const desligado = (n, seletor) => n.pagina.locator(seletor).first().isDisabled();
const hash = (n) => n.pagina.evaluate(() => location.hash);
const semTransbordo = (n) => n.pagina.evaluate(() => { const t = document.getElementById('tela'); return t.scrollWidth <= t.clientWidth + 1; });
const imagem = async (n, nome) => { if (IMAGENS) await n.imagem(path.join(IMAGENS, nome)); };
const api = (n, caminho) => n.pagina.evaluate((u) => window.DX.api(u), caminho);
const LINHAS = '#prazos-tabela tbody tr';
// O modal de cima (o formulário e o confirmar abrem sobre outro modal).
const cima = (n, seletor, o) => n.pagina.locator('.dx-modal').last().locator(seletor, o);
const kpi = (n, rotulo) => n.pagina.locator('.dx-kpi', { hasText: rotulo }).first().locator('.dx-kpi-v').innerText().catch(() => '');
const fechar = async (n) => { await cima(n, '.dx-modal-x').click(); return semModal(n); };
const confirmarNoModal = (n) => n.pagina.locator('.dx-modal [data-dx-sim]').click();

// A ação recarrega a tela: marca o corpo antes e espera o "pronto" que só o novo desenho devolve.
async function recarrega(n, acao) {
  await n.pagina.evaluate(() => { document.body.dataset.pronto = 'x'; });
  await acao();
  return esperar(n, () => document.body.dataset.pronto === '1');
}
// O exemplo é criado pelo servidor; guardar a instância deixa o roteiro conferir o que a tela gravou nela.
function comExemplo(opcoes) {
  const guardado = {};
  return abrir({ modulos: MODULOS, ...opcoes, montar: { demo: { criar: async (o) => Object.assign(guardado, await Demo.criar({ ...o, extensoes: MODULOS })) } } })
    .then((n) => Object.assign(n, { exemplo: guardado }));
}
const conta = (m, sql, ...args) => m.db.get(sql, ...args).n;
const etapaDe = (m, id) => { const d = m.f.negocios.get(Number(id)); return d ? (require('../../bitrix/etapas.json')['Diligências da parceira'].find((e) => e.id === d.STAGE_ID) || {}).nome : ''; };

// ---------------------------------------------------------------- advogada (905), modo de exemplo
async function advogada() {
  const n = await comExemplo({ persona: 905, rota: '#prazos', largura: 1500 });
  try {
    const p = n.pagina, m = n.exemplo;
    await p.context().route(/^https:\/\/wa\.me\//, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<title>WhatsApp</title>' }));
    // A primeira imagem é a da página como chega (para comparar com o layout); a do fim mostra o que as ações mudaram.
    await imagem(n, 'prazos-905-1500-inicio.png');
    const d = await api(n, '/api/prazos/painel');
    const hoje = d.hoje;

    // ----- topo e indicadores -----
    c.igual(await texto(n, 'main#tela h1'), 'Meus prazos — Dra. Beatriz Lopes', 'título com o nome da advogada');
    c.igual(await kpi(n, 'Prazos de hoje'), String(d.indicadores.hoje), 'indicador "Prazos de hoje"');
    c.igual(await kpi(n, 'Em atraso'), String(d.indicadores.atraso), 'indicador "Em atraso"');
    c.igual(await kpi(n, 'Esta semana'), String(d.indicadores.semana), 'indicador "Esta semana"');
    c.igual(await kpi(n, 'Cumpridos no mês'), String(d.indicadores.cumpridosMes), 'indicador "Cumpridos no mês"');
    c.igual(await kpi(n, 'Clientes aguardando você'), '2', 'indicador "Clientes aguardando você" (Ana C. Prado e Luana T. Freitas)');
    c.igual(await quantos(n, '[data-a="prazos.advogado"]'), 0, 'advogada não tem o filtro por advogado');

    // ----- alertas -----
    const alertas = await texto(n, '.prazos-alertas');
    c.ok(alertas.includes('2 clientes pediram para falar com você') && alertas.includes('Ana C. Prado') && alertas.includes('Luana T. Freitas'), 'alerta "Clientes aguardando resposta" com os dois clientes');
    c.igual(await atributo(n, '.prazos-alertas a[href="#ia"]', 'href'), '#ia', 'alerta de clientes: link "abrir a fila da IA"');
    c.ok(alertas.includes('Revisa Mais Consultoria devolveu') && alertas.includes('1 pedido de baixa'), 'alerta "Retornos das parceiras": documentos devolvidos e pedido de baixa');
    c.ok(/^#pasta\/\d+$/.test(await atributo(n, '.prazos-alertas .dx-cartao.t-azul a', 'href') || ''), 'alerta de retornos: link "abrir pasta"');
    c.ok(/^#pasta\/\d+$/.test(await atributo(n, '#prazos-retornos a[href^="#pasta/"]', 'href') || ''), 'retorno da parceira: link "abrir pasta"');
    c.ok(alertas.includes('1 peça validada') && alertas.includes('1 prazo automático'), 'alerta "Coordenador e automações"');
    await p.click('[data-a="prazos.coordenacao"]');
    c.ok(await comModal(n, 'Coordenador e automações'), '"Ver tudo" abre o modal da coordenação');
    const coord = await texto(n, '.dx-modal');
    c.ok(coord.includes('Peças revisadas pelo supervisor') && coord.includes('Prazos criados pela automação') && coord.includes('Avisos da coordenação'), 'modal da coordenação com as três partes');
    c.ok(coord.includes('Priorizar busca e apreensão'), 'modal da coordenação traz os avisos');
    c.ok(/^#prazo\/\d+$/.test(await atributo(n, '.dx-modal .dx-tempo a', 'href') || ''), 'modal da coordenação: cada prazo leva a #prazo/<id>');
    c.ok(await fechar(n), 'modal da coordenação fecha');

    // ----- novas pastas: "Conferir pasta" dá ciência (no histórico) e abre a conferência -----
    c.igual(await quantos(n, '#prazos-pastas .dx-ficha'), 2, 'duas pastas novas (Otávio B. Ramos e Carla M. Ribeiro)');
    c.igual(await texto(n, '#prazos-pastas .dx-cartao-acoes'), '2 aguardando aceite', 'chip "2 aguardando aceite"');
    const pastas = await p.locator('#prazos-pastas .dx-ficha [data-a="prazos.pasta"]').evaluateAll((l) => l.map((b) => [b.textContent.trim(), Number(b.dataset.id), b.dataset.ciencia || '']));
    c.igual(pastas.map((x) => x[1]).sort((a, b) => a - b), [V.casoConferenciaId, V.casoUrgenteId].sort((a, b) => a - b), '"Conferir pasta" em cada pasta nova');
    c.ok(pastas.every((x) => x[0] === 'Conferir pasta' && x[2] === '1'), 'botões "Conferir pasta", ainda sem a ciência da advogada');
    c.ok((await texto(n, '#prazos-pastas')).includes('Urgente'), 'pasta urgente marcada');
    const cienciasDaPasta = (id) => conta(m, "SELECT COUNT(*) AS n FROM eventos WHERE caso_id = ? AND titulo = 'Ciência da pasta distribuída' AND quem_id = '905'", id);
    c.igual(cienciasDaPasta(V.casoConferenciaId), 0, 'a pasta ainda não tem a ciência da advogada');
    const conferir = () => p.locator(`#prazos-pastas [data-a="prazos.pasta"][data-id="${V.casoConferenciaId}"]`);
    await conferir().click();
    c.ok(await esperar(n, (id) => location.hash === `#pasta/${id}/conferir`, V.casoConferenciaId), '"Conferir pasta" leva à conferência da pasta (#pasta/<id>/conferir)');
    c.igual(cienciasDaPasta(V.casoConferenciaId), 1, '"Conferir pasta" registra a ciência no histórico do caso');
    c.igual(conta(m, "SELECT COUNT(*) AS n FROM auditoria WHERE acao = 'prazos.pasta-ciencia' AND alvo = ?", `caso:${V.casoConferenciaId}`), 1, 'a ciência da pasta fica na auditoria');
    await n.ir('#prazos');
    c.igual((await conferir().getAttribute('data-ciencia')) || '', '', 'depois da ciência o botão não pede outra');
    c.ok((await texto(n, '#prazos-pastas')).includes('ciência hoje'), 'a ficha da pasta mostra "ciência hoje"');
    await conferir().dblclick();
    c.ok(await esperar(n, (id) => location.hash === `#pasta/${id}/conferir`, V.casoConferenciaId), 'de novo (clique duplo): abre a conferência');
    c.igual(cienciasDaPasta(V.casoConferenciaId), 1, 'abrir de novo não grava outra ciência');
    await n.ir('#prazos');

    // ----- tabela por prioridade e períodos -----
    c.igual(await texto(n, '#prazos-tabela h2'), 'Prazos de hoje · por prioridade', 'título da tabela');
    c.igual(await quantos(n, LINHAS), d.prazos.length, 'uma linha por prazo de hoje');
    const primeira = await texto(n, `${LINHAS} >> nth=0`);
    c.ok(primeira.includes('P1') && primeira.includes('Réplica') && primeira.includes('Ana C. Prado'), 'primeira linha: P1 · Réplica · Ana C. Prado');
    c.ok((await texto(n, '#prazos-tabela tbody')).includes('[DIAS] úteis'), 'prazo automático mostra o colchete [DIAS] sem o parâmetro definido');
    c.ok((await texto(n, '#prazos-tabela tbody')).includes('Com o supervisor'), 'prazo com o supervisor marcado');
    for (const [id, titulo] of [['semana', 'Prazos da semana · por prioridade'], ['mes', 'Prazos do mês · por prioridade']]) {
      c.ok(await recarrega(n, () => p.click(`[data-a="prazos.periodo"][data-id="${id}"]`)), `pílula "${id}" recarrega a lista`);
      c.igual(await texto(n, '#prazos-tabela h2'), titulo, `pílula "${id}": título`);
      c.ok((await hash(n)).includes(`periodo=${id}`), `pílula "${id}": o filtro fica no endereço`);
      c.igual(await atributo(n, `[data-a="prazos.periodo"][data-id="${id}"]`, 'aria-pressed'), 'true', `pílula "${id}" marcada`);
      const esperado = (await api(n, `/api/prazos/painel?periodo=${id}`)).prazos.length;
      c.igual(await quantos(n, LINHAS), esperado, `pílula "${id}": ${esperado} prazos`);
    }
    c.ok(await recarrega(n, () => p.click('[data-a="prazos.periodo"][data-id="hoje"]')), 'pílula "Hoje" volta');
    c.igual(await hash(n), '#prazos', 'sem filtro o endereço fica limpo');

    // ----- próximos dias -----
    c.igual(await quantos(n, '[data-a="prazos.dia"].prazos-dia'), d.proximos.length, 'um botão por dia em "Próximos dias"');
    const outro = d.proximos.find((x) => x.dia !== hoje && x.total > 0);
    c.ok(await recarrega(n, () => p.click(`.prazos-dia[data-dia="${outro.dia}"]`)), 'clicar num dia recarrega a lista');
    c.igual(await quantos(n, LINHAS), outro.total, `o dia ${outro.dia} lista os ${outro.total} prazos dele`);
    c.igual(await atributo(n, `.prazos-dia[data-dia="${outro.dia}"]`, 'aria-pressed'), 'true', 'o dia escolhido fica marcado');
    c.ok((await texto(n, '#prazos-tabela h2')).startsWith('Prazos de '), 'título da tabela diz o dia');
    c.ok(await recarrega(n, () => p.click(`.prazos-dia[data-dia="${hoje}"]`)), 'clicar em hoje volta');
    c.igual(await quantos(n, LINHAS), d.prazos.length, 'de volta aos prazos de hoje');

    // ----- semana da agenda -----
    c.ok(await recarrega(n, () => p.selectOption('[data-a="prazos.semana"]', '1')), 'seletor de semana recarrega');
    const prox = await api(n, '/api/prazos/painel?semana=1');
    c.ok((await hash(n)).includes('semana=1'), 'a semana escolhida fica no endereço');
    c.ok((await texto(n, '#prazos-agenda h2')).includes(`${Number(prox.semana.de.slice(8))} `), 'a agenda mostra a próxima semana');
    c.ok(await recarrega(n, () => p.selectOption('[data-a="prazos.semana"]', '0')), 'volta para a semana atual');
    c.ok((await texto(n, '#prazos-agenda h2')).includes(`semana de ${Number(d.semana.de.slice(8))}`), 'agenda da semana atual');

    // ----- exportar -----
    const csv = await n.baixar(() => p.click('[data-a="prazos.exportar"]'));
    c.igual(csv.nome, `prazos-beatriz-lopes-${hoje}.csv`, 'nome do arquivo exportado');
    const linhasCsv = csv.bytes.toString('utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
    c.ok(linhasCsv[0].includes('Prioridade') && linhasCsv[0].includes('Prazo fatal') && linhasCsv[0].includes('Situação'), 'cabeçalho do Excel');
    c.igual(linhasCsv.length - 1, d.prazos.length, 'uma linha por prazo listado');
    c.ok(await avisou(n, `${d.prazos.length} prazos exportados`), 'aviso de exportação');

    // ----- abrir um prazo: ciência e #prazo/<id> -----
    const semCiencia = d.prazos.find((x) => x.daCiencia), jaCiente = d.prazos.find((x) => !x.daCiencia);
    const cienciaDe = (id) => m.db.get('SELECT ciencia_em FROM prazos WHERE id = ?', id).ciencia_em;
    c.ok(!!semCiencia && cienciaDe(semCiencia.id) === null, 'há prazo de hoje ainda sem a ciência da advogada');
    await p.locator(`${LINHAS} button[data-a="prazos.abrir"][data-id="${semCiencia.id}"]`).click();
    c.ok(await esperar(n, (id) => location.hash === `#prazo/${id}`, semCiencia.id), '"Abrir" leva a #prazo/<id>');
    c.ok(!!cienciaDe(semCiencia.id), '"Abrir" registra a ciência da advogada');
    c.igual(conta(m, "SELECT COUNT(*) AS n FROM eventos WHERE prazo_id = ? AND titulo = 'Ciência do prazo'", semCiencia.id), 1, 'a ciência fica no histórico do caso');
    await n.ir('#prazos');
    const cienciaAntes = cienciaDe(jaCiente.id);
    await p.locator(LINHAS).filter({ has: p.locator(`button[data-id="${jaCiente.id}"]`) }).locator('td').nth(2).click();
    c.ok(await esperar(n, (id) => location.hash === `#prazo/${id}`, jaCiente.id), 'clicar na linha também abre o prazo');
    c.igual(cienciaDe(jaCiente.id), cienciaAntes, 'o prazo que já tinha ciência continua com a mesma');
    await n.ir('#prazos');

    // ----- retornos das parceiras: ciência, download, responder, recusar -----
    const jose = p.locator('#prazos-retornos .dx-ficha', { hasText: 'José P. Lima' });
    await jose.locator('[data-a="prazos.retorno"]').click();
    c.ok(await comModal(n, 'José P. Lima'), '"Abrir e dar ciência" abre o retorno');
    c.ok(await avisou(n, 'Ciência registrada no histórico do caso'), 'aviso da ciência do retorno');
    c.ok(conta(m, "SELECT COUNT(*) AS n FROM eventos WHERE caso_id = ? AND titulo = 'Ciência do retorno da parceira'", V.casoRetornoId) === 1, 'ciência gravada no histórico do caso');
    const modal = await texto(n, '.dx-modal');
    c.ok(modal.includes('O que foi pedido') && modal.includes('Conversa com a parceira') && modal.includes('Aguardando a sua validação'), 'retorno mostra pedido, entregues e conversa');
    c.igual(await quantos(n, '.dx-modal [data-a="prazos.dil.arquivo"]'), 2, 'os dois documentos entregues têm "Baixar"');
    const doc = await n.baixar(() => p.locator('.dx-modal [data-a="prazos.dil.arquivo"]').first().click());
    c.ok(doc.bytes.subarray(0, 5).toString('latin1') === '%PDF-' && /\.pdf$/.test(doc.nome), `documento entregue baixa (${doc.nome})`);
    for (const b of ['prazos.dil.responder', 'prazos.dil.recusar', 'prazos.dil.validar']) c.ok(!(await desligado(n, `.dx-modal [data-a="${b}"]`)), `botão ${b} ligado no retorno a validar`);
    c.ok(await desligado(n, '.dx-modal [data-a="prazos.dil.prorrogar"]'), '"Prorrogar" desligado no retorno a validar (só com a parceira)');
    await p.click('.dx-modal [data-a="prazos.dil.responder"]');
    c.ok(await comModal(n, 'Responder à parceira'), '"Responder" pede a mensagem');
    await cima(n, '[name="texto"]').fill('Recebido. Confiram a data do extrato, por favor.');
    c.ok(await recarrega(n, () => cima(n, 'button[type=submit]').click()), 'responder recarrega a tela');
    c.ok(await avisou(n, 'Mensagem enviada à parceira'), 'aviso de mensagem enviada');
    c.ok([...m.f.comentarios.values()].some((k) => Number(k.ENTITY_ID) === V.diligenciaEntregueId && k.COMMENT === `${MARCA} Recebido. Confiram a data do extrato, por favor.`), 'mensagem gravada na diligência com a marca do escritório');
    const joseDeNovo = p.locator('#prazos-retornos .dx-ficha', { hasText: 'José P. Lima' });
    c.igual((await joseDeNovo.locator('[data-a="prazos.retorno"]').innerText()).trim(), 'Abrir', 'depois da ciência o botão vira "Abrir"');
    await joseDeNovo.locator('[data-a="prazos.retorno"]').click();
    await comModal(n, 'José P. Lima');
    await p.click('.dx-modal [data-a="prazos.dil.recusar"]');
    c.ok(await comModal(n, 'Recusar com orientação'), '"Recusar com orientação" pede a orientação');
    await cima(n, '[name="orientacao"]').fill('O extrato veio cortado: enviem o PDF completo dos últimos 3 meses.');
    c.ok(await recarrega(n, () => cima(n, 'button[type=submit]').click()), 'recusar recarrega a tela');
    c.ok(await avisou(n, 'Devolvido à parceira'), 'aviso de devolução à parceira');
    c.igual(etapaDe(m, V.diligenciaEntregueId), 'Em andamento', 'recusa devolve o prazo para a parceira');

    // ----- pedido de baixa: validar com confirmação -----
    await p.locator('#prazos-retornos .dx-ficha', { hasText: 'Pedido de baixa' }).locator('[data-a="prazos.retorno"]').click();
    c.ok(await comModal(n, 'Maria A. Souza'), 'o pedido de baixa abre');
    c.ok((await texto(n, '.dx-modal')).includes('Pedido de baixa'), 'modal mostra o pedido de baixa e as tentativas');
    await p.click('.dx-modal [data-a="prazos.dil.validar"]');
    c.ok(await comModal(n, 'Confirmar'), '"Validar a baixa" pede confirmação');
    c.ok(await recarrega(n, () => confirmarNoModal(n)), 'validar recarrega a tela');
    c.ok(await avisou(n, 'Validado'), 'aviso da validação');
    c.igual(etapaDe(m, V.diligenciaId), 'Baixado a pedido, com termo de risco', 'baixa validada no Bitrix24');

    // ----- com a parceira: prorrogar -----
    const atual = await api(n, '/api/prazos/painel');
    const alvo = atual.comParceira.find((x) => x.fatal && x.fatal > x.vence);
    c.ok(!!alvo, 'há prazo com a parceira que pode ser prorrogado');
    if (alvo) {
      await p.locator(`#prazos-parceira .dx-ficha[data-a="prazos.retorno"][data-id="${alvo.id}"]`).click();
      c.ok(await comModal(n, alvo.cliente), 'o prazo com a parceira abre no modal');
      c.ok(!(await desligado(n, '.dx-modal [data-a="prazos.dil.prorrogar"]')) && await desligado(n, '.dx-modal [data-a="prazos.dil.validar"]'), 'com a parceira: "Prorrogar" ligado e "Validar" desligado');
      await p.click('.dx-modal [data-a="prazos.dil.prorrogar"]');
      c.ok(await comModal(n, 'Prorrogar o prazo da parceira'), '"Prorrogar" pede o novo vencimento');
      await cima(n, '[name="vence"]').fill(alvo.fatal);
      await cima(n, '[name="resposta"]').fill('Prorrogado até o prazo fatal.');
      c.ok(await recarrega(n, () => cima(n, 'button[type=submit]').click()), 'prorrogar recarrega a tela');
      c.ok(await avisou(n, 'Novo vencimento'), 'aviso do novo vencimento');
      c.ok(String(m.f.negocios.get(alvo.id)[dx('VENCE')]).startsWith(alvo.fatal), 'novo vencimento gravado no Bitrix24');
    }

    // ----- novo prazo para a parceira -----
    const vence = R.somaUteis(hoje, 3);
    await p.click('[data-a="prazos.diligencia.nova"]');
    c.ok(await comModal(n, 'Novo prazo para parceira'), '"Novo prazo para parceira" abre o formulário');
    const caso = await cima(n, 'select[name="casoId"] option:not([value=""])').first().getAttribute('value');
    await cima(n, 'select[name="casoId"]').selectOption(caso);
    await cima(n, '[name="titulo"]').fill('Comprovante de residência');
    await cima(n, '[name="pedido"]').fill('Enviar o comprovante de residência atualizado do cliente.');
    await cima(n, '[name="itens"]').fill('Comprovante de residência\nRG do cliente');
    await cima(n, '[name="vence"]').fill(vence);
    c.ok(await recarrega(n, () => cima(n, 'button[type=submit]').click()), 'criar o prazo da parceira recarrega a tela');
    c.ok(await avisou(n, 'Prazo criado'), 'aviso do prazo criado');
    const criada = [...m.f.negocios.values()].find((x) => x.TITLE === 'Comprovante de residência');
    c.ok(!!criada && Number(criada[dx('CASO')]) === Number(caso) && etapaDe(m, criada.ID) === 'Novo · dar ciência', 'diligência criada no funil da parceira, ligada ao caso');
    c.ok((await texto(n, '#prazos-parceira')).includes('Comprovante de residência'), 'o novo prazo aparece em "Com a parceira"');

    // ----- agenda: + compromisso, apagar, sincronizar -----
    const legenda = await texto(n, '.prazos-legenda');
    c.ok(['Prazos', 'Audiências', 'Parceiras', 'Compromissos'].every((t) => legenda.includes(t)), 'legenda da agenda');
    await p.click('[data-a="prazos.compromisso"]');
    c.ok(await comModal(n, 'Novo compromisso'), '"+ Compromisso" abre o formulário');
    await cima(n, '[name="titulo"]').fill('Ligar para o perito');
    await cima(n, '[name="hora"]').fill('17:30');
    await cima(n, 'label.dx-opcao', { hasText: 'Reunião' }).click();
    await cima(n, '[name="detalhe"]').fill('Combinar a perícia contábil');
    c.ok(await recarrega(n, () => cima(n, 'button[type=submit]').click()), 'incluir compromisso recarrega a tela');
    c.ok(await avisou(n, 'Compromisso incluído'), 'aviso do compromisso incluído');
    const marcado = m.db.get("SELECT * FROM agenda WHERE titulo = 'Ligar para o perito'");
    c.ok(!!marcado && marcado.usuario_id === '905' && marcado.data === hoje && marcado.hora === '17:30' && marcado.tipo === 'reuniao', 'compromisso gravado na agenda da advogada');
    const item = p.locator('#prazos-agenda .prazos-coluna.hoje .prazos-item', { hasText: 'Ligar para o perito' });
    c.ok((await item.innerText()).includes('17h30'), 'o compromisso aparece na coluna de hoje com a hora');
    await item.locator('[data-a="prazos.compromisso.apagar"]').click();
    c.ok(await comModal(n, 'Confirmar'), 'apagar pede confirmação');
    c.ok(await recarrega(n, () => confirmarNoModal(n)), 'apagar recarrega a tela');
    c.ok(await avisou(n, 'Compromisso apagado'), 'aviso do compromisso apagado');
    c.igual(conta(m, "SELECT COUNT(*) AS n FROM agenda WHERE titulo = 'Ligar para o perito'"), 0, 'compromisso apagado do banco');
    c.ok(/^#prazo\/\d+$/.test(await atributo(n, '#prazos-agenda a.prazos-item.prazos-tom-prazo', 'href') || ''), 'prazo na agenda leva a #prazo/<id>');
    c.ok(await quantos(n, '#prazos-agenda .prazos-item.prazos-tom-audiencia') > 0, 'audiência na agenda da semana');
    const noCaso = d.agenda.dias.flatMap((x) => x.itens).find((i) => i.agendaId && i.casoId);
    c.ok(!!noCaso, 'exemplo: a agenda tem um compromisso marcado num caso');
    if (noCaso) {
      const alvo = p.locator('#prazos-agenda .prazos-item', { hasText: noCaso.titulo }).first();
      c.ok(new RegExp(`^#(pasta|trabalhista)/${noCaso.casoId}$`).test(await alvo.locator('b a').getAttribute('href') || ''), 'compromisso marcado num caso: o título leva à pasta');
      c.igual(await alvo.locator('[data-a="prazos.compromisso.apagar"]').count(), 1, 'compromisso marcado num caso: a lixeira continua ao lado');
    }
    const mais = p.locator('#prazos-agenda button[data-a="prazos.dia"]').first();
    c.ok(await mais.count() > 0, 'dia cheio na agenda tem o botão "+ N prazos"');
    if (await mais.count()) {
      const dia = await mais.getAttribute('data-dia');
      c.ok(await recarrega(n, () => mais.click()), '"+ N prazos" na agenda recarrega a lista');
      c.igual(await quantos(n, LINHAS), d.proximos.find((x) => x.dia === dia).total, '"+ N prazos" lista todos os prazos daquele dia');
      if (dia !== hoje) await recarrega(n, () => p.click(`.prazos-dia[data-dia="${hoje}"]`));
    }
    const parceiraNaAgenda = p.locator('#prazos-agenda button.prazos-item.prazos-tom-parceira').first();
    if (await parceiraNaAgenda.count()) {
      await parceiraNaAgenda.click();
      c.ok(await comModal(n, ''), 'vencimento da parceira na agenda abre o prazo dela');
      await fechar(n);
    }
    await p.click('[data-a="prazos.sincronizar"]');
    c.ok(await comModal(n, 'Sincronizar com Google/Outlook'), '"Sincronizar com Google/Outlook" abre a explicação');
    const sinc = await texto(n, '.dx-modal');
    c.ok(sinc.includes('não conectado') && sinc.includes('Agenda do Google/Outlook'), 'sincronização: diz que a agenda não está conectada');
    const ics = await n.baixar(() => p.click('.dx-modal [data-a="prazos.ics"]'));
    const calendario = ics.bytes.toString('utf8');
    c.igual(ics.nome, `agenda-dexsata-${hoje}.ics`, 'nome do arquivo .ics');
    c.ok(calendario.startsWith('BEGIN:VCALENDAR\r\n') && calendario.endsWith('END:VCALENDAR\r\n') && calendario.includes('BEGIN:VEVENT'), 'arquivo .ics válido, com eventos');
    c.ok(await fechar(n), 'modal da sincronização fecha');

    // ----- consultas ao supervisor -----
    const consultasAntes = conta(m, 'SELECT COUNT(*) AS n FROM consultas');
    const prazoDaConsulta = await p.locator('form[data-f="prazos.consulta"] select[name="prazoId"] option:not([value=""])').first().getAttribute('value');
    await p.selectOption('form[data-f="prazos.consulta"] select[name="prazoId"]', prazoDaConsulta);
    await p.fill('form[data-f="prazos.consulta"] textarea[name="texto"]', '@Carlos Mendes posso pedir a perícia contábil já na réplica?');
    c.ok(await recarrega(n, () => p.click('form[data-f="prazos.consulta"] button[type=submit]')), 'enviar a consulta recarrega a tela');
    c.ok(await avisou(n, 'Consulta enviada ao supervisor'), 'aviso da consulta enviada');
    c.igual(conta(m, 'SELECT COUNT(*) AS n FROM consultas'), consultasAntes + 1, 'consulta gravada');
    c.ok((await texto(n, '#prazos-consultas')).includes('posso pedir a perícia contábil'), 'a consulta aparece na lista');
    const msgsAntes = conta(m, 'SELECT COUNT(*) AS n FROM consulta_msgs WHERE consulta_id = ?', V.consultaId);
    const caixa = p.locator(`.prazos-consulta[data-consulta="${V.consultaId}"]`);
    await caixa.locator('summary').click();
    await caixa.locator('textarea[name="texto"]').fill('Complemento: a sentença é de 02/12.');
    c.ok(await recarrega(n, () => caixa.locator('button[type=submit]').click()), 'complementar a consulta recarrega a tela');
    c.ok(await avisou(n, 'Mensagem enviada'), 'aviso da mensagem na consulta');
    c.igual(conta(m, 'SELECT COUNT(*) AS n FROM consulta_msgs WHERE consulta_id = ?', V.consultaId), msgsAntes + 1, 'mensagem gravada na consulta');

    // ----- ferramentas -----
    c.igual(await quantos(n, '#prazos-ferramentas .dx-ficha'), 8, 'as oito ferramentas do advogado');
    await p.click('#prazos-ferramentas [data-a="prazos.minuta"]');
    c.ok(await comModal(n, 'Minuta com IA'), '"Minuta com IA" abre');
    c.ok((await texto(n, '.dx-modal')).includes('não conectado'), 'minuta com IA: não conectado, com o que falta');
    c.igual(await atributo(n, '.dx-modal a[href="#acervo/modelos"]', 'href'), '#acervo/modelos', 'minuta com IA: alternativa "Abrir os modelos de petição"');
    await fechar(n);
    c.igual(await atributo(n, '#prazos-ferramentas a.dx-ficha', 'href'), '#acervo/modelos', '"Modelos de petição" leva ao acervo de modelos');
    c.igual(await atributo(n, '#prazos-ferramentas a.dx-ficha >> nth=1', 'href'), '#acervo/jurisprudencias', '"Banco de teses" leva às jurisprudências do acervo');

    await p.click('#prazos-ferramentas [data-a="prazos.calculadora"]');
    c.ok(await comModal(n, 'Calculadora de prazos'), '"Calculadora de prazos" abre');
    await p.fill('.dx-modal [name="inicio"]', '2026-12-18');
    await p.fill('.dx-modal [name="dias"]', '5');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await comTexto(n, '.prazos-calc-r', '27 de janeiro de 2027'), 'calculadora: 5 dias úteis a partir de 18/12/2026 vencem em 27/01/2027, depois do recesso');
    c.ok((await texto(n, '.prazos-calc-r')).includes('foi descontado'), 'calculadora: avisa que o recesso foi descontado');
    await p.locator('.dx-modal label.dx-opcao', { hasText: 'corre no recesso' }).click();
    await p.click('.dx-modal button[type=submit]');
    c.ok(await comTexto(n, '.prazos-calc-r', '28 de dezembro de 2026'), 'calculadora: causa que corre no recesso vence em 28/12/2026');
    c.ok((await texto(n, '.prazos-calc-r')).includes('Feriados no caminho: 25/12'), 'calculadora: mostra o feriado no caminho');
    await p.locator('.dx-modal label.dx-opcao', { hasText: 'Dias corridos' }).click();
    await p.fill('.dx-modal [name="dias"]', '2');
    await p.fill('.dx-modal [name="inicio"]', '2026-12-17');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await comTexto(n, '.prazos-calc-r', '21 de dezembro de 2026'), 'calculadora: dias corridos que terminam no sábado vão para segunda');
    await fechar(n);

    await p.click('#prazos-ferramentas [data-a="prazos.checklist"]');
    c.ok(await comModal(n, 'Checklist de protocolo'), '"Checklist de protocolo" abre');
    const caixas = p.locator('.dx-modal .prazos-checklist input[type=checkbox]');
    c.igual(await caixas.count(), 10, 'checklist com 10 itens');
    await caixas.nth(0).check();
    c.ok(await comTexto(n, '.prazos-check-conta', '1 de 10 conferidos'), 'marcar um item conta 1 de 10');
    for (let i = 1; i < 10; i++) await caixas.nth(i).check();
    c.ok(await comTexto(n, '.prazos-check-conta', 'Tudo conferido'), 'tudo marcado: "pode protocolar"');
    await p.click('.dx-modal [data-a="prazos.checklist.limpar"]');
    c.ok(await comTexto(n, '.prazos-check-conta', '0 de 10 conferidos'), '"Limpar marcações" zera');
    await fechar(n);

    await p.click('#prazos-ferramentas [data-a="prazos.delegar"]');
    c.ok(await comModal(n, 'Delegar ao assistente'), '"Delegar ao assistente" abre');
    const andre = await cima(n, 'select[name="responsavelId"] option', { hasText: 'André Melo' }).getAttribute('value');
    await cima(n, 'select[name="responsavelId"]').selectOption(andre);
    await cima(n, '[name="titulo"]').fill('Juntar o comprovante de custas');
    await cima(n, '[name="descricao"]').fill('Guia paga ontem, está na pasta.');
    await cima(n, '[name="prazo"]').fill(vence);
    await cima(n, 'button[type=submit]').click();
    c.ok(await avisou(n, 'Tarefa criada no Bitrix24 para Dr. André Melo'), 'aviso da tarefa criada');
    const tarefa = [...m.f.tarefas.values()].find((x) => x.title === 'Juntar o comprovante de custas');
    c.ok(!!tarefa && tarefa.responsibleId === String(andre) && String(tarefa.deadline).startsWith(vence), 'tarefa criada no Bitrix24 para o colaborador, com prazo');
    c.ok(await semModal(n), 'o formulário da tarefa fecha');

    await p.click('#prazos-ferramentas [data-a="prazos.anotacoes"]');
    c.ok(await comModal(n, 'Anotações do caso'), '"Anotações do caso" abre');
    const casoNota = await p.locator('.dx-modal select[name="caso"] option:not([value=""])').first().getAttribute('value');
    await p.selectOption('.dx-modal select[name="caso"]', casoNota);
    c.ok(await esperar(n, () => !!document.querySelector('.dx-modal form[data-f="prazos.anotacao"]')), 'escolher o caso mostra as notas e o formulário');
    await p.fill('.dx-modal [name="texto"]', 'Cliente prefere contato à tarde.');
    await p.click('.dx-modal form[data-f="prazos.anotacao"] button[type=submit]');
    c.ok(await avisou(n, 'Anotação salva'), 'aviso da anotação salva');
    c.ok(await comTexto(n, '.dx-modal .prazos-notas', 'Cliente prefere contato à tarde.'), 'a anotação aparece na lista do caso');
    c.ok(!!m.db.get("SELECT id FROM eventos WHERE caso_id = ? AND tipo = 'anotacao' AND texto = 'Cliente prefere contato à tarde.'", Number(casoNota)), 'anotação gravada no histórico do caso');
    await fechar(n);

    await p.click('#prazos-ferramentas [data-a="prazos.falar"]');
    c.ok(await comModal(n, 'Falar com o cliente'), '"Falar com o cliente" abre');
    c.ok((await texto(n, '.dx-modal')).includes('não conectado') && (await texto(n, '.dx-modal')).includes('não fica registrada'), 'falar com o cliente: WhatsApp não conectado e conversa não registrada');
    const casoFala = await p.locator('.dx-modal select[name="caso"] option:not([value=""])').first().getAttribute('value');
    await p.selectOption('.dx-modal select[name="caso"]', casoFala);
    c.ok(await esperar(n, () => !!document.querySelector('.dx-modal .prazos-wa a[href^="https://wa.me/"]')), 'escolher o caso mostra o link do WhatsApp');
    const wa = p.locator('.dx-modal .prazos-wa a[href^="https://wa.me/"]');
    c.igual(await wa.getAttribute('target'), '_blank', 'WhatsApp abre em outra aba');
    c.ok(((await wa.getAttribute('rel')) || '').includes('noopener'), 'link do WhatsApp com rel="noopener"');
    c.ok((await texto(n, '.dx-modal .prazos-wa')).includes('Telefone'), 'mostra o telefone do cliente');
    const [aba] = await Promise.all([p.context().waitForEvent('page'), wa.click()]);
    await aba.waitForLoadState().catch(() => {});
    c.ok(aba.url().startsWith('https://wa.me/'), 'o link abre o WhatsApp Web');
    await aba.close();
    c.ok(/^#pasta\/\d+$/.test(await atributo(n, '.dx-modal .prazos-wa a.dx-bt[href^="#pasta"]', 'href') || ''), '"Abrir a pasta" leva à pasta do caso');
    await fechar(n);

    // ----- larguras -----
    await imagem(n, 'prazos-905-1500-fim.png');
    c.ok(await semTransbordo(n), 'nada transborda na largura de 1500');
    await n.largura(1070);
    c.ok(await semTransbordo(n), 'nada transborda na largura de 1070');
    c.ok(await p.locator('#prazos-tabela th', { hasText: 'Ações' }).isVisible(), 'a coluna "Ações" aparece em 1070');
    await imagem(n, 'prazos-905-1070-fim.png');
    await n.largura(820);
    c.ok(await semTransbordo(n), 'nada transborda na largura de 820');
    await imagem(n, 'prazos-905-820-fim.png');
    c.igual(await n.problemas(), [], 'advogada: sem erro de JavaScript nem violação de CSP');
  } finally { await n.fechar(); }
}

// ---------------------------------------------------------------- coordenação técnica (902): todos, filtro e supervisor
async function coordenacaoTecnica() {
  const n = await comExemplo({ persona: 902, rota: '#prazos' });
  try {
    const p = n.pagina, m = n.exemplo;
    c.igual(await texto(n, 'main#tela h1'), 'Meus prazos — todos os advogados', 'coordenação: título com todos os advogados');
    c.igual(await quantos(n, '#prazos-tabela th:has-text("Advogado")'), 1, 'coordenação: coluna "Advogado" na tabela');
    const opcoes = await p.locator('[data-a="prazos.advogado"] option').allInnerTexts();
    c.ok(opcoes[0] === 'Todos os advogados' && opcoes.includes('Dra. Beatriz Lopes'), 'coordenação: filtro por advogado');
    const csvTodos = await n.baixar(() => p.click('[data-a="prazos.exportar"]'));
    c.ok(/^prazos-equipe-\d{4}-\d{2}-\d{2}\.csv$/.test(csvTodos.nome) && csvTodos.bytes.toString('utf8').split(/\r?\n/)[0].includes('Advogado'), 'coordenação: o Excel da equipe tem a coluna do advogado');

    c.ok(await recarrega(n, () => p.selectOption('[data-a="prazos.advogado"]', '905')), 'escolher a advogada recarrega');
    c.ok((await hash(n)).includes('advogado=905'), 'o advogado escolhido fica no endereço');
    c.igual(await texto(n, 'main#tela h1'), 'Meus prazos — Dra. Beatriz Lopes', 'coordenação filtrando: título com a advogada');
    const daBeatriz = await api(n, '/api/prazos/painel?advogado=905');
    c.igual(await quantos(n, LINHAS), daBeatriz.prazos.length, 'coordenação filtrando: os prazos dela');
    c.ok((await texto(n, '#prazos-agenda h2')).includes('Dra. Beatriz Lopes'), 'coordenação filtrando: a agenda é a da advogada');
    c.igual(await quantos(n, '#prazos-agenda [data-a="prazos.compromisso.apagar"]'), 0, 'coordenação não apaga compromisso da advogada');

    // "Conferir pasta" pela coordenação abre a conferência sem dar ciência pela advogada.
    const pasta = daBeatriz.pastas[0];
    c.ok(!!pasta, 'coordenação filtrando: há pasta nova da advogada');
    if (pasta) {
      await p.locator(`#prazos-pastas [data-a="prazos.pasta"][data-id="${pasta.id}"]`).click();
      c.ok(await esperar(n, (id) => location.hash === `#pasta/${id}/conferir`, pasta.id), 'coordenação: "Conferir pasta" leva à conferência');
      c.igual(conta(m, "SELECT COUNT(*) AS n FROM eventos WHERE titulo = 'Ciência da pasta distribuída'"), 0, 'coordenação: abrir a pasta não registra ciência pela advogada');
      await n.ir('#prazos?advogado=905');
    }

    // "Abrir" pela coordenação não dá ciência pela advogada.
    const linha = daBeatriz.prazos.find((x) => !m.db.get('SELECT ciencia_em FROM prazos WHERE id = ?', x.id).ciencia_em);
    if (linha) {
      await p.locator(`${LINHAS} [data-a="prazos.abrir"][data-id="${linha.id}"]`).click();
      c.ok(await esperar(n, (id) => location.hash === `#prazo/${id}`, linha.id), 'coordenação: "Abrir" leva ao prazo');
      c.igual(m.db.get('SELECT ciencia_em FROM prazos WHERE id = ?', linha.id).ciencia_em, null, 'coordenação: abrir não registra ciência pela advogada');
      await n.ir('#prazos?advogado=905');
    }

    // Supervisor responde à consulta da advogada.
    const caixa = p.locator(`.prazos-consulta[data-consulta="${V.consultaId}"]`);
    c.ok((await caixa.innerText()).includes('De Dra. Beatriz Lopes'), 'supervisor vê de quem é a consulta');
    await caixa.locator('summary').click();
    await caixa.locator('textarea[name="texto"]').fill('Recorra só da capitalização; os honorários estão corretos.');
    c.ok(await recarrega(n, () => caixa.locator('button[type=submit]').click()), 'responder a consulta recarrega');
    c.ok(await avisou(n, 'Mensagem enviada'), 'aviso da resposta do supervisor');
    c.igual(m.db.get('SELECT status FROM consultas WHERE id = ?', V.consultaId).status, 'respondida', 'consulta respondida pelo supervisor');

    c.ok(await recarrega(n, () => p.selectOption('[data-a="prazos.advogado"]', '')), 'voltar para todos os advogados');
    c.igual(await hash(n), '#prazos', 'sem filtro o endereço fica limpo');
    await imagem(n, 'prazos-902-1500.png');
    c.igual(await n.problemas(), [], 'coordenação: sem erro de JavaScript nem violação de CSP');
  } finally { await n.fechar(); }
}

// ---------------------------------------------------------------- comercial (906): só lê
async function comercial() {
  const n = await comExemplo({ persona: 906, rota: '#prazos' });
  try {
    const p = n.pagina, m = n.exemplo;
    await imagem(n, 'prazos-906.png');
    const antes = JSON.stringify([conta(m, 'SELECT COUNT(*) AS n FROM agenda'), conta(m, 'SELECT COUNT(*) AS n FROM eventos'), conta(m, "SELECT COUNT(*) AS n FROM auditoria WHERE acao <> 'arquivo.baixado'")]);
    c.ok(await desligado(n, '[data-a="prazos.compromisso"]'), 'comercial: "+ Compromisso" desligado');
    c.igual(await atributo(n, '[data-a="prazos.compromisso"]', 'title'), 'Seu perfil só consulta os prazos.', 'comercial: o botão desligado diz o motivo');
    c.ok(await desligado(n, '[data-a="prazos.diligencia.nova"]'), 'comercial: "Novo prazo para parceira" desligado');
    c.ok((await texto(n, '#prazos-retornos')).includes('que o seu perfil não acompanha'), 'comercial: retornos das parceiras explicam por que não aparecem');
    c.ok((await texto(n, '.prazos-alertas .dx-cartao.t-azul')).includes('Fora do seu perfil'), 'comercial: o alerta de retornos não diz "nenhum retorno" a quem não os vê');
    c.ok((await texto(n, '#prazos-consultas')).includes('sem participar delas'), 'comercial: consultas ao supervisor explicam por que não aparecem');
    c.igual(await quantos(n, '#prazos-ferramentas .prazos-sem'), 3, 'comercial: modelos, banco de teses e delegar aparecem sem ação');
    c.ok((await texto(n, '#prazos-ferramentas')).includes('Seu perfil não acessa o acervo.'), 'comercial: ferramenta do acervo diz o motivo');
    c.igual(await quantos(n, '#prazos-pastas a.dx-bt'), await quantos(n, '#prazos-pastas a.dx-bt:has-text("Ver pasta")'), 'comercial: as pastas abrem só para ver');
    const ics = await n.baixar(async () => { await p.click('[data-a="prazos.sincronizar"]'); await comModal(n, 'Sincronizar'); await p.click('.dx-modal [data-a="prazos.ics"]'); });
    c.ok(ics.bytes.toString('utf8').startsWith('BEGIN:VCALENDAR'), 'comercial: baixa a agenda (.ics)');
    await fechar(n);
    await p.click('#prazos-ferramentas [data-a="prazos.calculadora"]');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await comTexto(n, '.prazos-calc-r', 'Vence em'), 'comercial: a calculadora funciona');
    await fechar(n);
    c.igual(JSON.stringify([conta(m, 'SELECT COUNT(*) AS n FROM agenda'), conta(m, 'SELECT COUNT(*) AS n FROM eventos'), conta(m, "SELECT COUNT(*) AS n FROM auditoria WHERE acao <> 'arquivo.baixado'")]), antes, 'comercial: nada gravado');
    c.igual(await n.problemas(), [], 'comercial: sem erro de JavaScript nem violação de CSP');
  } finally { await n.fechar(); }
}

// ---------------------------------------------------------------- real, vazio
async function realVazio() {
  const n = await abrir({ real: true, usuario: 905, rota: '#prazos', modulos: MODULOS });
  try {
    const p = n.pagina;
    c.igual(await texto(n, 'main#tela h1'), 'Meus prazos — Dra. Beatriz Lopes', 'real vazio: título');
    for (const rotulo of ['Prazos de hoje', 'Em atraso', 'Esta semana', 'Cumpridos no mês', 'Clientes aguardando você']) c.igual(await kpi(n, rotulo), '0', `real vazio: indicador "${rotulo}" em zero`);
    const tela = await texto(n, 'main#tela');
    c.ok(!/undefined|NaN|null|\[object /.test(tela), 'real vazio: nenhum undefined, NaN ou null na tela');
    for (const trecho of ['Nenhum cliente aguardando', 'Nenhum retorno para validar', 'Nada novo da coordenação', 'Quando a coordenação distribuir uma pasta', 'Nenhum prazo para hoje', 'Nada marcado nesta semana', 'Nenhuma consulta ainda']) {
      c.ok(tela.includes(trecho), `real vazio: estado vazio "${trecho}"`);
    }
    await imagem(n, 'prazos-real-905.png');
    await p.click('[data-a="prazos.exportar"]');
    c.ok(await avisou(n, 'Não há prazo na lista para exportar'), 'real vazio: exportar sem prazo explica');
    await p.click('#prazos-ferramentas [data-a="prazos.anotacoes"]');
    c.ok(await avisou(n, 'Nenhum caso ativo para anotar'), 'real vazio: anotações sem caso explicam');
    await p.click('#prazos-ferramentas [data-a="prazos.falar"]');
    c.ok(await avisou(n, 'Nenhum caso ativo para falar com o cliente'), 'real vazio: falar com o cliente sem caso explica');
    await p.click('[data-a="prazos.diligencia.nova"]');
    c.ok(await avisou(n, 'Nenhum caso ativo com empresa parceira'), 'real vazio: prazo para parceira sem caso explica');
    c.igual(await n.problemas(), [], 'real vazio: sem erro de JavaScript nem violação de CSP');
  } finally { await n.fechar(); }
}

// ---------------------------------------------------------------- real, com um caso montado no Bitrix24 de mentira
async function realComCaso() {
  let caso = 0, prazo = 0;
  const hoje = R.hojeBR(new Date());
  const n = await abrir({
    real: true, usuario: 905, rota: '#prazos', modulos: MODULOS,
    antes: async (pagina, t) => {
      await pagina.context().route(/^https:\/\/wa\.me\//, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<title>WhatsApp</title>' }));
      const contato = t.f.contato({ nome: 'Ana C. Prado', cpf: '10000000001', telefone: '51999990001' });
      const pasta = t.f.pasta(t.f.pasta(IDS.drive.Clientes, '10000000001 - Ana C. Prado'), 'SOL-2026-9001');
      caso = t.f.novo('Indicações', 'Protocolada · processo ativo', { TITLE: 'Ana C. Prado — revisão', CONTACT_ID: contato, NUMERO: 'SOL-2026-9001', PASTA: pasta, COMPANY_ID: t.empresas['Revisa Mais Consultoria'], ADVOGADO: '905', ASSIGNED_BY_ID: 905 });
      prazo = t.db.ins('prazos', { caso_id: caso, funil: 'Indicações', cliente: 'Ana C. Prado', tipo: 'Réplica', nivel: 'N2', prioridade: 'P1', advogado_id: '905', advogado_nome: 'Dra. Beatriz Lopes', inicio: hoje, data_interna: hoje, data_fatal: R.somaUteis(hoje, 2), status: 'aberto', criado_em: new Date().toISOString() });
    },
  });
  try {
    const p = n.pagina;
    c.igual(await quantos(n, LINHAS), 1, 'real com caso: o prazo de hoje na tabela');
    await p.click('#prazos-ferramentas [data-a="prazos.falar"]');
    await comModal(n, 'Falar com o cliente');
    await p.selectOption('.dx-modal select[name="caso"]', String(caso));
    c.ok(await esperar(n, () => !!document.querySelector('.dx-modal .prazos-wa a[href^="https://wa.me/"]')), 'real com caso: link do WhatsApp');
    c.igual(await atributo(n, '.dx-modal .prazos-wa a[href^="https://wa.me/"]', 'href'), 'https://wa.me/5551999990001', 'real com caso: o link leva ao número do cliente com o 55');
    c.ok(!(await texto(n, '.dx-modal')).includes('Leitura parcial'), 'real com caso: lista inteira, sem aviso de leitura parcial');
    await fechar(n);
    await p.locator(`${LINHAS} [data-a="prazos.abrir"]`).click();
    c.ok(await esperar(n, (id) => location.hash === `#prazo/${id}`, prazo), 'real com caso: "Abrir" leva ao prazo');
    c.ok(!!n.db.get('SELECT ciencia_em FROM prazos WHERE id = ?', prazo).ciencia_em, 'real com caso: "Abrir" registra a ciência no banco');
    c.igual(await n.problemas(), [], 'real com caso: sem erro de JavaScript nem violação de CSP');
  } finally { await n.fechar(); }
}

// ---------------------------------------------------------------- real: casos ativos no teto da leitura (seção 11)
// 301 casos ativos da advogada num funil: só os 300 mais recentes entram na lista das ferramentas, cada ferramenta avisa
// junto da escolha do caso e o mais antigo fica de fora. O cliente do Bitrix24 registra o corte: calado aqui.
const PARCIAL = 'Leitura parcial: com 300 casos ativos ou mais num funil, só os 300 mais recentes de cada funil entram nesta lista.';
async function realComMuitosCasos() {
  let antigo = 0;
  const original = console.error;
  console.error = () => {};
  try {
    const n = await abrir({
      real: true, usuario: 905, rota: '#prazos', modulos: MODULOS,
      antes: async (_pagina, t) => {
        const caso = (cliente) => t.f.novo('Indicações', 'Protocolada · processo ativo', { TITLE: `${cliente} — revisão`, COMPANY_ID: t.empresas['Revisa Mais Consultoria'], ADVOGADO: '905', ASSIGNED_BY_ID: 905 });
        antigo = caso('Caso Mais Antigo');
        for (let i = 0; i < 300; i++) caso(`Cliente ${String(i).padStart(3, '0')}`);
      },
    });
    try {
      const p = n.pagina;
      for (const [acao, titulo, campo] of [['prazos.diligencia.nova', 'Novo prazo para parceira', 'casoId'], ['prazos.delegar', 'Delegar ao assistente', 'casoId'], ['prazos.anotacoes', 'Anotações do caso', 'caso'], ['prazos.falar', 'Falar com o cliente', 'caso']]) {
        await p.click(`main#tela [data-a="${acao}"]`);
        c.ok(await comModal(n, titulo), `teto de casos: "${titulo}" abre`);
        c.ok((await texto(n, '.dx-modal')).includes(PARCIAL), `teto de casos: "${titulo}" avisa que a lista é parcial`);
        const descrito = await atributo(n, `.dx-modal select[name="${campo}"]`, 'aria-describedby');
        c.ok(!!descrito && (await p.evaluate((ids) => ids.split(' ').map((id) => (document.getElementById(id) || {}).textContent || '').join(' '), descrito)).includes(PARCIAL), `teto de casos: em "${titulo}", o aviso descreve a escolha do caso`);
        c.igual(await quantos(n, `.dx-modal select[name="${campo}"] option:not([value=""])`), 300, `teto de casos: "${titulo}" lista os 300 mais recentes`);
        c.igual(await quantos(n, `.dx-modal select[name="${campo}"] option[value="${antigo}"]`), 0, `teto de casos: em "${titulo}", o caso mais antigo fica de fora`);
        c.ok(await fechar(n), `teto de casos: "${titulo}" fecha`);
      }
      c.igual(await n.problemas(), [], 'teto de casos: sem erro de JavaScript nem violação de CSP');
    } finally { await n.fechar(); }
  } finally { console.error = original; }
}

// ---------------------------------------------------------------- real: HTML nos dados aparece como texto
// Nome do cliente, título do caso e da diligência, mensagem e nome de arquivo da parceira, prazo, compromisso, aviso, conversa
// da IA, consulta e anotação com HTML: a tela mostra o texto como foi escrito, nenhum elemento novo nasce e nenhum alerta abre
// (o navegador conta diálogo nativo como problema).
const IMG = '<img src=x onerror=alert(1)>', SCRIPT = '"><script>alert(1)</script>';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF', 'latin1').toString('base64');
async function realComHtml() {
  const hoje = R.hojeBR(new Date());
  let caso = 0, dil = 0;
  const n = await abrir({
    real: true, usuario: 905, rota: '#prazos', modulos: MODULOS,
    antes: async (pagina, t) => {
      await pagina.context().route(/^https:\/\/wa\.me\//, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<title>WhatsApp</title>' }));
      const RM = t.empresas['Revisa Mais Consultoria'], agora = new Date().toISOString();
      const contato = t.f.contato({ nome: `Ana ${IMG}`, cpf: '10000000002', telefone: '51999990002' });
      const pasta = t.f.pasta(t.f.pasta(IDS.drive.Clientes, '10000000002 - Ana'), 'SOL-2026-9002');
      caso = t.f.novo('Indicações', 'Com o advogado · conferência', { TITLE: `Caso ${SCRIPT}`, CONTACT_ID: contato, NUMERO: 'SOL-2026-9002', PASTA: pasta, COMPANY_ID: RM, ADVOGADO: '905', ASSIGNED_BY_ID: 905, RESUMO: `Resumo ${IMG}` });
      const prazo = t.db.ins('prazos', { caso_id: caso, funil: 'Indicações', cliente: `Ana ${IMG}`, tipo: `Réplica ${SCRIPT}`, nivel: 'N2', prioridade: 'P1', advogado_id: '905', advogado_nome: 'Dra. Beatriz Lopes', processo: `5001234 ${IMG}`, inicio: hoje, data_interna: hoje, data_fatal: R.somaUteis(hoje, 2), status: 'aberto', criado_em: agora });
      const feito = async (r) => { if (r.status !== 200) throw new Error(`montagem: ${JSON.stringify(r.corpo)}`); return r.corpo; };
      dil = (await feito(await t.post('/api/prazos/diligencia-criar', { casoId: caso, titulo: `Documentos ${SCRIPT}`, pedido: `Pedido com ${IMG} no meio`, itens: [`CRLV ${IMG}`], vence: R.somaUteis(hoje, 3) }, { usuario: 905 }))).id;
      const portal = Portal.criar(Falso.BASE, t.f.buscar);
      await portal.ciencia(RM, dil, `Ana da Revisa ${SCRIPT}`, agora);
      await portal.movimentar(RM, dil, `Ana da Revisa ${SCRIPT}`, `Mensagem da parceira ${IMG}`);
      await portal.anexarPrazo(RM, dil, 1, `crlv ${IMG}.pdf`, PDF);
      await portal.entregar(RM, dil);
      // O Portal limpa o nome do arquivo ao enviar; no registro da diligência (e no Drive) o nome pode chegar como for.
      const d = t.f.negocios.get(dil), registro = JSON.parse(d[dx('TENTATIVAS')]);
      registro.itens[1].nome = `${SCRIPT}.pdf`;
      d[dx('TENTATIVAS')] = JSON.stringify(registro);
      await feito(await t.post('/api/prazos/compromisso', { titulo: `Reunião ${IMG}`, detalhe: `Detalhe ${SCRIPT}`, data: hoje }, { usuario: 905 }));
      await feito(await t.post('/api/prazos/consulta-abrir', { prazoId: prazo, texto: `Consulta ${IMG} e ${SCRIPT}` }, { usuario: 905 }));
      await feito(await t.post('/api/prazos/anotacao', { casoId: caso, titulo: `Nota ${SCRIPT}`, texto: `Texto da nota ${IMG}` }, { usuario: 905 }));
      t.db.ins('avisos', { autor_id: '902', autor_nome: `Carlos ${SCRIPT}`, alvo: '905', texto: `Aviso ${IMG}`, ativo: 1, criado_em: agora });
      t.db.ins('ia_conversas', { caso_id: caso, ia: 'caroline', cliente: `Cliente da IA ${IMG}`, estado: 'aguarda_humano', aguarda_desde: agora, atualizado_em: agora });
    },
  });
  try {
    const p = n.pagina;
    const limpo = () => p.evaluate(() => !document.querySelector('img[src="x"], [onerror]') && ![...document.scripts].some((s) => s.textContent.includes('alert(1)')));
    const naTela = async (seletor, trecho) => (await texto(n, seletor)).includes(trecho);
    c.ok(await limpo(), 'HTML nos dados: nenhum elemento novo nasce na tela');
    c.ok(await naTela('.prazos-alertas', `Cliente da IA ${IMG}`), 'HTML nos dados: o nome do cliente aguardando aparece como texto');
    c.ok(await naTela('#prazos-pastas', `Ana ${IMG}`), 'HTML nos dados: a pasta nova mostra o nome do cliente como texto');
    c.ok(await naTela('#prazos-tabela tbody', `Réplica ${SCRIPT}`) && await naTela('#prazos-tabela tbody', `Ana ${IMG}`) && await naTela('#prazos-tabela tbody', `5001234 ${IMG}`), 'HTML nos dados: o prazo (tipo, cliente e processo) aparece como texto');
    c.ok(await naTela('#prazos-retornos', `Documentos ${SCRIPT}`), 'HTML nos dados: o retorno da parceira mostra o título como texto');
    c.ok(await naTela('#prazos-agenda', `Reunião ${IMG}`), 'HTML nos dados: o compromisso aparece como texto na agenda');
    c.ok(await naTela('#prazos-consultas', `Consulta ${IMG} e ${SCRIPT}`), 'HTML nos dados: a consulta aparece como texto');
    c.ok(await naTela('.prazos-alertas', `Aviso ${IMG}`), 'HTML nos dados: o aviso da coordenação aparece como texto');

    await p.locator(`#prazos-retornos [data-a="prazos.retorno"][data-id="${dil}"]`).click();
    c.ok(await comModal(n, `Documentos ${SCRIPT}`), 'HTML nos dados: o retorno abre com o título como texto');
    const modal = await texto(n, '.dx-modal');
    c.ok(modal.includes(`Mensagem da parceira ${IMG}`) && modal.includes(`Ana da Revisa ${SCRIPT}`), 'HTML nos dados: a mensagem e o nome de quem escreveu, da parceira, aparecem como texto');
    c.ok(modal.includes(`CRLV ${IMG}`) && modal.includes(`Pedido com ${IMG} no meio`), 'HTML nos dados: o pedido e o item aparecem como texto');
    c.ok(modal.includes(`${SCRIPT}.pdf`), 'HTML nos dados: o nome do arquivo entregue aparece como texto');
    c.ok(await limpo(), 'HTML nos dados: o modal do retorno não cria elemento');
    await fechar(n);

    await p.click('[data-a="prazos.coordenacao"]');
    c.ok(await comModal(n, 'Coordenador e automações'), 'HTML nos dados: o modal da coordenação abre');
    c.ok(await naTela('.dx-modal', `Aviso ${IMG}`) && await naTela('.dx-modal', `Carlos ${SCRIPT}`), 'HTML nos dados: o aviso e o autor aparecem como texto no modal');
    await fechar(n);

    await p.click('#prazos-ferramentas [data-a="prazos.anotacoes"]');
    await comModal(n, 'Anotações do caso');
    c.ok((await p.locator('.dx-modal select[name="caso"] option', { hasText: 'Ana' }).first().innerText()).includes(`Ana ${IMG}`), 'HTML nos dados: a opção do caso mostra o nome como texto');
    await p.selectOption('.dx-modal select[name="caso"]', String(caso));
    c.ok(await comTexto(n, '.dx-modal .prazos-notas', `Texto da nota ${IMG}`) && await naTela('.dx-modal .prazos-notas', `Nota ${SCRIPT}`), 'HTML nos dados: a anotação aparece como texto');
    await fechar(n);

    await p.click('#prazos-ferramentas [data-a="prazos.falar"]');
    await comModal(n, 'Falar com o cliente');
    await p.selectOption('.dx-modal select[name="caso"]', String(caso));
    c.ok(await esperar(n, () => !!document.querySelector('.dx-modal .prazos-wa a[href^="https://wa.me/"]')), 'HTML nos dados: o link do WhatsApp aparece');
    c.igual(await atributo(n, '.dx-modal .prazos-wa a[href^="https://wa.me/"]', 'href'), 'https://wa.me/5551999990002', 'HTML nos dados: o endereço do WhatsApp só tem dígitos');
    c.ok(await naTela('.dx-modal', `Ana ${IMG}`), 'HTML nos dados: "Falar com o cliente" mostra o nome como texto');
    await fechar(n);

    c.ok(await limpo(), 'HTML nos dados: depois de abrir os modais, nenhum elemento novo');
    await imagem(n, 'prazos-real-html.png');
    c.igual(await n.problemas(), [], 'HTML nos dados: nenhum alerta, erro de JavaScript ou violação de CSP');
  } finally { await n.fechar(); }
}

(async () => {
  for (const roteiro of [advogada, coordenacaoTecnica, comercial, realVazio, realComCaso, realComMuitosCasos, realComHtml]) {
    try { await roteiro(); } catch (e) { c.ok(false, `${roteiro.name}: ${(e && e.stack) || e}`); }
  }
  // Auditoria do front: o modal aberto por "Abrir e dar ciência" recarrega a tela quando fecha; o foco voltava para o body
  // (o botão que abriu sai com o desenho novo). Agora volta para o botão equivalente da tela nova.
  try {
    const fo = await abrir({ persona: 905, rota: '#prazos', modulos: MODULOS });
    try {
      const fp = fo.pagina;
      await fp.locator('#prazos-retornos .dx-ficha', { hasText: 'José P. Lima' }).locator('[data-a="prazos.retorno"]').click();
      await fp.waitForSelector('.dx-modal');
      await fp.evaluate(() => { document.body.dataset.pronto = '0'; });
      await fp.keyboard.press('Escape');
      await fo.pronto();
      c.igual(await fp.evaluate(() => { const a = document.activeElement; return a && a.dataset.a === 'prazos.retorno' && a.closest('.dx-ficha').innerText.includes('José P. Lima') ? 'botão do retorno' : a ? `${a.tagName}#${a.id}` : 'nada'; }), 'botão do retorno', 'fechar o retorno (que recarrega a tela) devolve o foco ao botão que abriu');
      c.ok(fo.semErros(), 'foco: sem erro de JavaScript: ' + fo.erros.join(' | '));
    } finally { await fo.fechar(); }
  } catch (e) { c.ok(false, `foco: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  // Auditoria do front: no celular (390 × 844) a tela não pode rolar de lado (etiqueta, botão ou grade que passava da borda).
  try {
    const cel = await abrir({ persona: 905, rota: '#prazos', modulos: MODULOS, largura: 390, altura: 844 });
    try {
      c.igual(await cel.rolagemDeLado(['#prazos', '#prazos?periodo=semana']), [], 'celular 390 × 844: nenhuma rota da tela rola de lado');
      c.ok(cel.semErros(), 'celular 390 × 844: sem erro de JavaScript: ' + cel.erros.join(' | '));
    } finally { await cel.fechar(); }
  } catch (e) { c.ok(false, `celular: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  c.fim();
})();
