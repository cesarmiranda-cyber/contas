/*
 * CRM DEXSATA — módulo "executiva": #executiva (Visão executiva, página 21 do layout).
 * Só leitura: uma chamada a /api/executiva/painel traz a tela inteira. Ordenar a tabela, abrir o detalhe de uma parceira e
 * exportar são feitos aqui, sobre a resposta guardada. De onde sai cada número está no topo de crm/modulos/executiva.js.
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui, fmt = DX.fmt;

DX.css(`
/* como na página 21: o gráfico e a provisão terminam na mesma altura */
.executiva-topo > .dx-duas { align-items: stretch; }
.executiva-topo > .dx-duas > .dx-pilha { align-content: stretch; }
.executiva-grupos { display: grid; gap: 3px; margin: 8px 0 0; padding-left: 10px; border-left: 2px solid var(--ln); color: var(--mt); font-size: 12.5px; line-height: 1.4; }
.executiva-saldo { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--ln); }
.executiva-elo { margin: 14px 0 0; font-size: 13px; }
.executiva-hoje { color: var(--mt); font-size: 12.5px; }
.executiva-alertas { display: grid; gap: 10px; }
/* como na página 21: o tom fica na moldura e no título do alerta; a explicação é texto comum */
.executiva-alertas .dx-ficha.tom .dx-ficha-n { color: var(--tt); }
.executiva-alertas .dx-ficha.tom p { color: var(--tx); }
/* o pé fica dentro do corpo, depois da tabela: no rodapé do cartão ele subiria por cima da última linha */
.executiva-pe { display: flex; align-items: flex-start; gap: 10px 20px; margin: 0 -20px; padding: 12px 20px 0; border-top: 1px solid var(--ln2); color: var(--mt); font-size: 12.5px; }
.executiva-pe > p { flex: 1 1 0; min-width: 0; margin: 0; }
.executiva-pe > .dx-bt { flex: none; margin-left: auto; }
.executiva-nq { white-space: nowrap; }
.executiva-conc p { margin: 10px 0 0; }
/* a tabela de dez colunas ao lado dos alertas: com menos largura as células apertam; com menos ainda, a coluna lateral desce
   para baixo da tabela e os dois cartões dela ficam lado a lado */
@container tela (max-width: 1170px) { .executiva-par .dx-tabela :is(th, td) { padding-inline: 8px; } }
@container tela (max-width: 1099px) {
  .executiva-par > .dx-duas > .dx-pilha { flex-basis: 100%; }
  .executiva-par > .dx-duas > aside.dx-pilha { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
/* celular: os dois cartões da coluna lateral, um embaixo do outro (lado a lado, os valores passavam da borda) */
@container tela (max-width: 479.98px) { .executiva-par > .dx-duas > aside.dx-pilha { grid-template-columns: minmax(0, 1fr); } }
`);

const TOM_DA_LINHA = { pacote: 'marinho', honorarios: 'celeste', orcamento: 'laranja', outras: 'cinza' };
const TONS_DA_BARRA = ['marinho', 'azul', 'celeste'];
const ORDENS = [{ id: 'indicacoes', rotulo: 'Por indicações' }, { id: 'faturamento', rotulo: 'Por faturamento' }, { id: 'variacao', rotulo: 'Por variação' }];
const INDICE_BOM = 0.9, INDICE_ATENCAO = 0.8;

let painel = null;                      // última resposta de /api/executiva/painel: ordenar, detalhar e exportar leem daqui
let ordem = 'indicacoes';

const reais = (v) => fmt.dinheiro(v, 0);
const nomeDoMes = (m) => fmt.mes(m).split(' ')[0];
const curto = (m) => `${fmt.mesCurto(m)}.`;
const dias = (n) => fmt.plural(n, 'dia');
const indicacoes = (n) => fmt.plural(n, 'indicação', 'indicações');
// "Revisa Mais Consultoria" → "Revisa Mais": só no título do alerta, que é estreito (a tabela mostra o nome inteiro).
const nomeCurto = (nome) => String(nome).replace(/(\s+(consultoria|assessoria|advocacia|ltda\.?|eireli|s\.?\s?a\.?|me|epp))+$/i, '') || nome;
const elo = (...pares) => H`<p class="executiva-elo">${DX.juntar(pares.map(([rota, texto]) => H`<a href="${rota}">${texto}</a>`), ' · ')}</p>`;
const periodo = (d) => (d.emCurso ? 'mês' : fmt.mes(d.mes));
// O "Exportar" de cada tabela fica no pé dela: no cabeçalho do cartão ele empurraria o título e as pílulas da página 21.
const exportar = (qual) => ui.botao({ rotulo: 'Exportar', icone: 'baixar', pequeno: true, acao: `executiva.exportar.${qual}` });
// O segundo clique de um clique duplo não baixa o arquivo de novo.
const umaVez = (fn) => (dados, el, ev) => { if (!(ev && ev.detail > 1)) fn(dados, el, ev); };
// No clique duplo, o primeiro clique abre o modal e o segundo cai no fundo que acabou de aparecer, e o fundo fecha o modal
// na hora. Por um segundo, o fundo do modal novo ignora o segundo aperto de um clique duplo; um clique simples ainda fecha.
function segurarCliqueDuplo() {
  const fundos = document.querySelectorAll('.dx-modal-fundo'), fundo = fundos[fundos.length - 1];
  if (!fundo) return;
  const barrar = (ev) => { if (ev.target === fundo && ev.detail > 1) ev.stopPropagation(); };
  document.addEventListener('mousedown', barrar, true);
  setTimeout(() => document.removeEventListener('mousedown', barrar, true), 1000);
}

/* ───────────── topo e indicadores ───────────── */

function topo(d) {
  return ui.cabecalho({
    sobre: 'Diretoria · acesso irrestrito',
    titulo: `Visão executiva — ${fmt.mes(d.mes)}`,
    acoes: [
      ui.botao({ rotulo: 'Exportar relatório', acao: 'executiva.exportar' }),
      ui.botao({ rotulo: d.emCurso ? 'Período: mês atual' : `Período: ${fmt.mes(d.mes)}`, tipo: 'escuro', acao: 'executiva.periodo' }),
    ],
  });
}

function avisoDoPeriodo(d) {
  if (d.emCurso) return '';
  return ui.nota(H`Você está vendo ${fmt.mes(d.mes)}. Inadimplência, provisão, alertas de mora e de termos e a produtividade são sempre os de hoje (${fmt.data(d.hoje)}). <a href="${DX.rota('executiva')}">Voltar ao mês atual</a>`);
}

// Leitura do Bitrix24 que bateu no teto (ele devolve do mais novo para o mais antigo): diz quais números podem estar incompletos.
const emLista = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}` : l[0]);
function textoDoCorte(d) {
  if (!d.cortes || !d.cortes.length) return '';
  const varias = d.cortes.length > 1;
  return `${varias ? 'As leituras' : 'A leitura'} de ${emLista(d.cortes)} ${varias ? 'passaram' : 'passou'} de ${fmt.numero(d.corte)} registros e ${varias ? 'foram cortadas' : 'foi cortada'}: ficaram os mais recentes, e os números que dependem ${varias ? 'delas' : 'dela'} podem estar incompletos. Confira nas telas de detalhe.`;
}
const avisoDeCorte = (d) => (d.cortes && d.cortes.length ? H`<div class="executiva-corte">${ui.nota(textoDoCorte(d), 'laranja')}</div>` : '');

function indicadores(d) {
  const i = d.indicadores, v = i.faturado.variacao, antes = nomeDoMes(d.mesAnterior), inad = i.inadimplencia;
  const mora = inad.parceiras ? `${fmt.plural(inad.parceiras, 'parceira')} em mora`
    : inad.faturas ? fmt.plural(inad.faturas, 'fatura vencida', 'faturas vencidas') : 'nenhuma fatura vencida';
  return ui.kpis([
    { rotulo: 'Faturado no mês', valor: reais(i.faturado.valor), href: DX.rota('faturas'),
      sub: v === null ? `sem faturamento em ${antes} para comparar` : `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt.pct(Math.abs(v))} vs. ${antes}`,
      subTom: v > 0 ? 'verde' : v < 0 ? 'vermelho' : null },
    { rotulo: 'Recebido', valor: reais(i.recebido.valor), href: DX.rota('faturas'),
      sub: i.recebido.pctDoFaturado === null ? 'nada faturado no mês ainda' : `${fmt.pct(i.recebido.pctDoFaturado)} do faturado · inclui multa e juros` },
    { rotulo: d.emCurso ? 'Inadimplência' : 'Inadimplência hoje', valor: reais(inad.valor), tom: inad.valor > 0 ? 'vermelho' : null, sub: mora, href: DX.rota('faturas') },
    // este não é um cartão-link: o link é o da página, dentro da linha de baixo
    { rotulo: 'Resultado do mês', valor: reais(i.resultado.valor), tom: i.resultado.valor < 0 ? 'vermelho' : null,
      sub: H`${i.resultado.margem === null ? '' : `${fmt.pct(i.resultado.margem, 1)} · `}<a href="${DX.rota('dre')}">ver receitas e despesas</a>` },
  ]);
}

/* ───────────── faturamento por linha e provisão ───────────── */

function cartaoFaturamento(d) {
  const f = d.faturamento, titulo = 'Faturamento por linha · últimos 6 meses';
  if (!f.totais.some((v) => v > 0)) {
    return ui.cartao({ id: 'executiva-faturamento', titulo, corpo: ui.vazio('O gráfico mostra, mês a mês, o que entrou em cada linha de receita: pacote mensal, honorários trabalhistas e orçamentos e defesas. Aparece quando a primeira fatura for marcada como paga em Faturas e cobrança.',
      { icone: 'grafico', acoes: ui.botao({ rotulo: 'Abrir faturas e cobrança', href: DX.rota('faturas'), pequeno: true }) }) });
  }
  // "Outras receitas" não está na página 21: só entra na legenda quando existe
  const series = f.linhas.filter((l) => l.id !== 'outras' || l.valores.some((v) => v > 0)).map((l) => ({ nome: l.nome, tom: TOM_DA_LINHA[l.id], valores: l.valores }));
  const ultimo = d.meses.length - 1;
  return ui.cartao({ id: 'executiva-faturamento',
    titulo,
    sub: 'Regime de caixa: o que entrou em cada mês, pela data do pagamento.',
    corpo: H`${ui.colunas({
      rotulos: d.meses.map((m) => fmt.mesCurto(m)), series, empilhado: true, formato: 'dinheiro', destaque: 'ultimo', altura: 220,
      notas: d.emCurso ? d.meses.map((m, k) => (k === ultimo ? `até ${fmt.data(d.hoje)}` : '')) : null,
    })}${elo([DX.rota('dre'), 'Abrir receitas e despesas'])}`,
  });
}

function cartaoProvisao(d) {
  const p = d.provisao, titulo = `Provisão · próximos ${p.dias} dias`;
  if (!p.entradasN && !p.saidasN) {
    return ui.cartao({ id: 'executiva-provisao', titulo, corpo: ui.vazio(`Aqui entram as faturas em aberto que vencem nos próximos ${p.dias} dias (entradas previstas) e as despesas a pagar no mesmo período (saídas previstas), com o saldo projetado. Aparece quando houver fatura lançada em Faturas e cobrança ou despesa lançada em Receitas e despesas.`,
      { icone: 'dinheiro', acoes: ui.botao({ rotulo: 'Abrir receitas e despesas', href: DX.rota('dre'), pequeno: true }) }) });
  }
  const g = Object.fromEntries(p.grupos.map((x) => [x.id, x]));
  // como na página: um grupo por linha; tráfego e aluguel dividem a mesma
  const linha = (...ids) => ids.filter((id) => g[id] && g[id].valor > 0).map((id, k) => `${k ? g[id].nome.toLowerCase() : g[id].nome} · ${reais(g[id].valor)}`).join(' · ');
  const linhas = [linha('folha'), linha('remuneracoes'), linha('impostos'), linha('trafego', 'aluguel'), linha('outros')].filter(Boolean);
  if (p.atrasadas > 0) linhas.push(`Já vencidas e ainda não pagas (incluídas) · ${reais(p.atrasadas)}`);
  return ui.cartao({ id: 'executiva-provisao',
    titulo,
    corpo: H`${ui.lista([
      { rotulo: 'Entradas previstas', valor: reais(p.entradas), tom: 'verde' },
      { rotulo: 'Saídas previstas', valor: reais(p.saidas), tom: 'vermelho' },
    ])}${linhas.length ? H`<div class="executiva-grupos">${linhas.map((t) => H`<span>${t}</span>`)}</div>` : ''}
    <div class="executiva-saldo">${ui.lista([{ rotulo: 'Saldo projetado', valor: reais(p.saldo), forte: true, tom: p.saldo < 0 ? 'vermelho' : null }])}</div>
    ${elo([DX.rota('faturas'), 'Abrir faturas e cobrança'], [DX.rota('dre'), 'receitas e despesas'])}`,
  });
}

/* ───────────── empresas parceiras ───────────── */

function ordenadas(d) {
  const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR');
  // "nova" vem antes de qualquer alta; quem não tem mês anterior para comparar fica no fim
  const peso = (p) => (p.nova ? Infinity : p.variacao === null ? -Infinity : p.variacao);
  const l = d.parceiras.slice();
  if (ordem === 'faturamento') return l.sort((a, b) => b.faturado - a.faturado || b.total - a.total || porNome(a, b));
  if (ordem === 'variacao') return l.sort((a, b) => (peso(a) === peso(b) ? 0 : peso(b) - peso(a)) || b.total - a.total || porNome(a, b));
  return l.sort((a, b) => b.total - a.total || b.faturado - a.faturado || porNome(a, b));
}

function cartaoParceiras(d) {
  const titulo = 'Empresas parceiras · indicações e faturamento';
  if (!d.parceiras.length) {
    return ui.cartao({ titulo, corpo: ui.vazio('Cada empresa parceira aparece aqui com as indicações do mês (as que ainda esperam o SIM do cliente, as com anuência e as defesas), a comparação com o mês anterior, o faturado e o que está em aberto. A lista se preenche quando as parceiras forem cadastradas no Bitrix24 como empresas do tipo "Parceiro" e enviarem indicações pelo Portal.', { icone: 'pessoas' }) });
  }
  const tabela = ui.tabela({
    colunas: [
      { rotulo: 'Empresa', forte: true, celula: (p) => H`${p.nome}${p.sitPortal && p.sitPortal !== 'Ativa' ? H` ${ui.chip(`Portal: ${p.sitPortal.toLowerCase()}`, p.sitPortal === 'Suspensa' ? 'laranja' : 'cinza')}` : ''}` },
      { rotulo: 'Indicações', chave: 'indicacoes' },
      { rotulo: 'Com anuência', chave: 'comAnuencia' },
      { rotulo: 'Defesas', chave: 'defesas' },
      { rotulo: `Total ${curto(d.mes).toLowerCase()}`, chave: 'total', forte: true },
      { rotulo: curto(d.mesAnterior), chave: 'anterior' },
      { rotulo: 'Variação', celula: (p) => (p.nova ? H`<b class="dx-cor t-azul">nova</b>` : ui.variacao(p.variacao)) },
      { rotulo: '6 meses', celula: (p) => ui.mini(p.serie) },
      { rotulo: 'Faturado no mês', forte: true, celula: (p) => H`<span class="executiva-nq">${reais(p.faturado)}</span>` },
      { rotulo: 'Em aberto', celula: (p) => (p.emAberto > 0 ? H`<span class="executiva-nq dx-cor t-vermelho">${reais(p.emAberto)}</span>` : null) },
    ],
    linhas: ordenadas(d), altura: false,
    linha: (p) => ({ acao: 'executiva.parceira', dados: { id: p.id } }),
  });
  // parceiras cadastradas que ainda não operaram: a tabela zerada diz o que vai preenchê-la
  const parado = d.parceiras.every((p) => !p.seisMeses && !p.ativos && !p.faturado && !p.emAberto);
  return ui.cartao({
    titulo,
    acoes: ui.pilulas(ORDENS, ordem, 'executiva.ordem', { rotulo: 'Ordenar as parceiras' }),
    corpo: H`${tabela}<div class="executiva-pe"><p>${parado ? 'Nenhuma parceira enviou indicação nem tem fatura no mês ainda: os números se preenchem quando elas enviarem indicações pelo Portal do Parceiro e as faturas forem lançadas em Faturas e cobrança. ' : ''}${d.semParceira
      ? `Fora da tabela: ${fmt.plural(d.semParceira, 'indicação recebida', 'indicações recebidas')} no mês sem empresa parceira (cadastro manual). ${d.semParceira === 1 ? 'Ela entra' : 'Elas entram'} no funil das indicações. ` : ''}<a href="${DX.rota('pastas')}">Abrir pastas dos clientes</a> · <a href="${DX.rota('faturas')}">faturas e cobrança</a></p>${exportar('parceiras')}</div>`,
  });
}

/* ───────────── alertas e concentração ───────────── */

function tituloDoAlerta(x) {
  const f = x.fatos, nome = nomeCurto(x.empresa);
  const que = x.tipo === 'queda' ? `queda de ${fmt.pct(f.queda.pct)}` : x.tipo === 'termos_vencidos' ? 'termos vencidos'
    : x.tipo === 'mora' ? (f.maiorVolume ? 'maior volume, em mora' : 'em mora') : x.tipo === 'termos_vencendo' ? 'termos vencendo'
      : x.tipo === 'nova' ? 'nova parceira' : 'sem aceite dos termos';
  return `${nome} · ${que}`;
}
function textoDoAlerta(x) {
  const f = x.fatos, frases = [];
  if (f.queda) frases.push(f.queda.sequencia >= 2 ? `${f.queda.sequencia}º mês seguido em queda: de ${f.queda.de} para ${f.queda.para}.` : `Indicações caíram de ${f.queda.de} para ${f.queda.para}.`);
  if (f.nova) frases.push(`${indicacoes(f.nova.total)} no primeiro mês.`);
  if (f.mora) {
    const ha = `há ${dias(f.mora.dias)}`;
    if (f.queda) frases.push(`Fatura em atraso ${ha}.`);
    else frases.push(`${f.maiorCrescimento ? `Maior crescimento (+${fmt.pct(f.crescimento)}), mas com ` : f.crescimento ? `Indicações em alta (+${fmt.pct(f.crescimento)}), mas com ` : ''}${reais(f.mora.valor)} ${f.mora.valor === 1 ? 'vencido' : 'vencidos'} ${ha}.`);
  }
  if (f.termos) {
    const t = f.termos;
    frases.push(t.situacao === 'vencidos' ? `Termos de conformidade vencidos há ${dias(t.dias)} (${fmt.data(t.venceEm)}).`
      : t.situacao === 'vencendo' ? `Termos de conformidade vencem ${t.dias ? `em ${dias(t.dias)}` : 'hoje'} (${fmt.data(t.venceEm)}).`
        : 'Ainda não aceitou os termos de conformidade.');
  }
  if (f.queda && !f.mora && !f.termos) frases.push('Sugestão: contato comercial.');
  return frases.join(' ');
}
// Para onde o alerta leva: a tela em que dá para agir sobre ele.
const destinoDoAlerta = (x) => (x.fatos.mora ? DX.rota('faturas') : x.fatos.termos ? DX.rota('perfis', 'termos') : DX.rota('pastas'));

function cartaoAlertas(d) {
  return ui.cartao({ id: 'executiva-alertas',
    titulo: 'Alertas comerciais',
    corpo: d.alertas.length
      ? H`<div class="executiva-alertas">${d.alertas.map((x) => ui.ficha({ titulo: tituloDoAlerta(x), texto: textoDoAlerta(x), tom: x.tom, href: destinoDoAlerta(x) }))}</div>`
      : ui.vazio('Nenhum alerta agora. Entram aqui: parceira com queda de 30% ou mais nas indicações, fatura vencida, termos de conformidade vencidos ou vencendo em 30 dias e parceira nova.', { icone: 'sino' }),
  });
}

function cartaoConcentracao(d) {
  const c = d.concentracao, titulo = 'Concentração da receita';
  if (!c.partes.length) {
    return ui.cartao({ id: 'executiva-concentracao', titulo, corpo: ui.vazio(`A barra mostra quanto do faturamento do mês vem de cada parceira e avisa quando uma só passa de ${fmt.pct(c.limite)}. Aparece quando houver fatura de parceira com competência no mês.`, { icone: 'grafico' }) });
  }
  // como na página: as três maiores em azul e o resto junto, em cinza
  const partes = c.partes.slice(0, 3).map((p, k) => ({ rotulo: p.nome, valor: p.valor, tom: TONS_DA_BARRA[k] })), resto = c.partes.slice(3);
  if (resto.length) partes.push({ rotulo: resto.length === 1 ? resto[0].nome : `Outras ${resto.length} parceiras`, valor: resto.reduce((s, p) => s + p.valor, 0), tom: 'prata' });
  const frase = c.duasMaiores === null ? `Todo o faturamento das parceiras no mês vem de uma só: ${c.maior.nome}.`
    : `As 2 maiores parceiras somam ${fmt.pct(c.duasMaiores)} do faturamento do mês.`;
  return ui.cartao({ id: 'executiva-concentracao',
    titulo,
    corpo: H`<div class="executiva-conc">${ui.barra(partes, { legenda: false, formato: 'dinheiro' })}
      <p>${frase}</p>
      ${c.acima ? ui.nota(`${c.maior.nome} concentra ${fmt.pct(c.maior.pct, 1)}: acima do limite de ${fmt.pct(c.limite)} numa só parceira.`, 'vermelho') : ''}
      <p class="dx-mt dx-pq">Maior: ${c.maior.nome}, ${fmt.pct(c.maior.pct, 1)} de ${reais(c.base)} faturados das parceiras. Alerta acima de ${fmt.pct(c.limite)} numa só.</p>
    </div>${elo([DX.rota('faturas'), 'Abrir faturas e cobrança'])}`,
  });
}

/* ───────────── produtividade ───────────── */

const horas = (min) => (min > 0 ? fmt.duracao(min) : null);
const semMovimento = (l) => !(l.n1 || l.n2 || l.n3 || l.minLiquido || l.minIndireto || l.atrasados || l.reagendados);

function cartaoProdutividade(d) {
  const p = d.produtividade, h = p.hoje, titulo = `Produtividade por complexidade · ${p.dias} dias úteis`;
  if (p.linhas.every(semMovimento) && !h.prazos) {
    return ui.cartao({ id: 'executiva-produtividade', titulo, corpo: ui.vazio('A tabela compara, por advogado, as horas-padrão dos prazos cumpridos (N1, N2 e N3) com as horas líquidas lançadas na peça, e mostra tempo indireto, atrasados e reagendamentos. Aparece quando os advogados cumprirem prazos e lançarem o tempo em Meus prazos.',
      { icone: 'relogio', acoes: ui.botao({ rotulo: 'Abrir publicações e distribuição', href: DX.rota('publicacoes'), pequeno: true }) }) });
  }
  const pd = p.padrao;
  return ui.cartao({ id: 'executiva-produtividade',
    titulo,
    acoes: H`<span class="executiva-hoje">hoje: ${fmt.plural(h.prazos, 'prazo')} · ${fmt.plural(h.concluidos, 'concluído')} · ${fmt.plural(h.atrasados, 'atrasado')}</span>`,
    corpo: H`${ui.tabela({
      colunas: [
        { rotulo: '#', celula: (l, k) => k + 1 },
        { rotulo: 'Advogado', chave: 'nome', forte: true },
        { rotulo: 'Prazos N1 · N2 · N3', celula: (l) => H`<span class="executiva-nq">${l.n1} · ${l.n2} · ${l.n3}</span>` },
        { rotulo: 'Horas-padrão', celula: (l) => horas(l.minPadrao) },
        { rotulo: 'Horas líquidas na peça', celula: (l) => horas(l.minLiquido) },
        { rotulo: 'Tempo indireto', celula: (l) => horas(l.minIndireto) },
        { rotulo: 'Índice ajustado', celula: (l) => (l.indice === null ? null : ui.chip(fmt.pct(Math.round(l.indice * 100)), l.indice >= INDICE_BOM ? 'verde' : l.indice >= INDICE_ATENCAO ? 'laranja' : 'vermelho')) },
        { rotulo: 'Atrasados', celula: (l) => H`<span class="dx-cor ${l.atrasados ? 't-vermelho' : 't-verde'}">${l.atrasados}</span>` },
        { rotulo: 'Reagend.', celula: (l) => (l.reagendadosPct === null ? null : fmt.pct(l.reagendadosPct)) },
      ],
      linhas: p.linhas, altura: false,
    })}<div class="executiva-pe"><p>Índice = horas-padrão ÷ horas líquidas. Padrão: N1 ${fmt.duracao(pd.N1)} · N2 ${fmt.duracao(pd.N2)} · N3 ${fmt.duracao(pd.N3)}. Só dias úteis, sem a 1h de refeição e sem tempo indireto (conferência de documentos, IA, audiências, reuniões). Visível só para coordenação e diretoria. <a href="${DX.rota('publicacoes')}">Abrir publicações e distribuição</a></p>${exportar('produtividade')}</div>`,
  });
}

/* ───────────── funil das indicações e tese trabalhista ───────────── */

function cartaoFunil(d) {
  const titulo = `Funil das indicações · ${periodo(d)}`;
  if (!d.funil.some((e) => e.valor > 0)) {
    return ui.cartao({ id: 'executiva-funil', titulo, corpo: ui.vazio('Mostra quantas indicações foram recebidas no mês e quantas delas já chegaram ao SIM do cliente, ao aceite do advogado e ao protocolo. Aparece com a primeira indicação enviada pelo Portal ou cadastrada à mão.', { icone: 'filtro' }) });
  }
  return ui.cartao({ id: 'executiva-funil',
    titulo,
    sub: d.emCurso ? 'Das recebidas no mês, quantas já passaram de cada etapa.' : `Das recebidas em ${fmt.mes(d.mes)}, quantas já passaram de cada etapa.`,
    corpo: H`${ui.barras(d.funil.map((e) => ({ rotulo: e.rotulo, valor: e.valor, texto: e.pct === null ? fmt.numero(e.valor) : `${fmt.numero(e.valor)} · ${fmt.pct(e.pct)}` })), { degrade: true })}${elo([DX.rota('pastas'), 'Abrir pastas dos clientes'])}`,
  });
}

function cartaoTrabalhista(d) {
  const t = d.trabalhista, a = t.acordos, titulo = `Tese trabalhista · ${periodo(d)}`;
  const elos = elo([DX.rota('funil'), 'Abrir funil trabalhista'], [DX.rota('acordos'), 'acordos e repasses']);
  if (!t.leads && !t.contratos && !t.ativos && !t.protocoladas && !a.parcelas && !t.trafego) {
    return ui.cartao({ id: 'executiva-trabalhista', titulo, corpo: H`${ui.vazio(`Leads do tráfego pago, contratos assinados, custo por contrato e os acordos a receber em ${a.dias} dias. Aparece quando chegar o primeiro lead ao funil trabalhista.`, { icone: 'balanca' })}${elos}` });
  }
  const outros = t.leads - t.leadsTrafego;
  return ui.cartao({ id: 'executiva-trabalhista',
    titulo,
    corpo: H`${ui.lista([
      { rotulo: 'Leads do tráfego pago', valor: fmt.numero(t.leadsTrafego), sub: outros > 0 ? `mais ${fmt.plural(outros, 'lead')} de outras origens` : null },
      { rotulo: 'Contratos assinados', valor: t.conversao === null ? fmt.numero(t.contratos) : `${fmt.numero(t.contratos)} · ${fmt.pct(t.conversao)}` },
      { rotulo: 'Custo por contrato', valor: t.custoPorContrato === null ? '—' : fmt.dinheiro(t.custoPorContrato), sub: t.custoPorContrato === null ? (t.trafego > 0 ? `${reais(t.trafego)} de tráfego, nenhum contrato` : 'sem contrato assinado no mês') : null },
      { rotulo: 'Processos ativos', valor: fmt.numero(t.ativos), sub: t.protocoladas ? `${fmt.plural(t.protocoladas, 'ação protocolada', 'ações protocoladas')} no mês` : null },
      { rotulo: `Acordos a receber (${a.dias} dias)`, valor: reais(a.valor), sub: a.parcelas ? `${fmt.plural(a.parcelas, 'parcela')} · ${reais(a.honorarios)} de honorários` : null },
    ])}${elos}`,
  });
}

// Orçamentos que as parceiras recusaram no Portal, no mês, pelo motivo que deram; e o que o comercial recuperou.
function cartaoRecusas(d) {
  const r = d.recusas || { ligada: false, motivos: [] }, titulo = `Orçamentos recusados por motivo · ${periodo(d)}`;
  if (!r.motivos.length) {
    return ui.cartao({ id: 'executiva-recusas', titulo, corpo: ui.vazio(r.ligada ? 'Nenhum orçamento recusado pelas parceiras no mês.' : 'Aparece quando a automação de follow-ups estiver ligada (Parâmetros): cada recusa vira um follow-up de recuperação para o comercial.', { icone: 'filtro' }) });
  }
  const total = r.motivos.reduce((n, m) => n + m.total, 0), recuperados = r.motivos.reduce((n, m) => n + m.recuperado, 0);
  return ui.cartao({ id: 'executiva-recusas', titulo,
    sub: `${fmt.plural(total, 'recusa')} · ${fmt.plural(recuperados, 'recuperada')}`,
    corpo: H`${ui.lista(r.motivos.map((m) => ({ rotulo: m.motivo, valor: fmt.numero(m.total), sub: DX.juntarTexto([fmt.dinheiro(m.valor), m.recuperado ? `${m.recuperado} recuperado${m.recuperado === 1 ? '' : 's'}` : '', m.aberta ? `${m.aberta} em recuperação` : '', m.perdido + m.definitivo ? `${m.perdido + m.definitivo} perdido${m.perdido + m.definitivo === 1 ? '' : 's'}` : ''], ' · ') })))}${elo([DX.rota('indicacoes'), 'Abrir funil de indicações'])}`,
  });
}

/* ───────────── detalhe da parceira ───────────── */

function termosEmTexto(t) {
  if (t.situacao === 'vencidos') return `vencidos há ${dias(t.dias)} (${fmt.data(t.venceEm)})`;
  if (t.situacao === 'vencendo') return `vencem ${t.dias ? `em ${dias(t.dias)}` : 'hoje'} (${fmt.data(t.venceEm)})`;
  if (t.situacao === 'sem_aceite') return 'ainda sem aceite';
  return t.venceEm ? `em dia até ${fmt.data(t.venceEm)}` : 'em dia';
}

DX.acao('executiva.parceira', ({ id }) => {
  const d = painel, p = d && d.parceiras.find((x) => String(x.id) === String(id));
  if (!p) return;
  const t = p.termos, comparacao = p.nova ? 'primeiro mês com indicações' : p.variacao === null ? 'sem base para comparar' : `${p.variacao > 0 ? '+' : p.variacao < 0 ? '−' : ''}${fmt.pct(Math.abs(p.variacao))} sobre o mês anterior`;
  DX.modal(p.nome, H`<div class="dx-pilha">${ui.lista([
    { rotulo: 'Situação do portal', valor: p.sitPortal || 'não informada', tom: p.sitPortal === 'Suspensa' ? 'laranja' : null },
    { rotulo: 'Termos de conformidade', valor: termosEmTexto(t), tom: t.situacao === 'vencidos' ? 'vermelho' : t.situacao === 'em_dia' ? null : 'laranja' },
    { rotulo: `Indicações em ${fmt.mes(d.mes)}`, valor: fmt.numero(p.total), sub: `${p.indicacoes} aguardando o SIM do cliente · ${p.comAnuencia} com anuência · ${fmt.plural(p.defesas, 'defesa')}` },
    { rotulo: `Indicações em ${fmt.mes(d.mesAnterior)}`, valor: fmt.numero(p.anterior), sub: comparacao },
    { rotulo: 'Indicações em 6 meses', valor: fmt.numero(p.seisMeses), sub: `${fmt.plural(p.ativos, 'caso ativo', 'casos ativos')} hoje` },
    { rotulo: 'Taxa de aprovação · 6 meses', valor: p.taxaAprovacao === null ? '—' : fmt.pct(p.taxaAprovacao), sub: 'das recebidas em 6 meses: pastas aceitas pelo advogado ÷ aceitas e reprovadas' },
    { rotulo: 'Faturado no mês', valor: fmt.dinheiro(p.faturado), sub: p.participacao === null ? null : `${fmt.pct(p.participacao, 1)} do faturado das parceiras` },
    { rotulo: 'Recebido', valor: fmt.dinheiro(p.recebido) },
    { rotulo: 'Em aberto (vencido)', valor: p.emAberto > 0 ? fmt.dinheiro(p.emAberto) : '—', tom: p.emAberto > 0 ? 'vermelho' : null, sub: p.emAberto > 0 ? `a mais antiga venceu há ${dias(p.vencidaHaDias)}` : null },
  ], { linhas: true })}${ui.fila([
    ui.botao({ rotulo: 'Faturas e cobrança', href: DX.rota('faturas') }), ui.botao({ rotulo: 'Pastas dos clientes', href: DX.rota('pastas') }),
  ], { fim: true })}</div>`, { largura: 'media' });
  segurarCliqueDuplo();
});

/* ───────────── ordenar, período e exportar ───────────── */

DX.acao('executiva.ordem', ({ id }) => {
  if (!painel || !ORDENS.some((o) => o.id === id)) return;
  ordem = id;
  const caixa = DX.montar('#executiva-parceiras', cartaoParceiras(painel));
  // o botão clicado foi refeito junto com o cartão: o foco volta para a pílula escolhida
  const ativa = caixa && caixa.querySelector('[aria-pressed="true"]');
  if (ativa) ativa.focus({ preventScroll: true });
});

DX.acao('executiva.periodo', async () => {
  const d = painel;
  if (!d) return;
  const pergunta = DX.perguntar('Período', [{
    nome: 'mes', rotulo: 'Mês', tipo: 'selecao', obrigatorio: true, valor: d.mes,
    opcoes: d.periodos.map((m) => ({ valor: m, rotulo: m === d.mesAtual ? `${fmt.mes(m)} (mês atual)` : fmt.mes(m) })),
    ajuda: 'Mudam com o mês: faturado, recebido, resultado, gráfico, parceiras, concentração, funil e tese trabalhista. Inadimplência, provisão e produtividade são sempre os de hoje.',
  }], { botao: 'Ver período' });
  segurarCliqueDuplo();
  const r = await pergunta;
  if (r) DX.ir(DX.rota('executiva', { mes: r.mes === d.mesAtual ? '' : r.mes }));
});

const ouVazio = (v) => (v === null || v === undefined ? '' : v);

DX.acao('executiva.exportar.parceiras', umaVez(() => {
  const d = painel;
  if (!d) return;
  DX.csv(`parceiras-${d.mes}.csv`,
    ['Empresa', 'Código', 'Situação do portal', 'Termos de conformidade', 'Indicações', 'Com anuência', 'Defesas', `Total ${curto(d.mes).toLowerCase()}`, curto(d.mesAnterior), 'Variação (%)']
      .concat(d.meses.map((m) => `${fmt.mesCurto(m)}/${m.slice(2, 4)}`), ['Indicações em 6 meses', 'Casos ativos', 'Taxa de aprovação em 6 meses (%)', 'Faturado no mês', 'Recebido', 'Em aberto', 'Participação no faturado (%)']),
    ordenadas(d).map((p) => [p.nome, p.codigo, p.sitPortal, termosEmTexto(p.termos), p.indicacoes, p.comAnuencia, p.defesas, p.total, p.anterior, p.nova ? 'nova' : ouVazio(p.variacao)]
      .concat(p.serie, [p.seisMeses, p.ativos, ouVazio(p.taxaAprovacao), p.faturado, p.recebido, p.emAberto, ouVazio(p.participacao)])));
}));

DX.acao('executiva.exportar.produtividade', umaVez(() => {
  const d = painel;
  if (!d) return;
  DX.csv(`produtividade-${d.hoje}.csv`,
    ['#', 'Advogado', 'Prazos N1', 'Prazos N2', 'Prazos N3', 'Horas-padrão (min)', 'Horas líquidas na peça (min)', 'Tempo indireto (min)', 'Índice ajustado (%)', 'Atrasados', 'Reagendamentos', 'Prazos reagendados (%)'],
    d.produtividade.linhas.map((l, k) => [k + 1, l.nome, l.n1, l.n2, l.n3, l.minPadrao, l.minLiquido, l.minIndireto, l.indice === null ? '' : Math.round(l.indice * 100), l.atrasados, l.reagendados, ouVazio(l.reagendadosPct)]));
}));

// O relatório é a tela em linhas: bloco, item, valor e detalhe, para abrir no Excel.
DX.acao('executiva.exportar', umaVez(() => {
  const d = painel;
  if (!d) return;
  const L = [], por = (bloco, item, valor, detalhe) => L.push([bloco, item, ouVazio(valor), detalhe || '']);
  const i = d.indicadores, p = d.provisao, c = d.concentracao, t = d.trabalhista, pr = d.produtividade;
  if (d.cortes && d.cortes.length) por('Aviso', 'Leituras cortadas', '', textoDoCorte(d));
  por('Indicadores', 'Faturado no mês', i.faturado.valor, i.faturado.variacao === null ? '' : `${i.faturado.variacao}% sobre ${nomeDoMes(d.mesAnterior)} (${fmt.dinheiro(i.faturado.anterior)})`);
  por('Indicadores', 'Recebido', i.recebido.valor, i.recebido.pctDoFaturado === null ? '' : `${i.recebido.pctDoFaturado}% do faturado; inclui multa e juros`);
  por('Indicadores', `Inadimplência em ${fmt.data(d.hoje)}`, i.inadimplencia.valor, `${fmt.plural(i.inadimplencia.faturas, 'fatura vencida', 'faturas vencidas')} · ${fmt.plural(i.inadimplencia.parceiras, 'parceira')} em mora`);
  por('Indicadores', 'Despesas do mês', i.resultado.despesas);
  por('Indicadores', 'Resultado do mês', i.resultado.valor, i.resultado.margem === null ? '' : `margem de ${fmt.pct(i.resultado.margem, 1)}`);
  d.meses.forEach((m, k) => {
    for (const l of d.faturamento.linhas) por('Faturamento por linha (caixa)', `${fmt.mes(m)} · ${l.nome}`, l.valores[k]);
    por('Faturamento por linha (caixa)', `${fmt.mes(m)} · Total`, d.faturamento.totais[k], d.emCurso && k === d.meses.length - 1 ? `até ${fmt.data(d.hoje)}` : '');
  });
  por(`Provisão ${p.dias} dias`, 'Entradas previstas', p.entradas, `${fmt.plural(p.entradasN, 'fatura')} até ${fmt.data(p.ate)}`);
  por(`Provisão ${p.dias} dias`, 'Saídas previstas', p.saidas, `${fmt.plural(p.saidasN, 'despesa')} até ${fmt.data(p.ate)}${p.atrasadas > 0 ? `, das quais ${fmt.dinheiro(p.atrasadas)} já vencidas` : ''}`);
  for (const g of p.grupos) por(`Provisão ${p.dias} dias`, `Saídas · ${g.nome}`, g.valor);
  por(`Provisão ${p.dias} dias`, 'Saldo projetado', p.saldo);
  for (const x of ordenadas(d)) {
    por('Empresas parceiras', `${x.nome} · indicações no mês`, x.total, `${x.indicacoes} aguardando o SIM · ${x.comAnuencia} com anuência · ${fmt.plural(x.defesas, 'defesa')} · mês anterior: ${x.anterior}${x.nova ? ' · nova' : ''}`);
    por('Empresas parceiras', `${x.nome} · faturado no mês`, x.faturado, x.emAberto > 0 ? `em aberto: ${fmt.dinheiro(x.emAberto)}` : '');
  }
  for (const x of d.alertas) por('Alertas comerciais', tituloDoAlerta(x), '', textoDoAlerta(x));
  for (const x of c.partes) por('Concentração da receita', x.nome, x.valor, `${fmt.pct(x.pct, 1)} do faturado das parceiras`);
  if (c.maior) por('Concentração da receita', 'Maior parceira', c.maior.pct, `${c.maior.nome} · limite de atenção: ${fmt.pct(c.limite)}${c.acima ? ' · ACIMA DO LIMITE' : ''}`);
  pr.linhas.forEach((l, k) => por(`Produtividade ${pr.dias} dias úteis`, `${k + 1}. ${l.nome}`, l.indice === null ? '' : Math.round(l.indice * 100),
    `índice em % · N1 ${l.n1} · N2 ${l.n2} · N3 ${l.n3} · padrão ${fmt.duracao(l.minPadrao)} · líquidas ${fmt.duracao(l.minLiquido)} · indireto ${fmt.duracao(l.minIndireto)} · atrasados ${l.atrasados}`));
  por(`Produtividade ${pr.dias} dias úteis`, 'Hoje', pr.hoje.prazos, `prazos do dia · ${pr.hoje.concluidos} concluídos · ${pr.hoje.atrasados} atrasados`);
  for (const e of d.funil) por('Funil das indicações', e.rotulo, e.valor, e.pct === null ? '' : `${e.pct}% das recebidas`);
  for (const m of (d.recusas && d.recusas.motivos) || []) por('Orçamentos recusados por motivo', m.motivo, m.total, `${fmt.dinheiro(m.valor)} · ${m.recuperado} recuperados · ${m.aberta} em recuperação · ${m.perdido + m.definitivo} perdidos`);
  por('Tese trabalhista', 'Leads do tráfego pago', t.leadsTrafego, t.leads > t.leadsTrafego ? `mais ${t.leads - t.leadsTrafego} de outras origens` : '');
  por('Tese trabalhista', 'Contratos assinados', t.contratos, t.conversao === null ? '' : `${t.conversao}% dos leads do mês`);
  por('Tese trabalhista', 'Custo por contrato', t.custoPorContrato, `tráfego pago do mês: ${fmt.dinheiro(t.trafego)}`);
  por('Tese trabalhista', 'Processos ativos', t.ativos, `${fmt.plural(t.protocoladas, 'ação protocolada', 'ações protocoladas')} no mês`);
  por('Tese trabalhista', `Acordos a receber (${t.acordos.dias} dias)`, t.acordos.valor, `${fmt.plural(t.acordos.parcelas, 'parcela')} · honorários: ${fmt.dinheiro(t.acordos.honorarios)}`);
  DX.csv(`visao-executiva-${d.mes}.csv`, ['Bloco', 'Item', 'Valor', 'Detalhe'], L);
}));

/* ───────────── a tela ───────────── */

DX.tela('executiva', {
  titulo: 'Visão executiva',
  abrir: async ({ q }) => {
    let d;
    try {
      d = await DX.api(DX.url('/api/executiva/painel', { mes: q.mes }));
    } catch (e) {
      if (e.status !== 400 || !q.mes) throw e;
      // mês do endereço que o painel não mostra (digitado à mão, link antigo): diz por quê e abre o mês atual
      DX.aviso(e.message, true);
      DX.ir(DX.rota('executiva'), { trocar: true });
      return null;
    }
    painel = d;
    return H`${topo(d)}${avisoDeCorte(d)}${avisoDoPeriodo(d)}${indicadores(d)}
      <div class="executiva-topo">${ui.duas([cartaoFaturamento(d)], [cartaoProvisao(d)])}</div>
      <div class="executiva-par">${ui.duas([H`<div id="executiva-parceiras">${cartaoParceiras(d)}</div>`], [cartaoAlertas(d), cartaoConcentracao(d)], { estreita: true })}</div>
      <div class="executiva-par">${ui.duas([cartaoProdutividade(d)], [cartaoFunil(d), cartaoRecusas(d), cartaoTrabalhista(d)], { estreita: true })}</div>`;
  },
});
})();
