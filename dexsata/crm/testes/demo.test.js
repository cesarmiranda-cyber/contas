'use strict';
// Dados de exemplo (crm/demo.js): o conjunto nasce em qualquer dia do calendário, é completo (toda etapa de todo funil, todo
// estado de cada tabela), coerente (nada aponta para o que não existe, nada "já aconteceu" no futuro) e não quebra as telas:
// quando o domínio existe, cada negócio passa pelo mapeador do funil dele. Também: estados independentes entre duas criações,
// tempo de criação, extensão com defeito pulada e relatada, e o CRM de verdade abrindo o modo de exemplo com cada persona.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');
const ETAPAS = require('../../bitrix/etapas.json');
const CAMPOS = require('../../bitrix/campos.json');
const { cnjValido } = require('../dominio/base');
const Demo = require('../demo');
const { montar, USUARIOS } = require('./apoio');

// O domínio completo é escrito por outra equipe: os testes que dependem dele só rodam quando ele carrega.
let D = null;
try { D = require('../dominio'); } catch { D = null; }
const SEM_DOMINIO = D ? false : 'crm/dominio.js ainda não carrega';

const SEGUNDA = '2026-12-14T15:00:00.000Z';                 // segunda-feira, 12h em Brasília
// Relógios em que o exemplo tem de nascer inteiro: feriado, dia útil, fim de semana, virada de mês, 29 de fevereiro, madrugada.
const RELOGIOS = [
  ['1º de janeiro (feriado)', '2027-01-01T15:00:00.000Z'],
  ['uma segunda-feira', SEGUNDA],
  ['um sábado', '2026-12-19T15:00:00.000Z'],
  ['último dia do mês', '2027-03-31T23:30:00.000Z'],
  ['29 de fevereiro', '2028-02-29T15:00:00.000Z'],
  ['madrugada (00h20 em Brasília)', '2026-12-16T03:20:00.000Z'],
];
const FUNIS = Object.keys(IDS.funis), CASOS = ['Indicações', 'Trabalhista'];
const FUNIL_POR_ID = new Map(Object.entries(IDS.funis).map(([nome, id]) => [Number(id), nome]));
const ETAPA_POR_ID = new Map(FUNIS.flatMap((funil) => ETAPAS[funil].map((e) => [e.id, { funil, nome: e.nome, tipo: e.tipo }])));
const dx = (codigo) => `UF_CRM_DX_${codigo}`;
const ms = (v) => (v ? Date.parse(v) : NaN);
const diaDe = (v) => String(v || '').slice(0, 10);          // campo de data do Bitrix24: 'AAAA-MM-DDT03:00:00+03:00'
const dinheiro = (v) => parseFloat(String(v ?? '')) || 0;    // campo de dinheiro: '1234.5|BRL'
const entre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const FOLGA = 1500;                                          // o Bitrix24 guarda a hora sem os milésimos

// Uma criação só da base (sem as extensões dos módulos), para conferir o que é deste arquivo.
async function exemplo(t, quando = SEGUNDA, opcoes = {}) {
  const agora = new Date(quando);
  const r = await Demo.criar({ relogio: () => new Date(agora), extensoes: [], ...opcoes });
  if (t) t.after(() => r.db.fechar());
  const negocios = [...r.f.negocios.values()];
  const doFunil = (funil) => negocios.filter((d) => Number(d.CATEGORY_ID) === IDS.funis[funil]);
  const etapa = (d) => (ETAPA_POR_ID.get(d.STAGE_ID) || { funil: '', nome: '', tipo: '' });
  const naEtapa = (funil, nome) => doFunil(funil).filter((d) => etapa(d).nome === nome);
  const caso = (id) => { const d = r.f.negocios.get(Number(id)); return d && CASOS.includes(FUNIL_POR_ID.get(Number(d.CATEGORY_ID))) ? d : null; };
  const pastaDentro = (id, raiz) => {
    let p = r.f.pastas.get(Number(id));
    for (let i = 0; p && i < 12; i++) { if (Number(p.ID) === Number(raiz)) return true; p = r.f.pastas.get(Number(p.PARENT_ID)); }
    return false;
  };
  const arquivoDentro = (id, raiz) => { const a = r.f.arquivos.get(Number(id)); return !!a && !!Number(raiz) && pastaDentro(a.PARENT_ID, raiz); };
  return { ...r, agora, agoraMs: agora.getTime(), hoje: R.hojeBR(agora), negocios, doFunil, etapa, naEtapa, caso, pastaDentro, arquivoDentro };
}
const titulo = (d) => `${d.ID} "${d.TITLE}"`;

// ---------- contrato do módulo ----------
test('PERSONAS: os dez usuários da seção 8 do contrato, com os mesmos nomes e perfis do apoio dos testes', () => {
  assert.deepEqual(Demo.PERSONAS.map((p) => p.id), ['901', '902', '903', '904', '905', '906', '907', '908', '909', '910']);
  for (const p of Demo.PERSONAS) {
    const u = USUARIOS.find((x) => x.id === p.id);
    assert.deepEqual({ nome: p.nome, perfil: p.perfil }, { nome: u.nome, perfil: u.perfil }, p.id);
    assert.ok(R.INTERNOS.includes(p.perfil), `${p.id}: perfil interno`);
  }
  assert.equal(Demo.PERSONAS.filter((p) => p.perfil === 'advogado').length, 5);
  assert.ok(Object.isFrozen(Demo.PERSONAS) && Object.isFrozen(Demo.VITRINE), 'PERSONAS e VITRINE não podem ser mudadas por quem importa');
});

test('criar devolve { bx, db, f, personas, falhas } e as personas são usuários do Bitrix24 de mentira e colaboradores do CRM', async (t) => {
  const e = await exemplo(t);
  assert.deepEqual(Object.keys(e).filter((k) => ['bx', 'db', 'f', 'personas', 'falhas'].includes(k)).sort(), ['bx', 'db', 'f', 'falhas', 'personas']);
  assert.deepEqual(e.falhas, []);
  assert.deepEqual(e.personas, Demo.PERSONAS.map((p) => ({ ...p })));
  const usuarios = await e.bx.usuarios();
  for (const p of Demo.PERSONAS) {
    assert.equal((usuarios.find((u) => String(u.id) === p.id) || {}).nome, p.nome, `usuário ${p.id} no Bitrix24`);
    const c = e.db.get('SELECT nome, perfil, ativo FROM colaboradores WHERE bitrix_id = ?', p.id);
    assert.deepEqual({ ...c }, { nome: p.nome, perfil: p.perfil, ativo: 1 }, `colaborador ${p.id}`);
  }
  assert.equal(e.db.get('SELECT COUNT(*) n FROM colaboradores').n, Demo.PERSONAS.length);
});

// ---------- o conjunto nasce inteiro em qualquer dia ----------
for (const [nome, quando] of RELOGIOS) {
  test(`relógio em ${nome}: o exemplo nasce inteiro, com negócio em toda etapa de todo funil e nada marcado no futuro`, async (t) => {
    const e = await exemplo(t, quando);
    assert.deepEqual(e.falhas, []);
    // toda etapa de todo funil (pelo menos dois negócios; três em cada coluna do quadro trabalhista da página 17)
    for (const funil of FUNIS) {
      for (const etapa of ETAPAS[funil]) assert.ok(e.naEtapa(funil, etapa.nome).length >= 2, `${funil} · ${etapa.nome}: ${e.naEtapa(funil, etapa.nome).length} negócio(s)`);
    }
    for (const coluna of ['Novo lead', 'Em qualificação', 'Contrato enviado', 'Assinado · reunião', 'Documentos pendentes', 'Pasta com a advogada']) {
      assert.ok(e.naEtapa('Trabalhista', coluna).length >= 3, `quadro trabalhista · ${coluna}`);
    }
    for (const d of e.negocios) assert.equal(e.etapa(d).funil, FUNIL_POR_ID.get(Number(d.CATEGORY_ID)), `${titulo(d)}: etapa ${d.STAGE_ID} é do funil do negócio`);

    // o que "já aconteceu" não fica depois de agora — nem de madrugada, nem em feriado
    const JA = ['ENVEM', 'ACEITESEM', 'MSG1EM', 'ANUEM', 'ORCEM', 'DISTEM', 'ACEITEEM', 'PROTEM', 'FASEEM', 'CAPTEM', 'CONTENVEM', 'CONTASSEM', 'CIENCIAEM', 'RISCOEM', 'RESP1EM'];
    for (const d of e.negocios) {
      assert.ok(ms(d.DATE_CREATE) <= e.agoraMs + FOLGA, `${titulo(d)}: criado no futuro (${d.DATE_CREATE})`);
      for (const k of JA) assert.ok(!d[dx(k)] || ms(d[dx(k)]) <= e.agoraMs + FOLGA, `${titulo(d)}: ${k} no futuro (${d[dx(k)]})`);
      for (const k of ['ULTMOVEM', 'PUBEM', 'AREM', 'RECEBEM', 'REPEM']) assert.ok(!d[dx(k)] || diaDe(d[dx(k)]) <= e.hoje, `${titulo(d)}: ${k} no futuro (${d[dx(k)]})`);
    }
    for (const c of e.f.comentarios.values()) assert.ok(ms(c.CREATED) <= e.agoraMs + FOLGA, `comentário ${c.ID} no futuro (${c.CREATED})`);
    for (const a of e.f.arquivos.values()) assert.ok(ms(a.CREATE_TIME) <= e.agoraMs + FOLGA, `arquivo "${a.NAME}" no futuro (${a.CREATE_TIME})`);
    const passados = [['prazos', 'criado_em'], ['prazos', 'ciencia_em'], ['prazos', 'cumprido_em'], ['prazos', 'revisao_em'], ['eventos', 'quando'], ['consultas', 'criado_em'], ['consultas', 'fechado_em'],
      ['consulta_msgs', 'quando'], ['avisos', 'criado_em'], ['agenda', 'criado_em'], ['followups', 'criado_em'], ['followups', 'feito_em'], ['anexos', 'criado_em'],
      ['ia_conversas', 'aguarda_desde'], ['ia_conversas', 'assumida_em'], ['ia_conversas', 'atualizado_em'], ['ia_mensagens', 'quando']];
    for (const [tabela, coluna] of passados) {
      for (const l of e.db.all(`SELECT ${coluna} v FROM ${tabela} WHERE ${coluna} IS NOT NULL`)) {
        assert.ok(!Number.isNaN(ms(l.v)) && ms(l.v) <= e.agoraMs + FOLGA, `${tabela}.${coluna} inválido ou no futuro (${l.v})`);
      }
    }
    for (const l of e.db.all('SELECT data FROM tempos')) assert.ok(R.ehData(l.data) && l.data <= e.hoje, `tempos.data no futuro (${l.data})`);

    // faturas e despesas em aberto ficam na etapa que a data pede (a mesma regra da rotina do domínio, com aviso de 3 dias)
    for (const d of e.doFunil('Faturas')) {
      const etapa = e.etapa(d).nome, vence = diaDe(d[dx('VENCE')]), pago = diaDe(d[dx('PAGOEM')]);
      assert.ok(R.ehData(vence), `${titulo(d)}: vencimento`);
      if (etapa === 'A vencer') assert.ok(entre(e.hoje, vence) > 3, `${titulo(d)}: "A vencer" vencendo em ${vence}`);
      if (etapa === 'Vence em breve') assert.ok(vence >= e.hoje && entre(e.hoje, vence) <= 3, `${titulo(d)}: "Vence em breve" vencendo em ${vence}`);
      if (etapa === 'Vencida') assert.ok(vence < e.hoje, `${titulo(d)}: "Vencida" vencendo em ${vence}`);
      if (['A vencer', 'Vence em breve', 'Vencida'].includes(etapa)) assert.equal(pago, '', `${titulo(d)}: em aberto e com pagamento`);
      if (etapa === 'Paga' || etapa === 'Recebida · aguardando repasse') assert.ok(R.ehData(pago) && pago <= e.hoje && dinheiro(d[dx('VLPAGO')]) > 0, `${titulo(d)}: recebida sem dia ou sem valor`);
    }
    for (const d of e.doFunil('Despesas')) {
      const etapa = e.etapa(d).nome, vence = diaDe(d[dx('VENCE')]), dia = diaDe(d[dx('PAGOEM')]);
      assert.ok(R.ehData(vence), `${titulo(d)}: vencimento`);
      if (etapa === 'A pagar') assert.ok(vence >= e.hoje && !dia, `${titulo(d)}: "A pagar" vencendo em ${vence}`);
      if (etapa === 'Atrasada') assert.ok(vence < e.hoje && !dia, `${titulo(d)}: "Atrasada" vencendo em ${vence}`);
      if (etapa === 'Paga') assert.ok(R.ehData(dia) && dia <= e.hoje, `${titulo(d)}: paga em ${dia}`);
      if (etapa === 'Agendada') assert.ok(R.ehData(dia) && dia >= e.hoje, `${titulo(d)}: agendada para ${dia}`);
    }
    // termo de conformidade vencido bloqueia novas indicações: nada da parceira depois do último dia de validade
    for (const x of e.f.empresas.values()) {
      const vence = diaDe(x[dx('TERMOSVENC')]);
      if (!vence || vence >= e.hoje) continue;
      for (const d of e.doFunil('Indicações')) {
        if (String(d.COMPANY_ID) === x.ID && d[dx('ENVEM')]) assert.ok(R.hojeBR(new Date(d[dx('ENVEM')])) <= vence, `${x.TITLE}: ${titulo(d)} enviada com os termos vencidos em ${vence}`);
      }
    }
    // o painel de prazos tem sempre o mesmo desenho: de hoje, atrasados, da semana e do mês
    const emCurso = e.db.all("SELECT data_interna d FROM prazos WHERE status IN ('aberto', 'com_supervisor')");
    assert.ok(emCurso.filter((p) => p.d === e.hoje).length >= 10, 'prazos para hoje');
    assert.ok(emCurso.filter((p) => p.d < e.hoje).length >= 2, 'prazos em atraso');
    assert.ok(emCurso.filter((p) => p.d > e.hoje && R.uteisEntre(e.hoje, p.d) <= 5).length >= 10, 'prazos dos próximos cinco dias úteis');
    assert.ok(emCurso.filter((p) => R.uteisEntre(e.hoje, p.d) > 5).length >= 5, 'prazos mais adiante');
  });
}

// ---------- Bitrix24 de mentira ----------
test('valores de lista: tudo o que está gravado existe em bitrix/campos.json', async (t) => {
  const e = await exemplo(t), dic = await e.bx.dic();
  const conferir = (entidade, registros, campo) => {
    const definicao = CAMPOS[entidade], listas = Object.keys(definicao).filter((k) => definicao[k].tipo === 'lista'), doBitrix = entidade === 'empresa' ? dic.listasEmpresa : dic.listas;
    assert.ok(listas.length > 0, `listas de ${entidade}`);
    let vistos = 0;
    for (const reg of registros) {
      for (const codigo of listas) {
        const v = reg[campo(codigo)];
        if (v === undefined || v === null || v === '' || v === false) continue;
        const itens = new Map((doBitrix[codigo] || []).map((i) => [String(i.id), i.nome]));
        const valores = [].concat(v);
        assert.ok(definicao[codigo].varios || valores.length === 1, `${entidade} ${reg.ID}: ${codigo} não aceita vários valores`);
        for (const um of valores) {
          assert.ok(itens.has(String(um)), `${entidade} ${reg.ID} "${reg.TITLE}": ${codigo} = ${JSON.stringify(v)} não é item da lista`);
          assert.ok(definicao[codigo].lista.includes(itens.get(String(um))), `${entidade} ${reg.ID}: ${codigo} = "${itens.get(String(um))}" não está em campos.json`);
          vistos++;
        }
      }
    }
    return vistos;
  };
  assert.ok(conferir('negocio', e.negocios, dx) > 800, 'os negócios usam as listas');
  assert.equal(conferir('empresa', [...e.f.empresas.values()], dx), e.f.empresas.size, 'toda parceira tem a situação do portal');
  // cada valor de cada lista dos negócios aparece em algum registro: a tela tem o que mostrar em todo filtro
  const usados = new Map();
  for (const d of e.negocios) for (const [codigo, def] of Object.entries(CAMPOS.negocio)) {
    if (def.tipo !== 'lista') continue;
    const itens = new Map((dic.listas[codigo] || []).map((i) => [String(i.id), i.nome]));
    for (const um of [].concat(d[dx(codigo)] || [])) { if (!usados.has(codigo)) usados.set(codigo, new Set()); usados.get(codigo).add(itens.get(String(um))); }
  }
  const DISPENSADOS = { TESE: ['Outra'], PROCED: ['Outro'], FONTE: ['Outro'], MOTDESQ: ['Outro'], TIPOPED: ['Outro'], MOTBAIXA: ['Outro'], ORIGEM: ['Indicação incidental'], RESULTADO: ['Sem resultado'] };
  for (const [codigo, def] of Object.entries(CAMPOS.negocio)) {
    if (def.tipo !== 'lista') continue;
    for (const item of def.lista) {
      if ((DISPENSADOS[codigo] || []).includes(item)) continue;
      assert.ok(usados.has(codigo) && usados.get(codigo).has(item), `nenhum negócio do exemplo tem ${codigo} = "${item}"`);
    }
  }
});

test('parceiras: seis, com pacote, vencimento, código, contatos do financeiro, situação do portal e termos em todos os estados', async (t) => {
  const e = await exemplo(t), empresas = [...e.f.empresas.values()];
  assert.equal(empresas.length, 6);
  assert.equal(new Set(empresas.map((x) => x[dx('CODIGO')])).size, 6, 'códigos diferentes');
  const termos = { emDia: 0, vencendo: 0, vencidos: 0, nunca: 0 };
  for (const x of empresas) {
    assert.ok(x.TITLE && R.docValido(x.UF_CRM_CNPJ) && String(x.UF_CRM_CNPJ).length === 14, `${x.TITLE}: CNPJ com dígitos verificadores`);
    assert.ok(dinheiro(x[dx('PACOTE')]) > 0, `${x.TITLE}: pacote mensal`);
    assert.ok(Number(x[dx('DIAVENC')]) >= 1 && Number(x[dx('DIAVENC')]) <= 28, `${x.TITLE}: dia de vencimento`);
    assert.match(String(x[dx('CODIGO')]), /^[A-Z]{2,4}$/, `${x.TITLE}: código`);
    assert.match(String(x[dx('FINEMAIL')]), /^[^@\s]+@[^@\s]+\.example$/, `${x.TITLE}: e-mail do financeiro (domínio de exemplo)`);
    assert.match(String(x[dx('FINWHATS')]).replace(/\D/g, ''), /^55\d{10,11}$/, `${x.TITLE}: WhatsApp do financeiro`);
    const vence = diaDe(x[dx('TERMOSVENC')]);
    if (!x[dx('TERMOSEM')]) termos.nunca++; else if (vence < e.hoje) termos.vencidos++; else if (entre(e.hoje, vence) <= 15) termos.vencendo++; else termos.emDia++;
  }
  assert.ok(termos.emDia >= 2 && termos.vencendo >= 1 && termos.vencidos >= 1 && termos.nunca >= 1, `termos de conformidade: ${JSON.stringify(termos)}`);
  // termo vencido bloqueia novas indicações: nenhuma indicação da parceira depois do último dia de validade;
  // quem nunca aceitou é a parceira que acabou de chegar (nenhum caso antigo dela)
  const origem = new Map((await e.bx.dic()).listas.ORIGEM.map((i) => [String(i.id), i.nome]));
  for (const x of empresas) {
    const dela = e.doFunil('Indicações').filter((d) => String(d.COMPANY_ID) === x.ID && origem.get(String(d[dx('ORIGEM')])) === 'Indicação' && d[dx('ENVEM')]);
    assert.ok(dela.length >= 3, `${x.TITLE}: indicações enviadas pelo Portal`);
    const vence = diaDe(x[dx('TERMOSVENC')]), enviada = (d) => R.hojeBR(new Date(d[dx('ENVEM')]));
    if (vence && vence < e.hoje) for (const d of dela) assert.ok(enviada(d) <= vence, `${x.TITLE}: ${titulo(d)} enviada em ${enviada(d)}, com os termos vencidos em ${vence}`);
    if (!x[dx('TERMOSEM')]) for (const d of dela) assert.ok(R.uteisEntre(enviada(d), e.hoje) <= 15, `${x.TITLE} (termos nunca aceitos): ${titulo(d)} é de ${enviada(d)}`);
  }
  assert.ok(empresas.some((x) => String(x[dx('DOCSMONIT')] || '').length > 0), 'alguma parceira tem documentos monitorados para a captação de defesas');
});

test('clientes: CPF e número de processo fictícios com dígitos verificadores válidos; o mesmo cliente, a mesma história', async (t) => {
  const e = await exemplo(t);
  assert.ok(e.f.contatos.size >= 45, `clientes: ${e.f.contatos.size}`);
  const cpfs = new Set();
  for (const c of e.f.contatos.values()) {
    const cpf = c.UF_CRM_HUB_CPF;
    if (!cpf) continue;                                       // lead que ainda não informou o CPF
    assert.ok(/^\d{11}$/.test(cpf) && R.docValido(cpf), `${c.NAME} ${c.LAST_NAME}: CPF ${cpf}`);
    assert.ok(!cpfs.has(cpf), `CPF repetido: ${cpf}`);
    cpfs.add(cpf);
  }
  const numeros = new Set(), processos = new Map();
  for (const funil of CASOS) for (const d of e.doFunil(funil)) {
    const numero = d[dx('NUMERO')];
    assert.match(String(numero), funil === 'Trabalhista' ? /^TRB-\d{4}-\d{4}$/ : /^SOL-\d{4}-\d{4}$/, `${titulo(d)}: número do caso`);
    assert.ok(!numeros.has(numero), `número de caso repetido: ${numero}`);
    numeros.add(numero);
    const processo = d[dx('PROCESSO')];
    if (processo) {
      assert.ok(cnjValido(processo), `${titulo(d)}: processo ${processo}`);
      assert.ok(!processos.has(processo), `processo ${processo} em dois casos (${processos.get(processo)} e ${d.ID})`);
      processos.set(processo, d.ID);
    }
    const etapa = e.etapa(d).nome, ativo = etapa === 'Protocolada · processo ativo' || etapa === 'Em defesa · processo ativo';
    if (ativo) {
      assert.ok(processo && d[dx('PROTEM')] && d[dx('ULTMOVEM')] && d[dx('ADVOGADO')] && Number(d[dx('PASTA')]), `${titulo(d)}: processo ativo sem número, protocolo, movimentação, advogado ou pasta`);
      // a fase do processo: campo FASE no funil Indicações, FASEDET no Trabalhista
      assert.ok(funil === 'Trabalhista' ? d[dx('FASEDET')] : d[dx('FASE')], `${titulo(d)}: processo ativo sem fase`);
    }
    // a cadeia de datas do caso anda para a frente
    const cadeia = ['ENVEM', 'MSG1EM', 'ANUEM', 'DISTEM', 'ACEITEEM', 'PROTEM'].filter((k) => d[dx(k)]).map((k) => [k, ms(d[dx(k)])]);
    assert.ok(!cadeia.length || ms(d.DATE_CREATE) <= cadeia[0][1] + FOLGA, `${titulo(d)}: criado depois de ${cadeia.length ? cadeia[0][0] : ''}`);
    for (let i = 1; i < cadeia.length; i++) assert.ok(cadeia[i][1] >= cadeia[i - 1][1] - FOLGA, `${titulo(d)}: ${cadeia[i][0]} antes de ${cadeia[i - 1][0]}`);
    if (funil === 'Trabalhista') {
      const t2 = ['CONTENVEM', 'CONTASSEM', 'ACEITEEM', 'PROTEM'].filter((k) => d[dx(k)]).map((k) => [k, ms(d[dx(k)])]);
      for (let i = 1; i < t2.length; i++) assert.ok(t2[i][1] >= t2[i - 1][1] - FOLGA, `${titulo(d)}: ${t2[i][0]} antes de ${t2[i - 1][0]}`);
    }
  }
  // leads do tráfego pago com campanha; acordos com valor, parcelas e percentual
  const leads = e.doFunil('Trabalhista'), listas = (await e.bx.dic()).listas;
  const origem = new Map(listas.ORIGEM.map((i) => [String(i.id), i.nome]));
  assert.ok(leads.every((d) => origem.get(String(d[dx('ORIGEM')])) === 'Lead de tráfego' && d[dx('CAMPANHA')]), 'todo caso trabalhista veio do tráfego pago, com a campanha');
  const acordos = leads.filter((d) => dinheiro(d[dx('ACVALOR')]) > 0);
  assert.ok(acordos.length >= 6, `acordos trabalhistas: ${acordos.length}`);
  for (const d of acordos) assert.ok(Number(d[dx('ACPARC')]) >= 1 && Number(d[dx('ACPERC')]) === 30, `${titulo(d)}: parcelas e percentual do acordo`);
  // defesas com prazo de defesa; algumas com audiência marcada
  const tese = new Map(listas.TESE.map((i) => [String(i.id), i.nome]));
  const defesas = e.doFunil('Indicações').filter((d) => tese.get(String(d[dx('TESE')])) === 'Defesa da empresa' && d[dx('ENVEM')]);
  assert.ok(defesas.length >= 8 && defesas.every((d) => R.ehData(diaDe(d[dx('PRZDEFESA')]))), 'toda defesa enviada tem prazo de defesa');
  assert.ok(defesas.filter((d) => d[dx('AUDEM')]).length >= 3, 'defesas com audiência marcada');
});

test('Drive: todo arquivo citado em checklist, entrega de diligência, protocolo, revisão e comprovante existe, é PDF ou Word de verdade e está na pasta do caso', async (t) => {
  const e = await exemplo(t);
  const inicio = (a) => (a.bytes ? a.bytes.subarray(0, 5).toString('latin1') : '');
  let citados = 0, comArquivos = 0;
  for (const funil of CASOS) for (const d of e.doFunil(funil)) {
    const bruto = d[dx('CHECKLIST')];
    if (!bruto) continue;
    const guardado = JSON.parse(bruto), pasta = Number(d[dx('PASTA')]);
    const itens = new Set(R.checklist(funil === 'Trabalhista' ? 'trabalhista' : 'revisional').map((i) => i.item).concat(R.checklist('defesa_empresa').map((i) => i.item)));
    for (const [item, g] of Object.entries(guardado)) {
      assert.ok(itens.has(item), `${titulo(d)}: item de checklist desconhecido (${item})`);
      assert.ok(g.situacao === 'enviado' || g.situacao === 'nao_aplica', `${titulo(d)}: situação do item ${item}`);
      if (g.situacao === 'nao_aplica') { assert.ok(String(g.justificativa || '').trim(), `${titulo(d)}: "${item}" não se aplica, sem justificativa`); continue; }
      assert.ok(Array.isArray(g.arquivos) && g.arquivos.length > 0, `${titulo(d)}: "${item}" enviado sem arquivo`);
      for (const a of g.arquivos) {
        const arq = e.f.arquivos.get(Number(a.id));
        assert.ok(arq, `${titulo(d)}: arquivo ${a.id} ("${a.nome}") não existe no Drive`);
        assert.ok(pasta && e.pastaDentro(arq.PARENT_ID, pasta), `${titulo(d)}: "${a.nome}" está fora da pasta do caso`);
        assert.equal(arq.NAME, a.nome, `${titulo(d)}: nome do arquivo`);
        assert.equal(Number(arq.SIZE), a.tamanho, `${titulo(d)}: tamanho de "${a.nome}"`);
        assert.equal(inicio(arq), '%PDF-', `${titulo(d)}: "${a.nome}" não é PDF`);
        citados++;
      }
    }
    comArquivos++;
    // a pasta do caso segue o padrão do Portal: Clientes/<CPF> - <Nome>/<número> (defesa sem cliente: Clientes/Empresa <id>/<número>)
    const daPasta = e.f.pastas.get(pasta), dono = e.f.pastas.get(Number(daPasta.PARENT_ID));
    assert.equal(daPasta.NAME, d[dx('NUMERO')], `${titulo(d)}: a pasta leva o número do caso`);
    assert.equal(Number(dono.PARENT_ID), IDS.drive.Clientes, `${titulo(d)}: a pasta fica em Clientes`);
    const contato = Number(d.CONTACT_ID) ? e.f.contatos.get(Number(d.CONTACT_ID)) : null;
    assert.equal(dono.NAME, contato ? `${contato.UF_CRM_HUB_CPF || 'sem-cpf'} - ${[contato.NAME, contato.LAST_NAME].filter(Boolean).join(' ')}` : `Empresa ${d.COMPANY_ID}`, `${titulo(d)}: pasta do dono`);
  }
  assert.ok(comArquivos >= 60 && citados >= 900, `checklists com arquivos: ${comArquivos} casos, ${citados} arquivos`);

  // diligências: os itens entregues e as tentativas de contato ficam no JSON de TENTATIVAS; os arquivos, na pasta do caso
  let entregues = 0, tentativas = 0;
  for (const d of e.doFunil('Diligências da parceira')) {
    const caso = e.caso(d[dx('CASO')]);
    assert.ok(caso, `${titulo(d)}: diligência sem caso`);
    assert.equal(String(d.COMPANY_ID), String(caso.COMPANY_ID), `${titulo(d)}: a diligência é da parceira do caso`);
    assert.ok([].concat(d[dx('ITENS')] || []).length > 0 && d[dx('PEDIDO')] && R.ehData(diaDe(d[dx('VENCE')])), `${titulo(d)}: pedido, itens e vencimento`);
    if (!d[dx('TENTATIVAS')]) continue;
    const extra = JSON.parse(d[dx('TENTATIVAS')]);
    for (const [n, a] of Object.entries(extra.itens || {})) {
      assert.ok(Number(n) >= 1 && Number(n) <= [].concat(d[dx('ITENS')]).length, `${titulo(d)}: item ${n} não existe no pedido`);
      assert.ok(e.arquivoDentro(a.id, caso[dx('PASTA')]), `${titulo(d)}: a entrega "${a.nome}" está fora da pasta do caso`);
      assert.equal(e.f.arquivos.get(Number(a.id)).NAME, a.nome);
      entregues++;
    }
    for (const x of extra.tentativas || []) { assert.ok(R.ehData(x.data) && x.data <= e.hoje && x.meio && x.resultado, `${titulo(d)}: tentativa ${JSON.stringify(x)}`); tentativas++; }
  }
  assert.ok(entregues >= 8 && tentativas >= 6, `diligências: ${entregues} entregas, ${tentativas} tentativas`);

  // prazos: comprovante de protocolo e peça em revisão dentro da pasta do caso
  for (const p of e.db.all('SELECT * FROM prazos WHERE protocolo_arquivo IS NOT NULL OR revisao_arquivo IS NOT NULL')) {
    const pasta = e.caso(p.caso_id)[dx('PASTA')];
    if (p.protocolo_arquivo) {
      assert.ok(e.arquivoDentro(p.protocolo_arquivo, pasta), `prazo ${p.id}: o protocolo está fora da pasta do caso`);
      assert.equal(e.f.arquivos.get(p.protocolo_arquivo).NAME, p.protocolo_nome);
      assert.equal(inicio(e.f.arquivos.get(p.protocolo_arquivo)), '%PDF-');
    }
    if (p.revisao_arquivo) {
      assert.ok(e.arquivoDentro(p.revisao_arquivo, pasta), `prazo ${p.id}: a peça em revisão está fora da pasta do caso`);
      assert.equal(e.f.arquivos.get(p.revisao_arquivo).NAME, p.revisao_nome);
      assert.ok(inicio(e.f.arquivos.get(p.revisao_arquivo)).startsWith('PK\u0003\u0004'), `prazo ${p.id}: a peça é um Word`);
    }
  }
  // comprovantes do financeiro (tabela anexos) apontam para arquivo e negócio que existem
  const anexos = e.db.all('SELECT * FROM anexos');
  assert.ok(anexos.some((a) => a.tipo === 'comprovante_repasse') && anexos.some((a) => a.tipo === 'comprovante_despesa'), 'comprovantes de repasse e de despesa');
  for (const a of anexos) {
    const arq = e.f.arquivos.get(Number(a.arquivo_id)), d = e.f.negocios.get(Number(a.negocio_id));
    assert.ok(arq && d, `anexo ${a.id}: arquivo ou negócio inexistente`);
    assert.equal(arq.NAME, a.nome);
    assert.equal(FUNIL_POR_ID.get(Number(d.CATEGORY_ID)), a.tipo === 'comprovante_repasse' ? 'Faturas' : 'Despesas', `anexo ${a.id}: funil do negócio`);
  }
  // todo arquivo do Drive é um PDF ou um Word mínimo, mas válido
  for (const a of e.f.arquivos.values()) {
    if (/\.pdf$/i.test(a.NAME)) assert.equal(inicio(a), '%PDF-', `"${a.NAME}"`);
    else { assert.match(a.NAME, /\.docx$/i, `"${a.NAME}": só PDF e Word`); assert.ok(inicio(a).startsWith('PK\u0003\u0004'), `"${a.NAME}"`); }
  }
});

test('acervo: jurisprudências em PDF e modelos de peça em Word, em subpastas por tema, com a tese e o tipo de peça no nome', async (t) => {
  const e = await exemplo(t);
  for (const [classe, ext, assinatura, minimo] of [['Jurisprudências', '.pdf', '%PDF-', 15], ['Modelos de peça', '.docx', 'PK\u0003\u0004', 15]]) {
    const raiz = IDS.drive[classe], temas = [...e.f.pastas.values()].filter((p) => Number(p.PARENT_ID) === raiz);
    assert.ok(temas.length >= 5, `${classe}: ${temas.length} temas`);
    let arquivos = 0;
    for (const tema of temas) {
      assert.ok(CAMPOS.negocio.TESE.lista.includes(tema.NAME), `${classe}: o tema "${tema.NAME}" é uma tese`);
      const dele = [...e.f.arquivos.values()].filter((a) => Number(a.PARENT_ID) === Number(tema.ID));
      assert.ok(dele.length >= 1, `${classe} · ${tema.NAME}: vazio`);
      for (const a of dele) {
        assert.ok(a.NAME.endsWith(ext), `${classe}: "${a.NAME}"`);
        assert.ok(a.bytes.subarray(0, 5).toString('latin1').startsWith(assinatura), `${classe}: "${a.NAME}" não tem o conteúdo do tipo`);
        assert.match(a.NAME, / · /, `${classe}: "${a.NAME}" cita o tribunal ou o tipo de peça`);
        arquivos++;
      }
    }
    assert.ok(arquivos >= minimo, `${classe}: ${arquivos} arquivos`);
  }
  const modelos = [...e.f.arquivos.values()].filter((a) => a.NAME.endsWith('.docx')).map((a) => a.NAME);
  for (const peca of ['Réplica', 'Petição inicial', 'Contestação', 'Apelação']) assert.ok(modelos.some((n) => n.startsWith(`${peca} · `)), `modelo de ${peca}`);
});

test('os outros funis: diligências, publicações, chamados, faturas e despesas com o que a tela de cada um mostra', async (t) => {
  const e = await exemplo(t), dic = await e.bx.dic();
  const nome = (codigo, d) => (new Map(dic.listas[codigo].map((i) => [String(i.id), i.nome]))).get(String(d[dx(codigo)])) || '';
  // publicações: pendentes, distribuídas (com o prazo criado apontando de volta) e cientes; algumas casam com o processo de um caso
  const pubs = e.doFunil('Publicações');
  for (const d of pubs) {
    assert.ok(nome('FONTE', d) && R.ehData(diaDe(d[dx('PUBEM')])) && d[dx('TEXTO')], `${titulo(d)}: fonte, dia e texto`);
    const caso = d[dx('CASO')] ? e.caso(d[dx('CASO')]) : null;
    assert.ok(!d[dx('CASO')] || caso, `${titulo(d)}: caso inexistente`);
    if (caso && d[dx('PROCESSO')]) assert.equal(d[dx('PROCESSO')], caso[dx('PROCESSO')], `${titulo(d)}: o processo é o do caso`);
    if (e.etapa(d).nome === 'Distribuída · prazo criado') {
      const p = e.db.get('SELECT * FROM prazos WHERE id = ?', Number(d[dx('PRZCRIADO')]));
      assert.ok(caso && d[dx('ADVOGADO')] && d[dx('DISTEM')] && p, `${titulo(d)}: distribuída sem caso, advogado, data ou prazo`);
      assert.deepEqual([Number(p.publicacao_id), Number(p.caso_id), String(p.advogado_id)], [Number(d.ID), Number(caso.ID), String(d[dx('ADVOGADO')])], `${titulo(d)}: o prazo criado é desta publicação`);
    }
  }
  assert.ok(e.naEtapa('Publicações', 'Pendente').some((d) => d[dx('CASO')]) && e.naEtapa('Publicações', 'Pendente').some((d) => !d[dx('CASO')]), 'pendentes com e sem caso encontrado');
  assert.ok(e.naEtapa('Publicações', 'Pendente').every((d) => d[dx('SUGESTAO')]), 'toda pendente tem a sugestão da IA');
  // chamados: número único, destino, quem abriu; respondidos e resolvidos com a primeira resposta
  const numeros = new Set();
  for (const d of e.doFunil('Chamados')) {
    assert.match(String(d[dx('NUMERO')]), /^CH-\d{4}$/, titulo(d));
    assert.ok(!numeros.has(d[dx('NUMERO')]), `chamado repetido: ${d[dx('NUMERO')]}`);
    numeros.add(d[dx('NUMERO')]);
    assert.ok(nome('DESTINO', d) && d[dx('ABERTOPOR')] && e.f.empresas.has(Number(d.COMPANY_ID)), `${titulo(d)}: destino, quem abriu e parceira`);
    if (['Respondido', 'Resolvido'].includes(e.etapa(d).nome)) assert.ok(d[dx('RESP1EM')] && Demo.PERSONAS.some((p) => p.id === String(d[dx('RESPPOR')])), `${titulo(d)}: sem a primeira resposta`);
    assert.ok([...e.f.comentarios.values()].some((c) => Number(c.ENTITY_ID) === Number(d.ID)), `${titulo(d)}: sem a mensagem de abertura`);
  }
  // faturas: os três tipos; seis meses pagos por parceira; parcelas de acordo ligadas ao caso, com honorários e repasse
  const faturas = e.doFunil('Faturas'), porTipo = (tipo) => faturas.filter((d) => nome('FATTIPO', d) === tipo);
  for (const d of faturas) assert.ok(nome('FATTIPO', d) && Number(d.OPPORTUNITY) > 0 && /^\d{4}-\d{2}$/.test(d[dx('COMPET')]), `${titulo(d)}: tipo, valor e competência`);
  const paga = (d) => e.etapa(d).nome === 'Paga';
  const comHistorico = [...e.f.empresas.values()].filter((x) => new Set(porTipo('Pacote mensal').filter((d) => String(d.COMPANY_ID) === x.ID && paga(d)).map((d) => d[dx('COMPET')])).size >= 6);
  assert.ok(comHistorico.length >= 5, `parceiras com seis meses de pacote pago: ${comHistorico.length}`);
  assert.ok(porTipo('Pacote mensal').every((d) => e.f.empresas.has(Number(d.COMPANY_ID)) && !d[dx('CASO')]), 'pacote mensal é da parceira, não de um caso');
  for (const estado of ['A vencer', 'Vence em breve', 'Vencida', 'Paga']) assert.ok(porTipo('Pacote mensal').some((d) => d[dx('COMPET')] >= e.hoje.slice(0, 7) ? e.etapa(d).nome === estado : false) || estado === 'Vencida', `pacote do mês ${estado}`);
  assert.ok(porTipo('Orçamento').length >= 8 && porTipo('Orçamento').every((d) => e.caso(d[dx('CASO')])), 'faturas de orçamento ligadas ao caso');
  for (const d of porTipo('Orçamento')) assert.equal(Number(e.caso(d[dx('CASO')])[dx('ORCFATURA')]), Number(d.ID), `${titulo(d)}: o caso aponta para a fatura do orçamento`);
  const parcelas = porTipo('Parcela de acordo');
  assert.ok(parcelas.length >= 40, `parcelas de acordo: ${parcelas.length}`);
  const porCaso = new Map();
  for (const d of parcelas) {
    const caso = e.caso(d[dx('CASO')]), m = /^(\d+)\/(\d+)$/.exec(String(d[dx('PARCELA')])), honor = dinheiro(d[dx('HONOR')]), valor = Number(d.OPPORTUNITY);
    assert.ok(caso && FUNIL_POR_ID.get(Number(caso.CATEGORY_ID)) === 'Trabalhista' && !Number(d.COMPANY_ID), `${titulo(d)}: a parcela é de um caso trabalhista, não de parceira`);
    assert.ok(m && Number(m[1]) >= 1 && Number(m[1]) <= Number(m[2]) && Number(m[2]) === Number(caso[dx('ACPARC')]), `${titulo(d)}: parcela ${d[dx('PARCELA')]} de um acordo em ${caso[dx('ACPARC')]}`);
    assert.equal(honor, Math.round(valor * Number(caso[dx('ACPERC')])) / 100, `${titulo(d)}: honorários de ${caso[dx('ACPERC')]}%`);
    const repasse = dinheiro(d[dx('REPVALOR')]);
    if (paga(d)) assert.ok(d[dx('REPEM')] && repasse === valor - honor && diaDe(d[dx('REPEM')]) >= diaDe(d[dx('RECEBEM')]), `${titulo(d)}: paga sem o repasse ao cliente`);
    else assert.ok(!d[dx('REPEM')] && !repasse, `${titulo(d)}: repasse antes da hora`);
    porCaso.set(caso.ID, (porCaso.get(caso.ID) || 0) + valor);
  }
  for (const [id, soma] of porCaso) assert.equal(Math.round(soma), Math.round(dinheiro(e.caso(id)[dx('ACVALOR')])), `caso ${id}: as parcelas somam o valor do acordo`);
  const aguardando = e.naEtapa('Faturas', 'Recebida · aguardando repasse');
  assert.ok(aguardando.some((d) => entre(diaDe(d[dx('RECEBEM')]), e.hoje) > 5) && aguardando.some((d) => entre(diaDe(d[dx('RECEBEM')]), e.hoje) <= 5), 'repasse em dia e repasse atrasado');
  // despesas: todas as categorias, com seis meses cada; recorrentes e avulsas; tráfego pago por campanha
  const despesas = e.doFunil('Despesas').filter((d) => e.etapa(d).nome !== 'Cancelada');
  for (const d of despesas) assert.ok(nome('DESPCAT', d) && nome('RECORR', d) && Number(d.OPPORTUNITY) > 0 && d[dx('FAVOREC')] && d[dx('COMPET')] === diaDe(d[dx('VENCE')]).slice(0, 7), `${titulo(d)}: categoria, recorrência, valor, favorecido e competência`);
  for (const categoria of CAMPOS.negocio.DESPCAT.lista) {
    const meses = new Set(despesas.filter((d) => nome('DESPCAT', d) === categoria).map((d) => d[dx('COMPET')]));
    assert.ok(meses.size >= 6, `despesas de "${categoria}": ${meses.size} mês(es)`);
  }
  const trafego = despesas.filter((d) => nome('DESPCAT', d) === 'Tráfego pago');
  assert.ok(trafego.every((d) => nome('RECORR', d) === 'Por campanha' && /^Campanha (Meta|Google) Ads · /.test(d[dx('DESPORIG')])), 'tráfego pago por campanha');
  assert.ok(new Set(trafego.map((d) => d[dx('DESPORIG')])).size >= 3, 'campanhas diferentes');
});

test('energia e telefonia: luz e internet em contas separadas em todo mês, como no ciclo atual, sem mudar o total da categoria', async (t) => {
  const e = await exemplo(t), dic = await e.bx.dic();
  const nome = (codigo, d) => (new Map(dic.listas[codigo].map((i) => [String(i.id), i.nome]))).get(String(d[dx(codigo)])) || '';
  const CONTAS = { 'Energia elétrica': 'CEEE Equatorial', 'Internet e telefonia': 'Operadora Sul Telecom' };
  const vivas = e.doFunil('Despesas').filter((d) => e.etapa(d).nome !== 'Cancelada'), porMes = {};
  for (const d of vivas.filter((x) => nome('DESPCAT', x) === 'Energia e telefonia')) {
    assert.equal(CONTAS[d.TITLE], d[dx('FAVOREC')], `${titulo(d)}: título e favorecido das contas do ciclo atual (${d[dx('FAVOREC')]})`);
    assert.equal(nome('RECORR', d), 'Mensal', titulo(d));
    (porMes[d[dx('COMPET')]] = porMes[d[dx('COMPET')]] || []).push(d);
  }
  const meses = Object.keys(porMes).sort();
  const mesAntes = (n) => { const t = Number(e.hoje.slice(0, 4)) * 12 + Number(e.hoje.slice(5, 7)) - 1 - n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
  assert.deepEqual(meses, [6, 5, 4, 3, 2, 1, 0].map(mesAntes), 'seis meses passados e o atual');
  for (const mes of meses) assert.deepEqual(porMes[mes].map((d) => d.TITLE).sort(), ['Energia elétrica', 'Internet e telefonia'], `${mes}: uma conta de cada`);
  assert.deepEqual(meses.map((mes) => porMes[mes].reduce((s, d) => s + Number(d.OPPORTUNITY), 0)), [1180, 1240, 1410, 1290, 1220, 1350, 1350], 'o total da categoria em cada mês');
  // A prévia das recorrentes compara título, categoria e favorecido: as contas do mês passado já têm as suas no mês atual.
  const chave = (d) => [d.TITLE, nome('DESPCAT', d), d[dx('FAVOREC')]].join('|');
  const atuais = new Set(porMes[meses[6]].map(chave));
  for (const d of porMes[meses[5]]) assert.ok(atuais.has(chave(d)), `${titulo(d)}: a conta do mês passado tem a sua neste mês`);
  assert.ok(!vivas.some((d) => /Energia elétrica e telefonia/.test(d.TITLE)), 'a conta antiga, que juntava as duas, não existe mais');
});

test('conversa com a parceira e anotações internas: as marcas que o Portal lê', async (t) => {
  const e = await exemplo(t), comentarios = [...e.f.comentarios.values()];
  const { MARCA_DEXSATA, MARCA_PARCEIRA } = require('../dominio/base');
  const paraParceira = comentarios.filter((c) => c.COMMENT.startsWith(`${MARCA_DEXSATA} `)), daParceira = comentarios.filter((c) => c.COMMENT.startsWith(`${MARCA_PARCEIRA} `));
  const internas = comentarios.filter((c) => !c.COMMENT.startsWith('['));
  assert.ok(paraParceira.length >= 10 && daParceira.length >= 8 && internas.length >= 3, `para a parceira ${paraParceira.length}, da parceira ${daParceira.length}, internas ${internas.length}`);
  for (const c of daParceira) assert.match(c.COMMENT, /^\[Portal do Parceiro\] [^\n]+\n\S/, 'mensagem da parceira: marca, nome de quem escreveu e o texto na linha de baixo');
  for (const c of [...paraParceira, ...internas]) assert.ok(Demo.PERSONAS.some((p) => p.id === String(c.AUTHOR_ID)), `comentário ${c.ID}: o autor é alguém do escritório`);
  for (const c of comentarios) assert.ok(e.f.negocios.has(Number(c.ENTITY_ID)), `comentário ${c.ID}: negócio inexistente`);
});

// ---------- banco do app ----------
test('config: os valores que o documento mostra, sem valor onde ele mostra colchetes, e as automações ligadas', async (t) => {
  const e = await exemplo(t);
  const config = Object.fromEntries(e.db.all('SELECT k, v FROM config').map((l) => [l.k, JSON.parse(l.v)]));
  assert.deepEqual({ dias_protocolo: config.dias_protocolo, parado_dias: config.parado_dias, anuencia_aviso_h: config.anuencia_aviso_h, fatura_aviso_dias: config.fatura_aviso_dias,
    honorarios_pct: config.honorarios_pct, rem_advogada_pct: config.rem_advogada_pct, rem_comercial_pct: config.rem_comercial_pct, repasse_dias: config.repasse_dias },
  { dias_protocolo: 5, parado_dias: 60, anuencia_aviso_h: 72, fatura_aviso_dias: 3, honorarios_pct: 30, rem_advogada_pct: 20, rem_comercial_pct: 10, repasse_dias: 5 });
  for (const k of ['dias_protocolo_trab', 'dias_andamento', 'multa_pct', 'juros_dia_pct']) assert.ok(!Object.hasOwn(config, k), `${k} fica sem valor (colchetes no documento)`);
  for (const k of ['auto_distribuir', 'auto_andamento', 'auto_faturas_etapa', 'auto_followups']) assert.equal(config[k], true, `${k} ligada`);
  if (D && D.PARAMS) for (const k of Object.keys(config)) assert.ok(Object.hasOwn(D.PARAMS, k), `parâmetro desconhecido do domínio: ${k}`);
});

test('prazos: cada um aponta para caso e advogado que existem, com as cópias do caso, e há de tudo o que a tela mostra', async (t) => {
  const e = await exemplo(t), dic = await e.bx.dic();
  const tese = new Map(dic.listas.TESE.map((i) => [String(i.id), i.nome]));
  const prazos = e.db.all('SELECT * FROM prazos');
  assert.ok(prazos.length >= 40, `prazos: ${prazos.length}`);
  const advogados = new Map(Demo.PERSONAS.filter((p) => p.perfil === 'advogado').map((p) => [p.id, p]));
  for (const p of prazos) {
    const onde = `prazo ${p.id} (${p.tipo} · ${p.cliente})`, d = e.caso(p.caso_id);
    assert.ok(d, `${onde}: o caso ${p.caso_id} não existe ou não é um caso`);
    assert.ok(advogados.has(String(p.advogado_id)), `${onde}: ${p.advogado_id} não é advogado do escritório`);
    assert.equal(p.advogado_nome, advogados.get(String(p.advogado_id)).nome, `${onde}: nome do advogado`);
    assert.equal(String(d[dx('ADVOGADO')]), String(p.advogado_id), `${onde}: o prazo é do advogado do caso`);
    assert.equal(p.funil, FUNIL_POR_ID.get(Number(d.CATEGORY_ID)), `${onde}: funil`);
    assert.equal(p.processo || '', d[dx('PROCESSO')] || '', `${onde}: processo`);
    assert.equal(p.parceira || '', Number(d.COMPANY_ID) ? e.f.empresas.get(Number(d.COMPANY_ID)).TITLE : '', `${onde}: parceira`);
    assert.equal(p.tese, tese.get(String(d[dx('TESE')])), `${onde}: tese`);
    assert.ok(String(p.cliente || '').trim(), `${onde}: cliente`);
    assert.ok(Object.hasOwn(R.TIPOS_PRAZO, p.tipo) && R.TIPOS_PRAZO[p.tipo] === p.nivel, `${onde}: tipo e nível (${p.nivel})`);
    assert.ok(['P1', 'P2', 'P3'].includes(p.prioridade), `${onde}: prioridade`);
    assert.ok(R.ehData(p.inicio) && R.ehData(p.data_interna) && (p.data_fatal === null || R.ehData(p.data_fatal)), `${onde}: datas`);
    assert.ok(p.data_fatal === null || p.data_interna <= p.data_fatal, `${onde}: data interna depois do prazo fatal`);
    assert.ok(p.data_fatal === null || R.diaUtil(p.data_fatal), `${onde}: prazo fatal em dia sem expediente`);
    assert.ok(R.diaUtil(p.data_interna) || p.data_interna === e.hoje, `${onde}: data interna em dia sem expediente`);
    if (p.status === 'cumprido') {
      assert.ok(p.cumprido_em && p.minutos > 0 && ms(p.cumprido_em) >= ms(p.criado_em), `${onde}: cumprido sem instante ou sem minutos`);
      assert.ok(p.protocolo_arquivo ? !p.sem_protocolo : String(p.sem_protocolo || '').trim(), `${onde}: cumprido com protocolo ou com a justificativa`);
      const tempo = e.db.get("SELECT SUM(minutos) m FROM tempos WHERE prazo_id = ? AND categoria = 'peca'", p.id);
      assert.equal(tempo.m, p.minutos, `${onde}: o tempo líquido da peça está em tempos`);
    } else assert.ok(!p.cumprido_em && !p.protocolo_arquivo, `${onde}: não cumprido e com dados de cumprimento`);
    assert.ok(p.status !== 'com_supervisor' || p.revisao === 'enviada', `${onde}: com o supervisor sem peça enviada`);
    assert.ok(!p.revisao || (p.revisao_arquivo && p.revisao_nome && p.revisao_em && p.revisao_por), `${onde}: revisão sem a peça`);
    if (p.publicacao_id) assert.equal(FUNIL_POR_ID.get(Number((e.f.negocios.get(Number(p.publicacao_id)) || {}).CATEGORY_ID)), 'Publicações', `${onde}: publicação`);
  }
  const conta = (fn) => prazos.filter(fn).length;
  for (const status of ['aberto', 'com_supervisor', 'cumprido', 'cancelado']) assert.ok(conta((p) => p.status === status) >= 2, `prazos ${status}`);
  for (const prioridade of ['P1', 'P2', 'P3']) assert.ok(conta((p) => p.prioridade === prioridade && p.status === 'aberto') >= 3, `prazos ${prioridade} em aberto`);
  for (const nivel of ['N1', 'N2', 'N3']) assert.ok(conta((p) => p.nivel === nivel) >= 3, `prazos ${nivel}`);
  for (const revisao of ['enviada', 'validada', 'ajuste']) assert.ok(conta((p) => p.revisao === revisao) >= 1, `revisão ${revisao}`);
  assert.ok(conta((p) => p.auto === 1 && p.status === 'aberto') >= 4 && conta((p) => p.auto === 1 && p.tipo === 'Dar andamento') >= 2, 'prazos criados pela automação');
  assert.ok(conta((p) => p.reagendamentos > 0) >= 5, 'prazos reagendados');
  assert.ok(conta((p) => p.sem_protocolo) >= 1, 'cumprido sem protocolo');
  assert.ok(conta((p) => p.status === 'cumprido' && ms(p.cumprido_em) >= e.agoraMs - 60 * 86400000) >= 30, 'cumpridos nos últimos 60 dias');
  for (const id of advogados.keys()) assert.ok(conta((p) => String(p.advogado_id) === id && p.status === 'aberto') >= 5, `prazos em aberto de ${id}`);
  assert.ok(conta((p) => String(p.advogado_id) === '905' && p.status !== 'cumprido' && p.status !== 'cancelado') >= 15, 'a persona 905 está bem servida');
  // página 11: a Dra. Beatriz tem 6 prazos para hoje, 4 para amanhã, 3, 5 e 1 nos dias seguintes
  const dela = prazos.filter((p) => String(p.advogado_id) === '905' && ['aberto', 'com_supervisor'].includes(p.status));
  assert.deepEqual([0, 1, 2, 3, 4].map((n) => dela.filter((p) => p.data_interna === R.somaUteis(e.hoje, n)).length), [6, 4, 3, 5, 1]);
});

test('histórico, consultas, avisos, agenda, follow-ups, tempos e conversas das IAs: tudo aponta para quem existe', async (t) => {
  const e = await exemplo(t), V = Demo.VITRINE;
  const pessoas = new Set(Demo.PERSONAS.map((p) => p.id)), prazos = new Set(e.db.all('SELECT id FROM prazos').map((l) => l.id));
  // eventos: histórico rico nos casos das páginas 12, 13 e 19; alguma coisa em vários outros
  const eventos = e.db.all('SELECT * FROM eventos ORDER BY id');
  const TIPOS = ['prazo', 'cliente', 'parceira', 'coordenador', 'processo', 'documento', 'anotacao', 'sistema'];
  for (const ev of eventos) {
    assert.ok(e.caso(ev.caso_id), `evento ${ev.id}: caso ${ev.caso_id}`);
    assert.ok(TIPOS.includes(ev.tipo) && ev.titulo && ev.quem_nome, `evento ${ev.id}: tipo, título e autor`);
    assert.ok(ev.quem_id === '0' || pessoas.has(String(ev.quem_id)), `evento ${ev.id}: autor ${ev.quem_id}`);
    assert.ok(!ev.prazo_id || prazos.has(ev.prazo_id), `evento ${ev.id}: prazo ${ev.prazo_id}`);
  }
  assert.ok(eventos.filter((ev) => ev.caso_id === V.casoId).length >= 9, 'histórico da pasta da página 13');
  assert.ok(eventos.filter((ev) => ev.caso_id === V.casoTrabId).length >= 6, 'histórico da pasta trabalhista da página 19');
  assert.ok(new Set(eventos.map((ev) => ev.caso_id)).size >= 40, 'eventos em muitos casos');
  // consultas ao supervisor: aguardando, respondida e validada, cada uma com as mensagens em ordem
  const consultas = e.db.all('SELECT * FROM consultas');
  for (const estado of ['aguardando', 'respondida', 'validada']) assert.ok(consultas.some((q) => q.status === estado), `consulta ${estado}`);
  for (const q of consultas) {
    const p = e.db.get('SELECT caso_id, advogado_id FROM prazos WHERE id = ?', q.prazo_id);
    assert.ok(p && p.caso_id === q.caso_id && String(p.advogado_id) === String(q.autor_id), `consulta ${q.id}: prazo, caso e autor`);
    const falas = e.db.all('SELECT * FROM consulta_msgs WHERE consulta_id = ? ORDER BY id', q.id);
    assert.ok(falas.length >= (q.status === 'aguardando' ? 1 : 2) && falas.every((m) => pessoas.has(String(m.autor_id)) && m.texto), `consulta ${q.id}: mensagens`);
    for (let i = 1; i < falas.length; i++) assert.ok(ms(falas[i].quando) >= ms(falas[i - 1].quando), `consulta ${q.id}: mensagens fora de ordem`);
    assert.equal(!!q.fechado_em, q.status === 'validada', `consulta ${q.id}: fechamento`);
  }
  // avisos da coordenação e agenda da semana
  const avisos = e.db.all('SELECT * FROM avisos');
  assert.ok(avisos.filter((a) => a.ativo === 1).length >= 2 && avisos.some((a) => a.ativo === 0) && avisos.every((a) => pessoas.has(String(a.autor_id)) && a.texto), 'avisos ativos e um encerrado');
  assert.ok(avisos.some((a) => a.alvo === 'equipe') && avisos.some((a) => pessoas.has(String(a.alvo))), 'aviso para a equipe e para uma pessoa');
  const agenda = e.db.all('SELECT * FROM agenda');
  for (const a of agenda) {
    assert.ok(pessoas.has(String(a.usuario_id)) && R.ehData(a.data) && /^([01]\d|2[0-3]):[0-5]\d$/.test(a.hora) && a.titulo && a.duracao_min > 0, `agenda ${a.id}`);
    assert.ok(['compromisso', 'audiencia', 'reuniao'].includes(a.tipo) && (!a.caso_id || e.caso(a.caso_id)), `agenda ${a.id}: tipo e caso`);
    assert.ok(a.data >= e.hoje && R.uteisEntre(e.hoje, a.data) <= 15, `agenda ${a.id}: fora das próximas semanas (${a.data})`);
  }
  for (const tipo of ['compromisso', 'audiencia', 'reuniao']) assert.ok(agenda.some((a) => a.tipo === tipo), `agenda com ${tipo}`);
  assert.ok(agenda.filter((a) => a.usuario_id === '905').length >= 3 && agenda.some((a) => a.data === e.hoje), 'agenda da Dra. Beatriz e compromissos de hoje');
  // follow-ups do comercial: de hoje, atrasados e futuros; automáticos e manuais; feitos e cancelado
  const follow = e.db.all('SELECT * FROM followups');
  for (const w of follow) {
    assert.ok(e.caso(w.caso_id) && pessoas.has(String(w.responsavel_id)) && w.responsavel_nome && w.cliente && w.oque && w.canal, `follow-up ${w.id}`);
    assert.ok(/^\d{4}-\d{2}-\d{2}(T.+Z)?$/.test(w.quando) && ['aberto', 'feito', 'cancelado'].includes(w.status), `follow-up ${w.id}: quando e situação`);
    assert.equal(!!w.feito_em, w.status === 'feito', `follow-up ${w.id}: feito`);
  }
  const quandoDia = (w) => (w.quando.length === 10 ? w.quando : R.hojeBR(new Date(w.quando)));
  const abertos = follow.filter((w) => w.status === 'aberto');
  assert.ok(abertos.filter((w) => quandoDia(w) === e.hoje).length >= 3 && abertos.filter((w) => quandoDia(w) < e.hoje).length >= 2 && abertos.filter((w) => quandoDia(w) > e.hoje).length >= 3, 'follow-ups de hoje, atrasados e futuros');
  assert.ok(follow.some((w) => w.auto === 1) && follow.some((w) => w.auto === 0) && follow.filter((w) => w.status === 'feito').length >= 2 && follow.some((w) => w.status === 'cancelado'), 'automáticos, manuais, feitos e cancelado');
  // tempos: tempo indireto de cada advogado em todas as categorias
  for (const p of Demo.PERSONAS.filter((x) => x.perfil === 'advogado')) {
    const categorias = new Set(e.db.all('SELECT categoria FROM tempos WHERE usuario_id = ?', p.id).map((l) => l.categoria));
    assert.deepEqual([...categorias].sort(), ['audiencia', 'conferencia', 'ia', 'peca', 'reuniao'], `tempos de ${p.nome}`);
  }
  for (const l of e.db.all('SELECT * FROM tempos')) assert.ok(pessoas.has(String(l.usuario_id)) && l.minutos > 0 && (!l.prazo_id || prazos.has(l.prazo_id)), `tempo ${l.id}`);
  // conversas das IAs: Caroline e Fernanda, com gente esperando por humano
  const conversas = e.db.all('SELECT * FROM ia_conversas ORDER BY id');
  assert.ok(conversas.some((k) => k.ia === 'caroline') && conversas.some((k) => k.ia === 'fernanda'), 'conversas das duas IAs');
  assert.ok(conversas.filter((k) => k.estado === 'aguarda_humano' && k.aguarda_desde).length >= 2, 'conversas aguardando humano');
  for (const k of conversas) {
    const d = e.caso(k.caso_id), msgs = e.db.all('SELECT * FROM ia_mensagens WHERE conversa_id = ? ORDER BY id', k.id);
    assert.ok(d && k.cliente && /^55\d{10,11}$/.test(k.telefone), `conversa ${k.id}: caso, cliente e telefone`);
    assert.equal(FUNIL_POR_ID.get(Number(d.CATEGORY_ID)), k.ia === 'fernanda' ? 'Trabalhista' : 'Indicações', `conversa ${k.id}: a IA do funil`);
    assert.ok(msgs.length >= 3 && msgs.every((m) => ['ia', 'cliente', 'humano'].includes(m.de) && m.texto), `conversa ${k.id}: mensagens`);
    for (let i = 1; i < msgs.length; i++) assert.ok(ms(msgs[i].quando) >= ms(msgs[i - 1].quando), `conversa ${k.id}: mensagens fora de ordem`);
    assert.equal(k.atualizado_em, msgs[msgs.length - 1].quando, `conversa ${k.id}: atualizada na última mensagem`);
  }
});

test('VITRINE: cada chave aponta para o registro que o documento mostra aberto (ids e nomes não mudam)', async (t) => {
  const e = await exemplo(t), V = Demo.VITRINE, dic = await e.bx.dic();
  const nome = (codigo, d) => (new Map(dic.listas[codigo].map((i) => [String(i.id), i.nome]))).get(String(d[dx(codigo)])) || '';
  assert.deepEqual({ ...V }, {
    prazoId: 1, casoId: 1001, casoTrabId: 1002, casoConferenciaId: 1003, casoUrgenteId: 1004, casoAnuenciaId: 1005, casoDiligenciaId: 1006, diligenciaId: 1007, publicacaoId: 1008,
    faturaVencidaId: 1009, chamadoId: 1010, casoAcordoId: 1011, parcelaAtrasadaId: 1012, casoPrecificarId: 1013, casoRevisaoId: 1014, leadHumanoId: 1015, casoAtrasadoId: 1016,
    leadContratoId: 1017, despesaAgendadaId: 1018, casoRepasseId: 1019, parcelaRepasseId: 1020, casoRetornoId: 1021, diligenciaEntregueId: 1022, prazoRevisaoId: 2, prazoAtrasadoId: 3,
    prazoAutoId: 4, consultaId: 1, conversaId: 1, conversaTrabId: 2, conversaHumanoId: 3, followupId: 1,
  });
  const negocio = (chave, funil, etapa, inicioDoTitulo) => {
    const d = e.f.negocios.get(V[chave]);
    assert.ok(d, `${chave}: o negócio ${V[chave]} não existe`);
    assert.deepEqual([FUNIL_POR_ID.get(Number(d.CATEGORY_ID)), e.etapa(d).nome], [funil, etapa], chave);
    if (inicioDoTitulo) assert.ok(d.TITLE.startsWith(inicioDoTitulo), `${chave}: "${d.TITLE}" não começa com "${inicioDoTitulo}"`);
    return d;
  };
  const contato = (d) => { const c = e.f.contatos.get(Number(d.CONTACT_ID)); return [c.NAME, c.LAST_NAME].filter(Boolean).join(' '); };
  const ana = negocio('casoId', 'Indicações', 'Protocolada · processo ativo', 'Ana Carolina Prado');
  assert.deepEqual([contato(ana), String(ana[dx('ADVOGADO')]), nome('TESE', ana), nome('FASE', ana), e.f.empresas.get(Number(ana.COMPANY_ID)).TITLE], ['Ana Carolina Prado', '905', 'Revisão de veículos', 'Contestação e réplica', 'Revisa Mais Consultoria']);
  const marcos = negocio('casoTrabId', 'Trabalhista', 'Pasta com a advogada', 'Marcos Antônio Silva');
  assert.deepEqual([String(marcos[dx('ADVOGADO')]), String(marcos[dx('COMERCIAL')]), marcos[dx('RECLAMADA')], marcos[dx('ACEITEEM')] || ''], ['907', '906', 'Transportes Alfa Ltda.', '']);
  const carla = negocio('casoConferenciaId', 'Indicações', 'Com o advogado · conferência', 'Carla M. Ribeiro');
  assert.deepEqual([String(carla[dx('ADVOGADO')]), carla[dx('NUMERO')].slice(-4)], ['905', '0981']);
  const otavio = negocio('casoUrgenteId', 'Indicações', 'Com o advogado · conferência', 'Otávio B. Ramos');
  assert.deepEqual([nome('TESE', otavio), String(otavio[dx('URGENTE')]), otavio[dx('NUMERO')].slice(-4)], ['Busca e apreensão', '1', '0979']);
  const joao = negocio('casoAnuenciaId', 'Indicações', 'Aguardando anuência do cliente', 'João P. Lima');
  assert.deepEqual([nome('ANURESP', joao), Number(joao[dx('LEMBRETES')]), joao[dx('NUMERO')].slice(-4)], ['Sem resposta', 2, '0986']);
  assert.ok(Math.abs(e.agoraMs - ms(joao[dx('MSG1EM')]) - 72 * 3600000) < 60000, 'João P. Lima recebeu a mensagem 1 há 72 horas');
  negocio('casoDiligenciaId', 'Indicações', 'Protocolada · processo ativo', 'Maria A. Souza');
  const dil = negocio('diligenciaId', 'Diligências da parceira', 'Com o advogado · validando');
  assert.deepEqual([Number(dil[dx('CASO')]), nome('CONCLUSAO', dil), nome('DECISAO', dil), JSON.parse(dil[dx('TENTATIVAS')]).tentativas.length], [V.casoDiligenciaId, 'Pedido de baixa', 'Pendente', 4]);
  const pub = negocio('publicacaoId', 'Publicações', 'Pendente');
  assert.deepEqual([nome('FONTE', pub), diaDe(pub[dx('PUBEM')])], ['DJE-RS', e.hoje]);
  const vencida = negocio('faturaVencidaId', 'Faturas', 'Vencida');
  assert.deepEqual([e.f.empresas.get(Number(vencida.COMPANY_ID)).TITLE, entre(diaDe(vencida[dx('VENCE')]), e.hoje)], ['Crédito Justo Assessoria', 13]);
  const chamado = negocio('chamadoId', 'Chamados', 'Aberto');
  assert.deepEqual([chamado[dx('NUMERO')], chamado[dx('RESP1EM')] || ''], ['CH-0234', '']);
  const acordo = negocio('casoAcordoId', 'Trabalhista', 'Protocolada · processo ativo', 'Priscila R. Dias');
  assert.deepEqual([dinheiro(acordo[dx('ACVALOR')]), Number(acordo[dx('ACPARC')])], [12000, 4]);
  const atrasada = negocio('parcelaAtrasadaId', 'Faturas', 'Vencida');
  assert.deepEqual([Number(atrasada[dx('CASO')]), atrasada[dx('PARCELA')], entre(diaDe(atrasada[dx('VENCE')]), e.hoje)], [V.casoAcordoId, '2/4', 2]);
  const precificar = negocio('casoPrecificarId', 'Indicações', 'Aguardando precificação');
  assert.deepEqual([nome('TESE', precificar), nome('ORCSIT', precificar)], ['Defesa da empresa', 'Aguardando']);
  negocio('casoRevisaoId', 'Indicações', 'Protocolada · processo ativo', 'Joana L. Mota');
  negocio('leadHumanoId', 'Trabalhista', 'Em qualificação', 'Juliana A. Neves');
  const nelson = negocio('casoAtrasadoId', 'Indicações', 'Protocolada · processo ativo', 'Nelson G. Batista');
  assert.equal(String(nelson[dx('ADVOGADO')]), '910');
  const contrato = negocio('leadContratoId', 'Trabalhista', 'Contrato enviado', 'Mateus A. Silva');
  assert.ok(contrato[dx('CONTENVEM')] && !contrato[dx('CONTASSEM')] && Math.abs(e.agoraMs - ms(contrato[dx('CONTENVEM')]) - 24 * 3600000) < 60000, 'contrato enviado há 24h e ainda sem assinatura');
  const folha = negocio('despesaAgendadaId', 'Despesas', 'Agendada', 'Folha de salários');
  assert.deepEqual([nome('DESPCAT', folha), Number(folha.OPPORTUNITY)], ['Folha e encargos', 78400]);
  negocio('casoRepasseId', 'Trabalhista', 'Protocolada · processo ativo', 'Sérgio T. Lima');
  const repasse = negocio('parcelaRepasseId', 'Faturas', 'Recebida · aguardando repasse');
  assert.deepEqual([Number(repasse[dx('CASO')]), repasse[dx('PARCELA')]], [V.casoRepasseId, '4/6']);
  negocio('casoRetornoId', 'Indicações', 'Protocolada · processo ativo', 'José P. Lima');
  const entregue = negocio('diligenciaEntregueId', 'Diligências da parceira', 'Com o advogado · validando');
  assert.deepEqual([Number(entregue[dx('CASO')]), nome('CONCLUSAO', entregue), Object.keys(JSON.parse(entregue[dx('TENTATIVAS')]).itens).length], [V.casoRetornoId, 'Entrega dos documentos', 2]);

  const prazo = (id) => e.db.get('SELECT * FROM prazos WHERE id = ?', id);
  const p1 = prazo(V.prazoId);
  assert.deepEqual([p1.caso_id, p1.tipo, p1.prioridade, p1.status, p1.data_interna, p1.advogado_id, p1.revisao, p1.cliente], [V.casoId, 'Réplica', 'P1', 'aberto', e.hoje, '905', 'validada', 'Ana C. Prado']);
  const p2 = prazo(V.prazoRevisaoId);
  assert.deepEqual([p2.caso_id, p2.tipo, p2.status, p2.revisao, p2.cliente], [V.casoRevisaoId, 'Apelação', 'com_supervisor', 'enviada', 'Joana L. Mota']);
  const p3 = prazo(V.prazoAtrasadoId);
  assert.deepEqual([p3.caso_id, p3.tipo, p3.status, p3.advogado_nome, p3.data_interna < e.hoje], [V.casoAtrasadoId, 'Contestação', 'aberto', 'Dr. Rodrigo Pires', true]);
  const p4 = prazo(V.prazoAutoId);
  assert.deepEqual([p4.tipo, p4.auto, p4.status, p4.cliente, p4.data_interna], ['Dar andamento', 1, 'aberto', 'Lia F. Couto', e.hoje]);
  const parado = e.caso(p4.caso_id);
  assert.ok(entre(diaDe(parado[dx('ULTMOVEM')]), e.hoje) > 60, 'o processo do prazo automático está parado há mais de 60 dias');
  const consulta = e.db.get('SELECT * FROM consultas WHERE id = ?', V.consultaId);
  assert.deepEqual([consulta.prazo_id, consulta.caso_id, consulta.status, consulta.autor_id], [V.prazoRevisaoId, V.casoRevisaoId, 'aguardando', '905']);
  const conversa = (id) => e.db.get('SELECT * FROM ia_conversas WHERE id = ?', id);
  assert.deepEqual([conversa(V.conversaId).caso_id, conversa(V.conversaId).ia, conversa(V.conversaId).estado, conversa(V.conversaId).cliente], [V.casoId, 'caroline', 'aguarda_humano', 'Ana C. Prado']);
  assert.deepEqual([conversa(V.conversaTrabId).caso_id, conversa(V.conversaTrabId).ia], [V.casoTrabId, 'fernanda']);
  assert.deepEqual([conversa(V.conversaHumanoId).caso_id, conversa(V.conversaHumanoId).ia, conversa(V.conversaHumanoId).estado], [V.leadHumanoId, 'fernanda', 'aguarda_humano']);
  assert.ok(ms(conversa(V.conversaId).aguarda_desde) < ms(conversa(V.conversaHumanoId).aguarda_desde), 'Ana C. Prado espera há mais tempo: é a primeira da fila');
  const follow = e.db.get('SELECT * FROM followups WHERE id = ?', V.followupId);
  assert.deepEqual([follow.caso_id, follow.oque, follow.auto, follow.status, R.hojeBR(new Date(follow.quando))], [V.leadContratoId, 'Cobrar assinatura', 1, 'aberto', e.hoje]);
});

// Logo depois da meia-noite o "já aconteceu hoje" cabe em poucos segundos: a espera de Ana tem menos de um minuto, e o piso de
// 1 minuto da espera de Juliana a punha à frente de Ana na fila da IA.
test('logo depois da meia-noite, Ana C. Prado continua a primeira da fila da IA: Juliana A. Neves nunca espera mais do que ela, e as duas esperas são de hoje, nunca do futuro', async (t) => {
  const V = Demo.VITRINE;
  for (const quando of ['2026-12-14T03:00:01.000Z', '2026-12-14T03:00:20.000Z', '2026-12-14T03:01:30.000Z', '2026-12-14T03:04:00.000Z', '2026-12-14T03:20:00.000Z', SEGUNDA]) {
    const e = await exemplo(t, quando);
    const desde = (id) => e.db.get('SELECT aguarda_desde FROM ia_conversas WHERE id = ?', id).aguarda_desde;
    const ana = desde(V.conversaId), juliana = desde(V.conversaHumanoId);
    assert.ok(ms(ana) < ms(juliana), `${quando}: Ana C. Prado espera desde ${ana}, antes de Juliana A. Neves (${juliana})`);
    for (const v of [ana, juliana]) assert.ok(ms(v) <= e.agoraMs && R.hojeBR(new Date(v)) === e.hoje, `${quando}: a espera começa hoje e não no futuro (${v})`);
  }
});

// ---------- criação ----------
test('duas criações dão estados independentes e, com o mesmo relógio, exatamente os mesmos dados', async (t) => {
  const a = await exemplo(t), b = await exemplo(t);
  assert.notEqual(a.db, b.db);
  assert.notEqual(a.f, b.f);
  const foto = (e) => JSON.stringify({
    negocios: e.negocios, contatos: [...e.f.contatos.values()], empresas: [...e.f.empresas.values()], comentarios: [...e.f.comentarios.values()],
    pastas: [...e.f.pastas.values()].map((p) => [p.ID, p.NAME, p.PARENT_ID]), arquivos: [...e.f.arquivos.values()].map((x) => [x.ID, x.NAME, x.PARENT_ID, x.SIZE, x.CREATE_TIME]),
    banco: ['colaboradores', 'config', 'prazos', 'eventos', 'consultas', 'consulta_msgs', 'avisos', 'agenda', 'followups', 'providencias', 'tempos', 'anexos', 'ia_conversas', 'ia_mensagens']
      .map((tabela) => a.db === e.db || b.db === e.db ? e.db.all(`SELECT * FROM ${tabela} ORDER BY 1`) : []),
  });
  const antes = foto(b);
  assert.equal(foto(a), antes, 'sem sorteio: a mesma data dá o mesmo conjunto');
  // mexer em uma criação não chega à outra
  a.f.negocios.get(Demo.VITRINE.casoId).TITLE = 'mudou';
  a.f.arquivo(IDS.drive.Clientes, 'solto.pdf', Buffer.from('%PDF-1.4'));
  a.f.comentario(Demo.VITRINE.casoId, 'anotação nova', { autorId: '905' });
  await a.bx.mudarNegocio(Demo.VITRINE.casoTrabId, { [dx('RESUMO')]: 'outro resumo' });
  a.db.run('DELETE FROM prazos WHERE id = ?', Demo.VITRINE.prazoId);
  a.db.ins('avisos', { autor_id: '902', autor_nome: 'Carlos Mendes', alvo: 'equipe', texto: 'só nesta criação', ativo: 1, criado_em: SEGUNDA });
  assert.equal(foto(b), antes, 'a segunda criação ficou como estava');
  assert.notEqual(foto(a), antes);
  // relógio diferente, datas diferentes: tudo é relativo ao dia
  const c = await exemplo(t, '2027-02-10T15:00:00.000Z');
  assert.equal(c.db.get('SELECT data_interna d FROM prazos WHERE id = ?', Demo.VITRINE.prazoId).d, '2027-02-10');
  assert.equal(c.negocios.length, b.negocios.length, 'o mesmo elenco em outro dia');
});

test('criar roda em menos de meio segundo', async () => {
  const tempos = [];
  for (let i = 0; i < 3; i++) {
    const inicio = process.hrtime.bigint();
    const r = await Demo.criar({ relogio: () => new Date(SEGUNDA), extensoes: [] });
    tempos.push(Number(process.hrtime.bigint() - inicio) / 1e6);
    r.db.fechar();
  }
  // a melhor de três: a máquina dos testes roda outras coisas ao mesmo tempo
  assert.ok(Math.min(...tempos) < 500, `tempos de criação (ms): ${tempos.map((x) => x.toFixed(0)).join(', ')}`);
});

// ---------- extensões dos módulos ----------
test('extensões: rodam em ordem alfabética com o estado do exemplo; a que falha é pulada, relatada em falhas e no console, e o exemplo abre', async (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-demo-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  const grava = (nome, corpo) => fs.writeFileSync(path.join(pasta, nome), `'use strict';\n${corpo}\n`);
  grava('a_primeira.js', `module.exports = (s) => {
    const faltam = ['f', 'db', 'bx', 'relogio', 'hoje', 'dia', 'util', 'P', 'empresas', 'casos'].filter((k) => s[k] === undefined);
    if (faltam.length) throw new Error('faltou no estado: ' + faltam.join(', '));
    s.db.ins('avisos', { autor_id: '902', autor_nome: s.P['902'].nome, alvo: 'equipe', ativo: 1, criado_em: s.relogio().toISOString(),
      texto: ['a_primeira', s.hoje, s.dia(1), s.util(1), s.empresas['Revisa Mais Consultoria'], Object.keys(s.casos).length > 100, s.f.negocios.has(1001)].join('|') });
  };`);
  grava('b_com_defeito.js', "module.exports = () => { throw new Error('defeito de propósito'); };");
  grava('c_assincrona.js', `module.exports = async (s) => {
    await new Promise((ok) => setImmediate(ok));
    const antes = s.db.all("SELECT texto FROM avisos WHERE texto LIKE 'a_primeira|%'").length;
    s.db.ins('avisos', { autor_id: '902', autor_nome: 'Carlos Mendes', alvo: 'equipe', ativo: 1, criado_em: s.relogio().toISOString(), texto: 'c_assincrona depois de ' + antes });
  };`);
  grava('d_recusa.js', "module.exports = async () => { await null; throw new Error('recusou depois'); };");
  grava('e_nao_e_funcao.js', "module.exports = { montar() {} };");
  grava('f_sintaxe.js', 'module.exports = (s) => { isto não é javascript');
  fs.writeFileSync(path.join(pasta, 'leia.txt'), 'não é extensão');
  fs.mkdirSync(path.join(pasta, 'subpasta.js'));

  const erros = t.mock.method(console, 'error', () => {});
  const agora = new Date(SEGUNDA);
  const r = await Demo.criar({ relogio: () => new Date(agora), pasta });
  t.after(() => r.db.fechar());
  assert.deepEqual(r.falhas.map((x) => x.arquivo), ['b_com_defeito.js', 'd_recusa.js', 'e_nao_e_funcao.js', 'f_sintaxe.js']);
  assert.deepEqual(r.falhas.slice(0, 2).map((x) => x.erro), ['defeito de propósito', 'recusou depois']);
  for (const x of r.falhas) assert.ok(typeof x.erro === 'string' && x.erro.length > 0, `${x.arquivo}: a falha diz o que houve`);
  const ditos = erros.mock.calls.map((c) => c.arguments.map(String).join(' '));
  for (const x of r.falhas) assert.ok(ditos.some((linha) => linha.includes(x.arquivo)), `console.error cita ${x.arquivo}`);
  assert.equal(ditos.length, r.falhas.length, 'um aviso por extensão que falhou');
  // as que funcionam rodaram, na ordem, com o estado prometido
  const avisos = r.db.all("SELECT texto FROM avisos WHERE texto LIKE 'a_primeira|%' OR texto LIKE 'c_assincrona%' ORDER BY id").map((l) => l.texto);
  assert.deepEqual(avisos, [`a_primeira|2026-12-14|2026-12-15|2026-12-15|${[...r.f.empresas.values()].find((x) => x.TITLE === 'Revisa Mais Consultoria').ID}|true|true`, 'c_assincrona depois de 1']);
  // o exemplo abriu inteiro mesmo assim
  assert.ok(r.f.negocios.has(Demo.VITRINE.casoId) && r.db.get('SELECT COUNT(*) n FROM prazos').n >= 40);
  assert.equal(r.personas.length, 10);

  // extensoes: só as pedidas, pelo nome sem ".js"; pedir uma que não existe é relatado, sem derrubar
  const so = await Demo.criar({ relogio: () => new Date(agora), pasta, extensoes: ['c_assincrona', 'nao_existe'] });
  t.after(() => so.db.fechar());
  assert.deepEqual(so.falhas.map((x) => x.arquivo), ['nao_existe.js']);
  assert.deepEqual(so.db.all("SELECT texto FROM avisos WHERE texto LIKE 'a_primeira|%' OR texto LIKE 'c_assincrona%'").map((l) => l.texto), ['c_assincrona depois de 0']);
  const nenhuma = await Demo.criar({ relogio: () => new Date(agora), pasta, extensoes: [] });
  t.after(() => nenhuma.db.fechar());
  assert.deepEqual(nenhuma.falhas, []);
  // pasta de extensões que não existe: nenhuma extensão, nenhuma falha
  const semPasta = await Demo.criar({ relogio: () => new Date(agora), pasta: path.join(pasta, 'nao-existe') });
  t.after(() => semPasta.db.fechar());
  assert.deepEqual(semPasta.falhas, []);
});

test('as extensões de crm/demo rodam sem falha em cima da base e não desfazem a vitrine', async (t) => {
  const pasta = path.join(__dirname, '..', 'demo');
  const nomes = fs.existsSync(pasta) ? fs.readdirSync(pasta).filter((n) => n.endsWith('.js')).sort() : [];
  const r = await Demo.criar({ relogio: () => new Date(SEGUNDA) });
  t.after(() => r.db.fechar());
  assert.deepEqual(r.falhas, [], `extensão com defeito em crm/demo (existem: ${nomes.join(', ') || 'nenhuma'})`);
  const V = Demo.VITRINE;
  for (const [chave, id] of Object.entries(V)) {
    if (/^(caso|lead|diligencia|publicacao|fatura|chamado|parcela|despesa)/.test(chave)) assert.ok(r.f.negocios.has(id), `${chave}: negócio ${id}`);
  }
  assert.equal(r.db.get('SELECT caso_id FROM prazos WHERE id = ?', V.prazoId).caso_id, V.casoId);
  assert.equal(r.db.get('SELECT caso_id FROM ia_conversas WHERE id = ?', V.conversaId).caso_id, V.casoId);
  assert.equal(r.db.get('SELECT caso_id FROM followups WHERE id = ?', V.followupId).caso_id, V.leadContratoId);
  for (const l of r.db.all('SELECT id, caso_id FROM prazos')) assert.ok(r.f.negocios.has(Number(l.caso_id)), `prazo ${l.id}: caso ${l.caso_id}`);
});

test('extensões recebem os ajudantes de hora da base (as, em, jaHoje, ha): o que "já aconteceu hoje" nunca fica no futuro, sem cada uma reescrever a regra', async (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-demo-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  fs.writeFileSync(path.join(pasta, 'horas.js'), `'use strict';
module.exports = (s) => {
  const faltam = ['as', 'em', 'jaHoje', 'ha'].filter((k) => typeof s[k] !== 'function');
  if (faltam.length) throw new Error('faltou no estado: ' + faltam.join(', '));
  s.db.ins('avisos', { autor_id: '902', autor_nome: s.P['902'].nome, alvo: 'equipe', ativo: 1, criado_em: s.jaHoje('09:30'), texto: JSON.stringify({
    as: s.as(s.dia(-1), '10:15'), em: [s.em(s.dia(-2), '08:00'), s.em(s.hoje, '23:50')], jaHoje: [s.jaHoje('00:10'), s.jaHoje('09:30'), s.jaHoje('23:50')], ha: s.ha(90),
  }) });
};`);
  const ler = async (quando) => {
    const r = await Demo.criar({ relogio: () => new Date(quando), pasta });
    t.after(() => r.db.fechar());
    assert.deepEqual(r.falhas, []);
    return JSON.parse(r.db.get("SELECT texto FROM avisos WHERE autor_id = '902' AND texto LIKE '{%' ORDER BY id DESC").texto);
  };
  // À tarde (16h em Brasília): o que passou é a hora pedida; o que ainda não chegou fica em "agora".
  assert.deepEqual(await ler('2026-12-14T19:00:00.000Z'), {
    as: '2026-12-13T13:15:00.000Z', em: ['2026-12-12T11:00:00.000Z', '2026-12-14T19:00:00.000Z'],
    jaHoje: ['2026-12-14T03:10:00.000Z', '2026-12-14T12:30:00.000Z', '2026-12-14T19:00:00.000Z'], ha: '2026-12-14T17:30:00.000Z',
  });
  // De manhã (9h em Brasília): o dia até as 14h05 é espremido, na mesma ordem, entre a meia-noite e agora.
  const cedo = await ler('2026-12-14T12:00:00.000Z'), agora = Date.parse('2026-12-14T12:00:00.000Z'), meiaNoite = Date.parse('2026-12-14T03:00:00.000Z');
  const [h0010, h0930, h2350] = cedo.jaHoje.map(Date.parse);
  assert.ok(meiaNoite < h0010 && h0010 < h0930 && h0930 < h2350 && h2350 === agora, `jaHoje de manhã: ${cedo.jaHoje.join(', ')}`);
  assert.equal(cedo.em[1], cedo.jaHoje[2], 'em() de hoje é jaHoje()');
  assert.deepEqual([cedo.as, cedo.em[0], cedo.ha], ['2026-12-13T13:15:00.000Z', '2026-12-12T11:00:00.000Z', '2026-12-14T10:30:00.000Z']);
});

// ---------- o CRM de verdade em modo de exemplo ----------
test('o CRM montado com a fábrica real abre o modo de exemplo e responde /api/eu com cada persona', async (t) => {
  const a = await montar({ modulos: [], relogio: () => new Date(SEGUNDA) });
  t.after(() => a.fechar());
  const sem = await a.get('/api/eu', { usuario: 901, demo: true });
  assert.equal(sem.status, 200, JSON.stringify(sem.corpo));
  assert.deepEqual([sem.corpo.demo, sem.corpo.id, sem.corpo.persona], [true, '901', '']);
  assert.deepEqual(sem.corpo.personas.map((p) => [p.id, p.nome, p.perfil]), Demo.PERSONAS.map((p) => [p.id, p.nome, p.perfil]));
  for (const p of Demo.PERSONAS) {
    const r = await a.get('/api/eu', { usuario: 901, demo: true, persona: p.id });
    assert.equal(r.status, 200, `${p.id}: ${JSON.stringify(r.corpo)}`);
    assert.deepEqual([r.corpo.id, r.corpo.nome, r.corpo.perfil, r.corpo.demo, r.corpo.perfilReal], [p.id, p.nome, p.perfil, true, 'diretor'], `persona ${p.id}`);
    for (const modulo of Object.keys(R.MODULOS)) assert.equal(r.corpo.niveis[modulo], R.nivel(p.perfil, modulo) || '', `${p.id}: nível em ${modulo}`);
  }
  // quem não é da diretoria não entra no modo de exemplo: continua nos dados de verdade, como ele mesmo
  const beatriz = await a.get('/api/eu', { usuario: 905, demo: true, persona: 901 });
  assert.deepEqual([beatriz.status, beatriz.corpo.id, beatriz.corpo.demo], [200, '905', false]);
  // o exemplo não escreve no Bitrix24 nem no banco de verdade
  assert.equal(a.f.negocios.size, 0, 'nenhum negócio no Bitrix24 do CRM');
  assert.equal(a.db.get('SELECT COUNT(*) n FROM prazos').n, 0, 'nenhum prazo no banco do CRM');
});

// ---------- com o domínio ----------
test('domínio: todo negócio de cada funil passa pelo mapeador do funil dele, sem exceção e com os campos principais preenchidos', { skip: SEM_DOMINIO }, async (t) => {
  for (const quando of [SEGUNDA, '2026-12-19T15:00:00.000Z']) {
    const e = await exemplo(t, quando), c = await D.contexto({ bx: e.bx, db: e.db }, e.negocios);
    const cheio = (o, chaves, quem) => { for (const k of chaves) assert.ok(o[k] !== '' && o[k] !== 0 && o[k] !== null && o[k] !== undefined, `${quem}: "${k}" vazio`); };
    for (const funil of CASOS) for (const d of e.doFunil(funil)) {
      const k = D.caso(c, d), quem = `caso ${titulo(d)}`;
      cheio(k, ['id', 'funil', 'numero', 'titulo', 'tese', 'origem', 'etapa', 'etapaTipo', 'criadoEm'], quem);
      assert.equal(k.funil, funil, quem);
      assert.equal(k.trabalhista, funil === 'Trabalhista', quem);
      assert.equal(!!k.cliente, !!Number(d.CONTACT_ID), `${quem}: nome do cliente`);
      assert.equal(!!k.empresa, !!Number(d.COMPANY_ID), `${quem}: nome da parceira`);
      assert.equal(!!k.advogado, !!d[dx('ADVOGADO')], `${quem}: nome do advogado`);
      assert.equal(!!k.comercial, !!d[dx('COMERCIAL')], `${quem}: nome do comercial`);
      assert.ok(k.defesa || k.cliente, `${quem}: só a defesa da empresa não tem cliente`);
      assert.ok(k.docs.total === (k.trabalhista ? 9 : k.defesa ? 5 : 21) && k.docs.resolvidos <= k.docs.total, `${quem}: checklist ${k.docs.resolvidos}/${k.docs.total}`);
      const itens = D.checklist(c, d);
      assert.equal(itens.filter((i) => i.situacao !== 'pendente').length, k.docs.resolvidos, quem);
      for (const i of itens) assert.ok(i.situacao !== 'enviado' || i.arquivos.every((a) => a.id && a.nome && a.tamanho > 0 && a.em), `${quem}: arquivos de ${i.item}`);
      if (k.etapa === 'Protocolada · processo ativo' || k.etapa === 'Em defesa · processo ativo') {
        cheio(k, ['advogadoId', 'advogado', 'processo', 'tribunal', 'protocoladoEm', 'ultimaMovimentacao', 'faseEm', 'pastaId', 'resultado'], quem);
        cheio(k, [k.trabalhista ? 'faseDetalhe' : 'fase'], quem);
        assert.equal(k.docs.resolvidos, k.docs.total, `${quem}: processo ativo com documento pendente`);
      }
      if (k.defesa && k.enviadoEm) cheio(k.defesaDados, ['contra', 'autor', 'tipoAcao', 'arEm', 'prazoDefesa'], quem);
      if (k.trabalhista) { cheio(k.trab, ['campanha'], quem); assert.ok(k.trab.pedidos.length >= 1, `${quem}: tipo de pedido`); }
      if (k.trabalhista && k.etapa !== 'Novo lead') cheio(k.trab, ['vinculo', 'reclamada'], quem);
      if (k.trab.acordo.valor) cheio(k.trab.acordo, ['parcelas', 'perc'], quem);
      if (D.COM_ORCAMENTO && D.COM_ORCAMENTO.includes(k.tese)) assert.notEqual(k.orcamento.situacao, 'Não se aplica', `${quem}: tese com orçamento`);
      if (['Enviado', 'Aprovado', 'Recusado'].includes(k.orcamento.situacao)) cheio(k.orcamento, ['valor', 'em'], quem);
      if (k.anuencia.resposta === 'SIM' || k.anuencia.resposta === 'NÃO') cheio(k.anuencia, ['em'], quem);
    }
    for (const d of e.doFunil('Diligências da parceira')) {
      const x = D.diligencia(c, d), quem = `diligência ${titulo(d)}`;
      cheio(x, ['id', 'titulo', 'etapa', 'coluna', 'empresa', 'casoId', 'numeroCaso', 'advogado', 'pedido', 'vence', 'criadoEm'], quem);
      assert.ok(x.itens.length >= 1 && x.itens.every((i) => i.nome), quem);
      if (x.etapa !== 'Novo · dar ciência' && x.etapa !== 'Cancelado') cheio(x, ['cienciaEm', 'cienciaPor'], quem);
      if (['Com o advogado · validando', 'Cumprido e baixado', 'Baixado a pedido, com termo de risco'].includes(x.etapa)) cheio(x, ['conclusao', 'decisao'], quem);
      if (x.conclusao === 'Entrega dos documentos') assert.ok(x.itens.some((i) => i.arquivo && i.tamanho > 0 && i.em), `${quem}: entrega sem arquivo`);
      if (x.conclusao === 'Pedido de baixa') { cheio(x, ['motivoBaixa', 'riscoEm', 'riscoPor'], quem); assert.ok(x.tentativas.length >= 1 && x.tentativas.every((y) => y.data && y.meio && y.resultado), `${quem}: tentativas`); }
      if (x.etapa === 'Cumprido e baixado') assert.equal(x.decisao, 'Validado', quem);
      if (x.etapa === 'Baixado a pedido, com termo de risco') assert.equal(x.decisao, 'Baixa aprovada', quem);
    }
    for (const d of e.doFunil('Publicações')) {
      const x = D.publicacao(c, d), quem = `publicação ${titulo(d)}`;
      cheio(x, ['id', 'titulo', 'etapa', 'fonte', 'publicadaEm', 'texto', 'criadoEm'], quem);
      if (x.casoId) cheio(x, ['numeroCaso', 'advogado'], quem);
      if (x.etapa === 'Distribuída · prazo criado') cheio(x, ['casoId', 'cliente', 'advogadoId', 'distribuidoEm', 'prazoCriado'], quem);
    }
    for (const d of e.doFunil('Chamados')) {
      const x = D.chamado(c, d), quem = `chamado ${titulo(d)}`;
      cheio(x, ['id', 'numero', 'assunto', 'destino', 'etapa', 'empresa', 'abertoEm', 'abertoPor'], quem);
      if (x.etapa === 'Respondido' || x.etapa === 'Resolvido') cheio(x, ['primeiraResposta', 'responsavel'], quem);
    }
    for (const d of e.doFunil('Faturas')) {
      const x = D.fatura(c, d), quem = `fatura ${titulo(d)}`;
      cheio(x, ['id', 'titulo', 'etapa', 'tipo', 'valor', 'competencia', 'vence', 'criadoEm'], quem);
      if (x.tipo === 'Parcela de acordo') cheio(x, ['casoId', 'numeroCaso', 'cliente', 'parcela', 'honorarios'], quem); else cheio(x, ['empresa'], quem);
      if (x.etapa === 'Paga') cheio(x, ['pagoEm', 'valorPago'], quem);
      if (x.etapa === 'Recebida · aguardando repasse') cheio(x, ['recebidoEm', 'valorPago'], quem);
      if (x.tipo !== 'Parcela de acordo' && ['A vencer', 'Vence em breve'].includes(x.etapa)) cheio(x, ['boleto', 'pix', 'cobrancaAsaas'], quem);
    }
    for (const d of e.doFunil('Despesas')) {
      const x = D.despesa(c, d), quem = `despesa ${titulo(d)}`;
      cheio(x, ['id', 'titulo', 'etapa', 'valor', 'categoria', 'favorecido', 'recorrencia', 'competencia', 'vence', 'origem', 'criadoEm'], quem);
      if (x.etapa === 'Paga') cheio(x, ['pagoEm', 'valorPago'], quem);
      if (x.etapa === 'Agendada') cheio(x, ['agendadaPara'], quem);
    }
  }
});

test('domínio: no modo de exemplo os serviços de leitura respondem e as rotinas de etapa não têm o que mudar', { skip: SEM_DOMINIO }, async (t) => {
  const capturado = {};
  const a = await montar({ modulos: [], relogio: () => new Date(SEGUNDA), modulosExtras: { exemplo: (app) => { app.get('/api/exemplo/ctx', { livre: true }, async (ctx) => { capturado.ctx = ctx; return { ok: true }; }); } } });
  t.after(() => a.fechar());
  const ctxDe = async (persona) => {
    const r = await a.get('/api/exemplo/ctx', { usuario: 901, demo: true, persona });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    return capturado.ctx;
  };
  const V = Demo.VITRINE, diretor = await ctxDe(901), financeiro = await ctxDe(904), coordenador = await ctxDe(902), beatriz = await ctxDe(905), lucia = await ctxDe(906);
  // rotinas de etapa: as faturas e as despesas já nascem na etapa que a data pede
  const etapas = async (funil) => JSON.stringify((await financeiro.bx.negocios(funil, {})).map((d) => [d.ID, d.STAGE_ID]).sort());
  for (const [funil, servico] of [['Faturas', D.faturas], ['Despesas', D.despesas]]) {
    const antes = await etapas(funil);
    await servico.sincronizarEtapas(financeiro);
    assert.equal(await etapas(funil), antes, `${funil}: a rotina mudou a etapa de algum registro do exemplo`);
  }
  // prazos: cada advogado vê os seus; a página 12 abre
  const dela = await D.prazos.listar(beatriz, {});
  assert.ok(dela.length >= 20 && dela.every((p) => p.advogado_id === '905'), 'a advogada só vê os prazos dela');
  const todos = await D.prazos.listar(diretor, {});
  assert.ok(todos.length > dela.length && new Set(todos.map((x) => x.advogado_id)).size === 5, 'a diretoria vê os prazos dos cinco advogados');
  for (const situacao of ['hoje', 'atrasado', 'futuro', 'com_supervisor', 'cumprido', 'cancelado']) assert.ok(todos.some((x) => x.situacao === situacao), `prazo na situação "${situacao}"`);
  const p = await D.prazos.obter(beatriz, V.prazoId);
  assert.equal((p.prazo || p).id, V.prazoId);
  // histórico das pastas das páginas 13 e 19: em ordem, com o que o documento mostra
  for (const [id, minimo, titulos] of [[V.casoId, 12, ['Indicação recebida', 'Prazo cumprido com protocolo', 'Movimentação do processo']], [V.casoTrabId, 6, ['Contrato assinado digitalmente', 'Documentos completos']]]) {
    const h = await D.historico.doCaso(diretor, id);
    assert.ok(h.length >= minimo, `histórico do caso ${id}: ${h.length} itens`);
    for (let i = 1; i < h.length; i++) assert.ok(Date.parse(h[i].quando) >= Date.parse(h[i - 1].quando) - 1000, `histórico do caso ${id} fora de ordem`);
    for (const x of titulos) assert.ok(h.some((i) => i.titulo === x), `histórico do caso ${id}: "${x}"`);
  }
  // arquivos da pasta da página 13: o checklist inteiro e as outras categorias
  const { d: ana } = await D.casoPorId(diretor, V.casoId, { modulo: 'indicacoes' });
  const categorias = await D.arquivos.listar(diretor, ana);
  assert.equal(categorias.find((x) => x.categoria === 'Pedido da parceira').arquivos.length, 21);
  for (const categoria of ['Retornos da parceira', 'Juízo e decisões', 'Protocolos', 'Peças do escritório']) assert.ok((categorias.find((x) => x.categoria === categoria) || { arquivos: [] }).arquivos.length >= 1, `pasta da página 13: ${categoria}`);
  // a peça em revisão baixa; o comprovante de repasse baixa
  for (const id of [V.prazoId, V.prazoRevisaoId]) assert.ok(await D.revisao.arquivo(coordenador, id), `peça do prazo ${id}`);
  const anexo = diretor.db.get("SELECT * FROM anexos WHERE tipo = 'comprovante_repasse' ORDER BY id LIMIT 1");
  assert.ok(await D.anexos.baixar(financeiro, anexo.tipo, anexo.negocio_id), 'comprovante de repasse');
  // diligências, chamados, consultas, follow-ups e conversas das IAs
  const diligencias = await D.diligencias.listar(coordenador, {});
  assert.ok(diligencias.length >= 12 && diligencias.some((x) => x.id === V.diligenciaId), 'diligências');
  const aberta = await D.diligencias.obter(beatriz, V.diligenciaEntregueId);
  assert.ok((aberta.diligencia || aberta).itens.every((i) => i.arquivo), 'a diligência entregue tem os dois arquivos');
  assert.ok(await D.diligencias.arquivo(beatriz, V.diligenciaEntregueId, 1), 'o arquivo entregue baixa');
  const chamado = await D.chamados.obter(await ctxDe(903), V.chamadoId);
  assert.ok(chamado.conversa.length >= 1 && chamado.conversa[0].de === 'parceira', 'o chamado abre com a mensagem da parceira');
  assert.ok((await D.consultas.listar(coordenador, {})).some((q) => q.id === V.consultaId && q.status === 'aguardando'), 'consulta aguardando o supervisor');
  const follow = await D.followups.listar(lucia, {});
  for (const situacao of ['hoje', 'atrasado', 'futuro', 'feito', 'cancelado']) assert.ok(follow.some((w) => w.situacao === situacao), `follow-up ${situacao}`);
  const conversas = D.ia.listar(coordenador, {});
  assert.ok(conversas.length >= 3 && conversas.some((k) => k.id === V.conversaId), 'conversas das IAs');
  assert.ok(D.ia.conversa(coordenador, V.conversaId), 'a conversa da página 13 abre');
  // índice de produtividade plausível para os cinco advogados; acervo com as duas classes
  const indice = await D.tempo.indice(coordenador, { dias: 30 });
  assert.deepEqual(indice.map((x) => x.advogadoId).sort(), ['905', '907', '908', '909', '910']);
  for (const x of indice) assert.ok(x.indice >= 0.6 && x.indice <= 1.2 && x.n2 + x.n3 >= 5 && x.minIndireto.total > 0, `índice de ${x.nome}: ${x.indice}`);
  assert.ok(indice.find((x) => x.advogadoId === '905').indice > indice.find((x) => x.advogadoId === '910').indice, 'a Dra. Beatriz rende mais do que o Dr. Rodrigo, como no documento');
  for (const classe of D.acervo.CLASSES) assert.ok((await D.acervo.listar(beatriz, classe)).length >= 15, `acervo: ${classe}`);
});

test('domínio: as teses que passam por orçamento no exemplo são as de D.COM_ORCAMENTO — todas elas, e nenhuma outra', { skip: SEM_DOMINIO }, async (t) => {
  const e = await exemplo(t), dic = await e.bx.dic();
  const nome = (codigo, d) => (new Map(dic.listas[codigo].map((i) => [String(i.id), i.nome]))).get(String(d[dx(codigo)])) || '';
  const ETAPAS_DO_ORCAMENTO = ['Aguardando precificação', 'Orçamento para aprovar', 'Orçamento recusado'];
  const comOrcamento = new Set();
  for (const d of e.doFunil('Indicações')) {
    const tese = nome('TESE', d), situacao = nome('ORCSIT', d), passou = dinheiro(d[dx('ORCVALOR')]) > 0 || ETAPAS_DO_ORCAMENTO.includes(e.etapa(d).nome);
    assert.ok(tese && situacao, `${titulo(d)}: tese "${tese}", orçamento "${situacao}"`);
    assert.equal(situacao !== 'Não se aplica', D.COM_ORCAMENTO.includes(tese), `${titulo(d)}: tese "${tese}" com orçamento "${situacao}"`);
    if (passou) { assert.ok(D.COM_ORCAMENTO.includes(tese), `${titulo(d)}: "${tese}" passou por orçamento (${e.etapa(d).nome}) sem ser tese com orçamento`); comOrcamento.add(tese); }
  }
  assert.deepEqual([...comOrcamento].sort(), [...D.COM_ORCAMENTO].sort(), 'toda tese com orçamento do domínio aparece orçada no exemplo');
});

test('domínio: a mensagem do exemplo para a parceira em "Cliente respondeu NÃO" é a que a transição anuencia-nao grava', { skip: SEM_DOMINIO }, async (t) => {
  // A transição de verdade, no Bitrix24 de mentira do CRM: a mensagem que ela grava é a referência.
  const a = await montar({ modulos: [], relogio: () => new Date(SEGUNDA), modulosExtras: {
    tanuencia: (app) => { app.post('/api/tanuencia/nao', { livre: true }, async (ctx) => D.transicao(ctx, ctx.corpo.id, 'anuencia-nao', {})); },
  } });
  t.after(() => a.fechar());
  const { MARCA_DEXSATA } = require('../dominio/base');
  const id = a.f.novo('Indicações', 'Aguardando anuência do cliente', { TITLE: 'Cliente do teste — anuência', TESE: 'Revisão de veículos', COMPANY_ID: a.empresas['Revisa Mais Consultoria'], ANURESP: 'Sem resposta' });
  const r = await a.post('/api/tanuencia/nao', { id }, { usuario: 903 });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const gravadas = [...a.f.comentarios.values()].filter((c) => Number(c.ENTITY_ID) === Number(id) && c.COMMENT.startsWith(`${MARCA_DEXSATA} `)).map((c) => c.COMMENT);
  assert.equal(gravadas.length, 1, 'a transição deixa uma mensagem para a parceira');
  assert.match(gravadas[0], /fica pendente/, 'o NÃO não encerra o pedido');
  // No exemplo: cada caso em "Cliente respondeu NÃO" com parceira tem exatamente essa mensagem.
  const e = await exemplo(t), naos = e.naEtapa('Indicações', 'Cliente respondeu NÃO').filter((d) => Number(d.COMPANY_ID));
  assert.ok(naos.length >= 1, 'há caso em "Cliente respondeu NÃO" no exemplo');
  for (const d of naos) {
    const doCaso = [...e.f.comentarios.values()].filter((c) => Number(c.ENTITY_ID) === Number(d.ID) && c.COMMENT.startsWith(`${MARCA_DEXSATA} `)).map((c) => c.COMMENT);
    assert.deepEqual(doCaso, gravadas, `${titulo(d)}: a mensagem para a parceira`);
  }
});
