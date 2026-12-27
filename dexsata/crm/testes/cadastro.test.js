'use strict';
// Módulo "cadastro" (crm/modulos/cadastro.js): #cadastro, a página 16 do layout. Quem entra em cada rota, a validação da
// entrada, a consulta do documento (pasta única), o caminho feliz de cada tese conferido no Bitrix24 de mentira e no banco,
// a confirmação de caso repetido, cada recusa sem gravar nada e o número de chamadas ao Bitrix24.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');

const AGORA = '2026-12-14T15:00:00.000Z';        // segunda-feira, 12h em Brasília
const HOJE = '2026-12-14';
const DIRETOR = 901, COORD_TEC = 902, COORD_ADM = 903, FINANCEIRO = 904, BEATRIZ = 905, COMERCIAL = 906, SEM_PERFIL = 999;
const CJ = 'Crédito Justo Assessoria', RM = 'Revisa Mais Consultoria';
const CPF = '50822134748', CPF2 = '12345678909', CNPJ = '11444777000161';
const CNJ = '5001234-59.2026.8.21.0001', CNJ2 = '0801234-84.2026.8.21.0010';
const PERFIS = ['diretor', 'coord_tecnico', 'coord_adm', 'comercial'];

async function cena(t, opcoes = {}) {
  const a = await montar({ modulos: ['cadastro'], relogio: () => new Date(AGORA), ...opcoes });
  t.after(() => a.fechar());
  return a;
}
async function calado(fazer) {
  const original = console.error;
  console.error = () => {};
  try { return await fazer(); } finally { console.error = original; }
}

// ---------- pedidos ----------
const trab = (o = {}) => ({
  tese: 'trabalhista', origem: 'Atendimento direto', responsavelId: String(COMERCIAL), nome: 'Fábio L. Correia', doc: '508.221.347-48',
  whatsapp: '(51) 99820-1144', email: 'fabio.correia@email.com', resumo: 'Trabalhou 2 anos como vendedor sem registro em carteira.', anuencia: true, ...o,
});
const indic = (o = {}) => ({
  tese: 'revisional', teseRevisional: 'Revisão de veículos', procedimento: 'Financiamento veicular', origem: 'Telefone ou WhatsApp', responsavelId: String(COORD_TEC),
  nome: 'Maria Souza', doc: CPF2, whatsapp: '51 98765-4321', email: '', resumo: 'Financiamento de veículo com juros acima da média.', anuencia: true, ...o,
});
const defesa = (a, o = {}) => ({
  tese: 'defesa', origem: 'E-mail ou site do escritório', responsavelId: String(COORD_TEC), empresaId: a.empresas[RM], contra: 'CNPJ da empresa', processo: CNJ,
  tribunal: 'TJRS · 2ª Vara Cível de Canoas', autor: 'João da Silva', tipoAcao: 'Ação de cobrança', arEm: '2026-12-10', audienciaEm: '',
  resumo: 'Cobrança de serviços contra a empresa parceira.', anuencia: true, ...o,
});
async function criar(a, corpo, usuario = COORD_ADM) {
  const r = await a.post('/api/cadastro/criar', corpo, { usuario });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  return r.corpo;
}

// ---------- o que se confere ----------
const escritas = (a) => a.f.chamadas.filter((c) => /\.(add|update|delete|set)$/.test(c.metodo)).length;
const conta = (a, tabela) => a.db.get(`SELECT COUNT(*) AS n FROM ${tabela}`).n;
const foto = (a) => JSON.stringify({ bitrix: escritas(a), negocios: a.f.negocios.size, contatos: a.f.contatos.size, eventos: conta(a, 'eventos'), auditoria: conta(a, 'auditoria') });
const negocio = (a, id) => a.f.negocios.get(Number(id));
const uf = (a, id, curto) => negocio(a, id)[`UF_CRM_DX_${curto}`];
const lista = (a, campo, nome) => String(a.f.lista(campo, nome));
const eventosDe = (a, id) => a.db.all('SELECT tipo, titulo, texto, quem_id FROM eventos WHERE caso_id = ? ORDER BY id', id);
const auditoria = (a) => a.db.all("SELECT quem_id, alvo, detalhe FROM auditoria WHERE acao = 'cadastro.criar' ORDER BY id").map((l) => ({ ...l, detalhe: JSON.parse(l.detalhe) }));
const comentariosDe = (a, id) => [...a.f.comentarios.values()].filter((c) => Number(c.ENTITY_ID) === Number(id)).map((c) => c.COMMENT);
const instante = (v) => new Date(v).toISOString();

// ---------- acesso ----------

test('rotas: três leituras e um POST, todas só para diretoria, coordenações e comercial', async (t) => {
  const a = await cena(t);
  const regras = Object.fromEntries(a.app.rotas.filter((r) => r.caminho.startsWith('/api/cadastro/')).map((r) => [`${r.metodo} ${r.caminho}`, r.regra]));
  assert.deepEqual(Object.keys(regras).sort(), ['GET /api/cadastro/consulta', 'GET /api/cadastro/painel', 'GET /api/cadastro/prazo', 'POST /api/cadastro/criar']);
  for (const regra of Object.values(regras)) assert.deepEqual(regra, { perfis: PERFIS });
});

test('sem perfil, financeiro e advogada recebem 403 em todas as rotas e nada é gravado', async (t) => {
  const a = await cena(t);
  const antes = foto(a);
  for (const usuario of [SEM_PERFIL, FINANCEIRO, BEATRIZ]) {
    for (const caminho of ['/api/cadastro/painel', `/api/cadastro/consulta?doc=${CPF}`, '/api/cadastro/prazo?ar=2026-12-10']) {
      assert.equal((await a.get(caminho, { usuario })).status, 403, `${usuario} ${caminho}`);
    }
    assert.equal((await a.post('/api/cadastro/criar', trab(), { usuario })).status, 403, `${usuario} criar`);
  }
  assert.equal(foto(a), antes);
});

// Cada rota com cada um dos seis perfis, sem perfil e sem a identidade do Gateway; e o "ver como", que só a diretoria usa.
test('acesso por tabela: cada rota com os seis perfis, sem perfil, sem identidade e no "ver como"', async (t) => {
  const a = await cena(t);
  const rotas = [['GET', '/api/cadastro/painel'], ['GET', `/api/cadastro/consulta?doc=${CPF}`], ['GET', '/api/cadastro/prazo?ar=2026-12-10'], ['POST', '/api/cadastro/criar']];
  const pedir = (metodo, caminho, op, corpo = trab({ confirmado: true })) => (metodo === 'GET' ? a.get(caminho, op) : a.post(caminho, corpo, op));
  const esperado = [[DIRETOR, 200], [COORD_TEC, 200], [COORD_ADM, 200], [FINANCEIRO, 403], [BEATRIZ, 403], [COMERCIAL, 200], [SEM_PERFIL, 403], [null, 401]];
  for (const [usuario, status] of esperado) {
    for (const [metodo, caminho] of rotas) assert.equal((await pedir(metodo, caminho, { usuario })).status, status, `${usuario} ${metodo} ${caminho}`);
  }
  assert.equal(a.f.negocios.size, 4, 'só os quatro perfis com acesso gravaram');
  assert.deepEqual(auditoria(a).map((l) => l.quem_id).sort(), ['901', '902', '903', '906']);

  // Diretoria vendo como advogada: fora; vendo como comercial: só a tese trabalhista.
  for (const [metodo, caminho] of rotas) assert.equal((await pedir(metodo, caminho, { usuario: DIRETOR, como: 'advogado' })).status, 403, `como advogado ${caminho}`);
  const comoComercial = { usuario: DIRETOR, como: 'comercial' };
  assert.equal((await a.get('/api/cadastro/painel', comoComercial)).corpo.soTrabalhista, true);
  assert.equal((await a.post('/api/cadastro/criar', indic({ confirmado: true }), comoComercial)).status, 403);
  // Quem não é da diretoria não troca de perfil pelo cabeçalho: o comercial que pede "como diretor" continua comercial.
  assert.equal((await a.post('/api/cadastro/criar', indic({ confirmado: true }), { usuario: COMERCIAL, como: 'diretor' })).status, 403);
  assert.equal((await a.get('/api/cadastro/painel', { usuario: COMERCIAL, como: 'diretor' })).corpo.soTrabalhista, true);
  assert.equal(a.f.negocios.size, 4, 'as recusas não gravaram');
});

test('POST sem o cabeçalho X-DX é recusado (403) e não grava nada', async (t) => {
  const a = await cena(t);
  const antes = foto(a);
  assert.equal((await a.post('/api/cadastro/criar', trab(), { usuario: COORD_ADM, semXDX: true })).status, 403);
  assert.equal(foto(a), antes);
});

test('GET não cadastra: o endereço do POST pedido por GET, com os campos na query, é 404 e nada é gravado', async (t) => {
  const a = await cena(t);
  const antes = foto(a);
  const query = new URLSearchParams({ ...trab(), anuencia: 'true', confirmado: 'true' }).toString();
  for (const usuario of [DIRETOR, COORD_ADM, COMERCIAL]) assert.equal((await a.get(`/api/cadastro/criar?${query}`, { usuario })).status, 404, String(usuario));
  assert.equal(foto(a), antes);
});

// ---------- painel ----------

test('painel: teses, origens, responsáveis ativos e parceiras vêm do CRM e do Bitrix24', async (t) => {
  const a = await cena(t);
  a.db.run("UPDATE colaboradores SET ativo = 0 WHERE bitrix_id = '907'");          // saiu do CRM
  a.f.usuario({ id: 908, nome: 'Dr. André Melo', ativo: false });                   // saiu do Bitrix24
  const antes = escritas(a);
  const r = await a.get('/api/cadastro/painel', { usuario: COORD_ADM });
  assert.equal(r.status, 200);
  const p = r.corpo;
  assert.equal(p.hoje, HOJE);
  assert.equal(p.soTrabalhista, false);
  assert.deepEqual(p.teses.map((x) => [x.id, x.rotulo, x.funil, x.permitida]), [
    ['trabalhista', 'Trabalhista', 'Trabalhista', true], ['revisional', 'Revisional bancária', 'Indicações', true], ['defesa', 'Defesa de empresa', 'Indicações', true],
    ['exibicao', 'Exibição de documentos', 'Indicações', true], ['busca', 'Busca e apreensão', 'Indicações', true], ['outra', 'Outra', 'Indicações', true],
  ]);
  assert.equal(p.origens[0].id, 'Atendimento direto');
  assert.deepEqual(p.origens.filter((o) => o.trafego).map((o) => o.id), ['Anúncio do escritório (tráfego pago)']);
  // Financeiro, o 907 (inativo no CRM), o 908 (inativo no Bitrix24) e o 999 (sem perfil) não podem ser responsáveis.
  assert.deepEqual(p.responsaveis.map((x) => x.id).sort(), ['901', '902', '903', '905', '906', '909', '910']);
  assert.deepEqual(p.responsaveis.find((x) => x.id === '906'), { id: '906', nome: 'Lúcia Andrade', perfil: 'comercial' });
  assert.deepEqual(p.parceiras.map((x) => [x.id, x.nome]), [[a.empresas[CJ], CJ], [a.empresas[RM], RM]]);
  assert.ok(p.parceiras.every((x) => ['', 'Ativa', 'Suspensa', 'Encerrada'].includes(x.situacao)), 'a situação no Portal vai junto, para o aviso da defesa');
  assert.deepEqual(p.revisionais, ['Revisão de veículos', 'Revisão de empréstimos', 'Revisão de imóveis', 'Agronegócio']);
  assert.ok(p.procedimentos.includes('Financiamento veicular') && p.pedidos.includes('Horas extras') && p.contra.includes('Sócio'));
  assert.equal(p.diasDefesa, 15);
  assert.equal(escritas(a), antes, 'GET não grava');
});

test('painel do comercial: só a tese trabalhista fica liberada', async (t) => {
  const a = await cena(t);
  const p = (await a.get('/api/cadastro/painel', { usuario: COMERCIAL })).corpo;
  assert.equal(p.soTrabalhista, true);
  assert.deepEqual(p.teses.filter((x) => x.permitida).map((x) => x.id), ['trabalhista']);
});

test('painel do comercial: a lista das empresas parceiras não vai para quem só cadastra o trabalhista', async (t) => {
  const a = await cena(t);
  const antes = a.f.chamadas.length;
  const p = (await a.get('/api/cadastro/painel', { usuario: COMERCIAL })).corpo;
  assert.deepEqual(p.parceiras, []);
  assert.equal(a.f.chamadas.slice(antes).filter((c) => c.metodo === 'crm.company.list').length, 0, 'nem é lida no Bitrix24');
  assert.equal((await a.get('/api/cadastro/painel', { usuario: COORD_ADM })).corpo.parceiras.length, 2);
});

// ---------- consulta do documento ----------

test('consulta: documento inválido é 400 e nem chega ao Bitrix24', async (t) => {
  const a = await cena(t);
  const antes = a.f.chamadas.length;
  const casos = [['508.221.347-90', /^CPF inválido/], ['11.444.777/0001-00', /^CNPJ inválido/], ['123', /^CPF ou CNPJ: o CPF tem 11/], ['', /^CPF ou CNPJ: informe/], ['508.221.347-4a', /^CPF ou CNPJ: use só/]];
  for (const [doc, msg] of casos) {
    const r = await a.get(`/api/cadastro/consulta?doc=${encodeURIComponent(doc)}`, { usuario: COORD_ADM });
    assert.equal(r.status, 400, doc);
    assert.match(r.corpo.erro, msg);
  }
  assert.equal(a.f.chamadas.length, antes);
});

test('consulta: CPF sem cadastro avisa que a pasta será nova', async (t) => {
  const a = await cena(t);
  const r = await a.get('/api/cadastro/consulta?doc=508.221.347-48', { usuario: COORD_ADM });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, { doc: '508.221.347-48', tipo: 'CPF', contato: null, casos: [] });
});

test('consulta: cliente já cadastrado mostra o nome e os casos dos dois funis, ativos primeiro; o comercial vê só os trabalhistas', async (t) => {
  const a = await cena(t);
  const contato = a.f.contato({ nome: 'Ana C. Prado', cpf: R.fmtDoc(CPF), telefone: '5551999990000' });
  const encerrado = a.f.novo('Indicações', 'Encerrada sem êxito', { TITLE: 'Ana — Revisão de empréstimos', CONTACT_ID: contato, TESE: 'Revisão de empréstimos', NUMERO: 'SOL-2025-0100' });
  const revisional = a.f.novo('Indicações', 'Aguardando distribuição', { TITLE: 'Ana — Revisão de veículos', CONTACT_ID: contato, TESE: 'Revisão de veículos', NUMERO: 'SOL-2026-0200' });
  const trabalhista = a.f.novo('Trabalhista', 'Contrato enviado', { TITLE: 'Ana — Reclamação trabalhista', CONTACT_ID: contato, NUMERO: 'TRB-2026-0300' });
  a.f.novo('Indicações', 'Aguardando distribuição', { TITLE: 'Outro cliente', CONTACT_ID: a.f.contato({ nome: 'Outro Cliente', cpf: CPF2 }), TESE: 'Revisão de veículos' });
  const antes = escritas(a);
  const r = (await a.get(`/api/cadastro/consulta?doc=${CPF}`, { usuario: COORD_ADM })).corpo;
  assert.deepEqual(r.contato, { id: contato, nome: 'Ana C. Prado', temWhatsapp: true, temEmail: false });
  assert.deepEqual(r.casos.map((c) => [c.id, c.numero, c.tese, c.ativo, c.rota]), [
    [trabalhista, 'TRB-2026-0300', 'Trabalhista', true, 'trabalhista'], [revisional, 'SOL-2026-0200', 'Revisão de veículos', true, 'pasta'],
    [encerrado, 'SOL-2025-0100', 'Revisão de empréstimos', false, 'pasta'],
  ]);
  const comercial = (await a.get(`/api/cadastro/consulta?doc=${CPF}`, { usuario: COMERCIAL })).corpo;
  assert.deepEqual(comercial.casos.map((c) => c.id), [trabalhista]);
  assert.equal(escritas(a), antes, 'GET não grava');
});

test('consulta de CNPJ acha o cliente pessoa jurídica pelo mesmo campo do contato', async (t) => {
  const a = await cena(t);
  const contato = a.f.contato({ nome: 'Padaria Boa Ltda', cpf: CNPJ, email: 'contato@padariaboa.com.br' });
  const r = (await a.get(`/api/cadastro/consulta?doc=${encodeURIComponent(R.fmtDoc(CNPJ))}`, { usuario: COORD_TEC })).corpo;
  assert.equal(r.tipo, 'CNPJ');
  assert.deepEqual(r.contato, { id: contato, nome: 'Padaria Boa Ltda', temWhatsapp: false, temEmail: true });
});

test('prazo da defesa: AR + 15 dias úteis, como o Portal calcula', async (t) => {
  const a = await cena(t);
  const r = (await a.get('/api/cadastro/prazo?ar=2026-12-10', { usuario: COORD_TEC })).corpo;
  assert.deepEqual(r, { ar: '2026-12-10', prazo: R.somaUteis('2026-12-10', 15), diasUteis: 15, futuro: false, vencido: false, faltam: R.uteisEntre(HOJE, R.somaUteis('2026-12-10', 15)) });
  assert.equal(r.prazo, '2027-01-04');
  assert.equal((await a.get('/api/cadastro/prazo?ar=2026-11-01', { usuario: COORD_TEC })).corpo.vencido, true);
  for (const ar of ['2026-02-30', '14/12/2026', '']) assert.equal((await a.get(`/api/cadastro/prazo?ar=${ar}`, { usuario: COORD_TEC })).status, 400, ar);
});

// ---------- cadastro: caminho feliz de cada tese ----------

test('trabalhista: contato novo com consentimento, negócio em "Novo lead" com número TRB, comercial, histórico e auditoria', async (t) => {
  const a = await cena(t);
  const r = await criar(a, trab());
  assert.deepEqual({ ...r, id: undefined }, {
    ok: true, id: undefined, numero: `TRB-2026-${r.id}`, funil: 'Trabalhista', etapa: 'Novo lead', tese: 'Trabalhista', rota: 'trabalhista', contatoNovo: true, completou: [], avisos: [],
  });
  const d = negocio(a, r.id);
  const contato = a.f.contatos.get(Number(d.CONTACT_ID));
  assert.deepEqual([contato.NAME, contato.LAST_NAME, contato[IDS.camposReaproveitados.contatoCpf], contato.PHONE[0].VALUE, contato.EMAIL[0].VALUE], ['Fábio', 'L. Correia', CPF, '5551998201144', 'fabio.correia@email.com']);
  assert.equal(instante(contato.UF_CRM_DX_LGPDEM), AGORA);
  assert.deepEqual([d.CATEGORY_ID, d.STAGE_ID, d.ASSIGNED_BY_ID, d.TITLE, d.COMPANY_ID], [String(IDS.funis.Trabalhista), a.f.etapa('Trabalhista', 'Novo lead'), String(COMERCIAL), 'Fábio L. Correia — Reclamação trabalhista', null]);
  assert.deepEqual([uf(a, r.id, 'NUMERO'), uf(a, r.id, 'TESE'), uf(a, r.id, 'ORIGEM'), uf(a, r.id, 'COMERCIAL'), uf(a, r.id, 'RESUMO')],
    [r.numero, lista(a, 'TESE', 'Trabalhista'), lista(a, 'ORIGEM', 'Cadastro manual'), String(COMERCIAL), 'Trabalhou 2 anos como vendedor sem registro em carteira.']);
  assert.deepEqual(eventosDe(a, r.id).map((e) => [e.tipo, e.titulo, e.quem_id]), [
    ['sistema', 'Cliente cadastrado à mão', String(COORD_ADM)], ['cliente', 'Anuência e consentimento (LGPD) registrados', String(COORD_ADM)],
  ]);
  const [cadastro, anuencia] = eventosDe(a, r.id);
  assert.match(cadastro.texto, /Origem: Atendimento direto\.\nResponsável: Lúcia Andrade\.\nCliente novo: contato criado no Bitrix24\./);
  assert.equal(anuencia.texto, 'Colhida no cadastro. O cliente pediu o atendimento pessoalmente em 14/12/2026. Termo de consentimento (LGPD) assinado.');
  assert.equal(comentariosDe(a, r.id).length, 2, 'o histórico vai também para a linha do tempo do negócio');
  const [aud] = auditoria(a);
  assert.deepEqual([aud.quem_id, aud.alvo, aud.detalhe.numero, aud.detalhe.contatoNovo, aud.detalhe.tese], [String(COORD_ADM), `caso:${r.id}`, r.numero, true, 'Trabalhista']);
});

test('trabalhista vindo do anúncio, com os dados do lead e responsável que não é do comercial', async (t) => {
  const a = await cena(t);
  const r = await criar(a, trab({
    origem: 'Anúncio do escritório (tráfego pago)', responsavelId: String(COORD_ADM), pedidos: ['Rescisão', 'Horas extras', 'Rescisão'], reclamada: 'Comercial Sul Ltda.',
    vinculo: 'Vendedor, sem registro', periodo: '03/2023 a 05/2025', campanha: 'Meta · rescisão dez/2026',
  }));
  assert.equal(uf(a, r.id, 'ORIGEM'), lista(a, 'ORIGEM', 'Lead de tráfego'));
  assert.deepEqual(uf(a, r.id, 'TIPOPED').map(String).sort(), [lista(a, 'TIPOPED', 'Horas extras'), lista(a, 'TIPOPED', 'Rescisão')].sort());
  assert.deepEqual(['RECLAMADA', 'VINCULO', 'PERIODO', 'CAMPANHA'].map((c) => uf(a, r.id, c)), ['Comercial Sul Ltda.', 'Vendedor, sem registro', '03/2023 a 05/2025', 'Meta · rescisão dez/2026']);
  assert.equal(uf(a, r.id, 'COMERCIAL'), '', 'o campo COMERCIAL só leva quem é do comercial');
  assert.equal(negocio(a, r.id).ASSIGNED_BY_ID, String(COORD_ADM));
  assert.match(eventosDe(a, r.id)[1].texto, /pelo anúncio do escritório em 14\/12\/2026/);
});

test('cliente já cadastrado: o contato é reaproveitado e só o que estava vazio é completado', async (t) => {
  const a = await cena(t);
  const contato = a.f.contato({ nome: 'Fábio Luiz Correia', cpf: CPF, email: 'antigo@email.com' });
  const contatos = a.f.contatos.size;
  const r = await criar(a, trab());
  assert.deepEqual([r.contatoNovo, r.completou], [false, ['WhatsApp']]);
  assert.equal(a.f.contatos.size, contatos);
  assert.equal(a.f.chamadas.filter((c) => c.metodo === 'crm.contact.add').length, 0);
  const c = a.f.contatos.get(contato);
  assert.deepEqual([c.NAME, c.LAST_NAME, c.PHONE.map((p) => p.VALUE), c.EMAIL.map((e) => e.VALUE)], ['Fábio', 'Luiz Correia', ['5551998201144'], ['antigo@email.com']]);
  assert.equal(instante(c.UF_CRM_DX_LGPDEM), AGORA);
  assert.deepEqual([negocio(a, r.id).CONTACT_ID, negocio(a, r.id).TITLE], [String(contato), 'Fábio Luiz Correia — Reclamação trabalhista']);
  assert.match(eventosDe(a, r.id)[0].texto, /Cliente já cadastrado: o caso entrou na mesma pasta \(completados: WhatsApp\)\./);
});

test('revisional sem parceira: funil Indicações em "Aguardando distribuição", anuência SIM e sem orçamento', async (t) => {
  const a = await cena(t);
  const r = await criar(a, indic(), COORD_TEC);
  assert.deepEqual([r.funil, r.etapa, r.tese, r.rota, r.numero], ['Indicações', 'Aguardando distribuição', 'Revisão de veículos', 'pasta', `SOL-2026-${r.id}`]);
  const d = negocio(a, r.id);
  assert.deepEqual([d.CATEGORY_ID, d.STAGE_ID, d.COMPANY_ID, d.ASSIGNED_BY_ID, d.TITLE], [String(IDS.funis['Indicações']), a.f.etapa('Indicações', 'Aguardando distribuição'), null, String(COORD_TEC), 'Maria Souza — Revisão de veículos']);
  assert.deepEqual(['TESE', 'PROCED', 'ORIGEM', 'ANURESP', 'ORCSIT'].map((c) => uf(a, r.id, c)), [
    lista(a, 'TESE', 'Revisão de veículos'), lista(a, 'PROCED', 'Financiamento veicular'), lista(a, 'ORIGEM', 'Cadastro manual'), lista(a, 'ANURESP', 'SIM'), lista(a, 'ORCSIT', 'Não se aplica'),
  ]);
  assert.equal(instante(uf(a, r.id, 'ANUEM')), AGORA);
  assert.equal(uf(a, r.id, 'ENVPOR'), 'Carlos Mendes');
  assert.equal(uf(a, r.id, 'ENVEM'), '', 'não há envio de parceira');
  assert.deepEqual(eventosDe(a, r.id).map((e) => e.titulo), ['Cliente cadastrado à mão', 'Anuência do cliente: SIM']);
});

test('com a parceira que indicou: tese com orçamento vai para a precificação; sem orçamento, para a distribuição', async (t) => {
  const a = await cena(t);
  const imoveis = await criar(a, indic({ teseRevisional: 'Revisão de imóveis', procedimento: 'Financiamento imobiliário', parceiraId: String(a.empresas[CJ]) }));
  assert.equal(imoveis.etapa, 'Aguardando precificação');
  assert.deepEqual([negocio(a, imoveis.id).STAGE_ID, negocio(a, imoveis.id).COMPANY_ID, uf(a, imoveis.id, 'ORCSIT')], [a.f.etapa('Indicações', 'Aguardando precificação'), String(a.empresas[CJ]), lista(a, 'ORCSIT', 'Aguardando')]);
  assert.match(eventosDe(a, imoveis.id)[0].texto, /Parceira que indicou: Crédito Justo Assessoria\./);
  const veiculos = await criar(a, indic({ parceiraId: a.empresas[RM] }));
  assert.equal(veiculos.etapa, 'Aguardando distribuição');
  assert.deepEqual([negocio(a, veiculos.id).COMPANY_ID, uf(a, veiculos.id, 'ORCSIT')], [String(a.empresas[RM]), lista(a, 'ORCSIT', 'Não se aplica')]);
  assert.equal(a.f.contatos.size, 1, 'o segundo caso entrou na mesma pasta');
});

test('exibição de documentos, busca e apreensão e outra: a tese certa no funil Indicações', async (t) => {
  const a = await cena(t);
  for (const [tese, nome] of [['exibicao', 'Exibição de documentos'], ['busca', 'Busca e apreensão'], ['outra', 'Outra']]) {
    const r = await criar(a, indic({ tese, teseRevisional: undefined, procedimento: undefined }));
    assert.deepEqual([r.funil, r.etapa, r.tese], ['Indicações', 'Aguardando distribuição', nome]);
    assert.deepEqual([uf(a, r.id, 'TESE'), uf(a, r.id, 'PROCED')], [lista(a, 'TESE', nome), '']);
    assert.equal(negocio(a, r.id).TITLE, `Maria Souza — ${nome}`);
  }
  const comParceira = await criar(a, indic({ tese: 'exibicao', parceiraId: a.empresas[CJ], confirmado: true }));
  assert.equal(comParceira.etapa, 'Aguardando precificação', 'exibição de documentos tem orçamento');
});

test('cliente pessoa jurídica: o CNPJ fica no contato e o segundo caso acha o mesmo contato', async (t) => {
  const a = await cena(t);
  const primeiro = await criar(a, indic({ tese: 'outra', nome: 'Padaria Boa Ltda', doc: R.fmtDoc(CNPJ), whatsapp: '(51) 3333-4444' }));
  const contato = Number(negocio(a, primeiro.id).CONTACT_ID);
  assert.equal(a.f.contatos.get(contato)[IDS.camposReaproveitados.contatoCpf], CNPJ);
  const segundo = await criar(a, indic({ tese: 'exibicao', nome: 'Padaria Boa', doc: CNPJ, whatsapp: '(51) 3333-4444' }));
  assert.equal(segundo.contatoNovo, false);
  assert.equal(Number(negocio(a, segundo.id).CONTACT_ID), contato);
});

test('defesa de empresa: captada em "Captado · novo", urgente, prazo AR + 15 dias úteis e sem contato de pessoa', async (t) => {
  const a = await cena(t);
  const contatos = a.f.contatos.size;
  const r = await criar(a, defesa(a, { processo: CNJ.replace(/\D/g, ''), audienciaEm: '2027-01-20T14:30' }), COORD_TEC);
  assert.deepEqual([r.funil, r.etapa, r.tese, r.rota, r.prazoDefesa, r.numero], ['Indicações', 'Captado · novo', 'Defesa da empresa', 'pasta', '2027-01-04', `SOL-2026-${r.id}`]);
  const d = negocio(a, r.id);
  assert.deepEqual([d.STAGE_ID, d.COMPANY_ID, d.CONTACT_ID, d.ASSIGNED_BY_ID, d.TITLE], [a.f.etapa('Indicações', 'Captado · novo'), String(a.empresas[RM]), null, String(COORD_TEC), `Defesa · ${CNJ} — João da Silva`]);
  assert.deepEqual(['TESE', 'ORIGEM', 'CAPTFORMA', 'CONTRA', 'ORCSIT', 'URGENTE', 'AUDIENCIA'].map((c) => uf(a, r.id, c)), [
    lista(a, 'TESE', 'Defesa da empresa'), lista(a, 'ORIGEM', 'Defesa captada'), lista(a, 'CAPTFORMA', 'Pedido manual'), lista(a, 'CONTRA', 'CNPJ da empresa'), lista(a, 'ORCSIT', 'Aguardando'), '1', '1',
  ]);
  assert.deepEqual(['PROCESSO', 'TRIBUNAL', 'AUTOR', 'TIPOACAO', 'RESUMO'].map((c) => uf(a, r.id, c)), [CNJ, 'TJRS · 2ª Vara Cível de Canoas', 'João da Silva', 'Ação de cobrança', 'Cobrança de serviços contra a empresa parceira.']);
  assert.deepEqual([uf(a, r.id, 'AREM').slice(0, 10), uf(a, r.id, 'PRZDEFESA').slice(0, 10)], ['2026-12-10', '2027-01-04']);
  assert.equal(instante(uf(a, r.id, 'AUDEM')), '2027-01-20T17:30:00.000Z', 'a hora digitada é de Brasília');
  assert.equal(instante(uf(a, r.id, 'CAPTEM')), AGORA);
  assert.equal(a.f.contatos.size, contatos);
  const [ev] = eventosDe(a, r.id);
  assert.equal(ev.titulo, 'Defesa cadastrada à mão');
  assert.match(ev.texto, /AR recebido em 10\/12\/2026; prazo de defesa até 04\/01\/2027 \(15 dias úteis\)\.\nAudiência designada\./);
  assert.match(ev.texto, /Pedido de Revisa Mais Consultoria recebido por e-mail ou pelo site do escritório em 14\/12\/2026/);
  assert.deepEqual(auditoria(a).map((l) => [l.alvo, l.detalhe.prazoDefesa, l.detalhe.processo]), [[`caso:${r.id}`, '2027-01-04', CNJ]]);
  const semAudiencia = await criar(a, defesa(a, { processo: CNJ2, contra: 'Sócio' }));
  assert.deepEqual([uf(a, semAudiencia.id, 'AUDIENCIA'), uf(a, semAudiencia.id, 'AUDEM'), uf(a, semAudiencia.id, 'CONTRA')], ['0', '', lista(a, 'CONTRA', 'Sócio')]);
});

test('virada do dia em Brasília: o ano do número, a data da anuência e o limite do AR seguem o dia de Brasília, não o de UTC', async (t) => {
  const a = await cena(t, { relogio: () => new Date('2027-01-01T02:30:00.000Z') });      // 23h30 de 31/12 em Brasília; em UTC já é 1º de janeiro
  assert.equal((await a.get('/api/cadastro/painel', { usuario: COORD_ADM })).corpo.hoje, '2026-12-31');
  const r = await criar(a, trab());
  assert.equal(r.numero, `TRB-2026-${r.id}`);
  assert.match(eventosDe(a, r.id)[1].texto, /pessoalmente em 31\/12\/2026\./);
  assert.equal((await a.get('/api/cadastro/prazo?ar=2026-12-31', { usuario: COORD_TEC })).corpo.futuro, false);
  assert.equal((await a.get('/api/cadastro/prazo?ar=2027-01-01', { usuario: COORD_TEC })).corpo.futuro, true);
  const antes = foto(a);
  const amanha = await a.post('/api/cadastro/criar', defesa(a, { arEm: '2027-01-01' }), { usuario: COORD_TEC });
  assert.deepEqual([amanha.status, amanha.corpo.erro], [400, 'Recebimento do AR: a data não pode ser depois de hoje.']);
  assert.equal(foto(a), antes);
  const d = await criar(a, defesa(a, { arEm: '2026-12-31' }), COORD_TEC);
  assert.deepEqual([d.numero, d.prazoDefesa], [`SOL-2026-${d.id}`, R.somaUteis('2026-12-31', 15)]);

  const b = await cena(t, { relogio: () => new Date('2027-01-01T03:30:00.000Z') });      // 0h30 de 1º/1 em Brasília
  assert.equal((await b.get('/api/cadastro/painel', { usuario: COORD_ADM })).corpo.hoje, '2027-01-01');
  const r2 = await criar(b, trab());
  assert.equal(r2.numero, `TRB-2027-${r2.id}`);
  assert.match(eventosDe(b, r2.id)[1].texto, /pessoalmente em 01\/01\/2027\./);
  const d2 = await criar(b, defesa(b, { arEm: '2027-01-01' }), COORD_TEC);
  assert.deepEqual([d2.numero, d2.prazoDefesa], [`SOL-2027-${d2.id}`, R.somaUteis('2027-01-01', 15)]);
});

// ---------- contato (pasta única) e textos: o que vem da base ----------
const doContato = (a, desde) => a.f.chamadas.slice(desde).filter((c) => c.metodo.startsWith('crm.contact.'));

test('contato novo: nasce com o consentimento (LGPD) num crm.contact.add só, sem atualização depois', async (t) => {
  const a = await cena(t);
  const antes = a.f.chamadas.length;
  const r = await criar(a, trab());
  const gravou = doContato(a, antes).filter((c) => c.metodo !== 'crm.contact.list');
  assert.deepEqual(gravou.map((c) => c.metodo), ['crm.contact.add']);
  const f = gravou[0].params.fields;
  assert.deepEqual([f.NAME, f.LAST_NAME, f[IDS.camposReaproveitados.contatoCpf], f.PHONE, f.EMAIL], [
    'Fábio', 'L. Correia', CPF, [{ VALUE: '5551998201144', VALUE_TYPE: 'MOBILE' }], [{ VALUE: 'fabio.correia@email.com', VALUE_TYPE: 'WORK' }],
  ]);
  assert.equal(instante(f.UF_CRM_DX_LGPDEM), AGORA);
  assert.equal(instante(a.f.contatos.get(Number(negocio(a, r.id).CONTACT_ID)).UF_CRM_DX_LGPDEM), AGORA);
});

test('cliente já cadastrado: WhatsApp e e-mail que faltavam e o consentimento vão num crm.contact.update só; o que já havia fica', async (t) => {
  const a = await cena(t);
  const semNada = a.f.contato({ nome: 'Fábio Luiz Correia', cpf: CPF });
  let antes = a.f.chamadas.length;
  const r1 = await criar(a, trab());
  assert.deepEqual([r1.contatoNovo, r1.completou], [false, ['WhatsApp', 'e-mail']]);
  let gravou = doContato(a, antes).filter((c) => c.metodo !== 'crm.contact.list');
  assert.deepEqual(gravou.map((c) => [c.metodo, Number(c.params.id)]), [['crm.contact.update', semNada]]);
  const f = gravou[0].params.fields;
  assert.deepEqual(Object.keys(f).sort(), ['EMAIL', 'PHONE', 'UF_CRM_DX_LGPDEM']);
  assert.deepEqual([f.PHONE, f.EMAIL, instante(f.UF_CRM_DX_LGPDEM)], [[{ VALUE: '5551998201144', VALUE_TYPE: 'MOBILE' }], [{ VALUE: 'fabio.correia@email.com', VALUE_TYPE: 'WORK' }], AGORA]);
  const c1 = a.f.contatos.get(semNada);
  assert.deepEqual([c1.PHONE.map((p) => p.VALUE), c1.EMAIL.map((e) => e.VALUE), instante(c1.UF_CRM_DX_LGPDEM)], [['5551998201144'], ['fabio.correia@email.com'], AGORA]);

  // Com WhatsApp e e-mail no cadastro, só o consentimento é gravado.
  const completo = a.f.contato({ nome: 'Maria Souza', cpf: CPF2, telefone: '5551912345678', email: 'maria@antigo.example' });
  antes = a.f.chamadas.length;
  const r2 = await criar(a, indic({ email: 'maria@novo.example' }));
  assert.deepEqual([r2.contatoNovo, r2.completou], [false, []]);
  gravou = doContato(a, antes).filter((c) => c.metodo !== 'crm.contact.list');
  assert.deepEqual(gravou.map((c) => [c.metodo, Number(c.params.id), Object.keys(c.params.fields)]), [['crm.contact.update', completo, ['UF_CRM_DX_LGPDEM']]]);
  const c2 = a.f.contatos.get(completo);
  assert.deepEqual([c2.PHONE.map((p) => p.VALUE), c2.EMAIL.map((e) => e.VALUE), instante(c2.UF_CRM_DX_LGPDEM)], [['5551912345678'], ['maria@antigo.example'], AGORA]);
  assert.match(eventosDe(a, r2.id)[0].texto, /Cliente já cadastrado: o caso entrou na mesma pasta\./);
});

test('pasta única pelo CNPJ: uma leitura só (a do contatoPorDoc) acha o contato gravado com a pontuação, na consulta e no cadastro', async (t) => {
  const a = await cena(t);
  const padaria = a.f.contato({ nome: 'Padaria Boa Ltda', cpf: R.fmtDoc(CNPJ), telefone: '5551933334444' });
  let antes = a.f.chamadas.length;
  const r = (await a.get(`/api/cadastro/consulta?doc=${CNPJ}`, { usuario: COORD_TEC })).corpo;
  assert.deepEqual([r.doc, r.tipo, r.contato], [R.fmtDoc(CNPJ), 'CNPJ', { id: padaria, nome: 'Padaria Boa Ltda', temWhatsapp: true, temEmail: false }]);
  assert.deepEqual(doContato(a, antes).map((c) => c.metodo), ['crm.contact.list'], 'a busca já traz o contato inteiro');
  const outro = '19131243000197';                                     // CNPJ válido, sem cadastro
  assert.equal(R.docValido(outro), true);
  assert.deepEqual((await a.get(`/api/cadastro/consulta?doc=${outro}`, { usuario: COORD_TEC })).corpo, { doc: R.fmtDoc(outro), tipo: 'CNPJ', contato: null, casos: [] });
  antes = a.f.chamadas.length;
  const c = await criar(a, indic({ tese: 'outra', nome: 'Padaria Boa', doc: CNPJ, whatsapp: '(51) 3333-4444', email: 'contato@padariaboa.example' }));
  assert.deepEqual([c.contatoNovo, c.completou, Number(negocio(a, c.id).CONTACT_ID)], [false, ['e-mail'], padaria]);
  assert.deepEqual(doContato(a, antes).map((x) => x.metodo), ['crm.contact.list', 'crm.contact.update']);
  assert.equal(a.f.contatos.size, 1);
});

test('textos do cadastro passam por D.texto (marcas de direção saem; o que não se lê não conta) e o processo por D.cnj', async (t) => {
  const a = await cena(t);
  const antes = foto(a);
  const recusas = [
    [trab({ nome: 'ㅤㅤㅤㅤ' }), 'Nome completo: preencha.'],
    [trab({ nome: 'F​​a' }), 'Nome completo: escreva pelo menos 3 caracteres.'],
    [trab({ resumo: '⁦⁩ ⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀' }), 'Resumo do caso: preencha.'],
    [trab({ reclamada: 7 }), 'Reclamada: texto inválido.'],
  ];
  for (const [corpo, msg] of recusas) {
    const r = await a.post('/api/cadastro/criar', corpo, { usuario: COORD_ADM });
    assert.equal(r.status, 400, msg);
    assert.equal(r.corpo.erro, msg);
  }
  for (const [processo, msg] of [
    ['', 'Número do processo: informe o número CNJ (20 dígitos).'], [5001234, 'Número do processo: informe o número CNJ (20 dígitos).'],
    ['5001234-58.2026.8.21.0001', 'Número do processo: confira o número CNJ (20 dígitos, com os dígitos verificadores).'],
  ]) {
    const r = await a.post('/api/cadastro/criar', defesa(a, { processo }), { usuario: COORD_TEC });
    assert.equal(r.status, 400, String(processo));
    assert.equal(r.corpo.erro, msg);
  }
  assert.equal(foto(a), antes, 'nada gravado nas recusas');

  const r = await criar(a, trab({ nome: 'Fábio‮ L. Correia', resumo: 'Trabalhou⁦ 2 anos como vendedor⁩ sem registro em carteira.', reclamada: '​⁧ ⁩', vinculo: 'Vendedor‫, sem registro' }));
  const d = negocio(a, r.id), contato = a.f.contatos.get(Number(d.CONTACT_ID));
  assert.deepEqual([contato.NAME, contato.LAST_NAME, d.TITLE], ['Fábio', 'L. Correia', 'Fábio L. Correia — Reclamação trabalhista']);
  assert.deepEqual(['RESUMO', 'RECLAMADA', 'VINCULO'].map((c) => uf(a, r.id, c)), ['Trabalhou 2 anos como vendedor sem registro em carteira.', '', 'Vendedor, sem registro']);
  const def = await criar(a, defesa(a, { processo: ' 5001234 59 2026 8 21 0001 ', autor: 'João‮ da Silva' }), COORD_TEC);
  assert.deepEqual([uf(a, def.id, 'PROCESSO'), uf(a, def.id, 'AUTOR'), negocio(a, def.id).TITLE], [CNJ, 'João da Silva', `Defesa · ${CNJ} — João da Silva`]);
});

// ---------- recusas ----------

test('validação do cliente: cada campo errado é recusado com a mensagem do campo e nada é gravado', async (t) => {
  const a = await cena(t);
  const outra = a.f.empresa({ nome: 'Cliente Qualquer S.A.', COMPANY_TYPE: 'CUSTOMER' });
  a.db.run("UPDATE colaboradores SET ativo = 0 WHERE bitrix_id = '907'");
  const antes = foto(a);
  const casos = [
    [trab({ tese: 'civel' }), /^Tese: escolha/], [trab({ origem: 'Google' }), /^Origem: escolha/], [['trabalhista'], /^O envio tem de ser um objeto JSON/],
    [trab({ nome: '  ' }), /^Nome completo: preencha/], [trab({ nome: 'Fá' }), /^Nome completo: escreva pelo menos 3/], [trab({ nome: 'F'.repeat(121) }), /^Nome completo: no máximo 120/],
    [trab({ doc: '508.221.347-90' }), /^CPF inválido/], [trab({ doc: '' }), /^CPF ou CNPJ: informe/], [trab({ doc: '508.221.347-480' }), /^CPF ou CNPJ: o CPF tem 11/],
    [trab({ whatsapp: '9820-1144' }), /^WhatsApp: confira/], [trab({ whatsapp: '(51) 89820-1144' }), /^WhatsApp: confira/], [trab({ whatsapp: '' }), /^WhatsApp: informe/],
    [trab({ email: 'fabio@' }), /^E-mail: confira/], [trab({ resumo: 'curto' }), /^Resumo do caso: escreva pelo menos 10/], [trab({ resumo: 'x'.repeat(2001) }), /^Resumo do caso: no máximo 2000/],
    [trab({ anuencia: false }), /^Marque a anuência/], [trab({ anuencia: 'true' }), /^Marque a anuência/], [trab({ pedidos: ['Inventado'] }), /^Tipos de pedido:/],
    [trab({ responsavelId: String(FINANCEIRO) }), /^Responsável:/], [trab({ responsavelId: '907' }), /^Responsável:/], [trab({ responsavelId: String(SEM_PERFIL) }), /^Responsável:/],
    [indic({ teseRevisional: 'Trabalhista' }), /^Tese revisional:/], [indic({ procedimento: 'Leasing' }), /^Procedimento:/], [indic({ parceiraId: outra }), /^Parceira que indicou:/],
  ];
  for (const [corpo, msg] of casos) {
    const r = await a.post('/api/cadastro/criar', corpo, { usuario: COORD_ADM });
    assert.equal(r.status, 400, JSON.stringify(corpo).slice(0, 120));
    assert.match(r.corpo.erro, msg);
  }
  assert.equal(foto(a), antes);
});

// O e-mail do cliente vai para links mailto: (Faturas e cobrança), e lá "?", "&", "=", "%", "#", "/" e "," virariam cópia oculta,
// assunto ou outro destinatário: só entra endereço comum.
test('e-mail com caractere que mudaria um link mailto: é recusado sem gravar; endereço comum (com +, ponto e hífen) continua valendo', async (t) => {
  const a = await cena(t);
  const antes = foto(a);
  for (const email of ['fabio@email.com?bcc=espiao%40fora.example&x=', 'fabio@email.com&cc=espiao%40fora.example', 'fabio%3Fbcc@email.com', 'fabio@email.com#x', 'fabio@email.com/x', 'fa=bio@email.com', 'fa!bio@email.com']) {
    const r = await a.post('/api/cadastro/criar', trab({ email }), { usuario: COORD_ADM });
    assert.deepEqual([r.status, r.corpo.erro], [400, 'E-mail: confira o endereço.'], email);
  }
  assert.equal(foto(a), antes);
  const r = await criar(a, trab({ email: 'Fabio.Correia+trabalho@e-mail.com.br' }));
  assert.equal(a.f.contatos.get(Number(negocio(a, r.id).CONTACT_ID)).EMAIL[0].VALUE, 'fabio.correia+trabalho@e-mail.com.br');
});

test('validação da defesa: CNJ, AR no futuro, audiência, empresa que não é parceira e campos vazios são recusados sem gravar', async (t) => {
  const a = await cena(t);
  const cliente = a.f.empresa({ nome: 'Cliente Qualquer S.A.', COMPANY_TYPE: 'CUSTOMER' });
  const antes = foto(a);
  const casos = [
    [{ processo: '5001234-58.2026.8.21.0001' }, /^Número do processo: confira/], [{ processo: '' }, /^Número do processo: informe/],
    [{ arEm: '2026-12-15' }, /^Recebimento do AR: a data não pode ser depois de hoje/], [{ arEm: '' }, /^Recebimento do AR: informe/], [{ arEm: '2026-02-30' }, /^Recebimento do AR: data inválida/],
    [{ audienciaEm: '2027-01-20 14:30' }, /^Audiência: data e hora inválidas/], [{ contra: 'Empresa' }, /^Contra quem:/], [{ tribunal: '' }, /^Tribunal e vara: preencha/],
    [{ autor: 'J' }, /^Autor da ação:/], [{ tipoAcao: '' }, /^Tipo de ação:/], [{ empresaId: cliente }, /^Empresa parceira:/], [{ empresaId: '' }, /^Empresa parceira:/],
    [{ anuencia: false }, /^Marque que o pedido da empresa foi registrado/], [{ resumo: '' }, /^Resumo do caso: preencha/],
  ];
  for (const [mudar, msg] of casos) {
    const r = await a.post('/api/cadastro/criar', defesa(a, mudar), { usuario: COORD_TEC });
    assert.equal(r.status, 400, JSON.stringify(mudar));
    assert.match(r.corpo.erro, msg);
  }
  assert.equal(foto(a), antes);
});

test('entrada estranha: id negativo, objeto, lista, __proto__, tipo trocado, data impossível e texto gigante são recusados sem gravar', async (t) => {
  const a = await cena(t);
  const antes = foto(a);
  const recusas = [
    [trab({ tese: { id: 'trabalhista' } }), /^Tese: escolha/], [trab({ tese: '__proto__' }), /^Tese: escolha/], [trab({ tese: 'constructor' }), /^Tese: escolha/],
    [trab({ origem: ['Atendimento direto'] }), /^Origem: escolha/], [trab({ origem: 'toString' }), /^Origem: escolha/],
    [trab({ responsavelId: -906 }), /^Responsável:/], [trab({ responsavelId: '-906' }), /^Responsável:/], [trab({ responsavelId: { id: '906' } }), /^Responsável:/],
    [trab({ responsavelId: ['906'] }), /^Responsável:/], [trab({ responsavelId: '906 OR 1=1' }), /^Responsável:/], [trab({ responsavelId: 906.5 }), /^Responsável:/],
    [trab({ nome: { nome: 'Fábio' } }), /^Nome completo: texto inválido/], [trab({ nome: ['Fábio L. Correia'] }), /^Nome completo: texto inválido/],
    [trab({ doc: { cpf: CPF } }), /^CPF ou CNPJ: informe/], [trab({ doc: [CPF] }), /^CPF ou CNPJ: informe/], [trab({ doc: '508.221.347-48<script>' }), /^CPF ou CNPJ: use só/],
    [trab({ whatsapp: 51998201144 }), /^WhatsApp: informe/], [trab({ whatsapp: '(51) 99820-1144; DROP' }), /^WhatsApp: use só/],
    [trab({ email: ['fabio@email.com'] }), /^E-mail: texto inválido/], [trab({ email: '<img src=x onerror=alert(1)>@x.com' }), /^E-mail: confira/],
    [trab({ pedidos: 'Horas extras' }), /^Tipos de pedido:/], [trab({ pedidos: [{}] }), /^Tipos de pedido:/], [trab({ pedidos: ['__proto__'] }), /^Tipos de pedido:/],
    [trab({ anuencia: 1 }), /^Marque a anuência/], [trab({ anuencia: {} }), /^Marque a anuência/], [trab({ anuencia: [true] }), /^Marque a anuência/],
    [trab({ resumo: 'x'.repeat(200000) }), /^Resumo do caso: no máximo 2000/], [trab({ vinculo: 'v'.repeat(201) }), /^Vínculo e cargo: no máximo 200/],
    [indic({ parceiraId: -1 }), /^Parceira que indicou:/], [indic({ parceiraId: { id: a.empresas[CJ] } }), /^Parceira que indicou:/], [indic({ parceiraId: '1e3' }), /^Parceira que indicou:/],
    [indic({ teseRevisional: ['Revisão de veículos'] }), /^Tese revisional:/], [indic({ procedimento: { nome: 'Financiamento veicular' } }), /^Procedimento:/],
    [defesa(a, { empresaId: -3 }), /^Empresa parceira:/], [defesa(a, { empresaId: '__proto__' }), /^Empresa parceira:/], [defesa(a, { contra: ['Sócio'] }), /^Contra quem:/],
    [defesa(a, { arEm: '2026-02-29' }), /^Recebimento do AR: data inválida/], [defesa(a, { arEm: 20261210 }), /^Recebimento do AR: data inválida/],
    [defesa(a, { arEm: '1999-12-31' }), /^Recebimento do AR: data inválida/], [defesa(a, { audienciaEm: '2027-02-30T10:00' }), /^Audiência: data e hora inválidas/],
    [defesa(a, { audienciaEm: '2027-01-20T24:00' }), /^Audiência: data e hora inválidas/], [defesa(a, { processo: { cnj: CNJ } }), /^Número do processo:/],
    [defesa(a, { tribunal: 't'.repeat(201) }), /^Tribunal e vara: no máximo 200/],
  ];
  for (const [corpo, msg] of recusas) {
    const r = await a.post('/api/cadastro/criar', corpo, { usuario: COORD_TEC });
    assert.equal(r.status, 400, JSON.stringify(corpo).slice(0, 160));
    assert.match(r.corpo.erro, msg, JSON.stringify(corpo).slice(0, 160));
  }
  // "__proto__" como chave do JSON fica como campo comum: não vira protótipo nem traz a anuência por herança.
  const { anuencia, ...semAnuencia } = trab();
  assert.equal(anuencia, true);
  const cru = JSON.stringify(semAnuencia).replace(/^\{/, '{"__proto__":{"anuencia":true,"confirmado":true},');
  const r = await a.post('/api/cadastro/criar', cru, { usuario: COORD_TEC });
  assert.deepEqual([r.status, r.corpo.erro], [400, 'Marque a anuência do cliente e o termo de consentimento (LGPD) para cadastrar.']);
  assert.equal((await a.post('/api/cadastro/criar', '[]', { usuario: COORD_TEC })).status, 400);
  assert.equal((await a.post('/api/cadastro/criar', 'null', { usuario: COORD_TEC })).status, 400);
  // Consulta e prazo: documento e data só no formato certo.
  for (const doc of ['%3Cimg%20src%3Dx%3E', `${CPF}&doc=${CPF2}x`, '1'.repeat(30), '11111111111']) {
    assert.equal((await a.get(`/api/cadastro/consulta?doc=${doc}`, { usuario: COORD_TEC })).status, doc.includes('&') ? 200 : 400, doc);
  }
  for (const ar of ['2026-13-01', '2026-12-32', 'amanha', '2026-12-1', '0000-00-00']) assert.equal((await a.get(`/api/cadastro/prazo?ar=${ar}`, { usuario: COORD_TEC })).status, 400, ar);
  assert.equal(foto(a), antes, 'nada gravado');
});

test('o comercial cadastra só a tese trabalhista', async (t) => {
  const a = await cena(t);
  const antes = foto(a);
  for (const corpo of [indic(), indic({ tese: 'outra' }), defesa(a)]) {
    const r = await a.post('/api/cadastro/criar', corpo, { usuario: COMERCIAL });
    assert.equal(r.status, 403);
    assert.equal(r.corpo.erro, 'O seu perfil cadastra só casos da tese trabalhista.');
  }
  assert.equal(foto(a), antes);
  const r = await criar(a, trab(), COMERCIAL);
  assert.equal(uf(a, r.id, 'COMERCIAL'), String(COMERCIAL));
});

// ---------- caso repetido ----------

test('caso ativo da mesma tese pede confirmação antes de gravar; encerrado ou de outra tese, não', async (t) => {
  const a = await cena(t);
  const contato = a.f.contato({ nome: 'Fábio L. Correia', cpf: CPF, telefone: '5551998201144' });
  const ativo = a.f.novo('Trabalhista', 'Contrato enviado', { TITLE: 'Fábio — Reclamação trabalhista', CONTACT_ID: contato, NUMERO: 'TRB-2026-0900' });
  const antes = foto(a);
  const r = await criar(a, trab());
  assert.equal(r.ok, false);
  assert.equal(r.confirmar, 'Fábio L. Correia já tem um caso ativo de Trabalhista: TRB-2026-0900 (Contrato enviado). Cadastrar outro caso da mesma tese mesmo assim?');
  assert.deepEqual(r.casos.map((c) => c.id), [ativo]);
  assert.equal(foto(a), antes, 'a pergunta não grava nada');
  const confirmado = await criar(a, trab({ confirmado: true }));
  assert.equal(confirmado.ok, true);
  assert.equal(auditoria(a)[0].detalhe.confirmado, true);
  // Outra tese do mesmo cliente segue sem pergunta.
  assert.equal((await criar(a, indic({ doc: CPF }))).ok, true);
  // Só casos encerrados: também segue sem pergunta.
  const b = await cena(t);
  const outro = b.f.contato({ nome: 'Fábio L. Correia', cpf: CPF });
  b.f.novo('Trabalhista', 'Encerrada sem êxito', { TITLE: 'Fábio — Reclamação trabalhista', CONTACT_ID: outro, NUMERO: 'TRB-2025-0100' });
  b.f.novo('Indicações', 'Aguardando distribuição', { TITLE: 'Fábio — Revisão de veículos', CONTACT_ID: outro, TESE: 'Revisão de veículos' });
  assert.equal((await criar(b, trab())).ok, true);
  // "Cliente respondeu NÃO" ainda é pedido pendente: pergunta.
  const c = await cena(t);
  const terceiro = c.f.contato({ nome: 'Maria Souza', cpf: CPF2 });
  c.f.novo('Indicações', 'Cliente respondeu NÃO', { TITLE: 'Maria — Revisão de veículos', CONTACT_ID: terceiro, TESE: 'Revisão de veículos', NUMERO: 'SOL-2026-0500' });
  assert.match((await criar(c, indic())).confirmar, /SOL-2026-0500 \(Cliente respondeu NÃO\)/);
});

test('defesa repetida do mesmo processo pede confirmação; outro processo segue direto', async (t) => {
  const a = await cena(t);
  const primeira = await criar(a, defesa(a));
  const antes = foto(a);
  const r = await criar(a, defesa(a, { processo: CNJ.replace(/\D/g, '') }));
  assert.equal(r.ok, false);
  assert.equal(r.confirmar, `Revisa Mais Consultoria já tem defesa ativa do processo ${CNJ}: SOL-2026-${primeira.id} (Captado · novo). Cadastrar outra defesa do mesmo processo mesmo assim?`);
  assert.equal(foto(a), antes);
  assert.equal((await criar(a, defesa(a, { confirmado: true }))).ok, true);
  assert.equal((await criar(a, defesa(a, { processo: CNJ2 }))).ok, true);
  assert.equal((await criar(a, defesa(a, { empresaId: a.empresas[CJ] }))).ok, true, 'o mesmo processo, de outra parceira');
});

// ---------- falhas do Bitrix24 ----------

test('Bitrix24 fora ao criar o negócio: erro, nada no histórico nem na auditoria; a nova tentativa usa o mesmo contato', async (t) => {
  const a = await cena(t);
  a.f.falhar('crm.deal.add', 1);
  const r = await calado(() => a.post('/api/cadastro/criar', trab(), { usuario: COORD_ADM }));
  assert.ok(r.status >= 500, String(r.status));
  assert.deepEqual([a.f.negocios.size, conta(a, 'eventos'), conta(a, 'auditoria')], [0, 0, 0]);
  const contatos = a.f.contatos.size;
  const segunda = await criar(a, trab());
  assert.equal(segunda.contatoNovo, false);
  assert.equal(a.f.contatos.size, contatos);
});

test('número que não grava no negócio vira aviso, sem desfazer o cadastro', async (t) => {
  const a = await cena(t);
  a.f.falhar('crm.deal.update', 1);
  const r = await calado(() => criar(a, trab()));
  assert.equal(r.ok, true);
  assert.equal(r.avisos.length, 1);
  assert.match(r.avisos[0], new RegExp(`número TRB-2026-${r.id} não foi gravado`));
  assert.equal(conta(a, 'auditoria'), 1);
});

test('histórico que não grava vira aviso, sem desfazer o cadastro; a cópia na linha do tempo do negócio que falha não tira o evento do CRM', async (t) => {
  const a = await cena(t);
  a.f.falhar('crm.timeline.comment.add', 2);
  const r = await calado(() => criar(a, trab()));
  assert.deepEqual(r.avisos, []);
  assert.deepEqual(eventosDe(a, r.id).map((e) => e.titulo), ['Cliente cadastrado à mão', 'Anuência e consentimento (LGPD) registrados']);
  assert.equal(comentariosDe(a, r.id).length, 0);

  const D = require('../dominio');
  const original = D.historico.registrar;
  D.historico.registrar = async (ctx, ev) => { if (ev.titulo === 'Cliente cadastrado à mão') throw new Error('banco indisponível'); return original(ctx, ev); };
  let r2;
  try { r2 = await calado(() => criar(a, indic())); } finally { D.historico.registrar = original; }
  assert.equal(r2.ok, true);
  assert.deepEqual(r2.avisos, ['O caso foi criado, mas "Cliente cadastrado à mão" não entrou no histórico. Registre como anotação na pasta do caso.']);
  assert.deepEqual(eventosDe(a, r2.id).map((e) => e.titulo), ['Anuência do cliente: SIM']);
  assert.equal(uf(a, r2.id, 'NUMERO'), r2.numero);
  assert.deepEqual(auditoria(a).map((l) => l.alvo), [`caso:${r.id}`, `caso:${r2.id}`]);
});

test('Bitrix24 fora no meio: a mensagem diz que o contato ficou gravado e que tentar de novo é seguro; na defesa, que pode repetir', async (t) => {
  const a = await cena(t);
  a.f.falhar('crm.deal.add', 1);
  const novo = await calado(() => a.post('/api/cadastro/criar', trab(), { usuario: COORD_ADM }));
  assert.equal(novo.status, 502);
  assert.equal(novo.corpo.erro, 'O Bitrix24 não confirmou a criação do caso. O contato do cliente já foi criado: tente de novo em instantes — o CRM usa o mesmo contato e, se o caso tiver sido criado, mostra antes de criar outro.');
  assert.deepEqual([a.f.contatos.size, a.f.negocios.size, conta(a, 'eventos'), conta(a, 'auditoria')], [1, 0, 0, 0]);

  a.f.falhar('crm.deal.add', 1);
  const existente = await calado(() => a.post('/api/cadastro/criar', indic({ doc: CPF }), { usuario: COORD_ADM }));
  assert.equal(existente.status, 502);
  assert.match(existente.corpo.erro, /O contato do cliente já foi atualizado: tente de novo/);

  a.f.falhar('crm.deal.add', 1);
  const def = await calado(() => a.post('/api/cadastro/criar', defesa(a), { usuario: COORD_TEC }));
  assert.deepEqual([def.status, def.corpo.erro], [502, 'O Bitrix24 não confirmou a criação da defesa. Tente de novo em instantes: se ela tiver sido criada, o CRM mostra antes de criar outra do mesmo processo.']);
  assert.deepEqual([a.f.contatos.size, a.f.negocios.size, conta(a, 'eventos'), conta(a, 'auditoria')], [1, 0, 0, 0]);
  assert.equal((await criar(a, trab())).contatoNovo, false, 'a nova tentativa usa o mesmo contato');
});

test('Bitrix24 fora antes do negócio (busca ou gravação do contato): erro e nada criado nem registrado', async (t) => {
  const a = await cena(t);
  for (const metodo of ['crm.contact.list', 'crm.contact.add']) {
    a.f.falhar(metodo, 1);
    const r = await calado(() => a.post('/api/cadastro/criar', trab(), { usuario: COORD_ADM }));
    assert.ok(r.status >= 500, `${metodo}: ${r.status}`);
    assert.ok(typeof r.corpo.erro === 'string' && r.corpo.erro.length > 10, metodo);
    assert.deepEqual([a.f.contatos.size, a.f.negocios.size, conta(a, 'eventos'), conta(a, 'auditoria')], [0, 0, 0, 0], metodo);
  }
  const contato = a.f.contato({ nome: 'Fábio L. Correia', cpf: CPF });
  a.f.falhar('crm.contact.update', 1);
  const r = await calado(() => a.post('/api/cadastro/criar', trab(), { usuario: COORD_ADM }));
  assert.ok(r.status >= 500);
  assert.deepEqual([a.f.negocios.size, conta(a, 'eventos'), conta(a, 'auditoria')], [0, 0, 0]);
  assert.equal(a.f.contatos.get(contato).UF_CRM_DX_LGPDEM || '', '', 'o consentimento não foi gravado pela metade');
});

// ---------- modo de exemplo e desempenho ----------

test('modo de exemplo: o cadastro acha o cliente do exemplo e grava só no Bitrix24 de exemplo', async (t) => {
  let exemplo = null;
  const a = await cena(t, { demo: { criar: async (o) => (exemplo = await require('../demo').criar({ ...o, extensoes: ['cadastro'] })) } });
  const modo = { usuario: DIRETOR, demo: true, persona: COORD_ADM };
  const p = await a.get('/api/cadastro/painel', modo);
  assert.equal(p.status, 200);
  assert.ok(p.corpo.parceiras.length >= 2 && p.corpo.responsaveis.some((x) => x.perfil === 'comercial'));
  const ana = [...exemplo.f.contatos.values()].find((c) => c.NAME === 'Ana' && /Prado/.test(c.LAST_NAME));
  const doc = ana[IDS.camposReaproveitados.contatoCpf];
  const r = (await a.get(`/api/cadastro/consulta?doc=${doc}`, modo)).corpo;
  assert.equal(r.contato.id, Number(ana.ID));
  assert.ok(r.casos.length >= 1 && r.casos.every((c) => c.numero));
  const novos = exemplo.f.negocios.size;
  const c = await a.post('/api/cadastro/criar', trab(), modo);
  assert.equal(c.status, 200, JSON.stringify(c.corpo));
  assert.equal(exemplo.f.negocios.size, novos + 1);
  assert.deepEqual([a.f.negocios.size, a.f.contatos.size, conta(a, 'eventos')], [0, 0, 0], 'nada no Bitrix24 nem no banco de verdade');
  assert.equal(exemplo.db.get('SELECT COUNT(*) AS n FROM eventos WHERE caso_id = ?', c.corpo.id).n, 2);
});

test('chamadas ao Bitrix24: o painel e a consulta não crescem com o dobro de negócios', async (t) => {
  const a = await cena(t);
  const contato = a.f.contato({ nome: 'Ana C. Prado', cpf: CPF });
  const encher = (n) => {
    for (let i = 0; i < n; i += 1) {
      a.f.novo('Indicações', 'Aguardando distribuição', { TITLE: `Cliente ${i} — Revisão de veículos`, TESE: 'Revisão de veículos', CONTACT_ID: i % 5 ? undefined : contato });
      a.f.novo('Trabalhista', 'Novo lead', { TITLE: `Lead ${i}`, CONTACT_ID: i % 5 ? undefined : contato });
    }
  };
  const medir = async () => {
    const antes = a.f.chamadas.length;
    for (const caminho of ['/api/cadastro/painel', `/api/cadastro/consulta?doc=${CPF}`]) assert.equal((await a.get(caminho, { usuario: COORD_ADM })).status, 200);
    return a.f.chamadas.length - antes;
  };
  encher(20);
  await medir();                                                         // aquece o que o cliente do Bitrix24 guarda (listas, usuários)
  const com40 = await medir();
  encher(20);
  assert.equal(await medir(), com40);
  assert.ok(com40 <= 8, `chamadas: ${com40}`);
});

test('chamadas ao Bitrix24: cadastrar quem já tem muitos casos não cresce com o dobro deles', async (t) => {
  const a = await cena(t);
  const medir = async (doc, casos) => {
    const contato = a.f.contato({ nome: `Cliente ${doc}`, cpf: doc, telefone: '5551912345678' });
    for (let i = 0; i < casos; i += 1) {
      a.f.novo('Indicações', i % 2 ? 'Aguardando distribuição' : 'Encerrada sem êxito', { TITLE: `Caso ${i}`, CONTACT_ID: contato, TESE: 'Revisão de imóveis', ADVOGADO: i % 3 ? '905' : '909' });
    }
    const antes = a.f.chamadas.length;
    assert.equal((await criar(a, indic({ doc, nome: `Cliente ${doc}` }), COORD_TEC)).ok, true);
    return a.f.chamadas.slice(antes).map((c) => c.metodo);
  };
  await medir('52998224725', 3);                                        // aquece o que o cliente do Bitrix24 guarda
  const com15 = await medir(CPF2, 15);
  const com30 = await medir('11144477735', 30);
  assert.deepEqual(com30, com15);
  assert.ok(com15.length <= 12, com15.join(', '));
});
