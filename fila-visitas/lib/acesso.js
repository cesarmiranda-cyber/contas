'use strict';
const { request } = require('./http');

// Permissões do Bitrix24: consulta os itens (SPA) COMO o usuário logado, usando a sessão que o gateway da Vibe repassa
// (X-Vibe-Authorization). O Bitrix só devolve o que aquele usuário pode ver; o app nunca mostra mais do que isso.
function createAcesso({ apiKey, base = 'https://vibecode.bitrix24.com', log = () => {} }) {
  const cache = new Map();
  const TTL = 60e3;
  const voando = new Map();
  const MAX_VELHO = 10 * 60e3;                    // resposta antiga ainda serve por até 10 min enquanto a nova é buscada
  async function buscar(chave, bearer, entityTypeId) {
    if (voando.has(chave)) return voando.get(chave);          // chamadas iguais ao mesmo tempo compartilham a consulta
    const p = (async () => {
      try {
        const r = await request(`${base}/v1/items/${entityTypeId}/search`, {
          method: 'POST', timeout: 60000,
          headers: { 'X-Api-Key': apiKey, Authorization: bearer, 'Content-Type': 'application/json' },
          body: JSON.stringify({ filter: {}, limit: 5000, select: ['id'] }),
        });
        const lista = Array.isArray(r.json?.data) ? r.json.data : (r.json?.data?.items || r.json?.items);
        if (!r.ok || !Array.isArray(lista)) throw new Error(`resposta ${r.status}: ${String(r.text).slice(0, 160)}`);
        const set = new Set(lista.map(i => +(i.id ?? i.ID)).filter(Boolean));
        cache.set(chave, { em: Date.now(), ids: set });
        return set;
      } catch (e) { log(`Permissões do Bitrix não consultadas (${entityTypeId}): ${e.message}`); return null; }
    })().finally(() => voando.delete(chave));
    voando.set(chave, p); return p;
  }
  async function ids(bearer, entityTypeId) {
    if (!apiKey || !bearer) return null;          // sem sessão do usuário não há como consultar: segue só com as regras do app
    const chave = `${bearer.slice(-24)}|${entityTypeId}`;
    const c = cache.get(chave), idade = c ? Date.now() - c.em : Infinity;
    if (c && idade < TTL) return c.ids;
    if (c && idade < MAX_VELHO) { buscar(chave, bearer, entityTypeId); return c.ids; }   // a tela não espera: atualiza em segundo plano
    return buscar(chave, bearer, entityTypeId);
  }
  return { ids, limpa: () => cache.clear() };
}
module.exports = { createAcesso };
