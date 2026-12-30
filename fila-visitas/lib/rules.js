'use strict';
// Regras de negócio puras (sem I/O): intervalos, datas, antecipada, limite de mês e etapa.
const SEGMENTOS = ['Motores', 'Peças', 'Serviços', 'Novos Negócios'];
const CARGOS = ['Vendedor', 'Supervisor', 'Coordenador', 'Gerente', 'Diretor'];
const CLASSES = ['A', 'B', 'C', 'E'];
const CLASSE_NOME = { E: 'Clientes Estratégicos' };     // classe "liberal": a cada 6 meses, primeira visita em março, o vendedor altera datas livremente
// "Clientes Estratégicos" não pode virar "C" pela primeira letra: reconhece pelo nome.
function classeDe(texto) {
  const t = String(texto || '').trim();
  if (!t) return '';
  if (/estrat/i.test(t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) return 'E';
  const x = t.toUpperCase().slice(0, 1);
  return ['A', 'B', 'C'].includes(x) ? x : '';
}

// Dias entre visitas por cargo e classe (tabela da Odin). Configurável na tela de configurações.
const INTERVALOS = {
  Vendedor: { A: 30, B: 60, C: 90, E: 180 },
  Supervisor: { A: 60, B: 90, C: 120, E: 180 },
  Coordenador: { A: 90, B: 120, C: 150, E: 180 },
  Gerente: { A: 120, B: 150, C: 180, E: 180 },
  Diretor: { A: 150, B: 180, C: 210, E: 180 },
};

const DEFAULT_CONFIG = {
  intervalos: INTERVALOS,
  horaJob: 7,
  tarefaAtiva: false,          // tarefa "Realizar Visita" é opcional
  tarefaHorasUteis: 8,
  baseSemUltimaVisita: 'hoje', // sem Última Visita: ciclo parte de hoje
  atualizarProxima: true,      // grava "Próxima Visita" do segmento na empresa
  motoresDatas: 'secao',       // 'secao' | 'extra' (campos duplicados em Motores: a confirmar)
  admins: [],                  // ids que podem corrigir registros de visita
  mapaManual: {},              // sobrescritas do mapeamento de campos
  sweepSegundos: 30,
  removerSemClasse: true, feriadosMoveis: true, feriadosExtras: [],      // classe (A, B, C ou Estratégicos) em branco no cadastro = cliente sem visitas: o card aberto sai da fila sozinho
  supervisoresDepts: [],       // departamentos cujos chefes aparecem como supervisor na Gestão (vazio = todos os chefes de departamento)
  supervisoresExtras: [],      // usuários que também aparecem como supervisor (além dos chefes de departamento)
  motivosNaoRealizada: ['Cliente adiou ou cancelou', 'Cliente indisponível / sem agenda', 'Vendedor sem tempo / agenda cheia', 'Vendedor de férias, afastado ou desligado', 'Cliente não responde ao contato', 'Visita feita mas não registrada', 'Cadastro incorreto (empresa ou contato)', 'Outro'],
  visibilidade: 'app',         // 'app' = regras do app (equipe do cadastro, chefia do departamento) · 'bitrix' = papéis e departamentos do Bitrix
  cargosFila: ['Vendedor'],    // cargos que geram card próprio. Só o Vendedor por padrão: os demais acompanham o mesmo registro (ligue aqui para gerar um card por cargo)
  hierarquiaAuto: false,       // preenche Supervisor/Coordenador/Gerente/Diretor vazios pela estrutura da empresa
  ativo: false,                // trava de segurança: o app só escreve no Bitrix depois que um admin ativa
};

const pad = n => String(n).padStart(2, '0');
const isoDate = s => (/^\d{4}-\d{2}-\d{2}/.test(String(s || '')) ? String(s).slice(0, 10) : null);
function todayBR(now = new Date()) { return now.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }); }
// Texto de data/hora sem fuso (ex.: "2026-11-05T14:30" do campo da tela) é horário de Brasília (UTC-03:00, sem horário de verão).
function parseBR(v) {
  const t = String(v || '').trim();
  if (!t) return new Date(NaN);
  return new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(t) || !/T|\d:\d/.test(t) ? t : t.replace(' ', 'T') + (t.length <= 16 ? ':00' : '') + '-03:00');
}
function hourBR(now = new Date()) { return +now.toLocaleString('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hour12: false }) % 24; }
function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// Primeira visita de empresa nunca visitada: vai para a SEMANA SEGUINTE (segunda a sexta), distribuída por `n` para não juntar tudo no mesmo dia.
function primeiraVisitaData(hojeIso, n = 0) {
  const dow = ((new Date(hojeIso + 'T12:00:00Z').getUTCDay() + 6) % 7) + 1;   // 1 = segunda ... 7 = domingo
  return addDays(hojeIso, 8 - dow + (Math.abs(n) % 5));
}
// Dias úteis (seg-sex, sem os feriados nacionais fixos) de `inicioIso` até `inicioIso + janela - 1`.
const FERIADOS_FIXOS = new Set(['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25']);
// Feriados que mudam de data a cada ano (Carnaval segunda e terça, Sexta-feira Santa, Corpus Christi) a partir da Páscoa, mais os que a empresa cadastrar
// (AAAA-MM-DD vale só naquele dia; MM-DD vale todo ano — ex.: feriado municipal).
function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}
const feriadosMoveisDe = ano => { const p = pascoa(ano); return new Set([addDays(p, -48), addDays(p, -47), addDays(p, -2), addDays(p, 60)]); };
const _moveis = new Map();
let _usaMoveis = true, _extras = new Set();
function setFeriados({ moveis = true, extras = [] } = {}) {
  _usaMoveis = moveis !== false;
  _extras = new Set((extras || []).map(x => String(x).trim()).filter(x => /^(\d{4}-)?\d{2}-\d{2}$/.test(x)));
}
function ehFeriado(iso) {
  if (FERIADOS_FIXOS.has(iso.slice(5)) || _extras.has(iso) || _extras.has(iso.slice(5))) return true;
  if (!_usaMoveis) return false;
  const ano = +iso.slice(0, 4); if (!_moveis.has(ano)) _moveis.set(ano, feriadosMoveisDe(ano));
  return _moveis.get(ano).has(iso);
}
const ehDiaUtil = iso => { const dow = new Date(iso + 'T12:00:00Z').getUTCDay(); return dow !== 0 && dow !== 6 && !ehFeriado(iso); };
function diasUteis(inicioIso, janela) {
  const out = [];
  for (let i = 0; i < janela; i++) { const d = addDays(inicioIso, i), dow = new Date(d + 'T12:00:00Z').getUTCDay(); if (dow !== 0 && dow !== 6 && !ehFeriado(d)) out.push(d); }
  return out;
}
// Primeira visita de empresa nova (sem Última visita): dentro do período da classe (A 30, B 60, C 90 dias), a partir da segunda-feira
// seguinte, só em dias úteis. `n` é o contador do vendedor+classe: a razão áurea espalha as datas sem juntar tudo no começo.
function primeiraVisitaClasse(cfg, hojeIso, classe, n = 0) {
  const per = intervalo(cfg, 'Vendedor', classe) || 30, dias = diasUteis(primeiraVisitaData(hojeIso, 0), per);
  return dias[Math.min(dias.length - 1, Math.floor(((Math.abs(n) * 0.6180339887) % 1) * dias.length))];
}
// Espalha `n` itens de forma uniforme pelas datas `dias` (a posição j cai no meio de sua fatia).
const espalhar = (n, dias, j) => dias[Math.min(dias.length - 1, Math.floor((j + 0.5) * dias.length / n))];
function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number), alvo = new Date(Date.UTC(y, m - 1 + n, 1, 12));
  const ult = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0, 12)).getUTCDate();
  return `${alvo.getUTCFullYear()}-${pad(alvo.getUTCMonth() + 1)}-${pad(Math.min(d, ult))}`;
}
// Clientes estratégicos nunca visitados começam em MARÇO (o próximo março): dias úteis do mês, espalhados pelo contador `n`.
// Dias úteis de março em que um estratégico novo pode começar (o próximo março; em março, só os dias que ainda faltam).
function diasMarco(hojeIso) {
  const [y, m] = hojeIso.split('-').map(Number);
  const marco = ano => diasUteis(`${ano}-03-01`, 31).filter(d => d.startsWith(`${ano}-03`) && d > hojeIso);
  const dias = m <= 3 ? marco(y) : [];
  return dias.length ? dias : marco(y + 1);
}
function primeiraVisitaEstrategica(hojeIso, n = 0) {
  const dias = diasMarco(hojeIso);
  return dias[Math.min(dias.length - 1, Math.floor(((Math.abs(n) * 0.6180339887) % 1) * dias.length))];
}
const dayDiff = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5);
const sameMonth = (a, b) => !!a && !!b && a.slice(0, 7) === b.slice(0, 7);
const fmtBR = iso => (iso ? iso.split('-').reverse().join('/') : '');

function intervalo(cfg, cargo, classe) {
  const n = ((cfg && cfg.intervalos) || INTERVALOS)[cargo]?.[classe];
  return Number.isFinite(+n) ? +n : null;
}
// Última visita + intervalo do cargo/classe. Sem classe válida não há data.
function dataProgramada(cfg, { cargo, classe, ultima, hoje }) {
  if (classe === 'E') return addMonths(isoDate(ultima) || hoje, 6);        // clientes estratégicos: de 6 em 6 meses
  const n = intervalo(cfg, cargo, classe);
  if (n === null) return null;
  return addDays(isoDate(ultima) || hoje, n);
}
// Visita é antecipada quando ocorre antes da data programada.
const antecipada = (visitaIso, programadaIso) => !!programadaIso && visitaIso < programadaIso;

// Etapa desejada de um card aberto: vencido -> atrasada, hoje -> dia, futuro -> aguardando.
function etapaPara(dataIso, hoje) {
  if (!dataIso) return 'aguardando';
  if (dataIso < hoje) return 'atrasada';
  if (dataIso === hoje) return 'dia';
  return 'aguardando';
}

// Mês em que a visita precisa acontecer: o da data programada; cards que nasceram já vencidos (carga inicial) ganham o mês em que nasceram.
function mesLimite(dataIso, criadoIso) {
  const base = [isoDate(dataIso), isoDate(criadoIso)].filter(Boolean).sort().pop();
  return base ? base.slice(0, 7) : null;
}
const ultimoDiaDoMes = mes => { const [y, m] = mes.split('-').map(Number); return `${mes}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`; };
// Alteração da data: motivo obrigatório, só do dia seguinte em diante e dentro do mês da visita (nunca para o mês seguinte).
function validarReprogramacao({ atual, nova, motivo, hoje, mes, livre = false }) {
  if (!isoDate(nova)) return 'Informe a nova data.';
  if (livre) return nova === atual ? 'A nova data é igual à data atual.' : (hoje && nova < hoje ? 'A nova data não pode ser no passado.' : null);   // classe liberal: qualquer data futura, motivo opcional
  if (String(motivo || '').trim().length < 3) return 'O motivo da alteração é obrigatório.';
  const mesVisita = mes || atual.slice(0, 7);
  if (nova.slice(0, 7) !== mesVisita) {
    const [y, m] = mesVisita.split('-');
    return `A nova data precisa ficar dentro de ${m}/${y}, o mês desta visita. Não é permitido passar a visita para outro mês: se ela não for realizada no mês, será marcada como não realizada.`;
  }
  if (hoje && nova <= hoje) return `A nova data precisa ser a partir de amanhã (${addDays(hoje, 1).split('-').reverse().join('/')}) e até ${ultimoDiaDoMes(mesVisita).split('-').reverse().join('/')}.`;
  if (nova === atual) return 'A nova data é igual à data atual.';
  return null;
}

// Prazo em horas úteis (seg-sex, 09h-18h, fuso de Brasília). Devolve ISO com -03:00.
function prazoUtil(now, horas) {
  const BR = -3 * 3600e3;
  let t = new Date(now.getTime() + BR); // "relógio de parede" em UTC
  let restante = horas * 60;
  while (restante > 0) {
    const dow = t.getUTCDay(), h = t.getUTCHours() + t.getUTCMinutes() / 60;
    if (dow === 0 || dow === 6 || h >= 18) { t = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + 1, 9, 0)); continue; }
    if (h < 9) { t = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), 9, 0)); continue; }
    const livre = Math.round((18 - h) * 60), usa = Math.min(livre, restante);
    t = new Date(t.getTime() + usa * 60e3); restante -= usa;
  }
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:00-03:00`;
}

// Data/hora com deslocamento explícito de Brasília: o Bitrix interpreta filtros de data no fuso do portal e uma 'Z' pode deslocar a janela em 3 horas.
function brIso(d) {
  const t = new Date(new Date(d).getTime() - 3 * 3600e3), p = n => String(n).padStart(2, '0');
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}T${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())}-03:00`;
}

const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const chaveFila = (empresaId, seg, cargo) => `${empresaId}|${norm(seg)}|${norm(cargo)}`;

module.exports = {
  primeiraVisitaData, primeiraVisitaClasse, primeiraVisitaEstrategica, diasMarco, addMonths, classeDe, CLASSE_NOME, diasUteis, setFeriados, ehFeriado, pascoa, espalhar, SEGMENTOS, CARGOS, CLASSES, INTERVALOS, DEFAULT_CONFIG, todayBR, hourBR, parseBR, addDays, dayDiff, sameMonth, fmtBR, isoDate,
  ehDiaUtil, mesLimite, ultimoDiaDoMes, brIso, intervalo, dataProgramada, antecipada, etapaPara, validarReprogramacao, prazoUtil, norm, chaveFila,
};
