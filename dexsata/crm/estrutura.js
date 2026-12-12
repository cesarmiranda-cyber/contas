'use strict';
// Funis esperados no Bitrix24 (aba "Estrutura no Bitrix24" do projeto).
// tipo: A = em andamento, G = ganho, P = perda.
const F = (nome, grupo, etapas) => ({ nome, grupo, etapas: etapas.map(([n, t]) => ({ nome: n, tipo: t })) });

const FUNIS = [
  F('Indicações', 'Casos', [
    ['Rascunho', 'A'], ['Aguardando anuência do cliente', 'A'], ['Aguardando precificação', 'A'],
    ['Orçamento para aprovar', 'A'], ['Aguardando distribuição', 'A'], ['Com o advogado · conferência', 'A'],
    ['Devolvida · complementar documentos', 'A'], ['Aprovada · em elaboração', 'A'], ['Protocolada · processo ativo', 'A'],
    ['Encerrada com êxito', 'G'], ['Encerrada sem êxito', 'P'], ['Cliente respondeu NÃO', 'P'],
    ['Orçamento recusado', 'P'], ['Reprovada', 'P'], ['Cancelada', 'P'],
  ]),
  F('Defesas', 'Casos', [
    ['Captado · novo', 'A'], ['Aguardando orçamento', 'A'], ['Orçamento para aprovar', 'A'],
    ['Aprovado · enviar documentos', 'A'], ['Aguardando distribuição', 'A'], ['Com o advogado · conferência', 'A'],
    ['Em defesa · processo ativo', 'A'], ['Encerrada com êxito', 'G'], ['Encerrada sem êxito', 'P'],
    ['Não reconheço', 'P'], ['Arquivado', 'P'], ['Orçamento recusado', 'P'],
  ]),
  F('Trabalhista', 'Casos', [
    ['Novo lead', 'A'], ['Em qualificação', 'A'], ['Contrato enviado', 'A'], ['Assinado · reunião', 'A'],
    ['Documentos pendentes', 'A'], ['Pasta com a advogada', 'A'], ['Protocolada · processo ativo', 'A'],
    ['Encerrada com êxito ou acordo', 'G'], ['Encerrada sem êxito', 'P'], ['Desqualificado', 'P'],
  ]),
  F('Diligências da parceira', 'Apoio', [
    ['Novo · dar ciência', 'A'], ['Em andamento', 'A'], ['Com o advogado · validando', 'A'],
    ['Cumprido e baixado', 'G'], ['Baixado a pedido, com termo de risco', 'P'], ['Cancelado', 'P'],
  ]),
  F('Publicações', 'Apoio', [
    ['Pendente', 'A'], ['Distribuída · prazo criado', 'G'], ['Ciente · sem prazo', 'P'],
  ]),
  F('Chamados', 'Apoio', [
    ['Aberto', 'A'], ['Respondido', 'A'], ['Resolvido', 'G'], ['Cancelado', 'P'],
  ]),
  F('Parcelas de acordo', 'Apoio', [
    ['A receber', 'A'], ['Atrasada', 'A'], ['Recebida · aguardando repasse', 'A'],
    ['Repassada ao cliente', 'G'], ['Cancelada', 'P'],
  ]),
  F('Faturas', 'Financeiro', [
    ['A vencer', 'A'], ['Vence em breve', 'A'], ['Vencida', 'A'], ['Paga', 'G'], ['Cancelada', 'P'],
  ]),
  F('Despesas', 'Financeiro', [
    ['A pagar', 'A'], ['Agendada', 'A'], ['Atrasada', 'A'], ['Paga', 'G'], ['Cancelada', 'P'],
  ]),
];

const chave = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Compara os funis esperados com a lista devolvida pelo Bitrix24.
function comparar(existentes) {
  const porNome = new Map(existentes.map((c) => [chave(c.nome), c]));
  const funis = FUNIS.map((f) => {
    const achado = porNome.get(chave(f.nome));
    return { nome: f.nome, grupo: f.grupo, etapas: f.etapas, existe: !!achado, id: achado ? achado.id : null };
  });
  const esperados = new Set(FUNIS.map((f) => chave(f.nome)));
  const outros = existentes.filter((c) => !esperados.has(chave(c.nome)));
  return { funis, outros, faltam: funis.filter((f) => !f.existe).length, total: FUNIS.length };
}

module.exports = { FUNIS, comparar, chave };
