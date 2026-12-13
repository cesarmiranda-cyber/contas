'use strict';
// Dados de exemplo do módulo "prazos": a página 11 mostra dois clientes aguardando a Dra. Beatriz Lopes na fila da IA
// Caroline. O exemplo base traz um (Ana C. Prado) e a conversa do Otávio B. Ramos já está com a coordenação (demo/ia.js);
// aqui entra a segunda, num caso com prazo dela que ainda não tem conversa. Só acrescenta conversa e mensagens: não cria
// nem muda negócio, prazo ou compromisso.
const D = require('../dominio');
const { VITRINE } = require('../demo');

const MIN = 60000;
const CLIENTE = 'Luana T. Freitas', ADVOGADA = '905';

module.exports = async (s) => {
  const { db, bx } = s, agora = s.relogio().getTime(), iso = (ms) => new Date(ms).toISOString();
  const prazo = db.get("SELECT caso_id, funil FROM prazos WHERE advogado_id = ? AND cliente = ? AND caso_id IS NOT NULL ORDER BY id LIMIT 1", ADVOGADA, CLIENTE);
  if (!prazo || db.get('SELECT id FROM ia_conversas WHERE caso_id = ?', prazo.caso_id)) return;
  const negocio = await bx.negocio(prazo.caso_id, prazo.funil || 'Indicações');
  const caso = D.caso(await D.contexto({ bx, db }, [negocio]), negocio);
  const nome = String(caso.cliente || CLIENTE).split(/\s+/)[0], advogada = (s.P[ADVOGADA] || { nome: 'a advogada' }).nome;

  // Espera há uns 65 minutos, mas nunca mais do que Ana C. Prado, que é quem abre a fila.
  const ana = Date.parse((db.get('SELECT aguarda_desde FROM ia_conversas WHERE id = ?', VITRINE.conversaId) || {}).aguarda_desde || '');
  const espera = Math.max(MIN, Math.min(65 * MIN, Number.isFinite(ana) ? agora - ana - 2 * MIN : 65 * MIN)), desde = agora - espera;
  const mensagens = [
    ['cliente', 'Oi, Caroline. Tenho uma dúvida sobre as parcelas que entram na ação do meu empréstimo. Consigo falar com a advogada?', desde - 2 * MIN],
    ['ia', `Olá, ${nome}! A sua petição inicial está em elaboração com a ${advogada}.`, desde - 2 * MIN + 20000],
    ['ia', `Já avisei a ${advogada}: ela fala com você por aqui.`, desde],
  ];
  const id = db.ins('ia_conversas', {
    caso_id: caso.id, ia: 'caroline', cliente: caso.cliente || CLIENTE, telefone: caso.telefone || null, estado: 'aguarda_humano',
    aguarda_desde: iso(desde), atualizado_em: iso(desde),
  });
  for (const [de, texto, quando] of mensagens) db.ins('ia_mensagens', { conversa_id: id, de, texto, quando: iso(quando) });
};
