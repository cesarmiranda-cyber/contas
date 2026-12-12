'use strict';
// Ajudantes puros do domínio: formatos do Bitrix24, validação de arquivo e constantes.
// Nada aqui fala com o Bitrix24 nem abre banco. Marcas e formatos são os do Portal do Parceiro (portal/bitrix.js):
// os dois apps leem os mesmos registros.
const IDS = require('../../bitrix/ids.json');

class Erro extends Error { constructor(status, mensagem) { super(mensagem); this.status = status; } }

const MARCA_DEXSATA = '[Para a parceira]', MARCA_PARCEIRA = '[Portal do Parceiro]';
const FUNIS = Object.freeze(Object.keys(IDS.funis));
const CATEGORIAS_DRIVE = Object.freeze(['Pedido da parceira', 'Retornos da parceira', 'Juízo e decisões', 'Protocolos', 'Peças do escritório', 'Indicação e termos aceitos', 'Documentos do cliente']);
const PREFIXO_NUMERO = { 'Indicações': 'SOL', 'Trabalhista': 'TRB', 'Chamados': 'CH' };
const MAX_ARQUIVO = 10 * 1024 * 1024;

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

module.exports = { Erro, dx, sim, dinheiro, moeda, dia, ler, pdf, word, MARCA_DEXSATA, MARCA_PARCEIRA, FUNIS, CATEGORIAS_DRIVE, numeroCaso, nomeArquivo, cnjValido };
