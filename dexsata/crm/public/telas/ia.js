/*
 * CRM DEXSATA — módulo "ia": #ia (IA Caroline · WhatsApp) e #simulacao (Simulação de conversa, página 24 do layout).
 * A conversa aberta segue as páginas 13 e 19; o bloco "Pedidos aguardando anuência" e a simulação, a página 24.
 * Só fala com /api/ia/….
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui, fmt = DX.fmt;

DX.css(`
.ia-painel { display: grid; grid-template-columns: minmax(280px, 4fr) minmax(0, 7fr); gap: var(--dx-vao); align-items: start; }
.ia-filtros { display: grid; gap: 8px; margin-bottom: 14px; }
.ia-fila { position: relative; display: grid; gap: 8px; max-height: 660px; margin: -4px; padding: 4px; overflow-y: auto; scrollbar-width: thin; }
.ia-linha { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 4px 10px; }
.ia-corte { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
.ia-botoes { display: grid; gap: 8px; }
.ia-pedidos { display: grid; gap: 10px; align-content: start; }
.ia-pedidos .dx-ficha.com-acoes > .dx-ficha-t { flex-basis: 100%; }
/* como no cartão da página 24: o tom fica na moldura e na etiqueta; as linhas do pedido são texto comum */
:is(.ia-pedidos, .ia-sim-pedido) .dx-ficha.tom p { color: #475467; }
.ia-sim-pedido .dx-ficha small { margin-top: 3px; color: #475467; font-size: 13px; }
.ia-regua { padding: 14px 16px; border-radius: 10px; background: #f5f7fa; }
.ia-regua h3 { margin: 0 0 10px; color: var(--nv); font-size: 13.5px; }
.ia-msg1 textarea { min-height: 300px; font-size: 13.5px; }

.ia-sim-par { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: var(--dx-vao); align-items: start; }
.ia-sim-lado { position: sticky; top: 12px; }
.ia-fone { padding: 13px; border-radius: 36px; background: #0b1b3f; box-shadow: 0 10px 30px rgba(11, 27, 63, .18); }
.ia-fone-tela { overflow: hidden; border-radius: 24px; background: #efe9de; }
.ia-fone-cab { display: flex; align-items: center; gap: 12px; padding: 12px 16px; background: #075e54; color: #fff; }
.ia-fone-cab img { flex: none; width: 38px; height: 38px; border-radius: 50%; }
.ia-fone-cab b { display: block; font-size: 15px; line-height: 1.25; }
.ia-fone-cab small { display: block; font-size: 12px; line-height: 1.3; opacity: .92; }
.ia-fone .dx-conversa { max-height: none; min-height: 120px; padding: 12px 12px 16px; overflow: visible; border: 0; border-radius: 0; }
.ia-fone .dx-vazio { border: 0; background: none; }
.ia-fone .dx-balao { max-width: 90%; }
.ia-fone .dx-msg.de-ia .dx-balao { width: 90%; }
/* na página 24 o aviso do CRM dentro do telefone e a regra do cabeçalho cabem numa linha só */
.ia-fone .dx-msg.de-sistema > span { max-width: 94%; }
.dx-cab-sub:has(.ia-sim-regra) { max-width: none; }
.ia-sim-tempo .dx-tempo.linhas > li { grid-template-columns: 76px minmax(0, 1fr); padding: 5px 0; border-bottom: 0; }
.ia-sim-tempo .dx-tempo-q { padding-top: 10px; color: var(--nv); font-weight: 700; }
.ia-sim-tempo .dx-tempo-c { padding: 9px 13px 10px; border: 1px solid var(--ln); border-radius: 10px; background: #fff; }
.ia-sim-tempo li.tom .dx-tempo-c { background: var(--t1); border-color: var(--t3); }
/* na página 24 o título do marco é sempre escuro (a cor fica na caixa); o seletor repete o da base para valer sobre ele */
.ia-sim-tempo .dx-tempo.linhas > li.tom .dx-tempo-c b { color: var(--nv); }
.ia-sim-agora .dx-tempo-c { box-shadow: 0 0 0 2px var(--az); }
.ia-sim-depois { opacity: .38; }
.ia-sim-tempo + .dx-fatos { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--ln2); }
.ia-sim-passos { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; padding: 8px 12px; border: 1px solid var(--ln); border-radius: 12px; background: #fff; }
.ia-sim-passos > b { margin-right: auto; color: var(--nv); font-size: 13px; }
.ia-sim-n { min-width: 92px; text-align: center; }
.ia-sim-pedido { display: grid; gap: 14px; }
@container tela (max-width: 720px) {
  .ia-painel { grid-template-columns: minmax(0, 1fr); }
  /* numa coluna só, o cartão do CRM sobe para antes do telefone e os botões de passo acompanham a rolagem da conversa;
     coluna flexível e não grade: item de grade fica preso só à própria linha em alguns navegadores */
  .ia-sim-par { display: flex; flex-direction: column; align-items: stretch; }
  .ia-sim-lado { display: contents; }
  .ia-sim-lado > .ia-sim-passos { position: sticky; top: 8px; z-index: 2; order: -2; margin-bottom: 0; box-shadow: 0 4px 14px rgba(15, 29, 58, .12); }
  .ia-sim-lado > .dx-cartao { order: -1; }
}
`);

const ESTADOS = {
  aguarda_humano: { rotulo: 'Aguardando humano', tom: 'vermelho' },
  humano: { rotulo: 'Com a equipe', tom: 'azul' },
  ativa: { rotulo: 'Com a IA', tom: 'verde' },
  encerrada: { rotulo: 'Encerradas', tom: 'cinza' },
};
const QUEM = { cliente: 'Cliente', humano: 'Equipe', sistema: 'CRM' };
const ROTA_DA_PASTA = { 'Indicações': 'pasta', 'Trabalhista': 'trabalhista' };
// Quem registra a anuência (tabela de transições do contrato): é para esses perfis que o bloco de pedidos aparece em #ia.
const CUIDA_DA_ANUENCIA = ['diretor', 'coord_adm', 'coord_tecnico'];
const SEM_WHATSAPP = 'O WhatsApp não está conectado: a resposta fica registrada aqui e no histórico do caso, mas não chega ao cliente. Envie também pelo WhatsApp do escritório.';

let painel = null;                      // última resposta de /api/ia/painel: os manipuladores leem daqui o item clicado

const horas = (n) => (n == null ? '[N]h' : `${n}h`);

// A régua da página 24: vale igual para o bloco de pedidos (#ia) e para a simulação.
function regua(p, feitos) {
  const feito = (marco, texto) => (feitos && feitos.has(marco) ? H`${texto} ${ui.chip(`enviado ${fmt.dataHora(feitos.get(marco))}`, 'verde')}` : texto);
  const lembretes = (p.lembretesH || []).map((h, i) => ({ quando: horas(h), texto: feito(horas(h), `Lembrete ${i + 1} ao cliente`) }));
  return ui.linhaTempo(lembretes.concat([
    { quando: horas(p.avisoH), texto: 'Aviso à parceira para contatar o cliente', tom: 'laranja' },
    { quando: 'NÃO', texto: 'Parceira avisada; pedido segue pendente até ser esclarecido ou cancelado por ela', tom: 'vermelho' },
  ]), { modo: 'regua' });
}

/* ───────────── #ia · IA Caroline · WhatsApp ───────────── */

const ligado = () => DX.conexao('whatsapp');

function estadoDaConexao(d) {
  if (ligado()) return ui.nota('WhatsApp conectado: as IAs respondem os clientes e as conversas chegam nesta fila.', 'verde');
  const aMao = d.anuencias
    ? 'O que já funciona à mão, no bloco "Pedidos aguardando anuência": montar a mensagem 1 com os nomes para enviar pelo WhatsApp do escritório, registrar os lembretes, avisar a parceira pelo Portal e registrar a resposta do cliente.'
    : 'Enquanto isso, fale com o cliente pelo WhatsApp do escritório e anote na pasta dele o que foi combinado.';
  return ui.naoConectado('whatsapp', H`Para a IA Caroline e a IA Fernanda conversarem com os clientes faltam três coisas: um número de WhatsApp Business do escritório, um provedor de API do WhatsApp contratado e a ligação desse provedor com o CRM. Até lá nenhuma mensagem sai sozinha. ${aMao}${DX.eu.demo ? ' As conversas abaixo são dados de exemplo: mostram como a fila fica com a integração ligada.' : ''}`,
    { acoes: ui.botao({ rotulo: 'Ver a simulação de conversa', icone: 'play', pequeno: true, href: DX.rota('simulacao') }) });
}

function chipDoEstado(c) {
  if (c.estado === 'aguarda_humano') return ui.chip(c.aguardaDesde ? `Aguardando ${fmt.ha(c.aguardaDesde)}` : 'Aguardando humano', 'vermelho');
  if (c.estado === 'humano') return ui.chip(c.minha ? 'Com você' : `Com ${c.assumidaPorNome || 'a equipe'}`, 'azul');
  if (c.estado === 'encerrada') return ui.chip('Encerrada', 'cinza');
  return ui.chip('Com a IA', 'verde');
}

function itemDaFila(c, abertaId) {
  const u = c.ultima, quando = (u && u.quando) || c.atualizadoEm;
  return ui.ficha({
    titulo: H`<span class="ia-linha"><span>${c.cliente || 'Cliente sem nome'}</span>${chipDoEstado(c)}</span>`,
    texto: u ? H`<span class="ia-corte">${u.de === 'ia' ? c.iaNome : QUEM[u.de] || 'CRM'}: ${u.texto}</span>` : 'Sem mensagens ainda.',
    rodape: DX.juntar([c.iaNome, quando ? fmt.dataHora(quando) : ''], ' · '),
    tom: String(c.id) === String(abertaId) ? 'azul' : c.estado === 'aguarda_humano' ? 'vermelho' : null,
    acao: 'ia.abrir', dados: { id: c.id },
  });
}

function cartaoDaFila(d) {
  const f = d.filtros || {}, n = d.contagem || { ia: {}, estado: {} }, lista = d.conversas || [];
  if (!n.total) {
    return ui.cartao({ titulo: 'Fila de conversas', corpo: ui.vazio('As conversas da IA Caroline (clientes das indicações) e da IA Fernanda (leads trabalhistas) aparecem aqui quando o WhatsApp estiver conectado. Quem pede para falar com uma pessoa sobe para o topo, como "Aguardando humano".', { titulo: 'Nenhuma conversa ainda', icone: 'conversa' }) });
  }
  const porIa = ui.pilulas([
    { id: '', rotulo: 'Todas', selo: n.ia.todas },
    { id: 'caroline', rotulo: 'Caroline', selo: n.ia.caroline || 0 },
    { id: 'fernanda', rotulo: 'Fernanda', selo: n.ia.fernanda || 0 },
  ], f.ia || '', 'ia.filtro.ia', { rotulo: 'Filtrar por IA' });
  const porEstado = ui.pilulas([{ id: '', rotulo: 'Todos os estados' }].concat(Object.keys(ESTADOS).map((k) => ({
    id: k, rotulo: ESTADOS[k].rotulo, selo: n.estado[k] || 0, tom: k === 'aguarda_humano' && n.estado[k] ? 'vermelho' : null,
  }))), f.estado || '', 'ia.filtro.estado', { rotulo: 'Filtrar por estado' });
  const abertaId = d.aberta ? d.aberta.id : '';
  return ui.cartao({
    titulo: 'Fila de conversas',
    sub: 'Quem aguarda uma pessoa vem primeiro.',
    corpo: H`<div class="ia-filtros">${porIa}${porEstado}</div>${lista.length
      ? H`<div class="ia-fila">${lista.map((c) => itemDaFila(c, abertaId))}</div>${d.foraDaFila ? H`<p class="dx-mt dx-pq">E mais ${fmt.plural(d.foraDaFila, 'conversa')} fora desta lista: use os filtros para chegar a elas.</p>` : ''}`
      : ui.vazio('Nenhuma conversa com este filtro. Troque a IA ou o estado para ver as outras.', { icone: 'filtro' })}`,
  });
}

function cartaoDaConversa(d) {
  const a = d.aberta;
  if (!a) {
    return ui.cartao({ titulo: 'Conversa', corpo: ui.vazio((d.conversas || []).length
      ? 'Escolha uma conversa da fila para ler as mensagens, assumir o atendimento ou devolver à IA.'
      : 'A conversa escolhida na fila abre aqui, com as mensagens e os botões "Assumir conversa (pausa a IA)" e "Devolver à IA".', { icone: 'conversa' }) });
  }
  const pode = a.pode || {};
  let sub = 'A IA está conduzindo esta conversa.';
  if (a.estado === 'aguarda_humano') sub = H`<b class="dx-cor t-vermelho">Cliente pediu atendimento${a.aguardaDesde ? ` · aguardando ${fmt.ha(a.aguardaDesde)}` : ''}</b>`;
  else if (a.estado === 'humano') sub = `${a.minha ? 'Com você' : `Com ${a.assumidaPorNome || 'outra pessoa'}`}${a.assumidaEm ? ` desde ${fmt.dataHora(a.assumidaEm)}` : ''} · a IA está em pausa`;
  else if (a.estado === 'encerrada') sub = 'Conversa encerrada: a IA não responde mais aqui.';
  // Botão desligado diz por quê (o servidor recusaria o pedido do mesmo jeito).
  const semAssumir = pode.assumir ? null : a.estado === 'encerrada' ? 'Conversa encerrada: não há o que assumir.' : a.minha ? 'Você já conduz esta conversa.' : `Esta conversa já está com ${a.assumidaPorNome || 'outra pessoa'}.`;
  const semDevolver = pode.devolver ? null
    : a.estado === 'humano' ? `Só ${a.assumidaPorNome || 'quem assumiu'} ou a coordenação devolve esta conversa.`
      : a.estado === 'encerrada' ? 'Conversa encerrada: a IA não responde mais aqui.'
        : a.estado === 'aguarda_humano' ? 'Ninguém assumiu esta conversa ainda: não há o que devolver.' : 'A conversa já está com a IA.';
  const rota = a.caso && ROTA_DA_PASTA[a.caso.funil];
  const fatos = ui.fila([
    H`<b>${a.cliente || 'Cliente sem nome'}</b>`,
    a.telefone ? ui.chip(fmt.telefone(a.telefone)) : null,
    a.caso && a.caso.numero ? ui.chip(a.caso.numero, 'azul') : null,
    a.caso && a.caso.etapa ? ui.chip(a.caso.etapa) : null,
    a.caso && a.caso.advogado ? ui.chip(a.caso.advogado) : null,
  ]);
  const mensagens = (a.mensagens || []).map((m) => ({ de: m.de, texto: m.texto, quando: m.quando, quem: m.de === 'humano' ? 'Equipe DEXSATA' : '' }));
  const resposta = !pode.responder ? '' : H`<form data-f="ia.responder" class="dx-pilha">
    ${ui.campo({ tipo: 'oculto', nome: 'id', valor: a.id })}
    ${ui.campo({ rotulo: 'Responder ao cliente', nome: 'texto', tipo: 'area', obrigatorio: true, max: 4000, linhas: 3, dica: 'Escreva a resposta…' })}
    ${ligado() ? '' : ui.nota(SEM_WHATSAPP, 'laranja')}
    ${ui.fila([ui.botao({ rotulo: ligado() ? 'Enviar resposta' : 'Registrar resposta', tipo: 'primario', icone: 'enviar', enviar: true })], { fim: true })}
  </form>`;
  return ui.cartao({
    id: 'ia-aberta',
    titulo: `${a.iaNome} · conversa`,
    sub,
    acoes: rota ? ui.botao({ rotulo: 'Abrir a pasta', icone: 'pasta', pequeno: true, href: DX.rota(rota, a.caso.id) }) : null,
    corpo: ui.pilha([
      fatos,
      ui.conversa(mensagens, { rotulo: `Conversa com ${a.cliente || 'o cliente'}`, vazio: 'Esta conversa ainda não tem mensagens.' }),
      resposta,
      H`<div class="ia-botoes">
        ${ui.botao({ rotulo: 'Assumir conversa (pausa a IA)', tipo: 'primario', largo: true, acao: 'ia.assumir', dados: { id: a.id }, desabilitado: !pode.assumir, titulo: semAssumir })}
        ${ui.botao({ rotulo: 'Devolver à IA', largo: true, acao: 'ia.devolver', dados: { id: a.id }, desabilitado: !pode.devolver, titulo: semDevolver, confirma: 'Devolver esta conversa à IA? Ela volta a responder o cliente sozinha.' })}
      </div>`,
      H`<p class="dx-mt dx-pq">${a.ia === 'fernanda' ? 'A IA não avalia chances de ganho nem promete valores. ' : ''}Enquanto você conduz, a IA não responde. Tudo fica no histórico.</p>`,
    ]),
  });
}

// O pedido que respondeu NÃO fica no bloco até o cliente esclarecer (o SIM ainda vale) ou a parceira pedir o cancelamento.
function fichaDaAnuencia(i) {
  const chip = i.nao ? ui.chip('Cliente respondeu NÃO · aguardando esclarecimento', 'vermelho')
    : i.msg1Em ? ui.chip(`Aguardando anuência · ${i.horas}h`, i.tom || 'laranja') : ui.chip(`Mensagem 1 não enviada · pedido há ${i.horas}h`, 'vermelho');
  const conversa = i.conversa || null;
  return ui.ficha({
    titulo: H`<span class="ia-linha"><span>${i.numero} · ${i.cliente || 'Cliente sem nome'}</span>${chip}</span>`,
    texto: DX.juntar([
      i.nao ? (i.respondeuEm ? `Respondeu NÃO ${fmt.dataHora(i.respondeuEm)}` : 'Respondeu NÃO') : '',
      i.msg1Em ? `Mensagem 1 enviada ${fmt.dataHora(i.msg1Em)}` : i.nao ? '' : 'Mensagem 1 ainda não enviada',
      i.lembretes ? fmt.plural(i.lembretes, 'lembrete') : '',
      i.avisadaEm ? `parceira avisada ${fmt.dataHora(i.avisadaEm)}` : '',
      conversa && conversa.estado === 'aguarda_humano' ? 'cliente pediu atendimento' : '',
    ], ' · '),
    rodape: DX.juntar([i.parceira || 'Sem empresa parceira', i.tese, i.proximo ? `Próximo passo: ${i.proximo}` : ''], ' · '),
    tom: i.nao ? 'vermelho' : 'laranja',
    acoes: [
      i.nao ? null : ui.botao({ rotulo: i.msg1Em ? 'Reenviar mensagem 1' : 'Enviar mensagem 1', pequeno: true, acao: 'ia.msg1', dados: { id: i.id } }),
      ui.botao({ rotulo: 'Avisar parceira agora', pequeno: true, acao: 'ia.avisar', dados: { id: i.id }, desabilitado: !i.parceira, titulo: i.parceira ? null : 'Pedido sem empresa parceira: não há quem avisar pelo Portal.' }),
      ui.botao({ rotulo: 'Registrar resposta do cliente', pequeno: true, tipo: 'primario', acao: 'ia.resposta', dados: { id: i.id } }),
      conversa ? ui.botao({ rotulo: 'Ver conversa', pequeno: true, tipo: 'texto', acao: 'ia.abrir', dados: { id: conversa.id, subir: true } }) : null,
    ],
  });
}

function cartaoDasAnuencias(a) {
  const itens = a.itens || [];
  const lado = H`<div class="ia-regua"><h3>Régua da anuência</h3>${regua(a)}<p class="dx-mt dx-pq">Sem o WhatsApp conectado os lembretes não saem sozinhos: use "Reenviar mensagem 1" e marque como enviada.</p></div>`;
  return ui.cartao({
    id: 'ia-anuencias',
    titulo: 'Pedidos aguardando anuência',
    sub: 'Nada é protocolado sem a anuência expressa do cliente. Estes pedidos não aparecem para nenhum advogado até o cliente responder SIM.',
    acoes: ui.chip(fmt.plural(itens.length, 'pedido'), itens.length ? 'laranja' : 'cinza'),
    corpo: ui.duas(
      itens.length ? H`<div class="ia-pedidos">${itens.map(fichaDaAnuencia)}</div>` : ui.vazio('Quando uma parceira envia uma indicação pelo Portal, o pedido fica aqui até o cliente responder SIM, com as horas de espera e os lembretes; quem responde NÃO continua aqui até esclarecer. Sem a integração do WhatsApp, a mensagem 1 é enviada à mão: o CRM monta o texto com os nomes.', { titulo: 'Nenhum pedido aguardando anuência', icone: 'documento' }),
      lado, { estreita: true }),
  });
}

function telaIa(d) {
  return H`${ui.cabecalho({
    sobre: 'Automação',
    titulo: 'IA Caroline · WhatsApp',
    sub: 'Conversas das IAs com os clientes e os pedidos que aguardam a anuência do cliente.',
  })}
  ${estadoDaConexao(d)}
  <div class="ia-painel">${cartaoDaFila(d)}${cartaoDaConversa(d)}</div>
  ${d.anuencias ? cartaoDasAnuencias(d.anuencias) : ''}`;
}

DX.tela('ia', {
  titulo: 'IA Caroline · WhatsApp',
  abrir: async ({ q }) => {
    painel = await DX.api(DX.url('/api/ia/painel', { ia: q.ia, estado: q.estado, conversa: q.conversa }));
    return telaIa(painel);
  },
});

// Filtro e conversa aberta ficam no endereço (dá para voltar e para mandar o link), sem criar um passo no histórico a cada clique.
function trocar(mudanca) {
  const q = Object.assign({}, (DX.atual() || {}).q, mudanca);
  history.replaceState(null, '', DX.rota('ia', { ia: q.ia, estado: q.estado, conversa: q.conversa }));
  return DX.recarregar();
}
const anuenciaDe = (id) => ((painel && painel.anuencias && painel.anuencias.itens) || []).find((i) => String(i.id) === String(id)) || null;
// "SOL-… · Cliente": pedido sem contato no Bitrix24 não fica com o separador solto. Em texto puro (DX.juntarTexto): vai também
// no meio do texto da pergunta de "Avisar parceira agora", que é texto e não DX.H.
const doPedido = (p) => DX.juntarTexto([p.numero, p.cliente || 'Cliente sem nome'], ' · ');
// O que foi gravado com pendência (o servidor devolve em `avisos`) aparece para a pessoa, não só no registro do servidor.
const pendencias = (r) => ((r && r.avisos) || []).forEach((a) => DX.aviso(a, true));

DX.acao('ia.filtro.ia', ({ id }) => trocar({ ia: id, conversa: '' }));
DX.acao('ia.filtro.estado', ({ id }) => trocar({ estado: id, conversa: '' }));
DX.acao('ia.abrir', async ({ id, subir }) => {
  await trocar({ conversa: id });
  const cartao = subir && document.getElementById('ia-aberta');
  if (cartao) cartao.scrollIntoView({ block: 'start' });
});
DX.acao('ia.assumir', async ({ id }) => {
  await DX.api('/api/ia/assumir', { id });
  DX.aviso('Conversa assumida: a IA está em pausa.');
  await trocar({ conversa: id });
});
DX.acao('ia.devolver', async ({ id }) => {
  await DX.api('/api/ia/devolver', { id });
  DX.aviso('Conversa devolvida à IA.');
  await trocar({ conversa: id });
});
DX.form('ia.responder', async (c) => {
  await DX.api('/api/ia/responder', { id: c.id, texto: c.texto });
  DX.aviso(ligado() ? 'Resposta enviada.' : 'Resposta registrada no histórico. Envie também pelo WhatsApp do escritório.');
  await DX.recarregar();
});

/* mensagem 1: texto para copiar, link do WhatsApp e "Marquei como enviada" */

DX.acao('ia.msg1', async ({ id }) => {
  const m = await DX.api(DX.url('/api/ia/mensagem1', { id }));
  // No modo de exemplo os telefones são fictícios (podem ser de alguém de verdade): o link abre sem destinatário.
  const fone = DX.eu.demo ? '' : m.telefone || '';
  DX.modal(m.reenvio ? 'Reenviar mensagem 1' : 'Enviar mensagem 1', H`<div class="dx-pilha ia-msg1">
    <p><b>${doPedido(m)}</b>${m.telefone ? H` · ${fmt.telefone(m.telefone)}` : ''}${m.msg1Em ? H`<br><span class="dx-mt dx-pq">Mensagem 1 enviada ${fmt.dataHora(m.msg1Em)}${m.lembretes ? ` · ${fmt.plural(m.lembretes, 'lembrete')}` : ''}</span>` : ''}</p>
    ${ui.nota('O envio pelo CRM ainda não existe (WhatsApp não conectado). Copie o texto, envie pelo WhatsApp do escritório e depois marque como enviada: o horário e o lembrete ficam no histórico do caso.', 'laranja')}
    ${ui.campo({ id: 'ia-msg1-texto', rotulo: 'Texto da mensagem 1', nome: 'texto', tipo: 'area', valor: m.texto, linhas: 14, ajuda: (m.conferir || []).length ? `Confira antes de enviar: ${m.conferir.join('; ')}.` : null })}
    ${fone ? '' : ui.nota(m.telefone ? 'Dados de exemplo: o telefone é fictício, então o link do WhatsApp abre sem destinatário.' : 'O cliente está sem telefone no cadastro: o link do WhatsApp abre sem destinatário, para você escolher o contato.', 'cinza')}
    <div class="dx-modal-pe">
      ${ui.botao({ rotulo: 'Copiar texto', icone: 'copiar', acao: 'ia.msg1.copiar' })}
      <a class="dx-bt verde" href="https://wa.me/${fone}" target="_blank" rel="noopener noreferrer" data-a="ia.msg1.whats" data-fone="${fone}">${ui.icone('externo')}<span>Abrir no WhatsApp</span></a>
      ${ui.botao({ rotulo: 'Marquei como enviada', tipo: 'primario', icone: 'check', acao: 'ia.msg1.enviada', dados: { id: m.id, envios: m.envios }, confirma: 'Confirma que a mensagem foi enviada ao cliente pelo WhatsApp do escritório? O registro fica no histórico do caso e não pode ser apagado.' })}
    </div>
  </div>`, { largura: 'grande' });
});
const textoDaMsg1 = () => { const t = document.getElementById('ia-msg1-texto'); return t ? t.value : ''; };
DX.acao('ia.msg1.copiar', async () => {
  const campo = document.getElementById('ia-msg1-texto'), texto = textoDaMsg1();
  let copiou = false;
  // dentro da moldura do Bitrix24 a área de transferência pode estar bloqueada: tenta também pelo campo selecionado
  try { await navigator.clipboard.writeText(texto); copiou = true; } catch (e) { copiou = false; }
  if (!copiou && campo) { campo.focus(); campo.select(); try { copiou = document.execCommand('copy'); } catch (e) { copiou = false; } }
  if (copiou) DX.aviso('Texto copiado.');
  else DX.aviso('Não deu para copiar sozinho: o texto está selecionado, copie com Ctrl+C.', true);
});
// O endereço é montado na hora do clique, com o texto como está no campo (a pessoa pode ter corrigido um nome).
DX.acao('ia.msg1.whats', (dados, el) => {
  el.href = `https://wa.me/${String(dados.fone || '').replace(/\D/g, '')}?text=${encodeURIComponent(textoDaMsg1())}`;
});
DX.acao('ia.msg1.enviada', async ({ id, envios }) => {
  const r = await DX.api('/api/ia/msg1-enviada', { id, envios });
  DX.fecharModal();
  DX.aviso(r.lembretes ? `Envio registrado como lembrete ${r.lembretes}.` : 'Mensagem 1 registrada como enviada.');
  pendencias(r);
  await DX.recarregar();
});

DX.acao('ia.avisar', async ({ id }) => {
  const i = anuenciaDe(id);
  if (!i) return;
  const r = await DX.perguntar('Avisar parceira agora', [
    { nome: 'texto', rotulo: `Mensagem para ${i.parceira || 'a parceira'}`, tipo: 'area', valor: i.aviso || '', obrigatorio: true, min: 10, max: 1000, linhas: 6 },
  ], {
    botao: 'Enviar aviso à parceira',
    texto: `${doPedido(i)}. A mensagem aparece para a parceira no Portal do Parceiro, na conversa deste pedido, e fica no histórico. ${i.nao ? 'O pedido continua pendente até o cliente esclarecer.' : 'O pedido continua aguardando a anuência.'}`,
    enviar: (v) => DX.api('/api/ia/avisar-parceira', { id: i.id, texto: v.texto }),
  });
  if (!r) return;
  DX.aviso('Parceira avisada pelo Portal.');
  await DX.recarregar();
});

DX.acao('ia.resposta', async ({ id }) => {
  const i = anuenciaDe(id);
  if (!i) return;
  let feito = null;
  // Depois do NÃO só falta o SIM: o cliente esclareceu e concordou (o cancelamento é pedido pela parceira, pelo Portal).
  const opcoes = i.nao ? [{ valor: 'sim', rotulo: '1 - SIM', sub: 'o cliente esclareceu e concorda: o pedido segue' }] : [
    { valor: 'sim', rotulo: '1 - SIM', sub: 'autoriza a ação: o pedido segue' },
    { valor: 'nao', rotulo: '2 - NÃO', sub: 'o pedido fica pendente e a parceira é avisada' },
  ];
  const r = await DX.perguntar('Registrar resposta do cliente', [
    { nome: 'resposta', rotulo: i.nao ? 'Nova resposta do cliente' : 'O que o cliente respondeu', tipo: 'escolha', obrigatorio: true, opcoes, valor: i.nao ? 'sim' : undefined },
    { nome: 'como', rotulo: 'Como respondeu', tipo: 'area', max: 1000, linhas: 3, dica: 'Por onde, quando e com que palavras. Ex.: respondeu "1" no WhatsApp do escritório às 9h12; print salvo na pasta.', ajuda: 'Obrigatório no SIM: é a prova da contratação e fica no histórico.' },
  ], {
    botao: 'Registrar resposta',
    texto: i.nao ? `${doPedido(i)}. O NÃO não encerra o pedido: se o cliente esclareceu e concorda, registre o SIM.` : doPedido(i),
    enviar: async (v) => {
      if (v.resposta === 'sim' && String(v.como || '').trim().length < 10) throw new Error('No SIM, descreva como o cliente respondeu (pelo menos 10 caracteres).');
      feito = await DX.api('/api/ia/resposta-cliente', { id: i.id, resposta: v.resposta, como: v.como });
    },
  });
  if (!r) return;
  // Só diz que a parceira foi avisada quando o aviso saiu: se ele falha, o servidor devolve a pendência e é ela que aparece.
  const pendente = ((feito && feito.avisos) || []).length > 0;
  DX.aviso(r.resposta === 'sim' ? `Anuência registrada: o pedido seguiu para "${feito.etapa}".`
    : `Resposta NÃO registrada: o pedido fica pendente até o cliente esclarecer.${i.parceira && !pendente ? ' A parceira foi avisada.' : ''}`);
  pendencias(feito);
  await DX.recarregar();
});

/* ───────────── #simulacao · Simulação de conversa (página 24) ───────────── */

let sim = null;                         // resposta de /api/ia/simulacao
const passoDe = {};                     // cenário → índice do passo aberto

function controles(c, n) {
  const total = c.passos.length, dados = (para) => ({ cenario: c.id, para });
  return H`<div class="ia-sim-passos" role="group" aria-label="Passo a passo · ${c.rotulo}">
    <b>Passo a passo</b>
    ${ui.botao({ rotulo: 'Reiniciar', icone: 'atualizar', pequeno: true, acao: 'ia.sim.passo', dados: dados('reiniciar'), desabilitado: n === 0 })}
    ${ui.botao({ rotulo: 'Voltar', pequeno: true, acao: 'ia.sim.passo', dados: dados('voltar'), desabilitado: n === 0 })}
    <span class="dx-pq dx-mt dx-num ia-sim-n" role="status">Passo ${n + 1} de ${total}</span>
    ${ui.botao({ rotulo: 'Avançar', tipo: 'primario', pequeno: true, acao: 'ia.sim.passo', dados: dados('avancar'), desabilitado: n >= total - 1 })}
  </div>`;
}

// Cenário A: a linha do tempo acende um marco a cada passo (o que ainda não aconteceu fica apagado).
function ladoLinha(c, n) {
  const item = (p) => ({ quando: p.marco, titulo: p.titulo, texto: p.texto, tom: p.tom });
  const completo = n >= c.passos.length - 1;
  const feitos = c.passos.slice(0, completo ? n + 1 : n), depois = c.passos.slice(n + 1);
  return ui.cartao({
    titulo: `O que acontece no CRM · ${c.cliente}`,
    corpo: H`<div class="ia-sim-tempo">
      ${feitos.length ? ui.linhaTempo(feitos.map(item)) : ''}
      ${completo ? '' : H`<div class="ia-sim-agora">${ui.linhaTempo([item(c.passos[n])])}</div>`}
      ${depois.length ? H`<div class="ia-sim-depois" aria-hidden="true">${ui.linhaTempo(depois.map(item))}</div>` : ''}
    </div>${ui.fatos((c.visoes || []).map((v) => ({ rotulo: '', valor: v.titulo, sub: v.texto })))}`,
  });
}

// Cenário B: o pedido como aparece no CRM enquanto o cliente não responde SIM.
function ladoPedido(c, n) {
  const ate = c.passos.slice(0, n + 1), feitos = new Map();
  for (const p of ate) if (p.marco) feitos.set(p.marco, p.quando);
  return ui.cartao({
    titulo: 'No CRM: pedido aguardando anuência',
    corpo: H`<div class="ia-sim-pedido">
      ${ui.ficha({
        titulo: H`<span class="ia-linha"><span>${c.numero} · ${c.cliente}</span>${ui.chip(`Aguardando anuência · ${c.passos[n].horas}h`, 'laranja')}</span>`,
        texto: ate.map((p) => (p.comData ? `${p.resumo} ${fmt.dataHora(p.quando)}` : p.resumo)).join(' · '),
        rodape: c.nota,
        tom: 'laranja',
      })}
      ${regua(sim.parametros, feitos)}
      ${ui.fila([
        ui.botao({ rotulo: 'Reenviar mensagem 1', acao: 'ia.sim.botao', dados: { cenario: c.id, qual: 'msg1' } }),
        ui.botao({ rotulo: 'Avisar parceira agora', acao: 'ia.sim.botao', dados: { cenario: c.id, qual: 'avisar' } }),
      ])}
    </div>`,
  });
}

function cenario(c) {
  const n = passoDe[c.id];
  const mensagens = c.passos.slice(0, n + 1).reduce((l, p) => l.concat(p.mensagens || []), []);
  return H`<div class="ia-fone"><div class="ia-fone-tela">
    <div class="ia-fone-cab"><img src="/icone.svg" alt="" width="38" height="38"><div><b>${c.contato}</b><small>${c.rotulo}</small></div></div>
    ${ui.conversa(mensagens, { rotulo: `Conversa simulada · ${c.rotulo}`, vazio: 'A conversa começa quando a IA Caroline envia a mensagem 1. Clique em "Avançar".' })}
  </div></div>
  <div class="ia-sim-lado">${controles(c, n)}${c.tipo === 'pedido' ? ladoPedido(c, n) : ladoLinha(c, n)}</div>`;
}

DX.tela('simulacao', {
  titulo: 'Simulação de conversa',
  abrir: async () => {
    sim = await DX.api('/api/ia/simulacao');
    for (const c of sim.cenarios) passoDe[c.id] = c.passos.length - 1;        // abre com a conversa completa, como no documento
    const temIa = ['diretor', 'coord_adm', 'coord_tecnico', 'advogado'].includes(DX.eu.perfil);
    return H`${ui.cabecalho({
      trilha: [{ rotulo: 'IA Caroline', href: temIa ? DX.rota('ia') : null }, { rotulo: 'Simulação' }],
      titulo: 'Simulação: conversa da IA Caroline com o cliente final',
      sub: H`<span class="ia-sim-regra">Regra: nada é protocolado sem a anuência expressa do cliente. Sem anuência, a indicação fica <b class="dx-cor t-laranja">Aguardando anuência do cliente</b>.</span>`,
    })}
    ${ui.nota(H`<b>Simulação — nenhuma mensagem é enviada e nada é gravado.</b> Os nomes, os números e os horários são do roteiro de exemplo. Use "Reiniciar" e "Avançar" para ver a conversa passo a passo.`, 'laranja')}
    ${sim.cenarios.map((c) => H`<div class="ia-sim-par" id="ia-sim-${c.id}">${cenario(c)}</div>`)}`;
  },
});

DX.acao('ia.sim.passo', ({ cenario: id, para }) => {
  const c = sim && sim.cenarios.find((x) => x.id === id);
  if (!c) return;
  const antes = passoDe[id], ultimo = c.passos.length - 1;
  const n = para === 'reiniciar' ? 0 : Math.max(0, Math.min(ultimo, antes + (para === 'voltar' ? -1 : 1)));
  passoDe[id] = n;
  const par = DX.montar(`#ia-sim-${id}`, cenario(c));
  if (!par) return;
  // o botão clicado foi redesenhado: devolve o foco a ele (ou ao vizinho, se ele ficou desabilitado)
  const botoes = Array.from(par.querySelectorAll('[data-a="ia.sim.passo"]'));
  const foco = botoes.find((b) => b.dataset.para === para && !b.disabled) || botoes.find((b) => !b.disabled);
  if (foco) foco.focus({ preventScroll: true });
  // mostra a primeira mensagem nova do passo (o telefone é comprido: ela pode ter ficado fora da janela)
  const tela = document.getElementById('tela'), baloes = par.querySelectorAll('.dx-conversa-m > .dx-msg');
  const novas = (c.passos[n].mensagens || []).length;
  const alvo = n === 0 || para === 'voltar' || !novas ? par : baloes[Math.max(0, baloes.length - novas)];
  if (!tela || !alvo) return;
  const a = alvo.getBoundingClientRect(), t = tela.getBoundingClientRect();
  if (a.top < t.top + 12 || a.top > t.bottom - 120) tela.scrollTo({ top: tela.scrollTop + a.top - t.top - 16, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
});

// Na simulação os dois botões do cartão não fazem nada de verdade: mostram o que o botão faz no CRM e onde ele fica.
DX.acao('ia.sim.botao', ({ cenario: id, qual }) => {
  const c = sim && sim.cenarios.find((x) => x.id === id);
  if (!c) return;
  const real = CUIDA_DA_ANUENCIA.includes(DX.eu.perfil)
    ? ui.fila([ui.botao({ rotulo: 'Abrir os pedidos aguardando anuência', tipo: 'primario', icone: 'seta', href: DX.rota('ia') })], { fim: true })
    : H`<p class="dx-mt dx-pq">No CRM, quem usa este botão é a diretoria e a coordenação, em "IA Caroline · WhatsApp".</p>`;
  const faixa = ui.nota('Simulação — nenhuma mensagem é enviada e nada é gravado.', 'laranja');
  if (qual === 'msg1') {
    DX.modal('Reenviar mensagem 1 · simulação', H`<div class="dx-pilha">${faixa}
      <p>No CRM, este botão monta a mensagem 1 com os nomes do pedido, para copiar e enviar pelo WhatsApp do escritório, e registra o reenvio como lembrete no histórico. Neste cenário a mensagem completa seria:</p>
      ${ui.conversa([{ de: 'ia', texto: c.mensagem1 }], { altura: 340, rotulo: 'Mensagem 1 completa', comeco: true })}${real}</div>`, { largura: 'media' });
    return;
  }
  DX.modal('Avisar parceira agora · simulação', H`<div class="dx-pilha">${faixa}
    <p>No CRM, este botão envia uma mensagem à ${c.parceira} pelo Portal do Parceiro, pedindo que ela fale com ${c.cliente} e explique a contratação. O aviso fica no histórico e o pedido continua aguardando a anuência: só o SIM do cliente leva a pasta ao advogado.</p>${real}</div>`, { largura: 'media' });
});
})();
