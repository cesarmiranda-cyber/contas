'use strict';
// CRM DEXSATA — módulo "perfis": #perfis/<aba> (Perfis e permissões). Layout: página 25 do PDF. Contrato: crm/ARQUITETURA.md.
// Só a diretoria (ou o administrador do Bitrix24) entra: toda rota é { gestao: true }, que olha quem a pessoa é de verdade.
// Dar ou tirar a diretoria e mexer no acesso de quem é (ou pode ser) dela é só de quem é diretor de verdade (ctx.u.perfilReal).
// Abas: permissoes (o mapa que o servidor aplica), colaboradores, termos, parametros, auditoria, estrutura, consultas, conexoes.
// A aba "Acesso ao Portal" (#perfis/portal) tem rotas próprias, só da diretoria (perfil diretor em uso): /api/perfis/portal…
const R = require('../../lib/regras');
const D = require('../dominio');
const Acessos = require('../dominio/acessos');
const AcessosPortal = require('../../lib/acessos-portal');
const Estrutura = require('../estrutura');
const IDS = require('../../bitrix/ids.json');
const { Erro } = D;

const GESTAO = { gestao: true };
const ABAS = ['permissoes', 'colaboradores', 'termos', 'parametros', 'auditoria', 'estrutura', 'consultas', 'conexoes'];
// A legenda da página 25, na ordem do layout. O que cada nível deixa fazer está em regras.pode.
const NIVEIS = [
  { id: 'total', rotulo: 'Total', explicacao: 'cria, edita e exclui' },
  { id: 'editar', rotulo: 'Editar', explicacao: 'altera sem excluir' },
  { id: 'ver', rotulo: 'Ver', explicacao: 'somente leitura' },
  { id: 'proprios', rotulo: 'Próprios', explicacao: 'só o que é seu ou da sua empresa' },
];
const AVISO_TERMOS = 30;                      // dias antes do vencimento em que o termo aparece como "vencendo"
const POR_PAGINA = 50, MAX_EXPORTAR = 50000;
const DIA_MS = 86400000;
const SELO_MS = 5 * 60000, SELO_ESPERA = 1200;

// ---------- entrada do navegador ----------
const vazio = (v) => v === null || v === undefined || v === '';
const objeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
function idDe(v, rotulo = 'Identificador') {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^[1-9]\d{0,14}$/.test(s)) throw new Erro(400, `${rotulo} inválido.`);
  return s;
}
function umDe(v, lista, rotulo) {
  if (typeof v !== 'string' || !lista.includes(v)) throw new Erro(400, `${rotulo}: valor inválido.`);
  return v;
}
function dataDe(v, rotulo, obrigatoria) {
  if (vazio(v)) {
    if (obrigatoria) throw new Erro(400, `${rotulo}: informe a data.`);
    return '';
  }
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || D.dia(v) !== v || v < '2000-01-01' || v > '2099-12-31') throw new Erro(400, `${rotulo}: data inválida.`);
  return v;
}
const br = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DIA_MS);

// O que depende do Bitrix24 não derruba a aba: o que é do banco do CRM continua aparecendo, com o aviso do que faltou.
async function doBitrix(ler) {
  try { return { ok: true, dados: await ler() }; } catch (e) {
    if (e instanceof Erro && e.status >= 500) return { ok: false, erro: e.message };
    throw e;
  }
}

// ---------- permissões (o mapa que o servidor aplica de verdade) ----------
const mapa = () => ({
  niveis: NIVEIS,
  perfis: R.ORDEM.map((id) => ({ id, nome: R.PERFIS[id] })),
  modulos: Object.keys(R.MODULOS).map((id) => ({ id, nome: R.MODULOS[id], niveis: R.ORDEM.map((p) => R.nivel(p, id)) })),
});

// ---------- colaboradores ----------
const perfilValido = (p) => (R.INTERNOS.includes(p) ? p : '');
// "Também atua como advogado(a)": só para o perfil que já abre e altera prazos e pastas. Marcar outro perfil poria caso e prazo no
// nome de quem não consegue abri-los (a marca não dá permissão nenhuma).
const podeAtuar = (perfil) => perfil !== 'advogado' && R.pode(perfil, 'prazos', 'editar') && R.pode(perfil, 'indicacoes', 'editar');
// O que fica no nome da pessoa se ela sair ou mudar de perfil: prazos em curso (do banco) e casos abertos (do Bitrix24, como
// advogado(a) ou comercial). Só informa: não impede nada. Sem o Bitrix24, casos vem null.
async function pendencias(ctx, id) {
  const prazos = ctx.db.get("SELECT COUNT(*) AS n FROM prazos WHERE advogado_id = ? AND status IN ('aberto', 'com_supervisor')", id).n;
  const followups = ctx.db.get("SELECT COUNT(*) AS n FROM followups WHERE responsavel_id = ? AND status = 'aberto'", id).n;
  const lidos = await doBitrix(async () => {
    const { etapas } = await ctx.bx.dic(), abertas = (funil) => (etapas[funil] || []).filter((e) => e.tipo === 'A').map((e) => e.id);
    const conta = (funil, campo) => ctx.bx.contar(funil, { STAGE_ID: abertas(funil), [ctx.bx.dx(campo)]: id });
    const [indicacoes, trabalhista, comercial] = await Promise.all([conta('Indicações', 'ADVOGADO'), conta('Trabalhista', 'ADVOGADO'), conta('Trabalhista', 'COMERCIAL')]);
    return { indicacoes, trabalhista, comercial };
  });
  return { prazos, followups, casos: lidos.ok ? lidos.dados.indicacoes + lidos.dados.trabalhista : null, leads: lidos.ok ? lidos.dados.comercial : null };
}
const linhaDe = (ctx, id) => ctx.db.get('SELECT bitrix_id, nome, perfil, ativo, atua_advogado, perfil_acesso, ajustes FROM colaboradores WHERE bitrix_id = ?', id);
const outrosDiretores = (ctx, id) => ctx.db.get("SELECT COUNT(*) AS n FROM colaboradores WHERE perfil = 'diretor' AND ativo = 1 AND bitrix_id <> ?", id).n;
const ULTIMO_DIRETOR = 'Tem de restar ao menos uma pessoa ativa na diretoria: dê o perfil de diretoria a outra pessoa antes.';
// A gestão (rota { gestao: true }) é da diretoria e do administrador do Bitrix24; a diretoria em si, só de quem é diretor de verdade
// (o administrador sem perfil no CRM entra como diretor). O administrador com outro perfil cuida dos outros perfis, mas não se
// dá a diretoria nem mexe em quem é dela: se pudesse, chegaria aos parâmetros (D.definirParam) e trancaria a diretoria de fora.
const daDiretoria = (ctx) => ctx.u.perfilReal === 'diretor';
// Quem é, ou pode ser, da diretoria: o perfil de diretoria, ou nenhum perfil do escritório (sem linha, vazio ou desconhecido),
// porque o administrador do Bitrix24 sem perfil entra como diretoria e o CRM não sabe quem é administrador (bx.usuarios não diz).
// Linha com perfil de fora do escritório (parceira) não entra nem sendo administrador.
const talvezDiretoria = (c) => !c || c.perfil === 'diretor' || !Object.hasOwn(R.PERFIS, c.perfil);
const SO_DIRETORIA = 'Só a diretoria dá ou tira o perfil de diretoria.';
const SO_DIRETORIA_ACESSO = 'Só a diretoria bloqueia ou desbloqueia quem é da diretoria ou não tem perfil no CRM (o administrador do Bitrix24 sem perfil entra como diretoria).';
const SO_DIRETORIA_BLOQUEADO = 'Só a diretoria dá perfil a quem foi bloqueado sem perfil no CRM (o administrador do Bitrix24 sem perfil entra como diretoria).';

async function colaboradores(ctx) {
  const eu = String(ctx.u.id);
  const linhas = ctx.db.all('SELECT bitrix_id, nome, perfil, ativo, atua_advogado, criado_em, alterado_em, perfil_acesso, ajustes FROM colaboradores');
  const bitrix = await doBitrix(() => ctx.bx.usuarios());
  const doBanco = new Map(linhas.map((l) => [String(l.bitrix_id), l])), vistos = new Set();
  // Bloqueado vem antes de "sem perfil": a linha bloqueada sem perfil (POST /api/perfis/bloquear de quem não tinha linha) não entra.
  const pessoa = (id, u, l) => {
    const perfil = l ? perfilValido(l.perfil) : '', acesso = perfil ? Acessos.daPessoa(ctx.db, l) : null, ajustes = perfil && perfil !== 'diretor' ? Object.keys(Acessos.lerTelas(l.ajustes)).length : 0;
    return {
      id, nome: (u && u.nome) || (l && l.nome) || `Usuário ${id}`, cargo: u ? u.cargo : '', noBitrix: !!u, perfil, perfilNome: perfil ? acesso.nome : '',
      perfilAcesso: acesso ? acesso.id : '', ajustes,
      situacao: l && !l.ativo ? 'bloqueado' : !perfil ? 'sem_perfil' : 'ativo', desde: l ? l.criado_em : '', alteradoEm: (l && l.alterado_em) || '', voce: id === eu,
      podeAtuar: podeAtuar(perfil), atuaAdvogado: !!(l && l.atua_advogado) && podeAtuar(perfil),
    };
  };
  const pessoas = [];
  for (const u of bitrix.ok ? bitrix.dados : []) { vistos.add(u.id); pessoas.push(pessoa(u.id, u, doBanco.get(u.id))); }
  for (const [id, l] of doBanco) if (!vistos.has(id)) pessoas.push(pessoa(id, null, l));
  const ordem = { ativo: 0, bloqueado: 1, sem_perfil: 2 };
  pessoas.sort((a, b) => ordem[a.situacao] - ordem[b.situacao] || a.nome.localeCompare(b.nome, 'pt-BR') || a.id.localeCompare(b.id));
  const conta = (s) => pessoas.filter((p) => p.situacao === s).length;
  return {
    bitrix: bitrix.ok ? { ok: true } : { ok: false, erro: bitrix.erro },
    // diretoria: quem pede dá e tira a diretoria e mexe no acesso de quem é (ou pode ser) dela — a tela não oferece o resto
    perfis: Acessos.perfis(ctx.db).map((p) => ({ id: p.id, nome: p.nome, descricao: p.descricao })), pessoas, diretoria: daDiretoria(ctx), editaTelas: ctx.u.perfil === 'diretor' && daDiretoria(ctx),
    resumo: { comAcesso: conta('ativo'), bloqueados: conta('bloqueado'), semPerfil: conta('sem_perfil'), diretores: pessoas.filter((p) => p.situacao === 'ativo' && p.perfil === 'diretor').length },
  };
}

// ---------- perfis de acesso (dominio/acessos.js) ----------
// O que a aba Permissões mostra e edita: as telas com as opções de cada uma, e cada perfil com a opção em vigor em cada tela.
const pessoasNoPerfil = (ctx, id) => ctx.db.all("SELECT nome, perfil, perfil_acesso FROM colaboradores WHERE perfil <> '' ORDER BY nome COLLATE NOCASE")
  .filter((c) => (c.perfil_acesso || c.perfil) === id).map((c) => c.nome);
const catalogo = () => Acessos.TELAS.map((t) => ({
  id: t.id, grupo: t.grupo, nome: t.nome, opcoes: t.opcoes.map((o) => ({ id: o.id, rotulo: o.rotulo })),
  padrao: Object.fromEntries(Acessos.NATIVOS.map((p) => [p, Acessos.padraoDe(p, t.id)])),
}));
const bases = () => Acessos.NATIVOS.map((id) => ({ id, nome: R.PERFIS[id] }));
function acessos(ctx) {
  return {
    podeEditar: ctx.u.perfil === 'diretor' && daDiretoria(ctx), telas: catalogo(), bases: bases(),
    perfis: Acessos.perfis(ctx.db).map((p) => ({ ...p, baseNome: R.PERFIS[p.base], mudadas: Object.keys(p.telas).length, emVigor: Acessos.emVigor(Acessos.resolver(p)), pessoas: pessoasNoPerfil(ctx, p.id) })),
  };
}
// O antes e o depois, tela a tela, para a auditoria: { 'Meus prazos': 'Acesso completo → Sem acesso' }.
function oQueMudou(antes, depois) {
  const r = {};
  for (const t of Acessos.TELAS) if (antes[t.id] !== depois[t.id]) r[t.nome] = `${Acessos.opcaoDe(t.id, antes[t.id]).rotulo} → ${Acessos.opcaoDe(t.id, depois[t.id]).rotulo}`;
  return r;
}
// Sobra no banco só o que sai do padrão (assim o "padrão" acompanha o perfil base).
const semPadrao = (base, telas) => Object.fromEntries(Object.entries(telas).filter(([t, o]) => o !== Acessos.padraoDe(base, t)));

// ---------- termos de conformidade ----------
// "Termos aceitos em" chega no fuso do portal do Bitrix24: o instante vale como está, e o dia do aceite é o de Brasília.
const instanteDe = (v) => { const ms = Date.parse(typeof v === 'string' ? v : ''); return Number.isNaN(ms) ? null : new Date(ms); };
const diaDoAceite = (e) => { const d = instanteDe(e.termosEm); return d ? D.dia(d) : ''; };
function situacaoDoTermo(e, hoje) {
  if (!diaDoAceite(e)) return 'nunca';
  if (e.termosVenc && e.termosVenc < hoje) return 'vencido';
  if (e.termosVenc && e.termosVenc <= R.somaDias(hoje, AVISO_TERMOS)) return 'vencendo';
  return 'em_dia';
}
const ORDEM_TERMO = { vencido: 0, vencendo: 1, nunca: 2, em_dia: 3 };
async function termos(ctx) {
  const hoje = ctx.hoje();
  const parceiras = (await ctx.bx.empresas({ COMPANY_TYPE: IDS.tipoEmpresaParceira })).map((e) => ({
    id: e.id, nome: e.nome, codigo: e.codigo, cnpj: e.cnpj, sitPortal: e.sitPortal, aceitoEm: instanteDe(e.termosEm) ? instanteDe(e.termosEm).toISOString() : '', vencimento: e.termosVenc || '',
    situacao: situacaoDoTermo(e, hoje), dias: e.termosVenc ? diasEntre(hoje, e.termosVenc) : null,
  })).sort((a, b) => ORDEM_TERMO[a.situacao] - ORDEM_TERMO[b.situacao] || a.nome.localeCompare(b.nome, 'pt-BR') || a.id - b.id);
  const conta = (s) => parceiras.filter((p) => p.situacao === s).length;
  return { avisoDias: AVISO_TERMOS, parceiras, resumo: { total: parceiras.length, emDia: conta('em_dia'), vencendo: conta('vencendo'), vencido: conta('vencido'), nunca: conta('nunca') } };
}

// ---------- parâmetros do escritório ----------
// O que a tela explica de cada chave de D.PARAMS. Chave que o domínio ganhar depois aparece em "Outros", só com o rótulo dele.
const GRUPOS = ['Prazos e andamento', 'Faturas e cobrança', 'Honorários, impostos e repasses', 'Outros'];
const SEM_COLCHETE = 'Enquanto não for definido, as telas mostram o valor entre colchetes, como no layout.';
const SOBRE = {
  dias_protocolo: { grupo: 0, unidade: 'dias úteis', explicacao: 'Quando o advogado aceita a pasta, o CRM calcula com este número a data-limite do protocolo e cria o prazo da petição inicial (ou da contestação, na defesa).' },
  dias_protocolo_trab: { grupo: 0, unidade: 'dias úteis', explicacao: 'Na pasta trabalhista, é o prazo para protocolar a ação depois da conferência. Sem valor definido, quem inicia a conferência informa a data-limite à mão.' },
  dias_andamento: { grupo: 0, unidade: 'dias úteis', explicacao: `Quantos dias úteis o advogado tem para cumprir o prazo "Dar andamento" de um processo parado. ${SEM_COLCHETE}` },
  parado_dias: { grupo: 0, unidade: 'dias', explicacao: 'Depois de quantos dias sem movimentação um processo ativo conta como parado.' },
  anuencia_aviso_h: { grupo: 0, unidade: 'horas', explicacao: 'Depois de quantas horas sem resposta do cliente à mensagem de anuência a parceira deve ser avisada.' },
  fatura_aviso_dias: { grupo: 1, unidade: 'dias', explicacao: 'Quantos dias antes do vencimento a fatura passa de "A vencer" para "Vence em breve".' },
  multa_pct: { grupo: 1, unidade: '%', explicacao: `Multa aplicada uma vez sobre a fatura vencida. Os encargos só são calculados com multa e juros definidos. ${SEM_COLCHETE}` },
  juros_dia_pct: { grupo: 1, unidade: '%', explicacao: `Juros por dia de atraso da fatura vencida. Os encargos só são calculados com multa e juros definidos. ${SEM_COLCHETE}` },
  aliquota_pct: { grupo: 2, unidade: '%', explicacao: `Impostos descontados da receita no DRE. ${SEM_COLCHETE}` },
  honorarios_pct: { grupo: 2, unidade: '%', explicacao: 'Honorários do escritório usados quando o acordo do caso não traz um percentual próprio.' },
  rem_advogada_pct: { grupo: 2, unidade: '%', explicacao: 'Percentual usado no cálculo da remuneração da advogada do caso.' },
  rem_comercial_pct: { grupo: 2, unidade: '%', explicacao: 'Percentual usado no cálculo da remuneração do comercial.' },
  repasse_dias: { grupo: 2, unidade: 'dias', explicacao: 'Prazo para repassar ao cliente a parcela de acordo depois de recebida.' },
};
// O parâmetro pelo nome que a tela mostra (o rótulo pode ter aspas: vai entre aspas curvas).
const rotuloDe = (chave) => `“${D.PARAMS[chave].rotulo}”`;
// O que cada automação passa a gravar sozinha, tirado das rotinas que leem a chave (publicacoes.distribuir lê auto_distribuir;
// funil.followups lê auto_followups; a das faturas chama D.faturas.sincronizarEtapas; publicacoes.andamento lê auto_andamento).
// `bitrix` vazio = não grava nada no Bitrix24. `acoes` são as ações que essas rotinas deixam na auditoria em nome da
// Automação (daí a última gravação de cada uma).
const AUTOMACOES = {
  auto_distribuir: {
    titulo: 'Distribuir sozinho as pastas novas', acoes: ['casos.distribuir'],
    bitrix: 'Em dia útil, a partir das 7h, cada pasta do funil Indicações que está em "Aguardando distribuição" desde antes de hoje vai para o advogado ativo de menor carga: o negócio passa para a etapa "Com o advogado · conferência", com "Advogado responsável" e "Distribuído em" preenchidos e o advogado como responsável, e ganha na linha do tempo os comentários internos "Pasta distribuída" e "Distribuição automática".',
    crm: 'Os mesmos fatos no histórico do caso e na auditoria.',
  },
  auto_andamento: {
    titulo: 'Criar sozinho o prazo "Dar andamento" nos processos parados', acoes: ['prazos.criar'],
    bitrix: `De hora em hora, cada caso com processo ativo, advogado responsável e sem movimentação há tantos dias quanto ${rotuloDe('parado_dias')}, ou mais, ganha a tarefa do prazo "Dar andamento" para o advogado do caso e o comentário "Prazo criado" na linha do tempo do negócio. Não repete: o caso com um "Dar andamento" em aberto, ou que já teve um desde a última movimentação, não ganha outro.`,
    crm: `O prazo "Dar andamento" (prioridade P2, marcado como automático) para o advogado do caso, com a data interna a tantos dias úteis de hoje quanto ${rotuloDe('dias_andamento')}, o registro no histórico do caso e a linha na auditoria.`,
  },
  auto_followups: {
    titulo: 'Agendar sozinho os follow-ups do funil trabalhista', acoes: ['followups.criar'],
    bitrix: '',
    crm: 'Liga as regras da Agenda de follow-up do funil trabalhista: o CRM agenda sozinho "Primeiro contato" para o lead novo, "Cobrar assinatura" 24h e 72h depois do contrato enviado, "Cobrar documentos" a cada 2 dias úteis, "Enviar pasta à advogada" com o checklist completo, "Conferir a pasta e dar o aceite" para a advogada e "Última tentativa de contato" depois de 5 dias sem resposta. Liga também a recuperação dos orçamentos recusados pela parceira no Portal: "Recuperar orçamento recusado" para o comercial do caso (sem ele, a diretoria) em 2 dias úteis, com o motivo da recusa; 15 dias sem recuperar, a recusa vira definitiva no CRM. Fica na agenda, no histórico do caso e na auditoria.',
  },
  auto_faturas_etapa: {
    titulo: 'Mudar sozinho a etapa das faturas pela data', acoes: ['faturas.sincronizarEtapas'],
    bitrix: 'Em cada fatura aberta do funil Faturas muda só a etapa — "A vencer", "Vence em breve" ou "Vencida" —, conforme a data de vencimento e os dias de aviso definidos acima. Nenhum outro campo é alterado e nenhum comentário é feito.',
    crm: 'Uma linha na auditoria a cada vez que alguma fatura muda de etapa, com quantas mudaram.',
  },
};
// O que impede a automação ligada de gravar, lido agora dos mesmos parâmetros que a rotina confere a cada rodada:
// publicacoes.andamento não faz nada sem os dois números (inteiros maiores que zero) nem com a data interna a mais de um ano.
const positivo = (ctx, chave) => { const v = D.param(ctx, chave); return Number.isInteger(v) && v > 0 ? v : 0; };
const IMPEDIMENTOS = {
  // A recuperação do orçamento recusado (indicacoes.recusas) precisa de quem receba o follow-up: o comercial do caso ou a diretoria.
  auto_followups: (ctx) => {
    const tem = (perfil) => !!ctx.db.get('SELECT 1 AS ok FROM colaboradores WHERE perfil = ? AND ativo = 1 LIMIT 1', perfil);
    if (tem('diretor')) return '';
    return tem('comercial') ? 'Nenhum diretor cadastrado em Colaboradores. O orçamento recusado de um caso sem comercial não ganha o follow-up de recuperação, mesmo com ela ligada.'
      : 'Nenhum comercial ou diretor cadastrado em Colaboradores. Sem isso, mesmo ligada, ela não agenda a recuperação dos orçamentos recusados.';
  },
  auto_andamento: (ctx) => {
    const faltam = ['dias_andamento', 'parado_dias'].filter((k) => !positivo(ctx, k));
    if (faltam.length) return `Falta definir acima ${faltam.map(rotuloDe).join(' e ')}, com um número maior que zero. Sem isso, mesmo ligada, ela não cria nenhum prazo.`;
    // 300 dias úteis passam de um ano com folga: o teto só poupa a conta quando o número é enorme
    const hoje = ctx.hoje();
    if (R.somaUteis(hoje, Math.min(positivo(ctx, 'dias_andamento'), 300)) > R.somaDias(hoje, 365)) {
      return `O valor de ${rotuloDe('dias_andamento')} leva a data interna para mais de um ano. Com ele, mesmo ligada, ela não cria nenhum prazo.`;
    }
    return '';
  },
};
// "doEscritorio" = a diretoria gravou um valor que vale (D.paramDefinido); valor gravado fora do formato vale o padrão e
// aparece como padrão do CRM.
function parametros(ctx) {
  const grupos = GRUPOS.map((titulo) => ({ titulo, itens: [] })), automacoes = [];
  for (const [chave, def] of Object.entries(D.PARAMS)) {
    const valor = D.param(ctx, chave);
    if (def.tipo === 'sim_nao') {
      const a = AUTOMACOES[chave] || { titulo: def.rotulo, acoes: [] };
      const ultima = a.acoes.length ? ctx.db.get(`SELECT MAX(quando) AS quando FROM auditoria WHERE quem_id = '0' AND acao IN (${a.acoes.map(() => '?').join(', ')})`, ...a.acoes) : null;
      automacoes.push({
        chave, titulo: a.titulo, bitrix: a.bitrix || '', crm: a.crm || '', aviso: Object.hasOwn(IMPEDIMENTOS, chave) ? IMPEDIMENTOS[chave](ctx) : '', descrita: Object.hasOwn(AUTOMACOES, chave),
        ligada: valor === true, ultimaGravacao: (ultima && ultima.quando) || '',
      });
      continue;
    }
    const s = SOBRE[chave] || { grupo: GRUPOS.length - 1, unidade: def.tipo === 'percentual' ? '%' : '', explicacao: '' };
    grupos[s.grupo].itens.push({ chave, rotulo: def.rotulo, explicacao: s.explicacao, tipo: def.tipo, unidade: s.unidade, valor, padrao: def.padrao, doEscritorio: D.paramDefinido(ctx, chave) });
  }
  return { podeDefinir: ctx.u.perfilReal === 'diretor', grupos: grupos.filter((g) => g.itens.length), automacoes, copias: daDiretoria(ctx) ? ctx.db.copias() : [] };
}

// ---------- auditoria ----------
const MODULO_DA_ACAO = {
  casos: 'Casos', prazos: 'Prazos', tempo: 'Tempo', parametros: 'Parâmetros', historico: 'Histórico', arquivos: 'Arquivos', acervo: 'Acervo', ia: 'IA',
  diligencias: 'Diligências', chamados: 'Chamados', faturas: 'Faturas', despesas: 'Despesas', consultas: 'Consultas', revisao: 'Revisão', followups: 'Follow-up',
  perfis: 'Perfis', perfil: 'Perfis', termos: 'Termos', portal: 'Portal', recusas: 'Recusas',
};
// "prazos.criar" → "Prazos · criar"; "faturas.sincronizarEtapas" → "Faturas · sincronizar etapas". Ação fora do padrão sai como está.
function rotuloDaAcao(acao) {
  const m = /^([a-z]+)\.(.+)$/.exec(acao);
  if (!m) return acao;
  const resto = m[2].replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_.]+/g, ' ').toLowerCase();
  return `${MODULO_DA_ACAO[m[1]] || m[1][0].toUpperCase() + m[1].slice(1)} · ${resto}`;
}
function curto(v, max) {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > max ? `${s.slice(0, max)}…` : s;
}
// O detalhe gravado (JSON) em pares para a tela: sem HTML, com tamanho contido; o que não é JSON aparece como texto.
function detalheDe(texto) {
  if (vazio(texto)) return { pares: [], vendoComo: '' };
  const d = D.ler(texto, undefined);
  if (!objeto(d)) return { pares: [{ chave: 'detalhe', valor: curto(d === undefined ? String(texto) : d, 600) }], vendoComo: '' };
  const v = objeto(d.vendoComo) ? d.vendoComo : null;
  return {
    pares: Object.entries(d).filter(([k]) => k !== 'vendoComo').slice(0, 30).map(([k, x]) => ({ chave: k.slice(0, 60), valor: curto(x, 600) })),
    // a persona "Diretoria" tem o mesmo nome do perfil: sai uma vez só
    vendoComo: v ? [...new Set([v.nome, R.PERFIS[v.perfil]].filter((x) => typeof x === 'string' && x))].join(' · ').slice(0, 160) : '',
  };
}
// Pelo instante e não só pela ordem de gravação: registro que chega com hora anterior (importado, relógio acertado) entra no
// lugar dele na lista.
const MAIS_RECENTE = 'quando DESC, id DESC';
// Os dias do filtro são de Brasília (UTC−3, sem horário de verão); `quando` está gravado em UTC.
function filtrosDaAuditoria(q) {
  const de = dataDe(q.get('de'), 'De'), ate = dataDe(q.get('ate'), 'Até');
  if (de && ate && de > ate) throw new Erro(400, 'Período: a data inicial é depois da final.');
  const quem = vazio(q.get('quem')) ? '' : q.get('quem'), acao = vazio(q.get('acao')) ? '' : q.get('acao');
  if (quem && !/^\d{1,15}$/.test(quem)) throw new Erro(400, 'Pessoa: valor inválido.');
  if (acao && !/^[\p{L}\p{N} ._:-]{1,120}$/u.test(acao)) throw new Erro(400, 'Ação: valor inválido.');
  const onde = [], valores = [];
  if (de) { onde.push('quando >= ?'); valores.push(`${de}T03:00:00.000Z`); }
  if (ate) { onde.push('quando < ?'); valores.push(`${R.somaDias(ate, 1)}T03:00:00.000Z`); }
  if (quem) { onde.push('quem_id = ?'); valores.push(quem); }
  if (acao) { onde.push('acao = ?'); valores.push(acao); }
  return { filtros: { de, ate, quem, acao }, onde: onde.length ? ` WHERE ${onde.join(' AND ')}` : '', valores };
}
function auditoria(ctx) {
  const { filtros, onde, valores } = filtrosDaAuditoria(ctx.q);
  const p = vazio(ctx.q.get('pagina')) ? '1' : ctx.q.get('pagina');
  if (!/^[1-9]\d{0,5}$/.test(p)) throw new Erro(400, 'Página: valor inválido.');
  const total = ctx.db.get(`SELECT COUNT(*) AS n FROM auditoria${onde}`, ...valores).n;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA)), pagina = Math.min(Number(p), paginas);
  const linhas = ctx.db.all(`SELECT id, quando, quem_id, quem_nome, acao, alvo, detalhe FROM auditoria${onde} ORDER BY ${MAIS_RECENTE} LIMIT ? OFFSET ?`, ...valores, POR_PAGINA, (pagina - 1) * POR_PAGINA);
  return {
    filtros: { ...filtros, pagina }, total, paginas, porPagina: POR_PAGINA, geral: ctx.db.get('SELECT COUNT(*) AS n FROM auditoria').n,
    pessoas: ctx.db.all('SELECT quem_id AS id, quem_nome AS nome FROM auditoria WHERE id IN (SELECT MAX(id) FROM auditoria GROUP BY quem_id) ORDER BY quem_nome COLLATE NOCASE, quem_id'),
    acoes: ctx.db.all('SELECT DISTINCT acao FROM auditoria ORDER BY acao').map((l) => ({ id: l.acao, nome: rotuloDaAcao(l.acao) })),
    linhas: linhas.map((l) => ({ id: l.id, quando: l.quando, quemId: l.quem_id, quem: l.quem_nome, acao: l.acao, acaoRotulo: rotuloDaAcao(l.acao), alvo: l.alvo || '', ...detalheDe(l.detalhe) })),
  };
}
// Planilha: ; e BOM para o Excel; a célula que começaria uma fórmula ganha um apóstrofo na frente.
function csv(linhas) {
  const celula = (v) => { const s = v === null || v === undefined ? '' : String(v); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
  return Buffer.from(`﻿${linhas.map((l) => l.map(celula).join(';')).join('\r\n')}\r\n`, 'utf8');
}
const horaDeBrasilia = (iso) => { const t = Date.parse(iso); return Number.isNaN(t) ? String(iso) : `${br(new Date(t - 10800000).toISOString().slice(0, 10))} ${new Date(t - 10800000).toISOString().slice(11, 19)}`; };

// ---------- estrutura do Bitrix24 ----------
async function estrutura(ctx) {
  const camposDe = async (entidade) => (await ctx.bx.todos(`crm.${entidade}.userfield.list`, { order: { SORT: 'ASC' } })).map((f) => ({
    nome: String(f.FIELD_NAME || ''), tipo: String(f.USER_TYPE_ID || ''), varios: f.MULTIPLE === 'Y' || f.MULTIPLE === true, itens: [].concat(f.LIST || []).map((i) => String(i.VALUE)),
  }));
  const [dic, negocio, empresa, contato, ...pastas] = await Promise.all([
    ctx.bx.dic(), camposDe('deal'), camposDe('company'), camposDe('contact'), ...Estrutura.PASTAS.map((nome) => ctx.bx.pasta(IDS.drive[nome])),
  ]);
  const r = Estrutura.conferir({ etapas: dic.etapas, campos: { negocio, empresa, contato }, pastas: Object.fromEntries(Estrutura.PASTAS.map((nome, i) => [nome, pastas[i]])) });
  // Para a tela vai o que confere e o que falta; ids de funil e de pasta ficam no servidor.
  return {
    resumo: r.resumo,
    funis: r.funis.map(({ id, ...f }) => f),
    campos: r.campos,
    pastas: r.pastas.map(({ id, ...p }) => p),
  };
}

// ---------- consultas públicas (BrasilAPI) ----------
// O endereço é fixo e só recebe dígitos já conferidos: texto do navegador nunca escolhe para onde o servidor liga.
const BRASILAPI = 'https://brasilapi.com.br';
const FORA = 'O serviço de consulta não respondeu. Tente de novo em instantes.';
// Por onde o servidor sai para a internet; os testes trocam `buscar` para não depender da rede.
const rede = { buscar: (url, opcoes) => fetch(url, opcoes), tempoMs: 12000 };
async function brasilApi(caminho) {
  let r, d;
  try {
    r = await rede.buscar(`${BRASILAPI}${caminho}`, { signal: AbortSignal.timeout(rede.tempoMs), headers: { Accept: 'application/json' }, redirect: 'error' });
  } catch { throw new Erro(502, FORA); }
  if (r.status === 404) throw new Erro(404, 'Não encontrado na base consultada.');
  if (!r.ok) throw new Erro(502, FORA);
  try { d = await r.json(); } catch { throw new Erro(502, FORA); }
  if (!objeto(d)) throw new Erro(502, FORA);
  return d;
}
const digitosDe = (v, n, rotulo) => {
  const d = typeof v === 'string' && v.length <= 40 ? v.replace(/[\s./-]/g, '') : '';
  if (!new RegExp(`^\\d{${n}}$`).test(d)) throw new Erro(400, `${rotulo}: informe os ${n} dígitos.`);
  return d;
};
const t = (v, max = 200) => (typeof v === 'string' || typeof v === 'number' ? R.txt(v, max) : '');

// ---------- conexões ----------
const INTEGRACOES = [
  { id: 'whatsapp', nome: 'WhatsApp e IAs (Caroline e Fernanda)', falta: 'Um número de WhatsApp Business na API oficial e o serviço das IAs ligado a este CRM.',
    aMao: 'As mensagens saem pelo WhatsApp do escritório. Em "IA Caroline", o CRM mostra o texto pronto para copiar e registra o que foi enviado e o que o cliente respondeu.' },
  { id: 'asaas', nome: 'Asaas (boletos e cobrança)', falta: 'A chave da conta do escritório no Asaas.',
    aMao: 'Os boletos são emitidos no próprio Asaas. Em "Faturas e cobrança", registram-se a fatura e o pagamento recebido.' },
  { id: 'diarios', nome: 'Diários de justiça (captura de publicações)', falta: 'A assinatura de um serviço de leitura dos diários, com os nomes e as OABs a monitorar.',
    aMao: 'As publicações são cadastradas à mão em "Publicações", de onde viram prazo.' },
  { id: 'agenda', nome: 'Agenda do Google / Outlook', falta: 'A autorização de cada pessoa para o CRM escrever na agenda dela.',
    aMao: 'Cada prazo vira uma tarefa do Bitrix24 para o advogado, com a data interna. Em "Meus prazos", "Sincronizar com Google/Outlook" baixa a agenda das próximas semanas (.ics) para importar no calendário; importar de novo atualiza.' },
  { id: 'ia', nome: 'IA de minutas', falta: 'A contratação de um serviço de IA e a chave dele.',
    aMao: 'As peças são escritas a partir dos modelos e das jurisprudências do acervo.' },
];
async function conexoes(ctx) {
  const sonda = await doBitrix(async () => {
    const [dic, usuarios] = await Promise.all([ctx.bx.dic(), ctx.bx.usuarios()]);
    return { funis: Object.values(dic.etapas).filter((l) => l.length).length, usuarios: usuarios.length };
  });
  return {
    bitrix: sonda.ok ? { conectado: true, funis: sonda.dados.funis, funisEsperados: D.FUNIS.length, usuarios: sonda.dados.usuarios } : { conectado: false, erro: sonda.erro },
    integracoes: INTEGRACOES,
  };
}


// ---------- acesso ao Portal do Parceiro ----------
// Quem libera, convida, bloqueia e suspende é a diretoria (o perfil diretor em uso: quem "vê como" outro perfil recebe 403).
// O CRM fala com as rotas internas do Portal (D.portal); o link do convite sai na resposta uma vez e não fica guardado no CRM
// (nem na auditoria). Sem DX_PORTAL_URL e DX_INTERNO_TOKEN: 503 "Ligação com o Portal não configurada.", e o resto do CRM segue.
const DIRETORIA = { perfis: ['diretor'] };
const EMAIL = /^[\p{L}\p{N}._+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.[\p{L}\p{N}-]{2,}$/u;
const emailEstrito = (v) => typeof v === 'string' && v.length <= 254 && v.split('@')[0].length <= 64 && EMAIL.test(v);
function emailDe(v) {
  const e = typeof v === 'string' ? D.texto(v, 'E-mail', { max: 254, linha: true }).toLowerCase() : '';
  if (!e) throw new Erro(400, 'E-mail: preencha.');
  if (!emailEstrito(e)) throw new Erro(400, 'E-mail: confira o endereço.');
  return e;
}
const SITUACOES_PORTAL = ['ativa', 'suspensa', 'encerrada'];
const textoDoPortal = (v, max) => (typeof v === 'string' ? D.texto(v.slice(0, max * 2), 'Texto', { max: max * 2, linha: true }).slice(0, max) : '');
const instanteDoPortal = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v) ? v : '');
const ID_PERFIL_PORTAL = /^(d[1-9]\d{0,8}|[a-z]{3,20})$/;
const acessoDoPortal = (u) => ({
  perfil: ID_PERFIL_PORTAL.test(String(u.perfil)) ? String(u.perfil) : '', perfilNome: textoDoPortal(u.perfilNome, 60) || (u.papel === 'admin' ? 'Administrador' : 'Usuário'),
  areas: AcessosPortal.lerAreas(JSON.stringify(objeto(u.areas) ? u.areas : {})),
});
const modeloDoPortal = () => AcessosPortal.AREAS.map((a) => ({ id: a.id, nome: a.nome, niveis: AcessosPortal.niveisDa(a).map((n) => ({ id: n, nome: n === 'total' ? a.total : AcessosPortal.NIVEIS.find((x) => x.id === n).nome })) }));
// O acesso pedido na tela, conferido aqui também: 'admin', um perfil do Portal ou 'proprio' com as áreas.
function acessoPedido(c) {
  const perfil = String(c.perfil || '');
  if (!ID_PERFIL_PORTAL.test(perfil)) throw new Erro(400, 'Perfil de acesso: escolha um.');
  return perfil === AcessosPortal.PROPRIO ? { perfil, areas: AcessosPortal.conferirAreas(c.areas, (st, m) => new Erro(st, m)) } : { perfil };
}
// A lista vem de outro servidor: só passa o que tem o formato esperado, cada campo conferido.
function listaDoPortal(r) {
  if (!objeto(r) || !Array.isArray(r.parceiras) || !Array.isArray(r.usuarios)) throw new Erro(502, D.portal.TEXTOS.resposta);
  const parceiras = r.parceiras.filter((p) => objeto(p) && Number.isSafeInteger(p.empresaId) && p.empresaId > 0).map((p) => ({
    empresaId: p.empresaId, nome: textoDoPortal(p.nome, 160), situacao: SITUACOES_PORTAL.includes(p.situacao) ? p.situacao : 'suspensa',
    exigeDoisPassos: p.exigeDoisPassos === true,
  }));
  const usuarios = r.usuarios.filter((u) => objeto(u) && Number.isSafeInteger(u.id) && u.id > 0 && Number.isSafeInteger(u.empresaId)).map((u) => {
    const email = textoDoPortal(u.email, 254).toLowerCase();
    return {
      id: u.id, empresaId: u.empresaId, nome: textoDoPortal(u.nome, 120), email, paraEmail: emailEstrito(email) ? email : '',
      papel: u.papel === 'admin' ? 'admin' : 'usuario', ...acessoDoPortal(u), ativo: u.ativo === true, comSenha: u.comSenha === true,
      criadoEm: instanteDoPortal(u.criadoEm), ultimoAcesso: instanteDoPortal(u.ultimoAcesso),
      convitePendente: u.convitePendente === true, conviteValidoAte: instanteDoPortal(u.conviteValidoAte),
      doisPassos: u.doisPassos === true, pedidoSenhaEm: instanteDoPortal(u.pedidoSenhaEm),
    };
  });
  // Portal de antes da 0.5.0 (ainda não publicado): não manda os perfis, e a tela não oferece mudar o acesso.
  const perfis = Array.isArray(r.perfis) ? r.perfis.filter((p) => objeto(p) && ID_PERFIL_PORTAL.test(String(p.id))).map((p) => ({
    id: String(p.id), nome: textoDoPortal(p.nome, 60), descricao: textoDoPortal(p.descricao, 200), pronto: p.pronto === true, areas: AcessosPortal.lerAreas(JSON.stringify(objeto(p.areas) ? p.areas : {})),
  })) : null;
  return { parceiras, usuarios, perfis };
}
async function acessoPortal(ctx) {
  const cli = D.portal.cliente(ctx);
  // as empresas do tipo Parceiro no Bitrix24 (só id e nome saem daqui) e a lista do Portal, ao mesmo tempo
  const [bitrix, bruto] = await Promise.all([
    doBitrix(async () => (await ctx.bx.empresas({ COMPANY_TYPE: IDS.tipoEmpresaParceira })).map((e) => ({ id: Number(e.id), nome: String(e.nome || '') }))),
    cli.chamar('/interno/usuarios', {}, { idempotente: true }),
  ]);
  const { parceiras, usuarios, perfis } = listaDoPortal(bruto);
  const noPortal = new Map(parceiras.map((p) => [p.empresaId, p]));
  const doBitrixPorId = new Map((bitrix.ok ? bitrix.dados : []).map((e) => [e.id, e]));
  const empresas = (bitrix.ok ? bitrix.dados : []).map((e) => ({ id: e.id, nome: e.nome, parceiro: true }));
  // empresa liberada no Portal que não está (mais) entre as parceiras do Bitrix24 continua na lista, marcada
  for (const p of parceiras) if (!doBitrixPorId.has(p.empresaId)) empresas.push({ id: p.empresaId, nome: p.nome || `Empresa ${p.empresaId}`, parceiro: bitrix.ok ? false : null });
  for (const e of empresas) {
    const p = noPortal.get(e.id);
    Object.assign(e, { liberada: !!p, situacao: p ? p.situacao : '', exigeDoisPassos: !!(p && p.exigeDoisPassos), usuarios: usuarios.filter((u) => u.empresaId === e.id).length });
  }
  empresas.sort((a, b) => Number(b.liberada) - Number(a.liberada) || a.nome.localeCompare(b.nome, 'pt-BR') || a.id - b.id);
  const nomeDe = (id) => { const e = empresas.find((x) => x.id === id); return e ? e.nome : `Empresa ${id}`; };
  const lista = usuarios.map((u) => {
    const p = noPortal.get(u.empresaId);
    return { ...u, empresa: nomeDe(u.empresaId), empresaSituacao: p ? p.situacao : 'suspensa', situacao: !u.ativo ? 'bloqueado' : !u.comSenha ? 'aguardando' : 'ativo' };
  }).sort((a, b) => a.empresa.localeCompare(b.empresa, 'pt-BR') || a.nome.localeCompare(b.nome, 'pt-BR') || a.id - b.id);
  const conta = (s) => lista.filter((u) => u.situacao === s).length;
  return {
    exemplo: cli.exemplo, portal: cli.url, bitrix: bitrix.ok ? { ok: true } : { ok: false, erro: bitrix.erro },
    empresas, usuarios: lista,
    acesso: perfis ? { modelo: modeloDoPortal(), perfis: perfis.map((p) => ({ ...p, usuarios: usuarios.filter((u) => u.perfil === p.id).length })) } : null,
    resumo: {
      liberadas: parceiras.length, suspensas: parceiras.filter((p) => p.situacao !== 'ativa').length, ativos: conta('ativo'), aguardando: conta('aguardando'), bloqueados: conta('bloqueado'),
      // "Esqueci minha senha" no Portal: pedidos em aberto (só de quem está ativo; resolve quando a pessoa cria a nova senha)
      pedidosSenha: lista.filter((u) => u.pedidoSenhaEm && u.ativo).length,
      doisPassos: lista.filter((u) => u.doisPassos).length,
    },
  };
}
const validoAteDe = (r) => instanteDoPortal(objeto(r) ? r.validoAte : '');
// O nome com a mesma regra da liberação (e a mesma do Portal: nome e sobrenome).
function nomeCompletoDe(v) {
  const nome = D.texto(v, 'Nome completo', { min: 3, max: 120, linha: true }).replace(/\s+/g, ' ');
  if (nome.split(' ').filter((p) => D.oQueSeLe(p)).length < 2) throw new Erro(400, 'Nome completo: informe nome e sobrenome.');
  return nome;
}

// ---------- materiais do Portal (modelos e guias que a parceira baixa no Portal, em "Materiais") ----------
// O Portal lista os arquivos soltos na pasta DEXSATA/Materiais do portal do Drive (portal/bitrix.js, materiais) e só deixa
// baixar o que está nela. Aqui a diretoria vê, envia (PDF ou Word .docx, até 10 MB) e apaga esses arquivos. Não depende da
// ligação com o Portal: é o Drive do Bitrix24. Arquivo de outra pasta (ou de uma subpasta) não é baixado nem apagado daqui (404).
const PASTA_MATERIAIS = IDS.drive['Materiais do portal'];
async function materiais(ctx) {
  return (await ctx.bx.filhos(PASTA_MATERIAIS)).filter((f) => f.tipo === 'arquivo')
    .map((f) => ({ id: Number(f.id), nome: String(f.nome || ''), tamanho: Number(f.tamanho) || 0, em: f.em || '' }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR') || a.id - b.id);
}
async function materialDaPasta(ctx, id) {
  const m = (await materiais(ctx)).find((f) => f.id === id);
  if (!m) throw new Erro(404, 'Este material não está mais na pasta do Portal. Atualize a tela.');
  return m;
}
function arquivoDoMaterial(a) {
  if (!objeto(a) || typeof a.nome !== 'string' || typeof a.base64 !== 'string') throw new Erro(400, 'Arquivo: anexe o arquivo.');
  if (/\.pdf$/i.test(a.nome.trim())) return D.pdf(a.nome, a.base64);
  if (/\.docx$/i.test(a.nome.trim())) return D.word(a.nome, a.base64);
  throw new Erro(400, 'Envie o material em PDF ou Word (.docx).');
}

module.exports = (app) => {
  // Tudo o que a aba aberta mostra, numa chamada só.
  app.get('/api/perfis/painel', GESTAO, async (ctx) => {
    const aba = vazio(ctx.q.get('aba')) ? ABAS[0] : umDe(ctx.q.get('aba'), ABAS, 'Aba');
    if (aba === 'permissoes') {
      // Os dois cartões da página 25 ganham um resumo de verdade; sem o Bitrix24, o mapa (que é do servidor) aparece igual.
      const lidos = await doBitrix(() => termos(ctx));
      const ultima = ctx.db.get('SELECT MAX(quando) AS quando FROM auditoria');
      return {
        aba, ...mapa(), acessos: acessos(ctx), termos: lidos.ok ? { ok: true, ...lidos.dados.resumo } : { ok: false, erro: lidos.erro },
        auditoria: { total: ctx.db.get('SELECT COUNT(*) AS n FROM auditoria').n, ultima: (ultima && ultima.quando) || '' },
      };
    }
    if (aba === 'colaboradores') return { aba, ...(await colaboradores(ctx)) };
    if (aba === 'termos' || aba === 'estrutura') {
      const r = await doBitrix(() => (aba === 'termos' ? termos(ctx) : estrutura(ctx)));
      return r.ok ? { aba, bitrix: { ok: true }, ...r.dados } : { aba, bitrix: { ok: false, erro: r.erro } };
    }
    if (aba === 'parametros') return { aba, ...parametros(ctx) };
    if (aba === 'auditoria') return { aba, ...auditoria(ctx) };
    if (aba === 'conexoes') return { aba, ...(await conexoes(ctx)) };
    return { aba };
  });

  // ---------- Acesso ao Portal do Parceiro (só a diretoria) ----------
  app.get('/api/perfis/portal', DIRETORIA, async (ctx) => acessoPortal(ctx));

  // Libera a empresa parceira no Portal e cria o administrador dela, com o convite de criação de senha (72 h, uso único).
  // Uma liberação de cada vez por empresa: o clique dobrado espera a primeira e recebe "Já existe um usuário com este e-mail.".
  app.post('/api/perfis/portal/liberar', DIRETORIA, async (ctx) => {
    const empresaId = Number(idDe(ctx.corpo.empresaId, 'Empresa parceira'));
    const nome = nomeCompletoDe(ctx.corpo.nome);
    const email = emailDe(ctx.corpo.email), acesso = vazio(ctx.corpo.perfil) || ctx.corpo.perfil === 'admin' ? {} : acessoPedido(ctx.corpo);
    const cli = D.portal.cliente(ctx);
    const e = await ctx.bx.empresa(empresaId);
    if (!e) throw new Erro(404, 'Empresa não encontrada no Bitrix24.');
    if (e.tipo !== IDS.tipoEmpresaParceira) throw new Erro(400, `${e.nome || 'Esta empresa'} não é do tipo Parceiro no Bitrix24. Mude o tipo da empresa para Parceiro no Bitrix24 e tente de novo.`);
    return D.umPorVez(`portal:empresa:${empresaId}`, async () => {
      const r = await cli.chamar('/interno/parceira', { empresaId, nome, email, ...acesso });
      if (!objeto(r) || !Number.isSafeInteger(r.id)) throw new Erro(502, D.portal.TEXTOS.resposta);
      const link = cli.link(r.convite);
      ctx.auditar('portal.liberar', `empresa:${empresaId}`, { empresa: e.nome, nome, email, usuarioId: r.id, perfil: acesso.perfil || 'admin', exemplo: cli.exemplo || undefined });
      return { ok: true, usuarioId: r.id, link, validoAte: validoAteDe(r), nome, email, paraEmail: email, empresa: e.nome };
    });
  });

  // Novo link de criação de senha (o anterior deixa de valer). O link sai só nesta resposta.
  app.post('/api/perfis/portal/convite', DIRETORIA, async (ctx) => {
    const usuarioId = Number(idDe(ctx.corpo.usuarioId, 'Usuário'));
    const cli = D.portal.cliente(ctx);
    const r = await D.umPorVez(`portal:usuario:${usuarioId}`, () => cli.chamar('/interno/convite', { usuarioId }));
    const link = cli.link(objeto(r) ? r.convite : '');
    ctx.auditar('portal.convite', `portal-usuario:${usuarioId}`, { validoAte: validoAteDe(r) });
    return { ok: true, link, validoAte: validoAteDe(r) };
  });

  // Bloquear (derruba as sessões abertas no Portal) ou reativar um usuário da parceira.
  app.post('/api/perfis/portal/usuario', DIRETORIA, async (ctx) => {
    const usuarioId = Number(idDe(ctx.corpo.usuarioId, 'Usuário')), acao = umDe(ctx.corpo.acao, ['bloquear', 'reativar'], 'Ação');
    const cli = D.portal.cliente(ctx);
    const r = await D.umPorVez(`portal:usuario:${usuarioId}`, () => cli.chamar('/interno/usuario/situacao', { usuarioId, acao }, { idempotente: true }));
    const mudou = !!(objeto(r) && r.mudou);
    if (mudou) ctx.auditar(`portal.${acao}`, `portal-usuario:${usuarioId}`, null);
    return { ok: true, mudou };
  });

  // Suspender (ninguém da empresa entra; sessões derrubadas) ou reativar o acesso da empresa inteira.
  app.post('/api/perfis/portal/empresa', DIRETORIA, async (ctx) => {
    const empresaId = Number(idDe(ctx.corpo.empresaId, 'Empresa')), acao = umDe(ctx.corpo.acao, ['suspender', 'reativar'], 'Ação');
    const cli = D.portal.cliente(ctx);
    const r = await D.umPorVez(`portal:empresa:${empresaId}`, () => cli.chamar('/interno/situacao', { empresaId, situacao: acao === 'suspender' ? 'suspensa' : 'ativa' }, { idempotente: true }));
    const mudou = !!(objeto(r) && r.mudou);
    if (mudou) ctx.auditar(acao === 'suspender' ? 'portal.suspender-empresa' : 'portal.reativar-empresa', `empresa:${empresaId}`, null);
    return { ok: true, mudou };
  });

  // Exigir (ou dispensar) a confirmação em dois passos de todos da empresa no Portal. Quem ainda não tem é levado a ativar
  // logo depois de entrar (e, se já estava dentro, no próximo clique), antes de usar o Portal.
  app.post('/api/perfis/portal/dois-passos-empresa', DIRETORIA, async (ctx) => {
    const empresaId = Number(idDe(ctx.corpo.empresaId, 'Empresa'));
    if (typeof ctx.corpo.exigir !== 'boolean') throw new Erro(400, 'Exigir: escolha sim ou não.');
    const exigir = ctx.corpo.exigir, cli = D.portal.cliente(ctx);
    const r = await D.umPorVez(`portal:empresa:${empresaId}`, () => cli.chamar('/interno/empresa/dois-passos', { empresaId, exigir }, { idempotente: true }));
    const mudou = !!(objeto(r) && r.mudou);
    if (mudou) ctx.auditar(exigir ? 'portal.exigir-dois-passos' : 'portal.dispensar-dois-passos', `empresa:${empresaId}`, null);
    return { ok: true, mudou };
  });

  // Tirar a confirmação em dois passos de alguém que perdeu o celular: as sessões dela no Portal caem; se a empresa exige,
  // ela ativa de novo (com o celular novo) no próximo acesso.
  app.post('/api/perfis/portal/dois-passos-usuario', DIRETORIA, async (ctx) => {
    const usuarioId = Number(idDe(ctx.corpo.usuarioId, 'Usuário')), cli = D.portal.cliente(ctx);
    const r = await D.umPorVez(`portal:usuario:${usuarioId}`, () => cli.chamar('/interno/usuario/dois-passos', { usuarioId }, { idempotente: true }));
    const mudou = !!(objeto(r) && r.mudou);
    if (mudou) ctx.auditar('portal.desativar-dois-passos', `portal-usuario:${usuarioId}`, null);
    return { ok: true, mudou };
  });

  // Corrigir o nome de quem usa o Portal (a mesma regra da liberação).
  // O que a pessoa vê e faz no Portal: administrador, um dos perfis ou as áreas escolhidas só para ela. Vale no próximo clique dela.
  app.post('/api/perfis/portal/acesso', DIRETORIA, async (ctx) => {
    const usuarioId = Number(idDe(ctx.corpo.usuarioId, 'Usuário')), acesso = acessoPedido(ctx.corpo), cli = D.portal.cliente(ctx);
    const r = await D.umPorVez(`portal:usuario:${usuarioId}`, () => cli.chamar('/interno/usuario/acesso', { usuarioId, ...acesso }, { idempotente: true }));
    const mudou = !!(objeto(r) && r.mudou), perfilNome = mudou ? textoDoPortal(r.perfilNome, 60) : '';
    if (mudou) ctx.auditar('portal.acesso', `portal-usuario:${usuarioId}`, { perfil: perfilNome, ...(acesso.areas ? { areas: acesso.areas } : {}) });
    return { ok: true, mudou, perfilNome };
  });
  // Perfis do Portal criados pela diretoria: aparecem para todas as parceiras, na tela Equipe e aqui.
  app.post('/api/perfis/portal/perfil', DIRETORIA, async (ctx) => {
    const nome = D.texto(ctx.corpo.nome, 'Nome do perfil', { min: 3, max: 60, linha: true }).replace(/\s+/g, ' '), descricao = D.texto(vazio(ctx.corpo.descricao) ? '' : ctx.corpo.descricao, 'Descrição', { max: 200, linha: true });
    const id = vazio(ctx.corpo.id) ? '' : String(ctx.corpo.id), areas = AcessosPortal.conferirAreas(ctx.corpo.areas, (st, m) => new Erro(st, m)), cli = D.portal.cliente(ctx);
    if (id && !/^d[1-9]\d{0,8}$/.test(id)) throw new Erro(400, 'Os perfis prontos não mudam: crie um novo.');
    const r = await D.umPorVez('portal:perfis', () => cli.chamar('/interno/perfil', { id, nome, descricao, areas }));
    if (!objeto(r) || typeof r.id !== 'string') throw new Erro(502, D.portal.TEXTOS.resposta);
    if (r.mudou) ctx.auditar(id ? 'portal.perfil-mudar' : 'portal.perfil-criar', `portal-perfil:${r.id}`, { nome, areas });
    return { ok: true, id: r.id, nome };
  });
  app.post('/api/perfis/portal/perfil-apagar', DIRETORIA, async (ctx) => {
    const id = String(ctx.corpo.id || ''), cli = D.portal.cliente(ctx);
    if (!/^d[1-9]\d{0,8}$/.test(id)) throw new Erro(400, 'Os perfis prontos não são apagados.');
    const r = await D.umPorVez('portal:perfis', () => cli.chamar('/interno/perfil/apagar', { id }));
    ctx.auditar('portal.perfil-apagar', `portal-perfil:${id}`, { nome: textoDoPortal(objeto(r) ? r.nome : '', 60) });
    return { ok: true };
  });

  app.post('/api/perfis/portal/nome', DIRETORIA, async (ctx) => {
    const usuarioId = Number(idDe(ctx.corpo.usuarioId, 'Usuário')), nome = nomeCompletoDe(ctx.corpo.nome), cli = D.portal.cliente(ctx);
    const r = await D.umPorVez(`portal:usuario:${usuarioId}`, () => cli.chamar('/interno/usuario/nome', { usuarioId, nome }, { idempotente: true }));
    const mudou = !!(objeto(r) && r.mudou);
    if (mudou) ctx.auditar('portal.nome', `portal-usuario:${usuarioId}`, { nome });
    return { ok: true, mudou, nome };
  });

  // Trocar o e-mail de entrada (único dentro da empresa). As sessões abertas no Portal caem; a senha continua a mesma.
  app.post('/api/perfis/portal/email', DIRETORIA, async (ctx) => {
    const usuarioId = Number(idDe(ctx.corpo.usuarioId, 'Usuário')), email = emailDe(ctx.corpo.email), cli = D.portal.cliente(ctx);
    const r = await D.umPorVez(`portal:usuario:${usuarioId}`, () => cli.chamar('/interno/usuario/email', { usuarioId, email }, { idempotente: true }));
    const mudou = !!(objeto(r) && r.mudou);
    if (mudou) ctx.auditar('portal.email', `portal-usuario:${usuarioId}`, { email });
    return { ok: true, mudou, email, ...(objeto(r) && r.linkCancelado === true ? { linkCancelado: true } : {}) };
  });

  // ---------- Comunicados às parceiras (mural do Portal; só a diretoria) ----------
  // Texto puro (o Portal mostra como texto, nunca como HTML): título 3–120, texto 10–4000. alvo: 'todas' ou o id de uma empresa
  // com acesso ao Portal. chave: a tela gera uma por formulário; o pedido repetido (o Portal acordando, o clique dobrado) com a
  // mesma chave devolve o mesmo comunicado no Portal, sem criar outro — por isso o pedido pode ser repetido (idempotente).
  app.get('/api/perfis/portal/comunicados', DIRETORIA, async (ctx) => {
    const empresaId = vazio(ctx.q.get('parceira')) ? 0 : Number(idDe(ctx.q.get('parceira'), 'Parceira'));
    const r = await D.portal.cliente(ctx).chamar('/interno/comunicados', empresaId ? { empresaId } : {}, { idempotente: true });
    if (!objeto(r) || !Array.isArray(r.comunicados)) throw new Erro(502, D.portal.TEXTOS.resposta);
    return { comunicados: r.comunicados };
  });
  app.post('/api/perfis/portal/comunicado', DIRETORIA, async (ctx) => {
    const b = ctx.corpo || {};
    const chave = typeof b.chave === 'string' && /^[A-Za-z0-9_-]{16,80}$/.test(b.chave) ? b.chave : '';
    if (!chave) throw new Erro(400, 'Atualize a tela e escreva o comunicado de novo.');
    const titulo = D.texto(b.titulo, 'Título', { min: 3, max: 120, linha: true });
    const texto = D.texto(b.texto, 'Texto', { min: 10, max: 4000 });
    const alvo = b.alvo === 'todas' || vazio(b.alvo) ? 'todas' : Number(idDe(b.alvo, 'Para quem'));
    let expiraEm = '';
    if (!vazio(b.expiraEm)) {
      expiraEm = String(b.expiraEm);
      if (D.dia(expiraEm) !== expiraEm || expiraEm < ctx.hoje()) throw new Erro(400, 'Válido até: escolha hoje ou uma data à frente.');
    }
    const cli = D.portal.cliente(ctx);
    return D.umPorVez(`portal:comunicado:${chave}`, async () => {
      const r = await cli.chamar('/interno/comunicado', { chave, titulo, texto, alvo, criadoPor: ctx.u.nome, ...(expiraEm ? { expiraEm } : {}) }, { idempotente: true });
      if (!objeto(r) || !Number.isSafeInteger(r.id)) throw new Erro(502, D.portal.TEXTOS.resposta);
      if (r.criado) ctx.auditar('portal.comunicado', `comunicado:${r.id}`, { titulo, alvo, expiraEm: expiraEm || undefined, exemplo: cli.exemplo || undefined });
      return { ok: true, id: r.id, jaExistia: !r.criado };
    });
  });
  app.post('/api/perfis/portal/comunicado-encerrar', DIRETORIA, async (ctx) => {
    const id = Number(idDe(ctx.corpo.id, 'Comunicado'));
    const cli = D.portal.cliente(ctx);
    const r = await D.umPorVez(`portal:comunicado:${id}`, () => cli.chamar('/interno/comunicado/encerrar', { id, por: ctx.u.nome }, { idempotente: true }));
    const mudou = !!(objeto(r) && r.mudou);
    if (mudou) ctx.auditar('portal.comunicado-encerrar', `comunicado:${id}`, null);
    return { ok: true, mudou };
  });

  // Materiais do Portal: a lista, o download, o envio e a exclusão (só a diretoria). O Portal mostra a mudança na hora.
  app.get('/api/perfis/portal/materiais', DIRETORIA, async (ctx) => ({ itens: await materiais(ctx), pasta: 'DEXSATA/Materiais do portal' }));
  app.get('/api/perfis/portal/material', DIRETORIA, async (ctx) => {
    const m = await materialDaPasta(ctx, Number(idDe(ctx.q.get('id'), 'Material')));
    const a = await ctx.bx.baixar(m.id);
    return { arquivo: { nome: a.nome || m.nome, bytes: a.bytes } };
  });
  app.post('/api/perfis/portal/material-enviar', { ...DIRETORIA, corpoMax: 14_500_000 }, async (ctx) => {
    const a = arquivoDoMaterial(ctx.corpo.arquivo);
    const f = await ctx.bx.enviar(PASTA_MATERIAIS, a.nome, a.base64);
    ctx.auditar('portal.material-enviar', `drive:${f.id}`, { nome: f.nome, tamanho: f.tamanho });
    return { ok: true, arquivo: { id: f.id, nome: f.nome, tamanho: f.tamanho } };
  });
  app.post('/api/perfis/portal/material-apagar', DIRETORIA, async (ctx) => {
    const id = Number(idDe(ctx.corpo.id, 'Material'));
    return D.umPorVez(`portal:material:${id}`, async () => {
      const m = await materialDaPasta(ctx, id);
      await ctx.bx.apagarArquivo(m.id);
      ctx.auditar('portal.material-apagar', `drive:${m.id}`, { nome: m.nome });
      return { ok: true, nome: m.nome };
    });
  });

  // Selo do menu: quem pediu "Esqueci minha senha" no Portal. O Portal pode estar dormindo ou fora do ar: os selos não esperam por
  // ele mais que SELO_ESPERA; a leitura segue sozinha, vale SELO_MS (também quando falha) e, até lá, conta o último número lido.
  const ultimos = new WeakMap();
  app.selo('perfis', DIRETORIA, async (ctx) => {
    if (!ctx.u.demo && !D.portal.configurado()) return 0;
    const bx = ctx.bx, solto = Object.create(ctx, { sinal: { value: null } }), cli = D.portal.cliente(solto);
    return D.noMaximo(D.guardado(solto, 'selo:perfis', SELO_MS, async () => {
      try { ultimos.set(bx, listaDoPortal(await cli.chamar('/interno/usuarios', {}, { idempotente: true })).usuarios.filter((u) => u.pedidoSenhaEm && u.ativo).length); }
      catch (e) { if (!e || !(e.status >= 400)) throw e; }
      return ultimos.get(bx) || 0;
    }, { gravacoes: false }), SELO_ESPERA, ultimos.get(bx) || 0);
  });

  // O que está no nome da pessoa, para a confirmação de bloquear, trocar o perfil ou tirar a marca de advogado(a).
  app.get('/api/perfis/pendencias', GESTAO, async (ctx) => {
    const id = idDe(ctx.q.get('id'), 'Pessoa');
    if (!linhaDe(ctx, id)) throw new Erro(404, 'Esta pessoa não tem perfil no CRM.');
    return pendencias(ctx, id);
  });

  // Cópia de segurança do banco do CRM: uma por dia, as 7 últimas. Baixar é só da diretoria: tem os dados de todo o escritório.
  app.rotina('perfis.copia', { cadaMin: 60 }, (ctx) => {
    if (!ctx.db.copias().some((c) => c.dia === ctx.hoje())) ctx.db.copiar(ctx.hoje());
  });
  app.get('/api/perfis/copia', GESTAO, (ctx) => {
    if (!daDiretoria(ctx)) throw new Erro(403, 'Só a diretoria baixa a cópia de segurança.');
    const c = ctx.db.lerCopia(String(ctx.q.get('nome') || ''));
    if (!c) throw new Erro(404, 'Esta cópia não existe mais.');
    return { arquivo: { nome: c.nome, tipo: 'application/octet-stream', bytes: c.bytes } };
  });

  // Marca "também atua como advogado(a)": a pessoa passa a poder receber casos e prazos e aparece nas listas de advogados. O perfil
  // e as permissões não mudam.
  app.post('/api/perfis/atua-advogado', GESTAO, async (ctx) => {
    const id = idDe(ctx.corpo.id, 'Pessoa'), { atua } = ctx.corpo;
    if (typeof atua !== 'boolean') throw new Erro(400, 'Também atua como advogado(a): informe sim ou não.');
    return ctx.db.tx(() => {
      const c = linhaDe(ctx, id);
      if (!c) throw new Erro(404, 'Esta pessoa não tem perfil no CRM.');
      if (talvezDiretoria(c) && !daDiretoria(ctx)) throw new Erro(403, SO_DIRETORIA_ACESSO);
      if (atua && !podeAtuar(c.perfil)) throw new Erro(400, c.perfil === 'advogado' ? 'Esta pessoa já tem o perfil de advogado.' : 'Só quem é da diretoria ou da coordenação técnica pode atuar também como advogado(a): os outros perfis não abrem os prazos e as pastas que receberiam.');
      if (!!c.atua_advogado === atua) return { ok: true, mudou: false };
      ctx.db.upd('colaboradores', id, { atua_advogado: atua, alterado_em: ctx.agora() });
      ctx.auditar('perfis.atua-advogado', `colaborador:${id}`, { nome: c.nome, atua });
      return { ok: true, mudou: true };
    });
  });

  // Dar ou trocar o perfil de um usuário ativo do Bitrix24. O nome vem do Bitrix24, nunca do navegador; quem está bloqueado
  // continua bloqueado (desbloquear é outra ação). A diretoria só a diretoria dá ou tira, e ninguém troca o próprio perfil:
  // só quem ainda não tem perfil do escritório (o administrador do Bitrix24, que entra como diretoria) se cadastra. Quem foi
  // bloqueado sem perfil também é só com a diretoria.
  // ---------- perfis de acesso: criar, mudar e apagar (só a diretoria, no próprio perfil) ----------
  // id vazio cria; id de um perfil do escritório guarda só as telas dele (nome e base não mudam); id "p3" muda o perfil criado.
  // Trocar o base de um perfil criado leva junto quem está nele.
  app.post('/api/perfis/acesso-salvar', DIRETORIA, async (ctx) => {
    const c = ctx.corpo, telas = Acessos.conferirTelas(c.telas), id = vazio(c.id) ? '' : String(c.id);
    if (id === 'diretor') throw new Erro(400, 'A diretoria abre todas as telas, sempre: esse perfil não se personaliza.');
    return ctx.db.tx(() => {
      const antes = id ? Acessos.perfil(ctx.db, id) : null;
      if (id && !antes) throw new Erro(404, 'Este perfil não existe mais. Atualize a tela.');
      const nativo = !!antes && antes.nativo, base = nativo ? id : umDe(c.base, Acessos.NATIVOS, 'Perfil de partida');
      const nome = nativo ? antes.nome : D.texto(c.nome, 'Nome do perfil', { min: 3, max: 60, linha: true }).replace(/\s+/g, ' ');
      const descricao = nativo ? '' : D.texto(vazio(c.descricao) ? '' : c.descricao, 'Descrição', { max: 200, linha: true });
      if (!nativo && Acessos.perfis(ctx.db).some((p) => p.id !== id && p.nome.toLocaleLowerCase('pt-BR') === nome.toLocaleLowerCase('pt-BR'))) throw new Erro(409, 'Nome do perfil: já existe um perfil com este nome.');
      const guardar = semPadrao(base, telas);
      const depois = Acessos.emVigor(Acessos.resolver({ id, nome, base, telas: guardar }));
      if (Acessos.TELAS.every((t) => depois[t.id] === 'nenhum')) throw new Erro(400, 'Telas: deixe pelo menos uma tela liberada. Para tirar todo o acesso de alguém, use "Bloquear" em Colaboradores.');
      const jaTem = id ? ctx.db.get('SELECT id FROM perfis_acesso WHERE id = ?', id) : null;
      const campos = { nome, descricao, base, telas: JSON.stringify(guardar) };
      let fica = id;
      if (jaTem) ctx.db.upd('perfis_acesso', id, { ...campos, alterado_em: ctx.agora() });
      else {
        if (!id) {
          // o número não volta: o perfil apagado não empresta o id a outro (a auditoria continua dizendo de quem falava)
          const seq = Number((ctx.db.get("SELECT v FROM config WHERE k = 'perfis_acesso.seq'") || {}).v || 0) + 1;
          ctx.db.run("INSERT INTO config (k, v) VALUES ('perfis_acesso.seq', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", String(seq));
          fica = `p${seq}`;
        }
        ctx.db.ins('perfis_acesso', { id: fica, ...campos, criado_em: ctx.agora(), criado_por: ctx.u.nome });
      }
      if (antes && antes.base !== base) ctx.db.run('UPDATE colaboradores SET perfil = ?, alterado_em = ? WHERE perfil_acesso = ?', base, ctx.agora(), id);
      if (antes && !podeAtuar(base)) ctx.db.run('UPDATE colaboradores SET atua_advogado = 0 WHERE perfil_acesso = ?', id);
      const mudou = antes ? oQueMudou(Acessos.emVigor(Acessos.resolver(antes)), depois) : oQueMudou(Object.fromEntries(Acessos.TELAS.map((t) => [t.id, Acessos.padraoDe(base, t.id)])), depois);
      ctx.auditar(antes ? 'perfis.acesso-mudar' : 'perfis.acesso-criar', `perfil:${fica}`, { nome, ...(antes && antes.nome !== nome ? { nomeAntes: antes.nome } : {}), base, ...(antes && antes.base !== base ? { baseAntes: antes.base } : {}), telas: mudou });
      return { ok: true, id: fica, nome };
    });
  });
  // Perfil criado: apaga (só sem ninguém nele). Perfil do escritório: volta ao padrão.
  app.post('/api/perfis/acesso-apagar', DIRETORIA, async (ctx) => {
    const id = String(ctx.corpo.id || '');
    return ctx.db.tx(() => {
      const p = Acessos.perfil(ctx.db, id);
      if (!p) throw new Erro(404, 'Este perfil não existe mais. Atualize a tela.');
      if (!p.nativo) {
        const quem = pessoasNoPerfil(ctx, id);
        if (quem.length) throw new Erro(409, `Ainda ${quem.length === 1 ? 'há 1 pessoa' : `há ${quem.length} pessoas`} neste perfil (${quem.slice(0, 5).join(', ')}${quem.length > 5 ? '…' : ''}). Troque o perfil em Colaboradores antes de apagar.`);
      } else if (!Object.keys(p.telas).length) return { ok: true, mudou: false };
      ctx.db.run('DELETE FROM perfis_acesso WHERE id = ?', id);
      ctx.auditar(p.nativo ? 'perfis.acesso-padrao' : 'perfis.acesso-apagar', `perfil:${id}`, { nome: p.nome, base: p.base, telas: p.telas });
      return { ok: true, mudou: true };
    });
  });
  // As exceções de uma pessoa: o que ela tem diferente do perfil dela. Lista vazia = nenhuma exceção.
  app.get('/api/perfis/acesso-pessoa', DIRETORIA, async (ctx) => {
    const c = linhaDe(ctx, idDe(ctx.q.get('id'), 'Pessoa'));
    if (!c || !perfilValido(c.perfil)) throw new Erro(404, 'Esta pessoa ainda não tem perfil no CRM.');
    const semAjustes = Acessos.daPessoa(ctx.db, { ...c, ajustes: '' });
    return { id: String(c.bitrix_id), nome: c.nome, perfil: { id: semAjustes.id, nome: semAjustes.nome, base: semAjustes.base }, telas: catalogo(), doPerfil: Acessos.emVigor(semAjustes), ajustes: Acessos.lerTelas(c.ajustes), podeEditar: daDiretoria(ctx) && c.perfil !== 'diretor' };
  });
  app.post('/api/perfis/acesso-pessoa', DIRETORIA, async (ctx) => {
    const id = idDe(ctx.corpo.id, 'Pessoa'), telas = Acessos.conferirTelas(ctx.corpo.telas);
    return ctx.db.tx(() => {
      const c = linhaDe(ctx, id);
      if (!c || !perfilValido(c.perfil)) throw new Erro(404, 'Esta pessoa ainda não tem perfil no CRM.');
      if (c.perfil === 'diretor') throw new Erro(400, 'Quem é da diretoria abre todas as telas, sempre: não há exceção a fazer.');
      const doPerfil = Acessos.emVigor(Acessos.daPessoa(ctx.db, { ...c, ajustes: '' })), antes = Acessos.emVigor(Acessos.daPessoa(ctx.db, c));
      const guardar = Object.fromEntries(Object.entries(telas).filter(([t, o]) => o !== doPerfil[t])), texto = Object.keys(guardar).length ? JSON.stringify(guardar) : '';
      const depois = { ...doPerfil, ...guardar };
      if (Acessos.TELAS.every((t) => depois[t.id] === 'nenhum')) throw new Erro(400, 'Telas: deixe pelo menos uma tela liberada. Para tirar todo o acesso da pessoa, use "Bloquear".');
      if (texto === c.ajustes) return { ok: true, mudou: false };
      ctx.db.upd('colaboradores', id, { ajustes: texto, alterado_em: ctx.agora() });
      ctx.auditar('perfis.acesso-pessoa', `colaborador:${id}`, { nome: c.nome, telas: oQueMudou(antes, depois) });
      return { ok: true, mudou: true, excecoes: Object.keys(guardar).length };
    });
  });

  // perfil: um dos perfis do escritório ou o id de um perfil criado ("p3"): a pessoa fica com o perfil base dele e com as telas dele.
  // Trocar de perfil tira as exceções que a pessoa tinha no anterior.
  app.post('/api/perfis/colaborador', GESTAO, async (ctx) => {
    const id = idDe(ctx.corpo.id, 'Pessoa'), escolhido = typeof ctx.corpo.perfil === 'string' ? Acessos.perfil(ctx.db, ctx.corpo.perfil) : null;
    if (!escolhido) throw new Erro(400, 'Perfil: valor inválido.');
    const perfil = escolhido.base, criado = escolhido.nativo ? '' : escolhido.id;
    const pessoa = (await ctx.bx.usuarios()).find((u) => u.id === id);
    if (!pessoa) throw new Erro(404, 'Esta pessoa não está entre os usuários ativos do Bitrix24.');
    return ctx.db.tx(() => {
      const antes = linhaDe(ctx, id), de = antes && antes.perfil ? antes.perfil : null;
      if (antes && antes.perfil === perfil && (antes.perfil_acesso || '') === criado) return { ok: true, mudou: false };
      if ((perfil === 'diretor' || de === 'diretor') && !daDiretoria(ctx)) throw new Erro(403, SO_DIRETORIA);
      // dar um perfil comum a quem a diretoria bloqueou sem perfil e depois desbloquear desfaria o bloqueio que só ela desfaz
      if (antes && !antes.ativo && talvezDiretoria(antes) && !daDiretoria(ctx)) throw new Erro(403, SO_DIRETORIA_BLOQUEADO);
      if (id === String(ctx.u.id) && antes && perfilValido(antes.perfil)) {
        throw new Erro(400, de === 'diretor' ? 'Você não pode tirar o seu próprio perfil de diretoria. Peça a outra pessoa da diretoria.' : 'Você não pode trocar o seu próprio perfil. Peça à diretoria.');
      }
      if (de === 'diretor' && antes.ativo && !outrosDiretores(ctx, id)) throw new Erro(400, ULTIMO_DIRETOR);
      if (antes) ctx.db.upd('colaboradores', id, { nome: pessoa.nome, perfil, perfil_acesso: criado, ajustes: '', alterado_em: ctx.agora(), ...(podeAtuar(perfil) ? {} : { atua_advogado: 0 }) });
      else ctx.db.ins('colaboradores', { bitrix_id: id, nome: pessoa.nome, perfil, perfil_acesso: criado, ativo: 1, criado_em: ctx.agora(), criado_por: ctx.u.nome });
      ctx.auditar(de ? 'perfis.trocar' : 'perfis.conceder', `colaborador:${id}`, { nome: pessoa.nome, de: antes && antes.perfil_acesso ? antes.perfil_acesso : de, para: escolhido.id, ...(criado ? { perfil: escolhido.nome } : {}), ...(antes && antes.ajustes ? { excecoesTiradas: Acessos.lerTelas(antes.ajustes) } : {}) });
      return { ok: true, mudou: true };
    });
  });

  // Quem não tem linha no CRM e está entre os usuários ativos do Bitrix24 também se bloqueia: a linha nasce bloqueada, sem
  // perfil, com o nome do Bitrix24 (o administrador do Bitrix24 sem perfil entra como diretoria, e é assim que a diretoria o tira).
  app.post('/api/perfis/bloquear', GESTAO, async (ctx) => {
    const id = idDe(ctx.corpo.id, 'Pessoa');
    if (id === String(ctx.u.id)) throw new Erro(400, 'Você não pode bloquear o seu próprio acesso.');
    const pessoa = linhaDe(ctx, id) ? null : (await ctx.bx.usuarios()).find((u) => u.id === id);
    return ctx.db.tx(() => {
      const c = linhaDe(ctx, id);
      if (!c && !pessoa) throw new Erro(404, 'Esta pessoa não está entre os usuários ativos do Bitrix24.');
      if (talvezDiretoria(c) && !daDiretoria(ctx)) throw new Erro(403, SO_DIRETORIA_ACESSO);
      if (!c) {
        ctx.db.ins('colaboradores', { bitrix_id: id, nome: pessoa.nome, perfil: '', ativo: 0, criado_em: ctx.agora(), criado_por: ctx.u.nome });
        ctx.auditar('perfis.bloquear', `colaborador:${id}`, { nome: pessoa.nome, perfil: null });
        return { ok: true, mudou: true };
      }
      if (!c.ativo) return { ok: true, mudou: false };
      if (c.perfil === 'diretor' && !outrosDiretores(ctx, id)) throw new Erro(400, ULTIMO_DIRETOR);
      ctx.db.upd('colaboradores', id, { ativo: 0, alterado_em: ctx.agora() });
      ctx.auditar('perfis.bloquear', `colaborador:${id}`, { nome: c.nome, perfil: c.perfil || null });
      return { ok: true, mudou: true };
    });
  });

  // Desbloquear devolve a pessoa ao perfil que ela tinha; a linha bloqueada sem perfil volta a ser "sem perfil".
  app.post('/api/perfis/desbloquear', GESTAO, async (ctx) => {
    const id = idDe(ctx.corpo.id, 'Pessoa');
    return ctx.db.tx(() => {
      const c = linhaDe(ctx, id);
      if (!c) throw new Erro(404, 'Esta pessoa não tem perfil no CRM.');
      if (talvezDiretoria(c) && !daDiretoria(ctx)) throw new Erro(403, SO_DIRETORIA_ACESSO);
      if (c.ativo) return { ok: true, mudou: false };
      ctx.db.upd('colaboradores', id, { ativo: 1, alterado_em: ctx.agora() });
      ctx.auditar('perfis.desbloquear', `colaborador:${id}`, { nome: c.nome, perfil: c.perfil || null });
      return { ok: true, mudou: true };
    });
  });

  // O aceite é da parceira, no Portal. Aqui a diretoria só define até quando ele vale (campo "Termos vencem em" da empresa).
  app.post('/api/perfis/termos-vencimento', GESTAO, async (ctx) => {
    const id = Number(idDe(ctx.corpo.id, 'Parceira')), vencimento = dataDe(ctx.corpo.vencimento, 'Vencimento', true);
    const e = await ctx.bx.empresa(id);
    if (!e || e.tipo !== IDS.tipoEmpresaParceira) throw new Erro(404, 'Empresa parceira não encontrada.');
    const aceito = diaDoAceite(e);
    if (aceito && vencimento < aceito) throw new Erro(400, `Vencimento: não pode ser antes do aceite (${br(aceito)}).`);
    const mudou = e.termosVenc !== vencimento;
    if (mudou) {
      await ctx.bx.mudarEmpresa(id, await ctx.bx.campos({ TERMOSVENC: vencimento }, 'empresa'));
      ctx.auditar('termos.vencimento', `empresa:${id}`, { nome: e.nome, de: e.termosVenc || null, para: vencimento });
    }
    return { ok: true, mudou, situacao: situacaoDoTermo({ ...e, termosVenc: vencimento }, ctx.hoje()) };
  });

  // Valor vazio tira o que o escritório definiu: volta a valer o padrão (ou "não definido"). A regra de cada tipo é do domínio.
  app.post('/api/perfis/parametro', GESTAO, async (ctx) => {
    const { chave, valor } = ctx.corpo;
    if (typeof chave !== 'string' || !Object.hasOwn(D.PARAMS, chave)) throw new Erro(400, 'Parâmetro desconhecido.');
    if (!vazio(valor) && !['string', 'number', 'boolean'].includes(typeof valor)) throw new Erro(400, `${D.PARAMS[chave].rotulo}: valor inválido.`);
    if (typeof valor === 'string' && valor.length > 20) throw new Erro(400, `${D.PARAMS[chave].rotulo}: valor inválido.`);
    return { ok: true, valor: D.definirParam(ctx, chave, typeof valor === 'string' ? valor.trim() : valor) };
  });

  app.get('/api/perfis/auditoria-exportar', GESTAO, async (ctx) => {
    const { onde, valores } = filtrosDaAuditoria(ctx.q);
    const total = ctx.db.get(`SELECT COUNT(*) AS n FROM auditoria${onde}`, ...valores).n;
    if (total > MAX_EXPORTAR) throw new Erro(400, `O filtro tem ${total} registros e a planilha leva até ${MAX_EXPORTAR}. Reduza o período.`);
    const linhas = ctx.db.all(`SELECT quando, quem_nome, quem_id, acao, alvo, detalhe FROM auditoria${onde} ORDER BY ${MAIS_RECENTE}`, ...valores);
    return { arquivo: {
      nome: `auditoria-${ctx.hoje()}.csv`, tipo: 'text/csv; charset=utf-8',
      bytes: csv([['Quando (Brasília)', 'Quem', 'Id de quem', 'Ação', 'Alvo', 'Detalhe'], ...linhas.map((l) => [horaDeBrasilia(l.quando), l.quem_nome, l.quem_id, l.acao, l.alvo, l.detalhe])]),
    } };
  });

  app.get('/api/perfis/cnpj', GESTAO, async (ctx) => {
    const n = digitosDe(ctx.q.get('n'), 14, 'CNPJ');
    if (!R.docValido(n)) throw new Erro(400, 'CNPJ: os dígitos verificadores não conferem.');
    const d = await brasilApi(`/api/cnpj/v1/${n}`);
    return {
      cnpj: n, razaoSocial: t(d.razao_social), fantasia: t(d.nome_fantasia), situacao: t(d.descricao_situacao_cadastral, 80), abertura: D.dia(d.data_inicio_atividade),
      atividade: t(d.cnae_fiscal_descricao), porte: t(d.porte, 80), natureza: t(d.natureza_juridica, 120), email: t(d.email, 120), telefone: t(d.ddd_telefone_1, 30),
      endereco: {
        cep: R.soDigitos(t(d.cep, 12)), logradouro: [t(d.descricao_tipo_de_logradouro, 40), t(d.logradouro)].filter(Boolean).join(' '), numero: t(d.numero, 20),
        complemento: t(d.complemento, 120), bairro: t(d.bairro, 120), cidade: t(d.municipio, 120), uf: t(d.uf, 2),
      },
      socios: (Array.isArray(d.qsa) ? d.qsa : []).filter(objeto).slice(0, 40).map((s) => ({ nome: t(s.nome_socio), qualificacao: t(s.qualificacao_socio, 120) })),
    };
  });

  app.get('/api/perfis/cep', GESTAO, async (ctx) => {
    const n = digitosDe(ctx.q.get('n'), 8, 'CEP');
    const d = await brasilApi(`/api/cep/v1/${n}`);
    return { cep: n, logradouro: t(d.street), bairro: t(d.neighborhood, 120), cidade: t(d.city, 120), uf: t(d.state, 2) };
  });
};
// A saída para a internet, para os testes simularem a BrasilAPI.
module.exports.rede = rede;
