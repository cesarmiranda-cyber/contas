'use strict';
// Card que chega em "Abertura de OS" no funil Quality vira OS, uma vez só, com os dados do cliente do CRM.
const { txt } = require('./regras');
const FUNIL = 9, ETAPA = 'C9:UC_74BM0A', DEPOIS = ['C9:UC_JM1H8A', 'C9:UC_AGZ5U1', 'C9:UC_5K7THE'];
const ORIGEM = s => (/whats|mandazap|UC_4ABDQC/i.test(s) ? 'WhatsApp' : { RECOMMENDATION: 'Indicação', WEB: 'Site', WEBFORM: 'Site', ADVERTISING: 'Anúncio', PARTNER: 'Cliente antigo' }[s] || '');
const NAO = /^(n[ãa]o|nao)[ _]?(soube|informado)?$/i, val = v => { const t = txt(v, 1500); return NAO.test(t) ? '' : t; };

function createFunil({ vibe, os, config, spa }) {
  let rodando = null; delete config.dados.funilFeitos;   // registro da primeira versão, que deixava de abrir OS
  const comentar = (deal, comment) => vibe.post('/v1/timelines', { entityType: 'deal', entityId: deal, comment }).catch(e => console.error(`linha do tempo do negócio ${deal}: ${e.message}`));
  const feito = (deal, osId) => { config.dados.funilOs[deal] = osId; config.anotar(); };

  async function abrir(d) {
    const id = Number(d.id), chave = `negocio-${String(id).padStart(10, '0')}`, m = await os.meta(), url = n => `https://${m.portal}/crm/type/${spa}/details/${n}/`;
    // Confere no Bitrix também: se o registro do app se perder, a OS não é aberta de novo nem sobrescrita.
    const ja = (await vibe.post(`/v1/items/${spa}/search`, { filter: { xmlId: `osq-${chave}` }, select: ['id'], limit: 1 })).data?.[0]; if (ja) { feito(id, Number(ja.id)); return 0; }
    const contactId = Number(d.contactId) || 0, companyId = Number(d.companyId) || 0;
    // Cliente com outra OS recente ganha a nova mesmo assim; o aviso deixa a pessoa decidir se é repetida.
    const { lista } = await os.listar({ fresco: true }), abertas = new Set(m.etapas.filter(e => !e.fechada).map(e => e.id)), corte = Date.now() - 3 * 864e5;
    const outra = contactId && lista.find(o => o.contactId === contactId && abertas.has(o.stageId) && Date.parse(`${o.criada}:00-03:00`) > corte), repetida = outra ? ` Atenção: este cliente já tinha a OS ${outra.campos.numero || outra.id} aberta há pouco. Se for repetida, cancele uma delas.` : '';
    const c = companyId ? await os.detalheCliente('company', String(companyId)) : contactId ? await os.detalheCliente('contact', String(contactId)) : null;
    const p = companyId && contactId ? await os.detalheCliente('contact', String(contactId)).catch(() => null) : null;
    const veiculo = txt([d.ufCrmQiVeicMarca, d.ufCrmQiVeicModelo, d.ufCrmQiVeicAno].map(val).filter(Boolean).join(' ') || val(d.ufCrmQiPreqVeiculo), 200), resumo = val(d.ufCrmQiPreqResumo);
    const campos = { clienteNome: c?.nome || txt(d.title, 200) || `Negócio ${id}`, veiculo, origem: ORIGEM(String(d.sourceId || '')),
      obsInternas: [`Aberta pelo funil Quality, negócio ${id}: https://${m.portal}/crm/deal/details/${id}/`, resumo && `Resumo do atendimento (IA): ${resumo}`].filter(Boolean).join('\n') };
    if (c) for (const k of ['telefone', 'telefone2', 'email', 'cpfCnpj', 'endRua', 'endNumero', 'endBairro', 'endCidade', 'endUf', 'endCep']) if (c[k] || p?.[k]) campos[k] = c[k] || p[k];
    const contato = p?.nome || (c?.tipo === 'company' ? c.contatoNome : ''); if (contato) campos.contatoResp = contato;
    const dono = (await os.usuarios()).find(u => u.id === Number(d.assignedById)), nova = await os.abrirDoFunil({ chave, contactId: contactId || c?.contactId || 0, companyId: companyId || c?.companyId || 0, ...(dono ? { assignedById: dono.id } : {}), campos });
    feito(id, nova.id); const n = nova.campos.numero;
    await comentar(id, `OS ${n} aberta automaticamente. ${url(nova.id)}${repetida}`);
    if (dono) await vibe.post('/v1/notifications', { userId: dono.id, message: `OS ${n} aberta para ${txt(campos.clienteNome, 80)}. Falta incluir as peças recebidas. ${url(nova.id)}${repetida}` }).catch(e => console.error(`aviso do funil: ${e.message}`));
    return 1;
  }
  async function olhar() {
    if (!config.dados.funilAbre) return 0;
    if (!config.dados.funilDesde) { config.dados.funilDesde = new Date().toISOString(); config.anotar(); }
    const l = (await vibe.post('/v1/deals/search', { filter: { categoryId: FUNIL, stageId: { $in: [ETAPA, ...DEPOIS] } }, sort: '-id', limit: 200 })).data || []; let n = 0;
    for (const d of l) {
      // Card que passou pela etapa enquanto o app dormia também conta, desde que a passagem seja recente.
      if (Number(d.categoryId) !== FUNIL || config.dados.funilOs[d.id] || (d.stageId !== ETAPA && !(d.previousStageId === ETAPA && Date.parse(d.movedTime) >= Date.parse(config.dados.funilDesde)))) continue;
      try { n += await abrir(d); } catch (e) { console.error(`funil, negócio ${d.id}: ${e.message}`); }
    }
    return n;
  }
  return { olhar: () => (rodando ||= olhar().finally(() => { rodando = null; })) };
}
module.exports = { createFunil };
