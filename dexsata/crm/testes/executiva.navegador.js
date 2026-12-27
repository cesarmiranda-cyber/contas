'use strict';
// Roteiro de navegador do módulo "executiva": #executiva (Visão executiva, página 21 do layout).
// Modo de exemplo como a Diretoria (901): indicadores, gráfico, provisão, tabela das parceiras (pílulas, linha que abre o
// detalhe pelo clique e pelo teclado), alertas, concentração, produtividade, funil, tese trabalhista, as três exportações,
// o seletor de período e os links para as telas de detalhe — cada número conferido contra a própria API. As personas 902 e
// 904 não abrem a tela (o servidor responde 403). Sem dados de exemplo, cada bloco vazio explica o que vai aparecer; com o
// Bitrix24 fora do ar, a tela mostra o erro e volta com "Tentar de novo". A tela só lê: nada pode ter sido gravado. Nomes com
// HTML e fórmula aparecem como texto (e no CSV a fórmula vira texto); clique duplo não fecha o modal que abriu nem baixa duas
// vezes; leitura que bate no teto de 3.000 registros vira aviso na tela e no relatório.
//   node crm/testes/executiva.navegador.js          EXECUTIVA_IMAGENS=/pasta guarda imagens das telas
const path = require('node:path');
const { abrir, conferidor } = require('./navegador');
const Demo = require('../demo');
const R = require('../../lib/regras');

const MODULOS = ['executiva'];
const IMAGENS = process.env.EXECUTIVA_IMAGENS || '';
const c = conferidor();
// As telas de detalhe a que os blocos levam; os alertas de termos abrem também #perfis/termos.
const DETALHES = ['#faturas', '#dre', '#publicacoes', '#funil', '#acordos', '#pastas'];
const PERMITIDOS = [...DETALHES, '#perfis/termos', '#executiva'];
const PARCEIRAS = '#executiva-parceiras tbody tr', ALERTAS = '#executiva-alertas .dx-ficha';

const esperar = (n, fn, arg) => n.pagina.waitForFunction(fn, arg, { timeout: 10000 }).then(() => true, () => false);
const comTexto = (n, seletor, trecho) => esperar(n, ([s, t]) => { const e = document.querySelector(s); return !!e && e.innerText.includes(t); }, [seletor, trecho]);
const noEndereco = (n, hash) => esperar(n, (h) => location.hash === h && document.body.dataset.pronto === '1', hash);
const avisou = (n, trecho) => esperar(n, (t) => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => a.textContent.includes(t)), trecho);
const comModal = (n) => esperar(n, () => !!document.querySelector('.dx-modal'));
const semModal = (n) => esperar(n, () => !document.querySelector('.dx-modal'));
const texto = (n, seletor) => n.pagina.locator(seletor).first().innerText().catch(() => '');
const textos = (n, seletor) => n.pagina.locator(seletor).allInnerTexts();
const quantos = (n, seletor) => n.pagina.locator(seletor).count();
const href = (n, seletor) => n.pagina.locator(seletor).first().getAttribute('href').catch(() => null);
const semTransbordo = (n) => n.pagina.evaluate(() => { const t = document.getElementById('tela'); return t.scrollWidth <= t.clientWidth + 1; });
const imagem = async (n, nome) => { if (IMAGENS) await n.imagem(path.join(IMAGENS, nome)); };
// O que a tela deveria escrever, formatado pelo próprio DX.fmt no navegador.
const fmt = (n, nome, ...args) => n.pagina.evaluate(([f, a]) => window.DX.fmt[f](...a), [nome, args]);
const api = (n, caminho) => n.pagina.evaluate((u) => window.DX.api(u), caminho);
const statusDe = (n, caminho) => n.pagina.evaluate((u) => window.DX.api(u).then(() => 200, (e) => e.status), caminho);
// SVG não tem innerText: o texto dos gráficos se lê pelo textContent.
const conteudo = (n, seletor) => n.pagina.locator(seletor).first().textContent().catch(() => '');
const conteudos = (n, seletor) => n.pagina.locator(seletor).allTextContents();
// CSV do DX.csv: BOM, ";" e toda célula entre aspas.
function lerCsv(a) {
  const s = a.bytes.toString('utf8').replace(/^\uFEFF/, ''), linhas = [];
  let linha = [], campo = '', aspas = false;
  for (let k = 0; k < s.length; k++) {
    const ch = s[k];
    if (aspas) { if (ch !== '"') campo += ch; else if (s[k + 1] === '"') { campo += '"'; k++; } else aspas = false; }
    else if (ch === '"') aspas = true;
    else if (ch === ';') { linha.push(campo); campo = ''; }
    else if (ch === '\n') { linha.push(campo); linhas.push(linha); linha = []; campo = ''; }
    else if (ch !== '\r') campo += ch;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas;
}
const plano = (linhas) => linhas.map((l) => l.join(';')).join('\n');
async function ate(condicao, ms = 5000) {
  const fim = Date.now() + ms;
  while (!condicao()) { if (Date.now() > fim) return false; await new Promise((ok) => setTimeout(ok, 50)); }
  return true;
}
const lixo = /NaN|undefined|Infinity|\bnull\b|\[object/;
const escritas = (f) => f.chamadas.filter((x) => /\.(add|update|delete|complete)$/.test(x.metodo)).length;
const retrato = (m) => JSON.stringify({ bitrix: escritas(m.f), auditoria: m.db.get('SELECT COUNT(*) AS n FROM auditoria').n, eventos: m.db.get('SELECT COUNT(*) AS n FROM eventos').n, config: m.db.get('SELECT COUNT(*) AS n FROM config').n });

// O exemplo é criado pelo servidor; guardar a instância deixa o roteiro conferir que a tela não gravou nada nela.
function comExemplo(opcoes) {
  const guardado = {};
  return abrir({ modulos: MODULOS, ...opcoes, montar: { demo: { criar: async (o) => Object.assign(guardado, await Demo.criar({ ...o, extensoes: MODULOS })) } } })
    .then((n) => Object.assign(n, { exemplo: guardado }));
}

// Clica cada link da tela, um por um, e volta: devolve quantos são e os que não levaram ao endereço que mostram.
async function cadaLink(n) {
  const LINKS = 'main#tela a[href]', erradas = [];
  const total = await quantos(n, LINKS);
  for (let k = 0; k < total; k++) {
    const alvo = n.pagina.locator(LINKS).nth(k), destino = await alvo.getAttribute('href'), rotulo = (await alvo.innerText()).split('\n')[0];
    await alvo.click();
    if (!(await noEndereco(n, destino))) erradas.push(`${rotulo} → ${destino}`);
    await n.ir('#executiva');
  }
  return { total, erradas };
}

// A ordem da tabela pelas pílulas: confere o critério sem copiar a conta da tela.
function emOrdem(nomes, porNome, chave) {
  const l = nomes.map((x) => porNome.get(x));
  if (l.some((p) => !p)) return false;
  for (let i = 1; i < l.length; i++) if (chave(l[i - 1]) < chave(l[i])) return false;
  return true;
}

async function diretoria() {
  const n = await comExemplo({ persona: 901, rota: '#executiva' });
  try {
    const p = n.pagina, m = n.exemplo;
    const antes = retrato(m);
    const d = await api(n, '/api/executiva/painel');
    const i = d.indicadores;
    const dinheiro = (v) => fmt(n, 'dinheiro', v, 0);

    // ----- topo -----
    c.igual(await texto(n, 'main#tela h1'), `Visão executiva — ${await fmt(n, 'mes', d.mes)}`, '#executiva: título com o mês corrente');
    c.igual(await texto(n, 'main#tela .dx-cab-sobre'), 'Diretoria · acesso irrestrito', '#executiva: linha de cima do título, como na página 21');
    c.igual(await texto(n, '[data-a="executiva.exportar"]'), 'Exportar relatório', '#executiva: botão "Exportar relatório"');
    c.igual(await texto(n, '[data-a="executiva.periodo"]'), 'Período: mês atual', '#executiva: botão "Período: mês atual"');

    // ----- indicadores -----
    c.igual(await textos(n, 'main#tela .dx-kpi .dx-kpi-r'), ['Faturado no mês', 'Recebido', 'Inadimplência', 'Resultado do mês'], '#executiva: os quatro indicadores da página 21, na ordem');
    c.igual(await textos(n, 'main#tela .dx-kpi .dx-kpi-v'), [await dinheiro(i.faturado.valor), await dinheiro(i.recebido.valor), await dinheiro(i.inadimplencia.valor), await dinheiro(i.resultado.valor)], '#executiva: os valores dos indicadores são os da API');
    const subs = await textos(n, 'main#tela .dx-kpi .dx-kpi-s');
    const v = i.faturado.variacao, mesAntes = (await fmt(n, 'mes', d.mesAnterior)).split(' ')[0];
    c.igual(subs[0], v === null ? `sem faturamento em ${mesAntes} para comparar` : `${v > 0 ? '+' : v < 0 ? '−' : ''}${await fmt(n, 'pct', Math.abs(v))} vs. ${mesAntes}`, '#executiva: "Faturado no mês" compara com o mês anterior');
    c.igual(subs[1], `${await fmt(n, 'pct', i.recebido.pctDoFaturado)} do faturado · inclui multa e juros`, '#executiva: "Recebido" em % do faturado, dizendo que inclui multa e juros');
    c.igual(subs[2], `${await fmt(n, 'plural', i.inadimplencia.parceiras, 'parceira')} em mora`, '#executiva: "Inadimplência" diz quantas parceiras estão em mora');
    c.igual(subs[3], `${await fmt(n, 'pct', i.resultado.margem, 1)} · ver receitas e despesas`, '#executiva: "Resultado do mês" com a margem e o link');
    c.ok(i.inadimplencia.valor > 0 && (await p.locator('main#tela .dx-kpi').nth(2).getAttribute('class')).includes('t-vermelho'), '#executiva: inadimplência em vermelho');
    c.igual(await Promise.all([0, 1, 2].map((k) => p.locator('main#tela .dx-kpi').nth(k).getAttribute('href'))), ['#faturas', '#faturas', '#faturas'], '#executiva: faturado, recebido e inadimplência levam a Faturas e cobrança');
    c.igual(await href(n, 'main#tela .dx-kpi a'), '#dre', '#executiva: "ver receitas e despesas" leva a Receitas e despesas');

    // ----- faturamento por linha -----
    const F = '#executiva-faturamento';
    c.igual(await texto(n, `${F} h2`), 'Faturamento por linha · últimos 6 meses', '#executiva: título do gráfico');
    c.igual(await textos(n, `${F} .dx-leg span`), ['Pacote mensal', 'Honorários trabalhistas', 'Orçamentos e defesas'], '#executiva: legenda com as três linhas de receita da página (sem "Outras receitas" quando não há)');
    const meses = await Promise.all(d.meses.map((x) => fmt(n, 'mesCurto', x)));
    c.igual(await conteudos(n, `${F} text.dx-g-rx`), meses, '#executiva: os 6 meses no eixo');
    c.igual(await conteudo(n, `${F} text.dx-g-rx.forte`), meses[5], '#executiva: o mês corrente em destaque, como "Dez" na página');
    await p.click(`${F} details.dx-g-num summary`);
    c.ok(await esperar(n, (s) => document.querySelector(s).open, `${F} details.dx-g-num`), '#executiva: "Ver números" abre a tabela do gráfico');
    const numeros = await textos(n, `${F} details.dx-g-num tbody tr`);
    c.igual(numeros.length, 6, '#executiva: a tabela do gráfico tem os 6 meses');
    c.ok(numeros[4].includes(await fmt(n, 'dinheiro', d.faturamento.totais[4])), '#executiva: o total de um mês na tabela do gráfico é o da API');
    c.igual(await href(n, `${F} .executiva-elo a`), '#dre', '#executiva: o gráfico leva a Receitas e despesas');

    // ----- provisão -----
    const P = '#executiva-provisao', pv = d.provisao;
    c.igual(await texto(n, `${P} h2`), 'Provisão · próximos 30 dias', '#executiva: título da provisão');
    const provisao = await texto(n, P);
    c.ok(provisao.includes('Entradas previstas') && provisao.includes(await dinheiro(pv.entradas)), '#executiva: entradas previstas');
    c.ok(provisao.includes('Saídas previstas') && provisao.includes(await dinheiro(pv.saidas)), '#executiva: saídas previstas');
    c.ok(provisao.includes('Saldo projetado') && provisao.includes(await dinheiro(pv.saldo)), '#executiva: saldo projetado');
    const folha = pv.grupos.find((g) => g.id === 'folha');
    c.ok(folha.valor > 0 && provisao.includes(`Folha e pró-labore · ${await dinheiro(folha.valor)}`), '#executiva: as saídas abertas por grupo, como na página');
    const [trafego, aluguel] = ['trafego', 'aluguel'].map((id) => pv.grupos.find((g) => g.id === id).valor);
    c.ok(aluguel > 0 && provisao.includes(`Tráfego pago · ${await dinheiro(trafego)} · aluguel · ${await dinheiro(aluguel)}`), '#executiva: tráfego pago e aluguel dividem a mesma linha, como na página (aluguel do mês que vem, da extensão do exemplo)');
    c.igual(await p.locator(`${P} .executiva-elo a`).evaluateAll((l) => l.map((a) => a.getAttribute('href'))), ['#faturas', '#dre'], '#executiva: a provisão leva a Faturas e a Receitas e despesas');
    const alturas = await p.evaluate(() => ['executiva-faturamento', 'executiva-provisao'].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().height)));
    c.ok(Math.abs(alturas[0] - alturas[1]) <= 1, `#executiva: o gráfico e a provisão terminam na mesma altura (${alturas.join(' e ')})`);

    // ----- empresas parceiras -----
    const porNome = new Map(d.parceiras.map((x) => [x.nome, x]));
    c.igual(await texto(n, '#executiva-parceiras h2'), 'Empresas parceiras · indicações e faturamento', '#executiva: título da tabela das parceiras');
    const atual = (await fmt(n, 'mesCurto', d.mes)).toLowerCase(), anterior = await fmt(n, 'mesCurto', d.mesAnterior);
    c.igual(await textos(n, '#executiva-parceiras thead th'), ['Empresa', 'Indicações', 'Com anuência', 'Defesas', `Total ${atual}.`, `${anterior}.`, 'Variação', '6 meses', 'Faturado no mês', 'Em aberto'], '#executiva: as colunas da página 21');
    c.igual(await quantos(n, PARCEIRAS), d.parceiras.length, '#executiva: uma linha por parceira');
    const nomes = () => textos(n, `${PARCEIRAS} td:first-child`);
    c.ok(emOrdem(await nomes(), porNome, (x) => x.total), '#executiva: por padrão, ordenada pelas indicações do mês');
    c.igual(await p.locator('[data-a="executiva.ordem"][data-id="indicacoes"]').getAttribute('aria-pressed'), 'true', '#executiva: a pílula "Por indicações" vem marcada');
    const lider = (await nomes())[0], dl = porNome.get(lider);
    const celulas = await textos(n, `${PARCEIRAS}:first-child td`);
    c.igual([celulas[1], celulas[2], celulas[3], celulas[4], celulas[5]], [dl.indicacoes, dl.comAnuencia, dl.defesas, dl.total, dl.anterior].map(String), `#executiva: contagens de ${lider} iguais às da API`);
    c.igual(celulas[8], await dinheiro(dl.faturado), `#executiva: faturado de ${lider}`);
    c.igual(await quantos(n, `${PARCEIRAS} svg.dx-mini`), d.parceiras.length, '#executiva: a série de 6 meses em cada linha');
    const nova = d.parceiras.find((x) => x.nova);
    c.ok(!!nova, '#executiva: o exemplo tem a parceira nova em qualquer dia (página 21: "Bom Crédito · nova parceira")');
    if (nova) c.igual((await textos(n, `${PARCEIRAS}:has-text("${nova.nome}") td`))[6], 'nova', `#executiva: ${nova.nome} aparece como "nova" na variação`);
    const devedora = d.parceiras.find((x) => x.emAberto > 0);
    c.ok(!!devedora, '#executiva: o exemplo tem parceira com fatura vencida');
    c.igual((await textos(n, `${PARCEIRAS}:has-text("${devedora.nome}") td`))[9], await dinheiro(devedora.emAberto), `#executiva: o "Em aberto" de ${devedora.nome}`);
    c.ok(await esperar(n, () => document.querySelectorAll('#executiva-parceiras tbody tr td:last-child .t-vermelho').length > 0), '#executiva: valor em aberto em vermelho');

    await p.click('[data-a="executiva.ordem"][data-id="faturamento"]');
    c.ok(await esperar(n, () => document.querySelector('[data-a="executiva.ordem"][data-id="faturamento"]').getAttribute('aria-pressed') === 'true'), '#executiva: a pílula "Por faturamento" fica marcada');
    c.ok(emOrdem(await nomes(), porNome, (x) => x.faturado), '#executiva: "Por faturamento" ordena pelo faturado do mês');
    c.ok(await esperar(n, () => document.activeElement && document.activeElement.dataset.id === 'faturamento'), '#executiva: o foco volta para a pílula escolhida');
    await p.click('[data-a="executiva.ordem"][data-id="variacao"]');
    await esperar(n, () => document.querySelector('[data-a="executiva.ordem"][data-id="variacao"]').getAttribute('aria-pressed') === 'true');
    const porVariacao = await nomes();
    c.ok(emOrdem(porVariacao, porNome, (x) => (x.nova ? Infinity : x.variacao === null ? -Infinity : x.variacao)), '#executiva: "Por variação" põe a parceira nova e as maiores altas primeiro');
    if (nova) c.igual(porVariacao[0], nova.nome, '#executiva: a parceira nova abre a ordem por variação');
    await p.click('[data-a="executiva.ordem"][data-id="indicacoes"]');
    await esperar(n, () => document.querySelector('[data-a="executiva.ordem"][data-id="indicacoes"]').getAttribute('aria-pressed') === 'true');
    c.igual((await nomes())[0], lider, '#executiva: "Por indicações" volta à ordem do começo');

    // detalhe da parceira: clique e teclado
    await p.locator(PARCEIRAS).filter({ hasText: devedora.nome }).first().click();
    c.ok(await comModal(n), '#executiva: clicar na linha abre o detalhe da parceira');
    c.igual(await texto(n, '.dx-modal h2'), devedora.nome, '#executiva: o detalhe tem o nome da parceira');
    const detalhe = await texto(n, '.dx-modal');
    c.ok(['Situação do portal', 'Termos de conformidade', 'Indicações em 6 meses', 'Taxa de aprovação · 6 meses', 'Faturado no mês', 'Recebido', 'Em aberto (vencido)'].every((t) => detalhe.includes(t)), '#executiva: o detalhe traz portal, termos, total, ativos, aprovação, faturado, recebido e em aberto');
    c.ok(detalhe.includes(await fmt(n, 'plural', devedora.ativos, 'caso ativo', 'casos ativos')) && detalhe.includes(await fmt(n, 'dinheiro', devedora.emAberto)), '#executiva: os números do detalhe são os da API');
    c.ok(devedora.taxaAprovacao === null ? detalhe.includes('—') : detalhe.includes(await fmt(n, 'pct', devedora.taxaAprovacao)), '#executiva: a taxa de aprovação no detalhe');
    c.igual(await p.locator('.dx-modal a').evaluateAll((l) => l.map((a) => a.getAttribute('href'))), ['#faturas', '#pastas'], '#executiva: o detalhe leva a Faturas e a Pastas dos clientes');
    await p.keyboard.press('Escape');
    c.ok(await semModal(n), '#executiva: Esc fecha o detalhe');
    await p.locator(PARCEIRAS).nth(1).focus();
    await p.keyboard.press('Enter');
    c.ok(await comModal(n), '#executiva: Enter na linha também abre o detalhe');
    c.igual(await texto(n, '.dx-modal h2'), (await nomes())[1], '#executiva: o detalhe aberto pelo teclado é o da linha focada');
    await p.click('.dx-modal .dx-modal-x');
    c.ok(await semModal(n), '#executiva: o X fecha o detalhe');
    // clique duplo na linha: o segundo clique cai no fundo do modal que o primeiro abriu (o canto esquerdo da linha fica fora
    // da caixa do modal) e não pode fechá-lo
    await p.locator(PARCEIRAS).nth(2).dblclick({ position: { x: 12, y: 12 } });
    await p.waitForTimeout(400);
    c.igual(await quantos(n, '.dx-modal'), 1, '#executiva: clique duplo na linha deixa o detalhe aberto (um só)');
    c.igual(await texto(n, '.dx-modal h2'), (await nomes())[2], '#executiva: o detalhe do clique duplo é o da linha clicada');
    await p.waitForTimeout(1100);
    await p.mouse.click(5, 300);
    c.ok(await semModal(n), '#executiva: passado o clique duplo, um clique no fundo ainda fecha o detalhe');

    const csvParceiras = await n.baixar(() => p.click('[data-a="executiva.exportar.parceiras"]'));
    c.igual(csvParceiras.nome, `parceiras-${d.mes}.csv`, '#executiva: nome do arquivo das parceiras');
    const lp = lerCsv(csvParceiras), cab = lp[0].join(';');
    c.ok(cab.startsWith('Empresa;Código;Situação do portal;Termos de conformidade;Indicações;Com anuência;Defesas;') && cab.includes('Indicações em 6 meses;Casos ativos;Taxa de aprovação em 6 meses (%);Faturado no mês;Recebido;Em aberto'), `#executiva: o CSV das parceiras traz as colunas da tela e as do detalhe (${cab})`);
    c.igual(lp.length, d.parceiras.length + 1, '#executiva: o CSV das parceiras tem uma linha por parceira');
    c.ok(d.parceiras.every((x) => lp.some((l) => l[0] === x.nome)) && !lixo.test(plano(lp)), '#executiva: o CSV das parceiras tem cada parceira e nenhum valor quebrado');
    c.igual(lp.find((l) => l[0] === devedora.nome)[lp[0].indexOf('Em aberto')], String(devedora.emAberto).replace('.', ','), `#executiva: o em aberto de ${devedora.nome} no CSV`);
    c.igual(await p.locator('#executiva-parceiras .executiva-pe a').evaluateAll((l) => l.map((a) => a.getAttribute('href'))), ['#pastas', '#faturas'], '#executiva: a tabela leva a Pastas dos clientes e a Faturas');
    const pe = await texto(n, '#executiva-parceiras .executiva-pe');
    c.ok(!pe.includes('Nenhuma parceira enviou indicação') && (d.semParceira ? pe.includes(`Fora da tabela: ${await fmt(n, 'plural', d.semParceira, 'indicação recebida', 'indicações recebidas')}`) : true), '#executiva: o pé da tabela fala das indicações sem parceira, não de tabela vazia');

    // ----- alertas comerciais -----
    c.igual(await texto(n, '#executiva-alertas h2'), 'Alertas comerciais', '#executiva: título dos alertas');
    c.igual(await quantos(n, ALERTAS), d.alertas.length, '#executiva: um aviso por alerta da API');
    c.ok(d.alertas.length >= 3, '#executiva: o exemplo tem alertas de tipos diferentes');
    c.ok(d.alertas.some((x) => x.tipo === 'nova' && x.tom === 'azul'), '#executiva: o alerta azul da parceira nova (página 21)');
    const tons = await p.locator(ALERTAS).evaluateAll((l) => l.map((a) => (a.className.match(/t-(\w+)/) || [])[1]));
    c.igual(tons, d.alertas.map((x) => x.tom), '#executiva: o tom de cada alerta (vermelhos, depois laranjas e azuis)');
    const titulos = await textos(n, `${ALERTAS} .dx-ficha-n`);
    for (const [k, x] of d.alertas.entries()) {
      const que = x.tipo === 'queda' ? `queda de ${await fmt(n, 'pct', x.fatos.queda.pct)}` : x.tipo === 'nova' ? 'nova parceira' : x.tipo === 'termos_vencidos' ? 'termos vencidos'
        : x.tipo === 'mora' ? 'em mora' : x.tipo === 'termos_vencendo' ? 'termos vencendo' : 'sem aceite dos termos';
      c.ok(titulos[k].includes(que) && titulos[k].includes(x.empresa.split(' ')[0]), `#executiva: título do alerta ${k + 1} (${titulos[k]})`);
      const destino = x.fatos.mora ? '#faturas' : x.fatos.termos ? '#perfis/termos' : '#pastas';
      c.igual(await p.locator(ALERTAS).nth(k).getAttribute('href'), destino, `#executiva: o alerta ${k + 1} leva à tela onde se age sobre ele`);
    }
    const mora = d.alertas.findIndex((x) => x.tipo === 'mora');
    c.ok(mora >= 0 && (await p.locator(ALERTAS).nth(mora).innerText()).includes(await dinheiro(d.alertas[mora].fatos.mora.valor)), '#executiva: o alerta de mora diz o valor vencido');

    // ----- concentração -----
    const cc = d.concentracao;
    c.igual(await texto(n, '#executiva-concentracao h2'), 'Concentração da receita', '#executiva: título da concentração');
    c.ok((await texto(n, '#executiva-concentracao')).includes(`As 2 maiores parceiras somam ${await fmt(n, 'pct', cc.duasMaiores)} do faturamento do mês.`), '#executiva: a frase da página 21 com a soma das duas maiores');
    c.igual(await quantos(n, '#executiva-concentracao .dx-g-fatia'), Math.min(cc.partes.length, 3) + (cc.partes.length > 3 ? 1 : 0), '#executiva: a barra com as três maiores e o resto junto');
    c.ok((await texto(n, '#executiva-concentracao')).includes(`Alerta acima de ${await fmt(n, 'pct', cc.limite)} numa só`), '#executiva: a tela mostra o limite de concentração');
    c.igual(await quantos(n, '#executiva-concentracao .dx-nota'), cc.acima ? 1 : 0, '#executiva: aviso de concentração só quando a maior passa do limite');

    // ----- produtividade -----
    const pr = d.produtividade, PR = '#executiva-produtividade';
    c.igual(await texto(n, `${PR} h2`), 'Produtividade por complexidade · 30 dias úteis', '#executiva: título da produtividade');
    c.igual(await texto(n, `${PR} .executiva-hoje`), `hoje: ${await fmt(n, 'plural', pr.hoje.prazos, 'prazo')} · ${await fmt(n, 'plural', pr.hoje.concluidos, 'concluído')} · ${await fmt(n, 'plural', pr.hoje.atrasados, 'atrasado')}`, '#executiva: o resumo de hoje');
    c.igual(await textos(n, `${PR} thead th`), ['#', 'Advogado', 'Prazos N1 · N2 · N3', 'Horas-padrão', 'Horas líquidas na peça', 'Tempo indireto', 'Índice ajustado', 'Atrasados', 'Reagend.'], '#executiva: as colunas da produtividade');
    c.igual(await quantos(n, `${PR} tbody tr`), pr.linhas.length, '#executiva: um advogado por linha');
    const primeira = await textos(n, `${PR} tbody tr:first-child td`), l0 = pr.linhas[0];
    c.igual([primeira[1], primeira[2], primeira[6]], [l0.nome, `${l0.n1} · ${l0.n2} · ${l0.n3}`, `${Math.round(l0.indice * 100)}%`], '#executiva: nome, prazos por nível e índice do primeiro advogado');
    const nota = await texto(n, `${PR} .executiva-pe p`);
    c.ok(nota.includes('Índice = horas-padrão ÷ horas líquidas. Padrão: N1 2h · N2 1h30 · N3 1h.') && nota.includes('Visível só para coordenação e diretoria.'), '#executiva: a nota da página 21 sob a tabela');
    c.igual(await href(n, `${PR} .executiva-pe a`), '#publicacoes', '#executiva: a produtividade leva a Publicações e distribuição');
    const csvProd = await n.baixar(() => p.click('[data-a="executiva.exportar.produtividade"]'));
    c.igual(csvProd.nome, `produtividade-${d.hoje}.csv`, '#executiva: nome do arquivo da produtividade');
    const lpr = lerCsv(csvProd);
    c.ok(lpr[0].join(';').startsWith('#;Advogado;Prazos N1;Prazos N2;Prazos N3;') && lpr.length === pr.linhas.length + 1 && lpr[1][1] === l0.nome && !lixo.test(plano(lpr)), '#executiva: o CSV da produtividade tem uma linha por advogado');

    // ----- funil das indicações e tese trabalhista -----
    const funil = await p.locator('#executiva-funil .dx-barras-l').evaluateAll((l) => l.map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
    const esperado = [];
    for (const e of d.funil) esperado.push(`${e.rotulo} ${e.pct === null ? await fmt(n, 'numero', e.valor) : `${await fmt(n, 'numero', e.valor)} · ${await fmt(n, 'pct', e.pct)}`}`);
    c.igual(funil, esperado, '#executiva: os quatro passos do funil com a conversão sobre as recebidas');
    c.igual(await texto(n, '#executiva-funil h2'), 'Funil das indicações · mês', '#executiva: título do funil');
    c.ok(d.funil.every((e, k) => !k || (e.valor <= d.funil[k - 1].valor && e.pct <= 100)), '#executiva: cada passo do funil cabe no anterior (nunca mais de 100%)');
    c.ok((await texto(n, '#executiva-funil')).includes('Das recebidas no mês, quantas já passaram de cada etapa.'), '#executiva: o funil diz que conta as recebidas no mês');
    c.igual(await quantos(n, 'main#tela .executiva-corte'), 0, '#executiva: sem leitura cortada, sem aviso de corte');
    c.igual(await href(n, '#executiva-funil .executiva-elo a'), '#pastas', '#executiva: o funil leva a Pastas dos clientes');
    const t = d.trabalhista, trab = await texto(n, '#executiva-trabalhista');
    c.igual(await texto(n, '#executiva-trabalhista h2'), 'Tese trabalhista · mês', '#executiva: título da tese trabalhista');
    c.ok(trab.includes('Leads do tráfego pago') && trab.includes('Contratos assinados') && trab.includes(`${t.contratos} · ${await fmt(n, 'pct', t.conversao)}`), '#executiva: leads e contratos com a conversão');
    c.ok(trab.includes('Custo por contrato') && trab.includes(await fmt(n, 'dinheiro', t.custoPorContrato)), '#executiva: custo por contrato');
    c.ok(trab.includes('Processos ativos') && trab.includes(`Acordos a receber (${t.acordos.dias} dias)`) && trab.includes(await dinheiro(t.acordos.valor)), '#executiva: processos e acordos a receber');
    c.igual(await p.locator('#executiva-trabalhista .executiva-elo a').evaluateAll((l) => l.map((a) => a.getAttribute('href'))), ['#funil', '#acordos'], '#executiva: "Abrir funil trabalhista" e acordos e repasses');
    c.igual(await texto(n, '#executiva-trabalhista .executiva-elo a'), 'Abrir funil trabalhista', '#executiva: o link da página 21');

    // ----- links: só para as telas de detalhe -----
    const links = await p.locator('main#tela a[href]').evaluateAll((l) => l.map((a) => a.getAttribute('href')));
    c.ok(links.every((h) => PERMITIDOS.includes(h)), `#executiva: todo link leva a uma tela do CRM (${[...new Set(links)].join(' ')})`);
    c.ok(DETALHES.every((h) => links.includes(h)), '#executiva: há link para cada tela de detalhe (#faturas, #dre, #publicacoes, #funil, #acordos, #pastas)');
    const tituloAtual = await texto(n, 'main#tela h1');
    await p.click('main#tela .dx-kpi a[href="#dre"]');
    c.ok(await noEndereco(n, '#dre'), '#executiva: "ver receitas e despesas" abre #dre');
    await n.ir('#executiva');
    await p.click('#executiva-trabalhista .executiva-elo a[href="#funil"]');
    c.ok(await noEndereco(n, '#funil'), '#executiva: "Abrir funil trabalhista" abre #funil');
    await n.ir('#executiva');
    await p.locator(ALERTAS).nth(mora).click();
    c.ok(await noEndereco(n, '#faturas'), '#executiva: o alerta de mora abre #faturas');
    await n.ir('#executiva');
    // e todos os outros, um por um (cartões-link, alertas e os "Abrir …" de cada bloco)
    const todos = await cadaLink(n);
    c.ok(todos.total === links.length && !todos.erradas.length, `#executiva: cada link da tela (${todos.total}) abre a tela que promete ${todos.erradas.join(' | ')}`);
    c.igual(await texto(n, 'main#tela h1'), tituloAtual, '#executiva: de volta à tela');
    await imagem(n, 'executiva-901-1500.png');

    // ----- exportar relatório -----
    const rel = await n.baixar(() => p.click('[data-a="executiva.exportar"]'));
    c.igual(rel.nome, `visao-executiva-${d.mes}.csv`, '#executiva: nome do relatório');
    const lr = lerCsv(rel);
    c.igual(lr[0], ['Bloco', 'Item', 'Valor', 'Detalhe'], '#executiva: cabeçalho do relatório');
    const blocos = new Set(lr.slice(1).map((l) => l[0]));
    c.ok(['Indicadores', 'Faturamento por linha (caixa)', 'Provisão 30 dias', 'Empresas parceiras', 'Alertas comerciais', 'Concentração da receita', 'Produtividade 30 dias úteis', 'Funil das indicações', 'Tese trabalhista'].every((b) => blocos.has(b)), `#executiva: o relatório tem todos os blocos da tela (${[...blocos].join(', ')})`);
    c.ok(!lixo.test(plano(lr)), '#executiva: o relatório não tem valor quebrado');
    // clique duplo nos "Exportar": um arquivo por clique duplo
    let baixados = 0;
    const contar = () => { baixados++; };
    p.on('download', contar);
    for (const a of ['executiva.exportar', 'executiva.exportar.parceiras', 'executiva.exportar.produtividade']) await p.locator(`[data-a="${a}"]`).dblclick();
    await ate(() => baixados >= 3);
    await p.waitForTimeout(1000);
    p.off('download', contar);
    c.igual(baixados, 3, '#executiva: clique duplo em cada "Exportar" baixa o arquivo uma vez só');

    // ----- período -----
    await p.click('[data-a="executiva.periodo"]');
    c.ok(await comModal(n), '#executiva: "Período" abre a escolha do mês');
    c.igual(await quantos(n, '.dx-modal select[name="mes"] option'), d.periodos.length, '#executiva: os últimos 12 meses para escolher');
    c.igual(await p.locator('.dx-modal select[name="mes"]').inputValue(), d.mes, '#executiva: o mês aberto vem escolhido');
    await p.keyboard.press('Escape');
    c.ok(await semModal(n), '#executiva: Esc desiste da troca');
    c.igual(await p.evaluate(() => location.hash), '#executiva', '#executiva: desistir não muda o período');
    await p.locator('[data-a="executiva.periodo"]').dblclick();
    await p.waitForTimeout(400);
    c.igual(await quantos(n, '.dx-modal'), 1, '#executiva: clique duplo em "Período" deixa a escolha do mês aberta (uma só)');
    await p.keyboard.press('Escape');
    c.ok(await semModal(n), '#executiva: Esc fecha a escolha aberta pelo clique duplo');
    const outro = d.periodos[1], nomeOutro = await fmt(n, 'mes', outro);
    await p.click('[data-a="executiva.periodo"]');
    await comModal(n);
    await p.selectOption('.dx-modal select[name="mes"]', outro);
    await p.click('.dx-modal button[type="submit"]');
    c.ok(await comTexto(n, 'main#tela h1', nomeOutro), `#executiva: escolher ${nomeOutro} refaz a tela com o mês`);
    await n.pronto();
    c.igual(await p.evaluate(() => location.hash), `#executiva?mes=${outro}`, '#executiva: o período fica no endereço');
    c.igual(await texto(n, '[data-a="executiva.periodo"]'), `Período: ${nomeOutro}`, '#executiva: o botão diz o período escolhido');
    c.ok((await texto(n, 'main#tela .dx-nota')).includes(`Você está vendo ${nomeOutro}`), '#executiva: a tela avisa que inadimplência, provisão e produtividade são as de hoje');
    const dOutro = await api(n, `/api/executiva/painel?mes=${outro}`);
    c.igual(await texto(n, 'main#tela .dx-kpi .dx-kpi-v'), await dinheiro(dOutro.indicadores.faturado.valor), '#executiva: o faturado é o do mês escolhido');
    c.ok((await textos(n, '#executiva-parceiras thead th')).includes(`Total ${(await fmt(n, 'mesCurto', outro)).toLowerCase()}.`), '#executiva: a tabela das parceiras compara o mês escolhido');
    c.igual(await conteudo(n, '#executiva-faturamento text.dx-g-rx.forte'), await fmt(n, 'mesCurto', outro), '#executiva: o gráfico termina no mês escolhido');
    c.igual(await texto(n, '#executiva-funil h2'), `Funil das indicações · ${nomeOutro}`, '#executiva: o funil diz o mês');
    await p.click('main#tela .dx-nota a');
    c.ok(await noEndereco(n, '#executiva'), '#executiva: "Voltar ao mês atual" volta ao endereço sem período');
    c.ok(await comTexto(n, 'main#tela h1', await fmt(n, 'mes', d.mes)), '#executiva: de volta ao mês atual');
    c.igual(await quantos(n, 'main#tela .dx-nota'), 0, '#executiva: no mês atual não há aviso de período');

    // mês que o painel não mostra, vindo pelo endereço: diz por quê e abre o mês atual
    await p.evaluate(() => { location.hash = '#executiva?mes=2020-01'; });
    c.ok(await avisou(n, 'Período: escolha um dos últimos 12 meses.'), '#executiva: mês fora dos últimos 12 no endereço é recusado com a explicação');
    c.ok(await noEndereco(n, '#executiva'), '#executiva: e a tela volta ao mês atual');
    await n.pronto();
    c.ok(await comTexto(n, 'main#tela h1', await fmt(n, 'mes', d.mes)), '#executiva: com o título do mês atual');
    c.ok(await esperar(n, () => document.querySelectorAll('main#tela .dx-kpi').length === 4 && !document.querySelector('main#tela .dx-erro-cx')), '#executiva: a tela do mês atual inteira, sem cartão de erro');

    // ----- larguras -----
    await n.largura(1070);
    c.ok(await semTransbordo(n), '#executiva: a 1070 px nada passa da largura da tela');
    await imagem(n, 'executiva-901-1070.png');
    await n.largura(884);
    c.ok(await semTransbordo(n), '#executiva: com a área da tela em 820 px nada passa da largura');
    c.ok(await esperar(n, () => { const r = document.querySelector('#executiva-parceiras .dx-tabela-rol'); return r && r.getBoundingClientRect().right <= document.getElementById('tela').getBoundingClientRect().right + 1; }), '#executiva: a tabela das parceiras cabe no cartão (ou rola dentro dele)');
    await imagem(n, 'executiva-901-884.png');
    await n.largura(1500);

    c.igual(retrato(m), antes, '#executiva: abrir, ordenar, detalhar, exportar e trocar o período não gravam nada (Bitrix24, auditoria, eventos, parâmetros)');
    const problemas = await n.problemas([/status of 400/]);
    c.ok(!problemas.length, `#executiva: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

// Quem não é da diretoria não vê o item no menu, a tela diz que não tem acesso e o servidor responde 403.
async function semAcesso() {
  for (const [opcoes, quem] of [[{ persona: 902 }, 'persona 902 (coordenador técnico)'], [{ persona: 904 }, 'persona 904 (financeiro)'], [{ real: true, usuario: 904 }, 'colaborador 904 no CRM real']]) {
    const n = opcoes.real ? await abrir({ modulos: MODULOS, rota: '#executiva', ...opcoes }) : await comExemplo({ rota: '#executiva', ...opcoes });
    try {
      c.ok((await texto(n, 'main#tela')).includes('O seu perfil não tem acesso a #executiva'), `${quem}: a tela diz que o perfil não tem acesso`);
      c.igual(await quantos(n, 'nav#menu a[href="#executiva"]'), 0, `${quem}: o menu não mostra a Visão executiva`);
      c.igual(await statusDe(n, '/api/executiva/painel'), 403, `${quem}: o servidor recusa o painel (403)`);
      const problemas = await n.problemas([/status of 403/]);
      c.ok(!problemas.length, `${quem}: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
    } finally {
      await n.fechar();
    }
  }
}

// O CRM do cliente hoje: Bitrix24 sem negócio nenhum, só as parceiras cadastradas.
async function vazio() {
  const n = await abrir({ real: true, usuario: 901, rota: '#executiva', modulos: MODULOS });
  try {
    const p = n.pagina, d = await api(n, '/api/executiva/painel');
    c.igual(await texto(n, 'main#tela h1'), `Visão executiva — ${await fmt(n, 'mes', d.mes)}`, 'vazio: o título com o mês');
    c.igual(await textos(n, 'main#tela .dx-kpi .dx-kpi-v'), ['R$ 0', 'R$ 0', 'R$ 0', 'R$ 0'], 'vazio: indicadores zerados');
    const subs = await textos(n, 'main#tela .dx-kpi .dx-kpi-s');
    c.ok(subs[0].startsWith('sem faturamento em') && subs[1] === 'nada faturado no mês ainda' && subs[2] === 'nenhuma fatura vencida' && subs[3] === 'ver receitas e despesas', `vazio: os indicadores explicam o zero em vez de mostrar porcentagem sem base (${subs.join(' | ')})`);
    const vazios = [
      ['#executiva-faturamento', 'Aparece quando a primeira fatura for marcada como paga'],
      ['#executiva-provisao', 'Aparece quando houver fatura lançada'],
      ['#executiva-alertas', 'Nenhum alerta agora'],
      ['#executiva-concentracao', 'Aparece quando houver fatura de parceira'],
      ['#executiva-produtividade', 'Aparece quando os advogados cumprirem prazos'],
      ['#executiva-funil', 'Aparece com a primeira indicação'],
      ['#executiva-trabalhista', 'Aparece quando chegar o primeiro lead'],
      ['#executiva-recusas', 'Aparece quando a automação de follow-ups estiver ligada'],
    ];
    for (const [s, t] of vazios) c.ok((await texto(n, `${s} .dx-vazio`)).includes(t), `vazio: ${s} explica o que vai aparecer ali`);
    c.igual(await quantos(n, '#executiva-faturamento svg.dx-g-svg'), 0, 'vazio: nenhum gráfico sem número');
    c.igual(await quantos(n, PARCEIRAS), d.parceiras.length, 'vazio: as parceiras cadastradas aparecem zeradas');
    c.ok((await texto(n, '#executiva-parceiras .executiva-pe')).includes('os números se preenchem quando elas enviarem indicações pelo Portal do Parceiro'), 'vazio: a tabela zerada diz o que vai preenchê-la');
    c.ok((await textos(n, `${PARCEIRAS} td:nth-child(7)`)).every((x) => x === '—'), 'vazio: variação sem base vira "—"');
    c.igual(await href(n, '#executiva-faturamento .dx-vazio a'), '#faturas', 'vazio: o gráfico vazio leva a Faturas e cobrança');
    c.igual(await href(n, '#executiva-provisao .dx-vazio a'), '#dre', 'vazio: a provisão vazia leva a Receitas e despesas');
    c.igual(await href(n, '#executiva-produtividade .dx-vazio a'), '#publicacoes', 'vazio: a produtividade vazia leva a Publicações e distribuição');
    const todos = await cadaLink(n);
    c.ok(todos.total >= 10 && !todos.erradas.length, `vazio: cada link da tela vazia (${todos.total}) abre a tela que promete ${todos.erradas.join(' | ')}`);
    const tudo = await texto(n, 'main#tela');
    c.ok(!lixo.test(tudo), 'vazio: nenhum NaN, undefined ou null na tela');
    const rel = await n.baixar(() => p.click('[data-a="executiva.exportar"]'));
    c.ok(lerCsv(rel)[0].join(';') === 'Bloco;Item;Valor;Detalhe' && !lixo.test(plano(lerCsv(rel))), 'vazio: o relatório sai, zerado e sem valor quebrado');
    const csv = await n.baixar(() => p.click('[data-a="executiva.exportar.parceiras"]'));
    c.igual(lerCsv(csv).length, d.parceiras.length + 1, 'vazio: o CSV das parceiras sai com as cadastradas');
    await imagem(n, 'executiva-vazio-1500.png');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `vazio: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

// Bitrix24 fora do ar: a tela não mostra um painel pela metade; "Tentar de novo" carrega quando ele volta.
async function foraDoAr() {
  const n = await abrir({ real: true, usuario: 901, rota: '#executiva', modulos: MODULOS, antes: async (pagina, t) => t.f.falhar('crm.deal.list', 4) });
  try {
    const p = n.pagina;
    const erro = await texto(n, 'main#tela .dx-erro-cx');
    c.ok(erro.includes('O Bitrix24 não respondeu'), `fora do ar: a tela diz que o Bitrix24 não respondeu (${erro.replace(/\s+/g, ' ')})`);
    c.igual(await quantos(n, 'main#tela .dx-kpi'), 0, 'fora do ar: nenhum indicador pela metade');
    c.ok(await ate(() => n.f.chamadas.filter((x) => x.metodo === 'crm.deal.list').length >= 4), 'fora do ar: as quatro leituras do painel foram tentadas e falharam');
    await p.click('main#tela .dx-erro-cx [data-a="dx.recarregar"]');
    c.ok(await comTexto(n, 'main#tela h1', 'Visão executiva'), 'fora do ar: "Tentar de novo" carrega a tela quando o Bitrix24 volta');
    c.igual(await quantos(n, 'main#tela .dx-kpi'), 4, 'fora do ar: os indicadores aparecem depois de tentar de novo');
    const problemas = await n.problemas([/status of 502/]);
    c.ok(!problemas.length, `fora do ar: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

// HTML vindo do Bitrix24 (nome de parceira, título de negócio) e do banco (nome de advogado): a tela mostra como texto, nenhum
// diálogo abre, nenhum elemento nasce dele; o CSV leva o texto como está e neutraliza a fórmula.
const XSS = '<img src=x onerror=alert(1)>"><script>alert(1)</script>', FORMULA = '=HYPERLINK("https://exemplo.invalid","clique")';
async function injecao() {
  let dialogos = 0;
  const hoje = R.hojeBR(new Date()), ontem = R.somaDias(hoje, -1), agora = new Date().toISOString();
  const parceira = `Parceira ${XSS}`, advogada = `Dra. ${XSS}`;
  const n = await abrir({ real: true, usuario: 901, rota: '#executiva', modulos: MODULOS, antes: async (pagina, t) => {
    pagina.on('dialog', (x) => { dialogos++; x.dismiss().catch(() => {}); });
    const emp = t.f.empresa({ nome: parceira, cnpj: '11444777000161', codigo: 'XS', sitPortal: 'Ativa' });
    const outra = t.f.empresa({ nome: FORMULA, cnpj: '19131243000197', codigo: 'FO', sitPortal: 'Ativa' });
    for (const [empresa, quantas] of [[emp, 2], [outra, 1]]) {
      for (let i = 0; i < quantas; i++) t.f.novo('Indicações', 'Aguardando anuência do cliente', { TITLE: `Caso ${XSS}`, COMPANY_ID: empresa, ENVEM: `${hoje}T09:00:00-03:00`, TESE: 'Revisão de empréstimos', ANURESP: 'Sem resposta' });
    }
    t.f.novo('Faturas', 'Vencida', { TITLE: `Fatura ${XSS}`, COMPANY_ID: emp, OPPORTUNITY: 900, CURRENCY_ID: 'BRL', FATTIPO: 'Pacote mensal', COMPET: hoje.slice(0, 7), VENCE: ontem });
    t.db.run('UPDATE colaboradores SET nome = ? WHERE bitrix_id = ?', advogada, '905');
    const id = t.db.ins('prazos', { funil: 'Indicações', tipo: 'Réplica', nivel: 'N2', prioridade: 'P2', advogado_id: '905', advogado_nome: advogada, status: 'cumprido', data_interna: hoje, data_fatal: hoje, cumprido_em: agora, reagendamentos: 0, criado_em: agora });
    t.db.ins('tempos', { usuario_id: '905', data: hoje, categoria: 'peca', prazo_id: id, minutos: 60 });
    // orçamentos recusados pela parceira, registrados pela rotina de recuperação (crm/dominio/recusas.js)
    t.db.run("INSERT OR REPLACE INTO config (k, v) VALUES ('auto_followups', 'true')");
    for (const [i, motivo, situacao] of [[1, 'Preço', 'recuperado'], [2, 'Preço', 'aberta'], [3, 'Outro', 'perdido']]) {
      t.db.ins('recusas', { caso_id: 9000 + i, numero: `SOL-2026-90${i}`, cliente: XSS, empresa_id: emp, empresa: parceira, valor: 150000, recusado_em: agora, motivo, detalhe: XSS, situacao, criado_em: agora });
    }
  } });
  try {
    const p = n.pagina;
    c.ok((await textos(n, `${PARCEIRAS} td:first-child`)).some((x) => x.includes(parceira)), 'injeção: o nome da parceira aparece como texto na tabela');
    c.ok((await textos(n, `${ALERTAS} .dx-ficha-n`)).some((x) => x.includes(XSS)), 'injeção: e no título do alerta');
    c.ok((await textos(n, '#executiva-produtividade tbody td')).includes(advogada), 'injeção: o nome da advogada aparece como texto na produtividade');
    const criados = () => p.evaluate(() => document.querySelectorAll('img[src="x"], main#tela script, .dx-modal script').length);
    c.igual(await criados(), 0, 'injeção: nenhum <img> nem <script> nasceu dos dados');
    const rec = await texto(n, '#executiva-recusas');
    c.ok(rec.includes('Orçamentos recusados por motivo') && rec.includes('3 recusas · 1 recuperada') && /Preço\s+R\$ 3\.000,00 · 1 recuperado · 1 em recuperação\s+2/.test(rec) && /Outro\s+R\$ 1\.500,00 · 1 perdido\s+1/.test(rec), `recusas: o bloco "Orçamentos recusados por motivo" com total, valor e situação (${rec.replace(/\n/g, ' | ')})`);
    c.igual(await href(n, '#executiva-recusas .executiva-elo a'), '#indicacoes', 'recusas: o bloco leva ao Funil de indicações');
    await imagem(n, 'executiva-injecao.png');
    await p.locator(PARCEIRAS).filter({ hasText: 'Parceira <img' }).first().click();
    c.ok(await comModal(n), 'injeção: o detalhe da parceira abre');
    c.igual(await conteudo(n, '.dx-modal h2'), parceira, 'injeção: o título do detalhe é o texto do nome');
    c.igual(await criados(), 0, 'injeção: nada nasce no detalhe');
    await p.keyboard.press('Escape');
    await semModal(n);
    const csv = lerCsv(await n.baixar(() => p.click('[data-a="executiva.exportar.parceiras"]')));
    c.ok(csv.some((l) => l[0] === `'${FORMULA}`), `injeção: no CSV a fórmula vira texto (${csv.map((l) => l[0]).join(' | ')})`);
    c.ok(csv.some((l) => l[0] === parceira), 'injeção: no CSV o nome vai como texto, igual ao do Bitrix24 (planilha não interpreta HTML)');
    await p.waitForTimeout(300);
    c.igual(dialogos, 0, 'injeção: nenhum diálogo abriu');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `injeção: sem erro de JavaScript, pedido falho nem violação de CSP: ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

// Uma leitura que bate no teto de 3.000 registros: a tela diz qual e que os números podem estar incompletos, e o relatório também.
async function corte() {
  const hoje = R.hojeBR(new Date());
  const original = console.error;
  console.error = () => {};                     // o cliente do Bitrix24 registra o corte no servidor: aqui ele é esperado
  const n = await abrir({ real: true, usuario: 901, rota: '#executiva', modulos: MODULOS, antes: async (pagina, t) => {
    for (let i = 0; i < 3001; i++) t.f.novo('Faturas', 'Paga', { TITLE: `Pacote ${i}`, COMPANY_ID: t.empresas['Revisa Mais Consultoria'], OPPORTUNITY: 10, CURRENCY_ID: 'BRL', FATTIPO: 'Pacote mensal', COMPET: hoje.slice(0, 7), VENCE: hoje, PAGOEM: hoje, VLPAGO: 10 });
  } });
  try {
    const d = await api(n, '/api/executiva/painel');
    c.igual(d.cortes, ['faturas pagas desde o começo dos 6 meses'], 'corte: a API diz qual leitura foi cortada');
    const aviso = await texto(n, 'main#tela .executiva-corte .dx-nota');
    c.ok(aviso.includes('A leitura de faturas pagas desde o começo dos 6 meses passou de 3.000 registros e foi cortada') && aviso.includes('podem estar incompletos'), `corte: a tela avisa (${aviso})`);
    c.ok((await classeDe(n, 'main#tela .executiva-corte .dx-nota')).includes('t-laranja'), 'corte: o aviso é laranja');
    await imagem(n, 'executiva-corte.png');
    const rel = lerCsv(await n.baixar(() => n.pagina.click('[data-a="executiva.exportar"]')));
    c.ok(rel.some((l) => l[0] === 'Aviso' && l[1] === 'Leituras cortadas' && l[3].includes('3.000 registros')), 'corte: o relatório leva o aviso');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `corte: sem erro de JavaScript nem violação de CSP: ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
    console.error = original;
  }
}
const classeDe = (n, seletor) => n.pagina.locator(seletor).first().getAttribute('class').then((x) => x || '', () => '');

(async () => {
  for (const etapa of [diretoria, semAcesso, vazio, foraDoAr, injecao, corte]) {
    try { await etapa(); } catch (e) { c.ok(false, `${etapa.name}: ${e.stack || e.message}`); }
  }
  // Auditoria do front: no celular (390 × 844) a tela não pode rolar de lado (etiqueta, botão ou grade que passava da borda).
  try {
    const cel = await abrir({ persona: 901, rota: '#executiva', modulos: MODULOS, largura: 390, altura: 844 });
    try {
      c.igual(await cel.rolagemDeLado(['#executiva']), [], 'celular 390 × 844: nenhuma rota da tela rola de lado');
      c.ok(cel.semErros(), 'celular 390 × 844: sem erro de JavaScript: ' + cel.erros.join(' | '));
    } finally { await cel.fechar(); }
  } catch (e) { c.ok(false, `celular: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  c.fim();
})();
