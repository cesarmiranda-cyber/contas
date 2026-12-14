export const meta = {
  name: 'crm-revisao-final',
  description: 'CRM DEXSATA: verificação adversarial da base depois da revisão de segurança, revisão de cada uma das 14 telas contra o PDF, contrato e conferência do conjunto',
  phases: [
    { title: 'Verificar base', detail: 'um agente tenta derrubar as correções de segurança da base (núcleo, fila, domínio, casca)' },
    { title: 'Revisar', detail: 'um revisor por tela: fidelidade ao PDF, cada botão, segurança das rotas, regras de negócio' },
    { title: 'Contrato', detail: 'ARQUITETURA.md com as regras novas dos módulos' },
    { title: 'Conferir', detail: 'suíte inteira e todos os roteiros de navegador' },
  ],
}

const RASC = '/tmp/claude-0/s/111833730562/scratchpad'
const APP = '/home/user/contas/dexsata'
const REGRAS = [
  'Contexto: CRM DEXSATA, app Node sem dependências (CommonJS, node:http, node:sqlite, node:test) que abre dentro do Bitrix24 (Vibe) para os colaboradores de um escritório de advocacia. Código em ' + APP + '/crm; contrato em ' + APP + '/crm/ARQUITETURA.md; mapa de perfis em ' + APP + '/lib/regras.js; telas por perfil no PDF /root/.claude/uploads/4d8770eb-a45b-513f-ad54-2aaf86e54f2c/e5a65580-CRM_DEXSATA_-_vs_07_de_dez.pdf (páginas 11 a 25).',
  'Regras fixas: textos de tela em português do Brasil; nunca rode crm/testes/real.js nem nada contra o Bitrix24 de verdade; nenhum segredo em arquivo, log ou relato; nada de git commit/push; não mexa em portal/ (o Portal do Parceiro está em produção e só muda com autorização do usuário); o filtro de acesso vem sempre da sessão, nunca de parâmetro do navegador; não afrouxe nem apague teste existente para passar.',
  'Testes: cd ' + APP + ' && node --test crm/testes/*.test.js; roteiros: node crm/testes/<módulo>.navegador.js e node crm/testes/base.navegador.js. Outros agentes podem estar mexendo em outros arquivos ao mesmo tempo: falha em arquivo que não é seu pode ser edição em andamento — espere um minuto e rode de novo; relate, não conserte o que é do outro.',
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
  },
  required: ['resumo', 'corrigidos', 'refutados', 'decisoes', 'pendentes', 'testes'],
}

const verificarBase = () => agent([
  REGRAS, '',
  'Tarefa: VERIFICAÇÃO ADVERSARIAL das correções de segurança da base que acabaram de entrar (git log -p f998814..88f40ee -- crm/server.js crm/bitrix.js crm/banco.js crm/dominio crm/public/base.js crm/public/base.css lib/regras.js). Você não as escreveu: tente derrubá-las. Pode escrever só nesses arquivos da base e nos testes deles (nucleo, bitrix, banco, dominio-*, base .test.js e base.navegador.js). Os módulos (crm/modulos, crm/public/telas) estão sendo revisados por outros agentes agora: não mexa neles; se achar defeito lá, ponha em pendentes com arquivo:linha.',
  'O que conferir, com prova rodando (teste no rascunho ' + RASC + '/verif-base/ ou teste novo na suíte):',
  '1. Desistência e prazo dos GET (vigiar/api, Bitrix.noPedido com AsyncLocalStorage): um POST nunca é cortado nem herda o sinal de um GET; o contexto de um pedido não vaza para outro (duas requisições simultâneas, rotina rodando no meio); temporizador e ouvinte são limpos sempre (sem vazamento depois de mil pedidos); nada grava pela metade sem aviso; erro 499 nunca chega ao registro nem à resposta de outro.',
  '2. Raias da fila do Bitrix24: no máximo 2 chamadas no ar no total (o limite do Bitrix24 não pode subir); sem impasse (uma raia esperando a outra), sem fome (a rotina e um pedido longo sempre andam), ordem justa; repetição depois de erro 503/QUERY_LIMIT respeita a raia.',
  '3. Domínio: o filtro de funil do perfil (prazoVisivel, listarPrazos, doCaso) — funil NULL ou vazio conta como Indicações; o comercial não chega a caso de Indicações por nenhuma rota de leitura da base (busca, selos, contagens, avisos, histórico, anexos, consultas, ia); e quem tem os dois módulos não perdeu nada.',
  '4. Identidade: linha com perfil de fora do escritório (parceira) → 403 mesmo com ADMIN; ADMIN sem linha continua entrando como diretoria (decisão do escritório em aberto: não mude a regra); gestão e menu coerentes entre servidor e casca; modo de exemplo continua só para quem é diretor de verdade.',
  '5. CSP: a mesma em toda resposta (erro, arquivo, 404, 503 do prazo); frame-ancestors exatamente "https://dexsata.bitrix24.com.br https://vibecode.bitrix24.com" (a documentação do Vibe, em ' + RASC + '/infra_app-runtime.md, seção "iframe auto-height", pede vibecode.bitrix24.com quando o invólucro de altura automática está ligado).',
  '6. Banco: chmod que falha (EPERM, sistema de arquivos sem permissões) nunca derruba a partida; banco em memória e caminho relativo continuam funcionando.',
  'Para cada defeito real: primeiro o teste que falha hoje, depois a menor correção, e o teste passando. No fim, rode a suíte inteira e os roteiros base e perfis.',
].join('\n'), { label: 'verificar a base', phase: 'Verificar base', schema: FEITO })

const contrato = (revisoes) => agent([
  REGRAS, '',
  'Tarefa: atualizar o contrato ' + APP + '/crm/ARQUITETURA.md com as regras que os módulos ganharam na revisão de segurança e na revisão das telas. Você só escreve no ARQUITETURA.md. Leia o diff (git diff 88f40ee -- crm/modulos crm/public/telas crm/demo; e git log -p 781d130^..781d130 -- crm/modulos crm/public/telas) e documente, cada uma na seção do módulo ou na seção geral certa, sem repetir o que já está lá:',
  '- Perfis: só a diretoria de verdade (perfilReal diretor) dá ou tira a diretoria, bloqueia e desbloqueia quem é ou pode ser da diretoria e dá perfil a quem foi bloqueado sem perfil; ninguém troca o próprio perfil; bloquear quem não tem linha cria a linha com perfil vazio e ativo 0; campo "diretoria" na resposta de colaboradores.',
  '- Pacote do prazo: teto de 120 arquivos e 60 MB contados pelos bytes reais (413), baixa de 4 em 4.',
  '- E-mail que vira link mailto: padrão estrito no servidor e encodeURIComponent na tela.',
  '- Funil e pasta trabalhista: leitura por grupo de etapas, teto de 3.000 por leitura, campos cortado e corte.',
  '- O que mais as revisões das telas mudaram de contrato (rotas novas ou mudadas, campos, regras), conforme o resumo abaixo e o diff.',
  'Confira cada frase contra o código (rota, campo e número têm de existir). Termine rodando a suíte inteira (só para garantir que nada mudou).',
  '', 'Resumo das revisões das telas:', JSON.stringify(revisoes, null, 1).slice(0, 20000),
].join('\n'), { label: 'contrato', phase: 'Contrato', schema: FEITO })

const conferir = (mudancas) => agent([
  REGRAS, '',
  'Tarefa: conferir o conjunto depois da revisão das 14 telas. 1) Rode a suíte inteira. 2) Rode TODOS os roteiros de navegador (ls crm/testes/*.navegador.js; rode cada um). 3) Rode de novo, com relógio falso, os roteiros que dependem de data (anuencias, prazos, publicacoes, funil, faturas, acordos, dre): numa segunda às 10:00, numa sexta às 18:00, num sábado e às 23:50 de Brasília (veja como crm/testes/navegador.js e os roteiros aceitam relógio; se não houver jeito, diga em pendentes). 4) Para cada falha, ache a causa (as mudanças desta rodada estão abaixo) e conserte no lugar certo com o menor ajuste, sem desfazer proteção; teste que só fixava comportamento antigo mudado de propósito pode ser atualizado, dizendo por quê. 5) Repita até tudo passar. Relate as contagens finais por roteiro.',
  '', 'Mudanças desta rodada:', JSON.stringify(mudancas, null, 1).slice(0, 20000),
].join('\n'), { label: 'conferir o conjunto', phase: 'Conferir', schema: FEITO })

const curto = (r) => r ? { resumo: String(r.resumo || '').slice(0, 900), corrigidos: (r.corrigidos || []).map((x) => String(x).slice(0, 400)), decisoes: r.decisoes, pendentes: (r.pendentes || []).map((x) => String(x).slice(0, 400)), testes: r.testes } : null

// args.notas = { módulo: nota extra para o revisor }; o resto do relato vem de relatos/<módulo>.json
const MODS = (args && args.modulos) || ['prazos', 'prazo', 'pastas', 'publicacoes', 'anuencias', 'cadastro', 'funil', 'trabalhista', 'acordos', 'executiva', 'dre', 'faturas', 'ia', 'perfis']
const notas = (args && args.notas) || {}
const relatos = {}
for (const m of MODS) relatos[m] = { resumo: `O relato completo do autor (e das etapas seguintes: integração com a fundação e revisão de segurança) está no arquivo ${RASC}/relatos/${m}.json: leia-o antes de começar. Se o arquivo não existir, leia o código, os testes e o roteiro do navegador do módulo. A revisão de segurança da fundação acabou de mexer em vários módulos (commits d23108f..88f40ee; veja git log -p d23108f^..88f40ee -- <seus arquivos>): não desfaça essas proteções.` + (notas[m] ? '\n\n' + notas[m] : '') }

phase('Verificar base')
const [base, telas] = await parallel([
  () => verificarBase(),
  () => workflow({ scriptPath: RASC + '/wf-telas.js' }, { modo: 'revisar', modulos: MODS, relatos }),
])
const revisoes = (telas || []).filter(Boolean).map((t) => ({ modulo: t.modulo, falhou: !!t.falhou, revisao: t.revisao ? { resumo: t.revisao.resumo, achados: t.revisao.achados, pendencias: t.revisao.pendencias, pedidos: t.revisao.pedidos, testes: t.revisao.testes, navegador: t.revisao.navegador } : null }))
log(`revisões: ${revisoes.filter((r) => r.revisao).length} de ${revisoes.length} telas; base: ${base ? 'ok' : 'sem retorno'}`)

phase('Contrato')
const doc = await contrato(revisoes)

phase('Conferir')
const conf = await conferir({ base: curto(base), telas: revisoes.map((r) => ({ modulo: r.modulo, resumo: r.revisao && String(r.revisao.resumo).slice(0, 400), achados: r.revisao && r.revisao.achados })), contrato: curto(doc) })

return { base: curto(base), telas: revisoes, contrato: curto(doc), conferencia: curto(conf) }
