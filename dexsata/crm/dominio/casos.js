'use strict';
// Casos do CRM: leitura já mapeada do Bitrix24, lista com permissão e as transições de etapa do lado DEXSATA
// (ARQUITETURA.md, seções 4 e 5). Onde o Portal do Parceiro (portal/bitrix.js) já tem nome para um campo, o nome é o mesmo.
//
// ============================ FORMATOS (as telas dependem deles) ============================
// Em todos: id de negócio, contato, empresa e pasta é número (0 = não tem); id de usuário é texto ('' = não tem);
// dia é 'AAAA-MM-DD'; instante é ISO em UTC, igual a ctx.agora(); dinheiro é número em reais; lista é o NOME do item;
// sim/não é boolean. Campo vazio vem '' (0 nos números, [] nas listas): nenhum campo vem null nem undefined.
//
// c = await D.contexto(ctx, negocios) → { etapas: Map(STAGE_ID → { funil, nome, tipo }), listas: Map(CÓDIGO → Map(id → nome)),
//   contatos: Map(id → { id, nome, cpf, telefone, email, lgpdEm }), empresas: Map(id → empresa de bx.empresas),
//   usuarios: Map(id → nome), casos: Map(id → negócio bruto dos funis Indicações e Trabalhista que vieram em `negocios`) }
//   Quatro leituras em lote (dicionário, contatos, empresas, usuários), nunca uma por negócio. Passe juntos os registros e os
//   casos a que eles se referem: é do contexto que diligencia, publicacao, chamado e fatura tiram numeroCaso, cliente e advogado.
//
// D.caso(c, d) → { id, funil: 'Indicações' | 'Trabalhista', numero, titulo, tese, defesa, trabalhista, origem, etapa, etapaTipo: 'A' | 'G' | 'P',
//   movidoEm (instante em que o caso entrou na etapa de agora: MOVED_TIME do negócio; '' sem valor),
//   urgente, resumo, empresaId, empresa, contatoId, cliente, cpf (11 dígitos), cpfMascarado ('***.456.789-**'), telefone, email,
//   advogadoId, advogado, comercialId, comercial, criadoEm, enviadoEm, enviadoPor,
//   anuencia: { resposta: '' | 'Sem resposta' | 'SIM' | 'NÃO', em, msg1Em, lembretes }, distribuidoEm, aceiteEm, limiteProtocolo (dia), protocoladoEm,
//   processo, tribunal, parteContraria, fase, faseDetalhe, faseEm, ultimaMovimentacao (dia), valorCausa, resultado, motivoEncerramento,
//   orcamento: { valor, situacao, em }, defesaDados: { contra, autor, tipoAcao, arEm (dia), prazoDefesa (dia), audiencia, audienciaEm },
//   trab: { campanha, pedidos: [nome], vinculo, periodo, reclamada, contratoEnviadoEm, contratoAssinadoEm, reuniaoEm, motivoDesq,
//           acordo: { valor, parcelas, perc } },
//   docs: { total, resolvidos }, pastaId }
//   defesa = tese 'Defesa da empresa'; trabalhista = funil Trabalhista. No trabalhista a fase do processo está em faseDetalhe.
//
// D.checklist(c, d) → [{ n, item, nome, situacao: 'pendente' | 'enviado' | 'nao_aplica', arquivos: [{ id, nome, tamanho, em }], justificativa, modelo, multiplo }]
//   Itens de regras.checklist (defesa_empresa, trabalhista ou revisional), sempre completos e na ordem, cruzados com UF_CRM_DX_CHECKLIST.
//
// await D.casos(ctx, { funil, filtro, modulo, max, checklist }) → [caso mapeado], com `proprios` do módulo aplicado aqui (a tela
//   não monta a regra do dono). Com checklist: true, cada caso sai também com `checklist` (o mesmo de D.checklist).
//
// D.diligencia(c, d) — funil Diligências da parceira → { id, titulo, etapa, etapaTipo, coluna: 'novo' | 'andamento' | 'validando' | 'baixado',
//   criadoEm, empresaId, empresa, casoId, numeroCaso, cliente, advogadoId, advogado, pedido,
//   itens: [{ n, nome, arquivo (nome do PDF entregue, '' = falta), tamanho, em }], vence (dia), fatal (dia), cienciaEm, cienciaPor,
//   conclusao, motivoBaixa, tentativas: [{ data, meio, resultado }], informacoes, riscoEm, riscoPor, decisao, orientacao, recusas, maisPrazo }
//   O arquivo do item se baixa com D.diligencias.arquivo(ctx, id, n): o id dele nunca vai ao navegador.
//
// D.publicacao(c, d) — funil Publicações → { id, titulo, etapa, etapaTipo, criadoEm, fonte, publicadaEm (dia), texto, sugestao, processo, tribunal,
//   casoId, numeroCaso, cliente, advogadoId, advogado, distribuidoEm, prazoFatal (dia), prazoCriado (id do prazo criado, 0 = nenhum) }
//   advogadoId é o da própria publicação; se ela ainda não foi distribuída, o do caso.
//
// D.chamado(c, d) — funil Chamados → { id, numero ('CH-0012'), assunto, destino, etapa, etapaTipo, empresaId, empresa,
//   casoId, numeroCaso, cliente, advogadoId, advogado, abertoEm, abertoPor, primeiraResposta (instante), responsavelId, responsavel }
//
// D.fatura(c, d) — funil Faturas → { id, titulo, etapa, etapaTipo, criadoEm, empresaId, empresa, casoId, numeroCaso, cliente, advogadoId, advogado,
//   tipo: 'Pacote mensal' | 'Orçamento' | 'Parcela de acordo' | '' (outras receitas), valor, competencia ('AAAA-MM'), vencimento (dia),
//   vence (o mesmo dia: é o nome que D.faturas.situacao e D.faturas.encargos leem), parcela ('2/6'), pagoEm (dia), valorPago, multa,
//   recebidoEm (dia), honorarios, repasseValor, repasseEm (dia), boleto (só endereço https), pix, cobrancaAsaas, regua: [texto] }
//
// D.despesa(c, d) — funil Despesas → { id, titulo, etapa, etapaTipo, criadoEm, valor, categoria, favorecido, recorrencia, competencia,
//   vencimento (dia), vence (o mesmo dia), agendadaPara (dia; só na etapa 'Agendada'), pagoEm (dia), valorPago, origem }
//   Os comprovantes (de despesa e de repasse) não estão no negócio: ficam na tabela anexos (D.anexos).
//
// ============================ TRANSIÇÕES ============================
// await D.transicao(ctx, id, acao, dados) → { etapa } (e `avisos: [texto]` quando a etapa mudou mas algo que vem depois falhou:
//   histórico, mensagem para a parceira, prazo ou transferência de prazos — mostre os avisos a quem fez a ação).
//   Também vem aviso quando o caso não tem empresa parceira e a ação o leva a uma etapa de onde só a parceira o tira,
//   pelo Portal (devolver-pasta e precificar).
// Os dados de cada ação estão em TRANSICOES[funil][acao].dados; o que não está lá é ignorado.
// Recusas (nenhuma grava nada): 400 ação desconhecida ou dado inválido · 403 o perfil não faz esta ação · 404 o caso não existe
//   para quem pede (id inválido, caso de outro funil, advogado que não é o do caso) · 409 o caso já saiu da etapa de origem
//   ou está num estado que a ação não aceita (a mensagem diz qual e serve para mostrar na tela).
// Dois pedidos quase juntos para o mesmo caso são atendidos um de cada vez: o segundo já encontra o caso mudado.
// D.acoesPossiveis(ctx, casoMapeado) → ['distribuir', 'reprovar', …]: o que ESTE usuário pode fazer NESTA etapa.
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');
const CAMPOS = require('../../bitrix/campos.json');
const B = require('./base');
const { Erro, dx } = B;

// servicos.js (prazos, histórico, parâmetros) entra na primeira chamada: dominio.js carrega os arquivos juntos e um pode
// precisar do outro, então a ordem de carga não pode importar.
let servicos = null;
const S = () => servicos || (servicos = require('./servicos'));

const T = {
  sumiu: 'Registro não encontrado.', semAcesso: 'Seu perfil não tem acesso a esta função.',
  mudou: 'Este caso já mudou de etapa. Atualize a tela.',
};
const DEFESA = 'Defesa da empresa';
// Teses que passam por orçamento: a mesma lista do Portal (portal/bitrix.js), porque é ele quem aprova ou recusa.
const COM_ORCAMENTO = Object.freeze(['Revisão de imóveis', 'Agronegócio', 'Exibição de documentos', DEFESA]);
const FUNIS_DE_CASO = Object.freeze(['Indicações', 'Trabalhista']);
const FUNIL_POR_ID = new Map(Object.entries(IDS.funis).map(([nome, id]) => [Number(id), nome]));
const COLUNA_DA_DILIGENCIA = { 'Novo · dar ciência': 'novo', 'Em andamento': 'andamento', 'Com o advogado · validando': 'validando' };
const DONO = { advogado: dx('ADVOGADO'), comercial: dx('COMERCIAL') };
const DIA_MINIMO = '2000-01-01', DIA_MAXIMO = '2099-12-31';   // os mesmos limites de data do serviço de prazos
const DIAS_PROTOCOLO = 5;                       // dias úteis entre o aceite e o protocolo, se o parâmetro não vier

// ---------- leitura de um valor bruto do Bitrix24 (vazio chega como '', null, false ou nem chega) ----------
const objeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const vazio = (v) => v === undefined || v === null || v === '';
const inteiro = (v) => { const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : ''; return /^[1-9]\d{0,14}$/.test(s) ? Number(s) : 0; };
const txt = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const num = (v) => { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN; return Number.isFinite(n) ? n : 0; };
const usuarioId = (v) => { const n = inteiro(v); return n ? String(n) : ''; };
const varios = (v) => (Array.isArray(v) ? v : vazio(v) || v === false ? [] : [v]);
// O Bitrix24 responde na hora do portal ("…+03:00"); aqui todo instante sai em UTC, como os do banco do app.
function instante(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(v)) return '';
  const t = Date.parse(v);
  return Number.isNaN(t) ? '' : new Date(t).toISOString();
}

// ---------- entrada (o que vem da tela) ----------
// Texto digitado: o leitor do domínio (base.js) — sem controle nem marcas de direção, e o mínimo conta só o que se lê.
const textoDe = B.texto;
function dataDe(v, nome) {
  if (vazio(v)) throw new Erro(400, `${nome}: informe a data.`);
  if (typeof v !== 'string' || v.length !== 10 || B.dia(v) !== v || v < DIA_MINIMO || v > DIA_MAXIMO) throw new Erro(400, `${nome}: data inválida.`);
  return v;
}
// Dia e hora: com fuso, ou 'AAAA-MM-DDTHH:MM' como sai do campo do navegador (hora de Brasília). Devolve o instante em UTC.
function instanteDe(v, nome) {
  const m = typeof v === 'string' ? /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/.exec(v.trim()) : null;
  const t = m && B.dia(m[1]) && m[1] >= DIA_MINIMO && m[1] <= DIA_MAXIMO ? Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4] || '00'}${m[5] || '-03:00'}`) : NaN;
  if (Number.isNaN(t)) throw new Erro(400, `${nome}: data e hora inválidas.`);
  return new Date(t).toISOString();
}
// Dinheiro: número, "1234.56" ou como se digita em reais ("1.234,56", "R$ 2.500"). Maior que zero, em centavos (base.js).
const valorDe = (v, nome) => B.reais(v, nome);
function umDe(v, lista, nome) {
  if (typeof v !== 'string' || !lista.includes(v)) throw new Erro(400, `${nome}: escolha uma das opções (${lista.join(', ')}).`);
  return v;
}
function simNao(v, nome) {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : v;
  if (s === true || s === 'sim') return true;
  if (s === false || s === 'nao' || s === 'não') return false;
  throw new Erro(400, `${nome}: informe sim ou não.`);
}
// Número único do processo: confere os dígitos verificadores e devolve na máscara do CNJ, que é como o advogado e a parceira leem.
const cnjDe = (v) => B.cnj(v, 'Número do processo');
const br = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
const reais = (n) => `R$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const FORMATO_BR = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function diaEHoraBR(iso) {
  const p = Object.fromEntries(FORMATO_BR.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} às ${p.hour}:${p.minute}`;
}

// ---------- contexto de nomes ----------
const SEM_ITENS = new Map(), SEM_CONTATO = Object.freeze({ nome: '', cpf: '', telefone: '', email: '' }), SEM_NOME = Object.freeze({ nome: '' });
const ehCaso = (d) => FUNIS_DE_CASO.includes(FUNIL_POR_ID.get(Number(d.CATEGORY_ID)));

function montarContexto(dic, { contatos = new Map(), empresas = [], usuarios = new Map(), brutos = [] } = {}) {
  const etapas = new Map(), listas = new Map(), casos = new Map();
  for (const [funil, lista] of Object.entries(dic.etapas)) for (const e of lista) etapas.set(e.id, { funil, nome: e.nome, tipo: e.tipo });
  for (const [campo, itens] of Object.entries(dic.listas)) listas.set(campo, new Map(itens.map((i) => [String(i.id), i.nome])));
  for (const d of brutos) if (ehCaso(d) && inteiro(d.ID)) casos.set(inteiro(d.ID), d);
  return { etapas, listas, contatos, empresas: new Map(empresas.map((e) => [Number(e.id), e])), usuarios, casos };
}

// Uma leitura por tipo, em lote: dicionário (etapas e listas), contatos, empresas e usuários. Nunca uma por negócio.
async function contexto(ctx, negocios) {
  const bx = ctx.bx, brutos = [].concat(negocios ?? []).filter(objeto);
  const ids = (campo) => [...new Set(brutos.map((d) => inteiro(d[campo])).filter(Boolean))];
  const [dic, contatos, empresas, ativos] = await Promise.all([bx.dic(), bx.contatos(ids('CONTACT_ID')), bx.empresas({ ID: ids('COMPANY_ID') }), bx.usuarios()]);
  // Quem saiu do escritório não vem entre os usuários ativos do Bitrix24, mas continua nos casos antigos: o nome dele sai do
  // cadastro do próprio CRM, sem um pedido por pessoa.
  const usuarios = new Map(ctx.db.all('SELECT bitrix_id, nome FROM colaboradores').map((l) => [String(l.bitrix_id), l.nome || '']));
  for (const u of ativos) usuarios.set(String(u.id), u.nome);
  return montarContexto(dic, { contatos, empresas, usuarios, brutos });
}

// ---------- mapeadores ----------
function conferir(c, d, quem) {
  if (!objeto(c) || !(c.etapas instanceof Map)) throw new Error(`${quem}: o primeiro argumento é o contexto (await D.contexto(ctx, negocios)).`);
  if (!objeto(d)) throw new Error(`${quem}: o segundo argumento é o negócio bruto do Bitrix24.`);
}
const funilDe = (d) => FUNIL_POR_ID.get(Number(d.CATEGORY_ID)) || '';
const etapaDe = (c, d) => c.etapas.get(d.STAGE_ID) || { funil: '', nome: txt(d.STAGE_ID), tipo: 'A' };
const nomeDaLista = (c, campo, v) => (vazio(v) || v === false ? '' : (c.listas.get(campo) || SEM_ITENS).get(String(v)) || '');
const nomeDoUsuario = (c, id) => (id ? c.usuarios.get(id) || '' : '');
const nomeDaEmpresa = (c, id) => (c.empresas.get(id) || SEM_NOME).nome || '';
const numeroDoCaso = (d) => txt(d[dx('NUMERO')]) || (inteiro(d.ID) ? `#${inteiro(d.ID)}` : '');

// Cabeçalho comum dos registros dos outros funis.
function base(c, d) {
  const e = etapaDe(c, d);
  return { id: inteiro(d.ID), titulo: txt(d.TITLE), etapa: e.nome, etapaTipo: e.tipo, criadoEm: instante(d.DATE_CREATE) };
}
// O caso a que o registro se refere (campo CASO), quando ele veio junto no contexto.
function doCaso(c, casoId) {
  const d = casoId ? c.casos.get(casoId) : null;
  if (!d) return { numeroCaso: '', cliente: '', advogadoId: '', advogado: '' };
  const advogadoId = usuarioId(d[dx('ADVOGADO')]);
  return { numeroCaso: numeroDoCaso(d), cliente: (c.contatos.get(inteiro(d.CONTACT_ID)) || SEM_CONTATO).nome || '', advogadoId, advogado: nomeDoUsuario(c, advogadoId) };
}

// Sempre completo e na ordem da tese; o que está gravado só vale se tiver a forma que o Portal grava.
function checklist(c, d) {
  conferir(c, d, 'checklist');
  const tese = nomeDaLista(c, 'TESE', d[dx('TESE')]);
  const tipo = funilDe(d) === 'Trabalhista' ? 'trabalhista' : tese === DEFESA ? 'defesa_empresa' : 'revisional';
  const lido = B.ler(d[dx('CHECKLIST')], {}), guardado = objeto(lido) ? lido : {};
  return R.checklist(tipo).map((i) => {
    const g = objeto(guardado[i.item]) ? guardado[i.item] : {};
    return {
      n: i.n, item: i.item, nome: i.nome,
      situacao: g.situacao === 'enviado' || g.situacao === 'nao_aplica' ? g.situacao : 'pendente',
      arquivos: varios(g.arquivos).filter(objeto).map((a) => ({ id: inteiro(a.id), nome: txt(a.nome), tamanho: num(a.tamanho), em: txt(a.em) })),
      justificativa: txt(g.justificativa), modelo: !!i.modelo, multiplo: !!i.multiplo,
    };
  });
}

function caso(c, d) {
  conferir(c, d, 'caso');
  return casoMapeado(c, d, checklist(c, d));
}
// O caso a partir do checklist já cruzado (D.casos com checklist: true não o monta duas vezes).
function casoMapeado(c, d, itens) {
  const f = (codigo) => d[dx(codigo)], lista = (codigo) => nomeDaLista(c, codigo, f(codigo));
  const e = etapaDe(c, d), funil = funilDe(d), tese = lista('TESE');
  const contatoId = inteiro(d.CONTACT_ID), empresaId = inteiro(d.COMPANY_ID), contato = c.contatos.get(contatoId) || SEM_CONTATO;
  const advogadoId = usuarioId(f('ADVOGADO')), comercialId = usuarioId(f('COMERCIAL')), cpf = R.soDigitos(contato.cpf);
  const pedidos = c.listas.get('TIPOPED') || SEM_ITENS;
  return {
    id: inteiro(d.ID), funil, numero: numeroDoCaso(d), titulo: txt(d.TITLE), tese, defesa: tese === DEFESA, trabalhista: funil === 'Trabalhista',
    origem: lista('ORIGEM'), etapa: e.nome, etapaTipo: e.tipo, movidoEm: instante(d.MOVED_TIME), urgente: B.sim(f('URGENTE')), resumo: txt(f('RESUMO')),
    empresaId, empresa: nomeDaEmpresa(c, empresaId), contatoId, cliente: contato.nome || '', cpf, cpfMascarado: cpf.length === 11 ? R.mascara(cpf) : '',
    telefone: contato.telefone || '', ...(contato.telefones ? { telefones: contato.telefones } : {}), email: contato.email || '',
    advogadoId, advogado: nomeDoUsuario(c, advogadoId), comercialId, comercial: nomeDoUsuario(c, comercialId),
    criadoEm: instante(d.DATE_CREATE), enviadoEm: instante(f('ENVEM')), enviadoPor: txt(f('ENVPOR')),
    anuencia: { resposta: lista('ANURESP'), em: instante(f('ANUEM')), msg1Em: instante(f('MSG1EM')), lembretes: num(f('LEMBRETES')) },
    distribuidoEm: instante(f('DISTEM')), aceiteEm: instante(f('ACEITEEM')), limiteProtocolo: B.dia(f('LIMPROT')), protocoladoEm: instante(f('PROTEM')),
    processo: txt(f('PROCESSO')), tribunal: txt(f('TRIBUNAL')), parteContraria: txt(f('PARTECONT')),
    fase: lista('FASE'), faseDetalhe: txt(f('FASEDET')), faseEm: instante(f('FASEEM')), ultimaMovimentacao: B.dia(f('ULTMOVEM')),
    valorCausa: B.dinheiro(f('VLCAUSA')), resultado: lista('RESULTADO'), motivoEncerramento: txt(f('MOTENC')),
    orcamento: { valor: B.dinheiro(f('ORCVALOR')), situacao: lista('ORCSIT'), em: instante(f('ORCEM')) },
    defesaDados: {
      contra: lista('CONTRA'), autor: txt(f('AUTOR')), tipoAcao: txt(f('TIPOACAO')), arEm: B.dia(f('AREM')), prazoDefesa: B.dia(f('PRZDEFESA')),
      audiencia: B.sim(f('AUDIENCIA')), audienciaEm: instante(f('AUDEM')),
    },
    trab: {
      campanha: txt(f('CAMPANHA')), pedidos: varios(f('TIPOPED')).map((id) => pedidos.get(String(id)) || '').filter(Boolean),
      vinculo: txt(f('VINCULO')), periodo: txt(f('PERIODO')), reclamada: txt(f('RECLAMADA')),
      contratoEnviadoEm: instante(f('CONTENVEM')), contratoAssinadoEm: instante(f('CONTASSEM')), reuniaoEm: instante(f('REUNIAOEM')), motivoDesq: lista('MOTDESQ'),
      acordo: { valor: B.dinheiro(f('ACVALOR')), parcelas: num(f('ACPARC')), perc: num(f('ACPERC')) },
    },
    docs: { total: itens.length, resolvidos: itens.filter((i) => i.situacao !== 'pendente').length },
    pastaId: inteiro(f('PASTA')),
  };
}

function diligencia(c, d) {
  conferir(c, d, 'diligencia');
  const f = (codigo) => d[dx(codigo)], b = base(c, d), casoId = inteiro(f('CASO')), empresaId = inteiro(d.COMPANY_ID);
  const lido = B.ler(f('TENTATIVAS'), {}), extra = objeto(lido) ? lido : {}, entregues = objeto(extra.itens) ? extra.itens : {};
  return {
    ...b, coluna: COLUNA_DA_DILIGENCIA[b.etapa] || 'baixado', empresaId, empresa: nomeDaEmpresa(c, empresaId), casoId, ...doCaso(c, casoId),
    pedido: txt(f('PEDIDO')),
    itens: varios(f('ITENS')).map(txt).filter(Boolean).map((nome, i) => {
      const a = objeto(entregues[i + 1]) ? entregues[i + 1] : {};
      return { n: i + 1, nome, arquivo: txt(a.nome), tamanho: num(a.tamanho), em: txt(a.em) };
    }),
    vence: B.dia(f('VENCE')), fatal: B.dia(f('PRZFATAL')), cienciaEm: instante(f('CIENCIAEM')), cienciaPor: txt(f('CIENCIAPOR')),
    conclusao: nomeDaLista(c, 'CONCLUSAO', f('CONCLUSAO')), motivoBaixa: nomeDaLista(c, 'MOTBAIXA', f('MOTBAIXA')),
    tentativas: varios(extra.tentativas).filter(objeto).map((t) => ({ data: txt(t.data), meio: txt(t.meio), resultado: txt(t.resultado) })),
    informacoes: txt(f('INFOHIST')), riscoEm: instante(f('RISCOEM')), riscoPor: txt(f('RISCOPOR')),
    decisao: nomeDaLista(c, 'DECISAO', f('DECISAO')), orientacao: txt(f('ORIENT')), recusas: num(f('RECUSAS')), maisPrazo: txt(f('MAISPRAZO')),
  };
}

function publicacao(c, d) {
  conferir(c, d, 'publicacao');
  const f = (codigo) => d[dx(codigo)], casoId = inteiro(f('CASO')), noCaso = doCaso(c, casoId), advogadoId = usuarioId(f('ADVOGADO')) || noCaso.advogadoId;
  return {
    ...base(c, d), fonte: nomeDaLista(c, 'FONTE', f('FONTE')), publicadaEm: B.dia(f('PUBEM')), texto: txt(f('TEXTO')), sugestao: txt(f('SUGESTAO')),
    processo: txt(f('PROCESSO')), tribunal: txt(f('TRIBUNAL')), casoId, numeroCaso: noCaso.numeroCaso, cliente: noCaso.cliente,
    advogadoId, advogado: nomeDoUsuario(c, advogadoId), distribuidoEm: instante(f('DISTEM')), prazoFatal: B.dia(f('PRZFATAL')), prazoCriado: inteiro(f('PRZCRIADO')),
  };
}

function chamado(c, d) {
  conferir(c, d, 'chamado');
  const f = (codigo) => d[dx(codigo)], b = base(c, d), casoId = inteiro(f('CASO')), empresaId = inteiro(d.COMPANY_ID), responsavelId = usuarioId(f('RESPPOR'));
  return {
    id: b.id, numero: txt(f('NUMERO')) || (b.id ? B.numeroCaso('Chamados', b.id) : ''), assunto: b.titulo, destino: nomeDaLista(c, 'DESTINO', f('DESTINO')),
    etapa: b.etapa, etapaTipo: b.etapaTipo, empresaId, empresa: nomeDaEmpresa(c, empresaId), casoId, ...doCaso(c, casoId),
    abertoEm: b.criadoEm, abertoPor: txt(f('ABERTOPOR')), primeiraResposta: instante(f('RESP1EM')), responsavelId, responsavel: nomeDoUsuario(c, responsavelId),
  };
}

function fatura(c, d) {
  conferir(c, d, 'fatura');
  const f = (codigo) => d[dx(codigo)], casoId = inteiro(f('CASO')), empresaId = inteiro(d.COMPANY_ID), vence = B.dia(f('VENCE')), boleto = txt(f('BOLETO'));
  return {
    ...base(c, d), empresaId, empresa: nomeDaEmpresa(c, empresaId), casoId, ...doCaso(c, casoId),
    tipo: nomeDaLista(c, 'FATTIPO', f('FATTIPO')), valor: B.dinheiro(d.OPPORTUNITY), competencia: txt(f('COMPET')), vencimento: vence, vence, parcela: txt(f('PARCELA')),
    pagoEm: B.dia(f('PAGOEM')), valorPago: B.dinheiro(f('VLPAGO')), multa: B.dinheiro(f('MULTA')), recebidoEm: B.dia(f('RECEBEM')), honorarios: B.dinheiro(f('HONOR')),
    repasseValor: B.dinheiro(f('REPVALOR')), repasseEm: B.dia(f('REPEM')), boleto: /^https:\/\//.test(boleto) ? boleto : '', pix: txt(f('PIX')),
    cobrancaAsaas: txt(f('ASAASCOB')), regua: varios(f('REGUA')).map(txt).filter(Boolean),
  };
}

function despesa(c, d) {
  conferir(c, d, 'despesa');
  const f = (codigo) => d[dx(codigo)], b = base(c, d), vence = B.dia(f('VENCE')), dia = B.dia(f('PAGOEM'));
  // Não há campo próprio para o agendamento: na etapa "Agendada", PAGOEM guarda o dia previsto (D.despesas.agendar), não um pagamento.
  const agendada = b.etapa === 'Agendada';
  return {
    ...b, valor: B.dinheiro(d.OPPORTUNITY), categoria: nomeDaLista(c, 'DESPCAT', f('DESPCAT')), favorecido: txt(f('FAVOREC')),
    recorrencia: nomeDaLista(c, 'RECORR', f('RECORR')), competencia: txt(f('COMPET')), vencimento: vence, vence,
    agendadaPara: agendada ? dia : '', pagoEm: agendada ? '' : dia, valorPago: B.dinheiro(f('VLPAGO')), origem: txt(f('DESPORIG')),
  };
}

// ---------- lista e leitura com permissão ----------
const funilDeCaso = (funil, quem) => { if (!FUNIS_DE_CASO.includes(funil)) throw new Error(`${quem}: o funil tem de ser um de: ${FUNIS_DE_CASO.join(', ')}.`); return funil; };
// De quem são "os próprios": null = o módulo não restringe; '' = o perfil não tem casos seus (não vê nenhum).
function campoDoDono(ctx, modulo) {
  if (!ctx.proprios(modulo)) return null;
  return (usuarioId(ctx.u.id) && Object.hasOwn(DONO, ctx.u.perfil) && DONO[ctx.u.perfil]) || '';
}
const ehDono = (ctx, d, campo) => usuarioId(d[campo]) === usuarioId(ctx.u.id);
// Os funis que o perfil alcança, por qualquer módulo: quem tem o módulo de um funil e não o do outro (o comercial: leads sim,
// indicacoes não) só alcança os casos do funil dele — também por prazos, acordos ou desempenho, e mesmo sendo o dono no Bitrix24.
// Quem não tem módulo de funil nenhum (o financeiro) chega aos casos pelas faturas e pelos acordos: os dois funis.
// É a mesma regra de D.prazos e D.historico (crm/dominio/servicos.js, moduloDoFunil).
const MODULO_DO_FUNIL = Object.freeze({ 'Indicações': 'indicacoes', Trabalhista: 'leads' });
function funisAlcancados(ctx) {
  const deles = FUNIS_DE_CASO.filter((funil) => ctx.nivel(MODULO_DO_FUNIL[funil]));
  return deles.length ? deles : FUNIS_DE_CASO;
}

// O filtro que o módulo monta (às vezes com o que a tela mandou) só pode ter condições simples sobre campos: nada de LOGIC,
// de grupo aninhado nem de nome fora do padrão, que no Bitrix24 abririam caminho para somar "OU" ao filtro do dono.
function filtroDaTela(filtro, campoProibido) {
  if (filtro === undefined || filtro === null) return {};
  if (!objeto(filtro)) throw new Error('casos: o filtro é um objeto com campos brutos do Bitrix24.');
  const saida = {};
  for (const [chave, v] of Object.entries(filtro)) {
    const m = /^([!<>=%@]{0,2})([A-Z][A-Z0-9_]*)$/.exec(chave);
    if (!m || m[2] === 'LOGIC') throw new Error(`casos: condição de filtro não aceita (${String(chave).slice(0, 60)}).`);
    if ([].concat(v).some((x) => x !== null && !['string', 'number', 'boolean'].includes(typeof x))) throw new Error(`casos: o valor do filtro ${chave} tem de ser simples ou uma lista de simples.`);
    if (m[2] !== campoProibido) saida[chave] = v;
  }
  return saida;
}

async function casos(ctx, { funil, filtro, modulo, max, checklist: comChecklist } = {}) {
  ctx.exige(modulo, 'ver');
  funilDeCaso(funil, 'casos');
  if (max !== undefined && (!Number.isInteger(max) || max < 1)) throw new Error('casos: max tem de ser um inteiro positivo.');
  if (comChecklist !== undefined && typeof comChecklist !== 'boolean') throw new Error('casos: checklist é true ou false.');
  const dono = campoDoDono(ctx, modulo);
  if (dono === '' || !funisAlcancados(ctx).includes(funil)) return [];
  // A condição do dono entra por último e no lugar de qualquer outra sobre o mesmo campo: a tela não consegue trocá-la nem negá-la.
  const seguro = filtroDaTela(filtro, dono);
  if (dono) seguro[dono] = usuarioId(ctx.u.id);
  const lidos = await ctx.bx.negocios(funil, seguro, max === undefined ? {} : { max });
  const brutos = dono ? lidos.filter((d) => ehDono(ctx, d, dono)) : lidos;
  const c = await contexto(ctx, brutos);
  return brutos.map((d) => {
    const itens = checklist(c, d), k = casoMapeado(c, d, itens);
    return comChecklist ? { ...k, checklist: itens } : k;
  });
}

// 404 também para quem não tem o módulo, para o caso que é de outro e para o de um funil que o perfil não alcança: quem não
// pode ver não fica sabendo nem que existe.
async function casoPorId(ctx, id, { modulo, funil } = {}) {
  const nivel = ctx.nivel(modulo), pedidos = funil === undefined ? FUNIS_DE_CASO : [funilDeCaso(funil, 'casoPorId')];
  const n = inteiro(id), dono = campoDoDono(ctx, modulo), alcancados = funisAlcancados(ctx), funis = pedidos.filter((f) => alcancados.includes(f));
  if (!n || !nivel || dono === '' || !funis.length) throw new Erro(404, T.sumiu);
  const d = await ctx.bx.negocio(n, funis);
  if (dono && !ehDono(ctx, d, dono)) throw new Erro(404, T.sumiu);
  return { d, caso: caso(await contexto(ctx, [d]), d) };
}

// ---------- transições de etapa (as duas tabelas da seção 4) ----------
// quem: perfis que podem; ADV_DO_CASO = perfil advogado E UF_CRM_DX_ADVOGADO = ele ('advogado' sozinho é qualquer advogado).
// de: etapas de origem. para: etapa de destino — texto, null (fica na mesma) ou alternativas [{ se, etapa }] (a primeira que valer).
// se: condição a mais sobre o caso (CONDICOES), com a mensagem de quando ela não vale.
// preparar(x): valida os dados e devolve o que gravar — { campos (códigos curtos), brutos (campos padrão), historico,
//   parceira (mensagem que a parceira lê no Portal), semParceira (aviso a quem fez a ação quando o caso não tem parceira
//   e a etapa de destino só anda pelo Portal), prazo, prazosPara, detalhe (auditoria), exito }.
const ADV_DO_CASO = 'advogado_do_caso';
const TECNICOS = Object.freeze([ADV_DO_CASO, 'coord_tecnico', 'diretor']);
const GESTAO = Object.freeze(['diretor', 'coord_tecnico']);
const ANUENCIA = Object.freeze(['diretor', 'coord_adm', 'coord_tecnico']);
const COMERCIAIS = Object.freeze(['comercial', 'coord_tecnico', 'diretor']);
const ATIVAS = Object.freeze(['Protocolada · processo ativo', 'Em defesa · processo ativo']);
const FASES_TRAB = Object.freeze(Object.values(R.FASES_TRAB));
const CONDICOES = {
  orcamento: (caso) => COM_ORCAMENTO.includes(caso.tese),
  defesa: (caso) => caso.defesa,
  exito: (caso, plano) => plano.exito === true,
  semAceite: (caso) => !caso.aceiteEm,
  // a anuência ainda pode ser desfeita: há um SIM e o orçamento nunca foi enviado (nem precificado, nem distribuído)
  soAnuencia: (caso) => !!caso.anuencia && caso.anuencia.resposta === 'SIM' && !(caso.orcamento && (caso.orcamento.em || caso.orcamento.valor > 0)),
  comNumero: (caso) => !!String(caso.processo || '').trim(),
  reprovadaComAdvogado: (caso) => caso.etapa === 'Reprovada' && !!caso.advogadoId,
  reprovada: (caso) => caso.etapa === 'Reprovada',
};

// Advogado que pode receber caso e prazo: colaborador ativo com perfil advogado ou com a marca "também atua como" (a mesma regra do serviço de prazos).
const linhaDoAdvogado = (ctx, id) => (id ? ctx.db.get(`SELECT bitrix_id, nome FROM colaboradores WHERE bitrix_id = ? AND ${B.EH_ADVOGADO} AND ativo = 1`, String(id)) : null);
function advogadoAtivo(ctx, v) {
  const l = linhaDoAdvogado(ctx, inteiro(v));
  if (!l) throw new Erro(400, 'Advogado: escolha um advogado ativo.');
  return { id: String(l.bitrix_id), nome: l.nome || `Usuário ${l.bitrix_id}` };
}
function nomeDoColaborador(ctx, id) {
  const l = id ? ctx.db.get('SELECT nome FROM colaboradores WHERE bitrix_id = ?', id) : null;
  return (l && l.nome) || '';
}
// Dias úteis de um parâmetro do escritório; null quando ele não foi definido. Zero vale: é "no mesmo dia".
async function diasUteis(ctx, chave) {
  const v = await S().param(ctx, chave);
  return Number.isInteger(v) && v >= 0 ? v : null;
}
// O prazo da peça nasce no nome do advogado do caso: sem advogado, ou com um que já saiu do escritório, o aceite é recusado
// antes de gravar, para a pasta não ficar aceita e sem prazo.
function exigeAdvogado(x) {
  const id = x.caso.advogadoId;
  if (!id) throw new Erro(409, 'Este caso está sem advogado responsável: distribua antes de conferir a pasta.');
  if (!linhaDoAdvogado(x.ctx, id)) throw new Erro(409, 'O advogado deste caso não está mais ativo no CRM: passe o caso a outro advogado antes de conferir a pasta.');
}

function distribuicao(x, tipo, titulo) {
  const adv = advogadoAtivo(x.ctx, x.dados.advogadoId);
  return { adv, campos: { ADVOGADO: adv.id, DISTEM: x.agora }, historico: { tipo, titulo, texto: `Para ${adv.nome}` }, detalhe: { advogadoId: adv.id } };
}
function protocolo(x, campos) {
  const processo = cnjDe(x.dados.processo), tribunal = textoDe(x.dados.tribunal, 'Tribunal e vara', { min: 2, max: 160, linha: true });
  return {
    campos: { PROTEM: x.agora, PROCESSO: processo, TRIBUNAL: tribunal, ...campos, FASEEM: x.agora, ULTMOVEM: x.hoje },
    historico: { tipo: 'processo', titulo: x.caso.defesa ? 'Defesa protocolada' : 'Petição inicial protocolada', texto: `Processo ${processo} — ${tribunal}` },
    detalhe: { processo },
  };
}
function encerramento(x) {
  const exito = simNao(x.dados.exito, 'Êxito'), opcoes = exito ? ['Com êxito', 'Acordo'] : ['Sem êxito', 'Sem resultado'];
  const resultado = vazio(x.dados.resultado) ? opcoes[0] : umDe(x.dados.resultado, opcoes, 'Resultado');
  const motivo = textoDe(x.dados.motivo, 'Motivo do encerramento', { min: 10, max: 500, linha: true });
  return { exito, campos: { RESULTADO: resultado, MOTENC: motivo }, historico: { tipo: 'processo', titulo: `Caso encerrado: ${resultado.toLowerCase()}`, texto: motivo }, detalhe: { resultado }, ...comPrazos(x, motivo) };
}
// Encerrar ou reprovar pode levar junto os prazos em curso e as diligências abertas do caso, com o mesmo motivo (só se a pessoa marcou).
const comPrazos = (x, motivo) => (!vazio(x.dados.cancelarPrazos) && simNao(x.dados.cancelarPrazos, 'Cancelar os prazos abertos') ? { cancelarPrazos: motivo } : {});
// Trabalhista: "Acordo" só com o acordo já registrado (o valor no caso ou alguma parcela em Faturas). Depois de encerrado, o caso não
// recebe mais acordo, e as parcelas ficariam sem cobrança nem repasse.
async function encerramentoTrabalhista(x) {
  const plano = encerramento(x);
  if (plano.campos.RESULTADO !== 'Acordo' || x.caso.trab.acordo.valor > 0) return plano;
  const bx = x.ctx.bx, [parcela, cancelada] = await Promise.all([bx.lista('FATTIPO', 'Parcela de acordo'), bx.etapa('Faturas', 'Cancelada')]);
  if ((await bx.negocios('Faturas', { [dx('CASO')]: x.caso.id, [dx('FATTIPO')]: parcela, '!STAGE_ID': cancelada }, { max: 1 })).length) return plano;
  throw new Erro(409, 'Este caso não tem acordo registrado. Registre antes em Acordos e repasses e depois encerre o caso.');
}
// Dia informado de um fato que já aconteceu (envio e assinatura do contrato): vazio ou hoje → o instante de agora; dia passado →
// o meio-dia de Brasília dele, nunca antes de `minimo` (o fato anterior). Data futura é recusada.
function instanteDoDia(x, v, nome, minimo = '') {
  const dia = vazio(v) ? x.hoje : dataDe(v, nome);
  if (dia > x.hoje) throw new Erro(400, `${nome}: a data ainda não chegou.`);
  if (minimo && dia < R.hojeBR(new Date(minimo))) throw new Erro(400, `${nome}: não pode ser antes do envio do contrato (${br(R.hojeBR(new Date(minimo)))}).`);
  if (dia === x.hoje) return { em: x.agora, nota: '' };
  const meioDia = new Date(`${dia}T12:00:00-03:00`).toISOString();
  return { em: minimo && meioDia < minimo ? minimo : meioDia, nota: `Data informada: ${br(dia)}` };
}
// Aceite da pasta: começa a contar o limite de protocolo e nasce o prazo da peça. Na defesa, o limite nunca passa do prazo de defesa.
function aceite(x, limite, tipo, fatal) {
  exigeAdvogado(x);
  const interna = fatal && fatal < limite ? fatal : limite;
  if (interna > DIA_MAXIMO) throw new Erro(409, 'O limite de protocolo calculado passa do ano de 2099: confira os dias de protocolo em Parâmetros.');
  return {
    campos: { ACEITEEM: x.agora, LIMPROT: interna },
    historico: { tipo: 'documento', titulo: 'Pasta conferida e aceita', texto: `Limite de protocolo: ${br(interna)}` },
    prazo: { tipo, dataInterna: interna, dataFatal: fatal || interna }, detalhe: { limite: interna },
  };
}

// A tabela é lida por todas as telas: congelada até o fundo, ninguém a muda por engano.
const congelar = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(congelar); } return o; };

const TRANSICOES = congelar({
  'Indicações': {
    // O NÃO não encerra a indicação (página 24 do layout: "pedido segue pendente até ser esclarecido ou cancelado por ela"):
    // se o cliente esclarece e concorda, o SIM é registrado a partir de "Cliente respondeu NÃO" também.
    'anuencia-sim': {
      de: ['Aguardando anuência do cliente', 'Cliente respondeu NÃO'], para: [{ se: 'orcamento', etapa: 'Aguardando precificação' }, { etapa: 'Aguardando distribuição' }], quem: ANUENCIA,
      dados: { como: 'texto, 10 a 1000 caracteres: como o cliente respondeu' },
      preparar: (x) => ({ campos: { ANURESP: 'SIM', ANUEM: x.agora }, historico: { tipo: 'cliente', titulo: 'Anuência do cliente: SIM', texto: textoDe(x.dados.como, 'Como o cliente respondeu', { min: 10, max: 1000 }) } }),
    },
    'anuencia-nao': {
      de: ['Aguardando anuência do cliente'], para: 'Cliente respondeu NÃO', quem: ANUENCIA,
      dados: { como: 'texto, até 1000 caracteres (opcional)' },
      preparar: (x) => ({
        campos: { ANURESP: 'NÃO', ANUEM: x.agora }, historico: { tipo: 'cliente', titulo: 'Anuência do cliente: NÃO', texto: textoDe(x.dados.como, 'Como o cliente respondeu', { max: 1000 }) },
        parceira: 'O cliente respondeu NÃO ao pedido de anuência. Sem a concordância dele a indicação não segue para o advogado. O pedido fica pendente: converse com o cliente e, se ele concordar, avise por aqui para registrarmos a anuência; se a indicação não for seguir, peça o cancelamento por aqui.',
      }),
    },
    // O pedido parado (sem resposta, ou com o NÃO do cliente) que não vai seguir: "pendente até ser esclarecido ou cancelado".
    cancelar: {
      de: ['Aguardando anuência do cliente', 'Cliente respondeu NÃO'], para: 'Cancelada', quem: GESTAO,
      dados: { motivo: 'texto, 10 a 500 caracteres (a parceira lê)' },
      preparar: (x) => {
        const motivo = textoDe(x.dados.motivo, 'Motivo', { min: 10, max: 500, linha: true });
        return { campos: { MOTENC: motivo }, historico: { tipo: 'parceira', titulo: 'Indicação cancelada', texto: motivo }, parceira: `A indicação foi cancelada. Motivo: ${motivo}`, detalhe: { motivo } };
      },
    },
    // O SIM registrado por engano: o caso volta a esperar o cliente. Depois do orçamento ou da distribuição, não se desfaz.
    'desfazer-anuencia': {
      de: ['Aguardando precificação', 'Aguardando distribuição'], para: 'Aguardando anuência do cliente', quem: GESTAO,
      se: 'soAnuencia', seNao: 'Só dá para desfazer a anuência registrada de um caso que ainda não teve orçamento.',
      dados: { motivo: 'texto, 10 a 500 caracteres' },
      preparar: (x) => {
        const motivo = textoDe(x.dados.motivo, 'Motivo', { min: 10, max: 500, linha: true });
        return { campos: { ANURESP: 'Sem resposta', ANUEM: '' }, historico: { tipo: 'cliente', titulo: 'Anuência do cliente desfeita', texto: motivo }, detalhe: { motivo } };
      },
    },
    precificar: {
      de: ['Aguardando precificação'], para: 'Orçamento para aprovar', quem: GESTAO,
      dados: { valor: 'dinheiro, maior que zero' },
      preparar: (x) => {
        const valor = valorDe(x.dados.valor, 'Valor do orçamento');
        return {
          campos: { ORCVALOR: valor, ORCSIT: 'Enviado', ORCEM: x.agora }, historico: { tipo: 'parceira', titulo: 'Orçamento enviado para aprovação', texto: reais(valor) },
          parceira: `O orçamento deste caso está disponível: ${reais(valor)}. Aprove ou recuse o orçamento no Portal para o caso seguir.`, detalhe: { valor },
          semParceira: 'Este caso não tem empresa parceira: não há quem aprove o orçamento pelo Portal.',
        };
      },
    },
    // Valor digitado errado, enquanto a parceira não respondeu: o orçamento continua na mão dela, com o valor certo.
    'corrigir-orcamento': {
      de: ['Orçamento para aprovar'], para: null, quem: GESTAO,
      dados: { valor: 'dinheiro, maior que zero, diferente do atual' },
      preparar: (x) => {
        const valor = valorDe(x.dados.valor, 'Valor do orçamento'), antes = x.caso.orcamento.valor;
        if (valor === antes) throw new Erro(400, 'Valor do orçamento: é o valor que o caso já tem.');
        return {
          campos: { ORCVALOR: valor }, historico: { tipo: 'parceira', titulo: 'Orçamento: valor corrigido', texto: `valor corrigido de ${reais(antes)} para ${reais(valor)}` },
          parceira: `O valor do orçamento deste caso foi corrigido: de ${reais(antes)} para ${reais(valor)}. Aprove ou recuse o orçamento no Portal para o caso seguir.`,
          semParceira: 'Este caso não tem empresa parceira: não há quem aprove o orçamento pelo Portal.', detalhe: { valorAnterior: antes, valor },
        };
      },
    },
    // Orçamento recusado pela parceira e recuperado pelo comercial (crm/dominio/recusas.js): o mesmo orçamento (ou, pela
    // coordenação técnica e diretoria, um valor novo) volta para a parceira aprovar. O motivo da recusa sai do MOTENC (a
    // recusa fica guardada na tabela recusas do CRM).
    // interna: só D.recusas.decidir faz esta (a recusa registrada fica com a decisão); a pasta e as telas não a oferecem.
    'recuperar-orcamento': {
      de: ['Orçamento recusado'], para: 'Orçamento para aprovar', quem: COMERCIAIS, interna: true,
      dados: { valor: 'dinheiro, maior que zero (opcional; só coordenação técnica e diretoria)', nota: 'texto, até 500 caracteres (opcional): o que foi combinado com a parceira' },
      preparar: (x) => {
        let valor = x.caso.orcamento.valor;
        if (!vazio(x.dados.valor)) {
          if (!GESTAO.includes(x.ctx.u.perfil)) throw new Erro(403, 'Só a coordenação técnica ou a diretoria mudam o valor do orçamento.');
          valor = valorDe(x.dados.valor, 'Valor do orçamento');
        }
        if (!(valor > 0)) throw new Erro(409, 'Este caso está sem valor de orçamento: a coordenação técnica precisa informar o valor.');
        const nota = textoDe(x.dados.nota, 'Nota', { max: 500 });
        return {
          campos: { ORCVALOR: valor, ORCSIT: 'Enviado', ORCEM: x.agora, MOTENC: '' },
          historico: { tipo: 'parceira', titulo: 'Orçamento recuperado: reenviado para aprovação', texto: [reais(valor), nota].filter(Boolean).join(' — ') },
          parceira: `Reenviamos o orçamento deste caso para a sua aprovação: ${reais(valor)}.${nota ? `\n${nota}` : ''}\nAprove ou recuse o orçamento no Portal para o caso seguir.`,
          semParceira: 'Este caso não tem empresa parceira: não há quem aprove o orçamento pelo Portal.',
          detalhe: { valor },
        };
      },
    },
    distribuir: {
      de: ['Aguardando distribuição'], para: 'Com o advogado · conferência', quem: GESTAO,
      dados: { advogadoId: 'id de um colaborador ativo com perfil advogado' },
      preparar: (x) => { const p = distribuicao(x, 'coordenador', 'Pasta distribuída'); return { ...p, brutos: { ASSIGNED_BY_ID: Number(p.adv.id) } }; },
    },
    'aceitar-pasta': {
      de: ['Com o advogado · conferência'], para: 'Aprovada · em elaboração', quem: TECNICOS, dados: {},
      preparar: async (x) => {
        const dias = await diasUteis(x.ctx, 'dias_protocolo'), limite = R.somaUteis(x.hoje, dias === null ? DIAS_PROTOCOLO : dias);
        return x.caso.defesa ? aceite(x, limite, 'Contestação', x.caso.defesaDados.prazoDefesa) : aceite(x, limite, 'Petição inicial', '');
      },
    },
    'devolver-pasta': {
      de: ['Com o advogado · conferência'], para: 'Devolvida · complementar documentos', quem: TECNICOS,
      dados: { orientacao: 'texto, 10 a 2000 caracteres: o que a parceira tem de complementar' },
      preparar: (x) => {
        const orientacao = textoDe(x.dados.orientacao, 'Orientação', { min: 10, max: 2000 });
        return {
          historico: { tipo: 'parceira', titulo: 'Pasta devolvida para complementar documentos', texto: orientacao },
          parceira: `A pasta foi devolvida para complementação de documentos.\nOrientação do advogado: ${orientacao}\nDepois de anexar o que falta, envie os documentos de novo pelo Portal.`,
          semParceira: 'Este caso não tem empresa parceira: a orientação não chega a ninguém pelo Portal. Avise quem cadastrou o caso.',
        };
      },
    },
    reprovar: {
      de: ['Com o advogado · conferência', 'Aguardando distribuição'], para: 'Reprovada', quem: TECNICOS,
      dados: { motivo: 'texto, 10 a 500 caracteres', cancelarPrazos: 'sim ou não (opcional): cancelar também os prazos em curso e as diligências abertas do caso, com o mesmo motivo' },
      preparar: (x) => {
        const motivo = textoDe(x.dados.motivo, 'Motivo', { min: 10, max: 500, linha: true });
        return { campos: { MOTENC: motivo }, historico: { tipo: 'parceira', titulo: 'Indicação reprovada', texto: motivo }, parceira: `A indicação foi reprovada pelo escritório. Motivo: ${motivo}`, detalhe: { motivo }, ...comPrazos(x, motivo) };
      },
    },
    protocolar: {
      de: ['Aprovada · em elaboração'], para: [{ se: 'defesa', etapa: 'Em defesa · processo ativo' }, { etapa: 'Protocolada · processo ativo' }], quem: TECNICOS,
      dados: { processo: 'número CNJ (20 dígitos, com ou sem pontuação)', tribunal: 'texto, 2 a 160 caracteres: tribunal e vara' },
      preparar: (x) => protocolo(x, { FASE: 'Distribuído' }),
    },
    movimentar: {
      de: ATIVAS, para: null, quem: TECNICOS,
      dados: { fase: `um de: ${CAMPOS.negocio.FASE.lista.join(', ')}`, detalhe: 'texto, até 500 caracteres (opcional)', tribunal: 'texto (opcional)', parteContraria: 'texto (opcional)', valorCausa: 'dinheiro (opcional)' },
      preparar: (x) => {
        const fase = umDe(x.dados.fase, CAMPOS.negocio.FASE.lista, 'Fase'), detalhe = textoDe(x.dados.detalhe, 'Detalhe da fase', { max: 500, linha: true });
        const campos = { FASE: fase, FASEDET: detalhe, FASEEM: x.agora, ULTMOVEM: x.hoje };
        if (!vazio(x.dados.tribunal)) campos.TRIBUNAL = textoDe(x.dados.tribunal, 'Tribunal e vara', { min: 2, max: 160, linha: true });
        if (!vazio(x.dados.parteContraria)) campos.PARTECONT = textoDe(x.dados.parteContraria, 'Parte contrária', { min: 2, max: 160, linha: true });
        if (!vazio(x.dados.valorCausa)) campos.VLCAUSA = valorDe(x.dados.valorCausa, 'Valor da causa');
        return { campos, historico: { tipo: 'processo', titulo: `Fase do processo: ${fase}`, texto: detalhe }, detalhe: { fase } };
      },
    },
    encerrar: {
      de: ATIVAS, para: [{ se: 'exito', etapa: 'Encerrada com êxito' }, { etapa: 'Encerrada sem êxito' }], quem: TECNICOS,
      dados: { exito: 'sim ou não (boolean)', motivo: 'texto, 10 a 500 caracteres', resultado: "opcional: com êxito, 'Com êxito' ou 'Acordo'; sem êxito, 'Sem êxito' ou 'Sem resultado'",
        cancelarPrazos: 'sim ou não (opcional): cancelar também os prazos em curso e as diligências abertas do caso, com o mesmo motivo' },
      preparar: encerramento,
    },
    // Número digitado errado no protocolo: troca o número do caso e o que os prazos em curso guardaram. O antigo fica no histórico.
    'corrigir-processo': {
      de: ATIVAS, para: null, quem: TECNICOS, se: 'comNumero', seNao: 'Este caso ainda não tem número de processo.',
      dados: { processo: 'número CNJ (20 dígitos, com ou sem pontuação), diferente do atual' },
      preparar: (x) => {
        const processo = cnjDe(x.dados.processo), antes = x.caso.processo;
        if (R.soDigitos(processo) === R.soDigitos(antes)) throw new Erro(400, 'Número do processo: é o número que o caso já tem.');
        return { campos: { PROCESSO: processo }, processo, historico: { tipo: 'processo', titulo: 'Número do processo corrigido', texto: `De ${antes} para ${processo}` }, detalhe: { processoAnterior: antes, processo } };
      },
    },
    // Encerrado ou reprovado por engano (ou processo que voltou a andar). O encerrado volta ao processo ativo (Protocolada, ou Em
    // defesa); o reprovado, à conferência do advogado que já tinha o caso, ou à fila da distribuição. Prazo cancelado não volta.
    'reabrir-caso': {
      de: ['Encerrada com êxito', 'Encerrada sem êxito', 'Reprovada'], quem: ['diretor'],
      para: [{ se: 'reprovadaComAdvogado', etapa: 'Com o advogado · conferência' }, { se: 'reprovada', etapa: 'Aguardando distribuição' }, { se: 'defesa', etapa: 'Em defesa · processo ativo' }, { etapa: 'Protocolada · processo ativo' }],
      dados: { motivo: 'texto, 10 a 500 caracteres' },
      preparar: (x) => {
        const motivo = textoDe(x.dados.motivo, 'Motivo', { min: 10, max: 500, linha: true });
        return {
          campos: { RESULTADO: '', MOTENC: '' }, historico: { tipo: 'coordenador', titulo: 'Caso reaberto', texto: `Estava em "${x.caso.etapa}"${x.caso.motivoEncerramento ? ` (${x.caso.motivoEncerramento})` : ''} · motivo: ${motivo}` },
          parceira: 'Este caso foi reaberto pelo escritório e voltou a andar.', detalhe: { motivo },
        };
      },
    },
    redistribuir: {
      de: ['Com o advogado · conferência', 'Aprovada · em elaboração', ...ATIVAS], para: null, quem: GESTAO,
      dados: { advogadoId: 'id de um colaborador ativo com perfil advogado, diferente do atual' },
      preparar: (x) => {
        const p = distribuicao(x, 'coordenador', 'Caso redistribuído');
        if (p.adv.id === x.caso.advogadoId) throw new Erro(400, 'Advogado: o caso já está com esse advogado.');
        const anterior = nomeDoColaborador(x.ctx, x.caso.advogadoId);
        return {
          ...p, brutos: { ASSIGNED_BY_ID: Number(p.adv.id) }, prazosPara: p.adv.id,
          historico: { ...p.historico, texto: anterior ? `De ${anterior} para ${p.adv.nome}` : p.historico.texto }, detalhe: { advogadoAnterior: x.caso.advogadoId, advogadoId: p.adv.id },
        };
      },
    },
  },
  'Trabalhista': {
    qualificar: {
      de: ['Novo lead'], para: 'Em qualificação', quem: COMERCIAIS, dados: {},
      // O lead sem comercial passa a ser de quem o qualificou.
      preparar: (x) => {
        const eu = x.caso.comercialId ? '' : usuarioId(x.ctx.u.id);
        return { campos: eu ? { COMERCIAL: eu } : {}, historico: { tipo: 'cliente', titulo: 'Lead em qualificação', texto: eu ? `Comercial responsável: ${x.ctx.u.nome}` : '' }, detalhe: eu ? { comercialId: eu } : {} };
      },
    },
    'enviar-contrato': {
      de: ['Em qualificação'], para: 'Contrato enviado', quem: COMERCIAIS, dados: { enviadoEm: "dia do envio (opcional): 'AAAA-MM-DD', até hoje; sem ele, agora" },
      preparar: (x) => {
        const envio = instanteDoDia(x, x.dados.enviadoEm, 'Enviado em');
        return { campos: { CONTENVEM: envio.em }, historico: { tipo: 'cliente', titulo: 'Contrato enviado ao cliente', texto: envio.nota }, detalhe: envio.nota ? { enviadoEm: x.dados.enviadoEm } : {} };
      },
    },
    'contrato-assinado': {
      de: ['Contrato enviado'], para: 'Assinado · reunião', quem: COMERCIAIS,
      dados: { assinadoEm: "dia da assinatura (opcional): 'AAAA-MM-DD', do envio até hoje; sem ele, agora", reuniaoEm: "dia e hora da reunião (opcional): 'AAAA-MM-DDTHH:MM' no horário de Brasília, ou ISO com fuso" },
      preparar: (x) => {
        const reuniaoEm = vazio(x.dados.reuniaoEm) ? '' : instanteDe(x.dados.reuniaoEm, 'Reunião');
        const assinatura = instanteDoDia(x, x.dados.assinadoEm, 'Assinado em', x.caso.trab.contratoEnviadoEm);
        return {
          campos: { CONTASSEM: assinatura.em, ...(reuniaoEm ? { REUNIAOEM: reuniaoEm } : {}) },
          historico: { tipo: 'cliente', titulo: 'Contrato assinado', texto: [assinatura.nota, reuniaoEm ? `Reunião em ${diaEHoraBR(reuniaoEm)}` : ''].filter(Boolean).join(' · ') },
          detalhe: { ...(assinatura.nota ? { assinadoEm: x.dados.assinadoEm } : {}), ...(reuniaoEm ? { reuniaoEm } : {}) },
        };
      },
    },
    'pedir-documentos': {
      de: ['Assinado · reunião'], para: 'Documentos pendentes', quem: COMERCIAIS, dados: {},
      preparar: () => ({ historico: { tipo: 'documento', titulo: 'Documentos pedidos ao cliente', texto: '' } }),
    },
    'enviar-pasta': {
      de: ['Documentos pendentes', 'Assinado · reunião'], para: 'Pasta com a advogada', quem: COMERCIAIS,
      dados: { advogadoId: 'id de um colaborador ativo com perfil advogado' },
      preparar: (x) => {
        const p = distribuicao(x, 'documento', 'Pasta enviada para a advogada');
        const faltam = checklist(x.c, x.d).filter((i) => i.situacao === 'pendente').length;
        if (faltam) throw new Erro(400, `${faltam === 1 ? 'Falta 1 documento' : `Faltam ${faltam} documentos`} no checklist: anexe o arquivo ou marque "Não se aplica" com justificativa.`);
        // Pasta que já esteve com outra advogada (conferida e depois devolvida ao comercial) pode ter prazo correndo: ele acompanha a pasta.
        const troca = !!x.caso.advogadoId && x.caso.advogadoId !== p.adv.id;
        return troca ? { ...p, prazosPara: p.adv.id, detalhe: { ...p.detalhe, advogadoAnterior: x.caso.advogadoId } } : p;
      },
    },
    'devolver-comercial': {
      de: ['Pasta com a advogada'], para: 'Documentos pendentes', quem: TECNICOS,
      dados: { motivo: 'texto, 10 a 1000 caracteres' },
      preparar: (x) => ({ historico: { tipo: 'documento', titulo: 'Pasta devolvida ao comercial', texto: textoDe(x.dados.motivo, 'Motivo', { min: 10, max: 1000 }) } }),
    },
    'conferir-iniciar': {
      de: ['Pasta com a advogada'], para: null, quem: TECNICOS, se: 'semAceite', seNao: 'Esta pasta já foi conferida: o prazo de protocolo já está correndo.',
      dados: { limite: "dia 'AAAA-MM-DD', de hoje em diante: obrigatório enquanto o parâmetro dias_protocolo_trab não for definido; com ele definido, é ignorado" },
      preparar: async (x) => {
        const dias = await diasUteis(x.ctx, 'dias_protocolo_trab');
        if (dias !== null) return aceite(x, R.somaUteis(x.hoje, dias), 'Petição inicial', '');
        if (vazio(x.dados.limite)) throw new Erro(400, 'Limite de protocolo: informe a data (o prazo de protocolo do trabalhista ainda não foi definido em Parâmetros).');
        const limite = dataDe(x.dados.limite, 'Limite de protocolo');
        if (limite < x.hoje) throw new Erro(400, 'Limite de protocolo: a data já passou.');
        return aceite(x, limite, 'Petição inicial', '');
      },
    },
    protocolar: {
      de: ['Pasta com a advogada'], para: 'Protocolada · processo ativo', quem: TECNICOS,
      dados: { processo: 'número CNJ (20 dígitos, com ou sem pontuação)', tribunal: 'texto, 2 a 160 caracteres: tribunal e vara' },
      preparar: (x) => protocolo(x, { FASEDET: 'Distribuído' }),
    },
    movimentar: {
      de: ['Protocolada · processo ativo'], para: null, quem: TECNICOS,
      dados: { fase: `um de: ${FASES_TRAB.join(', ')}`, detalhe: 'texto, até 500 caracteres (opcional; vai para o histórico)' },
      preparar: (x) => {
        const fase = umDe(x.dados.fase, FASES_TRAB, 'Fase');
        return { campos: { FASEDET: fase, FASEEM: x.agora, ULTMOVEM: x.hoje }, historico: { tipo: 'processo', titulo: `Fase do processo: ${fase}`, texto: textoDe(x.dados.detalhe, 'Detalhe da fase', { max: 500 }) }, detalhe: { fase } };
      },
    },
    desqualificar: {
      de: ['Novo lead', 'Em qualificação', 'Contrato enviado', 'Assinado · reunião', 'Documentos pendentes'], para: 'Desqualificado', quem: ['comercial', 'advogado', 'coord_tecnico', 'diretor'],
      dados: { motivo: `um de: ${CAMPOS.negocio.MOTDESQ.lista.join(', ')}`, detalhe: 'texto, até 500 caracteres (opcional; vai para o histórico)' },
      preparar: (x) => {
        const motivo = umDe(x.dados.motivo, CAMPOS.negocio.MOTDESQ.lista, 'Motivo'), detalhe = textoDe(x.dados.detalhe, 'Detalhe', { max: 500 });
        return { campos: { MOTDESQ: motivo }, historico: { tipo: 'cliente', titulo: 'Lead desqualificado', texto: detalhe ? `${motivo} — ${detalhe}` : motivo }, detalhe: { motivo } };
      },
    },
    'reabrir-lead': {
      de: ['Desqualificado'], para: 'Em qualificação', quem: ['advogado', 'coord_tecnico', 'diretor'], dados: {},
      preparar: (x) => ({ campos: { MOTDESQ: '' }, historico: { tipo: 'cliente', titulo: 'Lead reaberto', texto: x.caso.trab.motivoDesq ? `Estava desqualificado por: ${x.caso.trab.motivoDesq}` : '' } }),
    },
    encerrar: {
      de: ['Protocolada · processo ativo'], para: [{ se: 'exito', etapa: 'Encerrada com êxito ou acordo' }, { etapa: 'Encerrada sem êxito' }], quem: TECNICOS,
      dados: { exito: 'sim ou não (boolean)', motivo: 'texto, 10 a 500 caracteres', resultado: "opcional: com êxito, 'Com êxito' ou 'Acordo'; sem êxito, 'Sem êxito' ou 'Sem resultado'" },
      preparar: encerramentoTrabalhista,
    },
  },
});
const ACOES = new Set(FUNIS_DE_CASO.flatMap((funil) => Object.keys(TRANSICOES[funil])));

const perfilEntra = (regra, perfil) => regra.quem.includes(perfil) || (perfil === 'advogado' && regra.quem.includes(ADV_DO_CASO));
function podeAgir(ctx, regra, caso) {
  const perfil = ctx.u.perfil;
  if (regra.quem.includes(perfil)) return true;
  return perfil === 'advogado' && regra.quem.includes(ADV_DO_CASO) && !!caso.advogadoId && caso.advogadoId === usuarioId(ctx.u.id);
}
const naOrigem = (regra, caso) => regra.de.includes(caso.etapa) && (!regra.se || CONDICOES[regra.se](caso, {}));
function destino(regra, caso, plano) {
  if (regra.para === null) return caso.etapa;
  if (typeof regra.para === 'string') return regra.para;
  return regra.para.find((o) => !o.se || CONDICOES[o.se](caso, plano)).etapa;
}

function acoesPossiveis(ctx, caso) {
  const tabela = objeto(caso) && Object.hasOwn(TRANSICOES, caso.funil) ? TRANSICOES[caso.funil] : null;
  if (!tabela) return [];
  return Object.keys(tabela).filter((acao) => !tabela[acao].interna && naOrigem(tabela[acao], caso) && podeAgir(ctx, tabela[acao], caso));
}

const anotar = (oQue, e) => console.error(`${new Date().toISOString()} casos: ${oQue} — ${String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 200)}`);

// Uma transição de cada vez por caso (neste processo, a trava única do domínio: D.umPorVez). Dois pedidos quase juntos —
// clique dobrado, duas pessoas na mesma pasta — não passam os dois pela conferência da etapa: o segundo espera o primeiro
// acabar, relê o caso e é recusado.
const { umPorVez } = require('./vez');

async function transicao(ctx, id, acao, dados) {
  if (typeof acao !== 'string' || !ACOES.has(acao)) throw new Erro(400, 'Ação desconhecida.');
  // O caso só é procurado nos funis em que a ação existe e este perfil pode fazê-la. Perfil que não a faz em funil nenhum é
  // recusado antes de qualquer leitura, e caso de outro funil responde como o que não existe: nenhuma resposta diz a quem
  // não pode ver o caso que ele existe.
  const funis = FUNIS_DE_CASO.filter((funil) => Object.hasOwn(TRANSICOES[funil], acao) && perfilEntra(TRANSICOES[funil][acao], ctx.u.perfil));
  if (!funis.length) throw new Erro(403, T.semAcesso);
  const n = inteiro(id);
  if (!n) throw new Erro(404, T.sumiu);
  return umPorVez(`caso:${n}`, () => transitar(ctx, n, acao, dados, funis));
}

async function cancelarDiligencias(ctx, casoId, motivo) {
  const { diligencias } = require('./operacoes'), abertas = (await diligencias.listar(ctx, { casoId })).filter((x) => x.etapaTipo === 'A');
  for (const x of abertas) await diligencias.cancelar(ctx, x.id, { motivo });
  return abertas.length;
}

async function transitar(ctx, n, acao, dados, funis) {
  // O caso é lido agora, não como a tela o mostrava: é desta leitura que saem o dono e a etapa de origem.
  const bx = ctx.bx, d = await bx.negocio(n, funis);
  const c = montarContexto(await bx.dic()), atual = caso(c, d), regra = TRANSICOES[atual.funil][acao];
  if (!podeAgir(ctx, regra, atual)) throw new Erro(404, T.sumiu);          // advogado que não é o do caso: para ele, o caso não existe
  if (!regra.de.includes(atual.etapa)) throw new Erro(409, T.mudou);
  if (regra.se && !CONDICOES[regra.se](atual, {})) throw new Erro(409, regra.seNao);

  const agora = ctx.agora(), hoje = ctx.hoje();
  const plano = await regra.preparar({ ctx, c, d, caso: atual, dados: objeto(dados) ? dados : {}, agora, hoje });
  const para = destino(regra, atual, plano);
  const campos = { ...(plano.brutos || {}), ...(await bx.campos(plano.campos || {})) };

  // Etapa e campos numa atualização só. Se ela falhar, a exceção sobe daqui e nada do que vem abaixo é gravado.
  // Sem mudança de etapa, a etapa não vai no pedido: reescrevê-la poderia desfazer uma mudança feita por outra pessoa neste instante.
  // O negócio acabou de ser lido: o cliente confere o funil nele, sem ler de novo.
  if (para !== atual.etapa) await bx.moverNegocio(n, atual.funil, para, campos, { negocio: d }); else await bx.mudarNegocio(n, campos, { negocio: d });

  // Daqui em diante o caso já mudou. O que falhar não desfaz a mudança: fica no log, na auditoria e volta em `avisos`.
  const detalhe = { ...(plano.detalhe || {}), de: atual.etapa, para }, avisos = [];      // `de` e `para` são sempre as etapas
  const depois = async (marca, aviso, fazer) => {
    try { return await fazer(); } catch (e) { detalhe[marca] = true; avisos.push(aviso); anotar(`${acao} no caso ${n}: ${aviso}`, e); return undefined; }
  };
  // Entre a conferência e a gravação o Portal do Parceiro (outro processo, sem trava em comum) pode ter mudado a etapa: relê
  // logo depois de gravar e, se o caso não está onde esta ação o pôs, registra (auditoria e log) e avisa quem fez a ação.
  const relida = await depois('etapaNaoConferida', 'Não deu para conferir a etapa do caso depois da gravação: atualize a tela e confira.', async () => {
    const agoraNoBitrix = await bx.negocio(n, atual.funil);
    return (c.etapas.get(agoraNoBitrix.STAGE_ID) || { nome: String(agoraNoBitrix.STAGE_ID || '') }).nome;
  });
  if (relida !== undefined && relida !== para) {
    detalhe.etapaDivergente = relida;
    avisos.push(`O caso foi gravado, mas logo em seguida estava na etapa "${relida}" e não em "${para}": alguém mudou o caso ao mesmo tempo (pelo Portal do Parceiro ou pelo Bitrix24). Confira o caso antes de seguir.`);
    anotar(`${acao} no caso ${n}`, `depois de gravar "${para}", o caso estava em "${relida}" (mudança ao mesmo tempo, por fora do CRM)`);
  }
  await depois('semHistorico', 'O registro no histórico do caso não foi gravado.',
    () => S().historico.registrar(ctx, { casoId: n, tipo: plano.historico.tipo, titulo: plano.historico.titulo, texto: plano.historico.texto || '' }));
  if (plano.parceira && atual.empresaId) {
    const comentario = await depois('semMensagem', 'A mensagem para a parceira não foi gravada: escreva para ela pela conversa do caso.', () => bx.comentar(n, `${B.MARCA_DEXSATA} ${plano.parceira}`));
    if (comentario) detalhe.comentario = comentario;
  } else if (plano.parceira && plano.semParceira) {
    // Caso sem parceira (cadastro manual): a tabela vale do mesmo jeito, mas quem sairia desta etapa pelo Portal não existe.
    detalhe.semParceira = true;
    avisos.push(plano.semParceira);
  }
  if (plano.prazo) {
    const prazoId = await depois('semPrazo', `O prazo "${plano.prazo.tipo}" não foi criado: crie o prazo à mão.`, () => S().prazos.criar(ctx, {
      casoId: n, tipo: plano.prazo.tipo, prioridade: atual.urgente ? 'P1' : 'P2', advogadoId: atual.advogadoId, inicio: hoje,
      dataInterna: plano.prazo.dataInterna, dataFatal: plano.prazo.dataFatal, auto: true,
    }));
    if (prazoId) detalhe.prazoId = prazoId;
  }
  if (plano.prazosPara) {
    const abertos = ctx.db.all("SELECT id FROM prazos WHERE caso_id = ? AND status IN ('aberto', 'com_supervisor') AND (advogado_id IS NULL OR advogado_id <> ?) ORDER BY id", n, plano.prazosPara);
    let transferidos = 0;
    for (const p of abertos) {
      const feito = await depois('prazosSemTransferir', 'Nem todos os prazos abertos do caso passaram ao novo advogado: confira os prazos do caso.', async () => { await S().prazos.transferir(ctx, p.id, plano.prazosPara); return true; });
      if (feito) transferidos++;
    }
    detalhe.prazosTransferidos = transferidos;
  }
  if (plano.processo) await depois('prazosSemNumero', 'Os prazos em curso continuam com o número antigo do processo.', () => { ctx.db.run("UPDATE prazos SET processo = ? WHERE caso_id = ? AND status IN ('aberto', 'com_supervisor')", plano.processo, n); });
  if (plano.cancelarPrazos) {
    detalhe.prazosCancelados = (await depois('prazosSemCancelar', 'Nem todos os prazos abertos do caso foram cancelados: confira os prazos do caso.', () => S().prazos.cancelarDoCaso(ctx, n, plano.cancelarPrazos))) || 0;
    if (atual.funil === 'Indicações') detalhe.diligenciasCanceladas = (await depois('diligenciasSemCancelar', 'Nem todas as diligências abertas do caso foram canceladas: confira na pasta do cliente.', () => cancelarDiligencias(ctx, n, plano.cancelarPrazos))) || 0;
  }
  ctx.auditar(`casos.${acao}`, `caso:${n}`, detalhe);
  return avisos.length ? { etapa: para, avisos: [...new Set(avisos)] } : { etapa: para };
}

module.exports = { contexto, caso, checklist, diligencia, publicacao, chamado, fatura, despesa, casos, casoPorId, transicao, TRANSICOES, acoesPossiveis, COM_ORCAMENTO };
