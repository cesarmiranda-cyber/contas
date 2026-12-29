'use strict';
const zlib = require('zlib'), crypto = require('crypto'), http = require('http'), fs = require('fs'), path = require('path');
const { createVibe } = require('./lib/vibe');
const { createOs } = require('./lib/os');
const { setup } = require('./lib/setup');
const { LISTAS } = require('./lib/campos');
const R = require('./lib/regras');
const { erro, PAPEIS, pode } = R;
const { createPublico } = require('./lib/publico');
const { createIa } = require('./lib/ia');
const { createZap } = require('./lib/zap');
const { createEnvio } = require('./lib/envio');
const { createFunil } = require('./lib/funil');
const { createAssistente } = require('./lib/assistente');
const { limparPrecos, lerPrecos } = require('./lib/gestao');

const PADRAO = { perfis: {}, papeis: {}, acessos: [], visitas: {}, diasParada: 3, alertaParada: true, tarefaPronto: true, tarefaTecnico: false, autoAutorizar: false, ia: true, canal: 0, tecnicos: [], precos: [], avisaResposta: true, resumoAtivo: false, resumoHora: '07:45', resumoPara: [], resumoDia: '', respostas: {}, avisadas: {}, faltaTarefa: {}, ultimaOs: 0, funilAbre: true, funilDesde: '', funilFeitos: {} };
function criarConfig(dir) {
  const arq = path.join(dir, 'config.json'); let dados = structuredClone(PADRAO);
  const le = f => { const v = JSON.parse(fs.readFileSync(f, 'utf8')); if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('conteúdo inválido'); return v; };
  // Arquivo danificado: volta à cópia anterior. Sem cópia boa, a partida para: melhor que perder os perfis em silêncio.
  if (fs.existsSync(arq)) { let v; try { v = le(arq); } catch (e) { if (!fs.existsSync(arq + '.bak')) throw e; v = le(arq + '.bak'); console.error(`configuração danificada (${e.message}): usando a cópia anterior`); fs.copyFileSync(arq, `${arq}.ruim`); fs.copyFileSync(arq + '.bak', arq); } dados = { ...dados, ...v }; }
  function gravar() {
    fs.mkdirSync(dir, { recursive: true }); const f = fs.openSync(arq + '.tmp', 'w', 0o600); try { fs.writeFileSync(f, JSON.stringify(dados)); fs.fsyncSync(f); } finally { fs.closeSync(f); }
    if (fs.existsSync(arq)) fs.copyFileSync(arq, arq + '.bak'); fs.renameSync(arq + '.tmp', arq);
  }
  // Para registros de apoio: disco cheio não pode impedir ninguém de trabalhar.
  return { dados, gravar, anotar() { try { this.gravar(); } catch (e) { console.error(`configuração não gravada: ${e.message}`); } } };
}
const SEC = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'self' https://*.bitrix24.com.br https://*.bitrix24.com",
};
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp' };

function createApp({ vibe, spa, dataDir, dev = null, publico = createPublico(), ia = createIa() }) {
  const config = criarConfig(dataDir), os = createOs({ vibe, spa, config }), zap = createZap({ vibe, config }), envio = createEnvio({ os, zap }), funil = createFunil({ vibe, os, config, spa }), as = createAssistente({ vibe, spa, os, zap, ia, config });
  // Identidade injetada pelo gateway da Vibecode; o navegador não consegue forjar estes cabeçalhos.
  // Perfis de fábrica + ajustes e perfis criados pela empresa. Os fixos vêm por último: nada os sobrescreve.
  const papeis = () => ({ ...PAPEIS, ...config.dados.papeis, admin: PAPEIS.admin, sem: PAPEIS.sem });
  const comPerfil = u => { const t = papeis(), papel = Object.hasOwn(t, u.papel) ? u.papel : 'sem'; return { ...u, papel, perfil: t[papel] }; };
  function quem(req) {
    if (dev) return comPerfil({ ...dev, papel: req.headers['x-dev-papel'] || dev.papel });
    const id = String(req.headers['x-vibe-user-id'] || ''); if (!/^\d{1,12}$/.test(id)) return null;
    let nome = ''; try { nome = decodeURIComponent(String(req.headers['x-vibe-user-name-encoded'] || '')); } catch { /* sem nome */ }
    const portalAdmin = String(req.headers['x-vibe-user-role'] || '').toUpperCase() === 'ADMIN';
    return comPerfil({ id: +id, nome: R.txt(nome, 120) || `Usuário ${id}`, papel: portalAdmin ? 'admin' : config.dados.perfis[id] || 'sem', portalAdmin });
  }
  const exige = (u, a) => { if (!pode(u.perfil, a)) throw erro(403, 'Seu perfil não permite esta ação.'); };
  // Tudo que devolve uma OS passa por aqui: quem não vê valores ou contato recebe a OS sem eles.
  const ve = (u, r) => (!r || !(R.semValor(u.perfil) || R.semContato(u.perfil)) ? r : Array.isArray(r.lista) ? { ...r, lista: r.lista.map(o => R.ocultar(o, u.perfil)) } : r.campos ? R.ocultar(r, u.perfil) : r);
  const idDe = v => { if (!/^\d{1,12}$/.test(String(v))) throw erro(400, 'OS inválida.'); return String(v); };
  const comIa = (u, acao) => { exige(u, acao); if (!ia.ligada || !config.dados.ia) throw erro(503, 'A IA está desligada neste app.'); ia.freio(u.id); };
  // Quem deu ou tirou acesso de quem. Só cresce: a tela mostra, mas ninguém apaga.
  const ultimosAcessos = () => (config.dados.acessos || []).slice(-100).reverse();
  async function anotarAcessos(antes, depois, u) {
    const ids = [...new Set([...Object.keys(antes || {}), ...Object.keys(depois)])].filter(id => (antes?.[id] || 'sem') !== (depois[id] || 'sem')); if (!ids.length) return;
    const nomes = new Map((await os.usuarios().catch(() => [])).map(x => [String(x.id), x.nome])), t = papeis(), nome = p => t[p || 'sem']?.nome || 'Perfil excluído';
    config.dados.acessos = [...(config.dados.acessos || []), ...ids.map(id => ({ em: os.agoraBR(), id: +id, nome: nomes.get(id) || `Usuário ${id}`, de: nome(antes?.[id]), para: nome(depois[id]), por: u.nome, porId: u.id }))].slice(-2000);
  }
  const anotarPerfil = (nome, texto, u) => { config.dados.acessos = [...(config.dados.acessos || []), { em: os.agoraBR(), perfil: true, nome, texto, por: u.nome, porId: u.id }].slice(-2000); };
  const listaPapeis = () => Object.entries(papeis()).map(([id, p]) => ({ id, nome: p.nome, pode: p.pode, fixo: R.FIXOS.includes(id), fabrica: Object.hasOwn(PAPEIS, id), ajustado: Object.hasOwn(PAPEIS, id) && Object.hasOwn(config.dados.papeis, id) }));
  const respostaPapeis = id => ({ id, papeis: listaPapeis(), acessos: ultimosAcessos() });
  function salvarPapel(b, u) {
    const t = papeis(), novo = b.id === undefined || b.id === '', id = novo ? `p${crypto.randomBytes(5).toString('hex')}` : String(b.id), nome = R.txt(b.nome, 40);
    if (!novo && !Object.hasOwn(t, id)) throw erro(404, 'Este perfil não existe mais. Recarregue a página.');
    if (R.FIXOS.includes(id)) throw erro(400, 'Este perfil não pode ser alterado.');
    if (nome.length < 2) throw erro(400, 'Dê um nome ao perfil.');
    if (Object.entries(t).some(([k, p]) => k !== id && R.norm(p.nome) === R.norm(nome))) throw erro(400, 'Já existe um perfil com esse nome.');
    if (novo && Object.keys(config.dados.papeis).length >= 40) throw erro(400, 'Limite de 40 perfis.');
    const lista = R.limparPode(b.pode), antes = novo ? [] : t[id].pode, rot = l => l.map(a => R.ACAO.get(a)?.nome || a).join(', '), mais = lista.filter(a => !antes.includes(a)), menos = antes.filter(a => !lista.includes(a));
    if (novo) anotarPerfil(nome, 'criado', u);
    else { const m = [t[id].nome !== nome && `antes se chamava “${t[id].nome}”`, mais.length && `liberado: ${rot(mais)}`, menos.length && `retirado: ${rot(menos)}`].filter(Boolean); if (!m.length) return respostaPapeis(id); anotarPerfil(nome, m.join('; '), u); }
    config.dados.papeis[id] = { nome, pode: lista }; config.gravar(); return respostaPapeis(id);
  }
  // Perfil de fábrica volta ao original; perfil criado só sai quando ninguém o usa.
  async function apagarPapel(id, u) {
    if (R.FIXOS.includes(id) || !Object.hasOwn(config.dados.papeis, id)) throw erro(400, 'Não há o que desfazer neste perfil.');
    const fabrica = Object.hasOwn(PAPEIS, id), ativos = new Set((await os.usuarios()).map(x => String(x.id))), usam = Object.keys(config.dados.perfis).filter(k => config.dados.perfis[k] === id), n = usam.filter(k => ativos.has(k)).length;
    if (!fabrica && n) throw erro(409, `${n === 1 ? '1 pessoa usa' : `${n} pessoas usam`} este perfil. Troque o perfil ${n === 1 ? 'dela' : 'delas'} e salve antes de excluir.`);
    // Quem saiu da empresa não aparece na tela para trocar: o acesso antigo sai junto com o perfil.
    if (!fabrica && usam.length) { const novo = { ...config.dados.perfis }; for (const k of usam) delete novo[k]; const a = config.dados.perfis; config.dados.perfis = novo; await anotarAcessos(a, novo, u); }
    anotarPerfil(config.dados.papeis[id].nome, fabrica ? 'voltou ao padrão' : 'excluído', u); delete config.dados.papeis[id]; config.gravar(); return respostaPapeis(id);
  }
  // Último acesso e se é administrador do Bitrix: só dá para saber quando a pessoa entra.
  function anotarVisita(u) {
    const v = config.dados.visitas[u.id], em = os.agoraBR(), admin = !!u.portalAdmin; if (v && v.admin === admin && Date.parse(`${em}Z`) - Date.parse(`${v.em}Z`) < 6e5) return;
    config.dados.visitas[u.id] = { em, admin }; config.anotar();
  }
  const rotas = [
    ['GET', /^\/api\/inicio$/, async (_, u) => {
      const [m, usuarios] = await Promise.all([os.meta(), os.usuarios()]), p = u.perfil; anotarVisita(u);
      if (pode(p, 'cliente')) zap.aquecer();   // a tela Conversas abre pronta
      return { eu: { id: u.id, nome: u.nome, papel: u.papel, papelNome: p.nome, pode: p.pode, edita: R.grava(p) }, etapas: m.etapas, faltam: m.faltam.length, listas: LISTAS, usuarios, portal: m.portal, spa, diasParada: config.dados.diasParada, ia: ia.ligada && config.dados.ia, precos: config.dados.precos.length, agora: os.agoraBR() };
    }],
    ['GET', /^\/api\/os$/, async ({ q }, u) => ve(u, await os.listar({ q: q.get('q') || '', fresco: q.get('fresco') === '1' }))],
    ['POST', /^\/api\/os$/, async ({ b }, u) => { exige(u, 'criar'); return ve(u, await os.criar(b, u)); }],
    ['GET', /^\/api\/os\/(\d+)$/, async ({ p }, u) => ve(u, await os.obter(p[0]))],
    ['PUT', /^\/api\/os\/(\d+)$/, async ({ p, b }, u) => { if (!R.grava(u.perfil)) exige(u, 'cabecalho'); return ve(u, await os.salvar(p[0], b, u)); }],
    ['POST', /^\/api\/os\/(\d+)\/status$/, async ({ p, b }, u) => { exige(u, 'status'); return ve(u, await os.mudarStatus(p[0], b, u)); }],
    ['POST', /^\/api\/os\/(\d+)\/tarefa$/, async ({ p, b }, u) => { exige(u, 'tarefa'); return os.criarTarefa(p[0], b, u); }],
    ['POST', /^\/api\/os\/(\d+)\/arquivo\/(\w+)$/, async ({ p, b }, u) => ve(u, await os.anexar(p[0], p[1], b, u))],
    ['GET', /^\/api\/serie$/, async ({ q }) => os.porSerie(q.get('s') || '', q.get('menos') || 0)],
    ['GET', /^\/api\/clientes$/, async ({ q }, u) => { exige(u, 'cliente'); return os.buscarClientes(q.get('q') || ''); }],
    ['GET', /^\/api\/clientes\/(\w+)\/(\d+)$/, async ({ p }, u) => { exige(u, 'cliente'); return os.detalheCliente(p[0], p[1]); }],
    ['POST', /^\/api\/clientes$/, async ({ b }, u) => { exige(u, 'cliente'); return os.novoCliente(b); }],
    ['GET', /^\/api\/cnpj$/, async ({ q }, u) => { exige(u, 'cliente'); return publico.cnpj(q.get('n') || ''); }],
    ['GET', /^\/api\/cep$/, async ({ q }, u) => { exige(u, 'cliente'); return publico.cep(q.get('n') || ''); }],
    ['POST', /^\/api\/ia\/pedido$/, async ({ b }, u) => { comIa(u, 'criar'); return ia.lerPedido(b.texto, os.agoraBR().slice(0, 10)); }],
    ['POST', /^\/api\/ia\/etiqueta$/, async ({ b }, u) => { comIa(u, 'itens'); return ia.lerEtiqueta(b.base64, b.tipo); }],
    ['POST', /^\/api\/ia\/laudo$/, async ({ b }, u) => { comIa(u, 'laudo'); return ia.laudo(await os.obter(idDe(b.id))); }],
    ['POST', /^\/api\/ia\/mensagem$/, async ({ b }, u) => { comIa(u, 'cliente'); const o = await os.obter(idDe(b.id)), m = await os.meta(); return ia.mensagem(o, m.etapas.find(e => e.id === o.stageId)?.nome || '', b.pedido); }],
    ['POST', /^\/api\/ia\/transcrever$/, async ({ b }, u) => { comIa(u, ['criar', 'status', 'laudo', 'cliente'].find(a => pode(u.perfil, a)) || 'criar'); return ia.transcrever(b.base64, b.tipo); }],
    ['POST', /^\/api\/ia\/teste$/, async ({ b }, u) => { comIa(u, 'laudo'); return ia.lerTeste((await os.obter(idDe(b.id))).itens, b.texto); }],
    ['POST', /^\/api\/ia\/folha$/, async ({ b }, u) => { comIa(u, 'laudo'); return ia.lerFolha((await os.obter(idDe(b.id))).itens, b.imagens); }],
    ['POST', /^\/api\/ia\/orcamento$/, async ({ b }, u) => { comIa(u, 'orcamento'); return ia.orcamento(await os.obter(idDe(b.id)), config.dados.precos); }],
    ['POST', /^\/api\/precos\/ler$/, async ({ b }, u) => { exige(u, 'config'); return lerPrecos(b.texto); }],
    ['POST', /^\/api\/ia\/pergunta$/, async ({ b }, u) => { comIa(u, 'status'); return as.perguntar(b.texto, R.semValor(u.perfil)); }],
    ['POST', /^\/api\/sugestao$/, async ({ b }, u) => { exige(u, 'cabecalho'); return as.sugerir(b); }],
    ['GET', /^\/api\/resumo$/, async ({ q }, u) => { exige(u, 'status'); return as.resumo(q.get('fresco') === '1', R.semValor(u.perfil)); }],
    ['GET', /^\/api\/precos$/, async (_, u) => { exige(u, 'orcamento'); return config.dados.precos; }],
    ['PUT', /^\/api\/precos$/, async ({ b }, u) => { exige(u, 'config'); config.dados.precos = limparPrecos(b.precos); config.gravar(); return { ok: true, total: config.dados.precos.length }; }],
    ['GET', /^\/api\/canais$/, async (_, u) => { exige(u, 'config'); return { lista: await zap.canais(), atual: (await zap.linha().catch(() => null))?.id || 0 }; }],
    // Conversas têm dados de clientes: só quem atende.
    ['GET', /^\/api\/conversas$/, async (_, u) => { exige(u, 'cliente'); return { canal: (await zap.linha()).nome, ...await zap.listar() }; }],
    ['GET', /^\/api\/conversas\/(\d+)$/, async ({ p }, u) => { exige(u, 'cliente'); const [conversa, mensagens, daqui] = await Promise.all([zap.conversa(p[0]), zap.mensagens(p[0]), as.osDaConversa(p[0])]); return { conversa: { ...conversa, travada: await zap.travada(conversa) }, mensagens, os: daqui }; }],
    ['POST', /^\/api\/conversas\/(\d+)$/, async ({ p, b }, u) => { exige(u, 'cliente'); const alvo = b.os ? idDe(b.os) : '', r = await zap.enviar(p[0], b.texto, b.chave, u); if (alvo) await os.comentar(alvo, `WhatsApp enviado por ${u.nome}: ${R.txt(b.texto, 500)}`); return r; }],
    ['POST', /^\/api\/conversas\/(\d+)\/rascunho$/, async ({ p }, u) => { comIa(u, 'criar'); exige(u, 'cliente'); return as.rascunho(p[0]); }],
    ['POST', /^\/api\/os\/(\d+)\/enviar$/, async ({ p, b }, u) => { exige(u, 'cliente'); return envio.enviar(p[0], b, u); }],
    ['GET', /^\/api\/os\/(\d+)\/conversa$/, async ({ p }, u) => { exige(u, 'cliente'); return as.daOs(p[0], ia.ligada && config.dados.ia); }],
    ['POST', /^\/api\/os\/(\d+)\/guardar$/, async ({ p, b }, u) => { exige(u, 'cliente'); if (!['fotosEntrada', 'autorizacaoArq'].includes(b.campo)) throw erro(400, 'Campo inválido.'); const f = await zap.arquivo(idDe(b.chatId), idDe(b.arquivo)); return os.anexar(p[0], b.campo, { nome: f.nome, base64: f.buf.toString('base64') }, u); }],
    ['GET', /^\/api\/produtos$/, async ({ q }, u) => { const l = await os.produtos(q.get('q') || ''); return R.semValor(u.perfil) ? l.map(({ preco, ...x }) => x) : l; }],
    ['GET', /^\/api\/relatorios$/, async ({ q }, u) => { exige(u, 'relatorios'); const d = k => { const v = q.get(k) || ''; if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw erro(400, 'Período inválido.'); return v; }; return os.relatorios(d('de'), d('ate')); }],
    ['GET', /^\/api\/config$/, async (_, u) => { exige(u, 'config'); const { avisadas, faltaTarefa, ultimaOs, precos, respostas, resumoDia, acessos, funilDesde, funilFeitos, ...c } = config.dados; return { ...c, acessos: ultimosAcessos(), iaPronta: ia.ligada, iaUso: ia.ligada ? await ia.cota() : null, proximaOs: await os.maiorNumero().catch(() => ultimaOs) + 1, papeis: listaPapeis(), acoes: R.ACOES }; }],
    ['PUT', /^\/api\/config$/, async ({ b }, u) => {
      exige(u, 'config');
      const d = config.dados;
      if (b.perfis && typeof b.perfis === 'object') { const n = {}; for (const [id, p] of Object.entries(b.perfis)) if (/^\d{1,12}$/.test(id) && Object.hasOwn(papeis(), p) && p !== 'sem') n[id] = p; const a = d.perfis; d.perfis = n; await anotarAcessos(a, n, u); }
      // Só o que esta pessoa mudou: uma aba aberta há tempo não devolve acesso que outro administrador já tirou.
      if (b.mudaPerfis && typeof b.mudaPerfis === 'object') { const n = { ...d.perfis }; for (const [id, p] of Object.entries(b.mudaPerfis)) { if (!/^\d{1,12}$/.test(id)) continue; if (!Object.hasOwn(papeis(), p)) throw erro(409, 'Um dos perfis escolhidos foi excluído. Recarregue a página.'); if (p === 'sem') delete n[id]; else n[id] = p; } const a = d.perfis; d.perfis = n; await anotarAcessos(a, n, u); }
      if (b.diasParada !== undefined) { const n = Number(b.diasParada); if (!Number.isInteger(n) || n < 1 || n > 90) throw erro(400, 'Dias para alerta: de 1 a 90.'); d.diasParada = n; }
      for (const k of ['alertaParada', 'tarefaPronto', 'tarefaTecnico', 'autoAutorizar', 'ia', 'avisaResposta', 'resumoAtivo', 'funilAbre']) if (typeof b[k] === 'boolean') d[k] = b[k];
      for (const k of ['tecnicos', 'resumoPara']) if (Array.isArray(b[k])) d[k] = [...new Set(b[k].map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 100);
      if (b.canal !== undefined) { const n = Number(b.canal) || 0; if (n && !(await zap.canais()).some(c => c.id === n)) throw erro(400, 'Este canal não existe mais no Bitrix.'); d.canal = n; }
      if (b.resumoHora !== undefined) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.resumoHora)) throw erro(400, 'Hora do resumo inválida.'); d.resumoHora = b.resumoHora; }
      if (b.proximaOs !== undefined) {
        const n = Number(b.proximaOs), min = await os.maiorNumero() + 1;
        if (!Number.isInteger(n) || n < min || n > 9999999) throw erro(400, `O número da próxima OS precisa ser ${min} ou maior.`);
        d.ultimaOs = n - 1;
      }
      config.gravar(); return { ok: true, acessos: ultimosAcessos() };
    }],
    ['POST', /^\/api\/papeis$/, async ({ b }, u) => { exige(u, 'config'); return salvarPapel(b, u); }],
    ['POST', /^\/api\/papeis\/([a-z0-9]{1,20})\/apagar$/, async ({ p }, u) => { exige(u, 'config'); return apagarPapel(p[0], u); }],
    ['POST', /^\/api\/setup$/, async ({ b }, u) => { exige(u, 'config'); const r = await setup(vibe, spa, { aplicar: b.aplicar === true }); await os.meta(true); return r; }],
  ];
  const aceitaGzip = req => /\bgzip\b/.test(req?.headers['accept-encoding'] || '');
  const envia = (res, code, o) => {
    const t = Buffer.from(JSON.stringify(o)), h = { ...SEC, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding' };
    if (t.length < 1400 || !aceitaGzip(res.req)) { res.writeHead(code, h); return res.end(t); }
    zlib.gzip(t, { level: 4 }, (e, z) => { res.writeHead(code, e ? h : { ...h, 'Content-Encoding': 'gzip' }); res.end(e ? t : z); });
  };
  // Arquivos da tela ficam em memória, já comprimidos; o navegador só baixa de novo quando o conteúdo muda.
  const telas = new Map();
  async function tela(f) {
    if (telas.has(f) && !dev) return telas.get(f);
    const b = await fs.promises.readFile(path.join(__dirname, 'public', f)).catch(() => null); if (!b) return null;
    const v = { b, z: await new Promise((ok, no) => zlib.gzip(b, { level: 9 }, (e, z) => (e ? no(e) : ok(z)))), tag: `"${crypto.createHash('sha256').update(b).digest('base64url').slice(0, 20)}"` }; telas.set(f, v); return v;
  }
  const corpo = req => new Promise((ok, no) => {
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return no(erro(415, 'Content-Type deve ser application/json.'));
    const ch = []; let n = 0, morto = false;
    req.on('data', c => { n += c.length; if (n > 15e6) { if (!morto) { morto = true; ch.length = 0; no(erro(413, 'Arquivo acima de 10 MB.')); } } else if (!morto) ch.push(c); });
    req.on('end', () => { if (morto) return; try { const v = JSON.parse(Buffer.concat(ch).toString('utf8') || '{}'); if (!v || typeof v !== 'object' || Array.isArray(v)) throw 0; ok(v); } catch { no(erro(400, 'JSON inválido.')); } });
    req.on('error', () => no(erro(400, 'Requisição interrompida.')));
  });
  const mesmaOrigem = req => { const s = req.headers['sec-fetch-site']; if (s) return s === 'same-origin' || s === 'none'; const o = req.headers.origin; if (!o) return true; try { return new URL(o).host === req.headers.host; } catch { return false; } };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/health') return envia(res, 200, { ok: true, chave: vibe.pronto, ia: ia.ligada });
      if (!url.pathname.startsWith('/api/')) {
        const f = url.pathname === '/' ? '/index.html' : url.pathname, ext = path.extname(f);
        if (!/^\/[\w-]+\.(html|js|mjs|css|svg|webp)$/.test(f)) return envia(res, 404, { erro: 'Não encontrado.' });
        const d = await tela(f); if (!d) return envia(res, 404, { erro: 'Não encontrado.' });
        const cab = { ...SEC, 'Content-Type': MIME[ext], 'Cache-Control': 'no-cache', ETag: d.tag, Vary: 'Accept-Encoding' };
        if ((req.headers['if-none-match'] || '').includes(d.tag.slice(1, -1))) { res.writeHead(304, cab); return res.end(); }
        const z = aceitaGzip(req); res.writeHead(200, z ? { ...cab, 'Content-Encoding': 'gzip' } : cab); return res.end(z ? d.z : d.b);
      }
      const u = quem(req); if (!u) throw erro(401, 'Abra o app pelo Bitrix24 para se identificar.');
      // Quem não tem perfil não vê nada: as OS têm telefone e valores de clientes.
      if (u.papel === 'sem') throw erro(403, 'Você ainda não tem acesso às ordens de serviço. Peça a um administrador para definir seu perfil em Configurações.');
      if (req.method !== 'GET' && !mesmaOrigem(req)) throw erro(403, 'Origem não permitida.');
      const arq = req.method === 'GET' && url.pathname.match(/^\/api\/os\/(\d+)\/arquivo\/(\w+)\/(\d+)$/), zarq = req.method === 'GET' && url.pathname.match(/^\/api\/conversas\/(\d+)\/arquivo\/(\d+)$/);
      if (arq || zarq) {
        if (zarq) exige(u, 'cliente');
        if (arq && (R.semValor(u.perfil) || R.semContato(u.perfil)) && R.SO_ATENDIMENTO.includes(arq[2])) throw erro(403, 'Seu perfil não abre este documento.');
        const buf = zarq ? (await zap.arquivo(zarq[1], zarq[2])).buf : Buffer.from(await (await os.baixar(arq[1], arq[2], arq[3])).arrayBuffer());
        // O tipo vem do conteúdo, nunca do nome: um arquivo disfarçado não vira página no domínio do app.
        const hx = buf.subarray(0, 12).toString('latin1');
        const tipo = hx.startsWith('\xff\xd8\xff') ? 'image/jpeg' : hx.startsWith('\x89PNG') ? 'image/png' : hx.startsWith('GIF8') ? 'image/gif' : hx.startsWith('RIFF') && hx.slice(8) === 'WEBP' ? 'image/webp' : hx.startsWith('%PDF') ? 'application/pdf' : hx.startsWith('ID3') || /^\xff[\xe2-\xfb]/.test(hx) ? 'audio/mpeg' : hx.startsWith('OggS') ? 'audio/ogg' : hx.startsWith('RIFF') && hx.slice(8) === 'WAVE' ? 'audio/wav' : hx.slice(4, 8) === 'ftyp' ? 'audio/mp4' : 'application/octet-stream';
        res.writeHead(200, { ...SEC, 'Content-Type': tipo, 'Cache-Control': 'private, max-age=3600', 'Content-Disposition': tipo === 'application/octet-stream' ? 'attachment' : 'inline' }); return res.end(buf);
      }
      const doc = req.method === 'GET' && url.pathname.match(/^\/api\/os\/(\d+)\/pdf\/(\w+)$/);
      if (doc) { const d = await envio.gerar(doc[1], doc[2], u); res.writeHead(200, { ...SEC, 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${d.nome}"` }); return res.end(d.buf); }
      for (const [met, re, fn] of rotas) {
        const mt = met === req.method && url.pathname.match(re); if (!mt) continue;
        const b = req.method === 'GET' ? null : await corpo(req);
        return envia(res, 200, await fn({ p: mt.slice(1), q: url.searchParams, b }, u) ?? {});
      }
      throw erro(404, 'Não encontrado.');
    } catch (e) {
      if (!e.status) console.error(e);
      if (!res.headersSent) envia(res, e.status || 500, { erro: e.status ? e.message : 'Erro interno. Tente de novo.' }); else res.end();
    }
  });
  return { server, os, config, zap, as, funil };
}
module.exports = { createApp };

if (require.main === module) {
  const vibe = createVibe({ base: process.env.VIBE_URL, key: process.env.VIBE_API_KEY });
  // Segunda chave, só com escopo de IA. A chave principal nunca é usada para IA, nem esta para o CRM.
  const ia = createIa({ base: process.env.VIBE_URL, key: process.env.VIBE_IA_KEY });
  const app = createApp({ vibe, ia, spa: Number(process.env.SPA_ID) || 1078, dataDir: process.env.DATA_DIR || path.join(__dirname, 'data') });
  app.server.listen(+process.env.PORT || 3000, '0.0.0.0', () => console.log('OS Quality no ar'));
  let rodando = false;
  const ronda = async () => { if (rodando || !vibe.pronto) return; rodando = true; try { const r = await app.os.ronda(); const x = await app.as.ronda(); if (r.acertadas || r.avisos || x.resumos || x.respostas) console.log('ronda', { ...r, ...x }); } catch (e) { console.error('ronda:', e.message); } finally { rodando = false; } };
  // Aquece etapas, campos e usuários para o primeiro acesso não esperar.
  if (vibe.pronto) Promise.all([app.os.meta().then(() => app.os.listar()), app.os.usuarios()]).catch(e => console.error('partida:', e.message));
  // Atualização ou desligamento: termina o que está gravando antes de sair.
  let saindo = false; for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => {
    if (saindo) return; saindo = true; setTimeout(() => process.exit(0), 12000).unref();
    app.server.close(() => app.os.emDia().finally(() => process.exit(0))); app.server.closeIdleConnections();
  });
  // O Bitrix não avisa o app quando um card muda de etapa: ele olha o funil a cada minuto e logo ao ligar.
  const olhaFunil = () => { if (vibe.pronto) app.funil.olhar().then(n => { if (n) console.log(`funil: ${n} OS aberta(s)`); }, e => console.error('funil:', e.message)); };
  setTimeout(olhaFunil, 4000).unref(); setInterval(olhaFunil, 60000).unref();
  setTimeout(ronda, 20000).unref(); setInterval(ronda, 15 * 60000).unref();
}
