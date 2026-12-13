'use strict';
// Dados de exemplo do módulo "perfis": duas pessoas do Bitrix24 ainda sem perfil no CRM (a aba Colaboradores tem a quem dar
// perfil) e a auditoria do que o exemplo "já fez" — perfis concedidos, parâmetros definidos, prazos criados, cientes e
// cumpridos, follow-ups agendados —, tirada das linhas que crm/demo.js gravou. Não cria nem muda negócio nenhum.
const D = require('../dominio');

const SEM_PERFIL = [
  { id: '921', nome: 'Marina Duarte', cargo: 'Estagiária' },
  { id: '922', nome: 'Paulo Teixeira', cargo: 'Assistente jurídico' },
];
const AUTOMACAO = { id: '0', nome: 'Automação' };
const HORA = 3600000;

module.exports = async (s) => {
  const { db, f, P } = s;
  for (const u of SEM_PERFIL) f.usuario(u);

  const diretoria = P['901'], porNome = new Map([...Object.values(P), AUTOMACAO].map((p) => [p.nome, p]));
  const linhas = [];
  const anotar = (quando, quem, acao, alvo, detalhe) => {
    if (quando && quem) linhas.push({ quando, quem_id: quem.id, quem_nome: quem.nome, acao, alvo, detalhe: detalhe === null ? null : JSON.stringify(detalhe) });
  };

  const colaboradores = db.all('SELECT bitrix_id, nome, perfil, criado_em FROM colaboradores ORDER BY bitrix_id');
  for (const c of colaboradores) anotar(c.criado_em, diretoria, 'perfis.conceder', `colaborador:${c.bitrix_id}`, { nome: c.nome, de: null, para: c.perfil });
  // Os parâmetros foram definidos uma hora depois dos perfis, um por minuto.
  const inicio = colaboradores.length ? Date.parse(colaboradores[0].criado_em) + HORA : s.relogio().getTime() - 200 * 24 * HORA;
  db.all('SELECT k, v FROM config ORDER BY rowid').filter((l) => Object.hasOwn(D.PARAMS, l.k)).forEach((l, i) => {
    const para = D.ler(l.v, null);
    if (para !== D.PARAMS[l.k].padrao) anotar(new Date(inicio + i * 60000).toISOString(), diretoria, 'parametros.definir', `parametro:${l.k}`, { de: D.PARAMS[l.k].padrao, para });
  });
  const prazos = db.all(`SELECT id, caso_id, tipo, prioridade, auto, advogado_id, data_interna, data_fatal, publicacao_id, ciencia_em, cumprido_em,
    protocolo_arquivo, protocolo_nome, sem_protocolo, criado_por, criado_em FROM prazos ORDER BY id`);
  for (const p of prazos) {
    const alvo = `prazo:${p.id}`, adv = P[p.advogado_id];
    anotar(p.criado_em, porNome.get(p.criado_por), 'prazos.criar', alvo, {
      casoId: p.caso_id, tipo: p.tipo, prioridade: p.prioridade, advogadoId: p.advogado_id, dataInterna: p.data_interna, dataFatal: p.data_fatal, auto: !!p.auto, publicacaoId: p.publicacao_id,
    });
    anotar(p.ciencia_em, adv, 'prazos.ciencia', alvo, null);
    anotar(p.cumprido_em, adv, 'prazos.cumprir', alvo, p.protocolo_arquivo ? { protocolo: p.protocolo_arquivo, nome: p.protocolo_nome } : { semProtocolo: p.sem_protocolo || '' });
  }
  // Follow-ups: os das regras do funil trabalhista quem agendou foi a Automação; os outros, quem é responsável por eles.
  for (const u of db.all('SELECT id, caso_id, quando, responsavel_id, auto, criado_em FROM followups ORDER BY id')) {
    anotar(u.criado_em, u.auto ? AUTOMACAO : P[u.responsavel_id], 'followups.criar', `followup:${u.id}`, { casoId: u.caso_id, quando: u.quando, responsavelId: u.responsavel_id });
  }

  // A auditoria só cresce: entra na ordem em que as coisas aconteceram.
  linhas.sort((a, b) => (a.quando < b.quando ? -1 : a.quando > b.quando ? 1 : 0));
  db.tx(() => { for (const l of linhas) db.ins('auditoria', l); });
};
module.exports.SEM_PERFIL = SEM_PERFIL;
