'use strict';
// Roteiro de navegador do módulo "faturas": #faturas, Faturas e cobrança das parceiras (página 23).
// Modo de exemplo como o setor financeiro (904), a coordenação administrativa (903, só leitura) e a diretoria (901), e o CRM
// sem dados de exemplo (Bitrix24 de mentira vazio). Cada botão, filtro, formulário, download e link é exercitado; o que a tela
// grava é conferido no Bitrix24 de mentira e no banco.
//   node crm/testes/faturas.navegador.js            FATURAS_IMAGENS=/pasta guarda imagens das telas pelo caminho
const path = require('node:path');
const { abrir, conferidor } = require('./navegador');
const Demo = require('../demo');

const MODULOS = ['faturas'];
const IMAGENS = process.env.FATURAS_IMAGENS || '';
const c = conferidor();
const dx = (codigo) => `UF_CRM_DX_${codigo}`;
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const mesPorExtenso = (mes) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;
const br = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
const somaDias = (dia, n) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const reais = (v) => `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const esperar = (n, fn, arg) => n.pagina.waitForFunction(fn, arg, { timeout: 10000 }).then(() => true, () => false);
const avisou = (n, trecho) => esperar(n, (t) => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => a.textContent.includes(t)), trecho);
const comTexto = (n, seletor, trecho) => esperar(n, ([s, t]) => { const e = document.querySelector(s); return !!e && e.innerText.includes(t); }, [seletor, trecho]);
const comQuantos = (n, seletor, quantos) => esperar(n, ([s, q]) => document.querySelectorAll(s).length === q, [seletor, quantos]);
const comModal = (n, trecho) => esperar(n, (t) => { const m = Array.from(document.querySelectorAll('.dx-modal')).pop(); return !!m && m.querySelector('h2').textContent.includes(t); }, trecho);
const semModal = (n) => esperar(n, () => !document.querySelector('.dx-modal'));
const texto = (n, seletor) => n.pagina.locator(seletor).first().innerText().catch(() => '');
const quantos = (n, seletor) => n.pagina.locator(seletor).count();
const semTransbordo = (n) => n.pagina.evaluate(() => { const t = document.getElementById('tela'); return t.scrollWidth <= t.clientWidth + 1; });
const imagem = async (n, nome) => { if (IMAGENS) await n.imagem(path.join(IMAGENS, nome)); };
const painel = (n, q = '') => n.pagina.evaluate((x) => window.DX.api(`/api/faturas/painel${x}`), q);
const previa = (n, competencia) => n.pagina.evaluate((x) => window.DX.api(`/api/faturas/previa?competencia=${x}`), competencia);
const naTela = (n) => n.pagina.evaluate(() => document.getElementById('tela').innerText);
const modalTexto = (n) => n.pagina.locator('.dx-modal').last().innerText().catch(() => '');
const LINHAS = '#faturas-lista tbody tr[data-a="faturas.abrir"]';
const linha = (id) => `${LINHAS}[data-id="${id}"]`;
const PILULA = (id) => `#faturas-lista .dx-pilulas [data-a="faturas.situacao"][data-id="${id}"]`;
const marcada = (n, id) => esperar(n, (s) => { const e = document.querySelector(s); return !!e && e.getAttribute('aria-pressed') === 'true'; }, PILULA(id));
const hash = (n) => n.pagina.evaluate(() => decodeURIComponent(location.hash));
const escritas = (f) => f.chamadas.filter((x) => /\.(add|update|delete|complete)$/.test(x.metodo)).length;
const retrato = (m) => JSON.stringify({ bitrix: escritas(m.f), eventos: m.db.get('SELECT COUNT(*) AS n FROM eventos').n, auditoria: m.db.get('SELECT COUNT(*) AS n FROM auditoria').n });
// CSV de DX.csv: ";" entre as colunas, texto entre aspas (aspas dobradas dentro), BOM no começo.
function lerCsv(bytes) {
  const linhas = [];
  let linha = [], campo = '', aspas = false;
  const s = bytes.toString('utf8').replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (aspas) {
      if (ch === '"' && s[i + 1] === '"') { campo += '"'; i += 1; } else if (ch === '"') aspas = false; else campo += ch;
    } else if (ch === '"') aspas = true;
    else if (ch === ';') { linha.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i += 1; linha.push(campo); linhas.push(linha); linha = []; campo = ''; }
    else campo += ch;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas.filter((l) => l.some(Boolean));
}
// Clique em mailto: e wa.me fica na página (a casca monta o endereço no clique; aqui só se confere o endereço montado).
const segurarLinksExternos = (p) => p.evaluate(() => document.addEventListener('click', (e) => {
  const a = e.target instanceof Element && e.target.closest('a[href^="mailto:"], a[href^="https://wa.me"]');
  if (a) e.preventDefault();
}, true));

// O exemplo é criado pelo servidor; guardar a instância deixa o roteiro conferir o que a tela gravou nela.
function comExemplo(opcoes) {
  const guardado = {};
  return abrir({ modulos: MODULOS, ...opcoes, montar: { demo: { criar: async (o) => Object.assign(guardado, await Demo.criar({ ...o, extensoes: MODULOS })) } } })
    .then((n) => Object.assign(n, { exemplo: guardado }));
}

async function financeiro() {
  const n = await comExemplo({ persona: 904, rota: '#faturas' });
  try {
    const p = n.pagina, m = n.exemplo, V = Demo.VITRINE;
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await p.context().route(/^https:\/\/(wa\.me|www\.asaas\.example)\//, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<title>externo</title>' }));
    await segurarLinksExternos(p);
    let d = await painel(n);
    const hoje = d.hoje, i = d.indicadores, fatura = (id) => d.faturas.find((f) => f.id === id);

    // ----- cabeçalho, como na página 23 -----
    c.igual(await texto(n, 'main#tela h1'), 'Faturas e cobrança das parceiras', 'título da tela');
    const sobre = await texto(n, 'main#tela .dx-cab-sobre');
    c.ok(sobre.includes('Financeiro · integração Asaas') && sobre.includes('não conectada'), `o sobretítulo diz que o Asaas não está conectado (veio "${sobre}")`);
    c.igual(await texto(n, 'main#tela .dx-cab-sub'), 'Pacote mensal de serviços e orçamentos aprovados. Nunca há pagamento da DEXSATA à parceira por indicação.', 'subtítulo do layout');
    c.igual(await p.locator('.faturas-topo a.dx-bt', { hasText: 'Receitas e despesas' }).getAttribute('href'), '#dre', '"Receitas e despesas" leva a #dre');
    c.igual(await texto(n, '.faturas-topo [data-a="faturas.gerar"]'), `Gerar faturas de ${MESES[Number(d.geracao.competencia.slice(5)) - 1]}`, 'o botão "Gerar faturas" diz o mês (sem "no Asaas": não está conectado)');
    c.ok(await quantos(n, '.faturas-topo [data-a="faturas.nova"]') === 1, 'botão "Nova fatura" no topo');

    // ----- indicadores -----
    const kpis = await p.locator('main#tela .dx-kpis .dx-kpi').allInnerTexts();
    c.igual(kpis.length, 4, 'quatro indicadores, como no layout');
    c.ok(kpis[0].startsWith('Faturas emitidas') && kpis[0].includes(String(i.emitidas)) && kpis[0].includes(`${i.pacotes} pacotes + ${i.orcamentos} orçamentos`), `"Faturas emitidas" com pacotes + orçamentos (veio ${kpis[0].replace(/\n/g, ' / ')})`);
    c.ok(kpis[1].startsWith('Pagas') && kpis[1].includes(String(i.pagas)) && kpis[1].includes(reais(i.valores.pagas)), '"Pagas" com a quantidade e o valor');
    c.ok(kpis[2].startsWith('A vencer') && kpis[2].includes(String(i.aVencer)), '"A vencer" com a quantidade');
    c.ok(kpis[3].startsWith('Vencidas') && kpis[3].includes(String(i.vencidas)) && kpis[3].includes(reais(i.valores.vencidas)), '"Vencidas" com a quantidade e o valor');
    c.ok(i.emitidas === i.pagas + i.aVencer + i.vencidas && i.vencidas >= 3, 'emitidas = pagas + a vencer + vencidas (canceladas à parte)');

    // ----- tabela "Todas as faturas · todas as empresas" -----
    c.igual(await texto(n, '#faturas-lista h2'), 'Todas as faturas · todas as empresas', 'título do cartão da tabela');
    const cab = (await p.locator('#faturas-lista thead th').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim());
    c.igual(cab, ['Empresa', 'Fatura', 'Vencimento', 'Valor', 'Atraso e multa diária', 'Situação', 'Lembrete ao financeiro da empresa'], 'colunas da tabela, como no layout');
    c.igual(await quantos(n, LINHAS), i.emitidas, 'a tabela mostra todas as faturas emitidas (sem as canceladas)');
    c.igual(await p.locator(LINHAS).first().getAttribute('data-id'), String(V.faturaVencidaId), 'a fatura vencida há mais tempo (Crédito Justo) vem primeiro');
    const primeira = await texto(n, linha(V.faturaVencidaId));
    c.ok(primeira.includes('Crédito Justo') && primeira.includes('13 dias · [MULTA] + [JUROS]/dia') && primeira.includes('Vencida'), `vencida há 13 dias, com os colchetes de multa e juros (veio ${primeira.replace(/\s+/g, ' ')})`);
    c.ok(!primeira.includes('Assessoria'), 'na tabela vale o nome curto da empresa, como no layout');
    const ordem = await p.locator(LINHAS).evaluateAll((ls) => ls.map((l) => l.innerText));
    const ultimaAberta = ordem.map((t) => /Vencida|Vence|A vencer/.test(t)).lastIndexOf(true), primeiraPaga = ordem.findIndex((t) => /Paga \d/.test(t));
    c.ok(ultimaAberta < primeiraPaga, 'vencidas e a vencer antes das pagas');
    c.ok(ordem.some((t) => /Pacote mensal · dez\./.test(t)), 'o pacote do mês aparece como "Pacote mensal · dez." (como no layout)');
    const pe = await texto(n, '#faturas-lista .dx-cartao-pe');
    c.ok(pe.startsWith('Vencidas:') && pe.includes('[MULTA]') && pe.includes('[JUROS]') && pe.includes('Sem o Asaas o boleto não é emitido'), 'rodapé da tabela: colchetes enquanto multa e juros não são definidos, e o Asaas desligado');
    // O exemplo garante dois lembretes do dia, o D+3 e o D0 (crm/demo/faturas.js). Antes das 8h de Brasília há também o D-3 de uma
    // fatura da base, que o exemplo só dá como enviado a partir dessa hora: o roteiro não depende da hora em que roda.
    const devido = d.faturas.filter((f) => f.regua && f.regua.devido);
    c.ok(devido.length >= 2 && ['D+3', 'D0'].every((x) => devido.some((f) => f.regua.devido === x)), 'o exemplo tem lembretes a enviar hoje (D+3 e D0)');
    for (const f of devido) c.ok((await texto(n, linha(f.id))).includes(`${f.regua.devido} a enviar hoje`), `fatura ${f.id}: a coluna do lembrete diz "${f.regua.devido} a enviar hoje"`);
    c.igual(await quantos(n, '#faturas-lista tbody [data-a="faturas.lembrete"]'), devido.length, 'um botão "Enviar" por lembrete devido');
    const marcadoAntes = d.faturas.find((f) => f.regua && !f.regua.devido && f.regua.ultimo && f.regua.ultimo.quando);
    c.ok((await texto(n, linha(marcadoAntes.id))).includes(`Lembrete ${marcadoAntes.regua.ultimo.passo} enviado`), 'lembrete já marcado aparece como "Lembrete … enviado"');
    const futuro = d.faturas.find((f) => f.regua && !f.regua.devido && !f.regua.ultimo && f.regua.proximo);
    c.ok((await texto(n, linha(futuro.id))).includes(`Lembrete em ${futuro.regua.proximo.dia.slice(8, 10)}/${futuro.regua.proximo.dia.slice(5, 7)}`), 'fatura a vencer: "Lembrete em dd/mm"');

    // ----- pílulas e indicadores filtram por situação -----
    c.igual((await p.locator('#faturas-lista .dx-pilulas button').allInnerTexts()).map((s) => s.trim()),
      [`Todas · ${i.emitidas}`, `Pagas · ${i.pagas}`, `A vencer · ${i.aVencer}`, `Vencidas · ${i.vencidas}`, `Canceladas · ${i.canceladas}`], 'pílulas com a contagem de cada situação');
    for (const [id, q] of [['pagas', i.pagas], ['a_vencer', i.aVencer], ['vencidas', i.vencidas], ['canceladas', i.canceladas], ['', i.emitidas]]) {
      await p.click(PILULA(id));
      c.ok(await comQuantos(n, LINHAS, q) && await marcada(n, id), `pílula "${id || 'todas'}": ${q} faturas e a pílula marcada`);
      c.ok(id ? (await hash(n)).includes(`situacao=${id}`) : !(await hash(n)).includes('situacao='), `pílula "${id || 'todas'}": o filtro fica no endereço`);
    }
    await p.click('main#tela .dx-kpis [data-a="faturas.situacao"][data-id="vencidas"]');
    c.ok(await comQuantos(n, LINHAS, i.vencidas) && await marcada(n, 'vencidas'), 'o indicador "Vencidas" filtra a tabela');
    const vencidas = await p.locator(LINHAS).evaluateAll((ls) => ls.map((l) => l.innerText));
    c.ok(vencidas.every((t) => t.includes('Vencida') && /\d+ dias? · \[MULTA\]/.test(t)), 'só vencidas, cada uma com os dias de atraso');
    await p.click('main#tela .dx-kpis [data-a="faturas.situacao"][data-id=""]');
    c.ok(await comQuantos(n, LINHAS, i.emitidas), 'o indicador "Faturas emitidas" volta a todas');

    // ----- filtros: tipo, parceira, mês (no endereço) e "Limpar filtros" -----
    const cj = d.opcoes.parceiras.find((x) => x.nome.startsWith('Crédito Justo')), ad = d.opcoes.parceiras.find((x) => x.nome.startsWith('Agro Direito'));
    await p.selectOption('#faturas-lista select[name="tipo"]', 'orcamento');
    c.ok(await comQuantos(n, LINHAS, i.orcamentos), `tipo "Orçamento": ${i.orcamentos} faturas`);
    c.ok((await p.locator(`${LINHAS} td:nth-child(2)`).allInnerTexts()).every((t) => t.startsWith('Orçamento')), 'tipo "Orçamento": só orçamentos na tabela');
    c.ok((await texto(n, '#faturas-lista h2')).startsWith('Orçamento · todas as empresas'), 'o título do cartão diz o filtro');
    await p.selectOption('#faturas-lista select[name="empresa"]', String(cj.id));
    const doCj = await painel(n, `?tipo=orcamento&empresa=${cj.id}`);
    c.ok(await comQuantos(n, LINHAS, doCj.faturas.length) && doCj.faturas.length > 0, `tipo + parceira: ${doCj.faturas.length} orçamento(s) da Crédito Justo`);
    c.ok((await p.locator(`${LINHAS} td:nth-child(1)`).allInnerTexts()).every((t) => t.includes('Crédito Justo')), 'parceira: só faturas da Crédito Justo');
    c.ok((await texto(n, 'main#tela .dx-kpis .dx-kpi')).includes(String(doCj.indicadores.emitidas)), 'os indicadores acompanham os filtros');
    const h = await hash(n);
    c.ok(h.includes('tipo=orcamento') && h.includes(`empresa=${cj.id}`), `os filtros ficam no endereço (${h})`);
    await p.selectOption('#faturas-lista select[name="tipo"]', 'outras');
    c.ok(await comTexto(n, '#faturas-lista', 'Nenhuma fatura com estes filtros'), 'filtro sem resultado explica o que fazer');
    await p.click('#faturas-lista [data-a="faturas.limpar"]');
    c.ok(await comQuantos(n, LINHAS, i.emitidas), '"Limpar filtros" volta a todas as faturas');
    c.ok(!/tipo=|empresa=|mes=|situacao=/.test(await hash(n)), '"Limpar filtros" limpa o endereço');
    const mes = d.opcoes.meses.find((x) => x !== d.mesAtual) || d.mesAtual;
    await p.selectOption('#faturas-lista select[name="mes"]', mes);
    const doMes = await painel(n, `?mes=${mes}`);
    c.ok(await comQuantos(n, LINHAS, doMes.faturas.length), `mês ${mes}: ${doMes.faturas.length} faturas da competência`);
    c.ok((await texto(n, '#faturas-lista h2')).includes(mesPorExtenso(mes)), 'o título do cartão diz o mês');
    await n.ir('#faturas?situacao=vencidas');
    c.ok(await comQuantos(n, LINHAS, i.vencidas) && await marcada(n, 'vencidas'), 'abrir o endereço com o filtro já mostra a tabela filtrada');

    // ----- exportar (CSV para o Excel) -----
    const csv = await n.baixar(() => p.click('[data-a="faturas.exportar"]'));
    const linhasCsv = lerCsv(csv.bytes);
    c.igual(csv.nome, `faturas-${hoje}.csv`, 'nome do arquivo exportado');
    c.ok(csv.bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])), 'CSV com BOM (acentos certos no Excel)');
    c.igual(linhasCsv[0].slice(0, 8), ['Empresa', 'Cliente', 'Tipo', 'Fatura', 'Competência', 'Vencimento', 'Valor', 'Situação'], 'colunas do CSV');
    c.igual(linhasCsv.length - 1, i.vencidas, 'o CSV leva as linhas da lista filtrada');
    c.ok(linhasCsv.slice(1).every((l) => l[7] === 'Vencida') && linhasCsv.some((l) => l[0] === 'Crédito Justo Assessoria'), 'o CSV leva a situação e o nome inteiro da empresa');
    await n.ir('#faturas');

    // ----- detalhe de uma fatura sem boleto (o Asaas não está conectado) -----
    await p.click(linha(V.faturaVencidaId));
    c.ok(await comModal(n, 'Pacote mensal · excedente de indicações'), 'clicar na linha abre o detalhe da fatura');
    let det = await modalTexto(n);
    c.ok(det.includes('Crédito Justo Assessoria') && det.includes('13 dias · [MULTA] + [JUROS]/dia') && det.includes('percentuais a definir em Parâmetros'), 'detalhe: parceira, atraso e encargos com colchetes');
    c.ok(det.includes('Asaas (boletos e cobrança)') && det.includes('não conectado') && det.includes('aparece no Portal da parceira sem boleto'), 'detalhe: sem boleto, diz que o Asaas não está conectado e o que fazer à mão');
    c.ok(det.includes('Régua de cobrança') && (det.match(/enviado/g) || []).length >= 4, 'detalhe: a régua com os quatro lembretes já marcados');
    c.igual(await p.locator('.dx-modal a[href^="mailto:"]').first().getAttribute('href'), 'mailto:financeiro@creditojusto.example', 'detalhe: o e-mail do financeiro da parceira é um link mailto:');
    c.ok(det.includes('(51) 9') && await quantos(n, '.dx-modal a[href^="https://wa.me"]') === 0, 'detalhe: no modo de exemplo o telefone fictício fica sem link do WhatsApp');
    c.ok(await quantos(n, '.dx-modal [data-a="faturas.receber"]') === 1 && await quantos(n, '.dx-modal [data-a="faturas.cancelar"]') === 1 && await quantos(n, '.dx-modal [data-a="faturas.lembrete"]') === 0, 'detalhe: "Registrar recebimento" e "Cancelar fatura"; sem lembrete a enviar hoje');
    await p.keyboard.press('Escape');
    c.ok(await semModal(n), 'Esc fecha o detalhe');

    // ----- detalhe de uma fatura com boleto e PIX (registrados no negócio) -----
    const comBoleto = d.faturas.find((f) => f.boleto && f.pix && f.grupo === 'a_vencer');
    await p.click(linha(comBoleto.id));
    c.ok(await comModal(n, comBoleto.titulo), 'detalhe da fatura com boleto');
    det = await modalTexto(n);
    c.ok(det.includes('Boleto e PIX da fatura') && det.includes('o CRM não fica sabendo do pagamento'), 'detalhe: boleto e PIX, com o aviso de que o pagamento é conferido à mão');
    const boleto = p.locator('.dx-modal a', { hasText: 'Abrir boleto' });
    c.igual(await boleto.getAttribute('href'), comBoleto.boleto, '"Abrir boleto" aponta para o boleto da fatura');
    c.igual(await boleto.getAttribute('target'), '_blank', '"Abrir boleto" abre fora do CRM (em outra aba)');
    const [aba] = await Promise.all([p.waitForEvent('popup', { timeout: 10000 }), boleto.click()]);
    c.ok(aba.url().startsWith('https://www.asaas.example/'), '"Abrir boleto" abre o endereço do boleto');
    await aba.close();
    await p.click('.dx-modal [data-a="faturas.pix"]');
    c.ok(await avisou(n, 'Texto copiado'), '"Copiar PIX" avisa que copiou');
    c.igual(await p.evaluate(() => navigator.clipboard.readText()), comBoleto.pix, '"Copiar PIX" põe o PIX copia e cola na área de transferência');
    await p.click('.dx-modal .dx-modal-x');
    c.ok(await semModal(n), 'o X fecha o detalhe');

    // ----- régua: texto pronto, contatos e "Marquei como enviado" -----
    const lembrete = d.faturas.find((f) => f.regua && f.regua.devido === 'D+3');
    c.ok(!!lembrete, 'o exemplo tem um lembrete D+3 a enviar hoje');
    c.ok((await texto(n, '.faturas-hoje h3')).includes(`Lembretes de hoje · ${d.lembretes.length}`), 'a régua lista os lembretes de hoje');
    await p.click(`#faturas-lista [data-a="faturas.lembrete"][data-id="${lembrete.id}"]`);
    c.ok(await comModal(n, 'Lembrete D+3 · Ponte Revisional'), '"Enviar" na linha abre o lembrete do dia');
    let msg = await modalTexto(n);
    c.ok(msg.includes('E-mail e WhatsApp') && msg.includes('não conectado') && msg.includes('Copie o texto e envie'), 'lembrete: diz que e-mail e WhatsApp não estão conectados e o que fazer à mão');
    c.ok(msg.includes('Alerta à coordenação'), 'lembrete D+3: lembra o alerta à coordenação');
    c.ok(msg.includes('Para: Ponte Revisional') && msg.includes(lembrete.contato.email), 'lembrete: os contatos financeiros da parceira');
    const assunto = await p.inputValue('#faturas-msg-assunto'), corpoMsg = await p.inputValue('#faturas-msg-texto');
    c.igual(assunto, `DEXSATA · ${lembrete.titulo} · em aberto desde ${br(lembrete.vencimento)}`, 'lembrete: assunto do e-mail pronto');
    c.ok(corpoMsg.startsWith('Olá, equipe financeira da Ponte Revisional!') && corpoMsg.includes(reais(lembrete.valor)) && corpoMsg.includes(`venceu em ${br(lembrete.vencimento)}`) && corpoMsg.endsWith('Equipe financeira DEXSATA'),
      'lembrete: texto pronto com a parceira, o valor e o vencimento');
    await p.click('[data-a="faturas.msg.copiar"]');
    c.ok(await avisou(n, 'Texto copiado'), '"Copiar texto" avisa que copiou');
    c.igual(await p.evaluate(() => navigator.clipboard.readText()), corpoMsg, '"Copiar texto" copia o texto do lembrete');
    await p.fill('#faturas-msg-texto', `${corpoMsg}\n\nPS: segue o extrato em anexo.`);
    await p.click('[data-a="faturas.msg.email"]');
    const mailto = await p.locator('[data-a="faturas.msg.email"]').getAttribute('href');
    const consulta = new URLSearchParams(mailto.slice(mailto.indexOf('?') + 1));
    c.ok(mailto.startsWith(`mailto:${lembrete.contato.email}?`), `"Abrir no e-mail" vai para o e-mail do financeiro (${mailto.slice(0, 60)}…)`);
    c.ok(consulta.get('subject') === assunto && consulta.get('body').endsWith('PS: segue o extrato em anexo.'), '"Abrir no e-mail" leva o assunto e o texto como está no campo (inclusive o que a pessoa mudou)');
    await p.click('[data-a="faturas.msg.whats"]');
    const whats = await p.locator('[data-a="faturas.msg.whats"]').getAttribute('href');
    c.ok(whats.startsWith('https://wa.me/?text=') && decodeURIComponent(whats.split('text=')[1]).includes('Ponte Revisional'), '"Abrir no WhatsApp" leva o texto (no exemplo, sem o número fictício)');
    const antesDaMarca = retrato(m);
    await p.click('[data-a="faturas.msg.enviado"]');
    c.ok(await esperar(n, () => !!document.querySelector('.dx-modal[role="alertdialog"]')), '"Marquei como enviado" pede confirmação');
    c.ok((await modalTexto(n)).includes('Confirma que o lembrete D+3 foi enviado'), 'a confirmação diz qual lembrete');
    await p.click('.dx-modal[role="alertdialog"] [data-dx-nao]');
    c.ok(await esperar(n, () => !document.querySelector('.dx-modal[role="alertdialog"]')), '"Cancelar" na confirmação volta ao lembrete');
    c.igual(retrato(m), antesDaMarca, 'sem confirmar, nada é gravado');
    await p.click('[data-a="faturas.msg.enviado"]');
    await p.click('.dx-modal[role="alertdialog"] [data-dx-sim]');
    c.ok(await avisou(n, 'Lembrete D+3 registrado como enviado'), 'confirmado: avisa que o lembrete ficou registrado');
    c.ok(await semModal(n), 'confirmado: o lembrete fecha');
    const regua = [].concat(m.f.negocios.get(lembrete.id)[dx('REGUA')] || []);
    c.ok(/^D\+3 · \d{4}-\d{2}-\d{2}T[\d:.]+Z · Setor financeiro$/.test(regua[regua.length - 1] || ''), `o campo REGUA da fatura recebe "D+3 · hora · quem marcou" (veio ${regua.join(' | ')})`);
    c.ok(!!m.db.get("SELECT id FROM auditoria WHERE acao = 'faturas.lembrete' AND alvo = ?", `fatura:${lembrete.id}`), 'a marca fica na auditoria');
    c.ok(await comTexto(n, linha(lembrete.id), 'Lembrete D+3 enviado hoje'), 'a linha passa a "Lembrete D+3 enviado hoje"');
    c.ok(await comTexto(n, '.faturas-hoje h3', `Lembretes de hoje · ${d.lembretes.length - 1}`), 'sai da lista de lembretes de hoje');

    // pela lista "Lembretes de hoje": o botão abre o lembrete; a ficha abre o detalhe (e o detalhe leva ao lembrete)
    // A ficha: a do D-3 quando ele está pendente (antes das 8h de Brasília); depois dessa hora, a do D0.
    const d0 = d.lembretes.find((l) => l.passo === 'D0'), ficha = d.lembretes.find((l) => l.passo === 'D-3') || d0;
    await p.click(`.faturas-hoje [data-a="faturas.lembrete"][data-id="${d0.id}"]`);
    c.ok(await comModal(n, 'Lembrete D0'), '"Enviar lembrete" na lista abre o lembrete D0');
    c.ok((await p.inputValue('#faturas-msg-texto')).includes(`Hoje (${br(d0.vencimento)}) vence`), 'lembrete D0: o texto diz que vence hoje');
    const semMarcar = retrato(m);
    await p.click('.dx-modal .dx-modal-x');
    c.ok(await semModal(n) && retrato(m) === semMarcar, 'fechar o lembrete sem marcar não grava nada');
    await p.click(`.faturas-hoje .dx-ficha[data-id="${ficha.id}"] .dx-ficha-t`);
    c.ok(await comModal(n, ficha.titulo), 'clicar na ficha da lista abre o detalhe da fatura');
    await p.click('.dx-modal [data-a="faturas.lembrete"]');
    c.ok(await comModal(n, `Lembrete ${ficha.passo}`) && await quantos(n, '.dx-modal') === 1, `"Enviar lembrete ${ficha.passo}" no detalhe troca o detalhe pelo lembrete`);
    c.ok((await p.inputValue('#faturas-msg-texto')).includes(ficha.passo === 'D-3' ? `Lembramos que a fatura "${ficha.titulo}"` : `Hoje (${br(ficha.vencimento)}) vence`),
      `lembrete ${ficha.passo}: o texto ${ficha.passo === 'D-3' ? 'lembra o vencimento' : 'diz que vence hoje'}`);
    await p.keyboard.press('Escape');
    await semModal(n);

    // com a tabela num filtro que deixa de fora as faturas do dia, a régua continua funcionando (a linha vem inteira no painel)
    await n.ir('#faturas?situacao=pagas');
    const doDia = (await painel(n, '?situacao=pagas')).lembretes[0];
    c.ok(!!doDia && await quantos(n, linha(doDia.id)) === 0, 'com o filtro "Pagas", a fatura do lembrete do dia não está na tabela');
    await p.click(`.faturas-hoje [data-a="faturas.lembrete"][data-id="${doDia.id}"]`);
    c.ok(await comModal(n, `Lembrete ${doDia.passo}`), 'com o filtro "Pagas", "Enviar lembrete" na régua abre o lembrete do dia (não é botão morto)');
    c.ok((await p.inputValue('#faturas-msg-texto')).includes(doDia.titulo), 'o lembrete aberto doDia da tabela traz o texto da fatura');
    await p.keyboard.press('Escape');
    await semModal(n);
    await p.click(`.faturas-hoje .dx-ficha[data-id="${doDia.id}"] .dx-ficha-t`);
    c.ok(await comModal(n, doDia.titulo) && (await modalTexto(n)).includes('Régua de cobrança'), 'com o filtro "Pagas", a ficha da régua abre o detalhe da fatura');
    await p.keyboard.press('Escape');
    await semModal(n);
    await n.ir('#faturas');

    // ----- registrar recebimento -----
    d = await painel(n);
    const aReceber = d.faturas.find((f) => f.grupo === 'vencidas' && f.tipo === 'orcamento');
    await p.click(linha(aReceber.id));
    await comModal(n, aReceber.titulo);
    await p.click('.dx-modal [data-a="faturas.receber"]');
    c.ok(await comModal(n, 'Registrar recebimento'), '"Registrar recebimento" abre o formulário');
    c.igual(await p.inputValue('.dx-modal input[name="pagoEm"]'), hoje, 'recebimento: a data vem com hoje');
    c.igual(await p.inputValue('.dx-modal input[name="valorPago"]'), reais(aReceber.valor).slice(3), 'recebimento: o valor vem com o da fatura');
    c.ok((await modalTexto(n)).includes('Sem o Asaas, o pagamento é conferido no extrato do banco'), 'recebimento: diz que o pagamento é conferido à mão');
    const comMulta = aReceber.valor + 30;
    await p.fill('.dx-modal input[name="valorPago"]', reais(comMulta).slice(3));
    await p.click('.dx-modal form.dx-pergunta button[type=submit]');
    c.ok(await avisou(n, 'Recebimento registrado'), 'recebimento registrado: aviso');
    c.ok(await semModal(n), 'recebimento registrado: o formulário e o detalhe fecham');
    const pago = m.f.negocios.get(aReceber.id);
    c.igual(pago.STAGE_ID, m.f.etapa('Faturas', 'Paga'), 'recebimento: a fatura vai para "Paga" no Bitrix24');
    c.ok(String(pago[dx('PAGOEM')]).startsWith(hoje) && Number(String(pago[dx('VLPAGO')]).split('|')[0]) === comMulta && Number(String(pago[dx('MULTA')]).split('|')[0]) === 30,
      'recebimento: data, valor pago e a multa (o que passou do valor) gravados');
    c.ok(await comTexto(n, linha(aReceber.id), `Paga ${hoje.slice(8, 10)}/${hoje.slice(5, 7)}`), 'a linha passa a "Paga dd/mm"');
    c.ok(await comTexto(n, PILULA('vencidas'), `Vencidas · ${d.indicadores.vencidas - 1}`), 'uma vencida a menos na pílula');

    // ----- cancelar (com motivo) -----
    const aCancelar = d.faturas.find((f) => f.grupo === 'a_vencer' && f.tipo === 'orcamento');
    await p.click(linha(aCancelar.id));
    await comModal(n, aCancelar.titulo);
    await p.click('.dx-modal [data-a="faturas.cancelar"]');
    c.ok(await comModal(n, 'Cancelar fatura'), '"Cancelar fatura" pede o motivo');
    const antesDoCancelamento = retrato(m);
    await p.fill('.dx-modal textarea[name="motivo"]', 'curto');
    await p.click('.dx-modal form.dx-pergunta button[type=submit]');
    c.ok(await esperar(n, () => { const e = document.querySelector('.dx-modal [data-campo="motivo"] .dx-erro'); return !!e && !e.hidden; }), 'motivo curto: o erro aparece no campo');
    c.igual(retrato(m), antesDoCancelamento, 'motivo curto: nada é gravado');
    await p.fill('.dx-modal textarea[name="motivo"]', 'A parceira recusou o orçamento por telefone.');
    await p.click('.dx-modal form.dx-pergunta button[type=submit]');
    c.ok(await avisou(n, 'Fatura cancelada'), 'cancelada: aviso');
    c.igual(m.f.negocios.get(aCancelar.id).STAGE_ID, m.f.etapa('Faturas', 'Cancelada'), 'cancelada: a fatura vai para "Cancelada" no Bitrix24');
    const motivo = m.db.get("SELECT detalhe FROM auditoria WHERE acao = 'faturas.cancelar' AND alvo = ?", `fatura:${aCancelar.id}`);
    c.ok(!!motivo && motivo.detalhe.includes('A parceira recusou o orçamento por telefone.'), 'cancelada: o motivo fica na auditoria');
    c.ok(await comTexto(n, PILULA('canceladas'), `Canceladas · ${d.indicadores.canceladas + 1}`), 'uma cancelada a mais na pílula');
    c.ok(await esperar(n, (s) => !document.querySelector(s), linha(aCancelar.id)), 'a cancelada sai da lista "Todas"');

    // ----- atualizar a situação das faturas pela data -----
    let antes = retrato(m);
    await p.click('[data-a="faturas.sincronizar"]');
    c.ok(await avisou(n, 'Todas as faturas já estavam na situação certa'), '"Atualizar situação das faturas" com tudo em dia: diz que nada mudou');
    c.igual(retrato(m), antes, 'com tudo em dia, nada é gravado');
    const emBreve = d.faturas.find((f) => f.situacao === 'vence_em_breve' && f.id !== d0.id);
    m.f.negocios.get(emBreve.id).STAGE_ID = m.f.etapa('Faturas', 'A vencer');          // etapa atrasada em relação ao dia
    await n.ir('#faturas');
    c.igual(await texto(n, '[data-a="faturas.sincronizar"]'), 'Atualizar situação das faturas (1)', 'o botão conta a fatura fora da etapa que a data pede');
    await p.click('[data-a="faturas.sincronizar"]');
    c.ok(await avisou(n, '1 fatura com a situação atualizada no Bitrix24'), '"Atualizar situação das faturas" avisa quantas mudaram');
    c.igual(m.f.negocios.get(emBreve.id).STAGE_ID, m.f.etapa('Faturas', 'Vence em breve'), 'a fatura volta para "Vence em breve" no Bitrix24');
    c.ok(await comTexto(n, '[data-a="faturas.sincronizar"]', 'Atualizar situação das faturas') && !(await texto(n, '[data-a="faturas.sincronizar"]')).includes('('), 'depois de atualizar, o botão fica sem contagem');

    // ----- gerar as faturas do mês (prévia, confirmação, idempotente) -----
    d = await painel(n);
    const comp = d.geracao.competencia, outra = d.opcoes.competencias.find((x) => x !== comp);
    const pv = await previa(n, comp), aGerar = pv.itens.filter((x) => x.situacao === 'gerar');
    await p.click('.faturas-topo [data-a="faturas.gerar"]');
    c.ok(await comModal(n, `Gerar faturas de ${mesPorExtenso(comp)}`), '"Gerar faturas" abre a prévia do mês');
    let ger = await modalTexto(n);
    c.ok(ger.includes('Asaas (boletos e cobrança)') && ger.includes('Sem o Asaas o boleto e o PIX não são emitidos') && ger.includes('aparece no Portal da parceira sem boleto'), 'prévia: diz que boleto e PIX não são emitidos e onde a fatura aparece');
    c.igual(await quantos(n, '.dx-modal input[name="empresas"]:checked'), aGerar.length, 'prévia: cada parceira a faturar vem marcada');
    for (const x of aGerar) {
      const rotulo = await texto(n, `.dx-modal label.dx-opcao:has(input[value="${x.empresaId}"])`);
      c.ok(rotulo.includes(x.empresa) && rotulo.includes(reais(x.valor)) && rotulo.includes(`vence em ${x.vence.slice(8, 10)}/${x.vence.slice(5, 7)}`) && (!x.ajustado || rotulo.includes('não é dia útil')), `prévia: ${x.empresa} com valor e vencimento${x.ajustado ? ' (ajustado para o dia útil)' : ''}`);
    }
    c.ok(ger.includes(`Com todas marcadas: ${aGerar.length} faturas · ${reais(aGerar.reduce((t, x) => t + x.valor, 0))}`), 'prévia: total das faturas marcadas');
    if (outra) {
      await p.click(`.dx-modal [data-a="faturas.gerar.mes"][data-id="${outra}"]`);
      c.ok(await comModal(n, `Gerar faturas de ${mesPorExtenso(outra)}`), 'a pílula do outro mês troca a prévia');
      const pvOutra = await previa(n, outra);
      ger = await modalTexto(n);
      if (!pvOutra.itens.some((x) => x.situacao === 'gerar')) c.ok(ger.includes('Nada a gerar') && ger.includes('já gerada') && ger.includes('fatura nº'), `${mesPorExtenso(outra)}: nada a gerar e as que já têm fatura, com o número`);
      await p.click(`.dx-modal [data-a="faturas.gerar.mes"][data-id="${comp}"]`);
      c.ok(await comModal(n, `Gerar faturas de ${mesPorExtenso(comp)}`), 'a pílula volta ao mês do botão');
    }
    antes = retrato(m);
    await p.click('.dx-modal [data-a="faturas.gerar.fechar"]');
    c.ok(await semModal(n) && retrato(m) === antes, '"Cancelar" fecha a prévia sem gravar');
    const fora = aGerar[aGerar.length - 1], primeiras = aGerar.slice(0, -1), noFunil = () => [...m.f.negocios.values()].filter((x) => x[dx('COMPET')] === comp && String(x.TITLE).startsWith('Pacote mensal · '));
    const jaNoFunil = noFunil().length;
    await p.click('.faturas-topo [data-a="faturas.gerar"]');
    await comModal(n, 'Gerar faturas');
    await p.uncheck(`.dx-modal input[name="empresas"][value="${fora.empresaId}"]`);
    await p.click('.dx-modal form[data-f="faturas.gerar.enviar"] button[type=submit]');
    c.ok(await avisou(n, `${primeiras.length} faturas geradas no CRM`), `gerar: avisa as ${primeiras.length} faturas geradas`);
    const geradas = noFunil().slice(jaNoFunil);
    c.igual(geradas.length, primeiras.length, 'gerar: uma fatura por parceira marcada no funil Faturas');
    c.ok(primeiras.every((x) => geradas.some((g) => Number(g.COMPANY_ID) === x.empresaId && Number(g.OPPORTUNITY) === x.valor && String(g[dx('VENCE')]).startsWith(x.vence) && g.TITLE === `Pacote mensal · ${mesPorExtenso(comp)}`)),
      'gerar: valor do pacote, vencimento da prévia e título do mês');
    c.ok(geradas.every((g) => !g[dx('BOLETO')] && !g[dx('PIX')] && !g[dx('ASAASCOB')]), 'gerar: nenhum boleto nem PIX inventado');
    c.ok(geradas.every((g) => String(g[dx('FATTIPO')]) === String(m.f.lista('FATTIPO', 'Pacote mensal'))), 'gerar: tipo "Pacote mensal"');
    c.ok(!!m.db.get("SELECT id FROM auditoria WHERE acao = 'faturas.gerar' AND alvo = ?", `competencia:${comp}`), 'gerar: fica na auditoria');
    c.ok(await comTexto(n, '.faturas-topo [data-a="faturas.gerar"]', `Gerar faturas de ${MESES[Number(comp.slice(5)) - 1]}`), 'com uma parceira de fora, o botão continua no mesmo mês');
    await p.click('.faturas-topo [data-a="faturas.gerar"]');
    await comModal(n, 'Gerar faturas');
    c.igual(await quantos(n, '.dx-modal input[name="empresas"]'), 1, 'de novo: só a parceira que ficou de fora pode ser gerada');
    c.ok((await modalTexto(n)).split('já gerada').length - 1 >= primeiras.length, 'de novo: as que já têm a fatura do mês aparecem como "já gerada"');
    await p.click('.dx-modal form[data-f="faturas.gerar.enviar"] button[type=submit]');
    c.ok(await avisou(n, '1 fatura gerada no CRM'), 'gerar a que faltava: avisa');
    c.igual(noFunil().length, jaNoFunil + aGerar.length, 'nenhuma fatura em dobro');
    d = await painel(n);
    c.ok(await comTexto(n, '.faturas-topo [data-a="faturas.gerar"]', `Gerar faturas de ${MESES[Number(d.geracao.competencia.slice(5)) - 1]}`) && d.geracao.pendentes === 0, 'mês completo: o botão não oferece de novo o que já foi gerado');
    await p.click('.faturas-topo [data-a="faturas.gerar"]');
    c.ok(await comModal(n, 'Gerar faturas') && (await modalTexto(n)).includes('Nada a gerar'), 'mês completo: a prévia diz "Nada a gerar"');
    await p.keyboard.press('Escape');
    await semModal(n);

    // ----- nova fatura avulsa -----
    await p.click('.faturas-topo [data-a="faturas.nova"]');
    c.ok(await comModal(n, 'Nova fatura'), '"Nova fatura" abre o formulário');
    c.ok((await modalTexto(n)).includes('Sem o Asaas a fatura é registrada no CRM'), 'nova fatura: diz que não há boleto');
    const vence = somaDias(hoje, 10);
    await p.fill('.dx-modal input[name="caso"]', 'SOL-2026-9999');
    await p.fill('.dx-modal input[name="titulo"]', 'Orçamento · teste do roteiro');
    await p.fill('.dx-modal input[name="valor"]', '500,00');
    await p.fill('.dx-modal input[name="vence"]', vence);
    antes = retrato(m);
    await p.click('.dx-modal form.dx-pergunta button[type=submit]');
    c.ok(await comTexto(n, '.dx-modal .dx-pergunta-e', 'nenhum caso com o número SOL-2026-9999'), 'nova fatura: caso que não existe é recusado, com o erro dentro do formulário');
    c.igual(retrato(m), antes, 'nova fatura recusada: nada é gravado');
    await p.check('.dx-modal input[name="tipo"][value="outras"]');
    await p.fill('.dx-modal input[name="caso"]', '');
    await p.selectOption('.dx-modal select[name="empresaId"]', String(ad.id));
    await p.fill('.dx-modal input[name="titulo"]', 'Consultoria avulsa · roteiro do navegador');
    await p.fill('.dx-modal input[name="valor"]', '1.234,56');
    await p.click('.dx-modal form.dx-pergunta button[type=submit]');
    c.ok(await avisou(n, 'Fatura lançada'), 'nova fatura: aviso');
    const nova = [...m.f.negocios.values()].find((x) => x.TITLE === 'Consultoria avulsa · roteiro do navegador');
    c.ok(!!nova && Number(nova.COMPANY_ID) === ad.id && Number(nova.OPPORTUNITY) === 1234.56 && String(nova[dx('VENCE')]).startsWith(vence) && !nova[dx('FATTIPO')] && nova.STAGE_ID === m.f.etapa('Faturas', 'A vencer'),
      'nova fatura: gravada no funil Faturas com a parceira, o valor, o vencimento, sem tipo (outras receitas) e "A vencer"');
    c.ok(await comTexto(n, '#faturas-lista', 'Consultoria avulsa · roteiro do navegador'), 'nova fatura: aparece na tabela');

    // ----- separação de valores e links para outras telas -----
    const sep = await texto(n, 'main#tela .faturas-sep');
    c.ok(['Faturas das parceiras pagam serviços do pacote e orçamentos.', 'Honorários dos clientes vêm do contrato direto com o escritório.', 'Parcelas de acordo trabalhista ficam em conta de terceiros até o repasse ao cliente.'].every((t) => sep.includes(t)), 'separação de valores: os três textos do layout');
    c.ok(sep.includes('Em conta de terceiros') && sep.includes(reais(d.separacao.terceiros.emConta)) && sep.includes(reais(d.separacao.honorarios)), 'separação de valores: honorários do escritório × valores de terceiros');
    c.igual(await p.locator('main#tela .faturas-sep a', { hasText: 'Acordos e repasses' }).getAttribute('href'), '#acordos', '"Acordos e repasses" leva a #acordos');
    const regTexto = await texto(n, 'main#tela .dx-tempo.regua');
    c.ok(['Lembrete por e-mail e no portal', 'Aviso de vencimento + link do boleto/Pix', 'Alerta à coordenação para cobrança', 'Sugestão de suspensão de acesso (aprovação manual)'].every((t) => regTexto.includes(t)) && ['D-3', 'D0', 'D+3', 'D+10'].every((t) => regTexto.includes(t)), 'régua de cobrança: os quatro passos do layout');
    await imagem(n, 'faturas-904-1500.png');
    c.ok(await semTransbordo(n), 'a 1500 px nada transborda para o lado');
    await n.largura(1070);
    c.ok(await semTransbordo(n), 'a 1070 px nada transborda para o lado (a tabela rola dentro do cartão)');
    await imagem(n, 'faturas-904-1070.png');
    await n.largura(820 + 64);
    c.ok(await semTransbordo(n), 'com a área da tela estreita (cerca de 820 px), nada transborda');
    await n.largura(820);
    c.ok(await semTransbordo(n), 'com a janela de 820 px, nada transborda');
    await n.largura(1600);
    c.ok(await semTransbordo(n), 'com a janela de 1600 px, nada transborda');
    await n.largura(1500);
    await p.click('.faturas-topo a.dx-bt[href="#dre"]');
    c.ok(await esperar(n, () => location.hash === '#dre'), '"Receitas e despesas" abre a tela #dre');
    await n.ir('#faturas');
    const problemas = await n.problemas([/status of 400/]);          // a nova fatura com caso que não existe, recusada de propósito
    c.ok(!problemas.length, `financeiro: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

async function coordenacao() {
  const n = await comExemplo({ persona: 903, rota: '#faturas' });
  try {
    const p = n.pagina, m = n.exemplo, d = await painel(n);
    c.igual(d.pode.editar, false, 'coordenação administrativa: só leitura');
    c.ok((await texto(n, 'main#tela .dx-cab')).includes('Somente leitura'), 'coordenação: a tela diz "Somente leitura"');
    for (const acao of ['faturas.gerar', 'faturas.nova', 'faturas.sincronizar', 'faturas.lembrete', 'faturas.receber', 'faturas.cancelar']) c.igual(await quantos(n, `[data-a="${acao}"]`), 0, `coordenação: sem o botão ${acao}`);
    c.igual(await quantos(n, 'main#tela a[href="#dre"]'), 0, 'coordenação: sem "Receitas e despesas" (não tem o módulo)');
    c.igual(await quantos(n, LINHAS), d.indicadores.emitidas, 'coordenação: vê todas as faturas');
    c.ok((await texto(n, '#faturas-lista')).includes('a enviar hoje'), 'coordenação: vê os lembretes do dia, sem o botão de enviar');
    const vencida = d.faturas.find((f) => f.grupo === 'vencidas');
    await p.click(linha(vencida.id));
    c.ok(await comModal(n, vencida.titulo), 'coordenação: abre o detalhe da fatura');
    c.ok((await modalTexto(n)).includes('Somente leitura: o recebimento, o cancelamento e os lembretes ficam com a diretoria e o financeiro.'), 'coordenação: o detalhe explica quem faz as ações');
    await p.keyboard.press('Escape');
    await semModal(n);
    await p.click(PILULA('vencidas'));
    c.ok(await comQuantos(n, LINHAS, d.indicadores.vencidas), 'coordenação: filtra por situação');
    const csv = await n.baixar(() => p.click('[data-a="faturas.exportar"]'));
    c.igual(lerCsv(csv.bytes).length - 1, d.indicadores.vencidas, 'coordenação: exporta a lista que vê');
    c.igual(await p.locator('main#tela .faturas-sep a').getAttribute('href'), '#acordos', 'coordenação: link "Acordos e repasses"');
    const antes = retrato(m), lembrete = d.faturas.find((f) => f.regua && f.regua.devido);
    const status = await p.evaluate((x) => window.DX.api('/api/faturas/lembrete', x).then(() => 200, (e) => e.status), { id: lembrete.id, passo: lembrete.regua.devido });
    c.igual(status, 403, 'coordenação: o servidor recusa marcar lembrete (403)');
    c.igual(retrato(m), antes, 'coordenação: a recusa não grava nada');
    await imagem(n, 'faturas-903-1500.png');
    const problemas = await n.problemas([/403/]);
    c.ok(!problemas.length, `coordenação: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

async function diretoria() {
  const n = await comExemplo({ persona: 901, rota: '#faturas', largura: 1070 });
  try {
    const d = await painel(n);
    c.igual(d.pode.editar, true, 'diretoria: pode tudo');
    c.ok(await quantos(n, '.faturas-topo a[href="#dre"]') === 1 && await quantos(n, '.faturas-topo [data-a="faturas.gerar"]') === 1 && await quantos(n, '.faturas-topo [data-a="faturas.nova"]') === 1, 'diretoria: "Receitas e despesas", "Gerar faturas" e "Nova fatura"');
    c.ok(await quantos(n, '[data-a="faturas.sincronizar"]') === 1 && await quantos(n, '#faturas-lista tbody [data-a="faturas.lembrete"]') >= 1, 'diretoria: "Atualizar situação das faturas" e os lembretes do dia');
    c.ok(await semTransbordo(n), 'diretoria a 1070 px: nada transborda');
    await imagem(n, 'faturas-901-1070.png');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `diretoria: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

// A falha provocada de propósito não suja a saída do roteiro (o servidor a registra no console).
async function calado(fazer) {
  const original = console.error;
  console.error = () => {};
  try { return await fazer(); } finally { console.error = original; }
}

// O CRM do cliente hoje: Bitrix24 sem nenhuma fatura e parceiras sem pacote cadastrado.
async function semExemplo() {
  const n = await abrir({ real: true, usuario: 904, rota: '#faturas', modulos: MODULOS });
  try {
    const p = n.pagina;
    await segurarLinksExternos(p);
    let tela = await naTela(n);
    c.ok(!/undefined|NaN|null|\[object/.test(tela), 'vazio: nenhum "undefined", "NaN" ou "null" na tela');
    c.ok(tela.includes('Nenhuma fatura lançada ainda') && tela.includes('Gerar faturas') && tela.includes('funil Faturas do Bitrix24'), 'vazio: a tabela explica o que aparece ali e o que faz aparecer');
    c.igual((await p.locator('main#tela .dx-kpis .dx-kpi-v').allInnerTexts()), ['0', '0', '0', '0'], 'vazio: indicadores zerados');
    c.ok(tela.includes('Quando houver fatura em aberto, o lembrete de cada dia aparece aqui.'), 'vazio: a régua explica onde aparecem os lembretes');
    c.ok(tela.includes('E-mail e WhatsApp') && tela.includes('não conectado'), 'vazio: a régua diz que e-mail e WhatsApp não estão conectados');
    c.ok(tela.includes('Em conta de terceiros') && tela.includes('R$ 0,00'), 'vazio: separação de valores zerada, sem erro');
    c.ok(await p.locator('[data-a="faturas.exportar"]').isDisabled(), 'vazio: "Exportar" desligado sem faturas');
    await p.click('.faturas-topo [data-a="faturas.gerar"]');
    c.ok(await comModal(n, 'Gerar faturas'), 'vazio: "Gerar faturas" abre a prévia');
    let ger = await modalTexto(n);
    c.ok(ger.includes('Nada a gerar') && ger.includes('cadastro incompleto') && ger.includes('sem valor do pacote mensal ou sem dia de vencimento'), 'vazio: parceira sem pacote fica de fora, e a prévia diz por quê');
    await p.keyboard.press('Escape');
    await semModal(n);
    c.ok(await semTransbordo(n), 'vazio a 1500 px: nada transborda');
    await imagem(n, 'faturas-real-904-1500.png');

    // uma parceira com o pacote cadastrado: a geração cria a fatura de verdade (no Bitrix24 de mentira)
    const nome = 'Parceira do Roteiro Ltda.';
    const id = n.f.empresa({ nome, cnpj: '99888777000166', codigo: 'PX', pacote: 3150, diaVenc: 28, finEmail: 'financeiro@roteiro.example', finWhats: '(51) 99999-0002' });
    await n.ir('#faturas');
    const d = await painel(n), comp = d.geracao.competencia, pv = (await previa(n, comp)).itens.find((x) => x.empresaId === id);
    c.ok(d.geracao.pendentes === 1 && pv && pv.situacao === 'gerar', `com o pacote cadastrado, o botão oferece ${mesPorExtenso(comp)}`);
    await p.click('.faturas-topo [data-a="faturas.gerar"]');
    await comModal(n, `Gerar faturas de ${mesPorExtenso(comp)}`);
    ger = await modalTexto(n);
    c.ok(ger.includes(nome) && ger.includes(reais(3150)), 'a prévia mostra a parceira com o valor do pacote');
    await p.click('.dx-modal form[data-f="faturas.gerar.enviar"] button[type=submit]');
    c.ok(await avisou(n, '1 fatura gerada no CRM'), 'gerar (modo real): avisa');
    const criada = [...n.f.negocios.values()].find((x) => Number(x.COMPANY_ID) === id);
    c.ok(!!criada && Number(criada.OPPORTUNITY) === 3150 && criada[dx('COMPET')] === comp && String(criada[dx('VENCE')]).startsWith(pv.vence), 'gerar (modo real): a fatura vai para o funil Faturas com valor, competência e vencimento');
    c.ok(await comQuantos(n, LINHAS, 1), 'a fatura gerada aparece na tabela');
    await p.click(`${LINHAS}`);
    await comModal(n, `Pacote mensal · ${mesPorExtenso(comp)}`);
    const det = await modalTexto(n);
    c.ok(det.includes('Esta fatura não tem boleto nem PIX'), 'detalhe (modo real): sem boleto, com o Asaas não conectado');
    c.igual(await p.locator('.dx-modal a[href^="mailto:"]').getAttribute('href'), 'mailto:financeiro@roteiro.example', 'detalhe (modo real): e-mail do financeiro em mailto:');
    c.igual(await p.locator('.dx-modal a[href^="https://wa.me/"]').getAttribute('href'), 'https://wa.me/5551999990002', 'detalhe (modo real): WhatsApp do financeiro em wa.me, com o 55');
    await p.click('.dx-modal [data-a="faturas.receber"]');
    await comModal(n, 'Registrar recebimento');
    await p.click('.dx-modal form.dx-pergunta button[type=submit]');
    c.ok(await avisou(n, 'Recebimento registrado'), 'recebimento (modo real): aviso');
    c.igual(n.f.negocios.get(Number(criada.ID)).STAGE_ID, n.f.etapa('Faturas', 'Paga'), 'recebimento (modo real): "Paga" no Bitrix24');
    c.ok(await comTexto(n, 'main#tela .dx-kpis', 'Pagas'), 'os indicadores acompanham');
    c.igual((await p.locator('main#tela .dx-kpis .dx-kpi-v').allInnerTexts()).slice(0, 2), ['1', '1'], 'uma emitida, uma paga');

    // fatura de cliente direto (outras receitas, sem parceira): não vai para o Portal do Parceiro, e a tela não promete que vai
    await p.click('.faturas-topo [data-a="faturas.nova"]');
    await comModal(n, 'Nova fatura');
    await p.check('.dx-modal input[name="tipo"][value="outras"]');
    await p.fill('.dx-modal input[name="titulo"]', 'Consulta avulsa · cliente direto');
    await p.fill('.dx-modal input[name="valor"]', '480,00');
    await p.fill('.dx-modal input[name="vence"]', somaDias(d.hoje, 5));
    await p.click('.dx-modal form.dx-pergunta button[type=submit]');
    c.ok(await avisou(n, 'Fatura lançada'), 'cliente direto: fatura lançada');
    const direta = [...n.f.negocios.values()].find((x) => x.TITLE === 'Consulta avulsa · cliente direto');
    c.ok(!!direta && !Number(direta.COMPANY_ID) && Number(direta.OPPORTUNITY) === 480, 'cliente direto: gravada sem empresa (o Portal do Parceiro lista só as faturas da empresa)');
    c.ok(!!direta && await comQuantos(n, linha(direta.ID), 1) && (await texto(n, linha(direta.ID))).includes('Cliente direto'), 'cliente direto: na tabela, "Cliente direto" no lugar da empresa');
    if (direta) {
      await p.click(linha(direta.ID));
      await comModal(n, 'Consulta avulsa · cliente direto');
      const detDireta = await modalTexto(n);
      c.ok(detDireta.includes('cliente direto: não aparece no Portal do Parceiro') && !detDireta.includes('Portal da parceira'), 'cliente direto: o detalhe não promete o Portal da parceira');
      c.ok(detDireta.includes('Financeiro do cliente') && detDireta.includes('sem e-mail no cadastro'), 'cliente direto: sem caso, não há contato a mostrar, e a tela diz isso');
      await p.keyboard.press('Escape');
      await semModal(n);
    }

    // recebida a menor: a tela mostra o que falta e pede a escolha; o restante vira outra fatura; desfazer junta de novo
    if (direta) {
      const dId = Number(direta.ID), aberta = n.f.etapa('Faturas', 'A vencer');
      const aMenor = async (valor) => {
        await p.click(linha(dId));
        await comModal(n, 'Consulta avulsa');
        await p.click('.dx-modal [data-a="faturas.receber"]');
        await comModal(n, 'Registrar recebimento');
        await p.fill('.dx-modal input[name="valorPago"]', valor);
        await p.click('.dx-modal form.dx-pergunta button[type=submit]');
        return comModal(n, 'Recebido a menos');
      };
      c.ok(await aMenor('300,00'), 'a menor: a tela pergunta o que fazer com o restante');
      c.ok((await modalTexto(n)).replace(/\u00a0/g, ' ').includes('Falta R$ 180,00'), 'a menor: o valor que falta aparece');
      c.igual(n.f.negocios.get(dId).STAGE_ID, aberta, 'a menor: nada gravado antes da escolha');
      await imagem(n, 'faturas-a-menor.png');
      await p.check('.dx-modal input[name="restante"][value="nova"]');
      await p.fill('.dx-modal input[name="venceRestante"]', somaDias(d.hoje, 20));
      await p.click('.dx-modal form.dx-pergunta button[type=submit]');
      c.ok(await avisou(n, 'o restante virou uma nova fatura'), 'a menor: aviso da fatura nova');
      const restantes = () => [...n.f.negocios.values()].filter((x) => String(x.TITLE).startsWith('Restante'));
      c.igual(restantes().map((x) => Number(x.OPPORTUNITY)), [180], 'a menor: uma fatura nova, com o que faltava');
      await n.ir('#faturas');
      await p.click(linha(dId));
      await comModal(n, 'Consulta avulsa');
      await p.click('.dx-modal [data-a="faturas.desfazer"]');
      await comModal(n, 'Desfazer recebimento');
      await p.fill('.dx-modal textarea[name="motivo"]', 'Registrado na fatura errada.');
      await p.click('.dx-modal form.dx-pergunta button[type=submit]');
      c.ok(await avisou(n, 'Recebimento desfeito'), 'desfazer: aviso');
      c.igual([n.f.negocios.get(dId).STAGE_ID, Number(n.f.negocios.get(dId).OPPORTUNITY), restantes()[0].STAGE_ID], [aberta, 480, n.f.etapa('Faturas', 'Cancelada')], 'desfazer: volta a "A vencer" com o valor inteiro, e a do restante é cancelada');
    }

    // orçamento aprovado sem fatura: o cartão aparece, e o botão abre "Nova fatura" preenchida; nada é gerado sozinho
    c.igual(await quantos(n, '#faturas-orcamentos'), 0, 'sem orçamento a faturar, o cartão não aparece');
    const casoOrc = n.f.novo('Indicações', 'Protocolada · processo ativo', { TITLE: 'Teste', COMPANY_ID: id, CONTACT_ID: n.f.contato({ nome: 'Olga M. Pires' }), NUMERO: 'SOL-2026-0900', ORCSIT: 'Aprovado', ORCVALOR: 2750.5 });
    const quantas = n.f.negocios.size;
    await n.ir('#faturas');
    const cartaoOrc = (await texto(n, '#faturas-orcamentos')).replace(/\u00a0/g, ' ');
    c.ok(cartaoOrc.includes('Orçamentos aprovados sem fatura · 1') && cartaoOrc.includes('SOL-2026-0900') && cartaoOrc.includes('R$ 2.750,50'), `orçamentos sem fatura: o cartão mostra caso e valor (veio "${cartaoOrc.slice(0, 160)}")`);
    c.igual(n.f.negocios.size, quantas, 'orçamentos sem fatura: nada é gerado sozinho');
    await imagem(n, 'faturas-orcamentos.png');
    await p.click('#faturas-orcamentos [data-a="faturas.nova"]');
    await comModal(n, 'Nova fatura');
    c.igual([await p.inputValue('.dx-modal [name="caso"]'), Number(await p.inputValue('.dx-modal [name="empresaId"]')), await p.inputValue('.dx-modal input[name="valor"]')], ['SOL-2026-0900', id, '2.750,50'], '"Nova fatura" abre com caso, parceira e valor');
    await p.fill('.dx-modal input[name="vence"]', somaDias(d.hoje, 9));
    await p.click('.dx-modal form.dx-pergunta button[type=submit]');
    c.ok(await avisou(n, 'Fatura lançada'), 'orçamento: fatura lançada');
    c.igual([...n.f.negocios.values()].filter((x) => Number(x[dx('CASO')]) === casoOrc).map((x) => Number(x.OPPORTUNITY)), [2750.5], 'orçamento: uma fatura ligada ao caso, com o valor aprovado');
    c.ok(await esperar(n, () => !document.querySelector('#faturas-orcamentos')), 'orçamento faturado: o cartão some');

    // D+10: vencida há 12 dias, com D-3, D0 e D+3 já enviados. O texto avisa da suspensão; a tela diz que ela não sai do CRM.
    await p.context().route(/^https:\/\/wa\.me\//, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<title>externo</title>' }));
    const d10 = n.f.novo('Faturas', 'Vencida', {
      TITLE: 'Consultoria · excedente do roteiro', COMPANY_ID: id, OPPORTUNITY: 900, CURRENCY_ID: 'BRL',
      COMPET: d.hoje.slice(0, 7), VENCE: somaDias(d.hoje, -12), REGUA: ['D-3', 'D0', 'D+3'],
    });
    await n.ir('#faturas');
    await p.click(`${linha(d10)} [data-a="faturas.lembrete"]`);
    c.ok(await comModal(n, 'Lembrete D+10 · Parceira do Roteiro'), 'D+10: "Enviar" abre o lembrete da vez');
    const msg10 = await modalTexto(n);
    c.ok(msg10.includes('ainda não pode ser feita pelo CRM') && msg10.includes('Este lembrete não suspende nada'), 'D+10: a suspensão sugerida é manual, e a tela diz que o CRM não a faz');
    c.ok((await p.inputValue('#faturas-msg-texto')).includes('o acesso ao Portal do Parceiro pode ser suspenso'), 'D+10: o texto pronto avisa a parceira');
    await p.click('.dx-modal [data-a="faturas.msg.whats"]');
    c.ok(String(await p.locator('.dx-modal [data-a="faturas.msg.whats"]').getAttribute('href')).startsWith('https://wa.me/5551999990002?text='), 'D+10 (modo real): o WhatsApp abre com o número do financeiro e o texto');
    await p.keyboard.press('Escape');
    await semModal(n);
    await n.largura(1070);
    c.ok(await semTransbordo(n), 'modo real a 1070 px: nada transborda');
    await n.largura(1500);

    // o Bitrix24 fora do ar ao abrir a tela: erro claro e "Tentar de novo"
    n.f.falhar('crm.deal.list', 1);
    await calado(() => n.ir('#faturas'));
    tela = await naTela(n);
    c.ok(tela.includes('O Bitrix24 não respondeu') && tela.includes('Tentar de novo'), `Bitrix24 fora do ar: a tela diz o que houve e oferece "Tentar de novo" (veio: ${tela.replace(/\n+/g, ' / ').slice(0, 160)})`);
    await p.click('main#tela .dx-erro-cx button');
    c.ok(await esperar(n, () => !!document.querySelector('#faturas-lista') && document.body.dataset.pronto === '1'), 'Bitrix24 de volta: "Tentar de novo" abre a tela');
    const problemas = await n.problemas([/502|409/]);
    c.ok(!problemas.length, `modo real: sem erro de JavaScript nem violação de CSP além da falha provocada: ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

// O e-mail do financeiro vai para links mailto:. O que não é endereço comum ("?bcc=" escondido no cadastro do Bitrix24) não chega
// à tela, e o endereço que chega entra codificado (o "+" não vira espaço nem separa nada).
async function emailsDoCadastro() {
  const ids = {};
  const n = await abrir({
    real: true, usuario: 904, rota: '#faturas', modulos: MODULOS,
    antes: async (pagina, t) => {
      const hoje = new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10);
      const fatura = (empresa, titulo) => t.f.novo('Faturas', 'Vencida', { TITLE: titulo, COMPANY_ID: empresa, OPPORTUNITY: 900, CURRENCY_ID: 'BRL', FATTIPO: 'Pacote mensal', COMPET: hoje.slice(0, 7), VENCE: somaDias(hoje, -4) });
      ids.oculta = fatura(t.f.empresa({ nome: 'Parceira Oculta Ltda.', cnpj: '99888777000166', codigo: 'PO', finEmail: 'financeiro@oculta.example?bcc=espiao%40fora.example&x=', finWhats: '(51) 99999-0003' }), 'Pacote mensal · Oculta');
      ids.mais = fatura(t.f.empresa({ nome: 'Parceira Mais Ltda.', cnpj: '11444777000161', codigo: 'PM', finEmail: 'Fin.Mais+cobranca@mais.example', finWhats: '(51) 99999-0004' }), 'Pacote mensal · Mais');
    },
  });
  try {
    const p = n.pagina;
    await segurarLinksExternos(p);
    await p.click(linha(ids.oculta));
    await comModal(n, 'Pacote mensal · Oculta');
    c.ok((await modalTexto(n)).includes('sem e-mail no cadastro') && await p.locator('.dx-modal a[href^="mailto:"]').count() === 0, 'e-mail com "?bcc=" escondido no cadastro: o detalhe diz "sem e-mail no cadastro", sem link');
    await p.keyboard.press('Escape');
    await semModal(n);
    await p.click(`${linha(ids.oculta)} [data-a="faturas.lembrete"]`);
    await comModal(n, 'Lembrete');
    c.igual(await p.locator('.dx-modal [data-a="faturas.msg.email"]').getAttribute('href'), 'mailto:', 'e-mail com "?bcc=" escondido: "Abrir no e-mail" sai sem destinatário');
    await p.keyboard.press('Escape');
    await semModal(n);
    await p.click(linha(ids.mais));
    await comModal(n, 'Pacote mensal · Mais');
    c.igual(await p.locator('.dx-modal a[href^="mailto:"]').getAttribute('href'), 'mailto:Fin.Mais%2Bcobranca@mais.example', 'e-mail com "+": o detalhe leva o endereço codificado');
    await p.keyboard.press('Escape');
    await semModal(n);
    await p.click(`${linha(ids.mais)} [data-a="faturas.lembrete"]`);
    await comModal(n, 'Lembrete');
    c.igual(await p.locator('.dx-modal [data-a="faturas.msg.email"]').getAttribute('href'), 'mailto:Fin.Mais%2Bcobranca@mais.example', 'e-mail com "+": "Abrir no e-mail" já nasce com o endereço codificado');
    await p.click('.dx-modal [data-a="faturas.msg.email"]');
    const u = new URL(await p.locator('.dx-modal [data-a="faturas.msg.email"]').getAttribute('href'));
    c.ok(u.pathname === 'Fin.Mais%2Bcobranca@mais.example' && [...u.searchParams.keys()].join(',') === 'subject,body', `e-mail com "+": no clique, só o endereço, o assunto e o texto (veio ${u.pathname}?${[...u.searchParams.keys()].join('&')})`);
    await p.keyboard.press('Escape');
    await semModal(n);
    const problemas = await n.problemas();
    c.ok(!problemas.length, `e-mail do cadastro: sem erro de JavaScript nem violação de CSP ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

// Dado hostil gravado no Bitrix24 (nome da parceira e do cliente, título da fatura e do caso, quem marcou o lembrete): sai como
// texto em cada lugar da tela, nenhum diálogo dispara e nenhum elemento nasce dele.
async function dadoHostil() {
  const XSS = '<img src=x onerror=alert(1)>', XSS2 = '"><script>alert(1)</script>', ids = {}, dialogos = [];
  const n = await abrir({
    real: true, usuario: 904, rota: '#faturas', modulos: MODULOS,
    antes: async (pagina, t) => {
      pagina.on('dialog', (dlg) => { dialogos.push(dlg.message()); dlg.dismiss().catch(() => {}); });
      const hoje = new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10), vence = somaDias(hoje, -4);
      const emp = t.f.empresa({ nome: `Parceira ${XSS}`, cnpj: '99888777000166', codigo: 'PH', pacote: 1000, diaVenc: 28, finEmail: 'financeiro@hostil.example', finWhats: '(51) 99999-0005' });
      const cliente = t.f.contato({ nome: `Cliente ${XSS2}`, telefone: '51988887777', email: 'cliente@hostil.example' });
      const caso = t.f.novo('Indicações', 'Aprovada · em elaboração', { TITLE: `Caso ${XSS}`, CONTACT_ID: cliente, NUMERO: 'SOL-2026-0777' });
      ids.parceira = t.f.novo('Faturas', 'Vencida', { TITLE: `Pacote ${XSS2}`, COMPANY_ID: emp, OPPORTUNITY: 900, CURRENCY_ID: 'BRL', FATTIPO: 'Pacote mensal', COMPET: vence.slice(0, 7), VENCE: vence,
        REGUA: [`D-3 · ${somaDias(vence, -3)}T11:00:00.000Z · ${XSS}`, `D0 · ${vence}T11:00:00.000Z · ${XSS2}`] });
      ids.cliente = t.f.novo('Faturas', 'Vencida', { TITLE: `Orçamento ${XSS}`, OPPORTUNITY: 500, CURRENCY_ID: 'BRL', FATTIPO: 'Orçamento', CASO: caso, COMPET: vence.slice(0, 7), VENCE: vence });
    },
  });
  try {
    const p = n.pagina;
    await segurarLinksExternos(p);
    const criados = () => p.evaluate(() => document.querySelectorAll('img[src="x"], img[src$="/x"], #tela script, .dx-modal script').length);
    const tela = await naTela(n);
    c.ok(tela.includes(`Parceira ${XSS}`) && tela.includes(`Pacote ${XSS2}`) && tela.includes(`Orçamento ${XSS}`) && tela.includes(`Cliente ${XSS2}`), 'dado hostil: nome da parceira, do cliente e título da fatura aparecem como texto na tabela e na régua');
    await p.click(linha(ids.parceira));
    await comModal(n, `Pacote ${XSS2}`);
    const det = await modalTexto(n);
    c.ok(det.includes(`Parceira ${XSS}`) && det.includes(XSS) && det.includes(XSS2), 'dado hostil: o detalhe mostra a parceira e quem marcou cada lembrete como texto');
    c.igual(await criados(), 0, 'dado hostil: nenhum <img> nem <script> nasce do dado (detalhe)');
    await p.click('.dx-modal [data-a="faturas.lembrete"]');
    await comModal(n, 'Lembrete D+3');
    c.ok((await p.inputValue('#faturas-msg-texto')).includes(`Pacote ${XSS2}`) && (await modalTexto(n)).includes(`Para: Parceira ${XSS}`), 'dado hostil: o lembrete leva o texto como está, sem virar HTML');
    c.igual(await criados(), 0, 'dado hostil: nenhum <img> nem <script> nasce do dado (lembrete)');
    await p.keyboard.press('Escape');
    await semModal(n);
    await p.click(linha(ids.cliente));
    await comModal(n, `Orçamento ${XSS}`);
    c.ok((await modalTexto(n)).includes(`Cliente ${XSS2}`) && (await modalTexto(n)).includes('SOL-2026-0777'), 'dado hostil: cliente direto e número do caso como texto no detalhe');
    await p.keyboard.press('Escape');
    await semModal(n);
    const csv = lerCsv((await n.baixar(() => p.click('[data-a="faturas.exportar"]'))).bytes);
    c.ok(csv.some((l) => l.includes(`Parceira ${XSS}`)) && csv.some((l) => l.includes(`Pacote ${XSS2}`)), 'dado hostil: o CSV leva o texto como está');
    c.igual(await criados(), 0, 'dado hostil: nenhum <img> nem <script> na tela inteira');
    c.igual(dialogos, [], 'dado hostil: nenhum diálogo disparou');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `dado hostil: sem erro de JavaScript nem violação de CSP ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

// Mais de 3.000 faturas encerradas no Bitrix24: a tela avisa que conta as mais recentes, e a vencida antiga continua na régua.
async function muitasEncerradas() {
  const ids = {};
  const n = await abrir({
    real: true, usuario: 904, rota: '#faturas', modulos: MODULOS,
    antes: async (pagina, t) => {
      const hoje = new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10);
      ids.antiga = t.f.novo('Faturas', 'Vencida', { TITLE: 'Pacote mensal · o mais antigo em aberto', COMPANY_ID: t.empresas[Object.keys(t.empresas)[0]], OPPORTUNITY: 900, CURRENCY_ID: 'BRL', FATTIPO: 'Pacote mensal', COMPET: hoje.slice(0, 7), VENCE: somaDias(hoje, -12), REGUA: ['D-3', 'D0', 'D+3'] });
      for (let i = 0; i < 3001; i++) t.f.novo('Faturas', 'Paga', { TITLE: `Histórico ${i}`, OPPORTUNITY: 100, CURRENCY_ID: 'BRL', FATTIPO: 'Pacote mensal', COMPET: '2025-01', VENCE: '2025-01-10', PAGOEM: '2025-01-10', VLPAGO: 100 });
    },
  });
  try {
    const nota = await texto(n, '#faturas-lista .dx-nota');
    c.ok(nota.includes('Há mais de 3.000 faturas pagas e canceladas') && nota.includes('3.000 mais recentes'), `muitas encerradas: a tela avisa o corte (veio "${nota.slice(0, 120)}")`);
    c.ok(await quantos(n, linha(ids.antiga)) === 1 && (await texto(n, linha(ids.antiga))).includes('D+10 a enviar hoje'), 'muitas encerradas: a vencida mais antiga continua na tabela, com o lembrete do dia');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `muitas encerradas: sem erro de JavaScript nem violação de CSP ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

(async () => {
  for (const [nome, parte] of [['financeiro', financeiro], ['coordenação', coordenacao], ['diretoria', diretoria], ['sem exemplo', semExemplo], ['e-mails do cadastro', emailsDoCadastro],
    ['dado hostil', dadoHostil], ['muitas encerradas', muitasEncerradas]]) {
    try { await parte(); } catch (e) { c.ok(false, `${nome}: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  }
  // Auditoria do front: no celular (390 × 844) a tela não pode rolar de lado (etiqueta, botão ou grade que passava da borda).
  try {
    const cel = await abrir({ persona: 904, rota: '#faturas', modulos: MODULOS, largura: 390, altura: 844 });
    try {
      c.igual(await cel.rolagemDeLado(['#faturas']), [], 'celular 390 × 844: nenhuma rota da tela rola de lado');
      c.ok(cel.semErros(), 'celular 390 × 844: sem erro de JavaScript: ' + cel.erros.join(' | '));
    } finally { await cel.fechar(); }
  } catch (e) { c.ok(false, `celular: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  c.fim();
})();
