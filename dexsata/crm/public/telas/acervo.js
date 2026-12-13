/*
 * CRM DEXSATA — módulo "acervo": #acervo/<classe> (jurisprudencias | modelos), o acervo de jurisprudências e de modelos
 * de peça que a tela do prazo (página 12) sugere. Lista com busca e filtro por tese; baixar; enviar e apagar para quem edita.
 * Só fala com /api/acervo/….
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui, fmt = DX.fmt;

DX.css(`
.acervo-abas { margin: 18px 0 var(--dx-vao); }
.acervo-busca { display: flex; align-items: flex-start; gap: 8px; }
.acervo-busca .dx-campo { flex: 1 1 auto; min-width: 0; }
.acervo-envio { display: flex; align-items: flex-start; flex-wrap: wrap; gap: 8px; }
.acervo-envio .dx-campo { flex: 1 1 240px; min-width: 0; }
.acervo-acoes { display: inline-flex; gap: 2px; }
`);

const CLASSES = [['jurisprudencias', 'Jurisprudências'], ['modelos', 'Modelos de peça']];
const MAX_MB = 10;
let l = null;   // a última resposta de /api/acervo/listar

DX.tela('acervo', {
  titulo: 'Acervo', menu: 'prazos',
  abrir: async ({ args, q }) => {
    const classe = CLASSES.some(([c]) => c === args[0]) ? args[0] : 'jurisprudencias';
    l = await DX.api(DX.url('/api/acervo/listar', { classe, busca: String(q.busca || '').slice(0, 80), categoria: String(q.categoria || '').slice(0, 80) }));
    DX.titulo(`Acervo · ${l.nome}`);
    return tela();
  },
});

const juris = () => l.classe === 'jurisprudencias';

function tela() {
  const abas = ui.abas(CLASSES.map(([id, rotulo]) => ({ id, rotulo, href: DX.rota('acervo', id) })), l.classe);
  const cab = ui.cabecalho({
    trilha: [{ rotulo: 'Meus prazos', href: DX.rota('prazos') }, { rotulo: 'Acervo' }],
    titulo: 'Jurisprudências e modelos de peça',
    sub: `O acervo do escritório fica no Drive do Bitrix24, na pasta Acervo/${l.nome}, com uma subpasta por tese. A tela do prazo sugere daqui as decisões e os modelos de cada caso.`,
  });
  return H`${cab}<nav class="acervo-abas" aria-label="Acervo">${abas}</nav>${l.total ? ui.duas([cartaoLista()], [cartaoEnvio(), cartaoComo()].filter(Boolean)) : vazio()}`;
}

function comoAlimentar() {
  return `Para alimentar o acervo, a diretoria ou a coordenação técnica envia ${juris() ? 'as decisões em PDF' : 'os modelos em Word (.docx)'} por esta tela, escolhendo a tese, ou coloca os arquivos direto no Drive do Bitrix24, na pasta Acervo/${l.nome}, dentro de uma subpasta com o nome da tese. O nome do arquivo conta na sugestão: comece pela peça ou pelo tribunal (ex.: “Réplica · TJ… · assunto”).`;
}

function vazio() {
  const corpo = ui.vazio(comoAlimentar(), { titulo: `O acervo de ${juris() ? 'jurisprudências' : 'modelos de peça'} está vazio`, icone: 'pasta' });
  return ui.duas([ui.cartao({ titulo: l.nome, corpo })], [cartaoEnvio()].filter(Boolean));
}

function cartaoLista() {
  const filtros = ui.pilulas([{ id: '', rotulo: 'Todas as teses', selo: l.total }, ...l.categorias.map((c) => ({ id: c.id, rotulo: c.nome, selo: c.n }))], l.categoria, 'acervo.tese');
  const busca = H`<form data-f="acervo.buscar" class="acervo-busca" role="search" novalidate>${ui.campo({ nome: 'busca', tipo: 'busca', valor: l.busca, max: 80, dica: juris() ? 'Buscar por tribunal, recurso, assunto…' : 'Buscar por peça, tribunal, parte, assunto…', atributos: { 'aria-label': `Buscar em ${l.nome}` } })}${ui.botao({ rotulo: 'Buscar', enviar: true })}${l.busca || l.categoria ? ui.botao({ rotulo: 'Limpar', tipo: 'texto', href: DX.rota('acervo', l.classe) }) : ''}</form>`;
  const tabela = ui.tabela({
    colunas: [
      { rotulo: 'Arquivo', celula: (a) => a.nome, forte: true },
      { rotulo: 'Tese', celula: (a) => a.categoria || 'Sem tese' },
      { rotulo: 'Atualizado em', celula: (a) => (a.em ? fmt.data(a.em) : '') },
      { rotulo: 'Tamanho', celula: (a) => (a.tamanho ? fmt.tamanho(a.tamanho) : ''), alinhar: 'direita' },
      { rotulo: 'Ações', alinhar: 'direita', celula: (a) => H`<span class="acervo-acoes">${ui.botao({ rotulo: juris() ? 'Baixar PDF' : 'Baixar Word', icone: 'baixar', tipo: 'texto', pequeno: true, acao: 'acervo.baixar', dados: { arquivo: a.id } })}${l.podeEditar ? ui.botao({ icone: 'lixeira', titulo: `Apagar ${a.nome}`, tipo: 'texto', pequeno: true, acao: 'acervo.apagar', dados: { arquivo: a.id } }) : ''}</span>` },
    ],
    linhas: l.itens, altura: 640,
    vazio: l.busca ? `Nada com “${l.busca}”${l.categoria ? ' nesta tese' : ''}.` : 'Nenhum arquivo nesta tese.',
  });
  const sub = l.encontrados > l.itens.length ? `Mostrando ${l.itens.length} de ${l.encontrados}: refine a busca.` : `${fmt.plural(l.encontrados, 'arquivo')}${l.busca || l.categoria ? ` de ${l.total}` : ''} · ${l.formato}`;
  return ui.cartao({ titulo: l.nome, sub, corpo: H`<div class="dx-pilha">${busca}${filtros}${tabela}</div>` });
}

function cartaoEnvio() {
  if (!l.podeEditar) return null;
  const corpo = H`<form class="acervo-envio" novalidate>${ui.campo({ nome: 'categoria', rotulo: 'Tese (subpasta)', tipo: 'selecao', opcoes: l.categoriasDeEnvio, valor: l.categoria && l.categoria !== '-' ? l.categoria : '', obrigatorio: true })}${ui.botao({ rotulo: juris() ? 'Escolher o PDF e enviar' : 'Escolher o Word e enviar', icone: 'enviar', tipo: 'primario', acao: 'acervo.enviar', largo: true })}</form>`;
  return ui.cartao({ titulo: juris() ? 'Enviar jurisprudência' : 'Enviar modelo de peça', sub: `${l.formato}, até ${MAX_MB} MB. O arquivo vai para a subpasta da tese, no Drive.`, corpo });
}

function cartaoComo() {
  return ui.cartao({ titulo: 'Como a sugestão usa o acervo', corpo: H`<p class="dx-pq">${juris()
    ? 'Na tela do prazo, as decisões da pasta da tese do caso aparecem primeiro: sobe a relevância quem cita o tribunal do caso (ou STJ e STF) e os termos do resumo. É uma regra fixa, não IA.'
    : 'Na tela do prazo, os modelos são ordenados por aderência: mesma peça, mesma tese (a subpasta), mesmo tribunal, mesma parte contrária e assunto do caso, pelo nome do arquivo. É uma regra fixa, não IA.'}</p>`, rodape: l.podeEditar ? null : 'Só a diretoria e a coordenação técnica enviam e apagam arquivos do acervo.' });
}

DX.form('acervo.buscar', (c) => DX.ir(DX.rota('acervo', l.classe, { busca: c.busca, categoria: l.categoria })));
DX.acao('acervo.tese', ({ id }) => DX.ir(DX.rota('acervo', l.classe, { busca: l.busca, categoria: id })));
DX.acao('acervo.baixar', ({ arquivo }) => DX.baixar(DX.url('/api/acervo/baixar', { classe: l.classe, arquivo })));

DX.acao('acervo.enviar', async (dados, el) => {
  const categoria = el.form ? DX.valores(el.form).categoria : '';
  if (!categoria) { DX.erroCampo(el.form, 'categoria', 'Escolha a tese.'); return; }
  const arq = await DX.arquivo({ aceitar: juris() ? '.pdf' : '.docx', maxMB: MAX_MB });
  if (!arq) return;
  await DX.api('/api/acervo/enviar', { classe: l.classe, categoria, arquivo: { nome: arq.nome, base64: arq.base64 } });
  DX.aviso(`${arq.nome} entrou no acervo, em “${categoria}”. As sugestões dos prazos o mostram em até 5 minutos.`);
  await DX.recarregar();
});

DX.acao('acervo.apagar', async ({ arquivo }) => {
  const a = l.itens.find((x) => String(x.id) === String(arquivo));
  if (!a) return;
  if (!(await DX.confirmar(`Apagar “${a.nome}” do acervo? O arquivo vai para a lixeira do Drive e sai das sugestões dos prazos em até 5 minutos.`, { perigo: true, botao: 'Apagar', titulo: 'Apagar do acervo' }))) return;
  await DX.api('/api/acervo/apagar', { classe: l.classe, arquivo: a.id });
  DX.aviso(`${a.nome} foi para a lixeira do Drive.`);
  await DX.recarregar();
});
})();
