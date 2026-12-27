'use strict';
// Roteiro de navegador dos módulos "prazo" e "acervo": #prazo/<id>/<aba> (Prazo aberto e jurisprudências, página 12 do
// layout) e #acervo/<classe>. No modo de exemplo, a advogada (905) e o coordenador técnico (902) usam a mesma instância
// do exemplo, então o que um faz o outro vê: a peça vai para revisão, é validada e o prazo é cumprido; a petição inicial
// protocola o caso; a pasta em conferência volta para a parceira. Depois o CRM sem dados de exemplo (Bitrix24 de mentira
// vazio): as telas vazias, a ciência ao abrir, o cumprimento sem protocolo e o primeiro modelo do acervo. Cada botão, aba,
// filtro, formulário, download e link é exercitado, e o que a tela grava é conferido no Bitrix24 de mentira e no banco.
//   node crm/testes/prazo.navegador.js        PRAZO_IMAGENS=/pasta guarda imagens das telas
const path = require('node:path');
const { abrir, conferidor, pdfMinimo, wordMinimo } = require('./navegador');
const Demo = require('../demo');
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');

const MODULOS = ['prazo', 'acervo'];
const IMAGENS = process.env.PRAZO_IMAGENS || '';
const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const V = Demo.VITRINE;
const c = conferidor();

// ---------- ajudantes ----------
const esperar = (n, fn, arg, ms = 10000) => n.pagina.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const avisou = (n, trecho) => esperar(n, (t) => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => a.textContent.includes(t)), trecho);
const limparAvisos = (n) => n.pagina.evaluate(() => document.querySelectorAll('#dx-avisos .dx-aviso').forEach((a) => a.remove()));
const comModal = (n, titulo) => esperar(n, (t) => Array.from(document.querySelectorAll('.dx-modal h2')).some((h) => h.textContent.includes(t)), titulo);
const semModal = (n) => esperar(n, () => !document.querySelector('.dx-modal'));
const comErro = (n, campo, raiz = 'main#tela') => esperar(n, ([r, nome]) => !!document.querySelector(`${r} [data-campo="${nome}"].com-erro`), [raiz, campo]);
const texto = (n, seletor) => n.pagina.locator(seletor).first().innerText().catch(() => '');
const quantos = (n, seletor) => n.pagina.locator(seletor).count();
const cartao = (n, titulo) => n.pagina.locator('main#tela section.dx-cartao').filter({ has: n.pagina.locator('header h2', { hasText: titulo }) }).first();
const desligado = (loc) => loc.first().evaluate((b) => b.disabled || b.getAttribute('aria-disabled') === 'true').catch(() => false);
const api = (n, caminho) => n.pagina.evaluate((p) => window.DX.api(p), caminho);
const imagem = async (n, nome) => { if (IMAGENS) await n.imagem(path.join(IMAGENS, nome)); };
const semTransbordo = (n) => n.pagina.evaluate(() => { const t = document.getElementById('tela'); return t.scrollWidth <= t.clientWidth + 1; });
// Botão que passa da borda do próprio cartão não aparece no scrollWidth da tela: confere um a um.
const foraDoCartao = (n) => n.pagina.evaluate(() => [...document.querySelectorAll('main#tela .dx-cartao .dx-bt')].filter((b) => {
  const r = b.getBoundingClientRect(), k = b.closest('.dx-cartao').getBoundingClientRect();
  return r.width > 0 && (r.left < k.left - 0.5 || r.right > k.right + 0.5);
}).map((b) => b.textContent.trim()));
const lixo = (t) => /undefined|NaN|\[object|\bnull\b/.test(t);
const naEtapa = (f, casoId, nome, funil = 'Indicações') => { const x = f.negocios.get(Number(casoId)); return !!x && x.STAGE_ID === f.etapa(funil, nome); };
const pastaDe = (f, arquivo) => (arquivo && f.pastas.get(Number(arquivo.PARENT_ID)) ? f.pastas.get(Number(arquivo.PARENT_ID)).NAME : '');
const doDrive = (f, nome) => [...f.arquivos.values()].find((a) => a.NAME === nome);
const umaLinha = (t) => String(t).replace(/\s+/g, ' ').trim();

// Clique que muda de rota (aba, link, busca): espera a tela terminar de se refazer.
async function navegarPor(n, clicar) {
  await n.pagina.evaluate(() => { document.body.dataset.pronto = '0'; });
  await clicar();
  await n.pronto();
}
// Clica, espera o aviso da tela e a tela terminar de se refazer.
async function feito(n, clicar, trecho, descricao) {
  await limparAvisos(n);
  await clicar();
  const ok = c.ok(await avisou(n, trecho), `${descricao}: aviso "${trecho}"`);
  await n.pronto();
  return ok;
}
// Responde ao formulário curto aberto por DX.perguntar (o de cima).
async function preencher(n, valores) {
  const f = n.pagina.locator('.dx-modal form.dx-pergunta').last();
  await f.waitFor({ timeout: 10000 });
  for (const [nome, valor] of Object.entries(valores)) {
    const campo = f.locator(`[name="${nome}"]`).first();
    if ((await campo.evaluate((e) => e.tagName)) === 'SELECT') await campo.selectOption(String(valor)); else await campo.fill(String(valor));
  }
  await f.locator('button[type=submit]').click();
}
async function confirmar(n) {
  const b = n.pagina.locator('.dx-modal [data-dx-sim]').last();
  await b.waitFor({ timeout: 10000 });
  await b.click();
}
async function fecharModais(n) {
  for (let i = 0; i < 4 && await quantos(n, '.dx-modal'); i += 1) await n.pagina.locator('.dx-modal .dx-modal-x').last().click();
  return semModal(n);
}
// Download disparado por um botão: confere o nome e o começo do conteúdo (assinatura do PDF, do Word ou do ZIP).
async function baixou(n, clicar, descricao, o = {}) {
  try {
    const d = await n.baixar(clicar);
    if (o.nome) c.igual(d.nome, o.nome, `${descricao}: nome do arquivo`);
    if (o.fim) c.ok(d.nome.toLowerCase().endsWith(o.fim), `${descricao}: arquivo ${o.fim} (veio "${d.nome}")`);
    if (o.assinatura) c.ok(d.bytes.subarray(0, o.assinatura.length).equals(Buffer.from(o.assinatura, 'latin1')), `${descricao}: o conteúdo é ${o.assinatura === 'PK' ? 'Word/ZIP' : 'PDF'}`);
    return d;
  } catch (e) {
    c.ok(false, `${descricao}: o download não aconteceu — ${String(e.message).split('\n')[0]}`);
    return null;
  }
}
// Solta um arquivo na área do comprovante, como o navegador faz ao arrastar da pasta do computador. Devolve se a área
// acendeu enquanto o arquivo passava por cima.
function soltar(n, nome, conteudo, tipo) {
  return n.pagina.evaluate(({ nome, conteudo, tipo }) => {
    const z = document.querySelector('main#tela .prazo-zona');
    const dt = new DataTransfer();
    dt.items.add(new File([conteudo], nome, { type: tipo }));
    z.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    const acesa = z.classList.contains('sobre');
    z.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    return acesa;
  }, { nome, conteudo, tipo });
}

// O navegador registra como erro de console cada resposta 400 ou 404; o roteiro provoca algumas de propósito (número CNJ
// com verificador errado; prazo de outro advogado). Elas são contadas, não ignoradas: qualquer outro problema é falha.
// A conferência de CSP vive na página: ao trocar de persona (página nova), o que ela juntou é guardado antes.
const cspGuardadas = [];
async function guardarCsp(n) { cspGuardadas.push(...(await n.pagina.evaluate(() => window.__csp || []).catch(() => []))); }
async function conferirProblemas(n, provocados, quem) {
  const problemas = [...await n.problemas(), ...cspGuardadas.splice(0).map((v) => `CSP: ${v}`)];
  const recusas = problemas.filter((x) => /status of 40[04] \((Bad Request|Not Found)\)/.test(x)), outros = problemas.filter((x) => !recusas.includes(x));
  c.igual(recusas.length, provocados, `${quem}: só as recusas (400 e 404) provocadas pelo roteiro`);
  c.ok(!outros.length, `${quem}: sem erro de JavaScript nem violação de CSP — ${outros.join(' | ')}`);
}
// Troca a persona do exemplo. A instância do exemplo é a mesma: o que uma persona fez, a outra vê.
async function comoPersona(n, persona, rota) {
  await guardarCsp(n);
  await n.pagina.goto(`${n.url}/?demo=1&persona=${persona}${rota}`);
  await n.pronto();
}
// O exemplo é criado pelo servidor; guardar a instância deixa o roteiro conferir o que a tela gravou nela.
function comExemplo(opcoes) {
  const guardado = {};
  return abrir({ modulos: MODULOS, ...opcoes, montar: { demo: { criar: async (o) => Object.assign(guardado, await Demo.criar({ ...o, extensoes: MODULOS })) } } })
    .then((n) => Object.assign(n, { exemplo: guardado }));
}

// ---------- 905 · o prazo aberto: cabeçalho, abas, downloads, busca ----------
async function telaDoPrazo(n) {
  const P = `#prazo/${V.prazoId}`, f = n.exemplo.f;
  // M3: abrir o prazo não lê o acervo de jurisprudências — o resumo leva à aba, e a aba vai sem número até ser aberta
  const frio = cartao(n, 'Jurisprudências do caso');
  c.ok((await frio.innerText()).includes('ficam na aba Jurisprudências'), '905 · sem ler o acervo, o resumo leva à aba Jurisprudências');
  c.ok(!/\(\d+\)/.test(await n.pagina.locator('main#tela .prazo-abas a').nth(5).innerText()), '905 · a aba Jurisprudências vai sem número antes de ser aberta');
  await navegarPor(n, () => frio.locator('a', { hasText: 'Ver as jurisprudências' }).click());
  c.igual(await n.pagina.evaluate(() => location.hash), `${P}/jurisprudencias`, '905 · o atalho abre a aba Jurisprudências');
  await navegarPor(n, () => n.pagina.click(`main#tela .prazo-abas a[href="${P}"]`));
  // lido na aba, o acervo fica guardado: o resumo passa a mostrar as do caso e a aba, o número
  const d = await api(n, `/api/prazo/abrir?id=${V.prazoId}`);
  c.ok(!d.jurisprudencias.carregar && d.jurisprudencias.doCaso.length > 0, '905 · depois da aba, as jurisprudências vêm do que ficou guardado');
  c.igual(await texto(n, 'main#tela h1'), d.prazo.titulo, '905 · título: a peça e o cliente');
  const chips = umaLinha(await texto(n, 'main#tela .dx-cab-chips'));
  c.ok(chips.includes('P1') && /Prazo fatal \d\d\/\d\d/.test(chips) && chips.includes('Ciência registrada') && chips.includes(d.caso.empresa), `905 · etiquetas do cabeçalho (${chips})`);
  c.igual(await n.pagina.locator('main#tela .dx-trilha a').first().getAttribute('href'), '#prazos', '905 · a trilha volta a Meus prazos');
  c.igual(await quantos(n, `main#tela a[href="#pasta/${V.casoId}"]`), 1, '905 · "Abrir pasta completa do cliente" leva à pasta do caso');
  const abas = await n.pagina.locator('main#tela .prazo-abas a').evaluateAll((l) => l.map((a) => ({ href: a.getAttribute('href'), texto: a.textContent.trim(), on: a.getAttribute('aria-current') === 'page', tom: a.classList.contains('t-azul') })));
  c.igual(abas.map((a) => a.href), ['', '/fase', '/historico', '/documentos', '/modelos', '/jurisprudencias', '/ia'].map((s) => P + s), '905 · as sete abas, cada uma com o seu endereço');
  c.ok(abas.length === 7 && abas[0].on, '905 · a aba Resumo abre marcada');
  c.ok(abas.length === 7 && abas[3].texto.includes(`(${d.documentos.total})`), `905 · aba Documentos com a contagem (${abas[3] && abas[3].texto})`);
  c.ok(abas.length === 7 && abas[5].texto.includes(`(${d.jurisprudencias.doCaso.length})`) && abas[5].tom, `905 · aba Jurisprudências destacada, com a contagem (${abas[5] && abas[5].texto})`);
  c.ok(!lixo(await texto(n, 'main#tela')), '905 · nenhum "undefined", "NaN" ou "null" na tela');
  c.igual(await cartao(n, 'Resumo do caso').locator('.prazo-eventos li').count(), d.resumo.eventos.length, '905 · Resumo do caso com os últimos eventos');

  // Documentos para esta peça: um a um e o pacote
  const docs = cartao(n, 'Documentos para esta peça');
  c.igual(await docs.locator('.prazo-linhas > li').count(), d.documentos.paraPeca.length, '905 · documentos para esta peça');
  await baixou(n, () => docs.locator('[data-a="prazo.baixar"]').first().click(), '905 · baixar um documento da peça', { nome: d.documentos.paraPeca[0].nome, assinatura: '%PDF' });
  const zip = await baixou(n, () => docs.locator('[data-a="prazo.pacote"]').click(), '905 · baixar todos em PDF (.zip)', { fim: '.zip', assinatura: 'PK' });
  if (zip) c.igual(zip.bytes.readUInt16LE(zip.bytes.length - 12), d.documentos.paraPeca.length, '905 · o .zip traz todos os documentos da lista');

  // Jurisprudências do caso: relevância, download e busca
  const juris = cartao(n, 'Jurisprudências do caso');
  const linhasJ = juris.locator('.prazo-linhas > li');
  c.igual(await linhasJ.count(), Math.min(3, d.jurisprudencias.doCaso.length), '905 · as três jurisprudências mais relevantes do caso');
  c.ok((await linhasJ.first().innerText()).includes(d.jurisprudencias.doCaso[0].relevancia), '905 · cada decisão com a relevância');
  c.ok((await juris.locator('header').innerText()).includes('filtro:'), '905 · o cartão diz por qual filtro o Drive foi lido');
  await baixou(n, () => juris.locator('[data-a="prazo.jurisprudencia"]').first().click(), '905 · baixar uma jurisprudência do caso', { nome: d.jurisprudencias.doCaso[0].nome, assinatura: '%PDF' });
  const termo = 'súmula';
  const esperado = (await api(n, `/api/prazo/abrir?id=${V.prazoId}&busca=${encodeURIComponent(termo)}`)).jurisprudencias.resultados;
  await juris.locator('input[name="busca"]').fill(termo);
  await navegarPor(n, () => juris.locator('button[type=submit]').click());
  c.igual(decodeURIComponent(await n.pagina.evaluate(() => location.hash)), `${P}/jurisprudencias?busca=${termo}`, '905 · a busca do cartão abre a aba Jurisprudências com o termo');
  const resultado = cartao(n, 'Resultado da busca');
  const achados = await resultado.locator('.prazo-linhas > li').allInnerTexts();
  c.ok(esperado.length >= 1 && achados.length === esperado.length && achados.every((t) => /súmula/i.test(t)), `905 · o resultado da busca traz só decisões com o termo (${achados.length})`);
  await baixou(n, () => resultado.locator('[data-a="prazo.jurisprudencia"]').first().click(), '905 · baixar uma decisão do resultado da busca', { nome: esperado[0] && esperado[0].nome, assinatura: '%PDF' });
  await navegarPor(n, () => resultado.locator('a', { hasText: 'Limpar a busca' }).click());
  c.igual(await cartao(n, 'Resultado da busca').count(), 0, '905 · "Limpar a busca" tira o resultado');
  await navegarPor(n, () => n.pagina.click(`main#tela .prazo-abas a[href="${P}"]`));

  // Modelos sugeridos: aderência por regra, em %
  const modelos = cartao(n, 'Modelos sugeridos');
  const sugeridos = d.modelos.itens.filter((m) => m.aderencia >= 50).slice(0, 3);
  c.igual(await modelos.locator('.prazo-modelo').count(), sugeridos.length, '905 · modelos sugeridos (aderência de 50% para cima)');
  c.ok((await modelos.locator('.prazo-modelo').first().innerText()).includes(`${sugeridos[0].aderencia}%`), '905 · aderência em %');
  c.ok((await modelos.locator('header').innerText()).includes('Aderência por regra, não por IA'), '905 · a tela diz que a aderência é por regra, não por IA');
  c.igual(await modelos.locator('.prazo-modelo.primeiro').count(), 1, '905 · o modelo mais aderente em destaque');
  await baixou(n, () => modelos.locator('[data-a="prazo.modelo"]').first().click(), '905 · "Baixar Word" do modelo sugerido', { nome: sugeridos[0].nome, assinatura: 'PK' });
  await imagem(n, 'prazo-905-resumo.png');

  // Fase processual
  await navegarPor(n, () => n.pagina.click(`main#tela .prazo-abas a[href="${P}/fase"]`));
  c.igual(await quantos(n, `main#tela .prazo-abas a[aria-current="page"][href="${P}/fase"]`), 1, '905 · aba Fase processual marcada');
  const fase = await texto(n, 'main#tela');
  c.ok(fase.includes('Dados do processo') && fase.includes(d.caso.processo) && fase.includes(d.caso.tribunal), '905 · Fase processual: dados do processo');
  c.igual(await cartao(n, 'Movimentações do processo').locator('ol.dx-tempo > li').count(), d.historico.filter((h) => h.tipo === 'processo').length, '905 · Fase processual: as movimentações do processo');

  // Histórico completo, com filtro por tipo
  await navegarPor(n, () => n.pagina.click(`main#tela .prazo-abas a[href="${P}/historico"]`));
  const itensDoHistorico = (k) => esperar(n, (q) => document.querySelectorAll('#prazo-historico ol.dx-tempo > li').length === q, k);
  c.ok(await itensDoHistorico(d.historico.length), `905 · histórico completo: tudo (${d.historico.length})`);
  await n.pagina.click('#prazo-historico [data-a="prazo.filtro"][data-id="deste-prazo"]');
  c.ok(await itensDoHistorico(d.historico.filter((e) => e.doPrazo).length), '905 · histórico: filtro "Deste prazo"');
  c.igual(await quantos(n, '#prazo-historico [data-a="prazo.filtro"][data-id="deste-prazo"][aria-pressed="true"]'), 1, '905 · histórico: a pílula escolhida fica marcada');
  for (const tipo of [...new Set(d.historico.map((e) => e.tipo))]) {
    await n.pagina.click(`#prazo-historico [data-a="prazo.filtro"][data-id="${tipo}"]`);
    c.ok(await itensDoHistorico(d.historico.filter((e) => e.tipo === tipo).length), `905 · histórico: filtro por tipo "${tipo}"`);
  }
  await n.pagina.click('#prazo-historico [data-a="prazo.filtro"][data-id="todos"]');
  c.ok(await itensDoHistorico(d.historico.length), '905 · histórico: "Tudo" volta a lista inteira');

  // Documentos: a pasta inteira, download e envio para "Juízo e decisões" e "Peças do escritório"
  await navegarPor(n, () => n.pagina.click(`main#tela .prazo-abas a[href="${P}/documentos"]`));
  const linhasDoc = 'main#tela table.dx-tabela tbody tr:not(.secao)';
  c.igual(await quantos(n, linhasDoc), d.documentos.total, '905 · Documentos: todos os arquivos da pasta do caso');
  c.ok(await quantos(n, 'main#tela table.dx-tabela tbody tr.secao') >= 2, '905 · Documentos: separados por categoria');
  const primeiroDoc = umaLinha(await n.pagina.locator(`${linhasDoc} td`).first().innerText());
  await baixou(n, () => n.pagina.locator(`${linhasDoc} [data-a="prazo.baixar"]`).first().click(), '905 · Documentos: baixar da tabela', { nome: primeiroDoc });
  const envio = 'main#tela form.prazo-envio';
  await n.pagina.selectOption(`${envio} select[name="categoria"]`, 'Juízo e decisões');
  await feito(n, () => n.escolherArquivo(() => n.pagina.click(`${envio} [data-a="prazo.enviar"]`), { nome: 'Decisão - roteiro de teste.pdf', bytes: pdfMinimo('Decisao do roteiro') }),
    'foi para “Juízo e decisões”', '905 · enviar documento para "Juízo e decisões"');
  c.igual(pastaDe(f, doDrive(f, 'Decisão - roteiro de teste.pdf')), 'Juízo e decisões', '905 · o PDF foi para "Juízo e decisões", na pasta do cliente no Drive');
  await n.pagina.selectOption(`${envio} select[name="categoria"]`, 'Peças do escritório');
  await feito(n, () => n.escolherArquivo(() => n.pagina.click(`${envio} [data-a="prazo.enviar"]`), { nome: 'Minuta do roteiro.docx', bytes: wordMinimo(), tipo: WORD }),
    'foi para “Peças do escritório”', '905 · enviar uma peça em Word para "Peças do escritório"');
  c.igual(pastaDe(f, doDrive(f, 'Minuta do roteiro.docx')), 'Peças do escritório', '905 · o Word foi para "Peças do escritório", no Drive');
  c.igual(await quantos(n, linhasDoc), d.documentos.total + 2, '905 · os documentos enviados aparecem na tabela');
  c.ok((await texto(n, 'main#tela .prazo-abas')).includes(`Documentos (${d.documentos.total + 2})`), '905 · a contagem da aba acompanha');

  // Modelos de peça: o acervo inteiro, por aderência
  await navegarPor(n, () => n.pagina.click(`main#tela .prazo-abas a[href="${P}/modelos"]`));
  c.igual(await quantos(n, 'main#tela .prazo-modelo'), d.modelos.itens.length, '905 · aba Modelos de peça: o acervo inteiro');
  const pcts = (await n.pagina.locator('main#tela .prazo-modelo > .dx-chip').allInnerTexts()).map((t) => parseInt(t, 10));
  c.ok(pcts.length > 1 && pcts.every((v, i) => !i || pcts[i - 1] >= v), '905 · modelos em ordem de aderência');
  c.ok((await texto(n, 'main#tela')).includes('Aderência por regra, não por IA'), '905 · aba Modelos: a regra está escrita');
  const ultimo = d.modelos.itens[d.modelos.itens.length - 1];
  await baixou(n, () => n.pagina.locator('main#tela [data-a="prazo.modelo"]').last().click(), '905 · aba Modelos: "Baixar Word"', { nome: ultimo.nome, assinatura: 'PK' });

  // Jurisprudências: busca no Drive, as do caso, a regra
  await navegarPor(n, () => n.pagina.click(`main#tela .prazo-abas a[href="${P}/jurisprudencias"]`));
  c.ok((await cartao(n, 'Buscar no Drive de jurisprudências').innerText()).includes(`${d.jurisprudencias.total} decisões no acervo`), '905 · aba Jurisprudências: o tamanho do acervo');
  const doCaso = cartao(n, 'Jurisprudências do caso');
  c.igual(await doCaso.locator('.prazo-linhas > li').count(), d.jurisprudencias.doCaso.length, '905 · aba Jurisprudências: todas as do caso');
  c.ok((await doCaso.innerText()).includes(d.jurisprudencias.regra), '905 · aba Jurisprudências: a regra da relevância está escrita');
  await baixou(n, () => doCaso.locator('[data-a="prazo.jurisprudencia"]').last().click(), '905 · aba Jurisprudências: "Baixar PDF"', { nome: d.jurisprudencias.doCaso[d.jurisprudencias.doCaso.length - 1].nome, assinatura: '%PDF' });
  await n.pagina.fill('main#tela form[data-f="prazo.buscar"] input[name="busca"]', 'xyzsemresultado');
  await navegarPor(n, () => n.pagina.click('main#tela form[data-f="prazo.buscar"] button[type=submit]'));
  c.ok((await texto(n, 'main#tela')).includes('Nenhuma decisão com essas palavras no acervo.'), '905 · busca sem resultado diz que não achou');

  // IA · conversas
  await navegarPor(n, () => n.pagina.click(`main#tela .prazo-abas a[href="${P}/ia"]`));
  const ligado = await n.pagina.evaluate(() => !!window.DX.conexao('whatsapp'));
  c.igual(await quantos(n, 'main#tela .dx-nc'), ligado ? 0 : 1, '905 · aba IA: "não conectado" enquanto o WhatsApp não está ligado ao CRM');
  c.igual(await quantos(n, 'main#tela .prazo-conversas > .dx-cartao'), d.ia.conversas.length, '905 · aba IA: as conversas da IA com o cliente');
  await navegarPor(n, () => n.pagina.click(`main#tela .prazo-abas a[href="${P}"]`));
  return d;
}

// ---------- 905 · ações do prazo: consulta, reagendar, devolver, cumprir (a área), revisão ----------
async function acoesDaAdvogada(n, d) {
  const P = `#prazo/${V.prazoId}`, db = n.exemplo.db, f = n.exemplo.f;
  const contar = (sql, ...a) => db.get(sql, ...a).n;

  // Consultar coordenador, responder na consulta, ler a consulta validada
  const consultasAntes = contar('SELECT COUNT(*) n FROM consultas WHERE prazo_id = ?', V.prazoId);
  await n.pagina.click('main#tela [data-a="prazo.consultar"]');
  c.ok(await comModal(n, 'Consultar coordenador'), '905 · "Consultar coordenador" abre o formulário');
  c.igual(await n.pagina.locator('.dx-modal [name="assunto"]').inputValue(), d.prazo.titulo, '905 · a consulta já vem com o prazo no assunto');
  await preencher(n, { texto: 'curta' });
  c.ok(await comErro(n, 'texto', '.dx-modal') && contar('SELECT COUNT(*) n FROM consultas WHERE prazo_id = ?', V.prazoId) === consultasAntes, '905 · pergunta curta é recusada na tela, sem enviar');
  await feito(n, () => preencher(n, { texto: 'Cabe pedir a perícia contábil já na réplica, ou só na fase de provas?' }), 'Consulta enviada à coordenação.', '905 · consultar coordenador');
  c.igual(contar('SELECT COUNT(*) n FROM consultas WHERE prazo_id = ?', V.prazoId), consultasAntes + 1, '905 · a consulta ficou gravada, ligada a este prazo');
  c.igual(await quantos(n, 'main#tela .prazo-consultas .dx-ficha'), consultasAntes + 1, '905 · a consulta nova aparece em "Consultas deste prazo"');
  const nova = db.get('SELECT id FROM consultas WHERE prazo_id = ? ORDER BY id DESC', V.prazoId).id;
  await n.pagina.click(`main#tela [data-a="prazo.consulta"][data-consulta="${nova}"]`);
  c.ok(await comModal(n, d.prazo.titulo), '905 · a consulta abre com a conversa');
  const msgsAntes = contar('SELECT COUNT(*) n FROM consulta_msgs WHERE consulta_id = ?', nova);
  await n.pagina.fill('.dx-modal form[data-f="prazo.responder"] [name="texto"]', 'Complemento: o parecer contábil preliminar já está na pasta.');
  await feito(n, () => n.pagina.click('.dx-modal form[data-f="prazo.responder"] button[type=submit]'), 'Resposta enviada.', '905 · responder na consulta');
  c.igual(contar('SELECT COUNT(*) n FROM consulta_msgs WHERE consulta_id = ?', nova), msgsAntes + 1, '905 · a resposta ficou gravada na consulta');
  c.ok(await semModal(n), '905 · a janela da consulta fecha depois da resposta');
  const validada = d.consultas.find((x) => x.status === 'validada');
  if (validada) {
    await n.pagina.click(`main#tela [data-a="prazo.consulta"][data-consulta="${validada.id}"]`);
    c.ok(await esperar(n, () => { const m = document.querySelector('.dx-modal'); return !!m && m.textContent.includes('Consulta validada e fechada'); }), '905 · consulta validada abre só para leitura');
    c.igual(await quantos(n, '.dx-modal form[data-f="prazo.responder"]'), 0, '905 · consulta validada não tem resposta');
    c.ok(await fecharModais(n), '905 · a janela da consulta fecha no X');
  }

  // Reagendar: só a data interna, até o prazo fatal
  await n.pagina.click('main#tela [data-a="prazo.reagendar"]');
  c.ok(await comModal(n, 'Reagendar a data interna'), '905 · "Reagendar" abre o formulário');
  const ate = await n.pagina.locator('.dx-modal [name="data"]').getAttribute('max');
  c.igual(ate, d.acoes.reagendar.ate, '905 · reagendar: a data vai no máximo até o prazo fatal');
  await feito(n, () => preencher(n, { data: ate, motivo: 'Aguardando o parecer contábil atualizado da parceira.' }), 'Data interna reagendada', '905 · reagendar');
  const re = db.get('SELECT data_interna, data_fatal, reagendamentos FROM prazos WHERE id = ?', V.prazoId);
  c.ok(re.data_interna === ate && re.data_fatal === d.prazo.dataFatal && re.reagendamentos >= 1, `905 · a nova data interna ficou gravada; o prazo fatal não mudou (${JSON.stringify(re)})`);

  // Devolver à parceira: depois da conferência, vira diligência no Portal
  await n.pagina.click('main#tela [data-a="prazo.devolver"]');
  c.ok(await comModal(n, 'Pedir documentos à parceira'), '905 · "Devolver à parceira" abre o pedido de documentos');
  const tituloDil = await n.pagina.locator('.dx-modal [name="titulo"]').inputValue();
  c.ok(tituloDil.startsWith('Documentos para réplica'), `905 · o pedido já vem com título (${tituloDil})`);
  c.igual(await n.pagina.locator('.dx-modal [name="vence"]').inputValue(), d.acoes.devolver.vence, '905 · o vencimento já vem sugerido');
  await feito(n, () => preencher(n, { pedido: 'Enviar o contrato original assinado e o comprovante de pagamento das parcelas.', itens: 'Contrato original assinado\nComprovante de pagamento' }), 'Diligência pedida à parceira.', '905 · devolver à parceira (diligência)');
  c.ok([...f.negocios.values()].some((x) => x.TITLE === tituloDil && naEtapa(f, x.ID, 'Novo · dar ciência', 'Diligências da parceira')), '905 · a diligência foi criada no Bitrix24, para a parceira dar ciência');

  // Cumprir: área do comprovante (arrastar, clicar, trocar, remover) e "não exige protocolo"
  const bt = n.pagina.locator('#prazo-cumprir-bt button');
  c.ok(await desligado(bt) && (await bt.innerText()).includes('anexe o protocolo'), '905 · "Cumprir prazo" desligado até anexar o protocolo');
  await limparAvisos(n);
  await soltar(n, 'nota.txt', 'só texto', 'text/plain');
  c.ok(await avisou(n, 'Envie o comprovante em PDF.'), '905 · arrastar um arquivo que não é PDF é recusado');
  c.ok(await soltar(n, 'protocolo arrastado.pdf', '%PDF-1.4\n%%EOF\n', 'application/pdf'), '905 · a área acende com o arquivo por cima');
  c.ok(await esperar(n, () => { const z = document.querySelector('.prazo-zona.cheia'); return !!z && z.textContent.includes('protocolo arrastado.pdf'); }), '905 · arrastar o PDF para a área anexa o comprovante');
  c.ok(!(await desligado(bt)) && umaLinha(await bt.innerText()) === 'Cumprir prazo', '905 · com o protocolo anexado, "Cumprir prazo" liga');
  await n.escolherArquivo(() => n.pagina.click('main#tela .prazo-zona.cheia [data-a="prazo.anexar"]'), { nome: 'protocolo-replica.pdf', bytes: pdfMinimo('Protocolo da replica') });
  c.ok(await esperar(n, () => { const z = document.querySelector('.prazo-zona.cheia'); return !!z && z.textContent.includes('protocolo-replica.pdf'); }), '905 · "Trocar" escolhe outro PDF');
  await n.pagina.click('main#tela [data-a="prazo.desanexar"]');
  c.ok(await esperar(n, () => !document.querySelector('.prazo-zona.cheia')) && await desligado(bt), '905 · "Remover" tira o anexo e desliga o botão');
  await n.escolherArquivo(() => n.pagina.click('main#tela button.prazo-zona[data-a="prazo.anexar"]'), { nome: 'protocolo-replica.pdf', bytes: pdfMinimo('Protocolo da replica') });
  c.ok(await esperar(n, () => !!document.querySelector('.prazo-zona.cheia')), '905 · clicar na área abre o seletor e anexa o PDF');
  await n.pagina.check('main#tela input[name="sem"]');
  c.ok(await esperar(n, () => document.querySelector('#prazo-cumprir-bt button').textContent.includes('sem protocolo')), '905 · "Este prazo não exige protocolo" muda o botão');
  await n.pagina.uncheck('main#tela input[name="sem"]');
  c.ok(await esperar(n, () => document.querySelector('#prazo-cumprir-bt button').textContent.trim() === 'Cumprir prazo'), '905 · desmarcar volta ao cumprimento com o comprovante');
  await imagem(n, 'prazo-905-anexo.png');

  // Revisão: a advogada envia a peça em Word; o prazo sai da fila dela
  await n.escolherArquivo(() => n.pagina.click('main#tela [data-a="prazo.revisao"]'), { nome: 'replica_ana_prado_v2.docx', bytes: wordMinimo(), tipo: WORD });
  c.ok(await comModal(n, 'Enviar peça para revisão do supervisor'), '905 · "Enviar peça para revisão" escolhe o arquivo e abre o recado');
  await feito(n, () => preencher(n, { nota: 'Incluí o pedido de perícia contábil, como combinado.' }), 'Peça enviada para revisão do supervisor.', '905 · enviar a peça para revisão');
  const lp = db.get('SELECT status, revisao, revisao_nome FROM prazos WHERE id = ?', V.prazoId);
  c.ok(lp.status === 'com_supervisor' && lp.revisao === 'enviada' && lp.revisao_nome === 'replica_ana_prado_v2.docx', `905 · o prazo foi para o supervisor com a peça (${JSON.stringify(lp)})`);
  c.igual(pastaDe(f, doDrive(f, 'replica_ana_prado_v2.docx')), 'Peças do escritório', '905 · a peça foi para "Peças do escritório", no Drive');
  c.ok((await cartao(n, 'Revisão da peça pelo supervisor').innerText()).includes('Pendente com o supervisor'), '905 · a revisão mostra que a peça está com o supervisor');
  c.ok((await cartao(n, 'Cumprir prazo').innerText()).includes('A peça está com o supervisor'), '905 · enquanto o supervisor revisa, o cartão de cumprir diz por que não dá');
  c.ok(await desligado(n.pagina.locator('main#tela [data-a="prazo.reagendar"]')) && (await texto(n, 'main#tela .prazo-acoes')).includes('aguarde a devolução'), '905 · "Reagendar" desligado, com o motivo à vista');
  await baixou(n, () => n.pagina.click('main#tela [data-a="prazo.peca"]'), '905 · baixar a peça enviada', { nome: 'replica_ana_prado_v2.docx', assinatura: 'PK' });
  await navegarPor(n, () => n.pagina.locator('main#tela .prazo-acoes a', { hasText: 'Jurisprudências do caso' }).click());
  c.igual(await n.pagina.evaluate(() => location.hash), `${P}/jurisprudencias`, '905 · "Jurisprudências do caso" (Ações do prazo) leva à aba');
  await navegarPor(n, () => n.pagina.click(`main#tela .prazo-abas a[href="${P}"]`));
  await imagem(n, 'prazo-905-revisao.png');
}

// ---------- 902 · o supervisor valida, pede ajuste e responde à consulta ----------
async function supervisor(n) {
  const db = n.exemplo.db;
  await comoPersona(n, 902, `#prazo/${V.prazoId}`);
  const rev = cartao(n, 'Revisão da peça pelo supervisor');
  c.ok(await rev.locator('[data-a="prazo.validar"]').count() === 1 && await rev.locator('[data-a="prazo.ajuste"]').count() === 1, '902 · o supervisor vê "Validar peça" e "Pedir ajuste"');
  c.igual(await quantos(n, 'main#tela [data-a="prazo.revisao"]:disabled'), 1, '902 · só a advogada do prazo envia a peça (o botão fica desligado)');
  await rev.locator('[data-a="prazo.validar"]').click();
  c.ok(await comModal(n, 'Validar a peça'), '902 · "Validar peça" pede a nota opcional');
  await feito(n, () => preencher(n, { nota: 'Pode protocolar.' }), 'Peça validada', '902 · validar a peça');
  const lv = db.get('SELECT status, revisao FROM prazos WHERE id = ?', V.prazoId);
  c.ok(lv.status === 'aberto' && /^validada/.test(lv.revisao), `902 · a peça validada devolve o prazo à advogada (${JSON.stringify(lv)})`);

  await n.ir(`#prazo/${V.prazoRevisaoId}`);
  const d2 = await api(n, `/api/prazo/abrir?id=${V.prazoRevisaoId}`);
  c.ok(await desligado(n.pagina.locator('main#tela [data-a="prazo.reagendar"]')), '902 · com a peça no supervisor, "Reagendar" fica desligado');
  await baixou(n, () => n.pagina.click('main#tela [data-a="prazo.peca"]'), '902 · baixar a peça enviada para revisão', { nome: d2.revisao.arquivo.nome, assinatura: 'PK' });
  const aguardando = d2.consultas.find((x) => x.status === 'aguardando');
  c.ok(!!aguardando, '902 · a consulta do prazo aguarda o supervisor');
  if (aguardando) {
    await n.pagina.click(`main#tela [data-a="prazo.consulta"][data-consulta="${aguardando.id}"]`);
    await n.pagina.fill('.dx-modal form[data-f="prazo.responder"] [name="texto"]', 'Pode seguir com a apelação; cite o repetitivo do STJ sobre capitalização.');
    await feito(n, () => n.pagina.click('.dx-modal form[data-f="prazo.responder"] button[type=submit]'), 'Resposta enviada.', '902 · responder à consulta');
    c.igual(db.get('SELECT status FROM consultas WHERE id = ?', aguardando.id).status, 'respondida', '902 · a consulta passa a respondida');
  }
  await n.pagina.click('main#tela [data-a="prazo.ajuste"]');
  c.ok(await comModal(n, 'Pedir ajuste na peça'), '902 · "Pedir ajuste" abre o formulário');
  await preencher(n, { nota: 'curto' });
  c.ok(await comErro(n, 'nota', '.dx-modal'), '902 · pedir ajuste exige dizer o que mudar');
  await feito(n, () => preencher(n, { nota: 'Rever o cálculo da capitalização e juntar a planilha atualizada.' }), 'Ajuste pedido', '902 · pedir ajuste na peça');
  const l2 = db.get('SELECT status, revisao FROM prazos WHERE id = ?', V.prazoRevisaoId);
  c.ok(l2.status === 'aberto' && l2.revisao === 'ajuste', `902 · com o ajuste pedido, o prazo volta para a advogada (${JSON.stringify(l2)})`);
  c.ok((await cartao(n, 'Revisão da peça pelo supervisor').innerText()).includes('Rever o cálculo'), '902 · a revisão mostra o ajuste pedido');

  // corrigir a data fatal e cancelar, num prazo só para isso
  const { id: _, tarefa_id: __, ...igual } = db.get('SELECT * FROM prazos WHERE id = ?', V.prazoRevisaoId);
  const novo = db.ins('prazos', { ...igual, revisao: '' });
  await n.ir(`#prazo/${novo}`);
  await n.pagina.click('main#tela [data-a="prazo.corrigir-fatal"]');
  c.ok(await comModal(n, 'Corrigir data fatal'), '902 · "Corrigir data fatal" abre o formulário');
  await feito(n, () => preencher(n, { data: '2027-01-20', motivo: 'A publicação dizia outra data.' }), 'Data fatal corrigida', '902 · corrigir a data fatal');
  c.igual(db.get('SELECT data_fatal FROM prazos WHERE id = ?', novo).data_fatal, '2027-01-20', '902 · a data fatal nova está gravada');
  await n.pagina.click('main#tela [data-a="prazo.cancelar"]');
  c.ok(await comModal(n, 'Cancelar prazo'), '902 · "Cancelar prazo" pede o motivo');
  await feito(n, () => preencher(n, { motivo: 'Prazo lançado em duplicidade.' }), 'Prazo cancelado.', '902 · cancelar o prazo');
  c.igual(db.get('SELECT status FROM prazos WHERE id = ?', novo).status, 'cancelado', '902 · o prazo fica cancelado');
  c.igual(await quantos(n, 'main#tela [data-a="prazo.cancelar"]'), 0, '902 · prazo cancelado não oferece cancelar de novo');
}

// ---------- 905 · cumprir: com comprovante, protocolando o caso, falha no meio; devolver a pasta ----------
async function cumprimentos(n) {
  const P = `#prazo/${V.prazoId}`, db = n.exemplo.db, f = n.exemplo.f;
  let provocados = 0;
  await comoPersona(n, 905, P);
  await n.escolherArquivo(() => n.pagina.click('main#tela button.prazo-zona'), { nome: 'protocolo-replica.pdf', bytes: pdfMinimo('Protocolo da replica') });
  await feito(n, () => n.pagina.click('#prazo-cumprir-bt button'), 'Prazo cumprido', '905 · cumprir o prazo com o comprovante');
  const lc = db.get('SELECT status, protocolo_nome, protocolo_arquivo FROM prazos WHERE id = ?', V.prazoId);
  c.ok(lc.status === 'cumprido' && lc.protocolo_nome === 'protocolo-replica.pdf', `905 · o prazo ficou cumprido, com o comprovante (${JSON.stringify(lc)})`);
  c.igual(pastaDe(f, f.arquivos.get(lc.protocolo_arquivo)), 'Protocolos', '905 · o comprovante foi para a pasta "Protocolos" do cliente');
  const cumprido = cartao(n, 'Prazo cumprido');
  c.ok((await cumprido.innerText()).includes('protocolo-replica.pdf'), '905 · o cartão "Prazo cumprido" mostra o comprovante');
  await baixou(n, () => cumprido.locator('[data-a="prazo.baixar"]').click(), '905 · baixar o comprovante de protocolo', { nome: 'protocolo-replica.pdf', assinatura: '%PDF' });
  c.ok(await desligado(n.pagina.locator('main#tela [data-a="prazo.reagendar"]')) && (await texto(n, 'main#tela .prazo-acoes')).includes('Este prazo já foi cumprido.'), '905 · prazo cumprido: as ações ficam desligadas, com o motivo');

  // Petição inicial de caso aprovado: cumprir protocola o caso (número CNJ e tribunal conferidos antes de tudo)
  const abertos = db.all("SELECT id, caso_id, tipo FROM prazos WHERE advogado_id = '905' AND status = 'aberto' ORDER BY id");
  const [inicial, inicial2] = abertos.filter((p) => p.tipo === 'Petição inicial' && naEtapa(f, p.caso_id, 'Aprovada · em elaboração'));
  c.ok(!!inicial && !!inicial2, '905 · o exemplo tem petições iniciais de casos aprovados');
  if (inicial) {
    await n.ir(`#prazo/${inicial.id}`);
    c.ok((await cartao(n, 'Cumprir prazo').innerText()).includes('protocola o caso'), '905 · petição inicial: a tela avisa que cumprir também protocola o caso');
    await n.escolherArquivo(() => n.pagina.click('main#tela button.prazo-zona'), { nome: 'protocolo-inicial.pdf', bytes: pdfMinimo('Protocolo da inicial') });
    c.ok(await esperar(n, () => document.querySelector('#prazo-cumprir-bt button').textContent.includes('protocolar o caso')), '905 · com o comprovante anexado, o botão diz que vai protocolar o caso');
    await n.pagina.click('#prazo-cumprir-bt button');
    c.ok(await comErro(n, 'processo') && await comErro(n, 'tribunal'), '905 · sem número e sem tribunal, a tela pede os dois');
    await n.pagina.fill('main#tela input[name="processo"]', '123');
    await n.pagina.fill('main#tela input[name="tribunal"]', 'TJRS · 2ª Vara Cível de Porto Alegre');
    await n.pagina.click('#prazo-cumprir-bt button');
    c.ok(await comErro(n, 'processo') && !(await quantos(n, '.dx-modal')), '905 · número que não tem 20 dígitos é recusado na tela');
    const certo = Demo.cnj(7654321, 2026, 8, 21, 1);
    const errado = certo.replace(/-(\d\d)\./, (m, dd) => `-${String((Number(dd) + 1) % 100).padStart(2, '0')}.`);
    await n.pagina.fill('main#tela input[name="processo"]', errado);
    await n.pagina.click('#prazo-cumprir-bt button');
    c.ok(await comModal(n, 'Protocolar o caso'), '905 · antes de protocolar, a tela pede confirmação');
    await limparAvisos(n);
    await confirmar(n);
    provocados += 1;
    c.ok(await avisou(n, 'confira o número CNJ'), '905 · verificador errado: o servidor recusa e a tela diz por quê');
    c.ok(db.get('SELECT status FROM prazos WHERE id = ?', inicial.id).status === 'aberto' && naEtapa(f, inicial.caso_id, 'Aprovada · em elaboração'), '905 · a recusa não gravou nada');
    await n.pagina.fill('main#tela input[name="processo"]', certo);
    await n.pagina.click('#prazo-cumprir-bt button');
    await comModal(n, 'Protocolar o caso');
    await feito(n, () => confirmar(n), 'Prazo cumprido e caso protocolado', '905 · cumprir a petição inicial e protocolar o caso');
    c.ok(db.get('SELECT status FROM prazos WHERE id = ?', inicial.id).status === 'cumprido' && naEtapa(f, inicial.caso_id, 'Protocolada · processo ativo'), '905 · prazo cumprido e caso em "Protocolada · processo ativo"');
    const guardado = JSON.stringify(f.negocios.get(inicial.caso_id));
    c.ok(guardado.includes(certo) || guardado.includes(certo.replace(/\D/g, '')), '905 · o número do processo ficou no caso');
  }
  // O comprovante não sobe depois de o caso já ter sido protocolado: a tela diz exatamente o que foi feito.
  if (inicial2) {
    await n.ir(`#prazo/${inicial2.id}`);
    await n.escolherArquivo(() => n.pagina.click('main#tela button.prazo-zona'), { nome: 'protocolo-inicial-2.pdf', bytes: pdfMinimo('Protocolo da inicial 2') });
    await n.pagina.fill('main#tela input[name="processo"]', Demo.cnj(7654322, 2026, 8, 21, 1));
    await n.pagina.fill('main#tela input[name="tribunal"]', 'TJRS · 3ª Vara Cível de Porto Alegre');
    f.falhar('disk.folder.uploadfile');
    await n.pagina.click('#prazo-cumprir-bt button');
    await comModal(n, 'Protocolar o caso');
    await confirmar(n);
    c.ok(await comModal(n, 'O caso foi protocolado, o prazo não'), '905 · falha no meio: a tela diz que o caso foi protocolado e o prazo não');
    await n.pronto();
    c.ok(db.get('SELECT status FROM prazos WHERE id = ?', inicial2.id).status === 'aberto' && naEtapa(f, inicial2.caso_id, 'Protocolada · processo ativo'), '905 · falha no meio: o caso ficou protocolado e o prazo, aberto');
    c.ok(await fecharModais(n), '905 · a explicação fecha no X');
    c.igual(await quantos(n, 'main#tela input[name="processo"]'), 0, '905 · depois disso, cumprir o prazo não pede mais o processo');
  }

  // Caso em conferência: "Devolver à parceira" devolve a pasta, com a orientação
  const naConferencia = abertos.find((p) => naEtapa(f, p.caso_id, 'Com o advogado · conferência'));
  c.ok(!!naConferencia, '905 · o exemplo tem prazo de caso em conferência');
  if (naConferencia) {
    await n.ir(`#prazo/${naConferencia.id}`);
    const btDev = n.pagina.locator('main#tela [data-a="prazo.devolver"]');
    c.ok((await btDev.innerText()).includes('Devolver a pasta à parceira'), '905 · caso em conferência: o botão devolve a pasta');
    await btDev.click();
    c.ok(await comModal(n, 'Devolver a pasta à parceira'), '905 · devolver a pasta pede a orientação');
    await feito(n, () => preencher(n, { orientacao: 'Falta o contrato legível e o comprovante de residência atualizado.' }), 'Pasta devolvida à parceira.', '905 · devolver a pasta à parceira');
    c.ok(naEtapa(f, naConferencia.caso_id, 'Devolvida · complementar documentos'), '905 · o caso voltou para a parceira complementar os documentos');
  }

  // Prazo de outro advogado (o servidor responde 404, como ao que não existe) e endereço sem número
  const alheio = db.get("SELECT id FROM prazos WHERE advogado_id <> '905' ORDER BY id").id;
  await n.ir(`#prazo/${alheio}`);
  provocados += 1;
  c.ok((await texto(n, 'main#tela')).includes('Prazo não encontrado') && await quantos(n, 'main#tela a[href="#prazos"]') === 1 && !(await quantos(n, 'main#tela [data-a="dx.recarregar"]')),
    '905 · prazo de outro advogado: "Prazo não encontrado", com o caminho para a lista e sem "tentar de novo"');
  await n.ir('#prazo/abc');
  c.ok((await texto(n, 'main#tela')).includes('Prazo não informado'), '905 · endereço sem o número do prazo: a tela explica');
  return provocados;
}

// ---------- acervo: a advogada consulta; o coordenador busca, filtra, envia e apaga ----------
async function acervo(n) {
  const f = n.exemplo.f;
  await n.ir('#acervo/jurisprudencias');
  c.igual(await quantos(n, 'main#tela [data-a="acervo.enviar"]'), 0, '905 · acervo: a advogada consulta, mas não envia');
  c.igual(await quantos(n, 'main#tela [data-a="acervo.apagar"]'), 0, '905 · acervo: nem apaga');
  c.ok((await texto(n, 'main#tela')).includes('Só a diretoria e a coordenação técnica enviam e apagam'), '905 · acervo: a tela diz quem envia e apaga');
  await baixou(n, () => n.pagina.locator('main#tela [data-a="acervo.baixar"]').first().click(), '905 · acervo: baixar uma decisão', { fim: '.pdf', assinatura: '%PDF' });

  await comoPersona(n, 902, '#acervo/jurisprudencias');
  const linhas = 'main#tela table.dx-tabela tbody tr';
  const lj = await api(n, '/api/acervo/listar?classe=jurisprudencias');
  c.igual(await quantos(n, linhas), lj.total, '902 · acervo: todas as jurisprudências');
  c.igual(await quantos(n, 'main#tela .acervo-abas a[aria-current="page"][href="#acervo/jurisprudencias"]'), 1, '902 · acervo: aba Jurisprudências marcada');
  await n.pagina.fill('main#tela form[data-f="acervo.buscar"] input[name="busca"]', 'súmula');
  await navegarPor(n, () => n.pagina.click('main#tela form[data-f="acervo.buscar"] button[type=submit]'));
  const lb = await api(n, `/api/acervo/listar?classe=jurisprudencias&busca=${encodeURIComponent('súmula')}`);
  c.ok(lb.encontrados >= 1 && await quantos(n, linhas) === lb.encontrados, `902 · acervo: a busca filtra a lista (${lb.encontrados})`);
  await navegarPor(n, () => n.pagina.locator('main#tela form[data-f="acervo.buscar"] a', { hasText: 'Limpar' }).click());
  c.igual(await quantos(n, linhas), lj.total, '902 · acervo: "Limpar" volta a lista inteira');
  const tese = lj.categorias.find((x) => x.n < lj.total) || lj.categorias[0];
  await navegarPor(n, () => n.pagina.click(`main#tela [data-a="acervo.tese"][data-id="${tese.id}"]`));
  c.igual(await quantos(n, linhas), tese.n, `902 · acervo: a pílula "${tese.nome}" filtra pela tese`);
  await navegarPor(n, () => n.pagina.click('main#tela [data-a="acervo.tese"][data-id=""]'));
  c.igual(await quantos(n, linhas), lj.total, '902 · acervo: "Todas as teses"');
  await baixou(n, () => n.pagina.locator('main#tela [data-a="acervo.baixar"]').last().click(), '902 · acervo: baixar uma decisão', { fim: '.pdf', assinatura: '%PDF' });

  const selecao = 'main#tela form.acervo-envio select[name="categoria"]';
  await n.pagina.selectOption(selecao, '');
  await n.pagina.click('main#tela [data-a="acervo.enviar"]');
  c.ok(await comErro(n, 'categoria'), '902 · acervo: enviar sem escolher a tese é recusado na tela');
  await n.pagina.selectOption(selecao, 'Revisão de veículos');
  const nomePdf = 'TJRS · roteiro de teste · capitalização.pdf';
  await feito(n, () => n.escolherArquivo(() => n.pagina.click('main#tela [data-a="acervo.enviar"]'), { nome: nomePdf, bytes: pdfMinimo('Decisao do roteiro') }), 'entrou no acervo', '902 · acervo: enviar uma decisão');
  const subiu = doDrive(f, nomePdf);
  c.igual(pastaDe(f, subiu), 'Revisão de veículos', '902 · acervo: a decisão foi para a subpasta da tese, no Drive');
  c.igual(await quantos(n, linhas), lj.total + 1, '902 · acervo: a decisão enviada aparece na lista');
  if (subiu) {
    const lixeira = n.pagina.locator(`main#tela [data-a="acervo.apagar"][data-arquivo="${subiu.ID}"]`);
    await lixeira.click();
    c.ok(await comModal(n, 'Apagar do acervo'), '902 · acervo: apagar pede confirmação');
    await n.pagina.locator('.dx-modal [data-dx-nao]').last().click();
    c.ok(await semModal(n) && f.arquivos.has(Number(subiu.ID)), '902 · acervo: "Cancelar" não apaga');
    await lixeira.click();
    await comModal(n, 'Apagar do acervo');
    await feito(n, () => confirmar(n), 'foi para a lixeira do Drive', '902 · acervo: apagar');
    c.ok(!f.arquivos.has(Number(subiu.ID)), '902 · acervo: o arquivo saiu do acervo (lixeira do Drive)');
    c.igual(await quantos(n, linhas), lj.total, '902 · acervo: a lista volta ao tamanho de antes');
  }

  await navegarPor(n, () => n.pagina.click('main#tela .acervo-abas a[href="#acervo/modelos"]'));
  const lm = await api(n, '/api/acervo/listar?classe=modelos');
  c.igual(await quantos(n, linhas), lm.total, '902 · acervo: aba Modelos de peça');
  await baixou(n, () => n.pagina.locator('main#tela [data-a="acervo.baixar"]').first().click(), '902 · acervo: baixar um modelo em Word', { fim: '.docx', assinatura: 'PK' });
  await n.pagina.selectOption(selecao, 'Revisão de veículos');
  await feito(n, () => n.escolherArquivo(() => n.pagina.click('main#tela [data-a="acervo.enviar"]'), { nome: 'Réplica · roteiro de teste.docx', bytes: wordMinimo(), tipo: WORD }), 'entrou no acervo', '902 · acervo: enviar um modelo em Word');
  c.igual(pastaDe(f, doDrive(f, 'Réplica · roteiro de teste.docx')), 'Revisão de veículos', '902 · acervo: o modelo foi para a subpasta da tese');
  c.igual(await quantos(n, linhas), lm.total + 1, '902 · acervo: o modelo enviado aparece na lista');
  await imagem(n, 'acervo-902-modelos.png');
}

// ---------- larguras: de 820 a 1600 px nada passa da tela nem do cartão ----------
async function larguras(n) {
  const outro = n.exemplo.db.get("SELECT id FROM prazos WHERE advogado_id = '905' AND status = 'aberto' AND tipo = 'Réplica' ORDER BY id DESC").id;
  await comoPersona(n, 905, `#prazo/${outro}`);
  for (const rota of [`#prazo/${outro}`, `#prazo/${outro}/documentos`, '#acervo/jurisprudencias']) {
    await n.ir(rota);
    for (const px of [1600, 1070, 820]) {
      await n.largura(px);
      c.ok(await semTransbordo(n), `${rota} · ${px} px: nada passa da largura da tela`);
      c.igual(await foraDoCartao(n), [], `${rota} · ${px} px: nenhum botão sai do cartão`);
      await imagem(n, `largura-${rota.replace(/[^a-z0-9]+/gi, '_')}-${px}.png`);
    }
  }
  await n.largura(1500);
}

// ---------- CRM sem dados de exemplo ----------
// Um caso e um prazo da advogada 905, como o Bitrix24 e o banco os guardariam; nada no acervo.
function prepararReal(t) {
  const f = t.f, hoje = R.hojeBR(new Date());
  const contato = f.contato({ nome: 'Maria Souza Lima', cpf: '52998224725' });
  const caso = f.novo('Indicações', 'Protocolada · processo ativo', {
    TITLE: 'Maria Souza Lima — Revisão de veículos', CONTACT_ID: contato, COMPANY_ID: t.empresas['Revisa Mais Consultoria'], NUMERO: 'SOL-2026-0001',
    TESE: 'Revisão de veículos', ADVOGADO: '905', PROCESSO: Demo.cnj(5001234, 2026, 8, 21, 1), TRIBUNAL: 'TJRS · 1ª Vara Cível de Porto Alegre', PARTECONT: 'Banco Y S.A.',
  });
  const prazo = t.db.ins('prazos', {
    caso_id: caso, funil: 'Indicações', cliente: 'Maria Souza Lima', processo: '', parceira: 'Revisa Mais Consultoria', tese: 'Revisão de veículos', tipo: 'Réplica', nivel: 'N2', prioridade: 'P2', auto: 0,
    advogado_id: '905', advogado_nome: 'Dra. Beatriz Lopes', inicio: hoje, data_interna: R.somaUteis(hoje, 3), data_fatal: R.somaUteis(hoje, 6), status: 'aberto', criado_por: 'roteiro', criado_em: new Date().toISOString(),
  });
  return { caso, prazo };
}

async function realAdvogada() {
  let x = null;
  const n = await abrir({ real: true, usuario: 905, rota: '#prazo/1', modulos: MODULOS, antes: async (pagina, t) => { x = prepararReal(t); } });
  try {
    c.igual(Number(x.prazo), 1, 'real · o prazo preparado é o #prazo/1');
    c.ok(await avisou(n, 'Ciência do prazo registrada.'), 'real · abrir o próprio prazo dá ciência (aviso)');
    c.ok(!!n.db.get('SELECT ciencia_em FROM prazos WHERE id = ?', x.prazo).ciencia_em, 'real · a ciência ficou gravada');
    c.ok((await texto(n, 'main#tela .dx-cab-chips')).includes('Ciência registrada'), 'real · a etiqueta mostra a ciência');
    const tela = await texto(n, 'main#tela');
    c.ok(!lixo(tela), 'real · nenhum "undefined", "NaN" ou "null" na tela');
    c.ok(tela.includes('ficam na aba Jurisprudências'), 'real · jurisprudências: o resumo leva à aba (o acervo só é lido nela)');
    c.ok(tela.includes('O acervo de modelos está vazio') && tela.includes('Acervo/Modelos de peça'), 'real · modelos: acervo vazio, com o jeito de alimentar');
    c.igual(await quantos(n, 'main#tela a[href^="#acervo/"]'), 0, 'real · a advogada não recebe o atalho para editar o acervo');
    c.ok(tela.includes('As decisões do juízo e os documentos-chave da pasta'), 'real · documentos da peça: vazio que explica o que aparece ali');
    c.igual(await quantos(n, 'main#tela [data-a="prazo.pacote"]'), 0, 'real · sem documentos, não há "Baixar todos"');
    c.ok(tela.includes('Nenhuma peça deste prazo foi enviada para revisão'), 'real · revisão: ainda nada enviado');
    c.igual(await quantos(n, 'main#tela .prazo-consultas'), 0, 'real · sem consultas, a seção não aparece');
    c.igual(await quantos(n, `main#tela a[href="#pasta/${x.caso}"]`), 1, 'real · "Abrir pasta completa do cliente" leva à pasta do caso');
    await imagem(n, 'real-905-resumo.png');
    const abas = {
      fase: ['Dados do processo', 'Nenhuma movimentação do processo registrada ainda.'],
      historico: ['Histórico completo'],
      documentos: ['A pasta deste caso ainda não tem documentos.', 'Documentos do caso (0)'],
      modelos: ['O acervo de modelos está vazio'],
      jurisprudencias: ['O acervo de jurisprudências está vazio'],
      ia: ['não conectado', 'Nenhuma conversa da IA com o cliente deste caso.'],
    };
    for (const [aba, trechos] of Object.entries(abas)) {
      await navegarPor(n, () => n.pagina.click(`main#tela .prazo-abas a[href="#prazo/1/${aba}"]`));
      const t = await texto(n, 'main#tela');
      c.ok(trechos.every((s) => t.includes(s)) && !lixo(t), `real · aba ${aba}: ${trechos.join(' · ')}`);
      await imagem(n, `real-905-${aba}.png`);
    }
    c.igual(await quantos(n, 'main#tela .dx-nc'), 1, 'real · aba IA: o aviso de integração não conectada');

    // cumprir sem protocolo: a justificativa é obrigatória
    await navegarPor(n, () => n.pagina.click('main#tela .prazo-abas a[href="#prazo/1"]'));
    await n.pagina.check('main#tela input[name="sem"]');
    await n.pagina.fill('main#tela textarea[name="justificativa"]', 'curta');
    await n.pagina.click('#prazo-cumprir-bt button');
    c.ok(await comErro(n, 'justificativa') && n.db.get('SELECT status FROM prazos WHERE id = ?', x.prazo).status === 'aberto', 'real · sem protocolo, a justificativa curta é recusada na tela');
    await n.pagina.fill('main#tela textarea[name="justificativa"]', 'Ciência de decisão interlocutória; não há peça a protocolar.');
    await feito(n, () => n.pagina.click('#prazo-cumprir-bt button'), 'Prazo cumprido', 'real · cumprir sem protocolo');
    const lr = n.db.get('SELECT status, sem_protocolo FROM prazos WHERE id = ?', x.prazo);
    c.ok(lr.status === 'cumprido' && String(lr.sem_protocolo).startsWith('Ciência de decisão'), `real · cumprido sem protocolo, com a justificativa (${JSON.stringify(lr)})`);
    c.ok((await cartao(n, 'Prazo cumprido').innerText()).includes('Sem protocolo: Ciência de decisão'), 'real · o cartão mostra a justificativa');

    await n.ir('#acervo/jurisprudencias');
    const ac = await texto(n, 'main#tela');
    c.ok(ac.includes('O acervo de jurisprudências está vazio') && ac.includes('Acervo/Jurisprudências'), 'real · tela do acervo vazia, explicando como alimentar');
    c.igual(await quantos(n, 'main#tela [data-a="acervo.enviar"]'), 0, 'real · a advogada não envia para o acervo');
    await imagem(n, 'real-905-acervo.png');
    await conferirProblemas(n, 0, 'real · 905');
  } finally { await n.fechar(); }
}

async function realCoordenador() {
  const n = await abrir({ real: true, usuario: 902, rota: '#acervo/modelos', modulos: MODULOS, antes: async (pagina, t) => { prepararReal(t); } });
  try {
    const tela = await texto(n, 'main#tela');
    c.ok(tela.includes('O acervo de modelos de peça está vazio') && tela.includes('Acervo/Modelos de peça'), 'real · 902: acervo de modelos vazio, com o jeito de alimentar');
    c.igual(await quantos(n, 'main#tela [data-a="acervo.enviar"]'), 1, 'real · 902: quem edita o acervo já pode enviar o primeiro modelo');
    await n.pagina.selectOption('main#tela form.acervo-envio select[name="categoria"]', 'Revisão de veículos');
    await feito(n, () => n.escolherArquivo(() => n.pagina.click('main#tela [data-a="acervo.enviar"]'), { nome: 'Réplica · TJRS · modelo do escritório.docx', bytes: wordMinimo(), tipo: WORD }), 'entrou no acervo', 'real · 902: enviar o primeiro modelo');
    c.igual(await quantos(n, 'main#tela table.dx-tabela tbody tr'), 1, 'real · 902: o modelo aparece na lista');
    c.igual(pastaDe(n.f, doDrive(n.f, 'Réplica · TJRS · modelo do escritório.docx')), 'Revisão de veículos', 'real · 902: o modelo foi para Acervo/Modelos de peça/Revisão de veículos');
    await n.ir('#prazo/1');
    const sugeridos = await cartao(n, 'Modelos sugeridos').innerText().catch(() => '');
    c.ok(sugeridos.includes('Réplica · TJRS · modelo do escritório'), 'real · 902: o modelo enviado já aparece nas sugestões do prazo');
    await n.ir('#prazo/1/jurisprudencias');
    c.igual(await quantos(n, 'main#tela a[href="#acervo/jurisprudencias"]'), 1, 'real · 902: com o acervo de jurisprudências vazio, o atalho leva à tela do acervo');
    c.ok(!(await quantos(n, '#dx-avisos .dx-aviso[data-msg="Ciência do prazo registrada."]')) && !n.db.get('SELECT ciencia_em FROM prazos WHERE id = 1').ciencia_em, 'real · 902: o coordenador abrir o prazo não dá ciência pela advogada');
    await imagem(n, 'real-902-prazo.png');
    await conferirProblemas(n, 0, 'real · 902');
  } finally { await n.fechar(); }
}

// ---------- HTML injetado nos dados ----------
// Nome do cliente, título e dados do processo, mensagem da parceira, anotação do histórico e nomes de arquivo (da pasta do caso
// e do acervo) com HTML, como alguém poderia digitar no Bitrix24 ou no Portal; a consulta e o motivo do reagendamento, digitados
// na própria tela. Tudo tem de aparecer como texto: nenhum elemento novo, nenhum diálogo, nenhum link que não seja rota do CRM.
const INJ_IMG = '<img src=x onerror=alert(1)>', INJ_SCRIPT = '"><script>alert(1)</script>';
function prepararInjecao(t) {
  const f = t.f, hoje = R.hojeBR(new Date());
  const contato = f.contato({ nome: INJ_IMG, cpf: '52998224725' });
  const raiz = f.pasta(IDS.drive.Clientes, `52998224725 - ${INJ_IMG}`);
  const caso = f.novo('Indicações', 'Protocolada · processo ativo', {
    TITLE: INJ_SCRIPT, CONTACT_ID: contato, COMPANY_ID: t.empresas['Revisa Mais Consultoria'], NUMERO: 'SOL-2026-0002', TESE: 'Revisão de veículos', ADVOGADO: '905',
    PROCESSO: Demo.cnj(5001234, 2026, 8, 21, 1), TRIBUNAL: `TJRS · ${INJ_SCRIPT}`, PARTECONT: `${INJ_IMG} S.A.`, PASTA: String(raiz),
  });
  const juizo = f.pasta(raiz, 'Juízo e decisões');
  f.arquivo(juizo, `${INJ_SCRIPT}.pdf`, pdfMinimo('decisao'));
  f.arquivo(juizo, `Decisão ${INJ_IMG}.pdf`, pdfMinimo('decisao 2'));
  f.comentario(caso, `[Portal do Parceiro] ${INJ_IMG}\n${INJ_SCRIPT} mensagem da parceira`);
  f.arquivo(f.pasta(IDS.drive['Jurisprudências'], 'Revisão de veículos'), `TJRS · ${INJ_IMG}.pdf`, pdfMinimo('juris'));
  f.arquivo(f.pasta(IDS.drive['Modelos de peça'], 'Revisão de veículos'), `Réplica · ${INJ_SCRIPT}.docx`, wordMinimo());
  const prazo = t.db.ins('prazos', {
    caso_id: caso, funil: 'Indicações', cliente: INJ_IMG, processo: '', parceira: 'Revisa Mais Consultoria', tese: 'Revisão de veículos', tipo: 'Réplica', nivel: 'N2', prioridade: 'P2', auto: 0,
    advogado_id: '905', advogado_nome: 'Dra. Beatriz Lopes', inicio: hoje, data_interna: R.somaUteis(hoje, 3), data_fatal: R.somaUteis(hoje, 6), status: 'aberto', criado_por: 'roteiro', criado_em: new Date().toISOString(),
  });
  t.db.ins('eventos', { caso_id: caso, prazo_id: prazo, quando: new Date().toISOString(), quem_id: '905', quem_nome: INJ_SCRIPT, tipo: 'cliente', titulo: INJ_IMG, texto: INJ_SCRIPT });
  return { caso, prazo };
}
// Nada do que veio dos dados virou elemento; todo link da tela é rota do CRM (DX.rota).
async function semInjecao(n, onde, trechos = []) {
  const r = await n.pagina.evaluate(() => ({
    img: document.querySelectorAll('img[src="x"], [onerror]').length,
    script: [...document.scripts].filter((x) => x.textContent.includes('alert(1)')).length,
    links: [...document.querySelectorAll('main#tela a[href], .dx-modal a[href]')].map((a) => a.getAttribute('href')).filter((h) => !/^#[a-z]/.test(h)),
    texto: `${(document.querySelector('main#tela') || {}).innerText || ''}\n${[...document.querySelectorAll('.dx-modal')].map((m) => m.innerText).join('\n')}`,
  }));
  c.ok(!r.img && !r.script, `injeção · ${onde}: nada virou elemento (img ${r.img}, script ${r.script})`);
  c.igual(r.links.join(' '), '', `injeção · ${onde}: todo link é rota do CRM`);
  const faltam = trechos.filter((x) => !r.texto.includes(x));
  c.ok(!faltam.length, `injeção · ${onde}: o texto aparece como texto — falta ${faltam.join(' | ')}`);
}

async function realInjecao() {
  let x = null;
  const n = await abrir({ real: true, usuario: 905, rota: '#prazo/1', modulos: MODULOS, antes: async (pagina, t) => { x = prepararInjecao(t); } });
  try {
    const P = `#prazo/${x.prazo}`;
    c.ok(await avisou(n, 'Ciência do prazo registrada.'), 'injeção · o prazo abre (com a ciência)');
    // modelos e decisões do acervo aparecem sem a extensão; o título abrevia o nome do cliente (como "Ana C. Prado")
    // as jurisprudências só são lidas na aba delas (conferida mais abaixo)
    await semInjecao(n, 'resumo', [`${INJ_SCRIPT}.pdf`, `Decisão ${INJ_IMG}.pdf`, `Réplica · ${INJ_SCRIPT}`, `${INJ_SCRIPT} mensagem da parceira`]);
    c.ok((await texto(n, 'main#tela h1')).includes('onerror=alert(1)>'), 'injeção · o nome do cliente aparece como texto no título');
    await imagem(n, 'injecao-905-resumo.png');
    // digitado na tela: a consulta e o motivo do reagendamento
    await n.pagina.click('main#tela [data-a="prazo.consultar"]');
    await feito(n, () => preencher(n, { texto: `${INJ_SCRIPT} pergunta com ${INJ_IMG} no meio` }), 'Consulta enviada à coordenação.', 'injeção · consultar com HTML no texto');
    await n.pagina.click('main#tela [data-a="prazo.consulta"]');
    c.ok(await comModal(n, 'Réplica'), 'injeção · a consulta abre');
    await semInjecao(n, 'consulta aberta', [`${INJ_SCRIPT} pergunta com ${INJ_IMG} no meio`]);
    c.ok(await fecharModais(n), 'injeção · a consulta fecha');
    await n.pagina.click('main#tela [data-a="prazo.reagendar"]');
    const ate = await n.pagina.locator('.dx-modal [name="data"]').getAttribute('max');
    await feito(n, () => preencher(n, { data: ate, motivo: `${INJ_IMG} motivo do reagendamento` }), 'Data interna reagendada', 'injeção · reagendar com HTML no motivo');
    const abas = {
      fase: [`TJRS · ${INJ_SCRIPT}`, `${INJ_IMG} S.A.`],
      historico: [INJ_IMG, `${INJ_SCRIPT} mensagem da parceira`, `${INJ_IMG} motivo do reagendamento`],
      documentos: [`${INJ_SCRIPT}.pdf`, `Decisão ${INJ_IMG}.pdf`],
      modelos: [`Réplica · ${INJ_SCRIPT}`],
      jurisprudencias: [`TJRS · ${INJ_IMG}`],
      ia: [],
    };
    for (const [aba, trechos] of Object.entries(abas)) {
      await navegarPor(n, () => n.pagina.click(`main#tela .prazo-abas a[href="${P}/${aba}"]`));
      await semInjecao(n, `aba ${aba}`, trechos);
      if (aba === 'historico') await imagem(n, 'injecao-905-historico.png');
    }
    // a busca devolve o nome com HTML como texto
    await navegarPor(n, () => n.pagina.click(`main#tela .prazo-abas a[href="${P}/jurisprudencias"]`));
    await n.pagina.fill('main#tela form[data-f="prazo.buscar"] input[name="busca"]', 'TJRS');
    await navegarPor(n, () => n.pagina.click('main#tela form[data-f="prazo.buscar"] button[type=submit]'));
    await semInjecao(n, 'busca de jurisprudências', [`TJRS · ${INJ_IMG}`]);
    // o nome de arquivo escolhido na tela também
    await navegarPor(n, () => n.pagina.click(`main#tela .prazo-abas a[href="${P}/documentos"]`));
    await n.pagina.selectOption('main#tela form.prazo-envio select[name="categoria"]', 'Juízo e decisões');
    await feito(n, () => n.escolherArquivo(() => n.pagina.click('main#tela form.prazo-envio [data-a="prazo.enviar"]'), { nome: `${INJ_IMG}.pdf`, bytes: pdfMinimo('enviado') }), 'foi para “Juízo e decisões”', 'injeção · enviar arquivo com HTML no nome');
    await semInjecao(n, 'documento enviado com HTML no nome');
    // clique duplo no "Cumprir prazo": um cumprimento só, sem erro na tela
    await navegarPor(n, () => n.pagina.click(`main#tela .prazo-abas a[href="${P}"]`));
    await n.pagina.check('main#tela input[name="sem"]');
    await n.pagina.fill('main#tela textarea[name="justificativa"]', 'Ciência de decisão interlocutória; não há peça a protocolar.');
    await limparAvisos(n);
    await n.pagina.dblclick('#prazo-cumprir-bt button');
    c.ok(await avisou(n, 'Prazo cumprido'), 'injeção · clique duplo em "Cumprir prazo": cumpre');
    await n.pronto();
    c.igual(n.db.get("SELECT COUNT(*) n FROM eventos WHERE prazo_id = ? AND titulo LIKE 'Prazo cumprido%'", x.prazo).n, 1, 'injeção · clique duplo: um cumprimento só no histórico');
    await semInjecao(n, 'prazo cumprido', ['Sem protocolo: Ciência de decisão']);
    for (const rota of ['#acervo/jurisprudencias', '#acervo/modelos']) {
      await n.ir(rota);
      await semInjecao(n, rota, [rota.endsWith('modelos') ? `Réplica · ${INJ_SCRIPT}` : `TJRS · ${INJ_IMG}`]);
    }
    await imagem(n, 'injecao-905-acervo.png');
    await conferirProblemas(n, 0, 'injeção · 905');
  } finally { await n.fechar(); }
}

// ---------- o acervo fora do ar ----------
// As duas leituras do acervo falham na aba Jurisprudências: ela diz que não deu. A tela do acervo com a leitura falhando: o
// cartão de erro, e "Tentar de novo" mostra o acervo. No resumo (só os modelos são lidos nele), o cartão diz que não deu e
// "Tentar de novo" lê de novo.
async function realAcervoFora() {
  const n = await abrir({ real: true, usuario: 905, rota: '#prazo/1/jurisprudencias', modulos: MODULOS, antes: async (pagina, t) => { prepararReal(t); t.f.falhar('disk.folder.getchildren', 2); } });
  try {
    // na aba Jurisprudências as duas leituras (modelos e decisões) falham: a aba diz que o acervo não respondeu
    const naAba = await texto(n, 'main#tela');
    c.ok(naAba.includes('Acervo indisponível agora') && !naAba.includes('está vazio'), 'acervo fora · a aba Jurisprudências diz que o acervo não respondeu (não que está vazio)');
    // no resumo, só os modelos são lidos: falhando, o cartão diz o mesmo
    n.f.falhar('disk.folder.getchildren', 1);
    await n.ir('#prazo/1');
    const modelos = await cartao(n, 'Modelos sugeridos').innerText().catch(() => '');
    c.ok(modelos.includes('Acervo indisponível agora') && !(await texto(n, 'main#tela')).includes('está vazio'), 'acervo fora · o cartão dos modelos diz que o acervo não respondeu');
    await imagem(n, 'acervo-fora-905.png');
    await navegarPor(n, () => cartao(n, 'Modelos sugeridos').locator('[data-a="dx.recarregar"]').click());
    const depois = await texto(n, 'main#tela');
    c.ok(depois.includes('O acervo de modelos está vazio') && !depois.includes('Acervo indisponível'), 'acervo fora · "Tentar de novo" lê o acervo de novo');
    // a tela do acervo com a leitura falhando (nada guardado ainda: a leitura que falhou não fica guardada)
    n.f.falhar('disk.folder.getchildren', 1);
    await n.ir('#acervo/jurisprudencias');
    const erro = await texto(n, 'main#tela');
    c.ok(/Bitrix24/.test(erro) && (await quantos(n, 'main#tela [data-a="dx.recarregar"]')) === 1, `acervo fora · a tela do acervo mostra o erro com "Tentar de novo" (${umaLinha(erro).slice(0, 120)})`);
    await navegarPor(n, () => n.pagina.click('main#tela [data-a="dx.recarregar"]'));
    c.ok((await texto(n, 'main#tela')).includes('O acervo de jurisprudências está vazio'), 'acervo fora · "Tentar de novo" mostra o acervo');
    await n.ir('#prazo/1/jurisprudencias');
    const juris = await texto(n, 'main#tela');
    c.ok(juris.includes('O acervo de jurisprudências está vazio') && !juris.includes('Acervo indisponível'), 'acervo fora · depois, a aba Jurisprudências mostra o acervo');
    const problemas = await n.problemas(), provocados = problemas.filter((p) => /status of 50\d/.test(p));
    c.igual(provocados.length, 1, `acervo fora · só a falha provocada na tela do acervo (${provocados.join(' | ')})`);
    c.ok(problemas.length === provocados.length, `acervo fora · sem outro problema — ${problemas.filter((p) => !provocados.includes(p)).join(' | ')}`);
  } finally { await n.fechar(); }
}

(async () => {
  let n = null;
  try {
    n = await comExemplo({ persona: 905, rota: `#prazo/${V.prazoId}` });
    const d = await telaDoPrazo(n);
    await acoesDaAdvogada(n, d);
    await supervisor(n);
    const provocados = await cumprimentos(n);
    await acervo(n);
    await larguras(n);
    await conferirProblemas(n, provocados, 'exemplo');
  } catch (e) {
    c.ok(false, `roteiro do exemplo interrompido: ${String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')}`);
  } finally { if (n) await n.fechar(); }
  for (const parte of [realAdvogada, realCoordenador, realInjecao, realAcervoFora]) {
    try { await parte(); } catch (e) { c.ok(false, `roteiro ${parte.name} interrompido: ${String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')}`); }
  }
  // Auditoria do front: no celular (390 × 844) a tela não pode rolar de lado (etiqueta, botão ou grade que passava da borda).
  try {
    const cel = await abrir({ persona: 905, rota: '#prazo/1', modulos: MODULOS, largura: 390, altura: 844 });
    try {
      c.igual(await cel.rolagemDeLado(['#prazo/1', '#prazo/2']), [], 'celular 390 × 844: nenhuma rota da tela rola de lado');
      c.ok(cel.semErros(), 'celular 390 × 844: sem erro de JavaScript: ' + cel.erros.join(' | '));
    } finally { await cel.fechar(); }
  } catch (e) { c.ok(false, `celular: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  c.fim();
})();
