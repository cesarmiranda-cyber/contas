'use strict';
// CRM DEXSATA — módulo "prazo": #prazo/<id>/<aba>, o prazo aberto e as jurisprudências (página 12 do layout).
// Contrato: crm/ARQUITETURA.md. A tela abre com uma chamada só (GET /api/prazo/abrir); cada botão é um POST que chama a
// operação do domínio; cada arquivo sai por uma rota daqui, que confere de quem ele é.
// Quem vê o prazo vê o caso dele — a mesma regra de D.historico.doCaso (o advogado alcança o caso em que tem prazo). Por isso
// o caso é lido a partir do prazo, e não por D.casoPorId, que com "próprios" exige ser o advogado do caso (prazo transferido).
// O negócio lido uma vez segue para o histórico ({ negocio }) e para as conversas das IAs ({ caso }), que conferem de novo quem vê.
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');
const D = require('../dominio');
const { Erro } = D;

const CASOS = ['Indicações', 'Trabalhista'];
// O prazo guarda o funil de quando nasceu; o negócio pode ter sido movido à mão no Bitrix24 depois. Quem não tem o módulo do
// funil em que o caso está agora não alcança o caso por aqui (a mesma regra de D.casoPorId e de casoDoUsuario em prazos.js).
const FUNIL_DO_ID = new Map(CASOS.map((f) => [IDS.funis[f], f]));
const MODULO_DO_FUNIL = { 'Indicações': 'indicacoes', Trabalhista: 'leads' };
const EM_CURSO = ['aberto', 'com_supervisor'];
const MODELOS = 'Modelos de peça', JURIS = 'Jurisprudências';
const ENVIO = ['Peças do escritório', 'Juízo e decisões'];
const COM_ARQUIVO = 14_500_000;
// Teto do pacote da peça: bytes de verdade e número de arquivos (o mesmo do .zip trabalhista).
const PACOTE_MAX = 60 * 1024 * 1024, PACOTE_MAX_ARQUIVOS = 120;
const PACOTE_GRANDE = 'Os documentos passam de 60 MB juntos: baixe um a um.';
const SUPERIORES = ['stj', 'stf'];
// Os documentos da pasta que cada peça costuma responder ou usar (itens de regras.checklist).
const CHAVE_DA_PECA = { revisional: ['contrato', 'laudo'], defesa_empresa: ['inicial_autor', 'citacao_ar', 'defesa_docs'], trabalhista: ['rescisao', 'holerites', 'provas'] };
// Aderência dos modelos: regra fixa e explicada na tela (não é IA).
const PESOS = { peca: 40, tese: 25, tribunal: 15, parte: 15, assunto: 5 };
const REGRA_MODELOS = 'Aderência por regra, não por IA: peça 40% · tese 25% · tribunal 15% · parte contrária 15% · assunto 5%.';
const REGRA_JURIS = 'Relevância por regra, não por IA: a pasta da tese do caso, o tribunal do caso (ou STJ e STF) e os termos do resumo e da fase no nome do arquivo.';
const PALAVRAS_VAZIAS = new Set(['acima', 'abaixo', 'cliente', 'sobre', 'entre', 'quando', 'ainda', 'depois', 'antes', 'desde', 'contra', 'mesmo', 'mesma',
  'outro', 'outra', 'outros', 'outras', 'juntou', 'apresentada', 'apresentado', 'pedido', 'processo', 'quer', 'pelos', 'pelas', 'tambem', 'porque', 'sendo', 'feita', 'feito']);

// ---------- entrada do navegador ----------
const objeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const vazio = (v) => v === undefined || v === null || v === '';
function idDe(v, rotulo = 'Identificador') {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^[1-9]\d{0,14}$/.test(s)) throw new Erro(400, `${rotulo}: identificador inválido.`);
  return Number(s);
}
function umDe(v, lista, rotulo) {
  if (typeof v !== 'string' || !lista.includes(v)) throw new Erro(400, `${rotulo}: escolha uma das opções.`);
  return v;
}
// O leitor de texto do domínio: o mesmo que D.prazos.cumprir e D.transicao usam depois. Conferir aqui com outro leitor deixaria
// passar o que eles recusam — e, ao protocolar, o caso ficaria protocolado com o prazo aberto.
const textoDe = D.texto;
const buscaDe = (v) => textoDe(v, 'Busca', { max: 80, linha: true });
function arquivoDe(v, rotulo) {
  if (!objeto(v) || typeof v.nome !== 'string' || typeof v.base64 !== 'string') throw new Erro(400, `${rotulo}: anexe o arquivo.`);
  return { nome: v.nome, base64: v.base64 };
}

// ---------- texto e datas ----------
const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const palavras = (t) => norm(t).split(/[^a-z0-9]+/).filter(Boolean);
const termosDe = (...textos) => [...new Set(textos.flatMap(palavras).filter((p) => p.length >= 5 && !PALAVRAS_VAZIAS.has(p) && !/^\d+$/.test(p)))];
const diaDe = (iso) => (iso ? R.hojeBR(new Date(iso)) : '');
const HORA = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
const hm = (iso) => (iso && !Number.isNaN(Date.parse(iso)) ? HORA.format(new Date(iso)) : '');
// 'dd/mm', com o ano quando não é o de hoje (como DX.fmt.data)
function dm(dia, hoje) {
  if (!dia || !/^\d{4}-\d{2}-\d{2}/.test(dia)) return '';
  const s = `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
  return dia.slice(0, 4) === hoje.slice(0, 4) ? s : `${s}/${dia.slice(0, 4)}`;
}
const juntar = (partes, sep) => partes.filter((p) => p !== '' && p !== null && p !== undefined).join(sep);
const dmHm = (iso, hoje) => juntar([dm(diaDe(iso), hoje), hm(iso)], ' ');
// "Ana Carolina Prado" → "Ana C. Prado", como o layout escreve o cliente no título do prazo
const LIGACOES = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
function abreviado(nome) {
  const p = String(nome || '').trim().split(/\s+/).filter(Boolean);
  if (p.length < 3) return p.join(' ');
  const meio = p.slice(1, -1).filter((x) => !LIGACOES.has(x.toLowerCase())).map((x) => `${x[0].toUpperCase()}.`);
  return [p[0], ...meio, p[p.length - 1]].join(' ');
}
// Sigla do tribunal ("TJRS · 3ª Vara Cível de Porto Alegre" → "TJRS"); sem sigla reconhecível, o primeiro trecho.
function siglaDo(tribunal) {
  const m = /\b(STF|STJ|TST|TJDFT|TJ[A-Z]{2}|TRF\s?\d|TRT\s?\d{1,2})\b/i.exec(tribunal || '');
  return m ? m[1].toUpperCase().replace(/\s/g, '') : String(tribunal || '').split(' · ')[0].trim().slice(0, 30);
}
// O (?<![\s,]) faz a expressão começar só no início de cada sequência de separadores: o nome vem do Bitrix24 sem limite de
// tamanho, e sem ele o custo é quadrático (um nome de dezenas de milhares de vírgulas e espaços pararia o servidor).
const parteCurta = (nome) => String(nome || '').replace(/(?<![\s,])[\s,]+(S\.?\s?\/?A\.?|LTDA\.?|EIRELI|ME|EPP)\s*$/i, '').trim();
const TESE_CURTA = Object.fromEntries(Object.values(R.TESES).map((t) => [t.nome, t.curto]));
const curtaDaTese = (tese) => TESE_CURTA[tese] || ({ 'Revisão de veículos': 'Revisão veicular', 'Busca e apreensão': 'Defesa busca e apreensão', 'Defesa da empresa': 'Defesa da empresa' }[tese]) || tese;

// ---------- caso do prazo ----------
// null: o negócio não existe mais (ou saiu dos funis de caso). 404: está num funil cujo módulo o perfil não tem — para quem pede,
// o prazo não existe (o comercial não chega por aqui a um caso movido do Trabalhista para Indicações, nem aos arquivos dele).
async function casoDoPrazo(ctx, p) {
  let d;
  try { d = await ctx.bx.negocio(p.caso_id, CASOS); } catch (e) { if (e && e.status === 404) return null; throw e; }
  const funil = FUNIL_DO_ID.get(Number(d.CATEGORY_ID));
  if (!funil || !ctx.nivel(MODULO_DO_FUNIL[funil])) throw new Erro(404, 'Prazo não encontrado.');
  const c = await D.contexto(ctx, [d]);
  return { d, c, caso: D.caso(c, d) };
}
async function casoOuRecusa(ctx, p) {
  const x = await casoDoPrazo(ctx, p);
  if (!x) throw new Erro(409, 'O caso deste prazo não está mais no Bitrix24.');
  return x;
}
// A petição inicial (ou a contestação, na defesa) de um caso ainda não protocolado: cumprir o prazo também protocola o caso.
function protocolaOCaso(ctx, p, caso) {
  if (!caso || p.status !== 'aberto') return { exige: false, pode: false };
  const peca = caso.defesa ? 'Contestação' : 'Petição inicial';
  const naEtapa = caso.trabalhista ? caso.etapa === 'Pasta com a advogada' && !!caso.aceiteEm : caso.etapa === 'Aprovada · em elaboração';
  const exige = p.tipo === peca && naEtapa;
  return { exige, pode: exige && D.acoesPossiveis(ctx, caso).includes('protocolar') };
}

// ---------- o que este usuário pode fazer agora ----------
function acoesDe(ctx, p, x, hoje) {
  const eu = String(ctx.u.id), caso = x && x.caso, nivel = ctx.nivel('prazos');
  const edita = R.pode(ctx.u.perfil, 'prazos', 'editar');
  const emCurso = EM_CURSO.includes(p.status), aberto = p.status === 'aberto';
  const doPrazo = String(p.advogado_id || '') === eu;
  const SO_VE = 'Seu perfil acompanha os prazos sem alterar.';
  const fechado = p.status === 'cumprido' ? 'Este prazo já foi cumprido.' : p.status === 'cancelado' ? 'Este prazo foi cancelado.' : '';
  const comSupervisor = 'A peça está com o supervisor: aguarde a devolução.';
  const motivo = (...regras) => (regras.find(([vale]) => vale) || [false, ''])[1];

  const fatal = p.data_fatal || '';
  const semDia = fatal && fatal <= hoje && (p.data_interna === fatal || fatal < hoje);
  const reagendar = { ate: fatal, motivo: motivo([!edita, SO_VE], [!!fechado, fechado], [p.status === 'com_supervisor', comSupervisor],
    [semDia, fatal < hoje ? 'O prazo fatal já passou: não há data para onde reagendar.' : 'O prazo fatal é hoje: não há para onde reagendar.']) };

  let devolver;
  if (!caso) devolver = { modo: '', motivo: 'O caso deste prazo não está mais no Bitrix24.' };
  else if (caso.etapa === 'Com o advogado · conferência') {
    devolver = { modo: 'pasta', motivo: motivo([!edita, SO_VE], [!emCurso, fechado], [!D.acoesPossiveis(ctx, caso).includes('devolver-pasta'), 'Só o advogado do caso, a coordenação técnica ou a diretoria devolvem a pasta.']) };
  } else {
    const indicacoes = ctx.nivel('indicacoes');
    devolver = { modo: 'diligencia', motivo: motivo([!edita, SO_VE], [!emCurso, fechado],
      [caso.trabalhista, 'Caso trabalhista: não há parceira. Os documentos são pedidos ao cliente pelo comercial, na pasta trabalhista.'],
      [!caso.empresaId, 'Este caso não tem empresa parceira: não há a quem pedir os documentos pelo Portal.'],
      [!R.pode(ctx.u.perfil, 'indicacoes', 'editar'), 'Seu perfil não pede diligências à parceira.'],
      [indicacoes === 'proprios' && caso.advogadoId !== eu, 'Só o advogado do caso pede documentos à parceira.']) };
    if (!devolver.motivo) {
      const vence = R.somaUteis(hoje, 2);
      devolver.vence = fatal && fatal < vence ? (fatal >= hoje ? fatal : hoje) : vence;
      devolver.fatal = fatal && fatal >= devolver.vence ? fatal : '';
    }
  }

  const revisao = { motivo: motivo([!edita, SO_VE], [!!fechado, fechado], [p.status === 'com_supervisor', 'A peça já está com o supervisor.'], [!doPrazo, 'Só o advogado do prazo envia a peça para revisão.']) };
  const consultar = { motivo: motivo([nivel !== 'proprios' && nivel !== 'total', SO_VE], [!emCurso, fechado]) };
  const protocola = protocolaOCaso(ctx, p, caso);
  const cumprir = {
    motivo: motivo([!edita, SO_VE], [!!fechado, fechado], [p.status === 'com_supervisor', `${comSupervisor} Depois da validação, cumpra o prazo aqui.`],
      [protocola.exige && !protocola.pode, 'Cumprir este prazo protocola o caso, e só o advogado do caso, a coordenação técnica ou a diretoria protocolam.']),
    protocolar: protocola.exige, funil: caso ? caso.funil : '', etapaDepois: !caso ? '' : caso.defesa ? 'Em defesa · processo ativo' : 'Protocolada · processo ativo',
    atrasado: !!(fatal && fatal < hoje),
  };
  const supervisor = nivel === 'total' && p.status === 'com_supervisor' && p.revisao === 'enviada';
  const lista = (o) => ({ ...o, pode: !o.motivo });
  return {
    ciencia: !p.ciencia_em && emCurso && doPrazo && edita,
    reagendar: lista(reagendar), devolver: lista(devolver), revisao: lista(revisao), consultar: lista(consultar), cumprir: lista(cumprir),
    // Cancelar o prazo e corrigir a data fatal: só a coordenação técnica e a diretoria, com o prazo em curso.
    cancelar: nivel === 'total' && emCurso, corrigirFatal: nivel === 'total' && emCurso,
    validar: supervisor, ajuste: supervisor, enviarDocumento: edita && !!caso,
  };
}

// ---------- blocos da tela ----------
function etiquetasDe(p, caso, hoje) {
  const l = [{ prioridade: p.prioridade || 'P2', texto: p.prioridade || 'P2' }];
  if (p.ciencia_em) l.push({ texto: `Ciência registrada ${dmHm(p.ciencia_em, hoje)}`, tom: 'verde' });
  else if (EM_CURSO.includes(p.status)) l.push({ texto: 'Ciência pendente', tom: 'laranja' });
  const peca = p.revisao === 'validada' ? ' · peça validada' : p.revisao === 'ajuste' ? ' · ajuste pedido na peça' : '';
  const status = { aberto: `pendente com o advogado${peca}`, com_supervisor: 'com o supervisor · peça em revisão', cumprido: `cumprido em ${dmHm(p.cumprido_em, hoje)}`, cancelado: 'cancelado' }[p.status] || p.status;
  l.push({ texto: `Status: ${status}`, tom: p.status === 'cumprido' ? 'verde' : p.status === 'cancelado' ? 'cinza' : 'azul' });
  if (p.data_fatal) {
    const tom = !EM_CURSO.includes(p.status) ? 'cinza' : p.diasUteis !== null && p.diasUteis <= 1 ? 'vermelho' : p.diasUteis !== null && p.diasUteis <= 3 ? 'laranja' : 'cinza';
    l.push({ texto: `Prazo fatal ${dm(p.data_fatal, hoje)}`, tom });
  } else l.push({ texto: 'Sem prazo fatal', tom: 'cinza' });
  if (p.data_interna) {
    const quando = p.data_interna === hoje ? 'hoje' : dm(p.data_interna, hoje);
    const atrasada = EM_CURSO.includes(p.status) && p.data_interna < hoje;
    l.push({ texto: juntar([`Data interna: ${quando}${atrasada ? ' (atrasada)' : ''}`, p.data_fatal ? `limite para reagendar ${dm(p.data_fatal, hoje)}` : ''], ' · '), tom: atrasada ? 'vermelho' : 'cinza' });
  }
  const segunda = [];
  if (caso) {
    segunda.push({ texto: juntar([caso.processo || caso.numero, caso.processo ? siglaDo(caso.tribunal) : ''], ' · '), tom: 'cinza', quebra: true });
    if (caso.empresa) segunda.push({ texto: caso.empresa, tom: 'cinza' });
  }
  return l.concat(segunda);
}

function resumoDe(p, caso, historico, checklist, hoje) {
  if (!caso) return { fatos: [], eventos: [] };
  const [primeiro, ...resto] = String(caso.faseDetalhe || '').split(' · ').map((s) => s.trim()).filter(Boolean);
  let fase;
  if (caso.trabalhista) fase = { rotulo: 'Fase atual', valor: caso.faseDetalhe || caso.etapa, sub: caso.faseEm ? `desde ${dm(diaDe(caso.faseEm), hoje)}` : caso.limiteProtocolo ? `limite de protocolo ${dm(caso.limiteProtocolo, hoje)}` : '' };
  else if (caso.fase || primeiro) fase = { rotulo: 'Fase atual', valor: primeiro || caso.fase, sub: juntar([caso.faseEm ? dm(diaDe(caso.faseEm), hoje) : '', primeiro ? resto.join(' · ') : ''], ' · ') };
  else fase = { rotulo: 'Fase atual', valor: caso.etapa, sub: caso.processo ? 'fase do processo ainda não registrada' : caso.limiteProtocolo ? `limite de protocolo ${dm(caso.limiteProtocolo, hoje)}` : 'processo ainda não protocolado' };

  const movimento = historico.filter((h) => h.tipo === 'processo').slice(-1)[0];
  const doMovimento = movimento ? `${String(movimento.texto || movimento.titulo).split(' · ')[0]} em ${dm(diaDe(movimento.quando), hoje)}` : '';
  let pedido;
  if (caso.trabalhista) pedido = { rotulo: 'Pedido', valor: juntar(['Trabalhista', caso.trab.reclamada], ' · '), sub: caso.trab.pedidos.join(', ') || doMovimento };
  else if (caso.defesa) pedido = { rotulo: 'Pedido', valor: juntar(['Defesa', caso.defesaDados.tipoAcao], ' · '), sub: juntar([caso.defesaDados.autor ? `autor: ${caso.defesaDados.autor}` : '', doMovimento], ' · ') };
  else pedido = { rotulo: 'Pedido', valor: juntar([curtaDaTese(caso.tese), parteCurta(caso.parteContraria)], ' · ') || caso.titulo, sub: doMovimento || (caso.valorCausa ? `valor da causa R$ ${caso.valorCausa.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '') };

  let cliente;
  if (caso.trabalhista) cliente = { rotulo: 'Cliente', valor: caso.trab.contratoAssinadoEm ? `Contrato assinado em ${dm(diaDe(caso.trab.contratoAssinadoEm), hoje)}` : 'Contrato ainda não assinado', sub: juntar([caso.trab.vinculo, caso.trab.periodo], ' · ') };
  else if (caso.defesa) cliente = { rotulo: 'Cliente', valor: caso.empresa ? `Empresa ${caso.empresa}` : 'Defesa da empresa', sub: 'defesa da própria parceira' };
  else {
    const termo = checklist.find((i) => i.item === 'termo_contratacao');
    const a = caso.anuencia;
    cliente = {
      rotulo: 'Cliente',
      valor: a.resposta === 'SIM' ? `Anuência em ${dm(diaDe(a.em), hoje)}` : a.resposta === 'NÃO' ? 'Cliente respondeu NÃO' : 'Anuência pendente',
      sub: termo && termo.situacao === 'enviado' ? 'termo de contratação assinado' : juntar([caso.cliente, caso.cpfMascarado], ' · '),
    };
  }
  const eventos = historico.slice(-3).reverse().map((h) => ({ quando: h.quando, titulo: h.titulo, texto: h.texto }));
  return { fatos: [fase, pedido, cliente], eventos };
}

function documentosDe(caso, categorias, checklist) {
  const maisNovo = (a, b) => String(b.em || '').localeCompare(String(a.em || ''));
  const total = categorias.reduce((n, g) => n + g.arquivos.length, 0);
  if (!caso) return { total, categorias, paraPeca: [] };
  const juizo = ((categorias.find((g) => g.categoria === 'Juízo e decisões') || {}).arquivos || []).slice().sort(maisNovo).map((a) => ({ ...a, origem: 'Juízo e decisões', item: '' }));
  const tipo = caso.trabalhista ? 'trabalhista' : caso.defesa ? 'defesa_empresa' : 'revisional';
  const origem = caso.trabalhista ? 'Documentos do cliente' : 'Pasta da parceira';
  const daPasta = checklist.filter((i) => CHAVE_DA_PECA[tipo].includes(i.item) && i.situacao === 'enviado')
    .flatMap((i) => i.arquivos.filter((a) => a.id).map((a) => ({ id: a.id, nome: a.nome, tamanho: a.tamanho, em: a.em, origem, item: i.nome })));
  const vistos = new Set(), paraPeca = [];
  for (const a of [...juizo, ...daPasta]) if (!vistos.has(a.id)) { vistos.add(a.id); paraPeca.push(a); }
  return { total, categorias, paraPeca };
}

function alvoDe(p, caso) {
  const sigla = caso ? siglaDo(caso.tribunal) : '', parte = caso ? norm(parteCurta(caso.defesa ? caso.defesaDados.autor : caso.trabalhista ? caso.trab.reclamada : caso.parteContraria)) : '';
  const fora = new Set([...palavras(p.tipo), ...palavras(caso && caso.tese), ...palavras(sigla), ...palavras(parte)]);
  const termos = caso ? termosDe(caso.resumo, caso.faseDetalhe, caso.fase).filter((t) => !fora.has(t)) : [];
  return { peca: norm(p.tipo), tese: caso ? norm(caso.tese) : '', sigla: norm(sigla), parte: parte.length >= 3 ? parte : '', termos, superiores: caso && caso.trabalhista ? ['tst'] : SUPERIORES };
}
function aderencia(m, alvo) {
  const nome = norm(m.nome), ps = new Set(palavras(m.nome)), criterios = [];
  let pontos = 0;
  const soma = (vale, peso, rotulo) => { if (vale) { pontos += peso; criterios.push(rotulo); } };
  soma(alvo.peca && nome.includes(alvo.peca), PESOS.peca, 'peça');
  soma(alvo.tese && norm(m.categoria) === alvo.tese, PESOS.tese, 'tese');
  soma(alvo.sigla && ps.has(alvo.sigla), PESOS.tribunal, 'tribunal');
  soma(alvo.parte && nome.includes(alvo.parte), PESOS.parte, 'parte contrária');
  soma(alvo.termos.some((t) => ps.has(t)), PESOS.assunto, 'assunto');
  return { id: m.id, nome: m.nome, categoria: m.categoria, em: m.em, tamanho: m.tamanho, aderencia: pontos, criterios };
}
function relevancia(j, alvo) {
  if (!alvo.tese || norm(j.categoria) !== alvo.tese) return null;
  const ps = new Set(palavras(j.nome)), criterios = ['mesma tese'];
  let pontos = 2;
  const tribunal = [alvo.sigla, ...alvo.superiores].find((s) => s && ps.has(s));
  if (tribunal) { pontos += 1; criterios.push(tribunal.toUpperCase()); }
  const termos = alvo.termos.filter((t) => ps.has(t));
  if (termos.length) { pontos += Math.min(2, termos.length); criterios.push(termos.length === 1 ? '1 termo do caso' : `${termos.length} termos do caso`); }
  return { id: j.id, nome: j.nome, categoria: j.categoria, em: j.em, tamanho: j.tamanho, relevancia: pontos >= 4 ? 'alta' : 'média', pontos, criterios };
}
function busca(lista, termo) {
  const ps = palavras(termo).filter((p) => p.length >= 2);
  if (!ps.length) return [];
  return lista.filter((j) => { const alvo = norm(`${j.nome} ${j.categoria}`); return ps.every((p) => alvo.includes(p)); }).slice(0, 50);
}

// A linha da revisão pelo supervisor (página 12): enviada → com o supervisor → validada ou com ajuste → com o advogado.
function revisaoDe(ctx, p, arquivos, hoje) {
  const estado = p.revisao || '';
  if (!estado) return { estado, etapas: [], arquivo: null };
  const meu = String(p.advogado_id || '') === String(ctx.u.id), fila = meu ? 'da sua fila' : 'da fila do advogado';
  const envio = ctx.db.get("SELECT quando FROM eventos WHERE prazo_id = ? AND titulo = 'Peça enviada para revisão do supervisor' ORDER BY id DESC LIMIT 1", p.id);
  const doDrive = arquivos.flatMap((g) => g.arquivos).find((a) => Number(a.id) === Number(p.revisao_arquivo));
  const enviadaEm = estado === 'enviada' ? p.revisao_em : (envio && envio.quando) || (doDrive && doDrive.em) || '';
  const etapas = [{ titulo: 'Enviada para revisão', texto: juntar([enviadaEm ? dmHm(enviadaEm, hoje) : '', p.revisao_nome], ' · '), tom: 'verde' }];
  if (estado === 'enviada') {
    etapas.push({ titulo: 'Pendente com o supervisor', texto: `o prazo saiu ${fila} até a devolução`, tom: 'azul', atual: true });
  } else {
    etapas.push({ titulo: 'Pendente com o supervisor', texto: `o prazo saiu ${fila} nesse período`, tom: 'verde' });
    const fala = juntar([p.revisao_por, dmHm(p.revisao_em, hoje)], ' ');
    const nota = p.revisao_nota ? `${fala}: “${p.revisao_nota}”` : fala;
    if (estado === 'validada') etapas.push({ titulo: p.revisao_nota ? 'Validada com ajuste' : 'Validada', texto: nota, tom: 'verde' });
    else etapas.push({ titulo: 'Ajuste pedido pelo supervisor', texto: nota, tom: 'laranja' });
    if (p.status === 'cumprido') etapas.push({ titulo: 'Prazo cumprido', texto: dmHm(p.cumprido_em, hoje), tom: 'verde' });
    else if (p.status === 'aberto') {
      const falta = estado === 'ajuste' ? 'ajustar a peça e enviar de novo para revisão' : p.revisao_nota ? 'corrigir, protocolar e anexar o comprovante' : 'protocolar e anexar o comprovante';
      etapas.push({ titulo: meu ? 'Pendente com você' : `Pendente com ${p.advogado_nome || 'o advogado'}`, texto: falta, tom: 'azul', atual: true });
    }
  }
  return { estado, etapas, arquivo: p.revisao_arquivo ? { nome: p.revisao_nome || 'peça' } : null };
}

// As conversas das IAs com o cliente do caso. { caso: d }: o domínio põe também as conversas do caso de que a pessoa é a dona
// no Bitrix24 (o comercial do caso trabalhista, que não tem prazo); ele mesmo confere o dono.
function conversasDoCaso(ctx, casoId, d) {
  let lista;
  try { lista = D.ia.listar(ctx, { casoId }, { caso: d }); } catch (e) { if (e && e.status === 403) return []; throw e; }
  return lista.slice(0, 10).map((c) => {
    const inteira = D.ia.conversa(ctx, c.id, { caso: d });
    return { id: c.id, ia: c.ia, iaNome: c.ia === 'fernanda' ? 'IA Fernanda' : 'IA Caroline', cliente: c.cliente || '', estado: c.estado, atualizadoEm: c.atualizado_em || '',
      mensagens: inteira.mensagens.map((m) => ({ de: m.de, texto: m.texto, quando: m.quando || '' })) };
  });
}

function prazoDe(p, caso) {
  return {
    id: p.id, tipo: p.tipo, nivel: p.nivel, prioridade: p.prioridade || '', status: p.status, situacao: p.situacao, diasUteis: p.diasUteis,
    inicio: p.inicio || '', dataInterna: p.data_interna || '', dataFatal: p.data_fatal || '', cienciaEm: p.ciencia_em || '', cumpridoEm: p.cumprido_em || '',
    protocolo: p.protocolo_arquivo ? { id: p.protocolo_arquivo, nome: p.protocolo_nome || 'comprovante.pdf' } : null, semProtocolo: p.sem_protocolo || '',
    reagendamentos: Number(p.reagendamentos) || 0, advogadoId: String(p.advogado_id || ''), advogado: p.advogado_nome || '', auto: !!p.auto,
    titulo: juntar([p.tipo, abreviado((caso && caso.cliente) || p.cliente) || (caso && caso.titulo) || ''], ' · '),
  };
}
function casoDe(caso) {
  if (!caso) return null;
  return {
    id: caso.id, funil: caso.funil, numero: caso.numero, titulo: caso.titulo, cliente: caso.cliente, cpfMascarado: caso.cpfMascarado, tese: caso.tese, defesa: caso.defesa,
    trabalhista: caso.trabalhista, etapa: caso.etapa, processo: caso.processo, tribunal: caso.tribunal, tribunalSigla: siglaDo(caso.tribunal), parteContraria: caso.parteContraria,
    empresa: caso.empresa, advogado: caso.advogado, fase: caso.trabalhista ? caso.faseDetalhe : caso.fase, faseDetalhe: caso.trabalhista ? '' : caso.faseDetalhe,
    faseEm: caso.faseEm, ultimaMovimentacao: caso.ultimaMovimentacao, valorCausa: caso.valorCausa, protocoladoEm: caso.protocoladoEm, limiteProtocolo: caso.limiteProtocolo,
    aceiteEm: caso.aceiteEm, distribuidoEm: caso.distribuidoEm, resumo: caso.resumo, reclamada: caso.trab.reclamada, autor: caso.defesaDados.autor,
  };
}

// O acervo é o mesmo para todos os prazos e ler as subpastas dele custa um pedido ao Bitrix24 por tese: quem guarda a lista é
// o domínio (D.acervo.listar, por alguns minutos, descartada quando o CRM envia ou apaga). soGuardado: só o que já está
// guardado, sem pedir nada ao Bitrix24 (null quando não há nada guardado).
async function acervoDe(ctx, classe, soGuardado = false) {
  try {
    const itens = await D.acervo.listar(ctx, classe, { soGuardado });
    return itens === null ? { carregar: true } : itens;
  } catch (e) {
    if (e && e.status === 403) return null;
    // o pedido desistiu no meio da leitura — quem pediu foi embora (499) ou o prazo do GET passou (503), o motivo do sinal do
    // pedido (crm/server.js): não é falha do acervo e segue sem linha aqui (o 503 já tem a dele no registro; o 499, nenhuma)
    if (e && ctx.sinal && ctx.sinal.aborted && e === ctx.sinal.reason) throw e;
    // o prazo abre mesmo com o acervo fora do ar: a tela diz que não deu para ler, em vez de mostrar zero
    console.error(`${new Date().toISOString()} prazo: o acervo "${classe}" não pôde ser lido — ${String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 200)}`);
    return { indisponivel: true };
  }
}

async function abrir(ctx) {
  const p = D.prazos.obter(ctx, idDe(ctx.q.get('id'), 'Prazo'));
  const termo = buscaDe(ctx.q.get('busca'));
  // as jurisprudências só são lidas na aba delas (aba=jurisprudencias) ou numa busca; nas outras abas vai o que já está
  // guardado e, sem nada guardado, { carregar: true } — a tela mostra o atalho para a aba, sem número
  const naAba = ctx.q.get('aba') === 'jurisprudencias' || !!termo;
  const x = await casoDoPrazo(ctx, p);
  const hoje = ctx.hoje(), nivel = ctx.nivel('prazos'), acervo = R.pode(ctx.u.perfil, 'acervo', 'ver');
  const [arquivos, historico, modelos, juris] = await Promise.all([
    x ? D.arquivos.listar(ctx, x.d) : [],
    x ? D.historico.doCaso(ctx, x.caso.id, { negocio: x.d }) : [],
    acervo ? acervoDe(ctx, MODELOS) : null,
    acervo ? acervoDe(ctx, JURIS, !naAba) : null,
  ]);
  const caso = x && x.caso, checklist = x ? D.checklist(x.c, x.d) : [];
  const alvo = alvoDe(p, caso);
  const consultas = nivel === 'proprios' || nivel === 'total' ? D.consultas.listar(ctx, { prazoId: p.id }) : [];
  const ordenarModelos = (a, b) => b.aderencia - a.aderencia || String(b.em || '').localeCompare(String(a.em || ''));
  const listaJuris = Array.isArray(juris) ? juris : [];
  const doCaso = listaJuris.map((j) => relevancia(j, alvo)).filter(Boolean).sort((a, b) => b.pontos - a.pontos || String(b.em || '').localeCompare(String(a.em || '')));
  return {
    hoje,
    prazo: prazoDe(p, caso),
    caso: casoDe(caso),
    etiquetas: etiquetasDe(p, caso, hoje),
    resumo: resumoDe(p, caso, historico, checklist, hoje),
    historico: historico.slice().reverse().map((h) => ({ quando: h.quando, tipo: h.tipo, titulo: h.titulo, texto: h.texto, quem: h.quem, paraParceira: !!h.paraParceira, doPrazo: Number(h.prazoId) === p.id })),
    documentos: { ...documentosDe(caso, arquivos, checklist), envio: ENVIO },
    modelos: !modelos ? { acesso: false } : { acesso: true, indisponivel: !!modelos.indisponivel, regra: REGRA_MODELOS,
      total: Array.isArray(modelos) ? modelos.length : 0, itens: Array.isArray(modelos) ? modelos.map((m) => aderencia(m, alvo)).sort(ordenarModelos) : [] },
    jurisprudencias: !juris ? { acesso: false } : {
      acesso: true, carregar: !!juris.carregar, indisponivel: !!juris.indisponivel, regra: REGRA_JURIS, total: listaJuris.length,
      filtro: caso ? [caso.tese, alvo.sigla.toUpperCase(), parteCurta(caso.parteContraria), p.tipo].filter(Boolean) : [],
      doCaso, busca: termo, resultados: termo ? busca(listaJuris, termo) : null,
    },
    revisao: revisaoDe(ctx, p, arquivos, hoje),
    consultas: consultas.map((c) => ({ id: c.id, assunto: c.assunto, status: c.status, autor: c.autor_nome, criadoEm: c.criado_em, fechadoEm: c.fechado_em || '',
      mensagens: c.mensagens.map((m) => ({ autor: m.autor_nome, minha: String(m.autor_id) === String(ctx.u.id), texto: m.texto, quando: m.quando })) })),
    ia: { conversas: caso ? conversasDoCaso(ctx, caso.id, x.d) : [] },
    acoes: acoesDe(ctx, p, x, hoje),
  };
}

module.exports = (app) => {
  // Tudo o que a tela #prazo/<id> mostra, numa chamada só. Só lê.
  app.get('/api/prazo/abrir', { modulo: 'prazos' }, abrir);

  // ---------- ações do prazo ----------
  // Ciência: a tela chama ao abrir, quando quem abre é o advogado do prazo e a ciência ainda não existe.
  app.post('/api/prazo/ciencia', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const p = await D.prazos.ciencia(ctx, idDe(ctx.corpo.id, 'Prazo'));
    return { ok: true, cienciaEm: p.ciencia_em || '' };
  });
  app.post('/api/prazo/reagendar', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const p = await D.prazos.reagendar(ctx, idDe(ctx.corpo.id, 'Prazo'), { data: ctx.corpo.data, motivo: ctx.corpo.motivo });
    return { ok: true, dataInterna: p.data_interna };
  });
  app.post('/api/prazo/cancelar', { modulo: 'prazos', acao: 'total' }, async (ctx) => {
    const p = await D.prazos.cancelar(ctx, idDe(ctx.corpo.id, 'Prazo'), { motivo: ctx.corpo.motivo });
    return { ok: true, status: p.status };
  });
  // A data fatal lançada errada. Se a nova é anterior à data interna, a interna vem junto (nunca fica depois da fatal).
  app.post('/api/prazo/corrigir-fatal', { modulo: 'prazos', acao: 'total' }, async (ctx) => {
    const p = await D.prazos.corrigirFatal(ctx, idDe(ctx.corpo.id, 'Prazo'), { data: ctx.corpo.data, motivo: ctx.corpo.motivo });
    return { ok: true, dataFatal: p.data_fatal, dataInterna: p.data_interna };
  });
  // Na conferência da pasta, devolve a pasta à parceira; depois dela, pede os documentos por diligência no Portal.
  app.post('/api/prazo/devolver', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const p = D.prazos.obter(ctx, idDe(ctx.corpo.id, 'Prazo'));
    if (!EM_CURSO.includes(p.status)) throw new Erro(409, 'Este prazo já foi cumprido ou cancelado.');
    const { caso } = await casoOuRecusa(ctx, p);
    if (caso.etapa === 'Com o advogado · conferência') {
      const r = await D.transicao(ctx, caso.id, 'devolver-pasta', { orientacao: ctx.corpo.orientacao });
      return { ok: true, modo: 'pasta', etapa: r.etapa, avisos: r.avisos || [] };
    }
    if (caso.trabalhista) throw new Erro(409, 'Caso trabalhista: não há parceira. Os documentos são pedidos ao cliente pelo comercial, na pasta trabalhista.');
    const c = ctx.corpo;
    if (!vazio(c.itens) && typeof c.itens !== 'string' && !Array.isArray(c.itens)) throw new Erro(400, 'Itens: lista inválida.');
    const itens = Array.isArray(c.itens) ? c.itens : textoDe(c.itens, 'Itens', { max: 4000 }).split('\n').map((s) => s.trim()).filter(Boolean);
    const id = await D.diligencias.criar(ctx, { casoId: caso.id, titulo: c.titulo, pedido: c.pedido, itens, vence: c.vence, prazoFatal: c.prazoFatal });
    return { ok: true, modo: 'diligencia', diligenciaId: id };
  });
  app.post('/api/prazo/revisao-enviar', { modulo: 'prazos', acao: 'editar', corpoMax: COM_ARQUIVO }, async (ctx) => {
    const id = idDe(ctx.corpo.id, 'Prazo');
    return { ok: true, revisao: await D.revisao.enviar(ctx, id, { arquivo: arquivoDe(ctx.corpo.arquivo, 'Peça'), nota: ctx.corpo.nota }) };
  });
  app.post('/api/prazo/revisao-validar', { modulo: 'prazos', acao: 'total' }, async (ctx) => ({ ok: true, revisao: await D.revisao.validar(ctx, idDe(ctx.corpo.id, 'Prazo'), { nota: ctx.corpo.nota }) }));
  app.post('/api/prazo/revisao-ajuste', { modulo: 'prazos', acao: 'total' }, async (ctx) => ({ ok: true, revisao: await D.revisao.pedirAjuste(ctx, idDe(ctx.corpo.id, 'Prazo'), { nota: ctx.corpo.nota }) }));
  app.post('/api/prazo/consultar', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const p = D.prazos.obter(ctx, idDe(ctx.corpo.id, 'Prazo'));
    if (!EM_CURSO.includes(p.status)) throw new Erro(409, 'Este prazo já foi cumprido ou cancelado.');
    return { ok: true, consultaId: D.consultas.abrir(ctx, { prazoId: p.id, assunto: ctx.corpo.assunto, texto: ctx.corpo.texto }) };
  });
  // Resposta numa consulta deste prazo (quem abriu escreve de novo; o supervisor responde).
  app.post('/api/prazo/consulta-responder', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const p = D.prazos.obter(ctx, idDe(ctx.corpo.id, 'Prazo'));
    const consultaId = idDe(ctx.corpo.consulta, 'Consulta');
    const desta = ctx.db.get('SELECT id FROM consultas WHERE id = ? AND prazo_id = ?', consultaId, p.id);
    if (!desta) throw new Erro(404, 'Consulta não encontrada neste prazo.');
    return { ok: true, status: D.consultas.responder(ctx, consultaId, ctx.corpo.texto) };
  });

  // Cumprir: comprovante (PDF) ou justificativa. Na petição inicial (ou contestação) de um caso ainda não protocolado,
  // protocola o caso antes — tudo conferido antes de gravar; se o segundo passo falhar, a resposta diz o que ficou feito.
  app.post('/api/prazo/cumprir', { modulo: 'prazos', acao: 'editar', corpoMax: COM_ARQUIVO }, async (ctx) => {
    const c = ctx.corpo, p = D.prazos.obter(ctx, idDe(c.id, 'Prazo'));
    const comArquivo = !vazio(c.arquivo), comJustificativa = !vazio(c.semProtocolo);
    if (comArquivo === comJustificativa) throw new Erro(400, 'Anexe o comprovante de protocolo (PDF) ou marque que o prazo não exige protocolo e justifique: um ou outro.');
    const dados = comArquivo ? { arquivo: arquivoDe(c.arquivo, 'Comprovante') } : { semProtocolo: textoDe(c.semProtocolo, 'Justificativa', { min: 10, max: 1000 }) };
    if (comArquivo) D.pdf(dados.arquivo.nome, dados.arquivo.base64);
    const x = await casoDoPrazo(ctx, p);
    const protocola = protocolaOCaso(ctx, p, x && x.caso);
    if (!protocola.exige) {
      await D.prazos.cumprir(ctx, p.id, dados);
      return { ok: true, cumprido: true, protocolado: false };
    }
    if (!protocola.pode) throw new Erro(403, 'Cumprir este prazo protocola o caso, e só o advogado do caso, a coordenação técnica ou a diretoria protocolam.');
    const processo = textoDe(c.processo, 'Número do processo', { min: 1, max: 40, linha: true });
    if (!D.cnjValido(processo)) throw new Erro(400, 'Número do processo: confira o número CNJ (20 dígitos, com os dígitos verificadores).');
    const tribunal = textoDe(c.tribunal, 'Tribunal e vara', { min: 2, max: 160, linha: true });
    const r = await D.transicao(ctx, x.caso.id, 'protocolar', { processo, tribunal });
    const avisos = r.avisos || [];
    try {
      await D.prazos.cumprir(ctx, p.id, dados);
    } catch (e) {
      // a mensagem de um Erro do domínio ou do Bitrix24 é feita para a pessoa ler; a de um defeito não sai daqui
      const porque = e instanceof Erro && e.status !== 500 ? e.message : 'o registro do cumprimento falhou.';
      return { ok: false, protocolado: true, cumprido: false, etapa: r.etapa, avisos,
        mensagem: `O caso foi protocolado (processo ${processo}, ${tribunal}) e está em "${r.etapa}", mas o prazo não foi cumprido: ${porque} Cumpra o prazo de novo: agora sem o número do processo.` };
    }
    return { ok: true, protocolado: true, cumprido: true, etapa: r.etapa, avisos };
  });

  // Documento para a pasta do caso: peças do escritório (PDF ou Word) e decisões do juízo (PDF).
  app.post('/api/prazo/documento', { modulo: 'prazos', acao: 'editar', corpoMax: COM_ARQUIVO }, async (ctx) => {
    const p = D.prazos.obter(ctx, idDe(ctx.corpo.id, 'Prazo'));
    const categoria = umDe(ctx.corpo.categoria, ENVIO, 'Categoria');
    const a = arquivoDe(ctx.corpo.arquivo, 'Documento');
    const { d } = await casoOuRecusa(ctx, p);
    return { ok: true, arquivo: await D.arquivos.enviar(ctx, d, categoria, a.nome, a.base64) };
  });

  // ---------- arquivos: cada rota confere de quem é ----------
  app.get('/api/prazo/arquivo', { modulo: 'prazos' }, async (ctx) => {
    const p = D.prazos.obter(ctx, idDe(ctx.q.get('id'), 'Prazo'));
    const arquivo = idDe(ctx.q.get('arquivo'), 'Arquivo');
    const { d } = await casoOuRecusa(ctx, p);
    return { arquivo: await D.arquivos.baixar(ctx, d, arquivo) };
  });
  // O pacote com os documentos da peça: ZIP sem compressão (PDF já vem comprimido). D.zip limpa os nomes, numera os repetidos
  // e põe nos arquivos a data e a hora de Brasília de agora. Até 120 arquivos, baixados de 4 em 4 com a soma dos bytes de
  // verdade (o tamanho do checklist vem do Portal e pode não bater). O que a listagem da pasta do caso trouxe já está debaixo
  // dela e sai direto pelo bx.baixar; o resto (id que só o checklist cita) passa pela conferência de D.arquivos.baixar.
  app.get('/api/prazo/pacote', { modulo: 'prazos' }, async (ctx) => {
    const p = D.prazos.obter(ctx, idDe(ctx.q.get('id'), 'Prazo'));
    const x = await casoOuRecusa(ctx, p);
    const categorias = await D.arquivos.listar(ctx, x.d);
    const { paraPeca } = documentosDe(x.caso, categorias, D.checklist(x.c, x.d));
    if (!paraPeca.length) throw new Erro(404, 'Não há documentos para esta peça na pasta do caso.');
    if (paraPeca.length > PACOTE_MAX_ARQUIVOS) throw new Erro(413, `São mais de ${PACOTE_MAX_ARQUIVOS} documentos para um arquivo só: baixe um a um.`);
    if (paraPeca.reduce((n, a) => n + (Number(a.tamanho) || 0), 0) > PACOTE_MAX) throw new Erro(413, PACOTE_GRANDE);
    const listados = new Set(categorias.flatMap((g) => g.arquivos.map((a) => a.id)));
    // Documento que saiu da pasta (ou que só o checklist cita, fora dela) recusa o pacote dizendo qual: um .zip sem ele faria
    // a advogada achar que tem tudo.
    // memo: a subida pelas pastas (o que só o checklist cita) é lida uma vez para o pacote inteiro
    const memo = new Map();
    const baixar = (a) => (listados.has(a.id) ? ctx.bx.baixar(a.id) : D.arquivos.baixar(ctx, x.d, a.id, { memo })).catch((e) => {
      if (e && e.status === 404) throw new Erro(404, `O documento "${String(a.nome || a.id).slice(0, 120)}" não está mais na pasta do caso. Atualize a tela e baixe os outros um a um.`);
      throw e;
    });
    const baixados = [];
    let total = 0;
    for (let k = 0; k < paraPeca.length; k += 4) {
      const lote = await Promise.all(paraPeca.slice(k, k + 4).map(baixar));
      for (const b of lote) {
        total += b.bytes.length;
        if (total > PACOTE_MAX) throw new Erro(413, PACOTE_GRANDE);
        baixados.push(b);
      }
    }
    // o nome que a limpeza esvazia (só barras, por exemplo) sai "documento <n>.pdf"
    const nomeDe = (b, i) => { const nome = b.nome || paraPeca[i].nome; return D.nomeArquivo(nome) ? nome : `documento ${i + 1}.pdf`; };
    // em partes (D.zipPartes): os bytes baixados vão direto para a resposta, sem uma cópia juntada do tamanho do pacote
    const { partes } = D.zipPartes(baixados.map((b, i) => ({ nome: nomeDe(b, i), bytes: b.bytes })), ctx.agora());
    return { arquivo: { nome: `Documentos para ${p.tipo} - ${(x.caso.cliente || x.caso.numero || `caso ${x.caso.id}`)}.zip`, tipo: 'application/zip', partes } };
  });
  app.get('/api/prazo/modelo', { modulo: 'acervo' }, async (ctx) => ({ arquivo: await D.acervo.baixar(ctx, MODELOS, idDe(ctx.q.get('arquivo'), 'Modelo')) }));
  app.get('/api/prazo/jurisprudencia', { modulo: 'acervo' }, async (ctx) => ({ arquivo: await D.acervo.baixar(ctx, JURIS, idDe(ctx.q.get('arquivo'), 'Jurisprudência')) }));
  app.get('/api/prazo/revisao', { modulo: 'prazos' }, async (ctx) => ({ arquivo: await D.revisao.arquivo(ctx, idDe(ctx.q.get('id'), 'Prazo')) }));
};
