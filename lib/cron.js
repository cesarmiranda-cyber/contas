'use strict';
// Cronograma de visitas (Assessoria Recorrente / RT): lógica pura — semanas, validação, carga, recorrência e feriados.
const crypto = require('crypto');
const FER = require('./feriados');
const uid = p => `${p}_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
const bad = m => Object.assign(new Error(m), { status: 400 });
const STATUS = { agendada: 'Agendada', realizada: 'Realizada', remarcada: 'Remarcada', faltou: 'Não aconteceu', cancelada: 'Cancelada' };
const DIAS = ['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado', 'Domingo'];
const txt = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const existe = v => /^20[2-9]\d-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;   // 30/02 e ano digitado errado não passam
const dataOk = v => { v = txt(v, 10); if (!existe(v)) throw bad('Data inválida (use AAAA-MM-DD).'); return v; };
const horaOk = v => { v = txt(v, 5); if (v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw bad('Horário inválido (use HH:MM).'); return v; };
const dow = d => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;   // 0 = segunda … 6 = domingo
const segunda = d => FER.somaDias(d, -dow(d));
const semana = d => { const s = segunda(d); return [0, 1, 2, 3, 4].map(i => FER.somaDias(s, i)); };
const fmtMin = m => `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;

function validaVisita(p, { consultoraOk, clienteOk }) {
  const data = dataOk(p.data), min = Math.round(Number(p.min));
  if (!Number.isFinite(min) || min < 15 || min > 720) throw bad('A duração deve ficar entre 15 minutos e 12 horas.');
  const consultora = txt(p.consultora, 40); if (!consultora || !consultoraOk(consultora)) throw bad('Escolha a consultora.');
  const clienteId = txt(p.clienteId, 40); if (!clienteId || !clienteOk(clienteId)) throw bad('Escolha o cliente.');
  const status = STATUS[p.status] ? p.status : 'agendada';
  return { data, hora: horaOk(p.hora), min, consultora, clienteId, status, obs: txt(p.obs, 500) };
}
function validaCliente(p) {
  const nome = txt(p.nome, 120); if (nome.length < 2) throw bad('Informe o nome do cliente.');
  return { nome, restricao: txt(p.restricao, 300), freqTxt: txt(p.freqTxt, 40), horasTxt: txt(p.horasTxt, 40), consultoraPadrao: txt(p.consultoraPadrao, 40), contatoBitrixId: txt(p.contatoBitrixId, 12).replace(/\D/g, ''), contatoNome: txt(p.contatoNome, 120), empresaBitrixId: txt(p.empresaBitrixId, 12).replace(/\D/g, ''), cidade: txt(p.cidade, 80), uf: txt(p.uf, 2).toUpperCase(), dealId: txt(p.dealId, 12).replace(/\D/g, ''), ativo: p.ativo !== false };
}
// Feriados do dia para o cliente (devolve lista de feriados que valem de fato, mais facultativos à parte).
function feriadoDoDia(cliente, data, custom, cacheAno) {
  const ano = Number(data.slice(0, 4)), k = `${ano}|${cliente.cidade}|${cliente.uf}`;
  let m = cacheAno.get(k); if (!m) { const de = a => FER.feriados({ cidade: cliente.cidade, uf: cliente.uf, ano: a, custom }); m = new Map([...de(ano), ...[...de(ano + 1)].filter(([x]) => x.slice(5, 7) === '01')]); cacheAno.set(k, m); }   // janeiro do ano seguinte: a visita que passa da virada não cai em 1º/01
  const l = m.get(data) || []; return { feriado: l.filter(x => !x.facultativo), facultativo: l.filter(x => x.facultativo), mapa: m };
}
function marcaFeriados(visitas, clientesPorId, custom) {
  const cache = new Map();
  return visitas.map(v => {
    const c = clientesPorId.get(v.clienteId); if (!c) return { ...v, feriado: null };
    const f = feriadoDoDia(c, v.data, custom, cache), ativo = v.status === 'agendada';
    return { ...v, feriado: ativo && f.feriado.length ? f.feriado.map(x => x.nome).join(' / ') : null, facultativo: ativo && f.facultativo.length ? f.facultativo.map(x => x.nome).join(' / ') : null,
      sugestao: ativo && f.feriado.length ? FER.proximoUtil(v.data, f.mapa) : '' };
  });
}
const cargaPorConsultora = visitas => { const r = {}; for (const v of visitas) if (v.status !== 'cancelada' && v.status !== 'remarcada' && v.status !== 'faltou') r[v.consultora] = (r[v.consultora] || 0) + v.min; return r; };

// Recorrências a partir do histórico de semanas: aparece em toda semana = semanal; em semanas alternadas = quinzenal.
function derivaModelos(visitas, semanasBase) {
  const g = new Map();
  for (const v of visitas) { if (v.status === 'cancelada') continue; const k = `${v.clienteId}|${v.consultora}|${dow(v.data)}`, x = g.get(k) || { clienteId: v.clienteId, consultora: v.consultora, dow: dow(v.data), min: v.min, semanas: new Set() }; x.semanas.add(segunda(v.data)); g.set(k, x); }
  const out = [], n = semanasBase.length;
  for (const x of g.values()) {
    const idx = semanasBase.map((s, i) => (x.semanas.has(s) ? i : -1)).filter(i => i >= 0);
    if (idx.length === n && n >= 2) out.push({ id: uid('md'), clienteId: x.clienteId, consultora: x.consultora, dow: x.dow, min: x.min, freq: 'semanal', ancora: semanasBase[0], ativo: true });
    else if (n >= 3 && idx.length === Math.ceil(n / 2) && idx.every((i, k) => i === k * 2)) out.push({ id: uid('md'), clienteId: x.clienteId, consultora: x.consultora, dow: x.dow, min: x.min, freq: 'quinzenal', ancora: semanasBase[0], ativo: true });
  }
  return out;
}
const semanasEntre = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / (7 * 864e5));
// Recorrência: semanal, quinzenal, mensal (mesmo "n-ésimo dia da semana" do mês, ex.: 2ª terça) ou personalizada (a cada N semanas).
const FREQ_MODELO = { semanal: 'Semanal', quinzenal: 'Quinzenal', mensal: 'Mensal', personalizado: 'Personalizada' };
const ordinalMes = d => { const dia = Number(d.slice(8, 10)), ult = new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).getUTCDate(); return dia + 7 > ult ? 5 : Math.ceil(dia / 7); };   // 5 = última do mês
const cadaSemanas = m => (m.freq === 'semanal' ? 1 : m.freq === 'quinzenal' ? 2 : m.freq === 'personalizado' ? Math.max(1, Math.min(12, Math.round(Number(m.cada)) || 1)) : 0);
// Visitas que o modelo prevê numa semana (segunda-feira `seg`).
function ocorreNaSemana(m, seg) {
  if (!m.ativo) return false; const dia = FER.somaDias(seg, m.dow || 0);
  if (m.fim && dia > m.fim) return false; if (m.inicio && dia < m.inicio) return false;
  const n = semanasEntre(m.ancora, seg);
  if (m.freq === 'mensal') { const ref = ordinalMes(FER.somaDias(m.ancora, m.dow || 0)); return ref === 5 ? ordinalMes(dia) === 5 : Math.ceil(Number(dia.slice(8, 10)) / 7) === ref; }   // a 4ª do mês vale mesmo quando também é a última
  const c = cadaSemanas(m) || 1; return Math.abs(n) % c === 0;
}
function validaModelo(p, { consultoraOk, clienteOk }) {
  const freq = FREQ_MODELO[p.freq] ? p.freq : ''; if (!freq) throw bad('Escolha a repetição: semanal, quinzenal, mensal ou personalizada.');
  const cada = freq === 'personalizado' ? Math.round(Number(p.cada)) : 0; if (freq === 'personalizado' && !(cada >= 1 && cada <= 12)) throw bad('Na repetição personalizada, informe de 1 a 12 semanas.');
  const v = validaVisita({ data: p.data || p.ancora, min: p.min, hora: p.hora, consultora: p.consultora, clienteId: p.clienteId }, { consultoraOk, clienteOk });
  const fim = p.fim ? dataOk(p.fim) : ''; if (fim && fim < v.data) throw bad('A data final da repetição não pode ser anterior à primeira visita.');
  return { clienteId: v.clienteId, consultora: v.consultora, min: v.min, hora: v.hora, dow: dow(v.data), freq, cada, ancora: segunda(v.data), inicio: v.data, fim, ativo: p.ativo !== false, auto: p.auto !== false };
}
// Gera as visitas previstas pelos modelos de uma semana (segunda `seg`), sem duplicar: uma ocorrência por modelo e semana; um cliente só tem mais de uma
// visita na semana quando há outra recorrência automática dele em outro dia (ex.: 2x por semana). Dias antes de `desde` não são gerados, e ocorrências já geradas (mesmo movidas, remarcadas, canceladas ou excluídas pelo usuário) não voltam.
function gerarSemana({ modelos, seg, existentes, clientesPorId, custom, consultoraAtiva = () => true, ignoradas = new Set(), todos = modelos, desde = '' }) {
  const cache = new Map(), novas = [], daSemana = existentes.filter(v => segunda(v.data) === seg), porId = new Map(todos.filter(x => x.ativo && x.auto === true).map(x => [x.id, x])),
    ocupada = m => [...daSemana, ...novas].some(v => { if (v.clienteId !== m.clienteId) return false; const o = v.modeloId !== m.id && m.auto === true && porId.get(v.modeloId); return !(o && o.dow !== m.dow); }), ocorr = new Set(existentes.filter(v => v.modeloId).map(v => `${v.modeloId}|${segunda(v.ocorrencia || v.data)}`)), mesmoDia = new Set(existentes.map(v => `${v.clienteId}|${v.data}`));
  for (const m of modelos) {
    if (!ocorreNaSemana(m, seg) || !consultoraAtiva(m.consultora)) continue; const c = clientesPorId.get(m.clienteId); if (!c || c.ativo === false) continue;
    const chave = `${m.id}|${seg}`; if (ocorr.has(chave) || ignoradas.has(chave) || ocupada(m)) continue;
    const original = FER.somaDias(seg, m.dow); let data = original, obs = '';
    const f = feriadoDoDia(c, data, custom, cache);
    if (f.feriado.length) { const prox = FER.proximoUtil(data, f.mapa); if (!prox) continue; obs = `Remarcada de ${data.split('-').reverse().join('/')}: feriado (${f.feriado.map(x => x.nome).join(' / ')})`; data = prox; }
    if (data < desde || mesmoDia.has(`${m.clienteId}|${data}`)) continue; mesmoDia.add(`${m.clienteId}|${data}`);
    novas.push({ id: uid('vs'), data, min: m.min, ...(m.hora ? { hora: m.hora } : {}), consultora: m.consultora, clienteId: m.clienteId, status: 'agendada', obs, origem: 'recorrencia', modeloId: m.id, ocorrencia: original });
  }
  return novas;
}
// Semanas (segunda a sexta) que tocam o mês: é o nº de colunas "1ª S … 5ª S" da lista de conferência.
function semanasDoMes(mes) {
  const [y, m] = mes.split('-').map(Number), ult = new Date(Date.UTC(y, m, 0)).getUTCDate(), set = new Set();
  for (let d = 1; d <= ult; d++) { const iso = `${mes}-${String(d).padStart(2, '0')}`; if (dow(iso) < 5) set.add(segunda(iso)); }
  return set.size;
}
// Visitas previstas no mês pela frequência combinada; null quando a linha não tem frequência.
function previstoDe(r) {
  const n = semanasDoMes(r.mes);
  if (r.freqTipo === 'semanal') return Math.max(1, r.freqN || 1) * n;
  if (r.freqTipo === 'quinzenal') return Math.ceil(n / 2);
  if (r.freqTipo === 'mensal') return Math.max(1, r.freqN || 1);
  return null;
}
// Mês e posição (0 a 4) da semana de uma data nas colunas "1ª S … 5ª S" da lista de conferência.
function indiceSemana(data) {
  const mes = data.slice(0, 7), [y, m] = mes.split('-').map(Number), ult = new Date(Date.UTC(y, m, 0)).getUTCDate(), segs = [];
  for (let d = 1; d <= ult; d++) { const iso = `${mes}-${String(d).padStart(2, '0')}`; if (dow(iso) < 5) { const sg = segunda(iso); if (!segs.includes(sg)) segs.push(sg); } }
  return { mes, i: Math.max(0, segs.indexOf(segunda(data))) };
}
const freqDeTexto = t => { t = String(t || '').toLowerCase(); const m = /(\d)\s*x/.exec(t); if (/15\s*x\s*15|quinzen/.test(t)) return ['quinzenal', 1]; if (/m[eê]s|mensa/.test(t)) return ['mensal', m ? Number(m[1]) : 1]; return m ? ['semanal', Number(m[1])] : /seman/.test(t) ? ['semanal', 1] : ['', 0]; };
const FREQ = { semanal: 'Semanal', quinzenal: 'Quinzenal (15x15)', mensal: 'Mensal' };
const MES_OK = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m));
function validaConferencia(p, { consultoraOk, clienteOk }) {
  if (!MES_OK(p.mes)) throw bad('Mês inválido (use AAAA-MM).');
  const clienteId = txt(p.clienteId, 40); if (!clienteId || !clienteOk(clienteId)) throw bad('Escolha o cliente.');
  const consultoras = [].concat(p.consultoras || []).map(x => txt(x, 40)).filter(Boolean); if (!consultoras.every(consultoraOk)) throw bad('Consultora inválida.');
  const freqTipo = !p.freqTipo || FREQ[p.freqTipo] ? (p.freqTipo || '') : (() => { throw bad('Frequência inválida.'); })();
  const min = p.min === '' || p.min == null ? null : Math.round(Number(p.min)); if (min !== null && (!Number.isFinite(min) || min < 5 || min > 1440)) throw bad('Duração inválida.');
  const semanas = Array.from({ length: 5 }, (_, i) => !!(p.semanas || [])[i]);
  return { mes: p.mes, clienteId, consultoras, consultoraTxt: txt(p.consultoraTxt, 60), horasTxt: txt(p.horasTxt, 40), min, freqTxt: txt(p.freqTxt, 40), freqTipo, freqN: Math.max(0, Math.min(7, Number(p.freqN) || 0)), semanas, obs: txt(p.obs, 500) };
}
module.exports = { horaOk, indiceSemana, freqDeTexto, semanasDoMes, previstoDe, FREQ, MES_OK, validaConferencia, uid, STATUS, DIAS, dow, segunda, semana, fmtMin, validaVisita, validaCliente, marcaFeriados, cargaPorConsultora, derivaModelos, gerarSemana, validaModelo, FREQ_MODELO, cadaSemanas, ocorreNaSemana, semanasEntre, dataOk, feriadoDoDia };
