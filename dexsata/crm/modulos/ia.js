'use strict';
// CRM DEXSATA — módulo "ia": #ia (IA Caroline · WhatsApp) e #simulacao (Simulação de conversa). Layout: página 24 do PDF
// (e as conversas das páginas 13 e 19). Contrato: crm/ARQUITETURA.md.
// O WhatsApp ainda não está conectado: nada aqui envia mensagem. O que este módulo grava é o que a pessoa fez à mão (enviou a
// mensagem 1, avisou a parceira, ouviu a resposta do cliente) e o que o domínio guarda das conversas (D.ia).
const R = require('../../lib/regras');
const D = require('../dominio');
const { Erro } = D;

const FUNIL = 'Indicações', ETAPA = 'Aguardando anuência do cliente', NAO = 'Cliente respondeu NÃO';
const TELA = ['diretor', 'coord_adm', 'coord_tecnico', 'advogado'];
// Os perfis que a tabela de transições deixa registrar a resposta do cliente (anuencia-sim e anuencia-nao): só eles veem os
// pedidos sem anuência — "não aparece para nenhum advogado até o cliente responder SIM" (página 24).
const ANUENCIA = ['diretor', 'coord_adm', 'coord_tecnico'];
const IAS = { caroline: 'IA Caroline', fernanda: 'IA Fernanda' };
// Na ordem da fila: quem espera uma pessoa vem primeiro.
const ESTADOS = ['aguarda_humano', 'humano', 'ativa', 'encerrada'];
// Régua da página 24: lembretes ao cliente 24h e 48h depois da mensagem 1. Só o aviso à parceira é parâmetro (anuencia_aviso_h).
const LEMBRETES_H = [24, 48];
const TITULO_AVISO = 'Aviso à parceira: cliente sem anuência';
// A mesma mensagem à parceira sobre o mesmo pedido, a menos disto da anterior, é o mesmo pedido repetido (a regra de #anuencias).
const REPETIDO_MS = 10 * 60000;
const MAX_FILA = 200;

// ---------- entrada do navegador ----------
function idDe(v) {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^[1-9]\d{0,14}$/.test(s)) throw new Erro(400, 'Identificador inválido.');
  return Number(s);
}
function umDe(v, lista, rotulo) {
  if (typeof v !== 'string' || !lista.includes(v)) throw new Erro(400, `${rotulo}: valor inválido.`);
  return v;
}
const opcional = (v, lista, rotulo) => (v === null || v === undefined || v === '' ? '' : umDe(v, lista, rotulo));
function contagemDe(v, rotulo) {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^\d{1,4}$/.test(s)) throw new Erro(400, `${rotulo}: valor inválido.`);
  return Number(s);
}

// ---------- parâmetros do escritório ----------
// Sem valor definido a tela mostra o colchete do layout ([DIAS], [N]h): aqui vira null.
function numero(ctx, chave) {
  const n = D.param(ctx, chave);
  return Number.isInteger(n) && n > 0 ? n : null;
}
function regua(ctx) {
  const avisoH = numero(ctx, 'anuencia_aviso_h');
  return { avisoH, lembretesH: LEMBRETES_H.filter((h) => avisoH === null || h < avisoH) };
}

// ---------- mensagem 1 (página 24) ----------
// Um parágrafo por item; os asteriscos são o negrito do WhatsApp.
function mensagem1({ nome, parceira, acao, advogados }) {
  return [
    nome ? `Olá, ${nome}! Tudo bem?` : 'Olá! Tudo bem?',
    'Meu nome é Caroline, sou a assistente virtual do escritório DEXSATA. 😊',
    `${parceira ? `A empresa ${parceira} indicou o seu caso ao nosso escritório` : 'O seu caso chegou ao nosso escritório'} para ${acao}.`,
    'Antes de qualquer providência, precisamos da sua autorização: você deseja contratar diretamente os serviços jurídicos do escritório e autoriza o ajuizamento da ação?',
    '*1 - SIM*\n*2 - NÃO*',
    '*ADVOGADOS RESPONSÁVEIS PELO SEU PROCESSO:*',
    'Informamos que sua ação será acompanhada pelos seguintes advogados:',
    advogados.map((a) => `- ${a} – Contato: [TELEFONE]`).join('\n'),
    '⚠️ *IMPORTANTE – SEGURANÇA:*',
    'Nosso escritório é independente e atua mediante honorários de êxito. Por esse motivo, não é solicitado pagamento antecipado de honorários durante a fase processual.',
    'Pedimos que tenha atenção com contatos de falsos advogados ou pessoas que se passem por representantes do escritório, especialmente quando solicitarem pagamentos, transferências bancárias ou dados pessoais.',
    'Em caso de qualquer dúvida, entre em contato exclusivamente pelos canais oficiais do escritório ou pelos telefones dos advogados responsáveis informados acima.',
    'Estamos à disposição para auxiliá-lo(a)!',
  ].join('\n\n');
}
const REVISAO = 'uma *ação judicial de revisão de contrato*';
const ACAO_DA_TESE = {
  'Revisão de veículos': REVISAO, 'Revisão de empréstimos': REVISAO, 'Revisão de imóveis': REVISAO,
  'Exibição de documentos': 'uma *ação judicial de exibição de documentos*',
  'Busca e apreensão': 'a sua *defesa na ação de busca e apreensão*',
};
const primeiroNome = (nome) => String(nome || '').trim().split(/\s+/)[0] || '';
// Número para o endereço wa.me: só dígitos, com o 55. Formato que não dá para reconhecer fica sem número (a pessoa escolhe o contato).
function whats(telefone) {
  const d = String(telefone || '').replace(/\D/g, '').replace(/^0+/, '');
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return (d.length === 12 || d.length === 13) && d.startsWith('55') ? d : '';
}

// ---------- pedidos aguardando anuência ----------
// O pedido é lido agora, não como a tela o mostrava: se já saiu da etapa, nada é gravado. O NÃO não encerra o pedido (contrato,
// seção 4): ele fica pendente até o cliente esclarecer ou a parceira pedir o cancelamento. Nele a parceira ainda pode ser
// avisada (comNao), mas a mensagem 1 não é mais enviada.
async function pedidoEmAnuencia(ctx, id, { comNao = false } = {}) {
  const { caso } = await D.casoPorId(ctx, id, { modulo: 'indicacoes', funil: FUNIL });
  if (caso.etapa === NAO && !comNao) throw new Erro(409, 'O cliente já respondeu NÃO a este pedido: a mensagem 1 não é mais enviada. Se ele esclarecer e concordar, registre o SIM.');
  if (caso.etapa !== ETAPA && caso.etapa !== NAO) throw new Erro(409, 'Este pedido não está mais aguardando a anuência do cliente. Atualize a tela.');
  return caso;
}
// Quantos envios da mensagem 1 o pedido já tem registrados: o primeiro e um por lembrete.
const enviosDe = (caso) => (caso.anuencia.msg1Em ? 1 + (caso.anuencia.lembretes || 0) : 0);
// Um registro de envio por pedido de cada vez: entre conferir os envios e gravar no Bitrix24 não pode entrar o clique de outra
// pessoa (as duas passariam na conferência e o mesmo lembrete entraria duas vezes no histórico). Vale dentro deste processo.
const naVez = new Map();
function umPorVez(chave, fazer) {
  const vez = (naVez.get(chave) || Promise.resolve()).then(fazer);
  const fim = vez.then(() => {}, () => {}).then(() => { if (naVez.get(chave) === fim) naVez.delete(chave); });
  naVez.set(chave, fim);
  return vez;
}
const horasDesde = (ctx, iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? Math.max(0, Math.floor((Date.parse(ctx.agora()) - t) / 3600000)) : 0; };

function proximoPasso(p, r) {
  if (p.nao) return 'aguardar o esclarecimento do cliente';
  if (!p.msg1Em) return 'enviar a mensagem 1';
  if (r.avisoH !== null && p.horas >= r.avisoH && !p.avisadaEm && p.parceira) return 'avisar a parceira';
  if (p.lembretes < r.lembretesH.length) {
    const n = p.lembretes + 1, h = r.lembretesH[p.lembretes];
    return p.horas >= h ? `enviar o lembrete ${n}` : `lembrete ${n} às ${h}h`;
  }
  if (r.avisoH !== null && !p.avisadaEm && p.parceira) return `aviso à parceira às ${r.avisoH}h`;
  return 'aguardar a resposta do cliente';
}
function textoDoAviso(p) {
  if (p.nao) {
    return `Olá! O cliente ${p.cliente || 'deste pedido'} (${p.numero}) respondeu NÃO à mensagem de confirmação do escritório. Se foi engano ou se ele ainda tem dúvidas, `
      + 'por favor, converse com ele: o pedido segue pendente até ser esclarecido ou cancelado por vocês.';
  }
  const desde = p.msg1Em ? `ainda não respondeu à mensagem de confirmação que o escritório enviou há ${p.horas}h` : 'ainda não confirmou a contratação do escritório';
  return `Olá! O cliente ${p.cliente || 'deste pedido'} (${p.numero}) ${desde}. Sem o SIM dele a indicação não segue para o advogado. `
    + 'Por favor, fale com o cliente, explique que o escritório DEXSATA é parceiro de vocês e peça que ele responda à nossa mensagem.';
}

async function anuencias(ctx, conversas) {
  const r = regua(ctx);
  // Os que responderam NÃO continuam no bloco: aguardam o esclarecimento, e o SIM ainda vale (contrato, seção 4).
  const etapas = await Promise.all([ETAPA, NAO].map((e) => ctx.bx.etapa(FUNIL, e)));
  const casos = await D.casos(ctx, { funil: FUNIL, filtro: { STAGE_ID: etapas }, modulo: 'indicacoes' });
  // Só os avisos dos pedidos do bloco, pelo índice do caso: a tabela de eventos só cresce e não é lida inteira a cada abertura.
  const avisos = new Map(), ids = casos.map((c) => Number(c.id));
  for (let i = 0; i < ids.length; i += 400) {
    const lote = ids.slice(i, i + 400);
    const linhas = ctx.db.all(`SELECT caso_id, MAX(quando) AS quando FROM eventos WHERE caso_id IN (${lote.map(() => '?').join(', ')}) AND tipo = 'parceira' AND titulo = ? GROUP BY caso_id`, ...lote, TITULO_AVISO);
    for (const l of linhas) avisos.set(Number(l.caso_id), l.quando);
  }
  // A conversa do pedido, quando existe: a mais recente (a lista do domínio já vem da mais nova para a mais antiga).
  const conversaDe = new Map();
  for (const c of conversas) if (c.caso_id && !conversaDe.has(Number(c.caso_id))) conversaDe.set(Number(c.caso_id), { id: c.id, estado: c.estado });
  const itens = casos.map((c) => {
    const msg1Em = c.anuencia.msg1Em || '', nao = c.etapa === NAO;
    const p = {
      id: c.id, numero: c.numero, cliente: c.cliente, parceira: c.empresaId ? c.empresa : '', tese: c.tese, nao, respondeuEm: nao ? c.anuencia.em || '' : '',
      msg1Em, lembretes: c.anuencia.lembretes || 0, horas: horasDesde(ctx, msg1Em || c.enviadoEm || c.criadoEm),
      avisadaEm: avisos.get(Number(c.id)) || '', conversa: conversaDe.get(Number(c.id)) || null,
    };
    p.tom = nao || !msg1Em || (r.avisoH !== null && p.horas >= r.avisoH) ? 'vermelho' : 'laranja';
    p.proximo = proximoPasso(p, r);
    p.aviso = p.parceira ? textoDoAviso(p) : '';
    return p;
  });
  // Primeiro o que nem recebeu a mensagem 1; depois, quem espera há mais tempo; por último, os que aguardam o esclarecimento do NÃO.
  itens.sort((a, b) => a.nao - b.nao || (a.msg1Em ? 1 : 0) - (b.msg1Em ? 1 : 0) || b.horas - a.horas || a.id - b.id);
  return { ...r, itens, casos: new Map(casos.map((c) => [Number(c.id), c])) };
}

// ---------- fila de conversas ----------
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// Prévia da última mensagem: uma linha só, sem os asteriscos do negrito do WhatsApp (a conversa aberta mostra o negrito).
const corte = (t, n) => { const s = String(t || '').replace(/\*([^*\n]+)\*/g, '$1').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
function naOrdemDaFila(a, b) {
  const ea = ESTADOS.indexOf(a.estado), eb = ESTADOS.indexOf(b.estado);
  if (ea !== eb) return (ea < 0 ? ESTADOS.length : ea) - (eb < 0 ? ESTADOS.length : eb);
  // Quem espera há mais tempo sobe; nos outros estados, a conversa mexida por último.
  if (a.estado === 'aguarda_humano') return cmp(a.aguarda_desde || a.atualizado_em || '', b.aguarda_desde || b.atualizado_em || '') || a.id - b.id;
  return cmp(b.atualizado_em || '', a.atualizado_em || '') || b.id - a.id;
}
const minha = (ctx, c) => c.estado === 'humano' && c.assumida_por_id === String(ctx.u.id);
const daFila = (ctx, c) => ({
  id: c.id, ia: c.ia, iaNome: IAS[c.ia] || 'IA', cliente: c.cliente || '', estado: c.estado, aguardaDesde: c.aguarda_desde || '',
  assumidaPorNome: c.assumida_por_nome || '', minha: minha(ctx, c), atualizadoEm: c.atualizado_em || '',
  ultima: c.ultima ? { de: c.ultima.de, texto: corte(c.ultima.texto, 160), quando: c.ultima.quando || '' } : null,
});
const conta = (lista, campo, valores) => Object.fromEntries(valores.map((v) => [v, lista.filter((c) => c[campo] === v).length]));

// A advogada vê também as conversas dos casos em que ela é a responsável no Bitrix24 (UF_CRM_DX_ADVOGADO), mesmo antes do
// primeiro prazo dela: a pasta que acabou de chegar (páginas 13, 19 e 24). O banco só liga a conversa a ela pela conversa
// assumida e pelo prazo; os casos das outras conversas são lidos aqui numa chamada por funil, só os dela (o filtro do dono vai
// no pedido), e o domínio confere cada um de novo (D.ia com { casos }: dono e funil, como em { caso: d }). A diretoria e as
// coordenações veem todas e não leem nada a mais.
const CASOS = ['Indicações', 'Trabalhista'];
async function casosDela(ctx, casoIds) {
  const ids = [...new Set(casoIds.map(Number))].filter((n) => Number.isInteger(n) && n > 0);
  if (ctx.u.perfil !== 'advogado' || !ids.length) return undefined;
  const dela = { [D.dx('ADVOGADO')]: String(ctx.u.id) };
  return { casos: (await Promise.all(CASOS.map((funil) => ctx.bx.negocios(funil, { ID: ids, ...dela })))).flat() };
}
// Os casos das conversas que a regra do banco ainda não deu a ela.
function casosDeFora(ctx, vistas) {
  if (ctx.u.perfil !== 'advogado') return [];
  const ja = new Set(vistas.map((c) => Number(c.caso_id)));
  return ctx.db.all('SELECT DISTINCT caso_id FROM ia_conversas WHERE caso_id IS NOT NULL').map((l) => Number(l.caso_id)).filter((n) => !ja.has(n));
}
// Assumir, devolver e responder: primeiro pela regra do banco; a conversa que ela não alcança por ela (404) é conferida de novo
// com o caso da conversa, se ele é dela no Bitrix24.
async function naConversa(ctx, id, fazer) {
  try { return fazer(undefined); } catch (e) {
    if (!e || e.status !== 404 || ctx.u.perfil !== 'advogado') throw e;
    const c = ctx.db.get('SELECT caso_id FROM ia_conversas WHERE id = ?', id);
    const op = c && c.caso_id ? await casosDela(ctx, [c.caso_id]) : undefined;
    if (!op || !op.casos.length) throw e;
    return fazer(op);
  }
}

async function casoDaConversa(ctx, casoId, lidos) {
  if (!casoId) return null;
  let caso = lidos && lidos.get(Number(casoId));
  if (!caso) {
    // 404 aqui é "não é dele" (advogado que assumiu a conversa de um caso de outro): a conversa abre, sem o atalho para a pasta.
    try { caso = (await D.casoPorId(ctx, casoId, { modulo: 'indicacoes' })).caso; } catch (e) { if (e && e.status === 404) return null; throw e; }
  }
  return { id: caso.id, numero: caso.numero, funil: caso.funil, etapa: caso.etapa, advogado: caso.advogado };
}

// ---------- simulação (página 24) ----------
// O roteiro é o do documento: os mesmos personagens e as mesmas falas, com as datas contadas a partir de hoje e os números
// vindos dos parâmetros do escritório. É material didático: nada aqui lê nem grava caso de verdade.
const ROTEIRO = {
  a: { cliente: 'Carla M. Ribeiro', nome: 'Carla', parceira: 'Revisa Mais Consultoria', final: '0981', advogada: 'Dra. Beatriz Lopes' },
  b: { cliente: 'João P. Lima', nome: 'João', parceira: 'Crédito Justo', final: '0986' },
  advogados: ['Dra. Beatriz Lopes', 'Dr. André Melo'],
};
const MENSAGEM_2 = [
  'Perfeito! Agradecemos pela confirmação. 😊',
  'Informamos que daremos continuidade ao andamento da sua ação judicial.',
  '⚠️ *ATENÇÃO AOS GOLPES!*',
  'Pedimos que tenha muito cuidado com tentativas de golpes, especialmente o chamado *golpe do falso advogado*.',
  'Criminosos podem utilizar nomes de advogados, fotos, informações do processo e até documentos judiciais para entrar em contato com clientes, solicitar pagamentos, transferências via PIX ou dados bancários, alegando a liberação de valores ou andamento do processo.',
  '*Nosso escritório não solicita pagamentos inesperados por WhatsApp ou por terceiros para liberar valores judiciais.*',
  'Caso receba qualquer mensagem suspeita ou tenha dúvidas sobre alguma solicitação envolvendo seu processo, *não realize pagamentos e entre em contato diretamente com os advogados responsáveis pelos telefones informados na mensagem anterior.*',
  'Sua segurança é muito importante para nós!',
  'Atenciosamente,\nEquipe Jurídica.',
].join('\n\n');
const MENSAGEM_3 = [
  '⚠️ *INFORMAÇÃO IMPORTANTE – POSSÍVEL VISITA DO OFICIAL DE JUSTIÇA*',
  'Durante o andamento do processo, poderá ocorrer uma visita de um Oficial de Justiça ao seu endereço, com a finalidade de confirmar informações relacionadas à sua representação pelos advogados e ao seu conhecimento sobre a ação judicial.',
  'Caso isso aconteça, pedimos que responda às perguntas com sinceridade, informando aquilo que realmente sabe sobre a contratação dos serviços jurídicos, os advogados responsáveis e o ajuizamento da ação.',
  'Não é necessário decorar respostas ou afirmar algo que não corresponda à verdade.',
  'Caso tenha qualquer dúvida sobre a visita, a identidade do profissional ou a representação dos advogados, entre em contato diretamente conosco pelos telefones informados anteriormente.',
  'Agradecemos pela atenção e colaboração!',
].join('\n\n');

function simulacao(hoje, { diasProtocolo, avisoH, lembretesH }) {
  // Os dois dias do roteiro são os dois últimos dias úteis seguidos antes de hoje. O cenário A acontece no primeiro: o
  // "D+1 07:00" da linha do tempo é a distribuição no dia útil seguinte, então o dia seguinte tem de ser útil. O cenário B
  // começa no primeiro e termina no segundo, que já passou: nenhuma fala aparece com horário que ainda não chegou.
  let dia2 = R.somaDias(hoje, -1);
  while (!R.diaUtil(dia2) || !R.diaUtil(R.somaDias(dia2, -1))) dia2 = R.somaDias(dia2, -1);
  const dia1 = R.somaDias(dia2, -1), ano = dia1.slice(0, 4);
  const as = (dia, hhmm) => `${dia}T${hhmm}:00-03:00`;
  const fala = (de, texto, dia, hhmm) => ({ de, texto, quando: as(dia, hhmm) });
  const crm = (texto) => ({ de: 'sistema', texto, quando: '' });
  const horas = (de, ate) => Math.floor((Date.parse(ate) - Date.parse(de)) / 3600000);
  const A = ROTEIRO.a, B = ROTEIRO.b;
  const msg1 = (p) => mensagem1({ nome: p.nome, parceira: p.parceira, acao: REVISAO, advogados: ROTEIRO.advogados });
  const inicioB = as(dia1, '10:02'), lembreteB = as(dia2, '10:02'), duvidaB = as(dia2, '18:40');
  return {
    parametros: { diasProtocolo, avisoH, lembretesH },
    cenarios: [
      {
        id: 'a', tipo: 'linha', rotulo: 'Cenário A · cliente aceita', contato: 'DEXSATA · Caroline', cliente: A.cliente,
        passos: [
          { marco: '09:00', titulo: 'Parceira envia o pedido', texto: `SOL-${ano}-${A.final} · ${R.TESES.revisao_veiculo.curto} · ${R.checklist('revisional').length} documentos conferidos`, tom: null, mensagens: [] },
          { marco: '09:05', titulo: 'Status: Aguardando anuência do cliente', texto: 'IA Caroline envia a mensagem 1. A pasta não vai ao advogado enquanto não houver SIM.', tom: 'laranja',
            mensagens: [fala('ia', msg1(A), dia1, '09:05')] },
          { marco: '09:12', titulo: 'Anuência confirmada', texto: 'Cliente respondeu 1 - SIM. Resposta e horário ficam salvos como prova da contratação.', tom: 'verde',
            mensagens: [fala('cliente', 'Oi Caroline, tudo bem? Sim, estou ciente. 1', dia1, '09:12'), crm('Anuência registrada · contrato enviado para assinatura')] },
          { marco: '09:13', titulo: 'Mensagens de segurança', texto: 'Mensagem 2 (golpes) e mensagem 3 (oficial de justiça) enviadas automaticamente.', tom: null,
            mensagens: [
              fala('ia', MENSAGEM_2, dia1, '09:12'), fala('ia', MENSAGEM_3, dia1, '09:13'), fala('cliente', 'Obrigada! Vou ficar atenta.', dia1, '09:15'),
              fala('ia', `Nós que agradecemos, ${A.nome}! Assim que a ação for protocolada, envio aqui o número do processo. 😊`, dia1, '09:15'),
            ] },
          { marco: 'D+1 07:00', titulo: 'Enviada ao advogado', texto: `Distribuída à ${A.advogada}, que confere a pasta e dá o aceite.`, tom: 'azul', mensagens: [] },
          { marco: `até ${diasProtocolo === null ? '[DIAS]' : diasProtocolo} d.u.`, titulo: 'Protocolo', texto: 'IA envia o nº do processo à cliente; caso entra na carteira da parceira.', tom: 'verde', mensagens: [] },
        ],
        visoes: [
          { titulo: 'Parceira vê', texto: 'Aguardando anuência do cliente → Anuência confirmada → Com o advogado' },
          { titulo: 'Advogado vê', texto: 'Só pastas com aceite, com o print da confirmação anexado' },
        ],
      },
      {
        id: 'b', tipo: 'pedido', rotulo: 'Cenário B · cliente ainda não aceitou', contato: 'DEXSATA · Caroline', cliente: B.cliente, parceira: B.parceira,
        numero: `SOL-${ano}-${B.final}`, nota: 'Não aparece para nenhum advogado até o cliente responder SIM.', mensagem1: msg1(B),
        passos: [
          { resumo: 'Mensagem 1 enviada', comData: true, quando: inicioB, horas: 0, marco: '',
            mensagens: [
              fala('ia', `Olá, ${B.nome}! Tudo bem? Meu nome é Caroline e vim falar sobre o seu processo… (mensagem 1 completa)`, dia1, '10:02'),
              crm('Sem resposta · pedido aguardando anuência'),
            ] },
          { resumo: 'lembrete', comData: true, quando: lembreteB, horas: horas(inicioB, lembreteB), marco: `${LEMBRETES_H[0]}h`,
            mensagens: [fala('ia', `Olá, ${B.nome}! Ainda não recebemos sua confirmação. Para darmos andamento à ação de revisão de contrato com a ${B.parceira}, responda:\n\n*1 - SIM*\n*2 - NÃO*`, dia2, '10:02')] },
          { resumo: 'cliente pediu esclarecimento', comData: false, quando: duvidaB, horas: horas(inicioB, duvidaB), marco: '',
            mensagens: [
              fala('cliente', 'Quem são vocês? Não lembro de ter contratado advogado', dia2, '18:40'),
              fala('ia', `Entendo, ${B.nome}! Somos o escritório DEXSATA, parceiro da ${B.parceira}, que cuidou da sua reclamação administrativa contra o banco. Sem a sua autorização não damos andamento à ação. Vou pedir para a ${B.parceira} falar com você e explicar tudo.`, dia2, '18:41'),
              crm(`Segue aguardando anuência · ${B.parceira} avisada no CRM`),
            ] },
        ],
      },
    ],
  };
}

module.exports = (app) => {
  // Tudo o que a tela #ia mostra, numa chamada só.
  app.get('/api/ia/painel', { perfis: TELA }, async (ctx) => {
    const filtros = { ia: opcional(ctx.q.get('ia'), Object.keys(IAS), 'IA'), estado: opcional(ctx.q.get('estado'), ESTADOS, 'Estado') };
    const pedida = ctx.q.get('conversa') ? idDe(ctx.q.get('conversa')) : 0;
    let todas = D.ia.listar(ctx, {});
    const dela = await casosDela(ctx, casosDeFora(ctx, todas));
    if (dela && dela.casos.length) todas = D.ia.listar(ctx, {}, dela);
    const doEstado = filtros.estado ? todas.filter((c) => c.estado === filtros.estado) : todas;
    const daIa = filtros.ia ? todas.filter((c) => c.ia === filtros.ia) : todas;
    const fila = doEstado.filter((c) => !filtros.ia || c.ia === filtros.ia).sort(naOrdemDaFila);

    const bloco = ANUENCIA.includes(ctx.u.perfil) ? await anuencias(ctx, todas) : null;

    // Abre a conversa pedida; sem pedido (ou se ela não é mais da pessoa), a primeira da fila.
    let aberta = null;
    if (pedida) { try { aberta = D.ia.conversa(ctx, pedida, dela); } catch (e) { if (!e || e.status !== 404) throw e; } }
    if (!aberta && fila.length) aberta = D.ia.conversa(ctx, fila[0].id, dela);
    const gestor = ANUENCIA.includes(ctx.u.perfil);
    return {
      filtros,
      // Cada contagem diz quantas conversas aparecem se a pessoa clicar naquele filtro, mantendo o outro.
      contagem: { total: todas.length, ia: { todas: doEstado.length, ...conta(doEstado, 'ia', Object.keys(IAS)) }, estado: { todos: daIa.length, ...conta(daIa, 'estado', ESTADOS) } },
      conversas: fila.slice(0, MAX_FILA).map((c) => daFila(ctx, c)),
      foraDaFila: Math.max(0, fila.length - MAX_FILA),
      aberta: aberta && {
        ...daFila(ctx, aberta), telefone: aberta.telefone || '', assumidaEm: aberta.assumida_em || '',
        caso: await casoDaConversa(ctx, aberta.caso_id, bloco && bloco.casos),
        mensagens: aberta.mensagens.map((m) => ({ de: m.de, texto: m.texto, quando: m.quando || '' })),
        pode: {
          assumir: aberta.estado === 'ativa' || aberta.estado === 'aguarda_humano',
          devolver: aberta.estado === 'humano' && (minha(ctx, aberta) || gestor),
          responder: minha(ctx, aberta),
        },
      },
      anuencias: bloco && { avisoH: bloco.avisoH, lembretesH: bloco.lembretesH, itens: bloco.itens },
    };
  });

  app.post('/api/ia/assumir', { perfis: TELA }, async (ctx) => {
    const id = idDe(ctx.corpo.id);
    return { ok: true, estado: await naConversa(ctx, id, (op) => D.ia.assumir(ctx, id, op)) };
  });
  app.post('/api/ia/devolver', { perfis: TELA }, async (ctx) => {
    const id = idDe(ctx.corpo.id);
    return { ok: true, estado: await naConversa(ctx, id, (op) => D.ia.devolver(ctx, id, op)) };
  });
  app.post('/api/ia/responder', { perfis: TELA }, async (ctx) => {
    const id = idDe(ctx.corpo.id), texto = D.texto(ctx.corpo.texto, 'Resposta', { min: 1, max: 4000 });
    return { ok: true, mensagemId: await naConversa(ctx, id, (op) => D.ia.responder(ctx, id, texto, op)) };
  });

  // O texto da mensagem 1 com os nomes do pedido, para copiar e enviar pelo WhatsApp do escritório. Só lê.
  app.get('/api/ia/mensagem1', { perfis: ANUENCIA }, async (ctx) => {
    const caso = await pedidoEmAnuencia(ctx, idDe(ctx.q.get('id')));
    const acao = ACAO_DA_TESE[caso.tese] || 'uma *ação judicial*';
    // Advogados responsáveis e telefones ainda não têm cadastro no CRM: ficam entre colchetes para a pessoa trocar antes de enviar.
    const conferir = ['os nomes e os telefones dos advogados responsáveis, que estão entre colchetes'];
    if (!ACAO_DA_TESE[caso.tese]) conferir.push(`o tipo de ação (a tese deste pedido é "${caso.tese || 'não informada'}")`);
    if (caso.tese === 'Busca e apreensão') conferir.push('a pergunta sobre o ajuizamento: este pedido é de defesa');
    if (!caso.empresaId) conferir.push('a frase de abertura: este pedido não veio de uma empresa parceira');
    return {
      id: caso.id, numero: caso.numero, cliente: caso.cliente, telefone: whats(caso.telefone),
      msg1Em: caso.anuencia.msg1Em || '', lembretes: caso.anuencia.lembretes || 0, reenvio: !!caso.anuencia.msg1Em, envios: enviosDe(caso),
      texto: mensagem1({ nome: primeiroNome(caso.cliente), parceira: caso.empresaId ? caso.empresa : '', acao, advogados: [caso.advogadoId && caso.advogado ? caso.advogado : '[ADVOGADO(A)]'] }),
      conferir,
    };
  });

  // "Marquei como enviada": o primeiro envio grava a hora da mensagem 1; cada reenvio conta como um lembrete.
  app.post('/api/ia/msg1-enviada', { perfis: ANUENCIA }, async (ctx) => {
    const id = idDe(ctx.corpo.id), vistos = contagemDe(ctx.corpo.envios, 'Envios registrados');
    return umPorVez(id, async () => {
      const caso = await pedidoEmAnuencia(ctx, id);
      // A tela diz quantos envios mostrava: se outra pessoa registrou um enquanto a mensagem estava aberta, este não entra em dobro.
      if (vistos !== enviosDe(caso)) throw new Erro(409, 'Outra pessoa registrou um envio deste pedido enquanto a mensagem estava aberta. Atualize a tela e confira antes de marcar de novo.');
      const agora = ctx.agora(), primeira = !caso.anuencia.msg1Em, lembretes = primeira ? 0 : (caso.anuencia.lembretes || 0) + 1;
      await ctx.bx.mudarNegocio(id, await ctx.bx.campos(primeira ? { MSG1EM: agora } : { LEMBRETES: lembretes }));
      // O campo já mudou: se o histórico falhar, o envio vale e a falha fica na auditoria e na resposta.
      const detalhe = { primeira, lembretes }, avisos = [];
      try {
        await D.historico.registrar(ctx, {
          casoId: id, tipo: 'cliente', texto: 'Enviada pelo WhatsApp do escritório (o WhatsApp do CRM não está conectado).',
          titulo: primeira ? 'Mensagem 1 enviada ao cliente (envio manual)' : `Mensagem 1 reenviada ao cliente (lembrete ${lembretes}, envio manual)`,
        });
      } catch (e) {
        detalhe.semHistorico = true;
        avisos.push('O registro no histórico do caso não foi gravado.');
        console.error(`${new Date().toISOString()} ia: histórico da mensagem 1 do caso ${id} não foi gravado — ${String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 200)}`);
      }
      ctx.auditar('ia.msg1', `caso:${id}`, detalhe);
      return { ok: true, msg1Em: primeira ? agora : caso.anuencia.msg1Em, lembretes, avisos };
    });
  });

  // "Avisar parceira agora": mensagem que a parceira lê no Portal, na conversa do pedido. O pedido continua na mesma etapa.
  // O clique dobrado e as duas abas não mandam a mesma mensagem duas vezes: um pedido de cada vez por caso e, dentro da vez, a
  // regra de #anuencias (seção 9 do contrato) — a mesma mensagem com o mesmo título de evento, a menos de REPETIDO_MS da
  // anterior, não sai outra vez (409). O aviso que acabou de sair pela tela de #anuencias também conta.
  app.post('/api/ia/avisar-parceira', { perfis: ANUENCIA }, async (ctx) => {
    const id = idDe(ctx.corpo.id), texto = D.texto(ctx.corpo.texto, 'Mensagem para a parceira', { min: 10, max: 1000 });
    return umPorVez(`parceira:${id}`, async () => {
      const caso = await pedidoEmAnuencia(ctx, id, { comNao: true });
      if (!caso.empresaId) throw new Erro(409, 'Este pedido não veio de uma empresa parceira: não há quem avisar pelo Portal.');
      const ultima = ctx.db.get('SELECT texto, quando FROM eventos WHERE caso_id = ? AND titulo = ? ORDER BY id DESC LIMIT 1', id, TITULO_AVISO);
      const t = ultima ? Date.parse(ultima.quando || '') : NaN;
      if (ultima && ultima.texto === texto && Number.isFinite(t) && Date.parse(ctx.agora()) - t < REPETIDO_MS) {
        throw new Erro(409, 'Esta mensagem já foi enviada à parceira há instantes. Atualize a tela.');
      }
      // O domínio entrega o comentário com a marca do Portal, grava o evento e audita (historico.paraParceira) de uma vez.
      await D.historico.registrar(ctx, { casoId: id, funil: FUNIL, tipo: 'parceira', titulo: TITULO_AVISO, texto, paraParceira: true });
      return { ok: true };
    });
  });

  // "Registrar resposta do cliente": quem pode e de qual etapa (o SIM também depois de um NÃO), quem decide é a tabela de
  // transições. Antes dela, o acesso ao módulo e ao funil do pedido (contrato, seção 11).
  app.post('/api/ia/resposta-cliente', { perfis: ANUENCIA }, async (ctx) => {
    const id = idDe(ctx.corpo.id), resposta = umDe(ctx.corpo.resposta, ['sim', 'nao'], 'Resposta do cliente');
    const como = D.texto(ctx.corpo.como, 'Como respondeu', { min: resposta === 'sim' ? 10 : 0, max: 1000 });
    await D.casoPorId(ctx, id, { modulo: 'indicacoes', funil: FUNIL });
    const r = await D.transicao(ctx, id, resposta === 'sim' ? 'anuencia-sim' : 'anuencia-nao', { como });
    return { ok: true, etapa: r.etapa, avisos: r.avisos || [] };
  });

  // Roteiro da simulação com os números do escritório. Só lê parâmetros.
  app.get('/api/ia/simulacao', { livre: true }, async (ctx) => simulacao(ctx.hoje(), { diasProtocolo: numero(ctx, 'dias_protocolo'), ...regua(ctx) }));
};
// Os textos do layout, para os dados de exemplo (crm/demo/ia.js) mostrarem as mesmas mensagens da simulação; ACAO_DA_TESE,
// primeiroNome e whats vão junto para quem monta a mesma mensagem de anuência (ou o link do WhatsApp) não ter cópia própria.
module.exports.textos = { mensagem1, REVISAO, MENSAGEM_2, MENSAGEM_3, ACAO_DA_TESE, primeiroNome, whats };
