'use strict';
// Serviços do domínio (crm/dominio/servicos.js): cada função no caminho feliz, conferindo o registro bruto no Bitrix24 de
// mentira e as linhas no banco; cada recusa (perfil, dono, estado, entrada) sem gravar nada; falha do Bitrix24 em cada
// ponto; e o que a parceira enxerga — o cliente do Portal do Parceiro (portal/bitrix.js) roda aqui sobre o MESMO Bitrix24
// de mentira, para provar que a cópia interna do histórico nunca aparece para ela.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const Falso = require('../bitrix-falso');
const Portal = require('../../portal/bitrix');
const IDS = require('../../bitrix/ids.json');
const R = require('../../lib/regras');
const B = require('../dominio/base');
const S = require('../dominio/servicos');

const dx = B.dx;
const AGORA = '2026-12-03T13:00:00.000Z';          // quinta-feira, 10h em Brasília
const HOJE = '2026-12-03';
const MIN = 60000;
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF', 'latin1');
const PDF = PDF_BYTES.toString('base64');
const DOCX_BYTES = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('peça em Word')]);
const DOCX = DOCX_BYTES.toString('base64');
const DIRETOR = 901, COORD = 902, ADM = 903, FINANCEIRO = 904, BEATRIZ = 905, COMERCIAL = 906, RENATA = 907;
const INTERNA = S.historico.MARCA_INTERNA;
const SEM_ACESSO = 'Seu perfil não tem acesso a esta função.';
const FORA = 'O Bitrix24 não respondeu';
const TABELAS = ['prazos', 'eventos', 'auditoria', 'tempos', 'config'];

const so = (linha, chaves) => Object.fromEntries(chaves.map((k) => [k, linha[k]]));
// Confere só as chaves citadas: a linha tem outras colunas, que não são assunto do teste.
const parte = (linha, esperado, msg) => assert.deepEqual(so(linha, Object.keys(esperado)), esperado, msg);

// Sobe o CRM com um módulo de teste que só entrega o ctx de verdade de quem pede (identidade, perfil, relógio, banco,
// Bitrix24): os serviços são chamados direto com ele, como um módulo de tela faria.
async function cena(t, { hora = AGORA } = {}) {
  const relogio = { agora: new Date(hora) }, capturado = {};
  const a = await montar({
    relogio: () => new Date(relogio.agora),
    modulos: [],
    modulosExtras: {
      svc: (app) => {
        app.get('/api/svc/ctx', { livre: true }, async (ctx) => { capturado.ctx = ctx; return { ok: true }; });
        app.rotina('svc.ctx', { cadaMin: 60 }, async (ctx) => { capturado.sistema = ctx; });
      },
    },
  });
  t.after(() => a.fechar());
  const f = a.f, db = a.db, RM = a.empresas['Revisa Mais Consultoria'], CJ = a.empresas['Crédito Justo Assessoria'];
  // o que os serviços (e o cliente do Bitrix24) mandam para o console.error fica guardado, para o teste conferir
  const console_error = t.mock.method(console, 'error', () => {});
  const avisos = () => console_error.mock.calls.map((x) => x.arguments.map(String).join(' '));

  async function ctxDe(usuario, opcoes = {}) {
    capturado.ctx = null;
    const r = await a.get('/api/svc/ctx', { usuario, ...opcoes });
    assert.equal(r.status, 200, `ctx de ${usuario}: ${JSON.stringify(r.corpo)}`);
    return capturado.ctx;
  }
  const ctxs = {};
  for (const [nome, id] of Object.entries({ diretor: DIRETOR, coord: COORD, adm: ADM, fin: FINANCEIRO, bia: BEATRIZ, comercial: COMERCIAL, renata: RENATA })) ctxs[nome] = await ctxDe(id);
  await a.rotina('svc.ctx');

  // Tudo o que um serviço poderia gravar: negócios, linha do tempo, Drive e tarefas do Bitrix24, e as tabelas do banco.
  const foto = ({ sem = [] } = {}) => {
    const partes = { negocios: [...f.negocios.values()], comentarios: [...f.comentarios.values()], arquivos: [...f.arquivos.keys()], pastas: [...f.pastas.keys()], tarefas: [...f.tarefas.values()] };
    for (const n of TABELAS) partes[n] = db.all(`SELECT * FROM ${n} ORDER BY 1`);
    for (const nome of sem) delete partes[nome];
    return JSON.parse(JSON.stringify(partes));          // cópia: o Bitrix24 de mentira muda os registros no lugar
  };
  // A chamada tem de ser recusada com o status e a mensagem esperados e sem gravar nada, nem no Bitrix24 nem no banco.
  // status undefined = engano de quem programa (Error simples, que o núcleo responde com 500).
  async function recusa(fazer, status, trecho, opcoes) {
    const antes = foto(opcoes);
    await assert.rejects(async () => fazer(), (e) => {
      assert.ok(e instanceof Error, `esperava uma exceção de verdade, veio ${String(e)}`);
      assert.equal(e.status, status, `esperava ${status === undefined ? 'um Error simples' : status}, veio: ${e.stack}`);
      assert.ok(trecho instanceof RegExp ? trecho.test(e.message) : e.message.includes(trecho), `esperava "${trecho}" na mensagem, veio: ${e.message}`);
      return true;
    });
    assert.deepEqual(foto(opcoes), antes, 'a recusa gravou alguma coisa');
  }

  let serie = 100;
  // Um caso como o Bitrix24 o guardaria: cliente, parceira, número, tese e advogado. `contato: 0` = sem cliente; `empresa: null` = sem parceira.
  function novoCaso(o = {}) {
    const n = ++serie, funil = o.funil || 'Indicações', cliente = o.cliente || 'Ana Paula Ribeiro';
    const contato = o.contato !== undefined ? o.contato : f.contato({ nome: cliente, cpf: o.cpf === undefined ? '529.982.247-25' : o.cpf });
    return f.novo(funil, o.etapa || (funil === 'Trabalhista' ? 'Pasta com a advogada' : 'Aprovada · em elaboração'), {
      TITLE: o.titulo || `${cliente} — caso ${n}`,
      ...(contato ? { CONTACT_ID: contato } : {}),
      ...(o.empresa === null ? {} : { COMPANY_ID: o.empresa || RM }),
      NUMERO: o.numero === undefined ? `SOL-2026-0${n}` : o.numero,
      ...(funil === 'Indicações' ? { TESE: o.tese || 'Revisão de veículos' } : {}),
      ...(o.advogado === null ? {} : { ADVOGADO: String(o.advogado || BEATRIZ) }),
      ...o.campos,
    });
  }
  // Um prazo de verdade (criado pelo serviço) da Dra. Beatriz, num caso novo: Réplica, data interna 07/12, fatal 10/12.
  async function novoPrazo(o = {}) {
    const caso = o.caso || novoCaso(o.doCaso);
    const id = await S.prazos.criar(o.quem || ctxs.coord, { casoId: caso, tipo: 'Réplica', dataInterna: '2026-12-07', dataFatal: '2026-12-10', ...o.dados });
    return { caso, id };
  }
  // Direto no banco, quando o que interessa é a leitura ou um estado que o serviço não produz sozinho.
  const prazoNoBanco = (o = {}) => db.ins('prazos', { caso_id: 1, funil: 'Indicações', cliente: 'Cliente', processo: '', parceira: '', tese: '', tipo: 'Réplica', nivel: 'N2', prioridade: 'P2', auto: 0,
    advogado_id: '905', advogado_nome: 'Dra. Beatriz Lopes', inicio: '2026-11-20', data_interna: '2026-12-07', data_fatal: null, status: 'aberto', criado_por: 'teste', criado_em: AGORA, ...o });

  // Caminho de um item do Drive, da pasta DEXSATA para baixo, como o Bitrix24 de mentira guardou.
  function caminho(id) {
    const nomes = [];
    let item = f.arquivos.get(id) || f.pastas.get(id);
    while (item && item.PARENT_ID !== null) { nomes.unshift(item.NAME); item = f.pastas.get(Number(item.PARENT_ID)); }
    return nomes.join('/');
  }
  const portal = Portal.criar(Falso.BASE, f.buscar);
  // Arma a falha do Bitrix24 para o PRÓXIMO pedido do método. Antes, espera a carga das listas (etapas e campos) que uma
  // chamada recusada possa ter deixado no ar — senão é ela que consome a falha — e esvazia o que o cliente guarda.
  async function falhar(metodo, vezes, tipo) {
    await f.bx.dic();
    f.bx.limparCache();
    f.falhar(metodo, vezes, tipo);
  }
  return {
    ...ctxs, sistema: capturado.sistema, ctxDe, a, f, db, RM, CJ, portal, foto, recusa, falhar, novoCaso, novoPrazo, prazoNoBanco, caminho,
    irPara: (iso) => { relogio.agora = new Date(iso); },
    avancar: (ms) => { relogio.agora = new Date(relogio.agora.getTime() + ms); },
    bruto: (casoId) => f.bx.negocio(casoId, ['Indicações', 'Trabalhista']),
    guardado: (casoId) => f.negocios.get(casoId),
    prazo: (id) => ({ ...db.get('SELECT * FROM prazos WHERE id = ?', id) }),
    eventos: (casoId) => db.all('SELECT caso_id, prazo_id, quando, quem_id, quem_nome, tipo, titulo, texto FROM eventos WHERE caso_id = ? ORDER BY id', casoId).map((e) => ({ ...e })),
    auditoria: (prefixo = '') => db.all('SELECT quem_id, quem_nome, acao, alvo, detalhe FROM auditoria ORDER BY id').filter((x) => x.acao.startsWith(prefixo)).map((x) => ({ ...x, detalhe: x.detalhe === null ? null : JSON.parse(x.detalhe) })),
    tempos: () => db.all('SELECT usuario_id, data, categoria, prazo_id, minutos FROM tempos ORDER BY id').map((x) => ({ ...x })),
    comentariosDe: (casoId) => [...f.comentarios.values()].filter((x) => x.ENTITY_ID === casoId).map((x) => x.COMMENT),
    // a conversa do caso como o Portal do Parceiro a mostra à parceira
    observacoes: async (casoId, empresa = RM) => (await portal.caso(empresa, casoId)).observacoes.map((o) => ({ de: o.de, texto: o.texto })),
    arquivosEm: (pastaId) => [...f.arquivos.values()].filter((x) => Number(x.PARENT_ID) === pastaId).map((x) => x.NAME),
    chamadas: (metodo) => f.chamadas.filter((x) => x.metodo === metodo).length,
    avisos,
    avisou: (trecho) => assert.ok(avisos().some((l) => l.includes(trecho)), `esperava no console.error "${trecho}"; veio: ${JSON.stringify(avisos())}`),
    semAvisos: () => assert.deepEqual(avisos(), [], 'nada devia ter ido para o console.error'),
    limparAvisos: () => console_error.mock.resetCalls(),
  };
}

// ================= Prazos =================
test('prazos.criar grava o prazo com as cópias do caso, a tarefa-espelho, o histórico e a auditoria', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso({ numero: 'SOL-2026-0101', campos: { PROCESSO: '0001234-56.2026.8.26.0100' } });
  const id = await S.prazos.criar(c.coord, { casoId: caso, funil: 'Indicações', tipo: 'Réplica', prioridade: 'P1', advogadoId: BEATRIZ, inicio: '2026-12-01', dataInterna: '2026-12-07', dataFatal: '2026-12-10', publicacaoId: 7001 });
  assert.ok(Number.isInteger(id) && id > 0, 'devolve o id do prazo');
  const p = c.prazo(id);
  parte(p, { caso_id: caso, funil: 'Indicações', cliente: 'Ana Paula Ribeiro', processo: '0001234-56.2026.8.26.0100', parceira: 'Revisa Mais Consultoria', tese: 'Revisão de veículos',
    tipo: 'Réplica', nivel: 'N2', prioridade: 'P1', auto: 0, advogado_id: '905', advogado_nome: 'Dra. Beatriz Lopes', inicio: '2026-12-01', data_interna: '2026-12-07', data_fatal: '2026-12-10',
    status: 'aberto', ciencia_em: null, cumprido_em: null, protocolo_arquivo: null, protocolo_nome: null, sem_protocolo: null, revisao: '', reagendamentos: 0, publicacao_id: 7001, minutos: null,
    criado_por: 'Carlos Mendes', criado_em: AGORA });

  // a tarefa-espelho, como o Bitrix24 a guardou
  assert.equal(c.f.tarefas.size, 1);
  const tarefa = c.f.tarefas.get(p.tarefa_id);
  assert.ok(tarefa, 'o id da tarefa ficou no prazo');
  parte(tarefa, { title: 'Réplica · Ana Paula Ribeiro', responsibleId: '905', deadline: '2026-12-07T18:00:00-03:00', ufCrmTask: [`D_${caso}`], status: '2',
    description: [`Prazo nº ${id} do CRM DEXSATA · Réplica (nível N2)`, 'Processo: 0001234-56.2026.8.26.0100', 'Parceira: Revisa Mais Consultoria', 'Prazo fatal: 10/12/2026',
      'Cumpra o prazo no CRM, em "Meus prazos", para anexar o comprovante. Concluir esta tarefa também encerra o prazo, sem comprovante. Reagendar e transferir é só no CRM.'].join('\n') });

  const texto = 'Réplica para Dra. Beatriz Lopes · data interna 07/12/2026 · prazo fatal 10/12/2026';
  assert.deepEqual(c.eventos(caso), [{ caso_id: caso, prazo_id: id, quando: AGORA, quem_id: '902', quem_nome: 'Carlos Mendes', tipo: 'prazo', titulo: 'Prazo criado', texto }]);
  assert.deepEqual(c.auditoria('prazos.'), [{ quem_id: '902', quem_nome: 'Carlos Mendes', acao: 'prazos.criar', alvo: `prazo:${id}`,
    detalhe: { casoId: caso, tipo: 'Réplica', prioridade: 'P1', advogadoId: '905', dataInterna: '2026-12-07', dataFatal: '2026-12-10', auto: false, publicacaoId: 7001 } }]);
  // a cópia na linha do tempo do negócio é interna: a parceira não a vê no Portal
  assert.deepEqual(c.comentariosDe(caso), [`${INTERNA} Prazo criado\n${texto}\n— Carlos Mendes`]);
  assert.deepEqual(await c.observacoes(caso), []);
  c.semAvisos();
});

test('prazos.criar preenche o que não veio (prioridade, advogado do caso, início, data interna) e descobre o funil do caso', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso({ advogado: RENATA });
  const id = await S.prazos.criar(c.coord, { casoId: String(caso), tipo: 'Manifestação', dataFatal: '2026-12-10' });
  parte(c.prazo(id), { funil: 'Indicações', prioridade: 'P2', nivel: 'N3', advogado_id: '907', advogado_nome: 'Dra. Renata Moura', inicio: HOJE, data_interna: '2026-12-10', data_fatal: '2026-12-10',
    auto: 0, publicacao_id: null, processo: '' });

  // sem prazo fatal e criado por uma automação — é assim que casos.js chama
  const outro = await S.prazos.criar(c.coord, { casoId: caso, tipo: 'Petição inicial', prioridade: 'P1', advogadoId: '907', inicio: HOJE, dataInterna: '2026-12-08', dataFatal: '', auto: true });
  parte(c.prazo(outro), { data_interna: '2026-12-08', data_fatal: null, auto: 1, prioridade: 'P1', nivel: 'N2' });
  assert.equal(c.eventos(caso)[1].texto, 'Petição inicial para Dra. Renata Moura · data interna 08/12/2026 · criado automaticamente');
  assert.equal(c.f.tarefas.get(c.prazo(outro).tarefa_id).description.includes('Prazo fatal'), false);
  assert.equal(c.auditoria('prazos.criar')[1].detalhe.auto, true);

  // caso do funil Trabalhista, sem dizer o funil: vale o funil em que o caso está
  const trab = c.novoCaso({ funil: 'Trabalhista', cliente: 'Marcos Vinícius Teixeira', empresa: null, numero: 'TRB-2026-0007' });
  const doTrab = await S.prazos.criar(c.diretor, { casoId: trab, tipo: 'Petição inicial', dataInterna: '2026-12-09', auto: 1 });
  parte(c.prazo(doTrab), { funil: 'Trabalhista', cliente: 'Marcos Vinícius Teixeira', parceira: '', tese: 'Trabalhista', advogado_id: '905', criado_por: 'Diretoria' });
  assert.equal(c.f.tarefas.get(c.prazo(doTrab).tarefa_id).description.includes('Parceira'), false);
  parte(c.prazo(await S.prazos.criar(c.diretor, { casoId: trab, funil: 'Trabalhista', tipo: 'Audiência', dataInterna: '2026-12-09' })), { funil: 'Trabalhista', tipo: 'Audiência', nivel: 'N3' });
  // dito o funil errado, o caso não existe
  await c.recusa(() => S.prazos.criar(c.coord, { casoId: trab, funil: 'Indicações', tipo: 'Réplica', dataInterna: '2026-12-09' }), 404, 'Caso não encontrado.');
  await c.recusa(() => S.prazos.criar(c.coord, { casoId: caso, funil: 'Trabalhista', tipo: 'Réplica', dataInterna: '2026-12-09' }), 404, 'Caso não encontrado.');

  // o prazo pode nascer atrasado (defesa com prazo curto): a data não é barrada
  const velho = await S.prazos.criar(c.coord, { casoId: caso, tipo: 'Contestação', dataInterna: '2026-11-30', dataFatal: '2026-12-01' });
  assert.equal(S.prazos.obter(c.coord, velho).situacao, 'atrasado');
  // defesa sem cliente: o prazo leva o título do negócio
  const defesa = c.novoCaso({ contato: 0, tese: 'Defesa da empresa', titulo: 'Defesa — Banco Alfa x Revisa Mais' });
  parte(c.prazo(await S.prazos.criar(c.coord, { casoId: defesa, tipo: 'Contestação', dataFatal: '2026-12-15' })), { cliente: 'Defesa — Banco Alfa x Revisa Mais', tese: 'Defesa da empresa', parceira: 'Revisa Mais Consultoria' });
  c.semAvisos();
});

test('prazos.criar com o advogado: só no caso dele e só para ele mesmo', async (t) => {
  const c = await cena(t);
  const dela = c.novoCaso(), daRenata = c.novoCaso({ advogado: RENATA });
  const id = await S.prazos.criar(c.bia, { casoId: dela, tipo: 'Réplica', dataInterna: '2026-12-08' });
  parte(c.prazo(id), { advogado_id: '905', criado_por: 'Dra. Beatriz Lopes', status: 'aberto' });
  assert.equal(c.f.tarefas.get(c.prazo(id).tarefa_id).responsibleId, '905');
  await c.recusa(() => S.prazos.criar(c.bia, { casoId: daRenata, tipo: 'Réplica', dataInterna: '2026-12-08' }), 404, 'Caso não encontrado.');
  await c.recusa(() => S.prazos.criar(c.bia, { casoId: daRenata, tipo: 'Réplica', dataInterna: '2026-12-08', advogadoId: BEATRIZ }), 404, 'Caso não encontrado.');
  await c.recusa(() => S.prazos.criar(c.bia, { casoId: dela, tipo: 'Réplica', dataInterna: '2026-12-08', advogadoId: RENATA }), 403, 'Você só cria prazo para você mesmo.');
});

test('prazos.criar recusa perfil sem edição, caso que não existe e entrada inválida, sem gravar nada', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso(), semAdvogado = c.novoCaso({ advogado: null });
  const chamado = c.f.novo('Chamados', 'Aberto', { TITLE: 'Chamado da parceira', COMPANY_ID: c.RM });
  c.db.run("UPDATE colaboradores SET ativo = 0 WHERE bitrix_id = '910'");
  const bom = { casoId: caso, tipo: 'Réplica', dataInterna: '2026-12-07', dataFatal: '2026-12-10' };
  for (const quem of [c.adm, c.fin, c.comercial]) await c.recusa(() => S.prazos.criar(quem, bom), 403, SEM_ACESSO);
  await c.recusa(() => S.prazos.criar(c.coord, { ...bom, casoId: 999999 }), 404, 'Caso não encontrado.');
  await c.recusa(() => S.prazos.criar(c.coord, { ...bom, casoId: chamado }), 404, 'Caso não encontrado.');
  const ruins = [
    [undefined, 'Caso: informe.'], [null, 'Caso: informe.'], ['prazo', 'Caso: informe.'], [[bom], 'Caso: informe.'],
    [{ ...bom, casoId: '' }, 'Caso: informe.'], [{ ...bom, casoId: 0 }, 'Caso: informe.'], [{ ...bom, casoId: 'abc' }, 'Caso: identificador inválido.'], [{ ...bom, casoId: -5 }, 'Caso: identificador inválido.'],
    [{ ...bom, casoId: 1.5 }, 'Caso: identificador inválido.'], [{ ...bom, casoId: { id: caso } }, 'Caso: identificador inválido.'],
    [{ ...bom, funil: 'Chamados' }, 'Funil: escolha uma das opções.'], [{ ...bom, funil: 17 }, 'Funil: escolha uma das opções.'],
    [{ ...bom, tipo: undefined }, 'Tipo do prazo: escolha uma das opções.'], [{ ...bom, tipo: 'Parecer' }, 'Tipo do prazo: escolha uma das opções.'], [{ ...bom, tipo: 'toString' }, 'Tipo do prazo: escolha uma das opções.'],
    [{ ...bom, tipo: ['Réplica'] }, 'Tipo do prazo: escolha uma das opções.'],
    [{ ...bom, prioridade: 'P9' }, 'Prioridade: escolha uma das opções.'], [{ ...bom, prioridade: 1 }, 'Prioridade: escolha uma das opções.'],
    [{ ...bom, dataFatal: '2026-02-30' }, 'Prazo fatal: data inválida.'], [{ ...bom, dataFatal: '10/12/2026' }, 'Prazo fatal: data inválida.'], [{ ...bom, dataFatal: 20261210 }, 'Prazo fatal: data inválida.'],
    [{ ...bom, dataInterna: '2026-13-01' }, 'Data interna: data inválida.'], [{ ...bom, dataInterna: '1999-12-31', dataFatal: undefined }, 'Data interna: data inválida.'],
    [{ ...bom, dataInterna: undefined, dataFatal: undefined }, 'Data interna: informe a data.'], [{ ...bom, dataInterna: '', dataFatal: null }, 'Data interna: informe a data.'],
    [{ ...bom, dataInterna: '2026-12-11' }, 'Data interna: não pode passar do prazo fatal (10/12/2026).'],
    [{ ...bom, inicio: 'ontem' }, 'Início: data inválida.'], [{ ...bom, publicacaoId: 'x1' }, 'Publicação: identificador inválido.'], [{ ...bom, auto: 'talvez' }, 'Automático: valor inválido.'],
    [{ ...bom, advogadoId: ADM }, 'Advogado: escolha um advogado ativo.'], [{ ...bom, advogadoId: 910 }, 'Advogado: escolha um advogado ativo.'], [{ ...bom, advogadoId: 12345 }, 'Advogado: escolha um advogado ativo.'],
    [{ ...bom, advogadoId: 'Beatriz' }, 'Advogado: escolha um advogado ativo.'], [{ ...bom, casoId: semAdvogado }, 'Advogado: escolha um advogado ativo.'],
  ];
  for (const [dados, mensagem] of ruins) await c.recusa(() => S.prazos.criar(c.coord, dados), 400, mensagem);
  assert.equal(c.db.get('SELECT COUNT(*) AS n FROM prazos').n, 0);
  assert.equal(c.f.tarefas.size, 0);
});

test('prazos.criar com o Bitrix24 falhando: sem ler o caso nada é gravado; a tarefa e a cópia são complementos', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso();
  const bom = { casoId: caso, tipo: 'Réplica', dataInterna: '2026-12-07', dataFatal: '2026-12-10' };
  assert.equal(c.coord.bx, c.f.bx, 'o ctx usa o mesmo cliente do Bitrix24 de mentira');
  for (const metodo of ['crm.deal.get', 'crm.contact.list', 'crm.company.get', 'crm.deal.userfield.list', 'crm.status.list']) {
    await c.falhar(metodo);
    await c.recusa(() => S.prazos.criar(c.coord, bom), 502, FORA);
  }
  c.limparAvisos();

  c.f.falhar('tasks.task.add');
  const semTarefa = await S.prazos.criar(c.coord, bom);
  parte(c.prazo(semTarefa), { status: 'aberto', tarefa_id: null });
  assert.equal(c.f.tarefas.size, 0);
  c.avisou(`serviços: a tarefa-espelho do prazo ${semTarefa} não foi criada`);
  assert.equal(c.comentariosDe(caso).length, 1, 'a cópia do histórico foi gravada mesmo sem a tarefa');

  c.f.falhar('crm.timeline.comment.add');
  const semCopia = await S.prazos.criar(c.coord, bom);
  assert.ok(c.f.tarefas.get(c.prazo(semCopia).tarefa_id));
  assert.deepEqual(c.eventos(caso).map((e) => e.prazo_id), [semTarefa, semCopia], 'o evento que vale está no banco');
  assert.equal(c.comentariosDe(caso).length, 1);
  c.avisou('serviços: a cópia do evento');
});

test('prazos.listar e prazos.obter: situação de hoje, dias úteis, ordem, filtros e o que cada perfil vê', async (t) => {
  const c = await cena(t);
  const atrasado = c.prazoNoBanco({ data_interna: '2026-12-01', data_fatal: '2026-12-04' });
  const hojeP3 = c.prazoNoBanco({ data_interna: HOJE, prioridade: 'P3' });                     // sem fatal: os dias úteis contam até a data interna
  const hojeP1 = c.prazoNoBanco({ data_interna: HOJE, data_fatal: '2026-12-28', prioridade: 'P1', caso_id: 2 });
  const futuro = c.prazoNoBanco({ data_interna: '2026-12-07', advogado_id: '907', advogado_nome: 'Dra. Renata Moura' });
  const comSupervisor = c.prazoNoBanco({ data_interna: '2026-11-30', data_fatal: '2026-11-30', status: 'com_supervisor' });
  const cumprido = c.prazoNoBanco({ data_interna: '2026-11-27', status: 'cumprido', cumprido_em: '2026-11-27T15:00:00.000Z' });
  const cancelado = c.prazoNoBanco({ data_interna: '2026-12-02', status: 'cancelado', advogado_id: '907', advogado_nome: 'Dra. Renata Moura' });
  const semData = c.prazoNoBanco({ data_interna: null });
  const antes = c.foto();

  const resumo = (l) => l.map((p) => [p.id, p.situacao, p.diasUteis]);
  const ids = (l) => l.map((p) => p.id);
  // pela data interna, depois a prioridade, depois o id; sem data fica no fim
  assert.deepEqual(resumo(S.prazos.listar(c.coord)), [
    [cumprido, 'cumprido', -4], [comSupervisor, 'com_supervisor', -3], [atrasado, 'atrasado', 1], [cancelado, 'cancelado', -1],
    [hojeP1, 'hoje', 16], [hojeP3, 'hoje', 0], [futuro, 'futuro', 2], [semData, 'futuro', null],
  ]);
  for (const filtros of [undefined, null, {}]) assert.equal(S.prazos.listar(c.diretor, filtros).length, 8);
  parte(S.prazos.listar(c.coord)[2], { id: atrasado, tipo: 'Réplica', nivel: 'N2', advogado_id: '905', data_interna: '2026-12-01', data_fatal: '2026-12-04', status: 'aberto' });

  assert.deepEqual(ids(S.prazos.listar(c.coord, { advogadoId: RENATA })), [cancelado, futuro]);
  assert.deepEqual(ids(S.prazos.listar(c.coord, { advogadoId: '907', status: 'aberto' })), [futuro]);
  assert.deepEqual(ids(S.prazos.listar(c.coord, { status: 'aberto' })), [atrasado, hojeP1, hojeP3, futuro, semData]);
  assert.deepEqual(ids(S.prazos.listar(c.coord, { status: ['cumprido', 'cancelado', 'cumprido'] })), [cumprido, cancelado]);
  assert.deepEqual(S.prazos.listar(c.coord, { status: [] }), [], 'lista de status vazia: nada casa');
  assert.deepEqual(ids(S.prazos.listar(c.coord, { de: '2026-12-01', ate: HOJE })), [atrasado, cancelado, hojeP1, hojeP3]);
  assert.deepEqual(ids(S.prazos.listar(c.coord, { de: '2026-12-04' })), [futuro]);
  assert.deepEqual(ids(S.prazos.listar(c.coord, { ate: '2026-11-30' })), [cumprido, comSupervisor]);
  assert.deepEqual(ids(S.prazos.listar(c.coord, { casoId: 2 })), [hojeP1]);
  assert.deepEqual(ids(S.prazos.listar(c.coord, { casoId: '2', advogadoId: RENATA })), []);
  assert.deepEqual(ids(S.prazos.listar(c.coord, { advogadoId: '', status: null, de: '', ate: null, casoId: 0 })), ids(S.prazos.listar(c.coord)), 'filtro vazio é filtro não informado');

  // o advogado só vê os dele, qualquer que seja o filtro; quem só consulta vê todos os dos funis que o perfil tem: a coordenação
  // administrativa, os dois; o comercial, só o trabalhista — e estes são todos de Indicações
  assert.deepEqual(ids(S.prazos.listar(c.bia)), [cumprido, comSupervisor, atrasado, hojeP1, hojeP3, semData]);
  assert.deepEqual(ids(S.prazos.listar(c.bia, { advogadoId: RENATA })), [cumprido, comSupervisor, atrasado, hojeP1, hojeP3, semData]);
  assert.deepEqual(ids(S.prazos.listar(c.renata, { status: ['aberto', 'cancelado'] })), [cancelado, futuro]);
  assert.equal(S.prazos.listar(c.adm).length, 8);
  assert.deepEqual(S.prazos.listar(c.comercial), [], 'o comercial não tem o módulo de Indicações');

  parte(S.prazos.obter(c.coord, atrasado), { id: atrasado, situacao: 'atrasado', diasUteis: 1, tipo: 'Réplica', advogado_nome: 'Dra. Beatriz Lopes', criado_por: 'teste' });
  parte(S.prazos.obter(c.bia, String(hojeP1)), { id: hojeP1, situacao: 'hoje', diasUteis: 16 });
  parte(S.prazos.obter(c.renata, futuro), { id: futuro, situacao: 'futuro', diasUteis: 2 });
  parte(S.prazos.obter(c.adm, cancelado), { id: cancelado, situacao: 'cancelado' });
  await c.recusa(() => S.prazos.obter(c.comercial, cancelado), 404, 'Prazo não encontrado.');
  assert.deepEqual(c.foto(), antes, 'ler não grava');

  await c.recusa(() => S.prazos.listar(c.fin), 403, SEM_ACESSO);
  await c.recusa(() => S.prazos.obter(c.fin, atrasado), 403, SEM_ACESSO);
  await c.recusa(() => S.prazos.obter(c.bia, futuro), 404, 'Prazo não encontrado.');          // é da Dra. Renata
  await c.recusa(() => S.prazos.obter(c.renata, atrasado), 404, 'Prazo não encontrado.');
  for (const id of [9999, 'abc', undefined, null, 0, -1, '1; DROP TABLE prazos']) await c.recusa(() => S.prazos.obter(c.coord, id), 404, 'Prazo não encontrado.');
  for (const [filtros, mensagem] of [
    ['abertos', 'Filtro inválido.'], [['aberto'], 'Filtro inválido.'], [7, 'Filtro inválido.'],
    [{ status: 'vencido' }, 'Status: escolha uma das opções.'], [{ status: ['aberto', 'x'] }, 'Status: escolha uma das opções.'], [{ status: 5 }, 'Status: filtro inválido.'],
    [{ de: '01/12/2026' }, 'De: data inválida.'], [{ ate: '2026-02-30' }, 'Até: data inválida.'], [{ de: '2026-12-05', ate: '2026-12-01' }, 'Período: a data inicial é depois da final.'],
    [{ advogadoId: 'bia' }, 'Advogado: identificador inválido.'], [{ casoId: -1 }, 'Caso: identificador inválido.'],
  ]) await c.recusa(() => S.prazos.listar(c.coord, filtros), 400, mensagem);
  // nome de filtro errado é engano de quem programa: calado, devolveria os prazos de todo mundo
  await c.recusa(() => S.prazos.listar(c.coord, { responsavel: 905 }), undefined, /prazos\.listar: filtro desconhecido "responsavel"/);

  // a situação é a de hoje: amanhã, o prazo de hoje está atrasado
  c.irPara('2026-12-04T13:00:00.000Z');
  parte(S.prazos.obter(c.coord, hojeP1), { situacao: 'atrasado', diasUteis: 15 });
  parte(S.prazos.obter(c.coord, hojeP3), { situacao: 'atrasado', diasUteis: -1 });
});

// O "ver" de prazos do comercial (página 25) é o alcance dos funis que ele tem: o trabalhista. Indicações ele não tem (seção 7 do
// contrato: nem as pastas), e o prazo não pode ser o caminho até o cliente, o processo e a parceira de um caso de lá.
test('prazos.listar e prazos.obter: o "ver" de prazos vale nos funis cujo módulo o perfil tem — o comercial não vê os de Indicações', async (t) => {
  const c = await cena(t);
  const ind = c.novoCaso(), trab = c.novoCaso({ funil: 'Trabalhista', empresa: null, cliente: 'Marcos A. Silva', campos: { COMERCIAL: String(COMERCIAL) } });
  const deIndicacoes = c.prazoNoBanco({ caso_id: ind, funil: 'Indicações', cliente: 'Ana Paula Ribeiro', processo: '5001234-59.2026.8.21.0001', parceira: 'Revisa Mais Consultoria' });
  const trabalhista = c.prazoNoBanco({ caso_id: trab, funil: 'Trabalhista', cliente: 'Marcos A. Silva', tipo: 'Manifestação', nivel: 'N3' });
  const daRenata = c.prazoNoBanco({ caso_id: trab, funil: 'Trabalhista', cliente: 'Marcos A. Silva', advogado_id: '907', advogado_nome: 'Dra. Renata Moura', status: 'cumprido', cumprido_em: AGORA });
  // linha sem o funil (gravada antes dele, ou à mão): vale como Indicações, que é o funil que o comercial não tem
  const semFunil = c.prazoNoBanco({ caso_id: ind, funil: null }), funilVazio = c.prazoNoBanco({ caso_id: ind, funil: '' });
  const antes = c.foto();
  const ids = (l) => l.map((p) => p.id).sort((a, b) => a - b);
  const todos = [deIndicacoes, trabalhista, daRenata, semFunil, funilVazio];

  // o comercial lê os prazos do funil trabalhista, de qualquer advogado; os de Indicações, para ele, não existem — nem por filtro
  assert.deepEqual(ids(S.prazos.listar(c.comercial)), [trabalhista, daRenata]);
  assert.deepEqual(ids(S.prazos.listar(c.comercial, { advogadoId: BEATRIZ, status: ['aberto', 'com_supervisor'], de: '2026-12-01', ate: '2026-12-31' })), [trabalhista]);
  assert.deepEqual(S.prazos.listar(c.comercial, { casoId: ind }), []);
  assert.deepEqual(ids(S.prazos.listar(c.comercial, { casoId: trab, status: 'cumprido' })), [daRenata]);
  parte(S.prazos.obter(c.comercial, trabalhista), { id: trabalhista, funil: 'Trabalhista', cliente: 'Marcos A. Silva', situacao: 'futuro' });
  parte(await S.prazos.ciencia(c.comercial, trabalhista), { id: trabalhista, ciencia_em: null }, 'quem só lê abre o prazo sem dar ciência');
  for (const id of [deIndicacoes, semFunil, funilVazio]) {
    await c.recusa(() => S.prazos.obter(c.comercial, id), 404, 'Prazo não encontrado.');
    await c.recusa(() => S.prazos.ciencia(c.comercial, id), 404, 'Prazo não encontrado.');
  }

  // quem tem os dois módulos continua vendo como antes: diretoria, coordenações, a advogada (os dela, nos dois funis) e a automação
  for (const quem of [c.diretor, c.coord, c.adm, c.sistema]) assert.deepEqual(ids(S.prazos.listar(quem)), todos);
  assert.deepEqual(ids(S.prazos.listar(c.bia)), [deIndicacoes, trabalhista, semFunil, funilVazio]);
  assert.deepEqual(ids(S.prazos.listar(c.renata)), [daRenata]);
  for (const id of [deIndicacoes, semFunil, funilVazio]) parte(S.prazos.obter(c.adm, id), { id });
  parte(S.prazos.obter(c.bia, deIndicacoes), { id: deIndicacoes, funil: 'Indicações' });
  await c.recusa(() => S.prazos.obter(c.renata, trabalhista), 404, 'Prazo não encontrado.');
  await c.recusa(() => S.prazos.listar(c.fin), 403, SEM_ACESSO);
  assert.deepEqual(c.foto(), antes, 'ler não grava');
});

// Ponta a ponta: as rotas das telas de prazos (crm/modulos/prazo.js e prazos.js) começam por D.prazos.obter ou D.prazos.listar,
// e é o domínio que fecha o caso de Indicações para o comercial — nenhuma delas confere o funil por conta própria.
test('pelas telas de prazos, o comercial não chega ao caso de Indicações: nem o prazo aberto, o documento e o pacote, nem o painel, o selo e a agenda (.ics)', async (t) => {
  const a = await montar({ modulos: ['prazo', 'prazos'], relogio: () => new Date(AGORA) });
  t.after(() => a.fechar());
  const RM = a.empresas['Revisa Mais Consultoria'];
  const ana = a.f.contato({ nome: 'Ana Paula Ribeiro', cpf: '529.982.247-25' }), marcos = a.f.contato({ nome: 'Marcos A. Silva', cpf: '111.444.777-35' });
  const ind = a.f.novo('Indicações', 'Protocolada · processo ativo', { TITLE: 'Ana Paula Ribeiro — caso 1', CONTACT_ID: ana, COMPANY_ID: RM, NUMERO: 'SOL-2026-0101', TESE: 'Revisão de veículos', ADVOGADO: '905' });
  const trab = a.f.novo('Trabalhista', 'Protocolada · processo ativo', { TITLE: 'Marcos A. Silva — caso 2', CONTACT_ID: marcos, NUMERO: 'TRB-2026-0102', ADVOGADO: '905', COMERCIAL: '906' });
  const prazo = (casoId, o) => a.db.ins('prazos', { caso_id: casoId, tipo: 'Réplica', nivel: 'N2', prioridade: 'P2', auto: 0, advogado_id: '905', advogado_nome: 'Dra. Beatriz Lopes',
    inicio: '2026-11-25', data_interna: HOJE, data_fatal: '2026-12-10', status: 'aberto', criado_por: 'teste', criado_em: AGORA, ...o });
  const pInd = prazo(ind, { funil: 'Indicações', cliente: 'Ana Paula Ribeiro', processo: '5001234-59.2026.8.21.0001', parceira: 'Revisa Mais Consultoria', tese: 'Revisão de veículos' });
  const pTrab = prazo(trab, { funil: 'Trabalhista', cliente: 'Marcos A. Silva', processo: '', parceira: '', tese: 'Reclamação trabalhista', tipo: 'Manifestação', nivel: 'N3' });
  // a advogada guarda a contestação do banco na pasta do caso de Indicações, pela tela do prazo
  const up = await a.post('/api/prazo/documento', { id: pInd, categoria: 'Juízo e decisões', arquivo: { nome: 'Contestação do banco.pdf', base64: PDF } }, { usuario: BEATRIZ });
  assert.equal(up.status, 200, JSON.stringify(up.corpo));
  const arquivo = up.corpo.arquivo.id, lucia = { usuario: COMERCIAL }, patricia = { usuario: ADM };
  const VAZA = ['Ana Paula', '529.982.247-25', '***.982.247-**', '5001234-59.2026.8.21.0001', 'Revisa Mais', 'Contestação do banco'];
  const semVazar = (r, onde) => { const texto = r.bytes.toString('utf8'); for (const v of VAZA) assert.ok(!texto.includes(v), `${onde} levou "${v}" ao comercial`); };

  for (const caminho of [`/api/prazo/abrir?id=${pInd}`, `/api/prazo/arquivo?id=${pInd}&arquivo=${arquivo}`, `/api/prazo/pacote?id=${pInd}`]) {
    const r = await a.get(caminho, lucia);
    assert.equal(r.status, 404, `${caminho}: ${r.status} ${r.cabecalhos['content-type']} ${r.bytes.length} bytes`);
    assert.deepEqual(r.corpo, { erro: 'Prazo não encontrado.' }, caminho);
  }
  const painel = await a.get('/api/prazos/painel', lucia);
  assert.equal(painel.status, 200, JSON.stringify(painel.corpo).slice(0, 300));
  assert.deepEqual(painel.corpo.prazos.map((p) => p.id), [pTrab], 'o painel do comercial traz só o prazo trabalhista');
  assert.deepEqual([painel.corpo.indicadores.hoje, painel.corpo.indicadores.semana], [1, 1]);
  semVazar(painel, 'o painel');
  assert.equal((await a.get('/api/selos', lucia)).corpo.prazos, 1, 'o selo conta só o prazo trabalhista');
  const ics = await a.get('/api/prazos/agenda-ics', lucia);
  assert.equal(ics.status, 200);
  assert.ok(ics.bytes.toString('utf8').replace(/\r\n[ \t]/g, '').includes('SUMMARY:Prazo: Manifestação · Marcos A. Silva (P2)'), 'a agenda leva o prazo trabalhista');
  semVazar(ics, 'a agenda (.ics)');
  // o prazo trabalhista continua abrindo para ele, com o caso
  const aberto = await a.get(`/api/prazo/abrir?id=${pTrab}`, lucia);
  assert.equal(aberto.status, 200, JSON.stringify(aberto.corpo).slice(0, 300));
  assert.equal(aberto.corpo.caso.id, trab);

  // a coordenação administrativa, que tem Indicações (só lê), continua abrindo o prazo, o documento e o painel do caso de lá
  const r = await a.get(`/api/prazo/abrir?id=${pInd}`, patricia);
  assert.equal(r.status, 200, JSON.stringify(r.corpo).slice(0, 300));
  assert.deepEqual([r.corpo.caso.id, r.corpo.caso.cliente, r.corpo.documentos.total], [ind, 'Ana Paula Ribeiro', 1]);
  assert.equal((await a.get(`/api/prazo/arquivo?id=${pInd}&arquivo=${arquivo}`, patricia)).status, 200);
  assert.deepEqual((await a.get('/api/prazos/painel', patricia)).corpo.prazos.map((p) => p.id).sort((x, y) => x - y), [pInd, pTrab]);
  assert.equal((await a.get('/api/selos', patricia)).corpo.prazos, 2);
});

test('prazos.ciencia: só o advogado responsável dá ciência, e uma vez só', async (t) => {
  const c = await cena(t);
  const { caso, id } = await c.novoPrazo();
  // o coordenador e a coordenação administrativa abrem o prazo: veem, mas não dão ciência pelo advogado
  let antes = c.foto();
  parte(await S.prazos.ciencia(c.coord, id), { id, ciencia_em: null, situacao: 'futuro', diasUteis: 5 });
  parte(await S.prazos.ciencia(c.adm, id), { id, ciencia_em: null });
  parte(await S.prazos.ciencia(c.diretor, String(id)), { id, ciencia_em: null });
  assert.deepEqual(c.foto(), antes);

  c.avancar(5 * MIN);
  const quando = '2026-12-03T13:05:00.000Z';
  parte(await S.prazos.ciencia(c.bia, id), { id, ciencia_em: quando, situacao: 'futuro', diasUteis: 5, status: 'aberto' });
  assert.equal(c.prazo(id).ciencia_em, quando);
  assert.deepEqual(c.eventos(caso).slice(1), [{ caso_id: caso, prazo_id: id, quando, quem_id: '905', quem_nome: 'Dra. Beatriz Lopes', tipo: 'prazo', titulo: 'Ciência do prazo', texto: 'Réplica: ciência registrada' }]);
  assert.deepEqual(c.auditoria('prazos.ciencia'), [{ quem_id: '905', quem_nome: 'Dra. Beatriz Lopes', acao: 'prazos.ciencia', alvo: `prazo:${id}`, detalhe: null }]);
  assert.equal(c.comentariosDe(caso)[1], `${INTERNA} Ciência do prazo\nRéplica: ciência registrada\n— Dra. Beatriz Lopes`);

  // abrir de novo não grava de novo
  c.avancar(5 * MIN);
  antes = c.foto();
  assert.equal((await S.prazos.ciencia(c.bia, id)).ciencia_em, quando);
  assert.deepEqual(c.foto(), antes);
  c.semAvisos();

  await c.recusa(() => S.prazos.ciencia(c.renata, id), 404, 'Prazo não encontrado.');
  await c.recusa(() => S.prazos.ciencia(c.fin, id), 403, SEM_ACESSO);
  await c.recusa(() => S.prazos.ciencia(c.bia, 9999), 404, 'Prazo não encontrado.');

  // prazo que já acabou sem ciência: não há o que registrar
  for (const status of ['cumprido', 'cancelado']) {
    const fechado = c.prazoNoBanco({ status, caso_id: caso });
    antes = c.foto();
    parte(await S.prazos.ciencia(c.bia, fechado), { id: fechado, ciencia_em: null, situacao: status });
    assert.deepEqual(c.foto(), antes);
  }
  // com a peça no supervisor o prazo ainda está em curso; e a cópia que falha não desfaz a ciência
  const comSupervisor = c.prazoNoBanco({ status: 'com_supervisor', caso_id: caso });
  c.f.falhar('crm.timeline.comment.add');
  assert.equal((await S.prazos.ciencia(c.bia, comSupervisor)).ciencia_em, '2026-12-03T13:10:00.000Z');
  assert.equal(c.eventos(caso).at(-1).titulo, 'Ciência do prazo');
  c.avisou('serviços: a cópia do evento');
});

test('prazos.reagendar muda a data interna, de hoje até o prazo fatal, e leva a nova data à tarefa', async (t) => {
  const c = await cena(t);
  const { caso, id } = await c.novoPrazo();
  const tarefa = c.prazo(id).tarefa_id;
  c.avancar(MIN);
  const r = await S.prazos.reagendar(c.bia, id, { data: '2026-12-09', motivo: 'Aguardando documento do cliente' });
  parte(r, { id, data_interna: '2026-12-09', data_fatal: '2026-12-10', reagendamentos: 1, status: 'aberto', situacao: 'futuro', diasUteis: 5, tarefa_id: tarefa });
  parte(c.prazo(id), { data_interna: '2026-12-09', reagendamentos: 1 });
  assert.equal(c.f.tarefas.get(tarefa).deadline, '2026-12-09T18:00:00-03:00');
  assert.equal(c.f.tarefas.size, 1);
  const texto = 'Réplica: de 07/12/2026 para 09/12/2026 · motivo: Aguardando documento do cliente';
  assert.deepEqual(c.eventos(caso).slice(1), [{ caso_id: caso, prazo_id: id, quando: '2026-12-03T13:01:00.000Z', quem_id: '905', quem_nome: 'Dra. Beatriz Lopes', tipo: 'prazo', titulo: 'Reagendamento', texto }]);
  assert.deepEqual(c.auditoria('prazos.reagendar'), [{ quem_id: '905', quem_nome: 'Dra. Beatriz Lopes', acao: 'prazos.reagendar', alvo: `prazo:${id}`,
    detalhe: { de: '2026-12-07', para: '2026-12-09', motivo: 'Aguardando documento do cliente' } }]);
  assert.equal(c.comentariosDe(caso)[1], `${INTERNA} Reagendamento\n${texto}\n— Dra. Beatriz Lopes`);

  // o coordenador reagenda o prazo de qualquer advogado; para hoje e para o próprio dia fatal pode
  parte(await S.prazos.reagendar(c.coord, id, { data: HOJE, motivo: '  Antecipado a pedido\r\ndo cliente  ' }), { data_interna: HOJE, reagendamentos: 2, situacao: 'hoje' });
  assert.equal(c.eventos(caso).at(-1).texto, 'Réplica: de 09/12/2026 para 03/12/2026 · motivo: Antecipado a pedido\ndo cliente');
  parte(await S.prazos.reagendar(c.diretor, id, { data: '2026-12-10', motivo: 'Volta para o último dia' }), { data_interna: '2026-12-10', reagendamentos: 3 });
  assert.equal(c.f.tarefas.get(tarefa).deadline, '2026-12-10T18:00:00-03:00');
  // sem prazo fatal não há teto
  const semFatal = (await c.novoPrazo({ caso, dados: { dataFatal: undefined } })).id;
  parte(await S.prazos.reagendar(c.bia, semFatal, { data: '2027-03-01', motivo: 'Audiência redesignada pelo juízo' }), { data_interna: '2027-03-01', data_fatal: null, reagendamentos: 1 });
  c.semAvisos();
});

test('prazos.reagendar recusa perfil, dono, estado e entrada inválida sem gravar nada; a tarefa é complemento', async (t) => {
  const c = await cena(t);
  const { caso, id } = await c.novoPrazo();
  const bom = { data: '2026-12-09', motivo: 'Aguardando documento do cliente' };
  for (const quem of [c.adm, c.fin, c.comercial]) await c.recusa(() => S.prazos.reagendar(quem, id, bom), 403, SEM_ACESSO);
  await c.recusa(() => S.prazos.reagendar(c.renata, id, bom), 404, 'Prazo não encontrado.');
  await c.recusa(() => S.prazos.reagendar(c.coord, 9999, bom), 404, 'Prazo não encontrado.');
  for (const [dados, mensagem] of [
    [undefined, 'Nova data: informe a data.'], ['2026-12-09', 'Nova data: informe a data.'], [{ ...bom, data: '' }, 'Nova data: informe a data.'],
    [{ ...bom, data: '09/12/2026' }, 'Nova data: data inválida.'], [{ ...bom, data: '2026-02-30' }, 'Nova data: data inválida.'], [{ ...bom, data: 20261209 }, 'Nova data: data inválida.'],
    [{ ...bom, data: '2026-12-02' }, 'Nova data: não pode ser antes de hoje.'], [{ ...bom, data: '2026-12-11' }, 'Nova data: não pode passar do prazo fatal (10/12/2026).'],
    [{ ...bom, data: '2026-12-07' }, 'Nova data: é a data que o prazo já tem.'],
    [{ ...bom, motivo: undefined }, 'Motivo: preencha.'], [{ ...bom, motivo: '   \n ' }, 'Motivo: preencha.'], [{ ...bom, motivo: 'Curto' }, 'Motivo: escreva pelo menos 10 caracteres.'],
    [{ ...bom, motivo: 'x'.repeat(501) }, 'Motivo: no máximo 500 caracteres.'], [{ ...bom, motivo: 123456789012 }, 'Motivo: texto inválido.'], [{ ...bom, motivo: ['Aguardando documento'] }, 'Motivo: texto inválido.'],
  ]) await c.recusa(() => S.prazos.reagendar(c.bia, id, dados), 400, mensagem);
  const comSupervisor = c.prazoNoBanco({ status: 'com_supervisor', caso_id: caso }), cumprido = c.prazoNoBanco({ status: 'cumprido', caso_id: caso }), cancelado = c.prazoNoBanco({ status: 'cancelado', caso_id: caso });
  await c.recusa(() => S.prazos.reagendar(c.bia, comSupervisor, bom), 409, 'A peça deste prazo está com o supervisor: aguarde a devolução.');
  await c.recusa(() => S.prazos.reagendar(c.bia, cumprido, bom), 409, 'Este prazo já foi cumprido ou cancelado.');
  await c.recusa(() => S.prazos.reagendar(c.coord, cancelado, bom), 409, 'Este prazo já foi cumprido ou cancelado.');
  c.semAvisos();

  // o Bitrix24 falha ao mudar a tarefa: o reagendamento vale e a falha vai para o console.error
  const tarefa = c.prazo(id).tarefa_id;
  c.f.falhar('tasks.task.update');
  parte(await S.prazos.reagendar(c.bia, id, bom), { data_interna: '2026-12-09', reagendamentos: 1 });
  assert.equal(c.f.tarefas.get(tarefa).deadline, '2026-12-07T18:00:00-03:00', 'a tarefa ficou com a data antiga');
  c.avisou(`serviços: a tarefa-espelho do prazo ${id} não foi atualizada`);
  // a tarefa que sumiu do Bitrix24 é refeita com os dados de agora
  c.f.tarefas.delete(tarefa);
  parte(await S.prazos.reagendar(c.bia, id, { data: '2026-12-08', motivo: 'Cliente antecipou a entrega' }), { data_interna: '2026-12-08', reagendamentos: 2 });
  const nova = c.prazo(id).tarefa_id;
  assert.notEqual(nova, tarefa);
  parte(c.f.tarefas.get(nova), { title: 'Réplica · Ana Paula Ribeiro', responsibleId: '905', deadline: '2026-12-08T18:00:00-03:00', ufCrmTask: [`D_${caso}`], status: '2' });
  // e o prazo que nasceu sem tarefa ganha a dele no primeiro reagendamento
  c.f.falhar('tasks.task.add');
  const semTarefa = (await c.novoPrazo({ caso })).id;
  assert.equal(c.prazo(semTarefa).tarefa_id, null);
  await S.prazos.reagendar(c.coord, semTarefa, bom);
  parte(c.f.tarefas.get(c.prazo(semTarefa).tarefa_id), { deadline: '2026-12-09T18:00:00-03:00', responsibleId: '905' });
  // a cópia que falha não desfaz o reagendamento
  c.f.falhar('crm.timeline.comment.add');
  parte(await S.prazos.reagendar(c.coord, semTarefa, { data: '2026-12-10', motivo: 'Cópia do histórico vai falhar' }), { data_interna: '2026-12-10', reagendamentos: 2 });
});

test('prazos.cumprir com o comprovante: PDF na pasta do caso, prazo cumprido, tarefa concluída e tempo-padrão', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso({ numero: 'SOL-2026-0101' });
  const { id } = await c.novoPrazo({ caso });
  const tarefa = c.prazo(id).tarefa_id;
  c.avancar(2 * MIN);
  const quando = '2026-12-03T13:02:00.000Z';
  const r = await S.prazos.cumprir(c.bia, id, { arquivo: { nome: 'comprovante protocolo.pdf', base64: PDF } });
  const p = c.prazo(id);
  parte(r, { id, status: 'cumprido', situacao: 'cumprido', cumprido_em: quando, protocolo_nome: 'comprovante protocolo.pdf', sem_protocolo: null, diasUteis: 5 });
  parte(p, { status: 'cumprido', cumprido_em: quando, protocolo_nome: 'comprovante protocolo.pdf', sem_protocolo: null, minutos: null });
  // o arquivo, onde o Bitrix24 o guardou: Clientes/<CPF> - <Nome>/<número>/Protocolos
  assert.equal(c.caminho(p.protocolo_arquivo), 'DEXSATA/Clientes/52998224725 - Ana Paula Ribeiro/SOL-2026-0101/Protocolos/comprovante protocolo.pdf');
  assert.deepEqual(c.f.arquivos.get(p.protocolo_arquivo).bytes, PDF_BYTES);
  // a pasta do caso fica no negócio, como o Bitrix24 guarda um campo inteiro
  const pastaDoCaso = Number(c.f.arquivos.get(p.protocolo_arquivo).PARENT_ID);
  assert.equal(c.guardado(caso)[dx('PASTA')], String(c.f.pastas.get(pastaDoCaso).PARENT_ID));
  assert.equal(c.f.tarefas.get(tarefa).status, '5', 'a tarefa-espelho foi concluída');
  // sem tempo lançado, entra o tempo-padrão do nível (N2 = 90 min) para o advogado do prazo
  assert.deepEqual(c.tempos(), [{ usuario_id: '905', data: HOJE, categoria: 'peca', prazo_id: id, minutos: 90 }]);
  assert.deepEqual(c.eventos(caso).slice(1), [{ caso_id: caso, prazo_id: id, quando, quem_id: '905', quem_nome: 'Dra. Beatriz Lopes', tipo: 'prazo', titulo: 'Prazo cumprido com protocolo', texto: 'Réplica: comprovante protocolo.pdf anexado' }]);
  assert.deepEqual(c.auditoria('prazos.cumprir'), [{ quem_id: '905', quem_nome: 'Dra. Beatriz Lopes', acao: 'prazos.cumprir', alvo: `prazo:${id}`, detalhe: { protocolo: p.protocolo_arquivo, nome: 'comprovante protocolo.pdf' } }]);
  assert.equal(c.comentariosDe(caso)[1], `${INTERNA} Prazo cumprido com protocolo\nRéplica: comprovante protocolo.pdf anexado\n— Dra. Beatriz Lopes`);
  assert.deepEqual(await c.observacoes(caso), []);
  c.semAvisos();

  // o segundo comprovante do mesmo caso vai para a mesma pasta; nome repetido ganha número
  const outro = (await c.novoPrazo({ caso, dados: { tipo: 'Recurso especial' } })).id;
  await S.prazos.cumprir(c.coord, outro, { arquivo: { nome: 'comprovante protocolo.pdf', base64: PDF } });
  assert.equal(c.caminho(c.prazo(outro).protocolo_arquivo), 'DEXSATA/Clientes/52998224725 - Ana Paula Ribeiro/SOL-2026-0101/Protocolos/comprovante protocolo (1).pdf');
  assert.deepEqual(c.tempos()[1], { usuario_id: '905', data: HOJE, categoria: 'peca', prazo_id: outro, minutos: 120 });   // N1; conta para o advogado do prazo, não para quem cumpriu
  assert.equal(c.eventos(caso).at(-1).quem_nome, 'Carlos Mendes');
  // cumprido não se cumpre de novo
  await c.recusa(() => S.prazos.cumprir(c.bia, id, { semProtocolo: 'Tentativa de cumprir duas vezes' }), 409, 'Este prazo já foi cumprido ou cancelado.');
});

test('prazos.cumprir sem protocolo exige a justificativa; com tempo real lançado não entra o tempo-padrão', async (t) => {
  const c = await cena(t);
  const { caso, id } = await c.novoPrazo({ dados: { tipo: 'Audiência' } });
  S.tempo.registrar(c.bia, { categoria: 'peca', prazoId: id, minutos: 75 });
  const r = await S.prazos.cumprir(c.bia, id, { semProtocolo: 'Audiência realizada; não há peça a protocolar' });
  parte(r, { status: 'cumprido', cumprido_em: AGORA, protocolo_arquivo: null, protocolo_nome: null, sem_protocolo: 'Audiência realizada; não há peça a protocolar', minutos: 75 });
  assert.deepEqual(c.tempos(), [{ usuario_id: '905', data: HOJE, categoria: 'peca', prazo_id: id, minutos: 75 }]);
  assert.equal(c.f.arquivos.size, 0);
  assert.equal(c.guardado(caso)[dx('PASTA')] || '', '', 'sem comprovante, nenhuma pasta é criada');
  parte(c.eventos(caso).at(-1), { tipo: 'prazo', titulo: 'Prazo cumprido sem protocolo', texto: 'Audiência: Audiência realizada; não há peça a protocolar' });
  assert.deepEqual(c.auditoria('prazos.cumprir')[0].detalhe, { semProtocolo: 'Audiência realizada; não há peça a protocolar' });
  assert.equal(c.f.tarefas.get(c.prazo(id).tarefa_id).status, '5');
  c.semAvisos();

  // o caso saiu do Bitrix24: com comprovante não há onde guardar (409); sem protocolo o prazo fecha do mesmo jeito
  const orfao = (await c.novoPrazo()).id, casoDoOrfao = c.prazo(orfao).caso_id;
  c.f.negocios.delete(casoDoOrfao);
  await c.recusa(() => S.prazos.cumprir(c.bia, orfao, { arquivo: { nome: 'comprovante.pdf', base64: PDF } }), 409, 'O caso deste prazo não está mais no Bitrix24');
  parte(await S.prazos.cumprir(c.bia, orfao, { semProtocolo: 'Caso encerrado no Bitrix24 antes do protocolo' }), { status: 'cumprido' });
  c.avisou('serviços: a cópia do evento');
});

test('prazos.cumprir recusa perfil, dono, estado e entrada inválida sem gravar nada', async (t) => {
  const c = await cena(t);
  const { caso, id } = await c.novoPrazo();
  const arquivo = { nome: 'comprovante.pdf', base64: PDF }, justificativa = 'Não exige protocolo neste caso';
  for (const quem of [c.adm, c.fin, c.comercial]) await c.recusa(() => S.prazos.cumprir(quem, id, { semProtocolo: justificativa }), 403, SEM_ACESSO);
  await c.recusa(() => S.prazos.cumprir(c.renata, id, { arquivo }), 404, 'Prazo não encontrado.');
  await c.recusa(() => S.prazos.cumprir(c.coord, 9999, { arquivo }), 404, 'Prazo não encontrado.');
  for (const [dados, mensagem] of [
    [undefined, 'Anexe o comprovante de protocolo (PDF) ou marque que o prazo não exige protocolo e justifique.'], [{}, 'Anexe o comprovante de protocolo (PDF) ou marque'],
    [{ arquivo: null, semProtocolo: '' }, 'Anexe o comprovante de protocolo (PDF) ou marque'], [{ arquivo, semProtocolo: justificativa }, 'Anexe o comprovante de protocolo ou justifique a falta dele: um ou outro.'],
    [{ arquivo: 'comprovante.pdf' }, 'Envie o documento em PDF.'], [{ arquivo: [arquivo] }, 'Envie o documento em PDF.'], [{ arquivo: { nome: 'comprovante.docx', base64: DOCX } }, 'Envie o documento em PDF.'],
    [{ arquivo: { nome: 'comprovante.pdf', base64: DOCX } }, 'O arquivo não é um PDF válido.'], [{ arquivo: { nome: 'comprovante.pdf' } }, /PDF|arquivo/],
    [{ semProtocolo: 'Curta' }, 'Justificativa: escreva pelo menos 10 caracteres.'], [{ semProtocolo: 'x'.repeat(1001) }, 'Justificativa: no máximo 1000 caracteres.'],
    [{ semProtocolo: true }, 'Justificativa: texto inválido.'], [{ semProtocolo: '          ' }, 'Justificativa: preencha.'],
  ]) await c.recusa(() => S.prazos.cumprir(c.bia, id, dados), 400, mensagem);
  const comSupervisor = c.prazoNoBanco({ status: 'com_supervisor', caso_id: caso }), cancelado = c.prazoNoBanco({ status: 'cancelado', caso_id: caso });
  await c.recusa(() => S.prazos.cumprir(c.bia, comSupervisor, { arquivo }), 409, 'A peça deste prazo está com o supervisor: aguarde a devolução.');
  await c.recusa(() => S.prazos.cumprir(c.bia, cancelado, { semProtocolo: justificativa }), 409, 'Este prazo já foi cumprido ou cancelado.');
  assert.equal(c.f.arquivos.size, 0);
  assert.equal(c.chamadas('disk.folder.uploadfile'), 0, 'nada chegou a ser enviado ao Drive');
  c.semAvisos();
});

test('prazos.cumprir com o Bitrix24 falhando: sem o comprovante guardado o prazo não fecha; tarefa e cópia são complementos', async (t) => {
  const c = await cena(t);
  const { caso, id } = await c.novoPrazo();
  const arquivo = { nome: 'comprovante.pdf', base64: PDF };
  c.f.falhar('crm.deal.get');
  await c.recusa(() => S.prazos.cumprir(c.bia, id, { arquivo }), 502, FORA);
  // daqui em diante a pasta do caso pode ter sido criada antes da falha: o que não pode é o prazo fechar nem sobrar comprovante
  for (const metodo of ['crm.contact.list', 'disk.folder.getchildren', 'disk.folder.addsubfolder', 'crm.deal.update', 'disk.folder.uploadfile']) {
    c.f.falhar(metodo);
    await c.recusa(() => S.prazos.cumprir(c.bia, id, { arquivo }), 502, FORA, { sem: ['pastas', 'negocios'] });
    assert.equal(c.f.arquivos.size, 0, `${metodo}: nenhum arquivo ficou no Drive`);
    assert.equal(c.prazo(id).status, 'aberto');
  }
  c.limparAvisos();

  c.f.falhar('tasks.task.complete');
  c.f.falhar('crm.timeline.comment.add');
  parte(await S.prazos.cumprir(c.bia, id, { arquivo }), { status: 'cumprido', protocolo_nome: 'comprovante.pdf' });
  assert.equal(c.f.tarefas.get(c.prazo(id).tarefa_id).status, '2', 'a tarefa ficou aberta no Bitrix24');
  c.avisou(`serviços: a tarefa-espelho do prazo ${id} não foi concluída`);
  c.avisou('serviços: a cópia do evento');
  assert.equal(c.eventos(caso).at(-1).titulo, 'Prazo cumprido com protocolo');
  assert.equal(c.comentariosDe(caso).length, 1);

  // tarefa que já não existe no Bitrix24 não é falha: não há o que concluir
  const outro = (await c.novoPrazo({ caso })).id;
  c.f.tarefas.delete(c.prazo(outro).tarefa_id);
  c.limparAvisos();
  parte(await S.prazos.cumprir(c.bia, outro, { semProtocolo: 'Manifestação feita em audiência' }), { status: 'cumprido' });
  c.semAvisos();
});

test('prazos.cumprir: o prazo que muda durante o envio do comprovante não é cumprido, e o comprovante sai da pasta', async (t) => {
  const c = await cena(t);
  const mudou = (e) => e.status === 409 && e.message === 'O prazo mudou enquanto você trabalhava nele. Abra de novo e repita.';
  const arquivo = { nome: 'comprovante.pdf', base64: PDF };

  // o envio do arquivo está no ar quando o coordenador cancela o prazo
  const um = await c.novoPrazo();
  let tentativa = assert.rejects(S.prazos.cumprir(c.bia, um.id, { arquivo }), mudou);
  await S.prazos.cancelar(c.coord, um.id, 'Processo extinto por acordo');
  await tentativa;
  parte(c.prazo(um.id), { status: 'cancelado', cumprido_em: null, protocolo_arquivo: null, protocolo_nome: null });
  assert.equal(c.chamadas('disk.folder.uploadfile'), 1, 'o comprovante chegou a subir');
  assert.equal(c.chamadas('disk.file.markdeleted'), 1);
  assert.equal(c.f.arquivos.size, 0, 'e foi para a lixeira do Drive');
  assert.deepEqual(c.tempos(), []);
  assert.deepEqual(c.eventos(um.caso).map((e) => e.titulo), ['Prazo criado', 'Prazo cancelado']);
  assert.deepEqual(c.auditoria('prazos.').map((x) => x.acao), ['prazos.criar', 'prazos.cancelar']);

  // …ou o transfere: quem estava enviando já não é o advogado do prazo
  const dois = await c.novoPrazo();
  tentativa = assert.rejects(S.prazos.cumprir(c.bia, dois.id, { arquivo }), mudou);
  await S.prazos.transferir(c.coord, dois.id, RENATA);
  await tentativa;
  parte(c.prazo(dois.id), { status: 'aberto', advogado_id: '907', cumprido_em: null, protocolo_arquivo: null });
  assert.equal(c.f.arquivos.size, 0);
  assert.deepEqual(c.tempos(), []);

  // …ou outra pessoa o cumpre antes
  const tres = await c.novoPrazo();
  tentativa = assert.rejects(S.prazos.cumprir(c.bia, tres.id, { arquivo }), mudou);
  await S.prazos.cumprir(c.coord, tres.id, { semProtocolo: 'Protocolo feito no balcão da vara' });
  await tentativa;
  parte(c.prazo(tres.id), { status: 'cumprido', protocolo_arquivo: null, sem_protocolo: 'Protocolo feito no balcão da vara' });
  assert.equal(c.f.arquivos.size, 0);
  assert.equal(c.tempos().length, 1, 'um tempo-padrão só');
  c.semAvisos();

  // se nem tirar o comprovante der certo, a recusa é a mesma e a sobra vai para o console.error
  const quatro = await c.novoPrazo();
  c.f.falhar('disk.file.markdeleted');
  tentativa = assert.rejects(S.prazos.cumprir(c.bia, quatro.id, { arquivo }), mudou);
  await S.prazos.cancelar(c.coord, quatro.id, 'Cancelado durante o envio');
  await tentativa;
  c.avisou(`do prazo ${quatro.id} ficou na pasta do caso sem o prazo ter sido cumprido`);
  assert.equal(c.prazo(quatro.id).status, 'cancelado');
});

test('tarefa-espelho: alterações que se cruzam enquanto a tarefa é criada não deixam tarefa sobrando nem desatualizada', async (t) => {
  const c = await cena(t);
  const reagendamento = { data: '2026-12-09', motivo: 'Aguardando documento do cliente' };
  // prazo que nasceu sem tarefa (o Bitrix24 falhou na criação): a próxima alteração cria a tarefa dele
  const semTarefa = async () => {
    c.f.falhar('tasks.task.add');
    const p = await c.novoPrazo();
    assert.equal(c.prazo(p.id).tarefa_id, null);
    c.limparAvisos();
    return p.id;
  };

  // o prazo é cancelado enquanto o reagendamento cria a tarefa: ela sai do Bitrix24
  const um = await semTarefa();
  let primeira = S.prazos.reagendar(c.bia, um, reagendamento);
  await S.prazos.cancelar(c.coord, um, 'Processo extinto por acordo');
  await primeira;
  parte(c.prazo(um), { status: 'cancelado', data_interna: '2026-12-09', tarefa_id: null });
  assert.equal(c.chamadas('tasks.task.delete'), 1);
  assert.equal(c.f.tarefas.size, 0, 'não fica tarefa de prazo cancelado');
  c.semAvisos();

  // duas alterações criam a tarefa ao mesmo tempo: fica uma só, com a data e o advogado de agora
  const dois = await semTarefa();
  primeira = S.prazos.reagendar(c.bia, dois, reagendamento);
  await S.prazos.transferir(c.coord, dois, RENATA);
  await primeira;
  assert.equal(c.f.tarefas.size, 1, 'uma tarefa só para o prazo');
  parte(c.f.tarefas.get(c.prazo(dois).tarefa_id), { responsibleId: '907', deadline: '2026-12-09T18:00:00-03:00', status: '2' });
  // …na outra ordem também
  const tres = await semTarefa();
  primeira = S.prazos.transferir(c.coord, tres, RENATA);
  await S.prazos.reagendar(c.coord, tres, reagendamento);
  await primeira;
  assert.equal(c.f.tarefas.size, 2, 'uma tarefa só para o prazo');
  parte(c.f.tarefas.get(c.prazo(tres).tarefa_id), { responsibleId: '907', deadline: '2026-12-09T18:00:00-03:00', status: '2' });
  parte(c.prazo(tres), { advogado_id: '907', data_interna: '2026-12-09', status: 'aberto' });
  c.semAvisos();

  // o prazo ganha a tarefa enquanto o comprovante sobe: quem cumpre fecha a tarefa de agora, não a que leu no começo
  const cinco = await semTarefa();
  primeira = S.prazos.cumprir(c.bia, cinco, { arquivo: { nome: 'comprovante.pdf', base64: PDF } });
  await S.prazos.reagendar(c.coord, cinco, reagendamento);
  await primeira;
  parte(c.prazo(cinco), { status: 'cumprido', data_interna: '2026-12-09', protocolo_nome: 'comprovante.pdf' });
  assert.ok(c.prazo(cinco).tarefa_id, 'a tarefa nasceu no reagendamento');
  parte(c.f.tarefas.get(c.prazo(cinco).tarefa_id), { deadline: '2026-12-09T18:00:00-03:00', status: '5' });
  c.semAvisos();

  // a tarefa que sobrou e não pôde ser apagada vai para o console.error; o prazo não sente
  const quatro = await semTarefa();
  c.f.falhar('tasks.task.delete');
  primeira = S.prazos.reagendar(c.bia, quatro, reagendamento);
  await S.prazos.cancelar(c.coord, quatro, 'Cancelado enquanto a tarefa era criada');
  await primeira;
  parte(c.prazo(quatro), { status: 'cancelado', tarefa_id: null });
  c.avisou(`criada para o prazo ${quatro}, sobrou no Bitrix24`);
});

test('prazos.transferir passa o prazo a outro advogado: nova ciência, tempo de peça e tarefa seguem o prazo', async (t) => {
  const c = await cena(t);
  const { caso, id } = await c.novoPrazo();
  await S.prazos.ciencia(c.bia, id);
  S.tempo.registrar(c.bia, { categoria: 'peca', prazoId: id, minutos: 40 });
  S.tempo.registrar(c.bia, { categoria: 'conferencia', prazoId: id, minutos: 15 });
  c.avancar(MIN);
  const r = await S.prazos.transferir(c.coord, id, RENATA);
  parte(r, { id, advogado_id: '907', advogado_nome: 'Dra. Renata Moura', ciencia_em: null, status: 'aberto', situacao: 'futuro', minutos: 40 });
  parte(c.prazo(id), { advogado_id: '907', advogado_nome: 'Dra. Renata Moura', ciencia_em: null });
  // o tempo de peça segue o prazo; o tempo indireto é de quem o gastou
  assert.deepEqual(c.tempos(), [{ usuario_id: '907', data: HOJE, categoria: 'peca', prazo_id: id, minutos: 40 }, { usuario_id: '905', data: HOJE, categoria: 'conferencia', prazo_id: id, minutos: 15 }]);
  assert.equal(c.f.tarefas.get(r.tarefa_id).responsibleId, '907');
  parte(c.eventos(caso).at(-1), { prazo_id: id, quando: '2026-12-03T13:01:00.000Z', quem_nome: 'Carlos Mendes', tipo: 'prazo', titulo: 'Prazo transferido', texto: 'Réplica: de Dra. Beatriz Lopes para Dra. Renata Moura' });
  assert.deepEqual(c.auditoria('prazos.transferir'), [{ quem_id: '902', quem_nome: 'Carlos Mendes', acao: 'prazos.transferir', alvo: `prazo:${id}`, detalhe: { de: '905', para: '907' } }]);
  assert.equal(c.comentariosDe(caso).at(-1), `${INTERNA} Prazo transferido\nRéplica: de Dra. Beatriz Lopes para Dra. Renata Moura\n— Carlos Mendes`);
  // agora é da Dra. Renata: ela vê e dá ciência; a Dra. Beatriz não vê mais
  await c.recusa(() => S.prazos.obter(c.bia, id), 404, 'Prazo não encontrado.');
  assert.equal((await S.prazos.ciencia(c.renata, id)).ciencia_em, '2026-12-03T13:01:00.000Z');

  // para o mesmo advogado não há o que fazer; a forma { advogadoId } (como casos.js pode chamar) também vale; a diretoria também transfere
  const antes = c.foto();
  parte(await S.prazos.transferir(c.coord, id, '907'), { advogado_id: '907', ciencia_em: '2026-12-03T13:01:00.000Z' });
  assert.deepEqual(c.foto(), antes);
  parte(await S.prazos.transferir(c.diretor, id, { advogadoId: BEATRIZ }), { advogado_id: '905', advogado_nome: 'Dra. Beatriz Lopes', ciencia_em: null });
  // com a peça no supervisor o prazo ainda pode ser transferido
  const comSupervisor = c.prazoNoBanco({ status: 'com_supervisor', caso_id: caso });
  parte(await S.prazos.transferir(c.coord, comSupervisor, RENATA), { advogado_id: '907', status: 'com_supervisor' });
  assert.ok(c.prazo(comSupervisor).tarefa_id, 'o prazo que não tinha tarefa ganhou a dele, já com a nova responsável');
  assert.equal(c.f.tarefas.get(c.prazo(comSupervisor).tarefa_id).responsibleId, '907');
  c.semAvisos();
});

test('prazos.transferir, cancelar e priorizar são da diretoria e da coordenação técnica; recusas sem gravar nada', async (t) => {
  const c = await cena(t);
  const { caso, id } = await c.novoPrazo();
  c.db.run("UPDATE colaboradores SET ativo = 0 WHERE bitrix_id = '910'");
  const motivo = 'Processo extinto por acordo';
  for (const quem of [c.bia, c.adm, c.fin, c.comercial]) {
    await c.recusa(() => S.prazos.transferir(quem, id, RENATA), 403, SEM_ACESSO);
    await c.recusa(() => S.prazos.cancelar(quem, id, motivo), 403, SEM_ACESSO);
    await c.recusa(() => S.prazos.priorizar(quem, id, 'P1'), 403, SEM_ACESSO);
  }
  // quem vê como advogado não age como diretor
  const comoAdvogado = await c.ctxDe(DIRETOR, { como: 'advogado' });
  assert.equal(comoAdvogado.u.perfil, 'advogado');
  await c.recusa(() => S.prazos.cancelar(comoAdvogado, id, motivo), 403, SEM_ACESSO);
  for (const naoHa of [9999, 'abc', undefined]) {
    await c.recusa(() => S.prazos.transferir(c.coord, naoHa, RENATA), 404, 'Prazo não encontrado.');
    await c.recusa(() => S.prazos.cancelar(c.coord, naoHa, motivo), 404, 'Prazo não encontrado.');
    await c.recusa(() => S.prazos.priorizar(c.coord, naoHa, 'P1'), 404, 'Prazo não encontrado.');
  }
  for (const status of ['cumprido', 'cancelado']) {
    const fechado = c.prazoNoBanco({ status, caso_id: caso });
    await c.recusa(() => S.prazos.transferir(c.coord, fechado, RENATA), 409, 'Este prazo já foi cumprido ou cancelado.');
    await c.recusa(() => S.prazos.cancelar(c.coord, fechado, motivo), 409, 'Este prazo já foi cumprido ou cancelado.');
    await c.recusa(() => S.prazos.priorizar(c.coord, fechado, 'P1'), 409, 'Este prazo já foi cumprido ou cancelado.');
  }
  for (const para of [undefined, null, '', 'Renata', ADM, 910, 12345, {}, { advogadoId: COORD }, [RENATA]]) await c.recusa(() => S.prazos.transferir(c.coord, id, para), 400, 'Advogado: escolha um advogado ativo.');
  for (const [porque, mensagem] of [[undefined, 'Motivo: preencha.'], ['', 'Motivo: preencha.'], [{}, 'Motivo: preencha.'], ['Curto', 'Motivo: escreva pelo menos 10 caracteres.'],
    ['x'.repeat(501), 'Motivo: no máximo 500 caracteres.'], [12345678901, 'Motivo: texto inválido.'], [{ motivo: 'Curto' }, 'Motivo: escreva pelo menos 10 caracteres.']]) {
    await c.recusa(() => S.prazos.cancelar(c.coord, id, porque), 400, mensagem);
  }
  for (const qual of [undefined, null, '', 'P0', 'P4', 'p1', 1, {}, { prioridade: 'urgente' }, ['P1']]) await c.recusa(() => S.prazos.priorizar(c.coord, id, qual), 400, 'Prioridade: escolha uma das opções.');
  c.semAvisos();
  parte(c.prazo(id), { status: 'aberto', advogado_id: '905', prioridade: 'P2' });
});

test('prazos.cancelar encerra o prazo e tira a tarefa; prazos.priorizar muda a prioridade', async (t) => {
  const c = await cena(t);
  const { caso, id } = await c.novoPrazo();
  const tarefa = c.prazo(id).tarefa_id;
  parte(await S.prazos.priorizar(c.coord, id, 'P1'), { id, prioridade: 'P1', status: 'aberto', situacao: 'futuro' });
  parte(c.eventos(caso).at(-1), { prazo_id: id, quem_nome: 'Carlos Mendes', tipo: 'prazo', titulo: 'Prioridade alterada', texto: 'Réplica: de P2 para P1' });
  assert.deepEqual(c.auditoria('prazos.priorizar'), [{ quem_id: '902', quem_nome: 'Carlos Mendes', acao: 'prazos.priorizar', alvo: `prazo:${id}`, detalhe: { de: 'P2', para: 'P1' } }]);
  assert.equal(c.comentariosDe(caso).at(-1), `${INTERNA} Prioridade alterada\nRéplica: de P2 para P1\n— Carlos Mendes`);
  // a mesma prioridade não grava nada; a forma { prioridade } também vale
  let antes = c.foto();
  parte(await S.prazos.priorizar(c.diretor, id, 'P1'), { prioridade: 'P1' });
  assert.deepEqual(c.foto(), antes);
  parte(await S.prazos.priorizar(c.diretor, id, { prioridade: 'P3' }), { prioridade: 'P3' });
  assert.equal(c.eventos(caso).at(-1).texto, 'Réplica: de P1 para P3');

  c.avancar(MIN);
  const r = await S.prazos.cancelar(c.coord, id, 'Processo extinto por acordo');
  parte(r, { id, status: 'cancelado', situacao: 'cancelado', cumprido_em: null });
  assert.equal(c.prazo(id).status, 'cancelado');
  assert.equal(c.f.tarefas.has(tarefa), false, 'a tarefa-espelho saiu do Bitrix24');
  parte(c.eventos(caso).at(-1), { prazo_id: id, quando: '2026-12-03T13:01:00.000Z', quem_nome: 'Carlos Mendes', tipo: 'prazo', titulo: 'Prazo cancelado', texto: 'Réplica: Processo extinto por acordo' });
  assert.deepEqual(c.auditoria('prazos.cancelar'), [{ quem_id: '902', quem_nome: 'Carlos Mendes', acao: 'prazos.cancelar', alvo: `prazo:${id}`, detalhe: { motivo: 'Processo extinto por acordo', de: 'aberto' } }]);
  assert.equal(c.comentariosDe(caso).at(-1), `${INTERNA} Prazo cancelado\nRéplica: Processo extinto por acordo\n— Carlos Mendes`);
  assert.deepEqual(c.tempos(), [], 'cancelar não lança tempo');
  c.semAvisos();

  // com a peça no supervisor, pela forma { motivo }, e com o Bitrix24 falhando ao tirar a tarefa: o cancelamento vale
  const outro = (await c.novoPrazo({ caso })).id;
  c.db.run("UPDATE prazos SET status = 'com_supervisor' WHERE id = ?", outro);
  c.f.falhar('tasks.task.delete');
  parte(await S.prazos.cancelar(c.diretor, outro, { motivo: 'Cliente desistiu da ação' }), { status: 'cancelado' });
  assert.equal(c.auditoria('prazos.cancelar')[1].detalhe.de, 'com_supervisor');
  assert.equal(c.f.tarefas.has(c.prazo(outro).tarefa_id), true);
  c.avisou(`serviços: a tarefa-espelho do prazo ${outro} não foi apagada`);
  // tarefa que já não existe: nada a tirar, nada a avisar
  const terceiro = (await c.novoPrazo({ caso })).id;
  c.f.tarefas.delete(c.prazo(terceiro).tarefa_id);
  c.limparAvisos();
  parte(await S.prazos.cancelar(c.coord, terceiro, 'Publicação lançada em duplicidade'), { status: 'cancelado' });
  c.semAvisos();
});

test('prazos.corrigirFatal: coordenação técnica e diretoria, com motivo e histórico; a data interna nunca passa da fatal', async (t) => {
  const c = await cena(t);
  const { caso, id } = await c.novoPrazo(), tarefa = c.prazo(id).tarefa_id;             // interna 07/12, fatal 10/12
  const bom = { data: '2026-12-15', motivo: 'A contagem saiu do dia errado.' };
  for (const quem of [c.adm, c.fin, c.comercial, c.bia]) await c.recusa(() => S.prazos.corrigirFatal(quem, id, bom), 403, SEM_ACESSO);
  await c.recusa(() => S.prazos.corrigirFatal(c.coord, 9999, bom), 404, 'Prazo não encontrado.');
  for (const [dados, mensagem] of [[undefined, 'Nova data fatal: informe a data.'], [{ ...bom, data: '2026-02-30' }, 'Nova data fatal: data inválida.'], [{ ...bom, data: '2026-12-10' }, 'Nova data fatal: é a data que o prazo já tem.'],
    [{ ...bom, motivo: 'curto' }, 'Motivo: escreva pelo menos 10 caracteres.']]) await c.recusa(() => S.prazos.corrigirFatal(c.coord, id, dados), 400, mensagem);
  const cumprido = c.prazoNoBanco({ status: 'cumprido', caso_id: caso });
  await c.recusa(() => S.prazos.corrigirFatal(c.coord, cumprido, bom), 409, 'Este prazo já foi cumprido ou cancelado.');

  parte(await S.prazos.corrigirFatal(c.coord, id, bom), { data_fatal: '2026-12-15', data_interna: '2026-12-07', reagendamentos: 0 });
  parte(c.eventos(caso).at(-1), { prazo_id: id, titulo: 'Data fatal corrigida', texto: 'Réplica: de 10/12/2026 para 15/12/2026 · motivo: A contagem saiu do dia errado.' });
  assert.match(c.f.tarefas.get(tarefa).description, /Prazo fatal: 15\/12\/2026/);
  // fatal antes da interna: a interna vem junto, e isso fica escrito
  parte(await S.prazos.corrigirFatal(c.diretor, id, { ...bom, data: '2026-12-04' }), { data_fatal: '2026-12-04', data_interna: '2026-12-04' });
  assert.match(c.eventos(caso).at(-1).texto, /data interna trazida de 07\/12\/2026 para 04\/12\/2026/);
  assert.equal(c.f.tarefas.get(tarefa).deadline, '2026-12-04T18:00:00-03:00');
  assert.equal(c.auditoria('prazos.corrigirFatal').length, 2);
  c.semAvisos();
});

test('advogado: quem tem a marca "também atua como advogado(a)" recebe prazo e entra no índice; sem ela, não', async (t) => {
  const c = await cena(t);
  const { id } = await c.novoPrazo();
  await c.recusa(() => S.prazos.transferir(c.coord, id, '902'), 400, 'Advogado: escolha um advogado ativo.');
  c.db.run("UPDATE colaboradores SET atua_advogado = 1 WHERE bitrix_id = '902'");
  parte(await S.prazos.transferir(c.coord, id, '902'), { advogado_id: '902' });
  assert.ok(S.tempo.indice(c.diretor).some((a) => a.advogadoId === '902'));
  const outro = (await c.novoPrazo()).id;
  c.db.run("UPDATE colaboradores SET ativo = 0 WHERE bitrix_id = '902'");
  await c.recusa(() => S.prazos.transferir(c.diretor, outro, '902'), 400, 'Advogado: escolha um advogado ativo.');
});

test('prazos.nivelDe: o nível de complexidade de cada tipo de prazo', () => {
  assert.equal(S.prazos.nivelDe('Recurso especial'), 'N1');
  assert.equal(S.prazos.nivelDe('Réplica'), 'N2');
  assert.equal(S.prazos.nivelDe('Manifestação'), 'N3');
  for (const [tipo, nivel] of Object.entries(R.TIPOS_PRAZO)) assert.equal(S.prazos.nivelDe(tipo), nivel);
  for (const estranho of ['Parecer', '', 'réplica', 'toString', 'constructor', undefined, null, 7, {}]) assert.equal(S.prazos.nivelDe(estranho), '');
});

// ================= Histórico do caso =================
test('historico.registrar grava o evento no banco e uma cópia interna na linha do tempo do negócio', async (t) => {
  const c = await cena(t);
  const { caso, id: prazo } = await c.novoPrazo();
  c.avancar(MIN);
  const id = await S.historico.registrar(c.bia, { casoId: caso, tipo: 'anotacao', titulo: 'Contato com o cliente', texto: 'Cliente confirmou os dados.\r\nLigar de novo na sexta.' });
  assert.ok(Number.isInteger(id) && id > 0, 'devolve o id do evento');
  assert.equal(c.db.get('SELECT id FROM eventos ORDER BY id DESC LIMIT 1').id, id);
  assert.deepEqual(c.eventos(caso).at(-1), { caso_id: caso, prazo_id: null, quando: '2026-12-03T13:01:00.000Z', quem_id: '905', quem_nome: 'Dra. Beatriz Lopes', tipo: 'anotacao', titulo: 'Contato com o cliente',
    texto: 'Cliente confirmou os dados.\nLigar de novo na sexta.' });
  assert.equal(c.comentariosDe(caso).at(-1), `${INTERNA} Contato com o cliente\nCliente confirmou os dados.\nLigar de novo na sexta.\n— Dra. Beatriz Lopes`);

  // com o prazo, o funil dito, sem texto, e o título numa linha só
  await S.historico.registrar(c.coord, { casoId: String(caso), funil: 'Indicações', prazoId: prazo, tipo: 'coordenador', titulo: '  Peça   devolvida\npara ajuste ', texto: undefined, paraParceira: false });
  parte(c.eventos(caso).at(-1), { prazo_id: prazo, quem_id: '902', quem_nome: 'Carlos Mendes', tipo: 'coordenador', titulo: 'Peça devolvida para ajuste', texto: '' });
  assert.equal(c.comentariosDe(caso).at(-1), `${INTERNA} Peça devolvida para ajuste\n— Carlos Mendes`);
  // quem registra pode ser uma rotina (a Automação) ou qualquer perfil: quem chama é que confere a permissão da sua operação
  await S.historico.registrar(c.sistema, { casoId: caso, tipo: 'sistema', titulo: 'Processo parado há 60 dias', texto: '', paraParceira: null });
  parte(c.eventos(caso).at(-1), { quem_id: '0', quem_nome: 'Automação', tipo: 'sistema', titulo: 'Processo parado há 60 dias' });
  assert.equal(c.comentariosDe(caso).at(-1), `${INTERNA} Processo parado há 60 dias\n— Automação`);
  for (const tipo of S.historico.TIPOS) await S.historico.registrar(c.fin, { casoId: caso, tipo, titulo: `Registro do tipo ${tipo}` });
  assert.deepEqual(c.eventos(caso).slice(-S.historico.TIPOS.length).map((e) => e.tipo), [...S.historico.TIPOS]);
  assert.deepEqual(S.historico.TIPOS, ['prazo', 'cliente', 'parceira', 'coordenador', 'processo', 'documento', 'anotacao', 'sistema']);
  assert.deepEqual(c.auditoria('historico.'), [], 'o registro interno não vai para a auditoria: quem chama audita a própria operação');
  assert.deepEqual(await c.observacoes(caso), [], 'nada disso aparece para a parceira');
  c.semAvisos();

  // a cópia é complemento: se o Bitrix24 falha, o evento (que é o que vale) fica
  c.f.falhar('crm.timeline.comment.add');
  const n = c.comentariosDe(caso).length;
  const semCopia = await S.historico.registrar(c.bia, { casoId: caso, tipo: 'anotacao', titulo: 'A cópia vai falhar' });
  assert.equal(c.eventos(caso).at(-1).titulo, 'A cópia vai falhar');
  assert.equal(c.comentariosDe(caso).length, n);
  c.avisou(`serviços: a cópia do evento ${semCopia} na linha do tempo do caso ${caso} não foi gravada`);
});

test('historico.registrar para a parceira: o comentário com a marca do Portal é a entrega e vai antes de tudo', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso();
  const id = await S.historico.registrar(c.coord, { casoId: caso, tipo: 'parceira', titulo: 'Resposta à parceira', texto: '  Citação expedida.\nAguardando o banco.  ', paraParceira: true });
  // bruto, como o Portal espera: a marca, um espaço e só a mensagem (o título é interno)
  assert.deepEqual(c.comentariosDe(caso), [`${B.MARCA_DEXSATA} Citação expedida.\nAguardando o banco.`]);
  assert.deepEqual(await c.observacoes(caso), [{ de: 'dexsata', texto: 'Citação expedida.\nAguardando o banco.' }]);
  assert.deepEqual(c.eventos(caso), [{ caso_id: caso, prazo_id: null, quando: AGORA, quem_id: '902', quem_nome: 'Carlos Mendes', tipo: 'parceira', titulo: 'Resposta à parceira', texto: 'Citação expedida.\nAguardando o banco.' }]);
  const comentario = Number([...c.f.comentarios.values()].at(-1).ID);
  assert.deepEqual(c.auditoria('historico.'), [{ quem_id: '902', quem_nome: 'Carlos Mendes', acao: 'historico.paraParceira', alvo: `caso:${caso}`, detalhe: { evento: id, comentario } }]);
  assert.equal(c.comentariosDe(caso).length, 1, 'a entrega é o comentário: não há segunda cópia');

  // sem texto, a mensagem é o título
  await S.historico.registrar(c.bia, { casoId: caso, funil: 'Indicações', tipo: 'parceira', titulo: 'Documentos recebidos, obrigada', paraParceira: true });
  assert.equal(c.comentariosDe(caso).at(-1), `${B.MARCA_DEXSATA} Documentos recebidos, obrigada`);
  assert.deepEqual((await c.observacoes(caso)).at(-1), { de: 'dexsata', texto: 'Documentos recebidos, obrigada' });
  c.semAvisos();

  const bom = { casoId: caso, tipo: 'parceira', titulo: 'Recado', texto: 'Mensagem para a parceira', paraParceira: true };
  // o Bitrix24 falha na entrega (ou antes dela): a exceção sobe e nada é gravado
  for (const metodo of ['crm.deal.get', 'crm.timeline.comment.add']) {
    c.f.falhar(metodo);
    await c.recusa(() => S.historico.registrar(c.coord, bom), 502, FORA);
  }
  // sem parceira não há para quem enviar; caso que não existe, ou de outro funil, é 404
  const semParceira = c.novoCaso({ empresa: null }), trabalhista = c.novoCaso({ funil: 'Trabalhista', empresa: null });
  const chamado = c.f.novo('Chamados', 'Aberto', { TITLE: 'Chamado da parceira', COMPANY_ID: c.RM });
  await c.recusa(() => S.historico.registrar(c.coord, { ...bom, casoId: semParceira }), 409, 'Este caso não tem empresa parceira: não há para quem enviar a mensagem.');
  await c.recusa(() => S.historico.registrar(c.coord, { ...bom, casoId: trabalhista }), 409, 'Este caso não tem empresa parceira');
  await c.recusa(() => S.historico.registrar(c.coord, { ...bom, casoId: 999999 }), 404, 'Caso não encontrado.');
  await c.recusa(() => S.historico.registrar(c.coord, { ...bom, funil: 'Trabalhista' }), 404, 'Caso não encontrado.');
  await c.recusa(() => S.historico.registrar(c.coord, { ...bom, casoId: chamado }), 404, 'Caso não encontrado.');
});

test('historico.registrar recusa o que é engano de quem programa (Error simples) e o que a pessoa digitou errado (400), sem gravar nada', async (t) => {
  const c = await cena(t);
  const { caso } = await c.novoPrazo();
  const deOutroCaso = (await c.novoPrazo()).id;
  const bom = { casoId: caso, tipo: 'anotacao', titulo: 'Contato com o cliente', texto: 'Cliente confirmou os dados.' };
  for (const [dados, trecho] of [
    [undefined, 'esperava { casoId, tipo, titulo, texto }'], ['Contato', 'esperava { casoId, tipo, titulo, texto }'], [[bom], 'esperava { casoId, tipo, titulo, texto }'],
    [{ ...bom, casoId: undefined }, 'casoId inválido'], [{ ...bom, casoId: 'abc' }, 'casoId inválido'], [{ ...bom, casoId: 0 }, 'casoId inválido'], [{ ...bom, casoId: -3 }, 'casoId inválido'],
    [{ ...bom, funil: 'Chamados' }, 'funil desconhecido (use Indicações ou Trabalhista)'],
    [{ ...bom, tipo: undefined }, 'tipo desconhecido'], [{ ...bom, tipo: 'fofoca' }, 'tipo desconhecido'], [{ ...bom, tipo: ['prazo'] }, 'tipo desconhecido'],
    [{ ...bom, paraParceira: 'sim' }, 'paraParceira é verdadeiro ou falso'], [{ ...bom, paraParceira: 1 }, 'paraParceira é verdadeiro ou falso'],
    [{ ...bom, prazoId: 9999 }, 'prazoId não é um prazo deste caso'], [{ ...bom, prazoId: deOutroCaso }, 'prazoId não é um prazo deste caso'], [{ ...bom, prazoId: 'x' }, 'prazoId não é um prazo deste caso'],
  ]) await c.recusa(() => S.historico.registrar(c.bia, dados), undefined, `historico.registrar: ${trecho}`);
  for (const paraParceira of [false, true]) {
    for (const [dados, mensagem] of [
      [{ ...bom, titulo: undefined }, 'Título: preencha.'], [{ ...bom, titulo: '  \n ' }, 'Título: preencha.'], [{ ...bom, titulo: 'x'.repeat(201) }, 'Título: no máximo 200 caracteres.'],
      [{ ...bom, titulo: 42 }, 'Título: texto inválido.'], [{ ...bom, titulo: { a: 1 } }, 'Título: texto inválido.'],
      [{ ...bom, texto: 'x'.repeat(4001) }, 'Texto: no máximo 4000 caracteres.'], [{ ...bom, texto: { a: 1 } }, 'Texto: texto inválido.'], [{ ...bom, texto: 7 }, 'Texto: texto inválido.'],
    ]) await c.recusa(() => S.historico.registrar(c.bia, { ...dados, paraParceira }), 400, mensagem);
  }
  // no limite, passa
  await S.historico.registrar(c.bia, { ...bom, titulo: 'x'.repeat(200), texto: 'y'.repeat(4000) });
  parte(c.eventos(caso).at(-1), { titulo: 'x'.repeat(200), texto: 'y'.repeat(4000) });
  c.semAvisos();
});

test('vazamento: a cópia interna do histórico nunca é lida pelo Portal como mensagem da parceira nem como mensagem para ela', async (t) => {
  const c = await cena(t);
  // as marcas são as do Portal, e a marca da cópia interna não começa por nenhuma delas (nem o contrário)
  assert.equal(B.MARCA_DEXSATA, Portal.MARCA_DEXSATA);
  assert.equal(B.MARCA_PARCEIRA, Portal.MARCA_PARCEIRA);
  const marcas = [B.MARCA_DEXSATA, B.MARCA_PARCEIRA];
  for (const m of marcas) { assert.equal(INTERNA.startsWith(m), false); assert.equal(m.startsWith(INTERNA), false); }

  const caso = c.novoCaso();
  // a marca no começo, com espaços e maiúsculas diferentes, e no meio do texto
  const variantes = (m) => [
    m, `${m} Recado`, `${m}Recado colado na marca`, `${m}\nRecado na linha de baixo`, `${m} ${m} marca dobrada`,
    ` ${m} com espaço antes`, `\n\n${m} com linhas em branco antes`, `\t${m} com tabulação antes`, `\r\n${m} com quebra de linha do Windows antes`,
    `\u0000\u0007${m} com caracteres de controle antes`, ` ${m} com espaço duro antes`, `​${m} com espaço invisível antes`, `﻿${m} com marca de ordem de bytes antes`,
    m.toLowerCase(), m.toUpperCase(), `${m.toUpperCase()} RECADO`, m.replace(/ /g, '  '), m.replace('[', '[ ').replace(']', ' ]'), m.replace(/ /g, ' '),
    `Recado ${m} com a marca no meio`, `Recado\n${m} com a marca no começo da segunda linha`, `Recado com a marca no fim ${m}`,
  ];
  let n = 0;
  for (const m of marcas) {
    for (const v of variantes(m)) {
      // a marca no título, no texto, nos dois, e num evento que é só ela
      for (const dados of [{ titulo: v, texto: 'Texto comum' }, { titulo: 'Título comum', texto: v }, { titulo: v, texto: v }, { titulo: v }]) {
        await S.historico.registrar(c.bia, { casoId: caso, tipo: 'anotacao', ...dados });
        n++;
      }
    }
  }
  assert.equal(n, 2 * 22 * 4);
  const semVazamento = async (esperados) => {
    const brutos = c.comentariosDe(caso);
    assert.equal(brutos.length, esperados);
    for (const bruto of brutos) {
      assert.ok(bruto.startsWith(`${INTERNA} `), `a cópia tem de começar pela marca interna: ${JSON.stringify(bruto.slice(0, 80))}`);
      for (const m of marcas) assert.equal(bruto.startsWith(m), false);
    }
    // o que o Portal mostraria à parceira, lido pelo cliente do Portal no mesmo Bitrix24: nada
    assert.deepEqual(await c.observacoes(caso), []);
    // e o próprio CRM também não toma nenhuma cópia por conversa com a parceira
    const historia = await S.historico.doCaso(c.bia, caso);
    assert.deepEqual(historia.filter((i) => i.origem === 'parceira' || i.origem === 'dexsata' || i.paraParceira), []);
    assert.equal(historia.filter((i) => i.origem === 'crm').length, esperados);
  };
  await semVazamento(n);

  // o mesmo vale para o texto livre que entra pelos outros serviços: motivo, justificativa e nome de arquivo
  const p1 = (await c.novoPrazo({ caso })).id;
  await S.prazos.reagendar(c.bia, p1, { data: '2026-12-08', motivo: `${B.MARCA_DEXSATA} cliente pediu mais prazo` });
  await S.prazos.cumprir(c.bia, p1, { semProtocolo: `${B.MARCA_PARCEIRA} Ana da Revisa\nnão houve protocolo` });
  const p2 = (await c.novoPrazo({ caso })).id;
  await S.prazos.cancelar(c.coord, p2, `${B.MARCA_DEXSATA} processo extinto`);
  await S.arquivos.enviar(c.bia, await c.bruto(caso), 'Documentos do cliente', `${B.MARCA_DEXSATA} rg.pdf`, PDF);
  const p3 = (await c.novoPrazo({ caso })).id;
  await S.prazos.cumprir(c.bia, p3, { arquivo: { nome: `${B.MARCA_PARCEIRA} comprovante.pdf`, base64: PDF } });
  assert.equal(c.eventos(caso).at(-1).texto, `Réplica: ${B.MARCA_PARCEIRA} comprovante.pdf anexado`, 'o texto digitado fica como veio; é a cópia que não começa por ele');
  await semVazamento(n + 8);          // 3 prazos criados, 1 reagendamento, 2 cumprimentos, 1 cancelamento e 1 documento
  c.semAvisos();

  // contraprova: o que TEM a marca do Portal no começo aparece — é assim que este teste enxergaria um vazamento
  await S.historico.registrar(c.coord, { casoId: caso, tipo: 'parceira', titulo: 'Recado', texto: 'Mensagem de verdade para a parceira', paraParceira: true });
  await c.portal.observar(c.RM, caso, 'Ana da Revisa', 'Mensagem de verdade da parceira');
  assert.deepEqual(await c.observacoes(caso), [{ de: 'dexsata', texto: 'Mensagem de verdade para a parceira' }, { de: 'parceira', texto: 'Mensagem de verdade da parceira' }]);
});

const item = (quando, tipo, titulo, texto = '', quem = '', origem = 'negocio', extra = {}) => ({ quando, tipo, titulo, texto, quem, origem, prazoId: null, paraParceira: false, ...extra });

test('historico.doCaso junta as datas do negócio, os eventos do banco e a conversa com a parceira, do mais antigo ao mais novo', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso({ campos: {
    DATE_CREATE: '2026-11-10T12:00:00.000Z', ORIGEM: 'Indicação', ENVEM: '2026-11-10T12:30:00.000Z', ENVPOR: 'Ana da Revisa', ACEITESEM: '2026-11-10T12:29:00.000Z',
    MSG1EM: '2026-11-10T13:00:00.000Z', ANUEM: '2026-11-11T14:00:00.000Z', ANURESP: 'SIM', ORCEM: '2026-11-12T15:00:00.000Z', ORCVALOR: 1500,
    DISTEM: '2026-11-13T16:00:00.000Z', ACEITEEM: '2026-11-16T17:00:00.000Z', LIMPROT: '2026-11-27', PROTEM: '2026-11-25T18:00:00.000Z', PROCESSO: '0001234-56.2026.8.26.0100', TRIBUNAL: 'TJSP',
    FASEEM: '2026-11-30T12:00:00.000Z', FASE: 'Citação', FASEDET: 'Aguardando citação do banco' } });
  const h = (minuto) => `2026-12-03T13:0${minuto}:00.000Z`;

  // 13h00: a parceira escreve no Portal
  await c.portal.observar(c.RM, caso, 'Ana da Revisa', 'O cliente perguntou do andamento.\nPodem dar um retorno?');
  c.avancar(MIN);     // 13h01: anotação interna
  await S.historico.registrar(c.bia, { casoId: caso, tipo: 'anotacao', titulo: 'Contato com o cliente', texto: 'Explicado o andamento.' });
  c.avancar(MIN);     // 13h02: resposta à parceira, pelo serviço
  await S.historico.registrar(c.coord, { casoId: caso, tipo: 'parceira', titulo: 'Resposta à parceira', texto: 'Citação expedida; aguardando o banco.', paraParceira: true });
  c.avancar(MIN);     // 13h03: mensagem posta por outra operação do CRM (casos.js e operacoes.js comentam direto e deixam o id do comentário na auditoria)
  const direto = await c.coord.bx.comentar(caso, `${B.MARCA_DEXSATA} Faltou o comprovante de residência.`);
  c.coord.auditar('casos.devolver', `caso:${caso}`, { comentario: direto, motivo: 'documento ilegível' });
  c.avancar(MIN);     // 13h04: alguém escreve no próprio Bitrix24, com a marca (vai para a parceira) e sem ela (só a equipe vê)
  c.f.comentario(caso, `${B.MARCA_DEXSATA} Recado escrito no Bitrix24`, { autorId: COORD });
  c.f.comentario(caso, 'Anotação solta no Bitrix24', { autorId: COORD });
  c.avancar(MIN);     // 13h05: a parceira responde e, 700 ms depois (no mesmo segundo), entra um evento
  await c.portal.observar(c.RM, caso, 'Ana da Revisa', 'Obrigada!');
  c.avancar(700);
  await S.historico.registrar(c.bia, { casoId: caso, tipo: 'anotacao', titulo: 'No mesmo segundo' });
  c.avancar(MIN - 700);     // 13h06: um prazo
  const prazo = (await c.novoPrazo({ caso })).id;
  c.avancar(MIN);     // 13h07: mensagem posta no modo de exemplo — na auditoria fica a pessoa real, e a persona no detalhe
  const daPersona = await c.diretor.bx.comentar(caso, `${B.MARCA_DEXSATA} Peça protocolada hoje.`);
  c.db.ins('auditoria', { quando: h(7), quem_id: '901', quem_nome: 'Diretoria', acao: 'casos.protocolar', alvo: `caso:${caso}`,
    detalhe: JSON.stringify({ comentario: daPersona, vendoComo: { persona: '905', nome: 'Dra. Beatriz Lopes', perfil: 'advogado' } }) });
  c.avancar(MIN);     // 13h08: comentário com a marca, sem autor conhecido e sem auditoria
  await c.diretor.bx.comentar(caso, `${B.MARCA_DEXSATA}Sem autor conhecido`);
  const antes = c.foto();

  const esperado = [
    item('2026-11-10T12:00:00.000Z', 'sistema', 'Caso criado', 'Origem: Indicação'),
    item('2026-11-10T12:30:00.000Z', 'parceira', 'Indicação recebida', 'Revisa Mais Consultoria · 4 aceites de conformidade registrados', 'Ana da Revisa'),
    item('2026-11-10T13:00:00.000Z', 'cliente', 'Pedido de anuência enviado ao cliente'),
    item('2026-11-11T14:00:00.000Z', 'cliente', 'Anuência do cliente: SIM'),
    item('2026-11-12T15:00:00.000Z', 'parceira', 'Orçamento enviado para aprovação', 'R$ 1.500,00'),
    item('2026-11-13T16:00:00.000Z', 'coordenador', 'Caso distribuído', 'Para Dra. Beatriz Lopes'),
    item('2026-11-16T17:00:00.000Z', 'documento', 'Pasta conferida e aceita', 'Limite de protocolo: 27/11/2026'),
    item('2026-11-25T18:00:00.000Z', 'processo', 'Petição inicial protocolada', 'Processo 0001234-56.2026.8.26.0100 — TJSP'),
    item('2026-11-30T12:00:00.000Z', 'processo', 'Fase do processo: Citação', 'Aguardando citação do banco'),
    item(h(0), 'parceira', 'Mensagem da parceira', 'O cliente perguntou do andamento.\nPodem dar um retorno?', 'Ana da Revisa', 'parceira'),
    item(h(1), 'anotacao', 'Contato com o cliente', 'Explicado o andamento.', 'Dra. Beatriz Lopes', 'crm'),
    item(h(2), 'parceira', 'Resposta à parceira', 'Citação expedida; aguardando o banco.', 'Carlos Mendes', 'crm', { paraParceira: true }),       // uma vez só: o comentário da entrega não repete
    item(h(3), 'parceira', 'Mensagem para a parceira', 'Faltou o comprovante de residência.', 'Carlos Mendes', 'dexsata', { paraParceira: true }),
    item(h(4), 'parceira', 'Mensagem para a parceira', 'Recado escrito no Bitrix24', 'Carlos Mendes', 'dexsata', { paraParceira: true }),
    item(h(4), 'anotacao', 'Comentário no Bitrix24', 'Anotação solta no Bitrix24', 'Carlos Mendes', 'bitrix'),
    // o Bitrix24 guarda o comentário sem os milésimos: dentro do mesmo segundo a ordem é fixa (evento antes da conversa), não a dos milésimos
    item('2026-12-03T13:05:00.700Z', 'anotacao', 'No mesmo segundo', '', 'Dra. Beatriz Lopes', 'crm'),
    item(h(5), 'parceira', 'Mensagem da parceira', 'Obrigada!', 'Ana da Revisa', 'parceira'),
    item(h(6), 'prazo', 'Prazo criado', 'Réplica para Dra. Beatriz Lopes · data interna 07/12/2026 · prazo fatal 10/12/2026', 'Carlos Mendes', 'crm', { prazoId: prazo }),
    item(h(7), 'parceira', 'Mensagem para a parceira', 'Peça protocolada hoje.', 'Dra. Beatriz Lopes', 'dexsata', { paraParceira: true }),
    item(h(8), 'parceira', 'Mensagem para a parceira', 'Sem autor conhecido', 'DEXSATA', 'dexsata', { paraParceira: true }),
  ];
  assert.deepEqual(await S.historico.doCaso(c.coord, caso), esperado);
  assert.deepEqual(await S.historico.doCaso(c.bia, String(caso), { funil: 'Indicações' }), esperado);
  assert.deepEqual(await S.historico.doCaso(c.adm, caso, {}), esperado);
  assert.deepEqual(c.foto(), antes, 'ler o histórico não grava');
  // a parceira, no Portal, vê a conversa — e só ela
  assert.deepEqual(await c.observacoes(caso), [
    { de: 'parceira', texto: 'O cliente perguntou do andamento.\nPodem dar um retorno?' }, { de: 'dexsata', texto: 'Citação expedida; aguardando o banco.' },
    { de: 'dexsata', texto: 'Faltou o comprovante de residência.' }, { de: 'dexsata', texto: 'Recado escrito no Bitrix24' }, { de: 'parceira', texto: 'Obrigada!' },
    { de: 'dexsata', texto: 'Peça protocolada hoje.' }, { de: 'dexsata', texto: 'Sem autor conhecido' },
  ]);
  c.semAvisos();
});

test('historico.doCaso: a data do negócio que o CRM gravou junto com um evento do mesmo tipo aparece uma vez só', async (t) => {
  const c = await cena(t);
  // 13h00 é a hora do evento, de tipo "cliente". Datas do negócio do mesmo tipo a 30 s dele são o mesmo fato; a 31 s, outro
  // fato. Datas de outro tipo ficam, mesmo no mesmo instante — e evento de prazo não apaga marco nenhum.
  const caso = c.novoCaso({ campos: {
    DATE_CREATE: '2026-11-10T12:00:00.000Z', MSG1EM: '2026-12-03T12:59:30.000Z', ANUEM: '2026-12-03T13:00:30.000Z', ANURESP: 'SIM',
    CONTASSEM: '2026-12-03T12:59:29.000Z', CONTENVEM: '2026-12-03T13:00:31.000Z', DISTEM: AGORA, ACEITEEM: AGORA, PROTEM: AGORA } });
  await S.historico.registrar(c.sistema, { casoId: caso, tipo: 'cliente', titulo: 'Anuência do cliente: SIM', texto: 'Respondido pelo WhatsApp' });
  const prazo = (await c.novoPrazo({ caso })).id;
  assert.deepEqual(await S.historico.doCaso(c.coord, caso), [
    item('2026-11-10T12:00:00.000Z', 'sistema', 'Caso criado'),
    item('2026-12-03T12:59:29.000Z', 'cliente', 'Contrato assinado'),
    item(AGORA, 'coordenador', 'Caso distribuído', 'Para Dra. Beatriz Lopes'),
    item(AGORA, 'documento', 'Pasta conferida e aceita'),
    item(AGORA, 'processo', 'Petição inicial protocolada'),
    item(AGORA, 'cliente', 'Anuência do cliente: SIM', 'Respondido pelo WhatsApp', 'Automação', 'crm'),
    item(AGORA, 'prazo', 'Prazo criado', 'Réplica para Dra. Beatriz Lopes · data interna 07/12/2026 · prazo fatal 10/12/2026', 'Carlos Mendes', 'crm', { prazoId: prazo }),
    item('2026-12-03T13:00:31.000Z', 'cliente', 'Contrato enviado ao cliente'),
  ]);
  // evento de outro caso, na mesma hora e do mesmo tipo, não esconde nada deste
  const outro = c.novoCaso({ campos: { DATE_CREATE: '2026-11-10T12:00:00.000Z', ANUEM: AGORA, ANURESP: 'NÃO' } });
  assert.deepEqual(await S.historico.doCaso(c.coord, outro), [item('2026-11-10T12:00:00.000Z', 'sistema', 'Caso criado'), item(AGORA, 'cliente', 'Anuência do cliente: NÃO')]);

  // os pares que o CRM grava de fato: a transição escreve a data e, no mesmo pedido, registra o evento do mesmo tipo
  const trab = c.novoCaso({ funil: 'Trabalhista', empresa: null, campos: { DATE_CREATE: '2026-11-10T12:00:00.000Z', COMERCIAL: String(COMERCIAL), DISTEM: AGORA } });
  const criado = item('2026-11-10T12:00:00.000Z', 'sistema', 'Caso criado'), pasta = item(AGORA, 'documento', 'Pasta enviada para a advogada', 'Para Dra. Beatriz Lopes');
  assert.deepEqual(await S.historico.doCaso(c.coord, trab), [criado, pasta]);
  c.avancar(1200);    // o evento sai um pouco depois da data: é o tempo de o Bitrix24 gravar o negócio
  await S.historico.registrar(c.coord, { casoId: trab, tipo: 'coordenador', titulo: 'Anotação da coordenação' });
  const anotacao = item('2026-12-03T13:00:01.200Z', 'coordenador', 'Anotação da coordenação', '', 'Carlos Mendes', 'crm');
  assert.deepEqual(await S.historico.doCaso(c.coord, trab), [criado, pasta, anotacao], 'no trabalhista a pasta enviada é do tipo documento: evento da coordenação não é o mesmo fato');
  await S.historico.registrar(c.comercial, { casoId: trab, tipo: 'documento', titulo: 'Pasta enviada para a advogada', texto: 'Para Dra. Beatriz Lopes' });
  assert.deepEqual(await S.historico.doCaso(c.coord, trab), [criado, anotacao, item('2026-12-03T13:00:01.200Z', 'documento', 'Pasta enviada para a advogada', 'Para Dra. Beatriz Lopes', 'Lúcia Andrade', 'crm')]);
  c.semAvisos();
});

test('historico.doCaso no funil Trabalhista e na defesa da empresa: os marcos de cada um', async (t) => {
  const c = await cena(t);
  const trab = c.novoCaso({ funil: 'Trabalhista', empresa: null, cliente: 'Marcos Vinícius Teixeira', campos: {
    DATE_CREATE: '2026-11-02T12:00:00.000Z', ORIGEM: 'Lead de tráfego', COMERCIAL: String(COMERCIAL), CONTENVEM: '2026-11-03T12:00:00.000Z', CONTASSEM: '2026-11-04T12:00:00.000Z',
    DISTEM: '2026-11-05T12:00:00.000Z', PROTEM: '2026-11-20T12:00:00.000Z', PROCESSO: '0000001-11.2026.5.02.0001', FASEEM: '2026-11-28T12:00:00.000Z', FASEDET: 'Audiência inicial designada' } });
  const esperado = [
    item('2026-11-02T12:00:00.000Z', 'sistema', 'Caso criado', 'Origem: Lead de tráfego'),
    item('2026-11-03T12:00:00.000Z', 'cliente', 'Contrato enviado ao cliente'),
    item('2026-11-04T12:00:00.000Z', 'cliente', 'Contrato assinado'),
    item('2026-11-05T12:00:00.000Z', 'documento', 'Pasta enviada para a advogada', 'Para Dra. Beatriz Lopes'),             // no trabalhista quem envia a pasta é o comercial
    item('2026-11-20T12:00:00.000Z', 'processo', 'Petição inicial protocolada', 'Processo 0000001-11.2026.5.02.0001'),
    item('2026-11-28T12:00:00.000Z', 'processo', 'Fase do processo: Audiência inicial designada'),        // no trabalhista a fase é o texto de FASEDET
  ];
  for (const quem of [c.diretor, c.coord, c.adm, c.comercial, c.bia]) assert.deepEqual(await S.historico.doCaso(quem, trab), esperado);
  assert.deepEqual(await S.historico.doCaso(c.comercial, trab, { funil: 'Trabalhista' }), esperado);

  const defesa = c.novoCaso({ contato: 0, tese: 'Defesa da empresa', titulo: 'Defesa — Banco Alfa x Revisa Mais', advogado: null, campos: {
    DATE_CREATE: '2026-11-02T12:00:00.000Z', ORIGEM: 'Defesa captada', CAPTEM: '2026-11-02T12:10:00.000Z', CAPTFORMA: 'IA', ENVEM: '2026-11-06T12:00:00.000Z', PROTEM: '2026-11-20T12:00:00.000Z' } });
  assert.deepEqual(await S.historico.doCaso(c.coord, defesa), [
    item('2026-11-02T12:00:00.000Z', 'sistema', 'Caso criado', 'Origem: Defesa captada'),
    item('2026-11-02T12:10:00.000Z', 'sistema', 'Processo captado', 'Captação: IA'),
    item('2026-11-06T12:00:00.000Z', 'parceira', 'Defesa enviada pela parceira', 'Revisa Mais Consultoria'),
    item('2026-11-20T12:00:00.000Z', 'processo', 'Defesa protocolada'),
  ]);
  c.semAvisos();
});

test('historico.doCaso: quem vê o histórico; caso que não existe é 404; Bitrix24 falhando é 502', async (t) => {
  const c = await cena(t);
  const dela = c.novoCaso(), daRenata = c.novoCaso({ advogado: RENATA }), semDono = c.novoCaso({ advogado: null });
  const trabDaRenata = c.novoCaso({ funil: 'Trabalhista', empresa: null, advogado: RENATA });
  const chamado = c.f.novo('Chamados', 'Aberto', { TITLE: 'Chamado', COMPANY_ID: c.RM });
  const ok = async (quem, caso, opcoes) => assert.ok(Array.isArray(await S.historico.doCaso(quem, caso, opcoes)));
  // diretoria e coordenações veem qualquer caso; o comercial (que consulta prazos) vê os do funil trabalhista, e os de Indicações,
  // funil que o perfil dele não tem, para ele não existem — o "ver" de prazos não abre o histórico de um funil fora do perfil
  for (const quem of [c.diretor, c.coord, c.adm]) for (const caso of [dela, daRenata, semDono, trabDaRenata]) await ok(quem, caso);
  await ok(c.comercial, trabDaRenata);
  for (const caso of [dela, daRenata, semDono]) {
    await c.recusa(() => S.historico.doCaso(c.comercial, caso), 404, 'Caso não encontrado.');
    await c.recusa(() => S.historico.doCaso(c.comercial, caso, { funil: 'Indicações' }), 404, 'Caso não encontrado.');
  }
  // o financeiro não tem o módulo do caso nem o de prazos
  for (const caso of [dela, trabDaRenata, 999999]) await c.recusa(() => S.historico.doCaso(c.fin, caso), 403, SEM_ACESSO);
  // o advogado vê o caso dele; o dos outros, para ele, não existe…
  await ok(c.bia, dela);
  await ok(c.renata, daRenata);
  await ok(c.renata, trabDaRenata);
  for (const caso of [daRenata, semDono, trabDaRenata]) await c.recusa(() => S.historico.doCaso(c.bia, caso), 404, 'Caso não encontrado.');
  await c.recusa(() => S.historico.doCaso(c.renata, dela), 404, 'Caso não encontrado.');
  // …a não ser que tenha (ou tenha tido) prazo nele
  const prazo = (await c.novoPrazo({ caso: daRenata, dados: { advogadoId: BEATRIZ } })).id;
  await ok(c.bia, daRenata);
  await S.prazos.cancelar(c.coord, prazo, 'Prazo lançado no caso errado');
  await ok(c.bia, daRenata);

  for (const naoHa of [999999, 'abc', undefined, null, 0, -1, chamado]) await c.recusa(() => S.historico.doCaso(c.coord, naoHa), 404, 'Caso não encontrado.');
  await c.recusa(() => S.historico.doCaso(c.coord, dela, { funil: 'Trabalhista' }), 404, 'Caso não encontrado.');
  await c.recusa(() => S.historico.doCaso(c.coord, trabDaRenata, { funil: 'Indicações' }), 404, 'Caso não encontrado.');
  await c.recusa(() => S.historico.doCaso(c.coord, dela, { funil: 'Chamados' }), 404, 'Caso não encontrado.');
  c.limparAvisos();
  for (const metodo of ['crm.deal.get', 'crm.timeline.comment.list', 'crm.company.get', 'crm.deal.userfield.list', 'user.get']) {
    await c.falhar(metodo);
    await c.recusa(() => S.historico.doCaso(c.coord, dela), 502, FORA);
  }
  await ok(c.coord, dela);
});

test('historico.doCaso com o negócio já lido (o d de D.casoPorId): não relê o caso, e quem vê o histórico continua conferido', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso(), daRenata = c.novoCaso({ advogado: RENATA }), trab = c.novoCaso({ funil: 'Trabalhista', empresa: null });
  await S.historico.registrar(c.coord, { casoId: caso, tipo: 'anotacao', titulo: 'Contato com o cliente', texto: 'Cliente confirmou os dados.' });
  const d = await c.bruto(caso), outro = await c.bruto(daRenata), dTrab = await c.bruto(trab);
  const relido = await S.historico.doCaso(c.bia, caso);
  assert.ok(relido.some((e) => e.titulo === 'Contato com o cliente'));
  c.f.chamadas.length = 0;
  assert.deepEqual(await S.historico.doCaso(c.bia, caso, { negocio: d }), relido, 'o mesmo histórico');
  assert.deepEqual(await S.historico.doCaso(c.bia, caso, { funil: 'Indicações', negocio: d }), relido);
  assert.deepEqual(await S.historico.doCaso(c.coord, trab, { funil: 'Trabalhista', negocio: dTrab }), await S.historico.doCaso(c.coord, trab));
  c.f.chamadas.length = 0;
  await S.historico.doCaso(c.bia, caso, { negocio: d });
  assert.equal(c.chamadas('crm.deal.get'), 0, 'com o negócio, o caso não é lido de novo');

  // o negócio tem de ser o deste caso: outro é engano de quem programa
  for (const ruim of [outro, { ...d, ID: String(daRenata) }, { ...d, ID: undefined }, 5, 'abc', [d]]) {
    await c.recusa(() => S.historico.doCaso(c.coord, caso, { negocio: ruim }), undefined, 'historico.doCaso: o negócio passado não é o deste caso.');
  }
  // de outro funil, ou que não é caso: o mesmo 404 da leitura
  await c.recusa(() => S.historico.doCaso(c.coord, caso, { funil: 'Trabalhista', negocio: d }), 404, 'Caso não encontrado.');
  await c.recusa(() => S.historico.doCaso(c.coord, trab, { funil: 'Indicações', negocio: dTrab }), 404, 'Caso não encontrado.');
  const chamado = c.f.novo('Chamados', 'Aberto', { TITLE: 'Chamado', COMPANY_ID: c.RM });
  const dChamado = await c.f.bx.negocio(chamado, 'Chamados');
  await c.recusa(() => S.historico.doCaso(c.coord, chamado, { negocio: dChamado }), 404, 'Caso não encontrado.');
  // quem vê: o mesmo de sem o negócio
  c.f.chamadas.length = 0;
  await c.recusa(() => S.historico.doCaso(c.renata, caso, { negocio: d }), 404, 'Caso não encontrado.');
  await c.recusa(() => S.historico.doCaso(c.bia, daRenata, { negocio: outro }), 404, 'Caso não encontrado.');
  await c.recusa(() => S.historico.doCaso(c.fin, caso, { negocio: d }), 403, SEM_ACESSO);
  await c.recusa(() => S.historico.doCaso(c.comercial, caso, { negocio: d }), 404, 'Caso não encontrado.');
  assert.equal(c.chamadas('crm.deal.get'), 0);
  assert.ok(Array.isArray(await S.historico.doCaso(c.renata, daRenata, { negocio: outro })));
  assert.deepEqual(await S.historico.doCaso(c.comercial, trab, { negocio: dTrab }), await S.historico.doCaso(c.coord, trab), 'o caso trabalhista o comercial vê');
});

test('historico.registrar: texto só com caracteres invisíveis é texto vazio, e nada sem algo para ler sai para a parceira', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso();
  const INVISIVEIS = '\u200B\u2066\u2069\u202E\u3164\u2800\u00AD\u115F';
  for (const paraParceira of [false, true]) {
    await c.recusa(() => S.historico.registrar(c.coord, { casoId: caso, tipo: 'parceira', titulo: INVISIVEIS, texto: 'Mensagem com conteúdo.', paraParceira }), 400, 'Título: preencha.');
    await c.recusa(() => S.historico.registrar(c.coord, { casoId: caso, tipo: 'parceira', titulo: ` ${INVISIVEIS}\n `, paraParceira }), 400, 'Título: preencha.');
  }
  assert.deepEqual(c.comentariosDe(caso), []);
  // texto só invisível vale como "sem texto": para a parceira vai o título, nunca o invisível
  await S.historico.registrar(c.coord, { casoId: caso, tipo: 'parceira', titulo: 'Documentos recebidos', texto: INVISIVEIS, paraParceira: true });
  assert.deepEqual(c.comentariosDe(caso), [`${B.MARCA_DEXSATA} Documentos recebidos`]);
  assert.equal(c.eventos(caso).at(-1).titulo, 'Documentos recebidos');
  assert.ok(!c.eventos(caso).at(-1).texto, 'o texto invisível não é gravado');
  // as marcas que mudam a direção do texto saem do que se grava e do que a parceira lê
  await S.historico.registrar(c.coord, { casoId: caso, tipo: 'parceira', titulo: 'Recado \u202Einvertido\u202C', texto: 'Pagamento \u2066confirmado\u2069 hoje.', paraParceira: true });
  assert.equal(c.comentariosDe(caso).at(-1), `${B.MARCA_DEXSATA} Pagamento confirmado hoje.`);
  parte(c.eventos(caso).at(-1), { titulo: 'Recado invertido', texto: 'Pagamento confirmado hoje.' });
  assert.deepEqual((await c.observacoes(caso)).at(-1), { de: 'dexsata', texto: 'Pagamento confirmado hoje.' });
});

// ================= Tempo de trabalho =================
test('tempo.registrar: o tempo indireto é de quem lança; o tempo de peça é do prazo e soma nele', async (t) => {
  const c = await cena(t);
  const { id: prazo } = await c.novoPrazo();
  const um = S.tempo.registrar(c.bia, { categoria: 'conferencia', minutos: 30 });
  assert.ok(Number.isInteger(um) && um > 0, 'devolve o id do lançamento');
  const dois = S.tempo.registrar(c.bia, { categoria: 'conferencia', minutos: '45' });              // cada chamada soma: é um novo lançamento
  assert.notEqual(dois, um);
  S.tempo.registrar(c.bia, { categoria: 'ia', prazoId: prazo, minutos: 10 });
  S.tempo.registrar(c.coord, { categoria: 'audiencia', minutos: 120 });
  S.tempo.registrar(c.bia, { categoria: 'reuniao', minutos: 1440, prazoId: '' });
  assert.deepEqual(c.tempos(), [
    { usuario_id: '905', data: HOJE, categoria: 'conferencia', prazo_id: null, minutos: 30 },
    { usuario_id: '905', data: HOJE, categoria: 'conferencia', prazo_id: null, minutos: 45 },
    { usuario_id: '905', data: HOJE, categoria: 'ia', prazo_id: prazo, minutos: 10 },
    { usuario_id: '902', data: HOJE, categoria: 'audiencia', prazo_id: null, minutos: 120 },
    { usuario_id: '905', data: HOJE, categoria: 'reuniao', prazo_id: null, minutos: 1440 },
  ]);
  assert.equal(c.prazo(prazo).minutos, null, 'tempo indireto não entra no tempo da peça');
  assert.deepEqual(c.auditoria('tempo.').slice(0, 3), [
    { quem_id: '905', quem_nome: 'Dra. Beatriz Lopes', acao: 'tempo.registrar', alvo: `tempo:${um}`, detalhe: { categoria: 'conferencia', minutos: 30, prazoId: null } },
    { quem_id: '905', quem_nome: 'Dra. Beatriz Lopes', acao: 'tempo.registrar', alvo: `tempo:${dois}`, detalhe: { categoria: 'conferencia', minutos: 45, prazoId: null } },
    { quem_id: '905', quem_nome: 'Dra. Beatriz Lopes', acao: 'tempo.registrar', alvo: `tempo:${dois + 1}`, detalhe: { categoria: 'ia', minutos: 10, prazoId: prazo } },
  ]);
  assert.deepEqual(S.tempo.CATEGORIAS, ['peca', 'conferencia', 'ia', 'audiencia', 'reuniao']);

  // tempo de peça: conta para o advogado do prazo, mesmo lançado pelo coordenador, e fica somado no prazo
  S.tempo.registrar(c.bia, { categoria: 'peca', prazoId: prazo, minutos: 40 });
  S.tempo.registrar(c.coord, { categoria: 'peca', prazoId: String(prazo), minutos: 25 });
  assert.deepEqual(c.tempos().slice(5), [{ usuario_id: '905', data: HOJE, categoria: 'peca', prazo_id: prazo, minutos: 40 }, { usuario_id: '905', data: HOJE, categoria: 'peca', prazo_id: prazo, minutos: 25 }]);
  assert.equal(c.prazo(prazo).minutos, 65);
  assert.deepEqual(c.auditoria('tempo.').at(-1), { quem_id: '902', quem_nome: 'Carlos Mendes', acao: 'tempo.registrar', alvo: `tempo:${dois + 5}`, detalhe: { categoria: 'peca', minutos: 25, prazoId: prazo } });

  // o dia do lançamento é o de Brasília: 23h30 ainda é hoje; 00h30 já é amanhã
  c.irPara('2026-12-04T02:30:00.000Z');
  S.tempo.registrar(c.bia, { categoria: 'ia', minutos: 5 });
  c.irPara('2026-12-04T03:30:00.000Z');
  S.tempo.registrar(c.bia, { categoria: 'ia', minutos: 6 });
  assert.deepEqual(c.tempos().slice(-2).map((x) => [x.data, x.minutos]), [[HOJE, 5], ['2026-12-04', 6]]);
  assert.deepEqual(c.eventos(c.prazo(prazo).caso_id).map((e) => e.titulo), ['Prazo criado'], 'lançar tempo não vai para o histórico do caso');
  c.semAvisos();
});

test('tempo.registrar depois do prazo cumprido: o primeiro lançamento real entra no lugar do tempo-padrão', async (t) => {
  const c = await cena(t);
  const { id } = await c.novoPrazo();                       // Réplica: N2, 90 min de tempo-padrão
  await S.prazos.cumprir(c.bia, id, { semProtocolo: 'Protocolo feito no balcão da vara' });
  assert.deepEqual(c.tempos(), [{ usuario_id: '905', data: HOJE, categoria: 'peca', prazo_id: id, minutos: 90 }]);
  assert.equal(c.prazo(id).minutos, null);
  const lancamento = S.tempo.registrar(c.bia, { categoria: 'peca', prazoId: id, minutos: 70 });
  assert.deepEqual(c.tempos(), [{ usuario_id: '905', data: HOJE, categoria: 'peca', prazo_id: id, minutos: 70 }], 'o padrão deu lugar ao real: não somou');
  assert.equal(lancamento, c.db.get('SELECT id FROM tempos').id);
  assert.equal(c.prazo(id).minutos, 70);
  S.tempo.registrar(c.coord, { categoria: 'peca', prazoId: id, minutos: 20 });              // daí em diante, soma
  assert.deepEqual(c.tempos().map((x) => [x.usuario_id, x.minutos]), [['905', 70], ['905', 20]]);
  assert.equal(c.prazo(id).minutos, 90);
  // tempo indireto ligado a um prazo já cancelado vale (a conferência aconteceu)
  const cancelado = c.prazoNoBanco({ status: 'cancelado' });
  S.tempo.registrar(c.bia, { categoria: 'conferencia', prazoId: cancelado, minutos: 15 });
  assert.deepEqual(c.tempos().at(-1), { usuario_id: '905', data: HOJE, categoria: 'conferencia', prazo_id: cancelado, minutos: 15 });
});

test('tempo.registrar recusa perfil, prazo alheio ou cancelado e entrada inválida, sem gravar nada', async (t) => {
  const c = await cena(t);
  const daRenata = c.prazoNoBanco({ advogado_id: '907', advogado_nome: 'Dra. Renata Moura' }), cancelado = c.prazoNoBanco({ status: 'cancelado' });
  for (const quem of [c.adm, c.fin, c.comercial]) await c.recusa(() => S.tempo.registrar(quem, { categoria: 'conferencia', minutos: 30 }), 403, SEM_ACESSO);
  await c.recusa(() => S.tempo.registrar(c.bia, { categoria: 'peca', prazoId: daRenata, minutos: 30 }), 404, 'Prazo não encontrado.');
  await c.recusa(() => S.tempo.registrar(c.bia, { categoria: 'ia', prazoId: daRenata, minutos: 30 }), 404, 'Prazo não encontrado.');
  await c.recusa(() => S.tempo.registrar(c.coord, { categoria: 'peca', prazoId: 9999, minutos: 30 }), 404, 'Prazo não encontrado.');
  await c.recusa(() => S.tempo.registrar(c.bia, { categoria: 'peca', prazoId: cancelado, minutos: 30 }), 409, 'Este prazo foi cancelado: não recebe tempo de peça.');
  for (const [dados, mensagem] of [
    [undefined, 'Categoria: escolha uma das opções.'], ['peca', 'Categoria: escolha uma das opções.'], [{ minutos: 30 }, 'Categoria: escolha uma das opções.'],
    [{ categoria: 'almoço', minutos: 30 }, 'Categoria: escolha uma das opções.'], [{ categoria: ['ia'], minutos: 30 }, 'Categoria: escolha uma das opções.'],
    [{ categoria: 'peca', minutos: 30 }, 'Prazo: informe.'], [{ categoria: 'peca', prazoId: 0, minutos: 30 }, 'Prazo: informe.'],
    [{ categoria: 'peca', prazoId: 'x', minutos: 30 }, 'Prazo: identificador inválido.'], [{ categoria: 'ia', prazoId: 'x', minutos: 30 }, 'Prazo: identificador inválido.'],
    ...[undefined, null, '', 0, -5, 1441, 1.5, '1,5', 'abc', '99999', NaN, Infinity, true, [30]].map((minutos) => [{ categoria: 'conferencia', minutos }, 'Minutos: informe um número inteiro de 1 a 1440.']),
  ]) await c.recusa(() => S.tempo.registrar(c.bia, dados), 400, mensagem);
  assert.deepEqual(c.tempos(), []);
});

const SEM_INDIRETO = { conferencia: 0, ia: 0, audiencia: 0, reuniao: 0, total: 0 };
const SEM_NADA = { n1: 0, n2: 0, n3: 0, minPadrao: 0, minLiquido: 0, minIndireto: SEM_INDIRETO, atrasados: 0, reagendados: 0, indice: null, real: { N1: null, N2: null, N3: null }, reagendadosPct: null };

test('tempo.indice: prazos cumpridos na janela de dias úteis, padrão × líquido das mesmas peças, tempo indireto, atrasados e reagendamentos', async (t) => {
  const c = await cena(t);
  const peca = (prazo, minutos, usuario = '905', data = '2026-12-01') => c.db.ins('tempos', { usuario_id: usuario, data, categoria: 'peca', prazo_id: prazo, minutos });
  const indireto = (usuario, categoria, minutos, data) => c.db.ins('tempos', { usuario_id: usuario, data, categoria, prazo_id: null, minutos });
  const cumprido = (o) => c.prazoNoBanco({ status: 'cumprido', ...o });
  const RENATA_ = { advogado_id: '907', advogado_nome: 'Dra. Renata Moura' };

  // Dra. Beatriz: três peças na janela (30 dias úteis terminando hoje: de 21/10 a 03/12), uma de cada nível
  peca(cumprido({ tipo: 'Réplica', nivel: 'N2', cumprido_em: '2026-12-01T15:00:00.000Z', reagendamentos: 1 }), 100);
  peca(cumprido({ tipo: 'Manifestação', nivel: 'N3', cumprido_em: '2026-11-25T12:00:00.000Z' }), 50);
  peca(cumprido({ tipo: 'Recurso especial', nivel: 'N1', cumprido_em: '2026-10-21T03:00:00.000Z' }), 130, '905', '2026-10-15');   // 00h de 21/10 em Brasília: o primeiro instante da janela; o tempo foi lançado antes dela e conta, porque é desta peça
  peca(cumprido({ tipo: 'Réplica', nivel: 'N2', cumprido_em: '2026-10-21T02:59:59.000Z', reagendamentos: 5 }), 500);            // 23h59 de 20/10 em Brasília: fora, e o tempo dela (lançado dentro da janela) também
  c.prazoNoBanco({ data_interna: '2026-12-01', reagendamentos: 2 });                                    // aberto e vencido: atrasado
  c.prazoNoBanco({ data_interna: HOJE });                                                              // vence hoje: não é atraso
  c.prazoNoBanco({ data_interna: '2026-11-30', status: 'com_supervisor' });                            // com o supervisor: saiu da fila do advogado
  c.prazoNoBanco({ data_interna: '2026-11-30', status: 'cancelado', reagendamentos: 4 });              // cancelado não conta em nada
  c.prazoNoBanco({ data_interna: '2026-11-30', advogado_id: null, advogado_nome: null });              // sem advogado: não é de ninguém
  indireto('905', 'conferencia', 60, '2026-12-02'); indireto('905', 'ia', 30, '2026-11-10'); indireto('905', 'audiencia', 45, '2026-10-21'); indireto('905', 'reuniao', 15, HOJE);
  indireto('905', 'conferencia', 999, '2026-10-20');                                                   // um dia antes da janela
  indireto('905', 'peca', 20, '2026-12-02');                                                           // tempo de peça lançado sem prazo: entra como líquido
  indireto('902', 'reuniao', 300, HOJE);                                                               // o coordenador não é advogado nem tem prazo: fora do índice
  // Dra. Renata: uma peça N3 e uma sem nível gravado (vale o do tipo: Apelação é N2)
  peca(cumprido({ ...RENATA_, tipo: 'Manifestação', nivel: 'N3', cumprido_em: '2026-12-02T12:00:00.000Z' }), 30, '907');
  peca(cumprido({ ...RENATA_, tipo: 'Apelação', nivel: null, cumprido_em: '2026-12-02T13:00:00.000Z' }), 90, '907');
  // Dr. André: peça cumprida sem nenhum tempo lançado (dado antigo): conta no padrão, não há líquido
  cumprido({ advogado_id: '908', advogado_nome: 'Dr. André Melo', tipo: 'Réplica', nivel: 'N2', cumprido_em: '2026-11-20T12:00:00.000Z' });
  // quem saiu do escritório: inativo sem prazo some; inativo (ou fora do cadastro) com prazo aparece
  c.db.run("UPDATE colaboradores SET ativo = 0 WHERE bitrix_id IN ('909', '910')");
  peca(cumprido({ advogado_id: '909', advogado_nome: 'Juliana (nome antigo)', tipo: 'Provas', nivel: 'N3', cumprido_em: '2026-11-18T12:00:00.000Z' }), 45, '909');
  c.prazoNoBanco({ advogado_id: '950', advogado_nome: 'Dr. Antigo', data_interna: '2026-11-27' });
  const antes = c.foto();

  const esperado = [
    { advogadoId: '909', nome: 'Dra. Juliana Reis', ...SEM_NADA, n3: 1, minPadrao: 60, minLiquido: 45, indice: 1.33, real: { N1: null, N2: null, N3: 45 }, reagendadosPct: 0 },
    { advogadoId: '907', nome: 'Dra. Renata Moura', ...SEM_NADA, n2: 1, n3: 1, minPadrao: 150, minLiquido: 120, indice: 1.25, real: { N1: null, N2: 90, N3: 30 }, reagendadosPct: 0 },
    { advogadoId: '905', nome: 'Dra. Beatriz Lopes', n1: 1, n2: 1, n3: 1, minPadrao: 270, minLiquido: 300, minIndireto: { conferencia: 60, ia: 30, audiencia: 45, reuniao: 15, total: 150 },
      atrasados: 1, reagendados: 3, indice: 0.9, real: { N1: 130, N2: 100, N3: 50 }, reagendadosPct: 33 },
    { advogadoId: '908', nome: 'Dr. André Melo', ...SEM_NADA, n2: 1, minPadrao: 90, reagendadosPct: 0 },
    { advogadoId: '950', nome: 'Dr. Antigo', ...SEM_NADA, atrasados: 1, reagendadosPct: 0 },
  ];
  // do maior índice para o menor; sem índice no fim, por nome
  assert.deepEqual(S.tempo.indice(c.coord), esperado);
  for (const opcoes of [undefined, null, {}, { dias: 30 }, { dias: '30' }, { dias: null }, { dias: '' }]) assert.deepEqual(S.tempo.indice(c.diretor, opcoes), esperado);
  assert.deepEqual(S.tempo.indice(c.adm), esperado, 'a coordenação administrativa consulta');
  assert.deepEqual(S.tempo.indice(c.comercial), [], 'o comercial só veria a própria linha, e ele não tem prazos');
  assert.deepEqual(c.foto(), antes, 'ler o índice não grava');

  // janela de 3 dias úteis (01, 02 e 03/12)
  const bia3 = S.tempo.indice(c.coord, { dias: 3 }).find((a) => a.advogadoId === '905');
  assert.deepEqual(bia3, { advogadoId: '905', nome: 'Dra. Beatriz Lopes', ...SEM_NADA, n2: 1, minPadrao: 90, minLiquido: 120, minIndireto: { ...SEM_INDIRETO, conferencia: 60, reuniao: 15, total: 75 },
    atrasados: 1, reagendados: 3, indice: 0.75, real: { N1: null, N2: 100, N3: null }, reagendadosPct: 50 });
  // só hoje: nada cumprido; os atrasados e os reagendamentos dos prazos em curso continuam lá
  const biaHoje = S.tempo.indice(c.coord, { dias: 1 }).find((a) => a.advogadoId === '905');
  assert.deepEqual(biaHoje, { advogadoId: '905', nome: 'Dra. Beatriz Lopes', ...SEM_NADA, minIndireto: { ...SEM_INDIRETO, reuniao: 15, total: 15 }, atrasados: 1, reagendados: 2, reagendadosPct: 33 });
  // janela maior alcança a peça de 20/10
  const bia40 = S.tempo.indice(c.coord, { dias: 40 }).find((a) => a.advogadoId === '905');
  parte(bia40, { n1: 1, n2: 2, n3: 1, minPadrao: 360, minLiquido: 800, indice: 0.45, reagendados: 8, real: { N1: 130, N2: 300, N3: 50 } });
  assert.equal(bia40.minIndireto.conferencia, 1059);

  for (const quem of [c.bia, c.fin, c.renata]) await c.recusa(() => S.tempo.indice(quem), 403, SEM_ACESSO);
  for (const opcoes of ['30', 30, [30], { dias: 0 }, { dias: -1 }, { dias: 367 }, { dias: 1.5 }, { dias: 'trinta' }, { dias: [30] }, { dias: {} }]) {
    await c.recusa(() => S.tempo.indice(c.coord, opcoes), 400, 'Dias: informe um número inteiro de 1 a 366.');
  }
});

test('tempo.indice no fim de semana: a janela termina no último dia útil; sem nenhum prazo, uma linha zerada por advogado ativo', async (t) => {
  const c = await cena(t, { hora: '2026-12-05T13:00:00.000Z' });          // sábado
  const zerado = S.tempo.indice(c.coord);
  assert.deepEqual(zerado.map((a) => a.nome), ['Dr. André Melo', 'Dr. Rodrigo Pires', 'Dra. Beatriz Lopes', 'Dra. Juliana Reis', 'Dra. Renata Moura']);
  for (const a of zerado) assert.deepEqual(a, { advogadoId: a.advogadoId, nome: a.nome, ...SEM_NADA });
  const sexta = c.prazoNoBanco({ status: 'cumprido', tipo: 'Réplica', nivel: 'N2', cumprido_em: '2026-12-04T20:00:00.000Z' });
  c.prazoNoBanco({ status: 'cumprido', tipo: 'Réplica', nivel: 'N2', cumprido_em: '2026-12-03T20:00:00.000Z' });     // quinta: fora da janela de 1 dia útil
  c.db.ins('tempos', { usuario_id: '905', data: '2026-12-04', categoria: 'peca', prazo_id: sexta, minutos: 60 });
  parte(S.tempo.indice(c.coord, { dias: 1 })[0], { advogadoId: '905', n2: 1, minPadrao: 90, minLiquido: 60, indice: 1.5 });
  parte(S.tempo.indice(c.coord, { dias: 2 })[0], { advogadoId: '905', n2: 2, minPadrao: 180, minLiquido: 60, indice: 3 });
});

test('tempo.indice de ponta a ponta: o que os serviços gravam (cumprir, registrar, reagendar, transferir) é o que o índice lê', async (t) => {
  const c = await cena(t);
  const um = (await c.novoPrazo()).id, dois = (await c.novoPrazo({ dados: { tipo: 'Manifestação' } })).id, tres = (await c.novoPrazo({ dados: { tipo: 'Recurso especial' } })).id;
  S.tempo.registrar(c.bia, { categoria: 'peca', prazoId: um, minutos: 60 });
  await S.prazos.cumprir(c.bia, um, { semProtocolo: 'Protocolo feito no balcão da vara' });           // N2 com 60 min reais
  await S.prazos.cumprir(c.bia, dois, { semProtocolo: 'Manifestação feita em audiência' });           // N3 sem tempo lançado: vale o padrão (60)
  await S.prazos.reagendar(c.bia, tres, { data: '2026-12-08', motivo: 'Aguardando o acórdão ser publicado' });
  S.tempo.registrar(c.bia, { categoria: 'peca', prazoId: tres, minutos: 30 });
  await S.prazos.transferir(c.coord, tres, RENATA);                                                     // em curso: o tempo já lançado segue o prazo
  S.tempo.registrar(c.bia, { categoria: 'conferencia', minutos: 20 });
  const linhas = S.tempo.indice(c.coord);
  assert.deepEqual(linhas.find((a) => a.advogadoId === '905'), { advogadoId: '905', nome: 'Dra. Beatriz Lopes', ...SEM_NADA, n2: 1, n3: 1, minPadrao: 150, minLiquido: 120, indice: 1.25,
    minIndireto: { ...SEM_INDIRETO, conferencia: 20, total: 20 }, real: { N1: null, N2: 60, N3: 60 }, reagendadosPct: 0 });
  assert.deepEqual(linhas.find((a) => a.advogadoId === '907'), { advogadoId: '907', nome: 'Dra. Renata Moura', ...SEM_NADA, reagendados: 1, reagendadosPct: 100 });
  assert.equal(linhas[0].advogadoId, '905');
});

// ================= Arquivos do caso =================
const CLIENTE = 'DEXSATA/Clientes/52998224725 - Ana Paula Ribeiro';

test('arquivos.pasta cria a pasta do caso no caminho que o Portal usa, guarda o id no negócio e reaproveita o que existe', async (t) => {
  const c = await cena(t);
  const contato = c.f.contato({ nome: 'Ana Paula Ribeiro', cpf: '529.982.247-25' });
  const caso = c.novoCaso({ contato, numero: 'SOL-2026-0101' });
  const d = await c.bruto(caso);
  const protocolos = await S.arquivos.pasta(c.bia, d, 'Protocolos');
  assert.equal(c.caminho(protocolos), `${CLIENTE}/SOL-2026-0101/Protocolos`);
  const raiz = Number(c.f.pastas.get(protocolos).PARENT_ID);
  assert.equal(c.guardado(caso)[dx('PASTA')], String(raiz), 'o id da pasta do caso fica no negócio, como o Bitrix24 guarda um campo inteiro');
  assert.equal(d[dx('PASTA')], String(raiz), 'e no negócio que quem chamou tem na mão');
  // de novo, com o mesmo negócio ou com ele relido: nada é criado nem regravado
  const antes = c.foto();
  assert.equal(await S.arquivos.pasta(c.bia, d, 'Protocolos'), protocolos);
  assert.equal(await S.arquivos.pasta(c.coord, await c.bruto(caso), 'Protocolos'), protocolos);
  assert.deepEqual(c.foto(), antes);
  // as outras categorias: só a subpasta de cada uma, debaixo da mesma pasta do caso
  for (const categoria of B.CATEGORIAS_DRIVE) assert.equal(c.caminho(await S.arquivos.pasta(c.bia, d, categoria)), `${CLIENTE}/SOL-2026-0101/${categoria}`);
  assert.equal(c.chamadas('crm.deal.update'), 1, 'o negócio foi gravado uma vez só');

  // o Portal chega primeiro num segundo caso do mesmo cliente (a parceira anexa um documento): a pasta do cliente é a mesma
  const outro = c.novoCaso({ contato, numero: 'SOL-2026-0102', etapa: 'Rascunho' });
  await c.portal.anexar(c.RM, outro, 'procuracao', 'procuracao.pdf', PDF);
  const doPortal = Number(c.guardado(outro)[dx('PASTA')]);
  assert.equal(c.caminho(doPortal), `${CLIENTE}/SOL-2026-0102`);
  // e o CRM continua na pasta que o Portal criou
  assert.equal(c.caminho(await S.arquivos.pasta(c.bia, await c.bruto(outro), 'Protocolos')), `${CLIENTE}/SOL-2026-0102/Protocolos`);
  // ao contrário também: o CRM cria a pasta do caso, o Portal guarda nela
  const terceiro = c.novoCaso({ contato, numero: 'SOL-2026-0103', etapa: 'Rascunho' });
  const pedido = await S.arquivos.pasta(c.bia, await c.bruto(terceiro), 'Pedido da parceira');
  await c.portal.anexar(c.RM, terceiro, 'procuracao', 'procuracao.pdf', PDF);
  assert.deepEqual(c.arquivosEm(pedido), ['01 - procuracao.pdf']);
  const emClientes = [...c.f.pastas.values()].filter((p) => Number(p.PARENT_ID) === IDS.drive.Clientes).map((p) => p.NAME);
  assert.deepEqual(emClientes, ['52998224725 - Ana Paula Ribeiro'], 'uma pasta só para o cliente, com os três casos dentro');
  assert.deepEqual(c.eventos(caso), [], 'criar pasta não é fato do histórico');
  c.semAvisos();
});

test('arquivos.pasta: defesa sem cliente, caso sem número, cliente sem CPF e a pasta guardada que sumiu do Drive', async (t) => {
  const c = await cena(t);
  const defesa = c.novoCaso({ contato: 0, tese: 'Defesa da empresa', numero: 'DEF-2026-0001' });
  assert.equal(c.caminho(await S.arquivos.pasta(c.bia, await c.bruto(defesa), 'Juízo e decisões')), `DEXSATA/Clientes/Empresa ${c.RM}/DEF-2026-0001/Juízo e decisões`);
  const semNumero = c.novoCaso({ numero: '', cliente: 'José da Silva', cpf: '' });
  assert.equal(c.caminho(await S.arquivos.pasta(c.bia, await c.bruto(semNumero), 'Protocolos')), `DEXSATA/Clientes/sem-cpf - José da Silva/Caso ${semNumero}/Protocolos`);
  const semNinguem = c.novoCaso({ funil: 'Trabalhista', contato: 0, empresa: null, numero: 'TRB-2026-0001' });
  assert.equal(c.caminho(await S.arquivos.pasta(c.bia, await c.bruto(semNinguem), 'Protocolos')), 'DEXSATA/Clientes/Sem cliente/TRB-2026-0001/Protocolos');
  // nome com caractere que o Drive não aceita passa pela mesma limpeza do Portal
  const barra = c.novoCaso({ numero: 'SOL/2026:0009', cliente: 'Maria "Lia" Souza', cpf: '111.444.777-35' });
  assert.equal(c.caminho(await S.arquivos.pasta(c.bia, await c.bruto(barra), 'Protocolos')), 'DEXSATA/Clientes/11144477735 - Maria Lia Souza/SOL 2026 0009/Protocolos');

  // a pasta guardada no negócio não existe mais no Drive: o caso ganha outra, no caminho de sempre
  const caso = c.novoCaso({ numero: 'SOL-2026-0200' });
  const d = await c.bruto(caso);
  const primeira = await S.arquivos.pasta(c.bia, d, 'Protocolos'), raiz = Number(d[dx('PASTA')]);
  c.f.pastas.delete(primeira);
  c.f.pastas.delete(raiz);
  const segunda = await S.arquivos.pasta(c.bia, d, 'Protocolos');
  assert.notEqual(segunda, primeira);
  assert.equal(c.caminho(segunda), `${CLIENTE}/SOL-2026-0200/Protocolos`);
  assert.equal(c.guardado(caso)[dx('PASTA')], String(c.f.pastas.get(segunda).PARENT_ID), 'o negócio passa a apontar para a pasta nova');
  assert.notEqual(Number(c.guardado(caso)[dx('PASTA')]), raiz);

  await c.recusa(() => S.arquivos.pasta(c.bia, d, 'Diversos'), 400, 'Categoria de documento desconhecida.');
  await c.recusa(() => S.arquivos.pasta(c.bia, d, undefined), 400, 'Categoria de documento desconhecida.');
  await c.recusa(() => S.arquivos.pasta(c.bia, d, 'protocolos'), 400, 'Categoria de documento desconhecida.');
  // quem chama passa o negócio bruto de um caso, já lido e conferido: outra coisa é engano de quem programa
  const chamado = await c.f.bx.negocio(c.f.novo('Chamados', 'Aberto', { TITLE: 'Chamado da parceira' }));
  for (const errado of [undefined, null, caso, 'caso', [d], {}, { ID: caso }, chamado]) {
    for (const fazer of [() => S.arquivos.pasta(c.bia, errado, 'Protocolos'), () => S.arquivos.listar(c.bia, errado), () => S.arquivos.enviar(c.bia, errado, 'Protocolos', 'a.pdf', PDF), () => S.arquivos.baixar(c.bia, errado, 1)]) {
      await c.recusa(fazer, undefined, 'arquivos: esperava o negócio bruto de um caso');
    }
  }
  c.semAvisos();
});

test('arquivos.pasta com o Bitrix24 falhando: 502, e na tentativa seguinte a pasta sai uma só', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso({ numero: 'SOL-2026-0300' });
  for (const metodo of ['crm.contact.list', 'disk.folder.getchildren', 'disk.folder.addsubfolder', 'crm.deal.update']) {
    await c.falhar(metodo);
    await c.recusa(async () => S.arquivos.pasta(c.bia, await c.bruto(caso), 'Protocolos'), 502, FORA, { sem: ['pastas'] });
    assert.equal(c.guardado(caso)[dx('PASTA')] || '', '', `${metodo}: a pasta não ficou no negócio`);
  }
  const pasta = await S.arquivos.pasta(c.bia, await c.bruto(caso), 'Protocolos');
  assert.equal(c.caminho(pasta), `${CLIENTE}/SOL-2026-0300/Protocolos`);
  const nomes = [...c.f.pastas.values()].map((p) => p.NAME);
  assert.equal(nomes.filter((n) => n === '52998224725 - Ana Paula Ribeiro').length, 1, 'a pasta que a tentativa falha deixou foi reaproveitada');
  assert.equal(nomes.filter((n) => n === 'SOL-2026-0300').length, 1);
});

test('arquivos.listar mostra as categorias que têm arquivo, na ordem do escritório, sem criar nada', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso({ numero: 'SOL-2026-0101' });
  let antes = c.foto();
  assert.deepEqual(await S.arquivos.listar(c.bia, await c.bruto(caso)), [], 'caso que ainda não tem pasta');
  assert.deepEqual(c.foto(), antes, 'listar não cria a pasta');

  const d = await c.bruto(caso);
  const protocolos = await S.arquivos.pasta(c.bia, d, 'Protocolos'), pedido = await S.arquivos.pasta(c.bia, d, 'Pedido da parceira');
  await S.arquivos.pasta(c.bia, d, 'Documentos do cliente');                                           // categoria criada e vazia: não aparece
  const raiz = Number(d[dx('PASTA')]), em = '2026-11-20T15:00:00.000Z';
  const contrato = c.f.arquivo(pedido, '10 - contrato.pdf', 'contrato', { em }), rg = c.f.arquivo(pedido, '2 - rg.pdf', 'rg', { em: '2026-11-21T15:00:00.000Z' });
  const comprovante = c.f.arquivo(protocolos, 'comprovante.pdf', PDF_BYTES, { em });
  c.f.arquivo(c.f.pasta(protocolos, 'Antigos'), 'fora.pdf', 'x');                                        // subpasta dentro da categoria: não entra
  c.f.arquivo(c.f.pasta(raiz, 'Rascunhos'), 'fora.pdf', 'x');                                            // pasta que não é categoria: não entra
  c.f.arquivo(raiz, 'solto.pdf', 'x');                                                                 // arquivo solto na pasta do caso: não entra
  antes = c.foto();
  const esperado = [
    { categoria: 'Pedido da parceira', arquivos: [{ id: rg, nome: '2 - rg.pdf', tamanho: 2, em: '2026-11-21T15:00:00.000Z' }, { id: contrato, nome: '10 - contrato.pdf', tamanho: 8, em }] },      // 2 antes de 10
    { categoria: 'Protocolos', arquivos: [{ id: comprovante, nome: 'comprovante.pdf', tamanho: PDF_BYTES.length, em }] },
  ];
  assert.deepEqual(await S.arquivos.listar(c.bia, d), esperado);
  assert.deepEqual(await S.arquivos.listar(c.adm, await c.bruto(caso)), esperado);
  assert.deepEqual(c.foto(), antes);
  // arquivo mandado para a lixeira do Drive some da lista
  await c.f.bx.apagarArquivo(rg);
  assert.deepEqual((await S.arquivos.listar(c.bia, d))[0].arquivos.map((a) => a.nome), ['10 - contrato.pdf']);

  for (const metodo of ['disk.folder.getchildren']) {
    await c.falhar(metodo);
    await c.recusa(() => S.arquivos.listar(c.bia, d), 502, FORA);
  }
  c.limparAvisos();
  // a pasta guardada sumiu do Drive: para a lista, é um caso sem arquivos
  c.f.pastas.delete(raiz);
  assert.deepEqual(await S.arquivos.listar(c.bia, d), []);
  c.semAvisos();
});

test('arquivos.enviar guarda o documento na categoria, registra no histórico e na auditoria; PDF sempre, Word só nas peças', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso({ numero: 'SOL-2026-0101' });
  const d = await c.bruto(caso);
  const r = await S.arquivos.enviar(c.bia, d, 'Documentos do cliente', ' rg.pdf ', PDF);
  assert.deepEqual(r, { id: r.id, nome: 'rg.pdf', tamanho: PDF_BYTES.length, em: AGORA });
  assert.equal(c.caminho(r.id), `${CLIENTE}/SOL-2026-0101/Documentos do cliente/rg.pdf`);
  assert.deepEqual(c.f.arquivos.get(r.id).bytes, PDF_BYTES);
  assert.deepEqual(c.eventos(caso), [{ caso_id: caso, prazo_id: null, quando: AGORA, quem_id: '905', quem_nome: 'Dra. Beatriz Lopes', tipo: 'documento', titulo: 'Documento anexado', texto: 'Documentos do cliente: rg.pdf' }]);
  assert.deepEqual(c.auditoria('arquivos.'), [{ quem_id: '905', quem_nome: 'Dra. Beatriz Lopes', acao: 'arquivos.enviar', alvo: `caso:${caso}`,
    detalhe: { categoria: 'Documentos do cliente', arquivo: r.id, nome: 'rg.pdf', tamanho: PDF_BYTES.length } }]);
  assert.deepEqual(c.comentariosDe(caso), [`${INTERNA} Documento anexado\nDocumentos do cliente: rg.pdf\n— Dra. Beatriz Lopes`]);
  assert.deepEqual(await c.observacoes(caso), []);

  // nome repetido ganha número (não troca o arquivo que já estava)
  parte(await S.arquivos.enviar(c.bia, d, 'Documentos do cliente', 'rg.pdf', PDF), { nome: 'rg (1).pdf' });
  assert.equal(c.eventos(caso).at(-1).texto, 'Documentos do cliente: rg (1).pdf');
  // peça do escritório: Word ou PDF (é assim que operacoes.js guarda a peça enviada para revisão)
  const peca = await S.arquivos.enviar(c.bia, d, 'Peças do escritório', 'réplica v2.docx', DOCX);
  assert.equal(c.caminho(peca.id), `${CLIENTE}/SOL-2026-0101/Peças do escritório/réplica v2.docx`);
  assert.deepEqual(c.f.arquivos.get(peca.id).bytes, DOCX_BYTES);
  parte(await S.arquivos.enviar(c.coord, d, 'Peças do escritório', 'réplica final.PDF', PDF), { nome: 'réplica final.PDF' });
  assert.deepEqual((await S.arquivos.listar(c.bia, d)).map((x) => [x.categoria, x.arquivos.map((a) => a.nome)]), [
    ['Peças do escritório', ['réplica final.PDF', 'réplica v2.docx']], ['Documentos do cliente', ['rg (1).pdf', 'rg.pdf']]]);
  c.semAvisos();

  for (const [categoria, nome, base64, mensagem] of [
    ['Diversos', 'rg.pdf', PDF, 'Categoria de documento desconhecida.'], [undefined, 'rg.pdf', PDF, 'Categoria de documento desconhecida.'],
    ['Documentos do cliente', 'rg.docx', DOCX, 'Envie o documento em PDF.'], ['Documentos do cliente', 'rg.jpg', PDF, 'Envie o documento em PDF.'], ['Documentos do cliente', undefined, PDF, 'Envie o documento em PDF.'],
    ['Documentos do cliente', 'rg.pdf', undefined, 'Envie o documento em PDF.'], ['Documentos do cliente', 'rg.pdf', DOCX, 'O arquivo não é um PDF válido.'], ['Documentos do cliente', 'rg.pdf', '', 'O arquivo não é um PDF válido.'],
    ['Documentos do cliente', 'rg.pdf', 'não é base64!', 'O arquivo não é um PDF válido.'],
    ['Peças do escritório', 'peça.doc', DOCX, 'Envie a peça em PDF ou Word (.docx).'], ['Peças do escritório', 'peça.odt', DOCX, 'Envie a peça em PDF ou Word (.docx).'], ['Peças do escritório', 42, DOCX, 'Envie a peça em PDF ou Word (.docx).'],
    ['Peças do escritório', 'peça.docx', PDF, 'O arquivo não é um documento Word (.docx) válido.'], ['Peças do escritório', 'peça.pdf', DOCX, 'O arquivo não é um PDF válido.'],
  ]) await c.recusa(() => S.arquivos.enviar(c.bia, d, categoria, nome, base64), 400, mensagem);
  await c.recusa(() => S.arquivos.enviar(c.bia, d, 'Documentos do cliente', 'grande.pdf', Buffer.concat([PDF_BYTES, Buffer.alloc(10 * 1024 * 1024)]).toString('base64')), 413, 'O PDF passa de 10 MB.');

  // o Bitrix24 falha no envio: nada no histórico nem na auditoria; a cópia que falha não desfaz o envio
  const eventos = c.eventos(caso).length;
  for (const metodo of ['disk.folder.getchildren', 'disk.folder.uploadfile']) {
    await c.falhar(metodo);
    await c.recusa(() => S.arquivos.enviar(c.bia, d, 'Documentos do cliente', 'cnh.pdf', PDF), 502, FORA);
  }
  c.limparAvisos();
  c.f.falhar('crm.timeline.comment.add');
  parte(await S.arquivos.enviar(c.bia, d, 'Documentos do cliente', 'cnh.pdf', PDF), { nome: 'cnh.pdf' });
  assert.equal(c.eventos(caso).length, eventos + 1);
  c.avisou('serviços: a cópia do evento');
});

test('arquivos.baixar só entrega arquivo que está debaixo da pasta do próprio caso: o de outro caso é 404', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso({ numero: 'SOL-2026-0101' }), outro = c.novoCaso({ numero: 'SOL-2026-0102', cliente: 'Bruno Carvalho', cpf: '111.444.777-35' }), semPasta = c.novoCaso();
  const d = await c.bruto(caso), dOutro = await c.bruto(outro);
  const meu = await S.arquivos.enviar(c.bia, d, 'Documentos do cliente', 'rg.pdf', PDF);
  const alheio = await S.arquivos.enviar(c.bia, dOutro, 'Documentos do cliente', 'cnh.pdf', PDF);
  const doAcervo = c.f.arquivo(IDS.drive['Jurisprudências'], 'sumula.pdf', PDF_BYTES);
  const protocolos = await S.arquivos.pasta(c.bia, d, 'Protocolos');
  const fundo = c.f.arquivo(c.f.pasta(c.f.pasta(protocolos, '2026'), 'dezembro'), 'comprovante.pdf', PDF_BYTES);
  const antes = c.foto();

  const baixado = await S.arquivos.baixar(c.bia, d, meu.id);
  assert.equal(baixado.nome, 'rg.pdf');
  assert.ok(Buffer.isBuffer(baixado.bytes) && baixado.bytes.equals(PDF_BYTES));
  assert.equal((await S.arquivos.baixar(c.adm, await c.bruto(caso), String(meu.id))).nome, 'rg.pdf');
  assert.equal((await S.arquivos.baixar(c.bia, d, fundo)).nome, 'comprovante.pdf', 'vale em qualquer nível debaixo da pasta do caso');
  assert.equal((await S.arquivos.baixar(c.bia, dOutro, alheio.id)).nome, 'cnh.pdf');

  const naoEncontra = (dQual, id) => c.recusa(() => S.arquivos.baixar(c.bia, dQual, id), 404, 'Arquivo não encontrado.');
  await naoEncontra(d, alheio.id);                       // de outro caso (outro cliente)
  await naoEncontra(dOutro, meu.id);
  await naoEncontra(d, doAcervo);                        // do acervo
  await naoEncontra(d, protocolos);                      // uma pasta, não um arquivo
  await naoEncontra(d, Number(d[dx('PASTA')]));
  for (const id of [999999, 'abc', undefined, null, 0, -1, `${meu.id} OR 1=1`]) await naoEncontra(d, id);
  await naoEncontra(await c.bruto(semPasta), meu.id);    // caso que nem pasta tem
  assert.deepEqual(c.foto(), antes, 'baixar não grava');
  c.semAvisos();
  // na lixeira do Drive, o arquivo deixa de existir para o CRM
  await c.f.bx.apagarArquivo(meu.id);
  await naoEncontra(d, meu.id);
  // o Bitrix24 falha na conferência da pasta: 502 ("tente de novo"), não 404 — o arquivo existe; na hora de baixar, também 502
  c.f.falhar('disk.file.get');
  await c.recusa(() => S.arquivos.baixar(c.bia, d, fundo), 502, FORA);
  c.f.falhar('download');
  await c.recusa(() => S.arquivos.baixar(c.bia, d, fundo), 502, FORA);
  assert.equal((await S.arquivos.baixar(c.bia, d, fundo)).nome, 'comprovante.pdf');
});

// ================= Acervo =================
test('acervo: lista a raiz e um nível de categorias; envia PDF às jurisprudências e Word aos modelos; apaga para a lixeira', async (t) => {
  const c = await cena(t);
  const JURIS = IDS.drive['Jurisprudências'], MODELOS = IDS.drive['Modelos de peça'];
  assert.deepEqual(S.acervo.CLASSES, ['Jurisprudências', 'Modelos de peça']);
  assert.deepEqual(await S.acervo.listar(c.bia, 'Jurisprudências'), []);

  const sumula = await S.acervo.enviar(c.coord, 'Jurisprudências', 'Bancário', 'Súmula 297 STJ.pdf', PDF);
  assert.deepEqual(sumula, { id: sumula.id, nome: 'Súmula 297 STJ.pdf', categoria: 'Bancário', tamanho: PDF_BYTES.length, em: AGORA });
  assert.equal(c.caminho(sumula.id), 'DEXSATA/Acervo/Jurisprudências/Bancário/Súmula 297 STJ.pdf');
  assert.deepEqual(c.f.arquivos.get(sumula.id).bytes, PDF_BYTES);
  assert.deepEqual(c.auditoria('acervo.'), [{ quem_id: '902', quem_nome: 'Carlos Mendes', acao: 'acervo.enviar', alvo: `acervo:${sumula.id}`,
    detalhe: { classe: 'Jurisprudências', categoria: 'Bancário', nome: 'Súmula 297 STJ.pdf', tamanho: PDF_BYTES.length } }]);
  // a mesma categoria reaproveita a pasta; sem categoria vai para a raiz; o nome da categoria passa pela limpeza de nome de pasta
  const tema = await S.acervo.enviar(c.diretor, 'Jurisprudências', '  Bancário ', 'Tema 972.pdf', PDF);
  const geral = await S.acervo.enviar(c.coord, 'Jurisprudências', '', 'Índice geral.pdf', PDF);
  const semCategoria = await S.acervo.enviar(c.coord, 'Jurisprudências', undefined, 'Avulso.pdf', PDF);
  const agro = await S.acervo.enviar(c.coord, 'Jurisprudências', 'Agro/Crédito: rural', 'Cédula rural.pdf', PDF);
  assert.equal(agro.categoria, 'Agro Crédito rural');
  assert.equal(c.caminho(agro.id), 'DEXSATA/Acervo/Jurisprudências/Agro Crédito rural/Cédula rural.pdf');
  assert.equal(c.caminho(geral.id), 'DEXSATA/Acervo/Jurisprudências/Índice geral.pdf');
  assert.equal(geral.categoria, '');
  assert.equal([...c.f.pastas.values()].filter((p) => Number(p.PARENT_ID) === JURIS).length, 2);
  c.f.arquivo(c.f.pasta(c.f.pasta(JURIS, 'Bancário'), 'Rascunhos'), 'fundo demais.pdf', 'x');            // segundo nível: não entra na lista
  const modelo = await S.acervo.enviar(c.coord, 'Modelos de peça', 'Revisional', 'Inicial revisional.docx', DOCX);
  assert.equal(c.caminho(modelo.id), 'DEXSATA/Acervo/Modelos de peça/Revisional/Inicial revisional.docx');
  assert.deepEqual(c.f.arquivos.get(modelo.id).bytes, DOCX_BYTES);

  // a raiz primeiro (categoria ''), depois as categorias em ordem, os arquivos por nome
  const lista = await S.acervo.listar(c.bia, 'Jurisprudências');
  assert.deepEqual(lista.map((x) => [x.categoria, x.nome]), [['', 'Avulso.pdf'], ['', 'Índice geral.pdf'], ['Agro Crédito rural', 'Cédula rural.pdf'], ['Bancário', 'Súmula 297 STJ.pdf'], ['Bancário', 'Tema 972.pdf']]);
  assert.deepEqual(lista[3], { id: sumula.id, nome: 'Súmula 297 STJ.pdf', categoria: 'Bancário', tamanho: PDF_BYTES.length, em: AGORA });
  assert.deepEqual((await S.acervo.listar(c.diretor, 'Modelos de peça')).map((x) => [x.categoria, x.nome]), [['Revisional', 'Inicial revisional.docx']]);

  const baixado = await S.acervo.baixar(c.bia, 'Jurisprudências', sumula.id);
  assert.equal(baixado.nome, 'Súmula 297 STJ.pdf');
  assert.ok(baixado.bytes.equals(PDF_BYTES));
  assert.ok((await S.acervo.baixar(c.coord, 'Modelos de peça', String(modelo.id))).bytes.equals(DOCX_BYTES));

  assert.deepEqual(await S.acervo.apagar(c.coord, 'Jurisprudências', tema.id), { id: tema.id, nome: 'Tema 972.pdf' });
  assert.equal(c.f.arquivos.has(tema.id), false, 'foi para a lixeira do Drive');
  assert.deepEqual(c.auditoria('acervo.apagar'), [{ quem_id: '902', quem_nome: 'Carlos Mendes', acao: 'acervo.apagar', alvo: `acervo:${tema.id}`, detalhe: { classe: 'Jurisprudências', nome: 'Tema 972.pdf' } }]);
  assert.deepEqual((await S.acervo.listar(c.bia, 'Jurisprudências')).map((x) => x.nome), ['Avulso.pdf', 'Índice geral.pdf', 'Cédula rural.pdf', 'Súmula 297 STJ.pdf']);
  await c.recusa(() => S.acervo.apagar(c.coord, 'Jurisprudências', tema.id), 404, 'Arquivo não encontrado.');      // já saiu
  await c.recusa(() => S.acervo.baixar(c.bia, 'Jurisprudências', tema.id), 404, 'Arquivo não encontrado.');
  assert.equal(c.f.pastas.get(MODELOS).NAME, 'Modelos de peça');
  assert.ok(semCategoria.id);
  c.semAvisos();
});

test('acervo recusa perfil, classe desconhecida, arquivo de fora e formato errado, sem gravar nada; Bitrix24 falhando é 502', async (t) => {
  const c = await cena(t);
  const sumula = await S.acervo.enviar(c.coord, 'Jurisprudências', 'Bancário', 'Súmula 297 STJ.pdf', PDF);
  const modelo = await S.acervo.enviar(c.coord, 'Modelos de peça', '', 'Inicial.docx', DOCX);
  const caso = c.novoCaso();
  const doCaso = await S.arquivos.enviar(c.bia, await c.bruto(caso), 'Documentos do cliente', 'rg.pdf', PDF);
  const pastaBancario = Number(c.f.arquivos.get(sumula.id).PARENT_ID);

  // quem não tem o módulo não faz nada; o advogado só consulta
  for (const quem of [c.adm, c.fin, c.comercial]) {
    await c.recusa(() => S.acervo.listar(quem, 'Jurisprudências'), 403, SEM_ACESSO);
    await c.recusa(() => S.acervo.baixar(quem, 'Jurisprudências', sumula.id), 403, SEM_ACESSO);
  }
  for (const quem of [c.adm, c.fin, c.comercial, c.bia]) {
    await c.recusa(() => S.acervo.enviar(quem, 'Jurisprudências', 'Bancário', 'Tema 972.pdf', PDF), 403, SEM_ACESSO);
    await c.recusa(() => S.acervo.apagar(quem, 'Jurisprudências', sumula.id), 403, SEM_ACESSO);
  }
  for (const classe of ['Clientes', 'jurisprudências', '', undefined, null, 43, 'toString', ['Jurisprudências']]) {
    await c.recusa(() => S.acervo.listar(c.coord, classe), 404, 'Acervo não encontrado.');
    await c.recusa(() => S.acervo.baixar(c.coord, classe, sumula.id), 404, 'Acervo não encontrado.');
    await c.recusa(() => S.acervo.enviar(c.coord, classe, '', 'Tema 972.pdf', PDF), 404, 'Acervo não encontrado.');
    await c.recusa(() => S.acervo.apagar(c.coord, classe, sumula.id), 404, 'Acervo não encontrado.');
  }
  // arquivo da outra classe, de um caso, pasta, e o que não existe: 404 para baixar e para apagar
  for (const id of [modelo.id, doCaso.id, pastaBancario, 999999, 'abc', undefined, 0]) {
    await c.recusa(() => S.acervo.baixar(c.coord, 'Jurisprudências', id), 404, 'Arquivo não encontrado.');
    await c.recusa(() => S.acervo.apagar(c.coord, 'Jurisprudências', id), 404, 'Arquivo não encontrado.');
  }
  for (const [classe, categoria, nome, base64, mensagem] of [
    ['Jurisprudências', '', 'modelo.docx', DOCX, 'Envie o documento em PDF.'], ['Jurisprudências', '', 'sumula.pdf', DOCX, 'O arquivo não é um PDF válido.'], ['Jurisprudências', '', undefined, PDF, 'Envie o documento em PDF.'],
    ['Modelos de peça', '', 'sumula.pdf', PDF, 'Envie o documento em Word (.docx).'], ['Modelos de peça', '', 'modelo.docx', PDF, 'O arquivo não é um documento Word (.docx) válido.'],
    ['Modelos de peça', '', 'modelo.doc', DOCX, 'Envie o documento em Word (.docx).'],
    ['Jurisprudências', 'x'.repeat(81), 'sumula.pdf', PDF, 'Categoria: no máximo 80 caracteres.'], ['Jurisprudências', 42, 'sumula.pdf', PDF, 'Categoria: texto inválido.'], ['Jurisprudências', ['Bancário'], 'sumula.pdf', PDF, 'Categoria: texto inválido.'],
  ]) await c.recusa(() => S.acervo.enviar(c.coord, classe, categoria, nome, base64), 400, mensagem);
  c.semAvisos();

  await c.falhar('disk.folder.getchildren');
  await c.recusa(() => S.acervo.listar(c.coord, 'Jurisprudências'), 502, FORA);
  for (const metodo of ['disk.folder.getchildren', 'disk.folder.addsubfolder', 'disk.folder.uploadfile']) {
    await c.falhar(metodo);
    await c.recusa(() => S.acervo.enviar(c.coord, 'Jurisprudências', 'Consumidor', 'Tema 1.pdf', PDF), 502, FORA, { sem: ['pastas'] });
  }
  assert.deepEqual(c.auditoria('acervo.').map((x) => x.acao), ['acervo.enviar', 'acervo.enviar'], 'envio que falhou não vai para a auditoria');
  c.f.falhar('disk.file.markdeleted');
  await c.recusa(() => S.acervo.apagar(c.coord, 'Jurisprudências', sumula.id), 502, FORA);
  c.f.falhar('download');
  await c.recusa(() => S.acervo.baixar(c.coord, 'Jurisprudências', sumula.id), 502, FORA);
  // o Bitrix24 falhou na conferência de onde o arquivo está: não entrega nem apaga, e diz que é o Bitrix24 (502), não "não encontrado"
  c.f.falhar('disk.file.get');
  await c.recusa(() => S.acervo.apagar(c.coord, 'Jurisprudências', sumula.id), 502, FORA);
  assert.equal(c.f.arquivos.has(sumula.id), true);
  assert.deepEqual(await S.acervo.apagar(c.diretor, 'Jurisprudências', sumula.id), { id: sumula.id, nome: 'Súmula 297 STJ.pdf' });
});

// ================= Parâmetros do escritório =================
test('PARAMS, param e definirParam: padrão, valor gravado em JSON na tabela config, auditoria e volta ao padrão', async (t) => {
  const c = await cena(t);
  assert.deepEqual(Object.keys(S.PARAMS), ['dias_protocolo', 'dias_protocolo_trab', 'dias_andamento', 'parado_dias', 'anuencia_aviso_h', 'fatura_aviso_dias', 'multa_pct', 'juros_dia_pct', 'aliquota_pct',
    'honorarios_pct', 'rem_advogada_pct', 'rem_comercial_pct', 'repasse_dias', 'auto_distribuir', 'auto_andamento', 'auto_faturas_etapa', 'auto_followups']);
  assert.ok(Object.isFrozen(S.PARAMS));
  for (const [chave, def] of Object.entries(S.PARAMS)) {
    assert.deepEqual(Object.keys(def), ['rotulo', 'tipo', 'padrao'], chave);
    assert.ok(Object.isFrozen(def) && typeof def.rotulo === 'string' && def.rotulo.length > 5 && ['inteiro', 'percentual', 'sim_nao'].includes(def.tipo), chave);
    assert.equal(S.param(c.bia, chave), def.padrao, `${chave}: sem valor gravado vale o padrão`);
  }
  const padroes = Object.fromEntries(Object.entries(S.PARAMS).map(([k, def]) => [k, def.padrao]));
  assert.deepEqual(padroes, { dias_protocolo: 5, dias_protocolo_trab: null, dias_andamento: null, parado_dias: 60, anuencia_aviso_h: 72, fatura_aviso_dias: 3, multa_pct: null, juros_dia_pct: null, aliquota_pct: null,
    honorarios_pct: 30, rem_advogada_pct: 20, rem_comercial_pct: 10, repasse_dias: 5, auto_distribuir: false, auto_andamento: false, auto_faturas_etapa: false, auto_followups: false });
  // a agenda dos follow-ups do funil trabalhista tem chave própria: auto_andamento é só o prazo "Dar andamento"
  assert.deepEqual({ ...S.PARAMS.auto_followups }, { rotulo: 'Automação: agendar sozinho os follow-ups do funil trabalhista', tipo: 'sim_nao', padrao: false });
  assert.ok(!/follow-up/i.test(S.PARAMS.auto_andamento.rotulo), S.PARAMS.auto_andamento.rotulo);
  // toda automação nasce desligada
  for (const chave of Object.keys(S.PARAMS).filter((k) => k.startsWith('auto_'))) assert.equal(S.param(c.sistema, chave), false);

  assert.equal(S.definirParam(c.diretor, 'dias_protocolo', 7), 7);
  assert.deepEqual({ ...c.db.get("SELECT k, v FROM config WHERE k = 'dias_protocolo'") }, { k: 'dias_protocolo', v: '7' });
  assert.deepEqual(c.auditoria('parametros.'), [{ quem_id: '901', quem_nome: 'Diretoria', acao: 'parametros.definir', alvo: 'parametro:dias_protocolo', detalhe: { de: 5, para: 7 } }]);
  for (const quem of [c.bia, c.coord, c.fin, c.sistema]) assert.equal(S.param(quem, 'dias_protocolo'), 7, 'qualquer um lê');
  // o mesmo valor de novo não grava nada
  let antes = c.foto();
  assert.equal(S.definirParam(c.diretor, 'dias_protocolo', '7'), 7);
  assert.deepEqual(c.foto(), antes);

  // como o valor chega de um formulário: texto, vírgula decimal, sim/não
  assert.equal(S.definirParam(c.diretor, 'dias_protocolo', ' 10 '), 10);
  assert.equal(S.definirParam(c.diretor, 'dias_andamento', 0), 0);
  assert.equal(S.definirParam(c.diretor, 'parado_dias', 100000), 100000);
  assert.equal(S.definirParam(c.diretor, 'multa_pct', '2,5'), 2.5);
  assert.equal(S.definirParam(c.diretor, 'juros_dia_pct', '0.033'), 0.033);
  assert.equal(S.definirParam(c.diretor, 'aliquota_pct', 100), 100);
  assert.equal(S.definirParam(c.diretor, 'honorarios_pct', 0), 0);
  assert.equal(S.definirParam(c.diretor, 'auto_distribuir', true), true);
  assert.equal(S.definirParam(c.diretor, 'auto_andamento', '1'), true);
  assert.equal(S.definirParam(c.diretor, 'auto_faturas_etapa', 1), true);
  assert.equal(S.definirParam(c.diretor, 'auto_faturas_etapa', '0'), false);
  assert.equal(S.definirParam(c.diretor, 'auto_followups', true), true);
  const guardados = Object.fromEntries(c.db.all('SELECT k, v FROM config ORDER BY k').map((x) => [x.k, x.v]));
  assert.deepEqual(guardados, { aliquota_pct: '100', auto_andamento: 'true', auto_distribuir: 'true', auto_faturas_etapa: 'false', auto_followups: 'true', dias_andamento: '0', dias_protocolo: '10', honorarios_pct: '0', juros_dia_pct: '0.033',
    multa_pct: '2.5', parado_dias: '100000' });
  assert.equal(S.param(c.bia, 'multa_pct'), 2.5);
  assert.equal(S.param(c.bia, 'honorarios_pct'), 0, 'zero gravado é zero, não o padrão');
  assert.equal(S.param(c.bia, 'auto_distribuir'), true);
  assert.equal(S.param(c.bia, 'auto_faturas_etapa'), false);
  assert.equal(S.param(c.bia, 'auto_followups'), true);
  assert.deepEqual(c.auditoria('parametros.').at(-1).detalhe, { de: false, para: true });

  // vazio tira o valor gravado: volta a valer o padrão (e some a linha)
  assert.equal(S.definirParam(c.diretor, 'dias_protocolo', null), 5);
  assert.deepEqual(c.auditoria('parametros.').at(-1), { quem_id: '901', quem_nome: 'Diretoria', acao: 'parametros.definir', alvo: 'parametro:dias_protocolo', detalhe: { de: 10, para: 5 } });
  assert.equal(c.db.get("SELECT COUNT(*) AS n FROM config WHERE k = 'dias_protocolo'").n, 0);
  assert.equal(S.definirParam(c.diretor, 'multa_pct', ''), null);
  assert.equal(S.definirParam(c.diretor, 'auto_distribuir', undefined), false);
  assert.equal(S.param(c.bia, 'dias_protocolo'), 5);
  antes = c.foto();
  assert.equal(S.definirParam(c.diretor, 'dias_protocolo', null), 5, 'tirar o que não está gravado não grava nada');
  assert.deepEqual(c.foto(), antes);

  // quem define é a diretoria — vale o perfil real: o diretor vendo como advogado continua podendo, e a auditoria diz como ele via
  const comoAdvogado = await c.ctxDe(DIRETOR, { como: 'advogado' });
  assert.equal(S.definirParam(comoAdvogado, 'repasse_dias', 7), 7);
  assert.deepEqual(c.auditoria('parametros.').at(-1), { quem_id: '901', quem_nome: 'Diretoria', acao: 'parametros.definir', alvo: 'parametro:repasse_dias', detalhe: { de: 5, para: 7, vendoComo: { perfil: 'advogado' } } });
});

test('definirParam recusa quem não é da diretoria e valor inválido, sem gravar nada; o que está gravado errado vale como não definido', async (t) => {
  const c = await cena(t);
  for (const quem of [c.coord, c.adm, c.fin, c.bia, c.comercial, c.renata]) await c.recusa(() => S.definirParam(quem, 'dias_protocolo', 7), 403, SEM_ACESSO);
  for (const chave of ['dias', '', undefined, null, 7, 'toString', '__proto__', ['dias_protocolo']]) await c.recusa(() => S.definirParam(c.diretor, chave, 7), 400, 'Parâmetro desconhecido.');
  const inteiro = 'Dias úteis para protocolar depois do aceite da pasta: informe um número inteiro de 0 a 100000.';
  for (const valor of [-1, 1.5, 100001, 'sete', '7 dias', '1e3', '0x10', true, false, [7], { v: 7 }, NaN, Infinity]) await c.recusa(() => S.definirParam(c.diretor, 'dias_protocolo', valor), 400, inteiro);
  const percentual = 'Multa da fatura em atraso (%): informe um percentual de 0 a 100.';
  for (const valor of [-0.1, 100.01, '101', 'dois', '2,5%', '2,55555', '1.000,50', true, [2], NaN, Infinity]) await c.recusa(() => S.definirParam(c.diretor, 'multa_pct', valor), 400, percentual);
  const simNao = 'Automação: distribuir sozinho: escolha sim ou não.';
  for (const valor of ['sim', 'true', 2, -1, 'S', [true], {}]) await c.recusa(() => S.definirParam(c.diretor, 'auto_distribuir', valor), 400, simNao);
  assert.equal(c.db.get('SELECT COUNT(*) AS n FROM config').n, 0);
  // nome de parâmetro errado em param() é engano de quem programa
  for (const chave of ['dias', undefined, 'toString', 7]) await c.recusa(() => S.param(c.bia, chave), undefined, 'param: parâmetro desconhecido');

  // o que alguém gravou na mão, fora do formato, não derruba quem lê: vale o padrão
  const gravar = (k, v) => c.db.run('INSERT INTO config (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, v);
  for (const [chave, v] of [['dias_protocolo', 'abc'], ['dias_protocolo', '"7"'], ['dias_protocolo', '-1'], ['dias_protocolo', '7.5'], ['dias_protocolo', '1e9'], ['dias_protocolo', 'null'], ['dias_protocolo', ''],
    ['dias_protocolo', '{"v":7}'], ['dias_protocolo', 'true'], ['honorarios_pct', '150'], ['honorarios_pct', '"30"'], ['auto_distribuir', '1'], ['auto_distribuir', '"true"'], ['auto_distribuir', 'sim']]) {
    gravar(chave, v);
    assert.equal(S.param(c.bia, chave), S.PARAMS[chave].padrao, `${chave} = ${v}`);
  }
  gravar('dias_protocolo', null);
  assert.equal(S.param(c.bia, 'dias_protocolo'), 5);
  // e a diretoria conserta definindo de novo: a auditoria mostra o valor que valia (o padrão)
  assert.equal(S.definirParam(c.diretor, 'dias_protocolo', 8), 8);
  assert.deepEqual(c.auditoria('parametros.').at(-1).detalhe, { de: 5, para: 8 });
  assert.equal(c.db.get("SELECT v FROM config WHERE k = 'dias_protocolo'").v, '8');
  // chave que não é parâmetro, gravada por outra parte do sistema, não é tocada nem lida como parâmetro
  gravar('outra_coisa', '"x"');
  assert.equal(c.db.get("SELECT v FROM config WHERE k = 'outra_coisa'").v, '"x"');
});

test('paramDefinido: verdadeiro só com um valor que vale gravado; sem valor, ou gravado fora do formato, é o padrão que vale', async (t) => {
  const c = await cena(t);
  for (const chave of Object.keys(S.PARAMS)) assert.equal(S.paramDefinido(c.bia, chave), false, `${chave}: nada gravado`);
  assert.equal(S.definirParam(c.diretor, 'dias_protocolo', 5), 5);
  assert.equal(S.paramDefinido(c.bia, 'dias_protocolo'), true, 'a diretoria definiu, mesmo que igual ao padrão');
  assert.equal(S.definirParam(c.diretor, 'honorarios_pct', 0), 0);
  assert.equal(S.paramDefinido(c.sistema, 'honorarios_pct'), true, 'zero gravado é valor');
  assert.equal(S.definirParam(c.diretor, 'auto_followups', false), false);
  assert.equal(S.paramDefinido(c.bia, 'auto_followups'), true, '"não" gravado é valor');
  assert.equal(S.paramDefinido(c.bia, 'multa_pct'), false, 'sem padrão e sem valor: não definido');
  assert.equal(S.definirParam(c.diretor, 'dias_protocolo', null), 5);
  assert.equal(S.paramDefinido(c.bia, 'dias_protocolo'), false, 'tirado o valor, volta a não definido');

  // o mesmo critério de param: o que está gravado fora do formato vale como não definido
  const gravar = (k, v) => c.db.run('INSERT INTO config (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, v);
  for (const [chave, v] of [['dias_protocolo', 'abc'], ['dias_protocolo', '-1'], ['dias_protocolo', '7.5'], ['dias_protocolo', 'null'], ['dias_protocolo', ''], ['dias_protocolo', null],
    ['honorarios_pct', '150'], ['honorarios_pct', '"30"'], ['auto_distribuir', '1'], ['auto_distribuir', '"true"']]) {
    gravar(chave, v);
    assert.equal(S.paramDefinido(c.bia, chave), false, `${chave} = ${v}`);
    assert.equal(S.param(c.bia, chave), S.PARAMS[chave].padrao, `${chave} = ${v}`);
  }
  gravar('dias_protocolo', '9');
  assert.equal(S.paramDefinido(c.bia, 'dias_protocolo'), true);
  assert.equal(S.param(c.bia, 'dias_protocolo'), 9);

  // síncrona; chave que não é parâmetro é engano de quem programa, como em param
  assert.equal(typeof S.paramDefinido(c.bia, 'dias_protocolo'), 'boolean');
  for (const chave of ['dias', undefined, null, 'toString', '__proto__', 7, ['dias_protocolo']]) await c.recusa(() => S.paramDefinido(c.bia, chave), undefined, 'paramDefinido: parâmetro desconhecido');
  assert.equal(require('../dominio').paramDefinido, S.paramDefinido, 'D.paramDefinido');
});
