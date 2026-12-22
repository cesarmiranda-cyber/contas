'use strict';
// De ponta a ponta, sem rede de fora: Portal do Parceiro ↔ Bitrix24 ↔ CRM no MESMO Bitrix24 de mentira.
// O Portal de verdade (portal/server.js) sobe com o cliente dele (portal/bitrix.js) apontado para o Bitrix24 de mentira do CRM
// (crm/bitrix-falso.js, o mais estrito: recusa campo desconhecido, item fora da lista, filtro vazio…). Uma parceira entra pelo
// convite e, pela API do Portal, cria: um rascunho de indicação, uma indicação enviada (checklist resolvido e os quatro aceites),
// uma defesa e um chamado; dá ciência e pede mais prazo numa diligência que a DEXSATA pediu; escreve no caso. Depois o CRM
// (GET /api/indicacoes/…), lendo o mesmo Bitrix24, tem de mostrar cada um na etapa certa, com a parceira e o cliente certos.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const Portal = require('../../portal/server');
const PortalBitrix = require('../../portal/bitrix');
const R = require('../../lib/regras');
const D = require('../dominio');

const SEGREDO = 'segredo-de-ponta-a-ponta-do-funil-de-indicacoes-com-folga';
const SENHA = 'SenhaForte123';

async function subirPortal(t, f) {
  const bx = PortalBitrix.criar('https://falso.invalid/rest/1/x/', f.buscar, { esperas: [1, 1, 1] });
  const app = Portal.criarApp({ banco: ':memory:', bitrix: bx, tokenInterno: SEGREDO, cookieSeguro: false });
  await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`;
  t.after(() => new Promise((ok) => { app.servidor.closeAllConnections?.(); app.servidor.close(() => { app.db.close(); ok(); }); }));
  let cookie = '';
  const pedir = async (caminho, corpo) => {
    const r = await fetch(base + caminho, { method: corpo ? 'POST' : 'GET', headers: { ...(corpo ? { 'Content-Type': 'application/json', 'X-DX': '1' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
    const saida = { status: r.status, corpo: await r.json().catch(() => null), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
    return saida;
  };
  const entrar = async (empresaId, nome, email) => {
    const c = await fetch(`${base}/interno/parceira`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DX-Interno': SEGREDO }, body: JSON.stringify({ empresaId, nome, email }) }).then((r) => r.json());
    assert.ok(c.convite, `convite: ${JSON.stringify(c)}`);
    assert.equal((await pedir('/api/convite', { token: c.convite, senha: SENHA })).status, 200);
    const e = await pedir('/api/entrar', { email, senha: SENHA });
    assert.equal(e.status, 200);
    cookie = e.cookie;
  };
  return { app, base, pedir, entrar, cookie: () => cookie };
}
const ok = (r, oque) => { assert.equal(r.status, 200, `${oque}: ${JSON.stringify(r.corpo)}`); return r.corpo; };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');
const cartoes = (painel) => painel.colunas.flatMap((c) => c.cartoes.map((k) => ({ ...k, coluna: c.etapa })));

test('ponta a ponta: o que a parceira faz no Portal aparece no Funil de indicações do CRM, na etapa certa', async (t) => {
  const crm = await montar({ modulos: ['indicacoes'] });
  t.after(() => crm.fechar());
  const revisa = crm.empresas['Revisa Mais Consultoria'], credito = crm.empresas['Crédito Justo Assessoria'];
  const portal = await subirPortal(t, crm.f);
  await portal.entrar(revisa, 'Camila Duarte', 'camila@revisa.test');

  // 1) rascunho: a parceira começa a indicação e não envia
  const rascunho = ok(await portal.pedir('/api/indicacoes', { nome: 'Ana Rascunho Lima', cpf: '529.982.247-25', telefone: '51999990000', tese: 'Revisão de veículos', procedimento: 'Financiamento veicular', resumo: 'Veículo com juros acima da média.', urgente: true, chave: 'ponta-rascunho-01' }), 'rascunho');
  assert.match(rascunho.numero, /^SOL-\d{4}-\d{4}$/);
  // 2) indicação enviada: checklist resolvido (um PDF e o resto "não se aplica") e os quatro aceites
  const enviada = ok(await portal.pedir('/api/indicacoes', { nome: 'Bruno Enviado Souza', cpf: '111.444.777-35', telefone: '51988887777', tese: 'Revisão de empréstimos', procedimento: 'Empréstimo', resumo: 'Empréstimo consignado com juros abusivos.', chave: 'ponta-enviada-001' }), 'indicação');
  const itens = R.checklist('revisional');
  ok(await portal.pedir('/api/caso/anexar', { id: enviada.id, item: itens[0].item, nome: 'procuracao.pdf', conteudo: PDF }), 'anexo');
  for (const i of itens.slice(1)) ok(await portal.pedir('/api/caso/nao-se-aplica', { id: enviada.id, item: i.item, justificativa: 'Não se aplica a este cliente, conferido.' }), `não se aplica ${i.item}`);
  ok(await portal.pedir('/api/indicacao/enviar', { id: enviada.id, aceites: ['cliente_ciente', 'sem_promessa', 'sem_vantagem', 'sem_valores'] }), 'enviar');
  ok(await portal.pedir('/api/caso/observacao', { id: enviada.id, texto: 'Cliente prefere contato à tarde.' }), 'observação');
  // 3) defesa da própria empresa (fica em rascunho até ela enviar)
  const defesa = ok(await portal.pedir('/api/defesas', { processo: '5001234-56.2026.8.21.0001', tribunal: 'TJRS · 1ª Vara Cível de Porto Alegre', autor: 'Carlos Autor Ramos', tipoAcao: 'Indenização por danos morais', resumo: 'Cliente da parceira processou a empresa.', contra: 'CNPJ da empresa', chave: 'ponta-defesa-0001' }), 'defesa');
  // 4) chamado ligado ao caso enviado
  const chamado = ok(await portal.pedir('/api/chamados', { destino: 'Dúvida técnica', casoId: enviada.id, assunto: 'Dúvida sobre a anuência', mensagem: 'O cliente pode responder por e-mail em vez do WhatsApp?', chave: 'ponta-chamado-01' }), 'chamado');
  assert.match(chamado.numero, /^CH-\d{4}$/);
  // 5) diligência: a DEXSATA pede (no CRM ela nasce em "Novo · dar ciência"); a parceira dá ciência e pede mais prazo no Portal
  const vence = R.hojeBR(new Date(Date.now() + 5 * 86400000));
  const diligencia = crm.f.novo('Diligências da parceira', 'Novo · dar ciência', { TITLE: 'Comprovante de renda atualizado', COMPANY_ID: revisa, CASO: enviada.id, PEDIDO: 'Envie o comprovante de renda dos últimos 3 meses.', ITENS: ['Comprovante de renda'], VENCE: vence });
  const prazos = ok(await portal.pedir('/api/prazos'), 'prazos do Portal');
  assert.ok(prazos.some((p) => p.id === diligencia && p.etapa === 'Novo · dar ciência'), 'o Portal vê a diligência pedida pelo CRM');
  ok(await portal.pedir('/api/prazo/ciencia', { id: diligencia }), 'ciência');
  ok(await portal.pedir('/api/prazo/mais-prazo', { id: diligencia, texto: 'O cliente está viajando até sexta-feira.' }), 'mais prazo');
  // uma indicação de outra parceira, feita direto no Bitrix24 (cadastro manual): não pode aparecer com o filtro da Revisa Mais
  const outra = crm.f.novo('Indicações', 'Aguardando distribuição', { TITLE: 'Outra', COMPANY_ID: credito, TESE: 'Agronegócio', ORIGEM: 'Cadastro manual', NUMERO: 'SOL-2026-9999' });

  // ---------- o CRM, lendo o mesmo Bitrix24 ----------
  const p = ok(await crm.get('/api/indicacoes/painel', { usuario: 902 }), 'painel do CRM');
  const ks = cartoes(p), achar = (id) => ks.find((k) => k.id === id);
  const kr = achar(rascunho.id), ke = achar(enviada.id), kd = achar(defesa.id);
  assert.ok(kr && ke && kd && achar(outra), 'os três casos do Portal e o do cadastro manual aparecem no quadro');
  assert.equal(kr.coluna, 'Rascunho'); assert.equal(kr.etapa, 'Rascunho');
  assert.equal(kr.numero, rascunho.numero); assert.equal(kr.empresa, 'Revisa Mais Consultoria'); assert.equal(kr.cliente, 'Ana Rascunho Lima');
  assert.equal(kr.cpfMascarado, R.mascara('52998224725')); assert.equal(kr.tipo, 'Revisão de veículos');
  assert.equal(kr.origem, 'portal'); assert.equal(kr.origemNome, 'Indicação'); assert.equal(kr.urgente, true); assert.equal(kr.enviadoPor, 'Camila Duarte');
  assert.equal(ke.coluna, 'Aguardando anuência do cliente'); assert.equal(ke.cliente, 'Bruno Enviado Souza'); assert.equal(ke.cpfMascarado, R.mascara('11144477735'));
  assert.deepEqual(ke.docs, { total: itens.length, resolvidos: itens.length });
  assert.equal(kd.coluna, 'Rascunho'); assert.equal(kd.defesa, true); assert.equal(kd.tipo, 'Defesa · Indenização por danos morais'); assert.equal(kd.cliente, 'Carlos Autor Ramos');
  assert.equal(kd.origemNome, 'Defesa manual'); assert.equal(kd.origem, 'portal'); assert.equal(kd.urgente, true);
  assert.equal(achar(outra).origem, 'manual');
  const ind = Object.fromEntries(p.indicadores.map((i) => [i.id, i.valor]));
  assert.equal(ind.anuencia, 1); assert.equal(ind.total, 4); assert.equal(ind.parados, 0, 'rascunho recém-criado não está parado');
  assert.deepEqual(p.abas.map((a) => [a.id, a.selo]), [['casos', 4], ['chamados', 1], ['diligencias', 1], ['monitorados', 0], ['atividade', undefined]]);
  // o Portal diz a mesma etapa e o mesmo número
  const doPortal = ok(await portal.pedir('/api/casos'), 'casos no Portal');
  for (const k of [kr, ke, kd]) {
    const x = doPortal.find((c) => c.id === k.id);
    assert.equal(x.etapa, k.etapa, `etapa do ${k.numero} igual nos dois apps`); assert.equal(x.numero, k.numero); assert.equal(x.cliente, k.cliente === 'Carlos Autor Ramos' ? '' : k.cliente);
  }
  // filtro da parceira: só a Revisa Mais
  const soRevisa = cartoes(ok(await crm.get(`/api/indicacoes/painel?parceira=${revisa}`, { usuario: 902 }), 'filtro'));
  assert.deepEqual(soRevisa.map((k) => k.id).sort((a, b) => a - b), [rascunho.id, enviada.id, defesa.id].sort((a, b) => a - b));
  // busca por CPF (só os dígitos do meio, nunca o CPF inteiro na resposta)
  const porCpf = ok(await crm.get('/api/indicacoes/painel?busca=982247', { usuario: 902 }), 'busca');
  assert.deepEqual(cartoes(porCpf).map((k) => k.id), [rascunho.id]);
  assert.ok(!JSON.stringify(porCpf).includes('52998224725'), 'o CPF inteiro não sai do servidor');

  // o painel do caso enviado: procedimento, aceites, documentos e a conversa que veio do Portal
  const det = ok(await crm.get(`/api/indicacoes/caso?id=${enviada.id}`, { usuario: 903 }), 'caso');
  assert.equal(det.procedimento, 'Empréstimo'); assert.ok(det.aceitesEm, 'os aceites do Portal aparecem');
  assert.equal(det.checklist[0].situacao, 'enviado'); assert.equal(det.checklist[0].arquivos.length, 1);
  assert.ok(det.historico.some((h) => h.origem === 'parceira' && h.texto.includes('contato à tarde')), 'a observação da parceira está no histórico');
  assert.deepEqual(det.chamados.map((c) => c.numero), [chamado.numero]);
  assert.deepEqual(det.diligencias.map((d) => [d.id, d.etapa]), [[diligencia, 'Em andamento']]);
  assert.ok(det.atalhos.some((a) => a.rota === 'anuencias'), 'coord_adm: atalho para Anuências');
  assert.equal(det.bitrix, `https://dexsata.bitrix24.com.br/crm/deal/details/${enviada.id}/`);
  const arq = await crm.get(`/api/indicacoes/arquivo?id=${enviada.id}&arquivo=${det.checklist[0].arquivos[0].id}`, { usuario: 903 });
  assert.equal(arq.status, 200); assert.ok(arq.bytes.toString('latin1').startsWith('%PDF'), 'o PDF que a parceira mandou baixa pelo CRM');
  const rasc = ok(await crm.get(`/api/indicacoes/caso?id=${rascunho.id}`, { usuario: 901 }), 'rascunho');
  assert.equal(rasc.procedimento, 'Financiamento veicular'); assert.match(rasc.proximo, /parceira/);

  // chamados e diligências
  const ch = cartoes(ok(await crm.get('/api/indicacoes/painel?aba=chamados', { usuario: 901 }), 'chamados'));
  const kc = ch.find((k) => k.id === chamado.id);
  assert.equal(kc.coluna, 'Aberto'); assert.equal(kc.numero, chamado.numero); assert.equal(kc.empresa, 'Revisa Mais Consultoria');
  assert.equal(kc.numeroCaso, enviada.numero); assert.equal(kc.cliente, 'Bruno Enviado Souza'); assert.equal(kc.tipo, 'Dúvida técnica'); assert.equal(kc.abertoPor, 'Camila Duarte');
  const dc = ok(await crm.get(`/api/indicacoes/chamado?id=${chamado.id}`, { usuario: 901 }), 'chamado');
  assert.equal(dc.conversa[0].de, 'parceira'); assert.match(dc.conversa[0].texto, /e-mail em vez do WhatsApp/);
  const dl = cartoes(ok(await crm.get('/api/indicacoes/painel?aba=diligencias', { usuario: 901 }), 'diligências'));
  const kg = dl.find((k) => k.id === diligencia);
  assert.equal(kg.coluna, 'Em andamento'); assert.equal(kg.empresa, 'Revisa Mais Consultoria'); assert.equal(kg.numeroCaso, enviada.numero);
  assert.equal(kg.cliente, 'Bruno Enviado Souza'); assert.equal(kg.maisPrazo, true); assert.equal(kg.alerta, 'laranja');
  const dd = ok(await crm.get(`/api/indicacoes/diligencia?id=${diligencia}`, { usuario: 901 }), 'diligência');
  assert.equal(dd.diligencia.cienciaPor, 'Camila Duarte'); assert.match(dd.diligencia.maisPrazo, /viajando/);

  // a parceira envia a defesa e cancela o rascunho no Portal: o CRM acompanha
  ok(await portal.pedir('/api/caso/acao', { id: rascunho.id, acao: 'cancelar' }), 'cancelar rascunho');
  const depois = cartoes(ok(await crm.get('/api/indicacoes/painel', { usuario: 901 }), 'depois'));
  assert.equal(depois.find((k) => k.id === rascunho.id).coluna, 'Cancelada');
  const p2 = ok(await crm.get('/api/indicacoes/painel', { usuario: 901 }), 'depois');
  const cancelada = p2.colunas.find((c) => c.etapa === 'Cancelada');
  assert.equal(cancelada.recolhida, true); assert.equal(cancelada.total, 1);

  // documentos monitorados: antes de a parceira incluir, ela aparece "sem monitoramento" no CRM
  const semMonit = ok(await crm.get(`/api/indicacoes/painel?aba=monitorados&parceira=${revisa}`, { usuario: 903 }), 'monitorados antes');
  assert.deepEqual(semMonit.monitorados.parceiras.map((x) => [x.id, x.total]), [[revisa, 0]]);
  // a parceira inclui o CNPJ da empresa e o CPF do sócio no Portal
  ok(await portal.pedir('/api/monitorados', { documento: '11.222.333/0001-81', nome: 'Revisa Mais Consultoria', papel: 'Empresa' }), 'monitorar CNPJ');
  ok(await portal.pedir('/api/monitorados', { documento: '390.533.447-05', nome: 'Marcelo Sócio Ritter', papel: 'Sócio administrador' }), 'monitorar CPF');
  const noPortal = ok(await portal.pedir('/api/monitorados'), 'monitorados no Portal');
  // a captação acha um processo contra o sócio (gravado direto no Bitrix24, como a captação faz)
  const captada = crm.f.novo('Indicações', 'Captado · novo', { TITLE: 'Defesa captada', COMPANY_ID: revisa, TESE: 'Defesa da empresa', ORIGEM: 'Defesa captada', CAPTFORMA: 'IA', AUTOR: 'Banco Gama S.A.', NUMERO: 'SOL-2026-7777', DOCMONIT: '390.533.447-05' });
  const pm = ok(await crm.get('/api/indicacoes/painel?aba=monitorados', { usuario: 903 }), 'monitorados no CRM');
  const rm = pm.monitorados.parceiras.find((x) => x.id === revisa), cj = pm.monitorados.parceiras.find((x) => x.id === credito);
  assert.deepEqual(rm.itens.map((i) => [i.tipo, i.documento, i.nome, i.papel]), [['CNPJ', '11.222.333/0001-81', 'Revisa Mais Consultoria', 'Empresa'], ['CPF', '***.533.447-**', 'Marcelo Sócio Ritter', 'Sócio administrador']]);
  assert.deepEqual(rm.itens.map((i) => i.documento), noPortal.itens.map((i) => i.documento), 'a mesma máscara do Portal');
  assert.equal(rm.total, 2); assert.equal(rm.invalidos, 0);
  assert.deepEqual(rm.itens[1].captadas, { total: 1, casos: [{ id: captada, numero: 'SOL-2026-7777', autor: 'Banco Gama S.A.', etapa: 'Captado · novo', criadoEm: rm.itens[1].captadas.casos[0].criadoEm }] });
  assert.equal(rm.itens[0].captadas.total, 0);
  assert.deepEqual([cj.total, cj.itens], [0, []], 'a outra parceira segue sem monitoramento');
  assert.ok(!JSON.stringify(pm).includes('39053344705'), 'o CPF inteiro do sócio não sai do servidor do CRM');
  assert.equal(pm.abas.find((x) => x.id === 'monitorados').selo, 2);
  assert.equal(ok(await crm.get(`/api/indicacoes/caso?id=${captada}`, { usuario: 903 }), 'caso captado').caso.origem, 'captada');
});

// ---------- ida e volta: o que a parceira faz no Portal chega a quem age no CRM, e a resposta do CRM volta ao Portal ----------
// O CRM aqui tem a ligação com o Portal configurada (DX_PORTAL_URL e DX_INTERNO_TOKEN apontando para o Portal de verdade, que
// lê o mesmo Bitrix24 de mentira): a aba "Atividade no Portal" lê a auditoria do Portal por /interno/auditoria.
function ligar(t, base) {
  const env = { url: process.env.DX_PORTAL_URL, token: process.env.DX_INTERNO_TOKEN }, rede = { ...D.portal.rede };
  process.env.DX_PORTAL_URL = base; process.env.DX_INTERNO_TOKEN = SEGREDO;
  Object.assign(D.portal.rede, { esperas: [20, 20, 20], totalMs: 3000, tempoMs: 2000 });
  t.after(() => {
    Object.assign(D.portal.rede, rede);
    for (const [k, v] of [['DX_PORTAL_URL', env.url], ['DX_INTERNO_TOKEN', env.token]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  });
}
const selo = async (crm, usuario = 901) => ok(await crm.get('/api/selos', { usuario }), 'selos').indicacoes;
const atividade = async (crm, usuario = 903) => ok(await crm.get('/api/indicacoes/painel?aba=atividade&periodo=30', { usuario }), 'atividade').atividade;

test('ida e volta: mensagem no caso, chamado, diligência entregue e defesa — o CRM avisa quem age e a resposta aparece no Portal', async (t) => {
  const crm = await montar({ modulos: ['indicacoes', 'pastas', 'anuencias', 'publicacoes', 'prazos'] });
  t.after(() => crm.fechar());
  const revisa = crm.empresas['Revisa Mais Consultoria'];
  const portal = await subirPortal(t, crm.f);
  ligar(t, portal.base);
  await portal.entrar(revisa, 'Camila Duarte', 'camila@revisa.test');
  assert.equal(await selo(crm), 0, 'nada esperando a DEXSATA ainda');
  const BEATRIZ = 905, DIRETOR = 901;

  // um caso dela já com a advogada (feito pela DEXSATA no Bitrix24)
  const caso = crm.f.novo('Indicações', 'Protocolada · processo ativo', { TITLE: 'Bruno Souza — Revisão de veículos', COMPANY_ID: revisa, TESE: 'Revisão de veículos', ORIGEM: 'Indicação', NUMERO: 'SOL-2026-0801', ADVOGADO: String(BEATRIZ), ASSIGNED_BY_ID: BEATRIZ, CONTACT_ID: crm.f.contato({ nome: 'Bruno Souza', cpf: '11144477735' }) });

  // 1) mensagem no caso: aparece na atividade (esperando a DEXSATA) e na pasta da advogada; ela responde pela pasta; o Portal mostra
  ok(await portal.pedir('/api/caso/observacao', { id: caso, texto: 'O cliente recebeu uma intimação nova, devo mandar?' }), 'observação');
  let at = await atividade(crm);
  assert.equal(at.conectado, true, JSON.stringify(at));
  const msg = at.itens.find((x) => x.acao === 'caso.observacao');
  assert.deepEqual([msg.negocio, msg.espera, msg.empresa, msg.quem, msg.tipo], [caso, true, 'Revisa Mais Consultoria', 'Camila Duarte', 'caso']);
  assert.ok(at.itens.some((x) => x.acao === 'login.ok') === false, 'entrar no Portal não é atividade de trabalho');
  let pasta = ok(await crm.get(`/api/pastas/abrir?id=${caso}&secao=historico`, { usuario: BEATRIZ }), 'pasta');
  assert.deepEqual([pasta.conversaParceira.aguarda, pasta.conversaParceira.ultima.quem, pasta.pode.mensagem], [true, 'Camila Duarte', true]);
  ok(await crm.post('/api/pastas/mensagem-parceira', { id: caso, texto: 'Mande sim, pelo Portal, na seção de documentos do caso.' }, { usuario: BEATRIZ }), 'resposta pela pasta');
  const noPortal = ok(await portal.pedir(`/api/caso?id=${caso}`), 'caso no Portal');
  const ultima = noPortal.observacoes.at(-1);
  assert.deepEqual([ultima.de, ultima.texto], ['dexsata', 'Mande sim, pelo Portal, na seção de documentos do caso.']);
  pasta = ok(await crm.get(`/api/pastas/abrir?id=${caso}&secao=historico`, { usuario: BEATRIZ }), 'pasta depois');
  assert.equal(pasta.conversaParceira.aguarda, false);

  // 2) chamado: o selo do menu sobe; a coordenação responde em Anuências; a parceira vê a resposta e responde de novo
  const ch = ok(await portal.pedir('/api/chamados', { destino: 'Dúvida técnica', casoId: caso, assunto: 'Audiência', mensagem: 'Quando é a audiência do Bruno?', chave: 'ida-volta-chamado1' }), 'chamado');
  assert.equal(await selo(crm), 1, 'chamado aberto no selo');
  assert.equal(await selo(crm, 903), 1, 'a coordenação administrativa vê o mesmo selo');
  assert.ok((await atividade(crm)).itens.some((x) => x.acao === 'chamado.aberto' && x.negocio === ch.id && x.numero === ch.numero && x.espera));
  ok(await crm.post('/api/anuencias/responder-chamado', { id: ch.id, texto: 'A audiência é dia 20, às 14h.' }, { usuario: 903 }), 'resposta ao chamado');
  assert.equal(await selo(crm), 0, 'respondido: sai do selo');
  let conversa = ok(await portal.pedir(`/api/chamado?id=${ch.id}`), 'chamado no Portal').mensagens;
  assert.deepEqual(conversa.map((m) => m.de), ['parceira', 'dexsata']);
  assert.equal(conversa[1].texto, 'A audiência é dia 20, às 14h.');
  ok(await portal.pedir('/api/chamado/responder', { id: ch.id, texto: 'Obrigada! E precisa levar o cliente?' }), 'réplica');
  assert.equal(await selo(crm), 1, 'a réplica dela volta o chamado para "Aberto"');
  assert.ok((await atividade(crm)).itens.some((x) => x.acao === 'chamado.mensagem' && x.negocio === ch.id));

  // 3) diligência pedida pela advogada na pasta: a parceira vê, dá ciência, anexa e entrega; o selo sobe; a advogada recusa
  //    com orientação em Prazos; a parceira vê a orientação no Portal
  const vence = R.hojeBR(new Date(Date.now() + 5 * 86400000));
  const nova = ok(await crm.post('/api/pastas/diligencia-nova', { id: caso, titulo: 'Intimação nova', pedido: 'Envie a intimação que o cliente recebeu.', itens: ['Intimação'], vence }, { usuario: BEATRIZ }), 'diligência nova');
  const dil = nova.diligencia;
  assert.ok(ok(await portal.pedir('/api/prazos'), 'prazos').some((x) => x.id === dil && x.etapa === 'Novo · dar ciência'), 'o Portal vê a diligência');
  ok(await portal.pedir('/api/prazo/ciencia', { id: dil }), 'ciência');
  ok(await portal.pedir('/api/prazo/anexar', { id: dil, n: 1, nome: 'intimacao.pdf', conteudo: PDF }), 'anexo');
  ok(await portal.pedir('/api/prazo/entregar', { id: dil }), 'entregar');
  assert.equal(await selo(crm), 2, 'chamado aberto + diligência para validar');
  const ents = (await atividade(crm)).itens.filter((x) => x.negocio === dil).map((x) => x.acao);
  assert.deepEqual(ents.slice(0, 3), ['prazo.entregue', 'prazo.anexo', 'prazo.ciencia']);
  ok(await crm.post('/api/prazos/diligencia-decidir', { id: dil, decisao: 'recusar', orientacao: 'A intimação veio cortada: envie todas as páginas.' }, { usuario: BEATRIZ }), 'recusar');
  assert.equal(await selo(crm), 1, 'decidida: sai do selo');
  const p = ok(await portal.pedir('/api/prazos'), 'prazos depois').find((x) => x.id === dil);
  assert.deepEqual([p.etapa, p.orientacao, p.recusas], ['Em andamento', 'A intimação veio cortada: envie todas as páginas.', 1]);

  // 4) defesa captada: a parceira envia para precificar; o selo sobe; a diretoria precifica em Publicações; o Portal mostra o
  //    orçamento; ela aprova; o caso segue para ela mandar os documentos
  const defesa = crm.f.novo('Indicações', 'Captado · novo', { TITLE: 'Defesa captada', COMPANY_ID: revisa, TESE: 'Defesa da empresa', ORIGEM: 'Defesa captada', CAPTFORMA: 'IA', AUTOR: 'Banco Gama S.A.', NUMERO: 'SOL-2026-0802' });
  ok(await portal.pedir('/api/caso/acao', { id: defesa, acao: 'enviar-defesa' }), 'enviar a defesa');
  assert.equal(await selo(crm), 2, 'chamado aberto + defesa aguardando precificação');
  assert.ok((await atividade(crm)).itens.some((x) => x.acao === 'caso.enviar-defesa' && x.negocio === defesa && x.numero === 'SOL-2026-0802' && x.espera));
  ok(await crm.post('/api/publicacoes/precificar', { id: defesa, valor: '1500,00' }, { usuario: DIRETOR }), 'precificar');
  assert.equal(await selo(crm), 1);
  let d = ok(await portal.pedir(`/api/caso?id=${defesa}`), 'defesa no Portal');
  assert.deepEqual([d.etapa, d.orcamentoValor, d.orcamentoSituacao], ['Orçamento para aprovar', 1500, 'Enviado']);
  ok(await portal.pedir('/api/caso/acao', { id: defesa, acao: 'aprovar-orcamento' }), 'aprovar');
  d = ok(await portal.pedir(`/api/caso?id=${defesa}`), 'defesa aprovada');
  assert.deepEqual([d.etapa, d.orcamentoSituacao], ['Aprovado · enviar documentos', 'Aprovado']);
  assert.ok((await atividade(crm)).itens.some((x) => x.acao === 'caso.aprovar-orcamento' && x.negocio === defesa));

  // filtro por parceira: vai ao Portal com o id da empresa, e nada de IP nem e-mail sai para a tela
  const so = ok(await crm.get(`/api/indicacoes/painel?aba=atividade&parceira=${revisa}`, { usuario: 901 }), 'filtro');
  assert.deepEqual(so.atividade.itens.map((x) => x.acao), ['caso.aprovar-orcamento', 'caso.enviar-defesa', 'prazo.entregue', 'prazo.anexo', 'prazo.ciencia',
    'chamado.mensagem', 'chamado.aberto', 'caso.observacao'], 'tudo o que ela fez, do mais novo ao mais antigo');
  assert.equal(so.indicadores.find((i) => i.id === 'mensagens').valor, 2, 'a mensagem no caso e a réplica no chamado');
  assert.ok(so.atividade.itens.every((x) => x.empresaId === revisa));
  assert.ok(!/camila@revisa\.test|127\.0\.0\.1/.test(JSON.stringify(so)), 'sem e-mail nem IP');
});

test('materiais do Portal: o que a diretoria envia pelo CRM a parceira baixa no Portal; o que apaga some de lá', async (t) => {
  const crm = await montar({ modulos: ['perfis'] });
  t.after(() => crm.fechar());
  const portal = await subirPortal(t, crm.f);
  await portal.entrar(crm.empresas['Revisa Mais Consultoria'], 'Camila Duarte', 'camila@revisa.test');
  assert.deepEqual(ok(await portal.pedir('/api/materiais'), 'materiais antes'), []);
  const env = ok(await crm.post('/api/perfis/portal/material-enviar', { arquivo: { nome: 'Modelo de procuração.pdf', base64: PDF } }), 'enviar');
  const lista = ok(await portal.pedir('/api/materiais'), 'materiais no Portal');
  assert.deepEqual(lista.map((m) => [m.id, m.nome]), [[env.arquivo.id, 'Modelo de procuração.pdf']]);
  const baixado = await fetch(`${portal.base}/api/material?id=${env.arquivo.id}`, { headers: { Cookie: portal.cookie() } });
  assert.equal(baixado.status, 200);
  assert.equal(Buffer.from(await baixado.arrayBuffer()).toString('base64'), PDF, 'o mesmo arquivo, byte a byte');
  ok(await crm.post('/api/perfis/portal/material-apagar', { id: env.arquivo.id }), 'apagar');
  assert.deepEqual(ok(await portal.pedir('/api/materiais'), 'materiais depois'), []);
  assert.equal((await portal.pedir(`/api/material?id=${env.arquivo.id}`)).status, 404);
});

// ---------- as quatro decisões de integração (Portal 0.3.4): recusa com motivo, remoção de monitorado, diligência no selo do
// advogado e o mural de comunicados — cada uma feita de um lado e conferida do outro ----------
test('ida e volta: a parceira recusa com motivo → o comercial ganha o follow-up de recuperação e recupera; o Portal vê de novo', async (t) => {
  const crm = await montar({ modulos: ['indicacoes', 'funil'] });
  t.after(() => crm.fechar());
  const revisa = crm.empresas['Revisa Mais Consultoria'];
  const portal = await subirPortal(t, crm.f);
  ligar(t, portal.base);
  await portal.entrar(revisa, 'Camila Duarte', 'camila@revisa.test');
  const COMERCIAL = 906;
  const caso = crm.f.novo('Indicações', 'Orçamento para aprovar', { TITLE: 'Defesa — Banco Gama', COMPANY_ID: revisa, TESE: 'Defesa da empresa', ORIGEM: 'Defesa captada', NUMERO: 'SOL-2026-0901', AUTOR: 'Banco Gama S.A.', ORCVALOR: 2400, ORCSIT: 'Enviado', COMERCIAL: String(COMERCIAL) });

  // sem motivo o Portal recusa; com "Outro" exige o texto
  assert.equal((await portal.pedir('/api/caso/acao', { id: caso, acao: 'recusar-orcamento' })).status, 400);
  assert.equal((await portal.pedir('/api/caso/acao', { id: caso, acao: 'recusar-orcamento', motivo: 'Outro' })).status, 400);
  ok(await portal.pedir('/api/caso/acao', { id: caso, acao: 'recusar-orcamento', motivo: 'Outro', detalhe: 'O cliente quer parcelar em 6 vezes.' }), 'recusar');
  const d = crm.f.negocios.get(caso);
  assert.equal(d.STAGE_ID, crm.f.etapa('Indicações', 'Orçamento recusado'));
  assert.equal(d.UF_CRM_DX_MOTENC, 'Recusa do orçamento: Outro — O cliente quer parcelar em 6 vezes.');
  assert.ok([...crm.f.comentarios.values()].some((c) => Number(c.ENTITY_ID) === caso && /Recusou o orçamento\. Motivo: Outro/.test(c.COMMENT)), 'na linha do tempo do Bitrix24');
  // a atividade do CRM já diz o motivo
  const at = await atividade(crm);
  assert.ok(at.itens.some((x) => x.acao === 'caso.recusar-orcamento' && x.negocio === caso && /· Outro$/.test(x.rotulo)), JSON.stringify(at.itens.map((x) => x.rotulo)));

  // a rotina (com os follow-ups automáticos ligados) agenda UM follow-up para o comercial do caso
  crm.db.run("INSERT OR REPLACE INTO config (k, v) VALUES ('auto_followups', 'true')");
  await crm.rotina('indicacoes.recusas');
  await crm.rotina('indicacoes.recusas');
  const fs = crm.db.all('SELECT * FROM followups WHERE caso_id = ?', caso);
  assert.equal(fs.length, 1);
  assert.deepEqual([fs[0].oque, fs[0].responsavel_id, fs[0].status], ['Recuperar orçamento recusado', String(COMERCIAL), 'aberto']);
  const ag = ok(await crm.get('/api/funil/followups?periodo=semana', { usuario: COMERCIAL }), 'agenda');
  const item = ag.itens.find((x) => x.casoId === caso);
  assert.deepEqual([item.tipo, item.recusa.motivo, item.recusa.detalhe, item.recusa.valor], ['recusa', 'Outro', 'O cliente quer parcelar em 6 vezes.', 2400]);
  const k = cartoes(ok(await crm.get('/api/indicacoes/painel', { usuario: 901 }), 'funil')).find((x) => x.id === caso);
  assert.deepEqual([k.coluna, k.recusa.motivo, k.recusa.situacao], ['Orçamento recusado', 'Outro', 'aberta']);

  // o comercial recupera: o caso volta para a parceira aprovar, e ela vê no Portal
  ok(await crm.post('/api/funil/recusa', { id: item.recusa.id, decisao: 'recuperado', nota: 'Combinamos o parcelamento em 6 vezes.' }, { usuario: COMERCIAL }), 'recuperado');
  const noPortal = ok(await portal.pedir(`/api/caso?id=${caso}`), 'caso no Portal');
  assert.deepEqual([noPortal.etapa, noPortal.orcamentoValor, noPortal.orcamentoSituacao], ['Orçamento para aprovar', 2400, 'Enviado']);
  ok(await portal.pedir('/api/caso/acao', { id: caso, acao: 'aprovar-orcamento' }), 'agora ela aprova');
  assert.equal(crm.db.get('SELECT status FROM followups WHERE caso_id = ?', caso).status, 'feito');
});

test('ida e volta: a parceira remove um documento monitorado no Portal → aparece no histórico e na atividade do CRM; outra não remove', async (t) => {
  const crm = await montar({ modulos: ['indicacoes'] });
  t.after(() => crm.fechar());
  const revisa = crm.empresas['Revisa Mais Consultoria'];
  const portal = await subirPortal(t, crm.f);
  ligar(t, portal.base);
  await portal.entrar(revisa, 'Camila Duarte', 'camila@revisa.test');
  ok(await portal.pedir('/api/monitorados', { documento: '390.533.447-05', nome: 'Marcelo Sócio Ritter', papel: 'Sócio administrador' }), 'incluir CPF');
  ok(await portal.pedir('/api/monitorados', { documento: '11.222.333/0001-81', nome: 'Revisa Mais Consultoria', papel: 'Empresa' }), 'incluir CNPJ');
  const lista = ok(await portal.pedir('/api/monitorados'), 'lista').itens;
  const cpf = lista.find((i) => i.tipo === 'CPF');
  assert.match(cpf.ref, /^[0-9a-f]{16}$/, 'a tela remove pela referência, sem o CPF inteiro');
  ok(await portal.pedir('/api/monitorados/remover', { documento: cpf.ref }), 'remover');
  assert.equal((await portal.pedir('/api/monitorados/remover', { documento: cpf.ref })).status, 404, 'já removido');

  const pm = ok(await crm.get('/api/indicacoes/painel?aba=monitorados', { usuario: 903 }), 'monitorados no CRM');
  assert.deepEqual(pm.monitorados.parceiras.find((x) => x.id === revisa).itens.map((i) => i.tipo), ['CNPJ'], 'só o que ficou');
  assert.equal(pm.monitorados.removidos.conectado, true);
  assert.deepEqual(pm.monitorados.removidos.itens.map((x) => [x.empresaId, x.empresa, x.tipo, x.documento, x.nome, x.quem]),
    [[revisa, 'Revisa Mais Consultoria', 'CPF', '***.533.447-**', 'Marcelo Sócio Ritter', 'Camila Duarte']]);
  assert.ok(!JSON.stringify(pm).includes('39053344705'), 'o CPF inteiro não sai do servidor');
  const at = await atividade(crm);
  assert.ok(at.itens.some((x) => x.acao === 'monitorado.removido' && x.empresaId === revisa), JSON.stringify(at.itens.map((x) => x.acao)));
  // o filtro de outra parceira não traz a remoção da Revisa
  const cj = ok(await crm.get(`/api/indicacoes/painel?aba=monitorados&parceira=${crm.empresas['Crédito Justo Assessoria']}`, { usuario: 903 }), 'filtro');
  assert.deepEqual(cj.monitorados.removidos.itens, []);
});

test('ida e volta: a parceira entrega a diligência no Portal → o selo "Meus prazos" da advogada do caso sobe; decidida, desce', async (t) => {
  const crm = await montar({ modulos: ['indicacoes', 'pastas', 'prazos'] });
  t.after(() => crm.fechar());
  const revisa = crm.empresas['Revisa Mais Consultoria'];
  const portal = await subirPortal(t, crm.f);
  await portal.entrar(revisa, 'Camila Duarte', 'camila@revisa.test');
  const BEATRIZ = 905, RENATA = 907;
  const caso = crm.f.novo('Indicações', 'Protocolada · processo ativo', { TITLE: 'Bruno Souza — Revisão', COMPANY_ID: revisa, TESE: 'Revisão de veículos', ORIGEM: 'Indicação', NUMERO: 'SOL-2026-0902', ADVOGADO: String(BEATRIZ), ASSIGNED_BY_ID: BEATRIZ, CONTACT_ID: crm.f.contato({ nome: 'Bruno Souza', cpf: '11144477735' }) });
  const seloDe = async (u) => ok(await crm.get('/api/selos', { usuario: u }), 'selos').prazos;
  const [b0, r0] = [await seloDe(BEATRIZ), await seloDe(RENATA)];
  const vence = R.hojeBR(new Date(Date.now() + 5 * 86400000));
  const dil = ok(await crm.post('/api/pastas/diligencia-nova', { id: caso, titulo: 'Intimação', pedido: 'Envie a intimação que o cliente recebeu.', itens: ['Intimação'], vence }, { usuario: BEATRIZ }), 'pedir').diligencia;
  ok(await portal.pedir('/api/prazo/ciencia', { id: dil }), 'ciência');
  ok(await portal.pedir('/api/prazo/anexar', { id: dil, n: 1, nome: 'intimacao.pdf', conteudo: PDF }), 'anexo');
  ok(await portal.pedir('/api/prazo/entregar', { id: dil }), 'entregar');
  assert.equal(await seloDe(BEATRIZ), b0 + 1, 'a advogada do caso vê a entrega no selo');
  assert.equal(await seloDe(RENATA), r0, 'a outra advogada não');
  ok(await crm.post('/api/prazos/diligencia-decidir', { id: dil, decisao: 'validar' }, { usuario: BEATRIZ }), 'aceitar');
  assert.equal(await seloDe(BEATRIZ), b0, 'decidida: sai do selo');
});

test('ida e volta: comunicado criado no CRM → a parceira vê, marca como lido → o CRM mostra quem leu; o encerrado sai do banner', async (t) => {
  const crm = await montar({ modulos: ['perfis'] });
  t.after(() => crm.fechar());
  const revisa = crm.empresas['Revisa Mais Consultoria'], credito = crm.empresas['Crédito Justo Assessoria'];
  const portal = await subirPortal(t, crm.f);
  ligar(t, portal.base);
  await portal.entrar(credito, 'Diego Justo', 'diego@credito.test');           // a outra parceira também tem acesso ao Portal
  await portal.entrar(revisa, 'Camila Duarte', 'camila@revisa.test');
  const chave = 'comunicado-ponta-000000001';
  const corpo = { chave, titulo: 'Recesso de fim de ano', texto: 'Entre 24/12 e 02/01 o atendimento será só por chamado. <script>x</script>', alvo: 'todas' };
  assert.equal((await crm.post('/api/perfis/portal/comunicado', corpo, { usuario: 902 })).status, 403, 'só a diretoria');
  const c = ok(await crm.post('/api/perfis/portal/comunicado', corpo), 'criar');
  assert.equal(c.jaExistia, false);
  assert.deepEqual(ok(await crm.post('/api/perfis/portal/comunicado', corpo), 'de novo'), { ok: true, id: c.id, jaExistia: true }, 'a mesma chave não duplica');
  // um só para a outra parceira: a Revisa não vê
  ok(await crm.post('/api/perfis/portal/comunicado', { chave: 'comunicado-ponta-000000002', titulo: 'Só para a Crédito Justo', texto: 'Mensagem só para a outra parceira.', alvo: credito }), 'para a outra');
  let mural = ok(await portal.pedir('/api/comunicados'), 'mural');
  assert.deepEqual(mural.naoLidos.map((x) => [x.id, x.titulo, x.texto]), [[c.id, 'Recesso de fim de ano', corpo.texto]], 'o texto vai cru; a tela do Portal escapa');
  ok(await portal.pedir('/api/comunicados/lido', { id: c.id }), 'lido');
  mural = ok(await portal.pedir('/api/comunicados'), 'mural depois');
  assert.deepEqual([mural.naoLidos, mural.anteriores.map((x) => x.id)], [[], [c.id]]);
  const l = ok(await crm.get('/api/perfis/portal/comunicados'), 'no CRM').comunicados.find((x) => x.id === c.id);
  assert.deepEqual(l.leitores.map((x) => [x.nome, x.empresaId, x.empresa]), [['Camila Duarte', revisa, 'Revisa Mais Consultoria']]);
  assert.deepEqual(l.porParceira.map((x) => [x.empresaId, x.pessoas, x.lidos]).sort((a, b) => a[0] - b[0]), [[revisa, 1, 1], [credito, 1, 0]].sort((a, b) => a[0] - b[0]));
  assert.ok(!JSON.stringify(l).includes('camila@revisa.test'), 'sem e-mail');
  assert.deepEqual(ok(await crm.post('/api/perfis/portal/comunicado-encerrar', { id: c.id }), 'encerrar'), { ok: true, mudou: true });
  const outro = ok(await crm.post('/api/perfis/portal/comunicado', { chave: 'comunicado-ponta-000000003', titulo: 'Aviso a encerrar', texto: 'Este aviso vai ser encerrado antes da leitura.', alvo: 'todas' }), 'outro');
  assert.deepEqual(ok(await portal.pedir('/api/comunicados'), 'banner').naoLidos.map((x) => x.id), [outro.id]);
  ok(await crm.post('/api/perfis/portal/comunicado-encerrar', { id: outro.id }), 'encerrar o outro');
  mural = ok(await portal.pedir('/api/comunicados'), 'banner depois');
  assert.deepEqual(mural.naoLidos, [], 'encerrado: sai do banner sem ter sido lido');
  assert.equal(mural.anteriores.find((x) => x.id === outro.id).ativo, false);
  assert.equal(crm.db.all("SELECT * FROM auditoria WHERE acao IN ('portal.comunicado', 'portal.comunicado-encerrar')").length, 5, 'três criados e dois encerrados; a repetição não audita');
});
