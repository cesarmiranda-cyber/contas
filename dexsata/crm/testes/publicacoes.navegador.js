'use strict';
// Roteiro de navegador do módulo "publicacoes": #publicacoes (Publicações e distribuição, página 14 do layout).
// Modo de exemplo como o coordenador técnico (902) e a diretoria (901); a advogada (905) não entra; e o CRM sem dados de
// exemplo (Bitrix24 de mentira): vazio e depois com uma publicação registrada à mão e distribuída. Cada botão, pílula,
// formulário, download e link da tela é exercitado, e o que a tela grava é conferido no Bitrix24 de mentira e no banco.
//   node crm/testes/publicacoes.navegador.js        PUBLICACOES_IMAGENS=/pasta guarda imagens das telas
const path = require('node:path');
const { abrir, conferidor } = require('./navegador');
const Demo = require('../demo');
const ETAPAS = require('../../bitrix/etapas.json');

const MODULOS = ['publicacoes'];
const IMAGENS = process.env.PUBLICACOES_IMAGENS || '';
const c = conferidor();
const PUB = 'Publicações', IND = 'Indicações';

const esperar = (n, fn, arg, ms = 10000) => n.pagina.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const avisou = (n, trecho) => esperar(n, (t) => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => a.textContent.includes(t)), trecho);
const comTexto = (n, seletor, trecho) => esperar(n, ([s, t]) => Array.from(document.querySelectorAll(s)).some((e) => e.innerText.includes(t)), [seletor, trecho]);
const comQuantos = (n, seletor, q) => esperar(n, ([s, k]) => document.querySelectorAll(s).length === k, [seletor, q]);
const comModal = (n, titulo) => esperar(n, (t) => Array.from(document.querySelectorAll('.dx-modal h2')).some((h) => h.textContent.includes(t)), titulo);
const semModal = (n) => esperar(n, () => !document.querySelector('.dx-modal'));
const texto = (n, seletor) => n.pagina.locator(seletor).first().innerText().catch(() => '');
const quantos = (n, seletor) => n.pagina.locator(seletor).count();
const semTransbordo = (n) => n.pagina.evaluate(() => { const t = document.getElementById('tela'); return t.scrollWidth <= t.clientWidth + 1; });
// Botão que passa da borda do próprio cartão não aparece no scrollWidth da tela: confere um a um.
const foraDoCartao = (n) => n.pagina.evaluate(() => [...document.querySelectorAll('main#tela .dx-cartao .dx-bt')].filter((b) => {
  const r = b.getBoundingClientRect(), c = b.closest('.dx-cartao').getBoundingClientRect();
  return r.width > 0 && (r.left < c.left - 0.5 || r.right > c.right + 0.5);
}).map((b) => b.textContent.trim()));
const imagem = async (n, nome) => { if (IMAGENS) await n.imagem(path.join(IMAGENS, nome)); };
const api = (n, caminho) => n.pagina.evaluate((p) => window.DX.api(p), caminho);
const limparAvisos = (n) => n.pagina.evaluate(() => document.querySelectorAll('#dx-avisos .dx-aviso').forEach((a) => a.remove()));
const etapaDe = (f, funil, id) => { const d = f.negocios.get(Number(id)); const e = d && ETAPAS[funil].find((x) => x.id === d.STAGE_ID); return e ? e.nome : ''; };
const escritas = (f) => f.chamadas.filter((x) => /\.(add|update|delete|complete)$/.test(x.metodo)).length;
const lixo = (t) => /undefined|NaN|\[object|null\b/.test(t);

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

// O navegador registra como erro de console cada resposta 400; o roteiro provoca algumas de propósito (número de processo
// inválido, recusado pelo servidor). Elas são contadas, não ignoradas: qualquer outro problema é falha.
function conferirProblemas(problemas, provocados, quem) {
  const recusas = problemas.filter((x) => /status of 400 \(Bad Request\)/.test(x)), outros = problemas.filter((x) => !recusas.includes(x));
  c.igual(recusas.length, provocados, `${quem}: só as recusas 400 provocadas pelo roteiro`);
  c.ok(!outros.length, `${quem}: sem erro de JavaScript nem violação de CSP — ${outros.join(' | ')}`);
}

// O exemplo é criado pelo servidor; guardar a instância deixa o roteiro conferir o que a tela gravou nela.
function comExemplo(opcoes) {
  const guardado = {};
  return abrir({ modulos: MODULOS, ...opcoes, montar: { demo: { criar: async (o) => Object.assign(guardado, await Demo.criar({ ...o, extensoes: MODULOS })) } } })
    .then((n) => Object.assign(n, { exemplo: guardado }));
}

// ======================= coordenador técnico (902), modo de exemplo =======================
async function coordenador() {
  const n = await comExemplo({ persona: 902, rota: '#publicacoes' });
  try {
    const p = n.pagina, m = n.exemplo, V = Demo.VITRINE, hoje = await p.evaluate(() => window.DX.hoje());
    let d = await api(n, '/api/publicacoes/painel');

    // ----- topo -----
    c.igual(await texto(n, 'main#tela h1'), 'Publicações do dia e distribuição de prazos', 'título da tela (página 14)');
    c.ok((await texto(n, 'main#tela')).includes('Coordenador técnico · acesso amplo, exceto financeiro'), 'linha de cima: o perfil do coordenador técnico');
    c.igual(await p.locator('[data-a="publicacoes.periodo"]').allInnerTexts(), ['Dia', 'Semana', 'Mês'], 'pílulas Dia, Semana e Mês');
    c.igual(await p.locator('[data-a="publicacoes.periodo"][data-id="dia"]').getAttribute('aria-pressed'), 'true', '"Dia" vem marcado');
    const rotulos = await p.locator('main#tela .dx-kpi-r').allInnerTexts();
    c.igual(rotulos, ['Publicações hoje', 'Prazos hoje (equipe)', 'Em atraso', 'Vencem em 48h', 'Pastas novas a distribuir'], 'os cinco indicadores da página 14, na ordem');
    const valores = (await p.locator('main#tela .dx-kpi-v').allInnerTexts()).map(Number);
    const i = d.indicadores;
    c.igual(valores, [i.publicacoes.total, i.prazosDoPeriodo, i.emAtraso, i.vencem48h, i.pastas], 'os indicadores mostram os números do servidor');
    c.ok(i.publicacoes.total === 23 && i.pastas === 8 && i.emAtraso === 3, `exemplo: 23 publicações hoje, 8 pastas, 3 em atraso (veio ${i.publicacoes.total}, ${i.pastas}, ${i.emAtraso})`);
    const kpiPub = (await texto(n, 'main#tela .dx-kpi')).replace(/\s+/g, ' ');
    c.ok(kpiPub.includes('17 distribuídas') && kpiPub.includes('faltam 6 para zerar'), `indicador de publicações: "17 distribuídas · faltam 6 para zerar", como a página 14 (veio "${kpiPub}")`);
    c.ok(await quantos(n, 'main#tela .dx-kpi .dx-progresso, main#tela .dx-kpi [role="progressbar"]') >= 1, 'indicador de publicações tem a barra de progresso');
    // O dia da distribuição automática depende do dia em que o roteiro roda: em dia útil, as duas pastas do exemplo livres desde
    // antes de hoje (a de Eduardo S. Brandão e a de imóveis) saem hoje, a partir das 07:00; sem pasta de antes, sai no próximo dia
    // útil ("automático amanhã 07:00", como na página 14, quando ele é amanhã). O texto da tela segue o dia que o servidor calculou.
    const auto = i.automatico, amanha = new Date(Date.parse(`${d.hoje}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
    const rotuloAuto = auto.quando === d.hoje ? 'automático hoje, a partir das 07:00' : auto.quando === amanha ? 'automático amanhã 07:00'
      : `automático ${auto.quando.slice(8, 10)}/${auto.quando.slice(5, 7)}${auto.quando.slice(0, 4) === d.hoje.slice(0, 4) ? '' : `/${auto.quando.slice(0, 4)}`}, 07:00`;
    c.ok(auto.ligado === true && auto.hora === 7, 'pastas: automação ligada no exemplo, às 07:00');
    c.ok((await texto(n, '[data-a="publicacoes.pastas"]')).includes(rotuloAuto), `pastas: "${rotuloAuto}" (o dia que o servidor calculou para a automação, ${auto.quando})`);
    c.ok(!lixo(await texto(n, 'main#tela')), 'nenhum "undefined", "NaN" ou "null" na tela');

    // ----- os quatro cartões -----
    const cartoes = await texto(n, '.publicacoes-cartoes');
    for (const t of ['PRECIFICAR PEDIDOS', 'VALIDAR PEÇAS', 'PARADOS HÁ 60+ DIAS', 'ESPERANDO RESPOSTA']) c.ok(cartoes.toUpperCase().includes(t), `cartão "${t}"`);
    c.ok(cartoes.includes(`${d.cartoes.precificar.total} aguardando orçamento`), 'cartão de precificar: quantos aguardam orçamento');
    c.ok(cartoes.includes('Defesa · Revisa Mais Consultoria'), 'cartão de precificar: a defesa da Revisa Mais recebida hoje');
    c.ok(cartoes.includes('peças pendentes com você') || cartoes.includes('peça pendente com você'), 'cartão de validar peças');
    c.ok(cartoes.includes('Apelação · Joana L. Mota'), 'cartão de validar peças: a apelação de Joana L. Mota');
    c.ok(/\d+ processos · /.test(cartoes) && cartoes.includes('mais antigo:'), 'cartão de parados: total e o mais antigo');
    c.ok(cartoes.includes(`${d.cartoes.esperando.totalChamados} chamados · ${d.cartoes.esperando.totalIa} clientes na IA`), 'cartão de quem espera resposta');
    c.ok(cartoes.includes('CH-0233') || cartoes.includes('CH-0234'), 'cartão de quem espera: o chamado mais antigo');
    for (const [acao, rotulo] of [['precificar', 'Acusar recebimento e precificar'], ['validar', 'Validar ou pedir correção'], ['parados', 'Ver lista'], ['esperando', 'Responder ou cobrar']]) {
      c.igual(await texto(n, `[data-a="publicacoes.${acao}"]`), rotulo, `botão "${rotulo}"`);
    }
    // Com o menu recolhido (1070) cada cartão fica mais estreito que o rótulo mais longo. O 820 vem antes: o menu já está
    // recolhido quando a janela volta para 1070, sem a animação dele no meio da medida.
    for (const largura of [820, 1070]) { await n.largura(largura); c.igual(await foraDoCartao(n), [], `${largura} px: os botões dos quatro cartões cabem no cartão`); }
    await n.largura(1500);

    // ----- caixa de publicações -----
    c.ok(await comTexto(n, '#publicacoes-caixa', 'Caixa de publicações · 6 restantes'), 'caixa: "6 restantes"');
    const nc = await texto(n, '#publicacoes-caixa .dx-nc');
    c.ok(nc.includes('não conectado') && nc.includes('Registrar publicação') && nc.includes('sugestão por regra') && nc.includes('dados de exemplo'), 'caixa: a captura dos diários aparece como "não conectado", com o que fazer à mão');
    c.ok(!/\bIA\b/.test(await texto(n, '#publicacoes-itens')), 'caixa: a sugestão é chamada de "sugestão por regra", nunca de IA');
    const caixa = d.caixa.itens, primeira = caixa[0];
    c.igual(primeira.id, V.publicacaoId, 'a primeira da caixa é a réplica de Maria A. Souza (vitrine)');
    c.igual(await quantos(n, 'article.publicacoes-item'), 6, 'caixa: 6 publicações');
    c.igual(await quantos(n, 'article.publicacoes-item[data-aberta]'), 1, 'caixa: só a primeira vem aberta');
    const aberta = `#publicacoes-pub-${primeira.id}`;
    c.ok((await texto(n, aberta)).includes('“Intime-se a parte autora para, no prazo de 15 dias, apresentar réplica'), 'publicação aberta: o texto entre aspas');
    c.ok((await texto(n, `${aberta} .publicacoes-cab`)).includes('Maria A. Souza'), 'publicação aberta: o processo e o cliente no cabeçalho');
    const campo = (nome) => p.locator(`${aberta} form [name="${nome}"]`).first();
    c.igual([await campo('tipo').inputValue(), await campo('advogadoId').inputValue(), await campo('inicio').inputValue(), await campo('dataInterna').inputValue(), await campo('prioridade').inputValue()],
      [primeira.sugestao.tipo, primeira.sugestao.advogadoId, primeira.sugestao.inicio, primeira.sugestao.dataInterna, primeira.sugestao.prioridade], 'publicação aberta: Tipo, Advogado, Início, Data limite interna e Prioridade vêm da sugestão por regra');
    c.igual([primeira.sugestao.tipo, primeira.sugestao.advogadoId], ['Réplica', '905'], 'sugestão: réplica para a Dra. Beatriz, que já atua no caso');
    const dica = await texto(n, `${aberta} .publicacoes-dica`);
    c.ok(dica.startsWith('Sugestão por regra: prazo fatal calculado') && dica.includes('15 dias úteis') && dica.includes(`Sugerido: ${primeira.sugestao.advogado} — ${primeira.sugestao.motivoAdvogado}`), `publicação aberta: a regra explica o fatal e o advogado (veio "${dica}")`);
    c.ok((await texto(n, `${aberta} .publicacoes-regra`)).includes('Como a regra decidiu'), 'publicação aberta: "Como a regra decidiu"');
    const fechadas = await p.locator('article.publicacoes-item:not([data-aberta])').allInnerTexts();
    c.ok(fechadas[0].includes('Sentença de improcedência') && fechadas[0].includes('Sugestão por regra: Apelação · 15 dias úteis · Dr. Rodrigo Pires · P1'), `caixa: a sentença com a sugestão de apelação (veio "${fechadas[0].replace(/\s+/g, ' ')}")`);
    c.ok(fechadas.some((t) => t.includes('sem prazo · arquivar como ciente') && t.includes('Marcar ciente')), 'caixa: o ato sem prazo sugere marcar ciente');
    c.ok(fechadas.some((t) => t.includes('Processo não encontrado')), 'caixa: a publicação de processo desconhecido diz o que falta');
    await imagem(n, 'publicacoes-902-1500.png');

    // "Corrigir o prazo fatal" mostra o campo do fatal
    c.ok(await p.locator(`${aberta} .publicacoes-fatal`).isHidden(), 'o campo "Prazo fatal" fica escondido enquanto a regra calcula');
    await p.click(`${aberta} [data-a="publicacoes.fatal"]`);
    c.ok(await p.locator(`${aberta} .publicacoes-fatal`).isVisible(), '"Corrigir o prazo fatal" mostra o campo do fatal');
    c.igual(await campo('dataFatal').inputValue(), primeira.sugestao.dataFatal, 'o campo do fatal vem com o fatal da regra');

    // ----- pílulas Semana / Mês / Dia -----
    await p.click('[data-a="publicacoes.periodo"][data-id="semana"]');
    await n.pronto();
    c.ok(await comTexto(n, 'main#tela h1', 'Publicações da semana e distribuição de prazos'), 'pílula "Semana": título da semana');
    c.ok((await p.evaluate(() => location.hash)).includes('periodo=semana'), 'pílula "Semana": fica no endereço');
    c.ok((await p.locator('main#tela .dx-kpi-r').allInnerTexts()).includes('Publicações na semana'), 'pílula "Semana": indicador "Publicações na semana"');
    await p.click('[data-a="publicacoes.periodo"][data-id="mes"]');
    await n.pronto();
    c.ok(await comTexto(n, 'main#tela h1', 'Publicações do mês'), 'pílula "Mês": título do mês');
    const mes = await api(n, '/api/publicacoes/painel?periodo=mes');
    c.igual(Number(await texto(n, 'main#tela .dx-kpi-v')), mes.indicadores.publicacoes.total, 'pílula "Mês": as publicações do mês');
    await p.click('[data-a="publicacoes.periodo"][data-id="dia"]');
    await n.pronto();
    c.ok(await comTexto(n, 'main#tela h1', 'Publicações do dia') && !(await p.evaluate(() => location.hash)).includes('periodo='), 'pílula "Dia": volta ao dia, endereço limpo');

    // ----- Ajustar a sentença e distribuir com o ajuste -----
    const sentenca = caixa[1];
    await p.click(`#publicacoes-pub-${sentenca.id} [data-a="publicacoes.ajustar"]`);
    c.ok(await comQuantos(n, `#publicacoes-pub-${sentenca.id}[data-aberta] form[data-f="publicacoes.distribuir"]`, 1), '"Ajustar" abre a publicação com o formulário');
    c.igual(await quantos(n, 'article.publicacoes-item[data-aberta]'), 1, '"Ajustar": a anterior se fecha');
    const ajustada = `#publicacoes-pub-${sentenca.id} form`;
    await p.locator(`${ajustada} [name="advogadoId"]`).selectOption('908');
    await p.locator(`${ajustada} [name="prioridade"]`).selectOption('P2');
    await feito(n, () => p.click(`${ajustada} button[type=submit]`), 'Prazo criado: Apelação.', 'distribuir com ajuste');
    const pSentenca = m.db.get('SELECT * FROM prazos WHERE publicacao_id = ?', sentenca.id);
    c.ok(pSentenca && pSentenca.tipo === 'Apelação' && pSentenca.advogado_id === '908' && pSentenca.prioridade === 'P2' && pSentenca.data_interna === sentenca.sugestao.dataInterna,
      `distribuir com ajuste: o prazo tem o advogado e a prioridade escolhidos (veio ${JSON.stringify(pSentenca && [pSentenca.tipo, pSentenca.advogado_id, pSentenca.prioridade])})`);
    c.igual(etapaDe(m.f, PUB, sentenca.id), 'Distribuída · prazo criado', 'distribuir com ajuste: a publicação foi para "Distribuída · prazo criado"');
    c.igual(Number(m.f.negocios.get(sentenca.id).UF_CRM_DX_PRZCRIADO), pSentenca.id, 'distribuir com ajuste: PRZCRIADO aponta para o prazo');
    c.ok(await comTexto(n, '#publicacoes-caixa', '5 restantes'), 'a caixa fica com 5');

    // ----- Distribuir a aberta (réplica de Maria A. Souza) pela sugestão -----
    c.ok(await comQuantos(n, `#publicacoes-pub-${V.publicacaoId}[data-aberta]`, 1), 'depois de distribuir, a primeira volta a ficar aberta');
    await feito(n, () => p.click(`#publicacoes-pub-${V.publicacaoId} form button[type=submit]`), 'Prazo criado: Réplica.', 'distribuir a réplica');
    const pReplica = m.db.get('SELECT * FROM prazos WHERE publicacao_id = ?', V.publicacaoId);
    c.ok(pReplica && pReplica.tipo === 'Réplica' && pReplica.advogado_id === '905' && pReplica.inicio === hoje && pReplica.data_fatal === primeira.sugestao.dataFatal,
      `distribuir a réplica: prazo da Dra. Beatriz com o fatal da regra (veio ${JSON.stringify(pReplica && [pReplica.tipo, pReplica.advogado_id, pReplica.inicio, pReplica.data_fatal])})`);
    c.igual(etapaDe(m.f, PUB, V.publicacaoId), 'Distribuída · prazo criado', 'distribuir a réplica: publicação distribuída');
    c.ok(m.db.get("SELECT COUNT(*) AS n FROM eventos WHERE caso_id = ? AND titulo = 'Publicação distribuída'", pReplica.caso_id).n === 1, 'distribuir a réplica: registrada no histórico do caso');

    // ----- "Distribuir" na linha fechada (contrarrazões; a primeira da caixa, agora a de provas, fica aberta) -----
    const contra = caixa.find((x) => x.sugestao.tipo === 'Contrarrazões');
    c.igual(await quantos(n, `#publicacoes-pub-${contra.id}[data-aberta]`), 0, 'a de contrarrazões está fechada, com o botão "Distribuir" na linha');
    await feito(n, () => p.click(`#publicacoes-pub-${contra.id} [data-a="publicacoes.aceitar"]`), `Prazo criado para ${contra.sugestao.advogado}: Contrarrazões.`, '"Distribuir" na linha');
    const pContra = m.db.get('SELECT * FROM prazos WHERE publicacao_id = ?', contra.id);
    c.ok(pContra && pContra.tipo === 'Contrarrazões' && pContra.advogado_id === contra.sugestao.advogadoId && pContra.prioridade === contra.sugestao.prioridade && pContra.data_interna === contra.sugestao.dataInterna, '"Distribuir" na linha grava a sugestão que estava na tela');

    // ----- Marcar ciente (ato sem prazo) -----
    const juntada = caixa.find((x) => x.sugestao.semPrazo && x.caso);
    await feito(n, async () => { await p.click(`#publicacoes-pub-${juntada.id} [data-a="publicacoes.ciente"]`); await confirmar(n); }, 'Publicação marcada como ciente, sem prazo.', 'marcar ciente');
    c.igual(etapaDe(m.f, PUB, juntada.id), 'Ciente · sem prazo', 'marcar ciente: a publicação foi para "Ciente · sem prazo"');
    c.igual(m.db.get('SELECT COUNT(*) AS n FROM prazos WHERE publicacao_id = ?', juntada.id).n, 0, 'marcar ciente: nenhum prazo criado');

    // ----- "Ver" a publicação de processo desconhecido e corrigir o número -----
    const desconhecida = caixa.find((x) => !x.caso);
    await p.click(`#publicacoes-pub-${desconhecida.id} [data-a="publicacoes.ajustar"]`);
    c.ok(await comTexto(n, `#publicacoes-pub-${desconhecida.id}`, 'Sem o caso não há para quem criar o prazo'), '"Ver": a publicação sem caso explica o que fazer');
    await p.click(`#publicacoes-pub-${desconhecida.id} [data-a="publicacoes.corrigir"]`);
    c.ok(await comModal(n, 'Corrigir o número do processo'), '"Corrigir o número" abre o formulário');
    await preencher(n, { processo: '123' });
    c.ok(await comTexto(n, '.dx-modal .dx-pergunta-e', 'Nº do processo'), 'número inválido: o erro do servidor aparece no formulário, que fica aberto');
    const ana = m.f.negocios.get(V.casoId).UF_CRM_DX_PROCESSO;
    await feito(n, () => preencher(n, { processo: ana }), 'Número do processo corrigido.', 'corrigir o número');
    c.igual(Number(m.f.negocios.get(desconhecida.id).UF_CRM_DX_CASO), V.casoId, 'corrigir o número: a publicação ficou ligada ao caso de Ana Carolina Prado');
    c.ok(await comTexto(n, `#publicacoes-pub-${desconhecida.id}`, 'Sugestão por regra:'), 'corrigir o número: a sugestão é refeita com o caso');

    // ----- Aceitar todas as sugestões -----
    d = await api(n, '/api/publicacoes/painel');
    const completas = d.caixa.completas, antesDeAceitar = m.db.get('SELECT COUNT(*) AS n FROM prazos').n;
    c.ok(completas >= 1, `aceitar todas: há ${completas} sugestão(ões) completa(s)`);
    await limparAvisos(n);
    await p.click('[data-a="publicacoes.aceitar-todas"]');
    c.ok(await comTexto(n, '.dx-modal', `Distribuir ${completas === 1 ? '1 publicação' : `${completas} publicações`} com a sugestão por regra`), 'aceitar todas: a confirmação diz quantas serão distribuídas');
    await confirmar(n);
    c.ok(await esperar(n, () => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso, .dx-modal h2')).some((e) => /Caixa zerada|Sugestões aceitas/.test(e.textContent))), 'aceitar todas: resultado na tela');
    await n.pronto();
    c.igual(m.db.get('SELECT COUNT(*) AS n FROM prazos').n - antesDeAceitar, completas, 'aceitar todas: um prazo para cada sugestão completa');
    await fecharModais(n);
    c.ok(await comTexto(n, '#publicacoes-caixa', '0 restantes') && await comTexto(n, '#publicacoes-itens', 'Nenhuma publicação na caixa'), 'aceitar todas: a caixa ficou vazia, com o texto que explica');

    // ----- + Registrar publicação -----
    const joana = m.f.negocios.get(V.casoRevisaoId);
    await p.click('#publicacoes-caixa .dx-cartao-acoes [data-a="publicacoes.registrar"], #publicacoes-caixa [data-a="publicacoes.registrar"]');
    c.ok(await comModal(n, 'Registrar publicação'), '"Registrar publicação" abre o formulário');
    c.igual(await p.locator('.dx-modal [name="fonte"] option').allInnerTexts().then((o) => o.filter((x) => x.trim() && !/Escolha/.test(x))), ['DJE-RS', 'DJE-SC', 'DJEN', 'Outro'], 'registrar: as fontes da lista do Bitrix24');
    const textoNovo = 'Intime-se a parte autora para se manifestar sobre o laudo pericial, no prazo de 10 dias.';
    await feito(n, () => preencher(n, { fonte: 'DJEN', data: hoje, processo: joana.UF_CRM_DX_PROCESSO, texto: textoNovo }), 'Publicação registrada na caixa.', 'registrar publicação');
    const nova = [...m.f.negocios.values()].find((x) => x.CATEGORY_ID !== undefined && String(x.UF_CRM_DX_TEXTO || '') === textoNovo);
    c.ok(nova && etapaDe(m.f, PUB, nova.ID) === 'Pendente' && Number(nova.UF_CRM_DX_CASO) === V.casoRevisaoId, 'registrar: a publicação entrou como Pendente, ligada ao caso de Joana L. Mota');
    c.ok(await comTexto(n, '#publicacoes-itens', '“Intime-se a parte autora para se manifestar sobre o laudo pericial'), 'registrar: a publicação aparece aberta na caixa');
    c.igual(await p.locator(`#publicacoes-pub-${nova && nova.ID} form [name="tipo"]`).inputValue().catch(() => ''), 'Manifestação', 'registrar: a regra sugere "Manifestação"');

    // ----- Precificar pedidos -----
    await p.click('[data-a="publicacoes.precificar"]');
    c.ok(await comModal(n, 'Precificar pedidos'), '"Acusar recebimento e precificar" abre a lista');
    const pedidos = d.cartoes.precificar.itens;
    c.igual(await quantos(n, '.dx-modal form[data-f="publicacoes.precificar"]'), pedidos.length, 'precificar: um formulário por pedido');
    c.ok((await p.locator('.dx-modal a[href^="#pasta/"]').first().getAttribute('href')) === `#pasta/${pedidos[0].id}`, 'precificar: "Abrir pasta" leva à pasta do pedido');
    const form1 = p.locator('.dx-modal form[data-f="publicacoes.precificar"]').first();
    await form1.locator('[name="valor"]').fill('1.800,00');
    await feito(n, () => form1.locator('button[type=submit]').click(), 'Orçamento enviado para aprovação da parceira.', 'precificar');
    const precificado = m.f.negocios.get(pedidos[0].id);
    c.ok(etapaDe(m.f, IND, pedidos[0].id) === 'Orçamento para aprovar' && Math.round(Number(String(precificado.UF_CRM_DX_ORCVALOR).split('|')[0])) === 1800, 'precificar: o pedido foi para "Orçamento para aprovar" com R$ 1.800');
    c.ok(await comQuantos(n, '.dx-modal form[data-f="publicacoes.precificar"]', pedidos.length - 1), 'precificar: a lista se refaz sem o pedido precificado');
    c.ok(await fecharModais(n), 'precificar: a lista fecha no X');

    // ----- Validar peças: baixar, validar, pedir ajuste -----
    await p.click('[data-a="publicacoes.validar"]');
    c.ok(await comModal(n, 'Validar peças'), '"Validar ou pedir correção" abre a lista');
    const pecas = d.cartoes.validar.itens;
    const baixada = await n.baixar(() => p.click(`.dx-modal [data-a="publicacoes.peca"][data-id="${pecas[0].id}"]`));
    c.ok(baixada.bytes.length > 0 && /\.(pdf|docx)$/i.test(baixada.nome), `"Baixar a peça" baixa o arquivo enviado pelo advogado (veio ${baixada.nome}, ${baixada.bytes.length} bytes)`);
    await p.click(`.dx-modal [data-a="publicacoes.peca-validar"][data-id="${pecas[0].id}"]`);
    c.ok(await comModal(n, 'Validar a peça'), '"Validar" pede a nota (opcional)');
    await feito(n, () => preencher(n, { nota: 'Pode protocolar.' }), 'Peça validada', 'validar a peça');
    c.igual(m.db.get('SELECT revisao, status FROM prazos WHERE id = ?', pecas[0].id), { revisao: 'validada', status: 'aberto' }, 'validar: a revisão ficou "validada" e o prazo voltou ao advogado');
    if (pecas[1]) {
      await p.click(`.dx-modal [data-a="publicacoes.peca-ajuste"][data-id="${pecas[1].id}"]`);
      c.ok(await comModal(n, 'Pedir ajuste na peça'), '"Pedir ajuste" pede o que precisa mudar');
      await preencher(n, { nota: 'curta' });
      c.ok(await comTexto(n, '.dx-modal form.dx-pergunta', 'pelo menos 10'), 'pedir ajuste: nota curta é recusada no formulário');
      await feito(n, () => preencher(n, { nota: 'Rever a fundamentação do pedido subsidiário.' }), 'Ajuste pedido', 'pedir ajuste');
      c.igual(m.db.get('SELECT revisao, revisao_nota FROM prazos WHERE id = ?', pecas[1].id), { revisao: 'ajuste', revisao_nota: 'Rever a fundamentação do pedido subsidiário.' }, 'pedir ajuste: gravado no prazo');
    }
    c.ok(await comTexto(n, '.dx-modal', 'Nenhuma peça esperando a sua revisão'), 'validar peças: a lista vazia explica');
    await fecharModais(n);

    // ----- Processos parados: criar o prazo "Dar andamento" -----
    await p.click('[data-a="publicacoes.parados"]');
    c.ok(await comModal(n, 'Processos parados há 60+ dias'), '"Ver lista" abre os processos parados');
    const parados = d.cartoes.parados.itens, semPrazo = parados.find((x) => !x.andamento && x.advogadoId);
    c.ok(/^#(pasta|trabalhista)\//.test(await p.locator('.dx-modal a[href^="#pasta/"], .dx-modal a[href^="#trabalhista/"]').first().getAttribute('href')), 'parados: "Abrir" leva à pasta do caso');
    if (semPrazo) {
      await limparAvisos(n);
      await p.click(`.dx-modal [data-a="publicacoes.andamento"][data-id="${semPrazo.id}"]`);
      if (d.cartoes.parados.diasAndamento == null) await preencher(n, { data: (await api(n, '/api/publicacoes/painel')).hoje }); else await confirmar(n);
      c.ok(await avisou(n, 'Prazo "Dar andamento" criado'), 'parados: aviso do prazo criado');
      await n.pronto();
      const andamento = m.db.get("SELECT * FROM prazos WHERE caso_id = ? AND tipo = 'Dar andamento' ORDER BY id DESC", semPrazo.id);
      c.ok(andamento && andamento.advogado_id === semPrazo.advogadoId && andamento.status === 'aberto' && andamento.auto === 0, 'parados: o prazo "Dar andamento" foi para o advogado do caso, criado pelo botão (não pela automação)');
    } else c.ok(false, 'parados: o exemplo tem processo parado sem prazo');
    await fecharModais(n);

    // ----- Esperando resposta: responder chamado, cobrar, abrir conversa -----
    await p.click('[data-a="publicacoes.esperando"]');
    c.ok(await comModal(n, 'Esperando resposta'), '"Responder ou cobrar" abre a lista');
    const chamado = d.cartoes.esperando.chamados[0];
    c.ok((await p.locator('.dx-modal a[href^="#ia"]').first().getAttribute('href') || '').startsWith('#ia?conversa='), 'esperando: "Abrir conversa" leva à conversa na tela da IA');
    await p.click(`.dx-modal [data-a="publicacoes.chamado"][data-id="${chamado.id}"]`);
    c.ok(await comModal(n, chamado.numero), '"Responder" abre a conversa do chamado');
    const formChamado = p.locator('.dx-modal form[data-f="publicacoes.chamado-responder"]');
    await formChamado.locator('[name="texto"]').fill('Recebemos e já estamos verificando. Retornamos ainda hoje.');
    await feito(n, () => formChamado.locator('button[type=submit]').click(), 'Resposta enviada', 'responder o chamado');
    c.igual(etapaDe(m.f, 'Chamados', chamado.id), 'Respondido', 'responder: o chamado foi para "Respondido"');
    c.ok([...m.f.comentarios.values()].some((x) => Number(x.ENTITY_ID) === chamado.id && String(x.COMMENT).includes('Retornamos ainda hoje')), 'responder: a resposta ficou na conversa do chamado');
    const avisosAntes = m.db.get('SELECT COUNT(*) AS n FROM avisos').n;
    await p.locator('.dx-modal [data-a="publicacoes.cobrar"]').last().click();
    c.ok(await comModal(n, 'Cobrar a resposta'), '"Cobrar" abre o aviso de prioridade');
    await feito(n, () => preencher(n, { alvo: '905' }), 'Aviso de prioridade publicado.', 'cobrar');
    c.igual(m.db.get('SELECT COUNT(*) AS n FROM avisos').n, avisosAntes + 1, 'cobrar: o aviso foi gravado');
    c.igual(m.db.get('SELECT alvo FROM avisos ORDER BY id DESC').alvo, '905', 'cobrar: o aviso é para quem foi escolhido');
    await fecharModais(n);

    // ----- Pastas novas a distribuir -----
    await p.click('[data-a="publicacoes.pastas"]');
    c.ok(await comModal(n, 'Pastas novas a distribuir'), 'indicador "Pastas novas a distribuir" abre a lista');
    c.ok(await comTexto(n, '.dx-modal', 'A distribuição automática está ligada'), 'pastas: diz a regra da distribuição automática');
    const pasta = d.pastas.itens[0], formPasta = p.locator('.dx-modal form[data-f="publicacoes.pasta"]').first();
    c.igual(await formPasta.locator('[name="advogadoId"]').inputValue(), pasta.sugestao.advogadoId, 'pastas: o advogado sugerido vem escolhido');
    await formPasta.locator('[name="advogadoId"]').selectOption('907');
    await feito(n, () => formPasta.locator('button[type=submit]').click(), 'Pasta distribuída', 'distribuir pasta');
    c.ok(etapaDe(m.f, IND, pasta.id) === 'Com o advogado · conferência' && String(m.f.negocios.get(pasta.id).UF_CRM_DX_ADVOGADO) === '907', 'distribuir pasta: a pasta foi para a Dra. Renata, em conferência');
    c.ok(await comQuantos(n, '.dx-modal form[data-f="publicacoes.pasta"]', d.pastas.itens.length - 1), 'distribuir pasta: a lista se refaz sem ela');
    await fecharModais(n);

    // ----- Tempo por complexidade -----
    const tempo = await texto(n, '.publicacoes-adv:first-of-type');
    c.ok((await quantos(n, '.publicacoes-adv')) === d.tempo.linhas.length && /Índice \d+%/.test(await texto(n, 'main#tela')), 'tempo por complexidade: uma linha por advogado, com o índice');
    c.ok(tempo.includes('Prazos N1 · N2 · N3') && tempo.includes('Real × padrão') && tempo.includes('Tempo indireto'), 'tempo por complexidade: as três linhas da página 14');

    // ----- Prazos em atraso: transferir, marcar urgente, abrir -----
    d = await api(n, '/api/publicacoes/painel');
    const atrasado = d.atrasados[0];
    c.igual(await p.locator('main#tela a[href^="#prazo/"]').first().getAttribute('href'), `#prazo/${atrasado.id}`, 'atraso: "Abrir" leva ao prazo');
    await p.click(`[data-a="publicacoes.transferir"][data-id="${atrasado.id}"]`);
    c.ok(await comModal(n, 'Transferir prazo'), '"Transferir para…" pede o novo advogado');
    const para = d.advogados.find((x) => x.id !== atrasado.advogadoId);
    await feito(n, () => preencher(n, { advogadoId: para.id }), 'Prazo transferido.', 'transferir');
    c.igual(m.db.get('SELECT advogado_id FROM prazos WHERE id = ?', atrasado.id).advogado_id, para.id, 'transferir: o prazo mudou de advogado');
    const semP1 = d.atrasados.find((x) => x.prioridade !== 'P1');
    if (semP1) {
      await feito(n, async () => { await p.click(`[data-a="publicacoes.urgente"][data-id="${semP1.id}"]`); await confirmar(n); }, 'Prazo marcado como P1 · urgente.', 'marcar urgente');
      c.igual(m.db.get('SELECT prioridade FROM prazos WHERE id = ?', semP1.id).prioridade, 'P1', 'marcar urgente: P1 gravado');
      c.igual(await quantos(n, `[data-a="publicacoes.urgente"][data-id="${semP1.id}"]`), 0, 'marcar urgente: o botão some do prazo que já é P1');
    } else c.ok(false, 'atraso: o exemplo tem prazo em atraso que não é P1');

    // ----- Consultas dos advogados: responder e validar -----
    const consulta = d.consultas.itens.find((x) => x.status === 'aguardando');
    c.ok((await texto(n, 'main#tela')).includes(`${d.consultas.aguardando} aguardando`), 'consultas: selo "N aguardando"');
    await p.click(`[data-a="publicacoes.consulta"][data-id="${consulta.id}"]`);
    c.ok(await comModal(n, consulta.assunto.split(' · ')[0]), '"Responder" abre a consulta');
    const formConsulta = p.locator('.dx-modal form[data-f="publicacoes.consulta-responder"]');
    await formConsulta.locator('[name="texto"]').fill('Recorra dos dois pontos: capitalização e honorários.');
    await feito(n, () => formConsulta.locator('button[type=submit]').click(), 'Resposta enviada ao advogado.', 'responder consulta');
    c.igual(m.db.get('SELECT status FROM consultas WHERE id = ?', consulta.id).status, 'respondida', 'responder consulta: "respondida"');
    await feito(n, async () => { await p.click(`[data-a="publicacoes.consulta-validar"][data-id="${consulta.id}"]`); await confirmar(n); }, 'Consulta validada e devolvida ao advogado.', 'validar e devolver');
    c.igual(m.db.get('SELECT status FROM consultas WHERE id = ?', consulta.id).status, 'validada', 'validar e devolver: "validada"');
    c.igual(await quantos(n, `[data-a="publicacoes.consulta"][data-id="${consulta.id}"]`), 0, 'validar e devolver: a consulta sai da lista');

    // ----- Avisos de prioridade: publicar para um advogado e encerrar -----
    const formAviso = p.locator('form[data-f="publicacoes.aviso"]');
    c.igual(await formAviso.locator('button[type=submit]').innerText(), 'Publicar aviso para a equipe', 'aviso: botão "Publicar aviso para a equipe"');
    await formAviso.locator('[name="alvo"]').selectOption('909');
    c.ok(await comTexto(n, 'form[data-f="publicacoes.aviso"] button[type=submit]', 'Publicar aviso para Juliana Reis'), 'aviso: o botão diz para quem vai o aviso');
    await formAviso.locator('[name="texto"]').fill('Priorizar a emenda do Ricardo antes das réplicas.');
    await feito(n, () => formAviso.locator('button[type=submit]').click(), 'Aviso de prioridade publicado.', 'publicar aviso');
    const aviso = m.db.get('SELECT * FROM avisos ORDER BY id DESC');
    c.ok(aviso.alvo === '909' && aviso.texto === 'Priorizar a emenda do Ricardo antes das réplicas.' && aviso.ativo === 1 && aviso.autor_id === '902', 'publicar aviso: gravado para a Dra. Juliana, pelo coordenador');
    c.ok(await comTexto(n, '.publicacoes-avisos', 'Priorizar a emenda do Ricardo'), 'publicar aviso: aparece na lista de avisos ativos');
    const auditado = (acao) => m.db.get('SELECT COUNT(*) AS n FROM auditoria WHERE acao = ? AND alvo = ?', acao, `aviso:${aviso.id}`).n;
    c.igual([auditado('avisos.criar'), auditado('publicacoes.aviso')], [1, 1], 'publicar aviso: gravado pelo domínio (avisos.criar), com a auditoria do módulo junto');
    await feito(n, async () => { await p.click(`[data-a="publicacoes.aviso-encerrar"][data-id="${aviso.id}"]`); await confirmar(n); }, 'Aviso encerrado.', 'encerrar aviso');
    c.igual(m.db.get('SELECT ativo FROM avisos WHERE id = ?', aviso.id).ativo, 0, 'encerrar aviso: ativo = 0');
    c.igual([auditado('avisos.encerrar'), auditado('publicacoes.aviso-encerrar')], [1, 1], 'encerrar aviso: pelo domínio (avisos.encerrar), com a auditoria do módulo junto');

    // ----- larguras -----
    for (const largura of [820, 1070, 1600]) {
      await n.largura(largura);
      c.ok(await semTransbordo(n), `${largura} px: nada passa da largura da tela`);
      c.igual(await foraDoCartao(n), [], `${largura} px: nenhum botão passa da borda do seu cartão`);
      await imagem(n, `publicacoes-902-${largura}.png`);
    }
    await n.largura(1500);

    c.igual(escritas(m.f) > 0, true, 'as ações gravaram no Bitrix24 de exemplo');
    c.igual(n.f.chamadas.filter((x) => /\.(add|update|delete|complete)$/.test(x.metodo)).length, 0, 'nada foi gravado no Bitrix24 "real" do app de teste');
    conferirProblemas(await n.problemas(), 1, 'coordenador');
  } finally { await n.fechar(); }
}

// ======================= diretoria (901) e advogada (905), modo de exemplo =======================
async function diretoriaEAdvogada() {
  const n = await comExemplo({ persona: 901, rota: '#publicacoes' });
  try {
    c.igual(await texto(n, 'main#tela h1'), 'Publicações do dia e distribuição de prazos', 'diretoria: abre a tela');
    c.ok((await texto(n, 'main#tela')).includes('Diretoria · visão da coordenação técnica'), 'diretoria: a linha de cima diz o perfil');
    c.igual(await quantos(n, 'article.publicacoes-item'), 6, 'diretoria: vê a mesma caixa');
    c.ok(await quantos(n, '#menu a[href="#publicacoes"]') === 1, 'diretoria: "Publicações e distribuição" no menu');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `diretoria: sem erro de JavaScript — ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }

  const a = await comExemplo({ persona: 905, rota: '#publicacoes' });
  try {
    const pedidos = [];
    a.pagina.on('request', (r) => { if (r.url().includes('/api/publicacoes/')) pedidos.push(r.url()); });
    await a.ir('#publicacoes');
    c.igual(await quantos(a, '#menu a[href="#publicacoes"]'), 0, 'advogada: o item não aparece no menu');
    c.ok((await texto(a, 'main#tela')).includes('Esta tela não está disponível'), 'advogada: a tela diz que não está disponível para o perfil');
    c.igual(pedidos.length, 0, 'advogada: a tela nem pede os dados ao servidor');
    c.igual((await a.pagina.evaluate(() => window.DX.api('/api/publicacoes/painel').then(() => 200, (e) => e.status))), 403, 'advogada: o servidor recusa o painel (403)');
  } finally { await a.fechar(); }
}

// ======================= CRM sem dados de exemplo (Bitrix24 de mentira) =======================
function cnj(seq) {
  const num = String(seq).padStart(7, '0'), resto = '20268210001';
  const dv = String(98n - (BigInt(`${num}${resto}00`) % 97n)).padStart(2, '0');
  return `${num}-${dv}.2026.8.21.0001`;
}
async function real() {
  const n = await abrir({ real: true, usuario: 902, rota: '#publicacoes', modulos: MODULOS });
  try {
    const p = n.pagina, hoje = await p.evaluate(() => window.DX.hoje());
    const tela = await texto(n, 'main#tela');
    c.igual(await texto(n, 'main#tela h1'), 'Publicações do dia e distribuição de prazos', 'vazio: abre a tela');
    c.igual((await p.locator('main#tela .dx-kpi-v').allInnerTexts()).map(Number), [0, 0, 0, 0, 0], 'vazio: indicadores zerados');
    for (const t of ['nenhuma publicação registrada hoje', 'distribuição automática desligada', 'Nenhum pedido aguardando orçamento', 'Nenhuma peça para validar', 'Nenhum processo parado',
      'Ninguém esperando resposta', 'Nenhuma publicação na caixa', 'Nenhum prazo em atraso na equipe', 'Nenhuma consulta aberta', 'Nenhum aviso ativo']) c.ok(tela.includes(t), `vazio: "${t}"`);
    c.ok((await texto(n, '#publicacoes-caixa .dx-nc')).includes('não conectado') && !(await texto(n, '#publicacoes-caixa .dx-nc')).includes('dados de exemplo'), 'vazio: a captura dos diários "não conectado", sem falar em exemplo');
    c.ok(await p.locator('[data-a="publicacoes.aceitar-todas"]').isDisabled(), 'vazio: "Aceitar todas as sugestões" desligado, sem sugestão para aceitar');
    c.ok(!lixo(tela), 'vazio: nenhum "undefined", "NaN" ou "null"');
    await imagem(n, 'publicacoes-real-vazio.png');

    // Um caso ativo no Bitrix24 de mentira: a publicação registrada à mão acha o caso pelo número e vira prazo.
    const processo = cnj(4321);
    const casoId = n.f.novo(IND, 'Protocolada · processo ativo', { TITLE: 'Rita S. Campos — revisão', CONTACT_ID: n.f.contato({ nome: 'Rita S. Campos' }), TESE: 'Revisão de veículos', PROCESSO: processo, TRIBUNAL: 'TJRS', ADVOGADO: '907' });
    await p.click('#publicacoes-itens [data-a="publicacoes.registrar"]');
    c.ok(await comModal(n, 'Registrar publicação'), 'vazio: o botão do estado vazio abre "Registrar publicação"');
    await preencher(n, { fonte: 'DJE-RS', data: hoje, processo: '1234567-00.2026.8.21.0001', texto: 'Intime-se a parte autora para apresentar réplica, no prazo de 15 dias.' });
    c.ok(await comTexto(n, '.dx-modal .dx-pergunta-e', 'Nº do processo'), 'registrar: número com dígito verificador errado é recusado pelo servidor');
    await feito(n, () => preencher(n, { processo }), 'Publicação registrada na caixa.', 'registrar (real)');
    const pub = [...n.f.negocios.values()].find((x) => String(x.UF_CRM_DX_PROCESSO) === processo && Number(x.ID) !== casoId);
    c.ok(pub && etapaDe(n.f, PUB, pub.ID) === 'Pendente' && Number(pub.UF_CRM_DX_CASO) === casoId, 'registrar (real): publicação Pendente ligada ao caso');
    const aberta = `#publicacoes-pub-${pub && pub.ID}`;
    c.igual(await p.locator(`${aberta} [name="advogadoId"]`).inputValue(), '907', 'registrar (real): a sugestão é o advogado do caso');
    await feito(n, () => p.click(`${aberta} form button[type=submit]`), 'Prazo criado: Réplica.', 'distribuir (real)');
    const prazo = n.db.get('SELECT * FROM prazos WHERE publicacao_id = ?', pub.ID);
    c.ok(prazo && prazo.caso_id === casoId && prazo.advogado_id === '907' && prazo.tipo === 'Réplica', 'distribuir (real): o prazo foi criado no banco do app');
    c.igual(etapaDe(n.f, PUB, pub.ID), 'Distribuída · prazo criado', 'distribuir (real): a publicação foi distribuída no Bitrix24');
    c.ok(n.f.chamadas.some((x) => x.metodo === 'tasks.task.add'), 'distribuir (real): a tarefa-espelho do prazo foi criada');
    conferirProblemas(await n.problemas(), 1, 'real');
  } finally { await n.fechar(); }
}

(async () => {
  for (const [nome, roteiro] of [['coordenador', coordenador], ['diretoria e advogada', diretoriaEAdvogada], ['real', real]]) {
    try { await roteiro(); } catch (e) { c.ok(false, `${nome}: o roteiro parou — ${e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e}`); }
  }
  c.fim();
})();
