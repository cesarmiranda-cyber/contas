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
6. **Segurança.** POST só com `Content-Type: application/json` e cabeçalho `X-DX: 1` (o núcleo confere). GET nunca altera nada. HTML só pelo molde `DX.H` (escapa sozinho). Nenhum link do Drive, endereço do webhook ou segredo vai para o navegador: arquivo sai sempre por rota do servidor que confere o dono. Erro 500 nunca devolve detalhe interno.
7. **Histórico não se apaga.** `auditoria` e `eventos` só aceitam inclusão (gatilhos no banco).
8. **Cada agente só escreve nos arquivos que são seus** (seção 9). Precisa de algo do núcleo? Não edite o núcleo: resolva no seu módulo e relate o pedido no retorno.

## 1. Arquivos

```
dexsata/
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
    demo.js                dados de exemplo do PDF (personas, parceiras, casos, prazos…), com datas relativas a hoje
    demo/<m>.js            (opcional) dados de exemplo a mais de um módulo: `module.exports = async (s) => {…}` (seção 10)
    modulos/<m>.js         rotas de cada módulo — carregados sozinhos, em ordem alfabética
    public/index.html      casca; o servidor injeta as <script> de public/telas/*.js
    public/base.css        identidade visual e componentes
    public/base.js         objeto global DX (seção 7)
    public/telas/<m>.js    telas de cada módulo
    testes/apoio.js        montagem de app de teste (Bitrix de mentira + banco em memória)
    testes/navegador.js    ajudante dos roteiros de navegador (Playwright) e ferramenta de imagem de tela (substitui o ver.js previsto antes)
    testes/real.js         conferência manual contra o Bitrix24 de verdade (registros temporários, apagados no fim)
    testes/<m>.test.js     testes de cada módulo (node --test)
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
```

### O `ctx` que o manipulador recebe
```
ctx.u          { id:'905', nome, admin, perfil, perfilReal, demo:bool, como:bool }
ctx.q          URLSearchParams da consulta
ctx.corpo      objeto JSON do POST ({} no GET)
ctx.bx         cliente do Bitrix24 (real, ou o de exemplo quando ctx.u.demo)
ctx.db         banco do app (real, ou o de exemplo quando ctx.u.demo)
ctx.nivel(m)   '' | 'ver' | 'editar' | 'proprios' | 'total'   ·   ctx.proprios(m) → boolean
ctx.exige(m, acao)   lança Erro 403
ctx.auditar(acao, alvo, detalhe)       ctx.agora() ISO   ·   ctx.hoje() 'AAAA-MM-DD' de Brasília   ·   ctx.ip
```
Retorno: objeto → JSON 200. Arquivo: `return { arquivo: { nome, tipo, bytes } }` (o núcleo manda como anexo). Erro: `throw new Erro(status, 'mensagem para a pessoa')`.
- Manipulador que termina sem devolver nada (`undefined`) responde `{}`: fez o que tinha de fazer, e a casca trata `null` como resposta inesperada. `null` devolvido às claras sai como `null`.
- `arquivo` só é anexo quando `bytes` é Buffer (ou Uint8Array); `{ arquivo: { id, nome, tamanho } }` sem bytes é resposta JSON comum.
- O `Content-Type` do anexo sai de uma lista fechada (`TIPOS_ANEXO` em `crm/server.js`), pelo `tipo` pedido quando ele está na lista, senão pela extensão do nome: `pdf`, `docx`, `xlsx`, `doc`, `xls`, `csv`, `txt`, `png`, `jpg`/`jpeg`, `zip` e `ics` (`text/calendar; charset=utf-8`: o celular e o Outlook abrem a agenda direto no calendário). Fora da lista vai como `application/octet-stream` — nada de HTML ou SVG servido pelo endereço do CRM.

### Identidade
Vem do Gateway do Vibe (não dá para forjar): `x-vibe-user-id` (número do usuário no Bitrix24), `x-vibe-user-name-encoded`, `x-vibe-user-role` (`ADMIN`/`MEMBER`). Perfil na tabela `colaboradores`; administrador do Bitrix24 sem perfil no CRM (sem linha, ou com um perfil que o CRM não conhece) entra como `diretor` — sempre, não só enquanto a diretoria não cadastra os perfis (regra em aberto com o escritório; ver seção 11). Linha com perfil de fora do escritório (`parceira`, ou qualquer perfil de `R.PERFIS` que não está em `R.INTERNOS`) → 403 "sem perfil", **mesmo para administrador**: a linha diz que a pessoa é de fora. Sem perfil, bloqueado (`ativo = 0`) ou id que não é só dígitos (o Gateway manda `net_…`, `share:…`, `vibe:…` para visitante sem usuário no Bitrix24) → 403.
Só para quem é `diretor` de verdade (ou administrador):
- `X-DX-Como: <perfil>` — ver o CRM com as permissões de outro perfil (`ctx.u.como = true`).
- `X-DX-Demo: 1` — modo de exemplo: `ctx.bx`/`ctx.db` passam a ser os de exemplo e `ctx.u.demo = true`.
- `X-DX-Persona: <id>` (só no modo de exemplo) — assume a persona do PDF (id, nome e perfil dela).
O banco e o Bitrix de exemplo são refeitos quando o dia muda (datas do exemplo são relativas a hoje).

### Estáticos e cabeçalhos
`GET /` → `index.html` com `<!--TELAS-->` trocado pelas `<script src="/telas/x.js">` de todos os arquivos de `public/telas`; `GET /index.html` entrega a mesma casca (a v0.1.0 abria nos dois endereços, e quem guardou o antigo continua entrando). Servidos também `/base.css`, `/base.js`, `/telas/*.js`, `/icone.svg`. Tudo com `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` e
`Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob:; frame-ancestors https://dexsata.bitrix24.com.br https://vibecode.bitrix24.com`
(o CRM abre dentro do Bitrix24, em moldura). Sem `script` embutido no HTML. A moldura é por **endereço exato, nunca curinga**: o portal da DEXSATA e o invólucro do Vibe (`vibecode.bitrix24.com`, que embrulha o app numa moldura própria quando a altura automática está ligada). Com `*.bitrix24.com.br` o portal de qualquer outra empresa e, com `*.bitrix24.com`, qualquer app do Vibe (`app-….vibecode.bitrix24.com`) poderia emoldurar o CRM e roubar cliques de quem está logado. Portal novo ou endereço novo do Vibe entram aqui, um a um.

### Prazo, desistência e a fila do Bitrix24 por pedido
- Cada pedido de API (e cada rotina, e cada consulta de `/api/eu`) roda dentro de `Bitrix.noPedido(sinal, fn)` (seção 3): as chamadas ao Bitrix24 que ele fizer dividem uma **raia** — no máximo `simultaneos` (2) dele na fila do cliente de cada vez. Uma tela que dispara dezenas de chamadas não passa na frente de quem chega depois: a chamada do outro pedido entra logo atrás das 2 que estão no ar. A fila do cliente continua com no máximo 2 chamadas no ar.
- **GET** tem prazo, contado do começo da função do módulo: 25 s quando o pedido espera JSON (`Accept: application/json`, que a casca manda) e 110 s no resto (download: a casca pede com `Accept: */*`). Prazo passado → **503 "O Bitrix24 está demorando. Tente de novo em instantes."** (uma linha no registro, com método e caminho), antes de a casca desistir (30 s e 120 s). Quem foi embora (conexão fechada antes da resposta: aba fechada, tela trocada, a casca desistiu) não recebe nada e não vai para o registro. Nos dois casos o que o pedido ainda esperava na fila do Bitrix24 sai dela, a chamada no ar é cancelada e nenhuma nova tentativa é feita; a função do módulo recebe a recusa no `await` em que estava (erro com `status` 499 quando quem pediu foi embora, 503 quando o prazo passou). Módulo que pega erro do Bitrix24 para mostrar um aviso na tela em vez de falhar (o acervo em `pastas` e em `prazo`) repassa o 499 sem escrever no console.
- **POST** não tem prazo e nunca é cortado (gravação pela metade é pior que gravação lenta): vai até o fim mesmo se quem pediu foi embora.
- O que é de todos não é cancelado por quem desiste: as consultas de `/api/eu` (conexão e `vazio`) e as cargas guardadas do cliente (`dic`, usuários) rodam como pedido à parte.
- No modo de exemplo, a instância de exemplo só é solta quando a função do módulo termina de vez (depois do prazo ela ainda pode estar no meio).
- Só para os testes: `criarApp({ prazoMs: { json, arquivo } })` troca os prazos.

### Rotas do próprio núcleo
- `GET /api/eu` → `{ versao, id, nome, admin, perfil, perfilNome, perfilReal, niveis: { indicacoes:'total', … }, gestao, podeDemo, demo, como, persona, personas (no modo de exemplo: [{id, nome, perfil, perfilNome}]), perfis: [{id,nome}], inicio: '#executiva', vazio: bool, conexoes: { bitrix: bool, whatsapp:false, asaas:false, diarios:false, agenda:false, ia:false } }`
  - `inicio` por perfil: diretor `#executiva`, coord_tecnico `#publicacoes`, coord_adm `#anuencias`, financeiro `#faturas`, advogado `#prazos`, comercial `#followup`.
  - `vazio`: no modo real, não há nenhum negócio nos funis Indicações e Trabalhista (conta guardada por 5 min; falha do Bitrix24 → false). A casca usa para oferecer os dados de exemplo à diretoria.
- `GET /api/selos` → números dos selos do menu registrados com `app.selo`: `{ prazos: 12, publicacoes: 9, followup: 3 }`.
- `POST /api/demo/restaurar` (gestão, só no modo de exemplo) → refaz os dados de exemplo.

## 3. Cliente do Bitrix24 (`crm/bitrix.js`) — interface de `ctx.bx`

```js
const bx = Bitrix.criar(webhook, buscar = fetch, opcoes = {});
    // webhook: 'https://<portal>/rest/<usuário>/<chave>/'. Vazio ou fora desse formato: o cliente nasce desligado (um aviso no console, sem repetir o endereço)
    // opcoes, com os padrões: { tempoLimite: 20000 /*ms por pedido REST*/, tempoArquivo: 60000 /*ms do envio e do download de arquivo*/,
    //   simultaneos: 2 /*pedidos ao mesmo tempo por cliente, e no máximo isso de cada pedido em curso na fila (raia); o resto espera*/, esperas: [600, 1500, 4000] /*ms entre as novas tentativas*/,
    //   maxDownload: 50 MB /*bx.baixar acima disso → Erro 413*/, agora: Date.now /*relógio do que fica guardado: dic 10 min, usuários 5 min*/ }
    // Nova tentativa só sem risco de gravar em dobro: limite de requisições (QUERY_LIMIT_EXCEEDED), HTTP 503 e queda de rede — em método que cria
    // registro (…add, addsubfolder, uploadfile), queda de rede só se o pedido nem saiu. Tempo esgotado não se repete.
bx.conectado                              // true quando há webhook válido. Desligado, toda função (menos dx e limparCache) → Erro 503 "Bitrix24 não conectado."
Bitrix.noPedido(sinal, fn) → promessa de fn()   // do módulo bitrix.js (não do cliente): roda fn como um pedido. As chamadas que fn fizer, em qualquer
    // cliente, dividem uma raia (no máximo `simultaneos` dela na fila do cliente de cada vez) e, quando `sinal` (AbortSignal, ou null = não desiste)
    // dispara, o que ainda esperava vaga sai da fila, a chamada no ar é cancelada, não há nova tentativa e tudo recusa com sinal.reason (sem nada no
    // registro). O servidor já roda todo pedido e toda rotina assim (seção 2); módulo não chama. As cargas guardadas (dic, usuários) rodam à parte.
await bx.chamar(metodo, params)           // devolve d.result; falha → Erro 502 "O Bitrix24 não respondeu…" (detalhe só no log)
await bx.todos(metodo, params, max=3000, quieto=false)  // todas as páginas (start/next). Passou de max: corta e anota no log ("a lista passou de N itens
                                          // e foi cortada") — menos com quieto: true, quando o corte é o que se quer (a sonda que só pergunta "existe algum?")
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
                                          // select: só os campos brutos pedidos (mais ID, CATEGORY_ID e STAGE_ID), para consulta barata
                                          // ("existe algum?"); o resultado parcial não passa pelos mapeadores do domínio. quieto: o corte em max não vai para o log
await bx.negocio(id, funil)                         // bruto; 404 se não existe ou é de outro funil
await bx.criarNegocio(funil, etapaNome, campos) → id
await bx.mudarNegocio(id, campos)                   await bx.moverNegocio(id, funil, etapaNome, campos={})
await bx.apagarNegocio(id)
// pessoas
await bx.usuarios() → [{ id:'11', nome, cargo, ativo }]   (5 min)        await bx.nomeUsuario(id) → string
await bx.contatos(ids) → Map(id → { id, nome, cpf(dígitos), telefone, email, lgpdEm })
await bx.contatoPorDoc(doc) → contato | null        // CPF (11 dígitos) ou CNPJ (14), com ou sem pontuação; outro tamanho → null sem pedido
await bx.criarContato({ nome, cpf, telefone, email, lgpdEm }) → id   // lgpdEm: consentimento, com o acerto de fuso de bx.campos
await bx.mudarContato(id, { telefone, email, lgpdEm })   // grava só o que vier; telefone e e-mail entram como mais um; lgpdEm '' ou null apaga; 404 se não existe
await bx.empresas(filtro={}, { ordem, max = 3000 }) → [{ id, nome, tipo, codigo, cnpj, pacote, diaVenc, finEmail, finWhats, sitPortal, termosEm, termosVenc }]   // ordem padrão { TITLE: 'ASC' }
await bx.empresa(id) → idem | null                  await bx.criarEmpresa({ nome, cnpj, tipo }) → id       await bx.mudarEmpresa(id, campos)
// linha do tempo do negócio
await bx.comentarios(negocioId) → [{ id, quando, autorId, texto }]       await bx.comentar(negocioId, texto) → id
// Drive
await bx.filhos(pastaId) → [{ id, nome, tipo:'pasta'|'arquivo', tamanho, em, paiId }]
await bx.subpasta(paiId, nome) → id (acha ou cria)   await bx.enviar(pastaId, nome, base64) → { id, nome, tamanho, em }
await bx.baixar(arquivoId) → { nome, bytes }         await bx.dentroDe(id, raizId, tipo='arquivo') → boolean (sobe pelos pais)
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
| `precificar` | Aguardando precificação | Orçamento para aprovar | diretor, coord_tecnico | ORCVALOR (`dados.valor` > 0), ORCSIT=Enviado, ORCEM; comentário para a parceira |
| `distribuir` | Aguardando distribuição | Com o advogado · conferência | diretor, coord_tecnico | ADVOGADO=`dados.advogadoId`, ASSIGNED_BY_ID, DISTEM |
| `aceitar-pasta` | Com o advogado · conferência | Aprovada · em elaboração | advogado do caso, coord_tecnico, diretor | ACEITEEM, LIMPROT = hoje + `dias_protocolo` úteis; cria prazo "Petição inicial" (defesa: "Contestação", fatal = PRZDEFESA) |
| `devolver-pasta` | Com o advogado · conferência | Devolvida · complementar documentos | idem | `dados.orientacao` (≥ 10) como comentário para a parceira |
| `reprovar` | Com o advogado · conferência, Aguardando distribuição | Reprovada | idem | MOTENC=`dados.motivo` (≥ 10); comentário para a parceira |
| `protocolar` | Aprovada · em elaboração | defesa → Em defesa · processo ativo; senão → Protocolada · processo ativo | idem | PROTEM, PROCESSO (CNJ, 20 dígitos), TRIBUNAL, FASE=Distribuído, FASEEM, ULTMOVEM |
| `movimentar` | Protocolada · processo ativo, Em defesa · processo ativo | (mesma) | idem | FASE, FASEDET, FASEEM, ULTMOVEM, e opcionais TRIBUNAL, PARTECONT, VLCAUSA |
| `encerrar` | Protocolada · processo ativo, Em defesa · processo ativo | Encerrada com êxito \| Encerrada sem êxito (`dados.exito`) | idem | RESULTADO, MOTENC |
| `redistribuir` | Com o advogado · conferência, Aprovada · em elaboração, Protocolada · processo ativo, Em defesa · processo ativo | (mesma) | diretor, coord_tecnico | ADVOGADO, ASSIGNED_BY_ID, DISTEM; prazos abertos do caso passam ao novo advogado |

Funil Trabalhista:
| ação | de | para | quem | grava |
|---|---|---|---|---|
| `qualificar` | Novo lead | Em qualificação | comercial, coord_tecnico, diretor | COMERCIAL (se vazio) |
| `enviar-contrato` | Em qualificação | Contrato enviado | idem | CONTENVEM |
| `contrato-assinado` | Contrato enviado | Assinado · reunião | idem | CONTASSEM, REUNIAOEM (`dados.reuniaoEm`, opcional) |
| `pedir-documentos` | Assinado · reunião | Documentos pendentes | idem | — |
| `enviar-pasta` | Documentos pendentes, Assinado · reunião | Pasta com a advogada | idem | ADVOGADO=`dados.advogadoId`, DISTEM; exige checklist trabalhista sem pendência |
| `devolver-comercial` | Pasta com a advogada | Documentos pendentes | advogado do caso, coord_tecnico, diretor | `dados.motivo` (≥ 10) no histórico |
| `conferir-iniciar` | Pasta com a advogada (sem ACEITEEM) | (mesma) | idem | ACEITEEM, LIMPROT (= hoje + `dias_protocolo_trab` úteis, ou `dados.limite` se o parâmetro não foi definido); cria prazo "Petição inicial" |
| `protocolar` | Pasta com a advogada | Protocolada · processo ativo | idem | PROTEM, PROCESSO, TRIBUNAL, FASEDET="Distribuído", FASEEM, ULTMOVEM |
| `movimentar` | Protocolada · processo ativo | (mesma) | idem | FASEDET (um de FASES_TRAB), FASEEM, ULTMOVEM |
| `desqualificar` | Novo lead, Em qualificação, Contrato enviado, Assinado · reunião, Documentos pendentes | Desqualificado | comercial, advogado, coord_tecnico, diretor | MOTDESQ |
| `reabrir-lead` | Desqualificado | Em qualificação | advogado, coord_tecnico, diretor | limpa MOTDESQ |
| `encerrar` | Protocolada · processo ativo | Encerrada com êxito ou acordo \| Encerrada sem êxito | advogado do caso, coord_tecnico, diretor | RESULTADO, MOTENC |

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
await D.casos(ctx, { funil, filtro, modulo, max, checklist }) → lista mapeada, respeitando `proprios` do módulo
    // checklist: true → cada caso leva também `checklist` (o de D.checklist(c, d)), sem leitura a mais
await D.casoPorId(ctx, id, { modulo }) → { d, caso }     // 404 também quando é `proprios` e não é dele
await D.transicao(ctx, id, acao, dados) → { etapa }

// prazos: valem os do banco do app; cada prazo tem uma tarefa-espelho no Bitrix24 (se a criação da tarefa falhar, o prazo vale do mesmo jeito)
await D.prazos.criar(ctx, { casoId, tipo, prioridade, advogadoId, inicio, dataInterna, dataFatal, publicacaoId, auto }) → id
D.prazos.listar(ctx, { advogadoId, status, de, ate, casoId }) → linhas        D.prazos.obter(ctx, id) → linha (404 se não existe, se é `proprios` e não é dele
    // e também se é de um funil cujo módulo o perfil não tem). Os dois só alcançam os funis do perfil (`indicacoes` dá Indicações, `leads` dá Trabalhista;
    // prazo sem funil gravado vale como Indicações): o "ver" de prazos do comercial é só o do funil trabalhista. Quem tem os dois módulos vê como sempre
await D.prazos.ciencia(ctx, id)        await D.prazos.reagendar(ctx, id, { data, motivo })   // nunca além do prazo fatal
await D.prazos.cumprir(ctx, id, { arquivo:{nome, base64} } | { semProtocolo:'justificativa ≥ 10' })
await D.prazos.transferir(ctx, id, advogadoId)     await D.prazos.cancelar(ctx, id, motivo)     // só diretor e coord_tecnico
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
await D.arquivos.baixar(ctx, d, arquivoId) → { nome, bytes }     // 404 se o arquivo não está debaixo da pasta do caso
D.acervo.CLASSES           // ['Jurisprudências', 'Modelos de peça'] (congelada): as classes que D.acervo.* aceitam; outra → 404
await D.acervo.listar(ctx, 'Jurisprudências'|'Modelos de peça') → [{ id, nome, categoria /*subpasta, '' na raiz*/, tamanho, em }]
await D.acervo.baixar(ctx, classe, id) → { nome, bytes }      await D.acervo.enviar(ctx, classe, categoria, nome, base64)      await D.acervo.apagar(ctx, classe, id)

// parâmetros do escritório (tabela config). Sem valor definido → null
D.param(ctx, chave)     D.definirParam(ctx, chave, valor)     D.PARAMS  // { chave: { rotulo, tipo:'inteiro'|'percentual'|'sim_nao', padrao } }
D.paramDefinido(ctx, chave) → true quando há valor gravado que vale (o que D.param devolve é ele); false quando D.param cai no padrão. Chave desconhecida = Error
```
Parâmetros: `dias_protocolo` (padrão 5), `dias_protocolo_trab`, `dias_andamento`, `parado_dias` (60), `anuencia_aviso_h` (72), `fatura_aviso_dias` (3), `multa_pct`, `juros_dia_pct`, `aliquota_pct`, `honorarios_pct` (30), `rem_advogada_pct` (20), `rem_comercial_pct` (10), `repasse_dias` (5), e as automações `auto_distribuir`, `auto_andamento` (só o prazo "Dar andamento" dos processos parados: rotina `publicacoes.andamento`, de hora em hora, que só age com `dias_andamento` e `parado_dias` definidos), `auto_faturas_etapa` e `auto_followups` (a agenda dos follow-ups do funil trabalhista).
`D.param` devolve o valor gravado, ou o padrão, ou `null` quando não há nenhum dos dois. **Toda automação nasce desligada** (`não`): o que grava sozinho no Bitrix24 só roda depois que a diretoria liga em Parâmetros. No modo de exemplo elas vêm ligadas, como no documento.

### Operações compartilhadas (`crm/dominio/operacoes.js`) — o que mais de uma tela faz

Tela nenhuma reimplementa estas operações nem grava direto nessas tabelas e funis: chama `D.<grupo>.<operação>` na rota do próprio módulo.
Toda operação confere perfil e dono, valida a entrada, registra no histórico do caso (quando há caso) e audita. Recusada, não grava nada.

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
    // (d = o negócio bruto que o módulo leu com await D.casoPorId, nunca dado do navegador) vale se d é este caso e quem pede é o dono dele no Bitrix24
D.followups.listar(ctx, { status, responsavelId, de, ate, casoId }) → linhas + situacao ('atrasado' | 'hoje' | 'futuro' | 'feito' | 'cancelado')
D.followups.concluir(ctx, id, { nota })      D.followups.adiar(ctx, id, { quando, motivo })      D.followups.cancelar(ctx, id, { motivo })

// Faturas (funil 29) e despesas (funil 31). O valor fica em OPPORTUNITY (é onde o Portal lê).
await D.faturas.criar(ctx, { empresaId, casoId, tipo /* 'Pacote mensal' | 'Orçamento' | 'Parcela de acordo' | '' (outras receitas) */, titulo, valor, vence, competencia /* AAAA-MM */, parcela, honorarios }) → id
await D.faturas.receber(ctx, id, { pagoEm, valorPago })      // → 'Paga'; parcela de acordo com repasse ao cliente → 'Recebida · aguardando repasse'
await D.faturas.repassar(ctx, id, { repasseEm, valor, comprovante: { nome, base64 } }) → 'Paga'
await D.faturas.cancelar(ctx, id, { motivo })
D.faturas.situacao(fatura, hoje, avisoDias) → 'a_vencer' | 'vence_em_breve' | 'vencida' | 'aguardando_repasse' | 'paga' | 'cancelada'   // pela data e pela etapa
D.faturas.encargos(ctx, fatura, hoje) → { dias, multa, juros, jurosDia, total } | null       // null enquanto multa e juros não forem definidos em Parâmetros;
    // dias de atraso (0 se não venceu); total = valor + multa + juros; sem `hoje` (ou com algo que não é data), vale o dia do relógio
await D.faturas.sincronizarEtapas(ctx) → quantas mudaram     // põe cada fatura aberta na etapa que a data pede; idempotente (é o que a automação chama)
await D.despesas.criar(ctx, { titulo, valor, vence, categoria, favorecido, recorrencia, competencia, origem }) → id
await D.despesas.pagar(ctx, id, { pagoEm, valorPago, comprovante })      await D.despesas.agendar(ctx, id, { para })      await D.despesas.cancelar(ctx, id, { motivo })
await D.despesas.sincronizarEtapas(ctx) → quantas mudaram    // como a das faturas: entre 'A pagar' e 'Atrasada' pelo vencimento ('Agendada' fica como está);
    // exige 'dre' total; cada registro é relido na vez dele (o que alguém pagou nesse meio-tempo não volta); audita despesas.sincronizarEtapas quando muda algo
    // quem: faturas → módulo 'faturas' total (diretor, financeiro); despesas → módulo 'dre' total

// Conversas das IAs (tabelas ia_conversas e ia_mensagens): ponto de encaixe do WhatsApp. Sem a integração, no modo real não existe conversa nenhuma.
D.ia.listar(ctx, { ia, estado, casoId }, { caso: d }) → [{ …, ultima }]        D.ia.conversa(ctx, id, { caso: d }) → { …, mensagens }
D.ia.assumir(ctx, id, { caso: d }) → 'humano'        D.ia.devolver(ctx, id, { caso: d }) → 'ativa'        D.ia.responder(ctx, id, texto, { caso: d })   // só quem assumiu
    // quem: diretor, coord_adm, coord_tecnico; advogado e comercial nas conversas dos casos deles: assumida por ele, caso com prazo dele ou, na IA Fernanda,
    // com follow-up dele. A opção { caso: d } (como em followups.criar; síncrona, sem ela nada muda) põe também as conversas do caso conferido, se ele é o dono
    // (advogado pelo UF_CRM_DX_ADVOGADO, comercial pelo UF_CRM_DX_COMERCIAL). Negócio de outro caso, de outro dono ou de outro funil: vale a regra de sempre.

// Comprovantes do financeiro (Drive em DEXSATA/Financeiro/Comprovantes + tabela anexos)
await D.anexos.baixar(ctx, 'comprovante_repasse' | 'comprovante_despesa', negocioId, { modulo }) → { nome, bytes }   // sem a opção: faturas:ver / dre:ver
    // comprovante_repasse (de faturas.repassar) exige faturas:ver; comprovante_despesa (de despesas.pagar) exige dre:ver. Sai o anexo mais novo desse tipo e
    // negócio, e só se o arquivo ainda está debaixo de DEXSATA/Financeiro/Comprovantes; sem anexo, ou fora da pasta → 404. Tipo fora dos dois → 400
    // { modulo: 'acordos' } com comprovante_repasse: acordos:ver no lugar de faturas:ver, e a fatura tem de ser parcela de acordo (FATTIPO) de um caso que
    // D.casoPorId(ctx, caso, { modulo: 'acordos' }) mostra a quem pede (com `proprios`, só o dono); fora disso 404. Outro módulo = Error

// Avisos de prioridade (tabela avisos): síncronos, cabem no ctx.db.tx de quem chama. Quem pode avisar e ver é decidido pela rota do módulo.
D.avisos.criar(ctx, { alvo: 'equipe' | idDoColaborador, texto }) → id    // colaborador ativo; texto 1 a 500 (D.texto); autor = a sessão; auditoria avisos.criar (alvo aviso:<id>)
D.avisos.listar(ctx, { alvo, max }) → [linha + alvo_nome]   // ativos, do mais novo ao mais antigo: com alvo, os da equipe e os dele (alvo = String(ctx.u.id)); sem alvo, todos
D.avisos.encerrar(ctx, id) → 'encerrado'    // 404 "Aviso não encontrado." · 409 "Este aviso já foi encerrado." · auditoria avisos.encerrar
```

## 6. Banco do app (`crm/banco.js`) — esquema completo

`ctx.db` oferece `all(sql, ...a)`, `get(sql, ...a)`, `run(sql, ...a)`, `ins(tabela, obj) → id`, `upd(tabela, id, obj)`, `tx(fn)`.
Todas as tabelas já existem; módulo não cria tabela. Datas `AAAA-MM-DD`; instantes em ISO.

```sql
colaboradores(bitrix_id TEXT PK, nome, perfil, ativo INT, criado_em, criado_por, alterado_em)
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
```
`ia_conversas`/`ia_mensagens` são o ponto de encaixe do WhatsApp: no modo real ficam vazias até a integração existir.

Permissões do arquivo: os dados são de clientes (CPF, contratos, valores), então só o usuário do app lê e grava. Pasta que o `Banco.abrir` cria nasce `700`; pasta que já existia fica como está (pode ser de outros, como `/tmp`). O arquivo do banco nasce `600` antes de o SQLite abrir (o `-wal` e o `-shm` nascem com as permissões dele) e, se já existia aberto para todos (o da v0.1.0), é fechado para `600` na abertura, com o `-wal` e o `-shm`. Sem permissão para mudar (arquivo de outro dono), o banco abre do mesmo jeito e fica uma linha no console.

Chaves estrangeiras: o banco abre com `PRAGMA foreign_keys = ON` (e também `busy_timeout = 5000` e `recursive_triggers = ON`; em arquivo, `journal_mode = WAL`). Por isso o pai entra antes do filho: mensagem sem consulta (`consulta_msgs.consulta_id`) ou sem conversa (`ia_mensagens.conversa_id`) dá erro `FOREIGN KEY` (e sem o id, `NOT NULL`), e consulta ou conversa que já tem mensagem não se apaga. Grave a consulta (ou a conversa) e a primeira mensagem no mesmo `ctx.db.tx`, a mensagem depois.

`providencias`: a agenda diária de providências da coordenação administrativa (módulo `anuencias`, tela `#anuencias`) **não fica gravada** — é recalculada dos dados (Bitrix24 e banco) a cada abertura, e cada item tem uma chave estável `'<tipo>:<id>:<dia>'`: tipo `anuencia`, `documentos`, `diligencia`, `followup`, `parcela`, `fatura`, `chamado`, `repasse` ou `termos`; id do registro (o negócio, o follow-up ou a empresa parceira; no `repasse`, que junta os clientes de um dia, o próprio dia em `AAAAMMDD`); dia = o vencimento do item (`AAAA-MM-DD`). Só a marca de feito é gravada: uma linha por item marcado (quem, quando e a nota); reabrir o item apaga a linha. A chave só é aceita se o item está na agenda de agora (crm/modulos/anuencias.js: cabeçalho e a expressão `CHAVE`).

## 7. Navegador (`public/base.js`) — objeto global `DX`

```js
DX.eu                                   // resposta de /api/eu
await DX.api(caminho, corpo?)           // GET, ou POST quando há corpo; já manda X-DX e os cabeçalhos de exemplo/persona; erro → throw Error(mensagem)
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
                                       // notas: linha extra sob cada rótulo; cada posição é texto ou { texto, tom } (tom da base: a nota sai pintada, ex.:
                                       // notas: resultados.map((v) => ({ texto: DX.fmt.dinheiro(v), tom: v < 0 ? 'vermelho' : 'verde' })))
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
- `index.html` carrega `/base.js` sem `defer`, depois `<!--TELAS-->` (o servidor troca pelas telas) e a casca só parte no `DOMContentLoaded`, quando todas as telas já se registraram.

### Menu (o do PDF, mais o item "Jurisprudências e modelos") e quem vê cada item
O menu é o das páginas 11 a 25 do PDF com um item a mais: "Jurisprudências e modelos" (`#acervo`), em OPERAÇÃO, que o PDF só mostra por dentro do prazo aberto (página 12). A ordem e os nomes são os de `MENU` em `crm/public/base.js`.

| grupo | item | rota | quem vê |
|---|---|---|---|
| OPERAÇÃO | Meus prazos (selo) | `#prazos` | quem tem o módulo `prazos`, cada um nos funis do perfil (o comercial vê só os prazos do trabalhista: o domínio fecha os de Indicações) |
| | Pastas dos clientes | `#pastas` | `indicacoes` (o comercial tem `prazos` mas não as pastas de Indicações: as rotas exigem `indicacoes`) |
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

## 9. Módulos, telas e donos dos arquivos

Cada módulo é dono de `crm/modulos/<m>.js`, `crm/public/telas/<m>.js`, `crm/testes/<m>.test.js` (e só deles).

| módulo (arquivos) | página do PDF | telas |
|---|---|---|
| `prazos` | 11 | `#prazos` Meus prazos |
| `prazo` e `acervo` | 12 | `#prazo/<id>/<aba>` prazo aberto; `#acervo/<classe>` (jurisprudencias, modelos) |
| `pastas` | 13 | `#pastas` lista; `#pasta/<casoId>/<seção>` pasta do cliente (funil Indicações), conferência e distribuição |
| `publicacoes` | 14 | `#publicacoes` |
| `anuencias` | 15 | `#anuencias` |
| `cadastro` | 16 | `#cadastro` |
| `ia` | 24 (e a conversa das páginas 13 e 19) | `#ia` IA Caroline · WhatsApp; `#simulacao` Simulação de conversa |
| `funil` | 17 e 18 | `#funil` Funil trabalhista; `#followup` Agenda de follow-up |
| `trabalhista` | 19 | `#trabalhista` lista; `#trabalhista/<casoId>/<seção>` pasta trabalhista |
| `acordos` | 20 | `#acordos` |
| `executiva` | 21 | `#executiva` |
| `dre` | 22 | `#dre` |
| `faturas` | 23 | `#faturas` |
| `perfis` | 25 | `#perfis/<aba>`: permissoes, colaboradores, termos, parametros, auditoria, estrutura, consultas (CNPJ e CEP), conexoes |

Uma tela só chama a API do próprio módulo (`/api/<módulo>/…`). Para ir a outra tela, usa o endereço dela (tabela acima), nunca a API dela.
Cada módulo tem também `crm/testes/<m>.navegador.js`: roteiro no navegador que abre a tela no modo de exemplo e exercita cada botão.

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
f.chamadas                                 // [{ metodo, params }] de tudo que foi pedido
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
//         em(d, 'HH:MM') /*algo que já aconteceu: dia passado → as(); hoje → jaHoje()*/, ha(minutos) /*agora menos n minutos*/ }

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
- `D.casos(ctx, { funil, filtro, modulo, max })`: filtro com LOGIC, grupo aninhado ou chave fora do padrão é erro de programação (500). `D.casoPorId(ctx, id, { modulo, funil })` devolve 404 para o que não é do usuário.
- `D.arquivos.enviar` já registra "Documento anexado" no histórico e audita. `D.arquivos.*` não conferem permissão: recebem o negócio já conferido por quem chama.
- `D.historico.doCaso` devolve, além dos seis campos, `prazoId` e `paraParceira`. `D.tempo.indice` exige `desempenho: ver` (advogado recebe 403) e traz também `real`, `reagendadosPct` e `minIndireto`.
- Evento gravado junto com uma data do negócio: use o tipo do marco, para o histórico mostrar o fato uma vez só — MSG1EM, ANUEM, CONTENVEM, CONTASSEM = `cliente`; ENVEM, ORCEM = `parceira`; DISTEM = `coordenador` (Indicações) ou `documento` (Trabalhista); ACEITEEM = `documento`; PROTEM, FASEEM = `processo`; CAPTEM = `sistema`.
- Caso sem empresa parceira (cadastro manual): `anuencia-nao` e `reprovar` não geram mensagem; `devolver-pasta` e `precificar` devolvem um aviso, porque dessas etapas só a parceira tira o caso, pelo Portal.
- Dados de exemplo: o elenco e os casos-vitrine estão no bloco de comentário do topo de `crm/demo.js` (leia só esse bloco: o arquivo passa de 160 KB) e `Demo.VITRINE` traz os ids. O núcleo (`crm/demo.js`) cria cerca de 390 negócios nos 7 funis (toda etapa com 2 ou mais), uns 130 clientes, 6 parceiras, uns 120 prazos, uns 20 follow-ups, uns 100 negócios em Faturas e outros 100 em Despesas, e o acervo com 24 jurisprudências e 21 modelos; as extensões de `crm/demo` somam o que é de cada módulo (publicações, prazos, conversas das IAs, faturas…) — uns 410 negócios no total. Esses números mudam sempre que um módulo acrescenta exemplo: para os de hoje, conte com node — `Demo.criar({ extensoes: [] })` dá só o núcleo, `Demo.criar()` o total (`m.f.negocios.size`, `m.db.get('SELECT COUNT(*) AS n FROM prazos').n`…). No núcleo a tabela `providencias` nasce vazia; a extensão `crm/demo/anuencias.js` grava uma providência feita (o pedido de novo aceite à parceira com os termos de conformidade vencidos), para a agenda de `#anuencias` mostrar os dois estados. As extensões (`crm/demo/<m>.js`) juntas não podem levar a criação a mais de meio segundo.
- Módulo pronto e revisado, para servir de referência de estilo e de estrutura: `crm/modulos/ia.js`, `crm/public/telas/ia.js`, `crm/testes/ia.test.js`, `crm/testes/ia.navegador.js` e `crm/demo/ia.js`.

