'use strict';
// Transcrição de áudio pela Vibe (Bitrix24). Sem dependências: precisa de Node 18+ (fetch, FormData e Blob nativos).
//
//   const { transcrever } = require('./voz-servidor');
//   const { texto } = await transcrever(audioBase64, 'audio/webm;codecs=opus');   // usa process.env.VIBE_APP_KEY
//
// A chave do app Vibe precisa ter o escopo vibe:ai (apps novos já vêm com ele). A cobrança é por duração do áudio.

const MIN_BYTES = 800;          // abaixo disso é gravação vazia
const MAX_BYTES = 14e6;         // por requisição (o cliente corta áudios longos em partes de ~1,3 MB)
const MODELO = 'bitrix/bitrixgpt-6.0-transcribe';
const URL_VIBE = 'https://vibecode.bitrix24.com/v1/ai/audio/transcriptions';

const erro = (msg, status) => Object.assign(new Error(msg), { status });

async function transcrever(audioBase64, mime, { apiKey = process.env.VIBE_APP_KEY, idioma = 'pt', timeoutMs = 90000, log = () => {} } = {}) {
  if (!apiKey) throw erro('Servidor sem VIBE_APP_KEY.', 500);
  const buf = Buffer.from(String(audioBase64 || ''), 'base64');
  if (buf.length < MIN_BYTES) throw erro('Áudio muito curto. Segure um pouco mais e fale perto do microfone.', 400);
  if (buf.length > MAX_BYTES) throw erro('Áudio longo demais. Grave em partes menores.', 413);
  const tipo = String(mime || 'audio/webm').split(';')[0].replace(/[^a-z0-9/+.-]/gi, '') || 'audio/webm';
  const ext = /mp4|m4a|aac/.test(tipo) ? 'm4a' : /ogg/.test(tipo) ? 'ogg' : /wav/.test(tipo) ? 'wav' : /3gp/.test(tipo) ? '3gp' : /amr/.test(tipo) ? 'amr' : /mpeg|mp3/.test(tipo) ? 'mp3' : 'webm';
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: tipo }), `voz.${ext}`);
  fd.append('model', MODELO);
  fd.append('language', idioma);
  fd.append('response_format', 'json');
  const r = await fetch(URL_VIBE, { method: 'POST', headers: { 'X-Api-Key': apiKey }, body: fd, signal: AbortSignal.timeout(timeoutMs) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    log(`Transcrição: ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
    throw erro(r.status === 402 ? 'Conta sem saldo para transcrição de voz.' : 'Não consegui transcrever agora. Tente de novo ou digite.', 502);
  }
  return { texto: String(j.text || '').trim() };
}

// Rota pronta para http puro: trata POST /api/transcrever com corpo JSON { audio: <base64>, mime }.
// `autorizar(req)` deve lançar erro se a pessoa não puder usar (troque pela autenticação do seu app).
async function rotaHttp(req, res, { autorizar = async () => {}, limiteBytes = 18e6, ...opcoes } = {}) {
  const responde = (status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
  try {
    await autorizar(req);
    const corpo = await new Promise((ok, no) => {
      let b = '';
      req.on('data', c => { b += c; if (b.length > limiteBytes) { no(erro('Áudio grande demais.', 413)); req.destroy(); } });
      req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch (e) { no(erro('Corpo inválido.', 400)); } });
      req.on('error', no);
    });
    responde(200, await transcrever(corpo.audio, corpo.mime, opcoes));
  } catch (e) { responde(e.status && e.status < 600 ? e.status : 500, { error: e.message }); }
}

module.exports = { transcrever, rotaHttp };
