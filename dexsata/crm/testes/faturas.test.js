'use strict';
// Módulo "faturas" (crm/modulos/faturas.js): #faturas, Faturas e cobrança das parceiras (página 23).
// Quem entra em cada rota, a validação da entrada, o caminho feliz de cada ação conferido no Bitrix24 de mentira e no banco,
// cada recusa sem gravar nada e as regras do negócio: vencimento em dia útil, uma fatura de pacote por parceira e competência,
// régua de cobrança, encargos com e sem percentual definido, separação de valores e a rotina das etapas.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');

const AGORA = '2026-12-14T15:00:00.000Z';        // segunda-feira, 12h em Brasília
const DIRETOR = 901, COORD_TEC = 902, COORD_ADM = 903, FINANCEIRO = 904, ADVOGADO = 905, COMERCIAL = 906, SEM_PERFIL = 999;
const RM = 'Revisa Mais Consultoria', CJ = 'Crédito Justo Assessoria';
const dx = (c) => `UF_CRM_DX_${c}`;

async function cena(t, opcoes = {}) {
  const a = await montar({ modulos: ['faturas'], relogio: () => new Date(AGORA), ...opcoes });
  t.after(() => a.fechar());
  return a;
}
async function calado(fazer) {
  const original = console.error, linhas = [];
  console.error = (...x) => { linhas.push(x.map(String).join(' ')); };
  try { return { r: await fazer(), linhas }; } finally { console.error = original; }
}
let cnpj = 0;
function parceira(a, nome, o = {}) {
  const id = a.f.empresa({
    nome, cnpj: `9${String(++cnpj).padStart(13, '0')}`, codigo: nome.slice(0, 2).toUpperCase(), pacote: o.pacote ?? 5000, diaVenc: o.diaVenc ?? 20,
    finEmail: o.finEmail ?? `financeiro@${nome.split(' ')[0].toLowerCase()}.example`, finWhats: o.finWhats ?? '(51) 99999-0001', ...(o.sitPortal ? { sitPortal: o.sitPortal } : {}),
  });
  a.empresas[nome] = id;
  return id;
}
// Uma fatura no funil Faturas. empresa: nome (de a.empresas) ou null.
function fatura(a, o = {}) {
  const { etapa = 'A vencer', empresa = RM, tipo = 'Pacote mensal', valor = 2500, vence = '2026-12-28', compet, regua, caso, titulo, pago, honor, recebido, contato } = o;
  return a.f.novo('Faturas', etapa, {
    TITLE: titulo || `${tipo || 'Outras receitas'} · teste`, COMPANY_ID: empresa ? a.empresas[empresa] : undefined, CONTACT_ID: contato, OPPORTUNITY: valor, CURRENCY_ID: 'BRL',
    FATTIPO: tipo || undefined, COMPET: compet || vence.slice(0, 7), VENCE: vence, REGUA: regua, CASO: caso, HONOR: honor,
    PAGOEM: pago, VLPAGO: pago ? valor : undefined, RECEBEM: recebido,
  });
}
function caso(a, o = {}) {
  const { numero = 'SOL-2026-0981', empresa = RM, cliente = 'Maria S. Souza', telefone = '51988887777', email = 'maria@exemplo.example', funil = 'Indicações', etapa = 'Aprovada · em elaboração' } = o;
  const contato = cliente ? a.f.contato({ nome: cliente, telefone, email }) : undefined;
  return a.f.novo(funil, etapa, { TITLE: `${cliente} — revisão`, COMPANY_ID: empresa ? a.empresas[empresa] : undefined, CONTACT_ID: contato, NUMERO: numero });
}

const escritas = (a) => a.f.chamadas.filter((c) => /\.(add|update|delete|complete)$/.test(c.metodo)).length;
const foto = (a) => JSON.stringify({
  bitrix: escritas(a), negocios: a.f.negocios.size,
  eventos: a.db.get('SELECT COUNT(*) AS n FROM eventos').n, auditoria: a.db.get('SELECT COUNT(*) AS n FROM auditoria').n,
});
const bruto = (a, id) => a.f.negocios.get(Number(id));
const etapaDe = (a, id) => bruto(a, id).STAGE_ID;
const doFunil = (a) => [...a.f.negocios.values()].filter((d) => Number(d.CATEGORY_ID) === IDS.funis.Faturas);
const comentariosDe = (a, id) => [...a.f.comentarios.values()].filter((c) => Number(c.ENTITY_ID) === Number(id)).map((c) => c.COMMENT);
const auditoriaDe = (a, acao) => a.db.all('SELECT quem_id, alvo, detalhe FROM auditoria WHERE acao = ? ORDER BY id', acao).map((l) => ({ ...l, detalhe: JSON.parse(l.detalhe || 'null') }));
const painel = async (a, q = '', o = {}) => {
  const r = await a.get(`/api/faturas/painel${q ? `?${q}` : ''}`, { usuario: FINANCEIRO, ...o });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  return r.corpo;
};

const POSTS = [
  ['/api/faturas/gerar', { competencia: '2026-12', empresas: [1] }], ['/api/faturas/nova', { tipo: 'outras', empresaId: 1, titulo: 'Fatura avulsa', valor: '100,00', vence: '2026-12-20' }],
  ['/api/faturas/receber', { id: 1 }], ['/api/faturas/cancelar', { id: 1, motivo: 'Lançada em duplicidade.' }], ['/api/faturas/desfazer', { id: 1, motivo: 'Registrado por engano.' }], ['/api/faturas/sincronizar', {}], ['/api/faturas/lembrete', { id: 1, passo: 'D0' }],
];
const GETS = ['/api/faturas/painel', '/api/faturas/previa'];

test('rotas: regra de acesso de cada uma e a rotina das etapas registrada', async (t) => {
  const a = await cena(t);
  const regras = Object.fromEntries(a.app.rotas.filter((r) => r.caminho.startsWith('/api/faturas/')).map((r) => [`${r.metodo} ${r.caminho}`, r.regra]));
  assert.deepEqual(Object.keys(regras).sort(), [
    'GET /api/faturas/painel', 'GET /api/faturas/previa', 'POST /api/faturas/cancelar', 'POST /api/faturas/desfazer', 'POST /api/faturas/gerar', 'POST /api/faturas/lembrete',
    'POST /api/faturas/nova', 'POST /api/faturas/receber', 'POST /api/faturas/sincronizar',
  ]);
  assert.deepEqual(regras['GET /api/faturas/painel'], { modulo: 'faturas', acao: 'ver' });
  for (const [chave, regra] of Object.entries(regras)) if (chave !== 'GET /api/faturas/painel') assert.deepEqual(regra, { modulo: 'faturas', acao: 'total' }, chave);
  assert.deepEqual(a.app.rotinas.filter((r) => r.nome.startsWith('faturas.')).map((r) => ({ ...r })), [{ nome: 'faturas.etapas', cadaMin: 60 }]);
});

test('acesso: sem perfil e perfis sem o módulo recebem 403; a coordenadora administrativa só lê; nada é gravado', async (t) => {
  const a = await cena(t);
  const id = fatura(a, { vence: '2026-12-12', etapa: 'Vencida' });
  const antes = foto(a);
  for (const usuario of [SEM_PERFIL, COORD_TEC, ADVOGADO, COMERCIAL]) {
    for (const g of GETS) assert.equal((await a.get(g, { usuario })).status, 403, `${usuario} ${g}`);
    for (const [caminho, corpo] of POSTS) assert.equal((await a.post(caminho, { ...corpo, id }, { usuario })).status, 403, `${usuario} ${caminho}`);
  }
  const adm = await a.get('/api/faturas/painel', { usuario: COORD_ADM });
  assert.equal(adm.status, 200);
  assert.equal(adm.corpo.pode.editar, false);
  assert.deepEqual(adm.corpo.faturas.map((f) => f.id), [id]);
  assert.equal((await a.get('/api/faturas/previa', { usuario: COORD_ADM })).status, 403);
  for (const [caminho, corpo] of POSTS) assert.equal((await a.post(caminho, { ...corpo, id }, { usuario: COORD_ADM })).status, 403, `coord_adm ${caminho}`);
  assert.equal(foto(a), antes, 'recusa não grava nada');
  for (const usuario of [DIRETOR, FINANCEIRO]) assert.equal((await painel(a, '', { usuario })).pode.editar, true);
  // O painel não filtra por dono porque só a parceira tem "proprios" em faturas, e ela não entra no CRM (vê as faturas no Portal).
  assert.deepEqual(R.INTERNOS.filter((p) => R.nivel(p, 'faturas') === 'proprios'), []);
});

test('POST sem o cabeçalho X-DX é recusado antes de qualquer gravação', async (t) => {
  const a = await cena(t);
  const id = fatura(a, { vence: '2026-12-11', etapa: 'Vencida', regua: ['D-3', 'D0'] });
  const antes = foto(a);
  for (const [caminho, corpo] of POSTS) assert.equal((await a.post(caminho, { ...corpo, id, passo: 'D+3' }, { usuario: FINANCEIRO, semXDX: true })).status, 403, caminho);
  assert.equal(foto(a), antes);
});

test('validação: filtros do painel, competência da prévia e corpo de cada ação; nada é gravado', async (t) => {
  const a = await cena(t);
  const id = fatura(a, { vence: '2026-12-11', etapa: 'Vencida', regua: ['D-3', 'D0'] });
  for (const q of ['situacao=todas', 'tipo=acordo', 'empresa=abc', 'empresa=0', 'empresa=-3', 'empresa=1.5', 'mes=2026-13', 'mes=dez']) {
    assert.equal((await a.get(`/api/faturas/painel?${q}`, { usuario: FINANCEIRO })).status, 400, q);
  }
  for (const c of ['2026-11', '2027-02', 'dezembro']) assert.equal((await a.get(`/api/faturas/previa?competencia=${c}`, { usuario: FINANCEIRO })).status, 400, c);
  const antes = foto(a);
  const ruins = [
    ['/api/faturas/gerar', { competencia: '2026-11', empresas: [a.empresas[RM]] }], ['/api/faturas/gerar', { competencia: '2026-12', empresas: [] }],
    ['/api/faturas/gerar', { competencia: '2026-12', empresas: [a.empresas[RM], a.empresas[RM]] }], ['/api/faturas/gerar', { competencia: '2026-12', empresas: ['x'] }],
    ['/api/faturas/gerar', { competencia: '2026-12', empresas: 'todas' }],
    ['/api/faturas/nova', { tipo: 'acordo', titulo: 'Parcela', valor: 100, vence: '2026-12-20' }],
    ['/api/faturas/nova', { tipo: 'outras', empresaId: a.empresas[RM], titulo: 'Fatura avulsa', valor: '0', vence: '2026-12-20' }],
    ['/api/faturas/nova', { tipo: 'outras', empresaId: a.empresas[RM], titulo: 'Fatura avulsa', valor: 'cem reais', vence: '2026-12-20' }],
    ['/api/faturas/nova', { tipo: 'outras', empresaId: a.empresas[RM], titulo: 'Fatura avulsa', valor: 100, vence: '2026-12-10' }],
    ['/api/faturas/nova', { tipo: 'outras', empresaId: a.empresas[RM], titulo: 'Fatura avulsa', valor: 100, vence: '2026-02-30' }],
    ['/api/faturas/nova', { tipo: 'outras', empresaId: a.empresas[RM], titulo: 'ab', valor: 100, vence: '2026-12-20' }],
    ['/api/faturas/nova', { tipo: 'outras', empresaId: a.empresas[RM], valor: 100, vence: '2026-12-20' }],
    ['/api/faturas/nova', { tipo: 'orcamento', caso: 'caso 12', titulo: 'Orçamento', valor: 100, vence: '2026-12-20' }],
    ['/api/faturas/nova', { tipo: 'orcamento', caso: 'SOL-2026-9999', titulo: 'Orçamento', valor: 100, vence: '2026-12-20' }],
    ['/api/faturas/nova', { tipo: 'pacote', titulo: 'Pacote mensal · avulso', valor: 100, vence: '2026-12-20' }],
    ['/api/faturas/nova', { tipo: 'pacote', empresaId: a.empresas[RM], competencia: '12/2026', titulo: 'Pacote mensal · avulso', valor: 100, vence: '2026-12-20' }],
    ['/api/faturas/receber', { id: 'abc' }], ['/api/faturas/receber', { id: 0 }], ['/api/faturas/receber', { id: -1 }], ['/api/faturas/receber', { id: 1.5 }],
    ['/api/faturas/receber', { id, pagoEm: '2026-12-20' }], ['/api/faturas/receber', { id, valorPago: '-5' }],
    ['/api/faturas/cancelar', { id, motivo: 'curto' }], ['/api/faturas/cancelar', { id }],
    ['/api/faturas/lembrete', { id, passo: 'D+5' }], ['/api/faturas/lembrete', { id }], ['/api/faturas/lembrete', { id: 'x', passo: 'D+3' }],
  ];
  for (const [caminho, corpo] of ruins) {
    const r = await a.post(caminho, corpo, { usuario: FINANCEIRO });
    assert.equal(r.status, 400, `${caminho} ${JSON.stringify(corpo)} → ${r.status} ${JSON.stringify(r.corpo)}`);
  }
  assert.equal(foto(a), antes);
});

test('painel: faturas do escritório com situação, atraso, régua e contatos; parcelas de acordo ficam só na separação de valores', async (t) => {
  const a = await cena(t);
  parceira(a, 'Alfa Revisões', { finEmail: 'financeiro@alfa.example', finWhats: '(51) 99999-0001' });
  const vencida = fatura(a, { empresa: 'Alfa Revisões', etapa: 'Vencida', vence: '2026-12-01', valor: 2500, compet: '2026-11', titulo: 'Pacote mensal · novembro de 2026',
    regua: ['D-3 · 2026-11-28T11:00:00.000Z · Setor financeiro', 'D0 · 2026-12-01T11:00:00.000Z · Setor financeiro', 'D+3'] });
  const emBreve = fatura(a, { empresa: CJ, tipo: 'Orçamento', etapa: 'Vence em breve', vence: '2026-12-16', valor: 1200, titulo: 'Orçamento · defesa' });
  const aVencer = fatura(a, { empresa: RM, vence: '2026-12-28', valor: 4000 });
  const paga = fatura(a, { empresa: RM, etapa: 'Paga', vence: '2026-11-19', compet: '2026-11', valor: 3900, pago: '2026-12-02' });
  const cancelada = fatura(a, { empresa: RM, etapa: 'Cancelada', vence: '2026-12-20', valor: 700, titulo: 'Fatura lançada em dobro' });
  const outras = fatura(a, { empresa: CJ, tipo: '', vence: '2026-12-30', valor: 800, titulo: 'Parecer avulso' });
  const parcela = fatura(a, { empresa: null, tipo: 'Parcela de acordo', etapa: 'Recebida · aguardando repasse', vence: '2026-12-08', valor: 1000, honor: 300, pago: '2026-12-09', recebido: '2026-12-09' });

  const c = await painel(a);
  assert.deepEqual(c.faturas.map((f) => f.id), [vencida, emBreve, aVencer, outras, paga], 'vencidas, a vencer pela data, depois as pagas; sem canceladas nem parcelas');
  const v = c.faturas[0];
  assert.deepEqual([v.situacao, v.grupo, v.atraso, v.tipo, v.empresa, v.encargos], ['vencida', 'vencidas', 13, 'pacote', 'Alfa Revisões', null], 'sem multa e juros definidos: encargos null (a tela mostra os colchetes)');
  assert.deepEqual(v.regua.passos.map((p) => [p.passo, p.alcancado, p.marcado]), [['D-3', true, true], ['D0', true, true], ['D+3', true, true], ['D+10', true, false]]);
  assert.equal(v.regua.devido, 'D+10');
  assert.deepEqual(v.regua.ultimo, { passo: 'D+3', quando: '', quem: '' }, 'a marca antiga, só com o código, vale sem hora');
  assert.deepEqual(v.contato, { para: 'parceira', nome: 'Alfa Revisões', email: 'financeiro@alfa.example', whats: '5551999990001' });
  assert.equal(v.mensagem.passo, 'D+10');
  assert.match(v.mensagem.texto, /Alfa Revisões[\s\S]*R\$ 2\.500,00[\s\S]*01\/12\/2026[\s\S]*13 dias[\s\S]*Portal do Parceiro pode ser suspenso[\s\S]*Equipe financeira DEXSATA$/);
  const b = c.faturas[1];
  assert.deepEqual([b.situacao, b.grupo, b.regua.devido, b.regua.proximo], ['vence_em_breve', 'a_vencer', 'D-3', { passo: 'D0', dia: '2026-12-16' }]);
  // o nome do menu do Portal do Parceiro onde a parceira acha a fatura
  assert.match(b.mensagem.texto, /R\$ 1\.200,00, vence em 16\/12\/2026\. Ela está no Portal do Parceiro, em Faturas\./);
  assert.equal(c.faturas[2].regua.devido, '', 'a vencer em 14 dias: nenhum lembrete ainda');
  assert.deepEqual(c.faturas[2].regua.proximo, { passo: 'D-3', dia: '2026-12-25' });
  assert.equal(c.faturas[3].tipo, 'outras');
  assert.deepEqual([c.faturas[4].situacao, c.faturas[4].regua, c.faturas[4].contato, c.faturas[4].mensagem], ['paga', null, null, null]);
  assert.deepEqual(c.lembretes.map((l) => [l.id, l.passo]), [[vencida, 'D+10'], [emBreve, 'D-3']]);
  assert.deepEqual(c.indicadores, {
    emitidas: 5, pacotes: 3, orcamentos: 1, outras: 1, pagas: 1, aVencer: 3, vencidas: 1, canceladas: 1,
    valores: { emitidas: 12400, pagas: 3900, aVencer: 6000, vencidas: 2500 },
  });
  assert.deepEqual(c.separacao, { mes: '2026-12', escritorio: { recebido: 3900, emAberto: 8500 }, honorarios: 300, terceiros: { emConta: 700, parcelas: 1, repassado: 0 } });
  assert.ok(!JSON.stringify(c.faturas).includes(`"id":${parcela}`));
  assert.equal(c.desatualizadas, 0);
  assert.equal(c.vazio, false);

  // filtros: situação (inclusive as canceladas), tipo, parceira e mês (competência)
  assert.deepEqual((await painel(a, 'situacao=canceladas')).faturas.map((f) => f.id), [cancelada]);
  assert.deepEqual((await painel(a, 'situacao=a_vencer')).faturas.map((f) => f.id), [emBreve, aVencer, outras]);
  assert.deepEqual((await painel(a, 'tipo=orcamento')).faturas.map((f) => f.id), [emBreve]);
  const daCj = await painel(a, `empresa=${a.empresas[CJ]}`);
  assert.deepEqual(daCj.faturas.map((f) => f.id), [emBreve, outras]);
  assert.equal(daCj.indicadores.emitidas, 2);
  assert.deepEqual((await painel(a, 'mes=2026-11')).faturas.map((f) => f.id), [vencida, paga]);
  assert.deepEqual((await painel(a, 'mes=2026-11&situacao=pagas')).faturas.map((f) => f.id), [paga]);
  assert.ok(c.opcoes.parceiras.some((p) => p.nome === 'Alfa Revisões') && c.opcoes.meses.includes('2026-11'));
});

// O e-mail vai para um link mailto: na tela, e lá "?", "&", "=", "%", "#", "/" e "," virariam cópia oculta, assunto ou outro
// destinatário. O campo vem do Bitrix24 (gravado por quem tiver acesso lá): o que não é um endereço comum não vai para a tela.
test('contato: e-mail que mudaria o link mailto: (cópia oculta, assunto, outro destinatário) não vai para a tela', async (t) => {
  const a = await cena(t);
  const ruins = [
    'financeiro@alfa.example?bcc=espiao%40fora.example&x=', 'financeiro@alfa.example&cc=espiao%40fora.example', 'fin,espiao%40fora.example@alfa.example',
    'fin;espiao%40fora.example@alfa.example', 'financeiro@alfa.example#x', 'financeiro@alfa.example/x', 'fin=x@alfa.example', 'fin%3Fbcc@alfa.example', 'financeiro@alfa',
  ];
  const ids = ruins.map((finEmail, i) => { parceira(a, `Parceira ${i}`, { finEmail }); return fatura(a, { empresa: `Parceira ${i}`, etapa: 'Vencida', vence: '2026-12-01' }); });
  parceira(a, 'Boa Revisões', { finEmail: 'Financeiro.Boa+cobranca@boa-revisoes.com.br' });
  const boa = fatura(a, { empresa: 'Boa Revisões', etapa: 'Vencida', vence: '2026-12-01' });
  const clienteRuim = fatura(a, { empresa: null, tipo: 'Orçamento', etapa: 'Vencida', vence: '2026-12-01', caso: caso(a, { email: 'maria@exemplo.example?bcc=espiao%40fora.example' }) });
  const c = await painel(a);
  const contato = (id) => c.faturas.find((f) => f.id === id).contato;
  ruins.forEach((email, i) => assert.equal(contato(ids[i]).email, '', email));
  assert.equal(contato(boa).email, 'Financeiro.Boa+cobranca@boa-revisoes.com.br');
  assert.deepEqual([contato(clienteRuim).para, contato(clienteRuim).email], ['cliente', '']);
});

test('encargos: com multa e juros definidos em Parâmetros, a fatura vencida mostra o valor atualizado e a mensagem cita os valores', async (t) => {
  const a = await cena(t);
  a.db.run("INSERT INTO config (k, v) VALUES ('multa_pct', '2'), ('juros_dia_pct', '0.1')");
  const id = fatura(a, { etapa: 'Vencida', vence: '2026-12-11', valor: 2500, regua: ['D-3', 'D0'] });
  const c = await painel(a);
  const f = c.faturas.find((x) => x.id === id);
  assert.deepEqual(f.encargos, { multa: 50, jurosDia: 2.5, juros: 7.5, total: 2557.5 });
  assert.deepEqual([c.parametros.multaPct, c.parametros.jurosDiaPct], [2, 0.1]);
  assert.match(f.mensagem.texto, /multa de R\$ 50,00 e os juros de R\$ 2,50 por dia de atraso, o valor atualizado hoje é R\$ 2\.557,50/);
});

test('painel: lê em lote — dobrar as faturas (e os casos delas) não aumenta os pedidos ao Bitrix24', async (t) => {
  const a = await cena(t);
  let n = 0;
  const mais = (quantas) => {
    for (let i = 0; i < quantas; i++, n++) {
      const casoId = caso(a, { numero: `SOL-2026-${String(1000 + n).padStart(4, '0')}`, cliente: `Cliente ${n} Silva`, empresa: n % 2 ? RM : CJ });
      fatura(a, { empresa: n % 2 ? RM : CJ, tipo: 'Orçamento', caso: casoId, vence: n % 3 ? '2026-12-10' : '2026-12-29', etapa: n % 3 ? 'Vencida' : 'A vencer', titulo: `Orçamento ${n}` });
      fatura(a, { empresa: n % 2 ? RM : CJ, vence: '2026-12-20', titulo: `Pacote ${n}` });
    }
  };
  mais(6);
  await painel(a);                                       // o dicionário do Bitrix24 fica em memória depois do primeiro pedido
  let antes = a.f.chamadas.length;
  const com12 = await painel(a);
  const pedidos12 = a.f.chamadas.length - antes;
  mais(6);
  antes = a.f.chamadas.length;
  const com24 = await painel(a);
  const pedidos24 = a.f.chamadas.length - antes;
  assert.equal(com12.faturas.length, 12);
  assert.equal(com24.faturas.length, 24);
  assert.ok(com24.faturas.filter((f) => f.tipo === 'orcamento').every((f) => /^SOL-2026-1\d{3}$/.test(f.numeroCaso)), 'os casos vêm junto, em lote');
  assert.equal(pedidos24, pedidos12, `pedidos ao Bitrix24: ${pedidos12} com 12 faturas, ${pedidos24} com 24`);
});

// M4: muitas parceiras não viram um POST de minutos — no máximo 10 faturas por rodada; as que não couberam voltam em
// "restantes" e a tela as manda de novo.
test('gerar faturas em rodadas: no máximo 10 por POST, as restantes voltam e a rodada seguinte termina sem repetir', async (t) => {
  const a = await cena(t);
  const ids = Array.from({ length: 23 }, (_, i) => parceira(a, `Parceira ${String(i).padStart(2, '0')} Ltda.`, { pacote: 1000 + i, diaVenc: 28 }));
  const rodadas = [];
  let empresas = ids;
  while (empresas.length && rodadas.length < 5) {
    const r = await a.post('/api/faturas/gerar', { competencia: '2026-12', empresas }, { usuario: FINANCEIRO });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    rodadas.push([r.corpo.criadas.length, r.corpo.restantes.length]);
    empresas = r.corpo.restantes;
  }
  assert.deepEqual(rodadas, [[10, 13], [10, 3], [3, 0]]);
  const criadas = doFunil(a).filter((d) => ids.includes(Number(d.COMPANY_ID)));
  assert.equal(criadas.length, 23);
  assert.equal(new Set(criadas.map((d) => Number(d.COMPANY_ID))).size, 23, 'uma por parceira');
});

test('gerar faturas do mês: prévia com valor e vencimento em dia útil; gera só quem falta; repetir não cria de novo', async (t) => {
  const a = await cena(t);
  const alfa = parceira(a, 'Alfa Revisões', { pacote: 4000, diaVenc: 25 });           // 25/12 é Natal (sexta): vence na segunda, 28/12
  const beta = parceira(a, 'Beta Crédito', { pacote: 3000, diaVenc: 1 });             // 01/12 já passou; em janeiro, 01/01 é feriado
  const gama = parceira(a, 'Gama Consultoria', { pacote: 0, diaVenc: 15 });
  const delta = parceira(a, 'Delta Assessoria', { pacote: 2000, diaVenc: 20 });
  parceira(a, 'Épsilon Ltda.', { pacote: 9000, diaVenc: 20, sitPortal: 'Encerrada' });
  const jaTem = fatura(a, { empresa: 'Delta Assessoria', vence: '2026-12-21', valor: 2000, compet: '2026-12', titulo: 'Pacote mensal · dezembro de 2026' });
  fatura(a, { empresa: 'Alfa Revisões', etapa: 'Cancelada', vence: '2026-12-28', valor: 4000, compet: '2026-12', titulo: 'Pacote cancelado' });

  const previa = await a.get('/api/faturas/previa?competencia=2026-12', { usuario: FINANCEIRO });
  assert.equal(previa.status, 200);
  const por = Object.fromEntries(previa.corpo.itens.map((i) => [i.empresa, i]));
  assert.deepEqual(Object.keys(por).sort(), ['Alfa Revisões', 'Beta Crédito', CJ, 'Delta Assessoria', 'Gama Consultoria', RM].sort(), 'a parceira encerrada fica de fora');
  assert.deepEqual([por['Alfa Revisões'].situacao, por['Alfa Revisões'].valor, por['Alfa Revisões'].vence, por['Alfa Revisões'].ajustado], ['gerar', 4000, '2026-12-28', '2026-12-25']);
  assert.deepEqual([por['Beta Crédito'].situacao, por['Beta Crédito'].vence], ['venceu', '2026-12-01']);
  assert.equal(por['Gama Consultoria'].situacao, 'sem_cadastro');
  assert.deepEqual([por['Delta Assessoria'].situacao, por['Delta Assessoria'].faturaId], ['ja_gerada', jaTem]);
  assert.equal(por[RM].situacao, 'sem_cadastro');
  const janeiro = Object.fromEntries((await a.get('/api/faturas/previa?competencia=2027-01', { usuario: FINANCEIRO })).corpo.itens.map((i) => [i.empresa, i]));
  assert.deepEqual([janeiro['Beta Crédito'].situacao, janeiro['Beta Crédito'].vence, janeiro['Beta Crédito'].ajustado], ['gerar', '2027-01-04', '2027-01-01']);
  assert.equal((await painel(a)).geracao.competencia, '2026-12', 'o botão fica no mês corrente enquanto houver parceira a faturar nele');

  const antes = doFunil(a).length;
  const r = await a.post('/api/faturas/gerar', { competencia: '2026-12', empresas: [alfa, beta, gama, delta] }, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual(r.corpo.criadas.map((c) => [c.empresaId, c.valor, c.vence]), [[alfa, 4000, '2026-12-28']]);
  assert.deepEqual(r.corpo.puladas.map((p) => p.empresaId).sort(), [beta, gama, delta].sort());
  assert.deepEqual(r.corpo.falhas, []);
  assert.equal(doFunil(a).length, antes + 1);
  const d = bruto(a, r.corpo.criadas[0].id);
  assert.deepEqual([d.TITLE, Number(d.COMPANY_ID), Number(d.OPPORTUNITY), d[dx('COMPET')], String(d[dx('VENCE')]).slice(0, 10), d.STAGE_ID, String(d[dx('FATTIPO')])],
    ['Pacote mensal · dezembro de 2026', alfa, 4000, '2026-12', '2026-12-28', a.f.etapa('Faturas', 'A vencer'), String(a.f.lista('FATTIPO', 'Pacote mensal'))]);
  assert.ok(!d[dx('BOLETO')] && !d[dx('ASAASCOB')], 'sem Asaas: nenhum boleto inventado');
  assert.deepEqual(auditoriaDe(a, 'faturas.gerar').map((l) => [l.quem_id, l.alvo, l.detalhe.criadas]), [[String(FINANCEIRO), 'competencia:2026-12', [r.corpo.criadas[0].id]]]);
  assert.equal(auditoriaDe(a, 'faturas.criar').length, 1);
  assert.equal((await painel(a)).geracao.competencia, '2027-01', 'dezembro completo: o botão passa para o mês seguinte');

  // repetir (inclusive dois cliques ao mesmo tempo) não cria de novo
  const de2 = await Promise.all([1, 2].map(() => a.post('/api/faturas/gerar', { competencia: '2026-12', empresas: [alfa] }, { usuario: FINANCEIRO })));
  assert.deepEqual(de2.map((x) => [x.status, x.corpo.criadas.length, x.corpo.puladas.length]), [[200, 0, 1], [200, 0, 1]]);
  assert.equal(doFunil(a).length, antes + 1);
  const juntos = await Promise.all([1, 2].map(() => a.post('/api/faturas/gerar', { competencia: '2027-01', empresas: [alfa, beta] }, { usuario: DIRETOR })));
  assert.deepEqual(juntos.map((x) => x.corpo.criadas.length).sort(), [0, 2], 'dois cliques juntos: um gera, o outro encontra pronto');
  assert.equal(doFunil(a).length, antes + 3);

  // empresa que não está na prévia (não é parceira) é recusada sem gravar
  const foraAntes = foto(a);
  assert.equal((await a.post('/api/faturas/gerar', { competencia: '2026-12', empresas: [987654] }, { usuario: FINANCEIRO })).status, 400);
  assert.equal(foto(a), foraAntes);
});

test('nova fatura: orçamento de um caso, outras receitas e pacote avulso; uma só por caso e por competência', async (t) => {
  const a = await cena(t);
  const casoId = caso(a, { numero: 'SOL-2026-0981', empresa: RM });
  const r1 = await a.post('/api/faturas/nova', { tipo: 'orcamento', caso: 'sol-2026-0981', titulo: 'Orçamento · revisão imobiliária', valor: '3.200,00', vence: '2026-12-23' }, { usuario: FINANCEIRO });
  assert.equal(r1.status, 200, JSON.stringify(r1.corpo));
  const d1 = bruto(a, r1.corpo.id);
  assert.deepEqual([Number(d1.COMPANY_ID), Number(d1[dx('CASO')]), Number(d1.OPPORTUNITY), String(d1[dx('FATTIPO')]), d1.STAGE_ID],
    [a.empresas[RM], casoId, 3200, String(a.f.lista('FATTIPO', 'Orçamento')), a.f.etapa('Faturas', 'A vencer')], 'a parceira vem do caso');
  assert.equal(a.db.get('SELECT COUNT(*) n FROM eventos WHERE caso_id = ?', casoId).n, 1, 'o lançamento entra no histórico do caso');
  const de2 = foto(a);
  const r2 = await a.post('/api/faturas/nova', { tipo: 'orcamento', caso: 'SOL-2026-0981', titulo: 'Orçamento · de novo', valor: 100, vence: '2026-12-23' }, { usuario: FINANCEIRO });
  assert.equal(r2.status, 409);
  assert.match(r2.corpo.erro || JSON.stringify(r2.corpo), /já tem a fatura do orçamento/);
  assert.equal(foto(a), de2);

  const r3 = await a.post('/api/faturas/nova', { tipo: 'outras', empresaId: a.empresas[CJ], titulo: 'Parecer avulso', valor: '2.500,5', vence: '2026-12-16' }, { usuario: DIRETOR });
  assert.equal(r3.status, 200, JSON.stringify(r3.corpo));
  const d3 = bruto(a, r3.corpo.id);
  assert.deepEqual([Number(d3.OPPORTUNITY), d3[dx('FATTIPO')] || '', d3.STAGE_ID, d3[dx('COMPET')]], [2500.5, '', a.f.etapa('Faturas', 'Vence em breve'), '2026-12']);

  const pacote = { tipo: 'pacote', empresaId: a.empresas[CJ], competencia: '2027-01', titulo: 'Pacote mensal · janeiro de 2027', valor: 1800, vence: '2027-01-11' };
  const r4 = await a.post('/api/faturas/nova', pacote, { usuario: FINANCEIRO });
  assert.equal(r4.status, 200, JSON.stringify(r4.corpo));
  assert.equal(bruto(a, r4.corpo.id)[dx('COMPET')], '2027-01');
  const de4 = foto(a);
  assert.equal((await a.post('/api/faturas/nova', pacote, { usuario: FINANCEIRO })).status, 409);
  assert.equal((await a.post('/api/faturas/nova', { ...pacote, caso: 'SOL-2026-0981' }, { usuario: FINANCEIRO })).status, 400);
  assert.equal(foto(a), de4);
});

test('registrar recebimento e cancelar: caminho feliz no Bitrix24 e no banco; fatura fechada recusa sem gravar', async (t) => {
  const a = await cena(t);
  const id = fatura(a, { etapa: 'Vencida', vence: '2026-12-10', valor: 2500 });
  const r = await a.post('/api/faturas/receber', { id, pagoEm: '2026-12-12', valorPago: '2.550,00' }, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.etapa, 'Paga');
  const d = bruto(a, id);
  assert.deepEqual([d.STAGE_ID, String(d[dx('PAGOEM')]).slice(0, 10), Number(String(d[dx('VLPAGO')]).split('|')[0]), Number(String(d[dx('MULTA')]).split('|')[0])],
    [a.f.etapa('Faturas', 'Paga'), '2026-12-12', 2550, 50]);
  assert.equal(auditoriaDe(a, 'faturas.receber').length, 1);
  const pago = foto(a);
  assert.equal((await a.post('/api/faturas/receber', { id }, { usuario: FINANCEIRO })).status, 409);
  assert.equal((await a.post('/api/faturas/cancelar', { id, motivo: 'Lançada em duplicidade.' }, { usuario: FINANCEIRO })).status, 409);
  assert.equal(foto(a), pago);
  assert.equal((await painel(a)).faturas.find((f) => f.id === id).situacao, 'paga');

  const outra = fatura(a, { vence: '2026-12-28', valor: 900, titulo: 'Fatura lançada em dobro' });
  const c = await a.post('/api/faturas/cancelar', { id: outra, motivo: 'Lançada em duplicidade no fechamento.' }, { usuario: DIRETOR });
  assert.equal(c.status, 200, JSON.stringify(c.corpo));
  assert.equal(etapaDe(a, outra), a.f.etapa('Faturas', 'Cancelada'));
  assert.ok(comentariosDe(a, outra).some((x) => x.includes('Lançada em duplicidade no fechamento.')), 'sem caso, o motivo fica na linha do tempo da fatura');
  assert.equal(auditoriaDe(a, 'faturas.cancelar')[0].detalhe.motivo, 'Lançada em duplicidade no fechamento.');
  assert.equal((await a.post('/api/faturas/receber', { id: 99999 }, { usuario: FINANCEIRO })).status, 404);
});

test('valor da fatura nova e do recebimento: lidos por D.reais, com as mensagens do domínio e sem gravar o que é recusado', async (t) => {
  const a = await cena(t);
  const nova = (valor) => a.post('/api/faturas/nova', { tipo: 'outras', empresaId: a.empresas[CJ], titulo: 'Parecer avulso', valor, vence: '2026-12-20' }, { usuario: FINANCEIRO });
  const id = fatura(a, { etapa: 'Vencida', vence: '2026-12-10', valor: 2500 });
  const antes = foto(a);
  const ruins = [
    [undefined, 'Valor: informe o valor.'], ['', 'Valor: informe o valor.'], ['   ', 'Valor: informe o valor.'], [null, 'Valor: informe o valor.'],
    ['0', 'Valor: valor inválido.'], [0.004, 'Valor: valor inválido.'], [-5, 'Valor: valor inválido.'], ['1.000.00', 'Valor: valor inválido.'],
    ['2.500,555', 'Valor: valor inválido.'], ['1.2345', 'Valor: valor inválido.'], [1e9 + 1, 'Valor: valor inválido.'], [true, 'Valor: valor inválido.'],
  ];
  for (const [valor, msg] of ruins) {
    const r = await nova(valor);
    assert.equal(r.status, 400, `${JSON.stringify(valor)} → ${JSON.stringify(r.corpo)}`);
    assert.equal(r.corpo.erro, msg, JSON.stringify(valor));
  }
  for (const valorPago of ['-5', '2.550,555', 'dois mil']) {
    const r = await a.post('/api/faturas/receber', { id, pagoEm: '2026-12-12', valorPago }, { usuario: FINANCEIRO });
    assert.equal(r.status, 400, valorPago);
    assert.equal(r.corpo.erro, 'Valor pago: valor inválido.', valorPago);
  }
  assert.equal(foto(a), antes, 'valor recusado não grava nada');

  const r = await nova('R$ 3.200,75');
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(Number(bruto(a, r.corpo.id).OPPORTUNITY), 3200.75);
  // Recebimento com o valor em branco (ou só espaços): vale o valor da fatura.
  const pago = await a.post('/api/faturas/receber', { id, pagoEm: '2026-12-12', valorPago: '  ' }, { usuario: FINANCEIRO });
  assert.equal(pago.status, 200, JSON.stringify(pago.corpo));
  assert.deepEqual([Number(String(bruto(a, id)[dx('VLPAGO')]).split('|')[0]), bruto(a, id)[dx('MULTA')] || ''], [2500, '']);
  const outra = fatura(a, { etapa: 'Vencida', vence: '2026-12-10', valor: 900 });
  assert.equal((await a.post('/api/faturas/receber', { id: outra, pagoEm: '2026-12-12', valorPago: 'R$ 925' }, { usuario: FINANCEIRO })).status, 200);
  assert.deepEqual([Number(String(bruto(a, outra)[dx('VLPAGO')]).split('|')[0]), Number(String(bruto(a, outra)[dx('MULTA')]).split('|')[0])], [925, 25]);
});

test('lembrete: "Marquei como enviado" grava o lembrete da vez no campo REGUA, com hora e quem marcou, e no histórico', async (t) => {
  const a = await cena(t);
  const id = fatura(a, { etapa: 'Vencida', vence: '2026-12-11', regua: ['D-3 · 2026-12-08T11:00:00.000Z · Setor financeiro', 'D0'] });
  const antes = foto(a);
  for (const passo of ['D0', 'D+10', 'D-3']) {
    const r = await a.post('/api/faturas/lembrete', { id, passo }, { usuario: FINANCEIRO });
    assert.equal(r.status, 409, `${passo}: ${JSON.stringify(r.corpo)}`);
  }
  assert.equal(foto(a), antes, 'lembrete que não é o da vez não grava nada');
  const r = await a.post('/api/faturas/lembrete', { id, passo: 'D+3' }, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual(r.corpo, { ok: true, passo: 'D+3', avisos: [] });
  assert.deepEqual(bruto(a, id)[dx('REGUA')], ['D-3 · 2026-12-08T11:00:00.000Z · Setor financeiro', 'D0', `D+3 · ${AGORA} · Setor financeiro`]);
  assert.ok(comentariosDe(a, id).some((x) => x.startsWith('Lembrete de cobrança D+3 enviado (envio manual) por Setor financeiro')));
  assert.deepEqual(auditoriaDe(a, 'faturas.lembrete').map((l) => [l.quem_id, l.alvo, l.detalhe]), [[String(FINANCEIRO), `fatura:${id}`, { passo: 'D+3' }]]);
  const f = (await painel(a)).faturas.find((x) => x.id === id);
  assert.deepEqual([f.regua.devido, f.regua.ultimo, f.mensagem], ['', { passo: 'D+3', quando: AGORA, quem: 'Setor financeiro' }, null]);
  const depois = foto(a);
  const outra = await a.post('/api/faturas/lembrete', { id, passo: 'D+3' }, { usuario: DIRETOR });
  assert.equal(outra.status, 409, 'marcar duas vezes é recusado');
  assert.equal(foto(a), depois);

  // fatura de caso: o lembrete entra no histórico do caso
  const casoId = caso(a, { numero: 'SOL-2026-0990' });
  const doCaso = fatura(a, { tipo: 'Orçamento', caso: casoId, etapa: 'Vence em breve', vence: '2026-12-14' });
  assert.equal((await a.post('/api/faturas/lembrete', { id: doCaso, passo: 'D-3' }, { usuario: FINANCEIRO })).status, 409, 'hoje vale o D0');
  assert.equal((await a.post('/api/faturas/lembrete', { id: doCaso, passo: 'D0' }, { usuario: FINANCEIRO })).status, 200);
  assert.deepEqual(a.db.all('SELECT tipo, titulo FROM eventos WHERE caso_id = ?', casoId), [{ tipo: 'parceira', titulo: 'Lembrete de cobrança D0 enviado (envio manual)' }]);

  // fatura paga, parcela de acordo e fatura que não existe
  const paga = fatura(a, { etapa: 'Paga', vence: '2026-12-11', pago: '2026-12-11' });
  const parcela = fatura(a, { empresa: null, tipo: 'Parcela de acordo', etapa: 'Vencida', vence: '2026-12-11', titulo: 'Parcela 2/6' });
  const fechado = foto(a);
  for (const alvo of [paga, parcela]) assert.equal((await a.post('/api/faturas/lembrete', { id: alvo, passo: 'D+3' }, { usuario: FINANCEIRO })).status, 409);
  assert.equal((await a.post('/api/faturas/lembrete', { id: 99999, passo: 'D+3' }, { usuario: FINANCEIRO })).status, 404);
  assert.equal(foto(a), fechado);
});

test('lembrete: se o histórico falhar, a marca vale e a resposta avisa', async (t) => {
  const a = await cena(t);
  const id = fatura(a, { etapa: 'Vencida', vence: '2026-12-11', regua: ['D-3', 'D0'] });
  a.f.falhar('crm.timeline.comment.add', 1, 'erro');
  const { r, linhas } = await calado(() => a.post('/api/faturas/lembrete', { id, passo: 'D+3' }, { usuario: FINANCEIRO }));
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.avisos.length, 1);
  assert.equal(bruto(a, id)[dx('REGUA')].length, 3);
  assert.deepEqual(auditoriaDe(a, 'faturas.lembrete')[0].detalhe, { passo: 'D+3', semHistorico: true });
  assert.ok(linhas.some((l) => l.includes('faturas:')));
});

test('atualizar situação: cada fatura em aberto vai para a etapa que a data pede; o painel conta as desatualizadas', async (t) => {
  const a = await cena(t);
  const atrasada = fatura(a, { etapa: 'A vencer', vence: '2026-12-10' });
  const emBreve = fatura(a, { etapa: 'A vencer', vence: '2026-12-16' });
  const certa = fatura(a, { etapa: 'A vencer', vence: '2026-12-30' });
  assert.equal((await painel(a)).desatualizadas, 2);
  const r = await a.post('/api/faturas/sincronizar', {}, { usuario: FINANCEIRO });
  assert.deepEqual([r.status, r.corpo], [200, { ok: true, mudaram: 2 }]);
  assert.deepEqual([etapaDe(a, atrasada), etapaDe(a, emBreve), etapaDe(a, certa)], ['Vencida', 'Vence em breve', 'A vencer'].map((e) => a.f.etapa('Faturas', e)));
  assert.equal((await painel(a)).desatualizadas, 0);
  const depois = foto(a);
  assert.deepEqual((await a.post('/api/faturas/sincronizar', {}, { usuario: FINANCEIRO })).corpo, { ok: true, mudaram: 0 });
  assert.equal(foto(a), depois, 'rodar de novo não muda nada');
});

test('rotina faturas.etapas: só com a automação ligada em Parâmetros', async (t) => {
  const a = await cena(t);
  const id = fatura(a, { etapa: 'A vencer', vence: '2026-12-10' });
  const antes = foto(a);
  await a.rotina('faturas.etapas');
  assert.equal(etapaDe(a, id), a.f.etapa('Faturas', 'A vencer'), 'desligada: nada muda');
  assert.equal(foto(a), antes);
  a.db.run("INSERT INTO config (k, v) VALUES ('auto_faturas_etapa', 'true')");
  await a.rotina('faturas.etapas');
  assert.equal(etapaDe(a, id), a.f.etapa('Faturas', 'Vencida'));
  assert.deepEqual(auditoriaDe(a, 'faturas.sincronizarEtapas').map((l) => [l.quem_id, l.detalhe]), [['0', { mudaram: 1 }]]);
  const depois = foto(a);
  await a.rotina('faturas.etapas');
  assert.equal(foto(a), depois, 'idempotente: rodar de novo não grava nada nem audita');
  a.db.run("UPDATE config SET v = 'false' WHERE k = 'auto_faturas_etapa'");
  a.f.negocios.get(id).STAGE_ID = a.f.etapa('Faturas', 'A vencer');
  await a.rotina('faturas.etapas');
  assert.equal(etapaDe(a, id), a.f.etapa('Faturas', 'A vencer'), 'desligada de novo: para de agir');
});

test('nova fatura: a parceira escolhida tem de ser do cadastro de parceiras (lista fechada)', async (t) => {
  const a = await cena(t);
  const outra = a.f.empresa({ nome: 'Reclamada Qualquer S.A.', cnpj: '11444777000161', codigo: 'RQ', tipo: 'CUSTOMER' });
  fatura(a, { empresa: null, vence: '2026-12-28', titulo: 'Fatura antiga' });
  a.f.negocios.get([...a.f.negocios.keys()].pop()).COMPANY_ID = outra;   // empresa que só aparece numa fatura antiga
  const antes = foto(a);
  for (const empresaId of [outra, 987654]) {
    const r = await a.post('/api/faturas/nova', { tipo: 'outras', empresaId, titulo: 'Fatura avulsa', valor: 100, vence: '2026-12-20' }, { usuario: FINANCEIRO });
    assert.deepEqual([r.status, r.corpo.erro], [400, 'Parceira: escolha uma parceira do cadastro.'], String(empresaId));
  }
  assert.equal(foto(a), antes);
  const op = (await painel(a)).opcoes.parceiras;
  assert.deepEqual([op.find((p) => p.id === outra).parceira, op.find((p) => p.id === a.empresas[RM]).parceira], [false, true], 'o filtro mostra a empresa; a fatura nova, só as parceiras');
});

test('modo de exemplo: o financeiro vê a régua com lembretes do dia; a coordenadora administrativa só lê; nada vai ao Bitrix24 de verdade', async (t) => {
  const Demo = require('../demo');
  const guardado = {};
  const a = await cena(t, { demo: { criar: async (o) => Object.assign(guardado, await Demo.criar({ ...o, extensoes: ['faturas'] })) } });
  const real = foto(a);
  const c = await painel(a, '', { usuario: DIRETOR, demo: true, persona: FINANCEIRO });
  assert.equal(c.pode.editar, true);
  assert.ok(c.faturas.length >= 20 && c.faturas.every((f) => f.tipo !== 'acordo'));
  assert.deepEqual(c.lembretes.map((l) => l.passo).sort(), ['D+3', 'D0']);
  assert.ok(c.separacao.terceiros.parcelas >= 1 && c.separacao.honorarios > 0);
  assert.equal(c.desatualizadas, 0, 'as faturas do exemplo já estão na etapa que a data pede');
  assert.equal((await painel(a, '', { usuario: DIRETOR, demo: true, persona: COORD_ADM })).pode.editar, false);
  assert.equal((await a.get('/api/faturas/painel', { usuario: DIRETOR, demo: true, persona: ADVOGADO })).status, 403);
  const l = c.lembretes.find((x) => x.passo === 'D+3');
  const r = await a.post('/api/faturas/lembrete', { id: l.id, passo: 'D+3' }, { usuario: DIRETOR, demo: true, persona: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(guardado.f.negocios.get(l.id)[dx('REGUA')].length, 3, 'a marca vai para o Bitrix24 do exemplo');
  assert.equal(foto(a), real, 'o Bitrix24 de verdade não é tocado');
});

test('modo real sem faturas: painel vazio, sem erro, e a geração diz que não há parceira a faturar', async (t) => {
  const a = await cena(t);
  const c = await painel(a);
  assert.equal(c.vazio, true);
  assert.deepEqual([c.faturas, c.lembretes, c.indicadores.emitidas, c.geracao.pendentes, c.foraDaTabela], [[], [], 0, 0, 0]);
  assert.deepEqual(c.separacao, { mes: '2026-12', escritorio: { recebido: 0, emAberto: 0 }, honorarios: 0, terceiros: { emConta: 0, parcelas: 0, repassado: 0 } });
  const p = await a.get('/api/faturas/previa', { usuario: FINANCEIRO });
  assert.deepEqual(p.corpo.itens.map((i) => i.situacao), ['sem_cadastro', 'sem_cadastro']);
});

// ---------- revisão: acesso em tabela, entrada hostil, leitura com teto, casos só da tela e Bitrix24 fora do ar ----------

// Cada rota com cada um dos seis perfis, sem perfil e sem identidade. Corpo vazio nos POSTs: quem passa da regra de acesso
// recebe a recusa da entrada (400) — e nada é gravado; só "Atualizar situação", que não pede nada, roda (e não muda nada aqui).
test('acesso em tabela: cada rota × os seis perfis, sem perfil e sem identidade', async (t) => {
  const a = await cena(t);
  fatura(a, { vence: '2026-12-28' });
  const PERFIS = { [DIRETOR]: 'diretor', [COORD_TEC]: 'coord_tecnico', [COORD_ADM]: 'coord_adm', [FINANCEIRO]: 'financeiro', [ADVOGADO]: 'advogado', [COMERCIAL]: 'comercial' };
  const tudo = [DIRETOR, FINANCEIRO];
  const esperado = {
    'GET /api/faturas/painel': [[DIRETOR, COORD_ADM, FINANCEIRO], 200], 'GET /api/faturas/previa': [tudo, 200],
    'POST /api/faturas/gerar': [tudo, 400], 'POST /api/faturas/nova': [tudo, 400], 'POST /api/faturas/receber': [tudo, 400],
    'POST /api/faturas/cancelar': [tudo, 400], 'POST /api/faturas/desfazer': [tudo, 400], 'POST /api/faturas/lembrete': [tudo, 400], 'POST /api/faturas/sincronizar': [tudo, 200],
  };
  assert.deepEqual(Object.keys(esperado).sort(), a.app.rotas.filter((r) => r.caminho.startsWith('/api/faturas/')).map((r) => `${r.metodo} ${r.caminho}`).sort(), 'a tabela cobre todas as rotas');
  const antes = foto(a);
  for (const [rota, [quem, ok]] of Object.entries(esperado)) {
    const [metodo, caminho] = rota.split(' ');
    const pedir = (usuario) => (metodo === 'GET' ? a.get(caminho, { usuario }) : a.post(caminho, {}, { usuario }));
    for (const usuario of Object.keys(PERFIS).map(Number)) {
      assert.equal((await pedir(usuario)).status, quem.includes(usuario) ? ok : 403, `${rota} como ${PERFIS[usuario]}`);
    }
    assert.equal((await pedir(SEM_PERFIL)).status, 403, `${rota} sem perfil`);
    assert.equal((await pedir(null)).status, 401, `${rota} sem identidade do Gateway`);
  }
  assert.equal(foto(a), antes, 'nenhuma dessas tentativas grava nada');
  // diretoria vendo como outro perfil: vale o perfil que ela escolheu
  assert.equal((await a.get('/api/faturas/painel', { usuario: DIRETOR, como: 'advogado' })).status, 403);
  assert.equal((await a.get('/api/faturas/painel', { usuario: DIRETOR, como: 'coord_adm' })).corpo.pode.editar, false);
  assert.equal((await a.post('/api/faturas/sincronizar', {}, { usuario: DIRETOR, como: 'coord_adm' })).status, 403);
});

test('GET não grava: painel com cada filtro e a prévia de cada competência só leem', async (t) => {
  const a = await cena(t);
  fatura(a, { etapa: 'A vencer', vence: '2026-12-10' });                   // etapa atrasada em relação ao dia: o GET não a corrige
  parceira(a, 'Alfa Revisões', { pacote: 4000, diaVenc: 28 });
  const antes = foto(a);
  for (const q of ['', 'situacao=vencidas', 'situacao=canceladas', 'tipo=pacote', `empresa=${a.empresas[RM]}`, 'mes=2026-12']) await painel(a, q);
  for (const comp of ['2026-12', '2027-01']) assert.equal((await a.get(`/api/faturas/previa?competencia=${comp}`, { usuario: FINANCEIRO })).status, 200);
  assert.equal(foto(a), antes);
  assert.equal(escritas(a), 0, 'nenhum add/update/delete no Bitrix24');
});

test('entrada hostil: tipos trocados, __proto__, listas, datas impossíveis e textos gigantes → 400, sem gravar', async (t) => {
  const a = await cena(t);
  const id = fatura(a, { vence: '2026-12-11', etapa: 'Vencida', regua: ['D-3', 'D0'] });
  for (const q of ['situacao=__proto__', 'situacao=constructor', 'tipo=toString', 'tipo=acordo', 'empresa=1e3', 'empresa=0x10', 'empresa=99999999999999999', 'mes=2026-00', 'mes=1999-12', 'mes=2026-12-01', 'mes=2026-1']) {
    assert.equal((await a.get(`/api/faturas/painel?${q}`, { usuario: FINANCEIRO })).status, 400, q);
  }
  for (const c of ['__proto__', '2026-12-01', '2026-13']) assert.equal((await a.get(`/api/faturas/previa?competencia=${c}`, { usuario: FINANCEIRO })).status, 400, c);
  const antes = foto(a);
  const nova = { tipo: 'outras', empresaId: a.empresas[RM], titulo: 'Fatura avulsa', valor: 100, vence: '2026-12-20' };
  const ruins = [
    ['/api/faturas/gerar', { competencia: ['2026-12'], empresas: [a.empresas[RM]] }], ['/api/faturas/gerar', { competencia: { m: '2026-12' }, empresas: [a.empresas[RM]] }],
    ['/api/faturas/gerar', { competencia: '2026-12', empresas: [{ id: a.empresas[RM] }] }], ['/api/faturas/gerar', { competencia: '2026-12', empresas: [-1] }],
    ['/api/faturas/gerar', { competencia: '2026-12', empresas: ['1e3'] }], ['/api/faturas/gerar', { competencia: '2026-12', empresas: Array.from({ length: 201 }, (_, i) => i + 1) }],
    ['/api/faturas/gerar', { competencia: '2026-12', empresas: { 0: a.empresas[RM], length: 1 } }],
    ['/api/faturas/nova', { ...nova, tipo: ['outras'] }], ['/api/faturas/nova', { ...nova, tipo: '__proto__' }], ['/api/faturas/nova', { ...nova, tipo: 'constructor' }],
    ['/api/faturas/nova', { ...nova, empresaId: [a.empresas[RM]] }], ['/api/faturas/nova', { ...nova, empresaId: { id: 1 } }], ['/api/faturas/nova', { ...nova, empresaId: -2 }],
    ['/api/faturas/nova', { ...nova, titulo: 'x'.repeat(201) }], ['/api/faturas/nova', { ...nova, titulo: ['Fatura avulsa'] }], ['/api/faturas/nova', { ...nova, titulo: '​​​​' }],
    ['/api/faturas/nova', { ...nova, vence: '2026-12-32' }], ['/api/faturas/nova', { ...nova, vence: '2027-02-29' }], ['/api/faturas/nova', { ...nova, vence: ['2026-12-20'] }],
    ['/api/faturas/nova', { ...nova, vence: 20261220 }], ['/api/faturas/nova', { ...nova, vence: '20/12/2026' }], ['/api/faturas/nova', { ...nova, competencia: '2026-1' }],
    ['/api/faturas/nova', { ...nova, valor: [100] }], ['/api/faturas/nova', { ...nova, valor: { v: 100 } }], ['/api/faturas/nova', { ...nova, valor: '1'.repeat(400) }],
    ['/api/faturas/nova', { ...nova, tipo: 'orcamento', caso: ['SOL-2026-0981'] }], ['/api/faturas/nova', { ...nova, tipo: 'orcamento', caso: 'SOL-2026-0981; DROP TABLE' }],
    ['/api/faturas/receber', { id: [id] }], ['/api/faturas/receber', { id: { id } }], ['/api/faturas/receber', { id: `${id} OR 1=1` }], ['/api/faturas/receber', { id: true }],
    ['/api/faturas/receber', { id, pagoEm: '2026-02-30' }], ['/api/faturas/receber', { id, pagoEm: ['2026-12-10'] }], ['/api/faturas/receber', { id, valorPago: { v: 1 } }],
    ['/api/faturas/cancelar', { id, motivo: 'x'.repeat(1001) }], ['/api/faturas/cancelar', { id, motivo: ['Lançada em duplicidade.'] }],
    ['/api/faturas/cancelar', { id, motivo: { texto: 'Lançada em duplicidade.' } }], ['/api/faturas/cancelar', { id, motivo: ' ​‮​ '.repeat(5) }],
    ['/api/faturas/lembrete', { id, passo: ['D+3'] }], ['/api/faturas/lembrete', { id, passo: '__proto__' }], ['/api/faturas/lembrete', { id: -5, passo: 'D+3' }],
    ['/api/faturas/lembrete', { id: 1e20, passo: 'D+3' }],
  ];
  for (const [caminho, corpo] of ruins) {
    const r = await a.post(caminho, corpo, { usuario: FINANCEIRO });
    assert.equal(r.status, 400, `${caminho} ${JSON.stringify(corpo).slice(0, 120)} → ${r.status} ${JSON.stringify(r.corpo)}`);
    assert.ok(typeof r.corpo.erro === 'string' && r.corpo.erro.length < 200, 'a recusa vem com uma mensagem curta para a pessoa');
  }
  // "__proto__" no corpo é descartado pelo núcleo: o resto do pedido é conferido como sempre
  const proto = await a.post('/api/faturas/receber', `{"__proto__": {"id": ${id}}, "pagoEm": "2026-12-12"}`, { usuario: FINANCEIRO });
  assert.deepEqual([proto.status, proto.corpo.erro], [400, 'Fatura: identificador inválido.']);
  assert.equal(foto(a), antes, 'nada foi gravado');
});

test('leitura com teto: abertas e encerradas lidas à parte; passou do teto → aviso, e a vencida antiga continua na régua', async (t) => {
  const a = await cena(t);
  // as mais antigas do funil: uma vencida que nunca foi paga e uma paga hoje (as duas ficariam de fora de uma leitura única)
  const antiga = fatura(a, { etapa: 'Vencida', vence: '2026-12-01', valor: 1000, titulo: 'Pacote mensal · antigo', regua: ['D-3', 'D0', 'D+3'] });
  const pagaHoje = fatura(a, { etapa: 'Paga', vence: '2024-03-10', compet: '2024-03', valor: 700, pago: '2026-12-14', titulo: 'Pacote mensal · atrasado de 2024' });
  const n = await painel(a);
  assert.deepEqual([n.cortado, n.corte], [{ abertas: false, encerradas: false }, 3000], 'sem corte: nada a avisar');
  for (let i = 0; i < 3001; i++) {
    a.f.novo('Faturas', i % 10 ? 'Paga' : 'Cancelada', { TITLE: `Histórico ${i}`, COMPANY_ID: a.empresas[RM], OPPORTUNITY: 100, CURRENCY_ID: 'BRL', FATTIPO: 'Pacote mensal', COMPET: '2025-01', VENCE: '2025-01-10', ...(i % 10 ? { PAGOEM: '2025-01-10', VLPAGO: 100 } : {}) });
  }
  const { r: c, linhas } = await calado(() => painel(a));
  assert.deepEqual(c.cortado, { abertas: false, encerradas: true }, 'as encerradas passaram do teto: a tela avisa');
  assert.equal(c.corte, 3000);
  const v = c.faturas.find((f) => f.id === antiga);
  assert.ok(v && v.situacao === 'vencida' && v.regua.devido === 'D+10', 'a vencida mais antiga do funil continua na tabela e na régua');
  assert.ok(c.lembretes.some((l) => l.id === antiga));
  assert.equal(c.separacao.escritorio.recebido, 700, 'a paga hoje, cortada da leitura das encerradas, entra na soma do mês pela data');
  assert.ok(c.indicadores.pagas <= 3001 && c.indicadores.vencidas === 1);
  assert.ok(linhas.every((l) => !/faturas:/.test(l)), 'o módulo não escreve erro no console');
});

test('casos: só os das faturas que vão para a tela, em lote — o histórico de pagas não vira pedido ao Bitrix24', async (t) => {
  const a = await cena(t);
  const casosDe = (quantos, base, etapa, vence) => Array.from({ length: quantos }, (_, i) => {
    const casoId = caso(a, { numero: `SOL-2026-${String(base + i).padStart(4, '0')}`, cliente: `Cliente ${base + i} Souza` });
    fatura(a, { tipo: 'Orçamento', caso: casoId, etapa, vence, pago: etapa === 'Paga' ? '2026-11-20' : undefined, titulo: `Orçamento ${base + i}` });
    return casoId;
  });
  const vencidos = casosDe(2, 2000, 'Vencida', '2026-12-05');
  casosDe(20, 3000, 'Paga', '2026-11-15');                       // 22 e depois 42 faturas: uma página do Bitrix24 nos dois
  const lidos = () => {
    const ids = new Set();
    for (const ch of a.f.comandos()) {                              // com as leituras que saíram juntas num batch
      const f = ch.params && ch.params.filter;
      if (ch.metodo === 'crm.deal.list' && f && Array.isArray(f.ID) && [IDS.funis['Indicações'], IDS.funis.Trabalhista].includes(Number(f.CATEGORY_ID))) for (const x of f.ID) ids.add(Number(x));
    }
    return ids;
  };
  await painel(a, 'situacao=vencidas');                          // o dicionário fica em memória
  a.f.chamadas.length = 0;
  const c = await painel(a, 'situacao=vencidas');
  assert.deepEqual([...lidos()].sort(), [...vencidos].sort(), 'só os casos das vencidas (a tabela e a régua) são lidos');
  assert.ok(c.faturas.every((f) => /^SOL-2026-20\d\d$/.test(f.numeroCaso) && f.cliente), 'e as linhas da tabela saem com o número do caso e o cliente');
  const antes = a.f.chamadas.length;
  await painel(a, 'situacao=vencidas');
  const pedidos = a.f.chamadas.length - antes;
  casosDe(20, 4000, 'Paga', '2026-11-15');
  a.f.chamadas.length = 0;
  await painel(a, 'situacao=vencidas');
  assert.equal(a.f.chamadas.length, pedidos, 'o dobro de faturas pagas com caso não muda o número de pedidos');
});

test('lembretes do dia: a linha inteira vem no painel, mesmo com a fatura fora da tabela filtrada', async (t) => {
  const a = await cena(t);
  const id = fatura(a, { etapa: 'Vencida', vence: '2026-12-11', regua: ['D-3', 'D0'] });
  const c = await painel(a, 'situacao=pagas');
  assert.deepEqual(c.faturas, [], 'a tabela filtrada não tem a vencida');
  const l = c.lembretes.find((x) => x.id === id);
  assert.ok(l && l.passo === 'D+3' && l.mensagem && l.mensagem.texto && l.contato && l.regua && l.titulo, 'o lembrete traz o texto, o contato e a régua para abrir e marcar');
});

test('Bitrix24 fora do ar: o painel responde 502 com mensagem clara; na geração, a parceira que falhou é listada e as outras saem', async (t) => {
  const a = await cena(t);
  const alfa = parceira(a, 'Alfa Revisões', { pacote: 4000, diaVenc: 28 }), beta = parceira(a, 'Beta Crédito', { pacote: 3000, diaVenc: 28 });
  a.f.falhar('crm.deal.list', 1);
  const { r } = await calado(() => a.get('/api/faturas/painel', { usuario: FINANCEIRO }));
  assert.equal(r.status, 502);
  assert.match(r.corpo.erro, /Bitrix24 não respondeu/);
  assert.ok(!/UF_CRM|crm\.deal|stack|at /.test(JSON.stringify(r.corpo)), 'sem detalhe interno na resposta');

  const antes = doFunil(a).length;
  a.f.falhar('crm.deal.add', 1);                                 // a primeira gravação (Alfa, pela ordem do nome) falha
  const { r: g } = await calado(() => a.post('/api/faturas/gerar', { competencia: '2026-12', empresas: [alfa, beta] }, { usuario: FINANCEIRO }));
  assert.equal(g.status, 200, JSON.stringify(g.corpo));
  assert.deepEqual([g.corpo.criadas.map((x) => x.empresaId), g.corpo.falhas.map((x) => x.empresaId)], [[beta], [alfa]]);
  assert.match(g.corpo.falhas[0].mensagem, /Bitrix24/);
  assert.equal(doFunil(a).length, antes + 1, 'só a fatura que deu certo existe');
  assert.deepEqual(auditoriaDe(a, 'faturas.gerar').map((l) => [l.detalhe.criadas.length, l.detalhe.falhas]), [[1, 1]]);
  const de2 = await a.post('/api/faturas/gerar', { competencia: '2026-12', empresas: [alfa, beta] }, { usuario: FINANCEIRO });
  assert.deepEqual([de2.corpo.criadas.map((x) => x.empresaId), de2.corpo.puladas.map((x) => x.empresaId)], [[alfa], [beta]], 'de novo: gera a que faltou, sem repetir a outra');
  assert.equal(doFunil(a).length, antes + 2);

  // recebimento com o Bitrix24 fora do ar: nada muda e nada vai para a auditoria
  const id = fatura(a, { etapa: 'Vencida', vence: '2026-12-10' });
  const eventos = a.db.get('SELECT COUNT(*) AS n FROM eventos').n;
  a.f.falhar('crm.deal.update', 1);
  const { r: rec } = await calado(() => a.post('/api/faturas/receber', { id, pagoEm: '2026-12-12' }, { usuario: FINANCEIRO }));
  assert.equal(rec.status, 502);
  assert.match(rec.corpo.erro, /Bitrix24 não respondeu/);
  assert.deepEqual([etapaDe(a, id), bruto(a, id)[dx('PAGOEM')] || ''], [a.f.etapa('Faturas', 'Vencida'), '']);
  assert.deepEqual([auditoriaDe(a, 'faturas.receber').length, a.db.get('SELECT COUNT(*) AS n FROM eventos').n], [0, eventos]);
});

// O dia do escritório é o de Brasília (UTC-3): às 23h30 de 14/12 o relógio UTC já está em 15/12. Vencimento, régua, data do
// recebimento, mês da separação de valores e competências da geração seguem o dia de Brasília, não o UTC.
test('virada do dia em Brasília: situação, régua, recebimento, separação do mês e competências da geração', async (t) => {
  let agora = '2026-12-15T02:30:00.000Z';                       // 14/12, 23h30 em Brasília
  const a = await cena(t, { relogio: () => new Date(agora) });
  const hoje = fatura(a, { etapa: 'Vence em breve', vence: '2026-12-14', titulo: 'Pacote mensal · dezembro de 2026' });
  const sexta = fatura(a, { etapa: 'Vence em breve', vence: '2026-12-17' });
  let c = await painel(a);
  const de = (id) => c.faturas.find((f) => f.id === id);
  assert.deepEqual([c.hoje, c.mesAtual], ['2026-12-14', '2026-12']);
  assert.deepEqual([de(hoje).situacao, de(hoje).atraso, de(hoje).regua.devido, de(sexta).regua.devido], ['vence_em_breve', 0, 'D0', 'D-3']);
  const antes = foto(a);
  const amanha = await a.post('/api/faturas/receber', { id: hoje, pagoEm: '2026-12-15' }, { usuario: FINANCEIRO });
  assert.deepEqual([amanha.status, amanha.corpo.erro], [400, 'Pago em: a data ainda não chegou.'], 'em Brasília ainda é 14/12');
  assert.equal(foto(a), antes);
  const d0 = await a.post('/api/faturas/lembrete', { id: hoje, passo: 'D0' }, { usuario: FINANCEIRO });
  assert.equal(d0.status, 200, JSON.stringify(d0.corpo));
  assert.deepEqual(bruto(a, hoje)[dx('REGUA')], ['D0 · 2026-12-15T02:30:00.000Z · Setor financeiro']);

  agora = '2026-12-15T03:00:00.000Z';                           // 15/12, 0h em Brasília
  c = await painel(a);
  assert.equal(c.hoje, '2026-12-15');
  assert.deepEqual([de(hoje).situacao, de(hoje).atraso, de(hoje).regua.devido, de(hoje).regua.proximo], ['vencida', 1, '', { passo: 'D+3', dia: '2026-12-17' }]);
  assert.equal(de(sexta).regua.devido, 'D-3', 'o D-3 não marcado continua o da vez até o D0');
  assert.equal(c.desatualizadas, 1, 'a de ontem ficou na etapa "Vence em breve"');
  const pago = await a.post('/api/faturas/receber', { id: hoje, pagoEm: '2026-12-15' }, { usuario: FINANCEIRO });
  assert.equal(pago.status, 200, JSON.stringify(pago.corpo));
  assert.equal(String(bruto(a, hoje)[dx('PAGOEM')]).slice(0, 10), '2026-12-15');

  // virada do mês: às 23h30 de 31/12 o mês ainda é dezembro (separação de valores e competências da geração)
  agora = '2027-01-01T02:30:00.000Z';
  c = await painel(a);
  assert.deepEqual([c.hoje, c.separacao.mes], ['2026-12-31', '2026-12']);
  assert.equal(c.separacao.escritorio.recebido, 2500, 'o recebido de 15/12 conta em dezembro');
  let p = (await a.get('/api/faturas/previa', { usuario: FINANCEIRO })).corpo;
  assert.deepEqual([p.competencia, p.competencias], ['2026-12', ['2026-12', '2027-01']]);
  agora = '2027-01-01T03:00:00.000Z';
  c = await painel(a);
  assert.deepEqual([c.hoje, c.separacao.mes, c.separacao.escritorio.recebido], ['2027-01-01', '2027-01', 0]);
  p = (await a.get('/api/faturas/previa', { usuario: FINANCEIRO })).corpo;
  assert.deepEqual([p.competencia, p.competencias], ['2027-01', ['2027-01', '2027-02']]);
  const fora = foto(a);
  const velha = await a.post('/api/faturas/gerar', { competencia: '2026-12', empresas: [a.empresas[RM]] }, { usuario: FINANCEIRO });
  assert.equal(velha.status, 400, 'dezembro saiu da lista de competências da geração');
  assert.equal(foto(a), fora);
});

test('clique duplo: dois "Marquei como enviado", dois recebimentos ou dois cancelamentos ao mesmo tempo gravam uma vez só', async (t) => {
  const a = await cena(t);
  const id = fatura(a, { etapa: 'Vencida', vence: '2026-12-11', regua: ['D-3', 'D0'] });
  const lembretes = await Promise.all([1, 2].map(() => a.post('/api/faturas/lembrete', { id, passo: 'D+3' }, { usuario: FINANCEIRO })));
  assert.deepEqual(lembretes.map((r) => r.status).sort(), [200, 409]);
  assert.deepEqual(bruto(a, id)[dx('REGUA')], ['D-3', 'D0', `D+3 · ${AGORA} · Setor financeiro`]);
  assert.equal(auditoriaDe(a, 'faturas.lembrete').length, 1);
  const recebimentos = await Promise.all([1, 2].map(() => a.post('/api/faturas/receber', { id, pagoEm: '2026-12-14' }, { usuario: FINANCEIRO })));
  assert.deepEqual(recebimentos.map((r) => r.status).sort(), [200, 409]);
  assert.equal(auditoriaDe(a, 'faturas.receber').length, 1);
  const outra = fatura(a, { vence: '2026-12-28' });
  const cancelamentos = await Promise.all([1, 2].map(() => a.post('/api/faturas/cancelar', { id: outra, motivo: 'Lançada em duplicidade.' }, { usuario: FINANCEIRO })));
  assert.deepEqual(cancelamentos.map((r) => r.status).sort(), [200, 409]);
  assert.equal(auditoriaDe(a, 'faturas.cancelar').length, 1);
});

// ---------- valor a menor, desfazer, orçamentos sem fatura e selo ----------
const valorDe = (a, id, c) => Number(String(bruto(a, id)[c === 'OPPORTUNITY' ? c : dx(c)] || 0).split('|')[0]);
const receber = (a, corpo) => a.post('/api/faturas/receber', corpo, { usuario: FINANCEIRO });

test('receber a menor sem escolher é 409 com o valor que falta e nada é gravado; escolha incompleta é 400', async (t) => {
  const a = await cena(t), id = fatura(a, { valor: 2500, vence: '2026-12-10', etapa: 'Vencida' });
  const antes = foto(a), corpo = { id, pagoEm: '2026-12-11', valorPago: '1.999,99' };
  const r = await receber(a, corpo);
  assert.equal(r.status, 409);
  assert.match(r.corpo.erro, /^Falta R\$\s500,01 para o valor da fatura \(R\$\s2\.500,00\)/);
  for (const ruim of [{ restante: 'outra' }, { restante: ['nova'] }, { restante: 'nova' }, { restante: 'nova', venceRestante: '2020-01-10' }, { restante: 'nova', venceRestante: '2027-02-30' }, { restante: 'desconto' }, { restante: 'desconto', motivo: 'curto' }]) {
    assert.equal((await receber(a, { ...corpo, ...ruim })).status, 400, JSON.stringify(ruim));
  }
  assert.equal(foto(a), antes);
});

test('restante em nova fatura: divide o valor, clique dobrado não duplica, e desfazer junta de novo', async (t) => {
  const a = await cena(t), casoId = caso(a), id = fatura(a, { tipo: 'Orçamento', caso: casoId, valor: 2500.1, vence: '2026-12-10', etapa: 'Vencida', compet: '2026-12' });
  const n = doFunil(a).length, corpo = { id, pagoEm: '2026-12-11', valorPago: '1.000,05', restante: 'nova', venceRestante: '2027-01-20' };
  const dois = await Promise.all([receber(a, corpo), receber(a, corpo)]);
  assert.deepEqual(dois.map((r) => r.status).sort(), [200, 409]);
  assert.equal(doFunil(a).length, n + 1, 'uma fatura nova só');
  const nova = Number(doFunil(a)[doFunil(a).length - 1].ID), d = bruto(a, nova);
  assert.deepEqual([valorDe(a, id, 'OPPORTUNITY'), valorDe(a, id, 'VLPAGO'), valorDe(a, nova, 'OPPORTUNITY')], [1000.05, 1000.05, 1500.05]);
  assert.deepEqual([d.COMPANY_ID, d[dx('CASO')], d[dx('FATTIPO')], d[dx('COMPET')], String(d[dx('VENCE')]).slice(0, 10)], [bruto(a, id).COMPANY_ID, String(casoId), bruto(a, id)[dx('FATTIPO')], '2026-12', '2027-01-20']);
  assert.equal(etapaDe(a, id), a.f.etapa('Faturas', 'Paga'));
  const desfazer = (x) => a.post('/api/faturas/desfazer', { id: x, motivo: 'Registrado na fatura errada.' }, { usuario: DIRETOR });
  // com o restante já recebido, recusa; desfeito o do restante, vale
  assert.equal((await receber(a, { id: nova, pagoEm: '2026-12-11' })).status, 200);
  const r = await desfazer(id);
  assert.equal(r.status, 409);
  assert.match(r.corpo.erro, new RegExp(`nº ${nova}\\) já foi recebido`));
  assert.equal((await desfazer(nova)).status, 200);
  const ok = await desfazer(id);
  assert.deepEqual([ok.status, ok.corpo.etapa, ok.corpo.novaCancelada, ok.corpo.avisos], [200, 'Vencida', nova, []]);
  assert.deepEqual([valorDe(a, id, 'OPPORTUNITY'), bruto(a, id)[dx('PAGOEM')] || '', valorDe(a, id, 'VLPAGO')], [2500.1, '', 0]);
  assert.equal(etapaDe(a, nova), a.f.etapa('Faturas', 'Cancelada'));
  assert.equal((await desfazer(id)).status, 409, 'já em aberto');
  // recebida por inteiro depois: o vínculo antigo não vale mais
  assert.equal((await receber(a, { id, pagoEm: '2026-12-12' })).status, 200);
  assert.equal((await desfazer(id)).corpo.novaCancelada, 0);
});

test('restante como desconto: quita, guarda o motivo e não cria fatura; fatura sem caso guarda na linha do tempo', async (t) => {
  const a = await cena(t), id = fatura(a, { valor: 2500, vence: '2026-12-28' }), n = doFunil(a).length;
  const r = await receber(a, { id, pagoEm: '2026-12-11', valorPago: '2.400,00', restante: 'desconto', motivo: 'Combinado com a diretoria.' });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(doFunil(a).length, n);
  assert.equal(valorDe(a, id, 'OPPORTUNITY'), 2500);
  assert.match(comentariosDe(a, id).join('\n'), /desconto de R\$\s100,00\. Motivo: Combinado com a diretoria\./);
  assert.equal(auditoriaDe(a, 'faturas.receber')[0].detalhe.desconto, 100);
  assert.equal((await a.post('/api/faturas/desfazer', { id, motivo: 'Registrado por engano.' }, { usuario: FINANCEIRO })).corpo.etapa, 'A vencer');
});

test('restante: se o recebimento falha no Bitrix24, a fatura nova é cancelada e a original fica como estava', async (t) => {
  const a = await cena(t), id = fatura(a, { valor: 2500, vence: '2026-12-28' }), n = doFunil(a).length;
  a.f.falhar('crm.deal.update');
  const { r } = await calado(() => receber(a, { id, pagoEm: '2026-12-11', valorPago: '1.000,00', restante: 'nova', venceRestante: '2027-01-20' }));
  assert.equal(r.status, 502);
  const criadas = doFunil(a).slice(n);
  assert.deepEqual(criadas.map((d) => d.STAGE_ID), [a.f.etapa('Faturas', 'Cancelada')]);
  assert.deepEqual([etapaDe(a, id), valorDe(a, id, 'OPPORTUNITY')], [a.f.etapa('Faturas', 'A vencer'), 2500]);
});

test('orçamentos aprovados sem fatura: só os aprovados e vivos, sem fatura de orçamento; o botão dobrado cria uma só', async (t) => {
  const a = await cena(t);
  const orc = (numero, etapa, sit, valor) => { const id = caso(a, { numero, etapa }); Object.assign(bruto(a, id), { [dx('ORCSIT')]: String(a.f.lista('ORCSIT', sit)), [dx('ORCVALOR')]: `${valor}|BRL` }); return id; };
  const falta = orc('SOL-2026-0001', 'Protocolada · processo ativo', 'Aprovado', 3200.5), cancelada = orc('SOL-2026-0002', 'Aguardando distribuição', 'Aprovado', 1000);
  const com = orc('SOL-2026-0003', 'Aguardando distribuição', 'Aprovado', 900);
  orc('SOL-2026-0004', 'Encerrada sem êxito', 'Aprovado', 800); orc('SOL-2026-0005', 'Orçamento para aprovar', 'Enviado', 700);
  fatura(a, { tipo: 'Orçamento', caso: com }); fatura(a, { tipo: 'Orçamento', caso: cancelada, etapa: 'Cancelada' }); fatura(a, { tipo: '', caso: falta });
  const o = (await painel(a)).orcamentosSemFatura;
  assert.deepEqual([o.total, o.valor, o.itens.map((x) => x.casoId).sort()], [2, 4200.5, [falta, cancelada].sort()]);
  const x = o.itens.find((i) => i.casoId === falta);
  assert.deepEqual([x.numero, x.empresaId, x.valor], ['SOL-2026-0001', a.empresas[RM], 3200.5]);
  const nova = () => a.post('/api/faturas/nova', { tipo: 'orcamento', caso: x.numero, empresaId: x.empresaId, titulo: 'Orçamento', valor: x.valor, vence: '2026-12-28' }, { usuario: FINANCEIRO });
  assert.deepEqual((await Promise.all([nova(), nova()])).map((r) => r.status).sort(), [200, 409]);
  assert.deepEqual((await painel(a)).orcamentosSemFatura.itens.map((i) => i.casoId), [cancelada]);
});

test('selo do menu: conta os lembretes de hoje, sem parcela de acordo, só para quem vê o módulo, e cai ao marcar como enviado', async (t) => {
  const a = await cena(t), selo = async (usuario) => (await a.get('/api/selos', { usuario })).corpo.faturas;
  const id = fatura(a, { vence: '2026-12-11', etapa: 'Vencida' });
  fatura(a, { vence: '2027-01-28' }); fatura(a, { vence: '2026-12-11', etapa: 'Vencida', tipo: 'Parcela de acordo' }); fatura(a, { vence: '2026-12-01', etapa: 'Paga', pago: '2026-12-01' });
  const p = await painel(a);
  assert.equal(p.lembretes.length, 1);
  assert.deepEqual([await selo(FINANCEIRO), await selo(DIRETOR), await selo(COORD_ADM)], [1, 1, 1]);
  assert.ok(!(await selo(COMERCIAL)), 'sem o módulo, nada');
  assert.equal((await a.post('/api/faturas/lembrete', { id, passo: p.lembretes[0].passo }, { usuario: FINANCEIRO })).status, 200);
  assert.equal(await selo(FINANCEIRO), 0);
});
