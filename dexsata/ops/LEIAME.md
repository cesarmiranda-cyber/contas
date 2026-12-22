# Ferramentas de construção, validação e publicação do CRM DEXSATA

Estes arquivos são os roteiros usados pelo Claude Code para construir as telas, validar e publicar o CRM no Vibe.
Ficam aqui para não se perderem se o contêiner da sessão for reciclado. **Nenhuma chave está nesta pasta.**

| Arquivo | Para que serve |
|---|---|
| `wf-telas.js` | Fluxo de agentes que constrói (`modo: 'construir'`) ou revisa contra o PDF (`modo: 'revisar'`) cada tela. |
| `wf-integracao.js` | Tria os pedidos deixados pelos agentes e aplica na base comum e nos módulos. |
| `wf-seguranca.js` | Revisão de segurança da base comum (procura por dimensão, corrige só com teste que prova o defeito). |
| `wf-revisao-final.js` | Verificação adversarial da base, revisão de cada tela contra o PDF (chama `wf-telas.js`), contrato e conferência com relógio falso. |
| `wf-fechamento.js` | Fecha as pontas deixadas pelas revisões e confere com um agente que não escreveu as mudanças. |
| `extrair-revisoes.js` | Resume os diários dos fluxos de revisão em `seguranca-resumo.json` e `revisao-resumo.json`. |
| `relatos.js` | Junta os relatos dos agentes em `relatos/<módulo>.json` e `pedidos-agentes.json`. |
| `contar-tudo.sh` | Roda a suíte e todos os roteiros de navegador (3 por vez) e grava as contagens em `numeros.json` no rascunho. |
| `pacote-crm.sh` | Monta o pacote de publicação (sem testes, sem `.env`, sem banco) e procura segredos dentro dele. |
| `ver-pacote.js` | Sobe o pacote numa porta local e abre cada tela no navegador (modo real e modo de exemplo, `--persona`). |
| `publicar-crm.sh` | Publica o pacote no servidor do CRM no Vibe com o ambiente completo. |
| `conferir-producao.js` | Confere o servidor publicado (pedidos a cada rota, registro do serviço). |
| `vigia.sh` | Acompanha o diário de um fluxo de agentes. |
| `gerar-relatorio.js` | Gera o relatório de entrega da v15 em DOCX (lê `triagem-itens.json`, `integracao-resumo.json` e as imagens das telas). |
| `gerar-relatorio-v18.js` | Gera o relatório de entrega da v18 em DOCX (lê `numeros.json`, `publicacao.json`, `triagem-itens.json` e as imagens das telas). |
| `imagens-relatorio.sh` | Tira as 16 imagens das telas (modo de exemplo, perfil de cada página) para o anexo do relatório. |
| `ESTADO.md` | Notas de estado: histórico de publicações e plano de retomada. |

## Antes de usar

Os roteiros usam a pasta de rascunho `/tmp/claude-0/s/111833730562/scratchpad` (variáveis `S` e `RASC`). Numa sessão
nova, copie-os para a pasta de rascunho da sessão e ajuste esse caminho. Recrie fora do repositório, com permissão 600:

- `k_crm`: o cabeçalho com a chave da API do Vibe do app do CRM (usado com `curl -H @k_crm`);
- `wh`: o endereço do webhook de entrada do Bitrix24 (troque o webhook antes, ele foi exposto numa conversa);
- `dexsata/crm/.env` (já ignorado pelo git): `VIBE_APP_KEY=...` e, para a aba "Acesso ao Portal", `DX_PORTAL_URL=https://<endereço do Portal>`;
- `dexsata/portal/.env`: `DX_INTERNO_TOKEN=...` (32 caracteres ou mais; o mesmo segredo vai para o CRM na publicação).

O ambiente do servidor não é guardado entre publicações: `publicar-crm.sh` manda sempre o ambiente completo
(`VIBE_APP_KEY`, `DX_BITRIX_WEBHOOK`, `DX_DATA_DIR=/opt/data/dexsata`, `NODE_ENV=production`, `TZ=UTC` e, quando houver,
`DX_PORTAL_URL` e `DX_INTERNO_TOKEN`).
Nunca ligue `DX_DEV` em produção. Não mude a política de acesso do servidor (hoje OWNER_ONLY) sem a confirmação do dono.

## O que falta (13/12/2026)

1. Etapa "Módulos" da integração (`wf-integracao.js`, retomar com `resumeFromRunId: 'wf_de56f2e9-88e'`, que reaproveita a triagem e a fundação).
2. `wf-seguranca.js`.
3. `wf-telas.js` com `{ modo: 'revisar' }` nos 14 módulos.
4. Publicar, conferir e atualizar o relatório.
