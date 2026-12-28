'use strict';
// Clientes no CRM do Bitrix: busca, dados completos (empresa + contatos) e vínculo automático da OS.
const { erro, norm, txt } = require('./regras');
const { limpo } = require('./setup');
const { doc: docDe } = require('./publico');

const semAcento = s => limpo(String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
const dig = s => String(s || '').replace(/\D/g, '');
// DDD + 8 últimos dígitos: ignora +55 e o nono dígito, que variam de cadastro para cadastro.
const fone = s => { let d = dig(s); if (d.length >= 12 && d.startsWith('55')) d = d.slice(2); return d.length >= 10 && d.length <= 11 ? d.slice(0, 2) + d.slice(-8) : ''; };
const mascara = d => (d.length === 14 ? d.replace(/(..)(...)(...)(....)(..)/, '$1.$2.$3/$4-$5') : d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d\d)/, '$1.$2.$3-$4') : d);
const e164 = s => { const d = dig(s); return /^\s*\+/.test(s) ? `+${d}` : d.length === 10 || d.length === 11 ? `+55${d}` : txt(s, 40); };
// Campos personalizados que o portal já tem na Empresa, achados pelo nome (vários rótulos aceitos).
const ROTULOS = { cpfCnpj: ['cnpj', 'cnpjcpf', 'cpfcnpj'], endCep: ['cep'], endRua: ['endereco', 'rua', 'logradouro'], endNumero: ['numero'], endBairro: ['bairro'], endCidade: ['cidade'], endUf: ['estado', 'uf'] };
const UFS = { acre: 'AC', alagoas: 'AL', amapa: 'AP', amazonas: 'AM', bahia: 'BA', ceara: 'CE', distritofederal: 'DF', espiritosanto: 'ES', goias: 'GO', maranhao: 'MA', matogrosso: 'MT', matogrossodosul: 'MS', minasgerais: 'MG', para: 'PA', paraiba: 'PB', parana: 'PR', pernambuco: 'PE', piaui: 'PI', riodejaneiro: 'RJ', riograndedonorte: 'RN', riograndedosul: 'RS', rondonia: 'RO', roraima: 'RR', santacatarina: 'SC', saopaulo: 'SP', sergipe: 'SE', tocantins: 'TO' };
const sigla = s => { const v = String(s || '').trim(), fim = v.match(/(?:^|[^a-zA-Z])([A-Za-z]{2})\)?$/); return UFS[semAcento(v)] || (fim && Object.values(UFS).includes(fim[1].toUpperCase()) ? fim[1].toUpperCase() : ''); };

function createCrm({ vibe, listar }) {
  let campos = null, camposEm = 0;
  async function camposEmpresa() {
    if (campos && Date.now() - camposEm < 300000) return campos;
    const r = (await vibe.get('/v1/companies/fields')).data, f = r.fields || r, m = {};
    for (const [k, rot] of Object.entries(ROTULOS)) {
      const a = Object.entries(f).find(([n, d]) => /^ufCrm/i.test(n) && rot.includes(semAcento(d.label)));
      if (a) m[k] = { nome: a[0], tipo: a[1].type, ops: (a[1].items || []).map(o => ({ id: o.ID ?? o.id, v: String(o.VALUE ?? o.value) })), uf: a[0].replace(/^ufCrm_?/, 'UF_CRM_') };
    }
    campos = m; camposEm = Date.now(); return m;
  }
  const primeiro = v => (Array.isArray(v) ? v : v ? [v] : []).map(x => String(x?.value ?? x?.VALUE ?? x)).filter(Boolean);
  const varios = (x, tipo) => [...new Set([...primeiro(x[tipo]), ...(Array.isArray(x.fm) ? x.fm : []).filter(f => String(f.typeId ?? f.TYPE_ID).toLowerCase() === tipo).map(f => String(f.value ?? f.VALUE ?? ''))])].filter(Boolean);
  const nomePessoa = c => [c.name, c.lastName].filter(Boolean).join(' ') || `Contato ${c.id}`;
  const deContato = c => ({ tipo: 'contact', id: Number(c.id), nome: nomePessoa(c), telefone: varios(c, 'phone')[0] || '', email: varios(c, 'email')[0] || '', empresaId: Number(c.companyId) || Number(c.companyIds?.[0]) || 0 });
  const deEmpresa = e => ({ tipo: 'company', id: Number(e.id), nome: e.title || `Empresa ${e.id}`, telefone: varios(e, 'phone')[0] || '', email: varios(e, 'email')[0] || '' });
  const minha = e => e.isMyCompany === true || e.isMyCompany === 'Y';
  const contatos = async (filter, limit = 10) => ((await vibe.post('/v1/contacts/search', { filter, limit })).data || []).map(deContato);
  const empresas = async (filter, limit = 10) => ((await vibe.post('/v1/companies/search', { filter, limit })).data || []).filter(e => !minha(e)).map(deEmpresa);
  const unicos = l => [...new Map(l.flat().map(x => [x.tipo + x.id, x])).values()];

  // Contato não tem CPF no CRM: o documento de OS anteriores também serve para reconhecer o cliente.
  async function porDocumento(d) {
    const m = await camposEmpresa(), l = [];
    if (m.cpfCnpj) l.push(await empresas({ [m.cpfCnpj.nome]: { $in: [d, mascara(d)] } }));
    const o = (await listar()).lista.find(x => docDe(x.campos.cpfCnpj) === d && (x.companyId || x.contactId));
    if (o) l.push(await (o.companyId ? empresas({ id: o.companyId }) : contatos({ id: o.contactId })));
    return unicos(l);
  }
  async function porTelefone(d) { const f = { phone: { $contains: d.length >= 8 ? d.slice(-8) : d } }; return unicos(await Promise.all([empresas(f), contatos(f)])); }

  async function buscar(q) {
    q = txt(q, 80); if (q.length < 2) return [];
    const d = dig(q), num = d.length >= 4 && !/[a-z@]/i.test(q);
    if (num) {
      const l = await Promise.all([d.length === 11 || d.length === 14 ? porDocumento(d) : [], d.length <= 13 ? porTelefone(d) : []]);
      return unicos(l).slice(0, 15);
    }
    if (/\d/.test(q) && docDe(q).length === 14) { const l = await porDocumento(docDe(q)); if (l.length) return l; }
    if (q.includes('@')) { const f = { email: { $contains: q } }; return unicos(await Promise.all([empresas(f), contatos(f)])).slice(0, 15); }
    const [a, ...resto] = q.split(/\s+/);
    const l = await Promise.all([empresas({ title: { $contains: q } }), contatos({ name: { $contains: q } }), resto.length ? contatos({ name: { $contains: a }, lastName: { $contains: resto.join(' ') } }) : contatos({ lastName: { $contains: q } })]);
    return unicos(l).slice(0, 15);
  }

  // Tudo que o CRM sabe do cliente, para a OS se preencher sozinha.
  async function detalhe(tipo, id) {
    if (!['contact', 'company'].includes(tipo) || !/^\d{1,12}$/.test(id)) throw erro(400, 'Cliente inválido.');
    const d = (await vibe.get(`/v1/${tipo === 'contact' ? 'contacts' : 'companies'}/${id}`)).data;
    const base = tipo === 'contact' ? deContato(d) : deEmpresa(d);
    const r = { tipo, id: +id, nome: base.nome, telefone: base.telefone, telefone2: varios(d, 'phone')[1] || '', email: base.email, cpfCnpj: '', contactId: 0, contatoNome: '', companyId: 0, empresaNome: '', contatos: [] };
    let emp = tipo === 'company' ? d : null;
    if (tipo === 'contact') { r.contactId = +id; r.contatoNome = base.nome; if (base.empresaId) emp = await vibe.get(`/v1/companies/${base.empresaId}`).then(x => x.data, e => { console.error(`empresa ${base.empresaId}: ${e.message}`); return null; }); }
    if (emp && !(tipo === 'contact' && minha(emp))) {
      r.companyId = Number(emp.id); r.empresaNome = emp.title || '';
      const m = await camposEmpresa();
      for (const [k, c] of Object.entries(m)) {
        let v = emp[c.nome]; if (v === null || v === undefined || v === '' || v === 0) continue;
        if (c.tipo === 'enumeration') v = c.ops.find(o => String(o.id) === String(v))?.v || '';
        if (k === 'endCep') { v = dig(String(v).replace(/\.0+$/, '')).padStart(8, '0'); v = `${v.slice(0, 5)}-${v.slice(5)}`; }   // campo numérico no CRM perde o zero da frente
        if (k === 'endUf') v = sigla(v);
        r[k] = String(v);
      }
      r.contatos = await contatos({ companyId: r.companyId }, 30).catch(e => { console.error(`contatos da empresa ${r.companyId}: ${e.message}`); return []; });
      if (!r.contactId && r.contatos.length === 1) { r.contactId = r.contatos[0].id; r.contatoNome = r.contatos[0].nome; }
      if (!r.telefone) r.telefone = tipo === 'contact' ? varios(emp, 'phone')[0] || '' : r.contatos.find(c => c.id === r.contactId)?.telefone || '';
      if (!r.email) r.email = tipo === 'contact' ? varios(emp, 'email')[0] || '' : r.contatos.find(c => c.id === r.contactId)?.email || '';
      if (r.contactId) r.contatoResp = r.contatoNome;
    }
    if (!r.endRua && typeof d.address === 'string') r.endRua = d.address;
    const ant = (await listar()).lista.filter(o => (tipo === 'contact' ? o.contactId : o.companyId) === +id);
    r.anteriores = ant.slice(0, 5).map(o => ({ id: o.id, numero: o.campos.numero || o.id, entrada: o.campos.entrada, itens: o.campos.itensTxt }));
    const ult = ant[0]?.campos;
    if (ult) for (const k of ['cpfCnpj', 'contatoResp', 'telefone2', 'email', 'telefone']) if (!r[k] && ult[k]) r[k] = ult[k];
    // Endereço vem inteiro de uma fonte só: misturar rua de um lugar com cidade de outro engana.
    const E = ['endRua', 'endNumero', 'endBairro', 'endCidade', 'endUf', 'endCep'];
    if (ult && !E.some(k => r[k])) for (const k of E) r[k] = ult[k] || '';
    return r;
  }

  async function criar(b) {
    const nome = txt(b.nome, 200), tel = txt(b.telefone, 40), email = txt(b.email, 120);
    if (nome.length < 2) throw erro(400, 'Informe o nome do cliente.');
    const extra = { ...(tel ? { phone: e164(tel) } : {}), ...(email ? { email } : {}), opened: true };
    if (b.tipo === 'company') {
      const m = await camposEmpresa(), uf = {};
      for (const [k, c] of Object.entries(m)) {
        let v = txt(b[k], 200); if (!v) continue;
        if (c.tipo === 'enumeration') v = c.ops.find(o => semAcento(o.v) === semAcento(v) || (k === 'endUf' && sigla(o.v) && sigla(o.v) === sigla(v)))?.id;
        else if (c.tipo === 'double' || c.tipo === 'integer') v = Number(dig(v)) || undefined;
        if (v !== undefined) uf[c.uf] = v;
      }
      return { tipo: 'company', id: Number((await vibe.post('/v1/companies', { title: nome, ...extra, ...uf })).data.id) };
    }
    const [n, ...s] = nome.split(/\s+/);
    return { tipo: 'contact', id: Number((await vibe.post('/v1/contacts', { name: n.slice(0, 50), lastName: s.join(' ').slice(0, 50), ...extra })).data.id) };
  }

  // Ao salvar uma OS sem vínculo: usa o cadastro que bate com documento ou telefone; se não houver, cadastra.
  let fila = Promise.resolve();
  function vincular(os) { const p = fila.then(() => vincular1(os)); fila = p.catch(() => {}); return p; }
  async function vincular1(os) {
    const c = os.campos, doc = docDe(c.cpfCnpj), f = fone(c.telefone);
    if (!doc && !f) return 'OS salva sem vínculo com o CRM: informe telefone ou CPF/CNPJ para vincular ou cadastrar o cliente.';
    let l = doc ? await porDocumento(doc) : [];
    if (!l.length && f) {
      const mesmos = (await porTelefone(f)).filter(x => fone(x.telefone) === f), nome = norm(c.clienteNome);
      // Telefone é compartilhado (frota, família): só vincula sozinho quando o nome também bate.
      l = mesmos.filter(x => { const n = norm(x.nome); return n === nome || (Math.min(n.length, nome.length) >= 4 && (n.startsWith(nome) || nome.startsWith(n))); });
      if (!l.length && mesmos.length) return `OS salva sem vínculo com o CRM: este telefone já é de ${mesmos.slice(0, 3).map(x => `"${x.nome}"`).join(', ')}. Busque e escolha o cadastro certo no campo do cliente.`;
    }
    if (l.length > 1) return `OS salva sem vínculo com o CRM: há ${l.length} cadastros parecidos. Busque e escolha o certo no campo do cliente.`;
    const novo = !l.length, x = l[0] || await criar({ ...c, nome: c.clienteNome, tipo: doc.length === 14 ? 'company' : 'contact' });
    if (x.tipo === 'company') os.companyId = x.id; else { os.contactId = x.id; if (x.empresaId) os.companyId = x.empresaId; }
    return novo ? 'Cliente cadastrado no CRM e vinculado à OS.' : `OS vinculada a "${x.nome}" no CRM.`;
  }
  return { buscar, detalhe, criar, vincular };
}
module.exports = { createCrm, fone, sigla };
