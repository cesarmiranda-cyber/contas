'use strict';
// Contas de gestão feitas em código. A IA só interpreta a pergunta ou redige: nenhum número sai dela.
const { cent, norm, txt } = require('./regras');
const dia = s => String(s || '').slice(0, 10), D = 864e5;
const uteis = (de, n) => { const d = new Date(`${de}T12:00Z`); while (n > 0) { d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() % 6) n--; } return d.toISOString().slice(0, 10); };
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;

function situacao(o, etapas, agora, diasParada) {
  const e = etapas.find(x => x.id === o.stageId) || { fechada: false, papel: '', nome: '?' }, desde = o.campos.statusDesde || o.movida, dias = desde ? Math.floor((Date.parse(`${agora}Z`) - Date.parse(`${desde}Z`)) / D) : 0;
  const devolve = e.papel === 'devolucao', atraso = !e.fechada && !devolve && !o.campos.pronto && o.campos.previsao && o.campos.previsao < dia(agora) ? Math.round((Date.parse(dia(agora)) - Date.parse(o.campos.previsao)) / D) : 0;
  return { etapa: e, dias, atraso, parada: !e.fechada && dias >= diasParada, pronta: e.papel === 'pronto', devolve, aberta: !e.fechada };
}
function carga(lista, etapas, tecnicos, agora) {
  const m = new Map(tecnicos.map(t => [t, { id: t, os: 0, itens: 0, atrasadas: 0 }]));
  for (const o of lista) { const t = m.get(o.campos.tecnico), s = situacao(o, etapas, agora, 99); if (!t || !s.aberta || s.pronta || s.devolve) continue; t.os++; t.itens += Number(o.campos.qtdItens) || 1; if (s.atraso) t.atrasadas++; }
  return [...m.values()].sort((a, b) => a.itens - b.itens || a.atrasadas - b.atrasadas || a.os - b.os || a.id - b.id);
}
function sugerir({ lista, etapas, tecnicos, agora, itens, prioridade, garantia, nome }) {
  const c = carga(lista, etapas, tecnicos, agora), t = c[0], prio = garantia ? 'Alta' : prioridade || 'Normal';
  // Prazo: mediana real das últimas OS prontas; sem histórico, 3 dias úteis. Fila do técnico soma 1 dia a cada 8 peças.
  const h = lista.filter(o => o.campos.pronto && o.campos.entrada).slice(0, 60).map(o => (Date.parse(`${o.campos.pronto}Z`) - Date.parse(`${o.campos.entrada}Z`)) / D).filter(x => x >= 0).sort((a, b) => a - b);
  const base = h.length >= 5 ? Math.max(1, Math.round(h[h.length >> 1] * 5 / 7)) : 3, fila = Math.floor((t.itens + (Number(itens) || 1)) / 8);
  const n = Math.max(1, prio === 'Urgente' ? Math.ceil(base / 2) : prio === 'Alta' ? base : base + fila);
  return { tecnico: t.id, previsao: uteis(dia(agora), n), prioridade: prio, motivo: [`${nome(t.id)} tem ${t.os ? `${plural(t.itens, 'peça', 'peças')} em ${plural(t.os, 'OS aberta', 'OS abertas')}` : 'a bancada livre'}${c.length > 1 ? `, a menor fila de ${c.length} técnicos` : ''}.`, `Prazo de ${plural(n, 'dia útil', 'dias úteis')}, ${h.length >= 5 ? 'pela média das últimas OS' : 'padrão até haver histórico'}.`, garantia ? 'Prioridade alta: há peça em garantia.' : ''].filter(Boolean).join(' '), carga: c.map(x => ({ ...x, nome: nome(x.id) })) };
}
function fatos({ lista, etapas, agora, diasParada, nome }) {
  const l = lista.map(o => ({ o, s: situacao(o, etapas, agora, diasParada) })).filter(x => x.s.aberta);
  const mostra = ({ o, s }) => ({ id: o.id, numero: o.campos.numero || o.id, cliente: o.campos.clienteNome, veiculo: o.campos.veiculo, tecnico: o.campos.tecnico ? nome(o.campos.tecnico) : '', status: s.etapa.nome, dias: s.dias, atraso: s.atraso, prioridade: o.campos.prioridade, total: o.campos.total });
  const g = f => l.filter(f).map(mostra);
  const peso = x => x.atraso * 3 + x.dias + ({ Urgente: 12, Alta: 5 }[x.prioridade] || 0);
  return { abertas: l.length, valor: cent(l.reduce((t, x) => t + (x.o.campos.total || 0), 0)), atrasadas: g(x => x.s.atraso > 0), paradas: g(x => x.s.parada && !x.s.pronta), prontas: g(x => x.s.pronta), autorizacao: g(x => /:OSQ_AUTORIZACAO$/.test(x.s.etapa.id)), devolucao: g(x => x.s.devolve), semTecnico: g(x => !x.o.campos.tecnico && !x.s.pronta && !x.s.devolve), hoje: g(x => x.o.campos.previsao === dia(agora) && !x.o.campos.pronto && !x.s.devolve),
    fila: l.filter(x => x.s.atraso || x.s.parada || x.o.campos.prioridade === 'Urgente' || x.o.campos.previsao === dia(agora)).map(mostra).sort((a, b) => peso(b) - peso(a)).slice(0, 12) };
}

const SITUACOES = ['todas', 'abertas', 'atrasadas', 'paradas', 'prontas', 'entregues', 'canceladas', 'garantia vigente', 'retorno', 'sem técnico'];
const GRUPOS = ['', 'técnico', 'cliente', 'status', 'mês', 'tipo de item', 'marca', 'resultado'];
function consultar(f, { lista, etapas, agora, diasParada, nome }) {
  const tem = (a, b) => norm(a).includes(norm(b)), itensPor = f.medida === 'itens' || f.tipoItem || f.resultado || f.marca || ['tipo de item', 'marca', 'resultado'].includes(f.agrupar), usados = [];
  const usa = (k, v) => { if (v && v !== 'todas') usados.push(`${k}: ${v}`); };
  usa('situação', f.situacao); usa('cliente', f.cliente); usa('veículo', f.veiculo); usa('técnico', f.tecnico); usa('status', f.status); usa('série', f.serie); usa('peça', f.tipoItem); usa('marca', f.marca); usa('resultado', f.resultado);
  const br = s => s.split('-').reverse().join('/'); if (f.de || f.ate) usados.push(`${f.data || 'entrada'} ${f.de ? `de ${br(f.de)} ` : ''}${f.ate ? `até ${br(f.ate)}` : ''}`.trim());
  const itemOk = i => (!f.tipoItem || i.tipo === f.tipoItem) && (!f.resultado || i.resultado === f.resultado) && (!f.marca || tem(i.marca, f.marca));
  const os = lista.map(o => ({ o, s: situacao(o, etapas, agora, diasParada), it: o.itens.filter(itemOk) })).filter(({ o, s, it }) => {
    const c = o.campos, p = s.etapa.papel;
    if (f.situacao !== 'canceladas' && p === 'cancelada') return false;
    if (f.medida === 'valor' && !f.status && (p === 'devolvida' || p === 'devolucao')) return false;   // orçamento recusado não é faturamento
    if (!({ abertas: s.aberta, atrasadas: s.atraso > 0, paradas: s.parada, prontas: s.pronta, entregues: p === 'entregue', canceladas: p === 'cancelada', 'garantia vigente': c.garantiaAte >= dia(agora), retorno: c.retorno, 'sem técnico': !c.tecnico && s.aberta }[f.situacao] ?? true)) return false;
    if (f.cliente && !tem(c.clienteNome, f.cliente) && !tem(c.contatoResp, f.cliente) || f.veiculo && !tem(c.veiculo, f.veiculo) || f.tecnico && !(c.tecnico && tem(nome(c.tecnico), f.tecnico)) || f.status && s.etapa.nome !== f.status || f.serie && !tem(`${c.series} ${c.seriesVendidas}`, f.serie)) return false;
    if ((f.tipoItem || f.resultado || f.marca) && !it.length) return false;
    const d = dia({ pronto: c.pronto, saída: c.saida }[f.data] ?? (f.data === 'pronto' || f.data === 'saída' ? '' : c.entrada));
    return !(f.de && !(d >= f.de) || f.ate && !(d && d <= f.ate));
  });
  const mede = l => (f.medida === 'valor' ? cent(l.reduce((t, x) => t + (x.o.campos.total || 0), 0)) : f.medida === 'itens' ? l.reduce((t, x) => t + x.it.length, 0) : f.medida === 'dias até ficar pronta' ? (() => { const p = l.filter(x => x.o.campos.pronto && x.o.campos.entrada); return p.length ? Math.round(p.reduce((t, x) => t + (Date.parse(`${x.o.campos.pronto}Z`) - Date.parse(`${x.o.campos.entrada}Z`)) / D, 0) / p.length * 10) / 10 : null; })() : l.length);
  const m = new Map();
  if (f.agrupar) for (const x of os) {
    const soma = (k, y) => { k = k || 'Não informado'; if (!m.has(k)) m.set(k, []); m.get(k).push(y); };
    if (itensPor && ['tipo de item', 'marca', 'resultado'].includes(f.agrupar)) { const k = { 'tipo de item': 'tipo', marca: 'marca', resultado: 'resultado' }[f.agrupar], por = new Map(); for (const i of x.it) por.set(i[k], [...(por.get(i[k]) || []), i]); for (const [kk, it] of por) soma(kk, { ...x, it }); }
    else soma({ técnico: x.o.campos.tecnico ? nome(x.o.campos.tecnico) : 'Sem técnico', cliente: x.o.campos.clienteNome, status: x.s.etapa.nome, mês: dia(x.o.campos.entrada).slice(0, 7).split('-').reverse().join('/') }[f.agrupar], x);
  }
  return { medida: f.medida, valor: mede(os), usados, grupos: [...m].map(([n, l]) => ({ nome: n, valor: mede(l) })).filter(g => g.valor !== null).sort((a, b) => b.valor - a.valor).slice(0, 20), total: os.length, lista: os.slice(0, 30).map(({ o, s }) => ({ id: o.id, numero: o.campos.numero || o.id, cliente: o.campos.clienteNome, veiculo: o.campos.veiculo, status: s.etapa.nome, dias: s.dias })) };
}

function limparPrecos(l) {
  if (!Array.isArray(l) || l.length > 1500) throw Object.assign(new Error('Tabela de preços inválida (limite de 1.500 linhas).'), { status: 400 });
  return l.map((p, i) => { const nome = txt(p?.nome, 160), valor = Number(p?.valor); if (!nome || !(valor >= 0) || valor > 1e7) throw Object.assign(new Error(`Linha ${i + 1} da tabela: informe nome e valor.`), { status: 400 }); return { id: i + 1, tipo: p.tipo === 'peca' ? 'peca' : 'servico', nome, codigo: txt(p.codigo, 60), para: ['Bico injetor', 'Bomba injetora', 'Bomba de alta', 'Outro'].includes(p.para) ? p.para : '', valor: cent(valor) }; });
}
// Lê uma tabela colada do Excel ou digitada. Regra fixa: preço copiado, nunca interpretado por IA.
function lerPrecos(texto) {
  const linhas = [], fora = [];
  for (const bruta of String(texto || '').slice(0, 60000).split(/\r?\n/).slice(0, 1500)) {
    const l = bruta.trim(); if (!l) continue;
    const nums = [...l.matchAll(/(R\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?![\w.,]*\d)(?!\w)/g)].filter(m => m[1] || !/[\w.,-]/.test(l[m.index - 1] || ' ')).filter(m => m[1] || !/^0\d|^\d{7,}$/.test(m[2]));
    const m = nums.findLast(x => x[1]) || nums.findLast(x => /,\d\d?$/.test(x[2])) || nums.findLast(x => x.index + x[0].length === l.length);
    const v = m && Number(/,/.test(m[2]) || /^\d{1,3}(\.\d{3})+$/.test(m[2]) ? m[2].replace(/\./g, '').replace(',', '.') : m[2]);
    const cols = m ? `${l.slice(0, m.index)}\t${l.slice(m.index + m[0].length)}`.split(/\t|;| {3,}/).map(x => x.replace(/^[\s–-]+|[\s–:.-]+$/g, '').trim()).filter(Boolean) : [];
    const marca = cols.findIndex(x => /^(pe[çc]as?|produto|servi[çc]os?|m[ãa]o de obra)$/i.test(x)), rot = marca >= 0 ? cols.splice(marca, 1)[0] : '';
    const ci = cols.length > 1 ? cols.findIndex(x => /\d/.test(x) && /^[\dA-Z][\dA-Z .\/-]{3,}$/.test(x)) : -1, codigo = ci >= 0 ? cols.splice(ci, 1)[0] : '', nome = cols.join(' ');
    if (!v || !/\p{L}{2}/u.test(nome)) { if (m || /\d/.test(l)) fora.push(l.slice(0, 80)); continue; }
    const servico = rot ? /servi|obra/i.test(rot) : /^(teste|reparo|limpeza|revis|regulagem|m[ãa]o de obra|diagn|desmont|montagem|servi|recupera|calibra|retirada|instala|troca|codifica|usinagem|lavagem|reforma|recondic)/i.test(nome);
    linhas.push({ tipo: servico ? 'servico' : 'peca', nome, codigo, valor: v, para: /bomba de alta|\bcp\d|\bhp\d/i.test(nome) ? 'Bomba de alta' : /bomba injetora/i.test(nome) ? 'Bomba injetora' : /bico|injetor/i.test(nome) ? 'Bico injetor' : '' });
  }
  return { linhas, fora };
}
module.exports = { lerPrecos, sugerir, carga, fatos, consultar, limparPrecos, SITUACOES, GRUPOS, uteis, situacao };
