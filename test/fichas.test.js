'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const I = require('../lib/iaFichas'), P = require('../lib/fichaPreparo'), IAP = require('../lib/iaProcesso'), { ALERGENICOS: AL } = require('../lib/fichaTecnica'), { lerZip } = require('../lib/zip');
const { createDemandasApi } = require('../lib/demandasApi'), { createBxEmpresas, similar } = require('../lib/bxEmpresas'), { createBxFunil } = require('../lib/bxFunil');
const LEITE = AL[10], hoje = '2026-06-01', graves = o => I.conferir({ hoje, temLaudo: true, ...o }).filter(i => i.status === 'erro').map(i => i.id);

test('alergênicos: reconhece no texto, sem cair em parecidos, e respeita “pode conter” e “não contém”', () => {
  assert.deepEqual(I.achaAlerg('Farinha de trigo sarraceno, leite de coco, manteiga de cacau, noz-moscada'), []);
  assert.deepEqual(I.achaAlerg('leite de soja, extrato de malte, castanha de caju, castanha-do-pará'), ['Cevada', 'Soja', AL[13], AL[14]]);
  assert.deepEqual(I.lerAlergenicos('Contém leite e soja. Pode conter amendoim. Não contém ovos, trigo'), { Soja: 'sim', [LEITE]: 'sim', Amendoim: 'pode', Trigo: 'nao', Ovos: 'nao' });
  assert.deepEqual(I.lerAlergenicos('Nenhum'), {}); assert.deepEqual(I.lerAlergenicos('amendoim e soja', 'pode'), { Amendoim: 'pode', Soja: 'pode' });
});

test('questionário vira ficha: ordem dos ingredientes, pesos, validade, contato e alergênicos', () => {
  const q = I.deRespostas({ 'nome do produto': 'Bolo', 'ingredientes e quantidades (g)': 'Açúcar 200 g, Farinha de trigo 0,5 kg, leite 100g', 'alergenicos presentes (rdc 727/22)': 'Leite', 'alergenicos - observacoes (pode conter / tracos)': 'amendoim', 'peso liquido da embalagem': '1,5 kg', validade: '1 ano', sac: '(11) 4000-1234 sac@x.com.br', 'altura do palete': '1,20 m' }, true);
  assert.equal(q.campos.ingredientes, 'Farinha de trigo, Açúcar, leite'); assert.equal(q.campos.validadeMeses, '12'); assert.equal(q.campos.gluten, 'contem'); assert.equal(q.campos.empilhamento, '1,20 m'); assert.equal(q.campos.contatoEmail, 'sac@x.com.br');
  assert.deepEqual(q.pesos, [{ rotulo: 'Peso do pacote', valor: '1,5', un: 'kg' }]); assert.deepEqual(q.alergenicos, { [LEITE]: 'sim', Amendoim: 'pode', Trigo: 'sim' });
  assert.deepEqual(I.lerItens('1,5 kg de leite em pó; 3 ovos'), [{ nome: 'leite em pó', qtd: '1,5', un: 'kg' }, { nome: 'ovos', qtd: '3', un: 'un' }]);
  const a = I.respostasDoTexto('Recebido pelo formulário do site. Respostas adicionais: nome do produto: Pão modo de conservacao: Seco validade: 6 meses'); assert.deepEqual(a, { 'nome do produto': 'Pão', 'modo de conservacao': 'Seco', validade: '6 meses' }); assert.deepEqual(I.respostasDoTexto('validade: 6 meses'), {});
});

test('conferência: erro grave só no que é grave; liberação cai se a ficha mudar', () => {
  const F = { produto: 'Bolo', ingredientes: 'Farinha de trigo, leite', alergenicos: { Trigo: 'sim', [LEITE]: 'sim' }, gluten: 'contem', lactose: 'contem', laudoValidade: '2026-12-01' };
  assert.deepEqual(graves({ F }), []); assert.deepEqual(graves({ F: { ...F, gluten: 'nao' } }), ['gluten']); assert.deepEqual(graves({ F: { ...F, gluten: '' } }), ['gluten']);
  assert.deepEqual(graves({ F: { ...F, alergenicos: { Trigo: 'sim', [LEITE]: 'pode' } } }), ['alerg-ingr']); assert.deepEqual(graves({ F: { ...F, laudoValidade: '2026-05-31' } }), ['laudo']);
  assert.deepEqual(graves({ F: { ...F, declaracaoAlergenicos: 'ALÉRGICOS: CONTÉM TRIGO. CONTÉM GLÚTEN.' } }), ['declaracao']); assert.deepEqual(graves({ F: { ...F, declaracaoAlergenicos: 'CONTÉM TRIGO E LEITE. CONTÉM GLÚTEN.' } }), []);
  assert.deepEqual(graves({ F, Q: { alergenicos: { Amendoim: 'pode' } } }), ['questionario']); assert.deepEqual(graves({ F: { ...F, ingredientes: 'Açúcar, aroma de amendoim', alergenicos: {}, gluten: 'nao', lactose: 'nao' } }), []);
  const R = { rotulo: { em: '1', dados: { campos: { gluten: 'contem' }, alergenicos: { Trigo: 'sim', [LEITE]: 'sim', Soja: 'sim' } } } }; assert.deepEqual(graves({ F, leituras: R }), ['rotulo']);
  const L = { laudos: { m: { em: '1', dados: { laudo: { conclusao: 'atende', ensaios: [{ ensaio: 'E. coli', resultado: '500', limite: '10', atende: 'nao' }] } } } } }; assert.deepEqual(graves({ F, leituras: L }), ['laudo-res']);
  const Fe = { ...F, gluten: 'nao' }, e = I.conferir({ F: Fe, hoje, temLaudo: true })[0], lib = { gluten: { sig: e.sig, por: 'Ana', em: 'x', motivo: 'y' } }; assert.deepEqual(graves({ F: Fe, liberados: lib }), []); assert.deepEqual(graves({ F: { ...Fe, ingredientes: 'Farinha de trigo, leite, sal' }, liberados: lib }), ['gluten']);
});

test('leitura por IA: valida números e frases contra o texto e não inventa', () => {
  const fonte = 'Biscoito. Ingredientes: farinha de trigo, açúcar. ALÉRGICOS: CONTÉM TRIGO. Validade 6 meses. Peso líquido 200 g. ' + 'x '.repeat(80);
  const x = I.montaDoc({ tipo: 'rotulo', textos: { ingredientes: 'Ingredientes: farinha de trigo, açúcar', conservacao: 'n/a' }, alergenicos: [{ n: 1, situacao: 'contem', trecho: 'CONTÉM TRIGO' }, { n: 9, situacao: 'pode_conter', trecho: 'PODE CONTER AMENDOIM' }, { n: 99, situacao: 'contem', trecho: '' }], validade: '6', unidadeValidade: 'meses', pesos: [{ rotulo: 'Peso do pacote', valor: '250', un: 'g' }], nutricional: { por: 'so_porcao' } }, fonte);
  assert.equal(x.campos.ingredientes, 'farinha de trigo, açúcar'); assert.equal(x.campos.conservacao, undefined); assert.equal(x.campos.validadeMeses, '6'); assert.deepEqual(x.alergenicos, { Trigo: 'sim', Amendoim: 'pode' });
  assert.ok(x.conferir.some(c => /amendoim/.test(c)) && x.conferir.some(c => /250/.test(c)) && x.conferir.some(c => /porção/.test(c))); assert.equal(x.nutri, null);
  const q = I.montaDoc({ tipo: 'ficha', pesos: [{ rotulo: '', valor: '1,5 kg', un: 'g' }], validade: '8 meses', unidadeValidade: 'meses', nutricional: { por: '100g', porcao: '30 g', embalagem: '1 kg', energia: '452 kcal', carbo: '64 g', prot: '7,5', sodio: '310 mg' }, preparo: { itens: [{ nome: 'cenoura', qtd: '300 g', un: 'g' }, { nome: 'sal', qtd: 'a gosto', un: 'g' }] } }, '');
  assert.deepEqual(q.pesos, [{ rotulo: 'Peso do pacote', valor: '1,5', un: 'kg' }]); assert.equal(q.campos.validadeMeses, '8'); assert.deepEqual([q.nutri.porcao, q.nutri.embalagem, q.nutri.energia, q.nutri.v100], ['30', '1000', '452', { carbo: '64', prot: '7,5', sodio: '310' }]); assert.deepEqual(q.preparo.itens.map(i => i.qtd), ['300', '']);
  const un = I.montaDoc({ preparo: { itens: [{ nome: 'óleo', qtd: '200', un: 'g' }, { nome: 'sal', qtd: '5', un: 'g' }] } }, '200 ml de óleo, 5 g de sal'); assert.deepEqual(un.preparo.itens.map(i => i.un), ['mL', 'g']);
  const gl = I.montaDoc({ tipo: 'laudo', laudo: { laboratorio: 'L', ensaios: [{ tipo: 'fisicoquimica', ensaio: 'Glúten', resultado: '8500', limite: 'não aplicável', atende: 'nao' }] } }, ''); assert.equal(gl.laudo.ensaios[0].atende, ''); assert.match(gl.campos.analiseGluten, /8500/);
  assert.equal(I.montaDoc(null, '').tipo, 'outro');
  const l = I.montaDoc({ tipo: 'laudo', laudo: { laboratorio: 'Lab', emissao: '2026-02-31x', validade: '', conclusao: 'atende', ensaios: [{ tipo: 'microbiologica', ensaio: 'Salmonella', resultado: 'Presença', limite: 'Ausência', atende: 'nao' }] } }, ''); assert.ok(!/atende aos requisitos/.test(l.campos.micro)); assert.equal(l.campos.laudoValidade, undefined); assert.equal(l.laudo.emissao, '');
});

test('ficha de preparo: custo, porções, custo parcial marcado e Word', () => {
  const base = { produto: 'Bolo', rendimento: '1000', pesoPorcao: '100', itens: [{ nome: 'Farinha de trigo', liquido: '500', un: 'g', preco: '25,00', precoQtd: '5', precoUn: 'kg' }, { nome: 'Cenoura', bruto: '400', liquido: '320', un: 'g', preco: '6', precoUn: 'kg' }, { nome: 'Óleo', liquido: '200', un: 'mL', preco: '9', precoUn: 'L' }] };
  const c = P.calcular(base); assert.equal(c.total.toFixed(2), '6.70'); assert.equal(c.porcoes, 10); assert.equal(c.porPorcao.toFixed(2), '0.67'); assert.equal(c.itens[1].fc, 1.25); assert.equal(c.parcial, false);
  const p = P.calcular({ ...base, itens: [...base.itens, { nome: 'Sal', liquido: '5', un: 'g' }, { nome: 'Leite', liquido: '100', un: 'mL', preco: '5', precoUn: 'kg' }] }); assert.equal(p.parcial, true); assert.ok(p.avisos.some(a => /parcial/.test(a)) && p.avisos.some(a => /mesma medida/.test(a)));
  const doc = lerZip(P.gerar({ ...base, itens: p.itens.map(x => ({ nome: x.nome, liquido: String(x.liquido), un: x.un, preco: x.nome === 'Sal' ? '' : '5', precoUn: x.un === 'mL' ? 'L' : 'kg' })), modo: '1. Misturar\n2. Assar <180>' }).docx).find(e => e.nome === 'word/document.xml').dados.toString('utf8'); assert.match(doc, /Custo parcial/); assert.match(doc, /1\. {2}Misturar/); assert.match(doc, /&lt;180&gt;/); assert.match(doc, /Contém trigo, leite\./);
  assert.throws(() => P.gerar({ produto: 'X', itens: [] }), /ingrediente/); assert.throws(() => P.gerar({ itens: base.itens }), /nome/);
});

test('quadro: aponta sem empresa (com sugestão), repetidos e parados, sem misturar produtos diferentes', () => {
  const n = (id, titulo, o = {}) => ({ id, titulo, etapa: 'f1', empresaId: '', checklist: { feitos: 0 }, ...o }), emp = [{ id: '5', nome: 'Padaria Sol Nascente', cnpj: '' }, { id: '6', nome: 'Outra', cnpj: '11222333000181' }];
  const o = I.organizar([n('1', 'Ficha técnica — Sol Nascente', { paradoDias: 20 }), n('2', 'Cacau 30%', { empresaId: '5' }), n('3', 'Ficha Cacau 30%', { empresaId: '5' }), n('4', 'Cacau 70%', { empresaId: '5' }), n('5', 'Zzz'), n('6', 'Zzz', { etapa: 'f6' })], { empresas: emp, similar, aberto: x => x.etapa === 'f1', textoDe: id => (id === '5' ? 'Empresa não encontrada no Bitrix24: Zed 11222333000181' : '') });
  assert.deepEqual(o.semEmpresa.map(x => [x.id, x.sugestao && x.sugestao.id]), [['1', '5'], ['5', '6']]); assert.deepEqual(o.duplicados.map(g => g.map(x => x.id)), [['2', '3']]); assert.deepEqual(o.parados.map(x => x.id), ['1']);
});

test('fichas no app: formulário preenche a ficha, erro grave trava, liberar com justificativa, pendências e preparo', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fi-')), bitrix = { enabled: false, base: '', call: async () => ({ result: [] }) }; let resp = {};
  const ia = { pronto: () => true, json: async () => ({ dados: resp }) }, api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir, ia });
  const ana = { nome: 'Ana', perfil: 'admin' }, call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, ana)).json; };
  const tk = await call('POST', '/formulario/entrada/token', {}); const e = await api.entradaFormulario({ processo: 'fichas', respostas: { 'Nome do produto': 'Biscoito', 'Ingredientes e quantidades (g)': 'Farinha de trigo 100 g, açúcar 50 g', Validade: '6 meses' } }, tk.token), D = `/fichas/negocios/${e.id}`;
  let n = await call('GET', D); assert.equal(n.respostasCliente, 3); const f0 = await call('GET', `${D}/ficha-comercial`); assert.equal(f0.sugestao.campos.validadeMeses, '6'); assert.equal(f0.sugestao.alergenicos.Trigo, 'sim');
  await call('POST', `${D}/ficha-comercial`, { dados: { produto: 'Biscoito', ingredientes: 'Farinha de trigo, açúcar', gluten: 'nao', alergenicos: { Trigo: 'sim' } } });
  n = await call('GET', D); assert.equal(n.etapa, 'f4'); assert.equal(n.sugestao, null, 'com erro grave não aparece como pronto'); await assert.rejects(call('POST', `${D}/mover`, { etapa: 'f5' }), /erro grave.*glúten/i); await assert.rejects(call('POST', `${D}/cliente-aprovou`), /conferência/);
  await assert.rejects(call('POST', `${D}/liberar`, { item: 'gluten', motivo: 'ok' }), /justificativa/); n = await call('POST', `${D}/liberar`, { item: 'gluten', motivo: 'Trigo com glúten removido, laudo anexo' }); assert.equal(n.sugestao, null, 'sem revisão interna não aparece como pronto'); n = await call('POST', `${D}/aprovacao`, { decisao: 'aprovado' }); assert.equal(n.sugestao.etapa, 'f5'); assert.equal((await call('POST', `${D}/mover`, { etapa: 'f5' })).etapa, 'f5');
  resp = { tipo: 'rotulo', textos: {}, alergenicos: [{ n: 1, situacao: 'contem', trecho: '' }, { n: 9, situacao: 'contem', trecho: '' }] }; await call('POST', `${D}/ia/ler-doc`, { colado: 'rótulo', arquivo: 'r.pdf' }); n = await call('GET', D); assert.ok(n.conferenciaFicha.some(i => i.id === 'rotulo' && i.status === 'erro' && /amendoim/.test(i.nota)));
  n = await call('DELETE', `${D}/leitura/rotulo`); assert.ok(!n.conferenciaFicha.some(i => i.id === 'rotulo' && i.status === 'erro'));
  const pd = (await call('GET', `${D}/pendencias`)).itens.map(i => i.id); assert.ok(pd.includes('laudo') && pd.includes('nutri') && !pd.includes('ingredientes') && !pd.includes('questionario')); resp = null; const m = await call('POST', `${D}/ia/pendencias`, { ids: ['laudo'] }); assert.match(m.assunto, /Pendências da ficha técnica Biscoito/); assert.match(m.corpo, /1\. Enviar o laudo microbiológico/);
  const p = await call('POST', '/fichas/negocios', { titulo: 'Preparo bolo' }), PD = `/fichas/negocios/${p.id}`; await call('PUT', `${PD}/campos`, { tipoFicha: 'Ficha técnica de preparo' }); const g = await call('POST', `${PD}/preparo`, { dados: { produto: 'Bolo 50%', porcoes: '10', itens: [{ nome: 'Farinha', liquido: '1', un: 'kg', preco: '5', precoUn: 'kg' }] } });
  assert.match(g.nome, /preparo - Bolo 50 pct\.docx/); assert.equal(g.calculo.porPorcao, 0.5); n = await call('GET', PD); assert.equal(n.etapa, 'f4'); assert.ok(n.documentos.find(d => d.nome === 'Ficha técnica elaborada').auto); assert.equal((await call('GET', `${PD}/preparo`)).dados.itens[0].nome, 'Farinha');
  assert.equal(IAP.montaMensagem([{ id: 'x', texto: 'Enviar.' }], null, 'A').assunto, 'Pendências do suplemento A');
});

test('processo das fichas: não conclui sem ficha e aprovação, versão nova invalida a aprovação e voltar etapa é respeitado', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fi-')), bitrix = { enabled: false, base: '', call: async () => ({ result: [] }) };
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir }), call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, { nome: 'Ana' })).json; };
  const novo = async () => `/fichas/negocios/${(await call('POST', '/fichas/negocios', { titulo: 'Arroz' })).id}`, ficha = (D, o) => call('POST', `${D}/ficha-comercial`, { dados: { produto: 'Arroz', ingredientes: 'arroz', gluten: 'nao', ...o } }), mover = (D, etapa) => call('POST', `${D}/mover`, { etapa }), et = async D => (await call('GET', D)).etapa, salva = D => call('PUT', `${D}/campos`, { tipoFicha: 'Ficha técnica comercial' });
  let D = await novo(); await assert.rejects(call('POST', `${D}/cliente-aprovou`), /Ainda não há ficha/); await assert.rejects(mover(D, 'f5'), /Gere a ficha/); await assert.rejects(mover(D, 'f6'), /Gere a ficha/);
  await ficha(D); assert.equal(await et(D), 'f4'); await assert.rejects(mover(D, 'f6'), /Cliente aprovou/);
  await call('POST', `${D}/aprovacao`, { decisao: 'reprovado', nota: 'peso errado' }); await assert.rejects(mover(D, 'f5'), /peso errado/); await assert.rejects(call('POST', `${D}/cliente-aprovou`), /reprovou/); await new Promise(r => setTimeout(r, 5)); await ficha(D, { codigo: '1' }); await mover(D, 'f5');
  await ficha(D, { codigo: '1' }); assert.equal(await et(D), 'f5', 'gerar igual não muda nada'); await ficha(D, { codigo: '2' }); assert.equal(await et(D), 'f4', 'versão nova volta para a revisão');
  await call('POST', `${D}/cliente-aprovou`); assert.equal(await et(D), 'f6'); await assert.rejects(ficha(D, { codigo: '3' }), /concluído ou cancelado/); await mover(D, 'f4'); await salva(D); assert.equal(await et(D), 'f4', 'reaberto fica reaberto');
  await mover(D, 'f3'); await salva(D); assert.equal(await et(D), 'f3'); await ficha(D, { codigo: '4' }); assert.equal(await et(D), 'f4');
  await call('POST', `${D}/link`, { nome: 'Aprovação do cliente (e-mail)', url: 'https://x.com/a' }); assert.equal(await et(D), 'f6', 'e-mail de aprovação anexado conclui');
});

test('multas: ordem das etapas e defesa protocolada tira o cartão da Elaboração da defesa', async () => {
  const e = require('../lib/demandasApi').FUNIS.multas.etapas.map(z => z.id); assert.deepEqual(e, ['m1', 'm3', 'm2', 'm4', 'm8', 'm5', 'm6', 'm7']);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mu-')), bitrix = { enabled: false, base: '', call: async () => ({ result: [] }) };
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir }), call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, { nome: 'Ana' })).json; };
  const M = `/multas/negocios/${(await call('POST', '/multas/negocios', { titulo: 'Auto loja' })).id}`; await call('PUT', `${M}/campos`, { orgao: 'VISA', numeroAuto: '1', dataCiencia: '2026-12-01', prazoDias: '15' }); await call('POST', `${M}/link`, { nome: 'Auto de infração / notificação', url: 'https://x.com/a' }); const n = await call('POST', `${M}/mover`, { etapa: 'm8' }); assert.equal(n.etapaNome, 'Elaboração da defesa');
  await call('POST', `${M}/link`, { nome: 'Defesa protocolada (comprovante)', url: 'https://x.com/a' }); assert.equal((await call('GET', M)).etapa, 'm5');
});
