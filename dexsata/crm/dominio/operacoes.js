'use strict';
// Operações compartilhadas do domínio (ARQUITETURA.md, "Operações compartilhadas"): o que mais de uma tela faz.
// Cada operação confere perfil e dono, valida a entrada, relê o registro na hora (409 se já não está no estado de origem),
// grava no Bitrix24 numa atualização só e, só depois, registra no histórico do caso e audita. Recusada, não grava nada.
// O que vai para o Bitrix24 é o que o Portal do Parceiro lê (portal/bitrix.js): mesmos campos, etapas e marcas da conversa.
//
// O que a tela vê além do que o contrato escreve (nomes, parâmetros e retornos são os do contrato):
// - Texto: o mínimo conta só o que se lê. Só com caracteres invisíveis é texto vazio: obrigatório → 400 "<Campo>: preencha.";
//   opcional → ''. Para a parceira (marca "[Para a parceira]") nada sai sem algo para ler: 400 "Escreva a mensagem.".
// - Dois pedidos quase juntos para a mesma diligência, chamado, prazo em revisão, fatura ou despesa: o segundo espera, relê e
//   recebe 409. Nada sai em dobro.
// - revisao.enviar guarda a peça direto no Drive (não por D.arquivos.enviar): o histórico e a auditoria ficam só com o envio
//   para revisão, sem um "Documento anexado" a mais. Caso que saiu do Bitrix24 → 409.
// - chamados.responder escreve a resposta antes de mudar a etapa. Se a etapa não muda, a parceira já tem a resposta: a
//   auditoria registra com semEtapa: true e o erro (mesmo status) diz que a resposta já foi e que tentar de novo não a repete.
// - A mesma mensagem como última da conversa não sai de novo. chamados.responder: chamado já em "Respondido" → 409; senão só
//   a etapa muda, e a auditoria leva jaEnviada (o id do comentário) no lugar de comentario. diligencias.comentar → 409.
// - Consultas, follow-ups e conversas das IAs são só banco (e síncronos): o evento entra em `eventos` na mesma transação, sem
//   a cópia na linha do tempo do negócio que D.historico.registrar faz.
// - IA, para advogado e comercial: a conversa é "dele" se ele a assumiu, se o caso tem prazo dele ou, só na IA Fernanda, se o
//   caso tem follow-up dele. followups.criar com `proprios` (advogado) só liga o follow-up a caso que o banco já liga a quem
//   pede (prazo, follow-up ou conversa assumida): fora disso, 404. Sem caso, nada muda.
// - Caso conferido pelo módulo: followups.criar(ctx, dados, { caso: d }) e as operações de D.ia (a opção vem por último) aceitam
//   o negócio bruto que o módulo leu com await D.casoPorId. Se d é um caso e quem pede é o dono dele no Bitrix24, o caso conta
//   como dele (sem prazo nem follow-up no banco). Caso de outro dono ou outro caso: vale a regra de sempre. As de D.ia aceitam
//   também { casos: [d, …] } (os negócios que o módulo leu do Bitrix24), cada um conferido do mesmo jeito.
// - consultas.listar filtra também por prazoId, casoId e autorId (com `proprios`, o autor é sempre quem pede).
// - anexos.baixar(ctx, tipo, negocioId, { modulo: 'acordos' }): o comprovante de repasse pela conferência dos acordos.
// - D.avisos: criar, listar e encerrar os avisos de prioridade (tabela avisos), com a auditoria avisos.criar/avisos.encerrar.
// - faturas.encargos devolve também dias e jurosDia; sem `hoje`, vale o dia do relógio.
// - diligencias.cancelar e chamados.cancelar: o motivo fica no histórico do caso e na auditoria; para a parceira vai só
//   "Diligência cancelada pela DEXSATA." / "Chamado cancelado pela DEXSATA.". O que ela deve saber vai antes, por
//   diligencias.comentar ou chamados.responder.
// - faturas.criar com empresaId e caso sem parceira (cliente direto) → 400 "Empresa: o caso não é de parceira.".
// - Ordem das recusas: perfil (403), entrada (400), dono (404), estado (409) — também em ia.responder e em
//   followups.concluir, adiar e cancelar.
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');
const CAMPOS = require('../../bitrix/campos.json');
const B = require('./base');
const { Erro, dx } = B;

// servicos.js e casos.js entram na primeira chamada: dominio.js carrega os arquivos juntos, e a ordem não pode importar.
let dominio = null;
const D = () => dominio || (dominio = { ...require('./servicos'), ...require('./casos') });

const T = { sumiu: 'Registro não encontrado.', semAcesso: 'Seu perfil não tem acesso a esta função.' };
const F = { casos: ['Indicações', 'Trabalhista'], dilig: 'Diligências da parceira', chamados: 'Chamados', faturas: 'Faturas', despesas: 'Despesas' };
const DILIG = { novo: 'Novo · dar ciência', andamento: 'Em andamento', validando: 'Com o advogado · validando', cumprido: 'Cumprido e baixado', baixado: 'Baixado a pedido, com termo de risco', cancelado: 'Cancelado' };
const FAT = { aVencer: 'A vencer', emBreve: 'Vence em breve', vencida: 'Vencida', repasse: 'Recebida · aguardando repasse', paga: 'Paga', cancelada: 'Cancelada' };
const FAT_ABERTAS = [FAT.aVencer, FAT.emBreve, FAT.vencida];
const DESP = { aPagar: 'A pagar', agendada: 'Agendada', atrasada: 'Atrasada', paga: 'Paga', cancelada: 'Cancelada' };
const DESP_ABERTAS = [DESP.aPagar, DESP.agendada, DESP.atrasada];
const ACORDO = 'Parcela de acordo';

// ---------- entrada ----------
const objeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const corpo = (v) => (objeto(v) ? v : {});
const vazio = (v) => v === undefined || v === null || v === '';
const inteiro = (v) => { const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : ''; return /^[1-9]\d{0,14}$/.test(s) ? Number(s) : 0; };
const centavos = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const br = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
const reais = (n) => `R$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86400000);

// O id do próprio registro: malformado é o mesmo que não existir.
function idDe(v) {
  const n = inteiro(v);
  if (!n) throw new Erro(404, T.sumiu);
  return n;
}
// Id citado nos dados (caso, prazo, empresa, pessoa): malformado é entrada errada. 0 e '' valem "não informado".
function ref(v, nome, opcional = false) {
  if (vazio(v) || v === 0 || v === '0') {
    if (opcional) return 0;
    throw new Erro(400, `${nome}: informe.`);
  }
  const n = inteiro(v);
  if (!n) throw new Erro(400, `${nome}: identificador inválido.`);
  return n;
}
// Texto digitado e o que se lê dele: os leitores do domínio (base.js). O texto sai sem caracteres de controle (quebra de linha
// e tabulação ficam) e sem as marcas de direção; passou do máximo é recusa, não corte calado. O mínimo conta o que se lê: texto
// só com caracteres invisíveis é texto vazio — obrigatório, é recusado; opcional, vale como "não escreveu" e volta ''. É o que
// impede mensagem em branco de sair para a parceira, para o cliente ou para o histórico.
const { texto, oQueSeLe } = B;
function data(v, nome, opcional = false) {
  if (vazio(v)) {
    if (opcional) return '';
    throw new Erro(400, `${nome}: informe a data.`);
  }
  if (typeof v !== 'string' || v.length !== 10 || B.dia(v) !== v || v < '2000-01-01' || v > '2099-12-31') throw new Erro(400, `${nome}: data inválida.`);
  return v;
}
function mes(v, nome, opcional = false) {
  if (vazio(v)) {
    if (opcional) return '';
    throw new Erro(400, `${nome}: informe o mês (AAAA-MM).`);
  }
  if (typeof v !== 'string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(v)) throw new Erro(400, `${nome}: use AAAA-MM.`);
  return v;
}
// Dinheiro: o leitor do domínio (base.js) — número, "1234.56" ou como se digita em reais ("3.000,00", "3000,5", "R$ 3.000");
// maior que zero, até o teto, em centavos. Devolve null quando opcional e não veio.
const valorDe = (v, nome, opcional = false) => B.reais(v, nome, opcional);
function umDe(v, lista, nome) {
  if (typeof v !== 'string' || !lista.includes(v)) throw new Erro(400, `${nome}: escolha uma das opções.`);
  return v;
}
// Filtro por lista fechada: um nome ou vários. null = sem filtro.
function varios(v, lista, nome) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string' && !Array.isArray(v)) throw new Erro(400, `${nome}: filtro inválido.`);
  return [...new Set([].concat(v).map((x) => umDe(x, lista, nome)))];
}
// Dia ('AAAA-MM-DD') ou dia e hora. Hora sem fuso é a de Brasília; o que se guarda do instante é o ISO em UTC.
function quandoDe(v, nome) {
  if (typeof v !== 'string' || !v.trim()) throw new Erro(400, `${nome}: informe a data.`);
  const s = v.trim();
  if (s.length === 10) return data(s, nome);
  const m = /^(\d{4}-\d{2}-\d{2})[T ]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/.exec(s);
  const t = m ? Date.parse(`${data(m[1], nome)}T${m[2]}:${m[3]}:${m[4] || '00'}${m[5] || '-03:00'}`) : NaN;
  if (Number.isNaN(t)) throw new Erro(400, `${nome}: data e hora inválidas.`);
  return new Date(t).toISOString();
}
// O dia de Brasília de um "quando" guardado (dia puro ou instante).
function diaDe(quando) {
  const s = String(quando || '');
  if (s.length === 10) return B.dia(s);
  const t = Date.parse(s);
  return Number.isNaN(t) ? '' : R.hojeBR(new Date(t));
}
function pdfDe(a, nome, opcional = false) {
  if (vazio(a)) {
    if (opcional) return null;
    throw new Erro(400, `${nome}: anexe o PDF.`);
  }
  if (!objeto(a)) throw new Erro(400, `${nome}: anexe o PDF.`);
  return B.pdf(a.nome, a.base64);
}
function pecaDe(a) {
  const pedir = 'Envie a peça em PDF ou Word (.docx).';
  if (!objeto(a) || typeof a.nome !== 'string') throw new Erro(400, pedir);
  const nome = a.nome.trim().toLowerCase();
  if (nome.endsWith('.pdf')) return B.pdf(a.nome, a.base64);
  if (nome.endsWith('.docx')) return B.word(a.nome, a.base64);
  throw new Erro(400, pedir);
}

// ---------- leitura no Bitrix24 ----------
const etapaDe = async (bx, funil, d) => (await bx.nomeEtapa(funil, d.STAGE_ID)).nome;
const casoDe = (d) => inteiro(d[dx('CASO')]);
async function casoOuNada(bx, id) {
  if (!id) return null;
  try { return await bx.negocio(id, F.casos); } catch (e) { if (e && e.status === 404) return null; throw e; }
}
async function etapasDoFiltro(bx, funil, etapas) {
  if (etapas === undefined || etapas === null) return null;
  const nomes = varios(etapas, (await bx.dic()).etapas[funil].map((e) => e.nome), 'Etapas');
  return Promise.all(nomes.map((nome) => bx.etapa(funil, nome)));
}
// Dono do caso: advogado pelo UF_CRM_DX_ADVOGADO, comercial pelo UF_CRM_DX_COMERCIAL. Os outros perfis não têm "seus" casos:
// se um dia o mapa de permissões lhes der só "os próprios", não veem nenhum (a mesma regra de D.casos).
const CAMPO_DO_DONO = { advogado: 'ADVOGADO', comercial: 'COMERCIAL' };
function ehDono(ctx, caso) {
  const eu = inteiro(ctx.u.id);
  if (!caso || !eu || !Object.hasOwn(CAMPO_DO_DONO, ctx.u.perfil)) return false;
  return inteiro(caso[dx(CAMPO_DO_DONO[ctx.u.perfil])]) === eu;
}
const resumoDoCaso = (c, caso) => { if (!caso) return null; const m = D().caso(c, caso); return { id: m.id, numero: m.numero, cliente: m.cliente }; };
// Caso já conferido pelo módulo: a opção { caso: d } de followups.criar e de D.ia. d é o negócio bruto que o módulo acabou de
// ler com await D.casoPorId — nunca dado vindo do navegador. A operação continua síncrona e confere d ela mesma: é um caso
// (Indicações ou Trabalhista) e quem pede é o dono dele no Bitrix24 (ehDono). Passou, devolve o id do caso, que a operação
// compara com o caso de que trata; não passou (caso de outro dono, de outro funil, sem id), devolve 0 e vale a regra de sempre.
// Opção com outro formato é engano de quem programa.
// O funil do caso conta como em D.casoPorId: quem tem o módulo de um funil e não o do outro (o comercial: leads sim, indicacoes
// não) não alcança o caso do outro funil, nem sendo o dono dele no Bitrix24.
const FUNIL_DA_CATEGORIA = new Map(F.casos.map((funil) => [Number(IDS.funis[funil]), funil]));
const MODULO_DO_FUNIL = { 'Indicações': 'indicacoes', Trabalhista: 'leads' };
function alcancaFunil(ctx, funil) {
  const deles = F.casos.filter((f) => ctx.nivel(MODULO_DO_FUNIL[f]));
  return !deles.length || deles.includes(funil);
}
function casoConferido(ctx, op, quem) {
  if (op === undefined || op === null) return 0;
  if (!objeto(op) || Object.keys(op).some((k) => k !== 'caso')) throw new Error(`${quem}: a opção é { caso: d }, com o negócio lido por D.casoPorId.`);
  const d = op.caso, funil = objeto(d) ? FUNIL_DA_CATEGORIA.get(Number(d.CATEGORY_ID)) : undefined;
  if (!funil || !alcancaFunil(ctx, funil) || !ehDono(ctx, d)) return 0;
  return inteiro(d.ID);
}
// Nas operações de D.ia, também { casos: [d, …] }: os negócios brutos que o módulo leu do Bitrix24 (a fila de #ia lê os casos
// da advogada numa chamada por funil, com o filtro do dono). Cada um passa pela mesma conferência de { caso: d }; o que não
// passa fica de fora. Devolve os ids dos que passaram (nenhum: vale a regra de sempre).
function casosConferidos(ctx, op, quem) {
  if (!objeto(op) || !Object.hasOwn(op, 'casos')) { const um = casoConferido(ctx, op, quem); return um ? [um] : []; }
  if (Object.keys(op).length !== 1 || !Array.isArray(op.casos)) throw new Error(`${quem}: a opção é { caso: d } ou { casos: [d, …] }, com os negócios lidos do Bitrix24.`);
  return [...new Set(op.casos.map((d) => casoConferido(ctx, { caso: d }, quem)).filter(Boolean))];
}

// ---------- conversa com a parceira (as marcas são as do Portal) ----------
// Mensagem sem nada para ler não sai. Cada operação já valida o que a pessoa escreveu (texto); esta é a última conferência,
// no único ponto por onde a marca "[Para a parceira]" é escrita neste arquivo.
async function paraParceira(ctx, negocioId, mensagem) {
  if (typeof mensagem !== 'string' || !oQueSeLe(mensagem)) throw new Erro(400, 'Escreva a mensagem.');
  return ctx.bx.comentar(negocioId, `${B.MARCA_DEXSATA} ${mensagem}`);
}
// A última mensagem da conversa, quando é esta mesma, da DEXSATA: a parceira já a tem (clique dobrado, ou nova tentativa
// depois de uma falha no meio). Só as mensagens com marca contam; anotação interna no meio não a torna nova.
async function jaEnviada(ctx, negocioId, mensagem) {
  const ultima = (await ctx.bx.comentarios(negocioId)).filter((c) => c.texto.startsWith(B.MARCA_DEXSATA) || c.texto.startsWith(B.MARCA_PARCEIRA)).pop();
  return ultima && ultima.texto.startsWith(B.MARCA_DEXSATA) && ultima.texto.slice(B.MARCA_DEXSATA.length).trim() === mensagem ? ultima : null;
}
// O comentário entra no Bitrix24 pelo webhook, e lá o autor é sempre o dono do webhook. Quem respondeu pelo CRM está na
// auditoria, onde a operação deixou o id do comentário.
function quemEscreveu(ctx, alvo) {
  const mapa = new Map();
  for (const a of ctx.db.all('SELECT quem_nome, detalhe FROM auditoria WHERE alvo = ? ORDER BY id', alvo)) {
    const d = B.ler(a.detalhe, null), n = objeto(d) ? inteiro(d.comentario) : 0;
    if (n) mapa.set(n, (objeto(d.vendoComo) && d.vendoComo.nome) || a.quem_nome);
  }
  return mapa;
}
// Lida como o Portal lê: só o que tem uma das duas marcas; o resto da linha do tempo é interno.
async function conversaDe(ctx, negocioId, alvo) {
  const bx = ctx.bx, autores = quemEscreveu(ctx, alvo), saida = [];
  for (const c of await bx.comentarios(negocioId)) {
    if (c.texto.startsWith(B.MARCA_PARCEIRA)) {
      const [cabecalho, ...resto] = c.texto.slice(B.MARCA_PARCEIRA.length).split('\n');
      saida.push({ de: 'parceira', quem: cabecalho.trim(), texto: resto.join('\n').trim(), quando: c.quando });
    } else if (c.texto.startsWith(B.MARCA_DEXSATA)) {
      saida.push({ de: 'dexsata', quem: autores.get(c.id) || (await bx.nomeUsuario(c.autorId)) || 'DEXSATA', texto: c.texto.slice(B.MARCA_DEXSATA.length).trim(), quando: c.quando });
    }
  }
  return saida;
}

// ---------- uma alteração de cada vez por registro ----------
// Como D.transicao faz com o caso (neste processo): de dois pedidos quase juntos para o mesmo registro — clique dobrado, duas
// pessoas na mesma fatura — o segundo espera o primeiro acabar, relê o registro e já o encontra mudado (409). Sem isto os dois
// passariam pela conferência do estado e a operação sairia em dobro no histórico, na auditoria e nos comprovantes.
// A trava é a única do domínio (D.umPorVez, crm/dominio/vez.js), a mesma de todos os módulos.
const { umPorVez } = require('./vez');

// ---------- depois de gravar: histórico do caso e auditoria ----------
const anotar = (oQue, e) => console.error(`${new Date().toISOString()} operações: ${oQue} — ${String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 200)}`);
// D.historico.registrar recusa título acima de 200 caracteres e texto acima de 4000; aqui o texto junta o título do registro
// (que vem do Bitrix24) com o que a pessoa escreveu e pode passar disso: o histórico leva o começo, em vez de ficar sem o fato.
function cortar(t, max) {
  const s = String(t ?? '');
  if (s.length <= max) return s;
  const fim = /[\uD800-\uDBFF]/.test(s[max - 2]) ? max - 2 : max - 1;   // não parte um caractere de dois códigos ao meio
  return `${s.slice(0, fim)}…`;
}
// O que vem depois da gravação não desfaz a operação: se o histórico falhar, a falta fica anotada na auditoria.
async function depois(ctx, acao, alvo, detalhe, evento) {
  const d = { ...detalhe };
  if (evento && evento.casoId) {
    try { await D().historico.registrar(ctx, { ...evento, titulo: cortar(evento.titulo, 200), texto: cortar(evento.texto, 4000) }); } catch (e) { d.semHistorico = true; anotar(`o histórico de ${acao} (${alvo}) não foi gravado`, e); }
  }
  ctx.auditar(acao, alvo, d);
}
// Operações que só mexem no banco do app: o evento entra em `eventos` na mesma transação (sem a cópia no Bitrix24).
function depoisNoBanco(ctx, acao, alvo, detalhe, evento) {
  if (evento && evento.casoId) {
    ctx.db.ins('eventos', { caso_id: evento.casoId, prazo_id: evento.prazoId || null, quando: ctx.agora(), quem_id: String(ctx.u.id), quem_nome: ctx.u.nome, tipo: evento.tipo, titulo: evento.titulo, texto: evento.texto || '' });
  }
  ctx.auditar(acao, alvo, detalhe);
}
// Mensagem que acompanha uma mudança já gravada: se o comentário falhar, a mudança vale. Devolve o que vai para a auditoria.
async function avisar(ctx, negocioId, mensagem) {
  try { return { comentario: await paraParceira(ctx, negocioId, mensagem) }; } catch (e) { anotar(`a mensagem para a parceira no negócio ${negocioId} não foi gravada`, e); return { semMensagem: true }; }
}
// Nota interna na linha do tempo do próprio negócio (fatura, despesa): nunca começa com marca, a parceira não vê.
async function notaInterna(ctx, negocioId, nota) {
  try { await ctx.bx.comentar(negocioId, nota); return {}; } catch (e) { anotar(`a nota interna do negócio ${negocioId} não foi gravada`, e); return { semNota: true }; }
}

// ================= Diligências da parceira (funil 23) =================
// Lê a diligência e o caso dela. Advogado só alcança a que é de um caso dele (pelo caso de hoje, não por quem a criou).
async function diligenciaDe(ctx, id) {
  const d = await ctx.bx.negocio(idDe(id), F.dilig);
  const casoId = casoDe(d), caso = await casoOuNada(ctx.bx, casoId);
  if (ctx.proprios('indicacoes') && !ehDono(ctx, caso)) throw new Erro(404, T.sumiu);
  return { d, caso, casoId: caso ? casoId : 0 };
}
const alvoDilig = (id) => `diligencia:${id}`;

const diligencias = {
  async criar(ctx, p) {
    ctx.exige('indicacoes', 'editar');
    p = corpo(p);
    const casoId = ref(p.casoId, 'Caso');
    const titulo = texto(p.titulo, 'Título', { min: 5, max: 160, linha: true });
    const pedido = texto(p.pedido, 'Pedido', { min: 10, max: 4000 });
    if (!vazio(p.itens) && !Array.isArray(p.itens)) throw new Erro(400, 'Itens: lista inválida.');
    const itens = (p.itens || []).map((i) => texto(i, 'Item', { min: 2, max: 200, linha: true }));
    if (itens.length > 20) throw new Erro(400, 'Itens: no máximo 20.');
    if (new Set(itens.map((i) => i.toLowerCase())).size !== itens.length) throw new Erro(400, 'Itens: há item repetido.');
    const vence = data(p.vence, 'Vencimento'), fatal = data(p.prazoFatal, 'Prazo fatal', true);
    if (vence < ctx.hoje()) throw new Erro(400, 'Vencimento: a data já passou.');
    if (fatal && fatal < vence) throw new Erro(400, 'Prazo fatal: não pode ser antes do vencimento.');

    const bx = ctx.bx, caso = await bx.negocio(casoId, F.casos);
    if (ctx.proprios('indicacoes') && !ehDono(ctx, caso)) throw new Erro(404, T.sumiu);
    // O Portal só mostra e deixa anexar em diligência de caso do funil Indicações que seja da própria parceira.
    const empresaId = inteiro(caso.COMPANY_ID);
    if (!empresaId || Number(caso.CATEGORY_ID) !== IDS.funis['Indicações']) throw new Erro(400, 'Este caso não tem empresa parceira: não há a quem pedir a diligência.');
    const advogadoId = inteiro(caso[dx('ADVOGADO')]);
    const id = await bx.criarNegocio(F.dilig, DILIG.novo, {
      TITLE: titulo, COMPANY_ID: empresaId, ...(advogadoId ? { ASSIGNED_BY_ID: advogadoId } : {}),
      ...(await bx.campos({ CASO: casoId, PEDIDO: pedido, ITENS: itens, VENCE: vence, PRZFATAL: fatal })),
    });
    await depois(ctx, 'diligencias.criar', alvoDilig(id), { casoId, vence, itens: itens.length },
      { casoId, tipo: 'parceira', titulo: 'Diligência pedida à parceira', texto: `${titulo} — vence em ${br(vence)}` });
    return id;
  },

  // Uma chamada para as diligências e uma para os casos delas, em lote: nunca uma por item.
  async listar(ctx, f) {
    ctx.exige('indicacoes', 'ver');
    f = corpo(f);
    const bx = ctx.bx, filtro = {}, proprios = ctx.proprios('indicacoes');
    const etapas = await etapasDoFiltro(bx, F.dilig, f.etapas);
    if (etapas) filtro.STAGE_ID = etapas;
    const casoId = ref(f.casoId, 'Caso', true);
    if (casoId) filtro[dx('CASO')] = casoId;
    const brutas = await bx.negocios(F.dilig, filtro);
    const ids = [...new Set(brutas.map(casoDe).filter(Boolean))];
    const casos = await bx.negocios('Indicações', { ID: ids, ...(proprios ? { [dx('ADVOGADO')]: String(ctx.u.id) } : {}) });
    const porId = new Map(casos.map((c) => [Number(c.ID), c]));
    const visiveis = proprios ? brutas.filter((d) => ehDono(ctx, porId.get(casoDe(d)))) : brutas;
    const c = await D().contexto(ctx, [...visiveis, ...casos]);
    return visiveis.map((d) => ({ ...D().diligencia(c, d), caso: resumoDoCaso(c, porId.get(casoDe(d))) }));
  },

  async obter(ctx, id) {
    ctx.exige('indicacoes', 'ver');
    const { d, caso } = await diligenciaDe(ctx, id);
    const [c, conversa] = await Promise.all([D().contexto(ctx, caso ? [d, caso] : [d]), conversaDe(ctx, d.ID, alvoDilig(Number(d.ID)))]);
    return { diligencia: { ...D().diligencia(c, d), caso: resumoDoCaso(c, caso) }, conversa };
  },

  async decidir(ctx, id, p) {
    ctx.exige('indicacoes', 'editar');
    p = corpo(p);
    const recusa = umDe(p.decisao, ['validar', 'recusar'], 'Decisão') === 'recusar';
    const orientacao = texto(p.orientacao, 'Orientação', { min: recusa ? 10 : 0, max: 2000 });
    return umPorVez(alvoDilig(idDe(id)), async () => {
      const bx = ctx.bx, { d, casoId } = await diligenciaDe(ctx, id);
      if ((await etapaDe(bx, F.dilig, d)) !== DILIG.validando) throw new Erro(409, 'Esta diligência não está aguardando a validação do advogado.');
      const baixa = (await bx.nomeLista('CONCLUSAO', d[dx('CONCLUSAO')])) === 'Pedido de baixa';
      const etapa = recusa ? DILIG.andamento : baixa ? DILIG.baixado : DILIG.cumprido;
      const campos = recusa ? { DECISAO: 'Recusado', ORIENT: orientacao, RECUSAS: (Number(d[dx('RECUSAS')]) || 0) + 1 } : { DECISAO: baixa ? 'Baixa aprovada' : 'Validado' };
      await bx.moverNegocio(d.ID, F.dilig, etapa, await bx.campos(campos), { negocio: d });
      const aviso = orientacao ? await avisar(ctx, d.ID, orientacao) : {};
      const titulo = recusa ? 'Diligência devolvida à parceira' : baixa ? 'Baixa da diligência aprovada, com termo de risco' : 'Diligência validada';
      await depois(ctx, 'diligencias.decidir', alvoDilig(Number(d.ID)), { decisao: recusa ? 'recusar' : 'validar', etapa, ...aviso },
        { casoId, tipo: 'parceira', titulo, texto: orientacao ? `${d.TITLE} — ${orientacao}` : String(d.TITLE || '') });
      return etapa;
    });
  },

  async prorrogar(ctx, id, p) {
    ctx.exige('indicacoes', 'editar');
    p = corpo(p);
    const vence = data(p.vence, 'Novo vencimento');
    const resposta = texto(p.resposta, 'Resposta', { max: 2000 });
    return umPorVez(alvoDilig(idDe(id)), async () => {
      const bx = ctx.bx, { d, casoId } = await diligenciaDe(ctx, id);
      if (![DILIG.novo, DILIG.andamento].includes(await etapaDe(bx, F.dilig, d))) throw new Erro(409, 'O vencimento só muda enquanto a diligência está com a parceira.');
      const atual = B.dia(d[dx('VENCE')] || ''), fatal = B.dia(d[dx('PRZFATAL')] || ''), pedido = String(d[dx('MAISPRAZO')] || '').trim();
      if (vence < ctx.hoje()) throw new Erro(400, 'Novo vencimento: a data já passou.');
      if (fatal && vence > fatal) throw new Erro(400, `Novo vencimento: não pode passar do prazo fatal (${br(fatal)}).`);
      // Mesma data só faz sentido como resposta a um pedido de mais prazo que não será atendido — e aí a explicação é obrigatória.
      const mantem = vence === atual;
      if (mantem && !pedido) throw new Erro(400, 'Novo vencimento: é a data que já está valendo.');
      if (mantem && oQueSeLe(resposta).length < 10) throw new Erro(400, 'Resposta: explique à parceira por que o prazo não muda (pelo menos 10 caracteres).');
      await bx.mudarNegocio(d.ID, await bx.campos({ VENCE: vence, MAISPRAZO: '' }));
      const mensagem = `${mantem ? `O vencimento continua em ${br(vence)}.` : `Novo vencimento: ${br(vence)}.`}${resposta ? ` ${resposta}` : ''}`;
      const aviso = await avisar(ctx, d.ID, mensagem);
      await depois(ctx, 'diligencias.prorrogar', alvoDilig(Number(d.ID)), { de: atual, para: vence, pedido, ...aviso },
        { casoId, tipo: 'parceira', titulo: mantem ? 'Pedido de mais prazo da parceira não atendido' : 'Vencimento da diligência alterado', texto: `${d.TITLE} — ${mensagem}` });
      return vence;
    });
  },

  async cancelar(ctx, id, p) {
    ctx.exige('indicacoes', 'editar');
    const motivo = texto(corpo(p).motivo, 'Motivo', { min: 10, max: 1000 });
    return umPorVez(alvoDilig(idDe(id)), async () => {
      const bx = ctx.bx, { d, casoId } = await diligenciaDe(ctx, id);
      if ((await bx.nomeEtapa(F.dilig, d.STAGE_ID)).tipo !== 'A') throw new Erro(409, 'Esta diligência já foi encerrada.');
      await bx.moverNegocio(d.ID, F.dilig, DILIG.cancelado, {}, { negocio: d });
      // O motivo é interno (histórico do caso e auditoria): o contrato não o manda à parceira, e ele pode falar dela.
      const aviso = await avisar(ctx, d.ID, 'Diligência cancelada pela DEXSATA.');
      await depois(ctx, 'diligencias.cancelar', alvoDilig(Number(d.ID)), { motivo, ...aviso },
        { casoId, tipo: 'parceira', titulo: 'Diligência cancelada', texto: `${d.TITLE} — ${motivo}` });
      return DILIG.cancelado;
    });
  },

  async comentar(ctx, id, mensagem) {
    ctx.exige('indicacoes', 'editar');
    const escrito = texto(mensagem, 'Mensagem', { min: 2, max: 2000 });
    return umPorVez(alvoDilig(idDe(id)), async () => {
      const { d, casoId } = await diligenciaDe(ctx, id);
      if (await jaEnviada(ctx, d.ID, escrito)) throw new Erro(409, 'Esta mensagem já foi enviada à parceira.');
      const comentario = await paraParceira(ctx, d.ID, escrito);
      await depois(ctx, 'diligencias.comentar', alvoDilig(Number(d.ID)), { comentario },
        { casoId, tipo: 'parceira', titulo: 'Mensagem para a parceira na diligência', texto: `${d.TITLE} — ${escrito}` });
    });
  },

  async arquivo(ctx, id, n) {
    ctx.exige('indicacoes', 'ver');
    const item = inteiro(n), { d, caso } = await diligenciaDe(ctx, id);
    const guardado = item ? (corpo(B.ler(d[dx('TENTATIVAS')], {})).itens || {})[item] : null;
    const arquivoId = objeto(guardado) ? inteiro(guardado.id) : 0, pasta = caso ? inteiro(caso[dx('PASTA')]) : 0;
    // O id do arquivo sai do registro, e quem escreve o registro é o Portal: só é entregue o que está debaixo da pasta do caso.
    if (!arquivoId || !pasta || !(await ctx.bx.dentroDe(arquivoId, pasta))) throw new Erro(404, T.sumiu);
    return ctx.bx.baixar(arquivoId);
  },
};

// ================= Chamados da parceira (funil 25) =================
function alcanceChamados(ctx) {
  const p = ctx.u.perfil;
  if (p === 'diretor' || p === 'coord_tecnico' || p === 'coord_adm') return 'todos';
  if (p === 'financeiro') return 'financeiro';
  if (p === 'advogado') return 'casos';
  throw new Erro(403, T.semAcesso);
}
// Lê o chamado e o caso a que ele se refere (quando há). Financeiro só alcança o de destino "Financeiro"; advogado, só o de
// caso dele (pelo caso de hoje). Caso que não está mais no Bitrix24 é chamado sem caso: não há histórico para onde ir.
async function chamadoDe(ctx, id, alcance) {
  const bx = ctx.bx, d = await bx.negocio(idDe(id), F.chamados);
  if (alcance === 'financeiro' && (await bx.nomeLista('DESTINO', d[dx('DESTINO')])) !== 'Financeiro') throw new Erro(404, T.sumiu);
  const casoId = casoDe(d), caso = await casoOuNada(bx, casoId);
  if (alcance === 'casos' && !ehDono(ctx, caso)) throw new Erro(404, T.sumiu);
  return { d, caso, casoId: caso ? casoId : 0, numero: d[dx('NUMERO')] || B.numeroCaso(F.chamados, Number(d.ID)) };
}
const alvoChamado = (id) => `chamado:${id}`;
async function encerrarChamado(ctx, id, etapa, motivo) {
  const alcance = alcanceChamados(ctx), bx = ctx.bx;
  return umPorVez(alvoChamado(idDe(id)), async () => {
    const { d, casoId, numero } = await chamadoDe(ctx, id, alcance);
    if ((await bx.nomeEtapa(F.chamados, d.STAGE_ID)).tipo !== 'A') throw new Erro(409, 'Este chamado já foi encerrado.');
    await bx.moverNegocio(d.ID, F.chamados, etapa, {}, { negocio: d });
    const aviso = motivo ? await avisar(ctx, d.ID, 'Chamado cancelado pela DEXSATA.') : {};   // o motivo, como na diligência, é interno
    await depois(ctx, motivo ? 'chamados.cancelar' : 'chamados.resolver', alvoChamado(Number(d.ID)), { etapa, ...(motivo ? { motivo } : {}), ...aviso },
      { casoId, tipo: 'parceira', titulo: `Chamado ${numero} ${motivo ? 'cancelado' : 'resolvido'}`, texto: motivo ? `${d.TITLE} — ${motivo}` : String(d.TITLE || '') });
    return etapa;
  });
}

const chamados = {
  // Uma chamada para os chamados e uma por funil de caso, em lote: nunca uma por item. O caso pode estar nos dois funis (como em
  // chamadoDe): primeiro Indicações, onde está a maioria, e no Trabalhista só os que faltaram (sem nenhum, a leitura nem sai).
  // Os casos vão juntos para o contexto, que é de onde saem o número do caso, o cliente e o advogado de cada chamado.
  async listar(ctx, f) {
    const alcance = alcanceChamados(ctx), bx = ctx.bx, filtro = {}, proprios = alcance === 'casos';
    f = corpo(f);
    const etapas = await etapasDoFiltro(bx, F.chamados, f.etapas);
    if (etapas) filtro.STAGE_ID = etapas;
    const casoId = ref(f.casoId, 'Caso', true), empresaId = ref(f.empresaId, 'Empresa', true);
    if (casoId) filtro[dx('CASO')] = casoId;
    if (empresaId) filtro.COMPANY_ID = empresaId;
    if (alcance === 'financeiro') filtro[dx('DESTINO')] = await bx.lista('DESTINO', 'Financeiro');
    const brutos = await bx.negocios(F.chamados, filtro);
    const ids = [...new Set(brutos.map(casoDe).filter(Boolean))], dono = proprios ? { [dx('ADVOGADO')]: String(ctx.u.id) } : {};
    const indicacoes = await bx.negocios('Indicações', { ID: ids, ...dono }), achados = new Set(indicacoes.map((c) => Number(c.ID)));
    const faltam = ids.filter((n) => !achados.has(n));
    const casos = faltam.length ? indicacoes.concat(await bx.negocios('Trabalhista', { ID: faltam, ...dono })) : indicacoes;
    const porId = new Map(casos.map((c) => [Number(c.ID), c]));
    const visiveis = proprios ? brutos.filter((d) => ehDono(ctx, porId.get(casoDe(d)))) : brutos;
    const c = await D().contexto(ctx, [...visiveis, ...casos]);
    return visiveis.map((d) => D().chamado(c, d));
  },

  async obter(ctx, id) {
    const { d, caso } = await chamadoDe(ctx, id, alcanceChamados(ctx));
    const [c, conversa] = await Promise.all([D().contexto(ctx, caso ? [d, caso] : [d]), conversaDe(ctx, d.ID, alvoChamado(Number(d.ID)))]);
    return { chamado: D().chamado(c, d), conversa };
  },

  // A resposta vai primeiro: é ela que a parceira espera. Se a mudança de etapa falhar depois, o chamado continua em aberto
  // (com a resposta à vista) em vez de aparecer como respondido sem resposta nenhuma — e a auditoria guarda quem escreveu o
  // que a parceira já está lendo, com a marca de que a etapa não mudou. O erro diz que a resposta já foi; a nova tentativa,
  // com o mesmo texto, não a repete: só muda a etapa. Com o chamado já em "Respondido", o mesmo texto de novo é clique dobrado.
  async responder(ctx, id, mensagem) {
    const alcance = alcanceChamados(ctx), bx = ctx.bx;
    const resposta = texto(mensagem, 'Resposta', { min: 2, max: 4000 });
    return umPorVez(alvoChamado(idDe(id)), async () => {
      const { d, casoId, numero } = await chamadoDe(ctx, id, alcance);
      const etapa = await bx.nomeEtapa(F.chamados, d.STAGE_ID);
      if (etapa.tipo !== 'A') throw new Erro(409, 'Este chamado já foi encerrado: não aceita resposta.');
      const enviada = await jaEnviada(ctx, d.ID, resposta);
      if (enviada && etapa.nome === 'Respondido') throw new Erro(409, 'Esta resposta já foi enviada à parceira.');
      const primeira = !d[dx('RESP1EM')], alvo = alvoChamado(Number(d.ID));
      const campos = await bx.campos({ ...(primeira ? { RESP1EM: ctx.agora() } : {}), ...(inteiro(ctx.u.id) ? { RESPPOR: String(ctx.u.id) } : {}) });
      // A resposta reaproveitada continua de quem a escreveu: o id do comentário só entra na auditoria de quem o gravou.
      const quem = enviada ? { jaEnviada: enviada.id } : { comentario: await paraParceira(ctx, d.ID, resposta) };
      try { await bx.moverNegocio(d.ID, F.chamados, 'Respondido', campos, { negocio: d }); } catch (e) {
        ctx.auditar('chamados.responder', alvo, { ...quem, primeira, semEtapa: true });
        if (!e || !Number.isInteger(e.status)) throw e;
        throw new Erro(e.status, 'A resposta já está com a parceira, mas o chamado não passou para "Respondido". Tente de novo: a mesma resposta não sai em dobro.');
      }
      await depois(ctx, 'chamados.responder', alvo, { ...quem, primeira },
        { casoId, tipo: 'parceira', titulo: `Resposta ao chamado ${numero}`, texto: `${d.TITLE} — ${resposta}` });
      return 'Respondido';
    });
  },

  resolver: (ctx, id) => encerrarChamado(ctx, id, 'Resolvido', ''),

  async cancelar(ctx, id, p) {
    alcanceChamados(ctx);
    return encerrarChamado(ctx, id, 'Cancelado', texto(corpo(p).motivo, 'Motivo', { min: 10, max: 1000 }));
  },
};

// ================= Consultas ao supervisor (só banco) =================
const SITUACOES_CONSULTA = ['aguardando', 'respondida', 'validada'];
const FILTROS_CONSULTA = ['status', 'prazoId', 'casoId', 'autorId'];
// Abre e conversa quem tem "prazos" em próprios ou total; supervisor é quem tem total (diretoria e coordenação técnica).
function nivelDasConsultas(ctx) {
  const n = ctx.nivel('prazos');
  if (n !== 'proprios' && n !== 'total') throw new Erro(403, T.semAcesso);
  return n;
}
function consultaDe(ctx, id, nivel) {
  const c = ctx.db.get('SELECT * FROM consultas WHERE id = ?', idDe(id));
  if (!c || (nivel === 'proprios' && c.autor_id !== String(ctx.u.id))) throw new Erro(404, T.sumiu);
  return c;
}
const alvoConsulta = (id) => `consulta:${id}`;

const consultas = {
  abrir(ctx, p) {
    const nivel = nivelDasConsultas(ctx), db = ctx.db;
    p = corpo(p);
    const assunto = texto(p.assunto, 'Assunto', { min: 5, max: 160, linha: true });
    const mensagem = texto(p.texto, 'Consulta', { min: 10, max: 4000 });
    const prazoId = ref(p.prazoId, 'Prazo', true);
    let casoId = ref(p.casoId, 'Caso', true);
    if (prazoId) {
      const prazo = D().prazos.obter(ctx, prazoId);           // 404 se não existe ou, para o advogado, se não é dele
      if (casoId && Number(prazo.caso_id) !== casoId) throw new Erro(400, 'Caso: o prazo é de outro caso.');
      casoId = Number(prazo.caso_id) || 0;
    } else if (casoId && nivel === 'proprios' && !db.get('SELECT 1 AS ok FROM prazos WHERE caso_id = ? AND advogado_id = ? LIMIT 1', casoId, String(ctx.u.id))) {
      throw new Erro(404, T.sumiu);                            // só banco: o caso é "dele" quando há prazo dele no caso
    }
    return db.tx(() => {
      const agora = ctx.agora(), autor = { autor_id: String(ctx.u.id), autor_nome: ctx.u.nome };
      const id = db.ins('consultas', { prazo_id: prazoId || null, caso_id: casoId || null, ...autor, assunto, status: 'aguardando', criado_em: agora });
      db.ins('consulta_msgs', { consulta_id: id, ...autor, texto: mensagem, quando: agora });
      depoisNoBanco(ctx, 'consultas.abrir', alvoConsulta(id), { prazoId, casoId },
        { casoId, prazoId, tipo: 'coordenador', titulo: 'Consulta ao supervisor', texto: assunto });
      return id;
    });
  },

  // listar(ctx, { status, prazoId, casoId, autorId }): os filtros vão no SQL. Com `proprios`, o autor é sempre quem pede,
  // qualquer que seja o filtro (autorId de outra pessoa → lista vazia). Filtro de nome desconhecido é engano de quem programa
  // (calado, devolveria as consultas sem o filtro pedido).
  listar(ctx, f) {
    const nivel = nivelDasConsultas(ctx);
    const filtros = f === undefined || f === null ? {} : f;
    if (!objeto(filtros)) throw new Erro(400, 'Filtro inválido.');
    const estranho = Object.keys(filtros).find((k) => !FILTROS_CONSULTA.includes(k));
    if (estranho) throw new Error(`consultas.listar: filtro desconhecido "${String(estranho).slice(0, 40)}" (use ${FILTROS_CONSULTA.join(', ')}).`);
    const situacoes = varios(filtros.status, SITUACOES_CONSULTA, 'Situação');
    const prazoId = ref(filtros.prazoId, 'Prazo', true), casoId = ref(filtros.casoId, 'Caso', true), autorId = ref(filtros.autorId, 'Autor', true);
    if (situacoes && !situacoes.length) return [];
    const onde = [], args = [];
    const se = (condicao, ...v) => { onde.push(condicao); args.push(...v); };
    if (situacoes) se(`c.status IN (${situacoes.map(() => '?').join(', ')})`, ...situacoes);
    if (prazoId) se('c.prazo_id = ?', prazoId);
    if (casoId) se('c.caso_id = ?', casoId);
    if (autorId) se('c.autor_id = ?', String(autorId));
    if (nivel === 'proprios') se('c.autor_id = ?', String(ctx.u.id));
    const filtro = onde.length ? ` WHERE ${onde.join(' AND ')}` : '';
    const linhas = ctx.db.all(`SELECT c.* FROM consultas c${filtro} ORDER BY c.id DESC LIMIT 1000`, ...args);
    const porConsulta = new Map(linhas.map((l) => [l.id, []]));
    const mensagens = ctx.db.all(`SELECT m.consulta_id, m.autor_id, m.autor_nome, m.texto, m.quando FROM consulta_msgs m JOIN consultas c ON c.id = m.consulta_id${filtro} ORDER BY m.id`, ...args);
    for (const { consulta_id: consultaId, ...m } of mensagens) if (porConsulta.has(consultaId)) porConsulta.get(consultaId).push(m);
    return linhas.map((l) => ({ ...l, mensagens: porConsulta.get(l.id) }));
  },

  // Quem abriu escreve de novo → volta a aguardar o supervisor; supervisor escreve → respondida.
  responder(ctx, id, mensagem) {
    const nivel = nivelDasConsultas(ctx), db = ctx.db;
    const escrito = texto(mensagem, 'Mensagem', { min: 2, max: 4000 });
    return db.tx(() => {
      const c = consultaDe(ctx, id, nivel), doAutor = c.autor_id === String(ctx.u.id);
      if (c.status === 'validada') throw new Erro(409, 'Esta consulta já foi validada e está fechada.');
      const status = doAutor ? 'aguardando' : 'respondida';
      db.ins('consulta_msgs', { consulta_id: c.id, autor_id: String(ctx.u.id), autor_nome: ctx.u.nome, texto: escrito, quando: ctx.agora() });
      db.upd('consultas', c.id, { status });
      depoisNoBanco(ctx, 'consultas.responder', alvoConsulta(c.id), { status },
        { casoId: c.caso_id, prazoId: c.prazo_id, tipo: 'coordenador', titulo: doAutor ? 'Consulta ao supervisor: nova mensagem' : 'Consulta respondida pelo supervisor', texto: c.assunto });
      return status;
    });
  },

  validar(ctx, id) {
    if (nivelDasConsultas(ctx) !== 'total') throw new Erro(403, T.semAcesso);
    const db = ctx.db;
    return db.tx(() => {
      const c = consultaDe(ctx, id, 'total');
      if (c.status === 'validada') throw new Erro(409, 'Esta consulta já foi validada.');
      db.upd('consultas', c.id, { status: 'validada', fechado_em: ctx.agora() });
      depoisNoBanco(ctx, 'consultas.validar', alvoConsulta(c.id), {},
        { casoId: c.caso_id, prazoId: c.prazo_id, tipo: 'coordenador', titulo: 'Consulta validada e devolvida pelo supervisor', texto: c.assunto });
      return 'validada';
    });
  },
};

// ================= Revisão da peça pelo supervisor (campos revisao_* do prazo) =================
const PECAS = 'Peças do escritório';
const alvoPrazo = (id) => `prazo:${id}`;
// Guarda o novo estado só se o prazo ainda está no estado de origem (e, quando pedido, com o mesmo advogado): quem leu antes
// pode ter perdido a vez.
function mudarRevisao(ctx, prazo, de, campos, mesmoAdvogado = false) {
  const nomes = Object.keys(campos);
  const r = ctx.db.run(`UPDATE prazos SET ${nomes.map((n) => `${n} = ?`).join(', ')} WHERE id = ? AND status = ?${mesmoAdvogado ? ' AND advogado_id IS ?' : ''}`,
    ...nomes.map((n) => campos[n]), prazo.id, de, ...(mesmoAdvogado ? [prazo.advogado_id] : []));
  return r.changes === 1;
}
// D.prazos.obter é síncrona: entre a leitura e a gravação não há espera, e o UPDATE condicional cobre o resto.
async function decidirRevisao(ctx, prazoId, p, revisao) {
  if (ctx.nivel('prazos') !== 'total') throw new Erro(403, T.semAcesso);
  const ajuste = revisao === 'ajuste';
  const nota = texto(corpo(p).nota, 'Nota', { min: ajuste ? 10 : 0, max: 2000 });
  const prazo = D().prazos.obter(ctx, idDe(prazoId));
  const recusa = () => new Erro(409, 'Este prazo não está com o supervisor.');
  if (prazo.status !== 'com_supervisor' || prazo.revisao !== 'enviada') throw recusa();
  if (!mudarRevisao(ctx, prazo, 'com_supervisor', { status: 'aberto', revisao, revisao_nota: nota, revisao_em: ctx.agora(), revisao_por: ctx.u.nome })) throw recusa();
  await depois(ctx, ajuste ? 'revisao.pedirAjuste' : 'revisao.validar', alvoPrazo(prazo.id), { revisao },
    { casoId: Number(prazo.caso_id) || 0, prazoId: prazo.id, tipo: 'coordenador', titulo: ajuste ? 'Supervisor pediu ajuste na peça' : 'Peça validada pelo supervisor', texto: nota });
  return revisao;
}
const prazoForaDeRevisao = (status) => new Erro(409, status === 'com_supervisor' ? 'A peça deste prazo já está com o supervisor.'
  : status === 'aberto' ? 'O prazo mudou enquanto você trabalhava nele. Abra de novo e repita.' : 'Este prazo não está mais aberto.');

const revisao = {
  async enviar(ctx, prazoId, p) {
    ctx.exige('prazos', 'editar');
    p = corpo(p);
    const peca = pecaDe(p.arquivo), nota = texto(p.nota, 'Nota', { max: 2000 }), numero = idDe(prazoId);
    return umPorVez(alvoPrazo(numero), async () => {
      const prazo = D().prazos.obter(ctx, numero);
      if (String(prazo.advogado_id) !== String(ctx.u.id)) throw new Erro(403, 'Só o advogado do prazo envia a peça para revisão.');
      if (prazo.status !== 'aberto') throw prazoForaDeRevisao(prazo.status);
      let caso;
      try { caso = await ctx.bx.negocio(prazo.caso_id, F.casos); } catch (e) {
        if (e && e.status === 404) throw new Erro(409, 'O caso deste prazo não está mais no Bitrix24: não há pasta para guardar a peça.');
        throw e;
      }
      // Direto no Drive, como D.prazos.cumprir faz com o protocolo: D.arquivos.enviar gravaria "Documento anexado" no histórico
      // e na auditoria — em dobro com o registro desta operação, e também quando o envio perde a vez e a peça vai para a lixeira.
      const guardado = await ctx.bx.enviar(await D().arquivos.pasta(ctx, caso, PECAS), peca.nome, peca.base64);
      const campos = { status: 'com_supervisor', revisao: 'enviada', revisao_arquivo: guardado.id, revisao_nome: guardado.nome, revisao_nota: nota, revisao_em: ctx.agora(), revisao_por: ctx.u.nome };
      // o envio do arquivo demora: o prazo pode ter sido cancelado, cumprido ou transferido nesse meio-tempo
      if (!mudarRevisao(ctx, prazo, 'aberto', campos, true)) {
        await ctx.bx.apagarArquivo(guardado.id).catch((e) => anotar(`a peça ${guardado.id} ficou sem prazo no Drive`, e));
        throw prazoForaDeRevisao((ctx.db.get('SELECT status FROM prazos WHERE id = ?', prazo.id) || {}).status);
      }
      await depois(ctx, 'revisao.enviar', alvoPrazo(prazo.id), { arquivo: guardado.id, nome: guardado.nome },
        { casoId: Number(prazo.caso_id) || 0, prazoId: prazo.id, tipo: 'coordenador', titulo: 'Peça enviada para revisão do supervisor', texto: nota ? `${guardado.nome} — ${nota}` : guardado.nome });
      return 'enviada';
    });
  },

  validar: (ctx, prazoId, p) => decidirRevisao(ctx, prazoId, p, 'validada'),
  pedirAjuste: (ctx, prazoId, p) => decidirRevisao(ctx, prazoId, p, 'ajuste'),

  async arquivo(ctx, prazoId) {
    ctx.exige('prazos', 'editar');
    const prazo = D().prazos.obter(ctx, idDe(prazoId));
    if (!inteiro(prazo.revisao_arquivo)) throw new Erro(404, T.sumiu);
    return D().arquivos.baixar(ctx, await ctx.bx.negocio(prazo.caso_id, F.casos), prazo.revisao_arquivo);
  },
};

// ================= Follow-ups do comercial (só banco) =================
const SITUACOES_FOLLOWUP = ['aberto', 'feito', 'cancelado'];
// "proprios" (advogado) é a agenda dele: só enxerga e só mexe nos follow-ups em que é o responsável.
function nivelDosLeads(ctx, acao) {
  ctx.exige('leads', acao);
  return ctx.nivel('leads');
}
function colaborador(ctx, id) {
  if (String(id) === String(ctx.u.id)) return { id: String(ctx.u.id), nome: ctx.u.nome };
  const c = ctx.db.get('SELECT bitrix_id, nome FROM colaboradores WHERE bitrix_id = ? AND ativo = 1', String(ref(id, 'Responsável')));
  if (!c) throw new Erro(400, 'Responsável: colaborador não encontrado.');
  return { id: c.bitrix_id, nome: c.nome };
}
// O nome do cliente não vem na chamada: sai das cópias que o banco já tem do caso.
function clienteDoCaso(db, casoId) {
  for (const tabela of ['prazos', 'followups', 'ia_conversas']) {
    const l = db.get(`SELECT cliente FROM ${tabela} WHERE caso_id = ? AND cliente IS NOT NULL AND cliente <> '' ORDER BY id DESC LIMIT 1`, casoId);
    if (l) return l.cliente;
  }
  return '';
}
// Caso que o banco já liga à pessoa: prazo dela, follow-up dela (que alguém com a agenda inteira agendou) ou conversa que ela assumiu.
const casoLigado = (db, casoId, eu) => !!db.get(`SELECT 1 AS ok FROM prazos WHERE caso_id = ? AND advogado_id = ?
  UNION ALL SELECT 1 FROM followups WHERE caso_id = ? AND responsavel_id = ? UNION ALL SELECT 1 FROM ia_conversas WHERE caso_id = ? AND assumida_por_id = ? LIMIT 1`,
casoId, eu, casoId, eu, casoId, eu);
function situacaoDoFollowup(l, hoje, agoraMs) {
  if (l.status === 'feito' || l.status === 'cancelado') return l.status;
  const dia = diaDe(l.quando);
  if (dia !== hoje) return dia && dia > hoje ? 'futuro' : 'atrasado';
  return String(l.quando).length > 10 && Date.parse(l.quando) < agoraMs ? 'atrasado' : 'hoje';
}
const ordemDoFollowup = (l) => { const s = String(l.quando || ''), t = Date.parse(s.length === 10 ? `${s}T00:00:00-03:00` : s); return Number.isNaN(t) ? 0 : t; };
const alvoFollowup = (id) => `followup:${id}`;
// Muda um follow-up em aberto. `mudanca(l)` devolve { campos, acao, detalhe, titulo }.
function mudarFollowup(ctx, id, mudanca) {
  const nivel = nivelDosLeads(ctx, 'editar'), db = ctx.db;
  return db.tx(() => {
    const l = db.get('SELECT * FROM followups WHERE id = ?', idDe(id));
    if (!l || (nivel === 'proprios' && l.responsavel_id !== String(ctx.u.id))) throw new Erro(404, T.sumiu);
    if (l.status !== 'aberto') throw new Erro(409, 'Este follow-up não está mais em aberto.');
    const m = mudanca(l);
    db.upd('followups', l.id, m.campos);
    depoisNoBanco(ctx, m.acao, alvoFollowup(l.id), m.detalhe, { casoId: l.caso_id, tipo: 'cliente', titulo: m.titulo, texto: m.texto });
    return m.devolve;
  });
}
const maisDetalhe = (atual, linha) => [String(atual || '').trim(), linha].filter(Boolean).join('\n').slice(0, 4000);

const followups = {
  // criar(ctx, dados, { caso: d }): com a opção, o caso que o módulo já conferiu no Bitrix24 (casoConferido) vale como caso de
  // quem pede, mesmo sem nada no banco que o ligue a ele.
  criar(ctx, p, op) {
    const nivel = nivelDosLeads(ctx, 'editar'), db = ctx.db, conferido = casoConferido(ctx, op, 'followups.criar');
    p = corpo(p);
    const quando = quandoDe(p.quando, 'Quando');
    if (diaDe(quando) < ctx.hoje()) throw new Erro(400, 'Quando: a data já passou.');
    const oque = texto(p.oque, 'O quê', { min: 3, max: 200, linha: true });
    const detalhe = texto(p.detalhe, 'Detalhe', { max: 2000 });
    const canal = texto(p.canal, 'Canal', { max: 60, linha: true });
    const nome = texto(p.cliente, 'Cliente', { max: 120, linha: true });
    const casoId = ref(p.casoId, 'Caso', true);
    const responsavel = colaborador(ctx, vazio(p.responsavelId) ? ctx.u.id : p.responsavelId);
    if (nivel === 'proprios' && responsavel.id !== String(ctx.u.id)) throw new Erro(403, 'Você só agenda follow-up para você.');
    return db.tx(() => {
      // O follow-up abre ao responsável a conversa da IA do caso (IA_DELE) e põe um evento no histórico dele. Sem ler o Bitrix24,
      // a operação não confere o dono do negócio: com `proprios`, só vale caso que o banco já liga a quem pede ou o caso que o
      // módulo conferiu ({ caso: d }, dele no Bitrix24).
      if (casoId && nivel === 'proprios' && conferido !== casoId && !casoLigado(db, casoId, String(ctx.u.id))) throw new Erro(404, 'Caso não encontrado entre os seus.');
      const id = db.ins('followups', {
        caso_id: casoId || null, cliente: nome || (casoId ? clienteDoCaso(db, casoId) : ''), quando, oque, detalhe, responsavel_id: responsavel.id, responsavel_nome: responsavel.nome,
        canal, auto: ctx.u.sistema ? 1 : 0, status: 'aberto', criado_em: ctx.agora(),
      });
      depoisNoBanco(ctx, 'followups.criar', alvoFollowup(id), { casoId, quando, responsavelId: responsavel.id },
        { casoId, tipo: 'cliente', titulo: 'Follow-up agendado', texto: `${oque} — ${br(diaDe(quando))}, com ${responsavel.nome}` });
      return id;
    });
  },

  listar(ctx, f) {
    const nivel = nivelDosLeads(ctx, 'ver'), onde = [], args = [];
    f = corpo(f);
    const situacoes = varios(f.status, SITUACOES_FOLLOWUP, 'Situação');
    if (situacoes) {
      if (!situacoes.length) return [];
      onde.push(`status IN (${situacoes.map(() => '?').join(', ')})`);
      args.push(...situacoes);
    }
    const pedido = ref(f.responsavelId, 'Responsável', true), eu = String(ctx.u.id);
    if (nivel === 'proprios' && pedido && String(pedido) !== eu) return [];
    if (nivel === 'proprios' || pedido) { onde.push('responsavel_id = ?'); args.push(nivel === 'proprios' ? eu : String(pedido)); }
    const de = data(f.de, 'De', true), ate = data(f.ate, 'Até', true);
    if (de && ate && de > ate) throw new Erro(400, 'Período: a data inicial é depois da final.');
    // "quando" guarda o dia ou o instante em UTC: o corte no banco tem um dia de folga e o corte exato é pelo dia de Brasília.
    if (de) { onde.push('substr(quando, 1, 10) >= ?'); args.push(R.somaDias(de, -1)); }
    if (ate) { onde.push('substr(quando, 1, 10) <= ?'); args.push(R.somaDias(ate, 1)); }
    const casoId = ref(f.casoId, 'Caso', true);
    if (casoId) { onde.push('caso_id = ?'); args.push(casoId); }
    const hoje = ctx.hoje(), agoraMs = Date.parse(ctx.agora());
    return ctx.db.all(`SELECT * FROM followups${onde.length ? ` WHERE ${onde.join(' AND ')}` : ''} ORDER BY quando, id LIMIT 5000`, ...args)
      .map((l) => ({ ...l, dia: diaDe(l.quando), situacao: situacaoDoFollowup(l, hoje, agoraMs) }))
      .filter((l) => (!de || l.dia >= de) && (!ate || l.dia <= ate))
      .sort((a, b) => ordemDoFollowup(a) - ordemDoFollowup(b) || a.id - b.id);
  },

  concluir(ctx, id, p) {
    nivelDosLeads(ctx, 'editar');                  // perfil antes da entrada (403, não 400); mudarFollowup confere o dono
    const nota = texto(corpo(p).nota, 'Nota', { max: 1000 });
    return mudarFollowup(ctx, id, (l) => ({
      campos: { status: 'feito', feito_em: ctx.agora(), feito_por: ctx.u.nome, ...(nota ? { detalhe: maisDetalhe(l.detalhe, `Conclusão: ${nota}`) } : {}) },
      acao: 'followups.concluir', detalhe: nota ? { nota } : {}, titulo: 'Follow-up concluído', texto: nota ? `${l.oque} — ${nota}` : l.oque, devolve: 'feito',
    }));
  },

  adiar(ctx, id, p) {
    nivelDosLeads(ctx, 'editar');
    p = corpo(p);
    const quando = quandoDe(p.quando, 'Quando'), motivo = texto(p.motivo, 'Motivo', { min: 5, max: 500 });
    if (diaDe(quando) < ctx.hoje()) throw new Erro(400, 'Quando: a data já passou.');
    return mudarFollowup(ctx, id, (l) => {
      if (l.quando === quando) throw new Erro(400, 'Quando: é a data que já está marcada.');
      return {
        campos: { quando, detalhe: maisDetalhe(l.detalhe, `Adiado de ${br(diaDe(l.quando))} para ${br(diaDe(quando))}: ${motivo}`) },
        acao: 'followups.adiar', detalhe: { de: l.quando, para: quando, motivo }, titulo: 'Follow-up adiado', texto: `${l.oque} — de ${br(diaDe(l.quando))} para ${br(diaDe(quando))}: ${motivo}`, devolve: quando,
      };
    });
  },

  cancelar(ctx, id, p) {
    nivelDosLeads(ctx, 'editar');
    const motivo = texto(corpo(p).motivo, 'Motivo', { min: 5, max: 500 });
    return mudarFollowup(ctx, id, (l) => ({
      campos: { status: 'cancelado', feito_em: ctx.agora(), feito_por: ctx.u.nome, detalhe: maisDetalhe(l.detalhe, `Cancelado: ${motivo}`) },
      acao: 'followups.cancelar', detalhe: { motivo }, titulo: 'Follow-up cancelado', texto: `${l.oque} — ${motivo}`, devolve: 'cancelado',
    }));
  },
};

// ================= Comprovantes do financeiro (Drive + tabela anexos) =================
const MODULO_DO_ANEXO = { comprovante_repasse: 'faturas', comprovante_despesa: 'dre' };
// DEXSATA/Financeiro/Comprovantes. Na leitura só procura (GET não cria pasta); na gravação, acha ou cria.
async function pastaDosComprovantes(bx, criar) {
  let pai = IDS.drive.DEXSATA;
  for (const nome of ['Financeiro', 'Comprovantes']) {
    if (criar) pai = await bx.subpasta(pai, nome);
    else {
      const achada = (await bx.filhos(pai)).find((f) => f.tipo === 'pasta' && f.nome === nome);
      if (!achada) return 0;
      pai = achada.id;
    }
  }
  return pai;
}
// O prefixo diz de que lançamento é o arquivo; a extensão fica mesmo quando o nome enviado é longo.
async function guardarComprovante(ctx, prefixo, dia, pdf) {
  const pasta = await ctx.bx.subpasta(await pastaDosComprovantes(ctx.bx, true), dia.slice(0, 7));
  return ctx.bx.enviar(pasta, `${prefixo} - ${pdf.nome.slice(0, -4).slice(0, 100 - prefixo.length).trim() || 'comprovante'}.pdf`, pdf.base64);
}
const descartar = (ctx, arquivo) => ctx.bx.apagarArquivo(arquivo.id).catch((e) => anotar(`o comprovante ${arquivo.id} ficou sem lançamento no Drive`, e));
const anexar = (ctx, tipo, negocioId, arquivo) => ctx.db.ins('anexos', { tipo, negocio_id: negocioId, arquivo_id: arquivo.id, nome: arquivo.nome, tamanho: arquivo.tamanho, criado_em: ctx.agora(), criado_por: ctx.u.nome });
// Pagamento ou repasse desfeito: o comprovante deixa de valer no CRM (o arquivo continua no Drive). Devolve os ids dos arquivos.
function soltarAnexos(ctx, tipo, negocioId) {
  const ids = ctx.db.all('SELECT arquivo_id FROM anexos WHERE tipo = ? AND negocio_id = ? ORDER BY id', tipo, negocioId).map((a) => a.arquivo_id);
  ctx.db.run('DELETE FROM anexos WHERE tipo = ? AND negocio_id = ?', tipo, negocioId);
  return ids;
}

// Outro módulo que mostra o comprovante, com a conferência dele no lugar da do módulo do comprovante.
const OUTRO_MODULO_DO_ANEXO = { acordos: ['comprovante_repasse'] };
function moduloDoAnexo(tipo, op) {
  if (op === undefined || op === null) return MODULO_DO_ANEXO[tipo];
  if (!objeto(op) || Object.keys(op).some((k) => k !== 'modulo')) throw new Error('anexos.baixar: a opção é { modulo }.');
  if (op.modulo === undefined || op.modulo === MODULO_DO_ANEXO[tipo]) return MODULO_DO_ANEXO[tipo];
  if (typeof op.modulo === 'string' && Object.hasOwn(OUTRO_MODULO_DO_ANEXO, op.modulo) && OUTRO_MODULO_DO_ANEXO[op.modulo].includes(tipo)) return op.modulo;
  throw new Error(`anexos.baixar: o módulo "${String(op.modulo).slice(0, 40)}" não mostra ${tipo}.`);
}
// O comprovante de repasse visto pelos acordos: a fatura é parcela de acordo, e o caso dela é um que o módulo de acordos mostra a
// quem pede (com `proprios`, só o dono). Fora disso, "não encontrado" — sem dizer se a fatura existe.
async function parcelaDeAcordo(ctx, id) {
  let d;
  try { d = await ctx.bx.negocio(id, F.faturas); } catch (e) { if (e && e.status === 404) throw new Erro(404, T.sumiu); throw e; }
  if ((await tipoDaFatura(ctx.bx, d)) !== ACORDO || !casoDe(d)) throw new Erro(404, T.sumiu);
  try { await D().casoPorId(ctx, casoDe(d), { modulo: 'acordos' }); } catch (e) { if (e && e.status === 404) throw new Erro(404, T.sumiu); throw e; }
}

const anexos = {
  // baixar(ctx, tipo, negocioId, { modulo }): quem baixa precisa de "ver" no módulo do comprovante (faturas ou dre). Com
  // { modulo: 'acordos' } e comprovante_repasse, a conferência é a dos acordos (acordos:ver e parcelaDeAcordo).
  async baixar(ctx, tipo, negocioId, op) {
    const modulo = moduloDoAnexo(umDe(tipo, Object.keys(MODULO_DO_ANEXO), 'Tipo'), op);
    ctx.exige(modulo, 'ver');
    const id = idDe(negocioId);
    if (modulo !== MODULO_DO_ANEXO[tipo]) await parcelaDeAcordo(ctx, id);
    const a = ctx.db.get('SELECT arquivo_id FROM anexos WHERE tipo = ? AND negocio_id = ? ORDER BY id DESC LIMIT 1', tipo, id);
    const arquivoId = a ? inteiro(a.arquivo_id) : 0, pasta = arquivoId ? await pastaDosComprovantes(ctx.bx, false) : 0;
    if (!pasta || !(await ctx.bx.dentroDe(arquivoId, pasta))) throw new Erro(404, T.sumiu);
    return ctx.bx.baixar(arquivoId);
  },
};

// ================= Etapa pela data (faturas e despesas) =================
const etapaDaFatura = (vence, hoje, aviso) => (vence < hoje ? FAT.vencida : diasEntre(hoje, vence) <= aviso ? FAT.emBreve : FAT.aVencer);
function avisoDias(ctx) {
  const n = Number(D().param(ctx, 'fatura_aviso_dias'));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}
// Uma listagem só; grava apenas onde a etapa que a data pede é outra. Rodar de novo não muda nada.
// A listagem envelhece enquanto a rotina anda. Por isso cada registro que vai mudar é relido na vez dele, na mesma fila das
// operações: a fatura que alguém recebeu nesse meio-tempo não volta para "Vencida".
async function sincronizar(ctx, funil, abertas, alvoDe, chaveDe, acao) {
  const bx = ctx.bx, ids = await Promise.all(abertas.map((nome) => bx.etapa(funil, nome)));
  const nomeDe = new Map(ids.map((id, i) => [id, abertas[i]])), idDaEtapa = new Map(ids.map((id, i) => [abertas[i], id]));
  const destino = (d) => { const atual = nomeDe.get(d.STAGE_ID), alvo = atual ? alvoDe(d, atual) : ''; return alvo && alvo !== atual ? alvo : ''; };
  let mudaram = 0;
  try {
    for (const listado of await bx.negocios(funil, { STAGE_ID: ids }, { ordem: { ID: 'ASC' } })) {
      if (!destino(listado)) continue;
      mudaram += await umPorVez(chaveDe(Number(listado.ID)), async () => {
        try {
          const alvo = destino(await bx.negocio(listado.ID, funil));
          if (!alvo) return 0;
          await bx.mudarNegocio(listado.ID, { STAGE_ID: idDaEtapa.get(alvo) });
          return 1;
        } catch (e) {
          if (e && e.status === 404) return 0;               // apagado no meio do caminho
          throw e;
        }
      });
    }
  } finally {
    if (mudaram) ctx.auditar(acao, null, { mudaram });
  }
  return mudaram;
}

// ================= Faturas (funil 29) =================
const alvoFatura = (id) => `fatura:${id}`;
const tipoDaFatura = (bx, d) => bx.nomeLista('FATTIPO', d[dx('FATTIPO')]);
const eventoDaFatura = (d, titulo, textoDoEvento) => ({ casoId: casoDe(d), tipo: inteiro(d.COMPANY_ID) ? 'parceira' : 'cliente', titulo, texto: textoDoEvento });
function parcelaDe(v, obrigatoria) {
  if (vazio(v)) {
    if (!obrigatoria) return '';
    throw new Erro(400, 'Parcela: informe qual é (por exemplo, 2/6).');
  }
  const m = typeof v === 'string' ? /^(\d{1,3})\/(\d{1,3})$/.exec(v.trim()) : null;
  if (!m || Number(m[1]) < 1 || Number(m[1]) > Number(m[2])) throw new Erro(400, 'Parcela: use o formato 2/6.');
  return `${Number(m[1])}/${Number(m[2])}`;
}
// Honorários dentro da parcela de acordo: o que veio; senão o percentual do acordo do caso; senão o do escritório.
function honorariosDe(ctx, informado, valor, caso) {
  if (!vazio(informado)) {
    const n = informado === 0 || informado === '0' ? 0 : valorDe(informado, 'Honorários');
    if (n > valor) throw new Erro(400, 'Honorários: não podem passar do valor da parcela.');
    return n;
  }
  const pct = Number(caso[dx('ACPERC')]) || Number(D().param(ctx, 'honorarios_pct'));
  if (!(pct > 0 && pct <= 100)) throw new Erro(400, 'Honorários: informe o valor (o percentual do acordo não está definido).');
  return centavos(valor * pct / 100);
}

// ---------- valor recebido ou repassado menor que o devido ----------
// Nunca fecha a conta calado: sem a escolha de quem registra, 409 "Falta R$ …" (a tela mostra a frase e pergunta). Na fatura, a
// escolha é `restante`: 'nova' (o que falta vira outra fatura, com venceRestante) ou 'desconto' (com motivo). Na parcela de acordo
// e no repasse ao cliente não há rateio automático: só `confirmaMenor: true` com motivo.
const RESTANTE = ['nova', 'desconto'];
const MOTIVO_MENOR = { min: 10, max: 500 };
function escolhaDoRestante(ctx, p, acordo) {
  if (acordo) return p.confirmaMenor === true ? { tipo: 'acordo', motivo: texto(p.motivo, 'Motivo', MOTIVO_MENOR) } : null;
  if (vazio(p.restante)) return null;
  const tipo = umDe(p.restante, RESTANTE, 'O que falta');
  if (tipo === 'desconto') return { tipo, motivo: texto(p.motivo, 'Motivo do desconto', MOTIVO_MENOR) };
  const vence = data(p.venceRestante, 'Vencimento do restante');
  if (vence < ctx.hoje()) throw new Erro(400, 'Vencimento do restante: a data já passou.');
  return { tipo, vence };
}
// A fatura do que faltou: mesma parceira, caso, tipo e competência, direto no funil (o registro de origem já passou pelas
// conferências de faturas.criar quando nasceu).
async function criarRestante(ctx, d, valor, vence) {
  const bx = ctx.bx, etapa = etapaDaFatura(vence, ctx.hoje(), avisoDias(ctx)), empresaId = inteiro(d.COMPANY_ID), casoId = casoDe(d), tipo = await tipoDaFatura(bx, d);
  const id = await bx.criarNegocio(F.faturas, etapa, {
    TITLE: cortar(`Restante · ${d.TITLE || 'fatura'}`, 200), OPPORTUNITY: valor, CURRENCY_ID: 'BRL', ...(empresaId ? { COMPANY_ID: empresaId } : {}),
    ...(await bx.campos({ FATTIPO: tipo, COMPET: String(d[dx('COMPET')] || '') || vence.slice(0, 7), VENCE: vence, CASO: casoId || '' })),
  });
  ctx.auditar('faturas.criar', alvoFatura(id), { tipo, valor, vence, empresaId, casoId, etapa, restanteDe: inteiro(d.ID) });
  return id;
}
// O último recebimento desta fatura feito pelo CRM (a auditoria é só inclusão): com restante em nova fatura, traz valorOriginal e
// novaFatura. Depois de desfeito, não vale mais.
function ultimoRecebimento(ctx, numero) {
  const l = ctx.db.get("SELECT acao, detalhe FROM auditoria WHERE alvo = ? AND acao IN ('faturas.receber', 'faturas.desfazerRecebimento') ORDER BY id DESC LIMIT 1", alvoFatura(numero));
  const x = l && l.acao === 'faturas.receber' ? B.ler(l.detalhe, null) : null;
  return objeto(x) ? x : {};
}
// Fatura e despesa sem caso guardam o motivo na própria linha do tempo; com caso, no histórico dele.
const notaSemCaso = async (ctx, d, nota) => (casoDe(d) ? {} : notaInterna(ctx, d.ID, nota));

const faturas = {
  async criar(ctx, p) {
    ctx.exige('faturas', 'total');
    p = corpo(p);
    const tipo = umDe(vazio(p.tipo) ? '' : p.tipo, ['', ...CAMPOS.negocio.FATTIPO.lista], 'Tipo'), acordo = tipo === ACORDO;
    const titulo = texto(p.titulo, 'Título', { min: 3, max: 200, linha: true });
    const valor = valorDe(p.valor, 'Valor'), vence = data(p.vence, 'Vencimento');
    const competencia = mes(p.competencia, 'Competência', tipo !== 'Pacote mensal'), parcela = parcelaDe(p.parcela, acordo);
    const casoId = ref(p.casoId, 'Caso', true), pedida = acordo ? 0 : ref(p.empresaId, 'Empresa', true);
    if (acordo && !casoId) throw new Erro(400, 'Caso: a parcela de acordo é de um caso.');
    if (tipo === 'Pacote mensal' && !pedida) throw new Erro(400, 'Empresa: o pacote mensal é de uma parceira.');
    if (tipo === 'Pacote mensal' && casoId) throw new Erro(400, 'Caso: o pacote mensal é da parceira, não de um caso.');
    if (tipo === 'Orçamento' && !casoId && !pedida) throw new Erro(400, 'Orçamento: informe o caso ou a parceira.');
    if (!acordo && !vazio(p.honorarios) && p.honorarios !== 0 && p.honorarios !== '0') throw new Erro(400, 'Honorários: só na parcela de acordo.');

    const bx = ctx.bx, caso = casoId ? await bx.negocio(casoId, F.casos) : null;
    // Parcela de acordo é do cliente: fica ligada ao caso e nunca à parceira (a parceira não vê parcela no Portal).
    const doCaso = caso && !acordo ? inteiro(caso.COMPANY_ID) : 0;
    if (pedida && doCaso && pedida !== doCaso) throw new Erro(400, 'Empresa: o caso é de outra parceira.');
    // A parceira lê no Portal toda fatura com o COMPANY_ID dela: a de caso sem parceira (cliente direto) iria parar com ela.
    if (pedida && caso && !doCaso) throw new Erro(400, 'Empresa: o caso não é de parceira.');
    if (pedida && !doCaso && !(await bx.empresa(pedida))) throw new Erro(400, 'Empresa: parceira não encontrada.');
    const empresaId = pedida || doCaso, honorarios = acordo ? honorariosDe(ctx, p.honorarios, valor, caso) : '';
    const etapa = etapaDaFatura(vence, ctx.hoje(), avisoDias(ctx));
    const id = await bx.criarNegocio(F.faturas, etapa, {
      TITLE: titulo, OPPORTUNITY: valor, CURRENCY_ID: 'BRL', ...(empresaId ? { COMPANY_ID: empresaId } : {}),
      ...(await bx.campos({ FATTIPO: tipo, COMPET: competencia, VENCE: vence, PARCELA: parcela, HONOR: honorarios, CASO: casoId || '' })),
    });
    await depois(ctx, 'faturas.criar', alvoFatura(id), { tipo, valor, vence, empresaId, casoId, etapa },
      { casoId, tipo: empresaId ? 'parceira' : 'cliente', titulo: acordo ? `Parcela de acordo ${parcela} lançada` : 'Fatura lançada', texto: `${titulo} — ${reais(valor)}, vence em ${br(vence)}` });
    return id;
  },

  async receber(ctx, id, p) {
    ctx.exige('faturas', 'total');
    p = corpo(p);
    const hoje = ctx.hoje(), pagoEm = vazio(p.pagoEm) ? hoje : data(p.pagoEm, 'Pago em');
    if (pagoEm > hoje) throw new Erro(400, 'Pago em: a data ainda não chegou.');
    const informado = valorDe(p.valorPago, 'Valor pago', true), numero = idDe(id);
    return umPorVez(alvoFatura(numero), async () => {
      const bx = ctx.bx, d = await bx.negocio(numero, F.faturas);
      if (!FAT_ABERTAS.includes(await etapaDe(bx, F.faturas, d))) throw new Erro(409, 'Esta fatura não está em aberto.');
      const valor = Number(d.OPPORTUNITY) || 0, pago = informado ?? centavos(valor);
      if (!(pago > 0)) throw new Erro(400, 'Valor pago: informe o valor.');
      // Parcela de acordo: o que passa dos honorários é do cliente e fica aguardando o repasse.
      const acordo = (await tipoDaFatura(bx, d)) === ACORDO, repasse = acordo ? centavos(pago - B.dinheiro(d[dx('HONOR')])) : 0;
      const etapa = repasse > 0 ? FAT.repasse : FAT.paga;
      const falta = Math.max(0, centavos(valor - pago)), escolha = falta > 0 ? escolhaDoRestante(ctx, p, acordo) : null;
      if (falta > 0 && !escolha) {
        throw new Erro(409, acordo
          ? `Falta ${reais(falta)} para o valor da parcela (${reais(centavos(valor))}). Os honorários da parcela não mudam: ${repasse > 0 ? `o repasse ao cliente fica em ${reais(repasse)}` : 'não sobra valor para o repasse ao cliente'}. Confirme e escreva o motivo.`
          : `Falta ${reais(falta)} para o valor da fatura (${reais(centavos(valor))}). Escolha: lançar o restante como nova fatura ou dar como desconto.`);
      }
      // O restante em nova fatura divide o valor: a original fica com o que foi pago e a nova com o que falta — o faturado do
      // escritório não muda. A nova nasce antes; se a original não puder ser gravada, a nova é cancelada.
      const nova = escolha && escolha.tipo === 'nova' ? await criarRestante(ctx, d, falta, escolha.vence) : 0;
      try {
        await bx.moverNegocio(d.ID, F.faturas, etapa, {
          ...(nova ? { OPPORTUNITY: pago } : {}),
          ...(await bx.campos({ PAGOEM: pagoEm, VLPAGO: pago, MULTA: pago > valor ? centavos(pago - valor) : '', ...(acordo ? { RECEBEM: pagoEm } : {}) })),
        }, { negocio: d });
      } catch (e) {
        if (!nova) throw e;
        try {
          await bx.moverNegocio(nova, F.faturas, FAT.cancelada, {});
          ctx.auditar('faturas.cancelar', alvoFatura(nova), { motivo: 'O recebimento da fatura de origem não foi gravado.', restanteDe: numero });
        } catch (e2) {
          anotar(`a fatura do restante ${nova} ficou em aberto sem o recebimento da fatura ${numero}`, e2);
          throw new Erro(502, `O recebimento não foi gravado no Bitrix24, e a nova fatura do restante (nº ${nova}) ficou em aberto: cancele a nº ${nova} antes de registrar de novo.`);
        }
        throw e;
      }
      const sobra = !escolha ? '' : nova ? `; o restante de ${reais(falta)} virou a fatura nº ${nova}, que vence em ${br(escolha.vence)}`
        : acordo ? `; ${reais(falta)} a menos que o valor da parcela. Motivo: ${escolha.motivo}` : `; desconto de ${reais(falta)}. Motivo: ${escolha.motivo}`;
      const oQueHouve = `${reais(pago)} em ${br(pagoEm)}${repasse > 0 ? `; repasse ao cliente de ${reais(repasse)}` : ''}${sobra}`;
      const nota = escolha ? await notaSemCaso(ctx, d, `Recebimento registrado por ${ctx.u.nome}: ${oQueHouve}`) : {};
      await depois(ctx, 'faturas.receber', alvoFatura(numero), {
        pagoEm, valorPago: pago, etapa, ...(repasse > 0 ? { repasse } : {}),
        ...(nova ? { valorOriginal: centavos(valor), restante: falta, novaFatura: nova } : escolha ? { [acordo ? 'aMenor' : 'desconto']: falta, motivo: escolha.motivo } : {}), ...nota,
      }, eventoDaFatura(d, acordo ? 'Parcela de acordo recebida' : 'Fatura recebida', `${d.TITLE} — ${oQueHouve}`));
      return etapa;
    });
  },

  async repassar(ctx, id, p) {
    ctx.exige('faturas', 'total');
    p = corpo(p);
    const hoje = ctx.hoje(), repasseEm = vazio(p.repasseEm) ? hoje : data(p.repasseEm, 'Repasse em');
    if (repasseEm > hoje) throw new Erro(400, 'Repasse em: a data ainda não chegou.');
    const informado = valorDe(p.valor, 'Valor do repasse', true), pdf = pdfDe(p.comprovante, 'Comprovante');
    const bx = ctx.bx, numero = idDe(id);
    const ler = async () => {
      const d = await bx.negocio(numero, F.faturas);
      if ((await etapaDe(bx, F.faturas, d)) !== FAT.repasse) throw new Erro(409, 'Esta fatura não está aguardando repasse.');
      return d;
    };
    return umPorVez(alvoFatura(numero), async () => {
      const d = await ler();
      const recebido = B.dinheiro(d[dx('VLPAGO')]), valor = informado ?? centavos(recebido - B.dinheiro(d[dx('HONOR')]));
      if (!(valor > 0)) throw new Erro(400, 'Valor do repasse: informe o valor.');
      if (valor > recebido) throw new Erro(400, `Valor do repasse: não pode passar do valor recebido (${reais(recebido)}).`);
      const recebidoEm = B.dia(d[dx('RECEBEM')] || '') || B.dia(d[dx('PAGOEM')] || '');
      if (recebidoEm && repasseEm < recebidoEm) throw new Erro(400, `Repasse em: não pode ser antes do recebimento (${br(recebidoEm)}).`);
      const devido = Math.max(0, centavos(recebido - B.dinheiro(d[dx('HONOR')]))), falta = Math.max(0, centavos(devido - valor)), menor = falta > 0 ? escolhaDoRestante(ctx, p, true) : null;
      if (falta > 0 && !menor) throw new Erro(409, `Falta ${reais(falta)} para o valor devido ao cliente (${reais(devido)}). Confirme e escreva o motivo.`);
      const arquivo = await guardarComprovante(ctx, `Repasse - fatura ${numero}`, repasseEm, pdf);
      try {
        const agora = await ler();                           // o envio do arquivo demora: a fatura pode ter mudado no Bitrix24 nesse meio-tempo
        await bx.moverNegocio(numero, F.faturas, FAT.paga, await bx.campos({ REPEM: repasseEm, REPVALOR: valor }), { negocio: agora });
      } catch (e) {
        await descartar(ctx, arquivo);
        throw e;
      }
      anexar(ctx, 'comprovante_repasse', numero, arquivo);
      await depois(ctx, 'faturas.repassar', alvoFatura(numero), { repasseEm, valor, arquivo: arquivo.id, ...(menor ? { aMenor: falta, motivo: menor.motivo } : {}) },
        eventoDaFatura(d, 'Repasse ao cliente feito', `${d.TITLE} — ${reais(valor)} em ${br(repasseEm)}, com comprovante${menor ? `; ${reais(falta)} a menos que o devido. Motivo: ${menor.motivo}` : ''}`));
      return FAT.paga;
    });
  },

  // Desfaz um recebimento registrado por engano: a fatura volta a ficar em aberto, na etapa que a data pede. Se o recebimento
  // dividiu a fatura, a original volta ao valor inteiro e a nova é cancelada — a não ser que já tenha sido recebida (409).
  // Parcela com repasse já feito: primeiro se desfaz o repasse. Devolve { etapa, novaCancelada, avisos }.
  async desfazerRecebimento(ctx, id, p) {
    ctx.exige('faturas', 'total');
    const motivo = texto(corpo(p).motivo, 'Motivo', { min: 10, max: 1000 }), numero = idDe(id), bx = ctx.bx;
    return umPorVez(alvoFatura(numero), async () => {
      const d = await bx.negocio(numero, F.faturas), atual = await etapaDe(bx, F.faturas, d);
      if (atual !== FAT.paga && atual !== FAT.repasse) throw new Erro(409, 'Esta fatura não está recebida.');
      const acordo = (await tipoDaFatura(bx, d)) === ACORDO;
      if (B.dia(d[dx('REPEM')] || '')) throw new Erro(409, 'O repasse ao cliente desta parcela já foi registrado: desfaça o repasse antes.');
      const antes = ultimoRecebimento(ctx, numero), nova = inteiro(antes.novaFatura), original = Number(antes.valorOriginal) || 0;
      const vence = B.dia(d[dx('VENCE')] || ''), etapa = vence ? etapaDaFatura(vence, ctx.hoje(), avisoDias(ctx)) : FAT.aVencer;
      const voltar = async (dn) => {
        await bx.moverNegocio(numero, F.faturas, etapa, { ...(nova && original > 0 ? { OPPORTUNITY: original } : {}), ...(await bx.campos({ PAGOEM: '', VLPAGO: '', MULTA: '', ...(acordo ? { RECEBEM: '' } : {}) })) }, { negocio: d });
        const avisos = [];
        let novaCancelada = 0;
        if (dn) {
          try {
            await bx.moverNegocio(nova, F.faturas, FAT.cancelada, {}, { negocio: dn });
            novaCancelada = nova;
            ctx.auditar('faturas.cancelar', alvoFatura(nova), { motivo, restanteDe: numero });
          } catch (e) {
            anotar(`a fatura do restante ${nova} não foi cancelada ao desfazer o recebimento da ${numero}`, e);
            avisos.push(`O recebimento foi desfeito, mas a fatura do restante (nº ${nova}) não pôde ser cancelada: cancele-a em Faturas e cobrança, para não cobrar em dobro.`);
          }
        }
        const pago = B.dinheiro(d[dx('VLPAGO')]), pagoEm = B.dia(d[dx('PAGOEM')] || '') || B.dia(d[dx('RECEBEM')] || '');
        const oQueHouve = `${reais(pago)}${pagoEm ? ` de ${br(pagoEm)}` : ''}${novaCancelada ? `; a fatura do restante (nº ${nova}) foi cancelada` : ''}. Motivo: ${motivo}`;
        const nota = await notaSemCaso(ctx, d, `Recebimento desfeito por ${ctx.u.nome}: ${oQueHouve}`);
        await depois(ctx, 'faturas.desfazerRecebimento', alvoFatura(numero), { motivo, valorPago: pago, pagoEm, etapa, ...(novaCancelada ? { novaCancelada } : {}), ...(avisos.length ? { novaNaoCancelada: nova } : {}), ...nota },
          eventoDaFatura(d, acordo ? 'Recebimento da parcela desfeito' : 'Recebimento da fatura desfeito', `${d.TITLE} — ${oQueHouve}`));
        return { etapa, novaCancelada, avisos };
      };
      if (!nova) return voltar(null);
      // A trava da nova entra depois da original, sempre nesta ordem (a nova tem o número maior): ninguém a recebe no meio.
      return umPorVez(alvoFatura(nova), async () => {
        let dn = null;
        try { dn = await bx.negocio(nova, F.faturas); } catch (e) { if (!e || e.status !== 404) throw e; }
        const en = dn ? await etapaDe(bx, F.faturas, dn) : FAT.cancelada;
        if (en !== FAT.cancelada && !FAT_ABERTAS.includes(en)) throw new Erro(409, `O restante desta fatura (nº ${nova}) já foi recebido: desfaça o recebimento da nº ${nova} antes.`);
        return voltar(en === FAT.cancelada ? null : dn);
      });
    });
  },

  // Desfaz o repasse registrado por engano: a parcela volta a aguardar o repasse. O comprovante sai do CRM, mas o arquivo continua
  // no Drive (o número dele está na auditoria).
  async desfazerRepasse(ctx, id, p) {
    ctx.exige('faturas', 'total');
    const motivo = texto(corpo(p).motivo, 'Motivo', { min: 10, max: 1000 }), numero = idDe(id), bx = ctx.bx;
    return umPorVez(alvoFatura(numero), async () => {
      const d = await bx.negocio(numero, F.faturas), repasseEm = B.dia(d[dx('REPEM')] || '');
      if ((await etapaDe(bx, F.faturas, d)) !== FAT.paga || !repasseEm || (await tipoDaFatura(bx, d)) !== ACORDO) throw new Erro(409, 'Esta parcela não tem repasse registrado.');
      const valor = B.dinheiro(d[dx('REPVALOR')]);
      await bx.moverNegocio(numero, F.faturas, FAT.repasse, await bx.campos({ REPEM: '', REPVALOR: '' }), { negocio: d });
      const arquivos = soltarAnexos(ctx, 'comprovante_repasse', numero);
      await depois(ctx, 'faturas.desfazerRepasse', alvoFatura(numero), { motivo, valor, repasseEm, arquivos },
        eventoDaFatura(d, 'Repasse ao cliente desfeito', `${d.TITLE} — ${reais(valor)} de ${br(repasseEm)}. Motivo: ${motivo}`));
      return FAT.repasse;
    });
  },

  async cancelar(ctx, id, p) {
    ctx.exige('faturas', 'total');
    const motivo = texto(corpo(p).motivo, 'Motivo', { min: 10, max: 1000 }), numero = idDe(id);
    return umPorVez(alvoFatura(numero), async () => {
      const bx = ctx.bx, d = await bx.negocio(numero, F.faturas);
      if (!FAT_ABERTAS.includes(await etapaDe(bx, F.faturas, d))) throw new Erro(409, 'Só fatura em aberto pode ser cancelada.');
      await bx.moverNegocio(d.ID, F.faturas, FAT.cancelada, {}, { negocio: d });
      // O motivo fica no histórico do caso; fatura sem caso guarda o motivo na própria linha do tempo.
      const nota = casoDe(d) ? {} : await notaInterna(ctx, d.ID, `Fatura cancelada por ${ctx.u.nome}. Motivo: ${motivo}`);
      await depois(ctx, 'faturas.cancelar', alvoFatura(numero), { motivo, ...nota }, eventoDaFatura(d, 'Fatura cancelada', `${d.TITLE} — ${motivo}`));
      return FAT.cancelada;
    });
  },

  // Pela etapa quando ela encerra a fatura; pela data enquanto está em aberto (a etapa pode estar atrasada em relação ao dia).
  situacao(fatura, hoje, aviso) {
    const f = corpo(fatura);
    if (f.etapa === FAT.cancelada) return 'cancelada';
    if (f.etapa === FAT.paga) return 'paga';
    if (f.etapa === FAT.repasse) return 'aguardando_repasse';
    const vence = B.dia(String(f.vence || '')), dia = B.dia(String(hoje || ''));
    if (!vence || !dia) return 'a_vencer';
    const etapa = etapaDaFatura(vence, dia, Number.isFinite(aviso) && aviso >= 0 ? aviso : 0);
    return etapa === FAT.vencida ? 'vencida' : etapa === FAT.emBreve ? 'vence_em_breve' : 'a_vencer';
  },

  // Multa (uma vez) e juros (por dia de atraso) sobre o valor da fatura. total = valor + multa + juros.
  // Sem `hoje` (ou com data que não é data) vale o dia do relógio: melhor do que dizer "sem encargos" a uma fatura vencida.
  encargos(ctx, fatura, hoje) {
    const multaPct = D().param(ctx, 'multa_pct'), jurosPct = D().param(ctx, 'juros_dia_pct');
    if (vazio(multaPct) || vazio(jurosPct) || !Number.isFinite(Number(multaPct)) || !Number.isFinite(Number(jurosPct))) return null;
    const f = corpo(fatura), valor = Number(f.valor) || 0, vence = B.dia(String(f.vence || '')), dia = B.dia(String(hoje || '')) || ctx.hoje();
    const dias = faturas.situacao(f, dia, 0) === 'vencida' ? diasEntre(vence, dia) : 0;
    const multa = dias > 0 ? centavos(valor * Number(multaPct) / 100) : 0, jurosDia = centavos(valor * Number(jurosPct) / 100);
    const juros = centavos(valor * Number(jurosPct) / 100 * dias);
    return { dias, multa, juros, jurosDia, total: centavos(valor + multa + juros) };
  },

  async sincronizarEtapas(ctx) {
    ctx.exige('faturas', 'total');
    const hoje = ctx.hoje(), aviso = avisoDias(ctx);
    return sincronizar(ctx, F.faturas, FAT_ABERTAS, (d, atual) => { const vence = B.dia(d[dx('VENCE')] || ''); return vence ? etapaDaFatura(vence, hoje, aviso) : atual; }, alvoFatura, 'faturas.sincronizarEtapas');
  },
};

// ================= Despesas (funil 31) =================
const alvoDespesa = (id) => `despesa:${id}`;
async function despesaAberta(ctx, id, aceitas = DESP_ABERTAS) {
  const d = await ctx.bx.negocio(idDe(id), F.despesas), etapa = await etapaDe(ctx.bx, F.despesas, d);
  if (!aceitas.includes(etapa)) throw new Erro(409, 'Esta despesa não está em aberto.');
  return { d, etapa };
}

const despesas = {
  async criar(ctx, p) {
    ctx.exige('dre', 'total');
    p = corpo(p);
    const titulo = texto(p.titulo, 'Título', { min: 3, max: 200, linha: true });
    const valor = valorDe(p.valor, 'Valor'), vence = data(p.vence, 'Vencimento');
    const categoria = umDe(p.categoria, CAMPOS.negocio.DESPCAT.lista, 'Categoria');
    const recorrencia = umDe(vazio(p.recorrencia) ? 'Não repete' : p.recorrencia, CAMPOS.negocio.RECORR.lista, 'Recorrência');
    const favorecido = texto(p.favorecido, 'Favorecido', { max: 160, linha: true }), origem = texto(p.origem, 'Origem', { max: 120, linha: true });
    const competencia = mes(p.competencia, 'Competência', true) || vence.slice(0, 7);
    const bx = ctx.bx, etapa = vence < ctx.hoje() ? DESP.atrasada : DESP.aPagar;
    const id = await bx.criarNegocio(F.despesas, etapa, {
      TITLE: titulo, OPPORTUNITY: valor, CURRENCY_ID: 'BRL',
      ...(await bx.campos({ VENCE: vence, DESPCAT: categoria, FAVOREC: favorecido, RECORR: recorrencia, COMPET: competencia, DESPORIG: origem })),
    });
    await depois(ctx, 'despesas.criar', alvoDespesa(id), { valor, vence, categoria, etapa });
    return id;
  },

  async pagar(ctx, id, p) {
    ctx.exige('dre', 'total');
    p = corpo(p);
    const hoje = ctx.hoje(), pagoEm = vazio(p.pagoEm) ? hoje : data(p.pagoEm, 'Pago em');
    if (pagoEm > hoje) throw new Erro(400, 'Pago em: a data ainda não chegou.');
    const informado = valorDe(p.valorPago, 'Valor pago', true), pdf = pdfDe(p.comprovante, 'Comprovante', true);
    const bx = ctx.bx, numero = idDe(id);
    return umPorVez(alvoDespesa(numero), async () => {
      const { d } = await despesaAberta(ctx, numero);
      const pago = informado ?? centavos(Number(d.OPPORTUNITY) || 0);
      if (!(pago > 0)) throw new Erro(400, 'Valor pago: informe o valor.');
      const arquivo = pdf ? await guardarComprovante(ctx, `Despesa ${numero}`, pagoEm, pdf) : null;
      try {
        if (arquivo) await despesaAberta(ctx, numero);       // o envio do arquivo demora: a despesa pode ter mudado no Bitrix24 nesse meio-tempo
        await bx.moverNegocio(numero, F.despesas, DESP.paga, await bx.campos({ PAGOEM: pagoEm, VLPAGO: pago }), { negocio: d });
      } catch (e) {
        if (arquivo) await descartar(ctx, arquivo);
        throw e;
      }
      if (arquivo) anexar(ctx, 'comprovante_despesa', numero, arquivo);
      await depois(ctx, 'despesas.pagar', alvoDespesa(numero), { pagoEm, valorPago: pago, ...(arquivo ? { arquivo: arquivo.id } : {}) });
      return DESP.paga;
    });
  },

  // Não há campo próprio para a data do agendamento: enquanto a etapa é "Agendada", PAGOEM guarda o dia previsto.
  async agendar(ctx, id, p) {
    ctx.exige('dre', 'total');
    const para = data(corpo(p).para, 'Agendar para'), numero = idDe(id);
    if (para < ctx.hoje()) throw new Erro(400, 'Agendar para: a data já passou.');
    return umPorVez(alvoDespesa(numero), async () => {
      const { d } = await despesaAberta(ctx, numero);
      await ctx.bx.moverNegocio(numero, F.despesas, DESP.agendada, await ctx.bx.campos({ PAGOEM: para }), { negocio: d });
      await depois(ctx, 'despesas.agendar', alvoDespesa(numero), { para });
      return DESP.agendada;
    });
  },

  async cancelar(ctx, id, p) {
    ctx.exige('dre', 'total');
    const motivo = texto(corpo(p).motivo, 'Motivo', { min: 10, max: 1000 }), numero = idDe(id);
    return umPorVez(alvoDespesa(numero), async () => {
      const { d, etapa } = await despesaAberta(ctx, numero);
      // Agendada tinha em PAGOEM só a data prevista: cancelada, não pode parecer paga.
      await ctx.bx.moverNegocio(numero, F.despesas, DESP.cancelada, etapa === DESP.agendada ? await ctx.bx.campos({ PAGOEM: '' }) : {}, { negocio: d });
      const nota = await notaInterna(ctx, numero, `Despesa cancelada por ${ctx.u.nome}. Motivo: ${motivo}`);
      await depois(ctx, 'despesas.cancelar', alvoDespesa(numero), { motivo, ...nota });
      return DESP.cancelada;
    });
  },

  // Desfaz um pagamento registrado por engano: volta a "A pagar" ou "Atrasada", pelo vencimento, sem data nem valor pagos. O
  // comprovante sai do CRM; o arquivo continua no Drive.
  async desfazerPagamento(ctx, id, p) {
    ctx.exige('dre', 'total');
    const motivo = texto(corpo(p).motivo, 'Motivo', { min: 10, max: 1000 }), numero = idDe(id), bx = ctx.bx;
    return umPorVez(alvoDespesa(numero), async () => {
      const d = await bx.negocio(numero, F.despesas);
      if ((await etapaDe(bx, F.despesas, d)) !== DESP.paga) throw new Erro(409, 'Esta despesa não está paga.');
      const vence = B.dia(d[dx('VENCE')] || ''), etapa = vence && vence < ctx.hoje() ? DESP.atrasada : DESP.aPagar;
      const valorPago = B.dinheiro(d[dx('VLPAGO')]), pagoEm = B.dia(d[dx('PAGOEM')] || '');
      await bx.moverNegocio(numero, F.despesas, etapa, await bx.campos({ PAGOEM: '', VLPAGO: '' }), { negocio: d });
      const arquivos = soltarAnexos(ctx, 'comprovante_despesa', numero);
      const nota = await notaInterna(ctx, numero, `Pagamento desfeito por ${ctx.u.nome}: ${reais(valorPago)}${pagoEm ? ` de ${br(pagoEm)}` : ''}. Motivo: ${motivo}`);
      await depois(ctx, 'despesas.desfazerPagamento', alvoDespesa(numero), { motivo, valorPago, pagoEm, etapa, arquivos, ...nota });
      return etapa;
    });
  },

  // A pagar ↔ Atrasada pela data do vencimento. Agendada fica como está: o pagamento já tem dia marcado.
  async sincronizarEtapas(ctx) {
    ctx.exige('dre', 'total');
    const hoje = ctx.hoje();
    return sincronizar(ctx, F.despesas, [DESP.aPagar, DESP.atrasada], (d, atual) => { const vence = B.dia(d[dx('VENCE')] || ''); return !vence ? atual : vence < hoje ? DESP.atrasada : DESP.aPagar; }, alvoDespesa, 'despesas.sincronizarEtapas');
  },
};

// ================= Conversas das IAs (só banco) =================
const IAS = ['caroline', 'fernanda'], ESTADOS_IA = ['ativa', 'aguarda_humano', 'humano', 'encerrada'];
// Só banco: para advogado e comercial, a conversa é "dele" quando ele a assumiu, quando o caso tem prazo dele ou, na IA
// Fernanda (a dos leads trabalhistas), quando o caso tem follow-up dele. O follow-up é a agenda do comercial e se liga a
// qualquer caso sem passar pelo dono do negócio no Bitrix24: não abre a conversa da IA Caroline com o cliente da parceira.
// Com a opção { caso: d } (casoConferido), as conversas do caso que o módulo conferiu no Bitrix24 também são dele: é o caso
// em que ele é o dono, ainda sem prazo nem follow-up (a advogada que acabou de receber a pasta). Com { casos: [d, …] }
// (casosConferidos), as de cada um desses casos.
const IA_DELE = "(c.assumida_por_id = ? OR c.caso_id IN (SELECT caso_id FROM prazos WHERE advogado_id = ? AND caso_id IS NOT NULL) OR (c.ia = 'fernanda' AND c.caso_id IN (SELECT caso_id FROM followups WHERE responsavel_id = ? AND caso_id IS NOT NULL)))";
function alcanceDaIa(ctx) {
  const p = ctx.u.perfil;
  if (p === 'diretor' || p === 'coord_adm' || p === 'coord_tecnico') return 'todas';
  if (p === 'advogado' || p === 'comercial') return 'dele';
  throw new Erro(403, T.semAcesso);
}
// A condição "é dele" (null para quem vê todas) e os valores dela.
function soAsDele(ctx, op, quem) {
  const dele = alcanceDaIa(ctx) === 'dele', conferidos = casosConferidos(ctx, op, quem), eu = String(ctx.u.id);
  if (!dele) return null;
  if (!conferidos.length) return { sql: IA_DELE, args: [eu, eu, eu] };
  return { sql: `(${IA_DELE} OR c.caso_id IN (${conferidos.map(() => '?').join(', ')}))`, args: [eu, eu, eu, ...conferidos] };
}
function conversaDaIa(ctx, id, op, quem) {
  const dele = soAsDele(ctx, op, quem);
  const c = ctx.db.get(`SELECT c.* FROM ia_conversas c WHERE c.id = ?${dele ? ` AND ${dele.sql}` : ''}`, idDe(id), ...(dele ? dele.args : []));
  if (!c) throw new Erro(404, T.sumiu);
  return c;
}
const alvoIa = (id) => `ia:${id}`;
const nomeDaIa = (c) => (c.ia === 'fernanda' ? 'IA Fernanda' : 'IA Caroline');

// Todas aceitam, por último, a opção { caso: d } (casoConferido) ou { casos: [d, …] } (casosConferidos). Sem ela, nada muda.
const ia = {
  listar(ctx, f, op) {
    const dele = soAsDele(ctx, op, 'ia.listar'), onde = [], args = [];
    f = corpo(f);
    if (!vazio(f.ia)) { onde.push('c.ia = ?'); args.push(umDe(f.ia, IAS, 'IA')); }
    const estados = varios(f.estado, ESTADOS_IA, 'Estado');
    if (estados) {
      if (!estados.length) return [];
      onde.push(`c.estado IN (${estados.map(() => '?').join(', ')})`);
      args.push(...estados);
    }
    const casoId = ref(f.casoId, 'Caso', true);
    if (casoId) { onde.push('c.caso_id = ?'); args.push(casoId); }
    if (dele) { onde.push(dele.sql); args.push(...dele.args); }
    return ctx.db.all(`SELECT c.*, m.de AS ultima_de, m.texto AS ultima_texto, m.quando AS ultima_quando
      FROM ia_conversas c LEFT JOIN ia_mensagens m ON m.id = (SELECT MAX(id) FROM ia_mensagens WHERE conversa_id = c.id)
      ${onde.length ? `WHERE ${onde.join(' AND ')}` : ''} ORDER BY COALESCE(c.atualizado_em, '') DESC, c.id DESC LIMIT 1000`, ...args)
      .map(({ ultima_de: de, ultima_texto: escrito, ultima_quando: quando, ...c }) => ({ ...c, ultima: de === null ? null : { de, texto: escrito, quando } }));
  },

  conversa(ctx, id, op) {
    const c = conversaDaIa(ctx, id, op, 'ia.conversa');
    return { ...c, mensagens: ctx.db.all('SELECT id, de, texto, quando FROM ia_mensagens WHERE conversa_id = ? ORDER BY id', c.id) };
  },

  assumir(ctx, id, op) {
    const db = ctx.db, eu = String(ctx.u.id);
    return db.tx(() => {
      const c = conversaDaIa(ctx, id, op, 'ia.assumir');
      if (c.estado === 'encerrada') throw new Erro(409, 'Esta conversa já foi encerrada.');
      if (c.estado === 'humano' && c.assumida_por_id === eu) return 'humano';
      if (c.estado === 'humano') throw new Erro(409, `Esta conversa já está com ${c.assumida_por_nome || 'outra pessoa'}.`);
      const agora = ctx.agora();
      db.upd('ia_conversas', c.id, { estado: 'humano', aguarda_desde: null, assumida_por_id: eu, assumida_por_nome: ctx.u.nome, assumida_em: agora, atualizado_em: agora });
      depoisNoBanco(ctx, 'ia.assumir', alvoIa(c.id), { de: c.estado }, { casoId: c.caso_id, tipo: 'cliente', titulo: `Conversa da ${nomeDaIa(c)} assumida (IA em pausa)`, texto: c.cliente || '' });
      return 'humano';
    });
  },

  // Devolve quem assumiu; diretoria e coordenação também, para a conversa não ficar presa com quem saiu.
  devolver(ctx, id, op) {
    const db = ctx.db, todas = alcanceDaIa(ctx) === 'todas';
    return db.tx(() => {
      const c = conversaDaIa(ctx, id, op, 'ia.devolver');
      if (c.estado !== 'humano') throw new Erro(409, 'Esta conversa não está com uma pessoa.');
      if (!todas && c.assumida_por_id !== String(ctx.u.id)) throw new Erro(409, `Esta conversa está com ${c.assumida_por_nome || 'outra pessoa'}.`);
      db.upd('ia_conversas', c.id, { estado: 'ativa', assumida_por_id: null, assumida_por_nome: null, assumida_em: null, atualizado_em: ctx.agora() });
      depoisNoBanco(ctx, 'ia.devolver', alvoIa(c.id), { de: c.assumida_por_id }, { casoId: c.caso_id, tipo: 'cliente', titulo: `Conversa devolvida à ${nomeDaIa(c)}`, texto: c.cliente || '' });
      return 'ativa';
    });
  },

  responder(ctx, id, mensagem, op) {
    alcanceDaIa(ctx);                               // perfil antes da entrada, como nas outras operações: 403, não 400
    const db = ctx.db, escrito = texto(mensagem, 'Mensagem', { min: 1, max: 4000 });
    return db.tx(() => {
      const c = conversaDaIa(ctx, id, op, 'ia.responder');
      if (c.estado !== 'humano') throw new Erro(409, 'Assuma a conversa antes de responder.');
      if (c.assumida_por_id !== String(ctx.u.id)) throw new Erro(409, `Esta conversa está com ${c.assumida_por_nome || 'outra pessoa'}.`);
      const agora = ctx.agora(), mensagemId = db.ins('ia_mensagens', { conversa_id: c.id, de: 'humano', texto: escrito, quando: agora });
      db.upd('ia_conversas', c.id, { atualizado_em: agora });
      depoisNoBanco(ctx, 'ia.responder', alvoIa(c.id), { mensagem: mensagemId }, { casoId: c.caso_id, tipo: 'cliente', titulo: `Resposta ao cliente na conversa da ${nomeDaIa(c)}`, texto: escrito });
      return mensagemId;
    });
  },
};

// ================= Avisos de prioridade (só banco) =================
// Para a equipe ('equipe') ou para um colaborador (o id dele no Bitrix24). Quem pode avisar e quem vê a lista de quem decide a
// rota do módulo; o "para mim" vem da sessão (String(ctx.u.id)), nunca do navegador. Síncronos: cabem no ctx.db.tx de quem
// chama (tx dentro de tx vira SAVEPOINT). O módulo pode auditar também o motivo do aviso (acordos.avisarAdvogada, por exemplo).
const alvoAviso = (id) => `aviso:${id}`;
const FILTROS_AVISO = ['alvo', 'max'];
// 'equipe' ou o id de um colaborador, como o banco guarda (texto).
function paraQuem(v) {
  if (v === 'equipe') return 'equipe';
  const n = vazio(v) ? 0 : inteiro(v);
  if (!n) throw new Erro(400, 'Para: escolha a equipe ou um colaborador ativo.');
  return String(n);
}
const avisos = {
  criar(ctx, p) {
    const db = ctx.db;
    p = corpo(p);
    const alvo = paraQuem(p.alvo), escrito = texto(p.texto, 'Aviso', { min: 1, max: 500 });
    return db.tx(() => {
      if (alvo !== 'equipe' && !db.get('SELECT 1 AS ok FROM colaboradores WHERE bitrix_id = ? AND ativo = 1', alvo)) throw new Erro(400, 'Para: escolha a equipe ou um colaborador ativo.');
      const id = db.ins('avisos', { autor_id: String(ctx.u.id), autor_nome: ctx.u.nome, alvo, texto: escrito, ativo: 1, criado_em: ctx.agora() });
      ctx.auditar('avisos.criar', alvoAviso(id), { alvo, texto: escrito });
      return id;
    });
  },

  // listar(ctx, { alvo, max }) → os avisos ativos, do mais novo para o mais antigo: com alvo, os da equipe e os dele; sem alvo,
  // todos. Cada linha leva alvo_nome (o nome do colaborador; '' para a equipe). max: até 1000 (padrão 200).
  listar(ctx, f) {
    const filtros = f === undefined || f === null ? {} : f;
    if (!objeto(filtros)) throw new Erro(400, 'Filtro inválido.');
    const estranho = Object.keys(filtros).find((k) => !FILTROS_AVISO.includes(k));
    if (estranho) throw new Error(`avisos.listar: filtro desconhecido "${String(estranho).slice(0, 40)}" (use ${FILTROS_AVISO.join(', ')}).`);
    const alvo = vazio(filtros.alvo) ? '' : paraQuem(filtros.alvo);
    const max = vazio(filtros.max) ? 200 : inteiro(filtros.max);
    if (!max || max > 1000) throw new Error('avisos.listar: max é um inteiro de 1 a 1000.');
    return ctx.db.all(`SELECT a.*, COALESCE(k.nome, '') AS alvo_nome FROM avisos a LEFT JOIN colaboradores k ON a.alvo <> 'equipe' AND k.bitrix_id = a.alvo
      WHERE a.ativo = 1${alvo ? " AND (a.alvo = 'equipe' OR a.alvo = ?)" : ''} ORDER BY a.id DESC LIMIT ${max}`, ...(alvo ? [alvo] : []));
  },

  encerrar(ctx, id) {
    const db = ctx.db, n = inteiro(id);
    if (!n) throw new Erro(404, 'Aviso não encontrado.');
    return db.tx(() => {
      const a = db.get('SELECT id, ativo FROM avisos WHERE id = ?', n);
      if (!a) throw new Erro(404, 'Aviso não encontrado.');
      if (!a.ativo) throw new Erro(409, 'Este aviso já foi encerrado.');
      db.upd('avisos', n, { ativo: 0 });
      ctx.auditar('avisos.encerrar', alvoAviso(n), null);
      return 'encerrado';
    });
  },
};

module.exports = { diligencias, chamados, consultas, revisao, followups, faturas, despesas, ia, anexos, avisos };
