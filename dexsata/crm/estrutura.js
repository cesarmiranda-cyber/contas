'use strict';
// Funis esperados no Bitrix24 (aba "Estrutura no Bitrix24" do projeto).
// tipo: A = em andamento, G = ganho, P = perda.
const F = (nome, grupo, etapas) => ({ nome, grupo, etapas: etapas.map(([n, t]) => ({ nome: n, tipo: t })) });

const FUNIS = [
  // Indicações também recebe as defesas (campo Tese = Defesa da empresa): o plano do Bitrix24 limita o número de funis.
  F('Indicações', 'Casos', [
    ['Rascunho', 'A'], ['Captado · novo', 'A'], ['Aguardando anuência do cliente', 'A'], ['Aguardando precificação', 'A'],
    ['Orçamento para aprovar', 'A'], ['Aprovado · enviar documentos', 'A'], ['Aguardando distribuição', 'A'],
    ['Com o advogado · conferência', 'A'], ['Devolvida · complementar documentos', 'A'], ['Aprovada · em elaboração', 'A'],
    ['Protocolada · processo ativo', 'A'], ['Em defesa · processo ativo', 'A'],
    ['Encerrada com êxito', 'G'], ['Encerrada sem êxito', 'P'], ['Cliente respondeu NÃO', 'P'],
    ['Orçamento recusado', 'P'], ['Reprovada', 'P'], ['Cancelada', 'P'], ['Não reconheço', 'P'], ['Arquivado', 'P'],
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
  // Faturas também recebe as parcelas de acordo trabalhista (campo Tipo de fatura = Parcela de acordo).
  F('Faturas', 'Financeiro', [
    ['A vencer', 'A'], ['Vence em breve', 'A'], ['Vencida', 'A'], ['Recebida · aguardando repasse', 'A'],
    ['Paga', 'G'], ['Cancelada', 'P'],
  ]),
  F('Despesas', 'Financeiro', [
    ['A pagar', 'A'], ['Agendada', 'A'], ['Atrasada', 'A'], ['Paga', 'G'], ['Cancelada', 'P'],
  ]),
];

const chave = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// ---------- conferência com o Bitrix24 (aba "Estrutura" de #perfis) ----------
// Funções puras: quem lê o Bitrix24 é o módulo "perfis". O nome vale EXATO, porque é pelo nome exato que o domínio procura a
// etapa e o item de lista (ctx.bx.etapa, ctx.bx.lista): o que só muda no acento ou na caixa aparece como "escrito diferente".
const IDS = require('../bitrix/ids.json');
const CAMPOS = require('../bitrix/campos.json');
const TIPO_REST = { texto: 'string', 'texto longo': 'string', lista: 'enumeration', dinheiro: 'money', inteiro: 'integer', 'número': 'double', data: 'date', 'data e hora': 'datetime', 'sim/não': 'boolean', 'funcionário': 'employee', arquivo: 'file' };
const TIPO_ETAPA = { A: 'em andamento', G: 'ganho', P: 'perda' };
const ENTIDADES = [['negocio', 'Negócio'], ['empresa', 'Empresa'], ['contato', 'Contato']];
const REAPROVEITADOS = {
  empresa: [{ campo: IDS.camposReaproveitados.empresaCnpj, rotulo: 'CNPJ', tipo: 'texto', varios: false }],
  contato: [{ campo: IDS.camposReaproveitados.contatoCpf, rotulo: 'CPF', tipo: 'texto', varios: false }],
};
// Pasta do Drive → a pasta em que ela deve estar (ids.json não guarda a árvore).
const PASTAS = [['DEXSATA', ''], ['Clientes', 'DEXSATA'], ['Acervo', 'DEXSATA'], ['Materiais do portal', 'DEXSATA'], ['Jurisprudências', 'Acervo'], ['Modelos de peça', 'Acervo']];

// etapas: { [funil]: [{ nome, tipo }] }, como ctx.bx.dic().etapas.
function conferirFunis(etapas) {
  return FUNIS.map((f) => {
    const reais = Array.isArray(etapas && etapas[f.nome]) ? etapas[f.nome] : [];
    const exato = new Map(reais.map((e) => [e.nome, e])), parecido = new Map(reais.map((e) => [chave(e.nome), e]));
    const faltam = [], diferentes = []; let conferem = 0;
    for (const e of f.etapas) {
      const r = exato.get(e.nome), quase = r ? null : parecido.get(chave(e.nome));
      if (quase) diferentes.push({ item: e.nome, problema: `no Bitrix24 está escrito "${quase.nome}"` });
      else if (!r) faltam.push(e.nome);
      else if (r.tipo !== e.tipo) diferentes.push({ item: e.nome, problema: `deveria ser etapa de ${TIPO_ETAPA[e.tipo]}; no Bitrix24 é de ${TIPO_ETAPA[r.tipo] || 'tipo desconhecido'}` });
      else conferem++;
    }
    const esperadas = new Set(f.etapas.map((e) => chave(e.nome)));
    return {
      nome: f.nome, grupo: f.grupo, id: IDS.funis[f.nome] ?? null, existe: reais.length > 0, esperadas: f.etapas.length, conferem, faltam, diferentes,
      aMais: reais.filter((e) => !esperadas.has(chave(e.nome))).map((e) => e.nome), ok: !faltam.length && !diferentes.length,
    };
  });
}

// reais: { negocio | empresa | contato: [{ nome, tipo, varios, itens: [nome do item] }] }, vindos de crm.*.userfield.list.
function conferirCampos(reais) {
  return ENTIDADES.map(([entidade, nome]) => {
    const la = new Map((Array.isArray(reais && reais[entidade]) ? reais[entidade] : []).map((c) => [c.nome, c]));
    const esperados = [
      ...Object.entries(CAMPOS[entidade]).map(([codigo, def]) => ({ campo: `UF_CRM_DX_${codigo}`, ...def })),
      ...(REAPROVEITADOS[entidade] || []),
    ];
    const faltam = [], diferentes = []; let conferem = 0;
    for (const e of esperados) {
      const r = la.get(e.campo);
      if (!r) { faltam.push({ campo: e.campo, rotulo: e.rotulo, tipo: e.tipo }); continue; }
      const problemas = [];
      if (r.tipo !== TIPO_REST[e.tipo]) problemas.push(`deveria ser do tipo ${e.tipo}; no Bitrix24 é "${r.tipo}"`);
      if (!!r.varios !== !!e.varios) problemas.push(e.varios ? 'deveria aceitar vários valores' : 'deveria aceitar um valor só');
      const semItem = (e.lista || []).filter((i) => !(r.itens || []).includes(i));
      if (e.tipo === 'lista' && r.tipo === TIPO_REST.lista && semItem.length) problemas.push(`${semItem.length === 1 ? 'falta na lista o item' : 'faltam na lista os itens'} ${semItem.map((i) => `"${i}"`).join(', ')}`);
      if (problemas.length) diferentes.push({ item: e.rotulo, campo: e.campo, problema: problemas.join('; ') });
      else conferem++;
    }
    return { entidade, nome, esperados: esperados.length, conferem, faltam, diferentes, ok: !faltam.length && !diferentes.length };
  });
}

// reais: { [nome esperado]: { id, nome, paiId } | null }, cada uma lida pelo id de ids.json (ctx.bx.pasta).
function conferirPastas(reais) {
  return PASTAS.map(([nome, dentroDe]) => {
    const id = IDS.drive[nome], r = (reais && reais[nome]) || null;
    const lugarCerto = !r || !dentroDe || Number(r.paiId) === Number(IDS.drive[dentroDe]);
    return {
      nome, id, dentroDe, existe: !!r, nomeReal: r ? r.nome : '', ok: !!r && lugarCerto,
      problema: !r ? 'não existe (ou está na lixeira)' : !lugarCerto ? `deveria estar dentro de "${dentroDe}"` : r.nome !== nome ? `no Bitrix24 se chama "${r.nome}"` : '',
    };
  });
}

function conferir({ etapas, campos, pastas }) {
  const funis = conferirFunis(etapas), c = conferirCampos(campos), p = conferirPastas(pastas);
  const soma = (l, f) => l.reduce((n, x) => n + f(x), 0);
  const esperados = soma(funis, (f) => f.esperadas) + soma(c, (x) => x.esperados) + p.length;
  const conferem = soma(funis, (f) => f.conferem) + soma(c, (x) => x.conferem) + p.filter((x) => x.ok).length;
  return { funis, campos: c, pastas: p, resumo: { esperados, conferem, pendencias: esperados - conferem } };
}

module.exports = { FUNIS, PASTAS: PASTAS.map(([nome]) => nome), ENTIDADES: ENTIDADES.map(([e]) => e), chave, conferirFunis, conferirCampos, conferirPastas, conferir };
