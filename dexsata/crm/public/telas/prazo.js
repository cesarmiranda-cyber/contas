/*
 * CRM DEXSATA — módulo "prazo": #prazo/<id>/<aba>, o prazo aberto e as jurisprudências (página 12 do layout).
 * Abre com uma chamada só (GET /api/prazo/abrir). Cada botão chama um POST de /api/prazo/…; cada arquivo sai por uma rota
 * do módulo, que confere de quem ele é. O que não existe no CRM (preencher o Word, ler o PDF do protocolo) a tela não promete.
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui, fmt = DX.fmt;

DX.css(`
.prazo-quebra { flex-basis: 100%; height: 0; }
.prazo-botoes { margin-top: 12px; }
.prazo-abas .dx-abas-i.tom:not(.on) { background: var(--t2); border-color: var(--t3); color: var(--tt); }
.prazo-h3 { margin: 16px 0 6px; color: var(--nv); font-size: 14px; line-height: 1.3; font-weight: 700; }
.prazo-eventos .dx-tempo.linhas > li { grid-template-columns: 96px minmax(0, 1fr); padding: 4px 0; border-bottom: 0; }
.prazo-eventos .dx-tempo-c p { margin: 0; color: var(--tx); font-size: 13.5px; }
.prazo-linhas { margin: 0; padding: 0; list-style: none; }
.prazo-linhas > li { display: flex; align-items: center; justify-content: space-between; gap: 4px 10px; min-height: 36px; padding: 3px 0; border-bottom: 1px solid var(--ln2); }
.prazo-linhas > li:last-child { border-bottom: 0; }
.prazo-linhas .dx-bt { flex: none; }
.prazo-nome { flex: 1 1 auto; min-width: 0; color: var(--tx); font-size: 14px; line-height: 1.4; overflow-wrap: anywhere; }
.prazo-nome b { color: var(--nv); }
.prazo-nome small { color: var(--mt); font-size: 12.5px; }
.prazo-nome small::before { content: " · "; }
.prazo-nome small.so::before { content: none; }
.prazo-filtro { max-width: 100%; color: var(--mt); font-size: 12.5px; line-height: 1.4; text-align: right; }
.prazo-busca { display: flex; align-items: flex-start; gap: 8px; margin-top: 12px; }
.prazo-busca .dx-campo { flex: 1 1 auto; min-width: 0; }
.prazo-regra { margin: 10px 0 0; color: var(--mt); font-size: 12.5px; }
.prazo-modelos { display: grid; gap: 10px; }
.prazo-modelo { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; padding: 12px 14px; border: 1px solid var(--ln); border-radius: 10px; background: #fff; }
.prazo-modelo.primeiro { border: 2px solid var(--az); background: #f4f7fe; }
.prazo-modelo > .dx-chip { min-width: 48px; justify-content: center; }
.prazo-modelo-t { flex: 1 1 260px; min-width: 0; }
.prazo-modelo-t b { display: block; color: var(--nv); line-height: 1.35; overflow-wrap: anywhere; }
.prazo-modelo-t small { display: block; color: var(--mt); font-size: 13px; line-height: 1.4; }
.prazo-acoes { display: grid; gap: 10px; }
.prazo-acoes .dx-bt { justify-content: flex-start; min-height: 40px; text-align: left; white-space: normal; }
.prazo-acao small { display: block; margin: 4px 2px 0; color: var(--mt); font-size: 12px; line-height: 1.35; }
.prazo-consultas { display: grid; gap: 8px; }
.dx-cartao.prazo-cumprir { border: 1.5px solid var(--az); }
.prazo-cumprir form { --dx-vao: 12px; }
.prazo-zona { display: grid; justify-items: center; gap: 3px; width: 100%; padding: 16px 14px; border: 1.5px dashed #98a2b3; border-radius: 10px; background: #fff;
  color: var(--tx); font: inherit; text-align: center; cursor: pointer; transition: border-color .12s ease, background .12s ease; }
.prazo-zona b { color: var(--nv); font-size: 14px; }
.prazo-zona small { color: var(--mt); font-size: 12.5px; line-height: 1.35; }
.prazo-zona:hover, .prazo-zona.sobre { border-color: var(--az); background: #f4f7fe; }
.prazo-zona.cheia { display: flex; align-items: center; gap: 10px; text-align: left; border-style: solid; border-color: var(--vd3); background: var(--vd2); cursor: default; }
.prazo-zona.cheia > div { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.prazo-zona.cheia small { display: block; }
.prazo-zona .dx-ic { flex: none; width: 22px; height: 22px; color: var(--vd); }
.prazo-fio { margin: 2px 0; border: 0; border-top: 1px solid var(--ln2); }
.prazo-cumprir textarea { min-height: 58px; }
.prazo-cumprir .dx-caixa { padding: 2px 0; border: 0; background: none; }
/* como no layout: enquanto falta o comprovante, o botão fica cinza (desligado), não azul apagado */
.prazo-cumprir .dx-bt.p:disabled { background: var(--ln); border-color: var(--ln); color: var(--mt); opacity: 1; }
.prazo-envio { display: flex; align-items: flex-start; flex-wrap: wrap; gap: 8px; }
.prazo-envio .dx-campo { min-width: 200px; }
.prazo-conversas { display: grid; gap: var(--dx-vao); }
`);

const ABAS = [['resumo', 'Resumo'], ['fase', 'Fase processual'], ['historico', 'Histórico completo'], ['documentos', 'Documentos'],
  ['modelos', 'Modelos de peça'], ['jurisprudencias', 'Jurisprudências'], ['ia', 'IA · conversas']];
const TIPOS = { processo: 'Processo', prazo: 'Prazo', coordenador: 'Coordenação', parceira: 'Parceira', documento: 'Documentos', cliente: 'Cliente', sistema: 'Sistema', ia: 'IA' };
const ESTADO_IA = { ativa: 'IA conduzindo', aguarda_humano: 'aguarda um humano', humano: 'com um humano', encerrada: 'encerrada' };
const STATUS_CONSULTA = { aguardando: ['aguardando o supervisor', 'laranja'], respondida: ['respondida', 'azul'], validada: ['validada', 'verde'] };
const MAX_MB = 10;

let d = null;            // a última resposta de /api/prazo/abrir
let anexo = null;        // comprovante escolhido para cumprir o prazo (ainda não enviado)
let semProtocolo = false;
let filtro = 'todos';    // filtro do histórico completo

const rotuloDoTipo = (t) => TIPOS[t] || (t ? t[0].toUpperCase() + t.slice(1) : 'Outros');
const semExtensao = (nome) => String(nome || '').replace(/\.(pdf|docx?)$/i, '');
const ehPdf = (nome) => /\.pdf$/i.test(String(nome || ''));
const paraPeca = () => (d.prazo.tipo ? d.prazo.tipo.toLowerCase() : 'peça');

// ---------- abertura ----------
DX.tela('prazo', {
  titulo: 'Prazo', menu: 'prazos',
  abrir: async ({ args, q }) => {
    const id = String(args[0] || '');
    if (!/^[1-9]\d{0,14}$/.test(id)) {
      return ui.vazio('Abra o prazo pela lista de prazos.', { titulo: 'Prazo não informado', acoes: ui.botao({ rotulo: 'Ir para Meus prazos', href: DX.rota('prazos') }) });
    }
    const aba = ABAS.some(([a]) => a === args[1]) ? args[1] : 'resumo';
    const busca = aba === 'jurisprudencias' ? String(q.busca || '').slice(0, 80) : '';
    let novo;
    // aba: o servidor só lê o acervo de jurisprudências na aba delas (nas outras, o que já está guardado)
    try { novo = await DX.api(DX.url('/api/prazo/abrir', { id, busca, aba: aba === 'jurisprudencias' ? aba : '' })); }
    catch (e) {
      // o servidor responde 404 tanto ao prazo que não existe quanto ao de outra pessoa: tentar de novo não adianta
      if (e && e.status === 404) return ui.vazio('Este prazo não existe ou não está na sua fila. Abra-o pela lista de prazos.', { titulo: 'Prazo não encontrado', icone: 'busca', acoes: ui.botao({ rotulo: 'Ir para Meus prazos', href: DX.rota('prazos') }) });
      throw e;
    }
    if (!d || d.prazo.id !== novo.prazo.id) { anexo = null; semProtocolo = false; filtro = 'todos'; }
    d = novo;
    if (d.acoes.ciencia) await registrarCiencia();
    DX.titulo(d.prazo.titulo);
    return tela(aba);
  },
});

// Abrir o prazo é dar ciência dele (quando quem abre é o advogado do prazo): a ciência é um POST, a leitura não muda nada.
async function registrarCiencia() {
  try {
    const r = await DX.api('/api/prazo/ciencia', { id: d.prazo.id });
    if (!r.cienciaEm) return;
    d.prazo.cienciaEm = r.cienciaEm;
    d.acoes.ciencia = false;
    const e = d.etiquetas.find((x) => x.texto === 'Ciência pendente');
    if (e) Object.assign(e, { texto: `Ciência registrada ${fmt.dataHora(r.cienciaEm)}`, tom: 'verde' });
    DX.aviso('Ciência do prazo registrada.');
  } catch (e) { /* sem a ciência a tela abre do mesmo jeito: a etiqueta continua "Ciência pendente" */ }
}

function tela(aba) {
  const p = d.prazo, j = d.jurisprudencias;
  const itens = ABAS.map(([id, rotulo]) => {
    let r = rotulo;
    if (id === 'documentos') r = `${rotulo} (${d.documentos.total})`;
    if (id === 'jurisprudencias' && j.acesso && !j.carregar) r = `${rotulo} (${j.doCaso.length})`;
    return { id, rotulo: r, href: DX.rota('prazo', p.id, id === 'resumo' ? '' : id), tom: id === 'jurisprudencias' && j.acesso && j.doCaso.length ? 'azul' : null };
  });
  const principal = { resumo: abaResumo, fase: abaFase, historico: abaHistorico, documentos: abaDocumentos, modelos: abaModelos, jurisprudencias: abaJurisprudencias, ia: abaIa }[aba]();
  return H`${cabecalho()}
    ${d.caso ? H`<div>${ui.botao({ rotulo: 'Abrir pasta completa do cliente', href: DX.rota(d.caso.trabalhista ? 'trabalhista' : 'pasta', d.caso.id) })}</div>` : ''}
    <nav class="prazo-abas" aria-label="Seções do prazo">${ui.abas(itens, aba)}</nav>
    ${ui.duas(principal, [cartaoAcoes(), cartaoCumprir(), cartaoRevisao()])}`;
}

function cabecalho() {
  const p = d.prazo;
  const chips = d.etiquetas.filter((e) => e.texto).map((e) => H`${e.quebra ? H`<span class="prazo-quebra" aria-hidden="true"></span>` : ''}${e.prioridade ? ui.prioridade(e.prioridade) : ui.chip(e.texto, e.tom)}`);
  return ui.cabecalho({ trilha: [{ rotulo: 'Meus prazos', href: DX.rota('prazos') }, { rotulo: p.titulo }], titulo: p.titulo, chips });
}

const semCaso = () => ui.cartao({ titulo: 'Caso', corpo: ui.vazio('O caso deste prazo não está mais no Bitrix24 (apagado ou fora dos funis do CRM). O prazo continua valendo: cumpra-o com a justificativa.', { titulo: 'Caso não encontrado', icone: 'alerta' }) });

// ---------- aba Resumo ----------
function abaResumo() {
  if (!d.caso) return [semCaso(), cartaoDocumentosDaPeca()];
  const r = d.resumo;
  const eventos = r.eventos.length
    ? H`<div class="prazo-eventos">${ui.linhaTempo(r.eventos.map((e) => ({ quando: e.quando, texto: DX.juntar([e.titulo, e.texto], ' · ') })))}</div>`
    : H`<p class="dx-mt dx-pq">Nada registrado no histórico deste caso ainda.</p>`;
  const resumo = ui.cartao({ titulo: 'Resumo do caso', corpo: [ui.fatos(r.fatos), H`<h3 class="prazo-h3">Últimos eventos</h3>`, eventos] });
  return [resumo, cartaoDocumentosDaPeca(), cartaoJurisprudenciasDoCaso(), cartaoModelosSugeridos()];
}

function cartaoDocumentosDaPeca() {
  const docs = d.documentos.paraPeca;
  const corpo = docs.length
    ? H`<ul class="prazo-linhas">${docs.map((a) => H`<li><span class="prazo-nome">${a.nome}<small${DX.attrs({ title: a.item || null })}>${a.origem}</small></span>${ui.botao({ rotulo: ehPdf(a.nome) ? 'Baixar PDF' : 'Baixar', tipo: 'texto', pequeno: true, acao: 'prazo.baixar', dados: { arquivo: a.id } })}</li>`)}</ul>`
    : ui.vazio(d.caso ? 'As decisões do juízo e os documentos-chave da pasta (contrato, laudo, inicial do autor) aparecem aqui assim que estiverem na pasta do caso.' : 'Sem o caso no Bitrix24 não há pasta de documentos.', { icone: 'documento' });
  return ui.cartao({ titulo: 'Documentos para esta peça', acoes: docs.length ? ui.botao({ rotulo: 'Baixar todos em PDF (.zip)', acao: 'prazo.pacote', titulo: 'Um arquivo .zip com os documentos desta lista' }) : null, corpo });
}

function linhaJuris(j, relevancia) {
  const partes = semExtensao(j.nome).split(' · ');
  // como no layout: em negrito o tribunal e o recurso; o assunto em texto comum
  const forte = partes.length >= 3 ? 2 : 1;
  const nome = partes.length > 1 ? H`<b>${partes.slice(0, forte).join(' · ')}</b> · ${partes.slice(forte).join(' · ')}` : H`<b>${partes[0]}</b>`;
  const chip = relevancia ? H`<span title="${DX.juntar(j.criterios, ' · ')}">${ui.chip(j.relevancia, j.relevancia === 'alta' ? 'verde' : 'azul')}</span>` : '';
  return H`<li><span class="prazo-nome">${nome}${!relevancia && j.categoria ? H`<small>${j.categoria}</small>` : ''}</span>${chip}${ui.botao({ rotulo: 'Baixar PDF', tipo: 'texto', pequeno: true, acao: 'prazo.jurisprudencia', dados: { arquivo: j.id } })}</li>`;
}

function formBusca(valor) {
  return H`<form data-f="prazo.buscar" class="prazo-busca" role="search" novalidate>${ui.campo({ nome: 'busca', tipo: 'busca', valor, max: 80, dica: 'Buscar no Drive de jurisprudências', atributos: { 'aria-label': 'Buscar no Drive de jurisprudências' } })}${ui.botao({ rotulo: 'Buscar', enviar: true })}</form>`;
}

function acervoVazio(classe) {
  const juris = classe === 'jurisprudencias';
  if ((juris ? d.jurisprudencias : d.modelos).indisponivel) {
    return ui.vazio('O Bitrix24 não respondeu na leitura do acervo. Tente de novo em instantes.', { titulo: 'Acervo indisponível agora', icone: 'alerta', acoes: ui.botao({ rotulo: 'Tentar de novo', icone: 'atualizar', pequeno: true, acao: 'dx.recarregar' }) });
  }
  const pasta = juris ? 'Acervo/Jurisprudências' : 'Acervo/Modelos de peça';
  const tipo = juris ? 'as decisões em PDF' : 'os modelos em Word (.docx)';
  return ui.vazio(`Para alimentar, a diretoria ou a coordenação técnica envia ${tipo} pela tela do acervo, ou coloca os arquivos no Drive do Bitrix24, na pasta ${pasta}, dentro de uma subpasta com o nome da tese.`,
    { titulo: juris ? 'O acervo de jurisprudências está vazio' : 'O acervo de modelos está vazio', icone: 'pasta', acoes: DX.pode('acervo', 'editar') ? ui.botao({ rotulo: 'Abrir o acervo', href: DX.rota('acervo', classe) }) : null });
}

function cartaoJurisprudenciasDoCaso() {
  const j = d.jurisprudencias;
  if (!j.acesso) return '';
  let corpo;
  if (j.carregar) {
    return ui.cartao({ titulo: 'Jurisprudências do caso', corpo: ui.vazio('As decisões do acervo para este caso ficam na aba Jurisprudências.', { icone: 'balanca',
      acoes: ui.botao({ rotulo: 'Ver as jurisprudências', href: DX.rota('prazo', d.prazo.id, 'jurisprudencias') }) }) });
  }
  if (!j.total) corpo = acervoVazio('jurisprudencias');
  else if (!j.doCaso.length) corpo = ui.vazio(`Nenhuma decisão na pasta da tese “${d.caso.tese || '—'}” do acervo. Busque por outros termos.`, { icone: 'busca' });
  else corpo = H`<ul class="prazo-linhas">${j.doCaso.slice(0, 3).map((x) => linhaJuris(x, true))}</ul>`;
  const filtro = j.filtro.length ? H`<span class="prazo-filtro">Drive de jurisprudências · filtro: ${j.filtro.join(' · ')}</span>` : null;
  return ui.cartao({ titulo: 'Jurisprudências do caso', acoes: filtro, corpo: [corpo, j.total ? formBusca('') : ''] });
}

function linhaModelo(m, i) {
  const tom = m.aderencia >= 90 ? 'verde' : m.aderencia >= 50 ? 'azul' : 'cinza';
  // a pasta do modelo é a tese: quando ela já está "em comum", repeti-la só alonga a linha
  const sub = DX.juntar([m.criterios.includes('tese') ? '' : m.categoria, m.criterios.length ? `em comum: ${m.criterios.join(', ')}` : 'nada em comum com este prazo', m.em ? `atualizado em ${fmt.data(m.em)}` : ''], ' · ');
  return H`<div class="${i === 0 && m.aderencia > 0 ? 'prazo-modelo primeiro' : 'prazo-modelo'}">${ui.chip(`${m.aderencia}%`, tom)}<div class="prazo-modelo-t"><b>${semExtensao(m.nome)}</b><small>${sub}</small></div>${ui.botao({ rotulo: 'Baixar Word', tipo: i === 0 && m.aderencia > 0 ? 'primario' : 'secundario', acao: 'prazo.modelo', dados: { arquivo: m.id } })}</div>`;
}

function cartaoModelosSugeridos() {
  const m = d.modelos;
  if (!m.acesso) return '';
  let sugeridos = m.total ? m.itens.filter((x) => x.aderencia >= 50).slice(0, 3) : [];
  if (m.total && !sugeridos.length) sugeridos = m.itens.filter((x) => x.aderencia > 0).slice(0, 2);
  let corpo;
  if (!m.total) corpo = acervoVazio('modelos');
  else if (!sugeridos.length) corpo = ui.vazio('Nenhum modelo do acervo tem a mesma peça, tese, tribunal ou parte deste prazo. Veja todos na aba Modelos de peça.', { icone: 'documento' });
  else corpo = H`<div class="prazo-modelos">${sugeridos.map(linhaModelo)}</div>`;
  return ui.cartao({ titulo: `Modelos sugeridos · ${d.prazo.tipo}`, sub: m.regra, corpo,
    rodape: m.total ? 'O Word sai como está no acervo: preencha nome, CPF, nº do processo, vara e advogado antes de protocolar.' : null });
}

// ---------- aba Fase processual ----------
function abaFase() {
  const c = d.caso;
  if (!c) return semCaso();
  const quando = (v) => (v ? fmt.data(v) : '—');
  const parte = c.defesa ? ['Autor da ação', c.autor] : c.trabalhista ? ['Reclamada', c.reclamada] : ['Parte contrária', c.parteContraria];
  const dados = ui.lista([
    { rotulo: 'Funil e etapa', valor: DX.juntar([c.funil, c.etapa], ' · ') },
    { rotulo: 'Fase', valor: c.fase || '—', sub: DX.juntarTexto([c.faseDetalhe, c.faseEm ? `desde ${fmt.data(c.faseEm)}` : ''], ' · ') },
    { rotulo: 'Processo', valor: c.processo || 'ainda não protocolado' },
    { rotulo: 'Tribunal e vara', valor: c.tribunal || '—' },
    { rotulo: parte[0], valor: parte[1] || '—' },
    { rotulo: 'Distribuído ao advogado em', valor: quando(c.distribuidoEm) },
    { rotulo: 'Protocolado em', valor: c.protocoladoEm ? quando(c.protocoladoEm) : c.limiteProtocolo ? `limite ${fmt.data(c.limiteProtocolo)}` : '—' },
    { rotulo: 'Última movimentação', valor: quando(c.ultimaMovimentacao) },
    { rotulo: 'Valor da causa', valor: c.valorCausa ? fmt.dinheiro(c.valorCausa) : '—' },
    { rotulo: 'Advogado do caso', valor: c.advogado || '—' },
    { rotulo: 'Empresa parceira', valor: c.empresa || (c.trabalhista ? 'caso trabalhista: sem parceira' : '—') },
  ], { linhas: true });
  const movimentos = d.historico.filter((h) => h.tipo === 'processo').map((h) => ({ quando: h.quando, titulo: h.titulo, texto: h.texto, quem: h.quem }));
  return [
    ui.cartao({ titulo: 'Fase processual', sub: c.resumo || null, corpo: [ui.fatos(d.resumo.fatos), H`<h3 class="prazo-h3">Dados do processo</h3>`, dados] }),
    ui.cartao({ titulo: 'Movimentações do processo', sub: 'Do mais novo ao mais antigo.', corpo: ui.linhaTempo(movimentos, { vazio: 'Nenhuma movimentação do processo registrada ainda.' }) }),
  ];
}

// ---------- aba Histórico completo ----------
function abaHistorico() {
  return ui.cartao({ titulo: 'Histórico completo', sub: 'Tudo o que aconteceu no caso, do mais novo ao mais antigo: o que foi feito no CRM, pelo Portal da parceira e pela IA.', corpo: H`<div id="prazo-historico" class="dx-pilha">${historico()}</div>` });
}
function historico() {
  const h = d.historico, conta = {};
  for (const e of h) conta[e.tipo] = (conta[e.tipo] || 0) + 1;
  const pilulas = [{ id: 'todos', rotulo: 'Tudo', selo: h.length }, { id: 'deste-prazo', rotulo: 'Deste prazo', selo: h.filter((e) => e.doPrazo).length },
    ...Object.keys(conta).sort((a, b) => rotuloDoTipo(a).localeCompare(rotuloDoTipo(b))).map((t) => ({ id: t, rotulo: rotuloDoTipo(t), selo: conta[t] }))];
  const l = h.filter((e) => filtro === 'todos' || (filtro === 'deste-prazo' ? e.doPrazo : e.tipo === filtro));
  return [ui.pilulas(pilulas, filtro, 'prazo.filtro'),
    ui.linhaTempo(l.map((e) => ({ quando: e.quando, titulo: e.titulo, texto: e.texto, quem: DX.juntarTexto([e.quem, rotuloDoTipo(e.tipo), e.paraParceira ? 'visível à parceira' : ''], ' · ') })),
      { vazio: filtro === 'todos' ? 'Nada registrado no histórico deste caso ainda.' : 'Nenhum registro deste tipo.' })];
}

// ---------- aba Documentos ----------
function abaDocumentos() {
  const g = d.documentos, linhas = [];
  for (const c of g.categorias) {
    if (!c.arquivos.length) continue;
    linhas.push({ secao: `${c.categoria} · ${c.arquivos.length}` });
    for (const a of c.arquivos) linhas.push(a);
  }
  const tabela = ui.tabela({
    colunas: [
      { rotulo: 'Arquivo', celula: (a) => a.nome, forte: true },
      { rotulo: 'Enviado em', celula: (a) => (a.em ? fmt.dataHora(a.em) : '') },
      { rotulo: 'Tamanho', celula: (a) => (a.tamanho ? fmt.tamanho(a.tamanho) : ''), alinhar: 'direita' },
      { rotulo: 'Baixar', celula: (a) => ui.botao({ rotulo: 'Baixar', icone: 'baixar', tipo: 'texto', pequeno: true, acao: 'prazo.baixar', dados: { arquivo: a.id } }), alinhar: 'direita' },
    ],
    linhas, altura: false,
    vazio: d.caso ? 'A pasta deste caso ainda não tem documentos. Os da parceira chegam pelo Portal; os do escritório e do juízo, por aqui.' : 'Sem o caso no Bitrix24 não há pasta de documentos.',
  });
  const envio = d.acoes.enviarDocumento ? H`<form class="prazo-envio" novalidate>${ui.campo({ nome: 'categoria', tipo: 'selecao', opcoes: g.envio, valor: g.envio[0], vazio: false, atributos: { 'aria-label': 'Categoria do documento' } })}${ui.botao({ rotulo: 'Enviar documento', icone: 'enviar', acao: 'prazo.enviar' })}</form>` : null;
  return ui.cartao({ titulo: `Documentos do caso (${g.total})`, sub: d.acoes.enviarDocumento ? `Peças do escritório: PDF ou Word (.docx). Juízo e decisões: PDF. Até ${MAX_MB} MB. O envio fica no histórico do cliente.` : null, acoes: envio, corpo: tabela });
}

// ---------- aba Modelos de peça ----------
function abaModelos() {
  const m = d.modelos;
  if (!m.acesso) return ui.cartao({ titulo: 'Modelos de peça', corpo: ui.vazio('Seu perfil não consulta o acervo de modelos.', { icone: 'cadeado' }) });
  const corpo = !m.total ? acervoVazio('modelos') : H`<div class="prazo-modelos">${m.itens.map(linhaModelo)}</div>`;
  return ui.cartao({ titulo: `Modelos de peça · ${d.prazo.tipo}`, sub: m.total ? `${fmt.plural(m.total, 'modelo')} no acervo. ${m.regra}` : null,
    acoes: m.total && DX.pode('acervo', 'editar') ? ui.botao({ rotulo: 'Abrir o acervo de modelos', href: DX.rota('acervo', 'modelos'), pequeno: true }) : null,
    corpo, rodape: m.total ? 'O Word sai como está no acervo: preencha nome, CPF, nº do processo, vara e advogado antes de protocolar.' : null });
}

// ---------- aba Jurisprudências ----------
function abaJurisprudencias() {
  const j = d.jurisprudencias;
  if (!j.acesso) return ui.cartao({ titulo: 'Jurisprudências', corpo: ui.vazio('Seu perfil não consulta o acervo de jurisprudências.', { icone: 'cadeado' }) });
  if (!j.total) return ui.cartao({ titulo: 'Jurisprudências', corpo: acervoVazio('jurisprudencias') });
  const abrir = DX.pode('acervo', 'editar') ? ui.botao({ rotulo: 'Abrir o acervo de jurisprudências', href: DX.rota('acervo', 'jurisprudencias'), pequeno: true }) : null;
  const cartoes = [ui.cartao({ titulo: 'Buscar no Drive de jurisprudências', sub: `${fmt.plural(j.total, 'decisão', 'decisões')} no acervo. A busca procura todas as palavras no nome do arquivo e na pasta da tese.`, acoes: abrir, corpo: formBusca(j.busca) })];
  if (j.busca) {
    const r = j.resultados || [];
    cartoes.push(ui.cartao({ titulo: `Resultado da busca “${j.busca}”`, sub: r.length >= 50 ? 'Mostrando as 50 primeiras: refine a busca.' : fmt.plural(r.length, 'decisão encontrada', 'decisões encontradas'),
      acoes: ui.botao({ rotulo: 'Limpar a busca', tipo: 'texto', pequeno: true, href: DX.rota('prazo', d.prazo.id, 'jurisprudencias') }),
      corpo: r.length ? H`<ul class="prazo-linhas">${r.map((x) => linhaJuris(x, false))}</ul>` : ui.vazio('Nenhuma decisão com essas palavras no acervo.', { icone: 'busca' }) }));
  }
  cartoes.push(ui.cartao({ titulo: 'Jurisprudências do caso', sub: j.filtro.length ? `Drive de jurisprudências · filtro: ${j.filtro.join(' · ')}` : null,
    corpo: [j.doCaso.length ? H`<ul class="prazo-linhas">${j.doCaso.map((x) => linhaJuris(x, true))}</ul>` : ui.vazio(`Nenhuma decisão na pasta da tese “${(d.caso && d.caso.tese) || '—'}” do acervo.`, { icone: 'busca' }), H`<p class="prazo-regra">${j.regra}</p>`] }));
  return cartoes;
}

// ---------- aba IA · conversas ----------
function abaIa() {
  const conversas = d.ia.conversas;
  const aviso = DX.conexao('whatsapp') ? '' : ui.naoConectado('whatsapp', 'As conversas da IA Caroline e da IA Fernanda com o cliente entram aqui quando o WhatsApp estiver ligado ao CRM. Até lá, o que o cliente disser por outros canais é registrado à mão no histórico.');
  const lista = conversas.length
    ? H`<div class="prazo-conversas">${conversas.map((c) => ui.cartao({ titulo: DX.juntar([c.iaNome, c.cliente], ' · '), sub: DX.juntarTexto([ESTADO_IA[c.estado] || c.estado, c.atualizadoEm ? `atualizada ${fmt.ha(c.atualizadoEm)}` : ''], ' · '), corpo: ui.conversa(c.mensagens, { altura: 380 }) }))}</div>`
    : ui.cartao({ titulo: 'IA · conversas', corpo: ui.vazio('Nenhuma conversa da IA com o cliente deste caso.', { icone: 'conversa' }) });
  return [aviso, lista];
}

// ---------- coluna lateral ----------
function botaoDeAcao(rotulo, acao, regra) {
  return H`<div class="prazo-acao">${ui.botao({ rotulo, acao, largo: true, desabilitado: !regra.pode })}${regra.pode ? '' : H`<small>${regra.motivo}</small>`}</div>`;
}
function cartaoAcoes() {
  const a = d.acoes, p = d.prazo, j = d.jurisprudencias;
  const juris = j.acesso
    ? H`<div class="prazo-acao">${ui.botao({ rotulo: 'Jurisprudências do caso', href: DX.rota('prazo', p.id, 'jurisprudencias'), largo: true })}</div>`
    : botaoDeAcao('Jurisprudências do caso', null, { pode: false, motivo: 'Seu perfil não consulta o acervo de jurisprudências.' });
  const consultas = d.consultas.length ? H`<h3 class="prazo-h3">Consultas deste prazo</h3><div class="prazo-consultas">${d.consultas.map((c) => {
    const s = STATUS_CONSULTA[c.status] || [c.status, 'cinza'];
    return ui.ficha({ titulo: c.assunto, texto: H`${ui.chip(s[0], s[1])}`, rodape: DX.juntar([c.autor, fmt.dataHora(c.criadoEm), fmt.plural(c.mensagens.length, 'mensagem', 'mensagens')], ' · '), acao: 'prazo.consulta', dados: { consulta: c.id } });
  })}</div>` : '';
  return ui.cartao({ titulo: 'Ações do prazo', corpo: H`<div class="prazo-acoes">
    ${botaoDeAcao(a.reagendar.ate ? `Reagendar (até ${fmt.data(a.reagendar.ate)})` : 'Reagendar', 'prazo.reagendar', a.reagendar)}
    ${botaoDeAcao(a.devolver.modo === 'pasta' ? 'Devolver a pasta à parceira' : 'Devolver à parceira (pedir documentos)', 'prazo.devolver', a.devolver)}
    ${botaoDeAcao('Enviar peça para revisão do supervisor', 'prazo.revisao', a.revisao)}
    ${botaoDeAcao('Consultar coordenador (@)', 'prazo.consultar', a.consultar)}
    ${a.corrigirFatal ? botaoDeAcao('Corrigir data fatal', 'prazo.corrigir-fatal', { pode: true }) : ''}
    ${a.cancelar ? H`<div class="prazo-acao">${ui.botao({ rotulo: 'Cancelar prazo', tipo: 'perigo', acao: 'prazo.cancelar', largo: true })}</div>` : ''}
    ${juris}</div>${consultas}` });
}

function zona() {
  if (anexo) {
    return H`<div class="prazo-zona cheia">${ui.icone('documento')}<div><b>${anexo.nome}</b><small>${fmt.tamanho(anexo.tamanho)} · será anexado ao cumprir</small></div>${ui.botao({ rotulo: 'Trocar', tipo: 'texto', pequeno: true, acao: 'prazo.anexar' })}${ui.botao({ rotulo: 'Remover', tipo: 'texto', pequeno: true, acao: 'prazo.desanexar' })}</div>`;
  }
  return H`<button type="button" class="prazo-zona" data-a="prazo.anexar"><b>Anexe o comprovante de protocolo (PDF)</b><small>Clique ou arraste o PDF para cá (até ${MAX_MB} MB). O CRM confere se é PDF e registra a data e a hora do envio.</small></button>`;
}
function botaoCumprir() {
  const pronto = semProtocolo || !!anexo;
  const rotulo = !pronto ? 'Cumprir prazo · anexe o protocolo' : semProtocolo ? 'Cumprir prazo sem protocolo' : d.acoes.cumprir.protocolar ? 'Cumprir prazo e protocolar o caso' : 'Cumprir prazo';
  return ui.botao({ rotulo, tipo: 'primario', enviar: true, largo: true, desabilitado: !pronto });
}
function cartaoCumprir() {
  const p = d.prazo, a = d.acoes.cumprir;
  const rodape = 'O comprovante ou a justificativa vão para o histórico do cliente, com seu nome, data e hora.';
  if (p.status === 'cumprido') {
    const prova = p.protocolo
      ? H`<ul class="prazo-linhas"><li><span class="prazo-nome">${p.protocolo.nome}<small>comprovante de protocolo</small></span>${ui.botao({ rotulo: 'Baixar PDF', tipo: 'texto', pequeno: true, acao: 'prazo.baixar', dados: { arquivo: p.protocolo.id } })}</li></ul>`
      : H`<p class="dx-pq">Sem protocolo: ${p.semProtocolo || '—'}</p>`;
    return ui.cartao({ titulo: 'Prazo cumprido', classe: 'prazo-cumprir', corpo: [ui.nota(`Cumprido em ${fmt.dataHora(p.cumpridoEm)}.`, 'verde'), prova], rodape });
  }
  if (!a.pode) return ui.cartao({ titulo: 'Cumprir prazo', classe: 'prazo-cumprir', corpo: ui.nota(a.motivo, 'cinza'), rodape });
  const protocolar = a.protocolar ? [
    ui.nota(`Este prazo é a peça que abre o processo: cumpri-lo também protocola o caso, que passa para “${a.etapaDepois}”. Informe o processo.`, 'azul'),
    ui.campos([{ rotulo: 'Número do processo (CNJ)', nome: 'processo', dica: 'NNNNNNN-DD.AAAA.J.TR.OOOO', max: 40, obrigatorio: true },
      { rotulo: 'Tribunal e vara', nome: 'tribunal', dica: 'Tribunal · vara e comarca', max: 160, obrigatorio: true }], { colunas: 1 }),
  ] : '';
  const atraso = a.atrasado ? ui.nota(`O prazo fatal (${fmt.data(p.dataFatal)}) já passou: o cumprimento fica registrado com a data de hoje.`, 'laranja') : '';
  return ui.cartao({ titulo: 'Cumprir prazo', classe: 'prazo-cumprir', rodape, corpo: H`<form data-f="prazo.cumprir" class="dx-pilha" novalidate>
    <div id="prazo-zona">${zona()}</div>${protocolar}${atraso}
    <div id="prazo-cumprir-bt">${botaoCumprir()}</div>
    <hr class="prazo-fio">
    ${ui.campo({ tipo: 'caixa', nome: 'sem', rotulo: 'Este prazo não exige protocolo', valor: semProtocolo, atributos: { 'data-a': 'prazo.sem' } })}
    ${ui.campo({ tipo: 'area', nome: 'justificativa', dica: 'Justificativa obrigatória (ex.: ciência de decisão, diligência interna)', linhas: 2, max: 1000, atributos: { 'aria-label': 'Justificativa' } })}
  </form>` });
}

function cartaoRevisao() {
  const r = d.revisao, a = d.acoes;
  const corpo = r.etapas.length ? ui.linhaTempo(r.etapas.map((e) => ({ titulo: e.titulo, texto: e.texto, tom: e.tom })), { modo: 'pontos' })
    : H`<p class="dx-mt dx-pq">Nenhuma peça deste prazo foi enviada para revisão. O envio é por “Enviar peça para revisão do supervisor”, em Ações do prazo.</p>`;
  const botoes = [];
  if (a.validar) botoes.push(ui.botao({ rotulo: 'Validar peça', tipo: 'primario', pequeno: true, acao: 'prazo.validar' }), ui.botao({ rotulo: 'Pedir ajuste', pequeno: true, acao: 'prazo.ajuste' }));
  if (r.arquivo && DX.pode('prazos', 'editar')) botoes.push(ui.botao({ rotulo: 'Baixar a peça enviada', icone: 'baixar', tipo: 'texto', pequeno: true, acao: 'prazo.peca' }));
  return ui.cartao({ titulo: 'Revisão da peça pelo supervisor', corpo: [corpo, botoes.length ? H`<div class="prazo-botoes">${ui.fila(botoes)}</div>` : ''], rodape: 'Cada etapa fica no histórico do cliente. O prazo fatal não muda.' });
}

// ---------- ações ----------
const idDoPrazo = () => d.prazo.id;
async function depois(mensagem, avisos) {
  DX.aviso(mensagem);
  for (const t of avisos || []) DX.aviso(t, true);
  await DX.recarregar();
}

DX.acao('prazo.baixar', ({ arquivo }) => DX.baixar(DX.url('/api/prazo/arquivo', { id: idDoPrazo(), arquivo })));
DX.acao('prazo.pacote', () => DX.baixar(DX.url('/api/prazo/pacote', { id: idDoPrazo() })));
DX.acao('prazo.modelo', ({ arquivo }) => DX.baixar(DX.url('/api/prazo/modelo', { arquivo })));
DX.acao('prazo.jurisprudencia', ({ arquivo }) => DX.baixar(DX.url('/api/prazo/jurisprudencia', { arquivo })));
DX.acao('prazo.peca', () => DX.baixar(DX.url('/api/prazo/revisao', { id: idDoPrazo() })));

DX.form('prazo.buscar', (c) => DX.ir(DX.rota('prazo', idDoPrazo(), 'jurisprudencias', { busca: c.busca })));

DX.acao('prazo.filtro', ({ id }) => {
  filtro = id || 'todos';
  DX.montar('#prazo-historico', H`${historico()}`);
});

DX.acao('prazo.reagendar', async () => {
  const a = d.acoes.reagendar, hoje = DX.hoje();
  const r = await DX.perguntar('Reagendar a data interna', [
    { nome: 'data', rotulo: 'Nova data interna', tipo: 'data', obrigatorio: true, min: hoje, max: a.ate || null, ajuda: a.ate ? `De hoje até o prazo fatal (${fmt.data(a.ate)}).` : 'De hoje em diante.' },
    { nome: 'motivo', rotulo: 'Motivo', tipo: 'area', obrigatorio: true, min: 10, max: 500 },
  ], { botao: 'Reagendar', texto: 'Muda só a data interna, que organiza a sua fila. O prazo fatal não muda. O reagendamento vai para o histórico do cliente.',
    enviar: (v) => DX.api('/api/prazo/reagendar', { id: idDoPrazo(), data: v.data, motivo: v.motivo }) });
  if (r) await depois(`Data interna reagendada para ${fmt.data(r.data)}.`);
});

DX.acao('prazo.corrigir-fatal', async () => {
  const p = d.prazo;
  let feito = null;
  const r = await DX.perguntar('Corrigir data fatal', [
    { nome: 'data', rotulo: 'Data fatal correta', tipo: 'data', obrigatorio: true, valor: p.dataFatal || '' },
    { nome: 'motivo', rotulo: 'Motivo', tipo: 'area', obrigatorio: true, min: 10, max: 500 },
  ], { botao: 'Corrigir data', texto: `${p.dataFatal ? `Hoje o prazo fatal é ${fmt.data(p.dataFatal)}. ` : ''}Se a data nova for anterior à data interna, a interna passa para o mesmo dia. A correção vai para o histórico do cliente.`,
    enviar: async (v) => { feito = await DX.api('/api/prazo/corrigir-fatal', { id: idDoPrazo(), data: v.data, motivo: v.motivo }); } });
  if (r) await depois(`Data fatal corrigida para ${fmt.data(feito.dataFatal)}. Data interna: ${fmt.data(feito.dataInterna)}.`);
});
DX.acao('prazo.cancelar', async () => {
  const r = await DX.perguntar('Cancelar prazo', [{ nome: 'motivo', rotulo: 'Motivo', tipo: 'area', obrigatorio: true, min: 10, max: 500 }],
    { botao: 'Cancelar prazo', perigo: true, texto: 'O prazo sai da fila do advogado e não volta. O motivo vai para o histórico do cliente.',
      enviar: (v) => DX.api('/api/prazo/cancelar', { id: idDoPrazo(), motivo: v.motivo }) });
  if (r) await depois('Prazo cancelado.');
});

DX.acao('prazo.devolver', async () => {
  const a = d.acoes.devolver, id = idDoPrazo();
  if (a.modo === 'pasta') {
    const r = await DX.perguntar('Devolver a pasta à parceira', [
      { nome: 'orientacao', rotulo: 'O que a parceira precisa complementar', tipo: 'area', obrigatorio: true, min: 10, max: 2000, linhas: 5 },
    ], { botao: 'Devolver a pasta', texto: 'A pasta sai da conferência e volta para a parceira complementar os documentos. Ela recebe a sua orientação pelo Portal.',
      enviar: async (v) => { const x = await DX.api('/api/prazo/devolver', { id, orientacao: v.orientacao }); v.avisos = x.avisos; } });
    if (r) await depois('Pasta devolvida à parceira.', r.avisos);
    return;
  }
  const cliente = (d.caso && d.caso.cliente) || '';
  const r = await DX.perguntar('Pedir documentos à parceira', [
    { nome: 'titulo', rotulo: 'Título da diligência', obrigatorio: true, min: 5, max: 160, valor: `Documentos para ${paraPeca()} · ${cliente}`.slice(0, 160) },
    { nome: 'pedido', rotulo: 'O que a parceira deve providenciar', tipo: 'area', obrigatorio: true, min: 10, max: 4000, linhas: 4 },
    { nome: 'itens', rotulo: 'Itens (um por linha, opcional)', tipo: 'area', max: 4000, linhas: 3, ajuda: 'Cada linha vira um item que a parceira anexa à parte no Portal (até 20).' },
    { nome: 'vence', rotulo: 'Vence em', tipo: 'data', obrigatorio: true, min: DX.hoje(), max: d.prazo.dataFatal || null, valor: a.vence || '' },
  ], { botao: 'Pedir à parceira', texto: `A diligência vai para ${(d.caso && d.caso.empresa) || 'a parceira'} pelo Portal do Parceiro e fica no histórico do cliente.`,
    enviar: (v) => DX.api('/api/prazo/devolver', { id, titulo: v.titulo, pedido: v.pedido, itens: v.itens, vence: v.vence, prazoFatal: a.fatal && a.fatal >= v.vence ? a.fatal : '' }) });
  if (r) await depois('Diligência pedida à parceira.');
});

DX.acao('prazo.revisao', async () => {
  const arq = await DX.arquivo({ aceitar: '.docx,.pdf', maxMB: MAX_MB });
  if (!arq) return;
  const r = await DX.perguntar('Enviar peça para revisão do supervisor', [
    { nome: 'nota', rotulo: 'Recado para o supervisor (opcional)', tipo: 'area', max: 2000, linhas: 3 },
  ], { botao: 'Enviar para revisão', texto: `${arq.nome} (${fmt.tamanho(arq.tamanho)}) vai para “Peças do escritório”, na pasta do cliente. O prazo sai da sua fila até o supervisor devolver; o prazo fatal não muda.`,
    enviar: (v) => DX.api('/api/prazo/revisao-enviar', { id: idDoPrazo(), arquivo: { nome: arq.nome, base64: arq.base64 }, nota: v.nota }) });
  if (r) await depois('Peça enviada para revisão do supervisor.');
});

DX.acao('prazo.validar', async () => {
  const r = await DX.perguntar('Validar a peça', [{ nome: 'nota', rotulo: 'Ajuste a fazer antes de protocolar (opcional)', tipo: 'area', max: 2000, linhas: 3 }],
    { botao: 'Validar peça', texto: 'O prazo volta para o advogado protocolar. Com nota, fica “validada com ajuste”.', enviar: (v) => DX.api('/api/prazo/revisao-validar', { id: idDoPrazo(), nota: v.nota }) });
  if (r) await depois('Peça validada. O prazo voltou para o advogado.');
});
DX.acao('prazo.ajuste', async () => {
  const r = await DX.perguntar('Pedir ajuste na peça', [{ nome: 'nota', rotulo: 'O que precisa mudar', tipo: 'area', obrigatorio: true, min: 10, max: 2000, linhas: 4 }],
    { botao: 'Pedir ajuste', texto: 'O prazo volta para o advogado ajustar a peça e enviar de novo para revisão.', enviar: (v) => DX.api('/api/prazo/revisao-ajuste', { id: idDoPrazo(), nota: v.nota }) });
  if (r) await depois('Ajuste pedido. O prazo voltou para o advogado.');
});

DX.acao('prazo.consultar', async () => {
  const r = await DX.perguntar('Consultar coordenador', [
    { nome: 'assunto', rotulo: 'Assunto', obrigatorio: true, min: 5, max: 160, valor: d.prazo.titulo.slice(0, 160) },
    { nome: 'texto', rotulo: 'Sua pergunta', tipo: 'area', obrigatorio: true, min: 10, max: 4000, linhas: 5 },
  ], { botao: 'Enviar consulta', texto: 'A consulta vai para a fila da coordenação técnica, ligada a este prazo, e fica no histórico do cliente.',
    enviar: (v) => DX.api('/api/prazo/consultar', { id: idDoPrazo(), assunto: v.assunto, texto: v.texto }) });
  if (r) await depois('Consulta enviada à coordenação.');
});

DX.acao('prazo.consulta', ({ consulta }) => {
  const c = d.consultas.find((x) => String(x.id) === String(consulta));
  if (!c) return;
  const s = STATUS_CONSULTA[c.status] || [c.status, 'cinza'];
  const mensagens = c.mensagens.map((m) => ({ de: m.minha ? 'humano' : 'cliente', texto: m.texto, quando: m.quando, quem: m.autor }));
  const responder = c.status === 'validada' || !DX.pode('prazos', 'editar') ? ui.nota(c.status === 'validada' ? 'Consulta validada e fechada pelo supervisor.' : 'Seu perfil só acompanha as consultas.', 'cinza')
    : H`<form data-f="prazo.responder" class="dx-pilha">${ui.campo({ tipo: 'oculto', nome: 'consulta', valor: c.id })}${ui.campo({ nome: 'texto', rotulo: 'Responder', tipo: 'area', obrigatorio: true, min: 2, max: 4000, linhas: 3 })}${ui.fila([ui.botao({ rotulo: 'Enviar resposta', tipo: 'primario', enviar: true })], { fim: true })}</form>`;
  DX.modal(c.assunto, H`<div class="dx-pilha">${ui.fila([ui.chip(s[0], s[1]), H`<span class="dx-mt dx-pq">${DX.juntar([c.autor, fmt.dataHora(c.criadoEm)], ' · ')}</span>`])}${ui.conversa(mensagens, { altura: 340 })}${responder}</div>`, { largura: 'media' });
});
DX.form('prazo.responder', async (c) => {
  await DX.api('/api/prazo/consulta-responder', { id: idDoPrazo(), consulta: c.consulta, texto: c.texto });
  DX.fecharModal();
  await depois('Resposta enviada.');
});

// ---------- cumprir: comprovante (clique ou arrastar) ou justificativa ----------
function mostrarAnexo() {
  DX.montar('#prazo-zona', zona());
  DX.montar('#prazo-cumprir-bt', botaoCumprir());
}
DX.acao('prazo.anexar', async () => {
  const arq = await DX.arquivo({ aceitar: '.pdf', maxMB: MAX_MB });
  if (!arq) return;
  anexo = arq;
  mostrarAnexo();
});
DX.acao('prazo.desanexar', () => { anexo = null; mostrarAnexo(); });
DX.acao('prazo.sem', ({ marcado }) => {
  semProtocolo = marcado === true || marcado === 'true';
  DX.montar('#prazo-cumprir-bt', botaoCumprir());
});

function lerPdf(f) {
  if (!/\.pdf$/i.test(f.name)) return Promise.reject(new Error('Envie o comprovante em PDF.'));
  if (!f.size) return Promise.reject(new Error('O arquivo está vazio.'));
  if (f.size > MAX_MB * 1048576) return Promise.reject(new Error(`O arquivo passa de ${MAX_MB} MB.`));
  return new Promise((ok, falha) => {
    const leitor = new FileReader();
    leitor.onload = () => { const s = String(leitor.result); ok({ nome: f.name, base64: s.slice(s.indexOf(',') + 1), tamanho: f.size, tipo: f.type || '' }); };
    leitor.onerror = () => falha(new Error('Não foi possível ler o arquivo.'));
    leitor.readAsDataURL(f);
  });
}
const zonaDe = (ev) => (ev.target instanceof Element ? ev.target.closest('.prazo-zona') : null);
document.addEventListener('dragover', (ev) => { const z = zonaDe(ev); if (z) { ev.preventDefault(); z.classList.add('sobre'); } });
document.addEventListener('dragleave', (ev) => { const z = zonaDe(ev); if (z && !z.contains(ev.relatedTarget)) z.classList.remove('sobre'); });
document.addEventListener('drop', async (ev) => {
  const z = zonaDe(ev);
  if (!z) return;
  ev.preventDefault();
  z.classList.remove('sobre');
  const f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
  if (!f) return;
  try { anexo = await lerPdf(f); mostrarAnexo(); } catch (e) { DX.aviso(e.message, true); }
});

DX.form('prazo.cumprir', async (c, form) => {
  const a = d.acoes.cumprir, corpo = { id: idDoPrazo() };
  let falta = false;
  if (semProtocolo) {
    if (String(c.justificativa || '').length < 10) { DX.erroCampo(form, 'justificativa', 'Escreva a justificativa (pelo menos 10 caracteres).'); falta = true; }
    corpo.semProtocolo = c.justificativa;
  } else if (anexo) corpo.arquivo = { nome: anexo.nome, base64: anexo.base64 };
  else { DX.aviso('Anexe o comprovante de protocolo (PDF) ou marque que o prazo não exige protocolo.', true); return; }
  if (a.protocolar) {
    // só o formato; os dígitos verificadores o servidor confere
    if (!c.processo) { DX.erroCampo(form, 'processo', 'Informe o número do processo.'); falta = true; }
    else if (!/^\d{20}$/.test(String(c.processo).replace(/[\s.-]/g, ''))) { DX.erroCampo(form, 'processo', 'O número CNJ tem 20 dígitos: NNNNNNN-DD.AAAA.J.TR.OOOO.'); falta = true; }
    if (String(c.tribunal || '').length < 2) { DX.erroCampo(form, 'tribunal', 'Informe o tribunal e a vara.'); falta = true; }
    corpo.processo = c.processo;
    corpo.tribunal = c.tribunal;
  }
  if (falta) return;
  if (a.protocolar && !(await DX.confirmar(`Cumprir o prazo e protocolar o caso no processo ${c.processo}? O caso passa para “${a.etapaDepois}”.`, { botao: 'Cumprir e protocolar', titulo: 'Protocolar o caso' }))) return;
  const r = await DX.api('/api/prazo/cumprir', corpo);
  anexo = null;
  semProtocolo = false;
  if (!r.cumprido) {
    DX.modal('O caso foi protocolado, o prazo não', H`<div class="dx-pilha">${ui.nota(r.mensagem, 'laranja')}${(r.avisos || []).map((t) => ui.nota(t, 'cinza'))}</div>`, { largura: 'media' });
    await DX.recarregar();
    return;
  }
  await depois(r.protocolado ? `Prazo cumprido e caso protocolado: agora em “${r.etapa}”.` : 'Prazo cumprido. O registro está no histórico do cliente.', r.avisos);
});

DX.acao('prazo.enviar', async (dados, el) => {
  const categoria = el.form ? DX.valores(el.form).categoria : '';
  const arq = await DX.arquivo({ aceitar: categoria === 'Peças do escritório' ? '.pdf,.docx' : '.pdf', maxMB: MAX_MB });
  if (!arq) return;
  await DX.api('/api/prazo/documento', { id: idDoPrazo(), categoria, arquivo: { nome: arq.nome, base64: arq.base64 } });
  await depois(`${arq.nome} foi para “${categoria}”, na pasta do cliente.`);
});
})();
