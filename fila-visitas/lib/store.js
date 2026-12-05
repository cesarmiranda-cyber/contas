'use strict';
const fs = require('fs');
const path = require('path');
const { DEFAULT_CONFIG } = require('./rules');

// Banco do app (arquivo JSON, escrita atômica). Não é uma segunda fila: guarda só configuração,
// histórico de reprogramações, log/auditoria, controle de duplicidade e snapshots para detectar edições.
function createStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'state.json');
  let d = { config: {}, historico: [], log: [], bloqueios: [], cards: {}, chaves: {}, snapCards: {}, snapVisitas: {}, snapEmpresas: {}, jobs: {}, lastSweep: null };
  try { d = { ...d, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* primeiro uso */ }
  // Gravação em disco agrupada: várias alterações seguidas (varredura, sincronização) viram uma só escrita (~1 MB cada),
  // em vez de bloquear o servidor a cada alteração. Nada se perde ao desligar: grava ao sair.
  let pend = null;
  const flush = () => { if (pend) { clearTimeout(pend); pend = null; } const t = file + '.tmp'; fs.writeFileSync(t, JSON.stringify(d)); fs.renameSync(t, file); };
  const save = () => { if (!pend) pend = setTimeout(() => { pend = null; try { flush(); } catch { /* sem disco */ } }, 400); };
  if (!process.env.NODE_TEST_CONTEXT) { for (const sg of ['SIGTERM', 'SIGINT']) process.once(sg, () => { try { flush(); } catch { /* */ } process.exit(0); }); process.on('exit', () => { try { if (pend) flush(); } catch { /* */ } }); }
  // Arquivos auxiliares (ex.: último cálculo do dashboard): ficam fora do state.json para não pesar a cada gravação.
  const blobFile = nome => path.join(dir, `${String(nome).replace(/[^a-z0-9_-]/gi, '')}.json`);
  return {
    blob(nome) { try { return JSON.parse(fs.readFileSync(blobFile(nome), 'utf8')); } catch { return null; } },
    setBlob(nome, obj) { try { const t = blobFile(nome) + '.tmp'; fs.writeFileSync(t, JSON.stringify(obj)); fs.renameSync(t, blobFile(nome)); } catch { /* sem disco: segue só em memória */ } },
    get cards() { return d.cards; },
    get config() { return { ...DEFAULT_CONFIG, ...d.config, intervalos: { ...DEFAULT_CONFIG.intervalos, ...(d.config.intervalos || {}) } }; },
    setConfig(p) { d.config = { ...d.config, ...p }; save(); return this.config; },
    // duplicidade: chave empresa+segmento+cargo -> id do card aberto
    chave(k) { return d.chaves[k]; },
    setChave(k, id) { if (id) d.chaves[k] = id; else delete d.chaves[k]; save(); },
    chaves() { return d.chaves; },
    card(id) { return d.cards[id]; },
    setCard(id, v) { d.cards[id] = v; save(); },
    snapCard(id) { return d.snapCards[id]; }, setSnapCard(id, v) { d.snapCards[id] = v; save(); },
    snapVisita(id) { return d.snapVisitas[id]; }, setSnapVisita(id, v) { d.snapVisitas[id] = v; save(); },
    snapEmpresa(id) { return d.snapEmpresas[id]; }, setSnapEmpresa(id, v) { d.snapEmpresas[id] = v; save(); },
    addHistorico(h) { d.historico.unshift({ at: new Date().toISOString(), ...h }); save(); },
    get historico() { return d.historico; },
    flush,
    // Cópia diária do estado (gzip) em <pasta>/backup, guardando as últimas `manter`. Devolve o nome do arquivo criado (ou null se já existe).
    backupDiario(hojeIso, manter = 14) {
      try {
        const bdir = path.join(dir, 'backup'), alvo = path.join(bdir, `state-${hojeIso}.json.gz`);
        if (fs.existsSync(alvo)) return null;
        fs.mkdirSync(bdir, { recursive: true }); flush();
        const t = alvo + '.tmp'; fs.writeFileSync(t, require('zlib').gzipSync(fs.readFileSync(file))); fs.renameSync(t, alvo);
        const todos = fs.readdirSync(bdir).filter(f => /^state-\d{4}-\d{2}-\d{2}\.json\.gz$/.test(f)).sort();
        for (const f of todos.slice(0, Math.max(0, todos.length - manter))) fs.unlinkSync(path.join(bdir, f));
        return path.basename(alvo);
      } catch (e) { return { erro: e.message }; }
    },
    listaBackups() { try { return fs.readdirSync(path.join(dir, 'backup')).filter(f => f.endsWith('.json.gz')).sort().reverse().map(f => ({ arquivo: f, kb: Math.round(fs.statSync(path.join(dir, 'backup', f)).size / 1024) })); } catch { return []; } },
    log(tipo, msg, extra) { d.log.unshift({ at: new Date().toISOString(), tipo, msg, ...(extra || {}) }); d.log.length = Math.min(d.log.length, 1000); save(); },
    get logs() { return d.log; },
    filtrarLogs(manter) { const n = d.log.length; d.log = d.log.filter(manter); if (d.log.length !== n) save(); return n - d.log.length; },
    addBloqueio(b) { d.bloqueios.unshift({ at: new Date().toISOString(), ...b }); d.bloqueios.length = Math.min(d.bloqueios.length, 500); save(); },
    get bloqueios() { return d.bloqueios; },
    job(k) { return d.jobs[k]; }, setJob(k, v) { d.jobs[k] = v; save(); },
    get lastSweep() { return d.lastSweep; }, setLastSweep(v) { d.lastSweep = v; save(); },
  };
}
module.exports = { createStore };
