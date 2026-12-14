'use strict';
// Dados de exemplo do módulo "trabalhista" (página 19): a conversa de qualificação da IA Fernanda com o cliente da pasta da
// vitrine continua aberta no WhatsApp, como no documento, onde "Assumir conversa" está à disposição da advogada. O núcleo
// (crm/demo.js) a cria encerrada; aqui ela só muda de estado — nenhuma mensagem, negócio ou id muda.
const { VITRINE } = require('../demo');

module.exports = async (s) => {
  const c = s.db.get('SELECT id, caso_id, estado FROM ia_conversas WHERE id = ?', VITRINE.conversaTrabId);
  if (!c || Number(c.caso_id) !== VITRINE.casoTrabId) throw new Error(`a conversa ${VITRINE.conversaTrabId} não é a da pasta ${VITRINE.casoTrabId}.`);
  if (c.estado === 'encerrada') s.db.upd('ia_conversas', c.id, { estado: 'ativa' });
};
