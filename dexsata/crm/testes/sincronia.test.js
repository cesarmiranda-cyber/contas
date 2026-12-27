'use strict';
// O que volta do Bitrix24 para o CRM (tarefa concluída, comentário), o espelho dos follow-ups, o contrato em Word e a cópia do banco.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib');
const { montar } = require('./apoio');
const Banco = require('../banco');
const D = require('../dominio');
const Falso = require('../bitrix-falso'), Portal = require('../../portal/bitrix');

const AGORA = '2026-12-14T15:00:00.000Z', HOJE = '2026-12-14';
const DIRETOR = 901, COORD_TEC = 902, FINANCEIRO = 904, BEATRIZ = 905, COMERCIAL = 906;
async function cena(t, modulos) {
  const a = await montar({ modulos, relogio: () => new Date(AGORA) });
  t.after(() => a.fechar());
  a.chamar = (metodo, corpo) => a.f.buscar(`${Falso.BASE}${metodo}.json`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }).then((r) => r.json());
  a.lead = (etapa = 'Em qualificação', campos = {}) => a.f.novo('Trabalhista', etapa, {
    TITLE: 'Ana', CONTACT_ID: a.f.contato({ nome: 'Ana & Filhos <P>', cpf: '11144477735', telefone: '11988887777' }), NUMERO: 'TRB-2026-0001', COMERCIAL: String(COMERCIAL), RECLAMADA: 'Loja X', ...campos });
  a.fup = (caso, o = {}) => a.db.ins('followups', { caso_id: caso, cliente: 'Ana', quando: HOJE, oque: 'Ligar', responsavel_id: String(COMERCIAL), responsavel_nome: 'Lúcia', canal: 'WhatsApp', status: 'aberto', criado_em: AGORA, ...o });
  a.linha = (tab, id) => a.db.get(`SELECT * FROM ${tab} WHERE id = ?`, id);
  return a;
}

test('tarefa concluída no Bitrix24 cumpre o prazo, com quem e quando, e avisa o advogado; aberta, com supervisor ou apagada não muda', async (t) => {
  const a = await cena(t, ['prazos']), caso = a.f.novo('Indicações', 'Protocolada · processo ativo', { TITLE: 'x', ADVOGADO: String(BEATRIZ) });
  const novo = async (status = 'aberto') => {
    const tarefa = Number((await a.chamar('tasks.task.add', { fields: { TITLE: 'p', RESPONSIBLE_ID: BEATRIZ } })).result.task.id);
    return [a.db.ins('prazos', { caso_id: caso, funil: 'Indicações', cliente: 'Ana', tipo: 'Réplica', nivel: 'N2', prioridade: 'P2', advogado_id: String(BEATRIZ), advogado_nome: 'Beatriz', inicio: HOJE, data_interna: HOJE, status, tarefa_id: tarefa, criado_em: AGORA }), tarefa];
  };
  const [feito, t1] = await novo(), [aberto] = await novo(), [sup, t3] = await novo('com_supervisor'), [sem, t4] = await novo();
  for (const x of [t1, t3]) await a.chamar('tasks.task.complete', { taskId: x });
  await a.chamar('tasks.task.delete', { taskId: t4 });
  assert.deepEqual(await a.app.rodarRotina('prazos.tarefas'), { feitos: [feito], falhas: [] });
  assert.equal(a.linha('prazos', feito).status, 'cumprido');
  assert.match(a.linha('prazos', feito).sem_protocolo, /^Tarefa concluída no Bitrix24.* em 14\/12\/2026\. O comprovante/);
  assert.deepEqual([aberto, sup, sem].map((x) => a.linha('prazos', x).status), ['aberto', 'com_supervisor', 'aberto']);
  assert.equal(a.db.all('SELECT * FROM avisos WHERE alvo = ?', String(BEATRIZ)).length, 1);
  assert.deepEqual(await a.app.rodarRotina('prazos.tarefas'), { feitos: [], falhas: [] }, 'não repete');
});

test('follow-up vira tarefa; adiar, concluir e cancelar no CRM vão para ela; concluída no Bitrix24, conclui o follow-up', async (t) => {
  const a = await cena(t, ['funil']), caso = a.lead(), rodar = () => a.app.rodarRotina('funil.tarefas');
  const ids = [a.fup(caso), a.fup(caso), a.fup(caso), a.fup(null, { quando: '2026-12-15T13:00:00.000Z' })], velho = a.fup(caso, { status: 'feito' }), recusa = a.fup(caso, { oque: D.recusas.OQUE });
  assert.equal((await rodar()).criadas, 5);
  assert.equal(a.linha('followups', velho).tarefa_id, null, 'o que já tinha fechado não ganha tarefa');
  const tar = (id) => a.f.tarefas.get(a.linha('followups', id).tarefa_id), t0 = tar(ids[0]);
  assert.equal(t0.title, 'Ligar · Ana'); assert.equal(String(t0.responsibleId), String(COMERCIAL)); assert.deepEqual(t0.ufCrmTask, [`D_${caso}`]);
  assert.deepEqual(await rodar(), { criadas: 0, mudadas: 0, concluidos: [], falhas: [] }, 'nada mudou, nada grava');

  const ok = async (rota, corpo) => { const r = await a.post(`/api/funil/${rota}`, corpo, { usuario: COMERCIAL }); assert.equal(r.status, 200, JSON.stringify(r.corpo)); };
  await ok('followup-adiar', { id: ids[0], quando: '2026-12-20', motivo: 'Cliente pediu' });
  await ok('followup-concluir', { id: ids[1] });
  const apagada = a.linha('followups', ids[2]).tarefa_id;
  await ok('followup-cancelar', { id: ids[2], motivo: 'Desistiu' });
  for (const id of [ids[3], recusa]) await a.chamar('tasks.task.complete', { taskId: a.linha('followups', id).tarefa_id });
  const r = await rodar();
  assert.deepEqual([r.criadas, r.concluidos, r.falhas], [0, [ids[3]], []]);
  assert.match(String(tar(ids[0]).deadline), /^2026-12-20T18:00/); assert.equal(tar(ids[1]).status, '5'); assert.equal(a.f.tarefas.has(apagada), false);
  assert.equal(a.linha('followups', ids[3]).status, 'feito'); assert.match(a.linha('followups', ids[3]).detalhe, /Tarefa concluída no Bitrix24/);
  assert.equal(a.linha('followups', recusa).status, 'aberto', 'a recusa se decide no CRM');

  // apagada no Bitrix24 e adiada no CRM: ganha outra
  const antes = a.linha('followups', ids[0]).tarefa_id;
  await a.chamar('tasks.task.delete', { taskId: antes });
  await ok('followup-adiar', { id: ids[0], quando: '2026-12-21', motivo: 'Cliente pediu' });
  assert.equal((await rodar()).criadas, 1);
  assert.notEqual(a.linha('followups', ids[0]).tarefa_id, antes);
});

test('comentário escrito no Bitrix24 aparece no histórico do CRM sem os códigos, e o Portal não o mostra', async (t) => {
  const a = await cena(t, ['pastas']), rm = a.empresas['Revisa Mais Consultoria'], caso = a.f.novo('Indicações', 'Aguardando distribuição', { TITLE: 'x', COMPANY_ID: rm });
  a.f.comentario(caso, '[b]Ligar[/b] para o [USER=905]cliente[/USER] [DISK FILE ID=n12]', { autorId: COORD_TEC });
  a.f.comentario(caso, '[CRM DEXSATA · interno] cópia', { autorId: COORD_TEC });
  const r = await a.get(`/api/pastas/abrir?id=${caso}&secao=historico`, { usuario: DIRETOR });
  assert.equal(r.status, 200);
  const h = r.corpo.historico.filter((x) => x.titulo === 'Comentário no Bitrix24');
  assert.deepEqual(h.map((x) => x.texto), ['Ligar para o cliente [arquivo no Bitrix24]']);
  assert.ok(!JSON.stringify(await Portal.criar(Falso.BASE, a.f.buscar).caso(rm, caso)).includes('Ligar'));
});

// ---------- contrato ----------
const xmlDe = (bytes) => { // o document.xml é o último item do pacote gerado aqui
  const i = bytes.lastIndexOf('word/document.xml', bytes.indexOf(Buffer.from('504b0102', 'hex'))), ini = i + 17, tam = bytes.readUInt32LE(i - 12);
  return zlib.inflateRawSync(bytes.subarray(ini, ini + tam)).toString('utf8');
};

test('contrato: sem modelo, 409; a diretoria envia; o comercial gera com os dados do caso, avisa o que falta e baixa', async (t) => {
  const a = await cena(t, ['funil']), id = a.lead(), post = (rota, corpo, usuario) => a.post(`/api/funil/${rota}`, corpo, { usuario });
  assert.equal((await post('contrato-gerar', { id }, COMERCIAL)).status, 409);
  const arquivo = { nome: 'meu modelo.docx', base64: D.contrato.exemplo().toString('base64') };
  assert.equal((await post('contrato-modelo', { arquivo }, COMERCIAL)).status, 403);
  assert.equal((await post('contrato-modelo', { arquivo: { nome: 'x.docx', base64: Buffer.from('PK\x03\x04lixo').toString('base64') } }, DIRETOR)).status, 400);
  const m = await post('contrato-modelo', { arquivo }, DIRETOR);
  assert.equal(m.status, 200, JSON.stringify(m.corpo)); assert.deepEqual(m.corpo.estranhos, []); assert.equal(m.corpo.campos.length, Object.keys(D.contrato.CAMPOS).length);
  assert.equal((await post('contrato-gerar', { id }, FINANCEIRO)).status, 403);
  const g = await post('contrato-gerar', { id, endereco: 'Rua A, 10', rg: '12.345' }, COMERCIAL);
  assert.equal(g.status, 200, JSON.stringify(g.corpo));
  assert.ok(g.corpo.faltam.includes('Profissão') && g.corpo.faltam.includes('E-mail') && !g.corpo.faltam.includes('Endereço'));
  const b = await a.get(`/api/funil/contrato?id=${id}&arquivo=${g.corpo.arquivo}`, { usuario: COMERCIAL });
  assert.equal(b.status, 200);
  const guardado = [...a.f.arquivos.values()].find((x) => Number(x.ID) === g.corpo.arquivo); assert.match(guardado.NAME, /^Contrato de honorários - TRB-2026-0001/);
  const assinado = a.lead('Assinado · reunião');
  assert.equal((await post('contrato-gerar', { id: assinado }, COMERCIAL)).status, 409);
});

test('contrato: campo partido pelo Word em vários pedaços, acento, valor com & e <, campo desconhecido', () => {
  const xml = (t) => xmlDe(t), valor = (k) => (k === 'cliente' ? 'Ana & Filhos <P>' : k === 'estado_civil' ? 'casada' : null);
  // um pacote com o parágrafo partido
  const Z = D.contrato.exemplo(), p = '<w:p><w:r><w:t>Eu, {{cli</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>ente</w:t></w:r><w:r><w:t xml:space="preserve">}}, {{Estado Civil}} e {{foo}} fim</w:t></w:r></w:p>';
  const novo = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${p}</w:body></w:document>`;
  const pacote = trocarDocumento(Z, novo), saida = xml(D.contrato.preencher(pacote, valor));
  assert.equal([...saida.matchAll(/<w:t[^>]*>([^<]*)</g)].map((m) => m[1]).join(''), 'Eu, Ana &amp; Filhos &lt;P&gt;, casada e {{foo}} fim');
  assert.match(saida, /<w:b\/>/);
  assert.deepEqual(D.contrato.camposDoModelo(pacote), { conhecidos: ['estado_civil', 'cliente'], estranhos: ['foo'] });
});
// Reescreve o zip de três itens com outro document.xml, sem compressão.
function trocarDocumento(zip, xml) {
  const d = Buffer.from(xml), nome = Buffer.from('word/document.xml'), l = Buffer.alloc(30), c = Buffer.alloc(46), f = Buffer.alloc(22), crc = zlib.crc32(d) >>> 0;
  l.writeUInt32LE(0x04034b50, 0); l.writeUInt32LE(crc, 14); l.writeUInt32LE(d.length, 18); l.writeUInt32LE(d.length, 22); l.writeUInt16LE(nome.length, 26);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(crc, 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(nome.length, 28);
  f.writeUInt32LE(0x06054b50, 0); f.writeUInt16LE(1, 8); f.writeUInt16LE(1, 10); f.writeUInt32LE(46 + nome.length, 12); f.writeUInt32LE(30 + nome.length + d.length, 16);
  assert.ok(zip.length); return Buffer.concat([l, nome, d, c, nome, f]);
}

test('cópia do banco: uma por dia, conferida, 600, as 7 últimas; só a diretoria baixa e só o que está na lista', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-copia-')), db = Banco.abrir(path.join(dir, 'crm.db'));
  try {
    db.ins('colaboradores', { bitrix_id: '1', nome: 'x', perfil: 'diretor', ativo: 1, criado_em: AGORA, criado_por: 'x' });
    for (let i = 1; i <= 9; i++) db.copiar(`2026-12-0${i}`);
    assert.deepEqual(db.copias().map((c) => c.dia), [9, 8, 7, 6, 5, 4, 3].map((n) => `2026-12-0${n}`));
    const arq = path.join(dir, 'copias', 'crm-2026-12-09.db');
    assert.equal(fs.statSync(arq).mode & 0o777, 0o600);
    const c = Banco.abrir(arq); assert.equal(c.get('SELECT nome FROM colaboradores').nome, 'x'); c.fechar();
    assert.ok(db.lerCopia('crm-2026-12-09.db').bytes.length > 1000);
    for (const n of ['../crm.db', 'crm.db', 'crm-2026-12-01.db', '']) assert.equal(db.lerCopia(n), null);
    assert.throws(() => db.copiar('../x'), /dia inválido/);
  } finally { db.fechar(); fs.rmSync(dir, { recursive: true, force: true }); }
  const a = await cena(t, ['perfis']);
  assert.equal((await a.get('/api/perfis/copia?nome=x', { usuario: COORD_TEC })).status, 403);
  assert.equal((await a.get('/api/perfis/copia?nome=x', { usuario: DIRETOR })).status, 404);
});

// ---------- segurança: o que a revisão de permissões achou ----------
test('valores do acordo: nem a pasta nem o histórico mostram a quem não acompanha o caso; o dono e a coordenação veem', async (t) => {
  const a = await cena(t, ['trabalhista']), id = a.lead('Protocolada · processo ativo', { COMERCIAL: '907', ACVALOR: 30000, ACPARC: 3, ACPERC: 30 });
  a.db.ins('eventos', { caso_id: id, quando: AGORA, quem_nome: 'Fin', tipo: 'processo', titulo: 'Acordo registrado', texto: 'R$ 30.000,00 em 3 parcelas; honorários de 30%' });
  a.f.comentario(id, 'Cliente aceitou o acordo de R$ 30.000,00', { autorId: COORD_TEC });
  const ver = async (usuario) => { const r = await a.get(`/api/trabalhista/pasta?id=${id}`, { usuario }); assert.equal(r.status, 200, JSON.stringify(r.corpo)); return JSON.stringify(r.corpo); };
  const alheio = await ver(COMERCIAL);
  assert.ok(!/30\.?000/.test(alheio), 'sem o valor'); assert.ok(alheio.includes('Acordo registrado'));
  assert.match(await ver(COORD_TEC), /30\.000,00.*"valor":30000|"valor":30000.*30\.000,00/);
});

test('orçamento recusado de outra pessoa: o comercial não vê nem mexe no follow-up; o dele, sim', async (t) => {
  const a = await cena(t, ['funil']), novo = (dono) => {
    const id = a.fup(null, { oque: D.recusas.OQUE, detalhe: 'Parceira Tal recusou SOL-9 (R$ 7.777,00)', responsavel_id: String(dono) });
    a.db.ins('recusas', { caso_id: 70 + id, numero: 'SOL-9', cliente: 'Ana', empresa: 'Parceira Tal', valor: 777700, recusado_em: AGORA, motivo: 'Preço', followup_id: id, responsavel_id: String(dono), situacao: 'aberta', criado_em: AGORA });
    return id;
  };
  const alheio = novo(DIRETOR), agenda = async (usuario) => JSON.stringify((await a.get('/api/funil/followups?escopo=todos&periodo=semana', { usuario })).corpo);
  assert.ok(!(await agenda(COMERCIAL)).includes('Parceira Tal')); assert.ok((await agenda(DIRETOR)).includes('Parceira Tal'));
  for (const [rota, corpo] of [['cancelar', { motivo: 'Não quero' }], ['adiar', { quando: '2026-12-20', motivo: 'Depois eu vejo' }], ['concluir', {}]]) assert.equal((await a.post(`/api/funil/followup-${rota}`, { id: alheio, ...corpo }, { usuario: COMERCIAL })).status, 404, rota);
  assert.equal(a.linha('followups', alheio).status, 'aberto');
  novo(COMERCIAL); assert.ok((await agenda(COMERCIAL)).includes('Parceira Tal'));
});

test('arquivo que sai do CRM fica na auditoria', async (t) => {
  const a = await cena(t, ['funil']);
  assert.equal((await a.get('/api/funil/contrato-exemplo', { usuario: COMERCIAL })).status, 200);
  const l = a.db.get("SELECT * FROM auditoria WHERE acao = 'arquivo.baixado'");
  assert.deepEqual([l.quem_id, l.alvo, JSON.parse(l.detalhe).arquivo], [String(COMERCIAL), 'funil/contrato-exemplo', 'Exemplo de modelo de contrato.docx']);
});

test('modelo malicioso: milhares de marcas abertas não prendem o servidor', () => {
  for (const x of ['<w:p '.repeat(200000), `<w:p>${'<w:t '.repeat(200000)}</w:p>`, '<w:p>'.repeat(200000)]) {
    const t0 = Date.now(); try { D.contrato.camposDoModelo(trocarDocumento(D.contrato.exemplo(), x)); } catch { /* recusar também serve */ }
    assert.ok(Date.now() - t0 < 1500, `${Date.now() - t0} ms`);
  }
});
