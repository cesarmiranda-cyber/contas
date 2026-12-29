/*
 * CRM DEXSATA — módulo "acordos": #acordos (Acordos, repasses e remuneração, página 20 do layout).
 * #acordos?mes=AAAA-MM troca o mês do calendário e da remuneração; #acordos?caso=<id> mostra as parcelas de um acordo;
 * #acordos?filtro=atrasadas abre o calendário só com as parcelas em atraso. Só fala com /api/acordos/….
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui, fmt = DX.fmt;

DX.css(`
.acordos-mes { display: inline-flex; align-items: center; gap: 2px; }
.acordos-sub { display: block; margin-top: 2px; font-size: 12px; font-weight: 400; line-height: 1.35; }
.acordos-fica { color: var(--vd); }
.acordos-texto { margin: 0; line-height: 1.5; }
.acordos-regras { display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
.acordos-regras > li { margin: 0; line-height: 1.45; }
.acordos-regras > li.acordos-menor { color: var(--mt); font-size: 12.5px; }
.acordos-secao { margin: 2px 0 -2px; color: var(--nv); font-size: 13px; font-weight: 700; }
.acordos-fichas { display: grid; gap: 8px; }
.acordos-anexo { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
.acordos-quem, .acordos-valor, .acordos-nome { white-space: nowrap; }
.acordos-oab h2 { color: var(--tt); }
@container tela (min-width: 1100px) {
  #acordos-calendario .dx-tabela thead th { white-space: nowrap; }
}
@container tela (max-width: 980px) {
  .acordos-quem, .acordos-nome { white-space: normal; }
}
`);

let d = null;            // o painel aberto (resposta de /api/acordos/painel)
let filtro = '';         // pílula do calendário
let anexo = null;        // comprovante escolhido no modal do repasse
let pendente = null;     // parcela do modal do repasse

const FILTROS = [
  { id: '', rotulo: 'Todas' }, { id: 'atrasadas', rotulo: 'Atrasadas', tom: 'vermelho' },
  { id: 'receber', rotulo: 'A receber', tom: 'laranja' }, { id: 'recebidas', rotulo: 'Recebidas', tom: 'verde' },
];
const ABERTAS = ['a_vencer', 'vence_em_breve', 'vencida'], RECEBIDAS = ['aguardando_repasse', 'paga'];
const NO_FILTRO = {
  '': () => true,
  atrasadas: (p) => p.situacao === 'vencida',
  receber: (p) => p.situacao === 'a_vencer' || p.situacao === 'vence_em_breve',
  recebidas: (p) => RECEBIDAS.includes(p.situacao),
};
const SITUACAO_DO_ACORDO = {
  atrasado: ['Parcela em atraso', 'vermelho'], repasse: ['Repasse pendente', 'laranja'], em_dia: ['Em dia', 'azul'],
  faltam_parcelas: ['Parcelas não lançadas', 'cinza'], quitado: ['Quitado', 'verde'],
};

// ---------- formatos ----------
const pctTxt = (v) => (typeof v === 'number' && Number.isFinite(v) ? fmt.pct(v, Number.isInteger(v) ? 0 : Number.isInteger(v * 10) ? 1 : 2) : '—');
// Parâmetro que o escritório ainda não gravou em Parâmetros: vale o padrão, entre colchetes, como no documento.
const param = (texto, definido) => (definido ? texto : `[${texto}]`);
const reais = (v) => fmt.dinheiro(v);
const redondo = (v) => fmt.dinheiro(v, Number.isInteger(v) ? 0 : 2);
const emReais = (v) => fmt.dinheiro(v).replace(/^R\$\s*/, '');          // valor inicial de campo de dinheiro, sem o "R$"
const nomeDoMes = (mes) => (d && mes.slice(0, 4) === d.hoje.slice(0, 4) ? fmt.mes(mes).replace(/ de \d{4}$/, '') : fmt.mes(mes));
// A reclamada sem o sufixo societário (Ltda., S/A, ME, EPP, EIRELI), como aparece no calendário da página 20. O nome vem do
// Bitrix24 sem limite de tamanho: a expressão só começa no início do texto ou logo depois de um caractere que não é separador
// (que volta pelo $1), e o custo fica linear — sem isso, um nome com dezenas de milhares de vírgulas e espaços trava a tela.
const curta = (r) => String(r || '').replace(/(^|[^\s,])[\s,]+(ltda|s\/?a|s\.a\.?|me|epp|eireli)\.?$/i, '$1').trim();
const valor = (v) => H`<span class="acordos-valor dx-num">${reais(v)}</span>`;
const acordoTxt = (a) => (a && a.valor ? `${redondo(a.valor)} · ${a.parcelas === 1 ? 'à vista' : `${a.parcelas}x`}` : '—');
const dias = (n) => fmt.plural(n, 'dia');
const dataCompleta = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : '');

function chipDaParcela(p) {
  if (p.situacao === 'vencida') return ui.chip(`Atrasada ${dias(p.diasAtraso)}`, 'vermelho');
  if (RECEBIDAS.includes(p.situacao)) return ui.chip(`Recebida ${fmt.data(p.recebidoEm)}`, 'verde');
  return ui.chip('A receber', 'laranja');
}
function situacaoDoRepasse(p) {
  if (p.repasseEm) return H`<small class="acordos-sub dx-mt">repassado ${fmt.data(p.repasseEm)}</small>`;
  if (p.repasseAtrasado) return H`<small class="acordos-sub t-vermelho dx-cor">atrasado ${dias(p.repasseAtrasado)}</small>`;
  if (p.prazoRepasse) return H`<small class="acordos-sub dx-mt">repassar até ${fmt.data(p.prazoRepasse)}</small>`;
  return '';
}
const todas = () => {
  const m = new Map();
  for (const p of [...d.calendario, ...d.repasses.pendentes, ...d.repasses.feitos, ...(d.foco ? d.foco.parcelas : [])]) m.set(String(p.id), p);
  return m;
};
async function depois(texto) {
  DX.fecharModais();
  DX.aviso(texto);
  await DX.recarregar();
}

// ---------- topo ----------
function cabecalho() {
  const acoes = [ui.botao({ rotulo: 'Exportar (Excel)', icone: 'planilha', acao: 'acordos.exportar' })];
  if (d.pode.registrar) acoes.push(ui.botao({ rotulo: '+ Registrar acordo', tipo: 'primario', acao: 'acordos.registrar', dados: d.foco && d.foco.podeRegistrar ? { caso: d.foco.caso.id } : {} }));
  return ui.cabecalho({
    sobre: d.proprios ? 'Tese trabalhista · os seus casos' : 'Tese trabalhista · financeiro, diretor e coordenadores',
    titulo: 'Acordos, repasses e remuneração',
    sub: 'Parcelas recebidas das reclamadas, repasse mensal aos clientes e remuneração sobre os honorários',
    acoes: ui.fila(acoes),
  });
}

function indicadores() {
  const k = d.indicadores, P = d.parametros, mes = nomeDoMes(d.mes);
  const cliente = P.honorariosPct === null ? null : 100 - P.honorariosPct;
  const prazo = P.repasseDias === null ? '' : `até ${param(P.repasseDias, P.repasseDefinido)} ${P.repasseDias === 1 ? 'dia' : 'dias'} após receber`;
  return ui.kpis([
    { rotulo: 'Acordos ativos', valor: fmt.numero(k.acordosAtivos), acao: d.foco ? null : 'acordos.verLista' },
    { rotulo: `A receber em ${mes}`, valor: reais(k.aReceber), sub: 'das reclamadas' },
    { rotulo: 'Repasse aos clientes', valor: reais(k.repasse), sub: DX.juntar([cliente === null ? '' : param(pctTxt(cliente), P.honorariosDefinido), prazo], ' · ') },
    { rotulo: 'Honorários do mês', valor: reais(k.honorarios), sub: P.honorariosPct === null ? 'do recebido' : `${param(pctTxt(P.honorariosPct), P.honorariosDefinido)} do recebido`, tom: 'verde', realce: 'forte' },
    { rotulo: 'Parcelas atrasadas', valor: fmt.numero(k.atrasadas), tom: k.atrasadas ? 'vermelho' : 'verde', realce: k.atrasadas > 0, acao: k.atrasadas ? 'acordos.atrasadas' : null },
  ]);
}

// ---------- calendário ----------
function colunasDasParcelas(comCaso) {
  return [
    comCaso && { rotulo: 'Cliente', celula: (p) => H`<b class="acordos-nome">${p.cliente || p.numero}</b>` },
    comCaso && { rotulo: 'Reclamada', celula: (p) => curta(p.reclamada) || '—' },
    comCaso && { rotulo: 'Acordo', celula: (p) => H`<span class="acordos-valor">${acordoTxt(p.acordo)}</span>` },
    { rotulo: 'Vencimento · parcela', celula: (p) => H`<span class="acordos-valor">${fmt.data(p.vence)} · ${p.parcela}</span>` },
    { rotulo: 'Valor', celula: (p) => valor(p.valor) },
    { rotulo: 'Repasse ao cliente', celula: (p) => H`${valor(p.repasse)}${situacaoDoRepasse(p)}` },
    { rotulo: 'Honorários', celula: (p) => valor(p.honorarios) },
    { rotulo: 'Situação', celula: chipDaParcela },
  ].filter(Boolean);
}
const linhaDaParcela = (p) => ({ acao: 'acordos.parcela', dados: { id: p.id } });

function vazioDoCalendario() {
  const mes = nomeDoMes(d.mes);
  if (d.calendario.length) {
    const textos = { atrasadas: `Nenhuma parcela em atraso no calendário de ${mes}.`, receber: `Nenhuma parcela a receber em ${mes}.`, recebidas: `Nenhuma parcela de ${mes} foi recebida ainda.` };
    return ui.vazio(textos[filtro] || 'Nenhuma parcela neste filtro.', { acoes: ui.botao({ rotulo: 'Ver todas', acao: 'acordos.filtro', dados: { id: '' }, pequeno: true }) });
  }
  return ui.vazio(`Nenhuma parcela de acordo vence em ${mes}. As parcelas aparecem aqui quando um acordo é registrado no caso trabalhista (botão “+ Registrar acordo”): cada parcela entra no mês do seu vencimento.`,
    { titulo: 'Sem parcelas neste mês', icone: 'calendario' });
}
function cartaoCalendario() {
  const lista = d.calendario.filter(NO_FILTRO[filtro] || NO_FILTRO['']);
  const mes = H`<span class="acordos-mes">${ui.botao({ rotulo: `‹ ${fmt.mesCurto(d.mesAnterior)}`, titulo: `Ver ${fmt.mes(d.mesAnterior)}`, href: DX.rota('acordos', { mes: d.mesAnterior }), tipo: 'texto', pequeno: true })}${d.mes !== d.mesAtual ? ui.botao({ rotulo: 'Mês atual', href: DX.rota('acordos'), tipo: 'texto', pequeno: true }) : ''}${ui.botao({ rotulo: `${fmt.mesCurto(d.mesSeguinte)} ›`, titulo: `Ver ${fmt.mes(d.mesSeguinte)}`, href: DX.rota('acordos', { mes: d.mesSeguinte }), tipo: 'texto', pequeno: true })}</span>`;
  return ui.cartao({
    titulo: `Calendário de parcelas · ${nomeDoMes(d.mes)}`,
    sub: d.mes === d.mesAtual && d.calendario.some((p) => p.vence.slice(0, 7) < d.mes) ? 'Inclui as parcelas de meses anteriores que seguem em atraso.' : '',
    acoes: ui.fila([mes, ui.pilulas(FILTROS, filtro, 'acordos.filtro')]),
    corpo: lista.length ? ui.tabela({ colunas: colunasDasParcelas(true), linhas: lista, linha: linhaDaParcela, altura: false }) : vazioDoCalendario(),
  });
}

// ---------- um acordo (?caso=) ----------
function cartaoFoco() {
  const f = d.foco, k = f.caso, a = f.acordo;
  const links = ui.fila([
    ui.botao({ rotulo: 'Voltar ao calendário', icone: 'calendario', href: DX.rota('acordos'), tipo: 'texto', pequeno: true }),
    DX.podeAbrir('trabalhista') ? ui.botao({ rotulo: 'Abrir a pasta trabalhista', icone: 'pasta', href: DX.rota('trabalhista', k.id), tipo: 'texto', pequeno: true }) : null,
    f.podeCancelar ? ui.botao({ rotulo: 'Cancelar acordo', tipo: 'perigo', pequeno: true, acao: 'acordos.cancelar' }) : null,
  ]);
  const titulo = `Parcelas do acordo · ${k.cliente || k.numero}`;
  const sub = DX.juntar([k.numero, k.reclamada, a ? `${acordoTxt(a)} · honorários de ${pctTxt(a.perc)}` : '', k.advogado], ' · ');
  if (!a) {
    const texto = f.podeRegistrar
      ? 'Este caso ainda não tem acordo registrado. Registre o valor, o número de parcelas e o primeiro vencimento: as parcelas entram em Faturas e cobrança e aparecem aqui.'
      : k.etapa === 'Protocolada · processo ativo'
        ? 'Este caso ainda não tem acordo registrado. A diretoria ou o financeiro registra o acordo quando ele é fechado.'
        : `Este caso não tem acordo registrado. O acordo é registrado no caso com o processo ativo (“Protocolada · processo ativo”); este está em “${k.etapa}”.`;
    return ui.cartao({ titulo, sub, acoes: links, corpo: ui.vazio(texto, { titulo: 'Sem acordo', icone: 'dinheiro', acoes: f.podeRegistrar ? ui.botao({ rotulo: '+ Registrar acordo', tipo: 'primario', acao: 'acordos.registrar', dados: { caso: k.id } }) : null }) });
  }
  return ui.cartao({
    titulo, sub, acoes: links,
    corpo: ui.pilha([
      ui.fatos([
        { rotulo: 'Acordo', valor: reais(a.valor), sub: `${fmt.plural(a.parcelas, 'parcela')} · honorários de ${pctTxt(a.perc)}` },
        { rotulo: 'Recebidas', valor: `${a.recebidas} de ${a.parcelas}`, sub: a.lancadas !== a.parcelas ? `${fmt.plural(a.lancadas, 'parcela lançada', 'parcelas lançadas')} em Faturas` : 'todas lançadas em Faturas' },
        { rotulo: 'Próxima parcela', valor: a.proxima ? fmt.data(a.proxima.vence) : '—', sub: a.proxima ? `${a.proxima.parcela} · ${reais(a.proxima.valor)}` : 'nenhuma em aberto' },
        { rotulo: 'Situação', valor: (SITUACAO_DO_ACORDO[a.situacao] || ['—'])[0] },
      ]),
      f.parcelas.length ? ui.tabela({ colunas: colunasDasParcelas(false), linhas: f.parcelas, linha: linhaDaParcela, altura: false })
        : ui.vazio('Nenhuma parcela deste acordo foi lançada em Faturas e cobrança.'),
    ]),
  });
}

// ---------- remuneração ----------
// Embaixo do valor (a página 20 tem só quatro colunas): a despesa já lançada ou o botão que lança. Parcela recebida depois do
// lançamento aumenta a remuneração do mês: a diferença aparece e se lança à parte.
function despesaDaLinha(l) {
  const lancar = (rotulo) => (d.pode.lancar ? H`<span class="acordos-sub">${ui.botao({ rotulo, acao: 'acordos.lancar', dados: { papel: l.papel, pessoa: l.pessoaId }, tipo: 'texto', pequeno: true })}</span>` : '');
  if (l.despesa) {
    const chip = H`<span class="acordos-sub">${ui.chip(`Despesa lançada · ${l.despesa.etapa}`, l.despesa.etapa === 'Paga' ? 'verde' : 'azul')}</span>`;
    if (!(l.falta > 0)) return chip;
    return H`${chip}<small class="acordos-sub t-laranja dx-cor">lançados ${reais(l.lancado)} · faltam ${reais(l.falta)}</small>${lancar('Lançar a diferença')}`;
  }
  return l.valor > 0 ? lancar('Lançar como despesa') : '';
}
function cartaoRemuneracao() {
  const r = d.remuneracao, P = d.parametros, mes = nomeDoMes(d.mes);
  const titulo = `Remuneração sobre os honorários · ${mes}`;
  const sub = 'Base: honorários das parcelas recebidas no mês. Definir se o “lucro” desconta impostos e custos.';
  if (!r.linhas.length) {
    const regra = `${param(pctTxt(P.remAdvogadaPct), P.remAdvogadaDefinido)} do lucro dos honorários para a advogada do caso e ${param(pctTxt(P.remComercialPct), P.remComercialDefinido)} para o comercial`;
    const texto = d.proprios
      ? `Nenhuma parcela de acordo de caso seu foi recebida em ${mes}. A sua remuneração aparece aqui quando uma parcela é recebida: ${regra}.`
      : `Nenhuma parcela de acordo foi recebida em ${mes}. A remuneração aparece aqui quando uma parcela é recebida: ${regra}.`;
    return ui.cartao({ titulo, sub, corpo: ui.vazio(texto, { icone: 'dinheiro' }) });
  }
  const validar = r.linhas.some((l) => l.validar);
  const colunas = [
    { rotulo: 'Quem', forte: true, celula: (l) => H`<span class="acordos-quem">${l.nome} · ${l.rotulo}</span>` },
    { rotulo: 'Regra', celula: (l) => H`${l.pct === null ? 'percentual não definido' : `${param(pctTxt(l.pct), l.definido)} do lucro dos honorários`}${l.validar ? H` ${ui.chip('validar', 'laranja')}` : ''}` },
    { rotulo: 'Base', alinhar: 'direita', celula: (l) => valor(l.base) },
    { rotulo: 'Valor', alinhar: 'direita', celula: (l) => H`<b>${valor(l.valor)}</b>${despesaDaLinha(l)}` },
  ];
  // "Fica no escritório" é a última linha da tabela, como na página 20 (advogada e comercial não a veem).
  const linhas = r.escritorio === null ? r.linhas
    : [...r.linhas, { celulas: ['Fica no escritório', H``, H``, H`<span class="acordos-valor dx-num acordos-fica">${reais(r.escritorio)}</span>`], forte: true }];
  const parametros = DX.eu && DX.eu.perfil === 'diretor' ? H` ${ui.botao({ rotulo: 'Abrir Parâmetros', href: DX.rota('perfis', 'parametros'), tipo: 'texto', pequeno: true })}` : '';
  return ui.cartao({
    titulo, sub,
    corpo: ui.pilha([
      ui.tabela({ colunas, linhas, altura: false }),
      validar ? ui.nota(H`Percentual a validar pela diretoria em Parâmetros.${parametros}`, 'laranja') : null,
    ]),
  });
}

// ---------- atenção e repasses ----------
function fichaDoRepasse(p) {
  return ui.ficha({
    titulo: p.cliente || p.numero,
    texto: `Parcela ${p.parcela} · ${reais(p.repasse)} · recebida ${fmt.data(p.recebidoEm)}`,
    rodape: p.repasseAtrasado ? `Repasse atrasado ${dias(p.repasseAtrasado)} (prazo: ${fmt.data(p.prazoRepasse)})` : p.prazoRepasse ? `Repassar até ${fmt.data(p.prazoRepasse)}` : '',
    tom: p.repasseAtrasado ? 'vermelho' : null,
    acoes: d.pode.repassar ? ui.botao({ rotulo: 'Registrar repasse', acao: 'acordos.repasse', dados: { id: p.id }, pequeno: true }) : null,
  });
}
function cartaoAtencao() {
  const P = d.parametros, atrasados = d.repasses.pendentes.filter((p) => p.repasseAtrasado > 0);
  const prazo = P.repasseDias === null ? 'do prazo de repasse' : `de ${param(P.repasseDias, P.repasseDefinido)} ${P.repasseDias === 1 ? 'dia' : 'dias'} do recebimento`;
  return ui.cartao({
    titulo: 'Atenção · OAB', tom: 'laranja', classe: 'acordos-oab',
    corpo: ui.pilha([
      H`<p class="acordos-texto">Pagar a quem não é advogado um percentual dos honorários pode ser visto como partilha de honorários (Estatuto da OAB, art. 34, III). Validar o modelo do comercial com o jurídico antes de usar.</p>`,
      atrasados.length
        ? H`<p class="acordos-texto"><b>${atrasados.length === 1 ? 'Um repasse ao cliente passou' : `${atrasados.length} repasses aos clientes passaram`} ${prazo}:</b></p><div class="acordos-fichas">${atrasados.map(fichaDoRepasse)}</div>`
        : H`<p class="acordos-texto dx-mt">Nenhum repasse aos clientes passou ${prazo}.</p>`,
    ]),
  });
}
function cartaoRepasses() {
  const { pendentes, feitos } = d.repasses, mes = nomeDoMes(d.mes);
  const emDia = pendentes.filter((p) => !p.repasseAtrasado);
  const feito = (p) => ui.ficha({
    titulo: p.cliente || p.numero,
    texto: `Parcela ${p.parcela} · ${reais(p.repasse)} · repassado ${fmt.data(p.repasseEm)}`,
    acoes: p.comprovante ? ui.botao({ rotulo: 'Comprovante', icone: 'baixar', acao: 'acordos.comprovante', dados: { id: p.id }, pequeno: true }) : H`<span class="dx-mt dx-pq">sem comprovante no CRM</span>`,
  });
  const atrasados = pendentes.length - emDia.length;
  return ui.cartao({
    titulo: 'Repasses aos clientes',
    corpo: ui.pilha([
      H`<ul class="acordos-regras">
        <li>Feitos da conta de terceiros, com o comprovante em PDF guardado no Drive do escritório (Financeiro › Comprovantes).</li>
        <li>${ui.naoConectado('whatsapp', 'A IA ainda não avisa o cliente quando o repasse é feito: por enquanto, avise o cliente à mão.')}</li>
        <li class="acordos-menor">${d.pode.avisar ? 'Parcela atrasada: abra a parcela no calendário e use “Avisar a advogada”, para ela pedir a execução do acordo.' : 'Parcela atrasada: a diretoria ou o financeiro avisa a advogada do caso, para ela pedir a execução do acordo.'}</li>
      </ul>`,
      H`<p class="acordos-secao">Aguardando repasse</p>`,
      emDia.length ? H`<div class="acordos-fichas">${emDia.map(fichaDoRepasse)}</div>${atrasados ? H`<p class="dx-mt dx-pq acordos-texto">Mais ${atrasados} fora do prazo, em “Atenção · OAB”.</p>` : ''}`
        : atrasados ? H`<p class="dx-mt dx-pq acordos-texto">Só os ${atrasados === 1 ? 'que está' : `${atrasados} que estão`} fora do prazo, em “Atenção · OAB”.</p>`
          : ui.vazio('Nenhuma parcela recebida aguardando repasse. Quando o recebimento de uma parcela é registrado, a parte do cliente aparece aqui até o repasse ser feito.'),
      H`<p class="acordos-secao">Feitos em ${mes}</p>`,
      feitos.length ? H`<div class="acordos-fichas">${feitos.map(feito)}</div>` : ui.vazio(`Nenhum repasse feito em ${mes}. Cada repasse registrado, com o comprovante, aparece aqui.`),
    ]),
  });
}

// ---------- acordos ----------
function cartaoAcordos() {
  const colunas = [
    { rotulo: 'Cliente', celula: (a) => H`<b class="acordos-nome">${a.cliente || a.numero}</b><small class="acordos-sub dx-mt">${a.numero}</small>` },
    { rotulo: 'Reclamada', celula: (a) => curta(a.reclamada) || '—' },
    { rotulo: 'Acordo', celula: (a) => H`<span class="acordos-valor">${acordoTxt(a)}</span>` },
    { rotulo: 'Recebidas', celula: (a) => H`${a.recebidas}/${a.parcelas}${ui.progresso(a.recebidas, a.parcelas || 1, a.situacao === 'atrasado' ? 'vermelho' : 'verde')}` },
    { rotulo: 'Honorários', celula: (a) => pctTxt(a.perc) },
    { rotulo: 'Próxima parcela', celula: (a) => (a.proxima ? H`<span class="acordos-valor">${fmt.data(a.proxima.vence)} · ${a.proxima.parcela}</span><small class="acordos-sub dx-mt">${reais(a.proxima.valor)}</small>` : '—') },
    { rotulo: 'Situação', celula: (a) => { const s = SITUACAO_DO_ACORDO[a.situacao] || ['—', 'cinza']; return ui.chip(s[0], s[1]); } },
  ];
  return H`<div id="acordos-lista">${ui.cartao({
    titulo: 'Acordos',
    sub: 'Casos trabalhistas com acordo: valor, parcelas recebidas, honorários e próxima parcela. Clique para ver as parcelas.',
    corpo: d.acordos.length ? ui.tabela({ colunas, linhas: d.acordos, linha: (a) => ({ acao: 'acordos.caso', dados: { id: a.casoId } }), altura: false })
      : ui.vazio(d.proprios
        ? 'Nenhum caso seu tem acordo registrado. Quando a diretoria ou o financeiro registra o acordo de um caso seu, ele aparece aqui com as parcelas.'
        : 'Nenhum acordo registrado. Os acordos aparecem aqui quando são registrados no caso trabalhista com processo ativo (botão “+ Registrar acordo”).', { icone: 'dinheiro' }),
  })}</div>`;
}

function tela() {
  return ui.pilha([
    cabecalho(),
    indicadores(),
    d.foco ? cartaoFoco() : H`<div id="acordos-calendario">${cartaoCalendario()}</div>`,
    ui.duas([cartaoRemuneracao()], [cartaoAtencao(), cartaoRepasses()]),
    d.foco ? null : cartaoAcordos(),
  ]);
}

DX.tela('acordos', {
  titulo: 'Acordos, repasses e remuneração',
  abrir: async ({ q }) => {
    const caso = /^[1-9]\d{0,14}$/.test(String(q.caso || '')) ? q.caso : '';
    const mes = /^\d{4}-\d{2}$/.test(String(q.mes || '')) ? q.mes : '';
    d = await DX.api(DX.url('/api/acordos/painel', { mes, caso }));
    filtro = Object.prototype.hasOwnProperty.call(NO_FILTRO, String(q.filtro || '')) ? String(q.filtro || '') : '';
    if (d.foco) DX.titulo(`${d.foco.caso.cliente || d.foco.caso.numero} · Acordos`);
    return tela();
  },
});

// ---------- ações ----------
DX.acao('acordos.filtro', ({ id }) => {
  filtro = Object.prototype.hasOwnProperty.call(NO_FILTRO, String(id || '')) ? String(id || '') : '';
  if (document.querySelector('#acordos-calendario')) DX.montar('#acordos-calendario', cartaoCalendario());
  else DX.ir(DX.rota('acordos', { filtro }));
});
DX.acao('acordos.caso', ({ id }) => DX.ir(DX.rota('acordos', { caso: id })));
// O indicador de atrasadas abre o calendário do mês corrente, que é o que junta as atrasadas de todos os meses.
DX.acao('acordos.atrasadas', () => {
  if (d.foco || d.mes !== d.mesAtual || !document.querySelector('#acordos-calendario')) { DX.ir(DX.rota('acordos', { filtro: 'atrasadas' })); return; }
  filtro = 'atrasadas';
  DX.montar('#acordos-calendario', cartaoCalendario());
  document.querySelector('#acordos-calendario').scrollIntoView({ block: 'start' });
});
DX.acao('acordos.verLista', () => {
  const lista = document.querySelector('#acordos-lista');
  if (lista) lista.scrollIntoView({ block: 'start' });
});

DX.acao('acordos.parcela', ({ id }) => {
  const p = todas().get(String(id));
  if (!p) return;
  const aberta = ABERTAS.includes(p.situacao);
  const botoes = [];
  if (aberta && d.pode.receber) botoes.push(ui.botao({ rotulo: 'Registrar recebimento', tipo: 'primario', icone: 'dinheiro', acao: 'acordos.receber', dados: { id: p.id } }));
  if (p.situacao === 'vencida' && d.pode.avisar && p.advogadoId) {
    botoes.push(ui.botao({ rotulo: 'Avisar a advogada', icone: 'sino', acao: 'acordos.avisar', dados: { id: p.id },
      confirma: `Avisar ${p.advogado || 'a advogada do caso'} que a parcela ${p.parcela} está em atraso há ${dias(p.diasAtraso)}, para pedir a execução do acordo? O aviso aparece em “Meus prazos” e no histórico do caso.` }));
  }
  if (p.situacao === 'aguardando_repasse' && d.pode.repassar) botoes.push(ui.botao({ rotulo: 'Registrar repasse ao cliente', tipo: 'primario', icone: 'enviar', acao: 'acordos.repasse', dados: { id: p.id } }));
  if (p.comprovante) botoes.push(ui.botao({ rotulo: 'Baixar comprovante', icone: 'baixar', acao: 'acordos.comprovante', dados: { id: p.id } }));
  if (d.pode.receber && p.recebidoEm) {
    const que = p.repasseEm ? 'repasse' : 'recebimento';
    botoes.push(ui.botao({ rotulo: `Desfazer ${que}`, tipo: 'perigo', acao: 'acordos.desfazer', dados: { id: p.id, que } }));
  }
  if (!d.foco || d.foco.caso.id !== p.casoId) botoes.push(ui.botao({ rotulo: 'Ver as parcelas do acordo', icone: 'seta', tipo: 'texto', acao: 'acordos.caso', dados: { id: p.casoId } }));
  const linhas = [
    p.recebidoEm ? `Recebida em ${fmt.data(p.recebidoEm)}${p.valorPago && p.valorPago !== p.valor ? `, ${reais(p.valorPago)}` : ''}.` : '',
    p.repasseEm ? `Repassada ao cliente em ${fmt.data(p.repasseEm)}${p.comprovante ? ', com comprovante' : ''}.` : '',
    p.prazoRepasse && !p.repasseEm ? `Repasse até ${fmt.data(p.prazoRepasse)}${p.repasseAtrasado ? ` (atrasado ${dias(p.repasseAtrasado)})` : ''}.` : '',
    p.avisadaEm ? `Advogada avisada do atraso em ${fmt.dataHora(p.avisadaEm)}.` : '',
  ].filter(Boolean);
  DX.modal(`Parcela ${p.parcela} · ${p.cliente || p.numero}`, ui.pilha([
    H`<p class="dx-mt acordos-texto">${DX.juntar([p.numero, p.reclamada, p.advogado], ' · ')}</p>`,
    ui.fatos([
      { rotulo: 'Vencimento', valor: fmt.data(p.vence), sub: `acordo de ${acordoTxt(p.acordo)}` },
      { rotulo: 'Valor', valor: reais(p.valor) },
      { rotulo: 'Honorários', valor: reais(p.honorarios), sub: p.acordo && p.acordo.perc ? pctTxt(p.acordo.perc) : '' },
      { rotulo: 'Repasse ao cliente', valor: reais(p.repasse) },
    ]),
    ui.fila([chipDaParcela(p)]),
    linhas.length ? H`<ul class="acordos-regras">${linhas.map((t) => H`<li>${t}</li>`)}</ul>` : null,
    !d.pode.receber && (aberta || p.situacao === 'aguardando_repasse') ? H`<p class="dx-mt dx-pq acordos-texto">Só a diretoria e o financeiro registram recebimentos e repasses.</p>` : null,
    botoes.length ? ui.fila(botoes) : null,
  ]), { largura: 'media' });
});

// Valor menor que o devido (parcela ou repasse): o servidor recusa com "Falta R$ …" (409); aqui a pessoa confirma e diz por quê.
// O CRM não refaz a divisão entre honorários e cliente: isso é decisão do escritório.
const ehFalta = (e) => !!e && e.status === 409 && /^Falta R\$/.test(e.message);
async function confirmarMenor(titulo, botao, rota, corpo, falta) {
  let feito = null;
  await DX.perguntar(titulo, [
    { nome: 'motivo', rotulo: 'Motivo', tipo: 'area', obrigatorio: true, min: 10, max: 500, linhas: 3, ajuda: 'Fica no histórico do caso.' },
  ], { botao, perigo: true, cancelar: 'Voltar', texto: falta.replace(/ Confirme e escreva o motivo\.$/, ''),
    enviar: async (v) => { feito = await DX.api(rota, Object.assign({}, corpo, { confirmaMenor: true, motivo: v.motivo })); } });
  return feito;
}
DX.acao('acordos.desfazer', async ({ id, que }) => {
  const p = todas().get(String(id));
  if (!p) return;
  const repasse = que === 'repasse', nome = repasse ? 'repasse' : 'recebimento';
  let feito = null;
  await DX.perguntar(`Desfazer ${nome} · parcela ${p.parcela}`, [
    { nome: 'motivo', rotulo: 'Motivo', tipo: 'area', obrigatorio: true, min: 10, max: 1000, linhas: 3, ajuda: 'Fica no histórico do caso.' },
  ], {
    botao: `Desfazer ${nome}`, perigo: true, cancelar: 'Voltar',
    texto: repasse
      ? `${p.cliente || p.numero} · ${reais(p.repasse)} em ${fmt.data(p.repasseEm)}. A parcela volta a aguardar o repasse ao cliente. O comprovante sai do CRM, mas o arquivo continua no Drive.`
      : `${p.cliente || p.numero} · ${reais(p.valorPago || p.valor)} em ${fmt.data(p.recebidoEm)}. A parcela volta a ficar em aberto, a vencer ou atrasada pela data, sem data nem valor de recebimento.`,
    enviar: async (v) => { feito = await DX.api(repasse ? '/api/acordos/desfazer-repasse' : '/api/acordos/desfazer-recebimento', { id: p.id, motivo: v.motivo }); },
  });
  if (!feito) return;
  await depois(repasse ? 'Repasse desfeito: a parcela aguarda o repasse ao cliente.' : 'Recebimento desfeito: a parcela voltou a ficar em aberto.');
  for (const a of feito.avisos || []) DX.aviso(a, true);
});
DX.acao('acordos.cancelar', async () => {
  const f = d.foco;
  if (!f || !f.acordo) return;
  let feito = null;
  await DX.perguntar('Cancelar acordo', [
    { nome: 'motivo', rotulo: 'Motivo', tipo: 'area', obrigatorio: true, min: 10, max: 500, linhas: 3, ajuda: 'Fica no histórico do caso.' },
  ], {
    botao: 'Cancelar acordo', perigo: true, cancelar: 'Voltar',
    texto: `${f.caso.cliente || f.caso.numero} · ${acordoTxt(f.acordo)}. As parcelas em aberto são canceladas em Faturas e o acordo sai do caso. Depois dá para registrar o acordo de novo.`,
    enviar: async (v) => { feito = await DX.api('/api/acordos/cancelar', { casoId: f.caso.id, motivo: v.motivo }); },
  });
  if (feito) await depois(['Acordo cancelado.', ...(feito.avisos || [])].join(' '));
});

DX.acao('acordos.receber', async ({ id }) => {
  const p = todas().get(String(id));
  if (!p) return;
  let feito = null, falta = null, corpo = null;
  await DX.perguntar(`Registrar recebimento · parcela ${p.parcela}`, [
    { nome: 'pagoEm', rotulo: 'Recebido em', tipo: 'data', obrigatorio: true, valor: d.hoje, max: d.hoje },
    { nome: 'valorPago', rotulo: 'Valor recebido', tipo: 'dinheiro', obrigatorio: true, valor: emReais(p.valor) },
  ], {
    botao: 'Registrar recebimento',
    texto: `${p.cliente || p.numero} · ${p.reclamada || 'reclamada'} · vencimento ${fmt.data(p.vence)}. Os honorários (${reais(p.honorarios)}) ficam no escritório; o restante aguarda o repasse ao cliente.`,
    enviar: async (v) => {
      corpo = { id: p.id, pagoEm: v.pagoEm, valorPago: v.valorPago };
      try { feito = await DX.api('/api/acordos/receber', corpo); } catch (e) { if (!ehFalta(e)) throw e; falta = e.message; }
    },
  });
  if (falta) feito = await confirmarMenor(`Recebido a menos · parcela ${p.parcela}`, 'Registrar assim mesmo', '/api/acordos/receber', corpo, falta);
  if (feito) await depois(feito.etapa === 'Paga' ? 'Recebimento registrado. A parcela foi encerrada.' : 'Recebimento registrado. A parcela aguarda o repasse ao cliente.');
});

DX.acao('acordos.avisar', async ({ id }) => {
  const r = await DX.api('/api/acordos/avisar', { id });
  await depois((r.avisos && r.avisos[0]) || 'Advogada avisada.');
});

function mostrarAnexo() {
  DX.montar('#acordos-anexo', anexo
    ? H`${ui.chip(`${anexo.nome} · ${fmt.tamanho(anexo.tamanho)}`, 'verde')}${ui.botao({ rotulo: 'Trocar o PDF', acao: 'acordos.anexar', tipo: 'texto', pequeno: true })}`
    : H`${ui.botao({ rotulo: 'Escolher o PDF', icone: 'anexo', acao: 'acordos.anexar', pequeno: true })}<span class="dx-mt dx-pq">Nenhum arquivo escolhido.</span>`);
}
DX.acao('acordos.repasse', ({ id }) => {
  const p = todas().get(String(id));
  if (!p) return;
  pendente = p;
  anexo = null;
  DX.modal(`Registrar repasse ao cliente · parcela ${p.parcela}`, H`<form data-f="acordos.repassar" class="dx-pilha">
    <p class="dx-mt acordos-texto">${p.cliente || p.numero} · recebida em ${fmt.data(p.recebidoEm)} (${reais(p.valorPago || p.valor)}).${p.prazoRepasse ? ` Repasse até ${fmt.data(p.prazoRepasse)}.` : ''}</p>
    ${ui.campos([
      { nome: 'repasseEm', rotulo: 'Repasse feito em', tipo: 'data', obrigatorio: true, valor: d.hoje, min: p.recebidoEm || null, max: d.hoje },
      { nome: 'valor', rotulo: 'Valor repassado', tipo: 'dinheiro', obrigatorio: true, valor: emReais(p.repasse) },
    ], { colunas: 2 })}
    <div class="dx-campo"><span class="dx-rotulo">Comprovante da transferência (PDF)</span><div class="acordos-anexo" id="acordos-anexo"></div></div>
    ${ui.nota('O comprovante fica no Drive do escritório (Financeiro › Comprovantes) e a parcela é encerrada como paga.')}
    ${ui.fila([ui.botao({ rotulo: 'Registrar repasse', tipo: 'primario', enviar: true })], { fim: true })}
  </form>`, { largura: 'media' });
  mostrarAnexo();
});
DX.acao('acordos.anexar', async () => {
  const a = await DX.arquivo({ aceitar: '.pdf', maxMB: 10 });
  if (!a) return;
  anexo = a;
  mostrarAnexo();
});
DX.form('acordos.repassar', async (c) => {
  if (!pendente) return;
  if (!anexo) { DX.aviso('Anexe o comprovante do repasse em PDF.', true); return; }
  const corpo = { id: pendente.id, repasseEm: c.repasseEm, valor: c.valor, comprovante: { nome: anexo.nome, base64: anexo.base64 } };
  try { await DX.api('/api/acordos/repassar', corpo); } catch (e) {
    if (!ehFalta(e)) throw e;
    if (!(await confirmarMenor('Repasse menor que o devido', 'Registrar assim mesmo', '/api/acordos/repassar', corpo, e.message))) return;
  }
  pendente = null;
  anexo = null;
  await depois('Repasse registrado, com o comprovante.');
});

DX.acao('acordos.comprovante', async ({ id }) => {
  await DX.baixar(DX.url('/api/acordos/comprovante', { id }));
});

DX.acao('acordos.registrar', ({ caso }) => {
  const P = d.parametros;
  const opcoes = d.casosSemAcordo.map((k) => ({ valor: String(k.id), rotulo: DX.juntar([k.cliente || k.numero, k.reclamada, k.numero], ' · ') }));
  if (!opcoes.length) {
    DX.modal('Registrar acordo', ui.vazio('Nenhum caso pode receber acordo agora. O acordo é registrado no caso trabalhista com o processo ativo (“Protocolada · processo ativo”) que ainda não tem acordo nem parcelas lançadas.', { titulo: 'Sem caso para registrar', icone: 'dinheiro' }), { largura: 'media' });
    return;
  }
  DX.modal('Registrar acordo', H`<form data-f="acordos.registrar" class="dx-pilha">
    ${ui.campos([
      { nome: 'casoId', rotulo: 'Caso trabalhista', tipo: 'selecao', opcoes, obrigatorio: true, valor: caso ? String(caso) : '', largo: true },
      { nome: 'valor', rotulo: 'Valor total do acordo', tipo: 'dinheiro', obrigatorio: true },
      { nome: 'parcelas', rotulo: 'Número de parcelas', tipo: 'numero', obrigatorio: true, min: 1, max: 120, passo: 1, valor: 1 },
      { nome: 'primeiroVencimento', rotulo: 'Primeiro vencimento', tipo: 'data', obrigatorio: true },
      { nome: 'honorariosPct', rotulo: 'Honorários do escritório (%)', tipo: 'numero', obrigatorio: true, min: 0.01, max: 100, passo: 0.01, valor: P.honorariosPct === null ? '' : P.honorariosPct,
        ajuda: P.honorariosDefinido ? 'Padrão do escritório, em Parâmetros.' : 'Padrão sugerido; a diretoria ainda não gravou o percentual em Parâmetros.' },
    ], { colunas: 2 })}
    ${ui.nota('As parcelas vencem todo mês no mesmo dia do primeiro vencimento. Cada uma vira uma fatura “Parcela de acordo” em Faturas e cobrança, com os honorários do escritório e a parte do cliente.')}
    ${ui.fila([ui.botao({ rotulo: 'Registrar acordo', tipo: 'primario', enviar: true })], { fim: true })}
  </form>`, { largura: 'media' });
});
DX.form('acordos.registrar', async (c) => {
  const r = await DX.api('/api/acordos/registrar', { casoId: c.casoId, valor: c.valor, parcelas: c.parcelas, primeiroVencimento: c.primeiroVencimento, honorariosPct: c.honorariosPct });
  DX.fecharModais();
  DX.aviso([`Acordo registrado: ${fmt.plural(r.parcelas.length, 'parcela lançada', 'parcelas lançadas')} em Faturas.`, ...(r.avisos || [])].join(' '));
  const destino = DX.rota('acordos', { caso: c.casoId });
  if (location.hash === destino) await DX.recarregar(); else DX.ir(destino);
});

DX.acao('acordos.lancar', async ({ papel, pessoa }) => {
  const l = d.remuneracao.linhas.find((x) => x.papel === papel && x.pessoaId === String(pessoa));
  if (!l) return;
  let feito = null;
  const conta = `${pctTxt(l.pct)} de ${reais(l.base)} em honorários recebidos em ${fmt.mes(d.mes)}`;
  await DX.perguntar(l.despesa ? 'Lançar a diferença da remuneração' : 'Lançar remuneração como despesa', [
    { nome: 'vence', rotulo: 'Pagar em', tipo: 'data', obrigatorio: true, min: d.hoje, ajuda: 'Dia previsto para o pagamento; a despesa entra em Receitas e despesas.' },
  ], {
    botao: 'Lançar despesa',
    texto: l.despesa
      ? `${l.nome} · ${l.rotulo}: a remuneração do mês passou a ${reais(l.valor)} (${conta}) e ${reais(l.lancado)} já foram lançados. A diferença, ${reais(l.falta)}, entra como complemento na categoria “Remuneração sobre honorários”.`
      : `${l.nome} · ${l.rotulo}: ${reais(l.valor)} (${conta}), na categoria “Remuneração sobre honorários”.`,
    enviar: async (v) => { feito = await DX.api('/api/acordos/remuneracao', { mes: d.mes, papel: l.papel, pessoaId: l.pessoaId, vence: v.vence }); },
  });
  if (feito) await depois(feito.complemento ? `Diferença da remuneração lançada como despesa: ${reais(feito.valor)}.` : `Remuneração lançada como despesa: ${reais(feito.valor)}.`);
});

DX.acao('acordos.exportar', () => {
  const lista = d.foco ? d.foco.parcelas : d.calendario.filter(NO_FILTRO[filtro] || NO_FILTRO['']);
  const nomes = { a_vencer: 'A receber', vence_em_breve: 'A receber', vencida: 'Atrasada', aguardando_repasse: 'Recebida · aguardando repasse', paga: 'Recebida · repassada' };
  DX.csv(d.foco ? `acordo-${d.foco.caso.id}.csv` : `acordos-${d.mes}.csv`,
    ['Cliente', 'Caso', 'Reclamada', 'Advogada', 'Acordo', 'Parcelas do acordo', 'Parcela', 'Vencimento', 'Valor', 'Honorários', 'Repasse ao cliente', 'Situação', 'Dias de atraso', 'Recebida em', 'Repasse até', 'Repassada em'],
    lista.map((p) => [p.cliente, p.numero, p.reclamada, p.advogado, p.acordo ? p.acordo.valor : '', p.acordo ? p.acordo.parcelas : '', p.parcela, dataCompleta(p.vence), p.valor, p.honorarios, p.repasse,
      nomes[p.situacao] || p.situacao, p.diasAtraso || '', dataCompleta(p.recebidoEm), dataCompleta(p.prazoRepasse), dataCompleta(p.repasseEm)]));
});
})();
