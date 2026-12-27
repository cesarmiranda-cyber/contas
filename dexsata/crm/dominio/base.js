'use strict';
// Ajudantes puros do domínio: formatos do Bitrix24, validação de arquivo, leitores do que a pessoa digita (texto, dinheiro,
// número CNJ), o pacote ZIP e constantes.
// Nada aqui fala com o Bitrix24 nem abre banco. Marcas e formatos são os do Portal do Parceiro (portal/bitrix.js):
// os dois apps leem os mesmos registros.
//
// Leitores da entrada (o módulo passa o que veio da tela; a recusa é Erro 400 com a mensagem para a pessoa):
//   texto(v, nome, { min = 0, max = 2000, linha = false }) → texto limpo, ou '' quando opcional e sem nada para ler
//   oQueSeLe(t) → só o que se lê do texto (é o que conta para o mínimo e para "mensagem em branco")
//   reais(v, nome, opcional = false) → número em reais, com centavos (null quando opcional e vazio)
//   cnj(v, nome = 'Número do processo') → '0000000-00.0000.0.00.0000', dígitos verificadores conferidos
// zip(arquivos, quando) → Buffer do pacote ZIP (sem compressão, nomes em UTF-8)
// zipPartes(arquivos, quando) → { partes, tamanho }: o mesmo pacote sem juntar, para o anexo em partes do núcleo
const zlib = require('node:zlib');
const IDS = require('../../bitrix/ids.json');

class Erro extends Error { constructor(status, mensagem) { super(mensagem); this.status = status; } }

const MARCA_DEXSATA = '[Para a parceira]', MARCA_PARCEIRA = '[Portal do Parceiro]';
const FUNIS = Object.freeze(Object.keys(IDS.funis));
// Quem pode ser o advogado de um caso ou prazo (WHERE da tabela colaboradores): o perfil advogado, ou outro perfil com a marca
// "também atua como advogado(a)". Só decide quem pode ser escolhido: a permissão continua sendo a do perfil principal.
const EH_ADVOGADO = "(perfil = 'advogado' OR atua_advogado = 1)";
const CATEGORIAS_DRIVE = Object.freeze(['Pedido da parceira', 'Retornos da parceira', 'Juízo e decisões', 'Protocolos', 'Peças do escritório', 'Indicação e termos aceitos', 'Documentos do cliente']);
const PREFIXO_NUMERO = { 'Indicações': 'SOL', 'Trabalhista': 'TRB', 'Chamados': 'CH' };
const MAX_ARQUIVO = 10 * 1024 * 1024;

// O que a promessa devolver, se vier em até `ms`; depois disso, `senao` (ela continua sozinha, e uma falha tardia não derruba nada).
function noMaximo(promessa, ms, senao) {
  let relogio;
  const limite = new Promise((ok) => { relogio = setTimeout(() => ok(senao), ms); });
  promessa.catch(() => {});
  return Promise.race([promessa, limite]).finally(() => clearTimeout(relogio));
}

// ---------- formatos do Bitrix24 ----------
const dx = (c) => `UF_CRM_DX_${c}`;
const sim = (v) => v === '1' || v === 1 || v === true || v === 'Y';
// Dinheiro vem como "2500|BRL"; vazio ou ilegível vale 0.
function dinheiro(v) {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').split('|')[0]);
  return Number.isFinite(n) ? n : 0;
}
// Número → "1234.56|BRL" (duas casas no máximo). '' e null limpam o campo; valor que não é número é erro de quem chamou.
function moeda(n) {
  if (n === '' || n === null || n === undefined) return '';
  const v = typeof n === 'number' ? n : /^-?\d+(\.\d+)?$/.test(String(n).trim()) ? Number(n) : NaN;
  if (!Number.isFinite(v) || Math.abs(v) > 1e13) throw new Error(`moeda: valor inválido (${typeof n} ${String(n).slice(0, 40)})`);
  return `${Math.round((v + Number.EPSILON) * 100) / 100 || 0}|BRL`;
}
const dataReal = (s) => { const d = new Date(`${s}T12:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; };
const diaBrasilia = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
// Campo de data do Bitrix24 chega como "2026-12-20T03:00:00+03:00": o dia são os 10 primeiros caracteres.
// (Para um objeto Date, é o dia em Brasília.)
function dia(v) {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : diaBrasilia(v);
  if (typeof v !== 'string' || (v.length > 10 && v[10] !== 'T' && v[10] !== ' ')) return '';
  const s = v.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && dataReal(s) ? s : '';
}
const ler = (txt, padrao) => { try { const v = JSON.parse(txt || ''); return v ?? padrao; } catch { return padrao; } };

// ---------- números de caso (seção 4 do contrato) ----------
function numeroCaso(funil, id, ano) {
  if (!FUNIS.includes(funil)) throw new Error(`numeroCaso: funil desconhecido (${String(funil).slice(0, 40)})`);
  const n = typeof id === 'number' ? id : /^\d{1,12}$/.test(String(id ?? '')) ? Number(id) : NaN;
  if (!Number.isInteger(n) || n <= 0) throw new Error('numeroCaso: id inválido');
  const prefixo = PREFIXO_NUMERO[funil], seq = String(n).padStart(4, '0');
  if (!prefixo) return '';                                   // os demais funis não têm número próprio
  if (prefixo === 'CH') return `CH-${seq}`;
  const a = ano === undefined ? Number(diaBrasilia(new Date()).slice(0, 4)) : Number(ano);
  if (!Number.isInteger(a) || a < 2000 || a > 2999) throw new Error('numeroCaso: ano inválido');
  return `${prefixo}-${a}-${seq}`;
}

// ---------- arquivos ----------
// Mesma limpeza do Portal: a pasta "<CPF> - <Nome>" tem de sair igual nos dois apps, senão cada um cria a sua.
const nomeArquivo = (texto) => String(texto || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

function arquivo(nome, base64, maxBytes, t) {
  if (typeof nome !== 'string' || typeof base64 !== 'string') throw new Erro(400, t.pedir);
  const bruto = nome.trim();
  if (!bruto.toLowerCase().endsWith(t.ext)) throw new Erro(400, t.pedir);
  const b64 = base64.trim();
  const bytes = Math.floor(b64.length * 3 / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
  if (bytes > maxBytes) throw new Erro(413, `${t.oQue} passa de ${Math.round(maxBytes / 1048576 * 10) / 10} MB.`);
  if (!b64 || b64.length % 4 === 1 || (b64.endsWith('=') && b64.length % 4 !== 0) || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw new Erro(400, t.invalido);
  if (!Buffer.from(b64.slice(0, 12), 'base64').subarray(0, t.assinatura.length).equals(t.assinatura)) throw new Erro(400, t.invalido);
  // nome longo: corta o fim do nome e guarda a extensão, para o arquivo continuar abrindo
  const base = nomeArquivo(bruto.slice(0, -t.ext.length)).slice(0, 100 - t.ext.length).trim() || 'documento';
  return { nome: base + bruto.slice(-t.ext.length), base64: b64 };
}
const TIPO_PDF = { ext: '.pdf', assinatura: Buffer.from('%PDF-'), pedir: 'Envie o documento em PDF.', invalido: 'O arquivo não é um PDF válido.', oQue: 'O PDF' };
const TIPO_WORD = { ext: '.docx', assinatura: Buffer.from([0x50, 0x4b, 0x03, 0x04]), pedir: 'Envie o documento em Word (.docx).', invalido: 'O arquivo não é um documento Word (.docx) válido.', oQue: 'O documento' };
const pdf = (nome, base64, maxBytes = MAX_ARQUIVO) => arquivo(nome, base64, maxBytes, TIPO_PDF);
const word = (nome, base64, maxBytes = MAX_ARQUIVO) => arquivo(nome, base64, maxBytes, TIPO_WORD);

// Número único do processo (CNJ): NNNNNNN-DD.AAAA.J.TR.OOOO, 20 dígitos, DD conferido pelo módulo 97 (Resolução CNJ 65/2008).
function cnjValido(texto) {
  const d = String(texto ?? '').replace(/[\s.-]/g, '');
  if (!/^\d{20}$/.test(d)) return false;
  return BigInt(d.slice(0, 7) + d.slice(9) + d.slice(7, 9)) % 97n === 1n;
}
// cnj(v, nome) → o número na máscara do CNJ, que é como o advogado e a parceira leem. Com ou sem pontuação na entrada.
function cnj(v, nome = 'Número do processo') {
  const d = typeof v === 'string' ? v.replace(/[\s.-]/g, '') : '';
  if (!d) throw new Erro(400, `${nome}: informe o número CNJ (20 dígitos).`);
  if (!cnjValido(d)) throw new Erro(400, `${nome}: confira o número CNJ (20 dígitos, com os dígitos verificadores).`);
  return `${d.slice(0, 7)}-${d.slice(7, 9)}.${d.slice(9, 13)}.${d.slice(13, 14)}.${d.slice(14, 16)}.${d.slice(16)}`;
}

// ---------- texto digitado ----------
// O que se lê de um texto: letras, números, pontuação e símbolos, com os espaços entre eles. Caractere invisível (largura zero,
// marca de direção, controle, espaço exótico, acento solto) sai da conta, e também as letras e símbolos que não desenham nada.
const EM_BRANCO = /[\u115F\u1160\u2800\u3164\uFFA0\uFFFC\u{1D159}]/gu;
const NAO_SE_LE = /[^\p{L}\p{N}\p{P}\p{S} \n\t]/gu;
const oQueSeLe = (t) => String(t ?? '').normalize('NFC').replace(EM_BRANCO, '').replace(NAO_SE_LE, '').trim();
// Marcas que mudam a ordem em que o texto aparece (incorporação, substituição e isolamento de direção: U+202A a U+202E e
// U+2066 a U+2069) saem do texto digitado: com elas "fdp.exe" aparece como "exe.pdf", e um trecho pode esconder outro na tela
// de quem lê — a parceira no Portal, o cliente, o histórico.
const DIRECAO = /[\u202A-\u202E\u2066-\u2069]/g;
const CONTROLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
// Texto digitado: sem caracteres de controle (quebra de linha e tabulação ficam) e sem as marcas de direção; com `linha`, numa
// linha só. Passou do máximo é recusa, não corte calado. O mínimo conta o que se lê: texto só com caracteres invisíveis é texto
// vazio — obrigatório (min > 0), é recusado; opcional, vale como "não escreveu" e volta ''. É o que impede mensagem em branco de
// sair para a parceira, para o cliente ou para o histórico.
function texto(v, nome, { min = 0, max = 2000, linha = false } = {}) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw new Erro(400, `${nome}: texto inválido.`);
  let t = v.replace(/\r\n?/g, '\n').replace(CONTROLE, '').replace(DIRECAO, '');
  if (linha) t = t.replace(/\s+/g, ' ');
  t = t.trim();
  const lido = oQueSeLe(t).length;
  if (!lido) {
    if (min > 0) throw new Erro(400, `${nome}: preencha.`);
    return '';
  }
  if (lido < min) throw new Erro(400, `${nome}: escreva pelo menos ${min} caracteres.`);
  if (t.length > max) throw new Erro(400, `${nome}: no máximo ${max} caracteres.`);
  return t;
}

// ---------- dinheiro digitado ----------
const TETO_REAIS = 1e9;                         // acima disto é erro de digitação, não fatura, despesa nem orçamento
// Número, ou texto como a pessoa digita e como o campo dinheiro do DX.form envia: "1234.56", "3.000,00", "3000,5", "R$ 3.000".
// Ponto de milhar só em grupos de 3; vírgula decimal com até 2 casas; ponto decimal só com 1 ou 2 casas ("1.234" é mil
// duzentos e trinta e quatro, "1.23" é um real e vinte e três). Sai em centavos. Vazio (ou só espaços): opcional → null,
// obrigatório → 400 "<nome>: informe o valor."; zero, negativo, acima do teto ou formato estranho → 400 "<nome>: valor inválido.".
function reais(v, nome, opcional = false) {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) {
    if (opcional) return null;
    throw new Erro(400, `${nome}: informe o valor.`);
  }
  let n = NaN;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string' && v.length <= 40) {
    const s = v.trim().replace(/^R\$\s*/i, '');
    if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s) || /^\d+(,\d{1,2})?$/.test(s)) n = Number(s.replace(/\./g, '').replace(',', '.'));
    else if (/^\d+\.\d{1,2}$/.test(s)) n = Number(s);
  }
  const c = Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : NaN;
  if (!(c > 0) || c > TETO_REAIS) throw new Erro(400, `${nome}: valor inválido.`);
  return c;
}

// ---------- pacote de arquivos (ZIP) ----------
// zip(arquivos, quando) → Buffer: ZIP sem compressão (PDF já vem comprimido), com os nomes em UTF-8 (bit 11) e sem pastas.
// arquivos: [{ nome, bytes (Buffer) }]. O nome passa pela mesma limpeza de nomeArquivo (sem barras, dois-pontos e caracteres de
// controle: nada sai da pasta ao descompactar) e perde as marcas de direção; vazio, "." ou ".." vira "arquivo"; o repetido,
// sem diferenciar maiúsculas, vira "nome (2).ext". A data e a hora de cada arquivo são as de Brasília no instante `quando`
// (o ISO de ctx.agora()). Lista ou instante inválido é engano de quem programa (Error simples).
const RELOGIO_BR = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
// Data e hora no formato do MS-DOS, que é o do ZIP: de 1980 a 2107, em passos de 2 segundos.
function relogioDoZip(quando) {
  const t = quando instanceof Date ? quando.getTime() : typeof quando === 'string' ? Date.parse(quando) : NaN;
  if (Number.isNaN(t)) throw new Error('zip: quando é o instante do pacote (ctx.agora()).');
  const p = Object.fromEntries(RELOGIO_BR.formatToParts(new Date(t)).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
  if (p.year < 1980) return { hora: 0, data: (1 << 5) | 1 };
  if (p.year > 2107) return { hora: (23 << 11) | (59 << 5) | 29, data: (127 << 9) | (12 << 5) | 31 };
  return { hora: (p.hour << 11) | (p.minute << 5) | (p.second >> 1), data: ((p.year - 1980) << 9) | (p.month << 5) | p.day };
}
// Nome longo perde o fim do nome, não a extensão (o arquivo continua abrindo).
function nomeNoZip(bruto, usados) {
  const limpo = String(bruto).replace(DIRECAO, '').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  const nome = limpo && !/^\.+$/.test(limpo) ? limpo : 'arquivo';
  const ponto = nome.lastIndexOf('.'), comExt = ponto > 0 && nome.length - ponto <= 10;
  const ext = comExt ? nome.slice(ponto) : '';
  const base = [...(comExt ? nome.slice(0, ponto) : nome)].slice(0, 120 - ext.length).join('').trim() || 'arquivo';
  let saida = base + ext;
  for (let n = 2; usados.has(saida.toLowerCase()); n++) saida = `${base} (${n})${ext}`;
  usados.add(saida.toLowerCase());
  return saida;
}
// zipPartes(arquivos, quando) → { partes: [Buffer…], tamanho }: o mesmo pacote em pedaços, sem juntar — os bytes de cada
// arquivo entram como estão (sem cópia) e o núcleo manda as partes uma atrás da outra (`{ arquivo: { nome, tipo, partes } }`):
// um pacote de 80 MB não ocupa 160 MB de memória (os arquivos baixados mais a cópia juntada).
function zip(arquivos, quando) {
  const { partes } = zipPartes(arquivos, quando);
  return Buffer.concat(partes);
}
function zipPartes(arquivos, quando) {
  if (!Array.isArray(arquivos) || arquivos.length > 0xFFFF) throw new Error('zip: esperava a lista de arquivos [{ nome, bytes }] (até 65535).');
  const { hora, data } = relogioDoZip(quando), usados = new Set(), partes = [], centrais = [];
  let pos = 0;
  for (const a of arquivos) {
    if (!a || typeof a !== 'object' || typeof a.nome !== 'string' || !(a.bytes instanceof Uint8Array)) throw new Error('zip: cada arquivo é { nome (texto), bytes (Buffer) }.');
    const nome = Buffer.from(nomeNoZip(a.nome, usados), 'utf8');
    const dados = Buffer.isBuffer(a.bytes) ? a.bytes : Buffer.from(a.bytes.buffer, a.bytes.byteOffset, a.bytes.byteLength);
    if (pos + 30 + nome.length + dados.length > 0xFFFFFFFF) throw new Error('zip: o pacote passa de 4 GB.');
    const crc = zlib.crc32(dados) >>> 0, local = Buffer.alloc(30), central = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8);
    local.writeUInt16LE(hora, 10); local.writeUInt16LE(data, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dados.length, 18); local.writeUInt32LE(dados.length, 22); local.writeUInt16LE(nome.length, 26); local.writeUInt16LE(0, 28);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(0, 10);
    central.writeUInt16LE(hora, 12); central.writeUInt16LE(data, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dados.length, 20); central.writeUInt32LE(dados.length, 24); central.writeUInt16LE(nome.length, 28); central.writeUInt32LE(pos, 42);
    partes.push(local, nome, dados);
    centrais.push(central, nome);
    pos += 30 + nome.length + dados.length;
  }
  const diretorio = Buffer.concat(centrais), fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(arquivos.length, 8); fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(diretorio.length, 12); fim.writeUInt32LE(pos, 16);
  partes.push(diretorio, fim);
  return { partes, tamanho: pos + diretorio.length + fim.length };
}

// As leituras de listas que fn faz ao mesmo tempo (Promise.all) saem num batch só do Bitrix24 (bx.juntos, seção 3). Cliente sem
// juntos (o de um teste) roda fn como está.
const juntos = (ctx, fn) => (ctx && ctx.bx && typeof ctx.bx.juntos === 'function' ? ctx.bx.juntos(fn) : Promise.resolve().then(fn));

module.exports = {
  juntos, noMaximo, Erro, dx, sim, dinheiro, moeda, dia, ler, pdf, word, MARCA_DEXSATA, MARCA_PARCEIRA, EH_ADVOGADO, FUNIS, CATEGORIAS_DRIVE, numeroCaso, nomeArquivo, cnjValido,
  cnj, oQueSeLe, texto, reais, zip, zipPartes,
};
