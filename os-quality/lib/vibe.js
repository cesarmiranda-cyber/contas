'use strict';
// Cliente da API da Vibecode (Bitrix24). Só chamadas idempotentes são repetidas: repetir um POST de criação duplicaria registros.
function createVibe({ base = 'https://vibecode.bitrix24.com', key = '' } = {}) {
  base = base.replace(/\/+$/, '');
  const espera = ms => new Promise(r => setTimeout(r, ms));
  const repetivelMsg = (method, path) => method === 'GET' || /\/search$/.test(path);
  async function raw(method, path, body, { timeout = 30000 } = {}) {
    if (!key) throw Object.assign(new Error('Chave da Vibecode (VIBE_API_KEY) não configurada no servidor.'), { status: 503 });
    const repetivel = repetivelMsg(method, path);
    for (let i = 0; ; i++) {
      let r;
      try {
        r = await fetch(base + path, {
          method, redirect: 'error', signal: AbortSignal.timeout(timeout),
          headers: { 'X-Api-Key': key, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch (e) {
        if (repetivel && i < 2) { await espera(600 * (i + 1)); continue; }
        throw Object.assign(new Error(repetivel ? 'Bitrix24 não respondeu. Tente de novo.' : 'Bitrix24 não confirmou a gravação. Confira se ela entrou antes de repetir.'), { status: 502, cause: e });
      }
      // 429 é recusado antes de executar, então pode ser repetido sempre.
      if ((r.status === 429 || (repetivel && r.status >= 500)) && i < 3) {
        await r.body?.cancel().catch(() => {});
        await espera(Math.min(8000, (Number(r.headers.get('retry-after')) || i + 1) * 1000));
        continue;
      }
      return r;
    }
  }
  async function call(method, path, body, opt) {
    const r = await raw(method, path, body, opt);
    if (r.status === 204) return { data: null };
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || j.success === false) {
      const er = j?.error || {};
      throw Object.assign(new Error(`Bitrix24: ${er.userMessage || er.message || (repetivelMsg(method, path) ? 'fora do ar no momento. Tente de novo em alguns minutos.' : 'não confirmou a gravação. Confira se ela entrou antes de repetir.')}${er.code ? ` (${er.code})` : ''}`), { status: r.status === 404 ? 404 : r.status === 409 ? 409 : 502, code: er.code, http: r.status });
    }
    return j;
  }
  return {
    raw, call, get pronto() { return !!key; },
    get: (p, o) => call('GET', p, undefined, o), post: (p, b, o) => call('POST', p, b, o),
    patch: (p, b, o) => call('PATCH', p, b, o),
  };
}
module.exports = { createVibe };
