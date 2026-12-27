/*
 * CRM DEXSATA — módulo "faturas": #faturas, Faturas e cobrança das parceiras (página 23 do layout).
 * Só fala com /api/faturas/…. O Asaas, o e-mail e o WhatsApp não estão conectados: a fatura é lançada no CRM (sem boleto), o
 * recebimento é registrado à mão e cada lembrete da régua sai com o texto pronto para enviar pelos canais do escritório.
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui, fmt = DX.fmt;
// O endereço entra no mailto: codificado: "?", "&", "#", "," e "%" nele virariam assunto, cópia oculta ou outro destinatário.
const paraMailto = (email) => encodeURIComponent(String(email || '')).replace(/%40/g, '@');

DX.css(`
.faturas-orc { display: inline-flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: flex-end; }
.faturas-nc { color: #b54708; }
.faturas-topo { margin-top: -6px; }
.faturas-barra { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 10px 16px; margin-bottom: 14px; }
.faturas-filtros { display: flex; flex-wrap: wrap; gap: 10px; }
.faturas-filtros .dx-campo { min-width: 150px; }
.faturas-filtros .dx-campo:nth-child(2) { min-width: 200px; }
.faturas-filtros .dx-rotulo { font-size: 12px; }
.faturas-barra .dx-fila { align-self: flex-end; }
.faturas-lembrete { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.faturas-lembrete small { display: block; }
.faturas-tabela td { vertical-align: middle; }
.faturas-tabela .faturas-curto { white-space: nowrap; }
.faturas-pe { margin: 0; color: #475467; font-size: 13px; }
.faturas-hoje { display: grid; gap: 8px; margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--ln2); }
.faturas-hoje h3, .faturas-det h3 { margin: 0; color: var(--nv); font-size: 13.5px; }
.faturas-hoje .dx-ficha-t p { color: #475467; }
.faturas-sep p { margin: 0 0 8px; }
.faturas-sep .dx-lista { margin-top: 12px; padding-top: 12px; border-top: 1px solid rgba(21, 94, 239, .18); }
.faturas-det { display: grid; gap: 14px; }
.faturas-det .dx-fatos b .dx-chip { display: inline-flex; }
.faturas-gerar .faturas-total { margin: 0; color: #475467; font-size: 13px; }
.faturas-pix { overflow-wrap: anywhere; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12px; color: #475467; }
.faturas-msg textarea { min-height: 260px; font-size: 13.5px; }
.faturas-contato { display: flex; flex-wrap: wrap; gap: 4px 18px; }
.faturas-gerar .dx-escolha.com-sub small { color: #475467; }
@container tela (max-width: 980px) {
  .faturas-filtros .dx-campo { min-width: 130px; }
}
`);

const NOMES_TIPO = { pacote: 'Pacote mensal', orcamento: 'Orçamento', outras: 'Outras receitas' };
const REGUA = [
  { passo: 'D-3', texto: 'Lembrete por e-mail e no portal', tom: '' },
  { passo: 'D0', texto: 'Aviso de vencimento + link do boleto/Pix', tom: '' },
  { passo: 'D+3', texto: 'Alerta à coordenação para cobrança', tom: 'laranja' },
  { passo: 'D+10', texto: 'Sugestão de suspensão de acesso (aprovação manual)', tom: 'vermelho' },
];
const MESES_EXTENSO = /^Pacote mensal · (janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro) de \d{4}$/;

let painel = null;

/* ---------- textos de apoio ---------- */
// "Crédito Justo Assessoria" → "Crédito Justo": na tabela vale o nome curto, como no layout (o nome inteiro fica na dica).
const curto = (nome) => String(nome || '').replace(/\s+(Assessoria|Consultoria|Ltda\.?|S\.?\/?A\.?|ME|EPP|EIRELI)$/i, '').trim() || String(nome || '');
const mesCurto = (mes) => (mes ? `${fmt.mesCurto(mes).toLowerCase()}.` : '');
function rotuloDaFatura(f) {
  if (f.tipo === 'pacote' && MESES_EXTENSO.test(f.titulo) && f.competencia) return `Pacote mensal · ${mesCurto(f.competencia)}`;
  return f.titulo;
}
function subDaFatura(f) {
  const nome = NOMES_TIPO[f.tipo];
  const partes = [String(f.titulo || '').startsWith(nome) ? '' : nome];
  if (f.tipo === 'pacote' && !MESES_EXTENSO.test(f.titulo) && f.competencia) partes.push(`competência ${mesCurto(f.competencia)}`);
  if (!f.empresaId && f.cliente) partes.push(f.cliente);
  return DX.juntarTexto(partes, ' · ');
}
const duasCasas = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const noCampo = (v) => duasCasas.format(v);              // dinheiro como se digita: 2.500,50
const quandoFoi = (iso) => (!iso ? '' : fmt.relativo(iso) === 'Hoje' ? `hoje ${fmt.hora(iso)}` : fmt.dataHora(iso));
function situacaoChip(f) {
  if (f.situacao === 'vencida') return ui.chip('Vencida', 'vermelho');
  if (f.situacao === 'vence_em_breve') return ui.chip(f.vencimento === painel.hoje ? 'Vence hoje' : 'Vence em breve', 'laranja');
  if (f.situacao === 'a_vencer') return ui.chip('A vencer', 'laranja');
  if (f.situacao === 'paga' || f.situacao === 'aguardando_repasse') return ui.chip(f.pagoEm ? `Paga ${fmt.data(f.pagoEm)}` : 'Paga', 'verde');
  return ui.chip('Cancelada', 'cinza');
}
const pctOu = (v, colchete) => (v == null ? colchete : fmt.pct(v, 2));
function encargosTexto(f) {
  if (f.situacao !== 'vencida') return '';
  const dias = fmt.plural(f.atraso, 'dia');
  if (!f.encargos) return `${dias} · [MULTA] + [JUROS]/dia`;
  return `${dias} · ${fmt.dinheiro(f.encargos.multa)} + ${fmt.dinheiro(f.encargos.jurosDia)}/dia`;
}
function lembreteCelula(f, comBotao) {
  const r = f.regua;
  if (!r) return '';
  if (r.devido) {
    return H`<div class="faturas-lembrete">${ui.chip(`${r.devido} a enviar hoje`, r.devido === 'D+10' ? 'vermelho' : 'laranja')}${comBotao ? ui.botao({ rotulo: 'Enviar', icone: 'enviar', pequeno: true, acao: 'faturas.lembrete', dados: { id: f.id }, titulo: `Lembrete ${r.devido}: texto pronto, contatos e "Marquei como enviado"` }) : ''}</div>`;
  }
  const proximo = r.proximo ? `próximo ${r.proximo.passo} em ${fmt.data(r.proximo.dia)}` : '';
  if (r.ultimo) {
    const quando = quandoFoi(r.ultimo.quando);
    return H`<span>Lembrete ${r.ultimo.passo} enviado${quando ? ` ${quando}` : ''}${proximo ? H`<small class="dx-mt">${proximo}</small>` : ''}</span>`;
  }
  return r.proximo ? `Lembrete em ${fmt.data(r.proximo.dia)}` : '';
}
// A fatura da tabela ou a de um lembrete do dia (que pode estar fora da tabela filtrada).
const linhaDe = (id) => (painel ? [...painel.faturas, ...painel.lembretes] : []).find((f) => String(f.id) === String(id)) || null;
const pendencias = (r) => ((r && r.avisos) || []).forEach((a) => DX.aviso(a, true));
const mesDoBotao = (g) => fmt.mes(g.competencia).replace(/ de \d{4}$/, '');

/* ---------- tela ---------- */
function cabecalho(d) {
  const sobre = DX.conexao('asaas') ? 'Financeiro · integração Asaas' : H`Financeiro · integração Asaas <span class="faturas-nc">(não conectada)</span>`;
  const acoes = [
    DX.pode('dre') ? ui.botao({ rotulo: 'Receitas e despesas', href: DX.rota('dre') }) : '',
    d.pode.editar ? ui.botao({ rotulo: `Gerar faturas de ${mesDoBotao(d.geracao)}${DX.conexao('asaas') ? ' no Asaas' : ''}`, tipo: 'primario', acao: 'faturas.gerar', dados: { competencia: d.geracao.competencia },
      titulo: d.geracao.pendentes ? `${fmt.plural(d.geracao.pendentes, 'parceira')} com o pacote de ${fmt.mes(d.geracao.competencia)} a faturar` : `Nenhuma parceira com o pacote de ${fmt.mes(d.geracao.competencia)} a faturar` }) : '',
    d.pode.editar ? ui.botao({ rotulo: 'Nova fatura', icone: 'mais', acao: 'faturas.nova' }) : '',
  ].filter(Boolean);
  return H`${ui.cabecalho({ sobre, titulo: 'Faturas e cobrança das parceiras', sub: 'Pacote mensal de serviços e orçamentos aprovados. Nunca há pagamento da DEXSATA à parceira por indicação.',
    chips: d.pode.editar ? '' : ui.chip('Somente leitura', 'cinza') })}
  ${acoes.length ? H`<div class="faturas-topo">${ui.fila(acoes)}</div>` : ''}`;
}

function indicadores(d) {
  const i = d.indicadores, sub = [`${fmt.plural(i.pacotes, 'pacote')} + ${fmt.plural(i.orcamentos, 'orçamento')}`, i.outras ? `${fmt.plural(i.outras, 'outra')}` : ''].filter(Boolean).join(' + ');
  const kpi = (rotulo, valor, tom, situacao, dinheiro) => ({ rotulo, valor, tom, sub: dinheiro || dinheiro === 0 ? fmt.dinheiro(dinheiro) : '', acao: 'faturas.situacao', dados: { id: situacao } });
  return ui.kpis([
    { ...kpi('Faturas emitidas', i.emitidas, '', ''), sub },
    kpi('Pagas', i.pagas, 'verde', 'pagas', i.valores.pagas),
    kpi('A vencer', i.aVencer, 'laranja', 'a_vencer', i.valores.aVencer),
    kpi('Vencidas', i.vencidas, 'vermelho', 'vencidas', i.valores.vencidas),
  ]);
}

function barra(d) {
  const f = d.filtros;
  const filtro = (rotulo, nome, opcoes, valor, vazio) => ui.campo({ rotulo, nome, tipo: 'selecao', opcoes, valor, vazio, atributos: { 'data-a': 'faturas.filtro', 'data-filtro': nome } });
  const filtros = H`<div class="faturas-filtros">
    ${filtro('Tipo', 'tipo', d.opcoes.tipos, f.tipo, 'Todos os tipos')}
    ${filtro('Parceira', 'empresa', d.opcoes.parceiras.map((p) => ({ valor: p.id, rotulo: p.nome })), f.empresa || '', 'Todas as parceiras')}
    ${filtro('Mês (competência)', 'mes', d.opcoes.meses.map((m) => ({ valor: m, rotulo: fmt.mes(m) })), f.mes, 'Todos os meses')}
  </div>`;
  const acoes = [
    d.pode.editar ? ui.botao({ rotulo: d.desatualizadas ? `Atualizar situação das faturas (${d.desatualizadas})` : 'Atualizar situação das faturas', icone: 'atualizar', pequeno: true, acao: 'faturas.sincronizar',
      titulo: 'Põe cada fatura em aberto na etapa que a data pede (A vencer, Vence em breve, Vencida)' }) : '',
    ui.botao({ rotulo: 'Exportar', icone: 'planilha', pequeno: true, acao: 'faturas.exportar', desabilitado: !d.faturas.length, titulo: 'Baixar as faturas desta lista (CSV para o Excel)' }),
  ].filter(Boolean);
  return H`<div class="faturas-barra">${filtros}${ui.fila(acoes)}</div>`;
}

function tabelaDeFaturas(d) {
  if (d.vazio) {
    return ui.vazio('As faturas do pacote mensal aparecem aqui quando forem geradas pelo botão "Gerar faturas"; orçamentos aprovados e outras receitas, por "Nova fatura". Cada fatura fica no funil Faturas do Bitrix24.',
      { titulo: 'Nenhuma fatura lançada ainda', icone: 'cartao', acoes: d.pode.editar ? [ui.botao({ rotulo: 'Nova fatura', icone: 'mais', acao: 'faturas.nova' })] : null });
  }
  const filtrado = d.filtros.tipo || d.filtros.empresa || d.filtros.mes || d.filtros.situacao;
  return H`<div class="faturas-tabela">${ui.tabela({
    colunas: [
      { rotulo: 'Empresa', forte: true, celula: (f) => H`<span title="${f.empresa || f.cliente}">${f.empresaId ? curto(f.empresa) : f.cliente || 'Cliente direto'}</span>` },
      { rotulo: 'Fatura', celula: (f) => rotuloDaFatura(f), sub: (f) => subDaFatura(f) },
      { rotulo: 'Vencimento', celula: (f) => H`<span class="faturas-curto">${fmt.data(f.vencimento)}</span>` },
      { rotulo: 'Valor', celula: (f) => H`<span class="faturas-curto dx-num">${fmt.dinheiro(f.valor)}</span>` },
      { rotulo: 'Atraso e multa diária', celula: (f) => encargosTexto(f), sub: (f) => (f.encargos ? `total hoje ${fmt.dinheiro(f.encargos.total)}` : '') },
      { rotulo: 'Situação', celula: (f) => situacaoChip(f) },
      { rotulo: 'Lembrete ao financeiro da empresa', celula: (f) => lembreteCelula(f, d.pode.editar) },
    ],
    linhas: d.faturas,
    vazio: filtrado ? 'Nenhuma fatura com estes filtros. Troque o tipo, a parceira ou o mês, ou limpe os filtros.' : 'Nenhuma fatura nesta situação.',
    linha: (f) => ({ acao: 'faturas.abrir', dados: { id: f.id } }),
  })}</div>${filtrado && !d.faturas.length ? H`<div class="dx-fila fim">${ui.botao({ rotulo: 'Limpar filtros', pequeno: true, acao: 'faturas.limpar' })}</div>` : ''}`;
}

function rodapeDaTabela(d) {
  const p = d.parametros;
  const encargos = p.multaPct == null || p.jurosDiaPct == null
    ? 'multa [MULTA] e juros [JUROS] por dia ainda não definidos em Parâmetros'
    : `multa de ${pctOu(p.multaPct)} e juros de ${pctOu(p.jurosDiaPct)} ao dia, calculados a cada dia`;
  const etapas = p.autoEtapas ? 'a situação segue a data sozinha, a cada hora' : 'a atualização automática da situação está desligada em Parâmetros';
  return H`<p class="faturas-pe">Vencidas: ${encargos}; ${etapas}. Sem o Asaas o boleto não é emitido nem atualizado, e sem e-mail e WhatsApp conectados cada lembrete da régua é enviado à mão.${d.foraDaTabela ? ` Mostrando as primeiras ${d.faturas.length}: use os filtros para ver as outras ${d.foraDaTabela}.` : ''}</p>`;
}

// Leitura que passou do teto (crm/modulos/faturas.js, "leitura"): o que ficou de fora é o mais antigo, e a tela diz isso.
function corte(d) {
  const c = d.cortado || {}, n = fmt.numero(d.corte);
  return DX.juntar([
    c.abertas ? ui.nota(`Há mais de ${n} faturas em aberto no Bitrix24: a tabela, a régua e os números contam as ${n} mais recentes.`, 'laranja') : '',
    c.encerradas ? ui.nota(`Há mais de ${n} faturas pagas e canceladas no Bitrix24: a tabela, os indicadores e os filtros contam as ${n} mais recentes. As somas do mês, em "Separação de valores", estão completas.`, 'laranja') : '',
  ]);
}

function cartaoDasFaturas(d) {
  const f = d.filtros, i = d.indicadores;
  const parceira = f.empresa ? (d.opcoes.parceiras.find((p) => p.id === f.empresa) || {}).nome : '';
  const titulo = DX.juntar([f.tipo ? NOMES_TIPO[f.tipo] : 'Todas as faturas', parceira ? curto(parceira) : 'todas as empresas', f.mes ? fmt.mes(f.mes) : ''], ' · ');
  const pilulas = ui.pilulas([
    { id: '', rotulo: `Todas · ${i.emitidas}` },
    { id: 'pagas', rotulo: `Pagas · ${i.pagas}`, tom: 'verde' },
    { id: 'a_vencer', rotulo: `A vencer · ${i.aVencer}`, tom: 'laranja' },
    { id: 'vencidas', rotulo: `Vencidas · ${i.vencidas}`, tom: 'vermelho' },
    i.canceladas || f.situacao === 'canceladas' ? { id: 'canceladas', rotulo: `Canceladas · ${i.canceladas}`, tom: 'cinza' } : null,
  ], f.situacao, 'faturas.situacao');
  return ui.cartao({ id: 'faturas-lista', titulo, acoes: pilulas, corpo: H`${corte(d)}${barra(d)}${tabelaDeFaturas(d)}`, rodape: rodapeDaTabela(d) });
}

// Orçamento que a parceira aprovou e que ninguém faturou ainda. Só aparece quando há algum; nada é gerado sozinho.
function cartaoDosOrcamentos(d) {
  const o = d.orcamentosSemFatura;
  if (!o || !o.total) return '';
  return ui.cartao({
    id: 'faturas-orcamentos', titulo: `Orçamentos aprovados sem fatura · ${o.total}`, tom: 'laranja',
    sub: `${fmt.dinheiro(o.valor)} aprovados pelas parceiras e ainda não faturados.${o.total > o.itens.length ? ` Mostrando os ${o.itens.length} mais antigos.` : ''}`,
    corpo: ui.lista(o.itens.map((x) => ({
      rotulo: `${x.empresaId ? curto(x.empresa) : 'Cliente direto'} · ${x.cliente || x.numero}`,
      sub: DX.juntarTexto([x.numero, x.tese, x.etapa, x.enviadoEm ? `orçamento enviado em ${fmt.data(x.enviadoEm)}` : ''], ' · '),
      valor: H`<span class="faturas-orc"><b class="faturas-curto">${x.valor ? fmt.dinheiro(x.valor) : 'sem valor no caso'}</b>${d.pode.editar ? ui.botao({ rotulo: 'Nova fatura', icone: 'mais', pequeno: true, acao: 'faturas.nova', dados: { caso: x.casoId } }) : ''}</span>`,
    })), { linhas: true }),
  });
}

function cartaoDaRegua(d) {
  const hoje = d.lembretes.length
    ? H`<div class="faturas-hoje"><h3>Lembretes de hoje · ${d.lembretes.length}</h3>${d.lembretes.map((l) => ui.ficha({
      titulo: `${l.passo} · ${(l.empresaId ? curto(l.empresa) : l.cliente) || 'Cliente direto'}`, tom: l.passo === 'D+10' ? 'vermelho' : l.passo === 'D+3' ? 'laranja' : '',
      texto: `${l.titulo} · ${l.atraso > 0 ? `venceu em ${fmt.data(l.vencimento)}` : `vence ${l.vencimento === d.hoje ? 'hoje' : `em ${fmt.data(l.vencimento)}`}`}`,
      acoes: d.pode.editar ? ui.botao({ rotulo: 'Enviar lembrete', icone: 'enviar', pequeno: true, acao: 'faturas.lembrete', dados: { id: l.id } }) : '',
      acao: 'faturas.abrir', dados: { id: l.id },
    }))}</div>`
    : H`<div class="faturas-hoje"><p class="dx-mt dx-pq">${d.vazio ? 'Quando houver fatura em aberto, o lembrete de cada dia aparece aqui.' : 'Nenhum lembrete a enviar hoje.'}</p></div>`;
  const nc = ui.naoConectado('E-mail e WhatsApp', 'O CRM ainda não envia sozinho: em cada lembrete do dia, copie o texto pronto, envie pelo e-mail ou WhatsApp do escritório ao financeiro da empresa e marque como enviado (fica na fatura e no histórico).');
  return ui.cartao({
    titulo: 'Régua de cobrança automática', acoes: ui.chip('envio manual por enquanto', 'laranja'),
    corpo: H`${ui.linhaTempo(REGUA.map((r) => ({ quando: r.passo, texto: r.texto, tom: r.tom })), { modo: 'regua' })}${hoje}<div class="dx-mt">${nc}</div>`,
  });
}

function cartaoDaSeparacao(d) {
  const s = d.separacao, mes = fmt.mes(s.mes).replace(/ de \d{4}$/, '');
  const acordos = DX.pode('acordos') ? H`<a href="${DX.rota('acordos')}">Acordos e repasses</a>` : 'Acordos e repasses';
  return ui.cartao({
    titulo: 'Separação de valores', tom: 'azul',
    corpo: H`<div class="faturas-sep">
      <p>Faturas das parceiras pagam <b>serviços do pacote e orçamentos</b>.</p>
      <p>Honorários dos clientes vêm do <b>contrato direto</b> com o escritório.</p>
      <p>Parcelas de acordo trabalhista ficam em <b>conta de terceiros</b> até o repasse ao cliente. Ver ${acordos}.</p>
      ${ui.lista([
        { rotulo: `Recebido das faturas em ${mes}`, sub: 'pacotes, orçamentos e outras receitas', valor: fmt.dinheiro(s.escritorio.recebido), tom: 'verde' },
        { rotulo: 'Faturas em aberto', sub: 'a vencer e vencidas', valor: fmt.dinheiro(s.escritorio.emAberto) },
        { rotulo: `Honorários de acordos recebidos em ${mes}`, sub: 'a parte do escritório nas parcelas', valor: fmt.dinheiro(s.honorarios) },
        { rotulo: 'Em conta de terceiros', sub: `${fmt.plural(s.terceiros.parcelas, 'parcela')} aguardando repasse ao cliente`, valor: fmt.dinheiro(s.terceiros.emConta), tom: s.terceiros.emConta ? 'laranja' : '' },
        { rotulo: `Repassado aos clientes em ${mes}`, valor: fmt.dinheiro(s.terceiros.repassado) },
      ])}
    </div>`,
  });
}

DX.tela('faturas', {
  titulo: 'Faturas e cobrança',
  abrir: async ({ q }) => {
    painel = await DX.api(DX.url('/api/faturas/painel', { situacao: q.situacao, tipo: q.tipo, empresa: q.empresa, mes: q.mes }));
    const d = painel;
    return H`${cabecalho(d)}
      ${indicadores(d)}
      ${cartaoDosOrcamentos(d)}
      ${cartaoDasFaturas(d)}
      ${ui.grade([cartaoDaRegua(d), cartaoDaSeparacao(d)], { min: 400 })}`;
  },
});

/* ---------- filtros: ficam no endereço (dá para voltar e mandar o link), sem um passo no histórico a cada troca ---------- */
function trocar(mudanca) {
  const q = Object.assign({}, (DX.atual() || {}).q, mudanca);
  history.replaceState(null, '', DX.rota('faturas', { situacao: q.situacao, tipo: q.tipo, empresa: q.empresa, mes: q.mes }));
  return DX.recarregar();
}
DX.acao('faturas.situacao', ({ id }) => trocar({ situacao: id || '' }));
DX.acao('faturas.filtro', ({ filtro, valor }) => trocar({ [filtro]: valor || '' }));
DX.acao('faturas.limpar', () => trocar({ situacao: '', tipo: '', empresa: '', mes: '' }));

DX.acao('faturas.exportar', () => {
  const linhas = (painel.faturas || []).map((f) => [
    f.empresa || '', f.cliente || '', NOMES_TIPO[f.tipo], f.titulo, f.competencia, fmt.data(f.vencimento), f.valor, situacaoTexto(f), f.atraso || '',
    f.encargos ? f.encargos.multa : '', f.encargos ? f.encargos.jurosDia : '', f.encargos ? f.encargos.total : '', f.pagoEm ? fmt.data(f.pagoEm) : '', f.valorPago || '',
    f.regua && f.regua.ultimo ? `${f.regua.ultimo.passo}${f.regua.ultimo.quando ? ` ${fmt.dataHora(f.regua.ultimo.quando)}` : ''}` : '', f.regua && f.regua.devido ? f.regua.devido : '',
  ]);
  DX.csv(`faturas-${painel.hoje}.csv`, ['Empresa', 'Cliente', 'Tipo', 'Fatura', 'Competência', 'Vencimento', 'Valor', 'Situação', 'Dias de atraso', 'Multa', 'Juros por dia', 'Total atualizado',
    'Pago em', 'Valor pago', 'Último lembrete', 'Lembrete a enviar'], linhas);
});
function situacaoTexto(f) {
  return { vencida: 'Vencida', vence_em_breve: 'Vence em breve', a_vencer: 'A vencer', paga: 'Paga', aguardando_repasse: 'Paga', cancelada: 'Cancelada' }[f.situacao] || f.situacao;
}

DX.acao('faturas.sincronizar', async () => {
  const r = await DX.api('/api/faturas/sincronizar', {});
  DX.aviso(r.mudaram ? `${fmt.plural(r.mudaram, 'fatura')} com a situação atualizada no Bitrix24.` : 'Todas as faturas já estavam na situação certa.');
  await DX.recarregar();
});

/* ---------- detalhe da fatura ---------- */
function reguaDaFatura(f) {
  if (!f.regua) return '';
  return ui.linhaTempo(f.regua.passos.map((p, i) => {
    const marca = p.marcado ? `enviado${p.quando ? ` ${quandoFoi(p.quando)}` : ''}${p.quem ? ` · ${p.quem}` : ''}` : p.passo === f.regua.devido ? 'a enviar hoje' : p.alcancado ? 'não enviado' : `previsto para ${fmt.data(p.dia)}`;
    return { quando: p.passo, titulo: REGUA[i].texto, texto: marca, tom: p.passo === f.regua.devido ? 'laranja' : p.marcado ? 'verde' : '' };
  }), { modo: 'regua' });
}
function cobrancaDaFatura(f) {
  const aberta = f.grupo === 'vencidas' || f.grupo === 'a_vencer';
  if (f.boleto || f.pix) {
    return H`<div class="dx-pilha">
      <h3>Boleto e PIX da fatura</h3>
      ${ui.fila([f.boleto ? H`<a class="dx-bt pq" href="${f.boleto}" target="_blank" rel="noopener noreferrer">${ui.icone('externo')}<span>Abrir boleto</span></a>` : '', f.pix ? ui.botao({ rotulo: 'Copiar PIX', icone: 'copiar', pequeno: true, acao: 'faturas.pix', dados: { id: f.id } }) : ''])}
      ${f.pix ? H`<p class="faturas-pix">${f.pix}</p>` : ''}
      ${aberta && !DX.conexao('asaas') ? H`<p class="dx-mt dx-pq">O Asaas não está conectado: o CRM não fica sabendo do pagamento nem atualiza o boleto vencido. Confira no extrato do banco e registre o recebimento aqui.</p>` : ''}
    </div>`;
  }
  if (!aberta) return '';
  // Fatura sem parceira (cliente direto) não entra no Portal do Parceiro: o Portal lista só as faturas da empresa.
  const onde = f.empresaId ? 'está registrada no CRM e aparece no Portal da parceira sem boleto' : 'está registrada no CRM (cliente direto: não aparece no Portal do Parceiro)';
  return ui.naoConectado('asaas', `Esta fatura não tem boleto nem PIX: ${onde}. Combine o pagamento por transferência ou PIX do escritório e registre o recebimento aqui.`);
}
function detalhe(f, pode) {
  const aberta = f.grupo === 'vencidas' || f.grupo === 'a_vencer';
  const encargos = f.situacao === 'vencida'
    ? { rotulo: 'Atraso e encargos', valor: encargosTexto(f), sub: f.encargos ? `total hoje ${fmt.dinheiro(f.encargos.total)}` : 'percentuais a definir em Parâmetros' }
    : null;
  const pago = f.pagoEm ? { rotulo: 'Recebido', valor: fmt.dinheiro(f.valorPago || f.valor), sub: `em ${fmt.data(f.pagoEm)}${f.multa ? ` · multa e juros ${fmt.dinheiro(f.multa)}` : ''}` } : null;
  // No modo de exemplo o telefone é fictício (pode ser de alguém de verdade): fica só o número, sem o link do WhatsApp.
  const fone = f.contato && f.contato.whats ? fmt.telefone(f.contato.whats.replace(/^55/, '')) : '';
  const contato = f.contato ? H`<div class="dx-pilha"><h3>Financeiro ${f.contato.para === 'parceira' ? 'da empresa' : 'do cliente'}</h3><div class="faturas-contato">
      <span>${f.contato.email ? H`<a href="${`mailto:${paraMailto(f.contato.email)}`}">${f.contato.email}</a>` : H`<span class="dx-mt">sem e-mail no cadastro</span>`}</span>
      <span>${!fone ? H`<span class="dx-mt">sem WhatsApp no cadastro</span>` : DX.eu.demo ? fone : H`<a href="${`https://wa.me/${f.contato.whats}`}" target="_blank" rel="noopener noreferrer">WhatsApp ${fone}</a>`}</span>
    </div></div>` : '';
  const botoes = pode && aberta ? [
    f.regua && f.regua.devido ? ui.botao({ rotulo: `Enviar lembrete ${f.regua.devido}`, icone: 'enviar', acao: 'faturas.lembrete', dados: { id: f.id } }) : '',
    ui.botao({ rotulo: 'Cancelar fatura', tipo: 'perigo', acao: 'faturas.cancelar', dados: { id: f.id } }),
    ui.botao({ rotulo: 'Registrar recebimento', tipo: 'primario', icone: 'check', acao: 'faturas.receber', dados: { id: f.id } }),
  ].filter(Boolean) : pode && f.grupo === 'pagas' ? [ui.botao({ rotulo: 'Desfazer recebimento', tipo: 'perigo', acao: 'faturas.desfazer', dados: { id: f.id } })] : [];
  return H`<div class="faturas-det" id="faturas-detalhe">
    ${ui.fatos([
      { rotulo: f.empresaId ? 'Parceira' : 'Cliente', valor: f.empresa || f.cliente || 'Cliente direto', sub: f.numeroCaso ? `caso ${f.numeroCaso}${f.empresaId && f.cliente ? ` · ${f.cliente}` : ''}` : '' },
      { rotulo: 'Tipo', valor: NOMES_TIPO[f.tipo], sub: f.competencia ? `competência ${fmt.mes(f.competencia)}` : '' },
      { rotulo: 'Valor', valor: fmt.dinheiro(f.valor), sub: `vence em ${fmt.data(f.vencimento)}` },
      { rotulo: 'Situação', valor: situacaoChip(f), sub: f.etapa !== situacaoTexto(f) && aberta ? `no Bitrix24: ${f.etapa}` : '' },
      encargos, pago,
    ])}
    ${cobrancaDaFatura(f)}
    ${f.regua ? H`<div class="dx-pilha"><h3>Régua de cobrança</h3>${reguaDaFatura(f)}</div>` : ''}
    ${contato}
    ${!pode && aberta ? ui.nota('Somente leitura: o recebimento, o cancelamento e os lembretes ficam com a diretoria e o financeiro.', 'cinza') : ''}
    ${botoes.length ? H`<div class="dx-modal-pe">${botoes}</div>` : ''}
  </div>`;
}
DX.acao('faturas.abrir', ({ id }) => {
  const f = linhaDe(id);
  if (!f) return;
  DX.modal(f.titulo, detalhe(f, painel.pode.editar), { largura: 'grande' });
});
DX.acao('faturas.pix', async ({ id }) => {
  const f = linhaDe(id);
  if (f && f.pix) await copiar(f.pix, null);
});

async function copiar(texto, campo) {
  let copiou = false;
  // dentro da moldura do Bitrix24 a área de transferência pode estar bloqueada: tenta também pelo campo selecionado
  try { await navigator.clipboard.writeText(texto); copiou = true; } catch (e) { copiou = false; }
  if (!copiou && campo) { campo.focus(); campo.select(); try { copiou = document.execCommand('copy'); } catch (e) { copiou = false; } }
  if (copiou) DX.aviso('Texto copiado.');
  else DX.aviso(campo ? 'Não deu para copiar sozinho: o texto está selecionado, copie com Ctrl+C.' : 'Não deu para copiar sozinho: selecione o texto e copie com Ctrl+C.', true);
}
// Fecha o detalhe que estiver aberto por baixo do formulário que terminou.
function fecharDetalhe() { if (document.getElementById('faturas-detalhe')) DX.fecharModal(); }

/* ---------- recebimento e cancelamento ---------- */
// Valor menor que o da fatura: o servidor recusa com "Falta R$ …" (409) e a tela pergunta o que fazer com o que falta. Devolve a
// resposta do servidor ou null (a pessoa desistiu).
const ehFalta = (e) => !!e && e.status === 409 && /^Falta R\$/.test(e.message);
async function perguntarRestante(corpo, falta, hoje) {
  let feito = null;
  await DX.perguntar('Recebido a menos: o que fazer com o restante?', [
    { nome: 'restante', rotulo: 'O que falta', tipo: 'escolha', obrigatorio: true, opcoes: [
      { valor: 'nova', rotulo: 'Lançar o restante como nova fatura' }, { valor: 'desconto', rotulo: 'Dar como desconto' }] },
    { nome: 'venceRestante', rotulo: 'Vencimento da nova fatura', tipo: 'data', min: hoje, ajuda: 'Só para "nova fatura". Ela sai com a mesma parceira, o mesmo caso e o mesmo tipo.' },
    { nome: 'motivo', rotulo: 'Motivo do desconto', tipo: 'area', min: 10, max: 500, linhas: 2, ajuda: 'Só para "desconto". Fica no histórico.' },
  ], {
    botao: 'Registrar recebimento', texto: falta.replace(/ Escolha: .*$/, ''),
    enviar: async (v) => { feito = await DX.api('/api/faturas/receber', Object.assign({}, corpo, { restante: v.restante }, v.restante === 'nova' ? { venceRestante: v.venceRestante } : { motivo: v.motivo })); feito.escolha = v.restante; },
  });
  return feito;
}
DX.acao('faturas.receber', async ({ id }) => {
  const f = linhaDe(id);
  if (!f) return;
  let feito = null, falta = null, corpo = null;
  const r = await DX.perguntar('Registrar recebimento', [
    { nome: 'pagoEm', rotulo: 'Pago em', tipo: 'data', valor: painel.hoje, max: painel.hoje, obrigatorio: true },
    { nome: 'valorPago', rotulo: 'Valor recebido', tipo: 'dinheiro', valor: noCampo(f.valor), min: 0.01, obrigatorio: true,
      ajuda: f.encargos ? `Com multa e juros, o valor de hoje é ${fmt.dinheiro(f.encargos.total)}. O que passar do valor da fatura fica registrado como multa.` : 'O que passar do valor da fatura fica registrado como multa e juros. Se for menos, você escolhe o que fazer com o restante.' },
  ], {
    botao: 'Registrar recebimento',
    texto: `${f.titulo} · ${f.empresa || f.cliente || 'Cliente direto'} · ${fmt.dinheiro(f.valor)}, vencimento ${fmt.data(f.vencimento)}. Sem o Asaas, o pagamento é conferido no extrato do banco e registrado aqui.`,
    enviar: async (v) => {
      corpo = { id: f.id, pagoEm: v.pagoEm, valorPago: v.valorPago };
      try { feito = await DX.api('/api/faturas/receber', corpo); } catch (e) { if (!ehFalta(e)) throw e; falta = e.message; }
    },
  });
  if (!r) return;
  if (falta) feito = await perguntarRestante(corpo, falta, painel.hoje);
  if (!feito) return;
  fecharDetalhe();
  DX.aviso(feito.escolha === 'nova' ? 'Recebimento registrado: o restante virou uma nova fatura.' : feito.escolha === 'desconto' ? 'Recebimento registrado com desconto.' : 'Recebimento registrado: a fatura está paga.');
  await DX.recarregar();
});
DX.acao('faturas.desfazer', async ({ id }) => {
  const f = linhaDe(id);
  if (!f) return;
  let feito = null;
  await DX.perguntar('Desfazer recebimento', [
    { nome: 'motivo', rotulo: 'Motivo', tipo: 'area', min: 10, max: 1000, obrigatorio: true, ajuda: 'Fica no histórico do caso ou, sem caso, na linha do tempo da fatura no Bitrix24.' },
  ], {
    botao: 'Desfazer recebimento', perigo: true, cancelar: 'Voltar',
    texto: `${f.titulo} · ${f.empresa || f.cliente || 'Cliente direto'} · ${fmt.dinheiro(f.valorPago || f.valor)}${f.pagoEm ? ` recebidos em ${fmt.data(f.pagoEm)}` : ''}. A fatura volta a ficar em aberto, a vencer ou vencida pela data, sem data nem valor de pagamento. Se o restante tinha virado outra fatura, ela é cancelada junto.`,
    enviar: async (v) => { feito = await DX.api('/api/faturas/desfazer', { id: f.id, motivo: v.motivo }); },
  });
  if (!feito) return;
  fecharDetalhe();
  DX.aviso(`Recebimento desfeito: a fatura voltou para "${feito.etapa}".${feito.novaCancelada ? ` A fatura do restante (nº ${feito.novaCancelada}) foi cancelada.` : ''}`);
  pendencias(feito);
  await DX.recarregar();
});
DX.acao('faturas.cancelar', async ({ id }) => {
  const f = linhaDe(id);
  if (!f) return;
  const r = await DX.perguntar('Cancelar fatura', [
    { nome: 'motivo', rotulo: 'Motivo do cancelamento', tipo: 'area', min: 10, max: 1000, obrigatorio: true, ajuda: 'Fica no histórico do caso ou, sem caso, na linha do tempo da fatura no Bitrix24.' },
  ], {
    botao: 'Cancelar fatura', perigo: true, cancelar: 'Voltar',
    texto: `${f.titulo} · ${f.empresa || f.cliente || 'Cliente direto'} · ${fmt.dinheiro(f.valor)}. A fatura sai das cobranças e do Portal como cancelada.`,
    enviar: (v) => DX.api('/api/faturas/cancelar', { id: f.id, motivo: v.motivo }),
  });
  if (!r) return;
  fecharDetalhe();
  DX.aviso('Fatura cancelada.');
  await DX.recarregar();
});

/* ---------- régua: texto pronto, contatos e "Marquei como enviado" ---------- */
const NOTAS_DO_PASSO = {
  'D+3': 'Alerta à coordenação: a coordenadora administrativa já vê esta fatura vencida na agenda de Anuências e documentos, para a cobrança.',
  // O Portal guarda a situação da parceira com ele (rota interna /interno/situacao): o campo "Situação no portal" do Bitrix24
  // não bloqueia o acesso, e nenhuma tela do CRM chama essa rota ainda.
  'D+10': 'Sugestão de suspensão: suspender o acesso da parceira ao Portal é decisão manual da diretoria e ainda não pode ser feita pelo CRM. Este lembrete não suspende nada.',
};
DX.acao('faturas.lembrete', ({ id }) => {
  const f = linhaDe(id);
  if (!f || !f.mensagem) return DX.aviso('Esta fatura não tem lembrete a enviar hoje. Atualize a tela.', true);
  const m = f.mensagem, c = f.contato || {};
  // No modo de exemplo os telefones são fictícios (podem ser de alguém de verdade): o link do WhatsApp abre sem destinatário.
  const fone = DX.eu.demo ? '' : c.whats || '';
  if (document.getElementById('faturas-detalhe')) DX.fecharModal();
  DX.modal(`Lembrete ${m.passo} · ${curto(f.empresa) || f.cliente || 'Cliente direto'}`, H`<div class="dx-pilha faturas-msg">
    <p><b>${f.titulo}</b> · ${fmt.dinheiro(f.valor)} · ${f.atraso > 0 ? `venceu em ${fmt.data(f.vencimento)} (${fmt.plural(f.atraso, 'dia')})` : `vence ${f.vencimento === painel.hoje ? 'hoje' : `em ${fmt.data(f.vencimento)}`}`}</p>
    ${ui.naoConectado('E-mail e WhatsApp', 'Copie o texto e envie pelo e-mail ou WhatsApp do escritório; depois marque como enviado. O registro fica na fatura (com a hora e quem marcou) e no histórico.')}
    ${NOTAS_DO_PASSO[m.passo] ? ui.nota(NOTAS_DO_PASSO[m.passo], m.passo === 'D+10' ? 'vermelho' : 'laranja') : ''}
    <div class="faturas-contato"><span>Para: <b>${c.nome || 'contato'}</b></span><span>${c.email || 'sem e-mail no cadastro'}</span><span>${c.whats ? fmt.telefone(c.whats.replace(/^55/, '')) : 'sem WhatsApp no cadastro'}</span></div>
    ${ui.campo({ id: 'faturas-msg-assunto', rotulo: 'Assunto do e-mail', nome: 'assunto', valor: m.assunto })}
    ${ui.campo({ id: 'faturas-msg-texto', rotulo: 'Texto do lembrete', nome: 'texto', tipo: 'area', valor: m.texto, linhas: 12 })}
    ${fone || !c.whats ? '' : ui.nota('Dados de exemplo: o telefone é fictício, então o link do WhatsApp abre sem destinatário.', 'cinza')}
    <div class="dx-modal-pe">
      ${ui.botao({ rotulo: 'Copiar texto', icone: 'copiar', acao: 'faturas.msg.copiar' })}
      <a class="dx-bt" href="${`mailto:${paraMailto(c.email)}`}" data-a="faturas.msg.email" data-email="${c.email || ''}">${ui.icone('enviar')}<span>Abrir no e-mail</span></a>
      <a class="dx-bt verde" href="https://wa.me/${fone}" target="_blank" rel="noopener noreferrer" data-a="faturas.msg.whats" data-fone="${fone}">${ui.icone('externo')}<span>Abrir no WhatsApp</span></a>
      ${ui.botao({ rotulo: 'Marquei como enviado', tipo: 'primario', icone: 'check', acao: 'faturas.msg.enviado', dados: { id: f.id, passo: m.passo },
        confirma: `Confirma que o lembrete ${m.passo} foi enviado pelo e-mail ou WhatsApp do escritório? O registro fica na fatura e no histórico e não pode ser apagado.` })}
    </div>
  </div>`, { largura: 'grande' });
});
const valorDe = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
DX.acao('faturas.msg.copiar', () => copiar(valorDe('faturas-msg-texto'), document.getElementById('faturas-msg-texto')));
// Os endereços são montados na hora do clique, com o texto como está no campo (a pessoa pode ter corrigido alguma coisa).
DX.acao('faturas.msg.email', (dados, el) => {
  el.href = `mailto:${paraMailto(dados.email)}?subject=${encodeURIComponent(valorDe('faturas-msg-assunto'))}&body=${encodeURIComponent(valorDe('faturas-msg-texto'))}`;
});
DX.acao('faturas.msg.whats', (dados, el) => {
  el.href = `https://wa.me/${String(dados.fone || '').replace(/\D/g, '')}?text=${encodeURIComponent(valorDe('faturas-msg-texto'))}`;
});
DX.acao('faturas.msg.enviado', async ({ id, passo }) => {
  const r = await DX.api('/api/faturas/lembrete', { id, passo });
  DX.fecharModal();
  DX.aviso(`Lembrete ${r.passo} registrado como enviado.`);
  pendencias(r);
  await DX.recarregar();
});

/* ---------- gerar as faturas do mês ---------- */
const SITUACAO_PREVIA = { ja_gerada: 'já gerada', venceu: 'vencimento já passou', sem_cadastro: 'cadastro incompleto' };
function telaDaGeracao(p) {
  const gerar = p.itens.filter((i) => i.situacao === 'gerar'), fora = p.itens.filter((i) => i.situacao !== 'gerar');
  const opcoes = gerar.map((i) => ({ valor: i.empresaId, rotulo: i.empresa,
    sub: `${fmt.dinheiro(i.valor)} · vence em ${fmt.data(i.vence)}${i.ajustado ? ` (o dia ${fmt.data(i.ajustado)} não é dia útil)` : ''}` }));
  const meses = ui.pilulas(p.competencias.map((m) => ({ id: m, rotulo: fmt.mes(m) })), p.competencia, 'faturas.gerar.mes');
  const lista = fora.length ? H`<div class="dx-pilha"><h3 class="dx-pq">Ficam de fora</h3>${ui.lista(fora.map((i) => ({
    rotulo: i.empresa, sub: i.motivo, chip: SITUACAO_PREVIA[i.situacao], chipTom: i.situacao === 'ja_gerada' ? 'verde' : i.situacao === 'venceu' ? 'laranja' : 'cinza',
    valor: i.situacao === 'ja_gerada' ? `fatura nº ${i.faturaId}` : i.valor ? fmt.dinheiro(i.valor) : '',
  })), { linhas: true })}</div>` : '';
  const venceu = fora.some((i) => i.situacao === 'venceu') ? ui.nota('Para a parceira cujo vencimento já passou, gere a fatura do mês seguinte ou lance uma "Nova fatura" do tipo Pacote mensal com outro vencimento.', 'cinza') : '';
  const total = gerar.reduce((t, i) => t + i.valor, 0);
  const corpo = gerar.length
    ? H`<form data-f="faturas.gerar.enviar" class="dx-pilha">
        ${ui.campo({ tipo: 'oculto', nome: 'competencia', valor: p.competencia })}
        ${ui.campo({ rotulo: `Parceiras com o pacote de ${fmt.mes(p.competencia)} a faturar`, nome: 'empresas', tipo: 'varios', opcoes, valor: gerar.map((i) => String(i.empresaId)), obrigatorio: true, colunas: 1 })}
        <p class="faturas-total">Com todas marcadas: ${fmt.plural(gerar.length, 'fatura')} · ${fmt.dinheiro(total)}. Desmarque a parceira que não deve ser faturada agora.</p>
        <div id="faturas-gerar-andamento"></div>
        <div class="dx-modal-pe">${ui.botao({ rotulo: 'Cancelar', acao: 'faturas.gerar.fechar' })}${ui.botao({ rotulo: 'Gerar as faturas marcadas', tipo: 'primario', enviar: true })}</div>
      </form>`
    : ui.vazio(`Nenhuma parceira com o pacote de ${fmt.mes(p.competencia)} a faturar.`, { titulo: 'Nada a gerar', icone: 'cartao' });
  return H`<div class="dx-pilha faturas-gerar" id="faturas-gerar">
    ${meses}
    ${ui.naoConectado('asaas', 'Sem o Asaas o boleto e o PIX não são emitidos. A fatura fica registrada no CRM (funil Faturas), aparece no Portal da parceira sem boleto e o recebimento é registrado aqui à mão.')}
    ${p.itens.length ? '' : ui.nota('Nenhuma parceira cadastrada no Bitrix24.', 'cinza')}
    ${corpo}${lista}${venceu}
  </div>`;
}
async function abrirGeracao(competencia) {
  const p = await DX.api(DX.url('/api/faturas/previa', { competencia }));
  if (document.getElementById('faturas-gerar')) DX.fecharModal();
  DX.modal(`Gerar faturas de ${fmt.mes(p.competencia)}`, telaDaGeracao(p), { largura: 'grande' });
}
DX.acao('faturas.gerar', ({ competencia }) => abrirGeracao(competencia));
DX.acao('faturas.gerar.mes', ({ id }) => abrirGeracao(id));
DX.acao('faturas.gerar.fechar', () => DX.fecharModal());
DX.form('faturas.gerar.enviar', async (c) => {
  // O servidor cria em rodadas (no máximo 10 por POST) e devolve as parceiras que não couberam: a tela manda de novo e mostra "x de y".
  const todas = [].concat(c.empresas || []), r = { criadas: [], puladas: [], falhas: [] };
  const passo = (feitas) => H`<p class="dx-confirma" role="status">Gerando: ${feitas} de ${todas.length}…</p>${ui.progresso(feitas, todas.length, 'azul')}`;
  DX.montar('#faturas-gerar-andamento', passo(0));
  let empresas = todas;
  while (empresas.length) {
    const v = await DX.api('/api/faturas/gerar', { competencia: c.competencia, empresas });
    r.criadas.push(...v.criadas); r.puladas.push(...v.puladas); r.falhas.push(...v.falhas);
    const restantes = v.restantes || [];
    if (restantes.length >= empresas.length) break;               // nada andou: não insiste
    empresas = restantes;
    DX.montar('#faturas-gerar-andamento', passo(todas.length - empresas.length));
  }
  DX.fecharModal();
  const partes = [r.criadas.length ? `${fmt.plural(r.criadas.length, 'fatura gerada', 'faturas geradas')} no CRM` : 'Nenhuma fatura nova',
    r.puladas.length ? `${fmt.plural(r.puladas.length, 'parceira')} já ${r.puladas.length === 1 ? 'estava' : 'estavam'} em dia` : ''].filter(Boolean);
  DX.aviso(`${partes.join('; ')}.`);
  for (const x of r.falhas) DX.aviso(`${x.empresa}: ${x.mensagem}`, true);
  await DX.recarregar();
});

/* ---------- nova fatura avulsa ---------- */
// Com o caso do cartão "Orçamentos aprovados sem fatura", abre preenchida: falta só o vencimento.
DX.acao('faturas.nova', async ({ caso }) => {
  const d = painel, hoje = d.hoje, o = caso ? d.orcamentosSemFatura.itens.find((x) => String(x.casoId) === String(caso)) : null;
  if (caso && !o) return;
  const parceira = o && d.opcoes.parceiras.some((p) => p.parceira && p.id === o.empresaId) ? o.empresaId : '';
  const r = await DX.perguntar('Nova fatura', [
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'escolha', valor: 'orcamento', obrigatorio: true, opcoes: [{ valor: 'orcamento', rotulo: 'Orçamento aprovado' }, { valor: 'outras', rotulo: 'Outras receitas' }, { valor: 'pacote', rotulo: 'Pacote mensal' }] },
    { nome: 'caso', rotulo: 'Número do caso', valor: o ? o.numero : '', dica: 'SOL-2026-0981', max: 20, ajuda: 'No orçamento, o número do caso: a parceira vem do caso. Deixe em branco nos outros tipos.' },
    { nome: 'empresaId', rotulo: 'Parceira', tipo: 'selecao', valor: parceira, vazio: 'Sem parceira (cliente direto ou a do caso)', opcoes: d.opcoes.parceiras.filter((p) => p.parceira).map((p) => ({ valor: p.id, rotulo: p.nome })) },
    { nome: 'titulo', rotulo: 'Título', valor: o ? DX.juntarTexto(['Orçamento', o.tese, o.cliente], ' · ').slice(0, 200) : '', obrigatorio: true, min: 3, max: 200, dica: 'Orçamento · revisão imobiliária' },
    { nome: 'valor', rotulo: 'Valor', tipo: 'dinheiro', valor: o && o.valor ? noCampo(o.valor) : '', obrigatorio: true, min: 0.01 },
    { nome: 'vence', rotulo: 'Vencimento', tipo: 'data', obrigatorio: true, min: hoje },
    { nome: 'competencia', rotulo: 'Competência', tipo: 'selecao', vazio: 'A do vencimento', opcoes: d.opcoes.competencias.concat(d.opcoes.meses.filter((m) => !d.opcoes.competencias.includes(m)).slice(0, 4)).map((m) => ({ valor: m, rotulo: fmt.mes(m) })),
      ajuda: 'Só faz diferença no pacote mensal (uma fatura por parceira e mês).' },
  ], {
    botao: 'Lançar fatura', largura: 'media',
    texto: 'Sem o Asaas a fatura é registrada no CRM sem boleto e, se for de uma parceira, aparece no Portal dela; o recebimento é registrado aqui à mão.',
    enviar: (v) => DX.api('/api/faturas/nova', v),
  });
  if (!r) return;
  DX.aviso('Fatura lançada.');
  await DX.recarregar();
});
})();
