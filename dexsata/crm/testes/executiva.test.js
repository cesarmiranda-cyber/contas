'use strict';
// Módulo "executiva" (crm/modulos/executiva.js): #executiva — Visão executiva (página 21 do layout).
// Quem entra, a validação do período, cada conta do painel conferida com negócios montados à mão no Bitrix24 de mentira,
// o painel vazio sem número quebrado, a leitura que não grava nada, o Bitrix24 falhando e a trava de desempenho (listas filtradas
// por período ou etapa, com teto e aviso de corte; nunca uma chamada por negócio).
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar, USUARIOS } = require('./apoio');

const AGORA = '2026-12-14T15:00:00.000Z';        // segunda-feira, 12h em Brasília; dia 14 de um mês de 31
const HOJE = '2026-12-14';
const C = '/api/executiva/painel';
const RM = 'Revisa Mais Consultoria', CJ = 'Crédito Justo Assessoria';
const ACORDO = 'Parcela de acordo';
const ZEROS = [0, 0, 0, 0, 0, 0];

async function cena(t, opcoes = {}) {
  const a = await montar({ modulos: ['executiva'], relogio: () => new Date(AGORA), ...opcoes });
  t.after(() => a.fechar());
  return a;
}
async function calado(fazer) {
  const original = console.error;
  console.error = () => {};
  try { return await fazer(); } finally { console.error = original; }
}
async function painel(a, consulta = '', o = {}) {
  const r = await a.get(C + consulta, o);
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  return r.corpo;
}
// O instante de uma hora de Brasília, como o Bitrix24 guarda.
const as = (dia, hora = '12:00') => new Date(`${dia}T${hora}:00-03:00`).toISOString();
let n = 0;

// Parceira com o portal ativo e os termos em dia (as duas do apoio não têm termos aceitos).
function parceira(a, nome, o = {}) {
  a.empresas[nome] = a.f.empresa({ nome, codigo: nome.slice(0, 2).toUpperCase(), sitPortal: 'Ativa', termosEm: as('2026-06-01'), termosVenc: '2027-06-01', ...o });
  return a.empresas[nome];
}
function indicacao(a, o = {}) {
  const { empresa = RM, etapa = 'Aguardando anuência do cliente', em = '2026-12-02', anuencia = 'Sem resposta', simEm, aceiteEm, protocoloEm, tese = 'Revisão de empréstimos', semEnvio = false } = o;
  return a.f.novo('Indicações', etapa, {
    TITLE: `Indicação ${++n}`, ...(empresa ? { COMPANY_ID: a.empresas[empresa] } : {}), DATE_CREATE: as(em, '09:00'), TESE: tese, ANURESP: anuencia,
    ...(semEnvio ? {} : { ENVEM: as(em) }), ...(simEm ? { ANUEM: as(simEm) } : {}), ...(aceiteEm ? { ACEITEEM: as(aceiteEm) } : {}), ...(protocoloEm ? { PROTEM: as(protocoloEm) } : {}),
  });
}
const indicacoes = (a, quantas, o) => { for (let i = 0; i < quantas; i++) indicacao(a, o); };
function lead(a, o = {}) {
  const { etapa = 'Novo lead', em = '2026-12-03', origem = 'Lead de tráfego', contratoEm, protocoloEm } = o;
  return a.f.novo('Trabalhista', etapa, {
    TITLE: `Lead ${++n}`, DATE_CREATE: as(em), TESE: 'Trabalhista', ORIGEM: origem,
    ...(contratoEm ? { CONTASSEM: as(contratoEm) } : {}), ...(protocoloEm ? { PROTEM: as(protocoloEm) } : {}),
  });
}
// Fatura: sem etapa, vale a que a data pede (paga se tem pagamento).
function fatura(a, o = {}) {
  const { tipo = 'Pacote mensal', valor = 1000, competencia = '2026-12', vence = '2026-12-20', pagoEm, valorPago, honorarios, empresa = RM } = o;
  const etapa = o.etapa || (pagoEm ? 'Paga' : vence < HOJE ? 'Vencida' : 'A vencer');
  return a.f.novo('Faturas', etapa, {
    TITLE: `Fatura ${++n}`, OPPORTUNITY: valor, CURRENCY_ID: 'BRL', ...(empresa && tipo !== ACORDO ? { COMPANY_ID: a.empresas[empresa] } : {}),
    ...(tipo ? { FATTIPO: tipo } : {}), ...(competencia ? { COMPET: competencia } : {}), VENCE: vence,
    ...(pagoEm ? { PAGOEM: pagoEm, VLPAGO: valorPago === undefined ? valor : valorPago } : {}), ...(honorarios === undefined ? {} : { HONOR: honorarios }),
  });
}
function despesa(a, o = {}) {
  const { categoria = 'Outras', valor = 100, competencia = '2026-12', vence = '2026-12-20', pagoEm, agendadaPara } = o;
  const etapa = o.etapa || (pagoEm ? 'Paga' : agendadaPara ? 'Agendada' : 'A pagar');
  return a.f.novo('Despesas', etapa, {
    TITLE: `Despesa ${++n}`, OPPORTUNITY: valor, CURRENCY_ID: 'BRL', DESPCAT: categoria, ...(competencia ? { COMPET: competencia } : {}), VENCE: vence,
    // Na etapa "Agendada" o campo do pagamento guarda o dia previsto.
    ...(pagoEm ? { PAGOEM: pagoEm, VLPAGO: valor } : agendadaPara ? { PAGOEM: agendadaPara } : {}),
  });
}
function prazo(a, o = {}) {
  const { advogado = 905, nivel = 'N2', status = 'aberto', interna = HOJE, cumpridoEm = null, reagendamentos = 0, minutos } = o;
  const id = a.db.ins('prazos', {
    funil: 'Indicações', tipo: 'Réplica', nivel, prioridade: 'P2', advogado_id: String(advogado), advogado_nome: USUARIOS.find((u) => u.id === String(advogado)).nome,
    status, data_interna: interna, data_fatal: interna, cumprido_em: cumpridoEm, reagendamentos, criado_em: AGORA,
  });
  if (minutos) a.db.ins('tempos', { usuario_id: String(advogado), data: (cumpridoEm || AGORA).slice(0, 10), categoria: 'peca', prazo_id: id, minutos });
  return id;
}
const daParceira = (p, nome) => p.parceiras.find((x) => x.nome === nome);
const alertaDe = (p, nome) => p.alertas.find((x) => x.empresa === nome);
const escritas = (a) => a.f.chamadas.filter((c) => /\.(add|update|delete|complete)$/.test(c.metodo)).length;
const foto = (a) => JSON.stringify({
  bitrix: escritas(a), auditoria: a.db.get('SELECT COUNT(*) AS n FROM auditoria').n, eventos: a.db.get('SELECT COUNT(*) AS n FROM eventos').n,
  config: a.db.get('SELECT COUNT(*) AS n FROM config').n,
});

// ───────────── quem entra ─────────────

test('o módulo tem uma rota só: GET /api/executiva/painel, da diretoria — nada de POST', async (t) => {
  const a = await cena(t);
  const rotas = a.app.rotas.filter((r) => r.caminho.startsWith('/api/executiva'));
  assert.deepEqual(rotas.map((r) => [r.metodo, r.caminho, r.regra]), [['GET', C, { perfis: ['diretor'] }]]);
  const antes = foto(a);
  assert.equal((await a.post(C, { mes: '2026-12' })).status, 404);
  // sem rota POST, nem com nem sem o X-DX um POST chega a algum manipulador
  assert.equal((await a.post(C, { mes: '2026-12' }, { semXDX: true })).status, 404);
  assert.equal((await a.post('/api/executiva/exportar', {}, { semXDX: true })).status, 404);
  assert.equal(foto(a), antes);
});

test('só a diretoria abre o painel: sem perfil e todos os outros perfis recebem 403', async (t) => {
  const a = await cena(t);
  assert.equal((await a.get(C, { usuario: 901 })).status, 200);
  for (const u of USUARIOS.filter((x) => x.perfil !== 'diretor')) {
    const r = await a.get(C, { usuario: Number(u.id) });
    assert.equal(r.status, 403, `${u.nome} (${u.perfil || 'sem perfil'})`);
    assert.deepEqual(Object.keys(r.corpo), ['erro']);
  }
  assert.equal((await a.get(C, { usuario: null })).status, 401);
  // a diretoria vendo "como" outro perfil perde a tela; ninguém ganha a tela dizendo que é diretor
  assert.equal((await a.get(C, { usuario: 901, como: 'financeiro' })).status, 403);
  assert.equal((await a.get(C, { usuario: 904, como: 'diretor' })).status, 403);
});

test('acesso, perfil a perfil e pelo Gateway: só a diretoria — e o administrador do Bitrix24 sem perfil no CRM, que entra como ela', async (t) => {
  const a = await cena(t);
  const agora = new Date(AGORA).toISOString();
  a.db.run('INSERT INTO colaboradores (bitrix_id, nome, perfil, ativo, criado_em, criado_por) VALUES (?, ?, ?, ?, ?, ?)', '950', 'Diretor bloqueado', 'diretor', 0, agora, 'teste');
  a.db.run('INSERT INTO colaboradores (bitrix_id, nome, perfil, ativo, criado_em, criado_por) VALUES (?, ?, ?, ?, ?, ?)', '951', 'Gente da parceira', 'parceira', 1, agora, 'teste');
  const tabela = [
    ['diretor (901)', { usuario: 901 }, 200], ['coord_tecnico (902)', { usuario: 902 }, 403], ['coord_adm (903)', { usuario: 903 }, 403],
    ['financeiro (904)', { usuario: 904 }, 403], ['advogado (905)', { usuario: 905 }, 403], ['comercial (906)', { usuario: 906 }, 403],
    ['sem perfil (999)', { usuario: 999 }, 403], ['sem identidade do Gateway', { usuario: null }, 401],
    ['administrador do Bitrix24 sem perfil no CRM', { usuario: 999, papel: 'ADMIN' }, 200],
    ['administrador do Bitrix24 com perfil de advogado', { usuario: 905, papel: 'ADMIN' }, 403],
    ['administrador do Bitrix24 com linha de parceira', { usuario: 951, papel: 'ADMIN' }, 403],
    ['diretor bloqueado', { usuario: 950 }, 403],
    ['diretoria vendo como coordenação técnica', { usuario: 901, como: 'coord_tecnico' }, 403],
  ];
  for (const [quem, o, status] of tabela) {
    const r = await a.get(C, o);
    assert.equal(r.status, status, quem);
    if (status !== 200) assert.deepEqual(Object.keys(r.corpo), ['erro'], quem);
    else assert.ok(Array.isArray(r.corpo.parceiras) && r.corpo.indicadores, quem);
  }
  // outros métodos no mesmo endereço não chegam a manipulador nenhum
  for (const metodo of ['PUT', 'DELETE', 'PATCH']) assert.equal((await a.pedir(metodo, C, { usuario: 901 })).status, 405, metodo);
});

// ───────────── entrada do navegador ─────────────

test('período: só um mês de verdade, que já começou e está entre os últimos 12', async (t) => {
  const a = await cena(t);
  const recusas = [['2026-13', /mês inválido/], ['2026-1', /mês inválido/], ['dezembro', /mês inválido/], ['2026-12-01', /mês inválido/], ["2026-12' OR 1=1", /mês inválido/],
    ['2027-01', /ainda não começou/], ['2025-12', /últimos 12 meses/]];
  for (const [mes, mensagem] of recusas) {
    const r = await a.get(`${C}?mes=${encodeURIComponent(mes)}`);
    assert.equal(r.status, 400, mes);
    assert.match(r.corpo.erro, mensagem, mes);
  }
  assert.equal((await painel(a, '?mes=')).mes, '2026-12');
  assert.equal((await painel(a, '?mes=2026-01')).mes, '2026-01');
  const p = await painel(a, '?mes=2026-11');
  assert.deepEqual([p.mes, p.mesAnterior, p.mesAtual, p.emCurso, p.hoje], ['2026-11', '2026-10', '2026-12', false, HOJE]);
  assert.deepEqual(p.meses, ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
});

test('período: o que vem no endereço é texto livre — gigante, com __proto__, controle ou espaço não passa; repetido vale o primeiro', async (t) => {
  const a = await cena(t);
  for (const q of ['?mes=__proto__', '?mes=constructor', `?mes=${'2'.repeat(5000)}`, '?mes=2026-12%00', '?mes=%202026-12', '?mes=2026-00', '?mes=1999-12', '?mes=2026-12-', '?mes=-2026-12', '?mes=2026%2D12x']) {
    const r = await a.get(C + q);
    assert.equal(r.status, 400, q);
    assert.deepEqual(Object.keys(r.corpo), ['erro'], q);
  }
  assert.equal((await painel(a, '?mes=2026-11&mes=2020-01')).mes, '2026-11');
  // nome com colchetes é outro parâmetro, e o que a rota não lê não muda nada
  assert.equal((await painel(a, '?mes[]=2020-01&__proto__=x&constructor=y')).mes, '2026-12');
});

// ───────────── painel vazio ─────────────

test('Bitrix24 vazio: zeros, percentuais sem valor (null) e nenhum bloco faltando', async (t) => {
  const a = await cena(t);
  const p = await painel(a);
  assert.equal(p.vazio, true);
  assert.deepEqual([p.mes, p.emCurso, p.meses[0], p.meses[5], p.periodos.length, p.periodos[0], p.periodos[11]], ['2026-12', true, '2026-07', '2026-12', 12, '2026-12', '2026-01']);
  assert.deepEqual(p.indicadores, {
    faturado: { valor: 0, anterior: 0, variacao: null }, recebido: { valor: 0, pctDoFaturado: null },
    inadimplencia: { valor: 0, faturas: 0, parceiras: 0, dias: null }, resultado: { valor: 0, despesas: 0, margem: null },
  });
  assert.deepEqual(p.faturamento.linhas.map((l) => [l.id, l.valores]), [['pacote', ZEROS], ['honorarios', ZEROS], ['orcamento', ZEROS], ['outras', ZEROS]]);
  assert.deepEqual(p.faturamento.totais, ZEROS);
  assert.deepEqual({ ...p.provisao, grupos: p.provisao.grupos.map((g) => g.valor) }, { dias: 30, ate: '2027-01-13', entradas: 0, entradasN: 0, saidas: 0, saidasN: 0, atrasadas: 0, saldo: 0, grupos: ZEROS });
  // as duas parceiras cadastradas aparecem zeradas; sem operar, a falta dos termos ainda não é alerta
  assert.deepEqual(p.parceiras.map((x) => [x.nome, x.total, x.anterior, x.variacao, x.nova, x.taxaAprovacao, x.faturado, x.emAberto, x.participacao, x.termos.situacao]),
    [[CJ, 0, 0, null, false, null, 0, 0, null, 'sem_aceite'], [RM, 0, 0, null, false, null, 0, 0, null, 'sem_aceite']]);
  assert.deepEqual(p.alertas, []);
  assert.deepEqual(p.concentracao, { base: 0, limite: 40, partes: [], maior: null, duasMaiores: null, acima: false });
  assert.deepEqual(p.funil.map((e) => [e.id, e.valor, e.pct]), [['recebidas', 0, null], ['anuencia', 0, null], ['aceitas', 0, null], ['protocoladas', 0, null]]);
  assert.deepEqual(p.trabalhista, { leads: 0, leadsTrafego: 0, contratos: 0, protocoladas: 0, ativos: 0, conversao: null, trafego: 0, custoPorContrato: null,
    acordos: { dias: 90, ate: '2027-03-14', valor: 0, honorarios: 0, parcelas: 0 } });
  // todo advogado ativo aparece (em ordem de nome), sem índice enquanto não há tempo lançado
  assert.deepEqual(p.produtividade.linhas.map((l) => [l.advogadoId, l.indice, l.minPadrao, l.atrasados, l.reagendadosPct]), ['908', '910', '905', '909', '907'].map((id) => [id, null, 0, 0, null]));
  assert.deepEqual(p.produtividade.hoje, { prazos: 0, concluidos: 0, atrasados: 0 });
  assert.deepEqual(p.produtividade.padrao, { N1: 120, N2: 90, N3: 60 });
});

// ───────────── indicadores do topo ─────────────

test('faturado (competência), recebido (do faturado, o que já foi pago), inadimplência das parceiras e resultado do mês', async (t) => {
  const a = await cena(t);
  fatura(a, { valor: 10000 });                                                                            // a vencer
  fatura(a, { valor: 6000, empresa: CJ, vence: '2026-12-10', pagoEm: '2026-12-05' });
  fatura(a, { tipo: 'Orçamento', valor: 1000, competencia: '', vence: '2026-12-01' });                    // vencida; sem competência vale o mês do vencimento
  fatura(a, { tipo: ACORDO, valor: 5000, honorarios: 1500, vence: '2026-12-10', pagoEm: '2026-12-10' });  // do acordo, só os honorários são do escritório
  fatura(a, { tipo: ACORDO, valor: 4000, honorarios: 1200, competencia: '', vence: '2026-12-02' });       // parcela vencida não é mora de parceira
  fatura(a, { valor: 9999, etapa: 'Cancelada' });
  fatura(a, { valor: 8000, competencia: '2026-11', vence: '2026-11-25', pagoEm: '2026-12-03' });          // de novembro, paga em dezembro
  despesa(a, { categoria: 'Folha e encargos', valor: 5000, pagoEm: '2026-12-05' });
  despesa(a, { categoria: 'Tráfego pago', valor: 2000 });
  despesa(a, { valor: 700, etapa: 'Cancelada' });
  despesa(a, { valor: 1000, competencia: '2026-11', vence: '2026-11-20', pagoEm: '2026-11-20' });
  const p = await painel(a);
  assert.equal(p.vazio, false);
  assert.deepEqual(p.indicadores, {
    faturado: { valor: 19700, anterior: 8000, variacao: 146 },
    recebido: { valor: 7500, pctDoFaturado: 38 },
    inadimplencia: { valor: 1000, faturas: 1, parceiras: 1, dias: 13 },
    resultado: { valor: 12700, despesas: 7000, margem: 64.5 },
  });
  assert.deepEqual([daParceira(p, RM).faturado, daParceira(p, RM).emAberto, daParceira(p, RM).vencidaHaDias, daParceira(p, CJ).faturado, daParceira(p, CJ).recebido], [11000, 1000, 13, 6000, 6000]);
});

test('fatura em aberto vale pela data, mesmo com a etapa atrasada; resultado negativo não quebra a margem', async (t) => {
  const a = await cena(t);
  fatura(a, { valor: 500, vence: '2026-12-13', etapa: 'A vencer' });        // venceu ontem e a etapa ainda não andou
  fatura(a, { valor: 300, vence: '2026-12-14', etapa: 'Vencida' });         // vence hoje: ainda não está vencida
  despesa(a, { valor: 1200 });
  const p = await painel(a);
  assert.deepEqual(p.indicadores.inadimplencia, { valor: 500, faturas: 1, parceiras: 1, dias: 1 });
  assert.deepEqual(p.indicadores.resultado, { valor: -400, despesas: 1200, margem: -50 });
  assert.equal(p.provisao.entradas, 300);
});

// ───────────── faturamento por linha e provisão ─────────────

test('faturamento por linha: regime de caixa, pelo mês do pagamento, em cada uma das quatro linhas', async (t) => {
  const a = await cena(t);
  fatura(a, { valor: 6000, pagoEm: '2026-12-05' });
  fatura(a, { valor: 8000, competencia: '2026-11', vence: '2026-11-25', pagoEm: '2026-12-03', valorPago: 8160 });   // com multa: entra o que foi pago
  fatura(a, { tipo: 'Orçamento', valor: 2500, competencia: '2026-09', vence: '2026-09-20', pagoEm: '2026-09-15' });
  fatura(a, { tipo: '', valor: 300, competencia: '2026-10', vence: '2026-10-10', pagoEm: '2026-10-10', empresa: null });   // sem tipo: outras receitas
  fatura(a, { tipo: ACORDO, valor: 10000, honorarios: 3000, competencia: '2026-11', vence: '2026-11-20', pagoEm: '2026-11-20', etapa: 'Recebida · aguardando repasse' });
  // parcela lançada à mão no Bitrix24, só com a data do recebimento: vale o mês dela
  a.f.novo('Faturas', 'Recebida · aguardando repasse', { TITLE: 'Parcela à mão', OPPORTUNITY: 2000, CURRENCY_ID: 'BRL', FATTIPO: ACORDO, HONOR: 600, COMPET: '2026-10', VENCE: '2026-10-05', RECEBEM: '2026-10-06' });
  fatura(a, { valor: 7000, competencia: '2026-06', vence: '2026-06-10', pagoEm: '2026-06-10' });                    // antes da janela de 6 meses
  fatura(a, { valor: 4000, vence: '2026-12-28' });                                                                  // em aberto não é caixa
  const p = await painel(a);
  assert.deepEqual(p.faturamento.linhas.map((l) => [l.id, l.nome, l.valores]), [
    ['pacote', 'Pacote mensal', [0, 0, 0, 0, 0, 14160]], ['honorarios', 'Honorários trabalhistas', [0, 0, 0, 600, 3000, 0]],
    ['orcamento', 'Orçamentos e defesas', [0, 0, 2500, 0, 0, 0]], ['outras', 'Outras receitas', [0, 0, 0, 300, 0, 0]],
  ]);
  assert.deepEqual(p.faturamento.totais, [0, 0, 2500, 900, 3000, 14160]);
  // com outro período a janela anda junto
  assert.deepEqual((await painel(a, '?mes=2026-11')).faturamento.totais, [7000, 0, 0, 2500, 900, 3000]);
});

test('provisão de 30 dias: o que vence de hoje a hoje + 30, despesas atrasadas incluídas, por grupo da página', async (t) => {
  const a = await cena(t);
  fatura(a, { valor: 10000, vence: '2026-12-14' });                                               // vence hoje
  fatura(a, { valor: 2000, competencia: '2027-01', vence: '2027-01-13' });                        // último dia da janela
  fatura(a, { valor: 5000, competencia: '2027-01', vence: '2027-01-14' });
  fatura(a, { valor: 1000, vence: '2026-12-13' });                                                // já vencida: é inadimplência
  fatura(a, { tipo: ACORDO, valor: 3000, honorarios: 900, vence: '2026-12-30' });
  fatura(a, { valor: 800, pagoEm: '2026-12-10' });
  despesa(a, { categoria: 'Tráfego pago', valor: 2000 });
  despesa(a, { categoria: 'Folha e encargos', valor: 3000, vence: '2027-02-05', agendadaPara: '2026-12-30' });   // vale o dia agendado
  despesa(a, { categoria: 'Pró-labore', valor: 1500, vence: '2026-12-28' });
  despesa(a, { categoria: 'Energia e telefonia', valor: 400, vence: '2026-12-01', etapa: 'Atrasada' });
  despesa(a, { categoria: 'Remuneração sobre honorários', valor: 600, vence: '2027-01-10' });
  despesa(a, { categoria: 'Impostos e taxas', valor: 700, vence: '2027-01-13' });
  despesa(a, { categoria: 'Aluguel e condomínio', valor: 900, vence: '2027-01-14' });
  despesa(a, { categoria: 'Sistemas', valor: 250, pagoEm: '2026-12-02' });
  const p = await painel(a);
  assert.deepEqual(p.provisao, {
    dias: 30, ate: '2027-01-13', entradas: 12900, entradasN: 3, saidas: 8200, saidasN: 6, atrasadas: 400, saldo: 4700,
    grupos: [
      { id: 'folha', nome: 'Folha e pró-labore', valor: 4500 }, { id: 'remuneracoes', nome: 'Remunerações trabalhistas', valor: 600 },
      { id: 'impostos', nome: 'Impostos e taxas', valor: 700 }, { id: 'trafego', nome: 'Tráfego pago', valor: 2000 },
      { id: 'aluguel', nome: 'Aluguel', valor: 0 }, { id: 'outros', nome: 'Sistemas, contabilidade e outros', valor: 400 },
    ],
  });
  // provisão e inadimplência são de hoje: não mudam com o período escolhido
  const novembro = await painel(a, '?mes=2026-11');
  assert.deepEqual(novembro.provisao, p.provisao);
  assert.deepEqual(novembro.indicadores.inadimplencia, p.indicadores.inadimplencia);
});

// ───────────── empresas parceiras ─────────────

test('parceiras: indicações sem o SIM + com anuência + defesas = total do mês; variação, série, ativos e taxa de aprovação', async (t) => {
  const a = await cena(t);
  indicacao(a);                                                                                         // sem resposta do cliente
  indicacao(a, { em: '2026-12-03', anuencia: 'SIM', simEm: '2026-12-04' });
  indicacao(a, { em: '2026-12-05', tese: 'Defesa da empresa', etapa: 'Em defesa · processo ativo' });
  indicacao(a, { em: '2026-12-07', etapa: 'Aguardando distribuição', semEnvio: true });                 // cadastro manual: vale a criação
  indicacao(a, { em: '2026-12-06', etapa: 'Rascunho', semEnvio: true });                                // ainda não é pedido
  indicacao(a, { em: '2026-12-06', etapa: 'Cancelada', semEnvio: true });
  indicacao(a, { em: '2026-11-10', etapa: 'Aprovada · em elaboração', anuencia: 'SIM', simEm: '2026-11-11', aceiteEm: '2026-11-20' });
  indicacao(a, { em: '2026-11-12', etapa: 'Reprovada', anuencia: 'SIM', simEm: '2026-11-13' });
  indicacao(a, { em: '2026-10-05', etapa: 'Encerrada com êxito', anuencia: 'SIM', simEm: '2026-10-06', aceiteEm: '2026-10-08', protocoloEm: '2026-10-20' });
  indicacao(a, { empresa: null, em: '2026-12-08' });                                                    // sem parceira: entra no funil, não na tabela
  const p = await painel(a);
  const rm = daParceira(p, RM);
  assert.deepEqual([rm.indicacoes, rm.comAnuencia, rm.defesas, rm.total, rm.anterior, rm.variacao, rm.nova], [2, 1, 1, 4, 2, 100, false]);
  assert.deepEqual(rm.serie, [0, 0, 0, 1, 2, 4]);
  assert.deepEqual([rm.seisMeses, rm.ativos, rm.taxaAprovacao], [7, 5, 67]);
  assert.deepEqual([daParceira(p, CJ).total, daParceira(p, CJ).variacao, daParceira(p, CJ).seisMeses, daParceira(p, CJ).ativos], [0, null, 0, 0]);
  assert.equal(p.semParceira, 1);
  assert.equal(p.funil[0].valor, 5);
  // em novembro o mês anterior é outubro
  const nov = daParceira(await painel(a, '?mes=2026-11'), RM);
  assert.deepEqual([nov.total, nov.anterior, nov.variacao, nov.serie], [2, 1, 100, [0, 0, 0, 0, 1, 2]]);
});

test('o mês de um caso é o de Brasília, não o do relógio do servidor', async (t) => {
  const a = await cena(t);
  a.f.novo('Indicações', 'Aguardando anuência do cliente', { TITLE: 'Virada', COMPANY_ID: a.empresas[RM], DATE_CREATE: '2026-12-01T01:30:00.000Z', ENVEM: '2026-12-01T01:30:00.000Z', TESE: 'Revisão de imóveis', ANURESP: 'Sem resposta' });
  const rm = daParceira(await painel(a), RM);                 // 01/12 01h30 UTC ainda é 30/11 22h30 em Brasília
  assert.deepEqual([rm.total, rm.anterior], [0, 1]);
});

// ───────────── alertas comerciais ─────────────

test('alerta de queda: 30% ou mais abaixo do mês anterior e, com o mês em curso, atrás do ritmo dele', async (t) => {
  const a = await cena(t);
  parceira(a, 'Queda Forte'); parceira(a, 'No Ritmo'); parceira(a, 'Pequena'); parceira(a, 'Caiu Em Novembro');
  indicacoes(a, 12, { empresa: 'Queda Forte', em: '2026-10-08' }); indicacoes(a, 10, { empresa: 'Queda Forte', em: '2026-11-10' }); indicacoes(a, 2, { empresa: 'Queda Forte' });
  indicacoes(a, 10, { empresa: 'No Ritmo', em: '2026-11-10' }); indicacoes(a, 6, { empresa: 'No Ritmo' });        // −40%, mas no dia 14 de 31 o ritmo pedia 4,5
  indicacoes(a, 2, { empresa: 'Pequena', em: '2026-11-10' });                                                     // de 2 para 0: no dia 14 ainda se esperava menos de 1
  indicacoes(a, 10, { empresa: 'Caiu Em Novembro', em: '2026-10-08' }); indicacoes(a, 6, { empresa: 'Caiu Em Novembro', em: '2026-11-10' }); indicacoes(a, 6, { empresa: 'Caiu Em Novembro' });
  const p = await painel(a);
  assert.deepEqual(p.alertas.map((x) => [x.empresa, x.tipo, x.tom]), [['Queda Forte', 'queda', 'vermelho']]);
  assert.deepEqual(alertaDe(p, 'Queda Forte').fatos, { queda: { pct: 80, de: 10, para: 2, sequencia: 2 } });
  assert.deepEqual([daParceira(p, 'No Ritmo').variacao, daParceira(p, 'Pequena').variacao], [-40, -100]);
  // mês fechado: compara mês cheio com mês cheio, sem a conta do ritmo (a queda de 12 para 10 não chega a 30%)
  const nov = await painel(a, '?mes=2026-11');
  assert.deepEqual(nov.alertas.filter((x) => x.tipo === 'queda').map((x) => [x.empresa, x.fatos.queda]), [['Caiu Em Novembro', { pct: 40, de: 10, para: 6, sequencia: 1 }]]);
  // e quem começou a indicar em novembro era "nova" naquele mês
  assert.deepEqual(nov.alertas.filter((x) => x.tipo === 'nova').map((x) => x.empresa), ['No Ritmo', 'Pequena']);
});

test('alerta de mora: valor, faturas e dias da mais antiga; marca a de maior volume e a que mais cresceu', async (t) => {
  const a = await cena(t);
  parceira(a, 'Líder Devedora'); parceira(a, 'Outra');
  indicacoes(a, 1, { empresa: 'Líder Devedora', em: '2026-11-10' }); indicacoes(a, 3, { empresa: 'Líder Devedora' });
  indicacoes(a, 2, { empresa: 'Outra', em: '2026-11-10' }); indicacoes(a, 1, { empresa: 'Outra' });
  fatura(a, { empresa: 'Líder Devedora', valor: 3240, competencia: '2026-11', vence: '2026-12-01' });
  fatura(a, { empresa: 'Líder Devedora', valor: 500, vence: '2026-12-10' });
  fatura(a, { empresa: 'Outra', valor: 900, vence: '2026-12-20' });                       // a vencer: não é mora
  const p = await painel(a);
  assert.deepEqual(p.alertas.map((x) => [x.empresa, x.tipo, x.tom]), [['Líder Devedora', 'mora', 'laranja']]);
  assert.deepEqual(alertaDe(p, 'Líder Devedora').fatos, { mora: { valor: 3740, faturas: 2, dias: 13 }, maiorVolume: true, crescimento: 200, maiorCrescimento: true });
  assert.deepEqual(p.indicadores.inadimplencia, { valor: 3740, faturas: 2, parceiras: 1, dias: 13 });
});

test('alertas de termos de conformidade e de parceira nova; os vermelhos vêm antes, depois os laranjas e os azuis', async (t) => {
  const a = await cena(t);
  parceira(a, 'Nova No Mês'); indicacoes(a, 2, { empresa: 'Nova No Mês' });
  parceira(a, 'Termos Vencendo', { termosVenc: '2027-01-13' });                            // em 30 dias: último dia do aviso
  parceira(a, 'Termos Em Dia', { termosVenc: '2027-01-14' });
  parceira(a, 'Termos Vencidos', { termosVenc: '2026-12-11' });
  parceira(a, 'Sem Aceite Parada', { termosEm: undefined, termosVenc: undefined });        // cadastro em andamento: não é alerta
  parceira(a, 'Sem Aceite Operando', { termosEm: undefined, termosVenc: undefined });
  indicacoes(a, 1, { empresa: 'Sem Aceite Operando', em: '2026-11-10' }); indicacoes(a, 1, { empresa: 'Sem Aceite Operando' });
  parceira(a, 'Encerrada', { sitPortal: 'Encerrada', termosVenc: '2026-01-10' });
  parceira(a, 'Antiga Sem Novembro'); indicacoes(a, 1, { empresa: 'Antiga Sem Novembro', em: '2026-09-10' }); indicacoes(a, 1, { empresa: 'Antiga Sem Novembro' });
  const p = await painel(a);
  assert.deepEqual(p.alertas.map((x) => [x.empresa, x.tipo, x.tom]), [
    ['Termos Vencidos', 'termos_vencidos', 'vermelho'], ['Sem Aceite Operando', 'sem_aceite', 'laranja'], ['Termos Vencendo', 'termos_vencendo', 'laranja'], ['Nova No Mês', 'nova', 'azul'],
  ]);
  assert.deepEqual(alertaDe(p, 'Termos Vencidos').fatos, { termos: { situacao: 'vencidos', venceEm: '2026-12-11', dias: 3 } });
  assert.deepEqual(alertaDe(p, 'Termos Vencendo').fatos, { termos: { situacao: 'vencendo', venceEm: '2027-01-13', dias: 30 } });
  assert.deepEqual(alertaDe(p, 'Nova No Mês').fatos, { nova: { total: 2 } });
  assert.deepEqual([daParceira(p, 'Nova No Mês').nova, daParceira(p, 'Nova No Mês').variacao], [true, null]);
  // já indicou antes: sem mês anterior não há variação, mas não é "nova"
  assert.deepEqual([daParceira(p, 'Antiga Sem Novembro').nova, daParceira(p, 'Antiga Sem Novembro').variacao], [false, null]);
  // parceira encerrada e sem número nenhum sai da tabela
  assert.equal(daParceira(p, 'Encerrada'), undefined);
  assert.equal(daParceira(p, 'Sem Aceite Parada').termos.situacao, 'sem_aceite');
});

// ───────────── concentração ─────────────

test('concentração: participação de cada parceira no faturado das parceiras, com alerta quando a maior passa de 40%', async (t) => {
  const a = await cena(t);
  parceira(a, 'Terceira');
  fatura(a, { valor: 6000 }); fatura(a, { valor: 3000, empresa: CJ }); fatura(a, { valor: 1000, empresa: 'Terceira' });
  fatura(a, { tipo: ACORDO, valor: 50000, honorarios: 15000 });                            // honorários de acordo não são de parceira
  const p = await painel(a);
  assert.deepEqual(p.concentracao, {
    base: 10000, limite: 40, maior: { nome: RM, pct: 60 }, duasMaiores: 90, acima: true,
    partes: [{ id: a.empresas[RM], nome: RM, valor: 6000, pct: 60 }, { id: a.empresas[CJ], nome: CJ, valor: 3000, pct: 30 }, { id: a.empresas.Terceira, nome: 'Terceira', valor: 1000, pct: 10 }],
  });
  assert.equal(p.indicadores.faturado.valor, 25000);
  assert.deepEqual(p.parceiras.map((x) => x.participacao).sort((x, y) => y - x), [60, 30, 10]);
});

test('concentração no limite exato não alerta; com uma parceira só não há "duas maiores"', async (t) => {
  const a = await cena(t);
  parceira(a, 'Terceira');
  fatura(a, { valor: 4000 }); fatura(a, { valor: 3500, empresa: CJ }); fatura(a, { valor: 2500, empresa: 'Terceira' });
  fatura(a, { valor: 700, competencia: '2026-11', vence: '2026-11-20', pagoEm: '2026-11-20' });
  const p = await painel(a);
  assert.deepEqual([p.concentracao.maior, p.concentracao.duasMaiores, p.concentracao.acima], [{ nome: RM, pct: 40 }, 75, false]);
  const nov = await painel(a, '?mes=2026-11');
  assert.deepEqual([nov.concentracao.maior, nov.concentracao.duasMaiores, nov.concentracao.acima, nov.concentracao.partes.length], [{ nome: RM, pct: 100 }, null, true, 1]);
});

// ───────────── funil das indicações e tese trabalhista ─────────────

test('funil das indicações: as recebidas no mês e quantas delas já passaram de cada passo — nunca mais de 100%', async (t) => {
  const a = await cena(t);
  indicacao(a, { anuencia: 'SIM', simEm: '2026-12-03', aceiteEm: '2026-12-05', protocoloEm: '2026-12-10', etapa: 'Protocolada · processo ativo' });
  indicacao(a, { em: '2026-12-03', anuencia: 'SIM', simEm: '2026-12-04' });
  indicacao(a, { em: '2026-12-04', anuencia: 'NÃO', simEm: '2026-12-05', etapa: 'Cliente respondeu NÃO' });      // respondeu, mas não é anuência
  indicacao(a, { em: '2026-12-06' });
  // defesa da empresa não passa pelo SIM do cliente: aceita pelo advogado, conta como quem já passou da anuência
  indicacao(a, { em: '2026-12-07', tese: 'Defesa da empresa', anuencia: '', aceiteEm: '2026-12-09', etapa: 'Aprovada · em elaboração' });
  // recebidas em novembro: o aceite e o protocolo de dezembro são do funil de novembro, não deste
  indicacao(a, { em: '2026-11-20', anuencia: 'SIM', simEm: '2026-11-22', aceiteEm: '2026-12-01', etapa: 'Aprovada · em elaboração' });
  indicacao(a, { em: '2026-11-10', anuencia: 'SIM', simEm: '2026-11-12', aceiteEm: '2026-11-15', protocoloEm: '2026-12-02', etapa: 'Protocolada · processo ativo' });
  const p = await painel(a);
  assert.deepEqual(p.funil, [
    { id: 'recebidas', rotulo: 'Indicações recebidas', valor: 5, pct: null }, { id: 'anuencia', rotulo: 'Com anuência e contrato', valor: 3, pct: 60 },
    { id: 'aceitas', rotulo: 'Aceitos pelos advogados', valor: 2, pct: 40 }, { id: 'protocoladas', rotulo: 'Ações protocoladas', valor: 1, pct: 20 },
  ]);
  assert.deepEqual((await painel(a, '?mes=2026-11')).funil.map((e) => [e.valor, e.pct]), [[2, null], [2, 100], [2, 100], [1, 50]]);
  // mês sem nenhuma indicação recebida: a conversão fica sem valor, não vira divisão por zero
  assert.deepEqual((await painel(a, '?mes=2026-10')).funil.map((e) => [e.valor, e.pct]), [[0, null], [0, null], [0, null], [0, null]]);
});

test('funil das indicações no começo do mês: o movimento dos casos de meses anteriores não faz um passo passar do anterior', async (t) => {
  const a = await cena(t, { relogio: () => new Date('2026-12-02T15:00:00.000Z') });
  indicacao(a, { em: '2026-12-01' });
  for (let i = 0; i < 6; i++) indicacao(a, { em: '2026-11-18', anuencia: 'SIM', simEm: '2026-12-01', aceiteEm: '2026-12-01', protocoloEm: '2026-12-02', etapa: 'Protocolada · processo ativo' });
  const f = (await painel(a)).funil;
  assert.deepEqual(f.map((e) => [e.valor, e.pct]), [[1, null], [0, 0], [0, 0], [0, 0]]);
  for (let k = 1; k < f.length; k++) assert.ok(f[k].valor <= f[k - 1].valor && (f[k].pct === null || f[k].pct <= 100), f[k].id);
});

test('tese trabalhista: leads, contratos, custo por contrato, processos e acordos a receber em 90 dias', async (t) => {
  const a = await cena(t);
  lead(a); lead(a, { em: '2026-12-05' }); lead(a, { em: '2026-12-08', origem: 'Cadastro manual' });
  lead(a, { em: '2026-12-04', etapa: 'Assinado · reunião', contratoEm: '2026-12-09' });
  lead(a, { em: '2026-11-20', etapa: 'Protocolada · processo ativo', contratoEm: '2026-12-01', protocoloEm: '2026-12-11' });
  lead(a, { em: '2026-09-02', etapa: 'Protocolada · processo ativo', contratoEm: '2026-09-10', protocoloEm: '2026-10-01' });
  despesa(a, { categoria: 'Tráfego pago', valor: 600, pagoEm: '2026-12-02' });
  despesa(a, { categoria: 'Tráfego pago', valor: 400 });
  despesa(a, { categoria: 'Tráfego pago', valor: 999, competencia: '2026-11', vence: '2026-11-20', pagoEm: '2026-11-20' });
  fatura(a, { tipo: ACORDO, valor: 4000, honorarios: 1200, competencia: '2027-01', vence: '2027-01-10' });
  fatura(a, { tipo: ACORDO, valor: 2000, honorarios: 600, competencia: '2027-03', vence: '2027-03-14' });        // último dia dos 90
  fatura(a, { tipo: ACORDO, valor: 3000, honorarios: 900, competencia: '2027-03', vence: '2027-03-15' });
  fatura(a, { tipo: ACORDO, valor: 1000, honorarios: 300, vence: '2026-12-01' });                                // vencida: ainda é a receber
  fatura(a, { tipo: ACORDO, valor: 5000, honorarios: 1500, vence: '2026-12-05', pagoEm: '2026-12-05' });
  fatura(a, { tipo: ACORDO, valor: 6000, honorarios: 1800, vence: '2026-12-08', pagoEm: '2026-12-08', etapa: 'Recebida · aguardando repasse' });
  const p = await painel(a);
  assert.deepEqual(p.trabalhista, {
    leads: 4, leadsTrafego: 3, contratos: 2, protocoladas: 1, ativos: 2, conversao: 50, trafego: 1000, custoPorContrato: 500,
    acordos: { dias: 90, ate: '2027-03-14', valor: 7000, honorarios: 2100, parcelas: 3 },
  });
  // mês com gasto de tráfego e nenhum contrato: custo por contrato sem valor
  const nov = (await painel(a, '?mes=2026-11')).trabalhista;
  assert.deepEqual([nov.leads, nov.contratos, nov.conversao, nov.trafego, nov.custoPorContrato], [1, 0, 0, 999, null]);
});

// ───────────── produtividade ─────────────

test('produtividade: as linhas de D.tempo.indice e o resumo de hoje (prazos do dia, concluídos e atrasados)', async (t) => {
  const a = await cena(t);
  prazo(a, { status: 'cumprido', interna: '2026-12-10', cumpridoEm: as('2026-12-10'), minutos: 60 });   // N2: 90 min de padrão em 60 líquidos
  prazo(a, { interna: '2026-12-10', reagendamentos: 1 });                                               // aberto e vencido: atrasado
  a.db.ins('tempos', { usuario_id: '905', data: '2026-12-11', categoria: 'reuniao', minutos: 30 });
  prazo(a, { advogado: 907 });                                                                          // de hoje, em aberto
  prazo(a, { advogado: 907, nivel: 'N3', status: 'cumprido', cumpridoEm: AGORA, minutos: 60 });         // de hoje, cumprido
  prazo(a, { advogado: 907, status: 'cancelado' });
  const p = (await painel(a)).produtividade;
  assert.equal(p.dias, 30);
  assert.deepEqual(p.linhas.slice(0, 2), [
    { advogadoId: '905', nome: 'Dra. Beatriz Lopes', n1: 0, n2: 1, n3: 0, minPadrao: 90, minLiquido: 60, minIndireto: 30, indice: 1.5, atrasados: 1, reagendados: 1, reagendadosPct: 50 },
    { advogadoId: '907', nome: 'Dra. Renata Moura', n1: 0, n2: 0, n3: 1, minPadrao: 60, minLiquido: 60, minIndireto: 0, indice: 1, atrasados: 0, reagendados: 0, reagendadosPct: 0 },
  ]);
  assert.deepEqual(p.linhas.slice(2).map((l) => l.indice), [null, null, null]);
  assert.deepEqual(p.hoje, { prazos: 2, concluidos: 1, atrasados: 1 });
});

// ───────────── leitura que não grava, falha e desempenho ─────────────

test('abrir o painel não grava nada: nem no Bitrix24, nem na auditoria, nem nos eventos', async (t) => {
  const a = await cena(t);
  indicacao(a); lead(a); fatura(a, { vence: '2026-12-01', etapa: 'A vencer' }); despesa(a, { vence: '2026-12-01' }); prazo(a);
  const antes = foto(a);
  await painel(a); await painel(a, '?mes=2026-11');
  assert.equal((await a.get(`${C}?mes=2027-05`)).status, 400);
  assert.equal((await a.get(C, { usuario: 904 })).status, 403);
  assert.equal(foto(a), antes);
});

test('Bitrix24 fora do ar: erro inteiro, nunca um painel pela metade', async (t) => {
  const a = await cena(t);
  fatura(a);
  a.f.falhar('crm.deal.list', 50);
  const r = await calado(() => a.get(C));
  assert.equal(r.status, 502);
  assert.deepEqual(Object.keys(r.corpo), ['erro']);
});

test('desempenho: uma lista filtrada por conta (período ou etapa), nunca uma por negócio; o dobro de negócios e o histórico velho não mudam nada', async (t) => {
  const a = await cena(t);
  const encher = (quantos) => {
    for (let i = 0; i < quantos; i++) {
      indicacao(a, { empresa: i % 2 ? RM : CJ, anuencia: 'SIM', simEm: '2026-12-03' }); lead(a, { contratoEm: '2026-12-09' });
      fatura(a, { empresa: i % 2 ? RM : CJ, pagoEm: i % 3 ? '2026-12-05' : undefined }); despesa(a, { pagoEm: i % 2 ? '2026-12-05' : undefined });
    }
  };
  // a frio: a leitura do painel fica guardada até a próxima gravação (a.f.mexeu() faz as vezes dela)
  // (as leituras que saem juntas num batch contam uma a uma: f.comandos abre o batch)
  const chamadas = async () => { a.f.mexeu(); const de = a.f.chamadas.length; await painel(a); return a.f.comandos(de).map((c) => c.metodo).sort(); };
  encher(12);
  await painel(a);                                   // a primeira leitura também busca etapas, listas e usuários, que ficam guardados
  const com12 = await chamadas();
  encher(12);
  const com24 = await chamadas();
  assert.deepEqual(com24, com12);
  // 15 listas: Indicações 3 (recebidas na janela com e sem data de envio, casos ativos), Trabalhista 4 (leads, contratos e protocolos
  // do mês, processos ativos), Faturas 4 (em aberto, pagas na janela, pagas só com a data do recebimento, pagas sem data nenhuma),
  // Despesas 3 (em aberto, pagas na janela, pagas sem data) e o histórico das parceiras que parecem novas (as duas do teste começaram
  // agora); mais a lista de parceiras
  assert.equal(com24.filter((m) => m === 'crm.deal.list').length, 15);
  assert.equal(com24.filter((m) => m === 'crm.company.list').length, 1);
  assert.deepEqual(com24.filter((m) => m !== 'crm.deal.list' && m !== 'crm.company.list'), []);
  // o histórico de antes da janela (pagas, encerradas, desqualificados) não entra em leitura nenhuma: nem uma página a mais
  for (let i = 0; i < 60; i++) {
    fatura(a, { competencia: '2025-03', vence: '2025-03-10', pagoEm: '2025-03-10' }); despesa(a, { competencia: '2025-03', vence: '2025-03-10', pagoEm: '2025-03-10' });
    indicacao(a, { empresa: null, em: '2025-03-10', etapa: 'Encerrada com êxito', anuencia: 'SIM', simEm: '2025-03-11', aceiteEm: '2025-03-20', protocoloEm: '2025-03-25' });
    lead(a, { em: '2025-03-10', etapa: 'Desqualificado' });
  }
  assert.deepEqual(await chamadas(), com24);
  // só a paginação soma: as faturas em aberto passam de 50 e ganham uma página
  for (let i = 0; i < 50; i++) fatura(a);
  assert.equal((await chamadas()).length, com24.length + 1);
});

test('leitura por período e por etapa: a fatura vencida mais antiga que 3.000 negócios novos continua na inadimplência, e a leitura que bate no teto vira aviso', async (t) => {
  const a = await cena(t);
  fatura(a, { valor: 700, competencia: '2026-06', vence: '2026-06-10', etapa: 'Vencida' });          // o negócio mais antigo do funil
  let p = await painel(a);
  assert.deepEqual([p.cortes, p.corte], [[], 3000]);
  for (let i = 0; i < 3001; i++) fatura(a, { valor: 10, vence: '2026-12-05', pagoEm: '2026-12-05' });
  p = await calado(() => painel(a));
  // lido o funil inteiro, os 3.000 mais novos (as pagas) empurrariam a vencida para fora
  assert.deepEqual(p.indicadores.inadimplencia, { valor: 700, faturas: 1, parceiras: 1, dias: 187 });
  assert.equal(daParceira(p, RM).emAberto, 700);
  assert.deepEqual(p.cortes, ['faturas pagas desde o começo dos 6 meses']);
  assert.equal(p.faturamento.totais[5], 30000);                                      // o que coube: os 3.000 mais recentes
  // as outras contas não dependem da leitura cortada
  assert.equal(p.provisao.entradas, 0);
});

test('paga direto no quadro do Bitrix24, sem data de pagamento: conta no faturado, no recebido e nas despesas do mês; a de antes da janela nem é lida', async (t) => {
  const a = await cena(t);
  fatura(a, { valor: 1200, etapa: 'Paga' });                                   // arrastada para "Paga" hoje, sem PAGOEM nem RECEBEM
  fatura(a, { valor: 800, competencia: '2026-11', vence: '2026-11-20', etapa: 'Paga' });
  despesa(a, { valor: 300, etapa: 'Paga' });
  const p = await painel(a);
  assert.deepEqual([p.indicadores.faturado.valor, p.indicadores.faturado.anterior, p.indicadores.recebido.valor, p.indicadores.recebido.pctDoFaturado], [1200, 800, 1200, 100]);
  assert.deepEqual([p.indicadores.resultado.despesas, p.indicadores.resultado.valor], [300, 900]);
  assert.deepEqual([daParceira(p, RM).faturado, daParceira(p, RM).recebido], [1200, 1200]);
  // sem a data do pagamento, o caixa não sabe em que mês o dinheiro entrou: o gráfico não inventa
  assert.deepEqual(p.faturamento.totais, ZEROS);
  // pagas sem data que mudaram de etapa antes da janela: fora da leitura, sem página a mais e sem mudar as contas
  a.f.mexeu();                                       // a frio: sem isso o painel guardado não lê nada
  const de = a.f.chamadas.length;
  await painel(a);
  const chamadas = a.f.chamadas.length - de;
  for (let i = 0; i < 60; i++) {
    a.f.novo('Faturas', 'Paga', { TITLE: `Fatura velha ${i}`, OPPORTUNITY: 500, CURRENCY_ID: 'BRL', COMPANY_ID: a.empresas[RM], FATTIPO: 'Pacote mensal', COMPET: '2026-12', VENCE: '2026-12-20', DATE_CREATE: as('2026-06-30', '23:59') });
    a.f.novo('Despesas', 'Paga', { TITLE: `Despesa velha ${i}`, OPPORTUNITY: 50, CURRENCY_ID: 'BRL', DESPCAT: 'Outras', COMPET: '2026-12', VENCE: '2026-12-20', DATE_CREATE: as('2026-06-30', '23:59') });
  }
  const de2 = a.f.chamadas.length;
  const p2 = await painel(a);
  assert.equal(a.f.chamadas.length - de2, chamadas);
  assert.deepEqual([p2.indicadores.faturado.valor, p2.indicadores.resultado.despesas], [1200, 300]);
});

test('parceira nova: só quem nunca indicou antes do mês — nem nos 6 meses da janela, nem antes dela', async (t) => {
  const a = await cena(t);
  parceira(a, 'Estreante'); parceira(a, 'Voltou Depois De Um Ano'); parceira(a, 'Rascunho Antigo');
  indicacoes(a, 2, { empresa: 'Estreante' });
  indicacao(a, { empresa: 'Voltou Depois De Um Ano', em: '2025-11-10', etapa: 'Encerrada com êxito', anuencia: 'SIM', simEm: '2025-11-11', aceiteEm: '2025-11-20' });
  indicacoes(a, 3, { empresa: 'Voltou Depois De Um Ano' });
  indicacao(a, { empresa: 'Rascunho Antigo', em: '2026-03-02', etapa: 'Rascunho', semEnvio: true });          // rascunho nunca enviado não é histórico
  indicacao(a, { empresa: 'Rascunho Antigo' });
  const p = await painel(a);
  assert.deepEqual(['Estreante', 'Voltou Depois De Um Ano', 'Rascunho Antigo'].map((x) => daParceira(p, x).nova), [true, false, true]);
  assert.deepEqual(p.alertas.filter((x) => x.tipo === 'nova').map((x) => x.empresa).sort(), ['Estreante', 'Rascunho Antigo']);
  // a série e a conta dos 6 meses são da janela: o caso de um ano atrás não entra nelas
  assert.deepEqual([daParceira(p, 'Voltou Depois De Um Ano').seisMeses, daParceira(p, 'Voltou Depois De Um Ano').serie], [3, [0, 0, 0, 0, 0, 3]]);
});

test('Bitrix24 falhando só numa das leituras (a das parceiras): erro inteiro, sem painel pela metade', async (t) => {
  const a = await cena(t);
  fatura(a); indicacao(a);
  const antes = foto(a);
  a.f.falhar('crm.company.list', 1);
  const r = await calado(() => a.get(C));
  assert.equal(r.status, 502);
  assert.deepEqual(Object.keys(r.corpo), ['erro']);
  assert.match(r.corpo.erro, /Bitrix24/);
  assert.equal(foto(a), antes);
  // na próxima abertura, com o Bitrix24 de volta, o painel vem inteiro
  assert.equal((await a.get(C)).status, 200);
});

// ───────────── modo de exemplo ─────────────

test('modo de exemplo: a Diretoria (901) vê o painel cheio; as personas 902 e 904 recebem 403', async (t) => {
  const a = await cena(t, { demo: { criar: (o) => require('../demo').criar({ ...o, extensoes: ['executiva'] }) } });
  const p = await painel(a, '', { usuario: 901, demo: true, persona: 901 });
  assert.equal(p.vazio, false);
  assert.deepEqual(p.parceiras.map((x) => x.nome).sort(), ['Agro Direito Consultoria', 'Bom Crédito Assessoria', 'Crédito Justo Assessoria', 'Nova Revisão Ltda.', 'Ponte Revisional', 'Revisa Mais Consultoria']);
  assert.ok(p.indicadores.faturado.valor > 0 && p.indicadores.resultado.margem !== null && p.indicadores.inadimplencia.parceiras === 2);
  assert.ok(p.faturamento.totais.every((v) => v > 0), 'seis meses com caixa');
  assert.ok(p.provisao.entradas > 0 && p.provisao.saidas > 0);
  // a extensão crm/demo/executiva.js lança o aluguel do mês que vem: a provisão tem os seis grupos da página 21
  assert.ok(p.provisao.grupos.every((g) => g.valor > 0), JSON.stringify(p.provisao.grupos));
  assert.ok(Math.abs(p.concentracao.partes.reduce((s, x) => s + x.pct, 0) - 100) < 0.5);
  for (const x of p.parceiras) assert.equal(x.total, x.indicacoes + x.comAnuencia + x.defesas, x.nome);
  assert.ok(alertaDe(p, 'Crédito Justo Assessoria').fatos.mora.valor > 0);
  assert.equal(alertaDe(p, 'Bom Crédito Assessoria').tipo, 'nova');
  assert.equal(alertaDe(p, 'Ponte Revisional').tipo, 'termos_vencidos');
  assert.ok(p.funil[0].valor > 0 && p.trabalhista.leads > 0 && p.trabalhista.custoPorContrato > 0 && p.trabalhista.acordos.valor > 0);
  assert.equal(p.produtividade.linhas.length, 5);
  assert.ok(p.produtividade.linhas.every((l) => l.indice > 0) && p.produtividade.hoje.prazos > 0);
  for (const persona of [902, 904]) assert.equal((await a.get(C, { usuario: 901, demo: true, persona })).status, 403, `persona ${persona}`);
  // o modo de exemplo não toca o Bitrix24 de quem está logado
  assert.equal(a.f.chamadas.length, 0);
});

// A3: cada lista pede só os campos que as contas usam, e a leitura do painel fica guardada por mês até a próxima gravação.
test('rápida: só os campos que as contas usam, o mesmo painel que com o negócio inteiro; a segunda abertura não pede nada; gravar descarta', async (t) => {
  const a = await cena(t);
  indicacoes(a, 3, { empresa: RM, anuencia: 'SIM', simEm: '2026-12-03', aceiteEm: '2026-12-05', protocoloEm: '2026-12-08' });
  indicacao(a, { empresa: CJ, tese: 'Defesa da empresa' }); indicacao(a, { empresa: CJ, em: '2026-10-02' });
  lead(a, { contratoEm: '2026-12-09' }); lead(a, { origem: 'Indicação' });
  fatura(a, { valor: 1500, pagoEm: '2026-12-05' }); fatura(a, { valor: 900, vence: '2026-12-01' }); fatura(a, { tipo: ACORDO, valor: 3000, honorarios: 900, vence: '2027-01-10', empresa: null });
  despesa(a, { categoria: 'Tráfego pago', valor: 400, pagoEm: '2026-12-02' }); despesa(a, { agendadaPara: '2026-12-20', valor: 250 });
  const leituras = (de) => a.f.comandos(de).filter((c) => c.metodo === 'crm.deal.list');
  let de = a.f.chamadas.length;
  const enxuto = await painel(a);
  const selects = leituras(de).map((c) => c.params.select);
  assert.equal(selects.length, 15);
  assert.ok(selects.every((s) => Array.isArray(s) && !s.includes('*') && !s.includes('UF_*') && s.length <= 13), JSON.stringify(selects));
  // o mesmo painel com o negócio inteiro (sem select)
  const original = a.f.bx.negocios;
  a.f.bx.negocios = (funil, filtro, o = {}) => original(funil, filtro, { ...o, select: undefined });
  a.f.mexeu();
  const inteiro = await painel(a);
  a.f.bx.negocios = original;
  assert.deepEqual(enxuto, inteiro);
  // guardado: a segunda abertura do mesmo mês não pede nada ao Bitrix24 (só a produtividade, do banco)
  a.f.mexeu(); await painel(a);
  de = a.f.chamadas.length;
  assert.deepEqual(await painel(a), enxuto);
  assert.equal(a.f.chamadas.length - de, 0, a.f.chamadas.slice(de).map((c) => c.metodo).join(', '));
  // outro mês é outra leitura
  await painel(a, '?mes=2026-11');
  assert.ok(leituras(de).length > 0);
  // uma gravação do CRM no Bitrix24 descarta o guardado: a fatura nova aparece na hora
  const id = Number(a.f.novo('Faturas', 'A vencer', { TITLE: 'x', OPPORTUNITY: 1, CURRENCY_ID: 'BRL', COMPANY_ID: a.empresas[RM], FATTIPO: 'Pacote mensal', COMPET: '2026-12', VENCE: '2026-12-22' }));
  a.f.mexeu();
  await painel(a);
  de = a.f.chamadas.length;
  await a.f.bx.mudarNegocio(id, { OPPORTUNITY: 700 });          // como o CRM grava: pelo cliente do Bitrix24
  assert.equal(a.f.chamadas.length - de, 1);
  de = a.f.chamadas.length;
  const depois = await painel(a);
  assert.ok(leituras(de).length >= 15, 'gravou: lê de novo');
  assert.notDeepEqual(depois, enxuto);
});
