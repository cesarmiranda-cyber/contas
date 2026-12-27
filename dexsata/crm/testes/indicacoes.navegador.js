'use strict';
// Roteiro de navegador do módulo "indicacoes": #indicacoes (Funil de indicações).
// Modo de exemplo como diretoria (901) e coordenação administrativa (903); o CRM sem dados de exemplo (Bitrix24 de mentira)
// com um caso preparado e HTML no dado; e o celular (390 × 844) sem rolagem de lado. A tela só lê: confere-se que nada é gravado.
//   node crm/testes/indicacoes.navegador.js            INDICACOES_IMAGENS=/pasta guarda imagens das telas
const path = require('node:path');
const { abrir, conferidor } = require('./navegador');
const ETAPAS = require('../../bitrix/etapas.json');

const MODULOS = ['indicacoes'];
const IMAGENS = process.env.INDICACOES_IMAGENS || '';
const c = conferidor();

const esperar = (n, fn, arg) => n.pagina.waitForFunction(fn, arg, { timeout: 10000 }).then(() => true, () => false);
const comTexto = (n, seletor, trecho) => esperar(n, ([s, t]) => { const e = document.querySelector(s); return !!e && e.innerText.includes(t); }, [seletor, trecho]);
const semModal = (n) => esperar(n, () => !document.querySelector('.dx-modal'));
const texto = (n, seletor) => n.pagina.locator(seletor).first().innerText().catch(() => '');
const quantos = (n, seletor) => n.pagina.locator(seletor).count();
const semLixo = async (n) => !/undefined|NaN|\[object /.test(await texto(n, 'main#tela'));
const imagem = async (n, nome) => { if (IMAGENS) await n.imagem(path.join(IMAGENS, nome)); };
const escritas = (f) => f.chamadas.filter((x) => /\.(add|update|delete|complete|uploadfile|addsubfolder)$/.test(x.metodo)).length;
const coluna = (n, etapa) => n.pagina.locator('.indicacoes-quadro .dx-qcol', { has: n.pagina.locator('h3', { hasText: etapa }) }).first();
// Clica (ou preenche e envia) e espera a tela redesenhar: sem baixar a marca antes, o "pronto" da tela anterior valeria.
async function eRedesenha(n, fazer) {
  await n.pagina.evaluate(() => { document.body.dataset.pronto = '0'; });
  await fazer();
  await n.pronto();
}
const abrirExemplo = (o) => abrir({ modulos: MODULOS, extensoes: [], ...o });
async function calado(fazer) {
  const original = console.error;
  console.error = () => {};
  try { return await fazer(); } finally { console.error = original; }
}

/* ───────────── diretoria (901), exemplo ───────────── */

async function diretoria() {
  const n = await abrirExemplo({ persona: 901, rota: '#indicacoes' });
  try {
    const p = n.pagina;
    c.igual(await texto(n, 'main#tela h1'), 'Funil de indicações', 'título');
    c.ok((await p.locator('#dx-menu a[href="#indicacoes"], nav a[href="#indicacoes"]').count()) >= 1, 'o menu tem "Funil de indicações"');
    c.igual(await p.locator('.dx-cab-acoes a', { hasText: '+ Cadastro manual' }).getAttribute('href'), '#cadastro', '"+ Cadastro manual" leva ao cadastro');
    c.igual(await p.locator('.dx-cab-acoes a', { hasText: 'Pastas dos clientes' }).getAttribute('href'), '#pastas', '"Pastas dos clientes" leva às pastas');
    const abas = await p.locator('main#tela .dx-abas a').allInnerTexts();
    c.ok(abas.length === 5 && abas[0].startsWith('Indicações e defesas') && abas[1].startsWith('Chamados das parceiras') && abas[2].startsWith('Diligências da parceira') && abas[3].startsWith('Documentos monitorados') && abas[4].startsWith('Atividade no Portal'), `as cinco abas (${abas.join(' / ')})`);
    c.ok(/\d/.test(await p.locator('#dx-menu a[href="#indicacoes"], nav a[href="#indicacoes"]').first().innerText()), 'o menu mostra o selo do Funil (o que espera a DEXSATA)');
    c.igual(await p.locator('main#tela .dx-kpi-r').allInnerTexts(), ['Total no funil', 'Aguardando anuência', 'Respondeu NÃO', 'Em precificação ou orçamento', 'Rascunhos parados há +24h'], 'os cinco indicadores');
    const titulos = (await p.locator('.indicacoes-quadro .dx-qcol h3').allInnerTexts()).map((t) => t.replace(/\s·\s\d+$/, '').trim());
    c.igual(titulos, ETAPAS['Indicações'].map((e) => e.nome), 'todas as etapas do funil Indicações, na ordem do Bitrix24');
    c.igual(await quantos(n, '.indicacoes-quadro .dx-qcol.recolhida'), 7, 'as sete etapas encerradas começam recolhidas');
    c.ok((await coluna(n, 'Cliente respondeu NÃO').locator('.dx-ficha').count()) >= 2, '"Cliente respondeu NÃO" fica aberta, com os cartões');
    const rasc = coluna(n, 'Rascunho');
    c.ok((await rasc.locator('.dx-ficha').count()) >= 2, 'os rascunhos aparecem');
    c.ok((await rasc.innerText()).includes('parado há +24h'), 'o rascunho parado tem o selo');
    const um = await rasc.locator('.dx-ficha').first().innerText();
    c.ok(/SOL-\d{4}-\d{4}/.test(um) && /\*\*\*\.\d{3}\.\d{3}-\*\*/.test(um) && um.includes('veio do Portal') && /na etapa há/.test(um), `cartão: número, CPF mascarado, selo e tempo na etapa (${um.replace(/\n/g, ' | ')})`);
    c.ok((await texto(n, '.indicacoes-quadro')).includes('cadastro manual'), 'o selo "cadastro manual" aparece');
    c.ok(await semLixo(n), 'nenhum "undefined" ou "NaN"');
    await imagem(n, 'indicacoes-901.png');
    const antes = escritas(n.f);

    // encerradas: mostrar e recolher
    const exito = coluna(n, 'Encerrada com êxito');
    const total = Number((await exito.locator('.indicacoes-rec b').innerText()).trim());
    c.ok(total >= 2, `a coluna recolhida mostra a contagem (${total})`);
    await exito.locator('[data-a="indicacoes.expandir"]').click();
    c.ok(await esperar(n, () => { const col = Array.from(document.querySelectorAll('.indicacoes-quadro .dx-qcol')).find((x) => x.querySelector('h3').textContent.startsWith('Encerrada com êxito')); return col && !col.classList.contains('recolhida') && col.querySelectorAll('.dx-ficha').length >= 2; }), '"Mostrar" abre a coluna encerrada com os cartões');
    await coluna(n, 'Encerrada com êxito').locator('[data-a="indicacoes.recolher"]').click();
    c.ok(await esperar(n, () => Array.from(document.querySelectorAll('.indicacoes-quadro .dx-qcol.recolhida h3')).some((h) => h.textContent.startsWith('Encerrada com êxito'))), '"Recolher" fecha de novo');
    // orçamento recusado pela parceira: o cartão diz o motivo; o painel mostra o bloco da recusa
    await coluna(n, 'Orçamento recusado').locator('[data-a="indicacoes.expandir"]').click();
    const recusado = coluna(n, 'Orçamento recusado').locator('.dx-ficha', { hasText: 'Ivone' }).first();
    c.ok(await recusado.waitFor({ timeout: 5000 }).then(() => true, () => false) && (await recusado.innerText()).includes('recusado · Preço'), 'recusa: o cartão mostra "recusado · motivo"');
    await recusado.click();
    c.ok(await comTexto(n, '.dx-modal', 'Orçamento recusado pela parceira'), 'recusa: o painel do caso mostra o bloco da recusa');
    c.ok((await texto(n, '.dx-modal')).includes('Motivo: Preço'), 'recusa: com o motivo');
    await p.click('.dx-modal .dx-modal-x');
    await semModal(n);
    await coluna(n, 'Orçamento recusado').locator('[data-a="indicacoes.recolher"]').click();

    // cartão → painel do caso
    await coluna(n, 'Aguardando anuência do cliente').locator('.dx-ficha').first().click();
    c.ok(await comTexto(n, '.dx-modal', 'Documentos que vieram do Portal'), 'o cartão abre o painel do caso');
    const modal = await texto(n, '.dx-modal');
    c.ok(modal.includes('Aguardando anuência do cliente') && modal.includes('Histórico de etapas e eventos') && modal.includes('Conversa com a parceira'), 'painel: etapa, histórico e conversa');
    c.ok(/SOL-\d{4}-\d{4}/.test(await texto(n, '.dx-modal h2, .dx-modal-t, .dx-modal header')), 'painel: o número do caso no título');
    const bitrix = p.locator('.dx-modal a', { hasText: 'Abrir no Bitrix24' });
    c.ok(/^https:\/\/dexsata\.bitrix24\.com\.br\/crm\/deal\/details\/\d+\/$/.test(await bitrix.getAttribute('href')), '"Abrir no Bitrix24" aponta para o negócio');
    c.igual([await bitrix.getAttribute('target'), await bitrix.getAttribute('rel')], ['_blank', 'noopener noreferrer'], '"Abrir no Bitrix24" abre em outra aba, sem passar a página');
    c.igual(await p.locator('.dx-modal a', { hasText: 'Anuências e documentos' }).getAttribute('href'), '#anuencias', 'atalho para Anuências (onde a etapa anda)');
    c.ok(/^#pasta\/\d+\/historico$/.test(await p.locator('.dx-modal a', { hasText: 'Pasta do cliente' }).getAttribute('href')), 'atalho para a Pasta do cliente');
    c.igual(await quantos(n, '.dx-modal select, .dx-modal [data-a*="mover"], .dx-modal [data-a*="etapa"]'), 0, 'o painel não move etapa');
    await imagem(n, 'indicacoes-caso-901.png');
    await p.click('.dx-modal .dx-modal-x');
    await semModal(n);

    // filtros: busca e parceira
    await p.fill('[data-f="indicacoes.filtrar"] [name="busca"]', 'prado');
    await eRedesenha(n, () => p.click('[data-f="indicacoes.filtrar"] button[type="submit"]'));
    c.ok(await esperar(n, () => location.hash.includes('busca=prado')), 'a busca vai para o endereço (dá para compartilhar)');
    c.igual(await quantos(n, '.indicacoes-quadro .dx-ficha'), 1, 'a busca deixa só o caso encontrado');
    c.ok((await texto(n, '.indicacoes-quadro')).includes('Prado'), 'e é o caso certo');
    await eRedesenha(n, () => p.locator('.indicacoes-bts a', { hasText: 'Limpar' }).click());
    c.ok((await quantos(n, '.indicacoes-quadro .dx-ficha')) > 10, '"Limpar" volta ao quadro inteiro');
    const parceira = await p.locator('[data-f="indicacoes.filtrar"] [name="parceira"] option').nth(1).getAttribute('value');
    await p.selectOption('[data-f="indicacoes.filtrar"] [name="parceira"]', parceira);
    await eRedesenha(n, () => p.click('[data-f="indicacoes.filtrar"] button[type="submit"]'));
    c.ok(await esperar(n, (v) => location.hash.includes(`parceira=${v}`), parceira), 'o filtro de parceira vai para o endereço');
    const nome = await p.locator(`[data-f="indicacoes.filtrar"] [name="parceira"] option[value="${parceira}"]`).innerText();
    const rodapes = await p.locator('.indicacoes-quadro .dx-ficha').allInnerTexts();
    c.ok(rodapes.length > 0 && rodapes.every((t) => t.includes(nome)), `só cartões da parceira escolhida (${nome})`);
    await p.fill('[data-f="indicacoes.filtrar"] [name="busca"]', 'a');
    await p.click('[data-f="indicacoes.filtrar"] button[type="submit"]');
    c.ok(await comTexto(n, '[data-f="indicacoes.filtrar"]', 'pelo menos 2 caracteres'), 'busca curta: o erro aparece no campo');
    await p.fill('[data-f="indicacoes.filtrar"] [name="busca"]', 'nadaencontrado');
    await eRedesenha(n, () => p.click('[data-f="indicacoes.filtrar"] button[type="submit"]'));
    c.ok((await texto(n, 'main#tela')).includes('Nada com estes filtros'), 'sem resultado: diz o que fazer');

    // chamados
    await n.ir('#indicacoes?aba=chamados');
    c.igual((await p.locator('.indicacoes-quadro .dx-qcol h3').allInnerTexts()).map((t) => t.replace(/\s·\s\d+$/, '').trim()), ETAPAS.Chamados.map((e) => e.nome), 'chamados: as etapas do funil Chamados');
    c.igual(await p.locator('main#tela .dx-abas [aria-current], main#tela .dx-abas .ativa, main#tela .dx-abas a.on').first().innerText().then((t) => t.split('\n')[0].trim()).catch(() => ''), 'Chamados das parceiras', 'chamados: a aba fica marcada');
    await coluna(n, 'Respondido').locator('.dx-ficha', { hasText: 'SOL-' }).first().click();
    c.ok(await comTexto(n, '.dx-modal', 'Conversa'), 'chamado: o painel abre com a conversa');
    c.ok(/^#pasta\/\d+\/chamados\?chamado=\d+$/.test(await p.locator('.dx-modal a', { hasText: 'Chamados na pasta do cliente' }).first().getAttribute('href')), 'chamado: atalho para a seção Chamados da Pasta, já no chamado');
    await imagem(n, 'indicacoes-chamado-901.png');
    await p.click('.dx-modal .dx-modal-x');
    await semModal(n);

    // diligências
    await n.ir('#indicacoes?aba=diligencias');
    c.igual((await p.locator('.indicacoes-quadro .dx-qcol h3').allInnerTexts()).map((t) => t.replace(/\s·\s\d+$/, '').trim()), ETAPAS['Diligências da parceira'].map((e) => e.nome), 'diligências: as etapas do funil');
    await coluna(n, 'Em andamento').locator('.dx-ficha').first().click();
    c.ok(await comTexto(n, '.dx-modal', 'Itens pedidos'), 'diligência: o painel mostra os itens pedidos');
    c.ok((await quantos(n, '.dx-modal a[href*="/prazos"]')) >= 1, 'diligência: atalho para os prazos da Pasta');
    await imagem(n, 'indicacoes-diligencia-901.png');
    await p.click('.dx-modal .dx-modal-x');
    await semModal(n);

    // documentos monitorados
    await n.ir('#indicacoes?aba=monitorados');
    c.igual(await p.locator('main#tela .dx-abas [aria-current], main#tela .dx-abas .ativa, main#tela .dx-abas a.on').first().innerText().then((t) => t.split('\n')[0].trim()).catch(() => ''), 'Documentos monitorados', 'monitorados: a aba fica marcada');
    c.igual(await p.locator('main#tela .dx-kpi-r').allInnerTexts(), ['Parceiras com monitoramento', 'Documentos monitorados', 'Defesas captadas no período'], 'monitorados: os três indicadores');
    c.igual(await quantos(n, '.indicacoes-quadro'), 0, 'monitorados: lista por parceira, sem quadro de etapas');
    const cartoesM = await p.locator('#indicacoes-monitorados .indicacoes-monit').allInnerTexts();
    c.ok(cartoesM.length >= 6, `monitorados: um cartão por parceira (${cartoesM.length})`);
    c.ok(cartoesM.some((t) => /sem monitoramento/i.test(t) && t.includes('Portal do Parceiro')), 'monitorados: a parceira sem documentos aparece como "sem monitoramento"');
    c.ok(cartoesM.some((t) => /\d+ de 20 documentos/i.test(t)), 'monitorados: "x de 20" no cartão');
    const tudoM = await texto(n, '#indicacoes-monitorados');
    c.ok(/\*\*\*\.\d{3}\.\d{3}-\*\*/.test(tudoM) && !/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/.test(tudoM), 'monitorados: CPF sempre mascarado');
    c.ok(/Sócio administrador/.test(tudoM) && /defesas? captadas?/.test(tudoM), 'monitorados: nome, papel e as defesas captadas');
    c.ok(await semLixo(n), 'monitorados: nenhum "undefined" ou "NaN"');
    const rem = await texto(n, '#indicacoes-removidos');
    c.ok(rem.includes('Removidos pelas parceiras') && rem.includes('Ex-sócio Paulo Lemos') && rem.includes('***.188.920-**'), `monitorados: o histórico do que as parceiras removeram no Portal (${rem.replace(/\n/g, ' | ').slice(0, 200)})`);
    await imagem(n, 'indicacoes-monitorados-901.png');
    await p.locator('#indicacoes-monitorados .indicacoes-mcasos button').first().click();
    c.ok(await comTexto(n, '.dx-modal', 'Abrir no Bitrix24'), 'monitorados: a defesa ligada abre o painel do caso');
    c.ok((await texto(n, '.dx-modal')).includes('defesa captada'), 'monitorados: o painel é o da defesa captada');
    await p.click('.dx-modal .dx-modal-x');
    await semModal(n);
    await p.fill('[data-f="indicacoes.filtrar"] [name="busca"]', 'ritter');
    await eRedesenha(n, () => p.click('[data-f="indicacoes.filtrar"] button[type="submit"]'));
    c.ok(await esperar(n, () => location.hash.includes('aba=monitorados') && location.hash.includes('busca=ritter')), 'monitorados: a busca fica na aba');
    c.igual(await quantos(n, '#indicacoes-monitorados .indicacoes-mdocs > li'), 1, 'monitorados: a busca pelo nome do sócio deixa só o documento dele');

    // atividade no Portal (o Portal de mentira do exemplo)
    await n.ir('#indicacoes?aba=atividade');
    c.ok((await texto(n, 'main#tela')).includes('Modo de exemplo: a atividade vem do Portal de mentira'), 'atividade: avisa que é exemplo');
    const linhasA = await p.locator('main#tela .indicacoes-ativ tbody tr').allInnerTexts();
    c.ok(linhasA.length >= 10, `atividade: uma linha por ação das parceiras (${linhasA.length})`);
    c.ok(linhasA.some((t) => t.includes('espera a DEXSATA')), 'atividade: o que espera a DEXSATA tem o selo');
    c.ok(linhasA.some((t) => t.includes('Removeu um documento monitorado')), 'atividade: a remoção de documento monitorado aparece');
    c.igual(await p.locator('main#tela .dx-kpi-r').allInnerTexts(), ['Ações das parceiras', 'Ações que pediam a DEXSATA no período', 'Mensagens da parceira', 'Parceiras ativas'], 'atividade: os quatro indicadores');
    c.ok(await semLixo(n), 'atividade: nenhum "undefined" ou "NaN"');
    await imagem(n, 'indicacoes-atividade-901.png');
    await p.locator('main#tela .indicacoes-ativ tbody button[data-a="indicacoes.abrir"]').first().click();
    c.ok(await comTexto(n, '.dx-modal', 'Abrir no Bitrix24'), 'atividade: o registro abre o painel');
    await p.click('.dx-modal .dx-modal-x');
    await semModal(n);

    c.igual(escritas(n.f), antes, 'a tela não gravou nada no Bitrix24');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `diretoria: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

/* ───────────── coordenação administrativa (903) e perfis sem acesso ───────────── */

async function coordenacaoAdm() {
  const n = await abrirExemplo({ persona: 903, rota: '#indicacoes' });
  try {
    c.igual(await texto(n, 'main#tela h1'), 'Funil de indicações', 'coordenação administrativa: entra');
    c.ok((await quantos(n, '.indicacoes-quadro .dx-ficha')) > 10, 'coordenação administrativa: vê os cartões');
    for (const persona of [905, 906]) {
      await n.pagina.evaluate((x) => { const u = new URL(location.href); u.searchParams.set('persona', x); u.hash = '#indicacoes'; location.href = u.toString(); }, String(persona));
      await n.pronto();
      c.igual(await n.pagina.locator('nav a[href="#indicacoes"], #dx-menu a[href="#indicacoes"]').count(), 0, `persona ${persona}: o menu não tem a rota`);
      c.ok(!(await texto(n, 'main#tela')).includes('Rascunhos parados'), `persona ${persona}: a tela não abre`);
    }
    const problemas = await n.problemas([/status of 403/]);
    c.ok(!problemas.length, `coordenação administrativa: sem erro de JavaScript: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

/* ───────────── sem exemplo: Bitrix24 de mentira, HTML no dado, erro do Bitrix24 ───────────── */

async function semExemplo() {
  const XSS = '<img src=x onerror=alert(1)>';
  let recusadoId = 0, novoId = 0;
  const n = await abrir({
    real: true, usuario: 901, rota: '#indicacoes', modulos: MODULOS,
    antes: async (_p, t) => {
      const empresa = t.empresas['Revisa Mais Consultoria'];
      t.f.novo('Indicações', 'Rascunho', { TITLE: 'x', COMPANY_ID: empresa, CONTACT_ID: t.f.contato({ nome: `Zé ${XSS}`, cpf: '52998224725' }), TESE: 'Agronegócio', ORIGEM: 'Indicação', RESUMO: XSS, ENVPOR: `Camila ${XSS} <c@x.test>`, NUMERO: 'SOL-2026-0042' });
      const xss = t.f.empresa({ nome: `Parceira ${XSS}`, cnpj: '11444777000161', monitorados: [`CPF|39053344705|Sócio ${XSS}|Papel ${XSS}`, 'item quebrado'] });
      t.f.novo('Indicações', 'Captado · novo', { TITLE: 'Defesa', COMPANY_ID: xss, TESE: 'Defesa da empresa', ORIGEM: 'Defesa captada', AUTOR: `Autor ${XSS}`, NUMERO: 'SOL-2026-0043', DOCMONIT: '390.533.447-05' });
      recusadoId = t.f.novo('Indicações', 'Orçamento recusado', { TITLE: 'Recusado', COMPANY_ID: empresa, CONTACT_ID: t.f.contato({ nome: 'Rui Recusa' }), TESE: 'Defesa da empresa', ORIGEM: 'Defesa captada', NUMERO: 'SOL-2026-0044', ORCVALOR: 1800, ORCSIT: 'Recusado', MOTENC: `Recusa do orçamento: Outro — ${XSS} parcelar`, COMERCIAL: '906' });
      t.db.run("INSERT OR REPLACE INTO config (k, v) VALUES ('auto_followups', 'true')");
      await t.rotina('indicacoes.recusas');
      novoId = t.f.novo('Indicações', 'Orçamento recusado', { TITLE: 'Recusado novo', COMPANY_ID: empresa, CONTACT_ID: t.f.contato({ nome: 'Nina Nova' }), TESE: 'Defesa da empresa', NUMERO: 'SOL-2026-0045', ORCVALOR: 900, ORCSIT: 'Recusado', MOTENC: 'Recusa do orçamento: Preço' });
    },
  });
  try {
    const p = n.pagina;
    let dialogos = 0; p.on('dialog', () => { dialogos += 1; });
    c.ok((await texto(n, '.indicacoes-quadro')).includes(`Zé ${XSS}`), 'HTML no dado: aparece como texto no cartão');
    c.igual(await quantos(n, 'main#tela img[src="x"]'), 0, 'HTML no dado: nenhuma imagem criada');
    await coluna(n, 'Rascunho').locator('.dx-ficha').first().click();
    c.ok(await comTexto(n, '.dx-modal', XSS), 'HTML no dado: o resumo aparece como texto no painel');
    c.igual(await quantos(n, '.dx-modal img[src="x"]'), 0, 'HTML no dado: nada criado no painel');
    c.ok((await texto(n, '.dx-modal')).includes('O próximo passo é da parceira'), 'rascunho: o próximo passo é da parceira');
    await p.click('.dx-modal .dx-modal-x');
    await semModal(n);
    c.igual(dialogos, 0, 'HTML no dado: nenhum diálogo disparou');
    // recusa registrada pela rotina: o motivo com HTML como texto; a diretoria marca "Recuperado" e o caso volta a "Orçamento para aprovar"
    await coluna(n, 'Orçamento recusado').locator('[data-a="indicacoes.expandir"]').click();
    const kr = coluna(n, 'Orçamento recusado').locator('.dx-ficha', { hasText: 'SOL-2026-0044' });
    await kr.waitFor({ timeout: 5000 });
    c.ok((await kr.innerText()).includes('recusado · Outro'), 'recusa: o cartão mostra o motivo');
    await kr.click();
    c.ok(await comTexto(n, '.dx-modal', `${XSS} parcelar`), 'recusa: o detalhe com HTML aparece como texto no painel');
    c.igual(await quantos(n, '.dx-modal img[src="x"]'), 0, 'recusa: nada criado no painel');
    await p.click('.dx-modal [data-a="indicacoes.recusa"][data-decisao="recuperado"]');
    c.ok(await esperar(n, () => Array.from(document.querySelectorAll('.dx-modal')).some((m) => m.innerText.includes('Orçamento recuperado') && /1\.800,00/.test(Array.from(m.querySelectorAll('input')).map((i) => i.value).join(' ')))), 'recusa: "Recuperado" pede a confirmação com o valor já preenchido');
    await p.click('.dx-modal button[type=submit]');
    c.ok(await esperar(n, (id) => document.querySelectorAll('.dx-modal').length === 0, recusadoId), 'recusa: a janela fecha');
    c.igual(n.f.negocios.get(recusadoId).STAGE_ID, n.f.etapa('Indicações', 'Orçamento para aprovar'), 'recusa: o caso volta para a parceira aprovar no Bitrix24');
    c.igual(n.db.get('SELECT situacao FROM recusas WHERE caso_id = ?', recusadoId).situacao, 'recuperado', 'recusa: a decisão fica no banco do CRM');
    await n.ir('#indicacoes');
    const abrirRecusados = async () => { const b = coluna(n, 'Orçamento recusado').locator('[data-a="indicacoes.expandir"]'); if (await b.count()) await b.click(); };
    // recusa que a rotina não registrou: os botões estão lá; "Perdido" registra e "Reabrir" volta a aberta
    await abrirRecusados();
    await coluna(n, 'Orçamento recusado').locator('.dx-ficha', { hasText: 'SOL-2026-0045' }).click();
    await p.click('.dx-modal [data-a="indicacoes.recusa"][data-decisao="perdido"]');
    await comTexto(n, '.dx-modal', 'Orçamento perdido');
    await p.click('.dx-modal button[type=submit]');
    await semModal(n);
    c.igual(n.db.get('SELECT situacao FROM recusas WHERE caso_id = ?', novoId).situacao, 'perdido', 'recusa nova: "Perdido" cria a linha com a decisão');
    await n.ir('#indicacoes?periodo=90');
    await abrirRecusados();
    await coluna(n, 'Orçamento recusado').locator('.dx-ficha', { hasText: 'SOL-2026-0045' }).click();
    await p.click('.dx-modal [data-a="indicacoes.reabrir"]');
    await p.fill('.dx-modal [name="motivo"]', 'A parceira voltou a negociar.');
    await p.locator('.dx-modal button[type=submit]').last().click();
    await semModal(n);
    c.igual(n.db.get('SELECT situacao FROM recusas WHERE caso_id = ?', novoId).situacao, 'aberta', 'recusa perdida: "Reabrir" volta a aberta');
    await n.ir('#indicacoes?aba=monitorados');
    const monit = await texto(n, '#indicacoes-monitorados');
    c.ok(monit.includes(`Parceira ${XSS}`) && monit.includes(`Sócio ${XSS}`) && monit.includes(`Autor ${XSS}`), 'HTML no dado: nome da parceira, do sócio e o autor aparecem como texto na aba de monitorados');
    c.ok(monit.includes('***.533.447-**') && !monit.includes('390.533.447-05') && !monit.includes('39053344705'), 'monitorados: o CPF do sócio sai mascarado');
    c.ok(monit.includes('1 item inválido') && !monit.includes('item quebrado'), 'monitorados: o item malformado é contado e não mostrado');
    c.ok((await texto(n, '#indicacoes-removidos')).includes('Ligação com o Portal não configurada'), 'monitorados sem Portal: o histórico de remoções diz o que falta');
    c.igual(await quantos(n, 'main#tela img[src="x"]'), 0, 'HTML no dado: nenhuma imagem criada na aba de monitorados');
    await n.ir('#indicacoes?aba=chamados');
    c.ok((await texto(n, 'main#tela')).includes('Os chamados que as parceiras abrem no Portal'), 'chamados vazio: diz o que apareceria');
    await n.ir('#indicacoes?aba=diligencias');
    c.ok((await texto(n, 'main#tela')).includes('As diligências pedidas às parceiras'), 'diligências vazio: diz o que apareceria');
    await n.ir('#indicacoes?aba=atividade');
    c.ok((await texto(n, 'main#tela')).includes('Ligação com o Portal não configurada'), 'atividade sem DX_PORTAL_URL: diz o que falta');
    c.ok(await semLixo(n), 'sem dados: nenhum "undefined" ou "NaN"');
    n.f.falhar(/crm\.deal\.list|batch/, 20, 'erro');
    await calado(() => n.ir('#indicacoes'));
    c.ok((await texto(n, 'main#tela')).includes('Tentar de novo') || (await quantos(n, 'main#tela [data-a="dx.recarregar"], main#tela button')) >= 1, 'Bitrix24 fora do ar: erro com "Tentar de novo"');
    const problemas = await n.problemas([/status of 5\d\d/]);
    c.ok(!problemas.length, `sem exemplo: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

(async () => {
  for (const [nome, parte] of [['diretoria', diretoria], ['coordenação administrativa', coordenacaoAdm], ['sem exemplo', semExemplo]]) {
    try { await parte(); } catch (e) { c.ok(false, `${nome}: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  }
  // Auditoria do front: no celular (390 × 844) a tela não pode rolar de lado (o quadro rola dentro de si, a página não).
  try {
    const cel = await abrirExemplo({ persona: 901, rota: '#indicacoes', largura: 390, altura: 844 });
    try {
      c.igual(await cel.rolagemDeLado(['#indicacoes', '#indicacoes?aba=chamados', '#indicacoes?aba=diligencias', '#indicacoes?aba=monitorados', '#indicacoes?aba=atividade']), [], 'celular 390 × 844: nenhuma aba da tela rola de lado');
      await cel.ir('#indicacoes?aba=monitorados');
      const largoM = await cel.pagina.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      c.ok(largoM <= 1 && (await cel.pagina.locator('#indicacoes-monitorados .indicacoes-monit').count()) >= 6, `celular: a aba de monitorados cabe na largura (+${largoM}px)`);
      await imagem(cel, 'indicacoes-monitorados-celular.png');
      await cel.ir('#indicacoes');
      await cel.pagina.locator('.indicacoes-quadro .dx-ficha').first().click();
      c.ok(await comTexto(cel, '.dx-modal', 'Abrir no Bitrix24'), 'celular: o painel do caso abre');
      const largo = await cel.pagina.evaluate(() => { const m = document.querySelector('.dx-modal'); return m ? m.scrollWidth - m.clientWidth : 0; });
      c.ok(largo <= 1, `celular: o painel do caso não rola de lado (+${largo}px)`);
      await imagem(cel, 'indicacoes-celular.png');
      c.ok(cel.semErros(), 'celular 390 × 844: sem erro de JavaScript: ' + cel.erros.join(' | '));
    } finally { await cel.fechar(); }
  } catch (e) { c.ok(false, `celular: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  c.fim();
})();
