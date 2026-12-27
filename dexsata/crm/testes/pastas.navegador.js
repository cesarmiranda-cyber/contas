'use strict';
// Roteiro de navegador do módulo "pastas": #pastas (lista das pastas do funil Indicações) e #pasta/<id>/<seção> (Pasta do
// cliente, página 13 do layout). Modo de exemplo como advogada (905), coordenação técnica (902), coordenação administrativa
// (903) e comercial (906), e o CRM sem dados de exemplo (Bitrix24 de mentira), como diretoria e como a advogada — com nomes,
// títulos, comentários, arquivos, chamados e conversas cheios de marcação HTML, que têm de aparecer como texto.
// Cada botão, aba, filtro, formulário, download e link é exercitado; o que a tela grava é conferido no Bitrix24 de mentira
// e no banco do exemplo.
//   node crm/testes/pastas.navegador.js          PASTAS_IMAGENS=/pasta guarda imagens das telas (1500 e 1070 px)
const path = require('node:path');
const { abrir, conferidor, pdfMinimo } = require('./navegador');
const Demo = require('../demo');
const D = require('../dominio');
const IDS = require('../../bitrix/ids.json');

const MODULOS = ['pastas'];
const IMAGENS = process.env.PASTAS_IMAGENS || '';
const c = conferidor();
const V = Demo.VITRINE;
const FUNIL = 'Indicações';
const CPF = IDS.camposReaproveitados.contatoCpf;
const dx = (campo) => `UF_CRM_DX_${campo}`;

const esperar = (n, fn, arg, ms = 10000) => n.pagina.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const avisou = (n, trecho) => esperar(n, (t) => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => a.textContent.includes(t)), trecho);
const comTexto = (n, seletor, trecho) => esperar(n, ([s, t]) => { const e = document.querySelector(s); return !!e && e.innerText.includes(t); }, [seletor, trecho]);
// Leitura do que já está na tela (sem esperar o elemento aparecer: quem espera é feito() e navegar()).
const texto = (n, seletor) => n.pagina.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText.trim() : ''; }, seletor);
const quantos = (n, seletor) => n.pagina.locator(seletor).count();
const atributo = (n, seletor, nome) => n.pagina.evaluate(([s, a]) => { const e = document.querySelector(s); return e ? e.getAttribute(a) : null; }, [seletor, nome]);
const desabilitado = (n, seletor) => n.pagina.locator(seletor).first().isDisabled();
const endereco = (n) => n.pagina.evaluate(() => location.hash);
// O bloco de uma categoria da pasta do Drive, pelo nome no título.
const categoria = (n, nome) => n.pagina.locator('main#tela .pastas-drive', { has: n.pagina.locator('h3', { hasText: nome }) });
const semTransbordo = (n) => n.pagina.evaluate(() => { const t = document.getElementById('tela'); return t.scrollWidth <= t.clientWidth + 1; });
const semLixo = (t) => !/\b(undefined|null|NaN)\b|\[object /.test(t);
const imagem = async (n, nome) => { if (IMAGENS) await n.imagem(path.join(IMAGENS, nome)); };
const api = (n, url) => n.pagina.evaluate((u) => window.DX.api(u), url);
const linhas = (n, seletor) => n.pagina.$$eval(seletor, (l) => l.map((x) => Number(x.dataset.id)));
const MODAL = '.dx-modal';
const menu = (id, secao) => `main#tela .pastas-menu a.dx-abas-i[href="#pasta/${id}/${secao}"]`;
const ACAO = (nome) => `[data-a="pastas.acao"][data-acao="${nome}"]`;
const acao = (nome) => `main#tela ${ACAO(nome)}`;

// O exemplo é criado pelo servidor; guardar a instância deixa o roteiro conferir o que a tela gravou nela.
function comExemplo(opcoes) {
  const guardado = {};
  return abrir({ modulos: MODULOS, ...opcoes, montar: { demo: { criar: async (o) => Object.assign(guardado, await Demo.criar({ ...o, extensoes: MODULOS })) } } })
    .then((n) => Object.assign(n, { exemplo: guardado }));
}
// Clique que muda o endereço: espera o endereço novo e a tela desenhada.
async function navegar(n, clicar, trecho) {
  await n.pagina.evaluate(() => { document.body.dataset.pronto = '0'; });
  await clicar();
  const ok = await esperar(n, (t) => decodeURIComponent(location.hash.replace(/\+/g, ' ')).includes(t), trecho);
  await n.pronto().catch(() => {});
  return ok;
}
// Ação que avisa e recarrega a tela: o aviso aparece e a tela termina de redesenhar.
async function feito(n, trecho, descricao) {
  const ok = c.ok(await avisou(n, trecho), `${descricao}: aviso "${trecho}"`);
  await n.pronto().catch(() => {});
  return ok;
}
// Tira os avisos da tela antes de uma ação: o aviso que feito() espera tem de ser o desta ação, não o de uma anterior.
const limparAvisos = (n) => n.pagina.evaluate(() => { const cx = document.getElementById('dx-avisos'); if (cx) cx.replaceChildren(); });
const acionar = async (n, seletor) => { await limparAvisos(n); await n.pagina.click(seletor); };
const preencher = async (n, nome, valor) => n.pagina.locator(`${MODAL} [name="${nome}"]`).first().fill(valor);
const escolher = (n, nome, valor) => n.pagina.locator(`${MODAL} label.dx-opcao`, { has: n.pagina.locator(`input[name="${nome}"][value="${valor}"]`) }).click();
const enviar = (n) => acionar(n, `${MODAL} button[type=submit]`);
const SIM = `${MODAL} [data-dx-sim]`;
// Cala o console.error do servidor enquanto roda a falha provocada do Bitrix24 (o registro dela é esperado).
async function calado(fazer) {
  const original = console.error;
  console.error = () => {};
  try { return await fazer(); } finally { console.error = original; }
}
const erroNoModal = (n, trecho) => esperar(n, (t) => { const m = document.querySelector('.dx-modal'); return !!m && m.innerText.includes(t); }, trecho);
const semModal = (n) => esperar(n, () => !document.querySelector('.dx-modal'));
// Dia útil a partir de hoje + n dias (data de prazo que o servidor aceita em qualquer dia da semana em que o roteiro rodar).
async function diaUtil(n, mais) {
  const hoje = await n.pagina.evaluate(() => window.DX.hoje());
  const d = new Date(`${hoje}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + mais);
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const naEtapa = (m, id, etapa, funil = FUNIL) => m.f.negocios.get(id).STAGE_ID === m.f.etapa(funil, etapa);
const comentarios = (m, id) => [...m.f.comentarios.values()].filter((x) => Number(x.ENTITY_ID) === Number(id)).map((x) => x.COMMENT);

/* ───── advogada: a pasta da vitrine (página 13), cada seção, cada botão ───── */

async function advogada() {
  const n = await comExemplo({ persona: 905, rota: `#pasta/${V.casoId}` });
  try {
    const p = n.pagina, m = n.exemplo, id = V.casoId;
    const base = await api(n, `/api/pastas/abrir?id=${id}`);
    const k = base.caso;

    // ----- topo -----
    c.igual(await texto(n, 'main#tela h1'), k.cliente, '#pasta: o nome do cliente no título');
    c.ok((await texto(n, 'main#tela .dx-trilha')).includes('Pastas dos clientes') && (await atributo(n, 'main#tela .dx-trilha a', 'href')) === '#pastas', '#pasta: a trilha volta para a lista das pastas');
    const chips = await texto(n, 'main#tela .dx-cab-chips');
    c.ok(chips.includes(`CPF ${k.cpf} · pasta única`), `#pasta: chip "CPF … · pasta única" com o CPF mascarado (veio ${chips.replace(/\n/g, ' | ')})`);
    c.ok(chips.includes(k.parceira) && chips.includes(k.advogado), '#pasta: chips da parceira e do advogado');
    c.ok(/Anuência do cliente: \d{2}\/\d{2}(\/\d{4})? \d{2}:\d{2} · SIM/.test(chips), '#pasta: chip verde da anuência com data, hora e SIM');
    c.ok(chips.includes(`Fase: ${k.fase.toLowerCase()}`), '#pasta: chip azul da fase do processo');
    const contato = m.f.contatos.get(Number(m.f.negocios.get(id).CONTACT_ID));
    const cpf = String(contato[CPF] || '').replace(/\D/g, '');
    const tudo = await texto(n, 'body');
    c.ok(cpf.length === 11 && !tudo.includes(cpf) && !tudo.includes(`${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`), '#pasta: o CPF inteiro não aparece na tela');
    const emCurso = p.locator('main#tela a.dx-bt', { hasText: 'Abrir prazo em curso' });
    c.igual(await emCurso.innerText().catch(() => ''), `Abrir prazo em curso: ${base.prazoEmCurso.tipo}`, '#pasta: botão do prazo em curso com o tipo do prazo');
    c.igual(await emCurso.getAttribute('href').catch(() => null), `#prazo/${base.prazoEmCurso.id}`, '#pasta: o botão do prazo em curso leva à tela do prazo');

    // ----- menu da pasta -----
    const rotulos = await p.locator('main#tela .pastas-menu a.dx-abas-i > span:first-child').allInnerTexts();
    c.igual(rotulos, ['Resumo', 'Prazos', 'Documentos', 'Histórico', 'IA Caroline', 'Jurisprudências', 'Processo e movimentações', 'Chamados da parceira', 'Anotações internas'], '#pasta: as nove seções do menu, na ordem da página 13');
    c.igual(await atributo(n, menu(id, 'historico'), 'aria-current'), 'page', '#pasta: sem seção no endereço, abre o Histórico (como na página 13)');
    const selo = (s) => texto(n, `${menu(id, s)} .dx-nselo`);
    // M3: o acervo de jurisprudências só é lido na seção dela — antes disso, o menu vai sem o número
    c.igual(JSON.stringify(base.jurisprudencias), '{"carregar":true}', '#pasta: abrir a pasta não lê o acervo de jurisprudências');
    c.igual([await selo('prazos'), await selo('documentos'), await selo('ia'), await selo('jurisprudencias')], ['1', String(base.documentos.total), 'aguarda', ''], '#pasta: selos do menu (prazo em curso, documentos, IA aguardando; jurisprudências sem número antes de ler o acervo)');
    c.ok((await atributo(n, `${menu(id, 'ia')} .dx-nselo`, 'class') || '').includes('t-vermelho'), '#pasta: o selo "aguarda" da IA é vermelho');
    const cats = await p.locator('main#tela .pastas-cats a').allInnerTexts();
    c.igual(cats, base.documentos.categorias.map((x) => `${x.categoria} (${x.total})`), '#pasta: as categorias do Drive com a contagem, sob o menu');
    c.igual(await atributo(n, 'main#tela .pastas-cats a', 'href'), `#pasta/${id}/documentos`, '#pasta: categoria do Drive leva aos Documentos');
    await imagem(n, 'pasta-905-1500.png');

    // ----- histórico completo -----
    const hist = base.historico;
    c.igual(await quantos(n, '#pastas-hist .dx-tempo li'), Math.min(10, hist.length), '#pasta: o histórico mostra os 10 registros mais recentes');
    c.ok((await texto(n, '#pastas-hist')).includes('Cada registro guarda quem fez, quando e o que mudou. Nenhum registro pode ser apagado.'), '#pasta: rodapé do histórico da página 13');
    const mais = p.locator('#pastas-hist [data-a="pastas.historico-inteiro"]');
    c.igual(await mais.innerText().catch(() => ''), `Ver ${hist.length - 10} registros anteriores`, '#pasta: botão para ver os registros anteriores');
    await mais.click();
    c.ok(await esperar(n, (q) => document.querySelectorAll('#pastas-hist .dx-tempo li').length === q, hist.length), `#pasta: "Ver registros anteriores" mostra os ${hist.length}`);
    for (const [filtro, tipo] of [['prazos', 'prazo'], ['cliente', 'cliente'], ['parceira', 'parceira'], ['coordenador', 'coordenador']]) {
      await p.click(`#pastas-hist [data-a="pastas.historico"][data-id="${filtro}"]`);
      const esperado = Math.min(10, hist.filter((e) => e.tipo === tipo).length);
      c.ok(await esperar(n, (q) => document.querySelectorAll('#pastas-hist .dx-tempo li').length === q, esperado), `#pasta: filtro "${filtro}" do histórico deixa ${esperado} registros`);
      c.igual(await atributo(n, `#pastas-hist [data-a="pastas.historico"][data-id="${filtro}"]`, 'aria-pressed'), 'true', `#pasta: a pílula "${filtro}" fica marcada`);
    }
    await p.click('#pastas-hist [data-a="pastas.historico"][data-id=""]');
    c.ok(await esperar(n, () => document.querySelectorAll('#pastas-hist .dx-tempo li').length === 10), '#pasta: "Tudo" volta aos 10 mais recentes');

    // ----- conversa com a parceira (a mensagem vai ao Portal, na conversa do caso) -----
    const conv = p.locator('main#tela section.dx-cartao', { has: p.locator('h2', { hasText: 'Conversa com a parceira' }) });
    c.igual(await conv.count(), 1, '#pasta: o cartão "Conversa com a parceira" no Histórico');
    c.ok((await conv.innerText()).includes('vê esta conversa no Portal do Parceiro'), '#pasta: o cartão diz que a parceira vê no Portal');
    const msgParceira = 'A audiência foi marcada para o dia 20, às 14h.';
    await p.fill('form[data-f="pastas.mensagem-parceira"] textarea[name="texto"]', msgParceira);
    await acionar(n, 'form[data-f="pastas.mensagem-parceira"] button[type=submit]');
    await feito(n, 'Mensagem enviada à parceira', 'Mensagem para a parceira');
    const enviadas = [...m.f.comentarios.values()].filter((x) => Number(x.ENTITY_ID) === Number(id) && x.COMMENT === `[Para a parceira] ${msgParceira}`);
    c.igual(enviadas.length, 1, 'Mensagem para a parceira: vai ao Bitrix24 com a marca que o Portal mostra');
    c.ok(await comTexto(n, '#pastas-hist', msgParceira), 'Mensagem para a parceira: aparece no histórico');
    c.ok((await texto(n, 'main#tela')).includes('Última mensagem: DEXSATA'), 'Mensagem para a parceira: o cartão diz que a última mensagem é da DEXSATA');

    // ----- IA Caroline · conversa (pé da página 13) -----
    c.igual(await texto(n, '#pastas-ia h2'), 'IA Caroline · conversa', '#pasta: cartão da conversa da IA no pé da pasta');
    // "aguardando agora": logo depois da meia-noite o exemplo espreme o dia em poucos segundos e a espera tem menos de um minuto.
    c.ok(/Cliente pediu a advogada · aguardando (há \d|agora)/.test(await texto(n, '#pastas-ia .dx-sub')), '#pasta: a conversa diz que o cliente pediu a advogada e há quanto tempo espera');
    c.igual(await quantos(n, '#pastas-ia .dx-msg:not(.de-data)'), base.ia.mensagens.length, '#pasta: as mensagens da conversa');
    c.ok(!(await desabilitado(n, '[data-a="pastas.ia-assumir"]')) && await desabilitado(n, '[data-a="pastas.ia-devolver"]'), '#pasta: conversa aguardando — "Assumir" ligado, "Devolver à IA" desligado');
    c.ok(((await atributo(n, '[data-a="pastas.ia-devolver"]', 'title')) || '').includes('Ninguém assumiu'), '#pasta: o "Devolver à IA" desligado diz o motivo');
    c.igual(await quantos(n, 'form[data-f="pastas.ia-responder"]'), 0, '#pasta: sem assumir, não há campo de resposta');
    c.ok((await texto(n, '#pastas-ia')).includes('Enquanto você conduz, a IA não responde. Tudo fica no histórico.'), '#pasta: nota da página 13 sob os botões');
    await acionar(n, '[data-a="pastas.ia-assumir"]');
    await feito(n, 'Conversa assumida', 'Assumir conversa');
    const conversa = () => m.db.get('SELECT estado, assumida_por_id FROM ia_conversas WHERE id = ?', base.ia.id);
    c.igual(conversa(), { estado: 'humano', assumida_por_id: '905' }, 'Assumir conversa: a conversa fica com a advogada e a IA pausa');
    c.igual(await selo('ia'), 'com você', 'Assumir conversa: o selo do menu diz "com você"');
    c.ok(!(await desabilitado(n, '[data-a="pastas.ia-devolver"]')), 'Assumir conversa: "Devolver à IA" liga');
    c.ok((await texto(n, 'form[data-f="pastas.ia-responder"]')).includes('O WhatsApp não está conectado'), 'Assumir conversa: o campo de resposta avisa que o WhatsApp não está conectado');
    const resposta = 'Oi, Ana! Aqui é a Dra. Beatriz: a réplica sai hoje.';
    await p.click('form[data-f="pastas.ia-responder"] button[type=submit]');
    c.ok(await comTexto(n, 'form[data-f="pastas.ia-responder"]', 'Preencha este campo'), 'Responder vazio: a tela pede o texto e não envia');
    await p.fill('form[data-f="pastas.ia-responder"] textarea[name="texto"]', resposta);
    c.igual(await texto(n, 'form[data-f="pastas.ia-responder"] button[type=submit]'), 'Registrar resposta', 'Responder: sem WhatsApp, o botão diz "Registrar resposta" (não finge envio)');
    await acionar(n, 'form[data-f="pastas.ia-responder"] button[type=submit]');
    await feito(n, 'Resposta registrada no histórico', 'Responder ao cliente');
    c.ok(!!m.db.get('SELECT id FROM ia_mensagens WHERE conversa_id = ? AND texto = ?', base.ia.id, resposta), 'Responder ao cliente: a mensagem fica na conversa, no banco');
    c.ok(await comTexto(n, '#pastas-ia', resposta), 'Responder ao cliente: a mensagem aparece na conversa');
    await p.click('[data-a="pastas.ia-devolver"]');
    c.ok(await comTexto(n, MODAL, 'Devolver esta conversa à IA?'), 'Devolver à IA: pede confirmação');
    await acionar(n, SIM);
    await feito(n, 'Conversa devolvida à IA', 'Devolver à IA');
    c.igual(conversa().estado, 'ativa', 'Devolver à IA: a IA volta a conduzir');

    // ----- Resumo -----
    c.ok(await navegar(n, () => p.click(menu(id, 'resumo')), `#pasta/${id}/resumo`), 'menu: "Resumo" abre a seção');
    const resumo = await texto(n, 'main#tela .pastas-corpo');
    c.ok(['Dados do caso', 'Ações nesta etapa', 'Datas', 'Orçamento', 'Outros casos do mesmo cliente'].every((t) => resumo.includes(t)), 'Resumo: dados, ações, datas, orçamento e outros casos do mesmo cliente');
    c.ok(['Enviado pela parceira', 'Anuência do cliente', 'Distribuído', 'Aceite da pasta', 'Limite de protocolo', 'Protocolo'].every((t) => resumo.includes(t)), 'Resumo: as seis datas do caso');
    c.ok(!resumo.includes('<') && semLixo(resumo), 'Resumo: sem e-mail entre <> nem undefined/null');
    c.igual(await quantos(n, 'main#tela [data-a="pastas.acao"]'), 3, 'Resumo: as três ações desta etapa para a advogada (movimentar, encerrar e corrigir o número)');
    c.ok(resumo.includes(`Nenhum outro caso de ${k.cliente}`), 'Resumo: sem outros casos do mesmo CPF, diz isso');
    await imagem(n, 'pasta-905-resumo-1500.png');

    // Movimentar fase (formulário curto → POST /api/pastas/transicao)
    await p.click(acao('movimentar'));
    c.ok(await comTexto(n, MODAL, 'Movimentar fase'), 'Movimentar fase: abre o formulário');
    c.igual(await p.locator(`${MODAL} select[name="fase"]`).inputValue(), k.fase, 'Movimentar fase: a fase atual vem escolhida');
    const fases = await p.locator(`${MODAL} select[name="fase"] option`).allInnerTexts();
    const nova = fases[fases.indexOf(k.fase) + 1];
    await p.locator(`${MODAL} select[name="fase"]`).selectOption(nova);
    await preencher(n, 'detalhe', 'Réplica protocolada pela advogada.');
    await enviar(n);
    await feito(n, 'A pasta está em "Protocolada · processo ativo"', 'Movimentar fase');
    c.ok((await texto(n, 'main#tela .dx-cab-chips')).includes(`Fase: ${nova.toLowerCase()}`), 'Movimentar fase: o chip da fase muda');
    c.igual((await api(n, `/api/pastas/abrir?id=${id}&secao=processo`)).caso.fase, nova, 'Movimentar fase: a fase nova está no Bitrix24');

    // ----- Processo e movimentações -----
    c.ok(await navegar(n, () => p.click(menu(id, 'processo')), `#pasta/${id}/processo`), 'menu: "Processo e movimentações" abre a seção');
    const processo = await texto(n, 'main#tela .pastas-corpo');
    c.ok(processo.includes(k.processo) && processo.includes('Tribunal e vara') && processo.includes('Valor da causa'), 'Processo: número, tribunal e valor da causa');
    c.ok((await texto(n, 'main#tela .pastas-corpo .dx-tempo li')).includes('Réplica protocolada pela advogada.'), 'Processo: a movimentação nova é a primeira da lista');
    c.igual(await quantos(n, `${acao('movimentar')}, ${acao('encerrar')}`), 2, 'Processo: botões movimentar e encerrar');

    // ----- Prazos e diligências -----
    c.ok(await navegar(n, () => p.click(menu(id, 'prazos')), `#pasta/${id}/prazos`), 'menu: "Prazos" abre a seção');
    c.igual(await quantos(n, 'main#tela tr[data-a="pastas.prazo"]'), base.prazos.length, 'Prazos: uma linha por prazo do caso');
    const prazosAntes = m.db.get('SELECT COUNT(*) AS n FROM prazos WHERE caso_id = ?', id).n;
    await p.click('main#tela [data-a="pastas.prazo-novo"]');
    c.ok(await comTexto(n, MODAL, 'Novo prazo'), 'Novo prazo: abre o formulário');
    const interna = await diaUtil(n, 7), fatalAntes = await diaUtil(n, 1);
    await p.locator(`${MODAL} select[name="tipo"]`).selectOption('Manifestação');
    await escolher(n, 'prioridade', 'P1');
    await preencher(n, 'dataInterna', interna);
    await preencher(n, 'dataFatal', fatalAntes);
    await enviar(n);
    c.ok(await erroNoModal(n, 'O prazo fatal não pode ser antes da data interna.'), 'Novo prazo: fatal antes da data interna é recusado na tela');
    await preencher(n, 'dataFatal', '');
    await enviar(n);
    await feito(n, 'Prazo "Manifestação" criado', 'Novo prazo');
    const criado = m.db.get('SELECT tipo, prioridade, advogado_id, data_interna FROM prazos WHERE caso_id = ? ORDER BY id DESC', id);
    c.igual(criado, { tipo: 'Manifestação', prioridade: 'P1', advogado_id: '905', data_interna: interna }, 'Novo prazo: o prazo nasce no banco, da advogada, com a data escolhida');
    c.igual(m.db.get('SELECT COUNT(*) AS n FROM prazos WHERE caso_id = ?', id).n, prazosAntes + 1, 'Novo prazo: só um prazo novo');
    c.igual(await quantos(n, 'main#tela tr[data-a="pastas.prazo"]'), base.prazos.length + 1, 'Novo prazo: aparece na tabela');
    c.igual(await selo('prazos'), '2', 'Novo prazo: o selo do menu conta dois prazos em curso');
    // diligência entregue pela parceira: o documento sai pela rota da pasta
    const entregue = await n.baixar(() => p.click('main#tela [data-a="pastas.baixar-diligencia"]'));
    c.ok(/\.pdf$/.test(entregue.nome) && entregue.bytes.subarray(0, 5).toString('latin1') === '%PDF-', `Diligência: o documento entregue baixa (${entregue.nome})`);
    const DILIG = Number(IDS.funis['Diligências da parceira']);
    const diligencias = () => [...m.f.negocios.values()].filter((d) => Number(d.CATEGORY_ID) === DILIG && Number(d[dx('CASO')]) === id);
    const antes = diligencias().length;
    await p.click('main#tela [data-a="pastas.diligencia-nova"]');
    c.ok(await comTexto(n, MODAL, 'Criar prazo para parceira'), 'Criar prazo para parceira: abre o formulário');
    await preencher(n, 'titulo', 'Comprovante de renda atualizado');
    await preencher(n, 'pedido', 'Enviar o holerite dos últimos três meses, legível.');
    await preencher(n, 'itens', 'Holerite de outubro\nHolerite de novembro');
    await preencher(n, 'vence', await diaUtil(n, 5));
    await enviar(n);
    await feito(n, 'Pedido enviado à parceira pelo Portal', 'Criar prazo para parceira');
    c.igual(diligencias().length, antes + 1, 'Criar prazo para parceira: nasce a diligência no funil da parceira, ligada ao caso');
    c.ok(await comTexto(n, 'main#tela .pastas-corpo', 'Holerite de novembro: falta'), 'Criar prazo para parceira: a diligência aparece com os documentos que faltam');
    await imagem(n, 'pasta-905-prazos-1500.png');
    const primeiro = await atributo(n, 'main#tela tr[data-a="pastas.prazo"]', 'data-id');
    c.ok(await navegar(n, () => p.click('main#tela tr[data-a="pastas.prazo"]'), `#prazo/${primeiro}`), 'Prazos: clicar na linha abre a tela do prazo');

    // ----- Documentos -----
    await n.ir(`#pasta/${id}/documentos`);
    c.igual(await atributo(n, menu(id, 'documentos'), 'aria-current'), 'page', 'Documentos: a seção fica marcada no menu');
    c.igual(await quantos(n, 'main#tela .pastas-corpo .dx-cartao:first-child tbody tr'), k.docs.total, 'Documentos: o checklist item a item');
    const doc = await n.baixar(() => p.click('main#tela .pastas-corpo .dx-cartao:first-child [data-a="pastas.baixar"]'));
    c.ok(/\.pdf$/.test(doc.nome) && doc.bytes.subarray(0, 5).toString('latin1') === '%PDF-', `Documentos: o arquivo do checklist baixa (${doc.nome})`);
    const blocos = await p.locator('main#tela .pastas-drive h3 > span').allInnerTexts();
    c.igual(blocos, base.documentos.categorias.map((x) => `${x.categoria} (${x.total})`), 'Documentos: as categorias da pasta do Drive com a contagem');
    c.igual(await quantos(n, 'main#tela [data-a="pastas.anexar"]'), 5, 'Documentos: "Anexar" nas cinco categorias em que o escritório anexa');
    c.igual(await categoria(n, 'Indicação e termos aceitos').locator('[data-a="pastas.anexar"]').count(), 0, 'Documentos: sem "Anexar" em "Indicação e termos aceitos" (só o Portal grava ali)');
    const decisao = await n.baixar(() => categoria(n, 'Juízo e decisões').locator('[data-a="pastas.baixar"]').first().click());
    c.ok(decisao.bytes.subarray(0, 5).toString('latin1') === '%PDF-', `Documentos: arquivo do Drive baixa (${decisao.nome})`);
    const protocolos = base.documentos.categorias.find((x) => x.categoria === 'Protocolos').total;
    await n.escolherArquivo(() => acionar(n, 'main#tela [data-a="pastas.anexar"][data-categoria="Protocolos"]'), { nome: 'Protocolo da réplica.pdf', bytes: pdfMinimo('protocolo da réplica') });
    await feito(n, 'Protocolo da réplica.pdf anexado em "Protocolos"', 'Anexar');
    c.igual(await categoria(n, 'Protocolos').locator('h3 > span').innerText().catch(() => ''), `Protocolos (${protocolos + 1})`, 'Anexar: a categoria ganha o arquivo');
    c.ok([...m.f.arquivos.values()].some((a) => a.NAME === 'Protocolo da réplica.pdf'), 'Anexar: o arquivo está no Drive do Bitrix24');
    c.igual(await selo('documentos'), String(base.documentos.total + 1), 'Anexar: o selo de documentos do menu conta o novo');
    await imagem(n, 'pasta-905-documentos-1500.png');

    // ----- IA Caroline (seção) -----
    c.ok(await navegar(n, () => p.click(menu(id, 'ia')), `#pasta/${id}/ia`), 'menu: "IA Caroline" abre a seção');
    const nc = await texto(n, 'main#tela .dx-nc');
    c.ok(nc.includes('não conectado') && nc.includes('WhatsApp Business') && nc.includes('dado de exemplo'), 'IA Caroline: "não conectado", o que falta e que a conversa é de exemplo');
    c.igual(await quantos(n, '#pastas-ia'), 1, 'IA Caroline: a conversa aparece uma vez só (sem repetir no pé)');
    c.igual(await quantos(n, `main#tela .dx-nc ${ACAO('anuencia')}`), 0, 'IA Caroline: sem atalho de anuência numa pasta que não espera anuência');

    // ----- Jurisprudências -----
    c.ok(await navegar(n, () => p.click(menu(id, 'jurisprudencias')), `#pasta/${id}/jurisprudencias`), 'menu: "Jurisprudências" abre a seção');
    const juris = (await api(n, `/api/pastas/abrir?id=${id}&secao=jurisprudencias&base=0`)).jurisprudencias;
    c.igual(await quantos(n, 'main#tela .pastas-corpo tbody tr'), juris.total, 'Jurisprudências: as do acervo para a tese da pasta');
    c.igual(await selo('jurisprudencias'), String(juris.total), 'Jurisprudências: lido o acervo, o menu mostra o número');
    const noAcervo = await atributo(n, 'main#tela a.dx-bt[href^="#acervo/"]', 'href');
    c.ok(!!noAcervo && noAcervo.startsWith('#acervo/jurisprudencias?') && new URLSearchParams(noAcervo.split('?')[1]).get('busca') === k.tese, `Jurisprudências: "Abrir no acervo" com a tese na busca (veio ${noAcervo})`);
    c.ok(await navegar(n, () => p.click('main#tela a.dx-bt[href^="#acervo/"]'), '#acervo/jurisprudencias?busca='), 'Jurisprudências: "Abrir no acervo" leva ao acervo');

    // ----- Chamados, anotações e conferência -----
    await n.ir(`#pasta/${id}/chamados`);
    c.ok((await texto(n, 'main#tela .pastas-corpo')).includes('Nenhum chamado da parceira sobre este caso.'), 'Chamados: pasta sem chamado diz isso');
    c.ok(await navegar(n, () => p.click(menu(id, 'anotacoes')), `#pasta/${id}/anotacoes`), 'menu: "Anotações internas" abre a seção');
    c.ok((await texto(n, 'main#tela .pastas-corpo')).includes('Só a equipe DEXSATA vê. Nunca aparecem para a parceira nem para o cliente.'), 'Anotações: diz que a parceira nunca vê');
    await p.fill('form[data-f="pastas.anotar"] textarea[name="texto"]', 'ok');
    await p.click('form[data-f="pastas.anotar"] button[type=submit]');
    c.ok(await comTexto(n, 'form[data-f="pastas.anotar"]', 'pelo menos 3'), 'Anotação curta demais: a tela recusa antes de enviar');
    const nota = 'Cliente prefere mensagem; nunca ligar de manhã.';
    await p.fill('form[data-f="pastas.anotar"] textarea[name="texto"]', nota);
    await acionar(n, 'form[data-f="pastas.anotar"] button[type=submit]');
    await feito(n, 'Anotação salva', 'Anotação interna');
    c.igual(m.db.all("SELECT texto, quem_id FROM eventos WHERE caso_id = ? AND tipo = 'anotacao'", id), [{ texto: nota, quem_id: '905' }], 'Anotação interna: fica no histórico do caso, como anotação');
    c.ok(await comTexto(n, 'main#tela .pastas-corpo .dx-tempo', nota), 'Anotação interna: aparece na lista');
    await n.ir(`#pasta/${id}/conferir`);
    c.ok((await texto(n, 'main#tela .pastas-corpo')).includes('A conferência vale na etapa "Com o advogado · conferência"'), 'Conferir numa pasta já protocolada: diz quando a conferência vale');
    c.igual(await atributo(n, menu(id, 'documentos'), 'aria-current'), 'page', 'Conferir: o menu marca "Documentos"');

    // ----- larguras -----
    await n.ir(`#pasta/${id}`);
    for (const largura of [1070, 820]) {
      await n.largura(largura);
      c.ok(await semTransbordo(n), `#pasta a ${largura} px: nada vaza para os lados`);
      if (largura === 1070) await imagem(n, 'pasta-905-1070.png');
    }
    await n.ir(`#pasta/${id}/documentos`);
    c.ok(await semTransbordo(n), '#pasta/documentos a 820 px: nada vaza para os lados');
    await n.largura(1500);

    // ----- trilha vinda dos prazos -----
    await n.ir('#prazos');
    await n.ir(`#pasta/${id}`);
    c.ok((await texto(n, 'main#tela .dx-trilha')).startsWith('Meus prazos') && (await atributo(n, 'main#tela .dx-trilha a', 'href')) === '#prazos', '#pasta vinda de "Meus prazos": a trilha começa em "Meus prazos" (página 13)');
    c.ok(await navegar(n, () => emCurso.click(), `#prazo/${base.prazoEmCurso.id}`), '"Abrir prazo em curso" leva à tela do prazo');

    // ----- conferência: aceitar (1003), reprovar recusado e devolver (1004) -----
    await n.ir('#pasta/1003');
    c.ok(await navegar(n, () => p.click('main#tela a.dx-bt[href="#pasta/1003/conferir"]'), '#pasta/1003/conferir'), 'Pasta em conferência: "Conferir a pasta" abre a conferência');
    const conf = await api(n, '/api/pastas/abrir?id=1003&secao=conferir');
    const limite = await p.evaluate((d) => window.DX.fmt.data(d), conf.apoio.limitePrevisto);
    const decide = await texto(n, 'main#tela .pastas-corpo');
    c.ok(decide.includes('Conferência da pasta') && decide.includes('Decisão da conferência'), 'Conferência: checklist e decisão');
    c.ok(decide.includes(`Limite de protocolo: ${limite} (${conf.apoio.diasProtocolo} dias úteis a partir de hoje)`), `Conferência: o aceite mostra o limite de protocolo (${limite})`);
    const conferido = await n.baixar(() => p.click('main#tela .pastas-corpo [data-a="pastas.baixar"]'));
    c.ok(conferido.bytes.subarray(0, 5).toString('latin1') === '%PDF-', 'Conferência: cada documento baixa para conferir');
    await imagem(n, 'pasta-905-conferir-1500.png');
    await p.click(acao('aceitar-pasta'));
    c.ok(await comTexto(n, MODAL, `O limite de protocolo fica em ${limite}`), 'Aceitar: a confirmação repete o limite de protocolo');
    await acionar(n, SIM);
    await feito(n, 'Pasta aceita: ela está em "Aprovada · em elaboração"', 'Aceitar a pasta');
    c.ok(naEtapa(m, 1003, 'Aprovada · em elaboração'), 'Aceitar a pasta: a etapa muda no Bitrix24');
    c.igual(m.db.get('SELECT tipo, data_fatal FROM prazos WHERE caso_id = 1003 ORDER BY id DESC'), { tipo: 'Petição inicial', data_fatal: conf.apoio.limitePrevisto }, 'Aceitar a pasta: nasce o prazo da peça no limite mostrado');
    await n.ir('#pasta/1004/conferir');
    c.ok((await texto(n, 'main#tela .dx-cab-chips')).includes('Urgente'), 'Pasta urgente: chip vermelho "Urgente" no topo');
    await p.click(acao('reprovar'));
    c.ok(await comTexto(n, MODAL, 'Motivo da reprovação'), 'Reprovar: abre o formulário');
    await preencher(n, 'motivo', 'curto');
    await enviar(n);
    c.ok(await erroNoModal(n, 'pelo menos 10'), 'Reprovar com motivo curto: a tela recusa');
    await p.click(`${MODAL} [data-dx-nao]`);
    c.ok(await semModal(n) && naEtapa(m, 1004, 'Com o advogado · conferência'), 'Reprovar cancelado: nada muda');
    await p.click(acao('devolver-pasta'));
    await preencher(n, 'orientacao', 'O comprovante de residência está ilegível: enviar outro, dos últimos 90 dias.');
    await enviar(n);
    await feito(n, 'A pasta está em "Devolvida · complementar documentos"', 'Devolver à parceira');
    c.ok(naEtapa(m, 1004, 'Devolvida · complementar documentos'), 'Devolver à parceira: a etapa muda no Bitrix24');

    // ----- protocolar (1048) e encerrar (1058) -----
    await n.ir('#pasta/1048');
    await p.click(acao('protocolar'));
    await preencher(n, 'processo', '1234');
    await preencher(n, 'tribunal', 'TJRS · 3ª Vara Cível de Porto Alegre');
    await enviar(n);
    c.ok(await esperar(n, () => { const e = document.querySelector('.dx-modal .dx-pergunta-e'); return !!e && !e.hidden && e.textContent.length > 5; }), 'Registrar protocolo com número torto: o servidor recusa e a tela mostra o motivo no formulário');
    await preencher(n, 'processo', '5001234-59.2026.8.21.0001');
    await enviar(n);
    await feito(n, 'A pasta está em "Protocolada · processo ativo"', 'Registrar protocolo');
    c.ok(naEtapa(m, 1048, 'Protocolada · processo ativo') && m.f.negocios.get(1048)[dx('PROCESSO')] === '5001234-59.2026.8.21.0001', 'Registrar protocolo: etapa e número do processo no Bitrix24');
    await n.ir('#pasta/1058/processo');
    await p.click(acao('encerrar'));
    await escolher(n, 'resultado', 'Acordo');
    await preencher(n, 'motivo', 'Acordo homologado em audiência de conciliação.');
    await enviar(n);
    await feito(n, 'A pasta está em "Encerrada com êxito"', 'Encerrar caso');
    c.ok(naEtapa(m, 1058, 'Encerrada com êxito'), 'Encerrar caso: a etapa muda no Bitrix24');
    c.ok((await texto(n, 'main#tela .pastas-corpo')).includes('Acordo'), 'Encerrar caso: o resultado aparece no processo');
    c.igual(await quantos(n, 'main#tela [data-a="pastas.acao"]'), 0, 'Encerrar caso: a pasta encerrada não tem mais ações');

    // ----- chamados da parceira (1006) e pasta única -----
    await n.ir('#pasta/1006/chamados');
    const ch = (await api(n, '/api/pastas/abrir?id=1006&secao=chamados')).chamados[0];
    c.ok(await navegar(n, () => p.click('main#tela tr[data-a="pastas.chamado"]'), `chamado=${ch.id}`), 'Chamados: clicar no chamado abre a conversa');
    c.ok((await texto(n, '#pastas-chamado h2')).includes(`${ch.numero} · ${ch.assunto}`), 'Chamados: o chamado aberto com número e assunto');
    const resp = 'Serve o holerite dos últimos três meses ou a declaração do IR.';
    await p.fill('form[data-f="pastas.chamado-responder"] textarea[name="texto"]', resp);
    await acionar(n, 'form[data-f="pastas.chamado-responder"] button[type=submit]');
    await feito(n, 'Resposta enviada à parceira pelo Portal', 'Responder chamado');
    c.ok(comentarios(m, ch.id).some((x) => x.endsWith(resp)), 'Responder chamado: a resposta vai para o chamado no Bitrix24 (o Portal mostra à parceira)');
    c.ok(await comTexto(n, '#pastas-chamado', resp), 'Responder chamado: a resposta aparece na conversa');
    await p.click('#pastas-chamado [data-a="pastas.chamado-resolver"]');
    await acionar(n, SIM);
    await feito(n, 'Chamado resolvido', 'Resolver chamado');
    c.ok(naEtapa(m, ch.id, 'Resolvido', 'Chamados'), 'Resolver chamado: o chamado fecha no Bitrix24');
    c.ok(await comTexto(n, '#pastas-chamado', 'Chamado fechado: não recebe mais resposta.'), 'Resolver chamado: a conversa fica fechada');
    await n.ir('#pasta/1006/resumo');
    c.ok(await navegar(n, () => p.click('main#tela a.dx-ficha[href="#pasta/1057"], main#tela a[href="#pasta/1057"]'), '#pasta/1057'), 'Pasta única: o outro caso do mesmo cliente abre a pasta dele');

    const problemas = await n.problemas([/status of 400/]);          // o número de processo torto, recusado de propósito
    c.ok(!problemas.length, `advogada: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

/* ───── coordenação técnica: lista com busca e filtros, precificar, distribuir, redistribuir, reprovar ───── */

async function coordenacaoTecnica() {
  const n = await comExemplo({ persona: 902, rota: '#pastas' });
  try {
    const p = n.pagina, m = n.exemplo;
    const lista = await api(n, '/api/pastas/lista');
    const LINHA = 'main#tela tr[data-a="pastas.abrir"]';
    c.igual(await texto(n, 'main#tela h1'), 'Pastas dos clientes', '#pastas: título');
    c.ok((await texto(n, 'main#tela .dx-cartao h2')).startsWith(`${lista.itens.length} pastas`), '#pastas: o cartão conta as pastas');
    c.igual(await linhas(n, LINHA), lista.itens.map((i) => i.id), '#pastas: uma linha por pasta, na ordem do servidor');
    const ordem = lista.itens.map((i) => (i.etapaTipo === 'A' || i.etapa === 'Cliente respondeu NÃO' ? 0 : 1));
    c.ok(ordem.every((x, i) => !i || x >= ordem[i - 1]) && ordem.includes(1), '#pastas: as em andamento vêm antes das encerradas');
    const cabecalho = await p.locator('main#tela thead th').allInnerTexts();
    c.igual(cabecalho, ['Cliente', 'CPF', 'Etapa', 'Parceira', 'Advogado', 'Entrada', 'Documentos'], '#pastas: colunas da lista (com advogado para a coordenação)');
    const primeira = lista.itens[0];
    c.ok((await texto(n, `${LINHA} td:first-child`)).includes(`${primeira.numero} · ${primeira.tese}`), '#pastas: número do caso e tese sob o nome do cliente');
    c.ok(semLixo(await texto(n, 'main#tela')), '#pastas: sem undefined/null na lista');
    await imagem(n, 'pastas-902-1500.png');

    // busca por nome, número e CPF completo
    const buscar = async (valor) => { await p.fill('main#tela input[name="busca"]', valor); return navegar(n, () => p.click('main#tela form[data-f="pastas.filtrar"] button[type=submit]'), `busca=${valor}`); };
    c.ok(await buscar('Carla'), 'Buscar por nome: o endereço guarda a busca');
    const carlas = await p.$$eval(`${LINHA} td:first-child`, (l) => l.map((x) => x.innerText));
    c.ok((await linhas(n, LINHA)).includes(1003) && carlas.every((x) => x.includes('Carla')), 'Buscar por nome: acha a pasta de Carla, e só pastas com esse nome');
    c.igual(await p.locator('main#tela input[name="busca"]').inputValue(), 'Carla', 'Buscar por nome: a busca continua escrita');
    // O ano do número é o da entrada do caso, que o exemplo põe perto de hoje: em janeiro de 2027 já é SOL-2027-0981.
    const numeroDaCarla = (lista.itens.find((i) => i.id === 1003) || {}).numero || '';
    c.ok(/^SOL-\d{4}-0981$/.test(numeroDaCarla) && await buscar(numeroDaCarla), `Buscar por número do caso (${numeroDaCarla})`);
    c.igual(await linhas(n, LINHA), [1003], 'Buscar por número do caso: acha a pasta');
    const cpf = String(m.f.contatos.get(Number(m.f.negocios.get(1003).CONTACT_ID))[CPF]).replace(/\D/g, '');
    const comPontos = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
    c.ok(await buscar(comPontos), 'Buscar por CPF completo');
    c.igual(await linhas(n, LINHA), [1003], 'Buscar por CPF completo: acha a pasta do cliente');
    c.ok(!(await texto(n, 'main#tela tbody')).includes(comPontos), 'Buscar por CPF: a lista continua com o CPF mascarado');
    await p.fill('main#tela input[name="busca"]', 'C');
    await p.click('main#tela form[data-f="pastas.filtrar"] button[type=submit]');
    c.ok(await comTexto(n, 'main#tela form[data-f="pastas.filtrar"]', 'pelo menos 2'), 'Busca de uma letra: a tela recusa antes de perguntar ao servidor');
    await limparAvisos(n);
    const aqui = await endereco(n);
    await p.selectOption('main#tela select[name="etapa"]', 'Rascunho');
    c.ok(await avisou(n, 'Buscar: escreva pelo menos 2 caracteres.'), 'Trocar um filtro com a busca de uma letra: a tela avisa');
    c.igual(await endereco(n), aqui, 'Trocar um filtro com a busca de uma letra: a tela não sai do lugar');
    await p.fill('main#tela input[name="busca"]', 'Ninguém com este nome');
    c.ok(await navegar(n, () => p.click('main#tela form[data-f="pastas.filtrar"] button[type=submit]'), 'busca=Ningu'), 'Busca sem resultado');
    c.ok((await texto(n, 'main#tela .dx-vazio')).includes('Nada encontrado'), 'Busca sem resultado: diz que nada foi encontrado');
    c.ok(await navegar(n, () => p.click('main#tela a.dx-bt[href="#pastas"]'), '#pastas'), '"Limpar" volta à lista inteira');
    c.igual((await linhas(n, LINHA)).length, lista.itens.length, '"Limpar": todas as pastas de novo');

    // filtros (cada troca filtra sozinha; os filtros se somam)
    const coluna = (i) => p.$$eval(`${LINHA} td:nth-child(${i})`, (l) => l.map((x) => x.innerText.trim()));
    const filtrar = (nome, valor, trecho) => navegar(n, () => p.selectOption(`main#tela select[name="${nome}"]`, valor), trecho);
    c.ok(await filtrar('etapa', 'Aguardando distribuição', 'etapa=Aguardando distribuição'), 'Filtro de etapa');
    let col = await coluna(3);
    c.ok(col.length > 1 && col.every((x) => x === 'Aguardando distribuição'), `Filtro de etapa: só "Aguardando distribuição" (${col.length})`);
    c.ok(await filtrar('tese', 'Revisão de empréstimos', 'tese=Revisão de empréstimos'), 'Filtro de tese somado ao de etapa');
    const etapas = await coluna(3), clientes = await coluna(1);
    c.ok(clientes.length > 0 && clientes.length < col.length && clientes.every((x) => x.endsWith('· Revisão de empréstimos')) && etapas.every((x) => x === 'Aguardando distribuição'), 'Filtros de etapa e tese se somam');
    c.ok(await navegar(n, () => p.click('main#tela a.dx-bt[href="#pastas"]'), '#pastas'), '"Limpar" tira os filtros');
    c.ok(await filtrar('advogado', '905', 'advogado=905'), 'Filtro de advogado');
    col = await coluna(5);
    c.ok(col.length > 1 && col.every((x) => x === 'Dra. Beatriz Lopes'), `Filtro de advogado: só as da Dra. Beatriz (${col.length})`);
    await n.ir('#pastas');
    const ponte = lista.opcoes.parceiras.find((x) => x.nome === 'Ponte Revisional');
    c.ok(await filtrar('parceira', String(ponte.id), `parceira=${ponte.id}`), 'Filtro de parceira');
    col = await coluna(4);
    c.ok(col.length > 1 && col.every((x) => x === 'Ponte Revisional'), `Filtro de parceira: só as da Ponte Revisional (${col.length})`);
    c.ok(await navegar(n, () => p.click(`${LINHA}`), '#pasta/'), 'Clicar numa linha abre a pasta');

    // larguras da lista
    await n.ir('#pastas');
    for (const largura of [1070, 820]) {
      await n.largura(largura);
      c.ok(await semTransbordo(n), `#pastas a ${largura} px: nada vaza para os lados (a tabela rola por dentro)`);
      if (largura === 1070) await imagem(n, 'pastas-902-1070.png');
    }
    await n.largura(1500);

    // precificar (1013: defesa, sem cliente — o título é o do negócio)
    await n.ir('#pasta/1013');
    c.ok((await texto(n, 'main#tela h1')).startsWith('Defesa'), 'Pasta de defesa sem cliente: o título é o do caso');
    await p.click(acao('precificar'));
    await preencher(n, 'valor', '0');
    await enviar(n);
    c.ok(await erroNoModal(n, 'O valor mínimo é'), 'Precificar com zero: a tela recusa');
    await preencher(n, 'valor', '2.500,50');
    await enviar(n);
    await feito(n, 'A pasta está em "Orçamento para aprovar"', 'Precificar');
    c.ok(naEtapa(m, 1013, 'Orçamento para aprovar'), 'Precificar: a etapa muda no Bitrix24');
    c.igual((await api(n, '/api/pastas/abrir?id=1013&secao=resumo')).caso.orcamento.valor, 2500.5, 'Precificar: o valor gravado é o digitado');

    // distribuir (1039), vendo a carga de cada advogado
    await n.ir('#pasta/1039');
    await p.click(acao('distribuir'));
    c.ok(await comTexto(n, MODAL, 'prazos em curso'), 'Distribuir: cada advogado aparece com a carga');
    await escolher(n, 'advogadoId', '905');
    await enviar(n);
    await feito(n, 'A pasta está em "Com o advogado · conferência"', 'Distribuir');
    c.ok(naEtapa(m, 1039, 'Com o advogado · conferência') && String(m.f.negocios.get(1039)[dx('ADVOGADO')]) === '905', 'Distribuir: etapa e advogado no Bitrix24');

    // redistribuir (1043, da Dra. Juliana) pelo Resumo
    await n.ir('#pasta/1043/resumo');
    await p.click(acao('redistribuir'));
    c.igual(await quantos(n, `${MODAL} input[name="advogadoId"][value="909"]`), 0, 'Redistribuir: o advogado atual não aparece na lista');
    await escolher(n, 'advogadoId', '907');
    await enviar(n);
    await feito(n, 'Feito.', 'Redistribuir');
    c.igual(String(m.f.negocios.get(1043)[dx('ADVOGADO')]), '907', 'Redistribuir: o novo advogado no Bitrix24');
    c.ok((await texto(n, 'main#tela .dx-cab-chips')).includes('Dra. Renata Moura'), 'Redistribuir: o chip do advogado muda');

    // reprovar (1042) pela conferência
    await n.ir('#pasta/1042/conferir');
    await p.click(acao('reprovar'));
    await preencher(n, 'motivo', 'Documentos incompatíveis com a tese indicada.');
    await enviar(n);
    await feito(n, 'A pasta está em "Reprovada"', 'Reprovar');
    c.ok(naEtapa(m, 1042, 'Reprovada'), 'Reprovar: a etapa muda no Bitrix24');

    // anuência SIM registrada à mão (1005), com a prova de como o cliente respondeu
    await n.ir('#pasta/1005');
    await p.click(acao('anuencia'));
    await escolher(n, 'resposta', 'anuencia-sim');
    await preencher(n, 'como', 'por tel');
    await enviar(n);
    c.ok(await erroNoModal(n, 'No SIM, descreva como o cliente respondeu'), 'Anuência SIM sem dizer como: a tela recusa');
    await preencher(n, 'como', 'Confirmou por telefone à coordenação às 9h12.');
    await enviar(n);
    await feito(n, 'Anuência registrada: o pedido seguiu para "Aguardando distribuição"', 'Anuência SIM');
    c.ok(naEtapa(m, 1005, 'Aguardando distribuição'), 'Anuência SIM: a etapa muda no Bitrix24');

    // desfazer a anuência e cancelar, pelo Resumo
    await n.ir('#pasta/1005/resumo');
    await p.click(acao('desfazer-anuencia'));
    await preencher(n, 'motivo', 'O SIM era de outro cliente.');
    await enviar(n);
    await feito(n, 'A pasta está em "Aguardando anuência do cliente"', 'Desfazer anuência');
    await p.click(acao('cancelar'));
    await preencher(n, 'motivo', 'O cliente desistiu de entrar com a ação.');
    await enviar(n);
    await feito(n, 'A pasta está em "Cancelada"', 'Cancelar indicação');
    c.ok(naEtapa(m, 1005, 'Cancelada'), 'Cancelar indicação: a etapa muda no Bitrix24');
    // corrigir o valor do orçamento (1013, precificado acima)
    await n.ir('#pasta/1013/resumo');
    await p.click(acao('corrigir-orcamento'));
    await preencher(n, 'valor', '2.700,00');
    await enviar(n);
    await feito(n, 'Valor do orçamento corrigido.', 'Corrigir valor');
    c.igual((await api(n, '/api/pastas/abrir?id=1013&secao=resumo')).caso.orcamento.valor, 2700, 'Corrigir valor: o valor novo está gravado');
    // corrigir o contato (1039)
    await n.ir('#pasta/1039/resumo');
    await p.click('main#tela [data-a="pastas.contato"]');
    await preencher(n, 'telefone', '(51) 98765-4321');
    await enviar(n);
    await feito(n, 'Contato corrigido.', 'Corrigir contato');
    c.ok((await texto(n, 'main#tela')).includes('98765-4321'), 'Corrigir contato: o telefone novo aparece na ficha');
    // corrigir o número do processo e encerrar com os prazos em aberto (a pasta da Dra. Beatriz)
    await n.ir(`#pasta/${V.casoId}/processo`);
    await p.click(acao('corrigir-processo'));
    await preencher(n, 'processo', '0005678-26.2026.8.21.0001');
    await enviar(n);
    await feito(n, 'Número do processo corrigido.', 'Corrigir número');
    c.ok((await texto(n, 'main#tela')).includes('0005678-26.2026.8.21.0001'), 'Corrigir número: o processo mostra o número novo');
    await p.click(acao('encerrar'));
    c.ok(await comTexto(n, MODAL, 'Cancelar também:') && await p.isChecked(`${MODAL} input[name="cancelarPrazos"]`), 'Encerrar: diz quantos prazos estão em aberto, com a caixa marcada');
    await escolher(n, 'resultado', 'Sem êxito');
    await preencher(n, 'motivo', 'Sentença de improcedência transitada em julgado.');
    await enviar(n);
    await feito(n, 'A pasta está em "Encerrada sem êxito"', 'Encerrar');
    c.igual(m.db.get("SELECT COUNT(*) AS n FROM prazos WHERE caso_id = ? AND status IN ('aberto', 'com_supervisor')", V.casoId).n, 0, 'Encerrar: nenhum prazo do caso ficou em aberto');
    c.igual(await quantos(n, acao('reabrir-caso')), 0, 'Reabrir caso: a coordenação técnica não vê');

    // id de pasta trabalhista: vai para a tela dela; id que não existe: "Pasta não encontrada"
    await n.ir('#pasta/1002');
    c.ok(await esperar(n, () => location.hash === '#trabalhista/1002'), 'Pasta trabalhista aberta por #pasta: vai para #trabalhista/1002');
    await n.pronto().catch(() => {});
    for (const errado of ['999999', 'abc']) {
      await n.ir(`#pasta/${errado}`);
      c.igual(await texto(n, 'main#tela h1'), 'Pasta não encontrada', `#pasta/${errado}: "Pasta não encontrada"`);
    }
    c.igual(await atributo(n, 'main#tela .dx-vazio a.dx-bt', 'href'), '#pastas', '"Pasta não encontrada": botão "Ver as pastas"');

    const problemas = await n.problemas([/status of 404/]);
    c.ok(!problemas.length, `coordenação técnica: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

/* ───── coordenação administrativa: só lê, mas registra a anuência ───── */

async function coordenacaoAdministrativa() {
  const n = await comExemplo({ persona: 903, rota: `#pasta/${V.casoId}/prazos` });
  try {
    const p = n.pagina, m = n.exemplo, id = V.casoId;
    c.igual(await quantos(n, 'main#tela [data-a="pastas.prazo-novo"], main#tela [data-a="pastas.diligencia-nova"]'), 0, 'coordenação administrativa: sem "Novo prazo" nem "Criar prazo para parceira"');
    await n.ir(`#pasta/${id}/documentos`);
    c.igual(await quantos(n, 'main#tela [data-a="pastas.anexar"]'), 0, 'coordenação administrativa: sem "Anexar"');
    const d = await n.baixar(() => p.click('main#tela [data-a="pastas.baixar"]'));
    c.ok(d.bytes.subarray(0, 5).toString('latin1') === '%PDF-', 'coordenação administrativa: baixa os documentos');
    await n.ir(`#pasta/${id}/anotacoes`);
    c.igual(await quantos(n, 'form[data-f="pastas.anotar"]'), 0, 'coordenação administrativa: lê as anotações, sem formulário');
    await n.ir(`#pasta/${id}/resumo`);
    c.ok((await texto(n, 'main#tela .pastas-corpo')).includes('Nenhuma ação do seu perfil nesta etapa.'), 'coordenação administrativa: o resumo diz que não há ação do perfil');

    // anuência NÃO (1027) e, depois, o SIM pelo atalho da seção IA Caroline
    await n.ir('#pasta/1027');
    await p.click(acao('anuencia'));
    await escolher(n, 'resposta', 'anuencia-nao');
    await preencher(n, 'como', 'Disse que não conhece a parceira.');
    await enviar(n);
    await feito(n, 'Resposta NÃO registrada', 'Anuência NÃO');
    c.ok(naEtapa(m, 1027, 'Cliente respondeu NÃO'), 'Anuência NÃO: o pedido fica pendente em "Cliente respondeu NÃO"');
    c.ok((await texto(n, 'main#tela .dx-cab-chips')).includes('Cliente respondeu NÃO'), 'Anuência NÃO: o chip vermelho da resposta');
    await n.ir('#pasta/1027/ia');
    const atalho = `main#tela .dx-nc ${ACAO('anuencia')}`;
    c.igual(await quantos(n, atalho), 1, 'IA Caroline sem WhatsApp: atalho para registrar a anuência num pedido que espera resposta');
    await p.click(atalho);
    c.igual(await p.locator(`${MODAL} input[name="resposta"]:checked`).getAttribute('value').catch(() => null), 'anuencia-sim', 'Depois do NÃO, só o SIM cabe e já vem marcado');
    await preencher(n, 'como', 'Esclareceu por telefone e concordou com a ação.');
    await enviar(n);
    await feito(n, 'Anuência registrada', 'Anuência SIM depois do NÃO');
    c.ok(naEtapa(m, 1027, 'Aguardando distribuição'), 'Anuência SIM depois do NÃO: segue para a distribuição');

    const problemas = await n.problemas();
    c.ok(!problemas.length, `coordenação administrativa: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

/* ───── comercial: não tem o módulo indicacoes, então o item "Pastas dos clientes" nem aparece no menu ───── */

async function comercial() {
  const n = await comExemplo({ persona: 906, rota: '#pastas' });
  try {
    c.ok(!(await quantos(n, 'nav#menu a[data-m="pastas"]')), 'comercial: o item "Pastas dos clientes" não aparece no menu');
    c.ok((await texto(n, 'main#tela')).includes('O seu perfil não tem acesso a'), 'comercial em #pastas: a casca diz que o perfil não acessa');
    await n.ir(`#pasta/${V.casoId}`);
    c.ok((await texto(n, 'main#tela')).includes('O seu perfil não tem acesso a') && !(await quantos(n, 'main#tela .pastas-menu, main#tela .dx-cab-chips')), 'comercial em #pasta: nada da pasta aparece');
    const problemas = await n.problemas([/status of 403/]);
    c.ok(!problemas.length, `comercial: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

/* ───── sem dados de exemplo (Bitrix24 de mentira vazio, como está o CRM do cliente) ───── */

async function semExemplo() {
  let n = await abrir({ real: true, rota: '#pastas', modulos: MODULOS });
  try {
    const p = n.pagina;
    const vazio = await texto(n, 'main#tela .dx-vazio');
    c.ok(vazio.includes('Nenhuma pasta ainda') && vazio.includes('Portal do Parceiro'), '#pastas sem dados: vazio digno, que diz de onde as pastas vêm');
    c.ok(semLixo(await texto(n, 'main#tela')), '#pastas sem dados: sem undefined/null');
    await imagem(n, 'pastas-real-1500.png');
    // o Bitrix24 fora do ar: a tela diz o que houve e oferece "Tentar de novo"
    n.f.falhar('crm.deal.list', 1);
    await calado(() => n.ir('#pastas'));
    const erro = await texto(n, 'main#tela .dx-erro-cx');
    c.ok(erro.includes('O Bitrix24 não respondeu') && erro.includes('Tentar de novo'), '#pastas com o Bitrix24 fora do ar: erro claro com "Tentar de novo"');
    await p.click('main#tela .dx-erro-cx button');
    c.ok(await esperar(n, () => !!document.querySelector('main#tela .dx-vazio') && document.body.dataset.pronto === '1'), '"Tentar de novo" abre a lista');

    // uma pasta recém-chegada, ainda sem nada: cada seção com o seu vazio
    const empresa = [...n.f.empresas.keys()][0];
    const contato = n.f.contato({ nome: 'Cliente Recém Chegado', cpf: '11144477735' });
    const id = n.f.novo('Indicações', 'Com o advogado · conferência', {
      TITLE: 'Cliente Recém Chegado — Revisão de veículos', NUMERO: 'SOL-2026-0001', TESE: 'Revisão de veículos', CONTACT_ID: contato, COMPANY_ID: empresa,
      ADVOGADO: '905', ASSIGNED_BY_ID: 905, ENVEM: new Date().toISOString(),
    });
    await n.ir(`#pasta/${id}`);
    c.igual(await texto(n, 'main#tela h1'), 'Cliente Recém Chegado', 'pasta nova sem dados: abre');
    c.ok((await texto(n, '#pastas-hist')).includes('Caso criado'), 'pasta nova: o histórico começa com a criação do caso, lida do Bitrix24');
    c.igual(await quantos(n, '#pastas-ia'), 0, 'pasta nova: sem conversa da IA no pé');
    const vazios = {
      prazos: 'Nenhum prazo neste caso ainda.', ia: 'A conversa da IA Caroline com o cliente aparece aqui quando o WhatsApp estiver conectado',
      jurisprudencias: 'Revisão de veículos', processo: 'O processo aparece aqui depois do protocolo',
      chamados: 'Nenhum chamado da parceira sobre este caso.', anotacoes: 'Nenhuma anotação interna neste caso.', resumo: 'Nenhum outro caso de Cliente Recém Chegado',
      documentos: 'Checklist de documentos', conferir: 'Decisão da conferência',
    };
    for (const [secao, trecho] of Object.entries(vazios)) {
      await n.ir(`#pasta/${id}/${secao}`);
      const t = await texto(n, 'main#tela');
      c.ok(t.includes(trecho) && semLixo(t), `pasta nova, ${secao}: "${trecho}" e sem undefined/null`);
      if (secao === 'ia') c.ok(t.includes('não conectado') && !t.includes('dado de exemplo'), 'pasta nova, IA Caroline: "não conectado" e sem falar em exemplo');
      if (secao === 'resumo') await imagem(n, 'pasta-real-resumo-1500.png');
    }

    // nome com "&" no texto dos formulários: a linha do caso é texto puro, escapado uma vez só
    const comE = n.f.novo('Indicações', 'Com o advogado · conferência', {
      TITLE: 'Rosa & Lima Comércio — Revisão de veículos', NUMERO: 'SOL-2026-0002', TESE: 'Revisão de veículos', COMPANY_ID: empresa, ADVOGADO: '905', ASSIGNED_BY_ID: 905,
      CONTACT_ID: n.f.contato({ nome: 'Rosa & Lima Comércio', cpf: '52998224725' }), ENVEM: new Date().toISOString(),
    });
    await n.ir(`#pasta/${comE}/conferir`);
    await p.click(acao('reprovar'));
    c.ok(await comTexto(n, MODAL, 'Motivo da reprovação'), 'Reprovar a pasta de "Rosa & Lima": abre o formulário');
    c.igual(await texto(n, `${MODAL} .dx-confirma`), 'SOL-2026-0002 · Rosa & Lima Comércio. O caso não segue.', 'Reprovar: o nome com "&" aparece como foi escrito (sem "&amp;")');
    await p.click(`${MODAL} [data-dx-nao]`);
    c.ok(await semModal(n) && n.f.negocios.get(comE).STAGE_ID === n.f.etapa('Indicações', 'Com o advogado · conferência'), 'Reprovar cancelado: nada muda');
    const problemas = await n.problemas([/status of 502/]);
    c.ok(!problemas.length, `sem exemplo: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }

  // a advogada entrando pelo Bitrix24 (cabeçalhos do Gateway), num CRM ainda sem pastas
  n = await abrir({ real: true, usuario: 905, rota: '#pastas', modulos: MODULOS });
  try {
    c.ok((await texto(n, 'main#tela .dx-vazio')).includes('As pastas aparecem aqui quando a coordenação distribui um caso para você.'), '#pastas da advogada sem dados: o vazio fala com ela');
    c.igual(await quantos(n, 'main#tela select[name="advogado"]'), 0, '#pastas da advogada: sem filtro por advogado');
    await imagem(n, 'pastas-real-905-1500.png');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `advogada sem exemplo: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

/* ───── marcação HTML nos dados: nome do cliente, título, parceira, comentário, arquivo, chamado, diligência, conversa e anotação ───── */

const XSS_IMG = '<img src=x onerror=alert(1)>', XSS_SCRIPT = '"><script>alert(1)</script>';
// Nada do que veio nos dados virou elemento: nenhuma imagem "x", nenhum atributo onerror, nenhum script dentro da tela.
const marcacaoViva = (n) => n.pagina.evaluate(() => document.querySelectorAll('img[src="x"], [onerror], main#tela script, .dx-modal script').length);
// Todo link da tela é rota do CRM (DX.rota): nada de javascript:, de endereço externo nem de dado colado no href.
const linksForaDaRota = (n) => n.pagina.$$eval('main#tela a[href], .dx-modal a[href]', (l) => l.map((a) => a.getAttribute('href')).filter((h) => !/^#[a-z][a-z0-9/_-]*(\?[\w%.=&+-]*)?$/i.test(h) || /[<>"']/.test(h)));

async function marcacaoNosDados() {
  const n = await abrir({ real: true, rota: '#pastas', modulos: MODULOS });
  try {
    const p = n.pagina, f = n.f, agora = new Date().toISOString();
    const empresa = f.empresa({ nome: `Parceira ${XSS_IMG}` });
    const contato = f.contato({ nome: `Ana ${XSS_IMG}`, cpf: '52998224725', email: `ana${XSS_SCRIPT}@exemplo.com`, telefone: '51999990000' });
    const raiz = f.pasta(f.pasta(IDS.drive.Clientes, '52998224725 - Ana'), 'SOL-2026-0101');
    f.arquivo(f.pasta(raiz, 'Protocolos'), `${XSS_SCRIPT}.pdf`, pdfMinimo());
    const procuracao = f.arquivo(f.pasta(raiz, 'Pedido da parceira'), `${XSS_IMG}.pdf`, pdfMinimo());
    const id = f.novo(FUNIL, 'Com o advogado · conferência', {
      TITLE: `${XSS_SCRIPT} — Revisão de veículos`, NUMERO: 'SOL-2026-0101', TESE: 'Revisão de veículos', CONTACT_ID: contato, COMPANY_ID: empresa,
      ADVOGADO: '905', ASSIGNED_BY_ID: 905, ENVEM: agora, PASTA: raiz,
      CHECKLIST: JSON.stringify({ procuracao: { situacao: 'enviado', arquivos: [{ id: procuracao, nome: `${XSS_IMG}.pdf`, tamanho: 300, em: agora }], justificativa: '' } }),
    });
    f.comentario(id, `${D.MARCA_PARCEIRA} Ana ${XSS_IMG}\n${XSS_SCRIPT} mandou o contrato.`);
    const ch = f.novo('Chamados', 'Aberto', { TITLE: `Dúvida ${XSS_IMG}`, COMPANY_ID: empresa, NUMERO: 'CH-0101', DESTINO: 'Dúvida técnica', ABERTOPOR: `Ana ${XSS_SCRIPT}`, CASO: id, DATE_CREATE: agora });
    f.comentario(ch, `${D.MARCA_PARCEIRA} Ana ${XSS_SCRIPT}\nO cliente pergunta ${XSS_IMG}`);
    f.novo('Diligências da parceira', 'Novo · dar ciência', { TITLE: `Extrato ${XSS_IMG}`, COMPANY_ID: empresa, CASO: id, PEDIDO: `Envie ${XSS_SCRIPT}`, ITENS: [XSS_IMG], VENCE: '2026-12-21', DECISAO: 'Pendente', RECUSAS: 0, DATE_CREATE: agora });
    const conversa = n.db.ins('ia_conversas', { caso_id: id, ia: 'caroline', cliente: `Ana ${XSS_IMG}`, telefone: '5551999990000', estado: 'aguarda_humano', aguarda_desde: agora, atualizado_em: agora });
    n.db.ins('ia_mensagens', { conversa_id: conversa, de: 'cliente', texto: `${XSS_SCRIPT} *quero* falar ${XSS_IMG}`, quando: agora });
    n.db.ins('eventos', { caso_id: id, quando: agora, quem_id: '902', quem_nome: `Carlos ${XSS_IMG}`, tipo: 'coordenador', titulo: `Orientação ${XSS_SCRIPT}`, texto: XSS_IMG });

    await n.ir('#pastas');
    c.ok((await texto(n, 'main#tela table')).includes(`Ana ${XSS_IMG}`), 'marcação nos dados, #pastas: o nome do cliente aparece como texto');
    c.ok((await p.$$eval('main#tela select[name="parceira"] option', (l) => l.map((o) => o.textContent))).includes(`Parceira ${XSS_IMG}`), 'marcação nos dados, #pastas: a parceira no filtro como texto');
    c.igual(await marcacaoViva(n), 0, 'marcação nos dados, #pastas: nada virou elemento');
    c.igual(await linksForaDaRota(n), [], 'marcação nos dados, #pastas: todo link é rota do CRM');
    const esperado = {
      historico: [`Orientação ${XSS_SCRIPT}`, `${XSS_SCRIPT} mandou o contrato.`],
      resumo: [`ana${XSS_SCRIPT}@exemplo.com`, `Parceira ${XSS_IMG}`],
      prazos: [`Extrato ${XSS_IMG}`],
      documentos: [`${XSS_SCRIPT}.pdf`, `${XSS_IMG}.pdf`],
      conferir: [`${XSS_IMG}.pdf`],
      ia: [`${XSS_SCRIPT} quero falar ${XSS_IMG}`],
      chamados: [`Dúvida ${XSS_IMG}`, `O cliente pergunta ${XSS_IMG}`],
      processo: [], jurisprudencias: [], anotacoes: [],
    };
    for (const [secao, trechos] of Object.entries(esperado)) {
      await n.ir(`#pasta/${id}/${secao}`);
      const t = await texto(n, 'main#tela');
      c.igual(await texto(n, 'main#tela h1'), `Ana ${XSS_IMG}`, `marcação nos dados, ${secao}: o título é o nome como foi escrito`);
      for (const trecho of trechos) c.ok(t.includes(trecho), `marcação nos dados, ${secao}: "${trecho}" aparece como texto`);
      c.igual(await marcacaoViva(n), 0, `marcação nos dados, ${secao}: nada virou elemento`);
      c.igual(await linksForaDaRota(n), [], `marcação nos dados, ${secao}: todo link é rota do CRM`);
    }
    // a linha do caso nos formulários (texto puro, escapado uma vez)
    await n.ir(`#pasta/${id}/conferir`);
    await p.click(acao('reprovar'));
    c.igual(await texto(n, `${MODAL} .dx-confirma`), `SOL-2026-0101 · Ana ${XSS_IMG}. O caso não segue.`, 'marcação nos dados, Reprovar: o nome no formulário como foi escrito');
    c.igual(await marcacaoViva(n), 0, 'marcação nos dados, Reprovar: nada virou elemento no formulário');
    await p.click(`${MODAL} [data-dx-nao]`);
    await semModal(n);
    // anotação digitada com marcação: gravada e mostrada como texto
    await n.ir(`#pasta/${id}/anotacoes`);
    await p.fill('form[data-f="pastas.anotar"] textarea[name="texto"]', `${XSS_IMG} ${XSS_SCRIPT}`);
    await acionar(n, 'form[data-f="pastas.anotar"] button[type=submit]');
    await feito(n, 'Anotação salva', 'marcação nos dados, anotação');
    c.ok((await texto(n, 'main#tela')).includes(`${XSS_IMG} ${XSS_SCRIPT}`), 'marcação nos dados, anotação: aparece como foi escrita');
    c.igual(n.db.get("SELECT texto FROM eventos WHERE caso_id = ? AND tipo = 'anotacao'", id).texto, `${XSS_IMG} ${XSS_SCRIPT}`, 'marcação nos dados, anotação: gravada como foi escrita');
    c.igual(await marcacaoViva(n), 0, 'marcação nos dados, anotação: nada virou elemento');
    // a conversa assumida mostra a resposta digitada com marcação como texto
    await n.ir(`#pasta/${id}/ia`);
    await acionar(n, 'main#tela [data-a="pastas.ia-assumir"]');
    await feito(n, 'Conversa assumida', 'marcação nos dados, assumir a conversa');
    await p.fill('form[data-f="pastas.ia-responder"] textarea[name="texto"]', `Oi ${XSS_SCRIPT}`);
    await acionar(n, 'form[data-f="pastas.ia-responder"] button[type=submit]');
    await feito(n, 'Resposta registrada', 'marcação nos dados, resposta na conversa');
    c.ok((await texto(n, '#pastas-ia')).includes(`Oi ${XSS_SCRIPT}`), 'marcação nos dados, resposta na conversa: aparece como foi escrita');
    c.igual(await marcacaoViva(n), 0, 'marcação nos dados, resposta na conversa: nada virou elemento');
    await imagem(n, 'pasta-marcacao-1500.png');
    // os links da pasta levam aonde dizem: a categoria do Drive aos Documentos, a trilha de volta à lista
    await n.ir(`#pasta/${id}`);
    c.ok(await navegar(n, () => p.click('main#tela .pastas-cats a'), `#pasta/${id}/documentos`), 'categoria do Drive sob o menu: abre os Documentos');
    c.ok(await navegar(n, () => p.click('main#tela .dx-trilha a'), '#pastas') && (await texto(n, 'main#tela table')).includes(`Ana ${XSS_IMG}`), 'trilha "Pastas dos clientes": volta para a lista');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `marcação nos dados: nenhum diálogo nativo, erro de JavaScript ou violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

/* ───── aceite no CRM sem parâmetros gravados: os dias até o protocolo são o padrão, entre colchetes; a defesa vence antes ───── */

async function aceiteNoPadrao() {
  const n = await abrir({ real: true, rota: '#pastas', modulos: MODULOS });
  try {
    const p = n.pagina, f = n.f, empresa = [...f.empresas.keys()][0], agora = new Date().toISOString();
    const amanha = await diaUtil(n, 1);
    const id = f.novo(FUNIL, 'Com o advogado · conferência', {
      TITLE: 'Lia Moura — Revisão de veículos', NUMERO: 'SOL-2026-0201', TESE: 'Revisão de veículos', COMPANY_ID: empresa, ADVOGADO: '905', ASSIGNED_BY_ID: 905,
      CONTACT_ID: f.contato({ nome: 'Lia Moura', cpf: '39053344705' }), ENVEM: agora,
    });
    const defesa = f.novo(FUNIL, 'Com o advogado · conferência', {
      TITLE: 'Defesa · Loja Azul — Indenização por danos morais', NUMERO: 'SOL-2026-0202', TESE: 'Defesa da empresa', COMPANY_ID: empresa, ADVOGADO: '905', ASSIGNED_BY_ID: 905,
      PRZDEFESA: amanha, ENVEM: agora,
    });
    const conf = await api(n, `/api/pastas/abrir?id=${id}&secao=conferir`);
    c.igual([conf.apoio.diasProtocolo, conf.apoio.diasDefinido], [5, false], 'sem Parâmetros gravados: vale o padrão de 5 dias úteis, marcado como não definido');
    await n.ir(`#pasta/${id}/conferir`);
    const limite = await p.evaluate((d) => window.DX.fmt.data(d), conf.apoio.limitePrevisto);
    const t = await texto(n, 'main#tela');
    c.ok(t.includes(`Limite de protocolo: ${limite} ([5] dias úteis a partir de hoje)`) && t.includes('a diretoria ainda não o definiu em Parâmetros'), 'Conferência sem o parâmetro: os dias entre colchetes, com a explicação');
    // o Bitrix24 falha na hora de gravar: a tela diz o que houve e nada muda; na segunda tentativa, passa
    f.falhar('crm.deal.update', 1);
    await acionar(n, acao('aceitar-pasta'));
    c.ok(await comTexto(n, MODAL, `O limite de protocolo fica em ${limite}`), 'Aceitar: a confirmação repete o limite');
    await calado(() => acionar(n, SIM));
    c.ok(await avisou(n, 'O Bitrix24 não respondeu'), 'Aceitar com o Bitrix24 fora do ar: o aviso diz o que houve');
    c.ok(naEtapa(n, id, 'Com o advogado · conferência') && !n.db.get('SELECT id FROM prazos WHERE caso_id = ?', id), 'Aceitar com o Bitrix24 fora do ar: a pasta fica na conferência e nenhum prazo nasce');
    await n.pronto().catch(() => {});
    await acionar(n, acao('aceitar-pasta'));
    await acionar(n, SIM);
    await feito(n, 'Pasta aceita', 'Aceitar a pasta (sem parâmetro gravado)');
    c.igual(n.db.get('SELECT tipo, data_fatal FROM prazos WHERE caso_id = ?', id), { tipo: 'Petição inicial', data_fatal: conf.apoio.limitePrevisto }, 'Aceitar sem parâmetro: o prazo nasce no limite mostrado');
    // defesa cujo prazo vence antes: o limite é o da defesa, e a tela diz por quê
    await n.ir(`#pasta/${defesa}/conferir`);
    const fatal = await p.evaluate((d) => window.DX.fmt.data(d), amanha);
    c.ok((await texto(n, 'main#tela')).includes(`Limite de protocolo: ${fatal} (o prazo da defesa, que vence antes de [5] dias úteis)`), 'Conferência da defesa: o limite é o prazo da defesa, que vence antes');
    const problemas = await n.problemas([/status of 502/]);
    c.ok(!problemas.length, `aceite sem parâmetro: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

/* ───── o perfil perdeu as indicações com a tela aberta: a lista explica, em vez de mostrar erro ───── */

async function perfilMudou() {
  const n = await abrir({ real: true, rota: '#pastas', modulos: MODULOS });
  try {
    const p = n.pagina;
    await p.route('**/api/pastas/lista**', (r) => r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ erro: 'Seu perfil não tem acesso a esta área.' }) }));
    await n.ir('#pastas');
    const t = await texto(n, 'main#tela');
    c.ok(t.includes('Seu perfil não acessa estas pastas') && t.includes('Ir para a Pasta trabalhista'), 'perfil sem as indicações (403): cartão explicativo com "Ir para a Pasta trabalhista"');
    c.ok(await navegar(n, () => p.click('main#tela a.dx-bt[href="#trabalhista"]'), '#trabalhista'), '"Ir para a Pasta trabalhista" leva a #trabalhista');
    await p.unroute('**/api/pastas/lista**');
    const problemas = await n.problemas([/status of 403/, /\/api\/pastas\/lista/]);
    c.ok(!problemas.length, `perfil sem as indicações: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

(async () => {
  for (const [nome, parte] of [['advogada', advogada], ['coordenação técnica', coordenacaoTecnica], ['coordenação administrativa', coordenacaoAdministrativa], ['comercial', comercial], ['sem exemplo', semExemplo], ['marcação nos dados', marcacaoNosDados], ['aceite no padrão', aceiteNoPadrao], ['perfil mudou', perfilMudou]]) {
    try { await parte(); } catch (e) { c.ok(false, `${nome}: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  }
  // Auditoria do front: telas sob demanda. A casca baixa só a tela aberta; a pasta, aberta direto a partir de "Meus prazos"
  // (o arquivo dela chega depois da troca de endereço), mantém a trilha da página 13; arquivo que falha mostra "Tentar de novo".
  try {
    const arquivos = [];
    const sd = await abrir({ persona: 905, rota: '#prazos', modulos: ['prazos', 'pastas', 'acervo'], antes: async (pagina) => {
      pagina.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/telas/') || u.pathname === '/api/eu' || u.pathname === '/api/selos' || u.pathname === '/api/prazos/painel') arquivos.push(`${r.resourceType()} ${u.pathname}`); });
    } });
    try {
      const p = sd.pagina;
      c.igual(arquivos.filter((a) => a.includes('/telas/')), ['script /telas/prazos.js'], 'sob demanda: a primeira abertura baixa só o arquivo da tela aberta');
      c.ok(arquivos.indexOf('fetch /api/eu') >= 0 && arquivos.indexOf('fetch /api/selos') > arquivos.indexOf('fetch /api/prazos/painel'), `sob demanda: /api/eu sai na partida e os selos esperam o pedido da tela (${arquivos.join(', ')})`);
      c.igual(await p.evaluate(() => document.querySelectorAll('script[src*="/telas/"]').length), 1, 'sob demanda: um <script> de tela na página');
      c.igual(await p.evaluate(() => document.querySelectorAll('link[rel="prefetch"]').length), 0, 'sob demanda: logo depois da primeira tela, nada de prefetch (a rede fica para os pedidos da pessoa)');
      await p.hover('#menu a[data-m="pastas"]');
      c.ok(await p.waitForFunction(() => document.querySelectorAll('link[rel="prefetch"][href*="/telas/pastas.js"]').length === 1, null, { timeout: 2000 }).then(() => true, () => false), 'sob demanda: passar o ponteiro no item do menu já busca o arquivo daquela tela (rel=prefetch)');
      c.ok(await p.waitForFunction(() => document.querySelectorAll('link[rel="prefetch"][href*="/telas/acervo.js"]').length === 1, null, { timeout: 15000 }).then(() => true, () => false), 'sob demanda: com a rede assentada, o arquivo das outras telas desce para o cache (rel=prefetch)');
      c.igual(await p.evaluate(() => document.querySelectorAll('link[rel="prefetch"][href*="/telas/pastas.js"]').length), 1, 'sob demanda: o arquivo já buscado pelo ponteiro não é buscado de novo');
      c.ok(await p.evaluate(() => !document.querySelector('script[src*="/telas/pastas.js"]')), 'sob demanda: o prefetch não roda o arquivo (sem <script> da pasta ainda)');
      await sd.ir('#pasta/1001');
      c.ok((await texto(sd, 'main#tela .dx-trilha')).startsWith('Meus prazos') && (await atributo(sd, 'main#tela .dx-trilha a', 'href')) === '#prazos', 'sob demanda: a pasta aberta a partir de "Meus prazos" (arquivo baixado na hora) mantém a trilha da página 13');
      c.igual(await p.evaluate(() => DX.anterior()), 'prazos', 'DX.anterior(): o endereço de antes da última troca');
      c.ok(await p.evaluate(() => document.querySelector('#menu [data-m="pastas"]').classList.contains('on')), 'sob demanda: a tela que chegou depois acende o item do menu dela');
      // um arquivo de tela que não chega: cartão de erro com "Tentar de novo", que funciona quando a rede volta
      await sd.ir('#prazos');
      const sd2 = await abrir({ persona: 905, rota: '#prazos', modulos: ['prazos', 'pastas'], antes: async (pagina) => {
        let falhar = true;
        await pagina.route('**/telas/pastas.js*', (r) => (falhar ? r.abort('failed') : r.continue()));
        pagina.__soltar = () => { falhar = false; };
      } });
      try {
        await sd2.pagina.evaluate(() => { document.querySelectorAll('link[rel="prefetch"]').forEach((l) => l.remove()); });
        await sd2.ir('#pasta/1001');
        c.ok((await texto(sd2, 'main#tela')).includes('Não foi possível abrir esta tela') && (await texto(sd2, 'main#tela')).includes('Esta tela não carregou'), 'sob demanda: arquivo que não chega vira cartão de erro, com mensagem para a pessoa');
        c.igual(await sd2.pagina.evaluate(() => Array.from(document.querySelectorAll('.dx-aviso')).map((a) => a.textContent).filter((t) => /não carregou/.test(t)).length), 0, 'sob demanda: sem aviso duplicado de "parte do CRM não carregou"');
        sd2.pagina.__soltar();
        await sd2.pagina.evaluate(() => { document.body.dataset.pronto = '0'; });
        await sd2.pagina.click('main#tela .dx-bt');
        await sd2.pronto();
        c.ok((await texto(sd2, 'main#tela .dx-trilha')).startsWith('Meus prazos'), 'sob demanda: "Tentar de novo" baixa o arquivo e abre a pasta');
        c.ok(sd2.semErros([/pedido falhou: GET \/telas\/pastas\.js/, /net::ERR_FAILED/]), 'sob demanda: sem erro de JavaScript: ' + sd2.erros.join(' | '));
      } finally { await sd2.fechar(); }
      // ação de uma tela que ainda não veio: a casca baixa as telas e roda a ação
      await sd.ir('#prazos');
      const sd3 = await abrir({ persona: 905, rota: '#prazos', modulos: ['prazos', 'pastas'] });
      try {
        await sd3.pagina.evaluate(() => {
          const b = document.createElement('button'); b.type = 'button'; b.id = 'sd-acao'; b.className = 'dx-bt'; b.dataset.a = 'pastas.abrir'; b.dataset.id = '1001'; b.textContent = 'x';
          document.querySelector('main#tela').prepend(b);
        });
        await sd3.pagina.evaluate(() => { document.body.dataset.pronto = '0'; });
        await sd3.pagina.click('#sd-acao');
        await sd3.pronto();
        c.igual([await sd3.pagina.evaluate(() => location.hash), await sd3.pagina.evaluate(() => Array.from(document.querySelectorAll('.dx-aviso')).map((a) => a.dataset.msg).filter((t) => /ainda não está disponível/.test(t)))], ['#pasta/1001', []], 'sob demanda: a ação de uma tela que ainda não veio baixa o arquivo e roda (sem "ainda não está disponível")');
        c.ok(sd3.semErros(), 'sob demanda (ação): sem erro de JavaScript: ' + sd3.erros.join(' | '));
      } finally { await sd3.fechar(); }
      c.ok(sd.semErros(), 'sob demanda: sem erro de JavaScript: ' + sd.erros.join(' | '));
    } finally { await sd.fechar(); }
  } catch (e) { c.ok(false, `sob demanda: o roteiro parou — ${String((e && e.stack) || e).split('\n').slice(0, 3).join(' ')}`); }
  // Auditoria do front: no celular (390 × 844) a tela não pode rolar de lado (etiqueta, botão ou grade que passava da borda).
  try {
    const cel = await abrir({ persona: 901, rota: '#pastas', modulos: MODULOS, largura: 390, altura: 844 });
    try {
      c.igual(await cel.rolagemDeLado(['#pastas', '#pasta/1001/resumo', '#pasta/1001/prazos', '#pasta/1001/documentos', '#pasta/1001/historico', '#pasta/1001/ia', '#pasta/1001/jurisprudencias', '#pasta/1001/processo', '#pasta/1001/chamados', '#pasta/1001/anotacoes']), [], 'celular 390 × 844: nenhuma rota da tela rola de lado');
      c.ok(cel.semErros(), 'celular 390 × 844: sem erro de JavaScript: ' + cel.erros.join(' | '));
    } finally { await cel.fechar(); }
  } catch (e) { c.ok(false, `celular: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  c.fim();
})();
