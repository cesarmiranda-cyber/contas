export const meta = {
  name: 'crm-fechamento',
  description: 'CRM DEXSATA: fecha as pontas deixadas pelas revisões (registro do 503 do prazo, regra do funil, limpeza de texto, aviso de corte, pedidos pequenos, datas do exemplo e relógio falso nos roteiros) e confere com olhar independente',
  phases: [
    { title: 'Fechar', detail: 'dois agentes em sequência, item a item, com teste que falha antes' },
    { title: 'Conferir', detail: 'outro agente tenta derrubar as mudanças e roda tudo' },
  ],
}

const APP = '/home/user/contas/dexsata'
const REGRAS = [
  'Contexto: CRM DEXSATA, app Node sem dependências (CommonJS, node:http, node:sqlite, node:test) que abre dentro do Bitrix24 (Vibe). Código em ' + APP + '/crm; contrato em ' + APP + '/crm/ARQUITETURA.md; perfis em ' + APP + '/lib/regras.js; PDF das telas em /root/.claude/uploads/4d8770eb-a45b-513f-ad54-2aaf86e54f2c/e5a65580-CRM_DEXSATA_-_vs_07_de_dez.pdf (páginas 11 a 25).',
  'Regras fixas: textos de tela em português do Brasil; nunca rode crm/testes/real.js nem nada contra o Bitrix24 de verdade; nenhum segredo em arquivo, log ou relato; nada de git commit/push; não mexa em portal/; filtro de acesso sempre da sessão; não afrouxe nem apague teste existente para passar; decisões do escritório (regra de negócio em aberto) não se decidem aqui: só se relatam.',
  'Testes: cd ' + APP + ' && node --test crm/testes/*.test.js; roteiros: node crm/testes/<módulo>.navegador.js (todos: ls crm/testes/*.navegador.js).',
].join('\n')
const FEITO = {
  type: 'object',
  properties: {
    resumo: { type: 'string' },
    corrigidos: { type: 'array', items: { type: 'string' } },
    refutados: { type: 'array', items: { type: 'string' } },
    decisoes: { type: 'array', items: { type: 'string' } },
    pendentes: { type: 'array', items: { type: 'string' } },
    testes: { type: 'object', properties: { passaram: { type: 'integer' }, falharam: { type: 'integer' } }, required: ['passaram', 'falharam'] },
    navegador: { type: 'object', properties: { verificacoes: { type: 'integer' }, falhas: { type: 'integer' } }, required: ['verificacoes', 'falhas'] },
  },
  required: ['resumo', 'corrigidos', 'refutados', 'decisoes', 'pendentes', 'testes', 'navegador'],
}

phase('Fechar')
const fechar = await agent([
  REGRAS, '',
  'Tarefa: fechar as pontas que as revisões deixaram. Para cada item: confira se ainda vale (pode já ter sido feito — então diga em refutados); se vale, escreva primeiro o teste que falha hoje, depois a menor correção, e veja o teste passar. Você é o único agente mexendo no código agora.',
  '1. Registro do prazo do pedido: crm/modulos/pastas.js (catch do acervo de jurisprudências, ~linha 172) e crm/modulos/prazo.js (catch do acervo, ~linha 340) só repassam o erro 499. Quando o prazo do GET passa (503 "O Bitrix24 está demorando"), cada um escreve mais uma linha no console, contra a seção 2 do contrato (uma linha só). Repasse também o erro que é o motivo do sinal do pedido, como /api/selos (crm/server.js) e bitrix.js (dentroDe) fazem.',
  '2. Contrato: documente em crm/ARQUITETURA.md a regra do funil do perfil na base, que entrou na verificação da base (git log -p 88f40ee..HEAD -- crm/dominio): quem tem o módulo de um funil e não o do outro (o comercial: leads sim, indicacoes não) não alcança caso do outro funil por nenhum módulo — D.casos, D.casoPorId, casoConferido ({ caso: d } em followups.criar e em D.ia) e D.anexos.baixar com { modulo: "acordos" }; quem não tem módulo de funil (financeiro) alcança os dois; prazo/histórico usam a mesma regra (funil NULL ou vazio conta como Indicações). Ponha nas seções certas (as linhas ~278, 280, 373-374, 397, 404-405 e 653 foram apontadas), sem repetir o que já está lá, e confira cada frase no código.',
  '3. Índice: a tabela followups do banco é lida por caso (funil, trabalhista, rotina de follow-ups); confira em crm/banco.js se há índice em followups(caso_id) — se não houver, crie com CREATE INDEX IF NOT EXISTS na migração, com teste que confira o índice (PRAGMA index_list) e que um banco antigo abre e ganha o índice.',
  '4. #ia da advogada: a conversa de um caso em que a advogada é a responsável (UF_CRM_DX_ADVOGADO) mas que ainda não tem prazo não aparece na fila de #ia (exemplo de dados: caso 1003, Carla M. Ribeiro). O PDF (página 24 e as conversas das páginas 13 e 19) dá ao advogado as conversas dos casos dele. Ache onde a fila do advogado é montada (crm/modulos/ia.js e/ou D.ia.listar) e faça a fila incluir os casos de que ela é a responsável, sem abrir caso de outra advogada (teste com 905 e 907).',
  '5. Chamados: D.chamados.listar só busca o nome do cliente em casos de Indicações; o chamado ligado a caso Trabalhista fica sem nome de cliente. Corrija (sem chamada por item em laço) e teste.',
  '6. Clique dobrado no servidor em #anuencias: as rotas de mensagem (avisar-parceira, cobrar-comercial, avisar-advogado, responder-chamado — confira os nomes em crm/modulos/anuencias.js) aceitam dois pedidos iguais seguidos e mandam a mesma mensagem duas vezes (à parceira, pelo Portal). Use a mesma trava que os outros módulos usam (naVez ou equivalente da base) e recuse ou ignore o segundo pedido idêntico em sequência curta, com teste de dois pedidos simultâneos.',
  '7. Limpeza de texto: crm/modulos/anuencias.js, dre.js, funil.js e publicacoes.js ainda leem texto com um textoDe local que não tira as marcas de direção (U+202A–U+202E e U+2066–U+2069), ao contrário de D.texto (seção 5 do contrato). Troque pelo D.texto (ou faça o local chamar D.texto), sem mudar limites de tamanho nem o que a pessoa vê; teste em cada módulo com um texto que traz essas marcas. Depois, se a regra passar a valer para todos, escreva-a uma vez na seção geral do contrato.',
  '8. Funil atual nas rotas de prazo: as rotas de prazo que passam só pelo domínio (ciencia, reagendar, revisao-enviar, revisao-validar, revisao-ajuste, GET /api/prazo/revisao, consultar, consulta-responder — confira os nomes em crm/modulos/prazo.js e crm/dominio) conferem só o funil gravado no prazo, não o funil em que o negócio está agora no Bitrix24. Faça-as usar a mesma regra de casoDoPrazo (funil real do negócio) para quem não alcança os dois funis, sem chamada extra ao Bitrix24 para quem alcança os dois; teste com o comercial e um prazo cujo negócio mudou de funil. Se o custo ou o risco for desproporcional, não force: relate em pendentes com o motivo.',
  '9. Aviso de corte em Meus prazos: GET /api/prazos/casos devolve cortado (teto MAX_CASOS), mas a tela de prazos não mostra o aviso. Mostre o aviso como as outras telas fazem (seção 11 do contrato) e confira no roteiro de navegador de prazos.',
  'No fim: suíte inteira e TODOS os roteiros de navegador; relate a soma de verificações e falhas dos roteiros em "navegador".',
].join('\n'), { label: 'fechar as pontas', phase: 'Fechar', schema: FEITO })

const datas = await agent([
  REGRAS, '',
  'Tarefa: deixar os roteiros de navegador e o modo de exemplo firmes em qualquer data. Outro agente acabou de fechar outras pontas no código (veja git diff d469e0b, o ponto de partida do fechamento; o orquestrador pode ter salvo parte em commits) e você é agora o único mexendo nos arquivos. A conferência final rodou os 15 roteiros com uma pré-carga de relógio falso, fora do repositório: /tmp/claude-0/s/111833730562/scratchpad/conj/bin/relogio-falso.js (uso: DX_RELOGIO=<instante ISO> node -r <pré-carga> crm/testes/<módulo>.navegador.js; ela desloca juntos o servidor, o roteiro e o Chromium). Leia-a antes de começar.',
  '10. Relógio falso no repositório: leve esse recurso para dentro de crm/testes/navegador.js (ou um arquivo ao lado, carregado por ele), com a variável DX_RELOGIO, deslocando o servidor, o roteiro e a página do Chromium juntos, como a pré-carga faz (o clock.install do Playwright foi descartado porque volta ao instante da instalação a cada documento). Sem DX_RELOGIO nada muda. Documente o uso numa linha no topo do arquivo e no contrato, onde ele fala dos roteiros.',
  '11. Datas do exemplo: crm/demo.js gera os acordos de modo que, nos primeiros e nos últimos dias de cada mês, faltam estados que a página 20 mostra (parcela recebida aguardando repasse, pílula "recebidas", e outros: em 04/01/2027 e 01/06/2027 o roteiro de acordos dá 12 falhas; também falha no fim do mês). E a parceira "Bom Crédito · nova parceira" da página 21 some de 01 a 11/12/2026 e em 04/01/2027. Ajuste o exemplo para que a vitrine de cada página tenha sempre os estados do PDF em qualquer dia, sem mudar o que ele mostra hoje (14/12/2026) além do necessário; demo.js é compartilhado, então confira depois TODOS os roteiros (executiva, dre e faturas leem os mesmos dados).',
  '12. Notas do gráfico "Entradas × saídas" da DRE em 1070 px (crm/public/telas/dre.js, .dre-meses .dx-g-rn): quando dois meses vizinhos têm resultado entre 1 e 10 mil, a nota tem casa decimal, mede ~39 px e o passo é ~40 px; o roteiro exige 2 px entre notas. Não diminua mais a letra (já está em 10 px). Faça a nota caber sem encostar quando o espaço for curto (por exemplo, sem a casa decimal ou com a forma curta só nesse caso), mantendo o valor completo no título da barra, e confira com a página 22 do PDF.',
  'Prova: para cada item, rode o roteiro afetado com DX_RELOGIO em: 2026-12-14T11:00:00Z, 2026-12-18T21:00:00Z, 2026-12-19T02:50:00Z, 2027-01-01T02:50:00Z (31/12 às 23:50 de Brasília), 2027-01-04T13:00:00Z, 2027-06-01T13:00:00Z e 2027-06-30T13:00:00Z. No fim: suíte inteira e TODOS os roteiros no relógio de verdade e, com DX_RELOGIO, todos os roteiros em 2027-01-04T13:00:00Z e 2027-06-30T13:00:00Z. Rode no máximo 2 roteiros ao mesmo tempo. Relate em "navegador" a soma do relógio de verdade e liste as rodadas com relógio falso em "resumo".',
].join('\n'), { label: 'datas do exemplo e relógio', phase: 'Fechar', schema: FEITO })

phase('Conferir')
const conferir = await agent([
  REGRAS, '',
  'Tarefa: conferência independente das mudanças que dois agentes acabaram de fazer (git diff d469e0b mostra tudo desde o ponto de partida, salvo em commit ou não). Você não as escreveu: tente derrubá-las — teste que passa sem a correção (tire a linha e veja o teste falhar), regra de acesso afrouxada, chamada por item em laço, texto de tela fora do português, contrato que diz o que o código não faz. Conserte o que achar, com teste. Depois rode a suíte inteira e TODOS os roteiros de navegador, e relate as contagens (em "navegador", a soma de verificações e falhas de todos os roteiros).',
  '', 'Relato de quem fechou as pontas:', JSON.stringify(fechar || { resumo: 'sem retorno' }, null, 1).slice(0, 14000),
  '', 'Relato de quem cuidou das datas do exemplo e do relógio:', JSON.stringify(datas || { resumo: 'sem retorno' }, null, 1).slice(0, 10000),
  '', 'Confira também os roteiros com DX_RELOGIO (o recurso novo de crm/testes/navegador.js) em 2027-01-04T13:00:00Z e 2026-12-18T21:00:00Z, no máximo 2 roteiros ao mesmo tempo.',
].join('\n'), { label: 'conferir o fechamento', phase: 'Conferir', schema: FEITO })

return { fechar, datas, conferir }
