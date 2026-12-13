export const meta = {
  name: 'crm-telas',
  description: 'Constrói telas do CRM DEXSATA (rotas, tela, testes e roteiro no navegador) e revisa cada uma contra o PDF de layout',
  phases: [
    { title: 'Construir', detail: 'um agente por módulo: rotas, tela, testes e roteiro no navegador' },
    { title: 'Revisar', detail: 'um revisor por módulo: segurança, permissões, fidelidade ao PDF e cada botão' },
  ],
}

const RELATO = {
  type: 'object',
  properties: {
    resumo: { type: 'string' },
    arquivos: { type: 'array', items: { type: 'string' } },
    testes: {
      type: 'object',
      properties: { comando: { type: 'string' }, passaram: { type: 'integer' }, falharam: { type: 'integer' } },
      required: ['comando', 'passaram', 'falharam'],
    },
    navegador: {
      type: 'object',
      properties: { comando: { type: 'string' }, verificacoes: { type: 'integer' }, falhas: { type: 'integer' } },
      required: ['comando', 'verificacoes', 'falhas'],
    },
    botoes: { type: 'array', items: { type: 'string' }, description: 'cada botão ou controle da página do PDF e o que ele faz na tela (funciona de verdade / não conectado, com o motivo)' },
    desvios: { type: 'array', items: { type: 'string' } },
    pedidos: { type: 'array', items: { type: 'string' } },
    pendencias: { type: 'array', items: { type: 'string' } },
    achados: { type: 'array', items: { type: 'string' } },
    imagens: { type: 'array', items: { type: 'string' } },
  },
  required: ['resumo', 'arquivos', 'testes', 'navegador', 'botoes', 'desvios', 'pedidos', 'pendencias'],
}

const PDF = '/root/.claude/uploads/4d8770eb-a45b-513f-ad54-2aaf86e54f2c/e5a65580-CRM_DEXSATA_-_vs_07_de_dez.pdf'
const RASC = '/tmp/claude-0/s/111833730562/scratchpad'

const COMUM = [
  'Você faz parte da equipe que está construindo o CRM DEXSATA: um app Node sem dependências que abre dentro do Bitrix24 (plataforma Vibe) para os colaboradores de um escritório de advocacia (DEXSATA). O núcleo está pronto e testado (servidor, banco, cliente do Bitrix24, Bitrix24 de mentira para os testes, casca do navegador com a biblioteca DX). Agora cada agente constrói uma tela do documento de layout. O cliente final vai abrir o CRM dentro do Bitrix24 e comparar cada tela com o PDF: ela tem de estar igual ao documento e funcionar de verdade.',
  '',
  'Pasta do app: /home/user/contas/dexsata (repositório git em /home/user/contas).',
  'CONTRATO — leia inteiro antes de qualquer coisa, inclusive a seção 11 (notas de implementação: como rodar os testes, formato das rotas, armadilhas do Bitrix24): /home/user/contas/dexsata/crm/ARQUITETURA.md',
  'Layout de origem: ' + PDF + ' — leia as SUAS páginas com a ferramenta Read (parâmetro pages) e olhe a imagem com atenção: blocos, ordem, rótulos, colunas, botões. A faixa escura no topo de cada página ("PERFIL · … / layout · n/25") é legenda do documento, não é parte da tela.',
  'Leia também (com economia — NÃO leia arquivo grande inteiro sem precisar): em crm/public/base.js só o bloco de documentação do topo (linhas 1 a 185: a biblioteca DX, uma linha e um exemplo por função); crm/public/base.css só por busca (Grep) quando precisar de uma classe; crm/dominio/base.js inteiro; em crm/dominio/casos.js, servicos.js e operacoes.js o cabeçalho que documenta formatos e funções, e depois só as funções que você for chamar; em crm/server.js, como se registra rota e o que vem no ctx; o topo de crm/testes/apoio.js e de crm/testes/navegador.js (explicam o uso); lib/regras.js; em crm/demo.js SÓ o bloco de comentário do topo (elenco e casos-vitrine) e Demo.VITRINE — o arquivo tem 166 KB.',
  'Há um módulo pronto e revisado para servir de referência de estrutura e de estilo: crm/modulos/ia.js, crm/public/telas/ia.js, crm/testes/ia.test.js, crm/testes/ia.navegador.js e crm/demo/ia.js. Leia o começo de cada um (umas 150 linhas) para ver como se registra rota, como a tela usa DX, como os testes montam o app e como o roteiro do navegador confere; não precisa ler inteiros.',
  '',
  'SITUAÇÃO DA FUNDAÇÃO: pronta e testada — servidor, banco, cliente do Bitrix24, Bitrix24 de mentira, domínio completo (crm/dominio.js = base + servicos + casos + operacoes) e dados de exemplo (crm/demo.js: 384 negócios nos 7 funis, 119 prazos, 6 parceiras; elenco no topo do arquivo). A seção 11 do contrato termina com "Como ficaram o domínio e os dados de exemplo": leia com atenção, são as regras de uso que evitam erro. As operações compartilhadas (crm/dominio/operacoes.js) estão passando por uma conferência final em paralelo: se uma função delas não fizer o que o cabeçalho diz, contorne no seu módulo e relate em "pedidos".',
  'Ordem de trabalho: (1) contrato, suas páginas do PDF e a biblioteca DX; (2) defina o JSON que a API do seu módulo devolve; (3) escreva as ROTAS (crm/modulos/<módulo>.js) sobre o domínio e os testes; (4) escreva a TELA (crm/public/telas/<módulo>.js) a partir do PDF; (5) confira no modo de exemplo com a persona, compare com o PDF e corrija; (6) roteiro do navegador. NÃO escreva arquivo do domínio nem substituto dele, e não copie função do domínio para dentro do módulo.',
  'RITMO: seja objetivo. A sua tela precisa ficar pronta em cerca de uma hora de trabalho efetivo. Testes: algumas dezenas, bem escolhidos — não centenas. Use o que a fundação já dá em vez de refazer. Nada de refatoração cosmética nem de documento à parte.',
  '',
  'Regras de trabalho (valem sempre):',
  '1. Escreva SOMENTE nos arquivos listados como seus. Não crie nem edite nenhum outro arquivo do repositório: outros doze agentes estão escrevendo as outras telas na mesma árvore, ao mesmo tempo. Arquivo temporário e imagem só em ' + RASC + '/<seu rótulo>/ .',
  '2. Não rode nenhum comando git que mude estado. Não faça deploy. Não instale pacotes. Não rode NADA contra o Bitrix24 real (não use o webhook): só o Bitrix de mentira dos testes e o modo de exemplo.',
  '3. Zero dependências. Servidor: CommonJS, só módulos nativos. Navegador: JavaScript puro, sem biblioteca, sem CDN. Nomes, mensagens e comentários em português, no estilo da fundação. Comentário só onde explica um porquê.',
  '4. Processos: use as portas da sua faixa; mate só o que você iniciou (pelo PID). O comando sleep solto é bloqueado: para esperar use "until <condição>; do sleep 2; done".',
  '5. Precisa de algo da fundação que não existe ou está errado? Não edite a fundação: resolva dentro do seu módulo se der, e relate em "pedidos". Contrato errado ou omisso: decida do jeito mais simples e seguro e relate em "desvios".',
  '6. Seu texto final é lido por um programa: devolva só o relato estruturado.',
  '',
  'O que é uma tela pronta:',
  'a) IGUAL AO PDF: mesmos blocos, na mesma ordem, com os mesmos rótulos e a mesma densidade de informação, montada com os componentes de DX.ui (para todas as telas terem a mesma cara). Estilo próprio só o indispensável, por DX.css, com classes prefixadas pelo nome do módulo. Funciona com a área da tela de 820 a 1600 px.',
  'b) DADO DE VERDADE: tudo vem do Bitrix24 e do banco do app pelas funções do domínio (ctx.bx, ctx.db, D.*). No modo de exemplo a mesma tela mostra os dados de exemplo. Nunca escreva número, nome ou texto de exemplo dentro da tela ou da rota.',
  'c) HONESTA: cada botão e controle que aparece na página do PDF ou funciona de verdade, ou mostra com clareza por que não (DX.ui.naoConectado: o que falta conectar e o que a pessoa pode fazer à mão enquanto isso). Nunca finja sucesso, nunca simule envio. Onde o PDF traz valor entre colchetes ([DIAS], [N], [MULTA]…), é parâmetro do escritório: use D.param; sem valor definido, mostre o colchete, como no PDF.',
  'd) VAZIA COM DIGNIDADE: o Bitrix24 do cliente está vazio hoje. No modo real, cada bloco mostra um estado vazio que explica o que vai aparecer ali e o que faz aparecer. Nada de bloco quebrado, "undefined", NaN ou gráfico sem eixo.',
  'e) SEGURA: toda rota declara a regra de acesso certa (seção 2) e filtra pelo dono quando o nível é "proprios"; toda entrada que vem do navegador é validada no servidor (id inteiro positivo, data real, texto com limite, lista fechada, arquivo conferido); arquivo só sai por rota que confere a quem pertence; HTML só por DX.H; nenhuma rota GET altera nada.',
  'f) RÁPIDA: abrir a tela = uma chamada principal à API (/api/<módulo>/painel ou parecido) que já devolve tudo. No servidor, nada de chamada ao Bitrix24 por item de lista: carregue em lote (D.contexto, listas com filtro) e em paralelo. Escreva um teste que trava isso: com o dobro de negócios, o número de chamadas ao Bitrix de mentira (t.f.chamadas) não cresce (fora paginação).',
  'g) TESTADA: crm/testes/<módulo>.test.js com node --test — no mínimo o que pede a seção 8 do contrato (sem perfil, perfil sem acesso, "proprios", validação, POST sem X-DX, caminho feliz de cada ação conferindo o que foi gravado no Bitrix de mentira e no banco, ação recusada não grava) e as regras de negócio da sua tela. E crm/testes/<módulo>.navegador.js — roteiro Playwright (use abrir() e conferidor() de crm/testes/navegador.js, sempre com modulos: [os seus]) que abre a tela no modo de exemplo com a persona certa e exercita CADA botão, formulário, aba, filtro, download e link da tela, conferindo o resultado na tela e que não houve erro de JavaScript nem violação de CSP; imprime "N verificações, M falhas" e sai com código diferente de zero em falha. Para a conferência de tela vazia, abra em modo real (opções real e usuario).',
  'h) CONFERIDA COM OS OLHOS: tire a imagem com "cd /home/user/contas/dexsata && node crm/testes/navegador.js --persona <id> --rota \'#rota\' --modulos <os seus, separados por vírgula> --saida ' + RASC + '/<rótulo>/x.png" nas larguras 1500 e 1070 (--largura), e também com --real (tela vazia; com --usuario <id> entra como o colaborador de teste). OLHE cada imagem (ferramenta Read no PNG) ao lado da página do PDF e corrija até a estrutura, os rótulos e a hierarquia baterem e a tela ter cara de produto pronto. Repita depois de cada mudança visual.',
  '',
  'Se faltar dado de exemplo para a sua tela ficar como a página do PDF, acrescente em crm/demo/<módulo>.js (arquivo seu; seção 10 do contrato: module.exports = async (s) => {…}, gravando direto no Bitrix24 de mentira e no banco). Não edite crm/demo.js. Nos testes de API em modo de exemplo, use a fábrica só com a sua extensão: montar({ modulos: [...], demo: { criar: (o) => require("../demo").criar({ ...o, extensoes: ["<módulo>"] }) } }).',
  'Antes de terminar: "cd /home/user/contas/dexsata && node --test crm/testes/<módulo>.test.js" e "node crm/testes/<módulo>.navegador.js" sem falha; e a suíte inteira "node --test crm/testes/*.test.js" (falha em arquivo de outro agente: relate, não conserte). Nos seus testes use sempre montar({ modulos: [\'<seu módulo>\'] }) para não depender do arquivo do vizinho, que pode estar pela metade.',
  '',
].join('\n')

const MODULOS = {
  prazos: {
    paginas: '11', porta: 4200, persona: '905 (Dra. Beatriz Lopes, advogada); confira também 902 (coordenador técnico, vê todos) e 906 (comercial, só leitura)',
    arquivos: ['crm/modulos/prazos.js', 'crm/public/telas/prazos.js', 'crm/testes/prazos.test.js', 'crm/testes/prazos.navegador.js', 'crm/demo/prazos.js (opcional)'],
    texto: [
      'TELA: #prazos — "Meus prazos" (página 11, perfil advogado). Acesso: módulo "prazos" (advogado vê só os dele; diretor e coordenador técnico veem todos, com filtro por advogado; coord_adm e comercial só leem).',
      'Uma rota principal GET /api/prazos/painel?periodo=hoje|semana|mes&advogado=<id> devolve tudo: indicadores (prazos de hoje, em atraso, esta semana, cumpridos no mês, clientes aguardando você); os três cartões de alerta (clientes aguardando resposta = conversas das IAs em "aguarda_humano" dos casos dele, D.ia; retornos das parceiras = diligências em "Com o advogado · validando", D.diligencias; coordenador e automações = avisos ativos + consultas respondidas); "Novas pastas distribuídas para você" (casos em "Com o advogado · conferência" dele; "Conferir pasta" leva a #pasta/<id>/conferir, ou #trabalhista/<id> se for do funil Trabalhista); a tabela de prazos por prioridade (P1/P2/P3/Auto) com as pílulas Hoje/Semana/Mês; "Próximos dias"; retornos das parceiras; agenda da semana (prazos pela data interna, audiências dos casos — AUDEM — e compromissos da tabela agenda); consultas ao supervisor; lista de advogados para o filtro (quem pode).',
      'Ações (cada uma numa rota POST própria, pelo domínio): dar ciência de prazo (D.prazos.ciencia); "Criar prazo para parceira" (D.diligencias.criar: escolhe um caso ativo dele que tenha parceira, título, pedido, itens pedidos, vencimento, prazo fatal); "Abrir e dar ciência" de um retorno da parceira (modal com D.diligencias.obter: pedido, itens entregues com download por GET /api/prazos/diligencia-arquivo?id=&n=, conversa; botões Validar, Recusar com orientação, Prorrogar, Responder — D.diligencias.decidir/prorrogar/comentar); "+ Compromisso" (grava na tabela agenda, do próprio usuário; apagar o próprio); nova consulta ao supervisor e réplica (D.consultas); calculadora de prazos (GET /api/prazos/calcular?inicio=&dias=&tipo=uteis|corridos, com lib/regras); "Delegar ao assistente" (cria tarefa no Bitrix24 para um colaborador ativo: ctx.bx.criarTarefa; audita); "Anotações do caso" (D.historico.registrar tipo anotacao, num caso dele); "Exportar prazos para Excel" (DX.csv com o que está listado).',
      '"Sincronizar com Google/Outlook": não conectado. Ofereça o que funciona: "Baixar agenda (.ics)" — GET /api/prazos/agenda.ics com prazos, audiências e compromissos das próximas 4 semanas, em formato iCalendar válido (escape de texto, CRLF, UID estável), que a pessoa importa no Google ou no Outlook.',
      '"Ferramentas do advogado" (os oito botões da página): Minuta com IA → não conectado; Modelos de petição → #acervo/modelos; Calculadora de prazos → modal; Checklist de protocolo → modal com a lista de conferência antes de protocolar (marcação só na tela); Banco de teses → #acervo/jurisprudencias; Delegar ao assistente; Anotações do caso; Falar com o cliente → escolhe o caso e mostra telefone e link https://wa.me/55<número> (abre o WhatsApp Web em outra aba, com rel="noopener"), avisando que a conversa não fica registrada no CRM porque o WhatsApp não está conectado.',
      'Linha de prazo leva a #prazo/<id>. Registre o selo: app.selo("prazos", { modulo: "prazos" }, …) = prazos abertos com data interna até hoje (do usuário, ou de todos para quem vê todos).',
    ],
  },
  prazo: {
    paginas: '12', porta: 4210, persona: '905 (advogada) abrindo #prazo/<Demo.VITRINE.prazoId>; confira também 902',
    arquivos: ['crm/modulos/prazo.js', 'crm/modulos/acervo.js', 'crm/public/telas/prazo.js', 'crm/public/telas/acervo.js', 'crm/testes/prazo.test.js', 'crm/testes/acervo.test.js', 'crm/testes/prazo.navegador.js', 'crm/demo/prazo.js (opcional)'],
    texto: [
      'TELAS: #prazo/<id>/<aba> — "Prazo aberto e jurisprudências" (página 12), com menu: "prazos"; e #acervo/<classe> (classe: jurisprudencias | modelos), o acervo do escritório.',
      'GET /api/prazo/abrir?id= (D.prazos.obter + D.casoPorId) devolve: o prazo, o caso mapeado, as etiquetas do topo, o resumo, a fase processual, os documentos para a peça (D.arquivos.listar + checklist do caso), os modelos sugeridos (D.acervo.listar("Modelos de peça") ordenados por uma regra simples e explicável de aderência — tipo do prazo e tese no nome/categoria do arquivo — mostrada em %; diga na tela que é "aderência por regra", não IA), as jurisprudências do caso (acervo filtrado pela tese e por busca de texto no nome), a linha da revisão pelo supervisor, as consultas ligadas ao prazo e as ações que este usuário pode fazer agora.',
      'Abas como na página: Resumo · Fase processual · Histórico completo (D.historico.doCaso, com filtro por tipo) · Documentos (download; envio para "Peças do escritório" e "Juízo e decisões" com D.arquivos.enviar) · Modelos de peça ("Baixar Word") · Jurisprudências (busca) · IA · conversas (D.ia do caso; no modo real, não conectado).',
      '"Ações do prazo": Reagendar (D.prazos.reagendar); Devolver à parceira (se o caso está em "Com o advogado · conferência": D.transicao devolver-pasta com orientação; senão: D.diligencias.criar para a parceira do caso); Enviar peça para revisão do supervisor (D.revisao.enviar, Word ou PDF); Consultar coordenador (D.consultas.abrir com o prazo); Jurisprudências (vai para a aba).',
      '"Cumprir prazo": PDF do protocolo, ou "não exige protocolo" com justificativa (D.prazos.cumprir). Quando o prazo é a "Petição inicial" (ou "Contestação" na defesa) de um caso em "Aprovada · em elaboração" (ou, no Trabalhista, em "Pasta com a advogada" já conferida), cumprir também protocola o caso: peça número do processo (CNJ) e tribunal/vara, valide tudo antes, chame D.transicao(…, "protocolar") e só então D.prazos.cumprir; se o segundo passo falhar, diga exatamente o que ficou feito.',
      'Downloads sempre por rota do módulo que confere o dono: /api/prazo/arquivo?id=<prazo>&arquivo=<id> (D.arquivos.baixar), /api/prazo/modelo?arquivo=, /api/prazo/jurisprudencia?arquivo= (D.acervo.baixar), /api/prazo/revisao?id= (D.revisao.arquivo).',
      'Acervo (crm/modulos/acervo.js, prefixo /api/acervo/): listar com busca e categoria, baixar, e — para quem tem "acervo" com edição (diretor, coordenador técnico) — enviar (jurisprudência em PDF, modelo em Word, com categoria) e apagar com confirmação. Permissão pelo módulo "acervo" da matriz. No modo real o acervo começa vazio: explique como alimentar.',
    ],
  },
  pastas: {
    paginas: '13', porta: 4220, persona: '905 (advogada) em #pasta/<Demo.VITRINE.casoId>; 902 (coordenador técnico) para distribuir e precificar; 903 (coordenadora administrativa) para leitura',
    arquivos: ['crm/modulos/pastas.js', 'crm/public/telas/pastas.js', 'crm/testes/pastas.test.js', 'crm/testes/pastas.navegador.js', 'crm/demo/pastas.js (opcional)'],
    texto: [
      'TELAS: #pastas — lista das pastas dos clientes (funil Indicações), com busca por nome, CPF e número, e filtros por etapa, tese, advogado e parceira; e #pasta/<casoId>/<seção> — "Pasta do cliente" (página 13), com menu: "pastas". Acesso: módulo "indicacoes" (advogado só as dele). Se o id for de um caso do funil Trabalhista, mande para #trabalhista/<id>.',
      'Pasta: cabeçalho "CPF · pasta única" (cliente, CPF mascarado, número, tese, etapa, parceira, advogado, urgência) e o menu lateral da página: Resumo · Prazos · Documentos · Histórico · IA Caroline · Jurisprudências · Processo e movimentações · Chamados da parceira · Anotações internas. Uma chamada GET /api/pastas/abrir?id= traz o necessário para a seção aberta (pode trazer tudo de uma vez se couber no orçamento de chamadas).',
      'Resumo: dados do caso, datas (enviado, anuência, distribuído, aceite, limite de protocolo, protocolo), orçamento, outros casos do mesmo cliente ("pasta única": mesmo contato) e os botões das ações que ESTE usuário pode fazer NESTA etapa (D.acoesPossiveis) — cada um abre um formulário curto e chama POST /api/pastas/transicao { id, acao, dados } (D.transicao): registrar anuência SIM/NÃO, precificar, distribuir (lista de advogados com a carga de cada um), aceitar/devolver/reprovar a pasta, protocolar, movimentar fase, encerrar, redistribuir.',
      '#pasta/<id>/conferir: a conferência da pasta pelo advogado — checklist de documentos item a item (D.checklist), cada arquivo com download, e no fim Aceitar (mostra o limite de protocolo que será criado), Devolver com orientação para a parceira, ou Reprovar com motivo.',
      'Prazos do caso (D.prazos.listar por caso; "Novo prazo" com D.prazos.criar para quem pode). Documentos: checklist + categorias da pasta no Drive (D.arquivos.listar), download por /api/pastas/arquivo?id=<caso>&arquivo=<id>, envio (D.arquivos.enviar). Histórico completo com filtros por tipo (D.historico.doCaso). IA Caroline: conversa do caso (D.ia) com "Assumir conversa", "Devolver à IA" e responder; no modo real, não conectado — e, se o caso espera anuência, o atalho para registrar a resposta à mão. Jurisprudências: atalho para #acervo/jurisprudencias com a tese na busca. Processo e movimentações: número, tribunal, parte contrária, fase, datas, valor da causa, e as ações movimentar/encerrar. Chamados da parceira: D.chamados.listar por caso, conversa, responder e resolver. Anotações internas: lista (eventos tipo anotacao) e nova anotação (D.historico.registrar) — nunca visível à parceira. Diligências do caso (D.diligencias.listar por caso) e "Criar prazo para parceira".',
    ],
  },
  publicacoes: {
    paginas: '14', porta: 4230, persona: '902 (Carlos Mendes, coordenador técnico); confira 901 (diretoria)',
    arquivos: ['crm/modulos/publicacoes.js', 'crm/public/telas/publicacoes.js', 'crm/testes/publicacoes.test.js', 'crm/testes/publicacoes.navegador.js', 'crm/demo/publicacoes.js (opcional)'],
    texto: [
      'TELA: #publicacoes — "Publicações e distribuição" (página 14, coordenador técnico). Acesso: perfis diretor e coord_tecnico.',
      'GET /api/publicacoes/painel devolve: indicadores; os quatro cartões — "Precificar pedidos" (casos em "Aguardando precificação"; ação precificar com valor → D.transicao), "Validar peças" (prazos com revisão "enviada": baixar a peça por rota do módulo, Validar ou Pedir ajuste → D.revisao), "Parados há [N] dias" (casos ativos com última movimentação mais antiga que o parâmetro parado_dias; ação: criar prazo "Dar andamento" para o advogado do caso), "Esperando resposta" (consultas aguardando); a caixa de publicações (funil Publicações, etapa "Pendente") com as colunas da página (Tipo, Advogado, Início, Data limite interna, Prioridade) preenchidas por uma SUGESTÃO POR REGRA, explicável e editável — tipo de prazo por palavras do texto (regras.TIPOS_PRAZO), advogado = o do caso (publicação casada com o caso pelo número do processo) ou o de menor carga, início = hoje, data interna e prioridade conforme o tipo; chame de "sugestão por regra", não de IA; pastas em "Aguardando distribuição" com sugestão de advogado; tempo por complexidade por advogado (D.tempo.indice); prazos em atraso de todos; consultas dos advogados; avisos de prioridade ativos.',
      'Ações: Distribuir uma publicação (cria o prazo com D.prazos.criar e publicacaoId, move para "Distribuída · prazo criado", grava PRZCRIADO); Ajustar a sugestão antes de distribuir; Marcar ciente ("Ciente · sem prazo"); Aceitar todas (aplica as sugestões completas, informa quantas ficaram de fora e por quê); "+ Registrar publicação" à mão — fonte (lista FONTE), data, número do processo, texto — porque a captura automática dos diários NÃO está conectada (mostre isso com DX.ui.naoConectado no topo da caixa); distribuir pasta (D.transicao distribuir); Transferir prazo e Marcar urgente (D.prazos.transferir, D.prazos.priorizar); Responder consulta e "Validar e devolver" (D.consultas.responder/validar); criar e encerrar aviso de prioridade (tabela avisos, para a equipe ou para um advogado).',
      'Selo: app.selo("publicacoes", { perfis: ["diretor", "coord_tecnico"] }, …) = publicações pendentes + pastas aguardando distribuição. Automação: app.rotina("publicacoes.distribuir", { cadaMin: 15 }, …) que, SÓ com o parâmetro auto_distribuir ligado, distribui as pastas que estão em "Aguardando distribuição" desde antes de hoje (regra da página 24: no dia útil seguinte, a partir das 7h de Brasília) para o advogado ativo de menor carga, registrando no histórico que foi a automação; idempotente; com teste de relógio.',
    ],
  },
  anuencias: {
    paginas: '15', porta: 4240, persona: '903 (Patrícia Rocha, coordenadora administrativa); confira 901',
    arquivos: ['crm/modulos/anuencias.js', 'crm/public/telas/anuencias.js', 'crm/testes/anuencias.test.js', 'crm/testes/anuencias.navegador.js', 'crm/demo/anuencias.js (opcional)'],
    texto: [
      'TELA: #anuencias — "Anuências, documentos e cobranças" (página 15, coordenadora administrativa). Acesso: perfis diretor e coord_adm (coord_tecnico pode registrar anuência, conforme a tabela de transições).',
      'GET /api/anuencias/painel devolve: indicadores; a "Agenda diária de providências" — lista calculada a partir dos dados (anuência sem resposta há mais horas que o parâmetro anuencia_aviso_h; documentos devolvidos ou a enviar parados com a parceira; follow-up do comercial atrasado; fatura vencida; chamado de parceira sem resposta; repasse a cliente vencendo), cada item com chave estável "<tipo>:<id>:<dia>", caixa de marcar (tabela providencias: quem fez, quando, nota) e o botão da ação correspondente; as listas "Anuências pendentes" (casos em "Aguardando anuência do cliente": cliente, parceira, horas desde o envio, lembretes), "Follow-ups do comercial atrasados" (D.followups), "Cobranças" (faturas vencidas com D.faturas.situacao e encargos; atalho para #faturas), "Documentos com a parceira" e "Chamados das parceiras" (D.chamados).',
      'Ações: marcar/desmarcar providência; registrar anuência SIM (com "como o cliente respondeu", texto obrigatório) ou NÃO → D.transicao; "Reenviar mensagem" → WhatsApp NÃO conectado: mostre o texto da mensagem (o da página 24, com o nome do cliente e da parceira) pronto para copiar, o link https://wa.me/55<telefone> e o botão "Marquei como enviada" (soma 1 em LEMBRETES e grava MSG1EM se vazio, via bx.campos; registra no histórico que foi envio manual); "Avisar a parceira" (mensagem para a parceira no caso: D.historico.registrar com paraParceira); responder e resolver chamado; cobrar o comercial por follow-up atrasado (aviso para ele na tabela avisos).',
    ],
  },
  cadastro: {
    paginas: '16', porta: 4250, persona: '903 (coordenadora administrativa); confira 906 (comercial: só Trabalhista) e 905 (advogada: sem acesso)',
    arquivos: ['crm/modulos/cadastro.js', 'crm/public/telas/cadastro.js', 'crm/testes/cadastro.test.js', 'crm/testes/cadastro.navegador.js'],
    texto: [
      'TELA: #cadastro — "Cadastro manual de cliente" (página 16). Aceita #cadastro?tese=Trabalhista (vindo do funil). Acesso: perfis diretor, coord_tecnico, coord_adm e comercial (este só Trabalhista).',
      'Formulário como na página: botões de tese (Trabalhista · Revisional bancária · Defesa de empresa · Exibição de documentos · Busca e apreensão · Outra), origem, responsável, nome, CPF ou CNPJ, WhatsApp, e-mail, resumo, a caixa de anuência/LGPD (obrigatória) e o painel "Depois do cadastro", que muda conforme a tese e explica os próximos passos reais.',
      'Consulta ao digitar o documento: GET /api/cadastro/consulta?doc= (valida com regras.docValido) → se já existe contato com esse CPF, mostra o nome e os casos dele ("pasta única") com link, e o cadastro reaproveita o contato (completa telefone/e-mail vazios; nunca cria contato duplicado).',
      'POST /api/cadastro/criar cria (bx.criarContato quando preciso; LGPD em UF do contato) e o negócio conforme a tese: Trabalhista → funil Trabalhista, "Novo lead", número TRB-…, ORIGEM "Cadastro manual" ou "Lead de tráfego", COMERCIAL = responsável quando ele é do comercial, e os campos opcionais (tipos de pedido, reclamada, vínculo, período, campanha). Revisional bancária → escolha da tese da lista (Revisão de veículos, de empréstimos, de imóveis, Agronegócio) e procedimento; Exibição de documentos, Busca e apreensão e Outra → tese correspondente; todos no funil Indicações com número SOL-…, ORIGEM "Cadastro manual", anuência já dada (ANURESP SIM, ANUEM agora — foi colhida no cadastro) e etapa "Aguardando distribuição" (sem parceira não há orçamento para aprovar no Portal: ORCSIT "Não se aplica"); com parceira escolhida (campo opcional "Parceira que indicou"), tese com orçamento vai para "Aguardando precificação". Defesa de empresa → exige a empresa parceira, número do processo (CNJ válido), tribunal, autor, tipo de ação, contra quem (lista CONTRA), data do AR (prazo de defesa = AR + 15 dias úteis, como o Portal calcula) e audiência; nasce em "Captado · novo", ORIGEM "Defesa captada", CAPTFORMA "Pedido manual", urgente — é assim que a parceira vê a defesa no Portal e decide.',
      'Antes de criar, avise se o mesmo documento já tem caso ativo da mesma tese (pede confirmação). Depois de criar: registra no histórico e na auditoria, e leva para #pasta/<id> ou #trabalhista/<id>. Tudo validado no servidor (documento, telefone, e-mail, tamanhos, listas fechadas).',
    ],
  },
  ia: {
    paginas: '24 (e as conversas das páginas 13 e 19)', porta: 4260, persona: '903 (coordenadora administrativa) e 901 (diretoria); #simulacao também como 906',
    arquivos: ['crm/modulos/ia.js', 'crm/public/telas/ia.js', 'crm/testes/ia.test.js', 'crm/testes/ia.navegador.js', 'crm/demo/ia.js (opcional)'],
    texto: [
      'TELAS: #ia — "IA Caroline · WhatsApp"; e #simulacao — "Simulação de conversa" (página 24).',
      '#ia (perfis diretor, coord_adm, coord_tecnico; advogado nas conversas dos casos dele): no topo, o estado da conexão. No modo real o WhatsApp NÃO está conectado: DX.ui.naoConectado dizendo o que falta (número de WhatsApp Business e provedor de API contratados pelo escritório, e a ligação com o CRM) e o que já funciona à mão. Depois: fila de conversas (D.ia.listar, "aguardando humano" primeiro; filtros por IA — Caroline, Fernanda — e por estado), a conversa aberta (DX.ui.conversa) com "Assumir conversa", "Devolver à IA" e responder (D.ia.assumir/devolver/responder), e o bloco "Pedidos aguardando anuência" (casos em "Aguardando anuência do cliente", com horas de espera e lembretes) com: "Reenviar mensagem 1" → texto da mensagem (o da página 24, com os nomes) para copiar + link wa.me + "Marquei como enviada" (grava MSG1EM/LEMBRETES e histórico de envio manual); "Avisar parceira agora" (mensagem para a parceira: D.historico.registrar com paraParceira); "Registrar resposta do cliente" (SIM com "como respondeu" / NÃO → D.transicao, para quem a tabela de transições permite).',
      '#simulacao (qualquer colaborador com perfil): a simulação didática da página 24 — os dois roteiros (cenário A e cenário B) como conversa de WhatsApp, passo a passo (botões avançar/voltar/reiniciar), e ao lado "O que acontece no CRM" como linha do tempo que acende a cada passo (mensagem 1, lembretes, resposta SIM/NÃO, aviso à parceira, distribuição no dia útil seguinte às 7h, protocolo em até [dias_protocolo] dias úteis). Os números vêm de D.param (GET /api/ia/simulacao devolve os parâmetros); os textos das mensagens são os do PDF. Faixa visível: "Simulação — nenhuma mensagem é enviada e nada é gravado".',
    ],
  },
  funil: {
    paginas: '17 e 18', porta: 4270, persona: '906 (Lúcia Andrade, comercial); confira 901 e 907 (advogada: só os dela)',
    arquivos: ['crm/modulos/funil.js', 'crm/public/telas/funil.js', 'crm/testes/funil.test.js', 'crm/testes/funil.navegador.js', 'crm/demo/funil.js (opcional)'],
    texto: [
      'TELAS: #funil — "Funil trabalhista" (página 17); e #followup — "Agenda de follow-up" (página 18, comercial pós-venda). Acesso: módulo "leads" (comercial e coordenação veem tudo; advogado só os casos dele; coord_adm lê).',
      '#funil — GET /api/funil/painel: indicadores; o quadro com as seis colunas da página (Novo lead · Em qualificação · Contrato enviado · Assinado · reunião · Documentos pendentes · Pasta com a advogada), cada cartão com cliente, pedidos, campanha/origem, dias na etapa, comercial e documentos resolvidos; "Fase dos processos trabalhistas" (barra empilhada dos casos em "Protocolada · processo ativo" por fase, regras.FASES_TRAB); "Desqualificados" com motivo. Cartão abre #trabalhista/<id>. Botões do cartão = ações que o usuário pode fazer na etapa (D.acoesPossiveis) → POST /api/funil/transicao (D.transicao): qualificar, enviar contrato, contrato assinado (com data da reunião), pedir documentos, enviar pasta para a advogada (escolhe a advogada; só com o checklist sem pendência), desqualificar (motivo da lista MOTDESQ), reabrir lead. "+ Novo lead" → #cadastro?tese=Trabalhista. Assinatura eletrônica do contrato NÃO está conectada: as datas de envio e de assinatura são registradas à mão (diga isso no formulário).',
      '#followup — GET /api/funil/followups: indicadores; a tabela Quando · O quê · Responsável · Canal · Ação (D.followups.listar; comercial vê os dele por padrão, com opção "todos" para quem pode) com Concluir, Adiar, Cancelar; "+ Novo follow-up" (D.followups.criar, ligado a um lead); "Regras automáticas" — as regras da página, cada uma com a situação real (ligada/desligada conforme o parâmetro auto_andamento) e o que ela faz; "Documentos pedidos ao cliente" (casos em "Documentos pendentes" com os itens do checklist que faltam).',
      'Automação: app.rotina("funil.followups", { cadaMin: 30 }, …) que, SÓ com auto_andamento ligado, cria os follow-ups automáticos das regras da página (por exemplo: contrato enviado e não assinado depois de N dias → "Cobrar assinatura"; documentos pendentes há N dias → "Cobrar documentos"; lead novo sem contato → "Primeiro contato"), sem duplicar (um follow-up aberto por caso e regra), marcados auto = 1; com teste de relógio. Selo: app.selo("followup", { modulo: "leads" }, …) = follow-ups atrasados + de hoje (do usuário, se comercial).',
    ],
  },
  trabalhista: {
    paginas: '19', porta: 4280, persona: '907 (Dra. Renata Moura, advogada trabalhista) em #trabalhista/<Demo.VITRINE.casoTrabId>; confira 906 (comercial) e 905 (outra advogada: não pode ver)',
    arquivos: ['crm/modulos/trabalhista.js', 'crm/public/telas/trabalhista.js', 'crm/testes/trabalhista.test.js', 'crm/testes/trabalhista.navegador.js', 'crm/demo/trabalhista.js (opcional)'],
    texto: [
      'TELAS: #trabalhista — lista dos casos trabalhistas que o usuário vê (busca e filtro por etapa); e #trabalhista/<casoId>/<seção> — "Pasta do cliente" trabalhista (página 19), com menu: "trabalhista". Acesso: módulo "leads" (advogado só os dele: 404 nos outros).',
      'Pasta: cabeçalho com cliente, número TRB, etapa e etiquetas, e os dois botões da página — "Devolver ao comercial" (D.transicao devolver-comercial, com motivo) e "Conferir e iniciar prazo de protocolo" (D.transicao conferir-iniciar; se o parâmetro dias_protocolo_trab não está definido, o formulário pede a data limite e explica por quê). Menu lateral da página: Resumo · Qualificação da IA Fernanda · Contrato · Reunião · Documentos · Prazos · Processo e fase · Acordo e repasses · Jurisprudências · Histórico.',
      'Qualificação: a conversa da IA Fernanda (D.ia, ia "fernanda"); no modo real, não conectado — e os dados da qualificação ficam editáveis à mão por quem pode (tipos de pedido, vínculo, período, reclamada → bx.campos + mudarNegocio; registra no histórico). Contrato: datas de envio e assinatura e o PDF do contrato assinado. Reunião: data e ata. Documentos: o checklist trabalhista de regras.checklist (9 itens), cada item com envio de PDF, "não se aplica" com justificativa e download — grave em UF_CRM_DX_CHECKLIST no MESMO formato JSON que o Portal usa (seção 4) e os arquivos na categoria "Documentos do cliente" da pasta do caso (D.arquivos); toda leitura de arquivo passa por rota do módulo que confere o caso. Prazos: D.prazos.listar por caso e novo prazo (funil "Trabalhista"). Processo e fase: protocolar (CNJ, vara/tribunal), movimentar (fases de regras.FASES_TRAB), encerrar (com êxito ou acordo / sem êxito). Acordo e repasses: resumo do acordo (valor, parcelas, percentual) e as parcelas (faturas "Parcela de acordo" do caso, só leitura aqui), com atalho para #acordos?caso=<id>. Jurisprudências: atalho para o acervo. Histórico: "do lead ao protocolo" (D.historico.doCaso).',
    ],
  },
  acordos: {
    paginas: '20', porta: 4290, persona: '904 (Setor financeiro); confira 901, 907 (advogada: só os casos dela) e 906 (comercial: só os dele)',
    arquivos: ['crm/modulos/acordos.js', 'crm/public/telas/acordos.js', 'crm/testes/acordos.test.js', 'crm/testes/acordos.navegador.js', 'crm/demo/acordos.js (opcional)'],
    texto: [
      'TELA: #acordos — "Acordos, repasses e remuneração" (página 20, diretor e financeiro). Aceita #acordos?caso=<id>. Acesso: módulo "acordos" (diretor e financeiro: tudo; coordenações: leitura; advogado e comercial: só os casos deles e só a própria remuneração).',
      'GET /api/acordos/painel?mes=AAAA-MM devolve: indicadores; o calendário de parcelas do mês (cada parcela com situação: a vencer, vencida, recebida aguardando repasse, paga — D.faturas.situacao); a tabela de acordos (casos trabalhistas com acordo: cliente, valor, parcelas pagas/total, percentual de honorários, próxima parcela); "Remuneração sobre os honorários" — por pessoa e por mês, honorários das parcelas recebidas × percentual de D.param (rem_advogada_pct para a advogada do caso, rem_comercial_pct para o comercial do caso); a página marca esses percentuais como "validar": mostre o percentual em uso e a nota "percentual a validar pela diretoria em Parâmetros"; "Atenção · OAB" — repasses a clientes pendentes além do prazo (D.param repasse_dias depois do recebimento); "Repasses aos clientes" (feitos e pendentes, com comprovante).',
      'Ações (diretor e financeiro): "+ Registrar acordo" — caso trabalhista ativo, valor total, número de parcelas, primeiro vencimento (mensal), percentual de honorários (padrão: D.param honorarios_pct) → grava ACVALOR/ACPARC/ACPERC no caso e cria as N parcelas com D.faturas.criar (tipo "Parcela de acordo", caso, parcela "n/N", vencimento, valor, honorários); tudo ou nada na medida do possível — se uma parcela falhar, diga quais foram criadas; não deixa registrar acordo duas vezes no mesmo caso. "Registrar recebimento" de parcela (D.faturas.receber) e "Registrar repasse ao cliente" (D.faturas.repassar, com comprovante em PDF; download do comprovante por rota do módulo). "Lançar remuneração como despesa" (D.despesas.criar, categoria "Remuneração sobre honorários", para a pessoa e o mês, sem duplicar). "Exportar" (DX.csv).',
    ],
  },
  executiva: {
    paginas: '21', porta: 4300, persona: '901 (Diretoria); confira que 902 e 904 recebem 403',
    arquivos: ['crm/modulos/executiva.js', 'crm/public/telas/executiva.js', 'crm/testes/executiva.test.js', 'crm/testes/executiva.navegador.js', 'crm/demo/executiva.js (opcional)'],
    texto: [
      'TELA: #executiva — "Visão executiva" (página 21). Acesso: só o perfil diretor. Só leitura: nenhuma rota POST.',
      'GET /api/executiva/painel devolve tudo, calculado no servidor a partir dos funis: indicadores do topo (os da página); "Faturamento por linha" dos últimos 6 meses (colunas empilhadas por linha de receita: pacote mensal, orçamento, honorários de acordo, outras — regime de caixa, pela data de pagamento); "Provisão 30 dias" (a receber e a pagar nos próximos 30 dias); a tabela "Empresas parceiras" (indicações no mês e no total, casos ativos, taxa de aprovação, faturamento, situação do portal, inadimplência); "Alertas comerciais" (queda de indicações de uma parceira, fatura vencida, termos de conformidade vencendo); "Concentração da receita" (participação de cada parceira, com alerta quando a maior passa do limite mostrado na página); "Produtividade por complexidade" (D.tempo.indice); "Funil das indicações" (quantos casos em cada grupo de etapas e conversão); "Tese trabalhista" (leads, contratos, processos, acordos). Cada bloco com link para a tela de detalhe (#faturas, #dre, #publicacoes, #funil, #acordos, #pastas).',
      'São várias listas grandes: busque em paralelo, uma chamada por funil (nunca por item), e documente no topo do módulo de onde sai cada número (regra de cálculo em uma linha). Cada tabela com "Exportar" (DX.csv). Divisão por zero e mês sem dado têm de dar "—", nunca NaN.',
    ],
  },
  dre: {
    paginas: '22', porta: 4310, persona: '901 (Diretoria) e 904 (Setor financeiro); confira que 902 recebe 403',
    arquivos: ['crm/modulos/dre.js', 'crm/public/telas/dre.js', 'crm/testes/dre.test.js', 'crm/testes/dre.navegador.js', 'crm/demo/dre.js (opcional)'],
    texto: [
      'TELA: #dre — "Receitas e despesas (DRE)" (página 22). Acesso: módulo "dre" (diretor e financeiro).',
      'GET /api/dre/painel?periodo=mes|trimestre|ano&ref=AAAA-MM devolve: indicadores; a DRE gerencial (receita bruta por linha; menos impostos pela alíquota de D.param aliquota_pct — sem alíquota definida, mostre [ALÍQUOTA] e não desconte; receita líquida; despesas por categoria da lista DESPCAT; resultado e margem), em regime de caixa (pela data de pagamento) — diga isso na tela; "Entradas × saídas" dos últimos 6 meses (colunas agrupadas); "Para onde vai cada R$ 100" (barras por categoria de despesa sobre a receita do período); "Tráfego pago" (despesas da categoria "Tráfego pago" contra os leads trabalhistas de origem "Lead de tráfego", por campanha: custo por lead e por contrato assinado); "Conta de terceiros" (valores de clientes que passam pelo escritório: parcelas de acordo recebidas menos honorários = a repassar; não é receita); "Comparativo" com o período anterior; e os lançamentos (receitas e despesas) com filtros por tipo, categoria, período e situação.',
      'Ações (D.faturas e D.despesas): "+ Lançar despesa ou receita" (despesa: título, valor, vencimento, categoria, favorecido, recorrência, competência; receita avulsa: D.faturas.criar com tipo vazio = "Outras receitas"); pagar despesa (com comprovante opcional em PDF), agendar, cancelar; receber receita avulsa. "Exportar DRE" e exportar lançamentos (DX.csv). Recorrência "Mensal": ofereça "Gerar as despesas recorrentes do mês" (cria, sem duplicar, as do mês a partir das recorrentes do mês anterior; mostra a prévia antes).',
      'Divisão por zero e período sem dado dão "—", nunca NaN. Documente no topo do módulo a regra de cada número.',
    ],
  },
  faturas: {
    paginas: '23', porta: 4320, persona: '904 (Setor financeiro); confira 901 e 903 (coordenadora administrativa: só leitura)',
    arquivos: ['crm/modulos/faturas.js', 'crm/public/telas/faturas.js', 'crm/testes/faturas.test.js', 'crm/testes/faturas.navegador.js', 'crm/demo/faturas.js (opcional)'],
    texto: [
      'TELA: #faturas — "Faturas e cobrança" (página 23, financeiro). Acesso: módulo "faturas" (diretor e financeiro: tudo; coord_adm: leitura).',
      'GET /api/faturas/painel devolve: indicadores; a tabela de todas as faturas (parceira ou cliente, tipo, competência, vencimento, valor, situação por D.faturas.situacao, encargos por D.faturas.encargos — sem multa e juros definidos, mostre "[MULTA] + [JUROS]/dia" como na página) com filtros por situação, tipo, parceira e mês; a "Régua de cobrança" (D-3, D0, D+3, D+10) de cada fatura aberta — qual lembrete está devido hoje e quais já foram marcados (campo REGUA); a "Separação de valores" (honorários do escritório × valores de terceiros).',
      'Ações (diretor e financeiro): "Gerar faturas do mês" — para cada parceira com pacote mensal definido e sem fatura "Pacote mensal" da competência, prévia com valor e vencimento (dia de vencimento da parceira; se cair em dia não útil, o próximo dia útil), confirmação, e D.faturas.criar; idempotente por parceira e competência. O Asaas NÃO está conectado: diga na tela que boleto e PIX não são emitidos — a fatura fica registrada no CRM e aparece para a parceira no Portal sem boleto; o recebimento é registrado à mão. "Registrar recebimento" (D.faturas.receber), "Cancelar" (D.faturas.cancelar, com motivo), nova fatura avulsa (orçamento ou outras). Régua: WhatsApp e e-mail NÃO conectados — para cada lembrete devido, mostre o texto pronto para copiar, os contatos financeiros da parceira (mailto: e wa.me) e "Marquei como enviado" (acrescenta em REGUA; histórico). "Atualizar situação das faturas" (D.faturas.sincronizarEtapas). Exportar (DX.csv).',
      'Automação: app.rotina("faturas.etapas", { cadaMin: 60 }, …) que, SÓ com auto_faturas_etapa ligado, chama D.faturas.sincronizarEtapas; com teste.',
    ],
  },
  perfis: {
    paginas: '25', porta: 4330, persona: '901 (Diretoria); confira que os outros perfis recebem 403',
    arquivos: ['crm/modulos/perfis.js', 'crm/public/telas/perfis.js', 'crm/testes/perfis.test.js', 'crm/testes/perfis.navegador.js', 'crm/estrutura.js (já existe: pode ajustar)'],
    texto: [
      'TELA: #perfis/<aba> — "Perfis e permissões" (página 25, diretor). Acesso: { gestao: true } em todas as rotas (diretoria ou administrador do Bitrix24, sempre pelo perfil verdadeiro).',
      'Abas: "permissoes" — a matriz da página 25, desenhada a partir de regras.MAPA/PERFIS/MODULOS (é a regra que o servidor aplica de verdade; só leitura, com legenda dos níveis). "colaboradores" — usuários ativos do Bitrix24 (ctx.bx.usuarios) cruzados com a tabela colaboradores: dar/trocar perfil, bloquear e desbloquear; regras: ninguém bloqueia a si mesmo nem tira o próprio perfil de diretor, e tem de sobrar ao menos um diretor ativo; tudo auditado. Leia crm/server.js da v0.1.0 no histórico do git (git show HEAD:dexsata/crm/server.js) para refazer o que ela fazia nessas rotas e nas de CNPJ/CEP e estrutura. "termos" — "Termos de conformidade": por parceira, data do aceite e vencimento (campos TERMOSEM e TERMOSVENC da empresa), situação (em dia, vencendo em 30 dias, vencido, nunca aceito) e a ação de definir a data de vencimento; o aceite em si é feito pela parceira no Portal. "parametros" — os parâmetros do escritório (D.PARAMS, D.param, D.definirParam), cada um com rótulo, explicação e valor atual ou "não definido"; as automações como chaves liga/desliga, cada uma dizendo exatamente o que passa a gravar sozinha no Bitrix24. "auditoria" — a tabela auditoria com filtros (período, pessoa, ação), paginação e exportação; só leitura. "estrutura" — conferência do Bitrix24: funis e etapas esperados (crm/estrutura.js) contra os reais (ctx.bx.dic), campos, pastas do Drive; mostra o que confere e o que falta. "consultas" — CNPJ e CEP pela BrasilAPI (host fixo brasilapi.com.br, só dígitos validados, tempo limite, erro tratado). "conexoes" — situação de cada integração (Bitrix24, WhatsApp/IAs, Asaas, diários de justiça, agenda Google/Outlook, IA de minutas): conectado ou não, o que falta e o que funciona à mão enquanto isso.',
      'No modo de exemplo, colaboradores e auditoria mostram os dados de exemplo (ctx.db e ctx.bx já são os de exemplo); a consulta de CNPJ/CEP pode ser de verdade (é só leitura pública), mas nos testes simule a rede.',
    ],
  },
}

const construir = (chave) => {
  const m = MODULOS[chave]
  return COMUM + [
    'SUA TELA — módulo "' + chave + '". Rótulo: ' + chave + '. Páginas do PDF: ' + m.paginas + '. Portas: ' + m.porta + '–' + (m.porta + 4) + '.',
    'Arquivos seus: ' + m.arquivos.join(', ') + '.',
    'Persona para conferir a tela: ' + m.persona + '.',
    '',
  ].concat(m.texto).join('\n')
}

const revisar = (chave, relato) => {
  const m = MODULOS[chave]
  return COMUM + [
    'SUA PARTE: REVISAR e CONSERTAR o módulo "' + chave + '", que outro agente acabou de escrever. Rótulo: ' + chave + '-revisao. Páginas do PDF: ' + m.paginas + '. Portas: ' + (m.porta + 5) + '–' + (m.porta + 9) + '.',
    'Pode editar só os arquivos do módulo: ' + m.arquivos.join(', ') + '. Acrescente testes; nunca apague nem afrouxe um teste para passar.',
    'Persona para conferir a tela: ' + m.persona + '.',
    '',
    'O que o módulo deveria fazer (o mesmo roteiro que o autor recebeu):',
  ].concat(m.texto).concat([
    '',
    'Você não escreveu esse código. Leia o contrato, a página do PDF, depois os arquivos do módulo inteiros, com olho de quem quer achar defeito. Depois:',
    'Seja objetivo: uns 40 minutos de trabalho efetivo, priorizando defeito grave (segurança, botão que não funciona, tela diferente do PDF). A "ordem de trabalho" acima é a de quem constrói; a sua é a lista abaixo.',
    '1. Fidelidade: tire as imagens (1500 e 1070 de largura; persona principal; um perfil com menos acesso; e --real para a tela vazia) e compare com a página do PDF bloco a bloco. Liste o que falta ou destoa e conserte. Rótulo errado, bloco fora de ordem, coluna faltando, botão do PDF que não existe na tela: tudo é defeito.',
    '2. Cada botão: percorra a lista "botoes" do relato do autor e a página do PDF. Para cada controle: funciona de verdade? Grava o que diz (confira no Bitrix de mentira e no banco)? Ou está marcado como não conectado com motivo e alternativa? Botão morto, sucesso fingido ou dado de exemplo escrito na tela é defeito grave. O roteiro crm/testes/' + chave + '.navegador.js tem de exercitar todos — complete o que faltar.',
    '3. Segurança, com teste para cada item: toda rota com a regra de acesso certa (tente cada rota com cada um dos 6 perfis e sem perfil — teste guiado por tabela); "proprios" (outro advogado/comercial não lê nem altera por id direto); validação de entrada (id negativo, texto, array, objeto, __proto__, data impossível, texto gigante, lista fora dos valores); arquivos (PDF falso, base64 inválido, tamanho, arquivo de outro caso → 404); GET que altera estado; injeção de HTML — ponha <img src=x onerror=alert(1)> e "><script>alert(1)</script> em nome de cliente, título, texto de comentário e nome de arquivo no Bitrix de mentira e confira no navegador que aparece como texto e nenhum diálogo dispara; link montado com dado (href só com DX.rota, wa.me só com dígitos, mailto com encodeURIComponent).',
    '4. Regras de negócio do roteiro acima: releia cada frase e confira que existe e tem teste. Mensagem que vai para a parceira é só a que deve ir. Automação só roda com o parâmetro ligado e é idempotente.',
    '5. Robustez: falha do Bitrix24 no meio (t.f.falhar) → mensagem clara e nada pela metade sem aviso; tela com dados vazios; números com divisão por zero; datas na virada do dia em Brasília; duplo clique.',
    '6. Desempenho: o teste que trava o número de chamadas ao Bitrix24 existe e é verdadeiro? Há chamada por item escondida em laço?',
    'No relato: "achados" com gravidade (crítico, alto, médio, baixo), onde, e se foi consertado; "botoes" atualizado; "imagens" com os caminhos finais. Termine com os testes e o roteiro do navegador do módulo passando, e rode a suíte inteira (node --test crm/testes/*.test.js).',
    '',
    'Relato do autor:',
    JSON.stringify(relato || { resumo: 'o autor não terminou: complete o módulo conforme o roteiro acima' }).slice(0, 14000),
  ]).join('\n')
}

const escolhidos = (args && args.modulos) || Object.keys(MODULOS)
const desconhecidos = escolhidos.filter((c) => !MODULOS[c])
if (desconhecidos.length) throw new Error('módulo desconhecido: ' + desconhecidos.join(', '))
// modo: 'construir' (só a construção), 'revisar' (só a revisão; args.relatos = { módulo: relato do autor }) ou 'ambos' (padrão)
const modo = (args && args.modo) || 'ambos'
const relatos = (args && args.relatos) || {}
const semRelato = { resumo: 'relato do autor não disponível: o módulo foi construído numa etapa anterior; leia o código, os testes e o roteiro do navegador' }

// args.modelo: modelo dos agentes (por exemplo 'opus'); sem ele, vale o modelo da sessão.
// args.retomar: true (todos) ou lista de módulos que já têm arquivos parciais no disco, deixados por um agente interrompido.
const opModelo = args && args.modelo ? { model: args.modelo } : {}
const retomados = args && args.retomar === true ? escolhidos : (args && Array.isArray(args.retomar) ? args.retomar : [])
const RETOMADA = '\n\nRETOMADA — LEIA ANTES DE TUDO: um agente anterior começou este módulo e foi interrompido no meio (limite de uso). Pode haver arquivos deste módulo já escritos, completos ou pela metade, em crm/modulos, crm/public/telas, crm/testes e crm/demo. NÃO recomece do zero: 1) liste e leia o que existe dos SEUS arquivos; 2) rode os testes que já existirem do módulo; 3) aproveite o que está bom, corrija o que estiver quebrado ou incompleto e escreva o que falta (rotas, tela, testes do servidor, roteiro do navegador, dados de exemplo), até cumprir todos os critérios de pronto. Se um arquivo seu estiver truncado ou com erro de sintaxe (node --check), conserte-o primeiro: enquanto ele não carregar, o servidor inteiro não sobe.'
const construirUm = (chave) => agent(construir(chave) + (retomados.includes(chave) ? RETOMADA : ''), { label: 'construir: ' + chave, phase: 'Construir', schema: RELATO, ...opModelo })
const revisarUm = (relato, chave) => agent(revisar(chave, relato), { label: 'revisar: ' + chave, phase: 'Revisar', schema: RELATO, ...opModelo })
  .then((revisao) => ({ modulo: chave, construcao: relato, revisao }))

let resultados
if (modo === 'construir') resultados = await pipeline(escolhidos, (chave) => construirUm(chave).then((relato) => ({ modulo: chave, construcao: relato, revisao: null })))
else if (modo === 'revisar') resultados = await pipeline(escolhidos, (chave) => revisarUm(relatos[chave] || { resumo: `O relato completo do autor (e das etapas seguintes) está no arquivo ${RASC}/relatos/${chave}.json: leia-o antes de começar. Se o arquivo não existir, leia o código, os testes e o roteiro do navegador do módulo.` }, chave))
else resultados = await pipeline(escolhidos, construirUm, revisarUm)

// O retorno vai enxuto para o orquestrador; os relatos completos ficam no journal.jsonl do workflow.
const corta = (lista, n, tam) => (Array.isArray(lista) ? lista : []).slice(0, n).map((x) => String(x).slice(0, tam))
const enxuto = (r) => r ? {
  resumo: String(r.resumo || '').slice(0, 500),
  testes: r.testes, navegador: r.navegador,
  desvios: corta(r.desvios, 6, 240), pedidos: corta(r.pedidos, 10, 400), pendencias: corta(r.pendencias, 10, 300), achados: corta(r.achados, 14, 260),
  imagens: corta(r.imagens, 8, 200),
} : null
return resultados.map((r, i) => r && (r.construcao || r.revisao) ? { modulo: r.modulo, construcao: r.construcao ? { resumo: String(r.construcao.resumo || '').slice(0, 400), testes: r.construcao.testes, navegador: r.construcao.navegador, pedidos: corta(r.construcao.pedidos, 10, 400), pendencias: corta(r.construcao.pendencias, 8, 300), desvios: corta(r.construcao.desvios, 6, 240) } : null, revisao: enxuto(r.revisao) } : { modulo: escolhidos[i], falhou: true })
