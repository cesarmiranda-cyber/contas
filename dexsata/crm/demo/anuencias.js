'use strict';
// Dados de exemplo do módulo "anuencias": uma providência da agenda já marcada como feita pela coordenadora administrativa
// (o pedido de novo aceite à parceira cujos termos de conformidade já venceram), para a tela mostrar os dois estados.
// Só grava a marca na tabela providencias: não cria nem muda negócio nenhum.
const IDS = require('../../bitrix/ids.json');

module.exports = async (s) => {
  const hoje = s.hoje;
  const vencidos = (await s.bx.empresas({ COMPANY_TYPE: IDS.tipoEmpresaParceira }))
    .filter((e) => e.termosVenc && e.termosVenc < hoje && e.sitPortal !== 'Encerrada')
    .sort((a, b) => (a.termosVenc < b.termosVenc ? 1 : -1));
  const e = vencidos[0];
  if (!e) return;
  const quando = new Date(s.relogio().getTime() - 26 * 3600000).toISOString();
  s.db.run('INSERT OR IGNORE INTO providencias (chave, feito_em, feito_por_id, feito_por_nome, nota) VALUES (?, ?, ?, ?, ?)',
    `termos:${e.id}:${e.termosVenc}`, quando, '903', 'Patrícia Rocha', 'Pedido de novo aceite enviado por e-mail ao financeiro da parceira.');
};
