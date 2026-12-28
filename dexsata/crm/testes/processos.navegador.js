'use strict';
// Roteiro de navegador dos PROCESSOS de ponta a ponta (auditoria do front): o que uma tela grava aparece na seguinte.
// Todas as telas e módulos carregados (como em produção), modo de exemplo, troca de persona no meio, voltar/avançar e recarregar.
//
//   node crm/testes/processos.navegador.js
//
//   1. publicação → prazo → pasta: a coordenação técnica distribui a réplica em #publicacoes; a Dra. Beatriz vê o prazo em
//      #prazos, abre #prazo/<id>, a pasta do caso lista o prazo; voltar, avançar e recarregar no meio.
//   2. trabalhista: o cadastro manual de um lead → #funil ("Novo lead") → lista e pasta trabalhista → #followup.
//   3. acordos → DRE: o financeiro registra o recebimento da parcela atrasada e #dre mostra os honorários a mais.
//   4. faturas → DRE: o financeiro registra o recebimento de uma fatura e #dre mostra a receita a mais.
//   5. anuência → pasta: a coordenação administrativa registra o SIM do cliente em #anuencias; a pasta muda de etapa e o
//      histórico traz a resposta.
require('./relogio');
const { abrir, conferidor } = require('./navegador');
const Demo = require('../demo');

const c = conferidor();
const V = Demo.VITRINE;
const MODAL = '.dx-modal-fundo:last-child .dx-modal';

const texto = (n, s) => n.pagina.evaluate((x) => { const e = document.querySelector(x); return e ? e.innerText.trim() : ''; }, s);
async function esperar(n, fn, arg, ms = 10000) {
  try { await n.pagina.waitForFunction(fn, arg, { timeout: ms }); return true; } catch { return false; }
}
const avisou = (n, trecho) => esperar(n, (t) => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => a.textContent.includes(t)), trecho);
const semModal = (n) => esperar(n, () => !document.querySelector('.dx-modal'));
// Abre com o exemplo inteiro (todas as telas e extensões) e guarda o exemplo criado em n.exemplo ({ f, db } do Bitrix24 de mentira).
async function comExemplo(opcoes) {
  const guardado = {};
  const n = await abrir({ ...opcoes, montar: { demo: { criar: async (o) => Object.assign(guardado, await Demo.criar(o)) } } });
  n.exemplo = guardado;
  return n;
}
const mesAtual = (n) => n.pagina.evaluate(() => window.DX.hoje().slice(0, 7));
async function persona(n, id, rota) {
  await n.pagina.goto(`${n.url}/?demo=1&persona=${id}#${rota.replace(/^#/, '')}`);
  await n.pronto();
}
async function responder(n, valores) {
  const f = n.pagina.locator(`${MODAL} form.dx-pergunta`).last();
  await f.waitFor({ timeout: 10000 });
  for (const [nome, valor] of Object.entries(valores)) await f.locator(`[name="${nome}"]`).first().fill(String(valor));
  await f.locator('button[type=submit]').click();
}
const sem = async (n, descricao) => { const p = await n.problemas(); c.ok(!p.length, `${descricao}: sem erro de JavaScript, pedido falho nem violação de CSP${p.length ? ` — ${p.join(' | ')}` : ''}`); };
// Valor do indicador (KPI) cujo rótulo começa com o texto, como número (R$ 1.234,50 → 1234.5).
const kpi = (n, rotulo) => n.pagina.evaluate((r) => {
  const k = Array.from(document.querySelectorAll('main#tela .dx-kpi')).find((x) => (x.querySelector('.dx-kpi-r') || x).innerText.trim().startsWith(r));
  if (!k) return null;
  const v = k.querySelector('.dx-kpi-v') || k;
  const m = /-?[\d.]+(,\d+)?/.exec(v.innerText.replace(/\s/g, ''));
  return m ? Number(m[0].replace(/\./g, '').replace(',', '.')) : null;
}, rotulo);

async function publicacaoPrazoPasta() {
  const n = await comExemplo({ persona: 902, rota: '#publicacoes' });
  const { pagina: p } = n, { db } = n.exemplo;
  try {
    // 1. distribuir a réplica (a publicação da vitrine)
    const alvo = `#publicacoes-pub-${V.publicacaoId}`;
    c.ok(await esperar(n, (s) => !!document.querySelector(s), alvo), 'processo 1: a publicação da vitrine está em #publicacoes');
    const antes = db.get('SELECT MAX(id) AS m FROM prazos').m;
    if (!(await p.locator(`${alvo}[data-aberta]`).count())) await p.locator(`${alvo} [data-a="publicacoes.ajustar"]`).first().click();
    await p.locator(`${alvo} form button[type=submit]`).first().click();
    c.ok(await avisou(n, 'Prazo criado: Réplica.'), 'processo 1: distribuir cria o prazo (aviso)');
    await n.pronto();
    const prazo = db.get('SELECT id, caso_id, advogado_id FROM prazos WHERE id > ? ORDER BY id DESC LIMIT 1', antes);
    c.ok(!!prazo && String(prazo.advogado_id) === '905', `processo 1: o prazo foi para a Dra. Beatriz (${JSON.stringify(prazo)})`);
    c.ok(!(await texto(n, 'main#tela')).includes(`publicacoes-pub-${V.publicacaoId}`) && !(await p.locator(`${alvo} form`).count()), 'processo 1: a publicação distribuída sai da fila de distribuição');
    await sem(n, 'processo 1 (publicações)');
    if (!prazo) return;
    // 2. a advogada vê o prazo em #prazos (todos: com o recesso, a data interna da réplica pode cair depois do mês)
    await persona(n, 905, '#prazos?periodo=todos');
    c.ok(await esperar(n, (id) => !!document.querySelector(`main#tela [data-a="prazos.abrir"][data-id="${id}"], main#tela a[href="#prazo/${id}"]`), prazo.id), 'processo 1: o prazo novo aparece em "Meus prazos" da advogada');
    // 3. abre o prazo pela lista
    await p.evaluate(() => { document.body.dataset.pronto = '0'; });
    await p.locator(`main#tela [data-a="prazos.abrir"][data-id="${prazo.id}"], main#tela a[href="#prazo/${prazo.id}"]`).first().click();
    await n.pronto();
    c.igual(await p.evaluate(() => location.hash), `#prazo/${prazo.id}`, 'processo 1: clicar no prazo abre #prazo/<id>');
    c.ok((await texto(n, 'main#tela h1')).includes('Réplica'), 'processo 1: a tela do prazo mostra a réplica');
    // 4. a pasta do caso lista o prazo
    await n.ir(`#pasta/${prazo.caso_id}/prazos`);
    c.ok(await esperar(n, (id) => !!document.querySelector(`main#tela a[href="#prazo/${id}"], main#tela [data-a="pastas.prazo"][data-id="${id}"]`), prazo.id), 'processo 1: a pasta do caso (seção Prazos) lista o prazo novo');
    // 5. voltar, avançar e recarregar no meio
    await p.evaluate(() => { document.body.dataset.pronto = '0'; history.back(); });
    await n.pronto();
    c.igual(await p.evaluate(() => location.hash), `#prazo/${prazo.id}`, 'processo 1: "voltar" do navegador volta ao prazo');
    c.ok((await texto(n, 'main#tela h1')).includes('Réplica'), 'processo 1: depois de voltar, a tela do prazo está desenhada');
    await p.evaluate(() => { document.body.dataset.pronto = '0'; history.forward(); });
    await n.pronto();
    c.igual(await p.evaluate(() => location.hash), `#pasta/${prazo.caso_id}/prazos`, 'processo 1: "avançar" vai de novo à pasta');
    await p.reload();
    await n.pronto();
    c.ok(await esperar(n, (id) => !!document.querySelector(`main#tela a[href="#prazo/${id}"], main#tela [data-a="pastas.prazo"][data-id="${id}"]`), prazo.id), 'processo 1: recarregar a página na pasta mantém a seção e o prazo novo');
    c.ok(await p.evaluate(() => document.querySelector('#menu [data-m="pastas"]').classList.contains('on')), 'processo 1: depois de recarregar, o menu acende "Pastas dos clientes"');
    await sem(n, 'processo 1 (advogada)');
  } finally { await n.fechar(); }
}

async function trabalhista() {
  const n = await comExemplo({ persona: 903, rota: '#cadastro' });
  const { pagina: p } = n;
  try {
    const F = (s) => `#cadastro-form ${s}`;
    await p.fill(F('input[name=nome]'), 'Rosana T. Vieira');
    await p.fill(F('input[name=doc]'), '508.221.347-48');
    await p.fill(F('input[name=whatsapp]'), '(51) 99820-1144');
    await p.fill(F('textarea[name=resumo]'), 'Horas extras sem pagamento por três anos; procurou o escritório pelo telefone.');
    await p.check(F('input[name=anuencia]'));
    await p.evaluate(() => { document.body.dataset.pronto = '0'; });
    await p.locator(F('button[type=submit]')).last().click();
    await n.pronto();
    c.ok(await esperar(n, () => /^#trabalhista\/\d+$/.test(location.hash)), 'processo 2: o cadastro trabalhista leva à pasta trabalhista');
    const id = Number((await p.evaluate(() => location.hash)).split('/')[1]);
    c.ok((await texto(n, 'main#tela')).includes('Rosana T. Vieira'), 'processo 2: a pasta trabalhista mostra o cliente cadastrado');
    // o comercial (dona do funil) vê o lead em "Novo lead"
    await persona(n, 906, '#funil');
    const coluna = await p.evaluate((nome) => {
      for (const col of document.querySelectorAll('main#tela .dx-qcol')) if (col.innerText.includes(nome)) return (col.querySelector('h3, .dx-qcol-t, header') || col).innerText.split('\n')[0];
      return null;
    }, 'Rosana T. Vieira');
    c.ok(!!coluna && /Novo lead/i.test(coluna), `processo 2: o lead aparece no funil, na coluna "Novo lead" (veio ${coluna})`);
    await n.ir('#trabalhista');
    c.ok((await texto(n, 'main#tela')).includes('Rosana T. Vieira'), 'processo 2: a lista da pasta trabalhista mostra o lead novo');
    await n.ir(`#trabalhista/${id}`);
    c.ok((await texto(n, 'main#tela')).includes('Rosana T. Vieira'), 'processo 2: o comercial abre a pasta do lead');
    await sem(n, 'processo 2');
  } finally { await n.fechar(); }
}

async function acordosDre() {
  const n = await comExemplo({ persona: 904, rota: '#dre' });
  const { pagina: p } = n;
  try {
    // a DRE abre no último mês fechado: o recebimento de hoje entra no mês corrente
    await n.ir(`#dre?ref=${await mesAtual(n)}`);
    const antes = await p.evaluate(() => document.querySelector('main#tela').innerText);
    const honor = (t) => { const m = /Honorários[^\n]*\n?[^\n]*?R\$\s?([\d.]+,\d\d)/.exec(t); return m ? Number(m[1].replace(/\./g, '').replace(',', '.')) : null; };
    const receita0 = await kpi(n, 'Receita');
    await n.ir('#acordos');
    await p.locator(`main#tela [data-id="${V.parcelaAtrasadaId}"]`).first().click();
    c.ok(await esperar(n, (s) => !!document.querySelector(s) && document.querySelector(s).innerText.includes('Parcela '), MODAL), 'processo 3: a parcela atrasada abre');
    await p.click(`${MODAL} [data-a="acordos.receber"]`);
    // clique duplo no "Registrar recebimento": grava uma vez só
    const f = p.locator(`${MODAL} form.dx-pergunta`).last();
    await f.waitFor({ timeout: 10000 });
    await f.locator('[name="valorPago"]').fill('3.000,00');
    const gravados = () => n.exemplo.db.get("SELECT COUNT(*) AS n FROM auditoria WHERE alvo = ? AND acao LIKE '%receb%'", `fatura:${V.parcelaAtrasadaId}`).n;
    const g0 = gravados();
    await f.locator('button[type=submit]').dblclick();
    c.ok(await avisou(n, 'Recebimento registrado'), 'processo 3: recebimento registrado em #acordos');
    c.ok(await semModal(n), 'processo 3: as janelas fecham');
    await n.pronto();
    c.igual(gravados() - g0, 1, 'processo 3: clique duplo no "Registrar recebimento" grava uma vez só (auditoria)');
    await n.ir(`#dre?ref=${await mesAtual(n)}`);
    const receita1 = await kpi(n, 'Receita');
    const depois = await p.evaluate(() => document.querySelector('main#tela').innerText);
    c.ok(receita0 != null && receita1 != null && Math.abs(receita1 - receita0 - 900) < 0.01, `processo 3: #dre soma os honorários da parcela (30% de R$ 3.000) à receita (${receita0} → ${receita1})`);
    c.ok(depois !== antes, 'processo 3: #dre mudou depois do recebimento');
    void honor;
    await sem(n, 'processo 3');
  } finally { await n.fechar(); }
}

async function faturasDre() {
  const n = await comExemplo({ persona: 904, rota: '#dre' });
  const { pagina: p } = n;
  try {
    await n.ir(`#dre?ref=${await mesAtual(n)}`);
    const receita0 = await kpi(n, 'Receita');
    await n.ir('#faturas');
    const linha = `main#tela [data-id="${V.faturaVencidaId}"]`;
    c.ok(await esperar(n, (s) => !!document.querySelector(s), linha), 'processo 4: a fatura vencida está em #faturas');
    await p.locator(linha).first().click();
    c.ok(await esperar(n, () => !!document.querySelector('.dx-modal')), 'processo 4: a fatura abre');
    const receber = p.locator(`${MODAL} [data-a="faturas.receber"]`);
    if (await receber.count()) await receber.first().click();
    const f = p.locator(`${MODAL} form`).last();
    await f.waitFor({ timeout: 10000 });
    const valor = await f.locator('[name="valorPago"]').inputValue().catch(() => '');
    await f.locator('button[type=submit]').click();
    c.ok(await avisou(n, 'ecebimento registrado') || await avisou(n, 'paga'), 'processo 4: recebimento registrado em #faturas');
    c.ok(await semModal(n), 'processo 4: as janelas fecham');
    await n.ir(`#dre?ref=${await mesAtual(n)}`);
    const receita1 = await kpi(n, 'Receita');
    const pago = Number(String(valor).replace(/\./g, '').replace(',', '.'));
    c.ok(receita0 != null && receita1 != null && Math.abs(receita1 - receita0 - pago) < 0.01, `processo 4: #dre soma à receita o valor recebido (${receita0} → ${receita1}; pago ${valor})`);
    await sem(n, 'processo 4');
  } finally { await n.fechar(); }
}

async function anuenciaPasta() {
  const n = await comExemplo({ persona: 903, rota: '#anuencias' });
  const { pagina: p } = n;
  try {
    const etapaAntes = (n.exemplo.f.negocios.get(V.casoAnuenciaId) || {}).STAGE_ID;
    await n.ir(`#pasta/${V.casoAnuenciaId}`);
    const topo0 = await texto(n, 'main#tela .dx-cab');
    c.ok(topo0.includes('Aguardando anuência'), `processo 5: a pasta de João P. Lima está em "Aguardando anuência" (veio ${topo0.replace(/\n/g, ' ').slice(0, 160)})`);
    await n.ir('#anuencias');
    await p.locator('#anuencias-anuencias [data-a="anuencias.anuencia"]', { hasText: 'João P. Lima' }).first().click();
    c.ok(await esperar(n, (s) => !!document.querySelector(s), `${MODAL} [data-a="anuencias.resposta"]`), 'processo 5: a anuência de João abre');
    await p.click(`${MODAL} [data-a="anuencias.resposta"]`);
    await p.locator(`${MODAL} input[name="resposta"][value="sim"]`).check();
    await p.fill(`${MODAL} textarea[name="como"]`, 'Respondeu SIM no WhatsApp do escritório às 10h05.');
    await p.locator(`${MODAL} button[type=submit]`).last().click();
    c.ok(await avisou(n, 'Anuência registrada'), 'processo 5: SIM registrado em #anuencias');
    await n.pronto();
    c.ok(!(await texto(n, '#anuencias-anuencias')).includes('João P. Lima'), 'processo 5: João sai das anuências pendentes');
    const etapaDepois = (n.exemplo.f.negocios.get(V.casoAnuenciaId) || {}).STAGE_ID;
    c.ok(etapaDepois && etapaDepois !== etapaAntes, `processo 5: o caso mudou de etapa no Bitrix24 (${etapaAntes} → ${etapaDepois})`);
    await n.ir(`#pasta/${V.casoAnuenciaId}`);
    const topo1 = await texto(n, 'main#tela .dx-cab');
    c.ok(!topo1.includes('Aguardando anuência'), `processo 5: a pasta já não diz "Aguardando anuência" (veio ${topo1.replace(/\n/g, ' ').slice(0, 160)})`);
    await n.ir(`#pasta/${V.casoAnuenciaId}/historico`);
    c.ok((await texto(n, 'main#tela')).includes('Respondeu SIM no WhatsApp do escritório'), 'processo 5: o histórico da pasta traz a resposta registrada em #anuencias');
    await sem(n, 'processo 5');
  } finally { await n.fechar(); }
}

(async () => {
  for (const [nome, parte] of [['publicação → prazo → pasta', publicacaoPrazoPasta], ['trabalhista', trabalhista], ['acordos → DRE', acordosDre], ['faturas → DRE', faturasDre], ['anuência → pasta', anuenciaPasta]]) {
    try { await parte(); } catch (e) { c.ok(false, `${nome}: o roteiro parou — ${String((e && e.stack) || e).split('\n').slice(0, 3).join(' ')}`); }
  }
  c.fim();
})();
