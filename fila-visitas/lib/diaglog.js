// Registro de diagnóstico: uma linha JSON por evento, em arquivo próprio (não pesa o estado do app).
// Guarda os últimos ~3000 eventos; gira o arquivo sozinho. Nunca grava tokens, senhas, conteúdo de áudio ou texto digitado.
const fs = require('fs');
const path = require('path');

function createDiagLog(dir, { max = 3000, bytes = 1.5e6 } = {}) {
  const arq = path.join(dir, 'diag.jsonl');
  let fila = [], t = null, tamanho = 0;
  try { tamanho = fs.statSync(arq).size; } catch {}
  const limpa = v => typeof v === 'string' ? v.replace(/(vibe_[a-z_]*|Bearer\s+|rest\/\d+\/)[A-Za-z0-9_.-]{8,}/gi, '$1…').slice(0, 400) : v;
  const seguro = o => { const r = {}; for (const [k, v] of Object.entries(o || {}).slice(0, 20)) r[String(k).slice(0, 30)] = typeof v === 'object' && v ? JSON.stringify(v).slice(0, 300) : limpa(v); return r; };
  function grava() {
    t = null; if (!fila.length) return;
    const txt = fila.map(e => JSON.stringify(e)).join('\n') + '\n'; fila = [];
    try {
      fs.mkdirSync(dir, { recursive: true }); fs.appendFileSync(arq, txt); tamanho += Buffer.byteLength(txt);
      if (tamanho > bytes) { const l = fs.readFileSync(arq, 'utf8').split('\n').filter(Boolean).slice(-max); fs.writeFileSync(arq, l.join('\n') + '\n'); tamanho = Buffer.byteLength(l.join('\n')) + 1; }
    } catch {}
  }
  const agenda = () => { if (!t) t = setTimeout(grava, 500); };
  return {
    // origem: 'servidor' | 'cliente'; tipo: 'req' | 'erro' | 'voz' | 'js' | 'rede' | ...
    registra(origem, tipo, msg, dados) { fila.push({ at: new Date().toISOString(), origem, tipo: String(tipo).slice(0, 20), msg: limpa(String(msg || '')), ...seguro(dados) }); agenda(); },
    flush: grava,
    ler({ n = 300, origem, tipo, uid, q } = {}) {
      grava();
      let l = []; try { l = fs.readFileSync(arq, 'utf8').split('\n').filter(Boolean).map(x => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean); } catch {}
      if (origem) l = l.filter(e => e.origem === origem);
      if (tipo) l = l.filter(e => e.tipo === tipo);
      if (uid) l = l.filter(e => String(e.uid) === String(uid));
      if (q) { const k = String(q).toLowerCase(); l = l.filter(e => JSON.stringify(e).toLowerCase().includes(k)); }
      return l.slice(-n).reverse();
    },
  };
}
module.exports = { createDiagLog };
