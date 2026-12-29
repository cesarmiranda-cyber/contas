# OS Quality

Ordem de Serviço da Quality Diesel. Cada OS é um card do SPA **1078** em `originallocacoes.bitrix24.com.br`; o app não tem banco próprio (só perfis e avisos em `DATA_DIR/config.json`).

## Publicar
1. Coloque `VIBE_API_KEY=` em `os-quality/.env` (ignorado pelo git). Escopos: `crm`, `userfieldconfig`, `task`, `im`, `user` e `vibe:infra`.
2. `node scripts/setup.js` mostra o que falta no SPA; `node scripts/setup.js --aplicar` cria campos e etapas. Nada existente é apagado, e o script recusa chave de outro portal.
3. `./deploy.sh` publica. Se o servidor já tem versão, use `BASE_VERSION=vN ./deploy.sh`.
4. No app, em **Configurações**, defina o perfil de cada pessoa. Quem não tem perfil só lê.

## Como funciona
- **Cliente e CRM** (`lib/crm.js`): busca por nome, telefone, CPF/CNPJ ou e-mail; empresa traz CNPJ, endereço (campos personalizados da Empresa, achados pelo rótulo) e contatos. Ao salvar sem vínculo, a OS usa o cadastro que bate com documento ou telefone + nome; sem correspondência, cadastra.
- **CNPJ e CEP** (`lib/publico.js`): BrasilAPI e ViaCEP, consultados pelo servidor; completam só campos vazios.
- **Automações** (Configurações, desligadas por padrão): tarefa para o técnico quando definido na OS; orçamento aprovado move para "Autorizado".
- **IA** (`lib/ia.js`): usa só a segunda chave (`.ia/.env`, publicada como `VIBE_IA_KEY`, escopo `vibe:ai`). Preenche a OS por texto ou voz, lê etiqueta por foto, organiza o laudo e escreve a mensagem do cliente. Nada é salvo nem enviado sem uma pessoa confirmar. Desliga em Configurações.
- **Número da OS**: sequência própria do app (o ID do card no Bitrix pula números). O início é ajustável em Configurações.
- **Campos** em `lib/campos.js` (`UF_CRM_<tipo>_OSQ_*`). As listas (itens, serviços, peças, vendas) ficam em campos `[app] …` em JSON, com uma cópia legível no card. Editar só a cópia legível no Bitrix não muda a OS.
- **Etapas** têm código fixo (`OSQ_PRONTO` etc.): podem ser renomeadas ou reordenadas no Bitrix sem quebrar as regras.
- **Busca**: `OSQ_BUSCA` guarda séries, modelos, cliente e veículo sem acento nem pontuação.
- **Ronda** a cada 15 min: registra no histórico o que foi movido pelo kanban do Bitrix e avisa OS parada.
- **Autoria**: as gravações usam a chave do app; quem fez fica no histórico da OS e na linha do tempo do card.

- **Funil Quality → OS:** a cada minuto o app olha o funil 9 e abre uma OS para cada card novo em "Abertura de OS" (`lib/funil.js`). O Bitrix só avisa na hora apps com chave OAuth; com o servidor dormindo, a OS sai quando ele acorda.
## Ainda não faz
- Estoque por unidade: a série do produto vendido é digitada, não puxada do cadastro.
- Envio automático por WhatsApp/e-mail: há botão com mensagem pronta e tarefa de aviso.
- Nota fiscal: continua no SH.

## Desenvolver
`npm run dev` sobe em http://127.0.0.1:3999 com a API imitada e dados fictícios. `npm test` roda os testes.

## Conversas, laboratório e assistente

- **Conversas** (`lib/zap.js`): lê e responde o canal aberto do WhatsApp escolhido em Configurações (sem escolha, usa o que tem "Quality" no nome). Conversa ou arquivo de outro canal responde 404. O envio usa uma chave por mensagem: repetir o clique não reenvia, e quando o Bitrix não confirma o app avisa em vez de tentar de novo. Só abre conversa que já existe; sem conversa, usa o link `wa.me`.
- **Rascunho da OS**: áudios são transcritos e fotos de etiqueta lidas; nome e telefone vêm do CRM e do canal.
- **Bancada** (`/api/ia/teste`, `/api/ia/folha`): fala, foto ou PDF (convertido em imagem no navegador por `public/pdf.mjs`, pdf.js 4.10.38, Apache-2.0). Nada é gravado sem conferência.
- **Orçamento** (`/api/ia/orcamento`): a IA escolhe linhas da tabela de preços; nome e valor vêm sempre da tabela. A tabela colada é lida por regra (`gestao.lerPrecos`).
- **Resposta do cliente**: só vale com a frase exata dele. O app sugere; quem registra a autorização é uma pessoa.
- **Pergunte à IA**: a IA só traduz a pergunta em filtros; as contas são do servidor, e filtro que a pergunta não cita é descartado.
- **Resumo do dia**: sai na primeira ronda depois da hora marcada, em dia útil. Com o servidor dormindo, sai quando alguém abrir o app; para sair na hora, crie uma janela em `wake-schedules`.
- Extração em lista (bancada, orçamento, perguntas, prioridades) usa o modelo de visão: o de texto devolvia lista vazia.
