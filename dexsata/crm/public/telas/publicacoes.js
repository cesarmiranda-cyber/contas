/*
 * CRM DEXSATA — módulo "publicacoes": #publicacoes (Publicações e distribuição, página 14 do layout — coordenador técnico).
 * A captura dos diários não está conectada: as publicações entram por "Registrar publicação" e a sugestão de prazo é
 * feita por regra, no servidor, a partir do texto. Só fala com /api/publicacoes/….
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui, fmt = DX.fmt;

DX.css(`
.publicacoes-cartoes .dx-cartao { display: flex; flex-direction: column; }
.publicacoes-cartoes .dx-cartao > .dx-corpo { display: flex; flex: 1; flex-direction: column; gap: 3px; margin-top: 8px; }
.publicacoes-cartoes .dx-corpo > p { margin: 0; color: #475467; font-size: 13.5px; line-height: 1.45; overflow-wrap: anywhere; }
.publicacoes-cartoes .dx-corpo > p:last-of-type { margin-bottom: 12px; }
/* com o menu recolhido (1070) o cartão fica mais estreito que "Acusar recebimento e precificar": o rótulo quebra em vez de vazar */
.publicacoes-cartoes .dx-corpo > .dx-bt { align-self: flex-start; max-width: 100%; margin-top: auto; white-space: normal; }
.publicacoes-itens { margin-top: 6px; }
.publicacoes-item { padding: 16px 0; border-top: 1px solid var(--ln2); }
.publicacoes-itens > .publicacoes-item:first-child { border-top: 0; }
.publicacoes-itens > .publicacoes-item:last-child { padding-bottom: 0; }
.publicacoes-cab { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; color: #566074; font-size: 13px; }
.publicacoes-cab > span:last-child { overflow-wrap: anywhere; }
.publicacoes-texto { position: relative; max-height: 220px; margin: 10px 0 14px; padding: 11px 14px; overflow-y: auto; border-radius: 8px; background: #f5f7fa; color: #1b2333; font-size: 13.5px; line-height: 1.5; white-space: pre-line; overflow-wrap: anywhere; }
.publicacoes-form .dx-campos { gap: 10px 12px; }
.publicacoes-fatal { max-width: 260px; margin-top: 12px; }
.publicacoes-pe { display: flex; align-items: flex-end; justify-content: space-between; gap: 10px 16px; margin-top: 14px; }
.publicacoes-pe > .dx-fila { flex: none; }
.publicacoes-dica { margin: 0; color: var(--az1); font-size: 13px; line-height: 1.45; }
.publicacoes-regra { margin: 3px 0 0; color: var(--mt); font-size: 12px; line-height: 1.45; }
.publicacoes-linha { display: flex; align-items: center; gap: 8px 12px; }
.publicacoes-linha-t { flex: 1 1 0; min-width: 0; }
.publicacoes-linha-t > b { display: block; color: var(--nv); font-size: 14px; font-weight: 500; line-height: 1.35; overflow-wrap: anywhere; }
.publicacoes-linha-t > small { display: block; margin-top: 2px; color: var(--mt); font-size: 12.5px; line-height: 1.45; overflow-wrap: anywhere; }
.publicacoes-linha-t > small.falta { color: var(--lj); }
.publicacoes-linha > .dx-fila { flex: none; }
.publicacoes-sub { margin: 0 0 12px; color: var(--mt); font-size: 13px; line-height: 1.45; }
.publicacoes-adv { padding: 12px 0; border-top: 1px solid var(--ln2); }
.publicacoes-adv:first-of-type { padding-top: 0; border-top: 0; }
.publicacoes-adv:last-child { padding-bottom: 0; }
.publicacoes-adv-cab { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 3px; }
.publicacoes-adv-cab > b { color: var(--nv); font-size: 14px; }
.publicacoes-adv > p { margin: 0; color: #475467; font-size: 12.5px; line-height: 1.5; }
.publicacoes-adv > p > b { color: var(--nv); }
.publicacoes-fichas { display: grid; gap: 10px; }
/* como na página 14: os botões ficam embaixo do texto do item, não ao lado */
.publicacoes-fichas .dx-ficha.com-acoes > .dx-ficha-t { flex-basis: 100%; }
.publicacoes-fichas .dx-ficha-n > span { font-weight: 400; }
.publicacoes-fichas .dx-ficha.tom p { color: #475467; }
.publicacoes-bloco { padding: 12px 0; border-top: 1px solid var(--ln2); }
.publicacoes-bloco:first-child { padding-top: 0; border-top: 0; }
.publicacoes-bloco:last-child { padding-bottom: 0; }
.publicacoes-bloco > p { margin: 0; color: #344054; font-size: 13px; line-height: 1.45; overflow-wrap: anywhere; }
.publicacoes-bloco > .publicacoes-linha + p { margin-top: 6px; }
.publicacoes-bloco > small { display: block; margin-top: 3px; color: var(--mt); font-size: 12.5px; line-height: 1.45; }
.publicacoes-bloco > .dx-fila { margin-top: 9px; }
.publicacoes-bloco > form { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 8px 10px; margin-top: 10px; }
.publicacoes-bloco > form > .dx-campo { flex: 1 1 220px; max-width: 320px; }
.publicacoes-avisos { margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--ln2); }
.publicacoes-modal > .dx-nota { margin: 0 0 14px; }
.publicacoes-modal h3 { margin: 18px 0 10px; color: var(--nv); font-size: 13.5px; }
.publicacoes-modal h3:first-child { margin-top: 0; }
@container tela (max-width: 1100px) {
  .publicacoes-form .dx-campos[data-n] { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .publicacoes-pe { align-items: stretch; flex-direction: column; }
  .publicacoes-pe > .dx-fila { justify-content: flex-end; }
}
`);

const PERIODOS = [{ id: 'dia', rotulo: 'Dia' }, { id: 'semana', rotulo: 'Semana' }, { id: 'mes', rotulo: 'Mês' }];
const NO_PERIODO = {
  dia: { titulo: 'do dia', publicacoes: 'Publicações hoje', prazos: 'Prazos hoje (equipe)', quando: 'hoje' },
  semana: { titulo: 'da semana', publicacoes: 'Publicações na semana', prazos: 'Prazos na semana (equipe)', quando: 'nesta semana' },
  mes: { titulo: 'do mês', publicacoes: 'Publicações no mês', prazos: 'Prazos no mês (equipe)', quando: 'neste mês' },
};
const PRIORIDADES = [{ valor: 'P1', rotulo: 'P1 · urgente' }, { valor: 'P2', rotulo: 'P2 · normal' }, { valor: 'P3', rotulo: 'P3 · sem urgência' }];
const SOBRE = { coord_tecnico: 'Coordenador técnico · acesso amplo, exceto financeiro', diretor: 'Diretoria · visão da coordenação técnica' };
const SEM_DIARIOS = 'A captura automática dos diários (DJE-RS, DJE-SC, DJEN) não foi contratada nem ligada ao CRM: nenhuma publicação entra sozinha nesta caixa. Registre cada uma em "Registrar publicação". O tipo, o advogado, as datas e a prioridade vêm de uma sugestão por regra, feita pelas palavras do texto (não é inteligência artificial), e podem ser ajustados antes de distribuir.';

let painel = null;                      // última resposta de /api/publicacoes/painel: os manipuladores leem daqui o item clicado
let aberta = 0;                         // publicação aberta para ajuste (0 = a primeira da caixa)
let lista = null;                       // modal de lista aberto: { caixa, corpo } — refeito depois de cada ação

const semTitulo = (nome) => String(nome || '').replace(/^Dra?\.\s+/, '');
const outroDia = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const diaDe = (iso) => { const t = Date.parse(iso || ''); return Number.isNaN(t) ? '' : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(t)); };
const quandoFoi = (iso) => (diaDe(iso) === painel.hoje ? fmt.hora(iso) : fmt.dataHora(iso));
const horas = (min) => (min >= 600 ? `${Math.round(min / 60)}h` : fmt.duracao(min));
const rotaDoCaso = (funil, id) => DX.rota(funil === 'Trabalhista' ? 'trabalhista' : 'pasta', id);
const colchete = (n, letra) => (n == null ? `[${letra}]` : String(n));
const achar = (itens, id) => (itens || []).find((x) => String(x.id) === String(id));
const opcoesDeAdvogado = (comCarga) => painel.advogados.map((a) => ({ valor: a.id, rotulo: comCarga ? `${a.nome} · ${a.carga} em curso` : a.nome }));
const paraQuem = () => [{ valor: 'equipe', rotulo: 'Toda a equipe' }].concat(opcoesDeAdvogado(false));
// Uma linha de lista: etiqueta à esquerda, título com a linha miúda embaixo e os botões à direita.
const linha = (o) => H`<div class="publicacoes-linha">${o.chip || ''}<div class="publicacoes-linha-t"><b>${o.titulo}</b>${o.sub ? H`<small${DX.attrs({ class: o.falta ? 'falta' : null })}>${o.sub}</small>` : ''}</div>${o.botoes ? ui.fila(o.botoes) : ''}</div>`;

async function refazer() {
  await DX.recarregar();
  if (lista && lista.caixa.isConnected) DX.montar(lista.caixa.querySelector('.publicacoes-modal'), lista.corpo());
}
function abrirLista(titulo, corpo) {
  const caixa = DX.modal(titulo, H`<div class="publicacoes-modal">${corpo()}</div>`, { largura: 'grande', aoFechar: () => { lista = null; } });
  lista = { caixa, corpo };
}
function avisar(texto, r) {
  const extras = (r && r.avisos) || [];
  DX.aviso(extras.length ? `${texto} Atenção: ${extras.join(' ')}` : texto, extras.length > 0);
}

/* ───────────── indicadores ───────────── */

function textoDoAutomatico(d) {
  const a = d.indicadores.automatico, hora = `${String(a.hora).padStart(2, '0')}:00`;
  if (!a.ligado) return 'distribuição automática desligada';
  if (!d.indicadores.pastas) return 'nenhuma pasta livre';
  if (a.quando === d.hoje) return `automático hoje, a partir das ${hora}`;
  return a.quando === outroDia(d.hoje, 1) ? `automático amanhã ${hora}` : `automático ${fmt.data(a.quando)}, ${hora}`;
}
function indicadores(d) {
  const i = d.indicadores, p = i.publicacoes, n = NO_PERIODO[d.periodo], tratadas = p.distribuidas + p.cientes;
  const resumo = !p.total ? `nenhuma publicação registrada ${n.quando}`
    : DX.juntarTexto([fmt.plural(p.distribuidas, 'distribuída'), p.cientes ? fmt.plural(p.cientes, 'ciente') : '', p.pendentes ? `${p.pendentes === 1 ? 'falta' : 'faltam'} ${p.pendentes} para zerar` : 'caixa zerada'], ' · ');
  return ui.kpis([
    { rotulo: n.publicacoes, valor: p.total, progresso: p.total ? [tratadas, p.total] : null, sub: p.deAntes ? `${resumo} · ${p.deAntes} de antes na caixa` : resumo },
    { rotulo: n.prazos, valor: i.prazosDoPeriodo },
    { rotulo: 'Em atraso', valor: i.emAtraso, tom: i.emAtraso ? 'vermelho' : 'verde', realce: i.emAtraso > 0 },
    { rotulo: 'Vencem em 48h', valor: i.vencem48h, tom: i.vencem48h ? 'laranja' : null },
    { rotulo: 'Pastas novas a distribuir', valor: i.pastas, sub: textoDoAutomatico(d), acao: 'publicacoes.pastas' },
  ]);
}

/* ───────────── os quatro cartões ───────────── */

function cartoes(d) {
  const c = d.cartoes, pr = c.precificar, va = c.validar, pa = c.parados, es = c.esperando;
  const linhasDoPedido = pr.itens.slice(0, 2).map((x) => H`<p>${DX.juntarTexto([x.teseCurta, x.defesa ? x.empresa : x.cliente || x.empresa, x.desde && `recebido ${quandoFoi(x.desde)}`], ' · ')}</p>`);
  const linhasDaPeca = va.total === 1
    ? [H`<p>${DX.juntarTexto([va.itens[0].tipo, va.itens[0].cliente, semTitulo(va.itens[0].advogado)], ' · ')}</p>`, va.itens[0].dataFatal ? H`<p>fatal ${fmt.data(va.itens[0].dataFatal)}</p>` : '']
    : va.itens.slice(0, 2).map((x) => H`<p>${DX.juntarTexto([x.tipo, x.cliente, x.dataFatal && `fatal ${fmt.data(x.dataFatal)}`], ' · ')}</p>`);
  const comPrazo = pa.comAdvogado + pa.peticionados, esperam = es.totalChamados + es.totalIa;
  return H`<div class="publicacoes-cartoes">${ui.grade([
    ui.cartao({
      etiqueta: 'Precificar pedidos', tom: pr.total ? 'azul' : null, titulo: pr.total ? `${pr.total} aguardando orçamento` : 'Nenhum pedido aguardando orçamento',
      corpo: pr.total ? H`${linhasDoPedido}${pr.total > 2 ? H`<p>+ ${pr.total - 2} na lista</p>` : ''}${ui.botao({ rotulo: 'Acusar recebimento e precificar', acao: 'publicacoes.precificar' })}`
        : H`<p>Os pedidos de defesa e os de tese fora do pacote aparecem aqui quando a parceira envia, para receber o valor do orçamento.</p>${pr.orcados.length ? ui.botao({ rotulo: 'Ver orçamentos com a parceira', acao: 'publicacoes.precificar' }) : ''}`,
    }),
    ui.cartao({
      etiqueta: 'Validar peças', titulo: va.total ? `${fmt.plural(va.total, 'peça pendente', 'peças pendentes')} com você` : 'Nenhuma peça para validar',
      corpo: va.total ? H`${linhasDaPeca}${va.total > 2 ? H`<p>+ ${va.total - 2} na lista</p>` : ''}${ui.botao({ rotulo: 'Validar ou pedir correção', acao: 'publicacoes.validar' })}`
        : H`<p>As peças que os advogados enviam para revisão do supervisor aparecem aqui, para validar ou pedir ajuste.</p>`,
    }),
    ui.cartao({
      etiqueta: `Parados há ${colchete(pa.dias, 'N')}+ dias`, tom: pa.total ? 'laranja' : null,
      titulo: pa.dias == null ? 'Dias sem movimentação não definidos' : !pa.total ? 'Nenhum processo parado'
        : `${fmt.plural(pa.total, 'processo')} · ${comPrazo === pa.total ? 'prazo criado' : comPrazo ? `${comPrazo} com prazo criado` : 'sem prazo criado'}`,
      corpo: pa.dias == null ? H`<p>Defina em Parâmetros há quantos dias sem movimentação [N] um processo ativo é considerado parado.</p>`
        : !pa.total ? H`<p>Os processos ativos sem movimentação há ${pa.dias} dias ou mais aparecem aqui, para o advogado dar andamento.</p>`
          : H`<p>${pa.comAdvogado} com o advogado · ${pa.peticionados} já ${pa.peticionados === 1 ? 'peticionado' : 'peticionados'}${pa.semPrazo ? ` · ${pa.semPrazo} sem prazo` : ''}</p><p>mais antigo: ${pa.maisAntigo} dias</p>${ui.botao({ rotulo: 'Ver lista', acao: 'publicacoes.parados' })}`,
    }),
    ui.cartao({
      etiqueta: 'Esperando resposta', tom: esperam ? 'vermelho' : null,
      titulo: esperam ? `${fmt.plural(es.totalChamados, 'chamado')} · ${fmt.plural(es.totalIa, 'cliente')} na IA` : 'Ninguém esperando resposta',
      corpo: esperam ? H`${es.chamados.slice(0, 1).map((x) => H`<p>${x.numero} · aguardando ${fmt.ha(x.abertoEm)}</p>`)}${es.ia.slice(0, 1).map((x) => H`<p>${x.cliente || 'Cliente sem nome'} · aguardando ${fmt.ha(x.desde)}</p>`)}${ui.botao({ rotulo: 'Responder ou cobrar', acao: 'publicacoes.esperando' })}`
        : H`<p>Os chamados da parceira sem resposta e os clientes que pediram uma pessoa à IA aparecem aqui.</p>`,
    }),
  ], { colunas: 4 })}</div>`;
}

/* ───────────── caixa de publicações ───────────── */

function resumoDaSugestao(p) {
  const s = p.sugestao;
  if (!p.caso) return s.falta;
  if (s.semPrazo) return 'Sugestão por regra: sem prazo · arquivar como ciente';
  return `Sugestão por regra: ${DX.juntarTexto([s.tipo, s.dias ? `${s.dias} dias úteis` : '', s.advogado, s.prioridade], ' · ')}${s.completa ? '' : ` — ${s.falta}`}`;
}
function explicacao(p) {
  const s = p.sugestao;
  if (s.semPrazo) return H`<p class="publicacoes-dica">Sugestão por regra: sem prazo. A regra não encontrou intimação nem prazo neste texto. Para criar um prazo mesmo assim, escolha o tipo, o advogado e as datas.</p>`;
  if (s.conferir && !s.dataFatal) return H`<p class="publicacoes-dica">${s.conferir}${s.advogado ? ` Sugerido: ${s.advogado} — ${s.motivoAdvogado}.` : ''}</p>`;
  const fatal = s.dataFatal ? `prazo fatal calculado ${fmt.data(s.dataFatal)}${s.dias ? ` (${s.dias} dias úteis${s.diasDoTexto ? ', como está no texto' : `, padrão de ${s.tipo}`})` : ''}` : 'a regra não calcula a data deste tipo de prazo: informe as datas';
  const regra = DX.juntarTexto([
    s.pista ? `tipo pela expressão "${s.pista}" no texto` : 'tipo: intimação sem palavra-chave conhecida',
    `${s.prioridade}: ${s.motivoPrioridade}`,
    s.folga ? `data interna ${fmt.plural(s.folga, 'dia útil', 'dias úteis')} antes do fatal` : '',
    s.recesso === 'suspende' ? 'o recesso de 20/12 a 20/01 foi descontado' : s.recesso === 'corre' ? 'o recesso de 20/12 a 20/01 não foi descontado' : '',
    'a conta usa dias úteis, feriados nacionais e o recesso forense, sem as suspensões do tribunal: confira o fatal',
  ], ' · ');
  return H`<p class="publicacoes-dica">${s.conferir ? `${s.conferir} ` : ''}Sugestão por regra: ${fatal}.${s.advogado ? ` Sugerido: ${s.advogado} — ${s.motivoAdvogado}.` : ''} ${ui.botao({ rotulo: 'Corrigir o prazo fatal', tipo: 'texto', pequeno: true, acao: 'publicacoes.fatal' })}</p><p class="publicacoes-regra">Como a regra decidiu: ${regra}.</p>`;
}
const botaoCiente = (p) => ui.botao({ rotulo: 'Marcar ciente', acao: 'publicacoes.ciente', dados: { id: p.id }, confirma: 'Marcar como ciente, sem criar prazo? A publicação sai da caixa.' });

function publicacaoAberta(p) {
  const s = p.sugestao;
  const semCaso = H`<p class="publicacoes-dica">${s.falta}</p><p class="publicacoes-regra">Sem o caso não há para quem criar o prazo. Corrija o número do processo ou, se a publicação não é de um cliente do escritório, marque como ciente.</p>`;
  const corpo = !p.caso ? H`${semCaso}<div class="publicacoes-pe"><span></span>${ui.fila([ui.botao({ rotulo: 'Corrigir o número', acao: 'publicacoes.corrigir', dados: { id: p.id } }), botaoCiente(p)])}</div>`
    : H`<form data-f="publicacoes.distribuir" class="publicacoes-form">${ui.campo({ tipo: 'oculto', nome: 'id', valor: p.id })}${ui.campos([
      { rotulo: 'Tipo', nome: 'tipo', tipo: 'selecao', opcoes: painel.tipos, valor: s.tipo, obrigatorio: true },
      { rotulo: 'Advogado', nome: 'advogadoId', tipo: 'selecao', opcoes: opcoesDeAdvogado(true), valor: s.advogadoId, obrigatorio: true },
      { rotulo: 'Início', nome: 'inicio', tipo: 'data', valor: s.inicio, obrigatorio: true },
      { rotulo: 'Data limite interna', nome: 'dataInterna', tipo: 'data', valor: s.dataInterna, obrigatorio: true },
      { rotulo: 'Prioridade', nome: 'prioridade', tipo: 'selecao', opcoes: PRIORIDADES, valor: s.prioridade || 'P2', obrigatorio: true },
    ], { colunas: 5 })}<div class="publicacoes-fatal"${DX.attrs({ hidden: !s.semPrazo && !s.conferir })}>${ui.campo({ rotulo: 'Prazo fatal', nome: 'dataFatal', tipo: 'data', valor: s.dataFatal, ajuda: 'Em branco: sem prazo fatal.' })}</div>
    <div class="publicacoes-pe"><div>${explicacao(p)}</div>${ui.fila([s.semPrazo ? botaoCiente(p) : '', ui.botao({ rotulo: 'Distribuir', tipo: 'primario', enviar: true })])}</div></form>`;
  return H`<article class="publicacoes-item" id="publicacoes-pub-${p.id}" data-aberta="1"><div class="publicacoes-cab">${ui.chip(DX.juntarTexto([p.fonte || 'Sem fonte', p.publicadaEm && fmt.data(p.publicadaEm)], ' · '), 'azul')}<span>${DX.juntarTexto([p.processo, p.caso && p.caso.cliente, p.caso && p.caso.empresa], ' · ')}</span></div>
    <div class="publicacoes-texto">${p.texto ? `“${p.texto}”` : 'Publicação sem texto.'}</div>${corpo}</article>`;
}
function publicacaoFechada(p) {
  const s = p.sugestao;
  const botoes = !p.caso ? [ui.botao({ rotulo: 'Ver', acao: 'publicacoes.ajustar', dados: { id: p.id } }), botaoCiente(p)]
    : [ui.botao({ rotulo: 'Ajustar', acao: 'publicacoes.ajustar', dados: { id: p.id } }),
      s.completa ? ui.botao({ rotulo: 'Distribuir', tipo: 'primario', acao: 'publicacoes.aceitar', dados: { id: p.id } }) : s.semPrazo ? botaoCiente(p) : ''];
  return H`<article class="publicacoes-item" id="publicacoes-pub-${p.id}">${linha({ chip: ui.chip(p.fonte || 'Sem fonte', 'azul'), titulo: DX.juntarTexto([s.titulo, p.caso ? p.caso.cliente : p.processo], ' · '), sub: resumoDaSugestao(p), falta: !p.caso || (!s.completa && !s.semPrazo), botoes })}</article>`;
}
function itensDaCaixa() {
  const itens = painel.caixa.itens, escolhida = achar(itens, aberta) || itens[0];
  if (!itens.length) {
    return ui.vazio('Nenhuma publicação na caixa. As publicações registradas aparecem aqui, cada uma com a sugestão de tipo, advogado, datas e prioridade, até serem distribuídas ou marcadas como cientes.',
      { acoes: ui.botao({ rotulo: 'Registrar publicação', icone: 'mais', pequeno: true, acao: 'publicacoes.registrar' }) });
  }
  return H`${itens.map((p) => (p === escolhida ? publicacaoAberta(p) : publicacaoFechada(p)))}${painel.caixa.total > itens.length ? H`<p class="publicacoes-regra">Mostrando as ${itens.length} mais antigas de ${painel.caixa.total}: as outras aparecem conforme estas saem da caixa.</p>` : ''}`;
}
function caixa(d) {
  const n = d.caixa.total;
  return ui.cartao({
    id: 'publicacoes-caixa', titulo: `Caixa de publicações · ${n === 1 ? '1 restante' : `${n} restantes`}`,
    acoes: [ui.botao({ rotulo: 'Registrar publicação', icone: 'mais', acao: 'publicacoes.registrar' }),
      ui.botao({ rotulo: 'Aceitar todas as sugestões', acao: 'publicacoes.aceitar-todas', desabilitado: !d.caixa.completas, titulo: d.caixa.completas ? null : 'Nenhuma publicação com sugestão completa para aceitar.' })],
    corpo: H`${DX.conexao('diarios') ? ui.nota('Captura dos diários conectada: as publicações chegam sozinhas a esta caixa.', 'verde')
      : ui.naoConectado('diarios', `${SEM_DIARIOS}${DX.eu.demo ? ' As publicações abaixo são dados de exemplo.' : ''}`)}<div class="publicacoes-itens" id="publicacoes-itens">${itensDaCaixa()}</div>`,
  });
}

// As que já saíram da caixa no período: a tratada por engano volta com "Reabrir" (sem prazo em curso ligado a ela).
function tratadas(d) {
  if (!d.tratadas.length) return '';
  return ui.cartao({
    id: 'publicacoes-tratadas', titulo: 'Publicações já tratadas', sub: 'Do período escolhido, pela data da publicação. Reabrir devolve a publicação à caixa.',
    corpo: H`<div class="publicacoes-itens">${d.tratadas.map((x) => H`<div class="publicacoes-item">${linha({
      chip: ui.chip(x.fonte || 'Sem fonte', 'azul'), titulo: DX.juntarTexto([x.cliente || x.processo || 'Sem processo', x.publicadaEm && fmt.data(x.publicadaEm)], ' · '),
      sub: DX.juntarTexto([x.etapa, x.advogado, x.prazoEmCurso ? 'prazo em curso: cancele o prazo para reabrir' : ''], ' · '),
      botoes: [x.prazoEmCurso ? ui.botao({ rotulo: 'Abrir prazo', href: DX.rota('prazo', x.prazoEmCurso) }) : ui.botao({ rotulo: 'Reabrir', acao: 'publicacoes.reabrir', dados: { id: x.id } })],
    })}</div>`)}</div>`,
  });
}

/* ───────────── coluna lateral ───────────── */

function cartaoDoTempo(d) {
  const n = d.tempo.niveis;
  const padrao = Object.keys(n).map((k) => `${String(n[k].nome).replace(' · ', ' (')}) ${fmt.duracao(n[k].min)}`).join(' · ');
  const doAdvogado = (l) => {
    const pct = l.indice == null ? null : Math.round(l.indice * 100), tom = pct == null ? 'cinza' : pct >= 90 ? 'verde' : pct >= 80 ? 'laranja' : 'vermelho';
    const reais = Object.keys(n).filter((k) => l.real[k] != null).map((k) => `${k} ${fmt.duracao(l.real[k])} / ${fmt.duracao(n[k].min)}`);
    const ind = l.minIndireto, partes = [['conf.', ind.conferencia], ['IA', ind.ia], ['aud.', ind.audiencia], ['reun.', ind.reuniao]].filter((x) => x[1] > 0).map((x) => `${x[0]} ${horas(x[1])}`);
    return H`<div class="publicacoes-adv"><div class="publicacoes-adv-cab"><b>${semTitulo(l.nome)}</b>${ui.chip(pct == null ? 'Sem tempo lançado' : `Índice ${pct}%`, tom)}</div>
      ${l.n1 + l.n2 + l.n3 ? H`<p>Prazos N1 · N2 · N3: <b>${l.n1} · ${l.n2} · ${l.n3}</b> · ${horas(l.minPadrao)} padrão em ${l.minLiquido ? `${horas(l.minLiquido)} líquidas` : 'tempo ainda não lançado'}</p>` : H`<p>Nenhum prazo cumprido em ${d.tempo.dias} dias úteis</p>`}
      ${reais.length ? H`<p>Real × padrão: ${reais.join(' · ')}</p>` : ''}
      <p>${ind.total ? `Tempo indireto ${horas(ind.total)}: ${partes.join(' · ')}` : 'Sem tempo indireto lançado'}</p></div>`;
  };
  return ui.cartao({
    titulo: 'Tempo por complexidade', acoes: H`<span class="dx-mt dx-pq">${d.tempo.dias} dias úteis</span>`,
    corpo: H`<p class="publicacoes-sub">Padrão: ${padrao}. O índice compara o padrão com o tempo líquido que cada advogado lança na peça; o tempo indireto é lançado à parte e não entra na conta.</p>${d.tempo.linhas.length ? d.tempo.linhas.map(doAdvogado)
      : ui.vazio('Nenhum advogado ativo em Perfis e permissões. O índice de cada advogado aparece aqui quando ele cumpre prazos e lança o tempo das peças.')}`,
  });
}

function cartaoDosAtrasados(d) {
  const item = (p) => ui.ficha({
    tom: 'vermelho', titulo: H`${p.tipo}<span> · ${semTitulo(p.advogado) || 'sem advogado'}</span>`,
    rodape: DX.juntarTexto([p.cliente, p.dataInterna && `interno venceu ${p.dataInterna === outroDia(d.hoje, -1) ? 'ontem' : fmt.data(p.dataInterna)}`, p.dataFatal && `fatal ${fmt.data(p.dataFatal)}`, p.prioridade === 'P1' ? 'já é P1 · urgente' : ''], ' · '),
    acoes: [ui.botao({ rotulo: 'Transferir para…', pequeno: true, acao: 'publicacoes.transferir', dados: { id: p.id } }),
      p.prioridade === 'P1' ? '' : ui.botao({ rotulo: 'Marcar urgente', pequeno: true, acao: 'publicacoes.urgente', dados: { id: p.id }, confirma: 'Marcar este prazo como P1 · urgente? Ele sobe para o topo da agenda do advogado.' }),
      ui.botao({ rotulo: 'Abrir', tipo: 'texto', pequeno: true, href: DX.rota('prazo', p.id) })],
  });
  return ui.cartao({
    titulo: d.atrasados.length ? H`<span class="dx-cor t-vermelho">Prazos em atraso</span>` : 'Prazos em atraso', contorno: d.atrasados.length ? 'vermelho' : null,
    corpo: d.atrasados.length ? H`<div class="publicacoes-fichas">${d.atrasados.map(item)}</div>${d.indicadores.emAtraso > d.atrasados.length ? H`<p class="publicacoes-regra">Mostrando ${d.atrasados.length} de ${d.indicadores.emAtraso}.</p>` : ''}`
      : ui.vazio('Nenhum prazo em atraso na equipe. Os prazos com a data interna vencida aparecem aqui, para transferir ou marcar como urgentes.', { icone: 'check' }),
  });
}

function cartaoDasConsultas(d) {
  const item = (x) => ui.ficha({
    titulo: H`${semTitulo(x.autor)}<span> · ${x.assunto}</span>`, texto: x.pergunta,
    rodape: DX.juntarTexto([x.dataFatal && `fatal ${fmt.data(x.dataFatal)}`, x.enviadaEm && `enviada ${quandoFoi(x.enviadaEm)}`, x.status === 'respondida' ? 'respondida: falta validar' : ''], ' · '),
    acoes: [ui.botao({ rotulo: 'Responder', pequeno: true, acao: 'publicacoes.consulta', dados: { id: x.id } }),
      ui.botao({ rotulo: 'Validar e devolver', tipo: 'verde', pequeno: true, acao: 'publicacoes.consulta-validar', dados: { id: x.id }, confirma: 'Validar a consulta e devolver ao advogado? Ela é fechada e sai desta lista.' })],
  });
  return ui.cartao({
    titulo: 'Consultas dos advogados', acoes: d.consultas.aguardando ? ui.chip(`${d.consultas.aguardando} aguardando`, 'laranja') : null,
    corpo: d.consultas.itens.length ? H`<div class="publicacoes-fichas">${d.consultas.itens.map(item)}</div>`
      : ui.vazio('Nenhuma consulta aberta. As dúvidas que os advogados enviam ao supervisor a partir de um prazo aparecem aqui, para responder e validar.', { icone: 'conversa' }),
  });
}

function cartaoDosAvisos(d) {
  const ativo = (a) => H`<div class="publicacoes-bloco"><p>${a.texto}</p><small>${DX.juntarTexto([a.alvo === 'equipe' ? 'Para toda a equipe' : `Para ${a.alvoNome || 'um advogado'}`, a.autor, a.criadoEm && fmt.dataHora(a.criadoEm)], ' · ')}</small>
    ${ui.fila([ui.botao({ rotulo: 'Encerrar', pequeno: true, acao: 'publicacoes.aviso-encerrar', dados: { id: a.id }, confirma: 'Encerrar este aviso? Ele sai do topo da agenda.' })])}</div>`;
  return ui.cartao({
    titulo: 'Avisos de prioridade',
    corpo: H`<p class="publicacoes-sub">Fixe um aviso no topo da agenda de um advogado ou de toda a equipe.</p>
      <form data-f="publicacoes.aviso" class="dx-pilha">${ui.campo({ nome: 'texto', tipo: 'area', linhas: 2, obrigatorio: true, min: 5, max: 500, dica: 'Escreva o aviso', atributos: { 'aria-label': 'Texto do aviso' } })}
      ${ui.campo({ nome: 'alvo', tipo: 'selecao', opcoes: paraQuem(), valor: 'equipe', vazio: false, atributos: { 'aria-label': 'Para quem é o aviso', 'data-a': 'publicacoes.aviso-alvo' } })}
      ${ui.botao({ rotulo: 'Publicar aviso para a equipe', tipo: 'escuro', largo: true, enviar: true })}</form>
      <div class="publicacoes-avisos">${d.avisos.length ? d.avisos.map(ativo) : H`<p class="publicacoes-sub">Nenhum aviso ativo. Os avisos publicados ficam listados aqui até serem encerrados.</p>`}</div>`,
  });
}

/* ───────────── listas em modal ───────────── */

function listaDePedidos() {
  const itens = painel.cartoes.precificar.itens;
  const orcados = painel.cartoes.precificar.orcados || [];
  // os que esperam a parceira aprovar: enquanto ela não responde, dá para corrigir o valor
  const enviados = orcados.length ? H`<h3>Orçamento para aprovar (com a parceira)</h3>${orcados.map((x) => H`<div class="publicacoes-bloco">${linha({
    titulo: DX.juntarTexto([x.teseCurta, x.defesa ? x.empresa : x.cliente || x.empresa, fmt.dinheiro(x.valor)], ' · '), sub: DX.juntarTexto([x.numero, x.defesa ? '' : x.empresa], ' · '),
    botoes: [ui.botao({ rotulo: 'Abrir pasta', tipo: 'texto', pequeno: true, href: DX.rota('pasta', x.id) }), ui.botao({ rotulo: 'Corrigir valor', pequeno: true, acao: 'publicacoes.orcamento', dados: { id: x.id } })] })}</div>`)}` : '';
  if (!itens.length) return enviados || ui.vazio('Nenhum pedido aguardando orçamento.', { icone: 'check' });
  return H`${ui.nota('Ao enviar o valor, o pedido vai para "Orçamento para aprovar" e a parceira recebe o aviso no Portal, onde aprova ou recusa.')}${itens.map((x) => H`<div class="publicacoes-bloco">
    ${linha({ titulo: DX.juntarTexto([x.teseCurta, x.defesa ? x.empresa : x.cliente || x.empresa], ' · '), sub: DX.juntarTexto([x.numero, x.defesa ? '' : x.empresa, x.desde && `recebido ${fmt.dataHora(x.desde)}`], ' · '),
      botoes: [x.urgente ? ui.chip('Urgente', 'vermelho') : '', ui.botao({ rotulo: 'Abrir pasta', tipo: 'texto', pequeno: true, href: DX.rota('pasta', x.id) })] })}
    ${x.resumo ? H`<p>${x.resumo}</p>` : ''}
    <form data-f="publicacoes.precificar">${ui.campo({ tipo: 'oculto', nome: 'id', valor: x.id })}${ui.campo({ rotulo: 'Valor do orçamento', nome: 'valor', tipo: 'dinheiro', obrigatorio: true, min: 0.01 })}${ui.botao({ rotulo: 'Enviar orçamento', tipo: 'primario', enviar: true })}</form></div>`)}${enviados}`;
}

function listaDePecas() {
  const itens = painel.cartoes.validar.itens;
  if (!itens.length) return ui.vazio('Nenhuma peça esperando a sua revisão.', { icone: 'check' });
  return itens.map((x) => H`<div class="publicacoes-bloco">
    ${linha({ titulo: DX.juntarTexto([x.tipo, x.cliente, semTitulo(x.advogado)], ' · '), sub: DX.juntarTexto([x.dataFatal && `fatal ${fmt.data(x.dataFatal)}`, x.enviadaEm && `enviada ${quandoFoi(x.enviadaEm)}`, x.arquivo], ' · '),
      botoes: [ui.prioridade(x.prioridade), ui.botao({ rotulo: 'Abrir prazo', tipo: 'texto', pequeno: true, href: DX.rota('prazo', x.id) })] })}
    ${x.nota ? H`<p>${x.nota}</p>` : ''}
    ${ui.fila([ui.botao({ rotulo: 'Baixar a peça', icone: 'baixar', pequeno: true, acao: 'publicacoes.peca', dados: { id: x.id } }),
      ui.botao({ rotulo: 'Validar', tipo: 'verde', pequeno: true, acao: 'publicacoes.peca-validar', dados: { id: x.id } }),
      ui.botao({ rotulo: 'Pedir ajuste', pequeno: true, acao: 'publicacoes.peca-ajuste', dados: { id: x.id } })])}</div>`);
}

function listaDeParados() {
  const pa = painel.cartoes.parados;
  if (!pa.itens.length) return ui.vazio('Nenhum processo parado.', { icone: 'check' });
  const situacao = (x) => (!x.andamento ? (x.advogadoId ? ui.botao({ rotulo: 'Criar prazo "Dar andamento"', pequeno: true, acao: 'publicacoes.andamento', dados: { id: x.id } }) : ui.chip('sem advogado: distribua o caso', 'laranja'))
    : x.andamento.situacao === 'peticionado' ? ui.chip('já peticionado', 'verde') : ui.chip(`prazo com o advogado${x.andamento.dataInterna ? ` · até ${fmt.data(x.andamento.dataInterna)}` : ''}`, 'azul'));
  return H`${ui.nota(`Processos ativos sem movimentação há ${pa.dias} dias ou mais. O prazo "Dar andamento" vai para o advogado do caso, com data interna ${pa.diasAndamento == null ? 'em [DIAS] dias úteis (ainda não definidos em Parâmetros: a data é pedida na hora)' : `em ${fmt.plural(pa.diasAndamento, 'dia útil', 'dias úteis')}`}.`)}${pa.itens.map((x) => H`<div class="publicacoes-bloco">
    ${linha({ titulo: DX.juntarTexto([x.cliente, x.numero], ' · '), sub: DX.juntarTexto([`parado há ${x.dias} dias`, `última movimentação ${fmt.data(x.ultimaMovimentacao)}`, semTitulo(x.advogado) || 'sem advogado', x.processo], ' · '),
      botoes: [situacao(x), ui.botao({ rotulo: 'Abrir', tipo: 'texto', pequeno: true, href: rotaDoCaso(x.funil, x.id) })] })}</div>`)}${pa.total > pa.itens.length ? H`<p class="publicacoes-regra">Mostrando os ${pa.itens.length} mais antigos de ${pa.total}.</p>` : ''}`;
}

function listaDeEspera() {
  const es = painel.cartoes.esperando;
  if (!es.chamados.length && !es.ia.length) return ui.vazio('Ninguém esperando resposta.', { icone: 'check' });
  const cobrar = (texto) => ui.botao({ rotulo: 'Cobrar', pequeno: true, acao: 'publicacoes.cobrar', dados: { texto } });
  return H`<h3>Chamados da parceira sem resposta</h3>${es.chamados.length ? es.chamados.map((x) => H`<div class="publicacoes-bloco">${linha({
      titulo: DX.juntarTexto([x.numero, x.assunto], ' · '), sub: DX.juntarTexto([x.empresa, x.destino && `para ${x.destino}`, `aguardando ${fmt.ha(x.abertoEm)}`], ' · '),
      botoes: [ui.botao({ rotulo: 'Responder', tipo: 'primario', pequeno: true, acao: 'publicacoes.chamado', dados: { id: x.id } }), cobrar(`Chamado ${x.numero} da parceira aguardando resposta ${fmt.ha(x.abertoEm)}.`)] })}</div>`)
    : H`<p class="publicacoes-sub">Nenhum chamado aberto sem resposta.</p>`}
    <h3>Clientes que pediram uma pessoa à IA</h3>${es.ia.length ? es.ia.map((x) => H`<div class="publicacoes-bloco">${linha({
      titulo: x.cliente || 'Cliente sem nome', sub: DX.juntarTexto([x.ia === 'fernanda' ? 'IA Fernanda' : 'IA Caroline', `aguardando ${fmt.ha(x.desde)}`], ' · '),
      botoes: [ui.botao({ rotulo: 'Abrir conversa', tipo: 'primario', pequeno: true, href: DX.rota('ia', { conversa: x.id }) }), cobrar(`${x.cliente || 'Cliente'} aguardando atendimento na IA ${fmt.ha(x.desde)}.`)] })}</div>`)
    : H`<p class="publicacoes-sub">Nenhum cliente aguardando atendimento humano.</p>`}`;
}

function listaDePastas() {
  const p = painel.pastas, a = painel.indicadores.automatico, hora = `${String(a.hora).padStart(2, '0')}:00`;
  const regra = a.ligado ? `A distribuição automática está ligada: a pasta que fica livre vai sozinha para o advogado ativo de menor carga no dia útil seguinte, a partir das ${hora}. Você pode distribuir antes, à mão.`
    : 'A distribuição automática está desligada em Parâmetros: as pastas ficam aqui até serem distribuídas à mão.';
  if (!p.itens.length) return H`${ui.nota(regra)}${ui.vazio('Nenhuma pasta aguardando distribuição. As pastas com a anuência do cliente e os documentos conferidos aparecem aqui, com a sugestão de advogado.', { icone: 'check' })}`;
  return H`${ui.nota(regra)}${p.itens.map((x) => H`<div class="publicacoes-bloco">
    ${linha({ titulo: DX.juntarTexto([x.defesa ? x.empresa : x.cliente || x.empresa, x.teseCurta], ' · '), sub: DX.juntarTexto([x.numero, x.defesa ? '' : x.empresa, x.desde && `livre desde ${fmt.dataHora(x.desde)}`], ' · '),
      botoes: [x.urgente ? ui.chip('Urgente', 'vermelho') : '', ui.botao({ rotulo: 'Abrir pasta', tipo: 'texto', pequeno: true, href: DX.rota('pasta', x.id) })] })}
    <small>${x.sugestao ? `Sugestão por regra: ${x.sugestao.advogado} — menor carga (${x.sugestao.carga} em curso, já contando as pastas acima).` : 'Sem sugestão: não há advogado ativo em Perfis e permissões.'}</small>
    <form data-f="publicacoes.pasta">${ui.campo({ tipo: 'oculto', nome: 'id', valor: x.id })}${ui.campo({ rotulo: 'Advogado', nome: 'advogadoId', tipo: 'selecao', opcoes: opcoesDeAdvogado(true), valor: x.sugestao ? x.sugestao.advogadoId : '', obrigatorio: true })}${ui.botao({ rotulo: 'Distribuir', tipo: 'primario', enviar: true })}</form></div>`)}${p.total > p.itens.length ? H`<p class="publicacoes-regra">Mostrando ${p.itens.length} de ${p.total}.</p>` : ''}`;
}

/* ───────────── ações ───────────── */

DX.acao('publicacoes.periodo', ({ id }) => DX.ir(DX.rota('publicacoes', { periodo: id === 'dia' ? '' : id }), { trocar: true }));
DX.acao('publicacoes.pastas', () => abrirLista('Pastas novas a distribuir', listaDePastas));
DX.acao('publicacoes.precificar', () => abrirLista('Precificar pedidos', listaDePedidos));
DX.acao('publicacoes.validar', () => abrirLista('Validar peças', listaDePecas));
DX.acao('publicacoes.parados', () => abrirLista(`Processos parados há ${colchete(painel.cartoes.parados.dias, 'N')}+ dias`, listaDeParados));
DX.acao('publicacoes.esperando', () => abrirLista('Esperando resposta', listaDeEspera));

DX.acao('publicacoes.ajustar', ({ id }) => { aberta = Number(id); DX.montar('#publicacoes-itens', itensDaCaixa()); });
DX.acao('publicacoes.fatal', (dados, el) => {
  const campo = el.closest('form').querySelector('.publicacoes-fatal');
  campo.hidden = false;
  campo.querySelector('input').focus();
});
DX.form('publicacoes.distribuir', async (c) => {
  const r = await DX.api('/api/publicacoes/distribuir', { id: c.id, tipo: c.tipo, advogadoId: c.advogadoId, inicio: c.inicio, dataInterna: c.dataInterna, dataFatal: c.dataFatal, prioridade: c.prioridade });
  aberta = 0;
  avisar(r.reaproveitado ? 'Publicação distribuída.' : `Prazo criado: ${r.tipo}.`, r);
  await DX.recarregar();
});
// O clique em "Distribuir" na linha fechada grava exatamente a sugestão que estava na tela, não a que a regra daria agora.
DX.acao('publicacoes.aceitar', async ({ id }) => {
  const p = achar(painel.caixa.itens, id), s = p && p.sugestao;
  if (!s || !s.completa) return;
  const r = await DX.api('/api/publicacoes/distribuir', { id: p.id, tipo: s.tipo, advogadoId: s.advogadoId, inicio: s.inicio, dataInterna: s.dataInterna, dataFatal: s.dataFatal, prioridade: s.prioridade });
  avisar(r.reaproveitado ? 'Publicação distribuída.' : `Prazo criado para ${r.advogado || s.advogado}: ${r.tipo}.`, r);
  await DX.recarregar();
});
DX.acao('publicacoes.ciente', async ({ id }) => {
  const r = await DX.api('/api/publicacoes/ciente', { id });
  if (String(aberta) === String(id)) aberta = 0;
  avisar('Publicação marcada como ciente, sem prazo.', r);
  await DX.recarregar();
});
DX.acao('publicacoes.reabrir', async ({ id }) => {
  let feito = null;
  const r = await DX.perguntar('Reabrir publicação', [{ rotulo: 'Motivo', nome: 'motivo', tipo: 'area', obrigatorio: true, min: 10, max: 500, linhas: 3 }],
    { botao: 'Reabrir', texto: 'A publicação volta para a caixa, para distribuir ou marcar como ciente de novo.', enviar: async (v) => { feito = await DX.api('/api/publicacoes/reabrir', { id, motivo: v.motivo }); } });
  if (!r) return;
  avisar('Publicação de volta na caixa.', feito);
  await DX.recarregar();
});
DX.acao('publicacoes.orcamento', async ({ id }) => {
  const x = achar(painel.cartoes.precificar.orcados, id);
  if (!x) return;
  DX.fecharModal();
  let feito = null;
  const r = await DX.perguntar('Corrigir valor do orçamento', [{ rotulo: 'Valor correto', nome: 'valor', tipo: 'dinheiro', obrigatorio: true, min: 0.01, max: 1e9 }],
    { botao: 'Corrigir valor', texto: `${DX.juntarTexto([x.numero, x.cliente || x.empresa], ' · ')}. Valor atual: ${fmt.dinheiro(x.valor)}. A parceira é avisada do valor novo no Portal.`, enviar: async (v) => { feito = await DX.api('/api/publicacoes/corrigir-orcamento', { id, valor: v.valor }); } });
  if (!r) return;
  avisar('Valor do orçamento corrigido.', feito);
  await DX.recarregar();
});
DX.acao('publicacoes.corrigir', async ({ id }) => {
  const p = achar(painel.caixa.itens, id);
  const r = await DX.perguntar('Corrigir o número do processo', [{ rotulo: 'Nº do processo', nome: 'processo', valor: p ? p.processo : '', obrigatorio: true, dica: 'NNNNNNN-DD.AAAA.J.TR.OOOO', max: 30 }],
    { botao: 'Salvar', texto: 'Com o número certo, o CRM procura o caso do escritório e a sugestão de prazo é refeita.', enviar: (v) => DX.api('/api/publicacoes/corrigir-processo', { id, processo: v.processo }) });
  if (!r) return;
  DX.aviso('Número do processo corrigido.');
  await DX.recarregar();
});
const andamento = (feitas, total) => H`<p class="dx-confirma" role="status">Distribuindo: ${feitas} de ${total}…</p>${ui.progresso(feitas, total, 'azul')}`;
DX.acao('publicacoes.aceitar-todas', async () => {
  const cx = painel.caixa, ficam = cx.total - cx.completas;
  const texto = `${cx.completas === 1 ? 'Distribuir 1 publicação' : `Distribuir ${cx.completas} publicações`} com a sugestão por regra, criando um prazo para cada advogado sugerido?${ficam ? ` ${ficam === 1 ? '1 fica' : `${ficam} ficam`} na caixa (sem prazo no texto ou com pendência).` : ''}`;
  if (!(await DX.confirmar(texto, { titulo: 'Aceitar todas as sugestões', botao: 'Distribuir' }))) return;
  // O servidor distribui em rodadas (no máximo 10 por POST) e diz quantas restam: a tela chama de novo e mostra "x de y".
  const total = cx.completas, r = { distribuidas: 0, fora: [] };
  const janela = DX.modal('Aceitar todas as sugestões', H`<div id="publicacoes-rodadas">${andamento(0, total)}</div>`, { fixo: true, largura: 'pequena' });
  let vistos = [];
  try {
    for (;;) {
      const v = await DX.api('/api/publicacoes/aceitar-todas', { vistos });
      r.distribuidas += v.distribuidas;
      r.fora.push(...v.fora);
      vistos = vistos.concat(v.vistos || []);
      DX.montar('#publicacoes-rodadas', andamento(Math.min(total, r.distribuidas + r.fora.filter((x) => x.id).length), total));
      if (!v.restantes) break;
    }
  } finally {
    if (janela && janela.isConnected) DX.fecharModal();
  }
  aberta = 0;
  await DX.recarregar();
  if (!r.fora.length) { DX.aviso(`${fmt.plural(r.distribuidas, 'publicação distribuída', 'publicações distribuídas')}. Caixa zerada.`); return; }
  DX.modal('Sugestões aceitas', H`<p class="dx-confirma">${fmt.plural(r.distribuidas, 'publicação distribuída', 'publicações distribuídas')}. ${r.fora.length === 1 ? '1 ficou' : `${r.fora.length} ficaram`} de fora:</p>
    ${ui.lista(r.fora.map((x) => ({ rotulo: x.rotulo || `Publicação ${x.id}`, sub: x.motivo })), { linhas: true })}`, { largura: 'media' });
});
DX.acao('publicacoes.registrar', async () => {
  const r = await DX.perguntar('Registrar publicação', [
    { rotulo: 'Fonte', nome: 'fonte', tipo: 'selecao', opcoes: painel.fontes, obrigatorio: true },
    { rotulo: 'Data da publicação', nome: 'data', tipo: 'data', valor: painel.hoje, max: painel.hoje, obrigatorio: true },
    { rotulo: 'Nº do processo', nome: 'processo', obrigatorio: true, dica: 'NNNNNNN-DD.AAAA.J.TR.OOOO', max: 30 },
    { rotulo: 'Texto da publicação', nome: 'texto', tipo: 'area', linhas: 6, obrigatorio: true, min: 10, max: 4000 },
  ], { botao: 'Registrar', texto: 'A captura dos diários não está conectada: copie aqui a publicação recebida. Ela entra na caixa com a sugestão por regra.', enviar: (v) => DX.api('/api/publicacoes/registrar', v) });
  if (!r) return;
  DX.aviso('Publicação registrada na caixa.');
  await DX.recarregar();
});

DX.form('publicacoes.precificar', async (c) => {
  const r = await DX.api('/api/publicacoes/precificar', { id: c.id, valor: c.valor });
  avisar('Orçamento enviado para aprovação da parceira.', r);
  await refazer();
});
DX.acao('publicacoes.peca', ({ id }) => DX.baixar(DX.url('/api/publicacoes/peca', { id })));
DX.acao('publicacoes.peca-validar', async ({ id }) => {
  const r = await DX.perguntar('Validar a peça', [{ rotulo: 'Nota para o advogado (opcional)', nome: 'nota', tipo: 'area', max: 2000 }],
    { botao: 'Validar', texto: 'O prazo volta para o advogado com a peça validada, para ele protocolar.', enviar: (v) => DX.api('/api/publicacoes/revisao', { id, decisao: 'validar', nota: v.nota }) });
  if (!r) return;
  DX.aviso('Peça validada: o prazo voltou para o advogado.');
  await refazer();
});
DX.acao('publicacoes.peca-ajuste', async ({ id }) => {
  const r = await DX.perguntar('Pedir ajuste na peça', [{ rotulo: 'O que precisa mudar', nome: 'nota', tipo: 'area', linhas: 4, obrigatorio: true, min: 10, max: 2000 }],
    { botao: 'Pedir ajuste', texto: 'O prazo volta para o advogado com o seu pedido de ajuste.', enviar: (v) => DX.api('/api/publicacoes/revisao', { id, decisao: 'ajuste', nota: v.nota }) });
  if (!r) return;
  DX.aviso('Ajuste pedido: o prazo voltou para o advogado.');
  await refazer();
});
DX.acao('publicacoes.andamento', async ({ id }) => {
  const pa = painel.cartoes.parados, x = achar(pa.itens, id);
  if (!x) return;
  if (pa.diasAndamento == null) {
    const r = await DX.perguntar('Criar prazo "Dar andamento"', [{ rotulo: 'Data limite interna', nome: 'data', tipo: 'data', min: painel.hoje, obrigatorio: true }],
      { botao: 'Criar prazo', texto: `O prazo vai para ${x.advogado}. Os dias do prazo "Dar andamento" [DIAS] ainda não foram definidos em Parâmetros: informe a data.`, enviar: (v) => DX.api('/api/publicacoes/andamento', { id, data: v.data }) });
    if (!r) return;
  } else {
    if (!(await DX.confirmar(`Criar o prazo "Dar andamento" para ${x.advogado}, com data interna em ${fmt.plural(pa.diasAndamento, 'dia útil', 'dias úteis')}?`, { titulo: 'Processo parado', botao: 'Criar prazo' }))) return;
    await DX.api('/api/publicacoes/andamento', { id });
  }
  DX.aviso(`Prazo "Dar andamento" criado para ${x.advogado}.`);
  await refazer();
});
DX.acao('publicacoes.chamado', async ({ id }) => {
  const r = await DX.api(DX.url('/api/publicacoes/chamado', { id })), ch = r.chamado;
  DX.modal(DX.juntarTexto([ch.numero, ch.assunto], ' · '), H`${ui.conversa(r.conversa.map((m) => ({ de: m.de === 'parceira' ? 'cliente' : 'humano', quem: m.quem, texto: m.texto, quando: m.quando })), { altura: 300, rotulo: 'Conversa do chamado', vazio: 'A parceira abriu o chamado sem mensagem.' })}
    <form data-f="publicacoes.chamado-responder" class="dx-pilha">${ui.campo({ tipo: 'oculto', nome: 'id', valor: ch.id })}${ui.campo({ rotulo: 'Resposta', nome: 'texto', tipo: 'area', linhas: 4, obrigatorio: true, min: 2, max: 4000, ajuda: 'A parceira lê a resposta no Portal.' })}
    ${ui.fila([ui.botao({ rotulo: 'Enviar resposta', tipo: 'primario', enviar: true })], { fim: true })}</form>`, { largura: 'media' });
});
DX.form('publicacoes.chamado-responder', async (c) => {
  await DX.api('/api/publicacoes/chamado-responder', { id: c.id, texto: c.texto });
  DX.fecharModal();
  DX.aviso('Resposta enviada: a parceira vê no Portal.');
  await refazer();
});
DX.acao('publicacoes.cobrar', async ({ texto }) => {
  const r = await DX.perguntar('Cobrar a resposta', [
    { rotulo: 'Para', nome: 'alvo', tipo: 'selecao', opcoes: paraQuem(), valor: 'equipe', vazio: false, obrigatorio: true },
    { rotulo: 'Aviso', nome: 'texto', tipo: 'area', linhas: 3, valor: texto, obrigatorio: true, min: 5, max: 500 },
  ], { botao: 'Publicar aviso', texto: 'A cobrança é um aviso de prioridade, fixado no topo da agenda de quem você escolher.', enviar: (v) => DX.api('/api/publicacoes/aviso', { texto: v.texto, alvo: v.alvo }) });
  if (!r) return;
  DX.aviso('Aviso de prioridade publicado.');
  await refazer();
});
DX.form('publicacoes.pasta', async (c) => {
  const r = await DX.api('/api/publicacoes/distribuir-pasta', { id: c.id, advogadoId: c.advogadoId });
  avisar('Pasta distribuída: está com o advogado para conferência.', r);
  await refazer();
});

DX.acao('publicacoes.transferir', async ({ id }) => {
  const p = achar(painel.atrasados, id);
  if (!p) return;
  const r = await DX.perguntar('Transferir prazo', [{ rotulo: 'Novo advogado', nome: 'advogadoId', tipo: 'selecao', opcoes: opcoesDeAdvogado(true).filter((a) => a.valor !== p.advogadoId), obrigatorio: true }],
    { botao: 'Transferir', texto: `${DX.juntarTexto([p.tipo, p.cliente], ' · ')} está com ${p.advogado || 'ninguém'}.`, enviar: (v) => DX.api('/api/publicacoes/prazo-transferir', { id, advogadoId: v.advogadoId }) });
  if (!r) return;
  DX.aviso('Prazo transferido.');
  await DX.recarregar();
});
DX.acao('publicacoes.urgente', async ({ id }) => {
  await DX.api('/api/publicacoes/prazo-urgente', { id });
  DX.aviso('Prazo marcado como P1 · urgente.');
  await DX.recarregar();
});
DX.acao('publicacoes.consulta', ({ id }) => {
  const x = achar(painel.consultas.itens, id);
  if (!x) return;
  DX.modal(DX.juntarTexto([semTitulo(x.autor), x.assunto], ' · '), H`${ui.conversa(x.mensagens.map((m) => ({ de: m.deQuem === 'advogado' ? 'cliente' : 'humano', quem: m.autor, texto: m.texto, quando: m.quando })), { altura: 300, rotulo: 'Consulta do advogado' })}
    <form data-f="publicacoes.consulta-responder" class="dx-pilha">${ui.campo({ tipo: 'oculto', nome: 'id', valor: x.id })}${ui.campo({ rotulo: 'Resposta ao advogado', nome: 'texto', tipo: 'area', linhas: 4, obrigatorio: true, min: 2, max: 4000 })}
    ${ui.fila([ui.botao({ rotulo: 'Enviar resposta', tipo: 'primario', enviar: true })], { fim: true })}</form>`, { largura: 'media' });
});
DX.form('publicacoes.consulta-responder', async (c) => {
  await DX.api('/api/publicacoes/consulta-responder', { id: c.id, texto: c.texto });
  DX.fecharModal();
  DX.aviso('Resposta enviada ao advogado. A consulta fica aqui até você validar.');
  await DX.recarregar();
});
DX.acao('publicacoes.consulta-validar', async ({ id }) => {
  await DX.api('/api/publicacoes/consulta-validar', { id });
  DX.aviso('Consulta validada e devolvida ao advogado.');
  await DX.recarregar();
});
DX.acao('publicacoes.aviso-alvo', (dados, el) => {
  const rotulo = el.form.querySelector('button[type=submit] span'), nome = el.options[el.selectedIndex].textContent;
  rotulo.textContent = dados.valor === 'equipe' ? 'Publicar aviso para a equipe' : `Publicar aviso para ${semTitulo(nome)}`;
});
DX.form('publicacoes.aviso', async (c) => {
  await DX.api('/api/publicacoes/aviso', { texto: c.texto, alvo: c.alvo });
  DX.aviso('Aviso de prioridade publicado.');
  await DX.recarregar();
});
DX.acao('publicacoes.aviso-encerrar', async ({ id }) => {
  await DX.api('/api/publicacoes/aviso-encerrar', { id });
  DX.aviso('Aviso encerrado.');
  await DX.recarregar();
});

/* ───────────── a tela ───────────── */

DX.tela('publicacoes', {
  titulo: 'Publicações e distribuição',
  abrir: async ({ q }) => {
    const periodo = PERIODOS.some((p) => p.id === q.periodo) ? q.periodo : 'dia';
    const d = painel = await DX.api(DX.url('/api/publicacoes/painel', { periodo: periodo === 'dia' ? '' : periodo }));
    return ui.pilha([
      ui.cabecalho({ sobre: SOBRE[DX.eu.perfil] || DX.eu.perfilNome, titulo: `Publicações ${NO_PERIODO[d.periodo].titulo} e distribuição de prazos`, acoes: ui.pilulas(PERIODOS, d.periodo, 'publicacoes.periodo') }),
      indicadores(d),
      cartoes(d),
      ui.duas([caixa(d), tratadas(d)], [cartaoDoTempo(d), cartaoDosAtrasados(d), cartaoDasConsultas(d), cartaoDosAvisos(d)]),
    ]);
  },
});
})();
