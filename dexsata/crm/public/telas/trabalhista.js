/*
 * CRM DEXSATA — módulo "trabalhista": #trabalhista (casos trabalhistas que a pessoa vê, com busca e filtro por etapa) e
 * #trabalhista/<casoId>/<seção> (Pasta do cliente trabalhista, página 19 do layout: cabeçalho com as etiquetas e os dois
 * botões da advogada, menu da pasta, resumo, documentos, histórico do lead ao protocolo e a qualificação da IA Fernanda).
 * Só fala com /api/trabalhista/….
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui, fmt = DX.fmt;

DX.css(`
.trab-filtros { display: grid; gap: 12px; }
.trab-busca { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 8px; }
.trab-busca .dx-campo { flex: 1 1 260px; max-width: 460px; }
.trab-corpo { display: grid; grid-template-columns: minmax(220px, 250px) minmax(0, 1fr); gap: var(--dx-vao); align-items: start; }
.trab-corpo.tres { grid-template-columns: minmax(220px, 250px) minmax(0, 1fr) minmax(290px, 336px); }
.trab-menu { padding: 10px; }
.trab-menu .dx-abas-i { min-height: 38px; font-weight: 500; }
.trab-menu .dx-abas-i.on { font-weight: 600; }
.trab-menu .dx-nselo:not(.tom) { background: none; color: #475467; font-weight: 600; }
.trab-menu .dx-abas-i.on .dx-nselo.tom { background: var(--t2); color: var(--tt); }
.trab-docs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px 16px; margin: 0; padding: 0; list-style: none; font-size: 13.5px; line-height: 1.35; }
.trab-docs li { display: flex; align-items: flex-start; gap: 6px; min-width: 0; color: var(--nv); }
.trab-docs li .dx-ic { width: 15px; height: 15px; margin-top: 1px; stroke-width: 2.2; }
.trab-docs li.enviado .dx-ic { color: #0a6b3c; }
.trab-docs li.pendente { color: #b54708; }
.trab-docs li.nao_aplica { color: var(--mt); }
.trab-docs li small { color: var(--mt); }
.trab-hist .dx-tempo.linhas > li { grid-template-columns: 92px minmax(0, 1fr); padding: 9px 0; }
.trab-hist .dx-tempo-c p { margin: 0; color: var(--nv); font-size: 13.5px; }
.trab-mais { margin-top: 10px; font-size: 13px; }
.trab-ia { padding: 0; overflow: hidden; }
.trab-ia > .dx-cartao-cab { padding: 16px 16px 12px; }
.trab-ia > .dx-cartao-cab + .dx-corpo { margin-top: 0; }
.trab-ia .dx-conversa { max-height: 420px; border: 0; border-radius: 0; }
.trab-ia .trab-ia-pe { display: grid; gap: 8px; padding: 12px 16px 16px; }
.trab-ia .trab-ia-pe p { margin: 0; color: var(--mt); font-size: 12.5px; line-height: 1.4; }
.trab-ia .dx-nc, .trab-ia .dx-vazio { margin: 0 16px; }
.trab-arqs { display: flex; flex-wrap: wrap; gap: 2px 6px; }
.trab-arq { display: inline-flex; align-items: center; max-width: 100%; }
.trab-arqs .dx-bt { max-width: 100%; justify-content: flex-start; text-align: left; white-space: normal; }
.trab-arqs .dx-bt span { overflow-wrap: anywhere; }
.trab-acoes-doc { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; }
.trab-resumo-txt { margin: 0; color: #475467; font-size: 13.5px; line-height: 1.5; white-space: pre-wrap; }
.trab-drive h3 { margin: 0 0 6px; color: var(--nv); font-size: 13.5px; }
.trab-drive + .trab-drive { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--ln2); }
.trab-aviso { margin: 0; color: #475467; font-size: 13px; }
@container tela (max-width: 1080px) {
  .trab-corpo.tres { grid-template-columns: minmax(210px, 240px) minmax(0, 1fr); }
  .trab-corpo.tres > .trab-lado { grid-column: 2; }
}
@container tela (max-width: 900px) { .trab-docs { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container tela (max-width: 760px) {
  .trab-corpo, .trab-corpo.tres { grid-template-columns: minmax(0, 1fr); }
  .trab-corpo.tres > .trab-lado { grid-column: auto; }
}
`);

const SECOES = [
  { id: 'resumo', rotulo: 'Resumo' },
  { id: 'qualificacao', rotulo: 'Qualificação da IA Fernanda' },
  { id: 'contrato', rotulo: 'Contrato' },
  { id: 'reuniao', rotulo: 'Reunião' },
  { id: 'documentos', rotulo: 'Documentos' },
  { id: 'prazos', rotulo: 'Prazos' },
  { id: 'processo', rotulo: 'Processo e fase' },
  { id: 'acordo', rotulo: 'Acordo e repasses' },
  { id: 'jurisprudencias', rotulo: 'Jurisprudências' },
  { id: 'historico', rotulo: 'Histórico' },
];
const VALIDAS = SECOES.map((s) => s.id);
const TOM_ETAPA = {
  'Novo lead': 'azul', 'Em qualificação': 'azul', 'Contrato enviado': 'laranja', 'Assinado · reunião': 'verde', 'Documentos pendentes': 'laranja',
  'Pasta com a advogada': 'roxo', 'Protocolada · processo ativo': 'verde', 'Encerrada com êxito ou acordo': 'verde', 'Encerrada sem êxito': 'cinza', 'Desqualificado': 'cinza',
};
const tomEtapa = (etapa) => TOM_ETAPA[etapa] || 'cinza';
const SITUACAO_PRAZO = {
  atrasado: ['Atrasado', 'vermelho'], hoje: ['Hoje', 'laranja'], futuro: ['No prazo', 'azul'], com_supervisor: ['Com o supervisor', 'roxo'],
  cumprido: ['Cumprido', 'verde'], cancelado: ['Cancelado', 'cinza'],
};
const SITUACAO_DOC = { enviado: ['Enviado', 'verde'], nao_aplica: ['Não se aplica', 'cinza'], pendente: ['Pendente', 'laranja'] };
const SITUACAO_PARCELA = {
  a_vencer: ['A vencer', 'azul'], vence_em_breve: ['Vence em breve', 'laranja'], vencida: ['Vencida', 'vermelho'],
  aguardando_repasse: ['Aguardando repasse', 'roxo'], paga: ['Paga', 'verde'], cancelada: ['Cancelada', 'cinza'],
};
// Os filtros do histórico, pelo tipo do registro.
const FILTROS_HIST = [
  { id: '', rotulo: 'Tudo', tipos: null },
  { id: 'cliente', rotulo: 'Cliente e IA', tipos: ['cliente'] },
  { id: 'documento', rotulo: 'Documentos', tipos: ['documento'] },
  { id: 'prazo', rotulo: 'Prazos', tipos: ['prazo'] },
  { id: 'processo', rotulo: 'Processo', tipos: ['processo'] },
  { id: 'equipe', rotulo: 'Equipe e sistema', tipos: ['coordenador', 'anotacao', 'sistema', 'parceira'] },
];
const MAX_HIST_RESUMO = 8;
const SEM_WHATSAPP = 'O WhatsApp não está conectado: a resposta fica registrada aqui e no histórico do caso, mas não chega ao cliente. Envie também pelo WhatsApp do escritório.';

let lista = null;          // última resposta de /api/trabalhista/lista
let p = null;              // última resposta de /api/trabalhista/pasta: os manipuladores leem daqui o caso aberto
let filtroHist = '';
let vinhaDe = '';          // de onde a pessoa veio: a trilha da página 19 começa em "Funil trabalhista"
let ultimaLista = '';      // endereço da lista com os filtros, para voltar a ela

function notarOrigem(de) {
  if (/^trabalhista\/\d/.test(de)) return;                         // troca de seção: a origem continua a mesma
  vinhaDe = /^trabalhista(\?|$)/.test(de) ? 'lista' : de.split(/[/?]/)[0];
  filtroHist = '';
}
window.addEventListener('hashchange', (e) => {
  let de = '';
  try { de = decodeURIComponent(String(e.oldURL || '').split('#')[1] || ''); } catch (_) { de = ''; }
  notarOrigem(de);
});
// Com as telas sob demanda, este arquivo pode chegar depois da troca de endereço que trouxe a pessoa até a pasta.
notarOrigem(DX.anterior());

const id = () => p.caso.id;
const pode = (acao) => !!(p && p.pode.acoes.includes(acao));
const tituloAdv = (nome) => (/^Dra\.?\s/.test(nome || '') ? 'Advogada' : /^Dr\.?\s/.test(nome || '') ? 'Advogado' : 'Advogado(a)');
const hojeBr = () => DX.hoje();

async function avisar(r, texto) {
  DX.aviso(texto);
  if (r && r.avisos && r.avisos.length) DX.aviso(r.avisos.join(' '), true);
  await DX.recarregar();
}

/* ───────────── #trabalhista · lista ───────────── */

function celulaProtocolo(c) {
  if (c.protocoladoEm) return fmt.data(c.protocoladoEm);
  if (!c.limiteProtocolo) return c.etapa === 'Pasta com a advogada' ? H`<span class="dx-mt">a conferir</span>` : '';
  return c.limiteProtocolo < hojeBr() ? H`<b class="dx-cor t-vermelho">${fmt.data(c.limiteProtocolo)}</b>` : fmt.data(c.limiteProtocolo);
}

function telaLista(d) {
  lista = d;
  ultimaLista = DX.rota('trabalhista', { etapa: d.filtro.etapa, busca: d.filtro.busca });
  const sub = d.proprios ? 'Os casos trabalhistas que estão com você.' : 'Todos os casos do funil trabalhista, do lead ao processo.';
  const cab = ui.cabecalho({ sobre: 'Tese trabalhista', titulo: 'Pasta trabalhista', sub, acoes: ui.botao({ rotulo: 'Abrir o funil trabalhista', icone: 'grafico', href: DX.rota('funil') }) });
  if (!d.total) {
    return H`${cab}${ui.cartao({ corpo: ui.vazio(d.proprios
      ? 'Quando o comercial enviar a pasta de um cliente para você, ela aparece aqui, com a qualificação, os documentos, os prazos e o processo.'
      : 'Os leads chegam pelo Funil trabalhista (tráfego pago e cadastro). Cada caso do funil aparece aqui com a qualificação, os documentos, os prazos e o processo.', { titulo: 'Nenhum caso trabalhista ainda', icone: 'pasta' }) })}`;
  }
  const pilulas = ui.pilulas([{ id: '', rotulo: 'Todas', selo: d.encontrados }].concat(d.etapas.filter((e) => e.total || e.nome === d.filtro.etapa).map((e) => ({ id: e.nome, rotulo: e.nome, selo: e.total }))),
    d.filtro.etapa, 'trabalhista.etapa', { rotulo: 'Filtrar por etapa' });
  const busca = H`<form data-f="trabalhista.buscar" class="trab-busca" role="search">${ui.campo({ rotulo: 'Buscar', nome: 'busca', tipo: 'busca', valor: d.filtro.busca, max: 80, dica: 'Cliente, número, reclamada ou CPF' })}
    ${ui.botao({ rotulo: 'Buscar', icone: 'busca', enviar: true })}${d.filtro.busca ? ui.botao({ rotulo: 'Limpar', tipo: 'texto', acao: 'trabalhista.limpar' }) : ''}</form>`;
  const tabela = ui.tabela({
    colunas: [
      { rotulo: 'Cliente', celula: (c) => H`<b>${c.cliente}</b>`, sub: 'numero' },
      { rotulo: 'Etapa', celula: (c) => ui.chip(c.etapa, tomEtapa(c.etapa)), sub: (c) => c.fase },
      { rotulo: 'Pedidos', celula: (c) => c.pedidos.join(' · '), sub: 'campanha' },
      { rotulo: 'Reclamada', chave: 'reclamada' },
      { rotulo: 'Responsáveis', celula: (c) => c.advogado || 'Sem advogada', sub: (c) => (c.comercial ? `Comercial: ${c.comercial}` : '') },
      { rotulo: 'Documentos', alinhar: 'centro', celula: (c) => ui.chip(`${c.docs.resolvidos}/${c.docs.total}`, c.docs.resolvidos === c.docs.total ? 'verde' : 'laranja') },
      { rotulo: 'Protocolo', alinhar: 'direita', celula: celulaProtocolo, sub: (c) => (c.protocoladoEm ? 'protocolada' : c.limiteProtocolo ? 'limite' : '') },
    ],
    linhas: d.casos,
    vazio: d.filtro.busca || d.filtro.etapa ? 'Nenhum caso com este filtro. Troque a etapa ou a busca.' : 'Nenhum caso para mostrar.',
    linha: (c) => ({ acao: 'trabalhista.abrir', dados: { id: c.id } }),
  });
  const mais = d.foraDaLista ? H`<p class="dx-mt dx-pq">E mais ${fmt.plural(d.foraDaLista, 'caso')} fora desta lista: use a busca ou a etapa para chegar a eles.</p>` : '';
  // uma das leituras do funil bateu no teto: a lista e a busca alcançam os mais recentes de cada grupo
  const cortado = d.cortado ? ui.nota(`Leitura parcial do funil: com mais de ${fmt.numero(d.corte)} casos em andamento ou encerrados, a lista e a busca alcançam os ${fmt.numero(d.corte)} mais recentes de cada grupo.`, 'cinza') : '';
  return H`${cab}${ui.cartao({ corpo: H`<div class="trab-filtros">${busca}${pilulas}</div>${cortado}` })}${ui.cartao({ titulo: d.filtro.etapa || 'Casos', sub: fmt.plural(d.casos.length + d.foraDaLista, 'caso'), corpo: H`${tabela}${mais}` })}`;
}

DX.form('trabalhista.buscar', async (c) => { DX.ir(DX.rota('trabalhista', { etapa: lista ? lista.filtro.etapa : '', busca: c.busca })); });
DX.acao('trabalhista.limpar', () => DX.ir(DX.rota('trabalhista', { etapa: lista ? lista.filtro.etapa : '' })));
DX.acao('trabalhista.etapa', ({ id: etapa }) => DX.ir(DX.rota('trabalhista', { etapa, busca: lista ? lista.filtro.busca : '' })));
DX.acao('trabalhista.abrir', ({ id: caso }) => DX.ir(DX.rota('trabalhista', caso, 'resumo')));

/* ───────────── #trabalhista/<id>/<seção> · cabeçalho e menu ───────────── */

function origemDoCaso(c) {
  const camp = c.trab.campanha || '';
  const partes = camp.split(' · ');
  if (partes.length > 1) return `${partes[0]} · campanha “${partes.slice(1).join(' · ')}”`;
  if (camp) return `campanha “${camp}”`;
  return c.origem || '—';
}
function chipContrato(c) {
  if (c.trab.contratoAssinadoEm) return ui.chip(`Contrato assinado ${fmt.data(c.trab.contratoAssinadoEm)}`, 'verde');
  if (c.trab.contratoEnviadoEm) return ui.chip(`Contrato enviado ${fmt.data(c.trab.contratoEnviadoEm)} · sem assinatura`, 'laranja');
  return ui.chip('Contrato não enviado');
}
function chipFase(c) {
  if (!c.fase) return null;
  return ui.chip(c.fase, c.fase === 'Pendente de distribuição' ? 'laranja' : c.etapaTipo === 'A' ? 'azul' : 'cinza');
}
function chipLimite(c) {
  if (!c.limiteProtocolo || c.protocoladoEm) return null;
  const passou = c.limiteProtocolo < hojeBr();
  return ui.chip(`Protocolar até ${fmt.data(c.limiteProtocolo)}`, passou ? 'vermelho' : 'laranja');
}

function cabecalhoDaPasta() {
  const c = p.caso;
  const origem = vinhaDe === 'lista'
    ? { rotulo: 'Pasta trabalhista', href: ultimaLista || DX.rota('trabalhista') }
    : { rotulo: 'Funil trabalhista', href: DX.rota('funil') };
  const chips = [
    ui.chip(c.cpfMascarado ? `CPF ${c.cpfMascarado}` : 'Sem CPF'),
    ui.chip(`Origem: ${origemDoCaso(c)}`),
    chipContrato(c),
    ui.chip(c.comercial ? `Comercial: ${c.comercial}` : 'Sem comercial'),
    ui.chip(c.advogado ? `${tituloAdv(c.advogado)}: ${c.advogado}` : 'Sem advogada'),
    chipFase(c),
    chipLimite(c),
    c.etapaTipo !== 'A' ? ui.chip(c.etapa, tomEtapa(c.etapa)) : null,
  ];
  const botoes = [];
  if (pode('devolver-comercial')) botoes.push(ui.botao({ rotulo: 'Devolver ao comercial', acao: 'trabalhista.devolver' }));
  if (pode('conferir-iniciar')) botoes.push(ui.botao({ rotulo: 'Conferir e iniciar prazo de protocolo', tipo: 'primario', acao: 'trabalhista.conferir' }));
  else if (pode('protocolar') && c.aceiteEm) botoes.push(ui.botao({ rotulo: 'Registrar protocolo', tipo: 'primario', acao: 'trabalhista.protocolar' }));
  const comAdvogada = !botoes.length && c.etapa === 'Pasta com a advogada'
    ? H`<p class="trab-aviso">A conferência desta pasta é ${c.advogado ? `de ${c.advogado}` : 'da advogada do caso'} (ou da coordenação técnica): ${c.aceiteEm ? 'o prazo de protocolo já está correndo.' : 'ela confere os documentos e inicia o prazo de protocolo, ou devolve ao comercial.'}</p>` : '';
  return H`${ui.cabecalho({ trilha: [origem, { rotulo: 'Pasta do cliente' }], titulo: `${c.cliente} · reclamação trabalhista`, sub: DX.juntar([c.numero, c.etapa], ' · '), chips })}
  ${botoes.length ? ui.fila(botoes) : comAdvogada}`;
}

function menuDaPasta(secao) {
  const abertos = (p.prazos || []).filter((x) => x.status === 'aberto' || x.status === 'com_supervisor');
  const conversa = p.conversa;
  const selo = {
    documentos: p.docs.resolvidos === p.docs.total ? { selo: p.docs.total } : { selo: `${p.docs.resolvidos}/${p.docs.total}`, seloTom: 'laranja' },
    prazos: abertos.length ? { selo: abertos.length, seloTom: abertos.some((x) => x.situacao === 'atrasado') ? 'vermelho' : 'laranja' } : {},
    qualificacao: conversa && conversa.estado === 'aguarda_humano' ? { selo: 'aguarda', seloTom: 'vermelho' } : conversa && conversa.estado === 'humano' ? { selo: conversa.minha ? 'com você' : 'com a equipe', seloTom: 'azul' } : {},
    acordo: p.acordo && p.acordo.parcelasLancadas && p.acordo.parcelasLancadas.some((x) => x.situacao === 'vencida') ? { selo: 'vencida', seloTom: 'vermelho' } : {},
  };
  const itens = SECOES.map((s) => Object.assign({ id: s.id, rotulo: s.rotulo, href: DX.rota('trabalhista', id(), s.id) }, selo[s.id] || {}));
  return ui.cartao({ classe: 'trab-menu', corpo: ui.abas(itens, secao, null, { vertical: true, rotulo: 'Seções da pasta' }) });
}

/* ───────────── Resumo ───────────── */

function fatosDoCaso() {
  const t = p.caso.trab;
  const [cargo, ...resto] = String(t.vinculo || '').split(' · ');
  const pedidos = t.pedidos || [];
  return ui.fatos([
    { rotulo: 'Vínculo', valor: cargo || '', sub: DX.juntarTexto([t.periodo, resto.join(' · ')], ' · ') },
    { rotulo: 'Pedidos apontados', valor: pedidos.slice(0, 2).join(' · '), sub: pedidos.slice(2).join(' · ') },
    { rotulo: 'Reclamada', valor: t.reclamada || '', sub: p.caso.tribunal },
  ]);
}

function cartaoResumo() {
  const t = p.caso.trab, vazio = !t.vinculo && !t.periodo && !t.reclamada && !(t.pedidos || []).length;
  const falta = vazio ? H`<p class="dx-mt dx-pq">A IA Fernanda preenche estes dados ao qualificar o lead. ${p.pode.editar ? H`<a href="${DX.rota('trabalhista', id(), 'qualificacao')}">Registrar a qualificação à mão</a>` : 'Peça ao comercial para registrar a qualificação.'}</p>` : '';
  return ui.cartao({ titulo: 'Resumo do caso', corpo: H`${fatosDoCaso()}${falta}` });
}

function gradeDeDocs() {
  return H`<ul class="trab-docs">${p.checklist.map((i) => {
    const n = i.arquivos.length;
    const marca = i.situacao === 'enviado' ? ui.icone('check') : i.situacao === 'nao_aplica' ? ui.icone('fechar') : ui.icone('alerta');
    const extra = i.situacao === 'nao_aplica' ? H` <small>(não se aplica)</small>` : i.situacao === 'pendente' ? H` <small>(pendente)</small>` : '';
    return H`<li class="${i.situacao}">${marca}<span>${i.nome}${n > 1 ? ` (${n})` : ''}${extra}</span></li>`;
  })}</ul>`;
}
const temArquivos = () => p.checklist.some((i) => i.arquivos.length);
const botaoZip = () => ui.botao({ rotulo: 'Baixar todos em PDF', acao: 'trabalhista.zip', desabilitado: !temArquivos(), titulo: temArquivos() ? 'Os PDFs do checklist juntos, num arquivo .zip' : 'Nenhum PDF anexado ainda' });

function cartaoDocsResumo() {
  const pendentes = p.docs.total - p.docs.resolvidos;
  return ui.cartao({
    titulo: 'Documentos', acoes: botaoZip(),
    sub: pendentes ? H`<span class="dx-cor t-laranja">${fmt.plural(pendentes, 'documento pendente', 'documentos pendentes')}</span>` : null,
    corpo: H`${gradeDeDocs()}${pendentes && p.pode.editar ? H`<p class="trab-mais"><a href="${DX.rota('trabalhista', id(), 'documentos')}">Anexar o que falta</a></p>` : ''}`,
  });
}

function linhasDoHistorico(itens) {
  return ui.linhaTempo(itens.map((h) => ({ quando: h.quando, texto: DX.juntar([h.titulo, h.texto], ' · ') })),
    { vazio: 'O histórico conta o caminho do lead até o protocolo: chegada do anúncio, qualificação, contrato, reunião, documentos e envio à advogada.' });
}

function cartaoHistResumo() {
  const todos = p.historico, itens = todos.slice(-MAX_HIST_RESUMO);
  const mais = todos.length > itens.length ? H`<p class="trab-mais"><a href="${DX.rota('trabalhista', id(), 'historico')}">Ver os ${todos.length} registros do histórico</a></p>` : '';
  return ui.cartao({ titulo: 'Histórico do lead ao protocolo', corpo: H`<div class="trab-hist">${linhasDoHistorico(itens)}</div>${mais}` });
}

// Qualificação · IA Fernanda (coluna da direita do Resumo, como na página 19).
function cartaoConversa({ completa } = {}) {
  const cv = p.conversa;
  if (!cv) {
    // Quem não acompanha o caso (o comercial de outro caso, sem prazo nem follow-up nele) não recebe a conversa do servidor:
    // a tela não diz que ela não existe, diz quem a vê.
    const eu = DX.eu || {}, acompanha = ['diretor', 'coord_adm', 'coord_tecnico'].includes(eu.perfil) || [p.caso.advogadoId, p.caso.comercialId].includes(String(eu.id));
    const corpo = !acompanha
      ? ui.vazio('A conversa da IA Fernanda com o cliente aparece para a advogada e o comercial do caso, para quem tem prazo ou follow-up nele e para a coordenação.', { icone: 'conversa' })
      : DX.conexao('whatsapp')
      ? ui.vazio('A IA Fernanda ainda não conversou com este cliente. A conversa aparece aqui quando ela fizer a qualificação pelo WhatsApp.', { icone: 'conversa' })
      : ui.naoConectado('whatsapp', 'A IA Fernanda qualifica os leads pelo WhatsApp do escritório quando a integração estiver ligada; até lá não há conversa para mostrar. Enquanto isso, o comercial pergunta ao cliente pelo WhatsApp do escritório e registra vínculo, período, pedidos e reclamada à mão.');
    const acoes = !completa && p.pode.editar ? H`<div class="trab-ia-pe">${ui.botao({ rotulo: 'Registrar a qualificação à mão', largo: true, href: DX.rota('trabalhista', id(), 'qualificacao') })}</div>` : H`<div class="trab-ia-pe"></div>`;
    return ui.cartao({ classe: 'trab-ia', titulo: 'Qualificação · IA Fernanda', corpo: H`${corpo}${acoes}` });
  }
  const botoes = [];
  if (cv.pode.assumir) botoes.push(ui.botao({ rotulo: 'Assumir conversa', largo: true, acao: 'trabalhista.assumir', dados: { conversa: cv.id } }));
  else if (cv.estado !== 'humano' || !cv.minha) botoes.push(ui.botao({ rotulo: 'Assumir conversa', largo: true, desabilitado: true, titulo: cv.motivo }));
  if (cv.pode.devolver) botoes.push(ui.botao({ rotulo: 'Devolver à IA', largo: true, acao: 'trabalhista.devolverIa', dados: { conversa: cv.id } }));
  let estado = '';
  if (cv.estado === 'aguarda_humano') estado = H`<p class="dx-cor t-vermelho"><b>Cliente pediu atendimento${cv.aguardaDesde ? ` · aguardando ${fmt.ha(cv.aguardaDesde)}` : ''}</b></p>`;
  else if (cv.estado === 'humano') estado = H`<p>${cv.minha ? 'Com você' : `Com ${cv.assumidaPorNome || 'a equipe'}`}${cv.assumidaEm ? ` desde ${fmt.dataHora(cv.assumidaEm)}` : ''} · a IA está em pausa.</p>`;
  const resposta = completa && cv.pode.responder
    ? H`<form data-f="trabalhista.responder" class="dx-pilha">${ui.campo({ rotulo: 'Responder ao cliente', nome: 'texto', tipo: 'area', obrigatorio: true, max: 4000, linhas: 3 })}${ui.nota(SEM_WHATSAPP, 'laranja')}${ui.fila([ui.botao({ rotulo: 'Registrar resposta', tipo: 'primario', enviar: true })], { fim: true })}</form>` : '';
  return ui.cartao({
    classe: 'trab-ia', titulo: 'Qualificação · IA Fernanda',
    corpo: H`${ui.conversa(cv.mensagens, { rotulo: `Conversa da IA Fernanda com ${cv.cliente || p.caso.cliente}` })}
    <div class="trab-ia-pe">${estado}${botoes}${!cv.pode.assumir && cv.motivo && !cv.minha ? H`<p>${cv.motivo}</p>` : ''}${resposta}<p>A IA não avalia chances de ganho nem promete valores.</p></div>`,
  });
}

function secaoResumo() {
  return { centro: [cartaoResumo(), cartaoDocsResumo(), cartaoHistResumo()], lado: cartaoConversa() };
}

/* ───────────── Qualificação ───────────── */

function cartaoDadosQualificacao() {
  const c = p.caso, t = c.trab;
  const leitura = ui.fatos([
    { rotulo: 'Tipos de pedido', valor: (t.pedidos || []).join(' · ') },
    { rotulo: 'Vínculo e cargo', valor: t.vinculo },
    { rotulo: 'Período trabalhado', valor: t.periodo },
    { rotulo: 'Reclamada', valor: t.reclamada },
  ]);
  const origem = ui.lista([
    { rotulo: 'Origem', valor: origemDoCaso(c) },
    { rotulo: 'Lead chegou em', valor: fmt.dataHora(c.criadoEm) },
    { rotulo: 'Telefone', valor: c.telefone ? fmt.telefone(c.telefone) : '—' },
  ], { linhas: true });
  const resumo = c.resumo ? H`<p class="trab-resumo-txt">${c.resumo}</p>` : '';
  if (!p.pode.editar) {
    return ui.cartao({ titulo: 'Dados da qualificação', sub: c.etapaTipo === 'A' ? 'Seu perfil só consulta estes dados.' : 'Caso encerrado: os dados ficam como estavam.', corpo: ui.pilha([leitura, resumo, origem]) });
  }
  const form = H`<form data-f="trabalhista.qualificacao" class="dx-pilha">
    ${ui.campos([
      { rotulo: 'Tipos de pedido', nome: 'pedidos', tipo: 'varios', opcoes: p.opcoes.pedidos, valor: t.pedidos, largo: true },
      { rotulo: 'Vínculo e cargo', nome: 'vinculo', valor: t.vinculo, max: 160, dica: 'Ex.: cargo · CTPS assinada' },
      { rotulo: 'Período trabalhado', nome: 'periodo', valor: t.periodo, max: 60, dica: 'Ex.: 03/2023 a 10/2026' },
      { rotulo: 'Reclamada', nome: 'reclamada', valor: t.reclamada, max: 160, largo: true },
    ], { colunas: 2 })}
    ${ui.fila([ui.botao({ rotulo: 'Salvar a qualificação', tipo: 'primario', enviar: true })], { fim: true })}</form>`;
  return ui.cartao({ titulo: 'Dados da qualificação', sub: 'O que a IA Fernanda registrou. Corrija ou complete à mão: cada mudança fica no histórico.', corpo: ui.pilha([resumo, form, origem]) });
}

function secaoQualificacao() {
  const cv = p.conversa;
  const nc = DX.conexao('whatsapp') ? '' : ui.naoConectado('whatsapp', !cv
    ? 'Para a IA Fernanda qualificar os leads faltam o número de WhatsApp Business do escritório, o provedor da API do WhatsApp e a ligação dele com o CRM. Até lá, registre a qualificação à mão aqui embaixo.'
    : DX.eu && DX.eu.demo
      ? 'A conversa abaixo é um dado de exemplo: mostra como a qualificação fica quando a IA Fernanda estiver ligada ao WhatsApp do escritório. Sem a integração, nenhuma mensagem sai sozinha.'
      : 'Sem a integração, a IA Fernanda não manda nem recebe mensagens: o que aparece abaixo foi registrado no CRM, e a resposta da equipe precisa ser enviada também pelo WhatsApp do escritório.');
  return { centro: [nc, cartaoConversa({ completa: true }), cartaoDadosQualificacao()].filter(Boolean) };
}

/* ───────────── Contrato e reunião ───────────── */

function itemDoChecklist(chave) { return p.checklist.find((i) => i.item === chave); }

function arquivosDoItem(i, { anexar } = {}) {
  const arqs = i.arquivos.length
    ? H`<div class="trab-arqs">${i.arquivos.map((a) => {
      const baixar = ui.botao({ rotulo: DX.juntar([a.nome, a.tamanho ? fmt.tamanho(a.tamanho) : ''], ' · '), icone: 'baixar', pequeno: true, tipo: 'texto', acao: 'trabalhista.baixar', dados: { item: i.item, n: a.n }, titulo: `Baixar ${a.nome}` });
      if (!i.multiplo || !p.pode.editar) return baixar;
      return H`<span class="trab-arq">${baixar}${ui.botao({ icone: 'lixeira', pequeno: true, tipo: 'texto', acao: 'trabalhista.remover', dados: { item: i.item, n: a.n }, titulo: `Remover este arquivo: ${a.nome}` })}</span>`;
    })}</div>`
    : i.situacao === 'nao_aplica' ? H`<p class="dx-mt dx-pq">Não se aplica: ${i.justificativa}</p>` : H`<p class="dx-mt dx-pq">Nenhum PDF anexado.</p>`;
  const botao = anexar && p.pode.editar ? ui.botao({ rotulo: anexar, icone: 'anexo', pequeno: true, acao: 'trabalhista.anexar', dados: { item: i.item } }) : '';
  return H`${arqs}${botao ? H`<div>${botao}</div>` : ''}`;
}

function secaoContrato() {
  const c = p.caso, t = c.trab, i = itemDoChecklist('contrato_honorarios');
  const fatos = ui.fatos([
    { rotulo: 'Enviado ao cliente', valor: t.contratoEnviadoEm ? fmt.dataHora(t.contratoEnviadoEm) : 'Ainda não' },
    { rotulo: 'Assinado', valor: t.contratoAssinadoEm ? fmt.dataHora(t.contratoAssinadoEm) : 'Ainda não', sub: t.contratoAssinadoEm ? 'assinatura digital' : '' },
    { rotulo: 'Comercial responsável', valor: c.comercial },
  ]);
  const nota = !t.contratoAssinadoEm
    ? ui.nota(H`O comercial envia o contrato e registra a assinatura no <a href="${DX.rota('funil')}">Funil trabalhista</a>. Quando o cliente assinar, anexe aqui o PDF assinado.`, 'azul') : '';
  return {
    centro: [
      ui.cartao({ titulo: 'Contrato de honorários', sub: 'Datas de envio e de assinatura', corpo: ui.pilha([fatos, nota].filter(Boolean)) }),
      ui.cartao({ titulo: 'Contrato assinado (PDF)', sub: 'Fica no checklist, em "Documentos do cliente".', corpo: arquivosDoItem(i, { anexar: i.arquivos.length ? 'Trocar o PDF' : 'Anexar contrato assinado (PDF)' }) }),
    ],
  };
}

function secaoReuniao() {
  const c = p.caso, t = c.trab, i = itemDoChecklist('ata_reuniao');
  const passou = t.reuniaoEm && t.reuniaoEm < new Date().toISOString();
  const fatos = ui.fatos([
    { rotulo: 'Reunião com o cliente', valor: t.reuniaoEm ? fmt.dataHora(t.reuniaoEm) : 'Não marcada', sub: t.reuniaoEm ? (passou ? 'já aconteceu' : fmt.relativo(t.reuniaoEm)) : '' },
    { rotulo: 'Comercial', valor: c.comercial },
    { rotulo: tituloAdv(c.advogado), valor: c.advogado },
  ]);
  const acoes = p.pode.editar ? ui.botao({ rotulo: t.reuniaoEm ? 'Remarcar' : 'Marcar reunião', icone: 'calendario', pequeno: true, acao: 'trabalhista.reuniao' }) : null;
  const agenda = DX.conexao('agenda') ? '' : ui.naoConectado('agenda', 'A reunião fica registrada aqui e no histórico do caso, mas o convite não vai para a agenda de ninguém: combine o horário com o cliente e a equipe pelo WhatsApp do escritório.');
  return {
    centro: [
      ui.cartao({ titulo: 'Reunião', acoes, corpo: ui.pilha([fatos, agenda].filter(Boolean)) }),
      ui.cartao({ titulo: 'Ata da reunião', sub: 'Fica no checklist, em "Documentos do cliente".', corpo: arquivosDoItem(i, { anexar: i.arquivos.length ? 'Trocar a ata' : 'Anexar a ata (PDF)' }) }),
    ],
  };
}

/* ───────────── Documentos ───────────── */

function acoesDoItem(i) {
  if (!p.pode.editar) return '';
  const b = [ui.botao({ rotulo: i.situacao === 'enviado' ? (i.multiplo ? 'Anexar mais' : 'Trocar PDF') : 'Anexar PDF', icone: 'anexo', pequeno: true, acao: 'trabalhista.anexar', dados: { item: i.item } })];
  if (i.situacao === 'nao_aplica') b.push(ui.botao({ rotulo: 'Desfazer', pequeno: true, tipo: 'texto', acao: 'trabalhista.pendente', dados: { item: i.item } }));
  else b.push(ui.botao({ rotulo: 'Não se aplica', pequeno: true, tipo: 'texto', acao: 'trabalhista.naoAplica', dados: { item: i.item } }));
  return H`<div class="trab-acoes-doc">${b}</div>`;
}

function cartaoChecklist() {
  const tabela = ui.tabela({
    colunas: [
      { rotulo: 'Nº', chave: 'n', largura: 44 },
      { rotulo: 'Documento', largura: 190, celula: (i) => H`<b>${i.nome}</b>`, sub: (i) => (i.multiplo ? 'pode ter vários arquivos' : '') },
      { rotulo: 'Situação', celula: (i) => ui.chip(SITUACAO_DOC[i.situacao][0], SITUACAO_DOC[i.situacao][1]) },
      { rotulo: 'Arquivos', celula: (i) => {
        const arqs = i.arquivos.length ? arquivosDoItem(i) : i.situacao === 'nao_aplica' ? H`<span class="dx-mt dx-pq">${i.justificativa}</span>` : H`<span class="dx-mt dx-pq">Nenhum PDF anexado.</span>`;
        return H`${arqs}${acoesDoItem(i)}`;
      } },
    ],
    linhas: p.checklist, altura: false,
  });
  return ui.cartao({
    titulo: 'Checklist trabalhista', acoes: botaoZip(),
    sub: `${p.docs.total} itens · ${fmt.plural(p.docs.resolvidos, 'resolvido')}. PDF de até 10 MB; os arquivos vão para "Documentos do cliente", na pasta do caso.`,
    corpo: tabela,
  });
}

function cartaoOutrosArquivos() {
  const grupos = p.outrosArquivos || [];
  const corpo = grupos.length
    ? grupos.map((g) => H`<div class="trab-drive"><h3>${g.categoria} (${g.arquivos.length})</h3><div class="trab-arqs">${g.arquivos.map((a) => ui.botao({ rotulo: DX.juntar([a.nome, a.tamanho ? fmt.tamanho(a.tamanho) : ''], ' · '), icone: 'baixar', pequeno: true, tipo: 'texto', acao: 'trabalhista.arquivo', dados: { arquivo: a.id } }))}</div></div>`)
    : ui.vazio('Protocolos, peças do escritório e decisões do processo aparecem aqui quando forem guardados na pasta do caso.', { icone: 'pasta' });
  return ui.cartao({ titulo: 'Outros arquivos da pasta', sub: 'Na pasta do caso no Drive, fora do checklist.', corpo });
}

function secaoDocumentos() {
  return { centro: [cartaoChecklist(), cartaoOutrosArquivos()] };
}

/* ───────────── Prazos ───────────── */

function secaoPrazos() {
  if (!p.prazos) return { centro: [ui.cartao({ titulo: 'Prazos do caso', corpo: ui.vazio('Seu perfil não acompanha prazos.') })] };
  const acoes = p.pode.novoPrazo ? ui.botao({ rotulo: 'Novo prazo', icone: 'mais', pequeno: true, acao: 'trabalhista.novoPrazo' }) : null;
  const tabela = ui.tabela({
    colunas: [
      { rotulo: 'Prazo', celula: (x) => H`<b>${x.tipo}</b>`, sub: (x) => DX.juntar([x.nivel, x.auto ? 'criado automaticamente' : ''], ' · ') },
      { rotulo: 'Prioridade', celula: (x) => ui.prioridade(x.prioridade) },
      { rotulo: tituloAdv(p.caso.advogado), chave: 'advogado' },
      { rotulo: 'Data interna', celula: (x) => fmt.data(x.dataInterna) },
      { rotulo: 'Prazo fatal', celula: (x) => (x.dataFatal ? fmt.data(x.dataFatal) : '') },
      { rotulo: 'Situação', celula: (x) => { const s = SITUACAO_PRAZO[x.situacao] || [x.situacao, 'cinza']; return ui.chip(s[0], s[1]); } },
    ],
    linhas: p.prazos, altura: false,
    vazio: p.caso.aceiteEm ? 'Nenhum prazo aberto neste caso.' : 'Nenhum prazo ainda. O prazo da petição inicial nasce quando a advogada confere a pasta ("Conferir e iniciar prazo de protocolo").',
    linha: (x) => ({ acao: 'trabalhista.prazo', dados: { id: x.id } }),
  });
  return { centro: [ui.cartao({ titulo: 'Prazos do caso', sub: 'Funil trabalhista · clique para abrir o prazo.', acoes, corpo: tabela })] };
}

/* ───────────── Processo e fase ───────────── */

function secaoProcesso() {
  const c = p.caso;
  const fatos = ui.fatos([
    { rotulo: 'Processo', valor: c.processo || 'Ainda não protocolado', sub: c.protocoladoEm ? `protocolado em ${fmt.dataHora(c.protocoladoEm)}` : '' },
    { rotulo: 'Vara e tribunal', valor: c.tribunal },
    { rotulo: 'Fase', valor: c.fase, sub: c.faseEm ? `desde ${fmt.data(c.faseEm)}` : '' },
    { rotulo: c.protocoladoEm ? 'Última movimentação' : 'Limite de protocolo', valor: c.protocoladoEm ? fmt.data(c.ultimaMovimentacao) : c.limiteProtocolo ? fmt.data(c.limiteProtocolo) : 'Pasta ainda não conferida' },
  ]);
  const botoes = [];
  if (pode('protocolar')) botoes.push(ui.botao({ rotulo: 'Registrar protocolo', tipo: 'primario', acao: 'trabalhista.protocolar' }));
  if (pode('movimentar')) botoes.push(ui.botao({ rotulo: 'Movimentar a fase', acao: 'trabalhista.movimentar' }));
  if (pode('encerrar')) botoes.push(ui.botao({ rotulo: 'Encerrar o caso', tipo: 'perigo', acao: 'trabalhista.encerrar' }));
  const fim = c.etapaTipo !== 'A' && c.resultado
    ? ui.nota(H`<b>${c.etapa}</b> · ${c.resultado}${c.motivoEncerramento ? H` — ${c.motivoEncerramento}` : ''}`, c.etapaTipo === 'G' ? 'verde' : 'cinza') : '';
  const semBotao = !botoes.length && c.etapaTipo === 'A'
    ? H`<p class="dx-mt dx-pq">${c.etapa === 'Pasta com a advogada' || c.etapa === 'Protocolada · processo ativo' ? 'O protocolo, as movimentações e o encerramento são registrados pela advogada do caso ou pela coordenação técnica.' : 'O processo começa quando a pasta chega à advogada e ela registra o protocolo.'}</p>` : '';
  const atual = p.opcoes.fases.indexOf(c.fase);
  const fases = ui.linhaTempo(p.opcoes.fases.map((f, k) => ({ titulo: f, tom: k === atual ? 'azul' : null, texto: k === atual ? 'fase atual' : '' })), { modo: 'pontos' });
  return {
    centro: [
      ui.cartao({ titulo: 'Processo e fase', corpo: ui.pilha([fatos, fim, semBotao, botoes.length ? ui.fila(botoes) : ''].filter(Boolean)) }),
      ui.cartao({ titulo: 'Fases do processo trabalhista', sub: 'A fase fica no Bitrix24 e muda com "Movimentar a fase".', corpo: fases }),
    ],
  };
}

/* ───────────── Acordo e repasses ───────────── */

function secaoAcordo() {
  const a = p.acordo;
  if (!a) return { centro: [ui.cartao({ titulo: 'Acordo e repasses', corpo: ui.vazio('Seu perfil não acompanha os acordos deste caso.') })] };
  const atalho = p.pode.acordos ? ui.botao({ rotulo: 'Abrir em Acordos e repasses', icone: 'externo', pequeno: true, href: DX.rota('acordos', { caso: id() }) }) : null;
  const resumo = a.valor > 0
    ? ui.fatos([
      { rotulo: 'Valor do acordo', valor: fmt.dinheiro(a.valor) },
      { rotulo: 'Parcelas', valor: a.parcelas ? `${a.parcelas}x` : '', sub: a.parcelas ? `de ${fmt.dinheiro(a.valor / a.parcelas)}` : '' },
      { rotulo: 'Honorários do escritório', valor: a.perc ? fmt.pct(a.perc) : '', sub: a.perc ? fmt.dinheiro(a.valor * a.perc / 100) : '' },
    ])
    : ui.vazio('Nenhum acordo registrado neste caso. Quando houver acordo, o valor, as parcelas e o percentual de honorários aparecem aqui, e as parcelas são lançadas em Acordos e repasses.', { icone: 'dinheiro' });
  const parcelas = ui.tabela({
    colunas: [
      { rotulo: 'Parcela', celula: (x) => H`<b>${x.parcela || '—'}</b>` },
      { rotulo: 'Vencimento', celula: (x) => fmt.data(x.vencimento) },
      { rotulo: 'Valor', alinhar: 'direita', celula: (x) => fmt.dinheiro(x.valor), sub: (x) => (x.honorarios ? `honorários ${fmt.dinheiro(x.honorarios)}` : '') },
      { rotulo: 'Situação', celula: (x) => { const s = SITUACAO_PARCELA[x.situacao] || [x.etapa, 'cinza']; return ui.chip(s[0], s[1]); } },
      { rotulo: 'Pago em', celula: (x) => (x.pagoEm ? fmt.data(x.pagoEm) : '') },
      { rotulo: 'Repasse ao cliente', alinhar: 'direita', celula: (x) => (x.repasseEm ? fmt.dinheiro(x.repasseValor) : ''), sub: (x) => (x.repasseEm ? `em ${fmt.data(x.repasseEm)}` : '') },
    ],
    linhas: a.parcelasLancadas || [], altura: false,
    vazio: 'Nenhuma parcela lançada para este caso. As parcelas do acordo são lançadas e recebidas em Acordos e repasses.',
  });
  return {
    centro: [
      ui.cartao({ titulo: 'Resumo do acordo', acoes: atalho, corpo: resumo }),
      ui.cartao({ titulo: 'Parcelas e repasses', sub: 'Só leitura aqui: recebimento e repasse ficam em Acordos e repasses.', corpo: parcelas }),
    ],
  };
}

/* ───────────── Jurisprudências e histórico ───────────── */

function secaoJurisprudencias() {
  const temas = (p.caso.trab.pedidos || []).join(', ');
  const corpo = p.pode.acervo
    ? ui.pilha([
      H`<p class="trab-aviso">As jurisprudências do escritório ficam no acervo, organizadas por tema, em PDF.${temas ? ` Para este caso, procure pelos temas dos pedidos: ${temas}.` : ''}</p>`,
      ui.fila([ui.botao({ rotulo: 'Abrir o acervo de jurisprudências', icone: 'balanca', tipo: 'primario', href: DX.rota('acervo', 'jurisprudencias') }), ui.botao({ rotulo: 'Modelos de peça', icone: 'documento', href: DX.rota('acervo', 'modelos') })]),
    ])
    : ui.vazio('Seu perfil não tem acesso ao acervo de jurisprudências e modelos: ele é da advogada e da coordenação técnica.', { icone: 'balanca' });
  return { centro: [ui.cartao({ titulo: 'Jurisprudências', corpo })] };
}

function cartaoHistorico() {
  const f = FILTROS_HIST.find((x) => x.id === filtroHist) || FILTROS_HIST[0];
  const itens = p.historico.filter((h) => !f.tipos || f.tipos.includes(h.tipo));
  const pilulas = ui.pilulas(FILTROS_HIST.map((x) => ({ id: x.id, rotulo: x.rotulo })), f.id, 'trabalhista.hist', { rotulo: 'Filtrar o histórico' });
  return ui.cartao({
    titulo: 'Histórico do lead ao protocolo', acoes: pilulas,
    corpo: H`${ui.linhaTempo(itens.map((h) => ({ quando: h.quando, titulo: h.titulo, texto: h.texto, quem: h.quem })), { vazio: f.tipos ? 'Nenhum registro deste tipo.' : 'Nenhum registro ainda.' })}`,
    rodape: H`<span class="dx-mt dx-pq">Cada registro guarda quem fez, quando e o que mudou. Nenhum registro pode ser apagado.</span>`,
  });
}

function secaoHistorico() {
  return { centro: [H`<div id="trab-hist">${cartaoHistorico()}</div>`] };
}

const SECAO = {
  resumo: secaoResumo, qualificacao: secaoQualificacao, contrato: secaoContrato, reuniao: secaoReuniao, documentos: secaoDocumentos,
  prazos: secaoPrazos, processo: secaoProcesso, acordo: secaoAcordo, jurisprudencias: secaoJurisprudencias, historico: secaoHistorico,
};

function telaPasta(secao) {
  const s = SECAO[secao]();
  return H`${cabecalhoDaPasta()}
  <div class="${s.lado ? 'trab-corpo tres' : 'trab-corpo'}">${menuDaPasta(secao)}<div class="dx-pilha">${s.centro}</div>${s.lado ? H`<aside class="dx-pilha trab-lado">${s.lado}</aside>` : ''}</div>`;
}

function naoEncontrada() {
  return H`${ui.cabecalho({ trilha: [{ rotulo: 'Pasta trabalhista', href: DX.rota('trabalhista') }, { rotulo: 'Pasta do cliente' }], titulo: 'Pasta não encontrada' })}
  ${ui.cartao({ corpo: ui.vazio(DX.nivel('leads') === 'proprios'
    ? 'Esta pasta não existe ou não está com você: ela pode estar com outra advogada ou ter voltado ao comercial.'
    : 'Esta pasta não existe no funil trabalhista. Confira o endereço ou procure o cliente na lista.', { titulo: 'Nada por aqui', icone: 'pasta', acoes: ui.botao({ rotulo: 'Ver os casos trabalhistas', href: DX.rota('trabalhista') }) }) })}`;
}

DX.tela('trabalhista', {
  titulo: 'Pasta trabalhista',
  menu: 'trabalhista',
  abrir: async ({ args, q }) => {
    if (!args.length || args[0] === '') {
      p = null;
      return telaLista(await DX.api(DX.url('/api/trabalhista/lista', { etapa: q.etapa, busca: q.busca })));
    }
    const casoId = args[0];
    if (!/^[1-9]\d{0,14}$/.test(String(casoId))) return naoEncontrada();
    const secao = VALIDAS.includes(args[1]) ? args[1] : 'resumo';
    try {
      p = await DX.api(DX.url('/api/trabalhista/pasta', { id: casoId }));
    } catch (e) {
      if (e && e.status === 404) { p = null; return naoEncontrada(); }
      throw e;
    }
    DX.titulo(`${p.caso.cliente} · pasta trabalhista`);
    return telaPasta(secao);
  },
});

/* ───────────── ações ───────────── */

const transicao = (acao, dados) => DX.api('/api/trabalhista/acao', { id: id(), acao, dados });

DX.acao('trabalhista.devolver', async () => {
  let r = null;
  const ok = await DX.perguntar('Devolver ao comercial', [
    { nome: 'motivo', rotulo: 'O que falta ou precisa ser corrigido', tipo: 'area', obrigatorio: true, min: 10, max: 1000, linhas: 4 },
  ], { botao: 'Devolver ao comercial', texto: `A pasta de ${p.caso.cliente} volta para "Documentos pendentes" e o motivo fica no histórico do caso, para o comercial resolver com o cliente.`, enviar: async (v) => { r = await transicao('devolver-comercial', { motivo: v.motivo }); } });
  if (ok) await avisar(r, 'Pasta devolvida ao comercial.');
});

DX.acao('trabalhista.conferir', async () => {
  const dias = p.parametros.diasProtocoloTrab, advogado = p.caso.advogado || 'a advogada do caso';
  let r = null;
  if (dias !== null) {
    const ok = await DX.confirmar(`Conferir a pasta e iniciar o prazo de protocolo? O limite fica em ${fmt.data(p.parametros.limiteCalculado)} (${fmt.plural(dias, 'dia útil', 'dias úteis')}, definido em Parâmetros) e nasce o prazo "Petição inicial" para ${advogado}.`, { titulo: 'Conferir e iniciar prazo de protocolo', botao: 'Conferir e iniciar' });
    if (!ok) return;
    r = await transicao('conferir-iniciar', {});
  } else {
    const ok = await DX.perguntar('Conferir e iniciar prazo de protocolo', [
      { nome: 'limite', rotulo: 'Data limite do protocolo', tipo: 'data', obrigatorio: true, min: hojeBr(), ajuda: 'O prazo de protocolo do trabalhista ([DIAS] dias úteis) ainda não foi definido em Parâmetros: informe a data limite deste caso.' },
    ], { botao: 'Conferir e iniciar', texto: `Confirma que os documentos estão completos? Nasce o prazo "Petição inicial" para ${advogado}, com a data limite que você informar.`, enviar: async (v) => { r = await transicao('conferir-iniciar', { limite: v.limite }); } });
    if (!ok) return;
  }
  await avisar(r, 'Pasta conferida: o prazo de protocolo começou a correr.');
});

DX.acao('trabalhista.protocolar', async () => {
  let r = null;
  const ok = await DX.perguntar('Registrar protocolo', [
    { nome: 'processo', rotulo: 'Número do processo (CNJ)', obrigatorio: true, max: 30, ajuda: '20 dígitos, com ou sem pontuação: 0000000-00.0000.5.04.0000' },
    { nome: 'tribunal', rotulo: 'Vara e tribunal', obrigatorio: true, min: 2, max: 160, valor: p.caso.tribunal },
  ], { botao: 'Registrar protocolo', texto: 'O caso passa a "Protocolada · processo ativo", na fase "Distribuído".', enviar: async (v) => { r = await transicao('protocolar', v); } });
  if (ok) await avisar(r, 'Protocolo registrado.');
});

DX.acao('trabalhista.movimentar', async () => {
  let r = null;
  const ok = await DX.perguntar('Movimentar a fase', [
    { nome: 'fase', rotulo: 'Nova fase', tipo: 'selecao', obrigatorio: true, opcoes: p.opcoes.fases, valor: p.caso.fase },
    { nome: 'detalhe', rotulo: 'O que aconteceu (vai para o histórico)', tipo: 'area', max: 500, linhas: 3 },
  ], { botao: 'Movimentar', enviar: async (v) => { r = await transicao('movimentar', v); } });
  if (ok) await avisar(r, 'Fase do processo atualizada.');
});

DX.acao('trabalhista.encerrar', async () => {
  let r = null;
  const todos = p.opcoes.resultados.true.concat(p.opcoes.resultados.false);
  const ok = await DX.perguntar('Encerrar o caso', [
    { nome: 'resultado', rotulo: 'Resultado', tipo: 'escolha', obrigatorio: true, opcoes: todos, ajuda: 'Para encerrar com "Acordo", registre antes o acordo em Acordos e repasses.' },
    { nome: 'motivo', rotulo: 'Motivo do encerramento', tipo: 'area', obrigatorio: true, min: 10, max: 500, linhas: 3 },
  ], { botao: 'Encerrar o caso', perigo: true, texto: 'Com êxito ou acordo, o caso vai para "Encerrada com êxito ou acordo"; sem êxito, para "Encerrada sem êxito".',
    enviar: async (v) => { r = await transicao('encerrar', { exito: p.opcoes.resultados.true.includes(v.resultado), resultado: v.resultado, motivo: v.motivo }); } });
  if (ok) await avisar(r, 'Caso encerrado.');
});

DX.form('trabalhista.qualificacao', async (c) => {
  const r = await DX.api('/api/trabalhista/qualificacao', { id: id(), pedidos: c.pedidos || [], vinculo: c.vinculo, periodo: c.periodo, reclamada: c.reclamada });
  await avisar(r, r.mudou ? 'Qualificação salva.' : 'Nada mudou na qualificação.');
});

DX.acao('trabalhista.reuniao', async () => {
  let r = null;
  const atual = p.caso.trab.reuniaoEm ? new Date(Date.parse(p.caso.trab.reuniaoEm) - 3 * 3600000).toISOString().slice(0, 16) : '';
  const ok = await DX.perguntar(p.caso.trab.reuniaoEm ? 'Remarcar a reunião' : 'Marcar a reunião', [
    { nome: 'quando', rotulo: 'Dia e hora (Brasília)', tipo: 'datahora', obrigatorio: true, valor: atual },
  ], { botao: 'Salvar', enviar: async (v) => { r = await DX.api('/api/trabalhista/reuniao', { id: id(), quando: v.quando }); } });
  if (ok) await avisar(r, r.mudou === false ? 'A reunião já estava marcada para esse dia e hora.' : 'Reunião registrada.');
});

DX.acao('trabalhista.anexar', async ({ item }) => {
  const a = await DX.arquivo({ aceitar: '.pdf', maxMB: 10 });
  if (!a) return;
  const r = await DX.api('/api/trabalhista/doc-enviar', { id: id(), item, arquivo: { nome: a.nome, base64: a.base64 } });
  await avisar(r, `${a.nome} anexado.`);
});

DX.acao('trabalhista.remover', async ({ item, n }) => {
  const i = itemDoChecklist(item), a = i && i.arquivos.find((x) => String(x.n) === String(n));
  if (!a) return;
  const ultimo = i.arquivos.length === 1 ? ` É o único arquivo do item: "${i.nome}" volta a pendente.` : '';
  if (!(await DX.confirmar(`Remover "${a.nome}" do checklist? O arquivo continua na pasta do caso no Drive.${ultimo}`, { titulo: 'Remover este arquivo', botao: 'Remover', perigo: true }))) return;
  const r = await DX.api('/api/trabalhista/doc-remover', { id: id(), item, n: a.n, nome: a.nome, total: i.arquivos.length });
  await avisar(r, `${a.nome} saiu do checklist.`);
});

DX.acao('trabalhista.naoAplica', async ({ item }) => {
  const i = itemDoChecklist(item);
  let r = null;
  const ok = await DX.perguntar('Não se aplica', [
    { nome: 'justificativa', rotulo: `Por que "${i.nome}" não se aplica a este caso?`, tipo: 'area', obrigatorio: true, min: 10, max: 500, linhas: 3 },
  ], { botao: 'Marcar como não se aplica', texto: i.arquivos.length ? 'Os PDFs que o item tem saem do checklist, mas continuam na pasta do caso no Drive.' : '', enviar: async (v) => { r = await DX.api('/api/trabalhista/doc-situacao', { id: id(), item, situacao: 'nao_aplica', justificativa: v.justificativa }); } });
  if (ok) await avisar(r, 'Documento marcado como "não se aplica".');
});

DX.acao('trabalhista.pendente', async ({ item }) => {
  const i = itemDoChecklist(item);
  if (!(await DX.confirmar(`"${i.nome}" volta a ser pendente no checklist?`, { botao: 'Voltar a pendente' }))) return;
  const r = await DX.api('/api/trabalhista/doc-situacao', { id: id(), item, situacao: 'pendente' });
  await avisar(r, 'Documento de volta a pendente.');
});

DX.acao('trabalhista.baixar', ({ item, n }) => DX.baixar(DX.url('/api/trabalhista/doc', { id: id(), item, n })));
DX.acao('trabalhista.zip', () => DX.baixar(DX.url('/api/trabalhista/docs-zip', { id: id() })));
DX.acao('trabalhista.arquivo', ({ arquivo }) => DX.baixar(DX.url('/api/trabalhista/arquivo', { id: id(), arquivo })));
DX.acao('trabalhista.prazo', ({ id: prazo }) => DX.ir(DX.rota('prazo', prazo)));

DX.acao('trabalhista.novoPrazo', async () => {
  let r = null;
  const campos = [
    { nome: 'tipo', rotulo: 'Tipo do prazo', tipo: 'selecao', obrigatorio: true, opcoes: p.opcoes.tipos, valor: 'Petição inicial' },
    { nome: 'dataInterna', rotulo: 'Data interna', tipo: 'data', obrigatorio: true, min: hojeBr() },
    { nome: 'dataFatal', rotulo: 'Prazo fatal (se houver)', tipo: 'data', min: hojeBr() },
    { nome: 'prioridade', rotulo: 'Prioridade', tipo: 'escolha', opcoes: ['P1', 'P2', 'P3'], valor: 'P2' },
  ];
  if (p.pode.escolherAdvogado) campos.push({ nome: 'advogadoId', rotulo: 'Advogado(a)', tipo: 'selecao', obrigatorio: true, opcoes: p.opcoes.advogados.map((a) => ({ valor: a.id, rotulo: a.nome })), valor: p.caso.advogadoId });
  const ok = await DX.perguntar('Novo prazo', campos, { botao: 'Criar prazo', texto: `Prazo do caso ${p.caso.numero} (funil trabalhista). Ele aparece em "Meus prazos" de quem for o responsável.`,
    enviar: async (v) => { r = await DX.api('/api/trabalhista/prazo-novo', { id: id(), ...v }); } });
  if (ok) await avisar(r, 'Prazo criado.');
});

DX.acao('trabalhista.assumir', async ({ conversa }) => {
  const r = await DX.api('/api/trabalhista/ia-assumir', { id: id(), conversa });
  await avisar(r, 'Você assumiu a conversa: a IA Fernanda fica em pausa.');
});
DX.acao('trabalhista.devolverIa', async ({ conversa }) => {
  const r = await DX.api('/api/trabalhista/ia-devolver', { id: id(), conversa });
  await avisar(r, 'Conversa devolvida à IA Fernanda.');
});
DX.form('trabalhista.responder', async (c) => {
  const r = await DX.api('/api/trabalhista/ia-responder', { id: id(), conversa: p.conversa.id, texto: c.texto });
  await avisar(r, 'Resposta registrada na conversa.');
});

DX.acao('trabalhista.hist', ({ id: filtro }) => {
  filtroHist = filtro || '';
  DX.montar('#trab-hist', cartaoHistorico());
});
})();
