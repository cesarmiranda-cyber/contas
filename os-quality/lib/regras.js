'use strict';
// Regras puras da OS: normalização, validação, totais, permissões e índice de busca.
const { CAMPOS, POR_KEY, LISTAS } = require('./campos');
const erro = (status, msg) => Object.assign(new Error(msg), { status });
const cent = v => Math.round((Number(v) || 0) * 100 + (Number(v) < 0 ? -1e-6 : 1e-6)) / 100;
// Emojis (fora do BMP) e caracteres de controle quebram a gravação em parte dos portais.
const txt = (v, max = 500) => String(v ?? '').replace(/[\u{10000}-\u{10FFFF}]/gu, '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max);
const norm = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const num = (v, nome, { min = 0, max = 1e8 } = {}) => {
  if (v === '' || v === null || v === undefined) return 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw erro(400, `${nome}: valor inválido.`);
  return n;
};
const op = (v, lista, nome) => { v = txt(v, 60); if (v && !LISTAS[lista].includes(v)) throw erro(400, `${nome}: opção inválida.`); return v; };
const dataReal = s => { const d = new Date(`${s}T00:00:00Z`); return !isNaN(d) && d.toISOString().slice(0, 10) === s; };
const dt = (v, nome) => { v = txt(v, 40); if (!v) return ''; const m = v.match(/^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)/); if (!m || !dataReal(m[1])) throw erro(400, `${nome}: data/hora inválida.`); return `${m[1]}T${m[2]}:${m[3]}`; };
const dia = (v, nome) => { v = txt(v, 40); if (!v) return ''; if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !dataReal(v)) throw erro(400, `${nome}: data inválida.`); return v; };
const idLinha = v => /^[a-z0-9]{4,16}$/.test(String(v || '')) ? String(v) : Math.random().toString(36).slice(2, 10).padEnd(8, '0');

// Tudo que um perfil pode liberar. `exige` = não funciona sem a outra permissão; ligar uma liga as que ela exige.
const ACOES = [
  { grupo: 'O que vê', itens: [
    { id: 'verValores', nome: 'Ver valores', dica: 'Preços, totais, orçamento e pagamento' },
    { id: 'verContato', nome: 'Ver contato do cliente', dica: 'Telefone, CPF/CNPJ, e-mail e endereço' },
    { id: 'relatorios', nome: 'Ver relatórios', exige: ['verValores'] }] },
  { grupo: 'Atendimento', itens: [
    { id: 'criar', nome: 'Abrir OS', exige: ['cliente', 'cabecalho', 'itens'] },
    { id: 'cliente', nome: 'Editar cliente e usar o WhatsApp', exige: ['verContato'] },
    { id: 'cabecalho', nome: 'Editar dados da OS', dica: 'Técnico, prazo, prioridade, veículo e defeito' },
    { id: 'itens', nome: 'Incluir e remover itens', exige: ['itensTecnico'] },
    { id: 'tarefa', nome: 'Criar tarefas no Bitrix' }] },
  { grupo: 'Oficina', itens: [
    { id: 'status', nome: 'Mudar etapa e usar o assistente' },
    { id: 'itensTecnico', nome: 'Registrar resultado dos testes' },
    { id: 'laudo', nome: 'Preencher laudo' },
    { id: 'servicos', nome: 'Lançar serviços', dica: 'Sem definir o preço' },
    { id: 'fotos', nome: 'Anexar fotos' }] },
  { grupo: 'Orçamento e pagamento', itens: [
    { id: 'servicosValor', nome: 'Definir preço dos serviços', exige: ['servicos', 'verValores'] },
    { id: 'pecas', nome: 'Lançar peças', exige: ['verValores'] },
    { id: 'vendas', nome: 'Lançar vendas', exige: ['verValores'] },
    { id: 'orcamento', nome: 'Montar e aprovar orçamento', exige: ['verValores'] },
    { id: 'valores', nome: 'Lançar deslocamento e outros', exige: ['verValores'] },
    { id: 'pagamento', nome: 'Registrar pagamento', exige: ['verValores'] },
    { id: 'desconto', nome: 'Dar desconto', exige: ['verValores'] }] },
  { grupo: 'Especial', itens: [
    { id: 'cancelar', nome: 'Cancelar OS e reabrir cancelada', exige: ['status'] },
    { id: 'reabrir', nome: 'Reabrir OS entregue', dica: 'Depois da entrega só o pagamento muda; o resto exige reabrir', exige: ['status'] }] },
];
const ACAO = new Map(ACOES.flatMap(g => g.itens).map(a => [a.id, a]));
// Só entra o que existe, já com o que cada permissão exige. "config" fica de fora: quem configura poderia se promover.
function limparPode(l) {
  const r = new Set(), poe = id => { if (ACAO.has(id) && !r.has(id)) { r.add(id); (ACAO.get(id).exige || []).forEach(poe); } };
  (Array.isArray(l) ? l : []).forEach(poe); return [...ACAO.keys()].filter(id => r.has(id));
}
const VE = ['verValores', 'verContato'], ATENDE = [...VE, 'criar', 'status', 'cliente', 'cabecalho', 'itens', 'itensTecnico', 'servicos', 'servicosValor', 'pecas', 'fotos', 'orcamento', 'valores', 'tarefa'];
// Perfis de fábrica. A empresa pode ajustar ou criar outros em Configurações; "admin" e "sem" não mudam.
const PAPEIS = {
  tecnico: { nome: 'Técnico', pode: ['status', 'laudo', 'fotos', 'servicos', 'itensTecnico'] },
  atendimento: { nome: 'Atendimento', pode: ATENDE },
  tecatende: { nome: 'Técnico e atendimento', pode: [...ATENDE, 'laudo'] },
  administrativo: { nome: 'Administrativo', pode: [...ATENDE, 'vendas', 'pagamento', 'relatorios'] },
  leitura: { nome: 'Somente leitura', pode: VE },
  admin: { nome: 'Administrador', pode: [...ACAO.keys(), 'config'] },
  sem: { nome: 'Sem acesso', pode: [] },
};
const FIXOS = ['admin', 'sem'];
// Aceita o nome de um perfil de fábrica ou o perfil já resolvido da pessoa.
const pode = (perfil, acao) => !!(typeof perfil === 'string' ? PAPEIS[perfil] : perfil)?.pode.includes(acao);
const perfilDe = u => u.perfil || u.papel;
const GRAVA = ['cliente', 'cabecalho', 'itens', 'itensTecnico', 'servicos', 'pecas', 'vendas', 'laudo', 'orcamento', 'valores', 'pagamento', 'desconto'];
const grava = perfil => GRAVA.some(a => pode(perfil, a));
const semValor = perfil => !pode(perfil, 'verValores'), semContato = perfil => !pode(perfil, 'verContato');
const CONTATO = ['cpfCnpj', 'telefone', 'telefone2', 'email', 'endRua', 'endNumero', 'endBairro', 'endCidade', 'endUf', 'endCep'];
// Os textos das listas trazem preço; o índice `busca` guarda telefone e CPF; o comprovante de autorização costuma ter os dois.
const COM_VALOR = ['servicosTxt', 'pecasTxt', 'vendasTxt', 'formaPgto', 'statusPgto', 'sinalData'];
const SO_ATENDIMENTO = ['autorizacaoArq'];
// Sempre uma cópia: a lista vem do cache, que é o mesmo para todos os perfis.
function ocultar(os, perfil) {
  const v = semValor(perfil), t = semContato(perfil); if (!v && !t) return os;
  const r = { ...os, campos: { ...os.campos } }, limpa = l => { for (const k of l) if (k in r.campos) r.campos[k] = ''; };
  if (t) limpa([...CONTATO, 'busca']);
  if (v) {
    limpa(COM_VALOR); for (const c of CAMPOS) if (c.tipo === 'money' && c.key in r.campos) r.campos[c.key] = 0;
    for (const k of ['servicos', 'pecas', 'vendas']) if (r[k]) r[k] = r[k].map(l => ({ ...l, valor: 0, ...('desconto' in l ? { desconto: 0 } : {}) }));
  }
  if (r.arquivos) { r.arquivos = { ...r.arquivos }; for (const k of SO_ATENDIMENTO) delete r.arquivos[k]; }
  return r;
}

const SERIALIZADO = new Set(['Bico injetor', 'Bomba injetora', 'Bomba de alta']);
const LINHA = {
  itens: (l, i) => {
    const n = `Item ${i + 1}`;
    const o = {
      id: idLinha(l.id), tipo: op(l.tipo, 'tipoItem', n), descricao: txt(l.descricao, 200), marca: txt(l.marca, 60), modelo: txt(l.modelo, 80),
      serie: txt(l.serie, 80), semSerie: !!l.semSerie, semSerieMotivo: txt(l.semSerieMotivo, 200), ano: txt(l.ano, 10), estado: txt(l.estado, 500),
      servico: op(l.servico, 'servicoItem', n), resultado: op(l.resultado, 'resultado', n), laudo: txt(l.laudo, 1000), destino: op(l.destino, 'destino', n),
      garantiaDias: l.garantiaDias === '' || l.garantiaDias == null ? '' : Math.trunc(num(l.garantiaDias, `${n}, garantia`, { max: 3650 })),
    };
    if (!o.tipo) throw erro(400, `${n}: escolha o tipo do item.`);
    if (o.semSerie) o.serie = '';
    if (SERIALIZADO.has(o.tipo) && !norm(o.serie)) {
      if (!o.semSerie) throw erro(400, `${n} (${o.tipo}): informe o número de série ou marque "sem série visível".`);
      if (o.semSerieMotivo.length < 3) throw erro(400, `${n} (${o.tipo}): justifique por que está sem série visível.`);
    }
    return o;
  },
  servicos: (l, i) => {
    const n = `Serviço ${i + 1}`;
    const o = {
      id: idLinha(l.id), descricao: txt(l.descricao, 200), itemId: txt(l.itemId, 16), tipo: op(l.tipo, 'servicoItem', n), inicio: dt(l.inicio, `${n}, início`), fim: dt(l.fim, `${n}, fim`),
      qtd: num(l.qtd === '' || l.qtd == null ? 1 : l.qtd, `${n}, quantidade`, { max: 9999 }), valor: cent(num(l.valor, `${n}, valor`)), tecnico: num(l.tecnico, `${n}, técnico`, { max: 1e12 }) || 0,
    };
    if (!o.descricao) throw erro(400, `${n}: descreva o serviço.`);
    if (o.inicio && o.fim && o.fim < o.inicio) throw erro(400, `${n}: o fim é antes do início.`);
    return o;
  },
  pecas: (l, i) => {
    const n = `Peça ${i + 1}`;
    const o = {
      id: idLinha(l.id), produtoId: num(l.produtoId, n, { max: 1e12 }), codigo: txt(l.codigo, 80), descricao: txt(l.descricao, 200), avulsaMotivo: txt(l.avulsaMotivo, 200),
      qtd: num(l.qtd === '' || l.qtd == null ? 1 : l.qtd, `${n}, quantidade`, { max: 9999 }), valor: cent(num(l.valor, `${n}, valor`)), desconto: cent(num(l.desconto, `${n}, desconto`)), tecnico: num(l.tecnico, n, { max: 1e12 }) || 0,
    };
    if (!o.descricao) throw erro(400, `${n}: descreva a peça.`);
    if (!o.produtoId && o.avulsaMotivo.length < 3) throw erro(400, `${n}: peça fora do cadastro precisa de justificativa.`);
    if (o.desconto > cent(o.qtd * o.valor)) throw erro(400, `${n}: desconto maior que o valor.`);
    return o;
  },
  vendas: (l, i) => {
    const n = `Venda ${i + 1}`;
    const o = {
      id: idLinha(l.id), produtoId: num(l.produtoId, n, { max: 1e12 }), descricao: txt(l.descricao, 200), serie: txt(l.serie, 80), condicao: op(l.condicao, 'condicao', n),
      qtd: num(l.qtd === '' || l.qtd == null ? 1 : l.qtd, `${n}, quantidade`, { max: 9999 }), valor: cent(num(l.valor, `${n}, valor`)), desconto: cent(num(l.desconto, `${n}, desconto`)),
      casco: !!l.casco, cascoSerie: txt(l.cascoSerie, 80), garantiaDias: l.garantiaDias === '' || l.garantiaDias == null ? '' : Math.trunc(num(l.garantiaDias, `${n}, garantia`, { max: 3650 })),
    };
    if (!o.descricao) throw erro(400, `${n}: informe o produto.`);
    if (o.desconto > cent(o.qtd * o.valor)) throw erro(400, `${n}: desconto maior que o valor.`);
    if (norm(o.serie) && o.qtd !== 1) throw erro(400, `${n}: produto com número de série é vendido por unidade (quantidade 1).`);
    return o;
  },
};
const LISTAS_OS = ['itens', 'servicos', 'pecas', 'vendas'];
const lista = (nome, v) => {
  if (!Array.isArray(v)) throw erro(400, `Lista de ${nome} inválida.`);
  if (v.length > 60) throw erro(400, `Limite de 60 linhas em ${nome}.`);
  const vistos = new Set();
  return v.map((l, i) => { const o = LINHA[nome](l && typeof l === 'object' ? l : {}, i); while (vistos.has(o.id)) o.id = idLinha(''); vistos.add(o.id); return o; });
};

function campo(c, v) {
  switch (c.tipo) {
    case 'string': return txt(v, c.settings?.ROWS > 1 ? 8000 : 250);
    case 'integer': return v === '' || v == null ? '' : Math.trunc(num(v, c.label, { max: 3650 }));
    case 'employee': return num(v, c.label, { max: 1e12 }) || 0;
    case 'money': return cent(num(v, c.label));
    case 'boolean': return v === true || v === 'Y';
    case 'date': return dia(v, c.label);
    case 'datetime': return dt(v, c.label);
    case 'enumeration': return op(v, c.lista, c.label);
    default: return undefined;
  }
}

// Junta o que o usuário mandou com o que já existe, respeitando o papel. Diferença em seção proibida é ignorada (a tela já a bloqueia).
function mesclar(atual, novo, papel) {
  const r = { campos: { ...atual.campos } };
  const f = novo.campos && typeof novo.campos === 'object' ? novo.campos : {};
  for (const c of CAMPOS) {
    if (c.sis || c.tipo === 'file' || !(c.key in f)) continue;
    if (pode(papel, c.secao)) r.campos[c.key] = campo(c, f[c.key]);
  }
  for (const k of LISTAS_OS) {
    const velho = atual[k] || [], mapa = new Map(velho.map(l => [l.id, l]));
    if (!(k in novo)) { r[k] = velho; continue; }
    if (k === 'itens' && !pode(papel, 'itens') && pode(papel, 'itensTecnico')) {
      // Técnico preenche resultado/laudo/destino dos itens que existem, mas não inclui nem remove peça.
      const n = new Map((Array.isArray(novo.itens) ? novo.itens : []).map(l => [l?.id, l]));
      r.itens = velho.map((l, i) => { const x = n.get(l.id); return x ? LINHA.itens({ ...l, resultado: x.resultado, laudo: x.laudo, destino: x.destino, estado: x.estado, servico: x.servico }, i) : l; });
      continue;
    }
    if (!pode(papel, k)) { r[k] = velho; continue; }
    r[k] = lista(k, novo[k]);
    if (k === 'servicos' && !pode(papel, 'servicosValor')) {
      r[k] = r[k].map(l => ({ ...l, valor: mapa.get(l.id)?.valor || 0 }));
      if (velho.some(l => l.valor > 0 && !r[k].some(x => x.id === l.id))) throw erro(403, 'Só quem cuida de valores pode remover um serviço já precificado.');
    }
    if ((k === 'pecas' || k === 'vendas') && !pode(papel, 'desconto')) {
      r[k] = r[k].map(l => ({ ...l, desconto: mapa.get(l.id)?.desconto || 0 }));
      const ruim = r[k].find(l => l.desconto > cent(l.qtd * l.valor)); if (ruim) throw erro(400, `"${ruim.descricao}": o desconto já concedido ficou maior que o valor.`);
    }
  }
  // Serviço ligado a um item que saiu da OS fica sem item, em vez de apontar para o nada.
  const ids = new Set(r.itens.map(l => l.id)); if (r.servicos.some(s => s.itemId && !ids.has(s.itemId))) r.servicos = r.servicos.map(s => (s.itemId && !ids.has(s.itemId) ? { ...s, itemId: '' } : s));
  r.assignedById = pode(papel, 'cabecalho') && novo.assignedById !== undefined ? num(novo.assignedById, 'Responsável', { max: 1e12 }) : atual.assignedById;
  r.contactId = pode(papel, 'cliente') && novo.contactId !== undefined ? num(novo.contactId, 'Contato', { max: 1e12 }) : atual.contactId;
  r.companyId = pode(papel, 'cliente') && novo.companyId !== undefined ? num(novo.companyId, 'Empresa', { max: 1e12 }) : atual.companyId;
  return r;
}

// Compara o que já está gravado com o que chegou. Os dois lados passam pela mesma limpeza: diferença de formato não conta como alteração.
function igual(atual, novo, perfil, fora = () => false) {
  const ks = CAMPOS.filter(c => c.tipo !== 'file' && !c.sis && !fora(c)).map(c => c.key), foto = x => JSON.stringify([ks.map(k => x.campos[k] || 0), LISTAS_OS.map(k => x[k]), x.assignedById, x.contactId, x.companyId]);
  return foto(mesclar(atual, atual, perfil)) === foto(mesclar(atual, novo, perfil));
}
// OS entregue: só o pagamento muda. Devolve o que gravar, ou null se mexeram em outra coisa.
function soPagamento(atual, novo, perfil) {
  return igual(atual, novo, perfil, c => c.secao === 'pagamento') ? mesclar(atual, { campos: Object.fromEntries(Object.entries(novo.campos || {}).filter(([k]) => POR_KEY[k]?.secao === 'pagamento')) }, perfil) : null;
}

const somaDias = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const linhas = a => a.map((s, i) => `${i + 1}. ${s}`).join('\n').slice(0, 9000);
const jun = (...a) => a.filter(Boolean).join(' · ');
const br = v => `R$ ${cent(v).toFixed(2).replace('.', ',')}`;

// Preenche tudo que é derivado (totais, textos legíveis, séries, garantia e índice de busca).
function calcular(os) {
  const c = os.campos, soma = (a, f) => cent(a.reduce((t, l) => t + f(l), 0));
  c.totalMao = soma(os.servicos, l => cent(l.qtd * l.valor));
  c.totalPecas = soma(os.pecas, l => cent(l.qtd * l.valor) - l.desconto);
  c.totalVendas = soma(os.vendas, l => cent(l.qtd * l.valor) - l.desconto);
  c.total = cent(c.totalMao + c.totalPecas + c.totalVendas + (c.outros || 0) - (c.desconto || 0));
  if (c.total < 0) throw erro(400, 'O desconto total é maior que o valor da OS.');
  c.totalHoras = cent(os.servicos.reduce((t, l) => t + (l.inicio && l.fim ? (Date.parse(l.fim + 'Z') - Date.parse(l.inicio + 'Z')) / 36e5 : 0), 0));
  c.qtdItens = os.itens.length;
  c.garantiaAte = c.saida && Number(c.garantiaDias) > 0 ? somaDias(c.saida.slice(0, 10), Number(c.garantiaDias)) : '';
  const nomeItem = new Map(os.itens.map((l, i) => [l.id, `item ${i + 1}`]));
  c.itensTxt = linhas(os.itens.map(l => jun(l.tipo, l.descricao, l.marca, l.modelo, l.serie ? `Série ${l.serie}` : l.semSerie ? `Sem série (${l.semSerieMotivo})` : '', l.servico, l.resultado, l.destino)));
  c.servicosTxt = linhas(os.servicos.map(l => jun(l.descricao, l.tipo, nomeItem.get(l.itemId), `${l.qtd} × ${br(l.valor)}`)));
  c.pecasTxt = linhas(os.pecas.map(l => jun(l.codigo, l.descricao, `${l.qtd} × ${br(l.valor)}`, l.desconto ? `desc. ${br(l.desconto)}` : '')));
  c.vendasTxt = linhas(os.vendas.map(l => jun(l.descricao, l.condicao, l.serie ? `Série ${l.serie}` : '', `${l.qtd} × ${br(l.valor)}`, l.casco ? `casco retido ${l.cascoSerie}` : '')));
  c.series = os.itens.map(l => l.serie).filter(Boolean).join('\n');
  c.seriesVendidas = os.vendas.map(l => l.serie).filter(Boolean).join('\n');
  c.cascos = [...os.itens.filter(l => l.destino === 'Casco retido').map(l => l.serie), ...os.vendas.filter(l => l.casco).map(l => l.cascoSerie)].filter(Boolean).join('\n');
  const t = [c.numero, c.clienteNome, c.cpfCnpj, c.telefone, c.telefone2, c.veiculo];
  for (const l of os.itens) t.push(l.serie, l.modelo);
  for (const l of os.vendas) t.push(l.serie, l.cascoSerie, l.descricao);
  for (const l of os.pecas) t.push(l.codigo);
  c.busca = `|${[...new Set(t.map(norm).filter(Boolean))].join('|')}|`.slice(0, 20000);
  return os;
}
const seriesDe = os => [...new Set([...os.itens.map(l => l.serie), ...os.vendas.map(l => l.serie), ...os.vendas.map(l => l.cascoSerie)].map(norm).filter(Boolean))];

module.exports = { erro, cent, txt, norm, PAPEIS, FIXOS, ACOES, ACAO, limparPode, pode, perfilDe, grava, semValor, semContato, ocultar, SO_ATENDIMENTO, mesclar, igual, soPagamento, calcular, seriesDe, somaDias, SERIALIZADO, LISTAS_OS, campo, POR_KEY };
