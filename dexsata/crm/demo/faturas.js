'use strict';
// Dados de exemplo do módulo "faturas" (página 23): a régua de cobrança com lembrete a enviar hoje.
// 1) As faturas em aberto da base guardam no campo REGUA só o código do lembrete ("D-3"). Aqui ganham o formato que a tela grava
//    ao marcar "Marquei como enviado" (código · instante · quem marcou), às 8h de Brasília do dia de cada lembrete.
// 2) Duas faturas novas, cada uma com um lembrete pendente hoje: o excedente de indicações da Ponte Revisional, vencido há três
//    dias (D+3), e um parecer avulso da Nova Revisão, que vence hoje (D0). Nascem sem boleto: mostram a fatura lançada no CRM
//    com o Asaas desligado. A etapa de cada uma é a que a data pede (a rotina de etapas não tem o que mudar).
const R = require('../../lib/regras');

const PASSOS = { 'D-3': -3, D0: 0, 'D+3': 3, 'D+10': 10 };
const ABERTAS = ['A vencer', 'Vence em breve', 'Vencida'];

module.exports = async (s) => {
  const { f, bx, hoje } = s, agora = s.relogio().getTime();
  // 8h de Brasília daquele dia. Lembrete de hoje marcado na base antes das 8h (o exemplo pode ser criado de madrugada)
  // ainda não aconteceu: fica para enviar.
  const asOito = (dia) => `${dia}T11:00:00.000Z`;
  const marca = (passo, vence) => `${passo} · ${asOito(R.somaDias(vence, PASSOS[passo]))} · Setor financeiro`;
  const jaFoi = (passo, vence) => Date.parse(asOito(R.somaDias(vence, PASSOS[passo]))) <= agora;

  const etapas = new Map(await Promise.all(ABERTAS.map(async (nome) => [await bx.etapa('Faturas', nome), nome])));
  for (const d of await bx.negocios('Faturas', { STAGE_ID: [...etapas.keys()] })) {
    const regua = [].concat(d[bx.dx('REGUA')] || []).map(String).filter(Boolean), vence = String(d[bx.dx('VENCE')] || '').slice(0, 10);
    if (!regua.length || !/^\d{4}-\d{2}-\d{2}$/.test(vence) || !regua.every((t) => Object.hasOwn(PASSOS, t))) continue;
    await bx.mudarNegocio(d.ID, await bx.campos({ REGUA: regua.filter((p) => jaFoi(p, vence)).map((p) => marca(p, vence)) }));
  }

  const ponte = s.empresas['Ponte Revisional'], nova = s.empresas['Nova Revisão Ltda.'];
  if (ponte) {
    const vence = s.dia(-3);
    f.novo('Faturas', 'Vencida', {
      TITLE: 'Pacote mensal · excedente de indicações', COMPANY_ID: ponte, ASSIGNED_BY_ID: '904', DATE_CREATE: asOito(s.dia(-13)),
      OPPORTUNITY: 1380, CURRENCY_ID: 'BRL', FATTIPO: 'Pacote mensal', COMPET: mesAntes(hoje), VENCE: vence, REGUA: [marca('D-3', vence), marca('D0', vence)],
    });
  }
  if (nova) {
    f.novo('Faturas', 'Vence em breve', {
      TITLE: 'Parecer avulso · cláusulas do contrato de consórcio', COMPANY_ID: nova, ASSIGNED_BY_ID: '904', DATE_CREATE: asOito(s.dia(-8)),
      OPPORTUNITY: 1450, CURRENCY_ID: 'BRL', COMPET: hoje.slice(0, 7), VENCE: hoje, REGUA: [marca('D-3', hoje)],
    });
  }
};

function mesAntes(hoje) {
  const d = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)) - 2, 1));
  return d.toISOString().slice(0, 7);
}
