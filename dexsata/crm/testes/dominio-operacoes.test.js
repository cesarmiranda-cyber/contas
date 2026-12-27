'use strict';
// Operações compartilhadas do domínio (crm/dominio/operacoes.js): cada operação no caminho feliz, conferindo o registro
// bruto no Bitrix24 de mentira e as linhas no banco; cada recusa (perfil, dono, estado, entrada) sem gravar nada; falha do
// Bitrix24 no meio; e a ida e volta com o Portal do Parceiro — o cliente do Portal (portal/bitrix.js) roda aqui sobre o
// MESMO Bitrix24 de mentira, para provar que um app lê exatamente o que o outro grava.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const Falso = require('../bitrix-falso');
const Portal = require('../../portal/bitrix');
const IDS = require('../../bitrix/ids.json');
const B = require('../dominio/base');
const O = require('../dominio/operacoes');
const Casos = require('../dominio/casos');
const Servicos = require('../dominio/servicos');
const Demo = require('../demo');

const dx = B.dx;
const AGORA = '2026-12-10T15:00:00.000Z';        // quinta-feira, 12h em Brasília
const HOJE = '2026-12-10';
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF', 'latin1');
const PDF = PDF_BYTES.toString('base64');
const DOCX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('peça em Word')]).toString('base64');
const DIRETOR = 901, COORD_TEC = 902, COORD_ADM = 903, FINANCEIRO = 904, BEATRIZ = 905, COMERCIAL = 906, RENATA = 907;
const F = { dilig: 'Diligências da parceira', chamados: 'Chamados', faturas: 'Faturas', despesas: 'Despesas' };
const TABELAS = ['auditoria', 'eventos', 'consultas', 'consulta_msgs', 'followups', 'anexos', 'ia_conversas', 'ia_mensagens', 'prazos', 'avisos'];
const dataUf = (dia) => `${dia}T03:00:00+03:00`;   // como o Bitrix24 devolve um campo de data

const voltas = async (n) => { for (let i = 0; i < n; i++) await new Promise((ok) => setImmediate(ok)); };

// Sobe o CRM com um módulo de teste que chama a operação pedida com o ctx de verdade (identidade, perfil, relógio).
// Só esse módulo é carregado (modulos: []): as telas que estão sendo escritas em crm/modulos não entram neste teste.
async function cena(t) {
  const relogio = { agora: new Date(AGORA) }, rotina = {}, ganchos = [], pedidos = { n: 0 };
  // Gancho sobre o cliente do Bitrix24 que a operação recebe: roda uma vez, antes ou depois da próxima chamada ao método
  // citado — é como o teste põe outra pessoa mexendo no registro exatamente no meio da operação.
  const comGanchos = (ctx) => ({
    ...ctx,
    bx: new Proxy(ctx.bx, {
      get(alvo, nome) {
        if (!ganchos.some((g) => g.metodo === nome)) return alvo[nome];
        return async (...args) => {
          const usar = (quando) => { const i = ganchos.findIndex((g) => g.metodo === nome && g.quando === quando); return i < 0 ? null : ganchos.splice(i, 1)[0]; };
          const antes = usar('antes');
          if (antes) await antes.fazer(...args);
          const r = await alvo[nome](...args);
          const depois = usar('depois');
          if (depois) await depois.fazer(r, ...args);
          return r;
        };
      },
    }),
  });
  const a = await montar({
    modulos: [],
    relogio: () => new Date(relogio.agora),
    modulosExtras: {
      ops: (app) => {
        app.post('/api/ops/chamar', { livre: true, corpoMax: 2000000 }, async (ctx) => {
          const { grupo, operacao, args } = ctx.corpo;
          pedidos.n++;
          // A opção { caso: d } de followups.criar e de D.ia, como o módulo a monta: { $conferido: { id, modulo } } vira o negócio
          // lido aqui com D.casoPorId; { $negocio: id, funil } vira o negócio lido direto, sem conferir nada — é como o teste prova que
          // a operação confere o dono ela mesma.
          // { $negocios: [id, …] } vira { casos: [d, …] } (a opção de D.ia com os negócios lidos pelo módulo), também sem conferir nada.
          const lidos = await Promise.all(args.map(async (x) => (x && x.$conferido ? { caso: (await Casos.casoPorId(ctx, x.$conferido.id, { modulo: x.$conferido.modulo })).d }
            : x && x.$negocio ? { caso: await ctx.bx.negocio(x.$negocio, x.funil || ['Indicações', 'Trabalhista']) }
            : x && x.$negocios ? { casos: await Promise.all(x.$negocios.map((id) => ctx.bx.negocio(id, x.funil || ['Indicações', 'Trabalhista']))) } : x)));
          const r = await O[grupo][operacao](ganchos.length ? comGanchos(ctx) : ctx, ...lidos);
          if (r && Buffer.isBuffer(r.bytes)) return { r: { nome: r.nome, base64: r.bytes.toString('base64') } };
          return { r: r === undefined ? null : r };
        });
        app.rotina('ops.sincronizar', { cadaMin: 60 }, async (ctx) => {
          rotina.faturas = await O.faturas.sincronizarEtapas(ctx);
          rotina.despesas = await O.despesas.sincronizarEtapas(ctx);
        });
      },
    },
  });
  t.after(() => a.fechar());
  const f = a.f, RM = a.empresas['Revisa Mais Consultoria'], CJ = a.empresas['Crédito Justo Assessoria'];

  const chamar = (usuario, caminho, ...args) => { const [grupo, operacao] = caminho.split('.'); return a.post('/api/ops/chamar', { grupo, operacao, args }, { usuario }); };
  async function ok(usuario, caminho, ...args) {
    const r = await chamar(usuario, caminho, ...args);
    assert.equal(r.status, 200, `${caminho} como ${usuario}: ${JSON.stringify(r.corpo)}`);
    return r.corpo.r;
  }
  // Tudo o que uma operação poderia gravar: negócios, linha do tempo, Drive e tarefas do Bitrix24, e as tabelas do banco.
  const foto = () => {
    const partes = { negocios: [...f.negocios.values()], comentarios: [...f.comentarios.values()], arquivos: [...f.arquivos.keys()], pastas: [...f.pastas.keys()], tarefas: [...f.tarefas.values()] };
    for (const n of TABELAS) partes[n] = a.db.all(`SELECT * FROM ${n} ORDER BY 1`);
    return Object.fromEntries(Object.entries(partes).map(([nome, v]) => [nome, JSON.stringify(v)]));
  };
  // A operação tem de ser recusada com o status esperado e não deixar rastro nenhum: nem no Bitrix24, nem no banco.
  async function recusa(status, usuario, caminho, ...args) {
    const antes = foto(), r = await chamar(usuario, caminho, ...args), depois = foto();
    assert.equal(r.status, status, `${caminho} como ${usuario}: ${JSON.stringify(r.corpo)}`);
    assert.deepEqual(Object.keys(antes).filter((nome) => antes[nome] !== depois[nome]), [], `${caminho} foi recusada, mas gravou alguma coisa`);
    return r.corpo.erro;
  }

  let seq = 0;
  // Caso com cliente, pasta no Drive e advogado. Sem `empresa`, é caso sem parceira (cadastro manual ou trabalhista).
  function novoCaso({ funil = 'Indicações', etapa = 'Protocolada · processo ativo', empresa = RM, advogado = BEATRIZ, comercial, cliente = 'Marcos Vieira Teles', ...resto } = {}) {
    const n = ++seq, cpf = String(10000000000 + n), numero = `${funil === 'Trabalhista' ? 'TRB' : 'SOL'}-2026-9${String(n).padStart(3, '0')}`;
    const contato = f.contato({ nome: cliente, cpf });
    const pasta = f.pasta(f.pasta(IDS.drive.Clientes, `${cpf} - ${cliente}`), numero);
    const id = f.novo(funil, etapa, {
      TITLE: `${cliente} — caso ${n}`, CONTACT_ID: contato, NUMERO: numero, PASTA: pasta, ...(empresa ? { COMPANY_ID: empresa } : {}),
      ...(advogado ? { ADVOGADO: String(advogado), ASSIGNED_BY_ID: advogado } : {}), ...(comercial ? { COMERCIAL: String(comercial) } : {}), ...resto,
    });
    return { id, numero, pasta, contato, cliente };
  }
  const novoPrazo = (caso, extra = {}) => a.db.ins('prazos', {
    caso_id: caso.id, funil: 'Indicações', cliente: caso.cliente, tipo: 'Petição inicial', nivel: 'N2', prioridade: 'P2', advogado_id: String(BEATRIZ), advogado_nome: 'Dra. Beatriz Lopes',
    inicio: HOJE, data_interna: '2026-12-15', data_fatal: '2026-12-18', status: 'aberto', criado_em: AGORA, ...extra,
  });
  const noMeio = (quando, metodo, fazer) => { ganchos.push({ quando, metodo, fazer }); };
  // O mesmo pedido duas vezes, quase juntos (clique dobrado, duas pessoas no mesmo registro): quem chega primeiro a `metodo`
  // fica parado ali até o outro pedido ter entrado e tido tempo de sobra para andar até onde conseguir.
  async function juntos(usuario, caminho, metodo, ...args) {
    const alvo = pedidos.n + 2;
    noMeio('antes', metodo, async () => { for (let i = 0; i < 5000 && pedidos.n < alvo; i++) await voltas(1); await voltas(50); });
    const r = await Promise.all([chamar(usuario, caminho, ...args), chamar(usuario, caminho, ...args)]);
    assert.equal(ganchos.length, 0, `${caminho} não passou por ${metodo}`);
    return r.map((x) => x.status).sort();
  }

  return {
    a, f, db: a.db, RM, CJ, relogio, rotina, chamar, ok, recusa, novoCaso, novoPrazo, noMeio, juntos,
    portal: Portal.criar(Falso.BASE, f.buscar),
    bruto: (id) => f.negocios.get(id),
    campo: (id, codigo) => f.negocios.get(id)[dx(codigo)],
    naEtapa: (id, funil, nome) => assert.equal(f.negocios.get(id).STAGE_ID, f.etapa(funil, nome), `o negócio ${id} deveria estar em "${nome}"`),
    comentariosDe: (id) => [...f.comentarios.values()].filter((c) => Number(c.ENTITY_ID) === Number(id)).map((c) => c.COMMENT),
    linhas: (tabela, onde = '1 = 1', ...args) => a.db.all(`SELECT * FROM ${tabela} WHERE ${onde} ORDER BY 1`, ...args),
    auditoria: (acao) => a.db.all('SELECT * FROM auditoria WHERE acao = ? ORDER BY id', acao).map((l) => ({ ...l, detalhe: JSON.parse(l.detalhe || 'null') })),
    chamadas: (metodo) => f.chamadas.filter((c) => c.metodo === metodo),
  };
}
const DILIGENCIA = { titulo: 'Documentos do veículo', pedido: 'Precisamos do CRLV e do contrato de financiamento assinado.', itens: ['CRLV', 'Contrato de financiamento'], vence: '2026-12-20', prazoFatal: '2026-12-28' };

// A linha do tempo de um negócio lida pela regra de conversa do Portal (portal/bitrix.js, "conversa"), com o cliente do Portal:
// só entra o que começa por uma das duas marcas. O Portal aplica essa leitura à pasta do caso e ao chamado; da diligência,
// hoje, ele mostra os campos (etapa, vencimento, orientação da recusa) — é por esta leitura que a conversa dela chegará lá.
async function comoOPortalLe(c, negocioId) {
  const { result } = await c.portal.chamar('crm.timeline.comment.list', { filter: { ENTITY_ID: Number(negocioId), ENTITY_TYPE: 'deal' }, select: ['ID', 'CREATED', 'COMMENT', 'AUTHOR_ID'], order: { ID: 'ASC' } });
  return result.map((x) => String(x.COMMENT || '')).flatMap((t) => (t.startsWith(Portal.MARCA_DEXSATA) ? [['dexsata', t.slice(Portal.MARCA_DEXSATA.length).trim()]]
    : t.startsWith(Portal.MARCA_PARCEIRA) ? [['parceira', t.slice(Portal.MARCA_PARCEIRA.length).split('\n').slice(1).join('\n').trim()]] : []));
}

test('o módulo exporta os dez grupos do contrato', () => {
  assert.deepEqual(Object.keys(O).sort(), ['anexos', 'avisos', 'chamados', 'consultas', 'despesas', 'diligencias', 'faturas', 'followups', 'ia', 'revisao']);
  const funcoes = (grupo) => Object.keys(O[grupo]).sort();
  assert.deepEqual(funcoes('diligencias'), ['arquivo', 'cancelar', 'comentar', 'criar', 'decidir', 'listar', 'obter', 'prorrogar']);
  assert.deepEqual(funcoes('chamados'), ['cancelar', 'listar', 'obter', 'resolver', 'responder']);
  assert.deepEqual(funcoes('consultas'), ['abrir', 'listar', 'responder', 'validar']);
  assert.deepEqual(funcoes('revisao'), ['arquivo', 'enviar', 'pedirAjuste', 'validar']);
  assert.deepEqual(funcoes('followups'), ['adiar', 'cancelar', 'concluir', 'criar', 'listar']);
  assert.deepEqual(funcoes('faturas'), ['cancelar', 'criar', 'desfazerRecebimento', 'desfazerRepasse', 'encargos', 'receber', 'repassar', 'sincronizarEtapas', 'situacao']);
  assert.deepEqual(funcoes('despesas'), ['agendar', 'cancelar', 'criar', 'desfazerPagamento', 'pagar', 'sincronizarEtapas']);
  assert.deepEqual(funcoes('ia'), ['assumir', 'conversa', 'devolver', 'listar', 'responder']);
  assert.deepEqual(funcoes('anexos'), ['baixar']);
  assert.deepEqual(funcoes('avisos'), ['criar', 'encerrar', 'listar']);
});

// ================= Diligências =================
test('diligência: o advogado do caso cria; nasce no Bitrix24 como o Portal lê e aparece só para a parceira certa', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const id = await c.ok(BEATRIZ, 'diligencias.criar', { casoId: caso.id, ...DILIGENCIA });
  const d = c.bruto(id);
  assert.equal(d.CATEGORY_ID, String(IDS.funis[F.dilig]));
  c.naEtapa(id, F.dilig, 'Novo · dar ciência');
  assert.equal(d.TITLE, DILIGENCIA.titulo);
  assert.equal(d.COMPANY_ID, String(c.RM));
  assert.equal(d.ASSIGNED_BY_ID, String(BEATRIZ));
  assert.equal(d[dx('CASO')], String(caso.id));
  assert.equal(d[dx('PEDIDO')], DILIGENCIA.pedido);
  assert.deepEqual(d[dx('ITENS')], DILIGENCIA.itens);
  assert.equal(d[dx('VENCE')], dataUf('2026-12-20'));
  assert.equal(d[dx('PRZFATAL')], dataUf('2026-12-28'));
  assert.equal(d[dx('DECISAO')], '');

  const [evento] = c.linhas('eventos', 'caso_id = ?', caso.id);
  assert.equal(evento.tipo, 'parceira');
  assert.equal(evento.titulo, 'Diligência pedida à parceira');
  assert.match(evento.texto, /Documentos do veículo — vence em 20\/12\/2026/);
  assert.equal(evento.quem_id, String(BEATRIZ));
  const [auditada] = c.auditoria('diligencias.criar');
  assert.equal(auditada.alvo, `diligencia:${id}`);
  assert.equal(auditada.quem_id, String(BEATRIZ));
  assert.equal(auditada.detalhe.casoId, caso.id);

  const [noPortal] = await c.portal.prazos(c.RM);
  assert.equal(noPortal.id, id);
  assert.equal(noPortal.titulo, DILIGENCIA.titulo);
  assert.equal(noPortal.casoId, caso.id);
  assert.equal(noPortal.numeroCaso, caso.numero);
  assert.equal(noPortal.cliente, caso.cliente);
  assert.equal(noPortal.advogado, 'Dra. Beatriz Lopes');
  assert.equal(noPortal.coluna, 'novo');
  assert.equal(noPortal.pedido, DILIGENCIA.pedido);
  assert.deepEqual(noPortal.itens, [{ n: 1, nome: 'CRLV', arquivo: '' }, { n: 2, nome: 'Contrato de financiamento', arquivo: '' }]);
  assert.equal(noPortal.vence.slice(0, 10), '2026-12-20');
  assert.equal(noPortal.fatal.slice(0, 10), '2026-12-28');
  assert.deepEqual(await c.portal.prazos(c.CJ), [], 'a outra parceira não pode ver a diligência');
  assert.equal((await c.portal.caso(c.RM, caso.id)).prazos[0].id, id, 'a diligência aparece na pasta do caso, no Portal');
  // a cópia do histórico no caso é interna: não entra na conversa que a parceira vê
  assert.deepEqual((await c.portal.caso(c.RM, caso.id)).observacoes, []);
});

test('diligência: coordenação técnica e diretoria criam em qualquer caso; sem itens e sem prazo fatal também vale', async (t) => {
  const c = await cena(t), caso = c.novoCaso({ advogado: RENATA });
  const id = await c.ok(COORD_TEC, 'diligencias.criar', { casoId: String(caso.id), titulo: 'Confirmar endereço', pedido: 'Confirmar com o cliente o endereço atual.', vence: HOJE });
  assert.equal(c.bruto(id).ASSIGNED_BY_ID, String(RENATA), 'o responsável é o advogado do caso, não quem criou');
  assert.deepEqual(c.campo(id, 'ITENS'), []);
  assert.equal(c.campo(id, 'PRZFATAL'), '');
  await c.ok(DIRETOR, 'diligencias.criar', { casoId: caso.id, ...DILIGENCIA });
  assert.equal(c.f.negocios.size, 3);
});

test('diligência: criar é recusado por perfil, dono, caso e entrada — e nada é gravado', async (t) => {
  const c = await cena(t), caso = c.novoCaso(), deOutra = c.novoCaso({ advogado: RENATA });
  const semParceira = c.novoCaso({ empresa: null }), trabalhista = c.novoCaso({ funil: 'Trabalhista', empresa: null });
  const dados = { casoId: caso.id, ...DILIGENCIA };
  for (const perfil of [COORD_ADM, FINANCEIRO, COMERCIAL]) assert.equal(await c.recusa(403, perfil, 'diligencias.criar', dados), 'Seu perfil não tem acesso a esta função.');
  await c.recusa(404, BEATRIZ, 'diligencias.criar', { ...dados, casoId: deOutra.id });
  await c.recusa(404, DIRETOR, 'diligencias.criar', { ...dados, casoId: 999999 });
  assert.match(await c.recusa(400, DIRETOR, 'diligencias.criar', { ...dados, casoId: semParceira.id }), /não tem empresa parceira/);
  assert.match(await c.recusa(400, DIRETOR, 'diligencias.criar', { ...dados, casoId: trabalhista.id }), /não tem empresa parceira/);
  const ruins = [
    { casoId: undefined }, { casoId: 'abc' }, { casoId: -1 }, { casoId: 1.5 }, { titulo: 'abc' }, { titulo: 'x'.repeat(161) }, { titulo: 42 }, { pedido: 'curto' }, { pedido: 'x'.repeat(4001) },
    { itens: 'CRLV' }, { itens: ['CRLV', 'crlv'] }, { itens: ['a'] }, { itens: [42] }, { itens: Array.from({ length: 21 }, (_, i) => `Documento ${i}`) },
    { vence: undefined }, { vence: '2026-02-30' }, { vence: '20/12/2026' }, { vence: '2026-12-09' }, { prazoFatal: '2026-12-19' }, { prazoFatal: 'amanhã' },
  ];
  for (const ruim of ruins) await c.recusa(400, BEATRIZ, 'diligencias.criar', { ...dados, ...ruim });
  await c.recusa(400, BEATRIZ, 'diligencias.criar', null);
});

test('diligência: Bitrix24 fora do ar na criação → 502 e nada no banco; falha só no histórico não desfaz a criação', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  c.f.falhar('crm.deal.add');
  assert.equal(await c.recusa(502, BEATRIZ, 'diligencias.criar', { casoId: caso.id, ...DILIGENCIA }), 'O Bitrix24 não respondeu. Tente de novo em instantes.');
  c.f.falhar('crm.timeline.comment.add', 5);
  const id = await c.ok(BEATRIZ, 'diligencias.criar', { casoId: caso.id, ...DILIGENCIA });
  assert.ok(c.bruto(id), 'a diligência foi criada');
  assert.equal(c.auditoria('diligencias.criar').length, 1, 'a operação feita fica na auditoria mesmo sem a cópia do histórico');
});

test('diligência: a parceira dá ciência, anexa e entrega pelo Portal; o CRM baixa o arquivo e valida', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const id = await c.ok(BEATRIZ, 'diligencias.criar', { casoId: caso.id, ...DILIGENCIA });
  await c.portal.ciencia(c.RM, id, 'Ana da Revisa', '2026-12-10T15:05:00.000Z');
  c.naEtapa(id, F.dilig, 'Em andamento');
  await c.portal.anexarPrazo(c.RM, id, 1, 'crlv.pdf', PDF);
  await c.portal.anexarPrazo(c.RM, id, 2, 'contrato.pdf', PDF);
  await c.portal.entregar(c.RM, id);
  c.naEtapa(id, F.dilig, 'Com o advogado · validando');

  const [naLista] = await c.ok(BEATRIZ, 'diligencias.listar', { etapas: ['Com o advogado · validando'] });
  assert.equal(naLista.id, id);
  assert.deepEqual(naLista.caso, { id: caso.id, numero: caso.numero, cliente: caso.cliente });
  const arquivo = await c.ok(BEATRIZ, 'diligencias.arquivo', id, 2);
  assert.equal(arquivo.nome, 'contrato.pdf');
  assert.equal(arquivo.base64, PDF);

  assert.equal(await c.ok(BEATRIZ, 'diligencias.decidir', id, { decisao: 'validar' }), 'Cumprido e baixado');
  c.naEtapa(id, F.dilig, 'Cumprido e baixado');
  assert.equal(c.campo(id, 'DECISAO'), c.f.lista('DECISAO', 'Validado'));
  assert.equal(c.campo(id, 'ORIENT'), '');
  const [noPortal] = await c.portal.prazos(c.RM);
  assert.equal(noPortal.coluna, 'baixado');
  assert.equal(noPortal.etapa, 'Cumprido e baixado');
  assert.equal(noPortal.decisao, 'Validado');
  assert.equal(noPortal.cienciaPor, 'Ana da Revisa');
  assert.deepEqual(noPortal.itens.map((i) => i.arquivo), ['crlv.pdf', 'contrato.pdf']);
  assert.equal(c.linhas('eventos', "titulo = 'Diligência validada'").length, 1);
  assert.deepEqual(c.auditoria('diligencias.decidir').map((l) => [l.alvo, l.detalhe.decisao, l.detalhe.etapa]), [[`diligencia:${id}`, 'validar', 'Cumprido e baixado']]);
  // decidida, não aceita outra decisão
  assert.match(await c.recusa(409, BEATRIZ, 'diligencias.decidir', id, { decisao: 'validar' }), /não está aguardando a validação/);
});

test('diligência: recusa com orientação volta para a parceira, conta as recusas e aparece para ela', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const id = await c.ok(BEATRIZ, 'diligencias.criar', { casoId: caso.id, titulo: 'CRLV do veículo', pedido: 'Enviar o CRLV atualizado do veículo.', itens: ['CRLV'], vence: '2026-12-20' });
  // só decide o que está aguardando validação
  await c.recusa(409, BEATRIZ, 'diligencias.decidir', id, { decisao: 'recusar', orientacao: 'O documento está ilegível.' });
  await c.portal.ciencia(c.RM, id, 'Ana da Revisa', AGORA);
  await c.portal.anexarPrazo(c.RM, id, 1, 'crlv.pdf', PDF);
  await c.portal.entregar(c.RM, id);
  assert.equal(c.campo(id, 'DECISAO'), c.f.lista('DECISAO', 'Pendente'));

  for (const ruim of [{ decisao: 'recusar' }, { decisao: 'recusar', orientacao: 'curta' }, { decisao: 'recusar', orientacao: 'x'.repeat(2001) }, { decisao: 'aprovar', orientacao: 'O documento está ilegível.' }, {}]) {
    await c.recusa(400, BEATRIZ, 'diligencias.decidir', id, ruim);
  }
  const orientacao = 'O CRLV está ilegível: envie nova digitalização, frente e verso.';
  assert.equal(await c.ok(BEATRIZ, 'diligencias.decidir', id, { decisao: 'recusar', orientacao }), 'Em andamento');
  c.naEtapa(id, F.dilig, 'Em andamento');
  assert.equal(c.campo(id, 'DECISAO'), c.f.lista('DECISAO', 'Recusado'));
  assert.equal(c.campo(id, 'ORIENT'), orientacao);
  assert.equal(c.campo(id, 'RECUSAS'), '1');
  // a orientação vai como mensagem para a parceira NA DILIGÊNCIA, com a marca que o Portal reconhece
  assert.deepEqual(c.comentariosDe(id), [`${Portal.MARCA_DEXSATA} ${orientacao}`]);

  const [noPortal] = await c.portal.prazos(c.RM);
  assert.equal(noPortal.coluna, 'andamento');
  assert.equal(noPortal.decisao, 'Recusado');
  assert.equal(noPortal.orientacao, orientacao);
  assert.equal(noPortal.recusas, 1);
  const { conversa } = await c.ok(COORD_TEC, 'diligencias.obter', id);
  assert.deepEqual(conversa.map((m) => [m.de, m.quem, m.texto]), [['dexsata', 'Dra. Beatriz Lopes', orientacao]]);
  // e, lida pela regra de conversa do Portal, a orientação é uma mensagem da DEXSATA para a parceira
  assert.deepEqual(await comoOPortalLe(c, id), [['dexsata', orientacao]]);
  assert.deepEqual((await c.portal.caso(c.RM, caso.id)).observacoes, [], 'a conversa do caso não recebe a orientação da diligência');

  // a parceira entrega de novo e é recusada outra vez: a conta sobe
  await c.portal.entregar(c.RM, id);
  await c.ok(COORD_TEC, 'diligencias.decidir', id, { decisao: 'recusar', orientacao: 'Ainda ilegível: fotografe com boa luz.' });
  assert.equal(c.campo(id, 'RECUSAS'), '2');
  assert.equal((await c.portal.prazos(c.RM))[0].recusas, 2);
  assert.equal(c.linhas('eventos', "titulo = 'Diligência devolvida à parceira'").length, 2);
});

test('diligência: pedido de baixa da parceira, aprovado, vai para "Baixado a pedido, com termo de risco"', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const id = await c.ok(BEATRIZ, 'diligencias.criar', { casoId: caso.id, ...DILIGENCIA });
  await c.portal.ciencia(c.RM, id, 'Ana da Revisa', AGORA);
  await c.portal.pedirBaixa(c.RM, id, 'Ana da Revisa', AGORA, { motivo: 'Sem contato com o cliente final', tentativas: [{ data: '2026-12-08', meio: 'Telefone', resultado: 'Não atendeu' }], informacoes: 'Cliente mudou de cidade.' });
  assert.equal(await c.ok(BEATRIZ, 'diligencias.decidir', id, { decisao: 'validar', orientacao: 'Baixa aceita: seguimos sem o documento.' }), 'Baixado a pedido, com termo de risco');
  c.naEtapa(id, F.dilig, 'Baixado a pedido, com termo de risco');
  assert.equal(c.campo(id, 'DECISAO'), c.f.lista('DECISAO', 'Baixa aprovada'));
  assert.equal(c.campo(id, 'ORIENT'), '', 'ORIENT é só a orientação de quando recusa');
  const [noPortal] = await c.portal.prazos(c.RM);
  assert.equal(noPortal.decisao, 'Baixa aprovada');
  assert.equal(noPortal.motivoBaixa, 'Sem contato com o cliente final');
  assert.equal(c.linhas('eventos', "titulo LIKE 'Baixa da diligência aprovada%'").length, 1);
});

test('diligência: Bitrix24 falha no meio da decisão — sem a atualização nada muda; sem o comentário a decisão vale e a falta fica na auditoria', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const id = await c.ok(BEATRIZ, 'diligencias.criar', { casoId: caso.id, titulo: 'CRLV do veículo', pedido: 'Enviar o CRLV atualizado do veículo.', itens: ['CRLV'], vence: '2026-12-20' });
  await c.portal.ciencia(c.RM, id, 'Ana da Revisa', AGORA);
  await c.portal.anexarPrazo(c.RM, id, 1, 'crlv.pdf', PDF);
  await c.portal.entregar(c.RM, id);
  const recusar = { decisao: 'recusar', orientacao: 'Falta o CRLV: anexe o documento.' };
  c.f.falhar('crm.deal.update');
  await c.recusa(502, BEATRIZ, 'diligencias.decidir', id, recusar);
  c.naEtapa(id, F.dilig, 'Com o advogado · validando');

  c.f.falhar('crm.timeline.comment.add', 5);
  assert.equal(await c.ok(BEATRIZ, 'diligencias.decidir', id, recusar), 'Em andamento');
  assert.equal(c.campo(id, 'ORIENT'), recusar.orientacao, 'a orientação está no campo que o Portal mostra');
  assert.deepEqual(c.comentariosDe(id), []);
  assert.equal(c.auditoria('diligencias.decidir')[0].detalhe.semMensagem, true);
});

test('diligência: decidir, prorrogar, comentar e cancelar são recusados por perfil, dono e identificador — e nada é gravado', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const id = await c.ok(BEATRIZ, 'diligencias.criar', { casoId: caso.id, titulo: 'CRLV do veículo', pedido: 'Enviar o CRLV atualizado do veículo.', itens: ['CRLV'], vence: '2026-12-20' });
  await c.portal.ciencia(c.RM, id, 'Ana da Revisa', AGORA);
  await c.portal.anexarPrazo(c.RM, id, 1, 'crlv.pdf', PDF);
  await c.portal.entregar(c.RM, id);
  // perfil e dono vêm antes do estado: quem não alcança a diligência não fica sabendo nem em que etapa ela está
  const pedidos = [
    ['diligencias.decidir', { decisao: 'validar' }], ['diligencias.decidir', { decisao: 'recusar', orientacao: 'Falta o contrato assinado.' }],
    ['diligencias.prorrogar', { vence: '2026-12-24', resposta: 'Prorrogado até a véspera do Natal.' }], ['diligencias.cancelar', { motivo: 'O cliente desistiu da ação.' }],
    ['diligencias.comentar', 'Mensagem de quem não cuida deste caso.'],
  ];
  for (const [caminho, dados] of pedidos) {
    // quem só lê (coordenação administrativa) e quem nem vê (financeiro, comercial)
    for (const perfil of [COORD_ADM, FINANCEIRO, COMERCIAL]) assert.equal(await c.recusa(403, perfil, caminho, id, dados), 'Seu perfil não tem acesso a esta função.');
    assert.equal(await c.recusa(404, RENATA, caminho, id, dados), 'Registro não encontrado.', 'advogada de outro caso não alcança a diligência');
    for (const ruim of ['abc', 0, -1, 999999, caso.id]) await c.recusa(404, DIRETOR, caminho, ruim, dados);
  }
  c.naEtapa(id, F.dilig, 'Com o advogado · validando');
  assert.deepEqual([c.linhas('auditoria').length, c.linhas('eventos').length], [1, 1], 'só a criação ficou registrada');
});

test('diligência: Bitrix24 falha no meio de prorrogar e de cancelar — sem a atualização nada muda; sem o comentário a mudança vale', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const id = await c.ok(BEATRIZ, 'diligencias.criar', { casoId: caso.id, ...DILIGENCIA });
  const prorrogar = { vence: '2026-12-24', resposta: 'Prorrogado até a véspera do Natal.' }, cancelar = { motivo: 'O cliente desistiu da ação.' };
  for (const metodo of ['crm.deal.get', 'crm.deal.update']) {
    c.f.falhar(metodo);
    assert.equal(await c.recusa(502, BEATRIZ, 'diligencias.prorrogar', id, prorrogar), 'O Bitrix24 não respondeu. Tente de novo em instantes.');
    c.f.falhar(metodo);
    await c.recusa(502, BEATRIZ, 'diligencias.cancelar', id, cancelar);
  }
  assert.equal(c.campo(id, 'VENCE'), dataUf('2026-12-20'));
  c.naEtapa(id, F.dilig, 'Novo · dar ciência');

  // a atualização passa e o aviso não: a data nova vale (é o que o Portal mostra) e a falta do aviso fica na auditoria
  c.f.falhar('crm.timeline.comment.add', 5);
  assert.equal(await c.ok(BEATRIZ, 'diligencias.prorrogar', id, prorrogar), '2026-12-24');
  assert.equal(c.campo(id, 'VENCE'), dataUf('2026-12-24'));
  assert.equal((await c.portal.prazos(c.RM))[0].vence.slice(0, 10), '2026-12-24');
  assert.deepEqual(c.auditoria('diligencias.prorrogar').map((l) => [l.detalhe.para, l.detalhe.semMensagem, l.detalhe.semHistorico]), [['2026-12-24', true, undefined]]);
  assert.equal(c.linhas('eventos', "titulo = 'Vencimento da diligência alterado'").length, 1, 'o evento fica no banco mesmo sem a cópia no Bitrix24');

  c.f.falhar('crm.timeline.comment.add', 5);
  assert.equal(await c.ok(BEATRIZ, 'diligencias.cancelar', id, cancelar), 'Cancelado');
  c.naEtapa(id, F.dilig, 'Cancelado');
  assert.equal(c.auditoria('diligencias.cancelar')[0].detalhe.semMensagem, true);
  assert.deepEqual(c.comentariosDe(id), []);

  // listar e abrir com o Bitrix24 fora do ar: 502, sem inventar lista vazia
  c.f.falhar('crm.deal.list');
  await c.recusa(502, BEATRIZ, 'diligencias.listar');
  c.f.falhar('crm.deal.get');
  await c.recusa(502, BEATRIZ, 'diligencias.obter', id);
  c.f.falhar('crm.timeline.comment.list');
  await c.recusa(502, BEATRIZ, 'diligencias.obter', id);
});

test('diligência: prorrogar muda o vencimento, limpa o pedido de mais prazo e responde à parceira', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const id = await c.ok(BEATRIZ, 'diligencias.criar', { casoId: caso.id, ...DILIGENCIA });
  await c.portal.maisPrazo(c.RM, id, 'Ana da Revisa', 'Preciso de mais 5 dias: o cliente está viajando.');
  assert.equal((await c.portal.prazos(c.RM))[0].maisPrazo, 'Ana da Revisa: Preciso de mais 5 dias: o cliente está viajando.');

  await c.recusa(400, BEATRIZ, 'diligencias.prorrogar', id, { vence: '2026-12-29', resposta: 'Pode ser.' });      // além do prazo fatal (28/12)
  await c.recusa(400, BEATRIZ, 'diligencias.prorrogar', id, { vence: '2026-12-09', resposta: 'Pode ser.' });      // data que já passou
  await c.recusa(400, BEATRIZ, 'diligencias.prorrogar', id, { vence: '2026-13-01' });
  await c.recusa(400, BEATRIZ, 'diligencias.prorrogar', id, {});
  await c.recusa(400, BEATRIZ, 'diligencias.prorrogar', id, { vence: '2026-12-20', resposta: 'Não dá.' });        // mesma data pede explicação
  await c.recusa(403, COORD_ADM, 'diligencias.prorrogar', id, { vence: '2026-12-24' });

  assert.equal(await c.ok(BEATRIZ, 'diligencias.prorrogar', id, { vence: '2026-12-24', resposta: 'Prorrogado, mas é o limite.' }), '2026-12-24');
  assert.equal(c.campo(id, 'VENCE'), dataUf('2026-12-24'));
  assert.equal(c.campo(id, 'MAISPRAZO'), '');
  assert.deepEqual(c.comentariosDe(id), [`${Portal.MARCA_DEXSATA} Novo vencimento: 24/12/2026. Prorrogado, mas é o limite.`]);
  const [noPortal] = await c.portal.prazos(c.RM);
  assert.equal(noPortal.vence.slice(0, 10), '2026-12-24');
  assert.equal(noPortal.maisPrazo, '');
  assert.deepEqual(c.auditoria('diligencias.prorrogar').map((l) => [l.detalhe.de, l.detalhe.para]), [['2026-12-20', '2026-12-24']]);
  assert.equal(c.linhas('eventos', "titulo = 'Vencimento da diligência alterado'").length, 1);

  // sem pedido pendente, a mesma data não é mudança nenhuma
  assert.match(await c.recusa(400, BEATRIZ, 'diligencias.prorrogar', id, { vence: '2026-12-24', resposta: 'Fica como está mesmo.' }), /já está valendo/);
  // pedido novo, negado: a data fica, o pedido some e a parceira recebe a explicação
  await c.portal.maisPrazo(c.RM, id, 'Ana da Revisa', 'Mais uma semana, por favor.');
  await c.ok(COORD_TEC, 'diligencias.prorrogar', id, { vence: '2026-12-24', resposta: 'O prazo judicial não permite outra prorrogação.' });
  assert.equal(c.campo(id, 'VENCE'), dataUf('2026-12-24'));
  assert.equal(c.campo(id, 'MAISPRAZO'), '');
  assert.match(c.comentariosDe(id)[1], /^\[Para a parceira\] O vencimento continua em 24\/12\/2026\. O prazo judicial/);

  // depois de entregue, o vencimento não muda mais
  await c.portal.ciencia(c.RM, id, 'Ana da Revisa', AGORA);
  await c.portal.pedirBaixa(c.RM, id, 'Ana da Revisa', AGORA, { motivo: 'Outro', tentativas: [], informacoes: 'Sem retorno.' });
  await c.recusa(409, BEATRIZ, 'diligencias.prorrogar', id, { vence: '2026-12-26' });
});

test('diligência: cancelar encerra em "Cancelado" e avisa a parceira; encerrada não cancela de novo', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const id = await c.ok(BEATRIZ, 'diligencias.criar', { casoId: caso.id, ...DILIGENCIA });
  await c.recusa(400, BEATRIZ, 'diligencias.cancelar', id, { motivo: 'curto' });
  await c.recusa(400, BEATRIZ, 'diligencias.cancelar', id);
  await c.recusa(403, COORD_ADM, 'diligencias.cancelar', id, { motivo: 'O cliente desistiu da ação.' });
  await c.recusa(404, RENATA, 'diligencias.cancelar', id, { motivo: 'O cliente desistiu da ação.' });
  assert.equal(await c.ok(BEATRIZ, 'diligencias.cancelar', id, { motivo: 'O cliente desistiu da ação.' }), 'Cancelado');
  c.naEtapa(id, F.dilig, 'Cancelado');
  // o motivo é interno: a parceira recebe só o aviso
  assert.deepEqual(c.comentariosDe(id), [`${Portal.MARCA_DEXSATA} Diligência cancelada pela DEXSATA.`]);
  assert.equal((await c.portal.prazos(c.RM))[0].etapa, 'Cancelado');
  assert.equal(c.auditoria('diligencias.cancelar')[0].detalhe.motivo, 'O cliente desistiu da ação.');
  assert.match(c.linhas('eventos', "titulo = 'Diligência cancelada'")[0].texto, /O cliente desistiu da ação\./);
  await c.recusa(409, BEATRIZ, 'diligencias.cancelar', id, { motivo: 'O cliente desistiu da ação.' });
});

test('diligência: a conversa junta o que a parceira escreve no Portal e o que a DEXSATA responde; nota interna fica de fora', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const id = await c.ok(BEATRIZ, 'diligencias.criar', { casoId: caso.id, ...DILIGENCIA });
  await c.portal.ciencia(c.RM, id, 'Ana da Revisa', AGORA);
  await c.portal.movimentar(c.RM, id, 'Ana da Revisa', 'Cliente prometeu o CRLV para sexta.\nLigo de novo na quinta.');
  await c.ok(BEATRIZ, 'diligencias.comentar', id, 'Combinado. Se não vier, peça a segunda via ao Detran.');
  c.f.comentario(id, 'Nota interna: a parceira costuma atrasar.', { autorId: COORD_TEC });
  c.f.comentario(id, `${Portal.MARCA_DEXSATA} Escrito direto no Bitrix24.`, { autorId: COORD_TEC });
  assert.equal(c.comentariosDe(id)[1], `${Portal.MARCA_DEXSATA} Combinado. Se não vier, peça a segunda via ao Detran.`);

  const { diligencia, conversa } = await c.ok(BEATRIZ, 'diligencias.obter', id);
  assert.equal(diligencia.id, id);
  assert.deepEqual(diligencia.caso, { id: caso.id, numero: caso.numero, cliente: caso.cliente });
  assert.deepEqual(conversa.map((m) => [m.de, m.quem, m.texto]), [
    ['parceira', 'Ana da Revisa', 'Cliente prometeu o CRLV para sexta.\nLigo de novo na quinta.'],
    ['dexsata', 'Dra. Beatriz Lopes', 'Combinado. Se não vier, peça a segunda via ao Detran.'],
    ['dexsata', 'Carlos Mendes', 'Escrito direto no Bitrix24.'],
  ]);
  assert.ok(conversa.every((m) => m.quando));
  assert.equal(c.linhas('eventos', "titulo = 'Mensagem para a parceira na diligência'").length, 1);

  await c.recusa(400, BEATRIZ, 'diligencias.comentar', id, ' ');
  await c.recusa(400, BEATRIZ, 'diligencias.comentar', id, 'x'.repeat(2001));
  await c.recusa(403, COORD_ADM, 'diligencias.comentar', id, 'Mensagem da coordenação administrativa.');
  c.f.falhar('crm.timeline.comment.add');
  await c.recusa(502, BEATRIZ, 'diligencias.comentar', id, 'Mensagem que não chega ao Bitrix24.');
});

test('diligência: a lista usa uma chamada para as diligências e uma para os casos; advogado só vê as dos casos dele', async (t) => {
  const c = await cena(t);
  const casos = [c.novoCaso(), c.novoCaso({ cliente: 'Paula Ramos Dias' }), c.novoCaso({ advogado: RENATA, empresa: c.CJ, cliente: 'Diego Lima' })];
  const ids = [];
  for (const caso of casos) ids.push(await c.ok(DIRETOR, 'diligencias.criar', { casoId: caso.id, ...DILIGENCIA }));
  ids.push(await c.ok(DIRETOR, 'diligencias.criar', { casoId: casos[0].id, ...DILIGENCIA, titulo: 'Segunda diligência do mesmo caso' }));

  c.f.chamadas.length = 0;
  const todas = await c.ok(COORD_ADM, 'diligencias.listar');
  assert.deepEqual(todas.map((d) => d.id).sort(), [...ids].sort());
  assert.deepEqual(todas.find((d) => d.id === ids[2]).caso, { id: casos[2].id, numero: casos[2].numero, cliente: 'Diego Lima' });
  assert.equal(c.chamadas('crm.deal.list').length, 2, 'uma listagem para as diligências, uma para os casos');
  assert.equal(c.chamadas('crm.deal.get').length, 0, 'nunca uma leitura por item');

  assert.deepEqual((await c.ok(BEATRIZ, 'diligencias.listar')).map((d) => d.id).sort(), [ids[0], ids[1], ids[3]].sort());
  assert.deepEqual((await c.ok(RENATA, 'diligencias.listar')).map((d) => d.id), [ids[2]]);
  assert.deepEqual((await c.ok(BEATRIZ, 'diligencias.listar', { casoId: casos[2].id })), [], 'pedir o caso de outro não abre nada');
  assert.deepEqual((await c.ok(DIRETOR, 'diligencias.listar', { casoId: casos[0].id })).map((d) => d.id).sort(), [ids[0], ids[3]].sort());
  await c.ok(DIRETOR, 'diligencias.cancelar', ids[3], { motivo: 'Pedido em duplicidade.' });
  assert.deepEqual((await c.ok(DIRETOR, 'diligencias.listar', { etapas: ['Cancelado'] })).map((d) => d.id), [ids[3]]);
  assert.deepEqual((await c.ok(DIRETOR, 'diligencias.listar', { etapas: 'Novo · dar ciência', casoId: casos[0].id })).map((d) => d.id), [ids[0]]);
  assert.deepEqual(await c.ok(DIRETOR, 'diligencias.listar', { etapas: [] }), []);

  // o dono é o advogado do caso HOJE: redistribuído o caso, a diligência muda de mãos
  c.bruto(casos[1].id)[dx('ADVOGADO')] = String(RENATA);
  assert.deepEqual((await c.ok(RENATA, 'diligencias.listar')).map((d) => d.id).sort(), [ids[1], ids[2]].sort());
  await c.recusa(404, BEATRIZ, 'diligencias.obter', ids[1]);
  assert.equal((await c.ok(RENATA, 'diligencias.obter', ids[1])).diligencia.id, ids[1]);

  await c.recusa(400, DIRETOR, 'diligencias.listar', { etapas: ['Etapa que não existe'] });
  await c.recusa(400, DIRETOR, 'diligencias.listar', { etapas: 7 });
  await c.recusa(400, DIRETOR, 'diligencias.listar', { casoId: 'abc' });
  for (const perfil of [FINANCEIRO, COMERCIAL]) await c.recusa(403, perfil, 'diligencias.listar');
});

test('diligência: abrir e baixar arquivo respeitam dono, funil e a pasta do caso', async (t) => {
  const c = await cena(t), caso = c.novoCaso(), outro = c.novoCaso({ advogado: RENATA });
  const id = await c.ok(BEATRIZ, 'diligencias.criar', { casoId: caso.id, ...DILIGENCIA });
  await c.portal.ciencia(c.RM, id, 'Ana da Revisa', AGORA);
  await c.portal.anexarPrazo(c.RM, id, 1, 'crlv.pdf', PDF);

  await c.recusa(404, RENATA, 'diligencias.obter', id);
  await c.recusa(404, RENATA, 'diligencias.arquivo', id, 1);
  for (const perfil of [FINANCEIRO, COMERCIAL]) { await c.recusa(403, perfil, 'diligencias.obter', id); await c.recusa(403, perfil, 'diligencias.arquivo', id, 1); }
  for (const ruim of ['abc', 0, -3, '1; DROP', 999999, caso.id]) await c.recusa(404, DIRETOR, 'diligencias.obter', ruim);   // o caso é negócio de outro funil
  assert.equal((await c.ok(COORD_ADM, 'diligencias.arquivo', id, '1')).base64, PDF, 'quem só lê também baixa');
  for (const n of [2, 3, 0, 'x', null]) await c.recusa(404, BEATRIZ, 'diligencias.arquivo', id, n);                         // item sem arquivo ou que não existe

  // O JSON do registro é escrito pelo Portal: se apontar para um arquivo de fora da pasta do caso, o CRM não entrega.
  const alheio = c.f.arquivo(outro.pasta, 'documento-de-outro-cliente.pdf', PDF_BYTES);
  c.bruto(id)[dx('TENTATIVAS')] = JSON.stringify({ itens: { 1: { id: alheio, nome: 'crlv.pdf', tamanho: 10, em: AGORA } } });
  await c.recusa(404, BEATRIZ, 'diligencias.arquivo', id, 1);
  c.bruto(id)[dx('TENTATIVAS')] = '{"itens": "isto não é um objeto"}';
  await c.recusa(404, BEATRIZ, 'diligencias.arquivo', id, 1);
  c.bruto(id)[dx('TENTATIVAS')] = 'isto não é JSON';
  await c.recusa(404, BEATRIZ, 'diligencias.arquivo', id, 1);
});

// ================= Chamados =================
async function chamadoDoPortal(c, caso, destino = 'Dúvida técnica') {
  return c.portal.abrirChamado(c.RM, 'Ana da Revisa', { destino, casoId: caso ? caso.id : 0, assunto: 'Andamento do processo do Marcos', mensagem: 'O cliente pergunta quando sai a decisão da liminar.' });
}

test('chamado: aberto no Portal, respondido no CRM, e a resposta aparece no Portal; a parceira reabre escrevendo de novo', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const { id, numero } = await chamadoDoPortal(c, caso);
  assert.equal(numero, `CH-${String(id).padStart(4, '0')}`);

  const aberto = await c.ok(COORD_ADM, 'chamados.obter', id);
  assert.equal(aberto.chamado.id, id);
  assert.deepEqual(aberto.conversa.map((m) => [m.de, m.quem, m.texto]), [['parceira', 'Ana da Revisa', 'O cliente pergunta quando sai a decisão da liminar.']]);

  const resposta = 'A liminar foi deferida ontem; o ofício ao banco sai até sexta.';
  assert.equal(await c.ok(BEATRIZ, 'chamados.responder', id, resposta), 'Respondido');
  c.naEtapa(id, F.chamados, 'Respondido');
  assert.equal(c.campo(id, 'RESP1EM'), '2026-12-10T18:00:00+03:00', 'primeira resposta: o instante do relógio, no fuso do portal');
  assert.equal(c.campo(id, 'RESPPOR'), String(BEATRIZ));
  assert.equal(c.comentariosDe(id)[1], `${Portal.MARCA_DEXSATA} ${resposta}`);

  const noPortal = await c.portal.conversaChamado(c.RM, id);
  assert.deepEqual(noPortal.map((m) => [m.de, m.texto]), [['parceira', 'O cliente pergunta quando sai a decisão da liminar.'], ['dexsata', resposta]]);
  const [listado] = await c.portal.chamados(c.RM);
  assert.equal(listado.etapa, 'Respondido');
  assert.equal(listado.responsavel, 'Dra. Beatriz Lopes');
  assert.ok(listado.primeiraResposta);
  assert.deepEqual(await c.portal.chamados(c.CJ), []);
  assert.deepEqual((await c.ok(DIRETOR, 'chamados.obter', id)).conversa.map((m) => [m.de, m.quem]), [['parceira', 'Ana da Revisa'], ['dexsata', 'Dra. Beatriz Lopes']]);

  const [evento] = c.linhas('eventos', 'caso_id = ?', caso.id);
  assert.equal(evento.tipo, 'parceira');
  assert.equal(evento.titulo, `Resposta ao chamado ${numero}`);
  assert.deepEqual(c.auditoria('chamados.responder').map((l) => [l.alvo, l.detalhe.primeira, l.quem_id]), [[`chamado:${id}`, true, String(BEATRIZ)]]);
  // a cópia do histórico é interna: a conversa do CASO, no Portal, continua vazia
  assert.deepEqual((await c.portal.caso(c.RM, caso.id)).observacoes, []);

  // a parceira escreve de novo: o Portal reabre; a segunda resposta não mexe na data da primeira
  await c.portal.responderChamado(c.RM, id, 'Ana da Revisa', 'E o prazo do banco para cumprir?');
  c.naEtapa(id, F.chamados, 'Aberto');
  c.relogio.agora = new Date('2026-12-11T12:00:00.000Z');
  await c.ok(COORD_TEC, 'chamados.responder', id, 'Cinco dias úteis a contar da intimação.');
  c.naEtapa(id, F.chamados, 'Respondido');
  assert.equal(c.campo(id, 'RESP1EM'), '2026-12-10T18:00:00+03:00');
  assert.equal(c.campo(id, 'RESPPOR'), String(COORD_TEC));
  assert.equal((await c.portal.conversaChamado(c.RM, id)).length, 4);
  assert.equal(c.auditoria('chamados.responder')[1].detalhe.primeira, false);
});

test('chamado: lista e acesso por perfil — financeiro só os de destino Financeiro, advogado só os dos casos dele', async (t) => {
  const c = await cena(t), meu = c.novoCaso(), deOutra = c.novoCaso({ advogado: RENATA });
  const tecnico = (await chamadoDoPortal(c, meu)).id, financeiro = (await chamadoDoPortal(c, null, 'Financeiro')).id;
  const alheio = (await chamadoDoPortal(c, deOutra, 'Sistemas')).id;
  const outraEmpresa = (await c.portal.abrirChamado(c.CJ, 'Bruno da Crédito', { destino: 'Financeiro', casoId: 0, assunto: 'Segunda via do boleto', mensagem: 'Preciso da segunda via do boleto de novembro.' })).id;
  const ids = (l) => l.map((x) => x.id).sort();

  for (const perfil of [DIRETOR, COORD_TEC, COORD_ADM]) assert.deepEqual(ids(await c.ok(perfil, 'chamados.listar')), [tecnico, financeiro, alheio, outraEmpresa].sort());
  assert.deepEqual(ids(await c.ok(FINANCEIRO, 'chamados.listar')), [financeiro, outraEmpresa].sort());
  assert.deepEqual(ids(await c.ok(BEATRIZ, 'chamados.listar')), [tecnico]);
  assert.deepEqual(ids(await c.ok(RENATA, 'chamados.listar')), [alheio]);
  assert.equal(await c.recusa(403, COMERCIAL, 'chamados.listar'), 'Seu perfil não tem acesso a esta função.');

  assert.deepEqual(ids(await c.ok(DIRETOR, 'chamados.listar', { empresaId: c.CJ })), [outraEmpresa]);
  assert.deepEqual(ids(await c.ok(DIRETOR, 'chamados.listar', { casoId: meu.id })), [tecnico]);
  assert.deepEqual(ids(await c.ok(DIRETOR, 'chamados.listar', { etapas: ['Respondido', 'Resolvido'] })), []);
  assert.deepEqual(ids(await c.ok(FINANCEIRO, 'chamados.listar', { empresaId: c.RM, etapas: ['Aberto'] })), [financeiro]);
  await c.recusa(400, DIRETOR, 'chamados.listar', { etapas: ['Novo'] });
  await c.recusa(400, DIRETOR, 'chamados.listar', { empresaId: 'x' });

  // abrir e agir: o que não é da pessoa não existe para ela
  await c.recusa(404, FINANCEIRO, 'chamados.obter', tecnico);
  await c.recusa(404, FINANCEIRO, 'chamados.responder', tecnico, 'Resposta do financeiro a um chamado técnico.');
  await c.recusa(404, BEATRIZ, 'chamados.obter', alheio);
  await c.recusa(404, BEATRIZ, 'chamados.obter', financeiro);              // chamado sem caso não é de advogado nenhum
  await c.recusa(404, BEATRIZ, 'chamados.responder', alheio, 'Resposta a chamado de caso alheio.');
  await c.recusa(404, BEATRIZ, 'chamados.resolver', alheio);
  await c.recusa(404, BEATRIZ, 'chamados.cancelar', alheio, { motivo: 'Chamado de caso que não é meu.' });
  for (const op of ['obter', 'resolver']) await c.recusa(403, COMERCIAL, `chamados.${op}`, tecnico);
  await c.recusa(403, COMERCIAL, 'chamados.responder', tecnico, 'Resposta do comercial.');
  await c.recusa(403, COMERCIAL, 'chamados.cancelar', tecnico, { motivo: 'Cancelamento pelo comercial.' });
  for (const ruim of ['abc', 0, 999999, meu.id]) await c.recusa(404, DIRETOR, 'chamados.obter', ruim);
  assert.equal(await c.ok(FINANCEIRO, 'chamados.responder', financeiro, 'Boleto reenviado por e-mail.'), 'Respondido');
  assert.equal(c.linhas('eventos').length, 0, 'chamado sem caso não tem histórico de caso');
});

test('chamado: resolver e cancelar encerram; encerrado não aceita resposta nem outra mudança', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const a = (await chamadoDoPortal(c, caso)).id, b = (await chamadoDoPortal(c, caso)).id;
  await c.recusa(400, COORD_ADM, 'chamados.responder', a, 'x');
  await c.recusa(400, COORD_ADM, 'chamados.responder', a, 'x'.repeat(4001));
  await c.recusa(400, COORD_ADM, 'chamados.responder', a, { texto: 'objeto no lugar do texto' });

  await c.ok(COORD_ADM, 'chamados.responder', a, 'Respondido por telefone e registrado aqui.');
  assert.equal(await c.ok(COORD_ADM, 'chamados.resolver', a), 'Resolvido');
  c.naEtapa(a, F.chamados, 'Resolvido');
  assert.equal((await c.portal.chamados(c.RM)).find((x) => x.id === a).etapaTipo, 'G');
  assert.match(await c.recusa(409, COORD_ADM, 'chamados.responder', a, 'Resposta depois de resolvido.'), /já foi encerrado/);
  await c.recusa(409, COORD_ADM, 'chamados.resolver', a);
  await c.recusa(409, COORD_ADM, 'chamados.cancelar', a, { motivo: 'Cancelar o que já foi resolvido.' });
  await assert.rejects(c.portal.responderChamado(c.RM, a, 'Ana da Revisa', 'Posso responder?'), { status: 409 });

  await c.recusa(400, DIRETOR, 'chamados.cancelar', b, { motivo: 'curto' });
  await c.recusa(400, DIRETOR, 'chamados.cancelar', b);
  assert.equal(await c.ok(DIRETOR, 'chamados.cancelar', b, { motivo: 'Aberto em duplicidade com o anterior.' }), 'Cancelado');
  c.naEtapa(b, F.chamados, 'Cancelado');
  const conversa = await c.portal.conversaChamado(c.RM, b);
  assert.deepEqual(conversa.map((m) => [m.de, m.texto])[1], ['dexsata', 'Chamado cancelado pela DEXSATA.'], 'o motivo é interno: a parceira recebe só o aviso');
  assert.deepEqual(c.linhas('eventos', 'caso_id = ?', caso.id).map((e) => e.titulo.replace(/CH-\d+/, 'CH')), ['Resposta ao chamado CH', 'Chamado CH resolvido', 'Chamado CH cancelado']);
  assert.equal(c.auditoria('chamados.resolver').length, 1);
  assert.equal(c.auditoria('chamados.cancelar')[0].detalhe.motivo, 'Aberto em duplicidade com o anterior.');
});

test('chamado: Bitrix24 falha no meio da resposta — sem o comentário nada muda; sem a mudança de etapa o chamado continua aberto', async (t) => {
  const c = await cena(t), { id } = await chamadoDoPortal(c, c.novoCaso());
  c.f.falhar('crm.timeline.comment.add');
  await c.recusa(502, COORD_ADM, 'chamados.responder', id, 'Resposta que não chega ao Bitrix24.');

  c.f.falhar('crm.deal.update');
  const r = await c.chamar(COORD_ADM, 'chamados.responder', id, 'Resposta gravada, etapa não.');
  assert.equal(r.status, 502);
  c.naEtapa(id, F.chamados, 'Aberto');
  assert.equal(c.campo(id, 'RESP1EM'), '');
  assert.equal(c.linhas('eventos').length, 0, 'operação que falhou não entra no histórico do caso como feita');
  // mas a resposta já está à vista da parceira: a auditoria guarda quem a escreveu, com a marca de que a etapa não mudou
  assert.deepEqual((await c.portal.conversaChamado(c.RM, id)).map((m) => [m.de, m.texto])[1], ['dexsata', 'Resposta gravada, etapa não.']);
  assert.deepEqual(c.auditoria('chamados.responder').map((l) => [l.alvo, l.quem_id, l.detalhe.semEtapa, l.detalhe.primeira]), [[`chamado:${id}`, String(COORD_ADM), true, true]]);
  assert.deepEqual((await c.ok(DIRETOR, 'chamados.obter', id)).conversa.map((m) => [m.de, m.quem])[1], ['dexsata', 'Patrícia Rocha']);

  // a pessoa tenta de novo: agora a etapa muda, e a primeira resposta continua sendo a primeira
  assert.equal(await c.ok(COORD_ADM, 'chamados.responder', id, 'Resposta gravada, etapa também.'), 'Respondido');
  assert.equal(c.campo(id, 'RESP1EM'), '2026-12-10T18:00:00+03:00');
  assert.deepEqual(c.auditoria('chamados.responder').map((l) => l.detalhe.semEtapa === true), [true, false]);

  c.f.falhar('crm.deal.update');
  await c.recusa(502, COORD_ADM, 'chamados.resolver', id);
  // cancelar: a etapa muda e o aviso não vai — o cancelamento vale e a falta do aviso fica na auditoria
  c.f.falhar('crm.timeline.comment.add', 5);
  assert.equal(await c.ok(COORD_ADM, 'chamados.cancelar', id, { motivo: 'Aberto em duplicidade com o anterior.' }), 'Cancelado');
  assert.deepEqual(c.auditoria('chamados.cancelar').map((l) => [l.detalhe.etapa, l.detalhe.semMensagem]), [['Cancelado', true]]);
  // listar e abrir com o Bitrix24 fora do ar: 502, sem inventar lista vazia
  c.f.falhar('crm.deal.list');
  await c.recusa(502, COORD_ADM, 'chamados.listar');
  c.f.falhar('crm.timeline.comment.list');
  await c.recusa(502, COORD_ADM, 'chamados.obter', id);
});

test('chamado: a lista e a ficha trazem o caso — número, cliente e advogado —, com uma chamada para os chamados e uma para os casos', async (t) => {
  const c = await cena(t), caso = c.novoCaso({ cliente: 'Paula Ramos Dias' }), deOutra = c.novoCaso({ advogado: RENATA, cliente: 'Diego Lima' });
  const comCaso = (await chamadoDoPortal(c, caso)).id, daRenata = (await chamadoDoPortal(c, deOutra, 'Financeiro')).id, semCaso = (await chamadoDoPortal(c, null, 'Financeiro')).id;
  const doCaso = (x) => [x.casoId, x.numeroCaso, x.cliente, x.advogadoId, x.advogado];
  const daPaula = [caso.id, caso.numero, 'Paula Ramos Dias', String(BEATRIZ), 'Dra. Beatriz Lopes'], doDiego = [deOutra.id, deOutra.numero, 'Diego Lima', String(RENATA), 'Dra. Renata Moura'];

  c.f.chamadas.length = 0;
  const porId = new Map((await c.ok(COORD_ADM, 'chamados.listar')).map((x) => [x.id, x]));
  assert.equal(c.chamadas('crm.deal.list').length, 2, 'uma listagem para os chamados, uma para os casos');
  assert.equal(c.chamadas('crm.deal.get').length, 0, 'nunca uma leitura por item');
  assert.deepEqual(doCaso(porId.get(comCaso)), daPaula);
  assert.deepEqual(doCaso(porId.get(daRenata)), doDiego);
  assert.deepEqual(doCaso(porId.get(semCaso)), [0, '', '', '', ''], 'chamado sem caso: campos do caso vazios, nunca indefinidos');
  assert.deepEqual([porId.get(comCaso).empresa, porId.get(comCaso).destino, porId.get(comCaso).abertoPor], ['Revisa Mais Consultoria', 'Dúvida técnica', 'Ana da Revisa']);

  assert.deepEqual(doCaso((await c.ok(BEATRIZ, 'chamados.obter', comCaso)).chamado), daPaula);
  assert.deepEqual((await c.ok(BEATRIZ, 'chamados.listar')).map(doCaso), [daPaula]);
  // o financeiro vê os de destino "Financeiro" — com o caso, quando há
  assert.deepEqual((await c.ok(FINANCEIRO, 'chamados.listar')).map(doCaso).sort((a, b) => a[0] - b[0]), [[0, '', '', '', ''], doDiego]);
  assert.deepEqual(doCaso((await c.ok(FINANCEIRO, 'chamados.obter', daRenata)).chamado), doDiego);

  // o dono é o advogado do caso HOJE: redistribuído o caso, o chamado muda de mãos
  c.bruto(caso.id)[dx('ADVOGADO')] = String(RENATA);
  assert.deepEqual(await c.ok(BEATRIZ, 'chamados.listar'), []);
  await c.recusa(404, BEATRIZ, 'chamados.obter', comCaso);
  await c.recusa(404, BEATRIZ, 'chamados.responder', comCaso, 'Resposta de quem já não cuida do caso.');
  assert.deepEqual((await c.ok(RENATA, 'chamados.listar')).map((x) => x.id).sort(), [comCaso, daRenata].sort());

  // caso que saiu do Bitrix24: para a coordenação o chamado continua (sem os dados do caso e sem histórico de caso);
  // para a advogada, chamado sem caso não é de ninguém
  c.f.negocios.delete(caso.id);
  assert.deepEqual(doCaso((await c.ok(COORD_ADM, 'chamados.obter', comCaso)).chamado), [caso.id, '', '', '', '']);
  await c.recusa(404, RENATA, 'chamados.obter', comCaso);
  assert.equal(await c.ok(COORD_ADM, 'chamados.responder', comCaso, 'O processo foi arquivado; seguimos por e-mail.'), 'Respondido');
  assert.deepEqual([c.linhas('eventos').length, c.auditoria('chamados.responder')[0].detalhe.semHistorico], [0, undefined]);
});

// O caso do chamado pode estar no funil Trabalhista (o negócio mudou de funil no Bitrix24, ou o chamado foi ligado a ele lá): a
// lista traz o número, o cliente e o advogado dele, como a ficha já trazia — no máximo uma listagem por funil de caso (o
// Trabalhista só para os casos que não estavam em Indicações), nunca uma leitura por item.
test('chamado: caso do funil Trabalhista também vem na lista — número, cliente e advogado —, sem leitura por item', async (t) => {
  const c = await cena(t);
  const indic = c.novoCaso({ cliente: 'Paula Ramos Dias' });
  const trab = c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', empresa: null, cliente: 'Rui T. Campos' });
  const chamadoDe = (caso, assunto) => c.f.novo(F.chamados, 'Aberto', { TITLE: assunto, COMPANY_ID: c.RM, CASO: caso.id, DESTINO: 'Dúvida técnica', ABERTOPOR: 'Ana da Revisa' });
  const doIndic = chamadoDe(indic, 'Andamento da revisional'), doTrab = chamadoDe(trab, 'Andamento da reclamação');
  const doCaso = (x) => [x.casoId, x.numeroCaso, x.cliente, x.advogadoId, x.advogado];
  const daPaula = [indic.id, indic.numero, 'Paula Ramos Dias', String(BEATRIZ), 'Dra. Beatriz Lopes'];
  const doRui = [trab.id, trab.numero, 'Rui T. Campos', String(BEATRIZ), 'Dra. Beatriz Lopes'];

  c.f.chamadas.length = 0;
  const porId = new Map((await c.ok(COORD_ADM, 'chamados.listar')).map((x) => [x.id, x]));
  assert.deepEqual(doCaso(porId.get(doTrab)), doRui);
  assert.deepEqual(doCaso(porId.get(doIndic)), daPaula);
  assert.equal(c.chamadas('crm.deal.list').length, 3, 'os chamados, os casos em Indicações e, no Trabalhista, só os que faltaram');
  assert.equal(c.chamadas('crm.deal.get').length, 0, 'nunca uma leitura por item');
  assert.deepEqual(doCaso((await c.ok(COORD_ADM, 'chamados.obter', doTrab)).chamado), doRui, 'a ficha e a lista dizem o mesmo');
  // A advogada do caso trabalhista vê o chamado dele na lista, como já via na ficha; a colega, não.
  const porNumero = (a, b) => a[0] - b[0];
  assert.deepEqual((await c.ok(BEATRIZ, 'chamados.listar')).map(doCaso).sort(porNumero), [daPaula, doRui].sort(porNumero));
  assert.deepEqual(await c.ok(RENATA, 'chamados.listar'), []);
  // O dobro de chamados de casos trabalhistas não muda o número de chamadas ao Bitrix24.
  for (let i = 0; i < 6; i++) chamadoDe(c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', empresa: null, cliente: `Cliente ${i} Souza` }), `Chamado ${i}`);
  c.f.chamadas.length = 0;
  const todos = await c.ok(COORD_ADM, 'chamados.listar');
  assert.equal(todos.length, 8);
  assert.ok(todos.every((x) => x.cliente), 'todo chamado com caso traz o cliente');
  assert.deepEqual([c.chamadas('crm.deal.list').length, c.chamadas('crm.deal.get').length], [3, 0]);
  // Só casos de Indicações: a listagem do Trabalhista nem sai.
  c.f.chamadas.length = 0;
  await c.ok(DIRETOR, 'chamados.listar', { casoId: indic.id });
  assert.equal(c.chamadas('crm.deal.list').length, 2);
});

test('histórico do caso: texto que passa do limite entra cortado, em vez de o fato ficar sem registro', async (t) => {
  const c = await cena(t), caso = c.novoCaso(), { id, numero } = await chamadoDoPortal(c, caso);
  const longa = 'Resposta longa, com todos os detalhes. '.repeat(102).trim();
  assert.ok(longa.length > 3900 && longa.length <= 4000, String(longa.length));
  assert.equal(await c.ok(BEATRIZ, 'chamados.responder', id, longa), 'Respondido');
  const [evento] = c.linhas('eventos', 'caso_id = ?', caso.id);
  assert.equal(evento.titulo, `Resposta ao chamado ${numero}`);
  assert.equal(evento.texto.length, 4000, 'o assunto do chamado mais a resposta passariam de 4000');
  assert.ok(evento.texto.startsWith('Andamento do processo do Marcos — Resposta longa') && evento.texto.endsWith('…'), evento.texto.slice(-40));
  assert.equal(c.auditoria('chamados.responder')[0].detalhe.semHistorico, undefined);
  assert.equal(c.comentariosDe(caso.id).length, 1, 'a cópia interna do evento está na linha do tempo do caso');
  // a parceira recebe a resposta inteira
  assert.equal((await c.portal.conversaChamado(c.RM, id))[1].texto, longa);
});

// ================= Consultas ao supervisor =================
test('consulta: o advogado abre em um prazo dele, o supervisor responde e valida; cada um vê o que lhe cabe', async (t) => {
  const c = await cena(t), caso = c.novoCaso(), prazo = c.novoPrazo(caso);
  const id = await c.ok(BEATRIZ, 'consultas.abrir', { prazoId: prazo, assunto: 'Tese da capitalização de juros', texto: 'Recorro só desse ponto ou também da tarifa de cadastro?' });
  const [linha] = c.linhas('consultas');
  assert.deepEqual({ ...linha }, { id, prazo_id: prazo, caso_id: caso.id, autor_id: String(BEATRIZ), autor_nome: 'Dra. Beatriz Lopes', assunto: 'Tese da capitalização de juros', status: 'aguardando', criado_em: AGORA, fechado_em: null });
  assert.deepEqual(c.linhas('consulta_msgs').map((m) => [m.consulta_id, m.autor_id, m.texto, m.quando]), [[id, String(BEATRIZ), 'Recorro só desse ponto ou também da tarifa de cadastro?', AGORA]]);
  const [evento] = c.linhas('eventos');
  assert.deepEqual([evento.caso_id, evento.prazo_id, evento.tipo, evento.titulo, evento.texto, evento.quem_id], [caso.id, prazo, 'coordenador', 'Consulta ao supervisor', 'Tese da capitalização de juros', String(BEATRIZ)]);
  assert.equal(c.auditoria('consultas.abrir')[0].alvo, `consulta:${id}`);

  const outra = await c.ok(RENATA, 'consultas.abrir', { assunto: 'Dúvida geral de prazo', texto: 'Feriado municipal suspende o prazo no TJRS?' });
  assert.deepEqual((await c.ok(BEATRIZ, 'consultas.listar')).map((x) => x.id), [id]);
  assert.deepEqual((await c.ok(RENATA, 'consultas.listar')).map((x) => x.id), [outra]);
  const todas = await c.ok(COORD_TEC, 'consultas.listar');
  assert.deepEqual(todas.map((x) => x.id), [outra, id]);
  assert.deepEqual(todas[1].mensagens, [{ autor_id: String(BEATRIZ), autor_nome: 'Dra. Beatriz Lopes', texto: 'Recorro só desse ponto ou também da tarifa de cadastro?', quando: AGORA }]);

  assert.equal(await c.ok(COORD_TEC, 'consultas.responder', id, 'Recorra dos dois pontos: há precedente recente do TJRS.'), 'respondida');
  assert.equal(c.linhas('consultas', 'id = ?', id)[0].status, 'respondida');
  assert.deepEqual((await c.ok(DIRETOR, 'consultas.listar', { status: 'respondida' })).map((x) => x.id), [id]);
  assert.deepEqual((await c.ok(DIRETOR, 'consultas.listar', { status: ['aguardando', 'validada'] })).map((x) => x.id), [outra]);
  assert.equal(await c.ok(BEATRIZ, 'consultas.responder', id, 'Certo. E o pedido de tutela, mantenho?'), 'aguardando');
  assert.equal(await c.ok(DIRETOR, 'consultas.responder', id, 'Mantenha.'), 'respondida');
  assert.equal(await c.ok(COORD_TEC, 'consultas.validar', id), 'validada');
  const fechada = c.linhas('consultas', 'id = ?', id)[0];
  assert.deepEqual([fechada.status, fechada.fechado_em], ['validada', AGORA]);
  assert.equal((await c.ok(BEATRIZ, 'consultas.listar'))[0].mensagens.length, 4);
  assert.deepEqual(c.linhas('eventos').map((e) => e.titulo), ['Consulta ao supervisor', 'Consulta respondida pelo supervisor', 'Consulta ao supervisor: nova mensagem', 'Consulta respondida pelo supervisor', 'Consulta validada e devolvida pelo supervisor']);

  assert.match(await c.recusa(409, BEATRIZ, 'consultas.responder', id, 'Mais uma dúvida depois de fechada.'), /está fechada/);
  await c.recusa(409, COORD_TEC, 'consultas.validar', id);
});

test('consulta: recusas por perfil, dono e entrada não gravam nada', async (t) => {
  const c = await cena(t), caso = c.novoCaso(), prazo = c.novoPrazo(caso), alheio = c.novoCaso({ advogado: RENATA });
  const prazoAlheio = c.novoPrazo(alheio, { advogado_id: String(RENATA), advogado_nome: 'Dra. Renata Moura' });
  const dados = { prazoId: prazo, assunto: 'Tese da capitalização de juros', texto: 'Recorro só desse ponto ou também da tarifa?' };
  const id = await c.ok(BEATRIZ, 'consultas.abrir', dados);

  for (const perfil of [COORD_ADM, FINANCEIRO, COMERCIAL]) {
    await c.recusa(403, perfil, 'consultas.abrir', dados);
    await c.recusa(403, perfil, 'consultas.listar');
    await c.recusa(403, perfil, 'consultas.responder', id, 'Resposta de quem não é supervisor.');
    await c.recusa(403, perfil, 'consultas.validar', id);
  }
  await c.recusa(403, BEATRIZ, 'consultas.validar', id);
  await c.recusa(404, BEATRIZ, 'consultas.abrir', { ...dados, prazoId: prazoAlheio });
  await c.recusa(404, BEATRIZ, 'consultas.abrir', { ...dados, prazoId: 999999 });
  await c.recusa(404, BEATRIZ, 'consultas.abrir', { ...dados, prazoId: undefined, casoId: alheio.id });       // caso em que ela não tem prazo
  await c.recusa(400, BEATRIZ, 'consultas.abrir', { ...dados, casoId: alheio.id });                           // o prazo é de outro caso
  await c.recusa(404, RENATA, 'consultas.responder', id, 'Palpite em consulta de colega.');
  for (const ruim of [{ assunto: 'abc' }, { assunto: 'x'.repeat(161) }, { texto: 'curto' }, { texto: 'x'.repeat(4001) }, { prazoId: 'abc' }, { casoId: 'x' }, { assunto: ['lista'] }]) {
    await c.recusa(400, BEATRIZ, 'consultas.abrir', { ...dados, ...ruim });
  }
  await c.recusa(400, COORD_TEC, 'consultas.responder', id, '');
  await c.recusa(400, COORD_TEC, 'consultas.responder', id, 'x'.repeat(4001));
  await c.recusa(400, COORD_TEC, 'consultas.listar', { status: 'aberta' });
  for (const ruim of ['abc', 0, 999999]) { await c.recusa(404, COORD_TEC, 'consultas.responder', ruim, 'Resposta a consulta que não existe.'); await c.recusa(404, COORD_TEC, 'consultas.validar', ruim); }
  // supervisor abre consulta sem prazo e com caso; advogada com prazo no caso também
  assert.ok(await c.ok(COORD_TEC, 'consultas.abrir', { casoId: alheio.id, assunto: 'Estratégia do caso', texto: 'Vale pedir a inversão do ônus da prova?' }));
  assert.equal(c.linhas('consultas', 'id = ?', await c.ok(BEATRIZ, 'consultas.abrir', { casoId: caso.id, assunto: 'Sobre o caso todo', texto: 'Posso pedir perícia contábil já na inicial?' }))[0].caso_id, caso.id);
  assert.deepEqual(await c.ok(DIRETOR, 'consultas.listar', { status: [] }), []);
});

test('consulta: listar filtra por prazo, caso e autor no banco; com "próprios", o autor é sempre quem pede', async (t) => {
  const c = await cena(t), caso = c.novoCaso(), outroCaso = c.novoCaso();
  const prazo = c.novoPrazo(caso), outroPrazo = c.novoPrazo(caso, { tipo: 'Réplica' }), prazoNoOutro = c.novoPrazo(outroCaso);
  const daRenata = c.novoCaso({ advogado: RENATA }), prazoDaRenata = c.novoPrazo(daRenata, { advogado_id: String(RENATA), advogado_nome: 'Dra. Renata Moura' });
  const texto = 'Qual a melhor estratégia para este ponto?';
  const q1 = await c.ok(BEATRIZ, 'consultas.abrir', { prazoId: prazo, assunto: 'Consulta do prazo um', texto });
  const q2 = await c.ok(BEATRIZ, 'consultas.abrir', { prazoId: outroPrazo, assunto: 'Consulta do prazo dois', texto });
  const q3 = await c.ok(BEATRIZ, 'consultas.abrir', { prazoId: prazoNoOutro, assunto: 'Consulta do outro caso', texto });
  const q4 = await c.ok(RENATA, 'consultas.abrir', { prazoId: prazoDaRenata, assunto: 'Consulta da Renata', texto });
  const q5 = await c.ok(COORD_TEC, 'consultas.abrir', { casoId: caso.id, assunto: 'Consulta do supervisor no caso', texto });
  const ids = async (usuario, f) => (await c.ok(usuario, 'consultas.listar', f)).map((x) => x.id);

  assert.deepEqual(await ids(DIRETOR, {}), [q5, q4, q3, q2, q1]);
  assert.deepEqual(await ids(DIRETOR, { prazoId: prazo }), [q1]);
  assert.deepEqual(await ids(DIRETOR, { prazoId: String(outroPrazo) }), [q2]);
  assert.deepEqual(await ids(DIRETOR, { casoId: caso.id }), [q5, q2, q1]);
  assert.deepEqual(await ids(DIRETOR, { autorId: BEATRIZ }), [q3, q2, q1]);
  assert.deepEqual(await ids(COORD_TEC, { autorId: String(RENATA) }), [q4]);
  assert.deepEqual(await ids(DIRETOR, { casoId: caso.id, autorId: BEATRIZ }), [q2, q1]);
  assert.deepEqual(await ids(DIRETOR, { prazoId: 999999 }), []);
  assert.deepEqual(await ids(DIRETOR, { prazoId: 0, casoId: '', autorId: null }), [q5, q4, q3, q2, q1], '0, vazio e null valem "sem filtro"');
  assert.deepEqual(await ids(DIRETOR, { casoId: caso.id, status: 'respondida' }), []);
  await c.ok(COORD_TEC, 'consultas.responder', q2, 'Siga com a tese principal.');
  assert.deepEqual(await ids(DIRETOR, { casoId: caso.id, status: 'respondida' }), [q2]);
  assert.deepEqual(await ids(DIRETOR, { casoId: caso.id, status: [] }), []);
  const [so] = await c.ok(DIRETOR, 'consultas.listar', { prazoId: outroPrazo });
  assert.deepEqual(so.mensagens.map((m) => m.texto), [texto, 'Siga com a tese principal.'], 'as mensagens são só as da consulta filtrada');

  // "próprios": vale sempre o autor que pede, qualquer que seja o filtro
  assert.deepEqual(await ids(BEATRIZ, { autorId: RENATA }), [], 'autorId de outra pessoa: nada');
  assert.deepEqual(await ids(BEATRIZ, { casoId: caso.id }), [q2, q1], 'a consulta do supervisor no caso dela não entra');
  assert.deepEqual(await ids(BEATRIZ, { prazoId: prazoDaRenata }), []);
  assert.deepEqual(await ids(BEATRIZ, { autorId: BEATRIZ, prazoId: prazo }), [q1]);
  assert.deepEqual(await ids(RENATA, { casoId: caso.id }), []);
  assert.deepEqual(await ids(RENATA, {}), [q4]);

  // id malformado é entrada errada (400); filtro que não é objeto também; nome de filtro desconhecido é engano de quem programa
  for (const ruim of [{ prazoId: 'abc' }, { casoId: -1 }, { autorId: 'x' }, { prazoId: [prazo] }, { autorId: 905.5 }, { status: 'aberta' }, 'prazo', [prazo], 7]) {
    await c.recusa(400, DIRETOR, 'consultas.listar', ruim);
  }
  t.mock.method(console, 'error', () => {});
  for (const ruim of [{ prazo: prazo }, { advogadoId: BEATRIZ }, { status: 'aguardando', autor: BEATRIZ }]) await c.recusa(500, BEATRIZ, 'consultas.listar', ruim);
  for (const perfil of [COORD_ADM, FINANCEIRO, COMERCIAL]) await c.recusa(403, perfil, 'consultas.listar', { prazoId: prazo });
});

// ================= Revisão da peça =================
test('revisão: o advogado envia a peça, o supervisor pede ajuste, ele reenvia e o supervisor valida', async (t) => {
  const c = await cena(t), caso = c.novoCaso(), prazo = c.novoPrazo(caso);
  assert.equal(await c.ok(BEATRIZ, 'revisao.enviar', prazo, { arquivo: { nome: 'Petição inicial.pdf', base64: PDF }, nota: 'Atenção ao pedido de tutela.' }), 'enviada');
  let p = c.linhas('prazos', 'id = ?', prazo)[0];
  assert.deepEqual([p.status, p.revisao, p.revisao_nome, p.revisao_nota, p.revisao_em, p.revisao_por], ['com_supervisor', 'enviada', 'Petição inicial.pdf', 'Atenção ao pedido de tutela.', AGORA, 'Dra. Beatriz Lopes']);
  const guardado = c.f.arquivos.get(p.revisao_arquivo);
  assert.equal(guardado.NAME, 'Petição inicial.pdf');
  const pastaDasPecas = c.f.pastas.get(Number(guardado.PARENT_ID));
  assert.deepEqual([pastaDasPecas.NAME, Number(pastaDasPecas.PARENT_ID)], ['Peças do escritório', caso.pasta]);
  const [evento] = c.linhas('eventos');
  assert.deepEqual([evento.caso_id, evento.prazo_id, evento.tipo, evento.titulo], [caso.id, prazo, 'coordenador', 'Peça enviada para revisão do supervisor']);
  assert.equal(c.auditoria('revisao.enviar')[0].alvo, `prazo:${prazo}`);

  assert.equal((await c.ok(COORD_TEC, 'revisao.arquivo', prazo)).base64, PDF);
  assert.equal((await c.ok(BEATRIZ, 'revisao.arquivo', prazo)).nome, 'Petição inicial.pdf');
  await c.recusa(409, BEATRIZ, 'revisao.enviar', prazo, { arquivo: { nome: 'outra.pdf', base64: PDF } });      // já está com o supervisor
  await c.recusa(400, COORD_TEC, 'revisao.pedirAjuste', prazo, { nota: 'curta' });
  await c.recusa(400, COORD_TEC, 'revisao.pedirAjuste', prazo);
  assert.equal(await c.ok(COORD_TEC, 'revisao.pedirAjuste', prazo, { nota: 'Incluir o pedido subsidiário de repetição simples.' }), 'ajuste');
  p = c.linhas('prazos', 'id = ?', prazo)[0];
  assert.deepEqual([p.status, p.revisao, p.revisao_nota, p.revisao_por], ['aberto', 'ajuste', 'Incluir o pedido subsidiário de repetição simples.', 'Carlos Mendes']);
  await c.recusa(409, COORD_TEC, 'revisao.validar', prazo);                                                     // não está mais com o supervisor

  await c.ok(BEATRIZ, 'revisao.enviar', prazo, { arquivo: { nome: 'Petição inicial v2.docx', base64: DOCX } });
  assert.equal(await c.ok(DIRETOR, 'revisao.validar', prazo, { nota: 'Pode protocolar.' }), 'validada');
  p = c.linhas('prazos', 'id = ?', prazo)[0];
  assert.deepEqual([p.status, p.revisao, p.revisao_nome, p.revisao_nota, p.revisao_por], ['aberto', 'validada', 'Petição inicial v2.docx', 'Pode protocolar.', 'Diretoria']);
  assert.deepEqual(c.linhas('eventos').map((e) => e.titulo), ['Peça enviada para revisão do supervisor', 'Supervisor pediu ajuste na peça', 'Peça enviada para revisão do supervisor', 'Peça validada pelo supervisor']);
  assert.deepEqual(c.auditoria('revisao.validar').map((l) => l.alvo), [`prazo:${prazo}`]);
  // nada da revisão vira mensagem para a parceira
  assert.deepEqual((await c.portal.caso(c.RM, caso.id)).observacoes, []);
});

test('revisão: recusas por perfil, dono, estado, arquivo e falha do Bitrix24 não gravam nada', async (t) => {
  const c = await cena(t), caso = c.novoCaso(), prazo = c.novoPrazo(caso), cumprido = c.novoPrazo(caso, { status: 'cumprido' });
  const envio = { arquivo: { nome: 'peca.pdf', base64: PDF } };
  for (const perfil of [COORD_ADM, COMERCIAL, FINANCEIRO]) {
    await c.recusa(403, perfil, 'revisao.enviar', prazo, envio);
    await c.recusa(403, perfil, 'revisao.validar', prazo, {});
    await c.recusa(403, perfil, 'revisao.pedirAjuste', prazo, { nota: 'Nota de quem não é supervisor.' });
    await c.recusa(403, perfil, 'revisao.arquivo', prazo);
  }
  await c.recusa(404, RENATA, 'revisao.enviar', prazo, envio);                                   // prazo de outra advogada
  assert.match(await c.recusa(403, COORD_TEC, 'revisao.enviar', prazo, envio), /Só o advogado do prazo/);
  await c.recusa(403, BEATRIZ, 'revisao.validar', prazo, {});
  await c.recusa(403, BEATRIZ, 'revisao.pedirAjuste', prazo, { nota: 'A própria advogada pedindo ajuste.' });
  await c.recusa(409, BEATRIZ, 'revisao.enviar', cumprido, envio);
  await c.recusa(409, COORD_TEC, 'revisao.validar', prazo, {});                                  // nada foi enviado
  await c.recusa(404, BEATRIZ, 'revisao.arquivo', prazo);                                        // prazo sem peça em revisão
  for (const ruim of ['abc', 0, 999999]) await c.recusa(404, BEATRIZ, 'revisao.enviar', ruim, envio);
  const ruins = [{}, { arquivo: null }, { arquivo: { nome: 'peca.txt', base64: PDF } }, { arquivo: { nome: 'peca.pdf', base64: DOCX } }, { arquivo: { nome: 'peca.docx', base64: PDF } },
    { arquivo: { nome: 'peca.pdf', base64: 'não é base64!' } }, { arquivo: { nome: 'peca.pdf' } }, { ...envio, nota: 'x'.repeat(2001) }];
  for (const ruim of ruins) await c.recusa(400, BEATRIZ, 'revisao.enviar', prazo, ruim);

  // o envio falha no Bitrix24: a subpasta da categoria pode ter sido criada, mas o prazo não muda e nada entra no histórico
  c.f.falhar('disk.folder.uploadfile');
  assert.equal((await c.chamar(BEATRIZ, 'revisao.enviar', prazo, envio)).status, 502);
  assert.deepEqual([c.linhas('prazos', 'id = ?', prazo)[0].status, c.f.arquivos.size, c.linhas('eventos').length, c.linhas('auditoria').length], ['aberto', 0, 0, 0]);
  await c.ok(BEATRIZ, 'revisao.enviar', prazo, envio);
  await c.recusa(404, RENATA, 'revisao.arquivo', prazo);
});

// ================= Follow-ups =================
test('follow-up: o comercial agenda com dia ou com dia e hora; a lista calcula a situação com o relógio', async (t) => {
  const c = await cena(t), lead = c.novoCaso({ funil: 'Trabalhista', etapa: 'Contrato enviado', empresa: null, advogado: null, comercial: COMERCIAL, cliente: 'Diego Ferreira Lima' });
  const doDia = await c.ok(COMERCIAL, 'followups.criar', { casoId: lead.id, quando: HOJE, oque: 'Cobrar CTPS e holerites', detalhe: '3º aviso', canal: 'Ligação + WhatsApp', cliente: 'Diego Ferreira Lima' });
  const comHora = await c.ok(COMERCIAL, 'followups.criar', { casoId: lead.id, quando: '2026-12-10T14:00', oque: 'Reunião com a advogada', responsavelId: COMERCIAL, canal: 'Videochamada' });
  const amanha = await c.ok(DIRETOR, 'followups.criar', { quando: '2026-12-11T09:30:00-03:00', oque: 'Retomar lead sem resposta', responsavelId: String(COMERCIAL) });
  const linha = (id) => c.linhas('followups', 'id = ?', id)[0];
  assert.deepEqual({ ...linha(doDia) }, { id: doDia, caso_id: lead.id, cliente: 'Diego Ferreira Lima', quando: HOJE, oque: 'Cobrar CTPS e holerites', detalhe: '3º aviso', responsavel_id: String(COMERCIAL), responsavel_nome: 'Lúcia Andrade',
    canal: 'Ligação + WhatsApp', auto: 0, status: 'aberto', feito_em: null, feito_por: null, criado_em: AGORA, tarefa_id: null, tarefa_sinal: null });
  assert.equal(linha(comHora).quando, '2026-12-10T17:00:00.000Z', 'hora sem fuso é a de Brasília; guarda o instante em UTC');
  assert.equal(linha(comHora).cliente, 'Diego Ferreira Lima', 'sem o nome na chamada, vem das cópias do banco');
  assert.equal(linha(amanha).quando, '2026-12-11T12:30:00.000Z');
  assert.deepEqual([linha(amanha).caso_id, linha(amanha).cliente, linha(amanha).responsavel_nome], [null, '', 'Lúcia Andrade']);
  assert.deepEqual(c.linhas('eventos').map((e) => [e.caso_id, e.tipo, e.titulo]), [[lead.id, 'cliente', 'Follow-up agendado'], [lead.id, 'cliente', 'Follow-up agendado']]);
  assert.equal(c.auditoria('followups.criar').length, 3);

  // de ontem (gravado direto, como a carga de exemplo faz) e um já feito
  const ontem = c.db.ins('followups', { caso_id: lead.id, cliente: 'Diego Ferreira Lima', quando: '2026-12-09', oque: 'Cobrar assinatura', responsavel_id: String(COMERCIAL), responsavel_nome: 'Lúcia Andrade', status: 'aberto', criado_em: AGORA });
  const feito = c.db.ins('followups', { quando: '2026-12-08T13:00:00.000Z', oque: 'Primeiro contato', responsavel_id: String(COMERCIAL), responsavel_nome: 'Lúcia Andrade', status: 'feito', feito_em: AGORA, feito_por: 'Lúcia Andrade', criado_em: AGORA });
  const situacoes = async () => (await c.ok(COMERCIAL, 'followups.listar')).map((l) => [l.id, l.dia, l.situacao]);
  assert.deepEqual(await situacoes(), [[feito, '2026-12-08', 'feito'], [ontem, '2026-12-09', 'atrasado'], [doDia, HOJE, 'hoje'], [comHora, HOJE, 'hoje'], [amanha, '2026-12-11', 'futuro']]);
  c.relogio.agora = new Date('2026-12-10T17:30:00.000Z');                       // 14h30 em Brasília: a reunião das 14h passou
  assert.deepEqual((await situacoes()).slice(2), [[doDia, HOJE, 'hoje'], [comHora, HOJE, 'atrasado'], [amanha, '2026-12-11', 'futuro']]);
  c.relogio.agora = new Date('2026-12-11T03:30:00.000Z');                       // 0h30 do dia 11 em Brasília
  assert.deepEqual((await situacoes()).slice(2), [[doDia, HOJE, 'atrasado'], [comHora, HOJE, 'atrasado'], [amanha, '2026-12-11', 'hoje']]);
  c.relogio.agora = new Date(AGORA);

  const ids = async (usuario, filtro) => (await c.ok(usuario, 'followups.listar', filtro)).map((l) => l.id);
  assert.deepEqual(await ids(COORD_ADM, { status: 'aberto' }), [ontem, doDia, comHora, amanha]);
  assert.deepEqual(await ids(DIRETOR, { status: ['feito', 'cancelado'] }), [feito]);
  assert.deepEqual(await ids(DIRETOR, { de: HOJE, ate: HOJE }), [doDia, comHora]);
  assert.deepEqual(await ids(DIRETOR, { de: '2026-12-11' }), [amanha]);
  assert.deepEqual(await ids(DIRETOR, { ate: '2026-12-08' }), [feito]);
  assert.deepEqual(await ids(DIRETOR, { casoId: lead.id, status: 'aberto' }), [ontem, doDia, comHora]);
  assert.deepEqual(await ids(DIRETOR, { responsavelId: BEATRIZ }), []);
  assert.deepEqual(await ids(DIRETOR, { status: [] }), []);
});

test('follow-up: concluir, adiar e cancelar só valem em aberto e deixam o motivo na linha, no histórico e na auditoria', async (t) => {
  const c = await cena(t), lead = c.novoCaso({ funil: 'Trabalhista', etapa: 'Contrato enviado', empresa: null, advogado: null });
  const novo = (oque) => c.ok(COMERCIAL, 'followups.criar', { casoId: lead.id, quando: HOJE, oque, detalhe: 'Combinado por telefone.', cliente: lead.cliente });
  const a = await novo('Cobrar assinatura do contrato'), b = await novo('Cobrar documentos'), d = await novo('Retomar lead');
  const linha = (id) => c.linhas('followups', 'id = ?', id)[0];

  assert.equal(await c.ok(COMERCIAL, 'followups.concluir', a, { nota: 'Cliente assinou pelo link.' }), 'feito');
  assert.deepEqual([linha(a).status, linha(a).feito_em, linha(a).feito_por, linha(a).detalhe], ['feito', AGORA, 'Lúcia Andrade', 'Combinado por telefone.\nConclusão: Cliente assinou pelo link.']);
  await c.recusa(409, COMERCIAL, 'followups.concluir', a, {});
  await c.recusa(409, COMERCIAL, 'followups.adiar', a, { quando: '2026-12-12', motivo: 'Cliente pediu.' });
  await c.recusa(409, COMERCIAL, 'followups.cancelar', a, { motivo: 'Não precisa mais.' });

  for (const ruim of [{ quando: '2026-12-09', motivo: 'Cliente pediu.' }, { quando: '2026-12-12' }, { quando: '2026-12-12', motivo: 'abc' }, { quando: 'sexta', motivo: 'Cliente pediu.' }, { quando: '2026-12-12T25:00', motivo: 'Cliente pediu.' }, { quando: HOJE, motivo: 'Mesma data de antes.' }]) {
    await c.recusa(400, COMERCIAL, 'followups.adiar', b, ruim);
  }
  assert.equal(await c.ok(COMERCIAL, 'followups.adiar', b, { quando: '2026-12-12T10:00', motivo: 'Cliente pediu para ligar no sábado.' }), '2026-12-12T13:00:00.000Z');
  assert.deepEqual([linha(b).status, linha(b).quando, linha(b).detalhe], ['aberto', '2026-12-12T13:00:00.000Z', 'Combinado por telefone.\nAdiado de 10/12/2026 para 12/12/2026: Cliente pediu para ligar no sábado.']);

  await c.recusa(400, COMERCIAL, 'followups.cancelar', d, { motivo: 'abc' });
  await c.recusa(400, COMERCIAL, 'followups.cancelar', d);
  assert.equal(await c.ok(DIRETOR, 'followups.cancelar', d, { motivo: 'Lead desqualificado.' }), 'cancelado');
  assert.deepEqual([linha(d).status, linha(d).feito_por, linha(d).detalhe], ['cancelado', 'Diretoria', 'Combinado por telefone.\nCancelado: Lead desqualificado.']);
  assert.equal((await c.ok(COMERCIAL, 'followups.listar', { status: 'cancelado' }))[0].situacao, 'cancelado');

  assert.deepEqual(c.linhas('eventos').slice(3).map((e) => [e.tipo, e.titulo]), [['cliente', 'Follow-up concluído'], ['cliente', 'Follow-up adiado'], ['cliente', 'Follow-up cancelado']]);
  assert.deepEqual(c.auditoria('followups.adiar').map((l) => [l.alvo, l.detalhe.de, l.detalhe.para]), [[`followup:${b}`, HOJE, '2026-12-12T13:00:00.000Z']]);
  for (const ruim of ['abc', 0, 999999]) await c.recusa(404, COMERCIAL, 'followups.concluir', ruim, {});
});

test('follow-up: quem só lê não agenda; advogado cuida só da própria agenda; entrada inválida é recusada', async (t) => {
  const c = await cena(t);
  const dados = { quando: '2026-12-12', oque: 'Ligar para o cliente' };
  const daLucia = await c.ok(COMERCIAL, 'followups.criar', dados);
  await c.recusa(403, COORD_ADM, 'followups.criar', dados);
  await c.recusa(403, COORD_ADM, 'followups.concluir', daLucia, {});
  await c.recusa(403, FINANCEIRO, 'followups.criar', dados);
  await c.recusa(403, FINANCEIRO, 'followups.listar');
  // perfil antes da entrada: quem não edita ouve 403 mesmo mandando dado errado
  for (const usuario of [COORD_ADM, FINANCEIRO]) {
    await c.recusa(403, usuario, 'followups.concluir', daLucia, { nota: 'x'.repeat(1001) });
    await c.recusa(403, usuario, 'followups.adiar', daLucia, { quando: 'amanhã', motivo: '' });
    await c.recusa(403, usuario, 'followups.cancelar', daLucia, { motivo: '' });
  }

  const daBeatriz = await c.ok(BEATRIZ, 'followups.criar', dados);
  assert.equal(c.linhas('followups', 'id = ?', daBeatriz)[0].responsavel_id, String(BEATRIZ));
  assert.match(await c.recusa(403, BEATRIZ, 'followups.criar', { ...dados, responsavelId: COMERCIAL }), /só agenda follow-up para você/);
  assert.deepEqual((await c.ok(BEATRIZ, 'followups.listar')).map((l) => l.id), [daBeatriz]);
  assert.deepEqual(await c.ok(BEATRIZ, 'followups.listar', { responsavelId: COMERCIAL }), []);
  await c.recusa(404, BEATRIZ, 'followups.concluir', daLucia, {});
  await c.recusa(404, BEATRIZ, 'followups.adiar', daLucia, { quando: '2026-12-13', motivo: 'Mexendo na agenda alheia.' });
  await c.recusa(404, BEATRIZ, 'followups.cancelar', daLucia, { motivo: 'Mexendo na agenda alheia.' });
  assert.deepEqual((await c.ok(COORD_TEC, 'followups.listar')).map((l) => l.id), [daLucia, daBeatriz]);

  const ruins = [{ quando: undefined }, { quando: '2026-12-09' }, { quando: '2026-02-30' }, { quando: '12/12/2026' }, { quando: '2026-12-12T24:00' }, { quando: 20261212 }, { oque: 'ab' }, { oque: 'x'.repeat(201) },
    { detalhe: 'x'.repeat(2001) }, { canal: 'x'.repeat(61) }, { casoId: 'abc' }, { responsavelId: 'abc' }, { responsavelId: 424242 }, { responsavelId: 999 }];
  for (const ruim of ruins) await c.recusa(400, COMERCIAL, 'followups.criar', { ...dados, ...ruim });
  for (const ruim of [{ status: 'pendente' }, { de: 'ontem' }, { de: '2026-12-12', ate: '2026-12-10' }, { casoId: 'x' }, { responsavelId: 'x' }]) await c.recusa(400, COMERCIAL, 'followups.listar', ruim);
  // colaborador bloqueado não recebe follow-up
  c.db.run('UPDATE colaboradores SET ativo = 0 WHERE bitrix_id = ?', String(RENATA));
  await c.recusa(400, COMERCIAL, 'followups.criar', { ...dados, responsavelId: RENATA });
});

// ================= Faturas =================
test('fatura: o financeiro lança o pacote mensal; o Portal mostra valor e vencimento só para a parceira certa', async (t) => {
  const c = await cena(t);
  const id = await c.ok(FINANCEIRO, 'faturas.criar', { empresaId: c.RM, tipo: 'Pacote mensal', titulo: 'Pacote mensal · dezembro', valor: 4500.5, vence: '2026-12-21', competencia: '2026-12' });
  const d = c.bruto(id);
  assert.equal(d.CATEGORY_ID, String(IDS.funis.Faturas));
  c.naEtapa(id, F.faturas, 'A vencer');
  assert.deepEqual([d.TITLE, d.COMPANY_ID, d.OPPORTUNITY, d.CURRENCY_ID], ['Pacote mensal · dezembro', String(c.RM), '4500.50', 'BRL']);
  assert.equal(d[dx('FATTIPO')], c.f.lista('FATTIPO', 'Pacote mensal'));
  assert.deepEqual([d[dx('COMPET')], d[dx('VENCE')], d[dx('PARCELA')], d[dx('HONOR')], d[dx('CASO')]], ['2026-12', dataUf('2026-12-21'), '', '', '']);
  assert.deepEqual(c.auditoria('faturas.criar').map((l) => [l.alvo, l.detalhe.valor, l.detalhe.etapa, l.quem_id]), [[`fatura:${id}`, 4500.5, 'A vencer', String(FINANCEIRO)]]);
  assert.equal(c.linhas('eventos').length, 0, 'fatura sem caso não tem histórico de caso');

  const [noPortal] = await c.portal.faturas(c.RM);
  assert.deepEqual([noPortal.id, noPortal.titulo, noPortal.valor, noPortal.tipo, noPortal.competencia, noPortal.etapa], [id, 'Pacote mensal · dezembro', 4500.5, 'Pacote mensal', '2026-12', 'A vencer']);
  assert.equal(noPortal.vencimento.slice(0, 10), '2026-12-21');
  assert.deepEqual(await c.portal.faturas(c.CJ), []);

  // a etapa de nascimento segue a data: dentro do aviso (3 dias, contando hoje) → "Vence em breve"; passada → "Vencida"
  const naEtapa = async (vence, etapa) => c.naEtapa(await c.ok(DIRETOR, 'faturas.criar', { empresaId: c.RM, tipo: 'Pacote mensal', titulo: `Pacote com vencimento em ${vence}`, valor: '1200', vence, competencia: '2026-11' }), F.faturas, etapa);
  await naEtapa('2026-12-14', 'A vencer');
  await naEtapa('2026-12-13', 'Vence em breve');
  await naEtapa(HOJE, 'Vence em breve');
  await naEtapa('2026-12-09', 'Vencida');
});

test('fatura: orçamento de um caso vai para a parceira do caso; receita avulsa e fatura de cliente sem parceira ficam fora do Portal', async (t) => {
  const c = await cena(t), caso = c.novoCaso(), direto = c.novoCaso({ empresa: null });
  const orc = await c.ok(FINANCEIRO, 'faturas.criar', { casoId: caso.id, tipo: 'Orçamento', titulo: 'Orçamento · revisão de imóvel', valor: 2400, vence: '2026-12-30' });
  assert.deepEqual([c.bruto(orc).COMPANY_ID, c.campo(orc, 'CASO'), c.campo(orc, 'FATTIPO'), c.campo(orc, 'COMPET')], [String(c.RM), String(caso.id), c.f.lista('FATTIPO', 'Orçamento'), '']);
  assert.deepEqual(c.linhas('eventos', 'caso_id = ?', caso.id).map((e) => [e.tipo, e.titulo]), [['parceira', 'Fatura lançada']]);
  assert.match(c.linhas('eventos')[0].texto, /R\$\s2\.400,00, vence em 30\/12\/2026/);
  assert.deepEqual((await c.portal.faturas(c.RM)).map((x) => [x.id, x.tipo, x.valor]), [[orc, 'Orçamento', 2400]]);

  const doCliente = await c.ok(FINANCEIRO, 'faturas.criar', { casoId: direto.id, tipo: 'Orçamento', titulo: 'Honorários iniciais', valor: 900, vence: '2026-12-30' });
  assert.deepEqual([c.bruto(doCliente).COMPANY_ID, c.campo(doCliente, 'CASO')], [null, String(direto.id)]);
  assert.equal(c.linhas('eventos', 'caso_id = ?', direto.id)[0].tipo, 'cliente');
  const avulsa = await c.ok(DIRETOR, 'faturas.criar', { titulo: 'Curso ministrado', valor: 1500, vence: '2026-12-30' });
  assert.deepEqual([c.bruto(avulsa).COMPANY_ID, c.campo(avulsa, 'FATTIPO'), c.campo(avulsa, 'CASO')], [null, '', '']);
  assert.equal((await c.portal.faturas(c.RM)).length, 1);

  await c.recusa(400, FINANCEIRO, 'faturas.criar', { casoId: caso.id, empresaId: c.CJ, tipo: 'Orçamento', titulo: 'Orçamento trocado', valor: 100, vence: '2026-12-30' });   // o caso é de outra parceira
  // caso de cliente direto não vira fatura de parceira: ela leria no Portal o nome do cliente e o valor de um caso que não é dela
  assert.match(await c.recusa(400, FINANCEIRO, 'faturas.criar', { casoId: direto.id, empresaId: c.CJ, tipo: 'Orçamento', titulo: 'Honorários iniciais', valor: 900, vence: '2026-12-30' }), /não é de parceira/);
  assert.deepEqual(await c.portal.faturas(c.CJ), []);
});

test('fatura: parcela de acordo fica ligada ao caso, nunca à parceira — e não aparece no Portal', async (t) => {
  const c = await cena(t), caso = c.novoCaso({ ACPERC: 25 });
  const id = await c.ok(FINANCEIRO, 'faturas.criar', { casoId: caso.id, empresaId: c.RM, tipo: 'Parcela de acordo', titulo: 'Acordo Marcos · parcela 2/6', valor: 2000, vence: '2026-12-15', parcela: '2/6', honorarios: 600 });
  const d = c.bruto(id);
  assert.equal(d.COMPANY_ID, null, 'parcela de acordo não leva a parceira');
  assert.deepEqual([d.OPPORTUNITY, d[dx('FATTIPO')], d[dx('PARCELA')], d[dx('HONOR')], d[dx('CASO')]], ['2000.00', c.f.lista('FATTIPO', 'Parcela de acordo'), '2/6', '600|BRL', String(caso.id)]);
  assert.deepEqual(c.linhas('eventos').map((e) => [e.caso_id, e.tipo, e.titulo]), [[caso.id, 'cliente', 'Parcela de acordo 2/6 lançada']]);
  // sem honorários na chamada: o percentual do acordo do caso (25%); sem ele, o do escritório (30%)
  assert.equal(c.campo(await c.ok(FINANCEIRO, 'faturas.criar', { casoId: caso.id, tipo: 'Parcela de acordo', titulo: 'Parcela 3/6', valor: 2000, vence: '2026-12-15', parcela: '3/6' }), 'HONOR'), '500|BRL');
  const semPercentual = c.novoCaso({ funil: 'Trabalhista', empresa: null });
  assert.equal(c.campo(await c.ok(FINANCEIRO, 'faturas.criar', { casoId: semPercentual.id, tipo: 'Parcela de acordo', titulo: 'Parcela 1/2', valor: 1000, vence: '2026-12-15', parcela: '1/2' }), 'HONOR'), '300|BRL');
  assert.equal(c.campo(await c.ok(FINANCEIRO, 'faturas.criar', { casoId: caso.id, tipo: 'Parcela de acordo', titulo: 'Parcela 4/6', valor: 1000, vence: '2026-12-15', parcela: '4/6', honorarios: 0 }), 'HONOR'), '0|BRL');

  assert.deepEqual(await c.portal.faturas(c.RM), [], 'a parceira não vê parcela de acordo');
  // nem a parcela que, por engano, estivesse com a empresa no Bitrix24: o Portal filtra pelo tipo
  c.f.novo('Faturas', 'A vencer', { TITLE: 'Parcela com empresa', COMPANY_ID: c.RM, FATTIPO: 'Parcela de acordo', VENCE: '2026-12-20' });
  assert.deepEqual(await c.portal.faturas(c.RM), []);
});

test('fatura: criar é recusado por perfil e por entrada — e nada é gravado', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const pacote = { empresaId: c.RM, tipo: 'Pacote mensal', titulo: 'Pacote mensal · dezembro', valor: 4500, vence: '2026-12-21', competencia: '2026-12' };
  const parcela = { casoId: caso.id, tipo: 'Parcela de acordo', titulo: 'Acordo · parcela 1/3', valor: 900, vence: '2026-12-21', parcela: '1/3', honorarios: 270 };
  for (const perfil of [COORD_TEC, COORD_ADM, BEATRIZ, COMERCIAL]) assert.equal(await c.recusa(403, perfil, 'faturas.criar', pacote), 'Seu perfil não tem acesso a esta função.');
  const ruins = [
    { tipo: 'Mensalidade' }, { tipo: 7 }, { titulo: 'ab' }, { titulo: 'x'.repeat(201) }, { valor: 0 }, { valor: -10 }, { valor: 'abc' }, { valor: '1.234,567' }, { valor: '1,234.56' }, { valor: '12.3456' }, { valor: 'R$ -5' }, { valor: '0,00' }, { valor: null }, { valor: 1e10 }, { valor: '1.000.000.000,01' }, { valor: 0.001 },
    { vence: undefined }, { vence: '2026-02-30' }, { vence: '21/12/2026' }, { competencia: undefined }, { competencia: '2026-13' }, { competencia: '12/2026' },
    { empresaId: undefined }, { empresaId: 'abc' }, { empresaId: 424242 }, { casoId: caso.id }, { honorarios: 100 }, { parcela: 'segunda' },
  ];
  for (const ruim of ruins) await c.recusa(400, FINANCEIRO, 'faturas.criar', { ...pacote, ...ruim });
  assert.equal(await c.recusa(400, FINANCEIRO, 'faturas.criar', { ...pacote, valor: '1.234,567' }), 'Valor: valor inválido.');
  // como se digita em reais vale (D.reais): ponto de milhar, vírgula decimal, "R$" na frente
  for (const [digitado, gravado] of [['3.000,00', '3000.00'], ['R$ 1.250,5', '1250.50'], ['4500.5', '4500.50'], ['  980 ', '980.00']]) {
    const id = await c.ok(FINANCEIRO, 'faturas.criar', { ...pacote, valor: digitado });
    assert.equal(c.bruto(id).OPPORTUNITY, gravado, digitado);
  }
  for (const ruim of [{ casoId: undefined }, { parcela: undefined }, { parcela: '7/6' }, { parcela: '0/6' }, { parcela: 2 }, { honorarios: 901 }, { honorarios: -1 }, { honorarios: 'muito' }]) await c.recusa(400, FINANCEIRO, 'faturas.criar', { ...parcela, ...ruim });
  await c.recusa(404, FINANCEIRO, 'faturas.criar', { ...parcela, casoId: 999999 });
  await c.recusa(400, FINANCEIRO, 'faturas.criar', { tipo: 'Orçamento', titulo: 'Orçamento solto', valor: 100, vence: '2026-12-21' });
  await c.recusa(400, FINANCEIRO, 'faturas.criar');
  // Infinity e NaN não existem em JSON: chegam como null e são recusados como valor ausente
  await c.recusa(400, FINANCEIRO, 'faturas.criar', { ...pacote, valor: Infinity });
  c.f.falhar('crm.deal.add');
  await c.recusa(502, FINANCEIRO, 'faturas.criar', pacote);
});

test('fatura: receber grava a data e o valor pago e encerra em "Paga"; o que passa do valor é multa e juros', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const nova = (extra = {}) => c.ok(FINANCEIRO, 'faturas.criar', { empresaId: c.RM, tipo: 'Pacote mensal', titulo: 'Pacote mensal · novembro', valor: 3000, vence: '2026-12-01', competencia: '2026-11', ...extra });
  const a = await nova();
  c.naEtapa(a, F.faturas, 'Vencida');
  for (const ruim of [{ pagoEm: '2026-12-11' }, { pagoEm: '2026-02-31' }, { valorPago: 0 }, { valorPago: -5 }, { valorPago: 'mil' }]) await c.recusa(400, FINANCEIRO, 'faturas.receber', a, ruim);
  for (const perfil of [COORD_ADM, COORD_TEC, BEATRIZ]) await c.recusa(403, perfil, 'faturas.receber', a, {});
  for (const ruim of ['abc', 0, 999999, caso.id]) await c.recusa(404, FINANCEIRO, 'faturas.receber', ruim, {});
  c.f.falhar('crm.deal.update');
  await c.recusa(502, FINANCEIRO, 'faturas.receber', a, {});

  assert.equal(await c.ok(FINANCEIRO, 'faturas.receber', a), 'Paga');
  c.naEtapa(a, F.faturas, 'Paga');
  assert.deepEqual([c.campo(a, 'PAGOEM'), c.campo(a, 'VLPAGO'), c.campo(a, 'MULTA'), c.campo(a, 'RECEBEM')], [dataUf(HOJE), '3000|BRL', '', '']);
  const [noPortal] = await c.portal.faturas(c.RM);
  assert.deepEqual([noPortal.etapa, noPortal.etapaTipo, noPortal.valorPago, noPortal.pagoEm.slice(0, 10)], ['Paga', 'G', 3000, HOJE]);
  assert.deepEqual(c.auditoria('faturas.receber').map((l) => [l.alvo, l.detalhe.pagoEm, l.detalhe.valorPago, l.detalhe.etapa]), [[`fatura:${a}`, HOJE, 3000, 'Paga']]);
  assert.match(await c.recusa(409, FINANCEIRO, 'faturas.receber', a, {}), /não está em aberto/);
  await c.recusa(409, FINANCEIRO, 'faturas.cancelar', a, { motivo: 'Cancelar fatura já paga.' });

  const b = await nova();
  await c.ok(DIRETOR, 'faturas.receber', b, { pagoEm: '2026-12-08', valorPago: '3096.50' });
  assert.deepEqual([c.campo(b, 'PAGOEM'), c.campo(b, 'VLPAGO'), c.campo(b, 'MULTA')], [dataUf('2026-12-08'), '3096.5|BRL', '96.5|BRL']);
  // fatura ligada a caso: o recebimento entra no histórico do caso
  const doCaso = await c.ok(FINANCEIRO, 'faturas.criar', { casoId: caso.id, tipo: 'Orçamento', titulo: 'Orçamento do caso', valor: 800, vence: '2026-12-30' });
  await c.ok(FINANCEIRO, 'faturas.receber', doCaso, { valorPago: 800 });
  assert.deepEqual(c.linhas('eventos', 'caso_id = ?', caso.id).map((e) => [e.tipo, e.titulo]), [['parceira', 'Fatura lançada'], ['parceira', 'Fatura recebida']]);
});

test('fatura: parcela de acordo recebida aguarda o repasse; repassar guarda o comprovante no Drive, anota em anexos e encerra em "Paga"', async (t) => {
  const c = await cena(t), caso = c.novoCaso({ funil: 'Trabalhista', empresa: null, comercial: COMERCIAL });
  const id = await c.ok(FINANCEIRO, 'faturas.criar', { casoId: caso.id, tipo: 'Parcela de acordo', titulo: 'Acordo Marcos · parcela 1/4', valor: 2000, vence: '2026-12-05', parcela: '1/4', honorarios: 600 });
  const comprovante = { nome: 'pix repasse.pdf', base64: PDF };
  await c.recusa(409, FINANCEIRO, 'faturas.repassar', id, { comprovante });                                  // ainda não foi recebida

  assert.equal(await c.ok(FINANCEIRO, 'faturas.receber', id, { pagoEm: '2026-12-08' }), 'Recebida · aguardando repasse');
  c.naEtapa(id, F.faturas, 'Recebida · aguardando repasse');
  assert.deepEqual([c.campo(id, 'PAGOEM'), c.campo(id, 'RECEBEM'), c.campo(id, 'VLPAGO'), c.campo(id, 'REPVALOR')], [dataUf('2026-12-08'), dataUf('2026-12-08'), '2000|BRL', '']);
  assert.equal(c.auditoria('faturas.receber')[0].detalhe.repasse, 1400);
  assert.match(c.linhas('eventos', "titulo = 'Parcela de acordo recebida'")[0].texto, /repasse ao cliente de R\$\s1\.400,00/);

  const ruins = [{}, { comprovante: null }, { comprovante: { nome: 'pix.png', base64: PDF } }, { comprovante: { nome: 'pix.pdf', base64: DOCX } }, { comprovante, valor: 2000.01 }, { comprovante, valor: 0 },
    { comprovante, repasseEm: '2026-12-07' }, { comprovante, repasseEm: '2026-12-11' }, { comprovante, repasseEm: 'hoje' }];
  for (const ruim of ruins) await c.recusa(400, FINANCEIRO, 'faturas.repassar', id, ruim);
  for (const perfil of [COORD_ADM, COMERCIAL, BEATRIZ]) await c.recusa(403, perfil, 'faturas.repassar', id, { comprovante });
  // o Bitrix24 falha depois de o comprovante subir: a fatura não muda e o arquivo não fica solto no Drive
  c.f.falhar('crm.deal.update');
  const falhou = await c.chamar(FINANCEIRO, 'faturas.repassar', id, { comprovante });
  assert.equal(falhou.status, 502);
  c.naEtapa(id, F.faturas, 'Recebida · aguardando repasse');
  assert.equal(c.f.arquivos.size, 0, 'o comprovante enviado foi para a lixeira');
  assert.deepEqual([c.linhas('anexos').length, c.auditoria('faturas.repassar').length], [0, 0]);

  assert.equal(await c.ok(FINANCEIRO, 'faturas.repassar', id, { repasseEm: '2026-12-09', comprovante }), 'Paga');
  c.naEtapa(id, F.faturas, 'Paga');
  assert.deepEqual([c.campo(id, 'REPEM'), c.campo(id, 'REPVALOR')], [dataUf('2026-12-09'), '1400|BRL']);
  const [anexo] = c.linhas('anexos');
  assert.deepEqual([anexo.tipo, anexo.negocio_id, anexo.nome, anexo.tamanho, anexo.criado_em, anexo.criado_por], ['comprovante_repasse', id, `Repasse - fatura ${id} - pix repasse.pdf`, PDF_BYTES.length, AGORA, 'Setor financeiro']);
  // DEXSATA / Financeiro / Comprovantes / AAAA-MM do repasse
  const caminho = [];
  for (let p = c.f.pastas.get(Number(c.f.arquivos.get(anexo.arquivo_id).PARENT_ID)); p; p = c.f.pastas.get(Number(p.PARENT_ID))) caminho.unshift(p.NAME);
  assert.deepEqual(caminho.slice(1), ['DEXSATA', 'Financeiro', 'Comprovantes', '2026-12']);
  assert.deepEqual(c.linhas('eventos', 'caso_id = ?', caso.id).map((e) => [e.tipo, e.titulo]).slice(-1), [['cliente', 'Repasse ao cliente feito']]);
  assert.deepEqual(c.auditoria('faturas.repassar').map((l) => [l.alvo, l.detalhe.valor, l.detalhe.repasseEm, l.detalhe.arquivo]), [[`fatura:${id}`, 1400, '2026-12-09', anexo.arquivo_id]]);
  await c.recusa(409, FINANCEIRO, 'faturas.repassar', id, { comprovante });

  // quem lê faturas baixa o comprovante; quem não lê, não
  for (const perfil of [FINANCEIRO, DIRETOR, COORD_ADM]) assert.deepEqual(await c.ok(perfil, 'anexos.baixar', 'comprovante_repasse', id), { nome: `Repasse - fatura ${id} - pix repasse.pdf`, base64: PDF });
  for (const perfil of [COORD_TEC, BEATRIZ, COMERCIAL]) await c.recusa(403, perfil, 'anexos.baixar', 'comprovante_repasse', id);

  // honorários que consomem a parcela inteira: não há repasse, a parcela vai direto para "Paga"
  const semRepasse = await c.ok(FINANCEIRO, 'faturas.criar', { casoId: caso.id, tipo: 'Parcela de acordo', titulo: 'Parcela só de honorários', valor: 500, vence: '2026-12-05', parcela: '2/4', honorarios: 500 });
  assert.equal(await c.ok(FINANCEIRO, 'faturas.receber', semRepasse), 'Paga');
});

test('anexos.baixar com { modulo: "acordos" }: o comprovante do repasse pela conferência dos acordos — parcela de acordo de caso que a pessoa vê', async (t) => {
  t.mock.method(console, 'error', () => {});
  const c = await cena(t);
  const meu = c.novoCaso({ funil: 'Trabalhista', etapa: 'Protocolada · processo ativo', empresa: null, comercial: COMERCIAL });
  const daRenata = c.novoCaso({ funil: 'Trabalhista', etapa: 'Protocolada · processo ativo', empresa: null, advogado: RENATA });
  const comprovante = { nome: 'pix repasse.pdf', base64: PDF };
  async function parcelaRepassada(caso, n) {
    const id = await c.ok(FINANCEIRO, 'faturas.criar', { casoId: caso.id, tipo: 'Parcela de acordo', titulo: `Acordo · parcela ${n}/4`, valor: 2000, vence: '2026-12-05', parcela: `${n}/4`, honorarios: 600 });
    await c.ok(FINANCEIRO, 'faturas.receber', id, { pagoEm: '2026-12-08' });
    await c.ok(FINANCEIRO, 'faturas.repassar', id, { repasseEm: '2026-12-09', comprovante });
    return id;
  }
  const minha = await parcelaRepassada(meu, 1), dela = await parcelaRepassada(daRenata, 2);
  const arquivo = (id) => ({ nome: `Repasse - fatura ${id} - pix repasse.pdf`, base64: PDF });
  const pelosAcordos = { modulo: 'acordos' };

  // sem a opção (ou com o módulo do próprio comprovante), nada muda: quem não lê faturas não baixa
  for (const perfil of [COORD_TEC, BEATRIZ, COMERCIAL]) {
    await c.recusa(403, perfil, 'anexos.baixar', 'comprovante_repasse', minha);
    await c.recusa(403, perfil, 'anexos.baixar', 'comprovante_repasse', minha, { modulo: 'faturas' });
  }
  assert.deepEqual(await c.ok(FINANCEIRO, 'anexos.baixar', 'comprovante_repasse', minha, { modulo: 'faturas' }), arquivo(minha));
  // pelos acordos: quem vê os acordos inteiros baixa qualquer parcela; advogada e comercial, só as dos casos deles
  for (const perfil of [DIRETOR, COORD_TEC, COORD_ADM, FINANCEIRO]) for (const id of [minha, dela]) assert.deepEqual(await c.ok(perfil, 'anexos.baixar', 'comprovante_repasse', id, pelosAcordos), arquivo(id));
  assert.deepEqual(await c.ok(BEATRIZ, 'anexos.baixar', 'comprovante_repasse', minha, pelosAcordos), arquivo(minha));
  assert.deepEqual(await c.ok(COMERCIAL, 'anexos.baixar', 'comprovante_repasse', minha, pelosAcordos), arquivo(minha));
  assert.deepEqual(await c.ok(RENATA, 'anexos.baixar', 'comprovante_repasse', dela, pelosAcordos), arquivo(dela));
  await c.recusa(404, BEATRIZ, 'anexos.baixar', 'comprovante_repasse', dela, pelosAcordos);
  await c.recusa(404, RENATA, 'anexos.baixar', 'comprovante_repasse', minha, pelosAcordos);
  await c.recusa(404, COMERCIAL, 'anexos.baixar', 'comprovante_repasse', dela, pelosAcordos);

  // o comprovante tem de ser de parcela de acordo com caso: fatura de outro tipo, parcela sem caso, caso que saiu do Bitrix24 → 404
  const { arquivo_id: arquivoId } = c.linhas('anexos', 'negocio_id = ?', minha)[0];
  const anexo = (negocio) => c.db.ins('anexos', { tipo: 'comprovante_repasse', negocio_id: negocio, arquivo_id: arquivoId, nome: 'comprovante.pdf', tamanho: PDF_BYTES.length, criado_em: AGORA, criado_por: 'teste' });
  const pacote = await c.ok(FINANCEIRO, 'faturas.criar', { empresaId: c.RM, tipo: 'Pacote mensal', titulo: 'Pacote mensal · dezembro', valor: 4500, vence: '2026-12-21', competencia: '2026-12' });
  const semCaso = c.f.novo('Faturas', 'Paga', { TITLE: 'Parcela sem caso', FATTIPO: 'Parcela de acordo', OPPORTUNITY: 100 });
  const sumido = c.novoCaso({ funil: 'Trabalhista', etapa: 'Protocolada · processo ativo', empresa: null });
  const doSumido = await parcelaRepassada(sumido, 3);
  for (const id of [pacote, semCaso]) anexo(id);
  c.f.negocios.delete(sumido.id);
  for (const id of [pacote, semCaso, doSumido]) assert.equal((await c.ok(FINANCEIRO, 'anexos.baixar', 'comprovante_repasse', id)).base64, PDF, 'pela regra de faturas, o arquivo existe');
  for (const id of [pacote, semCaso, doSumido, 999999, 'abc', 0]) assert.equal(await c.recusa(404, DIRETOR, 'anexos.baixar', 'comprovante_repasse', id, pelosAcordos), 'Registro não encontrado.');
  // Bitrix24 fora do ar na leitura da parcela: 502, nada baixado
  c.f.falhar('crm.deal.get');
  await c.recusa(502, DIRETOR, 'anexos.baixar', 'comprovante_repasse', minha, pelosAcordos);
  assert.deepEqual(await c.ok(DIRETOR, 'anexos.baixar', 'comprovante_repasse', minha, pelosAcordos), arquivo(minha));

  // módulo que não mostra este comprovante, ou opção com outra forma: engano de quem programa
  for (const [tipo, op] of [['comprovante_repasse', { modulo: 'dre' }], ['comprovante_repasse', { modulo: 'prazos' }], ['comprovante_despesa', pelosAcordos], ['comprovante_repasse', { modulo: 'acordos', caso: 1 }],
    ['comprovante_repasse', 'acordos'], ['comprovante_repasse', [pelosAcordos]], ['comprovante_repasse', { modulo: 'constructor' }]]) {
    await c.recusa(500, DIRETOR, 'anexos.baixar', tipo, minha, op);
  }
  await c.recusa(400, DIRETOR, 'anexos.baixar', 'comprovante_qualquer', minha, pelosAcordos);
});

test('fatura: cancelar exige motivo e só vale em aberto; o motivo fica no histórico do caso ou na linha do tempo da fatura', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const semCaso = await c.ok(FINANCEIRO, 'faturas.criar', { empresaId: c.RM, tipo: 'Pacote mensal', titulo: 'Pacote mensal · dezembro', valor: 4500, vence: '2026-12-21', competencia: '2026-12' });
  const comCaso = await c.ok(FINANCEIRO, 'faturas.criar', { casoId: caso.id, tipo: 'Orçamento', titulo: 'Orçamento do caso', valor: 800, vence: '2026-12-30' });
  await c.recusa(400, FINANCEIRO, 'faturas.cancelar', semCaso, { motivo: 'curto' });
  await c.recusa(400, FINANCEIRO, 'faturas.cancelar', semCaso);
  await c.recusa(403, COORD_ADM, 'faturas.cancelar', semCaso, { motivo: 'Lançada em duplicidade.' });
  c.f.falhar('crm.deal.update');
  await c.recusa(502, FINANCEIRO, 'faturas.cancelar', semCaso, { motivo: 'Lançada em duplicidade.' });

  assert.equal(await c.ok(FINANCEIRO, 'faturas.cancelar', semCaso, { motivo: 'Lançada em duplicidade.' }), 'Cancelada');
  c.naEtapa(semCaso, F.faturas, 'Cancelada');
  assert.deepEqual(c.comentariosDe(semCaso), ['Fatura cancelada por Setor financeiro. Motivo: Lançada em duplicidade.']);
  assert.equal(c.auditoria('faturas.cancelar')[0].detalhe.motivo, 'Lançada em duplicidade.');
  assert.equal((await c.portal.faturas(c.RM)).find((x) => x.id === semCaso).etapa, 'Cancelada');

  await c.ok(DIRETOR, 'faturas.cancelar', comCaso, { motivo: 'A parceira desistiu do orçamento.' });
  assert.deepEqual(c.comentariosDe(comCaso), [], 'com caso, o motivo vai para o histórico do caso');
  const evento = c.linhas('eventos', "titulo = 'Fatura cancelada'")[0];
  assert.deepEqual([evento.caso_id, evento.texto], [caso.id, 'Orçamento do caso — A parceira desistiu do orçamento.']);
  await c.recusa(409, FINANCEIRO, 'faturas.cancelar', comCaso, { motivo: 'Cancelar de novo a mesma fatura.' });
  // nenhuma das notas internas vira mensagem para a parceira
  assert.deepEqual((await c.portal.caso(c.RM, caso.id)).observacoes, []);
});

test('fatura: situacao é função pura da etapa e da data', () => {
  const s = (etapa, vence, aviso = 3) => O.faturas.situacao({ etapa, vence }, HOJE, aviso);
  assert.equal(s('A vencer', '2026-12-14'), 'a_vencer');
  assert.equal(s('A vencer', '2026-12-13'), 'vence_em_breve');
  assert.equal(s('A vencer', HOJE), 'vence_em_breve');
  assert.equal(s('A vencer', '2026-12-09'), 'vencida', 'a data manda, mesmo que a etapa ainda não tenha sido acertada');
  assert.equal(s('Vencida', '2026-12-20'), 'a_vencer');
  assert.equal(s('Vence em breve', '2026-12-13', 0), 'a_vencer');
  assert.equal(s('Vence em breve', HOJE, 0), 'vence_em_breve');
  assert.equal(s('A vencer', dataUf('2026-12-09')), 'vencida', 'aceita a data como o Bitrix24 devolve');
  assert.equal(s('Recebida · aguardando repasse', '2026-12-01'), 'aguardando_repasse');
  assert.equal(s('Paga', '2026-12-01'), 'paga');
  assert.equal(s('Cancelada', '2026-12-01'), 'cancelada');
  assert.equal(s('A vencer', ''), 'a_vencer');
  assert.equal(O.faturas.situacao({ etapa: 'A vencer', vence: '2026-12-11' }, HOJE), 'a_vencer', 'sem aviso definido, só o dia do vencimento é "em breve"');
  assert.equal(O.faturas.situacao(null, HOJE, 3), 'a_vencer');
});

test('fatura: encargos só existem com multa e juros definidos em Parâmetros; multa uma vez, juros por dia de atraso', async (t) => {
  const c = await cena(t);
  const vencida = { etapa: 'Vencida', vence: '2026-11-27', valor: 1000 };
  assert.equal(await c.ok(FINANCEIRO, 'faturas.encargos', vencida, HOJE), null);
  c.db.run("INSERT INTO config (k, v) VALUES ('multa_pct', '2')");
  assert.equal(await c.ok(FINANCEIRO, 'faturas.encargos', vencida, HOJE), null, 'só a multa definida ainda não basta');
  c.db.run("INSERT INTO config (k, v) VALUES ('juros_dia_pct', '0.033')");
  assert.deepEqual(await c.ok(FINANCEIRO, 'faturas.encargos', vencida, HOJE), { dias: 13, multa: 20, juros: 4.29, jurosDia: 0.33, total: 1024.29 });
  assert.deepEqual(await c.ok(FINANCEIRO, 'faturas.encargos', { ...vencida, vence: HOJE }, HOJE), { dias: 0, multa: 0, juros: 0, jurosDia: 0.33, total: 1000 });
  assert.deepEqual(await c.ok(FINANCEIRO, 'faturas.encargos', { ...vencida, etapa: 'Paga' }, HOJE), { dias: 0, multa: 0, juros: 0, jurosDia: 0.33, total: 1000 });
  // sem a data (ou com uma que não é data) vale o dia do relógio: fatura vencida não pode sair como "sem encargos"
  assert.deepEqual(await c.ok(FINANCEIRO, 'faturas.encargos', vencida), { dias: 13, multa: 20, juros: 4.29, jurosDia: 0.33, total: 1024.29 });
  assert.equal((await c.ok(FINANCEIRO, 'faturas.encargos', vencida, 'amanhã')).dias, 13);
  assert.equal((await c.ok(FINANCEIRO, 'faturas.encargos', vencida, '2026-12-01')).dias, 4);
  // a fatura como D.fatura devolve (vence e vencimento) e a que vem sem valor ou sem data: números, nunca NaN
  assert.equal((await c.ok(FINANCEIRO, 'faturas.encargos', { etapa: 'A vencer', vence: dataUf('2026-12-03'), vencimento: '2026-12-03', valor: 250.5 }, HOJE)).total, 256.09);
  for (const semDados of [{}, null, { etapa: 'Vencida', valor: 'mil', vence: 'ontem' }]) assert.deepEqual(await c.ok(FINANCEIRO, 'faturas.encargos', semDados, HOJE), { dias: 0, multa: 0, juros: 0, jurosDia: 0, total: 0 });
  // quem lê parâmetro inválido no banco não recebe conta errada: sem número, não há encargo
  c.db.run("UPDATE config SET v = 'dois' WHERE k = 'multa_pct'");
  assert.equal(await c.ok(FINANCEIRO, 'faturas.encargos', vencida, HOJE), null);
});

test('fatura: sincronizarEtapas põe cada fatura aberta na etapa que a data pede — uma listagem, só o que mudou, idempotente', async (t) => {
  const c = await cena(t);
  const nova = (etapa, vence, extra = {}) => c.f.novo('Faturas', etapa, { TITLE: `Fatura ${vence}`, COMPANY_ID: c.RM, OPPORTUNITY: 1000, FATTIPO: 'Pacote mensal', VENCE: vence, ...extra });
  const venceu = nova('A vencer', '2026-12-09'), chegando = nova('A vencer', '2026-12-12'), longe = nova('A vencer', '2026-12-30');
  const renegociada = nova('Vencida', '2026-12-25'), certa = nova('Vencida', '2026-12-01'), semData = nova('A vencer', undefined);
  const paga = nova('Paga', '2026-12-01'), cancelada = nova('Cancelada', '2026-12-01'), repasse = nova('Recebida · aguardando repasse', '2026-12-01', { FATTIPO: 'Parcela de acordo' });
  const despesaVencida = c.f.novo('Despesas', 'A pagar', { TITLE: 'Aluguel', OPPORTUNITY: 3000, VENCE: '2026-12-05' });

  for (const perfil of [COORD_ADM, BEATRIZ, COORD_TEC]) await c.recusa(403, perfil, 'faturas.sincronizarEtapas');
  c.f.chamadas.length = 0;
  assert.equal(await c.ok(FINANCEIRO, 'faturas.sincronizarEtapas'), 3);
  assert.equal(c.chamadas('crm.deal.list').length, 1, 'uma listagem só');
  assert.equal(c.chamadas('crm.deal.update').length, 3, 'só grava o que mudou');
  assert.equal(c.chamadas('crm.deal.get').length, 3, 'e relê, na vez dele, só o que vai mudar');
  c.naEtapa(venceu, F.faturas, 'Vencida');
  c.naEtapa(chegando, F.faturas, 'Vence em breve');
  c.naEtapa(longe, F.faturas, 'A vencer');
  c.naEtapa(renegociada, F.faturas, 'A vencer');
  c.naEtapa(certa, F.faturas, 'Vencida');
  c.naEtapa(semData, F.faturas, 'A vencer');
  c.naEtapa(paga, F.faturas, 'Paga');
  c.naEtapa(cancelada, F.faturas, 'Cancelada');
  c.naEtapa(repasse, F.faturas, 'Recebida · aguardando repasse');
  c.naEtapa(despesaVencida, F.despesas, 'A pagar', 'sincronizar faturas não toca em despesa');
  assert.deepEqual(c.auditoria('faturas.sincronizarEtapas').map((l) => l.detalhe), [{ mudaram: 3 }]);

  const antes = JSON.stringify([...c.f.negocios.values()]);
  assert.equal(await c.ok(DIRETOR, 'faturas.sincronizarEtapas'), 0);
  assert.equal(JSON.stringify([...c.f.negocios.values()]), antes, 'rodar de novo não muda nada');
  assert.equal(c.auditoria('faturas.sincronizarEtapas').length, 1);

  // é o que a automação chama: no dia seguinte, com o usuário do sistema
  c.relogio.agora = new Date('2026-12-13T12:00:00.000Z');
  await c.a.rotina('ops.sincronizar');
  assert.deepEqual(c.rotina, { faturas: 1, despesas: 1 });
  c.naEtapa(chegando, F.faturas, 'Vencida');
  c.naEtapa(despesaVencida, F.despesas, 'Atrasada');
  assert.equal(c.auditoria('faturas.sincronizarEtapas')[1].quem_nome, 'Automação');

  // falha no meio: o que já mudou fica contado na auditoria e a próxima rodada termina o serviço
  c.relogio.agora = new Date('2027-01-10T12:00:00.000Z');
  c.f.falhar('crm.deal.update');
  assert.equal((await c.chamar(FINANCEIRO, 'faturas.sincronizarEtapas')).status, 502);
  assert.equal(await c.ok(FINANCEIRO, 'faturas.sincronizarEtapas'), 2);
  c.naEtapa(longe, F.faturas, 'Vencida');
  c.naEtapa(renegociada, F.faturas, 'Vencida');

  // a listagem envelhece enquanto a rotina anda: a fatura recebida (ou apagada) nesse meio-tempo não volta para "Vencida"
  c.relogio.agora = new Date('2027-02-10T12:00:00.000Z');
  const recebida = nova('A vencer', '2027-01-15'), apagada = nova('A vencer', '2027-01-16'), atrasou = nova('A vencer', '2027-01-17');
  c.noMeio('depois', 'negocios', () => { c.bruto(recebida).STAGE_ID = c.f.etapa('Faturas', 'Paga'); c.f.negocios.delete(apagada); });
  assert.equal(await c.ok(FINANCEIRO, 'faturas.sincronizarEtapas'), 1);
  c.naEtapa(recebida, F.faturas, 'Paga');
  c.naEtapa(atrasou, F.faturas, 'Vencida');
  assert.equal(c.auditoria('faturas.sincronizarEtapas').at(-1).detalhe.mudaram, 1);
  // e a fatura que a rotina está acertando não é recebida pela metade: o recebimento espera a vez e encontra a etapa nova
  const naFila = nova('A vencer', '2027-01-20');
  c.noMeio('antes', 'mudarNegocio', () => voltas(50));
  const [sincronizou, recebeu] = await Promise.all([c.chamar(FINANCEIRO, 'faturas.sincronizarEtapas'), c.chamar(DIRETOR, 'faturas.receber', naFila, {})]);
  assert.deepEqual([sincronizou.status, recebeu.status, recebeu.corpo.r], [200, 200, 'Paga']);
  c.naEtapa(naFila, F.faturas, 'Paga');
});

// ================= Despesas =================
test('despesa: lançar, agendar e pagar com comprovante — o que fica no Bitrix24, no Drive e em anexos', async (t) => {
  const c = await cena(t);
  const id = await c.ok(FINANCEIRO, 'despesas.criar', { titulo: 'Tráfego pago · campanha trabalhista', valor: 4900, vence: '2026-12-15', categoria: 'Tráfego pago', favorecido: 'Meta Ads', recorrencia: 'Por campanha', origem: 'manual' });
  const d = c.bruto(id);
  assert.equal(d.CATEGORY_ID, String(IDS.funis.Despesas));
  c.naEtapa(id, F.despesas, 'A pagar');
  assert.deepEqual([d.TITLE, d.OPPORTUNITY, d.CURRENCY_ID, d.COMPANY_ID], ['Tráfego pago · campanha trabalhista', '4900.00', 'BRL', null]);
  assert.deepEqual([d[dx('VENCE')], d[dx('DESPCAT')], d[dx('FAVOREC')], d[dx('RECORR')], d[dx('COMPET')], d[dx('DESPORIG')]],
    [dataUf('2026-12-15'), c.f.lista('DESPCAT', 'Tráfego pago'), 'Meta Ads', c.f.lista('RECORR', 'Por campanha'), '2026-12', 'manual']);
  assert.deepEqual(c.auditoria('despesas.criar').map((l) => [l.alvo, l.detalhe.valor, l.detalhe.categoria, l.detalhe.etapa]), [[`despesa:${id}`, 4900, 'Tráfego pago', 'A pagar']]);

  for (const ruim of [{}, { para: '2026-12-09' }, { para: '2026-02-30' }, { para: 'sexta' }]) await c.recusa(400, FINANCEIRO, 'despesas.agendar', id, ruim);
  assert.equal(await c.ok(FINANCEIRO, 'despesas.agendar', id, { para: '2026-12-14' }), 'Agendada');
  c.naEtapa(id, F.despesas, 'Agendada');
  assert.equal(c.campo(id, 'PAGOEM'), dataUf('2026-12-14'), 'enquanto está agendada, PAGOEM guarda o dia previsto');

  for (const ruim of [{ pagoEm: '2026-12-11' }, { valorPago: 0 }, { valorPago: 'x' }, { comprovante: { nome: 'recibo.jpg', base64: PDF } }, { comprovante: 'recibo.pdf' }]) await c.recusa(400, FINANCEIRO, 'despesas.pagar', id, ruim);
  c.f.falhar('crm.deal.update');
  assert.equal((await c.chamar(FINANCEIRO, 'despesas.pagar', id, { comprovante: { nome: 'recibo.pdf', base64: PDF } })).status, 502);
  c.naEtapa(id, F.despesas, 'Agendada');
  assert.deepEqual([c.f.arquivos.size, c.linhas('anexos').length], [0, 0], 'pagamento que falhou não deixa comprovante solto');

  assert.equal(await c.ok(FINANCEIRO, 'despesas.pagar', id, { pagoEm: '2026-12-09', valorPago: 4850.75, comprovante: { nome: 'recibo.pdf', base64: PDF } }), 'Paga');
  c.naEtapa(id, F.despesas, 'Paga');
  assert.deepEqual([c.campo(id, 'PAGOEM'), c.campo(id, 'VLPAGO')], [dataUf('2026-12-09'), '4850.75|BRL']);
  const [anexo] = c.linhas('anexos');
  assert.deepEqual([anexo.tipo, anexo.negocio_id, anexo.nome, anexo.criado_por], ['comprovante_despesa', id, `Despesa ${id} - recibo.pdf`, 'Setor financeiro']);
  assert.equal(c.f.pastas.get(Number(c.f.arquivos.get(anexo.arquivo_id).PARENT_ID)).NAME, '2026-12');
  assert.deepEqual(await c.ok(DIRETOR, 'anexos.baixar', 'comprovante_despesa', id), { nome: `Despesa ${id} - recibo.pdf`, base64: PDF });
  for (const perfil of [COORD_ADM, COORD_TEC, BEATRIZ]) await c.recusa(403, perfil, 'anexos.baixar', 'comprovante_despesa', id);
  await c.recusa(409, FINANCEIRO, 'despesas.pagar', id, {});
  await c.recusa(409, FINANCEIRO, 'despesas.agendar', id, { para: '2026-12-20' });
  await c.recusa(409, FINANCEIRO, 'despesas.cancelar', id, { motivo: 'Cancelar despesa já paga.' });
  assert.equal(c.linhas('eventos').length, 0);
});

test('despesa: pagar sem comprovante, nascer atrasada, cancelar e as recusas de perfil e entrada', async (t) => {
  const c = await cena(t);
  const dados = { titulo: 'Aluguel da sede', valor: 3200, vence: '2026-12-05', categoria: 'Aluguel e condomínio' };
  const atrasada = await c.ok(DIRETOR, 'despesas.criar', dados);
  c.naEtapa(atrasada, F.despesas, 'Atrasada');
  assert.deepEqual([c.campo(atrasada, 'RECORR'), c.campo(atrasada, 'COMPET'), c.campo(atrasada, 'FAVOREC')], [c.f.lista('RECORR', 'Não repete'), '2026-12', '']);
  assert.equal(await c.ok(FINANCEIRO, 'despesas.pagar', atrasada), 'Paga');
  assert.deepEqual([c.campo(atrasada, 'PAGOEM'), c.campo(atrasada, 'VLPAGO'), c.linhas('anexos').length], [dataUf(HOJE), '3200|BRL', 0]);
  await c.recusa(404, FINANCEIRO, 'anexos.baixar', 'comprovante_despesa', atrasada);

  for (const perfil of [COORD_TEC, COORD_ADM, BEATRIZ, COMERCIAL]) {
    await c.recusa(403, perfil, 'despesas.criar', dados);
    await c.recusa(403, perfil, 'despesas.pagar', atrasada, {});
    await c.recusa(403, perfil, 'despesas.sincronizarEtapas');
  }
  const ruins = [{ titulo: 'ab' }, { valor: 0 }, { valor: '12,505' }, { valor: '1.2,50' }, { valor: '-12,50' }, { vence: 'amanhã' }, { categoria: 'Diversos' }, { categoria: undefined }, { recorrencia: 'Semanal' }, { favorecido: 'x'.repeat(161) }, { competencia: '2026-00' }, { origem: 'x'.repeat(121) }];
  for (const ruim of ruins) await c.recusa(400, FINANCEIRO, 'despesas.criar', { ...dados, ...ruim });
  assert.equal(c.bruto(await c.ok(FINANCEIRO, 'despesas.criar', { ...dados, valor: 'R$ 3.200,75' })).OPPORTUNITY, '3200.75', 'valor como se digita em reais');
  c.f.falhar('crm.deal.add');
  await c.recusa(502, FINANCEIRO, 'despesas.criar', dados);

  const agendada = await c.ok(FINANCEIRO, 'despesas.criar', { ...dados, titulo: 'Contabilidade', categoria: 'Contabilidade', vence: '2026-12-20', competencia: '2026-11', recorrencia: 'Mensal' });
  assert.equal(c.campo(agendada, 'COMPET'), '2026-11');
  await c.ok(FINANCEIRO, 'despesas.agendar', agendada, { para: '2026-12-18' });
  await c.recusa(400, FINANCEIRO, 'despesas.cancelar', agendada, { motivo: 'curto' });
  assert.equal(await c.ok(FINANCEIRO, 'despesas.cancelar', agendada, { motivo: 'Contrato encerrado em novembro.' }), 'Cancelada');
  c.naEtapa(agendada, F.despesas, 'Cancelada');
  assert.equal(c.campo(agendada, 'PAGOEM'), '', 'cancelada, a data prevista sai: não pode parecer paga');
  assert.deepEqual(c.comentariosDe(agendada), ['Despesa cancelada por Setor financeiro. Motivo: Contrato encerrado em novembro.']);
  assert.equal(c.auditoria('despesas.cancelar')[0].detalhe.motivo, 'Contrato encerrado em novembro.');
  for (const ruim of ['abc', 0, 999999]) await c.recusa(404, FINANCEIRO, 'despesas.pagar', ruim, {});
});

test('despesa: sincronizarEtapas troca "A pagar" e "Atrasada" pela data e não mexe na agendada', async (t) => {
  const c = await cena(t);
  const nova = (etapa, vence, extra = {}) => c.f.novo('Despesas', etapa, { TITLE: `Despesa ${vence}`, OPPORTUNITY: 500, VENCE: vence, DESPCAT: 'Outras', ...extra });
  const venceu = nova('A pagar', '2026-12-09'), hoje = nova('A pagar', HOJE), remarcada = nova('Atrasada', '2026-12-20');
  const agendada = nova('Agendada', '2026-12-01', { PAGOEM: '2026-12-12' }), paga = nova('Paga', '2026-12-01');
  c.f.chamadas.length = 0;
  assert.equal(await c.ok(FINANCEIRO, 'despesas.sincronizarEtapas'), 2);
  assert.deepEqual([c.chamadas('crm.deal.list').length, c.chamadas('crm.deal.update').length], [1, 2]);
  c.naEtapa(venceu, F.despesas, 'Atrasada');
  c.naEtapa(hoje, F.despesas, 'A pagar');
  c.naEtapa(remarcada, F.despesas, 'A pagar');
  c.naEtapa(agendada, F.despesas, 'Agendada');
  c.naEtapa(paga, F.despesas, 'Paga');
  assert.equal(await c.ok(DIRETOR, 'despesas.sincronizarEtapas'), 0);
  assert.deepEqual(c.auditoria('despesas.sincronizarEtapas').map((l) => l.detalhe), [{ mudaram: 2 }]);
});

test('fatura e despesa: quem não é do financeiro não cancela, não repassa nem agenda; identificador errado não existe; falha do Bitrix24 não deixa rastro', async (t) => {
  const c = await cena(t), caso = c.novoCaso({ funil: 'Trabalhista', empresa: null });
  const fatura = await c.ok(FINANCEIRO, 'faturas.criar', { empresaId: c.RM, tipo: 'Pacote mensal', titulo: 'Pacote mensal · dezembro', valor: 4500, vence: '2026-12-21', competencia: '2026-12' });
  const parcela = await c.ok(FINANCEIRO, 'faturas.criar', { casoId: caso.id, tipo: 'Parcela de acordo', titulo: 'Acordo · parcela 1/2', valor: 2000, vence: '2026-12-05', parcela: '1/2', honorarios: 600 });
  await c.ok(FINANCEIRO, 'faturas.receber', parcela, { pagoEm: '2026-12-08' });
  const despesa = await c.ok(FINANCEIRO, 'despesas.criar', { titulo: 'Aluguel da sede', valor: 3200, vence: '2026-12-15', categoria: 'Aluguel e condomínio' });
  const comprovante = { nome: 'comprovante.pdf', base64: PDF }, motivo = { motivo: 'Lançamento em duplicidade.' };
  const pedidos = [['faturas.cancelar', fatura, motivo], ['faturas.repassar', parcela, { comprovante }], ['despesas.agendar', despesa, { para: '2026-12-14' }], ['despesas.cancelar', despesa, motivo], ['despesas.pagar', despesa, { comprovante }]];

  for (const [caminho, id, dados] of pedidos) {
    for (const perfil of [COORD_TEC, COORD_ADM, BEATRIZ, COMERCIAL]) assert.equal(await c.recusa(403, perfil, caminho, id, dados), 'Seu perfil não tem acesso a esta função.', caminho);
    // o que não é número, o que não existe e o negócio de outro funil (o caso; a fatura para a despesa e vice-versa)
    for (const ruim of ['abc', 0, -1, 999999, caso.id, caminho.startsWith('faturas') ? despesa : fatura]) assert.equal(await c.recusa(404, FINANCEIRO, caminho, ruim, dados), 'Registro não encontrado.', `${caminho} ${ruim}`);
  }

  // Bitrix24 fora do ar na leitura ou na gravação: 502 e tudo como estava (o comprovante que subiu volta para a lixeira)
  for (const [caminho, id, dados] of pedidos) {
    for (const metodo of ['crm.deal.get', 'crm.deal.update']) {
      c.f.falhar(metodo);
      const r = await c.chamar(FINANCEIRO, caminho, id, dados);
      assert.equal(r.status, 502, `${caminho} com ${metodo} fora do ar`);
    }
  }
  c.naEtapa(fatura, F.faturas, 'A vencer');
  c.naEtapa(parcela, F.faturas, 'Recebida · aguardando repasse');
  c.naEtapa(despesa, F.despesas, 'A pagar');
  assert.deepEqual([c.f.arquivos.size, c.linhas('anexos').length, c.linhas('auditoria').length, c.campo(despesa, 'PAGOEM')], [0, 0, 4, ''], 'na auditoria, só as três criações e o recebimento');

  // o envio do comprovante falha: nada muda
  c.f.falhar('disk.folder.uploadfile');
  assert.equal((await c.chamar(FINANCEIRO, 'faturas.repassar', parcela, { comprovante })).status, 502);
  c.f.falhar('disk.folder.uploadfile');
  assert.equal((await c.chamar(FINANCEIRO, 'despesas.pagar', despesa, { comprovante })).status, 502);
  assert.deepEqual([c.f.arquivos.size, c.linhas('anexos').length, c.linhas('auditoria').length], [0, 0, 4]);

  // cancelamento que vale mesmo sem a nota interna: a falta da nota fica na auditoria
  c.f.falhar('crm.timeline.comment.add', 5);
  assert.equal(await c.ok(FINANCEIRO, 'faturas.cancelar', fatura, motivo), 'Cancelada');
  c.f.falhar('crm.timeline.comment.add', 5);
  assert.equal(await c.ok(FINANCEIRO, 'despesas.cancelar', despesa, motivo), 'Cancelada');
  assert.deepEqual(['faturas.cancelar', 'despesas.cancelar'].map((acao) => c.auditoria(acao).map((l) => [l.detalhe.motivo, l.detalhe.semNota])), [[['Lançamento em duplicidade.', true]], [['Lançamento em duplicidade.', true]]]);
  // baixar comprovante com o Drive fora do ar: 502, nunca "não encontrado"
  await c.ok(FINANCEIRO, 'faturas.repassar', parcela, { comprovante });
  c.f.falhar(/^disk\./);
  await c.recusa(502, FINANCEIRO, 'anexos.baixar', 'comprovante_repasse', parcela);
  assert.equal((await c.ok(FINANCEIRO, 'anexos.baixar', 'comprovante_repasse', parcela)).base64, PDF);
});

test('anexos: só entrega comprovante que está na pasta de comprovantes', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const id = await c.ok(FINANCEIRO, 'despesas.criar', { titulo: 'Aluguel da sede', valor: 3200, vence: '2026-12-15', categoria: 'Aluguel e condomínio' });
  await c.recusa(400, FINANCEIRO, 'anexos.baixar', 'comprovante_qualquer', id);
  await c.recusa(400, FINANCEIRO, 'anexos.baixar', undefined, id);
  await c.recusa(404, FINANCEIRO, 'anexos.baixar', 'comprovante_despesa', id);
  for (const ruim of ['abc', 0, 999999]) await c.recusa(404, FINANCEIRO, 'anexos.baixar', 'comprovante_despesa', ruim);
  // linha de anexos apontando para um arquivo de cliente: não sai por aqui (nem antes de a pasta de comprovantes existir)
  const deCliente = c.f.arquivo(caso.pasta, 'documento-do-cliente.pdf', PDF_BYTES);
  c.db.ins('anexos', { tipo: 'comprovante_despesa', negocio_id: id, arquivo_id: deCliente, nome: 'documento-do-cliente.pdf', tamanho: 10, criado_em: AGORA, criado_por: 'teste' });
  await c.recusa(404, FINANCEIRO, 'anexos.baixar', 'comprovante_despesa', id);
  await c.ok(FINANCEIRO, 'despesas.pagar', id, { comprovante: { nome: 'recibo.pdf', base64: PDF } });
  assert.equal((await c.ok(FINANCEIRO, 'anexos.baixar', 'comprovante_despesa', id)).nome, `Despesa ${id} - recibo.pdf`, 'vale o comprovante mais recente');
  c.db.ins('anexos', { tipo: 'comprovante_despesa', negocio_id: id, arquivo_id: deCliente, nome: 'documento-do-cliente.pdf', tamanho: 10, criado_em: AGORA, criado_por: 'teste' });
  await c.recusa(404, FINANCEIRO, 'anexos.baixar', 'comprovante_despesa', id);
  // o tipo da linha tem de ser o pedido: comprovante de despesa não sai como comprovante de repasse
  await c.recusa(404, FINANCEIRO, 'anexos.baixar', 'comprovante_repasse', id);
});

// ================= Conversas das IAs =================
function conversaDeIa(c, extra = {}, mensagens = [['cliente', 'Bom dia, tem novidade do meu processo?'], ['ia', 'Bom dia! A liminar foi deferida ontem.']]) {
  const id = c.db.ins('ia_conversas', { ia: 'caroline', cliente: 'Marcos Vieira Teles', telefone: '51999990000', estado: 'ativa', atualizado_em: AGORA, ...extra });
  mensagens.forEach(([de, texto], i) => c.db.ins('ia_mensagens', { conversa_id: id, de, texto, quando: `2026-12-10T14:0${i}:00.000Z` }));
  return id;
}

test('IA: sem a integração (modo real) não existe conversa — listar devolve vazio e o resto não encontra nada', async (t) => {
  const c = await cena(t);
  assert.deepEqual(await c.ok(DIRETOR, 'ia.listar'), []);
  assert.deepEqual(await c.ok(BEATRIZ, 'ia.listar', { ia: 'caroline', estado: 'ativa' }), []);
  for (const op of ['conversa', 'assumir', 'devolver']) await c.recusa(404, DIRETOR, `ia.${op}`, 1);
  await c.recusa(404, DIRETOR, 'ia.responder', 1, 'Olá, aqui é do escritório.');
  await c.recusa(403, FINANCEIRO, 'ia.listar');
});

test('IA: assumir pausa a IA e marca quem e quando; só quem assumiu responde; devolver volta para "ativa"', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  c.novoPrazo(caso);
  const id = conversaDeIa(c, { caso_id: caso.id, estado: 'aguarda_humano', aguarda_desde: '2026-12-10T14:01:00.000Z' });
  const linha = () => c.linhas('ia_conversas', 'id = ?', id)[0];

  const lida = await c.ok(BEATRIZ, 'ia.conversa', id);
  assert.deepEqual([lida.id, lida.estado, lida.cliente], [id, 'aguarda_humano', 'Marcos Vieira Teles']);
  assert.deepEqual(lida.mensagens.map((m) => [m.de, m.texto]), [['cliente', 'Bom dia, tem novidade do meu processo?'], ['ia', 'Bom dia! A liminar foi deferida ontem.']]);
  await c.recusa(409, BEATRIZ, 'ia.responder', id, 'Respondendo sem assumir.');
  await c.recusa(409, BEATRIZ, 'ia.devolver', id);

  assert.equal(await c.ok(BEATRIZ, 'ia.assumir', id), 'humano');
  assert.deepEqual([linha().estado, linha().aguarda_desde, linha().assumida_por_id, linha().assumida_por_nome, linha().assumida_em, linha().atualizado_em], ['humano', null, String(BEATRIZ), 'Dra. Beatriz Lopes', AGORA, AGORA]);
  assert.equal(await c.ok(BEATRIZ, 'ia.assumir', id), 'humano', 'assumir de novo o que já é dela não muda nada');
  assert.equal(c.auditoria('ia.assumir').length, 1);
  assert.match(await c.recusa(409, COORD_TEC, 'ia.assumir', id), /já está com Dra\. Beatriz Lopes/);
  assert.match(await c.recusa(409, COORD_TEC, 'ia.responder', id, 'Resposta de quem não assumiu.'), /está com Dra\. Beatriz Lopes/);
  await c.recusa(400, BEATRIZ, 'ia.responder', id, '');
  await c.recusa(400, BEATRIZ, 'ia.responder', id, 'x'.repeat(4001));

  c.relogio.agora = new Date('2026-12-10T15:10:00.000Z');
  const mensagem = await c.ok(BEATRIZ, 'ia.responder', id, 'Marcos, aqui é a Dra. Beatriz. O banco tem 5 dias para cumprir.');
  assert.deepEqual(c.linhas('ia_mensagens', 'id = ?', mensagem).map((m) => [m.conversa_id, m.de, m.texto, m.quando]), [[id, 'humano', 'Marcos, aqui é a Dra. Beatriz. O banco tem 5 dias para cumprir.', '2026-12-10T15:10:00.000Z']]);
  assert.equal(linha().atualizado_em, '2026-12-10T15:10:00.000Z');
  assert.deepEqual((await c.ok(DIRETOR, 'ia.listar'))[0].ultima, { de: 'humano', texto: 'Marcos, aqui é a Dra. Beatriz. O banco tem 5 dias para cumprir.', quando: '2026-12-10T15:10:00.000Z' });

  assert.equal(await c.ok(BEATRIZ, 'ia.devolver', id), 'ativa');
  assert.deepEqual([linha().estado, linha().assumida_por_id, linha().assumida_por_nome, linha().assumida_em], ['ativa', null, null, null]);
  await c.recusa(409, BEATRIZ, 'ia.responder', id, 'Respondendo depois de devolver.');
  assert.deepEqual(c.linhas('eventos', 'caso_id = ?', caso.id).map((e) => [e.tipo, e.titulo]),
    [['cliente', 'Conversa da IA Caroline assumida (IA em pausa)'], ['cliente', 'Resposta ao cliente na conversa da IA Caroline'], ['cliente', 'Conversa devolvida à IA Caroline']]);
  assert.deepEqual(['ia.assumir', 'ia.responder', 'ia.devolver'].map((acao) => c.auditoria(acao).map((l) => l.alvo)), [[`ia:${id}`], [`ia:${id}`], [`ia:${id}`]]);

  // a coordenação devolve a conversa presa com outra pessoa; conversa encerrada não se assume
  await c.ok(BEATRIZ, 'ia.assumir', id);
  assert.equal(await c.ok(COORD_ADM, 'ia.devolver', id), 'ativa');
  const encerrada = conversaDeIa(c, { estado: 'encerrada' });
  await c.recusa(409, DIRETOR, 'ia.assumir', encerrada);
});

test('IA: diretoria e coordenações veem todas; advogado e comercial só as dos casos deles; financeiro não entra', async (t) => {
  const c = await cena(t), daBeatriz = c.novoCaso(), daRenata = c.novoCaso({ advogado: RENATA }), lead = c.novoCaso({ funil: 'Trabalhista', etapa: 'Em qualificação', empresa: null, advogado: null, comercial: COMERCIAL });
  c.novoPrazo(daBeatriz);
  c.novoPrazo(daRenata, { advogado_id: String(RENATA), advogado_nome: 'Dra. Renata Moura' });
  await c.ok(COMERCIAL, 'followups.criar', { casoId: lead.id, quando: HOJE, oque: 'Cobrar assinatura' });
  const a = conversaDeIa(c, { caso_id: daBeatriz.id, atualizado_em: '2026-12-10T14:00:00.000Z' });
  const b = conversaDeIa(c, { caso_id: daRenata.id, estado: 'aguarda_humano', atualizado_em: '2026-12-10T14:10:00.000Z' });
  const d = conversaDeIa(c, { caso_id: lead.id, ia: 'fernanda', cliente: 'Tatiane Rocha', atualizado_em: '2026-12-10T14:20:00.000Z' }, []);
  const semCaso = conversaDeIa(c, { cliente: 'Número desconhecido', atualizado_em: '2026-12-10T14:30:00.000Z' });
  const ids = async (usuario, filtro) => (await c.ok(usuario, 'ia.listar', filtro)).map((x) => x.id);

  for (const perfil of [DIRETOR, COORD_ADM, COORD_TEC]) assert.deepEqual(await ids(perfil), [semCaso, d, b, a], 'todas, da mais recente para a mais antiga');
  assert.deepEqual(await ids(BEATRIZ), [a]);
  assert.deepEqual(await ids(RENATA), [b]);
  assert.deepEqual(await ids(COMERCIAL), [d]);
  assert.deepEqual(await ids(DIRETOR, { ia: 'fernanda' }), [d]);
  assert.deepEqual(await ids(DIRETOR, { estado: ['aguarda_humano', 'humano'] }), [b]);
  assert.deepEqual(await ids(DIRETOR, { casoId: daBeatriz.id }), [a]);
  assert.deepEqual(await ids(BEATRIZ, { casoId: daRenata.id }), []);
  assert.deepEqual(await ids(DIRETOR, { estado: [] }), []);
  const listadas = await c.ok(DIRETOR, 'ia.listar');
  assert.equal(listadas.find((x) => x.id === d).ultima, null, 'conversa sem mensagem');
  assert.deepEqual(listadas.find((x) => x.id === a).ultima, { de: 'ia', texto: 'Bom dia! A liminar foi deferida ontem.', quando: '2026-12-10T14:01:00.000Z' });

  for (const op of ['conversa', 'assumir', 'devolver']) { await c.recusa(404, BEATRIZ, `ia.${op}`, b); await c.recusa(404, COMERCIAL, `ia.${op}`, a); await c.recusa(404, BEATRIZ, `ia.${op}`, semCaso); }
  await c.recusa(404, BEATRIZ, 'ia.responder', b, 'Resposta em conversa de caso alheio.');
  for (const op of ['listar', 'conversa', 'assumir', 'devolver']) await c.recusa(403, FINANCEIRO, `ia.${op}`, a);
  await c.recusa(403, FINANCEIRO, 'ia.responder', a, 'Resposta do financeiro.');
  for (const ruim of ['', 'x'.repeat(4001), { texto: 'objeto' }]) await c.recusa(403, FINANCEIRO, 'ia.responder', a, ruim);   // perfil antes da entrada
  for (const ruim of [{ ia: 'clara' }, { estado: 'pausada' }, { casoId: 'x' }]) await c.recusa(400, DIRETOR, 'ia.listar', ruim);
  for (const ruim of ['abc', 0, 999999]) await c.recusa(404, DIRETOR, 'ia.conversa', ruim);
  assert.equal(await c.ok(COMERCIAL, 'ia.assumir', d), 'humano');
  assert.equal((await c.ok(COMERCIAL, 'ia.conversa', d)).assumida_por_nome, 'Lúcia Andrade');
});

test('IA: follow-up só abre a conversa da IA Fernanda, e o advogado não chega à conversa de caso alheio agendando follow-up nele', async (t) => {
  const c = await cena(t), daBeatriz = c.novoCaso(), lead = c.novoCaso({ funil: 'Trabalhista', etapa: 'Em qualificação', empresa: null, advogado: null, comercial: COMERCIAL });
  c.novoPrazo(daBeatriz);
  const caroline = conversaDeIa(c, { caso_id: daBeatriz.id }), fernanda = conversaDeIa(c, { caso_id: lead.id, ia: 'fernanda', cliente: 'Tatiane Rocha' });
  const ids = async (usuario) => (await c.ok(usuario, 'ia.listar')).map((x) => x.id).sort((x, y) => x - y);

  // A comercial agenda follow-up no caso da parceira: a conversa da IA Caroline com o cliente continua fora do alcance dela.
  await c.ok(COMERCIAL, 'followups.criar', { casoId: daBeatriz.id, quando: HOJE, oque: 'Ligar para o cliente' });
  assert.deepEqual(await ids(COMERCIAL), []);
  for (const op of ['conversa', 'assumir']) await c.recusa(404, COMERCIAL, `ia.${op}`, caroline);

  // A advogada não liga follow-up a caso que o CRM não liga a ela (nem grava nada); agendado pela comercial, a conversa do lead abre.
  assert.match(await c.recusa(404, RENATA, 'followups.criar', { casoId: lead.id, quando: HOJE, oque: 'Conferir a pasta' }), /Caso não encontrado/);
  assert.match(await c.recusa(404, BEATRIZ, 'followups.criar', { casoId: lead.id, quando: HOJE, oque: 'Ler a conversa do lead' }), /Caso não encontrado/);
  assert.deepEqual([await ids(RENATA), await ids(BEATRIZ)], [[], [caroline]]);
  await c.ok(COMERCIAL, 'followups.criar', { casoId: lead.id, quando: HOJE, oque: 'Conferir a pasta e dar o aceite', responsavelId: RENATA });
  assert.deepEqual(await ids(RENATA), [fernanda]);
  assert.ok(await c.ok(RENATA, 'followups.criar', { casoId: lead.id, quando: '2026-12-11', oque: 'Reunião com o cliente' }));
  // Onde tem prazo, a advogada agenda; follow-up sem caso não depende de vínculo nenhum.
  assert.ok(await c.ok(BEATRIZ, 'followups.criar', { casoId: daBeatriz.id, quando: HOJE, oque: 'Ligar para o cliente' }));
  assert.ok(await c.ok(BEATRIZ, 'followups.criar', { quando: HOJE, oque: 'Ligar para a parceira' }));
  assert.deepEqual(await ids(BEATRIZ), [caroline]);
  assert.deepEqual(c.linhas('followups', 'caso_id = ?', lead.id).map((l) => l.responsavel_id), [String(RENATA), String(RENATA)]);
});

test('IA e follow-up com o caso conferido pelo módulo ({ caso: d }): a dona do caso, sem prazo nem follow-up, vê, assume e responde', async (t) => {
  const c = await cena(t);
  const pasta = c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', empresa: null, comercial: COMERCIAL, cliente: 'Tatiane Rocha' });
  const outraPasta = c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', empresa: null, cliente: 'Joana Prates' });
  const daRenata = c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', empresa: null, advogado: RENATA, cliente: 'Paula Dias' });
  const conversa = conversaDeIa(c, { caso_id: pasta.id, ia: 'fernanda', cliente: 'Tatiane Rocha', estado: 'aguarda_humano', aguarda_desde: '2026-12-10T14:01:00.000Z' });
  const outra = conversaDeIa(c, { caso_id: outraPasta.id, ia: 'fernanda', cliente: 'Joana Prates' });
  const dela = conversaDeIa(c, { caso_id: daRenata.id, ia: 'fernanda', cliente: 'Paula Dias' });
  const conferido = (caso) => ({ $conferido: { id: caso.id, modulo: 'leads' } });
  const lido = (caso) => ({ $negocio: caso.id });                           // lido sem conferir nada: a operação confere
  const ids = async (usuario, f, op) => (await c.ok(usuario, 'ia.listar', f, op)).map((x) => x.id);

  // sem a opção, a regra de sempre: nada no banco liga a pasta à advogada
  assert.deepEqual(await ids(BEATRIZ, { ia: 'fernanda', casoId: pasta.id }), []);
  for (const op of ['conversa', 'assumir']) await c.recusa(404, BEATRIZ, `ia.${op}`, conversa);

  // com o caso conferido: a conversa do caso é dela
  assert.deepEqual(await ids(BEATRIZ, { ia: 'fernanda', casoId: pasta.id }, conferido(pasta)), [conversa]);
  assert.deepEqual(await ids(BEATRIZ, {}, conferido(pasta)), [conversa], 'só a do caso conferido, não as outras pastas dela');
  const lida = await c.ok(BEATRIZ, 'ia.conversa', conversa, conferido(pasta));
  assert.deepEqual([lida.id, lida.estado, lida.mensagens.length], [conversa, 'aguarda_humano', 2]);
  assert.equal(await c.ok(BEATRIZ, 'ia.assumir', conversa, conferido(pasta)), 'humano');
  const resposta = await c.ok(BEATRIZ, 'ia.responder', conversa, 'Tatiane, aqui é a Dra. Beatriz. Recebi a sua pasta.', conferido(pasta));
  assert.deepEqual(c.linhas('ia_mensagens', 'id = ?', resposta).map((m) => [m.conversa_id, m.de, m.texto]), [[conversa, 'humano', 'Tatiane, aqui é a Dra. Beatriz. Recebi a sua pasta.']]);
  assert.equal(await c.ok(BEATRIZ, 'ia.devolver', conversa, conferido(pasta)), 'ativa');
  assert.deepEqual(['ia.assumir', 'ia.responder', 'ia.devolver'].map((acao) => c.auditoria(acao).map((l) => [l.alvo, l.quem_id])), [[[`ia:${conversa}`, String(BEATRIZ)]], [[`ia:${conversa}`, String(BEATRIZ)]], [[`ia:${conversa}`, String(BEATRIZ)]]]);
  await c.recusa(404, BEATRIZ, 'ia.conversa', conversa);                       // devolvida, sem a opção volta a não ser dela
  // a comercial dona do lead (UF_CRM_DX_COMERCIAL) também
  assert.deepEqual(await ids(COMERCIAL, { casoId: pasta.id }), []);
  assert.deepEqual(await ids(COMERCIAL, { casoId: pasta.id }, conferido(pasta)), [conversa]);

  // negócio de outro caso, ou de outro dono: a regra de sempre
  for (const op of ['conversa', 'assumir', 'devolver']) {
    await c.recusa(404, BEATRIZ, `ia.${op}`, outra, conferido(pasta));
    await c.recusa(404, BEATRIZ, `ia.${op}`, dela, lido(daRenata));
    await c.recusa(404, RENATA, `ia.${op}`, conversa, lido(pasta));
  }
  await c.recusa(404, BEATRIZ, 'ia.responder', outra, 'Resposta na conversa de outra pasta.', conferido(pasta));
  assert.deepEqual(await ids(BEATRIZ, { casoId: outraPasta.id }, conferido(pasta)), []);
  assert.deepEqual(await ids(RENATA, { casoId: pasta.id }, lido(pasta)), []);
  assert.deepEqual(await ids(COMERCIAL, { casoId: daRenata.id }, conferido(daRenata)), [], 'lead sem a comercial: não é dela');
  // quem vê todas continua vendo todas; quem não entra nas conversas continua sem entrar
  assert.deepEqual(await ids(COORD_ADM, {}, lido(pasta)), [dela, outra, conversa].sort((a, b) => b - a));
  await c.recusa(403, FINANCEIRO, 'ia.conversa', conversa, lido(pasta));

  // follow-up: a dona do caso agenda nele, mesmo sem nada no banco que o ligue a ela
  const dados = { casoId: pasta.id, quando: HOJE, oque: 'Ligar para a cliente' };
  assert.match(await c.recusa(404, BEATRIZ, 'followups.criar', dados), /Caso não encontrado/);
  assert.match(await c.recusa(404, BEATRIZ, 'followups.criar', { ...dados, casoId: outraPasta.id }, conferido(pasta)), /Caso não encontrado/);
  assert.match(await c.recusa(404, RENATA, 'followups.criar', dados, lido(pasta)), /Caso não encontrado/);
  const id = await c.ok(BEATRIZ, 'followups.criar', dados, conferido(pasta));
  assert.deepEqual(c.linhas('followups', 'id = ?', id).map((l) => [l.caso_id, l.responsavel_id, l.cliente]), [[pasta.id, String(BEATRIZ), 'Tatiane Rocha']]);
  assert.deepEqual(c.linhas('eventos', 'caso_id = ? AND titulo = ?', pasta.id, 'Follow-up agendado').map((e) => e.quem_id), [String(BEATRIZ)]);
  assert.equal(c.auditoria('followups.criar').at(-1).alvo, `followup:${id}`);

  // opção com outra forma é engano de quem programa
  t.mock.method(console, 'error', () => {});
  for (const ruim of ['caso', [pasta.id], { casoId: pasta.id }, { caso: {}, outra: 1 }]) {
    await c.recusa(500, BEATRIZ, 'ia.listar', {}, ruim);
    await c.recusa(500, BEATRIZ, 'ia.conversa', conversa, ruim);
    await c.recusa(500, BEATRIZ, 'followups.criar', { ...dados, oque: 'Outro contato' }, ruim);
  }
  // e o caso que não é caso (outro funil) não vale
  const chamado = c.f.novo('Chamados', 'Aberto', { TITLE: 'Chamado', ADVOGADO: String(BEATRIZ) });
  c.db.upd('ia_conversas', outra, { caso_id: chamado });
  await c.recusa(404, BEATRIZ, 'ia.conversa', outra, { $negocio: chamado, funil: 'Chamados' });
  assert.deepEqual(await ids(BEATRIZ, { casoId: chamado }, { $negocio: chamado, funil: 'Chamados' }), []);
});

// A fila de #ia lê os casos da advogada numa chamada por funil e passa a lista: { casos: [d, …] }. Cada negócio é conferido como
// em { caso: d } (é caso, o funil é alcançado e quem pede é o dono); o que não passa fica de fora, sem derrubar os outros.
test('IA com a lista de casos lidos pelo módulo ({ casos: [d, …] }): entram as conversas dos casos da dona; as de outro dono, de outro funil ou de negócio que não é caso, não', async (t) => {
  const c = await cena(t);
  const trab = c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', empresa: null, comercial: COMERCIAL, cliente: 'Tatiane Rocha' });
  const ind = c.novoCaso({ etapa: 'Com o advogado · conferência', comercial: COMERCIAL, cliente: 'Carla M. Ribeiro' });
  const daRenata = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: RENATA, cliente: 'Paula Dias' });
  const chamado = c.f.novo('Chamados', 'Aberto', { TITLE: 'Chamado', ADVOGADO: String(BEATRIZ) });
  const conversaTrab = conversaDeIa(c, { caso_id: trab.id, ia: 'fernanda', cliente: 'Tatiane Rocha', atualizado_em: '2026-12-10T10:00:00.000Z' });
  const conversaInd = conversaDeIa(c, { caso_id: ind.id, cliente: 'Carla M. Ribeiro', atualizado_em: '2026-12-10T11:00:00.000Z' });
  const daOutra = conversaDeIa(c, { caso_id: daRenata.id, cliente: 'Paula Dias' });
  const doChamado = conversaDeIa(c, { caso_id: chamado, cliente: 'Chamado' });
  const lidos = (...ids) => ({ $negocios: ids });
  const ids = async (usuario, f, op) => (await c.ok(usuario, 'ia.listar', f, op)).map((x) => x.id);
  const todos = lidos(trab.id, ind.id, daRenata.id), comChamado = { $negocios: [ind.id, chamado], funil: ['Indicações', 'Chamados'] };

  // sem a opção, nada no banco liga os casos a ela; com a lista, as dos casos dela (dos dois funis), e só essas
  assert.deepEqual(await ids(BEATRIZ, {}), []);
  assert.deepEqual(await ids(BEATRIZ, {}, todos), [conversaInd, conversaTrab]);
  assert.deepEqual(await ids(BEATRIZ, {}, comChamado), [conversaInd], 'o negócio que não é caso fica de fora, sem derrubar o outro');
  assert.deepEqual(await ids(BEATRIZ, {}, lidos()), [], 'lista vazia: a regra de sempre');
  assert.deepEqual(await ids(RENATA, {}, todos), [daOutra]);
  // o comercial dono dos dois: só o do funil que ele alcança (leads), mesmo com o de Indicações na lista
  assert.deepEqual(await ids(COMERCIAL, {}, todos), [conversaTrab]);
  await c.recusa(404, COMERCIAL, 'ia.conversa', conversaInd, todos);
  // as outras operações com a mesma lista: a dela abre, assume, responde e devolve; a de outra advogada continua 404
  assert.equal((await c.ok(BEATRIZ, 'ia.conversa', conversaInd, todos)).id, conversaInd);
  assert.equal(await c.ok(BEATRIZ, 'ia.assumir', conversaInd, todos), 'humano');
  await c.ok(BEATRIZ, 'ia.responder', conversaInd, 'Carla, aqui é a Dra. Beatriz.', todos);
  assert.equal(await c.ok(BEATRIZ, 'ia.devolver', conversaInd, todos), 'ativa');
  for (const op of ['conversa', 'assumir', 'devolver']) {
    await c.recusa(404, BEATRIZ, `ia.${op}`, daOutra, todos);
    await c.recusa(404, BEATRIZ, `ia.${op}`, doChamado, comChamado);
  }
  await c.recusa(404, BEATRIZ, 'ia.responder', daOutra, 'Resposta na conversa de outra advogada.', todos);
  // quem vê todas continua vendo todas
  assert.deepEqual((await ids(COORD_ADM, {}, todos)).sort((a, b) => a - b), [conversaTrab, conversaInd, daOutra, doChamado].sort((a, b) => a - b));
  // opção com outra forma é engano de quem programa
  t.mock.method(console, 'error', () => {});
  for (const ruim of [{ casos: 'x' }, { casos: { 0: trab.id } }, { casos: [], caso: {} }, { casos: [], outra: 1 }]) {
    await c.recusa(500, BEATRIZ, 'ia.listar', {}, ruim);
    await c.recusa(500, BEATRIZ, 'ia.conversa', conversaInd, ruim);
  }
  // followups.criar continua só com { caso: d }
  await c.recusa(500, BEATRIZ, 'followups.criar', { casoId: ind.id, quando: HOJE, oque: 'Ligar para a cliente' }, { casos: [] });
});

// O comercial tem o módulo de leads e não o de Indicações. Mesmo dono de um caso de Indicações no Bitrix24 (UF_CRM_DX_COMERCIAL),
// nenhuma operação do domínio o leva até ele: nem a conversa da IA com o cliente pelo caso conferido ({ caso: d }), nem o
// comprovante da parcela de acordo pela conferência dos acordos. Quem tem os dois módulos, e o financeiro, continuam iguais.
test('o comercial dono de um caso de Indicações no Bitrix24 não chega a ele pelo domínio: nem a conversa da IA ({ caso: d }), nem o comprovante da parcela', async (t) => {
  t.mock.method(console, 'error', () => {});
  const c = await cena(t);
  const ind = c.novoCaso({ comercial: COMERCIAL, cliente: 'Ana Paula Ribeiro' });
  const trab = c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', empresa: null, comercial: COMERCIAL, cliente: 'Marcos A. Silva' });
  const daInd = conversaDeIa(c, { caso_id: ind.id, cliente: 'Ana Paula Ribeiro', estado: 'aguarda_humano' });
  const daTrab = conversaDeIa(c, { caso_id: trab.id, ia: 'fernanda', cliente: 'Marcos A. Silva', estado: 'aguarda_humano' });
  const lido = (caso) => ({ $negocio: caso.id });                           // lido sem conferir nada: a operação confere
  const ids = async (usuario, f, op) => (await c.ok(usuario, 'ia.listar', f, op)).map((x) => x.id);

  assert.deepEqual(await ids(COMERCIAL, { casoId: trab.id }, lido(trab)), [daTrab], 'o lead trabalhista continua dele');
  assert.deepEqual(await ids(COMERCIAL, { casoId: ind.id }, lido(ind)), []);
  assert.deepEqual(await ids(COMERCIAL, {}, lido(ind)), []);
  for (const op of ['conversa', 'assumir', 'devolver']) await c.recusa(404, COMERCIAL, `ia.${op}`, daInd, lido(ind));
  await c.recusa(404, COMERCIAL, 'ia.responder', daInd, 'Bom dia, aqui é a Lúcia, do comercial.', lido(ind));
  assert.deepEqual(await ids(BEATRIZ, { casoId: ind.id }, lido(ind)), [daInd], 'a advogada dona do caso continua vendo');
  assert.deepEqual(await ids(COORD_ADM, { casoId: ind.id }), [daInd]);

  // parcela de acordo de caso de Indicações: pela conferência dos acordos, o comprovante não sai para o comercial
  const parcela = await c.ok(FINANCEIRO, 'faturas.criar', { casoId: ind.id, tipo: 'Parcela de acordo', titulo: 'Acordo · parcela 1/2', valor: 2000, vence: '2026-12-05', parcela: '1/2', honorarios: 600 });
  await c.ok(FINANCEIRO, 'faturas.receber', parcela, { pagoEm: '2026-12-08' });
  await c.ok(FINANCEIRO, 'faturas.repassar', parcela, { repasseEm: '2026-12-09', comprovante: { nome: 'pix repasse.pdf', base64: PDF } });
  assert.equal(await c.recusa(404, COMERCIAL, 'anexos.baixar', 'comprovante_repasse', parcela, { modulo: 'acordos' }), 'Registro não encontrado.');
  for (const perfil of [DIRETOR, COORD_TEC, COORD_ADM, FINANCEIRO, BEATRIZ]) {
    assert.equal((await c.ok(perfil, 'anexos.baixar', 'comprovante_repasse', parcela, { modulo: 'acordos' })).base64, PDF, `perfil ${perfil}`);
  }
});

// ================= Dois pedidos para o mesmo registro =================
test('dois pedidos quase juntos para o mesmo registro: o segundo espera, relê e é recusado (409) — nada sai em dobro', async (t) => {
  const c = await cena(t), caso = c.novoCaso(), prazo = c.novoPrazo(caso), comprovante = { nome: 'comprovante.pdf', base64: PDF };
  const umSoPassou = [200, 409];

  // fatura: receber duas vezes
  const fatura = await c.ok(FINANCEIRO, 'faturas.criar', { casoId: caso.id, tipo: 'Orçamento', titulo: 'Orçamento do caso', valor: 800, vence: '2026-12-30' });
  assert.deepEqual(await c.juntos(FINANCEIRO, 'faturas.receber', 'moverNegocio', fatura, {}), umSoPassou);
  assert.deepEqual([c.auditoria('faturas.receber').length, c.linhas('eventos', "titulo = 'Fatura recebida'").length], [1, 1]);
  c.naEtapa(fatura, F.faturas, 'Paga');

  // parcela de acordo: repassar duas vezes não deixa dois comprovantes
  const parcela = await c.ok(FINANCEIRO, 'faturas.criar', { casoId: caso.id, tipo: 'Parcela de acordo', titulo: 'Acordo · parcela 1/2', valor: 2000, vence: '2026-12-05', parcela: '1/2', honorarios: 600 });
  await c.ok(FINANCEIRO, 'faturas.receber', parcela, { pagoEm: '2026-12-08' });
  assert.deepEqual(await c.juntos(FINANCEIRO, 'faturas.repassar', 'moverNegocio', parcela, { comprovante }), umSoPassou);
  assert.deepEqual([c.f.arquivos.size, c.linhas('anexos').length, c.auditoria('faturas.repassar').length], [1, 1, 1]);

  // fatura: cancelar e receber ao mesmo tempo — vale um dos dois, nunca os dois
  const disputada = await c.ok(FINANCEIRO, 'faturas.criar', { empresaId: c.RM, tipo: 'Pacote mensal', titulo: 'Pacote mensal · dezembro', valor: 4500, vence: '2026-12-21', competencia: '2026-12' });
  const feitas = () => c.auditoria('faturas.cancelar').length + c.auditoria('faturas.receber').length, antes = feitas();
  c.noMeio('antes', 'moverNegocio', () => voltas(50));
  const [cancelou, recebeu] = await Promise.all([c.chamar(FINANCEIRO, 'faturas.cancelar', disputada, { motivo: 'Lançada em duplicidade.' }), c.chamar(DIRETOR, 'faturas.receber', disputada, {})]);
  assert.deepEqual([cancelou.status, recebeu.status].sort(), umSoPassou);
  assert.equal(feitas(), antes + 1, 'só a operação que valeu entra na auditoria');
  c.naEtapa(disputada, F.faturas, cancelou.status === 200 ? 'Cancelada' : 'Paga');

  // despesa: pagar duas vezes com comprovante
  const despesa = await c.ok(FINANCEIRO, 'despesas.criar', { titulo: 'Aluguel da sede', valor: 3200, vence: '2026-12-15', categoria: 'Aluguel e condomínio' });
  assert.deepEqual(await c.juntos(FINANCEIRO, 'despesas.pagar', 'moverNegocio', despesa, { comprovante }), umSoPassou);
  assert.deepEqual([c.f.arquivos.size, c.linhas('anexos').length, c.auditoria('despesas.pagar').length], [2, 2, 1]);
  const outra = await c.ok(FINANCEIRO, 'despesas.criar', { titulo: 'Contabilidade', valor: 900, vence: '2026-12-15', categoria: 'Contabilidade' });
  assert.deepEqual(await c.juntos(FINANCEIRO, 'despesas.cancelar', 'moverNegocio', outra, { motivo: 'Contrato encerrado em novembro.' }), umSoPassou);
  assert.deepEqual([c.auditoria('despesas.cancelar').length, c.comentariosDe(outra).length], [1, 1]);

  // diligência: validar duas vezes, cancelar duas vezes
  const semItens = { casoId: caso.id, titulo: 'CRLV do veículo', pedido: 'Enviar o CRLV atualizado do veículo.', itens: ['CRLV'], vence: '2026-12-20' };
  const entregue = await c.ok(BEATRIZ, 'diligencias.criar', semItens), aberta = await c.ok(BEATRIZ, 'diligencias.criar', semItens);
  await c.portal.ciencia(c.RM, entregue, 'Ana da Revisa', AGORA);
  await c.portal.anexarPrazo(c.RM, entregue, 1, 'crlv.pdf', PDF);
  await c.portal.entregar(c.RM, entregue);
  assert.deepEqual(await c.juntos(BEATRIZ, 'diligencias.decidir', 'moverNegocio', entregue, { decisao: 'recusar', orientacao: 'Falta o CRLV: anexe o documento.' }), umSoPassou);
  assert.deepEqual([c.campo(entregue, 'RECUSAS'), c.comentariosDe(entregue).length, c.auditoria('diligencias.decidir').length, c.linhas('eventos', "titulo = 'Diligência devolvida à parceira'").length], ['1', 1, 1, 1]);
  assert.deepEqual(await c.juntos(BEATRIZ, 'diligencias.cancelar', 'moverNegocio', aberta, { motivo: 'O cliente desistiu da ação.' }), umSoPassou);
  assert.deepEqual([c.comentariosDe(aberta).length, c.auditoria('diligencias.cancelar').length], [1, 1]);

  // chamado: resolver duas vezes
  const chamado = (await chamadoDoPortal(c, caso)).id;
  assert.deepEqual(await c.juntos(COORD_ADM, 'chamados.resolver', 'moverNegocio', chamado), umSoPassou);
  assert.deepEqual([c.auditoria('chamados.resolver').length, c.linhas('eventos', "titulo LIKE 'Chamado % resolvido'").length], [1, 1]);

  // revisão: a peça enviada duas vezes — a segunda nem chega a subir
  const arquivosAntes = c.f.arquivos.size;
  assert.deepEqual(await c.juntos(BEATRIZ, 'revisao.enviar', 'enviar', prazo, { arquivo: { nome: 'peca.pdf', base64: PDF } }), umSoPassou);
  assert.deepEqual([c.f.arquivos.size - arquivosAntes, c.auditoria('revisao.enviar').length, c.linhas('eventos', "titulo = 'Peça enviada para revisão do supervisor'").length], [1, 1, 1]);

  // registros diferentes não esperam um pelo outro
  const [a, b] = await Promise.all([1, 2].map(() => c.ok(FINANCEIRO, 'despesas.criar', { titulo: 'Internet do escritório', valor: 300, vence: '2026-12-15', categoria: 'Outras' })));
  c.noMeio('antes', 'moverNegocio', () => voltas(50));
  assert.deepEqual((await Promise.all([c.chamar(FINANCEIRO, 'despesas.pagar', a, {}), c.chamar(FINANCEIRO, 'despesas.pagar', b, {})])).map((r) => r.status), [200, 200]);
});

test('mensagem para a parceira não sai em dobro: clique dobrado é 409, e a nova tentativa depois da falha da etapa só muda a etapa', async (t) => {
  const c = await cena(t), caso = c.novoCaso(), umSoPassou = [200, 409];
  const pergunta = 'O cliente pergunta quando sai a decisão da liminar.', resposta = 'O ofício ao banco sai até sexta-feira.';
  const textos = async (id) => (await c.portal.conversaChamado(c.RM, id)).map((m) => m.texto);
  const doChamado = (id, acao = 'chamados.responder') => c.auditoria(acao).filter((l) => l.alvo === `chamado:${id}`);

  // chamado: os dois pedidos chegam juntos; o segundo espera, relê, acha a mesma resposta como última mensagem e é recusado
  const chamado = (await chamadoDoPortal(c, caso)).id;
  assert.deepEqual(await c.juntos(COORD_ADM, 'chamados.responder', 'moverNegocio', chamado, resposta), umSoPassou);
  assert.deepEqual(await textos(chamado), [pergunta, resposta]);
  assert.deepEqual([doChamado(chamado).length, c.linhas('eventos', "titulo LIKE 'Resposta ao chamado%'").length], [1, 1]);
  // mais tarde, sem a parceira ter escrito nada, o mesmo texto continua sendo repetição
  assert.match(await c.recusa(409, BEATRIZ, 'chamados.responder', chamado, resposta), /já foi enviada/);
  // a parceira escreve: a mesma frase agora é resposta nova; anotação interna no meio não conta
  await c.portal.responderChamado(c.RM, chamado, 'Ana da Revisa', 'Sexta mesmo?');
  assert.equal(await c.ok(COORD_ADM, 'chamados.responder', chamado, resposta), 'Respondido');
  c.f.comentario(chamado, 'Anotação interna: confirmar com o banco.', { autorId: COORD_TEC });
  await c.recusa(409, COORD_ADM, 'chamados.responder', chamado, resposta);
  assert.deepEqual(await textos(chamado), [pergunta, resposta, 'Sexta mesmo?', resposta]);

  // a etapa não muda: o erro diz que a resposta já está com a parceira, e a nova tentativa não a repete
  const outro = (await chamadoDoPortal(c, caso)).id;
  c.f.falhar('crm.deal.update');
  const r = await c.chamar(COORD_ADM, 'chamados.responder', outro, resposta);
  assert.equal(r.status, 502);
  assert.match(r.corpo.erro, /já está com a parceira.*não sai em dobro/);
  c.naEtapa(outro, F.chamados, 'Aberto');
  assert.equal(await c.ok(BEATRIZ, 'chamados.responder', outro, resposta), 'Respondido');
  c.naEtapa(outro, F.chamados, 'Respondido');
  assert.deepEqual(await textos(outro), [pergunta, resposta]);
  assert.deepEqual(doChamado(outro).map((l) => [l.quem_id, l.detalhe.semEtapa === true, 'comentario' in l.detalhe, 'jaEnviada' in l.detalhe]),
    [[String(COORD_ADM), true, true, false], [String(BEATRIZ), false, false, true]]);
  assert.equal((await c.ok(DIRETOR, 'chamados.obter', outro)).conversa[1].quem, 'Patrícia Rocha', 'a resposta continua de quem a escreveu');
  assert.equal(c.linhas('eventos', "titulo LIKE 'Resposta ao chamado%'").length, 3, 'o histórico ganha a resposta uma vez só');

  // diligência: a mesma mensagem duas vezes de uma vez sai uma vez
  const diligencia = await c.ok(BEATRIZ, 'diligencias.criar', { casoId: caso.id, ...DILIGENCIA });
  assert.deepEqual(await c.juntos(BEATRIZ, 'diligencias.comentar', 'comentar', diligencia, 'Precisamos do CRLV até sexta.'), umSoPassou);
  assert.deepEqual([c.comentariosDe(diligencia).length, c.auditoria('diligencias.comentar').length], [1, 1]);
  await c.portal.ciencia(c.RM, diligencia, 'Ana da Revisa', AGORA);
  await c.portal.movimentar(c.RM, diligencia, 'Ana da Revisa', 'Vamos tentar.');
  await c.ok(BEATRIZ, 'diligencias.comentar', diligencia, 'Precisamos do CRLV até sexta.');
  assert.equal(c.comentariosDe(diligencia).length, 3);
});

test('revisão: o prazo muda de mãos, é encerrado ou perde o caso durante o envio — 409, a peça vai para a lixeira e nada entra no histórico', async (t) => {
  const c = await cena(t), caso = c.novoCaso(), envio = { arquivo: { nome: 'peca.pdf', base64: PDF }, nota: 'Atenção ao pedido de tutela.' };
  const semRastro = () => [c.f.arquivos.size, c.linhas('eventos').length, c.linhas('auditoria').length];

  // transferido para outra advogada enquanto o arquivo subia
  const transferido = c.novoPrazo(caso);
  c.noMeio('depois', 'enviar', () => c.db.run('UPDATE prazos SET advogado_id = ?, advogado_nome = ? WHERE id = ?', String(RENATA), 'Dra. Renata Moura', transferido));
  let r = await c.chamar(BEATRIZ, 'revisao.enviar', transferido, envio);
  assert.deepEqual([r.status, r.corpo.erro], [409, 'O prazo mudou enquanto você trabalhava nele. Abra de novo e repita.']);
  const linha = c.linhas('prazos', 'id = ?', transferido)[0];
  assert.deepEqual([linha.status, linha.revisao, linha.revisao_arquivo, linha.advogado_id], ['aberto', '', null, String(RENATA)], 'o prazo que agora é de outra advogada não recebeu a peça');
  assert.deepEqual(semRastro(), [0, 0, 0]);

  // cancelado enquanto o arquivo subia
  const cancelado = c.novoPrazo(caso);
  c.noMeio('depois', 'enviar', () => c.db.run("UPDATE prazos SET status = 'cancelado' WHERE id = ?", cancelado));
  r = await c.chamar(BEATRIZ, 'revisao.enviar', cancelado, envio);
  assert.deepEqual([r.status, r.corpo.erro], [409, 'Este prazo não está mais aberto.']);
  assert.deepEqual(semRastro(), [0, 0, 0]);

  // a lixeira do Drive falha: o envio continua recusado (o arquivo solto fica anotado no registro do servidor)
  const comLixeiraFora = c.novoPrazo(caso);
  c.noMeio('depois', 'enviar', () => { c.db.run("UPDATE prazos SET status = 'cumprido' WHERE id = ?", comLixeiraFora); c.f.falhar(/^disk\.file\./, 3); });
  const avisos = t.mock.method(console, 'error', () => {});
  r = await c.chamar(BEATRIZ, 'revisao.enviar', comLixeiraFora, envio);
  assert.equal(r.status, 409);
  assert.equal(avisos.mock.calls.filter((x) => /ficou sem prazo no Drive/.test(String(x.arguments[0]))).length, 1);
  avisos.mock.restore();
  assert.deepEqual(semRastro(), [1, 0, 0], 'só o arquivo que a lixeira não levou ficou no Drive');

  // o caso do prazo não está mais no Bitrix24: não há pasta onde guardar
  const orfao = c.novoPrazo(c.novoCaso());
  c.f.negocios.delete(c.linhas('prazos', 'id = ?', orfao)[0].caso_id);
  assert.match(await c.recusa(409, BEATRIZ, 'revisao.enviar', orfao, envio), /não está mais no Bitrix24/);
  await c.recusa(404, BEATRIZ, 'revisao.arquivo', orfao);

  // e quando dá certo, o histórico tem um fato só: nada de "Documento anexado" nem de auditoria de arquivo por baixo
  const certo = c.novoPrazo(c.novoCaso());
  assert.equal(await c.ok(BEATRIZ, 'revisao.enviar', certo, envio), 'enviada');
  assert.deepEqual(c.linhas('eventos').map((e) => [e.titulo, e.texto]), [['Peça enviada para revisão do supervisor', 'peca.pdf — Atenção ao pedido de tutela.']]);
  assert.deepEqual(c.linhas('auditoria').map((l) => l.acao), ['revisao.enviar']);
});

// ================= Avisos de prioridade =================
test('avisos: criar para a equipe ou para um colaborador ativo, listar os ativos (da equipe e dele) e encerrar — com auditoria', async (t) => {
  const c = await cena(t);
  const equipe = await c.ok(COORD_TEC, 'avisos.criar', { alvo: 'equipe', texto: 'Sistema do TJRS fora do ar até as 14h.' });
  const paraBeatriz = await c.ok(FINANCEIRO, 'avisos.criar', { alvo: BEATRIZ, texto: 'Parcela 2/4 do acordo do Marcos em atraso há 5 dias.' });
  const paraRenata = await c.ok(DIRETOR, 'avisos.criar', { alvo: String(RENATA), texto: '  Reunião com a parceira amanhã às 10h.\nLeve o relatório.  ' });
  assert.deepEqual([equipe, paraBeatriz, paraRenata].map((id) => ({ ...c.linhas('avisos', 'id = ?', id)[0] })), [
    { id: equipe, autor_id: String(COORD_TEC), autor_nome: 'Carlos Mendes', alvo: 'equipe', texto: 'Sistema do TJRS fora do ar até as 14h.', ativo: 1, criado_em: AGORA },
    { id: paraBeatriz, autor_id: String(FINANCEIRO), autor_nome: 'Setor financeiro', alvo: String(BEATRIZ), texto: 'Parcela 2/4 do acordo do Marcos em atraso há 5 dias.', ativo: 1, criado_em: AGORA },
    { id: paraRenata, autor_id: String(DIRETOR), autor_nome: 'Diretoria', alvo: String(RENATA), texto: 'Reunião com a parceira amanhã às 10h.\nLeve o relatório.', ativo: 1, criado_em: AGORA },
  ]);
  assert.deepEqual(c.auditoria('avisos.criar').map((l) => [l.alvo, l.quem_id, l.detalhe]), [
    [`aviso:${equipe}`, String(COORD_TEC), { alvo: 'equipe', texto: 'Sistema do TJRS fora do ar até as 14h.' }],
    [`aviso:${paraBeatriz}`, String(FINANCEIRO), { alvo: String(BEATRIZ), texto: 'Parcela 2/4 do acordo do Marcos em atraso há 5 dias.' }],
    [`aviso:${paraRenata}`, String(DIRETOR), { alvo: String(RENATA), texto: 'Reunião com a parceira amanhã às 10h.\nLeve o relatório.' }],
  ]);

  // listar: os ativos, do mais novo para o mais antigo; com alvo, os da equipe e os dele; sem alvo, todos
  const ids = async (f) => (await c.ok(DIRETOR, 'avisos.listar', f)).map((a) => a.id);
  assert.deepEqual(await ids({ alvo: BEATRIZ }), [paraBeatriz, equipe]);
  assert.deepEqual(await ids({ alvo: String(RENATA) }), [paraRenata, equipe]);
  assert.deepEqual(await ids({ alvo: 'equipe' }), [equipe]);
  assert.deepEqual(await ids({ alvo: COMERCIAL }), [equipe]);
  assert.deepEqual(await ids({}), [paraRenata, paraBeatriz, equipe]);
  assert.deepEqual(await ids(), [paraRenata, paraBeatriz, equipe]);
  assert.deepEqual(await ids({ max: 2 }), [paraRenata, paraBeatriz]);
  const [lido] = await c.ok(BEATRIZ, 'avisos.listar', { alvo: BEATRIZ, max: 1 });
  assert.deepEqual({ ...lido }, { id: paraBeatriz, autor_id: String(FINANCEIRO), autor_nome: 'Setor financeiro', alvo: String(BEATRIZ), texto: 'Parcela 2/4 do acordo do Marcos em atraso há 5 dias.', ativo: 1, criado_em: AGORA, alvo_nome: 'Dra. Beatriz Lopes' });
  assert.equal((await c.ok(DIRETOR, 'avisos.listar', { alvo: 'equipe' }))[0].alvo_nome, '', 'para a equipe, sem nome');

  // encerrar: some da lista; de novo é 409; o que não existe é 404
  assert.equal(await c.ok(COORD_ADM, 'avisos.encerrar', paraBeatriz), 'encerrado');
  assert.equal(c.linhas('avisos', 'id = ?', paraBeatriz)[0].ativo, 0);
  assert.deepEqual(c.auditoria('avisos.encerrar').map((l) => [l.alvo, l.quem_id, l.detalhe]), [[`aviso:${paraBeatriz}`, String(COORD_ADM), null]]);
  assert.deepEqual(await ids({ alvo: BEATRIZ }), [equipe]);
  assert.equal(await c.recusa(409, COORD_ADM, 'avisos.encerrar', paraBeatriz), 'Este aviso já foi encerrado.');
  for (const ruim of [999999, 'abc', 0, -1, null, [equipe]]) assert.equal(await c.recusa(404, COORD_ADM, 'avisos.encerrar', ruim), 'Aviso não encontrado.');
  assert.equal(await c.ok(COORD_ADM, 'avisos.encerrar', String(equipe)), 'encerrado');
  assert.deepEqual(await ids({}), [paraRenata]);
});

test('avisos: entrada inválida é 400 e não grava nada; o texto passa pelo leitor do domínio; cabem no tx de quem chama', async (t) => {
  const c = await cena(t);
  c.db.run("INSERT INTO colaboradores (bitrix_id, nome, perfil, ativo, criado_em, criado_por) VALUES ('950', 'Dra. Helena Prado', 'advogado', 0, ?, 'teste')", AGORA);
  const PARA = 'Para: escolha a equipe ou um colaborador ativo.';
  const bom = { alvo: 'equipe', texto: 'Plantão de sábado com a Dra. Renata.' };
  for (const alvo of [undefined, null, '', 'todos', 'Equipe', 'abc', -1, 0, 905.5, [BEATRIZ], { id: BEATRIZ }, 999999, 950]) {
    assert.equal(await c.recusa(400, DIRETOR, 'avisos.criar', { ...bom, alvo }), PARA, JSON.stringify(alvo));
  }
  for (const [texto, erro] of [[undefined, 'Aviso: preencha.'], ['', 'Aviso: preencha.'], ['   \n ', 'Aviso: preencha.'], ['\u200B\u2066\u2069\u202E\u3164\u2800', 'Aviso: preencha.'],
    ['x'.repeat(501), 'Aviso: no máximo 500 caracteres.'], [7, 'Aviso: texto inválido.'], [['aviso'], 'Aviso: texto inválido.']]) {
    assert.equal(await c.recusa(400, DIRETOR, 'avisos.criar', { ...bom, texto }), erro, JSON.stringify(texto));
  }
  for (const ruim of [undefined, 'equipe', [bom]]) await c.recusa(400, DIRETOR, 'avisos.criar', ruim);
  for (const ruim of [{ alvo: 'todos' }, { alvo: -1 }, 'equipe', [1]]) await c.recusa(400, DIRETOR, 'avisos.listar', ruim);
  t.mock.method(console, 'error', () => {});
  for (const ruim of [{ para: 'equipe' }, { alvo: 'equipe', ativos: true }, { max: 0 }, { max: 1001 }, { max: 'muitos' }]) await c.recusa(500, DIRETOR, 'avisos.listar', ruim);

  // no limite, passa; marca de direção e caractere de controle saem do texto
  assert.ok(await c.ok(DIRETOR, 'avisos.criar', { alvo: BEATRIZ, texto: 'x'.repeat(500) }));
  const id = await c.ok(DIRETOR, 'avisos.criar', { alvo: 'equipe', texto: 'Prazo \u202Eurgente\u202C no \u2066TJRS\u2069\u0007.' });
  assert.equal(c.linhas('avisos', 'id = ?', id)[0].texto, 'Prazo urgente no TJRS.');

  // síncronos: dentro do tx de quem chama, o aviso entra ou sai junto com o resto
  const ctx = { u: { id: String(COORD_ADM), nome: 'Patrícia Rocha', perfil: 'coord_adm' }, db: c.db, agora: () => AGORA,
    auditar: (acao, alvo, detalhe) => c.db.ins('auditoria', { quando: AGORA, quem_id: String(COORD_ADM), quem_nome: 'Patrícia Rocha', acao, alvo, detalhe: JSON.stringify(detalhe) }) };
  const antes = c.linhas('avisos').length;
  assert.throws(() => c.db.tx(() => { O.avisos.criar(ctx, { alvo: RENATA, texto: 'Aviso que não fica.' }); throw new Error('falhou depois do aviso'); }), /falhou depois do aviso/);
  assert.equal(c.linhas('avisos').length, antes, 'desfeito com o tx de quem chamou');
  assert.equal(c.auditoria('avisos.criar').filter((l) => l.detalhe.texto === 'Aviso que não fica.').length, 0);
  const [novo, encerrado] = c.db.tx(() => {
    const n = O.avisos.criar(ctx, { alvo: RENATA, texto: 'Parcela em atraso: avalie a execução do acordo.' });
    assert.equal(typeof n, 'number', 'devolve o id, não uma promessa');
    ctx.auditar('acordos.avisarAdvogada', 'fatura:1', { aviso: n });
    return [n, O.avisos.encerrar(ctx, id)];
  });
  assert.equal(encerrado, 'encerrado');
  assert.deepEqual((await c.ok(RENATA, 'avisos.listar', { alvo: RENATA })).map((a) => a.id), [novo]);
  assert.deepEqual(c.auditoria('acordos.avisarAdvogada').map((l) => l.detalhe), [{ aviso: novo }]);
});

// ================= Mensagem em branco não sai =================
// Textos sem nada para ler, montados pelo código de cada caractere: este arquivo não guarda caractere invisível nenhum.
const cp = (...codigos) => String.fromCodePoint(...codigos);
const LARGURA_ZERO = cp(0x200B);
const SEM_LEITURA = {
  'vazio': '',
  'só espaços': '     ',
  'quebras de linha e tabulação': ['', '\t', ' ', ''].join('\n'),
  'caracteres de controle': cp(0x00, 0x01, 0x07, 0x1B, 0x7F).repeat(3),
  'espaço de largura zero': LARGURA_ZERO.repeat(12),
  'junções de largura zero': cp(0x200C, 0x200D).repeat(8),
  'marcas de direção': cp(0x200E, 0x200F, 0x202A, 0x202E, 0x2066, 0x2069, 0x061C).repeat(3),
  'junção de palavras e marca de ordem de bytes': cp(0x2060, 0xFEFF).repeat(8),
  'hífen condicional': cp(0x00AD).repeat(12),
  'espaços exóticos': cp(0x00A0, 0x2003, 0x202F, 0x3000, 0x2028, 0x2029).repeat(3),
  'preenchimento coreano': cp(0x3164, 0x115F, 0x1160, 0xFFA0).repeat(4),
  'braile em branco': cp(0x2800).repeat(12),
  'seletores de variação': cp(0xFE0F, 0x034F, 0xE0101).repeat(6),
  'etiquetas invisíveis': cp(0xE0020, 0xE0041, 0xE007F).repeat(5),
  'tudo misturado': [' ', LARGURA_ZERO, '\n', cp(0x2060), ' ', cp(0x3164), '\t', cp(0xFEFF, 0x00AD, 0x2800), ' '].join('').repeat(3),
};

test('mensagem sem nada para ler não sai para a parceira: vazio, espaços, controle e caracteres invisíveis são recusados em diligências e chamados', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const sem = { casoId: caso.id, titulo: 'CRLV do veículo', pedido: 'Enviar o CRLV atualizado do veículo.', itens: ['CRLV'], vence: '2026-12-20', prazoFatal: '2026-12-28' };
  const aberta = await c.ok(BEATRIZ, 'diligencias.criar', sem), entregue = await c.ok(BEATRIZ, 'diligencias.criar', sem);
  await c.portal.maisPrazo(c.RM, aberta, 'Ana da Revisa', 'Preciso de mais 5 dias: o cliente está viajando.');
  await c.portal.ciencia(c.RM, entregue, 'Ana da Revisa', AGORA);
  await c.portal.anexarPrazo(c.RM, entregue, 1, 'crlv.pdf', PDF);
  await c.portal.entregar(c.RM, entregue);
  const chamado = (await chamadoDoPortal(c, caso)).id;

  for (const [nome, v] of Object.entries(SEM_LEITURA)) {
    const com = (operacao) => `${operacao} com ${nome}`;
    assert.equal(await c.recusa(400, BEATRIZ, 'diligencias.comentar', aberta, v), 'Mensagem: preencha.', com('comentar'));
    assert.equal(await c.recusa(400, BEATRIZ, 'diligencias.decidir', entregue, { decisao: 'recusar', orientacao: v }), 'Orientação: preencha.', com('recusar'));
    assert.equal(await c.recusa(400, BEATRIZ, 'diligencias.cancelar', aberta, { motivo: v }), 'Motivo: preencha.', com('cancelar'));
    // manter a data é negar o pedido de mais prazo: a explicação é obrigatória e tem de ter o que ler
    assert.match(await c.recusa(400, BEATRIZ, 'diligencias.prorrogar', aberta, { vence: '2026-12-20', resposta: v }), /^Resposta: explique à parceira/, com('prorrogar'));
    assert.equal(await c.recusa(400, BEATRIZ, 'diligencias.criar', { ...sem, titulo: v }), 'Título: preencha.', com('criar (título)'));
    assert.equal(await c.recusa(400, BEATRIZ, 'diligencias.criar', { ...sem, pedido: v }), 'Pedido: preencha.', com('criar (pedido)'));
    assert.equal(await c.recusa(400, BEATRIZ, 'diligencias.criar', { ...sem, itens: ['CRLV', v] }), 'Item: preencha.', com('criar (item)'));
    assert.equal(await c.recusa(400, COORD_ADM, 'chamados.responder', chamado, v), 'Resposta: preencha.', com('responder'));
    assert.equal(await c.recusa(400, COORD_ADM, 'chamados.cancelar', chamado, { motivo: v }), 'Motivo: preencha.', com('cancelar o chamado'));
  }

  // o que não se lê não conta para o mínimo: uma letra cercada de caracteres invisíveis continua sendo uma letra
  const enchimento = LARGURA_ZERO.repeat(20);
  assert.equal(await c.recusa(400, BEATRIZ, 'diligencias.comentar', aberta, `a${enchimento}`), 'Mensagem: escreva pelo menos 2 caracteres.');
  assert.equal(await c.recusa(400, BEATRIZ, 'diligencias.cancelar', aberta, { motivo: `cur${enchimento}to` }), 'Motivo: escreva pelo menos 10 caracteres.');
  assert.equal(await c.recusa(400, BEATRIZ, 'diligencias.decidir', entregue, { decisao: 'recusar', orientacao: `Refazer${cp(0x3164).repeat(9)}` }), 'Orientação: escreva pelo menos 10 caracteres.');
  assert.match(await c.recusa(400, BEATRIZ, 'diligencias.prorrogar', aberta, { vence: '2026-12-20', resposta: `Não dá.${enchimento}` }), /^Resposta: explique à parceira/);
  assert.equal(await c.recusa(400, COORD_ADM, 'chamados.responder', chamado, `x${cp(0x2060, 0xFEFF).repeat(4)}`), 'Resposta: escreva pelo menos 2 caracteres.');
  assert.equal(await c.recusa(400, COORD_ADM, 'chamados.cancelar', chamado, { motivo: `duplicado${cp(0x00AD).repeat(30)}` }), 'Motivo: escreva pelo menos 10 caracteres.');
  assert.deepEqual([c.comentariosDe(aberta), c.comentariosDe(entregue), c.comentariosDe(chamado).length], [[], [], 1], 'nada saiu: no chamado só há a mensagem da parceira');

  // texto opcional sem nada para ler é o mesmo que não escrever: a operação vale e nenhuma mensagem vazia sai
  assert.equal(await c.ok(BEATRIZ, 'diligencias.decidir', entregue, { decisao: 'validar', orientacao: enchimento }), 'Cumprido e baixado');
  assert.deepEqual(c.comentariosDe(entregue), [], 'validar sem nota legível não manda mensagem');
  assert.equal(c.linhas('eventos', "titulo = 'Diligência validada'")[0].texto, 'CRLV do veículo');
  assert.equal(await c.ok(BEATRIZ, 'diligencias.prorrogar', aberta, { vence: '2026-12-24', resposta: ` ${LARGURA_ZERO}${cp(0x2060)} ` }), '2026-12-24');
  assert.deepEqual(c.comentariosDe(aberta), [`${Portal.MARCA_DEXSATA} Novo vencimento: 24/12/2026.`]);

  // e o que se lê sai como foi escrito: acento, emoji e a junção que forma um emoji composto ficam
  const escrito = `Ok ${cp(0x1F44D)} — recebido; ${cp(0x1F469, 0x200D, 0x1F467)} já foram avisadas.`;
  await c.ok(BEATRIZ, 'diligencias.comentar', aberta, `  ${escrito}\n`);
  assert.equal(c.comentariosDe(aberta)[1], `${Portal.MARCA_DEXSATA} ${escrito}`);
  assert.equal(await c.ok(COORD_ADM, 'chamados.responder', chamado, cp(0x1F44D)), 'Respondido', 'um emoji sozinho se lê: vale como resposta');
  assert.deepEqual(await comoOPortalLe(c, aberta), [['dexsata', 'Novo vencimento: 24/12/2026.'], ['dexsata', escrito]]);
  assert.deepEqual((await c.portal.conversaChamado(c.RM, chamado)).map((m) => [m.de, m.texto]), [['parceira', 'O cliente pergunta quando sai a decisão da liminar.'], ['dexsata', cp(0x1F44D)]]);
  // nenhuma mensagem para a parceira, em negócio nenhum, ficou só com a marca
  for (const texto of [...c.f.comentarios.values()].map((x) => x.COMMENT).filter((x) => x.startsWith(Portal.MARCA_DEXSATA))) assert.match(texto.slice(Portal.MARCA_DEXSATA.length), /[\p{L}\p{N}\p{P}\p{S}]/u);
});

test('texto em branco também não entra no que é interno nem no que vai ao cliente pela conversa da IA', async (t) => {
  const c = await cena(t), caso = c.novoCaso(), prazo = c.novoPrazo(caso), invisivel = cp(0x200B, 0x2060, 0x3164).repeat(6);
  const consulta = await c.ok(BEATRIZ, 'consultas.abrir', { prazoId: prazo, assunto: 'Tese da capitalização de juros', texto: 'Recorro só desse ponto ou também da tarifa?' });
  const conversa = conversaDeIa(c, { caso_id: caso.id, estado: 'humano', assumida_por_id: String(BEATRIZ), assumida_por_nome: 'Dra. Beatriz Lopes', assumida_em: AGORA });
  const fatura = await c.ok(FINANCEIRO, 'faturas.criar', { empresaId: c.RM, tipo: 'Pacote mensal', titulo: 'Pacote mensal · dezembro', valor: 4500, vence: '2026-12-21', competencia: '2026-12' });
  const followup = await c.ok(COMERCIAL, 'followups.criar', { quando: '2026-12-12', oque: 'Ligar para o cliente' });

  assert.equal(await c.recusa(400, BEATRIZ, 'ia.responder', conversa, invisivel), 'Mensagem: preencha.');
  assert.equal(await c.recusa(400, COORD_TEC, 'consultas.responder', consulta, invisivel), 'Mensagem: preencha.');
  await c.recusa(400, BEATRIZ, 'consultas.abrir', { prazoId: prazo, assunto: invisivel, texto: 'Recorro só desse ponto ou também da tarifa?' });
  await c.recusa(400, COORD_TEC, 'revisao.pedirAjuste', prazo, { nota: invisivel });
  await c.recusa(400, FINANCEIRO, 'faturas.criar', { empresaId: c.RM, tipo: 'Pacote mensal', titulo: invisivel, valor: 4500, vence: '2026-12-21', competencia: '2026-12' });   // o título aparece no Portal
  await c.recusa(400, FINANCEIRO, 'faturas.cancelar', fatura, { motivo: invisivel });
  await c.recusa(400, FINANCEIRO, 'despesas.criar', { titulo: invisivel, valor: 100, vence: '2026-12-21', categoria: 'Outras' });
  await c.recusa(400, COMERCIAL, 'followups.cancelar', followup, { motivo: invisivel });
  // nota opcional em branco não vira nota
  assert.equal(await c.ok(COMERCIAL, 'followups.concluir', followup, { nota: invisivel }), 'feito');
  assert.deepEqual([c.linhas('followups', 'id = ?', followup)[0].detalhe, c.auditoria('followups.concluir')[0].detalhe], ['', {}]);
});

// ================= O que a parceira nunca vê =================
test('nota interna do CRM nunca aparece em conversa nenhuma do Portal — nem quando alguém digita a marca', async (t) => {
  const c = await cena(t), caso = c.novoCaso(), prazo = c.novoPrazo(caso);
  const diligencia = await c.ok(BEATRIZ, 'diligencias.criar', { casoId: caso.id, ...DILIGENCIA });
  const chamado = (await chamadoDoPortal(c, caso)).id;
  const marcada = `${Portal.MARCA_DEXSATA} segredo interno`;
  // operações cujo texto é interno e vai parar no histórico do caso (cópia no Bitrix24) ou na linha do tempo de um negócio
  await c.ok(BEATRIZ, 'revisao.enviar', prazo, { arquivo: { nome: 'peca.pdf', base64: PDF }, nota: marcada });
  await c.ok(COORD_TEC, 'revisao.pedirAjuste', prazo, { nota: `${marcada} — refazer o pedido` });
  const fatura = await c.ok(FINANCEIRO, 'faturas.criar', { casoId: caso.id, tipo: 'Orçamento', titulo: marcada, valor: 100, vence: '2026-12-30' });
  await c.ok(FINANCEIRO, 'faturas.cancelar', fatura, { motivo: `${marcada} cancelamento` });
  const avulsa = await c.ok(FINANCEIRO, 'faturas.criar', { empresaId: c.RM, titulo: 'Receita avulsa da parceira', valor: 100, vence: '2026-12-30' });
  await c.ok(FINANCEIRO, 'faturas.cancelar', avulsa, { motivo: `${marcada} cancelamento` });
  await c.ok(COORD_TEC, 'consultas.abrir', { casoId: caso.id, assunto: marcada, texto: `${marcada} texto da consulta` });
  await c.ok(DIRETOR, 'followups.criar', { casoId: caso.id, quando: HOJE, oque: marcada, detalhe: marcada });
  await c.ok(BEATRIZ, 'chamados.responder', chamado, 'Resposta de verdade ao chamado.');
  await c.ok(BEATRIZ, 'diligencias.comentar', diligencia, 'Mensagem de verdade na diligência.');
  c.f.comentario(caso.id, 'Anotação interna feita direto no Bitrix24.', { autorId: COORD_TEC });

  const noCaso = await c.portal.caso(c.RM, caso.id);
  assert.deepEqual(noCaso.observacoes, [], 'a conversa do caso só teria o que foi escrito PARA a parceira no caso');
  assert.deepEqual((await c.portal.conversaChamado(c.RM, chamado)).map((m) => m.texto), ['O cliente pergunta quando sai a decisão da liminar.', 'Resposta de verdade ao chamado.']);
  // nenhum comentário do caso começa com uma das marcas da conversa
  for (const texto of c.comentariosDe(caso.id)) assert.ok(!texto.startsWith(Portal.MARCA_DEXSATA) && !texto.startsWith(Portal.MARCA_PARCEIRA), texto);
  for (const id of [fatura, avulsa]) for (const texto of c.comentariosDe(id)) assert.ok(!texto.startsWith(Portal.MARCA_DEXSATA), texto);
  assert.ok(c.comentariosDe(caso.id).length >= 5, 'as cópias do histórico estão no caso, como notas internas');
});

test('motivo de cancelamento é interno: diligência e chamado cancelados avisam a parceira sem o motivo, que fica no histórico e na auditoria', async (t) => {
  const c = await cena(t), caso = c.novoCaso();
  const diligencia = await c.ok(BEATRIZ, 'diligencias.criar', { casoId: caso.id, ...DILIGENCIA });
  const chamado = (await chamadoDoPortal(c, caso)).id;
  const motivo = 'A parceira demora demais; o escritório vai buscar sozinho.';
  await c.ok(BEATRIZ, 'diligencias.cancelar', diligencia, { motivo });
  await c.ok(COORD_ADM, 'chamados.cancelar', chamado, { motivo });

  // nada do que a parceira pode ler traz o motivo: a linha do tempo dos dois negócios, a conversa do chamado e a do caso
  for (const id of [diligencia, chamado]) for (const texto of c.comentariosDe(id)) assert.ok(!texto.includes('demora demais'), texto);
  assert.deepEqual((await c.portal.conversaChamado(c.RM, chamado)).map((m) => [m.de, m.texto]),
    [['parceira', 'O cliente pergunta quando sai a decisão da liminar.'], ['dexsata', 'Chamado cancelado pela DEXSATA.']]);
  assert.deepEqual(c.comentariosDe(diligencia), [`${Portal.MARCA_DEXSATA} Diligência cancelada pela DEXSATA.`]);
  assert.deepEqual((await c.portal.caso(c.RM, caso.id)).observacoes, []);
  const [noPortal] = await c.portal.prazos(c.RM);
  assert.equal(noPortal.etapa, 'Cancelado');
  assert.ok(!JSON.stringify(noPortal).includes('demora demais'), 'a diligência, como o Portal a lê, não traz o motivo');
  // e quem é do escritório continua sabendo por quê
  assert.deepEqual(c.linhas('eventos', 'caso_id = ?', caso.id).filter((e) => /cancelad/.test(e.titulo)).map((e) => e.texto.includes(motivo)), [true, true]);
  assert.deepEqual([...c.auditoria('diligencias.cancelar'), ...c.auditoria('chamados.cancelar')].map((l) => l.detalhe.motivo), [motivo, motivo]);
});

// ================= Dados de exemplo =================
// Caminhos em que uma leitura devolveu undefined, número que não é número (NaN, infinito) ou texto que traz isso escrito.
function buracos(valor, caminho, saida = []) {
  if (valor === undefined) saida.push(`${caminho}: undefined`);
  else if (typeof valor === 'number') { if (!Number.isFinite(valor)) saida.push(`${caminho}: ${valor}`); }
  else if (typeof valor === 'string') { if (/\bundefined\b|\bNaN\b|Invalid Date|\[object Object\]/.test(valor)) saida.push(`${caminho}: ${JSON.stringify(valor.slice(0, 80))}`); }
  else if (Array.isArray(valor)) valor.forEach((v, i) => buracos(v, `${caminho}[${i}]`, saida));
  else if (valor && typeof valor === 'object') for (const [k, v] of Object.entries(valor)) buracos(v, `${caminho}.${k}`, saida);
  return saida;
}

test('dados de exemplo (a fábrica de verdade: os 384 negócios e o que as extensões somam): as leituras respondem a cada persona, sem campo undefined nem NaN', async (t) => {
  const capturado = {};
  const a = await montar({ modulos: [], relogio: () => new Date(AGORA), modulosExtras: { ops: (app) => { app.get('/api/ops/exemplo', { livre: true }, async (ctx) => { capturado.ctx = ctx; return { ok: true }; }); } } });
  t.after(() => a.fechar());
  // O ctx de verdade de cada persona no modo de exemplo: o Bitrix24 de mentira e o banco que crm/demo.js preencheu.
  const ctxDe = async (persona) => {
    const r = await a.get('/api/ops/exemplo', { usuario: DIRETOR, demo: true, persona });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    assert.deepEqual([capturado.ctx.u.demo, capturado.ctx.u.persona], [true, String(persona)]);
    return capturado.ctx;
  };
  const diretor = await ctxDe(DIRETOR), hoje = diretor.hoje(), V = Demo.VITRINE;
  const porFunil = Object.fromEntries(await Promise.all(['Indicações', 'Trabalhista', F.dilig, 'Publicações', F.chamados, F.faturas, F.despesas].map(async (funil) => [funil, await diretor.bx.negocios(funil)])));
  // As extensões dos módulos (crm/demo/<módulo>.js) podem somar negócios aos 384 do núcleo do exemplo.
  const negocios = Object.values(porFunil).reduce((n, l) => n + l.length, 0);
  assert.ok(negocios >= 384, `o exemplo inteiro: ${negocios} negócios`);

  // Fatura e despesa não têm leitura em operacoes.js: lê-se como a tela lê, com o mapeamento de casos.js.
  async function faturasLidas(ctx) {
    ctx.exige('faturas', 'ver');
    const negocios = await ctx.bx.negocios(F.faturas), c = await Casos.contexto(ctx, negocios), aviso = Number(Servicos.param(ctx, 'fatura_aviso_dias'));
    return negocios.map((d) => { const f = Casos.fatura(c, d); return { ...f, situacao: O.faturas.situacao(f, hoje, aviso), encargos: O.faturas.encargos(ctx, f, hoje) }; });
  }
  async function despesasLidas(ctx) {
    ctx.exige('dre', 'ver');
    const negocios = await ctx.bx.negocios(F.despesas), c = await Casos.contexto(ctx, negocios);
    return negocios.map((d) => Casos.despesa(c, d));
  }
  // Cada lista e, onde há, a leitura de cada item dela (o que a tela abre ao clicar).
  const LEITURAS = {
    diligencias: async (ctx) => { const lista = await O.diligencias.listar(ctx, {}); return { lista, abertas: await Promise.all(lista.map((x) => O.diligencias.obter(ctx, x.id))) }; },
    chamados: async (ctx) => { const lista = await O.chamados.listar(ctx, {}); return { lista, abertos: await Promise.all(lista.map((x) => O.chamados.obter(ctx, x.id))) }; },
    consultas: (ctx) => ({ lista: O.consultas.listar(ctx, {}) }),
    followups: (ctx) => ({ lista: O.followups.listar(ctx, {}) }),
    ia: (ctx) => { const lista = O.ia.listar(ctx, {}); return { lista, abertas: lista.map((x) => O.ia.conversa(ctx, x.id)) }; },
    faturas: async (ctx) => ({ lista: await faturasLidas(ctx) }),
    despesas: async (ctx) => ({ lista: await despesasLidas(ctx) }),
  };
  // Quem o perfil deixa de fora de cada leitura (403, como na tabela de permissões); para os outros, a leitura tem de responder.
  const FORA = {
    diligencias: ['financeiro', 'comercial'], chamados: ['comercial'], consultas: ['coord_adm', 'financeiro', 'comercial'], followups: ['financeiro'],
    ia: ['financeiro'], faturas: ['coord_tecnico', 'advogado', 'comercial'], despesas: ['coord_tecnico', 'coord_adm', 'advogado', 'comercial'],
  };
  const lido = {};
  for (const p of Demo.PERSONAS) {
    const ctx = await ctxDe(p.id);
    lido[p.id] = {};
    for (const [nome, ler] of Object.entries(LEITURAS)) {
      let r;
      try { r = await ler(ctx); } catch (e) {
        assert.ok(e && e.status === 403 && FORA[nome].includes(p.perfil), `${nome} como ${p.nome} (${p.perfil}) lançou: ${(e && e.stack) || e}`);
        continue;
      }
      assert.ok(!FORA[nome].includes(p.perfil), `${nome} como ${p.nome} (${p.perfil}) deveria ser recusada`);
      assert.deepEqual(buracos(r, `${nome} como ${p.nome}`).slice(0, 10), []);
      lido[p.id][nome] = r.lista;
    }
  }

  // A coordenação e a diretoria veem tudo, com os itens que o documento mostra abertos.
  const todos = lido[DIRETOR], ids = (l) => l.map((x) => x.id).sort((x, y) => x - y);
  for (const p of [COORD_TEC, COORD_ADM]) for (const nome of ['diligencias', 'chamados', 'ia']) assert.deepEqual(ids(lido[p][nome]), ids(todos[nome]), `${nome} como ${p}`);
  assert.equal(todos.diligencias.length, porFunil[F.dilig].length);
  assert.equal(todos.chamados.length, porFunil[F.chamados].length);
  assert.ok(todos.diligencias.some((x) => x.id === V.diligenciaId) && todos.chamados.some((x) => x.id === V.chamadoId), 'a diligência e o chamado da vitrine');
  assert.ok(todos.consultas.some((x) => x.id === V.consultaId && x.status === 'aguardando') && todos.consultas.every((x) => x.mensagens.length >= 1), 'consultas com as mensagens');
  assert.ok(todos.followups.length >= 19, `follow-ups: ${todos.followups.length}`);
  assert.deepEqual(ids(lido[COORD_TEC].followups), ids(todos.followups));
  assert.ok([V.conversaId, V.conversaTrabId, V.conversaHumanoId].every((id) => todos.ia.some((x) => x.id === id)), 'as conversas da vitrine');
  // Todas as faturas e despesas mapeadas, com as seis situações; sem multa e juros em Parâmetros (como no exemplo), sem encargos.
  assert.deepEqual([todos.faturas.length, todos.despesas.length], [porFunil[F.faturas].length, porFunil[F.despesas].length]);
  assert.deepEqual([...new Set(todos.faturas.map((x) => x.situacao))].sort(), ['a_vencer', 'aguardando_repasse', 'cancelada', 'paga', 'vence_em_breve', 'vencida']);
  assert.equal(todos.faturas.find((x) => x.id === V.faturaVencidaId).situacao, 'vencida');
  assert.ok(todos.faturas.every((x) => x.encargos === null));
  assert.deepEqual(ids(lido[FINANCEIRO].faturas), ids(todos.faturas));

  // "Os próprios": advogado só com os casos, as consultas e a agenda dele; financeiro só nos chamados do financeiro.
  const casoBruto = (id) => porFunil['Indicações'].find((d) => Number(d.ID) === Number(id));
  for (const p of Demo.PERSONAS.filter((x) => x.perfil === 'advogado')) {
    const meu = lido[p.id];
    for (const x of meu.diligencias) assert.equal(casoBruto(x.caso.id)[dx('ADVOGADO')], p.id, `diligência ${x.id} para ${p.nome}`);
    for (const x of meu.chamados) assert.equal(casoBruto(x.casoId)[dx('ADVOGADO')], p.id, `chamado ${x.id} para ${p.nome}`);
    assert.ok(meu.consultas.every((x) => x.autor_id === p.id) && meu.followups.every((x) => x.responsavel_id === p.id), `consultas e follow-ups de ${p.nome}`);
  }
  assert.ok(lido[BEATRIZ].diligencias.some((x) => x.id === V.diligenciaEntregueId), 'a diligência entregue chega à Dra. Beatriz');
  assert.ok(lido[FINANCEIRO].chamados.length >= 1 && lido[FINANCEIRO].chamados.every((x) => x.destino === 'Financeiro'), 'o financeiro só com os chamados do financeiro');
  // IA: cada conversa de advogado e comercial tem no banco o vínculo que a torna dele; as da vitrine chegam a quem cuida do caso.
  for (const p of Demo.PERSONAS.filter((x) => x.perfil === 'advogado' || x.perfil === 'comercial')) {
    for (const k of lido[p.id].ia) {
      const ligada = k.assumida_por_id === p.id || !!diretor.db.get('SELECT 1 AS ok FROM prazos WHERE caso_id = ? AND advogado_id = ?', k.caso_id, p.id)
        || (k.ia === 'fernanda' && !!diretor.db.get('SELECT 1 AS ok FROM followups WHERE caso_id = ? AND responsavel_id = ?', k.caso_id, p.id));
      assert.ok(ligada, `conversa ${k.id} para ${p.nome}`);
    }
  }
  assert.ok(lido[BEATRIZ].ia.some((k) => k.id === V.conversaId), 'a conversa da página 13 chega à Dra. Beatriz');
  assert.ok(lido[RENATA].ia.some((k) => k.id === V.conversaTrabId), 'a conversa da página 19 chega à Dra. Renata (pelo follow-up da pasta)');
  assert.ok(lido[COMERCIAL].ia.some((k) => k.id === V.conversaHumanoId), 'o lead que pediu uma pessoa chega à comercial');

  // Com multa e juros definidos, os encargos saem em todas as faturas: só a vencida paga, e paga por dia de atraso.
  diretor.db.run("INSERT OR REPLACE INTO config (k, v) VALUES ('multa_pct', '2'), ('juros_dia_pct', '0.033')");
  const comEncargos = (await LEITURAS.faturas(await ctxDe(FINANCEIRO))).lista;
  assert.deepEqual(buracos(comEncargos, 'faturas com encargos').slice(0, 10), []);
  for (const x of comEncargos) {
    const e = x.encargos;
    assert.ok(e && (x.situacao === 'vencida' ? e.dias > 0 && e.multa > 0 && e.juros > 0 && e.total > x.valor : e.dias === 0 && e.multa === 0 && e.juros === 0 && e.total === x.valor), `encargos da fatura ${x.id} (${x.situacao}): ${JSON.stringify(e)}`);
  }
  assert.equal(comEncargos.find((x) => x.id === V.faturaVencidaId).encargos.dias, 13, 'a fatura da Crédito Justo vencida há 13 dias');
});
