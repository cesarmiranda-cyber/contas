'use strict';
// Acesso do Portal ao Bitrix24. Só o servidor fala com o Bitrix; o navegador da parceira nunca.
// Toda leitura e gravação recebe a empresa (parceira) vinda da sessão e confere a quem o item pertence.
const IDS = require('../bitrix/ids.json');
const FUNIL = { indicacoes: IDS.funis['Indicações'], faturas: IDS.funis['Faturas'], chamados: IDS.funis['Chamados'] };
const CPF = IDS.camposReaproveitados.contatoCpf;
const CAMPOS_NEGOCIO = ['ID', 'TITLE', 'STAGE_ID', 'CATEGORY_ID', 'COMPANY_ID', 'CONTACT_ID', 'OPPORTUNITY', 'DATE_CREATE', 'CLOSED',
  'UF_CRM_DX_NUMERO', 'UF_CRM_DX_TESE', 'UF_CRM_DX_PROCED', 'UF_CRM_DX_URGENTE', 'UF_CRM_DX_RESUMO', 'UF_CRM_DX_FASE', 'UF_CRM_DX_FASEDET',
  'UF_CRM_DX_PROCESSO', 'UF_CRM_DX_ENVEM', 'UF_CRM_DX_ENVPOR', 'UF_CRM_DX_VENCE', 'UF_CRM_DX_PAGOEM', 'UF_CRM_DX_FATTIPO', 'UF_CRM_DX_COMPET', 'UF_CRM_DX_BOLETO'];

class NaoPertence extends Error { constructor() { super('Registro não encontrado.'); this.status = 404; } }

function criar(webhook, buscar = fetch) {
  const base = String(webhook || '').replace(/\/+$/, '') + '/';
  async function chamar(metodo, params = {}) {
    if (base === '/') { const e = new Error('A ligação com o Bitrix24 não está configurada.'); e.status = 503; throw e; }
    const r = await buscar(base + metodo, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params), signal: AbortSignal.timeout(25000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.error) { const e = new Error('O Bitrix24 não respondeu como esperado. Tente de novo em instantes.'); e.status = 502; e.detalhe = `${metodo}: ${d.error || r.status} ${d.error_description || ''}`; throw e; }
    return d;
  }
  async function todos(metodo, params) {
    const itens = []; let inicio = 0;
    for (let i = 0; i < 20; i++) {
      const d = await chamar(metodo, { ...params, start: inicio });
      itens.push(...(d.result || []));
      if (d.next == null) break;
      inicio = d.next;
    }
    return itens;
  }

  // ---- dicionários (etapas e listas), lidos uma vez e renovados a cada 10 minutos ----
  let meta = null, metaEm = 0;
  async function dicionario() {
    if (meta && Date.now() - metaEm < 600000) return meta;
    const etapas = {};
    for (const [nome, id] of Object.entries(FUNIL)) {
      const l = await todos('crm.status.list', { filter: { ENTITY_ID: `DEAL_STAGE_${id}` }, order: { SORT: 'ASC' } });
      etapas[nome] = l.map((s) => ({ id: s.STATUS_ID, nome: s.NAME, tipo: s.SEMANTICS === 'S' ? 'G' : s.SEMANTICS === 'F' ? 'P' : 'A' }));
    }
    const listas = {};
    for (const f of await todos('crm.deal.userfield.list', { filter: { USER_TYPE_ID: 'enumeration' } })) {
      if (f.FIELD_NAME.startsWith('UF_CRM_DX_')) listas[f.FIELD_NAME] = (f.LIST || []).map((v) => ({ id: String(v.ID), nome: v.VALUE }));
    }
    meta = { etapas, listas }; metaEm = Date.now();
    return meta;
  }
  const nomeLista = (m, campo, id) => (m.listas[campo] || []).find((v) => v.id === String(id))?.nome || '';
  const idLista = (m, campo, nome) => (m.listas[campo] || []).find((v) => v.nome === nome)?.id || null;
  const etapa = (m, funil, id) => m.etapas[funil].find((e) => e.id === id) || { id, nome: id, tipo: 'A' };
  const idEtapa = (m, funil, nome) => { const e = m.etapas[funil].find((x) => x.nome === nome); if (!e) throw new Error(`Etapa ausente no Bitrix24: ${nome}`); return e.id; };

  function resumir(m, funil, d) {
    const e = etapa(m, funil, d.STAGE_ID);
    return {
      id: Number(d.ID), numero: d.UF_CRM_DX_NUMERO || `#${d.ID}`, titulo: d.TITLE || '', etapa: e.nome, etapaTipo: e.tipo,
      criadoEm: d.DATE_CREATE || '', valor: Number(d.OPPORTUNITY || 0), urgente: d.UF_CRM_DX_URGENTE === '1' || d.UF_CRM_DX_URGENTE === true,
      tese: nomeLista(m, 'UF_CRM_DX_TESE', d.UF_CRM_DX_TESE), procedimento: nomeLista(m, 'UF_CRM_DX_PROCED', d.UF_CRM_DX_PROCED),
      fase: nomeLista(m, 'UF_CRM_DX_FASE', d.UF_CRM_DX_FASE), faseDetalhe: d.UF_CRM_DX_FASEDET || '', processo: d.UF_CRM_DX_PROCESSO || '',
      resumo: d.UF_CRM_DX_RESUMO || '', enviadoEm: d.UF_CRM_DX_ENVEM || '', vencimento: d.UF_CRM_DX_VENCE || '', pagoEm: d.UF_CRM_DX_PAGOEM || '',
      tipoFatura: nomeLista(m, 'UF_CRM_DX_FATTIPO', d.UF_CRM_DX_FATTIPO), competencia: d.UF_CRM_DX_COMPET || '', boleto: d.UF_CRM_DX_BOLETO || '',
    };
  }

  return {
    FUNIL,
    async teses() { const m = await dicionario(); return { teses: (m.listas.UF_CRM_DX_TESE || []).map((v) => v.nome).filter((n) => !['Defesa da empresa', 'Trabalhista'].includes(n)), procedimentos: (m.listas.UF_CRM_DX_PROCED || []).map((v) => v.nome) }; },

    // Empresa parceira: só o cadastro mínimo que o portal precisa.
    async empresa(id) {
      const d = (await chamar('crm.company.get', { id: Number(id) })).result;
      return { id: Number(d.ID), nome: d.TITLE || '', tipo: d.COMPANY_TYPE || '' };
    },

    // Lista SEMPRE filtrada pela empresa da sessão.
    async listar(empresaId, funil) {
      const m = await dicionario();
      const l = await todos('crm.deal.list', { filter: { CATEGORY_ID: FUNIL[funil], COMPANY_ID: Number(empresaId) }, select: CAMPOS_NEGOCIO, order: { ID: 'DESC' } });
      return l.filter((d) => Number(d.COMPANY_ID) === Number(empresaId)).map((d) => resumir(m, funil, d));
    },

    // Abre um item pelo número e confere se pertence à parceira e ao funil antes de devolver qualquer dado.
    async abrir(empresaId, funil, id) {
      if (!/^\d+$/.test(String(id))) throw new NaoPertence();
      let d;
      try { d = (await chamar('crm.deal.get', { id: Number(id) })).result; } catch (e) { if (e.status === 502) throw new NaoPertence(); throw e; }
      if (!d || Number(d.COMPANY_ID) !== Number(empresaId) || Number(d.CATEGORY_ID) !== FUNIL[funil]) throw new NaoPertence();
      const m = await dicionario();
      const item = resumir(m, funil, d);
      if (funil === 'indicacoes' && Number(d.CONTACT_ID)) {
        const c = (await chamar('crm.contact.get', { id: Number(d.CONTACT_ID) })).result || {};
        const cpf = String(c[CPF] || '').replace(/\D/g, '');
        item.cliente = { nome: [c.NAME, c.LAST_NAME].filter(Boolean).join(' '), cpf: cpf.length === 11 ? `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**` : '' };
      }
      return item;
    },

    // Nova indicação: reaproveita o contato pelo CPF (pasta única) e cria o negócio já ligado à parceira da sessão.
    async criarIndicacao(empresaId, autor, dados) {
      const m = await dicionario();
      const achados = (await chamar('crm.contact.list', { filter: { [CPF]: dados.cpf }, select: ['ID'] })).result || [];
      let contato = achados[0] ? Number(achados[0].ID) : 0;
      if (!contato) {
        const partes = dados.nome.split(/\s+/);
        contato = Number((await chamar('crm.contact.add', { fields: { NAME: partes[0], LAST_NAME: partes.slice(1).join(' '), [CPF]: dados.cpf, PHONE: dados.telefone ? [{ VALUE: dados.telefone, VALUE_TYPE: 'MOBILE' }] : undefined, OPENED: 'Y' } })).result);
      }
      const campos = {
        TITLE: `${dados.nome} — ${dados.tese}`, CATEGORY_ID: FUNIL.indicacoes, STAGE_ID: idEtapa(m, 'indicacoes', 'Rascunho'), COMPANY_ID: Number(empresaId), CONTACT_ID: contato, OPENED: 'Y',
        UF_CRM_DX_TESE: idLista(m, 'UF_CRM_DX_TESE', dados.tese), UF_CRM_DX_PROCED: idLista(m, 'UF_CRM_DX_PROCED', dados.procedimento), UF_CRM_DX_ORIGEM: idLista(m, 'UF_CRM_DX_ORIGEM', 'Indicação'),
        UF_CRM_DX_URGENTE: dados.urgente ? 1 : 0, UF_CRM_DX_RESUMO: dados.resumo, UF_CRM_DX_ENVPOR: autor,
      };
      const id = Number((await chamar('crm.deal.add', { fields: campos })).result);
      const numero = `SOL-${new Date().getFullYear()}-${String(id).padStart(4, '0')}`;
      await chamar('crm.deal.update', { id, fields: { UF_CRM_DX_NUMERO: numero } });
      return { id, numero };
    },

    // Envio: confere o dono e a etapa, registra os aceites e passa para a anuência do cliente.
    async enviarIndicacao(empresaId, id, quando) {
      const item = await this.abrir(empresaId, 'indicacoes', id);
      if (item.etapa !== 'Rascunho') { const e = new Error('Esta indicação já foi enviada.'); e.status = 409; throw e; }
      const m = await dicionario();
      await chamar('crm.deal.update', { id: item.id, fields: { STAGE_ID: idEtapa(m, 'indicacoes', 'Aguardando anuência do cliente'), UF_CRM_DX_ENVEM: quando, UF_CRM_DX_ACEITESEM: quando, UF_CRM_DX_ANURESP: idLista(m, 'UF_CRM_DX_ANURESP', 'Sem resposta') } });
      return { ok: true };
    },
    chamar,
  };
}

module.exports = { criar, NaoPertence, FUNIL };
