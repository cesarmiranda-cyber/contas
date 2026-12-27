'use strict';
// CRM DEXSATA — módulo "faturas": #faturas (Faturas e cobrança das parceiras, página 23 do layout). Contrato: crm/ARQUITETURA.md.
// O Asaas não está conectado: nada aqui emite boleto ou PIX. A fatura fica no funil Faturas do Bitrix24 (D.faturas.criar), a
// parceira a vê no Portal sem boleto e o recebimento é registrado à mão. E-mail e WhatsApp também não estão: a régua de cobrança
// monta o texto de cada lembrete, a pessoa envia pelos canais do escritório e registra com "Marquei como enviado" (campo REGUA).
// Parcelas de acordo são conta de terceiros e têm tela própria (#acordos): aqui entram só na "Separação de valores".
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');
const D = require('../dominio');
const { Erro, dx } = D;

const SELO_MS = 60000;
const FUNIL = 'Faturas', FUNIS_DE_CASO = ['Indicações', 'Trabalhista'];
const PACOTE = 'Pacote mensal', ORCAMENTO = 'Orçamento', ACORDO = 'Parcela de acordo', CANCELADA = 'Cancelada', REPASSE = 'Recebida · aguardando repasse';
const TIPOS = { pacote: PACOTE, orcamento: ORCAMENTO, outras: '' };
const TIPO_ID = { [PACOTE]: 'pacote', [ORCAMENTO]: 'orcamento', '': 'outras' };
const NOME_DO_TIPO = { pacote: 'Pacote mensal', orcamento: 'Orçamento', outras: 'Outras receitas' };
const SITUACOES = ['pagas', 'a_vencer', 'vencidas', 'canceladas'];
const GRUPO = { paga: 'pagas', aguardando_repasse: 'pagas', a_vencer: 'a_vencer', vence_em_breve: 'a_vencer', vencida: 'vencidas', cancelada: 'canceladas' };
const ABERTAS = ['a_vencer', 'vence_em_breve', 'vencida'];
const ETAPA_DA_SITUACAO = { a_vencer: 'A vencer', vence_em_breve: 'Vence em breve', vencida: 'Vencida' };
// Régua da página 23: cada lembrete, em dias contados do vencimento.
const PASSOS = [['D-3', -3], ['D0', 0], ['D+3', 3], ['D+10', 10]];
const CODIGOS = PASSOS.map(([p]) => p);
const MOTIVOS = {
  ja_gerada: 'já tem a fatura do pacote desta competência',
  venceu: 'o dia de vencimento desta competência já passou: a fatura nasceria vencida',
  sem_cadastro: 'sem valor do pacote mensal ou sem dia de vencimento no cadastro da empresa',
};
const MAX_LINHAS = 300;
const LOTE_GERAR = 10, RODADA_MS = 15000;       // gerar faturas: faturas e tempo por POST (a tela manda as restantes de novo)
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// ---------- entrada do navegador ----------
const vazio = (v) => v === undefined || v === null || v === '';
function idDe(v, rotulo) {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^[1-9]\d{0,14}$/.test(s)) throw new Erro(400, `${rotulo}: identificador inválido.`);
  return Number(s);
}
function umDe(v, lista, rotulo) {
  if (typeof v !== 'string' || !lista.includes(v)) throw new Erro(400, `${rotulo}: escolha uma das opções.`);
  return v;
}
const opcional = (v, lista, rotulo) => (vazio(v) ? '' : umDe(v, lista, rotulo));
function mesDe(v, rotulo) {
  if (typeof v !== 'string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(v)) throw new Erro(400, `${rotulo}: use AAAA-MM.`);
  return v;
}
function dataDe(v, rotulo) {
  if (vazio(v)) throw new Erro(400, `${rotulo}: informe a data.`);
  if (typeof v !== 'string' || v.length !== 10 || D.dia(v) !== v || v < '2000-01-01' || v > '2099-12-31') throw new Erro(400, `${rotulo}: data inválida.`);
  return v;
}
function idsDe(v, rotulo) {
  if (!Array.isArray(v) || !v.length) throw new Erro(400, `${rotulo}: escolha pelo menos uma.`);
  if (v.length > 200) throw new Erro(400, `${rotulo}: no máximo 200 de cada vez.`);
  const ids = v.map((x) => idDe(x, rotulo));
  if (new Set(ids).size !== ids.length) throw new Erro(400, `${rotulo}: há item repetido.`);
  return ids;
}
// Número do caso como o CRM escreve (SOL-2026-0981, TRB-2026-0042). Vazio = sem caso.
function numeroDeCaso(v) {
  if (vazio(v)) return '';
  const s = typeof v === 'string' ? v.trim().toUpperCase() : '';
  if (!/^(SOL|TRB)-\d{4}-\d{4,6}$/.test(s)) throw new Erro(400, 'Caso: use o número do caso, por exemplo SOL-2026-0981.');
  return s;
}

// ---------- datas e textos ----------
const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86400000);
function somaMes(mes, n) {
  const d = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const mesPorExtenso = (mes) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;
const br = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
const reais = (n) => `R$ ${Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const centavos = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const soma = (lista, valor) => centavos(lista.reduce((t, x) => t + (Number(valor(x)) || 0), 0));
const competencias = (hoje) => [hoje.slice(0, 7), somaMes(hoje.slice(0, 7), 1)];
const mesDa = (f) => f.competencia || (f.vence || '').slice(0, 7);
function avisoDias(ctx) {
  const n = Number(D.param(ctx, 'fatura_aviso_dias'));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}
// Percentual do escritório, ou null quando não foi definido em Parâmetros (a tela mostra o colchete do layout).
function percentual(ctx, chave) {
  const v = D.param(ctx, chave);
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
// Só endereço comum (letras, números, ".", "_", "+" e "-"; um "@"; domínio com ponto). O e-mail vem do Bitrix24 e vai para um
// link mailto: na tela, onde "?", "&", "=", "%", "#", "/" e "," virariam cópia oculta, assunto ou outro destinatário.
const EMAIL = /^[\p{L}\p{N}._+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.[\p{L}\p{N}-]{2,}$/u;
const emailDe = (v) => { const s = String(v || '').trim(); return s.length <= 200 && EMAIL.test(s) ? s : ''; };
// Número para o endereço wa.me: só dígitos, com o 55. Formato que não dá para reconhecer fica sem número.
function whats(telefone) {
  const d = String(telefone || '').replace(/\D/g, '').replace(/^0+/, '');
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return (d.length === 12 || d.length === 13) && d.startsWith('55') ? d : '';
}
const primeiroNome = (nome) => String(nome || '').trim().split(/\s+/)[0] || '';

// Vencimento do pacote: o dia de vencimento da parceira no mês da competência (o último dia, se o mês for mais curto) e, se cair
// em fim de semana ou feriado, o próximo dia útil.
function vencimentoDo(competencia, diaVenc) {
  const ultimo = new Date(Date.UTC(Number(competencia.slice(0, 4)), Number(competencia.slice(5, 7)), 0)).getUTCDate();
  const original = `${competencia}-${String(Math.min(diaVenc, ultimo)).padStart(2, '0')}`;
  let vence = original;
  while (!R.diaUtil(vence)) vence = R.somaDias(vence, 1);
  return { vence, original };
}

// ---------- régua de cobrança ----------
// Cada lembrete marcado entra no campo REGUA como "D+3 · <instante ISO> · <quem marcou>". Os dados de exemplo antigos guardam só
// o código ("D+3"): valem como marcados, sem hora.
function marcas(regua) {
  const m = new Map();
  for (const t of regua || []) {
    const [codigo, quando = '', ...quem] = String(t).split(' · ');
    const passo = codigo.trim();
    if (!CODIGOS.includes(passo) || m.has(passo)) continue;
    const ms = /^\d{4}-\d{2}-\d{2}T/.test(quando) ? Date.parse(quando) : NaN;
    m.set(passo, { quando: Number.isNaN(ms) ? '' : new Date(ms).toISOString(), quem: quem.join(' · ').trim() });
  }
  return m;
}
// O lembrete da vez é o último que a data já alcançou; se ele já foi marcado, não há o que enviar hoje.
function reguaDe(f, hoje) {
  if (!f.vence) return null;
  const atraso = diasEntre(f.vence, hoje), feitos = marcas(f.regua);
  const passos = PASSOS.map(([passo, dias]) => {
    const marca = feitos.get(passo);
    return { passo, dia: R.somaDias(f.vence, dias), alcancado: atraso >= dias, marcado: !!marca, quando: marca ? marca.quando : '', quem: marca ? marca.quem : '' };
  });
  const vez = passos.filter((p) => p.alcancado).pop() || null, proximo = passos.find((p) => !p.alcancado) || null, ultimo = passos.filter((p) => p.marcado).pop() || null;
  return {
    passos, devido: vez && !vez.marcado ? vez.passo : '',
    proximo: proximo ? { passo: proximo.passo, dia: proximo.dia } : null,
    ultimo: ultimo ? { passo: ultimo.passo, quando: ultimo.quando, quem: ultimo.quem } : null,
  };
}
// Texto do lembrete para o financeiro da parceira (ou para o cliente, na fatura de cliente direto). Vai como rascunho: a pessoa
// confere, envia pelo e-mail ou WhatsApp do escritório e só então marca como enviado.
function lembrete(passo, f, hoje, encargos) {
  const parceira = !!f.empresaId, nome = parceira ? f.empresa : primeiroNome(f.cliente);
  const ola = parceira ? `Olá, equipe financeira da ${f.empresa}!` : nome ? `Olá, ${nome}!` : 'Olá!';
  const fatura = `a fatura "${f.titulo}" da DEXSATA, no valor de ${reais(f.valor)}`;
  const onde = parceira ? ' Ela está no Portal do Parceiro, em Faturas.' : '';
  const pagar = [f.boleto ? `Boleto: ${f.boleto}` : '', f.pix ? `PIX copia e cola: ${f.pix}` : ''].filter(Boolean).join('\n');
  const dias = diasEntre(f.vence, hoje);
  const atualizado = encargos ? ` Com a multa de ${reais(encargos.multa)} e os juros de ${reais(encargos.jurosDia)} por dia de atraso, o valor atualizado hoje é ${reais(encargos.total)}.` : '';
  const comprovante = 'Se o pagamento já foi feito, responda a esta mensagem com o comprovante, para darmos baixa.';
  const corpo = {
    'D-3': `Lembramos que ${fatura}, vence em ${br(f.vence)}.${onde}`,
    D0: `Hoje (${br(f.vence)}) vence ${fatura}.${onde}`,
    'D+3': `${fatura.replace(/^a/, 'A')}, venceu em ${br(f.vence)} e consta em aberto há ${dias} dias.${atualizado} Pedimos a gentileza de regularizar o pagamento.`,
    'D+10': `${fatura.replace(/^a/, 'A')}, venceu em ${br(f.vence)} e segue em aberto há ${dias} dias.${atualizado} Pedimos a regularização com urgência${parceira ? ': sem ela, o acesso ao Portal do Parceiro pode ser suspenso' : ''}.`,
  }[passo];
  const fecho = passo === 'D-3' || passo === 'D0' ? 'Se o pagamento já foi feito, por favor desconsidere esta mensagem. Em caso de dúvida, é só responder.' : comprovante;
  const texto = [ola, corpo, pagar, fecho, 'Equipe financeira DEXSATA'].filter(Boolean).join('\n\n');
  const assunto = `DEXSATA · ${f.titulo} · ${passo === 'D-3' ? `vence em ${br(f.vence)}` : passo === 'D0' ? 'vence hoje' : `em aberto desde ${br(f.vence)}`}`;
  return { passo, assunto, texto };
}

// ---------- leitura ----------
// O funil nunca é lido inteiro numa leitura só: o Bitrix24 devolve do negócio mais novo para o mais antigo, cada leitura para em
// TETO e as pagas e canceladas só crescem. As em aberto (com as parcelas aguardando repasse) vêm numa leitura, as encerradas
// noutra; a que passa do teto vira aviso na tela (cortado). Com as encerradas cortadas, o que foi pago e repassado no mês é lido
// à parte, pelas datas: as somas do mês não perdem nada. Tudo em lote: nunca um pedido por fatura.
const TETO = 3000, LOTE = 50;
const lotes = (lista, n) => { const l = []; for (let i = 0; i < lista.length; i += n) l.push(lista.slice(i, i + n)); return l; };
// Até TETO; um a mais lido só diz que a lista passou do teto (sem confundir com uma lista de TETO exatos).
async function ateOTeto(bx, filtro) {
  const l = await bx.negocios(FUNIL, filtro, { max: TETO + 1 });
  return { lista: l.slice(0, TETO), cortada: l.length > TETO };
}
// Os casos com orçamento aprovado pela parceira que não terminaram sem êxito nem foram cancelados: candidatos ao cartão "Orçamentos
// aprovados sem fatura".
const TIPO_PERDIDO = 'P';
async function orcamentosAprovados(bx) {
  const etapas = ((await bx.dic()).etapas['Indicações'] || []).filter((e) => e.tipo !== TIPO_PERDIDO).map((e) => e.id);
  return bx.negocios('Indicações', { [dx('ORCSIT')]: await bx.lista('ORCSIT', 'Aprovado'), STAGE_ID: etapas }, { max: TETO });
}
// Destes, os que ainda não têm fatura de orçamento (cancelada não conta). Com as faturas encerradas cortadas pelo teto, as dos
// casos que sobraram são procuradas pelo caso: fatura antiga não some e o mesmo orçamento não é cobrado de novo.
async function semFatura(ctx, aprovados, brutas, cortada) {
  if (!aprovados.length) return [];
  const bx = ctx.bx, [orcamento, cancelada] = await Promise.all([bx.lista('FATTIPO', ORCAMENTO), bx.etapa(FUNIL, CANCELADA)]);
  const comFatura = (faturas) => new Set(faturas.filter((d) => String(d[dx('FATTIPO')] ?? '') === String(orcamento) && d.STAGE_ID !== cancelada).map((d) => Number(d[dx('CASO')]) || 0));
  const tem = comFatura(brutas), faltam = aprovados.filter((d) => !tem.has(Number(d.ID)));
  if (!cortada || !faltam.length) return faltam;
  const antigas = comFatura((await Promise.all(lotes(faltam.map((d) => Number(d.ID)), LOTE).map((lote) => bx.negocios(FUNIL, { [dx('CASO')]: lote, [dx('FATTIPO')]: orcamento })))).flat());
  return faltam.filter((d) => !antigas.has(Number(d.ID)));
}
async function carregar(ctx) {
  const bx = ctx.bx, mes = ctx.hoje().slice(0, 7);
  const etapas = (await bx.dic()).etapas[FUNIL] || [], de = (quais) => etapas.filter(quais).map((e) => e.id);
  const noMes = (campo) => ({ [`>=${dx(campo)}`]: `${mes}-01`, [`<${dx(campo)}`]: `${somaMes(mes, 1)}-01` });
  // Os usuários (do contexto que vem depois) saem junto com as listas, e não numa rodada só deles.
  const [parceiras, abertas, encerradas, aprovados] = await Promise.all([
    bx.empresas({ COMPANY_TYPE: IDS.tipoEmpresaParceira }), ateOTeto(bx, { STAGE_ID: de((e) => e.tipo === 'A') }), ateOTeto(bx, { STAGE_ID: de((e) => e.tipo !== 'A') }),
    orcamentosAprovados(bx), bx.usuarios(),
  ]);
  const doMes = encerradas.cortada
    ? (await Promise.all([bx.negocios(FUNIL, { STAGE_ID: de((e) => e.nome === 'Paga'), ...noMes('PAGOEM') }), bx.negocios(FUNIL, noMes('REPEM'))])).flat()
    : [];
  const porId = new Map();
  for (const d of [...abertas.lista, ...encerradas.lista, ...doMes]) porId.set(Number(d.ID), d);
  const brutas = [...porId.values()], pendentes = await semFatura(ctx, aprovados, brutas, abertas.cortada || encerradas.cortada);
  return { brutas, parceiras, pendentes, cortado: { abertas: abertas.cortada, encerradas: encerradas.cortada } };
}
// Os casos das faturas que vão para a tela (as da tabela e as em aberto): número do caso, cliente e contato do cliente direto.
// Só esses, de LOTE em LOTE, nos dois funis ao mesmo tempo (um id é de um funil só: o que um acha o outro não acha), na ordem
// dos funis — em vez de Trabalhista esperar Indicações para ler só os que faltaram. Na tela, D.juntos põe tudo num batch só.
async function casosDe(ctx, ids) {
  const faltam = [...new Set(ids)].filter((id) => id > 0);
  if (!faltam.length) return [];
  const porFunil = await Promise.all(FUNIS_DE_CASO.map(async (funil) => (await Promise.all(lotes(faltam, LOTE).map((lote) => ctx.bx.negocios(funil, { ID: lote })))).flat()));
  const vistos = new Set(), casos = [];
  for (const d of porFunil.flat()) if (!vistos.has(Number(d.ID))) { vistos.add(Number(d.ID)); casos.push(d); }
  return casos;
}
function contatoDe(c, f, parceiras) {
  if (f.empresaId) {
    const p = parceiras.get(f.empresaId) || c.empresas.get(f.empresaId) || {};
    return { para: 'parceira', nome: f.empresa, email: emailDe(p.finEmail), whats: whats(p.finWhats) };
  }
  const caso = f.casoId ? c.casos.get(f.casoId) : null, pessoa = caso ? c.contatos.get(Number(caso.CONTACT_ID) || 0) : null;
  return { para: 'cliente', nome: f.cliente, email: emailDe(pessoa && pessoa.email), whats: whats(pessoa && pessoa.telefone) };
}
function linhaDe(ctx, c, f, hoje, aviso, parceiras) {
  const situacao = D.faturas.situacao(f, hoje, aviso), aberta = ABERTAS.includes(situacao);
  const encargos = situacao === 'vencida' ? D.faturas.encargos(ctx, f, hoje) : null;
  const regua = aberta ? reguaDe(f, hoje) : null;
  return {
    id: f.id, titulo: f.titulo, tipo: TIPO_ID[f.tipo] || 'outras', empresaId: f.empresaId, empresa: f.empresa, cliente: f.cliente,
    casoId: f.casoId, numeroCaso: f.numeroCaso, competencia: f.competencia, vencimento: f.vence, valor: f.valor,
    etapa: f.etapa, situacao, grupo: GRUPO[situacao], desatualizada: aberta && f.etapa !== ETAPA_DA_SITUACAO[situacao],
    pagoEm: f.pagoEm, valorPago: f.valorPago, multa: f.multa, criadoEm: f.criadoEm,
    atraso: situacao === 'vencida' && f.vence ? diasEntre(f.vence, hoje) : 0,
    encargos: encargos && { multa: encargos.multa, jurosDia: encargos.jurosDia, juros: encargos.juros, total: encargos.total },
    boleto: f.boleto, pix: f.pix,
    regua, contato: aberta ? contatoDe(c, f, parceiras) : null,
    mensagem: regua && regua.devido ? lembrete(regua.devido, f, hoje, encargos) : null,
  };
}
// Ordem da página 23: vencidas (a mais antiga primeiro), a vencer (pela data), depois as pagas e as canceladas (a mais recente primeiro).
const ORDEM = { vencidas: 0, a_vencer: 1, pagas: 2, canceladas: 3 };
function porOrdem(a, b) {
  const g = ORDEM[a.grupo] - ORDEM[b.grupo];
  if (g) return g;
  const aberta = a.grupo === 'vencidas' || a.grupo === 'a_vencer', va = a.vencimento || '9999', vb = b.vencimento || '9999';
  if (va !== vb) return (va < vb ? -1 : 1) * (aberta ? 1 : -1);
  return a.id - b.id;
}

// Prévia do "Gerar faturas": uma linha por parceira (as encerradas ficam de fora), dizendo se gera e por quê.
function previa(parceiras, existentes, competencia, hoje) {
  return parceiras.filter((p) => p.sitPortal !== 'Encerrada').map((p) => {
    const base = { empresaId: p.id, empresa: p.nome, valor: p.pacote > 0 ? centavos(p.pacote) : 0, diaVenc: p.diaVenc || 0, vence: '', ajustado: '' };
    const ja = existentes.find((f) => f.empresaId === p.id);
    if (ja) return { ...base, situacao: 'ja_gerada', faturaId: ja.id, vence: ja.vence };
    if (!(p.pacote > 0) || !(p.diaVenc >= 1 && p.diaVenc <= 31)) return { ...base, situacao: 'sem_cadastro' };
    const v = vencimentoDo(competencia, p.diaVenc);
    return { ...base, vence: v.vence, ajustado: v.vence !== v.original ? v.original : '', situacao: v.vence < hoje ? 'venceu' : 'gerar' };
  }).sort((a, b) => a.empresa.localeCompare(b.empresa, 'pt-BR') || a.empresaId - b.empresaId);
}
const pacotesDe = (faturas, competencia) => faturas.filter((f) => f.tipo === PACOTE && f.etapa !== CANCELADA && f.competencia === competencia && f.empresaId)
  .map((f) => ({ empresaId: f.empresaId, id: f.id, vence: f.vence }));
// Para gerar, lê de novo do Bitrix24 só o que importa: as parceiras e as faturas da competência (o filtro do Bitrix24 por texto
// pode trazer mais do que o pedido; a conferência fina é feita aqui).
async function paraGerar(ctx, competencia) {
  const bx = ctx.bx;
  const [parceiras, daCompetencia] = await Promise.all([bx.empresas({ COMPANY_TYPE: IDS.tipoEmpresaParceira }), bx.negocios(FUNIL, { [dx('COMPET')]: competencia })]);
  const [pacote, cancelada] = await Promise.all([bx.lista('FATTIPO', PACOTE), bx.etapa(FUNIL, CANCELADA)]);
  const existentes = daCompetencia
    .filter((d) => d[dx('COMPET')] === competencia && String(d[dx('FATTIPO')] ?? '') === String(pacote) && d.STAGE_ID !== cancelada && Number(d.COMPANY_ID) > 0)
    .map((d) => ({ empresaId: Number(d.COMPANY_ID), id: Number(d.ID), vence: D.dia(d[dx('VENCE')] || '') }));
  return previa(parceiras, existentes, competencia, ctx.hoje());
}

// Uma gravação de cada vez por chave (fatura, ou geração de uma competência): o segundo clique espera o primeiro, relê e já
// encontra a mudança — nada sai em dobro. Vale dentro deste processo.
// A trava é a única do CRM (D.umPorVez): outro módulo que mexe no mesmo registro espera pela mesma chave.
const { umPorVez } = D;
const anotar = (oQue, e) => console.error(`${new Date().toISOString()} faturas: ${oQue} — ${String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 200)}`);

async function painel(ctx) {
  const q = ctx.q, empresa = q.get('empresa');
  const filtros = {
    situacao: opcional(q.get('situacao'), SITUACOES, 'Situação'),
    tipo: opcional(q.get('tipo'), Object.keys(TIPOS), 'Tipo'),
    empresa: vazio(empresa) ? 0 : idDe(empresa, 'Parceira'),
    mes: vazio(q.get('mes')) ? '' : mesDe(q.get('mes'), 'Mês'),
  };
  const hoje = ctx.hoje(), aviso = avisoDias(ctx), mesAtual = hoje.slice(0, 7);
  const { brutas, parceiras, pendentes, cortado } = await carregar(ctx);
  const porId = new Map(parceiras.map((p) => [p.id, p]));
  const montar = (c) => {
    const faturas = brutas.map((d) => D.fatura(c, d)), doEscritorio = faturas.filter((f) => f.tipo !== ACORDO);
    const linhas = doEscritorio.map((f) => linhaDe(ctx, c, f, hoje, aviso, porId)).sort(porOrdem);
    const recorte = linhas.filter((l) => (!filtros.tipo || l.tipo === filtros.tipo) && (!filtros.empresa || l.empresaId === filtros.empresa) && (!filtros.mes || mesDa(l) === filtros.mes));
    const emitidas = recorte.filter((l) => l.grupo !== 'canceladas');
    return { faturas, doEscritorio, linhas, recorte, emitidas, tabela: filtros.situacao ? recorte.filter((l) => l.grupo === filtros.situacao) : emitidas };
  };
  // Primeiro só com o dicionário (etapa, tipo e datas bastam para saber o que vai à tela); depois, com os nomes e só os casos
  // das faturas da tabela e das em aberto.
  const esboco = montar(await D.contexto(ctx, []));
  const casos = await casosDe(ctx, [...esboco.tabela.slice(0, MAX_LINHAS), ...esboco.linhas.filter((l) => l.contato)].map((l) => l.casoId));
  const c = await D.contexto(ctx, [...brutas, ...casos, ...pendentes]);
  const { faturas, doEscritorio, linhas, recorte, emitidas, tabela } = montar(c);
  const semFaturaAinda = pendentes.map((d) => D.caso(c, d)).map((k) => ({
    casoId: k.id, numero: k.numero, cliente: k.cliente || k.titulo, empresaId: k.empresaId || 0, empresa: k.empresa || '', tese: k.tese || '', etapa: k.etapa,
    valor: (k.orcamento && k.orcamento.valor) || 0, enviadoEm: (k.orcamento && k.orcamento.em) || '',
  })).sort((a, b) => (a.enviadoEm < b.enviadoEm ? -1 : a.enviadoEm > b.enviadoEm ? 1 : a.casoId - b.casoId));
  const acordos = faturas.filter((f) => f.tipo === ACORDO), doGrupo = (g) => recorte.filter((l) => l.grupo === g);
  const indicadores = {
    emitidas: emitidas.length, pacotes: emitidas.filter((l) => l.tipo === 'pacote').length,
    orcamentos: emitidas.filter((l) => l.tipo === 'orcamento').length, outras: emitidas.filter((l) => l.tipo === 'outras').length,
    pagas: doGrupo('pagas').length, aVencer: doGrupo('a_vencer').length, vencidas: doGrupo('vencidas').length, canceladas: doGrupo('canceladas').length,
    valores: {
      emitidas: soma(emitidas, (l) => l.valor), pagas: soma(doGrupo('pagas'), (l) => l.valorPago || l.valor),
      aVencer: soma(doGrupo('a_vencer'), (l) => l.valor), vencidas: soma(doGrupo('vencidas'), (l) => l.valor),
    },
  };
  // opções dos filtros: as parceiras do cadastro e as empresas que aparecem nas faturas; os meses das faturas e o mês atual
  const empresas = new Map(parceiras.map((p) => [p.id, p.nome]));
  for (const l of linhas) if (l.empresaId && !empresas.has(l.empresaId)) empresas.set(l.empresaId, l.empresa || `Empresa ${l.empresaId}`);
  const meses = [...new Set([mesAtual, ...linhas.map(mesDa).filter((m) => /^\d{4}-\d{2}$/.test(m))])].sort().reverse();

  // separação de valores, no mês corrente: o que é do escritório e o que é de terceiros (a parte do cliente nas parcelas de acordo)
  const noMes = (dia) => !!dia && dia.slice(0, 7) === mesAtual;
  const recebidas = acordos.filter((f) => f.etapa === 'Paga' || f.etapa === REPASSE), emConta = acordos.filter((f) => f.etapa === REPASSE);
  const separacao = {
    mes: mesAtual,
    escritorio: {
      recebido: soma(linhas.filter((l) => l.grupo === 'pagas' && noMes(l.pagoEm)), (l) => l.valorPago || l.valor),
      emAberto: soma(linhas.filter((l) => l.grupo === 'vencidas' || l.grupo === 'a_vencer'), (l) => l.valor),
    },
    honorarios: soma(recebidas.filter((f) => noMes(f.recebidoEm || f.pagoEm)), (f) => f.honorarios),
    terceiros: {
      emConta: soma(emConta, (f) => Math.max(0, (f.valorPago || f.valor) - f.honorarios)), parcelas: emConta.length,
      repassado: soma(acordos.filter((f) => noMes(f.repasseEm)), (f) => f.repasseValor),
    },
  };

  // o botão "Gerar faturas de <mês>": o mês corrente enquanto houver parceira a faturar nele; depois, o seguinte
  const [atual, seguinte] = competencias(hoje).map((m) => ({ competencia: m, pendentes: previa(parceiras, pacotesDe(faturas, m), m, hoje).filter((i) => i.situacao === 'gerar').length }));
  const geracao = atual.pendentes || !seguinte.pendentes ? atual : seguinte;

  return {
    hoje, mesAtual,
    pode: { editar: ctx.nivel('faturas') === 'total' },
    parametros: { multaPct: percentual(ctx, 'multa_pct'), jurosDiaPct: percentual(ctx, 'juros_dia_pct'), avisoDias: aviso, autoEtapas: D.param(ctx, 'auto_faturas_etapa') === true },
    filtros,
    opcoes: {
      tipos: Object.keys(TIPOS).map((id) => ({ id, nome: NOME_DO_TIPO[id] })),
      // parceira: false é empresa que só aparece numa fatura antiga (vale no filtro, não numa fatura nova)
      parceiras: [...empresas].map(([id, nome]) => ({ id, nome, parceira: porId.has(id) })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
      meses, competencias: competencias(hoje),
    },
    indicadores,
    faturas: tabela.slice(0, MAX_LINHAS), foraDaTabela: Math.max(0, tabela.length - MAX_LINHAS),
    // a linha inteira: o lembrete do dia abre (e é marcado) com qualquer filtro na tabela, mesmo com a fatura fora dela
    lembretes: linhas.filter((l) => l.mensagem).map((l) => ({ ...l, passo: l.mensagem.passo }))
      .sort((a, b) => CODIGOS.indexOf(b.passo) - CODIGOS.indexOf(a.passo) || (a.vencimento < b.vencimento ? -1 : 1)),
    // uma das leituras passou do teto: o que ela traz (e o que se conta dela) são as TETO faturas mais recentes
    cortado, corte: TETO,
    desatualizadas: linhas.filter((l) => l.desatualizada).length,
    separacao, geracao,
    // orçamento aprovado pela parceira sem fatura de orçamento no caso: a tela oferece "Nova fatura" preenchida (nada é gerado sozinho)
    orcamentosSemFatura: { total: semFaturaAinda.length, valor: soma(semFaturaAinda, (x) => x.valor), itens: semFaturaAinda.slice(0, MAX_LINHAS) },
    vazio: !doEscritorio.length,
  };
}

module.exports = (app) => {
  // As leituras de cada rodada saem num batch só (D.juntos).
  app.get('/api/faturas/painel', { modulo: 'faturas' }, (ctx) => D.juntos(ctx, () => painel(ctx)));

  // Prévia do "Gerar faturas do mês": parceiras com pacote mensal, valor, vencimento e o que fica de fora. Só lê.
  app.get('/api/faturas/previa', { modulo: 'faturas', acao: 'total' }, async (ctx) => {
    const hoje = ctx.hoje(), competencia = umDe(vazio(ctx.q.get('competencia')) ? hoje.slice(0, 7) : ctx.q.get('competencia'), competencias(hoje), 'Competência');
    const itens = await paraGerar(ctx, competencia);
    return { competencia, hoje, competencias: competencias(hoje), itens: itens.map((i) => ({ ...i, motivo: MOTIVOS[i.situacao] || '' })) };
  });

  // Cria o pacote mensal de cada parceira pedida que ainda não tem o da competência. Idempotente: repetir não cria de novo.
  // Em rodadas: cada POST cria no máximo LOTE_GERAR faturas ou o que couber em RODADA_MS; as parceiras que não couberam voltam
  // em `restantes` e a tela as manda de novo, mostrando "x de y" (nenhum POST fica minutos no ar com o Bitrix24 lento).
  app.post('/api/faturas/gerar', { modulo: 'faturas', acao: 'total' }, async (ctx) => {
    const hoje = ctx.hoje(), competencia = umDe(ctx.corpo.competencia, competencias(hoje), 'Competência'), pedidas = idsDe(ctx.corpo.empresas, 'Parceiras');
    return umPorVez(`gerar:${competencia}`, async () => {
      const itens = await paraGerar(ctx, competencia), porId = new Map(itens.map((i) => [i.empresaId, i]));
      if (pedidas.some((id) => !porId.has(id))) throw new Erro(400, 'Parceiras: há empresa que não está na prévia. Atualize a tela.');
      const criadas = [], puladas = [], falhas = [], restantes = [], ateMs = Date.now() + RODADA_MS;
      let tentadas = 0;
      for (const id of pedidas) {
        const i = porId.get(id);
        if (i.situacao !== 'gerar') { puladas.push({ empresaId: id, empresa: i.empresa, motivo: MOTIVOS[i.situacao] }); continue; }
        if (tentadas >= LOTE_GERAR || Date.now() >= ateMs) { restantes.push(id); continue; }
        tentadas += 1;
        try {
          const faturaId = await D.faturas.criar(ctx, { empresaId: id, tipo: PACOTE, titulo: `Pacote mensal · ${mesPorExtenso(competencia)}`, valor: i.valor, vence: i.vence, competencia });
          criadas.push({ empresaId: id, empresa: i.empresa, id: faturaId, valor: i.valor, vence: i.vence });
        } catch (e) {
          if (!(e instanceof Erro)) throw e;
          falhas.push({ empresaId: id, empresa: i.empresa, mensagem: e.message });
        }
      }
      if (criadas.length || falhas.length) ctx.auditar('faturas.gerar', `competencia:${competencia}`, { criadas: criadas.map((x) => x.id), puladas: puladas.length, falhas: falhas.length });
      return { ok: true, competencia, criadas, puladas, falhas, restantes };
    });
  });

  // Fatura avulsa: orçamento, outras receitas ou o pacote de uma parceira que a geração não alcançou (vencimento escolhido à mão).
  app.post('/api/faturas/nova', { modulo: 'faturas', acao: 'total' }, async (ctx) => {
    const b = ctx.corpo, hoje = ctx.hoje(), tipo = umDe(b.tipo, Object.keys(TIPOS), 'Tipo');
    const empresaId = vazio(b.empresaId) ? 0 : idDe(b.empresaId, 'Parceira'), numero = numeroDeCaso(b.caso);
    const vence = dataDe(b.vence, 'Vencimento');
    if (vence < hoje) throw new Erro(400, 'Vencimento: a data já passou (a fatura nasceria vencida).');
    const competencia = vazio(b.competencia) ? vence.slice(0, 7) : mesDe(b.competencia, 'Competência');
    // reais como a pessoa digita ("2.500,00", "2500,5", "R$ 2.500") ou como número; vai ao domínio já em número
    const valor = D.reais(b.valor, 'Valor');
    if (typeof b.titulo !== 'string') throw new Erro(400, 'Título: preencha.');
    if (tipo === 'pacote' && numero) throw new Erro(400, 'Caso: o pacote mensal é da parceira, não de um caso.');
    const bx = ctx.bx;
    // A parceira escolhida vê a fatura no Portal: só empresa do cadastro de parceiras (lista fechada, não qualquer empresa do Bitrix24).
    if (empresaId) {
      const e = await bx.empresa(empresaId);
      if (!e || e.tipo !== IDS.tipoEmpresaParceira) throw new Erro(400, 'Parceira: escolha uma parceira do cadastro.');
    }
    let casoId = 0;
    if (numero) {
      const funil = numero.startsWith('TRB') ? 'Trabalhista' : 'Indicações';
      const achado = (await bx.negocios(funil, { [dx('NUMERO')]: numero })).find((d) => String(d[dx('NUMERO')] || '').toUpperCase() === numero);
      if (!achado) throw new Erro(400, `Caso: nenhum caso com o número ${numero}.`);
      casoId = Number(achado.ID);
    }
    const criar = () => D.faturas.criar(ctx, { empresaId, casoId, tipo: TIPOS[tipo], titulo: b.titulo, valor, vence, competencia });
    // Um orçamento por caso: a conferência e a criação vão na mesma vez, para o clique dobrado não lançar duas faturas.
    if (tipo === 'orcamento' && casoId) {
      return umPorVez(`orcamento:${casoId}`, async () => {
        const [orcamento, cancelada] = await Promise.all([bx.lista('FATTIPO', ORCAMENTO), bx.etapa(FUNIL, CANCELADA)]);
        const ja = (await bx.negocios(FUNIL, { [dx('CASO')]: casoId })).find((d) => String(d[dx('FATTIPO')] ?? '') === String(orcamento) && d.STAGE_ID !== cancelada);
        if (ja) throw new Erro(409, `Este caso já tem a fatura do orçamento (nº ${ja.ID}).`);
        return { ok: true, id: await criar() };
      });
    }
    if (tipo !== 'pacote') return { ok: true, id: await criar() };
    if (!empresaId) throw new Erro(400, 'Parceira: o pacote mensal é de uma parceira.');
    // o mesmo cuidado da geração: um pacote por parceira e competência
    return umPorVez(`gerar:${competencia}`, async () => {
      const ja = (await bx.negocios(FUNIL, { [dx('COMPET')]: competencia, COMPANY_ID: empresaId })).filter((d) => d[dx('COMPET')] === competencia);
      const [pacote, cancelada] = await Promise.all([bx.lista('FATTIPO', PACOTE), bx.etapa(FUNIL, CANCELADA)]);
      const existe = ja.find((d) => String(d[dx('FATTIPO')] ?? '') === String(pacote) && d.STAGE_ID !== cancelada);
      if (existe) throw new Erro(409, `Esta parceira já tem a fatura do pacote de ${mesPorExtenso(competencia)} (nº ${existe.ID}).`);
      return { ok: true, id: await criar() };
    });
  });

  app.post('/api/faturas/receber', { modulo: 'faturas', acao: 'total' }, async (ctx) => {
    const b = ctx.corpo, id = idDe(b.id, 'Fatura'), valorPago = D.reais(b.valorPago, 'Valor pago', true);   // vazio: o valor da fatura
    // valor menor que o da fatura: o domínio exige `restante` ('nova' com venceRestante, ou 'desconto' com motivo); sem ele, 409 "Falta R$ …"
    return { ok: true, etapa: await D.faturas.receber(ctx, id, { pagoEm: b.pagoEm, valorPago, restante: b.restante, venceRestante: b.venceRestante, motivo: b.motivo }) };
  });

  // Recebimento registrado por engano: a fatura volta a ficar em aberto (a do restante, se houver, é cancelada junto).
  app.post('/api/faturas/desfazer', { modulo: 'faturas', acao: 'total' }, async (ctx) => {
    const id = idDe(ctx.corpo.id, 'Fatura');
    return { ok: true, ...(await D.faturas.desfazerRecebimento(ctx, id, { motivo: ctx.corpo.motivo })) };
  });

  app.post('/api/faturas/cancelar', { modulo: 'faturas', acao: 'total' }, async (ctx) => {
    const id = idDe(ctx.corpo.id, 'Fatura');
    return { ok: true, etapa: await D.faturas.cancelar(ctx, id, { motivo: ctx.corpo.motivo }) };
  });

  app.post('/api/faturas/sincronizar', { modulo: 'faturas', acao: 'total' }, async (ctx) => ({ ok: true, mudaram: await D.faturas.sincronizarEtapas(ctx) }));

  // "Marquei como enviado": o lembrete da vez entra no campo REGUA da fatura, com a hora e quem marcou, e no histórico.
  app.post('/api/faturas/lembrete', { modulo: 'faturas', acao: 'total' }, async (ctx) => {
    const id = idDe(ctx.corpo.id, 'Fatura'), passo = umDe(ctx.corpo.passo, CODIGOS, 'Lembrete');
    return umPorVez(`fatura:${id}`, async () => {
      const bx = ctx.bx, d = await bx.negocio(id, FUNIL), hoje = ctx.hoje();
      const f = D.fatura(await D.contexto(ctx, [d]), d);
      if (f.tipo === ACORDO) throw new Erro(409, 'Parcela de acordo se cobra em Acordos e repasses.');
      if (!ABERTAS.includes(D.faturas.situacao(f, hoje, avisoDias(ctx)))) throw new Erro(409, 'Esta fatura não está em aberto: não há lembrete a registrar.');
      const r = reguaDe(f, hoje), p = r && r.passos.find((x) => x.passo === passo);
      if (!p) throw new Erro(409, 'Esta fatura está sem vencimento: não há régua de cobrança.');
      if (p.marcado) throw new Erro(409, `O lembrete ${passo} desta fatura já foi registrado. Atualize a tela.`);
      if (!p.alcancado) throw new Erro(409, `O lembrete ${passo} só vale a partir de ${br(p.dia)}.`);
      if (r.devido !== passo) throw new Erro(409, `Hoje vale o lembrete ${r.devido || r.ultimo.passo}, não o ${passo}. Atualize a tela.`);
      await bx.mudarNegocio(id, await bx.campos({ REGUA: [...f.regua, `${passo} · ${ctx.agora()} · ${ctx.u.nome}`] }));
      // o campo já mudou: se o histórico falhar, o registro vale e a falha vai na resposta e na auditoria
      const detalhe = { passo }, avisos = [], titulo = `Lembrete de cobrança ${passo} enviado (envio manual)`;
      const texto = `${f.titulo} — enviado pelo e-mail ou WhatsApp do escritório (o CRM ainda não envia sozinho).`;
      try {
        if (f.casoId) await D.historico.registrar(ctx, { casoId: f.casoId, tipo: f.empresaId ? 'parceira' : 'cliente', titulo, texto });
        else await bx.comentar(id, `${titulo} por ${ctx.u.nome}: ${texto}`);
      } catch (e) {
        detalhe.semHistorico = true;
        avisos.push('O lembrete ficou registrado na fatura, mas o histórico não foi gravado.');
        anotar(`histórico do lembrete ${passo} da fatura ${id} não foi gravado`, e);
      }
      ctx.auditar('faturas.lembrete', `fatura:${id}`, detalhe);
      return { ok: true, passo, avisos };
    });
  });

  // Selo do menu: as cobranças que pedem contato hoje — os mesmos "Lembretes de hoje" da tela. Só as em aberto que a régua já alcançou.
  app.selo('faturas', { modulo: 'faturas' }, async (ctx) => {
    const hoje = ctx.hoje();
    return D.guardado(ctx, `selo:faturas:${hoje}`, SELO_MS, async () => {
      const bx = ctx.bx, ate = R.somaDias(hoje, 1 - PASSOS[0][1]);        // o primeiro lembrete sai 3 dias antes do vencimento
      const [acordo, ...abertas] = await Promise.all([bx.lista('FATTIPO', ACORDO), ...Object.values(ETAPA_DA_SITUACAO).map((nome) => bx.etapa(FUNIL, nome))]);
      const l = await bx.negocios(FUNIL, { STAGE_ID: abertas, [`<${dx('VENCE')}`]: ate });
      return l.filter((d) => String(d[dx('FATTIPO')] ?? '') !== String(acordo)).filter((d) => {
        const r = reguaDe({ vence: D.dia(d[dx('VENCE')] || ''), regua: [].concat(d[dx('REGUA')] || []) }, hoje);
        return !!(r && r.devido);
      }).length;
    });
  });

  // Situação das faturas pela data (A vencer → Vence em breve → Vencida), sozinha a cada hora — só com a automação ligada em Parâmetros.
  app.rotina('faturas.etapas', { cadaMin: 60 }, async (ctx) => {
    if (D.param(ctx, 'auto_faturas_etapa') !== true) return 0;
    return D.faturas.sincronizarEtapas(ctx);
  });
};
