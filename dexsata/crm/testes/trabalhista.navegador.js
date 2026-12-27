'use strict';
// Roteiro de navegador do módulo "trabalhista": #trabalhista (casos do funil Trabalhista) e #trabalhista/<id>/<seção> (Pasta do
// cliente trabalhista, página 19 do layout). Modo de exemplo como a Dra. Renata (907), outra advogada (905), o comercial (906)
// e o CRM sem dados de exemplo (Bitrix24 de mentira), como a advogada e como a diretoria.
// Cada botão, seção, filtro, formulário, download e link é exercitado; o que a tela grava é conferido no Bitrix24 de mentira
// e no banco do exemplo.
//   node crm/testes/trabalhista.navegador.js          TRABALHISTA_IMAGENS=/pasta guarda imagens das telas (1500 e 1070 px)
const path = require('node:path');
const { abrir, conferidor, pdfMinimo } = require('./navegador');
const Demo = require('../demo');
const IDS = require('../../bitrix/ids.json');

const MODULOS = ['trabalhista'];
const IMAGENS = process.env.TRABALHISTA_IMAGENS || '';
const c = conferidor();
const V = Demo.VITRINE;
const FUNIL = 'Trabalhista';
const CNJ = '0020417-18.2026.5.04.0004';
const CPF = IDS.camposReaproveitados.contatoCpf;
const dx = (campo) => `UF_CRM_DX_${campo}`;
// Texto de fora com HTML: tem de aparecer como texto, sem virar imagem, script ou diálogo.
const IMG = '<img src=x onerror=alert(1)>', SCRIPT = '"><script>alert(1)</script>';
const injetado = (n) => n.pagina.evaluate(() => document.querySelectorAll('img[src="x"], main#tela script').length + Array.from(document.scripts).filter((s) => s.textContent.includes('alert(1)')).length);

const esperar = (n, fn, arg, ms = 10000) => n.pagina.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const avisou = (n, trecho) => esperar(n, (t) => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => a.textContent.includes(t)), trecho);
const texto = (n, seletor) => n.pagina.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText.trim() : ''; }, seletor);
const textos = (n, seletor) => n.pagina.$$eval(seletor, (l) => l.map((x) => x.innerText.trim()));
const quantos = (n, seletor) => n.pagina.locator(seletor).count();
const atributo = (n, seletor, nome) => n.pagina.evaluate(([s, a]) => { const e = document.querySelector(s); return e ? e.getAttribute(a) : null; }, [seletor, nome]);
const endereco = (n) => n.pagina.evaluate(() => decodeURIComponent(location.hash));
// Nem a tela nem uma tabela rolam de lado (coluna de ações escondida à direita).
const semTransbordo = (n) => n.pagina.evaluate(() => [document.getElementById('tela'), ...document.querySelectorAll('main#tela .dx-tabela-rol')].every((t) => t.scrollWidth <= t.clientWidth + 1));
const semLixo = (t) => !/\b(undefined|NaN)\b|\[object /.test(t);
const imagem = async (n, nome) => { if (IMAGENS) await n.imagem(path.join(IMAGENS, nome)); };
const api = (n, url) => n.pagina.evaluate((u) => window.DX.api(u), url);
const MODAL = '.dx-modal';
const menu = (id, secao) => `main#tela .trab-menu a.dx-abas-i[href="#trabalhista/${id}/${secao}"]`;
const botao = (acao, extra = '') => `main#tela [data-a="trabalhista.${acao}"]${extra}`;

// Comportamento do exemplo: o servidor cria a instância; guardar a referência deixa conferir o que a tela gravou nela.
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
const limparAvisos = (n) => n.pagina.evaluate(() => { const cx = document.getElementById('dx-avisos'); if (cx) cx.replaceChildren(); });
const acionar = async (n, seletor) => { await limparAvisos(n); await n.pagina.locator(seletor).first().click(); };
// Ação que avisa e recarrega: o aviso aparece e a tela termina de redesenhar.
async function feito(n, trecho, descricao) {
  const ok = c.ok(await avisou(n, trecho), `${descricao}: aviso "${trecho}"`);
  await n.pronto().catch(() => {});
  await n.pagina.waitForTimeout(80);
  return ok;
}
const preencher = (n, nome, valor) => n.pagina.locator(`${MODAL} [name="${nome}"]`).first().fill(valor);
const escolher = (n, nome, valor) => n.pagina.locator(`${MODAL} label.dx-opcao`, { has: n.pagina.locator(`input[name="${nome}"][value="${valor}"]`) }).click();
const enviar = (n) => acionar(n, `${MODAL} button[type=submit]`);
const SIM = `${MODAL} [data-dx-sim]`;
const semModal = (n) => esperar(n, () => !document.querySelector('.dx-modal'));
const erroNoModal = (n) => esperar(n, () => Array.from(document.querySelectorAll('.dx-modal .dx-erro')).some((e) => !e.hidden && e.textContent.trim()));
async function diaUtil(n, mais) {
  const hoje = await n.pagina.evaluate(() => window.DX.hoje());
  const d = new Date(`${hoje}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + mais);
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const naEtapa = (m, id, etapa) => m.f.negocios.get(id).STAGE_ID === m.f.etapa(FUNIL, etapa);
const checklistDe = (m, id) => JSON.parse(m.f.negocios.get(id)[dx('CHECKLIST')] || '{}');
const eventos = (m, id) => m.db.all('SELECT titulo, texto FROM eventos WHERE caso_id = ? ORDER BY id', id);
async function abrirSecao(n, id, secao, rotulo) {
  return c.ok(await navegar(n, () => n.pagina.click(menu(id, secao)), `trabalhista/${id}/${secao}`), `menu da pasta: "${rotulo}" abre a seção`);
}
// tolerados: as recusas que o roteiro provoca de propósito (o navegador registra cada resposta 4xx no console).
async function semProblemas(n, quem, tolerados = []) {
  const problemas = await n.problemas(tolerados);
  c.ok(!problemas.length, `${quem}: sem erro de JavaScript, pedido falho nem violação de CSP — ${problemas.join(' | ')}`);
}

/* ───── a Dra. Renata: a pasta da vitrine (página 19), cada seção e cada botão ───── */

async function advogada() {
  const id = V.casoTrabId;
  const n = await comExemplo({ persona: 907, rota: `#trabalhista/${id}` });
  try {
    const p = n.pagina, m = n.exemplo;
    const base = await api(n, `/api/trabalhista/pasta?id=${id}`);
    const k = base.caso;

    // ----- cabeçalho da página 19 -----
    c.igual(await texto(n, 'main#tela h1'), `${k.cliente} · reclamação trabalhista`, '#trabalhista/<id>: título "<cliente> · reclamação trabalhista"');
    c.ok((await texto(n, 'main#tela .dx-trilha')).includes('Funil trabalhista') && (await atributo(n, 'main#tela .dx-trilha a', 'href')) === '#funil', 'trilha "Funil trabalhista / Pasta do cliente" com o link do funil');
    const sub = await texto(n, 'main#tela .dx-cab');
    c.ok(sub.includes(k.numero) && sub.includes('Pasta com a advogada'), 'cabeçalho com o número TRB e a etapa');
    const chips = await textos(n, 'main#tela .dx-cab .dx-chip');
    c.ok(chips.some((x) => /^CPF \*\*\*\.\d{3}\.\d{3}-\*\*$/.test(x)), `chip do CPF mascarado (${chips.join(' | ')})`);
    c.ok(chips.includes('Origem: Meta Ads · campanha “Rescisão”'), 'chip da origem: canal e campanha');
    c.ok(chips.some((x) => /^Contrato assinado \d{2}\/\d{2}/.test(x)), 'chip verde do contrato assinado com a data');
    c.ok(chips.includes('Comercial: Lúcia Andrade') && chips.includes('Advogada: Dra. Renata Moura'), 'chips do comercial e da advogada');
    c.ok(chips.includes('Pendente de distribuição'), 'chip laranja "Pendente de distribuição"');
    c.igual(await textos(n, 'main#tela .dx-cab ~ .dx-fila .dx-bt'), ['Devolver ao comercial', 'Conferir e iniciar prazo de protocolo'], 'os dois botões da advogada, na ordem da página 19');
    const cpf = String(m.f.contatos.get(Number(m.f.negocios.get(id).CONTACT_ID))[CPF] || '').replace(/\D/g, '');
    const tudo = await texto(n, 'body');
    c.ok(cpf.length === 11 && !tudo.includes(cpf) && !tudo.includes(`${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`), 'o CPF inteiro não aparece na tela');

    // ----- menu da pasta -----
    c.igual(await textos(n, 'main#tela .trab-menu a.dx-abas-i > span:first-child'), ['Resumo', 'Qualificação da IA Fernanda', 'Contrato', 'Reunião', 'Documentos', 'Prazos', 'Processo e fase', 'Acordo e repasses', 'Jurisprudências', 'Histórico'], 'as dez seções do menu, na ordem do contrato');
    c.igual(await atributo(n, menu(id, 'resumo'), 'aria-current'), 'page', 'sem seção no endereço, abre o Resumo');
    c.igual(await texto(n, `${menu(id, 'documentos')} .dx-nselo`), '9', 'selo "9" nos Documentos');

    // ----- resumo -----
    const fatos = await texto(n, 'main#tela .dx-fatos');
    c.ok(fatos.includes('Auxiliar de logística') && fatos.includes('Transportes Alfa Ltda.') && fatos.includes('Porto Alegre · TRT4'), 'Resumo do caso: vínculo, reclamada e tribunal');
    const docs = await textos(n, 'main#tela .trab-docs li');
    c.igual(docs.length, 9, 'Documentos: os nove itens do checklist trabalhista');
    c.ok(docs.includes('Holerites (12)'), 'Documentos: "Holerites (12)"');
    c.ok(await quantos(n, 'main#tela .trab-docs li.enviado') === 9, 'Documentos: os nove com a marca de enviado');
    c.ok(await quantos(n, 'main#tela .trab-hist .dx-tempo li') >= 6, 'Histórico do lead ao protocolo com os registros do caso');
    c.ok(await quantos(n, 'main#tela .trab-ia .dx-msg.de-cliente') >= 2 && await quantos(n, 'main#tela .trab-ia .dx-msg.de-ia') >= 2, 'Qualificação · IA Fernanda: a conversa do cliente com a IA');
    const assumir = p.locator('main#tela .trab-ia button.dx-bt', { hasText: 'Assumir conversa' });
    c.ok(await assumir.count() === 1 && await assumir.isEnabled(), '"Assumir conversa" habilitado, como na página 19: a IA Fernanda ainda conversa com o cliente');
    c.ok((await texto(n, 'main#tela .trab-ia')).includes('A IA não avalia chances de ganho nem promete valores.'), 'aviso de que a IA não avalia chances nem promete valores');
    c.ok(semLixo(await texto(n, 'main#tela')), 'Resumo sem "undefined", "NaN" nem "[object"');
    c.ok(await semTransbordo(n), 'Resumo cabe em 1500 px sem rolagem lateral');
    c.igual(await quantos(n, 'main#tela .trab-corpo.tres > *'), 3, 'em 1500 px: menu, centro e conversa lado a lado (três colunas)');
    await imagem(n, 'trabalhista-resumo-1500.png');
    const zip = await n.baixar(() => p.click(botao('zip')));
    c.ok(zip.nome.endsWith('documentos do cliente.zip') && zip.bytes.subarray(0, 4).toString('latin1') === 'PK\u0003\u0004', `"Baixar todos em PDF" baixa o .zip dos documentos (${zip.nome})`);
    await n.largura(1070);
    c.ok(await semTransbordo(n), 'Resumo cabe em 1070 px sem rolagem lateral');
    await imagem(n, 'trabalhista-resumo-1070.png');
    await n.largura(820);
    c.ok(await semTransbordo(n), 'Resumo cabe em 820 px sem rolagem lateral');
    await n.largura(1500);

    // ----- qualificação: conversa + dados à mão -----
    await abrirSecao(n, id, 'qualificacao', 'Qualificação da IA Fernanda');
    c.ok((await texto(n, 'main#tela .dx-nc')).includes('não conectado'), 'Qualificação: o WhatsApp aparece como "não conectado"');
    c.ok(await quantos(n, 'main#tela .trab-ia .dx-msg') >= 4, 'Qualificação: a conversa inteira');
    const conversaId = base.conversa.id;
    await acionar(n, botao('assumir'));
    await feito(n, 'Você assumiu a conversa', 'Assumir conversa (advogada)');
    c.igual(m.db.get('SELECT estado, assumida_por_id FROM ia_conversas WHERE id = ?', conversaId), { estado: 'humano', assumida_por_id: '907' }, 'Assumir: a conversa ficou com a Dra. Renata e a IA em pausa');
    c.ok((await texto(n, 'main#tela .trab-ia')).includes('Com você'), 'Assumir: o cartão diz que a conversa está com ela');
    await p.fill('main#tela form[data-f="trabalhista.responder"] [name="texto"]', 'Olá, Marcos! Aqui é a Dra. Renata. Recebi seus documentos.');
    await limparAvisos(n);
    await p.click('main#tela form[data-f="trabalhista.responder"] button[type=submit]');
    await feito(n, 'Resposta registrada', 'Responder ao cliente (advogada)');
    c.ok(!!m.db.get("SELECT id FROM ia_mensagens WHERE conversa_id = ? AND de = 'humano' AND texto LIKE 'Olá, Marcos! Aqui é a Dra. Renata%'", conversaId), 'Responder: a mensagem da advogada ficou na conversa');
    await acionar(n, botao('devolverIa'));
    await feito(n, 'devolvida à IA Fernanda', 'Devolver à IA (advogada)');
    c.igual(m.db.get('SELECT estado FROM ia_conversas WHERE id = ?', conversaId).estado, 'ativa', 'Devolver à IA: a conversa volta para a IA Fernanda');
    const form = 'main#tela form[data-f="trabalhista.qualificacao"]';
    const novoPedido = base.opcoes.pedidos.find((x) => !k.trab.pedidos.includes(x));
    await p.locator(`${form} label.dx-opcao`, { has: p.locator(`input[value="${novoPedido}"]`) }).click();
    await p.fill(`${form} [name="reclamada"]`, 'Transportes Alfa Ltda. (matriz)');
    await limparAvisos(n);
    await p.click(`${form} button[type=submit]`);
    await feito(n, 'Qualificação salva', 'Salvar a qualificação');
    c.igual(m.f.negocios.get(id)[dx('RECLAMADA')], 'Transportes Alfa Ltda. (matriz)', 'qualificação: a reclamada foi gravada no Bitrix24');
    c.ok(eventos(m, id).some((e) => e.titulo === 'Dados da qualificação atualizados'), 'qualificação: a mudança ficou no histórico');
    c.ok((await api(n, `/api/trabalhista/pasta?id=${id}`)).caso.trab.pedidos.includes(novoPedido), `qualificação: "${novoPedido}" entrou nos pedidos`);

    // ----- contrato -----
    await abrirSecao(n, id, 'contrato', 'Contrato');
    const contrato = await texto(n, 'main#tela');
    c.ok(contrato.includes('Enviado ao cliente') && contrato.includes('Assinado') && contrato.includes('assinatura digital'), 'Contrato: datas de envio e de assinatura');
    const baixado = await n.baixar(() => p.click(botao('baixar', '[data-item="contrato_honorarios"]')));
    c.ok(baixado.bytes.subarray(0, 5).toString('latin1') === '%PDF-' && baixado.nome.endsWith('.pdf'), `Contrato: o PDF assinado desce (${baixado.nome})`);
    await limparAvisos(n);
    await n.escolherArquivo(() => p.click(botao('anexar', '[data-item="contrato_honorarios"]')), { nome: 'contrato assinado.pdf', bytes: pdfMinimo('contrato') });
    await feito(n, 'contrato assinado.pdf anexado', 'Trocar o PDF do contrato');
    c.igual((checklistDe(m, id).contrato_honorarios.arquivos || []).map((a) => a.nome), ['08 - contrato assinado.pdf'], 'Contrato: o PDF novo toma o lugar no checklist');

    // ----- reunião -----
    await abrirSecao(n, id, 'reuniao', 'Reunião');
    c.ok((await texto(n, 'main#tela .dx-nc')).includes('não conectado'), 'Reunião: a agenda aparece como "não conectada"');
    const ata = await n.baixar(() => p.click(botao('baixar', '[data-item="ata_reuniao"]')));
    c.ok(ata.bytes.subarray(0, 5).toString('latin1') === '%PDF-', 'Reunião: a ata desce em PDF');
    const dia = await diaUtil(n, 3);
    await acionar(n, botao('reuniao'));
    await preencher(n, 'quando', `${dia}T10:30`);
    await enviar(n);
    await feito(n, 'Reunião registrada', 'Remarcar a reunião');
    c.ok(Date.parse((await api(n, `/api/trabalhista/pasta?id=${id}`)).caso.trab.reuniaoEm) === Date.parse(`${dia}T10:30:00-03:00`), 'Reunião: o novo horário ficou gravado (Brasília)');
    c.ok(eventos(m, id).some((e) => e.titulo === 'Reunião remarcada'), 'Reunião: a remarcação ficou no histórico');

    // ----- documentos -----
    await abrirSecao(n, id, 'documentos', 'Documentos');
    c.igual(await quantos(n, 'main#tela .dx-tabela tbody tr'), 9, 'Documentos: uma linha por item do checklist');
    await n.largura(1070);
    c.ok(await semTransbordo(n), 'Documentos: em 1070 px, a tabela cabe inteira (ações à vista)');
    await n.largura(1500);
    const holerite = await n.baixar(() => p.click(botao('baixar', '[data-item="holerites"][data-n="11"]')));
    c.ok(holerite.bytes.subarray(0, 5).toString('latin1') === '%PDF-' && /Holerite 12/.test(holerite.nome), `Documentos: o 12º holerite desce (${holerite.nome})`);
    // remover um arquivo do item com vários: sai só ele, o item continua enviado
    const holeritesAntes = checklistDe(m, id).holerites.arquivos.map((x) => x.nome);
    c.igual(await quantos(n, botao('remover', '[data-item="holerites"]')), holeritesAntes.length, 'Remover arquivo: um botão por holerite');
    c.igual(await quantos(n, botao('remover', '[data-item="ctps"]')), 0, 'Remover arquivo: item de um arquivo só não tem o botão (use "Substituir")');
    await acionar(n, botao('remover', '[data-item="holerites"][data-n="0"]'));
    c.ok((await texto(n, MODAL)).includes('continua na pasta do caso no Drive'), 'Remover arquivo: a confirmação diz que o PDF fica no Drive');
    await n.pagina.click(SIM);
    await feito(n, 'saiu do checklist', 'Remover este arquivo');
    c.igual(checklistDe(m, id).holerites.arquivos.map((x) => x.nome), holeritesAntes.slice(1), 'Remover arquivo: só o escolhido sai do checklist');
    const zip2 = await n.baixar(() => p.click(botao('zip')));
    c.ok(zip2.bytes.length > 1000, 'Documentos: "Baixar todos em PDF" também aqui');
    await acionar(n, botao('naoAplica', '[data-item="provas"]'));
    await preencher(n, 'justificativa', 'curto');
    await n.pagina.click(`${MODAL} button[type=submit]`);
    c.ok(await erroNoModal(n), '"Não se aplica": justificativa curta é barrada no próprio formulário');
    await preencher(n, 'justificativa', 'O cliente não guardou conversas nem tem testemunhas.');
    await enviar(n);
    await feito(n, 'não se aplica', '"Não se aplica" nas provas');
    c.igual(checklistDe(m, id).provas, { situacao: 'nao_aplica', arquivos: [], justificativa: 'O cliente não guardou conversas nem tem testemunhas.' }, '"Não se aplica": gravado no mesmo formato do Portal');
    c.ok((await texto(n, 'main#tela .dx-tabela')).includes('Não se aplica'), '"Não se aplica": a linha mostra a situação e a justificativa');
    await acionar(n, botao('pendente', '[data-item="provas"]'));
    await n.pagina.click(SIM);
    await feito(n, 'de volta a pendente', '"Desfazer" o não se aplica');
    c.igual(checklistDe(m, id).provas, undefined, '"Desfazer": o item volta a pendente (sai do JSON, como no Portal)');
    c.igual(await texto(n, `${menu(id, 'documentos')} .dx-nselo`), '8/9', 'com um item pendente, o selo dos Documentos vira "8/9"');
    await limparAvisos(n);
    await n.escolherArquivo(() => p.click(botao('anexar', '[data-item="provas"]')), { nome: 'conversas.pdf', bytes: pdfMinimo('conversas') });
    await feito(n, 'conversas.pdf anexado', '"Anexar PDF" nas provas');
    c.igual((checklistDe(m, id).provas.arquivos || []).map((a) => a.nome), ['07 - conversas.pdf'], 'Anexar: o PDF vai para o checklist com o número do item');
    c.ok((await texto(n, 'main#tela')).includes('Outros arquivos da pasta'), 'Documentos: o bloco dos outros arquivos da pasta');

    // ----- prazos -----
    await abrirSecao(n, id, 'prazos', 'Prazos');
    c.ok((await texto(n, 'main#tela')).includes('Nenhum prazo ainda'), 'Prazos: estado vazio explica de onde nasce o prazo da petição');
    const interna = await diaUtil(n, 4);
    await acionar(n, botao('novoPrazo'));
    await n.pagina.locator(`${MODAL} select[name="tipo"]`).selectOption('Manifestação');
    await preencher(n, 'dataInterna', interna);
    await escolher(n, 'prioridade', 'P1');
    await enviar(n);
    await feito(n, 'Prazo criado', 'Novo prazo');
    const prazo = m.db.get('SELECT id, tipo, prioridade, advogado_id, funil, data_interna FROM prazos WHERE caso_id = ? ORDER BY id DESC LIMIT 1', id);
    c.ok(prazo && prazo.tipo === 'Manifestação' && prazo.prioridade === 'P1' && prazo.advogado_id === '907' && prazo.funil === FUNIL && prazo.data_interna === interna, 'Novo prazo: gravado para a Dra. Renata no funil Trabalhista');
    c.igual(await quantos(n, 'main#tela tr[data-a="trabalhista.prazo"]'), 1, 'Prazos: o prazo novo aparece na tabela');
    c.ok(await navegar(n, () => p.click('main#tela tr[data-a="trabalhista.prazo"]'), `prazo/${prazo.id}`), 'Prazos: a linha leva à tela do prazo');
    await n.ir(`#trabalhista/${id}/processo`);

    // ----- processo e fase (antes do protocolo) -----
    c.ok((await texto(n, 'main#tela')).includes('Ainda não protocolado'), 'Processo e fase: antes do protocolo');
    c.ok(await quantos(n, 'main#tela .dx-tempo.pontos li') === 9, 'Processo e fase: as nove fases do processo trabalhista');

    // ----- acordo, jurisprudências e histórico -----
    await abrirSecao(n, id, 'acordo', 'Acordo e repasses');
    c.ok((await texto(n, 'main#tela')).includes('Nenhum acordo registrado'), 'Acordo e repasses: estado vazio sem acordo');
    await abrirSecao(n, id, 'jurisprudencias', 'Jurisprudências');
    c.igual(await atributo(n, 'main#tela a.dx-bt[href="#acervo/jurisprudencias"]', 'href'), '#acervo/jurisprudencias', 'Jurisprudências: atalho para o acervo');
    c.igual(await atributo(n, 'main#tela a.dx-bt[href="#acervo/modelos"]', 'href'), '#acervo/modelos', 'Jurisprudências: atalho para os modelos de peça');
    await abrirSecao(n, id, 'historico', 'Histórico');
    const todos = await quantos(n, '#trab-hist .dx-tempo li');
    await p.click('main#tela [data-a="trabalhista.hist"][data-id="documento"]');
    await p.waitForTimeout(100);
    const soDocs = await textos(n, '#trab-hist .dx-tempo li b');
    c.ok(soDocs.length > 0 && soDocs.length < todos && soDocs.every((t) => /Documento|documento|Pasta|conferida|Arquivo removido/.test(t)), `Histórico: o filtro "Documentos" deixa só os registros de documento (${soDocs.join(' | ')})`);
    await p.click('main#tela [data-a="trabalhista.hist"][data-id=""]');
    await p.waitForTimeout(100);
    c.igual(await quantos(n, '#trab-hist .dx-tempo li'), todos, 'Histórico: "Tudo" mostra de novo todos os registros');

    // ----- "Devolver ao comercial" (a pasta sai da advogada) -----
    await n.ir(`#trabalhista/${id}/resumo`);
    await acionar(n, botao('devolver'));
    await preencher(n, 'motivo', 'curto');
    await n.pagina.click(`${MODAL} button[type=submit]`);
    c.ok(await erroNoModal(n), 'Devolver ao comercial: motivo curto é barrado no formulário');
    await preencher(n, 'motivo', 'Falta o extrato do FGTS atualizado e a CTPS digital completa.');
    await enviar(n);
    await feito(n, 'Pasta devolvida ao comercial', 'Devolver ao comercial');
    c.ok(naEtapa(m, id, 'Documentos pendentes'), 'Devolver ao comercial: o caso voltou a "Documentos pendentes" no Bitrix24');
    c.ok(eventos(m, id).some((e) => e.titulo === 'Pasta devolvida ao comercial' && e.texto.includes('extrato do FGTS')), 'Devolver ao comercial: o motivo ficou no histórico');
    c.igual(await quantos(n, botao('devolver')) + await quantos(n, botao('conferir')), 0, 'depois de devolvida, os botões da advogada saem do cabeçalho');
    await semProblemas(n, 'advogada');
  } finally { await n.fechar(); }
}

/* ───── a Dra. Renata conferindo, protocolando e encerrando outra pasta ───── */

async function caminhoDoProcesso() {
  const n = await comExemplo({ persona: 907, rota: '#trabalhista' });
  try {
    const p = n.pagina, m = n.exemplo;
    const lista = await api(n, '/api/trabalhista/lista?etapa=' + encodeURIComponent('Pasta com a advogada'));
    const alvo = lista.casos.find((x) => !x.aceiteEm && x.id !== V.casoTrabId);
    c.ok(!!alvo, 'há outra pasta da Dra. Renata sem conferência no exemplo');
    if (!alvo) return;
    const id = alvo.id;
    await n.ir(`#trabalhista/${id}`);

    // conferir: sem o parâmetro definido, a tela pede a data limite e explica por quê
    await acionar(n, botao('conferir'));
    c.ok((await texto(n, MODAL)).includes('[DIAS]') && (await texto(n, MODAL)).includes('Parâmetros'), 'Conferir: o formulário explica que o prazo [DIAS] ainda não foi definido em Parâmetros');
    const limite = await diaUtil(n, 6);
    await preencher(n, 'limite', limite);
    await enviar(n);
    await feito(n, 'Pasta conferida', 'Conferir e iniciar prazo de protocolo');
    c.igual(String(m.f.negocios.get(id)[dx('LIMPROT')] || '').slice(0, 10), limite, 'Conferir: o limite de protocolo foi gravado no Bitrix24');
    c.ok(!!m.db.get("SELECT id FROM prazos WHERE caso_id = ? AND tipo = 'Petição inicial' AND advogado_id = '907'", id), 'Conferir: nasceu o prazo "Petição inicial" da Dra. Renata');
    c.ok((await textos(n, 'main#tela .dx-cab .dx-chip')).some((x) => x.startsWith('Protocolar até')), 'Conferir: o cabeçalho mostra "Protocolar até"');
    c.igual(await quantos(n, botao('conferir')), 0, 'Conferir: o botão sai depois da conferência');
    c.ok(await quantos(n, `${menu(id, 'prazos')} .dx-nselo`) === 1, 'Conferir: o menu mostra o prazo aberto');

    // protocolar pelo cabeçalho
    await acionar(n, botao('protocolar'));
    await preencher(n, 'processo', CNJ);
    await preencher(n, 'tribunal', '4ª Vara do Trabalho de Porto Alegre · TRT4');
    await enviar(n);
    await feito(n, 'Protocolo registrado', 'Registrar protocolo');
    c.ok(naEtapa(m, id, 'Protocolada · processo ativo'), 'Protocolo: o caso foi para "Protocolada · processo ativo"');
    c.igual(m.f.negocios.get(id)[dx('PROCESSO')], CNJ, 'Protocolo: o número CNJ ficou no Bitrix24');

    // movimentar e encerrar na seção Processo e fase
    await abrirSecao(n, id, 'processo', 'Processo e fase');
    c.ok((await texto(n, 'main#tela')).includes(CNJ), 'Processo e fase: o número do processo');
    await acionar(n, botao('movimentar'));
    await n.pagina.locator(`${MODAL} select[name="fase"]`).selectOption('Audiência inicial');
    await preencher(n, 'detalhe', 'Audiência inicial designada.');
    await enviar(n);
    await feito(n, 'Fase do processo atualizada', 'Movimentar a fase');
    c.igual(m.f.negocios.get(id)[dx('FASEDET')], 'Audiência inicial', 'Movimentar: a fase nova ficou no Bitrix24');
    c.ok((await texto(n, 'main#tela .dx-tempo.pontos li.t-azul')).includes('Audiência inicial'), 'Movimentar: a linha das fases marca a atual');
    await acionar(n, botao('encerrar'));
    await escolher(n, 'resultado', 'Acordo');
    await preencher(n, 'motivo', 'Acordo homologado na audiência inicial.');
    await enviar(n);
    c.ok(await erroNoModal(n) && (await texto(n, MODAL)).includes('Registre antes em Acordos e repasses'), 'Encerrar: "Acordo" sem acordo registrado é recusado, dizendo onde registrar');
    c.ok(naEtapa(m, id, 'Protocolada · processo ativo'), 'Encerrar: recusado, o caso não muda de etapa');
    m.f.negocios.get(id)[dx('ACVALOR')] = '9000|BRL';       // o acordo registrado em Acordos e repasses
    await enviar(n);
    await feito(n, 'Caso encerrado', 'Encerrar o caso');
    c.ok(naEtapa(m, id, 'Encerrada com êxito ou acordo'), 'Encerrar: com acordo, o caso vai para "Encerrada com êxito ou acordo"');
    c.igual(await quantos(n, botao('movimentar')) + await quantos(n, botao('encerrar')), 0, 'Encerrado: sem botões de processo');
    await abrirSecao(n, id, 'documentos', 'Documentos');
    c.igual(await quantos(n, botao('anexar')), 0, 'Encerrado: o checklist fica só para leitura');
    await semProblemas(n, 'caminho do processo', [/409/]);
  } finally { await n.fechar(); }
}

/* ───── a lista #trabalhista: filtro por etapa, busca, limpar, abrir ───── */

async function lista() {
  const n = await comExemplo({ persona: 907, rota: '#trabalhista' });
  try {
    const p = n.pagina;
    const d = await api(n, '/api/trabalhista/lista');
    c.igual(await texto(n, 'main#tela h1'), 'Pasta trabalhista', '#trabalhista: título');
    c.igual(await quantos(n, 'main#tela tr[data-a="trabalhista.abrir"]'), d.casos.length, '#trabalhista: uma linha por caso da advogada');
    c.ok(d.proprios && d.casos.every((x) => x.advogado === 'Dra. Renata Moura'), '#trabalhista: só os casos da Dra. Renata');
    c.ok(semLixo(await texto(n, 'main#tela')), '#trabalhista sem "undefined" nem "NaN"');
    await imagem(n, 'trabalhista-lista-1500.png');
    c.ok(await navegar(n, () => p.click('main#tela [data-a="trabalhista.etapa"][data-id="Pasta com a advogada"]'), 'etapa=Pasta com a advogada'), 'filtro por etapa vai para o endereço');
    const naEtapa = d.etapas.find((e) => e.nome === 'Pasta com a advogada').total;
    c.igual(await quantos(n, 'main#tela tr[data-a="trabalhista.abrir"]'), naEtapa, 'filtro por etapa: só as pastas com a advogada');
    await p.fill('main#tela form[data-f="trabalhista.buscar"] [name="busca"]', 'marcos antonio');
    c.ok(await navegar(n, () => p.click('main#tela form[data-f="trabalhista.buscar"] button[type=submit]'), 'busca=marcos antonio'), 'busca vai para o endereço, junto com a etapa');
    c.igual(await quantos(n, 'main#tela tr[data-a="trabalhista.abrir"]'), 1, 'busca sem acento acha o Marcos Antônio');
    c.ok(await navegar(n, () => p.click('main#tela [data-a="trabalhista.limpar"]'), 'etapa=Pasta com a advogada'), '"Limpar" tira a busca e mantém a etapa');
    c.ok(!(await endereco(n)).includes('busca='), '"Limpar": a busca saiu do endereço');
    c.ok(await navegar(n, () => p.click('main#tela [data-a="trabalhista.etapa"][data-id=""]'), '#trabalhista'), '"Todas" volta a lista inteira');
    c.ok(await navegar(n, () => p.click(`main#tela tr[data-a="trabalhista.abrir"][data-id="${V.casoTrabId}"]`), `trabalhista/${V.casoTrabId}/resumo`), 'a linha abre a pasta do caso');
    c.ok((await texto(n, 'main#tela .dx-trilha')).startsWith('Pasta trabalhista'), 'vindo da lista, a trilha volta para a lista');
    c.ok(await navegar(n, () => p.click('main#tela .dx-trilha a'), '#trabalhista'), 'a trilha leva de volta à lista');
    c.igual(await atributo(n, 'main#tela .dx-cab a.dx-bt', 'href'), '#funil', '"Abrir o funil trabalhista" leva ao funil');
    await semProblemas(n, 'lista');
  } finally { await n.fechar(); }
}

/* ───── outra advogada, o comercial e o acordo ───── */

async function outrasPessoas() {
  let n = await comExemplo({ persona: 905, rota: `#trabalhista/${V.casoTrabId}` });
  try {
    c.igual(await texto(n, 'main#tela h1'), 'Pasta não encontrada', 'outra advogada: a pasta da Dra. Renata não abre (404)');
    c.ok((await texto(n, 'main#tela')).includes('não está com você'), 'outra advogada: a tela explica que a pasta não é dela');
    c.ok(await navegar(n, () => n.pagina.click('main#tela .dx-vazio a.dx-bt'), '#trabalhista'), '"Ver os casos trabalhistas" leva à lista');
    await semProblemas(n, 'outra advogada', [/status of 404/]);           // a pasta de outra advogada responde 404 de propósito
  } finally { await n.fechar(); }

  n = await comExemplo({ persona: 906, rota: `#trabalhista/${V.casoTrabId}` });
  try {
    const p = n.pagina, m = n.exemplo;
    c.igual(await quantos(n, botao('devolver')) + await quantos(n, botao('conferir')), 0, 'comercial: sem os botões da advogada');
    c.ok((await texto(n, 'main#tela')).includes('A conferência desta pasta é de Dra. Renata Moura'), 'comercial: a tela diz de quem é a conferência');
    await abrirSecao(n, V.casoTrabId, 'prazos', 'Prazos');
    c.igual(await quantos(n, botao('novoPrazo')), 0, 'comercial: não cria prazo');
    await abrirSecao(n, V.casoTrabId, 'jurisprudencias', 'Jurisprudências');
    c.ok((await texto(n, 'main#tela')).includes('não tem acesso ao acervo'), 'comercial: jurisprudências sem acesso, com a explicação');

    // o lead que pediu atendimento humano: o comercial assume, responde e devolve à IA
    const lead = V.leadHumanoId;
    await n.ir(`#trabalhista/${lead}/qualificacao`);
    const conversaId = (await api(n, `/api/trabalhista/pasta?id=${lead}`)).conversa.id;
    c.ok(await quantos(n, botao('assumir')) > 0, 'comercial: "Assumir conversa" habilitado no lead que pediu atendimento');
    await acionar(n, botao('assumir'));
    await feito(n, 'Você assumiu a conversa', 'Assumir conversa');
    c.igual(m.db.get('SELECT estado, assumida_por_id FROM ia_conversas WHERE id = ?', conversaId), { estado: 'humano', assumida_por_id: '906' }, 'Assumir: a conversa ficou com o comercial e a IA em pausa');
    await p.fill('main#tela form[data-f="trabalhista.responder"] [name="texto"]', 'Olá, Juliana! Aqui é a Lúcia, do escritório.');
    await limparAvisos(n);
    await p.click('main#tela form[data-f="trabalhista.responder"] button[type=submit]');
    await feito(n, 'Resposta registrada', 'Responder ao cliente');
    c.ok(!!m.db.get("SELECT id FROM ia_mensagens WHERE conversa_id = ? AND de = 'humano' AND texto LIKE 'Olá, Juliana!%'", conversaId), 'Responder: a mensagem ficou na conversa');
    c.ok((await texto(n, 'main#tela .trab-ia')).includes('Olá, Juliana!'), 'Responder: a mensagem aparece na conversa da tela');
    await acionar(n, botao('devolverIa'));
    await feito(n, 'devolvida à IA Fernanda', 'Devolver à IA');
    c.igual(m.db.get('SELECT estado FROM ia_conversas WHERE id = ?', conversaId).estado, 'ativa', 'Devolver à IA: a IA volta a responder');

    // acordo do caso da Priscila (página 20): resumo, parcelas e o atalho para Acordos e repasses
    await n.ir(`#trabalhista/${V.casoAcordoId}/acordo`);
    const acordo = await texto(n, 'main#tela');
    c.ok(acordo.includes('R$ 12.000,00') && acordo.includes('4x') && acordo.includes('30%'), 'Acordo: valor, parcelas e honorários');
    c.igual(await quantos(n, 'main#tela .dx-tabela tbody tr'), 4, 'Acordo: as quatro parcelas lançadas');
    c.ok(acordo.includes('Vencida'), 'Acordo: a parcela atrasada aparece como vencida');
    c.igual(await atributo(n, `main#tela a.dx-bt[href="#acordos?caso=${V.casoAcordoId}"]`, 'href'), `#acordos?caso=${V.casoAcordoId}`, 'Acordo: atalho "Abrir em Acordos e repasses" com o caso');
    await semProblemas(n, 'comercial');
  } finally { await n.fechar(); }
}

/* ───── CRM sem dados de exemplo (Bitrix24 de mentira vazio) ───── */

async function real() {
  let n = await abrir({ modulos: MODULOS, real: true, usuario: 907, rota: '#trabalhista' });
  try {
    c.ok((await texto(n, 'main#tela')).includes('Nenhum caso trabalhista ainda'), 'real, advogada sem casos: estado vazio digno');
    c.ok(semLixo(await texto(n, 'main#tela')), 'real: lista vazia sem "undefined"');
    await imagem(n, 'trabalhista-real-vazio.png');
    await semProblemas(n, 'real vazio');
  } finally { await n.fechar(); }

  let id = 0;
  n = await abrir({
    modulos: MODULOS, real: true, usuario: 907, rota: '#trabalhista',
    antes: async (_pagina, t) => {
      id = t.f.novo(FUNIL, 'Pasta com a advogada', {
        TITLE: 'Cliente Real — Reclamação trabalhista', CONTACT_ID: t.f.contato({ nome: 'Cliente Real da Silva', telefone: '51999990000' }), NUMERO: 'TRB-2026-0001',
        TESE: 'Trabalhista', ORIGEM: 'Lead de tráfego', ADVOGADO: '907', COMERCIAL: '906', ASSIGNED_BY_ID: '907',
      });
    },
  });
  try {
    await n.ir(`#trabalhista/${id}`);
    const tela = await texto(n, 'main#tela');
    c.ok((await texto(n, 'main#tela .trab-ia')).includes('não conectado'), 'real: a qualificação da IA aparece como "não conectada"');
    c.ok(tela.includes('Sem CPF') && tela.includes('Contrato não enviado'), 'real: as etiquetas dizem o que falta, sem inventar dado');
    c.ok(tela.includes('A IA Fernanda preenche estes dados'), 'real: Resumo do caso vazio explica de onde vêm os dados');
    c.ok(await n.pagina.locator(botao('zip')).isDisabled(), 'real: "Baixar todos em PDF" desabilitado sem nenhum PDF');
    c.igual(await quantos(n, 'main#tela .trab-docs li.pendente'), 9, 'real: os nove documentos pendentes');
    c.ok(semLixo(tela), 'real: pasta sem "undefined" nem "NaN"');
    await imagem(n, 'trabalhista-real-pasta.png');
    for (const [secao, rotulo, trecho] of [['qualificacao', 'Qualificação', 'Para a IA Fernanda qualificar'], ['contrato', 'Contrato', 'Ainda não'], ['reuniao', 'Reunião', 'Não marcada'],
      ['prazos', 'Prazos', 'Nenhum prazo ainda'], ['processo', 'Processo e fase', 'Ainda não protocolado'], ['acordo', 'Acordo e repasses', 'Nenhum acordo registrado'], ['historico', 'Histórico', 'Caso criado']]) {
      await abrirSecao(n, id, secao, rotulo);
      const t = await texto(n, 'main#tela');
      c.ok(t.includes(trecho) && semLixo(t), `real: ${rotulo} com estado vazio ("${trecho}")`);
    }
    await semProblemas(n, 'real com caso');
  } finally { await n.fechar(); }

  // Texto de fora com HTML — nome do cliente, campos do Bitrix24, nome de arquivo no Drive, comentário do Portal, histórico e
  // conversa da IA: aparece como foi escrito e nada entra na página (nenhuma imagem, script, diálogo ou violação de CSP).
  // A mesma pasta tem a conversa encerrada ("Assumir conversa" desligado com o motivo) e o Bitrix24 caindo no meio de um salvar.
  let xss = 0, conversaXss = 0;
  n = await abrir({
    modulos: MODULOS, real: true, usuario: 907, rota: '#trabalhista',
    antes: async (_pagina, t) => {
      const raiz = t.f.pasta(t.f.pasta(IDS.drive.Clientes, 'sem-cpf - Cliente'), 'TRB-2026-0002');
      const ctps = t.f.arquivo(t.f.pasta(raiz, 'Documentos do cliente'), `03 - CTPS ${IMG}.pdf`, pdfMinimo('ctps'));
      t.f.arquivo(t.f.pasta(raiz, 'Protocolos'), `Protocolo ${SCRIPT}.pdf`, pdfMinimo('protocolo'));
      xss = t.f.novo(FUNIL, 'Pasta com a advogada', {
        TITLE: `Título ${SCRIPT} — Reclamação trabalhista`, CONTACT_ID: t.f.contato({ nome: `Cliente ${IMG}`, telefone: '51999990000' }), NUMERO: 'TRB-2026-0002',
        TESE: 'Trabalhista', ORIGEM: 'Lead de tráfego', CAMPANHA: `Campanha ${SCRIPT}`, ADVOGADO: '907', COMERCIAL: '906', ASSIGNED_BY_ID: '907', PASTA: String(raiz),
        VINCULO: `Cargo ${IMG} · ${SCRIPT}`, PERIODO: `Período ${SCRIPT}`, RECLAMADA: `Reclamada ${IMG}`,
        CHECKLIST: JSON.stringify({
          ctps: { situacao: 'enviado', arquivos: [{ id: ctps, nome: `03 - CTPS ${IMG}.pdf`, tamanho: 400, em: new Date().toISOString() }], justificativa: '' },
          provas: { situacao: 'nao_aplica', arquivos: [], justificativa: `Sem provas ${IMG} ${SCRIPT}` },
        }),
      });
      t.f.comentario(xss, `[Portal do Parceiro] Parceira ${IMG}\nMensagem ${SCRIPT}`);
      const agora = new Date().toISOString();
      t.db.ins('eventos', { caso_id: xss, quando: agora, quem_id: '906', quem_nome: `Lúcia ${IMG}`, tipo: 'cliente', titulo: `Registro ${SCRIPT}`, texto: `Texto ${IMG}` });
      conversaXss = t.db.ins('ia_conversas', { caso_id: xss, ia: 'fernanda', cliente: `Cliente ${IMG}`, telefone: '5551999990000', estado: 'encerrada', atualizado_em: agora });
      t.db.ins('ia_mensagens', { conversa_id: conversaXss, de: 'cliente', texto: `Oi ${IMG}`, quando: agora });
      t.db.ins('ia_mensagens', { conversa_id: conversaXss, de: 'ia', texto: `Olá ${SCRIPT}`, quando: agora });
    },
  });
  try {
    const p = n.pagina;
    c.ok((await textos(n, 'main#tela tr[data-a="trabalhista.abrir"]')).some((x) => x.includes(`Cliente ${IMG}`)), 'HTML nos dados: a lista mostra o nome do cliente como texto');
    c.igual(await injetado(n), 0, 'HTML nos dados: nada entrou na lista');
    await n.ir(`#trabalhista/${xss}`);
    c.igual(await texto(n, 'main#tela h1'), `Cliente ${IMG} · reclamação trabalhista`, 'HTML no nome do cliente: o título mostra o texto como foi escrito');
    const resumo = await texto(n, 'main#tela');
    c.ok([`Reclamada ${IMG}`, `Período ${SCRIPT}`, `Cargo ${IMG}`, `Oi ${IMG}`, `Olá ${SCRIPT}`].every((x) => resumo.includes(x)), 'HTML nos campos do Bitrix24 e na conversa da IA: o Resumo mostra como texto');
    c.ok((await textos(n, 'main#tela .dx-cab .dx-chip')).some((x) => x.includes(`Campanha ${SCRIPT}`)), 'HTML na campanha: a etiqueta da origem mostra como texto');
    c.igual(await injetado(n), 0, 'HTML nos dados: nada entrou no Resumo');
    await imagem(n, 'trabalhista-real-html-nos-dados.png');
    const assumir = p.locator('main#tela .trab-ia button.dx-bt', { hasText: 'Assumir conversa' });
    c.ok(await assumir.isDisabled(), 'conversa encerrada: "Assumir conversa" desabilitado');
    c.ok((await texto(n, 'main#tela .trab-ia')).includes('encerrou esta conversa'), 'conversa encerrada: o motivo aparece junto do botão');
    await abrirSecao(n, xss, 'documentos', 'Documentos');
    const docs = await texto(n, 'main#tela');
    c.ok(docs.includes(`CTPS ${IMG}.pdf`) && docs.includes(`Sem provas ${IMG} ${SCRIPT}`) && docs.includes(`Protocolo ${SCRIPT}.pdf`), 'HTML em nome de arquivo do Drive e na justificativa: Documentos mostra como texto');
    const baixado = await n.baixar(() => p.click(botao('arquivo')));
    c.ok(baixado.bytes.subarray(0, 5).toString('latin1') === '%PDF-' && baixado.nome.endsWith('.pdf'), `o arquivo com HTML no nome desce (${baixado.nome})`);
    c.igual(await injetado(n), 0, 'HTML nos dados: nada entrou em Documentos');
    await abrirSecao(n, xss, 'historico', 'Histórico');
    const hist = await texto(n, 'main#tela');
    c.ok(hist.includes(`Mensagem ${SCRIPT}`) && hist.includes(`Registro ${SCRIPT}`) && hist.includes(`Texto ${IMG}`), 'HTML no comentário do Portal e no histórico: aparece como texto');
    c.igual(await injetado(n), 0, 'HTML nos dados: nada entrou no Histórico');
    await abrirSecao(n, xss, 'qualificacao', 'Qualificação');
    const form = 'main#tela form[data-f="trabalhista.qualificacao"]';
    c.igual(await p.inputValue(`${form} [name="reclamada"]`), `Reclamada ${IMG}`, 'HTML no campo do Bitrix24: o formulário traz o valor como texto');
    c.igual(await injetado(n), 0, 'HTML nos dados: nada entrou na Qualificação');
    // o Bitrix24 cai no salvar: a pessoa lê o motivo, nada vai para o histórico; de novo, grava
    n.f.falhar('crm.deal.update', 1);
    await p.fill(`${form} [name="reclamada"]`, 'Viação Sul Ltda.');
    await limparAvisos(n);
    await p.click(`${form} button[type=submit]`);
    c.ok(await avisou(n, 'O Bitrix24 não respondeu'), 'Bitrix24 fora no salvar: a tela avisa que o Bitrix24 não respondeu');
    c.igual(n.db.get("SELECT COUNT(*) AS n FROM eventos WHERE caso_id = ? AND titulo = 'Dados da qualificação atualizados'", xss).n, 0, 'Bitrix24 fora no salvar: nada foi para o histórico');
    c.igual(n.f.negocios.get(xss)[dx('RECLAMADA')], `Reclamada ${IMG}`, 'Bitrix24 fora no salvar: o negócio ficou como estava');
    await limparAvisos(n);
    await p.click(`${form} button[type=submit]`);
    await feito(n, 'Qualificação salva', 'de novo, com o Bitrix24 de volta');
    c.igual(n.f.negocios.get(xss)[dx('RECLAMADA')], 'Viação Sul Ltda.', 'de novo: a reclamada foi gravada');
    await semProblemas(n, 'real com HTML nos dados', [/status of 502/]);       // o 502 do Bitrix24 fora é provocado de propósito
  } finally { await n.fechar(); }

  // O comercial que não é o do caso não recebe a conversa da IA: a tela diz quem a vê, sem dizer que ela não existe.
  let alheio = 0;
  n = await abrir({
    modulos: MODULOS, real: true, usuario: 906, rota: '#trabalhista',
    antes: async (_pagina, t) => {
      alheio = t.f.novo(FUNIL, 'Pasta com a advogada', { TITLE: 'Cliente Outro — Reclamação trabalhista', CONTACT_ID: t.f.contato({ nome: 'Cliente Outro da Silva' }), NUMERO: 'TRB-2026-0003', TESE: 'Trabalhista', ADVOGADO: '907', ASSIGNED_BY_ID: '907' });
      const agora = new Date().toISOString();
      const cv = t.db.ins('ia_conversas', { caso_id: alheio, ia: 'fernanda', cliente: 'Cliente Outro da Silva', estado: 'ativa', atualizado_em: agora });
      t.db.ins('ia_mensagens', { conversa_id: cv, de: 'ia', texto: 'Olá! Sou a Fernanda.', quando: agora });
    },
  });
  try {
    await n.ir(`#trabalhista/${alheio}`);
    const ia = await texto(n, 'main#tela .trab-ia');
    c.ok(ia.includes('aparece para a advogada e o comercial do caso') && !ia.includes('ainda não conversou') && !ia.includes('Olá! Sou a Fernanda'), 'comercial de outro caso: sem a conversa, a tela diz quem a vê');
    await semProblemas(n, 'real, comercial de outro caso');
  } finally { await n.fechar(); }

  // Reunião às 23h45 de hoje em Brasília, que já é amanhã em UTC: com o relógio do navegador às 23h30, a tela diz "Hoje".
  let tarde = 0;
  n = await abrir({
    modulos: MODULOS, real: true, usuario: 907, rota: '#trabalhista',
    antes: async (pagina, t) => {
      await pagina.clock.setFixedTime(new Date('2026-12-14T23:30:00-03:00'));
      tarde = t.f.novo(FUNIL, 'Pasta com a advogada', {
        TITLE: 'Cliente Tarde — Reclamação trabalhista', CONTACT_ID: t.f.contato({ nome: 'Cliente Tarde da Silva' }), NUMERO: 'TRB-2026-0004', TESE: 'Trabalhista',
        ADVOGADO: '907', ASSIGNED_BY_ID: '907', REUNIAOEM: '2026-12-14T23:45:00-03:00',
      });
    },
  });
  try {
    await n.ir(`#trabalhista/${tarde}/reuniao`);
    const reuniao = await texto(n, 'main#tela .dx-fatos');
    c.ok(reuniao.includes('23:45') && reuniao.includes('Hoje') && !reuniao.includes('Amanhã'), `reunião às 23h45 em Brasília (já o dia seguinte em UTC): a tela diz "Hoje" (${reuniao.replace(/\s+/g, ' ')})`);
    await semProblemas(n, 'real, reunião perto da meia-noite');
  } finally { await n.fechar(); }

  n = await abrir({ modulos: MODULOS, real: true, usuario: 901, rota: '#trabalhista' });
  try {
    c.ok((await texto(n, 'main#tela')).includes('Os leads chegam pelo Funil trabalhista'), 'real, diretoria: estado vazio explica de onde vêm os casos');
    await semProblemas(n, 'real diretoria');
  } finally { await n.fechar(); }

  // Histórico que passou do teto de uma leitura (3.000 encerrados mais novos que o lead): o caso em andamento mais antigo
  // continua na lista e na busca, e a tela avisa que a leitura é parcial. O cliente do Bitrix24 registra o corte: calado aqui.
  const original = console.error;
  console.error = () => {};
  try {
    n = await abrir({
      modulos: MODULOS, real: true, usuario: 901, rota: '#trabalhista',
      antes: async (_pagina, t) => {
        t.f.novo(FUNIL, 'Novo lead', { TITLE: 'Bruno Antigo — Reclamação trabalhista', CONTACT_ID: t.f.contato({ nome: 'Bruno Antigo da Costa' }), TESE: 'Trabalhista', COMERCIAL: '906' });
        for (let i = 0; i < 3001; i++) t.f.novo(FUNIL, 'Desqualificado', { TITLE: `Lead ${i} — Reclamação trabalhista` });
      },
    });
    try {
      const p = n.pagina;
      c.igual(await quantos(n, 'main#tela .dx-nota:has-text("Leitura parcial do funil")'), 1, 'mais de 3.000 encerrados: a lista avisa que a leitura é parcial');
      c.ok((await textos(n, 'main#tela tr[data-a="trabalhista.abrir"]'))[0].includes('Bruno Antigo da Costa'), 'mais de 3.000 encerrados: o lead em andamento mais antigo abre a lista');
      await p.fill('main#tela form[data-f="trabalhista.buscar"] [name="busca"]', 'bruno antigo');
      c.ok(await navegar(n, () => p.click('main#tela form[data-f="trabalhista.buscar"] button[type=submit]'), 'busca=bruno antigo'), 'mais de 3.000 encerrados: a busca vai para o endereço');
      c.igual(await quantos(n, 'main#tela tr[data-a="trabalhista.abrir"]'), 1, 'mais de 3.000 encerrados: a busca acha o lead em andamento');
      c.ok(semLixo(await texto(n, 'main#tela')), 'mais de 3.000 encerrados: sem "undefined" nem "NaN"');
      await semProblemas(n, 'real com histórico grande');
    } finally { await n.fechar(); }
  } finally { console.error = original; }
}

(async () => {
  for (const [nome, roteiro] of [['advogada', advogada], ['caminho do processo', caminhoDoProcesso], ['lista', lista], ['outras pessoas', outrasPessoas], ['real', real]]) {
    try { await roteiro(); } catch (e) { c.ok(false, `${nome}: o roteiro parou — ${String((e && e.stack) || e).split('\n').slice(0, 3).join(' ')}`); }
  }
  // Auditoria do front: no celular (390 × 844) a tela não pode rolar de lado (etiqueta, botão ou grade que passava da borda).
  try {
    const cel = await abrir({ persona: 907, rota: '#trabalhista', modulos: MODULOS, largura: 390, altura: 844 });
    try {
      c.igual(await cel.rolagemDeLado(['#trabalhista', '#trabalhista/1002/resumo', '#trabalhista/1002/qualificacao', '#trabalhista/1002/contrato', '#trabalhista/1002/reuniao', '#trabalhista/1002/documentos', '#trabalhista/1002/prazos', '#trabalhista/1002/processo', '#trabalhista/1002/acordo', '#trabalhista/1002/jurisprudencias', '#trabalhista/1002/historico']), [], 'celular 390 × 844: nenhuma rota da tela rola de lado');
      c.ok(cel.semErros(), 'celular 390 × 844: sem erro de JavaScript: ' + cel.erros.join(' | '));
    } finally { await cel.fechar(); }
  } catch (e) { c.ok(false, `celular: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  c.fim();
})();
