/*
 * CRM DEXSATA — módulo "prazos": #prazos (Meus prazos), página 11 do layout.
 * Uma chamada (/api/prazos/painel) traz a tela inteira; cada ação tem a sua rota POST. Só fala com /api/prazos/….
 * Advogado vê só o que é dele; diretoria e coordenação técnica veem todos (com o filtro por advogado); coordenação
 * administrativa e comercial só leem.
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui, fmt = DX.fmt;

DX.css(`
.prazos-sel { display: inline-flex; }
.prazos-sel select { min-width: 190px; height: 40px; font-weight: 600; }
.prazos-alertas .dx-cartao { height: 100%; }
.prazos-alertas .dx-cartao h2 { font-size: 15.5px; }
.prazos-alertas .dx-sub a { color: inherit; font-weight: 600; }
.prazos-alertas .dx-corpo { margin-top: auto; }
.prazos-pastas { display: grid; gap: 10px; }
.prazos-pastas .dx-ficha { background: #fff; }
.prazos-pastas .dx-ficha p { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1; overflow: hidden; }
.prazos-cab-tabela { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 14px; }
.prazos-cab-tabela h2 { margin: 0; color: var(--nv); font-size: 17px; }
.prazos-dias { display: grid; grid-template-columns: repeat(auto-fit, minmax(46px, 1fr)); gap: 6px; }
.prazos-dia { display: grid; justify-items: center; gap: 0; padding: 8px 4px 7px; border: 1px solid var(--ln); border-radius: 10px; background: #f5f7fa; color: var(--nv); cursor: pointer; font: inherit; }
.prazos-dia:hover { border-color: #aebde6; }
.prazos-dia small { font-size: 12.5px; color: #475467; }
.prazos-dia b { font-size: 21px; line-height: 1.15; }
.prazos-dia.on { background: var(--az); border-color: var(--az); color: #fff; }
.prazos-dia.on small { color: #e8eefc; }
.prazos-retornos { display: grid; gap: 10px; }
.prazos-retornos .dx-ficha { flex-direction: column; align-items: stretch; }
.prazos-retornos .dx-ficha > .dx-ficha-t { flex: 0 0 auto; }
.prazos-retornos .dx-ficha-a { justify-content: flex-start; }
.prazos-legenda { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; font-size: 13px; color: #344054; }
.prazos-legenda i { display: inline-block; width: 10px; height: 10px; margin-right: 5px; border-radius: 3px; vertical-align: -1px; }
.prazos-tom-prazo { --c: #2456d6; --c1: #eef3fe; }
.prazos-tom-audiencia { --c: #b45309; --c1: #fdf3e7; }
.prazos-tom-parceira { --c: #0c7a45; --c1: #eaf6ef; }
.prazos-tom-compromisso { --c: #6d28d9; --c1: #f3eefe; }
.prazos-legenda i.prazos-tom-prazo, .prazos-legenda i.prazos-tom-audiencia, .prazos-legenda i.prazos-tom-parceira, .prazos-legenda i.prazos-tom-compromisso { background: var(--c); }
.prazos-baixo > .dx-duas > .dx-pilha:first-child { flex: 2 1 640px; }
.prazos-baixo > .dx-duas > aside.dx-pilha { flex: 1 1 400px; }
.prazos-semana { position: relative; display: grid; grid-template-columns: repeat(var(--n, 5), minmax(104px, 1fr)); gap: 10px; overflow-x: auto; padding-bottom: 4px; }
.prazos-coluna { display: grid; align-content: start; gap: 7px; min-width: 0; }
.prazos-coluna > h3 { margin: 0 0 2px; padding-bottom: 5px; border-bottom: 2px solid var(--ln); color: #344054; font-size: 13px; }
.prazos-coluna.hoje > h3 { border-color: var(--az); color: var(--az); }
.prazos-item { position: relative; display: block; width: 100%; padding: 7px 9px; border: 0; border-left: 3px solid var(--c); border-radius: 7px; background: var(--c1); color: var(--nv); text-align: left; font: inherit; text-decoration: none; }
.prazos-item b { display: block; font-size: 12.5px; line-height: 1.3; overflow-wrap: anywhere; }
.prazos-item span { display: block; color: #475467; font-size: 12px; line-height: 1.3; overflow-wrap: anywhere; }
a.prazos-item, button.prazos-item { cursor: pointer; }
a.prazos-item:hover, button.prazos-item:hover { box-shadow: 0 1px 6px rgba(15, 29, 58, .14); }
.prazos-item .prazos-apagar { position: absolute; top: 3px; right: 3px; }
.prazos-item.com-apagar > b { padding-right: 24px; }
.prazos-item b a { color: inherit; text-decoration: none; }
.prazos-item b a:hover { text-decoration: underline; }
.prazos-livre { margin: 0; color: #98a2b3; font-size: 12.5px; }
.prazos-mais { margin: 0; color: var(--mt); font-size: 12px; }
.prazos-consultas { display: grid; gap: 12px; }
.prazos-consulta { display: grid; gap: 8px; padding: 12px 14px; border: 1px solid var(--ln); border-radius: 10px; }
.prazos-consulta.respondida, .prazos-consulta.validada { border-color: #b9e3cc; background: #f4fbf7; }
.prazos-consulta-cab { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 6px; }
.prazos-consulta-cab b { color: var(--nv); }
.prazos-msg { padding: 9px 12px; border-radius: 8px; background: #f5f7fa; color: #1b2333; font-size: 13.5px; line-height: 1.45; white-space: pre-line; overflow-wrap: anywhere; }
.prazos-consulta.respondida .prazos-msg, .prazos-consulta.validada .prazos-msg { background: #fff; }
.prazos-msg small { display: block; margin-top: 3px; color: var(--mt); font-size: 11.5px; white-space: normal; }
.prazos-replica { display: flex; align-items: flex-end; gap: 8px; }
.prazos-replica .dx-campo { flex: 1 1 auto; }
.prazos-ferramentas .dx-ficha { height: 100%; }
.prazos-nw { white-space: nowrap; }
.prazos-responder > summary { display: inline-flex; width: max-content; list-style: none; cursor: pointer; }
.prazos-responder > summary::-webkit-details-marker { display: none; }
.prazos-responder[open] > summary { margin-bottom: 6px; }
.prazos-ferramentas .prazos-sem .dx-ficha { background: #f8f9fb; }
.prazos-ferramentas .prazos-sem .dx-ficha-n { color: #667085; }
.prazos-dil-itens { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
.prazos-dil-itens li { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 12px; padding: 8px 10px; border: 1px solid var(--ln); border-radius: 8px; }
.prazos-pedido { margin: 0; padding: 10px 12px; border-radius: 8px; background: #f5f7fa; white-space: pre-line; overflow-wrap: anywhere; }
.prazos-modal-h { margin: 4px 0 0; color: var(--nv); font-size: 14px; }
.prazos-checklist { display: grid; gap: 4px; }
.prazos-calc-r:empty { display: none; }
.prazos-wa { display: grid; gap: 10px; }
@container tela (max-width: 1100px) {
  #prazos-tabela .dx-tabela :is(th, td) { padding-inline: 8px; }
}
@container tela (max-width: 900px) {
  .prazos-sel select { min-width: 160px; }
  .prazos-ferramentas .dx-grade[data-n] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
`);

const PERIODOS = [{ id: 'hoje', rotulo: 'Hoje' }, { id: 'semana', rotulo: 'Semana' }, { id: 'mes', rotulo: 'Mês' }, { id: 'todos', rotulo: 'Todos' }];
const SEMANAS = ['Semana atual', 'Próxima semana', 'Daqui a 2 semanas', 'Daqui a 3 semanas'];
const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const ROTA_DA_PASTA = { 'Indicações': 'pasta', 'Trabalhista': 'trabalhista' };
const LEGENDA = [['prazo', 'Prazos'], ['audiencia', 'Audiências'], ['parceira', 'Parceiras'], ['compromisso', 'Compromissos']];
const TIPOS_DE_COMPROMISSO = [{ valor: 'compromisso', rotulo: 'Compromisso' }, { valor: 'reuniao', rotulo: 'Reunião' }, { valor: 'audiencia', rotulo: 'Audiência' }];
// O que conferir antes de protocolar (a marcação vale só na tela).
const CHECKLIST_PROTOCOLO = [
  'Peça revisada e assinada digitalmente com o certificado do advogado',
  'Procuração (e substabelecimento, se houver) juntada',
  'Documento com foto, CPF e comprovante de residência do cliente',
  'Custas recolhidas com a guia e o comprovante anexados — ou pedido de gratuidade com a declaração de hipossuficiência',
  'Valor da causa conferido com os cálculos',
  'Competência, órgão julgador e classe processual corretos',
  'Partes, número do processo e dados do contrato conferidos',
  'Documentos em PDF legível, na ordem, dentro do limite de tamanho do sistema do tribunal',
  'Protocolo antes do fim do expediente do prazo fatal',
  'Depois de protocolar: anexar o comprovante no prazo, em Meus prazos',
];

let painel = null;                      // última resposta de /api/prazos/painel: os manipuladores leem daqui
let casosGuardados = null;              // /api/prazos/casos, carregado na primeira ferramenta que precisa

/* ───────────── formatos ───────────── */

const dataBr = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
const diaCurto = (d) => `${DIAS[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${Number(d.slice(8, 10))}`;
const mesDe = (d) => MESES[Number(d.slice(5, 7)) - 1];
function semanaPorExtenso(de, ate) {
  if (!de || !ate) return '';
  if (de.slice(0, 7) === ate.slice(0, 7)) return `${Number(de.slice(8))} a ${Number(ate.slice(8))} de ${mesDe(ate)}`;
  return `${Number(de.slice(8))} de ${mesDe(de)} a ${Number(ate.slice(8))} de ${mesDe(ate)}`;
}
const hojeOu = (iso) => (iso && fmt.data(iso) === fmt.data(painel.hoje) ? `hoje ${fmt.hora(iso)}` : fmt.dataHora(iso));
const horaCurta = (h) => (h ? (h.endsWith(':00') ? `${Number(h.slice(0, 2))}h` : h.replace(':', 'h')) : '');
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
// "Emenda à inicial · Maria A. Souza" vira "Emenda à inicial" quando o nome do cliente já aparece ao lado.
const semCliente = (titulo, cliente) => (cliente && titulo.endsWith(` · ${cliente}`) ? titulo.slice(0, -(cliente.length + 3)) : titulo);
const diasAndamento = () => (painel.parametros.diasAndamento == null ? '[DIAS]' : painel.parametros.diasAndamento);
const rotaDoCaso = (funil, id) => DX.rota(ROTA_DA_PASTA[funil] || 'pasta', id);
// De quem é a tela: "você" para o advogado; o nome escolhido no filtro; "a equipe" sem filtro.
const quem = (d) => (!d.pode.todos ? 'você' : d.dono ? d.dono.nome : 'a equipe');
const pendencias = (r) => ((r && r.avisos) || []).forEach((a) => DX.aviso(a, true));

/* ───────────── topo ───────────── */

function seletor(acao, rotulo, opcoes, valor) {
  return H`<label class="prazos-sel"><span class="dx-so-leitor">${rotulo}</span><select class="dx-entrada" data-a="${acao}" title="${rotulo}">${opcoes.map((o) => H`<option ${DX.attrs({ value: o.valor, selected: String(o.valor) === String(valor) })}>${o.rotulo}</option>`)}</select></label>`;
}

function topo(d) {
  const f = d.filtros;
  return ui.cabecalho({
    sobre: fmt.dataLonga(d.hoje),
    titulo: `Meus prazos — ${d.dono ? d.dono.nome : 'todos os advogados'}`,
    acoes: [
      d.pode.todos ? seletor('prazos.advogado', 'Advogado', [{ valor: '', rotulo: 'Todos os advogados' }].concat(d.advogados.map((a) => ({ valor: a.id, rotulo: a.nome }))), f.advogado) : '',
      ui.botao({ rotulo: 'Exportar prazos para Excel', icone: 'planilha', acao: 'prazos.exportar' }),
      seletor('prazos.semana', 'Semana da agenda', SEMANAS.map((rotulo, i) => ({ valor: i, rotulo })), f.semana),
    ],
  });
}

function indicadores(d) {
  const n = d.indicadores;
  return ui.kpis([
    { rotulo: 'Prazos de hoje', valor: n.hoje },
    { rotulo: 'Em atraso', valor: n.atraso, tom: n.atraso ? 'vermelho' : 'verde', realce: n.atraso ? true : false },
    { rotulo: 'Esta semana', valor: n.semana },
    { rotulo: 'Cumpridos no mês', valor: n.cumpridosMes },
    { rotulo: d.pode.todos && !d.dono ? 'Clientes aguardando a equipe' : `Clientes aguardando ${quem(d) === 'você' ? 'você' : quem(d)}`, valor: n.clientes },
  ]);
}

/* ───────────── alertas ───────────── */

function alertaClientes(d) {
  const c = d.alertas.clientes, conectado = DX.conexao('whatsapp');
  const link = d.pode.ia ? H` · <a href="${DX.rota('ia')}">abrir a fila da IA</a>` : '';
  if (!c.total) {
    return ui.cartao({
      etiqueta: 'Clientes aguardando resposta', tom: 'vermelho',
      titulo: 'Nenhum cliente aguardando',
      sub: conectado ? H`Quando um cliente pedir para falar com ${quem(d)} na conversa com a IA, ele aparece aqui${link}.`
        : H`O WhatsApp não está conectado: quando estiver, os clientes que pedirem para falar com ${quem(d)} na conversa com a IA aparecem aqui${link}.`,
    });
  }
  return ui.cartao({
    etiqueta: 'Clientes aguardando resposta', tom: 'vermelho',
    titulo: `${c.total === 1 ? '1 cliente pediu' : `${c.total} clientes pediram`} para falar com ${quem(d)}`,
    sub: H`${DX.juntar(c.itens.map((i) => `${i.cliente} ${i.desde ? fmt.ha(i.desde) : ''}`.trim()), ' · ')}${c.total > c.itens.length ? ` e mais ${c.total - c.itens.length}` : ''}${link}`,
  });
}

function alertaRetornos(d) {
  const r = d.alertas.retornos, primeiro = d.retornos[0];
  if (!d.pode.diligencias) {
    return ui.cartao({ etiqueta: 'Retornos das parceiras', tom: 'azul', titulo: 'Fora do seu perfil', sub: 'Os prazos para as parceiras são dos casos das indicações, que o seu perfil não acompanha.' });
  }
  if (!r.total) {
    return ui.cartao({
      etiqueta: 'Retornos das parceiras', tom: 'azul', titulo: 'Nenhum retorno para validar',
      sub: 'Quando a parceira entregar os documentos de um prazo que você pediu, ou pedir a baixa dele, o retorno aparece aqui para você abrir e dar ciência.',
    });
  }
  const quemDevolveu = r.empresas.length === 1 ? r.empresas[0] : `${r.empresas.length} parceiras`;
  const titulo = DX.juntarTexto([
    r.documentos ? `${quemDevolveu} ${r.empresas.length === 1 ? 'devolveu' : 'devolveram'} ${plural(r.documentos, 'documento', 'documentos')}` : '',
    r.baixas ? plural(r.baixas, 'pedido de baixa', 'pedidos de baixa') : '',
  ], ' · ') || `${plural(r.total, 'retorno', 'retornos')} para validar`;
  return ui.cartao({
    etiqueta: 'Retornos das parceiras', tom: 'azul', titulo,
    sub: primeiro ? H`${DX.juntar([semCliente(primeiro.titulo, primeiro.cliente), primeiro.cliente, primeiro.fatal ? `fatal ${fmt.data(primeiro.fatal)}` : ''], ' · ')}${primeiro.casoId ? H` · <a href="${DX.rota('pasta', primeiro.casoId)}">abrir pasta</a>` : ''}` : '',
  });
}

function alertaCoordenacao(d) {
  const k = d.alertas.coordenacao;
  const validadas = k.pecas.filter((p) => p.situacao === 'validada'), ajustes = k.pecas.filter((p) => p.situacao === 'ajuste');
  const titulo = DX.juntarTexto([
    validadas.length ? plural(validadas.length, 'peça validada', 'peças validadas') : '',
    ajustes.length ? plural(ajustes.length, 'peça com ajuste', 'peças com ajuste') : '',
    k.automaticos.length ? plural(k.automaticos.length, 'prazo automático', 'prazos automáticos') : '',
    k.respondidas ? plural(k.respondidas, 'consulta respondida', 'consultas respondidas') : '',
  ], ' · ');
  const p = k.pecas[0], a = k.automaticos[0];
  const sub = DX.juntarTexto([
    p ? `${p.tipo} ${p.situacao === 'validada' ? 'aprovada' : 'devolvida para ajuste'}${p.por ? ` por ${p.por}` : ''}` : '',
    a ? (a.dias == null ? `${a.cliente}: processo sem movimentação` : `${a.cliente} parada há ${a.dias} ${a.dias === 1 ? 'dia' : 'dias'}`) : '',
  ], ' · ');
  const total = k.pecas.length + k.automaticos.length + k.avisos.length;
  return ui.cartao({
    etiqueta: 'Coordenador e automações', tom: 'laranja',
    titulo: titulo || (k.avisos.length ? plural(k.avisos.length, 'aviso da coordenação', 'avisos da coordenação') : 'Nada novo da coordenação'),
    sub: sub || (k.avisos.length ? k.avisos[0].texto : 'Peças revisadas pelo supervisor, avisos da coordenação e prazos criados pela automação aparecem aqui.'),
    corpo: total ? ui.fila([
      k.avisos.length && titulo ? H`<span class="dx-pq">${plural(k.avisos.length, 'aviso da coordenação', 'avisos da coordenação')}</span>` : '',
      ui.botao({ rotulo: 'Ver tudo', pequeno: true, tipo: 'texto', acao: 'prazos.coordenacao' }),
    ], { separar: true }) : '',
  });
}

/* ───────────── novas pastas ───────────── */

function chipDaPasta(p) {
  if (p.urgente) return ui.chip('Urgente', 'vermelho');
  if (!p.docs.total) return null;
  return p.docs.pendentes ? ui.chip(`${plural(p.docs.pendentes, 'documento pendente', 'documentos pendentes')}`, 'laranja') : ui.chip('Documentos completos', 'verde');
}
// A conferência da pasta: a do funil Indicações (#pasta/<id>/conferir) ou a pasta trabalhista.
const rotaDaConferencia = (funil, id) => (funil === 'Trabalhista' ? DX.rota('trabalhista', id) : DX.rota('pasta', id, 'conferir'));
function cartaoDasPastas(d) {
  const para = !d.pode.todos ? 'para você' : d.dono ? `para ${d.dono.nome}` : 'aos advogados';
  const itens = d.pastas.map((p) => {
    const docs = p.docs.total ? `${plural(p.docs.enviados, 'doc enviado', 'docs enviados')}${p.docs.naoAplica ? `, ${p.docs.naoAplica} “não se aplica” ${p.docs.naoAplica === 1 ? 'justificado' : 'justificados'}` : ''}` : '';
    // "Conferir pasta" registra a ciência do advogado do caso (o servidor só grava quando cabe) e abre a conferência.
    const botao = d.pode.editar
      ? ui.botao({ rotulo: 'Conferir pasta', tipo: 'primario', acao: 'prazos.pasta', dados: { id: p.id, funil: p.funil, ciencia: p.daCiencia ? '1' : '' } })
      : ui.botao({ rotulo: 'Ver pasta', tipo: 'primario', href: rotaDaConferencia(p.funil, p.id) });
    return ui.ficha({
      titulo: H`${p.cliente} <span class="dx-mt">· ${DX.juntar([p.tese, p.numero], ' · ')}</span>`,
      texto: DX.juntar([p.empresa || (p.funil === 'Trabalhista' ? 'Pasta trabalhista' : 'Cadastro manual'), p.urgente && p.resumo ? `urgente — ${p.resumo}` : docs, d.pode.todos && !d.dono ? p.advogado : '', p.ciencia ? `ciência ${hojeOu(p.ciencia)}` : ''], ' · '),
      acoes: [chipDaPasta(p), botao],
    });
  });
  return ui.cartao({
    id: 'prazos-pastas',
    titulo: `Novas pastas distribuídas ${para}`,
    sub: '“Conferir pasta” dá ciência automática (registrada no histórico). Devolver ou cumprir só dentro do prazo.',
    tom: 'azul',
    acoes: d.pastas.length ? ui.chip(`${d.pastas.length} aguardando aceite`, 'azul', { cheio: true }) : null,
    corpo: itens.length ? H`<div class="prazos-pastas">${itens}</div>`
      : ui.vazio(`Quando a coordenação distribuir uma pasta ${para}, ela aparece aqui até a conferência: confira os documentos e aceite, devolva à parceira ou reprove.`, { icone: 'pasta' }),
  });
}

/* ───────────── tabela de prazos ───────────── */

function tituloDaTabela(d) {
  const f = d.filtros;
  if (f.dia) return `Prazos de ${fmt.diaSemana(f.dia).toLowerCase()} · por prioridade`;
  if (f.periodo === 'semana') return `${f.semana ? `Prazos até ${fmt.data(d.semana.ate)}` : 'Prazos da semana'} · por prioridade`;
  if (f.periodo === 'mes') return 'Prazos do mês · por prioridade';
  if (f.periodo === 'todos') return 'Todos os prazos em curso · por prioridade';
  return 'Prazos de hoje · por prioridade';
}
function celulaDoPrazo(p) {
  return H`${p.tipo}${p.comSupervisor ? H` ${ui.chip('Com o supervisor', 'laranja')}` : p.revisao === 'ajuste' ? H` ${ui.chip('Ajuste pedido', 'vermelho')}` : ''}`;
}
function dataInterna(d, p) {
  if (p.dataInterna === d.hoje) return 'Hoje';
  return p.atrasado ? H`<span class="dx-cor t-vermelho prazos-nw">${fmt.data(p.dataInterna)} · atrasado</span>` : fmt.data(p.dataInterna);
}
function prazoFatal(d, p) {
  if (!p.dataFatal) return p.andamento ? H`<span class="prazos-nw">${diasAndamento()} úteis</span>` : '';
  // O fatal de hoje ou de amanhã fica em vermelho, como na página 11.
  const perto = p.dataFatal <= d.amanha;
  return perto ? H`<b class="dx-cor t-vermelho">${fmt.data(p.dataFatal)}</b>` : fmt.data(p.dataFatal);
}
function cartaoDaTabela(d) {
  const f = d.filtros, todos = d.pode.todos && !d.dono;
  const colunas = [
    { rotulo: 'Prioridade', celula: (p) => ui.prioridade(p.etiqueta) },
    { rotulo: 'Prazo', celula: celulaDoPrazo, forte: true },
    { rotulo: 'Cliente / processo', chave: 'cliente', sub: 'sub' },
    todos ? { rotulo: 'Advogado', chave: 'advogado' } : null,
    { rotulo: 'Data interna', celula: (p) => dataInterna(d, p) },
    { rotulo: 'Prazo fatal', celula: (p) => prazoFatal(d, p) },
    { rotulo: 'Ações', celula: (p) => ui.botao({ rotulo: 'Abrir', pequeno: true, acao: 'prazos.abrir', dados: { id: p.id, ciencia: p.daCiencia ? '1' : '' } }) },
  ].filter(Boolean);
  const vazio = f.dia ? `Nenhum prazo com data interna em ${fmt.data(f.dia)}.`
    : f.periodo === 'hoje' ? (d.indicadores.semana ? 'Nenhum prazo para hoje. Veja os próximos dias ao lado e adiante o que puder.' : 'Nenhum prazo para hoje. Os prazos nascem das publicações distribuídas, do aceite das pastas e dos que a coordenação cria; cada um aparece aqui pela data interna.')
      : 'Nenhum prazo neste período. Os prazos nascem das publicações distribuídas, do aceite das pastas e dos que a coordenação cria.';
  const pilulas = ui.pilulas(PERIODOS, f.dia ? '' : f.periodo, 'prazos.periodo', { rotulo: 'Período da lista' });
  return ui.cartao({
    id: 'prazos-tabela',
    corpo: ui.pilha([
      H`<div class="prazos-cab-tabela"><h2>${tituloDaTabela(d)}</h2>${pilulas}</div>`,
      ui.tabela({
        colunas, linhas: d.prazos, vazio, altura: false,
        linha: (p) => ({ acao: 'prazos.abrir', dados: { id: p.id, ciencia: p.daCiencia ? '1' : '' }, tom: p.atrasado ? 'vermelho' : null }),
      }),
      d.foraDaLista ? H`<p class="dx-mt dx-pq">E mais ${plural(d.foraDaLista, 'prazo', 'prazos')} fora desta lista: exporte para o Excel ou escolha um dia em “Próximos dias”.</p>` : '',
    ]),
  });
}

/* ───────────── coluna lateral ───────────── */

function cartaoDosDias(d) {
  const f = d.filtros, escolhido = f.dia || (f.periodo === 'hoje' && !f.semana ? d.hoje : '');
  return ui.cartao({
    id: 'prazos-proximos',
    titulo: 'Próximos dias',
    corpo: ui.pilha([
      H`<div class="prazos-dias" role="group" aria-label="Prazos por dia">${d.proximos.map((x) => H`<button type="button" class="${x.dia === escolhido ? 'prazos-dia on' : 'prazos-dia'}" data-a="prazos.dia" data-dia="${x.dia}" aria-pressed="${x.dia === escolhido ? 'true' : 'false'}" title="${`${fmt.diaSemana(x.dia)}: ${plural(x.total, 'prazo', 'prazos')}`}"><small>${diaCurto(x.dia)}</small><b>${x.total}</b></button>`)}</div>`,
      H`<p class="dx-mt dx-pq">Adiante prazos de dias seguintes quando terminar os de hoje.</p>`,
    ]),
  });
}

function fichaDoRetorno(r) {
  const nome = semCliente(r.titulo, r.cliente);
  const pasta = r.casoId ? H` · <a href="${DX.rota('pasta', r.casoId)}">abrir pasta</a>` : '';
  const botao = ui.botao({ rotulo: r.daCiencia ? 'Abrir e dar ciência' : 'Abrir', tipo: r.daCiencia ? 'primario' : 'secundario', pequeno: true, acao: 'prazos.retorno', dados: { id: r.id, ciencia: r.daCiencia ? '1' : '' } });
  const ciente = r.ciencia ? ui.chip(`Ciência ${hojeOu(r.ciencia)}`, 'verde') : null;
  if (r.baixa) {
    return ui.ficha({
      tom: 'vermelho',
      titulo: `Pedido de baixa · ${r.cliente || nome}`,
      texto: DX.juntar([r.motivoBaixa || 'A parceira pediu a baixa', r.tentativas ? plural(r.tentativas, 'tentativa registrada', 'tentativas registradas') : ''], ' · '),
      rodape: H`${r.fatal ? `Prazo fatal ${fmt.data(r.fatal)}: decidir se peticiona com o que há ou pede dilação.` : 'Decidir se peticiona com o que há ou pede dilação.'}${pasta}`,
      acoes: [botao, ciente],
    });
  }
  return ui.ficha({
    titulo: H`${r.cliente || r.empresa} <span class="dx-mt">· prazo “${nome}”</span>`,
    texto: H`${DX.juntar([r.empresa, r.entregues.length ? `anexou ${r.entregues.join(' e ')}` : 'respondeu sem anexo'], ' ')}${r.entregueEm ? ` ${hojeOu(r.entregueEm)}` : ''}${pasta}`,
    rodape: DX.juntar([`${r.entregues.length} de ${r.pedidos} itens entregues`, r.fatal ? `fatal ${fmt.data(r.fatal)}` : ''], ' · '),
    acoes: [botao, ciente],
  });
}
function cartaoDosRetornos(d) {
  return ui.cartao({
    id: 'prazos-retornos',
    titulo: 'Retornos das parceiras',
    sub: 'Abrir registra a ciência. Dentro do prazo: cumprir com protocolo anexado ou devolver à parceira com orientações complementares.',
    corpo: d.pode.diligencias
      ? (d.retornos.length ? H`<div class="prazos-retornos">${d.retornos.map(fichaDoRetorno)}</div>`
        : ui.vazio('Nenhum retorno aguardando validação. Quando a parceira entregar o que foi pedido num prazo para ela, o retorno aparece aqui.', { icone: 'caixa' }))
      : ui.vazio('Os prazos para as parceiras são dos casos das indicações, que o seu perfil não acompanha.', { icone: 'cadeado' }),
  });
}

function cartaoDaParceira(d) {
  const pode = d.pode.editar && d.pode.diligencias;
  const motivo = pode ? null : !d.pode.diligencias ? 'Seu perfil não acompanha os casos das indicações.' : 'Seu perfil só consulta os prazos.';
  const comParceira = d.comParceira.map((x) => ui.ficha({
    titulo: semCliente(x.titulo, x.cliente),
    texto: DX.juntar([x.cliente, x.empresa], ' · '),
    rodape: DX.juntar([`vence ${fmt.data(x.vence)}`, x.fatal ? `fatal ${fmt.data(x.fatal)}` : '', x.maisPrazo ? 'pediu mais prazo' : '', x.etapa === 'Novo · dar ciência' ? 'parceira ainda sem ciência' : ''], ' · '),
    tom: x.maisPrazo ? 'laranja' : null,
    acao: 'prazos.retorno', dados: { id: x.id },
  }));
  return ui.cartao({
    id: 'prazos-parceira',
    titulo: 'Criar prazo para parceira',
    sub: 'Intimado a complementar documentos? Crie o prazo e a empresa parceira recebe o aviso no CRM dela.',
    corpo: ui.pilha([
      ui.botao({ rotulo: 'Novo prazo para parceira', largo: true, acao: 'prazos.diligencia.nova', desabilitado: !pode, titulo: motivo }),
      comParceira.length ? H`<div class="prazos-retornos"><h3 class="prazos-modal-h">Com a parceira (${comParceira.length})</h3>${comParceira}</div>` : '',
    ]),
  });
}

/* ───────────── agenda ───────────── */

function itemDaAgenda(i) {
  const cls = `prazos-item prazos-tom-${i.tipo}${i.apaga ? ' com-apagar' : ''}`;
  const titulo = DX.juntar([horaCurta(i.hora), i.titulo], ' · ');
  const miolo = H`<b>${titulo}</b>${i.detalhe ? H`<span>${i.detalhe}</span>` : ''}`;
  if (i.tipo === 'prazo') return H`<a class="${cls}" href="${DX.rota('prazo', i.id)}">${miolo}</a>`;
  if (i.tipo === 'parceira') return H`<button type="button" class="${cls}" data-a="prazos.retorno" data-id="${i.id}">${miolo}</button>`;
  const apagar = i.apaga ? ui.botao({ icone: 'lixeira', titulo: `Apagar “${i.titulo}”`, pequeno: true, tipo: 'texto', acao: 'prazos.compromisso.apagar', dados: { id: i.agendaId }, confirma: `Apagar o compromisso “${i.titulo}”?`, perigo: true }) : '';
  const pasta = i.casoId ? rotaDoCaso(i.funil, i.casoId) : '';
  if (pasta && !apagar) return H`<a class="${cls}" href="${pasta}">${miolo}</a>`;
  // Com a lixeira, só o título leva à pasta: um link não pode conter outro botão.
  const corpo = pasta ? H`<b><a href="${pasta}">${titulo}</a></b>${i.detalhe ? H`<span>${i.detalhe}</span>` : ''}` : miolo;
  return H`<div class="${cls}">${corpo}${apagar ? H`<span class="prazos-apagar">${apagar}</span>` : ''}</div>`;
}
function cartaoDaAgenda(d) {
  const a = d.agenda, vazia = a.dias.every((x) => !x.itens.length);
  const legenda = H`<div class="prazos-legenda">${LEGENDA.map(([tipo, rotulo]) => H`<span><i class="prazos-tom-${tipo}"></i>${rotulo}</span>`)}</div>`;
  const podeIncluir = d.pode.editar;
  const botoes = ui.fila([
    legenda,
    ui.botao({ rotulo: '+ Compromisso', acao: 'prazos.compromisso', desabilitado: !podeIncluir, titulo: podeIncluir ? (a.dono ? 'O compromisso entra na sua agenda' : null) : 'Seu perfil só consulta os prazos.' }),
    ui.botao({ rotulo: 'Sincronizar com Google/Outlook', acao: 'prazos.sincronizar' }),
  ]);
  const colunas = a.dias.map((x) => H`<div class="${x.dia === d.hoje ? 'prazos-coluna hoje' : 'prazos-coluna'}"><h3>${diaCurto(x.dia)}</h3>${x.itens.length ? x.itens.map(itemDaAgenda) : H`<p class="prazos-livre">Nada marcado</p>`}${x.maisPrazos ? H`<button type="button" class="dx-bt txt pq" data-a="prazos.dia" data-dia="${x.dia}">+ ${plural(x.maisPrazos, 'prazo', 'prazos')}</button>` : ''}</div>`);
  return ui.cartao({
    id: 'prazos-agenda',
    titulo: `Agenda · semana de ${semanaPorExtenso(d.semana.de, d.semana.ate)}${a.dono ? ` · ${a.dono}` : ''}`,
    corpo: ui.pilha([
      botoes,
      vazia ? ui.nota('Nada marcado nesta semana. Aqui aparecem os prazos pela data interna, as audiências dos casos, os vencimentos dos prazos das parceiras e os compromissos que você incluir.', 'cinza') : '',
      H`<div class="prazos-semana" style="${`--n:${a.dias.length}`}">${colunas}</div>`,
    ]),
  });
}

/* ───────────── consultas ao supervisor ───────────── */

const SITUACAO_DA_CONSULTA = { aguardando: ['Com o supervisor', 'laranja'], respondida: ['Respondida', 'azul'], validada: ['Devolvido para cumprir', 'verde'] };
function consulta(d, k) {
  const [rotulo, tom] = SITUACAO_DA_CONSULTA[k.status] || ['', 'cinza'];
  const podeResponder = d.pode.editar && k.status !== 'validada' && (k.minha || d.pode.supervisor);
  const msgs = k.mensagens.map((m, i) => H`<div class="prazos-msg">${m.meu ? '' : H`<b>${m.autor}:</b> `}${m.texto}<small>${DX.juntar([m.meu ? 'Você' : '', hojeOu(m.quando), i === k.mensagens.length - 1 && k.status === 'validada' ? 'validado e devolvido' : ''], ' · ')}</small></div>`);
  return H`<article class="${`prazos-consulta ${k.status}`}" data-consulta="${k.id}">
    <div class="prazos-consulta-cab"><b>${k.prazoId ? H`<a href="${DX.rota('prazo', k.prazoId)}">${k.assunto}</a>` : k.assunto}</b>${ui.chip(rotulo, tom)}</div>
    ${d.pode.supervisor && !k.minha ? H`<span class="dx-mt dx-pq">De ${k.autor}</span>` : ''}
    ${k.antes ? H`<span class="dx-mt dx-pq">${plural(k.antes, 'mensagem anterior', 'mensagens anteriores')}</span>` : ''}
    ${msgs}
    ${podeResponder ? H`<details class="prazos-responder"><summary class="dx-bt txt pq">${k.minha ? 'Complementar a consulta' : 'Responder'}</summary><form data-f="prazos.consulta.responder" class="prazos-replica">${ui.campo({ tipo: 'oculto', nome: 'id', valor: k.id })}${ui.campo({ rotulo: k.minha ? 'Mensagem ao supervisor' : 'Resposta ao advogado', nome: 'texto', tipo: 'area', linhas: 2, obrigatorio: true, min: 2, max: 4000, dica: k.minha ? 'Complemente a consulta…' : 'Oriente o advogado…' })}${ui.botao({ rotulo: 'Enviar', pequeno: true, enviar: true })}</form></details>` : ''}
  </article>`;
}
function cartaoDasConsultas(d) {
  const k = d.consultas;
  if (!k) {
    return ui.cartao({ id: 'prazos-consultas', titulo: 'Consultas ao supervisor', corpo: ui.vazio('As consultas são trocadas entre os advogados e o supervisor das peças. Seu perfil acompanha os prazos sem participar delas.', { icone: 'conversa' }) });
  }
  const nova = !d.pode.consultar ? '' : k.prazos.length ? H`<form data-f="prazos.consulta" class="dx-pilha">
      ${ui.campo({ rotulo: 'Nova consulta em um prazo', nome: 'prazoId', tipo: 'selecao', obrigatorio: true, opcoes: k.prazos.map((p) => ({ valor: p.id, rotulo: p.rotulo })), vazio: 'Escolha o prazo…' })}
      ${ui.campo({ nome: 'texto', tipo: 'area', linhas: 3, obrigatorio: true, min: 10, max: 4000, dica: 'Digite @ para mencionar o supervisor e descreva a dúvida', atributos: { 'aria-label': 'Texto da consulta' } })}
      ${ui.botao({ rotulo: 'Enviar ao supervisor para validação', tipo: 'escuro', largo: true, enviar: true })}
    </form>` : ui.nota('Você não tem prazo em curso agora: a consulta ao supervisor é feita sobre um prazo.', 'cinza');
  return ui.cartao({
    id: 'prazos-consultas',
    titulo: 'Consultas ao supervisor',
    acoes: k.aguardando ? ui.chip(`${k.aguardando} aguardando`, 'laranja') : k.respondidas ? ui.chip(plural(k.respondidas, 'respondida', 'respondidas'), 'azul') : null,
    corpo: ui.pilha([
      k.itens.length ? H`<div class="prazos-consultas">${k.itens.map((x) => consulta(d, x))}</div>`
        : ui.vazio(d.pode.supervisor ? 'Nenhuma consulta dos advogados. Quando um advogado tiver dúvida num prazo, a consulta chega aqui para você responder.'
          : k.prazos.length ? 'Nenhuma consulta ainda. Escolha um prazo abaixo e descreva a dúvida: o supervisor responde aqui.'
            : 'Nenhuma consulta ainda. Quando tiver dúvida num prazo em curso, descreva aqui: o supervisor responde nesta lista.', { icone: 'conversa' }),
      nova,
    ]),
  });
}

/* ───────────── ferramentas ───────────── */

function ferramenta(titulo, texto, o) {
  if (o.sem) return H`<div class="prazos-sem">${ui.ficha({ titulo, texto, rodape: o.sem })}</div>`;
  return ui.ficha(Object.assign({ titulo, texto }, o.href ? { href: o.href } : { acao: o.acao }));
}
function cartaoDasFerramentas(d) {
  const acervo = DX.pode('acervo'), edita = d.pode.editar;
  const semAcervo = acervo ? null : 'Seu perfil não acessa o acervo.';
  const itens = [
    ferramenta('Minuta com IA', 'Rascunho de réplica, emenda ou recurso a partir da contestação e da sentença do caso', { acao: 'prazos.minuta' }),
    ferramenta('Modelos de petição', 'Biblioteca por tipo de ação, preenchida com os dados do cliente', { href: DX.rota('acervo', 'modelos'), sem: semAcervo }),
    ferramenta('Calculadora de prazos', 'Dias úteis com feriados nacionais, estaduais e do tribunal', { acao: 'prazos.calculadora' }),
    ferramenta('Checklist de protocolo', 'Confere documentos, custas e gratuidade antes de protocolar', { acao: 'prazos.checklist' }),
    ferramenta('Banco de teses', 'Teses e decisões favoráveis do escritório, por banco e tribunal', { href: DX.rota('acervo', 'jurisprudencias'), sem: semAcervo }),
    ferramenta('Delegar ao assistente', 'Envia tarefas de apoio a assistentes e estagiários, com prazo', { acao: 'prazos.delegar', sem: edita ? null : 'Seu perfil só consulta os prazos.' }),
    ferramenta('Anotações do caso', 'Notas internas que a parceira não vê, por processo', { acao: 'prazos.anotacoes' }),
    ferramenta('Falar com o cliente', 'Histórico da IA Caroline e envio de mensagem pelo WhatsApp oficial', { acao: 'prazos.falar' }),
  ];
  return ui.cartao({ id: 'prazos-ferramentas', titulo: 'Ferramentas do advogado', corpo: H`<div class="prazos-ferramentas">${ui.grade(itens, { colunas: 4 })}</div>` });
}

/* ───────────── a tela ───────────── */

function telaDePrazos(d) {
  return H`${topo(d)}
  ${indicadores(d)}
  <div class="prazos-alertas">${ui.grade([alertaClientes(d), alertaRetornos(d), alertaCoordenacao(d)], { min: 260 })}</div>
  ${cartaoDasPastas(d)}
  ${ui.duas([cartaoDaTabela(d)], [cartaoDosDias(d), cartaoDosRetornos(d), cartaoDaParceira(d)], { estreita: true })}
  <div class="prazos-baixo">${ui.duas([cartaoDaAgenda(d)], [cartaoDasConsultas(d)])}</div>
  ${cartaoDasFerramentas(d)}`;
}

const filtrosDe = (q) => ({ periodo: q.periodo, semana: q.semana, advogado: q.advogado, dia: q.dia });
DX.tela('prazos', {
  titulo: 'Meus prazos',
  abrir: async ({ q }) => {
    casosGuardados = null;
    try {
      painel = await DX.api(DX.url('/api/prazos/painel', filtrosDe(q)));
    } catch (e) {
      // Endereço guardado com um filtro que já não vale (um dia que passou, um advogado que saiu): abre sem filtro.
      if (e.status !== 400 || !Object.values(filtrosDe(q)).some(Boolean)) throw e;
      history.replaceState(null, '', DX.rota('prazos'));
      painel = await DX.api('/api/prazos/painel');
      DX.aviso(`${e.message} A lista abriu sem o filtro.`, true);
    }
    painel.amanha = proximoUtil(painel.hoje);
    return telaDePrazos(painel);
  },
});
// Próximo dia útil (sem feriados: é só para pintar o prazo fatal que está perto).
function proximoUtil(dia) {
  const d = new Date(`${dia}T12:00:00Z`);
  do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

// Filtros ficam no endereço (dá para voltar e mandar o link), sem criar um passo no histórico a cada clique.
function trocar(mudanca) {
  const q = Object.assign({}, filtrosDe((DX.atual() || {}).q || {}), mudanca);
  history.replaceState(null, '', DX.rota('prazos', q));
  return DX.recarregar();
}
DX.acao('prazos.periodo', ({ id }) => trocar({ periodo: id === 'hoje' ? '' : id, dia: '' }));
DX.acao('prazos.dia', ({ dia }) => trocar({ dia: dia === painel.hoje ? '' : dia, periodo: '' }));
DX.acao('prazos.semana', ({ valor }) => trocar({ semana: valor === '0' ? '' : valor, dia: '' }));
DX.acao('prazos.advogado', ({ valor }) => trocar({ advogado: valor, dia: '' }));

/* ───────────── abrir prazo e exportar ───────────── */

DX.acao('prazos.abrir', async ({ id, ciencia }) => {
  // "Abrir" registra a ciência do advogado do prazo (o servidor só grava quando cabe).
  if (ciencia) await DX.api('/api/prazos/ciencia', { id: Number(id) });
  DX.ir(DX.rota('prazo', id));
});
DX.acao('prazos.pasta', async ({ id, funil, ciencia }) => {
  if (ciencia) await DX.api('/api/prazos/pasta-ciencia', { id: Number(id) });
  DX.ir(rotaDaConferencia(funil, id));
});

DX.acao('prazos.exportar', () => {
  const d = painel, todos = d.pode.todos && !d.dono;
  const situacao = (p) => DX.juntarTexto([p.atrasado ? 'Atrasado' : p.dataInterna === d.hoje ? 'Hoje' : 'No prazo', p.comSupervisor ? 'com o supervisor' : '', p.revisao === 'ajuste' ? 'ajuste pedido' : ''], ' · ');
  const cab = ['Prioridade', 'Prazo', 'Cliente', 'Processo / caso', ...(todos ? ['Advogado'] : []), 'Data interna', 'Prazo fatal', 'Situação'];
  const linhas = d.prazos.map((p) => [p.etiqueta, p.tipo, p.cliente, p.sub, ...(todos ? [p.advogado] : []), dataBr(p.dataInterna), p.dataFatal ? dataBr(p.dataFatal) : p.andamento ? `${diasAndamento()} úteis` : '', situacao(p)]);
  if (!linhas.length) { DX.aviso('Não há prazo na lista para exportar. Troque o período ou o dia.', true); return; }
  DX.csv(`prazos-${d.dono ? d.dono.nome.replace(/^(Dra?\.)\s*/, '').replace(/\s+/g, '-').toLowerCase() : 'equipe'}-${d.hoje}.csv`, cab, linhas);
  DX.aviso(`${plural(linhas.length, 'prazo exportado', 'prazos exportados')}.`);
});

/* ───────────── alertas da coordenação ───────────── */

DX.acao('prazos.coordenacao', () => {
  const k = painel.alertas.coordenacao;
  const pecas = k.pecas.map((p) => ({ quando: p.quando, titulo: H`<a href="${DX.rota('prazo', p.id)}">${p.prazo}</a>`, texto: `${p.situacao === 'validada' ? 'Peça validada' : 'Ajuste pedido'}${p.nota ? `: ${p.nota}` : ''}`, quem: p.por, tom: p.situacao === 'validada' ? 'verde' : 'vermelho' }));
  const auto = k.automaticos.map((a) => ({ titulo: H`<a href="${DX.rota('prazo', a.id)}">${a.prazo}</a>`, texto: DX.juntar([a.dias == null ? 'processo sem movimentação' : `sem movimentação há ${a.dias} dias`, a.semCiencia ? 'sem ciência ainda' : ''], ' · '), tom: 'laranja' }));
  const avisos = k.avisos.map((a) => ({ quando: a.quando, titulo: a.paraMim ? 'Para você' : 'Para a equipe', texto: a.texto, quem: a.autor }));
  DX.modal('Coordenador e automações', ui.pilha([
    H`<h3 class="prazos-modal-h">Peças revisadas pelo supervisor</h3>`, pecas.length ? ui.linhaTempo(pecas) : ui.vazio('Nenhuma peça revisada nos prazos em curso.'),
    H`<h3 class="prazos-modal-h">Prazos criados pela automação</h3>`, auto.length ? ui.linhaTempo(auto) : ui.vazio('Nenhum prazo automático em curso.'),
    H`<h3 class="prazos-modal-h">Avisos da coordenação</h3>`, avisos.length ? ui.linhaTempo(avisos) : ui.vazio('Nenhum aviso ativo.'),
  ]), { largura: 'grande' });
});

/* ───────────── diligências da parceira ───────────── */

let diligencia = null;                  // a aberta no modal
const COLUNAS_DA_DILIGENCIA = { novo: ['Com a parceira · sem ciência', 'laranja'], andamento: ['Com a parceira', 'azul'], validando: ['Aguardando a sua validação', 'roxo'], baixado: ['Encerrada', 'cinza'] };
function corpoDaDiligencia(g) {
  const [etapa, tom] = COLUNAS_DA_DILIGENCIA[g.coluna] || [g.etapa, 'cinza'];
  const pode = g.pode || {};
  const itens = g.itens.map((i) => H`<li><span><b>${i.n}.</b> ${i.nome}${i.arquivo ? H`<br><small class="dx-mt">${DX.juntar([i.arquivo, i.tamanho ? fmt.tamanho(i.tamanho) : '', i.em ? fmt.dataHora(i.em) : ''], ' · ')}</small>` : ''}</span>${i.arquivo ? ui.botao({ rotulo: 'Baixar', icone: 'baixar', pequeno: true, acao: 'prazos.dil.arquivo', dados: { id: g.id, n: i.n } }) : ui.chip('Não entregue', 'cinza')}</li>`);
  const conversa = g.conversa.map((m) => ({ de: m.de === 'parceira' ? 'cliente' : 'humano', texto: m.texto, quando: m.quando, quem: m.quem }));
  const semValidar = pode.decidir ? null : 'A validação é feita quando a parceira devolve o prazo (etapa “Com o advogado · validando”).';
  const semProrrogar = pode.prorrogar ? null : 'O vencimento só muda enquanto o prazo está com a parceira.';
  return ui.pilha([
    ui.fila([ui.chip(etapa, tom), g.baixa ? ui.chip('Pedido de baixa', 'vermelho') : null, g.ciencia ? ui.chip(`Sua ciência: ${fmt.dataHora(g.ciencia)}`, 'verde') : null, g.maisPrazo ? ui.chip('A parceira pediu mais prazo', 'laranja') : null]),
    ui.fatos([
      { rotulo: 'Parceira', valor: g.empresa || '—', sub: g.parceiraCienteEm ? `ciente ${fmt.dataHora(g.parceiraCienteEm)}${g.parceiraCientePor ? ` · ${g.parceiraCientePor}` : ''}` : 'ainda sem ciência' },
      { rotulo: 'Caso', valor: g.casoId ? H`<a href="${DX.rota('pasta', g.casoId)}">${g.numeroCaso || `Caso ${g.casoId}`}</a>` : '—', sub: g.cliente },
      { rotulo: 'Vencimento', valor: fmt.data(g.vence) },
      { rotulo: 'Prazo fatal', valor: g.fatal ? fmt.data(g.fatal) : '—' },
    ]),
    g.maisPrazo ? ui.nota(`Pedido de mais prazo da parceira: ${g.maisPrazo}`, 'laranja') : '',
    g.baixa ? ui.pilha([
      ui.nota(`Pedido de baixa: ${g.motivoBaixa || 'sem motivo informado'}${g.tentativas.length ? ` · ${plural(g.tentativas.length, 'tentativa registrada', 'tentativas registradas')}` : ''}. Validar aprova a baixa com o termo de risco; recusar devolve à parceira com a sua orientação.`, 'vermelho'),
      g.tentativas.length ? ui.linhaTempo(g.tentativas.map((t) => ({ quando: t.data, titulo: t.meio, texto: t.resultado }))) : '',
      g.informacoes ? H`<p class="dx-pq">${g.informacoes}</p>` : '',
    ]) : '',
    H`<h3 class="prazos-modal-h">O que foi pedido</h3><p class="prazos-pedido">${g.pedido || 'Sem descrição.'}</p>`,
    g.itens.length ? H`<ul class="prazos-dil-itens">${itens}</ul>` : '',
    g.recusas ? ui.nota(`Devolvido ${plural(g.recusas, 'vez', 'vezes')} à parceira${g.orientacao ? `. Última orientação: ${g.orientacao}` : ''}`, 'cinza') : '',
    H`<h3 class="prazos-modal-h">Conversa com a parceira</h3>`,
    ui.conversa(conversa, { vazio: 'Nenhuma mensagem ainda.', altura: 260 }),
    pode.decidir || pode.prorrogar || pode.responder ? H`<div class="dx-modal-pe">
      ${ui.botao({ rotulo: 'Responder', icone: 'enviar', acao: 'prazos.dil.responder', desabilitado: !pode.responder, titulo: pode.responder ? null : 'Este prazo da parceira já foi encerrado.' })}
      ${ui.botao({ rotulo: 'Prorrogar', icone: 'calendario', acao: 'prazos.dil.prorrogar', desabilitado: !pode.prorrogar, titulo: semProrrogar })}
      ${ui.botao({ rotulo: 'Recusar com orientação', tipo: 'perigo', acao: 'prazos.dil.recusar', desabilitado: !pode.decidir, titulo: semValidar })}
      ${ui.botao({ rotulo: g.baixa ? 'Validar a baixa' : 'Validar', tipo: 'verde', icone: 'check', acao: 'prazos.dil.validar', desabilitado: !pode.decidir, titulo: semValidar,
        confirma: g.baixa ? 'Validar o pedido de baixa? O prazo da parceira é encerrado com o termo de risco e o caso segue com o que há.' : 'Validar a entrega? O prazo da parceira é cumprido e baixado.' })}
    </div>` : ui.nota('Seu perfil só consulta este prazo da parceira.', 'cinza'),
  ]);
}
DX.acao('prazos.retorno', async ({ id, ciencia }) => {
  diligencia = ciencia ? await DX.api('/api/prazos/diligencia-ciencia', { id: Number(id) }) : await DX.api(DX.url('/api/prazos/diligencia', { id }));
  DX.modal(DX.juntar([semCliente(diligencia.titulo, diligencia.cliente), diligencia.cliente], ' · '), corpoDaDiligencia(diligencia), { largura: 'grande', aoFechar: ciencia ? () => DX.recarregar() : null });
  if (ciencia) DX.aviso('Ciência registrada no histórico do caso.');
});
DX.acao('prazos.dil.arquivo', ({ id, n }) => DX.baixar(DX.url('/api/prazos/diligencia-arquivo', { id, n })));
async function depoisDaDiligencia(texto) {
  DX.fecharModal();
  DX.aviso(texto);
  await DX.recarregar();
}
DX.acao('prazos.dil.validar', async () => {
  const r = await DX.api('/api/prazos/diligencia-decidir', { id: diligencia.id, decisao: 'validar' });
  await depoisDaDiligencia(`Validado: ${r.etapa}.`);
  pendencias(r);
});
DX.acao('prazos.dil.recusar', async () => {
  const r = await DX.perguntar('Recusar com orientação', [
    { nome: 'orientacao', rotulo: 'Orientação para a parceira', tipo: 'area', obrigatorio: true, min: 10, max: 2000, linhas: 4, ajuda: 'Vai como mensagem para a parceira, no Portal. O prazo volta para ela.' },
  ], { botao: 'Recusar e devolver', perigo: true, enviar: (v) => DX.api('/api/prazos/diligencia-decidir', { id: diligencia.id, decisao: 'recusar', orientacao: v.orientacao }) });
  if (!r) return;
  await depoisDaDiligencia(r.avisos ? 'Devolvido à parceira.' : 'Devolvido à parceira com a sua orientação.');
  pendencias(r);
});
DX.acao('prazos.dil.prorrogar', async () => {
  const g = diligencia;
  const r = await DX.perguntar('Prorrogar o prazo da parceira', [
    { nome: 'vence', rotulo: 'Novo vencimento', tipo: 'data', obrigatorio: true, min: painel.hoje, max: g.fatal || undefined, valor: g.vence, ajuda: g.fatal ? `Até o prazo fatal (${fmt.data(g.fatal)}).` : null },
    { nome: 'resposta', rotulo: 'Mensagem para a parceira', tipo: 'area', max: 2000, linhas: 3, ajuda: g.maisPrazo ? 'Ela pediu mais prazo: se a data não mudar, explique o porquê.' : 'Opcional.' },
  ], { botao: 'Prorrogar', enviar: (v) => DX.api('/api/prazos/diligencia-prorrogar', { id: g.id, vence: v.vence, resposta: v.resposta }) });
  if (!r) return;
  await depoisDaDiligencia(`Novo vencimento: ${fmt.data(r.vence)}.${r.avisos ? '' : ' A parceira foi avisada.'}`);
  pendencias(r);
});
DX.acao('prazos.dil.responder', async () => {
  const r = await DX.perguntar('Responder à parceira', [
    { nome: 'texto', rotulo: 'Mensagem', tipo: 'area', obrigatorio: true, min: 2, max: 2000, linhas: 4, ajuda: 'A parceira lê no Portal, na conversa deste prazo.' },
  ], { botao: 'Enviar', enviar: (v) => DX.api('/api/prazos/diligencia-comentar', { id: diligencia.id, texto: v.texto }) });
  if (r) await depoisDaDiligencia('Mensagem enviada à parceira.');
});

/* ───────────── casos para as ferramentas ───────────── */

async function casos() {
  if (!casosGuardados) casosGuardados = await DX.api(DX.url('/api/prazos/casos', { advogado: painel.filtros.advogado }));
  return casosGuardados;
}
const opcaoDoCaso = (k) => ({ valor: k.id, rotulo: DX.juntar([k.cliente, k.numero, k.tese], ' · ') });
const casoDe = (lista, id) => lista.find((k) => String(k.id) === String(id)) || null;
// Lista de um funil no teto do servidor (`corte`; seção 11 do contrato): só os casos mais recentes de cada funil entram na
// escolha, e a ferramenta avisa junto do campo do caso.
const parcial = (k) => (k.cortado ? `Leitura parcial: com ${fmt.numero(k.corte)} casos ativos ou mais num funil, só os ${fmt.numero(k.corte)} mais recentes de cada funil entram nesta lista.` : '');

DX.acao('prazos.diligencia.nova', async () => {
  const todos = await casos(), lista = todos.casos.filter((k) => k.comParceira);
  if (!lista.length) { DX.aviso('Nenhum caso ativo com empresa parceira: o prazo para a parceira é pedido num caso que veio de uma parceira.', true); return; }
  const r = await DX.perguntar('Novo prazo para parceira', [
    { nome: 'casoId', rotulo: 'Caso', tipo: 'selecao', obrigatorio: true, opcoes: lista.map(opcaoDoCaso), vazio: 'Escolha o caso…', ajuda: parcial(todos) },
    { nome: 'titulo', rotulo: 'Título', obrigatorio: true, min: 5, max: 160, dica: 'Ex.: Emenda à inicial — documentos' },
    { nome: 'pedido', rotulo: 'O que a parceira precisa fazer', tipo: 'area', obrigatorio: true, min: 10, max: 4000, linhas: 4 },
    { nome: 'itens', rotulo: 'Documentos pedidos', tipo: 'area', linhas: 3, max: 4200, ajuda: 'Um por linha (até 20). A parceira anexa cada um no Portal.' },
    { nome: 'vence', rotulo: 'Vencimento para a parceira', tipo: 'data', obrigatorio: true, min: painel.hoje },
    { nome: 'prazoFatal', rotulo: 'Prazo fatal (opcional)', tipo: 'data', min: painel.hoje },
  ], {
    botao: 'Criar e avisar a parceira', largura: 'grande',
    enviar: (v) => DX.api('/api/prazos/diligencia-criar', { casoId: Number(v.casoId), titulo: v.titulo, pedido: v.pedido, itens: String(v.itens || '').split('\n').map((s) => s.trim()).filter(Boolean), vence: v.vence, prazoFatal: v.prazoFatal }),
  });
  if (r) { DX.aviso('Prazo criado: a parceira recebe o aviso no Portal.'); await DX.recarregar(); }
});

/* ───────────── agenda ───────────── */

DX.acao('prazos.compromisso', async () => {
  const r = await DX.perguntar('Novo compromisso', [
    { nome: 'titulo', rotulo: 'O quê', obrigatorio: true, min: 2, max: 120, dica: 'Ex.: Retorno à cliente' },
    { nome: 'data', rotulo: 'Dia', tipo: 'data', obrigatorio: true, min: painel.hoje, valor: painel.hoje },
    { nome: 'hora', rotulo: 'Hora', tipo: 'hora' },
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'escolha', opcoes: TIPOS_DE_COMPROMISSO, valor: 'compromisso' },
    { nome: 'detalhe', rotulo: 'Detalhe', max: 300, dica: 'Ex.: Maria A. Souza · ligação' },
  ], { botao: 'Incluir na agenda', enviar: (v) => DX.api('/api/prazos/compromisso', v) });
  if (r) { DX.aviso(painel.agenda.dono ? 'Compromisso incluído na sua agenda.' : 'Compromisso incluído na agenda.'); await DX.recarregar(); }
});
DX.acao('prazos.compromisso.apagar', async ({ id }) => {
  await DX.api('/api/prazos/compromisso-apagar', { id: Number(id) });
  DX.aviso('Compromisso apagado.');
  await DX.recarregar();
});
DX.acao('prazos.sincronizar', () => {
  DX.modal('Sincronizar com Google/Outlook', ui.pilha([
    ui.naoConectado('agenda', 'A sincronização automática ainda não foi ligada: falta autorizar a agenda do escritório no Google ou na Microsoft e ligar essa autorização ao CRM. Enquanto isso, baixe a agenda e importe no seu calendário — os itens têm identificador fixo, então importar de novo atualiza em vez de duplicar.'),
    H`<ol class="dx-pq">
      <li>Baixe o arquivo: prazos pela data interna, audiências dos casos, vencimentos dos prazos das parceiras e os seus compromissos das próximas 4 semanas.</li>
      <li>Google Agenda: Configurações → Importar e exportar → Importar. Outlook: Adicionar calendário → Carregar do arquivo.</li>
      <li>Repita quando quiser atualizar: o que mudou no CRM só chega ao calendário quando você importar de novo.</li>
    </ol>`,
    H`<div class="dx-modal-pe">${ui.botao({ rotulo: 'Baixar agenda (.ics)', tipo: 'primario', icone: 'baixar', acao: 'prazos.ics' })}</div>`,
  ]), { largura: 'media' });
});
DX.acao('prazos.ics', () => DX.baixar(DX.url('/api/prazos/agenda-ics', { advogado: painel.filtros.advogado })));

/* ───────────── consultas ───────────── */

DX.form('prazos.consulta', async (c) => {
  await DX.api('/api/prazos/consulta-abrir', { prazoId: Number(c.prazoId), texto: c.texto });
  DX.aviso('Consulta enviada ao supervisor.');
  await DX.recarregar();
});
DX.form('prazos.consulta.responder', async (c) => {
  await DX.api('/api/prazos/consulta-responder', { id: Number(c.id), texto: c.texto });
  DX.aviso('Mensagem enviada.');
  await DX.recarregar();
});

/* ───────────── ferramentas ───────────── */

DX.acao('prazos.minuta', () => {
  DX.modal('Minuta com IA', ui.pilha([
    ui.naoConectado('ia', 'A minuta com IA precisa de um serviço de inteligência artificial contratado pelo escritório e ligado ao CRM, com acesso às peças do caso. Até lá nenhuma minuta é gerada. Enquanto isso, parta dos modelos de petição do acervo e da contestação ou sentença que está na pasta do cliente.', {
      acoes: DX.pode('acervo') ? ui.botao({ rotulo: 'Abrir os modelos de petição', icone: 'documento', pequeno: true, href: DX.rota('acervo', 'modelos') }) : null,
    }),
  ]), { largura: 'media' });
});

DX.acao('prazos.calculadora', () => {
  DX.modal('Calculadora de prazos', H`<form data-f="prazos.calcular" class="dx-pilha">
    ${ui.campos([
      { rotulo: 'Data da intimação (início)', nome: 'inicio', tipo: 'data', obrigatorio: true, valor: painel.hoje },
      { rotulo: 'Prazo em dias', nome: 'dias', tipo: 'numero', obrigatorio: true, min: 1, max: 3650, valor: 15 },
      { rotulo: 'Contagem', nome: 'tipo', tipo: 'escolha', opcoes: [{ valor: 'uteis', rotulo: 'Dias úteis' }, { valor: 'corridos', rotulo: 'Dias corridos' }], valor: 'uteis', largo: true },
      { rotulo: 'Recesso da Justiça (20/12 a 20/01)', nome: 'recesso', tipo: 'escolha', opcoes: [{ valor: 'suspende', rotulo: 'Não conta' }, { valor: 'corre', rotulo: 'Conta (causa que corre no recesso)' }], valor: 'suspende', largo: true },
    ], { colunas: 2 })}
    ${ui.nota('O dia do início não conta. A conta considera fins de semana, feriados nacionais (fixos e móveis) e, em dias úteis, o recesso de 20/12 a 20/01; feriados estaduais, municipais e suspensões do tribunal ainda não estão cadastrados: confira no calendário do tribunal.', 'cinza')}
    <div class="dx-modal-pe">${ui.botao({ rotulo: 'Calcular', tipo: 'primario', enviar: true })}</div>
    <div class="prazos-calc-r" aria-live="polite"></div>
  </form>`, { largura: 'media' });
});
DX.form('prazos.calcular', async (c, form) => {
  const r = await DX.api(DX.url('/api/prazos/calcular', { inicio: c.inicio, dias: c.dias, tipo: c.tipo, recesso: c.recesso }));
  DX.montar(form.querySelector('.prazos-calc-r'), ui.pilha([
    ui.fatos([
      { rotulo: 'Vence em', valor: fmt.dataLonga(r.vence), sub: r.prorrogado ? `A contagem terminou em ${fmt.data(r.fim)}, que não é dia útil: vai para o próximo dia útil.` : null },
      { rotulo: 'Contagem', valor: `${r.dias} ${r.tipo === 'uteis' ? 'dias úteis' : 'dias corridos'}`, sub: `${plural(r.uteis, 'dia útil', 'dias úteis')} · ${plural(r.corridos, 'dia corrido', 'dias corridos')} desde ${fmt.data(r.inicio)}` },
    ]),
    r.recesso ? ui.nota(r.recesso === 'descontado' ? 'O recesso da Justiça, de 20/12 a 20/01, foi descontado: o prazo não corre nesses dias.' : 'O período passa pelo recesso da Justiça, de 20/12 a 20/01, e esses dias foram contados.', r.recesso === 'descontado' ? 'azul' : 'laranja') : '',
    r.feriados.length ? ui.nota(`Feriados no caminho: ${r.feriados.map((f) => fmt.data(f)).join(', ')}.`, 'azul') : '',
  ]));
});

DX.acao('prazos.checklist', () => {
  DX.modal('Checklist de protocolo', ui.pilha([
    H`<p class="dx-mt dx-pq">Confira cada item antes de protocolar. A marcação vale só nesta tela: nada é gravado.</p>`,
    H`<div class="prazos-checklist">${CHECKLIST_PROTOCOLO.map((t, i) => ui.campo({ tipo: 'caixa', nome: `item${i}`, rotulo: t, atributos: { 'data-a': 'prazos.checklist.marcar' } }))}</div>`,
    H`<p class="dx-forte prazos-check-conta" aria-live="polite">0 de ${CHECKLIST_PROTOCOLO.length} conferidos</p>`,
    H`<div class="dx-modal-pe">${ui.botao({ rotulo: 'Limpar marcações', acao: 'prazos.checklist.limpar' })}</div>`,
  ]), { largura: 'media' });
});
function contarChecklist(el) {
  const caixa = el.closest('.dx-modal'), marcados = caixa.querySelectorAll('.prazos-checklist input:checked').length;
  caixa.querySelector('.prazos-check-conta').textContent = marcados === CHECKLIST_PROTOCOLO.length ? 'Tudo conferido: pode protocolar.' : `${marcados} de ${CHECKLIST_PROTOCOLO.length} conferidos`;
}
DX.acao('prazos.checklist.marcar', (dados, el) => contarChecklist(el));
DX.acao('prazos.checklist.limpar', (dados, el) => {
  el.closest('.dx-modal').querySelectorAll('.prazos-checklist input').forEach((c) => { c.checked = false; });
  contarChecklist(el);
});

DX.acao('prazos.delegar', async () => {
  const k = await casos();
  if (!k.colaboradores.length) { DX.aviso('Nenhum outro colaborador ativo no Bitrix24 para receber a tarefa.', true); return; }
  const r = await DX.perguntar('Delegar ao assistente', [
    { nome: 'responsavelId', rotulo: 'Para quem', tipo: 'selecao', obrigatorio: true, opcoes: k.colaboradores.map((u) => ({ valor: u.id, rotulo: DX.juntar([u.nome, u.cargo], ' · ') })), vazio: 'Escolha o colaborador…' },
    { nome: 'titulo', rotulo: 'Tarefa', obrigatorio: true, min: 5, max: 160, dica: 'Ex.: Juntar o comprovante de custas' },
    { nome: 'descricao', rotulo: 'Orientações', tipo: 'area', max: 2000, linhas: 3 },
    { nome: 'prazo', rotulo: 'Prazo', tipo: 'data', obrigatorio: true, min: painel.hoje },
    { nome: 'casoId', rotulo: 'Caso (opcional)', tipo: 'selecao', opcoes: k.casos.map(opcaoDoCaso), vazio: 'Sem caso', ajuda: parcial(k) },
  ], { botao: 'Criar tarefa no Bitrix24', largura: 'grande', enviar: async (v) => { delegada = await DX.api('/api/prazos/delegar', { ...v, casoId: v.casoId ? Number(v.casoId) : '' }); } });
  if (r) { DX.aviso(`Tarefa criada no Bitrix24 para ${delegada.responsavel}.`); pendencias(delegada); }
});
let delegada = null;

DX.acao('prazos.anotacoes', async () => {
  const k = await casos();
  if (!k.casos.length) { DX.aviso('Nenhum caso ativo para anotar.', true); return; }
  DX.modal('Anotações do caso', ui.pilha([
    H`<p class="dx-mt dx-pq">Notas internas: ficam no histórico do caso e a parceira não vê.</p>`,
    ui.campo({ rotulo: 'Caso', nome: 'caso', tipo: 'selecao', opcoes: k.casos.map(opcaoDoCaso), vazio: 'Escolha o caso…', ajuda: parcial(k), atributos: { 'data-a': 'prazos.anotacoes.caso' } }),
    H`<div class="prazos-notas"></div>`,
  ]), { largura: 'grande' });
});
async function mostrarNotas(caixa, casoId) {
  const alvo = caixa.querySelector('.prazos-notas');
  if (!casoId) { DX.montar(alvo, H``); return; }
  const r = await DX.api(DX.url('/api/prazos/anotacoes', { caso: casoId }));
  DX.montar(alvo, ui.pilha([
    r.notas.length ? ui.linhaTempo(r.notas.map((n) => ({ quando: n.quando, titulo: n.titulo, texto: n.texto, quem: n.quem }))) : ui.vazio('Nenhuma anotação neste caso ainda.', { icone: 'lapis' }),
    painel.pode.editar ? H`<form data-f="prazos.anotacao" class="dx-pilha">
      ${ui.campo({ tipo: 'oculto', nome: 'casoId', valor: r.caso.id })}
      ${ui.campo({ rotulo: 'Título (opcional)', nome: 'titulo', max: 200, dica: 'Anotação do caso' })}
      ${ui.campo({ rotulo: 'Anotação', nome: 'texto', tipo: 'area', obrigatorio: true, min: 5, max: 4000, linhas: 3 })}
      <div class="dx-modal-pe">${ui.botao({ rotulo: 'Salvar anotação', tipo: 'primario', enviar: true })}</div>
    </form>` : '',
  ]));
}
DX.acao('prazos.anotacoes.caso', ({ valor }, el) => mostrarNotas(el.closest('.dx-modal'), valor));
DX.form('prazos.anotacao', async (c, form) => {
  await DX.api('/api/prazos/anotacao', { casoId: Number(c.casoId), titulo: c.titulo, texto: c.texto });
  DX.aviso('Anotação salva no histórico do caso.');
  await mostrarNotas(form.closest('.dx-modal'), c.casoId);
});

DX.acao('prazos.falar', async () => {
  const k = await casos();
  if (!k.casos.length) { DX.aviso('Nenhum caso ativo para falar com o cliente.', true); return; }
  DX.modal('Falar com o cliente', ui.pilha([
    ui.naoConectado('whatsapp', 'O WhatsApp oficial do escritório não está ligado ao CRM: a conversa abre no WhatsApp Web, em outra aba, e não fica registrada aqui. Depois de falar, registre o combinado em “Anotações do caso”.'),
    ui.campo({ rotulo: 'Caso', nome: 'caso', tipo: 'selecao', opcoes: k.casos.map(opcaoDoCaso), vazio: 'Escolha o caso…', ajuda: parcial(k), atributos: { 'data-a': 'prazos.falar.caso' } }),
    H`<div class="prazos-wa"></div>`,
  ]), { largura: 'media' });
});
DX.acao('prazos.falar.caso', async ({ valor }, el) => {
  const alvo = el.closest('.dx-modal').querySelector('.prazos-wa'), k = casoDe((await casos()).casos, valor);
  if (!k) { DX.montar(alvo, H``); return; }
  // No modo de exemplo os telefones são fictícios (podem ser de alguém de verdade): o link abre sem destinatário.
  // O número já vem só com dígitos do servidor; o filtro aqui garante que nada além disso entra no endereço.
  const fone = DX.eu.demo ? '' : String(k.whats || '').replace(/\D/g, '');
  const rota = ROTA_DA_PASTA[k.funil];
  DX.montar(alvo, ui.pilha([
    ui.fatos([{ rotulo: 'Cliente', valor: k.cliente, sub: k.numero }, { rotulo: 'Telefone', valor: k.telefone ? fmt.telefone(k.telefone) : 'Sem telefone no cadastro' }]),
    DX.eu.demo && k.telefone ? ui.nota('Dados de exemplo: o telefone é fictício, então o WhatsApp abre sem destinatário.', 'cinza') : '',
    !k.whats && k.telefone ? ui.nota('O telefone do cadastro não está num formato que o WhatsApp reconheça: o link abre sem destinatário.', 'laranja') : '',
    ui.fila([
      H`<a class="dx-bt verde" href="${`https://wa.me/${fone}`}" target="_blank" rel="noopener noreferrer">${ui.icone('externo')}<span>Abrir no WhatsApp Web</span></a>`,
      painel.pode.ia ? ui.botao({ rotulo: 'Histórico da IA Caroline', icone: 'conversa', href: DX.rota('ia') }) : null,
      rota ? ui.botao({ rotulo: 'Abrir a pasta', icone: 'pasta', href: DX.rota(rota, k.id) }) : null,
    ]),
  ]));
});
})();
