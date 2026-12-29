'use strict';
// Perfis de acesso personalizados: quais telas cada perfil (ou cada pessoa) abre e com que alcance.
//
// Uma regra só: em cada tela a pessoa age COMO um dos perfis do mapa (lib/regras.js), e quem diz qual é este arquivo. O perfil
// base (colaboradores.perfil) vale em toda tela que ninguém mexeu. Uma tela mexida guarda o id de uma opção: "nenhum" fecha a
// tela (403 em todas as rotas dela) e as outras dizem o perfil que vale ali (como) e, se for o caso, que ali só se consulta
// (soVer: todo POST é recusado). Assim nenhum módulo precisa conhecer os perfis personalizados: ele continua lendo ctx.u.perfil,
// e cada combinação possível é a de um perfil que já existe e já é testado naquela tela.
//
// Onde fica: perfis_acesso (uma linha por perfil criado, id "p1", "p2"…; e, com o id do próprio perfil, o que a diretoria mudou
// num dos perfis do escritório), colaboradores.perfil_acesso (vazio = o perfil base) e colaboradores.ajustes (exceções da pessoa).
// A diretoria não se personaliza: abre tudo, sempre, para ninguém se trancar do lado de fora. "Perfis e permissões" fica com ela.
const { Erro } = require('../bitrix');
const R = require('../../lib/regras');

const NENHUM = { id: 'nenhum', rotulo: 'Sem acesso' };
const op = (id, rotulo, como, soVer) => Object.freeze({ id, rotulo, como, soVer: soVer === true });
const PROPRIOS_ADV = op('proprios', 'Só os casos em que é advogado(a)', 'advogado');
const PROPRIOS_COM = op('proprios_comercial', 'Só os casos em que é comercial', 'comercial');
const TRABALHISTA = [PROPRIOS_ADV, op('ver', 'Vê todos, sem mudar', 'coord_adm', true), op('comercial', 'Trabalha todos, com a própria agenda (comercial)', 'comercial'), op('total', 'Acesso completo', 'coord_tecnico')];

// padrao: o que cada perfil do escritório tem nesta tela sem personalização, na ordem de NATIVOS (coord. técnico, coord. adm.,
// financeiro, advogado, comercial). O teste confere esta coluna com as regras das rotas e com o menu.
const NATIVOS = R.INTERNOS.filter((p) => p !== 'diretor');
const TELAS = [
  { id: 'prazos', grupo: 'Operação', nome: 'Meus prazos', padrao: ['total', 'ver', 'nenhum', 'proprios', 'ver'],
    opcoes: [op('proprios', 'Só os próprios prazos', 'advogado'), op('ver', 'Vê todos, sem mudar', 'coord_adm', true), op('total', 'Acesso completo', 'coord_tecnico')] },
  { id: 'pastas', grupo: 'Operação', nome: 'Pastas dos clientes', padrao: ['total', 'atende', 'nenhum', 'proprios', 'nenhum'],
    opcoes: [PROPRIOS_ADV, op('ver', 'Vê todas, sem mudar', 'coord_adm', true), op('atende', 'Vê todas e cuida do atendimento', 'coord_adm'), op('total', 'Acesso completo', 'coord_tecnico')] },
  { id: 'indicacoes', grupo: 'Operação', nome: 'Funil de indicações', padrao: ['total', 'ver', 'nenhum', 'nenhum', 'nenhum'],
    opcoes: [op('ver', 'Acompanha, sem decidir', 'coord_adm', true), op('total', 'Acesso completo', 'coord_tecnico')] },
  { id: 'acervo', grupo: 'Operação', nome: 'Jurisprudências e modelos', padrao: ['total', 'nenhum', 'nenhum', 'ver', 'nenhum'],
    opcoes: [op('ver', 'Consulta e baixa', 'advogado', true), op('total', 'Consulta, envia e apaga', 'coord_tecnico')] },
  { id: 'publicacoes', grupo: 'Operação', nome: 'Publicações e distribuição', padrao: ['total', 'nenhum', 'nenhum', 'nenhum', 'nenhum'],
    opcoes: [op('ver', 'Só consulta', 'coord_tecnico', true), op('total', 'Acesso completo', 'coord_tecnico')] },
  { id: 'anuencias', grupo: 'Operação', nome: 'Anuências e documentos', padrao: ['nenhum', 'atende', 'nenhum', 'nenhum', 'nenhum'],
    opcoes: [op('ver', 'Só consulta', 'coord_adm', true), op('atende', 'Cuida das anuências, sem cancelar', 'coord_adm'), op('total', 'Acesso completo, com cancelamento', 'diretor')] },
  { id: 'cadastro', grupo: 'Operação', nome: 'Cadastro manual', padrao: ['total', 'total', 'nenhum', 'nenhum', 'comercial'],
    opcoes: [op('comercial', 'Só casos trabalhistas', 'comercial'), op('total', 'Todas as teses', 'coord_tecnico')] },
  { id: 'funil', grupo: 'Tese trabalhista', nome: 'Funil trabalhista', padrao: ['total', 'ver', 'nenhum', 'proprios', 'comercial'], opcoes: TRABALHISTA },
  { id: 'followup', grupo: 'Tese trabalhista', nome: 'Agenda de follow-up', padrao: ['total', 'ver', 'nenhum', 'proprios', 'comercial'], opcoes: TRABALHISTA },
  { id: 'trabalhista', grupo: 'Tese trabalhista', nome: 'Pasta trabalhista', padrao: ['total', 'atende', 'nenhum', 'proprios', 'comercial'],
    opcoes: [PROPRIOS_ADV, op('ver', 'Vê todas, sem mudar', 'coord_adm', true), op('atende', 'Vê todas e cuida do atendimento', 'coord_adm'), op('comercial', 'Trabalha todas (comercial)', 'comercial'), op('total', 'Acesso completo', 'coord_tecnico')] },
  { id: 'acordos', grupo: 'Tese trabalhista', nome: 'Acordos e repasses', padrao: ['ver', 'ver', 'total', 'proprios', 'proprios_comercial'],
    opcoes: [PROPRIOS_ADV, PROPRIOS_COM, op('ver', 'Vê todos, sem mudar', 'coord_adm', true), op('total', 'Acesso completo', 'financeiro')] },
  { id: 'executiva', grupo: 'Gestão', nome: 'Visão executiva', padrao: ['nenhum', 'nenhum', 'nenhum', 'nenhum', 'nenhum'], opcoes: [op('ver', 'Vê o painel', 'diretor', true)] },
  { id: 'dre', grupo: 'Gestão', nome: 'Receitas e despesas', padrao: ['nenhum', 'nenhum', 'total', 'nenhum', 'nenhum'],
    opcoes: [op('ver', 'Só consulta', 'financeiro', true), op('total', 'Acesso completo', 'financeiro')] },
  { id: 'faturas', grupo: 'Gestão', nome: 'Faturas e cobrança', padrao: ['nenhum', 'ver', 'total', 'nenhum', 'nenhum'],
    opcoes: [op('ver', 'Só consulta', 'coord_adm', true), op('total', 'Acesso completo', 'financeiro')] },
  { id: 'ia', grupo: 'Automação', nome: 'IA Caroline · WhatsApp', padrao: ['total', 'total', 'nenhum', 'proprios', 'nenhum'],
    opcoes: [op('proprios', 'Só as conversas dos próprios casos', 'advogado'), op('ver', 'Vê todas, sem responder', 'coord_tecnico', true), op('total', 'Acesso completo', 'coord_tecnico')] },
  { id: 'simulacao', grupo: 'Automação', nome: 'Simulação de conversa', padrao: ['ver', 'ver', 'ver', 'ver', 'ver'], opcoes: [op('ver', 'Abre a simulação', 'coord_tecnico', true)] },
].map((t) => Object.freeze({ ...t, opcoes: Object.freeze([op('nenhum', NENHUM.rotulo, ''), ...t.opcoes]) }));
const POR_ID = new Map(TELAS.map((t) => [t.id, t]));
const padraoDe = (base, tela) => (base === 'diretor' ? 'total' : POR_ID.get(tela).padrao[NATIVOS.indexOf(base)]);
const opcaoDe = (tela, id) => POR_ID.get(tela).opcoes.find((o) => o.id === id);

// A tela dona de uma rota, pelo endereço. '' = rota do núcleo, da gestão ou da Ajuda (não se personaliza).
const DO_FOLLOWUP = /^\/api\/funil\/(followup|recusa)/;
function telaDaRota(caminho) {
  const modulo = String(caminho).split('/')[2] || '';
  if (modulo === 'prazo') return 'prazos';
  if (modulo === 'funil') return DO_FOLLOWUP.test(caminho) ? 'followup' : 'funil';
  if (caminho === '/api/ia/simulacao') return 'simulacao';
  return POR_ID.has(modulo) ? modulo : '';
}

// O que está gravado, lido com desconfiança: tela ou opção que não existe mais é ignorada (vale o perfil base).
function lerTelas(texto) {
  let v;
  try { v = JSON.parse(texto || '{}'); } catch { return {}; }
  const r = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) for (const t of TELAS) if (Object.hasOwn(v, t.id) && opcaoDe(t.id, v[t.id])) r[t.id] = v[t.id];
  return r;
}
// O que chega do navegador: aqui o que não existe é erro.
function conferirTelas(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Erro(400, 'Telas: formato inválido.');
  const r = {};
  for (const [tela, opcao] of Object.entries(v)) {
    if (!POR_ID.has(tela)) throw new Erro(400, 'Telas: há uma tela que não existe. Atualize a página.');
    if (opcao === '' || opcao === null) continue;                     // o padrão
    if (typeof opcao !== 'string' || !opcaoDe(tela, opcao)) throw new Erro(400, `${POR_ID.get(tela).nome}: escolha uma das opções.`);
    r[tela] = opcao;
  }
  return r;
}

const ID_CRIADO = /^p[1-9]\d{0,8}$/;
const linhaDoPerfil = (db, id) => db.get('SELECT id, nome, descricao, base, telas FROM perfis_acesso WHERE id = ?', id);
// Um perfil pelo id: do escritório ('advogado') ou criado ('p3'). null = não existe.
function perfil(db, id) {
  const nativo = R.INTERNOS.includes(id);
  if (!nativo && !ID_CRIADO.test(String(id))) return null;
  const l = id === 'diretor' ? undefined : linhaDoPerfil(db, id);
  if (nativo) return { id, nome: R.PERFIS[id], descricao: '', base: id, nativo: true, telas: l ? lerTelas(l.telas) : {} };
  return l && NATIVOS.includes(l.base) ? { id, nome: l.nome, descricao: l.descricao, base: l.base, nativo: false, telas: lerTelas(l.telas) } : null;
}
function perfis(db) {
  const criados = db.all("SELECT id FROM perfis_acesso WHERE id GLOB 'p[0-9]*' ORDER BY nome COLLATE NOCASE, id").map((l) => perfil(db, l.id)).filter(Boolean);
  return [...R.INTERNOS.map((id) => perfil(db, id)), ...criados];
}

// O acesso em vigor: { id, nome, base, telas: { tela: { opcao, como, soVer } } }, só com as telas que saem do perfil base.
// ajustes (da pessoa) ganham do perfil. A opção igual ao padrão do base é o próprio base: nada muda naquela tela.
function resolver(p, ajustes = {}) {
  const telas = {};
  if (p.base !== 'diretor') {
    for (const [tela, opcao] of Object.entries({ ...p.telas, ...ajustes })) {
      if (opcao === padraoDe(p.base, tela)) continue;
      const o = opcaoDe(tela, opcao);
      telas[tela] = Object.freeze({ opcao, como: o.como, soVer: o.soVer });
    }
  }
  return Object.freeze({ id: p.id, nome: p.nome, base: p.base, telas: Object.freeze(telas) });
}
function daPessoa(db, c) {
  // perfil de acesso apagado, ou de outro base (linha mexida à mão): vale o perfil base da pessoa
  const criado = c.perfil_acesso ? perfil(db, c.perfil_acesso) : null;
  return resolver(criado && criado.base === c.perfil ? criado : perfil(db, c.perfil), lerTelas(c.ajustes));
}
// A opção em vigor em cada tela: { tela: opcaoId }.
const emVigor = (acesso) => Object.fromEntries(TELAS.map((t) => [t.id, acesso.telas[t.id] ? acesso.telas[t.id].opcao : padraoDe(acesso.base, t.id)]));
const abre = (acesso, tela) => !POR_ID.has(tela) || acesso.base === 'diretor' || emVigor(acesso)[tela] !== 'nenhum';

module.exports = { TELAS, NATIVOS, padraoDe, opcaoDe, telaDaRota, lerTelas, conferirTelas, perfil, perfis, resolver, daPessoa, emVigor, abre };
