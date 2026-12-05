# Registro de Visitas — DLC

App Vibe+ para o Bitrix24: fila automática de visitas comerciais por empresa + segmento + vendedor, registro de visita
(com ditado por voz), reprogramação com motivo, "não realizada" com tarefa, supervisor/gestão e dashboard.
Fonte da verdade: SPAs **1036 (Fila)** e **1032 (Registro de Visita)** e a Empresa. Node ≥ 20, sem dependências.
A documentação completa (instalação, campos do Bitrix, regras) está em `docs/Documentacao-Registro-de-Visitas.docx`.

## Estrutura
- `server.js` — rotas HTTP, identidade do usuário (gateway Vibe), rotinas (varredura 30 s, backup diário, avisos, aquecimento de cache).
- `lib/rules.js` — regras puras (intervalos, datas úteis com feriados móveis/extras, primeira visita, reprogramação).
- `lib/service.js` — fluxos: sincronização, registro/edição, não realizada, exclusão, listas, dashboard, pendências, avisos.
- `lib/fields.js` / `lib/preparar.js` — descoberta dos campos pelos rótulos e criação de etapas/campos no Bitrix.
- `lib/store.js` — estado em `state.json` (gravação agrupada, backup diário em `backup/`, 14 dias).
- `lib/diag.js` — diagnósticos de leitura ligados por variável `DIAG_*` (fora do servidor principal).
- `public/index.html` — toda a interface (responsiva).
- `test/` — testes com um Bitrix simulado (`npm test`). CI em `.github/workflows/ci.yml`.

## Deploy
`./deploy.sh` com `VIBE_APP_KEY`, `SERVER_ID` e `BITRIX_WEBHOOK` no ambiente (nada disso entra no repositório).
`DEPLOY_KEY` é opcional (chave que gerencia o servidor, se for diferente da chave do app). Primeira vez: `PREPARAR=1`.

## Operação
- Identidade: o gateway da Vibe envia `X-Vibe-Authorization`; o app confere em `/v1/me` (cache de 5 min). Com sessão inválida a
  requisição é recusada — o `?uid=` da URL só vale em acesso direto, sem sessão.
- Aviso diário (opcional, Configurações): vendedor e supervisor recebem pelo Bitrix24; exige a permissão `im` no webhook.
- Pendências de cadastro (empresas sem classe/responsável): Configurações > Pendências de cadastro.
- Lentidão: requisições acima de 1,5 s vão para o log com o nome da rota.
