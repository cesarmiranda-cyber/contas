/*
 * CRM DEXSATA — módulo "funil": #funil (Funil trabalhista, página 17 do layout) e #followup (Agenda de follow-up, página 18).
 * Só fala com /api/funil/…. A assinatura eletrônica, o WhatsApp da IA Fernanda e a videochamada não estão ligados ao CRM:
 * os botões dessas coisas registram à mão o que foi feito fora e dizem o que falta para ficar automático.
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui, fmt = DX.fmt;

DX.css(`
.funil-quadro .dx-ficha.com-acoes > .dx-ficha-t { flex-basis: 100%; }
.funil-quadro .dx-ficha-a { gap: 4px 6px; }
/* o "desqualificar" fica no canto do cartão, para o próximo passo caber numa linha só */
.funil-quadro .dx-ficha.com-acoes { position: relative; }
.funil-quadro .dx-ficha.com-acoes .dx-ficha-n { padding-right: 22px; }
.funil-quadro .dx-ficha-a .dx-bt.so-icone { position: absolute; top: 5px; right: 5px; }
.funil-quadro .dx-ficha-a:not(:has(.dx-bt:not(.so-icone))) { display: contents; }
.funil-mais { margin: 0; padding: 6px 4px 2px; color: var(--mt); font-size: 12px; line-height: 1.4; text-align: center; }
.funil-desq { display: grid; margin: 0; padding: 0; list-style: none; }
.funil-desq-i { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; width: 100%; padding: 5px 0; border: 0; background: none; color: var(--nv); font: inherit; font-size: 14px; text-align: left; cursor: pointer; }
.funil-desq-i:hover span, .funil-desq-i:focus-visible span { text-decoration: underline; }
.funil-desq-i b { font-variant-numeric: tabular-nums; }
.funil-nota { margin: 10px 0 0; color: var(--mt); font-size: 12.5px; line-height: 1.45; }
.funil-feito { width: 17px; height: 17px; margin: 0; accent-color: var(--nv); cursor: pointer; }
.funil-oque { color: var(--nv); font-weight: 700; }
.funil-oque a { color: inherit; text-decoration: none; }
.funil-oque a:hover { text-decoration: underline; }
.funil-agenda td small { display: block; max-width: 46ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.funil-botoes { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
.funil-regras { display: grid; gap: 9px; margin: 0; padding: 0; list-style: none; }
.funil-regras li { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 2px 10px; }
.funil-regras p { margin: 0; color: var(--nv); font-size: 14px; line-height: 1.45; }
.funil-regras small { grid-column: 1 / -1; color: var(--mt); font-size: 12px; line-height: 1.4; }
.funil-docs { margin: 0; color: var(--nv); font-size: 14px; line-height: 1.5; }
.funil-esperando { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--ln2, #eef1f5); }
.funil-esperando h3 { margin: 0 0 6px; color: var(--nv); font-size: 13.5px; }
`);

const ETAPA_VAZIA = {
  'Novo lead': 'Os leads do tráfego pago e do cadastro manual entram aqui.',
  'Em qualificação': 'Leads em conversa para levantar vínculo, período e verbas.',
  'Contrato enviado': 'Contratos de honorários enviados, esperando a assinatura.',
  'Assinado · reunião': 'Contratos assinados, com a reunião de boas-vindas.',
  'Documentos pendentes': 'Leads juntando os documentos do checklist.',
  'Pasta com a advogada': 'Pastas completas na conferência da advogada.',
};
// cores da página 17, na ordem das fases
const TOM_DA_FASE = {
  'Pendente de distribuição': 'cinza', 'Distribuído': 'marinho', 'Audiência inicial': 'azul', 'Acordo': 'verde', 'Instrução': 'celeste',
  'Sentenciado': 'roxo', 'Recurso': 'laranja', 'Execução': 'terra', 'Arquivado': 'prata',
};
const PAPEL = { comercial: 'comercial', advogado: 'advocacia', coord_tecnico: 'coordenação', coord_adm: 'administrativo', diretor: 'diretoria', financeiro: 'financeiro' };
const ASSINATURA = 'Assinatura eletrônica';

let painel = null;      // última resposta de /api/funil/painel
let agenda = null;      // última resposta de /api/funil/followups

/* ───────────── textos curtos ───────────── */

const podeMexer = () => DX.pode('leads', 'editar');
// "Dra. Renata Moura" → "Dra. Renata"; "Lúcia Andrade" → "Lúcia"
function primeiroNome(nome) {
  const p = String(nome || '').trim().split(/\s+/).filter(Boolean);
  return /^dra?\.?$/i.test(p[0] || '') && p[1] ? `${p[0]} ${p[1]}` : p[0] || '';
}
const juntarE = (l) => (l.length < 2 ? l[0] || '' : `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}`);
const faltamTexto = (l) => (l.length === 1 ? `falta ${l[0]}` : `faltam ${juntarE(l)}`);
// "Meta Ads · Rescisão" → "Meta · Rescisão", como o layout escreve no cartão
const campanhaCurta = (c) => String(c || '').replace(/^(\S+) Ads\b/, '$1');
// "10:00" → "10h"; "09:10" → "9h10"
function horaCurta(v) {
  const h = fmt.hora(v);
  const m = /^(\d\d):(\d\d)$/.exec(h);
  return m ? `${Number(m[1])}h${m[2] === '00' ? '' : m[2]}` : '';
}
// "hoje 14h", "amanhã", "há 3 dias", "em 2 dias 10h"
function quando(v, { minuscula = true, horaLonga = false } = {}) {
  const r = fmt.relativo(v);
  if (r === '—') return '';
  const comHora = String(v || '').length > 10 ? (horaLonga ? fmt.hora(v) : horaCurta(v)) : '';
  const t = DX.juntarTexto([r, comHora], ' ');
  return minuscula ? t.charAt(0).toLowerCase() + t.slice(1) : t;
}
// follow-up que passou da hora não vira "há 3 dias 9h": diz que está atrasado
const quandoDoFollowup = (p) => (p.situacao === 'atrasado' ? 'atrasado' : quando(p.quando));
const horasDesde = (iso) => { const t = Date.parse(iso || ''); return Number.isNaN(t) ? 0 : (Date.now() - t) / 3600000; };
const primeiraLinha = (t) => String(t || '').split('\n')[0];
const somaDias = (dia, n) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const pendencias = (r) => ((r && r.avisos) || []).forEach((a) => DX.aviso(a, true));

/* ───────────── #funil · Funil trabalhista (página 17) ───────────── */

function indicadores(i) {
  const t = i.trafego, semGasto = t && !t.total;
  return ui.kpis([
    { rotulo: 'Leads no mês', valor: i.leadsMes,
      sub: t && t.porLead != null ? `${fmt.dinheiro(t.porLead)} por lead` : semGasto ? 'sem despesa de tráfego pago no mês' : `${i.leadsHoje} hoje` },
    // a IA Fernanda ainda não conversa com ninguém: o número é de quem passou da qualificação, feita pela equipe
    { rotulo: DX.conexao('whatsapp') ? 'Qualificados pela IA Fernanda' : 'Qualificados', valor: i.qualificados,
      sub: i.qualificadosPct == null ? 'nenhum lead no mês' : `${fmt.pct(i.qualificadosPct, 0)} dos leads` },
    { rotulo: 'Contratos assinados', valor: i.contratos, tom: 'verde',
      sub: t && t.porContrato != null ? `${fmt.dinheiro(t.porContrato)} por contrato` : 'no mês' },
    { rotulo: 'Follow-ups vencendo hoje', valor: i.followupsHoje, tom: i.followupsHoje ? 'laranja' : null, realce: !!i.followupsHoje, href: DX.rota('followup'),
      sub: i.followupsAtrasados ? `+ ${fmt.plural(i.followupsAtrasados, 'atrasado')}` : null, subTom: 'vermelho' },
    { rotulo: 'Pastas com a advogada', valor: i.pastas, sub: `protocolo em até ${i.diasProtocolo == null ? '[N]' : i.diasProtocolo} dias` },
  ]);
}

// A linha do meio do cartão: o que está acontecendo com o lead na etapa.
function situacao(k) {
  switch (k.etapa) {
    case 'Novo lead':
      if (k.conversa === 'aguarda_humano') return 'pediu para falar com humano';
      if (k.conversa === 'ativa') return 'IA Fernanda iniciou conversa';
      if (k.conversa === 'humano') return 'em conversa com a equipe';
      return k.proximo ? `${k.proximo.oque.toLowerCase()} ${quandoDoFollowup(k.proximo)}` : 'aguardando 1º contato';
    case 'Em qualificação':
      if (k.conversa === 'aguarda_humano') return 'pediu para falar com humano';
      return k.qualificacao.length ? faltamTexto(k.qualificacao) : 'qualificação completa';
    case 'Contrato enviado':
      if (!k.contratoEnviadoEm) return 'contrato enviado';
      return horasDesde(k.contratoEnviadoEm) >= 24 ? `sem assinatura ${fmt.ha(k.contratoEnviadoEm)}` : `enviado ${quando(k.contratoEnviadoEm, { horaLonga: true })}`;
    case 'Assinado · reunião':
      if (!k.reuniaoEm) return k.faltam.length ? 'reunião a marcar' : 'documentos completos';
      return `reunião ${quando(k.reuniaoEm)}${k.advogado ? ` com ${primeiroNome(k.advogado)}` : ''}`;
    case 'Documentos pendentes':
      return k.faltam.length ? faltamTexto(k.faltam) : 'documentos completos';
    case 'Pasta com a advogada':
      return DX.juntarTexto([k.aceiteEm ? `aceite ${fmt.data(k.aceiteEm)}` : 'conferência', k.limiteProtocolo ? `protocolo até ${fmt.data(k.limiteProtocolo)}` : ''], ' · ');
    default: return '';
  }
}

// O rodapé: de onde veio o lead e o próximo passo.
function rodape(k) {
  let fim = '';
  switch (k.etapa) {
    case 'Novo lead': case 'Em qualificação': fim = k.desde ? fmt.ha(k.desde) : ''; break;
    case 'Contrato enviado': fim = k.proximo ? `follow-up ${quandoDoFollowup(k.proximo)}` : ''; break;
    case 'Assinado · reunião': fim = k.comercial ? `comercial ${primeiroNome(k.comercial)}` : ''; break;
    case 'Documentos pendentes': {
      const cobrando = k.proximo && /^cobrar (os )?documentos/i.test(k.proximo.oque);
      fim = cobrando ? `${k.avisos}º aviso ${quandoDoFollowup(k.proximo)}` : k.avisos ? fmt.plural(k.avisos, 'aviso') : k.proximo ? `follow-up ${quandoDoFollowup(k.proximo)}` : '';
      break;
    }
    case 'Pasta com a advogada': fim = k.advogado ? primeiroNome(k.advogado) : 'sem advogada'; break;
    default: break;
  }
  return DX.juntarTexto([campanhaCurta(k.campanha) || k.origem, fim], ' · ');
}

// Os botões do cartão: só o que quem vê pode fazer na etapa (a lista vem do servidor).
function botoesDoCartao(k) {
  if (!podeMexer()) return [];
  const b = (rotulo, acao, extra) => ui.botao(Object.assign({ rotulo, acao: 'funil.mover', dados: { id: k.id, acao }, pequeno: true }, extra));
  const r = [];
  for (const a of k.acoes) {
    if (a === 'qualificar') r.push(b('Qualificar', a, { confirma: `Passar ${k.cliente} para "Em qualificação"?` }));
    else if (a === 'enviar-contrato') r.push(b('Enviar contrato', a));
    else if (a === 'contrato-assinado') r.push(b('Contrato assinado', a));
    else if (a === 'pedir-documentos') r.push(b('Pedir documentos', a, { confirma: `Pedir os documentos a ${k.cliente}? O lead vai para "Documentos pendentes" e a cobrança começa.` }));
    // a pasta só vai completa: com documento faltando, o botão não aparece (o cartão diz o que falta)
    else if (a === 'enviar-pasta' && !k.faltam.length) r.push(b('Enviar pasta', a, { tipo: 'primario' }));
  }
  // só o ícone, para caber na linha do próximo passo (o nome aparece ao passar o ponteiro e para o leitor de tela)
  if (k.acoes.includes('desqualificar')) r.push(ui.botao({ icone: 'fechar', titulo: `Desqualificar ${k.cliente}`, acao: 'funil.mover', dados: { id: k.id, acao: 'desqualificar' }, pequeno: true, tipo: 'texto' }));
  return r;
}

function cartaoDoLead(k) {
  const botoes = botoesDoCartao(k);
  return ui.ficha({
    titulo: k.cliente || k.numero, href: DX.rota('trabalhista', k.id), texto: situacao(k), rodape: rodape(k),
    tom: k.alerta || null, acoes: botoes.length ? botoes : null,
  });
}

function quadro(d) {
  return H`<div class="funil-quadro">${ui.quadro(d.colunas.map((c) => ({
    titulo: c.etapa, selo: c.total, vazio: ETAPA_VAZIA[c.etapa],
    cartoes: c.cartoes.map(cartaoDoLead).concat(c.foraDaLista ? [H`<p class="funil-mais">+ ${fmt.plural(c.foraDaLista, 'lead')} nesta etapa. Veja todos em <a href="${DX.rota('trabalhista')}">Pasta trabalhista</a>.</p>`] : []),
  })))}</div>`;
}

function cartaoDasFases(f) {
  const corpo = !f.total
    ? ui.vazio('Quando um lead vira processo (etapa "Protocolada · processo ativo"), ele aparece aqui pela fase em que está: distribuído, audiência inicial, instrução, sentença, recurso, execução.', { icone: 'grafico' })
    : H`${ui.barra(f.itens.map((i) => ({ rotulo: i.fase, valor: i.n, tom: TOM_DA_FASE[i.fase] })))}${f.semFase ? H`<p class="funil-nota">${fmt.plural(f.semFase, 'processo')} sem a fase registrada: atualize na pasta trabalhista.</p>` : ''}`;
  return ui.cartao({ titulo: `Fase dos processos trabalhistas · ${f.total}`, acoes: ui.botao({ rotulo: 'Abrir uma pasta', href: DX.rota('trabalhista'), tipo: 'texto', pequeno: true }), corpo });
}

function cartaoDosDesqualificados(q) {
  const corpo = !q.total
    ? ui.vazio('Nenhum lead desqualificado. Quando alguém desqualifica um lead, ele aparece aqui pelo motivo (prazo prescricional vencido, sem vínculo de emprego, sem resposta).', { icone: 'pessoas' })
    : H`<ul class="funil-desq">${q.motivos.map((m) => H`<li><button type="button" class="funil-desq-i" data-a="funil.desq" data-motivo="${m.motivo}" aria-label="${`${m.motivo}: ${fmt.plural(m.n, 'lead')}. Ver os leads`}"><span>${m.motivo}</span><b>${m.n}</b></button></li>`)}</ul>
      <p class="funil-nota">Clique no motivo para ver os leads. Desqualificação errada? A advogada do caso, a coordenação técnica ou a diretoria reabre o lead.</p>`;
  return ui.cartao({ titulo: `Desqualificados · ${q.total}`, corpo });
}

function telaFunil(d) {
  const cadastro = ['diretor', 'coord_tecnico', 'coord_adm', 'comercial'].includes(DX.eu.perfil)
    ? ui.botao({ rotulo: '+ Cadastro manual', href: DX.rota('cadastro', { tese: 'Trabalhista' }) }) : '';
  return H`${ui.cabecalho({
    sobre: 'Tese trabalhista · leads do tráfego pago do escritório', titulo: 'Funil trabalhista',
    acoes: H`${cadastro}${ui.botao({ rotulo: 'Modelo do contrato', acao: 'funil.modelo' })}${ui.botao({ rotulo: 'Agenda de follow-up', tipo: 'primario', href: DX.rota('followup') })}`,
  })}
  ${indicadores(d.indicadores)}
  ${d.cortado ? ui.nota(`Leitura parcial do funil: com mais de ${fmt.numero(d.corte)} casos em andamento ou encerrados, o quadro e os números contam os ${fmt.numero(d.corte)} mais recentes de cada grupo.`, 'cinza') : ''}
  ${quadro(d)}
  ${ui.duas([cartaoDasFases(d.fases)], [cartaoDosDesqualificados(d.desqualificados)])}`;
}

DX.tela('funil', {
  titulo: 'Funil trabalhista',
  abrir: async () => {
    painel = await DX.api('/api/funil/painel');
    return telaFunil(painel);
  },
});

const cartaoDe = (id) => {
  for (const c of (painel && painel.colunas) || []) { const k = c.cartoes.find((x) => String(x.id) === String(id)); if (k) return k; }
  return null;
};
const mover = async (id, acao, dados, extra) => {
  const r = await DX.api('/api/funil/transicao', Object.assign({ id: Number(id), acao, dados: dados || {} }, extra || {}));
  pendencias(r);
  return r;
};

DX.acao('funil.mover', async ({ id, acao }) => {
  const k = cartaoDe(id);
  if (!k) return;
  if (acao === 'enviar-contrato' || acao === 'contrato-assinado') return modalDoContrato(k, acao);
  if (acao === 'enviar-pasta') return enviarPasta({ id: k.id, cliente: k.cliente, advogadoId: k.advogadoId, advogados: painel.advogados });
  if (acao === 'desqualificar') return desqualificar(k);
  const r = await mover(k.id, acao);
  DX.aviso(`${k.cliente}: ${r.etapa}.`);
  await DX.recarregar();
});

// O dia de Brasília do envio: a assinatura não pode ser antes dele.
const diaDoEnvio = (iso) => new Date(Date.parse(iso) - 3 * 3600000).toISOString().slice(0, 10);
// Envio e assinatura do contrato: o CRM registra à mão o que aconteceu no serviço de assinatura.
function modalDoContrato(k, acao) {
  const assinou = acao === 'contrato-assinado';
  DX.modal(assinou ? 'Registrar contrato assinado' : 'Registrar envio do contrato', H`<form data-f="funil.contrato" class="dx-pilha">
    <input type="hidden" name="id" value="${k.id}"><input type="hidden" name="acao" value="${acao}">
    <p><b>${k.cliente}</b> · ${k.numero}${k.contratoEnviadoEm ? H`<br><span class="dx-mt dx-pq">Contrato enviado ${fmt.dataHora(k.contratoEnviadoEm)}</span>` : ''}</p>
    ${ui.naoConectado(ASSINATURA, assinou
      ? 'A assinatura ainda não chega sozinha ao CRM: confira no serviço de assinatura (ou no papel) que o cliente assinou e registre aqui.'
      : 'Gere o contrato em Word aqui, envie pelo serviço de assinatura ou pelo WhatsApp do escritório e registre o envio. A data fica no caso e conta para a cobrança de assinatura (24h e 72h).')}
    ${assinou ? '' : H`<div>${ui.botao({ rotulo: 'Gerar contrato em Word', icone: 'baixar', acao: 'funil.contrato-gerar', dados: { id: k.id } })}</div>`}
    ${ui.campo({ nome: assinou ? 'assinadoEm' : 'enviadoEm', rotulo: assinou ? 'Assinado em' : 'Enviado em', tipo: 'data', valor: DX.hoje(), max: DX.hoje(), min: assinou && k.contratoEnviadoEm ? diaDoEnvio(k.contratoEnviadoEm) : null, ajuda: 'Mude se foi em outro dia. Não pode ser data futura.' })}
    ${assinou ? ui.campo({ nome: 'reuniaoEm', rotulo: 'Reunião de boas-vindas (opcional)', tipo: 'datahora', ajuda: 'Dia e hora combinados com o cliente. Pode ficar para depois.' }) : ''}
    <div class="dx-modal-pe">${ui.botao({ rotulo: 'Cancelar', acao: 'funil.fechar' })}${ui.botao({ rotulo: assinou ? 'Registrar assinatura' : 'Registrar envio', tipo: 'primario', enviar: true })}</div>
  </form>`, { largura: 'media' });
}
DX.form('funil.contrato', async (c) => {
  const r = await mover(c.id, c.acao, Object.assign({}, c.enviadoEm ? { enviadoEm: c.enviadoEm } : {}, c.assinadoEm ? { assinadoEm: c.assinadoEm } : {}, c.reuniaoEm ? { reuniaoEm: c.reuniaoEm } : {}));
  DX.fecharModal();
  DX.aviso(c.acao === 'contrato-assinado' ? 'Assinatura registrada: o lead foi para "Assinado · reunião".' : `Envio registrado: o lead foi para "${r.etapa}".`);
  await DX.recarregar();
});
DX.acao('funil.fechar', () => DX.fecharModal());

// Contrato em Word: o texto é o do modelo do escritório; aqui só entram os dados que o Bitrix24 não tem.
DX.acao('funil.contrato-gerar', async ({ id }) => {
  const k = cartaoDe(id);
  if (!k) return;
  const campo = (nome, rotulo) => ({ nome, rotulo, tipo: 'texto', max: 200 });
  let r = null;
  await DX.perguntar('Gerar contrato em Word', [campo('nacionalidade', 'Nacionalidade'), campo('estado_civil', 'Estado civil'), campo('profissao', 'Profissão'), campo('rg', 'RG'), campo('endereco', 'Endereço completo')], {
    botao: 'Gerar', texto: `Nome, CPF, contato e dados da qualificação de ${k.cliente} saem do Bitrix24. Preencha o que tiver abaixo: vai só para o documento, e o que faltar fica com uma linha em branco.`,
    enviar: async (v) => { r = await DX.api('/api/funil/contrato-gerar', Object.assign({}, v, { id: k.id })); },
  });
  if (!r) return;
  await DX.baixar(DX.url('/api/funil/contrato', { id: k.id, arquivo: r.arquivo }));
  DX.aviso(r.faltam.length ? `Contrato gerado. Falta preencher: ${r.faltam.join(', ')}.` : 'Contrato gerado e guardado na pasta do caso.');
  if (r.estranhos.length) DX.aviso(`O modelo tem campos que o CRM não conhece: ${r.estranhos.join(', ')}.`, true);
});
DX.acao('funil.modelo', async () => {
  const m = await DX.api('/api/funil/contrato-modelo');
  DX.modal('Modelo do contrato de honorários', H`<div class="dx-pilha">
    <p>${m.modelo ? H`Em uso: <b>${m.modelo.nome}</b>, enviado em ${fmt.data(m.modelo.em)}.` : 'O escritório ainda não enviou o modelo.'}</p>
    <p>É um arquivo do Word (.docx) com o texto do escritório. Onde entra um dado do cliente, escreva o campo entre chaves, como {{cliente}} ou {{cpf}}. O exemplo traz todos os campos.</p>
    <div class="dx-modal-pe">${ui.botao({ rotulo: 'Baixar exemplo', icone: 'baixar', acao: 'funil.modelo-exemplo' })}${m.podeEnviar ? ui.botao({ rotulo: m.modelo ? 'Trocar modelo' : 'Enviar modelo', tipo: 'primario', acao: 'funil.modelo-enviar' }) : ''}</div>
  </div>`, { largura: 'media' });
});
DX.acao('funil.modelo-exemplo', () => DX.baixar('/api/funil/contrato-exemplo'));
DX.acao('funil.modelo-enviar', async () => {
  const arquivo = await DX.arquivo({ aceitar: '.docx', maxMB: 10 });
  if (!arquivo) return;
  const r = await DX.api('/api/funil/contrato-modelo', { arquivo: { nome: arquivo.nome, base64: arquivo.base64 } });
  DX.fecharModal();
  DX.aviso(`Modelo guardado, com ${fmt.plural(r.campos.length, 'campo')} do CRM.`);
  if (r.estranhos.length) DX.aviso(`Campos que o CRM não conhece e vão ficar como estão: ${r.estranhos.join(', ')}.`, true);
});

async function enviarPasta(o) {
  if (!o.advogados.length) {
    DX.modal('Enviar pasta para a advogada', ui.vazio('Nenhuma advogada ativa no CRM. A diretoria cadastra em Perfis e permissões › Colaboradores.', { icone: 'usuario' }), { largura: 'pequena' });
    return;
  }
  const r = await DX.perguntar('Enviar pasta para a advogada', [
    { nome: 'advogadoId', rotulo: 'Advogada responsável', tipo: 'selecao', obrigatorio: true, opcoes: o.advogados, valor: o.advogadoId || '' },
  ], {
    botao: 'Enviar pasta',
    texto: `${o.cliente}: o checklist de documentos está completo. A pasta vai para a conferência da advogada escolhida.`,
    enviar: (v) => mover(o.id, 'enviar-pasta', { advogadoId: v.advogadoId }, o.followupId ? { followupId: o.followupId } : null),
  });
  if (!r) return;
  DX.aviso(`Pasta de ${o.cliente} enviada para a advogada.`);
  await DX.recarregar();
}

async function desqualificar(k) {
  const r = await DX.perguntar('Desqualificar lead', [
    { nome: 'motivo', rotulo: 'Motivo', tipo: 'escolha', obrigatorio: true, opcoes: painel.motivos },
    { nome: 'detalhe', rotulo: 'Detalhe', tipo: 'area', max: 500, linhas: 3, ajuda: 'Vai para o histórico do caso. Obrigatório quando o motivo é "Outro".' },
  ], {
    botao: 'Desqualificar', perigo: true,
    texto: `${k.cliente}: o lead sai do funil e fica em Desqualificados, pelo motivo.`,
    enviar: async (v) => {
      if (v.motivo === 'Outro' && String(v.detalhe || '').trim().length < 5) throw new Error('Com o motivo "Outro", conte o motivo no detalhe.');
      await mover(k.id, 'desqualificar', { motivo: v.motivo, detalhe: v.detalhe });
    },
  });
  if (!r) return;
  DX.aviso(`${k.cliente} desqualificado: ${r.motivo}.`);
  await DX.recarregar();
}

DX.acao('funil.desq', ({ motivo }) => {
  const m = ((painel && painel.desqualificados.motivos) || []).find((x) => x.motivo === motivo);
  if (!m) return;
  DX.modal(`${m.motivo} · ${m.n}`, H`<div class="dx-pilha">${m.leads.map((l) => ui.ficha({
    titulo: l.cliente || l.numero, href: DX.rota('trabalhista', l.id),
    texto: DX.juntarTexto([campanhaCurta(l.campanha), (l.pedidos || []).join(', ')], ' · ') || 'sem campanha',
    rodape: DX.juntarTexto([l.numero, l.desde ? `desqualificado ${fmt.ha(l.desde)}` : ''], ' · '),
    acoes: l.reabrir && podeMexer() ? ui.botao({ rotulo: 'Reabrir lead', acao: 'funil.reabrir', dados: { id: l.id, cliente: l.cliente }, pequeno: true, confirma: `Reabrir ${l.cliente}? O lead volta para "Em qualificação".` }) : null,
  }))}${m.n > m.leads.length ? ui.nota(`Mostrando ${m.leads.length} de ${m.n}: os mais recentes.`, 'cinza') : ''}</div>`, { largura: 'media' });
});
DX.acao('funil.reabrir', async ({ id, cliente }) => {
  await mover(id, 'reabrir-lead');
  DX.fecharModal();
  DX.aviso(`${cliente} voltou para "Em qualificação".`);
  await DX.recarregar();
});

/* ───────────── #followup · Agenda de follow-up (página 18) ───────────── */

function chipDoQuando(f) {
  const t = quando(f.quando, { minuscula: false });
  if (f.situacao === 'atrasado') return ui.chip(f.dia === DX.hoje() ? t : `Atrasado · ${fmt.data(f.dia)}`, 'vermelho', { cheio: true });
  if (f.situacao === 'hoje') return ui.chip(t, 'vermelho');
  return ui.chip(t, f.dia === somaDias(DX.hoje(), 1) ? 'laranja' : 'cinza');
}
const rotuloDo = (f) => DX.juntarTexto([f.oque, f.cliente], ' · ');
function oQue(f) {
  const cliente = !f.cliente ? '' : f.caso ? H` · <a href="${DX.rota('trabalhista', f.casoId)}">${f.cliente}</a>` : H` · ${f.cliente}`;
  // orçamento recusado pela parceira no Portal: o motivo que ela deu
  const recusa = f.recusa ? H` ${ui.chip(`recusado · ${f.recusa.motivo}`, 'vermelho')}` : '';
  return H`<span class="funil-oque">${f.oque}${cliente}${recusa}</span>`;
}
function responsavel(f) {
  const nome = primeiroNome(f.responsavel) || f.responsavel;
  return H`${nome}${PAPEL[f.responsavelPerfil] ? ` (${PAPEL[f.responsavelPerfil]})` : ''}${f.auto ? H`<small>pela regra automática</small>` : ''}`;
}
const PRINCIPAL = {
  automatico: ['Automático', 'funil.fu.auto'], reuniao: ['Entrar', 'funil.fu.entrar'],
  pasta: ['Enviar pasta', 'funil.fu.pasta'], contato: ['Registrar contato', 'funil.fu.contato'],
};
function botoesDaLinha(f) {
  const [rotulo, acao] = PRINCIPAL[f.tipo] || PRINCIPAL.contato;
  // a conferência se faz na pasta, onde a advogada dá o aceite; com a automação ligada, o aceite marca o follow-up automático
  // como feito (na rodada seguinte, em até 30 minutos); sem ela, quem conferiu marca aqui
  const principal = f.tipo === 'recusa' && f.recusa && f.recusa.situacao === 'aberta'
    ? H`${ui.botao({ rotulo: 'Recuperado', tipo: 'primario', acao: 'funil.recusa', dados: { id: f.recusa.id, decisao: 'recuperado' }, pequeno: true })}${ui.botao({ rotulo: 'Perdido', acao: 'funil.recusa', dados: { id: f.recusa.id, decisao: 'perdido' }, pequeno: true })}`
    : f.tipo === 'conferir' && f.caso
      ? ui.botao({ rotulo: 'Abrir a pasta', href: DX.rota('trabalhista', f.casoId), pequeno: true })
      : ui.botao({ rotulo, acao, dados: { id: f.id }, pequeno: true });
  return H`<div class="funil-botoes">${principal}${ui.botao({ icone: 'relogio', titulo: 'Adiar', acao: 'funil.fu.adiar', dados: { id: f.id }, pequeno: true, tipo: 'texto' })}${ui.botao({ icone: 'fechar', titulo: 'Cancelar follow-up', acao: 'funil.fu.cancelar', dados: { id: f.id }, pequeno: true, tipo: 'texto' })}</div>`;
}

function cartaoDaAgenda(d) {
  const pode = podeMexer();
  const colunas = [
    pode ? { rotulo: H`<span class="dx-so-leitor">Feito</span>`, largura: '44px', celula: (f) => H`<input type="checkbox" class="funil-feito" data-a="funil.fu.feito" data-id="${f.id}" aria-label="${`Marcar como feito: ${rotuloDo(f)}`}">` } : null,
    { rotulo: 'Quando', largura: '150px', celula: chipDoQuando },
    { rotulo: 'O quê', celula: oQue, sub: (f) => primeiraLinha(f.detalhe) },
    { rotulo: 'Responsável', celula: responsavel },
    { rotulo: 'Canal', chave: 'canal' },
    pode ? { rotulo: 'Ação', largura: '230px', celula: botoesDaLinha } : null,
  ].filter(Boolean);
  const semana = d.periodo === 'semana';
  const vazio = `${semana ? 'Nenhum follow-up atrasado nem marcado para os próximos 7 dias' : 'Nenhum follow-up atrasado nem marcado para hoje'}${d.escopo === 'meus' ? ' na sua agenda' : ''}.${!semana ? ' Os próximos aparecem em "Semana".' : ''}${d.podeTodos && d.escopo === 'meus' ? ' Os da equipe ficam em "Todos".' : ''}`;
  const escopo = d.podeTodos ? ui.pilulas([{ id: 'meus', rotulo: 'Meus' }, { id: 'todos', rotulo: 'Todos' }], d.escopo, 'funil.escopo', { rotulo: 'De quem' }) : '';
  return ui.cartao({
    titulo: 'Follow-ups por vencimento', acoes: escopo, classe: 'funil-agenda',
    corpo: H`${ui.tabela({ colunas, linhas: d.itens, vazio, altura: false })}${d.mais ? ui.nota(`Mostrando os ${d.itens.length} primeiros; há mais ${d.mais}.`, 'cinza') : ''}`,
  });
}

function cartaoDasRegras(r) {
  const chip = r.ligada ? ui.chip('ligada', 'verde') : ui.chip('desligada', 'cinza');
  const nota = r.ligada
    ? 'Ligadas pelo parâmetro de automação do escritório: a cada 30 minutos o CRM agenda o que as regras pedem, sem repetir follow-up em aberto. O WhatsApp não está conectado, então o lembrete que a IA mandaria vira tarefa de uma pessoa, enviada pelo WhatsApp do escritório.'
    : 'Desligadas: quem liga é a diretoria, em Perfis e permissões › Parâmetros, no parâmetro "Automação: agendar sozinho os follow-ups do funil trabalhista". Enquanto isso, agende à mão em "+ Novo follow-up".';
  const verParametros = DX.eu.perfil === 'diretor' && !DX.eu.persona && !DX.eu.como
    ? ui.botao({ rotulo: 'Ver os parâmetros', href: DX.rota('perfis', 'parametros'), tipo: 'texto', pequeno: true }) : '';
  return ui.cartao({
    titulo: 'Regras automáticas', acoes: verParametros,
    corpo: H`<ul class="funil-regras">${r.itens.map((g) => H`<li><p><b>${g.titulo}:</b> ${g.texto}</p>${chip}<small>${g.faz}</small></li>`)}</ul><p class="funil-nota">${nota}</p>`,
  });
}

function cartaoDosDocumentos(doc) {
  const nomes = doc.itens.map((n) => (/^\p{Lu}\p{Ll}/u.test(n) ? n.charAt(0).toLowerCase() + n.slice(1) : n));
  const esperando = doc.casos.length
    ? ui.lista(doc.casos.map((c) => ({ rotulo: H`<a href="${DX.rota('trabalhista', c.id)}">${c.cliente || c.numero}</a>`, sub: faltamTexto(c.faltam), valor: c.desde ? fmt.ha(c.desde) : '' })), { linhas: true })
    : ui.vazio('Nenhum lead esperando documentos agora. Quando um lead vai para "Documentos pendentes", o que falta do checklist aparece aqui.', { icone: 'documento' });
  return ui.cartao({
    titulo: 'Documentos pedidos ao cliente',
    corpo: H`<p class="funil-docs">${nomes.join(' · ')}</p>
      <p class="funil-nota">É o checklist da pasta trabalhista, o mesmo para todo lead; o item que não cabe no caso é marcado na pasta como "Não se aplica", com a justificativa.</p>
      <div class="funil-esperando"><h3>Esperando documentos · ${doc.casos.length}</h3>${esperando}</div>`,
  });
}

function telaAgenda(d) {
  const i = d.indicadores;
  const periodo = ui.pilulas([{ id: 'hoje', rotulo: 'Hoje' }, { id: 'semana', rotulo: 'Semana' }], d.periodo, 'funil.periodo', { rotulo: 'Período' });
  return H`${ui.cabecalho({
    sobre: 'Tese trabalhista · comercial pós-venda e IA Fernanda', titulo: 'Agenda de follow-up',
    acoes: H`${periodo}${podeMexer() ? ui.botao({ rotulo: '+ Novo follow-up', acao: 'funil.fu.novo' }) : ''}`,
  })}
  ${ui.kpis([
    { rotulo: 'Cobrar assinatura', valor: i.assinatura },
    { rotulo: 'Reuniões agendadas', valor: i.reunioes },
    { rotulo: 'Cobrar documentos', valor: i.documentos, tom: i.documentos ? 'laranja' : null, realce: !!i.documentos },
    { rotulo: 'Pastas prontas para enviar', valor: i.prontas, tom: 'verde' },
  ])}
  ${cartaoDaAgenda(d)}
  ${ui.grade([cartaoDasRegras(d.regras), cartaoDosDocumentos(d.documentos)], { min: 380 })}`;
}

// Orçamento recusado pela parceira: Recuperado (o orçamento volta para ela aprovar, no Portal) ou Perdido (só o CRM registra).
DX.acao('funil.recusa', async ({ id, decisao }) => {
  const recuperar = decisao === 'recuperado';
  let feito = null;
  await DX.perguntar(recuperar ? 'Orçamento recuperado' : 'Orçamento perdido', [
    { nome: 'nota', rotulo: recuperar ? 'O que foi combinado (vai para a parceira)' : 'Nota (opcional)', tipo: 'area', max: 500 },
  ], {
    botao: recuperar ? 'Reenviar o orçamento' : 'Marcar como perdido',
    texto: recuperar ? 'O caso volta para "Orçamento para aprovar", com o mesmo valor, e a parceira recebe a mensagem no Portal. Para mudar o valor, fale com a coordenação técnica.' : 'Só o CRM registra: nada muda no Bitrix24. O follow-up é marcado como feito.',
    enviar: async (v) => { feito = await DX.api('/api/funil/recusa', { id: Number(id), decisao, nota: v.nota || '' }); },
  });
  if (!feito) return;
  DX.aviso((feito.avisos && feito.avisos[0]) || (recuperar ? 'Orçamento reenviado à parceira.' : 'Recusa marcada como perdida.'));
  await DX.recarregar();
});

const PERIODOS = ['hoje', 'semana'], ESCOPOS = ['meus', 'todos'];
DX.tela('followup', {
  titulo: 'Agenda de follow-up',
  abrir: async ({ q }) => {
    // filtro escrito à mão no endereço não vira erro: vale o padrão
    agenda = await DX.api(DX.url('/api/funil/followups', { periodo: PERIODOS.includes(q.periodo) ? q.periodo : '', escopo: ESCOPOS.includes(q.escopo) ? q.escopo : '' }));
    return telaAgenda(agenda);
  },
});

// Filtros no endereço (dá para voltar e mandar o link), sem criar um passo no histórico a cada clique.
function trocar(mudanca) {
  const q = Object.assign({}, (DX.atual() || {}).q, mudanca);
  history.replaceState(null, '', DX.rota('followup', { periodo: q.periodo === 'semana' ? 'semana' : '', escopo: ESCOPOS.includes(q.escopo) ? q.escopo : '' }));
  return DX.recarregar();
}
DX.acao('funil.periodo', ({ id }) => trocar({ periodo: id }));
DX.acao('funil.escopo', ({ id }) => trocar({ escopo: id }));

const itemDe = (id) => ((agenda && agenda.itens) || []).find((f) => String(f.id) === String(id)) || null;
const concluir = (id, nota) => DX.api('/api/funil/followup-concluir', { id: Number(id), nota: nota || '' });

DX.acao('funil.fu.feito', async ({ id, marcado }, el) => {
  const f = itemDe(id);
  if (!f || !marcado) return;
  if (!(await DX.confirmar(`Marcar como feito: ${rotuloDo(f)}?`, { botao: 'Marcar como feito' }))) { el.checked = false; return; }
  try { await concluir(f.id); } catch (e) { el.checked = false; throw e; }
  DX.aviso('Follow-up marcado como feito.');
  await DX.recarregar();
});

DX.acao('funil.fu.contato', async ({ id }) => {
  const f = itemDe(id);
  if (!f) return;
  const r = await DX.perguntar('Registrar contato', [
    { nome: 'nota', rotulo: 'Como foi o contato', tipo: 'area', max: 1000, linhas: 4, dica: 'Ex.: falei com a cliente pelo WhatsApp; ela manda a CTPS amanhã.' },
  ], { botao: 'Registrar e concluir', texto: `${rotuloDo(f)}${f.canal ? ` · ${f.canal}` : ''}. O follow-up fica como feito e a nota vai para o histórico do caso.`, enviar: (v) => concluir(f.id, v.nota) });
  if (!r) return;
  DX.aviso('Contato registrado.');
  await DX.recarregar();
});

// Formulário de conclusão dentro de um modal que explica o que não está conectado.
function modalDeConclusao(f, titulo, conexao, explicacao, rotuloNota, botao) {
  DX.modal(titulo, H`<form data-f="funil.fu.registrar" class="dx-pilha">
    <input type="hidden" name="id" value="${f.id}">
    <p><b>${rotuloDo(f)}</b>${f.detalhe ? H`<br><span class="dx-mt dx-pq">${primeiraLinha(f.detalhe)}</span>` : ''}</p>
    ${ui.naoConectado(conexao, explicacao)}
    ${ui.campo({ nome: 'nota', rotulo: rotuloNota, tipo: 'area', max: 1000, linhas: 3 })}
    <div class="dx-modal-pe">${f.caso ? ui.botao({ rotulo: 'Abrir a pasta', href: DX.rota('trabalhista', f.casoId), tipo: 'texto' }) : ''}${ui.botao({ rotulo: 'Fechar', acao: 'funil.fechar' })}${ui.botao({ rotulo: botao, tipo: 'primario', enviar: true })}</div>
  </form>`, { largura: 'media' });
}
DX.form('funil.fu.registrar', async (c) => {
  await concluir(c.id, c.nota);
  DX.fecharModal();
  DX.aviso('Registrado: o follow-up ficou como feito.');
  await DX.recarregar();
});
DX.acao('funil.fu.auto', ({ id }) => {
  const f = itemDe(id);
  if (!f) return;
  modalDeConclusao(f, 'Follow-up automático', 'whatsapp',
    'Este lembrete seria mandado pela IA Fernanda no WhatsApp, mas o WhatsApp ainda não está conectado ao CRM (faltam o número de WhatsApp Business do escritório e o provedor da API). Mande a mensagem pelo WhatsApp do escritório e registre aqui.',
    'O que foi enviado ao cliente', 'Registrar contato');
});
DX.acao('funil.fu.entrar', ({ id }) => {
  const f = itemDe(id);
  if (!f) return;
  modalDeConclusao(f, 'Entrar na reunião', 'Videochamada e agenda',
    'A videochamada não está ligada ao CRM: entre pelo link combinado com o cliente (Google Meet, WhatsApp ou outro). Terminada a reunião, registre aqui como foi.',
    'Como foi a reunião', 'Registrar reunião feita');
});
DX.acao('funil.fu.pasta', async ({ id }) => {
  const f = itemDe(id);
  if (!f) return;
  const c = f.caso;
  if (c && c.enviarPasta) return enviarPasta({ id: f.casoId, cliente: f.cliente, advogadoId: '', followupId: f.id, advogados: agenda.advogados });
  const porque = !c ? 'Este follow-up não está ligado a um lead do funil trabalhista que você veja.'
    : c.faltam && ['Assinado · reunião', 'Documentos pendentes'].includes(c.etapa) ? `Ainda ${c.faltam === 1 ? 'falta 1 documento' : `faltam ${c.faltam} documentos`} do checklist: a pasta só vai para a advogada completa.`
      : `O lead está em "${c.etapa}": a pasta só sai de "Assinado · reunião" ou de "Documentos pendentes".`;
  DX.modal('Enviar pasta', H`<div class="dx-pilha">${ui.nota(porque, 'laranja')}<div class="dx-modal-pe">${c ? ui.botao({ rotulo: 'Abrir a pasta', href: DX.rota('trabalhista', f.casoId) }) : ''}${ui.botao({ rotulo: 'Fechar', acao: 'funil.fechar' })}</div></div>`, { largura: 'pequena' });
});

DX.acao('funil.fu.adiar', async ({ id }) => {
  const f = itemDe(id);
  if (!f) return;
  const r = await DX.perguntar('Adiar follow-up', [
    { nome: 'dia', rotulo: 'Novo dia', tipo: 'data', obrigatorio: true, min: DX.hoje(), valor: somaDias(f.dia > DX.hoje() ? f.dia : DX.hoje(), 1) },
    { nome: 'hora', rotulo: 'Hora (opcional)', tipo: 'hora' },
    { nome: 'motivo', rotulo: 'Motivo', tipo: 'area', obrigatorio: true, min: 5, max: 500, linhas: 3 },
  ], { botao: 'Adiar', texto: `${rotuloDo(f)}. O motivo fica no histórico do caso.`, enviar: (v) => DX.api('/api/funil/followup-adiar', { id: f.id, quando: v.hora ? `${v.dia}T${v.hora}` : v.dia, motivo: v.motivo }) });
  if (!r) return;
  DX.aviso(`Follow-up adiado para ${fmt.data(r.dia)}.`);
  await DX.recarregar();
});
DX.acao('funil.fu.cancelar', async ({ id }) => {
  const f = itemDe(id);
  if (!f) return;
  const r = await DX.perguntar('Cancelar follow-up', [
    { nome: 'motivo', rotulo: 'Motivo', tipo: 'area', obrigatorio: true, min: 5, max: 500, linhas: 3 },
  ], { botao: 'Cancelar follow-up', cancelar: 'Voltar', perigo: true, texto: `${rotuloDo(f)}. O follow-up sai da agenda; o motivo fica no histórico do caso.`, enviar: (v) => DX.api('/api/funil/followup-cancelar', { id: f.id, motivo: v.motivo }) });
  if (!r) return;
  DX.aviso('Follow-up cancelado.');
  await DX.recarregar();
});

DX.acao('funil.fu.novo', async () => {
  const d = agenda;
  if (!d) return;
  if (!d.leads.length) {
    DX.modal('Novo follow-up', ui.vazio('Não há lead em aberto no funil trabalhista para agendar.', { acoes: ui.botao({ rotulo: 'Abrir o funil', href: DX.rota('funil') }) }), { largura: 'pequena' });
    return;
  }
  const eu = d.responsaveis.some((p) => String(p.id) === String(DX.eu.id)) ? String(DX.eu.id) : '';
  const r = await DX.perguntar('Novo follow-up', [
    { nome: 'casoId', rotulo: 'Lead', tipo: 'selecao', obrigatorio: true, opcoes: d.leads.map((l) => ({ valor: l.id, rotulo: `${l.cliente || l.numero} · ${l.etapa}` })) },
    { nome: 'oque', rotulo: 'O quê', obrigatorio: true, min: 3, max: 200, dica: 'Ex.: Cobrar a CTPS' },
    { nome: 'dia', rotulo: 'Dia', tipo: 'data', obrigatorio: true, min: DX.hoje(), valor: DX.hoje() },
    { nome: 'hora', rotulo: 'Hora (opcional)', tipo: 'hora' },
    { nome: 'canal', rotulo: 'Canal', tipo: 'selecao', obrigatorio: true, opcoes: d.canais, valor: d.canais[0] },
    { nome: 'responsavelId', rotulo: 'Responsável', tipo: 'selecao', obrigatorio: true, valor: eu,
      opcoes: d.responsaveis.map((p) => ({ valor: p.id, rotulo: `${p.nome}${PAPEL[p.perfil] ? ` (${PAPEL[p.perfil]})` : ''}` })) },
    { nome: 'detalhe', rotulo: 'Detalhe (opcional)', tipo: 'area', max: 2000, linhas: 3 },
  ], {
    botao: 'Agendar',
    enviar: (v) => DX.api('/api/funil/followup-novo', { casoId: v.casoId, oque: v.oque, quando: v.hora ? `${v.dia}T${v.hora}` : v.dia, canal: v.canal, responsavelId: v.responsavelId, detalhe: v.detalhe }),
  });
  if (!r) return;
  DX.aviso('Follow-up agendado.');
  await DX.recarregar();
});
})();
