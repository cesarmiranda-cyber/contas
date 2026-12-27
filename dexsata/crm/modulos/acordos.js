'use strict';
// CRM DEXSATA — módulo "acordos": #acordos (Acordos, repasses e remuneração). Layout: página 20 do PDF. Contrato: crm/ARQUITETURA.md.
// O acordo fica no caso trabalhista (ACVALOR, ACPARC, ACPERC) e cada parcela é uma fatura do funil Faturas com Tipo = "Parcela de
// acordo": receber, repassar e cancelar são do domínio (D.faturas). A remuneração da advogada e do comercial é calculada aqui,
// sobre os honorários das parcelas recebidas no mês, e vira despesa (D.despesas) quando a diretoria ou o financeiro lança.
const R = require('../../lib/regras');
const D = require('../dominio');
const { Erro, dx } = D;

const FUNIL = 'Trabalhista', ATIVO = 'Protocolada · processo ativo', ENCERRADO = 'Encerrada com êxito ou acordo';
const ACORDO = 'Parcela de acordo', CATEGORIA = 'Remuneração sobre honorários', CANCELADA = 'Cancelada';
const ABERTAS = ['a_vencer', 'vence_em_breve', 'vencida'], RECEBIDAS = ['aguardando_repasse', 'paga'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MAX_PARCELAS = 120;
const AVISOS_A_ADVOGADA = ['acordos.avisarAdvogada', 'anuencias.avisarAdvogado'];
const T = { sumiu: 'Parcela não encontrada.' };

// ---------- entrada do navegador ----------
// Dinheiro ("2.500,00", "R$ 2.500", "2500.5" ou número) é lido por D.reais: maior que zero e até R$ 1 bilhão, em centavos.
const vazio = (v) => v === undefined || v === null || v === '';
const centavos = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
function idDe(v, rotulo) {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^[1-9]\d{0,14}$/.test(s)) throw new Erro(400, `${rotulo}: identificador inválido.`);
  return Number(s);
}
function mesDe(v, padrao) {
  if (vazio(v) && padrao) return padrao;
  if (typeof v !== 'string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(v)) throw new Erro(400, 'Mês: use AAAA-MM.');
  return v;
}
function dataDe(v, rotulo) {
  if (vazio(v)) throw new Erro(400, `${rotulo}: informe a data.`);
  if (typeof v !== 'string' || v.length !== 10 || D.dia(v) !== v || v < '2000-01-01' || v > '2099-12-31') throw new Erro(400, `${rotulo}: data inválida.`);
  return v;
}
// O texto vem do navegador sem limite (até o teto do corpo): o tamanho é conferido antes, e o "%" do fim sai sem expressão
// (/\s*%$/ sobre espaços no meio do texto tem custo quadrático e para o servidor).
function pctDe(v, rotulo) {
  let s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (s.length > 20) s = '';
  if (s.endsWith('%')) s = s.slice(0, -1).trimEnd();
  s = s.replace(',', '.');
  const n = /^\d{1,3}(\.\d{1,2})?$/.test(s) ? Number(s) : NaN;
  if (!(n > 0 && n <= 100)) throw new Erro(400, `${rotulo}: informe um percentual de 0,01 a 100.`);
  return n;
}
function quantasDe(v) {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  const n = /^\d{1,3}$/.test(s) ? Number(s) : 0;
  if (n < 1 || n > MAX_PARCELAS) throw new Erro(400, `Número de parcelas: de 1 a ${MAX_PARCELAS}.`);
  return n;
}
function umDe(v, lista, rotulo) {
  if (typeof v !== 'string' || !lista.includes(v)) throw new Erro(400, `${rotulo}: valor inválido.`);
  return v;
}

// ---------- datas e textos ----------
const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86400000);
// Mesmo dia n meses depois; no mês que não tem esse dia (31 em fevereiro), o último dia do mês.
function somaMeses(dia, n) {
  const [a, m, d] = dia.split('-').map(Number), alvo = new Date(Date.UTC(a, m - 1 + n, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  return `${alvo.getUTCFullYear()}-${String(alvo.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}
const outroMes = (mes, n) => somaMeses(`${mes}-01`, n).slice(0, 7);
const porExtenso = (mes) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;
const br = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
const reais = (n) => `R$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (n) => `${String(n).replace('.', ',')}%`;
const soma = (lista, f) => centavos(lista.reduce((t, x) => t + (Number(f(x)) || 0), 0));
const nomeLimpo = (s) => String(s || '').replace(/\s+/g, ' ').trim();
// Corta o texto em `max` caracteres, com reticências, sem deixar meio emoji (metade de par substituto) no fim.
const encurtar = (s, max) => (s.length > max ? `${s.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…` : s);
const diaDe = (iso) => { const t = Date.parse(iso || ''); return Number.isNaN(t) ? '' : R.hojeBR(new Date(t)); };
// A reclamada sem o sufixo societário (Ltda., S/A, ME, EPP, EIRELI): é como ela aparece no título da parcela. O nome vem do
// Bitrix24 sem limite de tamanho: o (?<![\s,]) faz a expressão começar só no início de cada sequência de separadores (tempo linear).
const curta = (reclamada) => nomeLimpo(reclamada).replace(/(?<![\s,])[\s,]+(ltda|s\/?a|s\.a|me|epp|eireli)\.?$/i, '');
const numeroDaParcela = (p) => { const m = /^(\d+)\/(\d+)$/.exec(String(p || '')); return m ? [Number(m[1]), Number(m[2])] : [0, 0]; };
// Como a pessoa aparece na remuneração ("<nome> · advogada") e no título da despesa ("Remuneração da advogada").
function papelDe(papel, nome) {
  if (papel === 'comercial') return { rotulo: 'comercial', titulo: 'do comercial' };
  if (/^dra\.?\s/i.test(nome)) return { rotulo: 'advogada', titulo: 'da advogada' };
  if (/^dr\.?\s/i.test(nome)) return { rotulo: 'advogado', titulo: 'do advogado' };
  return { rotulo: 'advogado(a)', titulo: 'do(a) advogado(a)' };
}

// Uma gravação de cada vez por chave (caso, pessoa no mês): o clique dobrado e duas pessoas na mesma tela não registram o
// acordo nem lançam a remuneração em dobro. Vale dentro deste processo; o Bitrix24 é relido na vez de cada um.
// A trava é a única do CRM (D.umPorVez): outro módulo que mexe no mesmo registro espera pela mesma chave.
const { umPorVez } = D;

// ---------- parâmetros do escritório ----------
// "definido" = a diretoria gravou em Parâmetros um valor que vale (D.paramDefinido). Enquanto não grava vale o padrão, e a tela
// marca o percentual como "validar" (remuneração) ou entre colchetes (honorários), como na página 20.
function parametros(ctx) {
  const definido = (chave) => D.paramDefinido(ctx, chave);
  const percentual = (chave) => { const v = D.param(ctx, chave); return typeof v === 'number' && v > 0 && v <= 100 ? v : null; };
  const inteiro = (chave) => { const v = D.param(ctx, chave); return Number.isInteger(v) && v >= 0 ? v : null; };
  return {
    honorariosPct: percentual('honorarios_pct'), honorariosDefinido: definido('honorarios_pct'),
    remAdvogadaPct: percentual('rem_advogada_pct'), remAdvogadaDefinido: definido('rem_advogada_pct'),
    remComercialPct: percentual('rem_comercial_pct'), remComercialDefinido: definido('rem_comercial_pct'),
    repasseDias: inteiro('repasse_dias'), repasseDefinido: definido('repasse_dias'), avisoDias: inteiro('fatura_aviso_dias') ?? 0,
  };
}
const podeAgir = (ctx, modulo) => ctx.nivel('acordos') === 'total' && ctx.nivel(modulo) === 'total';

// ---------- leitura em lote ----------
// Casos trabalhistas que têm ou podem ter acordo (processo ativo e encerrados com acordo), todas as parcelas de acordo e as
// despesas de remuneração: quatro listagens em paralelo, nunca uma por item. Parcela de caso que está em outra etapa entra numa
// quinta listagem, pelos ids, só quando existe. Em "proprios" o D.casos já traz só os casos da pessoa e as parcelas dos outros saem.
async function carregar(ctx, casoPedido) {
  const bx = ctx.bx;
  const [etapas, tipoParcela, categoria] = await Promise.all([
    Promise.all([bx.etapa(FUNIL, ATIVO), bx.etapa(FUNIL, ENCERRADO)]), bx.lista('FATTIPO', ACORDO), bx.lista('DESPCAT', CATEGORIA),
  ]);
  const [casos, faturas, despesas] = await Promise.all([
    D.casos(ctx, { funil: FUNIL, filtro: { STAGE_ID: etapas }, modulo: 'acordos' }),
    bx.negocios('Faturas', { [dx('FATTIPO')]: tipoParcela }),
    bx.negocios('Despesas', { [dx('DESPCAT')]: categoria }),
  ]);
  const mapa = new Map(casos.map((k) => [k.id, k]));
  const faltam = [...new Set(faturas.map((d) => Number(d[dx('CASO')]) || 0).filter((id) => id && !mapa.has(id)))];
  if (faltam.length) for (const k of await D.casos(ctx, { funil: FUNIL, filtro: { ID: faltam }, modulo: 'acordos' })) mapa.set(k.id, k);
  if (casoPedido && !mapa.has(casoPedido)) { const { caso } = await D.casoPorId(ctx, casoPedido, { modulo: 'acordos', funil: FUNIL }); mapa.set(caso.id, caso); }
  const c = await D.contexto(ctx, [...faturas, ...despesas]);
  return { casos: mapa, faturas: faturas.map((d) => D.fatura(c, d)), despesas: despesas.map((d) => D.despesa(c, d)) };
}

// ---------- o que a tela mostra ----------
function acordoDoCaso(k, ps) {
  const ultimas = ps.map((p) => numeroDaParcela(p.parcela)[1]);
  const valor = k.trab.acordo.valor || soma(ps, (p) => p.valor), parcelas = k.trab.acordo.parcelas || Math.max(ps.length, 0, ...ultimas);
  const perc = k.trab.acordo.perc || (soma(ps, (p) => p.valor) ? Math.round((soma(ps, (p) => p.honorarios) / soma(ps, (p) => p.valor)) * 10000) / 100 : 0);
  return { valor, parcelas, perc };
}
function vistaDaParcela(f, k, acordo, ctx, P, comprovantes, avisadas) {
  const hoje = ctx.hoje(), situacao = D.faturas.situacao(f, hoje, P.avisoDias), recebida = RECEBIDAS.includes(situacao);
  const recebidoEm = recebida ? f.recebidoEm || f.pagoEm : '', valorPago = recebida ? f.valorPago || f.valor : 0;
  const repasse = f.repasseEm ? f.repasseValor : centavos(Math.max(0, (recebida ? valorPago : f.valor) - f.honorarios));
  const prazoRepasse = situacao === 'aguardando_repasse' && recebidoEm && P.repasseDias !== null ? R.somaDias(recebidoEm, P.repasseDias) : '';
  return {
    id: f.id, casoId: k.id, numero: k.numero, cliente: k.cliente || k.titulo, reclamada: k.trab.reclamada, advogadoId: k.advogadoId, advogado: k.advogado,
    acordo, parcela: f.parcela, vence: f.vence, valor: f.valor, honorarios: f.honorarios, repasse, situacao,
    diasAtraso: situacao === 'vencida' ? diasEntre(f.vence, hoje) : 0, recebidoEm, valorPago, repasseEm: f.repasseEm,
    prazoRepasse, repasseAtrasado: prazoRepasse && prazoRepasse < hoje ? diasEntre(prazoRepasse, hoje) : 0,
    comprovante: comprovantes.has(f.id), avisadaEm: avisadas.get(`fatura:${f.id}`) || '',
  };
}
const porVencimento = (a, b) => (a.vence < b.vence ? -1 : a.vence > b.vence ? 1 : String(a.cliente).localeCompare(String(b.cliente), 'pt-BR') || a.id - b.id);
const ORDEM_DO_ACORDO = { atrasado: 0, repasse: 1, em_dia: 2, faltam_parcelas: 3, quitado: 4 };
function resumoDoAcordo(k, acordo, ps) {
  const abertas = ps.filter((p) => ABERTAS.includes(p.situacao)).sort(porVencimento), recebidas = ps.filter((p) => RECEBIDAS.includes(p.situacao)).length;
  const situacao = ps.some((p) => p.situacao === 'vencida') ? 'atrasado' : ps.some((p) => p.situacao === 'aguardando_repasse') ? 'repasse'
    : abertas.length ? 'em_dia' : recebidas >= acordo.parcelas && recebidas > 0 ? 'quitado' : 'faltam_parcelas';
  const proxima = abertas[0] || null;
  return {
    casoId: k.id, numero: k.numero, cliente: k.cliente || k.titulo, reclamada: k.trab.reclamada, etapa: k.etapa, advogado: k.advogado, comercial: k.comercial,
    ...acordo, recebidas, lancadas: ps.length, situacao, proxima: proxima && { id: proxima.id, parcela: proxima.parcela, vence: proxima.vence, valor: proxima.valor },
  };
}
const ehDoMes = (dia, mes) => !!dia && dia.slice(0, 7) === mes;

async function montarPainel(ctx, mes, casoPedido) {
  const hoje = ctx.hoje(), mesAtual = hoje.slice(0, 7), P = parametros(ctx), proprios = ctx.proprios('acordos');
  const { casos, faturas, despesas } = await carregar(ctx, casoPedido);
  const minhas = faturas.filter((f) => f.etapa !== CANCELADA && casos.has(f.casoId));
  const comprovantes = new Set(ctx.db.all("SELECT DISTINCT negocio_id FROM anexos WHERE tipo = 'comprovante_repasse'").map((l) => Number(l.negocio_id)));
  // Último aviso à advogada só das parcelas vencidas (a auditoria só cresce: não se lê inteira).
  const vencidas = minhas.filter((f) => D.faturas.situacao(f, hoje, P.avisoDias) === 'vencida').map((f) => `fatura:${f.id}`), avisadas = new Map();
  for (let i = 0; i < vencidas.length; i += 400) {
    const lote = vencidas.slice(i, i + 400);
    const linhas = ctx.db.all(`SELECT alvo, MAX(quando) AS quando FROM auditoria WHERE acao IN (${AVISOS_A_ADVOGADA.map(() => '?').join(', ')}) AND alvo IN (${lote.map(() => '?').join(', ')}) GROUP BY alvo`, ...AVISOS_A_ADVOGADA, ...lote);
    for (const l of linhas) avisadas.set(l.alvo, l.quando);
  }

  const porCaso = new Map();
  for (const f of minhas) { if (!porCaso.has(f.casoId)) porCaso.set(f.casoId, []); porCaso.get(f.casoId).push(f); }
  const parcelas = [], acordos = [];
  for (const k of casos.values()) {
    const brutas = porCaso.get(k.id) || [];
    if (!brutas.length && !(k.trab.acordo.valor > 0)) continue;
    const acordo = acordoDoCaso(k, brutas);
    const ps = brutas.map((f) => vistaDaParcela(f, k, acordo, ctx, P, comprovantes, avisadas))
      .sort((a, b) => numeroDaParcela(a.parcela)[0] - numeroDaParcela(b.parcela)[0] || porVencimento(a, b));
    parcelas.push(...ps);
    acordos.push(resumoDoAcordo(k, acordo, ps));
  }
  acordos.sort((a, b) => ORDEM_DO_ACORDO[a.situacao] - ORDEM_DO_ACORDO[b.situacao] || (a.proxima ? a.proxima.vence : '9').localeCompare(b.proxima ? b.proxima.vence : '9') || a.cliente.localeCompare(b.cliente, 'pt-BR'));

  // Calendário do mês; no mês corrente entram também as parcelas de meses anteriores que seguem em atraso.
  const calendario = parcelas.filter((p) => ehDoMes(p.vence, mes) || (mes === mesAtual && p.situacao === 'vencida')).sort(porVencimento);
  const recebidasNoMes = parcelas.filter((p) => RECEBIDAS.includes(p.situacao) && ehDoMes(p.recebidoEm, mes));
  const honorarios = soma(recebidasNoMes, (p) => p.honorarios);
  const indicadores = {
    acordosAtivos: acordos.filter((a) => a.situacao !== 'quitado').length,
    aReceber: soma(parcelas.filter((p) => ABERTAS.includes(p.situacao) && ehDoMes(p.vence, mes)), (p) => p.valor),
    repasse: soma(recebidasNoMes, (p) => p.repasse), honorarios,
    atrasadas: parcelas.filter((p) => p.situacao === 'vencida').length,
  };

  // Remuneração: os honorários de cada parcela recebida no mês contam para a advogada e para o comercial do caso.
  const pessoas = new Map();
  for (const p of recebidasNoMes) {
    const k = casos.get(p.casoId);
    for (const [papel, id, nome] of [['advogado', k.advogadoId, k.advogado], ['comercial', k.comercialId, k.comercial]]) {
      if (!id) continue;
      const chave = `${papel}:${id}`;
      if (!pessoas.has(chave)) pessoas.set(chave, { papel, pessoaId: id, nome: nomeLimpo(nome) || `Usuário ${id}`, base: 0 });
      pessoas.get(chave).base += p.honorarios;
    }
  }
  const lancadas = despesas.filter((x) => x.categoria === CATEGORIA && x.etapa !== CANCELADA);
  // As despesas desta pessoa no mês: a primeira e, se depois dela entraram mais parcelas recebidas, os complementos.
  const despesasDe = (l) => {
    const marca = `honorários de ${porExtenso(mes)}`, papel = l.papel === 'comercial' ? /comercial/i : /advogad/i;
    return lancadas.filter((d) => nomeLimpo(d.favorecido) === l.nome && d.titulo.includes(marca) && papel.test(d.titulo)).sort((a, b) => a.id - b.id);
  };
  let linhas = [...pessoas.values()].map((l) => {
    const definido = l.papel === 'comercial' ? P.remComercialDefinido : P.remAdvogadaDefinido, taxa = l.papel === 'comercial' ? P.remComercialPct : P.remAdvogadaPct;
    const base = centavos(l.base);
    // "validar": percentual que a diretoria ainda não gravou em Parâmetros; o do comercial fica marcado sempre, como na página 20,
    // porque pagar a quem não é advogado parte dos honorários depende da validação do jurídico (cartão "Atenção · OAB").
    return { ...l, ...papelDe(l.papel, l.nome), base, pct: taxa, definido, validar: !definido || l.papel === 'comercial', valor: taxa === null ? 0 : centavos(base * taxa / 100), despesa: null };
  }).sort((a, b) => (a.papel === b.papel ? a.nome.localeCompare(b.nome, 'pt-BR') : a.papel === 'advogado' ? -1 : 1));
  if (proprios) linhas = linhas.filter((l) => l.pessoaId === String(ctx.u.id));
  // lancado: o que já virou despesa; falta: o que a remuneração de agora passa disso (parcela recebida depois do lançamento).
  for (const l of linhas) {
    const ds = despesasDe(l), x = ds[ds.length - 1];
    l.despesa = x ? { id: x.id, titulo: x.titulo, etapa: x.etapa, valor: x.valor, vence: x.vence } : null;
    l.lancado = soma(ds, (d) => d.valor);
    l.falta = x ? centavos(Math.max(0, l.valor - l.lancado)) : l.valor;
  }

  const pendentes = parcelas.filter((p) => p.situacao === 'aguardando_repasse').sort((a, b) => (a.recebidoEm < b.recebidoEm ? -1 : a.recebidoEm > b.recebidoEm ? 1 : a.id - b.id));
  const feitos = parcelas.filter((p) => p.situacao === 'paga' && ehDoMes(p.repasseEm, mes)).sort((a, b) => (a.repasseEm > b.repasseEm ? -1 : a.repasseEm < b.repasseEm ? 1 : b.id - a.id));
  const podeRegistrar = podeAgir(ctx, 'faturas');
  let foco = null;
  if (casoPedido) {
    const k = casos.get(casoPedido), temAcordo = acordos.find((a) => a.casoId === k.id) || null;
    foco = {
      caso: { id: k.id, numero: k.numero, cliente: k.cliente || k.titulo, reclamada: k.trab.reclamada, etapa: k.etapa, advogado: k.advogado },
      acordo: temAcordo, parcelas: parcelas.filter((p) => p.casoId === k.id),
      podeRegistrar: podeRegistrar && !temAcordo && k.etapa === ATIVO,
      podeCancelar: podeRegistrar && !!temAcordo && k.etapa === ATIVO && !temAcordo.recebidas,
    };
  }
  return {
    mes, mesAtual, mesAnterior: outroMes(mes, -1), mesSeguinte: outroMes(mes, 1), hoje, proprios,
    pode: { registrar: podeRegistrar, receber: podeRegistrar, repassar: podeRegistrar, avisar: podeRegistrar, lancar: podeAgir(ctx, 'dre') },
    parametros: P, indicadores, calendario, acordos,
    remuneracao: { base: proprios ? soma(linhas, (l) => l.base) : honorarios, linhas, escritorio: proprios ? null : centavos(honorarios - soma(linhas, (l) => l.valor)) },
    repasses: { pendentes, feitos },
    casosSemAcordo: !podeRegistrar ? [] : [...casos.values()].filter((k) => k.etapa === ATIVO && !(k.trab.acordo.valor > 0) && !porCaso.has(k.id))
      .map((k) => ({ id: k.id, numero: k.numero, cliente: k.cliente || k.titulo, reclamada: k.trab.reclamada })).sort((a, b) => a.cliente.localeCompare(b.cliente, 'pt-BR')),
    foco,
  };
}

// ---------- parcela pedida pela tela ----------
// Só parcela de acordo de caso trabalhista que a pessoa enxerga no módulo (em "proprios", caso dela): o resto é "não encontrada".
async function parcelaVisivel(ctx, v) {
  const id = idDe(v, 'Parcela'), bx = ctx.bx;
  let d;
  try { d = await bx.negocio(id, 'Faturas'); } catch (e) { if (e && e.status === 404) throw new Erro(404, T.sumiu); throw e; }
  if ((await bx.nomeLista('FATTIPO', d[dx('FATTIPO')])) !== ACORDO) throw new Erro(404, T.sumiu);
  const casoId = Number(d[dx('CASO')]) || 0;
  if (!casoId) throw new Erro(404, T.sumiu);
  let achado;
  try { achado = await D.casoPorId(ctx, casoId, { modulo: 'acordos', funil: FUNIL }); } catch (e) { if (e && e.status === 404) throw new Erro(404, T.sumiu); throw e; }
  const fatura = D.fatura(await D.contexto(ctx, [d, achado.d]), d);
  return { fatura, caso: achado.caso };
}

// A remuneração do mês que já virou despesa contando esta parcela: desfeito o recebimento, alguém precisa conferir a despesa. É só
// aviso: a leitura que falha não impede de desfazer.
async function remuneracaoLancada(ctx, fatura, caso) {
  const mes = (fatura.recebidoEm || fatura.pagoEm || '').slice(0, 7);
  if (!mes) return [];
  try {
    const { remuneracao } = await montarPainel(ctx, mes, 0);
    return remuneracao.linhas.filter((l) => l.despesa && ((l.papel === 'advogado' && l.pessoaId === caso.advogadoId) || (l.papel === 'comercial' && l.pessoaId === caso.comercialId)))
      .map((l) => `A remuneração de ${l.nome} em ${porExtenso(mes)} já foi lançada como despesa contando esta parcela: confira em Receitas e despesas.`);
  } catch (e) { return []; }
}

// ---------- registro do acordo ----------
// Valores em centavos inteiros: a última parcela leva a sobra da divisão, para a soma bater com o acordo e com os honorários.
function planoDeParcelas(valor, quantas, perc, primeiro) {
  const total = Math.round(valor * 100), cada = Math.floor(total / quantas), honorTotal = Math.round(total * perc / 100);
  const plano = [];
  let honorAteAqui = 0;
  for (let i = 0; i < quantas; i++) {
    const ultima = i === quantas - 1, v = ultima ? total - cada * (quantas - 1) : cada;
    const h = ultima ? Math.min(v, Math.max(0, honorTotal - honorAteAqui)) : Math.round(cada * perc / 100);
    honorAteAqui += h;
    plano.push({ parcela: `${i + 1}/${quantas}`, vence: somaMeses(primeiro, i), valor: v / 100, honorarios: h / 100 });
  }
  return plano;
}
// Uma parcela falhou: as já lançadas são canceladas pelo domínio e o acordo sai do caso. O que não deu para desfazer vai na mensagem.
async function cancelarParcelas(ctx, parcelas, motivo) {
  const ficaram = [];
  for (const x of parcelas) {
    try { await D.faturas.cancelar(ctx, x.id, { motivo }); } catch (e) { ficaram.push(x.parcela); }
  }
  return ficaram;
}
const limparAcordo = async (ctx, casoId) => ctx.bx.mudarNegocio(casoId, await ctx.bx.campos({ ACVALOR: '', ACPARC: '', ACPERC: '' }));
async function desfazer(ctx, casoId, criadas, total, erro) {
  const falhou = `${criadas.length + 1}/${total}`, motivo = `Registro do acordo interrompido: a parcela ${falhou} não foi lançada no Bitrix24.`;
  const ficaram = await cancelarParcelas(ctx, criadas, motivo);
  let acordoFicou = false;
  try { await limparAcordo(ctx, casoId); } catch (e) { acordoFicou = true; }
  ctx.auditar('acordos.registrar', `caso:${casoId}`, { interrompido: true, parcelaQueFalhou: falhou, criadas: criadas.map((x) => x.id), naoCanceladas: ficaram, acordoFicou });
  const motivoDoErro = erro && erro.status >= 400 && erro.status < 500 && erro.message ? ` (${erro.message})` : '';
  let msg = `A parcela ${falhou} não foi lançada no Bitrix24${motivoDoErro}.`;
  if (!criadas.length) msg += ' Nenhuma parcela foi criada.';
  else if (!ficaram.length) msg += ` As parcelas já lançadas (${criadas.map((x) => x.parcela).join(', ')}) foram canceladas.`;
  else msg += ` Foram criadas as parcelas ${criadas.map((x) => x.parcela).join(', ')}; ${ficaram.join(', ')} não ${ficaram.length > 1 ? 'puderam' : 'pôde'} ser cancelada${ficaram.length > 1 ? 's' : ''}: cancele em Faturas e cobrança antes de registrar de novo.`;
  msg += acordoFicou ? ' O valor do acordo ficou gravado no caso: confira o caso no Bitrix24.' : ' O acordo não ficou registrado: tente de novo.';
  return new Erro(erro && erro.status === 400 ? 400 : 502, msg);
}

// "Cancelar acordo": o que foi registrado errado ou não vingou. Só sem parcela recebida: as parcelas em aberto são canceladas e, por
// último, o acordo sai do caso — se algo falhar no meio, o acordo continua lá e repetir termina o que faltou. Depois dá para
// registrar de novo.
async function cancelarAcordo(ctx) {
  ctx.exige('faturas', 'total');
  const casoId = idDe(ctx.corpo.casoId, 'Caso'), motivo = D.texto(ctx.corpo.motivo, 'Motivo', { min: 10, max: 500 });
  return umPorVez(`acordo:${casoId}`, async () => {
    const bx = ctx.bx, { caso } = await D.casoPorId(ctx, casoId, { modulo: 'acordos', funil: FUNIL });
    const [tipoParcela, cancelada] = await Promise.all([bx.lista('FATTIPO', ACORDO), bx.etapa('Faturas', CANCELADA)]);
    const brutas = await bx.negocios('Faturas', { [dx('CASO')]: casoId, [dx('FATTIPO')]: tipoParcela, '!STAGE_ID': cancelada });
    if (!brutas.length && !(caso.trab.acordo.valor > 0)) throw new Erro(409, 'Este caso não tem acordo registrado.');
    if (caso.etapa !== ATIVO) throw new Erro(409, `O acordo só é cancelado com o processo ativo ("${ATIVO}"); este caso está em "${caso.etapa}".`);
    const c = await D.contexto(ctx, brutas), parcelas = brutas.map((d) => D.fatura(c, d)), hoje = ctx.hoje(), aviso = parametros(ctx).avisoDias;
    const recebidas = parcelas.filter((f) => RECEBIDAS.includes(D.faturas.situacao(f, hoje, aviso))).map((f) => f.parcela || `nº ${f.id}`);
    if (recebidas.length) {
      throw new Erro(409, `Este acordo já tem parcela recebida (${recebidas.join(', ')}) e não pode ser cancelado. Se o recebimento foi registrado por engano, desfaça-o antes, na própria parcela.`);
    }
    const ficaram = await cancelarParcelas(ctx, parcelas.map((f) => ({ id: f.id, parcela: f.parcela || `nº ${f.id}` })), `Acordo cancelado: ${motivo}`);
    if (ficaram.length) {
      ctx.auditar('acordos.cancelar', `caso:${casoId}`, { interrompido: true, motivo, naoCanceladas: ficaram });
      throw new Erro(502, `O acordo não foi cancelado por inteiro: ${ficaram.length === 1 ? 'a parcela' : 'as parcelas'} ${ficaram.join(', ')} não ${ficaram.length === 1 ? 'pôde ser cancelada' : 'puderam ser canceladas'}. Atualize a tela e tente de novo.`);
    }
    if (caso.trab.acordo.valor > 0 || caso.trab.acordo.parcelas > 0 || caso.trab.acordo.perc > 0) await limparAcordo(ctx, casoId);
    const avisos = [], quais = parcelas.length === 1 ? 'a parcela foi cancelada' : `as ${parcelas.length} parcelas foram canceladas`;
    try {
      await D.historico.registrar(ctx, { casoId, funil: FUNIL, tipo: 'processo', titulo: 'Acordo cancelado', texto: `${caso.trab.acordo.valor > 0 ? `Acordo de ${reais(caso.trab.acordo.valor)}` : 'Acordo'}${parcelas.length ? `; ${quais}` : ''}. Motivo: ${motivo}` });
    } catch (e) { avisos.push('O acordo foi cancelado, mas o registro no histórico do caso não foi gravado.'); }
    ctx.auditar('acordos.cancelar', `caso:${casoId}`, { motivo, valor: caso.trab.acordo.valor, faturas: parcelas.map((f) => f.id) });
    return { ok: true, canceladas: parcelas.length, avisos };
  });
}

async function registrar(ctx) {
  ctx.exige('faturas', 'total');
  const b = ctx.corpo;
  const casoId = idDe(b.casoId, 'Caso'), valor = D.reais(b.valor, 'Valor do acordo'), quantas = quantasDe(b.parcelas);
  const primeiro = dataDe(b.primeiroVencimento, 'Primeiro vencimento');
  const padrao = parametros(ctx).honorariosPct;
  const perc = vazio(b.honorariosPct) ? padrao : pctDe(b.honorariosPct, 'Honorários');
  if (perc === null) throw new Erro(400, 'Honorários: informe o percentual (o padrão do escritório não está definido em Parâmetros).');
  if (Math.round(valor * 100) < quantas) throw new Erro(400, 'Valor do acordo: pequeno demais para o número de parcelas.');
  return umPorVez(`acordo:${casoId}`, async () => {
    const bx = ctx.bx, { caso } = await D.casoPorId(ctx, casoId, { modulo: 'acordos', funil: FUNIL });
    if (caso.etapa !== ATIVO) throw new Erro(409, `O acordo é registrado no caso com processo ativo ("${ATIVO}"); este está em "${caso.etapa}".`);
    if (caso.trab.acordo.valor > 0) throw new Erro(409, 'Este caso já tem acordo registrado.');
    const [tipoParcela, cancelada] = await Promise.all([bx.lista('FATTIPO', ACORDO), bx.etapa('Faturas', CANCELADA)]);
    const lancadas = await bx.negocios('Faturas', { [dx('CASO')]: casoId, [dx('FATTIPO')]: tipoParcela, '!STAGE_ID': cancelada }, { max: 1 });
    if (lancadas.length) throw new Erro(409, 'Este caso já tem parcelas de acordo lançadas em Faturas.');
    const plano = planoDeParcelas(valor, quantas, perc, primeiro);
    const cliente = caso.cliente || caso.titulo || caso.numero, reclamada = curta(caso.trab.reclamada);
    // O acordo vai primeiro para o caso: é ele que barra um segundo registro enquanto as parcelas são lançadas.
    await bx.mudarNegocio(casoId, await bx.campos({ ACVALOR: valor, ACPARC: quantas, ACPERC: perc }));
    const criadas = [];
    try {
      for (const p of plano) {
        const titulo = `Parcela ${p.parcela} · ${cliente}${reclamada ? ` × ${reclamada}` : ''}`.slice(0, 200);
        const id = await D.faturas.criar(ctx, { casoId, tipo: ACORDO, titulo, valor: p.valor, vence: p.vence, competencia: p.vence.slice(0, 7), parcela: p.parcela, honorarios: p.honorarios });
        criadas.push({ id, parcela: p.parcela });
      }
    } catch (e) {
      throw await desfazer(ctx, casoId, criadas, plano.length, e);
    }
    const avisos = [];
    const resumo = `${reais(valor)} em ${quantas === 1 ? 'parcela única' : `${quantas} parcelas mensais`} a partir de ${br(primeiro)}; honorários de ${pct(perc)}.`;
    try { await D.historico.registrar(ctx, { casoId, funil: FUNIL, tipo: 'processo', titulo: 'Acordo registrado', texto: resumo }); } catch (e) { avisos.push('O acordo e as parcelas foram gravados, mas o registro no histórico do caso não.'); }
    ctx.auditar('acordos.registrar', `caso:${casoId}`, { valor, parcelas: quantas, perc, primeiro, faturas: criadas.map((x) => x.id) });
    return { ok: true, parcelas: criadas.map((x) => x.id), avisos };
  });
}

module.exports = (app) => {
  // Tudo o que #acordos mostra, numa chamada só.
  app.get('/api/acordos/painel', { modulo: 'acordos' }, async (ctx) => {
    const mes = mesDe(ctx.q.get('mes'), ctx.hoje().slice(0, 7));
    const caso = vazio(ctx.q.get('caso')) ? 0 : idDe(ctx.q.get('caso'), 'Caso');
    return D.juntos(ctx, () => montarPainel(ctx, mes, caso));
  });

  app.post('/api/acordos/registrar', { modulo: 'acordos', acao: 'total' }, registrar);
  app.post('/api/acordos/cancelar', { modulo: 'acordos', acao: 'total' }, cancelarAcordo);

  app.post('/api/acordos/receber', { modulo: 'acordos', acao: 'total' }, async (ctx) => {
    ctx.exige('faturas', 'total');
    const hoje = ctx.hoje(), pagoEm = vazio(ctx.corpo.pagoEm) ? hoje : dataDe(ctx.corpo.pagoEm, 'Recebido em');
    if (pagoEm > hoje) throw new Erro(400, 'Recebido em: a data ainda não chegou.');
    const valorPago = D.reais(ctx.corpo.valorPago, 'Valor recebido');
    const { fatura } = await parcelaVisivel(ctx, ctx.corpo.id);
    return { ok: true, etapa: await D.faturas.receber(ctx, fatura.id, { pagoEm, valorPago, confirmaMenor: ctx.corpo.confirmaMenor === true, motivo: ctx.corpo.motivo }) };
  });

  // Recebimento ou repasse registrado por engano. Repasse primeiro: com ele feito, o recebimento não se desfaz.
  app.post('/api/acordos/desfazer-recebimento', { modulo: 'acordos', acao: 'total' }, async (ctx) => {
    ctx.exige('faturas', 'total');
    const motivo = D.texto(ctx.corpo.motivo, 'Motivo', { min: 10, max: 1000 }), { fatura, caso } = await parcelaVisivel(ctx, ctx.corpo.id);
    const lancadas = await remuneracaoLancada(ctx, fatura, caso);
    const r = await D.faturas.desfazerRecebimento(ctx, fatura.id, { motivo });
    return { ok: true, etapa: r.etapa, avisos: [...r.avisos, ...lancadas] };
  });
  app.post('/api/acordos/desfazer-repasse', { modulo: 'acordos', acao: 'total' }, async (ctx) => {
    ctx.exige('faturas', 'total');
    const motivo = D.texto(ctx.corpo.motivo, 'Motivo', { min: 10, max: 1000 }), { fatura } = await parcelaVisivel(ctx, ctx.corpo.id);
    return { ok: true, etapa: await D.faturas.desfazerRepasse(ctx, fatura.id, { motivo }), avisos: [] };
  });

  app.post('/api/acordos/repassar', { modulo: 'acordos', acao: 'total', corpoMax: 14_500_000 }, async (ctx) => {
    ctx.exige('faturas', 'total');
    const hoje = ctx.hoje(), repasseEm = vazio(ctx.corpo.repasseEm) ? hoje : dataDe(ctx.corpo.repasseEm, 'Repasse em');
    if (repasseEm > hoje) throw new Erro(400, 'Repasse em: a data ainda não chegou.');
    const valor = D.reais(ctx.corpo.valor, 'Valor do repasse'), a = ctx.corpo.comprovante;
    if (!a || typeof a !== 'object' || Array.isArray(a)) throw new Erro(400, 'Comprovante: anexe o PDF do repasse.');
    const comprovante = D.pdf(a.nome, a.base64);
    const { fatura } = await parcelaVisivel(ctx, ctx.corpo.id);
    return { ok: true, etapa: await D.faturas.repassar(ctx, fatura.id, { repasseEm, valor, comprovante, confirmaMenor: ctx.corpo.confirmaMenor === true, motivo: ctx.corpo.motivo }) };
  });

  // Comprovante do repasse: sai daqui, para quem enxerga a parcela no módulo de acordos (a mesma conferência das outras rotas:
  // parcela de acordo de caso trabalhista que a pessoa vê). O domínio, com { modulo: 'acordos' }, confere de novo pelos acordos
  // (acordos:ver no lugar de faturas:ver, parcela de acordo, caso que a pessoa vê) e só entrega o arquivo que está na pasta dos
  // comprovantes: assim a coordenação técnica, a advogada e o comercial do caso baixam o comprovante sem o módulo de faturas.
  app.get('/api/acordos/comprovante', { modulo: 'acordos' }, async (ctx) => {
    const { fatura } = await parcelaVisivel(ctx, ctx.q.get('id'));
    const a = await D.anexos.baixar(ctx, 'comprovante_repasse', fatura.id, { modulo: 'acordos' });
    return { arquivo: { nome: a.nome, tipo: 'application/pdf', bytes: a.bytes } };
  });

  // Aviso à advogada do caso: parcela vencida e não paga, para ela pedir a execução do acordo (página 20). Vai para os avisos
  // de "Meus prazos" dela (D.avisos.criar, que também audita avisos.criar) e para o histórico do caso.
  app.post('/api/acordos/avisar', { modulo: 'acordos', acao: 'total' }, async (ctx) => {
    ctx.exige('faturas', 'total');
    const { fatura, caso } = await parcelaVisivel(ctx, ctx.corpo.id);
    const hoje = ctx.hoje(), P = parametros(ctx);
    if (D.faturas.situacao(fatura, hoje, P.avisoDias) !== 'vencida') throw new Erro(409, 'Esta parcela não está atrasada. Atualize a tela.');
    if (!caso.advogadoId) throw new Erro(409, 'O caso desta parcela está sem advogada responsável.');
    // O aviso só vai para colaborador ativo no CRM (D.avisos.criar recusaria): quem saiu do escritório ou está bloqueado não o leria.
    if (!ctx.db.get('SELECT 1 AS ok FROM colaboradores WHERE bitrix_id = ? AND ativo = 1', caso.advogadoId)) {
      throw new Erro(409, `${caso.advogado || 'A advogada responsável por este caso'} não tem acesso ativo ao CRM, e o aviso não chegaria a ninguém. Peça à coordenação que confira a advogada responsável pelo caso.`);
    }
    return umPorVez(`aviso:${fatura.id}`, async () => {
      const ultimo = ctx.db.get(`SELECT MAX(quando) AS quando FROM auditoria WHERE acao IN (${AVISOS_A_ADVOGADA.map(() => '?').join(', ')}) AND alvo = ?`, ...AVISOS_A_ADVOGADA, `fatura:${fatura.id}`);
      if (ultimo && ultimo.quando && diaDe(ultimo.quando) === hoje) throw new Erro(409, 'A advogada já foi avisada hoje desta parcela.');
      const dias = diasEntre(fatura.vence, hoje);
      // O aviso tem até 500 caracteres: os nomes (de fora do CRM) entram cortados, e o pedido do fim nunca se perde.
      const reclamada = curta(caso.trab.reclamada);
      const texto = `Parcela ${encurtar(fatura.parcela, 20)} do acordo de ${encurtar(caso.cliente || caso.numero, 120)}${reclamada ? ` × ${encurtar(reclamada, 120)}` : ''} em atraso há ${dias} ${dias === 1 ? 'dia' : 'dias'} (venceu em ${br(fatura.vence)}, ${reais(fatura.valor)}). Avalie pedir a execução do acordo.`;
      const avisoId = ctx.db.tx(() => {
        const n = D.avisos.criar(ctx, { alvo: caso.advogadoId, texto });
        ctx.auditar('acordos.avisarAdvogada', `fatura:${fatura.id}`, { aviso: n, para: caso.advogadoId, dias });
        return n;
      });
      const avisos = [];
      try {
        await D.historico.registrar(ctx, { casoId: caso.id, funil: FUNIL, tipo: 'coordenador', titulo: `Parcela de acordo em atraso: ${caso.advogado || 'advogada'} avisada`.slice(0, 200), texto });
      } catch (e) { avisos.push('O aviso foi gravado, mas o registro no histórico do caso não.'); }
      return { ok: true, avisoId, avisos };
    });
  });

  // "Lançar remuneração como despesa": o valor é recalculado aqui (nunca vem da tela) e a pessoa nunca recebe mais que a
  // remuneração do mês: já lançada, só sai a diferença (parcela recebida depois do lançamento), como complemento.
  app.post('/api/acordos/remuneracao', { modulo: 'acordos', acao: 'total' }, async (ctx) => {
    ctx.exige('dre', 'total');
    const mes = mesDe(ctx.corpo.mes), papel = umDe(ctx.corpo.papel, ['advogado', 'comercial'], 'Papel');
    const pessoaId = String(idDe(ctx.corpo.pessoaId, 'Pessoa')), vence = dataDe(ctx.corpo.vence, 'Pagar em');
    return umPorVez(`remuneracao:${mes}:${papel}:${pessoaId}`, async () => {
      const painel = await montarPainel(ctx, mes, 0);
      const l = painel.remuneracao.linhas.find((x) => x.papel === papel && x.pessoaId === pessoaId);
      if (!l || !(l.base > 0)) throw new Erro(409, 'Não há honorários recebidos neste mês nos casos desta pessoa.');
      if (l.pct === null || !(l.valor > 0)) throw new Erro(409, 'O percentual da remuneração não está definido em Parâmetros.');
      if (l.despesa && !(l.falta > 0)) throw new Erro(409, `Esta remuneração já foi lançada como despesa ("${l.despesa.titulo}").`);
      const complemento = !!l.despesa, valor = complemento ? l.falta : l.valor;
      const id = await D.despesas.criar(ctx, {
        titulo: `Remuneração ${l.titulo} · honorários de ${porExtenso(mes)}${complemento ? ' · complemento' : ''}`, valor, vence, categoria: CATEGORIA, favorecido: l.nome,
        recorrencia: 'Não repete', competencia: mes,
        origem: complemento ? `Diferença de ${pct(l.pct)} dos honorários de ${porExtenso(mes)}: ${reais(l.lancado)} já lançados` : `${pct(l.pct)} dos honorários de acordos recebidos em ${porExtenso(mes)}`,
      });
      ctx.auditar('acordos.remuneracao', `despesa:${id}`, { mes, papel, pessoaId, base: l.base, pct: l.pct, valor, total: l.valor, ...(complemento ? { jaLancado: l.lancado } : {}), validado: l.definido });
      return { ok: true, id, valor, complemento };
    });
  });
};
