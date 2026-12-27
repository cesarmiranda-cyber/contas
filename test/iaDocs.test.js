'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { createDemandasApi } = require('../lib/demandasApi'), { createBxEmpresas } = require('../lib/bxEmpresas'), { createBxFunil } = require('../lib/bxFunil'), IAD = require('../lib/iaDocs'), { lerZip } = require('../lib/zip');
const JPG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64'), PDF = Buffer.from('%PDF-1.4 x').toString('base64');
function monta(resp) {
  const pedidos = [], ia = { pronto: () => !!resp, async json(p) { pedidos.push(p); return { dados: resp[p.nome] }; } }, bitrix = { enabled: false, async call() { return { result: [] }; } };
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'id-')), ia });
  return { pedidos, call: async (m, p, b, user = { id: 'a', nome: 'Ana' }) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; } };
}
const FORM = { forma: 'capsula', grupo: '19a', capsulasPorDose: '2', dosesPorDia: '1', capacidadeCapsulaMg: '500', itens: [{ materiaPrima: 'Dimalato de magnésio', ativo: 'Magnésio', un: 'mg', qtd: '50', teor: '20' }] };
const novo = async call => { const n = await call('POST', '/suplementos/negocios', { titulo: 'Magnésio Azul', empresaId: '5' }), P = `/suplementos/negocios/${n.id}`; await call('PUT', `${P}/formulacao`, FORM); return { n, P }; };
const ESTAB = { produto: 'MAGNÉSIO AZUL', lote: 'E1', laboratorio: 'L', tipo: 'longa_duracao', condicoes: '30 °C', meses: '12', validadeConcluida: '1', unidadeValidade: 'anos', trechoValidade: 'validade de 12 meses', conclusao: 'aprovado', assinado: 'sim', foraDaEspecificacao: [], ilegivel: [] };

test('pedido do cliente: sugere sem gravar, uma resposta por campo e marca o que não está no material', async () => {
  const resp = { pedido: { respostas: [{ n: 1, valor: 'Magnésio Azul', trecho: 'produto Magnésio Azul' }, { n: 1, valor: 'Outro', trecho: '' }, { n: 2, valor: 'Rua 99', trecho: 'Rua 99' }, { n: 77, valor: 'x', trecho: '' }], temFormula: true, duvidas: [] } }, { call } = monta(resp), { P } = await novo(call);
  const r = await call('POST', `${P}/ia/ler-pedido`, { colado: 'O produto Magnésio Azul é novo.' }); assert.equal(r.respostas.length, 2); assert.equal(r.respostas[0].conferir, ''); assert.match(r.respostas[1].conferir, /99/); assert.equal(r.temFormula, true); assert.deepEqual((await call('GET', P)).dadosIa, {});
  await assert.rejects(call('POST', `${P}/ia/ler-pedido`, {}), /Escolha o arquivo/); const s = monta(null), y = await novo(s.call); await assert.rejects(s.call('POST', `${y.P}/ia/ler-pedido`, { colado: 'oi' }), /não foi ativada/);
});
test('texto corrigido: advertência vem da norma, alegação só autorizada e número estranho é marcado', () => {
  const it = n => ({ n, t: 'Regra ' + n, nota: 'x', status: 'erro' }), l = IAD.montaCorr({ itens: [{ n: 5, novo: 'Isto não é remédio', instrucao: '' }, { n: 11, novo: 'Cura tudo', instrucao: 'usar' }, { n: 14, novo: 'Magnésio 999 mg', instrucao: 'trocar' }, { n: 18, novo: 'Conteúdo: 30', instrucao: '' }] }, [it(5), it(11), it(14), it(18), it(19)], 'Magnésio: 100 mg', 'Porção 30', ['O magnésio auxilia no funcionamento muscular']);
  assert.equal(l[0].novo, 'Este produto não é um medicamento'); assert.equal(l[1].novo, ''); assert.match(l[1].instrucao, /Retirar/); assert.match(l[2].conferir, /999/); assert.match(l[3].conferir, /não confirmado/); assert.match(l[4].instrucao, /não respondeu/);
});
test('estabilidade: compara com a validade do produto, acompanha mudança do lote e vale só para o arquivo lido', async () => {
  const { call } = monta({ estabilidade: ESTAB }), { n, P } = await novo(call), T = 'validade de 12 meses '.repeat(10); await call('PUT', `${P}/producao`, { fabricacao: '2026-01-01', validade: '2028-01-01' }); await call('PUT', `${P}/campos`, { estabilidade: n.campos[0].opcoes[0] });
  let c = await call('POST', `${P}/arquivo`, { nome: 'Relatório / dossiê', dados: PDF }); const aid = c.links[0].aid; await assert.rejects(call('POST', `${P}/ia/ler-doc`, { aid: 'zzz', imagens: [JPG] }), /Anexe o PDF/);
  c = await call('POST', `${P}/ia/ler-doc`, { aid, imagens: [JPG], texto: T }); const v = x => x.leituras[0].itens[0]; assert.equal(v(c).status, 'erro'); assert.match(v(c).nota, /24 meses.*12 meses/); assert.ok(c.antesAprovar.some(x => /Leitura de/.test(x.t) && !x.ok));
  c = await call('PUT', `${P}/producao`, { fabricacao: '2026-01-01', validade: '2027-01-01' }); assert.equal(v(c).status, 'ok'); assert.ok(!c.antesAprovar.some(x => /Leitura de/.test(x.t)));
  c = await call('DELETE', `${P}/link/0`); assert.equal(c.leituras.length, 0);
  const ch = (o, i, p = 'Magnésio Azul') => IAD.confereEstab(IAD.dadosEstab({ ...ESTAB, ...o }, 'validade de 12 meses'), { produto: p, fabricacao: '2026-01-01', validade: '2027-01-01' }).find(x => i.test(x.t)).status;
  assert.equal(ch({ foraDaEspecificacao: [{ ensaio: 'Umidade', tempo: '12', resultado: '9', especificacao: '8' }] }, /especificação/), 'erro'); assert.equal(ch({ conclusao: 'reprovado' }, /Conclusão/), 'erro'); assert.equal(ch({ trechoValidade: 'inventado' }, /Validade/), 'atencao'); assert.equal(ch({}, /Produto/, 'Creatina'), 'erro'); assert.equal(ch({ validadeConcluida: '' }, /Validade/), 'atencao');
});
test('comprovante: aponta número trocado e não grava o número sozinho', async () => {
  const { call } = monta({ comprovante: { numeros: [{ numero: '0987654/26-1', rotulo: 'Expediente' }], protocolo: '25351.1/2026-77', data: '', produto: 'Magnésio Azul', empresa: '', cnpj: '', assunto: '' } }), { P } = await novo(call); let c = await call('POST', `${P}/arquivo`, { nome: 'Comprovante do protocolo', dados: PDF });
  const st = async p => { if (p) await call('PUT', `${P}/campos`, { protocoloSolicita: p }); return (await call('GET', P)).leituras[0].itens[0].status; }; c = await call('POST', `${P}/ia/ler-doc`, { aid: c.links[0].aid, imagens: [JPG] }); assert.equal(c.valores.protocoloSolicita, undefined);
  assert.equal(await st(), 'atencao'); assert.equal(await st('25351.2/2026-77'), 'erro'); assert.equal(await st('25351.1/2026-77'), 'ok'); assert.equal(await st('0987654/26-1'), 'ok');
});
test('versões do rótulo: o sistema acha a mudança que a IA não listou e descarta a inventada', () => {
  const r = (q, resposta) => ({ resposta, itens: [1, 2, 3].map(n => ({ n, t: 'R' + n, status: q[n - 1], nota: '' })) }), v = IAD.montaVer({ mudancas: [{ antes: '60 cápsulas', depois: '90 cápsulas' }, { antes: 'não existe', depois: 'nada' }], resumo: '' }, r(['erro', 'erro', 'ok'], 'Conteúdo: 60 cápsulas. Use com água.'), r(['ok', 'erro', 'erro'], 'Conteúdo: 90 cápsulas. Use com água. Cura tudo.'));
  assert.deepEqual([v.corrigidos, v.persistem, v.novos].map(l => l.map(i => i.n)), [[1], [2], [3]]); assert.deepEqual(v.mudancas, [{ antes: '60 cápsulas', depois: '90 cápsulas' }, { antes: '', depois: 'Cura tudo' }]);
});
test('dossiê: sai como rascunho, marca número e citação sem origem e não vale como documento anexado', async () => {
  const { call, pedidos } = monta({ dossie: { secoes: [{ n: 1, paragrafos: ['Produto em cápsulas.', 'Absorção de 87% [3].'] }], lacunas: ['Assinar'] } }), { P } = await novo(call), r = await call('POST', `${P}/ia/dossie`); assert.equal(r.conferir, 1);
  const x = lerZip(Buffer.from(r.dados, 'base64')).find(z => z.nome === 'word/document.xml').dados.toString('utf8'); assert.match(x, /RASCUNHO/); assert.match(x, /artigo inexistente: \[3\]; número fora dos dados do sistema: 87/); assert.match(x, /Dimalato de magnésio/); assert.match(pedidos[0].texto, /máximo 350/); assert.ok((await call('GET', P)).documentos.every(z => !z.url));
});
