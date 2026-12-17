# Ditado por voz (gravar, transcrever e preencher o campo)

Põe um botão 🎤 em cada campo de texto. A pessoa toca, fala, toca de novo, e o texto transcrito entra no campo.
É o mesmo recurso do app "Registro de Visitas".

## O que tem aqui
| Arquivo | Para quê |
|---|---|
| `voz-cliente.js` | Navegador: botão 🎤, gravação, corte de áudios longos e envio. Sem dependências. |
| `voz-servidor.js` | Servidor Node: recebe o áudio e chama a transcrição da Vibe. Sem dependências. |
| `exemplo-servidor.js` | Servidor de teste completo (página + rota). |

## Como funciona
1. **Navegador:** grava com `MediaRecorder`. Se o microfone estiver bloqueado (comum dentro do app do Bitrix24 no celular) ou não existir, abre o gravador do próprio celular (`<input type=file capture=microphone>`) e usa o arquivo gravado.
2. **Áudio grande** (mais de ~900 KB): o navegador decodifica e corta em partes de 40 s (WAV 16 kHz mono, ~1,3 MB cada) e transcreve uma por vez. Sem isso, áudios de mais de 1 a 2 minutos falhavam no envio.
3. **Servidor:** `POST /api/transcrever` com `{ audio: <base64>, mime }`.
4. **Transcrição:** `POST https://vibecode.bitrix24.com/v1/ai/audio/transcriptions` (formulário com `file`, `model=bitrix/bitrixgpt-6.0-transcribe`, `language=pt`, `response_format=json`), cabeçalho `X-Api-Key: <chave do app Vibe>`. A resposta traz `{ text }`.

## Requisitos
- Chave de app Vibe com escopo **`vibe:ai`** (apps novos já vêm assim), na variável **`VIBE_APP_KEY`** do servidor. **Não usa o webhook do Bitrix.**
- Node 18+ (`fetch`, `FormData`, `Blob` nativos).
- Página em **https** (o navegador só libera o microfone assim).
- A cobrança é da Vibe, por duração do áudio, na conta do app.

## Usar
Servidor (Node puro):
```js
const { rotaHttp } = require('./voz-servidor');
// dentro do seu http.createServer:
if (req.method === 'POST' && req.url === '/api/transcrever')
  return rotaHttp(req, res, { autorizar: async (req) => { /* lance erro se a pessoa não puder usar */ } });
```
Express:
```js
const { transcrever } = require('./voz-servidor');
app.post('/api/transcrever', express.json({ limit: '18mb' }), async (req, res) => {
  try { res.json(await transcrever(req.body.audio, req.body.mime)); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
```
Página:
```html
<script src="voz-cliente.js"></script>
<script>VozDitado.iniciar({ endpoint: '/api/transcrever' })</script>
```
Opções de `iniciar`: `seletor` (padrão `textarea`), `raiz`, `cabecalhos` (autenticação), `enviar` (troca o envio inteiro), `onEvento` (diagnóstico), `textos`. Detalhes no topo de `voz-cliente.js`.

## Testar rápido
```
VIBE_APP_KEY=sua_chave node exemplo-servidor.js     # abre http://localhost:3000
```
(o navegador só libera o microfone em `localhost` ou https)

## Limites e cuidados
- Gravação direta para sozinha em 5 min (`MAX_GRAVACAO_S`). Arquivo do gravador do celular: até 80 MB.
- Máximo de 14 MB por requisição no servidor (`MAX_BYTES`) e 90 s de espera (`timeoutMs`).
- **Proteja a rota** `/api/transcrever` com a autenticação do seu app: cada chamada gasta crédito.
- Erros comuns: `Conta sem saldo` (402), `Servidor sem VIBE_APP_KEY`, chave sem escopo `vibe:ai`.
- Dentro do app do Bitrix no celular, a sessão do usuário pode vencer durante a gravação. Se a sua rota exige o token do Bitrix, considere uma sessão própria do app (foi o que o Registro de Visitas passou a usar).
