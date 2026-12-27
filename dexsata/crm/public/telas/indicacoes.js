/*
 * CRM DEXSATA — módulo "indicacoes": #indicacoes (Funil de indicações).
 * Tudo o que as parceiras enviam pelo Portal do Parceiro, no Bitrix24, no padrão do Funil trabalhista: colunas por etapa,
 * cartões e indicadores no topo. Cinco abas: indicações e defesas (funil Indicações, com os rascunhos), chamados, diligências,
 * documentos monitorados (o que cada parceira monitora para a captação de defesas, mascarado, com as defesas captadas de cada um)
 * e a atividade no Portal (cada ação das pessoas das parceiras, da auditoria do Portal, com o que pede ação da DEXSATA).
 * Só fala com /api/indicacoes/…. Nada anda de etapa aqui: cada caso abre um painel com os atalhos para a tela que age.
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui, fmt = DX.fmt;

DX.css(`
.indicacoes-filtros { display: grid; grid-template-columns: minmax(180px, 1.2fr) minmax(140px, .8fr) minmax(180px, 1.4fr) auto; align-items: end; gap: 10px 12px; }
.indicacoes-filtros .dx-campo { margin: 0; min-width: 0; }
.indicacoes-filtros .indicacoes-bts { display: flex; gap: 6px; flex-wrap: wrap; }
@container tela (max-width: 900px) { .indicacoes-filtros { grid-template-columns: 1fr 1fr; } .indicacoes-filtros .indicacoes-bts { grid-column: 1 / -1; } }
@container tela (max-width: 480px) { .indicacoes-filtros { grid-template-columns: minmax(0, 1fr); } }
.indicacoes-quadro.dx-quadro { grid-auto-columns: auto; }
.indicacoes-quadro .dx-qcol { width: 212px; }
.indicacoes-quadro .dx-qcol.recolhida { width: 118px; }
.indicacoes-quadro .dx-qcol.recolhida h3 { font-size: 12.5px; }
.indicacoes-rec { display: grid; gap: 6px; justify-items: start; color: var(--mt); font-size: 12px; line-height: 1.35; }
.indicacoes-rec b { color: var(--nv); font-size: 20px; font-variant-numeric: tabular-nums; }
.indicacoes-cartao p { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
.indicacoes-cartao .dx-chip { font-size: 11px; }
.indicacoes-mais { margin: 0; padding: 6px 4px 2px; color: var(--mt); font-size: 12px; line-height: 1.4; text-align: center; }
.indicacoes-painel { display: grid; gap: 14px; }
.indicacoes-painel h3 { margin: 0 0 6px; color: var(--nv); font-size: 14px; }
.indicacoes-docs { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; }
.indicacoes-docs li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 10px; align-items: baseline; font-size: 13px; color: var(--nv); }
.indicacoes-docs small { grid-column: 1 / -1; color: var(--mt); }
.indicacoes-docs button { border: 0; background: none; padding: 0; color: var(--az, #2453c6); font: inherit; text-decoration: underline; cursor: pointer; text-align: left; overflow-wrap: anywhere; }
.indicacoes-atalhos { display: flex; flex-wrap: wrap; gap: 6px; }
.indicacoes-monit .dx-cartao-cab h2 { overflow-wrap: anywhere; }
.indicacoes-mdocs { margin: 0; padding: 0; list-style: none; display: grid; gap: 10px; }
.indicacoes-mdocs > li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 10px; align-items: start; padding-top: 10px; border-top: 1px solid var(--ln, #e3e7ef); min-width: 0; }
.indicacoes-mdocs > li:first-child { padding-top: 0; border-top: 0; }
.indicacoes-mdoc { display: grid; gap: 2px; min-width: 0; color: var(--nv); font-size: 13px; }
.indicacoes-mtit { margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; min-width: 0; }
.indicacoes-mdoc b { font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.indicacoes-mdoc span, .indicacoes-mdoc small { color: var(--mt); overflow-wrap: anywhere; }
.indicacoes-mqt { color: var(--nv); font-size: 12px; text-align: right; white-space: nowrap; }
.indicacoes-mqt b { display: block; font-size: 18px; font-variant-numeric: tabular-nums; }
.indicacoes-mcasos { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 12px; min-width: 0; }
.indicacoes-mcasos button { border: 0; background: none; padding: 0; color: var(--az, #2453c6); font: inherit; text-decoration: underline; cursor: pointer; text-align: left; overflow-wrap: anywhere; }
@container tela (max-width: 480px) {
  .indicacoes-mdocs > li { grid-template-columns: minmax(0, 1fr); }
  .indicacoes-mqt { text-align: left; white-space: normal; }
  .indicacoes-mqt b { display: inline; font-size: 14px; margin-right: 4px; }
}
.indicacoes-msem { margin-top: 10px; display: grid; gap: 6px; }
.indicacoes-mcasos small { color: var(--mt); }
.indicacoes-ativ button { border: 0; background: none; padding: 0; color: var(--az, #2453c6); font: inherit; text-decoration: underline; cursor: pointer; text-align: left; overflow-wrap: anywhere; }
.indicacoes-ativ .dx-chip { font-size: 11px; margin-left: 6px; }
.indicacoes-recusa { display: grid; gap: 8px; }
.indicacoes-recusa p { margin: 0; overflow-wrap: anywhere; }
.indicacoes-recusa .indicacoes-atalhos { margin-top: 2px; }
.indicacoes-rem { margin-top: 14px; }
`);

const ABA_VAZIA = {
  casos: 'Quando a parceira começar uma indicação ou defesa no Portal do Parceiro (ou alguém fizer o cadastro manual), ela aparece aqui já no rascunho.',
  chamados: 'Os chamados que as parceiras abrem no Portal do Parceiro aparecem aqui, da abertura à resolução.',
  diligencias: 'As diligências pedidas às parceiras (na Pasta do cliente) aparecem aqui, com a resposta que elas dão no Portal.',
  monitorados: 'As parceiras cadastradas no Bitrix24 aparecem aqui, com os CPFs e CNPJs que cada uma monitora no Portal do Parceiro.',
  atividade: 'Cada ação das pessoas das parceiras no Portal do Parceiro aparece aqui: envio de indicação ou defesa, mensagem no caso, documento anexado, orçamento aprovado ou recusado, chamado, ciência e entrega de diligência.',
};
const ORIGEM = { portal: ['veio do Portal', 'azul'], manual: ['cadastro manual', 'cinza'], captada: ['defesa captada', 'roxo'], crm: ['pedida pelo CRM', 'cinza'] };
const PERIODOS = [{ valor: 'tudo', rotulo: 'Todo o período' }, { valor: '30', rotulo: 'Últimos 30 dias' }, { valor: '90', rotulo: 'Últimos 90 dias' }, { valor: '365', rotulo: 'Últimos 12 meses' }];

let painel = null;               // última resposta de /api/indicacoes/painel
const abertas = new Set();       // etapas encerradas que a pessoa abriu (o resto fica recolhido)

const filtros = (d, mais) => Object.assign({ aba: d.aba === 'casos' ? '' : d.aba, parceira: d.parceira || '', periodo: d.periodo === 'tudo' ? '' : d.periodo, busca: d.busca }, mais || {});
const naEtapa = (iso) => (iso ? `na etapa ${fmt.ha(iso)}` : '');

/* ───────────── cartões ───────────── */

function chips(k) {
  const o = ORIGEM[k.origem];
  return [
    o ? ui.chip(o[0], o[1]) : '',
    k.urgente ? ui.chip(k.alerta === 'laranja' ? 'atenção' : 'urgente', k.alerta === 'laranja' ? 'laranja' : 'vermelho', { cheio: true }) : '',
    k.parado ? ui.chip('parado há +24h', 'laranja') : '',
    k.mensagem ? ui.chip('mensagem sem resposta', 'laranja') : '',
    k.maisPrazo ? ui.chip('pediu mais prazo', 'laranja') : '',
    k.recusa ? ui.chip(`recusado · ${k.recusa.motivo}`, k.recusa.situacao === 'aberta' || k.recusa.situacao === 'nova' ? 'vermelho' : 'cinza') : '',
    k.recusa && RECUSA[k.recusa.situacao] ? ui.chip(RECUSA[k.recusa.situacao][0], RECUSA[k.recusa.situacao][1]) : '',
  ];
}
// Situação da recusa do orçamento (crm/dominio/recusas.js); 'nova' = a rotina ainda não registrou (sem chip próprio).
const RECUSA = { aberta: ['comercial tentando recuperar', 'laranja'], recuperado: ['recuperado', 'verde'], perdido: ['perdido', 'cinza'], definitivo: ['recusado definitivo', 'cinza'] };
const DECIDE = ['diretor', 'coord_tecnico'];
function blocoRecusa(k) {
  const r = k.recusa;
  if (!r) return '';
  const situacao = r.situacao === 'nova'
    ? 'Esta recusa ainda não foi registrada pelo CRM: marque aqui se o orçamento foi recuperado ou perdido. A recuperação pelo comercial começa quando a automação de follow-ups está ligada (Parâmetros): o comercial do caso, ou a diretoria, recebe "Recuperar orçamento recusado" em 2 dias úteis.'
    : r.situacao === 'aberta' ? `${r.responsavel || 'O comercial'} tenta recuperar (follow-up na Agenda). Sem decisão em 15 dias, a recusa vira definitiva.`
      : r.situacao === 'recuperado' ? 'Recuperado: o orçamento voltou para a parceira aprovar.' : r.situacao === 'perdido' ? 'Marcado como perdido.' : 'Recusado definitivo: 15 dias sem recuperação.';
  const nova = r.situacao === 'nova', alvo = nova ? { caso: k.id } : { id: r.id };
  const botoes = !DECIDE.includes(DX.eu.perfil) ? '' : r.id && ['perdido', 'definitivo'].includes(r.situacao)
    ? H`<div class="indicacoes-atalhos">${ui.botao({ rotulo: 'Reabrir', pequeno: true, acao: 'indicacoes.reabrir', dados: { id: r.id } })}</div>`
    : nova || (r.id && r.situacao === 'aberta')
    ? H`<div class="indicacoes-atalhos">${ui.botao({ rotulo: 'Recuperado', tipo: 'primario', pequeno: true, acao: 'indicacoes.recusa', dados: { ...alvo, decisao: 'recuperado', valor: k.orcamento ? k.orcamento.valor : '' } })}${ui.botao({ rotulo: 'Perdido', pequeno: true, acao: 'indicacoes.recusa', dados: { ...alvo, decisao: 'perdido' } })}</div>` : '';
  return H`<div class="indicacoes-recusa"><h3>Orçamento recusado pela parceira</h3>
    <p><b>Motivo:</b> ${r.motivo}${r.detalhe ? H` — ${r.detalhe}` : ''}</p>
    ${ui.nota(situacao, r.situacao === 'aberta' || r.situacao === 'nova' ? 'laranja' : 'cinza')}${botoes}</div>`;
}
function cartao(aba, k) {
  let titulo, linha, rodape;
  if (aba === 'casos') {
    titulo = k.cliente || k.numero;
    linha = DX.juntarTexto([k.numero, k.cpfMascarado, k.tipo], ' · ');
    rodape = DX.juntarTexto([k.empresa || 'sem parceira', k.responsavel, naEtapa(k.desde)], ' · ');
  } else if (aba === 'chamados') {
    titulo = k.assunto || k.numero;
    linha = DX.juntarTexto([k.numero, k.tipo, k.numeroCaso && `${k.numeroCaso}${k.cliente ? ` · ${k.cliente}` : ''}`], ' · ');
    rodape = DX.juntarTexto([k.empresa, k.responsavel ? `resp. ${k.responsavel}` : k.abertoPor ? `aberto por ${k.abertoPor}` : '', naEtapa(k.desde)], ' · ');
  } else {
    titulo = k.titulo;
    linha = DX.juntarTexto([k.numeroCaso, k.cliente, k.vence ? `vence ${fmt.data(k.vence)}` : ''], ' · ');
    rodape = DX.juntarTexto([k.empresa, k.responsavel, naEtapa(k.desde)], ' · ');
  }
  return H`<div class="indicacoes-cartao">${ui.ficha({
    titulo, texto: H`<span>${linha}</span>${chips(k)}`, rodape, tom: k.alerta || null,
    acao: 'indicacoes.abrir', dados: { aba, id: k.id },
  })}</div>`;
}

function coluna(aba, c) {
  if (c.recolhida && !abertas.has(c.etapa)) {
    return H`<section class="dx-qcol recolhida"><h3>${c.etapa}</h3><div class="indicacoes-rec"><b>${c.total}</b><span>${c.total === 1 ? 'encerrado' : 'encerrados'}</span>${c.total ? ui.botao({ rotulo: 'Mostrar', pequeno: true, tipo: 'texto', acao: 'indicacoes.expandir', dados: { etapa: c.etapa } }) : ''}</div></section>`;
  }
  const mais = c.foraDaLista ? H`<p class="indicacoes-mais">+ ${fmt.plural(c.foraDaLista, c.recolhida ? 'mais antigo' : 'outro')} nesta etapa${c.recolhida ? '' : ' (os mais recentes na etapa ficaram de fora)'}.</p>` : '';
  const recolher = c.recolhida ? ui.botao({ rotulo: 'Recolher', pequeno: true, tipo: 'texto', acao: 'indicacoes.recolher', dados: { etapa: c.etapa } }) : '';
  return H`<section class="${c.etapa === 'Cliente respondeu NÃO' ? 'dx-qcol tom t-vermelho' : 'dx-qcol'}"><h3>${c.etapa}<span> · ${c.total}</span></h3><div class="dx-qcartoes">${c.cartoes.length ? c.cartoes.map((k) => cartao(aba, k)) : H`<p class="dx-qvazio">Nada nesta etapa.</p>`}${mais}${recolher}</div></section>`;
}
const quadro = (d) => H`<div class="dx-quadro indicacoes-quadro" id="indicacoes-quadro">${d.colunas.map((c) => coluna(d.aba, c))}</div>`;

/* ───────────── documentos monitorados ───────────── */

// As defesas ligadas a um documento: cada uma abre o mesmo painel do caso que o cartão do quadro abre.
function defesasLigadas(c, rotulo) {
  if (!c.total) return '';
  const fora = c.total - c.casos.length;
  return H`<div class="indicacoes-mcasos">${rotulo ? H`<small>${rotulo}</small>` : ''}${c.casos.map((k) => H`<button type="button" data-a="indicacoes.abrir" data-aba="casos" data-id="${k.id}" title="${DX.juntarTexto([k.etapa, k.criadoEm && fmt.data(k.criadoEm)], ' · ')}">${DX.juntarTexto([k.numero, k.autor], ' · ')}</button>`)}${fora > 0 ? H`<small>+ ${fmt.plural(fora, 'outra')}</small>` : ''}</div>`;
}
function docMonitorado(i) {
  const n = i.captadas.total;
  return H`<li><div class="indicacoes-mdoc"><p class="indicacoes-mtit">${ui.chip(i.tipo, i.tipo === 'CPF' ? 'roxo' : 'azul')}<b>${i.documento}</b></p><span>${DX.juntarTexto([i.nome, i.papel], ' · ') || 'sem nome'}</span></div>
    <div class="indicacoes-mqt"><b>${n}</b>${n === 1 ? 'defesa captada' : 'defesas captadas'}</div>${defesasLigadas(i.captadas)}</li>`;
}
function cartaoMonitorados(p, limite, busca) {
  const sem = !p.total;
  const etiqueta = sem ? 'sem monitoramento' : `${p.total} de ${limite} documentos monitorados`;
  const corpo = sem
    ? ui.nota('Esta parceira ainda não cadastrou nenhum documento para monitorar: sem eles, a captação de defesas não acha os processos contra ela. A inclusão é feita por ela, no Portal do Parceiro.', 'laranja')
    : H`<ul class="indicacoes-mdocs">${p.itens.map(docMonitorado)}</ul>${busca && p.itens.length < p.total ? H`<p class="indicacoes-mais">A busca mostra ${p.itens.length} de ${p.total}.</p>` : ''}`;
  const extra = H`${p.invalidos ? ui.nota(`${fmt.plural(p.invalidos, 'item inválido', 'itens inválidos')} no campo do Bitrix24 (ignorado${p.invalidos === 1 ? '' : 's'}).`, 'cinza') : ''}${p.semVinculo.total ? H`<div class="indicacoes-msem">${ui.nota(`${fmt.plural(p.semVinculo.total, 'defesa captada', 'defesas captadas')} sem documento correspondente na lista de hoje.`, 'cinza')}${defesasLigadas(p.semVinculo)}</div>` : ''}`;
  return ui.cartao({
    classe: 'indicacoes-monit', etiqueta, titulo: p.nome, tom: sem ? 'laranja' : null,
    sub: sem ? '' : `${fmt.plural(p.captadas, 'defesa captada', 'defesas captadas')} no período`,
    corpo: H`${corpo}${extra}`,
  });
}
// Os documentos que as parceiras tiraram do monitoramento no Portal (o CRM não remove: só mostra).
function removidos(m) {
  const r = m.removidos;
  if (!r) return '';
  const corpo = !r.conectado ? ui.nota('Ligação com o Portal não configurada: as remoções feitas pelas parceiras aparecem aqui quando o CRM estiver ligado ao Portal.', 'cinza')
    : r.erro ? ui.nota(`O Portal não respondeu: ${r.erro}`, 'laranja')
      : ui.tabela({
        colunas: [
          { rotulo: 'Quando', celula: (x) => H`${fmt.dataHora(x.quando)}<br><small class="dx-pq">${fmt.ha(x.quando)}</small>` },
          { rotulo: 'Parceira', chave: 'empresa', sub: 'quem', forte: true },
          { rotulo: 'Documento removido', celula: (x) => H`${x.nome || '—'}<br><small class="dx-pq">${x.tipo} · ${x.documento}</small>` },
        ],
        linhas: r.itens,
        vazio: 'Nenhum documento removido pelas parceiras.',
      });
  return H`<div class="indicacoes-rem" id="indicacoes-removidos">${ui.cartao({ classe: 'indicacoes-ativ', titulo: 'Removidos pelas parceiras', sub: 'Os mais recentes. Quem remove é o administrador da parceira, no Portal.', corpo })}</div>`;
}
function telaMonitorados(d) {
  const m = d.monitorados;
  if (!m.parceiras.length) return H`${ui.cartao({ corpo: ui.vazio(d.busca || d.parceira ? 'Nada com estes filtros. Mude a parceira ou a busca.' : ABA_VAZIA.monitorados, { icone: 'escudo' }) })}${removidos(m)}`;
  return H`<div id="indicacoes-monitorados">${ui.grade(m.parceiras.map((p) => cartaoMonitorados(p, m.limite, d.busca)), { min: 300 })}</div>${removidos(m)}`;
}

/* ───────────── atividade no Portal ───────────── */

const ABA_DO_TIPO = { caso: 'casos', chamado: 'chamados', diligencia: 'diligencias' };
function registroDaAtividade(x, d) {
  if (x.tipo === 'monitorado') return H`<a href="${DX.rota('indicacoes', filtros(d, { aba: 'monitorados', parceira: x.empresaId, busca: '' }))}">Documentos monitorados</a>`;
  if (!x.negocio) return '—';
  return H`<button type="button" data-a="indicacoes.abrir" data-aba="${ABA_DO_TIPO[x.tipo]}" data-id="${x.negocio}">${x.numero || `#${x.negocio}`}</button>`;
}
function telaAtividade(d) {
  const a = d.atividade || { conectado: false, itens: [] };
  if (!a.conectado) {
    return ui.cartao({
      titulo: 'Ligação com o Portal não configurada',
      corpo: ui.naoConectado('Portal do Parceiro', H`<b>O que falta:</b> no servidor do CRM, DX_PORTAL_URL e DX_INTERNO_TOKEN (o mesmo segredo do Portal). ${DX.cru('<br>')}<b>Enquanto isso:</b> o que muda etapa no Bitrix24 aparece nas outras abas; mensagens no caso e anexos aparecem no histórico de cada caso.`),
    });
  }
  if (a.erro) return ui.erro(a.erro, { titulo: 'O Portal não respondeu' });
  const tabela = ui.tabela({
    colunas: [
      { rotulo: 'Quando', celula: (x) => H`${fmt.dataHora(x.quando)}<br><small class="dx-pq">${fmt.ha(x.quando)}</small>` },
      { rotulo: 'Parceira', chave: 'empresa', sub: 'quem', forte: true },
      { rotulo: 'O que fez', celula: (x) => H`${x.rotulo}${x.espera ? ui.chip('espera a DEXSATA', 'laranja') : ''}` },
      { rotulo: 'Registro', celula: (x) => registroDaAtividade(x, d) },
    ],
    linhas: a.itens,
    vazio: d.busca || d.parceira || d.periodo !== 'tudo' ? 'Nada com estes filtros. Mude a parceira, o período ou a busca.' : ABA_VAZIA.atividade,
  });
  return H`${a.exemplo ? ui.nota('Modo de exemplo: a atividade vem do Portal de mentira, montada com os pedidos, chamados e diligências do exemplo.', 'laranja') : ''}
  ${ui.cartao({ classe: 'indicacoes-ativ', titulo: 'Atividade das parceiras no Portal', sub: a.total > a.itens.length ? `Mostrando as ${a.itens.length} mais recentes de ${a.total}.` : '', corpo: tabela })}`;
}

/* ───────────── tela ───────────── */

function formFiltros(d) {
  return H`<form data-f="indicacoes.filtrar" class="indicacoes-filtros" novalidate>
    ${ui.campo({ rotulo: 'Parceira', nome: 'parceira', tipo: 'selecao', valor: d.parceira ? String(d.parceira) : '', vazio: 'Todas as parceiras', opcoes: d.parceiras.map((p) => ({ valor: String(p.id), rotulo: p.nome })) })}
    ${ui.campo({ rotulo: d.aba === 'atividade' ? 'Período' : 'Período (criados)', nome: 'periodo', tipo: 'selecao', valor: d.periodo, vazio: false, opcoes: PERIODOS })}
    ${ui.campo({ rotulo: 'Buscar', nome: 'busca', tipo: 'busca', valor: d.busca, max: 80, dica: d.aba === 'casos' ? 'Cliente, CPF ou nº SOL-…' : d.aba === 'chamados' ? 'Assunto, nº CH-… ou cliente' : d.aba === 'monitorados' ? 'Parceira, nome ou documento' : d.aba === 'atividade' ? 'Ação, pessoa ou nº do caso' : 'Pedido, nº do caso ou cliente' })}
    <div class="indicacoes-bts">${ui.botao({ rotulo: 'Filtrar', tipo: 'primario', enviar: true, icone: 'filtro' })}${d.parceira || d.busca || d.periodo !== 'tudo' ? ui.botao({ rotulo: 'Limpar', tipo: 'texto', href: DX.rota('indicacoes', filtros(d, { parceira: '', periodo: '', busca: '' })) }) : ''}</div>
  </form>`;
}

function telaDoPainel(d) {
  const monit = d.aba === 'monitorados', ativ = d.aba === 'atividade';
  const temCartao = d.colunas.some((c) => c.total);
  const cadastro = ['diretor', 'coord_tecnico', 'coord_adm'].includes(DX.eu.perfil) && d.aba === 'casos' ? ui.botao({ rotulo: '+ Cadastro manual', href: DX.rota('cadastro') }) : '';
  return H`${ui.cabecalho({
    sobre: 'Operação · tudo o que as parceiras enviam pelo Portal do Parceiro', titulo: 'Funil de indicações',
    acoes: H`${cadastro}${ui.botao({ rotulo: 'Pastas dos clientes', tipo: 'primario', href: DX.rota('pastas') })}`,
  })}
  ${ui.abas(d.abas.map((a) => ({ id: a.id, rotulo: a.rotulo, selo: a.selo, href: DX.rota('indicacoes', filtros(d, { aba: a.id === 'casos' ? '' : a.id })) })), d.aba)}
  ${ui.cartao({ corpo: formFiltros(d) })}
  ${ui.kpis(d.indicadores.map((i) => ({ rotulo: i.rotulo, valor: i.valor, sub: i.sub, tom: i.tom || null, realce: !!i.tom && i.valor > 0 })))}
  ${d.cortado ? ui.nota(`Leitura parcial: com mais de ${fmt.numero(d.corte)} registros, o quadro conta os ${fmt.numero(d.corte)} mais recentes.`, 'cinza') : ''}
  ${d.busca && d.aba === 'casos' ? ui.nota('Nas etapas encerradas a busca alcança os 300 casos encerrados mais recentes.', 'cinza') : ''}
  ${ativ ? telaAtividade(d) : monit ? telaMonitorados(d) : temCartao ? quadro(d) : ui.cartao({ corpo: ui.vazio(d.busca || d.parceira || d.periodo !== 'tudo' ? 'Nada com estes filtros. Mude a parceira, o período ou a busca.' : ABA_VAZIA[d.aba], { icone: 'caixa' }) })}
  ${ativ ? ui.nota('Só leitura: é o registro do Portal (quem fez, o quê e quando). Clique no número para ver o caso, o chamado ou a diligência e o atalho da tela que age. A mensagem para a parceira sai na Pasta do cliente (Histórico) ou no chamado.', 'azul')
    : monit ? ui.nota('Só leitura: quem inclui e remove os documentos é a parceira, no Portal do Parceiro (até 20 por empresa). O documento aparece mascarado; o período vale para as defesas captadas. Clique numa defesa para ver o caso.', 'azul')
    : ui.nota('Esta tela só mostra: a etapa anda na tela que age em cada passo (Anuências, Publicações e distribuição, Pasta do cliente) ou no Portal, quando o passo é da parceira. Clique no cartão para ver o caso e os atalhos.', 'azul')}`;
}

DX.tela('indicacoes', {
  titulo: 'Funil de indicações',
  abrir: async ({ q }) => {
    painel = await DX.api(DX.url('/api/indicacoes/painel', { aba: q.aba, parceira: q.parceira, periodo: q.periodo, busca: q.busca }));
    return telaDoPainel(painel);
  },
});

DX.form('indicacoes.filtrar', async (c) => {
  if (c.busca && c.busca.replace(/[\s\p{P}]/gu, '').length < 2) { DX.erroCampo(document.querySelector('[data-f="indicacoes.filtrar"]'), 'busca', 'Escreva pelo menos 2 caracteres.'); return; }
  DX.ir(DX.rota('indicacoes', filtros(painel, { parceira: c.parceira, periodo: c.periodo === 'tudo' ? '' : c.periodo, busca: c.busca })));
});
DX.acao('indicacoes.expandir', ({ etapa }) => { abertas.add(etapa); if (painel) DX.montar('#indicacoes-quadro', H`${painel.colunas.map((c) => coluna(painel.aba, c))}`); });
DX.acao('indicacoes.recolher', ({ etapa }) => { abertas.delete(etapa); if (painel) DX.montar('#indicacoes-quadro', H`${painel.colunas.map((c) => coluna(painel.aba, c))}`); });

/* ───────────── painel do caso ───────────── */

const linkBitrix = (url) => H`<a class="dx-bt pq" href="${url}" target="_blank" rel="noopener noreferrer">${ui.icone('externo')}<span>Abrir no Bitrix24</span></a>`;
const atalhos = (lista, bitrix) => H`<div class="indicacoes-atalhos">${lista.map((a) => ui.botao({ rotulo: a.rotulo, pequeno: true, tipo: 'primario', href: DX.rota(a.rota, ...a.args, a.q || {}) }))}${linkBitrix(bitrix)}</div>`;
const SITUACAO = { enviado: ['enviado', 'verde'], nao_aplica: ['não se aplica', 'cinza'], pendente: ['pendente', 'laranja'] };

function blocoDocs(r) {
  const itens = r.checklist.map((i) => H`<li><span>${i.n}. ${i.nome}</span>${ui.chip(SITUACAO[i.situacao][0], SITUACAO[i.situacao][1])}
    ${i.arquivos.length ? H`<small>${i.arquivos.map((a, j) => H`${j ? ' · ' : ''}<button type="button" data-a="indicacoes.baixar" data-id="${r.caso.id}" data-arquivo="${a.id}">${a.nome}</button>${a.em ? ` (${fmt.data(a.em)})` : ''}`)}</small>` : ''}
    ${i.justificativa ? H`<small>Justificativa: ${i.justificativa}</small>` : ''}</li>`);
  const pastas = r.arquivos === null ? ui.nota('Não deu para ler a pasta do caso no Drive agora. Tente de novo em instantes.', 'laranja')
    : r.arquivos.length ? ui.lista(r.arquivos.map((p) => ({ rotulo: p.categoria, valor: fmt.plural(p.arquivos.length, 'arquivo') }))) : '';
  return H`<div><h3>Documentos que vieram do Portal · ${r.caso.docs.resolvidos} de ${r.caso.docs.total}</h3><ul class="indicacoes-docs">${itens}</ul>${pastas ? H`<h3 style="margin-top:10px">Pasta do caso no Drive</h3>${pastas}` : ''}</div>`;
}

function modalDoCaso(r) {
  const k = r.caso, o = ORIGEM[k.origem];
  const fatos = ui.fatos([
    { rotulo: 'Etapa', valor: k.etapa, sub: naEtapa(k.desde) },
    { rotulo: 'Parceira', valor: k.empresa || 'sem parceira', sub: k.enviadoPor ? `enviado por ${k.enviadoPor}` : '' },
    { rotulo: k.defesa ? 'Autor da ação' : 'Cliente', valor: k.defesa ? k.autor || k.cliente : k.cliente, sub: k.cpfMascarado },
    { rotulo: 'Tipo de ação', valor: k.tipo, sub: DX.juntarTexto([r.procedimento, r.captacao && `captação: ${r.captacao}`], ' · ') },
    { rotulo: 'Responsável', valor: k.responsavel || 'sem advogado', sub: k.distribuidoEm ? `distribuído ${fmt.data(k.distribuidoEm)}` : '' },
    { rotulo: 'Criado', valor: fmt.data(k.criadoEm), sub: DX.juntarTexto([k.enviadoEm && `enviado ${fmt.dataHora(k.enviadoEm)}`, r.aceitesEm && 'aceites do Portal registrados'], ' · ') },
  ]);
  const historico = r.historico.map((h) => ({ quando: h.quando, titulo: h.titulo, texto: h.texto, quem: h.quem, tom: h.origem === 'parceira' ? 'azul' : null }));
  const conversa = r.historico.filter((h) => h.origem === 'parceira' || h.paraParceira).map((h) => ({ de: h.origem === 'parceira' ? 'cliente' : 'humano', quem: h.quem, texto: h.texto || h.titulo, quando: h.quando }));
  const ligados = [
    ...r.diligencias.map((x) => ({ rotulo: `Diligência · ${x.titulo}`, valor: x.etapa, sub: x.vence ? `vence ${fmt.data(x.vence)}` : '' })),
    ...r.chamados.map((x) => ({ rotulo: `${x.numero} · ${x.assunto}`, valor: x.etapa })),
  ];
  DX.modal(DX.juntarTexto([k.numero, k.cliente], ' · ') || 'Caso', H`<div class="indicacoes-painel">
    ${ui.fila([o ? ui.chip(o[0], o[1]) : '', k.urgente ? ui.chip('urgente', 'vermelho', { cheio: true }) : '', k.parado ? ui.chip('rascunho parado há +24h', 'laranja') : '', r.casoOrigem ? ui.chip(`incidental do caso #${r.casoOrigem}`, 'cinza') : ''])}
    ${fatos}
    ${ui.nota(r.proximo, 'azul')}
    ${atalhos(r.atalhos, r.bitrix)}
    ${blocoRecusa(k)}
    ${k.resumo ? H`<div><h3>Resumo enviado</h3><p class="dx-pq" style="margin:0;white-space:pre-line">${k.resumo}</p></div>` : ''}
    ${blocoDocs(r)}
    ${ligados.length ? H`<div><h3>Diligências e chamados deste caso</h3>${ui.lista(ligados, { linhas: true })}</div>` : ''}
    <div><h3>Conversa com a parceira</h3>${ui.conversa(conversa, { altura: 260, vazio: 'Nenhuma mensagem trocada com a parceira neste caso.' })}<p class="dx-pq" style="margin:6px 0 0">A resposta à parceira sai na Pasta do cliente (seção Histórico, "Mensagem para a parceira") e aparece para ela no Portal, na conversa do caso.</p></div>
    <div><h3>Histórico de etapas e eventos</h3>${ui.linhaTempo(historico, { vazio: 'Nenhum registro no histórico ainda.' })}</div>
  </div>`, { largura: 'grande' });
}

function modalDoChamado(r) {
  const x = r.chamado;
  DX.modal(DX.juntarTexto([x.numero, x.assunto], ' · '), H`<div class="indicacoes-painel">
    ${ui.fila([ui.chip('veio do Portal', 'azul'), ui.chip(x.etapa, x.etapaTipo === 'A' ? 'laranja' : 'cinza')])}
    ${ui.fatos([
      { rotulo: 'Parceira', valor: x.empresa, sub: x.abertoPor ? `aberto por ${x.abertoPor}` : '' },
      { rotulo: 'Tipo', valor: x.destino || '—' },
      { rotulo: 'Caso', valor: x.numeroCaso || 'sem caso', sub: x.cliente },
      { rotulo: 'Aberto', valor: fmt.dataHora(x.abertoEm), sub: x.primeiraResposta ? `1ª resposta ${fmt.dataHora(x.primeiraResposta)}` : 'sem resposta ainda' },
      { rotulo: 'Responsável', valor: x.responsavel || '—' },
    ])}
    ${ui.nota(x.etapaTipo === 'A' ? 'A resposta à parceira sai em Anuências e documentos ou na Pasta do cliente (seção Chamados).' : 'Chamado encerrado.', 'azul')}
    ${atalhos(r.atalhos, r.bitrix)}
    <div><h3>Conversa</h3>${ui.conversa(r.conversa.map((m) => ({ de: m.de === 'parceira' ? 'cliente' : 'humano', quem: m.quem, texto: m.texto, quando: m.quando })), { altura: 300, vazio: 'Nenhuma mensagem.' })}</div>
  </div>`, { largura: 'grande' });
}

function modalDaDiligencia(r) {
  const x = r.diligencia;
  DX.modal(x.titulo || 'Diligência', H`<div class="indicacoes-painel">
    ${ui.fila([ui.chip('pedida pelo CRM', 'cinza'), ui.chip(x.etapa, x.etapaTipo === 'A' ? 'laranja' : 'cinza'), x.maisPrazo ? ui.chip('pediu mais prazo', 'laranja') : ''])}
    ${ui.fatos([
      { rotulo: 'Parceira', valor: x.empresa, sub: x.cienciaEm ? `ciência ${fmt.dataHora(x.cienciaEm)}${x.cienciaPor ? ` · ${x.cienciaPor}` : ''}` : 'sem ciência ainda' },
      { rotulo: 'Caso', valor: x.numeroCaso || '—', sub: x.cliente },
      { rotulo: 'Vence', valor: fmt.data(x.vence), sub: x.fatal ? `fatal ${fmt.data(x.fatal)}` : '' },
      { rotulo: 'Advogado', valor: x.advogado || '—' },
      { rotulo: 'Resposta da parceira', valor: x.conclusao || '—', sub: DX.juntarTexto([x.motivoBaixa, x.tentativas ? fmt.plural(x.tentativas, 'tentativa') + ' de contato' : '', x.decisao && `decisão: ${x.decisao}`], ' · ') },
    ])}
    ${x.maisPrazo ? ui.nota(`Pedido de mais prazo: ${x.maisPrazo}`, 'laranja') : ''}
    ${ui.nota(x.etapaTipo === 'A' ? 'Validar, recusar, prorrogar ou cancelar: na Pasta do cliente (Prazos e diligências) ou em Meus prazos do advogado.' : 'Diligência encerrada.', 'azul')}
    ${atalhos(r.atalhos, r.bitrix)}
    <div><h3>Pedido</h3><p class="dx-pq" style="margin:0;white-space:pre-line">${x.pedido}</p></div>
    <div><h3>Itens pedidos</h3>${ui.lista(x.itens.map((i) => ({ rotulo: `${i.n}. ${i.nome}`, valor: i.arquivo ? 'entregue' : 'falta', tom: i.arquivo ? 'verde' : 'laranja', sub: i.arquivo })), { vazio: 'Nenhum item pedido.' })}</div>
    ${x.informacoes ? H`<div><h3>Informações da parceira</h3><p class="dx-pq" style="margin:0;white-space:pre-line">${x.informacoes}</p></div>` : ''}
    <div><h3>Conversa</h3>${ui.conversa(r.conversa.map((m) => ({ de: m.de === 'parceira' ? 'cliente' : 'humano', quem: m.quem, texto: m.texto, quando: m.quando })), { altura: 260, vazio: 'Nenhuma mensagem.' })}</div>
  </div>`, { largura: 'grande' });
}

DX.acao('indicacoes.abrir', async ({ aba, id }) => {
  if (aba === 'chamados') return modalDoChamado(await DX.api(DX.url('/api/indicacoes/chamado', { id })));
  if (aba === 'diligencias') return modalDaDiligencia(await DX.api(DX.url('/api/indicacoes/diligencia', { id })));
  return modalDoCaso(await DX.api(DX.url('/api/indicacoes/caso', { id })));
});
DX.acao('indicacoes.recusa', async ({ id, caso, decisao, valor }) => {
  const recuperar = decisao === 'recuperado';
  let feito = null;
  await DX.perguntar(recuperar ? 'Orçamento recuperado' : 'Orçamento perdido', [
    ...(recuperar ? [{ nome: 'valor', rotulo: 'Valor do orçamento (reenviado à parceira)', tipo: 'dinheiro', obrigatorio: true, valor: Number(valor) > 0 ? fmt.dinheiro(Number(valor)).replace(/^R\$\s*/, '') : '' }] : []),
    { nome: 'nota', rotulo: recuperar ? 'O que foi combinado (vai para a parceira)' : 'Nota (opcional)', tipo: 'area', max: 500 },
  ], {
    botao: recuperar ? 'Reenviar o orçamento' : 'Marcar como perdido',
    texto: recuperar ? 'O caso volta para "Orçamento para aprovar" e a parceira recebe a mensagem no Portal.' : 'Só o CRM registra: nada muda no Bitrix24.',
    enviar: async (v) => { feito = await DX.api('/api/indicacoes/recusa', { ...(id ? { id: Number(id) } : { caso: Number(caso) }), decisao, nota: v.nota || '', ...(recuperar ? { valor: v.valor } : {}) }); },
  });
  if (!feito) return;
  DX.fecharModais();
  DX.aviso((feito.avisos && feito.avisos[0]) || (recuperar ? 'Orçamento reenviado à parceira.' : 'Recusa marcada como perdida.'));
  DX.recarregar();
});
DX.acao('indicacoes.reabrir', async ({ id }) => {
  let feito = null;
  await DX.perguntar('Reabrir a recusa', [{ nome: 'motivo', rotulo: 'Motivo', tipo: 'area', obrigatorio: true, min: 10, max: 500 }], {
    botao: 'Reabrir', texto: 'A recusa volta a ficar aberta, com um follow-up em 2 dias úteis e mais 15 dias para decidir. O caso não muda de etapa.',
    enviar: async (v) => { feito = await DX.api('/api/indicacoes/recusa/reabrir', { id: Number(id), motivo: v.motivo }); },
  });
  if (!feito) return;
  DX.fecharModais();
  DX.aviso((feito.avisos && feito.avisos[0]) || 'Recusa reaberta.');
  DX.recarregar();
});
DX.acao('indicacoes.baixar', ({ id, arquivo }) => DX.baixar(DX.url('/api/indicacoes/arquivo', { id, arquivo })));
})();
