'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { createDemandasApi } = require('../lib/demandasApi'), { createBxEmpresas } = require('../lib/bxEmpresas'), { createBxFunil } = require('../lib/bxFunil'), { createSecrets } = require('../lib/secrets');
const { createIaVibe, validaImagens } = require('../lib/iaVibe'), { createIntegracoesApi } = require('../lib/integracoesApi'), IAS = require('../lib/iaSuplementos'), LAUDO = require('../lib/laudoPdf');
const JPG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64'), PDF = Buffer.from('%PDF-1.4 x').toString('base64');
const ana = { id: 'a', nome: 'Ana' }, bia = { id: 'b', nome: 'Bia' }, tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ia-'));
function monta(ia) {
  const bitrix = { enabled: false, async call() { return { result: [] }; } }, api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir: tmp(), ia });
  return async (m, p, b, user = ana) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
}
const F = (q, extra = {}) => ({ forma: 'capsula', grupo: '19a', capsulasPorDose: '2', dosesPorDia: '1', itens: [{ materiaPrima: 'Creatina monohidratada', ativo: 'Creatina', un: 'mg', qtd: q, ...extra }] });
const ok = (c, re) => c.checklist.find(x => re.test(x.t)).ok;

test('suplemento: mudar a fórmula desatualiza os documentos, anula as aprovações e trava a notificação', async () => {
  const call = monta(), n = await call('POST', '/suplementos/negocios', { titulo: 'Creatina', empresaId: '5' }), P = `/suplementos/negocios/${n.id}`;
  await call('PUT', `${P}/formulacao`, F('1500')); await call('POST', `${P}/memorial`); for (const t of ['ordem', 'memorial', 'adequacao']) await call('GET', `${P}/doc/${t}`);
  await call('PUT', `${P}/campos`, { estabilidade: n.campos[0].opcoes[0] }); await call('POST', `${P}/link`, { nome: 'Relatório / dossiê', url: 'https://a.b/r' }); const nota = 'rótulo conferido à mão';
  await call('POST', `${P}/aprovacao`, { decisao: 'aprovado', nota }); let c = await call('POST', `${P}/aprovacao`, { decisao: 'aprovado', nota }, bia);
  assert.equal(c.aprovadoresValidos, 2); assert.ok(c.docsGerados.adequacao); assert.ok(ok(c, /^Ordem de produção/) && ok(c, /^Memorial/) && ok(c, /requisitos regulatórios/)); assert.equal(c.checklist.find(x => /^Memorial/.test(x.t)).por, 'automático');
  c = await call('PUT', `${P}/formulacao`, F('1500')); assert.equal(c.aprovadoresValidos, 2); assert.ok(!c.desat || !Object.keys(c.desat).length);   // salvar sem mudar nada não mexe em nada
  c = await call('PUT', `${P}/formulacao`, F('1500', { fornecedor: 'Outro' })); assert.equal(c.aprovadoresValidos, 2); assert.ok(c.desat.ordem);   // fornecedor muda o documento, não a composição
  c = await call('PUT', `${P}/formulacao`, F('3000')); assert.equal(c.aprovadoresValidos, 0); assert.deepEqual(c.desat, { calc: true, ordem: true, memorial: true, adequacao: true }); assert.ok(!ok(c, /^Ordem de produção/) && !ok(c, /requisitos regulatórios/)); assert.match(c.notas.map(x => x.t).join('\n'), /2 aprovação\(ões\) anulada/);
  await call('PUT', `${P}/campos`, { estabilidade: c.campos[0].opcoes[0], protocoloSolicita: '123' }); await assert.rejects(call('POST', `${P}/mover`, { etapa: 's6' }), /Dupla checagem/); await assert.rejects(call('POST', `${P}/mover`, { etapa: 's7' }), /Dupla checagem/);
  await call('POST', `${P}/memorial`); await call('GET', `${P}/doc/ordem`); c = await call('GET', P); assert.deepEqual(c.desat, { memorial: true, adequacao: true }); assert.ok(ok(c, /^Ordem de produção/));
  const i = c.checklist.findIndex(x => /^Ordem de produção/.test(x.t)); c = await call('PUT', `${P}/checklist/${i}`, { ok: false }); assert.equal(c.checklist[i].ok, false); assert.equal((await call('GET', P)).checklist[i].ok, false);   // desmarcado à mão continua desmarcado
  c = await call('POST', `${P}/arquivo`, { nome: 'Comprovante do protocolo', dados: PDF }); assert.ok(c.documentos.find(x => /Comprovante/.test(x.nome)).aid); assert.ok(ok(c, /protocolada no Solicita/));
});
test('rótulo conferido por IA: regra sem resposta vira atenção, nada é aprovado sozinho e o cliente não é citado', async () => {
  let ped; const ia = { pronto: () => true, async json(p) { ped = p; return { dados: { textoLido: 'SUPLEMENTO', resumo: 'ok', itens: [{ n: 1, status: 'ok', trecho: 'Suplemento alimentar em cápsulas', nota: '' }, { n: 5, status: 'erro', trecho: '', nota: 'Falta a advertência' }, { n: 99, status: 'ok', trecho: '', nota: '' }] } }; } };
  const call = monta(ia), n = await call('POST', '/suplementos/negocios', { titulo: 'Creatina', empresaId: '5' }), P = `/suplementos/negocios/${n.id}`; await assert.rejects(call('POST', `${P}/ia/rotulo`, { imagens: [JPG] }), /formulação/);
  await call('PUT', `${P}/formulacao`, F('1500')); await assert.rejects(call('POST', `${P}/ia/rotulo`, {}), /Escolha o arquivo/); await assert.rejects(call('POST', `${P}/ia/rotulo`, { imagens: ['data:image/png;base64,PGh0bWw+'] }), /Imagem inválida/);
  const c = await call('POST', `${P}/ia/rotulo`, { imagens: [JPG], arquivo: 'arte.pdf' }); assert.equal(c.ia[0].itens.length, IAS.REGRAS.length); assert.equal(c.ia[0].situacao, 'erros'); assert.equal(c.ia[0].itens[1].status, 'atencao'); assert.match(c.ia[0].itens[4].t, /não é um medicamento/); assert.equal(c.aprovadoresValidos, 0);
  assert.match(ped.texto, /Creatina: 3000 mg/); assert.match(ped.texto, /2 cápsulas por dose/); assert.equal(c.regrasIa.length, IAS.REGRAS.length);
  const t = IAS.itensRotulo({ textoLido: 'Este produto não é um medicamento.', itens: [2, 5, 6, 20].map(n => ({ n, status: 'ok', trecho: '', nota: '' })) }), st = n => t[n - 1].status; assert.deepEqual([st(2), st(5), st(6), st(20)], ['atencao', 'ok', 'atencao', 'atencao']);   // travas: a IA não dá “ok” no que não comprova
  assert.equal(IAS.itensRotulo({ itens: [{ n: 20, status: 'ok' }] }, 'texto do pdf')[19].status, 'ok');
  await assert.rejects(monta()('POST', `${P}/ia/rotulo`, { imagens: [JPG] }), /não foi ativada/);
});
test('laudo escaneado: passa pelo mesmo interpretador, valida o CAS e avisa', () => {
  const base = { produto: 'Creatina monohidratada', fabricante: 'ACME Ltda', cas: '6020-87-7', lote: 'CR-0912', fabricacao: '10/09/2026', validade: '09/2028', basePor: '100g', composicao: [{ nome: 'Proteínas', valor: '0,5', unidade: 'g' }, { nome: 'Magnésio (Mg)', valor: '16,2 %', unidade: '%' }, { nome: 'Sódio', valor: '12 mg/100g', unidade: 'mg' }], ilegivel: [] };
  const a = IAS.interpretaLaudo(base, LAUDO); assert.equal(a.extraido.lote, 'CR-0912'); assert.equal(a.extraido.fab, '2026-09-10'); assert.equal(a.extraido.cas, '6020-87-7'); assert.match(a.extraido.comp, /Magnésio=16200 mg/); assert.match(a.extraido.comp, /Sódio=12 mg/); assert.match(a.avisos[0], /compare/);
  const b = IAS.interpretaLaudo({ ...base, cas: '6020-87-1', basePor: 'porcao' }, LAUDO); assert.equal(b.extraido.cas, ''); assert.equal(b.extraido.comp, ''); assert.match(b.avisos.join(), /não é válido.*por porção/s);
  assert.match(LAUDO.interpretar('Magnésio 16,2 %').comp, /Magnésio=16200 mg/);
});
test('cliente da IA: chave só no servidor, erros claros e uma nova tentativa quando ocupada', async () => {
  const secrets = createSecrets(tmp()), resp = [], ped = [], R = (status, corpo) => ({ ok: status < 400, status, headers: { get: () => '1' }, json: async () => corpo }), ia = createIaVibe({ secrets, espera: async () => {}, fetch: async (u, o) => { ped.push([u, o]); return resp.shift(); } });
  await assert.rejects(ia.json({ texto: 'x', nome: 'x', schema: {} }), /não foi ativada/); const integ = createIntegracoesApi({ secrets, inter: { pronto: () => false }, autentique: { pronto: () => false }, ia, store: { log() {} } }), KEY = 'chave_de_teste_1234567890', U = '/api/settings/integracoes/ia';
  resp.push(R(200, { data: { scopes: ['crm'], ai: { available: true } } })); await assert.rejects(integ.handle('PUT', U, async () => ({ key: KEY })), /não tem acesso à IA/); assert.equal(ia.pronto(), false);
  resp.push(R(200, { data: { scopes: ['vibe:ai'], ai: { available: true } } })); const e = await integ.handle('PUT', U, async () => ({ key: KEY })); assert.equal(e.ia.configurado, true); assert.ok(!JSON.stringify(e).includes(KEY));
  resp.push(R(429, {}), R(200, { choices: [{ finish_reason: 'stop', message: { content: '{"a":1}' } }] })); assert.deepEqual((await ia.json({ texto: 'x', nome: 'x', schema: {} })).dados, { a: 1 }); assert.equal(ped.at(-1)[1].headers['X-Api-Key'], KEY);
  resp.push(R(402, {})); await assert.rejects(ia.json({ texto: 'x', nome: 'x', schema: {} }), /créditos/); assert.throws(() => validaImagens([JPG, JPG, JPG, JPG, JPG]), /No máximo 4/);
});
test('ativo da formulação não soma de novo com o mesmo nutriente do laudo', () => {
  const SDOC = require('../lib/suplDocs'), r = SDOC.calcular({ forma: 'capsula', grupo: '19a', capsulasPorDose: '2', dosesPorDia: '1', itens: [{ materiaPrima: 'Dimalato de magnésio', ativo: 'Magnésio', un: 'mg', qtd: '150', teor: '20', comp: 'Sódio=12 mg\nMagnésio=20300 mg' }] }, {});
  assert.equal(r.totais.find(t => t.nome === 'Magnésio').porDose, 300); assert.ok(r.totais.find(t => t.nome === 'Sódio').porDose > 0);
});
test('laudo por IA avisa quando o teor do laudo difere da formulação e não grava nada', async () => {
  const ia = { pronto: () => true, json: async () => ({ dados: { produto: 'Dimalato de Magnésio', fabricante: 'ACME', cas: '', lote: 'L1', fabricacao: '', validade: '', basePor: '100g', composicao: [{ nome: 'Magnésio', valor: '20,3', unidade: '%' }], ilegivel: [] } }) }, call = monta(ia), n = await call('POST', '/suplementos/negocios', { titulo: 'Mag', empresaId: '5' }), P = `/suplementos/negocios/${n.id}`;
  await call('PUT', `${P}/formulacao`, { forma: 'capsula', grupo: '19a', capsulasPorDose: '2', dosesPorDia: '1', itens: [{ materiaPrima: 'Dimalato de magnésio', ativo: 'Magnésio', un: 'mg', qtd: '150', teor: '20' }] });
  const r = (await call('POST', `${P}/laudos/ia`, { nome: 'l.pdf', imagens: [JPG] })).resultado; assert.equal(r.materiaPrima, 'Dimalato de magnésio'); assert.match(r.avisos[0], /20,3% e a formulação usa 20%/); assert.ok(!(await call('GET', P)).formulacao.itens[0].lote);
});
test('código de uso único: confere antes de gastar, grava a chave e nunca a devolve', async () => {
  const secrets = createSecrets(tmp()), resp = [], ped = [], R = (status, corpo) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => corpo }), ia = createIaVibe({ secrets, fetch: async (u, o) => { ped.push(`${o.method} ${u.split('/v1')[1]}`); assert.ok(!u.includes('VIBE-')); return resp.shift(); } });
  const integ = createIntegracoesApi({ secrets, inter: { pronto: () => false }, autentique: { pronto: () => false }, ia, store: { log() {} } }), COD = 'VIBE-AAAA-BBBB-CCCC-DDDD-EEEE-FFFF', KEY = 'vibe_api_ficticia123456', poe = key => integ.handle('PUT', '/api/settings/integracoes/ia', async () => ({ key }));
  const info = (state, scopes = ['vibe:ai']) => R(200, { auth_kind: 'key_claim_code', protocol_version: 1, state, key: { scopes } });
  resp.push(info('claimed')); await assert.rejects(poe(COD), /já foi usado/); resp.push(info('expired')); await assert.rejects(poe(COD), /venceu/); resp.push(R(401, {})); await assert.rejects(poe(COD), /não reconheceu/); resp.push(info('issued', ['crm'])); await assert.rejects(poe(COD), /não foi usado/);
  assert.ok(!ped.some(p => p.startsWith('POST'))); assert.equal(ia.pronto(), false);
  resp.push(info('issued'), R(200, { api_key: KEY, env_name: 'VIBE_API_KEY' }), R(200, { data: { scopes: ['vibe:ai', 'crm'], ai: { available: true } } }));
  const e = await poe(`My code for the VibeCode platform: ${COD} (swap for a key) Build me an app following https://x`); assert.equal(e.ia.configurado, true); assert.equal(e.ia.extras, 1); assert.ok(!JSON.stringify(e).includes(KEY)); assert.equal(secrets.get('iaVibe').key, KEY); assert.equal(ped.filter(p => p === 'POST /key-claim').length, 1);
  await assert.rejects(poe('texto qualquer'), /Cole a chave/);
});
