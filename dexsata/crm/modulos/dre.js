'use strict';
// CRM DEXSATA — módulo "dre": #dre (Receitas e despesas · resultado da empresa). Layout: página 22 do PDF. Contrato: crm/ARQUITETURA.md.
// Diretoria e financeiro (módulo "dre"). GET /api/dre/painel devolve a tela inteira; as ações gravam pelo domínio (D.despesas e
// D.faturas, que conferem perfil, entrada e estado, registram e auditam). Nada aqui fala com o Asaas nem com o banco: não existem.
//
// DE ONDE SAI CADA NÚMERO — regime de caixa: entrada e saída contam no dia em que o dinheiro se moveu (a data do pagamento).
//   Período ................. mês, trimestre ou ano civil que contém `ref` (AAAA-MM; padrão: o último mês fechado). O que está em
//                             curso vai até hoje.
//   Receitas (entradas) ..... faturas recebidas no período (PAGOEM), fora as canceladas, pelo valor pago sem a multa: Pacote mensal,
//                             Orçamento e sem tipo (Outras receitas). Parcela de acordo entra só pelos honorários (HONOR): o resto é do
//                             cliente (Conta de terceiros). Multas e juros = a multa das faturas recebidas, fora as parcelas de acordo
//                             (nelas o que passa do valor segue para o cliente no repasse, como em D.faturas.receber).
//   Remunerações ............ honorários recebidos × rem_advogada_pct e × rem_comercial_pct (Parâmetros; "[validar]" enquanto a
//                             diretoria não grava o percentual, como em #acordos). As despesas da categoria "Remuneração sobre
//                             honorários" pagam esses valores: não entram de novo.
//   Impostos ................ receita bruta × aliquota_pct (Parâmetros). Sem alíquota: [ALÍQUOTA] e nada descontado. As guias pagas na
//                             categoria "Impostos e taxas" quitam esse valor: não entram de novo.
//   Taxas Asaas ............. despesas pagas da categoria "Impostos e taxas" com o Asaas como favorecido; "N boletos" = faturas
//                             recebidas no período com cobrança no Asaas.
//   Receita líquida ......... receita bruta − remunerações − impostos − taxas.
//   Despesas operacionais ... despesas pagas no período (etapa Paga, PAGOEM) pelo valor pago, por categoria (DESPCAT); sem categoria
//                             conhecida, em "Outras despesas".
//   Resultado ............... receita líquida − despesas operacionais. Margem e "% da receita" = ÷ receita bruta; receita zero → null
//                             (a tela mostra "—"), nunca NaN. Variação = receita bruta contra a do período anterior (null sem base).
//   Saldo em conta .......... vem da conciliação com o Asaas e o banco, que não estão conectados: null.
//   Entradas × saídas ....... os 6 meses que terminam no último mês do período (no máximo o mês corrente): entradas = receita bruta;
//                             saídas = remunerações + impostos + taxas + despesas operacionais; a nota de cada mês é o resultado.
//   Cada R$ 100 ............. cada grupo de saída e o resultado ÷ receita bruta × 100.
//   Tráfego pago ............ investido = despesas pagas da categoria "Tráfego pago"; leads = negócios do funil Trabalhista de origem
//                             "Lead de tráfego" criados no período; contratos = os de mesma origem com contrato assinado (CONTASSEM) no
//                             período. Por campanha: a do lead (CAMPANHA) e a origem da despesa (DESPORIG, sem o "Campanha " do começo).
//   Conta de terceiros ...... parcelas de acordo recebidas no período (valor pago e honorários), repasses feitos no período (REPVALOR
//                             com REPEM) e o que está a repassar hoje (recebidas sem repasse: valor pago − honorários).
//   Comparativo ............. o período e os dois anteriores: receita bruta e resultado.
//   Lançamentos ............. faturas, despesas e repasses do mês `mes` (padrão: o corrente) pelo dia em que o dinheiro se move:
//                             pagamento, dia agendado ou vencimento. No mês corrente entram também os em aberto de meses anteriores.
// LEITURA — nunca o funil inteiro (o histórico só cresce). Faturas e Despesas são lidas pelo dia em que o dinheiro se moveu, só na
// janela que a tela usa (os três períodos do comparativo, os seis meses do gráfico e o mês dos lançamentos): recebidas e pagas
// (PAGOEM, ou RECEBEM quando só ele foi preenchido), repasses (REPEM), o que vence no mês dos lançamentos (VENCE) e, pela etapa,
// o que está em aberto hoje, de qualquer data (atrasadas e "a repassar"). Leads de tráfego pela criação e pela assinatura no
// período. Tudo em paralelo, com o contexto de nomes em lote — nunca uma chamada por item. Cada leitura para em TETO registros,
// do mais recente para o mais antigo pela data que a filtrou; a que bate no teto vira aviso na tela (`corte`: até que dia os
// valores podem estar incompletos).
const R = require('../../lib/regras');
const CAMPOS = require('../../bitrix/campos.json');
const D = require('../dominio');
const { Erro } = D;

const ACORDO = 'Parcela de acordo', LEAD_DE_TRAFEGO = 'Lead de tráfego';
const FAT = { paga: 'Paga', repasse: 'Recebida · aguardando repasse', cancelada: 'Cancelada', abertas: ['A vencer', 'Vence em breve', 'Vencida'] };
const DESP = { paga: 'Paga', agendada: 'Agendada', cancelada: 'Cancelada', abertas: ['A pagar', 'Agendada', 'Atrasada'] };
const CAT = { remuneracao: 'Remuneração sobre honorários', impostos: 'Impostos e taxas', trafego: 'Tráfego pago', folha: 'Folha e encargos', prolabore: 'Pró-labore', aluguel: 'Aluguel e condomínio' };
const PERIODOS = ['mes', 'trimestre', 'ano'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const RECEITAS = [['pacotes', 'Pacotes mensais das parceiras'], ['orcamentos', 'Orçamentos aprovados (defesas, imóveis, agro)'], ['honorarios', 'Honorários trabalhistas recebidos'], ['multas', 'Multas e juros recebidos'], ['outrasReceitas', 'Outras receitas (lançamentos avulsos)']];
const LINHA_DO_TIPO = { 'Pacote mensal': 'pacotes', 'Orçamento': 'orcamentos' };
// As despesas operacionais da página 22, na ordem: linha, rótulo, categoria (DESPCAT).
const OPERACIONAIS = [
  ['folha', 'Folha de salários e encargos', CAT.folha], ['prolabore', 'Pró-labore', CAT.prolabore],
  ['trafego', 'Tráfego pago e marketing (trabalhista)', CAT.trafego], ['aluguel', 'Aluguel e condomínio', CAT.aluguel],
  ['sistemas', 'Sistemas: CRM, IAs, WhatsApp, Asaas', 'Sistemas'], ['contabilidade', 'Contabilidade', 'Contabilidade'],
  ['energia', 'Energia, internet e telefonia', 'Energia e telefonia'], ['outras', 'Outras despesas', 'Outras'],
];
const LINHA_DA_CATEGORIA = new Map(OPERACIONAIS.map(([id, , cat]) => [cat, id]));
// Categorias cujo valor muda todo mês: a prévia das recorrentes avisa para conferir antes de pagar.
const VARIAVEIS = [CAT.impostos, CAT.remuneracao];
const CATEGORIAS = CAMPOS.negocio.DESPCAT.lista;
const MAX_IDS = 200;
const TETO = 3000;                     // registros por leitura do Bitrix24 (ver LEITURA no topo)

// ---------- contas ----------
const centavos = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const pct = (parte, todo, casas = 1) => (todo > 0 && parte !== null ? Math.round((parte / todo) * 100 * 10 ** casas) / 10 ** casas : null);
const negativo = (v) => (v === null ? null : v ? -v : 0);
const somaMes = (mes, n) => { const t = Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
const ultimoDia = (mes) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
const nomeDoMes = (mes) => MESES[Number(mes.slice(5, 7)) - 1];
const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const reais = (n) => `R$ ${Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const normal = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// ---------- entrada do navegador ----------
// Dinheiro ("2.500,00", "R$ 2.500", "2500.5" ou número) é lido por D.reais: maior que zero, até R$ 1 bilhão, em centavos.
const vazio = (v) => v === undefined || v === null || v === '';
function idDe(v, rotulo = 'Lançamento') {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^[1-9]\d{0,14}$/.test(s)) throw new Erro(400, `${rotulo}: identificador inválido.`);
  return Number(s);
}
function umDe(v, lista, rotulo) {
  if (typeof v !== 'string' || !lista.includes(v)) throw new Erro(400, `${rotulo}: valor inválido.`);
  return v;
}
function mesDe(v, rotulo, padrao) {
  if (vazio(v) && padrao !== undefined) return padrao;
  if (typeof v !== 'string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(v)) throw new Erro(400, `${rotulo}: use AAAA-MM.`);
  return v;
}
function dataDe(v, rotulo, opcional) {
  if (vazio(v) && opcional) return '';
  if (typeof v !== 'string' || v.length !== 10 || D.dia(v) !== v || v < '2000-01-01' || v > '2099-12-31') throw new Erro(400, `${rotulo}: data inválida.`);
  return v;
}
function comprovanteDe(v) {
  if (vazio(v)) return undefined;
  if (typeof v !== 'object' || Array.isArray(v) || typeof v.nome !== 'string' || typeof v.base64 !== 'string') throw new Erro(400, 'Comprovante: envie o arquivo em PDF.');
  return { nome: v.nome, base64: v.base64 };
}

// Um pedido de cada vez por chave, neste processo: dois cliques em "Gerar" não criam as recorrentes em dobro.
// A trava é a única do CRM (D.umPorVez): outro módulo que mexe no mesmo registro espera pela mesma chave.
const { umPorVez } = D;

// ---------- períodos ----------
function periodoDe(tipo, ref, desloca = 0) {
  if (tipo === 'mes') {
    const m = somaMes(ref, desloca), ano = m.slice(0, 4);
    return { de: `${m}-01`, ate: ultimoDia(m), fimMes: m, rotulo: `${nomeDoMes(m)}/${ano}`, curto: maiuscula(nomeDoMes(m)), ano, arquivo: m };
  }
  if (tipo === 'trimestre') {
    const t = Number(ref.slice(0, 4)) * 4 + Math.floor((Number(ref.slice(5, 7)) - 1) / 3) + desloca;
    const ano = String(Math.floor(t / 4)), n = (t % 4) + 1, ini = `${ano}-${String((n - 1) * 3 + 1).padStart(2, '0')}`;
    return { de: `${ini}-01`, ate: ultimoDia(somaMes(ini, 2)), fimMes: somaMes(ini, 2), rotulo: `${n}º trimestre/${ano}`, curto: `${n}º trimestre`, ano, arquivo: `${ano}-T${n}` };
  }
  const ano = String(Number(ref.slice(0, 4)) + desloca);
  return { de: `${ano}-01-01`, ate: `${ano}-12-31`, fimMes: `${ano}-12`, rotulo: ano, curto: ano, ano, arquivo: ano };
}
const NOME_DO_PERIODO = { mes: 'mês', trimestre: 'trimestre', ano: 'ano' };

// ---------- parâmetros do escritório ----------
// "definido" = a diretoria gravou em Parâmetros um valor que vale (D.paramDefinido); enquanto não grava, vale o padrão e a linha
// leva "[validar]".
function parametros(ctx) {
  const percentual = (chave) => { const v = D.param(ctx, chave); return typeof v === 'number' && v >= 0 && v <= 100 ? v : null; };
  const dias = D.param(ctx, 'repasse_dias'), aviso = D.param(ctx, 'fatura_aviso_dias');
  return {
    aliquota: percentual('aliquota_pct'),
    remAdvogada: percentual('rem_advogada_pct'), remAdvogadaDefinido: D.paramDefinido(ctx, 'rem_advogada_pct'),
    remComercial: percentual('rem_comercial_pct'), remComercialDefinido: D.paramDefinido(ctx, 'rem_comercial_pct'),
    repasseDias: Number.isInteger(dias) && dias >= 0 ? dias : null, avisoDias: Number.isInteger(aviso) && aviso >= 0 ? aviso : 0,
  };
}

// ---------- apuração de um intervalo [de, ate] ----------
const recebida = (f) => (f.etapa === FAT.paga || f.etapa === FAT.repasse) && !!(f.pagoEm || f.recebidoEm);
const diaDoRecebimento = (f) => f.pagoEm || f.recebidoEm;
const pagoDe = (x) => (x.valorPago > 0 ? x.valorPago : x.valor);
const ehAsaas = (d) => /asaas/i.test(d.favorecido || '');
const temCobranca = (f) => !!(f.cobrancaAsaas || f.boleto);

function apurar(dados, de, ate, p) {
  const dentro = (dia) => !!dia && dia >= de && dia <= ate;
  const receitas = { pacotes: 0, orcamentos: 0, honorarios: 0, multas: 0, outrasReceitas: 0 };
  const despesas = Object.fromEntries(OPERACIONAIS.map(([id]) => [id, 0]));
  const terceiros = { recebido: 0, honorarios: 0, repassado: 0, parcelas: 0 };
  let boletos = 0, asaas = 0, guias = 0, remuneracoesPagas = 0;
  for (const f of dados.faturas) {
    if (f.etapa === FAT.cancelada) continue;
    if (f.tipo === ACORDO && f.repasseEm && dentro(f.repasseEm)) terceiros.repassado += f.repasseValor;
    if (!recebida(f) || !dentro(diaDoRecebimento(f))) continue;
    const pago = pagoDe(f);
    if (f.tipo === ACORDO) {
      receitas.honorarios += f.honorarios;
      Object.assign(terceiros, { recebido: terceiros.recebido + pago, honorarios: terceiros.honorarios + f.honorarios, parcelas: terceiros.parcelas + 1 });
      continue;
    }
    const multa = Math.min(Math.max(f.multa, 0), pago);
    receitas.multas += multa;
    receitas[LINHA_DO_TIPO[f.tipo] || 'outrasReceitas'] += pago - multa;
    if (temCobranca(f)) boletos += 1;
  }
  for (const d of dados.despesas) {
    if (d.etapa !== DESP.paga || !dentro(d.pagoEm)) continue;
    const valor = pagoDe(d);
    if (d.categoria === CAT.remuneracao) remuneracoesPagas += valor;
    else if (d.categoria === CAT.impostos) { if (ehAsaas(d)) asaas += valor; else guias += valor; }
    else despesas[LINHA_DA_CATEGORIA.get(d.categoria) || 'outras'] += valor;
  }
  for (const k of Object.keys(receitas)) receitas[k] = centavos(receitas[k]);
  for (const k of Object.keys(despesas)) despesas[k] = centavos(despesas[k]);
  for (const k of Object.keys(terceiros)) terceiros[k] = centavos(terceiros[k]);
  const receitaBruta = centavos(Object.values(receitas).reduce((a, v) => a + v, 0));
  const sobre = (base, percentual) => (percentual === null ? null : centavos((base * percentual) / 100));
  const remAdvogada = sobre(receitas.honorarios, p.remAdvogada), remComercial = sobre(receitas.honorarios, p.remComercial);
  const impostos = sobre(receitaBruta, p.aliquota);
  asaas = centavos(asaas);
  const remuneracoes = centavos((remAdvogada || 0) + (remComercial || 0));
  const deducoes = centavos(remuneracoes + (impostos || 0) + asaas);
  const receitaLiquida = centavos(receitaBruta - deducoes);
  const totalDespesas = centavos(Object.values(despesas).reduce((a, v) => a + v, 0));
  const resultado = centavos(receitaLiquida - totalDespesas);
  return {
    receitas, receitaBruta, boletos, remAdvogada, remComercial, remuneracoes, impostos, asaas, deducoes, receitaLiquida,
    despesas, totalDespesas, resultado, margem: pct(resultado, receitaBruta),
    quitacoes: { remuneracoes: centavos(remuneracoesPagas), guias: centavos(guias) }, terceiros,
    movimento: receitaBruta > 0 || totalDespesas > 0 || asaas > 0 || terceiros.recebido > 0 || terceiros.repassado > 0,
  };
}

// As linhas da DRE gerencial (tela, Excel e PDF leem as mesmas). Saída vem negativa; "% da receita" é sempre sobre a receita bruta.
function linhasDaDre(a, p, tipo) {
  const L = [];
  const conta = (id, rotulo, valor, extra = {}) => L.push({ id, conta: rotulo, valor, pct: pct(valor === null ? null : Math.abs(valor), a.receitaBruta), ...extra });
  const taxa = (v, definido) => `${v === null ? '[%]' : `${String(v).replace('.', ',')}%`} do lucro dos honorários${definido ? '' : ' [validar]'}`;
  L.push({ secao: 'Receitas (entradas)' });
  for (const [id, rotulo] of RECEITAS) if (id !== 'outrasReceitas' || a.receitas.outrasReceitas) conta(id, rotulo, a.receitas[id]);
  conta('receitaBruta', 'Receita bruta', a.receitaBruta, { forte: true });
  L.push({ secao: '(−) Remuneração sobre honorários trabalhistas', saida: true });
  conta('remAdvogada', `Advogada trabalhista · ${taxa(p.remAdvogada, p.remAdvogadaDefinido)}`, negativo(a.remAdvogada), { saida: true });
  conta('remComercial', `Comercial · ${taxa(p.remComercial, p.remComercialDefinido)}`, negativo(a.remComercial), { saida: true });
  L.push({ secao: '(−) Impostos e taxas', saida: true });
  conta('impostos', `Impostos sobre a receita · ${p.aliquota === null ? '[ALÍQUOTA]' : `${String(p.aliquota).replace('.', ',')}%`}`, negativo(a.impostos),
    { saida: true, semAliquota: p.aliquota === null, guias: a.quitacoes.guias });
  conta('asaas', `Taxas Asaas${a.boletos ? ` · ${a.boletos} ${a.boletos === 1 ? 'boleto' : 'boletos'}` : ''}`, negativo(a.asaas), { saida: true });
  conta('receitaLiquida', 'Receita líquida', a.receitaLiquida, { forte: true });
  L.push({ secao: '(−) Despesas operacionais', saida: true });
  for (const [id, rotulo] of OPERACIONAIS) conta(id, rotulo, negativo(a.despesas[id]), { saida: true });
  conta('totalDespesas', 'Total de despesas', negativo(a.totalDespesas), { forte: true, saida: true });
  L.push({ id: 'resultado', conta: `Resultado do ${NOME_DO_PERIODO[tipo]} (${a.resultado < 0 ? 'prejuízo' : 'lucro'})`, valor: a.resultado, pct: a.margem, forte: true, resultado: true });
  return L;
}

// Para onde vai cada R$ 100 recebidos: cada grupo de saída e o resultado sobre a receita bruta.
function cadaCem(a) {
  if (!(a.receitaBruta > 0)) return null;
  const d = a.despesas, por100 = (v) => pct(v, a.receitaBruta);
  return [
    { id: 'remuneracoes', rotulo: 'Remunerações', valor: por100(a.remuneracoes) },
    { id: 'impostos', rotulo: 'Impostos e taxas', valor: por100((a.impostos || 0) + a.asaas) },
    { id: 'folha', rotulo: 'Folha e pró-labore', valor: por100(d.folha + d.prolabore) },
    { id: 'trafego', rotulo: 'Tráfego pago', valor: por100(d.trafego) },
    { id: 'outros', rotulo: 'Aluguel e outros', valor: por100(d.aluguel + d.sistemas + d.contabilidade + d.energia + d.outras) },
    { id: 'lucro', rotulo: a.resultado < 0 ? 'Prejuízo' : 'Lucro', valor: por100(a.resultado) },
  ];
}

// ---------- tráfego pago por campanha ----------
const campanhaDaDespesa = (d) => String(d.origem || '').replace(/^\s*campanha\s+/i, '').trim() || String(d.titulo || '').replace(/^\s*tr[aá]fego pago\s*[·:-]\s*/i, '').trim();
function trafego(dados, leads, de, ate) {
  const porCampanha = new Map();
  const da = (nome) => {
    const k = normal(nome) || '-';
    if (!porCampanha.has(k)) porCampanha.set(k, { campanha: nome || 'Sem campanha informada', investido: 0, leads: 0, contratos: 0 });
    return porCampanha.get(k);
  };
  let investido = 0;
  for (const d of dados.despesas) {
    if (d.etapa !== DESP.paga || d.categoria !== CAT.trafego || !(d.pagoEm >= de && d.pagoEm <= ate)) continue;
    const v = pagoDe(d);
    investido += v;
    da(campanhaDaDespesa(d)).investido += v;
  }
  for (const l of leads.criados) da(l.campanha).leads += 1;
  for (const l of leads.assinados) da(l.campanha).contratos += 1;
  const custo = (v, n) => (n > 0 && v > 0 ? centavos(v / n) : null);
  const campanhas = [...porCampanha.values()].map((c) => ({ ...c, investido: centavos(c.investido), porLead: custo(c.investido, c.leads), porContrato: custo(c.investido, c.contratos) }))
    .sort((x, y) => y.investido - x.investido || y.leads - x.leads || x.campanha.localeCompare(y.campanha, 'pt-BR'));
  investido = centavos(investido);
  const nLeads = leads.criados.length, nContratos = leads.assinados.length;
  return { investido, leads: nLeads, contratos: nContratos, porLead: custo(investido, nLeads), porContrato: custo(investido, nContratos), campanhas };
}

// ---------- lançamentos do mês ----------
const RECORRENCIA = { Mensal: 'mensal', 'Por campanha': 'por campanha' };
function lancamentos(dados, mes, hoje, p) {
  const ini = `${mes}-01`, fim = ultimoDia(mes), corrente = mes === hoje.slice(0, 7);
  const entra = (dia, aberto) => !!dia && ((dia >= ini && dia <= fim) || (corrente && aberto && dia < ini));
  const itens = [];
  for (const f of dados.faturas) {
    const acordo = f.tipo === ACORDO, situacaoFat = D.faturas.situacao(f, hoje, p.avisoDias);
    const aberta = ['a_vencer', 'vence_em_breve', 'vencida'].includes(situacaoFat);
    const data = recebida(f) ? diaDoRecebimento(f) : f.vence;
    if (entra(data, aberta)) {
      itens.push({
        chave: `f${f.id}`, id: f.id, origem: 'fatura', tipo: 'entrada', data, descricao: f.titulo || 'Fatura sem título',
        favorecido: acordo ? 'Acordo trabalhista' : f.empresa || (f.tipo ? '' : 'Receita avulsa'),
        categoria: f.tipo || 'Outras receitas', valor: recebida(f) ? pagoDe(f) : f.valor,
        situacao: f.etapa === FAT.cancelada ? 'cancelado' : recebida(f) ? 'pago' : situacaoFat === 'vencida' ? 'atrasado' : 'aberto',
        recorrencia: f.tipo === 'Pacote mensal' ? 'mensal' : acordo && f.parcela ? `parcela ${f.parcela}` : '',
        grupo: acordo ? 'acordos' : '', receber: !f.tipo && aberta, tela: acordo ? 'acordos' : f.tipo ? 'faturas' : '',
      });
    }
    if (!acordo || f.etapa === FAT.cancelada) continue;
    // O repasse ao cliente é saída da conta de terceiros: feito (REPEM) ou previsto (recebida + repasse_dias).
    const previsto = f.etapa === FAT.repasse && f.recebidoEm && p.repasseDias !== null ? R.somaDias(f.recebidoEm, p.repasseDias) : f.etapa === FAT.repasse ? diaDoRecebimento(f) : '';
    const dataRep = f.repasseEm || previsto;
    if (!dataRep || !entra(dataRep, !f.repasseEm)) continue;
    itens.push({
      chave: `r${f.id}`, id: f.id, origem: 'repasse', tipo: 'saida', data: dataRep, descricao: `Repasse ao cliente · ${f.titulo || 'parcela de acordo'}`,
      favorecido: 'Cliente (conta de terceiros)', categoria: 'Repasse ao cliente',
      valor: f.repasseEm ? f.repasseValor : centavos(pagoDe(f) - f.honorarios), situacao: f.repasseEm ? 'pago' : dataRep < hoje ? 'atrasado' : 'arepassar',
      recorrencia: '', grupo: 'acordos', tela: 'acordos',
    });
  }
  // Agendada cujo dia já passou: o dinheiro deveria ter saído, mas ninguém confirmou ('confirmar'). A etapa não muda sozinha; a
  // visão executiva conta a mesma despesa entre as atrasadas.
  for (const d of dados.despesas) {
    const aberta = DESP.abertas.includes(d.etapa);
    const data = d.etapa === DESP.paga ? d.pagoEm : d.etapa === DESP.agendada ? d.agendadaPara || d.vencimento : d.vencimento;
    if (!entra(data, aberta)) continue;
    itens.push({
      chave: `d${d.id}`, id: d.id, origem: 'despesa', tipo: 'saida', data, descricao: d.titulo || 'Despesa sem título', favorecido: d.favorecido,
      categoria: d.categoria || 'Outras', valor: d.etapa === DESP.paga ? pagoDe(d) : d.valor,
      situacao: d.etapa === DESP.paga ? 'pago' : d.etapa === DESP.cancelada ? 'cancelado' : d.etapa === DESP.agendada ? (data && data < hoje ? 'confirmar' : 'agendado') : d.vencimento < hoje ? 'atrasado' : 'aberto',
      recorrencia: RECORRENCIA[d.recorrencia] || '', grupo: d.categoria === CAT.folha || d.categoria === CAT.prolabore ? 'folha' : d.categoria === CAT.trafego ? 'leads' : d.categoria === CAT.aluguel ? 'aluguel' : '',
      vencimento: d.vencimento, competencia: d.competencia, origemTexto: d.origem, aberta, pagoEm: d.pagoEm,
    });
  }
  return itens.sort((x, y) => (x.data < y.data ? -1 : x.data > y.data ? 1 : x.tipo === y.tipo ? x.id - y.id : x.tipo === 'entrada' ? -1 : 1));
}

// ---------- leitura (ver LEITURA no topo) ----------
// Até TETO registros; um a mais lido só diz que a lista passou do teto (cortada), sem confundir com uma lista de TETO exatos.
async function lerAteOTeto(bx, funil, filtro, ordem) {
  const l = await bx.negocios(funil, filtro, { ...(ordem ? { ordem } : {}), max: TETO + 1 });
  return Object.assign(l.slice(0, TETO), { cortada: l.length > TETO });
}
// A janela: do começo do mais antigo dos períodos do comparativo e dos meses do gráfico até o fim do período. O mês dos
// lançamentos entra junto quando encosta nela; longe dela (DRE de um ano antigo), é lido à parte.
function janelasDe(f, atual) {
  const P = periodoDe(f.tipo, f.ref), fimGrafico = P.fimMes < atual ? P.fimMes : atual;
  const inicio = [periodoDe(f.tipo, f.ref, -2).de, `${somaMes(fimGrafico, -5)}-01`].sort()[0];
  const mes = { de: `${f.mes}-01`, ate: ultimoDia(f.mes) };
  const encosta = mes.de <= R.somaDias(P.ate, 1) && mes.ate >= R.somaDias(inicio, -1);
  const janelas = encosta ? [{ de: inicio < mes.de ? inicio : mes.de, ate: P.ate > mes.ate ? P.ate : mes.ate }] : [{ de: inicio, ate: P.ate }, mes];
  return { P, fimGrafico, mes, janelas };
}

async function carregar(ctx, P, mes, janelas) {
  const bx = ctx.bx, dx = (c) => bx.dx(c);
  const [origem, abertasF, abertasD] = await Promise.all([
    bx.lista('ORIGEM', LEAD_DE_TRAFEGO),
    Promise.all([...FAT.abertas, FAT.repasse].map((nome) => bx.etapa('Faturas', nome))),
    Promise.all(DESP.abertas.map((nome) => bx.etapa('Despesas', nome))),
  ]);
  const faixa = (campo, j) => ({ [`>=${dx(campo)}`]: j.de, [`<${dx(campo)}`]: R.somaDias(j.ate, 1) });
  // [funil, filtro, campo de data da ordem, o que o corte afeta]. Sem grupo, o corte é por data (pagamentos e repasses); na
  // janela à parte do mês dos lançamentos (segunda janela), ele só alcança os lançamentos.
  const grupoDa = (i) => (i > 0 ? 'mes' : undefined);
  const leituras = [
    ...janelas.map((j, i) => ['Faturas', faixa('PAGOEM', j), 'PAGOEM', grupoDa(i)]),
    // recebida com só o "Recebido em" preenchido (à mão no Bitrix24): o dia do recebimento conta (diaDoRecebimento)
    ...janelas.map((j, i) => ['Faturas', { [dx('PAGOEM')]: false, ...faixa('RECEBEM', j) }, 'RECEBEM', grupoDa(i)]),
    ...janelas.map((j, i) => ['Faturas', faixa('REPEM', j), 'REPEM', grupoDa(i)]),
    ...janelas.map((j, i) => ['Despesas', faixa('PAGOEM', j), 'PAGOEM', grupoDa(i)]),
    ['Faturas', faixa('VENCE', mes), 'VENCE', 'mes'], ['Despesas', faixa('VENCE', mes), 'VENCE', 'mes'],
    ['Faturas', { STAGE_ID: abertasF }, 'VENCE', 'abertos'], ['Despesas', { STAGE_ID: abertasD }, 'VENCE', 'abertos'],
  ];
  // Do mais recente para o mais antigo pela data que filtrou: no teto, o que fica de fora é o mais antigo.
  const ler = (funil, filtro, campo) => lerAteOTeto(bx, funil, filtro, campo ? { [dx(campo)]: 'DESC', ID: 'DESC' } : undefined);
  const fim = R.somaDias(P.ate, 1), lead = (extra) => ler('Trabalhista', { [dx('ORIGEM')]: origem, ...extra });
  // Tudo de uma vez (D.juntos: um batch só): as listas, a sonda de "CRM vazio" (um registro por funil, só o ID; só conta quando
  // as listas voltam vazias, mas sai junto em vez de numa rodada a mais) e os usuários do contexto, que não dependem delas.
  const sonda = (funil) => bx.negocios(funil, {}, { max: 1, quieto: true, select: ['ID'] });
  const [criados, assinados, sondas, , ...lidas] = await Promise.all([
    lead({ '>=DATE_CREATE': P.de, '<DATE_CREATE': fim }),
    lead({ [`>=${dx('CONTASSEM')}`]: P.de, [`<${dx('CONTASSEM')}`]: fim }),
    Promise.all([sonda('Faturas'), sonda('Despesas')]),
    bx.usuarios(),
    ...leituras.map(([funil, filtro, campo]) => ler(funil, filtro, campo)),
  ]);
  const corte = { ate: '', mes: false, abertos: false, leads: criados.cortada || assinados.cortada };
  leituras.forEach(([, , campo, grupo], i) => {
    const l = lidas[i];
    if (!l.cortada) return;
    if (grupo) { corte[grupo] = true; return; }
    const dia = D.dia(l[l.length - 1][dx(campo)]);
    if (dia > corte.ate) corte.ate = dia;
  });
  const juntar = (funil) => {
    const porId = new Map();
    leituras.forEach(([f], i) => { if (f === funil) for (const d of lidas[i]) porId.set(Number(d.ID), d); });
    return [...porId.values()];
  };
  const faturas = juntar('Faturas'), despesas = juntar('Despesas');
  // Nada na janela nem em aberto: só uma sonda de um registro por funil diz se o CRM está vazio ou se o período é que não tem nada.
  const vazio = !faturas.length && !despesas.length && sondas.every((l) => !l.length);
  const c = await D.contexto(ctx, [...faturas, ...despesas]);
  const campanha = (d) => String(d[dx('CAMPANHA')] || '').trim();
  return {
    faturas: faturas.map((d) => D.fatura(c, d)), despesas: despesas.map((d) => D.despesa(c, d)), vazio,
    leads: { criados: criados.map((d) => ({ campanha: campanha(d) })), assinados: assinados.map((d) => ({ campanha: campanha(d) })) },
    corte: corte.ate || corte.mes || corte.abertos || corte.leads ? corte : null,
  };
}

function filtrosDe(ctx, q) {
  const atual = ctx.hoje().slice(0, 7);
  const tipo = vazio(q.get('periodo')) ? 'mes' : umDe(q.get('periodo'), PERIODOS, 'Período');
  const ref = mesDe(q.get('ref'), 'Mês de referência', somaMes(atual, -1));
  if (ref > atual) throw new Erro(400, 'Mês de referência: ainda não chegou.');
  const mes = mesDe(q.get('mes'), 'Mês dos lançamentos', atual);
  if (mes > somaMes(atual, 12)) throw new Erro(400, 'Mês dos lançamentos: no máximo doze meses à frente.');
  return { tipo, ref, mes };
}

async function montarPainel(ctx, f) {
  const hoje = ctx.hoje(), atual = hoje.slice(0, 7), p = parametros(ctx);
  const { P, fimGrafico, mes, janelas } = janelasDe(f, atual);
  const dados = await D.juntos(ctx, () => carregar(ctx, P, mes, janelas));
  const a = apurar(dados, P.de, P.ate, p);
  const anteriores = [1, 2].map((k) => { const x = periodoDe(f.tipo, f.ref, -k); return { ...x, a: apurar(dados, x.de, x.ate, p) }; });
  const ant = anteriores[0];
  const meses = Array.from({ length: 6 }, (_, i) => somaMes(fimGrafico, i - 5)).map((m) => {
    const x = apurar(dados, `${m}-01`, ultimoDia(m), p);
    return { mes: m, entradas: x.receitaBruta, saidas: centavos(x.deducoes + x.totalDespesas), resultado: x.resultado };
  });
  const itens = lancamentos(dados, f.mes, hoje, p);
  // Quais despesas pagas têm comprovante guardado (tabela anexos): só as do mês, para não ler a tabela inteira.
  const pagas = itens.filter((i) => i.origem === 'despesa' && i.situacao === 'pago').map((i) => i.id), comComprovante = new Set();
  for (let i = 0; i < pagas.length; i += 400) {
    const lote = pagas.slice(i, i + 400);
    for (const l of ctx.db.all(`SELECT DISTINCT negocio_id FROM anexos WHERE tipo = 'comprovante_despesa' AND negocio_id IN (${lote.map(() => '?').join(', ')})`, ...lote)) comComprovante.add(Number(l.negocio_id));
  }
  for (const i of itens) if (i.origem === 'despesa') i.comprovante = comComprovante.has(i.id);
  const aRepassar = centavos(dados.faturas.filter((x) => x.tipo === ACORDO && x.etapa === FAT.repasse).reduce((s, x) => s + pagoDe(x) - x.honorarios, 0));
  const podeRecorrentes = f.mes === atual || f.mes === somaMes(atual, 1);
  return {
    hoje, periodo: f.tipo, ref: f.ref, rotulo: P.rotulo, curto: P.curto, de: P.de, ate: P.ate, emCurso: P.ate >= hoje && P.de <= hoje,
    anterior: { rotulo: ant.rotulo, curto: ant.curto },
    refs: Array.from({ length: 24 }, (_, i) => somaMes(atual, -i)),
    parametros: { aliquota: p.aliquota, remAdvogada: p.remAdvogada, remComercial: p.remComercial, repasseDias: p.repasseDias },
    vazio: dados.vazio,
    // periodo: o corte alcança o próprio período da DRE (não só o gráfico e o comparativo).
    corte: dados.corte && { ...dados.corte, teto: TETO, periodo: !!dados.corte.ate && dados.corte.ate >= P.de },
    indicadores: {
      receitaBruta: { valor: a.receitaBruta, variacao: ant.a.receitaBruta > 0 ? Math.round(((a.receitaBruta - ant.a.receitaBruta) / ant.a.receitaBruta) * 100) : null },
      deducoes: { valor: a.deducoes, semAliquota: p.aliquota === null },
      despesas: { valor: a.totalDespesas },
      resultado: { valor: a.resultado, margem: a.margem },
      saldo: null,
    },
    dre: { movimento: a.movimento, linhas: linhasDaDre(a, p, f.tipo), quitacoes: a.quitacoes },
    meses,
    cada100: cadaCem(a),
    trafego: trafego(dados, dados.leads, P.de, P.ate),
    terceiros: { ...a.terceiros, aRepassar },
    comparativo: [...anteriores.reverse(), { ...P, a, atual: true }].map((x) => ({ rotulo: f.tipo === 'mes' && x.ano !== P.ano ? `${x.curto}/${x.ano}` : x.curto, receita: x.a.receitaBruta, resultado: x.a.resultado, atual: !!x.atual })),
    lancamentos: {
      mes: f.mes, corrente: f.mes === atual, meses: Array.from({ length: 14 }, (_, i) => somaMes(atual, 1 - i)), itens,
      categorias: CATEGORIAS,
    },
    recorrentes: { pode: podeRecorrentes, mes: f.mes },
  };
}

// ---------- despesas recorrentes do mês ----------
// "novembro de 2026" → "dezembro de 2026" (e "dezembro de 2026" → "janeiro de 2027") no título e na origem da despesa gerada.
const NOME_MES = /\b(janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(\s+de\s+(\d{4}))?/gi;
function avancarMes(texto) {
  return String(texto || '').replace(NOME_MES, (todo, nome, comAno, ano) => {
    const i = MESES.indexOf(nome.toLowerCase()), prox = MESES[(i + 1) % 12];
    const escrito = nome[0] === nome[0].toUpperCase() ? maiuscula(prox) : prox;
    return comAno ? `${escrito} de ${i === 11 ? Number(ano) + 1 : ano}` : escrito;
  });
}
// A mesma despesa em meses diferentes: título sem o nome do mês e o ano, categoria e favorecido.
const chaveDaDespesa = (d) => [normal(String(d.titulo || '').replace(NOME_MES, ' ').replace(/\b20\d{2}\b/g, ' ')), d.categoria, normal(d.favorecido)].join('|');
const mesDaDespesa = (d) => (/^\d{4}-\d{2}$/.test(d.competencia || '') ? d.competencia : (d.vencimento || '').slice(0, 7));

function propostaDeRecorrentes(despesas, alvo) {
  const anterior = somaMes(alvo, -1), vivas = despesas.filter((d) => d.etapa !== DESP.cancelada);
  const existentes = new Map();
  for (const d of vivas) if (mesDaDespesa(d) === alvo) { const k = chaveDaDespesa(d); existentes.set(k, (existentes.get(k) || 0) + 1); }
  // Sem valor ou sem título que o domínio aceite, a despesa não tem como ser repetida: fica de fora da prévia.
  const fontes = vivas.filter((d) => mesDaDespesa(d) === anterior && d.recorrencia === 'Mensal' && d.valor > 0 && String(d.titulo || '').trim().length >= 3)
    .sort((x, y) => (x.vencimento < y.vencimento ? -1 : x.vencimento > y.vencimento ? 1 : x.id - y.id));
  const fimAlvo = ultimoDia(alvo);
  return fontes.map((d) => {
    const k = chaveDaDespesa(d), ja = (existentes.get(k) || 0) > 0;
    if (ja) existentes.set(k, existentes.get(k) - 1);
    const dia = (d.vencimento || `${anterior}-01`).slice(8, 10), vence = `${alvo}-${dia}` > fimAlvo ? fimAlvo : `${alvo}-${dia}`;
    return {
      id: d.id, titulo: avancarMes(d.titulo).slice(0, 200), valor: d.valor, vence, categoria: CATEGORIAS.includes(d.categoria) ? d.categoria : 'Outras', favorecido: d.favorecido,
      origem: avancarMes(d.origem).slice(0, 120), conferir: VARIAVEIS.includes(d.categoria), jaLancada: ja,
    };
  });
}
function mesDasRecorrentes(ctx, v) {
  const atual = ctx.hoje().slice(0, 7), mes = mesDe(v, 'Mês', atual);
  if (mes !== atual && mes !== somaMes(atual, 1)) throw new Erro(400, 'Mês: gere as recorrentes do mês corrente ou do próximo.');
  return mes;
}
// Só as despesas dos dois meses que a prévia compara (competência ou vencimento no mês anterior e no mês das recorrentes).
// cortado: uma das leituras bateu no teto — sem ver todas as do mês, a prévia não garante que nada sai repetido.
async function despesasDasRecorrentes(ctx, mes) {
  const bx = ctx.bx, anterior = somaMes(mes, -1);
  const [porCompetencia, porVencimento, c] = await Promise.all([
    lerAteOTeto(bx, 'Despesas', { [`=${bx.dx('COMPET')}`]: [anterior, mes] }),
    lerAteOTeto(bx, 'Despesas', { [`>=${bx.dx('VENCE')}`]: `${anterior}-01`, [`<${bx.dx('VENCE')}`]: R.somaDias(ultimoDia(mes), 1) }),
    D.contexto(ctx, []),
  ]);
  const porId = new Map([...porCompetencia, ...porVencimento].map((d) => [Number(d.ID), d]));
  return { despesas: [...porId.values()].map((d) => D.despesa(c, d)), cortado: porCompetencia.cortada || porVencimento.cortada };
}

// ---------- PDF da DRE (texto simples, fontes padrão do PDF, sem biblioteca) ----------
// Helvetica com WinAnsiEncoding: os acentos do português cabem; o que não cabe vira "?". "−" vira hífen.
const WIN = { '€': 0x80, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '−': 0x2d, ' ': 0x20 };
function textoPdf(s) {
  let saida = '';
  for (const ch of String(s)) {
    let c = Object.hasOwn(WIN, ch) ? WIN[ch] : ch.codePointAt(0);
    if (c > 0xff || c < 0x20 || (c >= 0x7f && c < 0xa0 && !Object.values(WIN).includes(c))) c = 0x3f;
    saida += c === 0x28 || c === 0x29 || c === 0x5c ? `\\${String.fromCharCode(c)}` : c < 0x80 ? String.fromCharCode(c) : `\\${c.toString(8).padStart(3, '0')}`;
  }
  return saida;
}
// Largura (Helvetica, milésimos do corpo) só do que aparece nos números alinhados à direita.
const LARGURA = { ' ': 278, ',': 278, '.': 278, '-': 333, '−': 333, '%': 889, R: 722, $: 556, '—': 1000 };
const largura = (s, corpo) => [...String(s)].reduce((a, ch) => a + (LARGURA[ch] || 556), 0) * corpo / 1000;
const dinheiroPdf = (v) => (v === null ? '—' : `${v < 0 ? '- ' : ''}${reais(Math.abs(v))}`);
const pctPdf = (v) => (v === null ? '—' : `${v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);

function pdfDaDre(painel, quem, agora) {
  const paginas = [];
  let ops = [], y = 0;
  const nova = () => { if (ops.length) paginas.push(ops.join('\n')); ops = []; y = 790; };
  const escreve = (x, texto, { corpo = 10, negrito = false, cor = '0 0 0', direita = false } = {}) => {
    const px = direita ? x - largura(texto, corpo) : x;
    ops.push(`BT /${negrito ? 'F2' : 'F1'} ${corpo} Tf ${cor} rg ${px.toFixed(2)} ${y.toFixed(2)} Td (${textoPdf(texto)}) Tj ET`);
  };
  const fio = () => ops.push(`0.85 0.87 0.9 RG 0.5 w 50 ${(y - 5).toFixed(2)} m 545 ${(y - 5).toFixed(2)} l S`);
  const desce = (n) => { y -= n; if (y < 60) nova(); };
  nova();
  escreve(50, 'DEXSATA · Receitas e despesas', { corpo: 9, cor: '0.35 0.4 0.5' }); desce(20);
  escreve(50, `DRE gerencial · ${painel.rotulo}`, { corpo: 16, negrito: true }); desce(16);
  escreve(50, `Regime de caixa (pela data do pagamento)${painel.emCurso ? ` · até ${painel.hoje.split('-').reverse().join('/')}` : ''} · gerado em ${agora} por ${quem}`, { corpo: 8.5, cor: '0.35 0.4 0.5' }); desce(24);
  escreve(50, 'Conta', { corpo: 9, negrito: true, cor: '0.35 0.4 0.5' }); escreve(440, 'Valor', { corpo: 9, negrito: true, cor: '0.35 0.4 0.5', direita: true }); escreve(545, '% da receita', { corpo: 9, negrito: true, cor: '0.35 0.4 0.5', direita: true }); fio(); desce(18);
  for (const l of painel.dre.linhas) {
    if (l.secao) { desce(4); escreve(50, l.secao, { corpo: 10, negrito: true, cor: l.saida ? '0.6 0.1 0.1' : '0.11 0.27 0.69' }); fio(); desce(17); continue; }
    const cor = l.resultado ? (l.valor < 0 ? '0.6 0.1 0.1' : '0.05 0.45 0.2') : '0 0 0';
    escreve(58, l.conta, { negrito: !!l.forte, cor });
    escreve(440, dinheiroPdf(l.valor), { negrito: !!l.forte, cor, direita: true });
    escreve(545, pctPdf(l.pct), { negrito: !!l.forte, cor, direita: true });
    fio(); desce(16);
  }
  desce(10);
  const i = painel.indicadores;
  for (const [rotulo, valor] of [['Receita bruta', reais(i.receitaBruta.valor)], ['Remunerações, impostos e taxas', dinheiroPdf(negativo(i.deducoes.valor))], ['Despesas operacionais', dinheiroPdf(negativo(i.despesas.valor))],
    [`Resultado do ${NOME_DO_PERIODO[painel.periodo]}`, `${dinheiroPdf(i.resultado.valor)}${i.resultado.margem === null ? '' : ` · margem de ${pctPdf(i.resultado.margem)}`}`]]) {
    escreve(50, rotulo, { corpo: 9.5 }); escreve(545, valor, { corpo: 9.5, negrito: true, direita: true }); desce(14);
  }
  desce(8);
  for (const nota of [
    'Entradas e saídas pela data do pagamento. Parcela de acordo entra só pelos honorários: o resto é do cliente (conta de terceiros).',
    'Remunerações e impostos são calculados pelos percentuais de Parâmetros; os pagamentos dessas categorias não entram de novo.',
  ]) { escreve(50, nota, { corpo: 7.5, cor: '0.35 0.4 0.5' }); desce(11); }
  paginas.push(ops.join('\n'));
  // Objetos: 1 catálogo, 2 páginas, 3 e 4 fontes; depois página e conteúdo, aos pares.
  const objetos = [];
  const kids = paginas.map((_, k) => `${5 + k * 2} 0 R`).join(' ');
  objetos.push('<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${kids}] /Count ${paginas.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  paginas.forEach((conteudo, k) => {
    objetos.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + k * 2} 0 R >>`);
    objetos.push(`<< /Length ${Buffer.byteLength(conteudo, 'latin1')} >>\nstream\n${conteudo}\nendstream`);
  });
  let corpo = '%PDF-1.4\n';
  const posicoes = objetos.map((o, k) => { const at = Buffer.byteLength(corpo, 'latin1'); corpo += `${k + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = Buffer.byteLength(corpo, 'latin1');
  corpo += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${posicoes.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`;
  corpo += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(corpo, 'latin1');
}

module.exports = (app) => {
  // A tela inteira numa chamada só.
  app.get('/api/dre/painel', { modulo: 'dre' }, async (ctx) => montarPainel(ctx, filtrosDe(ctx, ctx.q)));

  // "Exportar DRE (PDF)": a mesma DRE da tela, em PDF. Só lê.
  app.get('/api/dre/pdf', { modulo: 'dre' }, async (ctx) => {
    const f = filtrosDe(ctx, ctx.q), painel = await montarPainel(ctx, f);
    const agora = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(ctx.agora())).replace(',', ' às');
    return { arquivo: { nome: `DRE ${periodoDe(f.tipo, f.ref).arquivo}.pdf`, tipo: 'application/pdf', bytes: pdfDaDre(painel, ctx.u.nome || 'CRM', agora) } };
  });

  // Comprovante de pagamento de uma despesa (guardado no Drive por D.despesas.pagar).
  app.get('/api/dre/comprovante', { modulo: 'dre' }, async (ctx) => {
    const a = await D.anexos.baixar(ctx, 'comprovante_despesa', idDe(ctx.q.get('id'), 'Despesa'));
    return { arquivo: { nome: a.nome, tipo: 'application/pdf', bytes: a.bytes } };
  });

  // "+ Lançar despesa ou receita". Receita avulsa = fatura sem tipo ("Outras receitas").
  app.post('/api/dre/lancar', { modulo: 'dre', acao: 'total' }, async (ctx) => {
    const b = ctx.corpo, tipo = umDe(b.tipo, ['despesa', 'receita'], 'Tipo de lançamento');
    const comum = { titulo: b.titulo, valor: D.reais(b.valor, 'Valor'), vence: dataDe(b.vence, 'Vencimento'), competencia: vazio(b.competencia) ? '' : mesDe(b.competencia, 'Competência') };
    if (tipo === 'receita') return { ok: true, tipo, id: await D.faturas.criar(ctx, { ...comum, tipo: '' }) };
    const id = await D.despesas.criar(ctx, {
      ...comum, categoria: b.categoria, recorrencia: vazio(b.recorrencia) ? 'Não repete' : b.recorrencia,
      favorecido: D.texto(b.favorecido, 'Favorecido', { max: 160, linha: true }), origem: D.texto(b.origem, 'Origem', { max: 120, linha: true }),
    });
    return { ok: true, tipo, id };
  });

  app.post('/api/dre/pagar', { modulo: 'dre', acao: 'total', corpoMax: 14_500_000 }, async (ctx) => {
    const b = ctx.corpo, id = idDe(b.id, 'Despesa');
    const etapa = await D.despesas.pagar(ctx, id, { pagoEm: dataDe(b.pagoEm, 'Pago em', true), valorPago: D.reais(b.valorPago, 'Valor pago', true) ?? undefined, comprovante: comprovanteDe(b.comprovante) });
    return { ok: true, etapa };
  });
  app.post('/api/dre/agendar', { modulo: 'dre', acao: 'total' }, async (ctx) => ({ ok: true, etapa: await D.despesas.agendar(ctx, idDe(ctx.corpo.id, 'Despesa'), { para: dataDe(ctx.corpo.para, 'Agendar para') }) }));
  app.post('/api/dre/cancelar', { modulo: 'dre', acao: 'total' }, async (ctx) => ({ ok: true, etapa: await D.despesas.cancelar(ctx, idDe(ctx.corpo.id, 'Despesa'), { motivo: ctx.corpo.motivo }) }));

  // Pagamento registrado por engano: a despesa volta a "A pagar" ou "Atrasada".
  app.post('/api/dre/desfazer-pagamento', { modulo: 'dre', acao: 'total' }, async (ctx) => ({ ok: true, etapa: await D.despesas.desfazerPagamento(ctx, idDe(ctx.corpo.id, 'Despesa'), { motivo: ctx.corpo.motivo }) }));

  // Receber uma receita avulsa. As faturas das parceiras e as parcelas de acordo se recebem nas telas delas.
  app.post('/api/dre/receber', { modulo: 'dre', acao: 'total' }, async (ctx) => {
    const b = ctx.corpo, id = idDe(b.id, 'Receita'), pagoEm = dataDe(b.pagoEm, 'Recebido em', true), valorPago = D.reais(b.valorPago, 'Valor recebido', true);
    const d = await ctx.bx.negocio(id, 'Faturas');
    if (await ctx.bx.nomeLista('FATTIPO', d[ctx.bx.dx('FATTIPO')])) throw new Erro(409, 'Esta fatura é de parceira ou de acordo: registre o recebimento em Faturas e cobrança ou em Acordos e repasses.');
    return { ok: true, etapa: await D.faturas.receber(ctx, id, { pagoEm, ...(valorPago === null ? {} : { valorPago }), restante: b.restante, venceRestante: b.venceRestante, motivo: b.motivo }) };
  });

  // Prévia das despesas recorrentes ("Mensal") do mês anterior que ainda não foram lançadas no mês. Só lê.
  app.get('/api/dre/recorrentes', { modulo: 'dre' }, async (ctx) => {
    const mes = mesDasRecorrentes(ctx, ctx.q.get('mes')), { despesas, cortado } = await despesasDasRecorrentes(ctx, mes);
    return { mes, anterior: somaMes(mes, -1), itens: cortado ? [] : propostaDeRecorrentes(despesas, mes), cortado };
  });
  // Cria as escolhidas, sem duplicar: a prévia é refeita aqui, e o que já foi lançado no mês não sai de novo.
  app.post('/api/dre/recorrentes', { modulo: 'dre', acao: 'total' }, async (ctx) => {
    const mes = mesDasRecorrentes(ctx, ctx.corpo.mes), ids = ctx.corpo.ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_IDS) throw new Erro(400, 'Escolha as despesas que quer gerar.');
    const pedidas = new Set(ids.map((v) => idDe(v, 'Despesa')));
    return umPorVez(`recorrentes:${mes}`, async () => {
      const { despesas, cortado } = await despesasDasRecorrentes(ctx, mes);
      if (cortado) throw new Erro(409, 'Há despesas demais nestes dois meses para conferir as que já foram lançadas: lance as recorrentes uma a uma, em "+ Lançar despesa ou receita".');
      const criar = propostaDeRecorrentes(despesas, mes).filter((x) => pedidas.has(x.id) && !x.jaLancada);
      const criadas = [];
      try {
        for (const x of criar) {
          criadas.push(await D.despesas.criar(ctx, { titulo: x.titulo, valor: x.valor, vence: x.vence, categoria: x.categoria, favorecido: x.favorecido, recorrencia: 'Mensal', competencia: mes, origem: x.origem }));
        }
      } catch (e) {
        if (!criadas.length) throw e;
        // Parou no meio: as que já foram criadas ficam (e não se repetem na próxima prévia) — a pessoa precisa saber disso.
        const motivo = e && e.status ? ` (${String(e.message || '').replace(/\.$/, '')})` : '';
        throw new Erro(e && e.status ? e.status : 502, `${criadas.length} de ${criar.length} despesas foram geradas antes da falha${motivo}. Abra a prévia de novo para gerar as que faltam: as já geradas não se repetem.`);
      }
      return { ok: true, mes, criadas, puladas: pedidas.size - criadas.length };
    });
  });
};

// Para os testes conferirem as regras sem passar pelo HTTP.
module.exports.regras = { apurar, periodoDe, janelasDe, avancarMes, chaveDaDespesa, propostaDeRecorrentes, textoPdf, TETO };
