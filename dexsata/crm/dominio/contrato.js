'use strict';
// CRM DEXSATA — contrato de honorários em Word a partir do modelo do escritório (D.contrato).
// O modelo é um .docx guardado em Acervo/Modelos de peça/Contratos, com campos entre chaves duplas: {{cliente}}, {{cpf}}… O CRM troca
// os campos e guarda o contrato em "Peças do escritório", na pasta do caso. O texto do contrato é sempre o do escritório: campo sem dado
// vira uma linha para preencher à mão, e campo que o CRM não conhece fica como está (os dois são avisados).
const zlib = require('node:zlib');
const IDS = require('../../bitrix/ids.json');
const R = require('../../lib/regras');
const B = require('./base');
const S = () => require('./servicos');
const { Erro } = B;

const CLASSE = 'Modelos de peça', PASTA = 'Contratos', NOME = 'Contrato de honorários.docx', LINHA = '____________________';
const MAX_XML = 20 * 1024 * 1024;
const CAMPOS = Object.freeze({
  cliente: 'Nome do cliente', cpf: 'CPF', telefone: 'Telefone', email: 'E-mail', nacionalidade: 'Nacionalidade', estado_civil: 'Estado civil', profissao: 'Profissão', rg: 'RG', endereco: 'Endereço',
  numero: 'Número do caso', reclamada: 'Reclamada', vinculo: 'Vínculo e cargo', periodo: 'Período trabalhado', pedidos: 'Tipos de pedido', honorarios: 'Honorários (%)', data: 'Data por extenso',
});
// O que não existe no Bitrix24: quem gera digita na hora, e só vai para o documento.
const DIGITADOS = Object.freeze(['nacionalidade', 'estado_civil', 'profissao', 'rg', 'endereco']);
const chaveDe = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/[\s-]+/g, '_');

// ---------- .docx (zip) ----------
const RUIM = 'O modelo não abriu como documento do Word. Salve de novo em .docx e envie outra vez.';
function abrirZip(b) {
  let fim = -1;
  for (let i = b.length - 22; i >= 0 && i >= b.length - 65557; i--) if (b.readUInt32LE(i) === 0x06054b50) { fim = i; break; }
  if (fim < 0) throw new Erro(400, RUIM);
  const n = b.readUInt16LE(fim + 10), itens = [];
  let p = b.readUInt32LE(fim + 16);
  try {
    for (let i = 0; i < n; i++) {
      if (b.readUInt32LE(p) !== 0x02014b50) throw new Error('diretório');
      const metodo = b.readUInt16LE(p + 10), crc = b.readUInt32LE(p + 16), tam = b.readUInt32LE(p + 20), inteiro = b.readUInt32LE(p + 24);
      const ln = b.readUInt16LE(p + 28), lx = b.readUInt16LE(p + 30), lc = b.readUInt16LE(p + 32), local = b.readUInt32LE(p + 42);
      const nome = b.subarray(p + 46, p + 46 + ln).toString('utf8'), ini = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
      if (![0, 8].includes(metodo) || ini + tam > b.length) throw new Error('item');
      itens.push({ nome, metodo, crc, inteiro, dados: b.subarray(ini, ini + tam) });
      p += 46 + ln + lx + lc;
    }
  } catch { throw new Erro(400, RUIM); }
  return itens;
}
function lerItem(i) {
  try { return (i.metodo === 8 ? zlib.inflateRawSync(i.dados, { maxOutputLength: MAX_XML }) : i.dados).toString('utf8'); } catch { throw new Erro(400, RUIM); }
}
function novoItem(nome, texto) {
  const b = Buffer.from(texto, 'utf8');
  return { nome, metodo: 8, crc: zlib.crc32(b) >>> 0, inteiro: b.length, dados: zlib.deflateRawSync(b) };
}
function fecharZip(itens) {
  const partes = [], centrais = [];
  let pos = 0;
  for (const i of itens) {
    const nome = Buffer.from(i.nome, 'utf8'), l = Buffer.alloc(30), c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(0x0800, 6); l.writeUInt16LE(i.metodo, 8); l.writeUInt16LE(0x21, 12);
    l.writeUInt32LE(i.crc, 14); l.writeUInt32LE(i.dados.length, 18); l.writeUInt32LE(i.inteiro, 22); l.writeUInt16LE(nome.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(i.metodo, 10); c.writeUInt16LE(0x21, 14);
    c.writeUInt32LE(i.crc, 16); c.writeUInt32LE(i.dados.length, 20); c.writeUInt32LE(i.inteiro, 24); c.writeUInt16LE(nome.length, 28); c.writeUInt32LE(pos, 42);
    partes.push(l, nome, i.dados); centrais.push(c, nome);
    pos += 30 + nome.length + i.dados.length;
  }
  const dir = Buffer.concat(centrais), fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(itens.length, 8); fim.writeUInt16LE(itens.length, 10); fim.writeUInt32LE(dir.length, 12); fim.writeUInt32LE(pos, 16);
  return Buffer.concat([...partes, dir, fim]);
}

// ---------- os campos dentro do texto do Word ----------
const COM_TEXTO = /^word\/(document|header\d*|footer\d*)\.xml$/;
const deXml = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const paraXml = (t) => String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// O Word parte um campo em vários pedaços (<w:t>) quando a pessoa edita no meio dele. Junta-se o texto do parágrafo, acha-se o campo
// e troca-se só o trecho dele: o valor entra no pedaço em que o campo começa, com a formatação de lá.
function trocarNoParagrafo(xml, valorDe) {
  const pedacos = [...xml.matchAll(/<w:t(?:\s[^<>]*)?>([^<]*)<\/w:t>/g)].map((m) => ({ ini: m.index, fim: m.index + m[0].length, texto: deXml(m[1]), tam: deXml(m[1]).length }));
  const tudo = pedacos.map((p) => p.texto).join('');
  const achados = [...tudo.matchAll(/\{\{([^{}]{1,60})\}\}/g)];
  if (!achados.length) return xml;
  if (achados.length > 300) throw new Erro(400, 'O modelo tem campos demais num parágrafo só.');
  let mexeu = false;
  for (const m of achados.reverse()) {
    const valor = valorDe(chaveDe(m[1]), m[1].trim());
    if (valor === null) continue;
    mexeu = true;
    const de = m.index, ate = m.index + m[0].length;
    let pos = 0, posto = false;
    for (const p of pedacos) {
      // posições do texto original: a troca vem de trás para a frente, então o que está antes do campo ainda não mudou
      const i = Math.max(de - pos, 0), f = Math.min(ate - pos, p.tam);
      pos += p.tam;
      if (i >= f) continue;
      p.texto = p.texto.slice(0, i) + (posto ? '' : valor) + p.texto.slice(f);
      posto = true;
    }
  }
  if (!mexeu) return xml;
  let saida = '', em = 0;
  for (const p of pedacos) { saida += `${xml.slice(em, p.ini)}<w:t xml:space="preserve">${paraXml(p.texto)}</w:t>`; em = p.fim; }
  return saida + xml.slice(em);
}
// Parágrafo por parágrafo, numa passada só: um arquivo com milhares de parágrafos abertos e nunca fechados não prende o servidor.
function porParagrafo(xml, fn) {
  const partes = [], abre = /<w:p[ >]/g;
  let em = 0;
  for (let m = abre.exec(xml); m; m = abre.exec(xml)) {
    const fim = xml.indexOf('</w:p>', m.index);
    if (fim < 0) break;
    partes.push(xml.slice(em, m.index), fn(xml.slice(m.index, fim + 6)));
    em = abre.lastIndex = fim + 6;
  }
  return partes.join('') + xml.slice(em);
}
function preencher(bytes, valorDe) {
  const itens = abrirZip(bytes), comTexto = itens.filter((i) => COM_TEXTO.test(i.nome));
  let lido = 0;
  if (itens.length > 2000 || comTexto.length > 20) throw new Erro(400, RUIM);
  if (!itens.some((i) => i.nome === 'word/document.xml')) throw new Erro(400, RUIM);
  return fecharZip(itens.map((i) => {
    if (!COM_TEXTO.test(i.nome)) return i;
    const xml = lerItem(i);
    if ((lido += xml.length) > 2 * MAX_XML) throw new Erro(400, RUIM);
    const novo = porParagrafo(xml, (p) => trocarNoParagrafo(p, valorDe));
    return novo === xml ? i : novoItem(i.nome, novo);
  }));
}
function camposDoModelo(bytes) {
  const conhecidos = new Set(), estranhos = new Set();
  preencher(bytes, (chave, bruto) => { (Object.hasOwn(CAMPOS, chave) ? conhecidos : estranhos).add(Object.hasOwn(CAMPOS, chave) ? chave : bruto); return null; });
  return { conhecidos: [...conhecidos], estranhos: [...estranhos] };
}

// ---------- o modelo ----------
const maisNovo = (a, b) => String(b.em || '').localeCompare(String(a.em || '')) || b.id - a.id;
async function acharModelo(ctx) {
  const pasta = (await ctx.bx.filhos(IDS.drive[CLASSE])).find((f) => f.tipo === 'pasta' && f.nome === PASTA);
  if (!pasta) return null;
  return (await ctx.bx.filhos(pasta.id)).filter((f) => f.tipo === 'arquivo' && /\.docx$/i.test(f.nome)).sort(maisNovo)[0] || null;
}
async function enviarModelo(ctx, arquivo) {
  ctx.exige('acervo', 'editar');
  const a = B.word(arquivo && arquivo.nome, arquivo && arquivo.base64), c = camposDoModelo(Buffer.from(a.base64, 'base64'));
  if (!c.conhecidos.length) throw new Erro(400, 'O modelo não tem nenhum campo do CRM, como {{cliente}} ou {{cpf}}. Baixe o exemplo para ver os campos.');
  const f = await S().acervo.enviar(ctx, CLASSE, PASTA, NOME, a.base64);
  return { id: f.id, nome: f.nome, campos: c.conhecidos.map((k) => CAMPOS[k]), estranhos: c.estranhos };
}

// ---------- o contrato do caso ----------
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const extenso = (iso) => { const [a, m, d] = iso.split('-').map(Number); return `${d === 1 ? '1º' : d} de ${MESES[m - 1]} de ${a}`; };
const cpfBR = (v) => (/^\d{11}$/.test(v) ? v.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : v);
// gerar(ctx, d, caso, digitados) → { arquivo, faltam, estranhos }. d e caso já conferidos pelo módulo (D.casoPorId).
async function gerar(ctx, d, caso, digitados = {}) {
  const dito = {};
  for (const k of DIGITADOS) dito[k] = require('../dominio').texto(digitados[k], CAMPOS[k], { max: 200, linha: true });
  const modelo = await acharModelo(ctx);
  if (!modelo) throw new Erro(409, 'O escritório ainda não enviou o modelo do contrato. A diretoria ou a coordenação técnica envia em Funil trabalhista › Modelo do contrato.');
  const contato = Number(d.CONTACT_ID) ? (await ctx.bx.contatos([d.CONTACT_ID])).get(Number(d.CONTACT_ID)) : null;
  const valores = {
    cliente: (contato && contato.nome) || caso.cliente, cpf: cpfBR((contato && contato.cpf) || ''), telefone: contato && contato.telefone, email: contato && contato.email, ...dito,
    numero: caso.numero, reclamada: caso.trab.reclamada, vinculo: caso.trab.vinculo, periodo: caso.trab.periodo, pedidos: caso.trab.pedidos.join(', '),
    honorarios: String(S().param(ctx, 'honorarios_pct')).replace('.', ','), data: extenso(ctx.hoje()),
  };
  const faltam = new Set(), estranhos = new Set(), { bytes } = await ctx.bx.baixar(modelo.id);
  const pronto = preencher(Buffer.from(bytes), (chave, bruto) => {
    if (!Object.hasOwn(CAMPOS, chave)) { estranhos.add(bruto); return null; }
    if (valores[chave]) return String(valores[chave]);
    faltam.add(CAMPOS[chave]);
    return LINHA;
  });
  const arquivo = await S().arquivos.enviar(ctx, d, 'Peças do escritório', `Contrato de honorários - ${caso.numero || caso.id}.docx`, pronto.toString('base64'));
  ctx.auditar('contrato.gerar', `caso:${caso.id}`, { arquivo: arquivo.id, modelo: modelo.id, faltam: [...faltam] });
  return { arquivo, faltam: [...faltam], estranhos: [...estranhos] };
}

// Um ponto de partida só com os campos: as cláusulas são do escritório.
function exemplo() {
  const linhas = ['CONTRATO DE HONORÁRIOS ADVOCATÍCIOS', '[RASCUNHO: substitua os trechos entre colchetes pelo texto do escritório]',
    'CONTRATANTE: {{cliente}}, {{nacionalidade}}, {{estado_civil}}, {{profissao}}, RG {{rg}}, CPF {{cpf}}, residente em {{endereco}}, telefone {{telefone}}, e-mail {{email}}.',
    'CONTRATADO: [dados do escritório e dos advogados, com OAB]',
    'OBJETO: [texto do escritório] Reclamada: {{reclamada}}. Vínculo: {{vinculo}}, período {{periodo}}. Pedidos: {{pedidos}}.',
    'HONORÁRIOS: {{honorarios}}% [base de cálculo e condições do escritório]', '[demais cláusulas do escritório]',
    'Caso {{numero}}. [Cidade], {{data}}.', '______________________________', '{{cliente}}'];
  const p = linhas.map((l) => `<w:p><w:r><w:t xml:space="preserve">${paraXml(l)}</w:t></w:r></w:p>`).join(''), topo = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return fecharZip([
    novoItem('[Content_Types].xml', `${topo}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`),
    novoItem('_rels/.rels', `${topo}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
    novoItem('word/document.xml', `${topo}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${p}<w:sectPr/></w:body></w:document>`),
  ]);
}

module.exports = { contrato: { acharModelo, enviarModelo, gerar, exemplo, preencher, camposDoModelo, CAMPOS, DIGITADOS } };
