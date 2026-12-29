/*
 * CRM DEXSATA — módulo "perfis": #perfis/<aba> (Perfis e permissões, página 25 do layout).
 * A aba Permissões é a página 25 como está no documento; as outras (colaboradores, termos, parâmetros, auditoria,
 * estrutura, CNPJ e CEP, conexões e, só para a diretoria, Acesso ao Portal) não têm desenho próprio e seguem o padrão das demais telas.
 * Só fala com /api/perfis/….
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui, fmt = DX.fmt;

DX.css(`
.perfis-legenda { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 14px; }
.perfis-legenda > span { display: inline-flex; align-items: center; gap: 7px; color: #475467; font-size: 12.5px; }
.perfis-mapa td:first-child { min-width: 200px; }
.perfis-mapa :is(th, td):not(:first-child) { min-width: 82px; }
.perfis-telas { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 14px 20px; align-items: start; }
.perfis-grupo { min-width: 0; margin: 0; padding: 10px 14px 12px; border: 1px solid var(--ln2); border-radius: 10px; }
.perfis-grupo legend { padding: 0 6px; color: var(--nv); font-weight: 600; font-size: 13.5px; }
.perfis-tela { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr); gap: 4px 12px; align-items: center; padding: 6px 0; }
.perfis-tela-n { min-width: 0; font-size: 13.5px; }
.perfis-tela.fechada .perfis-tela-n { color: #667085; }
.perfis-tela select { width: 100%; }
@container tela (max-width: 520px) { .perfis-tela { grid-template-columns: minmax(0, 1fr); } }
.perfis-areas[hidden] { display: none; }
.perfis-texto { margin: 0; }
.perfis-texto + .perfis-texto { margin-top: 6px; }
.perfis-acoes { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 6px; }
/* a coluna de ações não quebra linha; esta nota quebra, para a tabela caber na moldura estreita */
.perfis-voce { display: inline-block; max-width: 26ch; white-space: normal; text-align: right; }
.perfis-autos { display: grid; }
.perfis-auto { display: grid; grid-template-columns: 52px minmax(0, 1fr); gap: 4px 12px; padding: 14px 0; border-top: 1px solid var(--ln2); }
.perfis-auto:first-child { padding-top: 0; border-top: 0; }
.perfis-auto:last-child { padding-bottom: 0; }
/* a chave fica no alto, ao lado do título (o desenho dela já deixa o clique passar para a caixa de marcar: vem da base) */
.perfis-auto .dx-chave { align-self: start; margin-top: 2px; }
.perfis-auto .dx-chave-t { background: #c3cad6; }
.perfis-auto .dx-chave input:checked + .dx-chave-t { background: var(--vd); }
.perfis-auto .dx-chave input:focus-visible + .dx-chave-t { outline-color: var(--az); }
.perfis-auto h3 { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; margin: 0; color: var(--nv); font-size: 14.5px; }
.perfis-auto p { margin: 4px 0 0; color: #475467; }
.perfis-auto .perfis-aviso { display: flex; align-items: flex-start; gap: 6px; color: #9a4a07; }
.perfis-aviso .dx-ic { flex: none; width: 15px; height: 15px; margin-top: 2px; }
.perfis-filtros { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px 16px; align-items: end; }
.perfis-filtros > .dx-fila { grid-column: 1 / -1; }
.perfis-corte { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; max-width: 46ch; color: #475467; font-size: 12.5px; overflow-wrap: anywhere; }
.perfis-codigo { color: var(--mt); font-size: 12px; overflow-wrap: anywhere; }
.perfis-pares { display: grid; grid-template-columns: minmax(90px, max-content) minmax(0, 1fr); gap: 8px 16px; margin: 0; }
.perfis-pares dt { color: var(--mt); }
.perfis-pares dd { margin: 0; color: var(--nv); font-weight: 600; overflow-wrap: anywhere; white-space: pre-wrap; }
.perfis-pend { margin: 0; padding: 0; list-style: none; color: #475467; font-size: 13px; }
.perfis-pend li + li { margin-top: 3px; }
.perfis-pend b { color: var(--nv); }
.perfis-resultado { margin-top: 16px; }
.perfis-cnpj .dx-fatos > div:last-child { grid-column: 1 / -1; }
.perfis-con { display: grid; gap: 12px; }
.perfis-ok { display: flex; gap: 12px; padding: 14px 16px; border: 1px solid var(--vd3); border-radius: 10px; background: #f4fbf7; }
.perfis-ok > .dx-ic { flex: none; width: 34px; height: 34px; padding: 7px; border-radius: 50%; background: var(--vd2); color: var(--vd); }
.perfis-ok p { margin: 0; color: #566074; }
.perfis-ok p:first-child { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; margin-bottom: 2px; color: var(--nv); }
.perfis-link { display: grid; gap: 12px; }
.perfis-link input { width: 100%; font: inherit; font-size: 13px; padding: 9px 10px; border: 1px solid var(--ln); border-radius: 8px; background: #f7f9fc; color: var(--nv); overflow-wrap: anywhere; }
.perfis-link p { margin: 0; color: #475467; }
.perfis-portal-cel { overflow-wrap: anywhere; }
/* área estreita (moldura do Bitrix24): a matriz inteira cabe sem rolagem lateral */
@container tela (max-width: 1000px) {
  .perfis-mapa td:first-child { min-width: 140px; }
  .perfis-mapa :is(th, td):not(:first-child) { min-width: 0; padding-inline: 4px; }
}
@container tela (max-width: 900px) {
  .perfis-filtros { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
`);

const ABAS = [
  { id: 'permissoes', rotulo: 'Permissões' }, { id: 'colaboradores', rotulo: 'Colaboradores' }, { id: 'termos', rotulo: 'Termos' }, { id: 'parametros', rotulo: 'Parâmetros' },
  { id: 'auditoria', rotulo: 'Auditoria' }, { id: 'estrutura', rotulo: 'Estrutura' }, { id: 'consultas', rotulo: 'CNPJ e CEP' }, { id: 'conexoes', rotulo: 'Conexões' },
  { id: 'portal', rotulo: 'Acesso ao Portal', diretoria: true },
];
// "Acesso ao Portal" é só da diretoria (o perfil em uso: quem "vê como" outro perfil não tem a aba; o servidor responde 403).
const daDiretoriaAgora = () => !!(DX.eu && DX.eu.perfil === 'diretor');
const abasVisiveis = () => ABAS.filter((a) => !a.diretoria || daDiretoriaAgora());
const CABECALHOS = {
  permissoes: { sobre: 'Configurações · controle de acesso por perfil', titulo: 'Mapa de perfis e permissões' },
  colaboradores: { sobre: 'Configurações · quem entra no CRM', titulo: 'Colaboradores' },
  termos: { sobre: 'Configurações · aceite das parceiras', titulo: 'Termos de conformidade' },
  parametros: { sobre: 'Configurações · regras do escritório', titulo: 'Parâmetros do escritório' },
  auditoria: { sobre: 'Configurações · registro permanente', titulo: 'Auditoria' },
  estrutura: { sobre: 'Configurações · conferência com o Bitrix24', titulo: 'Estrutura no Bitrix24' },
  consultas: { sobre: 'Configurações · dados públicos', titulo: 'Consulta de CNPJ e CEP' },
  conexoes: { sobre: 'Configurações · integrações', titulo: 'Conexões' },
  portal: { sobre: 'Configurações · Portal do Parceiro', titulo: 'Acesso ao Portal' },
};
// Os nomes de coluna da página 25 (o nome inteiro do perfil fica na dica).
const COLUNA = { diretor: 'Diretor', coord_tecnico: 'Coord. técnico', coord_adm: 'Coord. adm.', financeiro: 'Financeiro', advogado: 'Advogado(a)', comercial: 'Comercial', parceira: 'Parceira' };
const TOM_NIVEL = { total: 'azul', editar: 'verde', ver: 'cinza', proprios: 'laranja' };
const TERMO = { em_dia: ['Em dia', 'verde'], vencendo: ['Vencendo', 'laranja'], vencido: ['Vencido', 'vermelho'], nunca: ['Nunca aceito', 'cinza'] };

// O que a aba aberta recebeu do servidor: as ações leem daqui o nome da pessoa, a lista de perfis, o registro clicado.
let dados = null;
const achar = (lista, id) => (lista || []).find((x) => String(x.id) === String(id));
const link = (rotulo, aba, q) => ui.botao({ rotulo, href: DX.rota('perfis', aba, q || {}), tipo: 'texto', pequeno: true, icone: 'seta' });
const semBitrix = (erro) => ui.erro(erro, { titulo: 'O Bitrix24 não respondeu' });

/* ───────────── Perfis de acesso: a lista e o editor ───────────── */

const pessoasDe = (p) => (p.pessoas.length ? fmt.plural(p.pessoas.length, 'pessoa') : 'ninguém');
function cartaoAcessos(a) {
  const abertas = (p) => a.telas.filter((t) => p.base === 'diretor' || p.emVigor[t.id] !== 'nenhum').length;
  const acoes = (p) => H`<div class="perfis-acoes">
    ${ui.botao({ rotulo: a.podeEditar ? 'Personalizar' : 'Ver telas', href: DX.rota('perfis', 'perfil', p.id), pequeno: true })}
    ${a.podeEditar ? ui.botao({ rotulo: 'Duplicar', href: DX.rota('perfis', 'perfil', 'novo', { de: p.id }), pequeno: true, titulo: 'Cria um perfil novo a partir deste' }) : ''}
    ${a.podeEditar ? ui.botao({ rotulo: 'Ver como', acao: 'dx.modo.como', dados: { valor: p.id }, pequeno: true, titulo: 'Abre o CRM com o menu e as permissões deste perfil' }) : ''}
    ${a.podeEditar && p.nativo && p.mudadas ? ui.botao({ rotulo: 'Voltar ao padrão', acao: 'perfis.acesso-apagar', dados: { id: p.id }, pequeno: true }) : ''}
    ${a.podeEditar && !p.nativo ? ui.botao({ rotulo: 'Apagar', acao: 'perfis.acesso-apagar', dados: { id: p.id }, tipo: 'perigo', pequeno: true }) : ''}
  </div>`;
  return ui.cartao({
    classe: 'perfis-acessos', titulo: 'Perfis de acesso', sub: 'Escolha as telas de cada perfil e o que a pessoa pode fazer em cada uma. Crie quantos perfis precisar.',
    acoes: a.podeEditar ? ui.botao({ rotulo: 'Novo perfil', icone: 'mais-circulo', tipo: 'primario', href: DX.rota('perfis', 'perfil', 'novo') }) : null,
    corpo: ui.tabela({
      colunas: [
        { rotulo: 'Perfil', forte: true, celula: (p) => H`${p.nome}${p.nativo ? '' : H` ${ui.chip('criado aqui', 'azul')}`}${p.nativo && p.mudadas ? H` ${ui.chip('personalizado', 'laranja')}` : ''}`,
          sub: (p) => p.descricao || (p.nativo ? '' : `a partir de ${p.baseNome}`) },
        { rotulo: 'Telas liberadas', celula: (p) => (p.base === 'diretor' ? 'todas, sempre' : `${abertas(p)} de ${a.telas.length}`) },
        { rotulo: 'Quem usa', celula: pessoasDe, sub: (p) => (p.pessoas.length ? DX.juntarTexto([p.pessoas.slice(0, 3).join(', '), p.pessoas.length > 3 ? '…' : '']) : '') },
        { rotulo: 'Ações', alinhar: 'direita', celula: (p) => (p.base === 'diretor' ? H`<span class="dx-mt dx-pq">não se personaliza</span>` : acoes(p)) },
      ],
      linhas: a.perfis, altura: false,
    }),
  });
}
DX.acao('perfis.acesso-apagar', async ({ id }) => {
  const p = achar(dados.acessos.perfis, id);
  if (!p) return;
  const texto = p.nativo ? `${p.nome} volta ao acesso padrão do escritório em todas as telas. Vale para ${pessoasDe(p)} já no próximo clique.` : `Apagar o perfil ${p.nome}? Isso não pode ser desfeito.`;
  if (!(await DX.confirmar(texto, p.nativo ? { titulo: 'Voltar ao padrão', botao: 'Voltar ao padrão' } : { titulo: 'Apagar perfil', botao: 'Apagar', perigo: true }))) return;
  await DX.api('/api/perfis/acesso-apagar', { id });
  DX.aviso(p.nativo ? `${p.nome} voltou ao padrão.` : `Perfil ${p.nome} apagado.`);
  await DX.recarregar();
});

// O que o editor aberto mostra: { tipo: 'perfil' | 'pessoa', telas, escolhas: { tela: opcao }, padrao(tela) }.
let editor = null;
const rotuloDaOpcao = (t, id) => (t.opcoes.find((o) => o.id === id) || {}).rotulo || '';
function telasDoEditor() {
  const grupos = Array.from(new Set(editor.telas.map((t) => t.grupo)));
  return H`${grupos.map((g) => H`<fieldset class="perfis-grupo"><legend>${g}</legend>${editor.telas.filter((t) => t.grupo === g).map((t) => {
    const padrao = editor.padrao(t), escolha = editor.escolhas[t.id] || '', vale = escolha || padrao;
    return H`<label class="perfis-tela${vale === 'nenhum' ? ' fechada' : ''}${escolha ? ' mudada' : ''}"><span class="perfis-tela-n">${t.nome}${escolha ? H` ${ui.chip('mudou', 'laranja')}` : ''}</span>
      <select class="dx-entrada" data-a="perfis.editor-tela" data-tela="${t.id}" aria-label="${t.nome}"${DX.attrs({ disabled: !editor.podeEditar })}>
        <option value="">${editor.rotuloPadrao}: ${rotuloDaOpcao(t, padrao)}</option>
        ${t.opcoes.filter((o) => o.id !== padrao).map((o) => H`<option${DX.attrs({ value: o.id, selected: o.id === escolha })}>${o.rotulo}</option>`)}
      </select></label>`;
  })}</fieldset>`)}`;
}
const redesenharEditor = () => DX.montar('#perfis-telas', telasDoEditor());
DX.acao('perfis.editor-tela', ({ tela, valor }, el) => {
  if (valor) editor.escolhas[tela] = valor; else delete editor.escolhas[tela];
  redesenharEditor();
  const novo = document.querySelector(`#perfis-telas select[data-tela="${tela}"]`);
  if (novo && el) novo.focus();
});
DX.acao('perfis.editor-base', ({ valor }) => { editor.base = valor; for (const t of editor.telas) if (editor.escolhas[t.id] === editor.padrao(t)) delete editor.escolhas[t.id]; redesenharEditor(); });
// Atalhos: abrir ou fechar tudo de uma vez e depois ajustar tela a tela.
DX.acao('perfis.editor-todas', ({ como }) => {
  editor.escolhas = {};
  if (como !== 'padrao') for (const t of editor.telas) {
    const opcao = como === 'nenhum' ? 'nenhum' : t.opcoes[t.opcoes.length - 1].id;
    if (opcao !== editor.padrao(t)) editor.escolhas[t.id] = opcao;
  }
  redesenharEditor();
});
const atalhos = () => (editor.podeEditar ? ui.fila([
  ui.botao({ rotulo: 'Fechar todas', acao: 'perfis.editor-todas', dados: { como: 'nenhum' }, pequeno: true }),
  ui.botao({ rotulo: 'Liberar todas', acao: 'perfis.editor-todas', dados: { como: 'tudo' }, pequeno: true }),
  ui.botao({ rotulo: 'Voltar ao padrão', acao: 'perfis.editor-todas', dados: { como: 'padrao' }, pequeno: true }),
]) : null);

function telaEditorPerfil(d, id, de) {
  const a = d.acessos, novo = id === 'novo', origem = achar(a.perfis, novo ? de || 'advogado' : id);
  const voltar = ui.botao({ rotulo: 'Voltar', href: DX.rota('perfis') });
  if (!origem || (!novo && origem.base === 'diretor') || (novo && !a.podeEditar)) {
    return ui.vazio(origem && origem.base === 'diretor' ? 'A diretoria abre todas as telas, sempre: esse perfil não se personaliza.' : novo && origem ? 'Só a diretoria cria perfis.' : 'Este perfil não existe mais.', { titulo: 'Nada para mudar aqui', acoes: voltar });
  }
  const base = origem.base === 'diretor' ? 'coord_tecnico' : origem.base;
  editor = { tipo: 'perfil', id: novo ? '' : id, nome: origem.nome, telas: a.telas, base, escolhas: Object.assign({}, origem.telas), podeEditar: a.podeEditar, rotuloPadrao: 'Padrão', padrao: (t) => t.padrao[editor.base] };
  const nativo = !novo && origem.nativo;
  return ui.cartao({
    titulo: novo ? 'Novo perfil' : origem.nome,
    sub: novo ? (de ? `Começa igual a ${origem.nome}: mude o que for diferente.` : 'Dê um nome, escolha de qual perfil ele parte e ajuste as telas.')
      : nativo ? `Perfil do escritório, usado por ${pessoasDe(origem)}. O que mudar aqui vale para todas elas.` : `Criado aqui, usado por ${pessoasDe(origem)}. O que mudar vale para todas elas.`,
    corpo: H`<form data-f="perfis.acesso-salvar" class="dx-pilha">
      ${nativo ? '' : ui.campos([
        { rotulo: 'Nome do perfil', nome: 'nome', obrigatorio: true, min: 3, max: 60, valor: novo ? '' : origem.nome, dica: 'Ex.: Estagiário(a), Recepção, Financeiro júnior' },
        { rotulo: 'Parte do perfil', nome: 'base', tipo: 'selecao', obrigatorio: true, valor: base, opcoes: a.bases.map((b) => ({ valor: b.id, rotulo: b.nome })), atributos: { 'data-a': 'perfis.editor-base' }, ajuda: 'Define o padrão de cada tela e as listas em que a pessoa aparece (advogados, comerciais).' },
        { rotulo: 'Descrição', nome: 'descricao', max: 200, valor: novo ? '' : origem.descricao, dica: 'Para que serve este perfil (opcional)' },
      ])}
      ${atalhos()}<div id="perfis-telas" class="perfis-telas">${telasDoEditor()}</div>
      ${ui.fila([a.podeEditar ? ui.botao({ rotulo: novo ? 'Criar perfil' : 'Salvar', tipo: 'primario', enviar: true }) : null, voltar])}
    </form>`,
  });
}
DX.form('perfis.acesso-salvar', async (c, form) => {
  let r;
  try { r = await DX.api('/api/perfis/acesso-salvar', { id: editor.id, nome: c.nome, descricao: c.descricao, base: c.base, telas: editor.escolhas }); } catch (e) {
    if (/^Nome do perfil/.test(e.message)) return DX.erroCampo(form, 'nome', e.message.replace(/^Nome do perfil: /, ''));
    throw e;
  }
  DX.aviso(editor.id ? `${r.nome}: acesso atualizado.` : `Perfil ${r.nome} criado. Agora dê o perfil a alguém em Colaboradores.`);
  DX.ir(DX.rota('perfis'));
});

function telaEditorPessoa(d) {
  const voltar = ui.botao({ rotulo: 'Voltar', href: DX.rota('perfis', 'colaboradores') });
  editor = { tipo: 'pessoa', id: d.id, nome: d.nome, telas: d.telas, escolhas: Object.assign({}, d.ajustes), podeEditar: d.podeEditar, rotuloPadrao: 'Do perfil', padrao: (t) => d.doPerfil[t.id] };
  return ui.cartao({
    titulo: d.nome, sub: `Perfil ${d.perfil.nome}. Mude aqui só o que for diferente para esta pessoa; o resto acompanha o perfil.`,
    corpo: H`<form data-f="perfis.acesso-pessoa" class="dx-pilha">${atalhos()}<div id="perfis-telas" class="perfis-telas">${telasDoEditor()}</div>
      ${ui.fila([d.podeEditar ? ui.botao({ rotulo: 'Salvar', tipo: 'primario', enviar: true }) : null, voltar])}</form>`,
  });
}
DX.form('perfis.acesso-pessoa', async () => {
  const r = await DX.api('/api/perfis/acesso-pessoa', { id: editor.id, telas: editor.escolhas });
  DX.aviso(!r.mudou ? 'Nada mudou.' : r.excecoes ? `${editor.nome}: ${fmt.plural(r.excecoes, 'tela diferente', 'telas diferentes')} do perfil.` : `${editor.nome} segue o perfil, sem exceções.`);
  DX.ir(DX.rota('perfis', 'colaboradores'));
});

/* ───────────── Permissões (página 25) ───────────── */

function telaPermissoes(d) {
  const nivel = (id) => { const n = achar(d.niveis, id); return n ? ui.chip(n.rotulo, TOM_NIVEL[n.id]) : ''; };
  const t = d.termos, a = d.auditoria;
  const resumoTermos = !t.ok ? 'O Bitrix24 não respondeu: a situação dos termos não pôde ser lida agora.'
    : !t.total ? 'Nenhuma empresa parceira no Bitrix24 ainda.'
      : DX.juntar([fmt.plural(t.total, 'parceira'), `${t.emDia} em dia`, t.vencendo ? `${t.vencendo} vencendo` : '', t.vencido ? fmt.plural(t.vencido, 'vencido') : '', t.nunca ? `${t.nunca} sem aceite` : ''], ' · ');
  const resumoAuditoria = a.total ? `${fmt.plural(a.total, 'ação registrada', 'ações registradas')} · a última ${fmt.ha(a.ultima)}` : 'Nenhuma ação registrada ainda.';
  return [
    cartaoAcessos(d.acessos),
    H`<p class="perfis-texto dx-mt">O mapa abaixo é o padrão dos perfis do escritório, por módulo. O que foi personalizado aparece acima, em cada perfil.</p>`,
    H`<div class="perfis-legenda">${d.niveis.map((n) => H`<span>${nivel(n.id)}${n.explicacao}</span>`)}</div>`,
    // a tabela é filha direta do corpo do cartão: assim ela vai de borda a borda, como na página 25
    ui.cartao({ classe: 'perfis-mapa', corpo: ui.tabela({
      colunas: [{ rotulo: 'Módulo', chave: 'nome', forte: true }, ...d.perfis.map((p, i) => ({ rotulo: H`<span title="${p.nome}">${COLUNA[p.id] || p.nome}</span>`, alinhar: 'centro', celula: (m) => nivel(m.niveis[i]) }))],
      linhas: d.modulos, altura: false,
    }) }),
    // O link fica no alto do cartão: o rodapé leva só a situação, numa linha, e os dois rodapés ficam alinhados em toda largura.
    ui.grade([
      ui.cartao({
        titulo: 'Termos de conformidade', acoes: link('Ver termos', 'termos'),
        corpo: H`<p class="perfis-texto">Aceite das parceiras no primeiro acesso e a cada indicação: anuência do cliente, proibição de prometer resultado e de obter vantagem sobre honorários.</p>
          <p class="perfis-texto dx-mt">Registro com usuário, data, hora e IP. Termo vencido bloqueia novas indicações.</p>`,
        rodape: H`<span>${resumoTermos}</span>`,
      }),
      ui.cartao({
        titulo: 'Auditoria', acoes: link('Ver auditoria', 'auditoria'),
        corpo: H`<p class="perfis-texto">Toda ação de pessoas e IAs fica no log: quem, quando, o que mudou. Nenhum registro pode ser apagado.</p>
          <p class="perfis-texto dx-mt">Assistentes e estagiários atuam com aprovação do advogado.</p>`,
        rodape: H`<span>${resumoAuditoria}</span>`,
      }),
    ], { min: 400 }),
  ];
}

/* ───────────── Colaboradores ───────────── */

function telaColaboradores(d) {
  const comPerfil = d.pessoas.filter((p) => p.situacao !== 'sem_perfil'), semPerfil = d.pessoas.filter((p) => p.situacao === 'sem_perfil');
  const pessoa = { rotulo: 'Pessoa', forte: true, celula: (p) => H`${p.nome}${p.voce ? H` ${ui.chip('você', 'azul')}` : ''}`, sub: (p) => p.cargo || (p.noBitrix || !d.bitrix.ok ? '' : 'não está entre os usuários ativos do Bitrix24') };
  // O que o servidor recusaria não aparece: a diretoria (dar, tirar, bloquear quem é dela ou quem não tem perfil, que pode ser
  // administrador do Bitrix24 e entrar como diretoria, e dar perfil a quem foi bloqueado sem perfil) é só de quem é diretor de verdade.
  const daDiretoria = (p) => p.perfil === 'diretor' || !p.perfil;
  const soDiretoria = H`<span class="perfis-voce dx-mt dx-pq">Só a diretoria muda o acesso de quem é da diretoria ou não tem perfil.</span>`;
  // a marca vale para quem já abre prazos e pastas (diretoria e coordenação técnica); o perfil continua o mesmo
  const marca = (p) => (p.podeAtuar && (d.diretoria || !daDiretoria(p))
    ? ui.botao({ rotulo: p.atuaAdvogado ? 'Não atua como advogado(a)' : 'Também atua como advogado(a)', acao: 'perfis.atua', dados: { id: p.id }, pequeno: true }) : '');
  const acoes = (p) => {
    if (p.voce) return H`<div class="perfis-acoes">${marca(p)}<span class="perfis-voce dx-mt dx-pq">Outra pessoa da diretoria é quem muda o seu acesso.</span></div>`;
    const perfil = p.noBitrix && (d.diretoria || !daDiretoria(p))
      ? ui.botao({ rotulo: p.perfil ? 'Trocar perfil' : 'Dar perfil', acao: p.perfil ? 'perfis.trocar' : 'perfis.dar', dados: { id: p.id }, pequeno: true }) : '';
    const telas = d.editaTelas && p.perfil && p.perfil !== 'diretor' ? ui.botao({ rotulo: 'Telas', href: DX.rota('perfis', 'pessoa', p.id), pequeno: true, titulo: 'Exceções só desta pessoa, tela a tela' }) : '';
    const acesso = !d.diretoria && daDiretoria(p) ? soDiretoria : p.situacao === 'bloqueado'
      ? ui.botao({ rotulo: 'Desbloquear', acao: 'perfis.desbloquear', dados: { id: p.id }, pequeno: true })
      : ui.botao({ rotulo: 'Bloquear', acao: 'perfis.bloquear', dados: { id: p.id }, tipo: 'perigo', pequeno: true });
    return H`<div class="perfis-acoes">${marca(p)}${perfil}${telas}${acesso}</div>`;
  };
  const acoesSemPerfil = (p) => H`<div class="perfis-acoes">
    ${p.noBitrix ? ui.botao({ rotulo: 'Dar perfil', acao: 'perfis.dar', dados: { id: p.id }, tipo: 'primario', pequeno: true }) : ''}
    ${p.voce || !d.diretoria ? '' : ui.botao({ rotulo: 'Bloquear', acao: 'perfis.bloquear', dados: { id: p.id }, tipo: 'perigo', pequeno: true })}
  </div>`;
  return [
    ui.kpis([
      { rotulo: 'Com acesso ao CRM', valor: d.resumo.comAcesso },
      { rotulo: 'Na diretoria', valor: d.resumo.diretores, sub: 'tem de restar ao menos uma pessoa ativa' },
      { rotulo: 'Bloqueados', valor: d.resumo.bloqueados, tom: d.resumo.bloqueados ? 'vermelho' : null },
      { rotulo: 'Sem perfil', valor: d.bitrix.ok ? d.resumo.semPerfil : '—', tom: d.bitrix.ok && d.resumo.semPerfil ? 'laranja' : null, sub: 'não entram, salvo administrador do Bitrix24 (entra como diretoria)' },
    ]),
    d.bitrix.ok ? null : ui.nota('O Bitrix24 não respondeu: a lista mostra só quem já tem perfil no CRM. Para dar ou trocar um perfil, tente de novo em instantes.', 'laranja'),
    ui.cartao({
      titulo: 'Quem tem acesso', sub: 'O perfil define o que a pessoa vê e faz (aba Permissões). Quem está bloqueado não entra, e o que já fez continua na auditoria.',
      corpo: ui.tabela({
        colunas: [
          pessoa,
          { rotulo: 'Perfil', celula: (p) => (p.perfil ? H`${ui.chip(p.perfilNome, p.perfil === 'diretor' ? 'azul' : 'cinza')}${p.atuaAdvogado ? H` ${ui.chip('também atua como advogado(a)', 'verde')}` : ''}${p.ajustes ? H` ${ui.chip(fmt.plural(p.ajustes, 'exceção', 'exceções'), 'laranja')}` : ''}` : H`<span class="dx-mt">sem perfil</span>`) },
          { rotulo: 'Situação', celula: (p) => H`${p.situacao === 'bloqueado' ? ui.chip('Bloqueado', 'vermelho') : ui.chip('Ativo', 'verde')}${p.noBitrix || !d.bitrix.ok ? '' : H` ${ui.chip('fora do Bitrix24', 'laranja')}`}` },
          { rotulo: 'Desde', celula: (p) => fmt.data(p.desde), sub: (p) => (p.alteradoEm ? `alterado em ${fmt.data(p.alteradoEm)}` : '') },
          { rotulo: 'Ações', alinhar: 'direita', celula: acoes },
        ],
        linhas: comPerfil, altura: false,
        vazio: 'Ninguém tem perfil no CRM ainda. Dê um perfil a um usuário do Bitrix24 na lista abaixo para ele começar a entrar.',
      }),
    }),
    d.bitrix.ok ? ui.cartao({
      titulo: 'Usuários do Bitrix24 sem perfil',
      sub: 'Estão ativos no Bitrix24 e não entram no CRM enquanto não receberem um perfil, exceto os administradores do Bitrix24, que entram como diretoria. Para impedir a entrada de alguém daqui, use "Bloquear".',
      corpo: ui.tabela({
        colunas: [pessoa, { rotulo: 'Ações', alinhar: 'direita', celula: acoesSemPerfil }],
        linhas: semPerfil, altura: false,
        vazio: 'Todos os usuários ativos do Bitrix24 já têm perfil no CRM. Quem for cadastrado lá aparece aqui para receber um.',
      }),
    }) : null,
  ];
}

// O perfil de diretoria só é oferecido a quem é diretor de verdade (dados.diretoria): o servidor recusa o resto.
const opcoesDePerfil = () => (dados.perfis || []).filter((p) => dados.diretoria || p.id !== 'diretor').map((p) => ({ valor: p.id, rotulo: p.nome }));
// "Ana tem 3 prazos em curso e 5 casos abertos…": avisa, não impede. Sem resposta do servidor, a mudança continua possível.
const n = (q, um, varios) => `${q} ${q === 1 ? um : varios}`;
async function oQueFica(p) {
  let x;
  try { x = await DX.api(DX.url('/api/perfis/pendencias', { id: p.id })); } catch (e) { return `Não deu para contar os prazos e os casos de ${p.nome} agora.`; }
  const tem = [x.prazos ? n(x.prazos, 'prazo em curso', 'prazos em curso') : '', x.casos ? n(x.casos, 'caso aberto', 'casos abertos') : '',
    x.leads ? n(x.leads, 'lead trabalhista como comercial', 'leads trabalhistas como comercial') : '', x.followups ? n(x.followups, 'follow-up aberto', 'follow-ups abertos') : ''].filter(Boolean);
  const falta = x.casos === null ? ' O Bitrix24 não respondeu: os casos não foram contados.' : '';
  if (!tem.length) return falta ? falta.trim() : '';
  const lista = tem.length > 1 ? `${tem.slice(0, -1).join(', ')} e ${tem[tem.length - 1]}` : tem[0];
  return `${p.nome} tem ${lista}, que continuam no nome desta pessoa.${falta}${x.casos || x.prazos ? ' Para passar adiante: o caso, na Pasta do cliente, em "Redistribuir" (os prazos dele vão junto); um prazo avulso, em Publicações e distribuição, em "Transferir".' : ''}`;
}
async function escolherPerfil(id, titulo, botao, feito) {
  const p = achar(dados.pessoas, id);
  if (!p) return;
  const fica = p.perfil ? await oQueFica(p) : '';
  const r = await DX.perguntar(`${titulo} · ${p.nome}`, [{ nome: 'perfil', rotulo: 'Perfil', tipo: 'selecao', opcoes: opcoesDePerfil(), valor: p.perfilAcesso || p.perfil, obrigatorio: true }], {
    botao, texto: `${fica ? `${fica} ` : ''}${'O perfil define o que a pessoa vê e faz no CRM, conforme a aba Permissões. A mudança vale no próximo clique dela e fica na auditoria.'}`,
    enviar: (v) => DX.api('/api/perfis/colaborador', { id: p.id, perfil: v.perfil }),
  });
  if (!r) return;
  DX.aviso(feito(p, (achar(dados.perfis, r.perfil) || {}).nome || r.perfil));
  await DX.recarregar();
}
// Quem está bloqueado recebe o perfil e continua bloqueado (desbloquear é outra ação).
DX.acao('perfis.dar', ({ id }) => escolherPerfil(id, 'Dar perfil', 'Dar perfil', (p, perfil) => (p.situacao === 'bloqueado'
  ? `${p.nome} recebeu o perfil ${perfil}; o acesso continua bloqueado até ser desbloqueado.`
  : `${p.nome} agora entra no CRM como ${perfil}.`)));
DX.acao('perfis.trocar', ({ id }) => escolherPerfil(id, 'Trocar perfil', 'Trocar perfil', (p, perfil) => `${p.nome}: perfil ${perfil}.`));
DX.acao('perfis.atua', async ({ id }) => {
  const p = achar(dados.pessoas, id);
  if (!p) return;
  const atua = !p.atuaAdvogado, fica = atua ? '' : await oQueFica(p);
  const texto = atua ? `${p.nome} passa a aparecer nas listas de advogados e pode receber casos e prazos. O perfil (${p.perfilNome}) e as permissões não mudam.`
    : `${fica ? `${fica} ` : ''}${p.nome} sai das listas de advogados e não recebe mais casos nem prazos. O perfil (${p.perfilNome}) não muda.`;
  if (!(await DX.confirmar(texto, { titulo: 'Também atua como advogado(a)', botao: atua ? 'Marcar' : 'Tirar a marca' }))) return;
  await DX.api('/api/perfis/atua-advogado', { id: p.id, atua });
  DX.aviso(atua ? `${p.nome} agora pode receber casos e prazos.` : `${p.nome} não recebe mais casos nem prazos.`);
  await DX.recarregar();
});
DX.acao('perfis.bloquear', async ({ id }) => {
  const p = achar(dados.pessoas, id);
  if (!p) return;
  const fica = p.perfil ? await oQueFica(p) : '';
  const texto = p.perfil ? `${fica ? `${fica} ` : ''}Bloquear o acesso de ${p.nome}? A pessoa deixa de entrar no CRM até ser desbloqueada. O que ela já fez continua registrado.`
    : `Bloquear o acesso de ${p.nome}? Sem perfil, a pessoa só entra no CRM se for administradora do Bitrix24, e aí entra como diretoria. Bloqueada, ela não entra até ser desbloqueada.`;
  if (!(await DX.confirmar(texto, { perigo: true, titulo: 'Bloquear acesso', botao: 'Bloquear' }))) return;
  await DX.api('/api/perfis/bloquear', { id: p.id });
  DX.aviso(`${p.nome} não entra mais no CRM.`);
  await DX.recarregar();
});
DX.acao('perfis.desbloquear', async ({ id }) => {
  const p = achar(dados.pessoas, id);
  if (!p) return;
  // A linha bloqueada sem perfil volta a ser "sem perfil" (POST /api/perfis/desbloquear não dá perfil a ninguém).
  const texto = p.perfil ? `Desbloquear ${p.nome}? A pessoa volta a entrar no CRM com o perfil ${p.perfilNome}.`
    : `Desbloquear ${p.nome}? A pessoa volta para a lista de quem não tem perfil: só entra no CRM se receber um perfil ou se for administradora do Bitrix24 (entra como diretoria).`;
  if (!(await DX.confirmar(texto, { titulo: 'Desbloquear acesso', botao: 'Desbloquear' }))) return;
  await DX.api('/api/perfis/desbloquear', { id: p.id });
  DX.aviso(p.perfil ? `${p.nome} voltou a entrar no CRM.` : `${p.nome} voltou para a lista de quem não tem perfil.`);
  await DX.recarregar();
});

/* ───────────── Termos de conformidade ───────────── */

function telaTermos(d) {
  if (!d.bitrix.ok) return [semBitrix(d.bitrix.erro)];
  const r = d.resumo;
  const prazo = (p) => (p.dias === null ? 'sem vencimento definido' : p.dias < 0 ? `venceu há ${fmt.plural(-p.dias, 'dia')}` : p.dias === 0 ? 'vence hoje' : `vence em ${fmt.plural(p.dias, 'dia')}`);
  return [
    ui.kpis([
      { rotulo: 'Em dia', valor: r.emDia, tom: r.emDia ? 'verde' : null },
      { rotulo: `Vencendo em ${d.avisoDias} dias`, valor: r.vencendo, tom: r.vencendo ? 'laranja' : null },
      { rotulo: 'Vencidos', valor: r.vencido, tom: r.vencido ? 'vermelho' : null, realce: !!r.vencido },
      { rotulo: 'Nunca aceitaram', valor: r.nunca },
    ]),
    ui.nota('O aceite é feito pela parceira, no Portal do Parceiro, que guarda o registro de cada aceite com usuário, data, hora e IP. Esta aba mostra as datas que estão na empresa, no Bitrix24, e deixa a diretoria definir até quando o aceite vale. Ela não bloqueia nada sozinha: barrar a indicação de quem está com o termo vencido é papel do Portal.'),
    ui.cartao({
      titulo: 'Parceiras', sub: 'Do que pede providência para o que está em dia.',
      corpo: ui.tabela({
        colunas: [
          { rotulo: 'Parceira', chave: 'nome', forte: true, sub: (p) => DX.juntar([p.codigo, p.cnpj ? fmt.doc(p.cnpj) : '', p.sitPortal ? `Portal: ${p.sitPortal.toLowerCase()}` : ''], ' · ') },
          { rotulo: 'Aceite', celula: (p) => (p.aceitoEm ? fmt.dataHora(p.aceitoEm) : '') },
          { rotulo: 'Vencimento', celula: (p) => (p.vencimento ? fmt.data(p.vencimento) : ''), sub: prazo },
          { rotulo: 'Situação', celula: (p) => ui.chip(TERMO[p.situacao][0], TERMO[p.situacao][1]) },
          { rotulo: 'Ações', alinhar: 'direita', celula: (p) => ui.botao({ rotulo: 'Definir vencimento', acao: 'perfis.vencimento', dados: { id: p.id }, pequeno: true }) },
        ],
        linhas: d.parceiras, altura: false,
        vazio: 'Nenhuma empresa parceira no Bitrix24 ainda. Cada empresa do tipo parceira aparece aqui com a data do aceite e o vencimento dos termos.',
      }),
    }),
  ];
}
DX.acao('perfis.vencimento', async ({ id }) => {
  const p = achar(dados.parceiras, id);
  if (!p) return;
  const r = await DX.perguntar(`Vencimento dos termos · ${p.nome}`, [{ nome: 'vencimento', rotulo: 'Termos vencem em', tipo: 'data', valor: p.vencimento, obrigatorio: true, min: '2000-01-01', max: '2099-12-31' }], {
    botao: 'Definir vencimento',
    texto: p.aceitoEm ? `Aceite registrado em ${fmt.dataHora(p.aceitoEm)}. A data fica no campo "Termos vencem em" da empresa, no Bitrix24.`
      : 'Esta parceira ainda não tem aceite registrado: a data fica no campo "Termos vencem em" da empresa, no Bitrix24, e a situação continua "nunca aceito" até ela aceitar no Portal.',
    enviar: (v) => DX.api('/api/perfis/termos-vencimento', { id: p.id, vencimento: v.vencimento }),
  });
  if (!r) return;
  DX.aviso(`${p.nome}: termos vencem em ${fmt.data(r.vencimento)}.`);
  await DX.recarregar();
});

/* ───────────── Parâmetros ───────────── */

// Percentual pequeno (juros de 0,033% ao dia) não pode sair arredondado para duas casas.
const comUnidade = (v, i) => (i.tipo === 'percentual' ? `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 4 })}%` : `${fmt.numero(v)} ${i.unidade}`.trim());
const valorDoParametro = (i) => (i.valor === null ? ui.chip('não definido', 'laranja') : comUnidade(i.valor, i));
function telaParametros(d) {
  return [
    d.podeDefinir ? null : ui.nota('Só quem tem o perfil de diretoria altera os parâmetros e as automações. Você está vendo o que está em vigor.', 'laranja'),
    ...d.grupos.map((g) => ui.cartao({
      titulo: g.titulo,
      corpo: ui.tabela({
        colunas: [
          { rotulo: 'Parâmetro', chave: 'rotulo', forte: true, sub: 'explicacao' },
          { rotulo: 'Valor em vigor', largura: '190px', celula: valorDoParametro, sub: (i) => (i.valor === null ? '' : i.doEscritorio ? 'definido pelo escritório' : 'padrão do CRM') },
          d.podeDefinir ? { rotulo: 'Ações', alinhar: 'direita', largura: '110px', celula: (i) => ui.botao({ rotulo: 'Alterar', acao: 'perfis.parametro', dados: { chave: i.chave }, pequeno: true }) } : null,
        ].filter(Boolean),
        linhas: g.itens, altura: false,
      }),
    })),
    ui.cartao({
      titulo: 'Automações',
      sub: 'Nascem desligadas. Ligada, cada uma passa a gravar sozinha exatamente o que está descrito abaixo. Rodam enquanto o servidor do CRM está no ar, nunca no modo de exemplo, e o que gravam fica na auditoria em nome de "Automação".',
      corpo: d.automacoes.length ? H`<div class="perfis-autos">${d.automacoes.map((a) => H`<div class="perfis-auto">
        <label class="dx-chave"><input type="checkbox" data-a="perfis.automacao"${DX.attrs({ 'data-chave': a.chave, checked: a.ligada, disabled: !d.podeDefinir, 'aria-label': a.titulo })}><span class="dx-chave-t"></span></label>
        <div><h3>${a.titulo}${a.ligada ? ui.chip('ligada', 'verde') : ui.chip('desligada')}</h3>
          ${a.descrita ? H`<p><b>O que grava sozinha no Bitrix24:</b> ${a.bitrix || 'nada.'}</p>${a.crm ? H`<p><b>No CRM:</b> ${a.crm}</p>` : ''}`
            : H`<p>O CRM ainda não descreve o que esta automação grava: não a ligue sem conferir.</p>`}
          ${a.aviso ? H`<p class="perfis-aviso">${ui.icone('alerta')}<span>${a.aviso}</span></p>` : ''}
          <p class="dx-pq">${a.ultimaGravacao ? `Última gravação registrada na auditoria: ${fmt.dataHora(a.ultimaGravacao)}.` : 'Nenhuma gravação desta automação na auditoria até agora.'}</p></div>
      </div>`)}</div>` : ui.vazio('Nenhuma automação cadastrada no CRM.'),
    }),
    d.podeDefinir ? ui.cartao({
      titulo: 'Cópia de segurança', sub: 'Uma cópia por dia dos dados que só existem no CRM: prazos, follow-ups, histórico, permissões e auditoria. Ficam as 7 últimas, no servidor. Baixe uma de vez em quando e guarde fora daqui: ela tem dados de clientes.',
      corpo: ui.tabela({
        colunas: [{ rotulo: 'Dia', forte: true, celula: (c) => fmt.data(c.dia) }, { rotulo: 'Tamanho', celula: (c) => `${fmt.numero(Math.max(1, Math.round(c.tamanho / 1024)))} KB` },
          { rotulo: 'Ações', alinhar: 'direita', celula: (c) => ui.botao({ rotulo: 'Baixar', acao: 'perfis.copia', dados: { nome: c.nome }, pequeno: true }) }],
        linhas: d.copias || [], altura: false, vazio: 'A primeira cópia é feita alguns minutos depois de o CRM ser aberto.',
      }),
    }) : null,
  ];
}
const itemDoParametro = (chave) => (dados.grupos || []).flatMap((g) => g.itens).find((i) => i.chave === chave);
DX.acao('perfis.copia', ({ nome }) => DX.baixar(DX.url('/api/perfis/copia', { nome })));
DX.acao('perfis.parametro', async ({ chave }) => {
  const i = itemDoParametro(chave);
  if (!i) return;
  const pct = i.tipo === 'percentual';
  const semValor = i.padrao === null ? 'Em branco, fica não definido.' : `Em branco, volta ao padrão do CRM (${comUnidade(i.padrao, i)}).`;
  const r = await DX.perguntar('Alterar parâmetro', [{
    nome: 'valor', rotulo: i.rotulo, tipo: 'numero', valor: i.doEscritorio ? i.valor : '', min: 0, max: pct ? 100 : 100000, passo: pct ? 'any' : 1,
    ajuda: `${pct ? 'Percentual de 0 a 100.' : `Número inteiro${i.unidade ? `, em ${i.unidade}` : ''}.`} ${semValor}`,
  }], { botao: 'Salvar', texto: i.explicacao, enviar: (v) => DX.api('/api/perfis/parametro', { chave: i.chave, valor: v.valor }) });
  if (!r) return;
  DX.aviso(r.valor === '' ? (i.padrao === null ? 'O parâmetro ficou não definido.' : 'O parâmetro voltou ao padrão.') : 'Parâmetro salvo.');
  await DX.recarregar();
});
DX.acao('perfis.automacao', async ({ chave, marcado }, el) => {
  const a = (dados.automacoes || []).find((x) => x.chave === chave);
  const desfazer = () => { el.checked = !marcado; };
  if (!a) return desfazer();
  const texto = marcado ? `Ligar esta automação? No Bitrix24: ${a.bitrix || 'nada.'}${a.crm ? ` No CRM: ${a.crm}` : ''}`
    : 'Desligar esta automação? O CRM deixa de gravar isso sozinho; o que já foi gravado fica como está.';
  if (!(await DX.confirmar(texto, { titulo: a.titulo, botao: marcado ? 'Ligar' : 'Desligar' }))) return desfazer();
  try { await DX.api('/api/perfis/parametro', { chave: a.chave, valor: !!marcado }); } catch (e) { desfazer(); throw e; }
  DX.aviso(marcado ? 'Automação ligada.' : 'Automação desligada.');
  await DX.recarregar();
});

/* ───────────── Auditoria ───────────── */

const filtrosDe = (q) => ({ de: q.de || '', ate: q.ate || '', quem: q.quem || '', acao: q.acao || '' });
function telaAuditoria(d) {
  const f = d.filtros, filtrado = !!(f.de || f.ate || f.quem || f.acao);
  const pagina = (n) => DX.rota('perfis', 'auditoria', { ...filtrosDe(f), pagina: n > 1 ? n : '' });
  const formulario = H`<form data-f="perfis.filtrar" class="perfis-filtros">
    ${ui.campo({ rotulo: 'De', nome: 'de', tipo: 'data', valor: f.de, max: '2099-12-31' })}
    ${ui.campo({ rotulo: 'Até', nome: 'ate', tipo: 'data', valor: f.ate, max: '2099-12-31' })}
    ${ui.campo({ rotulo: 'Pessoa', nome: 'quem', tipo: 'selecao', valor: f.quem, opcoes: d.pessoas, vazio: 'Todas' })}
    ${ui.campo({ rotulo: 'Ação', nome: 'acao', tipo: 'selecao', valor: f.acao, opcoes: d.acoes, vazio: 'Todas' })}
    ${ui.fila([
      ui.botao({ rotulo: 'Filtrar', tipo: 'primario', icone: 'filtro', enviar: true }),
      filtrado ? ui.botao({ rotulo: 'Limpar filtros', href: DX.rota('perfis', 'auditoria') }) : null,
      ui.botao({ rotulo: 'Exportar planilha', acao: 'perfis.exportar', icone: 'baixar', desabilitado: !d.total, titulo: d.total ? 'Baixa em CSV os registros do filtro' : 'Não há registro para exportar' }),
    ])}
  </form>`;
  const lista = !d.geral ? ui.vazio('Nenhuma ação registrada ainda. Tudo o que alguém (ou uma automação) fizer no CRM aparece aqui: quem, quando e o que mudou.')
    : !d.total ? ui.vazio('Nenhum registro com este filtro.', { acoes: ui.botao({ rotulo: 'Limpar filtros', href: DX.rota('perfis', 'auditoria'), pequeno: true }) })
      : ui.tabela({
        colunas: [
          { rotulo: 'Quando', largura: '120px', celula: (l) => fmt.dataHora(l.quando) },
          { rotulo: 'Quem', forte: true, chave: 'quem', sub: (l) => (l.vendoComo ? `vendo como ${l.vendoComo}` : '') },
          { rotulo: 'Ação', celula: (l) => l.acaoRotulo, sub: (l) => (l.acaoRotulo === l.acao ? '' : l.acao) },
          { rotulo: 'Alvo', celula: (l) => l.alvo.replace(':', ' ') },
          { rotulo: 'O que mudou', celula: (l) => (l.pares.length ? H`<span class="perfis-corte">${l.pares.map((p) => `${p.chave}: ${p.valor}`).join(' · ')}</span>` : '') },
        ],
        linhas: d.linhas, linha: (l) => ({ acao: 'perfis.registro', dados: { id: l.id } }), altura: false, densa: true,
      });
  const de = (f.pagina - 1) * d.porPagina + 1, ate = Math.min(d.total, f.pagina * d.porPagina);
  const rodape = !d.total ? null : ui.fila([
    H`<span>${d.total > d.porPagina ? `${fmt.numero(de)} a ${fmt.numero(ate)} de ` : ''}${fmt.plural(d.total, 'registro')}${filtrado ? ` no filtro (${fmt.numero(d.geral)} ao todo)` : ''} · página ${f.pagina} de ${d.paginas}</span>`,
    ui.fila([
      ui.botao({ rotulo: 'Mais recentes', href: f.pagina > 1 ? pagina(f.pagina - 1) : null, desabilitado: f.pagina <= 1, pequeno: true }),
      ui.botao({ rotulo: 'Mais antigos', href: f.pagina < d.paginas ? pagina(f.pagina + 1) : null, desabilitado: f.pagina >= d.paginas, pequeno: true }),
    ]),
  ], { separar: true });
  return [
    ui.cartao({ titulo: 'Filtros', sub: 'O período vale pelo dia de Brasília.', corpo: formulario }),
    ui.cartao({ titulo: 'Registros', sub: 'Do mais recente para o mais antigo. Registro permanente: não pode ser alterado nem apagado. Clique numa linha para ver o detalhe inteiro.', corpo: lista, rodape }),
  ];
}
DX.form('perfis.filtrar', (c, form) => {
  if (c.de && c.ate && c.de > c.ate) return DX.erroCampo(form, 'ate', 'A data final é antes da inicial.');
  DX.ir(DX.rota('perfis', 'auditoria', filtrosDe(c)));
});
DX.acao('perfis.exportar', () => DX.baixar(DX.url('/api/perfis/auditoria-exportar', filtrosDe(dados.filtros || {}))));
DX.acao('perfis.registro', ({ id }) => {
  const l = achar(dados.linhas, id);
  if (!l) return;
  const par = (rotulo, valor) => (valor ? H`<dt>${rotulo}</dt><dd>${valor}</dd>` : '');
  DX.modal(`Registro nº ${l.id}`, H`<dl class="perfis-pares">
    ${par('Quando', fmt.dataHora(l.quando))}${par('Quem', `${l.quem} (id ${l.quemId})`)}${par('Vendo como', l.vendoComo)}${par('Ação', l.acaoRotulo === l.acao ? l.acao : `${l.acaoRotulo} (${l.acao})`)}${par('Alvo', l.alvo.replace(':', ' '))}
    ${l.pares.map((p) => par(p.chave, p.valor))}
  </dl>${l.pares.length ? '' : H`<p class="dx-mt">Este registro não guardou detalhe além de quem, quando e o quê.</p>`}`, { largura: 'media' });
});

/* ───────────── Estrutura no Bitrix24 ───────────── */

function telaEstrutura(d) {
  if (!d.bitrix.ok) return [semBitrix(d.bitrix.erro)];
  const r = d.resumo;
  const situacao = (x, semNada) => (x.ok ? ui.chip('confere', 'verde') : ui.chip(semNada || fmt.plural(x.faltam.length + x.diferentes.length, 'pendência'), 'vermelho'));
  const pendencias = (x, nomeDe) => {
    const linhas = [
      x.faltam.length ? H`<li><b>${x.faltam.length === 1 ? 'Falta' : 'Faltam'}:</b> ${x.faltam.map(nomeDe).join(', ')}</li>` : '',
      ...x.diferentes.map((p) => H`<li><b>${p.item}:</b> ${p.problema}</li>`),
      (x.aMais || []).length ? H`<li><b>A mais no Bitrix24</b> (não atrapalha): ${x.aMais.join(', ')}</li>` : '',
    ].filter(Boolean);
    return linhas.length ? H`<ul class="perfis-pend">${linhas}</ul>` : '';
  };
  return [
    ui.kpis([
      { rotulo: 'Itens esperados', valor: r.esperados, sub: 'etapas, campos e pastas que o CRM usa' },
      { rotulo: 'Conferem', valor: r.conferem, tom: 'verde' },
      { rotulo: 'Pendências', valor: r.pendencias, tom: r.pendencias ? 'vermelho' : 'verde', realce: !!r.pendencias, sub: r.pendencias ? 'o que falta criar ou acertar no Bitrix24' : 'nada a acertar' },
    ]),
    ui.nota('Conferência só de leitura: nada é criado nem alterado no Bitrix24 por aqui. O nome tem de estar escrito exatamente igual, porque é pelo nome que o CRM acha a etapa e o item de lista.'),
    ui.cartao({
      titulo: 'Funis e etapas',
      corpo: ui.tabela({
        colunas: [
          { rotulo: 'Funil', chave: 'nome', forte: true, sub: 'grupo' },
          { rotulo: 'Etapas', celula: (f) => `${f.conferem} de ${f.esperadas}` },
          { rotulo: 'Situação', celula: (f) => situacao(f, f.existe ? '' : 'funil não encontrado') },
          { rotulo: 'O que acertar', celula: (f) => pendencias(f, (nome) => nome) },
        ],
        linhas: d.funis, altura: false,
      }),
    }),
    ui.cartao({
      titulo: 'Campos personalizados',
      corpo: ui.tabela({
        colunas: [
          { rotulo: 'Onde', chave: 'nome', forte: true },
          { rotulo: 'Campos', celula: (c) => `${c.conferem} de ${c.esperados}` },
          { rotulo: 'Situação', celula: (c) => situacao(c) },
          { rotulo: 'O que acertar', celula: (c) => pendencias(c, (x) => `${x.rotulo} (${x.tipo}, ${x.campo})`) },
        ],
        linhas: d.campos, altura: false,
      }),
    }),
    ui.cartao({
      titulo: 'Pastas do Drive',
      corpo: ui.tabela({
        colunas: [
          { rotulo: 'Pasta', chave: 'nome', forte: true, sub: (p) => (p.dentroDe ? `dentro de ${p.dentroDe}` : 'pasta principal') },
          { rotulo: 'Situação', celula: (p) => (p.ok ? ui.chip('confere', 'verde') : ui.chip(p.existe ? 'fora do lugar' : 'não encontrada', 'vermelho')) },
          { rotulo: 'O que acertar', celula: (p) => p.problema },
        ],
        linhas: d.pastas, altura: false,
      }),
    }),
  ];
}

/* ───────────── CNPJ e CEP ───────────── */

function telaConsultas() {
  const consulta = (nome, rotulo, dica, oQue) => ui.cartao({
    titulo: rotulo,
    corpo: H`<form data-f="perfis.${nome}" novalidate>
      ${ui.campo({ rotulo, nome: 'n', dica, obrigatorio: true, max: 20, atributos: { inputmode: 'numeric' } })}
      ${ui.fila([ui.botao({ rotulo: 'Consultar', tipo: 'primario', icone: 'busca', enviar: true })])}
    </form><div class="perfis-resultado" id="perfis-${nome}" aria-live="polite">${ui.vazio(oQue, { icone: 'busca' })}</div>`,
  });
  return [
    ui.nota('Dados públicos da Receita Federal e dos Correios, consultados na BrasilAPI na hora. A consulta não grava nada no CRM nem no Bitrix24.'),
    ui.grade([
      consulta('cnpj', 'CNPJ', '00.000.000/0000-00', 'Digite um CNPJ para ver razão social, situação cadastral, endereço e sócios.'),
      consulta('cep', 'CEP', '00000-000', 'Digite um CEP para ver rua, bairro, cidade e estado.'),
    ], { min: 400 }),
  ];
}
async function consultar(nome, digitos, form, c, mostrar) {
  const n = String(c.n || '').replace(/\D/g, '');
  if (n.length !== digitos) return DX.erroCampo(form, 'n', `Informe os ${digitos} dígitos.`);
  DX.erroCampo(form, 'n', '');
  const alvo = `#perfis-${nome}`;
  DX.montar(alvo, ui.carregando(3));
  try { DX.montar(alvo, mostrar(await DX.api(DX.url(`/api/perfis/${nome}`, { n })))); } catch (e) {
    // todo erro de DX.api tem status — o do servidor e também "sem conexão" e "demorou" (status 0): a mensagem fica no
    // quadro, no lugar do esqueleto; só defeito de código sobe
    if (typeof e.status !== 'number') throw e;
    DX.montar(alvo, ui.erro(e.message, { titulo: 'Consulta não concluída', tentar: false }));
  }
}
const endereco = (e) => DX.juntar([DX.juntar([e.logradouro, e.numero], ', '), e.complemento, e.bairro, DX.juntar([e.cidade, e.uf], '/'), e.cep ? `CEP ${e.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2')}` : ''], ' · ');
// o endereço (o último quadrinho) ocupa a linha inteira
DX.form('perfis.cnpj', (c, form) => consultar('cnpj', 14, form, c, (d) => H`<div class="perfis-cnpj">${ui.fatos([
  { rotulo: 'Razão social', valor: d.razaoSocial, sub: d.fantasia }, { rotulo: 'CNPJ', valor: fmt.doc(d.cnpj), sub: d.situacao ? `situação: ${d.situacao.toLowerCase()}` : '' },
  { rotulo: 'Abertura', valor: d.abertura ? fmt.data(d.abertura) : '', sub: d.porte }, { rotulo: 'Natureza jurídica', valor: d.natureza },
  { rotulo: 'Atividade principal', valor: d.atividade }, { rotulo: 'Contato', valor: d.telefone ? fmt.telefone(d.telefone) : '', sub: d.email },
  { rotulo: 'Endereço', valor: endereco(d.endereco) },
])}<div class="perfis-resultado">${d.socios.length
    ? ui.tabela({ colunas: [{ rotulo: 'Sócio', chave: 'nome', forte: true }, { rotulo: 'Qualificação', chave: 'qualificacao' }], linhas: d.socios, altura: 260, densa: true })
    : H`<p class="dx-mt dx-pq">A Receita não lista sócios para este CNPJ.</p>`}</div></div>`));
DX.form('perfis.cep', (c, form) => consultar('cep', 8, form, c, (d) => ui.fatos([
  { rotulo: 'CEP', valor: d.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2') }, { rotulo: 'Logradouro', valor: d.logradouro }, { rotulo: 'Bairro', valor: d.bairro }, { rotulo: 'Cidade', valor: DX.juntar([d.cidade, d.uf], '/') },
])));

/* ───────────── Conexões ───────────── */

function telaConexoes(d) {
  const b = d.bitrix;
  const ligado = (nome, texto) => H`<div class="perfis-ok" role="note">${ui.icone('check')}<div><p><b>${nome}</b>${ui.chip('conectado', 'verde')}</p><p>${texto}</p></div></div>`;
  return [
    ui.cartao({
      titulo: 'Bitrix24', sub: 'Onde ficam os casos, as empresas, as tarefas e os arquivos. Sem ele o CRM abre, mas quase nada aparece.',
      corpo: b.conectado
        ? ligado('Bitrix24', `Respondeu agora: ${b.funis} de ${b.funisEsperados} funis lidos e ${fmt.plural(b.usuarios, 'usuário ativo', 'usuários ativos')}.${b.funis < b.funisEsperados ? ' Há funil sem etapas: confira a aba Estrutura.' : ''}`)
        : ui.naoConectado('bitrix', H`<b>O que aconteceu:</b> ${b.erro} ${DX.cru('<br>')}<b>Enquanto isso:</b> o que é só do banco do CRM (perfis, parâmetros, auditoria) continua funcionando; casos, prazos, faturas e pastas não aparecem.`,
          { acoes: ui.botao({ rotulo: 'Testar de novo', acao: 'dx.recarregar', icone: 'atualizar', pequeno: true }) }),
      rodape: b.conectado ? link('Conferir funis, campos e pastas', 'estrutura') : null,
    }),
    ui.cartao({
      titulo: 'Integrações', sub: 'Cada uma diz se está ligada, o que falta para ligar e como o trabalho é feito à mão enquanto isso. Nenhuma tela do CRM finge um envio.',
      corpo: H`<div class="perfis-con">${d.integracoes.map((i) => (DX.conexao(i.id)
        ? ligado(i.nome, 'Ligada a este CRM.')
        : ui.naoConectado(i.id, H`<b>O que falta:</b> ${i.falta} ${DX.cru('<br>')}<b>À mão, hoje:</b> ${i.aMao}`)))}</div>`,
    }),
  ];
}

/* ───────────── Acesso ao Portal do Parceiro (só a diretoria) ───────────── */

// O endereço entra no mailto: codificado: "?", "&", "#", "," e "%" nele virariam assunto, cópia oculta ou outro destinatário.
const paraMailto = (email) => encodeURIComponent(String(email || '')).replace(/%40/g, '@');
const SITUACAO_USUARIO = { ativo: ['Ativo', 'verde'], aguardando: ['Aguardando senha', 'laranja'], bloqueado: ['Bloqueado', 'vermelho'] };
const acordando = (e) => e && e.status === 503 && /acordando/i.test(e.message || '');
// O Portal dormindo: a resposta "acordando" do CRM garante que nada chegou a ele (portanto nada foi gravado). A tela tenta
// mais duas vezes sozinha (cada pedido do CRM espera até ~22 s), cerca de um minuto no total.
async function comPortal(fazer, { avisar = true } = {}) {
  for (let i = 0; ; i++) {
    try { return await fazer(); } catch (e) {
      if (!acordando(e) || i >= 2) throw e;
      if (avisar) DX.aviso('O Portal está acordando. Tentando de novo…');
    }
  }
}
const papelDe = (u) => (u.papel === 'admin' ? 'Administrador da empresa' : u.perfilNome || 'Usuário');

// Escolha do acesso no Portal: o perfil e, no "Personalizado", o nível de cada área (os campos area-… só valem com ele).
const opcoesPortal = () => [{ valor: 'admin', rotulo: 'Administrador (tudo, e cuida da equipe)' }, ...dados.acesso.perfis.map((p) => ({ valor: p.id, rotulo: p.nome })), { valor: 'proprio', rotulo: 'Personalizado…' }];
const camposDasAreas = (areas) => ui.campos(dados.acesso.modelo.map((a) => ({ rotulo: a.nome, nome: `area-${a.id}`, tipo: 'selecao', vazio: false, valor: areas[a.id], opcoes: a.niveis.map((n) => ({ valor: n.id, rotulo: n.nome })) })));
const areasDoForm = (c) => Object.fromEntries(dados.acesso.modelo.map((a) => [a.id, c[`area-${a.id}`]]));
const acessoDoForm = (c) => Object.assign({ perfil: c.perfil }, c.perfil === 'proprio' ? { areas: areasDoForm(c) } : {});
const campoPerfilPortal = (valor) => ({ rotulo: 'Perfil de acesso', nome: 'perfil', tipo: 'selecao', opcoes: opcoesPortal(), valor, obrigatorio: true, atributos: { 'data-a': 'perfis.portal.perfil-escolhido' }, ajuda: 'O que a pessoa vê e faz no Portal.' });
const caixaDasAreas = (perfil, areas) => H`<div class="perfis-areas"${DX.attrs({ hidden: perfil !== 'proprio' })}>${camposDasAreas(areas)}</div>`;
DX.acao('perfis.portal.perfil-escolhido', ({ valor }, el) => {
  const p = achar(dados.acesso.perfis, valor), cx = el.form && el.form.querySelector('.perfis-areas');
  if (!cx) return;
  cx.hidden = valor !== 'proprio';
  if (p) for (const a of dados.acesso.modelo) el.form.elements[`area-${a.id}`].value = p.areas[a.id];       // o Personalizado parte do último perfil escolhido
});
DX.acao('perfis.portal.acesso', ({ id }) => {
  const u = achar(dados.usuarios, id);
  if (!u) return;
  DX.modal(`Acesso ao Portal · ${u.nome}`, H`<form data-f="perfis.portal.acesso" class="dx-pilha"><input type="hidden" name="usuarioId" value="${u.id}">
    ${ui.campos([campoPerfilPortal(u.perfil)])}${caixaDasAreas(u.perfil, u.areas)}${ui.fila([ui.botao({ rotulo: 'Salvar', tipo: 'primario', enviar: true })])}</form>`, { largura: 'media' });
});
DX.form('perfis.portal.acesso', async (c) => {
  const u = achar(dados.usuarios, c.usuarioId);
  if (!u) return;
  const r = await comPortal(() => DX.api('/api/perfis/portal/acesso', Object.assign({ usuarioId: u.id }, acessoDoForm(c))));
  DX.fecharModal();
  DX.aviso(r.mudou ? `${u.nome}: acesso ${r.perfilNome} no Portal, já no próximo clique.` : 'Nada mudou.');
  await DX.recarregar();
});
function cartaoPerfisPortal(d) {
  if (!d.acesso) return null;
  const nivel = (a, n) => (n === 'nao' ? H`<span class="dx-mt">—</span>` : ui.chip(n === 'total' ? 'Completo' : 'Consulta', n === 'total' ? 'verde' : 'cinza'));
  return ui.cartao({
    titulo: 'Perfis do Portal', sub: 'O que cada perfil vê e faz. Os que você criar aparecem para todas as parceiras, na tela Equipe delas.',
    acoes: ui.botao({ rotulo: 'Novo perfil do Portal', icone: 'mais-circulo', acao: 'perfis.portal.perfil', pequeno: true }),
    corpo: ui.tabela({
      colunas: [{ rotulo: 'Perfil', forte: true, chave: 'nome', sub: (p) => p.descricao }, ...d.acesso.modelo.map((a) => ({ rotulo: a.nome, alinhar: 'centro', celula: (p) => nivel(a, p.areas[a.id]) })), { rotulo: 'Usuários', alinhar: 'centro', celula: (p) => fmt.numero(p.usuarios) },
        { rotulo: 'Ações', alinhar: 'direita', celula: (p) => (p.pronto ? H`<div class="perfis-acoes">${ui.botao({ rotulo: 'Duplicar', acao: 'perfis.portal.perfil', dados: { de: p.id }, pequeno: true })}</div>` : H`<div class="perfis-acoes">${ui.botao({ rotulo: 'Editar', acao: 'perfis.portal.perfil', dados: { id: p.id }, pequeno: true })}${ui.botao({ rotulo: 'Apagar', acao: 'perfis.portal.perfil-apagar', dados: { id: p.id }, tipo: 'perigo', pequeno: true })}</div>`) }],
      linhas: d.acesso.perfis, altura: false,
    }),
  });
}
DX.acao('perfis.portal.perfil', ({ id, de }) => {
  const p = achar(dados.acesso.perfis, id || de) || dados.acesso.perfis[0];
  DX.modal(id ? `Perfil do Portal · ${p.nome}` : 'Novo perfil do Portal', H`<form data-f="perfis.portal.perfil" class="dx-pilha"><input type="hidden" name="id" value="${id || ''}">
    ${ui.campos([{ rotulo: 'Nome do perfil', nome: 'nome', obrigatorio: true, min: 3, max: 60, valor: id ? p.nome : '' }, { rotulo: 'Descrição', nome: 'descricao', max: 200, valor: id ? p.descricao : '', dica: 'Opcional: aparece para o administrador da parceira' }])}
    ${camposDasAreas(p.areas)}${ui.fila([ui.botao({ rotulo: id ? 'Salvar' : 'Criar perfil', tipo: 'primario', enviar: true })])}</form>`, { largura: 'media' });
});
DX.form('perfis.portal.perfil', async (c, form) => {
  let r;
  try { r = await comPortal(() => DX.api('/api/perfis/portal/perfil', { id: c.id, nome: c.nome, descricao: c.descricao, areas: areasDoForm(c) })); } catch (e) {
    if (e.status === 409) return DX.erroCampo(form, 'nome', e.message);
    throw e;
  }
  DX.fecharModal();
  DX.aviso(c.id ? `${r.nome}: perfil atualizado para todos que o usam.` : `Perfil ${r.nome} criado no Portal.`);
  await DX.recarregar();
});
DX.acao('perfis.portal.perfil-apagar', async ({ id }) => {
  const p = achar(dados.acesso.perfis, id);
  if (!p || !(await DX.confirmar(`Apagar o perfil ${p.nome} do Portal? Isso não pode ser desfeito.`, { titulo: 'Apagar perfil', botao: 'Apagar', perigo: true }))) return;
  await comPortal(() => DX.api('/api/perfis/portal/perfil-apagar', { id }));
  DX.aviso(`Perfil ${p.nome} apagado.`);
  await DX.recarregar();
});

function telaPortal(d) {
  const r = d.resumo;
  const opcoes = d.empresas.filter((e) => e.parceiro !== false && e.situacao !== 'suspensa' && e.situacao !== 'encerrada')
    .map((e) => ({ valor: String(e.id), rotulo: e.liberada ? `${e.nome} · já liberada (${fmt.plural(e.usuarios, 'usuário')})` : e.nome }));
  const suspensas = d.empresas.filter((e) => e.liberada && e.situacao !== 'ativa');
  const formulario = H`<form data-f="perfis.portal.liberar" class="dx-pilha">
    ${ui.campos([
      { rotulo: 'Empresa parceira', nome: 'empresaId', tipo: 'selecao', opcoes, vazio: opcoes.length ? 'Escolha a empresa' : 'Nenhuma empresa parceira para liberar', obrigatorio: true,
        ajuda: 'Só empresas do tipo Parceiro no Bitrix24.' },
      { rotulo: 'Nome completo', nome: 'nome', obrigatorio: true, min: 3, max: 120, ajuda: d.acesso ? 'A primeira pessoa da empresa tem de ser administradora.' : 'Quem vai administrar o acesso da empresa no Portal.' },
      { rotulo: 'E-mail', nome: 'email', tipo: 'email', obrigatorio: true, max: 254, ajuda: 'É o login da pessoa no Portal.' },
      d.acesso ? campoPerfilPortal('admin') : null,
    ])}${d.acesso ? caixaDasAreas('admin', d.acesso.perfis[0].areas) : ''}
    ${ui.fila([ui.botao({ rotulo: 'Liberar acesso', tipo: 'primario', icone: 'cadeado', enviar: true, desabilitado: !opcoes.length })])}
  </form>`;
  const empresaUsuario = (u) => H`${u.empresa}${u.empresaSituacao !== 'ativa' ? H` ${ui.chip('empresa suspensa', 'vermelho')}` : ''}`;
  const subSituacao = (u) => (u.situacao === 'aguardando' ? (u.convitePendente ? `convite válido até ${fmt.dataHora(u.conviteValidoAte)}` : 'sem convite válido: gere um novo')
    : u.ultimoAcesso ? `último acesso ${fmt.ha(u.ultimoAcesso)}` : u.situacao === 'ativo' ? 'ainda não entrou' : '');
  // "Esqueci minha senha" no Portal: o pedido fica aqui (e na tela Equipe do administrador da parceira) até a nova senha ser criada
  const situacaoUsuario = (u) => H`${ui.chip(SITUACAO_USUARIO[u.situacao][0], SITUACAO_USUARIO[u.situacao][1])}${u.pedidoSenhaEm && u.ativo ? H` ${ui.chip('pediu nova senha', 'laranja')}` : ''}`;
  const subSituacaoUsuario = (u) => [u.pedidoSenhaEm && u.ativo ? `pediu nova senha ${fmt.ha(u.pedidoSenhaEm)}` : '', subSituacao(u)].filter(Boolean).join(' · ');
  const doisPassosDe = (u) => (u.doisPassos ? ui.chip('Ativa', 'verde') : u.empresaExige ? ui.chip('Falta ativar', 'laranja') : ui.chip('Não usa', 'cinza'));
  const acoesUsuario = (u) => {
    const empresaAtiva = u.empresaSituacao === 'ativa';
    return H`<div class="perfis-acoes">
      ${u.ativo && empresaAtiva ? ui.botao({ rotulo: 'Novo convite', acao: 'perfis.portal.convite', dados: { id: u.id }, icone: 'enviar', pequeno: true, tipo: u.pedidoSenhaEm ? 'primario' : undefined, titulo: 'Gera um novo link de criação de senha; o anterior deixa de valer' }) : ''}
      ${d.acesso ? ui.botao({ rotulo: 'Acesso', acao: 'perfis.portal.acesso', dados: { id: u.id }, pequeno: true, titulo: 'O que a pessoa vê e faz no Portal' }) : ''}
      ${ui.botao({ rotulo: 'Editar', acao: 'perfis.portal.editar', dados: { id: u.id }, pequeno: true, titulo: 'Corrigir o nome ou o e-mail de entrada' })}
      ${u.doisPassos ? ui.botao({ rotulo: 'Tirar dois passos', acao: 'perfis.portal.dois-passos-usuario', dados: { id: u.id }, pequeno: true, titulo: 'Para quem perdeu o celular: entra só com a senha (ou ativa de novo, se a empresa exige)' }) : ''}
      ${u.ativo ? ui.botao({ rotulo: 'Bloquear', acao: 'perfis.portal.usuario', dados: { id: u.id, op: 'bloquear' }, tipo: 'perigo', pequeno: true })
        : ui.botao({ rotulo: 'Reativar', acao: 'perfis.portal.usuario', dados: { id: u.id, op: 'reativar' }, pequeno: true })}
    </div>`;
  };
  return [
    ui.kpis([
      { rotulo: 'Empresas no Portal', valor: r.liberadas, sub: r.suspensas ? `${fmt.plural(r.suspensas, 'suspensa')}` : 'nenhuma suspensa' },
      { rotulo: 'Usuários ativos', valor: r.ativos, tom: r.ativos ? 'verde' : null },
      { rotulo: 'Aguardando senha', valor: r.aguardando, tom: r.aguardando ? 'laranja' : null, sub: 'receberam o link e ainda não criaram a senha' },
      { rotulo: 'Bloqueados', valor: r.bloqueados, tom: r.bloqueados ? 'vermelho' : null },
      { rotulo: 'Pediram nova senha', valor: r.pedidosSenha || 0, tom: r.pedidosSenha ? 'laranja' : null, sub: r.pedidosSenha ? 'gere um novo convite para cada um' : 'nenhum pedido em aberto' },
    ]),
    r.pedidosSenha ? ui.nota(`${fmt.plural(r.pedidosSenha, 'pessoa pediu', 'pessoas pediram')} uma nova senha pelo "Esqueci minha senha" do Portal. Em "Quem tem acesso", use "Novo convite" e mande o link à pessoa; o pedido some quando ela criar a nova senha. O administrador da parceira também vê o pedido e pode gerar o link (menos para ele mesmo).`, 'laranja') : null,
    d.exemplo ? ui.nota('Modo de exemplo: este é um Portal de mentira, só na memória do CRM. Os links gerados aqui não abrem nada.', 'laranja') : null,
    d.bitrix.ok ? null : ui.nota(`O Bitrix24 não respondeu (${d.bitrix.erro}): a lista de empresas parceiras para liberar não pôde ser lida agora. Quem já tem acesso aparece abaixo.`, 'laranja'),
    ui.cartao({
      titulo: 'Liberar acesso',
      sub: 'Cria o acesso da pessoa no Portal do Parceiro, com login próprio (e-mail e senha, sem usuário do Bitrix24), e gera o link para ela criar a senha. O link vale 72 horas, uma vez só, e aparece só agora: copie ou envie na hora.',
      corpo: H`${formulario}${suspensas.length ? H`<p class="dx-mt dx-pq">Empresa suspensa não recebe novos usuários: ${suspensas.map((e) => e.nome).join(', ')}. Reative em "Empresas no Portal".</p>` : ''}`,
    }),
    ui.cartao({
      titulo: 'Quem tem acesso',
      sub: 'Bloquear tira o acesso da pessoa na hora (as sessões abertas caem). "Novo convite" gera outro link de criação de senha e o anterior deixa de valer: serve também para quem esqueceu a senha. "Tirar dois passos" é para quem perdeu o celular.',
      corpo: ui.tabela({
        colunas: [
          { rotulo: 'Empresa', celula: empresaUsuario },
          { rotulo: 'Nome', forte: true, chave: 'nome', sub: papelDe },
          { rotulo: 'E-mail', celula: (u) => H`<span class="perfis-portal-cel">${u.email}</span>` },
          { rotulo: 'Situação', celula: situacaoUsuario, sub: subSituacaoUsuario },
          { rotulo: 'Dois passos', celula: doisPassosDe },
          { rotulo: 'Ações', alinhar: 'direita', celula: acoesUsuario },
        ],
        linhas: d.usuarios.map((u) => ({ ...u, empresaExige: !!(d.empresas.find((e) => e.id === u.empresaId) || {}).exigeDoisPassos })), altura: false,
        vazio: 'Ninguém tem acesso ao Portal ainda. Libere o acesso de uma empresa parceira acima: a pessoa recebe o link e cria a própria senha.',
      }),
    }),
    cartaoPerfisPortal(d),
    ui.cartao({
      titulo: 'Empresas no Portal',
      sub: 'Suspender tira o acesso de todos os usuários da empresa de uma vez, sem apagar nada; reativar devolve. Exigir a confirmação em dois passos leva cada pessoa da empresa a ativar o código do celular (app autenticador) logo depois de entrar.',
      corpo: ui.tabela({
        colunas: [
          { rotulo: 'Empresa', forte: true, chave: 'nome', sub: (e) => (e.parceiro === false ? 'não é mais do tipo Parceiro no Bitrix24' : '') },
          { rotulo: 'Situação', celula: (e) => (e.situacao === 'ativa' ? ui.chip('Ativa', 'verde') : ui.chip('Suspensa', 'vermelho')) },
          { rotulo: 'Usuários', celula: (e) => fmt.numero(e.usuarios) },
          { rotulo: 'Dois passos', celula: (e) => (e.exigeDoisPassos ? ui.chip('Exigidos', 'verde') : ui.chip('Opcionais', 'cinza')) },
          { rotulo: 'Ações', alinhar: 'direita', celula: (e) => H`<div class="perfis-acoes">
            ${ui.botao({ rotulo: e.exigeDoisPassos ? 'Deixar opcional' : 'Exigir dois passos', acao: 'perfis.portal.dois-passos-empresa', dados: { id: e.id, op: e.exigeDoisPassos ? 'dispensar' : 'exigir' }, pequeno: true })}
            ${e.situacao === 'ativa'
              ? ui.botao({ rotulo: 'Suspender', acao: 'perfis.portal.empresa', dados: { id: e.id, op: 'suspender' }, tipo: 'perigo', pequeno: true })
              : ui.botao({ rotulo: 'Reativar', acao: 'perfis.portal.empresa', dados: { id: e.id, op: 'reativar' }, pequeno: true })}
          </div>` },
        ],
        linhas: d.empresas.filter((e) => e.liberada), altura: false,
        vazio: 'Nenhuma empresa liberada no Portal ainda.',
      }),
    }),
  ];
}
function telaPortalSemConfig() {
  return [ui.cartao({
    titulo: 'Ligação com o Portal não configurada',
    corpo: ui.naoConectado('Portal do Parceiro', H`<b>O que falta:</b> no servidor do CRM, as variáveis DX_PORTAL_URL (o endereço do Portal) e DX_INTERNO_TOKEN (um segredo com 32 caracteres ou mais); no servidor do Portal, o mesmo DX_INTERNO_TOKEN. ${DX.cru('<br>')}<b>Enquanto isso:</b> o resto do CRM funciona normalmente; só a liberação de acesso ao Portal fica parada.`,
      { acoes: ui.botao({ rotulo: 'Testar de novo', acao: 'dx.recarregar', icone: 'atualizar', pequeno: true }) }),
  })];
}

// Materiais do Portal: os arquivos da pasta DEXSATA/Materiais do portal do Drive, que a parceira baixa no Portal ("Materiais").
// Não dependem da ligação com o Portal (é o Drive do Bitrix24): aparecem também quando ela não está configurada.
let materiais = null;
function cartaoMateriais(m) {
  if (!m) return '';
  const corpo = m.erro ? ui.nota(`Não deu para ler a pasta de materiais no Drive: ${m.erro}`, 'laranja') : ui.tabela({
    colunas: [
      { rotulo: 'Arquivo', celula: (f) => H`<span class="perfis-portal-cel">${f.nome}</span>`, forte: true },
      { rotulo: 'Tamanho', celula: (f) => (f.tamanho ? `${fmt.numero(Math.max(1, Math.round(f.tamanho / 1024)))} KB` : '—') },
      { rotulo: 'Enviado', celula: (f) => (f.em ? fmt.data(f.em) : '—') },
      { rotulo: '', celula: (f) => ui.fila([
        ui.botao({ rotulo: 'Baixar', acao: 'perfis.portal.material-baixar', dados: { id: f.id }, icone: 'baixar', pequeno: true }),
        ui.botao({ rotulo: 'Apagar', acao: 'perfis.portal.material-apagar', dados: { id: f.id }, tipo: 'perigo', pequeno: true }),
      ]) },
    ],
    linhas: m.itens, altura: false,
    vazio: 'Nenhum material ainda. O que for enviado aqui aparece para todas as parceiras no Portal, em "Materiais" (modelos de procuração, guias, termos).',
  });
  return ui.cartao({
    titulo: 'Materiais do Portal',
    sub: 'Modelos e guias que todas as parceiras baixam no Portal do Parceiro. PDF ou Word (.docx), até 10 MB. O que sai daqui some do Portal na hora.',
    acoes: m.erro ? '' : ui.botao({ rotulo: 'Enviar material', acao: 'perfis.portal.material-enviar', icone: 'anexo', pequeno: true, tipo: 'primario' }),
    corpo,
  });
}
async function lerMateriais() {
  try { materiais = await DX.api('/api/perfis/portal/materiais'); } catch (e) {
    if (typeof e.status !== 'number') throw e;
    materiais = { erro: e.message, itens: [] };
  }
  return materiais;
}
DX.acao('perfis.portal.material-baixar', ({ id }) => DX.baixar(DX.url('/api/perfis/portal/material', { id })));
DX.acao('perfis.portal.material-enviar', async () => {
  const a = await DX.arquivo({ aceitar: '.pdf,.docx', maxMB: 10 });
  if (!a) return;
  await DX.api('/api/perfis/portal/material-enviar', { arquivo: { nome: a.nome, base64: a.base64 } });
  DX.aviso(`${a.nome}: enviado. Já aparece para as parceiras no Portal.`);
  DX.recarregar();
});
DX.acao('perfis.portal.material-apagar', async ({ id }) => {
  const f = materiais && materiais.itens.find((x) => String(x.id) === String(id));
  if (!f) return;
  if (!(await DX.confirmar(`Apagar "${f.nome}" dos materiais do Portal? Ele some do Portal para todas as parceiras (vai para a lixeira do Drive).`, { perigo: true, titulo: 'Apagar material', botao: 'Apagar' }))) return;
  await DX.api('/api/perfis/portal/material-apagar', { id: f.id });
  DX.aviso(`${f.nome}: apagado dos materiais do Portal.`);
  DX.recarregar();
});

// Comunicados às parceiras: o mural do Portal (texto puro; a parceira lê e marca "Marquei como lido"). Só a diretoria publica.
// A chave do formulário faz o envio repetido (o Portal acordando, o clique dobrado) devolver o mesmo comunicado, sem outro.
let comunicados = null;
const novaChave = () => {
  const b = new Uint8Array(18);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
};
async function lerComunicados() {
  try { comunicados = await comPortal(() => DX.api('/api/perfis/portal/comunicados'), { avisar: false }); } catch (e) {
    if (typeof e.status !== 'number') throw e;
    comunicados = { erro: e.message, comunicados: [] };
  }
  return comunicados;
}
function leituraDe(c) {
  const parceiras = c.porParceira.length, leram = c.porParceira.filter((p) => p.lidos > 0).length;
  return `${leram} de ${fmt.plural(parceiras, 'parceira')} · ${fmt.plural(c.leitores.length, 'pessoa leu', 'pessoas leram')}`;
}
function cartaoComunicados(m, d) {
  if (!m) return '';
  const opcoes = [{ valor: 'todas', rotulo: 'Todas as parceiras' }, ...d.empresas.filter((e) => e.liberada && e.situacao === 'ativa').map((e) => ({ valor: String(e.id), rotulo: e.nome }))];
  const formulario = H`<form data-f="perfis.portal.comunicado" class="dx-pilha">
    <input type="hidden" name="chave" value="${novaChave()}">
    ${ui.campos([
      { rotulo: 'Título', nome: 'titulo', obrigatorio: true, min: 3, max: 120 },
      { rotulo: 'Para quem', nome: 'alvo', tipo: 'selecao', opcoes, valor: 'todas', vazio: false },
      { rotulo: 'Válido até (opcional)', nome: 'expiraEm', tipo: 'data', min: DX.hoje(), ajuda: 'Depois desse dia, sai do mural e fica em "Anteriores".' },
    ], { colunas: 3 })}
    ${ui.campo({ rotulo: 'Texto', nome: 'texto', tipo: 'area', obrigatorio: true, min: 10, max: 4000, ajuda: 'Texto simples, sem formatação: aparece no Portal exatamente como foi escrito.' })}
    ${ui.fila([ui.botao({ rotulo: 'Publicar no Portal', tipo: 'primario', icone: 'enviar', enviar: true })])}
  </form>`;
  const lista = m.erro ? ui.nota(`Não deu para ler os comunicados do Portal: ${m.erro}`, 'laranja') : ui.tabela({
    colunas: [
      { rotulo: 'Comunicado', celula: (c) => H`<span class="perfis-portal-cel"><b>${c.titulo}</b></span>`, sub: (c) => `${fmt.dataHora(c.criadoEm)} · ${c.criadoPor}` },
      { rotulo: 'Para', celula: (c) => (c.alvo === 'todas' ? 'Todas' : c.alvoNome || `Empresa ${c.alvo}`) },
      { rotulo: 'Situação', celula: (c) => (c.ativo ? ui.chip('No mural', 'verde') : ui.chip('Encerrado', 'cinza')), sub: (c) => (c.encerradoEm ? `encerrado ${fmt.data(c.encerradoEm)}` : c.expiraEm ? `até ${fmt.data(c.expiraEm)}` : '') },
      { rotulo: 'Leitura', celula: leituraDe },
      { rotulo: '', alinhar: 'direita', celula: (c) => ui.fila([
        ui.botao({ rotulo: 'Quem leu', acao: 'perfis.portal.comunicado-leitura', dados: { id: c.id }, pequeno: true }),
        c.ativo && !c.encerradoEm ? ui.botao({ rotulo: 'Encerrar', acao: 'perfis.portal.comunicado-encerrar', dados: { id: c.id }, tipo: 'perigo', pequeno: true }) : '',
      ]) },
    ],
    linhas: m.comunicados, altura: false,
    vazio: 'Nenhum comunicado publicado ainda.',
  });
  return ui.cartao({
    titulo: 'Comunicados às parceiras',
    sub: 'Avisos da DEXSATA no topo do Portal do Parceiro. Cada pessoa marca "Marquei como lido"; aqui aparece quem leu, por parceira e por pessoa. Encerrar tira o aviso do mural.',
    corpo: H`<div class="dx-pilha">${formulario}${lista}</div>`,
  });
}
DX.form('perfis.portal.comunicado', async (c, form) => {
  const titulo = String(c.titulo || '').trim(), texto = String(c.texto || '').trim();
  if (titulo.length < 3) return DX.erroCampo(form, 'titulo', 'Escreva o título (pelo menos 3 caracteres).');
  if (texto.length < 10) return DX.erroCampo(form, 'texto', 'Escreva o texto (pelo menos 10 caracteres).');
  const alvo = c.alvo === 'todas' || !c.alvo ? 'todas' : c.alvo;
  const nome = alvo === 'todas' ? 'todas as parceiras' : ((dados && dados.empresas.find((e) => String(e.id) === String(alvo))) || {}).nome || 'a parceira escolhida';
  if (!(await DX.confirmar(`Publicar "${titulo}" no Portal para ${nome}? Aparece na hora, no topo do Portal.`, { titulo: 'Publicar comunicado', botao: 'Publicar' }))) return;
  let r;
  try {
    r = await comPortal(() => DX.api('/api/perfis/portal/comunicado', { chave: c.chave, titulo, texto, alvo, expiraEm: c.expiraEm || '' }));
  } catch (e) {
    if (e.status === 400 && /^Título/.test(e.message)) return DX.erroCampo(form, 'titulo', e.message);
    if (e.status === 400 && /^Texto/.test(e.message)) return DX.erroCampo(form, 'texto', e.message);
    if (e.status === 400 && /^Válido/.test(e.message)) return DX.erroCampo(form, 'expiraEm', e.message);
    throw e;
  }
  form.reset();
  await DX.recarregar();
  DX.aviso(r.jaExistia ? 'Este comunicado já estava publicado.' : 'Comunicado publicado no Portal.');
});
DX.acao('perfis.portal.comunicado-leitura', ({ id }) => {
  const c = comunicados && comunicados.comunicados.find((x) => String(x.id) === String(id));
  if (!c) return;
  DX.modal(`Quem leu · ${c.titulo}`, H`<div class="dx-pilha">
    <p class="dx-pq" style="margin:0;white-space:pre-line;overflow-wrap:anywhere">${c.texto}</p>
    ${ui.tabela({
      colunas: [{ rotulo: 'Parceira', chave: 'nome', forte: true }, { rotulo: 'Leram', celula: (p) => `${p.lidos} de ${fmt.plural(p.pessoas, 'pessoa ativa', 'pessoas ativas')}` }],
      linhas: c.porParceira, altura: false, vazio: 'Nenhuma parceira ativa no Portal.',
    })}
    ${ui.tabela({
      colunas: [{ rotulo: 'Pessoa', chave: 'nome', forte: true, sub: 'empresa' }, { rotulo: 'Leu em', celula: (l) => fmt.dataHora(l.lidoEm) }],
      linhas: c.leitores, altura: false, vazio: 'Ninguém marcou como lido ainda.',
    })}
  </div>`, { largura: 'media' });
});
DX.acao('perfis.portal.comunicado-encerrar', async ({ id }) => {
  const c = comunicados && comunicados.comunicados.find((x) => String(x.id) === String(id));
  if (!c) return;
  if (!(await DX.confirmar(`Encerrar "${c.titulo}"? Ele sai do mural do Portal (as parceiras ainda o veem em "Anteriores").`, { perigo: true, titulo: 'Encerrar comunicado', botao: 'Encerrar' }))) return;
  await comPortal(() => DX.api('/api/perfis/portal/comunicado-encerrar', { id: c.id }));
  DX.aviso('Comunicado encerrado.');
  DX.recarregar();
});

// O link aparece uma vez, num modal, com as três formas de mandar. Nada dele fica guardado na tela depois de fechar.
function mostrarLink({ link, validoAte, nome, email, paraEmail, empresa }, titulo) {
  const primeiro = String(nome || '').split(' ')[0];
  const validade = validoAte ? `vale até ${fmt.dataHora(validoAte)}, uma vez só` : 'vale 72 horas, uma vez só';
  const msg = `Olá, ${primeiro}! A DEXSATA liberou o seu acesso ao Portal do Parceiro${empresa ? ` (${empresa})` : ''}.\n\nPara criar a sua senha, abra este link (${validade}):\n${link}\n\nDepois, entre no Portal com o e-mail ${email} e a senha que você criou.`;
  const assunto = 'Acesso ao Portal do Parceiro DEXSATA';
  const para = DX.eu.demo ? '' : paraMailto(paraEmail);
  DX.modal(titulo, H`<div class="perfis-link">
    <p>Link de criação de senha de <b>${nome}</b> (${email}): ${validade}. Ele não fica guardado no CRM: copie ou envie agora. Se perder, gere um novo convite.</p>
    <input type="text" id="perfis-portal-link" readonly value="${link}" aria-label="Link de criação de senha">
    ${ui.fila([
      ui.botao({ rotulo: 'Copiar link', icone: 'copiar', acao: 'perfis.portal.copiar', tipo: 'primario' }),
      H`<a class="dx-bt verde" href="${`https://wa.me/?text=${encodeURIComponent(msg)}`}" target="_blank" rel="noopener noreferrer">${ui.icone('externo')}<span>Enviar por WhatsApp</span></a>`,
      H`<a class="dx-bt" href="${`mailto:${para}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(msg)}`}">${ui.icone('enviar')}<span>Enviar por e-mail</span></a>`,
    ])}
  </div>`, { largura: 'media' });
}
// Dentro da moldura do Bitrix24 a área de transferência pode estar bloqueada: tenta também pelo campo selecionado.
DX.acao('perfis.portal.copiar', async () => {
  const el = document.getElementById('perfis-portal-link');
  if (!el) return;
  let copiou = false;
  try { await navigator.clipboard.writeText(el.value); copiou = true; } catch (e) { copiou = false; }
  if (!copiou) { el.focus(); el.select(); try { copiou = document.execCommand('copy'); } catch (e) { copiou = false; } }
  if (copiou) DX.aviso('Link copiado.');
  else DX.aviso('Não deu para copiar sozinho: o link está selecionado, copie com Ctrl+C.', true);
});
DX.form('perfis.portal.liberar', async (c, form) => {
  if (!c.empresaId) return DX.erroCampo(form, 'empresaId', 'Escolha a empresa parceira.');
  const nome = String(c.nome || '').trim().replace(/\s+/g, ' ');
  if (nome.split(' ').length < 2) return DX.erroCampo(form, 'nome', 'Informe nome e sobrenome.');
  let r;
  try {
    r = await comPortal(() => DX.api('/api/perfis/portal/liberar', Object.assign({ empresaId: c.empresaId, nome, email: String(c.email || '').trim() }, dados.acesso ? acessoDoForm(c) : {})));
  } catch (e) {
    if (e.status === 409 && /e-mail/i.test(e.message)) return DX.erroCampo(form, 'email', `${e.message} Use outro e-mail ou, na tabela, gere um novo convite para essa pessoa.`);
    if (e.status === 400 && /^E-mail/.test(e.message)) return DX.erroCampo(form, 'email', e.message);
    if (e.status === 400 && /^Nome/.test(e.message)) return DX.erroCampo(form, 'nome', e.message);
    if (e.status === 400 && /Parceiro/.test(e.message)) return DX.erroCampo(form, 'empresaId', e.message);
    throw e;
  }
  form.reset();
  await DX.recarregar();
  DX.aviso(`Acesso liberado para ${r.nome}.`);
  mostrarLink(r, `Acesso liberado · ${r.empresa}`);
});
DX.acao('perfis.portal.convite', async ({ id }) => {
  const u = achar(dados.usuarios, id);
  if (!u) return;
  const texto = u.comSenha ? `Gerar um novo link para ${u.nome}? Com ele a pessoa cria uma senha nova (serve para quem esqueceu a senha). O link anterior, se houver, deixa de valer.`
    : `Gerar um novo link para ${u.nome} criar a senha? O link anterior deixa de valer.`;
  if (!(await DX.confirmar(texto, { titulo: 'Novo convite', botao: 'Gerar link' }))) return;
  const r = await comPortal(() => DX.api('/api/perfis/portal/convite', { usuarioId: u.id }));
  await DX.recarregar();
  mostrarLink({ ...r, nome: u.nome, email: u.email, paraEmail: u.paraEmail, empresa: u.empresa }, `Novo convite · ${u.nome}`);
});
DX.acao('perfis.portal.usuario', async ({ id, op }) => {
  const u = achar(dados.usuarios, id);
  if (!u || (op !== 'bloquear' && op !== 'reativar')) return;
  const bloquear = op === 'bloquear';
  const texto = bloquear ? `Bloquear o acesso de ${u.nome} (${u.empresa}) ao Portal? A pessoa sai na hora e não entra até ser reativada. O que ela já fez continua registrado.`
    : `Reativar o acesso de ${u.nome} ao Portal? ${u.comSenha ? 'A pessoa volta a entrar com a senha que tinha.' : 'Ela ainda não criou a senha: depois de reativar, gere um novo convite.'}`;
  if (!(await DX.confirmar(texto, { perigo: bloquear, titulo: bloquear ? 'Bloquear no Portal' : 'Reativar no Portal', botao: bloquear ? 'Bloquear' : 'Reativar' }))) return;
  await comPortal(() => DX.api('/api/perfis/portal/usuario', { usuarioId: u.id, acao: op }));
  DX.aviso(bloquear ? `${u.nome} não entra mais no Portal.` : `${u.nome} voltou a ter acesso ao Portal.`);
  await DX.recarregar();
});
DX.acao('perfis.portal.empresa', async ({ id, op }) => {
  const e = achar(dados.empresas, id);
  if (!e || (op !== 'suspender' && op !== 'reativar')) return;
  const suspender = op === 'suspender';
  const texto = suspender ? `Suspender o acesso de ${e.nome} ao Portal? Os ${fmt.plural(e.usuarios, 'usuário')} da empresa saem na hora e ninguém dela entra até a reativação. Nada é apagado.`
    : `Reativar o acesso de ${e.nome} ao Portal? Os usuários ativos da empresa voltam a entrar.`;
  if (!(await DX.confirmar(texto, { perigo: suspender, titulo: suspender ? 'Suspender empresa' : 'Reativar empresa', botao: suspender ? 'Suspender' : 'Reativar' }))) return;
  await comPortal(() => DX.api('/api/perfis/portal/empresa', { empresaId: e.id, acao: op }));
  DX.aviso(suspender ? `${e.nome}: acesso ao Portal suspenso.` : `${e.nome}: acesso ao Portal reativado.`);
  await DX.recarregar();
});
DX.acao('perfis.portal.dois-passos-empresa', async ({ id, op }) => {
  const e = achar(dados.empresas, id);
  if (!e || (op !== 'exigir' && op !== 'dispensar')) return;
  const exigir = op === 'exigir';
  const texto = exigir ? `Exigir a confirmação em dois passos de todos de ${e.nome} no Portal? Quem ainda não usa vai ser levado a ativar (com um app autenticador no celular) logo depois de entrar, antes de usar o Portal.`
    : `Deixar a confirmação em dois passos opcional para ${e.nome}? Quem já ativou continua usando; quem não ativou entra só com a senha.`;
  if (!(await DX.confirmar(texto, { titulo: exigir ? 'Exigir dois passos' : 'Dois passos opcionais', botao: exigir ? 'Exigir' : 'Deixar opcional' }))) return;
  await comPortal(() => DX.api('/api/perfis/portal/dois-passos-empresa', { empresaId: e.id, exigir }));
  DX.aviso(exigir ? `${e.nome}: dois passos exigidos no Portal.` : `${e.nome}: dois passos opcionais no Portal.`);
  await DX.recarregar();
});
DX.acao('perfis.portal.dois-passos-usuario', async ({ id }) => {
  const u = achar(dados.usuarios, id);
  if (!u) return;
  const exige = !!(achar(dados.empresas, u.empresaId) || {}).exigeDoisPassos;
  if (!(await DX.confirmar(`Tirar a confirmação em dois passos de ${u.nome} (${u.empresa})? Use quando a pessoa perdeu ou trocou de celular. As sessões dela no Portal caem; ${exige ? 'como a empresa exige, ela ativa de novo no próximo acesso.' : 'ela volta a entrar só com a senha.'}`, { perigo: true, titulo: 'Tirar dois passos', botao: 'Tirar' }))) return;
  await comPortal(() => DX.api('/api/perfis/portal/dois-passos-usuario', { usuarioId: u.id }));
  DX.aviso(`${u.nome}: confirmação em dois passos desativada.`);
  await DX.recarregar();
});
// Corrigir o nome ou o e-mail de entrada (o e-mail novo derruba as sessões abertas no Portal; a senha continua a mesma).
DX.acao('perfis.portal.editar', ({ id }) => {
  const u = achar(dados.usuarios, id);
  if (!u) return;
  DX.modal(`Editar · ${u.nome}`, H`<form data-f="perfis.portal.editar" class="dx-pilha">
    <input type="hidden" name="usuarioId" value="${u.id}">
    ${ui.campos([
      { rotulo: 'Nome completo', nome: 'nome', obrigatorio: true, min: 3, max: 120, valor: u.nome },
      { rotulo: 'E-mail', nome: 'email', tipo: 'email', obrigatorio: true, max: 254, valor: u.email, ajuda: 'É o login no Portal. Trocar derruba as sessões abertas; a senha continua a mesma.' },
    ])}
    ${ui.fila([ui.botao({ rotulo: 'Salvar', tipo: 'primario', enviar: true })])}
  </form>`, { largura: 'media' });
});
DX.form('perfis.portal.editar', async (c, form) => {
  const u = achar(dados.usuarios, c.usuarioId);
  if (!u) return;
  const nome = String(c.nome || '').trim().replace(/\s+/g, ' '), email = String(c.email || '').trim().toLowerCase();
  if (nome.split(' ').length < 2) return DX.erroCampo(form, 'nome', 'Informe nome e sobrenome.');
  const feito = [];
  let linkCancelado = false;
  try {
    if (nome !== u.nome && (await comPortal(() => DX.api('/api/perfis/portal/nome', { usuarioId: u.id, nome }))).mudou) feito.push('nome');
  } catch (e) {
    if (e.status === 400 && /^Nome/.test(e.message)) return DX.erroCampo(form, 'nome', e.message);
    throw e;
  }
  try {
    const r = email !== u.email ? await comPortal(() => DX.api('/api/perfis/portal/email', { usuarioId: u.id, email })) : {};
    if (r.mudou) feito.push('e-mail');
    linkCancelado = r.linkCancelado === true;
  } catch (e) {
    if ((e.status === 400 && /^E-mail/.test(e.message)) || (e.status === 409 && /e-mail/i.test(e.message))) {
      if (feito.length) await DX.recarregar();
      return DX.erroCampo(form, 'email', e.message);
    }
    throw e;
  }
  DX.fecharModal();
  if (linkCancelado) DX.aviso('O link de senha enviado antes não vale mais. Gere um novo convite.');
  DX.aviso(feito.length ? `${u.nome}: ${feito.join(' e ')} ${feito.length > 1 ? 'atualizados' : 'atualizado'} no Portal.` : 'Nada mudou.');
  await DX.recarregar();
});

/* ───────────── A tela ───────────── */

const TELAS = { permissoes: telaPermissoes, colaboradores: telaColaboradores, termos: telaTermos, parametros: telaParametros, auditoria: telaAuditoria, estrutura: telaEstrutura, consultas: telaConsultas, conexoes: telaConexoes, portal: telaPortal };

DX.tela('perfis', {
  titulo: 'Perfis e permissões', menu: 'perfis',
  abrir: async ({ args, q }) => {
    const abas = abasVisiveis();
    const editando = ['perfil', 'pessoa'].includes(args[0]) && args[1] ? args[0] : '';
    const aba = editando ? (editando === 'pessoa' ? 'colaboradores' : 'permissoes') : abas.some((a) => a.id === args[0]) ? args[0] : 'permissoes';
    let selos = {};
    const moldura = (corpo) => ui.pilha([
      ui.cabecalho(CABECALHOS[aba]),
      ui.abas(abas.map((a) => ({ id: a.id, rotulo: a.rotulo, selo: selos[a.id], href: DX.rota('perfis', a.id === 'permissoes' ? '' : a.id) })), aba, null, { rotulo: 'Seções de Perfis e permissões' }),
      corpo,
    ]);
    let d;
    if (editando === 'pessoa') return moldura(telaEditorPessoa(await DX.api(DX.url('/api/perfis/acesso-pessoa', { id: args[1] }))));
    if (aba === 'portal') {
      const pMateriais = lerMateriais();
      pMateriais.catch(() => {});        // a recusa é tratada no await de baixo
      try { d = await comPortal(() => DX.api('/api/perfis/portal'), { avisar: false }); } catch (e) {
        if (typeof e.status !== 'number') throw e;
        if (e.status === 503 && /não configurada/.test(e.message)) return moldura([...telaPortalSemConfig(), cartaoMateriais(await pMateriais)]);
        return moldura([ui.erro(e.message, { titulo: acordando(e) ? 'O Portal está acordando' : 'O Portal não respondeu' }), cartaoMateriais(await pMateriais)]);
      }
      dados = d;
      if (d.resumo && d.resumo.pedidosSenha) selos = { portal: d.resumo.pedidosSenha };   // pedidos de nova senha em aberto
      return moldura([...telaPortal(d), cartaoComunicados(await lerComunicados(), d), cartaoMateriais(await pMateriais)]);
    }
    try {
      d = await DX.api(DX.url('/api/perfis/painel', aba === 'auditoria' ? { aba, ...filtrosDe(q), pagina: q.pagina } : { aba }));
    } catch (e) {
      // filtro escrito à mão no endereço: a aba continua de pé, com o caminho de volta
      if (aba !== 'auditoria' || e.status !== 400) throw e;
      return moldura([ui.erro(e.message, { titulo: 'Filtro inválido', tentar: false }), ui.fila([ui.botao({ rotulo: 'Limpar filtros', href: DX.rota('perfis', 'auditoria') })])]);
    }
    dados = d;
    if (editando) return moldura(telaEditorPerfil(d, args[1], q.de));
    return moldura(TELAS[aba](d));
  },
});
})();
