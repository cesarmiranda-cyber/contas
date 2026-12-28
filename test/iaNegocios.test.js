'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const B = require('../lib/boleto'), N = require('../lib/iaNegocios'), M = require('../lib/iaManuais'), { criarZip, lerZip } = require('../lib/zip');
const H = '2026-12-28', CNPJ = '11222333000181', OUTRO = '11444777000161';
// monta uma linha digitável válida a partir do valor e do fator
function linha(fator, valor) {
  const livre = '1234567890123456789012345', v = String(Math.round(valor * 100)).padStart(10, '0'), cod = '3419' + fator + v + livre, dv = B.dvBoleto(cod), c1 = '3419' + livre.slice(0, 5), c2 = livre.slice(5, 15), c3 = livre.slice(15);
  return `${c1}${B.mod10(c1)}${c2}${B.mod10(c2)}${c3}${B.mod10(c3)}${dv}${fator}${v}`;
}
const fatorDe = iso => String(1000 + Math.round((Date.parse(iso) - Date.parse('2025-02-22')) / 864e5));

test('boleto: valor e vencimento saem do código; dígito errado é recusado; fator novo e antigo', () => {
  const l = linha(fatorDe('2027-01-10'), 1234.56), r = B.lerLinha(l, H); assert.deepEqual([r.valor, r.vencimento, r.banco], [1234.56, '2027-01-10', '341']);
  assert.equal(B.lerLinha(l.slice(0, 40) + (l[40] === '9' ? '0' : '9') + l.slice(41), H), null); assert.equal(B.lerLinha('123', H), null);
  assert.equal(B.vencimentoDe('1000', H), '2025-02-22'); assert.equal(B.vencimentoDe('9999', H), '2025-02-21'); assert.equal(B.vencimentoDe('0000', H), '');
  // exemplo público do manual do Itaú/FEBRABAN: 1º campo com DV por módulo 10
  assert.equal(B.mod10('341911012'), 1);
});
test('conta de consumo (48 dígitos): confere e tira o valor', () => {
  const corpo = '836' + '00000012345' + '0'.repeat(29), d = B.mod10(corpo), cod = corpo.slice(0, 3) + d + corpo.slice(3); assert.equal(cod.length, 44);
  const l = [0, 11, 22, 33].map(i => cod.slice(i, i + 11)).map(b => b + B.mod10(b)).join(''), r = B.lerLinha(l, H); assert.equal(r.valor, 123.45); assert.equal(r.tipo, 'consumo');
});
const ctxFin = { cats: ['Aluguel', 'Energia'], empresas: [{ id: 'e1', cnpj: CNPJ }], fornecedores: [{ id: 'f1', nome: 'Imobiliária Sol', doc: OUTRO }], pagar: [], hoje: H, fonte: '' };
test('financeiro: código manda no valor, avisa CNPJ trocado, pagador, duplicado e código inválido', () => {
  const l = linha(fatorDe('2027-01-10'), 900), d = { tipo: 'boleto', emitente: 'Imobiliaria Sol', cnpjEmitente: OUTRO, cnpjPagador: CNPJ, descricao: 'Aluguel de janeiro', numero: '77', vencimento: '2027-01-10', valor: '1.900,00', linhaDigitavel: l, categoria: 1 };
  let r = N.montaFin(d, ctxFin); assert.equal(r.valor, 900); assert.ok(r.alertas.some(a => /diferente do valor do código/.test(a))); assert.deepEqual([r.empresaId, r.fornecedorId, r.categoria, r.codigoConferido], ['e1', 'f1', 'Aluguel', true]);
  r = N.montaFin({ ...d, cnpjEmitente: '11222333000181', cnpjPagador: OUTRO, valor: '900,00' }, ctxFin); assert.ok(r.alertas.some(a => /ATENÇÃO.*CNPJ/.test(a))); assert.ok(r.alertas.some(a => /pagador/.test(a)));
  r = N.montaFin(d, { ...ctxFin, pagar: [{ status: 'aberta', codigoBarras: l, valor: 900, venc: '2027-01-10', descricao: 'Aluguel' }] }); assert.equal(r.duplicado, true);
  r = N.montaFin({ ...d, linhaDigitavel: '1'.repeat(47) }, ctxFin); assert.equal(r.linhaDigitavel, ''); assert.ok(r.alertas.some(a => /não passou/.test(a)));
  assert.equal(N.montaFin({ tipo: 'recibo', categoria: 0 }, ctxFin).valor, 0);
});
test('valores e datas em português', () => { assert.equal(N.valor('R$ 1.234,56'), 1234.56); assert.equal(N.valor('1234.5'), 1234.5); assert.equal(N.valor('1.500'), 1500); assert.equal(N.valor(''), 0); assert.equal(N.data('31/02/2026'), ''); assert.equal(N.data('05/03/2026'), '2026-03-05'); });

const itens = [['Licença sanitária', 'Está dentro da validade?'], ['Licença sanitária', 'Razão social conforme CNPJ'], ['ASO', 'Foi feito em data não superior a um ano']].map(([tipo, nome]) => ({ tipo, nome, chave: `${tipo} › ${nome}` }));
test('BK: validade, prazo e CNPJ são regra, não opinião da IA', () => {
  const c = { tipos: ['Licença sanitária', 'ASO'], itens, unidade: { cnpj: CNPJ }, hoje: H, fonte: 'Licença válida até 10/01/2026 emitida em 10/01/2025 CNPJ 11.444.777/0001-61' };
  let r = N.montaBk({ tipo: 1, validade: '2026-01-10', emissao: '2025-01-10', cnpj: OUTRO, itens: [{ n: 1, situacao: 'atende' }, { n: 2, situacao: 'atende' }], exigencias: [] }, c);
  assert.deepEqual(r.itens.map(i => i.situacao), ['nao_atende', 'nao_atende']); assert.ok(r.alertas.some(a => /vencido/.test(a)) && r.alertas.some(a => /diferente do CNPJ/.test(a)) && !r.alertas.some(a => /Não achei/.test(a)));
  r = N.montaBk({ tipo: 2, emissao: '2026-03-01', itens: [], exigencias: ['x'] }, { ...c, fonte: '' }); assert.equal(r.itens.length, 1); assert.equal(r.itens[0].situacao, 'atende'); assert.ok(r.alertas.some(a => /imagem/.test(a)));
  r = N.montaBk({ tipo: 0, itens: [{ n: 1, situacao: 'atende' }] }, c); assert.equal(r.itens.length, 0);
});
test('mensagem: marcador vira valor; número inventado e marcador esquecido são apontados', () => {
  const v = { '[VALOR]': 'R$ 900,00', '[VENCIMENTO]': '10/12/2026' }; let r = N.montaMsg({ assunto: 'Lembrete', mensagem: 'Olá! Valor [VALOR], venceu em [VENCIMENTO].' }, { valores: v, obrigatorias: Object.keys(v) }); assert.match(r.mensagem, /R\$ 900,00, venceu em 10\/12\/2026/); assert.deepEqual(r.conferir, []);
  r = N.montaMsg({ assunto: '', mensagem: 'Pague [VALOR] e ganhe 15% até [DATA].' }, { valores: v, obrigatorias: Object.keys(v) }); assert.equal(r.conferir.length, 3); assert.throws(() => N.montaMsg({}, {}), /não escreveu/);
});
test('conciliação: só aceita lançamento do lado certo, valor próximo e uma vez', () => {
  const linhas = [{ id: 'l1', data: H, valor: -105, descricao: 'PIX SOL' }, { id: 'l2', data: H, valor: -100, descricao: 'PIX SOL' }, { id: 'l3', data: H, valor: 100, descricao: 'TED' }, { id: 'l4', data: H, valor: -30, descricao: 'TARIFA' }], lancs = [{ id: 'p1', tipo: 'pagar', valor: 100, venc: H, descricao: 'Aluguel' }], cats = [{ nome: 'Tarifas', tipo: 'despesa' }];
  const r = N.montaConc({ linhas: [{ n: 1, lancamento: 1 }, { n: 2, lancamento: 1, categoria: 0 }, { n: 3, lancamento: 1, categoria: 1, titulo: 'Recebido' }, { n: 4, lancamento: 0, categoria: 1, titulo: 'Tarifa' }, { n: 9, lancamento: 1 }] }, { linhas, lancs, cats });
  assert.deepEqual(r.map(x => [x.linhaId, x.lancId || 'novo', x.diferenca ?? x.categoria]), [['l1', 'p1', 5], ['l3', 'novo', ''], ['l4', 'novo', 'Tarifas']]);
});
test('contrato: calcula o fim pelo prazo e avisa CNPJ de outro cliente', () => {
  const c = { tipos: [['consultoria', 'Contrato de consultoria']], cliente: { cnpj: CNPJ }, fonte: '', hoje: H }, r = N.montaCtr({ cnpj: OUTRO, inicio: '2026-01-31', prazoMeses: 12, valorMensal: 'R$ 1.500,00', tipo: 1, reajuste: 'IPCA anual' }, c);
  assert.deepEqual([r.fim, r.valor, r.tipo], ['2027-01-30', 1500, 'consultoria']); assert.match(r.condicoes, /IPCA/); assert.ok(r.alertas.some(a => /calculado/.test(a)) && r.alertas.some(a => /ATENÇÃO/.test(a)));
});
test('risco: soma sinais por regra', () => {
  assert.equal(N.risco({ contratoSituacao: { estado: 'vencido', dias: -3 } }, { atraso: 1 }, H).nivel, 'alto'); assert.equal(N.risco({ contratoSituacao: { estado: 'ok' } }, {}, H).nivel, ''); assert.equal(N.risco({}, { temAgenda: false, ultima: '2026-01-01' }, H).nivel, '');
});

// ---------- manuais ----------
const P = (...r) => `<w:p>${r.map(([t, b]) => `<w:r>${b ? '<w:rPr><w:b/><w:sz w:val="20"/></w:rPr>' : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`).join('')}</w:p>`;
const doc = (corpo, cab = '') => criarZip([{ nome: 'word/document.xml', dados: Buffer.from(`<w:document><w:body>${corpo}</w:body></w:document>`) }, ...(cab ? [{ nome: 'word/header1.xml', dados: Buffer.from(`<w:hdr>${cab}</w:hdr>`) }] : []), { nome: 'word/media/x.png', dados: Buffer.from('img') }]);
const xmlDe = (b, n = 'word/document.xml') => lerZip(b).find(e => e.nome === n).dados.toString();
test('Word: troca só o que mudou, mantém negrito, marca em amarelo e repete no cabeçalho', () => {
  const b = doc(P(['Empresa: ', 1], ['Padaria Velha &amp; Cia', 0]) + P(['Cocção a 70 °C', 0]) + '<w:p><w:r><w:txbxContent>' + P(['Dentro da caixa', 0]) + '</w:txbxContent></w:r></w:p>', P(['Empresa: ', 1], ['Padaria Velha &amp; Cia', 0]));
  assert.deepEqual(M.paragrafos(b), ['Empresa: Padaria Velha & Cia', 'Cocção a 70 °C', 'Dentro da caixa']);
  const n = M.aplica(b, [{ de: 'Empresa: Padaria Velha & Cia', para: 'Empresa: Bistrô <Novo>' }, { de: 'Dentro da caixa', para: 'Fora da caixa' }]), x = xmlDe(n);
  assert.match(x, /<w:b\/><w:sz w:val="20"\/><\/w:rPr><w:t xml:space="preserve">Empresa: <\/w:t>/); assert.match(x, /highlight w:val="yellow"\/><\/w:rPr><w:t xml:space="preserve">Bistrô &lt;Novo&gt;/); assert.match(xmlDe(n, 'word/header1.xml'), /Bistrô/); assert.deepEqual(M.paragrafos(n), ['Empresa: Bistrô <Novo>', 'Cocção a 70 °C', 'Fora da caixa']); assert.equal(xmlDe(n, 'word/media/x.png'), 'img');
});
test('Word: qualquer troca devolve exatamente o texto pedido (várias partes no parágrafo)', () => {
  const ps = ['abc', 'def', 'ghi'], de = 'abcdefghi'; for (const para of ['abcXdefghi', 'defghi', 'abcdefghiZ', 'Zabcdefghi', 'abghi', 'xyz', 'abcdefdefghi', 'aghi', 'abcdefghighi']) assert.deepEqual(M.paragrafos(M.aplica(doc(P(...ps.map((t, i) => [t, i % 2]))), [{ de, para }])), [para]);
});
test('adaptação: número novo e parâmetro retirado são apontados; parágrafo inexistente é ignorado', () => {
  const r = M.montaAdapta({ mudancas: [{ n: 1, novo: 'Cozinhar a 60 °C', motivo: 'x' }, { n: 2, novo: 'Bistrô Novo', motivo: 'nome' }, { n: 99, novo: 'z' }], faltas: ['Tem coifa?', ''] }, { paras: [[1, 'Cozinhar a 70 °C'], [2, 'Padaria Velha']], dados: 'Nome: Bistrô Novo' });
  assert.equal(r.trocas.length, 2); assert.match(r.trocas[0].conferir, /número novo: 60.*saiu: 70/); assert.equal(r.trocas[1].conferir, ''); assert.deepEqual(r.faltas, ['Tem coifa?']);
});
test('do zero: seção vazia ou com número sem origem fica marcada', () => { const r = M.montaSec({ secoes: [{ n: 1, texto: 'Manter abaixo de 5 °C' }, { n: 2, texto: 'Diluir 250 ppm' }] }, { secoes: [[1, 'A'], [2, 'B'], [3, 'C']], dados: '', legislacao: '', servico: true }); assert.deepEqual(r.secoes.map(x => !!x.conferir), [false, true, true]); });
test('conferência: ponto por completar, outro cliente e CNPJ alheio', () => {
  const r = M.confereRegras(['Manual do Bistrô Novo', 'Atende a Padaria Velha Ltda, CNPJ 11.444.777/0001-61', 'Telefone [COMPLETAR: telefone]'], { cliente: { nome: 'Bistrô Novo', cnpj: CNPJ }, outros: ['Padaria Velha Ltda', 'Mercado C'] }); assert.equal(r.filter(x => x.nivel === 'erro').length, 2); assert.equal(r.filter(x => x.nivel === 'aviso').length, 2);
  assert.deepEqual(M.montaConf({ problemas: [{ trecho: 'usa câmara fria', problema: 'não tem' }, { trecho: 'inventado', problema: 'x' }] }, 'O local usa câmara fria.').length, 1);
});
