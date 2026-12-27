'use strict';
// IA do Bitrix24 pelo Vibecode (API compatível com chat/completions). A chave fica em secrets.json e nunca volta ao navegador.
// Só devolve sugestões em JSON: quem grava, confere e aprova é sempre uma pessoa.
const { hint } = require('./secrets');
const URL_BASE = 'https://vibecode.bitrix24.com/v1', MODELO = 'bitrix/bitrixgpt-5.5', POR_HORA = 60;
const erro = (m, s = 502) => Object.assign(new Error(m), { status: s });
const MSG = {
  401: 'A chave da IA foi recusada. Confira em Contas → Configurações → Integrações.', 403: 'A chave da IA não tem permissão para usar a IA (escopo vibe:ai).',
  402: 'Os créditos de IA do Vibecode acabaram ou estão bloqueados. Verifique o saldo no Vibecode.', 413: 'As imagens ficaram grandes demais para a IA. Envie menos páginas.',
};
function createIaVibe({ secrets, fetch: f = globalThis.fetch, espera = ms => new Promise(r => setTimeout(r, ms)) }) {
  const cfg = () => secrets.get('iaVibe') || {}, uso = { h: 0, n: 0 };
  const pronto = () => !!cfg().key;
  async function chama(caminho, corpo, key = cfg().key) {
    if (!key) throw erro('A IA ainda não foi ativada. Um administrador precisa informar a chave em Contas → Configurações → Integrações.', 409);
    for (let i = 0; ; i++) {
      let r; try { r = await f(URL_BASE + caminho, { method: corpo ? 'POST' : 'GET', headers: { 'X-Api-Key': key, ...(corpo ? { 'Content-Type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined, signal: AbortSignal.timeout(corpo ? 150000 : 20000) }); }
      catch (e) { throw erro(e.name === 'TimeoutError' ? 'A IA demorou demais para responder. Tente de novo.' : 'Não consegui falar com a IA agora. Tente de novo.', 504); }
      if (r.ok) return r.json();
      if ([429, 503].includes(r.status) && i < 1) { await espera(Math.min(Number(r.headers.get('retry-after')) || 3, 10) * 1000); continue; }
      throw erro(MSG[r.status] || ([429, 503].includes(r.status) ? 'A IA está ocupada. Tente de novo em instantes.' : `A IA não conseguiu responder (código ${r.status}).`), r.status === 429 ? 429 : 502);
    }
  }
  async function json({ sistema, texto, imagens = [], nome, schema, maxTokens = 8000, modelo }) {
    const h = Math.floor(Date.now() / 3600000); if (uso.h !== h) { uso.h = h; uso.n = 0; }
    if (pronto() && ++uso.n > POR_HORA) throw erro(`Limite de ${POR_HORA} leituras por IA por hora atingido.`, 429);
    const r = await chama('/chat/completions', { model: cfg().modelo || modelo || MODELO, temperature: 0, max_tokens: maxTokens, response_format: { type: 'json_schema', json_schema: { name: nome, schema } },
      messages: [{ role: 'system', content: sistema }, { role: 'user', content: imagens.length ? [{ type: 'text', text: texto }, ...imagens.map(url => ({ type: 'image_url', image_url: { url } }))] : texto }] });
    if ((r.warnings || []).some(w => w.code === 'IMAGE_CONTENT_REJECTED')) throw erro('A IA não conseguiu abrir a imagem. Envie em JPG, PNG ou PDF.', 422);
    const c = (r.choices || [])[0] || {}; if (c.finish_reason === 'length') throw erro('A resposta da IA veio cortada. Tente de novo com menos páginas.');
    try { return { dados: JSON.parse(String((c.message || {}).content || '').replace(/^```(?:json)?\s*|\s*```$/g, '')), modelo: r.model || '', tokens: (r.usage || {}).total_tokens || 0 }; } catch { throw erro('A IA respondeu em um formato inesperado. Tente de novo.'); }
  }
  async function testar(key) {   // não gasta créditos: só consulta o que a chave pode fazer
    const d = (await chama('/me', null, key || cfg().key)).data || {}, ia = d.ai || {};
    if (!ia.available || !(d.scopes || []).includes('vibe:ai')) throw erro('Esta chave funciona, mas não tem acesso à IA (escopo vibe:ai).', 400);
    return { ok: true, escopos: (d.scopes || []).length };
  }
  const estado = () => ({ configurado: pronto(), chaveDica: hint(cfg().key) });
  return { pronto, json, testar, estado, salvar: key => secrets.set({ iaVibe: { ...cfg(), key } }), remover: () => secrets.clear('iaVibe') };
}
// imagens vindas do navegador (data URI): só PNG/JPG de verdade, com limites
function validaImagens(l, max = 4) {
  if (!Array.isArray(l) || !l.length) throw erro('Envie a imagem ou o PDF.', 400); if (l.length > max) throw erro(`No máximo ${max} páginas por vez.`, 400);
  return l.map(x => { const m = /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(x || '')), b = m && Buffer.from(m[1], 'base64');
    if (!b || !(b[0] === 0xff && b[1] === 0xd8 || b[0] === 0x89 && b[1] === 0x50)) throw erro('Imagem inválida: use PNG, JPG ou PDF.', 400); if (b.length > 6e6) throw erro('Uma das páginas passa de 6 MB.', 400);
    return `data:image/${b[0] === 0xff ? 'jpeg' : 'png'};base64,${m[1]}`; });
}
module.exports = { createIaVibe, validaImagens, MODELO };
