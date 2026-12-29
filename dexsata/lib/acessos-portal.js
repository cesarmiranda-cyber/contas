'use strict';
// Perfis de acesso do Portal do Parceiro: o que cada usuário da parceira vê e faz, por área. Vale para o Portal (que aplica, rota a
// rota) e para o CRM (que mostra e muda, em "Acesso ao Portal"). O administrador da parceira tem tudo, sempre.
// Perfil: um dos prontos (abaixo), um criado pela DEXSATA ("d3") ou "proprio" (áreas escolhidas só para aquela pessoa).
const AREAS = Object.freeze([
  { id: 'indicacoes', nome: 'Indicações e clientes', total: 'Indica, envia documentos e responde orçamento' },
  { id: 'defesas', nome: 'Defesas e consulta de CPF/CNPJ', total: 'Pede e autoriza defesa' },
  { id: 'prazos', nome: 'Prazos e diligências', total: 'Dá ciência e entrega' },
  { id: 'faturas', nome: 'Faturas', soVer: true },
  { id: 'suporte', nome: 'Suporte e materiais', total: 'Abre e responde chamados' },
  { id: 'comunicados', nome: 'Comunicados', soVer: true },
].map(Object.freeze));
const NIVEIS = Object.freeze([{ id: 'nao', nome: 'Sem acesso' }, { id: 'ver', nome: 'Só consulta' }, { id: 'total', nome: 'Acesso completo' }]);
const niveisDa = (area) => (area.soVer ? ['nao', 'ver'] : ['nao', 'ver', 'total']);
const todas = (nivel) => Object.fromEntries(AREAS.map((a) => [a.id, a.soVer && nivel === 'total' ? 'ver' : nivel]));
const TUDO = Object.freeze(todas('total')), NADA = Object.freeze(todas('nao'));
const pronto = (id, nome, descricao, areas) => Object.freeze({ id, nome, descricao, pronto: true, areas: Object.freeze({ ...NADA, ...areas }) });
const PRONTOS = Object.freeze([
  pronto('completo', 'Completo', 'Usa todas as áreas. Só não administra a equipe.', TUDO),
  pronto('consulta', 'Só consulta', 'Vê tudo e baixa, sem enviar nem decidir.', todas('ver')),
  pronto('indicacoes', 'Indicações', 'Indica clientes, envia documentos e cuida dos prazos. Não vê faturas nem defesas.', { indicacoes: 'total', prazos: 'total', suporte: 'total', comunicados: 'ver' }),
  pronto('defesas', 'Defesas', 'Cuida dos processos contra a empresa. Não vê indicações nem faturas.', { defesas: 'total', prazos: 'total', suporte: 'total', comunicados: 'ver' }),
  pronto('financeiro', 'Financeiro', 'Vê as faturas e fala com a DEXSATA. Não vê os casos.', { faturas: 'ver', suporte: 'total', comunicados: 'ver' }),
]);
const PROPRIO = 'proprio', NOME_PROPRIO = 'Personalizado';
const doPronto = (id) => PRONTOS.find((p) => p.id === id);

// As áreas gravadas, lidas com desconfiança: o que falta ou não existe fica sem acesso.
function lerAreas(texto) {
  let v;
  try { v = JSON.parse(texto || '{}'); } catch { v = {}; }
  return Object.fromEntries(AREAS.map((a) => [a.id, v && niveisDa(a).includes(v[a.id]) ? v[a.id] : 'nao']));
}
// As áreas que chegam de uma tela: cada uma com um nível que existe, e pelo menos uma aberta. Devolve null com o motivo em erro().
function conferirAreas(v, erro) {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).some((k) => !AREAS.some((a) => a.id === k))) throw erro(400, 'Áreas: formato inválido.');
  const r = {};
  for (const a of AREAS) {
    const n = v[a.id] === undefined ? 'nao' : v[a.id];
    if (!niveisDa(a).includes(n)) throw erro(400, `${a.nome}: escolha uma das opções.`);
    r[a.id] = n;
  }
  if (Object.values(r).every((n) => n === 'nao')) throw erro(400, 'Áreas: libere pelo menos uma. Para tirar todo o acesso, use "Bloquear".');
  return r;
}
const alcanca = (nivel, minimo) => nivel === 'total' || (nivel === 'ver' && minimo === 'ver');

module.exports = { AREAS, NIVEIS, niveisDa, TUDO, NADA, PRONTOS, PROPRIO, NOME_PROPRIO, doPronto, lerAreas, conferirAreas, alcanca };
