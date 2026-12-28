'use strict';
// Tabela nutricional avulsa: cálculo pela receita (TACO), conferência, travas, documentos e leituras com IA (respostas simuladas)
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { createDemandasApi } = require('../lib/demandasApi'), { createBxEmpresas } = require('../lib/bxEmpresas'), { createBxFunil } = require('../lib/bxFunil'), { lerZip } = require('../lib/zip');
const T = require('../lib/tabelaReceita'), CALC = require('../lib/rotulagemCalc');
const docx = g => { const z = new Map(lerZip(Buffer.from(g.dados, 'base64')).map(f => [f.nome, f.dados])); return { z, x: Buffer.from(z.get('word/document.xml')).toString('utf8') }; };
function base(resp) {
  const deals = [], bitrix = { enabled: true, base: 'https://p.bitrix24.com.br/rest/1/x', call: async (m, p) => {
    if (m === 'crm.company.fields') return { result: { UF_C: { formLabel: 'CNPJ' } } };
    if (m === 'crm.company.list') return { result: [{ ID: '5', TITLE: 'Padaria Sol Nascente', UF_C: '11.222.333/0001-81' }, { ID: '6', TITLE: 'Mercado Lua', EMAIL: [{ VALUE: 'compras@lua.com' }] }] };
    if (m === 'user.get') return { result: [{ ID: '10', NAME: 'Ana', LAST_NAME: 'Y' }] };
    if (m === 'crm.status.list') return { result: p.filter.ENTITY_ID === 'DEAL_STAGE_17' ? [{ STATUS_ID: 'C17:N', NAME: 'Solicitação recebida', SEMANTICS: '' }] : [] };
    if (m === 'crm.deal.list') return { result: deals.filter(x => String(x.CATEGORY_ID) === String(p.filter.CATEGORY_ID)) };
    if (m === 'crm.deal.get') return { result: deals.find(x => x.ID === String(p.id)) };
    if (m === 'crm.deal.add') { const id = String(900 + deals.length); deals.push({ ID: id, ...p.fields }); return { result: id }; }
    if (m === 'crm.deal.update') { Object.assign(deals.find(x => x.ID === String(p.id)) || {}, p.fields); return { result: true }; } return { result: [] }; } };
  const pedidos = [], ia = { pronto: () => !!resp, json: async p => { pedidos.push(p); const r = resp[p.nome]; if (r instanceof Error) throw r; return { dados: typeof r === 'function' ? r(p) : r }; } };
  return { deals, bitrix, pedidos, ia, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'ip-')) };
}
function dem(resp) {
  const b = base(resp), api = createDemandasApi({ bitrix: b.bitrix, bx: createBxEmpresas({ bitrix: b.bitrix }), funil: createBxFunil({ bitrix: b.bitrix }), bk: { unidades: () => [] }, ia: b.ia, store: { log() {} }, dir: b.dir });
  return { ...b, api, call: async (m, p, x, user = { id: 'u1', nome: 'Ana', perfil: 'admin' }) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => x || {}, user)).json; } };
}
const taco = (nome, id, qtd, x = {}) => ({ nome, qtd: String(qtd), un: 'g', fonte: 'taco', taco: id, ...x });
const RECEITA = { itens: [taco('Farinha de trigo', 35, 500, { aj: { acucTot: '0,3' }, doc: 'Ficha do moinho' }), taco('Açúcar refinado', 494, 200), taco('Óleo de soja', 272, 100), taco('Ovo', 489, 100, { aj: { acucTot: '0,4', acucAdic: '0' }, doc: 'Ficha da granja' }), { nome: 'Água', qtd: '100', un: 'g', fonte: 'agua' }], rendimento: '800', rendUn: 'g' };
const uid = () => 'x', cp = x => JSON.parse(JSON.stringify(x)), ana = { id: 'u1', nome: 'Ana', perfil: 'admin' }, bia = { id: 'u2', nome: 'Bia', perfil: 'admin' };

test('TACO: 597 alimentos; carboidrato sem a fibra; valor sem análise fica em falta, nunca zero', () => {
  const D = require('../lib/dadosTaco.json'); assert.equal(D.itens.length, 597); D.itens.forEach((x, i) => { assert.equal(x[0], i + 1); assert.equal(x.length, 13); });
  const f = T.taco(35); assert.ok(Math.abs(f.v.carbo - (75.0926 - 2.3467)) < 0.001); assert.deepEqual(f.falta, ['acucTot']); assert.equal(T.taco(494).v.acucAdic, 99.54); assert.equal(T.taco(999), null);
  assert.ok(T.taco(458).falta.includes('prot'));   // leite integral: “*” (em reavaliação) não vira zero
  assert.equal(T.buscaTaco('óleo de soja')[0].id, 272); assert.equal(T.buscaTaco('queijo mozarela')[0].id, 463); assert.deepEqual(T.buscaTaco('zzzz'), []);
});
test('receita: soma dos ingredientes dividida pelo rendimento; o que falta impede o resultado', () => {
  const c = T.calcula(T.limpa(cp(RECEITA), uid)), perto = (a, b) => assert.ok(Math.abs(a - b) < 0.001, `${a} × ${b}`);
  assert.equal(c.completo, true); assert.equal(c.massa, 1000); perto(c.v100.carbo, (5 * 72.7459 + 2 * 99.54 + 1.6367) / 8); perto(c.v100.gordTot, (5 * 1.3667 + 100 + 8.9) / 8); perto(c.v100.acucAdic, 2 * 99.54 / 8); perto(c.v100.sodio, (5 * 0.7367 + 2 * 12.16 + 167.91) / 8);
  const s = f => { const r = cp(RECEITA); f(r); return T.calcula(T.limpa(r, uid)); };
  let x = s(r => { r.itens[0].aj = {}; }); assert.equal(x.completo, false); assert.equal(x.v100.acucTot, null); assert.deepEqual(x.faltam[0].itens, ['Farinha de trigo']);
  x = s(r => { r.rendimento = '1500'; }); assert.match(x.problemas.join(), /maior que a soma/); x = s(r => { r.rendimento = ''; }); assert.match(x.problemas.join(), /rendimento/); x = s(r => { r.rendimento = ''; r.rendSoma = true; }); assert.equal(x.rendimento, 1000);
  x = s(r => { r.itens[3].un = 'un'; }); assert.match(x.problemas.join(), /peso em gramas/); x = s(r => { r.itens[2].un = 'mL'; }); assert.equal(x.itens[2].g, 92); assert.match(x.avisos.join(), /densidade 0,92/);
  assert.match(s(r => { r.rendimento = '300'; }).problemas.join() + s(r => { r.rendimento = '300'; }).avisos.join(), /confira/);
  // números: decimal, milhar e valor já salvo que volta da tela não mudam de grandeza
  assert.deepEqual(['0.125', '0,125', '2.480', '1.250,5', '1,2', 1.234].map(T.num), [0.125, 0.125, 2480, 1250.5, 1.2, 1.234]); const f = { itens: [{ nome: 'Mix', qtd: '1', un: 'kg', fonte: 'ficha', doc: 'F', v: { sodio: '1,234', carbo: '10' } }], rendimento: '1', rendUn: 'kg' }, g1 = T.limpa(f, uid), g2 = T.limpa(cp(g1), uid); assert.equal(g2.itens[0].v.sodio, 1.234); assert.equal(T.assina(g1), T.assina(g2));
  assert.throws(() => T.limpa({ itens: [{ nome: 'X', qtd: 'muito', un: 'g' }] }, uid), /só número/); assert.throws(() => T.limpa({ itens: [taco('Farinha', 35, 1, { aj: { acucTot: '1' } })] }, uid), /de onde veio/);
});
test('ligação com a TACO: número fora da lista é descartado; ficha casa com o ingrediente certo', () => {
  const r = T.montaLiga({ itens: [{ n: 1, taco: 35, motivo: 'igual' }, { n: 2, taco: 9999 }, { n: 3, taco: 0 }], porcao: 500 }, ['Farinha de trigo', 'Aroma', 'Água']); assert.equal(r.itens[0].taco.id, 35); assert.equal(r.itens[1].taco, null); assert.equal(r.itens[2].agua, true); assert.equal(r.porcao, null);
  assert.equal(T.casa('Farinha de trigo tipo 1 Moinho Sol', ['Açúcar', 'Farinha de trigo']), 1); assert.equal(T.casa('Chocolate em pó', ['Açúcar', 'Leite em pó']), -1); assert.equal(T.casa('Farinha', ['Farinha de trigo', 'Farinha de milho']), -1);
});
test('conferência: açúcar esquecido, energia, soma impossível e laudo', () => {
  const v100 = { carbo: '60', acucTot: '20', acucAdic: '0', prot: '8', gordTot: '18', gordSat: '4', gordTrans: '0', fibras: '4', sodio: '200' }, f = (o, y = {}) => { const e = { base: 'solido', porcao: '30', embalagem: '200', v100: { ...v100, ...o }, ...y.e }; return T.conferir({ calculo: { entrada: e }, res: CALC.calcular(e), metodo: 'b', opcoes: ['a', 'b', 'c'], ingredientes: y.ing || '', leituras: y.L }); }, st = (l, id) => (l.find(i => i.id === id) || {}).status;
  assert.equal(st(f({}, { ing: 'farinha, açúcar' }), 'acucar'), 'erro'); assert.equal(st(f({}), 'acucar'), undefined); assert.equal(st(f({}, { e: { energia: '100' } }), 'energia'), 'atencao');
  assert.equal(f({ gordSat: '30' }).find(i => i.id === 'soma').trava, true); assert.equal(f({ sodio: '' }).find(i => i.id === 'completo').trava, true); assert.equal(st(f({}, { L: { laudo: { dados: { nutri: { v100: { sodio: '500' } } } } } }), 'laudo'), 'atencao'); assert.equal(st(f({}, { e: { lab: { sodio: '500' } } }), 'tolSódio'), 'erro');
});
async function cartao(resp) { const x = dem(resp), n = await x.call('POST', '/tabelas/negocios', { titulo: 'Bolo simples', empresaId: '5' }), P = `/tabelas/negocios/${n.id}`; return { ...x, id: n.id, P, ap: (u, nota) => x.call('POST', P + '/aprovacao', { decisao: 'aprovado', nota }, u), mv: e => x.call('POST', P + '/mover', { etapa: e }), calc: (o = {}) => x.call('POST', '/tabelas/calculadora', { negocioId: n.id, base: 'solido', porcao: '60', embalagem: '400', medida: '1 fatia', ...o }) }; }
const v100De = c => Object.fromEntries(T.KS.map(k => [k, String(Math.round(c.v100[k] * 100) / 100).replace('.', ',')]));
test('fluxo: aprovar exige cálculo, mudança anula aprovações, concluir exige a entrega', async () => {
  const { call, P, id, ap, mv, calc, api } = await cartao(null);
  await assert.rejects(ap(ana), /Cálculo da tabela/); await assert.rejects(call('PUT', P + '/receita', { itens: [] }), /ao menos um/);
  let n = await call('PUT', P + '/receita', cp(RECEITA)); assert.equal(n.tabela.calculo.completo, true); assert.equal(n.tabela.receita.itens[0].tacoNome, 'Farinha, de trigo');
  await calc({ v100: v100De(n.tabela.calculo) }); n = await call('GET', P); assert.equal(n.calculo.origem, 'receita'); assert.match(n.valores.metodoNutricional, /tabela de composição/); assert.equal(n.tabela.conferencia.filter(i => i.status === 'erro').length, 0);
  let g = await call('POST', P + '/doc/tabela', {}); assert.equal(g.final, false); assert.match(docx(g).x, /RASCUNHO/);
  await ap(ana); assert.equal((await ap(bia)).aprovadoresValidos, 2);
  await calc({ v100: v100De(n.tabela.calculo) }); assert.equal((await call('GET', P)).aprovadoresValidos, 2);   // refazer a mesma conta não anula
  await mv('t4'); await assert.rejects(mv('t5'), /Tabela nutricional entregue/);
  g = await call('POST', P + '/doc/memoria', {}); assert.equal(g.final, true); assert.match(docx(g).x, /TACO nº 35/); assert.match(docx(g).x, /Ficha do moinho/); assert.doesNotMatch(docx(g).x, /RASCUNHO|CONFERIR|undefined|NaN/);
  n = await call('GET', P); assert.ok(n.documentos.find(d => /^Memória/.test(d.nome)).url); g = await call('POST', P + '/doc/tabela', {}); assert.match(docx(g).x, /1 fatia/); assert.doesNotMatch(docx(g).x, /RASCUNHO|undefined|NaN/);
  // receita alterada durante a entrega: volta ao cálculo, aprovações caem e a tabela antiga não vale como entrega
  await call('POST', P + '/entregue', {}); await assert.rejects(call('POST', P + '/entregue', {}), /já está/); const r2 = cp(RECEITA); r2.itens[1].qtd = '250'; r2.rendimento = '900'; n = await call('PUT', P + '/receita', r2); assert.equal(n.etapa, 't3'); assert.equal(n.aprovadoresValidos, 0); assert.equal(n.tabela.desatual, true); assert.ok(n.links.some(l => /versão anterior/.test(l.nome))); assert.ok(!n.documentos.find(d => /entregue/.test(d.nome)).url);
  await assert.rejects(ap(ana), /receita mudou/); await calc({ v100: v100De(n.tabela.calculo) }); await ap(ana); await ap(bia); await mv('t4'); n = await call('POST', P + '/entregue', {}); assert.equal(n.sugestao && n.sugestao.etapa, 't5'); assert.equal((await mv('t5')).etapa, 't5');
  await assert.rejects(calc({ v100: { carbo: '1' } }), /concluído/); await assert.rejects(call('PUT', P + '/receita', cp(RECEITA)), /concluído/);
  assert.equal(api.dados().tacoCompl[35].acucTot.fonte, 'Ficha do moinho'); assert.equal((await call('GET', '/tabelas/taco?q=farinha de trigo')).resultados[0].compl.acucTot.v, 0.3);
});
test('fluxo: erro que não trava pede justificativa; cálculo feito fora do sistema vale com a memória anexada', async () => {
  const a = await cartao(null); await a.call('PUT', a.P + '/campos', { metodoNutricional: 'Análise laboratorial com método validado' }); await a.calc({ v100: { carbo: '60', acucTot: '20', acucAdic: '5', prot: '8', gordTot: '18', gordSat: '4', gordTrans: '0', fibras: '4', sodio: '200' }, lab: { sodio: '500' } });
  await assert.rejects(a.ap(ana), /justificativa/); assert.equal((await a.ap(ana, 'laudo antigo, novo laudo pedido')).aprovadoresValidos, 1);
  const b = await cartao(null); await b.call('POST', b.P + '/link', { nome: 'Memória de cálculo da tabela nutricional', url: 'https://x.com/m' }); await b.ap(ana); assert.equal((await b.ap(bia)).aprovadoresValidos, 2);
});
test('IA: lê receita, ficha e laudo só como sugestão; liga à TACO; pendências pedem só o que falta', async () => {
  const doc = o => ({ tipo: 'ficha', textos: { produto: 'Farinha de trigo' }, alergenicos: [], pesos: [], nutricional: { por: '' }, laudo: { ensaios: [] }, preparo: { itens: [] }, ilegivel: [], ...o }), nut = { por: '100g', carbo: '72', acucTot: '1', acucAdic: '0', prot: '10', gordTot: '1', gordSat: '0,2', gordTrans: '0', fibras: '2', sodio: '1' };
  let r = doc({ preparo: { itens: [{ nome: 'Farinha de trigo', qtd: '500', un: 'g' }], rendimento: '800 g' } }); const { call, P, pedidos } = await cartao({ documento: () => r, ligacao: { itens: [{ n: 1, taco: 35, motivo: 'mesmo alimento' }], porcao: 9, motivoPorcao: 'bolo' }, mensagem: { abertura: 'Falta pouco.', itens: [], fechamento: 'Obrigada.' } });
  let x = await call('POST', P + '/ia/ler-doc', { tipo: 'receita', colado: 'Farinha de trigo 500 g. Rende 800 g' }); assert.deepEqual([x.itens.length, x.rendimento.valor, x.conferir.length], [1, '800', 0]); assert.equal((await call('GET', P)).tabela.receita, null);
  r = doc({ nutricional: nut }); x = await call('POST', P + '/ia/ler-doc', { tipo: 'ficha', colado: 'Farinha de trigo 72 1 0 10 1 0,2 0 2 1', nomes: ['Açúcar', 'Farinha de trigo'] }); assert.equal(x.alvo, 1); assert.equal(x.v100.carbo, 72);
  r = doc({}); await assert.rejects(call('POST', P + '/ia/ler-doc', { tipo: 'laudo', colado: 'nada' }), /Não encontrei a tabela/); r = doc({ nutricional: nut }); await call('POST', P + '/ia/ler-doc', { tipo: 'laudo', colado: 'laudo 72 1 0 10 1 0,2 0 2 1' }); assert.ok((await call('GET', P)).tabela.leituras.laudo); assert.ok(!(await call('DELETE', P + '/leitura/laudo')).tabela.leituras.laudo);
  x = await call('POST', P + '/ia/ligar', { nomes: ['Farinha de trigo'] }); assert.equal(x.itens[0].taco.id, 35); assert.match(x.porcao.produto, /Bolos/); assert.doesNotMatch(pedidos.at(-1).texto, /Padaria Sol/);
  const n = await call('PUT', P + '/receita', { itens: [taco('Farinha de trigo', 35, 500), { nome: 'Aroma X', qtd: '', un: 'g', fonte: '' }] }); assert.ok(n.faltaCliente >= 3); const p = (await call('GET', P + '/pendencias')).itens.map(i => i.texto).join('|'); assert.match(p, /rendimento final/); assert.match(p, /ficha técnica ou a foto da tabela nutricional de Aroma X/); assert.doesNotMatch(p, /Enviar a receita/);
  const m = await call('POST', P + '/ia/pendencias', { ids: (await call('GET', P + '/pendencias')).itens.map(i => i.id) }); assert.match(m.corpo, /Aroma X/); assert.match(m.assunto, /tabela nutricional/);
});
