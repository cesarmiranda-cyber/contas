'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const IAP = require('../lib/iaProcesso'), { criarZip } = require('../lib/zip'), { createDemandasApi } = require('../lib/demandasApi'), { createBxEmpresas } = require('../lib/bxEmpresas'), { createBxFunil } = require('../lib/bxFunil');
function monta(ia) {
  const bitrix = { enabled: false, async call() { return { result: [] }; } }, api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'ip-')), ia });
  return async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, { id: 'a', nome: 'Ana' })).json; };
}
const x = o => ({ nome: '', ativo: '', quantidade: '', unidade: 'mg', por: 'unidade', refereSe: 'ativo', teor: '', tipo: 'ativo', fornecedor: '', ...o });
const xlsx = () => criarZip([{ nome: 'xl/sharedStrings.xml', dados: Buffer.from('<sst><si><t>Magnésio &amp; cia</t></si></sst>') }, { nome: 'xl/worksheets/sheet1.xml', dados: Buffer.from('<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"/><c r="C1"><v>0.30000000000000004</v></c></row></sheetData>') }]);

test('fórmula: números brasileiros e conversão para a unidade feita pelo sistema', () => {
  assert.deepEqual(['1.500', '0.500', '2,5', '1.234,5', '', '1,234.5'].map(IAP.numeroBR), [1500, 0.5, 2.5, 1234.5, null, 1234.5]);
  const { formula: F, avisos } = IAP.montaFormula({ forma: 'capsula', publico: 'Adultos', unidadesPorDose: '2', dosesPorDia: '2', capacidadeCapsulaMg: '', duvidas: [], itens: [
    x({ nome: 'Dimalato de magnésio', ativo: 'Magnésio', quantidade: '1.500', por: 'dose', refereSe: 'materia_prima', teor: '20' }), x({ nome: 'Vitamina B12', ativo: 'Vitamina B12', quantidade: '9,6', unidade: 'mcg', por: 'dia' }),
    x({ nome: 'Estearato de magnésio', quantidade: '5', tipo: 'excipiente', refereSe: 'materia_prima' }), x({ nome: 'Vitamina D3', ativo: 'Vitamina D', quantidade: '2000', unidade: 'UI' }), x({ nome: 'Creatina', ativo: 'Creatina', quantidade: '30', unidade: 'kg', por: 'lote' })] }, { textoFonte: 'Dimalato 1.500 mg; B12 9,6 mcg; estearato 5; D3 2000 UI; creatina 3 kg' });
  assert.equal(F.grupo, '19a'); assert.equal(F.itens[0].massaMg, '750'); assert.equal(F.itens[0].qtd, '150'); assert.equal(F.itens[1].qtd, '2,4'); assert.equal(F.itens[1].un, 'µg'); assert.deepEqual([F.itens[2].tipo, F.itens[2].massaMg, F.itens[2].qtd], ['aditivo', '5', '']);
  assert.equal(F.itens[3].qtd, ''); assert.equal(F.itens[4].qtd, ''); assert.match(avisos.join('\n'), /UI não foi convertido/); assert.match(avisos.join('\n'), /por lote/); assert.ok(!/Sem teor.*Dimalato/.test(avisos.join())); assert.match(avisos.join('\n'), /Creatina: não achei “30”/);
});
test('fórmula: a base citada no material vale mais que a classificação da IA, e a base aparece sempre', () => {
  const base = { forma: 'capsula', publico: 'adultos', unidadesPorDose: '2', dosesPorDia: '1', capacidadeCapsulaMg: '', duvidas: [], itens: [x({ nome: 'Creatina', ativo: 'Creatina', quantidade: '300', por: 'unidade' })] };
  const a = IAP.montaFormula({ ...base, fraseBase: 'por dose:' }); assert.equal(a.formula.itens[0].qtd, '150'); assert.match(a.avisos.join('\n'), /CONFIRA A BASE: li as quantidades por dose.*2 cápsulas por dose/); assert.match(a.avisos.join('\n'), /contraditória/);
  const b = IAP.montaFormula({ ...base, fraseBase: 'Qtd por cápsula (mg)' }); assert.equal(b.formula.itens[0].qtd, '300'); assert.match(b.avisos[0], /por cápsula/); assert.match(IAP.montaFormula({ ...base, unidadesPorDose: '' }).avisos[1], /quantas cápsulas por dose/);
});
test('fórmula: lê planilha e recusa .xls antigo', () => {
  assert.match(IAP.textoDoArquivo('f.xlsx', xlsx()), /Magnésio & cia\t\t0,3/); assert.throws(() => IAP.textoDoArquivo('f.xls', Buffer.from('x')), /\.xlsx/);
  assert.match(IAP.textoDoArquivo('f.docx', criarZip([{ nome: 'word/document.xml', dados: Buffer.from('<w:tr><w:tc><w:p><w:t>Magnésio</w:t></w:p></w:tc><w:tc><w:p><w:t>300</w:t></w:p></w:tc></w:tr>') }])), /Magnésio\t300/);
});
test('conferência entre documentos: regras exatas e citação da IA que não existe não vale como erro', async () => {
  let ped; const ia = { pronto: () => true, async json(p) { ped = p; return { dados: { resumo: 'ok', itens: [{ n: 3, status: 'erro', nota: 'Soja falta no rótulo', trechos: [{ fonte: 'QUESTIONÁRIO DO CLIENTE', texto: 'contém soja' }] }, { n: 5, status: 'erro', nota: 'Uso diferente', trechos: [{ fonte: 'RÓTULO', texto: 'inventado' }] }, { n: 6, status: 'sem_dados', nota: '', trechos: [] }] } }; } };
  const call = monta(ia), n = await call('POST', '/suplementos/negocios', { titulo: 'Mag', empresaId: '5' }), P = `/suplementos/negocios/${n.id}`;
  await call('PUT', `${P}/formulacao`, { forma: 'capsula', grupo: '19a', capsulasPorDose: '2', dosesPorDia: '1', capacidadeCapsulaMg: '500', itens: [{ materiaPrima: 'Dimalato de magnésio', ativo: 'Magnésio', un: 'mg', qtd: '150', teor: '20' }] });
  await call('PUT', `${P}/dados`, { 'alergênicos presentes (rdc 727/22)': 'Contém soja' });
  await call('PUT', `${P}/producao`, { fabricacao: '2026-10-01', validade: '2028-10-01', capsPorFrasco: '60', extras: { 'dimalato de magnesio': { loteFab: 'L1', fab: '2024-01-01', val: '2026-01-01', cas: '671186-61-7', comp: 'Magnésio=16000 mg' } } });
  const r = (await call('POST', `${P}/ia/cruzada`)).ia[0], st = re => r.itens.find(i => re.test(i.t)); assert.equal(r.tipo, 'cruzada');
  assert.match(st(/dentro da validade/).nota, /venceu em 01\/01\/2026/); assert.equal(st(/CAS/).status, 'erro'); assert.match(st(/Teor/).nota, /16%.*20%/); assert.match(st(/cabe na cápsula/).nota, /750 mg para 500 mg/); assert.equal(st(/Documentos gerados/).status, 'erro');
  assert.equal(st(/Alergênicos/).status, 'erro'); assert.match(st(/Alergênicos/).nota, /“contém soja”/); assert.equal(st(/Modo de uso/).status, 'atencao'); assert.match(st(/Modo de uso/).nota, /não localizou/); assert.match(r.resumo, /conservação/); assert.match(ped.texto, /=== QUESTIONÁRIO DO CLIENTE ===/);
  const p = (await call('GET', `${P}/pendencias`)).itens; assert.ok(!p.some(i => i.id === 'questionario')); assert.match(p.find(i => i.id.startsWith('vencida')).texto, /venceu em 01\/01\/2026/); assert.equal(p.find(i => i.id.startsWith('cruz:')).marcado, false);
  const sem = monta(), m = await sem('POST', '/suplementos/negocios', { titulo: 'Creatina', empresaId: '5' }), Q = `/suplementos/negocios/${m.id}`; await sem('PUT', `${Q}/formulacao`, { forma: 'sache', grupo: '19a', itens: [{ materiaPrima: 'Creatina', ativo: 'Creatina', un: 'g', qtd: '3' }] }); assert.match((await sem('POST', `${Q}/ia/cruzada`)).ia[0].resumo, /Só foram conferidos/);
});
test('pendências: item omitido ou com número trocado pela IA volta ao texto original', async () => {
  const l = [{ texto: 'Enviar o laudo que venceu em 01/01/2026.' }, { texto: 'Enviar a arte do rótulo em PDF.' }, { texto: 'Rever 450 mg.' }], m = IAP.montaMensagem(l, { abertura: 'A', fechamento: 'F', itens: [{ n: 1, texto: 'Precisamos do novo laudo, pois venceu em 01/02/2026.' }, { n: 3, texto: '3. Por favor, reveja os 450 mg informados.' }] }, 'Mag', '');
  assert.match(m.corpo, /1\. Enviar o laudo que venceu em 01\/01\/2026\./); assert.match(m.corpo, /2\. Enviar a arte/); assert.match(m.corpo, /3\. Por favor, reveja os 450 mg/);
  const call = monta(), n = await call('POST', '/suplementos/negocios', { titulo: 'Mag', empresaId: '5' }), P = `/suplementos/negocios/${n.id}`, p = (await call('GET', `${P}/pendencias`)).itens; assert.deepEqual(p.map(i => i.id), ['questionario', 'formula', 'rotulo', 'estabilidade']);
  await assert.rejects(call('POST', `${P}/ia/pendencias`, { ids: [] }), /Marque/); const r = await call('POST', `${P}/ia/pendencias`, { ids: ['formula'], outras: 'Enviar o logotipo' }); assert.match(r.corpo, /1\. Enviar a fórmula[\s\S]*2\. Enviar o logotipo/); assert.match(r.aviso, /não está ativada/); await assert.rejects(call('POST', `${P}/ia/formula`, { texto: 'x' }), /não foi ativada/);
});
