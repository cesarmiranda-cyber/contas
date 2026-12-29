/*
 * CRM DEXSATA — módulo "pastas": #pastas (pastas dos clientes do funil Indicações, com busca e filtros) e
 * #pasta/<casoId>/<seção> (Pasta do cliente, página 13 do layout: menu da pasta, histórico completo e a conversa da IA
 * Caroline; e #pasta/<casoId>/conferir, a conferência da pasta pelo advogado). Só fala com /api/pastas/….
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui, fmt = DX.fmt;

DX.css(`
.pastas-filtros { display: grid; grid-template-columns: minmax(230px, 2.2fr) repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; align-items: end; }
.pastas-filtros-b { display: flex; align-items: center; gap: 8px; }
@container tela (max-width: 479.98px) { .pastas-filtros { grid-template-columns: minmax(0, 1fr); } }
.pastas-cliente { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; }
.pastas-corpo { display: grid; grid-template-columns: minmax(230px, 252px) minmax(0, 1fr); gap: var(--dx-vao); align-items: start; }
.pastas-menu { padding: 10px; }
.pastas-menu .dx-abas-i { min-height: 38px; font-weight: 500; }
.pastas-menu .dx-abas-i.on { font-weight: 600; }
.pastas-menu .dx-nselo:not(.tom) { background: none; color: #475467; font-weight: 600; }
/* o selo com tom (prazo em curso, cliente aguardando) não perde a cor quando a seção está aberta */
.pastas-menu .dx-abas-i.on .dx-nselo.tom { background: var(--t2); color: var(--tt); }
.pastas-nw { white-space: nowrap; }
.pastas-cats { display: grid; gap: 6px; margin: 10px 2px 2px; padding: 12px 10px 2px; border-top: 1px solid var(--ln2); font-size: 12.5px; line-height: 1.35; }
.pastas-cats b { color: var(--nv); }
.pastas-cats a { color: #475467; text-decoration: none; }
.pastas-cats a:hover { color: var(--az); text-decoration: underline; }
.pastas-quem { color: var(--mt); font-size: 12.5px; font-weight: 400; }
.pastas-hist-mais { margin-bottom: 10px; }
.pastas-arqs { display: flex; flex-wrap: wrap; gap: 4px 6px; margin-top: 4px; }
.pastas-acoes { display: grid; gap: 10px; }
.pastas-acao { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 16px; padding: 11px 14px; border: 1px solid var(--ln); border-radius: 10px; }
.pastas-acao p { flex: 1 1 260px; margin: 0; color: #475467; font-size: 13px; }
.pastas-acao p b { display: block; color: var(--nv); font-size: 13.5px; }
.pastas-ia-botoes { display: grid; gap: 8px; }
.pastas-resumo-txt { margin: 0; color: #475467; font-size: 13.5px; line-height: 1.5; }
.pastas-drive h3 { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 0 6px; color: var(--nv); font-size: 13.5px; }
.pastas-drive + .pastas-drive { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--ln2); }
@container tela (max-width: 760px) { .pastas-corpo { grid-template-columns: minmax(0, 1fr); } }
`);

const SECOES = [
  { id: 'resumo', rotulo: 'Resumo' },
  { id: 'prazos', rotulo: 'Prazos' },
  { id: 'documentos', rotulo: 'Documentos' },
  { id: 'historico', rotulo: 'Histórico' },
  { id: 'ia', rotulo: 'IA Caroline' },
  { id: 'jurisprudencias', rotulo: 'Jurisprudências' },
  { id: 'processo', rotulo: 'Processo e movimentações' },
  { id: 'chamados', rotulo: 'Chamados da parceira' },
  { id: 'anotacoes', rotulo: 'Anotações internas' },
];
const VALIDAS = SECOES.map((s) => s.id).concat('conferir');
const EM_CURSO = ['aberto', 'com_supervisor'];
// Os filtros do "Histórico completo" da página 13, pelo tipo do registro.
const FILTROS_HIST = [
  { id: '', rotulo: 'Tudo', tipos: null },
  { id: 'prazos', rotulo: 'Prazos', tipos: ['prazo'] },
  { id: 'cliente', rotulo: 'Cliente e IA', tipos: ['cliente'] },
  { id: 'parceira', rotulo: 'Parceira', tipos: ['parceira'] },
  { id: 'coordenador', rotulo: 'Coordenador', tipos: ['coordenador'] },
];
const MAX_HIST = 10;
const TOM_ETAPA = {
  'Aguardando anuência do cliente': 'laranja', 'Cliente respondeu NÃO': 'vermelho', 'Orçamento para aprovar': 'laranja', 'Aprovado · enviar documentos': 'laranja',
  'Devolvida · complementar documentos': 'laranja', 'Aprovada · em elaboração': 'verde', 'Reprovada': 'vermelho', 'Rascunho': 'cinza', 'Captado · novo': 'cinza',
};
const tomEtapa = (etapa, tipo) => TOM_ETAPA[etapa] || (tipo === 'G' ? 'verde' : tipo === 'P' ? 'cinza' : 'azul');
const SITUACAO_PRAZO = {
  atrasado: ['Atrasado', 'vermelho'], hoje: ['Hoje', 'laranja'], futuro: ['No prazo', 'azul'], com_supervisor: ['Com o supervisor', 'roxo'],
  cumprido: ['Cumprido', 'verde'], cancelado: ['Cancelado', 'cinza'],
};
const SITUACAO_DOC = { enviado: ['Enviado', 'verde'], nao_aplica: ['Não se aplica', 'cinza'], pendente: ['Pendente', 'laranja'] };
const SEM_WHATSAPP = 'O WhatsApp não está conectado: a resposta fica registrada aqui e no histórico do caso, mas não chega ao cliente. Envie também pelo WhatsApp do escritório.';

let lista = null;          // última resposta de /api/pastas/lista
let p = null;              // última resposta de /api/pastas/abrir: os manipuladores leem daqui o caso aberto
let filtroHist = '';
let histInteiro = false;
let vinhaDe = '';          // tela de onde a pessoa veio (a trilha da página 13 começa em "Meus prazos")

function notarOrigem(antes) {
  const nome = String(antes || '').split(/[/?]/)[0];
  if (nome !== 'pasta') vinhaDe = nome;
}
window.addEventListener('hashchange', (e) => notarOrigem(String(e.oldURL || '').split('#')[1] || ''));
// Com as telas sob demanda, este arquivo pode chegar depois da troca de endereço que trouxe a pessoa até a pasta.
notarOrigem(DX.anterior());

/* ───────────── #pastas · lista ───────────── */

function filtrosDaLista(l) {
  const f = l.filtros || {}, o = l.opcoes || {};
  const filtrado = !!(f.busca || f.etapa || f.tese || f.advogado || f.parceira);
  const sel = (rotulo, nome, opcoes, valor, vazio) => ui.campo({ rotulo, nome, tipo: 'selecao', opcoes, valor, vazio, atributos: { 'data-a': 'pastas.filtro' } });
  return H`<form data-f="pastas.filtrar" class="pastas-filtros" role="search">
    ${ui.campo({ rotulo: 'Buscar', nome: 'busca', tipo: 'busca', valor: f.busca, min: 2, max: 80, dica: 'Nome, CPF completo ou número', atributos: { title: 'Nome do cliente, CPF completo, número do caso ou número do processo' } })}
    ${sel('Etapa', 'etapa', o.etapas || [], f.etapa, 'Todas')}
    ${sel('Tese', 'tese', o.teses || [], f.tese, 'Todas')}
    ${o.advogados ? sel('Advogado', 'advogado', o.advogados.map((a) => ({ valor: a.id, rotulo: a.nome })), f.advogado, 'Todos') : ''}
    ${sel('Parceira', 'parceira', (o.parceiras || []).map((e) => ({ valor: String(e.id), rotulo: e.nome })), f.parceira ? String(f.parceira) : '', 'Todas')}
    <div class="pastas-filtros-b">${ui.botao({ rotulo: 'Buscar', tipo: 'primario', icone: 'busca', enviar: true })}${filtrado ? ui.botao({ rotulo: 'Limpar', tipo: 'texto', href: DX.rota('pastas') }) : ''}</div>
  </form>`;
}

function tabelaDaLista(l) {
  const f = l.filtros || {}, comAdvogado = !!(l.opcoes && l.opcoes.advogados);
  const filtrado = !!(f.busca || f.etapa || f.tese || f.advogado || f.parceira);
  if (!l.itens.length) {
    if (filtrado) return ui.vazio('Nenhuma pasta com esta busca ou estes filtros. Confira o que foi digitado (o CPF precisa estar completo) ou limpe os filtros.', { titulo: 'Nada encontrado', icone: 'filtro' });
    return ui.vazio(DX.nivel('indicacoes') === 'proprios'
      ? 'As pastas aparecem aqui quando a coordenação distribui um caso para você. Cada pasta reúne os documentos, os prazos, o histórico e o processo do cliente.'
      : 'As pastas aparecem aqui quando as parceiras enviam indicações pelo Portal do Parceiro ou quando um caso é cadastrado à mão em "Cadastro manual". Cada pasta reúne os documentos, os prazos, o histórico e o processo do cliente.',
    { titulo: 'Nenhuma pasta ainda', icone: 'pasta' });
  }
  const colunas = [
    // a tese vai na linha de baixo do cliente: a 1070 px, uma coluna a menos deixa o nome respirar
    { rotulo: 'Cliente', forte: true, celula: (c) => H`<span class="pastas-cliente">${c.cliente || c.titulo || 'Sem cliente'}${c.urgente ? ui.chip('Urgente', 'vermelho') : ''}</span>`, sub: (c) => DX.juntar([c.numero, c.tese], ' · ') },
    { rotulo: 'CPF', celula: (c) => (c.cpf ? H`<span class="pastas-nw">${c.cpf}</span>` : '') },
    { rotulo: 'Etapa', celula: (c) => ui.chip(c.etapa, tomEtapa(c.etapa, c.etapaTipo)) },
    { rotulo: 'Parceira', celula: (c) => c.parceira || 'Cadastro manual' },
    comAdvogado ? { rotulo: 'Advogado', celula: (c) => c.advogado || H`<span class="dx-mt pastas-nw">a distribuir</span>` } : null,
    { rotulo: 'Entrada', celula: (c) => fmt.data(c.entrada) },
    { rotulo: 'Documentos', alinhar: 'direita', celula: (c) => (c.docs && c.docs.total ? `${c.docs.resolvidos}/${c.docs.total}` : '') },
  ].filter(Boolean);
  return ui.tabela({ colunas, linhas: l.itens, linha: (c) => ({ acao: 'pastas.abrir', dados: { id: c.id } }), altura: 640 });
}

function telaLista(l) {
  const proprios = DX.nivel('indicacoes') === 'proprios', n = l.itens.length;
  const sub = `${proprios ? 'As pastas dos casos distribuídos a você' : 'As pastas das indicações e dos cadastros manuais (funil Indicações)'}: as em andamento primeiro, da entrada mais recente para a mais antiga.`;
  return H`${ui.cabecalho({ sobre: 'Operação', titulo: 'Pastas dos clientes', sub })}
  ${ui.cartao({
    titulo: n ? fmt.plural(n, 'pasta') : 'Pastas',
    sub: l.cortado ? `Mostrando as ${l.maximo} mais recentes: use a busca ou os filtros para chegar às outras.` : 'Clique numa linha para abrir a pasta do cliente.',
    corpo: ui.pilha([filtrosDaLista(l), tabelaDaLista(l)]),
  })}`;
}

// Quem vê o item do menu pelos prazos, mas não tem as indicações (o comercial), recebe a explicação, não um erro.
function semAcesso() {
  return H`${ui.cabecalho({ sobre: 'Operação', titulo: 'Pastas dos clientes' })}
  ${ui.cartao({ corpo: ui.vazio('As pastas das indicações são do advogado do caso e das coordenações. Seu perfil não tem acesso a elas.', {
    titulo: 'Seu perfil não acessa estas pastas', icone: 'cadeado',
    acoes: DX.podeAbrir('trabalhista') ? ui.botao({ rotulo: 'Ir para a Pasta trabalhista', icone: 'pasta', href: DX.rota('trabalhista') }) : null,
  }) })}`;
}

DX.tela('pastas', {
  titulo: 'Pastas dos clientes',
  abrir: async ({ q }) => {
    try {
      lista = await DX.api(DX.url('/api/pastas/lista', { busca: q.busca, etapa: q.etapa, tese: q.tese, advogado: q.advogado, parceira: q.parceira }));
    } catch (e) {
      if (e.status === 403) return semAcesso();
      throw e;
    }
    return telaLista(lista);
  },
});

function filtrar(v) {
  const busca = String(v.busca || '').trim();
  // a troca de um filtro não passa pela conferência do formulário: a busca curta demais o servidor recusaria
  if (busca.length === 1) { DX.aviso('Buscar: escreva pelo menos 2 caracteres.', true); return; }
  DX.ir(DX.rota('pastas', { busca, etapa: v.etapa, tese: v.tese, advogado: v.advogado, parceira: v.parceira }));
}
DX.form('pastas.filtrar', (c) => filtrar(c));
DX.acao('pastas.filtro', (dados, el) => filtrar(DX.valores(el.form)));
DX.acao('pastas.abrir', ({ id }) => DX.ir(DX.rota('pasta', id)));

/* ───────────── #pasta/<id>/<seção> · Pasta do cliente ───────────── */

const caso = () => p.caso;
const pode = (acao) => !!(p && p.acoes.includes(acao));
const emCurso = () => p.prazos.filter((x) => EM_CURSO.includes(x.status));
const quemConduz = (c) => (/^Dra\b/.test(c.advogado) ? 'a advogada' : /^Dr\b/.test(c.advogado) ? 'o advogado' : 'atendimento');

function chipAnuencia(c) {
  const a = c.anuencia || {};
  if (a.resposta === 'SIM') return ui.chip(`Anuência do cliente: ${fmt.dataHora(a.em)} · SIM`, 'verde');
  if (a.resposta === 'NÃO') return ui.chip(`Cliente respondeu NÃO${a.em ? ` · ${fmt.dataHora(a.em)}` : ''}`, 'vermelho');
  if (c.etapa === 'Aguardando anuência do cliente') return ui.chip(a.msg1Em ? `Aguardando anuência desde ${fmt.dataHora(a.msg1Em)}` : 'Aguardando anuência do cliente', 'laranja');
  return null;
}
function chipFase(c) {
  if (c.fase) return ui.chip(`Fase: ${c.fase.toLowerCase()}`, 'azul');
  return ui.chip(c.etapa, tomEtapa(c.etapa, c.etapaTipo));
}

// As ações da tabela de transições, com o que cada uma faz (o servidor decide quem pode e de qual etapa).
const ACOES = {
  anuencia: { rotulo: 'Registrar resposta do cliente', icone: 'conversa', texto: 'O cliente respondeu ao pedido de anuência fora do WhatsApp da IA: registre SIM ou NÃO e como ele respondeu.' },
  precificar: { rotulo: 'Precificar', icone: 'dinheiro', texto: 'Define o valor do orçamento. A parceira recebe no Portal para aprovar ou recusar.' },
  distribuir: { rotulo: 'Distribuir', icone: 'pessoas', texto: 'Escolhe o advogado que vai conferir a pasta, vendo a carga de cada um.' },
  'aceitar-pasta': { rotulo: 'Aceitar a pasta', icone: 'check', texto: 'Documentos conferidos: começa a contar o limite de protocolo e nasce o prazo da peça.' },
  'devolver-pasta': { rotulo: 'Devolver à parceira', icone: 'seta', texto: 'Falta documento ou algum está ilegível: a orientação vai para a parceira complementar pelo Portal.' },
  reprovar: { rotulo: 'Reprovar', icone: 'fechar', tipo: 'perigo', texto: 'O caso não segue. O motivo vai para a parceira.' },
  protocolar: { rotulo: 'Registrar protocolo', icone: 'documento', texto: 'Peça protocolada: registre o número do processo (CNJ) e o tribunal e vara.' },
  movimentar: { rotulo: 'Movimentar fase', icone: 'atualizar', texto: 'Registra a nova fase do processo e o que aconteceu.' },
  encerrar: { rotulo: 'Encerrar caso', icone: 'check', texto: 'Processo terminado: registre o resultado e o motivo.' },
  redistribuir: { rotulo: 'Redistribuir', icone: 'pessoas', texto: 'Passa o caso a outro advogado. Os prazos abertos vão junto.' },
  'corrigir-orcamento': { rotulo: 'Corrigir valor', icone: 'dinheiro', texto: 'O valor do orçamento saiu errado: troca o valor e avisa a parceira, que ainda não respondeu.' },
  'corrigir-processo': { rotulo: 'Corrigir número', icone: 'documento', texto: 'O número do processo foi digitado errado: troca o número. O antigo fica no histórico.' },
  'desfazer-anuencia': { rotulo: 'Desfazer anuência', icone: 'seta', texto: 'O SIM foi registrado por engano: o pedido volta a aguardar a resposta do cliente.' },
  cancelar: { rotulo: 'Cancelar indicação', icone: 'fechar', tipo: 'perigo', texto: 'O cliente não vai seguir. O motivo vai para a parceira.' },
  'reabrir-caso': { rotulo: 'Reabrir caso', icone: 'atualizar', texto: 'Encerrado ou reprovado por engano: o caso volta a andar. Os prazos cancelados não voltam.' },
};
function acoesDaPasta() {
  const lista = [];
  if (pode('anuencia-sim') || pode('anuencia-nao')) lista.push('anuencia');
  for (const a of Object.keys(ACOES)) if (a !== 'anuencia' && pode(a)) lista.push(a);
  return lista;
}
const botaoDaAcao = (a, op) => ui.botao({ rotulo: ACOES[a].rotulo, icone: ACOES[a].icone, tipo: (op && op.tipo) || ACOES[a].tipo, pequeno: op && op.pequeno, acao: 'pastas.acao', dados: { acao: a } });
// No topo, só o próximo passo de quem tem a pasta nas mãos; as demais ações ficam no Resumo e no Processo.
const PROXIMO_PASSO = ['anuencia', 'precificar', 'distribuir', 'protocolar'];

function cabecalhoDaPasta(secao) {
  const c = caso();
  const origem = vinhaDe === 'prazos' || vinhaDe === 'prazo' ? { rotulo: 'Meus prazos', href: DX.rota('prazos') } : { rotulo: 'Pastas dos clientes', href: DX.rota('pastas') };
  const chips = [
    ui.chip(c.cpf ? `CPF ${c.cpf} · pasta única` : 'Sem CPF · pasta única'),
    ui.chip(c.parceira || 'Cadastro manual'),
    ui.chip(c.advogado || 'Sem advogado'),
    chipAnuencia(c),
    chipFase(c),
    c.urgente ? ui.chip('Urgente', 'vermelho') : null,
  ];
  const botoes = [];
  if (p.prazoEmCurso) botoes.push(ui.botao({ rotulo: `Abrir prazo em curso: ${p.prazoEmCurso.tipo}`, tipo: 'primario', href: DX.rota('prazo', p.prazoEmCurso.id) }));
  if (pode('aceitar-pasta') && secao !== 'conferir') botoes.push(ui.botao({ rotulo: 'Conferir a pasta', icone: 'check', tipo: 'primario', href: DX.rota('pasta', p.id, 'conferir') }));
  for (const a of acoesDaPasta()) if (PROXIMO_PASSO.includes(a)) botoes.push(botaoDaAcao(a, { tipo: 'primario' }));
  return H`${ui.cabecalho({ trilha: [origem, { rotulo: 'Pasta do cliente' }], titulo: c.cliente || c.titulo || c.numero, sub: DX.juntar([c.numero, c.tese, c.etapa], ' · '), chips })}
  ${botoes.length ? ui.fila(botoes) : ''}`;
}

function menuDaPasta(secao) {
  const docs = p.documentos, j = p.jurisprudencias, ia = p.ia, abertos = emCurso();
  const selo = {
    prazos: abertos.length ? { selo: abertos.length, seloTom: abertos.some((x) => x.situacao === 'atrasado') ? 'vermelho' : 'laranja' } : {},
    documentos: docs ? { selo: docs.total } : {},
    ia: !ia ? {} : ia.estado === 'aguarda_humano' ? { selo: 'aguarda', seloTom: 'vermelho' } : ia.estado === 'humano' ? { selo: ia.minha ? 'com você' : 'com a equipe', seloTom: 'azul' } : {},
    jurisprudencias: j && typeof j.total === 'number' ? { selo: j.total } : {},
  };
  const itens = SECOES.map((s) => Object.assign({ id: s.id, rotulo: s.rotulo, href: DX.rota('pasta', p.id, s.id) }, selo[s.id] || {}));
  const categorias = docs && docs.categorias.length
    ? H`<div class="pastas-cats"><b>Documentos</b>${docs.categorias.map((x) => H`<a href="${DX.rota('pasta', p.id, 'documentos')}">${x.categoria} (${x.total})</a>`)}</div>` : '';
  return ui.cartao({ classe: 'pastas-menu', corpo: H`${ui.abas(itens, secao === 'conferir' ? 'documentos' : secao, null, { vertical: true, rotulo: 'Seções da pasta' })}${categorias}` });
}

/* ───── Histórico completo ───── */

function cartaoDoHistorico() {
  const filtro = FILTROS_HIST.find((f) => f.id === filtroHist) || FILTROS_HIST[0];
  const todos = (p.historico || []).filter((e) => !filtro.tipos || filtro.tipos.includes(e.tipo));
  const escondidos = histInteiro ? 0 : Math.max(0, todos.length - MAX_HIST);
  const itens = todos.slice(escondidos).map((e) => ({
    quando: e.quando, texto: e.texto,
    titulo: e.quem ? H`${e.titulo} <span class="pastas-quem">· ${e.quem}</span>` : e.titulo,
    tom: e.tipo === 'anotacao' ? 'roxo' : null,
  }));
  const vazio = filtro.tipos ? 'Nenhum registro deste tipo neste caso.' : 'O histórico do caso aparece aqui: o envio da parceira, a anuência do cliente, a distribuição, os prazos, os documentos, as mensagens e cada movimentação do processo, com quem fez e quando.';
  return ui.cartao({
    titulo: 'Histórico completo',
    acoes: ui.pilulas(FILTROS_HIST.map((f) => ({ id: f.id, rotulo: f.rotulo })), filtro.id, 'pastas.historico', { rotulo: 'Filtrar o histórico' }),
    corpo: H`${escondidos ? H`<div class="pastas-hist-mais">${ui.botao({ rotulo: `Ver ${fmt.plural(escondidos, 'registro anterior', 'registros anteriores')}`, tipo: 'texto', pequeno: true, icone: 'expandir', acao: 'pastas.historico-inteiro' })}</div>` : ''}${ui.linhaTempo(itens, { vazio })}`,
    rodape: 'Cada registro guarda quem fez, quando e o que mudou. Nenhum registro pode ser apagado.',
  });
}

/* ───── Conversa com a parceira (a do Portal, no caso) ───── */

function cartaoDaParceira() {
  const cp = p.conversaParceira;
  if (!cp || !cp.comParceira) return '';
  const u = cp.ultima;
  const situacao = cp.aguarda && u
    ? ui.nota(H`<b>${u.quem}</b> escreveu ${fmt.ha(u.quando)} e espera resposta: “${u.texto}”`, 'laranja')
    : u ? H`<p class="dx-pq" style="margin:0">Última mensagem: ${u.daParceira ? u.quem : 'DEXSATA'}, ${fmt.ha(u.quando)}.</p>` : H`<p class="dx-pq" style="margin:0">Nenhuma mensagem trocada com a parceira neste caso ainda.</p>`;
  const form = p.pode.mensagem ? H`<form data-f="pastas.mensagem-parceira" class="dx-pilha">
    ${ui.campo({ rotulo: 'Mensagem para a parceira', nome: 'texto', tipo: 'area', obrigatorio: true, min: 2, max: 4000, linhas: 3, dica: 'Ela lê no Portal, na conversa deste caso, e pode responder por lá.' })}
    ${ui.fila([ui.botao({ rotulo: 'Enviar à parceira', tipo: 'primario', icone: 'enviar', enviar: true })], { fim: true })}
  </form>` : '';
  return ui.cartao({
    titulo: 'Conversa com a parceira', tom: cp.aguarda ? 'laranja' : null,
    sub: `${caso().parceira || 'A parceira'} vê esta conversa no Portal do Parceiro. As mensagens ficam também no histórico abaixo.`,
    corpo: ui.pilha([situacao, form]),
  });
}

/* ───── IA Caroline ───── */

function cartaoDaConversa(a) {
  const c = caso(), pd = a.pode || {};
  let sub = 'A IA está conduzindo esta conversa.';
  if (a.estado === 'aguarda_humano') sub = H`<b class="dx-cor t-vermelho">Cliente pediu ${quemConduz(c)}${a.aguardaDesde ? ` · aguardando ${fmt.ha(a.aguardaDesde)}` : ''}</b>`;
  else if (a.estado === 'humano') sub = `${a.minha ? 'Com você' : `Com ${a.assumidaPorNome || 'outra pessoa'}`}${a.assumidaEm ? ` desde ${fmt.dataHora(a.assumidaEm)}` : ''} · a IA está em pausa`;
  else if (a.estado === 'encerrada') sub = 'Conversa encerrada: a IA não responde mais aqui.';
  const semAssumir = pd.assumir ? null : a.estado === 'encerrada' ? 'Conversa encerrada: não há o que assumir.' : a.minha ? 'Você já conduz esta conversa.' : `Esta conversa já está com ${a.assumidaPorNome || 'outra pessoa'}.`;
  const semDevolver = pd.devolver ? null
    : a.estado === 'humano' ? `Só ${a.assumidaPorNome || 'quem assumiu'} ou a coordenação devolve esta conversa.`
      : a.estado === 'aguarda_humano' ? 'Ninguém assumiu esta conversa ainda: não há o que devolver.' : a.estado === 'encerrada' ? 'Conversa encerrada.' : 'A conversa já está com a IA.';
  const mensagens = (a.mensagens || []).map((m) => ({ de: m.de, texto: m.texto, quando: m.quando, quem: m.de === 'humano' ? 'Equipe DEXSATA' : '' }));
  const resposta = !pd.responder ? '' : H`<form data-f="pastas.ia-responder" class="dx-pilha">
    ${ui.campo({ rotulo: 'Responder ao cliente', nome: 'texto', tipo: 'area', obrigatorio: true, max: 4000, linhas: 3, dica: 'Escreva a resposta…' })}
    ${DX.conexao('whatsapp') ? '' : ui.nota(SEM_WHATSAPP, 'laranja')}
    ${ui.fila([ui.botao({ rotulo: DX.conexao('whatsapp') ? 'Enviar resposta' : 'Registrar resposta', tipo: 'primario', icone: 'enviar', enviar: true })], { fim: true })}
  </form>`;
  return ui.cartao({
    id: 'pastas-ia',
    titulo: `${a.iaNome} · conversa`,
    sub,
    corpo: ui.pilha([
      ui.conversa(mensagens, { rotulo: `Conversa com ${a.cliente || 'o cliente'}`, vazio: 'Esta conversa ainda não tem mensagens.', altura: 420 }),
      resposta,
      H`<div class="pastas-ia-botoes">
        ${ui.botao({ rotulo: 'Assumir conversa (pausa a IA)', tipo: 'primario', largo: true, acao: 'pastas.ia-assumir', desabilitado: !pd.assumir, titulo: semAssumir })}
        ${ui.botao({ rotulo: 'Devolver à IA', largo: true, acao: 'pastas.ia-devolver', desabilitado: !pd.devolver, titulo: semDevolver, confirma: 'Devolver esta conversa à IA? Ela volta a responder o cliente sozinha.' })}
      </div>`,
      H`<p class="dx-mt dx-pq">Enquanto você conduz, a IA não responde. Tudo fica no histórico.</p>`,
    ]),
  });
}

function secaoIa() {
  const c = caso(), blocos = [];
  if (!DX.conexao('whatsapp')) {
    const aMao = pode('anuencia-sim') || pode('anuencia-nao')
      ? ' Este caso espera a anuência do cliente: se ele respondeu por outro canal, registre a resposta aqui.'
      : ' Enquanto isso, fale com o cliente pelo WhatsApp do escritório e registre o combinado em "Anotações internas".';
    blocos.push(ui.naoConectado('whatsapp', `Para a IA Caroline conversar com ${c.cliente || 'o cliente'} faltam o número de WhatsApp Business do escritório, um provedor de API do WhatsApp contratado e a ligação desse provedor com o CRM. Até lá nenhuma mensagem sai sozinha.${aMao}${DX.eu.demo && p.ia ? ' A conversa abaixo é um dado de exemplo.' : ''}`,
      { acoes: pode('anuencia-sim') || pode('anuencia-nao') ? botaoDaAcao('anuencia', { pequeno: true }) : null }));
  }
  blocos.push(p.ia ? cartaoDaConversa(p.ia) : ui.cartao({ titulo: 'IA Caroline · conversa', corpo: ui.vazio('A conversa da IA Caroline com o cliente aparece aqui quando o WhatsApp estiver conectado: as perguntas dele, as respostas da IA e o pedido para falar com a advogada, com os botões "Assumir conversa (pausa a IA)" e "Devolver à IA".', { icone: 'conversa' }) }));
  return ui.pilha(blocos);
}

/* ───── Resumo ───── */

const quando = (v) => (v ? fmt.dataHora(v) : '');
// "Camila Duarte <camila@…>": na ficha basta o nome de quem enviou.
const enviadoPor = (c) => { const n = String(c.enviadoPor || '').replace(/<[^>]*>/g, '').trim(); return n ? `enviado por ${n}` : null; };
function secaoResumo() {
  const c = caso(), d = c.defesaDados;
  const dados = ui.cartao({
    titulo: 'Dados do caso',
    acoes: p.pode.contato ? ui.botao({ rotulo: 'Corrigir contato', icone: 'lapis', pequeno: true, acao: 'pastas.contato' }) : null,
    corpo: ui.pilha([
      ui.fatos([
        { rotulo: 'Número', valor: c.numero }, { rotulo: 'Tese', valor: c.tese }, { rotulo: 'Etapa', valor: c.etapa },
        { rotulo: 'Origem', valor: c.origem }, { rotulo: 'Parceira', valor: c.parceira || 'Cadastro manual', sub: enviadoPor(c) },
        { rotulo: 'Advogado', valor: c.advogado || 'A distribuir' }, { rotulo: 'Telefone', valor: c.telefone ? fmt.telefone(c.telefone) : '' },
        { rotulo: 'E-mail', valor: c.email }, { rotulo: 'Urgência', valor: c.urgente ? 'Urgente' : 'Normal' },
      ]),
      d ? ui.fatos([
        { rotulo: 'Ação contra', valor: d.contra }, { rotulo: 'Autor', valor: d.autor }, { rotulo: 'Tipo de ação', valor: d.tipoAcao },
        { rotulo: 'AR recebido em', valor: d.arEm ? fmt.data(d.arEm) : '' }, { rotulo: 'Prazo de defesa', valor: d.prazoDefesa ? fmt.data(d.prazoDefesa) : '' },
        { rotulo: 'Audiência', valor: d.audienciaEm ? fmt.dataHora(d.audienciaEm) : d.audiencia },
      ]) : '',
      c.resumo ? H`<p class="pastas-resumo-txt">${c.resumo}</p>` : '',
    ]),
  });
  const vencido = c.limiteProtocolo && !c.protocoladoEm && c.limiteProtocolo < DX.hoje();
  const datas = ui.cartao({
    titulo: 'Datas',
    corpo: ui.lista([
      { rotulo: 'Enviado pela parceira', valor: quando(c.enviadoEm) || '—' },
      { rotulo: 'Anuência do cliente', sub: c.anuencia && c.anuencia.resposta && c.anuencia.resposta !== 'Sem resposta' ? `resposta: ${c.anuencia.resposta}` : null, valor: quando(c.anuencia && c.anuencia.em) || '—' },
      { rotulo: 'Distribuído', valor: quando(c.distribuidoEm) || '—' },
      { rotulo: 'Aceite da pasta', valor: quando(c.aceiteEm) || '—' },
      { rotulo: 'Limite de protocolo', valor: c.limiteProtocolo ? fmt.data(c.limiteProtocolo) : '—', tom: vencido ? 'vermelho' : null },
      { rotulo: 'Protocolo', valor: quando(c.protocoladoEm) || '—' },
    ], { linhas: true }),
  });
  const o = c.orcamento || {};
  const orcamento = ui.cartao({
    titulo: 'Orçamento',
    corpo: !c.comOrcamento && !o.valor
      ? H`<p class="dx-mt">Esta tese não passa por orçamento: depois da anuência do cliente o caso segue direto para a distribuição.</p>`
      : ui.lista([
        { rotulo: 'Valor', valor: o.valor ? fmt.dinheiro(o.valor) : '—' },
        { rotulo: 'Situação', valor: o.situacao || 'Ainda não precificado' },
        { rotulo: 'Enviado à parceira', valor: quando(o.em) || '—' },
      ], { linhas: true }),
  });
  const outros = ui.cartao({
    titulo: 'Outros casos do mesmo cliente',
    sub: 'Pasta única: todos os casos do mesmo CPF.',
    corpo: (p.outros || []).length
      ? H`<div class="dx-pilha">${p.outros.map((o2) => ui.ficha({
        titulo: DX.juntar([o2.numero, o2.tese], ' · '), texto: H`${ui.chip(o2.etapa, tomEtapa(o2.etapa, o2.etapaTipo))}`, rodape: o2.advogado || 'Sem advogado',
        href: DX.rota(o2.funil === 'Trabalhista' ? 'trabalhista' : 'pasta', o2.id),
      }))}</div>`
      : H`<p class="dx-mt">${c.cliente ? `Nenhum outro caso de ${c.cliente} que você possa ver. Quando o mesmo cliente tiver outra indicação ou um caso trabalhista, ele aparece aqui.` : 'Caso sem cliente cadastrado: não há outros casos para juntar.'}</p>`,
  });
  const lista = acoesDaPasta();
  const acoes = ui.cartao({
    titulo: 'Ações nesta etapa',
    sub: `Etapa atual: ${c.etapa}`,
    corpo: lista.length
      ? H`<div class="pastas-acoes">${lista.map((a) => H`<div class="pastas-acao"><p><b>${ACOES[a].rotulo}</b>${ACOES[a].texto}</p>${botaoDaAcao(a, { pequeno: true })}</div>`)}${pode('aceitar-pasta') ? H`<p class="dx-mt dx-pq">Para aceitar, devolver ou reprovar com o checklist ao lado, use ${H`<a href="${DX.rota('pasta', p.id, 'conferir')}">Conferir a pasta</a>`}.</p>` : ''}</div>`
      : H`<p class="dx-mt">Nenhuma ação do seu perfil nesta etapa.</p>`,
  });
  return ui.pilha([dados, acoes, ui.grade([datas, H`<div class="dx-pilha">${orcamento}${outros}</div>`], { min: 300 })]);
}

/* ───── Prazos e diligências ───── */

function secaoPrazos() {
  const c = caso();
  const prazos = ui.cartao({
    titulo: 'Prazos do caso',
    acoes: p.pode.prazo ? ui.botao({ rotulo: 'Novo prazo', icone: 'mais', pequeno: true, acao: 'pastas.prazo-novo' }) : null,
    corpo: ui.tabela({
      colunas: [
        { rotulo: 'Prazo', forte: true, celula: (x) => x.tipo, sub: (x) => DX.juntar([x.nivel, x.auto ? 'criado pela automação' : '', x.protocolo], ' · ') },
        { rotulo: 'Prioridade', celula: (x) => ui.prioridade(x.prioridade) },
        { rotulo: 'Data interna', celula: (x) => fmt.data(x.dataInterna) },
        { rotulo: 'Fatal', celula: (x) => fmt.data(x.dataFatal) },
        { rotulo: 'Situação', celula: (x) => { const s = SITUACAO_PRAZO[x.situacao] || [x.situacao, 'cinza']; return ui.chip(s[0], s[1]); } },
        { rotulo: 'Advogado', chave: 'advogado' },
      ],
      linhas: p.prazos,
      linha: (x) => ({ acao: 'pastas.prazo', dados: { id: x.id } }),
      vazio: 'Nenhum prazo neste caso ainda. O prazo da peça nasce sozinho quando o advogado aceita a pasta; os demais nascem das publicações ou são criados aqui, em "Novo prazo".',
    }),
  });
  const dil = p.diligencias || [];
  const diligencias = ui.cartao({
    titulo: 'Diligências da parceira',
    sub: 'O que o escritório pediu à parceira. Ela responde no Portal, em "Prazos e diligências".',
    acoes: p.pode.diligencia ? ui.botao({ rotulo: 'Criar prazo para parceira', icone: 'mais', pequeno: true, acao: 'pastas.diligencia-nova' }) : null,
    corpo: dil.length ? H`<div class="dx-pilha">${dil.map((g) => ui.ficha({
      titulo: H`${g.titulo} ${ui.chip(g.etapa, tomEtapa(g.etapa, g.etapaTipo))}`,
      texto: H`${g.pedido}${g.itens.length ? H`<span class="pastas-arqs">${g.itens.map((i) => (i.arquivo
        ? ui.botao({ rotulo: i.arquivo, icone: 'baixar', tipo: 'texto', pequeno: true, acao: 'pastas.baixar-diligencia', dados: { diligencia: g.id, n: i.n }, titulo: `Baixar o documento entregue: ${i.nome}` })
        : ui.chip(`${i.nome}: falta`, 'laranja')))}</span>` : ''}`,
      rodape: DX.juntar([`pedida em ${fmt.data(g.criadoEm)}`, g.vence ? `vence ${fmt.data(g.vence)}` : '', g.fatal ? `fatal ${fmt.data(g.fatal)}` : '', g.decisao, g.maisPrazo ? `pediu mais prazo: ${g.maisPrazo}` : ''], ' · '),
      tom: g.coluna === 'validando' ? 'laranja' : null,
    }))}</div>`
      : ui.vazio(c.parceira ? 'Nenhuma diligência pedida à parceira neste caso. Use "Criar prazo para parceira" quando faltar um documento ou uma informação que só ela consegue.' : 'Este caso não tem empresa parceira (cadastro manual): não há a quem pedir diligência.', { icone: 'documento' }),
  });
  return ui.pilha([prazos, diligencias]);
}

/* ───── Documentos e conferência ───── */

const baixarArquivo = (a) => ui.botao({ rotulo: a.nome, icone: 'baixar', tipo: 'texto', pequeno: true, acao: 'pastas.baixar', dados: { arquivo: a.id }, titulo: `Baixar ${a.nome}${a.tamanho ? ` (${fmt.tamanho(a.tamanho)})` : ''}` });
function checklist() {
  const itens = p.checklist || [];
  return ui.tabela({
    colunas: [
      { rotulo: 'Nº', alinhar: 'centro', largura: 44, celula: (i) => i.n },
      { rotulo: 'Documento', celula: (i) => H`${i.nome}${i.arquivos.length ? H`<span class="pastas-arqs">${i.arquivos.map(baixarArquivo)}</span>` : ''}`, sub: (i) => i.justificativa },
      { rotulo: 'Situação', celula: (i) => { const s = SITUACAO_DOC[i.situacao] || SITUACAO_DOC.pendente; return ui.chip(s[0], s[1]); } },
    ],
    linhas: itens, altura: false, densa: true,
    vazio: 'O checklist desta tese aparece aqui com os documentos que a parceira anexou no Portal.',
  });
}
function cartaoDoChecklist(titulo, sub) {
  const d = caso().docs || { total: 0, resolvidos: 0 };
  return ui.cartao({
    titulo, sub,
    acoes: d.total ? ui.chip(`${d.resolvidos} de ${d.total} resolvidos`, d.resolvidos === d.total ? 'verde' : 'laranja') : null,
    corpo: ui.pilha([d.total ? ui.progresso(d.resolvidos, d.total, d.resolvidos === d.total ? 'verde' : 'laranja') : '', checklist()]),
  });
}
function secaoDocumentos() {
  const listadas = p.arquivos || [], envio = p.envio || [];
  const nomes = listadas.map((x) => x.categoria).concat(envio.filter((x) => !listadas.some((l) => l.categoria === x)));
  const blocos = nomes.map((nome) => {
    const arquivos = (listadas.find((x) => x.categoria === nome) || { arquivos: [] }).arquivos;
    return H`<section class="pastas-drive"><h3><span>${nome} (${arquivos.length})</span>${envio.includes(nome) ? ui.botao({ rotulo: 'Anexar', icone: 'anexo', pequeno: true, acao: 'pastas.anexar', dados: { categoria: nome }, titulo: `Anexar ${nome === 'Peças do escritório' ? 'PDF ou Word' : 'PDF'} em "${nome}"` }) : ''}</h3>
      ${arquivos.length ? ui.tabela({
        colunas: [{ rotulo: 'Arquivo', celula: baixarArquivo }, { rotulo: 'Tamanho', alinhar: 'direita', celula: (a) => fmt.tamanho(a.tamanho) }, { rotulo: 'Em', alinhar: 'direita', celula: (a) => fmt.dataHora(a.em) }],
        linhas: arquivos, densa: true, altura: 320,
      }) : H`<p class="dx-mt dx-pq">Nenhum arquivo nesta categoria.</p>`}</section>`;
  });
  const drive = ui.cartao({
    titulo: 'Pasta do caso no Drive',
    sub: 'Os arquivos ficam no Drive do Bitrix24 e só saem por aqui, depois de o CRM conferir que são deste caso.',
    corpo: blocos.length ? H`${blocos}` : ui.vazio('A pasta do caso no Drive nasce com os documentos que a parceira envia pelo Portal. Ela aparece aqui separada por categoria: pedido da parceira, retornos, juízo e decisões, protocolos e peças do escritório.', { icone: 'pasta' }),
  });
  return ui.pilha([cartaoDoChecklist('Checklist de documentos', 'Item a item, como a parceira entregou no Portal.'), drive]);
}

// Os dias até o protocolo são parâmetro do escritório ([DIAS] no PDF): enquanto a diretoria não grava o número em Parâmetros,
// vale o padrão do sistema, mostrado entre colchetes.
const diasDoAceite = (a) => (a.diasProtocolo == null ? '[DIAS]' : a.diasDefinido === false ? `[${a.diasProtocolo}]` : String(a.diasProtocolo));
function secaoConferir() {
  const c = caso(), a = p.apoio || {};
  const conferencia = cartaoDoChecklist('Conferência da pasta', 'Abra cada documento e confira se está legível, completo e dentro da validade antes de decidir.');
  if (!(pode('aceitar-pasta') || pode('devolver-pasta') || pode('reprovar'))) {
    const feito = c.aceiteEm ? ` A pasta foi aceita em ${fmt.dataHora(c.aceiteEm)}${c.limiteProtocolo ? `, com limite de protocolo em ${fmt.data(c.limiteProtocolo)}` : ''}.` : '';
    return ui.pilha([ui.nota(`A conferência vale na etapa "Com o advogado · conferência", pelo advogado do caso ou pela coordenação técnica. Esta pasta está em "${c.etapa}".${feito}`, 'cinza'), conferencia]);
  }
  const dias = diasDoAceite(a);
  const limite = a.limitePrevisto ? fmt.data(a.limitePrevisto) : `hoje + ${dias} dias úteis`;
  const padrao = a.diasDefinido === false ? ' O número entre colchetes é o padrão do sistema: a diretoria ainda não o definiu em Parâmetros.' : '';
  const decisao = ui.cartao({
    titulo: 'Decisão da conferência',
    corpo: H`<div class="pastas-acoes">
      ${pode('aceitar-pasta') ? H`<div class="pastas-acao"><p><b>Aceitar a pasta</b>Limite de protocolo: ${limite} (${a.pelaDefesa ? `o prazo da defesa, que vence antes de ${dias} dias úteis` : `${dias} dias úteis a partir de hoje`}). Nasce o prazo "${a.prazoDoAceite || 'Petição inicial'}" para ${c.advogado || 'o advogado do caso'}.${padrao}</p>${ui.botao({ rotulo: 'Aceitar', icone: 'check', tipo: 'verde', acao: 'pastas.acao', dados: { acao: 'aceitar-pasta' } })}</div>` : ''}
      ${pode('devolver-pasta') ? H`<div class="pastas-acao"><p><b>Devolver à parceira</b>${c.parceira ? `A orientação vai para ${c.parceira} complementar os documentos pelo Portal.` : 'Caso sem parceira: a orientação não chega a ninguém pelo Portal.'}</p>${ui.botao({ rotulo: 'Devolver', icone: 'seta', acao: 'pastas.acao', dados: { acao: 'devolver-pasta' } })}</div>` : ''}
      ${pode('reprovar') ? H`<div class="pastas-acao"><p><b>Reprovar</b>O caso não segue. O motivo fica no histórico${c.parceira ? ' e vai para a parceira' : ''}.</p>${ui.botao({ rotulo: 'Reprovar', icone: 'fechar', tipo: 'perigo', acao: 'pastas.acao', dados: { acao: 'reprovar' } })}</div>` : ''}
    </div>`,
  });
  return ui.pilha([conferencia, decisao]);
}

/* ───── Jurisprudências, processo, chamados, anotações ───── */

function secaoJurisprudencias() {
  const c = caso(), j = p.jurisprudencias;
  const acervo = ui.botao({ rotulo: 'Abrir no acervo', icone: 'externo', pequeno: true, href: DX.rota('acervo', 'jurisprudencias', { busca: c.tese }) });
  let corpo;
  if (j === null || j === undefined) corpo = ui.vazio('Seu perfil não tem o acervo de jurisprudências.', { icone: 'cadeado' });
  else if (j.indisponivel) corpo = ui.erro('Não deu para ler o acervo de jurisprudências no Bitrix24 agora.', { titulo: 'Acervo indisponível' });
  else if (!j.itens || !j.itens.length) corpo = ui.vazio(`Nenhuma jurisprudência da tese "${c.tese || 'sem tese'}" no acervo ainda. Elas ficam no Drive, em Jurisprudências › ${c.tese || '…'}, e quem cuida do acervo anexa por "Jurisprudências e modelos".`, { icone: 'balanca' });
  else corpo = ui.tabela({ colunas: [{ rotulo: 'Jurisprudência', chave: 'nome', forte: true }, { rotulo: 'No acervo desde', alinhar: 'direita', celula: (x) => fmt.data(x.em) }], linhas: j.itens, altura: false });
  return ui.cartao({ titulo: `Jurisprudências · ${c.tese || 'sem tese'}`, sub: 'Do acervo do escritório, para a tese deste caso.', acoes: j && !j.indisponivel ? acervo : null, corpo });
}

function secaoProcesso() {
  const c = caso();
  const acoes = ['protocolar', 'movimentar', 'encerrar', 'corrigir-processo', 'reabrir-caso'].filter(pode).map((a) => botaoDaAcao(a, { pequeno: true }));
  const dados = c.processo
    ? ui.fatos([
      { rotulo: 'Número do processo', valor: c.processo }, { rotulo: 'Tribunal e vara', valor: c.tribunal }, { rotulo: 'Parte contrária', valor: c.parteContraria },
      { rotulo: 'Fase', valor: c.fase, sub: c.faseDetalhe || null }, { rotulo: 'Fase desde', valor: c.faseEm ? fmt.dataHora(c.faseEm) : '' },
      { rotulo: 'Protocolado em', valor: c.protocoladoEm ? fmt.dataHora(c.protocoladoEm) : '' }, { rotulo: 'Última movimentação', valor: c.ultimaMovimentacao ? fmt.data(c.ultimaMovimentacao) : '' },
      { rotulo: 'Valor da causa', valor: c.valorCausa ? fmt.dinheiro(c.valorCausa) : '' },
      c.etapaTipo !== 'A' || c.motivoEncerramento ? { rotulo: 'Resultado', valor: c.resultado, sub: c.motivoEncerramento || null } : null,
    ])
    : ui.vazio(pode('protocolar') ? 'A peça ainda não foi protocolada. Depois do protocolo, registre aqui o número do processo (CNJ) e o tribunal: a fase e as movimentações passam a ser acompanhadas nesta seção.' : `O processo aparece aqui depois do protocolo: número, tribunal e vara, fase e movimentações. Esta pasta está em "${c.etapa}".`, { icone: 'balanca' });
  const movs = (p.movimentacoes || []).slice().reverse().map((e) => ({ quando: e.quando, titulo: e.quem ? H`${e.titulo} <span class="pastas-quem">· ${e.quem}</span>` : e.titulo, texto: e.texto }));
  return ui.pilha([
    ui.cartao({ titulo: 'Processo', acoes: acoes.length ? ui.fila(acoes) : null, corpo: dados }),
    ui.cartao({ titulo: 'Movimentações', sub: 'Da mais recente para a mais antiga.', corpo: ui.linhaTempo(movs, { vazio: 'As movimentações do processo aparecem aqui: protocolo, mudanças de fase e decisões registradas pela equipe.' }) }),
  ]);
}

function secaoChamados() {
  const lista2 = p.chamados || [], ch = p.chamado;
  const tabela = ui.cartao({
    titulo: 'Chamados da parceira',
    sub: 'O que a parceira perguntou sobre este caso pelo Portal. A resposta vai para ela, lá.',
    corpo: ui.tabela({
      colunas: [
        { rotulo: 'Chamado', forte: true, celula: (x) => x.numero, sub: 'assunto' },
        { rotulo: 'Destino', chave: 'destino' },
        { rotulo: 'Etapa', celula: (x) => ui.chip(x.etapa, x.etapaTipo === 'A' ? 'laranja' : x.etapaTipo === 'G' ? 'verde' : 'cinza') },
        { rotulo: 'Aberto', celula: (x) => fmt.dataHora(x.abertoEm), sub: 'abertoPor' },
        { rotulo: '1ª resposta', celula: (x) => (x.primeiraResposta ? fmt.dataHora(x.primeiraResposta) : '') },
      ],
      linhas: lista2,
      linha: (x) => ({ acao: 'pastas.chamado', dados: { id: x.id }, forte: ch && ch.id === x.id }),
      vazio: 'Nenhum chamado da parceira sobre este caso. Quando ela abrir um chamado pelo Portal ligado a este caso, ele aparece aqui para responder e resolver.',
    }),
  });
  if (!ch) return tabela;
  const conversa = ch.conversa.map((m) => ({ de: m.de === 'parceira' ? 'cliente' : 'humano', texto: m.texto, quando: m.quando, quem: m.quem || (m.de === 'parceira' ? 'Parceira' : 'DEXSATA') }));
  const aberto = ui.cartao({
    id: 'pastas-chamado',
    titulo: `${ch.numero} · ${ch.assunto}`,
    sub: DX.juntar([`aberto por ${ch.abertoPor || 'parceira'} em ${fmt.dataHora(ch.abertoEm)}`, ch.responsavel ? `responsável: ${ch.responsavel}` : ''], ' · '),
    acoes: H`${ui.chip(ch.etapa, ch.emAberto ? 'laranja' : 'verde')}${ch.emAberto ? ui.botao({ rotulo: 'Resolver', icone: 'check', pequeno: true, acao: 'pastas.chamado-resolver', dados: { chamado: ch.id }, confirma: 'Marcar este chamado como resolvido? A parceira vê no Portal.' }) : ''}`,
    corpo: ui.pilha([
      ui.conversa(conversa, { rotulo: `Conversa do chamado ${ch.numero}`, vazio: 'Sem mensagens neste chamado.', dias: false, altura: 360 }),
      ch.emAberto ? H`<form data-f="pastas.chamado-responder" class="dx-pilha">
        ${ui.campo({ tipo: 'oculto', nome: 'chamado', valor: ch.id })}
        ${ui.campo({ rotulo: 'Responder à parceira', nome: 'texto', tipo: 'area', obrigatorio: true, min: 2, max: 4000, linhas: 3 })}
        ${ui.fila([ui.botao({ rotulo: 'Enviar resposta', tipo: 'primario', icone: 'enviar', enviar: true })], { fim: true })}
      </form>` : H`<p class="dx-mt dx-pq">Chamado fechado: não recebe mais resposta.</p>`,
    ]),
  });
  return ui.pilha([tabela, aberto]);
}

function secaoAnotacoes() {
  const itens = (p.anotacoes || []).map((a) => ({ quando: a.quando, titulo: a.quem || 'Equipe', texto: a.texto }));
  const form = p.pode.editar ? H`<form data-f="pastas.anotar" class="dx-pilha">
    ${ui.campo({ rotulo: 'Nova anotação', nome: 'texto', tipo: 'area', obrigatorio: true, min: 3, max: 4000, linhas: 3, dica: 'O que a equipe precisa saber sobre este caso…' })}
    ${ui.fila([ui.botao({ rotulo: 'Salvar anotação', tipo: 'primario', icone: 'lapis', enviar: true })], { fim: true })}
  </form>` : '';
  return ui.cartao({
    titulo: 'Anotações internas',
    sub: 'Só a equipe DEXSATA vê. Nunca aparecem para a parceira nem para o cliente.',
    corpo: ui.pilha([form, ui.linhaTempo(itens, { vazio: 'Nenhuma anotação interna neste caso. Use para o que a equipe precisa saber e a parceira não: combinados com o cliente, estratégia, alertas.' })]),
  });
}

const SECAO = {
  resumo: secaoResumo, prazos: secaoPrazos, documentos: secaoDocumentos, historico: () => H`${cartaoDaParceira()}<div id="pastas-hist">${cartaoDoHistorico()}</div>`, ia: secaoIa,
  jurisprudencias: secaoJurisprudencias, processo: secaoProcesso, chamados: secaoChamados, anotacoes: secaoAnotacoes, conferir: secaoConferir,
};

function telaPasta(secao) {
  return H`${cabecalhoDaPasta(secao)}
  <div class="pastas-corpo">${menuDaPasta(secao)}<div class="dx-pilha">${SECAO[secao]()}</div></div>
  ${p.ia && secao !== 'ia' ? cartaoDaConversa(p.ia) : ''}`;
}

function naoEncontrada() {
  return H`${ui.cabecalho({ trilha: [{ rotulo: 'Pastas dos clientes', href: DX.rota('pastas') }, { rotulo: 'Pasta do cliente' }], titulo: 'Pasta não encontrada' })}
  ${ui.cartao({ corpo: ui.vazio(DX.nivel('indicacoes') === 'proprios'
    ? 'Esta pasta não existe ou não está com você: ela pode ter sido redistribuída a outro advogado.'
    : 'Esta pasta não existe ou não é do funil Indicações. Confira o endereço ou procure o cliente na lista.', { icone: 'pasta', acoes: ui.botao({ rotulo: 'Ver as pastas', tipo: 'primario', href: DX.rota('pastas') }) }) })}`;
}

DX.tela('pasta', {
  titulo: 'Pasta do cliente',
  menu: 'pastas',
  abrir: async ({ args, q }) => {
    const id = String(args[0] || '');
    const secao = VALIDAS.includes(args[1]) ? args[1] : 'historico';
    if (!/^[1-9]\d{0,14}$/.test(id)) return naoEncontrada();
    let r;
    try {
      r = await DX.api(DX.url('/api/pastas/abrir', { id, secao, chamado: /^[1-9]\d{0,14}$/.test(String(q.chamado || '')) ? q.chamado : '' }));
    } catch (e) {
      if (e.status === 404 || e.status === 400) return naoEncontrada();
      if (e.status === 403) return semAcesso();
      throw e;
    }
    if (r.trabalhista) { DX.ir(DX.rota('trabalhista', r.id), { trocar: true }); return H`<p class="dx-mt">Abrindo a pasta trabalhista…</p>`; }
    if (!p || p.id !== r.id) { filtroHist = ''; histInteiro = false; }
    p = r;
    DX.titulo(`${p.caso.cliente || p.caso.numero} · Pasta do cliente`);
    return telaPasta(secao);
  },
});

/* ───── ações da pasta ───── */

const recarregar = () => DX.recarregar();
const pendencias = (r) => ((r && r.avisos) || []).forEach((a) => DX.aviso(a, true));

DX.acao('pastas.historico', ({ id }) => { filtroHist = id || ''; histInteiro = false; DX.montar('#pastas-hist', cartaoDoHistorico()); });
DX.acao('pastas.historico-inteiro', () => { histInteiro = true; DX.montar('#pastas-hist', cartaoDoHistorico()); });
DX.acao('pastas.prazo', ({ id }) => DX.ir(DX.rota('prazo', id)));
DX.acao('pastas.chamado', ({ id }) => DX.ir(DX.rota('pasta', p.id, 'chamados', { chamado: id })));
DX.acao('pastas.baixar', ({ arquivo }) => DX.baixar(DX.url('/api/pastas/arquivo', { id: p.id, arquivo })));
DX.acao('pastas.baixar-diligencia', ({ diligencia, n }) => DX.baixar(DX.url('/api/pastas/diligencia-arquivo', { id: p.id, diligencia, n })));

DX.acao('pastas.anexar', async ({ categoria }) => {
  const word = categoria === 'Peças do escritório';
  const a = await DX.arquivo({ aceitar: word ? '.pdf,.docx' : '.pdf', maxMB: 10 });
  if (!a) return;
  await DX.api('/api/pastas/enviar', { id: p.id, categoria, nome: a.nome, base64: a.base64 });
  DX.aviso(`${a.nome} anexado em "${categoria}".`);
  await recarregar();
});

// Corpo das transições: cada uma vira um formulário curto; o servidor confere tudo de novo.
async function transitar(acao, dados) {
  const r = await DX.api('/api/pastas/transicao', { id: p.id, acao, dados });
  return r;
}
function concluir(r, texto) {
  DX.aviso(texto || `Feito. A pasta está em "${r.etapa}".`);
  pendencias(r);
  return recarregar();
}
const advogadoComCarga = (x) => ({ valor: x.id, rotulo: x.nome, sub: `${fmt.plural(x.abertos, 'prazo em curso', 'prazos em curso')}${x.atrasados ? ` · ${x.atrasados} em atraso` : ''}` });
// Texto puro: entra em `…` dos formulários, que escapam uma vez só (com DX.juntar, o nome "A & B" apareceria "A &amp; B").
const linhaDoCaso = () => DX.juntarTexto([caso().numero, caso().cliente], ' · ');

// Encerrar e reprovar: os prazos em curso e as diligências abertas vão junto, se a caixa ficar marcada.
function caixaDosPrazos() {
  const e = (p.apoio || {}).emAberto || {}, tem = [e.prazos ? fmt.plural(e.prazos, 'prazo em aberto', 'prazos em aberto') : '', e.diligencias ? fmt.plural(e.diligencias, 'diligência da parceira aberta', 'diligências da parceira abertas') : ''].filter(Boolean);
  return tem.length ? [{ nome: 'cancelarPrazos', tipo: 'caixa', valor: true, rotulo: `Cancelar também: ${tem.join(' e ')}`, ajuda: 'Vai com o mesmo motivo. Desmarcada, ficam como estão.' }] : [];
}
const campoMotivo = (rotulo, daParceira) => ({ nome: 'motivo', rotulo, tipo: 'area', obrigatorio: true, min: 10, max: 500, linhas: 3, ajuda: daParceira && caso().parceira ? 'A parceira recebe o motivo no Portal.' : null });
const FORMULARIOS = {
  cancelar: () => ({
    titulo: 'Cancelar indicação', botao: 'Cancelar indicação', perigo: true, texto: `${linhaDoCaso()}. O pedido sai da fila e não volta.`,
    campos: [campoMotivo('Motivo do cancelamento', true)], enviar: (v) => transitar('cancelar', { motivo: v.motivo }),
  }),
  'desfazer-anuencia': () => ({
    titulo: 'Desfazer anuência', botao: 'Desfazer anuência', perigo: true, texto: `${linhaDoCaso()}. O pedido volta para "Aguardando anuência do cliente".`,
    campos: [campoMotivo('Motivo')], enviar: (v) => transitar('desfazer-anuencia', { motivo: v.motivo }),
  }),
  'corrigir-orcamento': () => ({
    titulo: 'Corrigir valor do orçamento', botao: 'Corrigir valor',
    texto: `${linhaDoCaso()}. Valor atual: ${fmt.dinheiro((caso().orcamento || {}).valor)}. A parceira é avisada do valor novo no Portal.`,
    campos: [{ nome: 'valor', rotulo: 'Valor correto', tipo: 'dinheiro', obrigatorio: true, min: 0.01, max: 1e9 }],
    enviar: (v) => transitar('corrigir-orcamento', { valor: v.valor }), feito: () => 'Valor do orçamento corrigido.',
  }),
  'corrigir-processo': () => ({
    titulo: 'Corrigir número do processo', botao: 'Corrigir número', texto: `${linhaDoCaso()}. Número atual: ${caso().processo}.`,
    campos: [{ nome: 'processo', rotulo: 'Número correto (CNJ)', obrigatorio: true, max: 30, dica: '0000000-00.0000.0.00.0000' }],
    enviar: (v) => transitar('corrigir-processo', { processo: v.processo }), feito: () => 'Número do processo corrigido.',
  }),
  'reabrir-caso': () => ({
    titulo: 'Reabrir caso', botao: 'Reabrir caso', texto: `${linhaDoCaso()} está em "${caso().etapa}". O caso volta a andar${caso().parceira ? ' e a parceira é avisada' : ''}. Os prazos cancelados não voltam: crie os que forem precisos.`,
    campos: [campoMotivo('Motivo')], enviar: (v) => transitar('reabrir-caso', { motivo: v.motivo }), feito: (r) => `Caso reaberto: ele está em "${r.etapa}".`,
  }),
  anuencia() {
    const c = caso(), opcoes = [];
    if (pode('anuencia-sim')) opcoes.push({ valor: 'anuencia-sim', rotulo: '1 - SIM', sub: c.comOrcamento ? 'autoriza a ação: o pedido segue para a precificação' : 'autoriza a ação: o pedido segue para a distribuição' });
    if (pode('anuencia-nao')) opcoes.push({ valor: 'anuencia-nao', rotulo: '2 - NÃO', sub: 'o pedido fica pendente e a parceira é avisada' });
    return {
      titulo: 'Registrar resposta do cliente', botao: 'Registrar resposta',
      campos: [
        { nome: 'resposta', rotulo: 'O que o cliente respondeu', tipo: 'escolha', obrigatorio: true, opcoes, valor: opcoes.length === 1 ? opcoes[0].valor : '' },
        { nome: 'como', rotulo: 'Como respondeu', tipo: 'area', max: 1000, linhas: 3, dica: 'Por onde, quando e com que palavras. Ex.: confirmou por telefone à coordenação às 9h12.', ajuda: 'Obrigatório no SIM (pelo menos 10 caracteres): é a prova da anuência e fica no histórico.' },
      ],
      enviar: (v) => {
        if (v.resposta === 'anuencia-sim' && String(v.como || '').trim().length < 10) throw new Error('No SIM, descreva como o cliente respondeu (pelo menos 10 caracteres).');
        return transitar(v.resposta, { como: v.como });
      },
      feito: (r, v) => (v.resposta === 'anuencia-sim' ? `Anuência registrada: o pedido seguiu para "${r.etapa}".` : 'Resposta NÃO registrada: o pedido fica pendente até o cliente esclarecer.'),
    };
  },
  precificar: () => ({
    titulo: 'Precificar', botao: 'Enviar orçamento',
    texto: `${linhaDoCaso()}. A parceira recebe o valor no Portal para aprovar ou recusar.`,
    campos: [{ nome: 'valor', rotulo: 'Valor do orçamento', tipo: 'dinheiro', obrigatorio: true, min: 0.01, max: 1e9 }],
    enviar: (v) => transitar('precificar', { valor: v.valor }),
  }),
  distribuir: () => ({
    titulo: 'Distribuir', botao: 'Distribuir',
    texto: `${linhaDoCaso()}. O advogado escolhido recebe a pasta para conferir os documentos.`,
    campos: [{ nome: 'advogadoId', rotulo: 'Advogado', tipo: 'escolha', obrigatorio: true, colunas: 1, opcoes: ((p.apoio || {}).advogados || []).map(advogadoComCarga) }],
    enviar: (v) => transitar('distribuir', { advogadoId: v.advogadoId }),
  }),
  redistribuir: () => ({
    titulo: 'Redistribuir', botao: 'Redistribuir',
    texto: `${linhaDoCaso()} está com ${caso().advogado || 'ninguém'}. Os prazos abertos do caso passam ao novo advogado.`,
    campos: [{ nome: 'advogadoId', rotulo: 'Novo advogado', tipo: 'escolha', obrigatorio: true, colunas: 1, opcoes: ((p.apoio || {}).advogados || []).filter((x) => x.id !== caso().advogadoId).map(advogadoComCarga) }],
    enviar: (v) => transitar('redistribuir', { advogadoId: v.advogadoId }),
  }),
  'devolver-pasta': () => ({
    titulo: 'Devolver à parceira', botao: 'Devolver',
    texto: caso().parceira ? `A orientação vai para ${caso().parceira} no Portal, na conversa do caso.` : 'Este caso não tem parceira: a orientação fica só no histórico.',
    campos: [{ nome: 'orientacao', rotulo: 'Orientação para a parceira', tipo: 'area', obrigatorio: true, min: 10, max: 2000, linhas: 5, dica: 'O que falta ou precisa ser refeito. Ex.: o comprovante de residência está ilegível; enviar outro dos últimos 90 dias.' }],
    enviar: (v) => transitar('devolver-pasta', { orientacao: v.orientacao }),
  }),
  reprovar: () => ({
    titulo: 'Reprovar', botao: 'Reprovar', perigo: true,
    texto: `${linhaDoCaso()}. O caso não segue.`,
    campos: [{ nome: 'motivo', rotulo: 'Motivo da reprovação', tipo: 'area', obrigatorio: true, min: 10, max: 500, linhas: 4, ajuda: caso().parceira ? 'A parceira recebe o motivo no Portal.' : null }, ...caixaDosPrazos()],
    enviar: (v) => transitar('reprovar', { motivo: v.motivo, cancelarPrazos: !!v.cancelarPrazos }),
  }),
  protocolar: () => ({
    titulo: 'Registrar protocolo', botao: 'Registrar protocolo',
    texto: linhaDoCaso(),
    campos: [
      { nome: 'processo', rotulo: 'Número do processo (CNJ)', obrigatorio: true, max: 30, dica: '0000000-00.0000.0.00.0000' },
      { nome: 'tribunal', rotulo: 'Tribunal e vara', obrigatorio: true, min: 2, max: 160, valor: caso().tribunal, dica: 'Ex.: TJRS · 3ª Vara Cível de Porto Alegre' },
    ],
    enviar: (v) => transitar('protocolar', { processo: v.processo, tribunal: v.tribunal }),
  }),
  movimentar: () => {
    const c = caso();
    return {
      titulo: 'Movimentar fase', botao: 'Registrar movimentação',
      texto: linhaDoCaso(),
      campos: [
        { nome: 'fase', rotulo: 'Fase', tipo: 'selecao', obrigatorio: true, opcoes: (p.apoio || {}).fases || [], valor: c.fase },
        { nome: 'detalhe', rotulo: 'O que aconteceu', max: 500, dica: 'Ex.: liminar deferida' },
        { nome: 'tribunal', rotulo: 'Tribunal e vara', max: 160, valor: c.tribunal },
        { nome: 'parteContraria', rotulo: 'Parte contrária', max: 160, valor: c.parteContraria },
        { nome: 'valorCausa', rotulo: 'Valor da causa', tipo: 'dinheiro', min: 0.01, max: 1e9, valor: c.valorCausa ? fmt.numero(c.valorCausa) : '' },
      ],
      enviar: (v) => transitar('movimentar', { fase: v.fase, detalhe: v.detalhe, tribunal: v.tribunal, parteContraria: v.parteContraria, valorCausa: v.valorCausa }),
    };
  },
  encerrar: () => ({
    titulo: 'Encerrar caso', botao: 'Encerrar caso', perigo: true,
    texto: linhaDoCaso(),
    campos: [
      { nome: 'resultado', rotulo: 'Resultado', tipo: 'escolha', obrigatorio: true, opcoes: [
        { valor: 'Com êxito', sub: 'encerrada com êxito' }, { valor: 'Acordo', sub: 'encerrada com êxito' },
        { valor: 'Sem êxito', sub: 'encerrada sem êxito' }, { valor: 'Sem resultado', sub: 'encerrada sem êxito' }] },
      { nome: 'motivo', rotulo: 'Motivo do encerramento', tipo: 'area', obrigatorio: true, min: 10, max: 500, linhas: 3 },
      ...caixaDosPrazos(),
    ],
    enviar: (v) => transitar('encerrar', { exito: v.resultado === 'Com êxito' || v.resultado === 'Acordo', resultado: v.resultado, motivo: v.motivo, cancelarPrazos: !!v.cancelarPrazos }),
  }),
};

DX.acao('pastas.acao', async ({ acao }) => {
  if (!p) return;
  if (acao === 'aceitar-pasta') {
    const a = p.apoio || {}, dias = diasDoAceite(a);
    const limite = a.limitePrevisto ? fmt.data(a.limitePrevisto) : `hoje + ${dias} dias úteis`;
    const ok = await DX.confirmar(`Aceitar a pasta de ${caso().cliente || caso().numero}? O limite de protocolo fica em ${limite} e nasce o prazo "${a.prazoDoAceite || 'Petição inicial'}" para ${caso().advogado || 'o advogado do caso'}.`, { titulo: 'Aceitar a pasta', botao: 'Aceitar a pasta' });
    if (!ok) return;
    const r = await transitar('aceitar-pasta', {});
    await concluir(r, `Pasta aceita: ela está em "${r.etapa}".`);
    return;
  }
  const montar = FORMULARIOS[acao];
  if (!montar) return;
  const f = montar();
  let feito = null;
  const v = await DX.perguntar(f.titulo, f.campos, { botao: f.botao, texto: f.texto, perigo: f.perigo, enviar: async (valores) => { feito = await f.enviar(valores); } });
  if (!v || !feito) return;
  await concluir(feito, f.feito ? f.feito(feito, v) : null);
});

DX.acao('pastas.contato', async () => {
  let r = null;
  const c = caso(), v = await DX.perguntar('Corrigir contato', [
    { nome: 'telefone', rotulo: 'Telefone (WhatsApp), com DDD', tipo: 'tel', max: 24, valor: c.telefone ? fmt.telefone(c.telefone) : '' },
    { nome: 'email', rotulo: 'E-mail', max: 120, valor: c.email || '' },
  ], {
    botao: 'Corrigir contato', texto: `${linhaDoCaso()}. O telefone e o e-mail corrigidos passam a ser os principais do cliente, em todos os casos dele. Campo em branco fica como está.`,
    enviar: async (x) => { r = await DX.api('/api/pastas/contato', { id: p.id, telefone: x.telefone, email: x.email }); },
  });
  if (!v || !r) return;
  DX.aviso(r.mudou ? 'Contato corrigido.' : 'Nada mudou: o contato já era esse.');
  pendencias(r);
  await recarregar();
});
DX.acao('pastas.prazo-novo', async () => {
  const c = caso(), advs = (p.apoio || {}).advogados;
  const campos = [
    { nome: 'tipo', rotulo: 'Tipo do prazo', tipo: 'selecao', obrigatorio: true, opcoes: p.tiposPrazo || [] },
    { nome: 'prioridade', rotulo: 'Prioridade', tipo: 'escolha', valor: 'P2', opcoes: [{ valor: 'P1', rotulo: 'P1 · urgente' }, { valor: 'P2', rotulo: 'P2 · normal' }, { valor: 'P3', rotulo: 'P3 · sem urgência' }] },
    advs ? { nome: 'advogadoId', rotulo: 'Advogado', tipo: 'selecao', obrigatorio: true, valor: c.advogadoId, opcoes: advs.map((x) => ({ valor: x.id, rotulo: `${x.nome} · ${fmt.plural(x.abertos, 'prazo em curso', 'prazos em curso')}` })) } : null,
    { nome: 'dataInterna', rotulo: 'Data interna', tipo: 'data', obrigatorio: true, min: DX.hoje(), ajuda: 'O dia em que a peça tem de ficar pronta.' },
    { nome: 'dataFatal', rotulo: 'Prazo fatal', tipo: 'data', min: DX.hoje(), ajuda: 'Opcional: o último dia do prazo processual.' },
  ];
  let feito = null;
  const v = await DX.perguntar('Novo prazo', campos, {
    botao: 'Criar prazo', texto: linhaDoCaso(),
    enviar: async (x) => {
      if (x.dataFatal && x.dataFatal < x.dataInterna) throw new Error('O prazo fatal não pode ser antes da data interna.');
      feito = await DX.api('/api/pastas/prazo-novo', { id: p.id, tipo: x.tipo, prioridade: x.prioridade, advogadoId: x.advogadoId, dataInterna: x.dataInterna, dataFatal: x.dataFatal });
    },
  });
  if (!v || !feito) return;
  DX.aviso(`Prazo "${v.tipo}" criado.`);
  await recarregar();
});

DX.acao('pastas.diligencia-nova', async () => {
  let feito = null;
  const v = await DX.perguntar('Criar prazo para parceira', [
    { nome: 'titulo', rotulo: 'O que pedir', obrigatorio: true, min: 5, max: 160, dica: 'Ex.: Comprovante de renda atualizado' },
    { nome: 'pedido', rotulo: 'Orientação para a parceira', tipo: 'area', obrigatorio: true, min: 10, max: 4000, linhas: 4 },
    { nome: 'itens', rotulo: 'Documentos a entregar (um por linha)', tipo: 'area', max: 2000, linhas: 3, ajuda: 'Cada linha vira um item que a parceira anexa no Portal. Até 20.' },
    { nome: 'vence', rotulo: 'Vence em', tipo: 'data', obrigatorio: true, min: DX.hoje() },
    { nome: 'prazoFatal', rotulo: 'Prazo fatal', tipo: 'data', min: DX.hoje(), ajuda: 'Opcional: a parceira não consegue pedir mais prazo além deste dia.' },
  ], {
    botao: 'Enviar à parceira', texto: `${linhaDoCaso()}. O pedido aparece para ${caso().parceira || 'a parceira'} no Portal, em "Prazos e diligências".`,
    enviar: async (x) => {
      const itens = String(x.itens || '').split('\n').map((s) => s.trim()).filter(Boolean);
      if (itens.length > 20) throw new Error('No máximo 20 documentos, um por linha.');
      feito = await DX.api('/api/pastas/diligencia-nova', { id: p.id, titulo: x.titulo, pedido: x.pedido, itens, vence: x.vence, prazoFatal: x.prazoFatal });
    },
  });
  if (!v || !feito) return;
  DX.aviso('Pedido enviado à parceira pelo Portal.');
  await recarregar();
});

DX.acao('pastas.ia-assumir', async () => {
  await DX.api('/api/pastas/ia-assumir', { id: p.id, conversa: p.ia.id });
  DX.aviso('Conversa assumida: a IA está em pausa.');
  await recarregar();
});
DX.acao('pastas.ia-devolver', async () => {
  await DX.api('/api/pastas/ia-devolver', { id: p.id, conversa: p.ia.id });
  DX.aviso('Conversa devolvida à IA.');
  await recarregar();
});
DX.form('pastas.ia-responder', async (c) => {
  // "enviada" só quando o servidor diz que mandou: a tela não promete envio que não houve
  const r = await DX.api('/api/pastas/ia-responder', { id: p.id, conversa: p.ia.id, texto: c.texto });
  DX.aviso(r.enviada === true ? 'Resposta enviada.' : 'Resposta registrada no histórico. Envie também pelo WhatsApp do escritório.');
  await recarregar();
});

DX.form('pastas.chamado-responder', async (c) => {
  await DX.api('/api/pastas/chamado-responder', { id: p.id, chamado: c.chamado, texto: c.texto });
  DX.aviso('Resposta enviada à parceira pelo Portal.');
  await recarregar();
});
DX.acao('pastas.chamado-resolver', async ({ chamado }) => {
  await DX.api('/api/pastas/chamado-resolver', { id: p.id, chamado });
  DX.aviso('Chamado resolvido.');
  await recarregar();
});

DX.form('pastas.mensagem-parceira', async (c) => {
  await DX.api('/api/pastas/mensagem-parceira', { id: p.id, texto: c.texto });
  DX.aviso('Mensagem enviada à parceira pelo Portal.');
  await recarregar();
});

DX.form('pastas.anotar', async (c) => {
  await DX.api('/api/pastas/anotar', { id: p.id, texto: c.texto });
  DX.aviso('Anotação salva. Só a equipe vê.');
  await recarregar();
});
})();
