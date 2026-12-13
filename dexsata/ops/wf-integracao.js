export const meta = {
  name: 'crm-integracao',
  description: 'Tria e aplica os pedidos que os agentes das telas deixaram para a fundação do CRM DEXSATA e confere o conjunto',
  phases: [
    { title: 'Triagem', detail: 'cada pedido conferido contra o código: já feito, fazer agora, decisão do escritório, integração externa' },
    { title: 'Fundação', detail: 'um agente por área da fundação, sem dois no mesmo arquivo' },
    { title: 'Módulos', detail: 'cada módulo adota o que a fundação passou a oferecer' },
    { title: 'Conferir', detail: 'suíte inteira e todos os roteiros de navegador; conserta o que quebrou' },
  ],
}

const RASC = '/tmp/claude-0/s/111833730562/scratchpad'
const APP = '/home/user/contas/dexsata'
const REGRAS = [
  'Contexto: CRM DEXSATA, app Node sem dependências (CommonJS, node:http, node:sqlite, node:test) que abre dentro do Bitrix24 (Vibe) para os colaboradores de um escritório de advocacia. Código em ' + APP + '/crm; contrato em ' + APP + '/crm/ARQUITETURA.md (leia as seções que tocar); regras de negócio em ' + APP + '/lib/regras.js; telas por perfil no PDF /root/.claude/uploads/4d8770eb-a45b-513f-ad54-2aaf86e54f2c/e5a65580-CRM_DEXSATA_-_vs_07_de_dez.pdf (páginas 11 a 25).',
  'Regras fixas: textos de tela em português do Brasil; nunca rode crm/testes/real.js nem nada contra o Bitrix24 de verdade (use o Bitrix24 de mentira dos testes); nenhum segredo (webhook, chave) em arquivo, log ou relato; nada de git commit/push (o orquestrador faz); não mexa em portal/ (o Portal do Parceiro está em produção e só muda com autorização do usuário); o filtro de acesso vem sempre da sessão, nunca de parâmetro do navegador.',
  'Testes: cd ' + APP + ' && node --test crm/testes/*.test.js (a suíte inteira tem de terminar sem falha); roteiros de navegador: node crm/testes/<módulo>.navegador.js. Mudança de comportamento leva teste novo; mudança de contrato vai também para o ARQUITETURA.md.',
  'Trabalho em paralelo: outro agente pode estar mexendo, ao mesmo tempo, em arquivos que não são seus. Se a suíte falhar num arquivo que não é seu, confira se é efeito de mudança alheia em andamento (rode de novo daqui a pouco) e não conserte o arquivo alheio: relate em naoFeitos. Quem conserta o conjunto no fim é a etapa Conferir.',
].join('\n')

const ITENS = {
  type: 'object',
  properties: {
    itens: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'curto e único, ex.: nav-menu-acervo' },
          pedido: { type: 'string', description: 'o pedido em uma ou duas frases, juntando os repetidos' },
          origem: { type: 'array', items: { type: 'string' }, description: 'quem pediu (etapa/módulo)' },
          decisao: { type: 'string', enum: ['feito', 'fazer', 'decisao', 'externo', 'recusar'] },
          area: { type: 'string', description: "para 'fazer': navegador (base.js, base.css, index.html, crm/testes/navegador.js) | dominio (crm/dominio/*, crm/dominio.js, lib/regras.js) | nucleo (server.js, bitrix.js, banco.js, bitrix-falso.js, demo.js, estrutura.js) | contrato (só ARQUITETURA.md) | modulo:<nome>" },
          como: { type: 'string', description: "para 'fazer': o que mudar, em que arquivo, e quais módulos devem adotar depois; para os outros: por quê" },
        },
        required: ['id', 'pedido', 'origem', 'decisao', 'area', 'como'],
      },
    },
  },
  required: ['itens'],
}
const FEITO = {
  type: 'object',
  properties: {
    resumo: { type: 'string' },
    feitos: { type: 'array', items: { type: 'string' }, description: 'id do item: o que foi feito, arquivos e testes' },
    naoFeitos: { type: 'array', items: { type: 'string' }, description: 'id do item: por que não' },
    adotar: { type: 'array', items: { type: 'string' }, description: 'módulo: o que ele deve passar a usar da fundação (para a etapa Módulos)' },
    testes: { type: 'object', properties: { passaram: { type: 'integer' }, falharam: { type: 'integer' } }, required: ['passaram', 'falharam'] },
  },
  required: ['resumo', 'feitos', 'naoFeitos', 'adotar', 'testes'],
}

phase('Triagem')
const triagem = await agent([
  REGRAS, '',
  'Tarefa: triagem dos pedidos e pendências que os agentes de construção e revisão deixaram. Estão em ' + RASC + '/pedidos-agentes.json (um registro por agente, com pedidos e pendências). Muitos se repetem, muitos já foram atendidos depois (por exemplo: o isolamento de crm/testes/nucleo.test.js, a linha "a lista passou de 1 itens" da sonda, o teste de dominio-operacoes da linha 635, o crm/demo.js que já existe).',
  'Para CADA pedido: confira no código atual se ainda vale (abra o arquivo e a linha citados). Junte os repetidos num item só. Classifique:',
  "- feito: já atendido no código de hoje (diga onde);",
  "- fazer: melhora real que cabe agora, sem decisão de negócio e sem integração de fora (APIs que faltam na fundação, exportações, documentação do contrato, defeitos, testes frágeis, item de menu, tipo de arquivo, etc.). Diga a área e o como, com precisão;",
  "- decisao: depende de regra de negócio do escritório (prazos, multa/juros, vencimento em dia não útil, quem vê o quê além do mapa de perfis, parâmetros a definir) — descreva a pergunta a fazer ao escritório;",
  "- externo: depende de integração que não existe (WhatsApp, Asaas, assinatura eletrônica, captura dos diários, agenda Google/Outlook, IA de minuta, leitor de PDF, preencher Word) ou do Portal do Parceiro;",
  "- recusar: pedido que piora segurança, foge do contrato sem ganho, ou não se sustenta — diga por quê.",
  'Inclua também, como itens, problemas que você encontrar ao conferir (com a mesma classificação). Não altere nenhum arquivo nesta etapa.',
].join('\n'), { label: 'triagem dos pedidos', phase: 'Triagem', schema: ITENS })

const itens = (triagem && triagem.itens) || []
const fazer = itens.filter((i) => i.decisao === 'fazer')
const areaDe = (i) => String(i.area || '').trim().toLowerCase()
const FUND = ['navegador', 'dominio', 'nucleo', 'contrato']
const porArea = (a) => fazer.filter((i) => areaDe(i) === a)
const fundacao = FUND.filter((a) => porArea(a).length)
log(`triagem: ${itens.length} itens · fazer ${fazer.length} · feito ${itens.filter((i) => i.decisao === 'feito').length} · decisão ${itens.filter((i) => i.decisao === 'decisao').length} · externo ${itens.filter((i) => i.decisao === 'externo').length} · recusar ${itens.filter((i) => i.decisao === 'recusar').length}`)
const outros = fazer.filter((i) => !FUND.includes(areaDe(i)) && !areaDe(i).startsWith('modulo:'))
if (outros.length) log(`itens 'fazer' sem área conhecida (vão para o núcleo): ${outros.map((i) => i.id).join(', ')}`)

const DONOS = {
  navegador: 'crm/public/base.js, crm/public/base.css, crm/public/index.html e crm/testes/navegador.js (com crm/testes/base.test.js e crm/testes/base.navegador.js)',
  dominio: 'crm/dominio/*.js, crm/dominio.js e lib/regras.js (com os testes dominio-*.test.js)',
  nucleo: 'crm/server.js, crm/bitrix.js, crm/banco.js, crm/bitrix-falso.js, crm/demo.js e crm/estrutura.js (com nucleo, bitrix, banco e demo .test.js)',
  contrato: 'crm/ARQUITETURA.md (só documentação: registre o que o código de hoje faz e não está escrito)',
}
const fazArea = (a) => {
  const lista = porArea(a).concat(a === 'nucleo' ? outros : [])
  return agent([
    REGRAS, '',
    `Tarefa: aplicar na área "${a}" da fundação os itens abaixo. Você só escreve em: ${DONOS[a]}. Outros agentes estão mexendo nas outras áreas ao mesmo tempo: não toque nos arquivos deles, nem nos módulos (crm/modulos, crm/public/telas, crm/demo, testes de módulo). Mudança que obrigue um módulo a mudar: mantenha compatível (o que o módulo usa hoje continua funcionando) e diga em "adotar" o que ele deve passar a usar.`,
    'Para cada item: confira de novo no código, faça a mudança, escreva o teste que a prende, e rode os testes da área. No fim rode a suíte inteira. Se um item não fizer sentido ao olhar de perto, não faça e explique em naoFeitos.',
    '', 'Itens:', JSON.stringify(lista, null, 1),
  ].join('\n'), { label: 'fundação: ' + a, phase: 'Fundação', schema: FEITO }).then((r) => ({ area: a, itens: lista.map((i) => i.id), ...(r || { resumo: 'sem retorno', feitos: [], naoFeitos: lista.map((i) => i.id + ': agente sem retorno'), adotar: [], testes: { passaram: 0, falharam: 0 } }) }))
}
phase('Fundação')
const feitosFund = (await parallel(fundacao.map((a) => () => fazArea(a)))).filter(Boolean)

// Barreira: os módulos só adotam o que a fundação já entregou.
const adotarPorModulo = {}
for (const r of feitosFund) for (const linha of r.adotar || []) {
  const m = /^\s*([a-z]+)\s*[:\-—]/.exec(String(linha))
  if (m) (adotarPorModulo[m[1]] = adotarPorModulo[m[1]] || []).push(String(linha))
}
for (const i of fazer) if (areaDe(i).startsWith('modulo:')) {
  const m = areaDe(i).slice(7).trim()
  ;(adotarPorModulo[m] = adotarPorModulo[m] || []).push(`${i.id}: ${i.pedido} — ${i.como}`)
}
const modulos = Object.keys(adotarPorModulo)
log(`módulos que adotam ou mudam: ${modulos.join(', ') || 'nenhum'}`)
// Lotes de até 3 módulos por agente: menos releitura da fundação, arquivos ainda disjuntos entre agentes.
const lotes = []
for (let i = 0; i < modulos.length; i += 3) lotes.push(modulos.slice(i, i + 3))
phase('Módulos')
const feitosMod = await pipeline(lotes, (lote) => agent([
  REGRAS, '',
  `Tarefa: nos módulos ${lote.map((m) => '"' + m + '"').join(', ')} (para cada módulo m: crm/modulos/m.js, crm/public/telas/m.js, crm/demo/m.js se existir, crm/testes/m.test.js e crm/testes/m.navegador.js — e só esses arquivos), aplique o que está abaixo: adotar o que a fundação passou a oferecer (tirando cópias locais que ficaram redundantes) e os itens do próprio módulo. Não mude a aparência nem o comportamento que o usuário vê, a não ser que o item peça. Rode os testes e o roteiro de navegador de cada módulo e, no fim, a suíte inteira. Em "feitos", "naoFeitos" e "adotar", comece cada linha com o nome do módulo.`,
  '', 'O que fazer, por módulo:', JSON.stringify(Object.fromEntries(lote.map((m) => [m, adotarPorModulo[m]])), null, 1),
  '', 'O que a fundação fez nesta rodada (para saber o que existe agora):', JSON.stringify(feitosFund.map((r) => ({ area: r.area, feitos: r.feitos })), null, 1).slice(0, 12000),
].join('\n'), { label: 'módulos: ' + lote.join(', '), phase: 'Módulos', schema: FEITO }).then((r) => ({ modulo: lote.join(', '), ...(r || {}) })))

phase('Conferir')
const conferencia = await agent([
  REGRAS, '',
  'Tarefa: conferir o conjunto depois da integração. 1) Rode a suíte inteira (node --test crm/testes/*.test.js). 2) Rode TODOS os roteiros de navegador (ls crm/testes/*.navegador.js; rode cada um com node). 3) Para cada falha: ache a causa (o que mudou nesta rodada está abaixo) e conserte no lugar certo, com o menor ajuste; teste que só fixava comportamento antigo que mudou de propósito pode ser atualizado, dizendo por quê. 4) Repita até tudo passar. Relate as contagens finais de cada arquivo e roteiro.',
  '', 'Mudanças desta rodada:', JSON.stringify({ fundacao: feitosFund.map((r) => ({ area: r.area, feitos: r.feitos })), modulos: (feitosMod || []).filter(Boolean).map((r) => ({ modulo: r.modulo, feitos: r.feitos })) }, null, 1).slice(0, 16000),
].join('\n'), { label: 'conferir o conjunto', phase: 'Conferir', schema: FEITO })

return {
  triagem: itens.map((i) => ({ id: i.id, decisao: i.decisao, area: i.area, pedido: String(i.pedido).slice(0, 220), como: String(i.como).slice(0, 300) })),
  fundacao: feitosFund.map((r) => ({ area: r.area, resumo: String(r.resumo || '').slice(0, 600), naoFeitos: r.naoFeitos, testes: r.testes })),
  modulos: (feitosMod || []).filter(Boolean).map((r) => ({ modulo: r.modulo, resumo: String(r.resumo || '').slice(0, 400), naoFeitos: r.naoFeitos, testes: r.testes })),
  conferencia: conferencia ? { resumo: String(conferencia.resumo || '').slice(0, 1500), feitos: conferencia.feitos, testes: conferencia.testes } : null,
}
