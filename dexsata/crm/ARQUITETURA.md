# CRM DEXSATA — arquitetura e contrato de construção (v0.2)

Este arquivo é a referência única de quem escreve código no CRM. Layout de origem: PDF
"CRM DEXSATA – Telas por perfil de acesso", páginas 11 a 25
(`/root/.claude/uploads/4d8770eb-a45b-513f-ad54-2aaf86e54f2c/e5a65580-CRM_DEXSATA_-_vs_07_de_dez.pdf`).
A faixa escura no topo de cada página do PDF ("PERFIL · … / layout · 11/25") é legenda do documento, não faz parte da tela.

## 0. Princípios (valem para todo arquivo)

1. **Zero dependências.** Só módulos nativos do Node (`node:http`, `node:sqlite`, `node:test`, `node:zlib`, `node:crypto`). Produção roda Node 24; aqui é Node 22.
2. **Português** nos nomes, mensagens e comentários, no estilo do código que já existe (`'use strict'`, funções curtas, sem classes desnecessárias).
3. **Só o servidor fala com o Bitrix24.** Módulo nenhum importa o cliente do Bitrix nem abre banco: usa `ctx.bx` e `ctx.db`. É isso que garante que o modo de exemplo nunca grava no Bitrix24 real.
4. **Permissão no servidor, em toda rota.** O menu escondido no navegador é só conforto. Nível `proprios` significa filtrar pelo dono (advogado ou comercial do caso) no servidor.
5. **Nada inventado no modo real.** Integração que não existe (IA Caroline/Fernanda no WhatsApp, Asaas, captura de publicações dos diários, Google/Outlook, minuta com IA) aparece na tela como **"não conectado"**, com o que dá para fazer à mão. Nunca simular envio, nunca mostrar número de exemplo no modo real. Onde o PDF traz valor entre colchetes (`[DIAS]`, `[N]`, `[MULTA]`, `[JUROS]`, `[ALÍQUOTA]`, `[VALOR]`), é parâmetro do escritório: enquanto não for definido em Parâmetros, a tela mostra o colchete, como no PDF.
6. **Segurança.** POST só com `Content-Type: application/json` e cabeçalho `X-DX: 1` (o núcleo confere). GET nunca altera nada; a única gravação é a auditoria do próprio núcleo: toda resposta `{ arquivo }` deixa `arquivo.baixado` (quem, rota, registro e nome do arquivo). O endereço de origem vem de `enderecoDe` (`lib/origem.js`): `X-Real-IP`, que o Gateway escreve, ou o último de `X-Forwarded-For` — nunca o primeiro, que o visitante escolhe. Valores de acordo só saem para quem passa no nível `acordos` do caso, também no histórico (`D.historico.doCaso`); a recusa de orçamento de outra pessoa não aparece nem muda para o comercial. HTML só pelo molde `DX.H` (escapa sozinho). Nenhum link do Drive, endereço do webhook ou segredo vai para o navegador: arquivo sai sempre por rota do servidor que confere o dono. Erro 500 nunca devolve detalhe interno. E-mail que vai para link `mailto:` passa no servidor por um padrão estrito (letras, números, `.`, `_`, `+` e `-`; um `@`; domínio com ponto: a expressão `EMAIL` de `anuencias`, `cadastro` e `faturas`) e entra no link pela `paraMailto` da tela (`encodeURIComponent`, com o `@` de volta; telas `anuencias` e `faturas`): `?`, `&`, `#`, `,` e `%` no endereço virariam assunto, cópia oculta ou outro destinatário. Expressão regular sobre texto sem limite de tamanho não pode ter custo quadrático: confira o tamanho antes (o percentual de honorários de `POST /api/acordos/registrar`: até 20 caracteres, e o `%` do fim sai sem expressão) ou faça a expressão começar só no início de cada sequência que ela repete (`(?<![\s,])[\s,]+(…)$`, que tira o sufixo da empresa do nome que vem do Bitrix24 em `prazo` e `acordos`).
   **Desempenho.** Cada ida ao Bitrix24 leva ~0,36 s, quase tudo distância, e abrir conexão custa mais ~0,42 s: a rede sai por `lib/rede.js` (conexão parada por 45 s; o Bitrix24 fecha a dele perto de 60 s), a página que abre já aquece a ligação (`bx.aquecer`), o dicionário vencido há até 30 min ainda serve enquanto o novo chega, e leitura de várias listas numa rota vai dentro de `D.juntos`.
7. **Histórico não se apaga.** `auditoria` e `eventos` só aceitam inclusão (gatilhos no banco).
8. **Cada agente só escreve nos arquivos que são seus** (seção 9). Precisa de algo do núcleo? Não edite o núcleo: resolva no seu módulo e relate o pedido no retorno.
9. **Texto digitado entra por `D.texto`** (seção 5), que tira os caracteres de controle e as marcas de direção (U+202A–U+202E, U+2066–U+2069): no módulo, direto ou por apelido (`const textoDe = D.texto`), ou na operação do domínio que recebe o texto. Módulo nenhum tem leitor de texto próprio.

## 1. Arquivos

```
dexsata/
  lib/copia.js             cópia diária do banco em <pasta do banco>/copias (CRM e Portal), as 7 últimas
  lib/regras.js            regras puras (datas úteis, perfis, MAPA de permissões, teses, checklists) — já existe, não alterar
  bitrix/ids.json          ids de funis e pastas do Drive
  bitrix/etapas.json       etapas REAIS de cada funil: { "Indicações": [{id:"C17:NEW", nome:"Rascunho", tipo:"A"}, …] } (A andamento, G ganho, P perda)
  bitrix/campos.json       campos UF_CRM_DX_* por entidade: { negocio: { NUMERO: {rotulo, tipo, varios, lista?} } … }
  crm/
    server.js              núcleo HTTP: criarApp, identidade, permissão, rotas, estáticos, cabeçalhos
    banco.js               SQLite do app: esquema completo (seção 6) e ajudantes
    bitrix.js              cliente genérico do Bitrix24 por webhook (seção 3)
    bitrix-falso.js        Bitrix24 de mentira, no nível dos métodos REST (testes e modo de exemplo)
    dominio.js             junta os quatro arquivos (base, servicos, casos, operacoes) abaixo; é o que os módulos importam (seção 5)
    dominio/base.js        ajudantes puros (formatos do Bitrix24, validação de arquivo, constantes)
    dominio/servicos.js    prazos, histórico, tempo, arquivos do caso, acervo, parâmetros
    dominio/casos.js       mapeadores, contexto de nomes, lista de casos com `proprios`, transições de etapa
    dominio/operacoes.js   operações usadas por mais de uma tela: diligências, chamados, consultas, revisão, follow-ups, faturas, despesas, IAs
    dominio/portal.js      ligação com o Portal do Parceiro (rotas /interno/* do Portal) e o Portal de mentira do modo de exemplo (seção 5)
    demo.js                dados de exemplo do PDF (personas, parceiras, casos, prazos…), com datas relativas a hoje
    demo/<m>.js            (opcional) dados de exemplo a mais de um módulo: `module.exports = async (s) => {…}` (seção 10)
    modulos/<m>.js         rotas de cada módulo — carregados sozinhos, em ordem alfabética
    public/index.html      casca; o servidor injeta as <script> de public/telas/*.js
    public/base.css        identidade visual e componentes
    public/base.js         objeto global DX (seção 7)
    public/telas/<m>.js    telas de cada módulo
    testes/apoio.js        montagem de app de teste (Bitrix de mentira + banco em memória)
    testes/navegador.js    ajudante dos roteiros de navegador (Playwright) e ferramenta de imagem de tela (substitui o ver.js previsto antes)
    testes/relogio.js      relógio falso dos roteiros (DX_RELOGIO), carregado no topo de navegador.js e de base.navegador.js
    testes/real.js         conferência manual contra o Bitrix24 de verdade (registros temporários, apagados no fim)
    testes/<m>.test.js     testes de cada módulo (node --test)
    testes/portal.test.js  "Acesso ao Portal" com a rede simulada; testes/portal-ponta.test.js sobe o Portal de verdade e o CRM apontando para ele
```

## 2. Núcleo do servidor (`crm/server.js`)

```js
const { criarApp, Erro } = require('./server');
const app = criarApp({ banco, bitrix, demo, relogio, dev, modulosExtras });
// banco: caminho, ':memory:' ou um banco já aberto por Banco.abrir (padrão: $DX_DATA_DIR/crm.db, com DX_DATA_DIR padrão /opt/data/dexsata)
// bitrix: cliente (padrão: Bitrix.criar(process.env.DX_BITRIX_WEBHOOK); sem webhook, toda chamada falha com Erro 503 "Bitrix24 não conectado")
// demo: false desliga o modo de exemplo; ou { criar } para os testes trocarem a fábrica (padrão: require('./demo'))
// relogio: () => Date (padrão () => new Date()) · dev: identidade fixa quando não há cabeçalho do Gateway (DX_DEV=1)
// modulosExtras: { nome: (app) => {…} } — módulos a mais, só para testes (mesma regra de prefixo /api/<nome>/)
app.servidor   // http.Server ainda sem escutar
app.db         // banco real
app.fechar()
```
Variáveis de ambiente do servidor: `PORT`, `DX_DATA_DIR`, `DX_BITRIX_WEBHOOK`, `DX_DEV`, `DX_DEMO` (`1` liga o modo de exemplo; sem ela, como em produção, a chave "Dados de exemplo" não aparece e o servidor recusa o modo, e `demo.js` nem vai no pacote) e, para a ligação com o Portal do Parceiro (aba "Acesso ao Portal", seção 9, **perfis**), `DX_PORTAL_URL` (endereço do Portal, `https://…`; `http://` só para 127.0.0.1/localhost) e `DX_INTERNO_TOKEN` (o segredo combinado, 32 caracteres ou mais, **o mesmo no servidor do Portal**). Sem as duas, a aba mostra "Ligação com o Portal não configurada" (as rotas respondem 503) e o resto do CRM segue igual.
`node crm/server.js` escuta em `PORT` (padrão 3000). `/saude` → `{ ok: true, versao }` sem identidade e **em qualquer método** (GET, POST, HEAD, PUT, DELETE, OPTIONS…), como na v0.1.0 e no Portal: é por ele que a hospedagem confere se o app está de pé, e a conferência não pode receber 405. Vale só o caminho exato, com ou sem consulta (`/saude?de=monitor`); `/saude/`, `/Saude` e afins são endereços comuns (404 no GET; 405 fora de GET e POST).

### Rotas dos módulos
Arquivo `crm/modulos/prazos.js` só pode registrar caminhos `/api/prazos/...` (o núcleo recusa outro prefixo e caminho repetido, na partida).
```js
'use strict';
const R = require('../../lib/regras');
const D = require('../dominio');
module.exports = (app) => {
  app.get('/api/prazos/painel', { modulo: 'prazos' }, async (ctx) => ({ ... }));
  app.post('/api/prazos/reagendar', { modulo: 'prazos', acao: 'editar' }, async (ctx) => ({ ok: true }));
};
```
Regra de acesso (2º argumento), exatamente uma destas formas:
- `{ modulo: 'prazos', acao: 'ver'|'editar'|'total' }` — usa `regras.pode(perfil, modulo, acao)`. Padrão de `acao`: `ver` no GET, `editar` no POST.
- `{ perfis: ['diretor', 'coord_tecnico'] }` — lista fechada de perfis.
- `{ livre: true }` — qualquer colaborador com perfil.
- `{ gestao: true }` — diretoria ou administrador do Bitrix24.
Opcional: `corpoMax` em bytes (padrão 262144; rota com arquivo usa 14_500_000).

Além de `get` e `post`, o módulo pode registrar:
```js
app.selo('prazos', { modulo: 'prazos' }, async (ctx) => 12);      // número do selo do menu; erro ou sem acesso vira 0
app.rotina('faturas.situacao', { cadaMin: 60 }, async (ctx) => { … });
// rotina: roda sozinha enquanto o servidor está acordado (e uma vez logo depois de acordar), nunca no modo de exemplo.
// ctx.u = { id: '0', nome: 'Automação', perfil: 'diretor', sistema: true }. Tem de ser idempotente e conferir a própria chave em Parâmetros.
// O que a rotina devolve em `falhas` ([{ …, erro }]) vai para o log do servidor, uma linha por motivo ("rotina X: N itens não foram feitos — motivo").
```

### O `ctx` que o manipulador recebe
```
ctx.u          { id:'905', nome, admin, perfil, perfilReal, demo:bool, como:bool }
ctx.q          URLSearchParams da consulta
ctx.corpo      objeto JSON do POST ({} no GET)
ctx.bx         cliente do Bitrix24 (real, ou o de exemplo quando ctx.u.demo)
ctx.db         banco do app (real, ou o de exemplo quando ctx.u.demo)
ctx.sinal      AbortSignal do GET (null no POST e nas rotinas): dispara quando o prazo passa (reason: o Erro 503) ou quem pediu vai embora (reason: o Erro 499)
ctx.nivel(m)   '' | 'ver' | 'editar' | 'proprios' | 'total'   ·   ctx.proprios(m) → boolean
ctx.exige(m, acao)   lança Erro 403
ctx.auditar(acao, alvo, detalhe)       ctx.agora() ISO   ·   ctx.hoje() 'AAAA-MM-DD' de Brasília   ·   ctx.ip
```
Retorno: objeto → JSON 200. Arquivo: `return { arquivo: { nome, tipo, bytes } }` ou `{ arquivo: { nome, tipo, partes } }` (o núcleo manda como anexo; `partes` é uma lista de Buffers mandados um atrás do outro, sem juntar — o .zip de `D.zipPartes`, para o pacote não ocupar o dobro de memória). Erro: `throw new Erro(status, 'mensagem para a pessoa')`.
- Manipulador que termina sem devolver nada (`undefined`) responde `{}`: fez o que tinha de fazer, e a casca trata `null` como resposta inesperada. `null` devolvido às claras sai como `null`.
- `arquivo` só é anexo quando `bytes` é Buffer (ou Uint8Array) ou `partes` é uma lista deles; `{ arquivo: { id, nome, tamanho } }` sem bytes é resposta JSON comum.
- O `Content-Type` do anexo sai de uma lista fechada (`TIPOS_ANEXO` em `crm/server.js`), pelo `tipo` pedido quando ele está na lista, senão pela extensão do nome: `pdf`, `docx`, `xlsx`, `doc`, `xls`, `csv`, `txt`, `png`, `jpg`/`jpeg`, `zip` e `ics` (`text/calendar; charset=utf-8`: o celular e o Outlook abrem a agenda direto no calendário). Fora da lista vai como `application/octet-stream` — nada de HTML ou SVG servido pelo endereço do CRM.

### Identidade
Vem do Gateway do Vibe (não dá para forjar): `x-vibe-user-id` (número do usuário no Bitrix24), `x-vibe-user-name-encoded`, `x-vibe-user-role` (`ADMIN`/`MEMBER`). Perfil na tabela `colaboradores`; administrador do Bitrix24 sem perfil no CRM (sem linha, ou com um perfil que o CRM não conhece) entra como `diretor` — sempre, não só enquanto a diretoria não cadastra os perfis (regra em aberto com o escritório; ver seção 11). Linha com perfil de fora do escritório (`parceira`, ou qualquer perfil de `R.PERFIS` que não está em `R.INTERNOS`) → 403 "sem perfil", **mesmo para administrador**: a linha diz que a pessoa é de fora. Sem perfil, bloqueado (`ativo = 0`) ou id que não é só dígitos (o Gateway manda `net_…`, `share:…`, `vibe:…` para visitante sem usuário no Bitrix24) → 403.
Só para quem é `diretor` de verdade (ou administrador):
- `X-DX-Como: <perfil>` — ver o CRM com as permissões de outro perfil (`ctx.u.como = true`).
- `X-DX-Demo: 1` — modo de exemplo: `ctx.bx`/`ctx.db` passam a ser os de exemplo e `ctx.u.demo = true`.
- `X-DX-Persona: <id>` (só no modo de exemplo) — assume a persona do PDF (id, nome e perfil dela).
O banco e o Bitrix de exemplo são refeitos quando o dia muda (datas do exemplo são relativas a hoje).

### Estáticos e cabeçalhos
`GET /` → `index.html` com as telas **sob demanda**: o `<script>` do `base.js` leva `data-telas="rota:/telas/x.js?v=… …"` (cada rota que o arquivo registra com `DX.tela('rota', …)`, achada no texto dele) e a casca baixa só o arquivo da tela aberta — os outros quando a pessoa vai a eles; com a primeira tela pronta eles descem para o cache por `<link rel="prefetch">`, sem rodar. Arquivo sem `DX.tela('rota')` reconhecível, ou `index.html` sem `"/base.js"`, vai por `<script src="/telas/x.js">` no lugar de `<!--TELAS-->`, como antes. Em desenvolvimento (`dev`) a pasta é relida a cada pedido, mas a compressão só é refeita para o arquivo que mudou; `GET /index.html` entrega a mesma casca (a v0.1.0 abria nos dois endereços, e quem guardou o antigo continua entrando). Servidos também `/base.css`, `/base.js`, `/telas/*.js`, `/icone.svg`.
- **Cache e compressão dos estáticos.** Na partida (ou a cada pedido, em desenvolvimento) cada arquivo ganha uma versão (os 12 primeiros dígitos do SHA-256 do conteúdo) e as formas brotli e gzip. A casca sai com os endereços versionados (`/telas/x.js?v=<versão>`, `/base.js?v=…`, `/base.css?v=…`, `/icone.svg?v=…`) e com `Cache-Control: no-store` (cada abertura pega a lista de versões nova). O estático pedido com a versão certa sai `public, max-age=31536000, immutable`; sem versão (ou com outra) sai `no-cache` com `ETag` (a versão) — `If-None-Match` igual responde 304. A compressão vai pelo `Accept-Encoding` (brotli antes de gzip; `q=0` recusa), com `Vary: Accept-Encoding`. As respostas da API continuam `no-store`.
- Todas as respostas com `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` e
`Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors https://dexsata.bitrix24.com.br https://vibecode.bitrix24.com`
(o CRM abre dentro do Bitrix24, em moldura). Sem `script` embutido no HTML. A moldura é por **endereço exato, nunca curinga**: o portal da DEXSATA e o invólucro do Vibe (`vibecode.bitrix24.com`, que embrulha o app numa moldura própria quando a altura automática está ligada). Com `*.bitrix24.com.br` o portal de qualquer outra empresa e, com `*.bitrix24.com`, qualquer app do Vibe (`app-….vibecode.bitrix24.com`) poderia emoldurar o CRM e roubar cliques de quem está logado. Portal novo ou endereço novo do Vibe entram aqui, um a um.

### Prazo, desistência e a fila do Bitrix24 por pedido
- Cada pedido de API (e cada rotina, e cada consulta de `/api/eu`) roda dentro de `Bitrix.noPedido(sinal, fn, { ate })` (seção 3; `ate` é o instante em que o prazo do GET passa): as chamadas ao Bitrix24 que ele fizer dividem uma **raia** — no máximo `simultaneos` (2) dele na fila do cliente de cada vez. Uma tela que dispara dezenas de chamadas não passa na frente de quem chega depois: a chamada do outro pedido entra logo atrás das 2 que estão no ar. A fila do cliente continua com no máximo 2 chamadas no ar.
- **GET** tem prazo, contado do começo da função do módulo: 25 s quando o pedido espera JSON (`Accept: application/json`, que a casca manda) e 110 s no resto (download: a casca pede com `Accept: */*`). Prazo passado → **503 "O Bitrix24 está demorando. Tente de novo em instantes."** (uma linha no registro, com método e caminho), antes de a casca desistir (30 s e 120 s). Quem foi embora (conexão fechada antes da resposta: aba fechada, tela trocada, a casca desistiu) não recebe nada e não vai para o registro. Nos dois casos o que o pedido ainda esperava na fila do Bitrix24 sai dela, a chamada no ar é cancelada e nenhuma nova tentativa é feita; a função do módulo recebe a recusa no `await` em que estava (erro com `status` 499 quando quem pediu foi embora, 503 quando o prazo passou). Cada chamada ao Bitrix24 do GET usa como tempo-limite o que sobra do prazo do pedido (não os 20 s inteiros), e uma leitura que esgotou o tempo só é repetida se ainda sobra ao menos 1 s. Módulo que pega erro do Bitrix24 para mostrar um aviso na tela em vez de falhar (o acervo em `pastas` e em `prazo`) repassa, sem escrever no console, o erro que é o motivo do sinal do pedido (`ctx.sinal.reason`: o 499 ou o 503) — o 503 já tem a linha dele no registro.
- **POST** não tem prazo e nunca é cortado (gravação pela metade é pior que gravação lenta): vai até o fim mesmo se quem pediu foi embora.
- O que é de todos não é cancelado por quem desiste: as consultas de `/api/eu` (conexão e `vazio`), as cargas guardadas do cliente (`dic`, usuários) e as de `D.guardado` (seção 5: o painel executivo, o selo de publicações, o acervo) rodam como pedido à parte. Quem desiste sai na hora com o motivo do seu sinal; a carga de `D.guardado` só é cancelada quando ninguém mais espera por ela.
- No modo de exemplo, a instância de exemplo só é solta quando a função do módulo termina de vez (depois do prazo ela ainda pode estar no meio).
- Só para os testes: `criarApp({ prazoMs: { json, arquivo } })` troca os prazos.

### Rotas do próprio núcleo
- `GET /api/eu` → `{ versao, id, nome, admin, perfil, perfilNome, perfilReal, niveis: { indicacoes:'total', … }, gestao, podeDemo, demo, como, persona, personas (no modo de exemplo: [{id, nome, perfil, perfilNome}]), perfis: [{id,nome}], inicio: '#executiva', vazio: bool, conexoes: { bitrix: bool, whatsapp:false, asaas:false, diarios:false, agenda:false, ia:false } }`
  - `inicio` por perfil: diretor `#executiva`, coord_tecnico `#publicacoes`, coord_adm `#anuencias`, financeiro `#faturas`, advogado `#prazos`, comercial `#followup`.
  - `vazio`: no modo real, não há nenhum negócio nos funis Indicações e Trabalhista (conta guardada por 5 min; falha do Bitrix24 → false). A casca usa para oferecer os dados de exemplo à diretoria.
  - As duas consultas (o dicionário, para `conexoes.bitrix`, e os dois funis, para `vazio`) saem ao mesmo tempo, cada uma num batch só (`bx.juntos`): a primeira `/api/eu` depois de o servidor acordar custa uma rodada de pedidos, não seis.
- `GET /api/selos` → números dos selos do menu registrados com `app.selo`: `{ prazos: 12, publicacoes: 9, followup: 3, indicacoes: 4 }`.
- `POST /api/demo/restaurar` (gestão, só no modo de exemplo) → refaz os dados de exemplo.

## 3. Cliente do Bitrix24 (`crm/bitrix.js`) — interface de `ctx.bx`

```js
const bx = Bitrix.criar(webhook, buscar = fetch, opcoes = {});
    // webhook: 'https://<portal>/rest/<usuário>/<chave>/'. Vazio ou fora desse formato: o cliente nasce desligado (um aviso no console, sem repetir o endereço)
    // opcoes, com os padrões: { tempoLimite: 20000 /*ms por pedido REST*/, tempoArquivo: 60000 /*ms do envio e do download de arquivo*/,
    //   simultaneos: 2 /*pedidos ao mesmo tempo por cliente, e no máximo isso de cada pedido em curso na fila (raia); o resto espera*/, esperas: [600, 1500, 4000] /*ms entre as novas tentativas*/,
    //   maxDownload: 50 MB /*bx.baixar acima disso → Erro 413*/, agora: Date.now /*relógio do que fica guardado: dic 10 min, usuários 5 min*/,
    //   ritmo: 2, rajada: 40 /*limitador: no máximo `ritmo` pedidos por segundo em média, com folga de `rajada` (o balde do Bitrix24 é de 50 a 2/s;
    //   os 10 que sobram são do Portal do Parceiro); 0 desliga*/,
    //   lote: 50 /*comandos por batch na leitura das páginas de bx.todos; 0 desliga*/, mudancas: () => 0 /*só para o de mentira: mexidas fora do cliente*/ }
    // Nova tentativa só sem risco de gravar em dobro: limite de requisições (QUERY_LIMIT_EXCEEDED), HTTP 503 e queda de rede — em método que cria
    // registro (…add, addsubfolder, uploadfile), queda de rede só se o pedido nem saiu. Tempo esgotado só se repete em leitura (…list, …get,
    // getchildren, fields, batch, download), uma vez, e só se o pedido ainda tem ao menos 1 s de prazo. A vaga na fila é solta enquanto se espera
    // entre uma tentativa e outra (quem espera não segura a fila), e cada tentativa passa de novo pelo limitador.
bx.conectado                              // true quando há webhook válido. Desligado, toda função (menos dx e limparCache) → Erro 503 "Bitrix24 não conectado."
Bitrix.noPedido(sinal, fn, { ate }) → promessa de fn()   // do módulo bitrix.js (não do cliente): roda fn como um pedido. ate: instante (ms) do fim do
    // prazo do pedido — cada chamada usa no máximo o que falta até lá. As chamadas que fn fizer, em qualquer
    // cliente, dividem uma raia (no máximo `simultaneos` dela na fila do cliente de cada vez) e, quando `sinal` (AbortSignal, ou null = não desiste)
    // dispara, o que ainda esperava vaga sai da fila, a chamada no ar é cancelada, não há nova tentativa e tudo recusa com sinal.reason (sem nada no
    // registro). O servidor já roda todo pedido e toda rotina assim (seção 2); módulo não chama. As cargas guardadas (dic, usuários) rodam à parte.
await bx.chamar(metodo, params)           // devolve d.result; falha → Erro 502 "O Bitrix24 não respondeu…" (detalhe só no log)
await bx.todos(metodo, params, max=3000, quieto=false)  // todas as páginas (start/next). Passou de max: corta e anota no log ("a lista passou de N itens
                                          // e foi cortada") — menos com quieto: true, quando o corte é o que se quer (a sonda que só pergunta "existe algum?")
                                          // A 1ª página vem sozinha; pelo total dela, as outras vêm em batch (até `lote` páginas por pedido, os batches em
                                          // paralelo), na ordem. Filtro com true/false/null não cabe na consulta do batch (viraria "" e a condição sumiria):
                                          // essas listas seguem página a página. Erro de uma página dentro do batch → a lista inteira falha (502).
await bx.juntos(fn)                       // roda fn; dentro dela, as 1ªs páginas de bx.todos (negocios, empresas, contatos, usuários, dic…) que o mesmo pedido
                                          // pede na mesma volta do laço de eventos (os ramos de um Promise.all) saem num batch só (até `lote` por batch),
                                          // cada uma com o mesmo envelope (result, next, total) da chamada avulsa; o resto da lista segue como acima.
                                          // Uma sozinha na volta sai avulsa; filtro com true/false/null sai avulso, depois do batch. Comando recusado com
                                          // QUERY_LIMIT_EXCEEDED é repetido sozinho (novas tentativas de sempre); outro erro recusa só aquela lista (502);
                                          // o batch que falha recusa todas as dele. Fora de juntos nada muda (o roteiro crm/testes/real.js não usa batch).
                                          // Sem conexão, só roda fn. Nos módulos: D.juntos(ctx, fn) (seção 5).
await bx.contar(funil, filtro={})         // quantos negócios: o total da 1ª página, pedida só com o ID (selos, contagens)
bx.gravacoes()                            // número que sobe a cada gravação feita por este cliente (D.guardado descarta o que guardou quando muda)
await bx.dic()                            // { etapas:{[funil]:[{id,nome,tipo}]}, listas:{[CAMPO]:[{id,nome}]}, listasEmpresa:{…} } — guardado 10 min
bx.dx('NUMERO')                           // 'UF_CRM_DX_NUMERO'
await bx.campos({ TESE: 'Revisão de veículos', ORCVALOR: 2500, URGENTE: true, ENVEM: iso, ADVOGADO: '905', ITENS: ['a','b'] })
                                          // códigos curtos → campos do Bitrix24 no formato certo, pelo tipo em bitrix/campos.json
                                          // (lista: nome → id; dinheiro: número → "2500|BRL"; sim/não → '1'/'0'; '' ou null limpa). Código desconhecido ou nome fora da lista → erro
bx.limparCache()
// etapas e listas (sempre por NOME; os ids mudam de portal para portal)
await bx.etapa(funil, nome) → STAGE_ID          await bx.nomeEtapa(funil, stageId) → { nome, tipo }
await bx.lista(campo, nome) → id                await bx.nomeLista(campo, id) → nome   (campo curto: 'TESE')
// negócios — funil: 'Indicações' | 'Trabalhista' | 'Diligências da parceira' | 'Publicações' | 'Chamados' | 'Faturas' | 'Despesas'
await bx.negocios(funil, filtro={}, {ordem, max, quieto, select})   // sempre com CATEGORY_ID do funil; select ['*','UF_*']
                                          // select: só os campos brutos pedidos (mais ID, CATEGORY_ID e STAGE_ID). Os mapeadores do domínio deixam vazio o
                                          // campo que não veio: select parcial só para quem lê poucos campos de muitos negócios e sabe quais usa (#executiva),
                                          // nunca para o que é mostrado inteiro ou gravado de volta. quieto: o corte em max não vai para o log
await bx.negocio(id, funil)                         // bruto; 404 se não existe ou é de outro funil
await bx.criarNegocio(funil, etapaNome, campos) → id
await bx.mudarNegocio(id, campos, { negocio })      await bx.moverNegocio(id, funil, etapaNome, campos={}, { negocio })
                                          // negocio: o registro bruto que quem chama acabou de ler (mesmo ID). moverNegocio confere o funil nele (CATEGORY_ID; outro → 404)
                                          // em vez de ler o negócio de novo; mudarNegocio o usa para limpar campo de arquivo sem reler
await bx.apagarNegocio(id)
// pessoas
await bx.usuarios() → [{ id:'11', nome, cargo, ativo }]   (5 min)        await bx.nomeUsuario(id) → string
await bx.contatos(ids) → Map(id → { id, nome, cpf(dígitos), telefone, email, lgpdEm, telefones? })   // telefones (todos) só quando há mais de um; o caso também leva
await bx.contatoPorDoc(doc) → contato | null        // CPF (11 dígitos) ou CNPJ (14), com ou sem pontuação; outro tamanho → null sem pedido
await bx.criarContato({ nome, cpf, telefone, email, lgpdEm }) → id   // lgpdEm: consentimento, com o acerto de fuso de bx.campos
await bx.mudarContato(id, { telefone, email, lgpdEm })   // grava só o que vier; telefone e e-mail entram como mais um; lgpdEm '' ou null apaga; 404 se não existe
await bx.corrigirContato(id, { telefone, email }) → { telefone: true, email: true }   // só o que mudou. O valor novo passa a ser o principal, no lugar do primeiro; se já estava mais abaixo na lista, troca de lugar; igual ou vazio não grava; 404 se não existe
await bx.empresas(filtro={}, { ordem, max = 3000, monitorados }) → [{ id, nome, tipo, codigo, cnpj, pacote, diaVenc, finEmail, finWhats, sitPortal, termosEm, termosVenc }]   // ordem padrão { TITLE: 'ASC' }; monitorados: true junta `monitorados` (itens brutos de DOCSMONIT, com CPF inteiro: quem pede mascara antes de responder)
await bx.empresa(id) → idem | null                  await bx.criarEmpresa({ nome, cnpj, tipo }) → id       await bx.mudarEmpresa(id, campos)
// linha do tempo do negócio
await bx.comentarios(negocioId) → [{ id, quando, autorId, texto }]       await bx.comentar(negocioId, texto) → id
// Drive
await bx.filhos(pastaId) → [{ id, nome, tipo:'pasta'|'arquivo', tamanho, em, paiId }]
await bx.subpasta(paiId, nome) → id (acha ou cria)   await bx.enviar(pastaId, nome, base64) → { id, nome, tamanho, em }
await bx.baixar(arquivoId, { arquivo }) → { nome, bytes }   // arquivo: o registro bruto já lido (de arquivoDentro): sem disk.file.get de novo
await bx.dentroDe(id, raizId, tipo='arquivo') → boolean (sobe pelos pais). Bitrix24 falhando na subida não é "não": Erro 502 (503 no limite de pedidos)
await bx.arquivoDentro(id, raizId, memo) → registro bruto do arquivo | null   // a mesma subida; memo (Map) serve a vários arquivos num pedido (o .zip):
                                          // cada pasta é lida uma vez, também quando os arquivos sobem ao mesmo tempo
await bx.apagarArquivo(id)                           await bx.pasta(id) → { id, nome, paiId } | null
// tarefas (espelho dos prazos)
await bx.criarTarefa({ titulo, descricao, responsavelId, prazo, negocioId }) → id
await bx.mudarTarefa(id, campos)    await bx.concluirTarefa(id)    await bx.apagarTarefa(id)
```
Formatos do Bitrix24 que o cliente já trata (e o de mentira imita): lista = id do item (string); vários valores = array; dinheiro = `"2500|BRL"`; sim/não = `"1"`/`"0"`; data = `"2026-12-20T03:00:00+03:00"` (usar os 10 primeiros caracteres); data e hora = ISO; funcionário = id.
`criarNegocio`, `mudarNegocio` e `moverNegocio` recebem campos brutos do Bitrix24 (`TITLE`, `COMPANY_ID`, `CONTACT_ID`, `ASSIGNED_BY_ID`, `UF_CRM_DX_*`…): monte os `UF_CRM_DX_*` com `await bx.campos({...})`. Filtros de `negocios` também são brutos (`{ [bx.dx('ADVOGADO')]: '905', '>=DATE_CREATE': '2026-12-01' }`).
Campo de arquivo único (tipo `arquivo` sem `varios` em `bitrix/campos.json`: hoje `COMPROV` e `REPCOMP`): o Bitrix24 ignora calado o `''` e o arquivo ficaria. Por isso `mudarNegocio` (e `moverNegocio`, que passa por ele) com `''` ou `null` num desses campos lê o negócio antes e manda tirar o arquivo que está lá (`{ id, remove: 'Y' }`); campo que já estava vazio sai do pedido, e sem mais nada a gravar só lê. Trocar o arquivo (`{ nome, base64 }` por `bx.campos`) não precisa da leitura.
Onde este documento e o código do Portal (`portal/bitrix.js`) divergirem sobre como um dado fica no Bitrix24, vale o Portal: os dois apps leem os mesmos registros.

## 4. Convenções de dados no Bitrix24 (iguais às do Portal do Parceiro — não mudar)

- **Funis** (`ids.json`): Indicações 17 (também recebe defesas, Tese = "Defesa da empresa"), Trabalhista 21, Diligências da parceira 23, Publicações 15, Chamados 25, Faturas 29 (também parcelas de acordo, Tipo de fatura = "Parcela de acordo"), Despesas 31.
- **Dono do caso:** `COMPANY_ID` = empresa parceira (vazio em cadastro manual e trabalhista); `CONTACT_ID` = cliente (CPF no campo do contato `UF_CRM_HUB_CPF`, só dígitos); `UF_CRM_DX_ADVOGADO` e `UF_CRM_DX_COMERCIAL` = id do usuário do Bitrix24. `proprios`: advogado vê onde `ADVOGADO == ctx.u.id`; comercial vê onde `COMERCIAL == ctx.u.id`.
- **Número:** `SOL-<ano>-<id com 4 dígitos>` (indicações, defesas e cadastro manual no funil 17), `TRB-<ano>-<id 4 dígitos>` (funil 21), `CH-<id 4 dígitos>` (chamados).
- **Conversa com a parceira** (linha do tempo do negócio): comentário que começa com `[Para a parceira]` aparece no Portal como resposta da DEXSATA; a parceira escreve com `[Portal do Parceiro] <nome>\n<texto>`. Qualquer outro comentário é interno: a parceira não vê.
- **Checklist de documentos** (`UF_CRM_DX_CHECKLIST`, JSON): `{ "<item>": { "situacao": "enviado"|"nao_aplica", "arquivos": [{ id, nome, tamanho, em }], "justificativa": "" } }`; item ausente = pendente. Itens de `regras.checklist(tese)` (`revisional`, `defesa_empresa`, `trabalhista`).
- **Drive:** `Clientes/<CPF> - <Nome>/<número do caso>/<categoria>`; defesa sem cliente: `Clientes/Empresa <id>/<número>/…`. A pasta do caso fica em `UF_CRM_DX_PASTA`. Categorias: `Pedido da parceira`, `Retornos da parceira`, `Juízo e decisões`, `Protocolos`, `Peças do escritório`, `Indicação e termos aceitos`, `Documentos do cliente` (trabalhista). Acervo: `Jurisprudências` (id 43) e `Modelos de peça` (id 45).
- **Diligência da parceira** (funil 23): `TITLE`, `COMPANY_ID`, `CASO` (id do caso), `PEDIDO`, `ITENS` (vários), `VENCE`, `PRZFATAL`, `CIENCIAEM/POR`, `CONCLUSAO`, `MOTBAIXA`, `TENTATIVAS` (JSON `{ itens: { "1": {id,nome,tamanho,em} }, tentativas: [...] }`), `INFOHIST`, `RISCOEM/POR`, `DECISAO`, `ORIENT`, `RECUSAS`, `MAISPRAZO`. Etapas: Novo · dar ciência → Em andamento → Com o advogado · validando → Cumprido e baixado | Baixado a pedido, com termo de risco | Cancelado.
- **Trabalhista:** fase do processo fica em `FASEDET` com os nomes de `regras.FASES_TRAB` (a lista `FASE` só tem as fases do revisional).
- **Receita sem tipo:** negócio no funil Faturas com `FATTIPO` vazio = "Outras receitas" (lançamento manual).

### Transições do lado DEXSATA — `D.transicao(ctx, id, acao, dados)`
Cada ação só vale a partir das etapas de origem; fora delas → Erro 409. Sempre: grava campos, registra no histórico (seção 5) e audita.

Funil Indicações:
| ação | de | para | quem | grava |
|---|---|---|---|---|
| `anuencia-sim` | Aguardando anuência do cliente; Cliente respondeu NÃO (o cliente esclareceu e concordou) | tese com orçamento → Aguardando precificação; senão → Aguardando distribuição | diretor, coord_adm, coord_tecnico | ANURESP=SIM, ANUEM; `dados.como` (texto ≥ 10) vai para o histórico |
| `anuencia-nao` | Aguardando anuência do cliente | Cliente respondeu NÃO | idem | ANURESP=NÃO, ANUEM; comentário para a parceira. Como na página 24 do layout, o NÃO não encerra: o pedido fica pendente nessa etapa até o cliente esclarecer (aí vale `anuencia-sim`) ou a parceira pedir o cancelamento; as telas de anuência listam esses pedidos como "Cliente respondeu NÃO · aguardando esclarecimento" |
| `cancelar` | Aguardando anuência do cliente; Cliente respondeu NÃO | Cancelada | diretor, coord_tecnico | MOTENC=`dados.motivo` (≥ 10); comentário para a parceira |
| `desfazer-anuencia` | Aguardando precificação; Aguardando distribuição (com ANURESP=SIM e sem orçamento; senão 409) | Aguardando anuência do cliente | diretor, coord_tecnico | ANURESP=Sem resposta, ANUEM vazio; `dados.motivo` (≥ 10) no histórico |
| `precificar` | Aguardando precificação | Orçamento para aprovar | diretor, coord_tecnico | ORCVALOR (`dados.valor` > 0), ORCSIT=Enviado, ORCEM; comentário para a parceira |
| `corrigir-orcamento` | Orçamento para aprovar | (mesma) | diretor, coord_tecnico | ORCVALOR (`dados.valor` > 0 e diferente do atual); histórico "valor corrigido de X para Y" e comentário para a parceira |
| `recuperar-orcamento` | Orçamento recusado | Orçamento para aprovar | comercial, coord_tecnico, diretor | ORCVALOR (o mesmo; `dados.valor` > 0 só coord_tecnico e diretor), ORCSIT=Enviado, ORCEM, MOTENC limpo; `dados.nota` (até 500) vai para o histórico e para a parceira; comentário para a parceira. Ação **interna** (`interna: true`): só `D.recusas.decidir` a chama (crm/dominio/recusas.js); `acoesPossiveis` não a lista e a pasta não a aceita |
| `distribuir` | Aguardando distribuição | Com o advogado · conferência | diretor, coord_tecnico | ADVOGADO=`dados.advogadoId`, ASSIGNED_BY_ID, DISTEM |
| `aceitar-pasta` | Com o advogado · conferência | Aprovada · em elaboração | advogado do caso, coord_tecnico, diretor | ACEITEEM, LIMPROT = hoje + `dias_protocolo` úteis; cria prazo "Petição inicial" (defesa: "Contestação", fatal = PRZDEFESA) |
| `devolver-pasta` | Com o advogado · conferência | Devolvida · complementar documentos | idem | `dados.orientacao` (≥ 10) como comentário para a parceira |
| `reprovar` | Com o advogado · conferência, Aguardando distribuição | Reprovada | idem | MOTENC=`dados.motivo` (≥ 10); comentário para a parceira; `dados.cancelarPrazos` (sim/não, opcional) cancela também os prazos em curso e as diligências abertas do caso, com o mesmo motivo |
| `protocolar` | Aprovada · em elaboração | defesa → Em defesa · processo ativo; senão → Protocolada · processo ativo | idem | PROTEM, PROCESSO (CNJ, 20 dígitos), TRIBUNAL, FASE=Distribuído, FASEEM, ULTMOVEM |
| `movimentar` | Protocolada · processo ativo, Em defesa · processo ativo | (mesma) | idem | FASE, FASEDET, FASEEM, ULTMOVEM, e opcionais TRIBUNAL, PARTECONT, VLCAUSA |
| `encerrar` | Protocolada · processo ativo, Em defesa · processo ativo | Encerrada com êxito \| Encerrada sem êxito (`dados.exito`) | idem | RESULTADO, MOTENC; `dados.cancelarPrazos`, como em `reprovar` |
| `corrigir-processo` | Protocolada · processo ativo, Em defesa · processo ativo (com número) | (mesma) | idem | PROCESSO=`dados.processo` (CNJ válido, diferente do atual), também nos prazos em curso; o número antigo fica no histórico |
| `reabrir-caso` | Encerrada com êxito, Encerrada sem êxito, Reprovada | encerrada → Em defesa · processo ativo (defesa) ou Protocolada · processo ativo; reprovada → Com o advogado · conferência (se já tinha advogado) ou Aguardando distribuição | só diretor | limpa RESULTADO e MOTENC; `dados.motivo` (≥ 10) no histórico; comentário para a parceira. Prazo cancelado não volta |
| `redistribuir` | Com o advogado · conferência, Aprovada · em elaboração, Protocolada · processo ativo, Em defesa · processo ativo | (mesma) | diretor, coord_tecnico | ADVOGADO, ASSIGNED_BY_ID, DISTEM; prazos abertos do caso passam ao novo advogado |

Funil Trabalhista:
| ação | de | para | quem | grava |
|---|---|---|---|---|
| `qualificar` | Novo lead | Em qualificação | comercial, coord_tecnico, diretor | COMERCIAL (se vazio) |
| `enviar-contrato` | Em qualificação | Contrato enviado | idem | CONTENVEM (`dados.enviadoEm`, AAAA-MM-DD, opcional; não futura; sem ela, agora) |
| `contrato-assinado` | Contrato enviado | Assinado · reunião | idem | CONTASSEM (`dados.assinadoEm`, como `enviadoEm`, e nunca antes do envio), REUNIAOEM (`dados.reuniaoEm`, opcional) |
| `pedir-documentos` | Assinado · reunião | Documentos pendentes | idem | — |
| `enviar-pasta` | Documentos pendentes, Assinado · reunião | Pasta com a advogada | idem | ADVOGADO=`dados.advogadoId`, DISTEM; exige checklist trabalhista sem pendência |
| `devolver-comercial` | Pasta com a advogada | Documentos pendentes | advogado do caso, coord_tecnico, diretor | `dados.motivo` (≥ 10) no histórico |
| `conferir-iniciar` | Pasta com a advogada (sem ACEITEEM) | (mesma) | idem | ACEITEEM, LIMPROT (= hoje + `dias_protocolo_trab` úteis, ou `dados.limite` se o parâmetro não foi definido); cria prazo "Petição inicial" |
| `protocolar` | Pasta com a advogada | Protocolada · processo ativo | idem | PROTEM, PROCESSO, TRIBUNAL, FASEDET="Distribuído", FASEEM, ULTMOVEM |
| `movimentar` | Protocolada · processo ativo | (mesma) | idem | FASEDET (um de FASES_TRAB), FASEEM, ULTMOVEM |
| `desqualificar` | Novo lead, Em qualificação, Contrato enviado, Assinado · reunião, Documentos pendentes | Desqualificado | comercial, advogado, coord_tecnico, diretor | MOTDESQ |
| `reabrir-lead` | Desqualificado | Em qualificação | advogado, coord_tecnico, diretor | limpa MOTDESQ |
| `encerrar` | Protocolada · processo ativo | Encerrada com êxito ou acordo \| Encerrada sem êxito | advogado do caso, coord_tecnico, diretor | RESULTADO, MOTENC; resultado "Acordo" exige acordo registrado (ACVALOR ou parcela não cancelada), senão 409 "… Registre antes em Acordos e repasses…" |

## 5. Domínio (`crm/dominio.js`) — o que os módulos chamam

```js
const D = require('../dominio');
D.dx(c)  D.sim(v)  D.dinheiro(v)→número  D.moeda(n)→"1234.56|BRL"  D.dia(v)→'AAAA-MM-DD'|''  D.ler(json, padrao)
D.MARCA_DEXSATA  D.MARCA_PARCEIRA  D.FUNIS (nomes)  D.CATEGORIAS_DRIVE
D.pdf(nome, base64, maxBytes=10MB) → { nome, base64 }    // valida .pdf, base64, %PDF-, tamanho; Erro 400/413
D.word(nome, base64, maxBytes=10MB)                       // .docx (assinatura PK)
D.Erro                                                     // erro com status: throw new D.Erro(409, 'mensagem para a pessoa'). O núcleo responde com o status e a
                                                           // mensagem, como o Erro de crm/server.js; erro sem status (Error) é engano de programação e vira 500
D.nomeArquivo(texto) → nome sem \ / : * ? " < > | nem caractere de controle, espaços juntados, até 120 caracteres ('' quando nada sobra)
D.numeroCaso(funil, id, ano) → 'SOL-2026-0012' | 'TRB-2026-0012' | 'CH-0012' | ''   // seção 4; sem ano, o de hoje em Brasília; funil sem número próprio → '';
                                                           // funil fora dos 7, id que não é inteiro positivo ou ano fora de 2000–2999 = Error
D.cnjValido(texto) → boolean                               // 20 dígitos (pontos, traços e espaços ignorados) e dígito verificador pelo módulo 97; nunca lança (D.cnj é quem recusa com 400)

// leitores do que a pessoa digita (recusa = Erro 400 com a mensagem para ela) e o pacote ZIP
D.texto(v, nome, { min = 0, max = 2000, linha = false }) → texto limpo     // sem controle e sem marcas de direção (U+202A–U+202E, U+2066–U+2069); o mínimo conta só o que se lê;
    // só invisível = vazio: obrigatório → "<nome>: preencha.", opcional → ''; passou do máximo → "<nome>: no máximo N caracteres." (recusa, não corte)
D.oQueSeLe(t) → só o que se lê do texto (letras, números, pontuação e símbolos)
D.reais(v, nome, opcional = false) → número em reais, com centavos (null quando opcional e vazio)
    // 1234.56 | "1234.56" | "3.000,00" | "3000,5" | "R$ 3.000": milhar com ponto só em grupos de 3, vírgula decimal até 2 casas, ponto decimal só com 1 ou 2 casas;
    // zero, negativo, acima de 1 bilhão ou formato estranho → "<nome>: valor inválido."; vazio obrigatório → "<nome>: informe o valor."
D.cnj(v, nome = 'Número do processo') → '0000000-00.0000.0.00.0000'      // com ou sem pontuação na entrada; dígitos verificadores conferidos
D.zipPartes(arquivos, quando) → { partes, tamanho }   // o mesmo pacote de D.zip, sem juntar: os bytes de cada arquivo entram sem cópia; a rota devolve
    // { arquivo: { nome, tipo, partes } } e o núcleo manda as partes em sequência (o .zip de 80 MB não ocupa 160 MB)
D.zip(arquivos, quando) → Buffer    // arquivos [{ nome, bytes }]; ZIP sem compressão, nomes em UTF-8 (bit 11), nome repetido (sem diferenciar maiúsculas) vira
    // "nome (2).ext"; nome limpo como D.nomeArquivo (sem barras: nada sai da pasta); data e hora de cada arquivo = as de Brasília no instante `quando` (ctx.agora())

// leitura já mapeada. c = contexto de nomes carregado em lote
await D.contexto(ctx, negociosBrutos) → c
D.caso(c, d) → { id, funil:'Indicações'|'Trabalhista', numero, titulo, tese, defesa, trabalhista, origem, etapa, etapaTipo, movidoEm /* quando entrou na etapa de agora: MOVED_TIME em ISO; '' sem valor */, urgente, resumo,
  empresaId, empresa, contatoId, cliente, cpf, cpfMascarado, telefone, email, advogadoId, advogado, comercialId, comercial,
  criadoEm, enviadoEm, enviadoPor, anuencia:{resposta, em, msg1Em, lembretes}, distribuidoEm, aceiteEm, limiteProtocolo, protocoladoEm,
  processo, tribunal, parteContraria, fase, faseDetalhe, faseEm, ultimaMovimentacao, valorCausa, resultado, motivoEncerramento,
  orcamento:{valor, situacao, em}, defesaDados:{contra, autor, tipoAcao, arEm, prazoDefesa, audiencia, audienciaEm},
  trab:{campanha, pedidos[], vinculo, periodo, reclamada, contratoEnviadoEm, contratoAssinadoEm, reuniaoEm, motivoDesq, acordo:{valor, parcelas, perc}},
  docs:{total, resolvidos}, pastaId }
D.checklist(c, d) → [{ n, item, nome, situacao, arquivos, justificativa, modelo, multiplo }]
D.diligencia(c, d)  D.publicacao(c, d)  D.chamado(c, d)  D.fatura(c, d)  D.despesa(c, d)     // ver campos em bitrix/campos.json
await D.casos(ctx, { funil, filtro, modulo, max, checklist }) → lista mapeada, respeitando `proprios` do módulo; [] para funil que o perfil não alcança
    // checklist: true → cada caso leva também `checklist` (o de D.checklist(c, d)), sem leitura a mais
await D.casoPorId(ctx, id, { modulo }) → { d, caso }     // 404 também quando é `proprios` e não é dele, e quando o perfil não alcança o funil do caso
    // funis alcançados: quem tem o módulo de um funil e não o do outro só alcança o dele, por qualquer módulo e mesmo sendo o dono no Bitrix24
    // (o comercial: `leads` sim, `indicacoes` não — nem por prazos, acordos ou desempenho). Sem módulo de funil nenhum (o financeiro): os dois.
    // A opção { caso: d } de followups.criar e de D.ia segue a mesma regra
await D.transicao(ctx, id, acao, dados) → { etapa, avisos? }
    // Uma transição de cada vez por caso (D.umPorVez, chave caso:<id>). Depois de gravar, relê a etapa: se o caso não está onde a ação o pôs (o Portal
    // ou o Bitrix24 mudou ao mesmo tempo — outro processo, sem trava em comum), avisa quem fez ("O caso foi gravado, mas logo em seguida estava na
    // etapa …"), grava etapaDivergente no detalhe da auditoria e uma linha no log. Releitura que falha vira o aviso "Não deu para conferir a etapa…".

// uma de cada vez e o que fica guardado (crm/dominio/vez.js)
await D.umPorVez(chave, fazer) → o que fazer() devolver   // a trava do CRM inteiro: dois módulos que mexem no mesmo registro usam a mesma chave
    // ('caso:<id>', 'msg1:<id>' — o registro da mensagem 1 de #anuencias e de #ia —, 'parceira:<id>' — o aviso à parceira das duas telas —, 'pub:<id>',
    // 'fatura:<id>', 'diligencia:<id>', 'gerar:<AAAA-MM>'…). Vale dentro deste processo. Quem já está dentro de uma chave não pede a mesma de novo.
D.REPETIDO_MS (10 min)   D.recente(ctx, quando) → boolean   // a mesma mensagem sobre o mesmo item a menos disto da anterior é o pedido repetido (409)
await D.historico.repetido(ctx, casoId, titulo, texto) → boolean   // a mesma mensagem já está no histórico do caso há menos de D.REPETIDO_MS
await D.juntos(ctx, fn) → o que fn devolveu; as leituras de listas que fn faz ao mesmo tempo saem num batch só (bx.juntos, seção 3). As telas
  que leem muito (painéis de dre, publicações, prazos e agenda .ics, anuências, funil, faturas, executiva) rodam inteiras dentro dele, com as
  leituras independentes num Promise.all e as que têm cadeia própria (chamados, diligências) correndo por fora, esperadas só onde o resultado entra.
await D.guardado(ctx, chave, ms, carregar, { gravacoes = true }) → o que carregar() devolveu, guardado `ms` (relógio do app) por cliente do Bitrix24.
    // gravacoes: qualquer gravação deste cliente (bx.gravacoes) descarta na próxima leitura. A carga é um pedido à parte: quem desiste sai com o motivo do
    // seu sinal e a carga só é cancelada quando ninguém espera por ela; falha não fica guardada. Só o que não depende de quem pede (a permissão vem antes).
    // Em uso: 'executiva:<mês>:<dia>' (3 min), 'selo:publicacoes' (1 min), 'selo:indicacoes' (1 min), 'selo:perfis' (5 min, sem gravacoes), 'acervo:<classe>' (10 min, sem gravacoes: enviar e apagar descartam)
D.esquecer(ctx, prefixo)                                    // descarta o guardado com chave que começa com o prefixo
await D.noMaximo(promessa, ms, senao)                      // o que a promessa der em até `ms`, senão `senao` (selo que não pode esperar um serviço lento)
D.EH_ADVOGADO                                              // condição SQL de quem recebe caso e prazo: perfil 'advogado' ou a marca atua_advogado. Toda lista de advogados usa esta
await D.recusas.decidirCaso(ctx, casoId, …)                // decide o orçamento recusado que a rotina não registrou (automação desligada): cria a linha já decidida
await D.recusas.reabrir(ctx, id, { motivo })               // perdida ou definitiva volta a aberta, com follow-up novo e os 15 dias recontados; só diretor e coord_tecnico

// prazos: valem os do banco do app; cada prazo tem uma tarefa-espelho no Bitrix24 (se a criação da tarefa falhar, o prazo vale do mesmo jeito)
await D.prazos.criar(ctx, { casoId, tipo, prioridade, advogadoId, inicio, dataInterna, dataFatal, publicacaoId, auto }) → id
D.prazos.listar(ctx, { advogadoId, status, de, ate, casoId }) → linhas        D.prazos.obter(ctx, id) → linha (404 se não existe, se é `proprios` e não é dele
    // e também se é de um funil cujo módulo o perfil não tem). Os dois só alcançam os funis do perfil (`indicacoes` dá Indicações, `leads` dá Trabalhista;
    // prazo sem funil gravado vale como Indicações): o "ver" de prazos do comercial é só o do funil trabalhista. Quem tem os dois módulos vê como sempre
await D.prazos.ciencia(ctx, id)        await D.prazos.reagendar(ctx, id, { data, motivo })   // nunca além do prazo fatal
await D.prazos.cumprir(ctx, id, { arquivo:{nome, base64} } | { semProtocolo:'justificativa ≥ 10' })
await D.prazos.transferir(ctx, id, advogadoId)     await D.prazos.cancelar(ctx, id, motivo)     // só diretor e coord_tecnico
await D.prazos.corrigirFatal(ctx, id, { data, motivo })   // só diretor e coord_tecnico; se a nova fatal é anterior à data interna, a interna vem junto
await D.prazos.cancelarDoCaso(ctx, casoId, motivo) → quantos   // só para D.transicao (encerrar e reprovar): quem pode já foi conferido lá
await D.prazos.priorizar(ctx, id, 'P1'|'P2'|'P3')                                               // só diretor e coord_tecnico
D.prazos.nivelDe(tipo) → 'N1'|'N2'|'N3'            // regras.TIPOS_PRAZO

// histórico do caso: grava em `eventos` e, como cópia, um comentário interno no Bitrix24 (com a marca, se paraParceira)
await D.historico.registrar(ctx, { casoId, prazoId, tipo, titulo, texto, paraParceira })   // tipo: prazo|cliente|parceira|coordenador|processo|documento|anotacao|sistema
await D.historico.doCaso(ctx, casoId, { funil, negocio }) → [{ quando, tipo, titulo, texto, quem }] (eventos + conversa da parceira + datas do negócio), do mais antigo ao mais novo
    // negocio: o negócio bruto já lido (o `d` de D.casoPorId) — o caso não é relido; tem de ser o deste caso (outro = Error), e quem vê continua conferido
    // quem vê: quem tem o módulo do funil do caso (sem ele → 404, mesmo com o de prazos); com `proprios` no funil e nos prazos, só o dono do caso
    // ou quem tem (ou teve) prazo nele (o advogado do prazo transferido); sem nenhum dos três módulos (indicacoes, leads, prazos) → 403
    // paraParceira: a mensagem (o texto; sem texto, o título) sem nada para ler não sai → 400
D.historico.TIPOS          // ['prazo', 'cliente', 'parceira', 'coordenador', 'processo', 'documento', 'anotacao', 'sistema'] (congelada)
D.historico.MARCA_INTERNA  // '[CRM DEXSATA · interno]': começo da cópia interna na linha do tempo do negócio — sempre antes do que a pessoa digitou,
                           // para nenhuma cópia começar com uma marca do Portal (a parceira veria)

// tempo de trabalho
D.tempo.CATEGORIAS         // ['peca', 'conferencia', 'ia', 'audiencia', 'reuniao'] (congelada)
D.tempo.registrar(ctx, { categoria:'peca'|'conferencia'|'ia'|'audiencia'|'reuniao', prazoId, minutos })
D.tempo.indice(ctx, { dias:30 }) → [{ advogadoId, nome, n1, n2, n3, minPadrao, minLiquido, minIndireto:{conferencia, ia, audiencia}, indice (null sem tempo), atrasados, reagendados }]

// arquivos do caso
await D.arquivos.pasta(ctx, d, categoria) → id          await D.arquivos.listar(ctx, d) → [{ categoria, arquivos:[{ id, nome, tamanho, em }] }]
await D.arquivos.enviar(ctx, d, categoria, nome, base64) → { id, nome, tamanho, em }
await D.arquivos.baixar(ctx, d, arquivoId, { memo }) → { nome, bytes }     // 404 se o arquivo não está debaixo da pasta do caso; 502/503 se o Bitrix24
    // falhou na conferência. O registro lido na conferência é o do download (um disk.file.get por arquivo); memo (new Map()) para vários arquivos num pedido
D.acervo.CLASSES           // ['Jurisprudências', 'Modelos de peça'] (congelada): as classes que D.acervo.* aceitam; outra → 404
await D.acervo.listar(ctx, 'Jurisprudências'|'Modelos de peça', { soGuardado }) → [{ id, nome, categoria /*subpasta, '' na raiz*/, tamanho, em }]
    // guardada 10 min por classe (D.guardado), descartada por enviar e apagar; o que mudar direto no Drive aparece em até 10 min. soGuardado: só o que já
    // está guardado, sem pedir nada ao Bitrix24 (null quando não há) — #pastas e #prazo leem as jurisprudências só na seção/aba delas e, nas outras,
    // mostram a contagem guardada ou { carregar: true }
await D.acervo.baixar(ctx, classe, id) → { nome, bytes }      await D.acervo.enviar(ctx, classe, categoria, nome, base64)      await D.acervo.apagar(ctx, classe, id)

// parâmetros do escritório (tabela config). Sem valor definido → null
D.param(ctx, chave)     D.definirParam(ctx, chave, valor)     D.PARAMS  // { chave: { rotulo, tipo:'inteiro'|'percentual'|'sim_nao', padrao } }

// ligação com o Portal do Parceiro (crm/dominio/portal.js) — o módulo perfis (Acesso ao Portal) e, só para ler /interno/auditoria, o indicacoes
const cli = D.portal.cliente(ctx)   // no modo de exemplo, o Portal de mentira (em memória, por banco de exemplo, sem rede); senão o de verdade,
                                    // ou Erro 503 "Ligação com o Portal não configurada." sem DX_PORTAL_URL/DX_INTERNO_TOKEN válidos
await cli.chamar('/interno/usuarios', corpo, { idempotente })   // POST com o segredo SÓ no cabeçalho X-DX-Interno; tempo-limite por pedido
    // (rede.tempoMs, 15 s) e total (rede.totalMs, 22 s: abaixo dos 30 s em que a casca desiste). Portal dormindo — 502/503/504 do gateway
    // sem o JSON { erro } do Portal, ou página/JSON "waking"/BH_SERVER_WAKING, com ou sem Retry-After — é repetido com espera em qualquer
    // operação (o pedido não chegou ao Portal); sem acordar no total → 503 "O Portal está acordando, tente de novo em 1 minuto.".
    // Tempo esgotado e queda de conexão no meio só se repetem com idempotente (listar, mudar situação); na liberação e no convite → 504
    // "…Atualize a lista antes de tentar de novo…" ou 502 (conexão recusada antes de enviar repete sempre). Resposta do Portal com { erro }:
    // 4xx repassado com a mensagem dele; 404 "Endereço não encontrado." (segredo ou endereço errado) → 502 "…Confira DX_PORTAL_URL e
    // DX_INTERNO_TOKEN…"; 429 → 503; 5xx → 502/503 com a mensagem. O segredo nunca entra em registro, erro, auditoria ou resposta.
cli.link(token) → '<DX_PORTAL_URL>/#convite=<token>'   // o formato que portal/public/index.html abre; token fora do formato → 502
D.portal.configurado()   D.portal.rede (os testes trocam buscar, esperas, tempoMs, totalMs)   D.portal.TEXTOS
D.paramDefinido(ctx, chave) → true quando há valor gravado que vale (o que D.param devolve é ele); false quando D.param cai no padrão. Chave desconhecida = Error
```
Parâmetros: `dias_protocolo` (padrão 5), `dias_protocolo_trab`, `dias_andamento`, `parado_dias` (60), `anuencia_aviso_h` (72), `fatura_aviso_dias` (3), `multa_pct`, `juros_dia_pct`, `aliquota_pct`, `honorarios_pct` (30), `rem_advogada_pct` (20), `rem_comercial_pct` (10), `repasse_dias` (5), e as automações `auto_distribuir`, `auto_andamento` (só o prazo "Dar andamento" dos processos parados: rotina `publicacoes.andamento`, de hora em hora, que só age com `dias_andamento` e `parado_dias` definidos), `auto_faturas_etapa` e `auto_followups` (a agenda dos follow-ups do funil trabalhista).
`D.param` devolve o valor gravado, ou o padrão, ou `null` quando não há nenhum dos dois. **Toda automação nasce desligada** (`não`): o que grava sozinho no Bitrix24 só roda depois que a diretoria liga em Parâmetros. No modo de exemplo elas vêm ligadas, como no documento.

### Operações compartilhadas (`crm/dominio/operacoes.js`) — o que mais de uma tela faz

Tela nenhuma reimplementa estas operações nem grava direto nessas tabelas e funis: chama `D.<grupo>.<operação>` na rota do próprio módulo.
Toda operação confere perfil e dono, valida a entrada, registra no histórico do caso (quando há caso) e audita. Recusada, não grava nada.
A mensagem para a parceira que acompanha uma mudança já gravada (a orientação de `diligencias.decidir`, o vencimento e a resposta de `diligencias.prorrogar`, o aviso de `diligencias.cancelar` e o de `chamados.cancelar`) não desfaz a mudança: se ela falha, o detalhe da auditoria da operação leva `semMensagem: true`.

```js
// Diligências da parceira (funil 23): o que a DEXSATA pede à parceira; ela responde no Portal, em "Prazos e diligências".
await D.diligencias.criar(ctx, { casoId, titulo, pedido, itens: [texto], vence, prazoFatal }) → id
    // quem: advogado do caso, coord_tecnico, diretor. O caso tem de ter empresa parceira. Nasce em 'Novo · dar ciência', com CASO, COMPANY_ID e ASSIGNED_BY_ID (advogado do caso).
await D.diligencias.listar(ctx, { etapas, casoId }) → [diligencia mapeada + caso: { id, numero, cliente }]     // advogado: só as dos casos dele
await D.diligencias.obter(ctx, id) → { diligencia, conversa }
await D.diligencias.decidir(ctx, id, { decisao: 'validar' | 'recusar', orientacao })
    // só em 'Com o advogado · validando'. validar: entrega de documentos → 'Cumprido e baixado' (DECISAO 'Validado'); pedido de baixa → 'Baixado a pedido, com termo de risco' (DECISAO 'Baixa aprovada').
    // recusar: volta para 'Em andamento', DECISAO 'Recusado', ORIENT = orientacao (≥ 10 caracteres), RECUSAS + 1, e a orientação vai como mensagem para a parceira.
await D.diligencias.prorrogar(ctx, id, { vence, resposta })   // em 'Novo · dar ciência' ou 'Em andamento': muda VENCE (nunca além de PRZFATAL), limpa MAISPRAZO (o pedido de mais prazo da parceira) e responde a ela
await D.diligencias.cancelar(ctx, id, { motivo }) → 'Cancelado'
    // o motivo é interno: vai só para o histórico do caso e a auditoria. A parceira recebe só "Diligência cancelada pela DEXSATA."
    // (o que ela precisa saber vai antes, por diligencias.comentar). Diligência já encerrada → 409
await D.diligencias.comentar(ctx, id, texto)                   // mensagem para a parceira na conversa da diligência
    // se a mesma mensagem já é a última da conversa (só contam as mensagens com marca; anotação interna no meio não conta) → 409 "Esta mensagem já foi enviada à parceira."
await D.diligencias.arquivo(ctx, id, n) → { nome, bytes }     // item n entregue pela parceira; o id do arquivo sai do registro, nunca do navegador

// Chamados da parceira (funil 25): ela abre no Portal; a DEXSATA responde aqui.
await D.chamados.listar(ctx, { etapas, casoId, empresaId }) → [chamado mapeado]
    // o caso de cada chamado (número, cliente, advogado) vem dos dois funis de caso, em lote: uma leitura em Indicações e, só para os que faltaram,
    // uma no Trabalhista — nunca uma por chamado
await D.chamados.obter(ctx, id) → { chamado, conversa: [{ de: 'parceira' | 'dexsata', quem, texto, quando }] }
await D.chamados.responder(ctx, id, texto) → 'Respondido'     // grava RESP1EM na primeira resposta e RESPPOR; a resposta vai com a marca, para a parceira ler
    // a resposta sai antes da mudança de etapa. Se a etapa não muda, a parceira já tem a resposta: o erro (mesmo status) diz isso, e a auditoria leva semEtapa: true.
    // A mesma resposta como última mensagem da conversa (só as com marca contam): chamado já em 'Respondido' → 409 "Esta resposta já foi enviada à parceira.";
    // ainda em 'Aberto' (a nova tentativa depois daquela falha) não sai de novo — só a etapa muda, e a auditoria leva jaEnviada (id do comentário) no lugar de comentario
await D.chamados.resolver(ctx, id) → 'Resolvido'              await D.chamados.cancelar(ctx, id, { motivo }) → 'Cancelado'
    // cancelar: o motivo é interno (histórico do caso e auditoria); a parceira recebe só "Chamado cancelado pela DEXSATA.". Chamado já encerrado → 409
    // quem: diretor, coord_tecnico, coord_adm; financeiro só nos de destino 'Financeiro'; advogado só nos chamados ligados a casos dele

// Consultas ao supervisor (tabelas consultas e consulta_msgs)
D.consultas.abrir(ctx, { prazoId, casoId, assunto, texto }) → id        // quem tem 'prazos' em proprios ou total
D.consultas.listar(ctx, { status, prazoId, casoId, autorId }) → [{ …, mensagens: [{ autor_id, autor_nome, texto, quando }] }]   // advogado: só as dele; coord_tecnico e diretor: todas
    // os filtros vão no SQL; com `proprios` o autor é sempre quem pede (autorId de outra pessoa → []); filtro de nome desconhecido = Error
D.consultas.responder(ctx, id, texto)     // coord_tecnico ou diretor → 'respondida'; quando o autor escreve de novo → 'aguardando'
D.consultas.validar(ctx, id)              // coord_tecnico ou diretor → 'validada' (fechada)

// Revisão da peça pelo supervisor (campos revisao_* do prazo)
await D.revisao.enviar(ctx, prazoId, { arquivo: { nome, base64 }, nota })   // advogado do prazo; PDF ou Word, guardado em 'Peças do escritório'; prazo fica 'com_supervisor' e revisao 'enviada'
await D.revisao.validar(ctx, prazoId, { nota })                             // coord_tecnico ou diretor → revisao 'validada', prazo volta a 'aberto'
await D.revisao.pedirAjuste(ctx, prazoId, { nota })                         // nota ≥ 10 → revisao 'ajuste', prazo volta a 'aberto'
await D.revisao.arquivo(ctx, prazoId) → { nome, bytes }

// Follow-ups do comercial (tabela followups)
D.followups.criar(ctx, { casoId, quando, oque, detalhe, responsavelId, canal }, { caso: d }) → id        // módulo 'leads' com edição
    // com `proprios` (advogado), só em caso que o banco já liga a quem pede (prazo, follow-up, conversa assumida) — ou no caso conferido: a opção { caso: d }
    // (d = o negócio bruto que o módulo leu com await D.casoPorId, nunca dado do navegador) vale se d é este caso, num funil que o perfil alcança
    // (D.casoPorId), e quem pede é o dono dele no Bitrix24
D.followups.listar(ctx, { status, responsavelId, de, ate, casoId }) → linhas + situacao ('atrasado' | 'hoje' | 'futuro' | 'feito' | 'cancelado')
    // no máximo 5 000 linhas, por `quando` e `id` (as mais antigas primeiro): os follow-ups de um caso se leem com casoId — a lista do banco
    // inteiro deixaria de fora os de agora
D.followups.concluir(ctx, id, { nota })      D.followups.adiar(ctx, id, { quando, motivo })      D.followups.cancelar(ctx, id, { motivo })

// Faturas (funil 29) e despesas (funil 31). O valor fica em OPPORTUNITY (é onde o Portal lê).
await D.faturas.criar(ctx, { empresaId, casoId, tipo /* 'Pacote mensal' | 'Orçamento' | 'Parcela de acordo' | '' (outras receitas) */, titulo, valor, vence, competencia /* AAAA-MM */, parcela, honorarios }) → id
await D.faturas.receber(ctx, id, { pagoEm, valorPago, restante, venceRestante, motivo, confirmaMenor })      // → 'Paga'; parcela de acordo com repasse ao cliente → 'Recebida · aguardando repasse'
    // valorPago menor que o valor nunca quita calado: sem a escolha, 409 "Falta R$ …" (a tela reconhece por esse começo e pergunta). Fatura: restante 'nova' (exige
    // venceRestante; cria outra com a mesma empresa, caso, tipo e competência e DIVIDE o valor: OPPORTUNITY da original passa a ser o pago) ou 'desconto' (exige motivo).
    // Parcela de acordo: confirmaMenor: true + motivo; os honorários (HONOR) não mudam, a diferença sai do repasse. O vínculo com a nova fica no detalhe da auditoria faturas.receber
await D.faturas.desfazerRecebimento(ctx, id, { motivo }) → { etapa, novaCancelada, avisos }     // volta a 'A vencer', 'Vence em breve' ou 'Vencida' pela data e limpa data, valor e multa;
    // a fatura do restante em aberto é cancelada e o valor original volta; já recebida → 409. Parcela com repasse feito → 409 (desfaça o repasse antes)
await D.faturas.desfazerRepasse(ctx, id, { motivo }) → 'Recebida · aguardando repasse'     // o comprovante sai de anexos (o arquivo fica no Drive, com o id na auditoria)
await D.faturas.repassar(ctx, id, { repasseEm, valor, comprovante: { nome, base64 }, confirmaMenor, motivo }) → 'Paga'     // valor menor que o devido: 409 "Falta R$ …" sem confirmaMenor: true + motivo
await D.faturas.cancelar(ctx, id, { motivo })
D.faturas.situacao(fatura, hoje, avisoDias) → 'a_vencer' | 'vence_em_breve' | 'vencida' | 'aguardando_repasse' | 'paga' | 'cancelada'   // pela data e pela etapa
D.faturas.encargos(ctx, fatura, hoje) → { dias, multa, juros, jurosDia, total } | null       // null enquanto multa e juros não forem definidos em Parâmetros;
    // dias de atraso (0 se não venceu); total = valor + multa + juros; sem `hoje` (ou com algo que não é data), vale o dia do relógio
await D.faturas.sincronizarEtapas(ctx) → quantas mudaram     // põe cada fatura aberta na etapa que a data pede; idempotente (é o que a automação chama)
await D.despesas.criar(ctx, { titulo, valor, vence, categoria, favorecido, recorrencia, competencia, origem }) → id
await D.despesas.pagar(ctx, id, { pagoEm, valorPago, comprovante })      await D.despesas.agendar(ctx, id, { para })      await D.despesas.cancelar(ctx, id, { motivo })
await D.despesas.desfazerPagamento(ctx, id, { motivo }) → 'A pagar' | 'Atrasada'     // como o da fatura; o comprovante sai de anexos
await D.despesas.sincronizarEtapas(ctx) → quantas mudaram    // como a das faturas: entre 'A pagar' e 'Atrasada' pelo vencimento ('Agendada' fica como está);
    // exige 'dre' total; cada registro é relido na vez dele (o que alguém pagou nesse meio-tempo não volta); audita despesas.sincronizarEtapas quando muda algo
    // quem: faturas → módulo 'faturas' total (diretor, financeiro); despesas → módulo 'dre' total

// Conversas das IAs (tabelas ia_conversas e ia_mensagens): ponto de encaixe do WhatsApp. Sem a integração, no modo real não existe conversa nenhuma.
D.ia.listar(ctx, { ia, estado, casoId }, { caso: d }) → [{ …, ultima }]        D.ia.conversa(ctx, id, { caso: d }) → { …, mensagens }
D.ia.assumir(ctx, id, { caso: d }) → 'humano'        D.ia.devolver(ctx, id, { caso: d }) → 'ativa'        D.ia.responder(ctx, id, texto, { caso: d })   // só quem assumiu
    // quem: diretor, coord_adm, coord_tecnico; advogado e comercial nas conversas dos casos deles: assumida por ele, caso com prazo dele ou, na IA Fernanda,
    // com follow-up dele. A opção { caso: d } (como em followups.criar; síncrona, sem ela nada muda) põe também as conversas do caso conferido, se ele é o dono
    // (advogado pelo UF_CRM_DX_ADVOGADO, comercial pelo UF_CRM_DX_COMERCIAL); { casos: [d, …] } faz o mesmo com vários negócios lidos pelo módulo, cada um
    // conferido como { caso: d }. Negócio de outro caso, de outro dono ou de um funil que o perfil não alcança (D.casoPorId): vale a regra de sempre.

// Comprovantes do financeiro (Drive em DEXSATA/Financeiro/Comprovantes + tabela anexos)
await D.anexos.baixar(ctx, 'comprovante_repasse' | 'comprovante_despesa', negocioId, { modulo }) → { nome, bytes }   // sem a opção: faturas:ver / dre:ver
    // comprovante_repasse (de faturas.repassar) exige faturas:ver; comprovante_despesa (de despesas.pagar) exige dre:ver. Sai o anexo mais novo desse tipo e
    // negócio, e só se o arquivo ainda está debaixo de DEXSATA/Financeiro/Comprovantes; sem anexo, ou fora da pasta → 404. Tipo fora dos dois → 400
    // { modulo: 'acordos' } com comprovante_repasse: acordos:ver no lugar de faturas:ver, e a fatura tem de ser parcela de acordo (FATTIPO) de um caso que
    // D.casoPorId(ctx, caso, { modulo: 'acordos' }) mostra a quem pede (com `proprios`, só o dono; só nos funis que o perfil alcança); fora disso 404.
    // Outro módulo = Error

// Avisos de prioridade (tabela avisos): síncronos, cabem no ctx.db.tx de quem chama. Quem pode avisar e ver é decidido pela rota do módulo.
D.avisos.criar(ctx, { alvo: 'equipe' | idDoColaborador, texto }) → id    // colaborador ativo; texto 1 a 500 (D.texto); autor = a sessão; auditoria avisos.criar (alvo aviso:<id>)
D.avisos.listar(ctx, { alvo, max }) → [linha + alvo_nome]   // ativos, do mais novo ao mais antigo: com alvo, os da equipe e os dele (alvo = String(ctx.u.id)); sem alvo, todos
D.avisos.encerrar(ctx, id) → 'encerrado'    // 404 "Aviso não encontrado." · 409 "Este aviso já foi encerrado." · auditoria avisos.encerrar
```

## 6. Banco do app (`crm/banco.js`) — esquema completo

`ctx.db` oferece `all(sql, ...a)`, `get(sql, ...a)`, `run(sql, ...a)`, `ins(tabela, obj) → id`, `upd(tabela, id, obj)`, `tx(fn)`.
Todas as tabelas já existem; módulo não cria tabela. Datas `AAAA-MM-DD`; instantes em ISO.

```sql
colaboradores(bitrix_id TEXT PK, nome, perfil, ativo INT, criado_em, criado_por, alterado_em, atua_advogado INT /*1 = também atua como advogado(a)*/,
  perfil_acesso /*id em perfis_acesso, ou '' = o próprio perfil*/, ajustes /*JSON {tela: opção}: exceções só desta pessoa*/)
perfis_acesso(id TEXT PK /*p1, p2… ou o id do perfil do escritório personalizado*/, nome, descricao, base /*perfil do escritório*/, telas /*JSON {tela: opção}*/, criado_em, criado_por, alterado_em)
auditoria(id PK, quando, quem_id, quem_nome, acao, alvo, detalhe)                                  -- só inclusão
config(k TEXT PK, v TEXT)                                                                          -- parâmetros (JSON)
prazos(id PK, caso_id INT, funil TEXT, cliente, processo, parceira, tese,                          -- cópias para listar rápido
  tipo, nivel, prioridade /*P1 P2 P3*/, auto INT, advogado_id TEXT, advogado_nome,
  inicio, data_interna, data_fatal, status /*aberto com_supervisor cumprido cancelado*/,
  ciencia_em, cumprido_em, protocolo_arquivo INT, protocolo_nome, sem_protocolo,
  revisao /*'' enviada validada ajuste*/, revisao_arquivo INT, revisao_nome, revisao_nota, revisao_em, revisao_por,
  reagendamentos INT, publicacao_id INT, tarefa_id INT, minutos INT, criado_por, criado_em)
eventos(id PK, caso_id INT, prazo_id INT, quando, quem_id, quem_nome, tipo, titulo, texto)         -- só inclusão
consultas(id PK, prazo_id INT, caso_id INT, autor_id, autor_nome, assunto, status /*aguardando respondida validada*/, criado_em, fechado_em)
consulta_msgs(id PK, consulta_id INT NOT NULL REFERENCES consultas(id), autor_id, autor_nome, texto, quando)
avisos(id PK, autor_id, autor_nome, alvo /*'equipe' ou id do usuário*/, texto, ativo INT, criado_em)
agenda(id PK, usuario_id, data, hora, titulo, detalhe, tipo /*compromisso audiencia reuniao*/, duracao_min INT, caso_id INT, criado_em)
followups(id PK, caso_id INT, cliente, quando /*ISO ou data*/, oque, detalhe, responsavel_id, responsavel_nome, canal, auto INT,
  status /*aberto feito cancelado*/, feito_em, feito_por, criado_em)
providencias(chave TEXT PK /*'<tipo>:<id>:<dia>'*/, feito_em, feito_por_id, feito_por_nome, nota)  -- só a marca de "feito" da agenda diária da coordenação administrativa
tempos(id PK, usuario_id, data, categoria, prazo_id INT, minutos INT)
anexos(id PK, tipo /*comprovante_despesa comprovante_repasse*/, negocio_id INT, arquivo_id INT, nome, tamanho INT, criado_em, criado_por)  -- arquivos do financeiro guardados no Drive (DEXSATA/Financeiro/Comprovantes/AAAA-MM)
ia_conversas(id PK, caso_id INT, ia /*caroline fernanda*/, cliente, telefone, estado /*ativa aguarda_humano humano encerrada*/,
  aguarda_desde, assumida_por_id, assumida_por_nome, assumida_em, atualizado_em)
ia_mensagens(id PK, conversa_id INT NOT NULL REFERENCES ia_conversas(id), de /*ia cliente humano sistema*/, texto, quando)
recusas(id PK, caso_id INT NOT NULL, numero, cliente, empresa_id INT, empresa, valor INT /*centavos*/, recusado_em /*MOVED_TIME da entrada em "Orçamento recusado"*/,
  motivo /*Preço Cliente desistiu Prazo Outro Não informado*/, detalhe, followup_id INT, responsavel_id, responsavel_nome,
  situacao /*aberta recuperado perdido definitivo*/, decidido_em, decidido_por_id, decidido_por_nome, nota, criado_em)   -- crm/dominio/recusas.js
```
`recusas`: um orçamento recusado pela parceira no Portal (uma linha por entrada do caso em "Orçamento recusado": UNIQUE(caso_id, recusado_em)). O motivo vem do campo "Motivo de encerramento" (MOTENC) no formato `Recusa do orçamento: <motivo>[ — <detalhe>]`, que o Portal grava (portal/bitrix.js, textoDaRecusa). A rotina `indicacoes.recusas` (com `auto_followups` ligado) registra e agenda o follow-up "Recuperar orçamento recusado" para o comercial do caso (sem ele, a diretoria) em 2 dias úteis; recuperado volta o caso a "Orçamento para aprovar" (transição `recuperar-orcamento`), perdido só marca, e 15 dias sem decisão viram `definitivo` (só no CRM).
`ia_conversas`/`ia_mensagens` são o ponto de encaixe do WhatsApp: no modo real ficam vazias até a integração existir.

Índices (`CREATE INDEX IF NOT EXISTS`: o arquivo antigo ganha o que falta ao abrir): prazos(advogado_id, status, data_interna), prazos(caso_id), prazos(publicacao_id), eventos(caso_id), eventos(prazo_id), consultas(status), consultas(prazo_id), consulta_msgs(consulta_id), agenda(usuario_id, data), followups(status, quando), followups(caso_id), followups(responsavel_id, quando), recusas(situacao, recusado_em), recusas(caso_id, recusado_em) UNIQUE, auditoria(alvo, acao), auditoria(quando), tempos(usuario_id, data), tempos(prazo_id), anexos(negocio_id), ia_mensagens(conversa_id).

Permissões do arquivo: os dados são de clientes (CPF, contratos, valores), então só o usuário do app lê e grava. Pasta que o `Banco.abrir` cria nasce `700`; pasta que já existia fica como está (pode ser de outros, como `/tmp`). O arquivo do banco nasce `600` antes de o SQLite abrir (o `-wal` e o `-shm` nascem com as permissões dele) e, se já existia aberto para todos (o da v0.1.0), é fechado para `600` na abertura, com o `-wal` e o `-shm`. Sem permissão para mudar (arquivo de outro dono), o banco abre do mesmo jeito e fica uma linha no console.

Chaves estrangeiras: o banco abre com `PRAGMA foreign_keys = ON` (e também `busy_timeout = 5000` e `recursive_triggers = ON`; em arquivo, `journal_mode = WAL`). Por isso o pai entra antes do filho: mensagem sem consulta (`consulta_msgs.consulta_id`) ou sem conversa (`ia_mensagens.conversa_id`) dá erro `FOREIGN KEY` (e sem o id, `NOT NULL`), e consulta ou conversa que já tem mensagem não se apaga. Grave a consulta (ou a conversa) e a primeira mensagem no mesmo `ctx.db.tx`, a mensagem depois.

`providencias`: a agenda diária de providências da coordenação administrativa (módulo `anuencias`, tela `#anuencias`) **não fica gravada** — é recalculada dos dados (Bitrix24 e banco) a cada abertura, e cada item tem uma chave estável `'<tipo>:<id>:<dia>'`: tipo `anuencia`, `documentos`, `diligencia`, `followup`, `parcela`, `fatura`, `chamado`, `repasse` ou `termos`; id do registro (o negócio, o follow-up ou a empresa parceira; no `repasse`, que junta os clientes de um dia, o próprio dia em `AAAAMMDD`); dia = o vencimento do item (`AAAA-MM-DD`). Só a marca de feito é gravada: uma linha por item marcado (quem, quando e a nota); reabrir o item apaga a linha. A chave só é aceita se o dia dela existe no calendário (`D.dia(dia) === dia`; senão 400 "Providência: chave inválida.") e o item está na agenda de agora (crm/modulos/anuencias.js: cabeçalho e a expressão `CHAVE`).

## 7. Navegador (`public/base.js`) — objeto global `DX`

```js
DX.eu                                   // resposta de /api/eu
await DX.api(caminho, corpo?)           // GET, ou POST quando há corpo; já manda X-DX e os cabeçalhos de exemplo/persona; erro → throw Error(mensagem)
                                        // com e.status (o do servidor; 0 em "Sem conexão com o servidor." e em "O servidor demorou para responder…")
                                        // e e.dx = true. Para mostrar a mensagem na tela, teste typeof e.status === 'number' (!e.status deixaria de
                                        // fora os de status 0); erro sem status é defeito de código e sobe
DX.H`<b>${nome}</b>`                    // molde que ESCAPA toda interpolação; aceita outro DX.H, array, null/false (vira vazio)
DX.cru(html)                            // HTML de confiança (só ícones e constantes; nunca dado do servidor)
DX.juntar(lista, separador)             // junta pulando vazios (null, undefined, false, ''); devolve DX.H, que é sempre verdadeiro (DX.juntar([…]) || 'outro' nunca usa o 'outro')
DX.juntarTexto(lista, separador)        // o mesmo em texto puro ('' quando nada sobra), para aviso, confirmação, título e "|| alternativa"; DX.H na lista entra como o
                                        // texto dele; separador padrão ''. DX.juntarTexto([p.tipo, p.cliente], ' · ') || 'Sem título'
DX.montar(elemento, h)
DX.tela('prazos', { titulo, menu, abrir: async ({ args, q }) => h })   // registra #prazos, #prazos/arg1/arg2 e #prazos?chave=valor
                                        // menu: item do menu que fica aceso (padrão: a própria rota). Ex.: a tela 'prazo' usa menu: 'prazos'
                                        // rota que é ela mesma item do menu acende sempre o próprio item (o `menu` dela é ignorado), e quem não vê
                                        // o item não abre a tela ("Esta tela não está disponível")
DX.rota('prazo', 12) → '#prazo/12'      // monta o endereço com os argumentos codificados; em href só entra rota montada assim
DX.ir('#prazo/12')    DX.recarregar()   // recarregar refaz a tela atual mantendo a rolagem
DX.anterior()                          // endereço (sem "#") de antes da última troca de endereço: de onde a pessoa veio
DX.acao('prazos.abrir', (dados, el, ev) => …)      // clique em [data-a="prazos.abrir"]; dados = dataset do elemento
DX.form('prazos.novo', async (campos, form) => …)  // envio de form[data-f="prazos.novo"]; botão fica desabilitado até terminar
DX.aviso(texto, erro?)                 // mensagem rápida no canto
DX.modal(titulo, h, { largura })       DX.fecharModal()      await DX.confirmar(texto, { perigo }) → boolean
DX.fecharModais()                      // fecha todos os modais abertos, os de baixo também (cada um chama o seu aoFechar); sem modal aberto não faz nada.
                                       // Ex.: salvou no modal de cima e o de baixo também tem de sair: await DX.api(…, {…}); DX.fecharModais(); DX.recarregar();
await DX.perguntar(titulo, [{ nome, rotulo, tipo, obrigatorio, min, opcoes, valor, ajuda }], { botao }) → { nome: valor } | null   // formulário curto em modal
await DX.arquivo({ aceitar:'.pdf', maxMB:10 }) → { nome, base64, tamanho } | null
await DX.baixar(caminho, nomeSugerido?)             // busca com os cabeçalhos e salva
DX.csv(nomeArquivo, cabecalho[], linhas[][])        // exporta para Excel (CSV com ; e BOM)
DX.fmt.data('2026-12-04') → '04/12'  · dataLonga · dataHora · hora · dinheiro(1234.5) → 'R$ 1.234,50' · numero · doc · ha(iso) → 'há 3h40' · iniciais
DX.ui.kpi({ rotulo, valor, sub, tom })       DX.ui.cartao({ titulo, sub, acoes, corpo, tom })      DX.ui.chip(texto, tom)
DX.ui.abas([{ id, rotulo, selo }], ativa, acao)      DX.ui.pilulas(…)      DX.ui.tabela({ colunas, linhas, vazio })
DX.ui.vazio(texto)      DX.ui.naoConectado(nome, explicacao)      DX.ui.linhaTempo(itens)      DX.ui.barra(partes)
DX.ui.conversa(mensagens, { altura, comeco })      DX.ui.prioridade('P1')      DX.ui.avatar(nome)
                                       // conversa abre rolada no fim (a última mensagem); comeco: true abre no começo (texto longo, para ler de cima)
DX.ui.colunas({ rotulos, series:[{ nome, tom, valores }], empilhado, formato, notas })   // gráfico de colunas (SVG, sem biblioteca)
                                       // notas: linha extra sob cada rótulo; cada posição é texto ou { texto, tom, curto, dica } (tom da base: a nota sai pintada, ex.:
                                       // notas: resultados.map((v) => ({ texto: DX.fmt.dinheiro(v), tom: v < 0 ? 'vermelho' : 'verde' })))
                                       // curto: a forma que entra só enquanto a nota encostaria na vizinha (menos de 3 px entre elas; no navegador,
                                       // refeito a cada mudança de largura) — "+3 mil" no lugar de "+2,8 mil"; dica: linha a mais na dica da coluna (o valor cheio)
DX.ui.barras([{ rotulo, valor, tom, texto }], { total })                           // barras horizontais
DX.ui.rosca([{ rotulo, valor, tom }], { centro })      DX.ui.progresso(valor, total, tom)
DX.ui.quadro([{ titulo, selo, tom, cartoes:[h] }])     // kanban (colunas com rolagem própria)
DX.ui.campo({ rotulo, nome, tipo, valor, opcoes, obrigatorio, ajuda })              // campo de formulário já com <label>
DX.css(texto)                          // estilo próprio da tela (prefixe as classes com o nome do módulo)
```
Tons: `azul`, `verde`, `vermelho`, `laranja`, `cinza`, `roxo`. Tela nunca usa `innerHTML` direto, `alert`, `confirm`, `prompt` nem `onclick=` em HTML.
A casca ocupa a altura da janela (`100vh`): o menu e a área da tela rolam por dentro, cada um na sua. É assim porque, dentro do Bitrix24, a moldura do app tem altura fixa e não rola sozinha. Tela nenhuma depende da rolagem do documento.
Dentro do Bitrix24 sobra pouca largura: a área da tela pode ter só **820 px**. Toda tela tem de funcionar de 820 a 1600 px (grades que quebram linha; tabela larga rola dentro do próprio cartão).
Cada tela trata três estados: carregando, vazio (com texto que explica o que apareceria ali) e erro.

Pontos fixos da casca (as ferramentas de teste dependem deles):
- A área rolável da tela é `<main id="tela">`; o menu é `<nav id="menu">`.
- `document.body.dataset.pronto` vale `'0'` enquanto uma tela carrega e `'1'` quando terminou de desenhar (inclusive em erro).
- Modo de exibição (só tem efeito para a diretoria; o servidor ignora nos demais): chaves `dx.demo` (`'1'`), `dx.persona` (id) e `dx.como` (perfil) em `sessionStorage` (com reserva em memória se o navegador bloquear). Na carga, `?demo=1&persona=905&como=advogado` grava essas chaves e limpa o endereço. `DX.api` manda os cabeçalhos `X-DX-Demo`, `X-DX-Persona` e `X-DX-Como` a partir delas.
- `index.html` carrega `/base.js` sem `defer`, depois `<!--TELAS-->` (o servidor troca pelos `<script>` das telas que não vão sob demanda). Assim que o `base.js` roda, ele já pede `/api/eu` e o arquivo da tela do endereço; a casca parte no `DOMContentLoaded`, e `navegar()` baixa o arquivo da tela que ainda não veio antes de conferir menu e acesso (o que vale é o que a tela registra). Arquivo que não chega vira o cartão "Não foi possível abrir esta tela" com "Tentar de novo". Ação ou formulário de tela que ainda não veio: a casca baixa as telas e tenta de novo. Os selos do menu são pedidos depois da primeira tela (o pedido dela vai na frente).
- Tela que precisa saber de onde a pessoa veio usa `DX.anterior()` (o endereço, sem "#", de antes da última troca de endereço): o `hashchange` que trouxe a pessoa pode ter acontecido antes de o arquivo da tela chegar.
- Modal: o segundo aperto de um clique duplo (`detail > 1`) não fecha o modal pelo fundo (no clique duplo no botão que abre o modal ele caía no fundo recém-aberto); ao fechar, o foco volta a quem abriu — inclusive ao botão de uma ação async, que estava ocupado (desabilitado) quando o modal abriu.
- Celular (área da tela abaixo de 480 px): etiqueta, botão e valor de `DX.ui.lista` quebram linha, a fileira de indicadores fica em duas colunas; nenhuma tela rola de lado em 390 × 844 (conferido no fim de cada roteiro de navegador com `n.rolagemDeLado(rotas)`).

### Menu (o do PDF, mais o item "Jurisprudências e modelos") e quem vê cada item
O menu é o das páginas 11 a 25 do PDF com um item a mais: "Jurisprudências e modelos" (`#acervo`), em OPERAÇÃO, que o PDF só mostra por dentro do prazo aberto (página 12). A ordem e os nomes são os de `MENU` em `crm/public/base.js`.

| grupo | item | rota | quem vê |
|---|---|---|---|
| OPERAÇÃO | Meus prazos (selo) | `#prazos` | quem tem o módulo `prazos`, cada um nos funis do perfil (o comercial vê só os prazos do trabalhista: o domínio fecha os de Indicações) |
| | Pastas dos clientes | `#pastas` | `indicacoes` (o comercial tem `prazos` mas não as pastas de Indicações: as rotas exigem `indicacoes`) |
| | Funil de indicações (selo) | `#indicacoes` | diretor, coord_tecnico, coord_adm (o advogado tem `indicacoes: proprios` e vê os casos dele nas Pastas e nos Prazos; o comercial não tem `indicacoes` nem os chamados das parceiras). Não está no menu do PDF |
| | Jurisprudências e modelos | `#acervo` | módulo `acervo` (diretor, coord_tecnico, advogado). Não está no menu do PDF; quem não vê o item não abre a tela |
| | Publicações e distribuição (selo) | `#publicacoes` | diretor, coord_tecnico |
| | Anuências e documentos | `#anuencias` | diretor, coord_adm |
| | Cadastro manual | `#cadastro` | diretor, coord_tecnico, coord_adm, comercial |
| TESE TRABALHISTA | Funil trabalhista | `#funil` | módulo `leads` |
| | Agenda de follow-up (selo) | `#followup` | módulo `leads` |
| | Pasta trabalhista | `#trabalhista` | módulo `leads` |
| | Acordos e repasses | `#acordos` | módulo `acordos` |
| GESTÃO | Visão executiva | `#executiva` | diretor |
| | Receitas e despesas | `#dre` | módulo `dre` |
| | Faturas e cobrança | `#faturas` | diretor, financeiro, coord_adm (leitura) |
| AUTOMAÇÃO | IA Caroline · WhatsApp | `#ia` | diretor, coord_adm, coord_tecnico, advogado |
| | Simulação de conversa | `#simulacao` | todos |
| CONFIGURAÇÕES | Perfis e permissões | `#perfis` | diretor (ou administrador do Bitrix24). Quem decide é o servidor: o menu segue só o `gestao` de `/api/eu`, nunca o `admin` |
| SUPORTE | Ajuda | `#ajuda` | todos |
Rodapé do menu: iniciais, nome e perfil; para a diretoria, a troca "Ver como…" e a chave "Dados de exemplo". Em modo de exemplo ou "ver como", faixa fixa no topo da tela dizendo isso, com botão para sair.
Se o modo guardado não abre na entrada (o servidor recusa `/api/eu` com ele, por exemplo 503 do exemplo que não foi montado), a casca entra sem o modo — chave velha não tranca ninguém — e, para a diretoria, avisa: aviso de erro e faixa vermelha "Os dados de exemplo não abriram agora — você está nos dados reais do Bitrix24…" (ou "O "ver como" não abriu agora…"), com o motivo do servidor, "Tentar de novo" (o do exemplo só se o servidor tem o exemplo, `podeDemo`) e "Continuar nos dados reais" (ou "Continuar no meu perfil"). A faixa fica até a pessoa escolher ou trocar de modo.

## 8. Testes

```js
const { montar } = require('./apoio');
const t = await montar();                  // app com Bitrix de mentira (vazio, com usuários e 2 parceiras) e banco em memória
const r = await t.get('/api/prazos/painel', { usuario: 905 });        // → { status, corpo }
await t.post('/api/prazos/reagendar', { id: 1, data: '2026-12-15', motivo: '…' }, { usuario: 905 });
t.f        // o Bitrix de mentira (t.f.novo('Indicações', 'Aguardando distribuição', { … }) cria negócio; t.f.negocios, t.f.arquivos…)
t.db       // banco do app de teste
await t.fechar();
```
Usuários do teste (mesmos ids das personas): 901 Diretoria (diretor), 902 Carlos Mendes (coord_tecnico), 903 Patrícia Rocha (coord_adm), 904 Setor financeiro (financeiro), 905 Dra. Beatriz Lopes (advogado), 906 Lúcia Andrade (comercial), 907 Dra. Renata Moura (advogado), 908 Dr. André Melo (advogado), 909 Dra. Juliana Reis (advogado), 910 Dr. Rodrigo Pires (advogado), 999 sem perfil.
Todo módulo testa, no mínimo: cada rota sem perfil (403) e com perfil sem acesso (403); `proprios` não enxerga o que é de outro; validação de entrada; POST sem `X-DX` (403); o caminho feliz de cada ação; nada gravado quando a ação é recusada.

Ver a tela: `node crm/testes/navegador.js --persona 905 --rota '#prazos' --saida /caminho/prazos.png [--largura 1500] [--altura 950] [--janela] [--modulos prazos] [--real [--usuario 905 | --como advogado]] [--clicar 'seletor']... [--esperar 300] [--tolerar 'expressão regular']...`
(sobe o app em memória, numa porta livre; abre a rota no modo de exemplo como a persona — ou, com `--real`, sem dados de exemplo, sobre o Bitrix24 de mentira vazio — e salva a imagem da tela inteira; imprime erros de JavaScript, pedidos que falharam e violações de CSP).
- `--janela`: a imagem só da janela, no tamanho de agora, sem esticar (a imagem da tela inteira estica a janela e esconde defeito de altura; veja em `--largura 1366 --altura 600`).
- `--tolerar 'expressão'` (pode repetir): mensagem esperada que não conta como problema — sai como `tolerado:` em vez de `PROBLEMA:`, e o código de saída só é 1 se sobrar problema. Ex.: o console do Chromium num 404 que a tela espera: `--real --usuario 905 --rota '#pasta/1001' --tolerar 'status of 404'`. Sem expressão (toleraria tudo) ou com expressão inválida, é erro.
Roteiro de navegador de um módulo (`crm/testes/<m>.navegador.js`): `const { abrir, conferidor, pdfMinimo, wordMinimo } = require('./navegador')` — o uso está documentado no topo de `crm/testes/navegador.js`. Com `modulos: [...]`, o app de teste carrega só esses módulos e o navegador só recebe essas telas (o arquivo do vizinho, talvez pela metade, não interfere).
No roteiro, `await n.imagem(caminho)` salva a tela inteira e `await n.imagem(caminho, { janela: true })` só a janela, no tamanho de agora (o mesmo que `--janela`); `await n.largura(1366, 600)` muda a janela antes. `n.problemas(tolerados)` e `n.semErros(tolerados)` aceitam a lista de expressões a tolerar.
O roteiro roda com o relógio de verdade, e o exemplo nasce dele: o texto que depende do dia ou da hora se confere contra o que o servidor devolveu, não contra o texto fixo do PDF. Em dia útil, por exemplo, a distribuição automática de `#publicacoes` sai "hoje, a partir das 07:00", e o "amanhã 07:00" da página 14 só aparece quando o próximo dia útil é amanhã. Logo depois da meia-noite de Brasília, o "hoje" do exemplo cabe em poucos segundos, e "há N min" vira "agora". O que vence em dias úteis pode cair fora de uma janela contada em dias corridos (numa sexta-feira, por exemplo).
Outro dia: `DX_RELOGIO=2027-01-04T13:00:00Z node crm/testes/<m>.navegador.js` (instante ISO; `T02:50:00Z` é 23:50 da véspera em Brasília). `crm/testes/relogio.js`, carregado no topo de `navegador.js` (e de `base.navegador.js`, que abre o Chromium por conta própria), desloca pelo mesmo tanto o "agora" do processo do roteiro (o servidor em memória, o exemplo, o Bitrix24 de mentira e as contas do próprio roteiro) e o de cada página do Chromium, e os dois andam juntos dali: como numa máquina cujo relógio marcasse esse dia. Só o "agora" muda (`Date` sem argumento ou chamado como função, `Date.now`, `Intl.DateTimeFormat#format` e `#formatToParts` sem data); datas com argumento, temporizadores e `performance.now` ficam como são. Sem a variável nada muda; instante inválido sai com código 2. O `page.clock` do Playwright não serve para isto: a cada documento novo a página volta ao instante em que ele foi instalado.

## 9. Módulos, telas e donos dos arquivos

Cada módulo é dono de `crm/modulos/<m>.js`, `crm/public/telas/<m>.js`, `crm/testes/<m>.test.js` (e só deles).

| módulo (arquivos) | página do PDF | telas |
|---|---|---|
| `prazos` | 11 | `#prazos` Meus prazos |
| `prazo` e `acervo` | 12 | `#prazo/<id>/<aba>` prazo aberto; `#acervo/<classe>` (jurisprudencias, modelos) |
| `pastas` | 13 | `#pastas` lista; `#pasta/<casoId>/<seção>` pasta do cliente (funil Indicações), conferência e distribuição |
| `indicacoes` | — (fora do PDF) | `#indicacoes` Funil de indicações: abas casos (funil Indicações, com os rascunhos), `?aba=chamados`, `?aba=diligencias`, `?aba=monitorados`, `?aba=atividade`; filtros `parceira`, `periodo` (30, 90, 365), `busca` |
| `publicacoes` | 14 | `#publicacoes` |
| `anuencias` | 15 | `#anuencias` |
| `cadastro` | 16 | `#cadastro` |
| `ia` | 24 (e a conversa das páginas 13 e 19) | `#ia` IA Caroline · WhatsApp; `#simulacao` Simulação de conversa |
| `ajuda` | — (pedido do escritório) | `#ajuda` e `#ajuda/<tópico>`: o passo a passo de cada tela |
| `funil` | 17 e 18 | `#funil` Funil trabalhista; `#followup` Agenda de follow-up |
| `trabalhista` | 19 | `#trabalhista` lista; `#trabalhista/<casoId>/<seção>` pasta trabalhista |
| `acordos` | 20 | `#acordos` |
| `executiva` | 21 | `#executiva` |
| `dre` | 22 | `#dre` |
| `faturas` | 23 | `#faturas` |
| `perfis` | 25 | `#perfis/<aba>`: permissoes, colaboradores, termos, parametros, auditoria, estrutura, consultas (CNPJ e CEP), conexoes, portal (Acesso ao Portal e Materiais do Portal, só diretoria) |

Uma tela só chama a API do próprio módulo (`/api/<módulo>/…`). Para ir a outra tela, usa o endereço dela (tabela acima), nunca a API dela.
Cada módulo tem também `crm/testes/<m>.navegador.js`: roteiro no navegador que abre a tela no modo de exemplo e exercita cada botão.

### Regras de cada módulo (revisão de segurança e revisão das telas)
O que cada módulo garante além das seções acima; o porquê de cada regra está no comentário junto do código. As filas de "uma de cada vez" dos módulos (`umPorVez`, `naVez`) valem dentro de um processo do servidor: seguram o clique dobrado e as duas abas, não duas instâncias do app.

**perfis**
- A diretoria é só de quem é diretor de verdade (`ctx.u.perfilReal === 'diretor'`: o administrador do Bitrix24 sem perfil no CRM entra assim; o administrador com outro perfil, não). Só ela dá ou tira o perfil `diretor` (403 "Só a diretoria dá ou tira o perfil de diretoria."), bloqueia ou desbloqueia quem é, ou pode ser, da diretoria — perfil `diretor`, ou sem perfil (sem linha, perfil vazio ou que o CRM não conhece), porque pode ser administrador do Bitrix24 (403) — e dá perfil a quem foi bloqueado sem perfil (403). O resto da gestão continua `{ gestao: true }`.
- Ninguém troca o próprio perfil (400, também para tirar a própria diretoria): só quem ainda não tem perfil do escritório se cadastra. Ninguém bloqueia o próprio acesso (400).
- `POST /api/perfis/bloquear` de quem não tem linha: a pessoa tem de estar entre os usuários ativos do Bitrix24 (senão 404); a linha nasce com `perfil: ''`, `ativo: 0` e o nome do Bitrix24 (auditoria `perfis.bloquear` com `perfil: null`). É assim que a diretoria tira o acesso do administrador do Bitrix24 sem perfil. `POST /api/perfis/desbloquear` devolve essa linha a "sem perfil".
- Perfis de acesso (`crm/dominio/acessos.js`): o acesso é por TELA. Cada tela do catálogo `TELAS` só chama as rotas do próprio prefixo, então o núcleo decide na entrada: em tela personalizada a pessoa age COMO um perfil do escritório (`como`), pode ser `soVer` (todo POST é 403) ou não abrir (`nenhum`, 403 em tudo). Tela não personalizada segue a regra de sempre. A exceção da pessoa ganha do perfil. A diretoria não se personaliza. Rota de módulo sem tela no catálogo quebra `acessos.test.js`: tela nova entra em `TELAS`.
- Perfis do Portal (`lib/acessos-portal.js`): seis áreas × `nao`/`ver`/`total`. Toda rota do Portal se declara em `AREA_DA_ROTA` (`portal/server.js`) ou o Portal não sobe; perfil desconhecido não abre nada.
- `GET /api/perfis/painel?aba=colaboradores` traz `diretoria` (quem pede é diretor de verdade), e a tela esconde o que o servidor recusaria. A `situacao` de cada pessoa é `bloqueado` (linha com `ativo = 0`, com ou sem perfil) antes de `sem_perfil` e de `ativo`.
- Aba `parametros`: cada automação traz `aviso` com o que a impede de gravar mesmo ligada, lido dos mesmos parâmetros que a rotina confere. Hoje só `auto_andamento` tem: `dias_andamento` ou `parado_dias` sem um inteiro maior que zero, ou `dias_andamento` que leva a data interna a mais de um ano — os motivos `sem dias_andamento`, `sem parado_dias` e `dias_andamento passa de um ano` da rotina `publicacoes.andamento`.
- `GET /api/perfis/pendencias?id=` (gestão) → `{ prazos, followups, casos, leads }` da pessoa (casos e leads `null` sem o Bitrix24). A tela mostra na confirmação de bloquear, trocar o perfil e tirar a marca de advogado(a), com onde transferir; avisa, não impede.
- `POST /api/perfis/atua-advogado { id, atua }` (gestão): marca "também atua como advogado(a)", desligada por padrão. Só para diretor e coord_tecnico (os outros perfis não abrem prazos e pastas) → 400. O perfil continua mandando nas permissões; trocar para um perfil que não pode ter a marca a apaga.
- Selo do menu (`app.selo('perfis')`, só diretor): pedidos de "Esqueci minha senha" de usuários ativos do Portal. Espera o Portal no máximo 1,2 s; sem resposta, vale o último número lido.
- `auto_followups` também tem `aviso`: sem comercial nem diretor ativo em Colaboradores (ou sem diretor), a recuperação de orçamento recusado não tem a quem agendar.

- **Acesso ao Portal** (`#perfis/portal`, aba "Acesso ao Portal", só aparece para quem está com o perfil `diretor` em uso): libera o acesso de uma empresa parceira ao Portal do Parceiro, que tem login próprio (e-mail e senha; usuário do Bitrix24 não entra no Portal). Rotas com a regra `{ perfis: ['diretor'] }` (quem "vê como" outro perfil, a persona de outro perfil e o administrador do Bitrix24 com outro perfil → 403), cada uma pelo cliente `D.portal` (seção 5):
  - `GET /api/perfis/portal` → `{ exemplo, portal, bitrix: { ok, erro }, empresas: [{ id, nome, parceiro, liberada, situacao, exigeDoisPassos, usuarios }], usuarios: [{ id, empresaId, empresa, empresaSituacao, nome, email, paraEmail, papel, ativo, comSenha, criadoEm, ultimoAcesso, convitePendente, conviteValidoAte, doisPassos, pedidoSenhaEm, situacao: 'ativo'|'aguardando'|'bloqueado' }], resumo: { liberadas, suspensas, ativos, aguardando, bloqueados, pedidosSenha, doisPassos } }`. `pedidoSenhaEm`: o "Esqueci minha senha" do Portal em aberto (some quando a pessoa cria a nova senha); `pedidosSenha` conta os de quem está ativo e vira o KPI "Pediram nova senha", o selo da aba e o chip "pediu nova senha" na linha (a ação é o "Novo convite", que no Portal vira um link de redefinição: "Crie uma nova senha"). A mesma pessoa pode ter conta em mais de uma parceira (e-mail único por empresa no Portal): cada conta é uma linha. Do Bitrix24 só sai id e nome das empresas `COMPANY_TYPE = PARTNER` (`bx.empresas`); empresa liberada no Portal que deixou de ser Parceiro aparece com `parceiro: false`. Bitrix24 fora do ar: a lista do Portal aparece, com `bitrix.ok: false`. Cada campo vindo do Portal é conferido (formato, tamanho); `paraEmail` só com o padrão estrito do princípio 6.
  - `POST /api/perfis/portal/liberar { empresaId, nome, email }` → `{ ok, usuarioId, link, validoAte, nome, email, paraEmail, empresa }`: nome com sobrenome, e-mail no padrão estrito (minúsculo), empresa do tipo Parceiro no Bitrix24 (senão 400 "… não é do tipo Parceiro no Bitrix24…"); uma liberação de cada vez por empresa (`D.umPorVez('portal:empresa:<id>')`: o clique dobrado recebe 409 "Já existe um usuário com este e-mail nesta empresa."; o mesmo e-mail em outra parceira é permitido).
  - `POST /api/perfis/portal/convite { usuarioId }` → `{ ok, link, validoAte }` (o convite anterior deixa de valer; só usuário ativo de empresa ativa, senão 409 do Portal).
  - `POST /api/perfis/portal/usuario { usuarioId, acao: 'bloquear'|'reativar' }` e `POST /api/perfis/portal/empresa { empresaId, acao: 'suspender'|'reativar' }` → `{ ok, mudou }`.
  - Confirmação em dois passos (código de 6 dígitos de um app autenticador, no Portal): `POST /api/perfis/portal/dois-passos-empresa { empresaId, exigir: true|false }` → `{ ok, mudou }` (`/interno/empresa/dois-passos`; quem da empresa ainda não usa é levado a ativar logo depois de entrar, e quem já estava dentro, no próximo clique; auditoria `portal.exigir-dois-passos` / `portal.dispensar-dois-passos`); `POST /api/perfis/portal/dois-passos-usuario { usuarioId }` → `{ ok, mudou }` (`/interno/usuario/dois-passos`, para quem perdeu o celular: as sessões caem e, se a empresa exige, a pessoa ativa de novo no próximo acesso; auditoria `portal.desativar-dois-passos`). Na tela: coluna "Dois passos" em "Quem tem acesso" (Ativa / Falta ativar / Não usa) com "Tirar dois passos", e coluna e botão "Exigir dois passos" / "Deixar opcional" em "Empresas no Portal".
  - `POST /api/perfis/portal/nome { usuarioId, nome }` → `{ ok, mudou, nome }` (a regra da liberação: nome e sobrenome; auditoria `portal.nome`) e `POST /api/perfis/portal/email { usuarioId, email }` → `{ ok, mudou, email }` (padrão estrito, minúsculo; 409 "Já existe um usuário com este e-mail nesta empresa."; no Portal derruba as sessões e a senha continua a mesma; auditoria `portal.email`). Na tela: "Editar" na linha, um modal com os dois campos e o erro no campo. Todas com `D.umPorVez('portal:usuario:<id>')` ou `('portal:empresa:<id>')` e `idempotente` (repetir não muda nada).
  - O link (`<DX_PORTAL_URL>/#convite=<token>`, uso único, 72 h) sai só na resposta: não fica no banco nem na auditoria (`portal.liberar`, `portal.convite`, `portal.bloquear`, `portal.reativar`, `portal.suspender-empresa`, `portal.reativar-empresa`, e as do acesso: `portal.exigir-dois-passos`, `portal.dispensar-dois-passos`, `portal.desativar-dois-passos`, `portal.nome`, `portal.email`). A tela o mostra uma vez num modal com "Copiar link", "Enviar por WhatsApp" (`https://wa.me/?text=…`, mensagem pronta) e "Enviar por e-mail" (`mailto:` com assunto e texto; no exemplo, sem destinatário). Na resposta "acordando" a tela tenta mais duas vezes sozinha (cerca de 1 minuto): ela garante que nada chegou ao Portal.
  - **Materiais do Portal** (cartão na mesma aba; aparece também sem a ligação com o Portal configurada, porque é o Drive do Bitrix24): os arquivos soltos na pasta `DEXSATA/Materiais do portal` (`IDS.drive['Materiais do portal']`), que o Portal lista em "Materiais" (`portal/bitrix.js` `materiais`, `baixarMaterial`). `GET /api/perfis/portal/materiais` → `{ itens: [{ id, nome, tamanho, em }], pasta }` (subpasta e o que está nela ficam de fora); `GET /api/perfis/portal/material?id=` → o arquivo (só filho direto da pasta, senão 404); `POST /api/perfis/portal/material-enviar { arquivo: { nome, base64 } }` (`corpoMax` 14,5 MB: PDF por `D.pdf` ou Word .docx por `D.word`, até 10 MB; outra extensão → 400; nome repetido ganha outro nome no Drive, nunca sobrescreve; auditoria `portal.material-enviar`, alvo `drive:<id>`); `POST /api/perfis/portal/material-apagar { id }` (um por vez por arquivo, só filho direto da pasta, senão 404; vai para a lixeira do Drive; auditoria `portal.material-apagar`). O Portal mostra a mudança na hora (lê a pasta a cada pedido).
  - **Regra de segurança no Portal** (`portal/server.js`, rotas `/interno/*`): aceitas só com o segredo `DX_INTERNO_TOKEN` no cabeçalho `X-DX-Interno` (ou `Authorization: Bearer`, o canal "external API" do Vibe, que deixou de ser obrigatório), comparado pelo SHA-256 em tempo constante. Segredo do servidor vazio ou com menos de 32 caracteres = as rotas não existem. Qualquer falha (sem segredo, segredo errado, rota inexistente, método errado) → 404 "Endereço não encontrado.", antes de ler o corpo; mais de 20 recusas por minuto do mesmo endereço → 429 em todo `/interno/*` (até com o segredo certo) até a janela virar; a primeira recusa da janela e a que atinge o limite vão à auditoria do Portal (`interno.recusado`, `interno.limite`). `/interno/parceira` confere no Bitrix24 que a empresa é `PARTNER` (senão 400) e recusa empresa suspensa (409), tudo ou nada; `/interno/usuarios` nunca devolve senha, resumo ou código de convite; `/interno/usuario/situacao` com `bloquear` derruba as sessões e invalida o convite pendente. Nada do segredo dos dois passos (`totp_*`, cifrado) nem dos códigos de recuperação sai em rota interna; `/interno/usuarios` só diz `doisPassos: true|false`.
  - **Acesso no Portal (0.3.5)**, para referência (detalhes em `portal/server.js`): "Esqueci minha senha" sem e-mail (`POST /api/senha/esqueci`, resposta sempre igual, limite por endereço de origem e por e-mail, tabela `pedidos_senha`, auditoria `senha.pedida`; resolve em `senha.redefinida`; o administrador da parceira também gera o link na Equipe, menos para si mesmo; o envio automático do link por e-mail tem um ponto de extensão único, `enviarLinkPorEmail`, que hoje não envia nada); dois passos TOTP (RFC 6238, ±1 passo, o mesmo passo não vale duas vezes, 8 códigos de recuperação guardados por resumo, erros somam no bloqueio de 5 em 15 min por e-mail; segredo cifrado com AES-256-GCM por uma chave derivada (HKDF) de `DX_PORTAL_CHAVE` ou, sem ela, do `DX_INTERNO_TOKEN` — trocar a chave invalida os dois passos já ativados, que precisam ser tirados e ativados de novo); troca de nome (a pessoa, o administrador, a DEXSATA) e de e-mail (administrador e DEXSATA); `usuarios` com e-mail único por `(empresa_id, email)` (migração automática e idempotente do banco antigo, que tinha o e-mail único sozinho), "Escolha a empresa" na entrada quando a senha serve a mais de uma conta e "Trocar de empresa" no menu (pede a senha daquela conta). Variáveis novas do Portal: `DX_PORTAL_CHAVE` (opcional, 32+ caracteres) e `DX_PORTAL_URL_PUBLICA` (opcional, só para o ponto de extensão do e-mail).

**prazo**
- `GET /api/prazo/abrir?aba=jurisprudencias` (ou com `busca`) lê o acervo de jurisprudências; nas outras abas vai o que já está guardado (`D.acervo.listar` com `soGuardado`) e, sem nada guardado, `jurisprudencias.carregar: true` (a tela mostra o atalho para a aba, sem número). Os modelos de peça vêm sempre (guardados 10 min).
- `GET /api/prazo/pacote`: até 120 documentos (mais → 413 "São mais de 120 documentos para um arquivo só: baixe um a um.") e até 60 MB juntos, conferidos pela soma dos tamanhos da lista e de novo pelos bytes de verdade, baixados de 4 em 4 (passou → 413 "Os documentos passam de 60 MB juntos: baixe um a um."). O que a listagem da pasta do caso trouxe sai por `ctx.bx.baixar`; o id que só o checklist cita passa por `D.arquivos.baixar` (confere que está debaixo da pasta do caso). Documento que saiu da pasta recusa o pacote inteiro com 404 dizendo qual ("… não está mais na pasta do caso. Atualize a tela e baixe os outros um a um."): nunca sai .zip pela metade. Nome do arquivo: `Documentos para <tipo> - <cliente>.zip`.
- Além do funil gravado no prazo (`D.prazos.obter`), o caso é conferido pelo funil em que o negócio está agora (`CATEGORY_ID`): num funil cujo módulo o perfil não tem → 404 "Prazo não encontrado." (`abrir`, `cumprir`, `devolver`, `documento`, `arquivo` e `pacote`). Negócio que não existe mais (ou saiu dos funis de caso): `abrir` mostra o prazo sem o caso; `devolver`, `documento`, `arquivo` e `pacote` → 409 "O caso deste prazo não está mais no Bitrix24.".
- `POST /api/prazo/cancelar { id, motivo }` e `/corrigir-fatal { id, data, motivo }` (`prazos: total`): só com o prazo em curso; `acoes.cancelar` e `acoes.corrigirFatal` dizem à tela se mostra os botões.

**prazos**
- "Conferir pasta" (cartão das pastas distribuídas): `POST /api/prazos/pasta-ciencia { id }` (`prazos: editar`) grava a ciência da pasta — evento `prazo` "Ciência da pasta distribuída" no histórico do caso e auditoria `prazos.pasta-ciencia` — só quando quem pede é o advogado do caso (perfil `advogado`), com a pasta na conferência (Indicações em "Com o advogado · conferência"; Trabalhista em "Pasta com a advogada", sem aceite), uma vez por distribuição (vale a ciência dada desde `distribuidoEm`: a redistribuição pede outra). O caso é conferido antes pelo módulo de prazos e pelo do funil (404). Devolve `{ ok, ciencia }` (o instante ISO da ciência, ou `''` sem ela). No painel, cada item de `pastas` traz `ciencia` e `daCiencia`; a tela chama a rota só com `daCiencia` e abre `#pasta/<id>/conferir` (Indicações) ou `#trabalhista/<id>`; quem não edita prazos vê "Ver pasta".
- `cumpridosMes` do painel conta como `D.prazos.listar`: só os funis do perfil (prazo sem funil gravado vale como Indicações; o comercial conta só os do trabalhista) e, com `proprios`, só os de quem pede; o mês é o de Brasília.
- `POST /api/prazos/diligencia-decidir` e `/diligencia-prorrogar`: com `semMensagem` no detalhe da auditoria da operação (seção 5), a resposta traz `avisos` ('A mudança foi gravada, mas a mensagem não entrou na conversa da parceira no Portal: envie de novo por "Responder".'), e a tela não diz que a parceira foi avisada.
- Na tela, o número do link `https://wa.me/` entra só com os dígitos.
- `GET /api/prazos/casos` (os casos das ferramentas: prazo para parceira, delegar, anotações e falar com o cliente) lê os casos ativos de cada funil do perfil, até `MAX_CASOS` (300) por funil, e devolve `cortado` (lista cheia conta como cortada) e `corte`; cada ferramenta avisa, junto da escolha do caso, que só os 300 mais recentes de cada funil entram na lista.

**pastas**
- `GET /api/pastas/abrir`: com a ação `aceitar-pasta` possível, `apoio` traz a prévia do aceite — `diasProtocolo` (null sem valor), `diasDefinido` (a diretoria gravou `dias_protocolo` em Parâmetros), `limitePrevisto`, `pelaDefesa` (o prazo da defesa vence antes e passa a ser o limite) e `prazoDoAceite`. A tela mostra `[DIAS]` sem valor e o número entre colchetes enquanto ele é só o padrão (princípio 5).
- **Conversa com a parceira** (seção Histórico): `GET /api/pastas/abrir?secao=historico` traz `conversaParceira: { comParceira, total, aguarda, ultima: { quem, quando, texto (até 300), daParceira } }` — as mensagens que ela escreveu no Portal (`caso.observacao`, comentário com a marca do Portal) e as que a DEXSATA mandou para ela; `aguarda` quando a última é dela (ordem pela hora inteira: a resposta gravada no mesmo segundo vem depois). `pode.mensagem` = perfil que atende a pasta (`diretor`, `coord_tecnico`, `coord_adm`, `advogado` do caso) e caso com empresa parceira. `POST /api/pastas/mensagem-parceira { id, texto }` (regra `{ perfis: ATENDE }`; 2 a 4.000 caracteres que se leem) → `D.historico.registrar({ tipo: 'parceira', titulo: 'Mensagem para a parceira', paraParceira: true })`: evento no histórico e comentário `[Para a parceira] <texto>` no negócio, que o Portal mostra na conversa do caso. Um por vez por caso (`D.umPorVez('parceira:<id>')`); a mesma mensagem a menos de 10 minutos → 409 (`D.historico.repetido`); caso sem empresa → 409; auditoria `pastas.mensagem-parceira`. É a resposta geral às mensagens que a parceira escreve no caso (Anuências só avisa sobre anuência e documentos; chamado responde-se no chamado).
- `POST /api/pastas/ia-responder` devolve `enviada: false` (a resposta fica no banco e no histórico); a tela só diz "Resposta enviada." com `enviada === true`.
- A busca de `GET /api/pastas/lista` precisa de 2 caracteres que se leem (`D.oQueSeLe`); senão 400 "Busca: escreva pelo menos 2 caracteres.".
- `POST /api/pastas/contato { id, telefone, email }` (diretor, coord_tecnico, coord_adm e o advogado do caso): `bx.corrigirContato`, com as regras de telefone e e-mail do cadastro. O histórico e a auditoria não repetem o dado: só o final do telefone.
- Com `encerrar` ou `reprovar` possível, `apoio.emAberto` traz `{ prazos, diligencias }` em aberto (seções resumo, processo e conferir): o formulário mostra a caixa marcada "Cancelar também".

**indicacoes** (`#indicacoes`, Funil de indicações)
- Só lê: tudo o que as parceiras mandam pelo Portal do Parceiro (`portal/bitrix.js`) e vira negócio no Bitrix24 — funil Indicações (17) em todas as etapas, inclusive Rascunho, "Captado · novo", "Cliente respondeu NÃO", "Não reconheço" e "Arquivado"; Chamados (25); Diligências da parceira (23). Nenhuma rota grava, e a etapa não anda aqui: cada painel traz os atalhos para a tela que age naquele passo (Anuências, IA Caroline, Publicações e distribuição, as seções da Pasta do cliente) e "Abrir no Bitrix24" (`https://dexsata.bitrix24.com.br/crm/deal/details/<id>/`, outra aba, `rel="noopener noreferrer"`).
- Regra de acesso de todas as rotas: `{ perfis: ['diretor', 'coord_tecnico', 'coord_adm'] }` (o perfil em uso: "ver como" advogado ou comercial → 403). Por quê: o advogado tem `indicacoes: proprios` (o quadro de todas as parceiras não é dele); o comercial não alcança Indicações nem os chamados (`D.chamados.listar` → 403); mudar isso é mudar o `MAPA` de `lib/regras.js`.
- `GET /api/indicacoes/painel?aba=casos|chamados|diligencias|monitorados|atividade&parceira=<id>&periodo=30|90|365|tudo&busca=` → `{ aba, abas: [{ id, rotulo, selo }], periodo, parceira, busca, hoje, parceiras, indicadores, colunas: [{ etapa, tipo, recolhida, total, foraDaLista, cartoes }], cortado, corte }`. Colunas na ordem de `bitrix/etapas.json`; as encerradas (`tipo` G/P, menos "Cliente respondeu NÃO") vêm `recolhida` com a contagem e só os 12 cartões mais recentes. Abertas: até 3.000 (`cortado`). Busca (2 caracteres que se leem, até 80) em cliente, CPF (só dígitos), número SOL-/CH-, autor, assunto; nos encerrados alcança os 300 mais recentes. Período = data de criação (dia de Brasília). Leituras em lote (`D.juntos`).
- Cartão de caso: `numero`, `cliente`, `cpfMascarado` (o CPF inteiro nunca sai), `empresa`, `tipo`, `responsavel`, `desde` (entrada na etapa), `origem` (`portal`: ORIGEM Indicação, Indicação incidental ou Defesa manual; `captada`: Defesa captada; `manual`: o resto), `enviadoPor` (só o nome do `ENVPOR`, sem o e-mail), `urgente`, `parado` (rascunho há mais de 24 h), `docs`.
- `GET /api/indicacoes/caso?id=` (o caso, o procedimento `PROCED`, a captação `CAPTFORMA`, o caso de origem `CASOORIG`, a data dos aceites `ACEITESEM`, checklist com os arquivos, pastas do Drive, histórico com a conversa do Portal, diligências e chamados do caso, `proximo`, `atalhos`, `bitrix`); `GET /api/indicacoes/chamado?id=` e `/diligencia?id=` (só a contagem das tentativas de contato, nunca os dados delas); `GET /api/indicacoes/arquivo?id=&arquivo=` (`D.arquivos.baixar`: só arquivo debaixo da pasta do caso, senão 404).
- Aba `monitorados` (Documentos monitorados): `colunas: []` e `monitorados: { limite: 20, parceiras: [{ id, nome, total, invalidos, captadas, itens: [{ tipo, documento, nome, papel, captadas: { total, casos: [{ id, numero, autor, etapa, criadoEm }] } }], semVinculo: { total, casos } }] }`. Lê o DOCSMONIT das empresas PARTNER na mesma leitura da lista de parceiras (`bx.empresas(…, { monitorados: true })`) e, das defesas captadas, só os negócios do funil Indicações com `DOCMONIT` preenchido (`'!UF_CRM_DX_DOCMONIT': false`, das parceiras no filtro, criados no período), com `select` dos campos mostrados. Item "tipo|documento|nome|papel" (o que `portal/bitrix.js` `incluirMonitorado` grava): documento de 11 (CPF) ou 14 (CNPJ) dígitos válidos, tipo coerente, até 4 partes, sem repetição; o resto é ignorado e contado em `invalidos`, nunca mostrado. Documento sempre por `R.mascara` (a máscara do Portal: CPF `***.ddd.ddd-**`). A defesa liga ao documento pelos dígitos do `DOCMONIT` (com ou sem pontuação) ou, se ele vier mascarado, pelos 6 dígitos do meio do CPF; a que não casa com nenhum fica em `semVinculo`. Até 10 defesas listadas por documento (cada uma abre o painel do caso). Parceira sem documento válido aparece com `total: 0` ("sem monitoramento"). Busca: nome da parceira (traz a parceira inteira), nome, papel, tipo ou dígitos do documento (conferidos no servidor). Selo da aba: documentos válidos (da parceira filtrada). Indicadores: `parceiras` (com monitoramento; sub: quantas sem), `documentos` (sub: itens inválidos), `captadas` (no período; sub: sem documento correspondente). Só leitura: a inclusão é da parceira, no Portal (`POST /api/monitorados`).
- Aba `atividade` (Atividade no Portal): o que as parceiras fizeram no Portal, lido da auditoria do Portal por `D.portal.cliente(ctx).chamar('/interno/auditoria', { empresaId? }, { idempotente: true })` (os 500 registros mais recentes; com o filtro de parceira, só os dela). `colunas: []` e `atividade: { conectado, exemplo, erro, total, limite: 200, itens: [{ id, quando, quem, empresaId, empresa, acao, rotulo, tipo: 'caso'|'chamado'|'diligencia'|'monitorado', negocio, numero, espera }] }`. Só as ações de trabalho da tabela `REGRAS.ATIVIDADE` (indicação, defesa, documento, ações do caso, mensagem no caso, chamado, diligência, monitorado); login, senha, equipe, avisos e recusas internas ficam de fora. Cada registro é conferido (data ISO, empresa > 0, alvo `negocio:<id>`, número SOL-/CH- no formato); o `ip` e o `detalhe` cru nunca saem (do detalhe só o número). `espera` = a ação pede alguém da DEXSATA (envio, mensagem, entrega, pedido de baixa ou de mais prazo, orçamento aprovado, documentos enviados). Sem `DX_PORTAL_URL`/`DX_INTERNO_TOKEN` → `conectado: false` (a tela diz o que falta); Portal fora do ar → `erro` com a mensagem, e o resto do painel abre. Filtros: parceira, período (data da ação), busca (ação, pessoa, número). Indicadores: `eventos`, `espera`, `mensagens`, `parceiras`. O registro abre o painel do caso, chamado ou diligência (ou a aba de monitorados). No modo de exemplo, o Portal de mentira monta a auditoria a partir dos negócios do exemplo.
- Selo do menu (`app.selo('indicacoes')`, mesma regra das rotas, `D.guardado('selo:indicacoes')` 1 min): chamados em "Aberto" + diligências em "Com o advogado · validando" + casos em "Aguardando precificação" — o que a parceira mandou e espera a DEXSATA e que nenhum outro selo conta (anuências ficam na agenda de Anuências; "Aguardando distribuição" no selo de Publicações). Soma também os casos cuja última mensagem da conversa é da parceira (lidos em lote, guardados 10 min; o caso já contado em "Aguardando precificação" não conta de novo); no quadro, o cartão traz `mensagem: true`.
- `POST /api/indicacoes/recusa` aceita `{ caso, … }` sem `id` quando a rotina ainda não registrou a recusa (automação desligada); `POST /api/indicacoes/recusa/reabrir { id, motivo }` reabre a perdida ou definitiva. As duas exigem diretor ou coord_tecnico.
- O caminho Portal → Bitrix24 → CRM é conferido em `crm/testes/indicacoes-ponta.test.js` (o Portal de verdade com o cliente dele no mesmo Bitrix24 de mentira do CRM), inclusive o documento monitorado incluído no Portal aparecendo mascarado na aba do CRM; e a ida e volta com a ligação configurada: mensagem no caso → atividade e pasta → "Mensagem para a parceira" → Portal; chamado → selo → Anuências → Portal → réplica; diligência pedida na pasta → ciência, anexo e entrega no Portal → selo → recusa em Prazos → orientação no Portal; defesa enviada → selo → precificação em Publicações → aprovação no Portal; material enviado em Perfis → baixado no Portal → apagado.

**publicacoes**
- `POST /api/publicacoes/registrar`: uma de cada vez por processo (os dígitos) e data; a mesma publicação (mesmo processo, mesma data e mesmo texto) → 409.
- `POST /api/publicacoes/distribuir`: o prazo que uma tentativa anterior já criou para a publicação (`publicacao_id`, status diferente de `cancelado`) é aproveitado, com aviso, e a resposta usa o tipo e o advogado dele: `{ ok, prazoId, advogadoId, advogado, tipo, reaproveitado, avisos }`. Se a publicação não sai da caixa depois do prazo criado, o erro começa com "O prazo foi criado (<tipo> para <nome>), mas…" (404 quando a publicação sumiu do Bitrix24; senão o mesmo 4xx, ou 502), e "Distribuir" de novo aproveita o mesmo prazo.
- `POST /api/publicacoes/ciente` com o prazo de uma distribuição que não terminou → 409.
- `POST /api/publicacoes/aceitar-todas { vistos }` vai em rodadas: no máximo 10 publicações ou 15 s por POST, e devolve `restantes` (quantas completas ainda esperam) e `vistos` (os ids que ficaram de fora nesta rodada e seguem na caixa). A tela chama de novo com os `vistos` somados até `restantes` ser 0, mostrando "Distribuindo: x de y". O selo de publicações é só contagem (`bx.contar`), guardada 1 min para todos (`D.guardado`, descartada quando o CRM grava).
- `POST /api/publicacoes/aceitar-todas`: erro que não é 4xx para a rodada (as publicações seguintes vão para `fora` como "Não processada…"); a mensagem dele vai para `fora` quando ele tem status (o "O prazo foi criado…, mas…" inclusive) e, sem status, sai "O Bitrix24 não respondeu ao distribuir esta publicação. Tente de novo.".
- A regra de citação casa a palavra inteira (`cite-se`, `citem-se`, `citação`, `citado`, `citada`), nunca "cit" solto ("explicitar", "solicitação", "licitação").
- Sugestão com `conferir` (caso trabalhista, ou prazo no texto que a regra não leu: em horas, "dia" no singular, por extenso) é sempre incompleta: fica fora do "Aceitar todas", não preenche data pelo padrão do tipo, e `distribuir` sem `dataInterna` → 409.
- `POST /api/publicacoes/distribuir` grava ULTMOVEM do caso com a data da publicação, se for mais nova que a que ele tem.
- `POST /api/publicacoes/reabrir { id, motivo }`: distribuída ou ciente volta para "Pendente"; com prazo em curso ligado a ela → 409. O prazo já cumprido fica no caso, sem `publicacao_id`. O painel traz `tratadas` (até 30, do período) com `prazoEmCurso`.
- `POST /api/publicacoes/corrigir-orcamento { id, valor }`: transição `corrigir-orcamento`; `cartoes.precificar.orcados` lista os que estão com a parceira.

**anuencias**
- `GET /api/anuencias/painel`: a agenda traz o que venceu e o que vence até o 2º dia útil depois de hoje (`periodo=hoje`, por `R.somaUteis`: na sexta-feira, o que vence na segunda não some) ou até 30 dias corridos (`periodo=mes`).
- O repasse do dia: "Repasse a N cliente(s)", com "trabalhista(s)" quando todos os casos do dia são do funil Trabalhista.
- O e-mail do financeiro da parceira (`finEmail`) fora do padrão estrito (princípio 6) sai `''`.
- `POST /api/anuencias/avisar-parceira`, `/cobrar-comercial` e `/avisar-advogado`: um pedido de cada vez por caso, follow-up ou fatura; a mesma mensagem sobre o mesmo item a menos de 10 minutos da anterior não sai de novo → 409 ("Esta mensagem já foi enviada à parceira há instantes. Atualize a tela.", "Esta cobrança já foi enviada há instantes. …", "Este aviso já foi enviado ao advogado há instantes. …"). Texto diferente é outra mensagem; passados os 10 minutos, a mesma sai de novo. `responder-chamado` tem a conferência de `D.chamados.responder` (seção 5).
- Agenda: pedido sem a mensagem 1 entra no dia em que chegou ("Enviar mensagem 1"), sem esperar `anuencia_aviso_h`; "Cliente respondeu NÃO: esclarecer ou cancelar" (tipo `resposta-nao`) vence no dia útil seguinte à resposta.
- `POST /api/anuencias/cancelar { id, motivo }` (diretor, coord_tecnico): transição `cancelar`. Na tela só a diretoria vê o botão; a coordenação técnica cancela pela pasta.

**cadastro**
- E-mail fora do padrão estrito → 400 "E-mail: confira o endereço." (o que passa é gravado em minúsculas).
- `GET /api/cadastro/painel` do comercial (que só cadastra trabalhista): `parceiras: []`, sem ler as empresas.
- Falha 5xx do Bitrix24 ao criar o negócio depois do contato gravado: o mesmo status, com a mensagem de que o contato já foi criado (ou atualizado) e de que tentar de novo é seguro; a defesa tem a sua.
- Cliente que já tem cadastro só ganha o WhatsApp e o e-mail que faltam; `GET /api/cadastro/consulta` diz o que ele já tem (`temWhatsapp`, `temEmail`) e a tela avisa o que fica como está.
- Defesa: ao escolher a parceira, a tela mostra a situação dela no Portal; suspensa, encerrada ou sem Portal, em laranja (avisa, não impede).

**funil** (`#funil` e `#followup`)
- O funil trabalhista é lido por grupo de etapas, cada leitura até `CORTE` (3000; seção 11). `GET /api/funil/painel` lê as etapas em andamento (tipo `A`) à parte das encerradas e devolve `cortado` (uma das leituras bateu no teto) e `corte`; a tela avisa a leitura parcial.
- A agenda (`GET /api/funil/followups`) e a rotina `funil.followups` (de 30 em 30 min) leem só as 6 colunas do quadro e, fora delas, pelo id (de 50 em 50), os casos de que precisam.
- Os follow-ups de um caso são lidos por caso (seção 5: o teto de 5 000): o painel conta os avisos já mandados só em "Documentos pendentes" e só nos cartões que vão à tela (até 60); o resto do painel usa só os follow-ups em aberto. A rotina relê cada caso do mesmo jeito.
- A rotina `funil.followups` devolve `{ motivo, criados, concluidos, falhas: [{ casoId, erro }] }`: o caso que o domínio recusa (4xx) é pulado e anotado no registro; erro sem status ou 5xx para a rodada.
- O cliente gravado no follow-up é cortado em 120 caracteres (com "…"), o tamanho que `D.followups.criar` aceita.
- Follow-up automático de lead sem comercial ativo vai para o comercial ativo do CRM e, sem nenhum, para a diretoria (o primeiro diretor ativo; o detalhe diz por quê). Sem ninguém: `falhas` ganha "Nenhum comercial nem diretor ativo no CRM para receber o follow-up." e o registro do servidor, uma linha.
- `POST /api/funil/transicao` com `followupId`: depois de a etapa mudar, a falha ao concluir o follow-up vira o aviso "O follow-up não foi marcado como feito: marque à mão na agenda." — nunca erro.

**trabalhista**
- `GET /api/trabalhista/lista` lê as etapas em andamento à parte das encerradas, cada leitura até 3000, e devolve `cortado` e `corte`; a tela avisa que a lista e a busca alcançam os mais recentes de cada grupo.
- Checklist: a auditoria `trabalhista.checklist` só entra depois de o Bitrix24 aceitar o JSON. Em `POST /api/trabalhista/doc-enviar`, PDF guardado e checklist não gravado → 502 dizendo que o PDF está em "Outros arquivos da pasta" e que o item continua como estava.
- `POST /api/trabalhista/doc-remover { id, item, n, nome, total }` (`editar`): tira um arquivo de item com vários; o PDF fica no Drive. Item de um arquivo só → 400; lista que mudou (nome na posição ou total) → 409; sem nenhum arquivo, o item volta a pendente.
- `POST /api/trabalhista/qualificacao` e `/reuniao`: uma de cada vez por caso, com o caso relido na vez dele; o mesmo dado de novo responde `mudou: false`, sem gravar nem registrar (a tela diz que a reunião já estava marcada).
- Exemplo: `crm/demo/trabalhista.js` deixa `ativa` a conversa da IA Fernanda da pasta da vitrine (`VITRINE.conversaTrabId`, do caso `VITRINE.casoTrabId`), como na página 19; se a conversa não for desse caso, lança erro.

**acordos**
- Cada linha de `remuneracao.linhas` do painel traz `lancado` (a soma das despesas não canceladas dessa pessoa e mês na categoria "Remuneração sobre honorários") e `falta` (o que a remuneração de agora passa disso); `despesa` é a mais recente.
- `POST /api/acordos/cancelar { casoId, motivo }` (`total`; só com o processo ativo): cancela as parcelas em aberto e limpa o acordo do caso; dá para registrar de novo. Parcela já recebida → 409. Parou no meio: o acordo continua no caso e repetir termina.
- `POST /api/acordos/desfazer-recebimento` e `/desfazer-repasse { id, motivo }` (`total`): seção 5. Remuneração do mês já lançada como despesa não muda sozinha: volta em `avisos`.
- `POST /api/acordos/remuneracao`: a pessoa nunca recebe mais que a remuneração do mês. Já lançada e sem `falta` → 409; com `falta` maior que zero, lança a diferença como complemento (título terminado em " · complemento", valor = `falta`, origem "Diferença de …") e devolve `{ ok, id, valor, complemento }`; a auditoria leva `total` e `jaLancado`. A tela oferece "Lançar a diferença".

**executiva**
- `GET /api/executiva/painel` lê só a janela dos 6 meses ou as etapas em aberto, cada lista só com os campos que as contas usam (`select`), e guarda a leitura por 3 min por mês e dia (`D.guardado`, descartada quando o CRM grava no Bitrix24; a produtividade, do banco, é sempre a de agora). Cada leitura até `CORTE` (3000), e devolve `cortes` (os rótulos das leituras que bateram no teto) e `corte`; a tela diz quais números podem estar incompletos.
- Cada item de `parceiras` traz `seisMeses` (indicações recebidas na janela), `ativos` (casos dela hoje numa etapa em andamento; rascunho e captado não contam) e `nova` (primeiras indicações no mês: nenhuma antes, nem na janela nem antes dela).
- "Recebido" soma o valor pago, com multa e juros; a tela e a planilha dizem isso.
- Funil das indicações: das recebidas no mês, quantas já passaram de cada passo (anuência, aceite, protocolo); cada passo cabe no anterior, nunca passa de 100%.

**dre**
- `GET /api/dre/painel` lê Faturas e Despesas só na janela que a tela usa, pelo dia em que o dinheiro se moveu (`PAGOEM`, ou `RECEBEM` quando só ele foi preenchido; `REPEM`), pelo que vence no mês dos lançamentos (`VENCE`) e, pela etapa, pelo que está em aberto; cada leitura até `TETO` (3000). Devolve `corte: { ate, mes, abertos, leads, teto, periodo }` (até que dia os valores podem estar incompletos e o que mais foi cortado) ou `null`, e `vazio` (nada nos dois funis, por uma sonda de um registro quando a janela e o em aberto vêm vazios).
- Despesa "Agendada" com a data já passada: `situacao: 'confirmar'` ("Confirmar pagamento", em vermelho), sem mudar a etapa; a executiva a conta em atraso. `POST /api/dre/desfazer-pagamento { id, motivo }` (`total`). `POST /api/dre/receber` a menor segue a regra de `faturas.receber`.
- `GET /api/dre/recorrentes` lê só as despesas dos dois meses (por `COMPET` ou por `VENCE`); com uma leitura cortada, `cortado: true` e `itens: []`, e o `POST` → 409. Parou no meio: o erro diz quantas já foram geradas ("N de M despesas foram geradas antes da falha… Abra a prévia de novo…"), e as geradas não se repetem.
- `regras` (para os testes) exporta também `janelasDe` e `TETO`.

**faturas**
- `GET /api/faturas/painel`: as em aberto (etapas tipo `A`) e as encerradas em leituras separadas, cada uma até `TETO` (3000); com as encerradas cortadas, as pagas (`PAGOEM`) e as repassadas (`REPEM`) no mês são lidas à parte, pelas datas. Devolve `cortado: { abertas, encerradas }` e `corte`. Os casos são lidos só para as faturas da tabela e as em aberto, de 50 em 50.
- `orcamentosSemFatura: { total, valor, itens }`: casos do funil Indicações com ORCSIT "Aprovado", fora das etapas perdidas (tipo `P`), sem fatura de orçamento não cancelada. O botão abre "Nova fatura" preenchida; nada é gerado sozinho. `POST /api/faturas/nova` de orçamento com caso vai em `D.umPorVez('orcamento:<casoId>')`: o clique dobrado recebe 409.
- `POST /api/faturas/desfazer { id, motivo }` (`total`): `D.faturas.desfazerRecebimento`.
- Selo do menu (`app.selo('faturas')`): os "Lembretes de hoje" da régua, os mesmos do painel (parcela de acordo não conta).
- `opcoes.parceiras[].parceira` é `false` para empresa que só aparece em fatura antiga (vale no filtro; a fatura nova só oferece as parceiras). `POST /api/faturas/nova` com `empresaId` que não é parceira do cadastro → 400 "Parceira: escolha uma parceira do cadastro.".
- `lembretes` trazem a linha inteira, com `passo`: o lembrete do dia abre com qualquer filtro na tabela.
- `POST /api/faturas/gerar { competencia, empresas }` vai em rodadas: no máximo 10 faturas criadas ou 15 s por POST; as parceiras que não couberam voltam em `restantes` e a tela as manda de novo, mostrando "Gerando: x de y".
- O e-mail da parceira (`finEmail`) e o do cliente fora do padrão estrito (princípio 6) saem `''`.

**ia**
- O bloco de anuências de `GET /api/ia/painel` inclui os pedidos em "Cliente respondeu NÃO" (por último, em vermelho): cada item traz `nao` e `respondeuEm`.
- A fila do advogado (`GET /api/ia/painel`) traz também as conversas dos casos em que ele é o responsável no Bitrix24 (`UF_CRM_DX_ADVOGADO`), mesmo sem prazo dele: os casos das conversas que a regra do banco não deu a ele são lidos numa chamada por funil de caso, com o filtro do dono (sem conversa assim, nada é lido), e vão a `D.ia` como `{ casos: [d, …] }`. `assumir`, `devolver` e `responder` que o domínio recusa com 404 tentam de novo com o caso da conversa, se ele é do advogado; conversa de caso de outro advogado continua 404.
- Com o NÃO, `GET /api/ia/mensagem1` e `POST /api/ia/msg1-enviada` → 409 ("O cliente já respondeu NÃO a este pedido: a mensagem 1 não é mais enviada…"); `POST /api/ia/avisar-parceira` continua valendo; a tela oferece só o SIM.
- `POST /api/ia/avisar-parceira` segue a regra de `/api/anuencias/avisar-parceira` (acima): um pedido de cada vez por caso, e a mesma mensagem com o mesmo título de evento ("Aviso à parceira: cliente sem anuência") a menos de 10 minutos da anterior não sai de novo → 409 ("Esta mensagem já foi enviada à parceira há instantes. Atualize a tela."), também quando a anterior saiu pela tela de #anuencias. Texto diferente sai; passados os 10 minutos, a mesma sai de novo. As duas rotas têm filas próprias: o que segura a repetição entre as duas telas é a conferência do evento gravado.

## 10. Interfaces internas da fundação

```js
// crm/banco.js
const Banco = require('./banco');
const db = Banco.abrir(caminho /* ou ':memory:' */);     // cria/atualiza o esquema da seção 6; devolve { all, get, run, ins, upd, tx, fechar }
// ins/upd só aceitam tabela e colunas que existem no esquema (nome de coluna nunca vem de fora sem conferência)

// crm/bitrix-falso.js — Bitrix24 de mentira no nível dos métodos REST
const Falso = require('./bitrix-falso');
const f = Falso.criar({ relogio });
f.buscar                                   // (url, opcoes) => resposta — entra no lugar do fetch
f.bx                                       // Bitrix.criar('https://falso.invalid/rest/1/x/', f.buscar)
f.usuario({ id, nome, cargo, ativo = true })
f.empresa({ nome, cnpj, codigo, tipo = 'PARTNER', pacote, diaVenc, finEmail, finWhats, sitPortal, … }) → id
f.contato({ nome, cpf, telefone, email, lgpdEm }) → id
f.novo(funil, etapaNome, campos) → id      // campos com código curto e valor "humano": { TITLE, COMPANY_ID, CONTACT_ID, ASSIGNED_BY_ID, DATE_CREATE,
                                           //   TESE: 'Revisão de veículos', ORCVALOR: 2500, URGENTE: true, ENVEM: iso, ADVOGADO: '905' } — o falso guarda no formato do Bitrix24
f.pasta(paiId, nome) → id                  f.arquivo(pastaId, nome, conteudo /*Buffer ou texto*/, { em }) → id
f.comentario(negocioId, texto, { autorId, quando }) → id
f.negocios  f.contatos  f.empresas  f.pastas  f.arquivos  f.tarefas  f.comentarios      // Map id → registro bruto, para os testes conferirem
f.chamadas                                 // [{ metodo, params }] de tudo que foi pedido, inclusive o que f.falhar fez falhar: esse leva
                                           // falha: '<tipo>' (conte as gravações sem ele). Texto de mais de 4096 caracteres (conteúdo de arquivo) fica
                                           // resumido; passou de 20 000 chamadas, as 10 000 mais antigas saem
f.falhar(metodoOuRegex, vezes = 1)         // os próximos pedidos desse método dão erro — para testar "Bitrix24 fora do ar"
// Método que o falso não conhece → erro ERROR_METHOD_NOT_FOUND (o teste tem de quebrar, não passar calado).

// crm/demo.js
const Demo = require('./demo');
Demo.PERSONAS                              // [{ id:'905', nome:'Dra. Beatriz Lopes', perfil:'advogado', cargo }]
const m = await Demo.criar({ relogio });   // → { bx, db, f, personas } — Bitrix de mentira + banco em memória já com os dados de exemplo
// depois da base, roda cada crm/demo/<m>.js em ordem alfabética: module.exports = async (s) => {…}
//   extensão que lança exceção é pulada (console.error) e entra em m.falhas = [{ arquivo, erro }] — o exemplo abre mesmo assim; demo.test.js exige falhas vazio
//   Demo.criar({ relogio, extensoes }) — extensoes: lista de nomes (sem ".js") para rodar só essas (os testes de um módulo usam a sua); padrão: todas
//   Demo.VITRINE = { prazoId, casoId, casoTrabId, … } — ids dos itens que o PDF mostra abertos (páginas 12, 13 e 19)
//   s = { f, db, bx, relogio, hoje /*'AAAA-MM-DD'*/, dia(n) /*hoje + n dias*/, util(n) /*hoje + n dias úteis*/, P /*personas por id*/, empresas /*nome → id*/, casos /*número → id*/,
//         as(d, 'HH:MM') /*instante ISO do dia d nessa hora de Brasília*/, jaHoje('HH:MM') /*hoje nessa hora, nunca no futuro: antes das 14h05 o dia é espremido até agora, na mesma ordem*/,
//         em(d, 'HH:MM') /*algo que já aconteceu: dia passado → as(); hoje → jaHoje()*/, ha(minutos) /*agora menos n minutos*/,
//         desteMes(d) /*o dia d que já passou, sem sair do mês: antes do dia 1º, o primeiro dia útil do mês (ou hoje, se ele ainda não chegou)*/,
//         ateOFimDoMes(d) /*o dia d que ainda vem, sem passar do último dia do mês*/,
//         daNova(instante) /*o que a parceira nova fez cabe no mês dela: nos primeiros dias úteis do mês, espremido, na mesma ordem, entre o dia 1º e agora*/ }
//   O que a vitrine mostra "no mês" (pág. 20: parcela recebida, repasse feito, parcela a receber, remuneração ainda por lançar; pág. 21: a
//   parceira nova) passa por esses três: a vitrine de cada página tem os estados do PDF em qualquer dia, também no primeiro e no último do mês.

// crm/testes/apoio.js
const { montar } = require('./apoio');
const t = await montar({ relogio, demo, modulosExtras, bitrix });   // tudo opcional
// t.get(caminho, { usuario = 901, papel /*'ADMIN'|'MEMBER'*/, demo, como, persona, cabecalhos }) → { status, corpo, cabecalhos, bytes }
// t.post(caminho, corpo, { usuario, …, semXDX, tipo /*content-type*/ })
// t.f (Bitrix de mentira) · t.db · t.app · t.url · await t.fechar()
```

## 11. Notas de implementação (como o código ficou — vale junto com o que está acima)

Núcleo e banco
- Rodar a suíte: `node --test crm/testes/*.test.js` (o diretório sozinho não funciona no Node 22). `crm/testes/real.js` e os `*.navegador.js` não entram na suíte: rodam à mão.
- Rota não tem parâmetro no caminho: `/api/<módulo>/<segmentos em minúsculas, números, - e _>`; o id vai na consulta (GET) ou no corpo (POST). Os nomes `eu`, `selos` e `demo` são do núcleo.
- Todo manipulador devolve objeto (`{ ok: true }` nas ações). Anexo: `{ arquivo: { nome, tipo, bytes /* Buffer */ } }`.
- `ctx.db.tx(fn)` é síncrono: leia do Bitrix24 antes e grave dentro do `tx`, sem `await`. Ao banco vai texto ISO, nunca `Date`; `undefined` em `ins`/`upd` é "não informado"; `null` em coluna NOT NULL dá erro. `all`/`get`/`run` só aceitam SELECT, INSERT, UPDATE, DELETE. `ins` devolve a chave; `upd` devolve 1 ou 0.
- `ctx.nivel`, `ctx.proprios` e `ctx.exige` com módulo ou ação que não existem lançam erro de programação (vira 500), não 403.
- Respostas de erro: 401 sem identidade do Gateway; 403 sem perfil, bloqueado, id não numérico ou regra de acesso; POST sem `X-DX` → 403; `Content-Type` errado → 415; corpo grande → 413; outro método → 405; GET que passa do prazo (25 s esperando JSON, 110 s no resto) → 503 "O Bitrix24 está demorando. Tente de novo em instantes." (seção 2).
- Modos `X-DX-Demo`, `X-DX-Persona` e `X-DX-Como`: só para perfil real `diretor` (inclui o administrador sem perfil no CRM — sem linha em colaboradores ou com perfil desconhecido; administrador com linha de `parceira` não entra). Modo de exemplo indisponível → 503 em toda rota de `/api`.
- Administrador do Bitrix24 como diretoria (seção 2): hoje vale sempre. Em aberto com o escritório: se deve valer só enquanto não há diretoria cadastrada (primeiro acesso) e se linha com perfil desconhecido deve continuar elevando.
- Rotinas: rodam sempre com o banco e o Bitrix24 reais, nunca com os de exemplo.

Testes de módulo
- `const t = await montar({ modulos: ['prazos'] })` carrega só os módulos citados — use sempre, para o seu teste não cair por causa do arquivo do vizinho.
- No app de teste as rotinas não rodam sozinhas: `await t.rotina('modulo.nome')`.
- Também existem `t.pedir(metodo, caminho, opcoes)`, `usuario: null` (pedido sem cabeçalhos do Gateway), `tipo: null` (sem Content-Type), `t.empresas` (nome → id) e `t.porta`.

Cliente do Bitrix24 (conferido contra o portal real)
- Liste negócios e empresas sempre por `bx.negocios()` e `bx.empresas()`, nunca por `bx.todos('crm.deal.list')` com dado vindo de fora: o Bitrix24 real IGNORA calado um filtro com valor `""`, com lista vazia ou com campo que não existe, e devolve tudo. O cliente protege: `""` e `undefined` no filtro são erro de quem chamou; lista vazia devolve `[]` sem chamar o Bitrix24; campo vazio se filtra com `null` ou `false`.
- Lista que só cresce (o histórico de um funil, Faturas, Despesas) nunca é lida inteira numa leitura só: `bx.negocios` sem `ordem` vem por `ID` decrescente (o negócio mais novo primeiro) e para em `max` (3000), e o que fica de fora é o mais antigo. Leia por grupo de etapas (as em andamento à parte das encerradas) ou por janela de datas, cada leitura com o seu teto de 3000, e diga à tela quando uma bateu nele — `cortado` e `corte` (`funil`, `trabalhista`, `faturas`), `cortes` e `corte` (`executiva`), `corte` (`dre`) —, para ela avisar que os números contam só os registros mais recentes. `dre` e `faturas` leem um a mais que o teto para separar "passou do teto" de "tem exatamente o teto"; `funil`, `trabalhista` e `executiva` tratam a lista cheia como cortada. `GET /api/prazos/casos` também devolve `cortado` e `corte`, com teto de 300 casos ativos por funil (seção 9).
- Datas em filtro: um dia sozinho é o começo dele ("até o dia 10 inclusive" se escreve `'<…': '2026-12-11'`). O cliente cuida dos fusos. Faixa de valor (`>`, `<`) em campo de dinheiro do projeto tem de ser filtrada no código (o Bitrix24 compara como texto).
- Mudar etapa: sempre `bx.moverNegocio` (404 se o negócio não é do funil pedido; o Bitrix24 real aceitaria calado e gravaria só os outros campos). `bx.mudarNegocio` não confere funil.
- Ids: negócio, contato, empresa, pasta, arquivo, tarefa e comentário saem como número; id de usuário sai como texto. O `Map` de `bx.contatos()` aceita a chave em número ou em texto.
- Campo vazio: `""` em `crm.deal.get` e `null` na listagem; sim/não vem `"0"`; vários valores vêm `[]`; `OPPORTUNITY` vem com 8 casas na listagem — use sempre `D.dinheiro`, `D.sim`, `D.dia`.
- `bx.campos(obj, entidade = 'negocio' | 'empresa' | 'contato')` é estrito: data só `AAAA-MM-DD`; data e hora em ISO com fuso (ou `AAAA-MM-DDTHH:MM`, lido como Brasília); arquivo como `{ nome, base64 }`; código desconhecido ou nome fora da lista é erro de programação.
- `bx.apagarArquivo` manda para a lixeira do Drive. Tarefa com prazo só de dia vale até as 18h de Brasília; `concluirTarefa` é idempotente.
- Bitrix de mentira: `f.falhar(metodoOuRegex, vezes, tipo)` com tipo `'erro' | 'limite' | '503' | 'rede' | 'lento'`; `f.etapa(funil, nome)`, `f.lista(campo, nome)`, `f.usuarios`. Quando ele responde um erro `FALSO_*`, o pedido é um que o Bitrix24 real trataria errado em silêncio: conserte quem chamou.
- Operação: o fuso do usuário dono do webhook tem de continuar em Brasília (os filtros por data e hora são lidos no fuso dele).

### Como ficaram o domínio e os dados de exemplo (para quem escreve módulo de tela)

- `crm/dominio.js` junta quatro arquivos: `base`, `servicos`, `casos` e `operacoes`. O formato de cada objeto mapeado (caso, diligência, publicação, chamado, fatura, despesa) está documentado no topo de `crm/dominio/casos.js`; o de cada serviço, no topo de `servicos.js` e de `operacoes.js`. Leia os cabeçalhos e as funções que for chamar — não é preciso ler os arquivos inteiros.
- Antes de `D.transicao`, confira o acesso ao módulo com `D.casoPorId(ctx, id, { modulo })` (transicao só confere a tabela de transições e o dono). `D.transicao` devolve `{ etapa, avisos? }`: mostre `avisos` a quem fez a ação. Use `D.acoesPossiveis(ctx, casoMapeado)` para decidir os botões (também existem `D.TRANSICOES` e `D.COM_ORCAMENTO`). Em `D.contexto`, passe juntos os registros e os casos a que eles se referem.
- `D.prazos.listar(ctx, filtros)`: só as chaves `advogadoId`, `status` (um nome ou lista), `de`, `ate`, `casoId` — chave desconhecida é erro 500; nunca repasse `ctx.q` inteiro. Cada prazo sai com `situacao` e `diasUteis`.
- Síncronas (devolvem o valor, sem promessa; servem dentro de `ctx.db.tx`): em `servicos`, `prazos.listar`, `prazos.obter`, `prazos.nivelDe`, `tempo.registrar`, `tempo.indice`, `param`, `paramDefinido`, `definirParam`; em `operacoes`, as que só mexem no banco — `consultas.*`, `followups.*`, `ia.*` e `avisos.*` — e as contas `faturas.situacao` e `faturas.encargos`; e tudo de `base` e os mapeadores de `casos` (`D.caso`, `D.checklist`, `D.diligencia`…, `D.acoesPossiveis`). Atenção: `revisao.validar`, `revisao.pedirAjuste` e `chamados.resolver` estão escritas sem `async`, mas devolvem promessa (chamam funções assíncronas): use `await`. As demais são assíncronas.
- `D.casos(ctx, { funil, filtro, modulo, max })`: filtro com LOGIC, grupo aninhado ou chave fora do padrão é erro de programação (500). `D.casoPorId(ctx, id, { modulo, funil })` devolve 404 para o que não é do usuário e para o caso de um funil que o perfil não alcança (seção 5).
- `D.arquivos.enviar` já registra "Documento anexado" no histórico e audita. `D.arquivos.*` não conferem permissão: recebem o negócio já conferido por quem chama.
- `D.historico.doCaso` devolve, além dos seis campos, `prazoId` e `paraParceira`. `D.tempo.indice` exige `desempenho: ver` (advogado recebe 403) e traz também `real`, `reagendadosPct` e `minIndireto`.
- Evento gravado junto com uma data do negócio: use o tipo do marco, para o histórico mostrar o fato uma vez só — MSG1EM, ANUEM, CONTENVEM, CONTASSEM = `cliente`; ENVEM, ORCEM = `parceira`; DISTEM = `coordenador` (Indicações) ou `documento` (Trabalhista); ACEITEEM = `documento`; PROTEM, FASEEM = `processo`; CAPTEM = `sistema`.
- Caso sem empresa parceira (cadastro manual): `anuencia-nao` e `reprovar` não geram mensagem; `devolver-pasta` e `precificar` devolvem um aviso, porque dessas etapas só a parceira tira o caso, pelo Portal.
- Dados de exemplo: o elenco e os casos-vitrine estão no bloco de comentário do topo de `crm/demo.js` (leia só esse bloco: o arquivo passa de 160 KB) e `Demo.VITRINE` traz os ids. O núcleo (`crm/demo.js`) cria cerca de 390 negócios nos 7 funis (toda etapa com 2 ou mais), uns 130 clientes, 6 parceiras, uns 120 prazos, uns 20 follow-ups, uns 100 negócios em Faturas e outros 100 em Despesas, e o acervo com 24 jurisprudências e 21 modelos; as extensões de `crm/demo` somam o que é de cada módulo (publicações, prazos, conversas das IAs, faturas…) — uns 410 negócios no total. Esses números mudam sempre que um módulo acrescenta exemplo: para os de hoje, conte com node — `Demo.criar({ extensoes: [] })` dá só o núcleo, `Demo.criar()` o total (`m.f.negocios.size`, `m.db.get('SELECT COUNT(*) AS n FROM prazos').n`…). No núcleo a tabela `providencias` nasce vazia; a extensão `crm/demo/anuencias.js` grava uma providência feita (o pedido de novo aceite à parceira com os termos de conformidade vencidos), para a agenda de `#anuencias` mostrar os dois estados. As extensões (`crm/demo/<m>.js`) juntas não podem levar a criação a mais de meio segundo.
- Módulo pronto e revisado, para servir de referência de estilo e de estrutura: `crm/modulos/ia.js`, `crm/public/telas/ia.js`, `crm/testes/ia.test.js`, `crm/testes/ia.navegador.js` e `crm/demo/ia.js`.

## O que volta do Bitrix24 e a cópia do banco

- `dominio/tarefas.js`, rotina `prazos.tarefas` (5 min): tarefa do prazo concluída no Bitrix24 cumpre o prazo no CRM (`sem_protocolo` diz quem e quando) e avisa o advogado. Prazo com o supervisor não muda.
- Rotina `funil.tarefas` (5 min): cada follow-up aberto tem uma tarefa (`followups.tarefa_id`; `tarefa_sinal` é o resumo do que foi gravado, para não regravar). Adiar, concluir e cancelar no CRM vão para a tarefa; concluir a tarefa conclui o follow-up. Exceção: recusa de orçamento, que se decide no CRM.
- Comentário sem nenhuma das três marcas foi escrito por alguém no Bitrix24: entra no histórico do caso (`origem: 'bitrix'`, `paraParceira: false`), nunca na conversa com a parceira.
- `dominio/contrato.js`: o modelo é o .docx mais novo de "Modelos de peça/Contratos"; o contrato sai com os dados do caso e fica nas "Peças do escritório". O que o Bitrix24 não guarda (RG, endereço…) é digitado na hora e só vai para o documento.
- `lib/copia.js`, rotina `perfis.copia`: uma cópia por dia, conferida, ficam 7. Baixar é só da diretoria. Fica no mesmo servidor.

## Ajuda (passo a passo)

- CRM: `public/telas/ajuda.js`, só no navegador (sem módulo no servidor). `TOPICOS` tem um tópico por item do menu, mais os de "Comece por aqui". O tópico aparece se a pessoa abre a tela dele (`DX.podeAbrir`); o guia com `quem` só para aqueles perfis (D, T, A, F, V, C).
- Portal: `const AJUDA` em `portal/public/index.html` (`#ajuda`); a terceira posição marca o que é só do administrador da empresa.
- `[[Texto]]` é o nome exato de botão, aba, campo ou menu. `testes/ajuda.test.js` e `portal.test.js` falham se o nome sumir da tela ou se um item do menu ficar sem passo a passo: ao mudar uma tela, corrija o guia dela.

## Recesso forense (20/12 a 20/01)

`R.somaProcessuais` e `R.processuaisEntre` (`lib/regras.js`) contam dias úteis sem o recesso, os dois extremos inclusive (CPC, art. 220; CLT, art. 775-A). Valem só para a data fatal do processo: prazo de defesa pelo AR (CRM e Portal), fatal sugerido na publicação e calculadora em dias úteis. Datas internas, agenda e limites do escritório continuam em `R.somaUteis`. Intimação dentro do recesso: o primeiro dia contado é o primeiro útil depois de 20/01. Publicação de caso urgente (menos defesa, que já nasce urgente), ou com tutela, liminar ou alimentos no texto, fica com a data sem suspensão e nunca é distribuída sozinha. Suspensões de cada tribunal não estão cadastradas.
