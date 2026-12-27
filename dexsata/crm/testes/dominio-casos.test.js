'use strict';
// Casos do domínio (crm/dominio/casos.js): mapeadores com negócios completos e quase vazios; lista e leitura com permissão
// (o filtro do dono não cai); e as transições das duas tabelas da seção 4 do contrato — caminho feliz conferido no registro
// bruto do Bitrix24 de mentira, cada recusa (perfil, dono, etapa, dados) sem gravar nada, e falha do Bitrix24 no meio.
// Onde a parceira lê o resultado, o cliente do Portal (portal/bitrix.js) roda aqui sobre o MESMO Bitrix24 de mentira.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const Falso = require('../bitrix-falso');
const Portal = require('../../portal/bitrix');
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');
const CAMPOS = require('../../bitrix/campos.json');
const ETAPAS = require('../../bitrix/etapas.json');
const B = require('../dominio/base');
const C = require('../dominio/casos');

const dx = B.dx;
const AGORA = '2026-12-14T15:00:00.000Z';        // segunda-feira, 12h em Brasília
const HOJE = '2026-12-14';
const DIRETOR = 901, COORD_TEC = 902, COORD_ADM = 903, FINANCEIRO = 904, BEATRIZ = 905, COMERCIAL = 906, RENATA = 907, SEM_PERFIL = 999;
const TABELAS = ['auditoria', 'eventos', 'prazos'];
const CNJ = '0001234-47.2026.8.21.0001';
const MUDOU = 'Este caso já mudou de etapa. Atualize a tela.';
const dataUf = (dia) => `${dia}T03:00:00+03:00`;                                                                   // como o Bitrix24 devolve um campo de data
const instanteUf = (iso) => `${new Date(Date.parse(iso) + 10800000).toISOString().slice(0, 19)}+03:00`;            // e um de data e hora
const texto = (n, letra = 'x') => letra.repeat(n);

// ---------- a tabela da seção 4 do contrato, copiada à mão: é contra ela que o código é conferido ----------
const ADV = 'advogado_do_caso';
const TEC = [ADV, 'coord_tecnico', 'diretor'], GES = ['diretor', 'coord_tecnico'], ANU = ['diretor', 'coord_adm', 'coord_tecnico'], COM = ['comercial', 'coord_tecnico', 'diretor'];
const ATIVAS = ['Protocolada · processo ativo', 'Em defesa · processo ativo'];
const CONTRATO = {
  'Indicações': {
    'anuencia-sim': { de: ['Aguardando anuência do cliente', 'Cliente respondeu NÃO'], quem: ANU },
    'anuencia-nao': { de: ['Aguardando anuência do cliente'], quem: ANU },
    cancelar: { de: ['Aguardando anuência do cliente', 'Cliente respondeu NÃO'], quem: GES },
    'desfazer-anuencia': { de: ['Aguardando precificação', 'Aguardando distribuição'], quem: GES },
    precificar: { de: ['Aguardando precificação'], quem: GES },
    'corrigir-orcamento': { de: ['Orçamento para aprovar'], quem: GES },
    'recuperar-orcamento': { de: ['Orçamento recusado'], quem: COM },
    distribuir: { de: ['Aguardando distribuição'], quem: GES },
    'aceitar-pasta': { de: ['Com o advogado · conferência'], quem: TEC },
    'devolver-pasta': { de: ['Com o advogado · conferência'], quem: TEC },
    reprovar: { de: ['Com o advogado · conferência', 'Aguardando distribuição'], quem: TEC },
    protocolar: { de: ['Aprovada · em elaboração'], quem: TEC },
    movimentar: { de: ATIVAS, quem: TEC },
    encerrar: { de: ATIVAS, quem: TEC },
    'corrigir-processo': { de: ATIVAS, quem: TEC },
    'reabrir-caso': { de: ['Encerrada com êxito', 'Encerrada sem êxito', 'Reprovada'], quem: ['diretor'] },
    redistribuir: { de: ['Com o advogado · conferência', 'Aprovada · em elaboração', ...ATIVAS], quem: GES },
  },
  'Trabalhista': {
    qualificar: { de: ['Novo lead'], quem: COM },
    'enviar-contrato': { de: ['Em qualificação'], quem: COM },
    'contrato-assinado': { de: ['Contrato enviado'], quem: COM },
    'pedir-documentos': { de: ['Assinado · reunião'], quem: COM },
    'enviar-pasta': { de: ['Documentos pendentes', 'Assinado · reunião'], quem: COM },
    'devolver-comercial': { de: ['Pasta com a advogada'], quem: TEC },
    'conferir-iniciar': { de: ['Pasta com a advogada'], quem: TEC },
    protocolar: { de: ['Pasta com a advogada'], quem: TEC },
    movimentar: { de: ['Protocolada · processo ativo'], quem: TEC },
    desqualificar: { de: ['Novo lead', 'Em qualificação', 'Contrato enviado', 'Assinado · reunião', 'Documentos pendentes'], quem: ['comercial', 'advogado', 'coord_tecnico', 'diretor'] },
    'reabrir-lead': { de: ['Desqualificado'], quem: ['advogado', 'coord_tecnico', 'diretor'] },
    encerrar: { de: ['Protocolada · processo ativo'], quem: TEC },
  },
};
const COM_ORCAMENTO = ['Revisão de imóveis', 'Agronegócio', 'Exibição de documentos', 'Defesa da empresa'];
const USUARIO_DO_PERFIL = { diretor: DIRETOR, coord_tecnico: COORD_TEC, coord_adm: COORD_ADM, financeiro: FINANCEIRO, comercial: COMERCIAL };

// Checklist trabalhista sem pendência, na forma em que o Portal grava: parte enviada com arquivo, parte "não se aplica" com justificativa.
const checklistDe = (tipo, pendentes = []) => JSON.stringify(Object.fromEntries(R.checklist(tipo).filter((i) => !pendentes.includes(i.item)).map((i, n) => [i.item,
  n % 3 === 0 ? { situacao: 'nao_aplica', arquivos: [], justificativa: 'O cliente não tem este documento.' }
    : { situacao: 'enviado', arquivos: [{ id: 4000 + n, nome: `${i.item}.pdf`, tamanho: 1000 + n, em: AGORA }], justificativa: '' }])));

// Cala o console.error enquanto roda o que se espera que registre erro, e devolve as linhas para o teste conferir.
async function calado(fazer) {
  const original = console.error, linhas = [];
  console.error = (...a) => { linhas.push(a.map(String).join(' ')); };
  try { return { r: await fazer(), linhas }; } finally { console.error = original; }
}
// Troca uma função de um serviço vizinho só enquanto `fazer` roda: é como se vê o que casos.js faz quando o vizinho falha.
async function comTroca(alvo, nome, substituta, fazer) {
  const original = alvo[nome];
  assert.equal(typeof original, 'function', `teste: ${nome} não é uma função do serviço`);
  alvo[nome] = typeof substituta === 'function' ? (...a) => substituta(original, ...a) : substituta;
  try { return await fazer(); } finally { alvo[nome] = original; }
}
// Nenhuma folha null nem undefined: é o que o cabeçalho de casos.js promete às telas.
function semNulos(v, onde) {
  if (Array.isArray(v)) return v.forEach((x, i) => semNulos(x, `${onde}[${i}]`));
  if (v && typeof v === 'object') return Object.entries(v).forEach(([k, x]) => semNulos(x, `${onde}.${k}`));
  return assert.ok(['string', 'number', 'boolean'].includes(typeof v) && !Number.isNaN(v), `${onde} veio ${v === null ? 'null' : typeof v}`);
}

async function mapear(ctx, { funil, mapeador, um }) {
  const bx = ctx.bx;
  const brutos = um ? [await bx.negocio(um, funil)] : await bx.negocios(funil, {}, { ordem: { ID: 'ASC' } });
  const ligados = [...new Set(brutos.map((d) => Number(d[dx('CASO')]) || 0).filter(Boolean))];
  const casos = (await Promise.all(['Indicações', 'Trabalhista'].map((f) => bx.negocios(f, { ID: ligados })))).flat();
  const c = await C.contexto(ctx, [...brutos, ...casos]);
  return brutos.map((d) => C[mapeador](c, d));
}

// Sobe o CRM com um módulo de teste que chama o domínio com o ctx de verdade (identidade, perfil, relógio).
async function cena(t, { agora = AGORA } = {}) {
  const a = await montar({
    relogio: () => new Date(agora), modulos: [],
    modulosExtras: {
      tcasos: (app) => {
        app.post('/api/tcasos/chamar', { livre: true }, async (ctx) => {
          const { funcao, args = [] } = ctx.corpo;
          if (funcao === 'casos') return { r: await C.casos(ctx, ...args) };
          if (funcao === 'casoPorId') { const { d, caso } = await C.casoPorId(ctx, ...args); return { r: { caso, etapaBruta: d.STAGE_ID, acoes: C.acoesPossiveis(ctx, caso) } }; }
          if (funcao === 'transicao') return { r: await C.transicao(ctx, ...args) };
          if (funcao === 'mapear') return { r: await mapear(ctx, ...args) };
          if (funcao === 'definirParam') { await require('../dominio/servicos').definirParam(ctx, ...args); return { r: null }; }
          if (funcao === 'historico') return { r: await require('../dominio/servicos').historico.doCaso(ctx, ...args) };
          throw new Error(`teste: função desconhecida (${funcao})`);
        });
      },
    },
  });
  t.after(() => a.fechar());
  const f = a.f, RM = a.empresas['Revisa Mais Consultoria'], CJ = a.empresas['Crédito Justo Assessoria'];

  const chamar = (usuario, funcao, ...args) => a.post('/api/tcasos/chamar', { funcao, args }, { usuario });
  async function ok(usuario, funcao, ...args) {
    const r = await chamar(usuario, funcao, ...args);
    assert.equal(r.status, 200, `${funcao} ${JSON.stringify(args).slice(0, 200)} como ${usuario}: ${JSON.stringify(r.corpo)}`);
    return r.corpo.r;
  }
  const foto = () => JSON.stringify({
    negocios: [...f.negocios.values()], comentarios: [...f.comentarios.values()], tarefas: [...f.tarefas.values()],
    banco: TABELAS.map((n) => a.db.all(`SELECT * FROM ${n} ORDER BY 1`)),
  });
  // A chamada tem de ser recusada com o status esperado e não deixar rastro nenhum: nem no Bitrix24, nem no banco.
  async function recusa(status, usuario, funcao, ...args) {
    const antes = foto(), r = await chamar(usuario, funcao, ...args);
    assert.equal(r.status, status, `${funcao} ${JSON.stringify(args).slice(0, 200)} como ${usuario}: ${JSON.stringify(r.corpo)}`);
    assert.equal(foto(), antes, `${funcao} ${JSON.stringify(args).slice(0, 200)} foi recusada, mas gravou alguma coisa`);
    return r.corpo.erro;
  }

  let seq = 0;
  // Caso com cliente e número. No funil Indicações nasce com a parceira; `empresa: 0` é cadastro manual, `cliente: ''` é defesa sem cliente.
  function novoCaso({ funil = 'Indicações', etapa, empresa = RM, cliente = 'Marcos Vieira Teles', advogado, comercial, ...campos } = {}) {
    const n = ++seq, trab = funil === 'Trabalhista';
    const contato = cliente ? f.contato({ nome: cliente, cpf: String(10000000000 + n), telefone: `5199999${1000 + n}`, email: `cliente${n}@exemplo.test` }) : 0;
    return f.novo(funil, etapa || (trab ? 'Novo lead' : 'Aguardando distribuição'), {
      TITLE: `${cliente || 'Defesa'} — caso ${n}`, NUMERO: `${trab ? 'TRB' : 'SOL'}-2026-${String(n).padStart(4, '0')}`, TESE: trab ? 'Trabalhista' : 'Revisão de veículos',
      ...(contato ? { CONTACT_ID: contato } : {}), ...(empresa && !trab ? { COMPANY_ID: empresa } : {}),
      ...(advogado ? { ADVOGADO: String(advogado), ASSIGNED_BY_ID: advogado } : {}), ...(comercial ? { COMERCIAL: String(comercial) } : {}), ...campos,
    });
  }
  const novoPrazo = (casoId, extra = {}) => a.db.ins('prazos', {
    caso_id: casoId, funil: 'Indicações', cliente: 'Marcos Vieira Teles', tipo: 'Réplica', nivel: 'N2', prioridade: 'P2', auto: 0, advogado_id: String(BEATRIZ), advogado_nome: 'Dra. Beatriz Lopes',
    inicio: HOJE, data_interna: '2026-12-18', data_fatal: '2026-12-22', status: 'aberto', criado_em: AGORA, ...extra,
  });

  const bruto = (id) => f.negocios.get(id);
  const campo = (id, codigo) => bruto(id)[dx(codigo)];
  const naEtapa = (id, funil, nome) => assert.equal(bruto(id).STAGE_ID, f.etapa(funil, nome), `o negócio ${id} deveria estar em "${nome}"`);
  const chamadasDe = (metodo) => f.chamadas.filter((x) => x.metodo === metodo);
  const comentariosDe = (id) => [...f.comentarios.values()].filter((x) => Number(x.ENTITY_ID) === Number(id)).map((x) => x.COMMENT);
  const paraParceira = (id) => comentariosDe(id).filter((x) => x.startsWith(B.MARCA_DEXSATA));
  const eventos = (id) => a.db.all('SELECT * FROM eventos WHERE caso_id = ? ORDER BY id', id);
  const prazosDe = (id) => a.db.all('SELECT * FROM prazos WHERE caso_id = ? ORDER BY id', id);
  const auditoria = (acao, id) => a.db.all('SELECT * FROM auditoria WHERE acao = ? AND alvo = ? ORDER BY id', acao, `caso:${id}`).map((l) => ({ ...l, detalhe: JSON.parse(l.detalhe || 'null') }));
  function evento(id, titulo) {
    const e = eventos(id).filter((x) => x.titulo === titulo).pop();
    assert.ok(e, `faltou no histórico do caso ${id} o evento "${titulo}" (há: ${eventos(id).map((x) => x.titulo).join(' | ') || 'nenhum'})`);
    return e;
  }

  // Caminho feliz de uma transição: resposta, etapa no registro bruto, etapa e campos numa atualização só, e auditoria.
  // Devolve os campos da atualização que foi ao Bitrix24 e a linha de auditoria.
  async function transita(usuario, id, acao, dados, etapa, { funil = 'Indicações' } = {}) {
    const origem = bruto(id).STAGE_ID;
    f.chamadas.length = 0;
    assert.deepEqual(await ok(usuario, 'transicao', id, acao, dados), { etapa }, `${acao}: resposta`);
    naEtapa(id, funil, etapa);
    const atualizacoes = chamadasDe('crm.deal.update').filter((x) => Number(x.params.id) === id);
    // Histórico, mensagem, prazo e tarefa-espelho vêm depois e não tocam o negócio: a transição é uma atualização só.
    assert.equal(atualizacoes.length, 1, `${acao}: etapa e campos têm de ir numa atualização só`);
    const campos = atualizacoes[0].params.fields;
    if (f.etapa(funil, etapa) !== origem) assert.equal(campos.STAGE_ID, f.etapa(funil, etapa), `${acao}: a etapa vai na mesma atualização dos campos`);
    else assert.ok(!Object.hasOwn(campos, 'STAGE_ID'), `${acao}: sem mudança de etapa, a etapa não é regravada`);
    const auditada = auditoria(`casos.${acao}`, id).pop();
    assert.ok(auditada, `${acao}: faltou a auditoria`);
    assert.equal(auditada.quem_id, String(usuario));
    assert.equal(auditada.detalhe.para, etapa);
    return { campos, auditada };
  }

  return {
    a, f, db: a.db, RM, CJ, chamar, ok, recusa, foto, novoCaso, novoPrazo, bruto, campo, naEtapa, chamadasDe, comentariosDe, paraParceira, eventos, prazosDe, auditoria, evento, transita,
    portal: Portal.criar(Falso.BASE, f.buscar),
    param: (chave, valor) => ok(DIRETOR, 'definirParam', chave, valor),
  };
}

// ================= a tabela e o que o módulo exporta =================
test('casos.js exporta o que o contrato lista, e TRANSICOES é a tabela da seção 4', () => {
  for (const nome of ['contexto', 'caso', 'checklist', 'diligencia', 'publicacao', 'chamado', 'fatura', 'despesa', 'casos', 'casoPorId', 'transicao', 'acoesPossiveis']) {
    assert.equal(typeof C[nome], 'function', `falta a função ${nome}`);
  }
  assert.deepEqual(Object.keys(C.TRANSICOES), ['Indicações', 'Trabalhista']);
  for (const [funil, tabela] of Object.entries(CONTRATO)) {
    assert.deepEqual(Object.keys(C.TRANSICOES[funil]), Object.keys(tabela), `ações do funil ${funil}, na ordem da tabela`);
    const etapas = ETAPAS[funil].map((e) => e.nome);
    for (const [acao, linha] of Object.entries(tabela)) {
      const regra = C.TRANSICOES[funil][acao];
      assert.deepEqual([...regra.de].sort(), [...linha.de].sort(), `${funil} · ${acao}: etapas de origem`);
      assert.deepEqual([...regra.quem].sort(), [...linha.quem].sort(), `${funil} · ${acao}: quem pode`);
      // toda etapa citada existe de verdade no funil
      const destinos = regra.para === null ? [] : typeof regra.para === 'string' ? [regra.para] : regra.para.map((o) => o.etapa);
      for (const nome of [...regra.de, ...destinos]) assert.ok(etapas.includes(nome), `${funil} · ${acao}: a etapa "${nome}" não existe no Bitrix24`);
      assert.equal(typeof regra.dados, 'object', `${funil} · ${acao}: faltou descrever os dados`);
    }
  }
  assert.ok(Object.isFrozen(C.TRANSICOES) && Object.isFrozen(C.TRANSICOES['Indicações'].distribuir.de), 'a tabela é só de leitura');
  assert.deepEqual([...C.COM_ORCAMENTO], COM_ORCAMENTO);
  assert.deepEqual([...C.COM_ORCAMENTO], Portal.criar(Falso.BASE, async () => { throw new Error('sem rede'); }).COM_ORCAMENTO, 'a mesma lista do Portal');
});

test('crm/dominio.js junta os arquivos do domínio sem um nome atropelar o outro', () => {
  const D = require('../dominio');
  const partes = { base: B, servicos: require('../dominio/servicos'), casos: C, operacoes: require('../dominio/operacoes') };
  const dono = new Map();
  for (const [arquivo, parte] of Object.entries(partes)) {
    for (const nome of Object.keys(parte)) {
      assert.ok(!dono.has(nome), `"${nome}" é exportado por ${dono.get(nome)}.js e por ${arquivo}.js`);
      dono.set(nome, arquivo);
      assert.equal(D[nome], parte[nome], `D.${nome} tem de ser o de ${arquivo}.js`);
    }
  }
  for (const nome of ['Erro', 'dx', 'caso', 'casos', 'casoPorId', 'transicao', 'acoesPossiveis', 'TRANSICOES', 'prazos', 'historico', 'param', 'diligencias', 'faturas']) assert.ok(D[nome], `falta D.${nome}`);
});

// ================= mapeadores =================
const CHAVES_DO_CASO = ['id', 'funil', 'numero', 'titulo', 'tese', 'defesa', 'trabalhista', 'origem', 'etapa', 'etapaTipo', 'movidoEm', 'urgente', 'resumo',
  'empresaId', 'empresa', 'contatoId', 'cliente', 'cpf', 'cpfMascarado', 'telefone', 'email', 'advogadoId', 'advogado', 'comercialId', 'comercial',
  'criadoEm', 'enviadoEm', 'enviadoPor', 'anuencia', 'distribuidoEm', 'aceiteEm', 'limiteProtocolo', 'protocoladoEm',
  'processo', 'tribunal', 'parteContraria', 'fase', 'faseDetalhe', 'faseEm', 'ultimaMovimentacao', 'valorCausa', 'resultado', 'motivoEncerramento',
  'orcamento', 'defesaDados', 'trab', 'docs', 'pastaId'];
const DEFESA_VAZIA = { contra: '', autor: '', tipoAcao: '', arEm: '', prazoDefesa: '', audiencia: false, audienciaEm: '' };
const TRAB_VAZIO = { campanha: '', pedidos: [], vinculo: '', periodo: '', reclamada: '', contratoEnviadoEm: '', contratoAssinadoEm: '', reuniaoEm: '', motivoDesq: '', acordo: { valor: 0, parcelas: 0, perc: 0 } };

test('caso: negócio completo do funil Indicações sai exatamente no formato da seção 5, com os nomes do Portal', async (t) => {
  const c = await cena(t), f = c.f;
  const contato = f.contato({ nome: 'Marcos Vieira Teles', cpf: '529.982.247-25', telefone: '(51) 99999-0001', email: 'marcos@exemplo.test' });
  const pasta = f.pasta(f.pasta(IDS.drive.Clientes, '52998224725 - Marcos Vieira Teles'), 'SOL-2026-0007');
  const guardado = { procuracao: { situacao: 'enviado', arquivos: [{ id: 91, nome: 'procuracao.pdf', tamanho: 2048, em: '2026-12-01T13:01:00.000Z' }], justificativa: '' },
    veiculo: { situacao: 'nao_aplica', arquivos: [], justificativa: 'Contrato sem garantia veicular.' } };
  const id = f.novo('Indicações', 'Protocolada · processo ativo', {
    TITLE: 'Marcos Vieira Teles — revisão de veículo', COMPANY_ID: c.RM, CONTACT_ID: contato, DATE_CREATE: '2026-12-01T13:00:00Z', NUMERO: 'SOL-2026-0007',
    TESE: 'Revisão de veículos', ORIGEM: 'Indicação', URGENTE: true, RESUMO: 'Financiamento com juros acima da média do mercado.', ADVOGADO: '905', COMERCIAL: '906',
    ENVPOR: 'Ana da Revisa', ENVEM: '2026-12-01T13:05:00Z', ANURESP: 'SIM', ANUEM: '2026-12-02T14:00:00Z', MSG1EM: '2026-12-01T13:06:00Z', LEMBRETES: 2,
    DISTEM: '2026-12-03T12:00:00Z', ACEITEEM: '2026-12-03T18:30:00Z', LIMPROT: '2026-12-10', PROTEM: '2026-12-09T20:00:00Z',
    PROCESSO: CNJ, TRIBUNAL: 'TJRS — 3ª Vara Cível de Porto Alegre', PARTECONT: 'Banco Exemplo S.A.', FASE: 'Citação', FASEDET: 'Aguardando o retorno do AR',
    FASEEM: '2026-12-11T15:00:00Z', ULTMOVEM: '2026-12-11', VLCAUSA: 48250.9, RESULTADO: 'Em curso', ORCVALOR: 2500, ORCSIT: 'Aprovado', ORCEM: '2026-12-02T15:00:00Z',
    PASTA: pasta, CHECKLIST: JSON.stringify(guardado), MOVED_TIME: '2026-12-09T20:01:00Z',
  });
  const esperado = {
    id, funil: 'Indicações', numero: 'SOL-2026-0007', titulo: 'Marcos Vieira Teles — revisão de veículo', tese: 'Revisão de veículos', defesa: false, trabalhista: false,
    origem: 'Indicação', etapa: 'Protocolada · processo ativo', etapaTipo: 'A', movidoEm: '2026-12-09T20:01:00.000Z', urgente: true, resumo: 'Financiamento com juros acima da média do mercado.',
    empresaId: c.RM, empresa: 'Revisa Mais Consultoria', contatoId: contato, cliente: 'Marcos Vieira Teles', cpf: '52998224725', cpfMascarado: '***.982.247-**',
    telefone: '51999990001', email: 'marcos@exemplo.test', advogadoId: '905', advogado: 'Dra. Beatriz Lopes', comercialId: '906', comercial: 'Lúcia Andrade',
    criadoEm: '2026-12-01T13:00:00.000Z', enviadoEm: '2026-12-01T13:05:00.000Z', enviadoPor: 'Ana da Revisa',
    anuencia: { resposta: 'SIM', em: '2026-12-02T14:00:00.000Z', msg1Em: '2026-12-01T13:06:00.000Z', lembretes: 2 },
    distribuidoEm: '2026-12-03T12:00:00.000Z', aceiteEm: '2026-12-03T18:30:00.000Z', limiteProtocolo: '2026-12-10', protocoladoEm: '2026-12-09T20:00:00.000Z',
    processo: CNJ, tribunal: 'TJRS — 3ª Vara Cível de Porto Alegre', parteContraria: 'Banco Exemplo S.A.', fase: 'Citação', faseDetalhe: 'Aguardando o retorno do AR',
    faseEm: '2026-12-11T15:00:00.000Z', ultimaMovimentacao: '2026-12-11', valorCausa: 48250.9, resultado: 'Em curso', motivoEncerramento: '',
    orcamento: { valor: 2500, situacao: 'Aprovado', em: '2026-12-02T15:00:00.000Z' }, defesaDados: DEFESA_VAZIA, trab: TRAB_VAZIO,
    docs: { total: 21, resolvidos: 2 }, pastaId: pasta,
  };
  // pela leitura de um (crm.deal.get) e pela listagem (crm.deal.list): os dois formatos brutos dão o mesmo caso
  const { caso: lido } = await c.ok(DIRETOR, 'casoPorId', id, { modulo: 'indicacoes' });
  assert.deepEqual(lido, esperado);
  assert.deepEqual(Object.keys(lido), CHAVES_DO_CASO, 'as chaves da seção 5, na ordem, e nenhuma a mais');
  const [listado] = await c.ok(DIRETOR, 'casos', { funil: 'Indicações', modulo: 'indicacoes' });
  assert.deepEqual(listado, esperado);

  // os nomes que o Portal já usa dizem a mesma coisa nos dois apps
  const noPortal = await c.portal.caso(c.RM, id);
  for (const nome of ['id', 'numero', 'titulo', 'defesa', 'tese', 'origem', 'etapa', 'etapaTipo', 'cliente', 'urgente', 'resumo', 'processo', 'tribunal', 'parteContraria',
    'fase', 'faseDetalhe', 'advogado', 'resultado', 'motivoEncerramento', 'docs']) assert.deepEqual(lido[nome], noPortal[nome], `"${nome}" difere do Portal`);
  for (const nome of ['limiteProtocolo', 'ultimaMovimentacao']) assert.equal(lido[nome], B.dia(noPortal[nome]), `"${nome}" difere do Portal`);
  for (const nome of ['criadoEm', 'enviadoEm', 'distribuidoEm', 'aceiteEm', 'protocoladoEm', 'faseEm']) assert.equal(Date.parse(lido[nome]), Date.parse(noPortal[nome]), `"${nome}" difere do Portal`);
  assert.equal(lido.orcamento.valor, noPortal.orcamentoValor);
  assert.equal(lido.orcamento.situacao, noPortal.orcamentoSituacao);
});

test('caso: trabalhista e defesa completos; checklist de cada tese cruzado com o que está gravado', async (t) => {
  const c = await cena(t), f = c.f;
  const contato = f.contato({ nome: 'Joana Prates', cpf: '11144477735' });
  const trab = f.novo('Trabalhista', 'Assinado · reunião', {
    TITLE: 'Joana Prates — horas extras', CONTACT_ID: contato, NUMERO: 'TRB-2026-0011', TESE: 'Trabalhista', ORIGEM: 'Lead de tráfego', CAMPANHA: 'Horas extras · dezembro',
    TIPOPED: ['Horas extras', 'FGTS'], VINCULO: 'Auxiliar de produção, CLT', PERIODO: '03/2021 a 08/2026', RECLAMADA: 'Metalúrgica Exemplo Ltda.', COMERCIAL: '906',
    CONTENVEM: '2026-12-08T13:00:00Z', CONTASSEM: '2026-12-09T14:00:00Z', REUNIAOEM: '2026-12-16T17:30:00Z', MOTDESQ: 'Outro', ACVALOR: 18000, ACPARC: 6, ACPERC: 30,
    CHECKLIST: checklistDe('trabalhista', ['holerites', 'provas']),
  });
  const { caso: lead } = await c.ok(COMERCIAL, 'casoPorId', trab, { modulo: 'leads' });
  assert.deepEqual(Object.keys(lead), CHAVES_DO_CASO);
  assert.deepEqual({ funil: lead.funil, tese: lead.tese, trabalhista: lead.trabalhista, defesa: lead.defesa, empresaId: lead.empresaId, empresa: lead.empresa, comercial: lead.comercial, advogadoId: lead.advogadoId, advogado: lead.advogado },
    { funil: 'Trabalhista', tese: 'Trabalhista', trabalhista: true, defesa: false, empresaId: 0, empresa: '', comercial: 'Lúcia Andrade', advogadoId: '', advogado: '' });
  assert.deepEqual(lead.trab, {
    campanha: 'Horas extras · dezembro', pedidos: ['Horas extras', 'FGTS'], vinculo: 'Auxiliar de produção, CLT', periodo: '03/2021 a 08/2026', reclamada: 'Metalúrgica Exemplo Ltda.',
    contratoEnviadoEm: '2026-12-08T13:00:00.000Z', contratoAssinadoEm: '2026-12-09T14:00:00.000Z', reuniaoEm: '2026-12-16T17:30:00.000Z', motivoDesq: 'Outro', acordo: { valor: 18000, parcelas: 6, perc: 30 },
  });
  assert.deepEqual(lead.docs, { total: 9, resolvidos: 7 }, 'checklist trabalhista: 9 itens');
  assert.equal(lead.cpfMascarado, '***.444.777-**');

  const defesa = f.novo('Indicações', 'Aguardando precificação', {
    TITLE: 'Defesa · Autor Exemplo', COMPANY_ID: c.CJ, NUMERO: 'SOL-2026-0012', TESE: 'Defesa da empresa', ORIGEM: 'Defesa captada', CONTRA: 'CNPJ da empresa', AUTOR: 'João Autor Exemplo',
    TIPOACAO: 'Indenizatória', AREM: '2026-12-01', PRZDEFESA: '2026-12-22', AUDIENCIA: true, AUDEM: '2027-02-10T17:00:00Z', ORCSIT: 'Aguardando',
    CHECKLIST: JSON.stringify({ citacao_ar: { situacao: 'enviado', arquivos: [{ id: 5, nome: 'ar.pdf', tamanho: 10, em: AGORA }], justificativa: '' } }),
  });
  const { caso: def } = await c.ok(DIRETOR, 'casoPorId', defesa, { modulo: 'indicacoes' });
  assert.deepEqual({ defesa: def.defesa, trabalhista: def.trabalhista, cliente: def.cliente, contatoId: def.contatoId, cpf: def.cpf, cpfMascarado: def.cpfMascarado, empresa: def.empresa },
    { defesa: true, trabalhista: false, cliente: '', contatoId: 0, cpf: '', cpfMascarado: '', empresa: 'Crédito Justo Assessoria' });
  assert.deepEqual(def.defesaDados, { contra: 'CNPJ da empresa', autor: 'João Autor Exemplo', tipoAcao: 'Indenizatória', arEm: '2026-12-01', prazoDefesa: '2026-12-22', audiencia: true, audienciaEm: '2027-02-10T17:00:00.000Z' });
  assert.deepEqual(def.orcamento, { valor: 0, situacao: 'Aguardando', em: '' });
  assert.deepEqual(def.docs, { total: 5, resolvidos: 1 }, 'checklist da defesa: 5 itens');

  // o checklist sai sempre completo, na ordem, igual ao do Portal
  const [ck] = await c.ok(DIRETOR, 'mapear', { funil: 'Indicações', mapeador: 'checklist', um: defesa });
  assert.deepEqual(ck.map((i) => [i.n, i.item, i.situacao]), [[1, 'inicial_autor', 'pendente'], [2, 'citacao_ar', 'enviado'], [3, 'contrato_social', 'pendente'], [4, 'procuracao', 'pendente'], [5, 'defesa_docs', 'pendente']]);
  assert.deepEqual(Object.keys(ck[0]), ['n', 'item', 'nome', 'situacao', 'arquivos', 'justificativa', 'modelo', 'multiplo']);
  assert.deepEqual(ck[1].arquivos, [{ id: 5, nome: 'ar.pdf', tamanho: 10, em: AGORA }]);
  assert.equal(ck[4].multiplo, true);
  const doPortal = (await c.portal.caso(c.CJ, defesa)).checklist;
  assert.deepEqual(ck.map(({ arquivos, ...i }) => ({ ...i, arquivos: arquivos.map(({ id: _id, ...a }) => a) })), doPortal.map((i) => ({ n: i.n, item: i.item, nome: i.nome, situacao: i.situacao, justificativa: i.justificativa, modelo: i.modelo, multiplo: i.multiplo, arquivos: i.arquivos })));
  const [ckTrab] = await c.ok(COMERCIAL, 'mapear', { funil: 'Trabalhista', mapeador: 'checklist', um: trab });
  assert.deepEqual(ckTrab.filter((i) => i.situacao === 'pendente').map((i) => i.item), ['holerites', 'provas']);
  assert.equal(ckTrab.find((i) => i.item === 'rg_cpf').justificativa, 'O cliente não tem este documento.');
});

test('mapeadores: negócio quase vazio de cada funil não quebra nada e não devolve null', async (t) => {
  const c = await cena(t), f = c.f;
  const vazios = {
    'Indicações': f.novo('Indicações', 'Rascunho', {}), 'Trabalhista': f.novo('Trabalhista', 'Novo lead', {}), 'Diligências da parceira': f.novo('Diligências da parceira', 'Novo · dar ciência', {}),
    'Publicações': f.novo('Publicações', 'Pendente', {}), 'Chamados': f.novo('Chamados', 'Aberto', {}), 'Faturas': f.novo('Faturas', 'A vencer', {}), 'Despesas': f.novo('Despesas', 'A pagar', {}),
  };
  const criadoEm = AGORA;
  const casoVazio = (id, funil, etapa, total) => ({
    id, funil, numero: `#${id}`, titulo: '', tese: '', defesa: false, trabalhista: funil === 'Trabalhista', origem: '', etapa, etapaTipo: 'A', movidoEm: criadoEm, urgente: false, resumo: '',
    empresaId: 0, empresa: '', contatoId: 0, cliente: '', cpf: '', cpfMascarado: '', telefone: '', email: '', advogadoId: '', advogado: '', comercialId: '', comercial: '',
    criadoEm, enviadoEm: '', enviadoPor: '', anuencia: { resposta: '', em: '', msg1Em: '', lembretes: 0 }, distribuidoEm: '', aceiteEm: '', limiteProtocolo: '', protocoladoEm: '',
    processo: '', tribunal: '', parteContraria: '', fase: '', faseDetalhe: '', faseEm: '', ultimaMovimentacao: '', valorCausa: 0, resultado: '', motivoEncerramento: '',
    orcamento: { valor: 0, situacao: '', em: '' }, defesaDados: DEFESA_VAZIA, trab: TRAB_VAZIO, docs: { total, resolvidos: 0 }, pastaId: 0,
  });
  const esperados = {
    caso: [['Indicações', casoVazio(vazios['Indicações'], 'Indicações', 'Rascunho', 21)], ['Trabalhista', casoVazio(vazios.Trabalhista, 'Trabalhista', 'Novo lead', 9)]],
    diligencia: [['Diligências da parceira', {
      id: vazios['Diligências da parceira'], titulo: '', etapa: 'Novo · dar ciência', etapaTipo: 'A', criadoEm, coluna: 'novo', empresaId: 0, empresa: '', casoId: 0, numeroCaso: '', cliente: '', advogadoId: '', advogado: '',
      pedido: '', itens: [], vence: '', fatal: '', cienciaEm: '', cienciaPor: '', conclusao: '', motivoBaixa: '', tentativas: [], informacoes: '', riscoEm: '', riscoPor: '', decisao: '', orientacao: '', recusas: 0, maisPrazo: '',
    }]],
    publicacao: [['Publicações', {
      id: vazios['Publicações'], titulo: '', etapa: 'Pendente', etapaTipo: 'A', criadoEm, fonte: '', publicadaEm: '', texto: '', sugestao: '', processo: '', tribunal: '',
      casoId: 0, numeroCaso: '', cliente: '', advogadoId: '', advogado: '', distribuidoEm: '', prazoFatal: '', prazoCriado: 0,
    }]],
    chamado: [['Chamados', {
      id: vazios.Chamados, numero: `CH-${String(vazios.Chamados).padStart(4, '0')}`, assunto: '', destino: '', etapa: 'Aberto', etapaTipo: 'A', empresaId: 0, empresa: '',
      casoId: 0, numeroCaso: '', cliente: '', advogadoId: '', advogado: '', abertoEm: criadoEm, abertoPor: '', primeiraResposta: '', responsavelId: '', responsavel: '',
    }]],
    fatura: [['Faturas', {
      id: vazios.Faturas, titulo: '', etapa: 'A vencer', etapaTipo: 'A', criadoEm, empresaId: 0, empresa: '', casoId: 0, numeroCaso: '', cliente: '', advogadoId: '', advogado: '',
      tipo: '', valor: 0, competencia: '', vencimento: '', vence: '', parcela: '', pagoEm: '', valorPago: 0, multa: 0, recebidoEm: '', honorarios: 0, repasseValor: 0, repasseEm: '',
      boleto: '', pix: '', cobrancaAsaas: '', regua: [],
    }]],
    despesa: [['Despesas', {
      id: vazios.Despesas, titulo: '', etapa: 'A pagar', etapaTipo: 'A', criadoEm, valor: 0, categoria: '', favorecido: '', recorrencia: '', competencia: '',
      vencimento: '', vence: '', agendadaPara: '', pagoEm: '', valorPago: 0, origem: '',
    }]],
  };
  for (const [mapeador, lista] of Object.entries(esperados)) {
    for (const [funil, esperado] of lista) {
      const [daLista] = await c.ok(DIRETOR, 'mapear', { funil, mapeador });                      // crm.deal.list: campo vazio vem null
      const [daLeitura] = await c.ok(DIRETOR, 'mapear', { funil, mapeador, um: vazios[funil] });  // crm.deal.get: campo vazio vem ''
      assert.deepEqual(daLista, esperado, `${mapeador} de ${funil} pela listagem`);
      assert.deepEqual(daLeitura, esperado, `${mapeador} de ${funil} pela leitura`);
      semNulos(daLista, mapeador);
    }
  }
  // cada mapeador aguenta também o negócio de qualquer outro funil (a tela errada não derruba o servidor)
  for (const mapeador of ['caso', 'checklist', 'diligencia', 'publicacao', 'chamado', 'fatura', 'despesa']) {
    for (const funil of Object.keys(vazios)) semNulos(await c.ok(DIRETOR, 'mapear', { funil, mapeador }), `${mapeador}(${funil})`);
  }
});

test('mapeadores: nenhum valor estranho em campo nenhum quebra o mapeador', async () => {
  const f = Falso.criar({ relogio: () => new Date(AGORA) });
  const c = await C.contexto({ bx: f.bx, db: { all: () => [] } }, []);
  const padrao = ['ID', 'TITLE', 'STAGE_ID', 'CATEGORY_ID', 'COMPANY_ID', 'CONTACT_ID', 'ASSIGNED_BY_ID', 'DATE_CREATE', 'OPPORTUNITY'];
  const estranhos = [null, undefined, false, true, 0, -1, 3.7, NaN, Infinity, '', ' ', 'abc', '0', '-5', '2026-99-99', '2026-12-14T25:61:00+03:00', '{"a":', '[]', '{"itens":5,"tentativas":"x"}', '"texto"', 'null',
    [], [null], [undefined, '', 0], [{}], ['a', 7, null], {}, { id: 1, nome: 2 }, { itens: null }, texto(5000), new Date(AGORA), () => 1];
  const mapeadores = ['caso', 'checklist', 'diligencia', 'publicacao', 'chamado', 'fatura', 'despesa'];
  for (const estranho of estranhos) {
    for (const categoria of [...Object.values(IDS.funis), estranho]) {
      const d = Object.fromEntries([...padrao, ...Object.keys(CAMPOS.negocio).map(dx)].map((k) => [k, estranho]));
      for (const comId of [false, true]) {
        const negocio = { ...d, CATEGORY_ID: categoria, ...(comId ? { ID: '77' } : {}) };
        for (const m of mapeadores) {
          let r;
          assert.doesNotThrow(() => { r = C[m](c, negocio); }, `${m} quebrou com ${String(estranho).slice(0, 30)} em todos os campos`);
          semNulos(r, `${m} com ${String(estranho).slice(0, 30)}`);
          assert.doesNotThrow(() => JSON.stringify(r));
        }
      }
    }
  }
  for (const m of mapeadores) semNulos(C[m](c, {}), `${m}({})`);
  // sem id que preste não há número inventado ("#undefined")
  assert.deepEqual([{}, { ID: null }, { ID: 'abc' }, { ID: -4 }, { ID: 12 }, { ID: '12' }, { ID: '12', [dx('NUMERO')]: 'SOL-2026-0012' }].map((d) => C.caso(c, d).numero), ['', '', '', '', '#12', '#12', 'SOL-2026-0012']);
  assert.deepEqual([C.chamado(c, {}).numero, C.chamado(c, { ID: '7' }).numero], ['', 'CH-0007']);
  // JSON gravado por outra mão no checklist e nas tentativas: só vale o que tem a forma que o Portal grava
  const torto = { CATEGORY_ID: '17', [dx('CHECKLIST')]: JSON.stringify({ procuracao: { situacao: 'aprovado', arquivos: 'x', justificativa: 7 }, rg_cpf: 'enviado', contrato: { situacao: 'enviado', arquivos: [null, 5, { id: 'abc', nome: 9, tamanho: 'grande', em: null }] }, inventado: { situacao: 'enviado' } }) };
  const ck = C.checklist(c, torto);
  assert.equal(ck.length, 21);
  assert.deepEqual(ck.find((i) => i.item === 'procuracao'), { n: 1, item: 'procuracao', nome: ck[0].nome, situacao: 'pendente', arquivos: [], justificativa: '7', modelo: false, multiplo: false });
  assert.equal(ck.find((i) => i.item === 'rg_cpf').situacao, 'pendente');
  assert.deepEqual(ck.find((i) => i.item === 'contrato').arquivos, [{ id: 0, nome: '9', tamanho: 0, em: '' }]);
  assert.equal(C.caso(c, torto).docs.resolvidos, 1);
  assert.equal(ck.filter((i) => i.modelo).length, 4, 'os quatro itens com modelo do revisional');
  // sem contexto, ou sem negócio, o erro diz o que faltou (é defeito de quem chamou, não dado ruim)
  assert.throws(() => C.caso(null, {}), /contexto/);
  assert.throws(() => C.caso({}, {}), /contexto/);
  assert.throws(() => C.fatura(c, null), /negócio bruto/);
});

test('diligencia, publicacao, chamado, fatura e despesa: registros completos, com o caso que veio no contexto', async (t) => {
  const c = await cena(t), f = c.f;
  const caso = c.novoCaso({ etapa: 'Protocolada · processo ativo', advogado: BEATRIZ, NUMERO: 'SOL-2026-0031' });
  const entregue = { id: 77, nome: 'crlv.pdf', tamanho: 1234, em: '2026-12-13T12:00:00.000Z' };
  const dilig = f.novo('Diligências da parceira', 'Com o advogado · validando', {
    TITLE: 'Documentos do veículo', COMPANY_ID: c.RM, ASSIGNED_BY_ID: BEATRIZ, DATE_CREATE: '2026-12-10T12:00:00Z', CASO: caso, PEDIDO: 'Precisamos do CRLV e do contrato assinado.', ITENS: ['CRLV', 'Contrato de financiamento'],
    VENCE: '2026-12-20', PRZFATAL: '2026-12-28', CIENCIAEM: '2026-12-10T13:00:00Z', CIENCIAPOR: 'Ana da Revisa', CONCLUSAO: 'Pedido de baixa', MOTBAIXA: 'Cliente não tem o documento',
    TENTATIVAS: JSON.stringify({ itens: { 1: entregue }, tentativas: [{ data: '2026-12-11', meio: 'WhatsApp', resultado: 'Sem resposta' }, { data: '2026-12-12', meio: 'Telefone', resultado: 'Não atendeu', extra: 'ignorado' }] }),
    INFOHIST: 'O cliente vendeu o veículo e não tem mais o documento.', RISCOEM: '2026-12-13T14:00:00Z', RISCOPOR: 'Ana da Revisa', DECISAO: 'Pendente', ORIENT: 'Tente a segunda via no Detran.', RECUSAS: 1, MAISPRAZO: 'Ana da Revisa: preciso de mais cinco dias',
  });
  const [d] = await c.ok(DIRETOR, 'mapear', { funil: 'Diligências da parceira', mapeador: 'diligencia' });
  assert.deepEqual(d, {
    id: dilig, titulo: 'Documentos do veículo', etapa: 'Com o advogado · validando', etapaTipo: 'A', criadoEm: '2026-12-10T12:00:00.000Z', coluna: 'validando', empresaId: c.RM, empresa: 'Revisa Mais Consultoria',
    casoId: caso, numeroCaso: 'SOL-2026-0031', cliente: 'Marcos Vieira Teles', advogadoId: '905', advogado: 'Dra. Beatriz Lopes', pedido: 'Precisamos do CRLV e do contrato assinado.',
    itens: [{ n: 1, nome: 'CRLV', arquivo: 'crlv.pdf', tamanho: 1234, em: '2026-12-13T12:00:00.000Z' }, { n: 2, nome: 'Contrato de financiamento', arquivo: '', tamanho: 0, em: '' }],
    vence: '2026-12-20', fatal: '2026-12-28', cienciaEm: '2026-12-10T13:00:00.000Z', cienciaPor: 'Ana da Revisa', conclusao: 'Pedido de baixa', motivoBaixa: 'Cliente não tem o documento',
    tentativas: [{ data: '2026-12-11', meio: 'WhatsApp', resultado: 'Sem resposta' }, { data: '2026-12-12', meio: 'Telefone', resultado: 'Não atendeu' }],
    informacoes: 'O cliente vendeu o veículo e não tem mais o documento.', riscoEm: '2026-12-13T14:00:00.000Z', riscoPor: 'Ana da Revisa', decisao: 'Pendente', orientacao: 'Tente a segunda via no Detran.', recusas: 1,
    maisPrazo: 'Ana da Revisa: preciso de mais cinco dias',
  });
  assert.ok(!JSON.stringify(d).includes('"id":77'), 'o id do arquivo entregue não vai para a tela');
  // os nomes do Portal ("Prazos e diligências") dizem a mesma coisa nos dois apps
  const noPortal = (await c.portal.prazos(c.RM)).find((p) => p.id === dilig);
  for (const nome of ['id', 'titulo', 'casoId', 'cliente', 'numeroCaso', 'advogado', 'etapa', 'coluna', 'pedido', 'cienciaPor', 'conclusao', 'motivoBaixa', 'informacoes', 'decisao', 'orientacao', 'recusas', 'maisPrazo']) {
    assert.deepEqual(d[nome], noPortal[nome], `"${nome}" difere do Portal`);
  }
  assert.deepEqual(d.itens.map(({ n, nome, arquivo }) => ({ n, nome, arquivo })), noPortal.itens);
  assert.deepEqual([d.vence, d.fatal], [B.dia(noPortal.vence), B.dia(noPortal.fatal)]);
  // sem o caso no contexto, os campos do caso vêm vazios (e nada quebra)
  const semCaso = C.diligencia(await C.contexto({ bx: f.bx, db: c.db }, [c.bruto(dilig)]), c.bruto(dilig));
  assert.deepEqual([semCaso.casoId, semCaso.numeroCaso, semCaso.cliente, semCaso.advogadoId, semCaso.advogado], [caso, '', '', '', '']);

  const pub = f.novo('Publicações', 'Distribuída · prazo criado', {
    TITLE: 'Intimação para réplica', DATE_CREATE: '2026-12-11T11:00:00Z', FONTE: 'DJE-RS', PUBEM: '2026-12-11', TEXTO: 'Intime-se a parte autora para réplica em 15 dias.', SUGESTAO: 'Réplica · 15 dias úteis',
    PROCESSO: CNJ, TRIBUNAL: 'TJRS — 3ª Vara Cível', CASO: caso, ADVOGADO: '907', DISTEM: '2026-12-11T12:00:00Z', PRZFATAL: '2027-01-20', PRZCRIADO: 33,
  });
  const semDono = f.novo('Publicações', 'Pendente', { TITLE: 'Despacho', CASO: caso });
  const [p1, p2] = await c.ok(COORD_TEC, 'mapear', { funil: 'Publicações', mapeador: 'publicacao' });
  assert.deepEqual(p1, {
    id: pub, titulo: 'Intimação para réplica', etapa: 'Distribuída · prazo criado', etapaTipo: 'G', criadoEm: '2026-12-11T11:00:00.000Z', fonte: 'DJE-RS', publicadaEm: '2026-12-11',
    texto: 'Intime-se a parte autora para réplica em 15 dias.', sugestao: 'Réplica · 15 dias úteis', processo: CNJ, tribunal: 'TJRS — 3ª Vara Cível', casoId: caso, numeroCaso: 'SOL-2026-0031',
    cliente: 'Marcos Vieira Teles', advogadoId: '907', advogado: 'Dra. Renata Moura', distribuidoEm: '2026-12-11T12:00:00.000Z', prazoFatal: '2027-01-20', prazoCriado: 33,
  });
  assert.deepEqual([p2.id, p2.advogadoId, p2.advogado], [semDono, '905', 'Dra. Beatriz Lopes'], 'publicação ainda sem dono: o advogado é o do caso');

  const ch = f.novo('Chamados', 'Respondido', { TITLE: 'Segunda via do boleto', COMPANY_ID: c.RM, DATE_CREATE: '2026-12-12T12:00:00Z', NUMERO: 'CH-0042', DESTINO: 'Financeiro', CASO: caso, ABERTOPOR: 'Ana da Revisa', RESP1EM: '2026-12-12T13:30:00Z', RESPPOR: '904' });
  const [chamado] = await c.ok(DIRETOR, 'mapear', { funil: 'Chamados', mapeador: 'chamado' });
  assert.deepEqual(chamado, {
    id: ch, numero: 'CH-0042', assunto: 'Segunda via do boleto', destino: 'Financeiro', etapa: 'Respondido', etapaTipo: 'A', empresaId: c.RM, empresa: 'Revisa Mais Consultoria',
    casoId: caso, numeroCaso: 'SOL-2026-0031', cliente: 'Marcos Vieira Teles', advogadoId: '905', advogado: 'Dra. Beatriz Lopes',
    abertoEm: '2026-12-12T12:00:00.000Z', abertoPor: 'Ana da Revisa', primeiraResposta: '2026-12-12T13:30:00.000Z', responsavelId: '904', responsavel: 'Setor financeiro',
  });
  const chamadoNoPortal = (await c.portal.chamados(c.RM)).find((x) => x.id === ch);
  for (const nome of ['id', 'numero', 'assunto', 'destino', 'casoId', 'abertoPor', 'responsavel', 'etapa', 'etapaTipo']) assert.deepEqual(chamado[nome], chamadoNoPortal[nome], `"${nome}" difere do Portal`);

  const boleto = 'https://cobranca.exemplo.test/b/123';
  const fat = f.novo('Faturas', 'Recebida · aguardando repasse', {
    TITLE: 'Parcela 2/6 — acordo', OPPORTUNITY: 1500.5, DATE_CREATE: '2026-12-01T12:00:00Z', CASO: caso, FATTIPO: 'Parcela de acordo', COMPET: '2026-12', VENCE: '2026-12-10', PARCELA: '2/6',
    PAGOEM: '2026-12-09', VLPAGO: 1530.5, MULTA: 30, RECEBEM: '2026-12-09', HONOR: 450.15, REPVALOR: 1080.35, REPEM: '2026-12-12', BOLETO: boleto, PIX: '00020126exemplo', ASAASCOB: 'pay_123', REGUA: ['D-3', 'D0'],
  });
  const pacote = f.novo('Faturas', 'A vencer', { TITLE: 'Pacote mensal · dezembro', COMPANY_ID: c.RM, OPPORTUNITY: 2000, FATTIPO: 'Pacote mensal', COMPET: '2026-12', VENCE: '2026-12-20', BOLETO: 'javascript:alert(1)' });
  const outra = f.novo('Faturas', 'A vencer', { TITLE: 'Curso avulso', OPPORTUNITY: 300, VENCE: '2026-12-22', BOLETO: 'http://sem-tls.exemplo.test/b' });
  const [f1, f2, f3] = await c.ok(FINANCEIRO, 'mapear', { funil: 'Faturas', mapeador: 'fatura' });
  assert.deepEqual(f1, {
    id: fat, titulo: 'Parcela 2/6 — acordo', etapa: 'Recebida · aguardando repasse', etapaTipo: 'A', criadoEm: '2026-12-01T12:00:00.000Z', empresaId: 0, empresa: '', casoId: caso, numeroCaso: 'SOL-2026-0031',
    cliente: 'Marcos Vieira Teles', advogadoId: '905', advogado: 'Dra. Beatriz Lopes', tipo: 'Parcela de acordo', valor: 1500.5, competencia: '2026-12', vencimento: '2026-12-10', vence: '2026-12-10', parcela: '2/6',
    pagoEm: '2026-12-09', valorPago: 1530.5, multa: 30, recebidoEm: '2026-12-09', honorarios: 450.15, repasseValor: 1080.35, repasseEm: '2026-12-12', boleto, pix: '00020126exemplo', cobrancaAsaas: 'pay_123', regua: ['D-3', 'D0'],
  });
  assert.deepEqual([f2.id, f2.tipo, f2.empresa, f2.boleto, f2.valor], [pacote, 'Pacote mensal', 'Revisa Mais Consultoria', '', 2000], 'boleto que não é https não vira link');
  assert.deepEqual([f3.id, f3.tipo, f3.boleto], [outra, '', ''], 'fatura sem tipo = outras receitas');
  const faturaNoPortal = (await c.portal.faturas(c.RM)).find((x) => x.id === pacote);
  for (const nome of ['id', 'titulo', 'etapa', 'etapaTipo', 'valor', 'tipo', 'competencia', 'valorPago', 'boleto', 'pix']) assert.deepEqual(f2[nome], faturaNoPortal[nome], `"${nome}" difere do Portal`);
  assert.equal(f2.vencimento, B.dia(faturaNoPortal.vencimento));
  // a fatura mapeada entra direto nas contas do financeiro (D.faturas.situacao e D.faturas.encargos leem `etapa`, `vence` e `valor`)
  const O = require('../dominio/operacoes');
  assert.equal(O.faturas.situacao(f2, HOJE, 3), 'a_vencer');
  assert.equal(O.faturas.situacao(f2, '2026-12-18', 3), 'vence_em_breve');
  assert.equal(O.faturas.situacao(f2, '2026-12-21', 3), 'vencida');
  assert.equal(O.faturas.situacao(f1, HOJE, 3), 'aguardando_repasse');

  const agendada = f.novo('Despesas', 'Agendada', { TITLE: 'Aluguel de dezembro', OPPORTUNITY: 3000, DATE_CREATE: '2026-12-01T12:00:00Z', VENCE: '2026-12-20', PAGOEM: '2026-12-18', DESPCAT: 'Aluguel e condomínio', FAVOREC: 'Imobiliária Exemplo', RECORR: 'Mensal', COMPET: '2026-12', DESPORIG: 'Contrato de locação' });
  const paga = f.novo('Despesas', 'Paga', { TITLE: 'Contabilidade', OPPORTUNITY: 800, VENCE: '2026-12-05', PAGOEM: '2026-12-04', VLPAGO: 800, DESPCAT: 'Contabilidade' });
  const [d1, d2] = await c.ok(FINANCEIRO, 'mapear', { funil: 'Despesas', mapeador: 'despesa' });
  assert.deepEqual(d1, {
    id: agendada, titulo: 'Aluguel de dezembro', etapa: 'Agendada', etapaTipo: 'A', criadoEm: '2026-12-01T12:00:00.000Z', valor: 3000, categoria: 'Aluguel e condomínio', favorecido: 'Imobiliária Exemplo',
    recorrencia: 'Mensal', competencia: '2026-12', vencimento: '2026-12-20', vence: '2026-12-20', agendadaPara: '2026-12-18', pagoEm: '', valorPago: 0, origem: 'Contrato de locação',
  });
  assert.deepEqual([d2.id, d2.etapa, d2.etapaTipo, d2.agendadaPara, d2.pagoEm, d2.valorPago], [paga, 'Paga', 'G', '', '2026-12-04', 800], 'agendada não parece paga; paga não parece agendada');
});

test('contexto: uma leitura por tipo, nunca uma por negócio; quem saiu do escritório continua com nome', async (t) => {
  const c = await cena(t), f = c.f;
  f.usuario({ id: 950, nome: 'Dra. Helena Prado', cargo: 'Advogada', ativo: false });
  c.db.run("INSERT INTO colaboradores (bitrix_id, nome, perfil, ativo, criado_em, criado_por) VALUES ('950', 'Dra. Helena Prado', 'advogado', 0, ?, 'teste')", AGORA);
  const ids = [c.novoCaso({ advogado: BEATRIZ }), c.novoCaso({ advogado: 950, empresa: c.CJ, cliente: 'Paula Ramos Dias' }), c.novoCaso({ advogado: 951, cliente: 'Diego Lima' }), c.novoCaso({ empresa: 0, cliente: '' })];
  for (let i = 0; i < 12; i++) c.novoCaso({ cliente: `Cliente ${i}`, advogado: RENATA });

  await c.ok(DIRETOR, 'casos', { funil: 'Indicações', modulo: 'indicacoes' });   // esquenta o dicionário e os usuários, que ficam guardados
  f.chamadas.length = 0;
  const lista = await c.ok(DIRETOR, 'casos', { funil: 'Indicações', modulo: 'indicacoes' });
  assert.equal(lista.length, 16);
  assert.deepEqual(f.chamadas.map((x) => x.metodo).sort(), ['crm.company.list', 'crm.contact.list', 'crm.deal.list'], 'uma listagem de negócios, uma de contatos e uma de empresas');
  const porId = new Map(lista.map((x) => [x.id, x]));
  assert.deepEqual([porId.get(ids[0]).advogado, porId.get(ids[0]).cliente, porId.get(ids[0]).empresa], ['Dra. Beatriz Lopes', 'Marcos Vieira Teles', 'Revisa Mais Consultoria']);
  assert.deepEqual([porId.get(ids[1]).advogadoId, porId.get(ids[1]).advogado, porId.get(ids[1]).empresa], ['950', 'Dra. Helena Prado', 'Crédito Justo Assessoria'], 'inativa no Bitrix24: o nome sai do cadastro do CRM');
  assert.deepEqual([porId.get(ids[2]).advogadoId, porId.get(ids[2]).advogado], ['951', ''], 'usuário que ninguém conhece: fica o id, sem nome inventado');
  assert.deepEqual([porId.get(ids[3]).empresaId, porId.get(ids[3]).contatoId, porId.get(ids[3]).cliente], [0, 0, ''], 'caso sem parceira e sem cliente');
  assert.deepEqual(lista.map((x) => x.id), [...lista.map((x) => x.id)].sort((x, y) => y - x), 'do mais novo para o mais antigo');

  // lista vazia não pede contato nem empresa
  f.chamadas.length = 0;
  assert.deepEqual(await c.ok(DIRETOR, 'casos', { funil: 'Trabalhista', modulo: 'leads' }), []);
  assert.deepEqual(f.chamadas.map((x) => x.metodo), ['crm.deal.list']);
});

test('caso: movidoEm é o MOVED_TIME do negócio (quando entrou na etapa de agora); sem valor, texto vazio', async (t) => {
  const c = await cena(t);
  const id = c.novoCaso({ funil: 'Trabalhista', etapa: 'Novo lead', comercial: COMERCIAL, DATE_CREATE: '2026-12-01T13:00:00Z' });
  const movido = async () => (await c.ok(COMERCIAL, 'casoPorId', id, { modulo: 'leads' })).caso.movidoEm;
  const listado = async () => (await c.ok(COMERCIAL, 'casos', { funil: 'Trabalhista', modulo: 'leads' })).find((x) => x.id === id).movidoEm;
  assert.equal(await movido(), '2026-12-01T13:00:00.000Z', 'nasceu na etapa: o instante da criação');
  assert.equal(await listado(), '2026-12-01T13:00:00.000Z');
  await c.transita(COMERCIAL, id, 'desqualificar', { motivo: CAMPOS.negocio.MOTDESQ.lista[0] }, 'Desqualificado', { funil: 'Trabalhista' });
  assert.equal(await movido(), AGORA, 'mudou de etapa: o instante da mudança');
  assert.equal(await listado(), AGORA);
  c.bruto(id).MOVED_TIME = '2026-12-10T12:00:00+03:00';
  assert.equal(await movido(), '2026-12-10T09:00:00.000Z', 'o instante sai em ISO (UTC), como criadoEm');
  for (const semValor of ['', null, 'ontem', '2026-12-10']) {
    c.bruto(id).MOVED_TIME = semValor;
    assert.equal(await movido(), '', JSON.stringify(semValor));
    assert.equal(await listado(), '', JSON.stringify(semValor));
  }
  delete c.bruto(id).MOVED_TIME;
  assert.equal(await movido(), '');
});

test('casos com checklist: true: cada caso leva o checklist (o mesmo de D.checklist), sem leitura a mais e sem mudar o resto', async (t) => {
  const c = await cena(t), f = c.f;
  const comDocs = c.novoCaso({ funil: 'Trabalhista', etapa: 'Documentos pendentes', comercial: COMERCIAL, advogado: BEATRIZ, CHECKLIST: checklistDe('trabalhista', ['holerites', 'provas']) });
  const novo = c.novoCaso({ funil: 'Trabalhista', comercial: COMERCIAL });
  const pedido = { funil: 'Trabalhista', modulo: 'leads' };

  const sem = await c.ok(COMERCIAL, 'casos', pedido);
  f.chamadas.length = 0;
  assert.deepEqual(await c.ok(COMERCIAL, 'casos', pedido), sem);
  const leiturasSem = f.chamadas.map((x) => x.metodo).sort();
  f.chamadas.length = 0;
  const com = await c.ok(COMERCIAL, 'casos', { ...pedido, checklist: true });
  assert.deepEqual(f.chamadas.map((x) => x.metodo).sort(), leiturasSem, 'o checklist sai do negócio já lido: nenhuma chamada a mais');
  assert.deepEqual(com.map((x) => x.id), sem.map((x) => x.id), 'a mesma lista, na mesma ordem');
  for (const k of com) {
    assert.deepEqual(Object.keys(k), [...CHAVES_DO_CASO, 'checklist'], 'as chaves do caso, e o checklist no fim');
    const { checklist, ...caso } = k;
    assert.deepEqual(caso, sem.find((x) => x.id === k.id), 'o resto do caso não muda');
    const [doMapeador] = await c.ok(COMERCIAL, 'mapear', { funil: 'Trabalhista', mapeador: 'checklist', um: k.id });
    assert.deepEqual(checklist, doMapeador, 'o mesmo checklist de D.checklist(c, d)');
    assert.equal(checklist.filter((i) => i.situacao !== 'pendente').length, caso.docs.resolvidos, 'e bate com docs');
  }
  const porId = new Map(com.map((x) => [x.id, x]));
  assert.deepEqual(porId.get(comDocs).checklist.filter((i) => i.situacao === 'pendente').map((i) => i.item), ['holerites', 'provas']);
  assert.equal(porId.get(novo).checklist.length, 9);
  assert.ok(porId.get(novo).checklist.every((i) => i.situacao === 'pendente'));
  assert.deepEqual(await c.ok(COMERCIAL, 'casos', { ...pedido, checklist: false }), sem, 'checklist: false é o mesmo que sem a opção');

  // o filtro do dono vale igual: a advogada só recebe o caso dela, com o checklist dele
  assert.deepEqual((await c.ok(BEATRIZ, 'casos', { ...pedido, checklist: true })).map((x) => [x.id, x.checklist.length]), [[comDocs, 9]]);
  assert.deepEqual(await c.ok(RENATA, 'casos', { ...pedido, checklist: true }), []);
  await c.recusa(403, FINANCEIRO, 'casos', { ...pedido, checklist: true });

  // opção de outro tipo é engano de quem programa, sem ir ao Bitrix24
  f.chamadas.length = 0;
  const { linhas } = await calado(async () => {
    for (const ruim of ['sim', 1, null, {}]) assert.equal((await c.chamar(COMERCIAL, 'casos', { ...pedido, checklist: ruim })).status, 500, JSON.stringify(ruim));
  });
  assert.ok(linhas.length >= 4);
  assert.equal(c.chamadasDe('crm.deal.list').length, 0);
});

// ================= lista com permissão =================
test('casos: quem não tem o módulo não lista; o filtro da tela vale para quem vê tudo', async (t) => {
  const c = await cena(t);
  const a1 = c.novoCaso({ etapa: 'Aguardando distribuição' }), a2 = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ }), a3 = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: RENATA, empresa: c.CJ });
  const lead = c.novoCaso({ funil: 'Trabalhista', comercial: COMERCIAL });
  const ids = (l) => l.map((x) => x.id).sort();

  for (const usuario of [DIRETOR, COORD_TEC, COORD_ADM]) assert.deepEqual(ids(await c.ok(usuario, 'casos', { funil: 'Indicações', modulo: 'indicacoes' })), [a1, a2, a3]);
  assert.deepEqual(ids(await c.ok(DIRETOR, 'casos', { funil: 'Indicações', modulo: 'indicacoes', filtro: { STAGE_ID: c.f.etapa('Indicações', 'Com o advogado · conferência') } })), [a2, a3]);
  assert.deepEqual(ids(await c.ok(DIRETOR, 'casos', { funil: 'Indicações', modulo: 'indicacoes', filtro: { COMPANY_ID: c.CJ, [dx('ADVOGADO')]: String(RENATA) } })), [a3], 'quem vê tudo pode filtrar por advogado');
  assert.deepEqual(ids(await c.ok(DIRETOR, 'casos', { funil: 'Indicações', modulo: 'indicacoes', filtro: { [`!${dx('ADVOGADO')}`]: String(RENATA) } })), [a1, a2]);
  assert.deepEqual(await c.ok(DIRETOR, 'casos', { funil: 'Indicações', modulo: 'indicacoes', filtro: { ID: [] } }), [], 'lista vazia no filtro: nada, sem ir ao Bitrix24');
  const cortada = await calado(() => c.ok(DIRETOR, 'casos', { funil: 'Indicações', modulo: 'indicacoes', max: 2 }));
  assert.deepEqual(cortada.r.map((x) => x.id), [a3, a2], 'max corta a lista, do mais novo para o mais antigo');
  assert.ok(cortada.linhas.some((l) => /cortada/.test(l)), 'lista cortada fica no log do servidor');
  assert.deepEqual(ids(await c.ok(COMERCIAL, 'casos', { funil: 'Trabalhista', modulo: 'leads' })), [lead], 'comercial tem o módulo leads inteiro');
  assert.deepEqual(ids(await c.ok(COORD_ADM, 'casos', { funil: 'Trabalhista', modulo: 'leads' })), [lead]);

  assert.equal(await c.recusa(403, FINANCEIRO, 'casos', { funil: 'Indicações', modulo: 'indicacoes' }), 'Seu perfil não tem acesso a esta função.');
  await c.recusa(403, COMERCIAL, 'casos', { funil: 'Indicações', modulo: 'indicacoes' });
  await c.recusa(403, FINANCEIRO, 'casos', { funil: 'Trabalhista', modulo: 'leads' });
  assert.equal((await c.chamar(SEM_PERFIL, 'casos', { funil: 'Indicações', modulo: 'indicacoes' })).status, 403);

  // defeito de quem chamou (funil que não é de casos, módulo que não existe, filtro com forma que abriria um "OU") vira erro de programação, sem ir ao Bitrix24
  c.f.chamadas.length = 0;
  const ruins = [{ funil: 'Faturas', modulo: 'faturas' }, { modulo: 'indicacoes' }, { funil: 'Indicações', modulo: 'modulo_que_nao_existe' }, { funil: 'Indicações' }, { funil: 'Indicações', modulo: 'indicacoes', max: 0 },
    { funil: 'Indicações', modulo: 'indicacoes', max: '10' }, { funil: 'Indicações', modulo: 'indicacoes', filtro: 'STAGE_ID=1' }, { funil: 'Indicações', modulo: 'indicacoes', filtro: [1] },
    { funil: 'Indicações', modulo: 'indicacoes', filtro: { LOGIC: 'OR', COMPANY_ID: c.RM } }, { funil: 'Indicações', modulo: 'indicacoes', filtro: { 0: { COMPANY_ID: c.RM } } },
    { funil: 'Indicações', modulo: 'indicacoes', filtro: { COMPANY_ID: { LOGIC: 'OR' } } }, { funil: 'Indicações', modulo: 'indicacoes', filtro: { company_id: c.RM } },
    { funil: 'Indicações', modulo: 'indicacoes', filtro: { 'COMPANY_ID OR 1': 1 } }, { funil: 'Indicações', modulo: 'indicacoes', filtro: { ID: [[a1]] } }];
  const { linhas } = await calado(async () => { for (const ruim of ruins) assert.equal((await c.chamar(DIRETOR, 'casos', ruim)).status, 500, JSON.stringify(ruim)); });
  assert.ok(linhas.length >= ruins.length, 'cada defeito fica no log do servidor');
  assert.equal(c.chamadasDe('crm.deal.list').length, 0);
});

test('casos: advogado só lista os casos dele, e nenhum filtro da tela derruba o filtro do dono', async (t) => {
  const c = await cena(t), A = dx('ADVOGADO');
  const meus = [c.novoCaso({ advogado: BEATRIZ, etapa: 'Com o advogado · conferência' }), c.novoCaso({ advogado: BEATRIZ, etapa: 'Aprovada · em elaboração', empresa: c.CJ })];
  const dela = c.novoCaso({ advogado: RENATA, etapa: 'Com o advogado · conferência' }), semAdvogado = c.novoCaso({ etapa: 'Aguardando distribuição' });
  const meuTrab = c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', advogado: BEATRIZ, comercial: COMERCIAL }), trabDela = c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', advogado: RENATA, comercial: COMERCIAL });
  const ids = (l) => l.map((x) => x.id).sort();
  const pedido = { funil: 'Indicações', modulo: 'indicacoes' };

  assert.deepEqual(ids(await c.ok(BEATRIZ, 'casos', pedido)), meus);
  assert.deepEqual(ids(await c.ok(RENATA, 'casos', pedido)), [dela]);
  assert.deepEqual(ids(await c.ok(BEATRIZ, 'casos', { funil: 'Trabalhista', modulo: 'leads' })), [meuTrab]);
  assert.deepEqual(ids(await c.ok(BEATRIZ, 'casos', { funil: 'Indicações', modulo: 'prazos' })), meus, 'o mesmo em qualquer módulo em que o advogado só vê os próprios');
  assert.deepEqual(await c.ok(BEATRIZ, 'casos', { ...pedido, filtro: { COMPANY_ID: c.CJ } }).then(ids), [meus[1]], 'o filtro da tela se soma ao do dono');

  // tentativas de trocar, negar ou alargar a condição do dono: a resposta é sempre só o que é dela
  const tentativas = [{ [A]: String(RENATA) }, { [A]: RENATA }, { [`=${A}`]: String(RENATA) }, { [`!${A}`]: String(BEATRIZ) }, { [`!=${A}`]: String(BEATRIZ) }, { [`<>${A}`]: String(BEATRIZ) },
    { [`@${A}`]: [String(RENATA), String(BEATRIZ)] }, { [A]: [String(RENATA), String(BEATRIZ)] }, { [`>${A}`]: 0 }, { [`>=${A}`]: 1 }, { [`%${A}`]: '9' }, { [A]: null }, { [`!${A}`]: null },
    { [A]: String(RENATA), [`=${A}`]: String(RENATA), [`!${A}`]: String(BEATRIZ) }];
  for (const filtro of tentativas) {
    c.f.chamadas.length = 0;
    assert.deepEqual(ids(await c.ok(BEATRIZ, 'casos', { ...pedido, filtro })), meus, `filtro ${JSON.stringify(filtro)}`);
    const enviado = c.chamadasDe('crm.deal.list')[0].params.filter;
    assert.deepEqual(Object.entries(enviado).filter(([k]) => k.includes('ADVOGADO')), [[A, String(BEATRIZ)]], `o Bitrix24 só recebe a condição do dono (${JSON.stringify(filtro)})`);
  }
  const antes = c.foto();
  const { linhas } = await calado(async () => {
    for (const filtro of [{ LOGIC: 'OR', [A]: String(RENATA) }, { LOGIC: 'OR', '>ID': 0 }, { 0: { [A]: String(RENATA) } }, { [A.toLowerCase()]: String(RENATA) }, { [` ${A}`]: String(RENATA) }, { [`${A} `]: String(RENATA) }]) {
      c.f.chamadas.length = 0;
      assert.equal((await c.chamar(BEATRIZ, 'casos', { ...pedido, filtro })).status, 500, JSON.stringify(filtro));
      assert.equal(c.chamadasDe('crm.deal.list').length, 0, 'filtro com forma estranha nem chega ao Bitrix24');
    }
  });
  assert.ok(linhas.length >= 6);
  assert.equal(c.foto(), antes);
  assert.ok(![semAdvogado, trabDela].some((id) => meus.includes(id)));
});

test('casos: comercial com "próprios" lista pelo UF_CRM_DX_COMERCIAL; outro perfil com "próprios" não vê nada', async (t) => {
  const c = await cena(t), K = dx('COMERCIAL');
  c.db.run("INSERT INTO colaboradores (bitrix_id, nome, perfil, ativo, criado_em, criado_por) VALUES ('999', 'Segundo comercial', 'comercial', 1, ?, 'teste')", AGORA);
  const OUTRO = SEM_PERFIL;                       // o 999 passa a ser um segundo comercial neste teste
  const meus = [c.novoCaso({ funil: 'Trabalhista', etapa: 'Protocolada · processo ativo', comercial: COMERCIAL, advogado: BEATRIZ }), c.novoCaso({ funil: 'Trabalhista', etapa: 'Novo lead', comercial: COMERCIAL })];
  const dele = c.novoCaso({ funil: 'Trabalhista', etapa: 'Protocolada · processo ativo', comercial: OUTRO, advogado: BEATRIZ }), semComercial = c.novoCaso({ funil: 'Trabalhista', etapa: 'Novo lead' });
  const ids = (l) => l.map((x) => x.id).sort();
  const pedido = { funil: 'Trabalhista', modulo: 'acordos' };       // em acordos, comercial e advogado só veem os próprios

  assert.deepEqual(ids(await c.ok(COMERCIAL, 'casos', pedido)), meus);
  assert.deepEqual(ids(await c.ok(OUTRO, 'casos', pedido)), [dele]);
  assert.deepEqual(ids(await c.ok(BEATRIZ, 'casos', pedido)), [meus[0], dele], 'advogada: pelos casos dela, não pelo comercial');
  assert.deepEqual(ids(await c.ok(DIRETOR, 'casos', pedido)), [meus[0], meus[1], dele, semComercial].sort());
  assert.deepEqual(ids(await c.ok(COMERCIAL, 'casos', { funil: 'Trabalhista', modulo: 'leads' })), [meus[0], meus[1], dele, semComercial].sort(), 'no módulo leads o comercial vê todos');
  for (const filtro of [{ [K]: String(OUTRO) }, { [`!${K}`]: String(COMERCIAL) }, { [`@${K}`]: [String(OUTRO), String(COMERCIAL)] }, { [K]: null }, { [`=${K}`]: String(OUTRO), [dx('ADVOGADO')]: String(BEATRIZ) }]) {
    c.f.chamadas.length = 0;
    const lista = ids(await c.ok(COMERCIAL, 'casos', { ...pedido, filtro }));
    assert.ok(lista.every((id) => meus.includes(id)), `filtro ${JSON.stringify(filtro)} deixou passar caso de outro`);
    assert.deepEqual(Object.entries(c.chamadasDe('crm.deal.list')[0].params.filter).filter(([k]) => k.includes('COMERCIAL')), [[K, String(COMERCIAL)]]);
  }
  await c.recusa(404, COMERCIAL, 'casoPorId', dele, { modulo: 'acordos' });
  assert.equal((await c.ok(COMERCIAL, 'casoPorId', dele, { modulo: 'leads' })).caso.id, dele);

  // "próprios" para um perfil que não é dono de caso nenhum: lista vazia e 404, sem perguntar nada ao Bitrix24
  const semBitrix = { negocios() { throw new Error('não era para ir ao Bitrix24'); }, negocio() { throw new Error('não era para ir ao Bitrix24'); } };
  const ctxDe = (u) => ({ u, bx: semBitrix, exige() {}, nivel: () => 'proprios', proprios: () => true });
  for (const u of [{ id: '904', perfil: 'financeiro' }, { id: '903', perfil: 'coord_adm' }, { id: '77', perfil: 'parceira' }, { id: 'abc', perfil: 'advogado' }, { id: '', perfil: 'comercial' }, { id: '0', perfil: 'advogado' },
    { id: '905', perfil: 'constructor' }, { id: '905', perfil: 'toString' }, { id: '905', perfil: '__proto__' }, { id: '905', perfil: undefined }, { id: -905, perfil: 'advogado' }, { id: 905.5, perfil: 'advogado' }]) {
    assert.deepEqual(await C.casos(ctxDe(u), { funil: 'Trabalhista', modulo: 'acordos' }), [], JSON.stringify(u));
    await assert.rejects(C.casoPorId(ctxDe(u), meus[0], { modulo: 'acordos' }), (e) => e.status === 404 && e.message === 'Registro não encontrado.', JSON.stringify(u));
  }
});

test('casoPorId: procura nos dois funis, aplica módulo e dono, e fora disso é sempre 404', async (t) => {
  const c = await cena(t);
  const meu = c.novoCaso({ advogado: BEATRIZ, etapa: 'Com o advogado · conferência' }), dela = c.novoCaso({ advogado: RENATA, etapa: 'Com o advogado · conferência' }), semDono = c.novoCaso();
  const lead = c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', advogado: BEATRIZ, comercial: COMERCIAL });
  const fatura = c.f.novo('Faturas', 'A vencer', { TITLE: 'Pacote', COMPANY_ID: c.RM, OPPORTUNITY: 100 });
  const SUMIU = 'Registro não encontrado.';

  const r = await c.ok(DIRETOR, 'casoPorId', meu, { modulo: 'indicacoes' });
  assert.equal(r.caso.id, meu);
  assert.equal(r.etapaBruta, c.f.etapa('Indicações', 'Com o advogado · conferência'), 'devolve também o negócio bruto');
  assert.equal((await c.ok(DIRETOR, 'casoPorId', String(meu), { modulo: 'indicacoes' })).caso.id, meu, 'o id pode vir como texto');
  assert.equal((await c.ok(DIRETOR, 'casoPorId', lead, { modulo: 'leads' })).caso.funil, 'Trabalhista', 'sem funil: Indicações e depois Trabalhista');
  assert.equal((await c.ok(DIRETOR, 'casoPorId', lead, { modulo: 'leads', funil: 'Trabalhista' })).caso.id, lead);
  assert.equal(await c.recusa(404, DIRETOR, 'casoPorId', lead, { modulo: 'leads', funil: 'Indicações' }), SUMIU, 'com funil, só nele');
  await c.recusa(404, DIRETOR, 'casoPorId', meu, { modulo: 'indicacoes', funil: 'Trabalhista' });
  c.f.chamadas.length = 0;
  await c.ok(COORD_ADM, 'casoPorId', meu, { modulo: 'indicacoes' });
  assert.equal(c.chamadasDe('crm.deal.get').length, 1, 'uma leitura só, mesmo sem dizer o funil');

  // id que não é inteiro positivo, que não existe, ou que é de outro funil
  for (const ruim of ['abc', 0, -3, 1.5, '1; DROP TABLE prazos', '', null, [meu], { id: meu }, true, 999999, fatura, '1e3', ' ']) assert.equal(await c.recusa(404, DIRETOR, 'casoPorId', ruim, { modulo: 'indicacoes' }), SUMIU, JSON.stringify(ruim));

  // dono: a advogada abre o dela; o de outra e o que não tem advogado, para ela, não existem (404, nunca 403)
  assert.equal((await c.ok(BEATRIZ, 'casoPorId', meu, { modulo: 'indicacoes' })).caso.advogadoId, '905');
  assert.equal((await c.ok(BEATRIZ, 'casoPorId', lead, { modulo: 'leads' })).caso.id, lead);
  assert.equal(await c.recusa(404, BEATRIZ, 'casoPorId', dela, { modulo: 'indicacoes' }), SUMIU);
  await c.recusa(404, BEATRIZ, 'casoPorId', semDono, { modulo: 'indicacoes' });
  await c.recusa(404, RENATA, 'casoPorId', lead, { modulo: 'leads' });
  await c.recusa(404, RENATA, 'casoPorId', meu, { modulo: 'prazos' });
  // quem não tem o módulo recebe o mesmo 404, e o Bitrix24 nem é consultado
  c.f.chamadas.length = 0;
  for (const [usuario, modulo, id] of [[FINANCEIRO, 'indicacoes', meu], [COMERCIAL, 'indicacoes', meu], [FINANCEIRO, 'leads', lead], [COORD_ADM, 'dre', meu]]) assert.equal(await c.recusa(404, usuario, 'casoPorId', id, { modulo }), SUMIU);
  assert.equal(c.chamadasDe('crm.deal.get').length, 0);
  assert.equal((await c.chamar(SEM_PERFIL, 'casoPorId', meu, { modulo: 'indicacoes' })).status, 403, 'sem perfil nenhum, quem barra é o núcleo');
  // Bitrix24 fora do ar não se confunde com "não existe"
  c.f.falhar('crm.deal.get');
  const { r: fora, linhas } = await calado(() => c.chamar(DIRETOR, 'casoPorId', meu, { modulo: 'indicacoes' }));
  assert.equal(fora.status, 502);
  assert.ok(linhas.length >= 1);
  // módulo ou funil que não existem são defeito de quem chamou
  const { r: defeitos } = await calado(async () => [(await c.chamar(DIRETOR, 'casoPorId', meu, { modulo: 'nao_existe' })).status, (await c.chamar(DIRETOR, 'casoPorId', meu, {})).status, (await c.chamar(DIRETOR, 'casoPorId', meu, { modulo: 'indicacoes', funil: 'Faturas' })).status]);
  assert.deepEqual(defeitos, [500, 500, 500]);
});

// O comercial tem o módulo de leads e não o de Indicações (seção 7: nem as pastas). Pelos módulos que ele tem e que alcançam casos
// dos dois funis (prazos, acordos, desempenho), o caso de Indicações também não existe para ele — nem quando é o dono dele no
// Bitrix24 (UF_CRM_DX_COMERCIAL). Quem tem os dois módulos continua igual, e o financeiro, que não tem módulo de funil nenhum e
// chega aos casos pelas faturas e pelos acordos, também.
test('casos e casoPorId: o caso de um funil cujo módulo o perfil não tem não existe para ele (o comercial e Indicações), por qualquer módulo', async (t) => {
  const c = await cena(t);
  const ind = c.novoCaso({ etapa: 'Protocolada · processo ativo', advogado: BEATRIZ, comercial: COMERCIAL });
  const trab = c.novoCaso({ funil: 'Trabalhista', etapa: 'Protocolada · processo ativo', advogado: BEATRIZ, comercial: COMERCIAL });
  const SUMIU = 'Registro não encontrado.';
  const ids = (l) => l.map((x) => x.id).sort();
  for (const modulo of ['leads', 'prazos', 'acordos', 'desempenho']) {
    assert.equal(await c.recusa(404, COMERCIAL, 'casoPorId', ind, { modulo }), SUMIU, modulo);
    c.f.chamadas.length = 0;
    assert.equal(await c.recusa(404, COMERCIAL, 'casoPorId', ind, { modulo, funil: 'Indicações' }), SUMIU, modulo);
    assert.deepEqual(await c.ok(COMERCIAL, 'casos', { funil: 'Indicações', modulo }), [], modulo);
    assert.deepEqual(c.f.chamadas.filter((x) => x.metodo.startsWith('crm.deal.')), [], `${modulo}: pedido o funil que ele não tem, o Bitrix24 nem é consultado`);
    assert.equal((await c.ok(COMERCIAL, 'casoPorId', trab, { modulo })).caso.id, trab, `${modulo}: o trabalhista continua`);
    assert.deepEqual(ids(await c.ok(COMERCIAL, 'casos', { funil: 'Trabalhista', modulo })), [trab], modulo);
  }
  for (const [usuario, modulo] of [[DIRETOR, 'prazos'], [COORD_TEC, 'acordos'], [COORD_ADM, 'prazos'], [BEATRIZ, 'acordos'], [BEATRIZ, 'indicacoes'], [FINANCEIRO, 'acordos']]) {
    assert.equal((await c.ok(usuario, 'casoPorId', ind, { modulo })).caso.id, ind, `${usuario} ${modulo}`);
    assert.deepEqual(ids(await c.ok(usuario, 'casos', { funil: 'Indicações', modulo })), [ind], `${usuario} ${modulo}`);
  }
});

// ================= ações possíveis =================
test('acoesPossiveis: só o que ESTE usuário pode fazer NESTA etapa', async (t) => {
  const c = await cena(t);
  const acoes = async (usuario, id, modulo = 'indicacoes') => (await c.ok(usuario, 'casoPorId', id, { modulo })).acoes;
  const anuencia = c.novoCaso({ etapa: 'Aguardando anuência do cliente' }), fila = c.novoCaso({ etapa: 'Aguardando distribuição' });
  const conferencia = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ }), ativo = c.novoCaso({ etapa: 'Em defesa · processo ativo', advogado: BEATRIZ, TESE: 'Defesa da empresa' });
  const encerrado = c.novoCaso({ etapa: 'Encerrada com êxito', advogado: BEATRIZ });

  assert.deepEqual(await acoes(COORD_ADM, anuencia), ['anuencia-sim', 'anuencia-nao']);
  assert.deepEqual(await acoes(DIRETOR, anuencia), ['anuencia-sim', 'anuencia-nao', 'cancelar']);
  assert.deepEqual(await acoes(COORD_ADM, fila), [], 'a coordenação administrativa não distribui');
  assert.deepEqual(await acoes(COORD_TEC, fila), ['distribuir', 'reprovar']);
  assert.deepEqual(await acoes(BEATRIZ, conferencia), ['aceitar-pasta', 'devolver-pasta', 'reprovar'], 'a advogada do caso não redistribui');
  assert.deepEqual(await acoes(DIRETOR, conferencia), ['aceitar-pasta', 'devolver-pasta', 'reprovar', 'redistribuir']);
  assert.deepEqual(await acoes(COORD_ADM, conferencia), []);
  assert.deepEqual(await acoes(BEATRIZ, ativo), ['movimentar', 'encerrar']);
  assert.deepEqual(await acoes(COORD_TEC, ativo), ['movimentar', 'encerrar', 'redistribuir']);
  for (const usuario of [COORD_TEC, COORD_ADM, BEATRIZ]) assert.deepEqual(await acoes(usuario, encerrado), [], 'caso encerrado não tem ação');
  assert.deepEqual(await acoes(DIRETOR, encerrado), ['reabrir-caso'], 'só a diretoria reabre');
  const comSim = c.novoCaso({ etapa: 'Aguardando distribuição', ANURESP: 'SIM', ANUEM: AGORA }), comNumero = c.novoCaso({ etapa: 'Protocolada · processo ativo', advogado: BEATRIZ, PROCESSO: CNJ });
  assert.deepEqual(await acoes(COORD_TEC, comSim), ['desfazer-anuencia', 'distribuir', 'reprovar']);
  assert.deepEqual(await acoes(BEATRIZ, comNumero), ['movimentar', 'encerrar', 'corrigir-processo']);

  const novo = c.novoCaso({ funil: 'Trabalhista', etapa: 'Novo lead' }), docs = c.novoCaso({ funil: 'Trabalhista', etapa: 'Documentos pendentes', comercial: COMERCIAL });
  const pasta = c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', advogado: BEATRIZ, comercial: COMERCIAL });
  const conferida = c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', advogado: BEATRIZ, ACEITEEM: AGORA, LIMPROT: '2026-12-30' });
  const fora = c.novoCaso({ funil: 'Trabalhista', etapa: 'Desqualificado', comercial: COMERCIAL });
  assert.deepEqual(await acoes(COMERCIAL, novo, 'leads'), ['qualificar', 'desqualificar']);
  assert.deepEqual(await acoes(COMERCIAL, docs, 'leads'), ['enviar-pasta', 'desqualificar']);
  assert.deepEqual(await acoes(COMERCIAL, pasta, 'leads'), [], 'com a advogada, o comercial só acompanha');
  assert.deepEqual(await acoes(BEATRIZ, pasta, 'leads'), ['devolver-comercial', 'conferir-iniciar', 'protocolar']);
  assert.deepEqual(await acoes(BEATRIZ, conferida, 'leads'), ['devolver-comercial', 'protocolar'], 'pasta já conferida não oferece "conferir e iniciar" de novo');
  assert.deepEqual(await acoes(DIRETOR, fora, 'leads'), ['reabrir-lead']);
  assert.deepEqual(await acoes(COMERCIAL, fora, 'leads'), [], 'reabrir é da advogada, da coordenação técnica e da diretoria');
  assert.deepEqual(await acoes(COORD_ADM, novo, 'leads'), []);

  // advogada que não é a do caso: mesmo com o caso em mãos, só entram as ações de "qualquer advogado"
  const ctxDe = (id, perfil) => ({ u: { id, perfil } });
  const casoDe = (funil, etapa, advogadoId = '905', aceiteEm = '') => ({ funil, etapa, advogadoId, aceiteEm });
  assert.deepEqual(C.acoesPossiveis(ctxDe('907', 'advogado'), casoDe('Indicações', 'Com o advogado · conferência')), []);
  assert.deepEqual(C.acoesPossiveis(ctxDe('905', 'advogado'), casoDe('Indicações', 'Com o advogado · conferência', '')), [], 'caso sem advogado não é de advogado nenhum');
  assert.deepEqual(C.acoesPossiveis(ctxDe('907', 'advogado'), casoDe('Trabalhista', 'Documentos pendentes')), ['desqualificar']);
  assert.deepEqual(C.acoesPossiveis(ctxDe('907', 'advogado'), casoDe('Trabalhista', 'Desqualificado')), ['reabrir-lead']);
  assert.deepEqual(C.acoesPossiveis(ctxDe(905, 'advogado'), casoDe('Trabalhista', 'Pasta com a advogada')), ['devolver-comercial', 'conferir-iniciar', 'protocolar'], 'o id do usuário pode vir em número');
  for (const ruim of [null, undefined, 'caso', [], {}, { funil: 'Faturas', etapa: 'A vencer' }, { funil: 'constructor', etapa: 'x' }, { funil: 'Indicações' }]) assert.deepEqual(C.acoesPossiveis(ctxDe('901', 'diretor'), ruim), []);
});

// ================= transições: recusas =================
test('transição: perfil que a tabela não lista recebe 403; advogada que não é a do caso recebe 404; nada é gravado', async (t) => {
  const c = await cena(t);
  for (const [funil, tabela] of Object.entries(CONTRATO)) {
    for (const [acao, linha] of Object.entries(tabela)) {
      const id = c.novoCaso({ funil, etapa: linha.de[0], advogado: BEATRIZ, comercial: COMERCIAL });
      for (const [perfil, usuario] of Object.entries(USUARIO_DO_PERFIL)) {
        if (!linha.quem.includes(perfil)) assert.equal(await c.recusa(403, usuario, 'transicao', id, acao, {}), 'Seu perfil não tem acesso a esta função.', `${funil} · ${acao} como ${perfil}`);
      }
      if (linha.quem.includes(ADV)) assert.equal(await c.recusa(404, RENATA, 'transicao', id, acao, {}), 'Registro não encontrado.', `${funil} · ${acao} pela advogada de outro caso`);
      else if (!linha.quem.includes('advogado')) { await c.recusa(403, RENATA, 'transicao', id, acao, {}); await c.recusa(403, BEATRIZ, 'transicao', id, acao, {}); }
      assert.equal((await c.chamar(SEM_PERFIL, 'transicao', id, acao, {})).status, 403, `${funil} · ${acao} sem perfil`);
    }
  }
  // perfil que não faz a ação em funil nenhum é recusado antes de qualquer leitura: a resposta não diz se o caso existe
  c.f.chamadas.length = 0;
  await c.recusa(403, FINANCEIRO, 'transicao', 999999, 'distribuir', { advogadoId: BEATRIZ });
  await c.recusa(403, COMERCIAL, 'transicao', 999999, 'protocolar', {});
  await c.recusa(403, COORD_ADM, 'transicao', 'abc', 'precificar', { valor: 10 });
  assert.equal(c.f.chamadas.length, 0);
  // caso sem advogado não é "do caso" de ninguém
  const semAdvogado = c.novoCaso({ etapa: 'Com o advogado · conferência' });
  await c.recusa(404, BEATRIZ, 'transicao', semAdvogado, 'aceitar-pasta', {});
});

test('transição: fora da etapa de origem é 409 e nada é gravado — todas as ações contra todas as etapas dos dois funis', async (t) => {
  const c = await cena(t);
  for (const [funil, tabela] of Object.entries(CONTRATO)) {
    for (const etapa of ETAPAS[funil].map((e) => e.nome)) {
      const id = c.novoCaso({ funil, etapa, advogado: BEATRIZ, comercial: COMERCIAL }), antes = c.foto();
      for (const [acao, linha] of Object.entries(tabela)) {
        if (linha.de.includes(etapa)) continue;
        const r = await c.chamar(DIRETOR, 'transicao', id, acao, {});
        assert.deepEqual([r.status, r.corpo.erro], [409, MUDOU], `${funil} · ${acao} na etapa "${etapa}"`);
      }
      assert.equal(c.foto(), antes, `uma ação recusada na etapa "${etapa}" do funil ${funil} gravou alguma coisa`);
    }
  }
  // quem estava com a tela velha: a segunda pessoa a distribuir o mesmo caso recebe o 409 e o caso fica com a primeira
  const disputado = c.novoCaso({ etapa: 'Aguardando distribuição' });
  await c.transita(COORD_TEC, disputado, 'distribuir', { advogadoId: BEATRIZ }, 'Com o advogado · conferência');
  assert.equal(await c.recusa(409, DIRETOR, 'transicao', disputado, 'distribuir', { advogadoId: RENATA }), MUDOU);
  assert.equal(c.campo(disputado, 'ADVOGADO'), String(BEATRIZ));
});

test('transição: ação que não existe, id inválido, negócio de outro funil e Bitrix24 fora do ar — nada é gravado', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso({ etapa: 'Aguardando distribuição' }), lead = c.novoCaso({ funil: 'Trabalhista', etapa: 'Novo lead' });
  const fatura = c.f.novo('Faturas', 'A vencer', { TITLE: 'Pacote', COMPANY_ID: c.RM, OPPORTUNITY: 100 });
  for (const acao of ['apagar', '', 'DISTRIBUIR', 'distribuir ', 'constructor', '__proto__', 'toString', null, 7, ['distribuir'], { acao: 'distribuir' }]) {
    assert.equal(await c.recusa(400, DIRETOR, 'transicao', caso, acao, { advogadoId: BEATRIZ }), 'Ação desconhecida.', JSON.stringify(acao));
  }
  // ação de um funil pedida para caso do outro: para essa ação o caso não existe — a mesma resposta de um id que não existe,
  // para a ação não servir de sonda a quem não pode ver aquele funil (o comercial não vê Indicações; a advogada só vê os dela)
  const leadDaBeatriz = c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', advogado: BEATRIZ });
  for (const [usuario, id, acao, dados] of [[DIRETOR, caso, 'qualificar', {}], [DIRETOR, lead, 'distribuir', { advogadoId: BEATRIZ }], [COMERCIAL, caso, 'qualificar', {}], [COMERCIAL, caso, 'desqualificar', { motivo: 'Outro' }],
    [RENATA, leadDaBeatriz, 'aceitar-pasta', {}], [RENATA, caso, 'reabrir-lead', {}], [BEATRIZ, leadDaBeatriz, 'devolver-pasta', { orientacao: 'Falta a procuração assinada.' }]]) {
    assert.equal(await c.recusa(404, usuario, 'transicao', id, acao, dados), 'Registro não encontrado.', `${acao} no caso ${id}`);
    assert.equal(await c.recusa(404, usuario, 'transicao', 999999, acao, dados), 'Registro não encontrado.', `${acao} em caso que não existe`);
  }
  for (const ruim of ['abc', 0, -1, 2.5, '', null, [caso], 999999, fatura, '1 OR 1=1']) assert.equal(await c.recusa(404, DIRETOR, 'transicao', ruim, 'distribuir', { advogadoId: BEATRIZ }), 'Registro não encontrado.', JSON.stringify(ruim));

  // Bitrix24 fora do ar em cada ponto antes da gravação, e na própria gravação: 502 e nenhum rastro (nem histórico, nem auditoria)
  const emConferencia = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ });
  const precificar = c.novoCaso({ etapa: 'Aguardando precificação', TESE: 'Agronegócio' });
  const pronta = c.novoCaso({ funil: 'Trabalhista', etapa: 'Documentos pendentes', comercial: COMERCIAL, CHECKLIST: checklistDe('trabalhista') });
  const ativo = c.novoCaso({ etapa: 'Protocolada · processo ativo', advogado: BEATRIZ });
  const tentativas = [
    [COORD_TEC, caso, 'distribuir', { advogadoId: BEATRIZ }], [BEATRIZ, emConferencia, 'aceitar-pasta', {}], [BEATRIZ, emConferencia, 'devolver-pasta', { orientacao: 'Falta a procuração assinada pelo cliente.' }],
    [COORD_TEC, precificar, 'precificar', { valor: 2500 }], [COMERCIAL, pronta, 'enviar-pasta', { advogadoId: BEATRIZ }], [COMERCIAL, lead, 'qualificar', {}],
    [BEATRIZ, ativo, 'movimentar', { fase: 'Citação' }], [COORD_TEC, ativo, 'redistribuir', { advogadoId: RENATA }], [BEATRIZ, ativo, 'encerrar', { exito: true, motivo: 'Sentença procedente transitada em julgado.' }],
  ];
  c.novoPrazo(ativo);
  for (const metodo of ['crm.deal.get', 'crm.deal.update']) {
    for (const [usuario, id, acao, dados] of tentativas) {
      c.f.falhar(metodo);
      const { r: erro, linhas } = await calado(() => c.recusa(502, usuario, 'transicao', id, acao, dados));
      assert.equal(erro, 'O Bitrix24 não respondeu. Tente de novo em instantes.', `${acao} com ${metodo} fora do ar`);
      assert.ok(linhas.length >= 1, 'a falha fica no log do servidor');
    }
  }
  assert.deepEqual(c.db.all('SELECT * FROM eventos'), [], 'falhou a gravação: nada no histórico');
  assert.deepEqual(c.db.all("SELECT * FROM auditoria WHERE acao LIKE 'casos.%'"), []);
  assert.deepEqual(c.db.all('SELECT advogado_id FROM prazos'), [{ advogado_id: String(BEATRIZ) }], 'o prazo não muda de advogado se a redistribuição não foi gravada');
  // passada a falha, a mesma ação funciona: o caso não ficou pela metade
  await c.transita(COORD_TEC, caso, 'distribuir', { advogadoId: BEATRIZ }, 'Com o advogado · conferência');
});

test('transição: dado inválido é 400 e nada é gravado', async (t) => {
  const c = await cena(t), f = c.f;
  f.usuario({ id: 950, nome: 'Dra. Helena Prado', cargo: 'Advogada', ativo: true });
  c.db.run("INSERT INTO colaboradores (bitrix_id, nome, perfil, ativo, criado_em, criado_por) VALUES ('950', 'Dra. Helena Prado', 'advogado', 0, ?, 'teste')", AGORA);
  const MOTIVO = 'Sentença procedente transitada em julgado.', advogadosRuins = [{}, { advogadoId: '' }, { advogadoId: null }, { advogadoId: 'abc' }, { advogadoId: COMERCIAL }, { advogadoId: DIRETOR }, { advogadoId: SEM_PERFIL },
    { advogadoId: 950 }, { advogadoId: 123456 }, { advogadoId: -905 }, { advogadoId: 905.5 }, { advogadoId: [BEATRIZ] }, { advogadoId: { id: BEATRIZ } }, { advogadoId: "905' OR '1'='1" }];
  const processosRuins = [{}, { processo: CNJ }, { tribunal: 'TJRS — 3ª Vara Cível' }, { processo: '0001234-48.2026.8.21.0001', tribunal: 'TJRS' }, { processo: '123', tribunal: 'TJRS' }, { processo: 12344720268210001, tribunal: 'TJRS' },
    { processo: `${CNJ}9`, tribunal: 'TJRS' }, { processo: [CNJ], tribunal: 'TJRS' }, { processo: CNJ, tribunal: 'x' }, { processo: CNJ, tribunal: texto(161) }, { processo: CNJ, tribunal: 7 }];
  const encerramentosRuins = [{}, { exito: true }, { motivo: MOTIVO }, { exito: 'talvez', motivo: MOTIVO }, { exito: 1, motivo: MOTIVO }, { exito: null, motivo: MOTIVO }, { exito: true, motivo: 'curto' }, { exito: true, motivo: texto(501) },
    { exito: true, motivo: MOTIVO, resultado: 'Sem êxito' }, { exito: false, motivo: MOTIVO, resultado: 'Acordo' }, { exito: false, motivo: MOTIVO, resultado: 'Em curso' }, { exito: true, motivo: MOTIVO, resultado: 'Ganhou' }, { exito: true, motivo: MOTIVO, resultado: 5 }];
  const invalidos = {
    'Indicações': {
      'anuencia-sim': [{}, { como: 'curto' }, { como: 123 }, { como: texto(1001) }, { como: '   \n\t   ' }, { como: ['Cliente confirmou por telefone.'] }, { como: `${texto(9)}\u0000\u0007` }],
      'anuencia-nao': [{ como: 5 }, { como: texto(1001) }, { como: { texto: 'x' } }],
      precificar: [{}, { valor: 0 }, { valor: -10 }, { valor: '0,00' }, { valor: 'abc' }, { valor: '1,2,3' }, { valor: '12.34.56' }, { valor: '1.2345,00' }, { valor: '10,999' }, { valor: 1e12 }, { valor: null }, { valor: '' }, { valor: [100] }, { valor: true },
        { valor: NaN }, { valor: '1e3' }, { valor: '-5' }, { valor: '0x10' }, { valor: { reais: 10 } }, 'texto', ['a'], null, 42],
      distribuir: advogadosRuins,
      'devolver-pasta': [{}, { orientacao: 'curta' }, { orientacao: texto(2001) }, { orientacao: 99 }],
      reprovar: [{}, { motivo: 'curto' }, { motivo: texto(501) }, { motivo: ['a'] }, { motivo: ' \n \n ' }],
      protocolar: processosRuins,
      movimentar: [{}, { fase: 'Fase inventada' }, { fase: 'Audiência inicial' }, { fase: '' }, { fase: ['Citação'] }, { fase: 3 }, { fase: 'Citação', detalhe: texto(501) }, { fase: 'Citação', detalhe: 5 }, { fase: 'Citação', valorCausa: -1 },
        { fase: 'Citação', valorCausa: 'muito' }, { fase: 'Citação', tribunal: 'x' }, { fase: 'Citação', parteContraria: texto(161) }, { fase: 'Citação', tribunal: ['TJRS'] }],
      encerrar: encerramentosRuins,
      redistribuir: [...advogadosRuins, { advogadoId: BEATRIZ }, { advogadoId: String(BEATRIZ) }],
    },
    'Trabalhista': {
      'contrato-assinado': [{ reuniaoEm: 'amanhã' }, { reuniaoEm: '2026-02-30T10:00' }, { reuniaoEm: '2026-12-16' }, { reuniaoEm: '2026-12-16T25:00' }, { reuniaoEm: '2026-12-16 14:30' }, { reuniaoEm: 20261216 }, { reuniaoEm: '1999-12-16T10:00' }, { reuniaoEm: ['2026-12-16T10:00'] }],
      'enviar-pasta': advogadosRuins,
      'devolver-comercial': [{}, { motivo: 'curto' }, { motivo: texto(1001) }, { motivo: 1 }],
      'conferir-iniciar': [{}, { limite: '' }, { limite: '2026-12-13' }, { limite: '14/12/2026' }, { limite: '2026-02-30' }, { limite: 20261230 }, { limite: '2026-12-30T10:00' }, { limite: '2100-01-01' }, { limite: ['2026-12-30'] }],
      protocolar: processosRuins,
      movimentar: [{}, { fase: 'Citação' }, { fase: '' }, { fase: 'distribuído' }, { fase: ['Instrução'] }, { fase: 'Instrução', detalhe: texto(501) }],
      desqualificar: [{}, { motivo: 'Porque sim' }, { motivo: '' }, { motivo: ['Outro'] }, { motivo: 'Outro', detalhe: texto(501) }, { motivo: 'Outro', detalhe: 9 }],
      encerrar: encerramentosRuins,
    },
  };
  for (const [funil, porAcao] of Object.entries(invalidos)) {
    for (const [acao, lista] of Object.entries(porAcao)) {
      const id = c.novoCaso({ funil, etapa: CONTRATO[funil][acao].de[0], advogado: BEATRIZ, comercial: COMERCIAL, ...(funil === 'Trabalhista' ? { CHECKLIST: checklistDe('trabalhista') } : {}) });
      for (const dados of lista) {
        const erro = await c.recusa(400, DIRETOR, 'transicao', id, acao, dados);
        assert.ok(typeof erro === 'string' && erro.length > 8 && !/undefined|\[object/.test(erro), `${funil} · ${acao} com ${JSON.stringify(dados)}: mensagem ruim (${erro})`);
      }
    }
  }
  // as mensagens dizem o que consertar
  const caso = c.novoCaso({ etapa: 'Aguardando precificação', TESE: 'Agronegócio' });
  assert.equal(await c.recusa(400, DIRETOR, 'transicao', caso, 'precificar', {}), 'Valor do orçamento: informe o valor.');
  assert.equal(await c.recusa(400, DIRETOR, 'transicao', caso, 'precificar', { valor: -1 }), 'Valor do orçamento: valor inválido.');
  const fila = c.novoCaso();
  assert.equal(await c.recusa(400, DIRETOR, 'transicao', fila, 'distribuir', { advogadoId: COMERCIAL }), 'Advogado: escolha um advogado ativo.');
  assert.equal(await c.recusa(400, DIRETOR, 'transicao', fila, 'reprovar', { motivo: 'curto' }), 'Motivo: escreva pelo menos 10 caracteres.');
});

test('transição: o texto digitado sai sem marcas de direção, e só com caracteres invisíveis é texto vazio (o leitor do domínio)', async (t) => {
  const c = await cena(t);
  const id = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ });
  const INVISIVEIS = '\u200B\u2066\u2069\u202E\u202C\u3164\u2800\u00AD';
  assert.equal(await c.recusa(400, BEATRIZ, 'transicao', id, 'reprovar', { motivo: INVISIVEIS.repeat(3) }), 'Motivo: preencha.');
  assert.equal(await c.recusa(400, BEATRIZ, 'transicao', id, 'reprovar', { motivo: ` ${INVISIVEIS}\n\t ` }), 'Motivo: preencha.');
  assert.equal(await c.recusa(400, BEATRIZ, 'transicao', id, 'reprovar', { motivo: '\u202Eab\u202C\u200B'.repeat(4) }), 'Motivo: escreva pelo menos 10 caracteres.', 'o mínimo conta só o que se lê');
  // a marca que inverte a direção do texto (U+202E e companhia) sai antes de gravar: no Bitrix24, no histórico e para a parceira
  const r = await c.transita(BEATRIZ, id, 'reprovar', { motivo: 'Documentos \u202Eilegíveis\u202C e contrato \u2066sem\u2069 assinatura.' }, 'Reprovada');
  const limpo = 'Documentos ilegíveis e contrato sem assinatura.';
  assert.equal(r.campos[dx('MOTENC')], limpo);
  assert.equal(r.auditada.detalhe.motivo, limpo);
  assert.equal(c.evento(id, 'Indicação reprovada').texto, limpo);
  assert.equal(c.paraParceira(id).pop(), `${B.MARCA_DEXSATA} A indicação foi reprovada pelo escritório. Motivo: ${limpo}`);
  // opcional só com invisíveis vale como "não escreveu"
  const lead = c.novoCaso({ funil: 'Trabalhista', etapa: 'Novo lead', comercial: COMERCIAL });
  await c.transita(COMERCIAL, lead, 'desqualificar', { motivo: 'Outro', detalhe: INVISIVEIS }, 'Desqualificado', { funil: 'Trabalhista' });
  assert.equal(c.evento(lead, 'Lead desqualificado').texto, 'Outro');
});

// ================= transições: funil Indicações =================
test('anuência: SIM segue para precificação ou distribuição conforme a tese; NÃO encerra e avisa a parceira', async (t) => {
  const c = await cena(t), f = c.f;
  const como = 'Cliente confirmou por telefone às 10h, falando com a Patrícia.';
  for (const tese of CAMPOS.negocio.TESE.lista.filter((x) => x !== 'Trabalhista')) {
    const id = c.novoCaso({ etapa: 'Aguardando anuência do cliente', TESE: tese, ANURESP: 'Sem resposta' });
    const para = COM_ORCAMENTO.includes(tese) ? 'Aguardando precificação' : 'Aguardando distribuição';
    const { campos, auditada } = await c.transita(COORD_ADM, id, 'anuencia-sim', { como }, para);
    assert.deepEqual(Object.keys(campos).sort(), ['STAGE_ID', dx('ANUEM'), dx('ANURESP')].sort(), `${tese}: só o que a tabela manda gravar`);
    assert.equal(c.campo(id, 'ANURESP'), f.lista('ANURESP', 'SIM'));
    assert.equal(c.campo(id, 'ANUEM'), instanteUf(AGORA));
    const e = c.evento(id, 'Anuência do cliente: SIM');
    assert.deepEqual([e.tipo, e.texto, e.quem_id, e.quem_nome], ['cliente', como, String(COORD_ADM), 'Patrícia Rocha']);
    assert.deepEqual(auditada.detalhe, { de: 'Aguardando anuência do cliente', para });
    assert.deepEqual(c.paraParceira(id), [], 'o SIM não gera mensagem para a parceira');
  }

  const nao = c.novoCaso({ etapa: 'Aguardando anuência do cliente', ANURESP: 'Sem resposta' });
  const { campos, auditada } = await c.transita(DIRETOR, nao, 'anuencia-nao', {}, 'Cliente respondeu NÃO');
  assert.deepEqual(Object.keys(campos).sort(), ['STAGE_ID', dx('ANUEM'), dx('ANURESP')].sort());
  assert.equal(c.campo(nao, 'ANURESP'), f.lista('ANURESP', 'NÃO'));
  assert.equal(c.campo(nao, 'ANUEM'), instanteUf(AGORA));
  assert.equal(c.bruto(nao).STAGE_SEMANTIC_ID, 'F', 'etapa de perda');
  assert.equal(c.evento(nao, 'Anuência do cliente: NÃO').tipo, 'cliente');
  const [mensagem] = c.paraParceira(nao);
  assert.match(mensagem, /^\[Para a parceira\] O cliente respondeu NÃO ao pedido de anuência/);
  assert.equal(c.paraParceira(nao).length, 1, 'uma mensagem só para a parceira');
  // a parceira lê a mensagem no Portal, na conversa do caso
  const noPortal = await c.portal.caso(c.RM, nao);
  assert.equal(noPortal.etapa, 'Cliente respondeu NÃO');
  assert.deepEqual(noPortal.observacoes.map((m) => [m.de, m.texto]), [['dexsata', mensagem.slice('[Para a parceira] '.length)]]);
  const comentario = [...f.comentarios.values()].find((x) => x.COMMENT === mensagem);
  assert.equal(auditada.detalhe.comentario, Number(comentario.ID), 'a auditoria guarda qual foi o comentário');

  // com "como" (opcional no NÃO) e em caso sem parceira (cadastro manual): não há a quem avisar
  const manual = c.novoCaso({ etapa: 'Aguardando anuência do cliente', empresa: 0 });
  await c.transita(COORD_TEC, manual, 'anuencia-nao', { como: 'Disse que não reconhece a dívida.' }, 'Cliente respondeu NÃO');
  assert.equal(c.evento(manual, 'Anuência do cliente: NÃO').texto, 'Disse que não reconhece a dívida.');
  assert.deepEqual(c.paraParceira(manual), []);
});

test('precificar: grava o orçamento como o Portal lê, avisa a parceira, e ela aprova no Portal', async (t) => {
  const c = await cena(t), f = c.f;
  const id = c.novoCaso({ etapa: 'Aguardando precificação', TESE: 'Agronegócio', ORCSIT: 'Aguardando' });
  const { campos, auditada } = await c.transita(COORD_TEC, id, 'precificar', { valor: '2.500,00' }, 'Orçamento para aprovar');
  assert.deepEqual(Object.keys(campos).sort(), ['STAGE_ID', dx('ORCEM'), dx('ORCSIT'), dx('ORCVALOR')].sort());
  assert.equal(c.campo(id, 'ORCVALOR'), '2500|BRL');
  assert.equal(c.campo(id, 'ORCSIT'), f.lista('ORCSIT', 'Enviado'));
  assert.equal(c.campo(id, 'ORCEM'), instanteUf(AGORA));
  assert.equal(auditada.detalhe.valor, 2500);
  const e = c.evento(id, 'Orçamento enviado para aprovação');
  assert.deepEqual([e.tipo, e.texto], ['parceira', 'R$ 2.500,00']);
  assert.deepEqual(c.paraParceira(id), ['[Para a parceira] O orçamento deste caso está disponível: R$ 2.500,00. Aprove ou recuse o orçamento no Portal para o caso seguir.']);

  const noPortal = await c.portal.caso(c.RM, id);
  assert.deepEqual([noPortal.etapa, noPortal.orcamentoValor, noPortal.orcamentoSituacao], ['Orçamento para aprovar', 2500, 'Enviado']);
  assert.equal(noPortal.observacoes.length, 1);
  assert.equal((await c.portal.acaoCaso(c.RM, id, 'aprovar-orcamento', AGORA)).etapa, 'Aguardando distribuição', 'o caso segue do Portal para a distribuição');
  await c.transita(DIRETOR, id, 'distribuir', { advogadoId: BEATRIZ }, 'Com o advogado · conferência');

  // os jeitos de escrever o valor: número, com ponto decimal e como se digita em reais
  for (const [valor, gravado] of [[1234.5, '1234.5|BRL'], ['1234.56', '1234.56|BRL'], ['980', '980|BRL'], ['1.234,56', '1234.56|BRL'], ['R$ 12.000', '12000|BRL'], ['750,5', '750.5|BRL'], [0.01, '0.01|BRL'], [1999.999, '2000|BRL']]) {
    const outro = c.novoCaso({ etapa: 'Aguardando precificação', TESE: 'Exibição de documentos' });
    await c.transita(DIRETOR, outro, 'precificar', { valor }, 'Orçamento para aprovar');
    assert.equal(c.campo(outro, 'ORCVALOR'), gravado, `valor ${JSON.stringify(valor)}`);
  }

  // caso sem parceira (cadastro manual): a tabela vale, mas ninguém aprova pelo Portal — quem precificou fica sabendo
  const manual = c.novoCaso({ etapa: 'Aguardando precificação', TESE: 'Revisão de imóveis', empresa: 0 });
  assert.deepEqual(await c.ok(COORD_TEC, 'transicao', manual, 'precificar', { valor: 900 }),
    { etapa: 'Orçamento para aprovar', avisos: ['Este caso não tem empresa parceira: não há quem aprove o orçamento pelo Portal.'] });
  c.naEtapa(manual, 'Indicações', 'Orçamento para aprovar');
  assert.equal(c.campo(manual, 'ORCVALOR'), '900|BRL');
  assert.deepEqual(c.paraParceira(manual), []);
  assert.deepEqual(c.auditoria('casos.precificar', manual)[0].detalhe, { valor: 900, de: 'Aguardando precificação', para: 'Orçamento para aprovar', semParceira: true });
});

test('distribuir e redistribuir: advogado, responsável e data; os prazos abertos do caso acompanham o novo advogado', async (t) => {
  const c = await cena(t);
  const id = c.novoCaso({ etapa: 'Aguardando distribuição' });
  const { campos, auditada } = await c.transita(COORD_TEC, id, 'distribuir', { advogadoId: String(BEATRIZ) }, 'Com o advogado · conferência');
  assert.deepEqual(Object.keys(campos).sort(), ['ASSIGNED_BY_ID', 'STAGE_ID', dx('ADVOGADO'), dx('DISTEM')].sort());
  assert.deepEqual([c.campo(id, 'ADVOGADO'), c.bruto(id).ASSIGNED_BY_ID, c.campo(id, 'DISTEM')], ['905', '905', instanteUf(AGORA)]);
  const e = c.evento(id, 'Pasta distribuída');
  assert.deepEqual([e.tipo, e.texto, e.quem_id], ['coordenador', 'Para Dra. Beatriz Lopes', String(COORD_TEC)]);
  assert.deepEqual(auditada.detalhe, { de: 'Aguardando distribuição', para: 'Com o advogado · conferência', advogadoId: '905' });
  assert.deepEqual(c.paraParceira(id), []);
  assert.deepEqual((await c.ok(BEATRIZ, 'casos', { funil: 'Indicações', modulo: 'indicacoes' })).map((x) => x.id), [id], 'o caso passa a aparecer para a advogada');

  // redistribuição a partir de cada etapa em que ela vale: a etapa não muda
  for (const etapa of CONTRATO['Indicações'].redistribuir.de) {
    const caso = c.novoCaso({ etapa, advogado: BEATRIZ, DISTEM: '2026-12-01T12:00:00Z' }), outroCaso = c.novoCaso({ etapa, advogado: BEATRIZ });
    const abertos = [c.novoPrazo(caso), c.novoPrazo(caso, { status: 'com_supervisor', tipo: 'Apelação' }), c.novoPrazo(caso, { advogado_id: '908', advogado_nome: 'Dr. André Melo' }),
      c.novoPrazo(caso, { advogado_id: null, advogado_nome: null, tipo: 'Manifestação' })];       // prazo que ficou sem advogado também vai
    const fechados = [c.novoPrazo(caso, { status: 'cumprido', cumprido_em: AGORA }), c.novoPrazo(caso, { status: 'cancelado' })], alheio = c.novoPrazo(outroCaso);
    const r = await c.transita(DIRETOR, caso, 'redistribuir', { advogadoId: RENATA }, etapa);
    assert.deepEqual(Object.keys(r.campos).sort(), ['ASSIGNED_BY_ID', dx('ADVOGADO'), dx('DISTEM')].sort(), 'sem mudança de etapa');
    assert.deepEqual([c.campo(caso, 'ADVOGADO'), c.bruto(caso).ASSIGNED_BY_ID, c.campo(caso, 'DISTEM')], ['907', '907', instanteUf(AGORA)]);
    const prazo = (n) => c.db.get('SELECT advogado_id, status FROM prazos WHERE id = ?', n);
    for (const n of abertos) assert.equal(prazo(n).advogado_id, '907', 'prazo aberto do caso passa ao novo advogado');
    for (const n of fechados) assert.equal(prazo(n).advogado_id, '905', 'prazo cumprido ou cancelado fica como está');
    assert.equal(prazo(alheio).advogado_id, '905', 'prazo de outro caso não é tocado');
    assert.deepEqual(r.auditada.detalhe, { de: etapa, para: etapa, advogadoAnterior: '905', advogadoId: '907', prazosTransferidos: 4 });
    assert.deepEqual([c.evento(caso, 'Caso redistribuído').tipo, c.evento(caso, 'Caso redistribuído').texto], ['coordenador', 'De Dra. Beatriz Lopes para Dra. Renata Moura']);
    // o caso muda de mãos: a antiga advogada deixa de alcançá-lo, a nova passa a agir
    await c.recusa(404, BEATRIZ, 'casoPorId', caso, { modulo: 'indicacoes' });
    await c.recusa(404, BEATRIZ, 'transicao', caso, 'reprovar', { motivo: 'Tentativa de quem já não é do caso.' });
    assert.equal((await c.ok(RENATA, 'casoPorId', caso, { modulo: 'indicacoes' })).caso.advogado, 'Dra. Renata Moura');
  }
});

test('aceitar a pasta: limite de protocolo em dias úteis e o prazo da peça; na defesa, contestação com o prazo fatal da defesa', async (t) => {
  const c = await cena(t);
  const id = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ });
  const { campos, auditada } = await c.transita(BEATRIZ, id, 'aceitar-pasta', {}, 'Aprovada · em elaboração');
  assert.deepEqual(Object.keys(campos).sort(), ['STAGE_ID', dx('ACEITEEM'), dx('LIMPROT')].sort());
  assert.equal(c.campo(id, 'ACEITEEM'), instanteUf(AGORA));
  assert.equal(c.campo(id, 'LIMPROT'), dataUf('2026-12-21'), 'segunda 14/12 + 5 dias úteis = segunda 21/12');
  const [prazo] = c.prazosDe(id);
  assert.equal(c.prazosDe(id).length, 1);
  assert.deepEqual([prazo.tipo, prazo.advogado_id, prazo.inicio, prazo.data_interna, prazo.data_fatal, prazo.status, prazo.auto], ['Petição inicial', '905', HOJE, '2026-12-21', '2026-12-21', 'aberto', 1]);
  assert.deepEqual(auditada.detalhe, { de: 'Com o advogado · conferência', para: 'Aprovada · em elaboração', limite: '2026-12-21', prazoId: prazo.id });
  const e = c.evento(id, 'Pasta conferida e aceita');
  assert.deepEqual([e.tipo, e.texto, e.quem_id], ['documento', 'Limite de protocolo: 21/12/2026', String(BEATRIZ)]);
  assert.equal((await c.portal.caso(c.RM, id)).etapa, 'Aprovada · em elaboração');
  assert.equal(B.dia((await c.portal.caso(c.RM, id)).limiteProtocolo), '2026-12-21', 'o Portal mostra o mesmo limite');
  assert.equal(await c.recusa(409, BEATRIZ, 'transicao', id, 'aceitar-pasta', {}), MUDOU, 'aceitar duas vezes não cria dois prazos');

  // a coordenação aceita em nome da advogada: o prazo é da advogada do caso, não de quem clicou
  const pelaCoordenacao = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: RENATA, URGENTE: true });
  await c.transita(COORD_TEC, pelaCoordenacao, 'aceitar-pasta', {}, 'Aprovada · em elaboração');
  assert.deepEqual(c.prazosDe(pelaCoordenacao).map((p) => [p.tipo, p.advogado_id, p.prioridade]), [['Petição inicial', '907', 'P1']], 'caso urgente nasce com prioridade P1');
  assert.equal(prazo.prioridade, 'P2');

  // defesa: contestação com fatal = prazo de defesa; o limite de protocolo nunca passa dele
  const folgada = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ, cliente: '', TESE: 'Defesa da empresa', PRZDEFESA: '2026-12-30' });
  await c.transita(BEATRIZ, folgada, 'aceitar-pasta', {}, 'Aprovada · em elaboração');
  assert.deepEqual(c.prazosDe(folgada).map((p) => [p.tipo, p.data_interna, p.data_fatal, p.advogado_id]), [['Contestação', '2026-12-21', '2026-12-30', '905']]);
  assert.equal(c.campo(folgada, 'LIMPROT'), dataUf('2026-12-21'));
  const apertada = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ, cliente: '', TESE: 'Defesa da empresa', PRZDEFESA: '2026-12-17' });
  await c.transita(DIRETOR, apertada, 'aceitar-pasta', {}, 'Aprovada · em elaboração');
  assert.deepEqual(c.prazosDe(apertada).map((p) => [p.tipo, p.data_interna, p.data_fatal]), [['Contestação', '2026-12-17', '2026-12-17']]);
  assert.equal(c.campo(apertada, 'LIMPROT'), dataUf('2026-12-17'), 'o limite de protocolo não passa do prazo de defesa');
  const semPrazoDeDefesa = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ, cliente: '', TESE: 'Defesa da empresa' });
  await c.transita(BEATRIZ, semPrazoDeDefesa, 'aceitar-pasta', {}, 'Aprovada · em elaboração');
  assert.deepEqual(c.prazosDe(semPrazoDeDefesa).map((p) => [p.tipo, p.data_interna, p.data_fatal]), [['Contestação', '2026-12-21', '2026-12-21']]);

  // o parâmetro do escritório manda no número de dias
  await c.param('dias_protocolo', 7);
  const comSete = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ });
  await c.transita(BEATRIZ, comSete, 'aceitar-pasta', {}, 'Aprovada · em elaboração');
  assert.equal(c.campo(comSete, 'LIMPROT'), dataUf('2026-12-23'));
  assert.equal(c.prazosDe(comSete)[0].data_fatal, '2026-12-23');

  // caso que chegou à conferência sem advogado (mexido à mão no Bitrix24): não dá para criar o prazo de ninguém
  const semAdvogado = c.novoCaso({ etapa: 'Com o advogado · conferência' });
  assert.match(await c.recusa(409, DIRETOR, 'transicao', semAdvogado, 'aceitar-pasta', {}), /sem advogado responsável/);
});

test('aceitar a pasta: feriado e fim de semana não contam no limite de protocolo', async (t) => {
  const c = await cena(t, { agora: '2026-12-21T15:00:00.000Z' });      // segunda, 21/12: o Natal cai na sexta
  const id = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ });
  await c.transita(BEATRIZ, id, 'aceitar-pasta', {}, 'Aprovada · em elaboração');
  assert.equal(c.campo(id, 'LIMPROT'), dataUf('2026-12-29'), '22, 23, 24, (25 é feriado), 28 e 29');
  assert.deepEqual(c.prazosDe(id).map((p) => [p.inicio, p.data_interna, p.data_fatal]), [['2026-12-21', '2026-12-29', '2026-12-29']]);

  // tarde da noite em Brasília ainda é o mesmo dia (em UTC já seria o dia seguinte)
  const noite = await cena(t, { agora: '2026-12-19T02:30:00.000Z' });  // sexta, 18/12, 23h30 em Brasília
  const outro = noite.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ });
  await noite.transita(BEATRIZ, outro, 'aceitar-pasta', {}, 'Aprovada · em elaboração');
  assert.equal(noite.campo(outro, 'LIMPROT'), dataUf('2026-12-28'), 'sexta 18/12 + 5 dias úteis, pulando o Natal');
  assert.equal(noite.prazosDe(outro)[0].inicio, '2026-12-18');
});

test('devolver a pasta e reprovar: a orientação e o motivo chegam à parceira pelo Portal', async (t) => {
  const c = await cena(t);
  const orientacao = 'Falta a procuração assinada e o comprovante de residência está ilegível.\nReenvie os dois em PDF.';
  const id = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ });
  const { campos, auditada } = await c.transita(BEATRIZ, id, 'devolver-pasta', { orientacao }, 'Devolvida · complementar documentos');
  assert.deepEqual(Object.keys(campos), ['STAGE_ID'], 'a devolução só muda a etapa');
  const e = c.evento(id, 'Pasta devolvida para complementar documentos');
  assert.deepEqual([e.tipo, e.texto, e.quem_id], ['parceira', orientacao, String(BEATRIZ)]);
  const noPortal = await c.portal.caso(c.RM, id);
  assert.equal(noPortal.etapa, 'Devolvida · complementar documentos');
  assert.equal(noPortal.observacoes.length, 1);
  assert.equal(noPortal.observacoes[0].de, 'dexsata');
  assert.ok(noPortal.observacoes[0].texto.startsWith('A pasta foi devolvida para complementação de documentos.') && noPortal.observacoes[0].texto.includes(orientacao));
  assert.ok(auditada.detalhe.comentario > 0);

  const motivo = 'Contrato quitado há mais de dez anos:   pretensão\nprescrita.';
  const naConferencia = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ });
  const r = await c.transita(BEATRIZ, naConferencia, 'reprovar', { motivo }, 'Reprovada');
  assert.deepEqual(Object.keys(r.campos).sort(), ['STAGE_ID', dx('MOTENC')].sort());
  assert.equal(c.campo(naConferencia, 'MOTENC'), 'Contrato quitado há mais de dez anos: pretensão prescrita.', 'o motivo fica numa linha só, como o campo do Bitrix24');
  assert.equal(c.evento(naConferencia, 'Indicação reprovada').tipo, 'parceira');
  assert.deepEqual(c.paraParceira(naConferencia), ['[Para a parceira] A indicação foi reprovada pelo escritório. Motivo: Contrato quitado há mais de dez anos: pretensão prescrita.']);
  // no histórico do caso (D.historico.doCaso) aparecem o evento e a mensagem, esta com o nome de quem reprovou: é pelo id do
  // comentário, guardado na auditoria da transição, que o serviço sabe quem escreveu
  const historia = await c.ok(COORD_TEC, 'historico', naConferencia);
  assert.deepEqual(historia.filter((h) => h.origem !== 'negocio').map((h) => [h.origem, h.tipo, h.titulo, h.quem, h.paraParceira]),
    [['crm', 'parceira', 'Indicação reprovada', 'Dra. Beatriz Lopes', false], ['dexsata', 'parceira', 'Mensagem para a parceira', 'Dra. Beatriz Lopes', true]]);
  assert.equal(historia.find((h) => h.origem === 'dexsata').texto, 'A indicação foi reprovada pelo escritório. Motivo: Contrato quitado há mais de dez anos: pretensão prescrita.');
  const reprovada = await c.portal.caso(c.RM, naConferencia);
  assert.deepEqual([reprovada.etapa, reprovada.etapaTipo, reprovada.motivoEncerramento], ['Reprovada', 'P', 'Contrato quitado há mais de dez anos: pretensão prescrita.']);

  // também antes da distribuição, pela coordenação técnica (ainda não há advogado)
  const naFila = c.novoCaso({ etapa: 'Aguardando distribuição' });
  await c.transita(COORD_TEC, naFila, 'reprovar', { motivo: 'Documentação incompatível com a tese.' }, 'Reprovada');
  assert.equal(c.paraParceira(naFila).length, 1);

  // caso sem parceira (cadastro manual): a devolução vale como a tabela manda, mas a orientação não chega a ninguém pelo
  // Portal — a advogada é avisada, e a orientação fica no histórico do caso
  const manual = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ, empresa: 0 });
  assert.deepEqual(await c.ok(BEATRIZ, 'transicao', manual, 'devolver-pasta', { orientacao }),
    { etapa: 'Devolvida · complementar documentos', avisos: ['Este caso não tem empresa parceira: a orientação não chega a ninguém pelo Portal. Avise quem cadastrou o caso.'] });
  c.naEtapa(manual, 'Indicações', 'Devolvida · complementar documentos');
  assert.deepEqual(c.paraParceira(manual), []);
  assert.equal(c.evento(manual, 'Pasta devolvida para complementar documentos').texto, orientacao);
  assert.deepEqual(c.auditoria('casos.devolver-pasta', manual)[0].detalhe, { de: 'Com o advogado · conferência', para: 'Devolvida · complementar documentos', semParceira: true });
  // reprovar encerra o caso: sem parceira não fica nada pendente, e não há aviso
  const manualReprovado = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ, empresa: 0 });
  const semAviso = await c.transita(BEATRIZ, manualReprovado, 'reprovar', { motivo: 'Documentação incompatível com a tese.' }, 'Reprovada');
  assert.deepEqual(c.paraParceira(manualReprovado), []);
  assert.deepEqual(semAviso.auditada.detalhe, { motivo: 'Documentação incompatível com a tese.', de: 'Com o advogado · conferência', para: 'Reprovada' });
});

test('protocolar, movimentar e encerrar (Indicações): processo, fase e resultado no formato do Bitrix24', async (t) => {
  const c = await cena(t), f = c.f;
  const id = c.novoCaso({ etapa: 'Aprovada · em elaboração', advogado: BEATRIZ });
  const p = await c.transita(BEATRIZ, id, 'protocolar', { processo: '00012344720268210001', tribunal: '  TJRS —   3ª Vara Cível de Porto Alegre ' }, 'Protocolada · processo ativo');
  assert.deepEqual(Object.keys(p.campos).sort(), ['STAGE_ID', dx('FASE'), dx('FASEEM'), dx('PROCESSO'), dx('PROTEM'), dx('TRIBUNAL'), dx('ULTMOVEM')].sort());
  assert.deepEqual([c.campo(id, 'PROTEM'), c.campo(id, 'PROCESSO'), c.campo(id, 'TRIBUNAL'), c.campo(id, 'FASE'), c.campo(id, 'FASEEM'), c.campo(id, 'ULTMOVEM')],
    [instanteUf(AGORA), CNJ, 'TJRS — 3ª Vara Cível de Porto Alegre', f.lista('FASE', 'Distribuído'), instanteUf(AGORA), dataUf(HOJE)], 'o número do processo fica na máscara do CNJ');
  const e = c.evento(id, 'Petição inicial protocolada');
  assert.deepEqual([e.tipo, e.texto], ['processo', `Processo ${CNJ} — TJRS — 3ª Vara Cível de Porto Alegre`]);
  assert.equal(p.auditada.detalhe.processo, CNJ);
  const noPortal = await c.portal.caso(c.RM, id);
  assert.deepEqual([noPortal.etapa, noPortal.processo, noPortal.fase], ['Protocolada · processo ativo', CNJ, 'Distribuído']);

  // movimentar: a etapa fica; os opcionais só são gravados quando vêm
  const m1 = await c.transita(BEATRIZ, id, 'movimentar', { fase: 'Citação', detalhe: 'AR expedido em 14/12', tribunal: 'TJRS — 5ª Vara Cível', parteContraria: 'Banco Exemplo S.A.', valorCausa: '48.250,90' }, 'Protocolada · processo ativo');
  assert.deepEqual(Object.keys(m1.campos).sort(), [dx('FASE'), dx('FASEDET'), dx('FASEEM'), dx('PARTECONT'), dx('TRIBUNAL'), dx('ULTMOVEM'), dx('VLCAUSA')].sort());
  assert.deepEqual([c.campo(id, 'FASE'), c.campo(id, 'FASEDET'), c.campo(id, 'TRIBUNAL'), c.campo(id, 'PARTECONT'), c.campo(id, 'VLCAUSA'), c.campo(id, 'ULTMOVEM')],
    [f.lista('FASE', 'Citação'), 'AR expedido em 14/12', 'TJRS — 5ª Vara Cível', 'Banco Exemplo S.A.', '48250.9|BRL', dataUf(HOJE)]);
  assert.deepEqual([c.evento(id, 'Fase do processo: Citação').tipo, c.evento(id, 'Fase do processo: Citação').texto], ['processo', 'AR expedido em 14/12']);
  const m2 = await c.transita(COORD_TEC, id, 'movimentar', { fase: 'Contestação e réplica', tribunal: '', valorCausa: null }, 'Protocolada · processo ativo');
  assert.deepEqual(Object.keys(m2.campos).sort(), [dx('FASE'), dx('FASEDET'), dx('FASEEM'), dx('ULTMOVEM')].sort());
  assert.deepEqual([c.campo(id, 'FASE'), c.campo(id, 'FASEDET'), c.campo(id, 'TRIBUNAL'), c.campo(id, 'PARTECONT'), c.campo(id, 'VLCAUSA')],
    [f.lista('FASE', 'Contestação e réplica'), '', 'TJRS — 5ª Vara Cível', 'Banco Exemplo S.A.', '48250.9|BRL'], 'o detalhe é da fase (some com ela); tribunal, parte e valor ficam');

  const fim = await c.transita(BEATRIZ, id, 'encerrar', { exito: true, motivo: 'Sentença procedente transitada em julgado.' }, 'Encerrada com êxito');
  assert.deepEqual(Object.keys(fim.campos).sort(), ['STAGE_ID', dx('MOTENC'), dx('RESULTADO')].sort());
  assert.deepEqual([c.campo(id, 'RESULTADO'), c.campo(id, 'MOTENC'), c.bruto(id).STAGE_SEMANTIC_ID], [f.lista('RESULTADO', 'Com êxito'), 'Sentença procedente transitada em julgado.', 'S']);
  assert.deepEqual([c.evento(id, 'Caso encerrado: com êxito').tipo, fim.auditada.detalhe.resultado], ['processo', 'Com êxito']);
  assert.deepEqual(c.paraParceira(id), [], 'nenhuma destas três ações escreve para a parceira');

  // defesa: protocola em "Em defesa · processo ativo"; dali também se movimenta e se encerra
  const defesa = c.novoCaso({ etapa: 'Aprovada · em elaboração', advogado: BEATRIZ, cliente: '', TESE: 'Defesa da empresa' });
  await c.transita(DIRETOR, defesa, 'protocolar', { processo: CNJ, tribunal: 'TJSC — 1ª Vara Cível' }, 'Em defesa · processo ativo');
  assert.equal(c.evento(defesa, 'Defesa protocolada').tipo, 'processo');
  await c.transita(BEATRIZ, defesa, 'movimentar', { fase: 'Instrução e provas' }, 'Em defesa · processo ativo');
  await c.transita(BEATRIZ, defesa, 'encerrar', { exito: 'não', motivo: 'Pedido julgado procedente contra a empresa.', resultado: 'Sem resultado' }, 'Encerrada sem êxito');
  assert.deepEqual([c.campo(defesa, 'RESULTADO'), c.bruto(defesa).STAGE_SEMANTIC_ID], [f.lista('RESULTADO', 'Sem resultado'), 'F']);
  // as outras combinações de êxito e resultado
  for (const [dados, etapa, resultado] of [[{ exito: true, resultado: 'Acordo' }, 'Encerrada com êxito', 'Acordo'], [{ exito: 'sim' }, 'Encerrada com êxito', 'Com êxito'], [{ exito: false }, 'Encerrada sem êxito', 'Sem êxito'], [{ exito: 'nao', resultado: 'Sem êxito' }, 'Encerrada sem êxito', 'Sem êxito']]) {
    const outro = c.novoCaso({ etapa: 'Protocolada · processo ativo', advogado: BEATRIZ });
    await c.transita(COORD_TEC, outro, 'encerrar', { ...dados, motivo: 'Encerramento registrado pela coordenação.' }, etapa);
    assert.equal(c.campo(outro, 'RESULTADO'), f.lista('RESULTADO', resultado));
  }
});

// ================= transições: funil Trabalhista =================
test('trabalhista: do lead novo até a pasta com a advogada', async (t) => {
  const c = await cena(t), f = c.f, T = { funil: 'Trabalhista' };
  const id = c.novoCaso({ funil: 'Trabalhista', etapa: 'Novo lead', cliente: 'Joana Prates' });
  const q = await c.transita(COMERCIAL, id, 'qualificar', {}, 'Em qualificação', T);
  assert.deepEqual(Object.keys(q.campos).sort(), ['STAGE_ID', dx('COMERCIAL')].sort());
  assert.equal(c.campo(id, 'COMERCIAL'), '906', 'lead sem comercial passa a ser de quem qualificou');
  assert.deepEqual([c.evento(id, 'Lead em qualificação').tipo, c.evento(id, 'Lead em qualificação').texto, q.auditada.detalhe.comercialId], ['cliente', 'Comercial responsável: Lúcia Andrade', '906']);

  const env = await c.transita(COMERCIAL, id, 'enviar-contrato', {}, 'Contrato enviado', T);
  assert.deepEqual(Object.keys(env.campos).sort(), ['STAGE_ID', dx('CONTENVEM')].sort());
  assert.equal(c.campo(id, 'CONTENVEM'), instanteUf(AGORA));

  const ass = await c.transita(COMERCIAL, id, 'contrato-assinado', { reuniaoEm: '2026-12-16T14:30' }, 'Assinado · reunião', T);
  assert.deepEqual(Object.keys(ass.campos).sort(), ['STAGE_ID', dx('CONTASSEM'), dx('REUNIAOEM')].sort());
  assert.deepEqual([c.campo(id, 'CONTASSEM'), c.campo(id, 'REUNIAOEM')], [instanteUf(AGORA), instanteUf('2026-12-16T17:30:00Z')], 'hora sem fuso é a de Brasília');
  assert.equal(c.evento(id, 'Contrato assinado').texto, 'Reunião em 16/12/2026 às 14:30');
  assert.equal(ass.auditada.detalhe.reuniaoEm, '2026-12-16T17:30:00.000Z');

  const ped = await c.transita(COMERCIAL, id, 'pedir-documentos', {}, 'Documentos pendentes', T);
  assert.deepEqual(Object.keys(ped.campos), ['STAGE_ID']);
  assert.equal(c.evento(id, 'Documentos pedidos ao cliente').tipo, 'documento');

  // a pasta só segue com o checklist trabalhista sem pendência
  assert.equal(await c.recusa(400, COMERCIAL, 'transicao', id, 'enviar-pasta', { advogadoId: BEATRIZ }), 'Faltam 9 documentos no checklist: anexe o arquivo ou marque "Não se aplica" com justificativa.');
  f.negocios.get(id)[dx('CHECKLIST')] = checklistDe('trabalhista', ['ata_reuniao']);
  assert.equal(await c.recusa(400, COMERCIAL, 'transicao', id, 'enviar-pasta', { advogadoId: BEATRIZ }), 'Falta 1 documento no checklist: anexe o arquivo ou marque "Não se aplica" com justificativa.');
  f.negocios.get(id)[dx('CHECKLIST')] = checklistDe('trabalhista');
  const responsavelAntes = c.bruto(id).ASSIGNED_BY_ID;
  const pasta = await c.transita(COMERCIAL, id, 'enviar-pasta', { advogadoId: BEATRIZ }, 'Pasta com a advogada', T);
  assert.deepEqual(Object.keys(pasta.campos).sort(), ['STAGE_ID', dx('ADVOGADO'), dx('DISTEM')].sort());
  assert.deepEqual([c.campo(id, 'ADVOGADO'), c.campo(id, 'DISTEM'), c.bruto(id).ASSIGNED_BY_ID], ['905', instanteUf(AGORA), responsavelAntes], 'o responsável pelo lead continua o mesmo');
  assert.deepEqual([c.evento(id, 'Pasta enviada para a advogada').tipo, c.evento(id, 'Pasta enviada para a advogada').texto], ['documento', 'Para Dra. Beatriz Lopes']);
  assert.deepEqual((await c.ok(BEATRIZ, 'casos', { funil: 'Trabalhista', modulo: 'leads' })).map((x) => x.id), [id], 'a pasta passa a aparecer para a advogada');
  assert.deepEqual(c.comentariosDe(id).filter((x) => x.startsWith(B.MARCA_DEXSATA)), [], 'trabalhista não tem parceira: nenhuma mensagem com a marca');

  // variações: lead que já tem comercial não muda de dono; reunião é opcional; a pasta também sai direto de "Assinado · reunião"
  const comDono = c.novoCaso({ funil: 'Trabalhista', etapa: 'Novo lead', comercial: COMERCIAL });
  const q2 = await c.transita(DIRETOR, comDono, 'qualificar', {}, 'Em qualificação', T);
  assert.deepEqual(Object.keys(q2.campos), ['STAGE_ID']);
  assert.equal(c.campo(comDono, 'COMERCIAL'), '906');
  const semDono = c.novoCaso({ funil: 'Trabalhista', etapa: 'Novo lead' });
  await c.transita(COORD_TEC, semDono, 'qualificar', {}, 'Em qualificação', T);
  assert.equal(c.campo(semDono, 'COMERCIAL'), '902', 'quem qualifica assume o lead, seja de que perfil for');
  await c.transita(COMERCIAL, comDono, 'enviar-contrato', {}, 'Contrato enviado', T);
  const semReuniao = await c.transita(COMERCIAL, comDono, 'contrato-assinado', {}, 'Assinado · reunião', T);
  assert.deepEqual(Object.keys(semReuniao.campos).sort(), ['STAGE_ID', dx('CONTASSEM')].sort());
  assert.equal(c.campo(comDono, 'REUNIAOEM'), '');
  f.negocios.get(comDono)[dx('CHECKLIST')] = checklistDe('trabalhista');
  await c.transita(COMERCIAL, comDono, 'enviar-pasta', { advogadoId: String(RENATA) }, 'Pasta com a advogada', T);
  assert.equal(c.campo(comDono, 'ADVOGADO'), '907');
  // reunião com fuso explícito
  const comFuso = c.novoCaso({ funil: 'Trabalhista', etapa: 'Contrato enviado', comercial: COMERCIAL });
  await c.transita(COMERCIAL, comFuso, 'contrato-assinado', { reuniaoEm: '2026-12-17T09:00:00-03:00' }, 'Assinado · reunião', T);
  assert.equal(c.campo(comFuso, 'REUNIAOEM'), instanteUf('2026-12-17T12:00:00Z'));
});

test('trabalhista: conferir e iniciar o prazo de protocolo, devolver ao comercial, protocolar, movimentar e encerrar', async (t) => {
  const c = await cena(t), f = c.f, T = { funil: 'Trabalhista' };
  const nova = (extra = {}) => c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', advogado: BEATRIZ, comercial: COMERCIAL, cliente: 'Joana Prates', CHECKLIST: checklistDe('trabalhista'), ...extra });

  // enquanto o escritório não define os dias de protocolo do trabalhista, quem confere informa o limite
  const id = nova();
  assert.equal(await c.recusa(400, BEATRIZ, 'transicao', id, 'conferir-iniciar', {}), 'Limite de protocolo: informe a data (o prazo de protocolo do trabalhista ainda não foi definido em Parâmetros).');
  assert.equal(await c.recusa(400, BEATRIZ, 'transicao', id, 'conferir-iniciar', { limite: '2026-12-11' }), 'Limite de protocolo: a data já passou.');
  const conf = await c.transita(BEATRIZ, id, 'conferir-iniciar', { limite: '2026-12-30' }, 'Pasta com a advogada', T);
  assert.deepEqual(Object.keys(conf.campos).sort(), [dx('ACEITEEM'), dx('LIMPROT')].sort(), 'a etapa não muda');
  assert.deepEqual([c.campo(id, 'ACEITEEM'), c.campo(id, 'LIMPROT')], [instanteUf(AGORA), dataUf('2026-12-30')]);
  assert.deepEqual(c.prazosDe(id).map((p) => [p.tipo, p.advogado_id, p.inicio, p.data_interna, p.data_fatal, p.status, p.auto]), [['Petição inicial', '905', HOJE, '2026-12-30', '2026-12-30', 'aberto', 1]]);
  assert.deepEqual([c.evento(id, 'Pasta conferida e aceita').tipo, c.evento(id, 'Pasta conferida e aceita').texto], ['documento', 'Limite de protocolo: 30/12/2026']);
  assert.equal(conf.auditada.detalhe.limite, '2026-12-30');
  // conferir de novo é recusado: o prazo já está correndo
  assert.equal(await c.recusa(409, BEATRIZ, 'transicao', id, 'conferir-iniciar', { limite: '2027-01-15' }), 'Esta pasta já foi conferida: o prazo de protocolo já está correndo.');
  assert.equal(c.prazosDe(id).length, 1);

  // com o parâmetro definido, o limite sai da conta em dias úteis e o que a tela mandar é ignorado
  await c.param('dias_protocolo_trab', 7);
  const comParametro = nova();
  await c.transita(COORD_TEC, comParametro, 'conferir-iniciar', { limite: '2027-06-30' }, 'Pasta com a advogada', T);
  assert.equal(c.campo(comParametro, 'LIMPROT'), dataUf('2026-12-23'), '14/12 + 7 dias úteis');
  assert.deepEqual(c.prazosDe(comParametro).map((p) => [p.tipo, p.advogado_id, p.data_fatal]), [['Petição inicial', '905', '2026-12-23']], 'o prazo é da advogada do caso');
  const semDados = nova();
  await c.transita(BEATRIZ, semDados, 'conferir-iniciar', undefined, 'Pasta com a advogada', T);
  assert.equal(c.campo(semDados, 'LIMPROT'), dataUf('2026-12-23'));

  // devolver ao comercial: o motivo fica no histórico
  const devolvida = nova();
  const dev = await c.transita(BEATRIZ, devolvida, 'devolver-comercial', { motivo: 'A CTPS veio sem a página do contrato de trabalho.' }, 'Documentos pendentes', T);
  assert.deepEqual(Object.keys(dev.campos), ['STAGE_ID']);
  const e = c.evento(devolvida, 'Pasta devolvida ao comercial');
  assert.deepEqual([e.tipo, e.texto, e.quem_id], ['documento', 'A CTPS veio sem a página do contrato de trabalho.', String(BEATRIZ)]);

  // protocolar e movimentar: no trabalhista a fase fica em FASEDET, com os nomes de regras.FASES_TRAB
  const prot = await c.transita(BEATRIZ, id, 'protocolar', { processo: '0000001-20.2011.5.02.0001', tribunal: 'TRT-4 — 12ª Vara do Trabalho de Porto Alegre' }, 'Protocolada · processo ativo', T);
  assert.deepEqual(Object.keys(prot.campos).sort(), ['STAGE_ID', dx('FASEDET'), dx('FASEEM'), dx('PROCESSO'), dx('PROTEM'), dx('TRIBUNAL'), dx('ULTMOVEM')].sort());
  assert.deepEqual([c.campo(id, 'PROTEM'), c.campo(id, 'PROCESSO'), c.campo(id, 'TRIBUNAL'), c.campo(id, 'FASEDET'), c.campo(id, 'FASE'), c.campo(id, 'FASEEM'), c.campo(id, 'ULTMOVEM')],
    [instanteUf(AGORA), '0000001-20.2011.5.02.0001', 'TRT-4 — 12ª Vara do Trabalho de Porto Alegre', 'Distribuído', '', instanteUf(AGORA), dataUf(HOJE)], 'a lista FASE (do revisional) não é usada no trabalhista');
  assert.equal(c.evento(id, 'Petição inicial protocolada').tipo, 'processo');
  for (const fase of Object.values(R.FASES_TRAB)) {
    const mov = await c.transita(BEATRIZ, id, 'movimentar', { fase, detalhe: fase === 'Acordo' ? 'Proposta de R$ 18.000,00 em seis parcelas.' : '' }, 'Protocolada · processo ativo', T);
    assert.deepEqual(Object.keys(mov.campos).sort(), [dx('FASEDET'), dx('FASEEM'), dx('ULTMOVEM')].sort());
    assert.equal(c.campo(id, 'FASEDET'), fase);
  }
  assert.equal(c.evento(id, 'Fase do processo: Acordo').texto, 'Proposta de R$ 18.000,00 em seis parcelas.');
  // sem acordo registrado, "Acordo" é recusado (o acordo se registra em Acordos e repasses, só com o processo ativo)
  assert.match(await c.recusa(409, BEATRIZ, 'transicao', id, 'encerrar', { exito: true, resultado: 'Acordo', motivo: 'Acordo homologado em audiência.' }), /Registre antes em Acordos e repasses/);
  c.bruto(id)[dx('ACVALOR')] = '18000|BRL';
  const fim = await c.transita(BEATRIZ, id, 'encerrar', { exito: true, resultado: 'Acordo', motivo: 'Acordo homologado em audiência.' }, 'Encerrada com êxito ou acordo', T);
  assert.deepEqual(Object.keys(fim.campos).sort(), ['STAGE_ID', dx('MOTENC'), dx('RESULTADO')].sort());
  assert.deepEqual([c.campo(id, 'RESULTADO'), c.campo(id, 'MOTENC'), c.bruto(id).STAGE_SEMANTIC_ID], [f.lista('RESULTADO', 'Acordo'), 'Acordo homologado em audiência.', 'S']);
  const perdido = nova({ etapa: 'Protocolada · processo ativo' });
  await c.transita(DIRETOR, perdido, 'encerrar', { exito: false, motivo: 'Reclamação julgada improcedente.' }, 'Encerrada sem êxito', T);
  assert.equal(c.campo(perdido, 'RESULTADO'), f.lista('RESULTADO', 'Sem êxito'));
});

test('trabalhista: pasta já conferida que volta ao comercial e segue para outra advogada leva o prazo junto', async (t) => {
  const c = await cena(t), T = { funil: 'Trabalhista' };
  const MOTIVO = 'A CTPS veio sem a página do contrato de trabalho.', AVISO = 'Nem todos os prazos abertos do caso passaram ao novo advogado: confira os prazos do caso.';
  const conferidaEDevolvida = async () => {
    const id = c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', advogado: BEATRIZ, comercial: COMERCIAL, CHECKLIST: checklistDe('trabalhista') });
    await c.transita(BEATRIZ, id, 'conferir-iniciar', { limite: '2026-12-30' }, 'Pasta com a advogada', T);
    await c.transita(BEATRIZ, id, 'devolver-comercial', { motivo: MOTIVO }, 'Documentos pendentes', T);
    assert.deepEqual(c.prazosDe(id).map((p) => [p.tipo, p.advogado_id, p.status]), [['Petição inicial', '905', 'aberto']], 'o prazo continua correndo');
    return id;
  };

  // pela coordenação, que pode transferir prazo: o prazo passa à nova advogada
  const id = await conferidaEDevolvida();
  const reenvio = await c.transita(COORD_TEC, id, 'enviar-pasta', { advogadoId: RENATA }, 'Pasta com a advogada', T);
  assert.deepEqual(reenvio.auditada.detalhe, { de: 'Documentos pendentes', para: 'Pasta com a advogada', advogadoId: '907', advogadoAnterior: '905', prazosTransferidos: 1 });
  assert.deepEqual(c.prazosDe(id).map((p) => [p.tipo, p.advogado_id, p.status, p.data_fatal]), [['Petição inicial', '907', 'aberto', '2026-12-30']]);
  // a nova advogada não confere de novo: o prazo de protocolo é o que já estava correndo, agora com ela
  assert.equal(await c.recusa(409, RENATA, 'transicao', id, 'conferir-iniciar', { limite: '2027-01-29' }), 'Esta pasta já foi conferida: o prazo de protocolo já está correndo.');
  await c.recusa(404, BEATRIZ, 'transicao', id, 'protocolar', { processo: CNJ, tribunal: 'TRT-4 — 12ª Vara do Trabalho' });
  await c.transita(RENATA, id, 'protocolar', { processo: '0000001-20.2011.5.02.0001', tribunal: 'TRT-4 — 12ª Vara do Trabalho' }, 'Protocolada · processo ativo', T);

  // de volta para a mesma advogada: não há o que transferir
  const mesma = await conferidaEDevolvida();
  const igual = await c.transita(COMERCIAL, mesma, 'enviar-pasta', { advogadoId: BEATRIZ }, 'Pasta com a advogada', T);
  assert.deepEqual(igual.auditada.detalhe, { de: 'Documentos pendentes', para: 'Pasta com a advogada', advogadoId: '905' });
  assert.equal(c.prazosDe(mesma)[0].advogado_id, '905');

  // pelo comercial, que não transfere prazo: a pasta segue, o prazo fica com quem estava e o comercial é avisado
  const peloComercial = await conferidaEDevolvida();
  const { r, linhas } = await calado(() => c.ok(COMERCIAL, 'transicao', peloComercial, 'enviar-pasta', { advogadoId: RENATA }));
  assert.deepEqual(r, { etapa: 'Pasta com a advogada', avisos: [AVISO] });
  assert.equal(c.campo(peloComercial, 'ADVOGADO'), '907');
  assert.equal(c.prazosDe(peloComercial)[0].advogado_id, '905');
  const [auditada] = c.auditoria('casos.enviar-pasta', peloComercial);
  assert.deepEqual(auditada.detalhe, { de: 'Documentos pendentes', para: 'Pasta com a advogada', advogadoId: '907', advogadoAnterior: '905', prazosSemTransferir: true, prazosTransferidos: 0 });
  assert.ok(linhas.some((l) => l.includes(`enviar-pasta no caso ${peloComercial}`)), 'a falha fica no log do servidor');
});

test('trabalhista: desqualificar de qualquer etapa do lead e reabrir', async (t) => {
  const c = await cena(t), f = c.f, T = { funil: 'Trabalhista' };
  const motivos = CAMPOS.negocio.MOTDESQ.lista;
  const etapas = CONTRATO.Trabalhista.desqualificar.de;
  for (const [i, etapa] of etapas.entries()) {
    const id = c.novoCaso({ funil: 'Trabalhista', etapa, comercial: COMERCIAL }), motivo = motivos[i % motivos.length];
    // comercial, qualquer advogada, coordenação técnica e diretoria
    const usuario = [COMERCIAL, RENATA, COORD_TEC, DIRETOR, BEATRIZ][i];
    const r = await c.transita(usuario, id, 'desqualificar', { motivo, ...(i === 0 ? { detalhe: 'Saiu da empresa em 2019.' } : {}) }, 'Desqualificado', T);
    assert.deepEqual(Object.keys(r.campos).sort(), ['STAGE_ID', dx('MOTDESQ')].sort());
    assert.equal(c.campo(id, 'MOTDESQ'), f.lista('MOTDESQ', motivo));
    assert.equal(c.bruto(id).STAGE_SEMANTIC_ID, 'F');
    const e = c.evento(id, 'Lead desqualificado');
    assert.deepEqual([e.tipo, e.texto], ['cliente', i === 0 ? `${motivo} — Saiu da empresa em 2019.` : motivo]);
    assert.equal(r.auditada.detalhe.motivo, motivo);

    if (i > 2) continue;
    // reabrir: advogada (qualquer uma), coordenação técnica ou diretoria — o comercial não
    await c.recusa(403, COMERCIAL, 'transicao', id, 'reabrir-lead', {});
    const volta = await c.transita([RENATA, COORD_TEC, DIRETOR][i], id, 'reabrir-lead', {}, 'Em qualificação', T);
    assert.deepEqual(Object.keys(volta.campos).sort(), ['STAGE_ID', dx('MOTDESQ')].sort());
    assert.equal(c.campo(id, 'MOTDESQ'), '', 'o motivo da desqualificação é limpo');
    assert.equal(c.evento(id, 'Lead reaberto').texto, `Estava desqualificado por: ${motivo}`);
    assert.equal((await c.ok(COMERCIAL, 'casoPorId', id, { modulo: 'leads' })).caso.trab.motivoDesq, '');
  }
  // depois da pasta com a advogada, não se desqualifica mais
  const comAdvogada = c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', advogado: BEATRIZ });
  assert.equal(await c.recusa(409, COMERCIAL, 'transicao', comAdvogada, 'desqualificar', { motivo: 'Outro' }), MUDOU);
});

// ================= o que vem depois da gravação =================
test('transição: se a mensagem para a parceira falha depois de a etapa mudar, o caso fica mudado e a falha é avisada e auditada', async (t) => {
  const c = await cena(t);
  const id = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ });
  c.f.falhar('crm.timeline.comment.add', 5);
  const { r, linhas } = await calado(() => c.ok(BEATRIZ, 'transicao', id, 'reprovar', { motivo: 'Documentação incompatível com a tese.' }));
  assert.equal(r.etapa, 'Reprovada');
  assert.ok(Array.isArray(r.avisos) && r.avisos.includes('A mensagem para a parceira não foi gravada: escreva para ela pela conversa do caso.'), JSON.stringify(r));
  c.naEtapa(id, 'Indicações', 'Reprovada');
  assert.equal(c.campo(id, 'MOTENC'), 'Documentação incompatível com a tese.');
  assert.deepEqual(c.paraParceira(id), []);
  const [auditada] = c.auditoria('casos.reprovar', id);
  assert.equal(auditada.detalhe.semMensagem, true);
  assert.ok(!Object.hasOwn(auditada.detalhe, 'comentario'));
  assert.ok(linhas.some((l) => l.includes(`reprovar no caso ${id}`)), 'a falha fica no log do servidor');
  assert.ok(linhas.every((l) => !/rest\/\d+\//.test(l)), 'o log não leva o endereço do webhook');
});

test('aceite: a pasta nunca fica aceita sem prazo e sem aviso', async (t) => {
  const c = await cena(t), f = c.f;
  // advogada que deixou o escritório depois da distribuição: a coordenação tem de redistribuir antes de aceitar
  f.usuario({ id: 950, nome: 'Dra. Helena Prado', cargo: 'Advogada', ativo: false });
  c.db.run("INSERT INTO colaboradores (bitrix_id, nome, perfil, ativo, criado_em, criado_por) VALUES ('950', 'Dra. Helena Prado', 'advogado', 0, ?, 'teste')", AGORA);
  const id = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: 950 });
  assert.match(await c.recusa(409, COORD_TEC, 'transicao', id, 'aceitar-pasta', {}), /não está mais ativ/);
  await c.transita(COORD_TEC, id, 'redistribuir', { advogadoId: BEATRIZ }, 'Com o advogado · conferência');
  await c.transita(COORD_TEC, id, 'aceitar-pasta', {}, 'Aprovada · em elaboração');
  assert.deepEqual(c.prazosDe(id).map((p) => [p.tipo, p.advogado_id, p.status]), [['Petição inicial', '905', 'aberto']]);
  const trab = c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', advogado: 950 });
  assert.match(await c.recusa(409, DIRETOR, 'transicao', trab, 'conferir-iniciar', { limite: '2026-12-30' }), /não está mais ativ/);

  // o serviço de prazos falha depois de a pasta ser aceita: a pasta fica aceita, e quem aceitou é avisado de que o prazo não nasceu
  const S = require('../dominio/servicos');
  const semPrazo = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ });
  const { r, linhas } = await calado(() => comTroca(S.prazos, 'criar', async () => { throw new Error('prazos fora do ar'); }, () => c.ok(BEATRIZ, 'transicao', semPrazo, 'aceitar-pasta', {})));
  assert.deepEqual(r, { etapa: 'Aprovada · em elaboração', avisos: ['O prazo "Petição inicial" não foi criado: crie o prazo à mão.'] });
  c.naEtapa(semPrazo, 'Indicações', 'Aprovada · em elaboração');
  assert.equal(c.campo(semPrazo, 'LIMPROT'), dataUf('2026-12-21'));
  assert.deepEqual(c.prazosDe(semPrazo), []);
  assert.equal(c.evento(semPrazo, 'Pasta conferida e aceita').tipo, 'documento', 'o histórico foi gravado mesmo assim');
  const [auditada] = c.auditoria('casos.aceitar-pasta', semPrazo);
  assert.deepEqual(auditada.detalhe, { de: 'Com o advogado · conferência', para: 'Aprovada · em elaboração', limite: '2026-12-21', semPrazo: true });
  assert.ok(linhas.some((l) => l.includes(`aceitar-pasta no caso ${semPrazo}`) && l.includes('prazos fora do ar')), 'a falha fica no log do servidor');
});

test('transição: falha do histórico ou da transferência de prazos depois da gravação não se perde calada', async (t) => {
  const c = await cena(t), S = require('../dominio/servicos');
  // histórico fora do ar: a etapa muda, a parceira é avisada, e a resposta diz o que ficou sem gravar
  const id = c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ });
  const h = await calado(() => comTroca(S.historico, 'registrar', async () => { throw new Error('histórico fora do ar'); }, () => c.ok(BEATRIZ, 'transicao', id, 'reprovar', { motivo: 'Documentação incompatível com a tese.' })));
  assert.deepEqual(h.r, { etapa: 'Reprovada', avisos: ['O registro no histórico do caso não foi gravado.'] });
  c.naEtapa(id, 'Indicações', 'Reprovada');
  assert.deepEqual(c.eventos(id), []);
  assert.equal(c.paraParceira(id).length, 1, 'a mensagem para a parceira não depende do histórico');
  const [auditada] = c.auditoria('casos.reprovar', id);
  assert.equal(auditada.detalhe.semHistorico, true);
  assert.ok(auditada.detalhe.comentario > 0);
  assert.ok(h.linhas.some((l) => l.includes('histórico fora do ar')));

  // dois dos prazos não passam ao novo advogado: o outro passa, e a coordenação fica sabendo (num aviso só)
  const caso = c.novoCaso({ etapa: 'Aprovada · em elaboração', advogado: BEATRIZ });
  const prazos = [c.novoPrazo(caso), c.novoPrazo(caso, { tipo: 'Apelação' }), c.novoPrazo(caso, { tipo: 'Memoriais' })];
  const p = await calado(() => comTroca(S.prazos, 'transferir', (original, ctx, prazoId, advogadoId) => { if (prazoId !== prazos[0]) throw new Error('prazo travado'); return original(ctx, prazoId, advogadoId); },
    () => c.ok(COORD_TEC, 'transicao', caso, 'redistribuir', { advogadoId: RENATA })));
  assert.deepEqual(p.r, { etapa: 'Aprovada · em elaboração', avisos: ['Nem todos os prazos abertos do caso passaram ao novo advogado: confira os prazos do caso.'] });
  assert.equal(c.campo(caso, 'ADVOGADO'), String(RENATA));
  assert.deepEqual(prazos.map((n) => c.db.get('SELECT advogado_id FROM prazos WHERE id = ?', n).advogado_id), ['907', '905', '905']);
  const [redistribuida] = c.auditoria('casos.redistribuir', caso);
  assert.deepEqual([redistribuida.detalhe.prazosTransferidos, redistribuida.detalhe.prazosSemTransferir], [1, true]);
  assert.equal(p.linhas.filter((l) => l.includes('prazo travado')).length, 2, 'cada falha fica no log do servidor');
});

test('dias de protocolo: o que a diretoria definiu vale (zero é no mesmo dia); sem valor, 5 dias úteis; valor absurdo é recusado', async (t) => {
  const c = await cena(t), S = require('../dominio/servicos');
  const pasta = () => c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ });
  const aceitar = async () => { const id = pasta(); await c.transita(BEATRIZ, id, 'aceitar-pasta', {}, 'Aprovada · em elaboração'); return c.campo(id, 'LIMPROT'); };

  // pelo serviço de parâmetros de verdade
  for (const [valor, limite] of [[0, HOJE], [1, '2026-12-15'], [10, '2026-12-29'], [null, '2026-12-21']]) {
    await c.param('dias_protocolo', valor);
    assert.equal(await aceitar(), dataUf(limite), `dias_protocolo = ${valor}`);
  }
  // um número de dias que leva o limite para depois de 2099 é engano de digitação em Parâmetros: nada é gravado
  await c.param('dias_protocolo', 100000);
  assert.match(await c.recusa(409, BEATRIZ, 'transicao', pasta(), 'aceitar-pasta', {}), /passa do ano de 2099/);
  await c.param('dias_protocolo', '');
  assert.equal(await aceitar(), dataUf('2026-12-21'), 'valor apagado: volta o padrão');

  // no trabalhista não há padrão: zero é um valor definido; apagado, volta a exigir o limite de quem confere
  const trab = () => c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', advogado: BEATRIZ });
  await c.param('dias_protocolo_trab', 0);
  const noDia = trab();
  await c.transita(BEATRIZ, noDia, 'conferir-iniciar', {}, 'Pasta com a advogada', { funil: 'Trabalhista' });
  assert.equal(c.campo(noDia, 'LIMPROT'), dataUf(HOJE));
  await c.param('dias_protocolo_trab', null);
  assert.match(await c.recusa(400, BEATRIZ, 'transicao', trab(), 'conferir-iniciar', {}), /^Limite de protocolo: informe a data/);

  // o que o serviço devolver e não for um número inteiro de dias vale como "não definido": nunca vira data inválida
  const com = async (valor) => comTroca(S, 'param', (original, ctx, chave) => (chave === 'dias_protocolo' ? valor : original(ctx, chave)), aceitar);
  for (const valor of [null, undefined, -3, 2.5, 'abc', '', '7', {}, [7], true, NaN, Infinity]) assert.equal(await com(valor), dataUf('2026-12-21'), `resposta ${String(JSON.stringify(valor))}`);
  assert.equal(await com(Promise.resolve(3)), dataUf('2026-12-17'), 'o serviço pode responder com uma promessa');
});

test('transição: dois pedidos quase juntos no mesmo caso — um vale; o outro espera, relê o caso e é recusado', async (t) => {
  const c = await cena(t), S = require('../dominio/servicos');
  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const noMaximo = (promessa, ms, oQue) => { let relogio; return Promise.race([promessa, new Promise((_, recusar) => { relogio = setTimeout(() => recusar(new Error(oQue)), ms); })]).finally(() => clearTimeout(relogio)); };
  // Segura o primeiro pedido depois de ele conferir a etapa (na leitura do parâmetro, que vem antes da gravação) e entrega a
  // `depois` a resposta pendente e a chave que o solta: é como se vê o que acontece com quem chega nesse meio-tempo.
  async function comOPrimeiroParado(parametro, primeiro, depois) {
    let chegou, soltar, vezes = 0;
    const naPorta = new Promise((ok) => { chegou = ok; }), porta = new Promise((ok) => { soltar = ok; });
    return comTroca(S, 'param', async (original, ctx, chave) => {
      if (chave === parametro && ++vezes === 1) { chegou(); await porta; }
      return original(ctx, chave);
    }, async () => {
      const a = primeiro();
      await noMaximo(naPorta, 5000, 'teste: o primeiro pedido não chegou à leitura do parâmetro');
      try { return await depois(a, soltar); } finally { soltar(); }
    });
  }
  // O segundo pedido sai enquanto o primeiro está parado; depois de um tempo de sobra para ele chegar aonde consegue, o primeiro segue.
  const juntos = (parametro, primeiro, segundo) => comOPrimeiroParado(parametro, primeiro, async (a, soltar) => { const b = segundo(); await espera(150); soltar(); return Promise.all([a, b]); });
  const pasta = () => c.novoCaso({ etapa: 'Com o advogado · conferência', advogado: BEATRIZ });
  const aceitar = (quem, id) => c.chamar(quem, 'transicao', id, 'aceitar-pasta', {});

  // clique dobrado (ou advogada e coordenação ao mesmo tempo) em "aceitar a pasta": uma atualização, um prazo, um registro
  const id = pasta();
  c.f.chamadas.length = 0;
  const [a, b] = await juntos('dias_protocolo', () => aceitar(BEATRIZ, id), () => aceitar(COORD_TEC, id));
  assert.deepEqual([a.status, a.corpo.r, b.status, b.corpo.erro], [200, { etapa: 'Aprovada · em elaboração' }, 409, MUDOU]);
  assert.equal(c.chamadasDe('crm.deal.update').filter((x) => Number(x.params.id) === id).length, 1);
  assert.deepEqual(c.prazosDe(id).map((p) => p.tipo), ['Petição inicial'], 'um prazo só');
  assert.equal(c.eventos(id).filter((e) => e.titulo === 'Pasta conferida e aceita').length, 1);
  assert.deepEqual(c.auditoria('casos.aceitar-pasta', id).map((l) => l.quem_id), [String(BEATRIZ)]);

  // ação que não muda a etapa: quem segura o segundo pedido é a condição (pasta ainda não conferida), relida depois do primeiro
  const trab = c.novoCaso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', advogado: BEATRIZ });
  const conferir = () => c.chamar(BEATRIZ, 'transicao', trab, 'conferir-iniciar', { limite: '2026-12-30' });
  const [x, y] = await juntos('dias_protocolo_trab', conferir, conferir);
  assert.deepEqual([x.status, x.corpo.r, y.status], [200, { etapa: 'Pasta com a advogada' }, 409]);
  assert.match(y.corpo.erro, /^Esta pasta já foi conferida/);
  assert.equal(c.prazosDe(trab).length, 1, 'um prazo só');

  // o primeiro pedido falha (Bitrix24 fora do ar na gravação): o segundo não herda a falha — relê o caso, que não mudou, e vale
  const comFalha = pasta();
  c.f.falhar('crm.deal.update');
  const { r: [falhou, valeu] } = await calado(() => juntos('dias_protocolo', () => aceitar(BEATRIZ, comFalha), () => aceitar(COORD_TEC, comFalha)));
  assert.deepEqual([falhou.status, valeu.status, valeu.corpo.r], [502, 200, { etapa: 'Aprovada · em elaboração' }]);
  assert.equal(c.prazosDe(comFalha).length, 1);
  assert.deepEqual(c.auditoria('casos.aceitar-pasta', comFalha).map((l) => l.quem_id), [String(COORD_TEC)]);

  // casos diferentes não esperam um pelo outro: o segundo termina com o primeiro ainda parado
  const parado = pasta(), livre = pasta();
  const [doParado, doLivre] = await comOPrimeiroParado('dias_protocolo', () => aceitar(BEATRIZ, parado), async (pendente, soltar) => {
    const outro = await noMaximo(aceitar(BEATRIZ, livre), 5000, 'o pedido de um caso ficou esperando o de outro caso');
    c.naEtapa(parado, 'Indicações', 'Com o advogado · conferência');
    soltar();
    return [await pendente, outro];
  });
  assert.deepEqual([doParado.status, doLivre.status], [200, 200]);
  c.naEtapa(parado, 'Indicações', 'Aprovada · em elaboração');
  // e a fila do caso não fica presa: depois de tudo isso, ele segue normalmente
  await c.transita(BEATRIZ, id, 'protocolar', { processo: CNJ, tribunal: 'TJRS — 3ª Vara Cível de Porto Alegre' }, 'Protocolada · processo ativo');
});

// B9: entre a conferência e a gravação, o Portal do Parceiro (outro processo, sem trava em comum) pode mudar a etapa. A
// transição relê o caso logo depois de gravar: se ele não está onde a ação o pôs, avisa quem fez, registra na auditoria
// (etapaDivergente) e no log; se está, não diz nada.
test('transição: relê a etapa depois de gravar e avisa quando alguém mudou o caso ao mesmo tempo', async (t) => {
  const c = await cena(t);
  const id = c.novoCaso({ etapa: 'Aguardando distribuição' }), outro = c.novoCaso({ etapa: 'Aguardando distribuição' });
  const bx = c.f.bx, original = bx.moverNegocio;
  // o "Portal" muda o caso logo depois da gravação do CRM
  bx.moverNegocio = async (n, ...resto) => {
    await original(n, ...resto);
    if (Number(n) === id) c.bruto(id).STAGE_ID = c.f.etapa('Indicações', 'Cancelada');
  };
  t.after(() => { bx.moverNegocio = original; });
  const linhas = [], erro = console.error;
  console.error = (...x) => linhas.push(x.map(String).join(' '));
  let r;
  try { r = await c.ok(DIRETOR, 'transicao', id, 'distribuir', { advogadoId: String(BEATRIZ) }); } finally { console.error = erro; }
  assert.equal(r.etapa, 'Com o advogado · conferência');
  assert.match((r.avisos || []).join(' '), /logo em seguida estava na etapa "Cancelada" e não em "Com o advogado · conferência"/);
  assert.equal(c.auditoria('casos.distribuir', id).pop().detalhe.etapaDivergente, 'Cancelada');
  assert.ok(linhas.some((l) => /mudança ao mesmo tempo/.test(l)), linhas.join('\n'));
  // sem mudança por fora: a releitura confere e não diz nada
  const r2 = await c.ok(DIRETOR, 'transicao', outro, 'distribuir', { advogadoId: String(BEATRIZ) });
  assert.deepEqual(r2, { etapa: 'Com o advogado · conferência' });
  assert.equal(c.auditoria('casos.distribuir', outro).pop().detalhe.etapaDivergente, undefined);
});

// ================= corrigir, desfazer, cancelar e reabrir =================
const CNJ2 = '0005678-26.2026.8.21.0001';
test('cancelar a indicação parada na anuência: motivo obrigatório, etapa Cancelada e mensagem à parceira', async (t) => {
  const c = await cena(t), motivo = 'O cliente desistiu do pedido em 12/12.';
  for (const etapa of ['Aguardando anuência do cliente', 'Cliente respondeu NÃO']) {
    const id = c.novoCaso({ etapa });
    for (const usuario of [COORD_ADM, BEATRIZ, COMERCIAL, FINANCEIRO]) await c.recusa(403, usuario, 'transicao', id, 'cancelar', { motivo });
    for (const ruim of [{}, { motivo: 'curto' }, { motivo: texto(501) }]) await c.recusa(400, COORD_TEC, 'transicao', id, 'cancelar', ruim);
    await c.transita(etapa === 'Cliente respondeu NÃO' ? DIRETOR : COORD_TEC, id, 'cancelar', { motivo }, 'Cancelada');
    assert.equal(c.campo(id, 'MOTENC'), motivo);
    assert.equal(c.evento(id, 'Indicação cancelada').texto, motivo);
    assert.deepEqual(c.paraParceira(id), [`${B.MARCA_DEXSATA} A indicação foi cancelada. Motivo: ${motivo}`]);
    assert.equal(await c.recusa(409, COORD_TEC, 'transicao', id, 'cancelar', { motivo }), MUDOU);
  }
});
test('desfazer a anuência: só o SIM de caso sem orçamento; o caso volta a esperar o cliente', async (t) => {
  const c = await cena(t), motivo = 'Quem respondeu foi outra pessoa.', SIM = { ANURESP: 'SIM', ANUEM: AGORA };
  for (const etapa of ['Aguardando precificação', 'Aguardando distribuição']) {
    const id = c.novoCaso({ etapa, ...SIM });
    await c.recusa(403, COORD_ADM, 'transicao', id, 'desfazer-anuencia', { motivo });
    await c.recusa(400, COORD_TEC, 'transicao', id, 'desfazer-anuencia', {});
    await c.transita(COORD_TEC, id, 'desfazer-anuencia', { motivo }, 'Aguardando anuência do cliente');
    assert.equal(c.campo(id, 'ANURESP'), c.f.lista('ANURESP', 'Sem resposta'));
    assert.ok(!c.campo(id, 'ANUEM'));
    assert.equal(c.evento(id, 'Anuência do cliente desfeita').texto, motivo);
    // e a anuência pode ser registrada de novo
    assert.equal((await c.ok(COORD_ADM, 'transicao', id, 'anuencia-nao', {})).etapa, 'Cliente respondeu NÃO');
  }
  // defesa e cadastro sem anuência, e caso que já teve orçamento, não têm o que desfazer
  for (const campos of [{}, { ...SIM, ORCEM: AGORA, ORCVALOR: 1500 }]) {
    const id = c.novoCaso({ etapa: 'Aguardando distribuição', ...campos });
    assert.match(await c.recusa(409, DIRETOR, 'transicao', id, 'desfazer-anuencia', { motivo }), /ainda não teve orçamento/);
  }
});
test('corrigir o valor do orçamento enquanto a parceira não respondeu: histórico de X para Y e mensagem à parceira', async (t) => {
  const c = await cena(t), id = c.novoCaso({ etapa: 'Orçamento para aprovar', TESE: 'Agronegócio', ORCVALOR: 25000, ORCSIT: 'Enviado', ORCEM: AGORA });
  await c.recusa(403, COORD_ADM, 'transicao', id, 'corrigir-orcamento', { valor: 2500 });
  for (const ruim of [{}, { valor: 0 }, { valor: 'abc' }, { valor: 25000 }]) await c.recusa(400, COORD_TEC, 'transicao', id, 'corrigir-orcamento', ruim);
  const { campos } = await c.transita(COORD_TEC, id, 'corrigir-orcamento', { valor: '2.500,00' }, 'Orçamento para aprovar');
  assert.deepEqual(campos, { [dx('ORCVALOR')]: '2500|BRL' });
  assert.equal(c.evento(id, 'Orçamento: valor corrigido').texto, 'valor corrigido de R$ 25.000,00 para R$ 2.500,00');
  assert.match(c.paraParceira(id)[0], /corrigido: de R\$ 25\.000,00 para R\$ 2\.500,00/);
  await c.recusa(400, COORD_TEC, 'transicao', id, 'corrigir-orcamento', { valor: 2500 });
});
test('corrigir o número do processo: CNJ conferido, o antigo no histórico e os prazos em curso com o número novo', async (t) => {
  const c = await cena(t), id = c.novoCaso({ etapa: 'Protocolada · processo ativo', advogado: BEATRIZ, PROCESSO: CNJ });
  const aberto = c.novoPrazo(id, { processo: CNJ }), cumprido = c.novoPrazo(id, { processo: CNJ, status: 'cumprido' });
  await c.recusa(404, RENATA, 'transicao', id, 'corrigir-processo', { processo: CNJ2 });
  await c.recusa(403, COORD_ADM, 'transicao', id, 'corrigir-processo', { processo: CNJ2 });
  for (const ruim of [{}, { processo: '123' }, { processo: '0005678-00.2026.8.21.0001' }, { processo: CNJ.replace(/\D/g, '') }]) await c.recusa(400, BEATRIZ, 'transicao', id, 'corrigir-processo', ruim);
  await c.transita(BEATRIZ, id, 'corrigir-processo', { processo: CNJ2 }, 'Protocolada · processo ativo');
  assert.equal(c.campo(id, 'PROCESSO'), CNJ2);
  assert.equal(c.evento(id, 'Número do processo corrigido').texto, `De ${CNJ} para ${CNJ2}`);
  assert.deepEqual(c.prazosDe(id).map((p) => [p.id, p.processo]), [[aberto, CNJ2], [cumprido, CNJ]]);
  const sem = c.novoCaso({ etapa: 'Em defesa · processo ativo', advogado: BEATRIZ });
  await c.recusa(409, BEATRIZ, 'transicao', sem, 'corrigir-processo', { processo: CNJ2 });
});
test('encerrar e reprovar: com a marca, os prazos em curso e as diligências abertas são cancelados com o motivo; sem ela, ficam', async (t) => {
  const c = await cena(t), motivo = 'Sentença transitada em julgado, sem recurso.';
  const cenario = (etapa) => {
    const id = c.novoCaso({ etapa, advogado: BEATRIZ });
    c.novoPrazo(id); c.novoPrazo(id, { status: 'com_supervisor' }); c.novoPrazo(id, { status: 'cumprido' });
    const d1 = c.f.novo('Diligências da parceira', 'Em andamento', { TITLE: 'Buscar extrato', CASO: id, COMPANY_ID: c.RM });
    const d2 = c.f.novo('Diligências da parceira', 'Cumprido e baixado', { TITLE: 'Buscar contrato', CASO: id, COMPANY_ID: c.RM });
    return { id, d1, d2 };
  };
  const estados = (id) => c.prazosDe(id).map((p) => p.status);
  // a advogada do caso encerra e leva os prazos junto, ainda que cancelar prazo avulso seja da coordenação
  const a = cenario('Protocolada · processo ativo');
  await c.recusa(400, BEATRIZ, 'transicao', a.id, 'encerrar', { exito: true, motivo, cancelarPrazos: 'talvez' });
  assert.deepEqual(await c.ok(BEATRIZ, 'transicao', a.id, 'encerrar', { exito: true, motivo, cancelarPrazos: true }), { etapa: 'Encerrada com êxito' });
  assert.deepEqual(estados(a.id), ['cancelado', 'cancelado', 'cumprido']);
  assert.equal(c.eventos(a.id).filter((e) => e.titulo === 'Prazo cancelado' && e.texto.endsWith(motivo)).length, 2);
  c.naEtapa(a.d1, 'Diligências da parceira', 'Cancelado'); c.naEtapa(a.d2, 'Diligências da parceira', 'Cumprido e baixado');
  const { detalhe } = c.auditoria('casos.encerrar', a.id)[0];
  assert.deepEqual([detalhe.prazosCancelados, detalhe.diligenciasCanceladas], [2, 1]);
  const b = cenario('Com o advogado · conferência');
  await c.ok(COORD_TEC, 'transicao', b.id, 'reprovar', { motivo: 'Documentação incompatível com a tese.', cancelarPrazos: true });
  assert.deepEqual(estados(b.id), ['cancelado', 'cancelado', 'cumprido']);
  for (const sem of [{}, { cancelarPrazos: false }]) {
    const x = cenario('Protocolada · processo ativo');
    await c.ok(BEATRIZ, 'transicao', x.id, 'encerrar', { exito: false, motivo, ...sem });
    assert.deepEqual(estados(x.id), ['aberto', 'com_supervisor', 'cumprido']);
    c.naEtapa(x.d1, 'Diligências da parceira', 'Em andamento');
  }
  // o cancelamento falha no meio: o caso fica encerrado e quem encerrou é avisado
  const y = cenario('Protocolada · processo ativo');
  c.f.falhar('crm.deal.list');
  const { r } = await calado(() => c.ok(BEATRIZ, 'transicao', y.id, 'encerrar', { exito: true, motivo, cancelarPrazos: true }));
  assert.equal(r.etapa, 'Encerrada com êxito');
  assert.match(r.avisos.join(' '), /diligências/);
});
test('reabrir o caso: só a diretoria, com motivo, e cada caso volta à etapa que faz sentido', async (t) => {
  const c = await cena(t), motivo = 'Encerrado por engano na conferência.';
  for (const [etapa, extra, para] of [
    ['Encerrada com êxito', { advogado: BEATRIZ, RESULTADO: 'Com êxito', MOTENC: 'Sentença favorável.' }, 'Protocolada · processo ativo'],
    ['Encerrada sem êxito', { advogado: BEATRIZ, TESE: 'Defesa da empresa' }, 'Em defesa · processo ativo'],
    ['Reprovada', { advogado: BEATRIZ, MOTENC: 'Sem documentos.' }, 'Com o advogado · conferência'],
    ['Reprovada', {}, 'Aguardando distribuição'],
  ]) {
    const id = c.novoCaso({ etapa, ...extra });
    for (const usuario of [COORD_TEC, COORD_ADM, BEATRIZ]) await c.recusa(403, usuario, 'transicao', id, 'reabrir-caso', { motivo });
    await c.recusa(400, DIRETOR, 'transicao', id, 'reabrir-caso', { motivo: 'curto' });
    await c.transita(DIRETOR, id, 'reabrir-caso', { motivo }, para);
    assert.deepEqual([c.campo(id, 'RESULTADO') || '', c.campo(id, 'MOTENC') || ''], ['', '']);
    assert.match(c.evento(id, 'Caso reaberto').texto, new RegExp(`Estava em "${etapa}".*motivo: ${motivo}`));
    assert.equal(c.paraParceira(id).length, 1);
  }
  await c.recusa(409, DIRETOR, 'transicao', c.novoCaso({ etapa: 'Cancelada' }), 'reabrir-caso', { motivo });
});
