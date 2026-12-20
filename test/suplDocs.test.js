'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { lerZip } = require('../lib/zip');
const S = require('../lib/suplDocs');
const { createDemandasApi } = require('../lib/demandasApi');
const { createBxEmpresas } = require('../lib/bxEmpresas');
const { createBxFunil } = require('../lib/bxFunil');
const { createFinStore } = require('../lib/finStore');

const form = { forma: 'capsula', grupo: '19a', capsulasPorDose: 2, dosesPorDia: 1, capsulaPesoMg: 97, capacidadeCapsulaMg: 1100, itens: [{ materiaPrima: 'Cloreto de magnésio hexaidratado', ativo: 'Magnésio', un: 'mg', qtd: '65', teor: '11,86', cas: '7791-18-6', comp: 'sódio=2' }, { materiaPrima: 'Celulose microcristalina', massaMg: 100, cas: '9004-34-6', comp: 'fibras=95,2 g' }] };
const arq = (buf, nome) => lerZip(buf).find(e => e.nome === nome).dados.toString('utf8');

test('cálculo: nutrientes por ingrediente, totais, %VD e limites da legislação (por grupo)', () => {
  const r = S.calcular(form, { magnesio: { min: 60, max: 120, un: 'mg', ref: 'IN 28/2018' }, 'magnesio 19a': { min: 60, max: 350, un: 'mg', ref: 'IN 28/2018 (adultos)' } });
  const mg = r.totais.find(t => t.nome === 'Magnésio'); assert.equal(Math.round(mg.porDose), 130); assert.equal(mg.status, 'OK'); assert.match(mg.limite.ref, /adultos/);   // o limite do grupo vale mais que o geral
  assert.equal(Math.round(mg.vd * 10) / 10, 31); assert.ok(r.totais.find(t => t.nome === 'Fibras alimentares').porDose > 0.19);
  assert.equal(S.calcular(form, { magnesio: { min: 200, un: 'mg' } }).totais.find(t => t.nome === 'Magnésio').status, 'ABAIXO');
  });

test('legislação embutida: limites da IN 28/2018 por grupo (Anexos III e IV) e alegações do Anexo V', () => {
  const N = require('../lib/normaIN28'), L = N.limitesNorma();
  assert.deepEqual([L['Magnésio 19a'].min, L['Magnésio 19a'].max, L['Magnésio 19a'].un], [63, 350, 'mg']); assert.deepEqual([L['Vitamina C 19a'].min, L['Vitamina C 19a'].max], [13.5, 1916.02]); assert.equal(L['Magnésio 0-6m'].na, true);
  assert.equal(N.alegacoesDe('Magnésio').filter(c => c.tipo === 'min').length, 8); assert.equal(N.comNorma({ 'Magnésio 19a': { min: 1, max: 2, un: 'mg' } })['Magnésio 19a'].max, 2);   // o cadastro da equipe prevalece
  assert.equal(S.calcular(form, {}).totais.find(t => t.nome === 'Magnésio').status, 'OK'); assert.equal(S.calcular({ ...form, grupo: '0-6m' }, {}).totais.find(t => t.nome === 'Magnésio').status, 'NA');
  assert.equal(S.calcular({ ...form, itens: [{ materiaPrima: 'Mg', ativo: 'Magnésio', un: 'mg', qtd: '200' }] }, {}).totais[0].status, 'ACIMA');   // 400 mg/dia > 350
});

test('ordem de produção: preenche o modelo xlsx e mantém fórmulas, logotipo e estilos', () => {
  const buf = S.gerarOrdemProducao({ produto: 'Vitamina C', lote: 'PA17122026', entrada: '2026-12-17', fabricacao: '2026-12-17', validade: '2028-12-17', frascos: 20, capsPorFrasco: 60, perdaPo: 0.03, itens: [{ nome: 'Ácido ascórbico', pesoG: 0.5, fabricante: 'DSM', cas: '50-81-7', loteFab: 'L1', fab: '2026-01-10', val: '2028-01-10' }], capsula: { nome: 'Cápsula', pesoG: 0.097 } });
  const x = arq(buf, 'xl/worksheets/sheet1.xml'); assert.match(x, /Produto: VITAMINA C/); assert.match(x, /Lote: PA17122026/); assert.match(x, /CAS: 50-81-7/); assert.match(x, /<f>E8\*D12\*\(C8\)<\/f>/); assert.match(x, /SUM\(F12:F16\)/);
  assert.ok(lerZip(buf).some(e => /xl\/media\/image1/.test(e.nome))); assert.doesNotMatch(x, /CLORETO/); assert.doesNotMatch(x, /A10029/); assert.match(arq(buf, 'xl/workbook.xml'), /fullCalcOnLoad/);
  assert.throws(() => S.gerarOrdemProducao({ itens: Array.from({ length: 6 }, (_, i) => ({ nome: 'x' + i })) }), /5 linhas/);
});

test('relatório de cálculo: capa e cabeçalho do modelo, tabelas por ingrediente, total e limites', () => {
  const { buf, calculo } = S.gerarMemorial({ produto: 'Magnésio Teste', form, limites: { magnesio: { min: 60, max: 350, un: 'mg', ref: 'IN 28/2018, Anexos III e IV' } }, producao: { capsPorFrasco: 60 } });
  const x = arq(buf, 'word/document.xml'); assert.match(x, /RELATÓRIO DE CÁLCULO/); assert.match(x, /Magnésio Teste/); assert.match(x, /CÁLCULOS – CELULOSE MICROCRISTALINA/); assert.doesNotMatch(x, /VERIFICAÇÃO DOS LIMITES/); assert.match(x, /LIMITE MÍNIMO|Limite mínimo/); assert.match(x, /LEGENDA/); assert.match(x, /COMPOSIÇÃO CENTESIMAL/); assert.match(x, /FÓRMULA BRUTA/); assert.match(x, /PERDA PROCESSAMENTO/); assert.doesNotMatch(x, /POR DOSE</); assert.match(x, /Kcal/); assert.match(x, /SÓDIO \(mg\)/); assert.match(x, /IN 28\/2018, Anexos III e IV/); assert.match(x, /Fibra alimentar \(g\)/); assert.match(x, /Valor energético \(kcal = kJ\)/); assert.match(x, /INFORMAÇÃO NUTRICIONAL/); assert.match(x, /Porções por embalagem: 30/);
  assert.match(arq(buf, 'word/header1.xml'), /Magnésio Teste/); assert.doesNotMatch(x, /Cloreto de Magnésio/); assert.equal(calculo.totais.length >= 3, true);
});

test('adequação de rotulagem: slides do modelo com produto, designação, peso, alegações e remoção de slides', () => {
  const buf = S.gerarAdequacao({ produto: 'Vitamina Teste', empresa: 'Empresa X', form, limites: {}, producao: { capsPorFrasco: 60 }, corante: false, ignorar: [10], alegacoes: {} });
  const nomes = lerZip(buf).map(e => e.nome), slides = nomes.filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)); assert.equal(slides.length, 15);   // 18 − corante(6) − advertência de grupos(10) − responsável técnico(15): só entram os slides que se aplicam
  const todo = slides.map(n => arq(buf, n)).join(''); assert.match(todo, /RÓTULO ALVO DA ADEQUAÇÃO – VITAMINA TESTE/); assert.doesNotMatch(todo, /CLORETO DE MAGN/); assert.match(todo, /SUPLEMENTO ALIMENTAR EM CÁPSULAS/); assert.match(todo, /EMPRESA X - DATA/); assert.match(todo, /Peso Líquido: \d+,\d+g/); assert.match(todo, /CONTÉM 60 CÁPSULAS/);
  assert.match(todo, /O magnésio auxilia no funcionamento muscular/); assert.match(arq(buf, 'ppt/presentation.xml'), /sldIdLst/);
  const sem = S.gerarAdequacao({ produto: 'X', form: { ...form, itens: [{ materiaPrima: 'Vit C', ativo: 'Vitamina C', un: 'mg', qtd: '100' }] }, limites: {}, producao: {}, corante: true }), t2 = lerZip(sem).filter(e => /^ppt\/slides\/slide7?\.xml$/.test(e.nome)).map(e => e.dados.toString('utf8')).join(''); assert.doesNotMatch(t2, /O magnésio auxilia/);
});

test('adequação: ajustes pedidos pelo cliente (conservação, advertência, tabela IN 75 no slide 12, origem, designação e peso editáveis)', () => {
  const buf = S.gerarAdequacao({ produto: 'Pré Treino', empresa: 'Nutre Vida', form, limites: {}, producao: { capsPorFrasco: 60, rtNoRotulo: true, advGrupos: true, advTexto: 'Texto X do rótulo', conservacao: 'Manter a 25 °C', designacao: 'Suplemento alimentar em pó', pesoLiquido: '300' }, corante: false, alegacoes: {} });
  const sl = n => arq(buf, `ppt/slides/slide${n}.xml`), todo = lerZip(buf).filter(e => /^ppt\/slides\/slide\d+\.xml$/.test(e.nome)).map(e => e.dados.toString('utf8')).join('');
  assert.equal(lerZip(buf).filter(e => /^ppt\/slides\/slide\d+\.xml$/.test(e.nome)).length, 17);
  assert.match(sl(9), /Manter a 25 °C/); assert.match(sl(10), /Texto X do rótulo/); assert.match(sl(2), /SUPLEMENTO ALIMENTAR EM PÓ/); assert.match(sl(3), /Peso Líquido: 300g/);
  assert.match(sl(12), /INFORMAÇÃO NUTRICIONAL/); assert.match(sl(12), /Valor energético \(kcal = kJ\)/); assert.match(sl(12), /Fibra alimentar/); assert.match(sl(12), /Ingredientes:/);
  assert.match(sl(14), /\[INFORMAR RAZÃO SOCIAL/); assert.doesNotMatch(sl(14), /15\.652\.740/); assert.match(todo, /responsável técnico/);
});

test('ordem de produção: perda do pó entra como percentual (13 → 13%, não 1300%)', () => {
  const x = arq(S.gerarOrdemProducao({ produto: 'P', lote: '1', frascos: 10, capsPorFrasco: 60, perdaPo: '13', itens: [{ nome: 'A', pesoG: 0.3 }], forma: 'capsula' }), 'xl/worksheets/sheet1.xml');
  assert.match(x, /<c r="D19"[^>]*><v>0\.13<\/v>/);
});

test('API: limites importados da legislação, dados do lote e geração dos três documentos', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-')), bitrix = { enabled: false, async call() { return { result: [] }; } }, fin = createFinStore(dir);
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, fin, store: { log() {} }, dir });
  const call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, { id: 'u', nome: 'Ana', admin: true })).json; };
  const n = await call('POST', '/suplementos/negocios', { titulo: 'Magnésio Teste', empresaId: '5' }), P = `/suplementos/negocios/${n.id}`;
  const det = await call('GET', P); assert.ok(Array.isArray(det.nutrientes) && det.nutrientes.includes('Tirosina') && det.nutrientes.includes('Vitamina C'), 'lista de nutrientes no negócio do suplemento');
  await assert.rejects(call('GET', `${P}/doc/ordem`), /formulação/);
  await call('PUT', `${P}/formulacao`, { forma: 'capsula', grupo: '19a', capsulasPorDose: '2', dosesPorDia: '1', itens: form.itens.map(x => ({ materiaPrima: x.materiaPrima, ativo: x.ativo || '', un: 'mg', qtd: x.qtd || '', teor: x.teor || '', massaMg: x.massaMg || '' })) });
  const imp = await call('POST', '/suplementos/limites/importar', { texto: 'nutriente;grupo;mín;máx;un;ref\nMagnésio ; 19a ; 60 ; 350 ; mg ; IN 28/2018, Anexo III e IV\nZinco ; xx ; 1 ; 2 ; mg ; teste' }); assert.equal(imp.importados, 1); assert.equal(imp.erros.length, 1);
  await call('PUT', `${P}/producao`, { lote: 'PA1', frascos: 10, capsPorFrasco: 60, capsula: { pesoMg: 97 }, extras: { 'Cloreto de magnésio hexaidratado': { cas: '7791-18-6', fabricante: 'INLAB' } } });
  const xl = await call('GET', `${P}/doc/ordem`); assert.match(xl.nome, /\.xlsx$/); assert.match(arq(Buffer.from(xl.dados, 'base64'), 'xl/worksheets/sheet1.xml'), /INLAB/);
  const me = await call('GET', `${P}/doc/memorial`); assert.match(arq(Buffer.from(me.dados, 'base64'), 'word/document.xml'), /IN 28\/2018, Anexo III e IV/); assert.ok(me.semLimite.length >= 0);
  const docs = (await call('GET', P)).documentos; assert.match(docs.find(x => x.nome === 'Ordem de produção').auto, /gerada no app/); assert.match(docs.find(x => x.nome === 'Memorial de cálculo').auto, /gerado no app/); assert.equal(docs.find(x => x.nome === 'Rótulo').auto, '');
  const ad = await call('GET', `${P}/doc/adequacao`); assert.match(ad.nome, /\.pptx$/);
  assert.match((await call('GET', P)).producao.lote, /PA1/);
});

test('suplementos: reconhece nomes digitados pela equipe na IN 28 e sugere nomes parecidos', () => {
  const N = require('../lib/normaIN28'), SUP = require('../lib/suplementosCalc');
  const casos = { 'Aminoácido L-tirosina': 'Tirosina', 'L-arginina': 'Arginina', 'Cafeína anidra': 'Cafeína', 'Beta alanina': 'Beta-alanina', 'Monohidrato de creatina': 'Creatina', 'Carnitina': 'L-Carnitina', 'DHA': 'EPA e DHA', 'GABA': 'Ácido gama aminobutírico (GABA)', 'Ácido ascórbico': 'Vitamina C', 'Cianocobalamina': 'Vitamina B12', 'Vitamina D3': 'Vitamina D', 'Vitamina B1': 'Tiamina', 'Whey protein': 'Proteínas', 'Magnésio quelato': 'Magnésio' };
  for (const [txt, nome] of Object.entries(casos)) assert.equal(N.resolver(txt), nome, txt);
  assert.equal(N.resolver('Ashwagandha'), null);
  const it = (a, q, u = 'mg') => ({ materiaPrima: a, ativo: a, un: u, qtd: q });
  const m = SUP.memorial({ forma: 'capsula', grupo: '19a', capsulasPorDose: 1, dosesPorDia: 1, capacidadeCapsulaMg: 5000, lote: 10, itens: [it('Aminoácido L-tirosina', 3), it('Monohidrato de creatina', 3000), it('Ashwagandha', 300), it('BCAA', 500)] }, N.comNorma({}));
  assert.ok(m.alertas.some(a => /L-tirosina: abaixo do mínimo de 262,5 mg\/dia.*fenilalanina não informada/.test(a)), 'tirosina abaixo do mínimo da norma');
  assert.ok(!m.alertas.some(a => /creatina/i.test(a)), 'creatina dentro do limite, sem alerta');
  assert.ok(m.alertas.some(a => /Ashwagandha: não encontrei/.test(a)) && m.alertas.some(a => /BCAA: informe leucina, isoleucina e valina/.test(a)));
});

test('suplementos: linha marcada como aditivo/excipiente não gera VDR nem limite de nutriente, mas entra na massa', () => {
  const N = require('../lib/normaIN28'), SUP = require('../lib/suplementosCalc');
  const base = { forma: 'sache', grupo: '19a', capsulasPorDose: 1, dosesPorDia: 1, lote: 10 };
  const f = tipo => SUP.memorial({ ...base, itens: [{ materiaPrima: 'Sucralose', ativo: 'Edulcorante', tipo, un: 'mg', qtd: 80 }, { materiaPrima: 'Isomaltulose', massaMg: 1575 }] }, N.comNorma({}));
  assert.ok(f('nutriente').alertas.some(a => /Edulcorante/.test(a)), 'como nutriente desconhecido, avisa');
  const m = f('aditivo'); assert.ok(!m.alertas.some(a => /Edulcorante/.test(a)), 'como aditivo, sem aviso de VDR/limite');
  assert.match(m.texto, /Edulcorante \[aditivo\]/); assert.equal(Math.round(m.massaTotalMgPorCapsula), 1655);
});

test('suplementos: nota viii/ix da IN 28 — o mínimo de fenilalanina+tirosina (e metionina+cisteína) vale para a soma', () => {
  const N = require('../lib/normaIN28'), SUP = require('../lib/suplementosCalc');
  const it = (a, q) => ({ materiaPrima: a, ativo: a, un: 'mg', qtd: q });
  const f = itens => ({ forma: 'capsula', grupo: '19a', capsulasPorDose: 1, dosesPorDia: 1, capacidadeCapsulaMg: 900, lote: 10, itens });
  const so = SUP.memorial(f([it('L-tirosina', 3)]), N.comNorma({}));
  assert.ok(so.alertas.some(a => /abaixo do mínimo de 262,5 mg\/dia.*SOMA de fenilalanina e tirosina.*fenilalanina não informada/.test(a)));
  assert.equal(SUP.memorial(f([it('L-tirosina', 100), it('L-fenilalanina', 200)]), N.comNorma({})).alertas.length, 0, '100 + 200 = 300 ≥ 262,5');
  assert.equal(SUP.memorial(f([it('L-tirosina', 300)]), N.comNorma({})).alertas.length, 0);
  const D = require('../lib/suplDocs'); assert.equal(D.calcular(f([it('L-tirosina', 100), it('L-fenilalanina', 200)]), {}).totais.every(t => t.status === 'OK'), true);
  assert.equal(D.calcular(f([it('L-tirosina', 3)]), {}).totais[0].status, 'ABAIXO');
});

test('memorial: sem nº de cápsulas na formulação, a ordem usa frascos × cápsulas por frasco do lote', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-')), bitrix = { enabled: false, async call() { return { result: [] }; } }, fin = createFinStore(dir);
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, fin, store: { log() {} }, dir });
  const call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, { id: 'u', nome: 'Ana', admin: true })).json; };
  const n = await call('POST', '/suplementos/negocios', { titulo: 'Creatina Teste', empresaId: '5' }), P = `/suplementos/negocios/${n.id}`;
  await call('PUT', `${P}/formulacao`, { forma: 'capsula', grupo: '19a', capsulasPorDose: '2', dosesPorDia: '1', lote: '', itens: [{ materiaPrima: 'Creatina monohidratada', ativo: 'Creatina', un: 'mg', qtd: '1500' }] });
  await call('PUT', `${P}/producao`, { lote: 'PA1', frascos: 10, capsPorFrasco: 60 });
  const r = await call('POST', `${P}/memorial`, {});
  assert.equal(r.memorial.ordem.length, 1); assert.equal(r.memorial.ordem[0].g, 900);   // 1500 mg × 600 cápsulas
});

test('gerar documentos: sugestões (datas, lote, validade, CAS) e reaproveitamento do último lote da mesma empresa', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-')), bitrix = { enabled: false, async call() { return { result: [] }; } }, fin = createFinStore(dir);
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, fin, store: { log() {} }, dir });
  const call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, { id: 'u', nome: 'Ana', admin: true })).json; };
  const frm = { forma: 'capsula', grupo: '19a', capsulasPorDose: '2', dosesPorDia: '1', lote: '1200', itens: [{ materiaPrima: 'Creatina monohidratada', ativo: 'Creatina', un: 'mg', qtd: '1500' }, { materiaPrima: 'Dióxido de titânio', tipo: 'aditivo', un: 'mg', qtd: '' , massaMg: '5' }] };
  const a = await call('POST', '/suplementos/negocios', { titulo: 'Primeiro lote', empresaId: '7' }), b = await call('POST', '/suplementos/negocios', { titulo: 'Segundo lote', empresaId: '7' });
  await call('PUT', `/suplementos/negocios/${a.id}/formulacao`, frm);
  await call('PUT', `/suplementos/negocios/${a.id}/producao`, { lote: 'PA1', capsPorFrasco: 60, fornecedor: 'cliente', perdaPo: '0,02', capsula: { nome: 'Cápsula vegetal', pesoMg: '96', fabricante: 'Capsugel' }, embalagens: 'POTE\nTAMPA', extras: { 'Creatina monohidratada': { fabricante: 'Creapure', comp: 'kcal=0' } } });
  await call('PUT', `/suplementos/negocios/${b.id}/formulacao`, frm);
  const ef = (await call('GET', `/suplementos/negocios/${b.id}`)).producaoEf, ch = k => require('../lib/suplDocs').chave(k);
  assert.match(ef.fabricacao, /^\d{4}-\d\d-\d\d$/); assert.equal(ef.entrada, ef.fabricacao); assert.equal(ef.lote, 'PA' + ef.fabricacao.split('-').reverse().join(''));
  assert.ok(ef.validade > ef.fabricacao && ef.validade.slice(0, 4) >= ef.fabricacao.slice(0, 4));
  assert.equal(ef.fornecedor, 'cliente'); assert.equal(ef.capsula.nome, 'Cápsula vegetal'); assert.equal(ef.capsula.fabricante, 'Capsugel'); assert.deepEqual(ef.embalagens, ['POTE', 'TAMPA']); assert.equal(ef.perdaPo, '0,02');
  assert.equal(ef.extras[ch('Creatina monohidratada')].fabricante, 'Creapure'); assert.equal(ef.extras[ch('Creatina monohidratada')].cas, '6020-87-7'); assert.equal(ef.corante, true);
  assert.equal((await call('GET', `/suplementos/negocios/${b.id}`)).producao, null);   // nada é gravado até a equipe salvar
});

test('logotipo do cliente: guardado por empresa e aplicado na ordem de produção e no relatório de cálculo', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-')), bitrix = { enabled: false, async call() { return { result: [] }; } }, fin = createFinStore(dir);
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, fin, store: { log() {} }, dir });
  const call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, { id: 'u', nome: 'Ana', admin: true })).json; };
  const logo = fs.readFileSync(path.join(__dirname, '..', 'modelos', 'lupa', 'acucAdic-horizontal.png')).toString('base64');
  const a = await call('POST', '/suplementos/negocios', { titulo: 'Produto A', empresaId: '9' }), b = await call('POST', '/suplementos/negocios', { titulo: 'Produto B', empresaId: '9' });
  const frm = { forma: 'capsula', grupo: '19a', capsulasPorDose: '1', dosesPorDia: '1', lote: '100', itens: [{ materiaPrima: 'Taurina', ativo: 'Taurina', un: 'mg', qtd: '500' }] };
  for (const x of [a, b]) await call('PUT', `/suplementos/negocios/${x.id}/formulacao`, frm);
  assert.equal((await call('GET', `/suplementos/negocios/${a.id}`)).temLogo, false);
  await call('PUT', `/suplementos/negocios/${a.id}/producao`, { logo: 'data:image/png;base64,' + logo });
  assert.equal((await call('GET', `/suplementos/negocios/${b.id}`)).temLogo, true);   // outro produto do mesmo cliente já vem com o logotipo
  const tem = async (id, tipo, parte) => { const g = await call('GET', `/suplementos/negocios/${id}/doc/${tipo}`); return lerZip(Buffer.from(g.dados, 'base64')).some(e => e.nome === parte); };
  assert.ok(await tem(b.id, 'memorial', 'word/media/logo_cliente.png')); assert.ok(await tem(b.id, 'ordem', 'xl/media/logo_cliente.png'));
  await call('PUT', `/suplementos/negocios/${b.id}/producao`, { logoRemover: true });
  assert.equal(await tem(b.id, 'memorial', 'word/media/logo_cliente.png'), false);
  await assert.rejects(call('PUT', `/suplementos/negocios/${b.id}/producao`, { logo: 'data:image/png;base64,' + Buffer.from('nao e imagem').toString('base64') }), /PNG ou JPG/);
});

test('Links e pastas: anexar, baixar e remover PDF em qualquer processo', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-')), bitrix = { enabled: false, async call() { return { result: [] }; } }, fin = createFinStore(dir);
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, fin, store: { log() {} }, dir });
  const call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); const r = await api.handle(m, u.pathname, u, async () => b || {}, { id: 'u', nome: 'Ana', admin: true }); return r.json; };
  const n = await call('POST', '/suplementos/negocios', { titulo: 'Produto Teste', empresaId: '5' }), B = `/suplementos/negocios/${n.id}`;
  const pdf = Buffer.from('%PDF-1.4\n%teste\n'), r = await call('POST', B + '/arquivo', { nome: 'Alvará', dados: pdf.toString('base64') });
  const l = r.links.find(x => x.aid); assert.ok(l); assert.equal(l.nome, 'Alvará');
  const g = await call('GET', `${B}/arquivo/${l.aid}`); assert.equal(Buffer.from(g.__file ? g.__file.dados : g.dados, 'base64').toString(), pdf.toString());
  await assert.rejects(() => call('POST', B + '/arquivo', { dados: Buffer.from('não é pdf').toString('base64') }), /PDF/);
  const r2 = await call('DELETE', `${B}/link/${r.links.indexOf(l)}`); assert.equal(r2.links.length, 0);
});
