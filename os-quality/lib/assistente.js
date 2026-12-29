'use strict';
// Junta OS, WhatsApp e IA. Sugere e avisa; quem salva, envia e autoriza é sempre uma pessoa.
const { erro, txt } = require('./regras');
const { fone } = require('./crm');
const G = require('./gestao');

function createAssistente({ vibe, spa, os, zap, ia, config }) {
  const cfg = config.dados, falas = new Map(), etiquetas = new Map(), respostas = new Map(); let resumoCache = null;
  const nomeador = async () => { const m = new Map((await os.usuarios()).map(u => [u.id, u.nome])); return id => m.get(id) || `Usuário ${id}`; };
  const base = async () => { const m = await os.meta(), { lista } = await os.listar({ completo: true }); return { lista, etapas: m.etapas, agora: os.agoraBR(), diasParada: cfg.diasParada, nome: await nomeador(), portal: m.portal }; };
  const guarda = (m, k, v) => { if (m.size > 400) m.delete(m.keys().next().value); m.set(k, v); return v; };

  // Áudios viram texto e fotos de etiqueta viram "marca, modelo, série"; cada arquivo é lido uma vez só.
  async function comoTexto(chatId, ms, { fotos = true } = {}) {
    const cli = ms.filter(m => m.de === 'cliente').flatMap(m => m.arquivos), aud = cli.filter(a => a.tipo === 'audio' && a.tamanho < 10e6).slice(-6), img = fotos ? cli.filter(a => a.tipo === 'imagem' && a.tamanho < 9e6).slice(-4) : [];
    await Promise.all([...aud.filter(a => !falas.has(a.id)).map(async a => { try { const f = await zap.arquivo(chatId, a.id); guarda(falas, a.id, (await ia.transcrever(f.buf.toString('base64'), 'audio/mpeg')).texto); } catch (e) { console.error(`áudio ${a.id}: ${e.message}`); } }),
      ...img.filter(a => !etiquetas.has(a.id)).map(async a => { try { const f = await zap.arquivo(chatId, a.id), t = f.buf.subarray(0, 4).toString('latin1'); const r = await ia.lerEtiqueta(f.buf.toString('base64'), t.startsWith('\x89PNG') ? 'image/png' : t === 'RIFF' ? 'image/webp' : 'image/jpeg'); guarda(etiquetas, a.id, r.legivel && (r.serie || r.modelo) ? [r.tipo, r.marca, r.modelo && `modelo ${r.modelo}`, r.serie && `série ${r.serie}`].filter(Boolean).join(', ') : ''); } catch (e) { console.error(`foto ${a.id}: ${e.message}`); } })]);
    return ms.map(m => ({ ...m, texto: [m.texto, ...m.arquivos.map(a => (a.tipo === 'audio' ? falas.get(a.id) && `(áudio) ${falas.get(a.id)}` : etiquetas.get(a.id) && `(foto da peça) ${etiquetas.get(a.id)}`))].filter(Boolean).join('\n') })).filter(m => m.texto);
  }

  async function osDaConversa(chatId) {
    const s = await zap.conversa(chatId), f = fone(s.telefone), { lista } = await os.listar({}), m = await os.meta();
    return lista.filter(o => (f && [o.campos.telefone, o.campos.telefone2].some(t => fone(t) === f)) || (s.contactId && o.contactId === s.contactId)).slice(0, 6).map(o => ({ id: o.id, numero: o.campos.numero || o.id, veiculo: o.campos.veiculo, status: m.etapas.find(e => e.id === o.stageId)?.nome || '', fechada: !!m.etapas.find(e => e.id === o.stageId)?.fechada }));
  }
  async function rascunho(chatId) {
    const s = await zap.conversa(chatId), ms = await comoTexto(s.chatId, (await zap.mensagens(s.chatId, true)).slice(-40));
    if (!ms.some(m => m.de === 'cliente')) throw erro(400, 'O cliente ainda não escreveu nada que sirva para abrir a OS.');
    const t = ms.map(m => `${m.de === 'cliente' ? 'Cliente' : 'Oficina'}: ${m.texto}`).join('\n').slice(-5900), r = await ia.lerPedido(t, os.agoraBR().slice(0, 10));
    const d = s.telefone.replace(/^55(?=\d{10,11}$)/, ''); if (d.length >= 10) r.campos.telefone = d.replace(/^(\d\d)(\d+)(\d{4})$/, '($1) $2-$3');
    // O nome do CRM vale mais que um nome ouvido em áudio.
    if (s.nome && !/^\+?\d[\d\s()-]+$/.test(s.nome)) r.campos.clienteNome = s.nome;
    return { ...r, texto: t, origem: 'WhatsApp', contactId: s.contactId, companyId: s.companyId, chatId: s.chatId };
  }

  const pendeAutorizacao = o => /:OSQ_AUTORIZACAO$/.test(o.stageId) && !o.campos.orcAprovado;
  async function resposta(o, s) {
    const desde = o.campos.statusDesde || o.movida, ms = (await zap.mensagens(s.chatId, true)).filter(m => m.em >= desde), ult = [...ms].reverse().find(m => m.de === 'cliente'); if (!ult) return null;
    const k = `${o.id}|${ult.id}`; if (respostas.has(k)) return respostas.get(k);
    const r = await ia.lerResposta(await comoTexto(s.chatId, ms.slice(-20), { fotos: false }), `Orçamento da OS ${o.campos.numero}, veículo ${o.campos.veiculo || 'não informado'}.`);
    return guarda(respostas, k, { ...r, msgId: ult.id, nome: ult.nome });
  }
  async function daOs(id, comIa) {
    const o = await os.obter(id), s = await zap.daOs(o); if (!s) return { conversa: null };
    let r = null; if (comIa && pendeAutorizacao(o)) r = await resposta(o, s).catch(e => { console.error(`resposta OS ${id}: ${e.message}`); return null; });
    return { conversa: s, mensagens: await zap.mensagens(s.chatId), resposta: r };
  }

  async function sugerir(b) {
    const x = await base(), at = new Set((await os.usuarios()).map(u => u.id)), t = (cfg.tecnicos || []).filter(i => at.has(i)); if (!t.length) throw erro(400, 'Marque quem é do laboratório em Configurações → Usuários e perfis.');
    const hoje = x.agora.slice(0, 10); let garantia = false;
    for (const s of (Array.isArray(b.series) ? b.series : []).slice(0, 40)) if ((await os.porSerie(String(s), Number(b.id) || 0)).some(a => a.garantiaAte >= hoje)) garantia = true;
    return G.sugerir({ ...x, lista: x.lista.filter(o => o.id !== Number(b.id)), tecnicos: t, itens: Number(b.itens) || 1, prioridade: txt(b.prioridade, 20), garantia });
  }

  // Os números saem sempre da lista atual; só a ordem sugerida pela IA fica guardada por 20 minutos.
  async function resumo(fresco, semValor) {
    const f = G.fatos(await base());
    if (!resumoCache || fresco || Date.now() - resumoCache.em > 20 * 60000) resumoCache = { em: Date.now(), v: ia.ligada && cfg.ia ? await ia.prioridades(f).catch(e => { console.error(`resumo: ${e.message}`); return []; }) : [] };
    const r = { ...f, prioridades: resumoCache.v.flatMap(p => { const x = f.fila.find(y => y.id === p.id && y.status === p.status); return x ? [{ ...x, acao: p.acao }] : []; }), em: os.agoraBR() };
    if (!semValor) return r;
    delete r.valor; for (const [k, v] of Object.entries(r)) if (Array.isArray(v)) r[k] = v.map(({ total, ...x }) => x); return r;
  }
  async function perguntar(texto, semValor) {
    const x = await base(), quem = [...new Set([...(cfg.tecnicos || []), ...x.lista.map(o => o.campos.tecnico)].filter(Boolean))].map(x.nome);
    const f = await ia.entender(texto, { hoje: x.agora.slice(0, 10), tecnicos: quem, status: x.etapas.map(e => e.nome), SITUACOES: G.SITUACOES, GRUPOS: G.GRUPOS });
    if (!f.responde) throw erro(400, 'Só respondo sobre as ordens de serviço. Exemplo: "quais OS do Carlos estão paradas?"'); 
    if (semValor && f.medida === 'valor') throw erro(403, 'Seu perfil não consulta valores. Pergunte sobre quantidade, prazos ou peças.'); return G.consultar(f, x);
  }

  const avisar = (userId, message) => vibe.post('/v1/notifications', { userId, message });
  function textoResumo(r, link) {
    const n = (l, t) => (l.length ? `${l.length} ${t}` : ''), pr = r.prioridades.length ? r.prioridades : r.fila.slice(0, 5);
    return [`[b]OS Quality · resumo do dia[/b]`, `${r.abertas} em aberto${[n(r.atrasadas, 'atrasada(s)'), n(r.paradas, 'parada(s)'), n(r.hoje, 'para entregar hoje'), n(r.autorizacao, 'esperando autorização'), n(r.prontas, 'pronta(s) sem retirar'), n(r.devolucao, 'para devolver'), n(r.semTecnico, 'sem técnico')].filter(Boolean).map(x => `, ${x}`).join('')}.`, pr.length && '[b]Fazer primeiro[/b]', ...pr.map((p, i) => `${i + 1}. [URL=${link(p.id)}]OS ${p.numero}[/URL] ${txt(p.cliente, 40)}: ${p.acao || `${p.status} há ${p.dias} dia(s)${p.atraso ? `, atrasada ${p.atraso} dia(s)` : ''}`}`)].filter(Boolean).join('\n');
  }
  async function enviarResumo() {
    const agora = os.agoraBR(), hoje = agora.slice(0, 10), util = new Date(`${hoje}T12:00Z`).getUTCDay() % 6 !== 0;
    if (!cfg.resumoAtivo || !cfg.resumoPara?.length || !util || cfg.resumoDia === hoje || agora.slice(11) < cfg.resumoHora) return 0;
    // Marca antes de enviar: repetir o resumo incomoda mais do que perder um.
    cfg.resumoDia = hoje; config.gravar(); const r = await resumo(true); if (!r.abertas) return 0;
    const m = await os.meta(), t = textoResumo(r, id => `https://${m.portal}/crm/type/${spa}/details/${id}/`); let n = 0;
    for (const u of cfg.resumoPara) try { await avisar(u, t); n++; } catch (e) { console.error(`resumo para ${u}: ${e.message}`); } return n;
  }
  async function vigiarRespostas() {
    if (!cfg.avisaResposta || !ia.ligada || !cfg.ia) return 0;
    const { lista } = await os.listar({}), m = await os.meta(), av = cfg.respostas ||= {}, vivas = lista.filter(o => pendeAutorizacao(o) && o.assignedById); let n = 0;
    for (const id of Object.keys(av)) if (!vivas.some(o => String(o.id) === id)) delete av[id];
    for (const o of vivas.slice(0, 30)) try {
      const s = await zap.daOs(o); if (!s) continue; const r = await resposta(o, s); if (!r || r.decisao === 'sem resposta' || av[o.id] === r.msgId) continue;
      av[o.id] = r.msgId; config.gravar();
      await avisar(o.assignedById, `OS ${o.campos.numero} (${txt(o.campos.clienteNome, 60)}): o cliente respondeu no WhatsApp: "${txt(r.trecho, 200)}". ${r.decisao === 'autorizou' ? 'Parece autorizado. Confira e registre no app.' : r.decisao === 'não autorizou' ? 'Parece que não autorizou.' : 'Precisa de resposta.'} https://${m.portal}/crm/type/${spa}/details/${o.id}/`); n++;
    } catch (e) { console.error(`resposta OS ${o.id}: ${e.message}`); }
    return n;
  }
  const ronda = async () => ({ resumos: await enviarResumo().catch(e => { console.error(`resumo: ${e.message}`); return 0; }), respostas: await vigiarRespostas().catch(e => { console.error(`respostas: ${e.message}`); return 0; }) });
  return { rascunho, osDaConversa, daOs, sugerir, resumo, perguntar, ronda, textoResumo };
}
module.exports = { createAssistente };
