'use strict';
// Rede até o Bitrix24, usada pelo CRM e pelo Portal: o mesmo fetch do Node, com a conexão aberta por mais tempo.
// Abrir conexão com o Bitrix24 custa ~0,42 s (medido nos dois servidores) e ele responde em ~0,05 s; o Node larga a conexão parada
// depois de 4 s, então quase todo clique pagava a abertura. O Bitrix24 fecha a dele perto dos 60 s: ficamos abaixo, em 45 s, para
// nunca escrever numa conexão que o outro lado está fechando.
const PARADA_MS = 45000;
let rota = null;
function rotaPropria() {
  if (rota !== null) return rota;
  rota = undefined;                              // versão do Node sem este caminho: segue o fetch comum
  try {
    new Response('');                            // carrega o cliente de rede do Node, que registra a rota padrão
    const padrao = globalThis[Symbol.for('undici.globalDispatcher.1')];
    if (padrao && padrao.constructor && padrao.constructor.name === 'Agent') rota = new padrao.constructor({ keepAliveTimeout: PARADA_MS, keepAliveMaxTimeout: PARADA_MS });
  } catch { rota = undefined; }
  return rota;
}
const buscar = (url, opcoes = {}) => { const r = rotaPropria(); return fetch(url, r ? { ...opcoes, dispatcher: r } : opcoes); };

module.exports = { buscar, PARADA_MS };
