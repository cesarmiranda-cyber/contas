'use strict';
// Módulo "indicacoes" (crm/modulos/indicacoes.js): #indicacoes (Funil de indicações).
// Quem entra, a validação da entrada, as colunas na ordem do Bitrix24 (as encerradas recolhidas com a contagem, "Cliente
// respondeu NÃO" aberta), os cartões (número, cliente com o CPF mascarado, parceira, origem, tempo na etapa), os filtros,
// os indicadores, os painéis de caso, chamado e diligência com os atalhos de cada perfil, o download conferido, e que nada
// é gravado (a tela só lê). O caminho Portal → Bitrix24 → CRM está em indicacoes-ponta.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const Demo = require('../demo');
const ETAPAS = require('../../bitrix/etapas.json');
const R = require('../../lib/regras');

const AGORA = '2026-12-14T15:00:00.000Z';        // segunda-feira, 12h em Brasília
const HORA = 3600000;
const DIRETOR = 901, COORD_TEC = 902, COORD_ADM = 903, FINANCEIRO = 904, BEATRIZ = 905, COMERCIAL = 906, SEM_PERFIL = 999;
const ha = (horas) => new Date(Date.parse(AGORA) - horas * HORA).toISOString();
const ROTAS = ['/api/indicacoes/painel', '/api/indicacoes/caso?id=1', '/api/indicacoes/chamado?id=1', '/api/indicacoes/diligencia?id=1', '/api/indicacoes/arquivo?id=1&arquivo=1'];

async function cena(t, opcoes = {}) {
  const a = await montar({ modulos: ['indicacoes'], relogio: () => new Date(AGORA), demo: { criar: (o) => Demo.criar({ ...o, extensoes: [] }) }, ...opcoes });
  t.after(() => a.fechar());
  return a;
}
const escritas = (f) => f.chamadas.filter((x) => !x.falha && /\.(add|update|delete|complete|uploadfile|addsubfolder|markdeleted)$/.test(x.metodo)).length;
const cartoes = (p) => p.colunas.flatMap((c) => c.cartoes.map((k) => ({ ...k, coluna: c.etapa })));
function ok(r, oque = '') { assert.equal(r.status, 200, `${oque} ${JSON.stringify(r.corpo)}`); return r.corpo; }

// Um caso no funil Indicações, de uma parceira, com cliente.
function caso(a, etapa, o = {}) {
  const { cliente = 'Ana P. Souza', cpf = '52998224725', empresa = 'Revisa Mais Consultoria', ...campos } = o;
  return a.f.novo('Indicações', etapa, {
    TITLE: `${cliente} — Revisão de veículos`, CONTACT_ID: a.f.contato({ nome: cliente, cpf }), COMPANY_ID: empresa ? a.empresas[empresa] : undefined,
    TESE: 'Revisão de veículos', ORIGEM: 'Indicação', ENVPOR: 'Camila Duarte <camila@revisa.test>', DATE_CREATE: ha(30), ...campos,
  });
}

test('acesso: só diretoria, coordenação técnica e coordenação administrativa; sem perfil, advogado, comercial e financeiro → 403', async (t) => {
  const a = await cena(t);
  for (const rota of ROTAS) {
    for (const u of [SEM_PERFIL, BEATRIZ, COMERCIAL, FINANCEIRO]) assert.equal((await a.get(rota, { usuario: u })).status, 403, `${rota} ${u}`);
    assert.equal((await a.get(rota, { usuario: null })).status, 401, `${rota} sem identidade`);
  }
  for (const u of [DIRETOR, COORD_TEC, COORD_ADM]) ok(await a.get('/api/indicacoes/painel', { usuario: u }), `painel ${u}`);
  // a diretoria "vendo como" advogado também não entra: quem decide é o perfil em uso
  assert.equal((await a.get('/api/indicacoes/painel', { usuario: DIRETOR, como: 'advogado' })).status, 403);
  assert.equal((await a.get('/api/indicacoes/painel', { usuario: DIRETOR, como: 'comercial' })).status, 403);
  // só GET: POST não existe neste módulo (e nada é gravado)
  const antes = escritas(a.f);
  assert.ok([404, 405].includes((await a.post('/api/indicacoes/painel', {}, { usuario: DIRETOR })).status));
  assert.equal(escritas(a.f), antes);
});

test('validação da entrada', async (t) => {
  const a = await cena(t);
  const e = async (q, msg) => { const r = await a.get(`/api/indicacoes/painel?${q}`); assert.equal(r.status, 400, q); assert.match(r.corpo.erro, msg); };
  await e('aba=leads', /Aba/);
  await e('periodo=7', /Período/);
  await e('parceira=abc', /Parceira/);
  await e('parceira=0', /Parceira/);
  await e('busca=a', /pelo menos 2/);
  await e(`busca=${'x'.repeat(81)}`, /no máximo 80/);
  for (const r of ['/api/indicacoes/caso?id=x', '/api/indicacoes/caso', '/api/indicacoes/chamado?id=-1', '/api/indicacoes/diligencia?id=1.5', '/api/indicacoes/arquivo?id=1&arquivo=x']) assert.equal((await a.get(r)).status, 400, r);
  // caso que não existe, ou de outro funil → 404
  const trab = a.f.novo('Trabalhista', 'Novo lead', { TITLE: 'Lead' });
  assert.equal((await a.get('/api/indicacoes/caso?id=99999')).status, 404);
  assert.equal((await a.get(`/api/indicacoes/caso?id=${trab}`)).status, 404);
  assert.equal((await a.get(`/api/indicacoes/chamado?id=${trab}`)).status, 404);
  assert.equal((await a.get(`/api/indicacoes/diligencia?id=${trab}`)).status, 404);
});

test('quadro de indicações: todas as etapas na ordem do Bitrix24, encerradas recolhidas, cartão completo, indicadores', async (t) => {
  const a = await cena(t);
  const vazio = ok(await a.get('/api/indicacoes/painel'));
  assert.deepEqual(vazio.colunas.map((c) => c.etapa), ETAPAS['Indicações'].map((e) => e.nome), 'as 20 etapas, na ordem do Bitrix24');
  const recolhidas = vazio.colunas.filter((c) => c.recolhida).map((c) => c.etapa);
  assert.deepEqual(recolhidas, ['Encerrada com êxito', 'Encerrada sem êxito', 'Orçamento recusado', 'Reprovada', 'Cancelada', 'Não reconheço', 'Arquivado']);
  assert.ok(!recolhidas.includes('Cliente respondeu NÃO'), 'o NÃO não encerra: a coluna fica aberta');
  assert.deepEqual(vazio.abas.map((x) => [x.id, x.selo]), [['casos', 0], ['chamados', 0], ['diligencias', 0], ['monitorados', 0]]);

  const parado = caso(a, 'Rascunho', { cliente: 'Rui Parado', URGENTE: true, MOVED_TIME: ha(30) });
  const novo = caso(a, 'Rascunho', { cliente: 'Rita Nova', cpf: '11144477735', DATE_CREATE: ha(2), MOVED_TIME: ha(2) });
  const anu = caso(a, 'Aguardando anuência do cliente', { cliente: 'Caio Anuência', cpf: '39053344705', NUMERO: 'SOL-2026-0321' });
  const nao = caso(a, 'Cliente respondeu NÃO', { cliente: 'Nina Não', cpf: '48632486095' });
  const preco = caso(a, 'Aguardando precificação', { cliente: 'Paulo Preço', cpf: '15350946056', TESE: 'Agronegócio' });
  caso(a, 'Orçamento para aprovar', { cliente: 'Olga Orçamento', cpf: '06213486069', TESE: 'Agronegócio' });
  const manual = caso(a, 'Aguardando distribuição', { cliente: 'Mário Manual', cpf: '24843803007', empresa: null, ORIGEM: 'Cadastro manual', ENVPOR: '' });
  const defesa = a.f.novo('Indicações', 'Em defesa · processo ativo', { TITLE: 'Defesa', COMPANY_ID: a.empresas['Crédito Justo Assessoria'], TESE: 'Defesa da empresa', ORIGEM: 'Defesa captada', AUTOR: 'Autor da Silva', TIPOACAO: 'Cobrança', ADVOGADO: String(BEATRIZ) });
  const encerrados = [];
  for (let i = 0; i < 15; i++) encerrados.push(caso(a, 'Encerrada com êxito', { cliente: `Êxito ${String(i).padStart(2, '0')}`, cpf: '' }));
  caso(a, 'Cancelada', { cliente: 'Cícero Cancelado', cpf: '' });

  const antes = escritas(a.f);
  const p = ok(await a.get('/api/indicacoes/painel', { usuario: COORD_TEC }));
  assert.equal(escritas(a.f), antes, 'a tela só lê');
  const col = (nome) => p.colunas.find((c) => c.etapa === nome), ks = cartoes(p), k = (id) => ks.find((x) => x.id === id);
  assert.equal(col('Rascunho').total, 2);
  assert.deepEqual(col('Rascunho').cartoes.map((x) => x.id), [parado, novo], 'quem está há mais tempo na etapa vem primeiro');
  const kp = k(parado);
  assert.equal(kp.cliente, 'Rui Parado'); assert.equal(kp.cpfMascarado, R.mascara('52998224725')); assert.equal(kp.empresa, 'Revisa Mais Consultoria');
  assert.equal(kp.tipo, 'Revisão de veículos'); assert.equal(kp.origem, 'portal'); assert.equal(kp.enviadoPor, 'Camila Duarte', 'o e-mail de quem enviou não vai à tela');
  assert.equal(kp.urgente, true); assert.equal(kp.parado, true); assert.equal(kp.desde, ha(30)); assert.equal(kp.bitrix, `https://dexsata.bitrix24.com.br/crm/deal/details/${parado}/`);
  assert.equal(k(novo).parado, false);
  assert.ok(!JSON.stringify(p).includes('52998224725'), 'nenhum CPF inteiro sai do servidor');
  assert.ok(!('_cpf' in kp) && !('_busca' in kp));
  assert.equal(k(nao).alerta, 'vermelho');
  assert.equal(k(manual).origem, 'manual'); assert.equal(k(manual).empresa, '');
  assert.equal(k(defesa).origem, 'captada'); assert.equal(k(defesa).tipo, 'Defesa · Cobrança'); assert.equal(k(defesa).cliente, 'Autor da Silva'); assert.equal(k(defesa).responsavel, 'Dra. Beatriz Lopes');
  // encerradas: contagem de todas, cartões só dos mais recentes
  assert.equal(col('Encerrada com êxito').total, 15); assert.equal(col('Encerrada com êxito').cartoes.length, 12); assert.equal(col('Encerrada com êxito').foraDaLista, 3);
  assert.equal(col('Encerrada com êxito').cartoes[0].id, encerrados[14], 'o mais recente primeiro');
  assert.equal(col('Cancelada').total, 1);
  const ind = Object.fromEntries(p.indicadores.map((i) => [i.id, i.valor]));
  assert.deepEqual(ind, { total: 8, anuencia: 1, nao: 1, preco: 2, parados: 1 });
  assert.equal(p.abas[0].selo, 8);
  assert.ok(k(anu) && k(preco));

  // filtros: parceira, busca (nome, CPF, número) e período
  const credito = a.empresas['Crédito Justo Assessoria'];
  assert.deepEqual(cartoes(ok(await a.get(`/api/indicacoes/painel?parceira=${credito}`))).map((x) => x.id), [defesa]);
  assert.deepEqual(cartoes(ok(await a.get('/api/indicacoes/painel?busca=nina'))).map((x) => x.id), [nao]);
  assert.deepEqual(cartoes(ok(await a.get('/api/indicacoes/painel?busca=444.777'))).map((x) => x.id), [novo]);
  assert.deepEqual(cartoes(ok(await a.get('/api/indicacoes/painel?busca=SOL-2026-0321'))).map((x) => x.id), [anu]);
  assert.equal(k(anu).numero, 'SOL-2026-0321');
  const busca = ok(await a.get('/api/indicacoes/painel?busca=%C3%AAxito%2001'));
  assert.deepEqual(cartoes(busca).map((x) => x.id), [encerrados[1]], 'a busca alcança os encerrados');
  assert.equal(busca.colunas.find((c) => c.etapa === 'Encerrada com êxito').total, 1);
  const ultimos = ok(await a.get('/api/indicacoes/painel?periodo=30'));
  assert.ok(cartoes(ultimos).some((x) => x.id === novo));
  const antigo = caso(a, 'Aguardando distribuição', { cliente: 'Velho Antigo', DATE_CREATE: '2025-01-10T12:00:00Z' });
  assert.ok(!cartoes(ok(await a.get('/api/indicacoes/painel?periodo=30'))).some((x) => x.id === antigo), 'fora do período');
  assert.ok(cartoes(ok(await a.get('/api/indicacoes/painel'))).some((x) => x.id === antigo));
});

test('painel do caso: dados, procedimento, origem incidental, documentos, conversa da parceira, atalhos por perfil e Bitrix24', async (t) => {
  const a = await cena(t);
  const origem = caso(a, 'Protocolada · processo ativo', { cliente: 'Clara Origem' });
  const pasta = a.f.pasta(37, 'Caso de teste'), sub = a.f.pasta(pasta, 'Pedido da parceira');
  const arq = a.f.arquivo(sub, '01 - Procuração.pdf', '%PDF-1.4 teste');
  const fora = a.f.arquivo(37, 'outro.pdf', '%PDF-1.4 fora');
  const id = caso(a, 'Aguardando anuência do cliente', {
    cliente: 'Clara Origem', ORIGEM: 'Indicação incidental', CASOORIG: origem, PROCED: 'Financiamento veicular', ACEITESEM: ha(5), ENVEM: ha(5), PASTA: pasta,
    CHECKLIST: JSON.stringify({ procuracao: { situacao: 'enviado', arquivos: [{ id: arq, nome: '01 - Procuração.pdf', tamanho: 14, em: ha(6) }] }, rg_cpf: { situacao: 'nao_aplica', arquivos: [], justificativa: 'Cliente já tem cadastro.' } }),
  });
  a.f.comentario(id, '[Portal do Parceiro] Camila Duarte\nCliente prefere contato à tarde.', { quando: ha(4) });
  a.f.comentario(id, 'Anotação interna da equipe', { quando: ha(3) });
  const ch = a.f.novo('Chamados', 'Aberto', { TITLE: 'Dúvida', COMPANY_ID: a.empresas['Revisa Mais Consultoria'], CASO: id, NUMERO: 'CH-0777', DESTINO: 'Dúvida técnica', ABERTOPOR: 'Camila Duarte' });
  a.f.comentario(ch, '[Portal do Parceiro] Camila Duarte\nPode ser por e-mail?', { quando: ha(2) });
  const dl = a.f.novo('Diligências da parceira', 'Em andamento', { TITLE: 'Comprovante', COMPANY_ID: a.empresas['Revisa Mais Consultoria'], CASO: id, PEDIDO: 'Envie o comprovante.', ITENS: ['Comprovante'], VENCE: '2026-12-10', MAISPRAZO: 'Camila Duarte: cliente viajando' });

  const r = ok(await a.get(`/api/indicacoes/caso?id=${id}`, { usuario: COORD_ADM }));
  assert.equal(r.caso.cliente, 'Clara Origem'); assert.equal(r.caso.etapa, 'Aguardando anuência do cliente');
  assert.equal(r.procedimento, 'Financiamento veicular'); assert.equal(r.casoOrigem, origem); assert.equal(r.aceitesEm, ha(5));
  assert.equal(r.caso.origem, 'portal'); assert.equal(r.caso.origemNome, 'Indicação incidental');
  assert.deepEqual(r.checklist.slice(0, 2).map((i) => [i.item, i.situacao, i.arquivos.length, i.justificativa]), [['procuracao', 'enviado', 1, ''], ['rg_cpf', 'nao_aplica', 0, 'Cliente já tem cadastro.']]);
  assert.deepEqual(r.arquivos.map((p) => [p.categoria, p.arquivos.length]), [['Pedido da parceira', 1]]);
  assert.ok(r.historico.some((h) => h.origem === 'parceira' && /à tarde/.test(h.texto)));
  assert.ok(!JSON.stringify(r.historico).includes('Anotação interna da equipe'), 'comentário sem marca do Portal não entra como conversa');
  assert.deepEqual(r.chamados, [{ id: ch, numero: 'CH-0777', assunto: 'Dúvida', etapa: 'Aberto' }]);
  assert.deepEqual(r.diligencias.map((x) => [x.id, x.etapa]), [[dl, 'Em andamento']]);
  assert.match(r.proximo, /Anuências/);
  assert.deepEqual(r.atalhos.map((x) => x.rota), ['anuencias', 'ia', 'pasta'], 'coord_adm: anuências, IA Caroline e a pasta');
  assert.equal(r.bitrix, `https://dexsata.bitrix24.com.br/crm/deal/details/${id}/`);
  assert.equal(r.caso.telefone, '', 'o telefone do cliente não vai ao painel');
  // coordenação técnica não vê #anuencias: o atalho não aparece
  const tec = ok(await a.get(`/api/indicacoes/caso?id=${id}`, { usuario: COORD_TEC }));
  assert.deepEqual(tec.atalhos.map((x) => x.rota), ['ia', 'pasta']);
  const prec = caso(a, 'Aguardando precificação', { cliente: 'Pedro Preço', TESE: 'Agronegócio' });
  assert.deepEqual(ok(await a.get(`/api/indicacoes/caso?id=${prec}`, { usuario: COORD_TEC })).atalhos.map((x) => x.rota), ['publicacoes', 'pasta']);
  assert.deepEqual(ok(await a.get(`/api/indicacoes/caso?id=${prec}`, { usuario: COORD_ADM })).atalhos.map((x) => x.rota), ['pasta']);
  const conf = caso(a, 'Com o advogado · conferência', { cliente: 'Carla Conferência', ADVOGADO: String(BEATRIZ) });
  assert.deepEqual(ok(await a.get(`/api/indicacoes/caso?id=${conf}`)).atalhos.map((x) => [x.rota, ...x.args]), [['pasta', conf, 'conferir'], ['pasta', conf, 'historico']]);

  // download: o arquivo da pasta do caso sai; o de fora da pasta é 404
  const b = await a.get(`/api/indicacoes/arquivo?id=${id}&arquivo=${arq}`);
  assert.equal(b.status, 200); assert.equal(b.bytes.toString(), '%PDF-1.4 teste');
  assert.equal((await a.get(`/api/indicacoes/arquivo?id=${id}&arquivo=${fora}`)).status, 404);

  // chamado e diligência
  const c = ok(await a.get(`/api/indicacoes/chamado?id=${ch}`));
  assert.equal(c.chamado.numero, 'CH-0777'); assert.equal(c.conversa[0].texto, 'Pode ser por e-mail?');
  assert.deepEqual(c.atalhos.map((x) => [x.rota, ...x.args, x.q && x.q.chamado]), [['pasta', id, 'chamados', ch], ['anuencias', undefined]]);
  const d = ok(await a.get(`/api/indicacoes/diligencia?id=${dl}`));
  assert.equal(d.diligencia.maisPrazo, 'Camila Duarte: cliente viajando'); assert.equal(d.diligencia.tentativas, 0);
  assert.deepEqual(d.atalhos.map((x) => [x.rota, ...x.args]), [['pasta', id, 'prazos']]);

  // abas de chamados e diligências: colunas na ordem do Bitrix24, alerta da vencida e do pedido de mais prazo
  const pc = ok(await a.get('/api/indicacoes/painel?aba=chamados'));
  assert.deepEqual(pc.colunas.map((x) => [x.etapa, x.recolhida]), ETAPAS.Chamados.map((e) => [e.nome, e.tipo !== 'A']));
  const kc = cartoes(pc).find((x) => x.id === ch);
  assert.equal(kc.numeroCaso, `#${id}`); assert.equal(kc.cliente, 'Clara Origem'); assert.equal(kc.origem, 'portal'); assert.equal(kc.tipo, 'Dúvida técnica');
  const pd = ok(await a.get('/api/indicacoes/painel?aba=diligencias'));
  assert.deepEqual(pd.colunas.map((x) => x.etapa), ETAPAS['Diligências da parceira'].map((e) => e.nome));
  const kd = cartoes(pd).find((x) => x.id === dl);
  assert.equal(kd.alerta, 'vermelho', 'vencida'); assert.equal(kd.maisPrazo, true); assert.equal(kd.cliente, 'Clara Origem');
  assert.equal(Object.fromEntries(pd.indicadores.map((i) => [i.id, i.valor])).vencidas, 1);
  assert.deepEqual(cartoes(ok(await a.get(`/api/indicacoes/painel?aba=diligencias&parceira=${a.empresas['Crédito Justo Assessoria']}`))), []);
});

test('documentos monitorados: por parceira, mascarados, "x de 20", defesas captadas ligadas, sem monitoramento, item inválido, filtros', async (t) => {
  const a = await cena(t);
  const CNPJ = '11444777000161', CPF = '52998224725', CPF2 = '11144477735';
  const parceira = a.f.empresa({ nome: 'Monitora <b>Bem</b> Ltda', cnpj: CNPJ, monitorados: [
    `CNPJ|${CNPJ}|Monitora Bem Ltda|Empresa`, `CPF|${CPF}|Marcelo <img src=x> Ritter|Sócio administrador`, `CPF|${CPF2}|Lia Sócia|Sócia`,
    // malformados: ignorados e contados como inválidos, nunca mostrados
    'lixo sem separador', 'CPF|123|Curto|Sócio', `CNPJ|${CPF}|Tipo trocado|Sócio`, `CPF|${CPF}|Repetido|Sócio`, `CPF|${CPF2}|a|b|parte a mais`, 'CPF|52998224700|Dígito errado|Sócio', `CPF|abc${CPF}|Letras|Sócio`,
  ] });
  const revisa = a.empresas['Revisa Mais Consultoria'], credito = a.empresas['Crédito Justo Assessoria'];
  const captada = (doc, o = {}) => a.f.novo('Indicações', o.etapa || 'Captado · novo', { TITLE: o.titulo || 'Defesa', COMPANY_ID: o.empresa || parceira, TESE: 'Defesa da empresa', ORIGEM: 'Defesa captada', CAPTFORMA: 'IA',
    AUTOR: o.autor || 'Autor Qualquer', TIPOACAO: 'Cobrança', NUMERO: o.numero, DOCMONIT: doc, DATE_CREATE: o.criado || ha(48) });
  const peloCnpj = captada('11.444.777/0001-61', { autor: 'Banco Alfa S.A.', numero: 'SOL-2026-0501' });
  const peloCnpj2 = captada(CNPJ, { autor: 'Loja Beta', numero: 'SOL-2026-0502', etapa: 'Arquivado', criado: ha(24) });
  const peloCpf = captada('***.982.247-**', { autor: 'Rogério Dutra', numero: 'SOL-2026-0503' });
  const semDoc = captada('CPF do sócio administrador', { autor: 'Sem Documento', numero: 'SOL-2026-0504' });
  const antiga = captada(CNPJ, { autor: 'Antigo', numero: 'SOL-2026-0100', criado: '2025-01-10T12:00:00Z' });
  captada('11.222.333/0001-81', { empresa: revisa, numero: 'SOL-2026-0505' });     // da Revisa Mais, que não monitora nada
  a.f.novo('Indicações', 'Aguardando precificação', { TITLE: 'Manual', COMPANY_ID: parceira, TESE: 'Defesa da empresa', ORIGEM: 'Defesa manual', NUMERO: 'SOL-2026-0506' });

  const antes = escritas(a.f), leituras = a.f.chamadas.length;
  const p = ok(await a.get('/api/indicacoes/painel?aba=monitorados', { usuario: COORD_ADM }));
  assert.equal(escritas(a.f), antes, 'a aba só lê');
  assert.ok(a.f.chamadas.length - leituras <= 12, `poucas leituras (${a.f.chamadas.length - leituras})`);
  assert.equal(p.aba, 'monitorados'); assert.deepEqual(p.colunas, []);
  assert.equal(p.abas.find((x) => x.id === 'monitorados').selo, 3, 'o selo conta os documentos válidos');
  assert.equal(p.monitorados.limite, 20);
  const json = JSON.stringify(p);
  for (const inteiro of [CPF, CPF2, '529.982.247-25', '111.444.777-35']) assert.ok(!json.includes(inteiro), `o CPF inteiro não sai do servidor (${inteiro})`);
  assert.ok(!/lixo sem separador|Tipo trocado|Repetido|Dígito errado|Letras|parte a mais/.test(json), 'item inválido não é mostrado');
  assert.deepEqual(p.monitorados.parceiras.map((x) => [x.nome, x.total]), [['Crédito Justo Assessoria', 0], ['Monitora <b>Bem</b> Ltda', 3], ['Revisa Mais Consultoria', 0]]);
  const m = p.monitorados.parceiras.find((x) => x.id === parceira);
  assert.equal(m.invalidos, 7); assert.equal(m.captadas, 5, 'todas as captadas da parceira (com DOCMONIT), no período "tudo"');
  assert.deepEqual(m.itens.map((i) => [i.tipo, i.documento, i.nome, i.papel]), [
    ['CNPJ', R.mascara(CNPJ), 'Monitora Bem Ltda', 'Empresa'], ['CPF', '***.982.247-**', 'Marcelo <img src=x> Ritter', 'Sócio administrador'], ['CPF', '***.444.777-**', 'Lia Sócia', 'Sócia']]);
  assert.equal(m.itens[0].captadas.total, 3);
  assert.deepEqual(m.itens[0].captadas.casos.map((k) => k.id), [peloCnpj2, peloCnpj, antiga], 'as mais recentes primeiro');
  assert.deepEqual(m.itens[0].captadas.casos[0], { id: peloCnpj2, numero: 'SOL-2026-0502', autor: 'Loja Beta', etapa: 'Arquivado', criadoEm: ha(24) });
  assert.deepEqual(m.itens[1].captadas.casos.map((k) => k.id), [peloCpf], 'o DOCMONIT com CPF mascarado casa pelos dígitos do meio');
  assert.equal(m.itens[2].captadas.total, 0);
  assert.deepEqual([m.semVinculo.total, m.semVinculo.casos.map((k) => k.id)], [1, [semDoc]]);
  const revisaM = p.monitorados.parceiras.find((x) => x.id === revisa);
  assert.deepEqual([revisaM.itens, revisaM.captadas, revisaM.semVinculo.total], [[], 1, 1], 'sem monitoramento, mas com a captada (sem documento correspondente)');
  assert.deepEqual(Object.fromEntries(p.indicadores.map((i) => [i.id, i.valor])), { parceiras: 1, documentos: 3, captadas: 6 });
  assert.match(p.indicadores[0].sub, /2 sem monitoramento/); assert.equal(p.indicadores[0].tom, 'laranja');
  assert.match(p.indicadores[1].sub, /7 itens inválidos/);
  assert.match(p.indicadores[2].sub, /2 sem documento/);
  // a defesa ligada abre o mesmo painel do caso
  assert.equal(ok(await a.get(`/api/indicacoes/caso?id=${peloCpf}`)).caso.numero, 'SOL-2026-0503');

  // filtros: parceira, período, busca (nome da parceira, nome do sócio, dígitos do documento — conferidos no servidor)
  const soCredito = ok(await a.get(`/api/indicacoes/painel?aba=monitorados&parceira=${credito}`));
  assert.deepEqual(soCredito.monitorados.parceiras.map((x) => [x.id, x.total]), [[credito, 0]]);
  assert.deepEqual(Object.fromEntries(soCredito.indicadores.map((i) => [i.id, i.valor])), { parceiras: 0, documentos: 0, captadas: 0 });
  assert.equal(soCredito.abas.find((x) => x.id === 'monitorados').selo, 0);
  const periodo = ok(await a.get(`/api/indicacoes/painel?aba=monitorados&periodo=30&parceira=${parceira}`));
  assert.equal(periodo.monitorados.parceiras[0].itens[0].captadas.total, 2, 'a antiga fica fora do período');
  assert.equal(periodo.indicadores.find((i) => i.id === 'captadas').valor, 4);
  const porNome = ok(await a.get('/api/indicacoes/painel?aba=monitorados&busca=ritter'));
  assert.deepEqual(porNome.monitorados.parceiras.map((x) => [x.id, x.itens.map((i) => i.nome)]), [[parceira, ['Marcelo <img src=x> Ritter']]]);
  const porDigitos = ok(await a.get('/api/indicacoes/painel?aba=monitorados&busca=444777'));
  assert.deepEqual(porDigitos.monitorados.parceiras[0].itens.map((i) => i.documento), [R.mascara(CNPJ), '***.444.777-**']);
  assert.ok(!JSON.stringify(porDigitos).includes(CPF2));
  const porParceira = ok(await a.get('/api/indicacoes/painel?aba=monitorados&busca=cr%C3%A9dito'));
  assert.deepEqual(porParceira.monitorados.parceiras.map((x) => x.id), [credito], 'o nome da parceira traz a parceira, mesmo sem monitoramento');
  assert.deepEqual(ok(await a.get('/api/indicacoes/painel?aba=monitorados&busca=ninguem')).monitorados.parceiras, []);
  // quem não vê o funil não vê a aba
  for (const u of [BEATRIZ, COMERCIAL, FINANCEIRO]) assert.equal((await a.get('/api/indicacoes/painel?aba=monitorados', { usuario: u })).status, 403);
  assert.equal(escritas(a.f), antes);
});

test('documentos monitorados: campo vazio e valor que não é texto não quebram', () => {
  const { monitoradosDe } = require('../modulos/indicacoes');
  assert.deepEqual(monitoradosDe(undefined), { itens: [], invalidos: 0 });
  assert.deepEqual(monitoradosDe([null, 7, {}, '', '|||']).invalidos, 5);
  assert.deepEqual(monitoradosDe(['CNPJ|11.444.777/0001-61|Com pontuação|Empresa']).itens.map((i) => [i.tipo, i.doc]), [['CNPJ', '11444777000161']]);
  assert.deepEqual(monitoradosDe(['|52998224725']).itens.map((i) => [i.tipo, i.nome, i.papel]), [['CPF', '', '']], 'sem tipo, nome e papel: o tipo sai do tamanho');
});

test('Bitrix24 fora do ar: 502 sem detalhe interno, e nada gravado', async (t) => {
  const a = await cena(t);
  caso(a, 'Rascunho');
  const erro = console.error; console.error = () => {}; t.after(() => { console.error = erro; });
  a.f.falhar(/crm\.deal\.list|batch/, 20, 'erro');
  const r = await a.get('/api/indicacoes/painel');
  assert.ok(r.status >= 500, String(r.status));
  assert.ok(!/falso|webhook|rest\//i.test(JSON.stringify(r.corpo)));
});

test('modo de exemplo: os três funis com os dados do exemplo, um rascunho parado e as encerradas recolhidas', async (t) => {
  const a = await cena(t, { relogio: () => new Date() });
  const p = ok(await a.get('/api/indicacoes/painel', { demo: true }));
  assert.ok(p.colunas.every((c) => c.total >= 2), 'toda etapa tem exemplo');
  assert.ok(p.indicadores.find((i) => i.id === 'parados').valor >= 1, 'um rascunho parado há mais de 24h');
  assert.ok(p.parceiras.length >= 6);
  const m = ok(await a.get('/api/indicacoes/painel?aba=monitorados', { demo: true }));
  assert.ok(m.monitorados.parceiras.some((x) => x.total === 0), 'uma parceira sem monitoramento');
  assert.ok(m.monitorados.parceiras.some((x) => x.itens.some((i) => i.tipo === 'CPF' && /^\*{3}\.\d{3}\.\d{3}-\*{2}$/.test(i.documento) && i.captadas.total >= 1)), 'um CPF de sócio, mascarado, com defesa captada');
  assert.ok(m.indicadores.find((i) => i.id === 'captadas').valor >= 3);
  assert.equal(m.monitorados.parceiras.reduce((n, x) => n + x.semVinculo.total, 0), 0, 'toda captada do exemplo tem o documento na lista');
  const um = cartoes(p).find((k) => k.coluna === 'Aguardando anuência do cliente');
  ok(await a.get(`/api/indicacoes/caso?id=${um.id}`, { demo: true }));
  for (const aba of ['chamados', 'diligencias']) {
    const x = ok(await a.get(`/api/indicacoes/painel?aba=${aba}`, { demo: true }));
    assert.ok(cartoes(x).length >= 5, aba);
    const k = cartoes(x)[0];
    ok(await a.get(`/api/indicacoes/${aba === 'chamados' ? 'chamado' : 'diligencia'}?id=${k.id}`, { demo: true }));
  }
});
