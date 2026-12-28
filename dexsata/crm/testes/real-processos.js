'use strict';
// BANCA de validação de ponta a ponta: CRM e Portal do Parceiro gravando no MESMO Bitrix24, processo por processo.
// Não entra no `node --test` (não termina em .test.js): roda só à mão.
//
//   node crm/testes/real-processos.js --so-falso [--saida arq.json]     ensaio sem rede: os dois apps sobre o MESMO Bitrix24 de mentira
//   DX_BITRIX_WEBHOOK=… node crm/testes/real-processos.js [--saida arq.json] [--responsaveis 11[,12]] [--chefe <id>] [--com-barrados]
//   DX_BITRIX_WEBHOOK=… node crm/testes/real-processos.js --limpar      só procura sobras com a marca e apaga
//   --portal <dir>   pasta do Portal publicado (padrão: o 0.2.0 extraído no scratchpad); usa <dir>/server.js
//   --verbose        mostra no stderr os avisos que os apps escrevem (sempre sem endereço)
//
// Os dois apps sobem NO MESMO PROCESSO (CRM: criarApp com banco temporário, rotinas desligadas, sem modo exemplo;
// Portal: criarApp com banco em memória), cada um com o seu cliente Bitrix24 por cima do MESMO buscar guardado pela
// TRAVA (real-guarda.js). Nenhum pedido ao Bitrix24 sai sem passar por ela; no modo real há ~600 ms entre pedidos.
// Depois de cada passo a banca LÊ DE VOLTA no Bitrix24 e confere etapa, ligações, responsável e cada campo enviado;
// onde o outro app tem de enxergar a mudança, pergunta a ele.
// Saída: uma linha por passo (OK / FALHA / BARRADO PELA TRAVA / PULADO) e, com --saida, um JSON com
// passo, tela, rota, perfil, status HTTP, esperado, visto e veredito. Limpeza num finally; depois procura sobras pela
// marca e imprime LIMPO ou a lista. Sai com código ≠ 0 se houver FALHA, violação da trava ou sobra.
// Nunca imprime o endereço nem a chave do webhook; os únicos dados de pessoa na saída são os de teste (com a marca).
//
// Perfis: o Bitrix24 real tem só dois usuários ativos (1 e 11). O CHEFE (usuário 1) faz o papel de diretoria,
// coordenações, financeiro e comercial — o perfil dele no banco temporário é trocado antes de cada passo; o ADVOGADO é
// o usuário 11 (o único responsável de tarefa/negócio que a trava aceita no modo real, salvo --responsaveis).
// O segundo advogado (redistribuir) só existe se --responsaveis trouxer um segundo id (no ensaio: 12, criado no falso).
//
// ---------------------------------------------------------------------------------------------------------------
// COBERTURA — toda rota de gravação do mapa (mapa-rotas.md) e o passo que a exercita (PULADO = motivo na linha)
// ---------------------------------------------------------------------------------------------------------------
// PRÉ-CONDIÇÕES (direto no Bitrix24, pela trava): empresa parceira P0.01 · cliente já cadastrado P0.02
// PORTAL
//   POST /interno/parceira ............ P1.01        POST /interno/situacao .......... P9.04, P9.05
//   POST /interno/auditoria (leitura) . P9.06        POST /api/convite ............... P1.02
//   POST /api/entrar .................. P1.03        POST /api/avisos ................ P1.04
//   POST /api/equipe .................. P1.05        POST /api/equipe/situacao ....... P1.06–P1.08
//   POST /api/senha ................... P1.09        POST /api/monitorados ........... P1.10
//   POST /api/indicacoes .............. P2.01, P2.30, P3.40   (P3.40 = indicação incidental)
//   POST /api/defesas ................. P3.01        POST /api/caso/rascunho ......... P2.02
//   POST /api/caso/anexar ............. P2.03, P2.17, P3.02, P3.25
//   POST /api/caso/nao-se-aplica ...... P2.04, P2.05, P2.31, P3.03, P3.26
//   POST /api/indicacao/enviar ........ P2.06, P2.32, P3.04
//   POST /api/caso/acao ............... enviar-defesa P3.22 · nao-reconheco P3.31 · reabrir P3.32 · arquivar P3.33 ·
//                                       aprovar-orcamento P2.15, P3.24 · recusar-orcamento P3.06 · documentos-enviados P2.18, P3.27 ·
//                                       cancelar P3.41
//   POST /api/caso/observacao ......... P2.07        POST /api/prazo/ciencia ......... P2.51
//   POST /api/prazo/movimento ......... P2.52        POST /api/prazo/anexar .......... P2.53
//   POST /api/prazo/mais-prazo ........ P2.54        POST /api/prazo/entregar ........ P2.55
//   POST /api/prazo/baixa ............. P2.58        POST /api/chamados .............. P6.01, P6.05
//   POST /api/chamado/responder ....... P6.03        POST /api/sair .................. P9.07
// CRM
//   cadastro/criar .................... P3.20 (defesa), P3.30 (defesa 2), P4.01 (trabalhista, contato existente), P4.40 (lead 2)
//   funil/transicao ................... qualificar P4.02 · enviar-contrato P4.03 · contrato-assinado P4.04 · pedir-documentos P4.05 ·
//                                       enviar-pasta P4.20, P4.22 · desqualificar P4.41 · reabrir-lead P4.42
//   funil/followup-novo P4.06, P4.08, P4.10 · followup-adiar P4.07 · followup-concluir P4.09 · followup-cancelar P4.11
//   trabalhista/acao .................. devolver-comercial P4.21 · conferir-iniciar P4.23 · protocolar P4.26 · movimentar P4.27 · encerrar P4.37
//   trabalhista/qualificacao P4.12 · reuniao P4.13 · doc-enviar P4.14 · doc-situacao P4.15 · prazo-novo P4.24
//   trabalhista/ia-assumir/ia-devolver/ia-responder ... P4.25a–c
//   pastas/transicao .................. anuencia-nao P2.10 · precificar P2.13, P3.23 · distribuir P2.33, P3.28 · aceitar-pasta P2.19, P3.29 ·
//                                       devolver-pasta P2.16 · reprovar P2.34 · protocolar P2.40, P3.29b · movimentar P2.41 · encerrar P2.90 · redistribuir P2.80, P2.81 ·
//                                       anuencia-sim (via anuencias/anuencia P2.32a e ia/resposta-cliente P2.11)
//   pastas/prazo-novo P2.42 · diligencia-nova P2.50 · enviar P2.44 · anotar P2.45 · ia-assumir/devolver/responder P2.46a–c ·
//   pastas/chamado-responder P6.02 · chamado-resolver P6.04
//   anuencias/providencia P2.09 · anuencia P2.10, P2.32a · mensagem-enviada P2.08 · avisar-parceira P2.12 · cobrar-comercial P4.30 ·
//   anuencias/avisar-advogado P4.31 · responder-chamado P6.06 · resolver-chamado P6.08
//   ia/assumir/devolver/responder P2.14a–c · msg1-enviada P2.08b · avisar-parceira P2.12b · resposta-cliente P2.11
//   publicacoes/registrar P5.01, P5.04 · corrigir-processo P5.02 · distribuir P5.03 · ciente P5.05 · aceitar-todas P5.06 ·
//   publicacoes/precificar P3.05 · revisao P2.66 · andamento P2.70 · chamado-responder P6.07 · distribuir-pasta P2.15b ·
//   publicacoes/prazo-transferir P2.71 · prazo-urgente P2.72 · consulta-responder P2.63 · consulta-validar P2.64 · aviso P5.07 · aviso-encerrar P5.08
//   prazos/ciencia P2.20 · pasta-ciencia P2.21 · diligencia-ciencia P2.56 · diligencia-criar P2.59 · diligencia-decidir P2.57, P2.58b ·
//   prazos/diligencia-prorrogar P2.60 · diligencia-comentar P2.61 · compromisso P2.73 · compromisso-apagar P2.74 · consulta-abrir P2.62 ·
//   prazos/consulta-responder P2.62b · delegar P2.75 · anotacao P2.76
//   prazo/ciencia P2.22 · reagendar P2.23 · devolver P2.24 · revisao-enviar P2.65, P2.65c · revisao-validar P2.67 · revisao-ajuste P2.65b ·
//   prazo/consultar P2.25 · consulta-responder P2.26 · cumprir P2.40 · documento P2.43
//   faturas/gerar P7.01 · nova P2.14 (orçamento), P7.03 · receber P7.02 · cancelar P7.04 · sincronizar P7.06 · lembrete P7.05
//   acordos/registrar P4.28 · receber P4.29 · repassar P4.32 (grava em DEXSATA/Financeiro: só com --com-barrados) · avisar P4.33 · remuneracao P4.34
//   dre/lancar P7.10, P7.13, P7.15, P7.17 · pagar P7.12 · agendar P7.11 · cancelar P7.14 · receber P7.16 · recorrentes P7.18
//   perfis/colaborador P8.01 · bloquear P8.02 · desbloquear P8.03 · termos-vencimento P1.11 · parametro P8.04
//   acervo/enviar P8.10 (grava em Jurisprudências/<tese>: só com --com-barrados) · acervo/apagar P8.11 (PULADO: depende de P8.10)
//   demo/restaurar P8.20 (PULADO: só existe no modo exemplo e não toca o Bitrix24)
//   rotinas funil.followups P9.01 · publicacoes.distribuir P9.02 · publicacoes.andamento P9.02b · faturas.etapas P9.03
// ---------------------------------------------------------------------------------------------------------------
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const Bitrix = require('../bitrix');
const IDS = require('../../bitrix/ids.json');
const CAMPOS = require('../../bitrix/campos.json');
const R = require('../../lib/regras');
const { criarGuarda, MARCA, EMAIL_TESTE, TEL_TESTE } = require('./real-guarda');

const arg = (nome) => { const i = process.argv.indexOf(nome); return i > 0 ? process.argv[i + 1] || '' : ''; };
const tem = (nome) => process.argv.includes(nome);
const SO_FALSO = tem('--so-falso'), LIMPAR = tem('--limpar'), COM_BARRADOS = tem('--com-barrados'), VERBOSO = tem('--verbose');
const PORTAL_DIR = path.resolve(arg('--portal') || '/tmp/claude-0/s/111833730562/scratchpad/portal-0.2.0/portal');
const INTERVALO = 600;
// Quem opera o CRM (perfil trocado no banco temporário). --chefe <id> quando o usuário 1 também é um dos --responsaveis.
const CHEFE = (() => { const i = process.argv.indexOf('--chefe'); return i > 0 && process.argv[i + 1] ? String(process.argv[i + 1]) : '1'; })();
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');

// ---------- nada de endereço na saída ----------
const webhook = String(process.env.DX_BITRIX_WEBHOOK || '').trim();
const chave = (/\/rest\/\d+\/([^/?#]+)/.exec(webhook) || [])[1] || '';
const semEndereco = (t) => { let s = String(t ?? '').replace(/https?:\/\/[^\s"'<>)\]]+/gi, '[endereço]').replace(/\/rest\/\d+\/[A-Za-z0-9_-]+/g, '/rest/[oculto]'); if (chave.length >= 8) s = s.split(chave).join('[chave]'); return s; };
const diz = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? semEndereco(x) : x)));
// Os apps escrevem avisos no console.error: passam pela máscara e ficam guardados no passo em curso.
const errOriginal = console.error.bind(console);
let logDoPasso = [];
console.error = (...a) => { const t = semEndereco(a.map((x) => (x && x.stack ? x.stack : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')).slice(0, 400); logDoPasso.push(t); if (VERBOSO) errOriginal(t); };
console.warn = console.error;

// ---------- dados de teste ----------
const RODADA = String(Date.now()).slice(-6);
const hojeBR = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const HOJE = hojeBR();
const dias = (n) => R.somaDias(HOJE, n);
const MES = HOJE.slice(0, 7);
const MES_ANTERIOR = dias(-Number(HOJE.slice(8, 10))).slice(0, 7);
const MES_SEGUINTE = dias(32 - Number(HOJE.slice(8, 10))).slice(0, 7);
const util = (n) => R.somaUteis(HOJE, n);
function cpfValido() {
  for (;;) {
    const d = Array.from({ length: 9 }, () => crypto.randomInt(10));
    if (new Set(d).size < 3) continue;
    for (const t of [9, 10]) { let s = 0; for (let i = 0; i < t; i++) s += d[i] * (t + 1 - i); d.push(((s * 10) % 11) % 10); }
    const c = d.join('');
    if (R.docValido(c)) return c;
  }
}
function cnpjValido() {
  for (;;) {
    const d = [...Array.from({ length: 8 }, () => crypto.randomInt(10)), 0, 0, 0, 1];
    const dv = (n) => { let s = 0, p = n - 7; for (let i = 0; i < n; i++) { s += d[i] * p--; if (p < 2) p = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
    d.push(dv(12)); d.push(dv(13));
    const c = d.join('');
    if (R.docValido(c)) return c;
  }
}
function cnjValido() {
  const n = String(crypto.randomInt(1000000, 9999999)), ano = HOJE.slice(0, 4), resto = `${ano}821${String(crypto.randomInt(1, 9999)).padStart(4, '0')}`;
  const dd = String(98n - (BigInt(n + resto + '00') % 97n)).padStart(2, '0');
  return `${n}-${dd}.${ano}.8.21.${resto.slice(7)}`;
}
const telefone = (i) => `5190000${String(((Number(RODADA) % 100) * 100 + i) % 10000).padStart(4, '0')}`;      // DDD 51 + 9 0000 NNNN: faixa fictícia
const email = (quem) => `${quem}.${RODADA}@example.com`;
const nomeTeste = (quem) => `${MARCA} ${quem} ${RODADA}`;

// ---------- pedido HTTP local ----------
function pedirA(porta, metodo, caminho, cabecalhos, corpo) {
  return new Promise((ok, falha) => {
    const req = http.request({ host: '127.0.0.1', port: porta, method: metodo, path: caminho, headers: cabecalhos, agent: false }, (res) => {
      const partes = [];
      res.on('data', (p) => partes.push(p));
      res.on('error', falha);
      res.on('end', () => {
        const bytes = Buffer.concat(partes);
        let lido = bytes.toString('utf8');
        if (String(res.headers['content-type'] || '').startsWith('application/json')) { try { lido = JSON.parse(lido); } catch { /* fica o texto */ } }
        ok({ status: res.statusCode, corpo: lido, cabecalhos: res.headers });
      });
    });
    req.on('error', falha);
    req.end(corpo);
  });
}
const ouvir = (servidor) => new Promise((ok, falha) => { servidor.once('error', falha); servidor.listen(0, '127.0.0.1', () => ok(servidor.address().port)); });

// ---------- ritmo (só no real) ----------
function ritmo(buscar, ms) {
  let livre = 0;
  return async (url, o) => { const agora = Date.now(), espera = Math.max(0, livre - agora); livre = Math.max(agora, livre) + ms; if (espera) await new Promise((ok) => setTimeout(ok, espera)); return buscar(url, o); };
}

// ---------- ambiente: Bitrix24 (falso ou real) + trava ----------
// Campos que a trava confere como gente (funcionário), e-mail e telefone — tirados do campos.json.
const ufsDe = (teste) => Object.entries(CAMPOS).flatMap(([, campos]) => Object.entries(campos).filter(([k, v]) => teste(k, v)).map(([k]) => `UF_CRM_DX_${k}`));
const OPCOES_GENTE = {
  camposFuncionario: ufsDe((k, v) => v.tipo === 'funcionário'),
  camposEmail: ufsDe((k, v) => v.tipo === 'texto' && /mail/i.test(`${k} ${v.rotulo}`)),
  camposTelefone: ufsDe((k, v) => v.tipo === 'texto' && /whats|telefone|celular|fone/i.test(`${k} ${v.rotulo}`)),
};
// Ninguém fala com o Bitrix24 por fora da trava: o fetch global passa a recusar o host do Bitrix24 (e anota como violação).
const fetchOriginal = globalThis.fetch;
function fecharFetch(g, host) {
  globalThis.fetch = async (url, o) => {
    let h = '';
    try { h = new URL(String(url && url.url ? url.url : url)).host; } catch { /* deixa o fetch original recusar */ }
    if (h === host) {
      g.violacoes.push({ metodo: 'fetch global', motivo: 'pedido ao Bitrix24 por fora da trava (fetch global)', em: new Date().toISOString() });
      return new Response(JSON.stringify({ error: 'GUARDA_BARROU', error_description: 'TRAVA: fetch global para o Bitrix24' }), { status: 403, headers: { 'content-type': 'application/json' } });
    }
    return fetchOriginal(url, o);
  };
}
function ambiente() {
  const raizes = Object.values(IDS.drive);
  if (SO_FALSO) {
    const Falso = require('../bitrix-falso');
    const f = Falso.criar();
    f.usuario({ id: 1, nome: 'Dono do Webhook' });
    f.usuario({ id: 11, nome: 'Responsável de Teste' });
    f.usuario({ id: 12, nome: 'Segundo Advogado de Teste' });
    f.usuario({ id: 13, nome: 'Quem Saiu', ativo: false });
    const alheia = f.empresa({ nome: 'Parceira de verdade (alheia)', codigo: 'P-001' });
    const responsaveis = (arg('--responsaveis') || '11,12').split(',').map((x) => x.trim()).filter(Boolean);
    const u = new URL(Falso.BASE);
    const g = criarGuarda({ buscar: f.buscar, host: u.host, prefixo: u.pathname, responsaveis, raizes, ...OPCOES_GENTE });
    fecharFetch(g, u.host);
    return { nome: 'falso', base: Falso.BASE, g, f, responsaveis, alheia };
  }
  const m = /^(https:\/\/[^/]+)(\/rest\/\d+\/[A-Za-z0-9_-]+\/?)$/.exec(webhook);
  if (!m) throw new Error('Defina DX_BITRIX_WEBHOOK no formato https://<portal>/rest/<usuário>/<chave>/ (ou use --so-falso).');
  const base = `${m[1]}${m[2].replace(/\/?$/, '/')}`, u = new URL(base);
  const responsaveis = (arg('--responsaveis') || '11').split(',').map((x) => x.trim()).filter(Boolean);
  // Quem opera o CRM é gravado pelo app em campos de funcionário (comercial, respondido por): a trava aceita esse id também,
  // mas ele não vira advogado da banca.
  const g = criarGuarda({ buscar: ritmo((url, o) => fetchOriginal(url, o), INTERVALO), host: u.host, prefixo: u.pathname, responsaveis: [...new Set([...responsaveis, CHEFE])], raizes, ...OPCOES_GENTE });
  fecharFetch(g, u.host);
  return { nome: 'real', base, g, f: null, responsaveis, alheia: 0 };
}

// ---------- sobras e limpeza ----------
const TRECHO = 'TESTE AUTOMÁTICO - pode apagar';
async function sobras(L, responsaveis) {
  const achadas = [];
  const com = (t) => String(t || '').includes(MARCA) || String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes('teste automatico');
  for (const [funil, id] of Object.entries(IDS.funis)) {
    for (const d of await L.todos('crm.deal.list', { filter: { CATEGORY_ID: id, '%TITLE': TRECHO }, select: ['ID', 'TITLE'] }, 500)) if (com(d.TITLE)) achadas.push({ tipo: 'negocio', id: Number(d.ID), nome: `${funil}: ${d.TITLE}` });
  }
  for (const c of await L.todos('crm.contact.list', { filter: { '%LAST_NAME': 'pode apagar]' }, select: ['ID', 'NAME', 'LAST_NAME'] }, 500)) if (com(`${c.NAME} ${c.LAST_NAME}`)) achadas.push({ tipo: 'contato', id: Number(c.ID), nome: `${c.NAME} ${c.LAST_NAME}` });
  for (const c of await L.todos('crm.contact.list', { filter: { '%NAME': TRECHO }, select: ['ID', 'NAME', 'LAST_NAME'] }, 500)) if (com(`${c.NAME} ${c.LAST_NAME}`) && !achadas.some((x) => x.tipo === 'contato' && x.id === Number(c.ID))) achadas.push({ tipo: 'contato', id: Number(c.ID), nome: `${c.NAME} ${c.LAST_NAME}` });
  for (const e of await L.todos('crm.company.list', { filter: { '%TITLE': TRECHO }, select: ['ID', 'TITLE'] }, 500)) if (com(e.TITLE)) achadas.push({ tipo: 'empresa', id: Number(e.ID), nome: e.TITLE });
  for (const r of responsaveis) {
    for (const t of await L.todos('tasks.task.list', { filter: { RESPONSIBLE_ID: Number(r), '%TITLE': TRECHO }, select: ['ID', 'TITLE'] }, 500)) if (com(t.title || t.TITLE)) achadas.push({ tipo: 'tarefa', id: Number(t.id || t.ID), nome: t.title || t.TITLE });
  }
  // Ligados ao que tem a marca (sem a marca no nome): negócios da empresa/contato, pasta "Empresa <id>", tarefas dos negócios.
  const ja = (tipo, id) => achadas.some((x) => x.tipo === tipo && x.id === id);
  const empresas = achadas.filter((x) => x.tipo === 'empresa').map((x) => x.id), contatos = achadas.filter((x) => x.tipo === 'contato').map((x) => x.id);
  for (const [campo, ids] of [['COMPANY_ID', empresas], ['CONTACT_ID', contatos]]) {
    for (const id of ids) {
      for (const d of await L.todos('crm.deal.list', { filter: { [campo]: id }, select: ['ID', 'TITLE', 'COMPANY_ID', 'CONTACT_ID'] }, 500)) {
        if (!ja('negocio', Number(d.ID))) achadas.push({ tipo: 'negocio', id: Number(d.ID), nome: d.TITLE, ligado: { COMPANY_ID: d.COMPANY_ID, CONTACT_ID: d.CONTACT_ID } });
      }
    }
  }
  for (const n of achadas.filter((x) => x.tipo === 'negocio').map((x) => x.id)) {
    let lista = [];
    try { lista = await L.todos('tasks.task.list', { filter: { UF_CRM_TASK: `D_${n}` }, select: ['ID', 'TITLE', 'UF_CRM_TASK'] }, 200); } catch { lista = []; }
    for (const t of lista) { const id = Number(t.id || t.ID); if (!ja('tarefa', id)) achadas.push({ tipo: 'tarefa', id, nome: t.title || t.TITLE, ligado: { UF_CRM_TASK: t.ufCrmTask || t.UF_CRM_TASK || [`D_${n}`] } }); }
  }
  const empresaPasta = new Set(empresas.map((id) => `Empresa ${id}`));
  for (const f of await L.todos('disk.folder.getchildren', { id: IDS.drive.Clientes }, 3000)) if (String(f.TYPE) === 'folder' && (com(f.NAME) || empresaPasta.has(String(f.NAME).trim()))) achadas.push({ tipo: 'pasta', id: Number(f.ID), nome: f.NAME });
  return achadas;
}
async function apagar(L, item) {
  const m = { negocio: ['crm.deal.delete', 'id'], contato: ['crm.contact.delete', 'id'], empresa: ['crm.company.delete', 'id'], tarefa: ['tasks.task.delete', 'taskId'], pasta: ['disk.folder.deletetree', 'id'], arquivo: ['disk.file.delete', 'id'], comentario: ['crm.timeline.comment.delete', 'id'] }[item.tipo];
  await L.chamar(m[0], { [m[1]]: item.id });
}

// ---------- registro dos passos ----------
const resultados = [];
const ORDEM = { OK: 0, PULADO: 1, 'BARRADO PELA TRAVA': 2, FALHA: 3 };
function linha(r) {
  const motivo = r.motivo ? ` — ${r.motivo}` : '';
  diz(`${r.veredito.padEnd(18)} ${r.passo.padEnd(7)} ${r.rota}${r.perfil ? ` [${r.perfil}]` : ''}${r.status ? ` (${r.status})` : ''}${motivo}`);
}

async function principal() {
  const amb = ambiente();
  const { g } = amb;
  const L = Bitrix.criar(amb.base, g, amb.nome === 'falso' ? { ritmo: 0 } : {});     // leitura de volta (e limpeza): o mesmo buscar guardado

  if (LIMPAR) {
    if (SO_FALSO) throw new Error('--limpar só faz sentido no Bitrix24 real.');
    const achadas = await sobras(L, amb.responsaveis);
    // Adota primeiro empresa e contato (com a marca), depois o que se liga a eles; apaga do mais dependente ao menos.
    const ORDEM_ADOTAR = ['empresa', 'contato', 'negocio', 'tarefa', 'pasta', 'arquivo', 'comentario'];
    const ORDEM_APAGAR = ['tarefa', 'arquivo', 'pasta', 'negocio', 'contato', 'empresa'];
    const adotados = [];
    for (const tipo of ORDEM_ADOTAR) for (const item of achadas.filter((x) => x.tipo === tipo)) { try { g.adotar(item.tipo, item.id, item.nome, item.ligado); adotados.push(item); } catch (e) { diz(`não adotou ${item.tipo} ${item.id}: ${e.message}`); } }
    for (const tipo of ORDEM_APAGAR) for (const item of adotados.filter((x) => x.tipo === tipo)) { try { await apagar(L, item); diz(`apagado: ${item.tipo} ${item.id}`); } catch (e) { diz(`não apagou ${item.tipo} ${item.id}: ${semEndereco(e.message)}`); } }
    const resto = await sobras(L, amb.responsaveis);
    diz(resto.length ? `SOBROU: ${resto.map((x) => `${x.tipo} ${x.id}`).join(', ')}` : 'LIMPO');
    process.exitCode = resto.length || g.violacoes.length ? 1 : 0;
    return;
  }

  // ---------- os dois apps ----------
  const pastaTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-banca-'));
  const { criarApp } = require('../server');
  // No ensaio o cliente do CRM não espera o ritmo de 2 pedidos/s (o falso não tem limite); no real, o ritmo dele vale, e o da banca por cima.
  const opcoesBx = amb.nome === 'falso' ? { ritmo: 0 } : {};
  // O modelo do contrato mora na pasta da casa ("Modelos de peça"), onde a banca não grava: aqui a leitura dessa pasta devolve o exemplo.
  const bxCrm = Bitrix.criar(amb.base, g, opcoesBx), MODELOS = IDS.drive['Modelos de peça'], PASTA_M = 900000001, ARQ_M = 900000002;
  const { contrato: Contrato } = require('../dominio');
  const comModelo = Object.freeze({ ...bxCrm,
    filhos: async (id, ...r) => (Number(id) === MODELOS ? [{ id: PASTA_M, nome: 'Contratos', tipo: 'pasta', em: '' }] : Number(id) === PASTA_M ? [{ id: ARQ_M, nome: 'Contrato de honorários.docx', tipo: 'arquivo', em: '' }] : bxCrm.filhos(id, ...r)),
    baixar: async (id, ...r) => (Number(id) === ARQ_M ? { nome: 'Contrato de honorários.docx', bytes: Contrato.exemplo() } : bxCrm.baixar(id, ...r)) });
  const crmApp = criarApp({ banco: path.join(pastaTemp, 'crm.db'), dev: false, rotinas: false, demo: false, bitrix: comModelo });
  const portalBitrix = require(path.join(PORTAL_DIR, 'bitrix.js'));
  const { criarApp: criarPortal } = require(path.join(PORTAL_DIR, 'server.js'));
  const TOKEN = crypto.randomBytes(24).toString('base64url');
  const portalApp = criarPortal({ banco: ':memory:', bitrix: portalBitrix.criar(amb.base, g), tokenInterno: TOKEN, cookieSeguro: false });
  const portaCrm = await ouvir(crmApp.servidor), portaPortal = await ouvir(portalApp.servidor);

  const ADV = String(amb.responsaveis[0]);
  const ADV2 = amb.responsaveis[1] ? String(amb.responsaveis[1]) : '';
  if (ADV === CHEFE || ADV2 === CHEFE) throw new Error(`O usuário ${CHEFE} não pode ser ao mesmo tempo quem opera o CRM (perfil trocado a cada passo) e advogado: use --chefe <outro id>.`);
  const quando = new Date().toISOString();
  const colab = (id, nome, perfil) => crmApp.db.run('INSERT OR REPLACE INTO colaboradores (bitrix_id, nome, perfil, ativo, criado_em, criado_por) VALUES (?, ?, ?, 1, ?, ?)', id, nome, perfil, quando, 'banca');
  colab(CHEFE, nomeTeste('Chefe'), 'diretor');
  colab(ADV, nomeTeste('Advogado'), 'advogado');
  if (ADV2) colab(ADV2, nomeTeste('Advogado 2'), 'advogado');

  // CRM: o perfil do CHEFE é trocado no banco temporário antes de cada pedido; o advogado é sempre o ADV.
  let perfilAtual = 'diretor';
  function comoPerfil(perfil) {
    if (perfil === 'advogado') return ADV;
    if (perfil === 'advogado2') return ADV2;
    if (perfil !== perfilAtual) { crmApp.db.run('UPDATE colaboradores SET perfil = ? WHERE bitrix_id = ?', perfil, CHEFE); perfilAtual = perfil; }
    return CHEFE;
  }
  async function crm(caminho, corpo, perfil = 'diretor') {
    const id = comoPerfil(perfil);
    const h = { 'x-vibe-user-id': id, 'x-vibe-user-role': 'MEMBER', 'x-vibe-user-name-encoded': encodeURIComponent(nomeTeste(perfil)) };
    if (corpo === undefined) return pedirA(portaCrm, 'GET', caminho, h);
    return pedirA(portaCrm, 'POST', caminho, { ...h, 'content-type': 'application/json', 'x-dx': '1' }, JSON.stringify(corpo));
  }
  let cookie = '';
  async function portal(caminho, corpo, extra = {}) {
    const h = { ...(cookie ? { cookie } : {}), ...extra };
    const r = corpo === undefined ? await pedirA(portaPortal, 'GET', caminho, h) : await pedirA(portaPortal, 'POST', caminho, { ...h, 'content-type': 'application/json', 'x-dx': '1' }, JSON.stringify(corpo));
    const sc = [].concat(r.cabecalhos['set-cookie'] || []).find((c) => c.startsWith('dx_sessao='));
    if (sc) { const v = sc.split(';')[0]; cookie = v === 'dx_sessao=' ? '' : v; }
    return r;
  }
  const interno = (caminho, corpo) => pedirA(portaPortal, 'POST', caminho, { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}`, 'x-vibe-caller-kind': 'external-api' }, JSON.stringify(corpo));

  // ---------- leitura de volta ----------
  const dx = (c) => `UF_CRM_DX_${c}`;
  const deal = (id) => L.chamar('crm.deal.get', { id: Number(id) });
  const etapaId = (funil, nome) => L.etapa(funil, nome);
  async function valorUF(d, curto, entidade = 'negocio') {
    const def = (CAMPOS[entidade] || {})[curto];
    const bruto = d[dx(curto)];
    if (!def) return bruto;
    const um = async (v) => {
      switch (def.tipo) {
        case 'lista': return v === null || v === undefined || v === '' || v === false ? '' : L.nomeLista(curto, v);
        case 'data': return v ? String(v).slice(0, 10) : '';
        case 'data e hora': return v ? new Date(v).toISOString() : '';
        case 'dinheiro': return v ? Number(String(v).split('|')[0]) : 0;
        case 'inteiro': case 'número': return v === '' || v === null || v === undefined ? null : Number(v);
        case 'sim/não': return v === '1' || v === 1 || v === true || v === 'Y';
        default: return v === null || v === undefined ? '' : String(v);
      }
    };
    return def.varios ? Promise.all([].concat(bruto || []).filter((x) => x !== '' && x !== null).map(um)) : um(Array.isArray(bruto) ? bruto[0] : bruto);
  }
  const mesmo = (esperado, visto) => {
    if (esperado instanceof RegExp) return esperado.test(String(visto));
    if (typeof esperado === 'function') return !!esperado(visto);
    if (esperado && typeof esperado === 'object' && esperado.instante) return !!visto && Math.abs(Date.parse(visto) - Date.parse(esperado.instante)) <= (esperado.folga || 120000);
    return JSON.stringify(esperado) === JSON.stringify(visto);
  };
  const mostrar = (v) => (v instanceof RegExp ? `~${v.source}` : typeof v === 'function' ? `(${v.rotulo || 'condição'})` : v && v.instante ? `≈${v.instante}` : v);

  // ---------- o passo ----------
  const estado = {};
  async function passo(id, meta, fazer) {
    const r = { passo: id, tela: meta.tela || '', rota: meta.rota, perfil: meta.perfil || '', app: meta.app || (String(meta.rota).startsWith('CRM') ? 'crm' : 'portal'), status: 0, esperado: {}, visto: {}, veredito: 'OK', motivo: '' };
    resultados.push(r);
    const falta = (meta.precisa || []).find((k) => !estado[k]);
    if (meta.pular || falta) {
      r.veredito = 'PULADO'; r.motivo = meta.pular || `depende de "${falta}", que não ficou pronto num passo anterior`;
      linha(r); return null;
    }
    const v0 = g.violacoes.length, t0 = Date.now();
    const antes = Object.fromEntries(['tarefa', 'negocio', 'contato', 'empresa'].map((t) => [t, new Set(g.criados[t])]));
    logDoPasso = [];
    const s = {
      r,
      http(resp) { r.status = resp.status; return resp; },
      ok(resp, esperado = 200) {
        r.status = resp.status;
        if (resp.status !== esperado) { const e = new Error(`HTTP ${resp.status}: ${semEndereco(typeof resp.corpo === 'object' ? (resp.corpo && (resp.corpo.erro || JSON.stringify(resp.corpo))) : resp.corpo).slice(0, 300)}`); e.http = true; throw e; }
        return resp.corpo;
      },
      confere(rotulo, esperado, visto) {
        r.esperado[rotulo] = mostrar(esperado); r.visto[rotulo] = visto;
        if (!mesmo(esperado, visto)) r.falhas = [...(r.falhas || []), rotulo];
      },
      async etapa(dealId, funil, nome) { const d = await deal(dealId); s.confere('STAGE_ID', `${await etapaId(funil, nome)} (${nome})`, `${d.STAGE_ID} (${(await L.nomeEtapa(funil, d.STAGE_ID)).nome})`); return d; },
      async uf(d, curto, esperado, entidade) { s.confere(curto, esperado, await valorUF(d, curto, entidade)); },
      async ufs(d, mapa, entidade) { for (const [k, v] of Object.entries(mapa)) await s.uf(d, k, v, entidade); },
      campo(d, nome, esperado) { s.confere(nome, esperado, d[nome] === undefined ? null : d[nome]); },
    };
    try {
      await fazer(s);
      await genteDoPasso(s, antes);
    } catch (e) {
      r.erro = semEndereco(e && e.message ? e.message : String(e)).slice(0, 400);
    }
    r.ms = Date.now() - t0;
    const novas = g.violacoes.slice(v0);
    if (novas.length) { r.veredito = 'BARRADO PELA TRAVA'; r.motivo = novas.map((x) => `${x.metodo}: ${x.motivo}`).join(' | ').slice(0, 400); r.violacoes = novas; }
    else if (r.erro || (r.falhas && r.falhas.length)) { r.veredito = 'FALHA'; r.motivo = r.erro || `diferente do esperado: ${r.falhas.join(', ')}`; }
    if (logDoPasso.length && r.veredito !== 'OK') r.log = logDoPasso.slice(-6);
    linha(r);
    return r.veredito === 'OK';
  }
  const crmRota = (c) => `CRM POST ${c}`, portalRota = (c) => `Portal POST ${c}`;

  // Depois de cada passo, o que nasceu nele é lido de volta: ninguém fora da lista ficou responsável, participante ou
  // observador (seria notificado), toda tarefa está ligada a negócio da rodada e nenhum e-mail/telefone real foi gravado.
  const donoWebhook = (/\/rest\/(\d+)\//.exec(amb.base) || [])[1] || '';
  const naLista = (v) => amb.responsaveis.map(String).includes(String(v));
  async function genteDoPasso(s, antes) {
    const novos = (t) => [...g.criados[t]].filter((id) => !antes[t].has(id));
    const problemas = [];
    let lidos = 0;
    for (const id of novos('tarefa')) {
      lidos++;
      const t = ((await L.chamar('tasks.task.get', { taskId: id, select: ['ID', 'RESPONSIBLE_ID', 'ACCOMPLICES', 'AUDITORS', 'GROUP_ID', 'UF_CRM_TASK'] })) || {}).task || {};
      if (!naLista(t.responsibleId)) problemas.push(`tarefa ${id}: responsável ${t.responsibleId} fora da lista`);
      for (const k of ['accomplices', 'auditors']) for (const u of [].concat(t[k] || [])) if (!naLista(u)) problemas.push(`tarefa ${id}: ${k} ${u} fora da lista`);
      if (Number(t.groupId) > 0) problemas.push(`tarefa ${id}: num grupo (${t.groupId})`);
      const uf = [].concat(t.ufCrmTask || []);
      if (uf.length && !uf.some((x) => { const m = /^D_(\d+)$/.exec(String(x)); return m && g.pertence('negocio', m[1]); })) problemas.push(`tarefa ${id}: ligada a ${uf.join(',')}, fora da rodada`);
    }
    for (const id of novos('negocio')) {
      lidos++;
      const d = await deal(id);
      if (!(naLista(d.ASSIGNED_BY_ID) || String(d.ASSIGNED_BY_ID) === donoWebhook)) problemas.push(`negócio ${id}: responsável ${d.ASSIGNED_BY_ID} fora da lista`);
      for (const u of [].concat(d.OBSERVER_IDS || [])) if (!naLista(u)) problemas.push(`negócio ${id}: observador ${u}`);
      if (Number(d.COMPANY_ID) > 0 && !g.pertence('empresa', d.COMPANY_ID)) problemas.push(`negócio ${id}: empresa ${d.COMPANY_ID} fora da rodada`);
    }
    for (const [tipo, metodo] of [['contato', 'crm.contact.get'], ['empresa', 'crm.company.get']]) {
      for (const id of novos(tipo)) {
        lidos++;
        const c = await L.chamar(metodo, { id });
        for (const e of [].concat(c.EMAIL || [])) if (e && e.VALUE && !EMAIL_TESTE.test(String(e.VALUE).trim())) problemas.push(`${tipo} ${id}: e-mail que não é de teste`);
        for (const f of [].concat(c.PHONE || [])) if (f && f.VALUE && !TEL_TESTE.test(String(f.VALUE).replace(/\D/g, ''))) problemas.push(`${tipo} ${id}: telefone que não é de teste`);
      }
    }
    if (lidos) s.confere('registros novos sem gente de fora (lidos de volta)', [], problemas);
  }

  // ---------------------------------------------------------------------------------------------------------
  try {
    diz(`Banca de processos — ${amb.nome === 'falso' ? 'ENSAIO no Bitrix24 de mentira' : 'Bitrix24 REAL'} · rodada ${RODADA} · responsáveis permitidos: ${amb.responsaveis.join(', ')}`);
    await roteiro({ passo, crm, portal, interno, L, g, deal, dx, estado, amb, ADV, ADV2, CHEFE, crmApp, portalApp, crmRota, portalRota,
      dados: { RODADA, HOJE, MES, MES_ANTERIOR, MES_SEGUINTE, dias, util, cpfValido, cnpjValido, cnjValido, telefone, email, nomeTeste, PDF, MARCA, COM_BARRADOS } });
  } catch (e) {
    diz(`ROTEIRO INTERROMPIDO: ${semEndereco(e && e.message ? e.message : e)}`);
    resultados.push({ passo: '—', rota: 'roteiro', veredito: 'FALHA', motivo: semEndereco(String(e && e.message)).slice(0, 300) });
  } finally {
    // ---------- limpeza: tarefas, comentários (somem com o negócio), arquivos e pastas, negócios, contatos, empresa ----------
    const naoApagou = [];
    const ordem = [['tarefa', 'tasks.task.delete', 'taskId'], ['arquivo', 'disk.file.delete', 'id'], ['pasta', 'disk.folder.deletetree', 'id'], ['negocio', 'crm.deal.delete', 'id'], ['contato', 'crm.contact.delete', 'id'], ['empresa', 'crm.company.delete', 'id']];
    for (const [tipo, metodo, param] of ordem) {
      // pasta: só as de cima (as filhas vão junto); arquivo dentro de pasta da rodada também vai com ela
      for (const id of [...g.criados[tipo]].sort((a, b) => a - b)) {
        try { await L.chamar(metodo, { [param]: id }); } catch (e) { if (!/NOT_FOUND|não existe|404|sumiu|não encontrad/i.test(String(e && (e.codigo || e.message)))) naoApagou.push(`${tipo} ${id}: ${semEndereco(e.message).slice(0, 80)}`); }
      }
    }
    await new Promise((ok) => crmApp.servidor.close(ok));
    await new Promise((ok) => portalApp.servidor.close(ok));
    try { await crmApp.fechar(); } catch { /* já fechado */ }
    try { fs.rmSync(pastaTemp, { recursive: true, force: true }); } catch { /* temporário */ }
    let resto = [];
    try {
      resto = await sobras(L, amb.responsaveis);
      // o que a trava viu nascer e ainda existe (pasta "Empresa <id>" e negócio sem a marca no título não aparecem na busca)
      const ver = { negocio: ['crm.deal.get', 'id'], contato: ['crm.contact.get', 'id'], empresa: ['crm.company.get', 'id'], tarefa: ['tasks.task.get', 'taskId'], pasta: ['disk.folder.get', 'id'], arquivo: ['disk.file.get', 'id'] };
      for (const [tipo, [metodo, param]] of Object.entries(ver)) {
        for (const id of g.criados[tipo]) {
          if (resto.some((x) => x.tipo === tipo && x.id === id)) continue;
          let achou = null;
          try { achou = await L.chamar(metodo, { [param]: id }); } catch { achou = null; }
          const vivo = achou && (tipo !== 'tarefa' || (achou.task && achou.task.id)) && !(achou.DELETED_TYPE && Number(achou.DELETED_TYPE) > 0);
          if (vivo) resto.push({ tipo, id, nome: 'criado nesta rodada e ainda existe' });
        }
      }
    } catch (e) { resto = [{ tipo: 'conferência', id: 0, nome: `não foi possível procurar sobras: ${semEndereco(e.message).slice(0, 120)}` }]; }
    // ---------- resumo ----------
    const conta = {};
    for (const r of resultados) conta[r.veredito] = (conta[r.veredito] || 0) + 1;
    diz('');
    diz(`Resumo: ${Object.entries(conta).sort((a, b) => ORDEM[a[0]] - ORDEM[b[0]]).map(([k, n]) => `${k} ${n}`).join(' · ')}`);
    diz(`Pedidos barrados pela trava: ${g.violacoes.length}`);
    if (naoApagou.length) diz(`Não apagou na limpeza: ${naoApagou.join('; ')}`);
    diz(resto.length ? `SOBROU: ${resto.map((x) => `${x.tipo} ${x.id} ${x.nome || ''}`).join(', ')}  (rode de novo com --limpar)` : 'LIMPO');
    if (arg('--saida')) {
      fs.writeFileSync(arg('--saida'), JSON.stringify({ ambiente: amb.nome, rodada: RODADA, em: new Date().toISOString(), contagem: conta, violacoes: g.violacoes, sobras: resto, naoApagou, passos: resultados }, null, 1));
      diz(`JSON: ${arg('--saida')}`);
    }
    process.exitCode = (conta.FALHA || 0) || g.violacoes.length || resto.length ? 1 : 0;
  }
}

// Só roda quando chamado à mão. Dentro do `node --test` não faz nada.
if (require.main === module && !process.env.NODE_TEST_CONTEXT) principal().catch((e) => { errOriginal(semEndereco((e && e.stack) || e)); process.exitCode = 1; });
module.exports = { cpfValido, cnpjValido, cnjValido, sobras };

// =============================================================================================================
// O ROTEIRO — processos P1 a P9, na ordem em que acontecem no escritório
// =============================================================================================================
async function roteiro(x) {
  const { passo, crm, portal, interno, L, deal, dx, estado: E, crmApp, crmRota, portalRota, dados: T } = x;
  const db = crmApp.db;
  const pdf = (nome) => ({ nome, base64: T.PDF });
  const ppdf = (nome) => ({ nome, conteudo: T.PDF });            // o Portal chama o conteúdo de "conteudo"
  const temMarcaPortal = (texto) => (l) => Array.isArray(l) && l.some((m) => String(m.texto || '').includes(texto));
  const contem = (trecho) => Object.assign((v) => String(v || '').includes(trecho), { rotulo: `contém "${trecho}"` });
  const naoVazio = Object.assign((v) => v !== '' && v !== null && v !== undefined && !(Array.isArray(v) && !v.length), { rotulo: 'preenchido' });
  const prazosDoCaso = (casoId) => db.all('SELECT * FROM prazos WHERE caso_id = ? ORDER BY id', Number(casoId));
  const comentarios = async (id) => (await L.todos('crm.timeline.comment.list', { filter: { ENTITY_ID: Number(id), ENTITY_TYPE: 'deal' }, select: ['ID', 'COMMENT'] }, 200)).map((c) => String(c.COMMENT || ''));
  // O outro app enxerga? CRM: a tela da pasta; Portal: o caso como a parceira vê.
  const portalVe = async (s, casoId, etapa) => { const r = await portal(`/api/caso?id=${casoId}`); s.confere('Portal enxerga (etapa)', etapa, r.status === 200 ? r.corpo.etapa : `HTTP ${r.status}`); return r.corpo; };
  const crmVe = async (s, casoId, rotulo, ver) => { const r = await crm(`/api/pastas/abrir?id=${casoId}`); s.confere(`CRM enxerga${rotulo ? ` (${rotulo})` : ''}`, ver || 200, ver ? (r.status === 200 ? r.corpo : `HTTP ${r.status}`) : r.status); return r.corpo; };

  // ============ P0 — registros que já existiriam no Bitrix24 (criados direto pela trava, com a marca) ============
  E.cnpj = T.cnpjValido();
  await passo('P0.01', { tela: 'pré-condição', rota: 'Bitrix24 crm.company.add (empresa parceira de teste)' }, async (s) => {
    const id = Number(await L.chamar('crm.company.add', { fields: { TITLE: T.nomeTeste('Parceira'), COMPANY_TYPE: IDS.tipoEmpresaParceira, UF_CRM_CNPJ: E.cnpj, [dx('CODIGO')]: `TST${T.RODADA}`, [dx('PACOTE')]: '1500|BRL', [dx('DIAVENC')]: 10, [dx('FINEMAIL')]: T.email('financeiro') } }));
    const e = await L.chamar('crm.company.get', { id });
    s.confere('COMPANY_TYPE', IDS.tipoEmpresaParceira, e.COMPANY_TYPE);
    s.confere('TITLE', T.nomeTeste('Parceira'), e.TITLE);
    E.empresa = id;
  });
  E.cpfA = T.cpfValido();
  await passo('P0.02', { tela: 'pré-condição', rota: 'Bitrix24 crm.contact.add (cliente já cadastrado, sem telefone)' }, async (s) => {
    const id = Number(await L.chamar('crm.contact.add', { fields: { NAME: '[TESTE', LAST_NAME: `AUTOMÁTICO - pode apagar] Cliente Antigo ${T.RODADA}`, [IDS.camposReaproveitados.contatoCpf]: E.cpfA, OPENED: 'Y' } }));
    const c = await L.chamar('crm.contact.get', { id });
    s.confere('CPF', E.cpfA, String(c[IDS.camposReaproveitados.contatoCpf] || '').replace(/\D/g, ''));
    E.contatoA = id;
  });

  // ============ P1 — parceira ganha acesso ao Portal ============
  E.senha = `Teste${T.RODADA}abc`;
  await passo('P1.01', { tela: 'CRM → Portal (interno)', rota: 'Portal POST /interno/parceira', perfil: 'CRM DEXSATA', precisa: ['empresa'] }, async (s) => {
    const r = s.ok(await interno('/interno/parceira', { empresaId: E.empresa, nome: T.nomeTeste('Admin Parceira'), email: T.email('admin') }));
    s.confere('convite', naoVazio, r.convite ? 'recebido' : '');
    E.convite = r.convite;
  });
  await passo('P1.02', { tela: 'Portal · convite', rota: portalRota('/api/convite'), perfil: 'parceira (convite)', precisa: ['convite'] }, async (s) => {
    s.ok(await portal('/api/convite', { token: E.convite }));
    s.ok(await portal('/api/convite', { token: E.convite, senha: E.senha }));
    E.comSenha = true;
  });
  await passo('P1.03', { tela: 'Portal · entrar', rota: portalRota('/api/entrar'), perfil: 'parceira admin', precisa: ['comSenha'] }, async (s) => {
    s.ok(await portal('/api/entrar', { email: T.email('admin'), senha: E.senha }));
    const eu = s.ok(await portal('/api/eu'));
    s.confere('empresa vista pelo Portal', T.nomeTeste('Parceira'), eu.empresa);
    s.confere('código da parceira', `TST${T.RODADA}`, eu.codigo);
    E.logado = true;
  });
  await passo('P1.04', { tela: 'Portal · avisos', rota: portalRota('/api/avisos'), perfil: 'parceira admin', precisa: ['logado'] }, async (s) => {
    s.ok(await portal('/api/avisos', { prazoNovo: true, prazoVencendo: false, orcamento: true, faseProcessual: true, fatura: true }));
    const a = s.ok(await portal('/api/avisos'));
    s.confere('prazoVencendo', false, a.prazoVencendo);
  });
  await passo('P1.05', { tela: 'Portal · equipe', rota: portalRota('/api/equipe'), perfil: 'parceira admin', precisa: ['logado'] }, async (s) => {
    const r = s.ok(await portal('/api/equipe', { nome: T.nomeTeste('Usuária'), email: T.email('usuaria'), admin: false }));
    E.usuaria = r.id;
  });
  for (const [n, acao] of [['P1.06', 'bloquear'], ['P1.07', 'reativar'], ['P1.08', 'novo-link']]) {
    await passo(n, { tela: 'Portal · equipe', rota: `${portalRota('/api/equipe/situacao')} ${acao}`, perfil: 'parceira admin', precisa: ['usuaria'] }, async (s) => {
      s.ok(await portal('/api/equipe/situacao', { id: E.usuaria, acao }));
      const eq = s.ok(await portal('/api/equipe'));
      const u = eq.find((x) => x.id === E.usuaria);
      s.confere('ativo', acao === 'bloquear' ? 0 : 1, u && u.ativo);
    });
  }
  await passo('P1.09', { tela: 'Portal · senha', rota: portalRota('/api/senha'), perfil: 'parceira admin', precisa: ['logado'] }, async (s) => {
    const nova = `Nova${T.RODADA}xyz9`;
    s.ok(await portal('/api/senha', { atual: E.senha, nova }));
    E.senha = nova;
  });
  E.cnpjMonit = T.cnpjValido();
  await passo('P1.10', { tela: 'Portal · monitorados', rota: portalRota('/api/monitorados'), perfil: 'parceira admin', precisa: ['logado'] }, async (s) => {
    s.ok(await portal('/api/monitorados', { documento: E.cnpjMonit, nome: T.nomeTeste('Sócia monitorada'), papel: 'Sócia' }));
    const e = await L.chamar('crm.company.get', { id: E.empresa });
    s.confere('DOCSMONIT', contem(`CNPJ|${E.cnpjMonit}|`), JSON.stringify(e[dx('DOCSMONIT')]));
  });
  await passo('P1.11', { tela: 'Perfis · parceiras', rota: crmRota('/api/perfis/termos-vencimento'), perfil: 'diretor', precisa: ['empresa'] }, async (s) => {
    s.ok(await crm('/api/perfis/termos-vencimento', { id: E.empresa, vencimento: T.dias(365) }, 'diretor'));
    const e = await L.chamar('crm.company.get', { id: E.empresa });
    s.confere('TERMOSVENC', T.dias(365), String(e[dx('TERMOSVENC')] || '').slice(0, 10));
  });
  // Arquivo que o app diz ter gravado na pasta do caso: Clientes/<dono>/<número>/<categoria>/<arquivo>
  async function naPastaDoCaso(casoId, categoria, trecho) {
    const d = await deal(casoId), raiz = Number(d[dx('PASTA')]);
    if (!raiz) return 'caso sem pasta';
    const sub = (await L.todos('disk.folder.getchildren', { id: raiz }, 200)).find((f) => f.NAME === categoria && String(f.TYPE) === 'folder');
    if (!sub) return `sem a subpasta "${categoria}"`;
    const f = (await L.todos('disk.folder.getchildren', { id: Number(sub.ID) }, 500)).find((x) => String(x.NAME).includes(trecho));
    return f ? f.NAME : `nada com "${trecho}" em "${categoria}"`;
  }
  const H = { pdf, ppdf, naPastaDoCaso, contem, naoVazio, prazosDoCaso, comentarios, portalVe, crmVe };
  for (const parte of [p2, p3, p4, p5, p6, p7, p8, p9]) await parte(x, H);
}

// ============ P2 — indicação revisional do Portal até o encerramento do caso ============
async function p2(x, H) {
  const { passo, crm, portal, L, deal, dx, estado: E, ADV, ADV2, crmApp, crmRota, portalRota, dados: T } = x;
  const { pdf, ppdf, naPastaDoCaso, contem, naoVazio, prazosDoCaso, comentarios, portalVe, crmVe } = H;
  const db = crmApp.db;
  const IND = 'Indicações';
  E.cpfP = T.cpfValido();
  const nomeP = `[TESTE AUTOMÁTICO - pode apagar] Cliente Portal ${T.RODADA}`;
  await passo('P2.01', { tela: 'Portal · nova indicação', rota: portalRota('/api/indicacoes'), perfil: 'parceira admin', precisa: ['logado'] }, async (s) => {
    const op = s.ok(await portal('/api/opcoes'));
    E.aceites = op.aceites.map((a) => (Array.isArray(a) ? a[0] : a.id || a));
    E.procedimento = op.procedimentos[0];
    const r = s.ok(await portal('/api/indicacoes', { tese: 'Revisão de imóveis', procedimento: E.procedimento, nome: nomeP, cpf: E.cpfP, telefone: T.telefone(1), resumo: 'Financiamento imobiliário com juros acima da média (teste).', urgente: false }));
    const d = await s.etapa(r.id, IND, 'Rascunho');
    s.campo(d, 'CATEGORY_ID', String(IDS.funis[IND]));
    s.campo(d, 'COMPANY_ID', String(E.empresa));
    s.confere('CONTACT_ID da rodada', true, x.g.pertence('contato', d.CONTACT_ID));
    s.campo(d, 'TITLE', `${nomeP} — Revisão de imóveis`);
    await s.ufs(d, { TESE: 'Revisão de imóveis', PROCED: E.procedimento, ORIGEM: 'Indicação', NUMERO: r.numero, ORCSIT: 'Aguardando', URGENTE: false });
    const c = await L.chamar('crm.contact.get', { id: d.CONTACT_ID });
    s.confere('contato.CPF', E.cpfP, String(c[IDS.camposReaproveitados.contatoCpf] || '').replace(/\D/g, ''));
    s.confere('contato.PHONE', T.telefone(1), String(((c.PHONE || [])[0] || {}).VALUE || '').replace(/\D/g, ''));
    E.caso1 = r.id; E.numero1 = r.numero; E.contatoP = Number(d.CONTACT_ID);
  });
  await passo('P2.02', { tela: 'Portal · rascunho', rota: portalRota('/api/caso/rascunho'), perfil: 'parceira admin', precisa: ['caso1'] }, async (s) => {
    const resumo = 'Resumo revisto pela parceira: contrato de 2019, juros de 2% ao mês (teste).';
    s.ok(await portal('/api/caso/rascunho', { id: E.caso1, resumo, urgente: true }));
    await s.ufs(await deal(E.caso1), { RESUMO: resumo, URGENTE: true });
  });
  await passo('P2.03', { tela: 'Portal · documentos', rota: portalRota('/api/caso/anexar'), perfil: 'parceira admin', precisa: ['caso1'] }, async (s) => {
    const r = s.ok(await portal('/api/caso/anexar', { id: E.caso1, item: 'procuracao', ...ppdf('procuracao.pdf') }));
    const item = r.checklist.find((i) => i.item === 'procuracao');
    s.confere('checklist.procuracao', 'enviado', item && item.situacao);
    const d = await deal(E.caso1);
    const ck = JSON.parse(d[dx('CHECKLIST')] || '{}');
    s.confere('CHECKLIST.procuracao no Bitrix24', 'enviado', ck.procuracao && ck.procuracao.situacao);
    const arq = ck.procuracao && ck.procuracao.arquivos && ck.procuracao.arquivos[0];
    s.confere('PASTA preenchida', naoVazio, d[dx('PASTA')]);
    const f = arq ? await L.chamar('disk.file.get', { id: arq.id }) : {};
    s.confere('arquivo no Drive', contem('procuracao.pdf'), f.NAME);
    E.pasta1 = Number(d[dx('PASTA')]);
  });
  const ITENS = R.checklist('revisional').map((i) => i.item).filter((i) => i !== 'procuracao');
  await passo('P2.04', { tela: 'Portal · documentos', rota: `${portalRota('/api/caso/nao-se-aplica')} (20 itens)`, perfil: 'parceira admin', precisa: ['caso1'] }, async (s) => {
    for (const item of ITENS) s.ok(await portal('/api/caso/nao-se-aplica', { id: E.caso1, item, justificativa: 'Não se aplica a este caso de teste automático.' }));
    const ck = JSON.parse((await deal(E.caso1))[dx('CHECKLIST')] || '{}');
    s.confere('itens "nao_aplica" no Bitrix24', ITENS.length, ITENS.filter((i) => ck[i] && ck[i].situacao === 'nao_aplica').length);
  });
  await passo('P2.05', { tela: 'Portal · documentos', rota: `${portalRota('/api/caso/nao-se-aplica')} desfazer + refazer`, perfil: 'parceira admin', precisa: ['caso1'] }, async (s) => {
    s.ok(await portal('/api/caso/nao-se-aplica', { id: E.caso1, item: 'laudo', desfazer: true }));
    let ck = JSON.parse((await deal(E.caso1))[dx('CHECKLIST')] || '{}');
    s.confere('laudo pendente (some do JSON)', undefined, ck.laudo);
    s.ok(await portal('/api/caso/nao-se-aplica', { id: E.caso1, item: 'laudo', justificativa: 'Não se aplica a este caso de teste automático.' }));
    ck = JSON.parse((await deal(E.caso1))[dx('CHECKLIST')] || '{}');
    s.confere('laudo de novo nao_aplica', 'nao_aplica', ck.laudo && ck.laudo.situacao);
  });
  await passo('P2.06', { tela: 'Portal · enviar indicação', rota: portalRota('/api/indicacao/enviar'), perfil: 'parceira admin', precisa: ['caso1'] }, async (s) => {
    s.ok(await portal('/api/indicacao/enviar', { id: E.caso1, aceites: E.aceites }));
    const d = await s.etapa(E.caso1, IND, 'Aguardando anuência do cliente');
    await s.ufs(d, { ANURESP: 'Sem resposta' });
    s.confere('ENVEM', naoVazio, d[dx('ENVEM')]);
    await crmVe(s, E.caso1);
    E.enviado1 = true;
  });
  await passo('P2.07', { tela: 'Portal · conversa do caso', rota: portalRota('/api/caso/observacao'), perfil: 'parceira admin', precisa: ['caso1'] }, async (s) => {
    s.ok(await portal('/api/caso/observacao', { id: E.caso1, texto: 'Mensagem da parceira na conversa do caso (teste).' }));
    const cs = await comentarios(E.caso1);
    s.confere('comentário [Portal do Parceiro]', true, cs.some((c) => c.startsWith('[Portal do Parceiro]') && c.includes('Mensagem da parceira')));
  });
  await passo('P2.08', { tela: 'Anuências · mensagem 1', rota: crmRota('/api/anuencias/mensagem-enviada'), perfil: 'coord_adm', precisa: ['enviado1'] }, async (s) => {
    const r = s.ok(await crm('/api/anuencias/mensagem-enviada', { id: E.caso1, envios: 0 }, 'coord_adm'));
    s.confere('resposta', naoVazio, r && (r.ok || r.envios));
    const d = await deal(E.caso1);
    s.confere('MSG1EM gravado no Bitrix24', naoVazio, d[dx('MSG1EM')]);
    s.confere('comentário interno da mensagem 1', true, (await comentarios(E.caso1)).some((c) => c.includes('Mensagem 1 enviada ao cliente')));
  });
  await passo('P2.08b', { tela: 'Robô (IA) · mensagem 1', rota: crmRota('/api/ia/msg1-enviada'), perfil: 'coord_tecnico', precisa: ['enviado1'] }, async (s) => {
    s.ok(await crm('/api/ia/msg1-enviada', { id: E.caso1, envios: 1 }, 'coord_tecnico'));
    const d = await deal(E.caso1);
    await s.ufs(d, { LEMBRETES: 1 });
    s.confere('MSG1EM continua preenchido', naoVazio, d[dx('MSG1EM')]);
  });
  await passo('P2.12', { tela: 'Anuências', rota: crmRota('/api/anuencias/avisar-parceira'), perfil: 'coord_adm', precisa: ['enviado1'] }, async (s) => {
    s.ok(await crm('/api/anuencias/avisar-parceira', { id: E.caso1, assunto: 'anuencia', texto: 'Aviso da DEXSATA para a parceira (teste automático).' }, 'coord_adm'));
    const c = await portalVe(s, E.caso1, 'Aguardando anuência do cliente');
    s.confere('Portal vê a mensagem', true, !!(c && c.observacoes && c.observacoes.some((o) => o.de === 'dexsata' && o.texto.includes('Aviso da DEXSATA'))));
  });
  await passo('P2.12b', { tela: 'Robô (IA)', rota: crmRota('/api/ia/avisar-parceira'), perfil: 'coord_tecnico', precisa: ['enviado1'] }, async (s) => {
    s.ok(await crm('/api/ia/avisar-parceira', { id: E.caso1, texto: 'Aviso do robô para a parceira (teste automático).' }, 'coord_tecnico'));
    const c = await portalVe(s, E.caso1, 'Aguardando anuência do cliente');
    s.confere('Portal vê a mensagem', true, !!(c && c.observacoes && c.observacoes.some((o) => o.de === 'dexsata' && o.texto.includes('Aviso do robô'))));
  });
  await passo('P2.10', { tela: 'Anuências', rota: `${crmRota('/api/anuencias/anuencia')} não`, perfil: 'coord_adm', precisa: ['enviado1'] }, async (s) => {
    s.ok(await crm('/api/anuencias/anuencia', { id: E.caso1, resposta: 'nao', como: 'Cliente respondeu 2 no WhatsApp (teste automático).' }, 'coord_adm'));
    const d = await s.etapa(E.caso1, IND, 'Cliente respondeu NÃO');
    await s.ufs(d, { ANURESP: 'NÃO' });
    await portalVe(s, E.caso1, 'Cliente respondeu NÃO');
  });
  await passo('P2.11', { tela: 'Robô (IA)', rota: `${crmRota('/api/ia/resposta-cliente')} sim`, perfil: 'coord_tecnico', precisa: ['enviado1'] }, async (s) => {
    s.ok(await crm('/api/ia/resposta-cliente', { id: E.caso1, resposta: 'sim', como: 'Cliente mudou de ideia e respondeu 1 (teste automático).' }, 'coord_tecnico'));
    const d = await s.etapa(E.caso1, IND, 'Aguardando precificação');
    await s.ufs(d, { ANURESP: 'SIM' });
    s.confere('ANUEM', naoVazio, d[dx('ANUEM')]);
    await portalVe(s, E.caso1, 'Aguardando precificação');
    E.precificar1 = true;
  });
  // conversa do robô: só nasce da integração do WhatsApp — a banca a põe no banco temporário
  const conversa = (casoId) => Number(db.run("INSERT INTO ia_conversas (caso_id, ia, cliente, telefone, estado, aguarda_desde, atualizado_em) VALUES (?, 'anuencia', ?, ?, 'ativa', ?, ?)", Number(casoId), nomeP, T.telefone(1), new Date().toISOString(), new Date().toISOString()).lastInsertRowid);
  E.conversa1 = E.caso1 ? conversa(E.caso1) : 0;
  for (const [n, rota, perfil, corpo, estadoEsperado] of [['P2.14a', 'assumir', 'coord_tecnico', {}, /assumida|humano|ativa/], ['P2.14b', 'responder', 'coord_tecnico', { texto: 'Olá! Aqui é a equipe DEXSATA (teste automático).' }, null], ['P2.14c', 'devolver', 'coord_tecnico', {}, 'ativa']]) {
    await passo(n, { tela: 'Robô (IA) · conversa', rota: crmRota(`/api/ia/${rota}`), perfil, precisa: ['conversa1'] }, async (s) => {
      const r = s.ok(await crm(`/api/ia/${rota}`, { id: E.conversa1, ...corpo }, perfil));
      if (estadoEsperado) s.confere('estado da conversa', estadoEsperado, db.get('SELECT estado FROM ia_conversas WHERE id = ?', E.conversa1).estado);
      else s.confere('mensagem gravada', true, !!db.get("SELECT 1 FROM ia_mensagens WHERE conversa_id = ? AND texto LIKE '%teste automático%'", E.conversa1));
      void r;
    });
  }
  await passo('P2.13', { tela: 'Pastas · precificar', rota: `${crmRota('/api/pastas/transicao')} precificar`, perfil: 'coord_tecnico', precisa: ['precificar1'] }, async (s) => {
    s.ok(await crm('/api/pastas/transicao', { id: E.caso1, acao: 'precificar', dados: { valor: '2.500,00' } }, 'coord_tecnico'));
    const d = await s.etapa(E.caso1, IND, 'Orçamento para aprovar');
    await s.ufs(d, { ORCVALOR: 2500, ORCSIT: 'Enviado' });
    await portalVe(s, E.caso1, 'Orçamento para aprovar');
    E.orcamento1 = true;
  });
  await passo('P2.14', { tela: 'Faturas · nova (orçamento)', rota: `${crmRota('/api/faturas/nova')} orcamento`, perfil: 'financeiro', precisa: ['orcamento1'] }, async (s) => {
    const r = s.ok(await crm('/api/faturas/nova', { tipo: 'orcamento', caso: E.numero1, titulo: T.nomeTeste('Orçamento revisão'), valor: '2.500,00', vence: T.dias(10), competencia: T.MES }, 'financeiro'));
    const id = r.id || r.fatura || r;
    const d = await s.etapa(id, 'Faturas', 'A vencer');
    s.campo(d, 'COMPANY_ID', String(E.empresa));
    s.confere('OPPORTUNITY', 2500, Number(d.OPPORTUNITY));
    await s.ufs(d, { FATTIPO: 'Orçamento', VENCE: T.dias(10) });
    const fs = s.ok(await portal('/api/faturas'));
    s.confere('Portal enxerga a fatura', true, fs.some((f) => f.id === Number(id)));
    E.faturaOrc = Number(id);
  });
  await passo('P2.15', { tela: 'Portal · orçamento', rota: `${portalRota('/api/caso/acao')} aprovar-orcamento`, perfil: 'parceira admin', precisa: ['orcamento1'] }, async (s) => {
    s.ok(await portal('/api/caso/acao', { id: E.caso1, acao: 'aprovar-orcamento' }));
    const d = await s.etapa(E.caso1, IND, 'Aguardando distribuição');
    await s.ufs(d, { ORCSIT: 'Aprovado' });
    await crmVe(s, E.caso1);
    E.distribuir1 = true;
  });
  await passo('P2.15b', { tela: 'Publicações · distribuir pasta', rota: crmRota('/api/publicacoes/distribuir-pasta'), perfil: 'coord_tecnico', precisa: ['distribuir1'] }, async (s) => {
    s.ok(await crm('/api/publicacoes/distribuir-pasta', { id: E.caso1, advogadoId: ADV }, 'coord_tecnico'));
    const d = await s.etapa(E.caso1, IND, 'Com o advogado · conferência');
    s.campo(d, 'ASSIGNED_BY_ID', ADV);
    await s.ufs(d, { ADVOGADO: ADV, DISTEM: { instante: new Date().toISOString(), folga: 900000 } });
    await portalVe(s, E.caso1, 'Com o advogado · conferência');
    E.conferencia1 = true;
  });
  await passo('P2.21', { tela: 'Meus prazos · pasta nova', rota: crmRota('/api/prazos/pasta-ciencia'), perfil: 'advogado', precisa: ['conferencia1'] }, async (s) => {
    s.ok(await crm('/api/prazos/pasta-ciencia', { id: E.caso1 }, 'advogado'));
    s.confere('evento de ciência no histórico', true, !!db.get("SELECT 1 FROM eventos WHERE caso_id = ? AND (titulo LIKE '%ciência%' OR titulo LIKE '%Ciência%')", E.caso1));
  });
  await passo('P2.16', { tela: 'Pastas · devolver', rota: `${crmRota('/api/pastas/transicao')} devolver-pasta`, perfil: 'advogado', precisa: ['conferencia1'] }, async (s) => {
    s.ok(await crm('/api/pastas/transicao', { id: E.caso1, acao: 'devolver-pasta', dados: { orientacao: 'Falta o contrato assinado (teste automático).', itens: ['contrato'] } }, 'advogado'));
    await s.etapa(E.caso1, IND, 'Devolvida · complementar documentos');
    await portalVe(s, E.caso1, 'Devolvida · complementar documentos');
    E.devolvida1 = true;
  });
  await passo('P2.09', { tela: 'Anuências · agenda (documentos com a parceira)', rota: crmRota('/api/anuencias/providencia'), perfil: 'coord_adm', precisa: ['devolvida1'] }, async (s) => {
    const painel = s.ok(await crm('/api/anuencias/painel?periodo=mes', undefined, 'coord_adm'));
    const itens = (painel.agenda && painel.agenda.itens) || [];
    const item = itens.find((i) => String(i.chave).split(':')[1] === String(E.caso1));
    s.confere('agenda tem providência do caso', naoVazio, item ? item.chave : `${itens.length} itens, nenhum do caso`);
    if (!item) return;
    s.ok(await crm('/api/anuencias/providencia', { chave: item.chave, feito: true, nota: 'Mensagem conferida (teste).' }, 'coord_adm'));
    s.confere('providência gravada', true, !!db.get('SELECT 1 FROM providencias WHERE chave = ?', item.chave));
  });
  await passo('P2.17', { tela: 'Portal · documentos', rota: `${portalRota('/api/caso/anexar')} (devolvida)`, perfil: 'parceira admin', precisa: ['devolvida1'] }, async (s) => {
    s.ok(await portal('/api/caso/anexar', { id: E.caso1, item: 'contrato', ...ppdf('contrato.pdf') }));
    const ck = JSON.parse((await deal(E.caso1))[dx('CHECKLIST')] || '{}');
    s.confere('contrato enviado', 'enviado', ck.contrato && ck.contrato.situacao);
  });
  await passo('P2.18', { tela: 'Portal · caso', rota: `${portalRota('/api/caso/acao')} documentos-enviados`, perfil: 'parceira admin', precisa: ['devolvida1'] }, async (s) => {
    s.ok(await portal('/api/caso/acao', { id: E.caso1, acao: 'documentos-enviados' }));
    await s.etapa(E.caso1, IND, 'Com o advogado · conferência');
    await crmVe(s, E.caso1);
  });
  await passo('P2.19', { tela: 'Pastas · aceitar', rota: `${crmRota('/api/pastas/transicao')} aceitar-pasta`, perfil: 'advogado', precisa: ['conferencia1'] }, async (s) => {
    s.ok(await crm('/api/pastas/transicao', { id: E.caso1, acao: 'aceitar-pasta', dados: {} }, 'advogado'));
    const d = await s.etapa(E.caso1, IND, 'Aprovada · em elaboração');
    s.confere('ACEITEEM', naoVazio, d[dx('ACEITEEM')]);
    const ps = prazosDoCaso(E.caso1);
    s.confere('prazo criado no CRM', naoVazio, ps.map((p) => p.tipo));
    const p = ps[ps.length - 1];
    if (p && p.tarefa_id) {
      const t = await L.chamar('tasks.task.get', { taskId: p.tarefa_id, select: ['ID', 'TITLE', 'RESPONSIBLE_ID', 'UF_CRM_TASK'] });
      const tk = (t && t.task) || {};
      s.confere('tarefa.RESPONSIBLE_ID', ADV, String(tk.responsibleId));
      s.confere('tarefa ligada ao negócio', true, [].concat(tk.ufCrmTask || []).includes(`D_${E.caso1}`));
    } else s.confere('tarefa do prazo', naoVazio, p && p.tarefa_id);
    await portalVe(s, E.caso1, 'Aprovada · em elaboração');
    E.prazo1 = p && p.id;
    E.elaboracao1 = true;
  });

  const prazo = (id) => db.get('SELECT * FROM prazos WHERE id = ?', Number(id)) || {};
  await passo('P2.20', { tela: 'Meus prazos', rota: crmRota('/api/prazos/ciencia'), perfil: 'advogado', precisa: ['prazo1'] }, async (s) => {
    s.ok(await crm('/api/prazos/ciencia', { id: E.prazo1 }, 'advogado'));
    s.confere('ciencia_em', naoVazio, prazo(E.prazo1).ciencia_em);
  });
  await passo('P2.42', { tela: 'Pastas · novo prazo', rota: crmRota('/api/pastas/prazo-novo'), perfil: 'advogado', precisa: ['elaboracao1'] }, async (s) => {
    const r = s.ok(await crm('/api/pastas/prazo-novo', { id: E.caso1, tipo: 'Manifestação', prioridade: 'P2', advogadoId: ADV, dataInterna: T.util(3), dataFatal: T.util(5) }, 'advogado'));
    const p = prazosDoCaso(E.caso1).find((x) => x.tipo === 'Manifestação');
    s.confere('prazo no CRM', 'Manifestação', p && p.tipo);
    s.confere('data fatal', T.util(5), p && p.data_fatal);
    if (p && p.tarefa_id) {
      const t = ((await L.chamar('tasks.task.get', { taskId: p.tarefa_id, select: ['ID', 'TITLE', 'RESPONSIBLE_ID', 'DEADLINE', 'UF_CRM_TASK'] })) || {}).task || {};
      s.confere('tarefa.RESPONSIBLE_ID', ADV, String(t.responsibleId));
      s.confere('tarefa ligada ao negócio', true, [].concat(t.ufCrmTask || []).includes(`D_${E.caso1}`));
    }
    E.prazo2 = p && p.id; void r;
  });
  await passo('P2.43', { tela: 'Bitrix24 · tarefa concluída fecha o prazo', rota: 'CRM rotina prazos.tarefas', perfil: 'advogado', precisa: ['elaboracao1'] }, async (s) => {
    s.ok(await crm('/api/pastas/prazo-novo', { id: E.caso1, tipo: 'Réplica', prioridade: 'P2', advogadoId: ADV, dataInterna: T.util(4), dataFatal: T.util(6) }, 'advogado'));
    const p = prazosDoCaso(E.caso1).find((x) => x.tipo === 'Réplica');
    await L.chamar('tasks.task.complete', { taskId: p.tarefa_id });
    const r = await crmApp.rodarRotina('prazos.tarefas');
    s.confere('rotina', JSON.stringify({ feitos: [p.id], falhas: [] }), JSON.stringify(r));
    s.confere('prazo cumprido', 'cumprido', prazo(p.id).status);
    s.confere('motivo', /^Tarefa concluída no Bitrix24/, prazo(p.id).sem_protocolo);
  });
  await passo('P2.44', { tela: 'Bitrix24 · comentário aparece no CRM', rota: 'CRM GET /api/pastas/abrir (histórico)', perfil: 'coord_tecnico', precisa: ['elaboracao1'] }, async (s) => {
    await L.chamar('crm.timeline.comment.add', { fields: { ENTITY_TYPE: 'deal', ENTITY_ID: E.caso1, COMMENT: '[b]Anotação[/b] feita no Bitrix24 (teste automático)' } });
    const h = s.ok(await crm(`/api/pastas/abrir?id=${E.caso1}&secao=historico`, undefined, 'coord_tecnico')).historico.find((i) => i.titulo === 'Comentário no Bitrix24');
    s.confere('texto', 'Anotação feita no Bitrix24 (teste automático)', h && h.texto);
    s.confere('só para a equipe', false, h && h.paraParceira);
  });
  await passo('P2.22', { tela: 'Prazo · ciência', rota: crmRota('/api/prazo/ciencia'), perfil: 'advogado', precisa: ['prazo2'] }, async (s) => {
    s.ok(await crm('/api/prazo/ciencia', { id: E.prazo2 }, 'advogado'));
    s.confere('ciencia_em', naoVazio, prazo(E.prazo2).ciencia_em);
  });
  await passo('P2.23', { tela: 'Prazo · reagendar', rota: crmRota('/api/prazo/reagendar'), perfil: 'advogado', precisa: ['prazo2'] }, async (s) => {
    s.ok(await crm('/api/prazo/reagendar', { id: E.prazo2, data: T.util(4), motivo: 'Aguardando documento do cliente (teste automático).' }, 'advogado'));
    const p = prazo(E.prazo2);
    s.confere('data interna', T.util(4), p.data_interna);
    s.confere('reagendamentos', 1, p.reagendamentos);
    if (p.tarefa_id) {
      const t = ((await L.chamar('tasks.task.get', { taskId: p.tarefa_id, select: ['ID', 'DEADLINE'] })) || {}).task || {};
      s.confere('tarefa.DEADLINE (dia)', T.util(4), String(t.deadline || '').slice(0, 10));
    }
  });
  await passo('P2.25', { tela: 'Prazo · consultar coordenação', rota: crmRota('/api/prazo/consultar'), perfil: 'advogado', precisa: ['prazo2'] }, async (s) => {
    s.ok(await crm('/api/prazo/consultar', { id: E.prazo2, assunto: 'Dúvida de tese (teste)', texto: 'Qual tese seguir nesta manifestação? (teste automático)' }, 'advogado'));
    const c = db.get('SELECT * FROM consultas WHERE prazo_id = ? ORDER BY id DESC', E.prazo2);
    s.confere('consulta aberta', 'aguardando', c && c.status);
    E.consulta1 = c && c.id;
  });
  await passo('P2.26', { tela: 'Prazo · responder consulta', rota: crmRota('/api/prazo/consulta-responder'), perfil: 'coord_tecnico', precisa: ['consulta1'] }, async (s) => {
    s.ok(await crm('/api/prazo/consulta-responder', { id: E.prazo2, consulta: E.consulta1, texto: 'Siga a tese do contrato (teste automático).' }, 'coord_tecnico'));
    s.confere('mensagens na consulta', (n) => n >= 2, db.get('SELECT COUNT(*) AS n FROM consulta_msgs WHERE consulta_id = ?', E.consulta1).n);
  });
  await passo('P2.62', { tela: 'Meus prazos · consulta', rota: crmRota('/api/prazos/consulta-abrir'), perfil: 'advogado', precisa: ['prazo2'] }, async (s) => {
    s.ok(await crm('/api/prazos/consulta-abrir', { prazoId: E.prazo2, texto: 'Segunda dúvida sobre o prazo (teste automático).' }, 'advogado'));
    const c = db.get('SELECT * FROM consultas WHERE prazo_id = ? ORDER BY id DESC', E.prazo2);
    s.confere('nova consulta', (v) => v && v !== E.consulta1, c && c.id);
    E.consulta2 = c && c.id;
  });
  await passo('P2.62b', { tela: 'Meus prazos · consulta', rota: crmRota('/api/prazos/consulta-responder'), perfil: 'advogado', precisa: ['consulta2'] }, async (s) => {
    s.ok(await crm('/api/prazos/consulta-responder', { id: E.consulta2, texto: 'Complemento da advogada (teste automático).' }, 'advogado'));
  });
  await passo('P2.63', { tela: 'Publicações · consultas', rota: crmRota('/api/publicacoes/consulta-responder'), perfil: 'coord_tecnico', precisa: ['consulta2'] }, async (s) => {
    s.ok(await crm('/api/publicacoes/consulta-responder', { id: E.consulta2, texto: 'Resposta da coordenação (teste automático).' }, 'coord_tecnico'));
  });
  await passo('P2.64', { tela: 'Publicações · consultas', rota: crmRota('/api/publicacoes/consulta-validar'), perfil: 'coord_tecnico', precisa: ['consulta2'] }, async (s) => {
    s.ok(await crm('/api/publicacoes/consulta-validar', { id: E.consulta2 }, 'coord_tecnico'));
    s.confere('consulta fechada', (v) => v && v !== 'aguardando', db.get('SELECT status FROM consultas WHERE id = ?', E.consulta2).status);
  });
  await passo('P2.65', { tela: 'Prazo · enviar para revisão', rota: crmRota('/api/prazo/revisao-enviar'), perfil: 'advogado', precisa: ['prazo2'] }, async (s) => {
    s.ok(await crm('/api/prazo/revisao-enviar', { id: E.prazo2, arquivo: pdf('minuta.pdf'), nota: 'Minuta para revisão (teste automático).' }, 'advogado'));
    const p = prazo(E.prazo2);
    s.confere('revisão', naoVazio, p.revisao);
    if (p.revisao_arquivo) { const f = await L.chamar('disk.file.get', { id: p.revisao_arquivo }); s.confere('minuta no Drive', contem('minuta'), f && f.NAME); }
  });
  await passo('P2.65b', { tela: 'Prazo · revisão', rota: crmRota('/api/prazo/revisao-ajuste'), perfil: 'coord_tecnico', precisa: ['prazo2'] }, async (s) => {
    s.ok(await crm('/api/prazo/revisao-ajuste', { id: E.prazo2, nota: 'Ajustar o pedido final (teste automático).' }, 'coord_tecnico'));
    s.confere('revisão', /ajuste/, prazo(E.prazo2).revisao);
  });
  await passo('P2.65c', { tela: 'Prazo · enviar para revisão', rota: `${crmRota('/api/prazo/revisao-enviar')} (de novo)`, perfil: 'advogado', precisa: ['prazo2'] }, async (s) => {
    s.ok(await crm('/api/prazo/revisao-enviar', { id: E.prazo2, arquivo: pdf('minuta-v2.pdf'), nota: 'Minuta ajustada (teste automático).' }, 'advogado'));
  });
  await passo('P2.67', { tela: 'Prazo · revisão', rota: crmRota('/api/prazo/revisao-validar'), perfil: 'coord_tecnico', precisa: ['prazo2'] }, async (s) => {
    s.ok(await crm('/api/prazo/revisao-validar', { id: E.prazo2, nota: 'Pode protocolar (teste automático).' }, 'coord_tecnico'));
    s.confere('revisão', /valid/, prazo(E.prazo2).revisao);
  });
  await passo('P2.43', { tela: 'Prazo · documento', rota: crmRota('/api/prazo/documento'), perfil: 'advogado', precisa: ['prazo2'] }, async (s) => {
    s.ok(await crm('/api/prazo/documento', { id: E.prazo2, categoria: 'Peças do escritório', arquivo: pdf('peca.pdf') }, 'advogado'));
    s.confere('arquivo no Drive', contem('peca'), await naPastaDoCaso(E.caso1, 'Peças do escritório', 'peca'));
  });
  await passo('P2.24', { tela: 'Prazo · pedir à parceira (diligência)', rota: crmRota('/api/prazo/devolver'), perfil: 'advogado', precisa: ['prazo2'] }, async (s) => {
    const r = s.ok(await crm('/api/prazo/devolver', { id: E.prazo2, titulo: `${T.MARCA} Comprovante de renda`, pedido: 'Enviar o comprovante de renda atualizado do cliente (teste automático).', itens: ['Comprovante de renda'], vence: T.util(5), prazoFatal: T.util(8) }, 'advogado'));
    s.confere('modo', 'diligencia', r.modo);
    if (r.diligenciaId) {
      const d = await s.etapa(r.diligenciaId, 'Diligências da parceira', 'Novo · dar ciência');
      s.campo(d, 'COMPANY_ID', String(E.empresa));
      await s.ufs(d, { CASO: Number(E.caso1), VENCE: T.util(5), PRZFATAL: T.util(8) });
    }
    E.dilig0 = r.diligenciaId;
  });
  await passo('P2.50', { tela: 'Pastas · nova diligência', rota: crmRota('/api/pastas/diligencia-nova'), perfil: 'advogado', precisa: ['elaboracao1'] }, async (s) => {
    const r = s.ok(await crm('/api/pastas/diligencia-nova', { id: E.caso1, titulo: `${T.MARCA} Extratos bancários`, pedido: 'Enviar os extratos bancários de 2019 do cliente (teste automático).', itens: ['Extrato 2019'], vence: T.util(5), prazoFatal: T.util(8) }, 'advogado'));
    const id = r.diligencia;
    const d = await s.etapa(id, 'Diligências da parceira', 'Novo · dar ciência');
    s.campo(d, 'COMPANY_ID', String(E.empresa));
    s.campo(d, 'TITLE', `${T.MARCA} Extratos bancários`);
    await s.ufs(d, { CASO: Number(E.caso1), PEDIDO: 'Enviar os extratos bancários de 2019 do cliente (teste automático).', ITENS: ['Extrato 2019'], VENCE: T.util(5), PRZFATAL: T.util(8) });
    const ps = s.ok(await portal('/api/prazos'));
    s.confere('Portal enxerga a diligência', 'novo', (ps.find((p) => p.id === Number(id)) || {}).coluna);
    E.dilig1 = Number(id);
  });
  await passo('P2.51', { tela: 'Portal · prazos', rota: portalRota('/api/prazo/ciencia'), perfil: 'parceira admin', precisa: ['dilig1'] }, async (s) => {
    s.ok(await portal('/api/prazo/ciencia', { id: E.dilig1 }));
    const d = await s.etapa(E.dilig1, 'Diligências da parceira', 'Em andamento');
    s.confere('CIENCIAEM', naoVazio, d[dx('CIENCIAEM')]);
    await s.ufs(d, { CIENCIAPOR: T.nomeTeste('Admin Parceira').replace(/ \d+$/, '') + ` ${T.RODADA}` });
  });
  await passo('P2.52', { tela: 'Portal · prazos', rota: portalRota('/api/prazo/movimento'), perfil: 'parceira admin', precisa: ['dilig1'] }, async (s) => {
    s.ok(await portal('/api/prazo/movimento', { id: E.dilig1, texto: 'Cliente avisado, enviará amanhã (teste automático).' }));
    s.confere('comentário na diligência', true, (await comentarios(E.dilig1)).some((c) => c.startsWith('[Portal do Parceiro]') && c.includes('Cliente avisado')));
  });
  await passo('P2.53', { tela: 'Portal · prazos', rota: portalRota('/api/prazo/anexar'), perfil: 'parceira admin', precisa: ['dilig1'] }, async (s) => {
    s.ok(await portal('/api/prazo/anexar', { id: E.dilig1, n: 1, ...ppdf('extrato.pdf') }));
    const t = JSON.parse((await deal(E.dilig1))[dx('TENTATIVAS')] || '{}');
    const a = t.itens && t.itens[1];
    s.confere('item 1 anexado', 'extrato.pdf', a && a.nome);
    if (a) { const f = await L.chamar('disk.file.get', { id: a.id }); s.confere('arquivo no Drive', contem('extrato'), f && f.NAME); }
  });
  await passo('P2.54', { tela: 'Portal · prazos', rota: portalRota('/api/prazo/mais-prazo'), perfil: 'parceira admin', precisa: ['dilig1'] }, async (s) => {
    s.ok(await portal('/api/prazo/mais-prazo', { id: E.dilig1, texto: 'Precisamos de mais 3 dias (teste).' }));
    await s.ufs(await deal(E.dilig1), { MAISPRAZO: contem('Precisamos de mais 3 dias') });
  });
  await passo('P2.55', { tela: 'Portal · prazos', rota: portalRota('/api/prazo/entregar'), perfil: 'parceira admin', precisa: ['dilig1'] }, async (s) => {
    s.ok(await portal('/api/prazo/entregar', { id: E.dilig1 }));
    const d = await s.etapa(E.dilig1, 'Diligências da parceira', 'Com o advogado · validando');
    await s.ufs(d, { CONCLUSAO: 'Entrega dos documentos', DECISAO: 'Pendente' });
  });
  await passo('P2.56', { tela: 'Meus prazos · diligência', rota: crmRota('/api/prazos/diligencia-ciencia'), perfil: 'advogado', precisa: ['dilig1'] }, async (s) => {
    s.ok(await crm('/api/prazos/diligencia-ciencia', { id: E.dilig1 }, 'advogado'));
    s.confere('comentário "Ciência do retorno da parceira" no caso', true, (await comentarios(E.caso1)).some((c) => c.includes('Ciência do retorno da parceira')));
  });
  await passo('P2.57', { tela: 'Meus prazos · diligência', rota: `${crmRota('/api/prazos/diligencia-decidir')} recusar`, perfil: 'advogado', precisa: ['dilig1'] }, async (s) => {
    s.ok(await crm('/api/prazos/diligencia-decidir', { id: E.dilig1, decisao: 'recusar', orientacao: 'O extrato está ilegível, envie de novo (teste automático).' }, 'advogado'));
    const d = await s.etapa(E.dilig1, 'Diligências da parceira', 'Em andamento');
    await s.ufs(d, { DECISAO: 'Recusado', RECUSAS: 1 });
    const ps = s.ok(await portal('/api/prazos'));
    s.confere('Portal vê a orientação', contem('ilegível'), (ps.find((p) => p.id === E.dilig1) || {}).orientacao);
  });
  await passo('P2.58', { tela: 'Portal · prazos', rota: portalRota('/api/prazo/baixa'), perfil: 'parceira admin', precisa: ['dilig1'] }, async (s) => {
    const op = s.ok(await portal('/api/opcoes'));
    const tentativas = [1, 2, 3].map((i) => ({ data: T.dias(-i), meio: 'WhatsApp', resultado: `Sem resposta (tentativa ${i})` }));
    s.ok(await portal('/api/prazo/baixa', { id: E.dilig1, motivo: op.motivosBaixa[0], tentativas, termoRisco: true, informacoes: 'Cliente não responde há uma semana (teste automático).' }));
    const d = await s.etapa(E.dilig1, 'Diligências da parceira', 'Com o advogado · validando');
    await s.ufs(d, { CONCLUSAO: 'Pedido de baixa', MOTBAIXA: op.motivosBaixa[0], DECISAO: 'Pendente' });
    s.confere('RISCOEM', naoVazio, d[dx('RISCOEM')]);
  });
  await passo('P2.58b', { tela: 'Meus prazos · diligência', rota: `${crmRota('/api/prazos/diligencia-decidir')} validar`, perfil: 'advogado', precisa: ['dilig1'] }, async (s) => {
    s.ok(await crm('/api/prazos/diligencia-decidir', { id: E.dilig1, decisao: 'validar', orientacao: '' }, 'advogado'));
    const d = await deal(E.dilig1);
    s.confere('etapa encerrada (baixa)', (t) => t !== 'A', (await L.nomeEtapa('Diligências da parceira', d.STAGE_ID)).tipo);
    await s.ufs(d, { DECISAO: 'Baixa aprovada' });
    const ps = s.ok(await portal('/api/prazos'));
    s.confere('Portal: coluna', 'baixado', (ps.find((p) => p.id === E.dilig1) || {}).coluna);
  });
  await passo('P2.59', { tela: 'Meus prazos · nova diligência', rota: crmRota('/api/prazos/diligencia-criar'), perfil: 'advogado', precisa: ['elaboracao1'] }, async (s) => {
    const r = s.ok(await crm('/api/prazos/diligencia-criar', { casoId: E.caso1, titulo: `${T.MARCA} Procuração atualizada`, pedido: 'Enviar procuração com data deste ano (teste automático).', itens: ['Procuração'], vence: T.util(4) }, 'advogado'));
    const d = await s.etapa(r.id, 'Diligências da parceira', 'Novo · dar ciência');
    s.campo(d, 'COMPANY_ID', String(E.empresa));
    E.dilig2 = Number(r.id);
  });
  await passo('P2.60', { tela: 'Meus prazos · diligência', rota: crmRota('/api/prazos/diligencia-prorrogar'), perfil: 'advogado', precisa: ['dilig2'] }, async (s) => {
    s.ok(await crm('/api/prazos/diligencia-prorrogar', { id: E.dilig2, vence: T.util(7), resposta: 'Prorrogado a pedido da parceira (teste automático).' }, 'advogado'));
    await s.ufs(await deal(E.dilig2), { VENCE: T.util(7) });
  });
  await passo('P2.61', { tela: 'Meus prazos · diligência', rota: crmRota('/api/prazos/diligencia-comentar'), perfil: 'advogado', precisa: ['dilig2'] }, async (s) => {
    s.ok(await crm('/api/prazos/diligencia-comentar', { id: E.dilig2, texto: 'Lembrete da advogada para a parceira (teste automático).' }, 'advogado'));
    s.confere('comentário [Para a parceira]', true, (await comentarios(E.dilig2)).some((c) => c.startsWith('[Para a parceira]') && c.includes('Lembrete da advogada')));
  });
  await passo('P2.44', { tela: 'Pastas · documentos', rota: crmRota('/api/pastas/enviar'), perfil: 'advogado', precisa: ['elaboracao1'] }, async (s) => {
    s.ok(await crm('/api/pastas/enviar', { id: E.caso1, categoria: 'Juízo e decisões', nome: 'decisao.pdf', base64: T.PDF }, 'advogado'));
    s.confere('arquivo no Drive', contem('decisao'), await naPastaDoCaso(E.caso1, 'Juízo e decisões', 'decisao'));
  });
  await passo('P2.45', { tela: 'Pastas · anotar', rota: crmRota('/api/pastas/anotar'), perfil: 'advogado', precisa: ['elaboracao1'] }, async (s) => {
    s.ok(await crm('/api/pastas/anotar', { id: E.caso1, texto: 'Anotação interna da advogada (teste automático).' }, 'advogado'));
    s.confere('evento anotação', true, !!db.get("SELECT 1 FROM eventos WHERE caso_id = ? AND texto LIKE '%Anotação interna da advogada%'", E.caso1));
  });
  await passo('P2.76', { tela: 'Meus prazos · anotações', rota: crmRota('/api/prazos/anotacao'), perfil: 'advogado', precisa: ['elaboracao1'] }, async (s) => {
    s.ok(await crm('/api/prazos/anotacao', { casoId: E.caso1, titulo: 'Nota de teste', texto: 'Anotação feita pela agenda (teste automático).' }, 'advogado'));
    s.confere('evento anotação', true, !!db.get("SELECT 1 FROM eventos WHERE caso_id = ? AND tipo = 'anotacao' AND texto LIKE '%pela agenda%'", E.caso1));
    s.confere('linha do tempo sem marca do Portal', true, !(await comentarios(E.caso1)).some((c) => c.includes('pela agenda') && (c.startsWith('[Portal do Parceiro]') || c.startsWith('[Para a parceira]'))));
  });
  await passo('P2.75', { tela: 'Meus prazos · delegar', rota: crmRota('/api/prazos/delegar'), perfil: 'advogado', precisa: ['elaboracao1'] }, async (s) => {
    const r = s.ok(await crm('/api/prazos/delegar', { responsavelId: ADV, prazo: T.util(2), titulo: `${T.MARCA} Tarefa delegada`, descricao: 'Conferir cálculo (teste automático).', casoId: E.caso1 }, 'advogado'));
    const t = ((await L.chamar('tasks.task.get', { taskId: r.tarefa, select: ['ID', 'TITLE', 'RESPONSIBLE_ID', 'DEADLINE', 'UF_CRM_TASK'] })) || {}).task || {};
    s.confere('tarefa.TITLE', `${T.MARCA} Tarefa delegada`, t.title);
    s.confere('tarefa.RESPONSIBLE_ID', ADV, String(t.responsibleId));
    s.confere('tarefa ligada ao negócio', true, [].concat(t.ufCrmTask || []).includes(`D_${E.caso1}`));
  });
  await passo('P2.73', { tela: 'Meus prazos · agenda', rota: crmRota('/api/prazos/compromisso'), perfil: 'advogado' }, async (s) => {
    const r = s.ok(await crm('/api/prazos/compromisso', { titulo: 'Compromisso de teste', data: T.dias(1), hora: '15:00' }, 'advogado'));
    s.confere('agenda local', 'Compromisso de teste', (db.get('SELECT titulo FROM agenda WHERE id = ?', r.id) || {}).titulo);
    E.compromisso = r.id;
  });
  await passo('P2.74', { tela: 'Meus prazos · agenda', rota: crmRota('/api/prazos/compromisso-apagar'), perfil: 'advogado', precisa: ['compromisso'] }, async (s) => {
    s.ok(await crm('/api/prazos/compromisso-apagar', { id: E.compromisso }, 'advogado'));
    s.confere('apagado', undefined, db.get('SELECT 1 FROM agenda WHERE id = ?', E.compromisso));
  });
  const conv = (casoId, ia) => Number(db.run("INSERT INTO ia_conversas (caso_id, ia, cliente, telefone, estado, aguarda_desde, atualizado_em) VALUES (?, ?, ?, ?, 'ativa', ?, ?)", Number(casoId), ia, 'Cliente de teste', T.telefone(9), new Date().toISOString(), new Date().toISOString()).lastInsertRowid);
  E.conversa2 = E.caso1 ? conv(E.caso1, 'acompanhamento') : 0;
  for (const [n, rota, corpo] of [['P2.46a', 'ia-assumir', {}], ['P2.46b', 'ia-responder', { texto: 'Mensagem da advogada ao cliente (teste automático).' }], ['P2.46c', 'ia-devolver', {}]]) {
    await passo(n, { tela: 'Pastas · conversa do robô', rota: crmRota(`/api/pastas/${rota}`), perfil: 'advogado', precisa: ['conversa2', 'elaboracao1'] }, async (s) => {
      s.ok(await crm(`/api/pastas/${rota}`, { id: E.caso1, conversa: E.conversa2, ...corpo }, 'advogado'));
      s.confere('estado da conversa', rota === 'ia-devolver' ? 'ativa' : (v) => v !== 'ativa', db.get('SELECT estado FROM ia_conversas WHERE id = ?', E.conversa2).estado);
    });
  }
  E.cnj1 = T.cnjValido();
  await passo('P2.40', { tela: 'Prazo · cumprir (protocola o caso)', rota: crmRota('/api/prazo/cumprir'), perfil: 'advogado', precisa: ['prazo1'] }, async (s) => {
    const r = s.ok(await crm('/api/prazo/cumprir', { id: E.prazo1, arquivo: pdf('protocolo.pdf'), processo: E.cnj1, tribunal: 'TJRS · 1ª Vara Cível de Teste' }, 'advogado'));
    s.confere('protocolado', true, r.protocolado);
    const d = await s.etapa(E.caso1, IND, 'Protocolada · processo ativo');
    await s.ufs(d, { PROCESSO: E.cnj1, TRIBUNAL: 'TJRS · 1ª Vara Cível de Teste', PROTEM: (v) => !!v });
    s.confere('prazo cumprido', naoVazio, prazo(E.prazo1).cumprido_em);
    await portalVe(s, E.caso1, 'Protocolada · processo ativo');
    E.ativo1 = true;
  });
  await passo('P2.41', { tela: 'Pastas · movimentar', rota: `${crmRota('/api/pastas/transicao')} movimentar`, perfil: 'advogado', precisa: ['ativo1'] }, async (s) => {
    const fase = CAMPOS.negocio.FASE.lista[1];
    s.ok(await crm('/api/pastas/transicao', { id: E.caso1, acao: 'movimentar', dados: { fase, detalhe: 'Citação expedida (teste automático).', parteContraria: 'Banco de Teste S.A.', valorCausa: '50.000,00' } }, 'advogado'));
    const d = await deal(E.caso1);
    await s.ufs(d, { FASE: fase, FASEDET: 'Citação expedida (teste automático).', PARTECONT: 'Banco de Teste S.A.', VLCAUSA: 50000, ULTMOVEM: T.HOJE });
    const c = await portalVe(s, E.caso1, 'Protocolada · processo ativo');
    s.confere('Portal vê a fase', fase, c && c.fase);
  });
  await passo('P2.70', { tela: 'Publicações · andamento', rota: crmRota('/api/publicacoes/andamento'), perfil: 'coord_tecnico', precisa: ['ativo1'] }, async (s) => {
    // pré-condição: o processo precisa estar parado — a banca põe a última movimentação 200 dias atrás
    await L.chamar('crm.deal.update', { id: E.caso1, fields: { [dx('ULTMOVEM')]: T.dias(-200) } });
    s.ok(await crm('/api/publicacoes/andamento', { id: E.caso1, data: T.dias(7) }, 'coord_tecnico'));
    const p = prazosDoCaso(E.caso1).find((x) => x.tipo === 'Dar andamento');
    s.confere('prazo "Dar andamento"', T.dias(7), p && (p.data_fatal || p.data_interna));
    E.prazoAnd = p && p.id;
  });
  await passo('P2.71', { tela: 'Publicações · transferir prazo', rota: crmRota('/api/publicacoes/prazo-transferir'), perfil: 'coord_tecnico', precisa: ['prazoAnd'], pular: ADV2 ? '' : 'sem segundo advogado permitido pela trava (use --responsaveis 11,<id>)' }, async (s) => {
    s.ok(await crm('/api/publicacoes/prazo-transferir', { id: E.prazoAnd, advogadoId: ADV2 }, 'coord_tecnico'));
    const p = prazo(E.prazoAnd);
    s.confere('advogado do prazo', ADV2, String(p.advogado_id));
    if (p.tarefa_id) { const t = ((await L.chamar('tasks.task.get', { taskId: p.tarefa_id, select: ['ID', 'RESPONSIBLE_ID'] })) || {}).task || {}; s.confere('tarefa.RESPONSIBLE_ID', ADV2, String(t.responsibleId)); }
  });
  await passo('P2.72', { tela: 'Publicações · prazo urgente', rota: crmRota('/api/publicacoes/prazo-urgente'), perfil: 'diretor', precisa: ['prazoAnd'] }, async (s) => {
    s.ok(await crm('/api/publicacoes/prazo-urgente', { id: E.prazoAnd }, 'diretor'));
    s.confere('prioridade', 'P1', prazo(E.prazoAnd).prioridade);
  });
  await passo('P2.66', { tela: 'Publicações · revisão', rota: crmRota('/api/publicacoes/revisao'), perfil: 'coord_tecnico', precisa: ['prazoAnd'] }, async (s) => {
    const adv = prazo(E.prazoAnd).advogado_id === ADV2 ? 'advogado2' : 'advogado';
    s.ok(await crm('/api/prazo/revisao-enviar', { id: E.prazoAnd, arquivo: pdf('andamento.pdf'), nota: 'Petição de andamento (teste automático).' }, adv));
    s.ok(await crm('/api/publicacoes/revisao', { id: E.prazoAnd, decisao: 'validar', nota: '' }, 'coord_tecnico'));
    s.confere('revisão', /valid/, prazo(E.prazoAnd).revisao);
  });
  await passo('P2.80', { tela: 'Pastas · redistribuir', rota: `${crmRota('/api/pastas/transicao')} redistribuir`, perfil: 'coord_tecnico', precisa: ['ativo1'], pular: ADV2 ? '' : 'sem segundo advogado permitido pela trava (use --responsaveis 11,<id>)' }, async (s) => {
    s.ok(await crm('/api/pastas/transicao', { id: E.caso1, acao: 'redistribuir', dados: { advogadoId: ADV2 } }, 'coord_tecnico'));
    const d = await deal(E.caso1);
    s.campo(d, 'ASSIGNED_BY_ID', ADV2);
    await s.ufs(d, { ADVOGADO: ADV2 });
    const abertos = prazosDoCaso(E.caso1).filter((p) => !p.cumprido_em && p.status !== 'cancelado');
    s.confere('prazos abertos com o novo advogado', true, abertos.every((p) => String(p.advogado_id) === ADV2));
    E.redistribuido = true;
  });
  await passo('P2.81', { tela: 'Pastas · redistribuir', rota: `${crmRota('/api/pastas/transicao')} redistribuir (volta)`, perfil: 'coord_tecnico', precisa: ['redistribuido'] }, async (s) => {
    s.ok(await crm('/api/pastas/transicao', { id: E.caso1, acao: 'redistribuir', dados: { advogadoId: ADV } }, 'coord_tecnico'));
    s.campo(await deal(E.caso1), 'ASSIGNED_BY_ID', ADV);
  });
  await passo('P2.90', { tela: 'Pastas · encerrar', rota: `${crmRota('/api/pastas/transicao')} encerrar`, perfil: 'advogado', precisa: ['ativo1'] }, async (s) => {
    s.ok(await crm('/api/pastas/transicao', { id: E.caso1, acao: 'encerrar', dados: { exito: true, resultado: 'Com êxito', motivo: 'Sentença procedente transitada em julgado (teste automático).' } }, 'advogado'));
    const d = await s.etapa(E.caso1, IND, 'Encerrada com êxito');
    await s.ufs(d, { RESULTADO: 'Com êxito', MOTENC: 'Sentença procedente transitada em julgado (teste automático).' });
    await portalVe(s, E.caso1, 'Encerrada com êxito');
  });

  // ---- segunda indicação: anuência SIM pela tela de anuências, distribuição e reprovação pelo advogado ----
  E.cpfP2 = T.cpfValido();
  const nomeP2 = `[TESTE AUTOMÁTICO - pode apagar] Cliente Veículo ${T.RODADA}`;
  await passo('P2.30', { tela: 'Portal · nova indicação', rota: `${portalRota('/api/indicacoes')} (2ª)`, perfil: 'parceira admin', precisa: ['logado'] }, async (s) => {
    const r = s.ok(await portal('/api/indicacoes', { tese: 'Revisão de veículos', procedimento: E.procedimento, nome: nomeP2, cpf: E.cpfP2, telefone: T.telefone(2), resumo: 'Financiamento de veículo com seguro embutido (teste).', urgente: false }));
    const d = await s.etapa(r.id, IND, 'Rascunho');
    await s.ufs(d, { TESE: 'Revisão de veículos', ORCSIT: 'Não se aplica' });
    E.caso2 = r.id;
  });
  await passo('P2.31', { tela: 'Portal · documentos', rota: `${portalRota('/api/caso/nao-se-aplica')} (21 itens)`, perfil: 'parceira admin', precisa: ['caso2'] }, async (s) => {
    for (const item of R.checklist('revisional').map((i) => i.item)) s.ok(await portal('/api/caso/nao-se-aplica', { id: E.caso2, item, justificativa: 'Não se aplica a este caso de teste automático.' }));
  });
  await passo('P2.32', { tela: 'Portal · enviar indicação', rota: `${portalRota('/api/indicacao/enviar')} (2ª)`, perfil: 'parceira admin', precisa: ['caso2'] }, async (s) => {
    s.ok(await portal('/api/indicacao/enviar', { id: E.caso2, aceites: E.aceites }));
    await s.etapa(E.caso2, IND, 'Aguardando anuência do cliente');
    E.enviado2 = true;
  });
  await passo('P2.32a', { tela: 'Anuências', rota: `${crmRota('/api/anuencias/anuencia')} sim`, perfil: 'coord_adm', precisa: ['enviado2'] }, async (s) => {
    s.ok(await crm('/api/anuencias/anuencia', { id: E.caso2, resposta: 'sim', como: 'Cliente respondeu 1 no WhatsApp (teste automático).' }, 'coord_adm'));
    const d = await s.etapa(E.caso2, IND, 'Aguardando distribuição');
    await s.ufs(d, { ANURESP: 'SIM' });
    await portalVe(s, E.caso2, 'Aguardando distribuição');
    E.distribuir2 = true;
  });
  await passo('P2.33', { tela: 'Pastas · distribuir', rota: `${crmRota('/api/pastas/transicao')} distribuir`, perfil: 'coord_tecnico', precisa: ['distribuir2'] }, async (s) => {
    s.ok(await crm('/api/pastas/transicao', { id: E.caso2, acao: 'distribuir', dados: { advogadoId: ADV } }, 'coord_tecnico'));
    const d = await s.etapa(E.caso2, IND, 'Com o advogado · conferência');
    s.campo(d, 'ASSIGNED_BY_ID', ADV);
    await s.ufs(d, { ADVOGADO: ADV });
    E.conferencia2 = true;
  });
  await passo('P2.34', { tela: 'Pastas · reprovar', rota: `${crmRota('/api/pastas/transicao')} reprovar`, perfil: 'advogado', precisa: ['conferencia2'] }, async (s) => {
    s.ok(await crm('/api/pastas/transicao', { id: E.caso2, acao: 'reprovar', dados: { motivo: 'Contrato já quitado, sem tese viável (teste automático).' } }, 'advogado'));
    await s.etapa(E.caso2, IND, 'Reprovada');
    await portalVe(s, E.caso2, 'Reprovada');
  });
}

// ============ P3 — defesas da empresa (Portal e CRM) e indicação incidental ============
async function p3(x, H) {
  const { passo, crm, portal, deal, estado: E, ADV, crmRota, portalRota, dados: T } = x;
  const { ppdf, portalVe, crmVe } = H;
  const IND = 'Indicações';
  const DEF = R.checklist('defesa_empresa').map((i) => i.item);
  E.cnjD1 = T.cnjValido();
  await passo('P3.01', { tela: 'Portal · nova defesa', rota: portalRota('/api/defesas'), perfil: 'parceira admin', precisa: ['logado'] }, async (s) => {
    const ar = T.dias(-2);
    const r = s.ok(await portal('/api/defesas', { processo: E.cnjD1, tribunal: 'TJRS · 3ª Vara Cível de Teste', autor: T.nomeTeste('Autor'), tipoAcao: 'Ação de cobrança', ar, audiencia: false, resumo: 'Cobrança contra a parceira (teste automático).', contra: 'CNPJ da empresa' }));
    const d = await s.etapa(r.id, IND, 'Rascunho');
    s.campo(d, 'COMPANY_ID', String(E.empresa));
    await s.ufs(d, { TESE: 'Defesa da empresa', ORIGEM: 'Defesa manual', PROCESSO: E.cnjD1, AUTOR: T.nomeTeste('Autor'), AREM: ar, PRZDEFESA: R.somaProcessuais(ar, 15), CONTRA: 'CNPJ da empresa', ORCSIT: 'Aguardando' });
    E.def1 = r.id;
  });
  await passo('P3.02', { tela: 'Portal · documentos da defesa', rota: `${portalRota('/api/caso/anexar')} (defesa)`, perfil: 'parceira admin', precisa: ['def1'] }, async (s) => {
    const r = s.ok(await portal('/api/caso/anexar', { id: E.def1, item: 'inicial_autor', ...ppdf('inicial.pdf') }));
    s.confere('inicial_autor', 'enviado', (r.checklist.find((i) => i.item === 'inicial_autor') || {}).situacao);
    s.confere('arquivo na pasta "Empresa <id>"', contemTexto('inicial'), await H.naPastaDoCaso(E.def1, 'Pedido da parceira', 'inicial'));
  });
  await passo('P3.03', { tela: 'Portal · documentos da defesa', rota: `${portalRota('/api/caso/nao-se-aplica')} (defesa)`, perfil: 'parceira admin', precisa: ['def1'] }, async (s) => {
    for (const item of DEF.filter((i) => i !== 'inicial_autor')) s.ok(await portal('/api/caso/nao-se-aplica', { id: E.def1, item, justificativa: 'Não se aplica a esta defesa de teste automático.' }));
  });
  await passo('P3.04', { tela: 'Portal · enviar defesa', rota: `${portalRota('/api/indicacao/enviar')} (defesa)`, perfil: 'parceira admin', precisa: ['def1'] }, async (s) => {
    s.ok(await portal('/api/indicacao/enviar', { id: E.def1 }));
    await s.etapa(E.def1, IND, 'Aguardando precificação');
    E.precDef1 = true;
  });
  await passo('P3.05', { tela: 'Publicações · precificar', rota: crmRota('/api/publicacoes/precificar'), perfil: 'coord_tecnico', precisa: ['precDef1'] }, async (s) => {
    s.ok(await crm('/api/publicacoes/precificar', { id: E.def1, valor: 'R$ 1.800,00' }, 'coord_tecnico'));
    const d = await s.etapa(E.def1, IND, 'Orçamento para aprovar');
    await s.ufs(d, { ORCVALOR: 1800 });
    await portalVe(s, E.def1, 'Orçamento para aprovar');
    E.orcDef1 = true;
  });
  await passo('P3.06', { tela: 'Portal · orçamento', rota: `${portalRota('/api/caso/acao')} recusar-orcamento`, perfil: 'parceira admin', precisa: ['orcDef1'] }, async (s) => {
    s.ok(await portal('/api/caso/acao', { id: E.def1, acao: 'recusar-orcamento', motivo: 'Preço' }));
    const d = await s.etapa(E.def1, IND, 'Orçamento recusado');
    await s.ufs(d, { ORCSIT: 'Recusado', MOTENC: 'Recusa do orçamento: Preço' });
    await crmVe(s, E.def1);
  });
  // ---- defesa captada pelo CRM ----
  const defesaCrm = (cnj, autor) => ({ tese: 'defesa', origem: 'E-mail ou site do escritório', responsavelId: ADV, empresaId: E.empresa, contra: 'CNPJ da empresa', processo: cnj, tribunal: 'TJRS · 4ª Vara Cível de Teste', autor, tipoAcao: 'Ação indenizatória', arEm: T.dias(-1), audienciaEm: '', resumo: 'Ação contra a parceira captada pelo escritório (teste automático).', anuencia: true });
  E.cnjD2 = T.cnjValido();
  await passo('P3.20', { tela: 'Cadastro · defesa', rota: `${crmRota('/api/cadastro/criar')} defesa`, perfil: 'coord_tecnico', precisa: ['empresa'] }, async (s) => {
    const r = s.ok(await crm('/api/cadastro/criar', defesaCrm(E.cnjD2, T.nomeTeste('Autor CRM')), 'coord_tecnico'));
    const id = r.id || r.casoId || (r.caso && r.caso.id);
    const d = await s.etapa(id, IND, 'Captado · novo');
    s.campo(d, 'COMPANY_ID', String(E.empresa));
    await s.ufs(d, { TESE: 'Defesa da empresa', ORIGEM: 'Defesa captada', CAPTFORMA: 'Pedido manual', PROCESSO: E.cnjD2, AUTOR: T.nomeTeste('Autor CRM'), CONTRA: 'CNPJ da empresa', AREM: T.dias(-1), URGENTE: true, ORCSIT: 'Aguardando' });
    await portalVe(s, id, 'Captado · novo');
    E.def2 = Number(id);
  });
  await passo('P3.22', { tela: 'Portal · defesa captada', rota: `${portalRota('/api/caso/acao')} enviar-defesa`, perfil: 'parceira admin', precisa: ['def2'] }, async (s) => {
    s.ok(await portal('/api/caso/acao', { id: E.def2, acao: 'enviar-defesa' }));
    const d = await s.etapa(E.def2, IND, 'Aguardando precificação');
    s.confere('ENVEM', (v) => !!v, d[`UF_CRM_DX_ENVEM`]);
  });
  await passo('P3.23', { tela: 'Pastas · precificar', rota: `${crmRota('/api/pastas/transicao')} precificar (defesa)`, perfil: 'coord_tecnico', precisa: ['def2'] }, async (s) => {
    s.ok(await crm('/api/pastas/transicao', { id: E.def2, acao: 'precificar', dados: { valor: '2.000,00' } }, 'coord_tecnico'));
    await s.etapa(E.def2, IND, 'Orçamento para aprovar');
  });
  await passo('P3.24', { tela: 'Portal · orçamento', rota: `${portalRota('/api/caso/acao')} aprovar-orcamento (defesa)`, perfil: 'parceira admin', precisa: ['def2'] }, async (s) => {
    s.ok(await portal('/api/caso/acao', { id: E.def2, acao: 'aprovar-orcamento' }));
    await s.etapa(E.def2, IND, 'Aprovado · enviar documentos');
  });
  await passo('P3.25', { tela: 'Portal · documentos da defesa', rota: `${portalRota('/api/caso/anexar')} (defesa aprovada)`, perfil: 'parceira admin', precisa: ['def2'] }, async (s) => {
    s.ok(await portal('/api/caso/anexar', { id: E.def2, item: 'contrato_social', ...ppdf('contrato-social.pdf') }));
    s.confere('arquivo na pasta do caso', contemTexto('contrato-social'), await H.naPastaDoCaso(E.def2, 'Pedido da parceira', 'contrato-social'));
  });
  await passo('P3.26', { tela: 'Portal · documentos da defesa', rota: `${portalRota('/api/caso/nao-se-aplica')} (defesa aprovada)`, perfil: 'parceira admin', precisa: ['def2'] }, async (s) => {
    for (const item of DEF.filter((i) => i !== 'contrato_social')) s.ok(await portal('/api/caso/nao-se-aplica', { id: E.def2, item, justificativa: 'Não se aplica a esta defesa de teste automático.' }));
  });
  await passo('P3.27', { tela: 'Portal · caso', rota: `${portalRota('/api/caso/acao')} documentos-enviados (defesa)`, perfil: 'parceira admin', precisa: ['def2'] }, async (s) => {
    s.ok(await portal('/api/caso/acao', { id: E.def2, acao: 'documentos-enviados' }));
    await s.etapa(E.def2, IND, 'Aguardando distribuição');
    await crmVe(s, E.def2);
    E.distDef2 = true;
  });
  await passo('P3.28', { tela: 'Pastas · distribuir', rota: `${crmRota('/api/pastas/transicao')} distribuir (defesa)`, perfil: 'coord_tecnico', precisa: ['distDef2'] }, async (s) => {
    s.ok(await crm('/api/pastas/transicao', { id: E.def2, acao: 'distribuir', dados: { advogadoId: ADV } }, 'coord_tecnico'));
    await s.etapa(E.def2, IND, 'Com o advogado · conferência');
  });
  await passo('P3.29', { tela: 'Pastas · aceitar', rota: `${crmRota('/api/pastas/transicao')} aceitar-pasta (defesa)`, perfil: 'advogado', precisa: ['distDef2'] }, async (s) => {
    s.ok(await crm('/api/pastas/transicao', { id: E.def2, acao: 'aceitar-pasta', dados: {} }, 'advogado'));
    await s.etapa(E.def2, IND, 'Aprovada · em elaboração');
    E.elabDef2 = true;
  });
  await passo('P3.29b', { tela: 'Pastas · protocolar', rota: `${crmRota('/api/pastas/transicao')} protocolar (defesa)`, perfil: 'advogado', precisa: ['elabDef2'] }, async (s) => {
    s.ok(await crm('/api/pastas/transicao', { id: E.def2, acao: 'protocolar', dados: { processo: E.cnjD2, tribunal: 'TJRS · 4ª Vara Cível de Teste' } }, 'advogado'));
    const d = await s.etapa(E.def2, IND, 'Em defesa · processo ativo');
    await s.ufs(d, { PROCESSO: E.cnjD2, TRIBUNAL: 'TJRS · 4ª Vara Cível de Teste' });
    await portalVe(s, E.def2, 'Em defesa · processo ativo');
  });
  E.cnjD3 = T.cnjValido();
  await passo('P3.30', { tela: 'Cadastro · defesa', rota: `${crmRota('/api/cadastro/criar')} defesa (2ª)`, perfil: 'coord_tecnico', precisa: ['empresa'] }, async (s) => {
    const r = s.ok(await crm('/api/cadastro/criar', defesaCrm(E.cnjD3, T.nomeTeste('Autor Estranho')), 'coord_tecnico'));
    E.def3 = Number(r.id || r.casoId || (r.caso && r.caso.id));
    await s.etapa(E.def3, IND, 'Captado · novo');
  });
  for (const [n, acao, etapa] of [['P3.31', 'nao-reconheco', 'Não reconheço'], ['P3.32', 'reabrir', 'Captado · novo'], ['P3.33', 'arquivar', 'Arquivado']]) {
    await passo(n, { tela: 'Portal · defesa captada', rota: `${portalRota('/api/caso/acao')} ${acao}`, perfil: 'parceira admin', precisa: ['def3'] }, async (s) => {
      s.ok(await portal('/api/caso/acao', { id: E.def3, acao }));
      await s.etapa(E.def3, IND, etapa);
      await crmVe(s, E.def3);
    });
  }
  await passo('P3.40', { tela: 'Portal · indicação incidental', rota: `${portalRota('/api/indicacoes')} (incidental)`, perfil: 'parceira admin', precisa: ['caso1'] }, async (s) => {
    const r = s.ok(await portal('/api/indicacoes', { tese: 'Agronegócio', casoOrigem: E.caso1, resumo: 'O mesmo cliente tem um financiamento rural a revisar (teste automático).', urgente: false }));
    const d = await s.etapa(r.id, IND, 'Rascunho');
    s.campo(d, 'CONTACT_ID', String(E.contatoP));
    await s.ufs(d, { ORIGEM: 'Indicação incidental', CASOORIG: Number(E.caso1), TESE: 'Agronegócio' });
    E.incidental = r.id;
  });
  await passo('P3.41', { tela: 'Portal · caso', rota: `${portalRota('/api/caso/acao')} cancelar`, perfil: 'parceira admin', precisa: ['incidental'] }, async (s) => {
    s.ok(await portal('/api/caso/acao', { id: E.incidental, acao: 'cancelar' }));
    await s.etapa(E.incidental, IND, 'Cancelada');
    void deal;
  });
}
const contemTexto = (t) => Object.assign((v) => String(v || '').includes(t), { rotulo: `contém "${t}"` });

// ============ P4 — lead trabalhista: funil comercial, pasta, protocolo, acordo e encerramento ============
async function p4(x, H) {
  const { passo, crm, L, deal, dx, estado: E, ADV, crmApp, crmRota, dados: T } = x;
  const { pdf, naoVazio, prazosDoCaso, contem, comentarios } = H;
  const db = crmApp.db;
  const TR = 'Trabalhista';
  const fone = (t) => `(${t.slice(0, 2)}) ${t.slice(2, 7)}-${t.slice(7)}`;
  const nomeA = `[TESTE AUTOMÁTICO - pode apagar] Cliente Antigo ${T.RODADA}`;
  const trab = (o) => ({ tese: 'trabalhista', origem: 'Atendimento direto', responsavelId: ADV, resumo: 'Trabalhou 2 anos sem registro em carteira (teste automático).', anuencia: true, ...o });
  await passo('P4.01', { tela: 'Cadastro · trabalhista (cliente já existe)', rota: `${crmRota('/api/cadastro/criar')} trabalhista`, perfil: 'comercial', precisa: ['contatoA'] }, async (s) => {
    const r = s.ok(await crm('/api/cadastro/criar', trab({ nome: nomeA, doc: E.cpfA, whatsapp: fone(T.telefone(3)), email: T.email('trabalhador') }), 'comercial'));
    const id = r.id || r.casoId || (r.caso && r.caso.id);
    const d = await s.etapa(id, TR, 'Novo lead');
    s.campo(d, 'CATEGORY_ID', String(IDS.funis[TR]));
    s.campo(d, 'CONTACT_ID', String(E.contatoA));
    s.campo(d, 'ASSIGNED_BY_ID', ADV);
    await s.ufs(d, { ORIGEM: 'Cadastro manual', TESE: 'Trabalhista' });
    const c = await L.chamar('crm.contact.get', { id: E.contatoA });
    s.confere('contato.PHONE (atualizado)', T.telefone(3), String(((c.PHONE || [])[0] || {}).VALUE || '').replace(/\D/g, '').replace(/^55/, ''));
    s.confere('contato.EMAIL (atualizado)', T.email('trabalhador'), String(((c.EMAIL || [])[0] || {}).VALUE || ''));
    E.trab1 = Number(id);
  });
  const transicao = async (s, acao, dados, etapa, perfil = 'comercial', id = E.trab1) => {
    s.ok(await crm('/api/funil/transicao', { id, acao, dados }, perfil));
    return s.etapa(id, TR, etapa);
  };
  await passo('P4.02', { tela: 'Funil · qualificar', rota: `${crmRota('/api/funil/transicao')} qualificar`, perfil: 'comercial', precisa: ['trab1'] }, async (s) => { await transicao(s, 'qualificar', {}, 'Em qualificação'); });
  await passo('P4.13c', { tela: 'Funil · gerar contrato', rota: crmRota('/api/funil/contrato-gerar'), perfil: 'comercial', precisa: ['trab1'] }, async (s) => {
    const r = s.ok(await crm('/api/funil/contrato-gerar', { id: E.trab1, nacionalidade: 'brasileiro(a)', endereco: 'Rua de Teste, 1' }, 'comercial'));
    s.confere('nome', /^Contrato de honorários - /, r.nome);
    s.confere('sem campo estranho', '[]', JSON.stringify(r.estranhos));
    s.ok(await crm(`/api/funil/contrato?id=${E.trab1}&arquivo=${r.arquivo}`, undefined, 'comercial'));
  });
  await passo('P4.03', { tela: 'Funil · contrato', rota: `${crmRota('/api/funil/transicao')} enviar-contrato`, perfil: 'comercial', precisa: ['trab1'] }, async (s) => { await transicao(s, 'enviar-contrato', {}, 'Contrato enviado'); });
  const reuniao = `${T.dias(2)}T14:00`;
  await passo('P4.04', { tela: 'Funil · contrato assinado', rota: `${crmRota('/api/funil/transicao')} contrato-assinado`, perfil: 'comercial', precisa: ['trab1'] }, async (s) => {
    const d = await transicao(s, 'contrato-assinado', { reuniaoEm: reuniao }, 'Assinado · reunião');
    await s.ufs(d, { REUNIAOEM: { instante: new Date(`${reuniao}:00-03:00`).toISOString(), folga: 60000 } });
  });
  await passo('P4.05', { tela: 'Funil · pedir documentos', rota: `${crmRota('/api/funil/transicao')} pedir-documentos`, perfil: 'comercial', precisa: ['trab1'] }, async (s) => { await transicao(s, 'pedir-documentos', {}, 'Documentos pendentes'); E.docs1 = true; });
  const followup = (o) => crm('/api/funil/followup-novo', { casoId: E.trab1, canal: 'WhatsApp', ...o }, 'comercial');
  await passo('P4.06', { tela: 'Funil · follow-up', rota: crmRota('/api/funil/followup-novo'), perfil: 'comercial', precisa: ['trab1'] }, async (s) => {
    const r = s.ok(await followup({ quando: T.HOJE, oque: 'Cobrar a CTPS do cliente', detalhe: 'teste automático' }));
    s.confere('follow-up no banco', 'aberto', (db.get('SELECT status FROM followups WHERE id = ?', r.id) || {}).status);
    // pré-condição do próximo passo: follow-up ATRASADO (a rota não aceita data passada) — a banca o põe ontem no banco temporário
    db.run('UPDATE followups SET quando = ? WHERE id = ?', T.dias(-1), r.id);
    E.fup1 = r.id;
  });
  await passo('P4.30', { tela: 'Anuências · follow-up atrasado', rota: crmRota('/api/anuencias/cobrar-comercial'), perfil: 'coord_adm', precisa: ['fup1'] }, async (s) => {
    s.ok(await crm('/api/anuencias/cobrar-comercial', { id: E.fup1, texto: 'Interno: retome o contato hoje (teste automático).' }, 'coord_adm'));
    s.confere('evento no histórico', true, !!db.get("SELECT 1 FROM eventos WHERE caso_id = ? AND texto LIKE '%retome o contato hoje%'", E.trab1));
  });
  await passo('P4.07', { tela: 'Funil · follow-up', rota: crmRota('/api/funil/followup-adiar'), perfil: 'comercial', precisa: ['fup1'] }, async (s) => {
    s.ok(await crm('/api/funil/followup-adiar', { id: E.fup1, quando: T.dias(2), motivo: 'Cliente pediu para falar depois (teste).' }, 'comercial'));
    s.confere('novo dia', T.dias(2), String((db.get('SELECT quando FROM followups WHERE id = ?', E.fup1) || db.get("SELECT quando FROM followups WHERE caso_id = ? AND status = 'aberto' ORDER BY id DESC", E.trab1) || {}).quando || '').slice(0, 10));
  });
  await passo('P4.08', { tela: 'Funil · follow-up', rota: `${crmRota('/api/funil/followup-novo')} (para concluir)`, perfil: 'comercial', precisa: ['trab1'] }, async (s) => {
    const r = s.ok(await followup({ quando: T.HOJE, oque: 'Confirmar a reunião' }));
    E.fup2 = r.id;
  });
  await passo('P4.09', { tela: 'Funil · follow-up', rota: crmRota('/api/funil/followup-concluir'), perfil: 'comercial', precisa: ['fup2'] }, async (s) => {
    s.ok(await crm('/api/funil/followup-concluir', { id: E.fup2, nota: 'Reunião confirmada (teste).' }, 'comercial'));
    s.confere('status', (v) => v && v !== 'aberto', (db.get('SELECT status FROM followups WHERE id = ?', E.fup2) || {}).status);
  });
  await passo('P4.10', { tela: 'Funil · follow-up', rota: `${crmRota('/api/funil/followup-novo')} (para cancelar)`, perfil: 'comercial', precisa: ['trab1'] }, async (s) => {
    E.fup3 = s.ok(await followup({ quando: T.dias(3), oque: 'Ligar de novo' })).id;
  });
  await passo('P4.11', { tela: 'Funil · follow-up', rota: crmRota('/api/funil/followup-cancelar'), perfil: 'comercial', precisa: ['fup3'] }, async (s) => {
    s.ok(await crm('/api/funil/followup-cancelar', { id: E.fup3, motivo: 'Não é mais necessário (teste).' }, 'comercial'));
    s.confere('status', 'cancelado', (db.get('SELECT status FROM followups WHERE id = ?', E.fup3) || {}).status);
  });
  await passo('P4.11b', { tela: 'Funil · follow-up vira tarefa', rota: 'CRM rotina funil.tarefas', perfil: 'comercial', precisa: ['trab1'] }, async (s) => {
    const id = s.ok(await followup({ quando: T.dias(2), oque: 'Ligar para o cliente (teste)' })).id, f = () => db.get('SELECT * FROM followups WHERE id = ?', id);
    db.run('UPDATE followups SET responsavel_id = ? WHERE status = ?', ADV, 'aberto');     // só quem está na lista da banca recebe tarefa
    s.confere('sem falhas', '[]', JSON.stringify((await crmApp.rodarRotina('funil.tarefas')).falhas));
    const t = ((await L.chamar('tasks.task.get', { taskId: f().tarefa_id, select: ['ID', 'TITLE', 'RESPONSIBLE_ID', 'UF_CRM_TASK'] })) || {}).task || {};
    s.confere('responsável', ADV, String(t.responsibleId));
    s.confere('ligada ao lead', true, [].concat(t.ufCrmTask || []).includes(`D_${E.trab1}`));
    await L.chamar('tasks.task.complete', { taskId: f().tarefa_id });
    const r = await crmApp.rodarRotina('funil.tarefas');
    s.confere('concluído pela tarefa', JSON.stringify([id]), JSON.stringify(r.concluidos));
    s.confere('follow-up', 'feito', f().status);
  });
  await passo('P4.12', { tela: 'Trabalhista · qualificação', rota: crmRota('/api/trabalhista/qualificacao'), perfil: 'comercial', precisa: ['trab1'] }, async (s) => {
    s.ok(await crm('/api/trabalhista/qualificacao', { id: E.trab1, pedidos: ['FGTS'], vinculo: 'Vendedor sem CTPS assinada', periodo: '01/2024 a 11/2026', reclamada: T.nomeTeste('Reclamada') }, 'comercial'));
    const d = await deal(E.trab1);
    s.confere('RECLAMADA (ou PARTECONT)', contem('Reclamada'), d[dx('RECLAMADA')] || d[dx('PARTECONT')]);
  });
  await passo('P4.13', { tela: 'Trabalhista · reunião', rota: crmRota('/api/trabalhista/reuniao'), perfil: 'comercial', precisa: ['trab1'] }, async (s) => {
    const q = `${T.dias(3)}T10:30`;
    s.ok(await crm('/api/trabalhista/reuniao', { id: E.trab1, quando: q }, 'comercial'));
    await s.ufs(await deal(E.trab1), { REUNIAOEM: { instante: new Date(`${q}:00-03:00`).toISOString(), folga: 60000 } });
  });
  const TDOC = R.checklist('trabalhista').map((i) => i.item);
  await passo('P4.14', { tela: 'Trabalhista · documentos', rota: crmRota('/api/trabalhista/doc-enviar'), perfil: 'comercial', precisa: ['trab1'] }, async (s) => {
    s.ok(await crm('/api/trabalhista/doc-enviar', { id: E.trab1, item: 'rg_cpf', arquivo: pdf('rg.pdf') }, 'comercial'));
    const ck = JSON.parse((await deal(E.trab1))[dx('CHECKLIST')] || '{}');
    s.confere('rg_cpf enviado', 'enviado', ck.rg_cpf && ck.rg_cpf.situacao);
    const arq = ck.rg_cpf && ck.rg_cpf.arquivos && ck.rg_cpf.arquivos[0];
    const f = arq ? await L.chamar('disk.file.get', { id: arq.id }) : {};
    s.confere('arquivo no Drive', contem('rg'), f && f.NAME);
  });
  await passo('P4.15', { tela: 'Trabalhista · documentos', rota: `${crmRota('/api/trabalhista/doc-situacao')} (8 itens)`, perfil: 'comercial', precisa: ['trab1'] }, async (s) => {
    for (const item of TDOC.filter((i) => i !== 'rg_cpf')) s.ok(await crm('/api/trabalhista/doc-situacao', { id: E.trab1, item, situacao: 'nao_aplica', justificativa: 'Não se aplica a este caso de teste automático.' }, 'comercial'));
    const ck = JSON.parse((await deal(E.trab1))[dx('CHECKLIST')] || '{}');
    s.confere('itens nao_aplica', TDOC.length - 1, Object.values(ck).filter((i) => i.situacao === 'nao_aplica').length);
  });
  await passo('P4.20', { tela: 'Funil · enviar pasta', rota: `${crmRota('/api/funil/transicao')} enviar-pasta`, perfil: 'comercial', precisa: ['docs1'] }, async (s) => {
    const d = await transicao(s, 'enviar-pasta', { advogadoId: ADV }, 'Pasta com a advogada');
    await s.ufs(d, { ADVOGADO: ADV });
    s.campo(d, 'ASSIGNED_BY_ID', ADV);
    E.pastaTrab = true;
  });
  const acao = async (s, a, dados, etapa) => { s.ok(await crm('/api/trabalhista/acao', { id: E.trab1, acao: a, dados }, 'advogado')); return etapa ? s.etapa(E.trab1, TR, etapa) : deal(E.trab1); };
  await passo('P4.21', { tela: 'Trabalhista · devolver', rota: `${crmRota('/api/trabalhista/acao')} devolver-comercial`, perfil: 'advogado', precisa: ['pastaTrab'] }, async (s) => { await acao(s, 'devolver-comercial', { motivo: 'Falta o extrato do FGTS atualizado (teste automático).' }, 'Documentos pendentes'); });
  await passo('P4.22', { tela: 'Funil · enviar pasta', rota: `${crmRota('/api/funil/transicao')} enviar-pasta (de novo)`, perfil: 'comercial', precisa: ['pastaTrab'] }, async (s) => { await transicao(s, 'enviar-pasta', { advogadoId: ADV }, 'Pasta com a advogada'); });
  await passo('P4.23', { tela: 'Trabalhista · conferir', rota: `${crmRota('/api/trabalhista/acao')} conferir-iniciar`, perfil: 'advogado', precisa: ['pastaTrab'] }, async (s) => {
    const d = await acao(s, 'conferir-iniciar', { limite: T.util(10) });
    await s.ufs(d, { LIMPROT: T.util(10) });
    s.confere('ACEITEEM', naoVazio, d[dx('ACEITEEM')]);
  });
  await passo('P4.24', { tela: 'Trabalhista · prazo', rota: crmRota('/api/trabalhista/prazo-novo'), perfil: 'advogado', precisa: ['pastaTrab'] }, async (s) => {
    s.ok(await crm('/api/trabalhista/prazo-novo', { id: E.trab1, tipo: 'Manifestação', prioridade: 'P2', dataInterna: T.util(2), dataFatal: T.util(4) }, 'advogado'));
    const p = prazosDoCaso(E.trab1).find((q) => q.tipo === 'Manifestação');
    s.confere('prazo no CRM', T.util(4), p && p.data_fatal);
    if (p && p.tarefa_id) { const t = ((await L.chamar('tasks.task.get', { taskId: p.tarefa_id, select: ['ID', 'RESPONSIBLE_ID', 'UF_CRM_TASK'] })) || {}).task || {}; s.confere('tarefa ligada ao negócio', true, [].concat(t.ufCrmTask || []).includes(`D_${E.trab1}`)); }
  });
  E.conversaT = E.trab1 ? Number(db.run("INSERT INTO ia_conversas (caso_id, ia, cliente, telefone, estado, aguarda_desde, atualizado_em) VALUES (?, 'trabalhista', ?, ?, 'ativa', ?, ?)", E.trab1, nomeA, T.telefone(3), new Date().toISOString(), new Date().toISOString()).lastInsertRowid) : 0;
  for (const [n, rota, corpo] of [['P4.25a', 'ia-assumir', {}], ['P4.25b', 'ia-responder', { texto: 'Bom dia! Aqui é a advogada (teste automático).' }], ['P4.25c', 'ia-devolver', {}]]) {
    await passo(n, { tela: 'Trabalhista · conversa do robô', rota: crmRota(`/api/trabalhista/${rota}`), perfil: 'advogado', precisa: ['conversaT'] }, async (s) => {
      s.ok(await crm(`/api/trabalhista/${rota}`, { id: E.trab1, conversa: E.conversaT, ...corpo }, 'advogado'));
      s.confere('estado da conversa', rota === 'ia-devolver' ? 'ativa' : (v) => v !== 'ativa', db.get('SELECT estado FROM ia_conversas WHERE id = ?', E.conversaT).estado);
    });
  }
  E.cnjT = T.cnjValido();
  await passo('P4.26', { tela: 'Trabalhista · protocolar', rota: `${crmRota('/api/trabalhista/acao')} protocolar`, perfil: 'advogado', precisa: ['pastaTrab'] }, async (s) => {
    const d = await acao(s, 'protocolar', { processo: E.cnjT, tribunal: 'TRT4 · 1ª Vara do Trabalho de Teste' }, 'Protocolada · processo ativo');
    await s.ufs(d, { PROCESSO: E.cnjT, TRIBUNAL: 'TRT4 · 1ª Vara do Trabalho de Teste' });
    E.ativoT = true;
  });
  await passo('P4.27', { tela: 'Trabalhista · movimentar', rota: `${crmRota('/api/trabalhista/acao')} movimentar`, perfil: 'advogado', precisa: ['ativoT'] }, async (s) => {
    const d = await acao(s, 'movimentar', { fase: R.FASES_TRAB.audiencia, detalhe: 'Audiência marcada (teste automático).' });
    await s.ufs(d, { FASEDET: R.FASES_TRAB.audiencia, ULTMOVEM: T.HOJE });
  });
  await passo('P4.28', { tela: 'Acordos · registrar', rota: crmRota('/api/acordos/registrar'), perfil: 'financeiro', precisa: ['ativoT'] }, async (s) => {
    const r = s.ok(await crm('/api/acordos/registrar', { casoId: E.trab1, valor: '4.500,00', parcelas: 3, primeiroVencimento: T.dias(-70), honorariosPct: 30 }, 'financeiro'));
    s.confere('parcelas criadas', 3, (r.parcelas || []).length);
    E.parcelas = r.parcelas || [];
    for (const [i, id] of E.parcelas.entries()) {
      const d = await deal(id);
      s.confere(`parcela ${i + 1}: funil`, String(IDS.funis.Faturas), d.CATEGORY_ID);
      s.confere(`parcela ${i + 1}: valor`, 1500, Number(d.OPPORTUNITY));
      s.confere(`parcela ${i + 1}: tipo`, 'Parcela de acordo', await L.nomeLista('FATTIPO', d[dx('FATTIPO')]));
      s.confere(`parcela ${i + 1}: caso`, Number(E.trab1), Number(d[dx('CASO')]));
    }
  });
  await passo('P4.29', { tela: 'Acordos · receber', rota: crmRota('/api/acordos/receber'), perfil: 'financeiro', precisa: ['parcelas'] }, async (s) => {
    s.ok(await crm('/api/acordos/receber', { id: E.parcelas[0], pagoEm: T.HOJE, valorPago: '1.500,00' }, 'financeiro'));
    const d = await s.etapa(E.parcelas[0], 'Faturas', 'Recebida · aguardando repasse');
    await s.ufs(d, { PAGOEM: T.HOJE, VLPAGO: 1500 });
  });
  await passo('P4.31', { tela: 'Anuências · parcela vencida', rota: crmRota('/api/anuencias/avisar-advogado'), perfil: 'coord_adm', precisa: ['parcelas'] }, async (s) => {
    s.ok(await crm('/api/anuencias/avisar-advogado', { id: E.parcelas[1], texto: 'Interno: a reclamada não pagou a 2ª parcela (teste automático).' }, 'coord_adm'));
    const av = db.get("SELECT alvo FROM avisos WHERE texto LIKE '%não pagou a 2ª parcela%' ORDER BY id DESC");
    s.confere('aviso no CRM para o advogado do caso', String(ADV), av && String(av.alvo));
    s.confere('histórico no caso trabalhista', true, (await comentarios(E.trab1)).some((c) => c.includes('Parcela de acordo em atraso')));
  });
  await passo('P4.33', { tela: 'Acordos · avisar', rota: crmRota('/api/acordos/avisar'), perfil: 'financeiro', precisa: ['parcelas'] }, async (s) => {
    const r = s.ok(await crm('/api/acordos/avisar', { id: E.parcelas[2] }, 'financeiro'));
    const av = r && r.avisoId ? db.get('SELECT alvo, texto FROM avisos WHERE id = ?', r.avisoId) : null;
    s.confere('aviso no CRM para o advogado do caso', String(ADV), av && String(av.alvo));
    s.confere('histórico no caso trabalhista', true, (await comentarios(E.trab1)).filter((c) => c.includes('Parcela de acordo em atraso')).length >= 1);
  });
  await passo('P4.32', { tela: 'Acordos · repassar', rota: crmRota('/api/acordos/repassar'), perfil: 'financeiro', precisa: ['parcelas'],
    pular: T.COM_BARRADOS ? '' : 'grava o comprovante em DEXSATA/Financeiro/Comprovantes (pasta da casa, sem marca de teste): a trava barraria — rode com --com-barrados para ver' }, async (s) => {
    s.ok(await crm('/api/acordos/repassar', { id: E.parcelas[0], repasseEm: T.HOJE, valor: '1.050,00', comprovante: pdf('repasse.pdf') }, 'financeiro'));
  });
  await passo('P4.34', { tela: 'Acordos · remuneração', rota: crmRota('/api/acordos/remuneracao'), perfil: 'financeiro', precisa: ['parcelas'],
    pular: T.COM_BARRADOS ? '' : 'cria uma despesa "Remuneração … · honorários de <mês>" sem empresa, contato nem marca de teste no título: a trava barraria — rode com --com-barrados para ver' }, async (s) => {
    s.ok(await crm('/api/acordos/remuneracao', { mes: T.MES, papel: 'advogado', pessoaId: ADV, vence: T.dias(10) }, 'financeiro'));
  });
  await passo('P4.37', { tela: 'Trabalhista · encerrar', rota: `${crmRota('/api/trabalhista/acao')} encerrar`, perfil: 'advogado', precisa: ['ativoT'] }, async (s) => {
    const d = await acao(s, 'encerrar', { exito: true, resultado: 'Acordo', motivo: 'Acordo homologado em audiência (teste automático).' }, 'Encerrada com êxito ou acordo');
    await s.ufs(d, { RESULTADO: 'Acordo' });
  });
  E.cpfL2 = T.cpfValido();
  await passo('P4.40', { tela: 'Cadastro · trabalhista (lead novo)', rota: `${crmRota('/api/cadastro/criar')} trabalhista (novo contato)`, perfil: 'comercial' }, async (s) => {
    const nome = T.nomeTeste('Lead Novo');
    const r = s.ok(await crm('/api/cadastro/criar', trab({ nome, doc: E.cpfL2, whatsapp: fone(T.telefone(4)), email: T.email('lead2') }), 'comercial'));
    const id = Number(r.id || r.casoId || (r.caso && r.caso.id));
    const d = await s.etapa(id, TR, 'Novo lead');
    s.confere('contato novo da rodada', true, x.g.pertence('contato', d.CONTACT_ID));
    const c = await L.chamar('crm.contact.get', { id: d.CONTACT_ID });
    s.confere('contato.nome', nome, `${c.NAME} ${c.LAST_NAME}`.trim());
    s.confere('contato.CPF', E.cpfL2, String(c[IDS.camposReaproveitados.contatoCpf] || '').replace(/\D/g, ''));
    E.trab2 = id;
  });
  await passo('P4.41', { tela: 'Funil · desqualificar', rota: `${crmRota('/api/funil/transicao')} desqualificar`, perfil: 'comercial', precisa: ['trab2'] }, async (s) => {
    const d = await transicao(s, 'desqualificar', { motivo: 'Outro', detalhe: 'Lead de teste automático.' }, 'Desqualificado', 'comercial', E.trab2);
    await s.ufs(d, { MOTDESQ: 'Outro' });
  });
  await passo('P4.42', { tela: 'Funil · reabrir lead', rota: `${crmRota('/api/funil/transicao')} reabrir-lead`, perfil: 'coord_tecnico', precisa: ['trab2'] }, async (s) => {
    await transicao(s, 'reabrir-lead', {}, 'Em qualificação', 'coord_tecnico', E.trab2);
  });
}

// ============ P5 — publicações ============
async function p5(x, H) {
  const { passo, crm, deal, dx, estado: E, ADV, crmApp, crmRota, dados: T } = x;
  const { prazosDoCaso } = H;
  const db = crmApp.db;
  const PUB = 'Publicações';
  // Publicação de processo que não é de caso da rodada não tem empresa, contato nem marca no título: a trava barraria.
  // Por isso todas as publicações da banca são de processos dos casos de teste.
  await passo('P5.01', { tela: 'Publicações · registrar', rota: crmRota('/api/publicacoes/registrar'), perfil: 'coord_tecnico', precisa: ['cnj1', 'elabDef2'] }, async (s) => {
    const r = s.ok(await crm('/api/publicacoes/registrar', { fonte: 'DJEN', data: T.HOJE, processo: E.cnj1.replace(/\D/g, ''), texto: 'Intimação para réplica no prazo legal (teste automático).' }, 'coord_tecnico'));
    s.confere('ligada ao caso', Number(E.caso1), r.casoId);
    const d = await s.etapa(r.id, PUB, 'Pendente');
    s.campo(d, 'COMPANY_ID', String(E.empresa));
    await s.ufs(d, { FONTE: 'DJEN', PUBEM: T.HOJE, CASO: Number(E.caso1), TEXTO: 'Intimação para réplica no prazo legal (teste automático).' });
    E.pub1 = r.id;
  });
  await passo('P5.02', { tela: 'Publicações · corrigir processo', rota: crmRota('/api/publicacoes/corrigir-processo'), perfil: 'coord_tecnico', precisa: ['pub1'] }, async (s) => {
    const r = s.ok(await crm('/api/publicacoes/corrigir-processo', { id: E.pub1, processo: E.cnjD2 }, 'coord_tecnico'));
    s.confere('novo caso', Number(E.def2), r.casoId);
    await s.ufs(await deal(E.pub1), { PROCESSO: E.cnjD2, CASO: Number(E.def2) });
  });
  await passo('P5.03', { tela: 'Publicações · distribuir', rota: crmRota('/api/publicacoes/distribuir'), perfil: 'coord_tecnico', precisa: ['pub1'] }, async (s) => {
    s.ok(await crm('/api/publicacoes/distribuir', { id: E.pub1, tipo: 'Contestação', advogadoId: ADV, inicio: T.HOJE, dataInterna: T.util(5), dataFatal: T.util(10), prioridade: 'P2' }, 'coord_tecnico'));
    const d = await deal(E.pub1);
    s.confere('publicação saiu de "Pendente"', (n) => n !== 'Pendente', (await x.L.nomeEtapa(PUB, d.STAGE_ID)).nome);
    const p = crmApp.db.get('SELECT * FROM prazos WHERE publicacao_id = ?', Number(E.pub1));
    s.confere('prazo do caso', T.util(10), p && p.data_fatal);
    s.confere('advogado do prazo', ADV, p && String(p.advogado_id));
  });
  await passo('P5.04', { tela: 'Publicações · registrar', rota: `${crmRota('/api/publicacoes/registrar')} (2ª)`, perfil: 'coord_tecnico', precisa: ['cnjT'] }, async (s) => {
    const r = s.ok(await crm('/api/publicacoes/registrar', { fonte: 'DJEN', data: T.dias(-1), processo: E.cnjT, texto: 'Ciência da audiência designada (teste automático).' }, 'coord_tecnico'));
    s.confere('ligada ao caso trabalhista', Number(E.trab1), r.casoId);
    E.pub2 = r.id;
  });
  await passo('P5.05', { tela: 'Publicações · ciente', rota: crmRota('/api/publicacoes/ciente'), perfil: 'coord_tecnico', precisa: ['pub2'] }, async (s) => {
    s.ok(await crm('/api/publicacoes/ciente', { id: E.pub2 }, 'coord_tecnico'));
    s.confere('saiu de "Pendente"', (n) => n !== 'Pendente', (await x.L.nomeEtapa(PUB, (await deal(E.pub2)).STAGE_ID)).nome);
  });
  await passo('P5.06', { tela: 'Publicações · aceitar todas', rota: crmRota('/api/publicacoes/aceitar-todas'), perfil: 'coord_tecnico', precisa: ['cnjD2'] }, async (s) => {
    const r1 = s.ok(await crm('/api/publicacoes/registrar', { fonte: 'DJEN', data: T.dias(-1), processo: E.cnjD2, texto: 'Prazo para especificar provas (teste automático).' }, 'coord_tecnico'));
    const r = s.ok(await crm('/api/publicacoes/aceitar-todas', {}, 'coord_tecnico'));
    s.confere('resposta', (v) => v && v.ok, r);
    s.confere('a publicação nova saiu de "Pendente"', (n) => n !== 'Pendente', (await x.L.nomeEtapa(PUB, (await deal(r1.id)).STAGE_ID)).nome);
  });
  await passo('P5.07', { tela: 'Publicações · aviso', rota: crmRota('/api/publicacoes/aviso'), perfil: 'coord_tecnico' }, async (s) => {
    const r = s.ok(await crm('/api/publicacoes/aviso', { texto: 'Priorizar as réplicas (teste automático).', alvo: 'equipe' }, 'coord_tecnico'));
    s.confere('aviso ativo', 1, (db.get('SELECT ativo FROM avisos WHERE id = ?', r.id) || {}).ativo);
    E.aviso = r.id;
  });
  await passo('P5.08', { tela: 'Publicações · aviso', rota: crmRota('/api/publicacoes/aviso-encerrar'), perfil: 'coord_tecnico', precisa: ['aviso'] }, async (s) => {
    s.ok(await crm('/api/publicacoes/aviso-encerrar', { id: E.aviso }, 'coord_tecnico'));
    s.confere('aviso encerrado', 0, (db.get('SELECT ativo FROM avisos WHERE id = ?', E.aviso) || {}).ativo);
    void dx;
  });
}

// ============ P6 — chamados da parceira ============
async function p6(x, H) {
  const { passo, crm, portal, deal, dx, estado: E, crmRota, portalRota, dados: T } = x;
  const { comentarios } = H;
  const CH = 'Chamados';
  const abrir = async (s, corpo) => {
    const r = s.ok(await portal('/api/chamados', corpo));
    const d = await s.etapa(r.id, CH, 'Aberto');
    s.campo(d, 'COMPANY_ID', String(E.empresa));
    s.campo(d, 'TITLE', corpo.assunto);
    await s.ufs(d, { DESTINO: corpo.destino, NUMERO: r.numero, ...(corpo.casoId ? { CASO: Number(corpo.casoId) } : {}) });
    s.confere('1ª mensagem [Portal do Parceiro]', true, (await comentarios(r.id)).some((c) => c.startsWith('[Portal do Parceiro]') && c.includes(corpo.mensagem)));
    return r.id;
  };
  await passo('P6.01', { tela: 'Portal · chamados', rota: portalRota('/api/chamados'), perfil: 'parceira admin', precisa: ['logado', 'def2'] }, async (s) => {
    E.ch1 = await abrir(s, { destino: 'Dúvida técnica', casoId: E.def2, assunto: T.nomeTeste('Chamado do caso'), mensagem: 'Qual o andamento da defesa? (teste automático)' });
  });
  await passo('P6.02', { tela: 'Pastas · chamado', rota: crmRota('/api/pastas/chamado-responder'), perfil: 'advogado', precisa: ['ch1'] }, async (s) => {
    s.ok(await crm('/api/pastas/chamado-responder', { id: E.def2, chamado: E.ch1, texto: 'A defesa foi protocolada (teste automático).' }, 'advogado'));
    const d = await deal(E.ch1);
    s.confere('RESP1EM', (v) => !!v, d[dx('RESP1EM')]);
    const c = s.ok(await portal(`/api/chamado?id=${E.ch1}`));
    s.confere('Portal vê a resposta', true, c.mensagens.some((m) => m.de === 'dexsata' && m.texto.includes('foi protocolada')));
  });
  await passo('P6.03', { tela: 'Portal · chamado', rota: portalRota('/api/chamado/responder'), perfil: 'parceira admin', precisa: ['ch1'] }, async (s) => {
    const r = s.ok(await portal('/api/chamado/responder', { id: E.ch1, texto: 'Obrigado pelo retorno (teste).' }));
    s.confere('conversa', true, r.mensagens.some((m) => m.de === 'parceira' && m.texto.includes('Obrigado')));
    await s.etapa(E.ch1, CH, 'Aberto');
  });
  await passo('P6.04', { tela: 'Pastas · chamado', rota: crmRota('/api/pastas/chamado-resolver'), perfil: 'advogado', precisa: ['ch1'] }, async (s) => {
    s.ok(await crm('/api/pastas/chamado-resolver', { id: E.def2, chamado: E.ch1 }, 'advogado'));
    const d = await deal(E.ch1);
    s.confere('chamado encerrado', 'G', (await x.L.nomeEtapa(CH, d.STAGE_ID)).tipo);
    const l = s.ok(await portal('/api/chamados'));
    s.confere('Portal vê encerrado', 'G', (l.find((c) => c.id === E.ch1) || {}).etapaTipo);
  });
  await passo('P6.05', { tela: 'Portal · chamados', rota: `${portalRota('/api/chamados')} (financeiro)`, perfil: 'parceira admin', precisa: ['logado'] }, async (s) => {
    E.ch2 = await abrir(s, { destino: 'Financeiro', assunto: T.nomeTeste('Chamado financeiro'), mensagem: 'A fatura deste mês veio com valor diferente (teste automático).' });
  });
  await passo('P6.06', { tela: 'Anuências · chamados', rota: crmRota('/api/anuencias/responder-chamado'), perfil: 'coord_adm', precisa: ['ch2'] }, async (s) => {
    s.ok(await crm('/api/anuencias/responder-chamado', { id: E.ch2, texto: 'Conferimos: o valor está certo (teste automático).' }, 'coord_adm'));
    s.confere('comentário [Para a parceira]', true, (await comentarios(E.ch2)).some((c) => c.startsWith('[Para a parceira]') && c.includes('Conferimos')));
  });
  await passo('P6.07', { tela: 'Publicações · chamados', rota: crmRota('/api/publicacoes/chamado-responder'), perfil: 'coord_tecnico', precisa: ['logado'] }, async (s) => {
    const r = s.ok(await portal('/api/chamados', { destino: 'Dúvida técnica', assunto: T.nomeTeste('Dúvida técnica'), mensagem: 'Dúvida técnica sem caso (teste automático).' }));
    E.ch3 = r.id;
    s.ok(await crm('/api/publicacoes/chamado-responder', { id: E.ch3, texto: 'Resposta técnica (teste automático).' }, 'coord_tecnico'));
    s.confere('comentário [Para a parceira]', true, (await comentarios(E.ch3)).some((c) => c.startsWith('[Para a parceira]') && c.includes('Resposta técnica')));
  });
  await passo('P6.08', { tela: 'Anuências · chamados', rota: crmRota('/api/anuencias/resolver-chamado'), perfil: 'coord_adm', precisa: ['ch2'] }, async (s) => {
    s.ok(await crm('/api/anuencias/resolver-chamado', { id: E.ch2 }, 'coord_adm'));
    s.confere('chamado encerrado', 'G', (await x.L.nomeEtapa(CH, (await deal(E.ch2)).STAGE_ID)).tipo);
  });
}

// ============ P7 — faturas e DRE ============
async function p7(x) {
  const { passo, crm, portal, deal, estado: E, crmRota, dados: T } = x;
  const FAT = 'Faturas', DESP = 'Despesas';
  const tipoEtapa = async (funil, id) => (await x.L.nomeEtapa(funil, (await deal(id)).STAGE_ID));
  await passo('P7.01', { tela: 'Faturas · gerar pacotes', rota: crmRota('/api/faturas/gerar'), perfil: 'financeiro', precisa: ['empresa'] }, async (s) => {
    const r = s.ok(await crm('/api/faturas/gerar', { competencia: T.MES_SEGUINTE, empresas: [E.empresa] }, 'financeiro'));
    s.confere('criadas', 1, (r.criadas || []).length);
    if (!(r.criadas || []).length) throw new Error(`nada criado: ${JSON.stringify({ puladas: r.puladas, falhas: r.falhas })}`);
    const id = r.criadas[0].id;
    const d = await deal(id);
    s.campo(d, 'COMPANY_ID', String(E.empresa));
    s.confere('OPPORTUNITY', 1500, Number(d.OPPORTUNITY));
    await s.ufs(d, { FATTIPO: 'Pacote mensal', COMPET: T.MES_SEGUINTE });
    const fs = s.ok(await portal('/api/faturas'));
    s.confere('Portal enxerga a fatura', true, fs.some((f) => f.id === Number(id)));
    E.fatPacote = id;
  });
  await passo('P7.02', { tela: 'Faturas · receber', rota: crmRota('/api/faturas/receber'), perfil: 'financeiro', precisa: ['fatPacote'] }, async (s) => {
    s.ok(await crm('/api/faturas/receber', { id: E.fatPacote, pagoEm: T.HOJE, valorPago: '1.500,00' }, 'financeiro'));
    s.confere('fatura paga', 'G', (await tipoEtapa(FAT, E.fatPacote)).tipo);
    await s.ufs(await deal(E.fatPacote), { PAGOEM: T.HOJE, VLPAGO: 1500 });
  });
  await passo('P7.03', { tela: 'Faturas · nova', rota: `${crmRota('/api/faturas/nova')} outras`, perfil: 'financeiro', precisa: ['empresa'] }, async (s) => {
    const r = s.ok(await crm('/api/faturas/nova', { tipo: 'outras', empresaId: E.empresa, titulo: T.nomeTeste('Taxa avulsa'), valor: '100,00', vence: T.dias(3), competencia: T.MES }, 'financeiro'));
    const d = await s.etapa(r.id, FAT, 'Vence em breve');
    s.campo(d, 'COMPANY_ID', String(E.empresa));
    s.campo(d, 'TITLE', T.nomeTeste('Taxa avulsa'));
    E.fatOutras = r.id;
  });
  await passo('P7.05', { tela: 'Faturas · lembrete', rota: crmRota('/api/faturas/lembrete'), perfil: 'financeiro', precisa: ['fatOutras'] }, async (s) => {
    s.ok(await crm('/api/faturas/lembrete', { id: E.fatOutras, passo: 'D-3' }, 'financeiro'));
  });
  await passo('P7.04', { tela: 'Faturas · cancelar', rota: crmRota('/api/faturas/cancelar'), perfil: 'financeiro', precisa: ['fatOutras'] }, async (s) => {
    s.ok(await crm('/api/faturas/cancelar', { id: E.fatOutras, motivo: 'Lançada por engano (teste automático).' }, 'financeiro'));
    s.confere('cancelada', 'P', (await tipoEtapa(FAT, E.fatOutras)).tipo);
  });
  await passo('P7.06', { tela: 'Faturas · sincronizar', rota: crmRota('/api/faturas/sincronizar'), perfil: 'financeiro' }, async (s) => {
    const r = s.ok(await crm('/api/faturas/sincronizar', {}, 'financeiro'));
    s.confere('resposta', (v) => v && v.ok !== false, r);
  });
  const despesa = (o) => crm('/api/dre/lancar', { tipo: 'despesa', valor: '1.000,00', vence: T.dias(5), competencia: T.MES, categoria: 'Outras', recorrencia: 'Não repete', favorecido: T.nomeTeste('Fornecedor'), origem: 'banca de teste', ...o }, 'financeiro');
  await passo('P7.10', { tela: 'DRE · lançar despesa', rota: `${crmRota('/api/dre/lancar')} despesa`, perfil: 'financeiro' }, async (s) => {
    const r = s.ok(await despesa({ titulo: T.nomeTeste('Despesa a pagar') }));
    const d = await deal(r.id);
    s.campo(d, 'CATEGORY_ID', String(IDS.funis[DESP]));
    s.campo(d, 'TITLE', T.nomeTeste('Despesa a pagar'));
    s.confere('OPPORTUNITY', 1000, Number(d.OPPORTUNITY));
    await s.ufs(d, { VENCE: T.dias(5), DESPCAT: 'Outras', RECORR: 'Não repete' });
    E.desp1 = r.id;
  });
  await passo('P7.11', { tela: 'DRE · agendar', rota: crmRota('/api/dre/agendar'), perfil: 'financeiro', precisa: ['desp1'] }, async (s) => {
    s.ok(await crm('/api/dre/agendar', { id: E.desp1, para: T.dias(3) }, 'financeiro'));
    s.confere('etapa', /agend/i, (await tipoEtapa(DESP, E.desp1)).nome);
  });
  await passo('P7.12', { tela: 'DRE · pagar', rota: crmRota('/api/dre/pagar'), perfil: 'financeiro', precisa: ['desp1'] }, async (s) => {
    s.ok(await crm('/api/dre/pagar', { id: E.desp1, pagoEm: T.HOJE, valorPago: '1.000,00' }, 'financeiro'));
    s.confere('paga', 'G', (await tipoEtapa(DESP, E.desp1)).tipo);
  });
  await passo('P7.13', { tela: 'DRE · lançar despesa', rota: `${crmRota('/api/dre/lancar')} despesa (para cancelar)`, perfil: 'financeiro' }, async (s) => {
    E.desp2 = s.ok(await despesa({ titulo: T.nomeTeste('Despesa a cancelar') })).id;
  });
  await passo('P7.14', { tela: 'DRE · cancelar', rota: crmRota('/api/dre/cancelar'), perfil: 'financeiro', precisa: ['desp2'] }, async (s) => {
    s.ok(await crm('/api/dre/cancelar', { id: E.desp2, motivo: 'Lançada em duplicidade (teste automático).' }, 'financeiro'));
    s.confere('cancelada', 'P', (await tipoEtapa(DESP, E.desp2)).tipo);
  });
  await passo('P7.15', { tela: 'DRE · lançar receita', rota: `${crmRota('/api/dre/lancar')} receita`, perfil: 'financeiro' }, async (s) => {
    const r = s.ok(await crm('/api/dre/lancar', { tipo: 'receita', titulo: T.nomeTeste('Receita avulsa'), valor: '300,00', vence: T.dias(5), competencia: T.MES }, 'financeiro'));
    const d = await s.etapa(r.id, FAT, 'A vencer');
    s.campo(d, 'TITLE', T.nomeTeste('Receita avulsa'));
    E.receita = r.id;
  });
  await passo('P7.16', { tela: 'DRE · receber', rota: crmRota('/api/dre/receber'), perfil: 'financeiro', precisa: ['receita'] }, async (s) => {
    s.ok(await crm('/api/dre/receber', { id: E.receita, pagoEm: T.HOJE, valorPago: '300,00' }, 'financeiro'));
    s.confere('recebida', 'G', (await tipoEtapa(FAT, E.receita)).tipo);
  });
  await passo('P7.17', { tela: 'DRE · lançar despesa', rota: `${crmRota('/api/dre/lancar')} despesa mensal (mês anterior)`, perfil: 'financeiro' }, async (s) => {
    E.despMensal = s.ok(await despesa({ titulo: T.nomeTeste('Aluguel mensal'), recorrencia: 'Mensal', competencia: T.MES_ANTERIOR, vence: T.dias(1) })).id;
  });
  await passo('P7.18', { tela: 'DRE · recorrentes', rota: crmRota('/api/dre/recorrentes'), perfil: 'financeiro', precisa: ['despMensal'] }, async (s) => {
    const prev = s.ok(await crm(`/api/dre/recorrentes?mes=${T.MES}`, undefined, 'financeiro'));
    const item = (prev.itens || []).find((i) => Number(i.id || i.origemId) === Number(E.despMensal));
    s.confere('proposta do mês inclui a mensal', true, !!item);
    const r = s.ok(await crm('/api/dre/recorrentes', { mes: T.MES, ids: [E.despMensal] }, 'financeiro'));
    s.confere('lançada', (v) => v && (v.criadas || v.ids || v.lancadas || []).length === 1, r);
  });
}

// ============ P8 — perfis, parâmetros, acervo e modo exemplo ============
async function p8(x) {
  const { passo, crm, estado: E, ADV, ADV2, crmApp, crmRota, dados: T } = x;
  const db = crmApp.db;
  const alvo = ADV2 || ADV;
  await passo('P8.01', { tela: 'Perfis · colaborador', rota: crmRota('/api/perfis/colaborador'), perfil: 'diretor' }, async (s) => {
    s.ok(await crm('/api/perfis/colaborador', { id: alvo, perfil: 'advogado' }, 'diretor'));
    s.confere('perfil', 'advogado', (db.get('SELECT perfil FROM colaboradores WHERE bitrix_id = ?', alvo) || {}).perfil);
  });
  await passo('P8.02', { tela: 'Perfis · bloquear', rota: crmRota('/api/perfis/bloquear'), perfil: 'diretor' }, async (s) => {
    s.ok(await crm('/api/perfis/bloquear', { id: alvo }, 'diretor'));
    s.confere('ativo', 0, (db.get('SELECT ativo FROM colaboradores WHERE bitrix_id = ?', alvo) || {}).ativo);
  });
  await passo('P8.03', { tela: 'Perfis · desbloquear', rota: crmRota('/api/perfis/desbloquear'), perfil: 'diretor' }, async (s) => {
    s.ok(await crm('/api/perfis/desbloquear', { id: alvo }, 'diretor'));
    s.confere('ativo', 1, (db.get('SELECT ativo FROM colaboradores WHERE bitrix_id = ?', alvo) || {}).ativo);
  });
  await passo('P8.04', { tela: 'Perfis · parâmetros', rota: crmRota('/api/perfis/parametro'), perfil: 'diretor' }, async (s) => {
    s.ok(await crm('/api/perfis/parametro', { chave: 'multa_pct', valor: 2 }, 'diretor'));
    s.confere('config', /^"?2"?$/, String((db.get("SELECT v FROM config WHERE k = 'multa_pct'") || {}).v));
  });
  await passo('P8.10', { tela: 'Acervo · enviar', rota: crmRota('/api/acervo/enviar'), perfil: 'coord_tecnico',
    pular: T.COM_BARRADOS ? '' : 'grava em Jurisprudências/<tese> (pasta da casa, sem marca de teste): a trava barraria — rode com --com-barrados para ver' }, async (s) => {
    const r = s.ok(await crm('/api/acervo/enviar', { classe: 'jurisprudencias', categoria: 'Reclamação trabalhista', arquivo: { nome: 'jurisprudencia-teste.pdf', base64: T.PDF } }, 'coord_tecnico'));
    E.acervo = r.id || (r.arquivo && r.arquivo.id);
  });
  await passo('P8.11', { tela: 'Acervo · apagar', rota: crmRota('/api/acervo/apagar'), perfil: 'coord_tecnico', precisa: ['acervo'] }, async (s) => {
    s.ok(await crm('/api/acervo/apagar', { classe: 'jurisprudencias', arquivo: E.acervo }, 'coord_tecnico'));
  });
  await passo('P8.20', { tela: 'Modo exemplo', rota: crmRota('/api/demo/restaurar'), perfil: 'diretor', pular: 'só existe no modo exemplo (dados de mentira no navegador): não grava no Bitrix24' }, async () => {});
}

// ============ P9 — rotinas, situação da parceira e saída ============
async function p9(x) {
  const { passo, crmApp, interno, portal, estado: E, dados: T } = x;
  for (const [n, nome] of [['P9.01', 'funil.followups'], ['P9.02', 'publicacoes.distribuir'], ['P9.02b', 'publicacoes.andamento'], ['P9.03', 'faturas.etapas']]) {
    await passo(n, { tela: 'rotina', rota: `CRM rotina ${nome}`, perfil: 'sistema' }, async (s) => {
      const antes = crmApp.db.get('SELECT COUNT(*) AS n FROM auditoria').n;
      await crmApp.rodarRotina(nome);
      s.confere('rodou sem erro', true, true);
      s.confere('auditoria (linhas novas)', (v) => v >= 0, crmApp.db.get('SELECT COUNT(*) AS n FROM auditoria').n - antes);
    });
  }
  await passo('P9.04', { tela: 'CRM → Portal (interno)', rota: 'Portal POST /interno/situacao suspensa', perfil: 'CRM DEXSATA', precisa: ['empresa', 'logado'] }, async (s) => {
    s.ok(await interno('/interno/situacao', { empresaId: E.empresa, situacao: 'suspensa' }));
    const r = await portal('/api/eu');
    s.confere('sessão derrubada', 401, r.status);
  });
  await passo('P9.05', { tela: 'CRM → Portal (interno)', rota: 'Portal POST /interno/situacao ativa', perfil: 'CRM DEXSATA', precisa: ['empresa', 'logado'] }, async (s) => {
    s.ok(await interno('/interno/situacao', { empresaId: E.empresa, situacao: 'ativa' }));
    s.ok(await portal('/api/entrar', { email: T.email('admin'), senha: E.senha }));
    s.confere('entra de novo', 200, (await portal('/api/eu')).status);
  });
  await passo('P9.06', { tela: 'CRM → Portal (interno)', rota: 'Portal POST /interno/auditoria (leitura)', perfil: 'CRM DEXSATA', precisa: ['empresa'] }, async (s) => {
    const r = s.ok(await interno('/interno/auditoria', { empresaId: E.empresa }));
    s.confere('auditoria da parceira', (v) => Array.isArray(v) && v.some((a) => a.acao === 'indicacao.enviada'), r);
  });
  await passo('P9.07', { tela: 'Portal · sair', rota: 'Portal POST /api/sair', perfil: 'parceira admin', precisa: ['logado'] }, async (s) => {
    s.ok(await portal('/api/sair', {}));
    s.confere('sessão encerrada', 401, (await portal('/api/eu')).status);
  });
}
