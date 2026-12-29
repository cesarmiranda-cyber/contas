'use strict';
// WhatsApp pelo Canal Aberto do Bitrix. Só enxerga o canal da Quality: os outros canais do portal são de outras empresas.
const { erro, txt } = require('./regras');
const { fone } = require('./crm');

const deIso = v => { const t = Date.parse(v); return isNaN(t) ? '' : new Date(t - 3 * 36e5).toISOString().slice(0, 16); };
const semBB = s => String(s || '').replace(/\[br\]/gi, '\n').replace(/\[url=([^\]]*)\]\s*\[\/url\]/gi, '$1').replace(/\[\/?[a-z*]+(?:=[^\]]*)?\]/gi, '').trim();
const TIPOS = { mpga: 'audio', mp3: 'audio', ogg: 'audio', oga: 'audio', opus: 'audio', m4a: 'audio', wav: 'audio', aac: 'audio', jpg: 'imagem', jpeg: 'imagem', png: 'imagem', webp: 'imagem', pdf: 'pdf' };

function createZap({ vibe, config }) {
  let canal = null, sess = null, velhas = null; const nomes = new Map(), msgs = new Map(), enviadas = new Map();
  const canais = async () => ((await vibe.get('/v1/openline-configs')).data || []).filter(c => c.active !== false).map(c => ({ id: Number(c.id), nome: c.name }));
  async function linha() {
    if (canal && Date.now() - canal.em < 600000 && (!config.dados.canal || config.dados.canal === canal.id)) return canal;
    const l = await canais(), c = config.dados.canal ? l.find(x => x.id === config.dados.canal) : l.find(x => /quality/i.test(x.nome));
    if (!c) throw erro(503, 'Escolha o canal do WhatsApp em Configurações.');
    canal = { ...c, em: Date.now() }; sess = velhas = null; return canal;
  }
  async function sessoes(fresco) {
    const c = await linha(); if (sess && !fresco && Date.now() - sess.em < 15000) return sess.v;
    const v = new Map(); juntar(v, (await pagina(c, 0)).sessions, c); sess = { em: Date.now(), v }; return v;
  }
  const pagina = async (c, offset) => (await vibe.post('/v1/openlines/sessions/search', { configId: c.id, limit: 200, offset })).data;
  // Uma conversa tem várias sessões; vale a mais recente. O canal é conferido de novo aqui.
  const juntar = (v, l, c) => { for (const s of l || []) if (Number(s.configId) === c.id && !v.has(Number(s.chatId))) v.set(Number(s.chatId), { chatId: Number(s.chatId), telefone: String(s.userCode || '').split('|')[2]?.replace(/\D/g, '') || '', aberta: s.status !== 'closed' && s.status !== 'spam', em: deIso(s.dateCreate), n: Number(s.messageCount) || 0, tipo: s.crmEntityType || '', ent: Number(s.crmEntityId) || 0 }); };
  // A primeira página cobre poucas semanas. As antigas só são buscadas quando a conversa não está nela.
  async function antigas() {
    const c = await linha(); if (velhas && Date.now() - velhas.em < 30 * 60000) return velhas.v;
    const v = new Map(); for (let o = 200; o <= 1000; o += 200) { const p = await pagina(c, o); juntar(v, p.sessions, c); if (!p.hasNextPage) break; }
    velhas = { em: Date.now(), v }; return v;
  }
  // Nome vem do CRM: negócio → contato.
  async function identificar(l) {
    const falta = l.filter(s => s.ent && !nomes.has(`${s.tipo}${s.ent}`)), porId = async (rota, ids) => { const m = new Map(); const p = []; for (let i = 0; i < ids.length; i += 50) p.push(vibe.post(`/v1/${rota}/search`, { filter: { id: { $in: ids.slice(i, i + 50) } }, limit: 50 })); for (const r of await Promise.all(p)) for (const x of r.data || []) m.set(Number(x.id), x); return m; };
    if (falta.length) {
      const neg = await porId('deals', [...new Set(falta.filter(s => s.tipo === 'deal').map(s => s.ent))]);
      const ctId = s => (s.tipo === 'contact' ? s.ent : s.tipo === 'deal' ? Number(neg.get(s.ent)?.contactId) || 0 : 0);
      const ct = await porId('contacts', [...new Set(falta.map(ctId).filter(Boolean))]);
      for (const s of falta) { const c = ct.get(ctId(s)); nomes.set(`${s.tipo}${s.ent}`, { nome: c ? [c.name, c.lastName].filter(Boolean).join(' ') : '', contactId: ctId(s), companyId: Number(neg.get(s.ent)?.companyId) || Number(c?.companyId) || (s.tipo === 'company' ? s.ent : 0) }); }
    }
    return l.map(s => ({ ...s, ...(nomes.get(`${s.tipo}${s.ent}`) || { nome: '', contactId: 0, companyId: 0 }) }));
  }
  async function conversa(chatId) {
    const id = Number(chatId), s = (await sessoes()).get(id) || (await sessoes(true)).get(id) || (await antigas()).get(id);
    if (!s) throw erro(404, 'Conversa não encontrada no canal da Quality.');
    return (await identificar([s]))[0];
  }
  async function mensagens(chatId, fresco, folga = 8000) {
    const s = await conversa(chatId), g = msgs.get(s.chatId); if (g && !fresco && g.n === s.n && Date.now() - g.em < folga) return g.v;
    const d = (await vibe.get(`/v1/chats/chat${s.chatId}/messages?limit=50`)).data || {}, us = new Map((d.users || []).map(u => [Number(u.id), u])), fs = new Map((d.files || []).map(f => [Number(f.id), f]));
    const v = (d.messages || []).filter(m => Number(m.authorId)).sort((a, b) => a.id - b.id).map(m => {
      const u = us.get(Number(m.authorId)) || {}, ids = [].concat(m.params?.fileId || m.params?.FILE_ID || []).map(Number);
      return { id: Number(m.id), de: u.connector ? 'cliente' : 'equipe', nome: u.name || '', em: deIso(m.date), texto: txt(semBB(m.text), 6000), arquivos: ids.filter(i => fs.has(i)).map(i => { const f = fs.get(i); return { id: i, nome: txt(f.name, 120), tipo: TIPOS[String(f.extension || '').toLowerCase()] || (f.type === 'image' ? 'imagem' : 'arquivo'), tamanho: Number(f.size) || 0 }; }) };
    }).filter(m => m.texto || m.arquivos.length);
    if (msgs.size > 100) msgs.clear(); msgs.set(s.chatId, { em: Date.now(), n: s.n, v }); return v;
  }
  // A lista pronta sai na hora e é renovada por trás; `velha` pede à tela para buscar de novo em seguida.
  let pronta = null, montando = null;
  async function listar() {
    const c = await linha(), monta = () => montando ||= montar().then(v => { pronta = { em: Date.now(), canal: c.id, v }; return v; }).finally(() => { montando = null; });
    if (pronta?.canal === c.id && Date.now() - pronta.em < 10 * 60000) { const velha = Date.now() - pronta.em > 10000; if (velha) monta().catch(e => console.error(`conversas: ${e.message}`)); return { lista: pronta.v, velha: Date.now() - pronta.em > 45000 }; }
    return { lista: await monta(), velha: false };
  }
  const aquecer = () => { if (!pronta || Date.now() - pronta.em > 5 * 60000) listar().catch(() => {}); };
  async function montar() {
    const l = [...(await sessoes()).values()].slice(0, 80), r = await identificar(l), ab = r.filter(s => s.aberta).slice(0, 15);
    // Última mensagem só das conversas abertas, e só relê quando o contador do Bitrix muda, para não estourar o limite do Bitrix.
    for (let i = 0; i < ab.length; i += 8) await Promise.all(ab.slice(i, i + 8).map(async s => { const u = (await mensagens(s.chatId, false, 180000).catch(() => [])).at(-1); if (u) Object.assign(s, { em: u.em, ultima: u.texto.slice(0, 90) || { audio: 'Áudio', imagem: 'Foto', pdf: 'PDF' }[u.arquivos[0]?.tipo] || 'Arquivo', espera: u.de === 'cliente' }); }));
    return r.sort((a, b) => (b.aberta - a.aberta) || b.em.localeCompare(a.em)).map(({ ent, tipo, n, ...s }) => s);
  }
  async function daOs(os) {
    const ts = [os.campos.telefone, os.campos.telefone2].map(fone).filter(Boolean), l = [...(await sessoes()).values()], acha = x => x.find(s => ts.includes(fone(s.telefone))), p = ts.length ? acha(l) || acha([...(await antigas()).values()]) : null;
    if (p) return conversa(p.chatId);
    // Telefone diferente do cadastro: vale o mesmo contato do CRM, só se a OS não tem telefone para contradizer.
    return !ts.length && os.contactId ? (await identificar(l)).find(s => s.contactId === os.contactId) || null : null;
  }
  async function arquivo(chatId, fileId) {
    // Só entrega arquivo que está mesmo nesta conversa: o ID sozinho abriria qualquer arquivo do Drive.
    const f = (await mensagens(chatId)).flatMap(m => m.arquivos).find(a => a.id === Number(fileId)) || (await mensagens(chatId, true)).flatMap(m => m.arquivos).find(a => a.id === Number(fileId));
    if (!f) throw erro(404, 'Arquivo não encontrado nesta conversa.'); if (f.tamanho > 15e6) throw erro(413, 'Arquivo grande demais para abrir aqui. Abra pelo Bitrix.');
    const r = await vibe.raw('GET', `/v1/files/${f.id}/download`, undefined, { timeout: 60000 }); if (!r.ok) throw erro(502, 'Não foi possível abrir o arquivo.');
    return { ...f, buf: Buffer.from(await r.arrayBuffer()) };
  }
  // O Bitrix só aceita a mensagem pelo cadastro a que a conversa está presa, que pode não ser o da última sessão.
  // Se esse negócio foi apagado, nenhum cadastro serve: devolve null e a tela oferece outro caminho.
  const alvos = new Map(), TIPO = ['lead', 'deal', 'company', 'contact'];
  async function alvo(s, conferir) {
    const g = alvos.get(s.chatId); if (g && !conferir && g.n === s.n && Date.now() - g.em < 5 * 60000) return g.v;
    if (s.tipo === 'deal' && s.ent && !conferir) return { tipo: s.tipo, ent: s.ent };
    const [, t = '', i] = String((await vibe.get(`/v1/chats/chat${s.chatId}`)).data?.entityData1 || '').split('|'), tipo = t.toLowerCase(), ent = Number(i) || 0; let v = null;
    if (TIPO.includes(tipo) && ent) { const l = (await vibe.get(`/v1/openlines/crm/chats?crmEntityType=${tipo}&crmEntityId=${ent}&activeOnly=false`)).data; if (Array.isArray(l) && l.some(x => Number(x.chatId) === s.chatId)) v = { tipo, ent }; }
    if (alvos.size > 500) alvos.clear(); alvos.set(s.chatId, { em: Date.now(), n: s.n, v }); return v;
  }
  const travada = async s => { try { return !await alvo(s); } catch (e) { console.error(`vínculo da conversa ${s.chatId}: ${e.message}`); return false; } };
  const SEM_VINCULO = 'O Bitrix não deixa responder esta conversa pelo app: o negócio ligado a ela foi apagado. A mensagem não foi enviada. Use “Abrir no WhatsApp” ou responda pelo Bitrix.';
  async function enviar(chatId, texto, chave, u) {
    texto = txt(texto, 4000); if (!texto) throw erro(400, 'Escreva a mensagem.'); if (!/^[a-z0-9-]{16,40}$/i.test(chave || '')) throw erro(400, 'Pedido sem identificador. Recarregue a página.');
    if (enviadas.has(chave)) return enviadas.get(chave);
    const p = (async () => {
      const s = await conversa(chatId); let a = await alvo(s); if (!a) throw erro(409, SEM_VINCULO);
      const manda = () => vibe.post('/v1/openlines/crm/messages', { crmEntityType: a.tipo, crmEntityId: a.ent, userId: u.id, chatId: s.chatId, message: texto });
      // Estas recusas acontecem antes do envio: tentar pelo vínculo certo não repete mensagem.
      const recusou = e => e.code === 'ENTITY_NOT_FOUND' || /does not belong to the CRM entity/i.test(e.message);
      try {
        try { await manda(); } catch (e) { if (!recusou(e)) throw e; const b = await alvo(s, true); if (!b || (b.tipo === a.tipo && b.ent === a.ent)) { alvos.set(s.chatId, { em: Date.now(), n: s.n, v: null }); throw erro(409, SEM_VINCULO); } a = b; try { await manda(); } catch (x) { throw recusou(x) ? erro(409, SEM_VINCULO) : x; } }
      }
      catch (e) { msgs.delete(s.chatId); if (e.message === SEM_VINCULO) throw e; if (e.http === 403) throw erro(403, 'O Bitrix não deixou você enviar por este canal. Peça para entrar na fila do canal.'); if (!e.http || e.http >= 500) throw erro(502, 'O Bitrix não confirmou o envio. Veja na conversa se a mensagem chegou antes de repetir.'); throw e; }
      msgs.delete(s.chatId); if (pronta) for (const x of pronta.v) if (x.chatId === s.chatId) Object.assign(x, { espera: false, ultima: texto.slice(0, 90), em: deIso(new Date()) }); return { ok: true };
    })();
    enviadas.set(chave, p); if (enviadas.size > 500) enviadas.delete(enviadas.keys().next().value);
    p.catch(e => { if (e.status < 500) enviadas.delete(chave); }); return p;
  }
  // Anexo: entra na conversa como participante (o atendente continua o mesmo) e publica o arquivo nela.
  // Publicar não é repetido sozinho: sem confirmação, o arquivo pode ter ido.
  async function anexar(chatId, nome, buf, texto, chave) {
    if (!/^[a-z0-9-]{16,40}$/i.test(chave || '')) throw erro(400, 'Pedido sem identificador. Recarregue a página.');
    if (enviadas.has(chave)) { await enviadas.get(chave); return { ok: true, novo: false }; }
    const p = (async () => {
      const s = await conversa(chatId);
      try { await vibe.post('/v1/openlines/sessions/join', { chatId: s.chatId }); }
      catch (e) { console.error(`entrar na conversa ${s.chatId}: ${e.code || e.http || e.message}`); throw erro(409, 'O Bitrix não deixou o app entrar nesta conversa. O PDF não foi enviado. Baixe e mande pelo seu WhatsApp.'); }
      try { await vibe.post(`/v1/chats/${s.chatId}/files?format=v2`, { filename: nome, content: buf.toString('base64'), ...(texto ? { message: texto } : {}) }, { timeout: 60000 }); }
      catch (e) { console.error(`anexo na conversa ${s.chatId}: ${e.code || e.http || e.message}`); if (e.http && e.http < 500) throw erro(409, 'O Bitrix recusou o arquivo. O PDF não foi enviado. Baixe e mande pelo seu WhatsApp.'); throw erro(502, 'O Bitrix não confirmou o envio. Veja na conversa se o PDF chegou antes de repetir.'); }
      finally { msgs.delete(s.chatId); }
      if (pronta) for (const x of pronta.v) if (x.chatId === s.chatId) Object.assign(x, { espera: false, ultima: (texto || nome).slice(0, 90), em: deIso(new Date()) });
      return { ok: true, novo: true };
    })();
    enviadas.set(chave, p); if (enviadas.size > 500) enviadas.delete(enviadas.keys().next().value);
    p.catch(e => { if (e.status < 500) enviadas.delete(chave); }); return p;
  }
  return { anexar, linha, canais, listar, aquecer, conversa, mensagens, daOs, arquivo, enviar, travada };
}
module.exports = { createZap, semBB };
