/*
 * CRM DEXSATA — módulo "cadastro": #cadastro (Cadastro manual de cliente, página 16 do layout).
 * Aceita #cadastro?tese=Trabalhista (o funil abre o cadastro já na tese). Só fala com /api/cadastro/….
 * Um formulário só: a tese escolhida mostra os campos dela (cliente, lead trabalhista, defesa de empresa) e o quadro
 * "Depois do cadastro" diz para onde o caso vai de verdade. O CPF ou CNPJ é consultado enquanto se digita (pasta única).
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui, fmt = DX.fmt;

DX.css(`
.cadastro-form [hidden] { display: none !important; }
.cadastro-mais { padding: 10px 12px; border: 1px dashed var(--borda); border-radius: 8px; }
.cadastro-mais > summary { width: fit-content; color: var(--az); font-size: 13px; font-weight: 600; cursor: pointer; }
.cadastro-mais > summary:focus-visible { outline: 2px solid var(--az); outline-offset: 2px; border-radius: 4px; }
.cadastro-mais[open] > summary { margin-bottom: 12px; }
.cadastro-anuencia .dx-caixa { padding: 12px 16px; }
.cadastro-anuencia .dx-caixa > span { line-height: 1.45; }
.cadastro-depois p { margin: 0 0 10px; font-size: 13.5px; line-height: 1.45; }
.cadastro-depois .cadastro-passo { margin-inline: -8px; padding: 6px 8px; border-radius: 8px; }
.cadastro-depois .cadastro-passo.atual { background: var(--az2); }
.cadastro-depois .cadastro-rodape { margin: 4px 0 0; color: var(--mt); font-size: 12.5px; }
.cadastro-achado { display: grid; gap: 8px; }
.cadastro-achado .dx-lista { padding: 2px 12px; border: 1px solid var(--ln); border-radius: 8px; }
.cadastro-achado .dx-lista a { font-weight: 600; }
@container tela (max-width: 760px) {
  .cadastro-teses .dx-escolha { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
`);

let painel = null;                                 // o que /api/cadastro/painel devolveu
let consulta = { estado: 'vazio' };                // o que se sabe do CPF ou CNPJ digitado
let tocouResponsavel = false;                      // a pessoa escolheu o responsável: trocar de tese não muda mais
let vezDaConsulta = 0, esperaDaConsulta = null, vezDoPrazo = 0;

const PERFIL = { diretor: 'diretoria', coord_tecnico: 'coordenação técnica', coord_adm: 'coordenação administrativa', comercial: 'comercial', advogado: 'advocacia' };
const BOTAO = {
  trabalhista: 'Cadastrar e iniciar esteira trabalhista', defesa: 'Cadastrar defesa e enviar à parceira',
  precificacao: 'Cadastrar e enviar para precificação', distribuicao: 'Cadastrar e enviar para distribuição',
};
const INDICACAO = { revisional: 'Revisional ou exibição', exibicao: 'Revisional ou exibição', busca: 'Busca e apreensão', outra: 'Outra tese' };
const MAX_CASOS = 5;
const semAcento = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const digitos = (s) => String(s == null ? '' : s).replace(/\D/g, '');
const formulario = () => document.getElementById('cadastro-form');

/* ───────────── estado do formulário ───────────── */

const teseDe = (id) => painel.teses.find((t) => t.id === id) || painel.teses[0];
const origemDe = (id) => painel.origens.find((o) => o.id === id) || painel.origens[0];
const parceiraDe = (id) => painel.parceiras.find((p) => String(p.id) === String(id)) || null;
function estadoDe(form) {
  const v = DX.valores(form);
  return { tese: v.tese || 'trabalhista', teseRevisional: v.teseRevisional || '', parceiraId: v.parceiraId || '', origem: v.origem || '' };
}
const teseNome = (st) => (st.tese === 'revisional' ? st.teseRevisional : teseDe(st.tese).tese);
const doCliente = (st) => st.tese !== 'defesa';
const daIndicacao = (st) => st.tese !== 'defesa' && st.tese !== 'trabalhista';
function destino(st) {
  if (st.tese === 'trabalhista' || st.tese === 'defesa') return st.tese;
  return st.parceiraId && painel.comOrcamento.includes(teseNome(st)) ? 'precificacao' : 'distribuicao';
}
// #cadastro?tese=… aceita o nome da tese como aparece no funil ("Trabalhista", "Revisão de veículos") ou o id da tela.
function teseDaRota(q) {
  const v = semAcento(q && q.tese);
  if (!v) return null;
  const t = painel.teses.find((x) => x.permitida && (x.id === v || semAcento(x.rotulo) === v || (x.tese && semAcento(x.tese) === v)));
  if (t) return { tese: t.id, teseRevisional: '' };
  const r = painel.revisionais.find((n) => semAcento(n) === v);
  return r && teseDe('revisional').permitida ? { tese: 'revisional', teseRevisional: r } : null;
}
// Quem já vem escolhido: no trabalhista, o comercial (a própria pessoa, se for do comercial); nas outras teses, a coordenação técnica.
function responsavelPadrao(tese) {
  const l = painel.responsaveis, eu = l.find((r) => r.id === String(DX.eu.id));
  const do_ = (perfil) => l.find((r) => r.perfil === perfil);
  const r = tese === 'trabalhista' ? (eu && eu.perfil === 'comercial' ? eu : do_('comercial')) : do_('coord_tecnico');
  return (r || eu || l[0] || { id: '' }).id;
}

/* ───────────── partes que mudam com a tese ───────────── */

function textoAnuencia(st) {
  const o = origemDe(st.origem), dia = fmt.data(painel.hoje);
  if (st.tese === 'defesa') return H`<b>Pedido da empresa registrado.</b> A empresa parceira pediu a defesa ${o.como} em ${dia}; o AR e a cópia da ação estão com o escritório.`;
  return H`<b>Anuência do cliente registrada.</b> O cliente pediu o atendimento ${o.como} em ${dia}. Termo de consentimento (LGPD) assinado.`;
}
function botoes(st) {
  return ui.fila([
    ui.botao({ rotulo: 'Cancelar', acao: 'cadastro.cancelar' }),
    ui.botao({ rotulo: BOTAO[destino(st)], tipo: 'primario', enviar: true, id: 'cadastro-enviar' }),
  ], { fim: true });
}
function depois(st) {
  // A parceira escolhida numa tese de indicação fica no campo escondido quando se troca de tese: só vale para as de indicação.
  const parceira = daIndicacao(st) ? parceiraDe(st.parceiraId) : null, d = destino(st);
  const indicacao = !parceira
    ? 'com a anuência já registrada, vai para “Aguardando distribuição” e segue para contrato e documentos, sem parceira.'
    : d === 'precificacao'
      ? `vai para “Aguardando precificação”: o coordenador técnico faz o orçamento e a ${parceira.nome} aprova no Portal.`
      : `vai para “Aguardando distribuição” e segue para contrato e documentos; a ${parceira.nome} acompanha no Portal.`;
  const passos = [
    { id: 'trabalhista', rotulo: 'Trabalhista', texto: 'entra no funil em “Novo lead” e segue para qualificação, contrato, reunião e documentos.' },
    { id: 'indicacao', rotulo: INDICACAO[st.tese] || INDICACAO.revisional, texto: indicacao },
    { id: 'defesa', rotulo: 'Defesa de empresa', texto: `nasce urgente em “Captado · novo”, com prazo de ${painel.diasDefesa} dias úteis contado do AR; a parceira decide no Portal e segue para orçamento do coordenador técnico.` },
  ];
  const atual = st.tese === 'trabalhista' || st.tese === 'defesa' ? st.tese : 'indicacao';
  const vistos = painel.soTrabalhista ? passos.filter((p) => p.id === 'trabalhista') : passos;
  return H`<div class="cadastro-depois">${vistos.map((p) => H`<p class="${p.id === atual ? 'cadastro-passo atual' : 'cadastro-passo'}"><b>${p.rotulo}:</b> ${p.texto}</p>`)}
    <p class="cadastro-rodape">${st.tese === 'defesa'
    ? 'A defesa fica com a empresa parceira que pediu: não cria cadastro de pessoa.'
    : 'Se o CPF já existir, o caso é vinculado à mesma pasta e o histórico fica único.'}</p></div>`;
}
function notaDaConsulta(st) {
  const c = consulta;
  if (c.estado === 'vazio') return ui.nota('Digite o CPF ou CNPJ: o CRM procura o cliente para manter a pasta única.', 'cinza');
  if (c.estado === 'invalido') return ui.nota(c.mensagem, 'vermelho');
  if (c.estado === 'erro') return ui.nota('Não deu para consultar o cadastro agora. Ao cadastrar, o CRM confere de novo e não duplica o cliente.', 'laranja');
  const r = c.r;
  if (!r.contato) return ui.nota(`${r.tipo} não encontrado: será criada uma pasta nova.`, 'verde');
  const tese = teseNome(st), iguais = tese ? r.casos.filter((x) => x.ativo && x.tese === tese) : [];
  const completa = [!r.contato.temWhatsapp && 'o WhatsApp', !r.contato.temEmail && 'o e-mail'].filter(Boolean);
  // O cadastro só completa o que falta: o número ou o e-mail digitados não trocam os que o contato já tem.
  const mantem = [r.contato.temWhatsapp && 'o WhatsApp', r.contato.temEmail && 'o e-mail'].filter(Boolean);
  const fica = mantem.length ? `; ${mantem.join(' e ')} do cadastro ${mantem.length > 1 ? 'ficam como estão' : 'fica como está'}` : '';
  const casos = r.casos.slice(0, MAX_CASOS).map((x) => ({
    rotulo: H`<a href="${DX.rota(x.rota, x.id)}">${x.numero}</a> · ${x.tese}`, sub: x.processo ? `${x.etapa} · ${x.processo}` : x.etapa,
    chip: x.ativo ? 'Ativo' : 'Encerrado', chipTom: x.ativo ? (iguais.includes(x) ? 'laranja' : 'azul') : 'cinza',
  }));
  const mais = r.casos.length - casos.length;
  return H`<div class="cadastro-achado">
    ${ui.nota(H`<b>${r.tipo} já cadastrado: ${r.contato.nome}.</b> O caso novo entra na mesma pasta${completa.length ? ` e completa ${completa.join(' e ')}` : ''}, sem duplicar o cliente${fica}.`, 'azul')}
    ${iguais.length ? ui.nota(`Já existe caso ativo de ${tese} (${iguais.map((x) => x.numero).join(', ')}). Antes de cadastrar outro, o CRM pede confirmação.`, 'laranja') : ''}
    ${casos.length ? ui.lista(casos.concat(mais > 0 ? [{ rotulo: `e mais ${fmt.plural(mais, 'caso')} na pasta` }] : [])) : ''}
  </div>`;
}
// A defesa segue pelo Portal (a parceira decide e aprova o orçamento lá): quem cadastra vê antes se ela consegue entrar.
function notaDaParceira(id) {
  const e = id ? painel.parceiras.find((x) => String(x.id) === String(id)) : null;
  if (!e) return '';
  if (e.situacao === 'Ativa') return ui.nota('Portal do Parceiro: ativo.', 'cinza');
  const como = e.situacao ? `O acesso da ${e.nome} ao Portal está com a situação “${e.situacao}”` : `A ${e.nome} ainda não tem acesso ao Portal`;
  return ui.nota(`${como}: ela não vai conseguir decidir sobre a defesa nem aprovar o orçamento por lá. Você pode cadastrar, mas avise a parceira por outro meio e peça à diretoria para liberar o acesso.`, 'laranja');
}
function notaDoPrazo(p) {
  if (!p) return ui.nota(`Informe o recebimento do AR: o prazo de defesa é contado dele (${painel.diasDefesa} dias úteis).`, 'cinza');
  if (p.futuro) return ui.nota('O AR não pode ter sido recebido depois de hoje: confira a data.', 'vermelho');
  const quando = fmt.data(p.prazo), conta = `AR + ${p.diasUteis} dias úteis${p.recesso ? ', sem contar o recesso de 20/12 a 20/01' : ''}`;
  if (p.vencido) return ui.nota(H`<b>Prazo de defesa vencido em ${quando}</b> (${conta}). Cadastre e avise o coordenador técnico já.`, 'vermelho');
  const falta = p.faltam <= 0 ? 'vence hoje' : p.faltam === 1 ? 'falta 1 dia útil' : `faltam ${p.faltam} dias úteis`;
  return ui.nota(H`<b>Prazo de defesa: ${quando}</b> (${conta}) · ${falta}.`, p.faltam <= 3 ? 'laranja' : 'azul');
}

// Mostra e esconde os blocos e refaz o que depende da tese, da parceira e da origem.
function atualizar(form) {
  const st = estadoDe(form);
  const blocos = {
    'cadastro-revisional': st.tese === 'revisional', 'cadastro-parceira': daIndicacao(st), 'cadastro-cliente': doCliente(st),
    'cadastro-lead': st.tese === 'trabalhista', 'cadastro-defesa': st.tese === 'defesa', 'cadastro-consulta': doCliente(st),
  };
  for (const [id, ver] of Object.entries(blocos)) { const el = document.getElementById(id); if (el) el.hidden = !ver; }
  if (!tocouResponsavel && form.elements.responsavelId) form.elements.responsavelId.value = responsavelPadrao(st.tese);
  DX.montar('#cadastro-anuencia-t', textoAnuencia(st));
  DX.montar('#cadastro-botoes', botoes(st));
  DX.montar('#cadastro-depois-corpo', depois(st));
  if (doCliente(st)) DX.montar('#cadastro-consulta', notaDaConsulta(st));
}

/* ───────────── a tela ───────────── */

function tela(q) {
  const p = painel, daRota = teseDaRota(q) || { tese: 'trabalhista', teseRevisional: '' };
  const st = { tese: daRota.tese, teseRevisional: daRota.teseRevisional, parceiraId: '', origem: p.origens[0].id };
  const esconder = (ver) => DX.attrs({ hidden: !ver });
  const parceiras = p.parceiras.map((e) => ({ valor: e.id, rotulo: e.nome }));

  const cliente = H`<div id="cadastro-cliente" class="dx-pilha"${esconder(doCliente(st))}>
    ${ui.campos([
      { rotulo: 'Nome completo', nome: 'nome', obrigatorio: true, min: 3, max: 120, atributos: { autocomplete: 'off' } },
      { rotulo: 'CPF ou CNPJ', nome: 'doc', obrigatorio: true, max: 18, dica: '000.000.000-00', atributos: { inputmode: 'numeric' } },
      { rotulo: 'WhatsApp', nome: 'whatsapp', tipo: 'tel', obrigatorio: true, max: 20, dica: '(51) 99999-9999' },
      { rotulo: 'E-mail', nome: 'email', tipo: 'email', max: 120, dica: 'opcional' },
    ], { colunas: 2 })}
  </div>`;
  const lead = H`<details id="cadastro-lead" class="cadastro-mais"${esconder(st.tese === 'trabalhista')}>
    <summary>Dados do lead (opcional): pedidos, reclamada, vínculo, período e campanha</summary>
    <div class="dx-pilha">
      ${ui.campo({ rotulo: 'Tipos de pedido', nome: 'pedidos', tipo: 'varios', opcoes: p.pedidos })}
      ${ui.campos([
        { rotulo: 'Reclamada', nome: 'reclamada', max: 200, dica: 'Empresa contra quem é a reclamação' },
        { rotulo: 'Vínculo e cargo', nome: 'vinculo', max: 200, dica: 'Ex.: vendedor, sem registro' },
        { rotulo: 'Período trabalhado', nome: 'periodo', max: 100, dica: 'Ex.: 03/2023 a 05/2025' },
        { rotulo: 'Campanha', nome: 'campanha', max: 120, dica: 'Anúncio ou campanha de origem' },
      ], { colunas: 2 })}
    </div>
  </details>`;
  const defesa = H`<div id="cadastro-defesa" class="dx-pilha"${esconder(st.tese === 'defesa')}>
    ${p.parceiras.length ? '' : ui.nota('Nenhuma empresa parceira cadastrada no Bitrix24: a defesa precisa da empresa que pediu. Cadastre a parceira no Bitrix24 e volte aqui.', 'laranja')}
    ${ui.campos([
      { rotulo: 'Empresa parceira', nome: 'empresaId', tipo: 'selecao', obrigatorio: true, opcoes: parceiras, vazio: 'Escolha a empresa…' },
      { rotulo: 'Contra quem', nome: 'contra', tipo: 'escolha', obrigatorio: true, opcoes: p.contra },
      { rotulo: 'Número do processo (CNJ)', nome: 'processo', obrigatorio: true, max: 30, dica: '0000000-00.0000.0.00.0000', atributos: { inputmode: 'numeric' } },
      { rotulo: 'Tribunal e vara', nome: 'tribunal', obrigatorio: true, min: 3, max: 200, dica: 'Ex.: TJRS · 2ª Vara Cível de Canoas' },
      { rotulo: 'Autor da ação', nome: 'autor', obrigatorio: true, min: 3, max: 200 },
      { rotulo: 'Tipo de ação', nome: 'tipoAcao', obrigatorio: true, min: 3, max: 200, dica: 'Ex.: ação de cobrança' },
      { rotulo: 'Recebimento do AR', nome: 'arEm', tipo: 'data', obrigatorio: true, max: p.hoje },
      { rotulo: 'Audiência (se houver)', nome: 'audienciaEm', tipo: 'datahora', ajuda: 'Em branco: sem audiência marcada.' },
    ], { colunas: 2 })}
    <div id="cadastro-situacao-portal" aria-live="polite"></div>
    <div id="cadastro-prazo" aria-live="polite">${notaDoPrazo(null)}</div>
  </div>`;

  const form = H`<form data-f="cadastro.criar" id="cadastro-form" class="dx-pilha cadastro-form">
    <div class="cadastro-teses">${ui.campo({
      rotulo: 'Tese', nome: 'tese', tipo: 'escolha', colunas: 3, obrigatorio: true, valor: st.tese,
      opcoes: p.teses.map((t) => ({ valor: t.id, rotulo: t.rotulo, desabilitado: !t.permitida })),
    })}</div>
    ${p.soTrabalhista ? ui.nota('O seu perfil cadastra só a tese trabalhista. As outras teses ficam com a coordenação.', 'cinza') : ''}
    <div id="cadastro-revisional"${esconder(st.tese === 'revisional')}>${ui.campos([
      { rotulo: 'Tese revisional', nome: 'teseRevisional', tipo: 'selecao', obrigatorio: true, opcoes: p.revisionais, valor: st.teseRevisional },
      { rotulo: 'Procedimento', nome: 'procedimento', tipo: 'selecao', obrigatorio: true, opcoes: p.procedimentos, valor: p.procedimentoDaTese[st.teseRevisional] || '' },
    ], { colunas: 2 })}</div>
    ${ui.campos([
      { rotulo: 'Origem', nome: 'origem', tipo: 'selecao', obrigatorio: true, vazio: false, valor: st.origem, opcoes: p.origens.map((o) => o.id) },
      { rotulo: 'Responsável', nome: 'responsavelId', tipo: 'selecao', obrigatorio: true, valor: responsavelPadrao(st.tese),
        opcoes: p.responsaveis.map((r) => ({ valor: r.id, rotulo: `${r.nome} · ${PERFIL[r.perfil] || r.perfil}` })) },
      H`<div id="cadastro-parceira"${esconder(daIndicacao(st))}>${ui.campo({
        rotulo: 'Parceira que indicou', nome: 'parceiraId', tipo: 'selecao', valor: '',
        opcoes: [{ valor: '', rotulo: 'Nenhuma · atendimento direto' }].concat(parceiras),
        ajuda: 'Com parceira, o Portal mostra o caso a ela; a tese com orçamento vai antes para a precificação.',
      })}</div>`,
    ], { colunas: 2 })}
    ${p.responsaveis.length ? '' : ui.nota('Nenhum colaborador ativo pode ser responsável: cadastre a equipe em Perfis e permissões.', 'laranja')}
    ${cliente}
    ${defesa}
    ${ui.campo({ rotulo: 'Resumo do caso', nome: 'resumo', tipo: 'area', obrigatorio: true, min: 10, max: 2000, linhas: 3, dica: 'O que aconteceu e o que o cliente procura' })}
    <div id="cadastro-consulta" aria-live="polite"${esconder(doCliente(st))}>${notaDaConsulta(st)}</div>
    ${lead}
    <div class="cadastro-anuencia">${ui.campo({ nome: 'anuencia', tipo: 'caixa', obrigatorio: true, rotulo: H`<span id="cadastro-anuencia-t">${textoAnuencia(st)}</span>` })}</div>
    <div id="cadastro-botoes">${botoes(st)}</div>
  </form>`;

  return H`
    ${ui.cabecalho({
      sobre: p.soTrabalhista ? 'CRM interno · tese trabalhista' : 'CRM interno · qualquer tese', titulo: 'Cadastro manual de cliente',
      sub: 'Para clientes que chegam por atendimento direto ou fora das entradas automáticas',
    })}
    ${ui.duas(
      [ui.cartao({ corpo: form, id: 'cadastro-cartao' })],
      [ui.cartao({ titulo: 'Depois do cadastro', id: 'cadastro-depois', corpo: H`<div id="cadastro-depois-corpo">${depois(st)}</div>` })],
    )}`;
}

DX.tela('cadastro', {
  titulo: 'Cadastro manual',
  menu: 'cadastro',
  abrir: async ({ q }) => {
    painel = await DX.api('/api/cadastro/painel');
    consulta = { estado: 'vazio' };
    tocouResponsavel = false;
    clearTimeout(esperaDaConsulta);
    vezDaConsulta++; vezDoPrazo++;
    return tela(q);
  },
});

/* ───────────── consulta do documento e prazo da defesa ───────────── */

function aoDigitarDoc(form, el) {
  clearTimeout(esperaDaConsulta);
  const d = digitos(el.value), vez = ++vezDaConsulta;
  if (d.length !== 11 && d.length !== 14) {
    consulta = d.length > 14 ? { estado: 'invalido', mensagem: 'CPF ou CNPJ: o CPF tem 11 números e o CNPJ, 14.' } : { estado: 'vazio' };
    atualizarConsulta(form);
    return;
  }
  esperaDaConsulta = setTimeout(async () => {
    let novo;
    try {
      const r = await DX.api(DX.url('/api/cadastro/consulta', { doc: d }));
      novo = { estado: 'pronto', r };
      const nome = form.elements.nome;
      if (r.contato && nome && !nome.value.trim()) nome.value = r.contato.nome;
    } catch (e) {
      novo = e.status === 400 ? { estado: 'invalido', mensagem: e.message } : { estado: 'erro' };
    }
    if (vez !== vezDaConsulta || !form.isConnected) return;       // chegou a resposta de um documento que já mudou
    consulta = novo;
    atualizarConsulta(form);
  }, 350);
}
function atualizarConsulta(form) {
  const st = estadoDe(form);
  if (doCliente(st)) DX.montar('#cadastro-consulta', notaDaConsulta(st));
}
async function mostrarPrazo(form) {
  const ar = form.elements.arEm.value, vez = ++vezDoPrazo;
  let h;
  if (!ar) h = notaDoPrazo(null);
  else {
    try { h = notaDoPrazo(await DX.api(DX.url('/api/cadastro/prazo', { ar }))); } catch (e) { h = ui.nota(e.message, 'vermelho'); }
  }
  if (vez === vezDoPrazo && form.isConnected) DX.montar('#cadastro-prazo', h);
}

document.addEventListener('input', (ev) => {
  const el = ev.target, form = el instanceof Element ? el.closest('#cadastro-form') : null;
  if (form && el.name === 'doc') aoDigitarDoc(form, el);
});
document.addEventListener('change', (ev) => {
  const el = ev.target, form = el instanceof Element ? el.closest('#cadastro-form') : null;
  if (!form || !painel) return;
  if (el.name === 'responsavelId') tocouResponsavel = true;
  else if (el.name === 'empresaId') DX.montar('#cadastro-situacao-portal', notaDaParceira(el.value));
  else if (el.name === 'tese' || el.name === 'parceiraId' || el.name === 'origem') atualizar(form);
  else if (el.name === 'teseRevisional') {
    const proc = painel.procedimentoDaTese[el.value];
    if (proc && form.elements.procedimento) form.elements.procedimento.value = proc;
    atualizar(form);
  } else if (el.name === 'arEm') mostrarPrazo(form);
  else if (el.name === 'doc') { const d = digitos(el.value); if (d.length === 11 || d.length === 14) el.value = fmt.doc(d); }
  else if (el.name === 'whatsapp') { const d = digitos(el.value); if (d.length >= 10 && d.length <= 13) { const f = fmt.telefone(d); if (f.startsWith('(')) el.value = f; } }
});

/* ───────────── envio ───────────── */

function corpoDoEnvio(c, st) {
  const base = { tese: st.tese, origem: c.origem, responsavelId: c.responsavelId, resumo: c.resumo, anuencia: c.anuencia === true };
  if (st.tese === 'defesa') {
    return Object.assign(base, { empresaId: c.empresaId, contra: c.contra, processo: c.processo, tribunal: c.tribunal, autor: c.autor, tipoAcao: c.tipoAcao, arEm: c.arEm, audienciaEm: c.audienciaEm });
  }
  Object.assign(base, { nome: c.nome, doc: c.doc, whatsapp: c.whatsapp, email: c.email });
  if (st.tese === 'trabalhista') return Object.assign(base, { pedidos: c.pedidos || [], reclamada: c.reclamada, vinculo: c.vinculo, periodo: c.periodo, campanha: c.campanha });
  Object.assign(base, { parceiraId: c.parceiraId });
  return st.tese === 'revisional' ? Object.assign(base, { teseRevisional: c.teseRevisional, procedimento: c.procedimento }) : base;
}
// O servidor confere tudo de novo; quando a recusa é de um campo, o erro aparece embaixo dele.
const CAMPO_DO_ERRO = [
  ['Tese revisional', 'teseRevisional'], ['Procedimento', 'procedimento'], ['Tese', 'tese'], ['Origem', 'origem'], ['Responsável', 'responsavelId'],
  ['Parceira que indicou', 'parceiraId'], ['Nome completo', 'nome'], ['CPF', 'doc'], ['CNPJ', 'doc'], ['WhatsApp', 'whatsapp'], ['E-mail', 'email'],
  ['Tipos de pedido', 'pedidos'], ['Reclamada', 'reclamada'], ['Vínculo e cargo', 'vinculo'], ['Período trabalhado', 'periodo'], ['Campanha', 'campanha'],
  ['Contra quem', 'contra'], ['Número do processo', 'processo'], ['Tribunal e vara', 'tribunal'], ['Autor da ação', 'autor'], ['Tipo de ação', 'tipoAcao'],
  ['Recebimento do AR', 'arEm'], ['Audiência', 'audienciaEm'], ['Empresa parceira', 'empresaId'], ['Resumo do caso', 'resumo'], ['Marque', 'anuencia'],
];
function erroNoCampo(form, e) {
  const msg = String((e && e.message) || ''), par = e && e.status === 400 && CAMPO_DO_ERRO.find(([prefixo]) => msg.startsWith(prefixo));
  const cx = par && Array.from(form.querySelectorAll('[data-campo]')).find((x) => x.dataset.campo === par[1]);
  if (!cx) return false;
  const detalhes = cx.closest('details');
  if (detalhes) detalhes.open = true;
  DX.erroCampo(form, par[1], msg);
  const el = cx.querySelector('input,select,textarea');
  if (el) el.focus();
  return true;
}
async function enviar(form, corpo) {
  let r;
  try { r = await DX.api('/api/cadastro/criar', corpo); } catch (e) {
    if (erroNoCampo(form, e)) return;
    throw e;
  }
  if (r.ok === false) {
    const sim = await DX.confirmar(r.confirmar, { titulo: 'Caso ativo da mesma tese', botao: 'Cadastrar mesmo assim' });
    if (sim) await enviar(form, Object.assign({}, corpo, { confirmado: true }));
    return;
  }
  (r.avisos || []).forEach((a) => DX.aviso(a, true));
  DX.aviso(`Cadastro feito: ${r.numero} · ${r.etapa}.`);
  DX.ir(DX.rota(r.rota, r.id));
}
DX.form('cadastro.criar', (c, form) => enviar(form, corpoDoEnvio(c, estadoDe(form))));

const ESCRITOS = ['nome', 'doc', 'whatsapp', 'email', 'resumo', 'reclamada', 'vinculo', 'periodo', 'campanha', 'processo', 'tribunal', 'autor', 'tipoAcao', 'arEm', 'audienciaEm'];
DX.acao('cadastro.cancelar', async () => {
  const form = formulario();
  const v = form ? DX.valores(form) : {};
  const algo = ESCRITOS.some((k) => typeof v[k] === 'string' && v[k]) || v.anuencia === true || (v.pedidos || []).length > 0;
  if (algo && !(await DX.confirmar('Descartar o que foi digitado? Nada foi gravado ainda.', { titulo: 'Cancelar o cadastro', botao: 'Descartar', cancelar: 'Continuar o cadastro', perigo: true }))) return;
  await DX.recarregar();
  DX.aviso('Cadastro cancelado: nada foi gravado.');
});
})();
