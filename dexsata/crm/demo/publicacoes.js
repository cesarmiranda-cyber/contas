'use strict';
// Dados de exemplo do módulo "publicacoes": as 17 publicações de hoje que a coordenação já distribuiu antes das 6 que a
// página 14 mostra na caixa ("23 publicações hoje · 17 distribuídas · faltam 6 para zerar"). Cada uma é de um caso com
// processo ativo e movimentação recente (o cartão dos parados não muda), virou o prazo que a sugestão por regra da tela
// calcula e ficou no histórico e na auditoria, como a distribuição de verdade deixa. As datas internas caem duas semanas à
// frente: a agenda dos próximos dias de cada advogado (página 11) e os prazos de hoje da equipe não mudam.
const R = require('../../lib/regras');
const D = require('../dominio');
const { VITRINE } = require('../demo');
const { sugerir } = require('../modulos/publicacoes');

const QUANTAS = 17;
const TEXTOS = [
  ['DJE-RS', 'Intime-se a parte autora para, no prazo de 15 dias, manifestar-se sobre a contestação e os documentos que a acompanham.'],
  ['DJE-RS', 'Recebo o recurso de apelação interposto pela parte ré. Intime-se a parte apelada para apresentar contrarrazões no prazo de 15 dias.'],
  ['DJEN', 'Intime-se a parte autora para se manifestar sobre o laudo pericial, no prazo de 15 dias.'],
  ['DJE-SC', 'Emende a parte autora a inicial, no prazo de 15 dias, para juntar o demonstrativo atualizado do débito.'],
];
const br = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;

module.exports = async (s) => {
  const { f, db, bx, hoje, P, relogio } = s, ctx = { bx, db };
  // Hora de hoje que já passou, como o resto do exemplo: criado antes das 14:05, o dia até essa hora é espremido, na mesma
  // ordem, entre a meia-noite e agora (a extensão não recebe o ajudante do exemplo base).
  const momento = (hhmm) => Date.parse(`${hoje}T${hhmm}:00-03:00`), agora = relogio().getTime(), meiaNoite = momento('00:00'), ancora = momento('14:05');
  const jaHoje = (hhmm) => new Date(agora >= ancora ? Math.min(momento(hhmm), agora)
    : meiaNoite + Math.round((Math.min(momento(hhmm), ancora) - meiaNoite) * (agora - meiaNoite) / (ancora - meiaNoite))).toISOString();
  const coordenador = P['902'];
  const vitrine = new Set(Object.values(VITRINE).map(Number));
  const desde = R.somaDias(hoje, 1 - (D.param(ctx, 'parado_dias') || 60));
  const [ind, trab, deHoje] = await Promise.all([
    bx.negocios('Indicações', { STAGE_ID: await bx.etapa('Indicações', 'Protocolada · processo ativo') }),
    bx.negocios('Trabalhista', { STAGE_ID: await bx.etapa('Trabalhista', 'Protocolada · processo ativo') }),
    bx.negocios('Publicações', { '>=UF_CRM_DX_PUBEM': hoje }),
  ]);
  const comPublicacao = new Set(deHoje.map((d) => Number(d.UF_CRM_DX_CASO)).filter(Boolean));
  const livres = [...ind, ...trab].filter((d) => d.UF_CRM_DX_PROCESSO && P[String(d.UF_CRM_DX_ADVOGADO || '')] && !vitrine.has(Number(d.ID)) && !comPublicacao.has(Number(d.ID))
    && D.dia(d.UF_CRM_DX_ULTMOVEM) >= desde).sort((a, b) => Number(a.ID) - Number(b.ID));
  // Um de cada advogado por vez, para a distribuição do dia sair repartida como na vida real.
  const porAdvogado = new Map();
  for (const d of livres) { const k = String(d.UF_CRM_DX_ADVOGADO); if (!porAdvogado.has(k)) porAdvogado.set(k, []); porAdvogado.get(k).push(d); }
  const escolhidos = [], filas = [...porAdvogado.keys()].sort().map((k) => porAdvogado.get(k));
  while (escolhidos.length < QUANTAS && filas.some((fila) => fila.length)) for (const fila of filas) if (fila.length && escolhidos.length < QUANTAS) escolhidos.push(fila.shift());
  const c = await D.contexto(ctx, escolhidos);

  escolhidos.forEach((d, i) => {
    const caso = D.caso(c, d), adv = P[caso.advogadoId], [fonte, texto] = TEXTOS[i % TEXTOS.length];
    const regra = sugerir({ texto, publicadaEm: hoje }, caso, [{ id: adv.id, nome: adv.nome, carga: 0 }], hoje);
    const hora = `${String(7 + Math.floor(i / 6)).padStart(2, '0')}:${String(5 + (i % 6) * 9).padStart(2, '0')}`, distribuida = jaHoje(hora);
    const id = f.novo('Publicações', 'Distribuída · prazo criado', {
      TITLE: `${fonte} · ${caso.processo} · ${caso.cliente || caso.titulo}`, COMPANY_ID: caso.empresaId || undefined, ASSIGNED_BY_ID: adv.id, DATE_CREATE: jaHoje('06:40'),
      FONTE: fonte, PUBEM: hoje, PROCESSO: caso.processo, TRIBUNAL: caso.tribunal || undefined, TEXTO: texto, CASO: caso.id, ADVOGADO: adv.id, DISTEM: distribuida, PRZFATAL: regra.dataFatal,
    });
    const prazoId = db.ins('prazos', {
      caso_id: caso.id, funil: caso.funil, cliente: caso.cliente || caso.titulo, processo: caso.processo, parceira: caso.empresa || '', tese: caso.tese || (caso.funil === 'Trabalhista' ? 'Trabalhista' : ''),
      tipo: regra.tipo, nivel: R.TIPOS_PRAZO[regra.tipo], prioridade: regra.prioridade, auto: 0, advogado_id: adv.id, advogado_nome: adv.nome,
      inicio: hoje, data_interna: regra.dataInterna, data_fatal: regra.dataFatal, status: 'aberto', reagendamentos: 0, publicacao_id: id, criado_por: coordenador.nome, criado_em: distribuida,
    });
    f.negocios.get(id).UF_CRM_DX_PRZCRIADO = String(prazoId);
    const quem = { quando: distribuida, quem_id: coordenador.id, quem_nome: coordenador.nome };
    db.ins('eventos', { ...quem, caso_id: caso.id, prazo_id: prazoId, tipo: 'prazo', titulo: 'Prazo criado', texto: `${regra.tipo} para ${adv.nome} · data interna ${br(regra.dataInterna)} · prazo fatal ${br(regra.dataFatal)}` });
    db.ins('eventos', { ...quem, caso_id: caso.id, prazo_id: prazoId, tipo: 'processo', titulo: 'Publicação distribuída', texto: `${fonte} · publicada em ${br(hoje)} · ${caso.processo}\n${texto}` });
    db.ins('auditoria', { ...quem, acao: 'prazos.criar', alvo: `prazo:${prazoId}`, detalhe: JSON.stringify({ casoId: caso.id, tipo: regra.tipo, prioridade: regra.prioridade, advogadoId: adv.id, dataInterna: regra.dataInterna, dataFatal: regra.dataFatal, auto: false, publicacaoId: id }) });
    db.ins('auditoria', { ...quem, acao: 'publicacoes.distribuir', alvo: `publicacao:${id}`, detalhe: JSON.stringify({ prazoId, casoId: caso.id, tipo: regra.tipo, advogadoId: adv.id, dataInterna: regra.dataInterna, dataFatal: regra.dataFatal, prioridade: regra.prioridade, porRegra: true, reaproveitado: false }) });
  });
};
