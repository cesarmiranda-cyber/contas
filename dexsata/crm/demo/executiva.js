'use strict';
// Dados de exemplo do módulo "executiva": o aluguel do mês que vem, já lançado como conta a pagar. Na página 21 ele entra na
// "Provisão · próximos 30 dias" (linha "Tráfego pago · aluguel"); o exemplo base só tem os aluguéis já pagos. Só acrescenta
// essa despesa — a mesma sede, a mesma imobiliária e o mesmo valor do último aluguel —, que Receitas e despesas também mostra a pagar.
const D = require('../dominio');

const CATEGORIA = 'Aluguel e condomínio';
// O mesmo dia no mês seguinte (31 de janeiro → 28 de fevereiro).
function mesSeguinte(dia) {
  const [a, m, d] = dia.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m, Math.min(d, ultimo))).toISOString().slice(0, 10);
}

module.exports = async (s) => {
  const { bx } = s, campo = (d, codigo) => d[bx.dx(codigo)];
  const alugueis = await bx.negocios('Despesas', { [bx.dx('DESPCAT')]: await bx.lista('DESPCAT', CATEGORIA) });
  if (!alugueis.length) return;
  const vence = (d) => D.dia(campo(d, 'VENCE'));
  const ultimo = alugueis.reduce((a, d) => (vence(d) > vence(a) ? d : a));
  const proximo = mesSeguinte(vence(ultimo));
  // só quando o próximo vencimento cai na janela da provisão (e ainda não foi lançado)
  if (proximo <= s.hoje || proximo > s.dia(30)) return;
  s.f.novo('Despesas', 'A pagar', {
    TITLE: ultimo.TITLE, ASSIGNED_BY_ID: '904', DATE_CREATE: new Date(`${vence(ultimo)}T09:10:00-03:00`).toISOString(),
    OPPORTUNITY: D.dinheiro(ultimo.OPPORTUNITY), CURRENCY_ID: 'BRL', DESPCAT: CATEGORIA, FAVOREC: campo(ultimo, 'FAVOREC') || '',
    RECORR: 'Mensal', COMPET: proximo.slice(0, 7), VENCE: proximo, DESPORIG: campo(ultimo, 'DESPORIG') || 'Contrato de locação',
  });
};
