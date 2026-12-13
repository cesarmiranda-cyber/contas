'use strict';
// Dados de exemplo do módulo "dre" (página 22): uma receita avulsa ("Outras receitas": fatura sem tipo e sem parceira) a receber
// neste mês, para a tela mostrar o recebimento que se registra nela. Fica em aberto: a DRE do mês fechado não muda.
const D = require('../dominio');

module.exports = async (s) => {
  const { f, hoje } = s;
  // Dentro do mês corrente (é o mês que os lançamentos mostram): uma semana adiante ou o último dia do mês.
  const fimDoMes = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const vence = s.dia(7) <= fimDoMes ? s.dia(7) : fimDoMes;
  const aviso = Number(D.param({ db: s.db }, 'fatura_aviso_dias')) || 0;
  const etapa = (Date.parse(vence) - Date.parse(hoje)) / 86400000 <= aviso ? 'Vence em breve' : 'A vencer';
  f.novo('Faturas', etapa, {
    TITLE: 'Palestra sobre revisão de contratos · Associação Comercial', ASSIGNED_BY_ID: '904', DATE_CREATE: `${s.dia(-3)}T13:20:00.000Z`,
    OPPORTUNITY: 2400, CURRENCY_ID: 'BRL', COMPET: hoje.slice(0, 7), VENCE: vence,
  });
};
