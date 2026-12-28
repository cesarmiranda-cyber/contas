'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const B = require('./bk');
const C = require('./finCad');
const IA = require('./conferenciaIa'), IAS = require('./iaSuplementos'), IAP = require('./iaProcesso'), IAD = require('./iaDocs'), { validaImagens } = require('./iaVibe');
const CALC = require('./rotulagemCalc');
const POR = require('./porcoes');
const SUP = require('./suplementosCalc');
const LOGO = require('./logoDocs'), LAUDO = require('./laudoPdf'), SDOC = require('./suplDocs'), N28 = require('./normaIN28'), CONS = require('./constituintes'), TAB = require('./tabelaReceita'), FTX = require('./formulaTexto'), IAF = require('./iaFichas'), IAM = require('./iaMultas'), IAR = require('./iaRotulagem'), IAT = require('./iaSolic'), FPR = require('./fichaPreparo');
const FT = require('./fichaTecnica');
const R = require('./rules');
const { norm, somaDias } = require('./feriados');

// Processos por funil do Bitrix24 (multas, rotulagem, manuais, solicitações, suplementos): quadro de etapas, prazo,
// checklist, dupla checagem com histórico de aprovações e entrada de solicitações por e-mail.
// Processos geridos no app ("local"): etapas, checklist, regras e dados ficam aqui; o Bitrix24 recebe só um resumo
// (um negócio por serviço no funil único "Serviços técnicos": Em andamento, Aguardando cliente, Concluído, Cancelado).
const et = l => l.map(([id, nome, resumo, x = {}]) => ({ id, nome, semantica: x.s || '', resumo, ...x }));
const FUNIS = {
  multas: { nome: 'Fiscalizações e defesas de multa', local: true, resumo: 'Multas', prazo: 'Prazo da defesa', avisos: [15, 7, 3, 0],
    etapas: et([['m1', 'Aviso recebido', 'andamento'], ['m3', 'Auto/notificação registrado', 'andamento'], ['m2', 'Atendimento técnico', 'andamento'], ['m4', 'Plano de ação', 'andamento'], ['m8', 'Elaboração da defesa', 'andamento'], ['m5', 'Em cumprimento de prazo', 'aguardando'], ['m6', 'Resolvido', 'concluido', { s: 'S' }], ['m7', 'Defesa negada, multa mantida', 'cancelado', { s: 'F' }]]),
    campos: [{ k: 'orgao', rotulo: 'Órgão autuante (vigilância sanitária)' }, { k: 'numeroAuto', rotulo: 'Nº do auto ou da notificação' }, { k: 'dataCiencia', rotulo: 'Data de ciência', tipo: 'date' }, { k: 'prazoDias', rotulo: 'Prazo legal da defesa (dias corridos)', tipo: 'number' }, { k: 'procedimento', rotulo: 'Ficha de procedimento / orientação usada' }, { k: 'defesa', rotulo: 'Vai apresentar defesa?', opcoes: ['Sim', IAM.SEM_DEFESA] }, { k: 'dataProtocolo', rotulo: 'Data do protocolo da defesa', tipo: 'date' }],
    documentos: ['Auto de infração / notificação', 'Defesa protocolada (comprovante)', 'Resposta do órgão'],
    checklist: ['Auto de infração ou notificação recebido e registrado', 'Prazo da defesa conferido e anotado', 'Defesa elaborada', 'Defesa protocolada (comprovante guardado)', 'Resposta do órgão acompanhada'] },
  rotulagem: { nome: 'Rotulagem nutricional', local: true, resumo: 'Rotulagem', prazo: 'Prazo de entrega', avisos: [7, 3, 0], dupla: 'Aprovação final',
    // passo a passo da Nutri Mix: pagamento → conferência → análise da legislação → relatório → envio → conferência das correções (repetida) → aprovação final → arquivamento
    etapas: et([['r1', 'Pagamento e questionário', 'aguardando'], ['r2', 'Conferência das informações', 'andamento'], ['r3', 'Análise da legislação', 'andamento'], ['r4', 'Relatório de adequação', 'andamento', { exigeCampos: ['enquadramento'] }], ['r5', 'Enviado ao cliente (correções)', 'aguardando'], ['r6', 'Conferência das correções', 'andamento'],
      ['r7', 'Aprovação final', 'andamento', { entrega: true, exigeConferencia: true, exigeCampos: ['versaoAprovada'] }], ['r8', 'Concluído e arquivado', 'concluido', { s: 'S', exigeDocs: ['Arte final aprovada', 'E-mail de aprovação final'] }], ['r9', 'Cancelado', 'cancelado', { s: 'F' }]]),
    campos: [{ k: 'enquadramento', rotulo: 'Enquadramento regulatório', opcoes: ['Norma específica do produto (RTIQ/MAPA/Anvisa)', 'Legislação geral: RDC 429/2020, IN 75/2020 e RDC 727/2022'] }, { k: 'norma', rotulo: 'Norma específica aplicada (se houver)' }, { k: 'metodoNutricional', rotulo: 'Como os valores nutricionais foram determinados (RDC 429, art. 32)', opcoes: ['Análise laboratorial com método validado', 'Cálculo a partir dos dados dos fornecedores dos ingredientes', 'Cálculo a partir de tabela de composição de alimentos'] }, { k: 'modeloTabela', rotulo: 'Modelo da tabela nutricional (Anexo IX da IN 75)', opcoes: ['Vertical', 'Horizontal', 'Linear (sem espaço, art. 17)', 'Agregado (embalagem múltipla ou mais de um grupo populacional)'] }, { k: 'frontal', rotulo: 'Rotulagem nutricional frontal (art. 18)', opcoes: ['Obrigatória (declarar a lupa)', 'Não se aplica (abaixo dos limites)', 'Vedada (alimento do Anexo XVI)', 'Opcional (painel principal menor que 35 cm²)'] }, { k: 'versaoAprovada', rotulo: 'Versão da arte aprovada (nome e data do arquivo)' }],
    documentos: ['Questionário preenchido', 'Memória de cálculo da tabela nutricional', 'Relatório de adequação', 'Artes recebidas e corrigidas', 'E-mails de correção', 'Arte final aprovada', 'E-mail de aprovação final'],
    checklist: ['Pagamento de 50% confirmado (clientes pontuais) e questionário enviado', 'Questionário respondido por completo e documentos recebidos', 'Enquadramento definido: norma específica (RTIQ) ou RDC 429, IN 75 e RDC 727', 'Tabela nutricional conferida: método de determinação dos valores, porção, medida caseira, arredondamento, %VD e tolerância de 20%', 'Rotulagem frontal avaliada (obrigatória, não se aplica, vedada ou opcional)', 'Relatório de adequação preenchido no modelo Nutri Mix: o que está errado, o que corrigir e a norma de cada correção', 'Relatório enviado por e-mail, pedindo ao designer todas as correções', 'Nova arte recebida e comparada com o relatório', 'Aprovação final enviada por e-mail, com a versão aprovada identificada', 'Documentos arquivados na pasta do cliente'] },
  fichas: { nome: 'Fichas técnicas (comercial e de preparo)', local: true, resumo: 'Fichas', prazo: 'Prazo de entrega', avisos: [7, 3, 0],
    etapas: et([['f1', 'Pagamento e questionário', 'aguardando'], ['f2', 'Conferência dos dados', 'andamento'], ['f3', 'Elaboração da ficha', 'andamento'], ['f4', 'Revisão interna', 'andamento'], ['f5', 'Validação do cliente', 'aguardando', { entrega: true }], ['f6', 'Concluído e arquivado', 'concluido', { s: 'S' }], ['f7', 'Cancelado', 'cancelado', { s: 'F' }]]),
    campos: [{ k: 'tipoFicha', rotulo: 'Tipo de ficha', opcoes: ['Ficha técnica comercial', 'Ficha técnica de preparo'] }],
    documentos: ['Questionário preenchido', 'Laudos microbiológicos', 'Ficha técnica elaborada', 'Aprovação do cliente (e-mail)'],
    checklist: ['Pagamento de 50% confirmado e questionário enviado', 'Questionário respondido (inclui altura de palete e demais dados logísticos) e laudos microbiológicos recebidos', 'Matérias-primas e dados do produto conferidos', 'Ficha técnica elaborada', 'Revisão interna concluída', 'Ficha enviada ao cliente e validada por e-mail', 'Documentos arquivados na pasta do cliente'] },
  tabelas: { nome: 'Tabela nutricional (avulsa)', local: true, resumo: 'Tabela nutricional', prazo: 'Prazo de entrega', avisos: [7, 3, 0], dupla: 'Entrega ao cliente',
    etapas: et([['t1', 'Pagamento e questionário', 'aguardando'], ['t2', 'Conferência das informações', 'andamento'], ['t3', 'Cálculo da tabela', 'andamento', { exigeCampos: ['metodoNutricional'] }], ['t4', 'Entrega ao cliente', 'aguardando', { entrega: true }], ['t5', 'Concluído e arquivado', 'concluido', { s: 'S', exigeDocs: ['Tabela nutricional entregue'] }], ['t6', 'Cancelado', 'cancelado', { s: 'F' }]]),
    campos: [{ k: 'metodoNutricional', rotulo: 'Como os valores nutricionais foram determinados (RDC 429, art. 32)', opcoes: ['Análise laboratorial com método validado', 'Cálculo a partir dos dados dos fornecedores dos ingredientes', 'Cálculo a partir de tabela de composição de alimentos'] }, { k: 'modeloTabela', rotulo: 'Modelo da tabela nutricional (Anexo IX da IN 75)', opcoes: ['Vertical', 'Horizontal', 'Linear (sem espaço, art. 17)', 'Agregado (embalagem múltipla ou mais de um grupo populacional)'] }],
    documentos: ['Questionário preenchido', 'Memória de cálculo da tabela nutricional', 'Tabela nutricional entregue'],
    checklist: ['Pagamento de 50% confirmado e questionário enviado', 'Questionário respondido e fichas das matérias-primas recebidas', 'Método de determinação definido e valores calculados na calculadora', 'Dupla checagem dos valores concluída', 'Tabela entregue com a memória de cálculo', 'Documentos arquivados na pasta do cliente'] },
  manuais: { nome: 'Manuais de boas práticas e documentação', cat: 4, prazo: 'Prazo de entrega', avisos: [7, 3, 0], checklist: ['Segmento e legislação aplicável definidos', 'Modelo base escolhido', 'Documento elaborado', 'Revisão técnica', 'Entregue ao cliente'] },
  solicitacoes: { nome: 'Solicitações (e-mail e formulários)', cat: 17, prazo: 'Prazo', avisos: [3, 0], checklist: ['Unidade (BKN) identificada', 'Pedido entendido e classificado', 'Dados e documentos completos'] },
  suplementos: { nome: 'Suplementos (notificação na Anvisa)', dupla: 'Notificação na Anvisa (Solicita)', local: true, resumo: 'Suplementos', prazo: 'Prazo', avisos: [7, 3, 0], modelo: true,
    etapas: et([['s1', 'Solicitação dos documentos', 'aguardando'], ['s4', 'Memorial de cálculo', 'andamento'], ['s2', 'Adequação da ordem de produção', 'andamento'], ['s3', 'Teste de cápsula e estudo de estabilidade', 'aguardando'], ['s5', 'Estabilidade, conferência e aprovação', 'andamento'], ['s6', 'Notificação na Anvisa (Solicita)', 'andamento', { exigeCampos: ['estabilidade'], exigeAprov: 2, exigeAtual: true, exigeEstab: true }],
      ['s7', 'Finalização (comprovante e arquivo)', 'concluido', { s: 'S', entrega: true, exigeAprov: 2, exigeAtual: true, exigeEstab: true, exigeCampos: ['protocoloSolicita'], exigeDocs: ['Comprovante do protocolo'] }], ['s8', 'Cancelado', 'cancelado', { s: 'F' }]]),
    campos: [{ k: 'estabilidade', rotulo: 'Documentação de estabilidade', opcoes: ['Relatório de estabilidade do cliente', 'Protocolo de estabilidade + dossiê técnico (aguardando laboratório)'] }, { k: 'previsaoLab', rotulo: 'Previsão do resultado do laboratório', tipo: 'date' }, { k: 'protocoloSolicita', rotulo: 'Nº do protocolo no Solicita (Anvisa)' }],
    documentos: ['Ordem de produção', 'Memorial de cálculo', 'Rótulo', 'Protocolo de estabilidade', 'Relatório / dossiê', 'Comprovante do protocolo', 'Resultado do estudo de estabilidade'],
    checklist: ['Formulação e fichas técnicas das matérias-primas recebidas', 'Memorial de cálculo elaborado (formulação final e estabilidade)', 'Ordem de produção analisada e adequada (modelo Nutri Mix, legislação Anvisa)', 'Teste de cápsula feito pelo cliente', 'Amostras enviadas ao laboratório (estudo de estabilidade)', 'Estabilidade: relatório do cliente OU protocolo + dossiê técnico', 'Documentação e requisitos regulatórios conferidos', 'Notificação preenchida e protocolada no Solicita', 'Comprovante enviado ao cliente', 'Documentos do processo arquivados'] },
};
// estabilidade: o que cada caminho exige. Com protocolo + dossiê, a notificação segue, mas o resultado do laboratório continua sendo cobrado
const comLab = it => /^Protocolo/.test((it.campos || {}).estabilidade || ''), temLink = (it, nome) => (it.links || []).some(l => norm(l.nome) === norm(nome));
function faltaEstab(it) {
  const c = it.campos || {}; if (!c.estabilidade) return ['escolher a documentação de estabilidade'];
  return [comLab(it) && !temLink(it, 'Protocolo de estabilidade') && 'anexar “Protocolo de estabilidade”', !temLink(it, 'Relatório / dossiê') && 'anexar “Relatório / dossiê”', comLab(it) && !c.previsaoLab && !temLink(it, 'Resultado do estudo de estabilidade') && 'informar a previsão do resultado do laboratório'].filter(Boolean);
}
const labPendente = it => comLab(it) && !!it.campos.previsaoLab && !temLink(it, 'Resultado do estudo de estabilidade');
const COM_IA = new Set(['rotulagem', 'suplementos']);
// suplemento: sai o que é de alimento comum (rendimento da receita, peso da unidade) e entra o que a notificação precisa
const CAMPOS_SUPL = [...IA.CAMPOS.filter(c => !['rendimento final da receita', 'peso da unidade'].includes(c)), 'forma de apresentação (cápsula, comprimido, pó, líquido)', 'público a que se destina', 'consumo recomendado (unidades por dose e doses por dia)', 'alegações desejadas no rótulo', 'estudo de estabilidade (já existe? qual o prazo de validade?)'];
const camposDe = (k, dados = {}) => (k === 'suplementos' ? [...CAMPOS_SUPL, ...IA.CAMPOS.filter(c => !CAMPOS_SUPL.includes(c) && String(dados[c] || '').trim())] : IA.CAMPOS);
const COM_CALC = new Set(['rotulagem', 'tabelas']);   // calculadora da tabela nutricional (RDC 429 + IN 75)   // conferência assistida por IA (a IA do cliente)
const COBRA = new Set(['rotulagem', 'manuais', 'suplementos', 'fichas', 'tabelas']);   // serviços pontuais: 50% antes de começar, 50% antes de entregar
const bad = (m, s = 400) => Object.assign(new Error(m), { status: s });
const txt = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const urlOk = u => { try { const x = new URL(String(u)); return ['http:', 'https:'].includes(x.protocol) ? x.href : ''; } catch { return ''; } };

function createDemandasApi({ bitrix, bx, funil, bk, fin, store, dir, cnpjApi, ia }) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'demandas.json');
  let d = { itens: {}, locais: {}, seq: {}, fechados: {}, importados: {}, modelos: [], artigos: [], limites: {}, config: { suplementosCat: '', empresaFaturaId: '', servicosCat: '12', paradoDias: 7, gestorIds: [], equipe: {}, questionarios: {}, fechamentoAuto: false, importarFormularios: true, automacoes: {} }, entradaHash: '', formHash: '', vistos: [], avisos: {} };
  try { d = { ...d, ...JSON.parse(fs.readFileSync(file, 'utf8')), config: { suplementosCat: '', empresaFaturaId: '', servicosCat: '12', paradoDias: 7, gestorIds: [], equipe: {}, questionarios: {}, fechamentoAuto: false, importarFormularios: true, automacoes: {}, ...(JSON.parse(fs.readFileSync(file, 'utf8')).config || {}) } }; } catch { /* primeiro uso */ }
  const save = () => { const t = file + '.tmp'; fs.writeFileSync(t, JSON.stringify(d), { mode: 0o600 }); fs.renameSync(t, file); };
  const hoje = () => R.todayBR();
  const need = (c, m, s = 400) => { if (!c) throw bad(m, s); };
  const cfg = k => { const f = FUNIS[k]; need(f, 'Processo não encontrado.', 404); return { ...f, cat: f.local ? (Number(d.config.servicosCat) || null) : f.cat }; };
  const loc = (k, id) => { const x = d.locais[String(id)]; need(x && x.processo === k, 'Negócio não encontrado neste processo.', 404); return x; };
  const rotuloCampo = (f, c) => ((f.campos || []).find(x => x.k === c) || {}).rotulo || c;
  const catOk = f => { need(f.cat, 'Este processo usa um funil do Bitrix24 que não está configurado.', 409); return f.cat; };
  const item = id => (d.itens[String(id)] ||= { checklist: null, aprovacoes: [], notas: [], links: [], bkn: '', origem: '' });
  const dias = (de, ate) => Math.round((Date.parse(ate + 'T00:00:00Z') - Date.parse(de + 'T00:00:00Z')) / 864e5);
  const prazoDe = dl => String(dl.CLOSEDATE || '').slice(0, 10);
  const situacao = (dl, est) => { const p = prazoDe(dl), fim = est && ['S', 'F'].includes(est.semantica); if (!p) return { estado: 'sem', dias: null }; const x = dias(hoje(), p); return { estado: fim ? 'ok' : x < 0 ? 'vencido' : x <= 7 ? 'vencendo' : 'ok', dias: x }; };
  let cacheUs = { at: 0, l: [] };
  async function usuarios() { if (Date.now() - cacheUs.at < 600000 && cacheUs.l.length) return cacheUs.l; const out = []; let start = 0; for (let i = 0; i < 20; i++) { const r = await bitrix.call('user.get', { FILTER: { ACTIVE: true }, start }); for (const x of r.result || []) out.push({ id: String(x.ID), nome: [x.NAME, x.LAST_NAME].filter(Boolean).join(' ') }); if (r.next === undefined) break; start = r.next; } cacheUs = { at: Date.now(), l: out }; return out; }
  const host = () => bx.host();
  const r2 = n => Math.round(n * 100) / 100;
  const pago = id => { const l = fin && fin.receber.get(id); return !!l && l.status === 'pago'; };
  function cobrancaDe(it) {
    const c = it && it.cobranca; if (!c) return null;
    const x = id => { const l = fin.receber.get(id); return l ? { id, valor: l.valor, venc: l.venc, pago: l.status === 'pago', pagoEm: l.pagoEm || '', cancelada: l.status === 'cancelado' } : { id, removida: true }; };
    return { valor: c.valor, entrada: x(c.entradaId), final: x(c.finalId), liberacoes: c.liberacoes || [] };
  }
  const liberado = (it, qual) => ((it.cobranca || {}).liberacoes || []).some(l => l.qual === qual);
  function conferePagamento(k, it, n, est, alvo) {   // 50% antes de sair da 1ª etapa; 50% antes de entregar
    const c = it && it.cobranca; if (!c || !fin) return;
    const sai = est.length && n.etapa === est[0].id && alvo.id !== est[0].id, entrega = ['S'].includes(alvo.semantica) || /entreg/i.test(alvo.nome) || !!alvo.entrega;
    if ((sai || entrega) && !pago(c.entradaId) && !liberado(it, 'inicio')) throw bad(`Cobrança: a entrada de 50% (R$ ${fin.receber.get(c.entradaId) ? fin.receber.get(c.entradaId).valor.toFixed(2).replace('.', ',') : '—'}) ainda não foi paga. O serviço só começa depois do pagamento (ou de uma liberação do administrador).`, 409);
    if (entrega && !pago(c.finalId) && !liberado(it, 'final')) throw bad(`Cobrança: os 50% finais ainda não foram pagos. Os documentos só são liberados depois do pagamento (ou de uma liberação do administrador).`, 409);
  }

  const ultimaAtividade = (it, base) => { const l = [base, it.movidoEm, ...(it.notas || []).map(x => x.em), ...(it.aprovacoes || []).map(x => x.em), ...(it.rodadas || []).map(x => x.em), ...(it.checklist || []).map(x => x.em)].filter(Boolean).map(x => String(x).slice(0, 10)).sort(); return l[l.length - 1] || ''; };
  const bknDe = t => { const m = /BKN\s*[:#\-]?\s*(\d{4,6})/i.exec(String(t || '')); return m ? m[1] : ''; };   // negócio criado por formulário: o BKN vem no título
  const urlDeal = id => (id && bitrix.enabled ? `https://${host()}/crm/deal/details/${id}/` : '');
  async function quadro(k) {
    const f = cfg(k); need(bitrix.enabled, 'Conecte o webhook do Bitrix24 primeiro.', 409);
    if (f.local) await sincronizarSeNecessario().catch(() => {});
    let est, deals;
    if (f.local) { est = f.etapas; deals = Object.values(d.locais).filter(x => x.processo === k).map(x => ({ ID: x.id, TITLE: x.titulo, STAGE_ID: x.etapa, COMPANY_ID: x.empresaId, ASSIGNED_BY_ID: x.responsavel, CLOSEDATE: x.prazo })); }
    else { const cat = catOk(f); [est, deals] = await Promise.all([funil.estagios(cat), funil.negocios(cat)]); }
    const [emp, us] = await Promise.all([bx.listar().catch(() => []), usuarios().catch(() => [])]);
    const E = new Map(est.map(e => [e.id, e])), nomeEmp = new Map(emp.map(e => [e.id, e.nome])), nomeUs = new Map(us.map(u => [u.id, u.nome]));
    const negocios = deals.map(dl => { const it = d.itens[String(dl.ID)] || {}, st = E.get(dl.STAGE_ID), s = k === 'multas' ? situacaoMulta(dl, st) : situacao(dl, st), ck = it.checklist || [];
      return { id: String(dl.ID), titulo: dl.TITLE, etapa: dl.STAGE_ID, empresaId: String(dl.COMPANY_ID || ''), empresaNome: nomeEmp.get(String(dl.COMPANY_ID)) || '', responsavel: String(dl.ASSIGNED_BY_ID || ''), responsavelNome: nomeUs.get(String(dl.ASSIGNED_BY_ID)) || '', prazo: prazoDe(dl), situacao: s,
        checklist: { feitos: ck.filter(c => c.ok).length, total: ck.length }, cobranca: it.cobranca ? { entradaPaga: pago(it.cobranca.entradaId), finalPaga: pago(it.cobranca.finalId) } : null, aprovacoes: (it.aprovacoes || []).filter(a => a.decisao === 'aprovado' && !a.anulada).length, bkn: it.bkn || (f.local ? '' : bknDe(dl.TITLE)), origem: it.origem || '', url: f.local ? urlDeal(it.dealId) : `https://${host()}/crm/deal/details/${dl.ID}/`, rodadas: (it.rodadas || []).length, prioridade: it.prioridade || 'normal', triagem: k === 'solicitacoes' && it.triagem ? { servico: IAT.SERVICOS[it.triagem.dados.servico], urgencia: it.triagem.dados.urgencia, feito: !!it.encaminhado } : undefined, lab: k === 'suplementos' && labPendente(it) ? it.campos.previsaoLab : '', pronto: f.local ? ((proximoPasso(k, d.locais[String(dl.ID)], false) || {}).nome || '') : '', ultimaAtividade: ultimaAtividade(it, f.local ? (d.locais[String(dl.ID)] || {}).criado : dl.DATE_CREATE), paradoDias: (() => { const u = ultimaAtividade(it, f.local ? (d.locais[String(dl.ID)] || {}).criado : dl.DATE_CREATE); return u ? dias(u, hoje()) : null; })() }; });
    return { chave: k, nome: f.nome, local: !!f.local, paradoLimite: Number(d.config.paradoDias) || 7, prazoRotulo: f.prazo, dupla: f.dupla || '', etapas: est.map(e => ({ id: e.id, nome: e.nome, semantica: e.semantica })), negocios, ...(k === 'multas' ? { conferirPrazos: conferirPrazos() } : {}), ...(k === 'fichas' ? { organizar: IAF.organizar(negocios, { empresas: emp, similar: require('./bxEmpresas').similar, limite: Number(d.config.paradoDias) || 7, aberto: n => !['S', 'F'].includes((E.get(n.etapa) || {}).semantica), textoDe: id => (d.locais[id] || {}).comentarios || '' }) } : {}), hoje: hoje(), usuarios: us, host: host() };
  }
  // Multas em andamento cujo prazo não bate com ciência + dias corridos (ou que não dá para conferir). Só lista: quem corrige é a equipe.
  function conferirPrazos() {
    const out = [];
    for (const x of Object.values(d.locais)) {
      if (x.processo !== 'multas') continue; const e = FUNIS.multas.etapas.find(y => y.id === x.etapa); if (e && ['S', 'F'].includes(e.semantica)) continue;
      const it = d.itens[String(x.id)] || {}; if (it.multa && (it.multa.resposta || (it.multa.respostas || []).length)) continue;   // o prazo agora é o da resposta do órgão
      const c = it.campos || {}, dias = Number(c.prazoDias) || 0, legal = c.dataCiencia && dias ? require('./feriados').somaDias(c.dataCiencia, dias) : '', prazo = x.prazo || '';
      if (legal && legal === prazo) continue;
      const auto = !!prazo && (it.notas || []).some(n => n.por === 'sistema' && String(n.t).startsWith(`Prazo da defesa calculado: ${prazo} `));
      out.push({ id: String(x.id), titulo: x.titulo, etapa: (e || {}).nome || '', protocolada: (it.links || []).some(l => norm(l.nome) === norm('Defesa protocolada (comprovante)')), ciencia: c.dataCiencia || '', dias, prazo, legal, motivo: !legal ? 'incompleto' : auto ? 'desatualizado' : 'manual' });
    }
    const v = z => z.legal || z.prazo || '9999';
    return out.sort((a, b) => a.protocolada - b.protocolada || !a.legal - !b.legal || v(a).localeCompare(v(b)));
  }
  function aprovacoesValidas(it) { const l = it.aprovacoes || []; let ini = 0; for (let i = l.length - 1; i >= 0; i--) if (l[i].decisao === 'reprovado') { ini = i + 1; break; } return new Set(l.slice(ini).filter(a => a.decisao === 'aprovado' && !a.anulada).map(a => a.por)); }
  const regrasDe = k => (k === 'suplementos' ? IAS.REGRAS : COM_IA.has(k) ? IA.REGRAS : []);
  // Suplementos: itens do checklist que o próprio sistema consegue comprovar. O que a pessoa desmarcar à mão não volta a ser marcado sozinho.
  function checaSupl(it) {
    if (!it.ckOrdem) { const pos = c => { const i = FUNIS.suplementos.checklist.indexOf(c.t); return i < 0 ? 99 : i; }; it.checklist = it.checklist.map((c, i) => [c, i]).sort((a, b) => pos(a[0]) - pos(b[0]) || a[1] - b[1]).map(x => x[0]); it.ckOrdem = 1; }   // cartões antigos: memorial antes da ordem de produção
    const des = it.desat || {}, g = it.docsGerados || {}, link = nome => (it.links || []).some(l => norm(l.nome) === norm(nome)), campo = c => !!txt((it.campos || {})[c], 300); let mudou = false;
    const fm = it.formulacao && it.formulacao.itens.length ? it.formulacao.forma : '';
    for (const [trecho, ok, por] of [['Teste de cápsula', !!fm && fm !== 'capsula', 'não se aplica a esta forma'], ['Ordem de produção analisada', (link('Ordem de produção') || g.ordem) && !des.ordem], ['Memorial de cálculo elaborado', (link('Memorial de cálculo') || g.memorial) && !des.memorial], ['Estabilidade: relatório', !faltaEstab(it).length], ['Amostras enviadas', campo('estabilidade') && !comLab(it), 'não se aplica: o cliente já tem o relatório'],
      ['requisitos regulatórios conferidos', aprovacoesValidas(it).size >= 2], ['protocolada no Solicita', campo('protocoloSolicita') && link('Comprovante do protocolo')]]) {
      const c = it.checklist.find(x => norm(x.t).includes(norm(trecho))); if (!c || c.manual) continue;
      if (ok && !c.ok) { Object.assign(c, { ok: true, por: por || 'automático', em: agora(), auto: true }); mudou = true; } else if (!ok && c.ok && c.auto) { Object.assign(c, { ok: false, por: '', em: '' }); delete c.auto; mudou = true; }
    }
    return mudou;
  }
  // ---------- multas: situação, prazos e plano de ação (lib/iaMultas.js) ----------
  const temAuto = it => temLink(it, IAM.AUTO) || /^formulario/.test(it.origem || ''), multaDe = it => (it.multa ||= { itens: [] });
  const estadoMulta = id => { const it = item(id), x = d.locais[String(id)] || {}; return IAM.estado({ it, prazo: x.prazo || '', temAuto: temAuto(it), temDefesa: temLink(it, IAM.DEFESA), hoje: hoje() }); };
  const situacaoMulta = (dl, st) => { const s = situacao(dl, st), fim = st && ['S', 'F'].includes(st.semantica); if (fim) return s; const e = estadoMulta(dl.ID); return e.corre ? s : { estado: e.resolvida ? 'resolvida' : 'protocolada', dias: null }; };
  const mesmoAuto = id => { const n = v => norm(v).replace(/[^A-Z0-9]/g, ''), a = n((item(id).campos || {}).numeroAuto); return a.length < 2 ? [] : Object.values(d.locais).filter(x => x.processo === 'multas' && x.id !== String(id) && n(((d.itens[x.id] || {}).campos || {}).numeroAuto) === a).map(x => ({ id: x.id, titulo: x.titulo, etapa: (FUNIS.multas.etapas.find(e => e.id === x.etapa) || {}).nome || '' })); };
  // itens do checklist que o próprio cartão comprova; o que a pessoa desmarcar à mão não volta sozinho
  function checaMulta(it, e) {
    let mudou = false; for (const [trecho, ok] of [['recebido e registrado', !e.falta.length], ['Defesa protocolada', e.temDefesa], ['Resposta do órgão', !!(it.multa && it.multa.resposta)]]) {
      const c = it.checklist.find(x => norm(x.t).includes(norm(trecho))); if (!c || c.manual) continue;
      if (ok && !c.ok) { Object.assign(c, { ok: true, por: 'automático', em: agora(), auto: true }); mudou = true; } else if (!ok && c.ok && c.auto) { Object.assign(c, { ok: false, por: '', em: '' }); delete c.auto; mudou = true; } }
    return mudou;
  }
  async function negocio(k, id) {
    const f = cfg(k); let r, est;
    if (f.local) { const x = loc(k, id); r = { TITLE: x.titulo, STAGE_ID: x.etapa, COMPANY_ID: x.empresaId, ASSIGNED_BY_ID: x.responsavel, CLOSEDATE: x.prazo, COMMENTS: x.comentarios }; est = f.etapas; }
    else { const cat = catOk(f); r = (await bitrix.call('crm.deal.get', { id })).result; need(r && String(r.CATEGORY_ID) === String(cat), 'Negócio não encontrado neste processo.', 404); est = await funil.estagios(cat); }
    const it = item(id); if (!it.checklist) { it.checklist = f.checklist.map(t => ({ t, ok: false })); save(); }
    if (k === 'suplementos' && !['S', 'F'].includes((est.find(e => e.id === r.STAGE_ID) || {}).semantica) && checaSupl(it)) save();
    if (k === 'multas' && checaMulta(it, estadoMulta(id))) save();
    const eq = docsEquipe(it), docs = (f.documentos || []).filter(nome => nome !== 'Resultado do estudo de estabilidade' || comLab(it) || temLink(it, nome)).filter(nome => !(k === 'fichas' && nome === 'Laudos microbiológicos' && (it.campos || {}).tipoFicha === 'Ficha técnica de preparo' && !temLink(it, nome))).map(nome => { const l = (it.links || []).find(x => norm(x.nome) === norm(nome)); return { nome, url: l ? l.url : '', aid: l && l.aid ? l.aid : undefined, auto: !l && eq[norm(nome)] ? eq[norm(nome)] : '' }; });
    return { id: String(id), titulo: r.TITLE, etapa: r.STAGE_ID, etapaNome: (est.find(e => e.id === r.STAGE_ID) || {}).nome || '', empresaId: String(r.COMPANY_ID || ''), responsavel: String(r.ASSIGNED_BY_ID || ''), prazo: String(r.CLOSEDATE || '').slice(0, 10), comentarios: r.COMMENTS || '', ...it, aprovadoresValidos: aprovacoesValidas(it).size, dupla: f.dupla || '', cobravel: COBRA.has(k), cobranca: cobrancaDe(it), comIa: COM_IA.has(k), ia: (it.ia || []).slice(-5).reverse().map(x => ({ ...x, itens: (x.itens || []).map(i => ({ ...i, t: i.t || IA.REGRAS[i.n - 1] })) })), laudosLidos: (it.laudosLidos || []).map(x => ({ arquivo: x.arquivo, materiaPrima: x.materiaPrima, em: x.em })), regrasIa: regrasDe(k), iaPronta: !!(ia && ia.pronto()), empresaFaturaId: d.config.empresaFaturaId || '', url: f.local ? urlDeal(it.dealId) : `https://${host()}/crm/deal/details/${id}/`,
      sugestao: f.local ? proximoPasso(k, d.locais[String(id)], false) : null, local: !!f.local, campos: f.campos || [], valores: it.campos || {}, documentos: docs, camposIa: f.local && COM_IA.has(k) ? camposDe(k, it.dados) : [], conferenciaFicha: k === 'fichas' ? conferirFicha(id) : undefined, tabela: k === 'tabelas' ? tabelaDe(id) : undefined, respostasCliente: k === 'fichas' || k === 'tabelas' ? respostasFicha(id).total : undefined, faltaCliente: k === 'fichas' ? pendItens(id).filter(z => z.marcado).length : k === 'tabelas' ? TAB.pendencias({ Q: respostasFicha(id), rec: TAB.calcula(it.receita), calculo: it.calculo }).filter(z => z.marcado).length : undefined, reprovada: k === 'fichas' ? !!reprovada(it) : undefined, rotulagemIa: k === 'rotulagem' ? estadoRot(it) : undefined, servicosTriagem: k === 'solicitacoes' ? IAT.SERVICOS : undefined, criaTriagem: k === 'solicitacoes' ? IAT.CRIA : undefined, estadoMulta: k === 'multas' ? { ...estadoMulta(id), repetidos: mesmoAuto(id), prazoBr: IAM.br(r.CLOSEDATE) } : undefined, antesAprovar: k === 'suplementos' ? antesDeAprovar(it, id) : k === 'tabelas' ? antesTabela(id) : undefined, leituras: k === 'suplementos' ? leiturasDe(id) : undefined, correcao: k === 'suplementos' && it.correcao && it.correcao.rotEm === (rotulosLidos(it).at(-1) || {}).em ? it.correcao : undefined, versoes: k === 'suplementos' && it.versoes && it.versoes.rotEm === (rotulosLidos(it).at(-1) || {}).em ? it.versoes : undefined, qtdRotulos: k === 'suplementos' ? rotulosLidos(it).length : undefined, faltaEstab: k === 'suplementos' ? faltaEstab(it) : undefined, labPendente: k === 'suplementos' && labPendente(it), calculo: it.calculo || null, nutrientes: k === 'suplementos' ? [...new Set([...N28.nomes(), ...SUP.VDR.map(v => v[0])])].sort((x, y) => x.localeCompare(y, 'pt-BR')) : undefined, consBase: k === 'suplementos' ? Object.fromEntries(((it.formulacao && it.formulacao.itens) || []).flatMap(x => [x.materiaPrima, x.ativo]).filter(Boolean).map(nm => [nm, CONS.melhor(nm)]).filter(([, v]) => v)) : undefined, consInfo: k === 'suplementos' ? { total: CONS.total(), baixadoEm: CONS.baixadoEm } : undefined, comCalculadora: COM_CALC.has(k), formulacao: k === 'suplementos' ? (it.formulacao || { grupo: '19a', capsulasPorDose: 1, dosesPorDia: 1, itens: [] }) : null, memorial: k === 'suplementos' ? it.memorial || null : null, producao: k === 'suplementos' ? it.producao || null : null, producaoEf: k === 'suplementos' ? producaoEf(id) : undefined, temRotulo: k === 'suplementos' ? !!rotuloArq(id) : false, temLogo: k === 'suplementos' ? !!logoEmp(String(r.COMPANY_ID || '')) : undefined, artigosDossie: it.artigos || [], gruposSupl: k === 'suplementos' ? SUP.GRUPOS : [], prioridade: it.prioridade || 'normal', questionarioUrl: (d.config.questionarios || {})[k] || '', dadosIa: it.dados || {}, rodadas: it.rodadas || [], comRodadas: !!(f.etapas || []).some(e => e.exigeConferencia) };
  }
  // ---------- fichas técnicas: respostas do cliente e conferência (lib/iaFichas.js) ----------
  const respostasFicha = id => { const it = item(id), x = d.locais[String(id)] || {}, dd = it.dados || {}, tem = Object.values(dd).some(v => txt(v, 50)); return IAF.deRespostas(tem ? dd : IAF.respostasDoTexto(x.comentarios), !!x.empresaId); };
  const conferirFicha = id => { const it = item(id); return it.fichaCom ? IAF.conferir({ F: it.fichaCom, Q: respostasFicha(id), temLaudo: !!it.fichaLaudo || temLink(it, 'Laudos microbiológicos'), leituras: it.leiturasFicha, liberados: it.fichaLiberados, hoje: hoje() }) : []; };
  const temFicha = it => !!it.fichaGeradaEm || temLink(it, 'Ficha técnica elaborada');
  const reprovada = it => { const a = (it.aprovacoes || []).filter(z => !z.anulada).at(-1); return a && a.decisao === 'reprovado' && !(it.fichaGeradaEm && it.fichaGeradaEm > a.em) ? a : null; };   // vale até gerar a ficha de novo ou alguém aprovar
  const etapaFicha = id => (d.locais[String(id)] || {}).etapa, fichaAberta = id => need(!['f6', 'f7'].includes(etapaFicha(id)), 'Este cartão está concluído ou cancelado. Volte-o para “Revisão interna” antes de gerar a ficha de novo.', 409);
  // ficha alterada: o que já tinha sido aprovado (pela equipe ou pelo cliente) era outra versão; se estava com o cliente, volta para a revisão
  async function fichaMudou(id, user) {
    const it = item(id), x = d.locais[String(id)]; delete it.fichaRefazer; anulaAprov(it, 'a ficha foi alterada depois', 'Ficha alterada');
    if (it.aprovCliente) { delete it.aprovCliente; it.notas.push({ em: agora(), por: 'sistema', t: 'Ficha alterada: a aprovação do cliente era da versão anterior e foi retirada' }); }
    if (x && x.etapa === 'f5') { x.etapa = 'f4'; it.movidoEm = agora(); marcaBase(it); it.notas.push({ em: agora(), por: quem(user), t: 'Ficha alterada enquanto estava com o cliente: voltou para a Revisão interna. Envie a versão nova ao cliente.' }); save(); await espelhar('fichas', id); }
  }
  const gravesFicha = id => conferirFicha(id).filter(i => i.status === 'erro');
  const quem = u => (u && (u.nome || u.usuario)) || 'sistema', agora = () => new Date().toISOString();
  async function criarDeal(k, b, origem) {
    const f = cfg(k), titulo = txt(b.titulo, 250); need(titulo.length >= 3, 'Informe um título (mínimo de 3 letras).');
    if (b.prazo) need(/^\d{4}-\d{2}-\d{2}$/.test(b.prazo), 'Prazo inválido.');
    if (f.local) {
      const n = (d.seq[k] = (d.seq[k] || 0) + 1), id = `${k[0].toUpperCase()}${n}`;
      d.locais[id] = { id, processo: k, titulo, etapa: b.etapa && f.etapas.find(e => e.id === b.etapa) ? b.etapa : f.etapas[0].id, empresaId: String(b.empresaId || '').replace(/\D/g, ''), responsavel: String(b.responsavel || '').replace(/\D/g, ''), prazo: b.prazo || '', comentarios: txt(b.comentarios, 6000), criado: agora() };
      const it = item(id); it.checklist = f.checklist.map(t => ({ t, ok: false })); it.origem = origem || 'manual'; it.movidoEm = agora(); it.baseDocs = {}; if (['alta', 'normal', 'baixa'].includes(b.prioridade)) it.prioridade = b.prioridade; if (k === 'fichas' && (origem || 'manual') === 'manual' && b.via !== 'cliente') it.pelaEquipe = true;
      const un = b.bkn && bk ? bk.unidades().find(u => u.bkn === String(b.bkn).replace(/\D/g, '')) : null; if (b.dealId) { it.dealId = String(b.dealId).replace(/\D/g, ''); it.importado = true; } if (b.bkn) it.bkn = txt(b.bkn, 20); if (un && !d.locais[id].empresaId && un.empresaBitrixId) d.locais[id].empresaId = String(un.empresaBitrixId); save(); store.log('demandas', `${f.nome}: negócio ${id} criado (${titulo})`); await espelhar(k, id); return id;
    }
    const cat = catOk(f), est = await funil.estagios(cat), fields = { TITLE: titulo, CATEGORY_ID: cat, STAGE_ID: (b.etapa && est.find(e => e.id === b.etapa) ? b.etapa : est[0].id) };
    if (b.empresaId) fields.COMPANY_ID = String(b.empresaId).replace(/\D/g, ''); if (b.prazo) fields.CLOSEDATE = b.prazo; if (b.responsavel) fields.ASSIGNED_BY_ID = String(b.responsavel).replace(/\D/g, ''); if (b.comentarios) fields.COMMENTS = txt(b.comentarios, 6000);
    const id = await funil.criar(fields), it = item(id); it.checklist = f.checklist.map(t => ({ t, ok: false })); it.bkn = txt(b.bkn, 20); it.origem = origem || 'manual'; if (b.de) it.de = txt(b.de, 200); save(); store.log('demandas', `${f.nome}: negócio ${id} criado (${titulo})`); return String(id);
  }
  // Espelho no Bitrix24 (funil "Serviços técnicos"): um negócio por serviço, só com o resumo. Falha aqui nunca trava o processo.
  const RESUMO = { andamento: 'em andamento', aguardando: 'aguardando cliente', concluido: 'concluido', cancelado: 'cancelado' };
  async function espelhar(k, id) {
    const f = cfg(k), x = d.locais[String(id)], it = item(id); if (!f.local || !x || !bitrix.enabled) return;
    try {
      const cat = f.cat; if (!cat) { it.sincErro = 'Funil de serviços técnicos não configurado.'; save(); return; }
      const est = await funil.estagios(cat), e = f.etapas.find(y => y.id === x.etapa) || {}, alvo = est.find(y => norm(y.nome) === norm(RESUMO[e.resumo] || '~')) || est.find(y => norm(y.nome).includes(norm(RESUMO[e.resumo] || '~')));
      if (!alvo) { it.sincErro = 'O funil "Serviços técnicos" ainda não foi preparado (use Preparar funil em Configurações).'; save(); return; }
      const fields = { TITLE: it.importado ? String(x.titulo).slice(0, 250) : `[${f.resumo}] ${x.titulo}`.slice(0, 250), STAGE_ID: alvo.id };
      if (x.empresaId) fields.COMPANY_ID = x.empresaId; if (x.responsavel) fields.ASSIGNED_BY_ID = x.responsavel; if (x.prazo) fields.CLOSEDATE = x.prazo;
      if (it.dealId) await bitrix.call('crm.deal.update', { id: it.dealId, fields }); else it.dealId = await funil.criar({ ...fields, COMMENTS: `Gerido no app Nutrimix (${f.nome}, cartão ${x.id}). Etapa no app: ${e.nome || ''}.`, CATEGORY_ID: cat });
      it.sincErro = ''; save();
    } catch (er) { it.sincErro = String(er.message || er).slice(0, 200); save(); }
  }
  // ---------- alertas de prazo ----------
  async function avisar({ simular = false } = {}) {
    const out = { enviados: [], erros: [] };
    for (const k of Object.keys(FUNIS)) {
      const f = cfg(k); if ((!f.cat && !f.local) || !bitrix.enabled) continue;
      let q; try { q = await quadro(k); } catch (e) { out.erros.push(`${k}: ${e.message}`); continue; }
      const E = new Map(q.etapas.map(e => [e.id, e]));
      for (const n of q.negocios) {
        const st = E.get(n.etapa); if (!n.prazo || (st && ['S', 'F'].includes(st.semantica)) || n.situacao.dias === null) continue;
        const key = `${k}|${n.id}|${n.prazo}`, m = B.avisoDevido(n.situacao.dias, f.avisos, d.avisos[key] || []); if (m === null) continue;
        const x = n.situacao.dias, msg = x < 0 ? `[${f.nome}] "${n.titulo}": prazo VENCIDO há ${-x} dia(s) (${n.prazo}).` : x === 0 ? `[${f.nome}] "${n.titulo}": o prazo é HOJE.` : `[${f.nome}] "${n.titulo}": prazo em ${x} dia(s) (${n.prazo}).`;
        if (simular) { out.enviados.push({ processo: k, id: n.id, msg }); continue; }
        if (!n.responsavel) { out.erros.push(`${n.titulo}: sem responsável`); continue; }
        try { await bitrix.call('im.notify.personal.add', { USER_ID: n.responsavel, MESSAGE: n.url ? `${msg} [URL=${n.url}]Abrir[/URL]` : msg, TAG: `dem-${k}-${n.id}-${m}` }); (d.avisos[key] ||= []).push(m); save(); out.enviados.push({ processo: k, id: n.id, msg }); } catch (e) { out.erros.push(`${n.titulo}: ${e.message}`); }
      }
      if (k === 'suplementos') for (const n of q.negocios) {   // resultado do laboratório: continua valendo depois de finalizado; vencido, repete a cada 7 dias
        const st = E.get(n.etapa), it = d.itens[n.id] || {}; if ((st && st.semantica === 'F') || !labPendente(it)) continue; const pv = it.campos.previsaoLab, x = dias(hoje(), pv), m = x < 0 ? -Math.ceil(-x / 7) : [0, 7, 15].find(v => x <= v), key = `lab|${n.id}|${pv}`; if (m === undefined || (d.avisos[key] || []).includes(m)) continue;
        const br = pv.split('-').reverse().join('/'), msg = `[${f.nome}] "${n.titulo}": ${x < 0 ? `o resultado do laboratório está atrasado há ${-x} dia(s) (previsto para ${br}). Cobre e anexe em “Resultado do estudo de estabilidade”.` : x === 0 ? 'o resultado do laboratório está previsto para HOJE.' : `o resultado do laboratório está previsto para daqui a ${x} dia(s) (${br}).`}`;
        if (simular) { out.enviados.push({ processo: k, id: n.id, msg }); continue; } if (!n.responsavel) { out.erros.push(`${n.titulo}: sem responsável`); continue; }
        try { await bitrix.call('im.notify.personal.add', { USER_ID: n.responsavel, MESSAGE: n.url ? `${msg} [URL=${n.url}]Abrir[/URL]` : msg, TAG: `dem-lab-${n.id}-${m}` }); (d.avisos[key] ||= []).push(m); save(); out.enviados.push({ processo: k, id: n.id, msg }); } catch (e) { out.erros.push(`${n.titulo}: ${e.message}`); }
      }
      if (k === 'multas') for (const n of q.negocios) {   // ações do plano (3 dias, no dia e vencida) e espera pela resposta do órgão (a cada 30 dias)
        const st = E.get(n.etapa), it = d.itens[n.id] || {}, l = []; if (st && ['S', 'F'].includes(st.semantica)) continue; const e = estadoMulta(n.id), brd = IAM.br;
        for (const z of (it.multa || {}).itens || []) { if (z.feito || !z.prazo) continue; const x = dias(hoje(), z.prazo), key = `plano|${n.id}|${z.id}|${z.prazo}`, m = B.avisoDevido(x, [3, 0], d.avisos[key] || []); if (m !== null) l.push([key, m, `[${f.nome}] "${n.titulo}": a ação “${(z.acao || z.texto).slice(0, 120)}” ${x < 0 ? `venceu em ${brd(z.prazo)}` : x === 0 ? 'vence HOJE' : `vence em ${x} dia(s) (${brd(z.prazo)})`}.${z.responsavel ? ` Responsável: ${z.responsavel}.` : ''}`]); }
        const de = e.aguardando && (e.desde || String(it.movidoEm || '').slice(0, 10)), x = de ? dias(de, hoje()) : 0, m = Math.floor(x / 30), key = `orgao|${n.id}|${de}`; if (m >= 1 && !(d.avisos[key] || []).includes(m)) l.push([key, m, `[${f.nome}] "${n.titulo}": há ${x} dias sem resposta do órgão. Consulte o andamento e registre o resultado no cartão.`]);
        for (const [key2, m2, msg] of l) { if (simular) { out.enviados.push({ processo: k, id: n.id, msg }); continue; } if (!n.responsavel) { out.erros.push(`${n.titulo}: sem responsável`); break; }
          try { await bitrix.call('im.notify.personal.add', { USER_ID: n.responsavel, MESSAGE: n.url ? `${msg} [URL=${n.url}]Abrir[/URL]` : msg, TAG: `dem-${key2.replace(/\W/g, '-')}-${m2}` }); (d.avisos[key2] ||= []).push(m2); save(); out.enviados.push({ processo: k, id: n.id, msg }); } catch (er) { out.erros.push(`${n.titulo}: ${er.message}`); } }
      }
      if (k === 'fichas') for (const n of q.negocios) {   // laudo microbiológico perto de vencer (30, 7 e 0 dias)
        const st = E.get(n.etapa); if (st && ['S', 'F'].includes(st.semantica)) continue; const lv = ((d.itens[n.id] || {}).fichaCom || {}).laudoValidade; if (!/^\d{4}-\d{2}-\d{2}$/.test(lv || '')) continue;
        const dias = Math.round((Date.parse(lv) - Date.parse(hoje())) / 864e5), key = `laudo|${n.id}|${lv}`, m = B.avisoDevido(dias, [30, 7, 0], d.avisos[key] || []); if (m === null) continue;
        const msg = dias < 0 ? `[${f.nome}] "${n.titulo}": o laudo microbiológico VENCEU há ${-dias} dia(s) (${lv.split('-').reverse().join('/')}). Peça um novo.` : dias === 0 ? `[${f.nome}] "${n.titulo}": o laudo microbiológico vence HOJE.` : `[${f.nome}] "${n.titulo}": o laudo microbiológico vence em ${dias} dia(s) (${lv.split('-').reverse().join('/')}).`;
        if (simular) { out.enviados.push({ processo: k, id: n.id, msg }); continue; } if (!n.responsavel) { out.erros.push(`${n.titulo}: sem responsável`); continue; }
        try { await bitrix.call('im.notify.personal.add', { USER_ID: n.responsavel, MESSAGE: msg, TAG: `dem-laudo-${n.id}-${m}` }); (d.avisos[key] ||= []).push(m); save(); out.enviados.push({ processo: k, id: n.id, msg }); } catch (e) { out.erros.push(`${n.titulo}: ${e.message}`); }
      }
      // cartões abertos sem movimento há muito tempo (o responsável anterior que "deixou de lado") e prazos vencidos: avisa também o gestor
      const limite = Number(d.config.paradoDias) || 7, gestores = (d.config.gestorIds || []).map(String).filter(Boolean);
      for (const n of q.negocios) {
        const st = E.get(n.etapa); if (st && ['S', 'F'].includes(st.semantica)) continue;
        const parado = n.paradoDias != null && n.paradoDias >= limite, venc = n.situacao.estado === 'vencido';
        for (const [tipo, ativo, bucket, msg] of [['parado', parado, parado ? Math.floor(n.paradoDias / limite) : 0, `[${f.nome}] "${n.titulo}": sem movimento há ${n.paradoDias} dia(s).`], ['vencido', venc, n.prazo, `[${f.nome}] "${n.titulo}": prazo vencido há ${-(n.situacao.dias || 0)} dia(s).`]]) {
          if (!ativo) continue; const key = `${k}|${n.id}|${tipo}|${bucket}`; if ((d.avisos[key] || []).length) continue;
          const alvos = [...new Set([n.responsavel, ...gestores].filter(Boolean))];
          if (simular) { out.enviados.push({ processo: k, id: n.id, msg: `${msg} → ${alvos.join(', ') || 'sem destinatário'}` }); continue; }
          if (!alvos.length) { out.erros.push(`${n.titulo}: sem responsável nem gestor`); continue; }
          try { for (const u of alvos) await bitrix.call('im.notify.personal.add', { USER_ID: u, MESSAGE: n.url ? `${msg} [URL=${n.url}]Abrir[/URL]` : msg, TAG: `dem-${tipo}-${k}-${n.id}-${bucket}-${u}` }); d.avisos[key] = ['x']; save(); out.enviados.push({ processo: k, id: n.id, msg }); } catch (e) { out.erros.push(`${n.titulo}: ${e.message}`); }
        }
      }
    }
    for (const m of d.modelos || []) {   // norma que entra em vigor: avisa os gestores para revisar os manuais baseados nela
      if (m.ativo === false || !m.entraEmVigor) continue; const x = dias(hoje(), m.entraEmVigor); const mk = x >= 0 ? [0, 7, 30].find(v => x <= v) : undefined; if (mk === undefined || (d.avisos[`modelo|${m.id}`] || []).includes(mk)) continue;
      const msg = x === 0 ? `Entra em vigor HOJE: ${m.legislacao || m.titulo}. Revise os manuais e POPs baseados no modelo “${m.titulo}”.` : `Entra em vigor em ${x} dia(s) (${m.entraEmVigor}): ${m.legislacao || m.titulo}. Revise os manuais e POPs baseados no modelo “${m.titulo}”.`;
      if (simular) { out.enviados.push({ processo: 'manuais', id: m.id, msg }); continue; }
      const alvos = (d.config.gestorIds || []).map(String).filter(Boolean); if (!alvos.length) { out.erros.push(`${m.titulo}: sem gestor configurado para avisar`); continue; }
      try { for (const u of alvos) await bitrix.call('im.notify.personal.add', { USER_ID: u, MESSAGE: `[Manuais] ${msg}`, TAG: `dem-modelo-${m.id}-${mk}-${u}` }); (d.avisos[`modelo|${m.id}`] ||= []).push(mk); save(); out.enviados.push({ processo: 'manuais', id: m.id, msg }); } catch (e) { out.erros.push(`${m.titulo}: ${e.message}`); }
    }
    return out;
  }

  // ---------- biblioteca de modelos de manuais (segmento, localidade e legislação) ----------
  const diaOk = v => !v || /^\d{4}-\d{2}-\d{2}$/.test(v);
  function modeloDe(b, atual = {}) {
    const m = { ...atual, titulo: txt(b.titulo !== undefined ? b.titulo : atual.titulo, 160), segmento: txt(b.segmento !== undefined ? b.segmento : atual.segmento, 80), atividade: txt(b.atividade !== undefined ? b.atividade : atual.atividade, 120), uf: txt(b.uf !== undefined ? b.uf : atual.uf, 2).toUpperCase(), municipio: txt(b.municipio !== undefined ? b.municipio : atual.municipio, 80), legislacao: txt(b.legislacao !== undefined ? b.legislacao : atual.legislacao, 240), versao: txt(b.versao !== undefined ? b.versao : atual.versao, 40), entraEmVigor: txt(b.entraEmVigor !== undefined ? b.entraEmVigor : atual.entraEmVigor, 10), obs: txt(b.obs !== undefined ? b.obs : atual.obs, 400), link: b.link !== undefined ? (b.link ? urlOk(b.link) : '') : (atual.link || '') };
    need(m.titulo.length >= 3, 'Informe o título do modelo.'); need(!b.link || m.link, 'Link inválido (use http ou https).'); need(!m.uf || /^[A-Z]{2}$/.test(m.uf), 'Estado: use a sigla (SP, RJ…).'); need(diaOk(m.entraEmVigor), 'Data de vigência inválida.'); return m;
  }
  const modeloPublico = m => ({ ...m, emVigorEm: m.entraEmVigor && m.entraEmVigor > hoje() ? dias(hoje(), m.entraEmVigor) : null });
  function csvLinhas(texto) {   // aceita ; , ou tabulação (colado da planilha); primeira linha com os nomes das colunas
    const L = String(texto || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean); if (L.length < 2) return [];
    const sep = [';', '\t', ','].sort((a, b) => L[0].split(b).length - L[0].split(a).length)[0], col = L[0].split(sep).map(c => norm(c).toLowerCase().trim());
    const idx = n => col.findIndex(c => c.includes(n)); const ix = { titulo: idx('titulo'), segmento: idx('segmento'), atividade: idx('atividade'), uf: idx('uf'), municipio: idx('municip'), legislacao: idx('legisla'), link: idx('link'), versao: idx('versao'), entraEmVigor: idx('vigor'), obs: idx('obs') };
    return L.slice(1).map(l => { const c = l.split(sep).map(x => x.trim().replace(/^"|"$/g, '')); return Object.fromEntries(Object.entries(ix).map(([k, i]) => [k, i >= 0 ? c[i] || '' : ''])); });
  }
  // ---------- movimentação automática dos cartões ----------
  // Só avança sozinho quando há prova objetiva (pagamento, formulário, documento ou campo). Decisão humana (aprovar, concluir, resolver) fica manual: vira só uma sugestão de um clique.
  const REGRAS = [
    { id: 'pagamento-questionario', auto: true, nome: 'Entrada de 50% paga + questionário recebido → sai da primeira etapa', rotulo: 'Rotulagem, tabela, fichas e suplementos', processos: { rotulagem: [['r1'], 'r2'], tabelas: [['t1'], 't2'], fichas: [['f1'], 'f2'], suplementos: [['s1'], 's4'] }, quando: c => c.entrada && c.questionario, motivo: 'entrada de 50% paga (ou liberada) e questionário recebido' },
    { id: 'ficha-gerada', auto: true, nome: 'Ficha técnica gerada no app → Revisão interna', rotulo: 'Fichas técnicas', processos: { fichas: [['f1', 'f2', 'f3'], 'f4'] }, quando: c => !!c.it.fichaGeradaEm && !c.it.fichaRefazer, motivo: 'ficha técnica gerada no app' },
    { id: 'ficha-validada', auto: true, nome: 'Cliente aprovou a ficha → Concluído e arquivado', rotulo: 'Fichas técnicas', processos: { fichas: [['f4', 'f5'], 'f6'] }, quando: c => !!c.it.aprovCliente || c.novoDoc('Aprovação do cliente (e-mail)'), motivo: 'aprovação do cliente registrada' },
    { id: 'sugere-validacao-ficha', auto: false, nome: 'Pronto para enviar ao cliente validar', rotulo: 'Fichas técnicas', processos: { fichas: [['f4'], 'f5'] }, quando: c => (!!c.it.fichaGeradaEm || c.doc('Ficha técnica elaborada')) && c.aprovadores >= 1, motivo: 'ficha gerada e revisada: pronta para o cliente validar' },
    { id: 'arte-recebida', auto: true, nome: 'Arte corrigida anexada → Conferência das correções', rotulo: 'Rotulagem', processos: { rotulagem: [['r5'], 'r6'] }, quando: c => c.novoDoc('Artes recebidas e corrigidas'), motivo: 'arte corrigida anexada' },
    { id: 'estabilidade-pronta', auto: true, nome: 'Estabilidade definida + relatório/dossiê anexado → Notificação na Anvisa', rotulo: 'Suplementos', processos: { suplementos: [['s5'], 's6'] }, quando: c => c.campo('estabilidade') && c.doc('Relatório / dossiê'), motivo: 'tipo de estabilidade escolhido e relatório/dossiê anexado' },
    { id: 'multa-registrada', auto: true, nome: 'Dados do auto completos → Auto/notificação registrado', rotulo: 'Multas', processos: { multas: [['m1'], 'm3'] }, quando: c => !c.seguro && c.campo('orgao') && c.campo('numeroAuto') && c.campo('dataCiencia') && (c.doc('Auto de infração / notificação') || /^formulario/.test(c.it.origem || '')), motivo: 'órgão, número do auto, data de ciência, prazo e cópia do auto informados' },
    { id: 'defesa-protocolada', auto: true, nome: 'Defesa protocolada anexada → Em cumprimento de prazo', rotulo: 'Multas', processos: { multas: [['m1', 'm3', 'm2', 'm4', 'm8'], 'm5'] }, quando: c => (!c.seguro && c.doc(IAM.DEFESA)) || c.novoDoc(IAM.DEFESA), motivo: 'comprovante da defesa protocolada anexado' },
    { id: 'sugere-plano-multas', auto: false, nome: 'Irregularidades no plano de ação → Plano de ação', rotulo: 'Multas', processos: { multas: [['m3', 'm2'], 'm4'] }, quando: c => !!((c.it.multa || {}).itens || []).length, motivo: 'as irregularidades já estão no plano de ação' },
    { id: 'sugere-defesa-multas', auto: false, nome: 'Plano de ação definido → Elaboração da defesa', rotulo: 'Multas', processos: { multas: [['m4'], 'm8'] }, quando: c => { const l = (c.it.multa || {}).itens || []; return !IAM.semDefesa(c.it.campos) && l.length > 0 && l.every(x => x.acao); }, motivo: 'todas as irregularidades têm uma ação definida' },
    { id: 'sugere-cumprir-multas', auto: false, nome: 'Sem defesa: plano de ação definido → Em cumprimento de prazo', rotulo: 'Multas', processos: { multas: [['m4'], 'm5'] }, quando: c => { const l = (c.it.multa || {}).itens || []; return IAM.semDefesa(c.it.campos) && l.length > 0 && l.every(x => x.acao); }, motivo: 'plano de ação definido e sem defesa a apresentar' },
    { id: 'sugere-resolver-multas', auto: false, nome: 'Resultado do órgão registrado → Resolvido', rotulo: 'Multas', processos: { multas: [['m5'], 'm6'] }, quando: c => { const e = estadoMulta(c.id); return e.resolvida && !e.mantida; }, motivo: 'resultado registrado e nada em aberto' },
    { id: 'sugere-mantida-multas', auto: false, nome: 'Penalidade mantida e cumprida → Defesa negada, multa mantida', rotulo: 'Multas', processos: { multas: [['m5'], 'm7'] }, quando: c => { const e = estadoMulta(c.id); return e.resolvida && e.mantida; }, motivo: 'o órgão manteve a penalidade e ela já foi paga ou cumprida' },
    { id: 'manual-kickoff', auto: true, nome: 'Entrada paga + questionário do manual → Visita técnica / levantamento', rotulo: 'Manuais (funil Documentação)', bitrix: true },
    { id: 'sugere-aprovacao', auto: false, nome: 'Pronto para a aprovação final', rotulo: 'Rotulagem', processos: { rotulagem: [['r6'], 'r7'] }, quando: c => { const u = (c.it.rodadas || []).slice(-1)[0]; return u && u.resultado === 'ok' && c.aprovadores >= 2 && c.campo('versaoAprovada') && c.finalOk; }, motivo: 'última conferência sem pendências, dupla checagem feita e versão informada' },
    { id: 'sugere-concluir-rotulagem', auto: false, nome: 'Pronto para concluir e arquivar', rotulo: 'Rotulagem', processos: { rotulagem: [['r7'], 'r8'] }, quando: c => c.doc('Arte final aprovada') && c.doc('E-mail de aprovação final'), motivo: 'arte final aprovada e e-mail de aprovação arquivados' },
    { id: 'sugere-entrega-tabela', auto: false, nome: 'Pronto para entregar ao cliente', rotulo: 'Tabela nutricional', processos: { tabelas: [['t3'], 't4'] }, quando: c => c.campo('metodoNutricional') && c.aprovadores >= 2 && (!!c.it.calculo || c.doc('Memória de cálculo da tabela nutricional')), motivo: 'método definido, cálculo registrado e dupla checagem feita' },
    { id: 'sugere-concluir-tabela', auto: false, nome: 'Tabela entregue → Concluído e arquivado', rotulo: 'Tabela nutricional', processos: { tabelas: [['t4'], 't5'] }, quando: c => c.doc('Tabela nutricional entregue') && c.finalOk, motivo: 'tabela entregue ao cliente e pagamento final em dia' },
    { id: 'sugere-inicio-suplementos', auto: false, nome: 'Sem cobrança lançada, com questionário ou fórmula → Memorial de cálculo', rotulo: 'Suplementos', processos: { suplementos: [['s1'], 's4'] }, quando: c => !c.it.cobranca && (c.questionario || !!((c.it.formulacao || {}).itens || []).length), motivo: 'questionário ou fórmula recebidos (não há cobrança lançada neste cartão)' },
    { id: 'sugere-ordem-suplementos', auto: false, nome: 'Memorial de cálculo pronto → Ordem de produção', rotulo: 'Suplementos', processos: { suplementos: [['s4'], 's2'] }, quando: c => !!c.it.memorial && !(c.it.desat || {}).calc, motivo: 'memorial de cálculo gerado com a fórmula atual' },
    { id: 'sugere-teste-suplementos', auto: false, nome: 'Ordem de produção e relatório de cálculo prontos → Teste e estabilidade', rotulo: 'Suplementos', processos: { suplementos: [['s2'], 's3'] }, quando: c => c.doc('Ordem de produção') && c.doc('Memorial de cálculo') && !velhos(c.it).length, motivo: 'ordem de produção e relatório de cálculo gerados com os dados atuais' },
    { id: 'sugere-estabilidade-suplementos', auto: false, nome: 'Teste feito e amostras resolvidas → Estabilidade, conferência e aprovação', rotulo: 'Suplementos', processos: { suplementos: [['s3'], 's5'] }, quando: c => ['teste de capsula', 'amostras enviadas'].every(t => (c.it.checklist || []).some(x => x.ok && norm(x.t).toLowerCase().includes(t))), motivo: 'teste de cápsula e amostras resolvidos no checklist' },
    { id: 'sugere-concluir-suplementos', auto: false, nome: 'Pronto para finalizar a notificação', rotulo: 'Suplementos', processos: { suplementos: [['s6'], 's7'] }, quando: c => c.campo('protocoloSolicita') && c.doc('Comprovante do protocolo') && c.finalOk, motivo: 'protocolo informado, comprovante anexado e 50% finais em dia' },
  ];
  const regraLigada = id => (d.config.automacoes || {})[id] !== false;
  // Ficha feita pela equipe (sem formulário do cliente): os dados digitados, o Word gerado e o botão “cliente aprovou” valem como documentos.
  const docsEquipe = it => { const o = {}; const br = iso => String(iso || '').slice(0, 10).split('-').reverse().join('/'); if (it.docsGerados) { if (it.docsGerados.ordem) o[norm('Ordem de produção')] = `gerada no app em ${br(it.docsGerados.ordem)}`; if (it.docsGerados.memorial) o[norm('Memorial de cálculo')] = `gerado no app em ${br(it.docsGerados.memorial)}`; } if (!it.pelaEquipe) return o; if (it.fichaCom || it.fichaPrep) o[norm('Questionário preenchido')] = 'preenchido pela equipe'; if (it.fichaGeradaEm) o[norm('Ficha técnica elaborada')] = 'gerada no app'; if (it.fichaLaudo) o[norm('Laudos microbiológicos')] = 'imagem no formulário da ficha'; if (it.aprovCliente) o[norm('Aprovação do cliente (e-mail)')] = `aprovada em ${it.aprovCliente.em.slice(0, 10).split('-').reverse().join('/')}`; return o; };
  const contaDocs = it => { const m = {}; for (const l of it.links || []) { const k = norm(l.nome); m[k] = (m[k] || 0) + 1; } for (const k of Object.keys(docsEquipe(it))) m[k] = (m[k] || 0) + 1; return m; };
  const marcaBase = it => { it.baseDocs = contaDocs(it); };
  function contextoRegra(k, x) {
    const it = item(x.id), docs = contaDocs(it), base = it.baseDocs || {}, co = it.cobranca;
    return { it, k, id: x.id, seguro: it.segurar === x.etapa, entrada: !!co && (pago(co.entradaId) || liberado(it, 'inicio')), finalOk: !co || pago(co.finalId) || liberado(it, 'final'), questionario: !!(Object.values(it.dados || {}).some(v => txt(v, 50)) || it.formDealId || (it.pelaEquipe && (it.fichaCom || it.fichaPrep))), aprovadores: aprovacoesValidas(it).size,
      campo: c => !!txt((it.campos || {})[c], 300), doc: nome => (docs[norm(nome)] || 0) > 0, novoDoc: nome => (docs[norm(nome)] || 0) > (base[norm(nome)] || 0) };
  }
  function viavel(f, k, x, alvo) {   // as mesmas travas do movimento manual
    const it = item(x.id); try { conferePagamento(k, it, { etapa: x.etapa }, f.etapas, alvo); if (f.dupla && norm(alvo.nome).includes(norm(f.dupla)) && aprovacoesValidas(it).size < 2) return false; regrasMover(f, it, alvo); return true; } catch { return false; }
  }
  function proximoPasso(k, x, soAuto) {
    const f = FUNIS[k]; if (!f || !f.local) return null; const c = contextoRegra(k, x);
    for (const r of REGRAS) { const alvoDef = r.processos && r.processos[k]; if (!alvoDef || (soAuto === true && !r.auto) || (soAuto === false && r.auto) || !alvoDef[0].includes(x.etapa) || !regraLigada(r.id)) continue;
      const alvo = f.etapas.find(e => e.id === alvoDef[1]); if (alvo && r.quando(c) && viavel(f, k, x, alvo)) return { regra: r.id, auto: !!r.auto, etapa: alvo.id, nome: alvo.nome, motivo: r.motivo }; }
    return null;
  }
  async function moverAuto(k, x, p) {
    const f = cfg(k), it = item(x.id), de = (f.etapas.find(e => e.id === x.etapa) || {}).nome || x.etapa; x.etapa = p.etapa; it.movidoEm = agora(); marcaBase(it);
    it.notas.push({ em: agora(), por: 'automático', t: `Movido automaticamente: ${de} → ${p.nome} (${p.motivo})` }); save(); await espelhar(k, x.id);
    if (x.responsavel && bitrix.enabled) bitrix.call('im.notify.personal.add', { USER_ID: x.responsavel, MESSAGE: `[${f.nome}] "${x.titulo}" avançou sozinho para "${p.nome}": ${p.motivo}.`, TAG: `dem-auto-${x.id}-${p.etapa}` }).catch(() => {});
    return { processo: k, id: x.id, titulo: x.titulo, de, para: p.nome, motivo: p.motivo };
  }
  async function automatizarCartao(k, id) { const x = d.locais[String(id)]; if (!x || x.processo !== k) return null; let r = null; for (let i = 0; i < (k === 'multas' ? 3 : 1); i++) { const p = proximoPasso(k, x, true); if (!p) break; r = await moverAuto(k, x, p); } return r; }
  async function automatizar({ simular = false } = {}) {
    const out = [];
    for (const x of Object.values(d.locais)) { const f = FUNIS[x.processo]; if (!f) continue; const e = f.etapas.find(y => y.id === x.etapa); if (e && ['S', 'F'].includes(e.semantica)) continue; const p = proximoPasso(x.processo, x, true); if (!p) continue;
      out.push(simular ? { processo: x.processo, id: x.id, titulo: x.titulo, de: e && e.nome, para: p.nome, motivo: p.motivo } : await moverAuto(x.processo, x, p)); }
    if (regraLigada('manual-kickoff') && bitrix.enabled && FUNIS.manuais.cat) {   // manuais: negócio do funil Documentação lido direto do Bitrix24
      try { const cat = FUNIS.manuais.cat, est = await funil.estagios(cat), pri = est[0], seg = est[1], deals = pri && seg ? await funil.negocios(cat, ['UF_CRM_MBP_ESTAB']) : [];
        for (const dl of deals.filter(z => z.STAGE_ID === pri.id && String(z.UF_CRM_MBP_ESTAB || '').trim())) { const it = item(dl.ID), co = it.cobranca; if (!co || !(pago(co.entradaId) || liberado(it, 'inicio'))) continue;
          const motivo = 'entrada de 50% paga (ou liberada) e questionário do manual recebido'; if (simular) { out.push({ processo: 'manuais', id: String(dl.ID), titulo: dl.TITLE, de: pri.nome, para: seg.nome, motivo }); continue; }
          await bitrix.call('crm.deal.update', { id: dl.ID, fields: { STAGE_ID: seg.id } }); it.movidoEm = agora(); it.notas.push({ em: agora(), por: 'automático', t: `Movido automaticamente: ${pri.nome} → ${seg.nome} (${motivo})` }); save(); out.push({ processo: 'manuais', id: String(dl.ID), titulo: dl.TITLE, de: pri.nome, para: seg.nome, motivo }); } } catch { /* funil de manuais indisponível */ }
    }
    return out;
  }
  // ---------- painel do gestor ----------
  const abertoNeg = (q, n) => { const st = q.etapas.find(e => e.id === n.etapa); return !(st && ['S', 'F'].includes(st.semantica)); };
  async function painel() {
    const limite = Number(d.config.paradoDias) || 7, procs = [], pessoas = new Map(), parados = [], vencidos = [], erros = [];
    for (const k of Object.keys(FUNIS)) {
      const f = cfg(k); if (!f.cat && !f.local) continue; let q; try { q = await quadro(k); } catch (e) { erros.push(`${f.nome}: ${e.message}`); continue; }
      const ab = q.negocios.filter(n => abertoNeg(q, n)), P = { chave: k, nome: f.nome, abertos: ab.length, vencidos: 0, vencendo: 0, parados: 0, altas: 0 };
      for (const n of ab) {
        const pa = n.paradoDias != null && n.paradoDias >= limite, ve = n.situacao.estado === 'vencido', vd = n.situacao.estado === 'vencendo', al = n.prioridade === 'alta';
        if (ve) P.vencidos++; if (vd) P.vencendo++; if (pa) P.parados++; if (al) P.altas++;
        const id = n.responsavel || '0', pe = pessoas.get(id) || { id, nome: n.responsavelNome || 'Sem responsável', abertos: 0, altas: 0, vencidos: 0, parados: 0, porProcesso: {} };
        pe.abertos++; if (al) pe.altas++; if (ve) pe.vencidos++; if (pa) pe.parados++; pe.porProcesso[k] = (pe.porProcesso[k] || 0) + 1; pessoas.set(id, pe);
        const linha = { processo: k, processoNome: f.nome, id: n.id, titulo: n.titulo, empresa: n.empresaNome, responsavel: n.responsavelNome, prazo: n.prazo, dias: n.situacao.dias, paradoDias: n.paradoDias, prioridade: n.prioridade };
        if (ve) vencidos.push(linha); if (pa) parados.push(linha);
      }
      procs.push(P);
    }
    parados.sort((a, b) => b.paradoDias - a.paradoDias); vencidos.sort((a, b) => a.dias - b.dias);
    return { limite, processos: procs, pessoas: [...pessoas.values()].sort((a, b) => b.abertos - a.abertos), parados: parados.slice(0, 100), vencidos: vencidos.slice(0, 100), config: { paradoDias: limite, gestorIds: d.config.gestorIds || [], equipe: d.config.equipe || {}, questionarios: d.config.questionarios || {}, fechamentoAuto: !!d.config.fechamentoAuto, importarFormularios: d.config.importarFormularios !== false, automacoes: Object.fromEntries(REGRAS.map(r => [r.id, regraLigada(r.id)])) }, regras: REGRAS.map(r => ({ id: r.id, nome: r.nome, rotulo: r.rotulo, auto: !!r.auto })), usuarios: await usuarios().catch(() => []), erros };
  }
  async function sugerirResponsavel(k) {   // quem tem menos trabalho aberto (alta prioridade pesa 2) entre os que atuam no processo
    const us = await usuarios().catch(() => []), eq = d.config.equipe || {}, doProc = us.filter(u => (eq[u.id] || []).includes(k)), base = doProc.length ? doProc : us.filter(u => Object.keys(eq).length === 0);
    const carga = new Map(); for (const kk of Object.keys(FUNIS)) { const f = cfg(kk); if (!f.cat && !f.local) continue; try { const q = await quadro(kk); for (const n of q.negocios) if (abertoNeg(q, n) && n.responsavel) carga.set(n.responsavel, (carga.get(n.responsavel) || 0) + (n.prioridade === 'alta' ? 2 : 1)); } catch { /* processo sem funil */ } }
    return base.map(u => ({ id: u.id, nome: u.nome, carga: carga.get(u.id) || 0 })).sort((a, b) => a.carga - b.carga).slice(0, 8);
  }
  // ---------- fechamento comercial: negócio ganho no funil comercial vira o cartão do serviço (e a cobrança de 50% de entrada) ----------
  const SERVICO = [[/rotul/i, 'rotulagem'], [/suplement/i, 'suplementos'], [/manual|mbp|\bpops?\b|boas pr/i, 'manuais'], [/fichas? t[eé]cnic/i, 'fichas'], [/tabela nutri/i, 'tabelas'], [/multa|defesa sanit|fiscaliza|auto de infra/i, 'multas']];
  async function fechamento({ simular = true } = {}) {
    need(bitrix.enabled, 'Conecte o webhook do Bitrix24 primeiro.', 409);
    const est = await funil.estagios(0), ganho = est.filter(e => e.semantica === 'S').map(e => e.id), cn = await funil.camposNegocio(), campo = Object.entries(cn).find(([r]) => /servico (contratado|vendido)|tipo de servico/.test(norm(r).toLowerCase()) || /SERVICO (CONTRATADO|VENDIDO)|TIPO DE SERVICO/.test(norm(r)))?.[1];
    const deals = (await funil.negocios(0, ['OPPORTUNITY', ...(campo ? [campo.cod] : [])])).filter(x => ganho.includes(x.STAGE_ID) && !d.fechados[String(x.ID)]);
    const out = { simulacao: simular, criados: [], semClassificar: [], erros: [] }, emp = new Map((await bx.listar().catch(() => [])).map(e => [e.id, e.nome]));
    for (const dl of deals) {
      let v = campo ? dl[campo.cod] : ''; if (Array.isArray(v)) v = v.map(i => campo.itens[String(i)] || i).join(' '); else if (v != null && campo && campo.itens[String(v)]) v = campo.itens[String(v)];
      const texto = `${v || ''} ${dl.TITLE || ''}`, m = SERVICO.find(([re]) => re.test(texto)); if (!m) { out.semClassificar.push({ id: dl.ID, titulo: dl.TITLE }); continue; }
      const k = m[1], titulo = `${FUNIS[k].resumo || FUNIS[k].nome} — ${emp.get(String(dl.COMPANY_ID)) || dl.TITLE}`.slice(0, 250), valor = Number(dl.OPPORTUNITY) || 0;
      if (simular) { out.criados.push({ negocioComercial: dl.ID, processo: k, titulo, valor }); continue; }
      try {
        const id = await criarDeal(k, { titulo, empresaId: dl.COMPANY_ID, responsavel: dl.ASSIGNED_BY_ID, comentarios: `Origem: negócio comercial #${dl.ID} (${dl.TITLE}).` }, 'comercial'); const it = item(id); it.comercialId = String(dl.ID); it.notas.push({ em: agora(), por: 'sistema', t: `Criado pelo fechamento do negócio comercial #${dl.ID}` });
        let cobrado = false; if (COBRA.has(k) && valor >= 2 && fin && d.config.empresaFaturaId) { try { await gerarCobranca(k, id, { valor }, { nome: 'sistema' }); cobrado = true; } catch (e) { out.erros.push(`${titulo}: cobrança — ${e.message}`); } }
        d.fechados[String(dl.ID)] = { k, id, em: agora() }; save(); out.criados.push({ negocioComercial: dl.ID, processo: k, id, titulo, valor, cobrado });
      } catch (e) { out.erros.push(`${titulo}: ${e.message}`); }
    }
    return out;
  }

  // ---------- formulários do Bitrix24: o cliente preenche o formulário (CRM) que cria o negócio no funil "Serviços técnicos"; o app traz esse pedido para o processo ----------
  const valorUf = (dl, f) => { if (!f) return ''; let v = dl[f.cod]; if (Array.isArray(v)) v = v.map(i => f.itens[String(i)] || i).join(', '); else if (v != null && f.itens[String(v)]) v = f.itens[String(v)]; return v == null || String(v).trim() === '' || String(v) === '0' ? '' : String(v).slice(0, 1500); };
  async function importarFormularios({ simular = true, classificar = {} } = {}) {
    need(bitrix.enabled, 'Conecte o webhook do Bitrix24 primeiro.', 409); const cat = Number(d.config.servicosCat); need(cat > 0, 'O funil Serviços técnicos não está configurado.', 409);
    const cn = await funil.camposNegocio(), campos = IA.CAMPOS.map(c => [c, cn[c]]).filter(([, f]) => f), codServico = Object.entries(cn).find(([r]) => /SERVICO (CONTRATADO|VENDIDO)|TIPO DE SERVICO/.test(norm(r)))?.[1];
    const deals = await funil.negocios(cat, ['COMMENTS', ...campos.map(([, f]) => f.cod), ...(codServico ? [codServico.cod] : [])]);
    const espelhados = new Set(Object.values(d.itens).map(i => i.dealId).filter(Boolean).map(String)), out = { simulacao: simular, criados: [], semClassificar: [], erros: [] };
    const emp = new Map((await bx.listar().catch(() => [])).map(e => [e.id, e.nome]));
    for (const dl of deals.filter(x => !espelhados.has(String(x.ID)) && !d.importados[String(x.ID)] && !/Gerido no app Nutrimix/.test(x.COMMENTS || ''))) {
      const dados = Object.fromEntries(campos.map(([c, f]) => [c, valorUf(dl, f)]).filter(([, v]) => v)), texto = `${valorUf(dl, codServico)} ${dl.TITLE || ''}`, m = SERVICO.find(([re]) => re.test(texto)), k = classificar[String(dl.ID)] || (m ? m[1] : (dados['nome do produto'] || dados['ingredientes e quantidades (g)'] ? 'rotulagem' : null));
      if (!k || !FUNIS[k] || !FUNIS[k].local) { out.semClassificar.push({ id: dl.ID, titulo: dl.TITLE }); continue; }
      const titulo = String(dl.TITLE || dados['nome do produto'] || 'Pedido do formulário').slice(0, 250);
      // o cliente já tem cartão aberto deste serviço (criado no fechamento comercial, aguardando o questionário)? Então as respostas vão para ele, sem duplicar.
      const aberto = x => { const e = (FUNIS[k].etapas || []).find(y => y.id === x.etapa); return !(e && ['S', 'F'].includes(e.semantica)); };
      const ja = dl.COMPANY_ID && Object.values(d.locais).filter(x => x.processo === k && x.empresaId === String(dl.COMPANY_ID) && aberto(x) && !Object.values(item(x.id).dados || {}).some(v => txt(v, 50))).pop();
      if (ja) {
        if (simular) { out.criados.push({ negocioBitrix: dl.ID, processo: k, titulo, respostas: Object.keys(dados).length, anexadoAo: ja.id }); continue; }
        const it = item(ja.id); it.dados = dados; it.formDealId = String(dl.ID); it.notas.push({ em: agora(), por: 'formulário do Bitrix24', t: `Questionário recebido pelo formulário (negócio #${dl.ID} do Bitrix24): ${Object.keys(dados).length} resposta(s) anexada(s) a este cartão` }); d.importados[String(dl.ID)] = { k, id: ja.id, anexado: true, em: agora() }; save();
        try { await bitrix.call('crm.deal.update', { id: dl.ID, fields: { COMMENTS: `${dl.COMMENTS || ''}\n[Respostas incorporadas ao cartão ${ja.id} do app Nutrimix. Este negócio pode ser arquivado.]`.trim() } }); } catch { /* o aviso no Bitrix24 é só uma ajuda */ }
        out.criados.push({ negocioBitrix: dl.ID, processo: k, id: ja.id, titulo, respostas: Object.keys(dados).length, anexadoAo: ja.id }); continue;
      }
      if (simular) { out.criados.push({ negocioBitrix: dl.ID, processo: k, titulo, respostas: Object.keys(dados).length }); continue; }
      try { const id = await criarDeal(k, { titulo, empresaId: dl.COMPANY_ID, responsavel: dl.ASSIGNED_BY_ID, comentarios: dl.COMMENTS || '', dealId: dl.ID }, 'formulario-bitrix'), it = item(id); if (Object.keys(dados).length) it.dados = dados;
        it.notas.push({ em: agora(), por: 'formulário do Bitrix24', t: `Pedido trazido do negócio #${dl.ID} do Bitrix24 (${Object.keys(dados).length} resposta(s) do questionário)` }); d.importados[String(dl.ID)] = { k, id, em: agora() }; save(); out.criados.push({ negocioBitrix: dl.ID, processo: k, id, titulo, respostas: Object.keys(dados).length }); }
      catch (e) { out.erros.push(`${titulo}: ${e.message}`); }
    }
    return out;
  }
  // Garantia nos dois sentidos: (1) pedidos dos formulários viram cartão no app; (2) todo cartão do app tem o seu negócio no Bitrix24 (refaz se falhou ou se foi apagado).
  async function reconciliarEspelho({ simular = false } = {}) {
    need(bitrix.enabled, 'Conecte o webhook do Bitrix24 primeiro.', 409); const cat = Number(d.config.servicosCat), out = { semNegocio: [], refeitos: 0, erros: [] }; if (!cat) return out;
    const ids = new Set((await funil.negocios(cat)).map(x => String(x.ID)));
    for (const x of Object.values(d.locais)) {
      const it = item(x.id), perdeu = !!it.dealId && !ids.has(String(it.dealId)); if (it.dealId && !perdeu && !it.sincErro) continue;
      out.semNegocio.push({ id: x.id, processo: x.processo, titulo: x.titulo, motivo: !it.dealId ? 'ainda não criado no Bitrix24' : perdeu ? 'negócio apagado no Bitrix24' : `falha anterior: ${it.sincErro}` });
      if (simular) continue; if (perdeu) { it.dealId = ''; it.notas.push({ em: agora(), por: 'sistema', t: 'O negócio deste cartão não existe mais no Bitrix24; criado de novo' }); }
      await espelhar(x.processo, x.id); if (it.sincErro) out.erros.push(`${x.titulo}: ${it.sincErro}`); else out.refeitos++;
    }
    return out;
  }
  async function sincronizarServicos({ simular = false, classificar = {} } = {}) { const importar = await importarFormularios({ simular, classificar }), espelho = await reconciliarEspelho({ simular }); return { importar, espelho, automatico: await automatizar({ simular }) }; }
  const sinc = { em: 0, rodando: false };   // ao abrir um processo, sincroniza (no máximo a cada 2 minutos) para a pessoa ver os pedidos dos formulários na hora
  async function sincronizarSeNecessario() {
    if (!bitrix.enabled || d.config.importarFormularios === false || sinc.rodando || Date.now() - sinc.em < 120000) return; sinc.rodando = true;
    try { await sincronizarServicos({ simular: false }); } finally { sinc.rodando = false; sinc.em = Date.now(); }
  }
  // respostas do formulário gravadas no negócio do Bitrix24 (somente leitura): questionários de rotulagem e de manuais
  async function respostasDoBitrix(dealId) {
    const cn = await funil.camposNegocio(), r = (await bitrix.call('crm.deal.get', { id: dealId })).result || {};
    return Object.entries(cn).filter(([, f]) => /^UF_CRM_(SOL|MBP)_/.test(f.cod)).map(([rot, f]) => ({ pergunta: rot.replace(/^./, c => c.toUpperCase()), resposta: valorUf(r, f) })).filter(x => x.resposta);
  }

  // ---------- entrada de solicitações por e-mail (sem senha de e-mail: quem manda é um script/automação com token) ----------
  const hora = { h: 0, n: 0 };   // teto de e-mails por hora, caso o código vaze
  const hashTok = t => crypto.createHash('sha256').update(String(t)).digest('hex');
  async function entradaEmail(b, token) {
    need(d.entradaHash, 'A entrada por e-mail ainda não foi ativada.', 403);
    const hr = Math.floor(Date.now() / 3600000); if (hora.h !== hr) { hora.h = hr; hora.n = 0; } need(++hora.n <= 300, 'Limite de 300 e-mails por hora atingido na entrada de solicitações.', 429);
    const a = Buffer.from(hashTok(token)), c = Buffer.from(d.entradaHash); need(a.length === c.length && crypto.timingSafeEqual(a, c), 'Token inválido.', 403);
    const assunto = txt(b.assunto, 250), corpo = txt(String(b.texto || '').slice(0, 20000), 6000), de = txt(b.de, 200), mid = txt(b.messageId, 200);
    need(assunto || corpo, 'E-mail vazio.');
    if (mid && d.vistos.includes(mid)) return { duplicado: true };
    const m = /BKN\s*[:#\-]?\s*(\d{4,6})/i.exec(`${assunto}\n${corpo}`) || null, unidades = bk ? bk.unidades() : [];
    const un = m ? unidades.find(u => u.bkn === m[1]) : unidades.find(u => new RegExp(`(^|\\D)${u.bkn.replace(/\D/g, '')}(\\D|$)`).test(assunto));
    const titulo = `${un ? `BKN ${un.bkn} — ` : m ? `BKN ${m[1]} (não cadastrada) — ` : ''}${assunto.length >= 3 ? assunto : `Solicitação por e-mail ${assunto}`.trim()}`;
    const id = await criarDeal('solicitacoes', { titulo, empresaId: un && un.empresaBitrixId, bkn: un ? un.bkn : m ? m[1] : '', de, comentarios: `De: ${de}\n\n${corpo}` }, 'email');
    if (mid) { d.vistos.push(mid); if (d.vistos.length > 5000) d.vistos.splice(0, d.vistos.length - 5000); save(); }
    const anexos = guardaAnexos(id, b.anexos); ultimaTriagem = triagemAuto(id, titulo, corpo, de);   // a IA lê em segundo plano: o e-mail já está guardado
    return { id, anexos, unidade: un ? un.bkn : '', identificada: !!un };
  }

  // anexos do e-mail: ficam no cartão; o texto deles entra na triagem
  const TIPOS_ANEXO = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  const tipoAnexo = (nome, b) => { const i = b.slice(0, 4).toString('latin1'); return i === '%PDF' ? 'pdf' : i === '\x89PNG' ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : i.startsWith('PK') && /\.(docx|xlsx)$/i.test(nome) ? nome.split('.').pop().toLowerCase() : ''; };
  function guardaAnexos(id, l) {
    const it = item(id), fora = []; let n = 0; for (const a of (Array.isArray(l) ? l : []).filter(x => x && typeof x === 'object').slice(0, 10)) {
      const nome = txt(a.nome, 100) || 'anexo', buf = Buffer.from(String(a.dados || ''), 'base64'), tipo = tipoAnexo(nome, buf); if (n >= 5 || !tipo || buf.length > 8e6) { fora.push(nome); continue; }
      const aid = crypto.randomBytes(5).toString('hex'), arq = `link-${aid}.${tipo}`; fs.mkdirSync(dirImg(id), { recursive: true }); fs.writeFileSync(path.join(dirImg(id), arq), buf); (it.links ||= []).push({ nome: nome.replace(/\.\w{3,4}$/, ''), url: 'arquivo:' + aid, arq, aid, tipo, tam: buf.length, doEmail: true }); n++; }
    if (fora.length) it.notas.push({ em: agora(), por: 'sistema', t: `Anexo(s) do e-mail não guardado(s) (tipo ou tamanho): ${fora.join('; ').slice(0, 600)}` }); if (n || fora.length) save(); return n;
  }
  function lidosDosAnexos(id) {   // texto dos arquivos digitais; foto vai como imagem; PDF escaneado precisa ser lido na tela
    const o = { texto: [], imagens: [], escaneados: [] }; for (const l of (item(id).links || []).filter(x => x.arq)) { const f = path.join(dirImg(id), l.arq); if (!fs.existsSync(f)) continue; const buf = fs.readFileSync(f), tipo = l.tipo || 'pdf';
      if (['png', 'jpg'].includes(tipo)) { if (o.imagens.length < 4 && buf.length <= 5e6) o.imagens.push(`data:image/${tipo === 'png' ? 'png' : 'jpeg'};base64,${buf.toString('base64')}`); continue; }
      let tx = ''; try { tx = tipo === 'pdf' ? LAUDO.textoDoPdf(buf) : IAP.textoDoArquivo(`x.${tipo}`, buf); } catch { /* arquivo ilegível: fica só guardado */ } tx = String(tx || '').trim(); if (tx.length < 40) { if (tipo === 'pdf') o.escaneados.push(l.aid); continue; } o.texto.push(`--- anexo: ${l.nome} ---\n${tx.slice(0, 8000)}`); } return o;
  }
  async function triar(id, titulo, corpo, de, por, extra = {}) {
    const an = lidosDosAnexos(id), imagens = [...an.imagens, ...(extra.imagens || [])].slice(0, 4), texto = [corpo, ...an.texto, extra.texto].filter(Boolean).join('\n\n').slice(0, 40000), empresas = await bx.listar().catch(() => []);
    const dados = IAT.monta(await pedeIa('triagem', IAT.SISTEMA, IAT.pedido(titulo, texto), IAT.SCHEMA, imagens, 6000), { titulo, texto, de, empresas, hoje: hoje(), imagens: imagens.length > 0 }), it = item(id);
    if (an.escaneados.length && !extra.imagens) dados.conferir.push(`${an.escaneados.length} anexo(s) escaneado(s) não lido(s): use “Ler de novo com IA”`); it.triagem = { em: agora(), por, dados }; it.notas.push({ em: agora(), por, t: `Triagem por IA: ${IAT.SERVICOS[dados.servico]}, urgência ${dados.urgencia} (sugestão, a confirmar)` }); save(); return dados;
  }
  let ultimaTriagem = null; const autoIa = { h: 0, n: 0 };   // teto próprio: e-mail de fora não pode gastar a cota de IA da equipe
  async function triagemAuto(id, titulo, corpo, de) {
    if (!ia || !ia.pronto()) return; const hr = Math.floor(Date.now() / 3600000); if (autoIa.h !== hr) { autoIa.h = hr; autoIa.n = 0; } if (++autoIa.n > 20) return;
    try { await triar(id, titulo, corpo, de, 'IA (automático)'); } catch (e) { item(id).notas.push({ em: agora(), por: 'sistema', t: `A triagem automática não foi feita: ${e.message}` }); save(); }
  }
  const tokenEntradaOk = token => { if (!d.entradaHash) return false; const a = Buffer.from(hashTok(token)), c = Buffer.from(d.entradaHash); return a.length === c.length && crypto.timingSafeEqual(a, c); };

  const baseExterna = () => (process.env.VIBE_APP_ID ? `https://vibecode.bitrix24.com/v1/applications/${process.env.VIBE_APP_ID}/api` : '');
  // ---------- entrada pelo formulário do site (mesmo modelo do e-mail: token, sem senha de ninguém no sistema) ----------
  const LOCAIS_FORM = ['rotulagem', 'suplementos', 'fichas', 'tabelas', 'multas'];
  async function entradaFormulario(b, token) {
    need(d.formHash, 'A entrada pelo formulário ainda não foi ativada.', 403);
    const hr = Math.floor(Date.now() / 3600000); if (hora.h !== hr) { hora.h = hr; hora.n = 0; } need(++hora.n <= 300, 'Limite de 300 envios por hora atingido na entrada pelo formulário.', 429);
    const a = Buffer.from(hashTok(token)), c = Buffer.from(d.formHash); need(a.length === c.length && crypto.timingSafeEqual(a, c), 'Token inválido.', 403);
    const k = String(b.processo || 'rotulagem'); need(LOCAIS_FORM.includes(k), `Processo inválido. Use: ${LOCAIS_FORM.join(', ')}.`);
    const mid = txt(b.messageId, 200); if (mid && d.vistos.includes('f:' + mid)) return { duplicado: true };
    const resp = {}; for (const [kk, v] of Object.entries(b.respostas && typeof b.respostas === 'object' ? b.respostas : {})) resp[norm(kk).toLowerCase()] = txt(v, 1500);
    const emp = b.empresa && typeof b.empresa === 'object' ? b.empresa : {}, cnpj = String(emp.cnpj || '').replace(/\D/g, '');
    let achada = null; if (cnpj.length === 14) achada = (await bx.listar().catch(() => [])).find(e => e.cnpj === cnpj) || null;
    const nomeProd = resp['nome do produto'] || '', nomeEmp = achada ? achada.nome : txt(emp.nome, 120), titulo = txt(b.titulo, 250) || `${nomeProd || FUNIS[k].resumo || FUNIS[k].nome}${nomeEmp ? ' — ' + nomeEmp : ''}`;
    const dados = {}, resto = []; for (const c of (COM_IA.has(k) ? camposDe(k) : [])) { const nk = norm(c).toLowerCase(); if (resp[nk] != null) { dados[c] = resp[nk]; delete resp[nk]; } }
    if (!COM_IA.has(k)) for (const [kk, v] of Object.entries(resp)) if (v) dados[kk.slice(0, 120)] = v;   // fichas e tabelas guardam todas as respostas: preenchem a ficha e liberam a primeira etapa
    for (const [kk, v] of Object.entries(resp)) if (v) resto.push(`${kk}: ${v}`);
    const corpo = [`Recebido pelo formulário do site${emp.email ? ` (${txt(emp.email, 120)})` : ''}.`, !achada && (cnpj || emp.nome) ? `Empresa não encontrada no Bitrix24: ${txt(emp.nome, 120)} ${cnpj}`.trim() : '', resto.length ? '\nRespostas adicionais:\n' + resto.join('\n') : ''].filter(Boolean).join('\n');
    const id = await criarDeal(k, { titulo, empresaId: achada && achada.id, comentarios: corpo, prioridade: ['alta', 'normal', 'baixa'].includes(b.prioridade) ? b.prioridade : 'normal' }, 'formulario');
    if (Object.keys(dados).length) { item(id).dados = dados; } item(id).notas.push({ em: agora(), por: 'formulário do site', t: `Cartão criado pelo formulário (${Object.keys(dados).length} resposta(s) do questionário preenchida(s))` });
    if (mid) { d.vistos.push('f:' + mid); if (d.vistos.length > 5000) d.vistos.splice(0, d.vistos.length - 5000); } save();
    return { id, processo: k, empresaIdentificada: !!achada };
  }
  const routes = [], on = (m, re, h) => routes.push([m, new RegExp(`^/api/dem${re}$`), h]);
  on('GET', '/suplementos/constituintes', async (_, u) => ({ resultados: CONS.buscar(u.searchParams.get('q') || '', 15), total: CONS.total(), baixadoEm: CONS.baixadoEm }));
  on('GET', '/suplementos/ativo', async (_, u) => ({ info: FTX.completa(u.searchParams.get('nome') || '', u.searchParams.get('grupo') || '19a') }));
  on('POST', '/suplementos/formulacao/interpretar', async (_, __, b) => { const tx = String(b.texto || '').slice(0, 20000); need(tx.trim(), 'Cole a lista de ingredientes.'); return FTX.interpretar(tx, { por: ['capsula', 'dose', 'dia'].includes(b.por) ? b.por : 'dose', capsulasPorDose: Number(String(b.capsulasPorDose).replace(',', '.')) || 1, dosesPorDia: Number(String(b.dosesPorDia).replace(',', '.')) || 1, grupo: txt(b.grupo, 8) || '19a' }); });
  on('GET', '/empresas', async (_, u) => bx.buscar(u.searchParams.get('q') || ''));
  // pré-cadastro: cliente que ainda não existe no Bitrix24 (cria a empresa e já devolve o ID para vincular ao pedido)
  on('POST', '/empresas/consultar-cnpj', async (_, __, b) => { need(cnpjApi, 'Consulta de CNPJ indisponível.', 409); return cnpjApi.consultar(b.cnpj); });
  on('POST', '/empresas/pre-cadastro', async (_, __, b, user) => {
    need(bitrix.enabled, 'Conecte o webhook do Bitrix24 primeiro.', 409); const nome = txt(b.nome, 200); need(nome.length >= 3, 'Informe o nome do cliente (mínimo de 3 letras).');
    const cnpj = String(b.cnpj || '').replace(/\D/g, ''); if (cnpj) need(cnpjApi ? cnpjApi.cnpjValido(cnpj) : cnpj.length === 14, 'CNPJ inválido.');
    const r = await bx.criar({ nome, cnpj, cidade: txt(b.cidade, 80), uf: txt(b.uf, 2).toUpperCase(), razao: txt(b.razao, 200), cep: txt(b.cep, 9), bairro: txt(b.bairro, 80) });
    store.log('demandas', `Pré-cadastro de cliente: ${nome} (Bitrix24 ${r.id}) por ${quem(user)}`); return r;
  });
  on('GET', '/manuais/modelos', async (_, u) => {
    const q = norm(u.searchParams.get('q') || '').toLowerCase(), seg = norm(u.searchParams.get('segmento') || '').toLowerCase(), uf = String(u.searchParams.get('uf') || '').toUpperCase();
    const l = (d.modelos || []).filter(m => m.ativo !== false && (!seg || norm(m.segmento).toLowerCase() === seg) && (!uf || m.uf === uf || !m.uf) && (!q || norm(`${m.titulo} ${m.segmento} ${m.atividade} ${m.municipio} ${m.legislacao}`).toLowerCase().includes(q)));
    return { modelos: l.map(modeloPublico), segmentos: [...new Set((d.modelos || []).map(m => m.segmento).filter(Boolean))].sort(), ufs: [...new Set((d.modelos || []).map(m => m.uf).filter(Boolean))].sort(), total: (d.modelos || []).length };
  });
  on('POST', '/manuais/modelos', async (_, __, b) => { const m = { id: 'm' + crypto.randomBytes(5).toString('hex'), ...modeloDe(b), ativo: true, criado: agora() }; d.modelos.push(m); save(); return modeloPublico(m); });
  on('POST', '/manuais/modelos/importar', async (_, __, b) => {
    const linhas = csvLinhas(b.texto); need(linhas.length, 'Cole a planilha com a primeira linha de títulos (título, segmento, atividade, UF, município, legislação, link, versão, vigência).'); need(linhas.length <= 500, 'Importe até 500 linhas por vez.');
    let novos = 0, atualizados = 0; const erros = [];
    for (const [i, l] of linhas.entries()) { try { const m = modeloDe(l), ex = d.modelos.find(x => norm(x.titulo) === norm(m.titulo) && x.uf === m.uf && norm(x.segmento) === norm(m.segmento)); if (ex) { Object.assign(ex, modeloDe(l, ex)); atualizados++; } else { d.modelos.push({ id: 'm' + crypto.randomBytes(5).toString('hex'), ...m, ativo: true, criado: agora() }); novos++; } } catch (e) { erros.push(`Linha ${i + 2}: ${e.message}`); } }
    save(); return { novos, atualizados, erros: erros.slice(0, 20) };
  });
  on('PUT', '/manuais/modelos/(\\w+)', async ([id], _, b) => { const m = d.modelos.find(x => x.id === id); need(m, 'Modelo não encontrado.', 404); Object.assign(m, modeloDe(b, m)); if (b.ativo !== undefined) m.ativo = !!b.ativo; save(); return modeloPublico(m); });
  on('DELETE', '/manuais/modelos/(\\w+)', async ([id]) => { const i = d.modelos.findIndex(x => x.id === id); need(i >= 0, 'Modelo não encontrado.', 404); d.modelos.splice(i, 1); save(); return { ok: true }; });
  on('POST', '/manuais/negocios/([A-Za-z]?\\d+)/modelo', async ([id], _, b, user) => {   // aplica o modelo ao cartão: guarda o link e a legislação de referência no histórico
    const m = d.modelos.find(x => x.id === b.modeloId); need(m, 'Modelo não encontrado.', 404); await negocio('manuais', id); const it = item(id);
    if (m.link) { (it.links ||= []).push({ nome: `Modelo base: ${m.titulo}`.slice(0, 80), url: m.link }); } it.modeloBase = { id: m.id, titulo: m.titulo, legislacao: m.legislacao, versao: m.versao };
    it.notas.push({ em: agora(), por: quem(user), t: `Modelo base escolhido: ${m.titulo}${m.legislacao ? ` — legislação: ${m.legislacao}` : ''}${m.versao ? ` (versão ${m.versao})` : ''}` }); save(); return negocio('manuais', id);
  });
  require('./manuaisApi').criaManuais({ on, need, ia, d: () => d, item, save, negocio, respostasDoBitrix, dirImg: id => dirImg(id), dirBase: dir, bx, quem });
  // ---------- ficha técnica comercial: modelo gerado pelo app (Word editável), com os dados digitados pela equipe ----------
  const dirImg = id => path.join(dir, 'fichas-img', String(id).replace(/\W/g, ''));
  const imgsDe = id => { const o = {}; for (const [slot] of FT.SLOTS) for (const ext of ['png', 'jpg']) { const f = path.join(dirImg(id), `${slot}.${ext}`); if (fs.existsSync(f)) o[slot] = f; } return o; };
  const CAMPOS_FT = ['cliente', 'endereco', 'produto', 'descricao', 'origem', 'codigo', 'elaboracao', 'edicao', 'pesoUnidade', 'pesoPacote', 'pesoCaixa', 'armazenamento', 'empilhamento', 'conservacao', 'metodoUtilizacao', 'cor', 'aparencia', 'aroma', 'textura', 'embPrimaria', 'embSecundaria', 'fabricanteEmbalagem', 'ingredientes', 'declaracaoAlergenicos', 'rotulagemFrontal', 'ogm', 'validade', 'validadeMeses', 'casas', 'gluten', 'lactose', 'analiseGluten', 'analiseLactose', 'fisicoquimica', 'materiaEstranha', 'laudoValidade', 'frontalLayout', 'frontalNutrientes', 'frontalVedada', 'registro', 'contatoEmail', 'contatoSite', 'contatoTelefone', 'controle', 'processo', 'analiseAlergenicos', 'micro'];
  const dirEmp = emp => path.join(dir, 'fichas-img', '_empresa', String(emp).replace(/\W/g, ''));
  const logoEmp = emp => { for (const ext of ['png', 'jpg']) { const f = path.join(dirEmp(emp), `logo.${ext}`); if (fs.existsSync(f)) return f; } return ''; };
  // responsáveis técnicos (nutricionistas) com assinatura: aparecem no controle de versão e na aprovação das fichas
  const dirResp = path.join(dir, 'fichas-img', '_resp'), arqResp = id => { for (const ext of ['png', 'jpg']) { const f = path.join(dirResp, `${id}.${ext}`); if (fs.existsSync(f)) return f; } return ''; };
  const respPub = r => ({ id: r.id, nome: r.nome, cargo: r.cargo, crn: r.crn, temAssinatura: !!arqResp(r.id) });
  const salvaAssinatura = (id, dados) => { if (dados === undefined) return; for (const ext of ['png', 'jpg']) fs.rmSync(path.join(dirResp, `${id}.${ext}`), { force: true }); if (!dados) return;
    const buf = Buffer.from(String(dados).replace(/^data:[^,]*,/, ''), 'base64'); need(buf.length && buf.length <= 2e6, 'A assinatura passa de 2 MB.'); const png = buf[0] === 0x89, jpg = buf[0] === 0xff; need(png || jpg, 'A assinatura precisa ser PNG ou JPG.'); fs.mkdirSync(dirResp, { recursive: true }); fs.writeFileSync(path.join(dirResp, `${id}.${png ? 'png' : 'jpg'}`), buf); };
  const soAdmin = user => need(user && user.perfil === 'admin', 'Só o administrador cadastra responsáveis técnicos e assinaturas.', 403);
  on('GET', '/fichas/responsaveis', async () => ({ responsaveis: (d.responsaveis || []).map(respPub) }));
  on('POST', '/fichas/responsaveis', async (_, __, b, user) => { soAdmin(user); const nome = txt(b.nome, 120); need(nome.length >= 3, 'Informe o nome.'); const r = { id: 'r' + crypto.randomBytes(4).toString('hex'), nome, cargo: txt(b.cargo, 60) || 'Nutricionista', crn: txt(b.crn, 30) };
    salvaAssinatura(r.id, b.assinatura); (d.responsaveis ||= []).push(r); save(); return { responsaveis: d.responsaveis.map(respPub) }; });
  on('PUT', '/fichas/responsaveis/(\\w+)', async ([id], _, b, user) => { soAdmin(user); const r = (d.responsaveis || []).find(x => x.id === id); need(r, 'Responsável não encontrado.', 404);
    if (b.nome !== undefined) { r.nome = txt(b.nome, 120); need(r.nome.length >= 3, 'Informe o nome.'); } if (b.cargo !== undefined) r.cargo = txt(b.cargo, 60); if (b.crn !== undefined) r.crn = txt(b.crn, 30); salvaAssinatura(id, b.assinatura); save(); return { responsaveis: d.responsaveis.map(respPub) }; });
  on('DELETE', '/fichas/responsaveis/(\\w+)', async ([id], _, __, user) => { soAdmin(user); d.responsaveis = (d.responsaveis || []).filter(x => x.id !== id); for (const ext of ['png', 'jpg']) fs.rmSync(path.join(dirResp, `${id}.${ext}`), { force: true }); save(); return { responsaveis: d.responsaveis.map(respPub) }; });
  on('GET', '/fichas/anteriores', async (_, u) => {   // fichas já feitas, para copiar os dados (do mesmo cliente primeiro)
    const atual = String(u.searchParams.get('negocioId') || ''), emp = atual && d.locais[atual] ? d.locais[atual].empresaId : '';
    const l = Object.entries(d.itens).filter(([id, it]) => it.fichaCom && id !== atual && d.locais[id]).map(([id, it]) => ({ id, titulo: d.locais[id].titulo, produto: it.fichaCom.produto, cliente: it.fichaCom.cliente || '', edicao: it.fichaCom.edicao || '01', mesmoCliente: !!emp && d.locais[id].empresaId === emp, em: it.fichaGeradaEm || '' }));
    return { fichas: l.sort((a, b) => (b.mesmoCliente - a.mesmoCliente) || String(b.em).localeCompare(String(a.em))).slice(0, 60) };
  });
  on('GET', '/fichas/negocios/([A-Za-z]?\\d+)/ficha-anterior/([A-Za-z]?\\d+)', async ([id, outro]) => {
    await negocio('fichas', id); const o = d.itens[outro]; need(o && o.fichaCom, 'Ficha não encontrada.', 404);
    const iguais = Object.values(d.itens).filter(it => it.fichaCom && it.fichaCom.produto === o.fichaCom.produto && (!d.locais[outro] || true)).map(it => Number(it.fichaCom.edicao) || 1);
    return { dados: o.fichaCom, proximaEdicao: String(Math.max(1, ...iguais) + 1).padStart(2, '0') };
  });
  on('GET', '/fichas/negocios/([A-Za-z]?\\d+)/ficha-comercial', async ([id]) => {
    const n = await negocio('fichas', id), it = item(id);
    const emp = n.empresaId ? await bx.porId(n.empresaId).catch(() => null) : null, endereco = emp ? [emp.bairro, [emp.cidade, emp.uf].filter(Boolean).join(' - '), emp.cep ? `CEP ${String(emp.cep).replace(/^(\d{5})(\d{3})$/, '$1-$2')}` : ''].filter(Boolean).join(', ') : '';
    return { empresa: emp ? { nome: emp.razao || emp.nome, endereco, telefone: emp.telefone || '' } : null, responsaveis: (d.responsaveis || []).map(respPub), logoEmpresa: !!(n.empresaId && logoEmp(n.empresaId)), ultima: it.fichaUltima || null, dealId: it.dealId || '', dados: it.fichaCom || { produto: n.titulo || '' }, sugestao: it.fichaCom ? null : (q => (q.total ? q : null))(respostasFicha(id)), iaPronta: !!(ia && ia.pronto()), imagens: Object.keys(imgsDe(id)), slots: FT.SLOTS, alergenicos: FT.ALERGENICOS, padrao: FT.PADRAO, unidades: FT.UNIDADES, vedadas: FT.VEDADAS, lupaModelos: FT.lupaModelos(), nomesModelo: FT.NOMES_MODELO, utensilios: POR.UTENSILIOS.map(u => u[0]), anexos: (it.fichaAnexos || []).map(({ id, sec, nome }) => ({ id, sec, nome })) };
  });
  on('GET', '/fichas/negocios/([A-Za-z]?\\d+)/anexo/(\\w+)', async ([id, aid]) => {
    await negocio('fichas', id); const x = (item(id).fichaAnexos || []).find(y => y.id === aid); need(x, 'Arquivo não encontrado.', 404); const f = path.join(dirImg(id), x.arq); need(fs.existsSync(f), 'Arquivo não encontrado.', 404);
    const ext = path.extname(x.arq).slice(1); return { nome: x.nome, mime: ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : 'image/jpeg', dados: fs.readFileSync(f).toString('base64') };
  });
  on('POST', '/fichas/negocios/([A-Za-z]?\\d+)/ficha-comercial', async ([id], _, b, user) => {
    await negocio('fichas', id); fichaAberta(id); const it = item(id), dados = {}; const src = (b && b.dados) || {};
    for (const k of CAMPOS_FT) if (src[k] !== undefined) dados[k] = txt(src[k], ['processo', 'metodoUtilizacao', 'analiseAlergenicos', 'micro', 'fisicoquimica', 'materiaEstranha'].includes(k) ? 3000 : 600);
    dados.pesos = (Array.isArray(src.pesos) ? src.pesos : []).slice(0, 20).filter(x => x && typeof x === 'object').map(x => ({ rotulo: txt(x.rotulo, 60), valor: txt(x.valor, 40), un: FT.UNIDADES.includes(x.un) ? x.un : 'g', qtd: txt(x.qtd, 12), base: x.base === '' || x.base == null || !Number.isInteger(Number(x.base)) ? '' : Number(x.base) }));
    const idsResp = new Set((d.responsaveis || []).map(r => r.id));
    dados.versoes = (Array.isArray(src.versoes) ? src.versoes : []).slice(0, 12).filter(x => x && typeof x === 'object').map(x => ({ versao: txt(x.versao, 10), data: txt(x.data, 10), alteracao: txt(x.alteracao, 200), elaboracao: txt(x.elaboracao, 80), revisorId: idsResp.has(x.revisorId) ? x.revisorId : '' })).filter(x => x.versao || x.data || x.alteracao || x.elaboracao || x.revisorId);
    dados.aprovadores = (Array.isArray(src.aprovadores) ? src.aprovadores : []).filter(x => idsResp.has(x)).slice(0, 2);
    dados.alergenicos = {}; for (const nome of FT.ALERGENICOS) { const v = src.alergenicos && src.alergenicos[nome]; dados.alergenicos[nome] = ['sim', 'nao', 'pode'].includes(v) ? v : 'nao'; }
    need(dados.produto, 'Informe o nome do produto.');
    if (dados.frontalLayout === 'quadrada') dados.frontalLayout = 'composto2';
    if (!FT.MODELOS_LUPA.includes(dados.frontalLayout)) dados.frontalLayout = '';
    dados.frontalVedada = Number(dados.frontalVedada) >= 1 && Number(dados.frontalVedada) <= FT.VEDADAS.length ? String(Number(dados.frontalVedada)) : '';
    need(!(dados.frontalVedada && dados.frontalLayout), `Este produto está na lista de vedação da rotulagem frontal (IN 75/2020, Anexo XVI, item ${dados.frontalVedada}): não é permitido incluir a lupa. Escolha “Sem lupa” ou desmarque a vedação.`);
    dados.frontalNutrientes = String(dados.frontalNutrientes || '').split(',').filter(k => ['acucAdic', 'gordSat', 'sodio'].includes(k)).join(',');
    let alertasNutri = [];
    // tabelas nutricionais: uma por tamanho de embalagem (cada uma calculada pela norma ou anexada como imagem)
    const listaN = (Array.isArray(src.nutris) ? src.nutris : src.nutri ? [src.nutri] : []).filter(x => x && typeof x === 'object').slice(0, 8), ksPorTabela = [], nomesNut = {};
    dados.nutris = [];
    listaN.forEach((n, i) => {
      const id = /^[a-z0-9]{4,12}$/.test(String(n.id || '')) ? String(n.id) : crypto.randomBytes(3).toString('hex'), rotulo = txt(n.rotulo, 60), pre = listaN.length > 1 ? `[${rotulo || 'Tabela ' + (i + 1)}] ` : '';
      const ent = { id, rotulo }; dados.nutris.push(ent);
      if (!(n.v100 && Object.values(n.v100).some(v => String(v).trim() !== ''))) return;
      const e = { base: n.porcaoUn === 'ml' || n.base === 'liquido' ? 'liquido' : 'solido', porcao: txt(n.porcao, 12), embalagem: txt(n.embalagem, 12), energia: txt(n.energia, 12), v100: {} };
      for (const [k, v] of Object.entries(n.v100)) if (CALC.NUTRI.some(x => x.k === k)) e.v100[k] = txt(v, 12);
      const r = CALC.calcular(e), al = m => alertasNutri.push(pre + m); r.alertas.forEach(al);
      ent.entrada = { ...e, porcaoUn: e.base === 'liquido' ? 'ml' : 'g', medida: txt(n.medida, 60) };
      ent.resultado = { un100: r.un100, porcao: r.porcao, medida: txt(n.medida, 60), porcoesTexto: r.porcoes && r.porcoes.declarar ? r.porcoes.texto : '', frontal: { obrigatoria: r.frontal.obrigatoria, nutrientes: r.frontal.nutrientes.map(x => x.k) }, linhas: r.linhas.map(l => ({ nome: l.nome, un: l.un, indent: l.indent, v100: l.v100, vPorcao: l.vPorcao, vd: l.vd })), energia: r.energia };
      // conferência com a IN 75/2020
      if (!(r.porcao > 0)) al('Informe a porção (Anexo V): a tabela precisa dos valores por porção e do %VD.');
      else if (!r.porcoes) al('Informe o conteúdo da embalagem: sem ele o app não calcula “Porções por embalagem” (Anexo VI). A linha só é dispensada em embalagem individual (até 2 porções).');
      const ref = n.porcaoRef; if (ref && Number(ref.valor) > 0) { ent.porcaoRef = { produto: txt(ref.produto, 140), valor: Number(ref.valor), un: ref.un === 'ml' ? 'ml' : 'g' }; if (r.porcao > 0 && (Math.abs(r.porcao - ent.porcaoRef.valor) > 1e-9 || ent.porcaoRef.un !== r.un100)) al(`A porção informada (${r.porcao} ${r.un100}) é diferente da porção de referência do Anexo V para “${ent.porcaoRef.produto}” (${ent.porcaoRef.valor} ${ent.porcaoRef.un}). Use a porção da norma.`); }
      const ks = r.frontal.nutrientes.map(x => x.k); ksPorTabela.push(ks.slice().sort().join(',')); for (const x of r.frontal.nutrientes) nomesNut[x.k] = x.nome.toLowerCase();
      for (const o of r.frontal.perto) al(o);
    });
    const ksU = FT.ORDEM_FRONTAL.filter(k => nomesNut[k]);
    if (new Set(ksPorTabela).size > 1) alertasNutri.push('As tabelas têm limites de rotulagem frontal diferentes entre si (os nutrientes que atingem o Anexo XV variam). A lupa vale para o produto: confira se o rótulo de cada tamanho precisa da mesma lupa.');
    if (ksPorTabela.length) {
      if (dados.frontalLayout) {
        need(ksU.length, 'Pelos valores informados, nenhum nutriente atinge os limites do Anexo XV da IN 75/2020; a lupa não deve ser usada. Escolha “Sem lupa”.');
        const antes = dados.frontalNutrientes.split(',').filter(Boolean).sort().join(','), certo = ksU;
        if (antes !== [...certo].sort().join(',')) alertasNutri.push(`Ajustei os nutrientes da lupa para os que atingem os limites do Anexo XV: ${certo.map(k => nomesNut[k]).join(', ')}.`);
        dados.frontalNutrientes = certo.join(',');
        need(FT.arteLupa(certo, dados.frontalLayout), `A arte oficial da lupa para ${certo.map(k => nomesNut[k]).join(' + ')} no modelo “${FT.NOMES_MODELO[dados.frontalLayout]}” ainda não está cadastrada no sistema. Escolha outro modelo ou envie a arte oficial para ser incluída.`);
      } else if (ksU.length && dados.frontalVedada) alertasNutri.push(`Os valores atingem os limites do Anexo XV, mas o produto está marcado como vedado (Anexo XVI, item ${dados.frontalVedada}). Nos itens 1 a 6 a vedação só vale se não houver ingredientes que agreguem açúcares adicionados, gorduras saturadas ou sódio significativos: confirme.`);
      else if (ksU.length) alertasNutri.push(`A calculadora indica rotulagem frontal (lupa) para: ${ksU.map(k => nomesNut[k]).join(', ')}. Escolha o formato da lupa na seção 8.`);
    }
    delete dados.nutri;
    if (dados.frontalLayout && !ksPorTabela.length) alertasNutri.push('A lupa foi escolhida sem a tabela nutricional calculada. Confirme os nutrientes pelos limites do Anexo XV (açúcares adicionados ≥ 15 g, gorduras saturadas ≥ 6 g e sódio ≥ 600 mg por 100 g; em líquidos, 7,5 g, 3 g e 300 mg por 100 ml).');
    // alegações nutricionais no texto livre: exigem os critérios do Anexo XX (e a frase obrigatória quando for o caso)
    const ALEG = /\b(zero (a[cç][uú]car|gordura|lactose|s[oó]dio|sal)|sem a[cç][uú]car|sem adi[cç][aã]o de|livre de (a[cç][uú]car|gordura|lactose)|isento de (a[cç][uú]car|gordura|lactose)|rico em|alto teor|alto conte[uú]do|fonte de (prote[ií]na|fibra|vitamina|mineral|[oô]mega)|baixo (em|teor)|muito baixo|reduzido em|menos (a[cç][uú]car|gordura|s[oó]dio)|light|aumentado em)\b/i;
    for (const k of ['descricao', 'metodoUtilizacao', 'conservacao', 'embPrimaria', 'embSecundaria', 'processo', 'ogm', 'micro', 'fisicoquimica', 'materiaEstranha', 'rotulagemFrontal']) { const m = ALEG.exec(dados[k] || ''); if (m) alertasNutri.push(`O texto de “${k}” contém a expressão “${m[0]}”, que é uma alegação nutricional. Ela só pode ser usada se atender aos critérios do Anexo XX da IN 75/2020 (e à frase obrigatória, quando houver).`); }
    const dd = dirImg(id); fs.mkdirSync(dd, { recursive: true }); const novas = (b && b.imagens) || {};
    for (const [slot] of FT.SLOTS) {
      if (!(slot in novas)) continue; for (const ext of ['png', 'jpg']) fs.rmSync(path.join(dd, `${slot}.${ext}`), { force: true });
      if (novas[slot]) { const buf = Buffer.from(String(novas[slot]).replace(/^data:[^,]*,/, ''), 'base64'); need(buf.length && buf.length <= 4e6, `A imagem “${slot}” passa de 4 MB.`); const png = buf[0] === 0x89, jpg = buf[0] === 0xff; need(png || jpg, `A imagem “${slot}” precisa ser PNG ou JPG.`); fs.writeFileSync(path.join(dd, `${slot}.${png ? 'png' : 'jpg'}`), buf); }
    }
    const empId = d.locais[String(id)] && d.locais[String(id)].empresaId;
    if (empId && novas.logo) { fs.mkdirSync(dirEmp(empId), { recursive: true }); for (const ext of ['png', 'jpg']) fs.rmSync(path.join(dirEmp(empId), `logo.${ext}`), { force: true }); const nb = Buffer.from(String(novas.logo).replace(/^data:[^,]*,/, ''), 'base64'); fs.writeFileSync(path.join(dirEmp(empId), `logo.${nb[0] === 0x89 ? 'png' : 'jpg'}`), nb); }   // o logo vale para as próximas fichas do cliente
    const imagens = {}; for (const [slot, f] of Object.entries(imgsDe(id))) imagens[slot] = fs.readFileSync(f);
    // imagem da tabela nutricional de cada tamanho de embalagem (opcional): guarda, troca ou remove
    const idsN = new Set(dados.nutris.map(x => x.id)); for (const f of fs.readdirSync(dd)) { const m = /^nutri-([a-z0-9]+)\.(png|jpg)$/.exec(f); if (m && !idsN.has(m[1])) fs.rmSync(path.join(dd, f), { force: true }); }
    dados.nutris.forEach((ent, i) => { const n = listaN[i] || {}, arq = ext => path.join(dd, `nutri-${ent.id}.${ext}`);
      if (n.imagemRem || n.imagem) for (const ext of ['png', 'jpg']) fs.rmSync(arq(ext), { force: true });
      if (n.imagem) { const buf = Buffer.from(String(n.imagem).replace(/^data:[^,]*,/, ''), 'base64'); need(buf.length && buf.length <= 4e6, 'A imagem da tabela nutricional passa de 4 MB.'); const png = buf[0] === 0x89; need(png || buf[0] === 0xff, 'A imagem da tabela nutricional precisa ser PNG ou JPG.'); fs.writeFileSync(arq(png ? 'png' : 'jpg'), buf); }
      const f = ['png', 'jpg'].map(arq).find(x => fs.existsSync(x)); if (f) { ent.imagem = true; imagens['nut_' + ent.id] = fs.readFileSync(f); } });
    dados.nutris = dados.nutris.filter(x => x.entrada || x.imagem || x.rotulo);
    if (!imagens.logo && empId && logoEmp(empId)) imagens.logo = fs.readFileSync(logoEmp(empId));
    // anexos das análises: remove os marcados e guarda os novos (PNG, JPG ou PDF, até 4 MB; 10 por seção)
    const lista = (it.fichaAnexos ||= []), rem = new Set(Array.isArray(b && b.remover) ? b.remover.map(String) : []);
    for (const x of lista.filter(y => rem.has(y.id))) fs.rmSync(path.join(dd, x.arq), { force: true }); it.fichaAnexos = lista.filter(y => !rem.has(y.id));
    for (const sec of ['micro', 'fq', 'mat']) for (const f of (b && b.anexos && Array.isArray(b.anexos[sec]) ? b.anexos[sec] : [])) {
      need(it.fichaAnexos.filter(y => y.sec === sec).length < 10, 'No máximo 10 arquivos por análise.'); const buf = Buffer.from(String(f.dados || '').replace(/^data:[^,]*,/, ''), 'base64'); need(buf.length && buf.length <= 4e6, `O arquivo “${txt(f.nome, 60)}” passa de 4 MB.`);
      const ext = buf[0] === 0x89 ? 'png' : buf[0] === 0xff ? 'jpg' : buf.subarray(0, 4).toString() === '%PDF' ? 'pdf' : ''; need(ext, `O arquivo “${txt(f.nome, 60)}” precisa ser PNG, JPG ou PDF.`);
      const aid = crypto.randomBytes(5).toString('hex'), arq = `anx-${aid}.${ext}`; fs.writeFileSync(path.join(dd, arq), buf); it.fichaAnexos.push({ id: aid, sec, nome: txt(f.nome, 120) || arq, arq });
    }
    const anexos = it.fichaAnexos.map(x => ({ sec: x.sec, nome: x.nome, buf: fs.readFileSync(path.join(dd, x.arq)) }));
    const resp = {}; for (const r of d.responsaveis || []) if ((dados.aprovadores.includes(r.id) || dados.versoes.some(v => v.revisorId === r.id)) && arqResp(r.id)) resp[r.id] = { nome: r.nome, cargo: r.cargo, crn: r.crn, buf: fs.readFileSync(arqResp(r.id)) }; else if (dados.aprovadores.includes(r.id) || dados.versoes.some(v => v.revisorId === r.id)) resp[r.id] = { nome: r.nome, cargo: r.cargo, crn: r.crn };
    const docx = FT.gerar(dados, imagens, anexos, resp), mudou = JSON.stringify(dados) !== JSON.stringify(it.fichaCom) || Object.keys(novas).length || rem.size || ['micro', 'fq', 'mat'].some(z => ((b.anexos || {})[z] || []).length); if (mudou) await fichaMudou(id, user); it.fichaCom = dados; it.pelaEquipe = true; it.fichaGeradaEm = agora(); it.fichaLaudo = !!imagens.laudo || it.fichaAnexos.some(x => x.sec === 'micro'); it.notas.push({ em: agora(), por: quem(user), t: `Ficha técnica comercial gerada (${dados.produto}).` });
    const nomeArq = `Ficha técnica comercial - ${dados.produto}.docx`.replace(/%/g, ' pct').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ');
    fs.writeFileSync(path.join(dd, 'ultima.docx'), docx); it.fichaUltima = { nome: nomeArq, em: agora() }; marcaCheck(it, 'Ficha técnica elaborada'); if (it.fichaLaudo) marcaCheck(it, 'laudos microbiológicos'); save(); await avancaFicha(id);
    return { alertasNutri, nome: nomeArq, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', dados: docx.toString('base64'), imagens: Object.keys(imagens) };
  });

  const marcaCheck = (it, trecho) => { const c = (it.checklist || []).find(x => norm(x.t).includes(norm(trecho))); if (c && !c.ok) { c.ok = true; return true; } return false; };
  const avancaFicha = async id => { for (let i = 0; i < 3; i++) { const r = await automatizarCartao('fichas', id).catch(() => null); if (!r) break; } };
  on('POST', '/fichas/negocios/([A-Za-z]?\\d+)/enviar-bitrix', async ([id], _, __, user) => {   // anexa o último Word gerado ao negócio do Bitrix24 (comentário na linha do tempo)
    await negocio('fichas', id); const it = item(id); need(bitrix.enabled, 'Conecte o webhook do Bitrix24 primeiro.', 409); need(it.dealId, 'Este card ainda não tem negócio no Bitrix24. Aguarde a sincronização ou abra o card de novo.', 409);
    const f = path.join(dirImg(id), 'ultima.docx'); need(it.fichaUltima && fs.existsSync(f), 'Gere a ficha em Word antes de enviar ao Bitrix24.', 409);
    await bitrix.call('crm.timeline.comment.add', { fields: { ENTITY_ID: it.dealId, ENTITY_TYPE: 'deal', COMMENT: `Ficha técnica comercial enviada pelo app Nutrimix (${quem(user)}).`, FILES: [[it.fichaUltima.nome, fs.readFileSync(f).toString('base64')]] } });
    it.fichaBitrixEm = agora(); it.notas.push({ em: agora(), por: quem(user), t: 'Ficha técnica enviada ao negócio do Bitrix24.' }); save(); return { ok: true, em: it.fichaBitrixEm };
  });
  on('POST', '/fichas/negocios/([A-Za-z]?\\d+)/cliente-aprovou', async ([id], _, __, user) => { await negocio('fichas', id); const it = item(id), gr = gravesFicha(id), rp = reprovada(it); need(temFicha(it), 'Ainda não há ficha neste cartão: gere a ficha ou anexe “Ficha técnica elaborada” antes de registrar a aprovação.', 409); need(['f4', 'f5'].includes(etapaFicha(id)), 'A aprovação do cliente é registrada em “Revisão interna” ou “Validação do cliente”.', 409); need(!rp, 'A revisão interna reprovou esta ficha. Corrija e gere de novo antes de registrar a aprovação.', 409); need(!gr.length, `Antes de registrar a aprovação, resolva a conferência da ficha: ${gr.map(i => `${i.t}: ${i.nota}`).join(' ')}`, 409); it.pelaEquipe = true; it.aprovCliente = { em: agora(), por: quem(user) }; it.notas.push({ em: agora(), por: quem(user), t: 'Cliente aprovou a ficha (registrado pela equipe).' }); marcaCheck(it, 'validada por e-mail'); save(); await avancaFicha(id); return negocio('fichas', id); });
  // ---------- suplementos: formulação, memorial de cálculo, limites da norma e artigos para o dossiê ----------
  const limpaItem = x => ({ tipo: x.tipo === 'aditivo' ? 'aditivo' : 'nutriente', materiaPrima: txt(x.materiaPrima, 120), ativo: txt(x.ativo, 80), un: ['mg', 'g', 'µg', 'kcal'].includes(x.un) ? x.un : 'mg', qtd: x.qtd === '' || x.qtd == null ? '' : txt(x.qtd, 20), teor: x.teor === '' || x.teor == null ? '' : txt(x.teor, 10), massaMg: x.massaMg === '' || x.massaMg == null ? '' : txt(x.massaMg, 20), fornecedor: txt(x.fornecedor, 100) });
  const anulaAprov = (it, motivo, nota) => { const v = (it.aprovacoes || []).filter(a => a.decisao === 'aprovado' && !a.anulada); for (const a of v) a.anulada = motivo; if (v.length) it.notas.push({ em: agora(), por: 'sistema', t: `${nota}: ${v.length} aprovação(ões) anulada(s), é preciso aprovar de novo` }); };
  const seErro = (it, reg) => { if (reg.situacao === 'erros') anulaAprov(it, 'uma conferência posterior apontou erro', 'Conferência apontou erro depois da aprovação'); };
  // arquivo anexado no cartão: documento novo substitui o desatualizado; rótulo trocado invalida a conferência e as aprovações
  const aoAnexar = (it, nome) => { const q = norm(nome) === norm('Ordem de produção') ? 'ordem' : norm(nome) === norm('Memorial de cálculo') ? 'memorial' : ''; if (q && it.desat) delete it.desat[q]; if (norm(nome) === norm('Rótulo')) { if (it.rotuloTeve || it.links.filter(l => norm(l.nome) === norm('Rótulo')).length > 1) trocouRotulo(it); it.rotuloTeve = true; } };
  const trocouRotulo = it => { it.rotuloEm = agora(); anulaAprov(it, 'a arte do rótulo mudou depois da aprovação', 'Arte do rótulo trocada'); };
  const desatualiza = (it, quais) => { const g = it.docsGerados || {}, feito = { calc: it.memorial, ...g, ordem: g.ordem || temLink(it, 'Ordem de produção'), memorial: g.memorial || temLink(it, 'Memorial de cálculo') }; for (const q of quais) if (feito[q]) (it.desat ||= {})[q] = true; };   // o que já foi gerado e deixou de valer
  on('PUT', '/suplementos/negocios/([A-Za-z]?\\d+)/formulacao', async ([id], _, b, user) => {
    await negocio('suplementos', id); const f = b || {}; need(SUP.GRUPOS.some(g => g[0] === f.grupo), 'Escolha o grupo populacional.'); need(Array.isArray(f.itens) && f.itens.length <= 80, 'Informe os itens da formulação (até 80).');
    exigeAberto(id); const it = item(id), antes = it.formulacao; it.formulacao = { forma: SUP.FORMAS[f.forma] ? f.forma : 'capsula', grupo: f.grupo, capsulasPorDose: txt(f.capsulasPorDose, 6) || '1', dosesPorDia: txt(f.dosesPorDia, 6) || '1', capacidadeCapsulaMg: txt(f.capacidadeCapsulaMg, 10), lote: txt(f.lote, 10), itens: f.itens.filter(x => x && typeof x === 'object').map(limpaItem).filter(x => x.materiaPrima || x.ativo) };
    if (antes && antes.itens && antes.itens.length) {
      const nf = z => ({ forma: z.forma || 'capsula', grupo: z.grupo, cpd: z.capsulasPorDose || '1', dpd: z.dosesPorDia || '1', cap: z.capacidadeCapsulaMg || '', lote: z.lote || '', itens: z.itens.map(limpaItem) }), comp = z => { const y = nf(z); delete y.lote; y.itens = y.itens.map(i => ({ ...i, fornecedor: '' })); return JSON.stringify(y); };
      if (JSON.stringify(nf(antes)) !== JSON.stringify(nf(it.formulacao))) desatualiza(it, ['calc', 'ordem', 'memorial', 'adequacao']);
      if (comp(antes) !== comp(it.formulacao)) { it.formulaEm = agora(); anulaAprov(it, 'a fórmula mudou depois da aprovação', `Fórmula alterada por ${quem(user)}`); }
    }
    save(); return negocio('suplementos', id);
  });
  on('POST', '/suplementos/negocios/([A-Za-z]?\\d+)/memorial', async ([id], _, __, user) => {
    await negocio('suplementos', id); exigeAberto(id); const it = item(id); need(it.formulacao && it.formulacao.itens.length, 'Preencha e salve a formulação antes.'); const Pm = it.producao || {}, frm = { ...it.formulacao }; if (!(Number(String(frm.lote).replace(',', '.')) > 0) && Number(Pm.frascos) > 0 && Number(Pm.capsPorFrasco) > 0) frm.lote = String(Number(Pm.frascos) * Number(Pm.capsPorFrasco));   // sem o nº de cápsulas na formulação, usa frascos × cápsulas por frasco do lote
    const r = SUP.memorial(frm, N28.comNorma(d.limites));
    it.memorial = { em: agora(), por: quem(user), texto: r.texto, alertas: r.alertas, linhas: r.linhas, ordem: r.ordem, grupo: r.grupo, loteTexto: r.loteTexto, unidade: r.unidade, liquido: r.liquido }; if (it.desat) delete it.desat.calc; it.notas.push({ em: agora(), por: quem(user), t: `Memorial de cálculo gerado (${r.alertas.length} alerta(s))` }); save(); return negocio('suplementos', id);
  });
  on('GET', '/suplementos/limites', async () => ({ limites: d.limites || {}, norma: { ...N28.meta, total: Object.keys(N28.limitesNorma()).length } }));
  on('PUT', '/suplementos/limites', async (_, __, b) => {   // limites cadastrados pela equipe a partir da norma de suplementos (o sistema não traz esses números)
    const a = txt(b.ativo, 80); need(a, 'Informe o ativo.'); if (b.remover) { delete d.limites[a]; save(); return { limites: d.limites }; }
    const min = b.min === '' || b.min == null ? null : Number(String(b.min).replace(',', '.')), max = b.max === '' || b.max == null ? null : Number(String(b.max).replace(',', '.')); need((min == null || Number.isFinite(min)) && (max == null || Number.isFinite(max)) && (min != null || max != null), 'Informe o mínimo e/ou o máximo por dia.');
    need(['mg', 'g', 'µg'].includes(b.un), 'Unidade: mg, g ou µg.'); d.limites[a] = { min, max, un: b.un, ref: txt(b.ref, 160) }; save(); return { limites: d.limites };
  });
  // importação em lote dos limites da legislação (Anexos III e IV da IN 28/2018 e atualizações): uma linha por nutriente e grupo — "nutriente ; grupo ; mínimo ; máximo ; unidade ; referência" (grupo * vale para todos)
  on('POST', '/suplementos/limites/importar', async (_, __, b) => {
    const linhas = String(b.texto || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean); need(linhas.length && linhas.length <= 2000, 'Cole as linhas da tabela (até 2000).'); const grupos = new Map(SUP.GRUPOS.map(g => [g[0], g[0]])); for (const g of SUP.GRUPOS) grupos.set(SDOC.chave(g[1]), g[0]);
    const nv = v => { const t = String(v ?? '').trim(); if (!t || /^(ne|na|-|—)$/i.test(t)) return null; const n = Number(t.replace(/\./g, m => (/,/.test(t) ? '' : m)).replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
    let ok = 0; const erros = []; linhas.forEach((l, i) => {
      const c = l.split(/;|\t/).map(x => x.trim()); if (c.length < 5) { erros.push(`Linha ${i + 1}: use nutriente ; grupo ; mínimo ; máximo ; unidade ; referência.`); return; }
      const [nut, g, mi, ma, un, ref] = c, min = nv(mi), max = nv(ma); if (i === 0 && (Number.isNaN(min) || Number.isNaN(max))) return;   // cabeçalho
      if (Number.isNaN(min) || Number.isNaN(max) || (min == null && max == null) || !['mg', 'g', 'µg', 'ug', 'mcg', 'kcal'].includes(un.toLowerCase()) || !nut) { erros.push(`Linha ${i + 1}: valor ou unidade inválidos.`); return; }
      const gs = g === '*' || !g ? [''] : [grupos.get(g) || grupos.get(SDOC.chave(g))]; if (gs[0] === undefined) { erros.push(`Linha ${i + 1}: grupo “${g}” não reconhecido.`); return; }
      for (const gr of gs) { d.limites[gr ? `${nut} ${gr}` : nut] = { min, max, un: /^(ug|mcg)$/i.test(un) ? 'µg' : un.toLowerCase(), ref: txt(ref || 'IN 28/2018', 160) }; ok++; }
    }); save(); return { importados: ok, erros: erros.slice(0, 20), limites: d.limites };
  });
  on('GET', '/suplementos/alegacoes', async () => ({ alegacoes: { ...(d.alegacoes || {}) } }));
  on('PUT', '/suplementos/alegacoes', async (_, __, b) => { const n = txt(b.nutriente, 80); need(n, 'Informe o nutriente.'); d.alegacoes ||= {}; if (b.remover) delete d.alegacoes[n]; else { const f = (Array.isArray(b.frases) ? b.frases : String(b.frases || '').split(/\n/)).map(x => txt(x, 300)).filter(Boolean); need(f.length, 'Informe ao menos uma frase.'); d.alegacoes[n] = f; } save(); return { alegacoes: { ...d.alegacoes } }; });
  // documentos do processo (ordem de produção, relatório de cálculo e adequação de rotulagem) gerados a partir dos modelos da equipe
  const dirRot = id => path.join(dirImg(id));
  const rotuloArq = id => ['png', 'jpg'].map(e => path.join(dirRot(id), `rotulo-atual.${e}`)).find(f => fs.existsSync(f));
  // texto do laudo lido, só para a conferência entre documentos (os dados do lote continuam dependendo de “Salvar dados”)
  const guardaLaudo = (it, arquivo, mp, texto) => { it.laudosLidos = [...(it.laudosLidos || []).filter(x => x.arquivo !== arquivo), { arquivo, materiaPrima: mp ? mp.materiaPrima || mp.ativo : '', em: agora(), texto: String(texto).replace(/[ \t]+/g, ' ').trim().slice(0, 4000) }].slice(-40); };
  // lê laudos de matérias-primas (PDF) e devolve sugestões por matéria-prima; não grava nada
  on('POST', '/suplementos/negocios/([A-Za-z]?\\d+)/laudos', async ([id], _, b) => {
    await negocio('suplementos', id); const it = item(id), itens = (it.formulacao && it.formulacao.itens) || []; need(itens.length, 'Salve a formulação antes de enviar os laudos.');
    const arqs = (Array.isArray(b.arquivos) ? b.arquivos : []).slice(0, 12); need(arqs.length, 'Envie ao menos um laudo em PDF.'); const resultados = [];
    for (const a of arqs) { const nome = txt(a.nome, 120) || 'laudo.pdf'; try {
        const buf = Buffer.from(String(a.dados || '').replace(/^data:[^,]*,/, ''), 'base64'); need(buf.length && buf.length <= 8e6, `${nome}: o PDF passa de 8 MB.`);
        const texto = LAUDO.textoDoPdf(buf); if (texto.replace(/\s/g, '').length < 30) { resultados.push({ arquivo: nome, materiaPrima: null, escaneado: true, erro: 'Não consegui ler texto neste PDF (provavelmente é imagem escaneada). Digite os dados à mão.' }); continue; }
        const mp = LAUDO.casar(texto, nome, itens), r = LAUDO.interpretar(texto);
        guardaLaudo(it, nome, mp, texto);
        resultados.push({ arquivo: nome, materiaPrima: mp ? (mp.materiaPrima || mp.ativo) : null, extraido: { fabricante: r.fabricante, lote: r.lote, fab: r.fab, val: r.val, cas: r.cas, comp: r.comp }, avisos: mp ? [...difTeor(mp, r.comp), ...r.avisos] : ['Não identifiquei a que matéria-prima este laudo pertence (o nome não aparece no texto/nome do arquivo). Escolha manualmente.'] });
      } catch (e) { resultados.push({ arquivo: nome, materiaPrima: null, erro: e.message }); } }
    it.notas.push({ em: agora(), por: 'sistema', t: `Laudos lidos (${resultados.filter(r => r.materiaPrima).length}/${resultados.length} associados a uma matéria-prima)` }); save(); return { resultados, materiasPrimas: [...new Set(itens.map(x => x.materiaPrima || x.ativo).filter(Boolean))] };
  });
  // o ativo do cálculo vem do teor da formulação; se o laudo trouxer outro teor, avisa em vez de trocar sozinho
  const difTeor = (mp, comp) => { const v = mp && mp.ativo && SUP.achaVdr(mp.ativo), t = Number(String((mp || {}).teor || '').replace(',', '.')); if (!v || !t) return []; const c = String(comp || '').split('\n').map(l => /^(.+?)=([\d.,]+)\s*(\S+)/.exec(l)).find(m => m && (SUP.achaVdr(m[1]) || [])[0] === v[0]), f = c && { g: 1, mg: 1e-3, 'µg': 1e-6 }[c[3]];
    if (!f) return []; const q = Number(c[2].replace(',', '.')) * f; return Math.abs(q - t) / t > 0.01 ? [`Teor de ${mp.ativo}: o laudo traz ${SDOC.fmtN(q)}% e a formulação usa ${SDOC.fmtN(t)}%. O cálculo usa a formulação: ajuste na etapa 3 se for o caso.`] : []; };
  // laudo escaneado: o navegador manda as páginas como imagem, a IA transcreve e o resultado passa pelo mesmo interpretador; não grava nada
  on('POST', '/suplementos/negocios/([A-Za-z]?\\d+)/laudos/ia', async ([id], _, b, user) => {
    need(ia && ia.pronto(), 'A IA ainda não foi ativada.', 409); await negocio('suplementos', id); const it = item(id), itens = (it.formulacao && it.formulacao.itens) || []; need(itens.length, 'Salve a formulação antes de enviar os laudos.');
    const nome = txt(b.nome, 120) || 'laudo', r = await ia.json({ sistema: IAS.SISTEMA_LAUDO, texto: IAS.PEDIDO_LAUDO, imagens: validaImagens(b.imagens), nome: 'laudo', schema: IAS.SCHEMA_LAUDO, modelo: 'bitrix/bitrixgpt-6.0-agent' }), x = IAS.interpretaLaudo(r.dados || {}, LAUDO), mp = LAUDO.casar(x.texto, nome, itens); guardaLaudo(it, nome, mp, `${x.texto}${x.alergenicos ? `\nDeclarações: ${x.alergenicos}` : ''}`);
    it.notas.push({ em: agora(), por: quem(user), t: `Laudo escaneado lido por IA: ${nome}${mp ? ` → ${mp.materiaPrima || mp.ativo}` : ''}` }); save();
    return { resultado: { arquivo: nome, ia: true, materiaPrima: mp ? mp.materiaPrima || mp.ativo : null, extraido: x.extraido, avisos: mp ? [...difTeor(mp, x.extraido.comp), ...x.avisos] : ['Não identifiquei a que matéria-prima este laudo pertence. Escolha:', ...x.avisos] } };
  });
  on('PUT', '/suplementos/negocios/([A-Za-z]?\\d+)/producao', async ([id], _, b, user) => {
    await negocio('suplementos', id); exigeAberto(id); const it = item(id), P = b || {}, t = (v, n = 80) => txt(v, n), cap = P.capsula || {}, antes = it.producao ? JSON.stringify(it.producao) : null, usado = antes === null && it.formulacao ? resumoLote(producaoEf(id)) : '';
    it.producao = { produto: t(P.produto, 120), lote: t(P.lote, 30), frascos: t(P.frascos, 8), capsPorFrasco: t(P.capsPorFrasco, 8), entrada: t(P.entrada, 10), fabricacao: t(P.fabricacao, 10), validade: t(P.validade, 10), amostra: P.amostra !== false, fornecedor: P.fornecedor === 'cliente' ? 'cliente' : 'pa', destino: ['pa', 'terceirizado'].includes(P.destino) ? P.destino : '', perdaPo: t(P.perdaPo, 8),
      capsula: { nome: t(cap.nome, 60) || 'Cápsula branca', pesoMg: t(cap.pesoMg, 10), fabricante: t(cap.fabricante, 60), lote: t(cap.lote, 40), fab: t(cap.fab, 10), val: t(cap.val, 10) }, composicaoCapsula: t(P.composicaoCapsula, 200), semGluten: !!P.semGluten, corante: !!P.corante, ignorar: t(P.ignorar, 60), designacao: t(P.designacao, 80), pesoLiquido: t(P.pesoLiquido, 10), conservacao: t(P.conservacao, 240), rtNoRotulo: !!P.rtNoRotulo, advGrupos: !!P.advGrupos, advTexto: t(P.advTexto, 240), rev: t(P.rev, 3) || '00',
      embalagens: (Array.isArray(P.embalagens) ? P.embalagens : String(P.embalagens || '').split(/\n/)).map(x => t(x, 60)).filter(Boolean).slice(0, 5), origem: { nome: t(P.origem && P.origem.nome, 100), cnpj: t(P.origem && P.origem.cnpj, 30), endereco: t(P.origem && P.origem.endereco, 100), cidade: t(P.origem && P.origem.cidade, 100), cep: t(P.origem && P.origem.cep, 12) }, empresa: t(P.empresa, 100),
      extras: Object.fromEntries(Object.entries(P.extras || {}).slice(0, 80).map(([k, v]) => [SDOC.chave(k), { fabricante: t(v.fabricante, 80), cas: t(v.cas, 40), loteFab: t(v.loteFab, 60), fab: t(v.fab, 10), val: t(v.val, 10), comp: t(v.comp, 600) }])) };
    if (antes !== null ? antes !== JSON.stringify(it.producao) : usado && usado !== resumoLote(producaoEf(id))) desatualiza(it, ['ordem', 'memorial', 'adequacao']); else if (P.rotulo || P.rotuloRem) desatualiza(it, ['adequacao']);
    if (antes !== JSON.stringify(it.producao)) it.loteEm = agora();
    if (P.rotulo) { if (rotuloArq(id)) trocouRotulo(it); it.rotuloTeve = true; }
    const dd = dirImg(id); fs.mkdirSync(dd, { recursive: true });
    if (P.rotuloRem || P.rotulo) for (const e of ['png', 'jpg']) fs.rmSync(path.join(dd, `rotulo-atual.${e}`), { force: true });
    if (P.rotulo) { const buf = Buffer.from(String(P.rotulo).replace(/^data:[^,]*,/, ''), 'base64'); need(buf.length && buf.length <= 4e6, 'A imagem do rótulo passa de 4 MB.'); const png = buf[0] === 0x89; need(png || buf[0] === 0xff, 'A imagem do rótulo precisa ser PNG ou JPG.'); fs.writeFileSync(path.join(dd, `rotulo-atual.${png ? 'png' : 'jpg'}`), buf); }
    { const empLogo = (d.locais[String(id)] || {}).empresaId, apaga = () => { for (const ext of ['png', 'jpg']) fs.rmSync(path.join(dirEmp(empLogo), `logo.${ext}`), { force: true }); };
      if (P.logo) { need(empLogo, 'Vincule o cliente (empresa) ao card para guardar o logotipo dele.'); const lb = Buffer.from(String(P.logo).replace(/^data:[^,]*,/, ''), 'base64'); need(lb.length && lb.length <= 3e6, 'O logotipo passa de 3 MB.'); const png = lb[0] === 0x89; need(png || lb[0] === 0xff, 'O logotipo precisa ser PNG ou JPG.'); fs.mkdirSync(dirEmp(empLogo), { recursive: true }); apaga(); fs.writeFileSync(path.join(dirEmp(empLogo), `logo.${png ? 'png' : 'jpg'}`), lb); it.notas.push({ em: agora(), por: quem(user), t: 'Logotipo do cliente atualizado' }); }
      else if (P.logoRemover && empLogo) apaga(); }
    save(); return negocio('suplementos', id);
  });
  on('GET', '/suplementos/negocios/([A-Za-z]?\\d+)/logo', async ([id]) => { await negocio('suplementos', id); const f = logoEmp((d.locais[String(id)] || {}).empresaId || ''); return f ? { dados: fs.readFileSync(f).toString('base64'), mime: f.endsWith('.png') ? 'image/png' : 'image/jpeg' } : { dados: '' }; });

  // ---- sugestões para a aba "Gerar documentos": o que já se sabe das etapas anteriores e de lotes anteriores ----
  const addMeses = (iso, m) => { const [y, mo, da] = String(iso).split('-').map(Number); if (!y) return ''; const t = new Date(Date.UTC(y, mo - 1 + m, 1)), ult = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); t.setUTCDate(Math.min(da, ult)); return t.toISOString().slice(0, 10); };
  const cheio = v => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length);
  function sugProducao(id) {
    const it = item(id), F = it.formulacao || { itens: [] }, hj = hoje(), emp = String((d.locais[String(id)] || {}).empresaId || '');
    const outros = Object.entries(d.itens).map(([k, x], i) => ({ k, x, i })).filter(o => o.k !== String(id) && o.x.producao && d.locais[o.k] && d.locais[o.k].processo === 'suplementos')
      .sort((a, b) => (String(d.locais[b.k].empresaId) === emp) - (String(d.locais[a.k].empresaId) === emp) || b.i - a.i), prev = outros.length ? outros[0].x.producao : null;
    const S = { entrada: hj, fabricacao: hj, fornecedor: 'pa', destino: '', capsula: { nome: 'Cápsula branca' }, extras: {}, origem: {}, embalagens: [] };
    if (prev) { for (const k of ['fornecedor', 'destino', 'empresa', 'perdaPo', 'composicaoCapsula', 'semGluten']) if (cheio(prev[k])) S[k] = prev[k]; if (cheio(prev.embalagens)) S.embalagens = prev.embalagens; S.origem = { ...(prev.origem || {}) }; for (const k of ['nome', 'pesoMg', 'fabricante']) if (cheio((prev.capsula || {})[k])) S.capsula[k] = prev.capsula[k]; S.deLoteAnterior = true; }
    if (!S.embalagens.length) S.embalagens = ({ capsula: ['CÁPSULA BRANCA', 'POTE BRANCO (R220)', 'TAMPA COM LOGO', 'RÓTULO', 'SACHÊ DE SÍLICA'], comprimido: ['POTE BRANCO (R220)', 'TAMPA COM LOGO', 'RÓTULO', 'SACHÊ DE SÍLICA'], sache: ['SACHÊ METALIZADO', 'CAIXA DE PAPELÃO', 'RÓTULO'], scoop: ['POTE', 'TAMPA COM LOGO', 'SCOOP (MEDIDA DOSADORA)', 'RÓTULO', 'LACRE'], liquido: ['FRASCO ÂMBAR', 'TAMPA COM LACRE', 'RÓTULO', 'CAIXA INDIVIDUAL'] })[F.forma || 'capsula'] || [];
    S.corante = (F.itens || []).some(x => /corante|dioxido de titanio|dióxido de titânio|tartrazina|indigotina|eritrosina/i.test(`${x.materiaPrima} ${x.ativo}`));
    for (const x of F.itens || []) { const c = SDOC.chave(x.materiaPrima); if (!c || S.extras[c]) continue; const e = {};
      for (const o of outros) { const pe = (o.x.producao.extras || {})[c]; if (pe && (pe.fabricante || pe.comp || pe.cas)) { for (const k of ['fabricante', 'cas', 'comp']) if (pe[k]) e[k] = pe[k]; break; } }
      if (!e.cas) { const cs = CONS.melhor(x.materiaPrima || x.ativo || ''); if (cs && cs.cas) e.cas = cs.cas.split(/[;,\s]+/)[0]; }
      if (Object.keys(e).length) S.extras[c] = e; }
    return S;
  }
  function mescla(P, S) {
    const o = { ...S }; for (const [k, v] of Object.entries(P || {})) if (!['capsula', 'extras', 'origem'].includes(k) && cheio(v)) o[k] = v;
    for (const k of ['corante', 'semGluten']) if (P && P[k] !== undefined) o[k] = !!P[k];
    o.capsula = { ...(S.capsula || {}) }; for (const [k, v] of Object.entries((P && P.capsula) || {})) if (cheio(v)) o.capsula[k] = v;
    o.origem = { ...(S.origem || {}) }; for (const [k, v] of Object.entries((P && P.origem) || {})) if (cheio(v)) o.origem[k] = v;
    o.extras = { ...(S.extras || {}) }; for (const [c, e] of Object.entries((P && P.extras) || {})) { const b = { ...(o.extras[c] || {}) }; for (const [k, v] of Object.entries(e || {})) if (cheio(v)) b[k] = v; o.extras[c] = b; }
    if (!cheio(o.validade) && o.fabricacao) o.validade = addMeses(o.fabricacao, 24);
    if (!cheio(o.lote) && o.fabricacao) o.lote = 'PA' + o.fabricacao.split('-').reverse().join('');
    return o;
  }
  // o que sai impresso nos documentos, para saber se o primeiro salvamento mudou algo em relação ao preenchimento automático já usado
  const resumoLote = P => JSON.stringify([...['produto', 'lote', 'frascos', 'capsPorFrasco', 'entrada', 'fabricacao', 'validade', 'fornecedor', 'destino', 'perdaPo', 'composicaoCapsula'].map(k => String(P[k] || '')), P.amostra !== false, !!P.semGluten, Object.entries(P.capsula || {}).filter(x => x[1]).sort().map(String), Object.entries(P.extras || {}).flatMap(([k, v]) => Object.entries(v || {}).filter(x => x[1]).map(([a, b]) => `${SDOC.chave(k)}.${a}=${b}`)).sort(), (P.embalagens || []).map(String)]);
  const producaoEf = id => { const it = item(id), F = it.formulacao || {}, P = mescla(it.producao || {}, sugProducao(id)), N = Number(String(F.lote || '').replace(',', '.')), cpf = Number(P.capsPorFrasco);
    if (!cheio(P.frascos) && N > 0 && cpf > 0) P.frascos = String(Math.ceil(N / cpf)); return P; };
  const montaSupl = async id => {
    const n = await negocio('suplementos', id), it = item(id), F = it.formulacao; need(F && F.itens.length, 'Preencha e salve a formulação antes.'); const P = producaoEf(id), ex = P.extras || {};
    const form = { ...F, capsulaPesoMg: P.capsula && P.capsula.pesoMg, itens: F.itens.map(x => { const e = ex[SDOC.chave(x.materiaPrima)] || {}; return { ...x, cas: e.cas, comp: e.comp, fornecedor: e.fabricante || x.fornecedor, loteFab: e.loteFab, fab: e.fab, val: e.val }; }) };
    return { n, it, P, form, produto: P.produto || String(n.titulo || 'Suplemento').replace(/^\s*(suplemento|\d+\s*[-–]\s*)\s*/i, '').trim() || 'Suplemento', limites: d.limites || {}, alegacoes: d.alegacoes || {} };
  };
  const nomeArq = (tipo, produto) => `${tipo} - ${produto}`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ');
  // dados corretos do produto, calculados pelo sistema, para a IA comparar com o rótulo (sem nome do cliente)
  function fatosSupl({ P, form, produto, limites }) {
    const c = SDOC.calcular(form, limites), F = SUP.FORMAS[form.forma] || {}, un = c.base.unidades || 'unidades', n = v => SDOC.fmtN(v), L = [];
    L.push(`- Produto: ${produto}`, `- Forma: ${P.designacao || (typeof F === 'string' ? F : F.nome || form.forma)}`, `- Grupo populacional: ${c.base.grupo}`, `- Consumo: ${c.base.capsulasPorDose} ${un} por dose, ${c.base.dosesPorDia} dose(s) por dia`);
    if (P.capsPorFrasco) { const np = Number(P.capsPorFrasco) / c.base.capsulasPorDose; L.push(`- Embalagem: ${P.capsPorFrasco} ${un}${np > 0 ? ` (${n(np)} porções por embalagem)` : ''}`); } if (P.pesoLiquido) L.push(`- Peso líquido: ${P.pesoLiquido} g`); if (P.conservacao) L.push(`- Conservação informada: ${P.conservacao}`); if (P.semGluten) L.push('- Declaração prevista: NÃO CONTÉM GLÚTEN');
    L.push('- Ingredientes da fórmula, do maior para o menor: ' + c.ingredientes.slice().sort((a, b) => b.massaMg - a.massaMg).map(i => i.nome).join('; ') + (form.forma === 'capsula' ? `; cápsula (${P.composicaoCapsula || 'composição não informada'})` : ''));
    L.push('- Quantidades por porção (dose):', ...c.totais.map(t => `  · ${t.nome}: ${n(t.porDose)} ${t.un}${t.vd != null ? ` (${Math.round(t.vd)}% VD)` : ''}`));
    const al = [...new Set(c.totais.flatMap(t => N28.alegacoesDe(t.nome).map(a => a.t)))]; L.push(al.length ? '- Alegações autorizadas que podem ser usadas, se a quantidade mínima for atendida:' : '- Alegações autorizadas: nenhuma cadastrada; qualquer alegação de propriedade é ponto de atenção.', ...al.map(a => `  · ${a}`));
    const rc = [...new Set(form.itens.map(x => CONS.melhor(x.materiaPrima || x.ativo || '')).filter(x => x && x.rotulagemExigida).map(x => `${x.nome}: ${x.rotulagem}`))]; L.push(rc.length ? '- Rotulagem complementar exigida:' : '- Rotulagem complementar exigida: nenhuma encontrada na base.', ...rc.map(a => `  · ${a}`));
    return L.join('\n');
  }
  on('POST', '/suplementos/negocios/([A-Za-z]?\\d+)/ia/rotulo', async ([id], _, b, user) => {
    need(ia && ia.pronto(), 'A IA ainda não foi ativada.', 409); const m = await montaSupl(id), it = m.it; let img = b.imagens, arquivo = txt(b.arquivo, 120);
    if (!Array.isArray(img) || !img.length) { const ra = rotuloArq(id); need(ra, 'Escolha o arquivo do rótulo (PDF, PNG ou JPG).'); img = [`data:image/${ra.endsWith('png') ? 'png' : 'jpeg'};base64,${fs.readFileSync(ra).toString('base64')}`]; arquivo = 'rótulo salvo na etapa 4'; }
    const tx = txt(b.texto, 12000), textoExato = tx.length >= 150 ? tx : '';   // texto do próprio PDF; arte em curvas não tem
    const r = await ia.json({ sistema: IAS.SISTEMA, texto: IAS.pedidoRotulo({ produto: m.produto, fatos: fatosSupl(m), textoExato }), modelo: 'bitrix/bitrixgpt-6.0-agent', imagens: validaImagens(img), nome: 'conferencia_rotulo', schema: IAS.SCHEMA_ROTULO, maxTokens: 16000 }), itens = IAS.itensRotulo(r.dados, textoExato);
    const reg = { tipo: 'rotulo', em: agora(), por: quem(user), fonte: `IA do Bitrix24 · ${arquivo || 'rótulo'}`, resposta: txt(r.dados && r.dados.textoLido, 12000), itens, resumo: txt(r.dados && r.dados.resumo, 600), situacao: IA.situacao(itens), revisado: false };
    (it.ia ||= []).push(reg); seErro(it, reg); const q = s => itens.filter(i => i.status === s).length; it.notas.push({ em: agora(), por: quem(user), t: `Rótulo conferido por IA (${arquivo || 'rótulo'}): ${q('erro')} erro(s), ${q('atencao')} ponto(s) de atenção — não substitui a dupla checagem` }); save(); return negocio('suplementos', id);
  });
  const MODELO_IA = 'bitrix/bitrixgpt-6.0-agent';
  // fórmula enviada pelo cliente (PDF, foto, planilha, Word ou texto) → sugestão de tabela; não grava a fórmula
  on('POST', '/suplementos/negocios/([A-Za-z]?\\d+)/ia/formula', async ([id], _, b, user) => {
    need(ia && ia.pronto(), 'A IA ainda não foi ativada.', 409); await negocio('suplementos', id); const arquivo = txt(b.arquivo, 120); let texto = String(b.texto || '').trim().slice(0, 30000);
    if (b.dados) { const buf = Buffer.from(String(b.dados).replace(/^data:[^,]*,/, ''), 'base64'); need(buf.length && buf.length <= 8e6, 'O arquivo passa de 8 MB.'); texto = IAP.textoDoArquivo(arquivo, buf).trim(); need(texto, 'Não encontrei texto neste arquivo.'); }
    const imagens = Array.isArray(b.imagens) && b.imagens.length ? validaImagens(b.imagens) : []; need(texto || imagens.length, 'Escolha o arquivo ou cole o texto da fórmula.');
    const r = await ia.json({ sistema: IAP.SISTEMA_FORMULA, texto: IAP.pedidoFormula(texto), imagens, nome: 'formula', schema: IAP.SCHEMA_FORMULA, modelo: MODELO_IA, maxTokens: 12000 }), x = IAP.montaFormula(r.dados || {}, { textoFonte: texto.length >= 40 || b.colado ? texto : '', atual: b.atual || {} });
    item(id).notas.push({ em: agora(), por: quem(user), t: `Fórmula do cliente lida por IA (${arquivo || 'texto colado'}): ${x.formula.itens.length} item(ns) sugerido(s), a conferir` }); save(); return x;
  });
  // ---------- multas: leitura do auto, plano de ação, defesa e resposta do órgão ----------
  const MID = '/multas/negocios/([A-Za-z]?\\d+)', docMulta = (it, nome) => { if (norm(nome) !== norm(IAM.DEFESA)) return; delete it.segurar; const M = multaDe(it); M.defesaEm ||= hoje(); };
  const itemPlano = (it, pid) => { const x = (multaDe(it).itens || []).find(z => z.id === pid); need(x, 'Item do plano não encontrado.', 404); return x; }, dataOuVazio = (v, r) => { v = txt(v, 10); need(!v || IAM.dataOk(v), `Data inválida em “${r}”.`); return v; };
  const lePlano = (b, x = {}) => { const o = { ...x }; for (const [c, n] of [['texto', 1000], ['norma', 300], ['acao', 1000]]) if (b[c] !== undefined) { const v = txt(b[c], n); if (c === 'acao' && v !== (x.acao || '')) delete o.acaoIa; o[c] = v; } if (b.responsavel !== undefined) o.responsavel = txt(b.responsavel, 120); if (b.prazo !== undefined) o.prazo = dataOuVazio(b.prazo, 'Prazo da ação'); need(txt(o.texto, 5).length >= 3, 'Escreva a irregularidade.'); return o; };
  on('POST', `${MID}/ia/ler-doc`, async ([id], _, b, user) => {   // só devolve sugestões; os campos entram quando a pessoa confirmar
    exigeIa(); await negocio('multas', id); const arquivo = txt(b.arquivo, 120); let texto = String(b.texto || '').trim().slice(0, 60000);
    if (b.dados) { const buf = Buffer.from(String(b.dados).replace(/^data:[^,]*,/, ''), 'base64'); need(buf.length && buf.length <= 8e6, 'O arquivo passa de 8 MB.'); texto = IAP.textoDoArquivo(arquivo, buf).trim(); need(texto, 'Não encontrei texto neste arquivo.'); }
    const imagens = Array.isArray(b.imagens) && b.imagens.length ? validaImagens(b.imagens) : []; need(texto || imagens.length, 'Escolha o arquivo.');
    const x = IAM.montaDoc(await pedeIa('fiscalizacao', IAM.SISTEMA_DOC, IAM.pedidoDoc(texto), IAM.SCHEMA_DOC, imagens, 14000), !imagens.length || texto.length >= 150 ? texto : '', hoje()), it = item(id);
    if (x.tipo !== 'outro') multaDe(it)[x.tipo === 'resposta' ? 'leituraResposta' : 'leitura'] = { em: agora(), por: quem(user), arquivo: arquivo || 'arquivo', dados: x };
    it.notas.push({ em: agora(), por: quem(user), t: `Documento lido por IA (${arquivo || 'arquivo'}, ${{ auto: 'auto de infração', notificacao: 'notificação', resposta: 'resposta do órgão', outro: 'outro documento' }[x.tipo]}): sugestões a conferir` }); save(); return x;
  });
  on('POST', `${MID}/plano`, async ([id], _, b, user) => {
    await negocio('multas', id); const it = item(id), M = multaDe(it), l = (Array.isArray(b.itens) ? b.itens : [b]).filter(z => z && typeof z === 'object').slice(0, 40), ja = new Set(M.itens.map(z => IAM.plano(z.texto))), novos = l.map(z => lePlano(z)).filter(z => { const q = IAM.plano(z.texto); if (ja.has(q)) return false; ja.add(q); return true; });
    need(novos.length, 'Nada novo para incluir: estes itens já estão no plano.'); need(M.itens.length + novos.length <= 60, 'No máximo 60 itens no plano de ação.');
    for (const z of novos) M.itens.push({ id: crypto.randomBytes(4).toString('hex'), texto: z.texto, norma: z.norma || '', acao: z.acao || '', responsavel: z.responsavel || '', prazo: z.prazo || '', feito: false, evidencias: [] });
    it.notas.push({ em: agora(), por: quem(user), t: `Plano de ação: ${novos.length} irregularidade(s) incluída(s)` }); save(); return negocio('multas', id);
  });
  on('PUT', `${MID}/plano/(\\w+)`, async ([id, pid], _, b, user) => {
    await negocio('multas', id); const it = item(id), x = itemPlano(it, pid), n = lePlano(b, x); need(!b.feito || x.feito || n.acao, 'Escreva o que foi feito antes de concluir.'); for (const c of Object.keys(x)) if (!(c in n)) delete x[c]; Object.assign(x, n);
    if (b.feito !== undefined && !!b.feito !== !!x.feito) { x.feito = !!b.feito; if (x.feito) { x.feitoEm = hoje(); x.feitoPor = quem(user); } else { delete x.feitoEm; delete x.feitoPor; } it.notas.push({ em: agora(), por: quem(user), t: `Plano de ação: “${x.texto.slice(0, 120)}” ${x.feito ? 'concluída' : 'reaberta'}` }); }
    save(); return negocio('multas', id);
  });
  const arqEv = (id, e) => path.join(dirImg(id), e.arq);
  on('DELETE', `${MID}/plano/(\\w+)`, async ([id, pid], _, __, user) => { await negocio('multas', id); const it = item(id), x = itemPlano(it, pid); for (const e of x.evidencias || []) fs.rmSync(arqEv(id, e), { force: true }); it.multa.itens = it.multa.itens.filter(z => z !== x); it.notas.push({ em: agora(), por: quem(user), t: `Plano de ação: item excluído (“${x.texto.slice(0, 200)}”)` }); save(); return negocio('multas', id); });
  on('POST', `${MID}/plano/(\\w+)/evidencia`, async ([id, pid], _, b, user) => {
    await negocio('multas', id); const it = item(id), x = itemPlano(it, pid), buf = Buffer.from(String((b && b.dados) || '').replace(/^data:[^,]*,/, ''), 'base64'); need(buf.length && buf.length <= 8e6, 'O arquivo passa de 8 MB.');
    const ini = buf.slice(0, 8).toString('latin1'), ext = ini.startsWith('%PDF-') ? 'pdf' : ini.startsWith('\x89PNG') ? 'png' : ini.startsWith('\xff\xd8\xff') ? 'jpg' : ''; need(ext, 'Use foto JPG ou PNG, ou um PDF.'); need(it.multa.itens.reduce((q, z) => q + (z.evidencias || []).length, 0) < 60, 'No máximo 60 evidências por cartão.');
    const aid = crypto.randomBytes(5).toString('hex'), e = { aid, nome: txt(b.arquivo, 100) || `evidência.${ext}`, arq: `ev-${aid}.${ext}`, em: agora(), por: quem(user) }; fs.mkdirSync(dirImg(id), { recursive: true }); fs.writeFileSync(arqEv(id, e), buf); (x.evidencias ||= []).push(e);
    it.notas.push({ em: agora(), por: quem(user), t: `Evidência anexada (${e.nome}) em “${x.texto.slice(0, 100)}”` }); save(); return negocio('multas', id);
  });
  const evDe = (it, aid) => { for (const x of multaDe(it).itens) { const e = (x.evidencias || []).find(z => z.aid === aid); if (e) return [x, e]; } throw bad('Evidência não encontrada.', 404); };
  on('GET', `${MID}/evidencia/(\\w+)`, async ([id, aid]) => { await negocio('multas', id); const [, e] = evDe(item(id), aid), f = arqEv(id, e); need(fs.existsSync(f), 'Arquivo não encontrado.', 404); const ext = e.arq.split('.').pop(); return { nome: e.nome.replace(/[\\/:*?"<>|]/g, '-').replace(/\.(pdf|png|jpe?g)$/i, '') + '.' + ext, mime: { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg' }[ext], dados: fs.readFileSync(f).toString('base64') }; });
  on('DELETE', `${MID}/evidencia/(\\w+)`, async ([id, aid], _, __, user) => { await negocio('multas', id); const it = item(id), [x, e] = evDe(it, aid); fs.rmSync(arqEv(id, e), { force: true }); x.evidencias = x.evidencias.filter(z => z !== e); it.notas.push({ em: agora(), por: quem(user), t: `Evidência excluída: ${e.nome}` }); save(); return negocio('multas', id); });
  on('POST', `${MID}/ia/plano`, async ([id], _, b, user) => {   // só escreve onde a ação está vazia
    exigeIa(); await negocio('multas', id); const it = item(id), l = multaDe(it).itens.filter(x => !x.acao).slice(0, 30); need(l.length, 'Todas as irregularidades já têm ação.', 409);
    const a = IAM.montaAcoes(await pedeIa('plano', IAM.SISTEMA_ACOES, IAM.pedidoAcoes(l), IAM.SCHEMA_ACOES), l); let n = 0; l.forEach((x, i) => { if (a[i] && !x.acao) { x.acao = a[i]; x.acaoIa = true; n++; } }); need(n, 'A IA não devolveu sugestões. Tente de novo.', 502);
    it.notas.push({ em: agora(), por: quem(user), t: `Plano de ação: ${n} ação(ões) sugerida(s) pela IA, a revisar` }); save(); return negocio('multas', id);
  });
  on('POST', `${MID}/ia/defesa`, async ([id], _, b, user) => {
    const n = await negocio('multas', id), it = item(id), M = multaDe(it), emp = n.empresaId ? await bx.porId(n.empresaId).catch(() => null) : null; if (b.argumentos !== undefined) { M.argumentos = String(b.argumentos || '').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, 6000); save(); } need(!estadoMulta(id).falta.length || (it.campos || {}).numeroAuto, 'Informe os dados do auto antes de escrever a defesa.', 409);
    const X = { titulo: n.titulo, empresa: emp, campos: it.campos || {}, prazo: n.prazo, itens: M.itens, argumentos: M.argumentos || '', leitura: (M.leitura || {}).dados, hoje: hoje() }, fatos = IAM.fatosDef(X); let r = null, aviso = '';
    if (ia && ia.pronto()) try { r = await pedeIa('defesa', IAM.SISTEMA_DEF, IAM.pedidoDef(fatos), IAM.SCHEMA_DEF, [], 16000); } catch (e) { aviso = `Usei o texto padrão: ${e.message}`; } else aviso = 'Texto padrão: a IA não está ativada.';
    const y = IAM.montaDef(r, fatos, X), c = X.campos, ident = [['Autuada', (emp && (emp.razao || emp.nome)) || (X.leitura || {}).autuado || ''], ['CNPJ', (emp && emp.cnpj) || (X.leitura || {}).cnpj || ''], ['Órgão', c.orgao], ['Auto / notificação', c.numeroAuto], ['Processo', (X.leitura || {}).processo || ''], ['Ciência', c.dataCiencia ? IAM.br(c.dataCiencia) : ''], ['Prazo da defesa', n.prazo ? IAM.br(n.prazo) : '']];
    const buf = require('./dossieDocx').gerar({ rascunho: true, nomeDoc: 'Defesa administrativa', quem: 'O responsável técnico ou o advogado', assina: 'Assinatura', semIa: !r, titulo: n.titulo, geradoEm: agora(), identificacao: ident, secoes: y.secoes, lacunas: y.lacunas });
    M.defesa = { em: agora(), por: quem(user) }; it.notas.push({ em: agora(), por: quem(user), t: `Rascunho da defesa gerado${r ? ' com IA' : ' (texto padrão)'}, a revisar e assinar` }); save();
    return { nome: `Defesa - ${n.titulo}`.replace(/[\\/:*?"<>|]/g, '-').slice(0, 100) + '.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', dados: buf.toString('base64'), aviso, lacunas: y.lacunas, conferir: y.secoes.flatMap(z => z.paragrafos).filter(z => z.alerta).length };
  });
  const pendMulta = async id => { const n = await negocio('multas', id), it = item(id); return { it, produto: n.titulo, itens: IAM.pendencias({ campos: it.campos, itens: multaDe(it).itens, temAuto: temAuto(it), prazo: n.prazo }) }; };
  on('GET', `${MID}/pendencias`, async ([id]) => ({ itens: (await pendMulta(id)).itens }));
  on('POST', `${MID}/ia/pendencias`, async ([id], _, b, user) => escrevePend(await pendMulta(id), b, user, 'defesa'));
  on('POST', `${MID}/resposta`, async ([id], _, b, user) => {
    const n = await negocio('multas', id), it = item(id), M = multaDe(it), x = d.locais[String(id)], e = estadoMulta(id); need(IAM.RESULTADOS[b.resultado], 'Escolha o resultado.'); need(!M.resposta, 'Já existe uma resposta registrada. Desfaça antes de registrar outra.', 409); need(!['S', 'F'].includes((FUNIS.multas.etapas.find(z => z.id === n.etapa) || {}).semantica), 'Este cartão já está encerrado.', 409);
    need(e.temDefesa || e.semDefesa, `Anexe “${IAM.DEFESA}” antes de registrar a resposta (ou marque que não vai haver defesa).`, 409);
    const ciencia = dataOuVazio(b.ciencia, 'Data da resposta'), dias = Number(b.dias) || 0; need(ciencia && ciencia <= hoje(), 'Informe a data em que a resposta foi recebida (não pode ser no futuro).'); if (b.resultado !== 'aceita') need(Number.isInteger(dias) && dias >= 1 && dias <= 365, 'Informe quantos dias o órgão deu (1 a 365).');
    const prazo = b.resultado === 'aceita' ? '' : somaDias(ciencia, dias); M.resposta = { em: agora(), por: quem(user), resultado: b.resultado, ciencia, dias: prazo ? dias : 0, prazo, obs: txt(b.obs, 1000), prazoAnterior: x.prazo || '' }; if (prazo) x.prazo = prazo;
    it.notas.push({ em: agora(), por: quem(user), t: `Resposta do órgão: ${IAM.RESULTADOS[b.resultado]}${prazo ? `. Novo prazo: ${IAM.br(prazo)} (${dias} dias)` : ''}` }); save(); await espelhar('multas', id); return negocio('multas', id);
  });
  on('POST', `${MID}/resposta/saida`, async ([id], _, b, user) => {   // o que foi feito com a resposta: recurso reabre a espera; pagamento ou cumprimento encerra
    await negocio('multas', id); const it = item(id), M = multaDe(it), R = M.resposta; need(R && R.resultado !== 'aceita' && !R.saida, 'Não há resposta em aberto.', 409); need(IAM.SAIDAS[b.saida], 'Escolha o que foi feito.');
    R.saida = b.saida; R.saidaEm = agora(); R.saidaPor = quem(user); if (b.saida === 'recurso') { (M.respostas ||= []).push(R); M.resposta = null; M.recursoEm = hoje(); }
    it.notas.push({ em: agora(), por: quem(user), t: `Resposta do órgão: ${IAM.SAIDAS[b.saida]}` }); save(); return negocio('multas', id);
  });
  on('DELETE', `${MID}/resposta`, async ([id], _, __, user) => { await negocio('multas', id); const it = item(id), M = multaDe(it), x = d.locais[String(id)]; need(M.resposta, 'Não há resposta registrada.', 404); if (M.resposta.prazo && x.prazo === M.resposta.prazo) x.prazo = M.resposta.prazoAnterior; it.notas.push({ em: agora(), por: quem(user), t: `Registro da resposta do órgão desfeito (${IAM.RESULTADOS[M.resposta.resultado]})` }); M.resposta = null; save(); await espelhar('multas', id); return negocio('multas', id); });
  // ---------- rotulagem: leitura da arte, relatório de adequação e comparação (lib/iaRotulagem.js) ----------
  const RID = '/rotulagem/negocios/([A-Za-z]?\\d+)';
  const estadoRot = it => { const l = rotulosLidos(it), u = l.at(-1), R = it.relatorio, V = it.versoes; return { lidos: l.length, ultima: u ? u.em : '', erros: u ? u.itens.filter(i => i.status === 'erro').length : 0, apontamentos: u ? u.itens.filter(i => i.status !== 'ok').length : 0, relatorio: R || null, relAntigo: !!(R && u && R.rotEm !== u.em), versoes: V && u && V.rotEm === u.em ? V : null, comparavel: !!(u && basesRot(it)) }; };
  // com o que comparar a última arte: a que deu origem ao relatório ou, sem relatório, a leitura anterior
  const basesRot = it => { const l = rotulosLidos(it), u = l.at(-1), R = it.relatorio, a = (R && l.find(x => x.em === R.rotEm && x !== u)) || l.at(-2); if (!u || !a) return null; const pedidos = R && R.rotEm === a.em ? R.itens.filter(i => i.incluir) : a.itens.filter(i => i.status === 'erro').map(i => ({ n: i.n, t: IAR.semBase(i.t), problema: i.nota, correcao: i.nota, novo: '' })); return { a, u, pedidos }; };
  async function fatosRot(id) {
    const it = item(id), c = it.campos || {}, dados = await dadosDoCliente(id, 'rotulagem'), L = dados.map(x => `- ${x.rotulo}: ${x.valor}`); for (const f of cfg('rotulagem').campos) if (c[f.k] && f.k !== 'versaoAprovada') L.push(`- ${f.rotulo}: ${c[f.k]}`); if (it.calculo) L.push('- Cálculo da tabela feito pela equipe (vale mais que o do rótulo):', it.calculo.texto); return L.join('\n');
  }
  on('POST', `${RID}/ia/rotulo`, async ([id], _, b, user) => {
    exigeIa(); const n = await negocio('rotulagem', id), it = item(id), arquivo = txt(b.arquivo, 120), tx = String(b.texto || '').trim().slice(0, 15000), textoExato = tx.length >= 150 ? tx : '', imagens = validaImagens(b.imagens);
    const r = await pedeIa('conferencia_rotulo', IAR.SISTEMA, IAR.pedidoRotulo({ produto: n.titulo, fatos: await fatosRot(id), textoExato }), IAR.SCHEMA_ROTULO, imagens, 20000);
    const itens = IAR.itensRotulo(r, { textoExato, ingredientes: (it.dados || {})['ingredientes e quantidades (g)'], frontal: (it.campos || {}).frontal, temCalculo: !!it.calculo }), q = z => itens.filter(i => i.status === z).length;
    (it.ia ||= []).push({ tipo: 'rotulo', em: agora(), por: quem(user), fonte: `IA do Bitrix24 · ${arquivo || 'arte'}`, resposta: txt(r.textoLido, 15000) || textoExato, itens, resumo: txt(r.resumo, 600), situacao: IA.situacao(itens), revisado: false });
    it.notas.push({ em: agora(), por: quem(user), t: `Arte conferida por IA (${arquivo || 'arte'}): ${q('erro')} erro(s), ${q('atencao')} ponto(s) de atenção — não substitui a dupla checagem` }); save(); return negocio('rotulagem', id);
  });
  on('POST', `${RID}/ia/relatorio`, async ([id], _, b, user) => {
    exigeIa(); await negocio('rotulagem', id); const it = item(id), u = rotulosLidos(it).at(-1); need(u, 'Confira a arte com IA antes.', 409); const itens = u.itens.filter(i => i.status !== 'ok'); need(itens.length, 'A última conferência não tem nada a corrigir.', 409);
    const fatos = await fatosRot(id), r = await pedeIa('relatorio', IAR.SISTEMA_REL, IAR.pedidoRel(itens, fatos, u.resposta), IAR.SCHEMA_REL, [], 16000);
    it.relatorio = { em: agora(), por: quem(user), rotEm: u.em, itens: IAR.montaRel(r, itens, fatos, u.resposta) }; it.notas.push({ em: agora(), por: quem(user), t: `Relatório de adequação escrito com IA (${itens.length} apontamento(s)), a revisar` }); save(); return negocio('rotulagem', id);
  });
  on('PUT', `${RID}/relatorio`, async ([id], _, b, user) => {   // o que a pessoa revisou vale mais que o texto da IA
    await negocio('rotulagem', id); const it = item(id), u = rotulosLidos(it).at(-1), R = (it.relatorio ||= { em: agora(), por: quem(user), rotEm: u ? u.em : '', itens: [] }), tx = v => String(v || '').replace(/\r/g, '').trim();
    for (const x of (Array.isArray(b.itens) ? b.itens : []).filter(z => z && typeof z === 'object').slice(0, 80)) { const i = R.itens.find(z => z.n === Number(x.n)); if (!i) continue; const n = { incluir: x.incluir !== false, problema: tx(x.problema).slice(0, 1000), correcao: tx(x.correcao).slice(0, 1000), novo: tx(x.novo).slice(0, 1500) }; if (['problema', 'correcao', 'novo'].some(c => n[c] !== (i[c] || ''))) i.conferir = ''; Object.assign(i, n); }
    if (b.extra && tx(b.extra.problema)) { need(R.itens.length < 60, 'No máximo 60 itens no relatório.'); R.itens.push({ n: Math.max(100, ...R.itens.map(i => i.n)) + 1, t: 'Incluído pela equipe', base: txt(b.extra.base, 200), status: 'erro', incluir: true, problema: tx(b.extra.problema).slice(0, 1000), correcao: tx(b.extra.correcao).slice(0, 1000), novo: '', conferir: '' }); }
    R.revisadoEm = agora(); R.revisadoPor = quem(user); save(); return negocio('rotulagem', id);
  });
  on('POST', `${RID}/relatorio/doc`, async ([id], _, b, user) => {
    const n = await negocio('rotulagem', id), it = item(id), R = it.relatorio, l = R ? R.itens.filter(i => i.incluir) : [], final = !!b.revisado; need(l.length, 'O relatório não tem nenhum item incluído.', 409); if (final) need(l.every(i => i.problema && i.correcao), 'Há item sem problema ou sem correção escrita. Complete antes de gerar a versão final.', 409);
    const emp = n.empresaId ? await bx.porId(n.empresaId).catch(() => null) : null, c = it.campos || {};
    const secoes = [{ titulo: 'O que corrigir no rótulo', paragrafos: [{ t: 'Peça ao designer que faça todas as correções abaixo e envie a nova arte para conferência. O rótulo só é aprovado sem pendências.' }, ...l.filter(i => i.conferir).map(i => ({ t: `Item ${l.indexOf(i) + 1}.`, alerta: i.conferir }))].filter(p => !final || !p.alerta), tabelas: [{ cab: ['Nº', 'O que está errado', 'O que corrigir', 'Base legal'], w: [500, 3500, 3900, 1800], dados: l.map((i, z) => [z + 1, i.problema, IAR.textoRel(i), i.base]) }] }]; if (it.calculo) secoes.push({ titulo: 'Conferência numérica da tabela nutricional', paragrafos: String(it.calculo.texto).split('\n').filter(z => z.trim()).map(t => ({ t: t.trim() })) });
    const buf = require('./dossieDocx').gerar({ rascunho: true, final, nomeDoc: 'Relatório de adequação de rotulagem', quem: 'A equipe técnica', assina: 'Responsável pela análise', titulo: n.titulo, geradoEm: agora(), identificacao: [['Produto', n.titulo], ['Cliente', emp ? emp.razao || emp.nome : ''], ['Enquadramento', c.enquadramento || ''], ...(c.norma ? [['Norma específica', c.norma]] : []), ['Rotulagem frontal', c.frontal || '']].filter(z => !final || z[1]), secoes, lacunas: R.itens.filter(i => !i.incluir).map(i => `Não incluído: ${i.t}`) });
    it.notas.push({ em: agora(), por: quem(user), t: final ? `Relatório de adequação gerado em Word, revisado por ${quem(user)} (${l.length} item(ns))` : 'Rascunho do relatório de adequação gerado em Word' }); save();
    return { nome: `Relatório de adequação - ${n.titulo}`.replace(/[\\/:*?"<>|]/g, '-').slice(0, 110) + (final ? '' : ' (rascunho)') + '.docx', mime: TIPOS_ANEXO.docx, dados: buf.toString('base64') };
  });
  on('POST', `${RID}/ia/versoes`, async ([id], _, b, user) => {
    exigeIa(); await negocio('rotulagem', id); const it = item(id), B0 = basesRot(it); need(B0, 'Confira a arte corrigida com IA antes de comparar.', 409);
    const r = await pedeIa('versoes', IAR.SISTEMA_VER, IAR.pedidoVer(B0.a.resposta, B0.u.resposta, B0.pedidos), IAR.SCHEMA_VER); it.versoes = { em: agora(), por: quem(user), rotEm: B0.u.em, deEm: B0.a.em, ...IAR.montaVer(r, B0.a, B0.u, B0.pedidos) }; const V = it.versoes;
    it.notas.push({ em: agora(), por: quem(user), t: `Arte nova comparada: ${V.resolvidos.length} resolvida(s), ${V.faltam.length} pendente(s), ${V.conferir.length} a conferir, ${V.novos.length} erro(s) novo(s), ${V.mudancas.filter(m => !m.n).length} mudança(s) sem pedido` }); save(); return negocio('rotulagem', id);
  });
  const pendRot = async id => { const n = await negocio('rotulagem', id), it = item(id), e = estadoRot(it), dados = Object.fromEntries((await dadosDoCliente(id, 'rotulagem')).map(x => [String(x.rotulo).toLowerCase(), x.valor])); return { it, produto: n.titulo, itens: IAR.pendencias({ dados, relatorio: e.relatorio, versoes: e.versoes }) }; };
  on('GET', `${RID}/pendencias`, async ([id]) => ({ itens: (await pendRot(id)).itens }));
  on('POST', `${RID}/ia/pendencias`, async ([id], _, b, user) => escrevePend(await pendRot(id), b, user, 'rotulagem'));
  // ---------- solicitações: triagem por IA e criação do cartão do serviço (lib/iaSolic.js) ----------
  const SOL = '/solicitacoes/negocios/(\\d+)', AREA_PROC = { tabelas: 'fichas' };
  on('POST', `${SOL}/ia/ler-doc`, async ([id], _, b, user) => {
    exigeIa(); const n = await negocio('solicitacoes', id), it = item(id); let texto = String(b.texto || '').trim().slice(0, 20000); if (b.dados) { const buf = Buffer.from(String(b.dados).replace(/^data:[^,]*,/, ''), 'base64'); need(buf.length && buf.length <= 8e6, 'O arquivo passa de 8 MB.'); texto = IAP.textoDoArquivo(txt(b.arquivo, 120), buf).trim(); }
    const imagens = Array.isArray(b.imagens) && b.imagens.length ? validaImagens(b.imagens) : undefined, de = it.de || (/^De: (.*)$/m.exec(n.comentarios) || [])[1] || ''; need(n.comentarios || texto || imagens || (it.links || []).length || n.titulo, 'Não há texto para ler.'); await triar(id, n.titulo, n.comentarios, de, quem(user), { texto, imagens }); return negocio('solicitacoes', id);
  });
  on('POST', `${SOL}/encaminhar`, async ([id], _, b, user) => {
    const n = await negocio('solicitacoes', id), it = item(id), k = String(b.servico || ''); need(!it.encaminhado, `Esta solicitação já virou o cartão ${it.encaminhado ? it.encaminhado.id : ''}.`, 409); need(IAT.CRIA.includes(k), 'Escolha um serviço que tenha cartão próprio.'); need(!user || user.perfil === 'admin' || !Array.isArray(user.areas) || user.areas.includes(AREA_PROC[k] || k), 'Você não tem acesso a esse processo.', 403);
    it.encaminhado = { processo: k, id: '', em: agora(), por: quem(user) };   // trava dois cliques seguidos
    let novo; try { novo = await criarDeal(k, { titulo: b.titulo, empresaId: b.empresaId, responsavel: b.responsavel || n.responsavel, prazo: b.prazo, prioridade: b.prioridade, bkn: it.bkn, via: 'cliente', comentarios: `Origem: solicitação #${id} (${n.titulo}).\n\n${n.comentarios}` }, 'solicitacao'); } catch (e) { it.encaminhado = null; throw e; }
    const x = item(novo); let q = 0; for (const l of (it.links || []).filter(z => z.arq)) { const f = path.join(dirImg(id), l.arq); if (!fs.existsSync(f)) continue; const aid = crypto.randomBytes(5).toString('hex'), arq = `link-${aid}.${l.tipo || 'pdf'}`; fs.mkdirSync(dirImg(novo), { recursive: true }); fs.copyFileSync(f, path.join(dirImg(novo), arq)); (x.links ||= []).push({ ...l, url: 'arquivo:' + aid, arq, aid }); q++; } if (['alta', 'normal', 'baixa'].includes(b.prioridade)) x.prioridade = b.prioridade;
    x.notas.push({ em: agora(), por: quem(user), t: `Criado a partir da solicitação #${id}${q ? `, com ${q} anexo(s)` : ''}` }); it.encaminhado.id = novo; it.notas.push({ em: agora(), por: quem(user), t: `Cartão ${novo} criado em ${FUNIS[k].nome}` }); const c = it.checklist.find(z => /classificado/.test(z.t)); if (c && !c.ok) Object.assign(c, { ok: true, por: quem(user), em: agora() }); save(); return negocio('solicitacoes', id);
  });
  // ---------- leituras e textos por IA (lib/iaDocs.js) ----------
  const exigeIa = () => need(ia && ia.pronto(), 'A IA ainda não foi ativada.', 409), rotulosLidos = it => (it.ia || []).filter(x => x.tipo === 'rotulo' && x.resposta), produtoDe = id => (item(id).producao || {}).produto || (d.locais[String(id)] || {}).titulo || '';
  const pedeIa = async (nome, sistema, texto, schema, imagens = [], maxTokens = 12000) => (await ia.json({ sistema, texto, imagens, nome, schema, modelo: MODELO_IA, maxTokens })).dados || {};
  // e-mail, PDF, Word ou foto do cliente → respostas sugeridas; nada é gravado até a pessoa salvar o questionário
  on('POST', '/suplementos/negocios/([A-Za-z]?\\d+)/ia/ler-pedido', async ([id], _, b, user) => {
    exigeIa(); await negocio('suplementos', id); const arquivo = txt(b.arquivo, 120), colado = String(b.colado || '').trim().slice(0, 30000); let texto = String(b.texto || '').trim().slice(0, 30000);
    if (b.dados) { const buf = Buffer.from(String(b.dados).replace(/^data:[^,]*,/, ''), 'base64'); need(buf.length && buf.length <= 8e6, 'O arquivo passa de 8 MB.'); texto = IAP.textoDoArquivo(arquivo, buf).trim(); need(texto, 'Não encontrei texto neste arquivo.'); }
    const imagens = Array.isArray(b.imagens) && b.imagens.length ? validaImagens(b.imagens) : [], tudo = [colado, texto].filter(Boolean).join('\n\n'); need(tudo || imagens.length, 'Escolha o arquivo ou cole o texto do cliente.');
    const campos = camposDe('suplementos'), x = IAD.montaPedido(await pedeIa('pedido', IAD.SISTEMA_PEDIDO, IAD.pedidoPedido(campos, tudo), IAD.SCHEMA_PEDIDO, imagens), campos, !imagens.length || texto.length >= 150 ? tudo : '');
    item(id).notas.push({ em: agora(), por: quem(user), t: `Pedido do cliente lido por IA (${arquivo || 'texto colado'}): ${x.respostas.length} resposta(s) sugerida(s), a conferir` }); save(); return x;
  });
  // leitura do PDF anexado no cartão: fica presa ao arquivo; se ele for trocado, a leitura antiga deixa de aparecer
  const TIPO_DOC = nome => (['Relatório / dossiê', 'Resultado do estudo de estabilidade'].some(x => norm(x) === norm(nome)) ? 'estab' : norm(nome) === norm('Comprovante do protocolo') ? 'prot' : '');
  function leiturasDe(id) {
    const it = item(id), L = it.leituras || {}, P = it.producao || {}; return (it.links || []).filter(l => l.aid && L[l.aid]).map(l => { const x = L[l.aid], e = x.tipo === 'estab', ef = e ? producaoEf(id) : P;
      return { aid: l.aid, nome: l.nome, tipo: x.tipo, em: x.em, por: x.por, dados: x.dados, itens: e ? IAD.confereEstab(x.dados, { produto: produtoDe(id), fabricacao: ef.fabricacao, validade: ef.validade }) : IAD.confereProt(x.dados, { informado: (it.campos || {}).protocoloSolicita, produto: produtoDe(id), cnpj: (P.origem || {}).cnpj }) }; });
  }
  on('POST', '/suplementos/negocios/([A-Za-z]?\\d+)/ia/ler-doc', async ([id], _, b, user) => {
    exigeIa(); await negocio('suplementos', id); const it = item(id), l = (it.links || []).find(x => x.aid && x.aid === b.aid), tipo = l && TIPO_DOC(l.nome); need(tipo, 'Anexe o PDF no cartão antes de ler.');
    const texto = String(b.texto || '').trim().slice(0, 60000), imagens = validaImagens(b.imagens), fonte = texto.length >= 150 ? texto : '', e = tipo === 'estab';
    const r = await pedeIa(e ? 'estabilidade' : 'comprovante', e ? IAD.SISTEMA_ESTAB : IAD.SISTEMA_PROT, (e ? IAD.pedidoEstab : IAD.pedidoProt)(fonte), e ? IAD.SCHEMA_ESTAB : IAD.SCHEMA_PROT, imagens);
    need((it.links || []).some(x => x.aid === l.aid), 'O arquivo foi removido durante a leitura.', 409); (it.leituras ||= {})[l.aid] = { tipo, em: agora(), por: quem(user), dados: e ? IAD.dadosEstab(r, fonte) : IAD.dadosProt(r, fonte) };
    const x = leiturasDe(id).find(z => z.aid === l.aid), er = x.itens.filter(i => i.status === 'erro').length; it.notas.push({ em: agora(), por: quem(user), t: `“${l.nome}” lido por IA: ${er} erro(s), ${x.itens.filter(i => i.status === 'atencao').length} ponto(s) de atenção` }); if (e && er) anulaAprov(it, 'a leitura da estabilidade apontou erro', 'Leitura da estabilidade apontou erro'); save(); return negocio('suplementos', id);
  });
  on('POST', '/suplementos/negocios/([A-Za-z]?\\d+)/ia/correcao', async ([id], _, b, user) => {
    exigeIa(); const m = await montaSupl(id), it = m.it, rot = rotulosLidos(it).at(-1); need(rot, 'Confira o rótulo com IA antes.', 409); const itens = rot.itens.filter(i => i.status === 'erro'); need(itens.length, 'A última conferência não tem erro a corrigir.', 409);
    const fatos = fatosSupl(m), al = [...new Set(SDOC.calcular(m.form, m.limites).totais.flatMap(z => N28.alegacoesDe(z.nome).map(a => a.t)))], r = await pedeIa('correcao', IAD.SISTEMA_CORR, IAD.pedidoCorr(itens, fatos, rot.resposta), IAD.SCHEMA_CORR);
    it.correcao = { em: agora(), por: quem(user), rotEm: rot.em, itens: IAD.montaCorr(r, itens, fatos, rot.resposta, al) }; it.notas.push({ em: agora(), por: quem(user), t: `Texto corrigido do rótulo escrito com IA (${itens.length} item(ns)), a revisar` }); save(); return negocio('suplementos', id);
  });
  on('POST', '/suplementos/negocios/([A-Za-z]?\\d+)/ia/versoes', async ([id], _, b, user) => {
    exigeIa(); await negocio('suplementos', id); const it = item(id), l = rotulosLidos(it); need(l.length >= 2, 'Confira duas versões do rótulo com IA antes de comparar.', 409); const [a, n] = l.slice(-2);
    const r = await pedeIa('versoes', IAD.SISTEMA_VER, IAD.pedidoVer(a.resposta, n.resposta), IAD.SCHEMA_VER); it.versoes = { em: agora(), por: quem(user), rotEm: n.em, deEm: a.em, ...IAD.montaVer(r, a, n) }; it.notas.push({ em: agora(), por: quem(user), t: `Versões do rótulo comparadas: ${it.versoes.corrigidos.length} corrigido(s), ${it.versoes.persistem.length} pendente(s), ${it.versoes.novos.length} erro(s) novo(s)` }); save(); return negocio('suplementos', id);
  });
  on('POST', '/suplementos/negocios/([A-Za-z]?\\d+)/ia/dossie', async ([id], _, b, user) => {
    exigeIa(); const m = await montaSupl(id), { it, P, form } = m, c = SDOC.calcular(form, m.limites), n = v => SDOC.fmtN(v), un = c.base.unidade || 'unidade', art = (it.artigos || []).map(a => ({ ...a, nota: ((d.artigos || []).find(z => z.id === a.id) || {}).nota || '' }));
    const lim = z => (z.limite ? [z.limite.min != null && `mínimo ${n(z.limite.min)}`, z.limite.max != null && `máximo ${n(z.limite.max)}`].filter(Boolean).join(', ') + ` ${z.limite.un || z.un}` : 'sem limite encontrado na base'), ST = { ACIMA: 'acima do máximo', ABAIXO: 'abaixo do mínimo', NA: 'não autorizado para o grupo' }, sit = z => ST[z.status] || (z.limite ? 'dentro do limite' : 'conferir na norma'), est = leiturasDe(id).filter(x => x.tipo === 'estab');
    const fatos = [fatosSupl(m), '- Quantidade diária e limites (IN 28/2018):', ...c.totais.map(z => `  · ${z.nome}: ${n(z.porDia)} ${z.un} por dia; ${lim(z)}; ${sit(z)}`), `- Documentação de estabilidade: ${(it.campos || {}).estabilidade || 'não escolhida'}`, ...est.map(x => `  · ${x.nome}: ${[x.dados.validadeMeses && `conclui ${n(x.dados.validadeMeses)} meses`, x.dados.condicoes, x.dados.meses && `${n(x.dados.meses)} meses com resultado`, ...x.itens.filter(i => i.status !== 'ok').map(i => `${i.t}: ${i.nota}`)].filter(Boolean).join('; ')}`), `- Fabricação e validade do lote: ${[P.fabricacao, P.validade].map(z => String(z || 'não informada').split('-').reverse().join('/')).join(' a ')}`, '- Artigos anexados:', ...(art.length ? art.map((a, i) => `  [${i + 1}] ${a.ingrediente}: ${a.titulo}${a.ano ? ` (${a.ano})` : ''}. Observação da equipe: ${a.nota || 'nenhuma'}`) : ['  nenhum'])].join('\n');
    const x = IAD.montaDos(await pedeIa('dossie', IAD.SISTEMA_DOS, IAD.pedidoDos(fatos), IAD.SCHEMA_DOS, [], 16000), fatos, art.length);
    x.secoes[0].tabelas = [{ cab: ['Matéria-prima', `Massa por ${un} (mg)`], w: [6700, 3000], dados: c.ingredientes.map(i => [i.nome, n(i.massaMg)]) }]; x.secoes[2].tabelas = [{ cab: ['Ativo', 'Por dia', 'Limite (IN 28/2018)', 'Situação'], w: [2900, 1700, 3000, 2100], dados: c.totais.map(z => [z.nome, `${n(z.porDia)} ${z.un}`, lim(z), sit(z)]) }];
    const buf = require('./dossieDocx').gerar({ rascunho: true, titulo: m.produto, geradoEm: agora(), identificacao: [['Produto', m.produto], ['Empresa', P.empresa || m.n.empresaNome || (P.origem || {}).nome || ''], ['Grupo', c.base.grupo], ['Consumo', `${c.base.capsulasPorDose} ${c.base.unidades || 'unidades'} por dose, ${c.base.dosesPorDia} dose(s) por dia`]], secoes: x.secoes, artigos: art, lacunas: x.lacunas });
    it.notas.push({ em: agora(), por: quem(user), t: 'Rascunho do dossiê técnico gerado com IA (para revisão do responsável técnico)' }); save(); return { nome: `${nomeArq('Dossiê técnico (rascunho)', m.produto)}.docx`, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', dados: buf.toString('base64'), conferir: x.secoes.flatMap(z => z.paragrafos).filter(p => p.alerta).length, lacunas: x.lacunas };
  });
  // conferência entre documentos: datas, números e limites por regra; textos pela IA (se estiver ativada)
  on('POST', '/suplementos/negocios/([A-Za-z]?\\d+)/ia/cruzada', async ([id], _, b, user) => {
    const m = await montaSupl(id), it = m.it, itens = IAP.confereRegras({ form: m.form, P: m.P, it, calc: SDOC.calcular(m.form, m.limites), hoje: hoje(), difTeor }); let resumo = '', fonte = 'Regras do sistema';
    const rot = IAP.ultimoRotulo(it), q = Object.entries(it.dados || {}).filter(([, v]) => txt(v, 1500)).map(([c, v]) => `- ${c}: ${txt(v, 1500)}`).join('\n'), F = { 'CADASTRO E CÁLCULO': fatosSupl(m) + (m.P.origem && m.P.origem.nome ? `\n- Fabricante/origem: ${m.P.origem.nome}` : '') };
    if (q) F['QUESTIONÁRIO DO CLIENTE'] = q; if (rot && rot.tipo === 'rotulo' && rot.resposta) F['RÓTULO'] = rot.resposta; const usados = new Set(m.form.itens.map(x => SDOC.chave(x.materiaPrima || x.ativo))); for (const l of (it.laudosLidos || []).filter(x => !x.materiaPrima || usados.has(SDOC.chave(x.materiaPrima))).slice(-12)) F[`LAUDO ${l.materiaPrima || l.arquivo}`] = l.texto;
    if (Object.keys(F).length < 2) resumo = 'Só foram conferidos datas, números e limites: para comparar os textos, confira o rótulo com IA, leia os laudos ou preencha o questionário.';
    else if (!(ia && ia.pronto())) resumo = 'Só foram conferidos datas, números e limites: a comparação dos textos depende da IA, que não está ativada.';
    else try { const r = await ia.json({ sistema: IAP.SISTEMA_CRUZ, texto: IAP.pedidoCruz(F), nome: 'conferencia_documentos', schema: IAP.SCHEMA_CRUZ, modelo: MODELO_IA, maxTokens: 12000 }), x = IAP.itensCruz(r.dados, F); itens.push(...x.itens.map(i => ({ ...i, fonteIa: true }))); fonte = `Regras do sistema e IA · comparados: ${Object.keys(F).map(z => z.toLowerCase()).join(', ')}`; resumo = `${txt(r.dados && r.dados.resumo, 500)}${x.sem.length ? ` Sem dados suficientes para comparar: ${x.sem.join('; ')}.` : ''}`; }
    catch (e) { resumo = `Só foram conferidos datas, números e limites. A comparação dos textos falhou: ${e.message}`; }
    itens.forEach((i, z) => { i.n = z + 1; }); (it.ia ||= []).push({ tipo: 'cruzada', em: agora(), por: quem(user), fonte: txt(fonte, 400), resposta: '', itens, resumo, situacao: IA.situacao(itens), revisado: false }); seErro(it, it.ia.at(-1));
    const c = s => itens.filter(i => i.status === s).length; it.notas.push({ em: agora(), por: quem(user), t: `Conferência entre documentos: ${c('erro')} erro(s), ${c('atencao')} ponto(s) de atenção — não substitui a dupla checagem` }); save(); return negocio('suplementos', id);
  });
  // ---------- fichas: leitura de documentos por IA, conferência, pendências e ficha de preparo ----------
  const FID = '/fichas/negocios/([A-Za-z]?\\d+)';
  on('POST', `${FID}/ia/ler-doc`, async ([id], _, b, user) => {   // só devolve sugestões; nada entra na ficha sem a pessoa conferir e gerar
    exigeIa(); await negocio('fichas', id); const arquivo = txt(b.arquivo, 120), colado = String(b.colado || '').trim().slice(0, 30000); let texto = String(b.texto || '').trim().slice(0, 60000);
    if (b.dados) { const buf = Buffer.from(String(b.dados).replace(/^data:[^,]*,/, ''), 'base64'); need(buf.length && buf.length <= 8e6, 'O arquivo passa de 8 MB.'); texto = IAP.textoDoArquivo(arquivo, buf).trim(); need(texto, 'Não encontrei texto neste arquivo.'); }
    const imagens = Array.isArray(b.imagens) && b.imagens.length ? validaImagens(b.imagens) : [], tudo = [colado, texto].filter(Boolean).join('\n\n'); need(tudo || imagens.length, 'Escolha o arquivo ou cole o texto.');
    const r = await pedeIa('documento', IAF.SISTEMA_DOC, IAF.pedidoDoc(tudo), IAF.SCHEMA_DOC, imagens, 14000); if (['rotulo', 'laudo', 'ficha'].includes(b.tipo)) r.tipo = b.tipo;
    const x = IAF.montaDoc(r, !imagens.length || texto.length >= 150 ? tudo : ''), it = item(id), reg = { em: agora(), por: quem(user), arquivo: arquivo || 'texto colado', dados: x }, L = it.leiturasFicha ||= {};
    if (x.tipo === 'rotulo') L.rotulo = reg; else if (x.laudo) (L.laudos ||= {})[[...new Set(x.laudo.ensaios.map(e => e.tipo))].sort()[0] || 'geral'] = reg;
    it.notas.push({ em: agora(), por: quem(user), t: `Documento lido por IA (${reg.arquivo}, ${{ rotulo: 'rótulo', laudo: 'laudo', ficha: 'ficha técnica ou receita', outro: 'outro documento' }[x.tipo]}): sugestões a conferir` }); save(); return x;
  });
  on('DELETE', `${FID}/leitura/(rotulo|laudos)`, async ([id, q], _, __, user) => { await negocio('fichas', id); const it = item(id); need(it.leiturasFicha && it.leiturasFicha[q], 'Leitura não encontrada.', 404); delete it.leiturasFicha[q]; it.notas.push({ em: agora(), por: quem(user), t: `Leitura do ${q === 'rotulo' ? 'rótulo' : 'laudo'} descartada` }); save(); return negocio('fichas', id); });
  on('POST', `${FID}/liberar`, async ([id], _, b, user) => {
    await negocio('fichas', id); const it = item(id), i = gravesFicha(id).find(x => x.id === b.item), motivo = txt(b.motivo, 400); need(i, 'Este erro não está mais na conferência.', 404); need(motivo.length >= 10, 'Escreva a justificativa (mínimo de 10 letras).');
    (it.fichaLiberados ||= {})[i.id] = { sig: i.sig, por: quem(user), em: agora(), motivo }; it.notas.push({ em: agora(), por: quem(user), t: `Conferência liberada — ${i.t}: ${i.nota} Justificativa: ${motivo}` }); save(); return negocio('fichas', id);
  });
  function pendItens(id, imagens = []) {
    const it = item(id), q = respostasFicha(id);
    return IAF.pendencias({ tipo: (it.campos || {}).tipoFicha, F: it.fichaCom, Q: q, prep: it.fichaPrep, temQuestionario: q.total > 0 || !!it.formDealId || temLink(it, 'Questionário preenchido'), temLaudo: !!it.fichaLaudo || temLink(it, 'Laudos microbiológicos'), imagens, itens: conferirFicha(id), leituras: it.leiturasFicha || {}, hoje: hoje() });
  }
  async function pendFicha(id) {
    const n = await negocio('fichas', id), it = item(id), q = respostasFicha(id);
    return { it, produto: (it.fichaCom || it.fichaPrep || {}).produto || q.campos.produto || n.titulo, itens: pendItens(id, [...Object.keys(imgsDe(id)), ...(n.empresaId && logoEmp(n.empresaId) ? ['logo'] : [])]) };
  }
  on('GET', `${FID}/pendencias`, async ([id]) => ({ itens: (await pendFicha(id)).itens }));
  on('POST', `${FID}/ia/pendencias`, async ([id], _, b, user) => { const x = await pendFicha(id); return escrevePend(x, b, user, 'ficha técnica'); });
  // ficha de preparo: receita, custo por porção e Word
  const PREP = { produto: 200, cliente: 200, categoria: 80, codigo: 40, rendimento: 20, porcoes: 20, pesoPorcao: 20, tempo: 60, temperatura: 60, modo: 6000, equipamentos: 1000, montagem: 1000, conservacao: 600, validade: 100, alergenicos: 400, obs: 1000, elaboradoPor: 120, aprovadoPor: 120, precoVenda: 20, elaboracao: 10, edicao: 10 }, longo = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, n);
  const prepDe = src => { const p = {}; src = src && typeof src === 'object' ? src : {}; for (const [k, n] of Object.entries(PREP)) if (src[k] !== undefined) p[k] = longo(src[k], n); p.itens = (Array.isArray(src.itens) ? src.itens : []).slice(0, 80).filter(x => x && typeof x === 'object').map(x => ({ nome: txt(x.nome, 120), un: IAF.FAT[x.un] ? x.un : 'g', bruto: txt(x.bruto, 20), liquido: txt(x.liquido, 20), preco: txt(x.preco, 20), precoQtd: txt(x.precoQtd, 20), precoUn: FPR.UNP.includes(x.precoUn) ? x.precoUn : 'kg' })).filter(x => x.nome); return p; };
  on('GET', `${FID}/preparo`, async ([id]) => {
    const n = await negocio('fichas', id), it = item(id), q = respostasFicha(id), emp = n.empresaId ? await bx.porId(n.empresaId).catch(() => null) : null; if (it.fichaPrep) return { dados: it.fichaPrep, calculo: FPR.calcular(it.fichaPrep), unidades: Object.keys(IAF.FAT), unPreco: FPR.UNP, iaPronta: !!(ia && ia.pronto()), veio: 0 };
    const C = it.fichaCom || {}, m = IAF.medida(q.preparo.rendimento), pp = q.preparo.pesoPorcao, g = z => (z && IAF.FAT[z.un][0] === 'm' ? String(Math.round(IAF.num(z.valor) * IAF.FAT[z.un][1] * 1000) / 1000).replace('.', ',') : ''), por = /(\d+)\s*(por[cç][oõ]es|unidades)/i.exec(q.preparo.rendimento || '');
    const dados = { produto: q.campos.produto || C.produto || n.titulo, cliente: emp ? emp.razao || emp.nome : q.campos.cliente || C.cliente || '', rendimento: g(m), porcoes: por ? por[1] : '', pesoPorcao: g(pp), modo: q.preparo.modo || '', conservacao: q.campos.conservacao || C.conservacao || '', validade: q.campos.validadeMeses ? `${q.campos.validadeMeses} meses` : '', elaboracao: hoje(), edicao: '01', itens: q.itens.map(x => ({ nome: x.nome, un: x.un, bruto: '', liquido: x.qtd, preco: '', precoQtd: '', precoUn: IAF.FAT[x.un][0] === 'v' ? 'L' : IAF.FAT[x.un][0] === 'u' ? 'un' : 'kg' })) };
    return { dados, calculo: FPR.calcular(dados), unidades: Object.keys(IAF.FAT), unPreco: FPR.UNP, iaPronta: !!(ia && ia.pronto()), veio: q.total };
  });
  on('POST', `${FID}/preparo/calcular`, async ([id], _, b) => { await negocio('fichas', id); return FPR.calcular(prepDe(b.dados)); });
  on('POST', `${FID}/preparo`, async ([id], _, b, user) => {
    const n = await negocio('fichas', id), it = item(id), p = prepDe(b.dados), im = {}; fichaAberta(id); for (const [k, f] of Object.entries(imgsDe(id))) if (['logo', 'produto'].includes(k)) im[k] = fs.readFileSync(f); if (!im.logo && n.empresaId && logoEmp(n.empresaId)) im.logo = fs.readFileSync(logoEmp(n.empresaId));
    const g = FPR.gerar(p, im), nome = `Ficha técnica de preparo - ${p.produto}.docx`.replace(/%/g, ' pct').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' '), tipo = (it.campos || {}).tipoFicha, principal = tipo === 'Ficha técnica de preparo' || (!tipo && !it.fichaCom);
    if (principal && JSON.stringify(p) !== JSON.stringify(it.fichaPrep)) await fichaMudou(id, user);
    it.fichaPrep = p; it.fichaPrepEm = agora(); it.notas.push({ em: agora(), por: quem(user), t: `Ficha técnica de preparo gerada (${p.produto}).` });
    if (principal) { const dd = dirImg(id); fs.mkdirSync(dd, { recursive: true }); fs.writeFileSync(path.join(dd, 'ultima.docx'), g.docx); it.fichaUltima = { nome, em: agora() }; it.pelaEquipe = true; it.fichaGeradaEm = agora(); marcaCheck(it, 'Ficha técnica elaborada'); } save(); if (principal) await avancaFicha(id);
    return { nome, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', dados: g.docx.toString('base64'), calculo: g.calculo };
  });
  async function listaPend(id) {
    const it = (await negocio('suplementos', id), item(id)), F = it.formulacao, m = F && F.itens.length ? await montaSupl(id) : null;
    return { m, itens: IAP.pendencias({ it, P: m ? m.P : {}, form: m ? m.form : null, calc: m ? SDOC.calcular(m.form, m.limites) : null, temRotulo: !!rotuloArq(id), hoje: hoje() }), produto: m ? m.produto : (d.locais[String(id)] || {}).titulo || 'do cliente', it };
  }
  on('GET', '/suplementos/negocios/([A-Za-z]?\\d+)/pendencias', async ([id]) => ({ itens: (await listaPend(id)).itens }));
  on('POST', '/suplementos/negocios/([A-Za-z]?\\d+)/ia/pendencias', async ([id], _, b, user) => { const x = await listaPend(id); return escrevePend(x, b, user, 'suplemento'); });
  async function escrevePend(x, b, user, servico) {   // só escreve a mensagem; quem revisa e envia é a pessoa
    const ids = new Set(Array.isArray(b.ids) ? b.ids.map(String) : []), l = x.itens.filter(i => ids.has(i.id)), obs = txt(b.obs, 600); for (const o of String(b.outras || '').split(/\n/).map(z => txt(z, 300)).filter(Boolean).slice(0, 10)) l.push({ id: 'outra', texto: o }); need(l.length, 'Marque ao menos uma pendência.');
    let r = null, aviso = ''; if (ia && ia.pronto()) try { r = (await ia.json({ sistema: IAP.SISTEMA_MSG, texto: IAP.pedidoMsg(l, obs, servico), nome: 'mensagem', schema: IAP.SCHEMA_MSG, modelo: MODELO_IA, maxTokens: 6000 })).dados; } catch (e) { aviso = `Usei o texto padrão: ${e.message}`; } else aviso = 'Texto padrão: a IA não está ativada.';
    x.it.notas.push({ em: agora(), por: quem(user), t: `Mensagem de pendências preparada para o cliente (${l.length} item(ns))` }); save(); return { ...IAP.montaMensagem(l, r, x.produto, obs, servico), aviso };
  }
  on('GET', '/suplementos/negocios/([A-Za-z]?\\d+)/doc/(ordem|memorial|adequacao)', async ([id, tipo], u, _, user) => {
    const m = await montaSupl(id), { P, form, produto, it } = m, XML = 'application/vnd.openxmlformats-officedocument.';
    const hojeISO = hoje(), calc = SDOC.calcular(form, m.limites); let buf, ext, mime, titulo;
    if (tipo === 'ordem') {
      const forma = form.forma === 'capsula' ? 'capsula' : form.forma === 'liquido' ? 'liquido' : form.forma === 'sache' ? 'sache' : 'frasco', c = P.capsula || {};
      buf = SDOC.gerarOrdemProducao({ produto, lote: P.lote, entrada: P.entrada || hojeISO, fabricacao: P.fabricacao || hojeISO, validade: P.validade, frascos: P.frascos, capsPorFrasco: P.capsPorFrasco, amostra: P.amostra !== false, fornecedor: P.fornecedor, destino: P.destino, forma, perdaPo: P.perdaPo,
        itens: calc.ingredientes.map((i, k) => ({ nome: i.nome, pesoG: i.massaMg / 1000, fabricante: form.itens[k].fornecedor, cas: i.cas, loteFab: form.itens[k].loteFab, fab: form.itens[k].fab, val: form.itens[k].val })), capsula: { nome: c.nome, pesoG: SDOC.num(c.pesoMg) != null ? SDOC.num(c.pesoMg) / 1000 : null, fabricante: c.fabricante, lote: c.lote, fab: c.fab, val: c.val }, embalagens: (P.embalagens || []).map(nome => ({ nome })) }); ext = 'xlsx'; mime = XML + 'spreadsheetml.sheet'; titulo = 'Ordem de produção';
    } else if (tipo === 'memorial') {
      buf = SDOC.gerarMemorial({ produto, empresa: P.empresa || m.n.empresaNome, form, limites: m.limites, producao: P, composicaoCapsula: P.composicaoCapsula, semGluten: P.semGluten }).buf; ext = 'docx'; mime = XML + 'wordprocessingml.document'; titulo = 'Relatório de cálculo';
    } else {
      const ra = rotuloArq(id); buf = SDOC.gerarAdequacao({ produto, empresa: P.empresa || m.n.empresaNome, rev: P.rev, form, limites: m.limites, alegacoes: m.alegacoes, producao: P, corante: P.corante, ignorar: String(P.ignorar || '').split(/[,; ]+/).filter(Boolean), origem: P.origem, rotuloImg: ra ? fs.readFileSync(ra) : null }); ext = 'pptx'; mime = XML + 'presentationml.presentation'; titulo = 'Adequação de rotulagem';
    }
    { const lg = tipo === 'adequacao' ? '' : logoEmp(String((d.locais[String(id)] || {}).empresaId || '')); if (lg) buf = LOGO.trocaLogo(buf, ext, fs.readFileSync(lg)); }   // logotipo do cliente no lugar do logotipo do modelo
    if (aberto_(id)) { (it.docsGerados ||= {})[tipo] = hojeISO; if (it.desat) delete it.desat[tipo]; } it.notas.push({ em: agora(), por: quem(user), t: `${titulo} gerado(a) a partir do modelo` }); save();
    return { nome: `${nomeArq(titulo, produto)}.${ext}`, mime, dados: buf.toString('base64'), semLimite: tipo === 'memorial' ? calc.totais.filter(t => !t.limite).map(t => t.nome) : undefined };
  });
  on('GET', '/suplementos/artigos', async (_, u) => { const q = norm(u.searchParams.get('q') || '').toLowerCase(); return { artigos: (d.artigos || []).filter(a => !q || norm(`${a.ingrediente} ${a.titulo} ${a.nota}`).toLowerCase().includes(q)) }; });
  on('POST', '/suplementos/artigos', async (_, __, b) => { const a = { id: 'a' + crypto.randomBytes(5).toString('hex'), ingrediente: txt(b.ingrediente, 100), titulo: txt(b.titulo, 240), link: urlOk(b.link), ano: txt(b.ano, 4), nota: txt(b.nota, 400), criado: agora() }; need(a.ingrediente && a.titulo, 'Informe o ingrediente e o título do artigo.'); need(!b.link || a.link, 'Link inválido (use http ou https).'); d.artigos.push(a); save(); return a; });
  on('DELETE', '/suplementos/artigos/(\\w+)', async ([id]) => { const i = d.artigos.findIndex(a => a.id === id); need(i >= 0, 'Artigo não encontrado.', 404); d.artigos.splice(i, 1); save(); return { ok: true }; });
  on('POST', '/suplementos/negocios/([A-Za-z]?\\d+)/artigo', async ([id], _, b, user) => {
    const a = d.artigos.find(x => x.id === b.artigoId); need(a, 'Artigo não encontrado.', 404); await negocio('suplementos', id); const it = item(id); (it.artigos ||= []);
    if (!it.artigos.some(x => x.id === a.id)) { it.artigos.push({ id: a.id, ingrediente: a.ingrediente, titulo: a.titulo, link: a.link, ano: a.ano }); it.notas.push({ em: agora(), por: quem(user), t: `Artigo anexado ao dossiê: ${a.ingrediente} — ${a.titulo}` }); save(); } return negocio('suplementos', id);
  });
  on('POST', '/formulario/importar', async (_, __, b) => importarFormularios({ simular: b.simular !== false, classificar: b.classificar && typeof b.classificar === 'object' ? b.classificar : {} }));
  on('GET', '/gestao/sincronia', async () => sincronizarServicos({ simular: true }));
  on('POST', '/gestao/sincronia', async (_, __, b) => { const r = await sincronizarServicos({ simular: false, classificar: b.classificar && typeof b.classificar === 'object' ? b.classificar : {} }); sinc.em = Date.now(); return r; });
  on('GET', '/(\\w+)/negocios/([A-Za-z]?\\d+)/respostas', async ([k, id]) => { const n = await negocio(k, id), dealId = cfg(k).local ? item(id).dealId : id; return { respostas: dealId && bitrix.enabled ? await respostasDoBitrix(dealId).catch(() => []) : [] }; });
  on('GET', '/gestao', async () => painel());
  on('GET', '/gestao/sugestao', async (_, u) => sugerirResponsavel(String(u.searchParams.get('processo') || '')));
  on('PUT', '/gestao/config', async (_, __, b) => {
    if (b.paradoDias !== undefined) { const n = Number(b.paradoDias); need(Number.isInteger(n) && n >= 1 && n <= 90, 'Dias parado: de 1 a 90.'); d.config.paradoDias = n; }
    if (b.gestorIds !== undefined) d.config.gestorIds = [].concat(b.gestorIds).map(x => String(x).replace(/\D/g, '')).filter(Boolean).slice(0, 20);
    if (b.equipe !== undefined) { const eq = {}; for (const [u, l] of Object.entries(b.equipe || {})) if (/^\d{1,10}$/.test(u)) eq[u] = [].concat(l).filter(x => FUNIS[x]); d.config.equipe = eq; }
    if (b.questionarios !== undefined) { const q = {}; for (const [k, u] of Object.entries(b.questionarios || {})) if (FUNIS[k] && u) { need(urlOk(u), `Link inválido do questionário de ${FUNIS[k].nome}.`); q[k] = urlOk(u); } d.config.questionarios = q; }
    if (b.fechamentoAuto !== undefined) d.config.fechamentoAuto = !!b.fechamentoAuto;
    if (b.importarFormularios !== undefined) d.config.importarFormularios = !!b.importarFormularios;
    if (b.automacoes && typeof b.automacoes === 'object') { const a = {}; for (const r of REGRAS) if (b.automacoes[r.id] !== undefined) a[r.id] = !!b.automacoes[r.id]; d.config.automacoes = { ...(d.config.automacoes || {}), ...a }; }
    save(); return d.config;
  });
  on('POST', '/fechamento/processar', async (_, __, b) => fechamento({ simular: b.simular !== false }));
  on('GET', '/(rotulagem|tabelas|fichas)/porcoes', async (_, u) => ({ resultados: POR.buscar(u.searchParams.get('q') || '', 15), utensilios: POR.UTENSILIOS, total: POR.LISTA.length }));   // IN 75, Anexos V e VII
  // Calculadora de conferência da tabela nutricional e da rotulagem frontal (RDC 429 e IN 75); com negocioId, guarda o resultado no card.
  on('POST', '/(rotulagem|tabelas)/calculadora', async ([k], __, b, user) => {
    const r = CALC.calcular(b || {}), texto = CALC.relatorioTexto(r);
    if (b && b.negocioId) {
      const id = b.negocioId; await negocio(k, id); const it = item(id), antes = it.calculo, tab = k === 'tabelas'; if (tab) tabAberta(id);
      const novo = { em: agora(), por: quem(user), entrada: { base: b.base, porcao: b.porcao, embalagem: b.embalagem, painel: b.painel, energia: b.energia, v100: b.v100, lab: b.lab, ...(tab ? { medida: txt(b.medida, 60) } : {}) }, texto };
      if (tab) { const rec = TAB.calcula(it.receita), v = b.v100 || {}; if (rec && rec.completo && TAB.KS.every(x => TAB.cn(v[x]) != null && Math.abs(TAB.cn(v[x]) - rec.v100[x]) < 0.0051)) { novo.origem = 'receita'; novo.assin = TAB.assina(it.receita); for (const x of TAB.KS) novo.entrada.v100 = { ...novo.entrada.v100, [x]: String(rec.v100[x]).replace('.', ',') }; } }
      const cmp = c => JSON.stringify([c.entrada.base || 'solido', ...['porcao', 'embalagem', 'painel', 'energia'].map(x => TAB.cn(c.entrada[x])), c.entrada.medida || '', ...TAB.KS.flatMap(x => [TAB.cn((c.entrada.v100 || {})[x]), TAB.cn((c.entrada.lab || {})[x])])]), mudou = !antes || cmp(antes) !== cmp(novo) || antes.assin !== novo.assin;
      it.calculo = novo; it.notas.push({ em: agora(), por: quem(user), t: `Calculadora da tabela nutricional executada (${r.alertas.length} alerta(s), frontal ${r.frontal.obrigatoria ? 'obrigatória' : 'não obrigatória'})` });
      if (tab && novo.origem === 'receita') { const ops = FUNIS.tabelas.campos[0].opcoes; it.campos ||= {}; if (!it.campos.metodoNutricional) it.campos.metodoNutricional = TAB.calcula(it.receita).comTaco ? ops[2] : ops[1]; }
      if (tab && mudou) await tabMudou(id, user, 'a tabela foi calculada de novo'); save();
    }
    return { ...r, texto };
  });
  // ---------- tabela nutricional avulsa: receita, TACO, conferência, documentos e pendências (lib/tabelaReceita.js) ----------
  const TID = '/tabelas/negocios/([A-Za-z]?\\d+)', D_MEM = 'Memória de cálculo da tabela nutricional', D_TAB = 'Tabela nutricional entregue';
  const tabAberta = id => need(!['t5', 't6'].includes((d.locais[String(id)] || {}).etapa), 'Este cartão está concluído ou cancelado. Volte-o para “Cálculo da tabela” antes de alterar.', 409);
  const desatualTab = it => !!(it.calculo && it.calculo.origem === 'receita' && (!it.receita || it.calculo.assin !== TAB.assina(it.receita)));
  function conferirTabela(id) {
    const it = item(id), c = it.calculo; return TAB.conferir({ calculo: c, res: c ? CALC.calcular(c.entrada) : null, rec: TAB.calcula(it.receita), desatual: desatualTab(it), metodo: (it.campos || {}).metodoNutricional, opcoes: FUNIS.tabelas.campos[0].opcoes, leituras: it.leiturasTab, ingredientes: respostasFicha(id).campos.ingredientes, temMemoria: temLink(it, D_MEM) });
  }
  const antesTabela = id => { const l = conferirTabela(id).filter(i => i.status === 'erro'); return l.length ? l.map(i => ({ t: `${i.t}: ${i.nota}`, ok: false, obrig: i.trava })) : [{ t: 'Conferência automática da tabela, sem erros', ok: true, obrig: true }]; };
  function tabelaDe(id) {
    const it = item(id), q = respostasFicha(id), r = it.receita, L = it.leiturasTab || {}, emb = q.pesos.find(p => /pacote/i.test(p.rotulo)), g = emb && ['m', 'v'].includes(IAF.FAT[emb.un][0]) ? String(IAF.num(emb.valor) * IAF.FAT[emb.un][1]).replace('.', ',') : '', rd = q.preparo.rendimento ? IAF.medida(q.preparo.rendimento) : null;
    const comFalta = r ? { ...r, itens: r.itens.map(x => (x.fonte === 'taco' ? { ...x, tacoNome: (TAB.taco(x.taco) || {}).nome, falta: (TAB.taco(x.taco) || {}).falta } : x)) } : null;
    return { receita: comFalta, sugerida: r ? null : { itens: q.itens, rendimento: rd && rd.un !== 'un' ? rd : null }, embalagem: g, calculo: TAB.calcula(r), desatual: desatualTab(it), conferencia: conferirTabela(id), leituras: Object.fromEntries(Object.entries(L).map(([k, x]) => [k, { arquivo: x.arquivo, em: x.em }])), porcaoIa: it.porcaoIa || null, usaIa: !!(ia && ia.pronto()), nomes: TAB.NOME, fonteTaco: TAB.FONTE };
  }
  // tabela alterada: aprovação e documento eram da versão anterior; se já estava na entrega, volta para o cálculo
  async function tabMudou(id, user, motivo) {
    const it = item(id), x = d.locais[String(id)]; anulaAprov(it, motivo, 'Tabela alterada'); for (const l of it.links || []) if ([D_MEM, D_TAB].some(z => norm(z) === norm(l.nome)) && (l.auto || norm(l.nome) === norm(D_TAB))) { l.nome += ' (versão anterior)'; }
    if (x && x.etapa === 't4') { x.etapa = 't3'; it.movidoEm = agora(); marcaBase(it); it.notas.push({ em: agora(), por: quem(user), t: 'Tabela alterada durante a entrega: o cartão voltou para o Cálculo da tabela e precisa de duas novas aprovações.' }); save(); await espelhar('tabelas', id); }
  }
  on('GET', '/tabelas/taco', async (_, u) => { const q = txt(u.searchParams.get('q'), 80); return { fonte: TAB.FONTE, resultados: q.length < 2 ? [] : TAB.buscaTaco(q).map(x => ({ ...x, compl: (d.tacoCompl || {})[x.id] || {} })) }; });
  on('PUT', `${TID}/receita`, async ([id], _, b, user) => {
    await negocio('tabelas', id); tabAberta(id); const it = item(id), antes = it.receita ? TAB.assina(it.receita) : '', r = TAB.limpa(b || {}, () => crypto.randomBytes(3).toString('hex')); need(r.itens.length, 'Inclua ao menos um ingrediente.');
    it.receita = { ...r, em: agora(), por: quem(user) }; const nova = TAB.assina(it.receita);
    for (const x of r.itens) if (x.fonte === 'taco') for (const [k, v] of Object.entries(x.aj || {})) ((d.tacoCompl ||= {})[x.taco] ||= {})[k] = { v, fonte: x.doc };
    if (nova !== antes) { it.notas.push({ em: agora(), por: quem(user), t: `Receita da tabela salva (${r.itens.length} ingrediente(s))` }); if (it.calculo && it.calculo.origem === 'receita' && it.calculo.assin !== nova) await tabMudou(id, user, 'a receita mudou depois'); }
    save(); return negocio('tabelas', id);
  });
  on('POST', `${TID}/ia/ler-doc`, async ([id], _, b, user) => {   // só sugere; a receita e a calculadora só mudam quando a pessoa salva
    exigeIa(); await negocio('tabelas', id); tabAberta(id); const tipo = ['receita', 'ficha', 'laudo', 'rotulo'].includes(b.tipo) ? b.tipo : ''; need(tipo, 'Diga que documento é este.');
    const arquivo = txt(b.arquivo, 120), colado = String(b.colado || '').trim().slice(0, 30000); let texto = String(b.texto || '').trim().slice(0, 60000);
    if (b.dados) { const buf = Buffer.from(String(b.dados).replace(/^data:[^,]*,/, ''), 'base64'); need(buf.length && buf.length <= 8e6, 'O arquivo passa de 8 MB.'); texto = IAP.textoDoArquivo(arquivo, buf).trim(); need(texto, 'Não encontrei texto neste arquivo.'); }
    const imagens = Array.isArray(b.imagens) && b.imagens.length ? validaImagens(b.imagens) : [], tudo = [colado, texto].filter(Boolean).join('\n\n'); need(tudo || imagens.length, 'Escolha o arquivo ou cole o texto.');
    const r = await pedeIa('documento', IAF.SISTEMA_DOC, IAF.pedidoDoc(tudo), IAF.SCHEMA_DOC, imagens, 14000); r.tipo = tipo === 'receita' ? 'ficha' : tipo; const x = IAF.montaDoc(r, !imagens.length || texto.length >= 150 ? tudo : ''), it = item(id), fonte = arquivo || 'texto colado';
    const nomes = (Array.isArray(b.nomes) ? b.nomes : ((it.receita || {}).itens || []).map(i => i.nome)).slice(0, 80).map(z => txt(z, 120)), produto = x.campos.produto || (x.laudo && x.laudo.produto) || '', nut = x.nutri ? Object.fromEntries(Object.entries(x.nutri.v100).map(([k, v]) => [k, TAB.num(v)]).filter(([, v]) => v != null)) : null;
    if (tipo === 'receita') need(x.preparo && x.preparo.itens.length, 'Não encontrei ingredientes com quantidade neste documento.', 422); else need(nut, `Não encontrei a tabela nutricional por 100 g ou 100 ml neste documento.${x.conferir.length ? ` ${x.conferir[0]}.` : ''}`, 422);
    if (tipo === 'laudo' || tipo === 'rotulo') (it.leiturasTab ||= {})[tipo] = { em: agora(), por: quem(user), arquivo: fonte, dados: { nutri: x.nutri } };
    it.notas.push({ em: agora(), por: quem(user), t: `Documento lido por IA (${fonte}, ${{ receita: 'receita', ficha: 'ficha de matéria-prima', laudo: 'laudo', rotulo: 'rótulo atual' }[tipo]}): sugestões a conferir` }); save();
    const rd = x.preparo && x.preparo.rendimento ? IAF.medida(x.preparo.rendimento) : null; return { tipo, fonte, produto, itens: tipo === 'receita' ? x.preparo.itens : [], rendimento: rd && rd.un !== 'un' ? rd : null, rendimentoTexto: (x.preparo || {}).rendimento || '', nutri: x.nutri, v100: nut, alvo: tipo === 'ficha' ? TAB.casa(produto || arquivo, nomes) : -1, conferir: x.conferir, ilegivel: x.ilegivel };
  });
  on('DELETE', `${TID}/leitura/(laudo|rotulo)`, async ([id, q], _, __, user) => { await negocio('tabelas', id); tabAberta(id); const it = item(id); need(it.leiturasTab && it.leiturasTab[q], 'Leitura não encontrada.', 404); delete it.leiturasTab[q]; it.notas.push({ em: agora(), por: quem(user), t: `Leitura do ${q === 'rotulo' ? 'rótulo atual' : 'laudo'} descartada` }); save(); return negocio('tabelas', id); });
  on('POST', `${TID}/ia/ligar`, async ([id], _, b, user) => {
    exigeIa(); const n = await negocio('tabelas', id); tabAberta(id); const it = item(id), nomes = (Array.isArray(b.nomes) ? b.nomes : []).map(z => txt(z, 120)).filter(Boolean).slice(0, 80), produto = respostasFicha(id).campos.produto || n.titulo;
    const r = TAB.montaLiga(await pedeIa('ligacao', TAB.SISTEMA_LIGA, TAB.pedidoLiga(produto, nomes), TAB.SCHEMA_LIGA, [], 14000), nomes); if (r.porcao) it.porcaoIa = r.porcao;
    it.notas.push({ em: agora(), por: quem(user), t: `IA sugeriu ${nomes.length ? `a origem dos valores de ${r.itens.filter(i => i.taco || i.agua).length} de ${nomes.length} ingrediente(s)${r.porcao ? ' e ' : ''}` : ''}${r.porcao ? 'a porção de referência' : ''}: a conferir` }); save(); return { ...r, itens: r.itens.map(i => ({ ...i, taco: i.taco ? { ...i.taco, compl: (d.tacoCompl || {})[i.taco.id] || {} } : null })) };
  });
  async function docTabela(id, tipo) {
    const n = await negocio('tabelas', id), it = item(id), conf = conferirTabela(id), trava = conf.filter(i => i.trava); need(it.calculo, 'Faça o cálculo da tabela antes de gerar o documento.', 409); const final = !trava.length && aprovacoesValidas(it).size >= 2, emp = n.empresaId ? (await bx.listar().catch(() => [])).find(e => e.id === n.empresaId) : null, cp = it.campos || {};
    const buf = require('./tabelaDoc')[tipo]({ titulo: respostasFicha(id).campos.produto || n.titulo, cliente: emp ? emp.razao || emp.nome : '', metodo: cp.metodoNutricional, modelo: cp.modeloTabela, calculo: it.calculo, res: CALC.calcular(it.calculo.entrada), receita: it.receita, rec: it.calculo.origem === 'receita' && !desatualTab(it) ? TAB.calcula(it.receita) : null, conf, final, aprovacoes: (it.aprovacoes || []).filter(a => a.decisao === 'aprovado' && !a.anulada), geradoEm: agora() });
    return { buf, final, n, it, nome: `${tipo === 'tabela' ? 'Tabela nutricional' : 'Memória de cálculo'} - ${n.titulo}`.replace(/[\\/:*?"<>|]/g, '-').slice(0, 110) + (final ? '' : ' (rascunho)') + '.docx' };
  }
  function guardaDoc(id, nome, buf) { const it = item(id), aid = crypto.randomBytes(5).toString('hex'), arq = `link-${aid}.docx`, dd = dirImg(id), i = (it.links ||= []).findIndex(l => l.auto && norm(l.nome) === norm(nome)); fs.mkdirSync(dd, { recursive: true }); fs.writeFileSync(path.join(dd, arq), buf); if (i >= 0) { if (it.links[i].arq) fs.rmSync(path.join(dd, it.links[i].arq), { force: true }); it.links.splice(i, 1); } it.links.push({ nome, url: 'arquivo:' + aid, arq, aid, tipo: 'docx', tam: buf.length, auto: true }); }
  on('POST', `${TID}/doc/(tabela|memoria)`, async ([id, tipo], _, __, user) => {
    const x = await docTabela(id, tipo); if (x.final && tipo === 'memoria' && !(x.it.links || []).some(l => !l.auto && norm(l.nome) === norm(D_MEM))) guardaDoc(id, D_MEM, x.buf);
    x.it.notas.push({ em: agora(), por: quem(user), t: `${tipo === 'tabela' ? 'Tabela nutricional' : 'Memória de cálculo'} gerada em Word${x.final ? '' : ' (rascunho)'}` }); save(); return { nome: x.nome, mime: TIPOS_ANEXO.docx, dados: x.buf.toString('base64'), final: x.final };
  });
  on('POST', `${TID}/entregue`, async ([id], _, __, user) => {   // a pessoa confirma que enviou; a cópia da versão aprovada fica no cartão
    need((d.locais[String(id)] || {}).etapa === 't4', 'Mova o cartão para “Entrega ao cliente” antes de registrar a entrega.', 409); const it0 = item(id); need(!temLink(it0, D_TAB), 'A entrega já está registrada.', 409); const x = await docTabela(id, 'tabela'); need(x.final, 'A tabela ainda não tem duas aprovações válidas.', 409);
    if (!temLink(x.it, D_MEM)) guardaDoc(id, D_MEM, (await docTabela(id, 'memoria')).buf); guardaDoc(id, D_TAB, x.buf); x.it.notas.push({ em: agora(), por: quem(user), t: 'Entrega ao cliente registrada; cópia da tabela aprovada guardada no cartão' }); save(); return negocio('tabelas', id);
  });
  async function pendTabela(id) { const n = await negocio('tabelas', id), it = item(id), q = respostasFicha(id); return { it, produto: q.campos.produto || n.titulo, itens: TAB.pendencias({ Q: q, rec: TAB.calcula(it.receita), calculo: it.calculo }) }; }
  on('GET', `${TID}/pendencias`, async ([id]) => ({ itens: (await pendTabela(id)).itens }));
  on('POST', `${TID}/ia/pendencias`, async ([id], _, b, user) => escrevePend(await pendTabela(id), b, user, 'tabela nutricional'));
  on('GET', '/funis', async () => Object.keys(FUNIS).map(k => ({ chave: k, nome: FUNIS[k].nome, cat: cfg(k).cat || (FUNIS[k].local ? 1 : null), local: !!FUNIS[k].local, modelo: !!FUNIS[k].modelo })));
  on('GET', '/(\\w+)/quadro', async ([k]) => quadro(k));
  on('GET', '/(\\w+)/negocios/([A-Za-z]?\\d+)', async ([k, id]) => negocio(k, id));
  on('POST', '/(\\w+)/negocios', async ([k], _, b) => { const id = await criarDeal(k, b, 'manual'); return negocio(k, id); });
  on('PUT', '/(\\w+)/negocios/([A-Za-z]?\\d+)', async ([k, id], _, b) => {
    const f0 = cfg(k); await negocio(k, id); const f = {}; if (b.titulo !== undefined) { const t = txt(b.titulo, 250); need(t.length >= 3, 'Título muito curto.'); f.TITLE = t; }
    if (b.prazo !== undefined) { need(b.prazo === '' || /^\d{4}-\d{2}-\d{2}$/.test(b.prazo), 'Prazo inválido.'); f.CLOSEDATE = b.prazo || ''; } if (b.responsavel !== undefined) f.ASSIGNED_BY_ID = String(b.responsavel).replace(/\D/g, '');
    if (b.prioridade !== undefined) { need(['alta', 'normal', 'baixa'].includes(b.prioridade), 'Prioridade inválida.'); item(id).prioridade = b.prioridade; save(); }
    if (f0.local) { const x = loc(k, id); if (f.TITLE !== undefined) x.titulo = f.TITLE; if (f.CLOSEDATE !== undefined) x.prazo = f.CLOSEDATE; if (f.ASSIGNED_BY_ID !== undefined) x.responsavel = f.ASSIGNED_BY_ID; if (b.empresaId !== undefined) x.empresaId = String(b.empresaId).replace(/\D/g, ''); save(); await espelhar(k, id); return negocio(k, id); }
    if (Object.keys(f).length) await bitrix.call('crm.deal.update', { id, fields: f }); return negocio(k, id);
  });
  on('POST', '/(\\w+)/negocios/([A-Za-z]?\\d+)/mover', async ([k, id], _, b, user) => {
    const f = cfg(k), n = await negocio(k, id), est = f.local ? f.etapas : await funil.estagios(catOk(f)), alvo = est.find(e => e.id === b.etapa); need(alvo, 'Etapa inválida.');
    const muda = n.etapa !== alvo.id;
    conferePagamento(k, item(id), n, est, alvo);
    if (f.dupla && norm(alvo.nome).includes(norm(f.dupla)) && muda) { const q = aprovacoesValidas(item(id)).size; need(q >= 2, `Dupla checagem: faltam aprovações internas de duas pessoas diferentes antes de "${alvo.nome}" (há ${q}).`, 409); }
    if (f.local && muda) regrasMover(f, item(id), alvo);
    if (k === 'fichas' && muda) { const it = item(id), pos = e => est.findIndex(y => y.id === e);   // voltar de etapa vale: a automação não empurra o cartão de novo
      if (pos(alvo.id) < pos(n.etapa) && it.aprovCliente) { delete it.aprovCliente; it.notas.push({ em: agora(), por: 'sistema', t: 'Cartão reaberto: a aprovação do cliente foi retirada e precisa ser registrada de novo' }); }
      if (pos(alvo.id) < pos('f4')) { if (it.fichaGeradaEm) it.fichaRefazer = true; } else delete it.fichaRefazer; }
    if (k === 'multas' && muda) { const it = item(id), pos = e => est.findIndex(y => y.id === e); if (pos(alvo.id) < pos(n.etapa)) it.segurar = alvo.id; else delete it.segurar; }
    if (f.local) { loc(k, id).etapa = alvo.id; } else await bitrix.call('crm.deal.update', { id, fields: { STAGE_ID: alvo.id } });
    item(id).movidoEm = agora(); marcaBase(item(id)); item(id).notas.push({ em: agora(), por: quem(user), t: `Etapa: ${n.etapaNome} → ${alvo.nome}` }); save(); if (f.local) await espelhar(k, id); return negocio(k, id);
  });
  // Regras do passo a passo (só nos processos geridos no app): campos, documentos e conferência obrigatórios antes de certas etapas.
  const velhos = it => { const D = it.desat || {}; return [D.calc && 'memorial de cálculo', D.ordem && 'ordem de produção', D.memorial && 'relatório de cálculo'].filter(Boolean); };
  // o que precisa existir antes de alguém aprovar um suplemento (aprovar é atestar que conferiu estes documentos)
  function antesDeAprovar(it, id) {
    const g = it.docsGerados || {}, D = it.desat || {}, tem = nome => (it.links || []).some(l => norm(l.nome) === norm(nome)), rot = IAP.ultimoRotulo(it), cr = (it.ia || []).filter(x => x.tipo === 'cruzada').at(-1), velho = x => [it.formulaEm, it.rotuloEm, it.loteEm].some(z => z && x.em < z);
    return [{ t: 'Fórmula salva e memorial de cálculo atualizado', ok: !!(it.formulacao && it.formulacao.itens.length && it.memorial && !D.calc), obrig: true }, { t: 'Ordem de produção gerada ou anexada', ok: !!(tem('Ordem de produção') || g.ordem) && !D.ordem, obrig: true }, { t: 'Relatório de cálculo gerado ou anexado', ok: !!(tem('Memorial de cálculo') || g.memorial) && !D.memorial, obrig: true },
      { t: 'Documentação de estabilidade completa', ok: !faltaEstab(it).length, obrig: true }, { t: 'Matérias-primas e cápsula dentro da validade', ok: !vencidas(it).length, obrig: true }, { t: 'Todos os ativos conferidos com os limites da norma e com a capacidade', ok: !foraNorma(it).length }, { t: 'Rótulo conferido com a fórmula atual, sem erros', ok: !!rot && !IAP.rotuloVelho(it, rot) && rot.itens.length >= IAS.REGRAS.length && ['ok', 'atencao'].includes(rot.situacao) }, { t: 'Documentos conferidos entre si, sem erros', ok: !!cr && !velho(cr) && ['ok', 'atencao'].includes(cr.situacao) }, ...leiturasDe(id).filter(x => x.tipo === 'estab' && x.itens.some(i => i.status === 'erro')).map(x => ({ t: `Leitura de “${x.nome}” sem erros`, ok: false }))];
  }
  // recalcula na hora: um limite novo ou corrigido vale também para memorial já gerado; ativo sem limite encontrado pede confirmação da equipe
  const foraNorma = it => (it.formulacao && it.formulacao.itens.length ? SUP.memorial(it.formulacao, N28.comNorma(d.limites)).alertas : []).filter(a => /fora do limite|acima do máximo|abaixo do mínimo|não autorizado|não encontrei este ativo|maior que (a capacidade|o peso)/i.test(a));
  function vencidas(it) {   // venceu antes da fabricação do lote (ou de hoje, sem data de fabricação)
    const P = it.producao || {}, ex = P.extras || {}, dt = v => /^\d{4}-\d{2}-\d{2}$/.test(v || ''), lim = dt(P.fabricacao) ? P.fabricacao : hoje(), F = it.formulacao || { itens: [] }, c = P.capsula || {};
    return [...new Set([...F.itens.filter(x => { const e = ex[SDOC.chave(x.materiaPrima)]; return e && dt(e.val) && e.val < lim; }).map(x => x.materiaPrima || x.ativo), ...(F.forma === 'capsula' && dt(c.val) && c.val < lim ? [c.nome || 'Cápsula'] : [])])];
  }
  const aberto_ = id => { const x = d.locais[String(id)], e = x && FUNIS.suplementos.etapas.find(y => y.id === x.etapa); return !e || !['S', 'F'].includes(e.semantica); };
  const exigeAberto = id => need(aberto_(id), 'Este processo já foi finalizado ou cancelado. Para alterar, volte o cartão para uma etapa anterior.', 409);
  function regrasMover(f, it, alvo) {
    if (f.nome === FUNIS.multas.nome) {   // voltar de etapa é livre; para avançar, cada etapa pede a prova da anterior
      const id = Object.keys(d.itens).find(k => d.itens[k] === it), pos = e => f.etapas.findIndex(y => y.id === e); if (alvo.semantica === 'F' || pos(alvo.id) <= pos((d.locais[id] || {}).etapa)) return; const e = estadoMulta(id), le = l => l.join(', ').replace(/, ([^,]*)$/, ' e $1');
      need(!e.falta.length, `Antes de “${alvo.nome}”, informe ${le(e.falta)}.`, 409);
      if (pos(alvo.id) >= pos('m5')) need(e.temDefesa || e.semDefesa, `Anexe “${IAM.DEFESA}” antes de “${alvo.nome}”. Se não vai haver defesa, marque isso em “Vai apresentar defesa?”.`, 409);
      if (alvo.id === 'm6') need(e.resolvida, e.aberta ? 'A resposta do órgão ainda tem algo em aberto: registre o recurso, o pagamento ou o cumprimento antes de resolver.' : e.semDefesa ? 'Conclua todos os itens do plano de ação ou registre a resposta do órgão antes de resolver.' : 'Registre a resposta do órgão antes de resolver.', 409);
    }
    if (f.nome === FUNIS.fichas.nome && (alvo.entrega || alvo.semantica === 'S')) {
      need(temFicha(it), `Gere a ficha no app ou anexe “Ficha técnica elaborada” antes de ir para “${alvo.nome}”.`, 409); const rp = reprovada(it); need(!rp, `A revisão interna reprovou a ficha${rp && rp.nota ? ` (“${rp.nota}”)` : ''}. Corrija e gere de novo, ou registre uma nova aprovação, antes de ir para “${alvo.nome}”.`, 409);
      if (alvo.semantica === 'S') need(it.aprovCliente || temLink(it, 'Aprovação do cliente (e-mail)'), 'Registre “Cliente aprovou” ou anexe o e-mail de aprovação antes de concluir.', 409);
    }
    if (f.nome === FUNIS.fichas.nome && it.fichaCom && (alvo.entrega || alvo.semantica === 'S')) { const g = gravesFicha(Object.keys(d.itens).find(k => d.itens[k] === it)); need(!g.length, `A conferência da ficha encontrou erro grave antes de “${alvo.nome}”. ${g.map(i => `${i.t}: ${i.nota}`).join(' ')} Corrija a ficha, ou libere com justificativa no cartão.`, 409); }
    if (f.nome === FUNIS.tabelas.nome && (alvo.entrega || alvo.semantica === 'S')) { const g = conferirTabela(Object.keys(d.itens).find(k => d.itens[k] === it)).filter(i => i.trava); need(!g.length, `Antes de “${alvo.nome}”, corrija a tabela. ${g.map(i => `${i.t}: ${i.nota}`).join(' ')}`, 409); }
    if (alvo.exigeAprov) { const q = aprovacoesValidas(it).size; need(q >= alvo.exigeAprov, `Dupla checagem: faltam aprovações internas de duas pessoas diferentes antes de "${alvo.nome}" (há ${q}).`, 409); }
    if (alvo.exigeAtual) { const v = velhos(it); need(!v.length, `Antes de "${alvo.nome}", gere de novo ou anexe a versão atual: ${v.join(', ')}. Os dados mudaram depois que foram feitos.`, 409); const vc = vencidas(it); need(!vc.length, `Matéria-prima vencida antes da fabricação: ${vc.join(', ')}. Corrija o lote na etapa 4 antes de ir para “${alvo.nome}”.`, 409); }
    if (alvo.exigeEstab) { const e = faltaEstab(it); need(!e.length, `Estabilidade: falta ${e.join(' e ')} antes de ir para “${alvo.nome}”.`, 409); }
    for (const c of alvo.exigeCampos || []) need(txt((it.campos || {})[c], 300), `Preencha “${rotuloCampo(f, c)}” antes de ir para “${alvo.nome}”.`, 409);
    for (const nome of alvo.exigeDocs || []) need((it.links || []).some(l => norm(l.nome) === norm(nome)), `Anexe o link de “${nome}” (em Links e pastas) antes de ir para “${alvo.nome}”.`, 409);
    if (alvo.exigeConferencia) { const u = (it.rodadas || []).slice(-1)[0]; need(u && u.resultado === 'ok', 'Nunca aprovar um rótulo com pendências: registre uma conferência das correções sem pendências antes da aprovação final.', 409); }
  }
  on('PUT', '/(\\w+)/negocios/([A-Za-z]?\\d+)/campos', async ([k, id], _, b) => {
    const f = cfg(k); need(f.local, 'Este processo não tem campos próprios.'); await negocio(k, id); const it = item(id); it.campos ||= {}; const legal = () => (it.campos.dataCiencia && it.campos.prazoDias ? require('./feriados').somaDias(it.campos.dataCiencia, Number(it.campos.prazoDias)) : ''), legalAntes = legal(); if (k === 'suplementos' && f.campos.some(c => c.k !== 'previsaoLab' && b[c.k] !== undefined && txt(b[c.k], 300) !== (it.campos[c.k] || ''))) exigeAberto(id);
    for (const c of f.campos || []) if (b[c.k] !== undefined) { const v = txt(b[c.k], 300); need(!c.opcoes || v === '' || c.opcoes.includes(v), `Valor inválido em “${c.rotulo}”.`); need(c.tipo !== 'date' || v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), `Data inválida em “${c.rotulo}”.`); need(c.tipo !== 'number' || v === '' || (Number(v) >= 0 && Number(v) < 1000), `Número inválido em “${c.rotulo}”.`); if (k === 'multas' && v && v !== (it.campos[c.k] || '')) { if (['dataCiencia', 'dataProtocolo'].includes(c.k)) need(IAM.dataOk(v) && v <= hoje(), `“${c.rotulo}” não pode ser no futuro.`); if (c.k === 'prazoDias') need(/^\d+$/.test(v) && +v >= 1 && +v <= 365, 'O prazo da defesa vai de 1 a 365 dias.'); } }
    if (k === 'multas') { const cc = { ...it.campos, ...Object.fromEntries(f.campos.filter(c => b[c.k] !== undefined).map(c => [c.k, txt(b[c.k], 300)])) }; need(!cc.dataProtocolo || !cc.dataCiencia || cc.dataProtocolo >= cc.dataCiencia, 'O protocolo da defesa não pode ser antes da data de ciência.'); }
    const autoAntes = (it.campos || {}).numeroAuto || ''; for (const c of f.campos || []) if (b[c.k] !== undefined) it.campos[c.k] = txt(b[c.k], 300);
    if (k === 'multas' && it.campos.numeroAuto && it.campos.numeroAuto !== autoAntes) { const l = mesmoAuto(id); if (l.length) it.notas.push({ em: agora(), por: 'sistema', t: `Atenção: o auto ${it.campos.numeroAuto} já está em outro cartão: ${l.map(z => `${z.titulo} (${z.etapa})`).join('; ')}` }); }
    const x = k === 'multas' && it.multa && (it.multa.resposta || (it.multa.respostas || []).length) ? null : d.locais[String(id)], novoLegal = legal();   // corrigir a ciência ou os dias refaz o prazo calculado; prazo digitado à mão é respeitado, com aviso
    if (x && novoLegal && novoLegal !== legalAntes) {
      if (!x.prazo || x.prazo === legalAntes) { x.prazo = novoLegal; it.notas.push({ em: agora(), por: 'sistema', t: `Prazo da defesa calculado: ${x.prazo} (ciência + ${it.campos.prazoDias} dias)` }); await espelhar(k, id); }
      else if (x.prazo !== novoLegal) it.notas.push({ em: agora(), por: 'sistema', t: `Atenção: pela data de ciência, o prazo da defesa seria ${novoLegal}, mas o cartão está com ${x.prazo}, informado à mão. Confira.` });
    } else if (x && novoLegal && !x.prazo) { x.prazo = novoLegal; it.notas.push({ em: agora(), por: 'sistema', t: `Prazo da defesa calculado: ${x.prazo} (ciência + ${it.campos.prazoDias} dias)` }); await espelhar(k, id); }
    save(); await automatizarCartao(k, id); return negocio(k, id);
  });
  on('PUT', '/(\\w+)/negocios/([A-Za-z]?\\d+)/dados', async ([k, id], _, b) => {   // respostas do questionário do cliente (alimentam o pedido da IA)
    const f = cfg(k); need(f.local && COM_IA.has(k), 'Este processo não usa os dados do questionário.'); await negocio(k, id); const it = item(id); it.dados ||= {};
    for (const c of new Set([...IA.CAMPOS, ...camposDe(k)])) if (b[c] !== undefined) it.dados[c] = txt(b[c], 1500);
    save(); await automatizarCartao(k, id); return negocio(k, id);
  });
  on('POST', '/(\\w+)/negocios/([A-Za-z]?\\d+)/rodada', async ([k, id], _, b, user) => {   // conferência das correções: repetida até não restar pendência
    const f = cfg(k); need(f.local && (f.etapas || []).some(e => e.exigeConferencia), 'Este processo não tem rodadas de conferência.'); await negocio(k, id);
    need(['ok', 'pendencias'].includes(b.resultado), 'Escolha: sem pendências ou com pendências.'); const t = txt(b.texto, 2000); need(b.resultado === 'ok' || t.length >= 5, 'Descreva as pendências que serão enviadas ao cliente por e-mail.');
    const it = item(id); (it.rodadas ||= []).push({ n: it.rodadas.length + 1, em: agora(), por: quem(user), resultado: b.resultado, texto: t }); it.notas.push({ em: agora(), por: quem(user), t: `Conferência das correções #${it.rodadas.length}: ${b.resultado === 'ok' ? 'sem pendências' : 'com pendências (reenviar ao cliente)'}` }); save(); return negocio(k, id);
  });
  on('POST', '/(\\w+)/negocios/([A-Za-z]?\\d+)/checklist', async ([k, id], _, b) => { await negocio(k, id); const t = txt(b.texto, 200); need(t, 'Escreva o item.'); const it = item(id); it.checklist.push({ t, ok: false }); save(); return negocio(k, id); });
  on('PUT', '/(\\w+)/negocios/([A-Za-z]?\\d+)/checklist/(\\d+)', async ([k, id, i], _, b, user) => { await negocio(k, id); const it = item(id), c = it.checklist[Number(i)]; need(c, 'Item não encontrado.', 404); c.ok = !!b.ok; c.manual = true; delete c.auto; c.por = c.ok ? quem(user) : ''; c.em = c.ok ? agora() : ''; save(); return negocio(k, id); });
  on('DELETE', '/(\\w+)/negocios/([A-Za-z]?\\d+)/checklist/(\\d+)', async ([k, id, i]) => { await negocio(k, id); item(id).checklist.splice(Number(i), 1); save(); return negocio(k, id); });
  on('POST', '/(\\w+)/negocios/([A-Za-z]?\\d+)/aprovacao', async ([k, id], _, b, user) => {
    await negocio(k, id); need(['aprovado', 'reprovado'].includes(b.decisao), 'Escolha aprovar ou reprovar.'); const por = (user && user.id) || 'sistema';
    const it = item(id);
    if (k === 'suplementos' && b.decisao === 'aprovado') { exigeAberto(id); const l = antesDeAprovar(it, id).filter(x => !x.ok), f = l.filter(x => x.obrig).map(x => x.t.toLowerCase()), j = l.filter(x => !x.obrig).map(x => x.t.toLowerCase()); need(!f.length, `Ainda não dá para aprovar. Falta: ${f.join('; ')}.`, 409); need(!j.length || txt(b.nota, 500).length >= 10, `Pendente: ${j.join('; ')}. Resolva ou escreva a justificativa na observação para aprovar assim mesmo.`, 409); }
    if (k === 'tabelas' && b.decisao === 'aprovado') { tabAberta(id); const l = antesTabela(id).filter(x => !x.ok), f = l.filter(x => x.obrig), j = l.filter(x => !x.obrig); need(!f.length, `Ainda não dá para aprovar. ${f.map(x => x.t).join(' ')}`, 409); need(!j.length || txt(b.nota, 500).length >= 10, `${j.map(x => x.t).join(' ')} Corrija ou escreva a justificativa na observação para aprovar assim mesmo.`, 409); }
    it.aprovacoes.push({ em: agora(), por, nome: quem(user), decisao: b.decisao, nota: txt(b.nota, 500) }); save(); if (k === 'suplementos') await automatizarCartao(k, id); return negocio(k, id);
  });
  on('POST', '/(\\w+)/negocios/([A-Za-z]?\\d+)/nota', async ([k, id], _, b, user) => { await negocio(k, id); const t = txt(b.texto, 1000); need(t, 'Escreva a nota.'); item(id).notas.push({ em: agora(), por: quem(user), t }); save(); return negocio(k, id); });
  on('POST', '/(\\w+)/negocios/([A-Za-z]?\\d+)/link', async ([k, id], _, b) => { await negocio(k, id); const u = urlOk(b.url); need(u, 'Link inválido (use http ou https).'); item(id).links.push({ nome: txt(b.nome, 80) || u, url: u }); if (k === 'multas') docMulta(item(id), b.nome); if (k === 'suplementos') aoAnexar(item(id), b.nome); save(); await automatizarCartao(k, id); return negocio(k, id); });
  on('DELETE', '/(\\w+)/negocios/([A-Za-z]?\\d+)/link/(\\d+)', async ([k, id, i]) => { await negocio(k, id); const it = item(id), l = it.links[Number(i)]; if (k === 'suplementos' && l && cfg(k).documentos.some(x => norm(x) === norm(l.nome)) && !/^Resultado do estudo/.test(l.nome)) exigeAberto(id); if (l && l.arq) fs.rmSync(path.join(dirImg(id), l.arq), { force: true }); it.links.splice(Number(i), 1); save(); return negocio(k, id); });
  // PDFs anexados em "Links e pastas" (até 8 MB cada); ficam no disco do app e entram na lista de links como arquivo
  on('POST', '/(\\w+)/negocios/([A-Za-z]?\\d+)/arquivo', async ([k, id], _, b, user) => {
    await negocio(k, id); const it = item(id), buf = Buffer.from(String((b && b.dados) || '').replace(/^data:[^,]*,/, ''), 'base64');
    need(buf.length && buf.length <= 8e6, 'O PDF passa de 8 MB.'); need(buf.slice(0, 5).toString('latin1') === '%PDF-', 'O arquivo não é um PDF.'); need((it.links || []).filter(l => l.arq).length < 30, 'No máximo 30 PDFs por card.');
    const aid = crypto.randomBytes(5).toString('hex'), arq = `link-${aid}.pdf`, dd = dirImg(id); fs.mkdirSync(dd, { recursive: true }); fs.writeFileSync(path.join(dd, arq), buf);
    const nome = txt(b.nome, 80) || txt(b.arquivo, 80).replace(/\.pdf$/i, '') || 'PDF'; (it.links ||= []).push({ nome, url: 'arquivo:' + aid, arq, aid, tipo: 'pdf', tam: buf.length }); if (k === 'multas') docMulta(it, nome); if (k === 'suplementos') aoAnexar(it, nome);
    it.notas.push({ em: agora(), por: quem(user), t: `PDF anexado: ${nome}` }); save(); await automatizarCartao(k, id); return negocio(k, id);
  });
  on('GET', '/(\\w+)/negocios/([A-Za-z]?\\d+)/arquivo/(\\w+)', async ([k, id, aid]) => {
    await negocio(k, id); const l = (item(id).links || []).find(x => x.aid === aid && x.arq); need(l, 'Arquivo não encontrado.', 404); const f = path.join(dirImg(id), l.arq); need(fs.existsSync(f), 'Arquivo não encontrado.', 404);
    return { nome: l.nome.replace(/[\\/:*?"<>|]/g, '-') + '.' + (l.tipo || 'pdf'), mime: TIPOS_ANEXO[l.tipo || 'pdf'], dados: fs.readFileSync(f).toString('base64') };
  });
  // Conferência por IA (modo assistido): gera o pedido com os dados do cliente e registra o resultado da IA no histórico.
  async function dadosDoCliente(id, k) {
    if (k && FUNIS[k] && FUNIS[k].local) return camposDe(k, (d.itens[String(id)] || {}).dados).filter(c => ((d.itens[String(id)] || {}).dados || {})[c]).map(c => ({ rotulo: c.replace(/^./, x => x.toUpperCase()), valor: d.itens[String(id)].dados[c] }));
    const cn = await funil.camposNegocio(), r = (await bitrix.call('crm.deal.get', { id })).result || {}, out = [];
    for (const rot of IA.CAMPOS) { const f = cn[rot]; if (!f) continue; let v = r[f.cod]; if (Array.isArray(v)) v = v.map(x => f.itens[String(x)] || x).join(', '); else if (v != null && f.itens[String(v)]) v = f.itens[String(v)]; if (v != null && String(v).trim() && String(v) !== '0') out.push({ rotulo: rot.replace(/^./, c => c.toUpperCase()), valor: String(v).slice(0, 1500) }); }
    return out;
  }
  on('GET', '/(\\w+)/negocios/([A-Za-z]?\\d+)/ia/pedido', async ([k, id]) => {
    need(COM_IA.has(k), 'Este processo não tem conferência por IA.'); const n = await negocio(k, id), emp = n.empresaId ? ((await bx.listar().catch(() => [])).find(e => e.id === n.empresaId) || {}).nome : '', dados = await dadosDoCliente(id, k);
    if (k === 'suplementos') { const fatos = fatosSupl(await montaSupl(id)); return { pedido: `${IAS.SISTEMA}\n\n${IAS.pedidoRotulo({ produto: n.titulo, fatos }).split('COMO RESPONDER')[0]}COMO RESPONDER\n- Uma linha por item: NÚMERO | OK ou ATENÇÃO ou ERRO | explicação curta com o trecho do rótulo.\n- Depois das linhas, escreva "RESUMO:" com 2 frases.`, dados, regras: IAS.REGRAS }; }
    return { pedido: IA.montarPedido({ titulo: n.titulo, empresa: emp, dados }), dados, regras: IA.REGRAS };
  });
  on('POST', '/(\\w+)/negocios/([A-Za-z]?\\d+)/ia/resultado', async ([k, id], _, b, user) => {
    need(COM_IA.has(k), 'Este processo não tem conferência por IA.'); await negocio(k, id);
    const RG = regrasDe(k), lido = IA.interpretar(b.resposta, RG.length), itens = ( Array.isArray(b.itens) && b.itens.length ? b.itens.filter(x => x && typeof x === 'object').map(x => ({ n: Number(x.n), status: ['ok', 'atencao', 'erro'].includes(x.status) ? x.status : 'atencao', nota: txt(x.nota, 400) })).filter(x => x.n >= 1 && x.n <= RG.length) : lido.itens).map(x => ({ ...x, t: RG[x.n - 1] }));
    need(itens.length || txt(b.resposta, 20000), 'Cole a resposta da IA.'); const it = item(id), reg = { em: agora(), por: quem(user), fonte: txt(b.fonte, 60) || 'IA do cliente (CoPilot do Bitrix24)', resposta: txt(b.resposta, 20000), itens, resumo: txt(b.resumo, 600) || lido.resumo, situacao: IA.situacao(itens), revisado: !!b.revisado };
    (it.ia ||= []).push(reg); if (k === 'suplementos') seErro(it, reg); it.notas.push({ em: agora(), por: quem(user), t: `Conferência por IA registrada (${reg.situacao === 'ok' ? 'sem apontamentos' : reg.situacao === 'erros' ? 'com erros apontados' : reg.situacao === 'atencao' ? 'com pontos de atenção' : 'sem itens classificados'}) — não substitui a dupla checagem` }); save(); return negocio(k, id);
  });
  on('GET', '/empresas-fatura', async () => (fin ? fin.empresas.all().filter(e => e.ativa !== false && !e.demo).map(e => ({ id: e.id, nome: e.nome })) : []));
  on('GET', '/config', async () => d.config);
  // Prepara (renomeia e ajusta as etapas de) um funil vazio do Bitrix24 para ser o funil único "Serviços técnicos".
  on('POST', '/servicos/preparar', async (_, __, b) => {
    need(bitrix.enabled, 'Conecte o webhook do Bitrix24 primeiro.', 409); const simular = b.simular !== false, cat = Number(b.cat || d.config.servicosCat); need(cat > 0, 'Informe o número do funil.');
    const cats = (await bitrix.call('crm.dealcategory.list', { select: ['ID', 'NAME'] })).result || [], c = cats.find(x => String(x.ID) === String(cat)); need(c, `O funil ${cat} não existe neste portal.`, 404);
    const deals = (await bitrix.call('crm.deal.list', { filter: { CATEGORY_ID: cat }, select: ['ID', 'COMMENTS'] })).result || []; need(deals.every(x => /Gerido no app Nutrimix/.test(x.COMMENTS || '')), `O funil "${c.NAME}" tem negócios que não são do app. Escolha um funil vazio.`, 409);
    const rows = (await bitrix.call('crm.status.list', { filter: { ENTITY_ID: `DEAL_STAGE_${cat}` }, order: { SORT: 'ASC' } })).result || [], P = rows.filter(r => !r.SEMANTICS), S = rows.filter(r => r.SEMANTICS === 'S'), Fl = rows.filter(r => r.SEMANTICS === 'F');
    need(P.length && S.length && Fl.length, 'O funil não tem as etapas de início, ganho e perda esperadas.', 409);
    const plano = [{ acao: 'renomear funil', de: c.NAME, para: 'Serviços técnicos' }, { acao: 'renomear etapa', id: P[0].ID, de: P[0].NAME, para: 'Em andamento' }];
    if (P[1]) plano.push({ acao: 'renomear etapa', id: P[1].ID, de: P[1].NAME, para: 'Aguardando cliente' }); else plano.push({ acao: 'criar etapa', para: 'Aguardando cliente' });
    for (const r of P.slice(2)) plano.push({ acao: 'remover etapa', id: r.ID, de: r.NAME });
    plano.push({ acao: 'renomear etapa', id: S[0].ID, de: S[0].NAME, para: 'Concluído' }, { acao: 'renomear etapa', id: Fl[0].ID, de: Fl[0].NAME, para: 'Cancelado' });
    for (const r of [...S.slice(1), ...Fl.slice(1)]) plano.push({ acao: 'remover etapa', id: r.ID, de: r.NAME });
    if (simular) return { simulacao: true, cat, plano };
    for (const x of plano) {
      if (x.acao === 'renomear funil') await bitrix.call('crm.dealcategory.update', { id: cat, fields: { NAME: x.para } });
      else if (x.acao === 'renomear etapa') { if (x.de !== x.para) await bitrix.call('crm.status.update', { id: x.id, fields: { NAME: x.para } }); }
      else if (x.acao === 'criar etapa') await bitrix.call('crm.status.add', { fields: { ENTITY_ID: `DEAL_STAGE_${cat}`, STATUS_ID: `C${cat}:AGUARDA`, NAME: x.para, SORT: 20 } });
      else if (x.acao === 'remover etapa') await bitrix.call('crm.status.delete', { id: x.id });
    }
    d.config.servicosCat = String(cat); save(); await funil.estagios(cat, true); store.log('demandas', `Funil ${cat} preparado como "Serviços técnicos"`);
    return { cat, plano, etapas: (await funil.estagios(cat, true)).map(e => e.nome) };
  });
  // Reenvia ao Bitrix24 o resumo dos cartões que ainda não foram espelhados (por exemplo, criados antes de preparar o funil).
  on('POST', '/servicos/espelhar', async () => { let n = 0; for (const x of Object.values(d.locais)) { await espelhar(x.processo, x.id); n++; } return { cartoes: n, comErro: Object.values(d.locais).filter(x => (d.itens[x.id] || {}).sincErro).length }; });
  on('PUT', '/config', async (_, __, b) => { if (b.empresaFaturaId !== undefined) { need(!b.empresaFaturaId || (fin && fin.empresas.get(String(b.empresaFaturaId))), 'Empresa não encontrada em Contas.'); d.config.empresaFaturaId = String(b.empresaFaturaId || ''); } if (b.suplementosCat !== undefined) d.config.suplementosCat = String(b.suplementosCat).replace(/\D/g, ''); save(); return d.config; });
  // Serviço pontual: gera as duas cobranças (50% entrada + 50% final) em Contas a receber, ligadas ao negócio.
  async function gerarCobranca(k, id, b, user) {
    need(COBRA.has(k) && fin, 'Este processo não usa cobrança de serviço pontual.'); const n = await negocio(k, id), it = item(id); need(!it.cobranca, 'Este negócio já tem cobrança gerada.');
    const valor = r2(Number(b.valor)); need(Number.isFinite(valor) && valor >= 2 && valor < 1e8, 'Informe o valor total do serviço.'); const emp = String(b.empresaId || d.config.empresaFaturaId || ''); need(emp && fin.empresas.get(emp), 'Escolha a empresa que vai faturar (Contas).');
    const ok = x => !x || /^\d{4}-\d{2}-\d{2}$/.test(x), hj = hoje(); need(ok(b.vencEntrada) && ok(b.vencFinal), 'Data inválida.');
    const nomeEmp = (await bx.listar().catch(() => [])).find(e => e.id === n.empresaId); const entrada = r2(valor / 2), fim = r2(valor - entrada);
    const ctx = { formas: fin.formas.all(), condicoes: fin.condicoes.all(), hoje: hj }, mk = (desc, v, venc) => { const [l] = C.criarLancamentos({ empresaId: emp, descricao: `${n.titulo} — ${desc}`.slice(0, 200), cliente: (nomeEmp && nomeEmp.nome) || n.titulo, categoria: 'Serviços pontuais', valor: v, venc, forma: 'PIX', parcelas: 1, obs: `Negócio #${id} (${FUNIS[k].nome})` }, 'receber', ctx); return { ...l, demandaId: String(id), demandaProcesso: k }; };
    const l1 = mk('entrada (50%)', entrada, b.vencEntrada || hj), l2 = mk('final (50%)', fim, b.vencFinal || n.prazo || require('./feriados').somaDias(hj, 15));
    fin.receber.add([l1, l2]); it.cobranca = { valor, entradaId: l1.id, finalId: l2.id, liberacoes: [], por: quem(user), em: agora() }; it.notas.push({ em: agora(), por: quem(user), t: `Cobrança gerada: R$ ${valor.toFixed(2).replace('.', ',')} em duas parcelas (entrada e final)` }); save(); store.log('demandas', `Cobrança 50/50 gerada para o negócio ${id}`); return negocio(k, id);
  }
  on('POST', '/(\\w+)/negocios/([A-Za-z]?\\d+)/cobranca', async ([k, id], _, b, user) => gerarCobranca(k, id, b, user));
  on('DELETE', '/(\\w+)/negocios/([A-Za-z]?\\d+)/cobranca', async ([k, id]) => { await negocio(k, id); const it = item(id), c = it.cobranca; need(c, 'Não há cobrança neste negócio.'); need(!pago(c.entradaId) && !pago(c.finalId), 'Há parcela já paga: desfaça a baixa em Contas antes de cancelar.', 409); fin.receber.remove(c.entradaId); fin.receber.remove(c.finalId); delete it.cobranca; save(); return negocio(k, id); });
  on('POST', '/(\\w+)/negocios/([A-Za-z]?\\d+)/liberar', async ([k, id], _, b, user) => { await negocio(k, id); const it = item(id), c = it.cobranca; need(c, 'Não há cobrança neste negócio.'); need(['inicio', 'final'].includes(b.qual), 'Escolha o que liberar.'); const motivo = txt(b.motivo, 300); need(motivo.length >= 5, 'Explique o motivo da liberação.'); (c.liberacoes ||= []).push({ qual: b.qual, por: quem(user), em: agora(), motivo }); it.notas.push({ em: agora(), por: quem(user), t: `Liberado sem pagamento (${b.qual === 'inicio' ? 'entrada' : 'final'}): ${motivo}` }); save(); return negocio(k, id); });
  on('PUT', '/suplementos/config', async (_, __, b) => { const c = String(b.suplementosCat || '').replace(/\D/g, ''); d.config.suplementosCat = c; save(); return { suplementosCat: c }; });
  on('GET', '/suplementos/config', async () => d.config);
  on('POST', '/formulario/entrada/token', async () => { const t = crypto.randomBytes(24).toString('base64url'); d.formHash = hashTok(t); save(); store.log('demandas', 'Token da entrada pelo formulário gerado'); return { token: t }; });
  on('GET', '/formulario/entrada/estado', async () => ({ ativa: !!d.formHash, processos: LOCAIS_FORM, base: baseExterna() }));
  const dossieDe = async (k, id) => {   // registro de aprovação: linha do tempo completa com selo de integridade (SHA-256 do conteúdo)
    const n = await negocio(k, id), f = cfg(k), it = item(id);
    const conteudo = { processo: f.nome, id: n.id, titulo: n.titulo, etapa: n.etapaNome, empresaId: n.empresaId, prazo: n.prazo, prioridade: n.prioridade, origem: it.origem || '', campos: (f.campos || []).map(c => ({ rotulo: c.rotulo, valor: (it.campos || {})[c.k] || '' })), documentos: n.documentos, links: n.links, aprovacoes: it.aprovacoes || [], rodadas: it.rodadas || [], conferenciaIa: (it.ia || []).map(x => ({ em: x.em, por: x.por, fonte: x.fonte, situacao: x.situacao, resumo: x.resumo, itens: x.itens.filter(i => i.status !== 'ok') })), calculo: it.calculo ? { em: it.calculo.em, por: it.calculo.por, texto: it.calculo.texto } : null, memorial: it.memorial ? { em: it.memorial.em, por: it.memorial.por, texto: it.memorial.texto } : null, artigos: it.artigos || [], cobranca: n.cobranca, checklist: n.checklist, historico: it.notas || [] };
    const emp = n.empresaId ? ((await bx.listar().catch(() => [])).find(e => e.id === n.empresaId) || {}).nome || '' : '';
    return { ...conteudo, empresa: emp, geradoEm: agora(), regrasIa: IA.REGRAS, selo: crypto.createHash('sha256').update(JSON.stringify(conteudo)).digest('hex') };
  };
  on('GET', '/(\\w+)/negocios/([A-Za-z]?\\d+)/dossie', async ([k, id]) => dossieDe(k, id));
  on('GET', '/(\\w+)/negocios/([A-Za-z]?\\d+)/dossie-word', async ([k, id], u) => {   // o mesmo dossiê, em Word
    const x = await dossieDe(k, id), docx = require('./dossieDocx').gerar(x);
    return { nome: `Dossiê de aprovação - ${x.titulo}.docx`.replace(/%/g, ' pct').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' '), mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', dados: docx.toString('base64') };
  });
  on('POST', '/solicitacoes/entrada/token', async () => { const t = crypto.randomBytes(24).toString('base64url'); d.entradaHash = hashTok(t); save(); store.log('demandas', 'Token da entrada por e-mail gerado'); return { token: t }; });
  on('GET', '/solicitacoes/entrada/estado', async () => ({ ativa: !!d.entradaHash, recebidos: d.vistos.length, base: baseExterna() }));
  on('POST', '/avisar', async (_, __, b) => avisar({ simular: !!b.simular }));
  return { avisar, tokenEntradaOk, ultimaTriagem: () => ultimaTriagem, entradaEmail, entradaFormulario, fechamento, importarFormularios, sincronizarServicos, reconciliarEspelho, automatizar, automatizarCartao, proximoPasso, dados: () => d,
    async handle(method, pathname, u, readBody, user) {
      for (const [m, re, h] of routes) { const g = m === method && pathname.match(re); if (g) return { json: await h(g.slice(1), u, ['POST', 'PUT'].includes(method) ? await readBody() : {}, user) }; }
      return null;
    } };
}
module.exports = { createDemandasApi, FUNIS };
