// Exemplo mínimo: servidor http puro que serve a página e a rota de transcrição.  Rodar:  VIBE_APP_KEY=... node exemplo-servidor.js
const http = require('http'), fs = require('fs'), path = require('path');
const { rotaHttp } = require('./voz-servidor');
http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/api/transcrever') return rotaHttp(req, res, { log: m => console.error(m) });
  if (req.url === '/voz-cliente.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return fs.createReadStream(path.join(__dirname, 'voz-cliente.js')).pipe(res); }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<meta name=viewport content="width=device-width"><h3>Teste do ditado</h3><textarea rows=5 style="width:100%"></textarea><script src="/voz-cliente.js"></script><script>VozDitado.iniciar()</script>');
}).listen(process.env.PORT || 3000, () => console.log('http://localhost:' + (process.env.PORT || 3000)));
// Express:  app.post('/api/transcrever', express.json({ limit: '18mb' }), async (req, res) => { try { res.json(await transcrever(req.body.audio, req.body.mime)); } catch (e) { res.status(e.status || 500).json({ error: e.message }); } });
