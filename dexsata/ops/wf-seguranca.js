export const meta = {
  name: 'crm-seguranca-fundacao',
  description: 'Revisão de segurança da fundação do CRM DEXSATA: procura por dimensão, correção só com teste que prova o defeito, conferência do conjunto',
  phases: [
    { title: 'Procurar', detail: 'um agente por dimensão, só leitura' },
    { title: 'Corrigir', detail: 'um agente por área de arquivos; cada achado é refutado ou provado por teste antes de corrigir' },
    { title: 'Conferir', detail: 'suíte inteira e todos os roteiros de navegador' },
  ],
}

const RASC = '/tmp/claude-0/s/111833730562/scratchpad'
const APP = '/home/user/contas/dexsata'
const REGRAS = [
  'Contexto: CRM DEXSATA, app Node sem dependências (CommonJS, node:http, node:sqlite, node:test) que abre dentro do Bitrix24 (Vibe) para os colaboradores de um escritório de advocacia; o acesso passa pelo gateway do Vibe, que manda x-vibe-user-id, x-vibe-user-name-encoded e x-vibe-user-role. Código em ' + APP + '/crm; contrato em ' + APP + '/crm/ARQUITETURA.md; mapa de perfis em ' + APP + '/lib/regras.js (MAPA: diretor, coord_tec, coord_adm, financeiro, advogado, comercial, parceira); telas por perfil no PDF /root/.claude/uploads/4d8770eb-a45b-513f-ad54-2aaf86e54f2c/e5a65580-CRM_DEXSATA_-_vs_07_de_dez.pdf (páginas 11 a 25).',
  'Regras fixas: textos de tela em português do Brasil; nunca rode crm/testes/real.js nem nada contra o Bitrix24 de verdade (use o Bitrix24 de mentira dos testes); nenhum segredo (webhook, chave) em arquivo, log ou relato; nada de git commit/push; não mexa em portal/ (o Portal do Parceiro está em produção e só muda com autorização do usuário); o filtro de acesso vem sempre da sessão, nunca de parâmetro do navegador.',
  'Testes: cd ' + APP + ' && node --test crm/testes/*.test.js; roteiros de navegador: node crm/testes/<módulo>.navegador.js e node crm/testes/base.navegador.js.',
  'Já sabido (não relate de novo como defeito, a não ser que ache algo novo): vencimento em dia não útil, multa/juros, percentuais de remuneração e alíquota são decisões do escritório ainda abertas; WhatsApp, Asaas, diários oficiais, agenda, IA de minuta, assinatura eletrônica e leitor de PDF não estão conectados (de propósito, com aviso na tela); o servidor está com acesso OWNER_ONLY no Vibe.',
].join('\n')

const ACHADOS = {
  type: 'object',
  properties: {
    achados: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'curto e único, com o prefixo da dimensão, ex.: id-demo-persona' },
          titulo: { type: 'string' },
          gravidade: { type: 'string', enum: ['critico', 'alto', 'medio', 'baixo'] },
          onde: { type: 'string', description: 'arquivo:linha (um ou mais)' },
          cenario: { type: 'string', description: 'quem faz o quê, com que entrada, e o que acontece de errado' },
          area: { type: 'string', description: 'navegador (base.js, base.css, index.html, crm/testes/navegador.js) | dominio (crm/dominio*, lib/regras.js) | nucleo (server.js, bitrix.js, banco.js, bitrix-falso.js, demo.js, estrutura.js) | modulos (crm/modulos/*, crm/public/telas/*) | decisao (depende de regra do escritório)' },
          prova: { type: 'string', description: 'o teste que mostra o defeito (falha hoje, passa depois)' },
          correcao: { type: 'string' },
        },
        required: ['id', 'titulo', 'gravidade', 'onde', 'cenario', 'area', 'prova', 'correcao'],
      },
    },
  },
  required: ['achados'],
}
const FEITO = {
  type: 'object',
  properties: {
    resumo: { type: 'string' },
    corrigidos: { type: 'array', items: { type: 'string' }, description: 'id: o que mudou, arquivos e o teste que prende' },
    refutados: { type: 'array', items: { type: 'string' }, description: 'id: por que não é defeito (o que você conferiu)' },
    decisoes: { type: 'array', items: { type: 'string' }, description: 'id: a pergunta a fazer ao escritório' },
    pendentes: { type: 'array', items: { type: 'string' }, description: 'id: defeito real que ficou sem correção, e por quê' },
    testes: { type: 'object', properties: { passaram: { type: 'integer' }, falharam: { type: 'integer' } }, required: ['passaram', 'falharam'] },
  },
  required: ['resumo', 'corrigidos', 'refutados', 'decisoes', 'pendentes', 'testes'],
}

const DIMENSOES = [
  { chave: 'identidade', texto: 'IDENTIDADE, SESSÃO E MODO DE EXEMPLO. Como o servidor decide quem é a pessoa (cabeçalhos do gateway: id numérico, nome codificado, papel ADMIN/MEMBER; visitante net_…; ADMIN sem perfil vira diretor; membro sem perfil). O modo de exemplo (X-DX-Demo, X-DX-Persona, X-DX-Como; na URL ?demo=1&persona=&como=) só para quem é diretor de verdade? Um não diretor consegue ver como outro perfil, ler dados reais com a identidade de outro, ou gravar no Bitrix24 real a partir do exemplo? O exemplo e o real nunca se misturam (banco, cache, selos, rotinas)? Pedidos que mudam estado exigem o cabeçalho X-DX (defesa contra CSRF) em TODAS as rotas, inclusive envio de arquivo; algum GET muda estado? CORS, Origin, cabeçalhos de segurança (CSP sem inline, frame-ancestors para o Bitrix24, nosniff, Referrer-Policy) em todas as respostas, inclusive erro e arquivo.' },
  { chave: 'perfis', texto: 'MAPA DE PERFIS E FILTROS. Confira lib/regras.js (MAPA) contra o PDF, página a página (11 a 25): cada perfil vê e faz só o que a página dele mostra. Menor privilégio: perfil com nível maior do que a tela pede é defeito. Caso conhecido para decidir: o comercial tem prazos "ver" e assim abre #prazo/<id> de um caso do funil Indicações e vê os documentos — o PDF (páginas 17 e 18) dá ao comercial só o funil trabalhista e o follow-up; proponha o ajuste certo (por exemplo: o "ver" do comercial vale só para casos do funil Trabalhista) e diga se precisa de decisão. Confira também: "proprios" aplicado em TODA leitura por id, lista, contagem, selo, exportação e busca (um advogado não descobre nem conta casos de outro); selos e avisos não vazam números de outros; troca de perfil só pela diretoria, com auditoria; a diretoria não consegue tirar o último diretor; perfil "parceira" não entra no CRM.' },
  { chave: 'saida', texto: 'SAÍDA, INJEÇÃO E ARQUIVOS. Os ajudantes de tela de crm/public/base.js (DX.ui, montagem de HTML, tabelas, colunas, modais, conversa, toasts): todo dado vindo do servidor sai escapado? Procure innerHTML/insertAdjacentHTML/outerHTML com dado e href/src montados com dado (só DX.rota, wa.me só com dígitos, mailto com encodeURIComponent, nada de javascript:). No servidor: SQL sempre com parâmetros; nomes de arquivo no Content-Disposition (aspas, quebra de linha, filename*); exportações CSV/Excel com injeção de fórmula (=, +, -, @, tab, CR no começo da célula); zip de documentos (nomes com ../, barras, tamanho total); servir arquivos estáticos sem atravessar pasta (../, %2e%2e, barra invertida); corpo JSON com __proto__/constructor; limite de tamanho do corpo e do upload; expressões regulares lentas com entrada do usuário; tipos e conteúdo de upload (PDF falso, base64 inválido).' },
  { chave: 'segredos', texto: 'SEGREDOS, ERROS, DISPONIBILIDADE E INTEGRAÇÕES. O webhook do Bitrix24 e a chave do app nunca aparecem em resposta, mensagem de erro, log, relato de auditoria ou página (confira as mensagens de erro de crm/bitrix.js e do servidor, inclusive em falha de rede, HTTP 500 e JSON inválido). Mensagens de erro ao navegador sem detalhe interno (pilha, SQL, URL). Logs sem dado pessoal desnecessário (CPF, telefone). Chamadas de saída: BrasilAPI e outras com entrada limpa (CEP só dígitos, CNPJ só dígitos), tempo limite e sem seguir redirecionamento para endereço interno. Disponibilidade: rotas caras (listas que paginam até 3000, zip de documentos, exportações, painéis) com limite, sem laço de chamada por item, e sem que um pedido trave o servidor; tempo limite nas chamadas ao Bitrix24. Rotinas automáticas: rodam com que identidade, são idempotentes, falham sem derrubar o servidor e registram o que fizeram. Banco: caminho e permissões em ' + '/opt/data/dexsata' + ', nada sensível fora dele.' },
]

phase('Procurar')
const procurar = (d) => agent([
  REGRAS, '',
  'Tarefa: revisão de segurança, SÓ LEITURA (não altere arquivo do projeto; rascunho só em ' + RASC + '/seg-' + d.chave + '/). Dimensão: ' + d.texto,
  'Leia o código de verdade (abra os arquivos e as linhas), e quando der, prove rodando: um teste rápido no seu rascunho que monte o servidor como os testes fazem (crm/testes/ajuda*.js ou o que os testes usam) e mostre o defeito. Relate só o que você viu no código ou provou; nada de "pode ser" genérico. Para cada achado: gravidade, onde (arquivo:linha), cenário concreto, a prova (o teste que falha hoje) e a correção. Pedidos que dependem de regra do escritório vão com area "decisao".',
].join('\n'), { label: 'procurar: ' + d.chave, phase: 'Procurar', schema: ACHADOS }).then((r) => ({ dim: d.chave, achados: (r && r.achados) || [] }))

const encontrados = (await parallel(DIMENSOES.map((d) => () => procurar(d)))).filter(Boolean)
const todos = []
const vistos = new Set()
for (const e of encontrados) for (const a of e.achados) {
  const chave = String(a.onde || '').split(/[,;]/)[0].trim() + '|' + String(a.titulo || '').toLowerCase().slice(0, 40)
  if (vistos.has(chave)) continue
  vistos.add(chave)
  todos.push({ ...a, dim: e.dim })
}
const areaDe = (a) => {
  const s = String(a.area || '').toLowerCase()
  if (s.startsWith('decis')) return 'decisao'
  if (s.startsWith('naveg')) return 'navegador'
  if (s.startsWith('domin')) return 'dominio'
  if (s.startsWith('modul')) return 'modulos'
  return 'nucleo'
}
// a decisão vai para quem cuida do arquivo: ele só aplica ajuste seguro de menor privilégio e devolve a pergunta
const areaDoArquivo = (onde) => {
  const s = String(onde || '')
  if (/crm\/modulos\/|crm\/public\/telas\//.test(s)) return 'modulos'
  if (/crm\/dominio|lib\/regras/.test(s)) return 'dominio'
  if (/crm\/public\/(base|index)|testes\/navegador\.js/.test(s)) return 'navegador'
  return 'nucleo'
}
const porArea = {}
const decisoesAchadas = []
for (const a of todos) {
  let area = areaDe(a)
  if (area === 'decisao') { decisoesAchadas.push(a); area = areaDoArquivo(a.onde); a.decisao = true }
  ;(porArea[area] = porArea[area] || []).push(a)
}
log(`achados: ${todos.length} (${Object.entries(porArea).map(([k, v]) => k + ' ' + v.length).join(' · ') || 'nenhum'}; ${decisoesAchadas.length} dependem do escritório)`)

const DONOS = {
  navegador: 'crm/public/base.js, crm/public/base.css, crm/public/index.html e crm/testes/navegador.js (com base.test.js e base.navegador.js)',
  dominio: 'crm/dominio/*.js, crm/dominio.js e lib/regras.js (com os testes dominio-*.test.js e regras)',
  nucleo: 'crm/server.js, crm/bitrix.js, crm/banco.js, crm/bitrix-falso.js, crm/demo.js e crm/estrutura.js (com nucleo, bitrix, banco e demo .test.js)',
  modulos: 'crm/modulos/*.js, crm/public/telas/*.js e os testes de módulo (crm/testes/<módulo>.test.js e .navegador.js)',
}
const corrigir = (area) => agent([
  REGRAS, '',
  `Tarefa: tratar os achados de segurança da área "${area}". Você só escreve em: ${DONOS[area]}. Outro agente pode estar mexendo em outra área ao mesmo tempo: não toque nos arquivos dele; se a correção pedir mudança fora da sua área, deixe compatível e diga em pendentes o que falta lá.`,
  'Achado com "decisao": true depende de regra do escritório: só aplique ajuste seguro de menor privilégio que não tire do perfil nada que o PDF lhe dá, e devolva a pergunta em decisoes.',
  'Se a suíte falhar num arquivo fora da sua área, pode ser a edição em andamento do outro agente: espere um minuto e rode de novo antes de concluir; não conserte o que é dele.',
  'Quem achou pode ter errado. Para CADA achado: (1) confira no código e tente refutar; (2) se for real, escreva primeiro o teste que falha hoje, depois corrija com a menor mudança que resolve de verdade, e veja o teste passar; (3) se depender de regra do escritório, não decida: escreva a pergunta em decisoes (e, se houver um ajuste seguro de menor privilégio que não muda o que o PDF dá ao perfil, faça). Não afrouxe nem apague teste existente para passar. Mudança de contrato vai também para o ARQUITETURA.md (se a área for a sua ou se não houver outro agente nele; senão, diga em pendentes).',
  'No fim, rode os testes da área e a suíte inteira, e os roteiros de navegador que a mudança pode afetar.',
  '', 'Achados:', JSON.stringify(porArea[area], null, 1).slice(0, 24000),
].join('\n'), { label: 'corrigir: ' + area, phase: 'Corrigir', schema: FEITO }).then((r) => ({ area, ...(r || { resumo: 'sem retorno', corrigidos: [], refutados: [], decisoes: [], pendentes: porArea[area].map((a) => a.id + ': agente sem retorno'), testes: { passaram: 0, falharam: 0 } }) }))

phase('Corrigir')
const areas = ['nucleo', 'dominio', 'navegador', 'modulos'].filter((a) => (porArea[a] || []).length)
const correcoes = (await parallel(areas.map((a) => () => corrigir(a)))).filter(Boolean)

phase('Conferir')
const conferencia = areas.length ? await agent([
  REGRAS, '',
  'Tarefa: conferir o conjunto depois das correções de segurança. 1) Rode a suíte inteira. 2) Rode TODOS os roteiros de navegador (ls crm/testes/*.navegador.js; rode cada um). 3) Para cada falha, ache a causa (as mudanças desta rodada estão abaixo) e conserte no lugar certo com o menor ajuste, sem desfazer a proteção; teste que só fixava comportamento antigo que mudou de propósito pode ser atualizado, dizendo por quê. 4) Repita até tudo passar. Relate as contagens finais.',
  '', 'Mudanças desta rodada:', JSON.stringify(correcoes.map((c) => ({ area: c.area, corrigidos: c.corrigidos, pendentes: c.pendentes })), null, 1).slice(0, 16000),
].join('\n'), { label: 'conferir o conjunto', phase: 'Conferir', schema: FEITO }) : null

return {
  achados: todos.map((a) => ({ id: a.id, dim: a.dim, gravidade: a.gravidade, area: a.decisao ? 'decisao/' + areaDoArquivo(a.onde) : areaDe(a), titulo: String(a.titulo).slice(0, 200), onde: String(a.onde).slice(0, 160) })),
  decisoes: decisoesAchadas.map((a) => ({ id: a.id, titulo: a.titulo, cenario: String(a.cenario).slice(0, 500), correcao: String(a.correcao).slice(0, 400) })),
  correcoes: correcoes.map((c) => ({ area: c.area, resumo: String(c.resumo || '').slice(0, 800), corrigidos: c.corrigidos, refutados: c.refutados, decisoes: c.decisoes, pendentes: c.pendentes, testes: c.testes })),
  conferencia: conferencia ? { resumo: String(conferencia.resumo || '').slice(0, 1500), corrigidos: conferencia.corrigidos, pendentes: conferencia.pendentes, testes: conferencia.testes } : null,
}
