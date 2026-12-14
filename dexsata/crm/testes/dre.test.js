'use strict';
// Módulo "dre" (crm/modulos/dre.js): #dre, receitas e despesas · resultado da empresa.
// Quem entra em cada rota, a validação da entrada, o caminho feliz de cada ação conferido no Bitrix24 de mentira e no banco,
// cada recusa sem gravar nada, as regras de cada número da DRE e o número de chamadas ao Bitrix24.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const { pdfMinimo } = require('./navegador');
const R = require('../../lib/regras');
const { regras } = require('../modulos/dre');

const AGORA = '2026-12-14T15:00:00.000Z';        // segunda-feira, 12h em Brasília
const HOJE = '2026-12-14';
const DIRETOR = 901, COORD_TEC = 902, COORD_ADM = 903, FINANCEIRO = 904, ADVOGADO = 905, COMERCIAL = 906, SEM_PERFIL = 999;
const dx = (c) => `UF_CRM_DX_${c}`;
const COMPROVANTE = { nome: 'comprovante.pdf', base64: pdfMinimo('Comprovante de pagamento').toString('base64') };

async function cena(t, opcoes = {}) {
  const a = await montar({ modulos: ['dre'], relogio: () => new Date(AGORA), ...opcoes });
  t.after(() => a.fechar());
  return a;
}
const parametro = (a, k, v) => a.db.ins('config', { k, v: JSON.stringify(v) });
const escritas = (a) => a.f.chamadas.filter((c) => /\.(add|update|delete|upload|uploadfile|addsubfolder)$/i.test(c.metodo)).length;
const foto = (a) => [escritas(a), a.db.get('SELECT COUNT(*) n FROM auditoria').n, a.db.get('SELECT COUNT(*) n FROM anexos').n, a.f.negocios.size].join('|');
const negocio = (a, id) => a.f.negocios.get(Number(id));
function nomeDaEtapa(a, d) {
  for (const funil of ['Despesas', 'Faturas']) for (const nome of ETAPAS[funil]) if (a.f.etapa(funil, nome) === d.STAGE_ID) return nome;
  return d.STAGE_ID;
}
const ETAPAS = { Despesas: ['A pagar', 'Agendada', 'Atrasada', 'Paga', 'Cancelada'], Faturas: ['A vencer', 'Vence em breve', 'Vencida', 'Recebida · aguardando repasse', 'Paga', 'Cancelada'] };
const diaDe = (v) => String(v || '').slice(0, 10);
const dinheiroDe = (v) => Number(String(v || '0').split('|')[0]);

// ---------- dados no Bitrix24 de mentira ----------
function fatura(a, o = {}) {
  const { tipo = 'Pacote mensal', valor = 1000, vence = '2026-11-10', pagoEm, valorPago, multa, honorarios, repasseEm, repasseValor, parcela, cobranca, titulo } = o;
  const acordo = tipo === 'Parcela de acordo', empresa = o.empresa === undefined ? (acordo || !tipo ? null : 'Revisa Mais Consultoria') : o.empresa;
  const etapaInicial = o.etapa || (pagoEm ? (acordo && !repasseEm ? 'Recebida · aguardando repasse' : 'Paga') : 'A vencer');
  return a.f.novo('Faturas', etapaInicial, {
    TITLE: titulo || `${tipo || 'Receita avulsa'} · teste`, OPPORTUNITY: valor, VENCE: vence, COMPET: vence.slice(0, 7),
    ...(tipo ? { FATTIPO: tipo } : {}), ...(empresa ? { COMPANY_ID: a.empresas[empresa] } : {}),
    ...(pagoEm ? { PAGOEM: pagoEm, VLPAGO: valorPago ?? valor } : {}), ...(multa ? { MULTA: multa } : {}),
    ...(honorarios !== undefined ? { HONOR: honorarios } : {}), ...(acordo && pagoEm ? { RECEBEM: pagoEm } : {}),
    ...(repasseEm ? { REPEM: repasseEm, REPVALOR: repasseValor } : {}), ...(parcela ? { PARCELA: parcela } : {}), ...(cobranca ? { ASAASCOB: cobranca } : {}),
  });
}
function despesa(a, o = {}) {
  const { titulo = 'Aluguel e condomínio da sede', valor = 1000, categoria = 'Aluguel e condomínio', favorecido = 'Imobiliária Centro', vence = '2026-11-07',
    pagoEm, valorPago, recorrencia = 'Mensal', competencia, origem, para } = o;
  const etapaInicial = o.etapa || (pagoEm ? 'Paga' : 'A pagar');
  return a.f.novo('Despesas', etapaInicial, {
    TITLE: titulo, OPPORTUNITY: valor, VENCE: vence, FAVOREC: favorecido, COMPET: competencia || vence.slice(0, 7),
    ...(categoria ? { DESPCAT: categoria } : {}), ...(recorrencia ? { RECORR: recorrencia } : {}), ...(origem ? { DESPORIG: origem } : {}),
    ...(pagoEm ? { PAGOEM: pagoEm, VLPAGO: valorPago ?? valor } : {}), ...(para ? { PAGOEM: para } : {}),
  });
}
function lead(a, o = {}) {
  const { origem = 'Lead de tráfego', campanha = 'Meta Ads · Rescisão', criado = '2026-11-05T15:00:00.000Z', assinado } = o;
  return a.f.novo('Trabalhista', assinado ? 'Assinado · reunião' : 'Novo lead', {
    TITLE: 'Lead trabalhista', ORIGEM: origem, CAMPANHA: campanha, DATE_CREATE: criado, ...(assinado ? { CONTASSEM: assinado } : {}),
  });
}

// Novembro de 2026 com tudo o que a DRE separa; outubro e dezembro para o regime de caixa, o comparativo e os lançamentos.
function cenario(a) {
  parametro(a, 'aliquota_pct', 6);
  parametro(a, 'rem_advogada_pct', 20);               // rem_comercial_pct fica no padrão (10%), sem gravar: "[validar]"
  const F = {
    pacote: fatura(a, { valor: 10000, pagoEm: '2026-11-10', cobranca: 'pay_1' }),
    comMulta: fatura(a, { valor: 5000, valorPago: 5100, multa: 100, pagoEm: '2026-11-20', cobranca: 'pay_2' }),
    orcamento: fatura(a, { tipo: 'Orçamento', valor: 2000, pagoEm: '2026-11-15' }),
    repassada: fatura(a, { tipo: 'Parcela de acordo', valor: 3000, honorarios: 900, pagoEm: '2026-11-12', repasseEm: '2026-11-16', repasseValor: 2100, parcela: '1/3', titulo: 'Parcela 1/3 · Ana Souza × Metalúrgica Sul' }),
    aguardando: fatura(a, { tipo: 'Parcela de acordo', valor: 2000, honorarios: 600, pagoEm: '2026-11-25', parcela: '2/3', titulo: 'Parcela 2/3 · Ana Souza × Metalúrgica Sul' }),
    avulsa: fatura(a, { tipo: '', valor: 500, pagoEm: '2026-11-05', titulo: 'Palestra na associação comercial' }),
    emDezembro: fatura(a, { valor: 7000, vence: '2026-11-10', pagoEm: '2026-12-02' }),
    cancelada: fatura(a, { valor: 900, etapa: 'Cancelada' }),
    aVencer: fatura(a, { valor: 1200, vence: '2026-12-30' }),
    outubro: fatura(a, { valor: 8000, vence: '2026-10-10', pagoEm: '2026-10-10' }),
  };
  const D = {
    folha: despesa(a, { titulo: 'Folha de salários', categoria: 'Folha e encargos', valor: 8000, pagoEm: '2026-11-05', favorecido: 'Equipe (14)' }),
    prolabore: despesa(a, { titulo: 'Pró-labore dos sócios', categoria: 'Pró-labore', valor: 3000, pagoEm: '2026-11-06', favorecido: 'Sócios (2)' }),
    trafego: despesa(a, { titulo: 'Tráfego pago · Meta Ads · Rescisão', categoria: 'Tráfego pago', valor: 1200, pagoEm: '2026-11-08', favorecido: 'Meta Ads', recorrencia: 'Por campanha', origem: 'Campanha Meta Ads · Rescisão' }),
    aluguel: despesa(a, { valor: 2500, pagoEm: '2026-11-07' }),
    asaas: despesa(a, { titulo: 'Tarifas de cobrança · novembro', categoria: 'Impostos e taxas', valor: 7.5, pagoEm: '2026-11-30', favorecido: 'Asaas' }),
    guia: despesa(a, { titulo: 'Simples Nacional · receita de outubro de 2026', categoria: 'Impostos e taxas', valor: 1100, pagoEm: '2026-11-20', favorecido: 'Receita Federal' }),
    remuneracao: despesa(a, { titulo: 'Remuneração da advogada · honorários de outubro de 2026', categoria: 'Remuneração sobre honorários', valor: 450, pagoEm: '2026-11-18', favorecido: 'Dra. Renata Moura' }),
    outras: despesa(a, { titulo: 'Material de escritório', categoria: 'Outras', valor: 300, pagoEm: '2026-11-21', favorecido: 'Papelaria', recorrencia: 'Não repete' }),
    semCategoria: despesa(a, { titulo: 'Despesa sem categoria', categoria: '', valor: 200, pagoEm: '2026-11-22', favorecido: 'Diversos', recorrencia: 'Não repete' }),
    atrasada: despesa(a, { titulo: 'Folha de salários · 13º', categoria: 'Folha e encargos', valor: 9000, vence: '2026-11-28', etapa: 'Atrasada', recorrencia: 'Não repete' }),
    dezembro: despesa(a, { valor: 2500, vence: '2026-12-01', pagoEm: '2026-12-01' }),
    cancelada: despesa(a, { titulo: 'Curso de atualização', categoria: 'Outras', valor: 800, etapa: 'Cancelada', recorrencia: 'Não repete' }),
    agendada: despesa(a, { titulo: 'Honorários contábeis', categoria: 'Contabilidade', valor: 2200, vence: '2026-12-17', etapa: 'Agendada', para: '2026-12-20' }),
  };
  lead(a, { criado: '2026-11-05T15:00:00.000Z', assinado: '2026-11-20T15:00:00.000Z' });
  lead(a, { criado: '2026-11-10T15:00:00.000Z' });
  lead(a, { campanha: 'Google Ads · FGTS', criado: '2026-11-12T15:00:00.000Z' });
  lead(a, { origem: 'Indicação', criado: '2026-11-06T15:00:00.000Z' });
  lead(a, { criado: '2026-10-30T15:00:00.000Z', assinado: '2026-11-03T15:00:00.000Z' });
  lead(a, { criado: '2026-12-01T15:00:00.000Z' });
  return { F, D };
}

async function painel(a, q = '', usuario = FINANCEIRO) {
  const r = await a.get(`/api/dre/painel${q ? `?${q}` : ''}`, { usuario });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  return r.corpo;
}
const linha = (p, id) => p.dre.linhas.find((l) => l.id === id);
const valores = (p) => Object.fromEntries(p.dre.linhas.filter((l) => l.id).map((l) => [l.id, l.valor]));
const POSTS = [
  ['/api/dre/lancar', { tipo: 'despesa', titulo: 'Aluguel de dezembro', valor: '2.500,00', vence: '2026-12-20', categoria: 'Aluguel e condomínio' }],
  ['/api/dre/pagar', { id: 1 }], ['/api/dre/agendar', { id: 1, para: '2026-12-20' }], ['/api/dre/cancelar', { id: 1, motivo: 'Lançada em duplicidade.' }],
  ['/api/dre/receber', { id: 1 }], ['/api/dre/recorrentes', { mes: '2026-12', ids: [1] }],
];

// ---------- quem entra ----------

test('rotas do módulo: todas com a regra do módulo "dre"; as que gravam pedem o nível total; nenhum perfil tem "proprios" no DRE', async (t) => {
  const a = await cena(t);
  const regrasDasRotas = Object.fromEntries(a.app.rotas.filter((r) => r.caminho.startsWith('/api/dre/')).map((r) => [`${r.metodo} ${r.caminho}`, r.regra]));
  assert.deepEqual(Object.keys(regrasDasRotas).sort(), [
    'GET /api/dre/comprovante', 'GET /api/dre/painel', 'GET /api/dre/pdf', 'GET /api/dre/recorrentes',
    'POST /api/dre/agendar', 'POST /api/dre/cancelar', 'POST /api/dre/lancar', 'POST /api/dre/pagar', 'POST /api/dre/receber', 'POST /api/dre/recorrentes',
  ]);
  for (const [rota, regra] of Object.entries(regrasDasRotas)) {
    assert.equal(regra.modulo, 'dre', rota);
    if (rota.startsWith('POST')) assert.equal(regra.acao, 'total', rota);
  }
  // O DRE é tudo ou nada: não há "só os meus" a filtrar.
  for (const perfil of R.ORDEM) assert.ok(['total', ''].includes(R.nivel(perfil, 'dre')), perfil);
  assert.deepEqual(R.ORDEM.filter((p) => R.nivel(p, 'dre') === 'total'), ['diretor', 'financeiro']);
});

test('sem identidade do Gateway: 401; sem perfil no CRM: 403 em todas as rotas, sem gravar nada', async (t) => {
  const a = await cena(t);
  const { D } = cenario(a);
  const antes = foto(a);
  assert.equal((await a.get('/api/dre/painel', { usuario: null })).status, 401);
  for (const caminho of ['/api/dre/painel', '/api/dre/pdf', '/api/dre/recorrentes', `/api/dre/comprovante?id=${D.folha}`]) {
    assert.equal((await a.get(caminho, { usuario: SEM_PERFIL })).status, 403, caminho);
  }
  for (const [caminho, corpo] of POSTS) assert.equal((await a.post(caminho, corpo, { usuario: SEM_PERFIL })).status, 403, caminho);
  assert.equal(foto(a), antes);
});

test('perfis sem o módulo (coordenações, advogado, comercial): 403 em leitura e em ação, sem gravar nada', async (t) => {
  const a = await cena(t);
  const { D } = cenario(a);
  const antes = foto(a);
  for (const usuario of [COORD_TEC, COORD_ADM, ADVOGADO, COMERCIAL, 907]) {
    for (const caminho of ['/api/dre/painel', '/api/dre/pdf', '/api/dre/recorrentes', `/api/dre/comprovante?id=${D.folha}`]) {
      assert.equal((await a.get(caminho, { usuario })).status, 403, `${usuario} ${caminho}`);
    }
    for (const [caminho, corpo] of POSTS) {
      const id = caminho.endsWith('receber') ? D.folha : D.atrasada;
      assert.equal((await a.post(caminho, { ...corpo, ...(corpo.id ? { id } : {}) }, { usuario })).status, 403, `${usuario} ${caminho}`);
    }
  }
  assert.equal(foto(a), antes);
});

test('diretoria e financeiro veem a mesma tela inteira; a diretoria "vendo como" outro perfil segue as regras dele', async (t) => {
  const a = await cena(t);
  cenario(a);
  const fin = await painel(a, '', FINANCEIRO), dir = await painel(a, '', DIRETOR);
  assert.deepEqual(dir, fin);
  assert.equal((await a.get('/api/dre/painel', { usuario: DIRETOR, como: 'advogado' })).status, 403);
  assert.equal((await a.get('/api/dre/painel', { usuario: DIRETOR, como: 'coord_adm' })).status, 403);
  assert.equal((await a.get('/api/dre/painel', { usuario: DIRETOR, como: 'financeiro' })).status, 200);
});

test('POST sem o cabeçalho X-DX ou com corpo que não é JSON é recusado antes de chegar à rota', async (t) => {
  const a = await cena(t);
  const { D } = cenario(a);
  const antes = foto(a);
  for (const [caminho, corpo] of POSTS) assert.equal((await a.post(caminho, { ...corpo, ...(corpo.id ? { id: D.atrasada } : {}) }, { usuario: FINANCEIRO, semXDX: true })).status, 403, caminho);
  assert.equal((await a.post('/api/dre/lancar', 'tipo=despesa', { usuario: FINANCEIRO, tipo: 'application/x-www-form-urlencoded' })).status, 415);
  assert.equal(foto(a), antes);
});

// ---------- a DRE: de onde sai cada número ----------

test('DRE de novembro em regime de caixa: receitas por linha, remunerações, impostos, Asaas, despesas por categoria, resultado e margem', async (t) => {
  const a = await cena(t);
  cenario(a);
  const p = await painel(a);
  assert.deepEqual([p.periodo, p.ref, p.rotulo, p.de, p.ate, p.emCurso, p.hoje], ['mes', '2026-11', 'novembro/2026', '2026-11-01', '2026-11-30', false, HOJE]);
  assert.deepEqual(valores(p), {
    pacotes: 15000, orcamentos: 2000, honorarios: 1500, multas: 100, outrasReceitas: 500, receitaBruta: 19100,
    remAdvogada: -300, remComercial: -150, impostos: -1146, asaas: -7.5, receitaLiquida: 17496.5,
    folha: -8000, prolabore: -3000, trafego: -1200, aluguel: -2500, sistemas: 0, contabilidade: 0, energia: 0, outras: -500, totalDespesas: -15200,
    resultado: 2296.5,
  });
  assert.equal(linha(p, 'pacotes').pct, 78.5);
  assert.equal(linha(p, 'remAdvogada').pct, 1.6);
  assert.equal(linha(p, 'resultado').pct, 12);
  assert.equal(linha(p, 'resultado').conta, 'Resultado do mês (lucro)');
  assert.equal(linha(p, 'asaas').conta, 'Taxas Asaas · 2 boletos');
  assert.equal(linha(p, 'impostos').conta, 'Impostos sobre a receita · 6%');
  assert.equal(linha(p, 'remAdvogada').conta, 'Advogada trabalhista · 20% do lucro dos honorários');
  assert.equal(linha(p, 'remComercial').conta, 'Comercial · 10% do lucro dos honorários [validar]');
  // Guias de imposto e pagamentos de remuneração quitam o que a DRE já calculou: aparecem à parte, não somam de novo.
  assert.deepEqual(p.dre.quitacoes, { remuneracoes: 450, guias: 1100 });
  assert.deepEqual(p.indicadores, {
    receitaBruta: { valor: 19100, variacao: 139 }, deducoes: { valor: 1603.5, semAliquota: false }, despesas: { valor: 15200 },
    resultado: { valor: 2296.5, margem: 12 }, saldo: null,
  });
  assert.deepEqual(p.cada100.map((x) => [x.id, x.valor]), [['remuneracoes', 2.4], ['impostos', 6], ['folha', 57.6], ['trafego', 6.3], ['outros', 15.7], ['lucro', 12]]);
});

test('sem alíquota gravada em Parâmetros: a linha mostra [ALÍQUOTA], fica sem valor e nada é descontado', async (t) => {
  const a = await cena(t);
  cenario(a);
  a.db.run("DELETE FROM config WHERE k = 'aliquota_pct'");
  const p = await painel(a);
  const imp = linha(p, 'impostos');
  assert.equal(imp.conta, 'Impostos sobre a receita · [ALÍQUOTA]');
  assert.deepEqual([imp.valor, imp.pct, imp.semAliquota], [null, null, true]);
  assert.equal(linha(p, 'receitaLiquida').valor, 19100 - 450 - 7.5);
  assert.equal(linha(p, 'resultado').valor, 19100 - 450 - 7.5 - 15200);
  assert.deepEqual(p.indicadores.deducoes, { valor: 457.5, semAliquota: true });
  assert.equal(p.parametros.aliquota, null);
});

test('remunerações: "[validar]" até a diretoria gravar em Parâmetros um valor que vale (D.paramDefinido); gravado fora do formato vale o padrão', async (t) => {
  const a = await cena(t);
  cenario(a);                                                  // rem_advogada_pct gravado (20%); rem_comercial_pct no padrão (10%)
  a.db.run("UPDATE config SET v = ? WHERE k = 'rem_advogada_pct'", JSON.stringify(150));     // percentual acima de 100
  a.db.ins('config', { k: 'rem_comercial_pct', v: 'não é JSON' });
  let p = await painel(a);
  assert.equal(linha(p, 'remAdvogada').conta, 'Advogada trabalhista · 20% do lucro dos honorários [validar]');
  assert.equal(linha(p, 'remComercial').conta, 'Comercial · 10% do lucro dos honorários [validar]');
  assert.deepEqual([linha(p, 'remAdvogada').valor, linha(p, 'remComercial').valor], [-300, -150]);
  a.db.run("UPDATE config SET v = ? WHERE k = 'rem_comercial_pct'", JSON.stringify(12.5));
  a.db.run("UPDATE config SET v = ? WHERE k = 'rem_advogada_pct'", JSON.stringify(20));
  p = await painel(a);
  assert.equal(linha(p, 'remAdvogada').conta, 'Advogada trabalhista · 20% do lucro dos honorários');
  assert.equal(linha(p, 'remComercial').conta, 'Comercial · 12,5% do lucro dos honorários');
  assert.deepEqual([linha(p, 'remAdvogada').valor, linha(p, 'remComercial').valor], [-300, -187.5]);
});

test('parcela de acordo: só os honorários são receita; o resto é conta de terceiros (recebido, repassado e a repassar hoje)', async (t) => {
  const a = await cena(t);
  cenario(a);
  const p = await painel(a);
  assert.equal(linha(p, 'honorarios').valor, 1500);
  assert.deepEqual(p.terceiros, { recebido: 5000, honorarios: 1500, repassado: 2100, parcelas: 2, aRepassar: 1400 });
  const dez = await painel(a, 'ref=2026-12');
  assert.deepEqual([dez.terceiros.recebido, dez.terceiros.repassado, dez.terceiros.aRepassar], [0, 0, 1400]);
});

test('regime de caixa: conta o dia do pagamento — fatura vencida em novembro e paga em dezembro entra em dezembro; o que está em aberto não entra', async (t) => {
  const a = await cena(t);
  cenario(a);
  const dez = await painel(a, 'ref=2026-12');
  assert.deepEqual([dez.rotulo, dez.emCurso, linha(dez, 'pacotes').valor, linha(dez, 'aluguel').valor, linha(dez, 'folha').valor], ['dezembro/2026', true, 7000, -2500, 0]);
  assert.equal(dez.indicadores.receitaBruta.variacao, -63);       // 7.000 contra 19.100
  const out = await painel(a, 'ref=2026-10');
  assert.deepEqual([out.indicadores.receitaBruta.valor, out.indicadores.receitaBruta.variacao, linha(out, 'impostos').valor], [8000, null, -480]);
});

test('trimestre e ano somam os meses do período civil; os rótulos e o comparativo acompanham', async (t) => {
  const a = await cena(t);
  cenario(a);
  const tri = await painel(a, 'periodo=trimestre&ref=2026-11');
  assert.deepEqual([tri.rotulo, tri.de, tri.ate, tri.emCurso, tri.indicadores.receitaBruta.valor, tri.indicadores.despesas.valor], ['4º trimestre/2026', '2026-10-01', '2026-12-31', true, 34100, 17700]);
  assert.equal(linha(tri, 'resultado').conta, 'Resultado do trimestre (lucro)');
  assert.deepEqual(tri.comparativo.map((c) => [c.rotulo, c.receita, c.atual]), [['2º trimestre', 0, false], ['3º trimestre', 0, false], ['4º trimestre', 34100, true]]);
  const ano = await painel(a, 'periodo=ano&ref=2026-03');
  assert.deepEqual([ano.rotulo, ano.de, ano.ate, ano.indicadores.receitaBruta.valor], ['2026', '2026-01-01', '2026-12-31', 34100]);
  assert.equal(linha(ano, 'resultado').conta, 'Resultado do ano (lucro)');
  const mes = await painel(a);
  assert.deepEqual(mes.comparativo, [
    { rotulo: 'Setembro', receita: 0, resultado: 0, atual: false },
    { rotulo: 'Outubro', receita: 8000, resultado: 7520, atual: false },
    { rotulo: 'Novembro', receita: 19100, resultado: 2296.5, atual: true },
  ]);
});

test('período sem nenhum movimento: tudo zero, porcentagens e margem sem valor (a tela mostra "—"), nunca NaN', async (t) => {
  const a = await cena(t);
  cenario(a);
  const p = await painel(a, 'ref=2026-03');
  assert.equal(p.dre.movimento, false);
  assert.equal(p.indicadores.receitaBruta.valor, 0);
  assert.equal(p.indicadores.receitaBruta.variacao, null);
  assert.equal(p.indicadores.resultado.margem, null);
  assert.equal(p.cada100, null);
  assert.ok(p.dre.linhas.filter((l) => l.id).every((l) => l.pct === null), 'nenhuma porcentagem sobre receita zero');
  assert.deepEqual([p.trafego.porLead, p.trafego.porContrato], [null, null]);
  assert.ok(!/NaN|Infinity/.test(JSON.stringify(p)));
  // CRM sem dado nenhum (como está hoje): a tela avisa que está vazia
  const b = await cena(t);
  const v = await painel(b);
  assert.equal(v.vazio, true);
  assert.deepEqual([v.lancamentos.itens, v.trafego.campanhas, v.meses.every((m) => !m.entradas && !m.saidas)], [[], [], true]);
});

test('entradas × saídas: os 6 meses que terminam no período; saídas = remunerações, impostos, taxas e despesas; a nota é o resultado', async (t) => {
  const a = await cena(t);
  cenario(a);
  const p = await painel(a);
  assert.deepEqual(p.meses.map((m) => m.mes), ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
  assert.deepEqual(p.meses.slice(-2), [
    { mes: '2026-10', entradas: 8000, saidas: 480, resultado: 7520 },
    { mes: '2026-11', entradas: 19100, saidas: 16803.5, resultado: 2296.5 },
  ]);
  // ano em curso: o gráfico para no mês corrente, não em dezembro do ano que vem
  const ano = await painel(a, 'periodo=ano&ref=2026-12');
  assert.equal(ano.meses.at(-1).mes, '2026-12');
});

test('tráfego pago: investido pelas despesas pagas; leads de tráfego criados no período; contratos pela data de assinatura; por campanha', async (t) => {
  const a = await cena(t);
  cenario(a);
  const p = await painel(a);
  assert.deepEqual({ ...p.trafego, campanhas: undefined }, { investido: 1200, leads: 3, contratos: 2, porLead: 400, porContrato: 600, campanhas: undefined });
  assert.deepEqual(p.trafego.campanhas, [
    { campanha: 'Meta Ads · Rescisão', investido: 1200, leads: 2, contratos: 2, porLead: 600, porContrato: 600 },
    { campanha: 'Google Ads · FGTS', investido: 0, leads: 1, contratos: 0, porLead: null, porContrato: null },
  ]);
});

// ---------- lançamentos ----------

test('lançamentos do mês corrente: o que se move no mês e o que ficou em aberto antes; repasse previsto; situação de cada um', async (t) => {
  const a = await cena(t);
  const { F, D } = cenario(a);
  const p = await painel(a);
  const L = p.lancamentos;
  assert.deepEqual([L.mes, L.corrente], ['2026-12', true]);
  assert.deepEqual(L.itens.map((i) => [i.chave, i.data, i.tipo, i.situacao]), [
    [`d${D.atrasada}`, '2026-11-28', 'saida', 'atrasado'],
    [`r${F.aguardando}`, '2026-11-30', 'saida', 'atrasado'],
    [`d${D.dezembro}`, '2026-12-01', 'saida', 'pago'],
    [`f${F.emDezembro}`, '2026-12-02', 'entrada', 'pago'],
    [`d${D.agendada}`, '2026-12-20', 'saida', 'agendado'],
    [`f${F.aVencer}`, '2026-12-30', 'entrada', 'aberto'],
  ]);
  const repasse = L.itens.find((i) => i.origem === 'repasse');
  assert.deepEqual([repasse.valor, repasse.grupo, repasse.categoria], [1400, 'acordos', 'Repasse ao cliente']);
  assert.equal(L.itens.find((i) => i.id === D.atrasada).grupo, 'folha');
  assert.deepEqual(p.recorrentes, { pode: true, mes: '2026-12' });
});

test('lançamentos de um mês fechado: só o que tem data no mês, inclusive cancelados e repasses feitos; sem gerar recorrentes', async (t) => {
  const a = await cena(t);
  const { F, D } = cenario(a);
  const L = (await painel(a, 'mes=2026-11')).lancamentos;
  assert.equal(L.corrente, false);
  assert.equal(L.itens.length, 20);
  const por = (chave) => L.itens.find((i) => i.chave === chave);
  assert.deepEqual([por(`r${F.repassada}`).situacao, por(`r${F.repassada}`).data, por(`r${F.repassada}`).valor], ['pago', '2026-11-16', 2100]);
  assert.deepEqual([por(`f${F.cancelada}`).situacao, por(`d${D.cancelada}`).situacao], ['cancelado', 'cancelado']);
  assert.deepEqual([por(`f${F.avulsa}`).categoria, por(`f${F.avulsa}`).receber], ['Outras receitas', false]);
  assert.equal(por(`f${F.repassada}`).recorrencia, 'parcela 1/3');
  assert.equal(por(`d${D.trafego}`).grupo, 'leads');
  assert.equal(por(`d${D.semCategoria}`).categoria, 'Outras');
  assert.equal((await painel(a, 'mes=2026-11')).recorrentes.pode, false);
});

// ---------- validação ----------

test('painel: período, referência e mês fora do aceito dão 400', async (t) => {
  const a = await cena(t);
  for (const q of ['periodo=semana', 'ref=2026-13', 'ref=26-11', 'ref=2027-01', 'mes=2026-1', 'mes=2028-01', 'periodo=mes&ref=2026-11-01']) {
    assert.equal((await a.get(`/api/dre/painel?${q}`, { usuario: FINANCEIRO })).status, 400, q);
  }
});

test('lançar: recusa tipo, título, valor, vencimento, competência, categoria, recorrência e textos longos sem gravar nada', async (t) => {
  const a = await cena(t);
  const certo = { tipo: 'despesa', titulo: 'Aluguel de dezembro', valor: '2.500,00', vence: '2026-12-20', categoria: 'Aluguel e condomínio' };
  const antes = foto(a);
  for (const errado of [
    { tipo: 'transferencia' }, { tipo: undefined }, { titulo: 'Al' }, { titulo: 'x'.repeat(201) }, { valor: '-5' }, { valor: 'abc' }, { valor: '0' }, { valor: '' },
    { valor: '2.500,005' }, { vence: '2026-02-30' }, { vence: '20/12/2026' }, { competencia: '2026-1' }, { categoria: 'Viagens' }, { categoria: '' },
    { recorrencia: 'Semanal' }, { favorecido: 'x'.repeat(161) }, { origem: 'x'.repeat(121) }, { favorecido: { nome: 'x' } },
  ]) {
    const r = await a.post('/api/dre/lancar', { ...certo, ...errado }, { usuario: FINANCEIRO });
    assert.equal(r.status, 400, `${JSON.stringify(errado)} → ${JSON.stringify(r.corpo)}`);
  }
  assert.equal((await a.post('/api/dre/lancar', { ...certo, tipo: 'receita', valor: '-1' }, { usuario: FINANCEIRO })).status, 400);
  assert.equal(foto(a), antes);
});

test('ações com id: identificador que não é inteiro positivo dá 400; id de outro funil dá 404; nada é gravado', async (t) => {
  const a = await cena(t);
  const { F, D } = cenario(a);
  const antes = foto(a);
  for (const id of [0, -3, '1.5', 'abc', '', null, '12a', 1e20]) {
    for (const caminho of ['/api/dre/pagar', '/api/dre/agendar', '/api/dre/cancelar', '/api/dre/receber']) {
      assert.equal((await a.post(caminho, { id, para: '2026-12-20', motivo: 'Lançada em duplicidade.' }, { usuario: FINANCEIRO })).status, 400, `${caminho} ${id}`);
    }
    assert.equal((await a.get(`/api/dre/comprovante?id=${encodeURIComponent(String(id))}`, { usuario: FINANCEIRO })).status, 400, `comprovante ${id}`);
  }
  assert.equal((await a.post('/api/dre/pagar', { id: F.aVencer }, { usuario: FINANCEIRO })).status, 404);
  assert.equal((await a.post('/api/dre/receber', { id: D.atrasada }, { usuario: FINANCEIRO })).status, 404);
  assert.equal((await a.post('/api/dre/pagar', { id: 999999 }, { usuario: FINANCEIRO })).status, 404);
  assert.equal(foto(a), antes);
});

// ---------- ações: caminho feliz ----------

test('lançar despesa: cria no funil Despesas com categoria, favorecido, recorrência, competência e origem; valor no formato da tela', async (t) => {
  const a = await cena(t);
  const r = await a.post('/api/dre/lancar', {
    tipo: 'despesa', titulo: 'Tráfego pago · Meta Ads · FGTS', valor: '3.100,50', vence: '2026-12-26', competencia: '2026-12',
    categoria: 'Tráfego pago', favorecido: 'Meta Ads', recorrencia: 'Por campanha', origem: 'Campanha Meta Ads · FGTS',
  }, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual([r.corpo.ok, r.corpo.tipo], [true, 'despesa']);
  const d = negocio(a, r.corpo.id);
  assert.equal(nomeDaEtapa(a, d), 'A pagar');
  assert.equal(Number(d.OPPORTUNITY), 3100.5);
  assert.equal(d.TITLE, 'Tráfego pago · Meta Ads · FGTS');
  assert.deepEqual([d[dx('DESPCAT')], d[dx('RECORR')]], [a.f.lista('DESPCAT', 'Tráfego pago'), a.f.lista('RECORR', 'Por campanha')]);
  assert.deepEqual([diaDe(d[dx('VENCE')]), d[dx('COMPET')], d[dx('FAVOREC')], d[dx('DESPORIG')]], ['2026-12-26', '2026-12', 'Meta Ads', 'Campanha Meta Ads · FGTS']);
  assert.deepEqual(a.db.all('SELECT acao, alvo, quem_id FROM auditoria'), [{ acao: 'despesas.criar', alvo: `despesa:${r.corpo.id}`, quem_id: String(FINANCEIRO) }]);
  // vencimento no passado: nasce atrasada; sem recorrência: "Não repete"
  const r2 = await a.post('/api/dre/lancar', { tipo: 'despesa', titulo: 'Conserto da impressora', valor: 380, vence: '2026-12-01', categoria: 'Outras' }, { usuario: DIRETOR });
  assert.equal(r2.status, 200, JSON.stringify(r2.corpo));
  assert.equal(nomeDaEtapa(a, negocio(a, r2.corpo.id)), 'Atrasada');
  assert.equal(negocio(a, r2.corpo.id)[dx('RECORR')], a.f.lista('RECORR', 'Não repete'));
  assert.equal(negocio(a, r2.corpo.id)[dx('COMPET')], '2026-12');
});

test('lançar receita avulsa: vira fatura sem tipo ("Outras receitas"), sem parceira; recebida aqui, entra na DRE do mês', async (t) => {
  const a = await cena(t);
  const r = await a.post('/api/dre/lancar', { tipo: 'receita', titulo: 'Palestra no sindicato', valor: '1.800,00', vence: '2026-12-18', categoria: 'Aluguel e condomínio', favorecido: 'ignorado' }, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const d = negocio(a, r.corpo.id);
  assert.equal(Number(d.CATEGORY_ID), 29);
  assert.deepEqual([nomeDaEtapa(a, d), Number(d.OPPORTUNITY), d.COMPANY_ID || null, d[dx('FATTIPO')] || '', diaDe(d[dx('VENCE')])], ['A vencer', 1800, null, '', '2026-12-18']);
  assert.ok(!d[dx('DESPCAT')], 'campo de despesa não vai para a fatura');
  let p = await painel(a);
  const item = p.lancamentos.itens.find((i) => i.id === r.corpo.id);
  assert.deepEqual([item.tipo, item.categoria, item.receber, item.situacao], ['entrada', 'Outras receitas', true, 'aberto']);
  const rec = await a.post('/api/dre/receber', { id: r.corpo.id, pagoEm: '2026-12-14', valorPago: '1.800,00' }, { usuario: FINANCEIRO });
  assert.equal(rec.status, 200, JSON.stringify(rec.corpo));
  assert.equal(rec.corpo.etapa, 'Paga');
  assert.deepEqual([nomeDaEtapa(a, negocio(a, r.corpo.id)), diaDe(negocio(a, r.corpo.id)[dx('PAGOEM')]), dinheiroDe(negocio(a, r.corpo.id)[dx('VLPAGO')])], ['Paga', '2026-12-14', 1800]);
  p = await painel(a, 'ref=2026-12');
  assert.equal(linha(p, 'outrasReceitas').valor, 1800);
  assert.equal(linha(p, 'outrasReceitas').conta, 'Outras receitas (lançamentos avulsos)');
  assert.equal(linha(await painel(a), 'outrasReceitas'), undefined, 'sem receita avulsa no período, a linha não aparece');
  assert.deepEqual(a.db.all('SELECT acao FROM auditoria ORDER BY id').map((l) => l.acao), ['faturas.criar', 'faturas.receber']);
});

test('receber: só receita avulsa em aberto; fatura de parceira ou de acordo e fatura já paga são recusadas sem gravar', async (t) => {
  const a = await cena(t);
  const { F } = cenario(a);
  const aberta = fatura(a, { tipo: '', valor: 700, vence: '2026-12-22' });
  const antes = foto(a);
  const r1 = await a.post('/api/dre/receber', { id: F.aVencer }, { usuario: FINANCEIRO });
  assert.equal(r1.status, 409);
  assert.match(r1.corpo.erro, /Faturas e cobrança/);
  assert.equal((await a.post('/api/dre/receber', { id: F.aguardando }, { usuario: FINANCEIRO })).status, 409);
  assert.equal((await a.post('/api/dre/receber', { id: F.avulsa }, { usuario: FINANCEIRO })).status, 409);
  assert.equal((await a.post('/api/dre/receber', { id: aberta, pagoEm: '2026-12-15' }, { usuario: FINANCEIRO })).status, 400);
  assert.equal((await a.post('/api/dre/receber', { id: aberta, valorPago: '0,00' }, { usuario: FINANCEIRO })).status, 400);
  assert.equal(foto(a), antes);
  // sem data nem valor: hoje e o valor da fatura
  const r = await a.post('/api/dre/receber', { id: aberta }, { usuario: DIRETOR });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual([diaDe(negocio(a, aberta)[dx('PAGOEM')]), dinheiroDe(negocio(a, aberta)[dx('VLPAGO')])], [HOJE, 700]);
});

test('pagar com comprovante em PDF: despesa paga, arquivo no Drive e no banco, baixável pela rota do módulo', async (t) => {
  const a = await cena(t);
  const { D } = cenario(a);
  const r = await a.post('/api/dre/pagar', { id: D.atrasada, pagoEm: '2026-12-10', valorPago: '9.050,00', comprovante: COMPROVANTE }, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.etapa, 'Paga');
  const d = negocio(a, D.atrasada);
  assert.deepEqual([nomeDaEtapa(a, d), diaDe(d[dx('PAGOEM')]), dinheiroDe(d[dx('VLPAGO')])], ['Paga', '2026-12-10', 9050]);
  const anexo = a.db.get("SELECT * FROM anexos WHERE tipo = 'comprovante_despesa' AND negocio_id = ?", D.atrasada);
  assert.ok(anexo && a.f.arquivos.get(Number(anexo.arquivo_id)), 'comprovante guardado no Drive e na tabela anexos');
  assert.equal(a.db.get("SELECT COUNT(*) n FROM auditoria WHERE acao = 'despesas.pagar'").n, 1);
  const b = await a.get(`/api/dre/comprovante?id=${D.atrasada}`, { usuario: DIRETOR });
  assert.equal(b.status, 200);
  assert.match(String(b.cabecalhos['content-type']), /^application\/pdf/);
  assert.deepEqual(b.bytes, Buffer.from(COMPROVANTE.base64, 'base64'));
  const p = await painel(a);
  const item = p.lancamentos.itens.find((i) => i.chave === `d${D.atrasada}`);
  assert.deepEqual([item.situacao, item.comprovante, item.aberta, item.valor], ['pago', true, false, 9050]);
  assert.equal(p.lancamentos.itens.find((i) => i.chave === `d${D.dezembro}`).comprovante, false);
});

test('pagar sem comprovante usa o valor da despesa e o dia de hoje; recusas (PDF falso, data futura, já paga) não gravam nada', async (t) => {
  const a = await cena(t);
  const { D } = cenario(a);
  const antes = foto(a);
  const falso = { nome: 'comprovante.pdf', base64: Buffer.from('não sou um PDF').toString('base64') };
  assert.equal((await a.post('/api/dre/pagar', { id: D.atrasada, comprovante: falso }, { usuario: FINANCEIRO })).status, 400);
  assert.equal((await a.post('/api/dre/pagar', { id: D.atrasada, comprovante: { nome: 'x.exe', base64: COMPROVANTE.base64 } }, { usuario: FINANCEIRO })).status, 400);
  assert.equal((await a.post('/api/dre/pagar', { id: D.atrasada, comprovante: 'arquivo.pdf' }, { usuario: FINANCEIRO })).status, 400);
  assert.equal((await a.post('/api/dre/pagar', { id: D.atrasada, pagoEm: '2026-12-15' }, { usuario: FINANCEIRO })).status, 400);
  assert.equal((await a.post('/api/dre/pagar', { id: D.atrasada, valorPago: 'muito' }, { usuario: FINANCEIRO })).status, 400);
  assert.equal((await a.post('/api/dre/pagar', { id: D.folha }, { usuario: FINANCEIRO })).status, 409);
  assert.equal((await a.post('/api/dre/pagar', { id: D.cancelada }, { usuario: FINANCEIRO })).status, 409);
  assert.equal(foto(a), antes);
  const r = await a.post('/api/dre/pagar', { id: D.agendada }, { usuario: DIRETOR });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const d = negocio(a, D.agendada);
  assert.deepEqual([nomeDaEtapa(a, d), diaDe(d[dx('PAGOEM')]), dinheiroDe(d[dx('VLPAGO')])], ['Paga', HOJE, 2200]);
  assert.equal(a.db.get('SELECT COUNT(*) n FROM anexos').n, 0);
  assert.equal((await a.get(`/api/dre/comprovante?id=${D.agendada}`, { usuario: FINANCEIRO })).status, 404);
});

test('agendar e cancelar: a despesa muda de etapa, a data e o motivo ficam registrados; data passada e motivo curto são recusados', async (t) => {
  const a = await cena(t);
  const { D } = cenario(a);
  const antes = foto(a);
  assert.equal((await a.post('/api/dre/agendar', { id: D.atrasada, para: '2026-12-13' }, { usuario: FINANCEIRO })).status, 400);
  assert.equal((await a.post('/api/dre/agendar', { id: D.atrasada, para: '2026-12-32' }, { usuario: FINANCEIRO })).status, 400);
  assert.equal((await a.post('/api/dre/agendar', { id: D.folha, para: '2026-12-20' }, { usuario: FINANCEIRO })).status, 409);
  assert.equal((await a.post('/api/dre/cancelar', { id: D.atrasada, motivo: 'erro' }, { usuario: FINANCEIRO })).status, 400);
  assert.equal((await a.post('/api/dre/cancelar', { id: D.folha, motivo: 'Lançada em duplicidade.' }, { usuario: FINANCEIRO })).status, 409);
  assert.equal(foto(a), antes);
  const ag = await a.post('/api/dre/agendar', { id: D.atrasada, para: '2026-12-18' }, { usuario: FINANCEIRO });
  assert.equal(ag.status, 200, JSON.stringify(ag.corpo));
  assert.deepEqual([nomeDaEtapa(a, negocio(a, D.atrasada)), diaDe(negocio(a, D.atrasada)[dx('PAGOEM')])], ['Agendada', '2026-12-18']);
  let item = (await painel(a)).lancamentos.itens.find((i) => i.chave === `d${D.atrasada}`);
  assert.deepEqual([item.situacao, item.data], ['agendado', '2026-12-18']);
  const ca = await a.post('/api/dre/cancelar', { id: D.atrasada, motivo: 'Lançada em duplicidade com a folha.' }, { usuario: DIRETOR });
  assert.equal(ca.status, 200, JSON.stringify(ca.corpo));
  const d = negocio(a, D.atrasada);
  assert.deepEqual([nomeDaEtapa(a, d), d[dx('PAGOEM')] || ''], ['Cancelada', '']);
  assert.ok([...a.f.comentarios.values()].some((c) => Number(c.ENTITY_ID) === D.atrasada && /Lançada em duplicidade com a folha/.test(c.COMMENT)), 'motivo na linha do tempo');
  assert.deepEqual(a.db.all('SELECT acao FROM auditoria ORDER BY id').map((l) => l.acao), ['despesas.agendar', 'despesas.cancelar']);
  item = (await painel(a, 'mes=2026-11')).lancamentos.itens.find((i) => i.chave === `d${D.atrasada}`);
  assert.equal(item.situacao, 'cancelado');
});

// ---------- despesas recorrentes do mês ----------

function recorrentes(a) {
  return {
    aluguel: despesa(a, { titulo: 'Aluguel e condomínio · novembro de 2026', valor: 2500, vence: '2026-11-07', origem: 'Contrato de locação · novembro' }),
    simples: despesa(a, { titulo: 'Simples Nacional · receita de outubro de 2026', categoria: 'Impostos e taxas', favorecido: 'Receita Federal', valor: 1100, vence: '2026-11-20', pagoEm: '2026-11-20' }),
    folha: despesa(a, { titulo: 'Folha de salários', categoria: 'Folha e encargos', favorecido: 'Equipe (14)', valor: 8000, vence: '2026-11-05', pagoEm: '2026-11-05' }),
    folhaDezembro: despesa(a, { titulo: 'Folha de salários', categoria: 'Folha e encargos', favorecido: 'Equipe (14)', valor: 8200, vence: '2026-12-05' }),
    campanha: despesa(a, { titulo: 'Tráfego pago · Meta Ads', categoria: 'Tráfego pago', favorecido: 'Meta Ads', valor: 900, vence: '2026-11-09', recorrencia: 'Por campanha' }),
    avulsa: despesa(a, { titulo: 'Conserto do ar-condicionado', categoria: 'Outras', valor: 400, vence: '2026-11-12', recorrencia: 'Não repete' }),
    cancelada: despesa(a, { titulo: 'Assinatura cancelada', categoria: 'Sistemas', valor: 99, vence: '2026-11-15', etapa: 'Cancelada' }),
  };
}

test('recorrentes: a prévia traz as despesas "Mensal" do mês anterior, com o mês do título avançado e sem gravar nada', async (t) => {
  const a = await cena(t);
  const X = recorrentes(a);
  const antes = foto(a);
  const r = await a.get('/api/dre/recorrentes?mes=2026-12', { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual([r.corpo.mes, r.corpo.anterior], ['2026-12', '2026-11']);
  assert.deepEqual(r.corpo.itens.map((i) => [i.id, i.titulo, i.vence, i.conferir, i.jaLancada]), [
    [X.folha, 'Folha de salários', '2026-12-05', false, true],
    [X.aluguel, 'Aluguel e condomínio · dezembro de 2026', '2026-12-07', false, false],
    [X.simples, 'Simples Nacional · receita de novembro de 2026', '2026-12-20', true, false],
  ]);
  assert.equal(r.corpo.itens[1].origem, 'Contrato de locação · dezembro');
  assert.equal(foto(a), antes);
  // sem mês: o corrente; mês que não é o corrente nem o próximo: 400
  assert.equal((await a.get('/api/dre/recorrentes', { usuario: FINANCEIRO })).corpo.mes, '2026-12');
  for (const mes of ['2026-11', '2027-02', '2026-13', 'dezembro']) assert.equal((await a.get(`/api/dre/recorrentes?mes=${mes}`, { usuario: FINANCEIRO })).status, 400, mes);
});

test('recorrentes: gera só as marcadas que faltam, como "Mensal" na competência do mês; pedir de novo não duplica', async (t) => {
  const a = await cena(t);
  const X = recorrentes(a);
  const antes = foto(a);
  for (const corpo of [{ mes: '2026-12', ids: [] }, { mes: '2026-12', ids: 'todas' }, { mes: '2026-12', ids: ['abc'] }, { mes: '2026-12', ids: [0] },
    { mes: '2026-12', ids: Array.from({ length: 201 }, (_, i) => i + 1) }, { mes: '2026-10', ids: [X.aluguel] }, { ids: [X.aluguel], mes: 'x' }]) {
    assert.equal((await a.post('/api/dre/recorrentes', corpo, { usuario: FINANCEIRO })).status, 400, JSON.stringify(corpo).slice(0, 80));
  }
  assert.equal(foto(a), antes);
  const r = await a.post('/api/dre/recorrentes', { mes: '2026-12', ids: [X.aluguel, X.simples, X.folha, X.campanha] }, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual([r.corpo.criadas.length, r.corpo.puladas], [2, 2]);
  // o vencimento de dezembro já passou (hoje é dia 14): a despesa nasce atrasada, como em "+ Lançar despesa"
  const [aluguel, simples] = r.corpo.criadas.map((id) => negocio(a, id));
  assert.deepEqual([aluguel.TITLE, diaDe(aluguel[dx('VENCE')]), aluguel[dx('COMPET')], Number(aluguel.OPPORTUNITY), aluguel[dx('FAVOREC')], aluguel[dx('DESPORIG')]],
    ['Aluguel e condomínio · dezembro de 2026', '2026-12-07', '2026-12', 2500, 'Imobiliária Centro', 'Contrato de locação · dezembro']);
  assert.deepEqual([aluguel[dx('RECORR')], aluguel[dx('DESPCAT')], nomeDaEtapa(a, aluguel)], [a.f.lista('RECORR', 'Mensal'), a.f.lista('DESPCAT', 'Aluguel e condomínio'), 'Atrasada']);
  assert.deepEqual([simples.TITLE, simples[dx('DESPCAT')]], ['Simples Nacional · receita de novembro de 2026', a.f.lista('DESPCAT', 'Impostos e taxas')]);
  const depois = a.f.negocios.size;
  const de_novo = await a.post('/api/dre/recorrentes', { mes: '2026-12', ids: [X.aluguel, X.simples, X.folha] }, { usuario: DIRETOR });
  assert.deepEqual([de_novo.status, de_novo.corpo.criadas, de_novo.corpo.puladas], [200, [], 3]);
  assert.equal(a.f.negocios.size, depois);
  const previa = (await a.get('/api/dre/recorrentes?mes=2026-12', { usuario: FINANCEIRO })).corpo;
  assert.ok(previa.itens.every((i) => i.jaLancada));
  assert.equal(a.db.get("SELECT COUNT(*) n FROM auditoria WHERE acao = 'despesas.criar'").n, 2);
});

test('recorrentes: dois pedidos ao mesmo tempo (dois cliques, duas pessoas) não criam a mesma despesa duas vezes', async (t) => {
  const a = await cena(t);
  const X = recorrentes(a);
  const corpo = { mes: '2026-12', ids: [X.aluguel, X.simples] };
  const [r1, r2] = await Promise.all([a.post('/api/dre/recorrentes', corpo, { usuario: FINANCEIRO }), a.post('/api/dre/recorrentes', corpo, { usuario: DIRETOR })]);
  assert.deepEqual([r1.status, r2.status], [200, 200]);
  assert.equal(r1.corpo.criadas.length + r2.corpo.criadas.length, 2);
  assert.equal(r1.corpo.puladas + r2.corpo.puladas, 2);
});

test('recorrentes: dia de vencimento que não existe no mês vai para o último dia; dezembro passa para janeiro do ano seguinte', async (t) => {
  const a = await cena(t, { relogio: () => new Date('2027-02-10T15:00:00.000Z') });
  const id = despesa(a, { titulo: 'Aluguel · janeiro de 2027', valor: 2500, vence: '2027-01-31' });
  const r = await a.get('/api/dre/recorrentes?mes=2027-02', { usuario: FINANCEIRO });
  assert.deepEqual(r.corpo.itens.map((i) => [i.id, i.titulo, i.vence]), [[id, 'Aluguel · fevereiro de 2027', '2027-02-28']]);
  assert.equal(regras.avancarMes('Folha de dezembro de 2026 · Dezembro'), 'Folha de janeiro de 2027 · Janeiro');
  assert.equal(regras.avancarMes('Simples · receita de março de 2026'), 'Simples · receita de abril de 2026');
});

// ---------- exportar e leituras ----------

test('Exportar DRE em PDF: arquivo PDF válido, com as linhas da DRE do período; nenhuma leitura grava', async (t) => {
  const a = await cena(t);
  const { D } = cenario(a);
  await a.post('/api/dre/pagar', { id: D.atrasada, comprovante: COMPROVANTE }, { usuario: FINANCEIRO });
  const antes = foto(a);
  const r = await a.get('/api/dre/pdf?periodo=mes&ref=2026-11', { usuario: DIRETOR });
  assert.equal(r.status, 200);
  assert.match(String(r.cabecalhos['content-type']), /^application\/pdf/);
  assert.match(String(r.cabecalhos['content-disposition']), /DRE 2026-11\.pdf/);
  const texto = r.bytes.toString('latin1');
  assert.ok(texto.startsWith('%PDF-1.4') && texto.trimEnd().endsWith('%%EOF'));
  for (const trecho of ['DRE gerencial', '(Receita bruta)', 'Receita l\\355quida', 'Comercial \\267 10% do lucro dos honor\\341rios [validar]', '(R$ 19.100,00)', '(- R$ 15.200,00)', '(12,0%)']) {
    assert.ok(texto.includes(trecho), `o PDF traz ${trecho}`);
  }
  // a tabela xref aponta para o começo de cada objeto
  const xref = Number(/startxref\n(\d+)/.exec(texto)[1]);
  const posicoes = texto.slice(xref).split('\n').filter((l) => / 00000 n $/.test(l)).map((l) => Number(l.slice(0, 10)));
  posicoes.forEach((p, i) => assert.equal(texto.slice(p, p + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`));
  const tri = await a.get('/api/dre/pdf?periodo=trimestre&ref=2026-11', { usuario: FINANCEIRO });
  assert.match(String(tri.cabecalhos['content-disposition']), /DRE 2026-T4\.pdf/);
  assert.equal((await a.get('/api/dre/pdf?periodo=dia', { usuario: FINANCEIRO })).status, 400);
  for (const caminho of ['/api/dre/painel', '/api/dre/painel?periodo=ano', '/api/dre/recorrentes', `/api/dre/comprovante?id=${D.atrasada}`]) {
    assert.equal((await a.get(caminho, { usuario: FINANCEIRO })).status, 200, caminho);
  }
  assert.equal(foto(a), antes);
});

test('entrada no formato da tela: o dinheiro é lido por D.reais ("2.500,00", "R$ 2.500", número); recusa sem gravar nada', async (t) => {
  const a = await cena(t);
  const lancar = (valor) => a.post('/api/dre/lancar', { tipo: 'despesa', titulo: 'Material de escritório', valor, vence: '2026-12-20', categoria: 'Outras' }, { usuario: FINANCEIRO });
  for (const [valor, esperado] of [['2.500,00', 2500], ['R$ 2.500', 2500], ['1234,5', 1234.5], ['1234.56', 1234.56], [' 3.000,00 ', 3000], [99.999, 100], [1e9, 1e9]]) {
    const r = await lancar(valor);
    assert.equal(r.status, 200, `${JSON.stringify(valor)} → ${JSON.stringify(r.corpo)}`);
    assert.equal(Number(negocio(a, r.corpo.id).OPPORTUNITY), esperado, JSON.stringify(valor));
  }
  const antes = foto(a);
  // Zero (também o que arredonda para zero), negativo, acima de R$ 1 bilhão e formato estranho: a mensagem é a do domínio.
  for (const ruim of ['2,500.00', '1.23,4', '12.34.56', 'R$', '1e3', '2 500,00', '0,00', 0.001, -1, 1e9 + 0.01, true, { valor: 1 }]) {
    const r = await lancar(ruim);
    assert.deepEqual([r.status, r.corpo.erro], [400, 'Valor: valor inválido.'], JSON.stringify(ruim));
  }
  for (const nada of ['', '   ', null]) assert.deepEqual((await lancar(nada)).corpo, { erro: 'Valor: informe o valor.' }, JSON.stringify(nada));
  assert.equal(foto(a), antes);
  // Opcional (valor pago, valor recebido): vazio vale o valor do lançamento; zero, negativo e formato estranho são recusados.
  const { D } = cenario(a);
  const aberta = fatura(a, { tipo: '', valor: 700, vence: '2026-12-22' });
  const antesDoPagamento = foto(a);
  for (const ruim of ['0', '-10', 'muito', '0,001']) {
    assert.deepEqual((await a.post('/api/dre/pagar', { id: D.atrasada, valorPago: ruim }, { usuario: FINANCEIRO })).corpo, { erro: 'Valor pago: valor inválido.' }, ruim);
    assert.deepEqual((await a.post('/api/dre/receber', { id: aberta, valorPago: ruim }, { usuario: FINANCEIRO })).corpo, { erro: 'Valor recebido: valor inválido.' }, ruim);
  }
  assert.equal(foto(a), antesDoPagamento);
  const r = await a.post('/api/dre/pagar', { id: D.atrasada, valorPago: '   ' }, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(dinheiroDe(negocio(a, D.atrasada)[dx('VLPAGO')]), 9000, 'valor pago em branco: o valor da despesa');
});

test('texto do PDF escapado em WinAnsi', () => {
  assert.equal(regras.textoPdf('(a) \\ b'), '\\(a\\) \\\\ b');
  assert.equal(regras.textoPdf('Receita líquida − R$ 1'), 'Receita l\\355quida - R$ 1');
  assert.equal(regras.textoPdf('💰'), '?');
});

test('modo de exemplo: a DRE do exemplo fecha as contas; o financeiro e a diretoria entram, a coordenação técnica não', async (t) => {
  const a = await cena(t, { relogio: () => new Date('2026-12-13T15:00:00.000Z'), demo: { criar: (o) => require('../demo').criar({ ...o, extensoes: ['dre'] }) } });
  const r = await a.get('/api/dre/painel', { usuario: DIRETOR, demo: true, persona: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const p = r.corpo, v = valores(p), soma = (ids) => Math.round(ids.reduce((s, id) => s + v[id], 0) * 100) / 100;
  assert.equal(p.rotulo, 'novembro/2026');
  assert.ok(v.receitaBruta > 0 && v.totalDespesas < 0);
  assert.equal(soma(['pacotes', 'orcamentos', 'honorarios', 'multas', ...(Object.hasOwn(v, 'outrasReceitas') ? ['outrasReceitas'] : [])]), v.receitaBruta);
  assert.equal(soma(['receitaBruta', 'remAdvogada', 'remComercial', 'impostos', 'asaas']), v.receitaLiquida);
  assert.equal(soma(['receitaLiquida', 'totalDespesas']), v.resultado);
  assert.ok(p.lancamentos.itens.length > 0 && p.trafego.investido > 0 && p.terceiros.recebido > 0);
  assert.equal((await a.get('/api/dre/painel', { usuario: DIRETOR, demo: true, persona: DIRETOR })).status, 200);
  assert.equal((await a.get('/api/dre/painel', { usuario: DIRETOR, demo: true, persona: COORD_TEC })).status, 403);
});

// ---------- desempenho ----------

test('o número de chamadas ao Bitrix24 não cresce com o número de faturas, despesas e leads', async (t) => {
  const a = await cena(t);
  cenario(a);
  const lote = (n, k) => {
    for (let i = 0; i < n; i++) {
      fatura(a, { valor: 1000 + i, pagoEm: '2026-11-1' + i, cobranca: `pay_${k}${i}`, empresa: i % 2 ? 'Crédito Justo Assessoria' : 'Revisa Mais Consultoria' });
      fatura(a, { tipo: 'Parcela de acordo', valor: 2000, honorarios: 600, pagoEm: '2026-11-2' + i });
      despesa(a, { titulo: `Despesa ${k}${i}`, categoria: 'Sistemas', valor: 100 + i, pagoEm: '2026-11-0' + (i + 1), recorrencia: 'Não repete' });
      despesa(a, { titulo: `Agendada ${k}${i}`, categoria: 'Outras', valor: 50, vence: '2026-12-2' + i, etapa: 'Agendada', para: '2026-12-2' + i });
      lead(a, { criado: `2026-11-1${i}T15:00:00.000Z`, assinado: `2026-11-2${i}T15:00:00.000Z`, campanha: `Campanha ${k}${i}` });
    }
  };
  const medir = async () => { const antes = a.f.chamadas.length; await painel(a); return a.f.chamadas.length - antes; };
  lote(4, 'a');
  await painel(a);                          // dicionário e usuários entram no cache
  const com4 = await medir();
  lote(4, 'b');
  const com8 = await medir();
  assert.ok(com4 > 0);
  assert.equal(com8, com4);
  assert.ok(com4 <= 6, `${com4} chamadas`);
});
