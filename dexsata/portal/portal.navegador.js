'use strict';
// Roteiro de navegador do Portal do Parceiro (portal/public/index.html), no Chromium, com o Bitrix24 de mentira.
// Sobe o portal em memória, libera a parceira por /interno/parceira, abre o convite e percorre pelo navegador TODAS as funções
// da parceira: senha, entrada, bloqueio, saída, sessão vencida, cada tela e aba, indicação (rascunho, PDF por item, não se aplica,
// aceites), defesa, conversa e ações do caso, prazos, chamados, faturas, materiais, equipe, avisos, monitorados e troca de senha.
// Confere também o que a tela grava (no Bitrix24 de mentira e no banco), rede caindo, 503, upload interrompido, sessão vencida
// no meio de um envio, clique duplo, Enter/Esc, layout em 390 × 844 e 1366 × 768, e mede a VELOCIDADE com 4G lento emulado.
//
//   node portal/portal.navegador.js                    tudo (funções, processo e velocidade)
//   node portal/portal.navegador.js --so-velocidade    só a medição de velocidade
//   PORTAL_DIR=/outra/copia/portal node portal/portal.navegador.js --so-velocidade   mede outra cópia do portal (antes/depois)
//   PORTAL_IMAGENS=/pasta  guarda imagens das telas em 390 e 1366
const SEGREDO = 'segredo-interno-de-teste-com-mais-de-32-caracteres';
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const DIR = process.env.PORTAL_DIR ? path.resolve(process.env.PORTAL_DIR) : __dirname;
const { criarApp } = require(path.join(DIR, 'server'));
const Falso = require(path.join(DIR, 'bitrix-falso'));
const Bitrix = require(path.join(DIR, 'bitrix'));
const IDS = require('../bitrix/ids.json');
const IMAGENS = process.env.PORTAL_IMAGENS || '';
const SO_VELOCIDADE = process.argv.includes('--so-velocidade');

// ---------------------------------------------------------------- conferidor
let total = 0; const falhas = [];
const ok = (cond, desc) => { total += 1; if (!cond) { falhas.push(desc); console.log(`FALHA: ${desc}`); } return Boolean(cond); };
const igual = (obtido, esperado, desc) => ok(JSON.stringify(obtido) === JSON.stringify(esperado), `${desc} (esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)})`);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const PDF = (t = 'teste') => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n% ${t}\ntrailer<<>>\n%%EOF\n`, 'latin1');
const EMPRESA = 7, SENHA = 'SenhaForte123', EMAIL = 'admin@prado.test';
const dx = (c) => `UF_CRM_DX_${c}`;
const hojeMais = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

// ---------------------------------------------------------------- portal + Bitrix24 de mentira
async function subir({ atraso = 0 } = {}) {
  const f = Falso.criar(), conta = {};
  const buscar = async (url, o) => { const m = String(url).split('/').pop(); conta[m] = (conta[m] || 0) + 1; if (atraso) await dormir(atraso); return f.buscar(url, o); };
  const bx = Bitrix.criar('https://falso/rest/1/x/', buscar, { esperas: [5, 5, 5] });
  const app = criarApp({ banco: ':memory:', bitrix: bx, tokenInterno: SEGREDO, cookieSeguro: false });
  await new Promise((r) => app.servidor.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.servidor.address().port}`;
  const interno = async (caminho, corpo) => {
    const r = await fetch(base + caminho, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DX-Interno': SEGREDO }, body: JSON.stringify(corpo) });
    return r.json();
  };
  return { f, bx, conta, app, base, interno, fechar: () => new Promise((r) => { app.servidor.closeAllConnections?.(); app.servidor.close(() => { app.db.close(); r(); }); }) };
}

// Carteira de exemplo da parceira 7: casos em várias etapas, defesas captadas, prazos, faturas, chamado, material e conversa.
function semear(t) {
  const { f } = t, E = EMPRESA, S = {};
  f.empresas.set(E, { ID: E, TITLE: 'Auto Center Prado Ltda', COMPANY_TYPE: 'PARTNER', [dx('CODIGO')]: 'PAR-007', UF_CRM_CNPJ: '11222333000181', [dx('DOCSMONIT')]: [] });
  const contato = (nome, sobre, cpf) => { const id = f.seq(); f.contatos.set(id, { ID: id, NAME: nome, LAST_NAME: sobre, [IDS.camposReaproveitados.contatoCpf]: cpf }); return id; };
  const ana = contato('Ana', 'Souza Prado', '52998224725'), bruno = contato('Bruno', 'Lima', '11144477735'), carla = contato('Carla', 'Dias', '39053344705');
  const caso = (etapa, campos) => f.novo('Indicações', etapa, E, campos);
  S.ativo = caso('Protocolada · processo ativo', { TITLE: 'Ana — veículos', CONTACT_ID: ana, [dx('TESE')]: f.lista('TESE', 'Revisão de veículos'), [dx('NUMERO')]: 'SOL-2026-0101', [dx('PROCESSO')]: '5001234-56.2026.8.21.0001', [dx('FASE')]: f.lista('FASE', 'Citação'), [dx('FASEEM')]: hojeMais(-2), [dx('ADVOGADO')]: '905', [dx('ENVEM')]: hojeMais(-20), [dx('PARTECONT')]: 'Banco Alfa S.A.', [dx('PROTEM')]: hojeMais(-15), [dx('RESUMO')]: 'Financiamento com juros acima da média.' });
  S.orc = caso('Orçamento para aprovar', { TITLE: 'Bruno — agro', CONTACT_ID: bruno, [dx('TESE')]: f.lista('TESE', 'Agronegócio'), [dx('NUMERO')]: 'SOL-2026-0102', [dx('ORCVALOR')]: '1500|BRL', [dx('ENVEM')]: hojeMais(-5) });
  S.orc2 = caso('Orçamento para aprovar', { TITLE: 'Carla — imóveis', CONTACT_ID: carla, [dx('TESE')]: f.lista('TESE', 'Revisão de imóveis'), [dx('NUMERO')]: 'SOL-2026-0103', [dx('ORCVALOR')]: '2300|BRL', [dx('ENVEM')]: hojeMais(-4) });
  S.devolvida = caso('Devolvida · complementar documentos', { TITLE: 'Carla — empréstimo', CONTACT_ID: carla, [dx('TESE')]: f.lista('TESE', 'Revisão de empréstimos'), [dx('NUMERO')]: 'SOL-2026-0104', [dx('ENVEM')]: hojeMais(-9), [dx('ADVOGADO')]: '905',
    [dx('CHECKLIST')]: JSON.stringify(Object.fromEntries(require('../lib/regras').checklist('revisional').slice(1).map((i) => [i.item, { situacao: 'nao_aplica', arquivos: [], justificativa: 'Não se aplica a este cliente.' }]))) });
  const defesa = (n, autor) => caso('Captado · novo', { TITLE: `Defesa ${n}`, [dx('TESE')]: f.lista('TESE', 'Defesa da empresa'), [dx('NUMERO')]: `SOL-2026-02${n}`, [dx('PROCESSO')]: `500000${n}-11.2026.8.21.0001`, [dx('AUTOR')]: autor, [dx('TIPOACAO')]: 'Cobrança', [dx('TRIBUNAL')]: 'TJRS · 1ª Vara Cível', [dx('CAPTEM')]: hojeMais(-1), [dx('CONTRA')]: f.lista('CONTRA', 'CNPJ da empresa'), [dx('DOCMONIT')]: '11.222.333/0001-81', [dx('ORIGEM')]: f.lista('ORIGEM', 'Defesa captada'), [dx('PRZDEFESA')]: hojeMais(12) });
  S.def1 = defesa(1, 'João Autor'); S.def2 = defesa(2, 'Pedro Autor'); S.def3 = defesa(3, 'Lia Autora');
  for (let i = 0; i < 6; i++) caso(i % 2 ? 'Aguardando anuência do cliente' : 'Com o advogado · conferência', { TITLE: `Extra ${i}`, CONTACT_ID: [ana, bruno, carla][i % 3], [dx('TESE')]: f.lista('TESE', 'Revisão de empréstimos'), [dx('NUMERO')]: `SOL-2026-03${i}`, [dx('ENVEM')]: hojeMais(-i) });
  const prazo = (etapa, titulo, itens, vence) => f.novo('Diligências da parceira', etapa, E, { TITLE: titulo, [dx('CASO')]: S.ativo, [dx('PEDIDO')]: `Pedido: ${titulo}`, [dx('ITENS')]: itens, [dx('VENCE')]: vence });
  S.p1 = prazo('Novo · dar ciência', 'Extrato atualizado', ['Extrato bancário', 'Contrato assinado'], hojeMais(5));
  S.p2 = prazo('Novo · dar ciência', 'Comprovante de residência', ['Comprovante'], hojeMais(2));
  S.p3 = prazo('Cumprido e baixado', 'Procuração', ['Procuração'], hojeMais(-10));
  S.f1 = f.novo('Faturas', 'A vencer', E, { TITLE: 'Pacote mensal dezembro', OPPORTUNITY: 890, [dx('FATTIPO')]: f.lista('FATTIPO', 'Pacote mensal'), [dx('VENCE')]: hojeMais(8), [dx('COMPET')]: '12/2026', [dx('BOLETO')]: 'https://boleto.exemplo/abc', [dx('PIX')]: '00020126PIXDEXSATA' });
  S.f2 = f.novo('Faturas', 'Paga', E, { TITLE: 'Pacote mensal novembro', OPPORTUNITY: 890, [dx('FATTIPO')]: f.lista('FATTIPO', 'Pacote mensal'), [dx('VENCE')]: `${new Date().getFullYear()}-01-10`, [dx('PAGOEM')]: `${new Date().getFullYear()}-01-09`, [dx('COMPET')]: '01/2026' });
  S.ch1 = f.novo('Chamados', 'Respondido', E, { TITLE: 'Dúvida sobre a fatura', [dx('NUMERO')]: 'CH-0001', [dx('DESTINO')]: f.lista('DESTINO', 'Financeiro'), [dx('RESP1EM')]: hojeMais(-1) });
  f.comentarios.push({ ID: f.seq(), CREATED: new Date(Date.now() - 86400000).toISOString(), AUTHOR_ID: 905, ENTITY_ID: S.ch1, ENTITY_TYPE: 'deal', COMMENT: `${Bitrix.MARCA_DEXSATA} A fatura vence dia 10.` });
  f.comentarios.push({ ID: f.seq(), CREATED: new Date(Date.now() - 3600000).toISOString(), AUTHOR_ID: 905, ENTITY_ID: S.ativo, ENTITY_TYPE: 'deal', COMMENT: `${Bitrix.MARCA_DEXSATA} Processo distribuído, aguardando citação.` });
  const mid = f.seq(), bytes = PDF('material');
  f.arquivos.set(mid, { ID: mid, NAME: 'Guia do parceiro.pdf', TYPE: 'file', SIZE: bytes.length, PAI: IDS.drive['Materiais do portal'], bytes, DOWNLOAD_URL: `https://falso/baixar/${mid}` });
  S.material = mid;
  return S;
}
const etapa = (t, id) => { const d = t.f.negocios.get(Number(id)); if (!d) return ''; const [c, e] = String(d.STAGE_ID).split(':E'); const fun = Object.entries(IDS.funis).find(([, v]) => `C${v}` === c)[0]; return require('../bitrix/funis.json').find((x) => x.nome === fun).etapas[Number(e)].nome; };

// ---------------------------------------------------------------- navegador
async function novaPagina(navegador, t, { largura = 1366, altura = 768, contexto } = {}) {
  const ctx = contexto || await navegador.newContext({ viewport: { width: largura, height: altura }, acceptDownloads: true, locale: 'pt-BR' });
  const p = await ctx.newPage();
  const erros = [], respostas = [], dialogos = [];
  p.on('pageerror', (e) => erros.push(`exceção: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) erros.push(`console: ${m.text()}`); });
  p.on('response', (r) => { if (r.url().includes('/api/')) respostas.push({ url: r.url().replace(t.base, ''), status: r.status(), metodo: r.request().method() }); });
  const fila = [];
  p.on('dialog', async (d) => { const r = fila.shift(); dialogos.push(`${d.type()}: ${d.message()}`); if (!r) { erros.push(`diálogo inesperado: ${d.message()}`); return d.dismiss(); } return r.aceitar === false ? d.dismiss() : d.accept(r.texto); });
  return { p, ctx, erros, respostas, dialogos, responder: (...r) => fila.push(...r), filaDialogos: fila };
}
const pronto = (p, ms = 15000) => p.waitForFunction(() => document.body.dataset.pronto === '1', null, { timeout: ms }).then(() => true, () => false);
// um CPF válido diferente a cada chamada
let nCpf = 0;
function cpfNovo() { const d = [...String(100200300 + ++nCpf)].map(Number); for (const n of [10, 11]) { const s = d.reduce((a, x, i) => a + x * (n - i), 0) * 10 % 11; d.push(s === 10 ? 0 : s); } return d.join(''); }
async function ir(p, h) { await p.evaluate((x) => { document.body.dataset.pronto = '0'; ir(x); }, h); return pronto(p); }
async function recarrega(p, acao) { await p.evaluate(() => { document.body.dataset.pronto = '0'; }); await acao(); return pronto(p); }
const limparAviso = (p) => p.evaluate(() => { const e = document.getElementById('toast'); e.style.display = 'none'; e.textContent = ''; });
const avisou = (p, trecho, ms = 10000) => p.waitForFunction((x) => { const e = document.getElementById('toast'); return e.style.display === 'block' && e.textContent.includes(x); }, trecho, { timeout: ms }).then(() => true, () => false);
const textoAviso = (p) => p.evaluate(() => document.getElementById('toast').textContent).catch(() => '(sem a página do portal)');
const texto = (p, s) => p.locator(s).first().innerText({ timeout: 3000 }).then((x) => x.replace(/\u00a0/g, ' '), () => '');
const titulo = (p) => texto(p, '#tela h1');
const temTexto = (p, s, x, ms = 8000) => p.waitForFunction(([a, b]) => { const e = document.querySelector(a); return !!e && e.innerText.includes(b); }, [s, x], { timeout: ms }).then(() => true, () => false);
const hash = (p) => p.evaluate(() => location.hash);
async function escolher(p, clicar, arquivo) {
  const [fc] = await Promise.all([p.waitForEvent('filechooser', { timeout: 5000 }), clicar()]);
  await fc.setFiles({ name: arquivo.nome, mimeType: arquivo.tipo || 'application/pdf', buffer: arquivo.bytes });
}
async function baixar(p, clicar) {
  const [d] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }), clicar()]);
  const caminho = await d.path(); return { nome: d.suggestedFilename(), bytes: fs.readFileSync(caminho) };
}
const transborda = (p) => p.evaluate(() => {
  const larg = document.documentElement.clientWidth, fora = [];
  if (document.scrollingElement.scrollWidth > larg + 1) fora.push(`página ${document.scrollingElement.scrollWidth}>${larg}`);
  for (const el of document.querySelectorAll('#tela *')) {
    const r = el.getBoundingClientRect();
    if (r.width && r.right > larg + 1 && !el.closest('.tb,.kb') && getComputedStyle(el).position !== 'fixed') { fora.push(`${el.tagName.toLowerCase()}.${el.className || ''} ${Math.round(r.right)}>${larg}`); if (fora.length > 4) break; }
  }
  return fora;
});
async function imagem(p, nome) { if (IMAGENS) { fs.mkdirSync(IMAGENS, { recursive: true }); await p.screenshot({ path: path.join(IMAGENS, nome), fullPage: true }); } }

// Convite pelo navegador: abre o link, cria a senha e volta à entrada.
async function aceitarConvite(p, t, token, senha = SENHA) {
  await p.goto(`${t.base}/#convite=${token}`);
  await p.waitForSelector('[data-f=convite]');
  await p.fill('[name=senha]', senha); await p.fill('[name=senha2]', senha);
  await p.click('[data-f=convite] button');
  return temTexto(p, '#login', 'Senha criada');
}
async function entrar(p, t, email = EMAIL, senha = SENHA) {
  if (!(await p.locator('[data-f=entrar]').count())) { await p.goto(`${t.base}/`); await p.waitForSelector('[data-f=entrar]'); }
  await p.fill('[name=email]', email); await p.fill('[name=senha]', senha);
  await p.evaluate(() => { document.body.dataset.pronto = '0'; });
  await p.press('[name=senha]', 'Enter');
  return pronto(p);
}

// ================================================================ 1) FUNÇÕES + 2) PROCESSO
async function funcoes(navegador) {
  const t = await subir(), S = semear(t);
  const adm = await t.interno('/interno/parceira', { empresaId: EMPRESA, nome: 'Paula Prado', email: EMAIL });
  ok(adm.convite, 'interno: parceira liberada com convite');
  const n = await novaPagina(navegador, t), { p } = n;
  const naoTratados = () => n.respostas.filter((r) => r.status >= 500);
  try {
    // ----- convite -----
    await p.goto(`${t.base}/#convite=${adm.convite}`);
    ok(await temTexto(p, '#login', 'Paula Prado'), 'convite: mostra o nome da pessoa');
    await p.fill('[name=senha]', 'SenhaForte123'); await p.fill('[name=senha2]', 'SenhaForte124');
    await p.click('[data-f=convite] button');
    ok(await avisou(p, 'As senhas não são iguais'), 'convite: senhas diferentes avisam');
    await limparAviso(p);
    await p.fill('[name=senha]', 'curta'); await p.fill('[name=senha2]', 'curta');
    await p.click('[data-f=convite] button');
    ok(await p.evaluate(() => !document.querySelector('[name=senha]').checkValidity()), 'convite: senha curta barrada pelo próprio formulário');
    await p.fill('[name=senha]', 'senhasemnumero'); await p.fill('[name=senha2]', 'senhasemnumero');
    await p.click('[data-f=convite] button');
    ok(await avisou(p, 'letras e números'), 'convite: senha sem número recusada com mensagem clara');
    await limparAviso(p);
    await p.fill('[name=senha]', SENHA); await p.fill('[name=senha2]', SENHA);
    await p.click('[data-f=convite] button');
    ok(await temTexto(p, '#login', 'Senha criada'), 'convite: senha criada e volta à entrada');
    igual(await hash(p), '', 'convite: o link sai da barra de endereço');
    await p.goto(`${t.base}/#convite=${adm.convite}`);
    ok(await temTexto(p, '#login', 'não vale mais'), 'convite: link usado não vale de novo');

    // ----- entrada: errada, certa -----
    await p.goto(`${t.base}/`); await p.waitForSelector('[data-f=entrar]');
    await p.fill('[name=email]', EMAIL); await p.fill('[name=senha]', 'errada12345');
    await p.press('[name=senha]', 'Enter');
    ok(await avisou(p, 'E-mail ou senha incorretos'), 'entrar: senha errada avisa (Enter envia)');
    ok(await entrar(p, t), 'entrar: senha certa abre o portal');
    ok(/^(Bom dia|Boa tarde|Boa noite), \S+/.test(await titulo(p)) && !(await titulo(p)).includes('Auto Center') && (await texto(p, '#tela')).includes('Auto Center Prado'), `painel: saudação com o nome da pessoa e a empresa embaixo (veio ${await titulo(p)})`);

    // ----- painel -----
    const painel = await texto(p, '#tela');
    ok(painel.includes('2 prazo(s) aguardando ação'), 'painel: alerta dos prazos novos');
    ok(painel.includes('3 novo(s) processo(s)'), 'painel: alerta das defesas captadas');
    ok(painel.includes('Orçamento para aprovar · SOL-2026-0102') && painel.includes('R$ 1.500,00'), 'painel: orçamento para aprovar com valor');
    ok(await p.locator('#tela table tr.lk').count() >= 5, 'painel: lista de indicações');
    ok(painel.includes('Pacote mensal dezembro'), 'painel: faturas');
    ok(painel.includes('Ana Souza Prado'), 'painel: fase processual com o cliente ativo');
    igual(await texto(p, '[data-b=prazos]'), '2', 'menu: selo de prazos novos');
    igual(await texto(p, '[data-b=defesas]'), '3', 'menu: selo de defesas captadas');
    await recarrega(p, () => p.click('[data-a=filtro][data-v=anuencia]'));
    igual(await p.locator('#tela table tr.lk').count(), 3, 'painel: filtro "Aguardando anuência"');
    await recarrega(p, () => p.click('[data-a=filtro][data-v=todas]'));
    await p.fill('[data-f=buscar] [name=q]', 'Ana');
    await recarrega(p, () => p.press('[data-f=buscar] [name=q]', 'Enter'));
    igual(await hash(p), '#carteira', 'painel: busca leva à carteira');
    ok((await texto(p, '#tela')).includes('Ana Souza Prado') && !(await texto(p, '#tela table')).includes('Bruno Lima'), 'carteira: filtrada pela busca do painel');
    await p.fill('[data-f=fcarteira] [name=q]', '529.982.247-25');
    await recarrega(p, () => p.press('[data-f=fcarteira] [name=q]', 'Enter'));
    ok((await texto(p, '#tela table')).includes('Ana Souza Prado') && !(await texto(p, '#tela table')).includes('Bruno'), 'carteira: busca pelo CPF completo acha só o cliente');
    await p.fill('[data-f=fcarteira] [name=q]', '');
    await recarrega(p, () => p.press('[data-f=fcarteira] [name=q]', 'Enter'));
    await recarrega(p, () => p.selectOption('[data-f=fcarteira] [name=tipo]', 'defesa'));
    ok((await texto(p, '#tela table')).includes('João Autor') && !(await texto(p, '#tela table')).includes('Ana Souza'), 'carteira: filtro só defesas');
    const csvC = await baixar(p, () => p.click('[data-a=exportar][data-t=carteira]'));
    ok(csvC.nome === 'carteira-dexsata.csv' && csvC.bytes.toString('utf8').includes('João Autor'), 'carteira: exportação em CSV');
    await recarrega(p, () => p.selectOption('[data-f=fcarteira] [name=tipo]', ''));

    // ----- alertas novos, sino e preferências -----
    await ir(p, 'painel');
    ok(await temTexto(p, '#alertas', '2 resposta(s) da DEXSATA'), 'painel: respostas da DEXSATA no caso e no chamado');
    const al = await texto(p, '#alertas');
    ok(al.includes('1 caso(s) esperando documentos') && al.includes('SOL-2026-0104'), 'painel: caso devolvido pede documentos');
    ok(al.includes('CH-0001') && al.includes('SOL-2026-0101'), 'painel: as respostas dizem onde estão');
    const sino = async () => Number(await texto(p, '#nsino')), sino0 = await sino();
    await ir(p, `caso/${S.ativo}`); await ir(p, 'painel'); await dormir(500);
    ok((await texto(p, '#alertas')).includes('2 resposta(s)'), 'painel: abrir o resumo do caso não dá a mensagem por lida');
    await ir(p, `caso/${S.ativo}/observacoes`); await dormir(300); await ir(p, `suporte/${S.ch1}`); await ir(p, 'painel'); await dormir(500);
    ok(!(await texto(p, '#alertas')).includes('resposta(s) da DEXSATA'), 'painel: resposta lida sai dos alertas');
    ok(await sino() <= sino0 - 2, 'painel: o sino acompanha as respostas lidas');
    await ir(p, 'prazos'); await p.uncheck('[data-f=avisos] [name=orcamento]'); await p.click('[data-f=avisos] button'); await dormir(300); await ir(p, 'painel'); await dormir(300);
    ok(!(await texto(p, '#alertas')).includes('Orçamento para aprovar'), 'preferências: orçamento desligado sai do painel');
    ok((await texto(p, '#alertas')).includes('3 novo(s) processo(s)'), 'preferências: processo contra a empresa aparece sempre');
    await ir(p, 'prazos'); await p.check('[data-f=avisos] [name=orcamento]'); await p.click('[data-f=avisos] button'); await dormir(300);

    // cliente que respondeu NÃO, fatura vencida e a conta das reprovadas
    const nao = t.f.novo('Indicações', 'Cliente respondeu NÃO', EMPRESA, { TITLE: 'Não', [dx('TESE')]: t.f.lista('TESE', 'Agronegócio'), [dx('NUMERO')]: 'SOL-2026-0901', [dx('ENVEM')]: hojeMais(-3) });
    t.f.novo('Indicações', 'Reprovada', EMPRESA, { TITLE: 'Rep', [dx('TESE')]: t.f.lista('TESE', 'Agronegócio'), [dx('NUMERO')]: 'SOL-2026-0902', [dx('ENVEM')]: hojeMais(-3) });
    const fv = t.f.novo('Faturas', 'Vencida', EMPRESA, { TITLE: 'Fatura atrasada', OPPORTUNITY: 100, [dx('FATTIPO')]: t.f.lista('FATTIPO', 'Pacote mensal'), [dx('VENCE')]: hojeMais(-4) });
    await ir(p, 'painel'); await p.reload(); await temTexto(p, '#alertas', 'respondeu(ram) NÃO');
    const al2 = await texto(p, '#alertas');
    ok(al2.includes('1 cliente(s) respondeu(ram) NÃO') && al2.includes('SOL-2026-0901'), 'painel: aviso do cliente que respondeu NÃO');
    ok(al2.includes('1 fatura(s) vencida(s)') && al2.includes('Fatura atrasada'), 'painel: aviso de fatura vencida');
    ok(/1\s*Reprovadas/.test(await texto(p, '#tela .g6')), 'painel: indicador conta só as reprovadas');
    if (IMAGENS) { for (const w of [1366, 390]) { await p.setViewportSize({ width: w, height: 900 }); await dormir(200); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `painel: sem rolagem lateral em ${w}`); await p.screenshot({ path: path.join(IMAGENS, `painel-alertas-${w}.png`), fullPage: true }); } await p.setViewportSize({ width: 1366, height: 900 }); }
    await recarrega(p, () => p.click('[data-a=filtro][data-v=reprovadas]'));
    igual(await p.locator('#tela table tr.lk').count(), 1, 'painel: filtro "Reprovadas" bate com o indicador');
    await recarrega(p, () => p.click('[data-a=filtro][data-v=outras]'));
    ok((await texto(p, '#tela table')).includes('SOL-2026-0901'), 'painel: "Outras encerradas" mostra quem respondeu NÃO');
    await recarrega(p, () => p.click('[data-a=filtro][data-v=todas]'));
    await ir(p, `caso/${nao}`); await ir(p, 'painel'); await dormir(500);
    ok(!(await texto(p, '#alertas')).includes('NÃO'), 'painel: caso aberto sai do aviso do NÃO');
    t.f.negocios.delete(nao); t.f.negocios.delete(fv); await p.reload(); await p.waitForSelector('#alertas');

    // ----- orçamento pelo painel (Recusar cancelado; Aprovar) -----
    await ir(p, 'painel');
    n.responder({ aceitar: false });
    await p.click(`[data-a=acao][data-id="${S.orc}"][data-ac=aprovar-orcamento]`);
    await dormir(300);
    igual(etapa(t, S.orc), 'Orçamento para aprovar', 'painel: cancelar a confirmação não aprova');
    n.responder({});
    await recarrega(p, () => p.click(`[data-a=acao][data-id="${S.orc}"][data-ac=aprovar-orcamento]`));
    igual(etapa(t, S.orc), 'Aguardando distribuição', 'painel: orçamento aprovado no Bitrix24');
    ok(!(await texto(p, '#alertas')).includes('SOL-2026-0102'), 'painel: o alerta do orçamento aprovado some da tela');

    // ----- nova indicação: passo 1 a 4 -----
    await ir(p, 'nova');
    ok(await p.locator('[data-a=passo][data-v="2"]').isDisabled(), 'nova: "Continuar" desligado sem serviço');
    await recarrega(p, () => p.click('[data-a=tese][data-v="Revisão de veículos"]'));
    await recarrega(p, () => p.click('[data-a=passo][data-v="2"]'));
    await p.fill('[data-f=rascunho] [name=nome]', 'Marcos Teste da Silva');
    await p.fill('[data-f=rascunho] [name=cpf]', '123.456.789-00');
    await p.fill('[data-f=rascunho] [name=telefone]', '(51) 99999-0000');
    await p.locator('[data-f=rascunho] [name=telefone]').focus();
    ok(await temTexto(p, '#jacad', 'CPF inválido'), 'nova: CPF inválido avisado ao sair do campo');
    await p.fill('[data-f=rascunho] [name=cpf]', '529.982.247-25');
    await p.locator('[data-f=rascunho] [name=telefone]').focus();
    ok(await temTexto(p, '#jacad', 'já tem este serviço em andamento') && await p.locator(`#jacad a[href="#caso/${S.ativo}"]`).count() === 1, 'nova: o mesmo cliente e serviço em andamento é avisado, com link');
    await p.fill('[data-f=rascunho] [name=cpf]', '935.411.347-80');
    await p.locator('[data-f=rascunho] [name=telefone]').focus();
    await p.check('[data-f=rascunho] [name=procedimento] >> nth=0');
    await p.fill('[data-f=rascunho] [name=resumo]', 'Financiamento com taxa abusiva.');
    // Voltar ao passo 1 e retornar: o que foi digitado continua lá
    await recarrega(p, () => p.click('[data-f=rascunho] [data-a=passo][data-v="1"]'));
    await recarrega(p, () => p.click('[data-a=passo][data-v="2"]'));
    igual(await p.inputValue('[data-f=rascunho] [name=nome]'), 'Marcos Teste da Silva', 'nova: "Voltar" não apaga o que foi digitado');
    await p.fill('[data-f=rascunho] [name=nome]', 'Marcos Teste da Silva');
    await p.fill('[data-f=rascunho] [name=cpf]', '935.411.347-80');
    await p.fill('[data-f=rascunho] [name=telefone]', '(51) 99999-0000');
    if (!(await p.isChecked('[data-f=rascunho] [name=procedimento] >> nth=0'))) await p.check('[data-f=rascunho] [name=procedimento] >> nth=0');
    const antesNeg = t.f.negocios.size;
    await p.evaluate(() => { document.body.dataset.pronto = '0'; });
    await p.locator('[data-f=rascunho] button.p').dblclick();
    await pronto(p);
    await dormir(300);
    igual(t.f.negocios.size - antesNeg, 1, 'nova: clique duplo em "Salvar rascunho" cria um negócio só');
    ok(/^#nova\/\d+$/.test(await hash(p)), 'nova: rascunho salvo leva ao passo 3');
    const rid = Number((await hash(p)).split('/')[1]);
    igual(etapa(t, rid), 'Rascunho', 'nova: negócio em Rascunho no Bitrix24');
    ok((await texto(p, '.ps .on')).includes('3 · Documentos'), 'nova: passo 3 marcado');
    // corrigir os dados do rascunho sem cancelar
    await recarrega(p, () => p.click('[data-a=corrigir]'));
    igual(await p.inputValue('[data-f=rascunho] [name=nome]'), 'Marcos Teste da Silva', 'corrigir: nome já preenchido');
    ok((await p.getAttribute('[data-f=rascunho] [name=cpf]', 'placeholder')).includes('*'), 'corrigir: CPF só mascarado');
    await p.fill('[data-f=rascunho] [name=nome]', 'Marcos Corrigido da Silva'); await p.fill('[data-f=rascunho] [name=resumo]', 'Resumo corrigido.');
    await recarrega(p, () => p.click('[data-f=rascunho] button.p'));
    ok((await texto(p, '#tela')).includes('Marcos Corrigido da Silva') && t.f.negocios.get(rid)[dx('RESUMO')] === 'Resumo corrigido.', 'corrigir: nome e resumo gravados no mesmo rascunho');
    await recarrega(p, () => p.click('[data-a=corrigir]')); await recarrega(p, () => p.click('[data-a=corrigir][data-v="0"]'));
    ok((await texto(p, '.ps .on')).includes('3 · Documentos'), 'corrigir: desistir volta aos documentos');
    // PDF no item 1
    await recarrega(p, () => escolher(p, () => p.click('[data-a=anexar][data-item=procuracao]'), { nome: 'procuracao.pdf', bytes: PDF('procuração') }));
    ok((await texto(p, '.dc >> nth=0')).includes('procuracao.pdf') && (await texto(p, '.dc >> nth=0')).includes('Enviado'), 'nova: PDF anexado no item 1 aparece como Enviado');
    // arquivo que não é PDF, PDF falso, PDF grande
    await limparAviso(p);
    await escolher(p, () => p.click('[data-a=anexar][data-item=rg_cpf]'), { nome: 'foto.jpg', tipo: 'image/jpeg', bytes: Buffer.from('xx') });
    ok(await avisou(p, 'Envie o documento em PDF'), 'nova: arquivo .jpg recusado');
    await limparAviso(p);
    await escolher(p, () => p.click('[data-a=anexar][data-item=rg_cpf]'), { nome: 'falso.pdf', bytes: Buffer.from('não sou pdf') });
    ok(await avisou(p, 'não é um PDF válido'), 'nova: arquivo .pdf que não é PDF recusado pelo servidor');
    await limparAviso(p);
    await escolher(p, () => p.click('[data-a=anexar][data-item=rg_cpf]'), { nome: 'grande.pdf', bytes: Buffer.concat([PDF(), Buffer.alloc(10 * 1024 * 1024)]) });
    ok(await avisou(p, 'passa de 10 MB'), 'nova: PDF acima de 10 MB recusado antes do envio');
    ok(!(await p.locator('[data-a=anexar]:disabled').count()), 'nova: botões de anexar voltam a funcionar depois de uma recusa');
    // escolher arquivo e desistir (janela fechada sem arquivo): a tela não pode ficar travada
    await p.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null);
    const desist = p.waitForEvent('filechooser', { timeout: 5000 });
    await p.click('[data-a=anexar][data-item=rg_cpf]'); await desist;   // a janela de arquivos fecha sem arquivo e sem evento "cancel" (Safari antigo, alguns Android)
    await recarrega(p, () => p.click('[data-a=passo][data-v="4"]'));
    ok((await texto(p, '.ps .on')).includes('4 · Revisão'), 'nova: depois de desistir de um arquivo, os botões continuam funcionando');
    await recarrega(p, () => p.click('[data-a=passo][data-v="3"]'));
    // upload interrompido (rede cai no meio)
    await p.route('**/api/caso/anexar', (r) => r.abort('connectionreset'));
    await limparAviso(p);
    await escolher(p, () => p.click('[data-a=anexar][data-item=rg_cpf]'), { nome: 'rg.pdf', bytes: PDF('rg') });
    ok(await avisou(p, 'conexão'), `nova: upload interrompido mostra mensagem clara (veio "${await textoAviso(p)}")`);
    ok(!/Failed to fetch|TypeError|NetworkError/i.test(await textoAviso(p)), 'nova: sem mensagem técnica no upload interrompido');
    ok(!(await p.locator('[data-a=anexar]:disabled').count()), 'nova: botões de anexar religados depois da falha');
    await p.unroute('**/api/caso/anexar');
    // não se aplica: justificativa curta, depois válida, nos itens 2..21
    n.responder({ texto: 'curto' });
    await limparAviso(p);
    await p.click('[data-a=nsa][data-item=rg_cpf]');
    ok(await avisou(p, 'pelo menos 10 caracteres'), 'nova: justificativa curta recusada');
    const itens = await p.$$eval('[data-a=nsa]:not([data-des])', (l) => l.map((b) => b.dataset.item));
    const antesNsa = n.respostas.length;
    for (const item of itens) { n.responder({ texto: 'Documento não existe para este cliente.' }); await recarrega(p, () => p.click(`[data-a=nsa][data-item=${item}]:not([data-des])`)); }
    igual(n.respostas.slice(antesNsa).filter((r) => r.url.startsWith('/api/caso?')).length, 0, `nova: ${itens.length} "não se aplica" sem buscar a pasta de novo a cada item`);
    ok((await texto(p, '#tela')).includes('21 de 21 resolvidos'), 'nova: checklist completo depois de "Não se aplica"');
    // remover o PDF (confirmação) e desfazer um "não se aplica"
    n.responder({});
    await recarrega(p, () => p.click('[data-a=nsa][data-des][data-item=procuracao]'));
    ok((await texto(p, '#tela')).includes('20 de 21 resolvidos'), 'nova: "Remover" volta o item a pendente');
    await recarrega(p, () => escolher(p, () => p.click('[data-a=anexar][data-item=procuracao]'), { nome: 'procuracao2.pdf', bytes: PDF('p2') }));
    await recarrega(p, () => p.click('[data-a=nsa][data-des][data-item=ctps]'));
    ok((await texto(p, '#tela')).includes('20 de 21 resolvidos'), 'nova: "Desfazer" reabre o item');
    n.responder({ texto: 'Cliente não tem carteira de trabalho.' });
    await recarrega(p, () => p.click('[data-a=nsa][data-item=ctps]:not([data-des])'));
    // passo 4: sem aceites → erro; com aceites → envio
    await recarrega(p, () => p.click('[data-a=passo][data-v="4"]'));
    await limparAviso(p);
    await p.click('[data-a=enviar]');
    ok(await avisou(p, 'quatro aceites'), 'nova: envio sem aceites recusado');
    for (const k of ['cliente_ciente', 'sem_promessa', 'sem_vantagem', 'sem_valores']) await p.check(`[data-a=aceite][data-v=${k}]`);
    ok((await texto(p, '[data-conf=aceites]')).startsWith('✅'), 'nova: "Conferência automática" marca os aceites na hora');
    await recarrega(p, () => p.click('[data-a=enviar]'));
    igual(await hash(p), `#caso/${rid}`, 'nova: indicação enviada abre a pasta do caso');
    igual(etapa(t, rid), 'Aguardando anuência do cliente', 'nova: etapa no Bitrix24 depois do envio');
    ok((await texto(p, '#tela')).includes('Aguardando anuência do cliente'), 'processo: a pasta mostra a nova etapa');
    igual(Number(t.app.db.prepare('SELECT COUNT(*) n FROM aceites WHERE negocio_id = ?').get(rid).n), 4, 'nova: quatro aceites gravados');
    await ir(p, 'painel');
    ok((await texto(p, '#tela table')).includes('Marcos Corrigido da Silva'), 'processo: o painel mostra a indicação enviada');

    // ----- processo: a DEXSATA muda a etapa; a parceira vê ao voltar à tela -----
    t.f.negocios.get(rid).STAGE_ID = t.f.etapaId('Indicações', 'Com o advogado · conferência');
    t.f.comentarios.push({ ID: t.f.seq(), CREATED: new Date().toISOString(), AUTHOR_ID: 905, ENTITY_ID: rid, ENTITY_TYPE: 'deal', COMMENT: `${Bitrix.MARCA_DEXSATA} Recebi a pasta, vou conferir.` });
    await p.evaluate(() => { for (const v of Object.values(S.cache)) if (v && typeof v === 'object' && 'em' in v) v.em = 0; });
    await p.evaluate(() => { if (S.caso) S.caso.em = 0; });
    await ir(p, 'painel');
    ok((await texto(p, `#tela tr.lk[data-id="${rid}"]`)).includes('Com o advogado · conferência'), 'processo: passado 1 minuto, o painel mostra a etapa nova (a lista não fica velha para sempre)');
    await ir(p, `caso/${rid}`);
    ok((await texto(p, '#tela')).includes('Com o advogado · conferência'), 'processo: etapa nova aparece na pasta');
    await ir(p, `caso/${rid}/observacoes`);
    ok((await texto(p, '#conv')).includes('Recebi a pasta'), 'processo: mensagem do advogado aparece na conversa');
    await p.fill('[data-f=observacao] [name=texto]', 'Obrigado, qualquer coisa me avise.');
    await recarrega(p, () => p.press('[data-f=observacao] [name=texto]', 'Enter'));
    ok((await texto(p, '#conv')).includes('Obrigado, qualquer coisa'), 'caso: observação enviada aparece na conversa');
    ok((await texto(p, '.tabs')).includes('Observações (2)'), 'caso: contador de observações atualizado');
    ok(t.f.comentarios.some((x) => Number(x.ENTITY_ID) === rid && x.COMMENT.includes('Obrigado, qualquer')), 'caso: observação gravada no Bitrix24');
    igual(await p.inputValue('[data-f=observacao] [name=texto]'), '', 'caso: campo da observação limpo depois do envio');

    // ----- pasta do caso ativo: todas as abas, download -----
    for (const aba of ['resumo', 'prazos', 'documentos', 'outros', 'historico', 'observacoes']) {
      await ir(p, `caso/${S.ativo}/${aba}`);
      ok(await p.locator(`.tabs a.on[href="#caso/${S.ativo}/${aba}"]`).count() === 1, `caso: aba ${aba} abre`);
    }
    await ir(p, `caso/${S.ativo}/historico`);
    ok((await texto(p, '#tela')).includes('Ação protocolada'), 'caso: histórico com o protocolo');
    await ir(p, `caso/${rid}/documentos`);
    const doc = await baixar(p, () => p.click('.dc a >> nth=0'));
    ok(doc.bytes.toString('latin1').startsWith('%PDF') && /procuracao2\.pdf$/.test(doc.nome), `caso: documento anexado baixa como PDF (${doc.nome})`);
    // download que falha não pode tirar a pessoa do portal nem mostrar JSON cru
    const arqId = JSON.parse(t.f.negocios.get(rid)[dx('CHECKLIST')]).procuracao.arquivos[0].id;
    const guardado = t.f.arquivos.get(arqId); t.f.arquivos.delete(arqId);
    await limparAviso(p);
    await p.click('.dc a >> nth=0');
    ok(await avisou(p, 'não está mais disponível'), `caso: download com falha avisa na tela (veio "${await textoAviso(p)}")`);
    const ficou = (await p.evaluate(() => location.pathname)) === '/' && await p.locator('#tela').count() === 1;
    ok(ficou, 'caso: download com falha não troca a página por JSON');
    if (!ficou) { await p.goto('about:blank'); await p.goto(`${t.base}/#caso/${rid}/documentos`); await pronto(p); }
    t.f.arquivos.set(arqId, guardado);

    // ----- caso: orçamento recusado pela pasta; devolvida → documentos enviados -----
    // Recusar abre o diálogo do motivo (Preço, Cliente desistiu, Prazo, Outro; "Outro" exige o texto); Esc e Voltar fecham sem gravar
    await ir(p, `caso/${S.orc2}`);
    await p.click('#tela [data-a=recusar]');
    ok(await p.isVisible('#dlg [data-f=recusar]'), 'caso: Recusar abre o diálogo do motivo');
    await p.keyboard.press('Escape');
    ok(await p.locator('#dlg').isHidden(), 'caso: Esc fecha o diálogo da recusa');
    await p.click('#tela [data-a=recusar]');
    await p.click('#dlg [data-a=fechar]');
    ok(await p.locator('#dlg').isHidden(), 'caso: Voltar fecha o diálogo da recusa');
    igual(etapa(t, S.orc2), 'Orçamento para aprovar', 'caso: fechar o diálogo não recusa');
    await p.click('#tela [data-a=recusar]');
    await p.selectOption('#dlg [name=motivo]', 'Outro');
    await limparAviso(p);
    await p.click('#dlg button.r');
    ok(await avisou(p, 'conte o motivo'), 'caso: "Outro" sem texto é recusado na tela');
    igual(etapa(t, S.orc2), 'Orçamento para aprovar', 'caso: sem o texto nada é gravado');
    const INJ = '<img src=x onerror="window.__xss=1"> caro demais';
    await p.fill('#dlg [name=detalhe]', INJ);
    await recarrega(p, () => p.click('#dlg button.r'));
    igual(etapa(t, S.orc2), 'Orçamento recusado', 'caso: orçamento recusado no Bitrix24');
    igual(t.f.negocios.get(S.orc2)[dx('MOTENC')], `Recusa do orçamento: Outro — ${INJ}`, 'caso: o motivo vai ao MOTENC no formato que o CRM lê');
    ok([...t.f.comentarios.values()].some((c) => Number(c.ENTITY_ID) === S.orc2 && c.COMMENT.includes('Motivo: Outro')), 'caso: o motivo vai à linha do tempo do Bitrix24');
    ok(await p.locator('#dlg').isHidden(), 'caso: o diálogo fecha depois de recusar');
    ok((await texto(p, '#tela')).includes('Orçamento recusado'), 'caso: a pasta mostra "Orçamento recusado" logo depois');
    await ir(p, `caso/${S.devolvida}`);
    ok((await texto(p, '#tela')).includes('devolveu a pasta'), 'caso: aviso de pasta devolvida');
    await ir(p, `caso/${S.devolvida}/documentos`);
    n.responder({});
    await limparAviso(p);
    await p.click('[data-a=acao][data-ac=documentos-enviados]');
    ok(await avisou(p, 'Faltam 1 documentos'), 'caso: devolver a pasta com documento pendente é recusado');
    await recarrega(p, () => escolher(p, () => p.click('[data-a=anexar][data-item=procuracao]'), { nome: 'proc.pdf', bytes: PDF('proc') }));
    n.responder({});
    await recarrega(p, () => p.click('[data-a=acao][data-ac=documentos-enviados]'));
    igual(etapa(t, S.devolvida), 'Com o advogado · conferência', 'caso: pasta devolvida ao advogado');
    ok((await texto(p, '#tela')).includes('Com o advogado · conferência'), 'caso: etapa atualizada na tela');

    // ----- incidental: cria e cancela o rascunho -----
    await ir(p, 'incidental');
    await p.selectOption('[data-f=incidental] [name=casoOrigem]', { index: 1 });
    await p.selectOption('[data-f=incidental] [name=tese]', 'Revisão de empréstimos');
    await p.selectOption('[data-f=incidental] [name=procedimento]', { index: 1 });
    await p.fill('[data-f=incidental] [name=resumo]', 'Novo empréstimo consignado com descontos indevidos.');
    await recarrega(p, () => p.click('[data-f=incidental] button.p'));
    ok(/^#nova\/\d+$/.test(await hash(p)), 'incidental: rascunho criado leva aos documentos');
    const iid = Number((await hash(p)).split('/')[1]);
    n.responder({});
    await recarrega(p, () => p.click('[data-a=acao][data-ac=cancelar]'));
    igual(etapa(t, iid), 'Cancelada', 'incidental: rascunho cancelado');
    igual(await hash(p), '#painel', 'incidental: cancelar volta ao painel');

    // ----- defesa manual -----
    await ir(p, 'defesa');
    await p.fill('[data-f=defesa] [name=processo]', '123');
    await p.fill('[data-f=defesa] [name=tribunal]', 'TJRS · 3ª Vara Cível');
    await p.fill('[data-f=defesa] [name=autor]', 'Fulano Autor');
    await p.fill('[data-f=defesa] [name=tipoAcao]', 'Cobrança');
    await p.fill('[data-f=defesa] [name=ar]', hojeMais(-2));
    ok(await temTexto(p, '#przdef', 'Prazo de defesa correndo'), 'defesa: aviso do prazo ao informar o AR');
    await limparAviso(p);
    await p.click('[data-f=defesa] button.p');
    ok(await avisou(p, '20 dígitos'), 'defesa: número CNJ curto recusado');
    await p.fill('[data-f=defesa] [name=processo]', '5009999-11.2026.8.21.0001');
    await recarrega(p, () => p.click('[data-f=defesa] button.p'));
    {
      const did = (await hash(p)).split('/')[1];
      await p.click('#tela details summary');
      await p.fill('[data-f=defesa] [name=autor]', 'Autor Corrigido'); await p.check('[data-f=defesa] [name=audiencia]'); await p.fill('[data-f=defesa] [name=audienciaEm]', '2027-03-04T09:15');
      if (IMAGENS) await p.screenshot({ path: path.join(IMAGENS, 'm4-defesa.png'), fullPage: true });
      await recarrega(p, () => p.click('[data-f=defesa] button.p'));
      igual(t.f.negocios.get(Number(did))[dx('AUTOR')], 'Autor Corrigido', 'defesa: dados corrigidos no rascunho');
      igual(await p.inputValue('[data-f=defesa] [name=audienciaEm]'), '2027-03-04T09:15', 'defesa: a audiência volta com a mesma hora');
      await ir(p, 'consulta');
      ok(await p.locator(`#tela a[href="#defesa/${did}"]`).count() === 1, 'consulta: o rascunho de defesa aparece com "Continuar"');
      if (IMAGENS) await p.screenshot({ path: path.join(IMAGENS, 'm4-consulta.png'), fullPage: true });
      await ir(p, `incidental/${S.ativo}`);
      igual(await p.inputValue('[data-f=incidental] [name=casoOrigem]'), String(S.ativo), 'incidental: abre com o cliente da pasta escolhido');
      await p.selectOption('[data-f=incidental] [name=tese]', 'Agronegócio'); ok(await p.isDisabled('[data-f=incidental] [name=procedimento]'), 'incidental: procedimento desligado quando não se aplica');
      await p.selectOption('[data-f=incidental] [name=tese]', 'Revisão de veículos'); ok(!(await p.isDisabled('[data-f=incidental] [name=procedimento]')), 'incidental: procedimento ligado quando se aplica');
      const capt = [...t.f.negocios.values()].find((d) => d.STAGE_ID === t.f.etapaId('Indicações', 'Captado · novo') && d.COMPANY_ID === EMPRESA);
      await ir(p, `caso/${capt.ID}`); igual(await p.locator('#tela [data-ac]').count(), 3, 'caso captado: as três decisões estão na pasta');
      if (IMAGENS) await p.screenshot({ path: path.join(IMAGENS, 'm4-caso.png'), fullPage: true });
      await ir(p, `defesa/${did}`);
    }
    ok(/^#defesa\/\d+$/.test(await hash(p)), 'defesa: rascunho criado');
    const did = Number((await hash(p)).split('/')[1]);
    ok((await texto(p, '#tela')).includes('Prazo de defesa correndo'), 'defesa: rascunho mostra o prazo');
    await recarrega(p, () => escolher(p, () => p.click('[data-a=anexar][data-item=inicial_autor]'), { nome: 'inicial.pdf', bytes: PDF('inicial') }));
    await recarrega(p, () => escolher(p, () => p.click('[data-a=anexar][data-item=defesa_docs]'), { nome: 'conversa.pdf', bytes: PDF('c1') }));
    await recarrega(p, () => escolher(p, () => p.click('[data-a=anexar][data-item=defesa_docs]'), { nome: 'recibo.pdf', bytes: PDF('c2') }));
    ok((await texto(p, '#tela')).includes('conversa.pdf') && (await texto(p, '#tela')).includes('recibo.pdf'), 'defesa: item múltiplo guarda os dois PDFs');
    for (const item of ['citacao_ar', 'contrato_social', 'procuracao']) { n.responder({ texto: 'Ainda não recebemos este documento.' }); await recarrega(p, () => p.click(`[data-a=nsa][data-item=${item}]:not([data-des])`)); }
    await recarrega(p, () => p.click('[data-a=enviar][data-def]'));
    igual(etapa(t, did), 'Aguardando precificação', 'defesa: pedido enviado à DEXSATA');
    igual(await hash(p), `#caso/${did}`, 'defesa: envio abre a pasta');

    // ----- consulta CPF/CNPJ: monitorados e ações das defesas -----
    await ir(p, 'consulta');
    await p.fill('[data-f=monitorado] [name=documento]', '123.456.789-00');
    await p.fill('[data-f=monitorado] [name=nome]', 'Sócio Teste');
    await limparAviso(p);
    await p.press('[data-f=monitorado] [name=nome]', 'Enter');
    ok(await avisou(p, 'CPF ou CNPJ inválido'), 'consulta: documento inválido recusado');
    await p.fill('[data-f=monitorado] [name=documento]', '529.982.247-25');
    await recarrega(p, () => p.press('[data-f=monitorado] [name=nome]', 'Enter'));
    ok((await texto(p, '#tela')).includes('Sócio Teste'), 'consulta: documento monitorado aparece na lista');
    igual(t.f.empresas.get(EMPRESA)[dx('DOCSMONIT')].length, 1, 'consulta: monitorado gravado no Bitrix24');
    // Remover (só o administrador): pede confirmação; cancelar não remove; confirmar tira do Bitrix24 e da lista
    n.responder({ aceitar: false });
    await p.click('#tela [data-a=remover-mon]');
    await dormir(300);
    ok((await texto(p, '#tela')).includes('Sócio Teste'), 'consulta: cancelar a confirmação não remove');
    n.responder({});
    await recarrega(p, () => p.click('#tela [data-a=remover-mon]'));
    ok(!(await texto(p, '#tela')).includes('Sócio Teste'), 'consulta: documento removido some da lista');
    igual(t.f.empresas.get(EMPRESA)[dx('DOCSMONIT')].filter(Boolean).length, 0, 'consulta: monitorado removido do Bitrix24');
    ok(t.app.db.prepare("SELECT detalhe FROM auditoria WHERE acao = 'monitorado.removido'").all().some((r) => r.detalhe.includes('***.982.247-**') && !r.detalhe.includes('52998224725')), 'consulta: remoção auditada com o documento mascarado');
    // nome com HTML: aparece como texto
    await p.fill('[data-f=monitorado] [name=documento]', '11.222.333/0001-81');
    await p.fill('[data-f=monitorado] [name=nome]', '<b>Empresa</b><img src=x onerror="window.__xss=1">');
    await recarrega(p, () => p.press('[data-f=monitorado] [name=nome]', 'Enter'));
    ok((await texto(p, '#tela')).includes('<b>Empresa</b><img'), 'consulta: HTML no nome aparece como texto');
    igual(await p.evaluate(() => window.__xss || 0), 0, 'consulta: nenhum script injetado rodou');

    // ----- mural de comunicados (criado pelo CRM, pela rota interna): banner no painel, selo no menu, marcar como lido -----
    const com = await t.interno('/interno/comunicado', { chave: 'navegador-comunicado-01', titulo: 'Aviso <img src=x onerror="window.__xss=2">', texto: 'Linha 1\n<script>window.__xss=3</script> linha 2', alvo: 'todas', criadoPor: 'Diretoria' });
    ok(com && com.criado, `comunicado: criado pela rota interna ${JSON.stringify(com)}`);
    await ir(p, 'painel');
    const banner = p.locator(`#tela [data-comunicado="${com.id}"]`);
    ok(await banner.count() === 1, 'comunicado: banner no painel');
    ok((await banner.innerText()).includes('Aviso <img src=x'), 'comunicado: HTML no título aparece como texto');
    ok((await banner.innerText()).includes('<script>window.__xss=3</script>'), 'comunicado: HTML no texto aparece como texto');
    igual(await p.evaluate(() => window.__xss || 0), 0, 'comunicado: nenhum script injetado rodou');
    ok(await p.waitForFunction(() => { const i = document.querySelector('#menu [data-m=comunicados] i'); return i && !i.hidden && i.textContent.trim() === '1'; }, null, { timeout: 5000 }).then(() => true, () => false), 'comunicado: selo 1 no menu');
    await recarrega(p, () => banner.locator('[data-a=lido]').click());
    igual(await p.locator(`#tela [data-comunicado="${com.id}"] [data-a=lido]`).count(), 0, 'comunicado: marcado como lido');
    await ir(p, 'painel');
    igual(await p.locator(`#tela [data-comunicado="${com.id}"]`).count(), 0, 'comunicado: lido sai do painel');
    await ir(p, 'comunicados');
    ok((await texto(p, '#tela')).includes('Lido em'), 'comunicado: fica em "Anteriores" com a data da leitura');
    igual(t.app.db.prepare('SELECT COUNT(*) AS n FROM leituras WHERE comunicado_id = ?').get(com.id).n, 1, 'comunicado: leitura gravada');
    await ir(p, 'consulta');
    for (const [id, ac, depois] of [[S.def1, 'arquivar', 'Arquivado'], [S.def2, 'nao-reconheco', 'Não reconheço'], [S.def3, 'enviar-defesa', 'Aguardando precificação']]) {
      n.responder({});
      await recarrega(p, () => p.click(`[data-a=acao][data-id="${id}"][data-ac=${ac}]`));
      igual(etapa(t, id), depois, `consulta: ação ${ac} gravada`);
    }
    await recarrega(p, () => p.click('[data-a=filtro][data-t=consulta][data-v=encerrados]'));
    ok((await texto(p, '#tela table')).includes('João Autor'), 'consulta: arquivado aparece em Encerrados');
    n.responder({});
    await recarrega(p, () => p.click(`[data-a=acao][data-id="${S.def1}"][data-ac=reabrir]`));
    igual(etapa(t, S.def1), 'Captado · novo', 'consulta: reabrir volta a "Captado · novo"');
    await recarrega(p, () => p.click('[data-a=filtro][data-t=consulta][data-v=todos]'));
    igual(await texto(p, '[data-b=defesas]'), '1', 'menu: selo de defesas atualizado depois das ações');

    // ----- prazos: ciência, anexos, andamento, mais prazo, entrega; baixa; avisos; exportar -----
    await ir(p, 'prazos');
    ok((await texto(p, '.kb')).includes('Extrato atualizado'), 'prazos: quadro com o prazo novo');
    await recarrega(p, () => p.click(`.kb .it[data-id="${S.p1}"] .pq`));
    igual(await hash(p), `#prazo/${S.p1}`, 'prazos: clicar no cartão abre o prazo');
    await p.evaluate(() => { document.body.dataset.pronto = '0'; });
    await p.locator('[data-a=ciencia]').dblclick();
    await pronto(p); await dormir(300);
    igual(n.respostas.filter((r) => r.url === '/api/prazo/ciencia').length, 1, 'prazo: clique duplo em "Dar ciência" manda um pedido só');
    igual(etapa(t, S.p1), 'Em andamento', 'prazo: ciência gravada');
    ok((await texto(p, '.st .on')).includes('Em andamento'), 'prazo: a tela mostra "Em andamento" depois da ciência');
    await recarrega(p, () => escolher(p, () => p.click('[data-a=anexarprazo][data-n="1"]'), { nome: 'extrato.pdf', bytes: PDF('extrato') }));
    ok((await texto(p, '.dc >> nth=0')).includes('Anexado'), 'prazo: item 1 anexado');
    await limparAviso(p);
    n.responder({});
    await p.click('[data-a=entregar]');
    ok(await avisou(p, 'Faltam 1 documentos'), 'prazo: entregar com item faltando é recusado');
    await recarrega(p, () => escolher(p, () => p.click('[data-a=anexarprazo][data-n="2"]'), { nome: 'contrato.pdf', bytes: PDF('contrato') }));
    await p.fill('[data-f=movimento] [name=texto]', 'Cliente enviou o extrato hoje.');
    await limparAviso(p);
    await p.click('[data-f=movimento] button');
    ok(await avisou(p, 'Mensagem registrada'), 'prazo: andamento registrado');
    ok(await p.locator('#tela .msg.eu').count() >= 1, 'prazo: a mensagem aparece na conversa');
    if (IMAGENS) await p.screenshot({ path: path.join(IMAGENS, 'm4-prazo.png'), fullPage: true });
    ok(t.f.comentarios.some((x) => Number(x.ENTITY_ID) === S.p1 && x.COMMENT.includes('extrato hoje')), 'prazo: andamento gravado no Bitrix24');
    await p.fill('[data-f=maisprazo] [name=texto]', 'Mais 5 dias: cliente viajando.');
    await recarrega(p, () => p.press('[data-f=maisprazo] [name=texto]', 'Enter'));
    ok((await texto(p, '#tela')).includes('Pedido de mais prazo'), 'prazo: pedido de mais prazo aparece nas datas');
    n.responder({});
    await recarrega(p, () => p.click('[data-a=entregar]'));
    igual(etapa(t, S.p1), 'Com o advogado · validando', 'prazo: entregue ao advogado');
    ok((await texto(p, '#tela')).includes('Com o advogado.'), 'prazo: a tela mostra que está com o advogado');
    // baixa
    await ir(p, `prazo/${S.p2}`);
    await recarrega(p, () => p.click('[data-a=ciencia]'));
    await p.selectOption('[data-f=baixa] [name=motivo]', 'Sem contato com o cliente final');
    for (const i of [0, 1]) { await p.fill(`[data-f=baixa] [name=d${i}]`, hojeMais(-3 + i)); await p.selectOption(`[data-f=baixa] [name=m${i}]`, 'WhatsApp'); await p.fill(`[data-f=baixa] [name=r${i}]`, 'Sem resposta'); }
    await p.fill('[data-f=baixa] [name=informacoes]', 'Tentamos falar com o cliente várias vezes, sem retorno.');
    n.responder({});
    await limparAviso(p);
    await p.click('[data-f=baixa] button');
    ok(await avisou(p, 'pelo menos 3 tentativas'), 'prazo: baixa com 2 tentativas recusada');
    await p.fill('[data-f=baixa] [name=d2]', hojeMais(-1)); await p.selectOption('[data-f=baixa] [name=m2]', 'Ligação'); await p.fill('[data-f=baixa] [name=r2]', 'Caixa postal');
    n.responder({});
    await limparAviso(p);
    await p.click('[data-f=baixa] button');
    ok(await avisou(p, 'termo de ciência de risco'), 'prazo: baixa sem termo recusada');
    await p.check('[data-f=baixa] [name=termoRisco]');
    n.responder({});
    await recarrega(p, () => p.click('[data-f=baixa] button'));
    igual(etapa(t, S.p2), 'Com o advogado · validando', 'prazo: baixa pedida');
    ok((await texto(p, '#tela')).includes('Tentativas registradas'), 'prazo: tentativas aparecem na tela');
    await ir(p, 'prazos');
    await p.uncheck('[data-f=avisos] [name=fatura]');
    await limparAviso(p);
    await p.click('[data-f=avisos] button');
    ok(await avisou(p, 'Preferências salvas'), 'avisos: preferências salvas');
    const csvP = await baixar(p, () => p.click('[data-a=exportar][data-t=prazos]'));
    ok(csvP.bytes.toString('utf8').includes('Extrato atualizado'), 'prazos: exportação em CSV');
    ok(await p.locator('[data-b=prazos]').isHidden(), 'menu: sem prazos novos, o selo some');

    // ----- suporte: abrir chamado (duplo clique), responder, abrir existente, materiais -----
    // Ajuda: índice, abrir um passo a passo, busca com e sem resultado
    await ir(p, 'ajuda');
    ok(await p.locator('#ajuda .cd').count() >= 10, 'ajuda: um cartão por tela');
    await p.locator('#ajuda summary', { hasText: 'Enviar uma indicação' }).click();
    ok((await texto(p, '#ajuda')).includes('Só PDF, até 10 MB cada'), 'ajuda: o passo a passo abre');
    ok(!/\[\[|\]\]/.test(await texto(p, '#tela')), 'ajuda: nenhum colchete aparece');
    await p.fill('#bajuda', 'CITACAO');
    igual(await p.locator('#ajuda details:visible').evaluateAll((l) => l.length > 0 && l.every((d) => d.open && /cita[cç]/i.test(d.closest('.cd').textContent))), true, 'ajuda: a busca acha sem acento e já abre');
    await p.fill('#bajuda', 'xyzxyz');
    ok(await p.locator('#ajuda-nada').isVisible(), 'ajuda: busca sem resultado avisa');
    await p.fill('#bajuda', '');
    await p.locator('#ajuda a[href="#suporte"]').click(); await pronto(p);
    await ir(p, 'suporte');
    await p.check('[data-f=chamado] [name=destino][value=Sistemas]');
    await p.selectOption('[data-f=chamado] [name=casoId]', String(S.ativo));
    await p.fill('[data-f=chamado] [name=assunto]', 'Erro ao anexar');
    await p.fill('[data-f=chamado] [name=mensagem]', 'O botão demorou para responder ontem.');
    const antesCh = [...t.f.negocios.values()].filter((d) => d.TITLE === 'Erro ao anexar').length;
    await p.evaluate(() => { document.body.dataset.pronto = '0'; });
    await p.locator('[data-f=chamado] button.p').dblclick();
    await pronto(p); await dormir(300);
    igual([...t.f.negocios.values()].filter((d) => d.TITLE === 'Erro ao anexar').length - antesCh, 1, 'suporte: clique duplo abre um chamado só');
    ok(/^#suporte\/\d+$/.test(await hash(p)), 'suporte: chamado aberto mostra a conversa');
    ok((await texto(p, '#tela')).includes('O botão demorou'), 'suporte: mensagem do chamado aparece');
    await p.fill('[data-f=responder] [name=texto]', 'Hoje funcionou, obrigado.');
    await recarrega(p, () => p.press('[data-f=responder] [name=texto]', 'Enter'));
    ok((await texto(p, '#tela')).includes('Hoje funcionou'), 'suporte: resposta aparece na conversa');
    await ir(p, 'suporte');
    await recarrega(p, () => p.click(`tr.lk[data-id="${S.ch1}"] td:nth-child(2)`));
    ok((await texto(p, '#tela')).includes('A fatura vence dia 10'), 'suporte: chamado existente abre com a resposta da DEXSATA');
    const mat = await baixar(p, () => p.click(`a[href="/api/material?id=${S.material}"]`));
    ok(mat.nome === 'Guia do parceiro.pdf' && mat.bytes.toString('latin1').startsWith('%PDF'), 'suporte: material baixado');

    // ----- faturas -----
    await ir(p, 'faturas');
    const fat = await texto(p, '#tela');
    ok(fat.includes('R$ 890,00') && fat.includes('Pacote mensal dezembro') && fat.includes('Pago em'), 'faturas: em aberto e paga');
    igual(await p.getAttribute('a.bt.p[target=_blank]', 'href'), 'https://boleto.exemplo/abc', 'faturas: link do boleto');
    await n.ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: t.base });
    await limparAviso(p);
    await p.click('[data-a=pix]');
    ok(await avisou(p, 'Código Pix copiado'), 'faturas: Pix copiado');

    // ----- equipe: novo usuário, duplicado, bloquear/reativar, novo link -----
    await ir(p, 'equipe');
    await p.fill('[data-f=usuario] [name=nome]', 'Rui Operador');
    await p.fill('[data-f=usuario] [name=email]', 'rui@prado.test');
    await recarrega(p, () => p.click('[data-f=usuario] button'));
    const link = await p.inputValue('#link input').catch(() => '');
    ok(/#convite=/.test(link), 'equipe: link de convite mostrado');
    ok((await texto(p, '#tela table')).includes('rui@prado.test'), 'equipe: novo usuário na lista');
    await p.fill('[data-f=usuario] [name=nome]', 'Rui Operador');
    await p.fill('[data-f=usuario] [name=email]', 'rui@prado.test');
    await limparAviso(p);
    await p.click('[data-f=usuario] button');
    ok(await avisou(p, 'Já existe um usuário'), 'equipe: e-mail repetido recusado');
    const rui = t.app.db.prepare("SELECT id FROM usuarios WHERE email = 'rui@prado.test'").get().id;
    n.responder({});
    await recarrega(p, () => p.click(`[data-a=equipe][data-id="${rui}"][data-ac=bloquear]`));
    ok((await texto(p, '#tela table')).includes('Bloqueado'), 'equipe: usuário bloqueado');
    await recarrega(p, () => p.click(`[data-a=equipe][data-id="${rui}"][data-ac=reativar]`));
    ok(!(await texto(p, '#tela table')).includes('Bloqueado'), 'equipe: usuário reativado');
    await recarrega(p, () => p.click(`[data-a=equipe][data-id="${rui}"][data-ac=novo-link]`));
    const link2 = await p.inputValue('#link input').catch(() => '');
    ok(/#convite=/.test(link2) && link2 !== link, 'equipe: novo link gerado');
    ok((await texto(p, '#tela')).includes('usuario.criado'), 'equipe: atividade recente');

    // ----- conta: trocar senha -----
    await ir(p, 'conta');
    await p.fill('[data-f=senha] [name=atual]', 'errada12345'); await p.fill('[data-f=senha] [name=nova]', 'NovaSenha456'); await p.fill('[data-f=senha] [name=nova2]', 'NovaSenha456');
    await limparAviso(p); await p.click('[data-f=senha] button');
    ok(await avisou(p, 'senha atual não confere'), 'conta: senha atual errada');
    await p.fill('[data-f=senha] [name=atual]', SENHA); await p.fill('[data-f=senha] [name=nova2]', 'NovaSenha457');
    await limparAviso(p); await p.click('[data-f=senha] button');
    ok(await avisou(p, 'não são iguais'), 'conta: senhas novas diferentes');
    await p.fill('[data-f=senha] [name=nova]', 'NovaSenha456'); await p.fill('[data-f=senha] [name=nova2]', 'NovaSenha456');
    await limparAviso(p); await p.click('[data-f=senha] button');
    ok(await avisou(p, 'Senha trocada'), 'conta: senha trocada');

    // ----- rede caindo, 503, atraso, hash ruim -----
    let vezes = 0;
    await p.route('**/api/casos', (r) => (vezes++ === 0 ? r.abort('internetdisconnected') : r.continue()));
    await p.evaluate(() => { delete S.cache.casos; });
    await ir(p, 'carteira');
    ok((await titulo(p)) === 'Clientes e processos', `rede: queda de uma leitura é repetida sozinha (veio "${await titulo(p)}")`);
    await p.unroute('**/api/casos');
    await p.route('**/api/casos', (r) => r.abort('internetdisconnected'));
    await p.evaluate(() => { delete S.cache.casos; });
    await ir(p, 'carteira');
    const semRede = await texto(p, '#tela .cd.vm');
    ok(semRede && !/Failed to fetch|TypeError|NetworkError/i.test(semRede), `rede: sem internet a tela explica (veio "${semRede}")`);
    await p.unroute('**/api/casos');
    vezes = 0;
    await p.route('**/api/prazos', (r) => (vezes++ === 0 ? r.fulfill({ status: 503, contentType: 'text/html', body: '<html>503</html>' }) : r.continue()));
    await p.evaluate(() => { delete S.cache.prazos; });
    await ir(p, 'prazos');
    ok((await titulo(p)) === 'Prazos e diligências', `rede: 503 numa leitura é repetido sozinho (veio "${await titulo(p)}")`);
    await p.unroute('**/api/prazos');
    // POST com rede caindo: mensagem clara e a tela não trava
    await ir(p, `caso/${S.ativo}/observacoes`);
    await p.route('**/api/caso/observacao', (r) => r.abort('internetdisconnected'));
    await p.fill('[data-f=observacao] [name=texto]', 'Mensagem que não vai.');
    await limparAviso(p);
    await p.press('[data-f=observacao] [name=texto]', 'Enter');
    ok(await avisou(p, 'conexão'), `rede: envio sem internet avisa com clareza (veio "${await textoAviso(p)}")`);
    await p.unroute('**/api/caso/observacao');
    igual(await p.inputValue('[data-f=observacao] [name=texto]'), 'Mensagem que não vai.', 'rede: o texto não se perde quando o envio falha');
    // resposta lenta de uma tela e troca de tela no meio: vale a última
    await p.route('**/api/faturas', async (r) => { await dormir(1500); r.continue(); });
    await p.evaluate(() => { delete S.cache.faturas; });
    await p.evaluate(() => { location.hash = 'faturas'; });
    await dormir(100);
    await ir(p, 'conta');
    await dormir(1800);
    igual(await titulo(p), 'Minha conta', 'rede: tela lenta que chega depois não cobre a tela atual');
    await p.unroute('**/api/faturas');
    await p.evaluate(() => { location.hash = 'caso/%E0%A4%A'; });
    await dormir(400);
    ok(!/URI|malformed/i.test(await texto(p, '#tela')), 'roteador: endereço malformado não mostra erro técnico');

    // ----- sessão vencida: em leitura e no meio de um envio -----
    await ir(p, `caso/${S.ativo}/observacoes`);
    t.app.db.exec('DELETE FROM sessoes');
    await p.fill('[data-f=observacao] [name=texto]', 'Envio depois da sessão vencer.');
    await limparAviso(p);
    await p.press('[data-f=observacao] [name=texto]', 'Enter');
    ok(await temTexto(p, '#login', 'Sua sessão terminou'), 'sessão: vencida no meio de um envio leva à entrada com explicação');
    ok(!(await p.evaluate(() => document.getElementById('toast').style.display === 'block' && document.getElementById('toast').className === 'e')), 'sessão: sem aviso de erro em duplicidade');
    ok(await entrar(p, t, EMAIL, 'NovaSenha456'), 'sessão: entrar de novo');
    igual(await hash(p), `#caso/${S.ativo}/observacoes`, 'sessão: volta à mesma tela depois de entrar');

    // ----- sair -----
    await ir(p, 'conta');
    await p.click('#tela [data-a=sair]');
    ok(await p.waitForSelector('[data-f=entrar]', { timeout: 5000 }).then(() => true, () => false), 'sair: volta à entrada');
    await p.goto(`${t.base}/#painel`);
    ok(await p.waitForSelector('[data-f=entrar]', { timeout: 5000 }).then(() => true, () => false), 'sair: a sessão não vale mais');

    // ----- usuário comum (não administrador): sem Equipe e sem incluir monitorados -----
    const tk = (await t.interno('/interno/parceira', { empresaId: EMPRESA, nome: 'Outro Admin', email: 'outro@prado.test' })).convite;
    ok(tk, 'interno: segundo usuário');
    t.app.db.prepare("UPDATE usuarios SET papel = 'usuario' WHERE email = 'outro@prado.test'").run();
    await aceitarConvite(p, t, tk);
    await entrar(p, t, 'outro@prado.test');
    igual(await p.locator('#menu a[data-m=equipe]').count(), 0, 'usuário comum: sem menu Equipe');
    await ir(p, 'ajuda');
    ok(!(await texto(p, '#tela')).includes('Usuários da sua empresa'), 'usuário comum: a ajuda não traz o passo a passo da Equipe');
    await ir(p, 'consulta');
    igual(await p.locator('[data-f=monitorado]').count(), 0, 'usuário comum: sem incluir monitorados');
    igual(await p.locator('[data-a=remover-mon]').count(), 0, 'usuário comum: sem remover monitorados');
    igual((await p.evaluate(() => fetch('/api/monitorados/remover', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DX': '1' }, body: JSON.stringify({ documento: '11222333000181' }) }).then((r) => r.status))), 403, 'usuário comum: a API recusa a remoção');
    await ir(p, 'equipe');
    ok((await texto(p, '#tela')).includes('Somente o administrador'), 'usuário comum: equipe recusada com mensagem');
    await p.click('#menu [data-a=sair]');
    await p.waitForSelector('[data-f=entrar]');

    // ----- perfis de acesso: o administrador escolhe, a tela e o menu acompanham -----
    await entrar(p, t, EMAIL, 'NovaSenha456');
    await ir(p, 'equipe');
    const outro = t.app.db.prepare("SELECT id FROM usuarios WHERE email = 'outro@prado.test'").get().id;
    await p.click(`[data-a="acesso-usuario"][data-id="${outro}"]`);
    ok(!(await p.isVisible('#dlg [data-areas]')), 'acesso: as áreas só aparecem no Personalizado');
    await p.selectOption('#dlg [name=perfil]', 'financeiro'); await p.selectOption('#dlg [name=perfil]', 'proprio');
    ok(await p.isVisible('#dlg [data-areas]'), 'acesso: Personalizado mostra as áreas');
    igual(await p.inputValue('#dlg [name=area-faturas]'), 'ver', 'acesso: parte do último perfil escolhido');
    await p.selectOption('#dlg [name=area-suporte]', 'ver');
    if (IMAGENS) await p.screenshot({ path: path.join(IMAGENS, 'acesso-dialogo.png') });
    await p.click('#dlg .bt.p');
    ok(await avisou(p, 'Acesso alterado para Personalizado'), 'acesso: salvo com aviso');
    ok((await texto(p, '#tela table')).includes('Personalizado'), 'acesso: a lista mostra o perfil');
    if (IMAGENS) await p.screenshot({ path: path.join(IMAGENS, 'acesso-equipe.png'), fullPage: true });
    await p.click('#menu [data-a=sair]'); await p.waitForSelector('[data-f=entrar]');
    const perfilDe = async (perfil, areas) => { await t.interno('/interno/usuario/acesso', { usuarioId: outro, perfil, areas }); };
    const menuDe = () => p.$$eval('#menu a[data-m]', (l) => l.map((a) => a.dataset.m).sort());
    const entrarNovo = async () => { await entrar(p, t, 'outro@prado.test'); };
    const sair = async () => { await p.click('#menu [data-a=sair]'); await p.waitForSelector('[data-f=entrar]'); };
    // cada perfil: o menu, todas as telas abrem sem erro, sem botão que o servidor recusaria e sem link para tela fechada
    const TELAS = { completo: ['nova', 'incidental', 'consulta', 'defesa', 'carteira', 'prazos', 'faturas', 'suporte'], consulta: ['consulta', 'carteira', 'prazos', 'faturas', 'suporte'], indicacoes: ['nova', 'incidental', 'carteira', 'prazos', 'suporte'], defesas: ['consulta', 'defesa', 'carteira', 'prazos', 'suporte'], financeiro: ['faturas', 'suporte'] };
    for (const [perfil, telas] of Object.entries(TELAS)) {
      await perfilDe(perfil); await entrarNovo();
      const m = await menuDe();
      igual(m.filter((x) => ['nova', 'incidental', 'consulta', 'defesa', 'carteira', 'prazos', 'faturas', 'suporte'].includes(x)), telas.slice().sort(), `perfil ${perfil}: menu`);
      for (const h of m) {
        await ir(p, h);
        ok(!/não tem acesso|só consulta|undefined/.test(await texto(p, '#tela')), `perfil ${perfil}: #${h} abre (${(await texto(p, '#tela')).slice(0, 120)})`);
        const fechados = await p.$$eval('#tela a[href^="#"]', (l, abertas) => l.map((a) => a.getAttribute('href').slice(1).split('/')[0]).filter((x) => ['nova', 'incidental', 'consulta', 'defesa', 'carteira', 'prazos', 'faturas', 'suporte'].includes(x) && !abertas.includes(x)), telas);
        igual(fechados, [], `perfil ${perfil}: #${h} sem link para tela fechada`);
      }
      if (perfil === 'consulta') {
        await ir(p, `caso/${S.orc}`);
        igual(await p.locator('#tela [data-a=acao], #tela [data-a=recusar]').count(), 0, 'só consulta: caso sem aprovar nem recusar');
        await ir(p, `caso/${S.orc}/observacoes`);
        igual(await p.locator('#tela [data-f=observacao]').count(), 0, 'só consulta: sem escrever observação');
        await ir(p, 'suporte');
        igual(await p.locator('#tela [data-f=chamado]').count(), 0, 'só consulta: sem abrir chamado');
      }
      if (perfil === 'financeiro') {
        for (const h of ['carteira', `caso/${S.ativo}`, 'nova']) { await ir(p, h); ok(/não tem acesso/.test(await texto(p, '#tela')), `financeiro: #${h} avisa que não tem acesso`); }
        await ir(p, 'painel');
        ok(!/Minhas indicações|Fase processual|Processos ativos/.test(await texto(p, '#tela')) && /Minhas faturas/.test(await texto(p, '#tela')), 'financeiro: o painel só tem o que é dele');
        if (IMAGENS) await p.screenshot({ path: path.join(IMAGENS, 'acesso-painel-financeiro.png'), fullPage: true });
      }
      await sair();
    }
    await perfilDe('completo');

    // ----- bloqueio depois de 5 falhas -----
    for (let i = 0; i < 5; i++) { await limparAviso(p); await p.fill('[name=email]', 'outro@prado.test'); await p.fill('[name=senha]', `Errada${i}12345`); await p.press('[name=senha]', 'Enter'); await avisou(p, 'incorretos'); }
    await limparAviso(p);
    await p.fill('[name=senha]', SENHA); await p.press('[name=senha]', 'Enter');
    ok(await avisou(p, 'Muitas tentativas'), 'entrar: bloqueio depois de 5 falhas, mesmo com a senha certa');

    ok(!n.erros.length, `sem erro de JavaScript na sessão principal: ${n.erros.join(' | ')}`);
    const inesperados = naoTratados().filter((r) => !['/api/casos', '/api/prazos'].includes(r.url));
    ok(!inesperados.length, `sem 5xx inesperado: ${JSON.stringify(inesperados)}`);
  } finally { await n.ctx.close(); await t.fechar(); }
}

// ---------------------------------------------------------------- layout: 390 × 844 e 1366 × 768, menu no celular, Esc
async function layout(navegador) {
  const t = await subir(), S = semear(t);
  const adm = await t.interno('/interno/parceira', { empresaId: EMPRESA, nome: 'Paula Prado', email: EMAIL });
  for (const [l, a] of [[390, 844], [1366, 768]]) {
    const n = await novaPagina(navegador, t, { largura: l, altura: a }), { p } = n;
    try {
      if (l === 390) await aceitarConvite(p, t, adm.convite);
      await p.goto(`${t.base}/`);
      await p.waitForSelector('[data-f=entrar]');
      igual(await transborda(p), [], `layout ${l}: entrada sem estouro`);
      await entrar(p, t);
      const rascunho = (await p.evaluate((x) => api('/api/indicacoes', { tese: 'Revisão de imóveis', nome: 'Teste Layout', cpf: x, telefone: '51999990000', procedimento: 'Financiamento imobiliário', resumo: '' }), cpfNovo())).id;
      for (const h of ['painel', 'ajuda', 'nova', `nova/${rascunho}`, 'incidental', 'consulta', 'defesa', 'carteira', `caso/${S.ativo}`, `caso/${S.ativo}/prazos`, `caso/${S.ativo}/documentos`, `caso/${S.ativo}/outros`, `caso/${S.ativo}/historico`, `caso/${S.ativo}/observacoes`, 'prazos', `prazo/${S.p1}`, 'faturas', 'suporte', `suporte/${S.ch1}`, 'equipe', 'conta', 'comunicados']) {
        await ir(p, h);
        igual(await transborda(p), [], `layout ${l}: #${h} sem estouro horizontal`);
        await imagem(p, `${l}-${h.replace(/\//g, '-')}.png`);
      }
      if (l === 390) {
        await ir(p, `prazo/${S.p1}`); await recarrega(p, () => p.click('[data-a=ciencia]'));
        igual(await transborda(p), [], 'layout 390: prazo em andamento (formulário de baixa) sem estouro');
        await ir(p, `caso/${S.orc}`);
        await p.click('#tela [data-a=recusar]');
        const dlg = await p.evaluate(() => { const r = document.querySelector('#dlg form').getBoundingClientRect(); return { dentro: r.left >= 0 && r.right <= document.documentElement.clientWidth + 1, rolagem: document.scrollingElement.scrollWidth <= document.documentElement.clientWidth + 1 }; });
        igual(dlg, { dentro: true, rolagem: true }, 'layout 390: diálogo da recusa cabe na tela');
        await p.keyboard.press('Escape');
        await ir(p, 'painel');
        await p.click('#hmb');
        ok(await p.evaluate(() => document.getElementById('menu').classList.contains('ab')), 'celular: o botão Menu abre o menu');
        await p.keyboard.press('Escape');
        ok(await p.evaluate(() => !document.getElementById('menu').classList.contains('ab')), 'celular: Esc fecha o menu');
        await p.click('#hmb');
        await p.click('#menu a[data-m=painel]');
        await dormir(300);
        ok(await p.evaluate(() => !document.getElementById('menu').classList.contains('ab')), 'celular: tocar na tela atual no menu fecha o menu');
        await p.click('#hmb');
        await recarrega(p, () => p.click('#menu a[data-m=faturas]'));
        ok(await p.evaluate(() => !document.getElementById('menu').classList.contains('ab')), 'celular: escolher outra tela fecha o menu');
      }
      ok(!n.erros.length, `layout ${l}: sem erro de JavaScript: ${n.erros.join(' | ')}`);
    } finally { await n.ctx.close(); }
  }
  await t.fechar();
}

// ---------------------------------------------------------------- servidor fora do ar na abertura
async function aberturaComFalha(navegador) {
  const t = await subir(); semear(t);
  const adm = await t.interno('/interno/parceira', { empresaId: EMPRESA, nome: 'Paula Prado', email: EMAIL });
  const n = await novaPagina(navegador, t, { largura: 390, altura: 844 }), { p } = n;
  try {
    await aceitarConvite(p, t, adm.convite); await entrar(p, t);
    // Bitrix24 fora: /api/opcoes responde 503 duas vezes; a tela tenta de novo sozinha e abre
    let vezes = 0;
    await p.route('**/api/opcoes', (r) => (vezes++ < 2 ? r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ erro: 'O Bitrix24 está ocupado ou fora de alcance agora.' }) }) : r.continue()));
    await p.goto(`${t.base}/#painel`);
    ok(await pronto(p), 'abertura: com 503 passageiro o portal abre sozinho');
    await p.unroute('**/api/opcoes');
    // fora de vez: aparece a explicação e, com a rede de volta, a pessoa abre de novo sem estado quebrado
    await p.route('**/api/opcoes', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ erro: 'O Bitrix24 está ocupado ou fora de alcance agora.' }) }));
    await p.route('**/api/casos', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ erro: 'O Bitrix24 está ocupado ou fora de alcance agora.' }) }));
    await p.goto('about:blank');
    await p.goto(`${t.base}/#nova`);
    await dormir(5000);
    const corpo = await texto(p, '#tela');
    ok(/Bitrix24|servidor|instantes/.test(corpo), `abertura: falha persistente explica o que houve (veio "${corpo.slice(0, 120)}")`);
    ok(await p.locator('#menu').count() === 1, 'abertura: com o Bitrix24 fora, o menu continua usável');
    await p.unroute('**/api/opcoes'); await p.unroute('**/api/casos');
    await p.evaluate(() => { location.hash = 'prazos'; });
    await dormir(500);
    ok(!n.erros.length, `abertura: sem erro de JavaScript depois da falha: ${n.erros.join(' | ')}`);
  } finally { await n.ctx.close(); await t.fechar(); }
}

// ---------------------------------------------------------------- acesso (0.3.5): esqueci a senha, dois passos, nome, várias empresas
// Tudo no celular (390 × 844) e sem rolagem lateral; o que vem do servidor (nome da empresa, nome da pessoa) aparece como texto.
const TOTP = require(path.join(DIR, 'totp'));
const codigoDe = (chave, d = 0) => TOTP.codigo(TOTP.deBase32(chave), TOTP.passoDe(Date.now()) + d);
const semRolagem = (p) => p.evaluate(() => document.scrollingElement.scrollWidth <= document.documentElement.clientWidth + 1);
async function acesso(navegador) {
  const t = await subir(); semear(t);
  const MAL = '<img src=x onerror="window.__xss=1">';
  t.f.empresas.set(8, { ID: 8, TITLE: `Lima & Filhos ${MAL}`, COMPANY_TYPE: 'PARTNER', [dx('DOCSMONIT')]: [] });
  const adm = await t.interno('/interno/parceira', { empresaId: EMPRESA, nome: 'Paula Prado', email: EMAIL });
  const n = await novaPagina(navegador, t, { largura: 390, altura: 844 }), { p } = n;
  const desk = await novaPagina(navegador, t);
  try {
    await aceitarConvite(p, t, adm.convite);
    ok(await entrar(desk.p, t), 'acesso: admin entra no computador');
    // a admin cadastra o Rui pela equipe e ele cria a senha
    await ir(desk.p, 'equipe');
    await desk.p.fill('[data-f=usuario] [name=nome]', 'Rui Prado'); await desk.p.fill('[data-f=usuario] [name=email]', 'rui@prado.test');
    await recarrega(desk.p, () => desk.p.click('[data-f=usuario] button.p'));
    const linkRui = await desk.p.inputValue('#link input');
    await aceitarConvite(p, t, decodeURIComponent(linkRui.split('#convite=')[1]), 'SenhaDoRui123');

    // ----- esqueci minha senha (celular) -----
    await p.goto(`${t.base}/`); await p.waitForSelector('[data-f=entrar]');
    await p.fill('[data-f=entrar] [name=email]', 'rui@prado.test');
    await p.click('[data-a=esqueci]');
    await p.waitForSelector('[data-f=esqueci]');
    igual(await p.inputValue('[data-f=esqueci] [name=email]'), 'rui@prado.test', 'esqueci: o e-mail digitado vem junto');
    ok(await semRolagem(p), 'esqueci 390: sem rolagem lateral');
    await p.click('[data-f=esqueci] button.p');
    ok(await temTexto(p, '#login', 'o administrador da sua empresa e a DEXSATA foram avisados'), 'esqueci: resposta sempre igual');
    await p.click('[data-a=voltar-entrar]');
    await p.click('[data-a=esqueci]'); await p.fill('[data-f=esqueci] [name=email]', 'ninguem@prado.test'); await p.click('[data-f=esqueci] button.p');
    ok(await temTexto(p, '#login', 'o administrador da sua empresa e a DEXSATA foram avisados'), 'esqueci: e-mail que não existe recebe a mesma resposta');
    // a admin vê o pedido na equipe e gera o novo link
    await ir(desk.p, 'equipe');
    ok(await temTexto(desk.p, '#tela', 'Pediu nova senha em'), 'equipe: mostra "Pediu nova senha em <data>"');
    ok(await temTexto(desk.p, '#tela', '1 pessoa pediu uma nova senha'), 'equipe: aviso no topo');
    await recarrega(desk.p, () => desk.p.click('[data-a=equipe][data-ac=novo-link]:has-text("Gerar novo link")'));
    const linkNovo = await desk.p.inputValue('#link input');
    await p.goto(`${t.base}/#convite=${decodeURIComponent(linkNovo.split('#convite=')[1])}`);
    ok(await temTexto(p, '#login', 'Crie uma nova senha'), 'convite de redefinição: "Crie uma nova senha"');
    await p.fill('[name=senha]', 'NovaSenhaRui77'); await p.fill('[name=senha2]', 'NovaSenhaRui77'); await p.click('[data-f=convite] button');
    ok(await temTexto(p, '#login', 'Nova senha criada'), 'redefinição: nova senha criada');
    await ir(desk.p, 'equipe');
    ok(!(await texto(desk.p, '#tela')).includes('Pediu nova senha'), 'equipe: o pedido some quando a senha é redefinida');

    // ----- dois passos em Minha conta (celular) -----
    ok(await entrar(p, t, 'rui@prado.test', 'NovaSenhaRui77'), 'Rui entra com a nova senha');
    await ir(p, 'conta');
    await p.click('[data-a=dp-iniciar]');
    await p.waitForSelector('img.qr');
    ok(await p.evaluate(() => { const i = document.querySelector('img.qr'); return i.complete && i.naturalWidth > 0 && i.getBoundingClientRect().width <= document.documentElement.clientWidth; }), 'dois passos: o QR code (SVG local) aparece e cabe na tela');
    igual(await transborda(p), [], 'dois passos 390: QR e chave sem estouro');
    const chave = (await texto(p, '#dp-chave')).trim();
    ok(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/.test(chave), 'dois passos: a chave em texto, em grupos');
    await p.fill('#dp-codigo', '000000'); await p.click('[data-f=dp-ativar] button.p');
    ok(await avisou(p, 'Código incorreto'), 'dois passos: código errado avisa');
    await limparAviso(p);
    await p.fill('#dp-codigo', codigoDe(chave)); await p.click('[data-f=dp-ativar] button.p');
    await p.waitForSelector('#cods');
    igual(await p.locator('#cods span').count(), 8, 'dois passos: 8 códigos de recuperação');
    const recs = await p.locator('#cods span').allInnerTexts();
    igual(await transborda(p), [], 'dois passos 390: códigos sem estouro');
    await p.click('[data-a=dp-guardei]');
    ok(await temTexto(p, '#dp', 'Ativa'), 'dois passos: Minha conta mostra "Ativa"');
    ok((await texto(p, '#dp')).includes('Restam 8'), 'dois passos: 8 códigos restantes');
    // sair e entrar: pede o código
    await p.click('#tela [data-a=sair]'); await p.waitForSelector('[data-f=entrar]');
    await p.fill('[name=email]', 'rui@prado.test'); await p.fill('[name=senha]', 'NovaSenhaRui77'); await p.press('[name=senha]', 'Enter');
    await p.waitForSelector('[data-f=codigo]');
    ok(await semRolagem(p), 'código 390: sem rolagem lateral');
    await p.fill('[data-f=codigo] [name=codigo]', '123456'); await p.click('[data-f=codigo] button.p');
    ok(await avisou(p, 'Código incorreto'), 'entrar: código errado avisa e continua na etapa');
    await limparAviso(p);
    await p.fill('[data-f=codigo] [name=codigo]', codigoDe(chave, 1));
    await p.evaluate(() => { document.body.dataset.pronto = '0'; });
    await p.click('[data-f=codigo] button.p');
    ok(await pronto(p), 'entrar: com o código certo o Portal abre');
    // código de recuperação
    await p.click('#tela [data-a=sair]').catch(() => p.evaluate(() => AC.sair()));
    await p.waitForSelector('[data-f=entrar]');
    await p.fill('[name=email]', 'rui@prado.test'); await p.fill('[name=senha]', 'NovaSenhaRui77'); await p.press('[name=senha]', 'Enter');
    await p.waitForSelector('[data-f=codigo]');
    await p.fill('[data-f=codigo] [name=codigo]', recs[0]);
    await p.evaluate(() => { document.body.dataset.pronto = '0'; });
    await p.click('[data-f=codigo] button.p');
    ok(await pronto(p), 'entrar: com código de recuperação');
    ok(await avisou(p, 'Restam 7'), 'entrar: avisa quantos códigos de recuperação restam');
    await limparAviso(p);

    // ----- trocar o nome (Minha conta) e editar colega (Equipe) -----
    await ir(p, 'conta');
    await p.fill('#conta-nome', 'Rui'); await p.click('[data-f=nome] button.p');
    ok(await avisou(p, 'nome completo'), 'nome: só o primeiro nome é recusado');
    await limparAviso(p);
    await p.fill('#conta-nome', `Rui ${MAL} Prado`);
    await recarrega(p, () => p.click('[data-f=nome] button.p'));
    ok((await texto(p, '#tela')).includes(`Rui ${MAL} Prado`) && await p.locator('#conta-nome').inputValue() === `Rui ${MAL} Prado`, 'nome: o que foi digitado aparece como texto');
    await ir(desk.p, 'equipe');
    await desk.p.click('[data-a=editar-usuario]');
    await desk.p.fill('#dlg [name=nome]', 'Rui Prado Neto');
    await recarrega(desk.p, () => desk.p.click('#dlg button.p'));
    ok((await texto(desk.p, '#tela')).includes('Rui Prado Neto'), 'equipe: a admin troca o nome do colega');
    // a admin tira os dois passos do Rui (perdeu o celular): a sessão dele cai
    desk.responder({});
    await recarrega(desk.p, () => desk.p.click('[data-a=equipe][data-ac=desativar-dois-passos]'));
    ok(await avisou(desk.p, 'Dois passos desativados'), 'equipe: desativar dois passos do colega');

    // ----- a DEXSATA exige dois passos da empresa: quem não tem é levado a ativar logo depois de entrar -----
    igual((await t.interno('/interno/empresa/dois-passos', { empresaId: EMPRESA, exigir: true })).mudou, true, 'interno: exigir dois passos');
    await p.goto(`${t.base}/`); await p.waitForSelector('[data-f=entrar]');
    await p.fill('[name=email]', 'rui@prado.test'); await p.fill('[name=senha]', 'NovaSenhaRui77'); await p.press('[name=senha]', 'Enter');
    ok(await temTexto(p, '#login', 'exige a confirmação em dois passos'), 'obrigatório: a tela de ativação aparece antes do Portal');
    ok(!(await p.locator('#menu').count()), 'obrigatório: o Portal não abre antes de ativar');
    await p.click('[data-a=dp-iniciar]'); await p.waitForSelector('img.qr');
    ok(await semRolagem(p), 'obrigatório 390: sem rolagem lateral');
    const chave2 = (await texto(p, '#dp-chave')).trim();
    await p.fill('#dp-codigo', codigoDe(chave2)); await p.click('[data-f=dp-ativar] button.p');
    await p.waitForSelector('#cods');
    await p.evaluate(() => { document.body.dataset.pronto = '0'; });
    await p.click('[data-a=dp-guardei]');
    ok(await pronto(p) && await p.locator('#menu').count() === 1, 'obrigatório: ativou e o Portal abre');
    // a admin (sem dois passos) já está dentro: no próximo clique o Portal leva à ativação
    await desk.p.evaluate(() => { ir('painel'); });
    ok(await temTexto(desk.p, '#login', 'exige a confirmação em dois passos'), 'obrigatório: quem já estava dentro é levado à ativação');
    await t.interno('/interno/empresa/dois-passos', { empresaId: EMPRESA, exigir: false });

    // ----- o mesmo e-mail em duas empresas -----
    const outra = await t.interno('/interno/parceira', { empresaId: 8, nome: 'Paula Prado', email: EMAIL });
    await t.interno('/interno/situacao', { empresaId: 8, situacao: 'ativa' });
    await aceitarConvite(p, t, outra.convite);
    await p.fill('[name=email]', EMAIL); await p.fill('[name=senha]', SENHA); await p.press('[name=senha]', 'Enter');
    await p.waitForSelector('[data-a=escolher-empresa]');
    igual(await p.locator('[data-a=escolher-empresa]').count(), 2, 'várias empresas: "Escolha a empresa" lista as duas');
    ok((await texto(p, '#login')).includes(`Lima & Filhos ${MAL}`), 'várias empresas: o nome da empresa aparece como texto');
    ok(await semRolagem(p), 'escolha da empresa 390: sem rolagem lateral');
    await p.evaluate(() => { document.body.dataset.pronto = '0'; });
    await p.click('[data-a=escolher-empresa]:has-text("Auto Center Prado")');
    ok(await pronto(p), 'várias empresas: escolheu e entrou');
    ok((await texto(p, '#tela')).includes('Auto Center Prado'), 'várias empresas: a sessão é da empresa escolhida');
    await p.click('#hmb');
    ok(await p.locator('#menu [data-a=trocar-empresa]').isVisible(), 'várias empresas: "Trocar de empresa" no menu');
    await p.click('#menu [data-a=trocar-empresa]');
    await p.fill('#dlg [name=senha]', 'errada-12345'); await p.click('#dlg button.p');
    ok(await avisou(p, 'Senha incorreta'), 'trocar de empresa: senha errada avisa');
    await limparAviso(p);
    ok(await p.evaluate(() => { const r = document.querySelector('#dlg form').getBoundingClientRect(); return r.right <= document.documentElement.clientWidth + 1; }), 'trocar de empresa 390: o diálogo cabe');
    await p.fill('#dlg [name=senha]', SENHA);
    await p.evaluate(() => { document.body.dataset.pronto = '0'; });
    await p.click('#dlg button.p');
    ok(await pronto(p), 'trocar de empresa: entrou na outra');
    ok((await texto(p, '#menu .pe b')).includes(`Lima & Filhos ${MAL}`), 'trocar de empresa: o menu mostra a outra empresa, como texto');
    ok(await p.evaluate(() => !window.__xss && !document.querySelector('#raiz img[src="x"]')), 'nada do que veio do servidor virou HTML');
    for (const h of ['painel', 'conta', 'equipe']) { await ir(p, h); igual(await transborda(p), [], `várias empresas 390: #${h} sem estouro`); }

    ok(!n.erros.length, `acesso: sem erro de JavaScript no celular: ${n.erros.join(' | ')}`);
    ok(!desk.erros.length, `acesso: sem erro de JavaScript no computador: ${desk.erros.join(' | ')}`);
    ok(!n.respostas.concat(desk.respostas).some((r) => r.status >= 500), 'acesso: sem 5xx');
  } finally { await n.ctx.close(); await desk.ctx.close(); await t.fechar(); }
}

// ================================================================ 3) VELOCIDADE
async function velocidade(navegador, rotulo) {
  const t = await subir({ atraso: 120 }); semear(t);   // 120 ms por chamada ao Bitrix24 (webhook real: 100 a 400 ms)
  const adm = await t.interno('/interno/parceira', { empresaId: EMPRESA, nome: 'Paula Prado', email: EMAIL });
  await fetch(`${t.base}/api/convite`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DX': '1' }, body: JSON.stringify({ token: adm.convite, senha: SENHA }) });
  const ctx = await navegador.newContext({ viewport: { width: 390, height: 844 }, locale: 'pt-BR' });
  const p = await ctx.newPage();
  await p.addInitScript(() => { window.__lt = []; try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push(Math.round(e.duration)))).observe({ type: 'longtask', buffered: true }); } catch { /* sem suporte */ } });
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Network.enable');
  const medir = () => {
    const r = { pedidos: 0, bytes: 0, api: [], t0: Date.now(), porId: new Map() };
    const ini = (e) => { r.pedidos++; r.porId.set(e.requestId, { url: e.request.url.replace(t.base, ''), ini: Date.now() - r.t0 }); };
    const fim = (e) => { r.bytes += e.encodedDataLength; const q = r.porId.get(e.requestId); if (q) { q.fim = Date.now() - r.t0; q.bytes = e.encodedDataLength; if (q.url.startsWith('/api/')) r.api.push(q); } };
    const resp = (e) => { const q = r.porId.get(e.requestId); if (q) { q.status = e.response.status; q.ce = e.response.headers['content-encoding'] || e.response.headers['Content-Encoding'] || ''; q.cc = e.response.headers['cache-control'] || e.response.headers['Cache-Control'] || ''; } };
    cdp.on('Network.requestWillBeSent', ini); cdp.on('Network.loadingFinished', fim); cdp.on('Network.responseReceived', resp);
    r.parar = () => { cdp.off('Network.requestWillBeSent', ini); cdp.off('Network.loadingFinished', fim); cdp.off('Network.responseReceived', resp); };
    return r;
  };
  const lento = async () => { await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: Math.round(1.6e6 / 8), uploadThroughput: Math.round(0.75e6 / 8) }); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); };
  const listaPronta = () => p.waitForFunction(() => document.querySelectorAll('#tela table tr.lk').length > 0, null, { timeout: 60000, polling: 50 });
  const res = {};
  try {
    // a) página de entrada (sem sessão)
    await lento(); await cdp.send('Network.clearBrowserCache');
    let m = medir(); let t0 = Date.now();
    await p.goto(`${t.base}/`); await p.waitForSelector('[data-f=entrar]', { timeout: 60000 });
    res.entrada = { ms: Date.now() - t0, pedidos: m.pedidos, bytes: m.bytes, pagina: [...m.porId.values()].find((q) => q.url === '/') };
    m.parar();
    // entrar (sem medir)
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await p.fill('[name=email]', EMAIL); await p.fill('[name=senha]', SENHA); await p.press('[name=senha]', 'Enter');
    await listaPronta();
    // b) primeira abertura com sessão, cache do navegador vazio, até a lista de casos
    await lento(); await cdp.send('Network.clearBrowserCache');
    await p.goto('about:blank');
    m = medir(); t0 = Date.now();
    await p.goto(`${t.base}/#painel`); await listaPronta();
    res.primeira = { ms: Date.now() - t0, pedidos: m.pedidos, bytes: m.bytes, api: m.api.slice().sort((a, b) => a.ini - b.ini), pagina: [...m.porId.values()].find((q) => q.url === '/'), longas: await p.evaluate(() => window.__lt.slice()) };
    await dormir(500); m.parar();
    // c) reabertura (cache do navegador cheio)
    await p.goto('about:blank');
    m = medir(); t0 = Date.now();
    await p.goto(`${t.base}/#painel`); await listaPronta();
    res.reabertura = { ms: Date.now() - t0, pedidos: m.pedidos, bytes: m.bytes, pagina: [...m.porId.values()].find((q) => q.url === '/'), longas: await p.evaluate(() => window.__lt.slice()) };
    await dormir(500); m.parar();
    // d) trocar de tela: painel → carteira → pasta de um caso → aba
    m = medir(); t0 = Date.now();
    await p.evaluate(() => { location.hash = 'carteira'; }); await listaPronta();
    const caso = await p.evaluate(() => document.querySelector('#tela tr.lk').dataset.id);
    await p.evaluate((id) => { location.hash = `caso/${id}`; }, caso);
    await p.waitForFunction(() => document.querySelector('.tabs a.on'), null, { timeout: 60000, polling: 50 });
    await p.evaluate((id) => { location.hash = `caso/${id}/historico`; }, caso);
    await p.waitForFunction(() => /historico/.test(document.querySelector('.tabs a.on')?.getAttribute('href') || ''), null, { timeout: 60000, polling: 50 });
    res.navegacao = { ms: Date.now() - t0, pedidos: m.pedidos, bytes: m.bytes, api: m.api.map((q) => q.url) };
    m.parar();
    res.bitrix = Object.values(t.conta).reduce((s, v) => s + v, 0);
  } finally { await ctx.close(); await t.fechar(); }
  const kb = (b) => `${(b / 1024).toFixed(1)} KB`;
  console.log(`\n== velocidade (${rotulo}) — 4G lento: 1,6 Mbps, 150 ms, CPU 4x; Bitrix24 de mentira com 120 ms por chamada ==`);
  console.log(`entrada sem sessão:   ${res.entrada.ms} ms · ${res.entrada.pedidos} pedidos · ${kb(res.entrada.bytes)} · index.html ${kb(res.entrada.pagina?.bytes || 0)} (${res.entrada.pagina?.ce || 'sem compressão'}; cache "${res.entrada.pagina?.cc}")`);
  console.log(`primeira abertura:    ${res.primeira.ms} ms até a lista de casos · ${res.primeira.pedidos} pedidos · ${kb(res.primeira.bytes)} · tarefas longas ${JSON.stringify(res.primeira.longas)}`);
  for (const q of res.primeira.api) console.log(`    ${String(q.ini).padStart(5)}–${String(q.fim).padEnd(5)} ms  ${q.url.padEnd(16)} ${kb(q.bytes || 0)} ${q.ce || ''}`);
  console.log(`reabertura:           ${res.reabertura.ms} ms · ${res.reabertura.pedidos} pedidos · ${kb(res.reabertura.bytes)} · index.html status ${res.reabertura.pagina?.status} ${kb(res.reabertura.pagina?.bytes || 0)}`);
  console.log(`painel→carteira→caso→aba: ${res.navegacao.ms} ms · ${res.navegacao.pedidos} pedidos · ${kb(res.navegacao.bytes)} · ${res.navegacao.api.join(', ')}`);
  console.log(`chamadas ao Bitrix24 no total: ${res.bitrix}`);
  return res;
}

// ================================================================ principal
(async () => {
  const navegador = await chromium.launch();
  try {
    if (SO_VELOCIDADE) { await velocidade(navegador, DIR === __dirname ? 'atual' : DIR); return; }
    await funcoes(navegador);
    await layout(navegador);
    await aberturaComFalha(navegador);
    await acesso(navegador);
    const v = await velocidade(navegador, 'atual');
    ok(v.entrada.pagina && /br|gzip/.test(v.entrada.pagina.ce), 'velocidade: página servida comprimida');
    ok(v.entrada.pagina && v.entrada.pagina.bytes < 36 * 1024, `velocidade: página com menos de 36 KB na rede (veio ${v.entrada.pagina && v.entrada.pagina.bytes})`);
    ok(v.reabertura.pagina && v.reabertura.pagina.bytes < 2048, `velocidade: reabertura só confere a página (304), sem baixar de novo (veio ${v.reabertura.pagina && v.reabertura.pagina.bytes} bytes)`);
    const primeiraApi = v.primeira.api.filter((q) => q.url.startsWith('/api/'));
    const opcoes = primeiraApi.find((q) => q.url === '/api/opcoes'), casos = primeiraApi.find((q) => q.url === '/api/casos');
    ok(!opcoes || !casos || casos.ini < opcoes.fim, 'velocidade: a lista de casos não espera /api/opcoes terminar');
    ok(v.navegacao.api.filter((u) => u.startsWith('/api/caso?')).length <= 1, 'velocidade: trocar de aba na pasta não busca o caso de novo');
  } catch (e) { ok(false, `roteiro parou: ${e.stack || e}`); }
  finally { await navegador.close(); console.log(`${total} verificações, ${falhas.length} falhas`); if (falhas.length) process.exitCode = 1; }
})();
