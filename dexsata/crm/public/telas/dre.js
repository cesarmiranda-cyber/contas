/*
 * CRM DEXSATA — módulo "dre": #dre (Receitas e despesas · resultado da empresa, página 22 do layout). Diretoria e financeiro.
 * GET /api/dre/painel monta a tela inteira; a regra de cada número está no topo de crm/modulos/dre.js.
 * O período da DRE e o mês dos lançamentos ficam no endereço e pedem a tela de novo. Pílulas, categoria e situação só filtram
 * os lançamentos já carregados: o cartão deles é redesenhado sem ir ao servidor.
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui, fmt = DX.fmt;

DX.css(`
.dre-periodo { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: flex-end; }
.dre-periodo .dx-campo { min-width: 0; }
.dre-periodo select { min-width: 190px; padding-block: 5px; }
.dre-pend { color: var(--lj); font-weight: 700; }
.dre-conta small { display: block; margin-top: 2px; color: var(--mt); font-size: 12px; font-weight: 400; }
.dre-filtros { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px 14px; margin-bottom: 14px; }
.dre-filtros .dx-campo { min-width: 180px; flex: 0 1 220px; }
.dre-filtros-b { display: flex; flex-wrap: wrap; gap: 8px; margin-left: auto; }
.dre-acoes { display: flex; gap: 6px; justify-content: flex-end; flex-wrap: nowrap; }
.dre-desc { display: block; min-width: 140px; }
.dre-desc small { display: block; color: var(--mt); font-size: 12px; font-weight: 400; }
.dre-desc small.dre-rec-curta { display: none; }
.dre-lista dl { margin: 0; }
.dre-lista dd:has(> span) { white-space: normal; }
.dre-lista dd > span { white-space: nowrap; }
.dre-nota-pe { margin: 0; color: var(--mt); font-size: 12.5px; }
.dre-rec-ja { margin: 0; padding-left: 18px; color: var(--mt); font-size: 13px; }
.dre-rec-ja li { margin: 2px 0; }
.dre-arquivo { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
@container tela (max-width: 1100px) {
  .dre-filtros .dx-campo { flex: 1 1 180px; }
  .dre-filtros-b { margin-left: 0; }
  /* Na área estreita a recorrência sai da coluna própria e vai para baixo da descrição: a descrição não vira uma palavra por linha. */
  .dre-lanc .dx-tabela :is(th, td):nth-child(7) { display: none; }
  .dre-desc small.dre-rec-curta { display: block; }
  /* Seis notas em negrito num cartão de ~330 px encostam umas nas outras ("+4,4 mil+15 mil"): a letra um ponto menor as separa.
     Menor do que isso não fica legível: quando nem assim duas vizinhas cabem ("+2,2 mil" ao lado de "+2,8 mil", ou "−R$ 566" ao lado
     de "+28 mil", com o passo de ~40 px entre as colunas), elas passam à forma curta: sem a casa decimal ("+2 mil", "+3 mil") e, abaixo
     de mil, sem o "R$" ("−566"; o cartão diz "em R$") — DX.ui.colunas, nota.curto. O valor cheio fica na dica da coluna. */
  .dre-meses .dx-g-rn { font-size: 10px; }
  /* "Pagar" e "Mais" um sobre o outro: lado a lado, com a data que traz o ano (dezembro visto em janeiro), a tabela rolava para o lado em 820 px. */
  .dre-acoes { flex-wrap: wrap; }
}
`);

let painel = null;
let filtro = { grupo: 'todos', categoria: '', situacao: '' };
let comprovante = null;                     // PDF escolhido no modal "Pagar despesa", enviado junto com o pagamento

const PERIODOS = [{ id: 'mes', rotulo: 'Mês' }, { id: 'trimestre', rotulo: 'Trimestre' }, { id: 'ano', rotulo: 'Ano' }];
const NOME_DO_PERIODO = { mes: 'mês', trimestre: 'trimestre', ano: 'ano' };
const GRUPOS = [
  { id: 'todos', rotulo: 'Todos' }, { id: 'entradas', rotulo: 'Entradas', tom: 'verde' }, { id: 'saidas', rotulo: 'Saídas', tom: 'vermelho' },
  { id: 'folha', rotulo: 'Folha' }, { id: 'leads', rotulo: 'Leads' }, { id: 'aluguel', rotulo: 'Aluguel' }, { id: 'acordos', rotulo: 'Acordos' },
];
const SITUACOES = [
  { valor: 'pago', rotulo: 'Pago ou recebido' }, { valor: 'aberto', rotulo: 'A pagar ou a receber' }, { valor: 'atrasado', rotulo: 'Atrasado ou vencido' },
  { valor: 'agendado', rotulo: 'Agendado' }, { valor: 'confirmar', rotulo: 'Confirmar pagamento' }, { valor: 'arepassar', rotulo: 'A repassar' }, { valor: 'cancelado', rotulo: 'Cancelado' },
];
const CATEGORIAS_DE_ENTRADA = ['Pacote mensal', 'Orçamento', 'Parcela de acordo', 'Outras receitas', 'Repasse ao cliente'];
const RECORRENCIAS = ['Não repete', 'Mensal', 'Por campanha'];

// ---------- formatos ----------
const umaCasa = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const duasCasas = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const umaCasaNoMax = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const pct1 = (v) => (v === null || v === undefined ? null : `${umaCasa.format(v)}%`);
const negativo = (v) => (v ? -Math.abs(v) : 0);
// Nota de cada mês no gráfico (o resultado): curta, para caber sob a coluna mesmo na área estreita — "+22 mil", "−R$ 39".
// curta: a forma que entra quando a nota encostaria na vizinha — entre 1 e 10 mil, sem a casa decimal ("+2,8 mil" → "+3 mil");
// abaixo de mil, sem o "R$" ("−R$ 566" → "−566": o cartão diz "em R$"). De 10 mil para cima a nota já é a curta.
const comSinal = (v, curta) => {
  const a = Math.abs(v), sinal = v > 0 ? '+' : '−';
  if (a < 0.5) return '0';
  const mil = a / 1000;
  if (a >= 999500) return sinal + fmt.compacto(a);
  if (a >= 9999.5 || (curta && a >= 999.5)) return `${sinal}${Math.round(mil)} mil`;
  if (a >= 999.5) return `${sinal}${umaCasaNoMax.format(mil)} mil`;
  return curta ? `${sinal}${Math.round(a)}` : `${sinal}R$ ${Math.round(a)}`;
};
const noCampo = (v) => (Number.isFinite(v) ? duasCasas.format(v) : '');
const maiuscula = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);
// "[ALÍQUOTA]" e "[validar]" vêm do servidor dentro do texto: aqui só ganham destaque.
const marcado = (texto) => String(texto || '').split(/(\[[^\]]+\])/).map((p, i) => (i % 2 ? H`<span class="dre-pend">${p}</span>` : p));
const vermelho = (texto) => H`<span class="dx-cor t-vermelho">${texto}</span>`;
const dinheiroOuNada = (v) => (v === null || v === undefined ? H`<span class="dx-nada">—</span>` : fmt.dinheiro(v));
const doPeriodo = (d) => (d.periodo === 'mes' ? `em ${d.curto.toLowerCase()}` : d.periodo === 'trimestre' ? `no ${d.curto}` : `em ${d.curto}`);
const atual = () => painel.hoje.slice(0, 7);

// ---------- endereço ----------
function endereco(mudanca) {
  const q = Object.assign({ periodo: painel.periodo, ref: painel.ref, mes: painel.lancamentos.mes }, filtro, mudanca);
  return DX.rota('dre', {
    periodo: q.periodo === 'mes' ? '' : q.periodo, ref: q.ref === painel.refs[1] ? '' : q.ref, mes: q.mes === atual() ? '' : q.mes,
    grupo: q.grupo === 'todos' ? '' : q.grupo, categoria: q.categoria, situacao: q.situacao,
  });
}
// Período e mês: a tela é pedida de novo. O endereço é trocado sem criar passo no histórico.
function trocar(mudanca) {
  history.replaceState(null, '', endereco(mudanca));
  return DX.recarregar();
}
// Filtros dos lançamentos: só o cartão deles.
function filtrar(mudanca) {
  Object.assign(filtro, mudanca);
  history.replaceState(null, '', endereco({}));
  DX.montar('#dre-lancamentos', cartaoLancamentos(painel));
}

// ---------- topo ----------
function cabecalho(d) {
  return ui.cabecalho({
    sobre: 'Financeiro e diretoria · visão completa',
    titulo: 'Receitas e despesas · resultado da empresa',
    sub: `Regime de caixa · ${d.rotulo}${d.emCurso ? ` (em curso, até ${fmt.data(d.hoje)})` : ''} · todas as entradas, repasses, impostos e gastos em um só lugar${DX.eu && DX.eu.demo ? ' (valores de exemplo)' : ''}`,
    acoes: ui.fila([
      ui.botao({ rotulo: 'Exportar DRE (Excel / PDF)', acao: 'dre.exportar', icone: 'baixar' }),
      ui.botao({ rotulo: '+ Lançar despesa ou receita', tipo: 'primario', acao: 'dre.lancar' }),
    ]),
  });
}

function indicadores(d) {
  const i = d.indicadores, r = i.resultado, variacao = i.receitaBruta.variacao;
  const anterior = d.periodo === 'mes' ? d.anterior.curto.toLowerCase() : d.anterior.rotulo;
  return ui.kpis([
    { rotulo: 'Receita bruta', valor: fmt.dinheiro(i.receitaBruta.valor),
      sub: variacao === null ? `sem receita ${d.periodo === 'mes' ? 'no mês' : 'no período'} anterior para comparar` : `${variacao > 0 ? '+' : ''}${variacao}% vs. ${anterior}`,
      subTom: variacao === null ? null : variacao >= 0 ? 'verde' : 'vermelho' },
    { rotulo: 'Remunerações, impostos e taxas', valor: fmt.dinheiro(negativo(i.deducoes.valor)), tom: i.deducoes.valor ? 'vermelho' : null,
      sub: i.deducoes.semAliquota ? 'sem a alíquota de impostos [ALÍQUOTA]: impostos fora da conta' : 'advogada, comercial, impostos, Asaas', subTom: i.deducoes.semAliquota ? 'laranja' : null },
    { rotulo: 'Despesas operacionais', valor: fmt.dinheiro(negativo(i.despesas.valor)), tom: i.despesas.valor ? 'vermelho' : null, sub: 'folha, tráfego pago, aluguel e outros' },
    { rotulo: `Resultado do ${NOME_DO_PERIODO[d.periodo]}`, valor: fmt.dinheiro(r.valor), tom: r.valor < 0 ? 'vermelho' : 'verde', realce: 'forte',
      sub: r.margem === null ? 'sem receita no período: margem —' : `margem de ${pct1(r.margem)} da receita bruta` },
    { rotulo: 'Saldo em conta hoje', valor: '—', sub: 'Asaas e banco não conectados', subTom: 'laranja', acao: 'dre.saldo' },
  ]);
}

// ---------- DRE gerencial ----------
const chaveDoRef = (periodo, m) => (periodo === 'mes' ? m : periodo === 'trimestre' ? `${m.slice(0, 4)}-${Math.floor((Number(m.slice(5, 7)) - 1) / 3) + 1}` : m.slice(0, 4));
function opcoesDoPeriodo(d) {
  const vistas = new Map();
  for (const m of d.refs.concat(d.refs.includes(d.ref) ? [] : [d.ref])) {
    const chave = chaveDoRef(d.periodo, m);
    if (vistas.has(chave)) continue;
    const rotulo = d.periodo === 'mes' ? fmt.mes(m) : d.periodo === 'trimestre' ? `${chave.slice(-1)}º trimestre de ${m.slice(0, 4)}` : m.slice(0, 4);
    vistas.set(chave, { valor: m, rotulo });
  }
  return vistas;
}
function linhaDaDre(l) {
  if (l.secao) return { secao: l.secao, tom: l.saida ? 'vermelho' : null };
  const neg = l.valor !== null && l.valor < 0;
  let conta = H`<span class="dre-conta">${marcado(l.conta)}${l.semAliquota ? H`<small>Sem alíquota definida em Parâmetros: o imposto não é descontado.</small>` : ''}${l.guias ? H`<small>Guias pagas no período: ${fmt.dinheiro(l.guias)} (quitam este valor; não entram de novo).</small>` : ''}</span>`;
  if (l.resultado) conta = H`<span class="dre-conta">${l.conta}</span>`;
  const valor = l.valor === null ? H`<span class="dx-nada" title="Não calculado">—</span>` : neg && !l.resultado ? vermelho(fmt.dinheiro(l.valor)) : fmt.dinheiro(l.valor);
  return { celulas: [conta, valor, pct1(l.pct)], forte: !!l.forte, tom: l.resultado ? (neg ? 'vermelho' : 'verde') : null };
}
function cartaoDre(d) {
  const opcoes = opcoesDoPeriodo(d);
  const ref = ui.campo({ nome: 'ref', tipo: 'selecao', vazio: false, opcoes: [...opcoes.values()], valor: opcoes.get(chaveDoRef(d.periodo, d.ref)).valor,
    atributos: { 'data-a': 'dre.ref', 'aria-label': 'Período da DRE' } });
  const q = d.dre.quitacoes, pe = [];
  if (q.remuneracoes || q.guias) {
    pe.push(`Pagos ${doPeriodo(d)} e fora desta conta (quitam valores calculados aqui): ${[q.remuneracoes ? `remunerações ${fmt.dinheiro(q.remuneracoes)}` : '', q.guias ? `guias de impostos ${fmt.dinheiro(q.guias)}` : ''].filter(Boolean).join(' e ')}.`);
  }
  pe.push('Parcela de acordo entra só pelos honorários; o resto é do cliente (conta de terceiros).');
  const corpo = d.dre.movimento
    ? ui.tabela({ colunas: [{ rotulo: 'Conta' }, { rotulo: 'Valor', alinhar: 'direita' }, { rotulo: '% da receita', alinhar: 'direita' }], linhas: d.dre.linhas.map(linhaDaDre), altura: false })
    : ui.vazio(`Nenhuma fatura recebida e nenhuma despesa paga ${doPeriodo(d)}. A DRE se forma sozinha com as faturas pagas (Faturas e cobrança, Acordos e repasses) e com as despesas pagas lançadas aqui.`,
      { titulo: 'Sem movimento no período', icone: 'grafico', acoes: ui.botao({ rotulo: '+ Lançar despesa ou receita', acao: 'dre.lancar', pequeno: true }) });
  return ui.cartao({
    id: 'dre-dre', titulo: `DRE gerencial · ${d.rotulo}`, sub: `Regime de caixa: cada valor conta no dia do pagamento${d.emCurso ? ` · em curso, até ${fmt.data(d.hoje)}` : ''}.`,
    acoes: H`<div class="dre-periodo">${ui.pilulas(PERIODOS, d.periodo, 'dre.periodo', { rotulo: 'Período da DRE' })}${ref}</div>`,
    corpo, rodape: d.dre.movimento ? H`<p class="dre-nota-pe">${pe.join(' ')}</p>` : null,
  });
}

// ---------- coluna lateral ----------
function cartaoMeses(d) {
  const m = d.meses, mexeu = (x) => !!(x.entradas || x.saidas), algum = m.some(mexeu);
  // A nota de cada mês tem a cor do resultado dele: verde no lucro, vermelho no prejuízo (como na página 22). Sem espaço, ela passa
  // à forma curta (comSinal); o resultado inteiro está sempre na dica da coluna.
  const tom = (v) => (v > 0 ? 'verde' : v < 0 ? 'vermelho' : '');
  const nota = (x) => ({ texto: comSinal(x.resultado), curto: comSinal(x.resultado, true), tom: tom(x.resultado), dica: `Resultado: ${fmt.dinheiro(x.resultado)}` });
  const corpo = algum
    ? ui.colunas({ rotulos: m.map((x) => fmt.mesCurto(x.mes)), formato: 'dinheiro', destaque: 'ultimo', notas: m.map((x) => (mexeu(x) ? nota(x) : '')),
      series: [{ nome: 'Entradas', tom: 'azul', valores: m.map((x) => x.entradas) }, { nome: 'Saídas', tom: 'laranja', valores: m.map((x) => x.saidas) }] })
    : ui.vazio('Nenhuma entrada nem saída paga nestes seis meses. O gráfico aparece com as primeiras faturas recebidas e despesas pagas.', { icone: 'grafico' });
  return ui.cartao({ titulo: 'Entradas × saídas · 6 meses', classe: 'dre-meses', acoes: H`<span class="dx-mt dx-pq">em R$</span>`, corpo,
    rodape: algum ? H`<p class="dre-nota-pe">Embaixo de cada mês, o resultado (entradas − saídas).</p>` : null });
}

const CORES_DO_CEM = { remuneracoes: 'cinza', impostos: 'prata', folha: 'marinho', trafego: 'roxo', outros: 'laranja', lucro: 'verde' };
function cartaoCem(d) {
  const c = d.cada100;
  if (!c) return ui.cartao({ titulo: 'Para onde vai cada R$ 100 recebido', corpo: ui.vazio(`Sem receita ${doPeriodo(d)}: não há o que dividir.`, { icone: 'grafico' }) });
  const lucro = c.find((x) => x.id === 'lucro');
  const partes = c.filter((x) => x.id !== 'lucro' || x.valor > 0).map((x) => ({ rotulo: x.rotulo, valor: Math.max(0, x.valor || 0), tom: CORES_DO_CEM[x.id], texto: `R$ ${umaCasa.format(x.valor || 0)}` }));
  return ui.cartao({ titulo: 'Para onde vai cada R$ 100 recebido', corpo: H`${ui.barra(partes)}${lucro.valor < 0 ? ui.nota(`Prejuízo: as saídas passaram da receita em R$ ${umaCasa.format(-lucro.valor)} a cada R$ 100 recebidos.`, 'vermelho') : ''}` });
}

function cartaoTrafego(d) {
  const t = d.trafego, provimento = 'Origem e campanha vêm do lead. Anúncios só informativos (Provimento 205/2021).';
  const titulo = 'Tráfego pago · tese trabalhista';
  if (!t.investido && !t.leads && !t.contratos) {
    return ui.cartao({ titulo, corpo: H`${ui.vazio(`Nenhum gasto com tráfego pago e nenhum lead de tráfego ${doPeriodo(d)}.`, { icone: 'grafico' })}<p class="dre-nota-pe">${provimento}</p>` });
  }
  const custo = (n, v, sufixo) => H`<span>${fmt.numero(n)} · ${v === null ? '—' : fmt.dinheiro(v)}</span> <span>${sufixo}</span>`;
  return ui.cartao({
    titulo,
    corpo: H`<div class="dre-lista">${ui.lista([
      { rotulo: `Investido ${doPeriodo(d)}`, valor: fmt.dinheiro(t.investido) },
      { rotulo: 'Leads recebidos', valor: custo(t.leads, t.porLead, 'por lead') },
      { rotulo: 'Contratos assinados', valor: custo(t.contratos, t.porContrato, 'por contrato') },
    ])}</div>`,
    rodape: H`<p class="dre-nota-pe">${provimento}</p>${t.campanhas.length ? ui.botao({ rotulo: 'Ver por campanha', acao: 'dre.campanhas', pequeno: true, tipo: 'texto', icone: 'seta' }) : ''}`,
  });
}

function cartaoTerceiros(d) {
  const t = d.terceiros, titulo = 'Conta de terceiros · acordos';
  const link = DX.pode('acordos') ? H` <a href="${DX.rota('acordos')}">Ver acordos e repasses</a>` : '';
  if (!t.recebido && !t.repassado && !t.aRepassar) {
    return ui.cartao({ titulo, contorno: 'azul', corpo: H`${ui.vazio(`Nenhuma parcela de acordo recebida nem repasse feito ${doPeriodo(d)}.`, { icone: 'dinheiro' })}<p class="dre-nota-pe">Dinheiro dos clientes não entra como receita.${link}</p>` });
  }
  return ui.cartao({
    titulo, contorno: 'azul',
    corpo: H`<div class="dre-lista">${ui.lista([
      { rotulo: 'Recebido das reclamadas', valor: fmt.dinheiro(t.recebido) },
      { rotulo: 'Repassado aos clientes', valor: fmt.dinheiro(t.repassado) },
      { rotulo: 'Honorários (entram na receita)', valor: fmt.dinheiro(t.honorarios) },
      { rotulo: 'A repassar hoje', sub: 'recebido menos honorários, ainda com o escritório', valor: fmt.dinheiro(t.aRepassar), tom: t.aRepassar ? 'laranja' : null },
    ])}</div>`,
    rodape: H`<p class="dre-nota-pe">Dinheiro dos clientes não entra como receita.${link}</p>`,
  });
}

function cartaoComparativo(d) {
  const c = d.comparativo;
  if (!c.some((x) => x.receita || x.resultado)) return ui.cartao({ titulo: 'Comparativo', corpo: ui.vazio('Sem entradas nem saídas pagas neste período e nos dois anteriores.', { icone: 'grafico' }) });
  return ui.cartao({ titulo: 'Comparativo', corpo: H`<div class="dre-lista">${ui.lista(c.map((x) => ({
    rotulo: x.atual ? H`<b>${x.rotulo}</b>` : x.rotulo,
    valor: H`<span>${fmt.dinheiro(x.receita)}</span> <span>· ${x.resultado < 0 ? 'prejuízo' : 'lucro'} ${fmt.dinheiro(Math.abs(x.resultado))}</span>`,
  })))}</div>` });
}

// ---------- lançamentos ----------
const SITUACAO = {
  pago: (e) => [e ? 'Recebido' : 'Pago', 'verde'], aberto: (e) => [e ? 'A receber' : 'A pagar', 'cinza'], atrasado: (e) => [e ? 'Vencida' : 'Atrasada', 'vermelho'],
  agendado: () => ['Agendado', 'laranja'], confirmar: () => ['Confirmar pagamento', 'vermelho'], arepassar: () => ['A repassar', 'laranja'], cancelado: () => ['Cancelado', 'cinza'],
};
const situacaoDe = (i) => (SITUACAO[i.situacao] || SITUACAO.aberto)(i.tipo === 'entrada');
function visiveis(d) {
  const f = filtro;
  return d.lancamentos.itens.filter((i) => (f.grupo === 'todos' || (f.grupo === 'entradas' ? i.tipo === 'entrada' : f.grupo === 'saidas' ? i.tipo === 'saida' : i.grupo === f.grupo))
    && (!f.categoria || i.categoria === f.categoria) && (!f.situacao || i.situacao === f.situacao));
}
function acoesDaLinha(i) {
  const b = [];
  if (i.origem === 'despesa') {
    if (i.aberta) b.push(ui.botao({ rotulo: 'Pagar', acao: 'dre.pagar', dados: { id: i.id }, pequeno: true, tipo: 'primario' }));
    if (i.comprovante) b.push(ui.botao({ icone: 'baixar', titulo: 'Baixar comprovante', acao: 'dre.comprovante', dados: { id: i.id }, pequeno: true }));
    b.push(ui.botao({ rotulo: i.aberta ? 'Mais' : 'Ver', acao: 'dre.despesa', dados: { id: i.id }, pequeno: true, tipo: 'texto' }));
  } else if (i.receber) {
    b.push(ui.botao({ rotulo: 'Receber', acao: 'dre.receber', dados: { id: i.id }, pequeno: true, tipo: 'primario' }));
  } else if (i.tela && DX.pode(i.tela)) {
    b.push(ui.botao({ rotulo: 'Abrir', href: DX.rota(i.tela), pequeno: true, tipo: 'texto', titulo: i.tela === 'acordos' ? 'Abrir em Acordos e repasses' : 'Abrir em Faturas e cobrança' }));
  }
  return b.length ? H`<div class="dre-acoes">${b}</div>` : '';
}
function cartaoLancamentos(d) {
  const L = d.lancamentos, itens = visiveis(d), filtrado = filtro.grupo !== 'todos' || filtro.categoria || filtro.situacao;
  const categorias = [...new Set(L.categorias.concat(CATEGORIAS_DE_ENTRADA, L.itens.map((i) => i.categoria)).filter(Boolean))];
  const barra = H`<div class="dre-filtros" role="search">
    ${ui.campo({ rotulo: 'Mês', nome: 'mes', tipo: 'selecao', vazio: false, opcoes: L.meses.concat(L.meses.includes(L.mes) ? [] : [L.mes]).map((m) => ({ valor: m, rotulo: maiuscula(fmt.mes(m)) })), valor: L.mes, atributos: { 'data-a': 'dre.mes' } })}
    ${ui.campo({ rotulo: 'Categoria', nome: 'categoria', tipo: 'selecao', vazio: 'Todas', opcoes: categorias, valor: filtro.categoria, atributos: { 'data-a': 'dre.categoria' } })}
    ${ui.campo({ rotulo: 'Situação', nome: 'situacao', tipo: 'selecao', vazio: 'Todas', opcoes: SITUACOES, valor: filtro.situacao, atributos: { 'data-a': 'dre.situacao' } })}
    <div class="dre-filtros-b">
      ${d.recorrentes.pode ? ui.botao({ rotulo: 'Gerar as despesas recorrentes do mês', acao: 'dre.recorrentes', icone: 'atualizar', titulo: `Cria em ${fmt.mes(L.mes)} as despesas mensais de ${fmt.mes(anterior(L.mes))} que ainda não foram lançadas` }) : ''}
      ${ui.botao({ rotulo: 'Exportar lançamentos', acao: 'dre.exportarLancamentos', icone: 'planilha', desabilitado: !itens.length })}
    </div>
  </div>`;
  let corpo;
  if (!L.itens.length) {
    corpo = ui.vazio(`Nenhuma entrada nem saída em ${fmt.mes(L.mes)}. Faturas, parcelas de acordo e repasses entram sozinhos; despesas e receitas avulsas você lança aqui.`,
      { titulo: 'Sem lançamentos no mês', icone: 'dinheiro', acoes: ui.botao({ rotulo: '+ Lançar despesa ou receita', acao: 'dre.lancar', pequeno: true }) });
  } else if (!itens.length) {
    corpo = ui.vazio(`Nenhum lançamento de ${fmt.mes(L.mes)} com esses filtros.`, { acoes: ui.botao({ rotulo: 'Limpar filtros', acao: 'dre.limpar', pequeno: true }) });
  } else {
    corpo = ui.tabela({
      colunas: [
        { rotulo: 'Data', celula: (i) => fmt.data(i.data) },
        { rotulo: 'Tipo', celula: (i) => (i.tipo === 'entrada' ? ui.chip('Entrada', 'verde') : ui.chip('Saída', 'vermelho')) },
        { rotulo: 'Descrição', forte: true, celula: (i) => H`<span class="dre-desc">${i.descricao}${i.categoria && !i.descricao.toLowerCase().includes(i.categoria.toLowerCase()) ? H`<small>${i.categoria}</small>` : ''}${i.recorrencia ? H`<small class="dre-rec-curta">Recorrência: ${i.recorrencia}</small>` : ''}</span>` },
        { rotulo: 'Favorecido / origem', celula: (i) => i.favorecido },
        { rotulo: 'Valor', alinhar: 'direita', forte: true, celula: (i) => fmt.dinheiro(i.valor) },
        { rotulo: 'Situação', celula: (i) => { const [t, tom] = situacaoDe(i); return ui.chip(t, tom); } },
        { rotulo: 'Recorrência', celula: (i) => i.recorrencia },
        { rotulo: H`<span class="dx-so-leitor">Ações</span>`, alinhar: 'direita', celula: acoesDaLinha },
      ],
      linhas: itens, densa: true,
    });
  }
  return ui.cartao({
    classe: 'dre-lanc', titulo: 'Lançamentos · entradas e saídas',
    sub: `${maiuscula(fmt.mes(L.mes))}${L.corrente ? ' · com os em aberto de meses anteriores' : ''} · ${fmt.plural(itens.length, 'lançamento')}${filtrado ? ` de ${L.itens.length}` : ''}`,
    acoes: ui.pilulas(GRUPOS, filtro.grupo, 'dre.grupo', { rotulo: 'Tipo de lançamento' }),
    corpo: H`${barra}${corpo}`,
    rodape: H`<p class="dre-nota-pe">Faturas pagas, parcelas de acordo e repasses entram sozinhos. Folha, leads, aluguel e demais gastos são lançados pelo financeiro, com categoria, comprovante e recorrência.</p>`,
  });
}
const anterior = (mes) => { const t = Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 2; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };

// A leitura do Bitrix24 para em c.teto registros por lista (do mais recente para o mais antigo): a tela diz o que pode ter ficado de fora.
function avisoDeCorte(d) {
  const c = d.corte;
  if (!c) return '';
  const partes = [`Há registros demais para uma leitura só do Bitrix24 (mais de ${fmt.numero(c.teto)} numa lista).`];
  if (c.ate) partes.push(`Pagamentos e recebimentos até ${fmt.data(c.ate)} podem estar incompletos${c.periodo ? ', inclusive nesta DRE' : ' (no gráfico e no comparativo; a DRE do período está completa)'}.`);
  if (c.abertos) partes.push('Faturas e despesas em aberto: as de vencimento mais antigo podem faltar nos lançamentos e no "a repassar".');
  if (c.mes) partes.push(`Lançamentos de ${fmt.mes(d.lancamentos.mes)}: os mais antigos do mês podem faltar.`);
  if (c.leads) partes.push('Leads de tráfego do período: a contagem pode estar incompleta.');
  if (c.ate && d.periodo !== 'mes') partes.push('Escolha "Mês" para ler menos de uma vez.');
  return H`<div class="dre-corte">${ui.nota(partes.join(' '), 'laranja')}</div>`;
}

function telaDre(d) {
  return H`${cabecalho(d)}
  ${d.vazio ? ui.nota('Ainda não há faturas nem despesas no Bitrix24. Os números aparecem assim que as faturas forem recebidas (Faturas e cobrança, Acordos e repasses) e as despesas forem lançadas e pagas aqui.', 'azul') : ''}
  ${avisoDeCorte(d)}
  ${indicadores(d)}
  ${ui.duas([cartaoDre(d)], [cartaoMeses(d), cartaoCem(d), cartaoTrafego(d), cartaoTerceiros(d), cartaoComparativo(d)])}
  <div id="dre-lancamentos">${cartaoLancamentos(d)}</div>`;
}

DX.tela('dre', {
  titulo: 'Receitas e despesas',
  abrir: async ({ q }) => {
    filtro = {
      grupo: GRUPOS.some((g) => g.id === q.grupo) ? q.grupo : 'todos',
      categoria: typeof q.categoria === 'string' ? q.categoria.slice(0, 80) : '',
      situacao: SITUACOES.some((s) => s.valor === q.situacao) ? q.situacao : '',
    };
    painel = await DX.api(DX.url('/api/dre/painel', { periodo: q.periodo, ref: q.ref, mes: q.mes }));
    return telaDre(painel);
  },
});

// ---------- filtros ----------
DX.acao('dre.periodo', ({ id }) => trocar({ periodo: id }));
DX.acao('dre.ref', ({ valor }) => trocar({ ref: valor }));
DX.acao('dre.mes', ({ valor }) => trocar({ mes: valor }));
DX.acao('dre.grupo', ({ id }) => filtrar({ grupo: id }));
DX.acao('dre.categoria', ({ valor }) => filtrar({ categoria: valor }));
DX.acao('dre.situacao', ({ valor }) => filtrar({ situacao: valor }));
DX.acao('dre.limpar', () => filtrar({ grupo: 'todos', categoria: '', situacao: '' }));

// ---------- exportar ----------
DX.acao('dre.exportar', () => {
  DX.modal('Exportar DRE', H`<div class="dx-pilha">
    <p>DRE gerencial de ${painel.rotulo}, em regime de caixa, com as mesmas linhas da tela.</p>
    ${ui.fila([ui.botao({ rotulo: 'Excel (planilha)', icone: 'planilha', acao: 'dre.exportar.excel' }), ui.botao({ rotulo: 'PDF', icone: 'documento', acao: 'dre.exportar.pdf', tipo: 'primario' })])}
  </div>`, { largura: 'pequena' });
});
DX.acao('dre.exportar.excel', () => {
  const linhas = painel.dre.linhas.map((l) => (l.secao ? [l.secao, '', ''] : [l.conta, l.valor === null ? '' : l.valor, l.pct === null ? '' : l.pct]));
  DX.csv(`DRE ${painel.rotulo.replace(/\//g, '-')}.csv`, ['Conta', 'Valor (R$)', '% da receita'], linhas);
  DX.fecharModal();
});
DX.acao('dre.exportar.pdf', async () => {
  await DX.baixar(DX.url('/api/dre/pdf', { periodo: painel.periodo, ref: painel.ref }));
  DX.fecharModal();
});
DX.acao('dre.exportarLancamentos', () => {
  const itens = visiveis(painel);
  DX.csv(`Lançamentos ${painel.lancamentos.mes}.csv`, ['Data', 'Tipo', 'Descrição', 'Categoria', 'Favorecido / origem', 'Valor (R$)', 'Situação', 'Recorrência'],
    itens.map((i) => [fmt.data(i.data), i.tipo === 'entrada' ? 'Entrada' : 'Saída', i.descricao, i.categoria, i.favorecido, i.tipo === 'entrada' ? i.valor : -i.valor, situacaoDe(i)[0], i.recorrencia]));
});

// ---------- saldo e campanhas ----------
DX.acao('dre.saldo', () => {
  DX.modal('Saldo em conta hoje', H`<div class="dx-pilha">
    ${ui.naoConectado('Asaas e banco (conciliação)', 'O saldo do dia viria da conciliação com o Asaas e com a conta do banco, que ainda não estão ligadas ao CRM. Enquanto isso, confira o saldo no painel do Asaas e no internet banking. A DRE desta tela usa só o que foi registrado como recebido e pago.')}
  </div>`, { largura: 'media' });
});
DX.acao('dre.campanhas', () => {
  const t = painel.trafego;
  DX.modal(`Tráfego pago por campanha · ${painel.rotulo}`, H`<div class="dx-pilha">${ui.tabela({
    colunas: [
      { rotulo: 'Campanha', chave: 'campanha', forte: true },
      { rotulo: 'Investido', alinhar: 'direita', celula: (c) => fmt.dinheiro(c.investido) },
      { rotulo: 'Leads', alinhar: 'direita', celula: (c) => fmt.numero(c.leads) },
      { rotulo: 'Por lead', alinhar: 'direita', celula: (c) => dinheiroOuNada(c.porLead) },
      { rotulo: 'Contratos', alinhar: 'direita', celula: (c) => fmt.numero(c.contratos) },
      { rotulo: 'Por contrato', alinhar: 'direita', celula: (c) => dinheiroOuNada(c.porContrato) },
    ],
    linhas: t.campanhas, densa: true, altura: false,
  })}${ui.nota('A campanha da despesa é a "Origem" dela (sem o "Campanha " do começo); a do lead é o campo Campanha do funil trabalhista. Nomes diferentes aparecem em linhas separadas.', 'azul')}</div>`, { largura: 'grande' });
});

// ---------- lançar despesa ou receita ----------
const mesesDeCompetencia = () => painel.lancamentos.meses.map((m) => ({ valor: m, rotulo: maiuscula(fmt.mes(m)) }));
function campanhasConhecidas() {
  const nomes = new Set(painel.trafego.campanhas.map((c) => c.campanha).filter((c) => c && c !== 'Sem campanha informada'));
  return [...nomes].slice(0, 6);
}
DX.acao('dre.lancar', () => {
  const conhecidas = campanhasConhecidas();
  DX.modal('Lançar despesa ou receita', H`<form data-f="dre.lancar" class="dx-pilha">
    ${ui.campo({ rotulo: 'O que lançar', nome: 'tipo', tipo: 'selecao', vazio: false, valor: 'despesa', opcoes: [{ valor: 'despesa', rotulo: 'Despesa (saída)' }, { valor: 'receita', rotulo: 'Receita avulsa (entrada)' }], atributos: { 'data-a': 'dre.lancar.tipo' } })}
    ${ui.campos([
      { rotulo: 'Título', nome: 'titulo', obrigatorio: true, min: 3, max: 200, largo: true, dica: 'Ex.: Aluguel e condomínio da sede' },
      { rotulo: 'Valor', nome: 'valor', tipo: 'dinheiro', obrigatorio: true, min: 0.01 },
      { rotulo: 'Vencimento', nome: 'vence', tipo: 'data', obrigatorio: true, valor: DX.hoje() },
      { rotulo: 'Competência', nome: 'competencia', tipo: 'selecao', vazio: 'Mês do vencimento', opcoes: mesesDeCompetencia() },
    ], { colunas: 3 })}
    <div class="dre-so-despesa">${ui.campos([
      { rotulo: 'Categoria', nome: 'categoria', tipo: 'selecao', obrigatorio: true, opcoes: painel.lancamentos.categorias },
      { rotulo: 'Favorecido', nome: 'favorecido', max: 160, dica: 'Quem recebe' },
      { rotulo: 'Recorrência', nome: 'recorrencia', tipo: 'selecao', vazio: false, valor: 'Não repete', opcoes: RECORRENCIAS },
      { rotulo: 'Origem ou campanha', nome: 'origem', max: 120, largo: true,
        ajuda: `No tráfego pago, a campanha escrita como no lead${conhecidas.length ? ` (${conhecidas.join(', ')})` : ' (ex.: Meta Ads · Rescisão)'}: é ela que liga o gasto aos leads.` },
    ], { colunas: 3 })}</div>
    <div class="dre-so-receita" hidden>${ui.nota('A receita avulsa entra em Faturas como "Outras receitas" e é recebida aqui. Faturas das parceiras e parcelas de acordo se lançam nas telas delas.', 'azul')}</div>
    ${ui.fila([ui.botao({ rotulo: 'Cancelar', acao: 'dre.fechar' }), ui.botao({ rotulo: 'Lançar', tipo: 'primario', enviar: true })], { fim: true })}
  </form>`, { largura: 'grande' });
});
DX.acao('dre.lancar.tipo', ({ valor }, el) => {
  const form = el.form, despesa = valor !== 'receita';
  form.querySelector('.dre-so-despesa').hidden = !despesa;
  form.querySelector('.dre-so-receita').hidden = despesa;
});
DX.acao('dre.fechar', () => DX.fecharModal());
DX.form('dre.lancar', async (c) => {
  const despesa = c.tipo !== 'receita';
  const corpo = despesa ? c : { tipo: 'receita', titulo: c.titulo, valor: c.valor, vence: c.vence, competencia: c.competencia };
  await DX.api('/api/dre/lancar', corpo);
  DX.fecharModal();
  DX.aviso(despesa ? 'Despesa lançada.' : 'Receita lançada em Faturas como "Outras receitas".');
  await DX.recarregar();
});

// ---------- pagar, agendar, cancelar, receber ----------
const itemDe = (origem, id) => painel.lancamentos.itens.find((i) => i.origem === origem && String(i.id) === String(id)) || null;
function exigeItem(origem, id) {
  const i = itemDe(origem, id);
  if (!i) throw new Error('Este lançamento não está mais na lista. Atualize a tela.');
  return i;
}
DX.acao('dre.pagar', ({ id }) => {
  const i = exigeItem('despesa', id);
  comprovante = null;
  DX.fecharModal();
  DX.modal(`Pagar · ${i.descricao}`, H`<form data-f="dre.pagar" class="dx-pilha">
    ${ui.campo({ nome: 'id', tipo: 'oculto', valor: i.id })}
    <p class="dx-mt">${DX.juntar([i.favorecido, i.categoria, `vence em ${fmt.data(i.vencimento)}`], ' · ')}</p>
    ${ui.campos([
      { rotulo: 'Pago em', nome: 'pagoEm', tipo: 'data', obrigatorio: true, valor: DX.hoje(), max: DX.hoje() },
      { rotulo: 'Valor pago', nome: 'valorPago', tipo: 'dinheiro', obrigatorio: true, min: 0.01, valor: noCampo(i.valor), ajuda: 'Se pagou com juros ou desconto, corrija aqui.' },
    ], { colunas: 2 })}
    <div class="dre-arquivo">${ui.botao({ rotulo: 'Anexar comprovante (PDF)', icone: 'anexo', acao: 'dre.pagar.anexar' })}<span class="dx-mt dx-pq" id="dre-comprovante-nome">Opcional. Fica no Drive, em Financeiro › Comprovantes.</span></div>
    ${ui.fila([ui.botao({ rotulo: 'Cancelar', acao: 'dre.fechar' }), ui.botao({ rotulo: 'Registrar pagamento', tipo: 'primario', enviar: true })], { fim: true })}
  </form>`, { largura: 'media' });
});
DX.acao('dre.pagar.anexar', async () => {
  const a = await DX.arquivo({ aceitar: '.pdf', maxMB: 10 });
  if (!a) return;
  comprovante = { nome: a.nome, base64: a.base64 };
  DX.montar('#dre-comprovante-nome', H`Comprovante: <b>${a.nome}</b> (${fmt.tamanho(a.tamanho)})`);
});
DX.form('dre.pagar', async (c) => {
  await DX.api('/api/dre/pagar', { id: c.id, pagoEm: c.pagoEm, valorPago: c.valorPago, ...(comprovante ? { comprovante } : {}) });
  comprovante = null;
  DX.fecharModal();
  DX.aviso('Pagamento registrado.');
  await DX.recarregar();
});
DX.acao('dre.comprovante', ({ id }) => DX.baixar(DX.url('/api/dre/comprovante', { id })));

const agendada = (i) => i.situacao === 'agendado' || i.situacao === 'confirmar';
DX.acao('dre.despesa', ({ id }) => {
  const i = exigeItem('despesa', id), [situacao, tom] = situacaoDe(i);
  const botoes = i.aberta ? [
    ui.botao({ rotulo: 'Pagar', tipo: 'primario', acao: 'dre.pagar', dados: { id: i.id } }),
    ui.botao({ rotulo: agendada(i) ? 'Mudar o agendamento' : 'Agendar pagamento', acao: 'dre.agendar', dados: { id: i.id }, icone: 'calendario' }),
    ui.botao({ rotulo: 'Cancelar despesa', tipo: 'perigo', acao: 'dre.cancelar', dados: { id: i.id } }),
  ] : [
    i.comprovante ? ui.botao({ rotulo: 'Baixar comprovante', icone: 'baixar', acao: 'dre.comprovante', dados: { id: i.id } }) : null,
    i.situacao === 'pago' && DX.pode('dre', 'total') ? ui.botao({ rotulo: 'Desfazer pagamento', tipo: 'perigo', acao: 'dre.desfazer', dados: { id: i.id } }) : null,
  ].filter(Boolean);
  DX.modal(i.descricao, H`<div class="dx-pilha">
    ${ui.fila([ui.chip('Saída', 'vermelho'), ui.chip(situacao, tom)])}
    ${ui.lista([
      { rotulo: 'Valor', valor: fmt.dinheiro(i.valor), forte: true },
      { rotulo: 'Categoria', valor: i.categoria || '—' },
      { rotulo: 'Favorecido', valor: i.favorecido || '—' },
      { rotulo: 'Vencimento', valor: fmt.data(i.vencimento) },
      agendada(i) ? { rotulo: 'Agendada para', valor: fmt.data(i.data) } : null,
      i.situacao === 'pago' ? { rotulo: 'Pago em', valor: fmt.data(i.pagoEm) } : null,
      { rotulo: 'Competência', valor: i.competencia ? maiuscula(fmt.mes(i.competencia)) : '—' },
      { rotulo: 'Recorrência', valor: i.recorrencia || 'não repete' },
      { rotulo: 'Origem ou campanha', valor: i.origemTexto || '—' },
    ], { linhas: true })}
    ${i.situacao === 'confirmar' ? ui.nota('O dia agendado já passou. Confira no extrato: se o dinheiro saiu, registre em "Pagar"; se não saiu, mude o agendamento.', 'vermelho') : ''}
    ${i.situacao === 'pago' && !i.comprovante ? ui.nota('Pagamento registrado sem comprovante.', 'cinza') : ''}
    ${botoes.length ? ui.fila(botoes, { fim: true }) : ''}
  </div>`, { largura: 'media' });
});
DX.acao('dre.agendar', async ({ id }) => {
  const i = exigeItem('despesa', id), hoje = DX.hoje();
  const r = await DX.perguntar(`Agendar · ${i.descricao}`, [
    { nome: 'para', rotulo: 'Pagar em', tipo: 'data', obrigatorio: true, min: hoje, valor: i.vencimento && i.vencimento >= hoje ? i.vencimento : hoje },
  ], { botao: 'Agendar', enviar: (v) => DX.api('/api/dre/agendar', { id: i.id, para: v.para }) });
  if (!r) return;
  DX.fecharModal();
  DX.aviso(`Pagamento agendado para ${fmt.data(r.para)}.`);
  await DX.recarregar();
});
DX.acao('dre.cancelar', async ({ id }) => {
  const i = exigeItem('despesa', id);
  const r = await DX.perguntar(`Cancelar · ${i.descricao}`, [
    { nome: 'motivo', rotulo: 'Motivo', tipo: 'area', obrigatorio: true, min: 10, max: 1000, dica: 'Ex.: lançada em duplicidade' },
  ], { botao: 'Cancelar despesa', perigo: true, texto: 'A despesa sai das contas a pagar e o motivo fica registrado no Bitrix24.', enviar: (v) => DX.api('/api/dre/cancelar', { id: i.id, motivo: v.motivo }) });
  if (!r) return;
  DX.fecharModal();
  DX.aviso('Despesa cancelada.');
  await DX.recarregar();
});
DX.acao('dre.desfazer', async ({ id }) => {
  const i = exigeItem('despesa', id);
  let feito = null;
  await DX.perguntar(`Desfazer pagamento · ${i.descricao}`, [
    { nome: 'motivo', rotulo: 'Motivo', tipo: 'area', obrigatorio: true, min: 10, max: 1000, dica: 'Ex.: registrada na despesa errada' },
  ], { botao: 'Desfazer pagamento', perigo: true, cancelar: 'Voltar',
    texto: `${fmt.dinheiro(i.valor)} pagos em ${fmt.data(i.pagoEm)}. A despesa volta a ficar em aberto, pelo vencimento, sem data nem valor de pagamento.${i.comprovante ? ' O comprovante sai do CRM, mas o arquivo continua no Drive.' : ''}`,
    enviar: async (v) => { feito = await DX.api('/api/dre/desfazer-pagamento', { id: i.id, motivo: v.motivo }); } });
  if (!feito) return;
  DX.fecharModal();
  DX.aviso(`Pagamento desfeito: a despesa voltou para "${feito.etapa}".`);
  await DX.recarregar();
});
// Valor menor que o da fatura: o servidor recusa com "Falta R$ …" (409) e a tela pergunta o que fazer com o que falta. Devolve a
// resposta do servidor ou null (a pessoa desistiu).
const ehFalta = (e) => !!e && e.status === 409 && /^Falta R\$/.test(e.message);
async function perguntarRestante(corpo, falta, hoje) {
  let feito = null;
  await DX.perguntar('Recebido a menos: o que fazer com o restante?', [
    { nome: 'restante', rotulo: 'O que falta', tipo: 'escolha', obrigatorio: true, opcoes: [
      { valor: 'nova', rotulo: 'Lançar o restante como nova fatura' }, { valor: 'desconto', rotulo: 'Dar como desconto' }] },
    { nome: 'venceRestante', rotulo: 'Vencimento da nova fatura', tipo: 'data', min: hoje, ajuda: 'Só para "nova fatura". Ela entra como outra receita a receber.' },
    { nome: 'motivo', rotulo: 'Motivo do desconto', tipo: 'area', min: 10, max: 500, linhas: 2, ajuda: 'Só para "desconto". Fica no histórico.' },
  ], {
    botao: 'Registrar recebimento', texto: falta.replace(/ Escolha: .*$/, ''),
    enviar: async (v) => { feito = await DX.api('/api/dre/receber', Object.assign({}, corpo, { restante: v.restante }, v.restante === 'nova' ? { venceRestante: v.venceRestante } : { motivo: v.motivo })); feito.escolha = v.restante; },
  });
  return feito;
}
DX.acao('dre.receber', async ({ id }) => {
  const i = exigeItem('fatura', id), hoje = DX.hoje();
  let feito = null, falta = null, corpo = null;
  const r = await DX.perguntar(`Receber · ${i.descricao}`, [
    { nome: 'pagoEm', rotulo: 'Recebido em', tipo: 'data', obrigatorio: true, valor: hoje, max: hoje },
    { nome: 'valorPago', rotulo: 'Valor recebido', tipo: 'dinheiro', obrigatorio: true, min: 0.01, valor: noCampo(i.valor) },
  ], { botao: 'Registrar recebimento', enviar: async (v) => {
    corpo = { id: i.id, pagoEm: v.pagoEm, valorPago: v.valorPago };
    try { feito = await DX.api('/api/dre/receber', corpo); } catch (e) { if (!ehFalta(e)) throw e; falta = e.message; }
  } });
  if (!r) return;
  if (falta) feito = await perguntarRestante(corpo, falta, hoje);
  if (!feito) return;
  DX.aviso(feito.escolha === 'nova' ? 'Recebimento registrado: o restante virou um novo lançamento.' : feito.escolha === 'desconto' ? 'Recebimento registrado com desconto.' : 'Recebimento registrado.');
  await DX.recarregar();
});

// ---------- despesas recorrentes do mês ----------
DX.acao('dre.recorrentes', async () => {
  const mes = painel.lancamentos.mes, p = await DX.api(DX.url('/api/dre/recorrentes', { mes }));
  const novas = p.itens.filter((x) => !x.jaLancada), ja = p.itens.filter((x) => x.jaLancada);
  const titulo = `Despesas recorrentes · ${fmt.mes(mes)}`;
  if (p.cortado) {
    DX.modal(titulo, H`<div class="dx-pilha">${ui.nota(`Há despesas demais em ${fmt.mes(p.anterior)} e ${fmt.mes(mes)} para conferir quais já foram lançadas: a prévia não garantiria que nada sai repetido. Lance as recorrentes uma a uma, em "+ Lançar despesa ou receita".`, 'laranja')}</div>`, { largura: 'media' });
    return;
  }
  if (!novas.length) {
    DX.modal(titulo, H`<div class="dx-pilha">${ui.vazio(p.itens.length
      ? `Todas as despesas mensais de ${fmt.mes(p.anterior)} (${p.itens.length}) já estão lançadas em ${fmt.mes(mes)}. Nada a gerar.`
      : `Nenhuma despesa com recorrência "Mensal" em ${fmt.mes(p.anterior)}. Marque a recorrência ao lançar a despesa para ela voltar todo mês.`, { titulo: 'Nada a gerar', icone: 'check' })}</div>`, { largura: 'media' });
    return;
  }
  const opcoes = novas.map((x) => ({ valor: String(x.id), rotulo: `${x.titulo} · ${fmt.dinheiro(x.valor)}`, sub: DX.juntar([x.categoria, x.favorecido, `vence em ${fmt.data(x.vence)}`, x.conferir ? 'valor varia: confira antes de pagar' : ''], ' · ') }));
  DX.modal(titulo, H`<form data-f="dre.recorrentes" class="dx-pilha">
    <p>Prévia: as despesas mensais de ${fmt.mes(p.anterior)} que ainda não estão em ${fmt.mes(mes)}. Desmarque o que não deve ser lançado; nada é criado antes de você confirmar.</p>
    ${ui.campo({ nome: 'mes', tipo: 'oculto', valor: mes })}
    ${ui.campo({ rotulo: `${fmt.plural(novas.length, 'despesa a lançar', 'despesas a lançar')}`, nome: 'ids', tipo: 'varios', opcoes, valor: opcoes.map((o) => o.valor), obrigatorio: true, colunas: 1 })}
    ${ja.length ? H`<div><p class="dx-mt dx-pq">Já lançadas em ${fmt.mes(mes)} (não serão repetidas):</p><ul class="dre-rec-ja">${ja.map((x) => H`<li>${x.titulo}</li>`)}</ul></div>` : ''}
    ${ui.fila([ui.botao({ rotulo: 'Cancelar', acao: 'dre.fechar' }), ui.botao({ rotulo: 'Gerar as despesas marcadas', tipo: 'primario', enviar: true })], { fim: true })}
  </form>`, { largura: 'grande' });
});
DX.form('dre.recorrentes', async (c) => {
  const ids = [].concat(c.ids || []);
  let r;
  try {
    r = await DX.api('/api/dre/recorrentes', { mes: c.mes, ids });
  } catch (e) {
    // O Bitrix24 falhou no meio ("N de M despesas foram geradas antes da falha"): a prévia aberta ficou velha e as que saíram
    // têm de aparecer na lista — fecha, avisa como erro e refaz a tela.
    if (!/antes da falha/.test(e && e.message)) throw e;
    DX.fecharModal();
    DX.aviso(e.message, true);
    await DX.recarregar();
    return;
  }
  DX.fecharModal();
  DX.aviso(r.criadas.length ? `${fmt.plural(r.criadas.length, 'despesa gerada', 'despesas geradas')}${r.puladas ? `; ${fmt.plural(r.puladas, 'já estava lançada', 'já estavam lançadas')}` : ''}.` : 'Nada foi gerado: as despesas marcadas já estavam lançadas.');
  await DX.recarregar();
});
})();
