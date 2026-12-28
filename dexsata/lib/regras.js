'use strict';
// Regras puras do CRM DEXSATA: datas úteis, perfis e permissões, teses, checklists e rótulos.

const erro = (status, msg) => { const e = new Error(msg); e.status = status; return e; };

// ---------- datas (fuso de Brasília) ----------
const agora = () => new Date().toISOString();
const hojeBR = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
const ehData = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T12:00:00Z'));
const somaDias = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const FIXOS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'];
// Páscoa (algoritmo de Meeus) → Carnaval (seg/ter), Sexta-feira Santa e Corpus Christi.
function moveis(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  const pascoa = `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  return [-48, -47, -2, 60].map(n => somaDias(pascoa, n));
}
const cacheFer = new Map();
function feriado(iso, extras = []) {
  const ano = +iso.slice(0, 4);
  if (!cacheFer.has(ano)) cacheFer.set(ano, new Set([...FIXOS.map(f => `${ano}-${f}`), ...moveis(ano)]));
  return cacheFer.get(ano).has(iso) || extras.includes(iso);
}
const diaUtil = (iso, extras) => { const w = new Date(iso + 'T12:00:00Z').getUTCDay(); return w !== 0 && w !== 6 && !feriado(iso, extras); };
// Soma n dias úteis (o dia inicial não conta, como nos prazos processuais).
function somaUteis(iso, n, extras) {
  let d = iso, r = n;
  while (r > 0) { d = somaDias(d, 1); if (diaUtil(d, extras)) r--; }
  return d;
}
// Dias úteis de a até b (negativo quando b já passou).
function uteisEntre(a, b, extras) {
  if (a === b) return 0;
  const s = a < b ? 1 : -1; let d = a, n = 0;
  while (d !== b) { d = somaDias(d, s); if (diaUtil(d, extras)) n += s; if (Math.abs(n) > 5000) break; }
  return n;
}
// Recesso forense: de 20/12 a 20/01, os dois dias inclusive, o prazo processual não corre (CPC, art. 220; CLT, art. 775-A).
// Só a data fatal do processo usa isto. A data interna, a agenda e os limites do escritório seguem em dias úteis comuns.
// Intimação dentro do recesso: o primeiro dia contado é o primeiro útil depois de 20/01 (a leitura mais curta, a favor da segurança).
const recesso = (iso) => { const d = iso.slice(5); return d >= '12-20' || d <= '01-20'; };
const diaProcessual = (iso) => diaUtil(iso) && !recesso(iso);
function somaProcessuais(iso, n) {
  let d = iso, r = n;
  while (r > 0) { d = somaDias(d, 1); if (diaProcessual(d)) r--; }
  return d;
}
// Dias processuais depois de a até b (0 quando b não passa de a).
function processuaisEntre(a, b) {
  let n = 0;
  for (let d = a; d < b;) { d = somaDias(d, 1); if (diaProcessual(d)) n++; }
  return n;
}
const horasDesde = iso => (iso ? (Date.now() - Date.parse(iso)) / 36e5 : 0);

// ---------- perfis e permissões (mapa da página 25 do layout) ----------
const PERFIS = {
  diretor: 'Diretoria', coord_tecnico: 'Coordenador técnico', coord_adm: 'Coordenação administrativa',
  financeiro: 'Financeiro', advogado: 'Advogado(a)', comercial: 'Comercial pós-venda', parceira: 'Empresa parceira',
};
const INTERNOS = ['diretor', 'coord_tecnico', 'coord_adm', 'financeiro', 'advogado', 'comercial'];
const MODULOS = {
  indicacoes: 'Indicações e distribuição', leads: 'Leads e funil trabalhista', prazos: 'Prazos e processos',
  acervo: 'Jurisprudências e modelos', faturas: 'Faturas e cobrança', acordos: 'Acordos e repasses',
  dre: 'Receitas, despesas e DRE', desempenho: 'Desempenho e tempo', usuarios: 'Usuários, termos e auditoria',
};
//            diretor  coord_tec coord_adm financeiro advogado  comercial parceira
const MAPA = {
  indicacoes: ['total', 'total', 'ver', '', 'proprios', '', 'proprios'],
  leads: ['total', 'total', 'ver', '', 'proprios', 'total', ''],
  prazos: ['total', 'total', 'ver', '', 'proprios', 'ver', 'proprios'],
  acervo: ['total', 'editar', '', '', 'ver', '', ''],
  faturas: ['total', '', 'ver', 'total', '', '', 'proprios'],
  acordos: ['total', 'ver', 'ver', 'total', 'proprios', 'proprios', ''],
  dre: ['total', '', '', 'total', '', '', ''],
  desempenho: ['total', 'total', 'ver', '', '', 'proprios', ''],
  usuarios: ['total', '', '', '', '', '', ''],
};
const ORDEM = Object.keys(PERFIS);
const nivel = (perfil, modulo) => (MAPA[modulo] || [])[ORDEM.indexOf(perfil)] || '';
const pode = (perfil, modulo, acao = 'ver') => {
  const n = nivel(perfil, modulo);
  if (!n) return false;
  if (acao === 'ver') return true;
  if (acao === 'editar') return n === 'total' || n === 'editar' || n === 'proprios';
  return n === 'total';                                   // criar/excluir
};
const exige = (u, modulo, acao) => { if (!pode(u.perfil, modulo, acao)) throw erro(403, 'Seu perfil não tem acesso a esta função.'); };

// ---------- teses ----------
const TESES = {
  revisao_veiculo: { nome: 'Revisão de veículos', curto: 'Revisão veicular', orcamento: false, anuencia: true },
  revisao_emprestimo: { nome: 'Revisão de empréstimos', curto: 'Revisão de empréstimo', orcamento: false, anuencia: true },
  revisao_imovel: { nome: 'Revisão de imóveis', curto: 'Revisão imobiliária', orcamento: true, anuencia: true },
  agronegocio: { nome: 'Agronegócio', curto: 'Agronegócio', orcamento: true, anuencia: true },
  exibicao: { nome: 'Exibição de documentos', curto: 'Exibição de documentos', orcamento: true, anuencia: true },
  busca_apreensao: { nome: 'Defesa em busca e apreensão', curto: 'Defesa busca e apreensão', orcamento: false, anuencia: true },
  defesa_empresa: { nome: 'Defesa de processo contra a empresa', curto: 'Defesa da empresa', orcamento: true, anuencia: false },
  trabalhista: { nome: 'Reclamação trabalhista', curto: 'Trabalhista', orcamento: false, anuencia: false },
  outra: { nome: 'Outra', curto: 'Outra', orcamento: true, anuencia: true },
};
const TESES_INDICACAO = ['revisao_emprestimo', 'agronegocio', 'revisao_veiculo', 'revisao_imovel', 'exibicao', 'busca_apreensao'];

// ---------- checklists de documentos ----------
const DOCS_REVISIONAL = [
  ['procuracao', 'Procuração específica com poderes ad judicia, assinada e autenticada'],
  ['rg_cpf', 'Documento oficial com foto e CPF legível (RG/CNH)', { pessoal: true }],
  ['residencia', 'Comprovante de residência (últimos 90 dias)', { pessoal: true, validade: 90 }],
  ['ctps', 'CTPS — física ou digital', { pessoal: true }],
  ['extratos', 'Extratos bancários consolidados dos últimos 3 meses'],
  ['irpf', 'Declaração de IRPF do último exercício com recibo (ou declaração de isenção de IR)', { modelo: true }],
  ['hipossuficiencia', 'Declaração de hipossuficiência financeira', { modelo: true }],
  ['veiculo', 'Documento do veículo (CRLV/CRV), quando houver garantia veicular'],
  ['quitacao', 'Comprovante de quitação da última parcela'],
  ['contrato', 'Cópia integral e legível do contrato de financiamento/empréstimo'],
  ['consumidor_gov', 'Protocolo de reclamação no Consumidor.gov.br'],
  ['termo_contratacao', 'Termo de ciência, opção e contratação de serviços jurídicos', { modelo: true }],
  ['registrato', 'Relatório do Registrato (Banco Central)'],
  ['notificacao', 'Notificação extrajudicial enviada à instituição financeira'],
  ['ar', 'Comprovante de AR (AR Online ou rastreio)'],
  ['dados_bancarios', 'Dados bancários do titular para restituição'],
  ['ficha_comercial', 'Ficha de análise comercial'],
  ['laudo', 'Laudo técnico/parecer contábil preliminar de viabilidade'],
  ['seguro_req', 'Protocolos de requerimento de apólice e cancelamento de seguro'],
  ['seguro_resp', 'Respostas, recebimentos ou recusas dos pedidos de seguro'],
  ['consentimento', 'Termos de consentimento e ciência informada do cliente', { modelo: true }],
];
const DOCS_DEFESA = [
  ['inicial_autor', 'Petição inicial do autor'],
  ['citacao_ar', 'Carta de citação e AR (comprovante de recebimento)'],
  ['contrato_social', 'Contrato social e cartão CNPJ'],
  ['procuracao', 'Procuração da empresa'],
  ['defesa_docs', 'Documentos de defesa (contrato com o autor, conversas, comprovantes)', { multiplo: true }],
];
const DOCS_TRABALHISTA = [
  ['rg_cpf', 'Documento com foto', { pessoal: true }],
  ['residencia', 'Comprovante de residência', { pessoal: true, validade: 90 }],
  ['ctps', 'CTPS (física ou digital)', { pessoal: true }],
  ['rescisao', 'Termo de rescisão'],
  ['fgts', 'Extrato do FGTS'],
  ['holerites', 'Holerites', { multiplo: true }],
  ['provas', 'Provas (conversas, fotos, testemunhas)', { multiplo: true }],
  ['contrato_honorarios', 'Contrato de honorários'],
  ['ata_reuniao', 'Ata da reunião'],
];
function checklist(tese) {
  const base = tese === 'defesa_empresa' ? DOCS_DEFESA : tese === 'trabalhista' ? DOCS_TRABALHISTA : DOCS_REVISIONAL;
  return base.map(([item, nome, o], i) => ({ n: i + 1, item, nome, ...(o || {}) }));
}

// Termos de conformidade aceitos a cada indicação (página 3).
const ACEITES = [
  ['ciencia_cliente', 'O cliente sabe desta indicação e autorizou o contato do escritório.'],
  ['sem_promessa', 'Estou ciente de que é proibido prometer resultados ao cliente.'],
  ['sem_vantagem', 'Estou ciente de que é proibido obter lucro ou vantagem sobre os honorários ou o trabalho advocatício.'],
  ['sem_valores', 'Não recebo valores do cliente em nome do escritório.'],
];

// ---------- situação das indicações ----------
const STATUS = {
  rascunho: ['Rascunho', 'cinza'], aguardando_anuencia: ['Aguardando anuência do cliente', 'laranja'],
  recusada_cliente: ['Cliente respondeu NÃO', 'vermelho'], aguardando_precificacao: ['Aguardando precificação', 'azul'],
  orcamento_enviado: ['Orçamento para aprovar', 'laranja'], orcamento_recusado: ['Orçamento recusado', 'cinza'],
  aguardando_documentos: ['Aprovado: enviar documentos', 'laranja'], aguardando_distribuicao: ['Aguardando distribuição', 'azul'],
  com_advogado: ['Com o advogado · conferência', 'azul'], devolvida: ['Devolvida · complementar documentos', 'laranja'],
  em_elaboracao: ['Aprovada · em elaboração', 'verde'], protocolada: ['Protocolada', 'verde'],
  reprovada: ['Reprovada', 'vermelho'], cancelada: ['Cancelada', 'cinza'], encerrado: ['Encerrado', 'cinza'],
  lead_novo: ['Novo lead', 'azul'], lead_qualificacao: ['Em qualificação', 'azul'], lead_contrato: ['Contrato enviado', 'laranja'],
  lead_assinado: ['Assinado · reunião', 'verde'], lead_documentos: ['Documentos pendentes', 'laranja'], desqualificado: ['Desqualificado', 'cinza'],
};
const FUNIL = ['lead_novo', 'lead_qualificacao', 'lead_contrato', 'lead_assinado', 'lead_documentos', 'com_advogado'];
const EM_ANDAMENTO = ['aguardando_anuencia', 'aguardando_precificacao', 'orcamento_enviado', 'aguardando_documentos', 'aguardando_distribuicao', 'com_advogado', 'devolvida', 'em_elaboracao'];
const FASES = {
  distribuido: 'Distribuído · aguardando citação', citacao: 'Citação', contestacao: 'Contestação e réplica', instrucao: 'Instrução e provas',
  procedente: 'Julgado · procedente', improcedente: 'Julgado · improcedente', recurso: 'Em recurso', acordo: 'Acordo homologado', arquivado: 'Arquivado',
};
const FASES_TRAB = {
  pendente: 'Pendente de distribuição', distribuido: 'Distribuído', audiencia: 'Audiência inicial', acordo: 'Acordo', instrucao: 'Instrução',
  sentenciado: 'Sentenciado', recurso: 'Recurso', execucao: 'Execução', arquivado: 'Arquivado',
};
// Tempo-padrão por complexidade da peça (página 14), em minutos.
const NIVEIS = { N1: { nome: 'N1 · REsp/RE', min: 120 }, N2: { nome: 'N2 · inicial, réplica', min: 90 }, N3: { nome: 'N3 · emenda, provas, manifestações', min: 60 } };
const TIPOS_PRAZO = {
  'Petição inicial': 'N2', 'Réplica': 'N2', 'Emenda à inicial': 'N3', 'Provas': 'N3', 'Apelação': 'N2', 'Contrarrazões': 'N2', 'Contestação': 'N2',
  'Recurso especial': 'N1', 'Recurso extraordinário': 'N1', 'Embargos de declaração': 'N3', 'Manifestação': 'N3', 'Audiência': 'N3', 'Dar andamento': 'N3', 'Outro': 'N3',
};

const soDigitos = s => String(s || '').replace(/\D/g, '');
function docValido(doc) {
  const d = soDigitos(doc);
  if (d.length === 11) {
    if (/^(\d)\1{10}$/.test(d)) return false;
    for (const t of [9, 10]) { let s = 0; for (let i = 0; i < t; i++) s += +d[i] * (t + 1 - i); if (((s * 10) % 11) % 10 !== +d[t]) return false; }
    return true;
  }
  if (d.length === 14) {
    if (/^(\d)\1{13}$/.test(d)) return false;
    const dv = n => { let s = 0, p = n - 7; for (let i = 0; i < n; i++) { s += +d[i] * p--; if (p < 2) p = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
    return dv(12) === +d[12] && dv(13) === +d[13];
  }
  return false;
}
const mascara = doc => { const d = soDigitos(doc); return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : doc; };
const fmtDoc = doc => { const d = soDigitos(doc); return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : mascara(d); };
const txt = (v, max = 500) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
const num = v => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN; };

module.exports = {
  erro, agora, hojeBR, ehData, somaDias, somaUteis, uteisEntre, diaUtil, recesso, somaProcessuais, processuaisEntre, horasDesde,
  PERFIS, INTERNOS, MODULOS, MAPA, ORDEM, nivel, pode, exige,
  TESES, TESES_INDICACAO, checklist, ACEITES, STATUS, FUNIL, EM_ANDAMENTO, FASES, FASES_TRAB, NIVEIS, TIPOS_PRAZO,
  soDigitos, docValido, mascara, fmtDoc, txt, num,
};
