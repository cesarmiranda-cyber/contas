'use strict';
// Serviços do domínio (ARQUITETURA.md, seção 5): prazos, histórico do caso, tempo de trabalho, arquivos do caso, acervo e
// parâmetros do escritório. Dependem só do `ctx`, de ./base e de lib/regras — nunca de ./casos.
//
// Toda alteração segue a mesma ordem: perfil e dono (403/404) → estado (409) → entrada (400) → o que é indispensável no
// Bitrix24 → banco do app numa transação só (linha, histórico e auditoria juntos) → complementos (tarefa-espelho e cópia
// interna na linha do tempo do negócio). Recusada, não grava nada. Complemento que falha não desfaz o que já valeu: vai
// para o console.error.
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');
const B = require('./base');
const { Erro, dx } = B;

const CASOS = Object.freeze(['Indicações', 'Trabalhista']);
const FUNIL_POR_ID = new Map(CASOS.map((funil) => [IDS.funis[funil], funil]));
// O módulo que dá alcance aos casos de cada funil. O "ver" de prazos e o histórico valem só nos funis cujo módulo o perfil tem
// (o comercial consulta prazos e não tem Indicações). O que não é do trabalhista vale como Indicações — também o prazo
// gravado sem o funil.
const moduloDoFunil = (funil) => (funil === 'Trabalhista' ? 'leads' : 'indicacoes');
const funisDoPerfil = (ctx) => CASOS.filter((funil) => ctx.nivel(moduloDoFunil(funil)));
const DEFESA = 'Defesa da empresa';
const GESTORES = Object.freeze(['diretor', 'coord_tecnico']);
const PRIORIDADES = Object.freeze(['P1', 'P2', 'P3']);
const STATUS = Object.freeze(['aberto', 'com_supervisor', 'cumprido', 'cancelado']);
const EM_CURSO = Object.freeze(['aberto', 'com_supervisor']);
const TIPOS_EVENTO = Object.freeze(['prazo', 'cliente', 'parceira', 'coordenador', 'processo', 'documento', 'anotacao', 'sistema']);
const CATEGORIAS_TEMPO = Object.freeze(['peca', 'conferencia', 'ia', 'audiencia', 'reuniao']);
const PECAS = 'Peças do escritório';
const JANELA_MARCO = 30000;                     // marco do negócio a até 30 s de um evento do mesmo tipo é o mesmo fato

const T = {
  semAcesso: 'Seu perfil não tem acesso a esta função.',
  semPrazo: 'Prazo não encontrado.',
  semCaso: 'Caso não encontrado.',
  semArquivo: 'Arquivo não encontrado.',
  semAcervo: 'Acervo não encontrado.',
  semCategoria: 'Categoria de documento desconhecida.',
  mudou: 'O prazo mudou enquanto você trabalhava nele. Abra de novo e repita.',
  comSupervisor: 'A peça deste prazo está com o supervisor: aguarde a devolução.',
  fechado: 'Este prazo já foi cumprido ou cancelado.',
  advogado: 'Advogado: escolha um advogado ativo.',
};

// ---------- entrada (mesmas mensagens de operacoes.js) ----------
const objeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const corpo = (v) => (objeto(v) ? v : {});
const vazio = (v) => v === undefined || v === null || v === '';
const inteiro = (v) => { const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : ''; return /^[1-9]\d{0,14}$/.test(s) ? Number(s) : 0; };
const br = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
const reais = (n) => `R$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dataReal = (v) => typeof v === 'string' && v.length === 10 && B.dia(v) === v;
const instante = (v) => { const t = typeof v === 'string' && v ? Date.parse(v) : NaN; return Number.isNaN(t) ? null : t; };
const diaBR = (iso) => { const t = instante(iso); return t === null ? '' : R.hojeBR(new Date(t)); };

// Id citado nos dados (caso, prazo, publicação): malformado é entrada errada. 0 e '' valem "não informado".
function ref(v, nome, opcional = false) {
  if (vazio(v) || v === 0 || v === '0') {
    if (opcional) return 0;
    throw new Erro(400, `${nome}: informe.`);
  }
  const n = inteiro(v);
  if (!n) throw new Erro(400, `${nome}: identificador inválido.`);
  return n;
}
// Texto digitado: o leitor do domínio (base.js) — sem controle nem marcas de direção, e o mínimo conta só o que se lê.
const texto = B.texto;
function data(v, nome, opcional = false) {
  if (vazio(v)) {
    if (opcional) return '';
    throw new Erro(400, `${nome}: informe a data.`);
  }
  if (!dataReal(v) || v < '2000-01-01' || v > '2099-12-31') throw new Erro(400, `${nome}: data inválida.`);
  return v;
}
function umDe(v, lista, nome) {
  if (typeof v !== 'string' || !lista.includes(v)) throw new Erro(400, `${nome}: escolha uma das opções.`);
  return v;
}
// Filtro por lista fechada: um nome ou vários. null = sem filtro; lista vazia = nada casa.
function varios(v, lista, nome) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string' && !Array.isArray(v)) throw new Erro(400, `${nome}: filtro inválido.`);
  return [...new Set([].concat(v).map((x) => umDe(x, lista, nome)))];
}
function simNao(v, nome) {
  if (vazio(v) || v === false || v === 0 || v === '0') return false;
  if (v === true || v === 1 || v === '1') return true;
  throw new Erro(400, `${nome}: valor inválido.`);
}

// ---------- o que vem depois de gravar ----------
const anotar = (oQue, e) => console.error(`${new Date().toISOString()} serviços: ${oQue} — ${String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 200)}`);
async function complemento(oQue, fazer) {
  try { return await fazer(); } catch (e) { anotar(oQue, e); return undefined; }
}

// ---------- leitura do caso no Bitrix24 ----------
const funilDe = (d) => FUNIL_POR_ID.get(Number(d.CATEGORY_ID)) || null;
async function negocioDoCaso(ctx, id, funil) {
  try { return await ctx.bx.negocio(id, funil || CASOS); } catch (e) { if (e && e.status === 404) throw new Erro(404, T.semCaso); throw e; }
}
// Dono do caso (seção 4 do contrato): comercial pelo UF_CRM_DX_COMERCIAL; os demais pelo UF_CRM_DX_ADVOGADO.
function ehDono(ctx, d) {
  const campo = ctx.u.perfil === 'comercial' ? 'COMERCIAL' : 'ADVOGADO';
  return String(d[dx(campo)] ?? '') === String(ctx.u.id);
}
function advogadoAtivo(ctx, v) {
  const id = inteiro(v);
  const c = id ? ctx.db.get(`SELECT bitrix_id, nome FROM colaboradores WHERE bitrix_id = ? AND ${B.EH_ADVOGADO} AND ativo = 1`, String(id)) : null;
  if (!c) throw new Erro(400, T.advogado);
  return { id: String(c.bitrix_id), nome: c.nome || `Usuário ${c.bitrix_id}` };
}

// ================= Histórico do caso =================
// O registro que vale é o da tabela `eventos` (só inclusão). A linha do tempo do negócio no Bitrix24 recebe uma cópia.
//
// Vazamento: o Portal do Parceiro mostra à parceira todo comentário do negócio que COMEÇA com uma das duas marcas
// (portal/bitrix.js, conversa). A cópia interna começa sempre por MARCA_INTERNA, antes de qualquer coisa que a pessoa tenha
// digitado: mesmo que o título ou o texto tragam uma marca do Portal, ela nunca fica no começo do comentário.
const MARCA_INTERNA = '[CRM DEXSATA · interno]';
for (const marca of [B.MARCA_DEXSATA, B.MARCA_PARCEIRA]) {
  if (typeof marca !== 'string' || !marca || MARCA_INTERNA.startsWith(marca) || marca.startsWith(MARCA_INTERNA)) {
    throw new Error('serviços: a marca da cópia interna do histórico colide com uma marca do Portal do Parceiro.');
  }
}
// Os códigos de formatação do Bitrix24 ([b], [USER=1]…, [DISK FILE ID=…]) saem; o texto fica.
const semCodigos = (t) => String(t).replace(/\[DISK FILE ID=[^\]]*\]/gi, '[arquivo no Bitrix24]').replace(/\[\/?(?:b|i|u|s|p|url|user|color|size|font|quote|list|img|\*)(?:=[^\]]*)?\]/gi, '').trim().slice(0, 4000);
const textoDaCopia = (e) => [`${MARCA_INTERNA} ${e.titulo}`, e.texto, `— ${e.quem}`].filter(Boolean).join('\n');

// Grava o evento (serve dentro de ctx.db.tx: é síncrona). Devolve o que a cópia precisa.
function gravarEvento(ctx, e) {
  const id = ctx.db.ins('eventos', { caso_id: e.casoId, prazo_id: e.prazoId || null, quando: ctx.agora(), quem_id: String(ctx.u.id), quem_nome: ctx.u.nome, tipo: e.tipo, titulo: e.titulo, texto: e.texto || '' });
  return { id, casoId: e.casoId, titulo: e.titulo, texto: e.texto || '', quem: ctx.u.nome };
}
const copiar = (ctx, evento) => complemento(`a cópia do evento ${evento.id} na linha do tempo do caso ${evento.casoId} não foi gravada`, () => ctx.bx.comentar(evento.casoId, textoDaCopia(evento)));

// O que é engano de quem programa (caso, tipo, prazo de outro caso) é Error simples; o que a pessoa digita (título, texto) é 400.
function eventoDe(ctx, dados) {
  const engano = (oQue) => new Error(`historico.registrar: ${oQue}.`);
  if (!objeto(dados)) throw engano('esperava { casoId, tipo, titulo, texto }');
  const casoId = inteiro(dados.casoId);
  if (!casoId) throw engano('casoId inválido');
  if (!vazio(dados.funil) && !CASOS.includes(dados.funil)) throw engano(`funil desconhecido (use ${CASOS.join(' ou ')})`);
  if (typeof dados.tipo !== 'string' || !TIPOS_EVENTO.includes(dados.tipo)) throw engano(`tipo desconhecido (use um de: ${TIPOS_EVENTO.join(', ')})`);
  if (![undefined, null, false, true].includes(dados.paraParceira)) throw engano('paraParceira é verdadeiro ou falso');
  let prazoId = null;
  if (!vazio(dados.prazoId) && dados.prazoId !== 0) {
    prazoId = inteiro(dados.prazoId);
    const p = prazoId ? ctx.db.get('SELECT caso_id FROM prazos WHERE id = ?', prazoId) : null;
    if (!p || Number(p.caso_id) !== casoId) throw engano('prazoId não é um prazo deste caso');
  }
  return {
    casoId, prazoId, funil: dados.funil || null, tipo: dados.tipo, paraParceira: dados.paraParceira === true,
    titulo: texto(dados.titulo, 'Título', { min: 1, max: 200, linha: true }), texto: texto(dados.texto, 'Texto', { max: 4000 }),
  };
}

// repetido(ctx, casoId, titulo, texto) → true se o último evento do caso com este título tem o mesmo texto e é de menos de
// D.REPETIDO_MS (o mesmo aviso à parceira de novo, por #anuencias ou por #ia: chame dentro de D.umPorVez(`parceira:<id>`)).
function eventoRepetido(ctx, casoId, titulo, txt) {
  const ultima = ctx.db.get('SELECT texto, quando FROM eventos WHERE caso_id = ? AND titulo = ? ORDER BY id DESC LIMIT 1', inteiro(casoId), titulo);
  return !!ultima && ultima.texto === txt && require('./vez').recente(ctx, ultima.quando);
}

// registrar(ctx, { casoId, funil, prazoId, tipo, titulo, texto, paraParceira }) → id do evento
async function registrarEvento(ctx, dados) {
  const e = eventoDe(ctx, dados);
  if (!e.paraParceira) {
    const evento = gravarEvento(ctx, e);
    await copiar(ctx, evento);
    return evento.id;
  }
  // Para a parceira o comentário É a entrega: vai primeiro, com a marca que o Portal reconhece, e leva só a mensagem
  // (o texto; sem texto, o título). Se ele falhar, a exceção sobe e nada é gravado. Mensagem sem nada para ler não sai: o
  // leitor de texto já devolve '' para o que é só invisível, e esta é a última conferência antes da marca.
  const mensagem = e.texto || e.titulo;
  if (!B.oQueSeLe(mensagem)) throw new Erro(400, 'Escreva a mensagem.');
  const d = await negocioDoCaso(ctx, e.casoId, e.funil);
  if (!inteiro(d.COMPANY_ID)) throw new Erro(409, 'Este caso não tem empresa parceira: não há para quem enviar a mensagem.');
  const comentario = await ctx.bx.comentar(e.casoId, `${B.MARCA_DEXSATA} ${mensagem}`);
  return ctx.db.tx(() => {
    const evento = gravarEvento(ctx, e);
    // é por este par que doCaso sabe que o comentário e o evento são o mesmo fato
    ctx.auditar('historico.paraParceira', `caso:${e.casoId}`, { evento: evento.id, comentario });
    return evento.id;
  });
}

// Quem vê o histórico: quem tem o módulo do funil do caso. Sem ele o caso não existe para a pessoa, mesmo com o módulo de
// prazos (o comercial consulta prazos, mas Indicações não é do perfil dele). Com `proprios` no funil e nos prazos, só o dono do
// caso ou quem tem (ou teve) prazo nele — para os outros o caso também não existe.
function exigeVerCaso(ctx, d, funil) {
  const doFunil = ctx.nivel(moduloDoFunil(funil));
  if (!doFunil) throw new Erro(404, T.semCaso);
  const niveis = [doFunil, ctx.nivel('prazos')].filter(Boolean);
  if (niveis.some((n) => n !== 'proprios') || ehDono(ctx, d)) return;
  if (!ctx.db.get('SELECT 1 AS ok FROM prazos WHERE caso_id = ? AND advogado_id = ? LIMIT 1', Number(d.ID), String(ctx.u.id))) throw new Erro(404, T.semCaso);
}

// Datas do negócio que contam a história do caso. Cada marco leva o tipo do evento que o CRM registra ao gravar a mesma
// data: é pelo tipo e pela hora que doCaso reconhece o par e mostra só o evento, que diz quem fez.
function marcosDoNegocio(d, n, funil) {
  const f = (c) => d[dx(c)], defesa = n.tese === DEFESA, trabalhista = funil === 'Trabalhista', lista = [];
  const marco = (quando, tipo, titulo, detalhe = '', quem = '') => {
    const t = instante(quando);
    if (t !== null) lista.push({ t, quando: new Date(t).toISOString(), tipo, titulo, texto: detalhe, quem, origem: 'negocio', prazoId: null, paraParceira: false });
  };
  const valor = B.dinheiro(f('ORCVALOR')), limite = B.dia(f('LIMPROT'));
  marco(d.DATE_CREATE, 'sistema', 'Caso criado', n.origem ? `Origem: ${n.origem}` : '');
  marco(f('CAPTEM'), 'sistema', 'Processo captado', n.forma ? `Captação: ${n.forma}` : '');
  marco(f('ENVEM'), 'parceira', defesa ? 'Defesa enviada pela parceira' : 'Indicação recebida',
    [n.parceira, f('ACEITESEM') ? `${R.ACEITES.length} aceites de conformidade registrados` : ''].filter(Boolean).join(' · '), String(f('ENVPOR') || ''));
  marco(f('MSG1EM'), 'cliente', 'Pedido de anuência enviado ao cliente');
  marco(f('ANUEM'), 'cliente', n.anuencia ? `Anuência do cliente: ${n.anuencia}` : 'Anuência do cliente');
  marco(f('ORCEM'), 'parceira', 'Orçamento enviado para aprovação', valor > 0 ? reais(valor) : '');
  // no trabalhista não há distribuição pela coordenação: é o comercial que envia a pasta para a advogada
  marco(f('DISTEM'), trabalhista ? 'documento' : 'coordenador', trabalhista ? 'Pasta enviada para a advogada' : 'Caso distribuído', n.advogado ? `Para ${n.advogado}` : '');
  marco(f('ACEITEEM'), 'documento', 'Pasta conferida e aceita', limite ? `Limite de protocolo: ${br(limite)}` : '');
  marco(f('CONTENVEM'), 'cliente', 'Contrato enviado ao cliente');
  marco(f('CONTASSEM'), 'cliente', 'Contrato assinado');
  marco(f('PROTEM'), 'processo', defesa ? 'Defesa protocolada' : 'Petição inicial protocolada',
    [f('PROCESSO') ? `Processo ${f('PROCESSO')}` : '', String(f('TRIBUNAL') || '')].filter(Boolean).join(' — '));
  // no trabalhista a fase está em FASEDET (a lista FASE só tem as fases do revisional)
  const fase = trabalhista ? String(f('FASEDET') || '') : n.fase;
  marco(f('FASEEM'), 'processo', fase ? `Fase do processo: ${fase}` : 'Fase do processo', trabalhista ? '' : String(f('FASEDET') || ''));
  return lista;
}

// O negócio que o módulo já leu (o `d` de D.casoPorId), para o caso não ser lido duas vezes. Tem de ser o deste caso: outro é
// engano de quem programa (Error simples); de outro funil — ou que não é caso — é o mesmo 404 que a leitura daria.
function negocioJaLido(d, id, funil) {
  if (!objeto(d) || inteiro(d.ID) !== id) throw new Error('historico.doCaso: o negócio passado não é o deste caso.');
  const doFunil = funilDe(d);
  if (!doFunil || (funil && doFunil !== funil)) throw new Erro(404, T.semCaso);
  return d;
}

// doCaso(ctx, casoId, { funil, negocio }) → [{ quando, tipo, titulo, texto, quem, origem, prazoId, paraParceira }], do mais antigo ao mais novo.
// origem: 'crm' (evento do banco) · 'parceira' (ela escreveu no Portal) · 'dexsata' (mensagem para ela que não nasceu de
// um evento) · 'negocio' (data do negócio) · 'bitrix' (comentário que alguém escreveu direto no Bitrix24). A cópia interna de um
// evento nunca volta do Bitrix24. Com `negocio` (o negócio bruto já lido pelo módulo, como o `d` de D.casoPorId), o caso não é relido; quem
// vê o histórico continua conferido do mesmo jeito.
// Acordo e repasse têm permissão própria (lib/regras.js): advogado e comercial só veem os valores dos casos que são deles, também aqui.
function podeVerAcordo(ctx, d) {
  const n = ctx.nivel('acordos');
  if (!n) return false;
  return n !== 'proprios' || String(inteiro(d[dx(ctx.u.perfil === 'comercial' ? 'COMERCIAL' : 'ADVOGADO')])) === String(ctx.u.id);
}
const semValorDeAcordo = (i) => (/acordo|parcela|repasse/i.test(`${i.titulo} ${i.texto}`) && /R\$|\d\s*%/.test(i.texto) ? { ...i, texto: 'Valores visíveis só para quem acompanha o acordo.' } : i);
async function historicoDoCaso(ctx, casoId, opcoes) {
  const o = corpo(opcoes), id = inteiro(casoId), bx = ctx.bx;
  if (!['indicacoes', 'leads', 'prazos'].some((m) => ctx.nivel(m))) throw new Erro(403, T.semAcesso);
  if (!id || (!vazio(o.funil) && !CASOS.includes(o.funil))) throw new Erro(404, T.semCaso);
  const d = vazio(o.negocio) ? await negocioDoCaso(ctx, id, o.funil) : negocioJaLido(o.negocio, id, o.funil || null);
  const funil = funilDe(d), f = (c) => d[dx(c)];
  exigeVerCaso(ctx, d, funil);

  const nomeDe = (c) => (vazio(f(c)) ? '' : bx.nomeLista(c, f(c)));
  const [comentarios, origem, forma, anuencia, fase, tese, advogado, empresa] = await Promise.all([
    bx.comentarios(id), nomeDe('ORIGEM'), nomeDe('CAPTFORMA'), nomeDe('ANURESP'), nomeDe('FASE'), nomeDe('TESE'),
    inteiro(f('ADVOGADO')) ? bx.nomeUsuario(f('ADVOGADO')) : '', inteiro(d.COMPANY_ID) ? bx.empresa(d.COMPANY_ID) : null,
  ]);

  const eventos = ctx.db.all('SELECT id, prazo_id, quando, quem_nome, tipo, titulo, texto FROM eventos WHERE caso_id = ? ORDER BY id', id);
  // O comentário entra no Bitrix24 pelo webhook, e lá o autor é sempre o dono do webhook: quem escreveu pelo CRM está na
  // auditoria, onde a operação deixou o id do comentário (e, na entrega de registrar, também o do evento).
  const autores = new Map(), entregas = new Map();
  for (const a of ctx.db.all('SELECT acao, quem_nome, detalhe FROM auditoria WHERE alvo = ? ORDER BY id', `caso:${id}`)) {
    const det = B.ler(a.detalhe, null), comentario = objeto(det) ? inteiro(det.comentario) : 0;
    if (!comentario) continue;
    autores.set(comentario, (objeto(det.vendoComo) && det.vendoComo.nome) || a.quem_nome);
    if (a.acao === 'historico.paraParceira' && inteiro(det.evento)) entregas.set(comentario, inteiro(det.evento));
  }
  const doBanco = new Set(eventos.map((e) => e.id)), entregues = new Set([...entregas.values()].filter((e) => doBanco.has(e)));

  const itens = [];
  // A data que o próprio CRM gravou vem com um evento do mesmo tipo, registrado no mesmo pedido: sai o marco, fica o evento.
  // Evento de outro assunto na mesma hora (o prazo cumprido no instante do protocolo, a resposta à parceira logo depois de
  // a indicação chegar) não apaga marco nenhum.
  const mesmoFato = (m) => eventos.some((e) => e.tipo === m.tipo && Math.abs((instante(e.quando) ?? NaN) - m.t) <= JANELA_MARCO);
  for (const m of marcosDoNegocio(d, { origem, forma, anuencia, fase, tese, advogado, parceira: empresa ? empresa.nome : '' }, funil)) {
    if (!mesmoFato(m)) itens.push(m);
  }
  for (const e of eventos) {
    const t = instante(e.quando);
    itens.push({ t: t ?? 0, quando: t === null ? String(e.quando || '') : new Date(t).toISOString(), tipo: e.tipo || '', titulo: e.titulo || '', texto: e.texto || '', quem: e.quem_nome || '',
      origem: 'crm', prazoId: e.prazo_id || null, paraParceira: entregues.has(e.id) });
  }
  for (const c of comentarios) {
    const t = instante(c.quando), quando = t === null ? '' : new Date(t).toISOString();
    if (c.texto.startsWith(B.MARCA_PARCEIRA)) {
      const [cabecalho, ...resto] = c.texto.slice(B.MARCA_PARCEIRA.length).split('\n');
      itens.push({ t: t ?? 0, quando, tipo: 'parceira', titulo: 'Mensagem da parceira', texto: resto.join('\n').trim(), quem: cabecalho.trim() || 'Parceira', origem: 'parceira', prazoId: null, paraParceira: false });
    } else if (c.texto.startsWith(B.MARCA_DEXSATA)) {
      if (entregues.has(entregas.get(c.id))) continue;           // é a entrega de um evento que já está na lista
      itens.push({ t: t ?? 0, quando, tipo: 'parceira', titulo: 'Mensagem para a parceira', texto: c.texto.slice(B.MARCA_DEXSATA.length).trim(),
        quem: autores.get(c.id) || (await bx.nomeUsuario(c.autorId)) || 'DEXSATA', origem: 'dexsata', prazoId: null, paraParceira: true });
    } else if (!c.texto.startsWith(MARCA_INTERNA)) {
      // Escrito por alguém direto no Bitrix24: só a equipe vê, no histórico (sem marca, o Portal nunca mostra à parceira).
      const limpo = semCodigos(c.texto);
      if (limpo) itens.push({ t: t ?? 0, quando, tipo: 'anotacao', titulo: 'Comentário no Bitrix24', texto: limpo, quem: (await bx.nomeUsuario(c.autorId)) || 'Bitrix24', origem: 'bitrix', prazoId: null, paraParceira: false });
    }
  }
  // O Bitrix24 guarda a hora do comentário sem os milésimos: a ordem é pelo segundo e, no mesmo segundo, marco, evento, conversa.
  itens.sort((a, b) => Math.floor(a.t / 1000) - Math.floor(b.t / 1000));
  const verAcordo = podeVerAcordo(ctx, d);
  return itens.map(({ t: _t, ...item }) => (verAcordo ? item : semValorDeAcordo(item)));
}

// ================= Arquivos do caso =================
// `d` é o negócio bruto do caso, já lido (e conferido) por quem chama.
function casoBruto(d) {
  if (!objeto(d) || !inteiro(d.ID) || !funilDe(d)) throw new Error('arquivos: esperava o negócio bruto de um caso (funil Indicações ou Trabalhista).');
  return d;
}
const pastaGuardada = (d) => inteiro(d[dx('PASTA')]);
// Mesmo caminho do Portal (pastaDoCaso): Clientes/<CPF> - <Nome>/<número>; defesa sem cliente: Clientes/Empresa <id>/<número>.
// Com nomes diferentes cada app criaria a sua pasta para o mesmo caso.
async function criarPastaDoCaso(ctx, d) {
  const bx = ctx.bx, contatoId = inteiro(d.CONTACT_ID), empresaId = inteiro(d.COMPANY_ID);
  let dono;
  if (contatoId) {
    const c = (await bx.contatos([contatoId])).get(contatoId);
    dono = `${(c && c.cpf) || 'sem-cpf'} - ${(c && c.nome) || ''}`;
  } else dono = empresaId ? `Empresa ${empresaId}` : 'Sem cliente';
  const raiz = await bx.subpasta(await bx.subpasta(IDS.drive.Clientes, dono), d[dx('NUMERO')] || `Caso ${d.ID}`);
  await bx.mudarNegocio(d.ID, { [dx('PASTA')]: raiz });
  // quem chamou segue com o mesmo `d`: sem isto, a próxima chamada não acharia a pasta que acabou de nascer
  if (!Object.isFrozen(d)) d[dx('PASTA')] = String(raiz);
  return raiz;
}
// pasta(ctx, d, categoria) → id da subpasta da categoria (cria o que faltar)
async function pastaDoCaso(ctx, d, categoria) {
  casoBruto(d);
  if (!B.CATEGORIAS_DRIVE.includes(categoria)) throw new Erro(400, T.semCategoria);
  const guardada = pastaGuardada(d);
  if (guardada) {
    // 404 aqui é a pasta guardada que sumiu do Drive: o caso ganha outra, no caminho de sempre
    try { return await ctx.bx.subpasta(guardada, categoria); } catch (e) { if (!e || e.status !== 404) throw e; }
  }
  return ctx.bx.subpasta(await criarPastaDoCaso(ctx, d), categoria);
}
const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true });
const arquivoDe = (f) => ({ id: f.id, nome: f.nome, tamanho: f.tamanho, em: f.em });
// listar(ctx, d) → [{ categoria, arquivos: [{ id, nome, tamanho, em }] }] — só as categorias que têm arquivo, na ordem de CATEGORIAS_DRIVE. Não cria nada.
async function listarArquivos(ctx, d) {
  casoBruto(d);
  const raiz = pastaGuardada(d);
  if (!raiz) return [];
  let filhos;
  try { filhos = await ctx.bx.filhos(raiz); } catch (e) { if (e && e.status === 404) return []; throw e; }
  const pastas = filhos.filter((f) => f.tipo === 'pasta' && B.CATEGORIAS_DRIVE.includes(f.nome));
  const conteudos = await Promise.all(pastas.map((p) => ctx.bx.filhos(p.id)));
  const porCategoria = new Map(pastas.map((p, i) => [p.nome, conteudos[i].filter((f) => f.tipo === 'arquivo').map(arquivoDe).sort(porNome)]));
  return B.CATEGORIAS_DRIVE.filter((c) => porCategoria.has(c) && porCategoria.get(c).length).map((categoria) => ({ categoria, arquivos: porCategoria.get(categoria) }));
}
// PDF em toda categoria; Word (.docx) só em "Peças do escritório".
function arquivoDoCaso(categoria, nome, base64) {
  if (categoria !== PECAS) return B.pdf(nome, base64);
  const n = typeof nome === 'string' ? nome.trim().toLowerCase() : '';
  if (n.endsWith('.docx')) return B.word(nome, base64);
  if (n.endsWith('.pdf')) return B.pdf(nome, base64);
  throw new Erro(400, 'Envie a peça em PDF ou Word (.docx).');
}
// enviar(ctx, d, categoria, nome, base64) → { id, nome, tamanho, em }
async function enviarArquivo(ctx, d, categoria, nome, base64) {
  casoBruto(d);
  if (!B.CATEGORIAS_DRIVE.includes(categoria)) throw new Erro(400, T.semCategoria);
  const a = arquivoDoCaso(categoria, nome, base64);
  const guardado = arquivoDe(await ctx.bx.enviar(await pastaDoCaso(ctx, d, categoria), a.nome, a.base64));
  const casoId = Number(d.ID);
  const evento = ctx.db.tx(() => {
    const ev = gravarEvento(ctx, { casoId, tipo: 'documento', titulo: 'Documento anexado', texto: `${categoria}: ${guardado.nome}` });
    ctx.auditar('arquivos.enviar', `caso:${casoId}`, { categoria, arquivo: guardado.id, nome: guardado.nome, tamanho: guardado.tamanho });
    return ev;
  });
  await copiar(ctx, evento);
  return guardado;
}
// baixar(ctx, d, arquivoId, { memo }) → { nome, bytes } — 404 para o arquivo que não está debaixo da pasta deste caso; 502/503
// quando o Bitrix24 não responde à conferência. O registro lido na conferência serve ao download (um disk.file.get só) e, com
// memo (um Map por pedido), as pastas do caminho são lidas uma vez para vários arquivos (o .zip).
async function baixarArquivo(ctx, d, arquivoId, { memo } = {}) {
  casoBruto(d);
  const id = inteiro(arquivoId), raiz = pastaGuardada(d);
  const f = id && raiz ? await ctx.bx.arquivoDentro(id, raiz, memo) : null;
  if (!f) throw new Erro(404, T.semArquivo);
  return ctx.bx.baixar(id, { arquivo: f });
}

// ================= Acervo (jurisprudências e modelos de peça) =================
const CLASSES = Object.freeze({
  'Jurisprudências': Object.freeze({ pasta: IDS.drive['Jurisprudências'], validar: B.pdf }),
  'Modelos de peça': Object.freeze({ pasta: IDS.drive['Modelos de peça'], validar: B.word }),
});
function classeDe(classe) {
  if (typeof classe !== 'string' || !Object.hasOwn(CLASSES, classe)) throw new Erro(404, T.semAcervo);
  return CLASSES[classe];
}
// listar(ctx, classe, { soGuardado }) → [{ id, nome, categoria, tamanho, em }] — a raiz (categoria '') e um nível de subpastas
// (a categoria). Ler o acervo custa um pedido por pasta ao Bitrix24 (uma por tese): a lista fica guardada ACERVO_MS por classe
// (D.guardado), e enviar ou apagar pelo CRM a descarta na hora; o que alguém mudar direto no Drive aparece em até ACERVO_MS.
// soGuardado: só o que já está guardado, sem pedir nada ao Bitrix24 (null quando não há) — a contagem do menu de uma tela.
const ACERVO_MS = 10 * 60000;
const chaveDoAcervo = (classe) => `acervo:${classe}`;
async function lerAcervo(ctx, c) {
  const raiz = await ctx.bx.filhos(c.pasta);
  const pastas = raiz.filter((f) => f.tipo === 'pasta').sort(porNome);
  const conteudos = await Promise.all(pastas.map((p) => ctx.bx.filhos(p.id)));
  const item = (categoria) => (f) => ({ id: f.id, nome: f.nome, categoria, tamanho: f.tamanho, em: f.em });
  return [
    ...raiz.filter((f) => f.tipo === 'arquivo').sort(porNome).map(item('')),
    ...pastas.flatMap((p, i) => conteudos[i].filter((f) => f.tipo === 'arquivo').sort(porNome).map(item(p.nome))),
  ];
}
const guardadosDoAcervo = new WeakMap();      // cliente do Bitrix24 → Map(classe → lista pronta), para o soGuardado
async function listarAcervo(ctx, classe, { soGuardado = false } = {}) {
  ctx.exige('acervo', 'ver');
  const c = classeDe(classe);
  let prontas = guardadosDoAcervo.get(ctx.bx);
  if (!prontas) { prontas = new Map(); guardadosDoAcervo.set(ctx.bx, prontas); }
  if (soGuardado) {
    const g = prontas.get(classe), agora = Date.parse(ctx.agora());
    return g && agora >= g.desde && agora < g.ate ? g.itens.map((x) => ({ ...x })) : null;
  }
  const desde = Date.parse(ctx.agora());
  const itens = await require('./vez').guardado(ctx, chaveDoAcervo(classe), ACERVO_MS, () => lerAcervo(ctx, c), { gravacoes: false });
  prontas.set(classe, { itens, desde, ate: desde + ACERVO_MS });
  return itens.map((x) => ({ ...x }));             // cópia: quem chama pode mexer na lista sem mudar a guardada
}
function esquecerAcervo(ctx, classe) {
  require('./vez').esquecer(ctx, chaveDoAcervo(classe));
  const prontas = guardadosDoAcervo.get(ctx.bx);
  if (prontas) prontas.delete(classe);
}
// O registro bruto do arquivo (para baixar sem ler de novo), se está debaixo da pasta da classe; 404 se não está.
async function arquivoDoAcervo(ctx, classe, id) {
  const c = classeDe(classe), n = inteiro(id);
  const f = n ? await ctx.bx.arquivoDentro(n, c.pasta) : null;
  if (!f) throw new Erro(404, T.semArquivo);
  return f;
}
async function baixarAcervo(ctx, classe, id) {
  ctx.exige('acervo', 'ver');
  const f = await arquivoDoAcervo(ctx, classe, id);
  return ctx.bx.baixar(Number(f.ID), { arquivo: f });
}
// enviar(ctx, classe, categoria, nome, base64) → { id, nome, categoria, tamanho, em } — jurisprudência em PDF, modelo em Word
async function enviarAcervo(ctx, classe, categoria, nome, base64) {
  ctx.exige('acervo', 'editar');
  const c = classeDe(classe);
  // a categoria vira nome de pasta: passa pela mesma limpeza que o Bitrix24 receberia
  const cat = B.nomeArquivo(texto(categoria, 'Categoria', { max: 80, linha: true }));
  const a = c.validar(nome, base64);
  let f;
  try { f = await ctx.bx.enviar(cat ? await ctx.bx.subpasta(c.pasta, cat) : c.pasta, a.nome, a.base64); } finally { esquecerAcervo(ctx, classe); }
  ctx.auditar('acervo.enviar', `acervo:${f.id}`, { classe, categoria: cat, nome: f.nome, tamanho: f.tamanho });
  return { id: f.id, nome: f.nome, categoria: cat, tamanho: f.tamanho, em: f.em };
}
// apagar(ctx, classe, id) → { id, nome } — vai para a lixeira do Drive
async function apagarAcervo(ctx, classe, id) {
  ctx.exige('acervo', 'editar');
  const f = await arquivoDoAcervo(ctx, classe, id), n = Number(f.ID);
  const nome = String(f.NAME || '');                // o nome, para a auditoria dizer o que saiu
  try { await ctx.bx.apagarArquivo(n); } finally { esquecerAcervo(ctx, classe); }
  ctx.auditar('acervo.apagar', `acervo:${n}`, { classe, nome });
  return { id: n, nome };
}

// ================= Prazos =================
// Valem os do banco do app. Cada prazo tem uma tarefa-espelho no Bitrix24, para aparecer na lista de tarefas do advogado;
// ela é complemento: se não puder ser criada ou atualizada, o prazo vale do mesmo jeito.
const nivelDe = (tipo) => (typeof tipo === 'string' && Object.hasOwn(R.TIPOS_PRAZO, tipo) ? R.TIPOS_PRAZO[tipo] : '');
const nivelDoPrazo = (p) => (typeof p.nivel === 'string' && Object.hasOwn(R.NIVEIS, p.nivel) ? p.nivel : nivelDe(p.tipo) || 'N3');

function lerPrazo(ctx, id) {
  const n = inteiro(id);
  return n ? ctx.db.get('SELECT * FROM prazos WHERE id = ?', n) : undefined;
}
// 404 também para o prazo que existe e é de outro advogado, ou de um funil cujo módulo o perfil não tem (o prazo de Indicações
// para o comercial): quem não pode ver não fica sabendo que ele existe.
function prazoVisivel(ctx, id) {
  const p = lerPrazo(ctx, id);
  if (!p || !ctx.nivel(moduloDoFunil(p.funil)) || (ctx.proprios('prazos') && String(p.advogado_id ?? '') !== String(ctx.u.id))) throw new Erro(404, T.semPrazo);
  return p;
}
function prazoEditavel(ctx, id) {
  ctx.exige('prazos', 'editar');
  return prazoVisivel(ctx, id);
}
// Transferir, cancelar e priorizar: só diretoria e coordenação técnica.
function prazoDoGestor(ctx, id) {
  ctx.exige('prazos', 'editar');
  if (!GESTORES.includes(ctx.u.perfil)) throw new Erro(403, T.semAcesso);
  const p = lerPrazo(ctx, id);
  if (!p) throw new Erro(404, T.semPrazo);
  return p;
}
function exigeAberto(p) {
  if (p.status === 'com_supervisor') throw new Erro(409, T.comSupervisor);
  if (p.status !== 'aberto') throw new Erro(409, T.fechado);
}
function exigeEmCurso(p) {
  if (!EM_CURSO.includes(p.status)) throw new Erro(409, T.fechado);
}
// Cada linha sai com a situação de hoje e os dias úteis até a data fatal (ou até a interna, quando não há fatal).
function decorador(ctx) {
  const hoje = ctx.hoje(), memo = new Map();
  const uteis = (alvo) => {
    if (!dataReal(alvo)) return null;
    if (!memo.has(alvo)) memo.set(alvo, R.uteisEntre(hoje, alvo));
    return memo.get(alvo);
  };
  return (p) => ({
    ...p,
    situacao: p.status !== 'aberto' ? p.status : !dataReal(p.data_interna) || p.data_interna > hoje ? 'futuro' : p.data_interna === hoje ? 'hoje' : 'atrasado',
    diasUteis: uteis(p.data_fatal || p.data_interna),
  });
}
const prazoDeHoje = (ctx, id) => decorador(ctx)(lerPrazo(ctx, id));

function tarefaDe(p) {
  const linhas = [`Prazo nº ${p.id} do CRM DEXSATA · ${p.tipo} (nível ${p.nivel})`];
  if (p.processo) linhas.push(`Processo: ${p.processo}`);
  if (p.parceira) linhas.push(`Parceira: ${p.parceira}`);
  if (p.data_fatal) linhas.push(`Prazo fatal: ${br(p.data_fatal)}`);
  linhas.push('Cumpra o prazo no CRM, em "Meus prazos", para anexar o comprovante. Concluir esta tarefa também encerra o prazo, sem comprovante. Reagendar e transferir é só no CRM.');
  return { titulo: `${p.tipo} · ${p.cliente}`, descricao: linhas.join('\n'), responsavelId: p.advogado_id, prazo: p.data_interna, negocioId: p.caso_id };
}
// Leva à tarefa-espelho o que mudou no prazo (`p` já é a linha nova). Tarefa que nunca foi criada, ou que sumiu do Bitrix24,
// é refeita com os dados de agora.
function espelhar(ctx, p, mudanca) {
  return complemento(`a tarefa-espelho do prazo ${p.id} não foi ${p.tarefa_id ? 'atualizada' : 'criada'}`, async () => {
    if (p.tarefa_id) {
      try { await ctx.bx.mudarTarefa(p.tarefa_id, mudanca); return; } catch (e) { if (!e || e.status !== 404) throw e; }
    }
    const tarefa = await ctx.bx.criarTarefa(tarefaDe(p));
    // Enquanto a tarefa era criada o prazo pode ter fechado, ou outra alteração dele pode ter criado a sua: esta sobra, e a
    // que ficou recebe o advogado e a data de agora.
    const r = ctx.db.run("UPDATE prazos SET tarefa_id = ? WHERE id = ? AND status IN ('aberto', 'com_supervisor') AND tarefa_id IS ?", tarefa, p.id, p.tarefa_id ?? null);
    if (r.changes) return;
    await complemento(`a tarefa ${tarefa}, criada para o prazo ${p.id}, sobrou no Bitrix24`, () => ctx.bx.apagarTarefa(tarefa));
    const atual = lerPrazo(ctx, p.id);
    if (atual && atual.tarefa_id && EM_CURSO.includes(atual.status)) await ctx.bx.mudarTarefa(atual.tarefa_id, { responsavelId: atual.advogado_id, prazo: atual.data_interna });
  });
}
// Fecha (ou tira) a tarefa de um prazo que acabou. Tarefa que já não existe não é falha: não há o que fechar.
function encerrarTarefa(ctx, p, comoFazer, oQue) {
  // a tarefa de agora, não a da leitura: enquanto o comprovante subia, outra alteração pode ter criado a tarefa do prazo
  const tarefa = (lerPrazo(ctx, p.id) || p).tarefa_id;
  if (!tarefa) return undefined;
  return complemento(`a tarefa-espelho do prazo ${p.id} não foi ${oQue}`, async () => {
    try { await comoFazer(tarefa); } catch (e) { if (!e || e.status !== 404) throw e; }
  });
}

async function copiasDoCaso(ctx, d, funil) {
  const bx = ctx.bx, contatoId = inteiro(d.CONTACT_ID), empresaId = inteiro(d.COMPANY_ID);
  const [contatos, empresa, tese] = await Promise.all([
    contatoId ? bx.contatos([contatoId]) : null,
    empresaId ? bx.empresa(empresaId) : null,
    vazio(d[dx('TESE')]) ? '' : bx.nomeLista('TESE', d[dx('TESE')]),
  ]);
  const contato = contatos ? contatos.get(contatoId) : null, parceira = empresa ? empresa.nome : '';
  return {
    cliente: (contato && contato.nome) || String(d.TITLE || '').trim() || parceira || `Caso ${d.ID}`,
    processo: String(d[dx('PROCESSO')] || ''), parceira, tese: tese || (funil === 'Trabalhista' ? 'Trabalhista' : ''),
  };
}

// criar(ctx, { casoId, funil, tipo, prioridade, advogadoId, inicio, dataInterna, dataFatal, publicacaoId, auto }) → id
// Sem `funil`, vale o funil em que o caso está (Indicações ou Trabalhista). Padrões: prioridade P2, advogado do caso,
// início hoje, data interna = prazo fatal. O prazo pode nascer atrasado (defesa com prazo curto): a data não é barrada.
async function criarPrazo(ctx, dados) {
  ctx.exige('prazos', 'editar');
  const e = corpo(dados);
  const casoId = ref(e.casoId, 'Caso');
  const funilPedido = vazio(e.funil) ? null : umDe(e.funil, CASOS, 'Funil');
  const tipo = typeof e.tipo === 'string' && Object.hasOwn(R.TIPOS_PRAZO, e.tipo) ? e.tipo : null;
  if (!tipo) throw new Erro(400, 'Tipo do prazo: escolha uma das opções.');
  const prioridade = vazio(e.prioridade) ? 'P2' : umDe(e.prioridade, PRIORIDADES, 'Prioridade');
  const fatal = data(e.dataFatal, 'Prazo fatal', true);
  const interna = vazio(e.dataInterna) ? fatal : data(e.dataInterna, 'Data interna');
  if (!interna) throw new Erro(400, 'Data interna: informe a data.');
  if (fatal && interna > fatal) throw new Erro(400, `Data interna: não pode passar do prazo fatal (${br(fatal)}).`);
  const inicio = vazio(e.inicio) ? ctx.hoje() : data(e.inicio, 'Início');
  const publicacaoId = ref(e.publicacaoId, 'Publicação', true) || null;
  const auto = simNao(e.auto, 'Automático');

  const d = await negocioDoCaso(ctx, casoId, funilPedido);
  const funil = funilDe(d), proprios = ctx.proprios('prazos');
  if (proprios && !ehDono(ctx, d)) throw new Erro(404, T.semCaso);
  const adv = advogadoAtivo(ctx, vazio(e.advogadoId) ? d[dx('ADVOGADO')] : e.advogadoId);
  if (proprios && adv.id !== String(ctx.u.id)) throw new Erro(403, 'Você só cria prazo para você mesmo.');
  const copias = await copiasDoCaso(ctx, d, funil);

  const linha = {
    caso_id: casoId, funil, ...copias, tipo, nivel: nivelDe(tipo), prioridade, auto: auto ? 1 : 0, advogado_id: adv.id, advogado_nome: adv.nome,
    inicio, data_interna: interna, data_fatal: fatal || null, status: 'aberto', publicacao_id: publicacaoId, criado_por: ctx.u.nome, criado_em: ctx.agora(),
  };
  let id;
  const evento = ctx.db.tx(() => {
    id = ctx.db.ins('prazos', linha);
    const ev = gravarEvento(ctx, { casoId, prazoId: id, tipo: 'prazo', titulo: 'Prazo criado',
      texto: `${tipo} para ${adv.nome} · data interna ${br(interna)}${fatal ? ` · prazo fatal ${br(fatal)}` : ''}${auto ? ' · criado automaticamente' : ''}` });
    ctx.auditar('prazos.criar', `prazo:${id}`, { casoId, tipo, prioridade, advogadoId: adv.id, dataInterna: interna, dataFatal: fatal || null, auto, publicacaoId });
    return ev;
  });
  await espelhar(ctx, { ...linha, id, tarefa_id: null });
  await copiar(ctx, evento);
  return id;
}

// listar(ctx, { advogadoId, status, de, ate, casoId }) → linhas + situacao + diasUteis. `de` e `ate` são pela data interna.
// Com `proprios`, vale sempre o advogado que pede, qualquer que seja o filtro. Só vêm os prazos dos funis cujo módulo o perfil
// tem (o comercial fica com os do trabalhista). Filtro de nome desconhecido é engano de quem programa (calado, devolveria os
// prazos de todo mundo).
const FILTROS_PRAZO = ['advogadoId', 'status', 'de', 'ate', 'casoId'];
function listarPrazos(ctx, filtros) {
  ctx.exige('prazos', 'ver');
  const f = filtros === undefined || filtros === null ? {} : filtros;
  if (!objeto(f)) throw new Erro(400, 'Filtro inválido.');
  const estranho = Object.keys(f).find((k) => !FILTROS_PRAZO.includes(k));
  if (estranho) throw new Error(`prazos.listar: filtro desconhecido "${String(estranho).slice(0, 40)}" (use ${FILTROS_PRAZO.join(', ')}).`);
  const advogado = ctx.proprios('prazos') ? String(ctx.u.id) : ref(f.advogadoId, 'Advogado', true);
  const status = varios(f.status, STATUS, 'Status');
  const de = data(f.de, 'De', true), ate = data(f.ate, 'Até', true), casoId = ref(f.casoId, 'Caso', true);
  if (de && ate && de > ate) throw new Erro(400, 'Período: a data inicial é depois da final.');
  const funis = funisDoPerfil(ctx);
  if ((status && !status.length) || !funis.length) return [];

  const onde = [], valores = [];
  const se = (condicao, ...v) => { onde.push(condicao); valores.push(...v); };
  // a mesma regra de moduloDoFunil: o que não é do trabalhista (NULL incluído) é Indicações
  if (funis.length < CASOS.length) se(`(CASE WHEN funil = 'Trabalhista' THEN 'Trabalhista' ELSE 'Indicações' END) IN (${funis.map(() => '?').join(', ')})`, ...funis);
  if (advogado) se('advogado_id = ?', String(advogado));
  if (status) se(`status IN (${status.map(() => '?').join(', ')})`, ...status);
  if (de) se('data_interna >= ?', de);
  if (ate) se('data_interna <= ?', ate);
  if (casoId) se('caso_id = ?', casoId);
  const linhas = ctx.db.all(`SELECT * FROM prazos${onde.length ? ` WHERE ${onde.join(' AND ')}` : ''} ORDER BY data_interna IS NULL, data_interna, prioridade, id`, ...valores);
  return linhas.map(decorador(ctx));
}

function obterPrazo(ctx, id) {
  ctx.exige('prazos', 'ver');
  return decorador(ctx)(prazoVisivel(ctx, id));
}

// ciencia(ctx, id) → linha. Pode ser chamada toda vez que o prazo é aberto, por quem o vê: só grava quando quem abre é o
// advogado responsável e a ciência ainda não existe. Coordenador ou diretor que abre o prazo não dá ciência por ele.
async function ciencia(ctx, id) {
  ctx.exige('prazos', 'ver');
  const p = prazoVisivel(ctx, id), eu = String(ctx.u.id);
  if (p.ciencia_em || !EM_CURSO.includes(p.status) || String(p.advogado_id ?? '') !== eu || !R.pode(ctx.u.perfil, 'prazos', 'editar')) return decorador(ctx)(p);
  const evento = ctx.db.tx(() => {
    ctx.db.upd('prazos', p.id, { ciencia_em: ctx.agora() });
    const ev = gravarEvento(ctx, { casoId: p.caso_id, prazoId: p.id, tipo: 'prazo', titulo: 'Ciência do prazo', texto: `${p.tipo}: ciência registrada` });
    ctx.auditar('prazos.ciencia', `prazo:${p.id}`, null);
    return ev;
  });
  await copiar(ctx, evento);
  return prazoDeHoje(ctx, p.id);
}

// reagendar(ctx, id, { data, motivo }) → linha. Muda a data interna: de hoje em diante e nunca além do prazo fatal.
async function reagendar(ctx, id, dados) {
  const p = prazoEditavel(ctx, id);
  exigeAberto(p);
  const e = corpo(dados), nova = data(e.data, 'Nova data'), motivo = texto(e.motivo, 'Motivo', { min: 10, max: 500 });
  if (nova < ctx.hoje()) throw new Erro(400, 'Nova data: não pode ser antes de hoje.');
  if (p.data_fatal && nova > p.data_fatal) throw new Erro(400, `Nova data: não pode passar do prazo fatal (${br(p.data_fatal)}).`);
  if (nova === p.data_interna) throw new Erro(400, 'Nova data: é a data que o prazo já tem.');
  const evento = ctx.db.tx(() => {
    ctx.db.upd('prazos', p.id, { data_interna: nova, reagendamentos: (Number(p.reagendamentos) || 0) + 1 });
    const ev = gravarEvento(ctx, { casoId: p.caso_id, prazoId: p.id, tipo: 'prazo', titulo: 'Reagendamento',
      texto: `${p.tipo}: de ${dataReal(p.data_interna) ? br(p.data_interna) : 'sem data'} para ${br(nova)} · motivo: ${motivo}` });
    ctx.auditar('prazos.reagendar', `prazo:${p.id}`, { de: p.data_interna, para: nova, motivo });
    return ev;
  });
  await espelhar(ctx, lerPrazo(ctx, p.id), { prazo: nova });
  await copiar(ctx, evento);
  return prazoDeHoje(ctx, p.id);
}

// No índice de tempo entra o tempo líquido da peça. Sem lançamento real, vale o tempo-padrão do nível (regras.NIVEIS).
function tempoPadraoSeFaltar(ctx, p, hoje) {
  const real = ctx.db.get("SELECT COALESCE(SUM(minutos), 0) AS n FROM tempos WHERE prazo_id = ? AND categoria = 'peca'", p.id).n;
  if (real > 0) return;
  ctx.db.ins('tempos', { usuario_id: p.advogado_id, data: hoje, categoria: 'peca', prazo_id: p.id, minutos: R.NIVEIS[nivelDoPrazo(p)].min });
}

// cumprir(ctx, id, { arquivo: { nome, base64 } } | { semProtocolo: 'justificativa' }) → linha
// O comprovante (PDF) vai para "Protocolos", na pasta do caso; sem ele, a justificativa é obrigatória. Um ou outro.
async function cumprir(ctx, id, dados) {
  const p = prazoEditavel(ctx, id);
  exigeAberto(p);
  const e = corpo(dados), comArquivo = !vazio(e.arquivo), comJustificativa = !vazio(e.semProtocolo);
  if (comArquivo && comJustificativa) throw new Erro(400, 'Anexe o comprovante de protocolo ou justifique a falta dele: um ou outro.');
  if (!comArquivo && !comJustificativa) throw new Erro(400, 'Anexe o comprovante de protocolo (PDF) ou marque que o prazo não exige protocolo e justifique.');
  let protocolo = null, justificativa = null;
  if (comArquivo) {
    if (!objeto(e.arquivo)) throw new Erro(400, 'Envie o documento em PDF.');
    const pdf = B.pdf(e.arquivo.nome, e.arquivo.base64);
    let d;
    try { d = await ctx.bx.negocio(p.caso_id, CASOS); } catch (err) {
      if (err && err.status === 404) throw new Erro(409, 'O caso deste prazo não está mais no Bitrix24: não há pasta para guardar o comprovante. Cumpra o prazo sem protocolo, com a justificativa.');
      throw err;
    }
    protocolo = await ctx.bx.enviar(await pastaDoCaso(ctx, d, 'Protocolos'), pdf.nome, pdf.base64);
  } else justificativa = texto(e.semProtocolo, 'Justificativa', { min: 10, max: 1000 });

  let evento;
  try {
    evento = ctx.db.tx(() => {
      // o envio do arquivo demora: o prazo pode ter sido cancelado, cumprido ou transferido nesse meio-tempo
      const r = ctx.db.run("UPDATE prazos SET status = 'cumprido', cumprido_em = ?, protocolo_arquivo = ?, protocolo_nome = ?, sem_protocolo = ? WHERE id = ? AND status = 'aberto' AND advogado_id IS ?",
        ctx.agora(), protocolo ? protocolo.id : null, protocolo ? protocolo.nome : null, justificativa, p.id, p.advogado_id);
      if (!r.changes) throw new Erro(409, T.mudou);
      tempoPadraoSeFaltar(ctx, p, ctx.hoje());
      const ev = gravarEvento(ctx, { casoId: p.caso_id, prazoId: p.id, tipo: 'prazo', titulo: protocolo ? 'Prazo cumprido com protocolo' : 'Prazo cumprido sem protocolo',
        texto: protocolo ? `${p.tipo}: ${protocolo.nome} anexado` : `${p.tipo}: ${justificativa}` });
      ctx.auditar('prazos.cumprir', `prazo:${p.id}`, protocolo ? { protocolo: protocolo.id, nome: protocolo.nome } : { semProtocolo: justificativa });
      return ev;
    });
  } catch (err) {
    // o comprovante subiu e o prazo não fechou: o arquivo sai da pasta (lixeira do Drive), para não parecer protocolo de prazo cumprido
    if (protocolo) await complemento(`o comprovante ${protocolo.id} do prazo ${p.id} ficou na pasta do caso sem o prazo ter sido cumprido`, () => ctx.bx.apagarArquivo(protocolo.id));
    throw err;
  }
  await encerrarTarefa(ctx, p, (tarefa) => ctx.bx.concluirTarefa(tarefa), 'concluída');
  await copiar(ctx, evento);
  return prazoDeHoje(ctx, p.id);
}

// transferir(ctx, id, advogadoId) → linha. O novo advogado dá a própria ciência; o tempo já lançado na peça segue o prazo.
async function transferir(ctx, id, para) {
  const p = prazoDoGestor(ctx, id);
  exigeEmCurso(p);
  const adv = advogadoAtivo(ctx, objeto(para) ? para.advogadoId : para);
  if (adv.id === String(p.advogado_id ?? '')) return decorador(ctx)(p);
  const evento = ctx.db.tx(() => {
    ctx.db.upd('prazos', p.id, { advogado_id: adv.id, advogado_nome: adv.nome, ciencia_em: null });
    ctx.db.run("UPDATE tempos SET usuario_id = ? WHERE prazo_id = ? AND categoria = 'peca'", adv.id, p.id);
    const ev = gravarEvento(ctx, { casoId: p.caso_id, prazoId: p.id, tipo: 'prazo', titulo: 'Prazo transferido', texto: `${p.tipo}: de ${p.advogado_nome || 'ninguém'} para ${adv.nome}` });
    ctx.auditar('prazos.transferir', `prazo:${p.id}`, { de: p.advogado_id, para: adv.id });
    return ev;
  });
  await espelhar(ctx, lerPrazo(ctx, p.id), { responsavelId: adv.id });
  await copiar(ctx, evento);
  return prazoDeHoje(ctx, p.id);
}

// cancelar(ctx, id, motivo) → linha
async function cancelar(ctx, id, porque) {
  return cancelarLinha(ctx, prazoDoGestor(ctx, id), porque);
}
async function cancelarLinha(ctx, p, porque) {
  exigeEmCurso(p);
  const motivo = texto(objeto(porque) ? porque.motivo : porque, 'Motivo', { min: 10, max: 500 });
  const evento = ctx.db.tx(() => {
    ctx.db.upd('prazos', p.id, { status: 'cancelado' });
    const ev = gravarEvento(ctx, { casoId: p.caso_id, prazoId: p.id, tipo: 'prazo', titulo: 'Prazo cancelado', texto: `${p.tipo}: ${motivo}` });
    ctx.auditar('prazos.cancelar', `prazo:${p.id}`, { motivo, de: p.status });
    return ev;
  });
  await encerrarTarefa(ctx, p, (tarefa) => ctx.bx.apagarTarefa(tarefa), 'apagada');
  await copiar(ctx, evento);
  return prazoDeHoje(ctx, p.id);
}

// cancelarDoCaso(ctx, casoId, motivo) → quantos. Os prazos em curso de um caso que acabou de ser encerrado ou reprovado: só
// D.transicao chama, depois de conferir quem pode fechar o caso (o advogado do caso pode, e o prazo cai com ele).
async function cancelarDoCaso(ctx, casoId, motivo) {
  const abertos = ctx.db.all("SELECT * FROM prazos WHERE caso_id = ? AND status IN ('aberto', 'com_supervisor') ORDER BY id", inteiro(casoId));
  for (const p of abertos) await cancelarLinha(ctx, p, motivo);
  return abertos.length;
}

// corrigirFatal(ctx, id, { data, motivo }) → linha. A data fatal foi lançada errada: só a coordenação técnica e a diretoria.
// A data interna nunca fica depois da fatal: se a nova fatal é anterior a ela, a interna vem junto. A fatal pode estar no
// passado: vale o que o juízo marcou.
async function corrigirFatal(ctx, id, dados) {
  const p = prazoDoGestor(ctx, id);
  exigeEmCurso(p);
  const e = corpo(dados), nova = data(e.data, 'Nova data fatal'), motivo = texto(e.motivo, 'Motivo', { min: 10, max: 500 });
  if (nova === p.data_fatal) throw new Erro(400, 'Nova data fatal: é a data que o prazo já tem.');
  const puxa = dataReal(p.data_interna) && nova < p.data_interna;
  const evento = ctx.db.tx(() => {
    ctx.db.upd('prazos', p.id, { data_fatal: nova, ...(puxa ? { data_interna: nova } : {}) });
    const ev = gravarEvento(ctx, { casoId: p.caso_id, prazoId: p.id, tipo: 'prazo', titulo: 'Data fatal corrigida',
      texto: `${p.tipo}: de ${dataReal(p.data_fatal) ? br(p.data_fatal) : 'sem data'} para ${br(nova)}${puxa ? ` · data interna trazida de ${br(p.data_interna)} para ${br(nova)}` : ''} · motivo: ${motivo}` });
    ctx.auditar('prazos.corrigirFatal', `prazo:${p.id}`, { de: p.data_fatal, para: nova, motivo, ...(puxa ? { internaDe: p.data_interna } : {}) });
    return ev;
  });
  const atual = lerPrazo(ctx, p.id);
  await espelhar(ctx, atual, { descricao: tarefaDe(atual).descricao, ...(puxa ? { prazo: nova } : {}) });
  await copiar(ctx, evento);
  return prazoDeHoje(ctx, p.id);
}

// priorizar(ctx, id, 'P1' | 'P2' | 'P3') → linha
async function priorizar(ctx, id, qual) {
  const p = prazoDoGestor(ctx, id);
  exigeEmCurso(p);
  const prioridade = umDe(objeto(qual) ? qual.prioridade : qual, PRIORIDADES, 'Prioridade');
  if (prioridade === p.prioridade) return decorador(ctx)(p);
  const evento = ctx.db.tx(() => {
    ctx.db.upd('prazos', p.id, { prioridade });
    const ev = gravarEvento(ctx, { casoId: p.caso_id, prazoId: p.id, tipo: 'prazo', titulo: 'Prioridade alterada', texto: `${p.tipo}: de ${p.prioridade || 'sem prioridade'} para ${prioridade}` });
    ctx.auditar('prazos.priorizar', `prazo:${p.id}`, { de: p.prioridade, para: prioridade });
    return ev;
  });
  await copiar(ctx, evento);
  return prazoDeHoje(ctx, p.id);
}

// ================= Tempo de trabalho =================
function minutosDe(v) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,4}$/.test(v.trim()) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > 1440) throw new Erro(400, 'Minutos: informe um número inteiro de 1 a 1440.');
  return n;
}
// O tempo-padrão posto ao cumprir é só um substituto: o primeiro lançamento real entra no lugar dele; os seguintes somam.
// prazos.minutos guarda o tempo real lançado na peça (vazio enquanto não há nenhum).
function lancarPeca(ctx, p, minutos, hoje) {
  const padrao = !p.minutos && p.status === 'cumprido' ? ctx.db.get("SELECT id FROM tempos WHERE prazo_id = ? AND categoria = 'peca' ORDER BY id LIMIT 1", p.id) : null;
  if (padrao) ctx.db.upd('tempos', padrao.id, { minutos });
  const id = padrao ? padrao.id : ctx.db.ins('tempos', { usuario_id: p.advogado_id, data: hoje, categoria: 'peca', prazo_id: p.id, minutos });
  ctx.db.upd('prazos', p.id, { minutos: (Number(p.minutos) || 0) + minutos });
  return id;
}
// registrar(ctx, { categoria, prazoId, minutos }) → id do lançamento. Cada chamada soma.
// 'peca' exige o prazo e conta para o advogado do prazo; as outras categorias (tempo indireto) contam para quem lança.
function registrarTempo(ctx, dados) {
  ctx.exige('prazos', 'editar');
  const e = corpo(dados);
  const categoria = umDe(e.categoria, CATEGORIAS_TEMPO, 'Categoria'), minutos = minutosDe(e.minutos);
  const prazoId = ref(e.prazoId, 'Prazo', categoria !== 'peca');
  const p = prazoId ? prazoVisivel(ctx, prazoId) : null;
  if (categoria === 'peca' && p.status === 'cancelado') throw new Erro(409, 'Este prazo foi cancelado: não recebe tempo de peça.');
  return ctx.db.tx(() => {
    const id = categoria === 'peca' ? lancarPeca(ctx, p, minutos, ctx.hoje())
      : ctx.db.ins('tempos', { usuario_id: String(ctx.u.id), data: ctx.hoje(), categoria, prazo_id: p ? p.id : null, minutos });
    ctx.auditar('tempo.registrar', `tempo:${id}`, { categoria, minutos, prazoId: p ? p.id : null });
    return id;
  });
}

// O primeiro dos `dias` dias úteis que terminam hoje (hoje conta, se for útil).
function inicioDaJanela(hoje, dias) {
  let d = hoje, n = R.diaUtil(d) ? 1 : 0;
  while (n < dias) { d = R.somaDias(d, -1); if (R.diaUtil(d)) n++; }
  return d;
}
const arredonda = (n) => Math.round(n * 100) / 100;

// indice(ctx, { dias: 30 }) → uma linha por advogado, do maior índice para o menor (páginas 14 e 21 do layout):
//   { advogadoId, nome, n1, n2, n3, minPadrao, minLiquido, minIndireto: { conferencia, ia, audiencia, reuniao, total },
//     indice, real: { N1, N2, N3 }, atrasados, reagendados, reagendadosPct }
// A janela são os últimos `dias` dias ÚTEIS. n1–n3 e minPadrao: prazos cumpridos na janela. minLiquido: o tempo de peça
// desses mesmos prazos (lançado em qualquer dia), para o índice comparar o padrão e o líquido das mesmas peças.
// indice = minPadrao ÷ minLiquido (null sem tempo líquido). real: média líquida por peça de cada nível. atrasados: abertos
// com a data interna vencida hoje. reagendados: soma dos reagendamentos dos prazos da janela e dos em curso;
// reagendadosPct: quantos por cento desses prazos foram reagendados.
function indice(ctx, opcoes) {
  ctx.exige('desempenho', 'ver');
  if (opcoes !== undefined && opcoes !== null && !objeto(opcoes)) throw new Erro(400, 'Dias: informe um número inteiro de 1 a 366.');
  const o = corpo(opcoes), dias = vazio(o.dias) ? 30 : inteiro(o.dias);
  if (!dias || dias > 366) throw new Erro(400, 'Dias: informe um número inteiro de 1 a 366.');
  const hoje = ctx.hoje(), inicio = inicioDaJanela(hoje, dias);

  const pessoas = new Map();
  const pessoa = (id, nome, nomeNoPrazo) => {
    const k = String(id ?? '');
    if (!k) return null;                                           // prazo sem advogado não entra no índice de ninguém
    if (!pessoas.has(k)) {
      const c = nome ? null : ctx.db.get('SELECT nome FROM colaboradores WHERE bitrix_id = ?', k);
      pessoas.set(k, { advogadoId: k, nome: nome || (c && c.nome) || nomeNoPrazo || `Usuário ${k}`, n1: 0, n2: 0, n3: 0, minPadrao: 0, minLiquido: 0,
        minIndireto: { conferencia: 0, ia: 0, audiencia: 0, reuniao: 0, total: 0 }, atrasados: 0, reagendados: 0,
        liquidoPorNivel: { N1: 0, N2: 0, N3: 0 }, prazos: 0, comReagendamento: 0 });
    }
    return pessoas.get(k);
  };
  for (const c of ctx.db.all(`SELECT bitrix_id, nome FROM colaboradores WHERE ${B.EH_ADVOGADO} AND ativo = 1 ORDER BY bitrix_id`)) pessoa(c.bitrix_id, c.nome);

  const contar = (a, p) => { const n = Number(p.reagendamentos) || 0; a.prazos++; a.reagendados += n; if (n > 0) a.comReagendamento++; };
  // cumprido_em é instante em UTC: a consulta traz um dia de folga e o dia de Brasília decide
  const cumpridos = ctx.db.all(`SELECT p.advogado_id, p.advogado_nome, p.nivel, p.tipo, p.cumprido_em, p.reagendamentos,
      (SELECT COALESCE(SUM(t.minutos), 0) FROM tempos t WHERE t.prazo_id = p.id AND t.categoria = 'peca') AS liquido
    FROM prazos p WHERE p.status = 'cumprido' AND p.cumprido_em >= ? ORDER BY p.id`, R.somaDias(inicio, -1));
  for (const p of cumpridos) {
    const quando = diaBR(p.cumprido_em), a = quando >= inicio && quando <= hoje ? pessoa(p.advogado_id, '', p.advogado_nome) : null;
    if (!a) continue;
    const nivel = nivelDoPrazo(p);
    a[nivel.toLowerCase()]++;
    a.minPadrao += R.NIVEIS[nivel].min;
    a.minLiquido += p.liquido;
    a.liquidoPorNivel[nivel] += p.liquido;
    contar(a, p);
  }
  for (const p of ctx.db.all("SELECT advogado_id, advogado_nome, status, data_interna, reagendamentos FROM prazos WHERE status IN ('aberto', 'com_supervisor') ORDER BY id")) {
    const a = pessoa(p.advogado_id, '', p.advogado_nome);
    if (!a) continue;
    if (p.status === 'aberto' && dataReal(p.data_interna) && p.data_interna < hoje) a.atrasados++;
    contar(a, p);
  }
  // tempo indireto de quem lançou, pelo dia do lançamento; tempo de peça sem prazo (lançado por fora) entra como líquido
  const soltos = ctx.db.all("SELECT usuario_id, categoria, SUM(minutos) AS n FROM tempos WHERE data >= ? AND data <= ? AND (categoria <> 'peca' OR prazo_id IS NULL) GROUP BY usuario_id, categoria", inicio, hoje);
  for (const t of soltos) {
    const a = pessoas.get(String(t.usuario_id ?? ''));
    if (!a) continue;                                              // só entra no índice quem é advogado ou tem prazo
    if (t.categoria === 'peca') a.minLiquido += t.n;
    else if (CATEGORIAS_TEMPO.includes(t.categoria)) { a.minIndireto[t.categoria] += t.n; a.minIndireto.total += t.n; }
  }

  const eu = ctx.proprios('desempenho') ? String(ctx.u.id) : null;
  const media = (minutos, pecas) => (pecas && minutos > 0 ? Math.round(minutos / pecas) : null);
  return [...pessoas.values()].filter((a) => !eu || a.advogadoId === eu).map(({ liquidoPorNivel, prazos, comReagendamento, ...a }) => ({
    ...a,
    indice: a.minLiquido > 0 ? arredonda(a.minPadrao / a.minLiquido) : null,
    real: { N1: media(liquidoPorNivel.N1, a.n1), N2: media(liquidoPorNivel.N2, a.n2), N3: media(liquidoPorNivel.N3, a.n3) },
    reagendadosPct: prazos ? Math.round((comReagendamento / prazos) * 100) : null,
  })).sort((a, b) => (b.indice ?? -1) - (a.indice ?? -1) || a.nome.localeCompare(b.nome, 'pt-BR') || a.advogadoId.localeCompare(b.advogadoId));
}

// ================= Parâmetros do escritório (tabela config, valores em JSON) =================
// Toda automação nasce desligada: o que grava sozinho só roda depois que a diretoria liga. Cada automação tem a sua chave:
// auto_andamento é só o prazo "Dar andamento"; a agenda de follow-up do funil trabalhista é auto_followups.
const P = (rotulo, tipo, padrao) => Object.freeze({ rotulo, tipo, padrao });
const PARAMS = Object.freeze({
  dias_protocolo: P('Dias úteis para protocolar depois do aceite da pasta', 'inteiro', 5),
  dias_protocolo_trab: P('Dias úteis para protocolar a ação trabalhista depois da conferência', 'inteiro', null),
  dias_andamento: P('Dias úteis do prazo automático "Dar andamento"', 'inteiro', null),
  parado_dias: P('Dias sem movimentação para considerar o processo parado', 'inteiro', 60),
  anuencia_aviso_h: P('Horas sem resposta do cliente para avisar da anuência pendente', 'inteiro', 72),
  fatura_aviso_dias: P('Dias antes do vencimento para a fatura entrar em "Vence em breve"', 'inteiro', 3),
  multa_pct: P('Multa da fatura em atraso (%)', 'percentual', null),
  juros_dia_pct: P('Juros por dia de atraso da fatura (%)', 'percentual', null),
  aliquota_pct: P('Alíquota de impostos sobre a receita (%)', 'percentual', null),
  honorarios_pct: P('Honorários do escritório nos acordos (%)', 'percentual', 30),
  rem_advogada_pct: P('Remuneração da advogada (%)', 'percentual', 20),
  rem_comercial_pct: P('Remuneração do comercial (%)', 'percentual', 10),
  repasse_dias: P('Dias para repassar ao cliente a parcela recebida', 'inteiro', 5),
  auto_distribuir: P('Automação: distribuir sozinho', 'sim_nao', false),
  auto_andamento: P('Automação: criar sozinho o prazo "Dar andamento" nos processos parados', 'sim_nao', false),
  auto_faturas_etapa: P('Automação: mudar sozinho a etapa das faturas pela data', 'sim_nao', false),
  auto_followups: P('Automação: agendar sozinho os follow-ups do funil trabalhista', 'sim_nao', false),
});
const INTEIRO_MAX = 100000;
// O valor como pode ficar guardado, ou null quando não serve para o tipo (o que está gravado errado vale como não definido).
function guardavel(def, v) {
  if (def.tipo === 'sim_nao') return v === true || v === false ? v : null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
  if (def.tipo === 'inteiro') return Number.isInteger(v) && v <= INTEIRO_MAX ? v : null;
  return v <= 100 ? v : null;
}
function guardado(ctx, chave) {
  const linha = ctx.db.get('SELECT v FROM config WHERE k = ?', chave);
  return linha ? guardavel(PARAMS[chave], B.ler(linha.v, null)) : null;
}
function chaveDe(chave, quem) {
  if (typeof chave !== 'string' || !Object.hasOwn(PARAMS, chave)) throw new Error(`${quem}: parâmetro desconhecido (${String(chave).slice(0, 40)}).`);
  return chave;
}
// param(ctx, chave) → o valor gravado, ou o padrão, ou null quando não há nenhum dos dois
function param(ctx, chave) {
  const v = guardado(ctx, chaveDe(chave, 'param'));
  return v === null ? PARAMS[chave].padrao : v;
}
// paramDefinido(ctx, chave) → true quando a diretoria gravou um valor que vale (o que param devolve é ele); false quando
// param cai no padrão — é o que a tela usa para mostrar "[validar]" ou o colchete do PDF. Valor gravado fora do formato
// não conta como definido.
const paramDefinido = (ctx, chave) => guardado(ctx, chaveDe(chave, 'paramDefinido')) !== null;
function valorDoParametro(def, valor) {
  if (def.tipo === 'sim_nao') {
    if (valor === true || valor === 1 || valor === '1') return true;
    if (valor === false || valor === 0 || valor === '0') return false;
    throw new Erro(400, `${def.rotulo}: escolha sim ou não.`);
  }
  if (def.tipo === 'inteiro') {
    const n = typeof valor === 'number' ? valor : typeof valor === 'string' && /^\d{1,6}$/.test(valor.trim()) ? Number(valor) : NaN;
    if (!Number.isInteger(n) || n < 0 || n > INTEIRO_MAX) throw new Erro(400, `${def.rotulo}: informe um número inteiro de 0 a ${INTEIRO_MAX}.`);
    return n;
  }
  const n = typeof valor === 'number' ? valor : typeof valor === 'string' && /^\d{1,3}([.,]\d{1,4})?$/.test(valor.trim()) ? Number(valor.trim().replace(',', '.')) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new Erro(400, `${def.rotulo}: informe um percentual de 0 a 100.`);
  return Math.round(n * 10000) / 10000;
}
// definirParam(ctx, chave, valor) → o valor que passa a valer. Só a diretoria (o perfil real de quem pede).
// null, undefined ou '' tiram o valor gravado: volta a valer o padrão.
function definirParam(ctx, chave, valor) {
  if (ctx.u.perfilReal !== 'diretor') throw new Erro(403, T.semAcesso);
  if (typeof chave !== 'string' || !Object.hasOwn(PARAMS, chave)) throw new Erro(400, 'Parâmetro desconhecido.');
  const def = PARAMS[chave], novo = vazio(valor) ? null : valorDoParametro(def, valor);
  const antes = guardado(ctx, chave), de = antes === null ? def.padrao : antes, para = novo === null ? def.padrao : novo;
  if (antes === novo) return para;
  ctx.db.tx(() => {
    if (novo === null) ctx.db.run('DELETE FROM config WHERE k = ?', chave);
    else ctx.db.run('INSERT INTO config (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', chave, JSON.stringify(novo));
    ctx.auditar('parametros.definir', `parametro:${chave}`, { de, para });
  });
  return para;
}

module.exports = {
  prazos: { criar: criarPrazo, listar: listarPrazos, obter: obterPrazo, ciencia, reagendar, cumprir, transferir, cancelar, cancelarDoCaso, corrigirFatal, priorizar, nivelDe },
  historico: { registrar: registrarEvento, doCaso: historicoDoCaso, repetido: eventoRepetido, TIPOS: TIPOS_EVENTO, MARCA_INTERNA },
  tempo: { registrar: registrarTempo, indice, CATEGORIAS: CATEGORIAS_TEMPO },
  arquivos: { pasta: pastaDoCaso, listar: listarArquivos, enviar: enviarArquivo, baixar: baixarArquivo },
  acervo: { listar: listarAcervo, baixar: baixarAcervo, enviar: enviarAcervo, apagar: apagarAcervo, CLASSES: Object.freeze(Object.keys(CLASSES)) },
  param, paramDefinido, definirParam, PARAMS,
};
