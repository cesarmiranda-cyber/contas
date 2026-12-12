'use strict';
// Dados de exemplo do módulo "ia": as conversas da IA Caroline que a página 24 mostra (cenários A e B) e uma conversa já com a
// equipe, em cima dos casos que crm/demo.js cria. Só acrescenta conversas e mensagens: não cria nem muda negócio nenhum.
const D = require('../dominio');
const { VITRINE } = require('../demo');
const { textos } = require('../modulos/ia');

const HORA = 3600000, MIN = 60000;
const ADVOGADOS = ['Dra. Beatriz Lopes', 'Dr. André Melo'];          // os dois que a mensagem 1 da página 24 cita
const primeiro = (nome) => String(nome || '').trim().split(/\s+/)[0] || '';
// "Crédito Justo Assessoria" → "Crédito Justo", como a IA fala na página 24.
const curta = (empresa) => String(empresa || '').trim().split(/\s+/).slice(0, 2).join(' ');

module.exports = async (s) => {
  const { db, bx } = s, ctx = { bx, db }, agora = s.relogio().getTime();
  const iso = (ms) => new Date(ms).toISOString();
  const comConversa = new Set(db.all('SELECT caso_id FROM ia_conversas WHERE caso_id IS NOT NULL').map((l) => Number(l.caso_id)));

  function conversa(caso, estado, mensagens, quem) {
    if (!mensagens.length || comConversa.has(Number(caso.id))) return 0;
    comConversa.add(Number(caso.id));
    const id = db.ins('ia_conversas', {
      caso_id: caso.id, ia: 'caroline', cliente: caso.cliente, telefone: caso.telefone, estado, aguarda_desde: null,
      assumida_por_id: quem ? quem.id : null, assumida_por_nome: quem ? quem.nome : null, assumida_em: quem ? iso(quem.em) : null,
      atualizado_em: iso(mensagens[mensagens.length - 1][2]),
    });
    for (const [de, texto, quando] of mensagens) db.ins('ia_mensagens', { conversa_id: id, de, texto, quando: iso(quando) });
    return id;
  }
  const msg1 = (caso) => textos.mensagem1({ nome: primeiro(caso.cliente), parceira: caso.empresa, acao: textos.REVISAO, advogados: ADVOGADOS });

  const pendentes = await bx.negocios('Indicações', { STAGE_ID: await bx.etapa('Indicações', 'Aguardando anuência do cliente') });
  const vitrine = [];
  for (const id of [VITRINE.casoConferenciaId, VITRINE.casoUrgenteId]) {
    try { vitrine.push(await bx.negocio(id, 'Indicações')); } catch (e) { if (!e || e.status !== 404) throw e; }
  }
  const c = await D.contexto(ctx, [...pendentes, ...vitrine]);
  const casoDe = (d) => D.caso(c, d);

  // Cenário B: quem ainda não respondeu recebeu a mensagem 1 e um lembrete a cada 24h. João P. Lima perguntou quem era o escritório.
  for (const caso of pendentes.map(casoDe)) {
    const t0 = Date.parse(caso.anuencia.msg1Em || '');
    if (!caso.cliente || !Number.isFinite(t0)) continue;
    const nome = primeiro(caso.cliente), parceira = curta(caso.empresa) || 'empresa que indicou o seu caso';
    const mensagens = [['ia', msg1(caso), t0]];
    for (let n = 1; n <= caso.anuencia.lembretes; n++) {
      mensagens.push(['ia', `Olá, ${nome}! Ainda não recebemos sua confirmação. Para darmos andamento à ação de revisão de contrato com a ${parceira}, responda:\n\n*1 - SIM*\n*2 - NÃO*`, t0 + n * 24 * HORA]);
    }
    if (Number(caso.id) === VITRINE.casoAnuenciaId && caso.anuencia.lembretes >= 1) {
      mensagens.push(['cliente', 'Quem são vocês? Não lembro de ter contratado advogado', t0 + 32 * HORA + 38 * MIN]);
      mensagens.push(['ia', `Entendo, ${nome}! Somos o escritório DEXSATA, parceiro da ${parceira}, que cuidou da sua reclamação administrativa contra o banco. Sem a sua autorização não damos andamento à ação. Vou pedir para a ${parceira} falar com você e explicar tudo.`, t0 + 32 * HORA + 39 * MIN]);
    }
    conversa(caso, 'ativa', mensagens.filter((m) => m[2] <= agora).sort((a, b) => a[2] - b[2]));
  }

  // Cenário A: Carla M. Ribeiro respondeu SIM sete minutos depois da mensagem 1 e recebeu as mensagens de segurança.
  const carla = vitrine.map(casoDe).find((x) => Number(x.id) === VITRINE.casoConferenciaId);
  const t1 = carla ? Date.parse(carla.anuencia.msg1Em || '') : NaN;
  if (carla && Number.isFinite(t1)) {
    conversa(carla, 'ativa', [
      ['ia', msg1(carla), t1],
      ['cliente', 'Oi Caroline, tudo bem? Sim, estou ciente. 1', t1 + 7 * MIN],
      ['sistema', 'Anuência registrada · contrato enviado para assinatura', t1 + 7 * MIN + 5000],
      ['ia', textos.MENSAGEM_2, t1 + 7 * MIN + 20000],
      ['ia', textos.MENSAGEM_3, t1 + 8 * MIN],
      ['cliente', 'Obrigada! Vou ficar atenta.', t1 + 10 * MIN],
      ['ia', `Nós que agradecemos, ${primeiro(carla.cliente)}! Assim que a ação for protocolada, envio aqui o número do processo. 😊`, t1 + 10 * MIN + 20000],
    ]);
  }

  // Uma conversa que a coordenação já assumiu (IA em pausa): Otávio B. Ramos, o caso urgente da página 11.
  const otavio = vitrine.map(casoDe).find((x) => Number(x.id) === VITRINE.casoUrgenteId), patricia = s.P['903'];
  if (otavio && patricia) {
    const nome = primeiro(otavio.cliente), em = agora - 60 * MIN;
    const id = conversa(otavio, 'humano', [
      ['cliente', 'Bom dia. Levaram meu carro com o oficial de justiça. Preciso falar com alguém do escritório ainda hoje.', agora - 95 * MIN],
      ['ia', `Bom dia, ${nome}! Sinto muito pelo que aconteceu. O seu caso está marcado como urgente e a pasta já está com a equipe. Vou chamar uma pessoa do escritório para falar com você.`, agora - 94 * MIN],
      ['humano', `${nome}, aqui é a Patrícia, da coordenação do escritório. A sua pasta está em conferência com a advogada hoje e ela fala com você até o fim do dia.`, agora - 58 * MIN],
      ['cliente', 'Obrigado, fico no aguardo.', agora - 55 * MIN],
    ], { id: patricia.id, nome: patricia.nome, em });
    if (id) db.ins('eventos', { caso_id: otavio.id, prazo_id: null, quando: iso(em), quem_id: patricia.id, quem_nome: patricia.nome, tipo: 'cliente', titulo: 'Conversa da IA Caroline assumida (IA em pausa)', texto: otavio.cliente });
  }
};
