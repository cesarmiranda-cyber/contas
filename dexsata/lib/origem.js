'use strict';
// Endereço de origem de um pedido que chega pelo Gateway do Vibe. X-Real-IP é escrito pelo Gateway (o que o visitante manda é trocado);
// no X-Forwarded-For só o ÚLTIMO endereço é do Gateway — os da frente vêm do visitante, que põe ali o que quiser.
const enderecoDe = (req) => {
  const real = String(req.headers['x-real-ip'] || '').trim(), cadeia = String(req.headers['x-forwarded-for'] || '').split(',');
  return (real || cadeia[cadeia.length - 1].trim() || req.socket.remoteAddress || '').slice(0, 60);
};
module.exports = { enderecoDe };
