/*
 * CRM DEXSATA — módulo "anuencias": #anuencias (Anuências, documentos e cobranças, página 15 do layout).
 * A mensagem 1 e o aviso à parceira seguem a página 24. Só fala com /api/anuencias/….
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui, fmt = DX.fmt;
// O endereço entra no mailto: codificado: "?", "&", "#", "," e "%" nele virariam assunto, cópia oculta ou outro destinatário.
const paraMailto = (email) => encodeURIComponent(String(email || '')).replace(/%40/g, '@');

DX.css(`
.anuencias-chips { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
#anuencias-agenda .dx-tabela td { padding-block: 13px; }
.anuencias-caixa { width: 18px; height: 18px; margin: 0; vertical-align: middle; accent-color: var(--az); cursor: pointer; }
.anuencias-prov { color: var(--nv); font-weight: 700; }
.anuencias-feita .anuencias-prov { color: var(--mt); font-weight: 600; text-decoration: line-through; }
.anuencias-feita small { color: var(--mt); }
#anuencias-agenda .dx-tabela td small.anuencias-origem-curta { display: none; }
.anuencias-acao .dx-bt { white-space: nowrap; }
.anuencias-link { padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.anuencias-link:hover { color: var(--az); text-decoration: underline; }
.anuencias-link:focus-visible { outline: 2px solid var(--az); outline-offset: 2px; border-radius: 3px; }
.anuencias-lista { max-height: 320px; overflow-y: auto; scrollbar-width: thin; }
.anuencias-lista .dx-lista dt > span { min-width: 0; overflow-wrap: anywhere; }
.anuencias-texto textarea { min-height: 220px; font-size: 13.5px; }
.anuencias-contatos { display: flex; flex-wrap: wrap; gap: 8px; }
@container tela (max-width: 760px) {
  #anuencias-agenda .dx-tabela :is(th, td):nth-child(4) { display: none; }
  #anuencias-agenda .dx-tabela td small.anuencias-origem-curta { display: block; }
  #anuencias-agenda .dx-tabela td { padding-inline: 8px; }
}
`);

let painel = null;
const PERIODOS = [{ id: 'hoje', rotulo: 'Hoje' }, { id: 'mes', rotulo: 'Mês' }];
// A mensagem do aviso ao responsável pelo follow-up e ao advogado da parcela: vai inteira para o aviso, que tem até 500
// caracteres com o começo que o servidor põe (o mesmo MAX_MENSAGEM de crm/modulos/anuencias.js).
const MAX_AVISO = 350;
const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 864e5);
const dias = (n) => fmt.plural(n, 'dia');
// O que foi gravado com pendência (o servidor devolve em `avisos`) aparece para a pessoa.
const pendencias = (r) => ((r && r.avisos) || []).forEach((a) => DX.aviso(a, true));
const itemDe = (chave) => ((painel && painel.agenda.itens) || []).find((i) => i.chave === chave) || null;
const achar = (lista, id) => ((painel && painel[lista]) || []).find((x) => String(x.id) === String(id)) || null;
// O item da agenda de uma ação vinda das listas (para "Marquei como…" marcar a mesma providência).
const itemDaAcao = (tipo, id) => ((painel && painel.agenda.itens) || []).find((i) => i.acao && i.acao.tipo === tipo && String(i.acao.id) === String(id)) || null;

function quando(vence, hoje) {
  const d = diasEntre(hoje, vence);
  if (d < 0) return ui.chip(`Atrasada · ${dias(-d)}`, 'vermelho', { cheio: true });
  if (d === 0) return ui.chip('Vence hoje', 'vermelho');
  if (d === 1) return ui.chip('Amanhã', 'laranja');
  return ui.chip(`Em ${d} dias`, 'cinza');
}
function venceTexto(vence, hoje) {
  const d = diasEntre(hoje, vence);
  return d < 0 ? `venceu há ${dias(-d)}` : d === 0 ? 'vence hoje' : d === 1 ? 'vence amanhã' : `vence em ${d} dias`;
}

/* ───────────── a tela ───────────── */

function cabecalho(d) {
  const sobre = DX.juntarTexto([DX.eu.perfilNome, d.financeiroLeitura ? 'financeiro somente leitura' : ''], ' · ');
  return ui.cabecalho({ sobre, titulo: 'Anuências, documentos e cobranças', acoes: ui.pilulas(PERIODOS, d.periodo, 'anuencias.periodo', { rotulo: 'Período da agenda' }) });
}

function indicadores(d) {
  const i = d.indicadores, alerta = (n) => (n > 0 ? 'vermelho' : null);
  return ui.kpis([
    { rotulo: 'Indicações sem anuência', valor: i.semAnuencia, tom: i.semAnuencia > 0 ? 'laranja' : null },
    { rotulo: 'Contratos sem assinatura', valor: i.contratosSemAssinatura },
    { rotulo: 'Pastas trabalhistas incompletas', valor: i.pastasIncompletas },
    { rotulo: 'Parcelas de acordo atrasadas', valor: i.parcelasAtrasadas, tom: alerta(i.parcelasAtrasadas), realce: i.parcelasAtrasadas > 0 },
    { rotulo: 'Parceiras em débito', valor: i.parceirasEmDebito, tom: alerta(i.parceirasEmDebito), realce: i.parceirasEmDebito > 0 },
  ]);
}

function caixaDaProvidencia(i) {
  const rotulo = `${i.feito ? 'Reabrir' : 'Marcar como feita'}: ${i.titulo}${i.cliente ? ` · ${i.cliente}` : ''}`;
  return H`<input type="checkbox" class="anuencias-caixa" data-a="anuencias.marcar" data-chave="${i.chave}" aria-label="${rotulo}" title="${i.feito ? 'Feita · desmarque para reabrir' : 'Marcar como feita'}" ${i.feito ? 'checked' : ''}>`;
}
function providencia(i) {
  const feita = i.feito ? H`<small>Feita por ${i.feito.por || 'alguém da equipe'} · ${fmt.dataHora(i.feito.em)}${i.feito.nota ? ` · ${i.feito.nota}` : ''}</small>` : '';
  return H`<span class="${i.feito ? 'anuencias-feita' : ''}"><span class="anuencias-prov">${i.titulo}${i.cliente ? ` · ${i.cliente}` : ''}</span>${feita}<small class="anuencias-origem-curta">${i.origem}</small></span>`;
}
function acaoDaProvidencia(i) {
  const a = i.acao;
  if (!a) return '';
  if (a.tipo === 'link') return H`<span class="anuencias-acao">${ui.botao({ rotulo: a.rotulo, href: DX.rota(String(a.href || '').replace(/^#/, '')) })}</span>`;
  return H`<span class="anuencias-acao">${ui.botao({ rotulo: a.rotulo, acao: 'anuencias.agir', dados: { chave: i.chave } })}</span>`;
}

// O que faz um item entrar na agenda (dito na agenda vazia).
const AGENDA_VAZIA = 'Entram aqui, pelo vencimento: a indicação sem a mensagem 1, a que está sem resposta do cliente além do prazo de aviso, a resposta NÃO a esclarecer, os documentos e as diligências parados com a parceira, o follow-up atrasado do comercial, a fatura e a parcela de acordo vencidas, o chamado da parceira sem resposta, o repasse ao cliente e os termos de conformidade a vencer.';

function cartaoDaAgenda(d) {
  const k = d.agenda.contagem;
  const chips = H`<div class="anuencias-chips">${ui.chip(`${k.hoje} hoje`, k.hoje ? 'vermelho' : 'cinza', { cheio: k.hoje > 0 })}${ui.chip(`${k.amanha} amanhã`, k.amanha ? 'laranja' : 'cinza')}${ui.chip(`${k.depois} depois`, 'cinza')}</div>`;
  const sub = d.periodo === 'mes' ? 'Próximos 30 dias, ordenada pelo vencimento. Marcar como feito registra no histórico do cliente.' : 'Ordenada pelo vencimento. Marcar como feito registra no histórico do cliente.';
  return ui.cartao({
    id: 'anuencias-agenda', titulo: 'Agenda diária de providências', sub, acoes: chips,
    corpo: ui.tabela({
      colunas: [
        { rotulo: H`<span class="dx-so-leitor">Feita</span>`, largura: 46, celula: caixaDaProvidencia },
        { rotulo: 'Quando', largura: 150, celula: (i) => (i.feito ? ui.chip('Feita', 'verde') : quando(i.vence, d.hoje)) },
        { rotulo: 'Providência', celula: providencia },
        { rotulo: 'Origem', largura: '22%', celula: (i) => i.origem },
        { rotulo: 'Ação', largura: 190, celula: acaoDaProvidencia },
      ],
      linhas: d.agenda.itens, altura: false,
      vazio: `${d.periodo === 'mes' ? 'Nenhuma providência nos próximos 30 dias.' : 'Nenhuma providência para hoje e os próximos dois dias úteis.'} ${AGENDA_VAZIA}`,
    }),
  });
}

const link = (acao, id, texto) => H`<button type="button" class="anuencias-link" data-a="${acao}" data-id="${id}">${texto}</button>`;
const listaRolavel = (itens, vazio) => H`<div class="anuencias-lista">${ui.lista(itens, { linhas: true, vazio })}</div>`;

function cartaoAnuencias(d) {
  return ui.cartao({
    id: 'anuencias-anuencias', titulo: 'Anuências pendentes',
    corpo: listaRolavel(d.anuencias.map((a) => ({
      rotulo: link('anuencias.anuencia', a.id, DX.juntar([a.cliente || a.numero, a.parceira], ' · ')),
      valor: a.nao ? 'respondeu NÃO' : `${a.horas}h`,
    })), 'Nenhuma indicação aguardando a anuência do cliente. O pedido da parceira que chega à etapa "Aguardando anuência do cliente" aparece aqui, com as horas desde a mensagem 1, até o cliente responder SIM.'),
  });
}

function cartaoFollowups(d) {
  return ui.cartao({
    id: 'anuencias-followups', titulo: 'Follow-ups do comercial atrasados',
    corpo: listaRolavel(d.followups.map((l) => ({
      rotulo: link('anuencias.followup', l.id, DX.juntar([l.cliente, l.oque], ' · ')),
      valor: l.dias ? dias(l.dias) : `hoje ${fmt.hora(l.quando)}`,
    })), 'Nenhum follow-up atrasado. O follow-up da agenda do comercial que passa do dia e da hora marcados sem ser concluído aparece aqui, para cobrar o responsável.'),
  });
}

function encargosTexto(f, p) {
  if (f.encargos) return `${fmt.dinheiro(f.valor)} + encargos = ${fmt.dinheiro(f.encargos.total)}`;
  return `${fmt.dinheiro(f.valor)} · multa ${p.multaPct == null ? '[MULTA]' : fmt.pct(p.multaPct, 2)} · juros ${p.jurosDiaPct == null ? '[JUROS]' : fmt.pct(p.jurosDiaPct, 3)}/dia`;
}
function descricaoDaCobranca(f) {
  if (f.parcelaDeAcordo) return DX.juntar([f.reclamada || f.cliente, f.parcela ? `parcela ${f.parcela}` : 'parcela de acordo'], ' · ');
  const tipo = f.tipo === 'Pacote mensal' && f.competencia ? `pacote ${fmt.mesCurto(f.competencia).toLowerCase()}.` : (f.tipo || f.titulo).toLowerCase();
  return DX.juntar([f.empresa || f.cliente, tipo], ' · ');
}
function cartaoCobrancas(d) {
  // A borda vermelha da página 15 é alerta: sem fatura vencida, o cartão fica neutro, como os indicadores zerados.
  return ui.cartao({
    id: 'anuencias-cobrancas', titulo: 'Cobranças', contorno: d.cobrancas.length ? 'vermelho' : '',
    acoes: ui.botao({ rotulo: 'Faturas e cobrança', href: DX.rota('faturas'), tipo: 'texto', pequeno: true, icone: 'seta' }),
    corpo: listaRolavel(d.cobrancas.map((f) => ({ rotulo: link('anuencias.cobranca', f.id, descricaoDaCobranca(f)), sub: encargosTexto(f, d.parametros), valor: dias(f.dias) })),
      'Nenhuma fatura vencida. A fatura da parceira e a parcela de acordo que passam do vencimento sem pagamento aparecem aqui, com multa e juros.'),
  });
}

function cartaoDocumentos(d) {
  return ui.cartao({
    id: 'anuencias-documentos', titulo: 'Documentos com a parceira',
    corpo: listaRolavel(d.documentos.map((g) => ({
      rotulo: link('anuencias.documento', `${g.tipo}-${g.id}`, DX.juntar([g.cliente || g.numero, g.parceira], ' · ')),
      sub: g.tipo === 'caso' ? `${g.etapa} · ${g.docs.resolvidos} de ${g.docs.total} documentos` : `Diligência: ${g.titulo} · ${g.itens.entregues} de ${g.itens.total} itens entregues`,
      valor: g.tipo === 'caso' ? `há ${dias(g.dias)}` : venceTexto(g.vence, d.hoje),
      tom: g.tipo === 'diligencia' && g.vence <= d.hoje ? 'vermelho' : null,
    })), 'Nenhum documento parado com as parceiras. O pedido devolvido para complementar, o aprovado à espera dos documentos e a diligência aberta no Portal aparecem aqui.'),
  });
}

function cartaoChamados(d) {
  return ui.cartao({
    id: 'anuencias-chamados', titulo: 'Chamados das parceiras',
    corpo: listaRolavel(d.chamados.map((h) => ({
      rotulo: link('anuencias.chamado', h.id, DX.juntar([h.numero, h.empresa], ' · ')), sub: DX.juntar([h.assunto, h.destino], ' · '),
      valor: h.etapa !== 'Aberto' ? 'respondido' : h.horas ? `${h.horas}h sem resposta` : 'menos de 1h', tom: h.etapa === 'Aberto' ? 'laranja' : null,
    })), 'Nenhum chamado em aberto. O chamado que a parceira abre no Portal do Parceiro aparece aqui até ser resolvido.'),
  });
}

function telaAnuencias(d) {
  return H`${cabecalho(d)}${indicadores(d)}${cartaoDaAgenda(d)}
  ${ui.grade([cartaoAnuencias(d), cartaoFollowups(d), cartaoCobrancas(d)], { min: 240 })}
  ${ui.grade([cartaoDocumentos(d), cartaoChamados(d)], { min: 340 })}`;
}

DX.tela('anuencias', {
  titulo: 'Anuências, documentos e cobranças',
  abrir: async ({ q }) => {
    painel = await DX.api(DX.url('/api/anuencias/painel', { periodo: q.periodo === 'mes' ? 'mes' : null }));
    return telaAnuencias(painel);
  },
});

/* ───────────── ações ───────────── */

DX.acao('anuencias.periodo', ({ id }) => DX.ir(DX.rota('anuencias', { periodo: id === 'mes' ? 'mes' : null }), { trocar: true }));

DX.acao('anuencias.marcar', async ({ chave, marcado }, el) => {
  const i = itemDe(chave);
  if (!i) return;
  if (!marcado && !(await DX.confirmar(`Reabrir a providência "${i.titulo}"? A reabertura também fica registrada.`, { botao: 'Reabrir' }))) { el.checked = true; return; }
  let r;
  try { r = await DX.api('/api/anuencias/providencia', { chave, feito: !!marcado }); } catch (e) { el.checked = !marcado; throw e; }
  DX.aviso(marcado ? 'Providência marcada como feita.' : 'Providência reaberta.');
  pendencias(r);
  await DX.recarregar();
});

DX.acao('anuencias.agir', ({ chave }) => {
  const i = itemDe(chave);
  if (!i || !i.acao) return undefined;
  const a = i.acao;
  if (a.tipo === 'avisar') return avisarParceira(a.id, 'anuencia');
  if (a.tipo === 'mensagem') return abrirMensagem(a.id);
  if (a.tipo === 'anuencia') return abrirAnuencia(a.id);
  if (a.tipo === 'documentos') {
    const [tipo, id] = i.chave.split(':');
    return avisarParceira(a.id, 'documentos', ((painel && painel.documentos) || []).find((g) => g.tipo === (tipo === 'diligencia' ? 'diligencia' : 'caso') && String(g.id) === id));
  }
  if (a.tipo === 'followup') return cobrarComercial(a.id);
  if (a.tipo === 'parcela') return avisarAdvogado(a.id);
  if (a.tipo === 'fatura') return cobrarFatura(a.id);
  if (a.tipo === 'chamado') return abrirChamado(a.id);
  if (a.tipo === 'termos') return pedirAceite(i);
  return undefined;
});
DX.acao('anuencias.followup', ({ id }) => cobrarComercial(id));
DX.acao('anuencias.cobranca', ({ id }) => { const f = achar('cobrancas', id); return f && f.parcelaDeAcordo ? avisarAdvogado(id) : cobrarFatura(id); });
DX.acao('anuencias.chamado', ({ id }) => abrirChamado(id));
DX.acao('anuencias.documento', ({ id }) => {
  const g = ((painel && painel.documentos) || []).find((x) => `${x.tipo}-${x.id}` === id);
  return g ? avisarParceira(g.casoId, 'documentos', g) : undefined;
});

/* anuência: o pedido, a mensagem 1, o aviso à parceira e a resposta do cliente */

const podeCancelar = () => ['diretor', 'coord_tecnico'].includes(DX.eu.perfil);
function abrirAnuencia(id) {
  const a = achar('anuencias', id);
  if (!a) return;
  DX.modal(`Anuência · ${a.cliente || a.numero}`, H`<div class="dx-pilha">
    ${ui.fatos([
      { rotulo: 'Pedido', valor: a.numero, sub: a.tese },
      { rotulo: 'Parceira', valor: a.parceira || 'Sem parceira' },
      a.nao ? { rotulo: 'Cliente respondeu NÃO', valor: a.respondeuEm ? fmt.dataHora(a.respondeuEm) : 'sem data' } : { rotulo: 'Sem resposta há', valor: `${a.horas}h` },
      { rotulo: 'Mensagem 1', valor: a.msg1Em ? fmt.dataHora(a.msg1Em) : 'não enviada', sub: a.lembretes ? fmt.plural(a.lembretes, 'lembrete') : '' },
      { rotulo: 'Parceira avisada', valor: a.avisadaEm ? fmt.dataHora(a.avisadaEm) : 'ainda não' },
    ])}
    ${a.nao ? ui.nota('O NÃO não encerra o pedido: se o cliente esclarecer e concordar, registre o SIM. A parceira pode ser avisada para conversar com ele. Se ele não quer mesmo, a diretoria ou a coordenação técnica cancela o pedido.', 'cinza') : ''}
    <div class="dx-modal-pe">
      ${podeCancelar() ? ui.botao({ rotulo: 'Cancelar pedido', tipo: 'perigo', acao: 'anuencias.cancelar', dados: { id: a.id } }) : ''}
      ${a.nao ? '' : ui.botao({ rotulo: a.msg1Em ? 'Reenviar mensagem' : 'Enviar mensagem', acao: 'anuencias.mensagem', dados: { id: a.id } })}
      ${a.empresaId ? ui.botao({ rotulo: 'Avisar parceira', acao: 'anuencias.avisar', dados: { id: a.id } }) : ''}
      ${ui.botao({ rotulo: 'Registrar resposta', tipo: 'primario', acao: 'anuencias.resposta', dados: { id: a.id } })}
    </div>
  </div>`, { largura: 'media' });
}
DX.acao('anuencias.anuencia', ({ id }) => abrirAnuencia(id));
DX.acao('anuencias.cancelar', async ({ id }) => {
  const a = achar('anuencias', id);
  if (!a) return;
  DX.fecharModal();
  let feito = null;
  const r = await DX.perguntar('Cancelar pedido', [{ nome: 'motivo', rotulo: 'Motivo', tipo: 'area', obrigatorio: true, min: 10, max: 500, linhas: 3, valor: a.nao ? 'O cliente respondeu que não autoriza a ação.' : '', ajuda: a.empresaId ? 'A parceira lê este motivo no Portal.' : null }], {
    botao: 'Cancelar pedido', perigo: true, texto: `${DX.juntarTexto([a.numero, a.cliente, a.parceira], ' · ')}. O pedido sai da fila e não volta.`,
    enviar: async (v) => { feito = await DX.api('/api/anuencias/cancelar', { id: a.id, motivo: v.motivo }); },
  });
  if (!r) return;
  DX.aviso('Pedido cancelado.');
  pendencias(feito);
  await DX.recarregar();
});
DX.acao('anuencias.mensagem', ({ id }) => { DX.fecharModal(); return abrirMensagem(id); });
DX.acao('anuencias.avisar', ({ id }) => { DX.fecharModal(); return avisarParceira(id, 'anuencia'); });
DX.acao('anuencias.resposta', ({ id }) => { DX.fecharModal(); return registrarResposta(id); });

async function abrirMensagem(id) {
  const m = await DX.api(DX.url('/api/anuencias/mensagem', { id }));
  // No modo de exemplo os telefones são fictícios (podem ser de alguém de verdade): o link abre sem destinatário.
  const fone = DX.eu.demo ? '' : m.telefone || '';
  DX.modal(m.msg1Em ? 'Reenviar mensagem 1' : 'Enviar mensagem 1', H`<div class="dx-pilha anuencias-texto">
    <p><b>${DX.juntar([m.numero, m.cliente || 'Cliente sem nome'], ' · ')}</b>${m.telefone ? H` · ${fmt.telefone(m.telefone)}` : ''}${m.msg1Em ? H`<br><span class="dx-mt dx-pq">Mensagem 1 enviada ${fmt.dataHora(m.msg1Em)}${m.lembretes ? ` · ${fmt.plural(m.lembretes, 'lembrete')}` : ''}</span>` : ''}</p>
    ${ui.naoConectado('whatsapp', 'O CRM ainda não envia mensagens. Copie o texto, envie pelo WhatsApp do escritório e depois marque como enviada: o envio manual fica no histórico do cliente.')}
    ${ui.campo({ id: 'anuencias-msg-texto', rotulo: 'Texto da mensagem 1', nome: 'texto', tipo: 'area', valor: m.texto, linhas: 12, ajuda: (m.conferir || []).length ? `Confira antes de enviar: ${m.conferir.join('; ')}.` : null })}
    ${fone ? '' : ui.nota(m.telefone ? 'Dados de exemplo: o telefone é fictício, então o link do WhatsApp abre sem destinatário.' : 'O cliente está sem telefone no cadastro: o link do WhatsApp abre sem destinatário, para você escolher o contato.', 'cinza')}
    ${(m.outros || []).length ? ui.nota(H`O cliente tem outro número no cadastro: ${DX.eu.demo ? DX.juntar(m.outros.map((t) => fmt.telefone(t)), ', ') : m.outros.map((t) => H`<a href="https://wa.me/${t}" target="_blank" rel="noopener noreferrer" data-a="anuencias.whats" data-fone="${t}" data-campo="anuencias-msg-texto">${fmt.telefone(t)}</a> `)}. Veja na conversa do caso qual a parceira informou.`) : ''}
    <div class="dx-modal-pe">
      ${ui.botao({ rotulo: 'Copiar texto', icone: 'copiar', acao: 'anuencias.copiar', dados: { campo: 'anuencias-msg-texto' } })}
      <a class="dx-bt verde" href="https://wa.me/${fone}" target="_blank" rel="noopener noreferrer" data-a="anuencias.whats" data-fone="${fone}" data-campo="anuencias-msg-texto">${ui.icone('externo')}<span>Abrir no WhatsApp</span></a>
      ${ui.botao({ rotulo: 'Marquei como enviada', tipo: 'primario', icone: 'check', acao: 'anuencias.enviada', dados: { id: m.id, envios: m.envios }, confirma: 'Confirma que a mensagem foi enviada ao cliente pelo WhatsApp do escritório? O registro fica no histórico do cliente.' })}
    </div>
  </div>`, { largura: 'grande' });
}
DX.acao('anuencias.enviada', async ({ id, envios }) => {
  const r = await DX.api('/api/anuencias/mensagem-enviada', { id, envios });
  DX.fecharModal();
  DX.aviso(r.lembretes ? `Envio registrado como lembrete ${r.lembretes}.` : 'Mensagem 1 registrada como enviada.');
  pendencias(r);
  await DX.recarregar();
});

// Dentro da moldura do Bitrix24 a área de transferência pode estar bloqueada: tenta também pelo campo selecionado.
DX.acao('anuencias.copiar', async ({ campo }) => {
  const el = document.getElementById(campo), texto = el ? el.value : '';
  let copiou = false;
  try { await navigator.clipboard.writeText(texto); copiou = true; } catch (e) { copiou = false; }
  if (!copiou && el) { el.focus(); el.select(); try { copiou = document.execCommand('copy'); } catch (e) { copiou = false; } }
  if (copiou) DX.aviso('Texto copiado.');
  else DX.aviso('Não deu para copiar sozinho: o texto está selecionado, copie com Ctrl+C.', true);
});
// O endereço é montado na hora do clique, com o texto como está no campo (a pessoa pode ter corrigido um nome).
DX.acao('anuencias.whats', (dados, el) => {
  const campo = document.getElementById(dados.campo);
  el.href = `https://wa.me/${String(dados.fone || '').replace(/\D/g, '')}?text=${encodeURIComponent(campo ? campo.value : '')}`;
});
DX.acao('anuencias.email', (dados, el) => {
  const campo = document.getElementById(dados.campo);
  el.href = `mailto:${paraMailto(dados.email)}?subject=${encodeURIComponent(dados.assunto || '')}&body=${encodeURIComponent(campo ? campo.value : '')}`;
});

function textoDoAviso(a) {
  if (a.nao) return `Olá! O cliente ${a.cliente || 'deste pedido'} (${a.numero}) respondeu NÃO à mensagem de confirmação do escritório. Se foi engano ou se ele ainda tem dúvidas, por favor, converse com ele: o pedido segue pendente até ser esclarecido ou cancelado por vocês.`;
  const desde = a.msg1Em ? `ainda não respondeu à mensagem de confirmação que o escritório enviou há ${a.horas}h` : 'ainda não confirmou a contratação do escritório';
  return `Olá! O cliente ${a.cliente || 'deste pedido'} (${a.numero}) ${desde}. Sem o SIM dele a indicação não segue para o advogado. Por favor, fale com o cliente, explique que o escritório DEXSATA é parceiro de vocês e peça que ele responda à nossa mensagem.`;
}
function textoDosDocumentos(g) {
  if (!g) return 'Olá! Ainda não recebemos os documentos pendentes deste pedido. Por favor, enviem pelo Portal do Parceiro.';
  if (g.tipo === 'diligencia') return `Olá! A diligência "${g.titulo}" do cliente ${g.cliente || g.numero} ${venceTexto(g.vence, painel.hoje)} e ainda faltam itens. Por favor, enviem o que foi pedido pelo Portal do Parceiro.`;
  const motivo = g.etapa.startsWith('Devolvida') ? 'foi devolvido para complementar documentos' : 'foi aprovado e aguarda os documentos para seguir ao advogado';
  return `Olá! O pedido ${g.numero} (${g.cliente || 'cliente'}) ${motivo} há ${dias(g.dias)}, e ainda não recebemos o que falta. Por favor, enviem pelo Portal do Parceiro.`;
}

async function avisarParceira(casoId, assunto, g) {
  const a = assunto === 'anuencia' ? achar('anuencias', casoId) : null, x = a || g || {};
  const quem = x.parceira || 'a parceira';
  const r = await DX.perguntar(assunto === 'anuencia' ? 'Avisar parceira' : 'Cobrar documentos da parceira', [
    { nome: 'texto', rotulo: `Mensagem para ${quem}`, tipo: 'area', valor: a ? textoDoAviso(a) : textoDosDocumentos(g), obrigatorio: true, min: 10, max: 1000, linhas: 6 },
  ], {
    botao: 'Enviar à parceira',
    texto: `${DX.juntarTexto([x.numero, x.cliente], ' · ') || 'Pedido'}. A mensagem aparece para a parceira no Portal do Parceiro, na conversa do pedido, e fica no histórico do cliente.`,
    enviar: (v) => DX.api('/api/anuencias/avisar-parceira', { id: casoId, assunto, texto: v.texto }),
  });
  if (!r) return;
  DX.aviso('Mensagem enviada à parceira pelo Portal.');
  await DX.recarregar();
}

async function registrarResposta(id) {
  const a = achar('anuencias', id);
  if (!a) return;
  let feito = null;
  const opcoes = [{ valor: 'sim', rotulo: '1 - SIM', sub: 'autoriza a ação: o pedido segue' }];
  if (!a.nao) opcoes.push({ valor: 'nao', rotulo: '2 - NÃO', sub: 'o pedido para e a parceira é avisada' });
  const r = await DX.perguntar('Registrar resposta do cliente', [
    { nome: 'resposta', rotulo: 'O que o cliente respondeu', tipo: 'escolha', obrigatorio: true, opcoes, valor: a.nao ? 'sim' : '' },
    { nome: 'como', rotulo: 'Como o cliente respondeu', tipo: 'area', max: 1000, linhas: 3, dica: 'Por onde, quando e com que palavras. Ex.: respondeu "1" no WhatsApp do escritório às 9h12; print salvo na pasta.', ajuda: 'Obrigatório no SIM (pelo menos 10 caracteres): é a prova da contratação e fica no histórico.' },
  ], {
    botao: 'Registrar resposta',
    texto: DX.juntarTexto([a.numero, a.cliente, a.parceira], ' · '),
    enviar: async (v) => {
      if (v.resposta === 'sim' && String(v.como || '').trim().length < 10) throw new Error('No SIM, descreva como o cliente respondeu (pelo menos 10 caracteres).');
      feito = await DX.api('/api/anuencias/anuencia', { id: a.id, resposta: v.resposta, como: v.como });
    },
  });
  if (!r) return;
  DX.aviso(r.resposta === 'sim' ? `Anuência registrada: o pedido seguiu para "${feito.etapa}".` : 'Resposta NÃO registrada.');
  pendencias(feito);
  await DX.recarregar();
}

/* follow-up atrasado e parcela de acordo: aviso a quem cuida */

async function cobrarComercial(id) {
  const l = achar('followups', id);
  if (!l) return;
  const marcado = l.hora ? `${fmt.data(l.quando)} às ${fmt.hora(l.quando)}` : fmt.data(l.dia);
  const r = await DX.perguntar(l.comercial ? 'Cobrar comercial' : 'Cobrar responsável', [
    { nome: 'texto', rotulo: `Mensagem para ${l.responsavel || 'o responsável'}`, tipo: 'area', obrigatorio: true, min: 10, max: MAX_AVISO, linhas: 4,
      valor: `O follow-up "${l.oque}"${l.cliente ? ` com ${l.cliente}` : ''} estava marcado para ${marcado}. Por favor, faça hoje e conclua na agenda de follow-up.` },
  ], {
    botao: 'Enviar aviso',
    texto: `O aviso aparece para ${l.responsavel || 'o responsável'} nas telas do CRM${l.casoId ? ' e a cobrança fica no histórico do cliente' : ''}.`,
    enviar: (v) => DX.api('/api/anuencias/cobrar-comercial', { id: l.id, texto: v.texto }),
  });
  if (!r) return;
  DX.aviso(`Aviso enviado a ${l.responsavel || 'o responsável'}.`);
  await DX.recarregar();
}

async function avisarAdvogado(id) {
  const f = achar('cobrancas', id);
  if (!f) return;
  if (!f.advogadoId) { DX.aviso('O caso desta parcela está sem advogado responsável: veja em Acordos e repasses.', true); return; }
  const r = await DX.perguntar(`Avisar ${f.advogado}`, [
    { nome: 'texto', rotulo: 'Mensagem', tipo: 'area', obrigatorio: true, min: 10, max: MAX_AVISO, linhas: 4,
      valor: `A parcela ${f.parcela || ''} do acordo de ${f.cliente || 'cliente'}${f.reclamada ? ` com ${f.reclamada}` : ''}, de ${fmt.dinheiro(f.valor)}, venceu em ${fmt.data(f.vence)} e não foi paga. Por favor, verifique com a reclamada e, se for o caso, peça o cumprimento do acordo.`.replace('parcela  do', 'parcela do') },
  ], {
    botao: 'Enviar aviso',
    texto: `${DX.juntarTexto([f.numeroCaso, f.cliente], ' · ') || 'Parcela de acordo'}. O aviso aparece para ${f.advogado} nas telas do CRM e fica no histórico do cliente.`,
    enviar: (v) => DX.api('/api/anuencias/avisar-advogado', { id: f.id, texto: v.texto }),
  });
  if (!r) return;
  DX.aviso(`Aviso enviado a ${f.advogado}.`);
  await DX.recarregar();
}

/* cobrança à parceira e novo aceite dos termos: feitos por fora do CRM, marcados aqui */

function contatos(email, whats, campo, assunto) {
  const fone = DX.eu.demo ? '' : whats || '';
  return H`<div class="anuencias-contatos">
    ${ui.botao({ rotulo: 'Copiar texto', icone: 'copiar', acao: 'anuencias.copiar', dados: { campo } })}
    <a class="dx-bt verde" href="https://wa.me/${fone}" target="_blank" rel="noopener noreferrer" data-a="anuencias.whats" data-fone="${fone}" data-campo="${campo}">${ui.icone('externo')}<span>WhatsApp do financeiro</span></a>
    ${email ? H`<a class="dx-bt" href="mailto:${DX.eu.demo ? '' : paraMailto(email)}" data-a="anuencias.email" data-email="${DX.eu.demo ? '' : email}" data-assunto="${assunto}" data-campo="${campo}">${ui.icone('externo')}<span>E-mail do financeiro</span></a>` : ''}
  </div>
  ${DX.eu.demo && (email || whats) ? ui.nota('Dados de exemplo: os contatos da parceira são fictícios, então o WhatsApp e o e-mail abrem sem destinatário.', 'cinza') : ''}
  ${!email && !whats ? ui.nota('A parceira não tem WhatsApp nem e-mail do financeiro no cadastro: o link do WhatsApp abre sem destinatário.', 'cinza') : ''}`;
}
function marcarPeloModal(item, rotulo, nota) {
  if (!item) return ui.nota('Esta cobrança não está na agenda do período: para marcar a providência, abra a agenda do mês.', 'cinza');
  if (item.feito) return ui.nota(`Providência já marcada como feita por ${item.feito.por || 'alguém da equipe'} em ${fmt.dataHora(item.feito.em)}.`, 'verde');
  return ui.botao({ rotulo, tipo: 'primario', icone: 'check', acao: 'anuencias.marcarNota', dados: { chave: item.chave, nota } });
}
DX.acao('anuencias.marcarNota', async ({ chave, nota }) => {
  const r = await DX.api('/api/anuencias/providencia', { chave, feito: true, nota });
  DX.fecharModal();
  DX.aviso('Providência marcada como feita.');
  pendencias(r);
  await DX.recarregar();
});

function cobrarFatura(id) {
  const f = achar('cobrancas', id);
  if (!f) return;
  const p = painel.parametros, item = itemDaAcao('fatura', id), e = f.encargos;
  const contato = f.contato || {};
  const texto = `Olá! A fatura "${f.titulo}", de ${fmt.dinheiro(f.valor)}, com vencimento em ${fmt.data(f.vence)}, está em aberto há ${dias(f.dias)}.${e ? ` Com multa e juros, o valor atualizado é ${fmt.dinheiro(e.total)}.` : ''} Por favor, regularizem o pagamento ou nos enviem o comprovante. Equipe DEXSATA.`;
  DX.modal('Cobrar ou suspender', H`<div class="dx-pilha anuencias-texto">
    ${ui.fatos([
      { rotulo: 'Fatura', valor: f.titulo, sub: f.tipo },
      { rotulo: 'Parceira', valor: f.empresa || f.cliente || 'Sem empresa', sub: f.sitPortal ? `Portal: ${f.sitPortal}` : '' },
      { rotulo: 'Valor', valor: fmt.dinheiro(f.valor), sub: `venceu em ${fmt.data(f.vence)} · ${dias(f.dias)} em atraso` },
      { rotulo: 'Multa e juros', valor: e ? fmt.dinheiro(e.total) : `${p.multaPct == null ? '[MULTA]' : fmt.pct(p.multaPct, 2)} + ${p.jurosDiaPct == null ? '[JUROS]' : fmt.pct(p.jurosDiaPct, 3)} ao dia`, sub: e ? `multa ${fmt.dinheiro(e.multa)} · juros ${fmt.dinheiro(e.juros)}` : 'definidos pela diretoria em Parâmetros' },
    ])}
    ${ui.naoConectado('asaas', 'Boleto, segunda via e régua de cobrança automática dependem do Asaas, que ainda não está conectado. Enquanto isso, cobre a parceira pelo contato do financeiro dela e marque a providência como feita.')}
    ${ui.campo({ id: 'anuencias-cobranca-texto', rotulo: 'Mensagem de cobrança', nome: 'texto', tipo: 'area', valor: texto, linhas: 6 })}
    ${contatos(contato.email, contato.whats, 'anuencias-cobranca-texto', `Fatura em aberto · ${f.titulo}`)}
    ${ui.nota(H`Suspender a parceira no Portal é decisão do financeiro e da diretoria, em ${H`<a href="${DX.rota('faturas')}">Faturas e cobrança</a>`}.`, 'cinza')}
    <div class="dx-modal-pe">${marcarPeloModal(item, 'Marquei como cobrada', 'Cobrança enviada à parceira por fora do CRM.')}</div>
  </div>`, { largura: 'grande' });
}

function pedirAceite(i) {
  const e = i.empresa || {}, venceu = e.termosVenc < painel.hoje;
  const texto = `Olá! Os termos de conformidade da ${e.nome} com o escritório DEXSATA ${venceu ? 'venceram' : 'vencem'} em ${fmt.data(e.termosVenc)}. Para continuar enviando indicações, entrem no Portal do Parceiro e aceitem a versão atual dos termos. Qualquer dúvida, estamos à disposição.`;
  DX.modal('Pedir novo aceite', H`<div class="dx-pilha anuencias-texto">
    ${ui.fatos([{ rotulo: 'Parceira', valor: e.nome }, { rotulo: venceu ? 'Termos venceram em' : 'Termos vencem em', valor: fmt.data(e.termosVenc) }])}
    ${ui.nota('O aceite é feito pela própria parceira, no Portal do Parceiro. Peça o novo aceite pelo contato dela e marque a providência como feita.', 'azul')}
    ${ui.campo({ id: 'anuencias-termos-texto', rotulo: 'Mensagem para a parceira', nome: 'texto', tipo: 'area', valor: texto, linhas: 5 })}
    ${contatos(e.email, e.whats, 'anuencias-termos-texto', 'Termos de conformidade DEXSATA')}
    <div class="dx-modal-pe">${marcarPeloModal(i, 'Marquei como pedido', 'Novo aceite pedido à parceira por fora do CRM.')}</div>
  </div>`, { largura: 'grande' });
}

/* chamados das parceiras */

async function abrirChamado(id) {
  const { chamado: h, conversa } = await DX.api(DX.url('/api/anuencias/chamado', { id }));
  const aberto = h.etapaTipo === 'A';
  DX.modal(`Chamado ${h.numero}`, H`<div class="dx-pilha">
    ${ui.fatos([
      { rotulo: 'Parceira', valor: h.empresa, sub: h.abertoPor },
      { rotulo: 'Assunto', valor: h.assunto, sub: h.destino },
      { rotulo: 'Aberto em', valor: fmt.dataHora(h.abertoEm), sub: h.etapa },
      h.casoId ? { rotulo: 'Caso', valor: h.numeroCaso || `#${h.casoId}`, sub: h.cliente } : null,
    ])}
    ${ui.conversa((conversa || []).map((m) => ({ de: m.de === 'parceira' ? 'cliente' : 'humano', texto: m.texto, quando: m.quando, quem: m.quem })), { altura: 280, rotulo: 'Conversa do chamado', vazio: 'Nenhuma mensagem neste chamado.' })}
    ${aberto ? H`<form class="dx-pilha" data-f="anuencias.responder" data-dx-confere novalidate>
      ${ui.campo({ tipo: 'oculto', nome: 'id', valor: h.id })}
      ${ui.campo({ nome: 'texto', rotulo: 'Resposta para a parceira', tipo: 'area', obrigatorio: true, min: 2, max: 4000, linhas: 3, ajuda: 'A parceira lê no Portal do Parceiro.' })}
      <div class="dx-modal-pe">
        ${ui.botao({ rotulo: 'Marcar como resolvido', acao: 'anuencias.resolver', dados: { id: h.id }, confirma: `Marcar o chamado ${h.numero} como resolvido? Ele sai da lista de abertos.` })}
        ${ui.botao({ rotulo: 'Enviar resposta', tipo: 'primario', enviar: true })}
      </div>
    </form>` : ui.nota('Este chamado já foi encerrado.', 'cinza')}
  </div>`, { largura: 'grande' });
}
DX.form('anuencias.responder', async (v) => {
  await DX.api('/api/anuencias/responder-chamado', { id: v.id, texto: v.texto });
  DX.fecharModal();
  DX.aviso('Resposta enviada à parceira pelo Portal.');
  await DX.recarregar();
});
DX.acao('anuencias.resolver', async ({ id }) => {
  await DX.api('/api/anuencias/resolver-chamado', { id });
  DX.fecharModal();
  DX.aviso('Chamado marcado como resolvido.');
  await DX.recarregar();
});
})();
