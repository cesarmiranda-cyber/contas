'use strict';
// CRM DEXSATA — módulo "executiva": #executiva (Visão executiva, página 21 do PDF). Contrato: crm/ARQUITETURA.md.
// Só a diretoria entra e nada aqui grava: uma rota GET que lê os funis Indicações, Trabalhista, Faturas e Despesas inteiros
// (uma leitura por funil, em paralelo — nunca uma por negócio), as parceiras e o índice de produtividade, e devolve a tela pronta.
//
// DE ONDE SAI CADA NÚMERO (hoje = dia de Brasília; "mês" = o período escolhido, por padrão o mês corrente)
//   Receita de uma fatura .. pacote, orçamento e outras receitas pelo valor; parcela de acordo só pelos honorários (o resto é do cliente). Cancelada não conta.
//   Faturado no mês ........ receita das faturas com competência no mês (sem competência, o mês do vencimento); variação contra o mês anterior.
//   Recebido ............... do faturado no mês, o que já foi pago (o valor pago; na parcela de acordo, os honorários); % sobre o faturado.
//   Inadimplência .......... faturas de pacote, orçamento e outras receitas vencidas hoje (D.faturas.situacao) e quantas parceiras devem. Parcela de acordo vencida é conta de terceiros: fica em #acordos.
//   Resultado do mês ....... faturado − despesas com competência no mês (pagas ou a pagar; canceladas não); margem = resultado ÷ faturado.
//   Faturamento por linha .. regime de caixa: o recebido em cada um dos 6 meses, pela data do pagamento (sem ela, a do recebimento), por tipo de fatura (sem tipo = outras receitas).
//   Provisão 30 dias ....... entradas: receita das faturas em aberto que vencem de hoje a hoje + 30 (as já vencidas ficam na inadimplência);
//                            saídas: despesas em aberto com pagamento previsto até hoje + 30 (data agendada ou vencimento; as atrasadas entram); saldo = entradas − saídas.
//   Empresas parceiras ..... casos do funil Indicações de cada parceira, no mês em que foram recebidos (data de envio; sem ela, a de criação — rascunho,
//                            captado sem confirmação e cancelado sem envio não contam). Total = indicações ainda sem o SIM do cliente + com anuência (SIM)
//                            + defesas da empresa. Variação = total do mês contra o mês anterior inteiro. Faturado = receita das faturas da parceira na
//                            competência; em aberto = faturas dela vencidas hoje. Taxa de aprovação = aceitas pelo advogado ÷ (aceitas + reprovadas).
//   Alertas comerciais ..... um por parceira: queda (QUEDA_PCT ou mais abaixo do mês anterior; com o mês em curso, só se ela também está atrás do ritmo
//                            dele: anterior × dias corridos ÷ dias do mês), fatura vencida, termos de conformidade vencidos, vencendo em TERMOS_AVISO dias
//                            ou ainda sem aceite de quem já indica ou é faturada, e parceira nova (primeiras indicações no mês).
//   Concentração ........... participação de cada parceira no faturado das parceiras no mês; alerta quando a maior passa de LIMITE_CONCENTRACAO.
//   Produtividade .......... D.tempo.indice (30 dias úteis). "Hoje": prazos com data interna hoje, quantos deles já cumpridos, e os atrasados (soma da coluna).
//   Funil das indicações ... o que aconteceu no mês em cada passo: recebidas, SIM do cliente (ANUEM), aceite do advogado (ACEITEEM) e protocolo (PROTEM); % sobre as recebidas.
//   Tese trabalhista ....... leads criados no mês (os de origem "Lead de tráfego" à parte), contratos assinados no mês (CONTASSEM), custo por contrato =
//                            despesas de tráfego pago da competência ÷ contratos,
//                            ações protocoladas no mês, processos ativos e parcelas de acordo em aberto que vencem até hoje + 90 dias (valor cheio e honorários).
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');
const D = require('../dominio');
const { Erro } = D;

const MESES = 6, PERIODOS = 12;                 // colunas do gráfico e meses que o seletor de período oferece
const PROVISAO_DIAS = 30, ACORDOS_DIAS = 90;
const QUEDA_PCT = 30, TERMOS_AVISO = 30;
// O layout não traz o limite e não há parâmetro do escritório para ele: fica fixo aqui e a tela mostra o número.
const LIMITE_CONCENTRACAO = 40;
const ACORDO = 'Parcela de acordo';
const LINHAS = [['pacote', 'Pacote mensal'], ['honorarios', 'Honorários trabalhistas'], ['orcamento', 'Orçamentos e defesas'], ['outras', 'Outras receitas']];
const LINHA_DO_TIPO = { 'Pacote mensal': 'pacote', 'Orçamento': 'orcamento', [ACORDO]: 'honorarios' };
// Os grupos da página 21; o que não está em nenhum cai no último.
const SAIDAS = [
  ['folha', 'Folha e pró-labore', ['Folha e encargos', 'Pró-labore']],
  ['remuneracoes', 'Remunerações trabalhistas', ['Remuneração sobre honorários']],
  ['impostos', 'Impostos e taxas', ['Impostos e taxas']],
  ['trafego', 'Tráfego pago', ['Tráfego pago']],
  ['aluguel', 'Aluguel', ['Aluguel e condomínio']],
  ['outros', 'Sistemas, contabilidade e outros', []],
];
const DESPESA_ABERTA = ['A pagar', 'Agendada', 'Atrasada'];
// Sem data de envio, nestas etapas o caso ainda não é um pedido da parceira (ou foi desfeito antes de ser).
const NAO_RECEBIDA = ['Rascunho', 'Captado · novo', 'Não reconheço', 'Arquivado', 'Cancelada'];
const PROCESSO_ATIVO = 'Protocolada · processo ativo', LEAD_DE_TRAFEGO = 'Lead de tráfego';

// ---------- contas ----------
const centavos = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const pct = (parte, todo, casas = 0) => (todo > 0 ? Math.round((parte / todo) * 100 * 10 ** casas) / 10 ** casas : null);
const variacao = (agora, antes) => (antes > 0 ? Math.round(((agora - antes) / antes) * 100) : null);
const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86400000);
function somaMes(mes, n) {
  const t = Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 1 + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
const diasNoMes = (mes) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
// O dia de Brasília de um instante. Guardado por hora cheia: os funis inteiros passam por aqui várias vezes.
function leitorDeDias() {
  const visto = new Map();
  return (iso) => {
    if (!iso) return '';
    const chave = iso.slice(0, 13);
    if (!visto.has(chave)) { const t = Date.parse(iso); visto.set(chave, Number.isNaN(t) ? '' : R.hojeBR(new Date(t))); }
    return visto.get(chave);
  };
}

// ---------- entrada do navegador ----------
function mesPedido(v, mesAtual) {
  if (v === null || v === undefined || v === '') return mesAtual;
  if (typeof v !== 'string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(v)) throw new Erro(400, 'Período: mês inválido.');
  if (v > mesAtual) throw new Erro(400, 'Período: esse mês ainda não começou.');
  if (v < somaMes(mesAtual, 1 - PERIODOS)) throw new Erro(400, `Período: escolha um dos últimos ${PERIODOS} meses.`);
  return v;
}

// ---------- o que conta em cada registro ----------
const receita = (f) => (f.tipo === ACORDO ? f.honorarios : f.valor);
const entrou = (f) => (f.tipo === ACORDO ? f.honorarios : f.valorPago || f.valor);
const saiu = (d) => d.valorPago || d.valor;
const competencia = (x, diaDe) => (/^\d{4}-\d{2}$/.test(x.competencia) ? x.competencia : (x.vence || diaDe(x.criadoEm)).slice(0, 7));

function termosDe(e, hoje) {
  if (!e.termosVenc) return { situacao: e.termosEm ? 'em_dia' : 'sem_aceite', venceEm: '', dias: null };
  const dias = diasEntre(hoje, e.termosVenc);
  return { situacao: dias < 0 ? 'vencidos' : dias <= TERMOS_AVISO ? 'vencendo' : 'em_dia', venceEm: e.termosVenc, dias: Math.abs(dias) };
}
// Meses seguidos, terminando no último da série, em que as indicações ficaram abaixo do mês anterior.
function quedasSeguidas(serie) {
  let n = 0;
  for (let i = serie.length - 1; i > 0 && serie[i] < serie[i - 1]; i--) n++;
  return n;
}

// ---------- o painel (contas puras sobre os registros já mapeados) ----------
function calcular({ hoje, mes, aviso, empresas, casos, leads, faturas, despesas, diaDe }) {
  const mesAtual = hoje.slice(0, 7), emCurso = mes === mesAtual, mesAnterior = somaMes(mes, -1);
  const meses = Array.from({ length: MESES }, (_, i) => somaMes(mes, i + 1 - MESES));
  const ate30 = R.somaDias(hoje, PROVISAO_DIAS), ate90 = R.somaDias(hoje, ACORDOS_DIAS);
  const mesDe = (iso) => diaDe(iso).slice(0, 7);

  const parceiras = new Map(empresas.map((e) => [Number(e.id), {
    id: Number(e.id), nome: e.nome, codigo: e.codigo, sitPortal: e.sitPortal, indicacoes: 0, comAnuencia: 0, defesas: 0, total: 0, anterior: 0,
    variacao: null, nova: false, serie: meses.map(() => 0), totalGeral: 0, antes: 0, ativos: 0, aceitas: 0, reprovadas: 0, taxaAprovacao: null,
    faturado: 0, recebido: 0, emAberto: 0, vencidas: 0, vencidaDesde: '', participacao: null, termos: termosDe(e, hoje),
  }]));

  // ----- funil Indicações -----
  const funil = { recebidas: 0, anuencia: 0, aceitas: 0, protocoladas: 0 };
  let semParceira = 0;
  for (const k of casos) {
    if (k.anuencia.resposta === 'SIM' && mesDe(k.anuencia.em) === mes) funil.anuencia++;
    if (mesDe(k.aceiteEm) === mes) funil.aceitas++;
    if (mesDe(k.protocoladoEm) === mes) funil.protocoladas++;
    const m = (diaDe(k.enviadoEm) || (NAO_RECEBIDA.includes(k.etapa) ? '' : diaDe(k.criadoEm))).slice(0, 7);
    if (!m) continue;
    if (m === mes) funil.recebidas++;
    const p = parceiras.get(k.empresaId);
    if (!p) { if (m === mes) semParceira++; continue; }
    p.totalGeral++;
    if (k.etapaTipo === 'A') p.ativos++;
    if (k.aceiteEm || k.protocoladoEm) p.aceitas++; else if (k.etapa === 'Reprovada') p.reprovadas++;
    const i = meses.indexOf(m);
    if (i >= 0) p.serie[i]++;
    if (m < mes) p.antes++;
    if (m === mesAnterior) p.anterior++;
    if (m === mes) { p.total++; if (k.defesa) p.defesas++; else if (k.anuencia.resposta === 'SIM') p.comAnuencia++; else p.indicacoes++; }
  }

  // ----- funil Trabalhista -----
  const trab = { leads: 0, leadsTrafego: 0, contratos: 0, protocoladas: 0, ativos: 0 };
  for (const k of leads) {
    if (mesDe(k.criadoEm) === mes) { trab.leads++; if (k.origem === LEAD_DE_TRAFEGO) trab.leadsTrafego++; }
    if (mesDe(k.trab.contratoAssinadoEm) === mes) trab.contratos++;
    if (mesDe(k.protocoladoEm) === mes) trab.protocoladas++;
    if (k.etapa === PROCESSO_ATIVO) trab.ativos++;
  }

  // ----- funil Faturas -----
  const linhas = Object.fromEntries(LINHAS.map(([id]) => [id, meses.map(() => 0)]));
  const inad = { valor: 0, faturas: 0, empresas: new Set(), desde: '' }, acordos = { valor: 0, honorarios: 0, parcelas: 0 };
  let faturado = 0, faturadoAntes = 0, recebido = 0, entradas = 0, entradasN = 0;
  for (const f of faturas) {
    const sit = D.faturas.situacao(f, hoje, aviso);
    if (sit === 'cancelada') continue;
    const comp = competencia(f, diaDe), r = receita(f), p = f.tipo === ACORDO ? null : parceiras.get(f.empresaId);
    if (comp === mes) { faturado += r; if (p) p.faturado += r; }
    if (comp === mesAnterior) faturadoAntes += r;
    if (sit === 'paga' || sit === 'aguardando_repasse') {
      // parcela de acordo lançada à mão no Bitrix24 pode ter só a data do recebimento
      const i = meses.indexOf((f.pagoEm || f.recebidoEm).slice(0, 7));
      if (i >= 0) linhas[LINHA_DO_TIPO[f.tipo] || 'outras'][i] += entrou(f);
      if (comp === mes) { recebido += entrou(f); if (p) p.recebido += entrou(f); }
      continue;
    }
    if (f.tipo === ACORDO) {
      if (f.vence && f.vence <= ate90) { acordos.valor += f.valor; acordos.honorarios += f.honorarios; acordos.parcelas++; }
    } else if (sit === 'vencida') {
      inad.valor += f.valor; inad.faturas++;
      if (!inad.desde || f.vence < inad.desde) inad.desde = f.vence;
      if (p) { inad.empresas.add(p.id); p.emAberto += f.valor; p.vencidas++; if (!p.vencidaDesde || f.vence < p.vencidaDesde) p.vencidaDesde = f.vence; }
    }
    if (sit !== 'vencida' && f.vence >= hoje && f.vence <= ate30) { entradas += r; entradasN++; }
  }

  // ----- funil Despesas -----
  const grupos = Object.fromEntries(SAIDAS.map(([id]) => [id, 0]));
  const grupoDa = (categoria) => (SAIDAS.find(([, , categorias]) => categorias.includes(categoria)) || SAIDAS[SAIDAS.length - 1])[0];
  let doMes = 0, trafego = 0, saidas = 0, saidasN = 0, atrasadas = 0;
  for (const d of despesas) {
    if (d.etapa === 'Cancelada') continue;
    if (competencia(d, diaDe) === mes) { doMes += saiu(d); if (d.categoria === 'Tráfego pago') trafego += saiu(d); }
    const quando = DESPESA_ABERTA.includes(d.etapa) ? d.agendadaPara || d.vence : '';
    if (!quando || quando > ate30) continue;
    saidas += d.valor; saidasN++; grupos[grupoDa(d.categoria)] += d.valor;
    if (quando < hoje) atrasadas += d.valor;
  }

  // ----- parceiras: fecha as contas de cada uma, alertas e concentração -----
  const lista = [...parceiras.values()].filter((p) => p.sitPortal !== 'Encerrada' || p.total || p.anterior || p.faturado || p.emAberto);
  const base = lista.reduce((n, p) => n + p.faturado, 0);
  const maiorTotal = Math.max(0, ...lista.map((p) => p.total));
  const lideres = lista.filter((p) => p.total === maiorTotal && maiorTotal > 0);
  const maiorAlta = Math.max(0, ...lista.map((p) => variacao(p.total, p.anterior) || 0));
  const diaDoMes = Number(hoje.slice(8, 10));
  const alertas = [];
  for (const p of lista) {
    p.variacao = variacao(p.total, p.anterior);
    p.nova = p.total > 0 && p.antes === 0;
    p.taxaAprovacao = pct(p.aceitas, p.aceitas + p.reprovadas);
    p.participacao = pct(p.faturado, base, 1);
    for (const k of ['faturado', 'recebido', 'emAberto']) p[k] = centavos(p[k]);
    const esperado = (p.anterior * diaDoMes) / diasNoMes(mes), ativa = p.sitPortal === 'Ativa' || !p.sitPortal;
    const fatos = {};
    if (ativa && p.variacao !== null && p.variacao <= -QUEDA_PCT && (!emCurso || (esperado >= 1 && p.total < esperado))) {
      fatos.queda = { pct: -p.variacao, de: p.anterior, para: p.total, sequencia: quedasSeguidas(p.serie) };
    }
    if (p.emAberto > 0) fatos.mora = { valor: p.emAberto, faturas: p.vencidas, dias: diasEntre(p.vencidaDesde, hoje) };
    // Parceira cadastrada que ainda não operou nem aceitou os termos é cadastro em andamento, não alerta.
    const cobrarTermos = p.termos.situacao === 'vencidos' || p.termos.situacao === 'vencendo' || (p.termos.situacao === 'sem_aceite' && (p.total > 0 || p.faturado > 0));
    if (cobrarTermos && p.sitPortal !== 'Encerrada') fatos.termos = p.termos;
    if (p.nova) fatos.nova = { total: p.total };
    const tipo = fatos.queda ? 'queda' : fatos.termos && fatos.termos.situacao === 'vencidos' ? 'termos_vencidos' : fatos.mora ? 'mora'
      : fatos.termos && fatos.termos.situacao === 'vencendo' ? 'termos_vencendo' : fatos.nova ? 'nova' : fatos.termos ? 'sem_aceite' : '';
    if (!tipo) continue;
    if (fatos.mora && lideres.length === 1 && lideres[0] === p) fatos.maiorVolume = true;
    if (fatos.mora && p.variacao > 0) { fatos.crescimento = p.variacao; fatos.maiorCrescimento = p.variacao === maiorAlta; }
    alertas.push({ empresaId: p.id, empresa: p.nome, tipo, tom: tipo === 'queda' || tipo === 'termos_vencidos' ? 'vermelho' : tipo === 'nova' ? 'azul' : 'laranja', fatos });
  }
  const PESO = { vermelho: 0, laranja: 1, azul: 2 };
  alertas.sort((a, b) => PESO[a.tom] - PESO[b.tom]);
  const porFaturado = lista.filter((p) => p.faturado > 0).sort((a, b) => b.faturado - a.faturado || a.nome.localeCompare(b.nome, 'pt-BR'));
  const maior = porFaturado[0] || null;

  faturado = centavos(faturado);
  const resultado = centavos(faturado - doMes);
  return {
    hoje, mes, mesAtual, mesAnterior, emCurso, meses,
    periodos: Array.from({ length: PERIODOS }, (_, i) => somaMes(mesAtual, -i)),
    vazio: !casos.length && !leads.length && !faturas.length && !despesas.length,
    indicadores: {
      faturado: { valor: faturado, anterior: centavos(faturadoAntes), variacao: variacao(faturado, faturadoAntes) },
      recebido: { valor: centavos(recebido), pctDoFaturado: pct(recebido, faturado) },
      inadimplencia: { valor: centavos(inad.valor), faturas: inad.faturas, parceiras: inad.empresas.size, dias: inad.desde ? diasEntre(inad.desde, hoje) : null },
      resultado: { valor: resultado, despesas: centavos(doMes), margem: pct(resultado, faturado, 1) },
    },
    faturamento: {
      linhas: LINHAS.map(([id, nome]) => ({ id, nome, valores: linhas[id].map(centavos) })),
      totais: meses.map((_, i) => centavos(LINHAS.reduce((n, [id]) => n + linhas[id][i], 0))),
    },
    provisao: {
      dias: PROVISAO_DIAS, ate: ate30, entradas: centavos(entradas), entradasN, saidas: centavos(saidas), saidasN, atrasadas: centavos(atrasadas),
      saldo: centavos(entradas - saidas), grupos: SAIDAS.map(([id, nome]) => ({ id, nome, valor: centavos(grupos[id]) })),
    },
    parceiras: lista.map(({ antes, aceitas, reprovadas, vencidas, vencidaDesde, ...p }) => ({ ...p, vencidaHaDias: vencidaDesde ? diasEntre(vencidaDesde, hoje) : null })),
    semParceira,
    alertas,
    concentracao: {
      base: centavos(base), limite: LIMITE_CONCENTRACAO, partes: porFaturado.map((p) => ({ id: p.id, nome: p.nome, valor: p.faturado, pct: p.participacao })),
      maior: maior ? { nome: maior.nome, pct: maior.participacao } : null,
      duasMaiores: porFaturado.length >= 2 ? pct(porFaturado[0].faturado + porFaturado[1].faturado, base) : null,
      acima: !!maior && maior.participacao > LIMITE_CONCENTRACAO,
    },
    funil: [
      { id: 'recebidas', rotulo: 'Indicações recebidas', valor: funil.recebidas },
      { id: 'anuencia', rotulo: 'Com anuência e contrato', valor: funil.anuencia },
      { id: 'aceitas', rotulo: 'Aceitos pelos advogados', valor: funil.aceitas },
      { id: 'protocoladas', rotulo: 'Ações protocoladas', valor: funil.protocoladas },
    ].map((e) => ({ ...e, pct: e.id === 'recebidas' ? null : pct(e.valor, funil.recebidas) })),
    trabalhista: {
      ...trab, conversao: pct(trab.contratos, trab.leads), trafego: centavos(trafego),
      custoPorContrato: trab.contratos > 0 ? centavos(trafego / trab.contratos) : null,
      acordos: { dias: ACORDOS_DIAS, ate: ate90, valor: centavos(acordos.valor), honorarios: centavos(acordos.honorarios), parcelas: acordos.parcelas },
    },
  };
}

function produtividade(ctx, hoje) {
  const linhas = D.tempo.indice(ctx, { dias: 30 });
  const deHoje = D.prazos.listar(ctx, { de: hoje, ate: hoje }).filter((p) => p.status !== 'cancelado');
  return {
    dias: 30, padrao: Object.fromEntries(Object.entries(R.NIVEIS).map(([nivel, n]) => [nivel, n.min])),
    linhas: linhas.map((a) => ({
      advogadoId: a.advogadoId, nome: a.nome, n1: a.n1, n2: a.n2, n3: a.n3, minPadrao: a.minPadrao, minLiquido: a.minLiquido,
      minIndireto: a.minIndireto.total, indice: a.indice, atrasados: a.atrasados, reagendados: a.reagendados, reagendadosPct: a.reagendadosPct,
    })),
    hoje: { prazos: deHoje.length, concluidos: deHoje.filter((p) => p.status === 'cumprido').length, atrasados: linhas.reduce((n, a) => n + a.atrasados, 0) },
  };
}

module.exports = (app) => {
  app.get('/api/executiva/painel', { perfis: ['diretor'] }, async (ctx) => {
    const hoje = ctx.hoje(), mes = mesPedido(ctx.q.get('mes'), hoje.slice(0, 7)), bx = ctx.bx;
    // A tela não mostra cliente nenhum: o contexto vem sem negócios, só com etapas e listas, e a leitura dos contatos (a maior) não acontece.
    const [c, empresas, indicacoes, trabalhistas, faturas, despesas] = await Promise.all([
      D.contexto(ctx, []), bx.empresas({ COMPANY_TYPE: IDS.tipoEmpresaParceira }),
      bx.negocios('Indicações'), bx.negocios('Trabalhista'), bx.negocios('Faturas'), bx.negocios('Despesas'),
    ]);
    const aviso = Number(D.param(ctx, 'fatura_aviso_dias'));
    return {
      ...calcular({
        hoje, mes, aviso: Number.isFinite(aviso) && aviso >= 0 ? aviso : 0, empresas, diaDe: leitorDeDias(),
        casos: indicacoes.map((d) => D.caso(c, d)), leads: trabalhistas.map((d) => D.caso(c, d)),
        faturas: faturas.map((d) => D.fatura(c, d)), despesas: despesas.map((d) => D.despesa(c, d)),
      }),
      produtividade: produtividade(ctx, hoje),
    };
  });
};
