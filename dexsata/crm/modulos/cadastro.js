'use strict';
// CRM DEXSATA — módulo "cadastro": #cadastro (Cadastro manual de cliente). Layout: página 16 do PDF. Contrato: crm/ARQUITETURA.md.
// Quem chega por atendimento direto (ou fora das entradas automáticas) vira caso no Bitrix24, no funil da tese:
//   - o contato é achado pelo CPF ou CNPJ e reaproveitado (pasta única): completa WhatsApp e e-mail vazios, nunca cria outro;
//   - a anuência colhida no cadastro fica no contato (LGPDEM) e, nas teses do funil Indicações, no negócio (ANURESP SIM, ANUEM);
//   - defesa de empresa nasce como defesa captada ("Captado · novo"): é assim que a parceira a vê no Portal e decide;
//   - o cadastro entra no histórico do caso e na auditoria.
// Rotas: GET painel (tudo o que o formulário precisa) · GET consulta?doc= (o cliente já existe?) · GET prazo?ar= (prazo de
// defesa) · POST criar.
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');
const D = require('../dominio');
const { Erro } = D;

const ACESSO = { perfis: ['diretor', 'coord_tecnico', 'coord_adm', 'comercial'] };
// O comercial cuida só da tese trabalhista.
const SO_TRABALHISTA = ['comercial'];
const PERFIS_RESPONSAVEIS = ['diretor', 'coord_tecnico', 'coord_adm', 'comercial', 'advogado'];
const DEFESA = 'Defesa da empresa';
const DIAS_DEFESA = 15;                          // prazo de defesa = AR + 15 dias úteis, como o Portal calcula (portal/bitrix.js, criarDefesa)
const MODULO_DO_FUNIL = { 'Indicações': 'indicacoes', 'Trabalhista': 'leads' };

const TESES = Object.freeze([
  { id: 'trabalhista', rotulo: 'Trabalhista', funil: 'Trabalhista', tese: 'Trabalhista' },
  { id: 'revisional', rotulo: 'Revisional bancária', funil: 'Indicações', tese: '' },          // a tese sai da lista REVISIONAIS
  { id: 'defesa', rotulo: 'Defesa de empresa', funil: 'Indicações', tese: DEFESA },
  { id: 'exibicao', rotulo: 'Exibição de documentos', funil: 'Indicações', tese: 'Exibição de documentos' },
  { id: 'busca', rotulo: 'Busca e apreensão', funil: 'Indicações', tese: 'Busca e apreensão' },
  { id: 'outra', rotulo: 'Outra', funil: 'Indicações', tese: 'Outra' },
].map(Object.freeze));
const REVISIONAIS = Object.freeze(['Revisão de veículos', 'Revisão de empréstimos', 'Revisão de imóveis', 'Agronegócio']);
const PROCEDIMENTO_DA_TESE = Object.freeze({ 'Revisão de veículos': 'Financiamento veicular', 'Revisão de empréstimos': 'Empréstimo', 'Revisão de imóveis': 'Financiamento imobiliário' });
// "Origem" na tela é o canal por onde o cliente chegou. No negócio a ORIGEM é "Cadastro manual" ("Lead de tráfego" no trabalhista
// que veio do anúncio do escritório; "Defesa captada" na defesa) e o canal fica no histórico do caso.
const ORIGENS = Object.freeze([
  { id: 'Atendimento direto', como: 'pessoalmente' },
  { id: 'Telefone ou WhatsApp', como: 'por telefone ou WhatsApp' },
  { id: 'E-mail ou site do escritório', como: 'por e-mail ou pelo site do escritório' },
  { id: 'Indicação de cliente ou conhecido', como: 'por indicação de um cliente ou conhecido' },
  { id: 'Anúncio do escritório (tráfego pago)', como: 'pelo anúncio do escritório', trafego: true },
].map(Object.freeze));

// ---------- entrada do navegador ----------
const objeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const vazio = (v) => v === undefined || v === null || (typeof v === 'string' && !v.trim());
// Os textos digitados passam por D.texto (passou do máximo é recusa, não corte calado; o que não se lê não conta para o mínimo;
// marcas de direção saem) e o número do processo por D.cnj.
function umDe(v, lista, rotulo) {
  if (typeof v !== 'string' || !lista.includes(v)) throw new Erro(400, `${rotulo}: escolha uma das opções da lista.`);
  return v;
}
function variosDe(v, lista, rotulo) {
  if (v === undefined || v === null || v === '') return [];
  if (!Array.isArray(v) || v.length > lista.length || v.some((x) => typeof x !== 'string' || !lista.includes(x))) throw new Erro(400, `${rotulo}: escolha entre as opções da lista.`);
  return [...new Set(v)];
}
function idDe(v, rotulo) {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^[1-9]\d{0,14}$/.test(s)) throw new Erro(400, `${rotulo}: escolha uma das opções da lista.`);
  return s;
}
// CPF (11 números) ou CNPJ (14), com os dígitos verificadores conferidos. Pontos, traço, barra e espaços podem vir.
function docDe(v) {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : null;
  if (s === null || !s) throw new Erro(400, 'CPF ou CNPJ: informe o documento do cliente.');
  if (s.length > 24 || !/^[\d.\-/\s]+$/.test(s)) throw new Erro(400, 'CPF ou CNPJ: use só os números do documento.');
  const d = R.soDigitos(s);
  if (d.length !== 11 && d.length !== 14) throw new Erro(400, 'CPF ou CNPJ: o CPF tem 11 números e o CNPJ, 14.');
  if (!R.docValido(d)) throw new Erro(400, `${d.length === 11 ? 'CPF' : 'CNPJ'} inválido: confira os números digitados.`);
  return d;
}
// WhatsApp com DDD; guardado como o escritório chama no WhatsApp: 55 + DDD + número.
function telefoneDe(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) throw new Erro(400, 'WhatsApp: informe o número do cliente com DDD.');
  if (s.length > 24 || !/^[\d\s()+.-]+$/.test(s)) throw new Erro(400, 'WhatsApp: use só os números, com DDD.');
  let d = R.soDigitos(s);
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
  if ((d.length !== 10 && d.length !== 11) || !/^[1-9][1-9]/.test(d) || (d.length === 11 && d[2] !== '9')) throw new Erro(400, 'WhatsApp: confira o número, com DDD (ex.: 51 9 8765-4321).');
  return `55${d}`;
}
// Só endereço comum (letras, números, ".", "_", "+" e "-"; um "@"; domínio com ponto): o e-mail do cliente vai para links
// mailto: (Faturas e cobrança), onde "?", "&", "=", "%", "#", "/" e "," virariam cópia oculta, assunto ou outro destinatário.
const EMAIL = /^[\p{L}\p{N}._+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.[\p{L}\p{N}-]{2,}$/u;
function emailDe(v) {
  const t = D.texto(v, 'E-mail', { max: 120, linha: true });
  if (t && !EMAIL.test(t)) throw new Erro(400, 'E-mail: confira o endereço.');
  return t.toLowerCase();
}
function dataDe(v, rotulo) {
  if (vazio(v)) throw new Erro(400, `${rotulo}: informe a data.`);
  if (typeof v !== 'string' || v.length !== 10 || D.dia(v) !== v || v < '2000-01-01' || v > '2099-12-31') throw new Erro(400, `${rotulo}: data inválida.`);
  return v;
}
// Data e hora como sai do campo do navegador ('AAAA-MM-DDTHH:MM'), na hora de Brasília. Devolve o instante em UTC.
function instanteDe(v, rotulo) {
  const m = typeof v === 'string' ? /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/.exec(v.trim()) : null;
  if (!m || D.dia(m[1]) !== m[1] || m[1] < '2000-01-01' || m[1] > '2099-12-31') throw new Erro(400, `${rotulo}: data e hora inválidas.`);
  return new Date(`${m[1]}T${m[2]}:${m[3]}:00-03:00`).toISOString();
}
const br = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;

// ---------- quem pode ser responsável ----------
// Colaboradores ativos no CRM que ainda são usuários ativos do Bitrix24 (o negócio não aceita responsável que saiu).
async function responsaveis(ctx) {
  const ativos = new Map((await ctx.bx.usuarios()).map((u) => [String(u.id), u.nome]));
  const lugares = PERFIS_RESPONSAVEIS.map(() => '?').join(', ');
  return ctx.db.all(`SELECT bitrix_id, nome, perfil FROM colaboradores WHERE ativo = 1 AND perfil IN (${lugares})`, ...PERFIS_RESPONSAVEIS)
    .filter((l) => ativos.has(String(l.bitrix_id)))
    .map((l) => ({ id: String(l.bitrix_id), nome: ativos.get(String(l.bitrix_id)) || l.nome || '', perfil: l.perfil }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}
async function parceiraDe(ctx, v, rotulo) {
  const e = await ctx.bx.empresa(idDe(v, rotulo));
  if (!e || e.tipo !== IDS.tipoEmpresaParceira) throw new Erro(400, `${rotulo}: escolha uma das empresas parceiras da lista.`);
  return e;
}

// ---------- o cliente já existe? (pasta única) ----------
// O contato é achado por ctx.bx.contatoPorDoc: o CPF e o CNPJ do cliente pessoa jurídica ficam no mesmo campo do contato, e a
// busca confere as duas grafias que o campo pode ter (só os números, ou com a pontuação).
// Os casos do contato nos funis que este perfil enxerga (o comercial não vê o funil Indicações).
async function casosDoContato(ctx, contatoId, funis = ['Indicações', 'Trabalhista']) {
  const visiveis = funis.filter((f) => ctx.nivel(MODULO_DO_FUNIL[f]));
  const listas = await Promise.all(visiveis.map((funil) => D.casos(ctx, { funil, filtro: { CONTACT_ID: contatoId }, modulo: MODULO_DO_FUNIL[funil] })));
  return listas.flat();
}
// "Cliente respondeu NÃO" é etapa de perda no funil, mas o pedido segue pendente até ser esclarecido (ARQUITETURA, seção 4).
const ativo = (c) => c.etapaTipo === 'A' || c.etapa === 'Cliente respondeu NÃO';
const teseDoCaso = (c) => (c.trabalhista ? 'Trabalhista' : c.tese);
const itemDoCaso = (c) => ({
  id: c.id, numero: c.numero, funil: c.funil, tese: teseDoCaso(c), etapa: c.etapa, ativo: ativo(c),
  rota: c.trabalhista ? 'trabalhista' : 'pasta', criadoEm: c.criadoEm, processo: c.processo,
});
const emOrdem = (lista) => lista.map(itemDoCaso).sort((a, b) => Number(b.ativo) - Number(a.ativo) || (a.criadoEm < b.criadoEm ? 1 : a.criadoEm > b.criadoEm ? -1 : b.id - a.id));
const listaDeCasos = (l) => l.map((c) => `${c.numero} (${c.etapa})`).join(', ');

// Um cadastro por documento (ou por processo, na defesa) de cada vez: entre conferir o que já existe e gravar não pode entrar
// o clique de outra pessoa — os dois criariam o mesmo contato. Vale dentro deste processo.
// A trava é a única do CRM (D.umPorVez): outro módulo que mexe no mesmo registro espera pela mesma chave.
const { umPorVez } = D;
const anotar = (oQue, e) => console.error(`${new Date().toISOString()} cadastro: ${oQue} — ${String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 200)}`);
// Quando o negócio falha, o contato do cliente já foi gravado (criado, ou completado com o consentimento): a pessoa precisa saber
// disso e que tentar de novo é seguro. Tempo esgotado pode ter criado o negócio do outro lado; a nova tentativa mostra o caso
// (caso ativo da mesma tese, ou defesa do mesmo processo) antes de criar outro.
async function criarNegocioOuAvisar(ctx, funil, etapa, campos, mensagem) {
  try { return await ctx.bx.criarNegocio(funil, etapa, campos); } catch (e) {
    if (!(Number(e && e.status) >= 500)) throw e;
    throw new Erro(e.status, mensagem);         // o cliente do Bitrix24 já anotou o detalhe no registro, e o núcleo anota esta resposta
  }
}

// ---------- gravação ----------
// O que vem depois do negócio criado (número, histórico) não desfaz o cadastro: se falhar, a pessoa fica sabendo pelo aviso.
async function depoisDeCriar(ctx, { id, funil, eventos, detalhe }) {
  const avisos = [], numero = D.numeroCaso(funil, id, Number(ctx.hoje().slice(0, 4)));
  try { await ctx.bx.mudarNegocio(id, await ctx.bx.campos({ NUMERO: numero })); } catch (e) {
    anotar(`o número ${numero} não foi gravado no negócio ${id}`, e);
    avisos.push(`O caso foi criado, mas o número ${numero} não foi gravado no Bitrix24. Ele aparece como #${id} até alguém gravar o número no negócio.`);
  }
  for (const ev of eventos) {
    try { await D.historico.registrar(ctx, { casoId: id, funil, ...ev }); } catch (e) {
      anotar(`o evento "${ev.titulo}" não entrou no histórico do caso ${id}`, e);
      avisos.push(`O caso foi criado, mas "${ev.titulo}" não entrou no histórico. Registre como anotação na pasta do caso.`);
    }
  }
  ctx.auditar('cadastro.criar', `caso:${id}`, { ...detalhe, numero });
  return { numero, avisos };
}

async function criarDoCliente(ctx, b, base, nomes) {
  const { tese, origem } = base, trabalhista = tese.id === 'trabalhista', funil = tese.funil;
  let teseNome = tese.tese, procedimento = '';
  if (tese.id === 'revisional') {
    teseNome = umDe(b.teseRevisional, REVISIONAIS.filter((n) => nomes('TESE').includes(n)), 'Tese revisional');
    procedimento = umDe(b.procedimento, nomes('PROCED'), 'Procedimento');
  }
  const nome = D.texto(b.nome, 'Nome completo', { min: 3, max: 120, linha: true });
  const doc = docDe(b.doc), telefone = telefoneDe(b.whatsapp), email = emailDe(b.email);
  const lead = trabalhista ? {
    pedidos: variosDe(b.pedidos, nomes('TIPOPED'), 'Tipos de pedido'),
    reclamada: D.texto(b.reclamada, 'Reclamada', { max: 200, linha: true }),
    vinculo: D.texto(b.vinculo, 'Vínculo e cargo', { max: 200, linha: true }),
    periodo: D.texto(b.periodo, 'Período trabalhado', { max: 100, linha: true }),
    campanha: D.texto(b.campanha, 'Campanha', { max: 120, linha: true }),
  } : null;
  const resumo = D.texto(b.resumo, 'Resumo do caso', { min: 10, max: 2000 });
  if (b.anuencia !== true) throw new Erro(400, 'Marque a anuência do cliente e o termo de consentimento (LGPD) para cadastrar.');
  const responsavel = await responsavelDe(ctx, b.responsavelId);
  const parceira = trabalhista || vazio(b.parceiraId) ? null : await parceiraDe(ctx, b.parceiraId, 'Parceira que indicou');
  // Sem parceira não há orçamento para aprovar no Portal: o caso vai direto para a distribuição. Com parceira, a tese com
  // orçamento vai para a precificação (é a mesma regra de anuencia-sim).
  const orcamento = !!parceira && D.COM_ORCAMENTO.includes(teseNome);
  const etapa = trabalhista ? 'Novo lead' : orcamento ? 'Aguardando precificação' : 'Aguardando distribuição';

  return umPorVez(`doc:${doc}`, async () => {
    const contato = await ctx.bx.contatoPorDoc(doc);
    if (contato && !base.confirmado) {
      const iguais = (await casosDoContato(ctx, contato.id, [funil])).filter((c) => ativo(c) && teseDoCaso(c) === teseNome);
      if (iguais.length) {
        return {
          ok: false, casos: emOrdem(iguais),
          confirmar: `${contato.nome || 'Este cliente'} já tem ${iguais.length === 1 ? 'um caso ativo' : `${iguais.length} casos ativos`} de ${teseNome}: ${listaDeCasos(iguais)}. Cadastrar outro caso da mesma tese mesmo assim?`,
        };
      }
    }
    const agora = ctx.agora();
    // Contato: o que já existe é reaproveitado (só completa o que está vazio); o consentimento (LGPD) fica nele. O novo já nasce
    // com o consentimento; no que existe, WhatsApp, e-mail e consentimento vão numa gravação só.
    let contatoId, contatoNovo = false;
    const completou = [];
    if (contato) {
      contatoId = contato.id;
      const semWhatsapp = !R.soDigitos(contato.telefone), semEmail = !!email && !String(contato.email || '').trim();
      if (semWhatsapp) completou.push('WhatsApp');
      if (semEmail) completou.push('e-mail');
      await ctx.bx.mudarContato(contatoId, { ...(semWhatsapp ? { telefone } : {}), ...(semEmail ? { email } : {}), lgpdEm: agora });
    } else {
      contatoId = await ctx.bx.criarContato({ nome, cpf: doc, telefone, email, lgpdEm: agora });
      contatoNovo = true;
    }

    const nomeDoCliente = contato ? contato.nome || nome : nome;
    const uf = { TESE: teseNome, ORIGEM: trabalhista && origem.trafego ? 'Lead de tráfego' : 'Cadastro manual', RESUMO: resumo };
    if (trabalhista) {
      Object.assign(uf, {
        COMERCIAL: responsavel.perfil === 'comercial' ? responsavel.id : undefined, TIPOPED: lead.pedidos.length ? lead.pedidos : undefined,
        RECLAMADA: lead.reclamada || undefined, VINCULO: lead.vinculo || undefined, PERIODO: lead.periodo || undefined, CAMPANHA: lead.campanha || undefined,
      });
    } else {
      // A anuência foi colhida no próprio cadastro: o pedido não passa pela etapa "Aguardando anuência do cliente".
      Object.assign(uf, { PROCED: procedimento || undefined, ENVPOR: ctx.u.nome, ANURESP: 'SIM', ANUEM: agora, ORCSIT: orcamento ? 'Aguardando' : 'Não se aplica' });
    }
    const id = await criarNegocioOuAvisar(ctx, funil, etapa, {
      TITLE: `${nomeDoCliente} — ${trabalhista ? 'Reclamação trabalhista' : teseNome}`, CONTACT_ID: contatoId,
      ...(parceira ? { COMPANY_ID: parceira.id } : {}), ASSIGNED_BY_ID: responsavel.id, ...(await ctx.bx.campos(uf)),
    }, `O Bitrix24 não confirmou a criação do caso. O contato do cliente ${contatoNovo ? 'já foi criado' : 'já foi atualizado'}: tente de novo em instantes — o CRM usa o mesmo contato e, se o caso tiver sido criado, mostra antes de criar outro.`);

    const quando = br(ctx.hoje());
    const declaracao = `O cliente pediu o atendimento ${origem.como} em ${quando}. Termo de consentimento (LGPD) assinado.`;
    const linhas = [
      `Origem: ${origem.id}.`, `Responsável: ${responsavel.nome}.`, parceira ? `Parceira que indicou: ${parceira.nome}.` : '',
      contatoNovo ? 'Cliente novo: contato criado no Bitrix24.'
        : `Cliente já cadastrado: o caso entrou na mesma pasta${completou.length ? ` (completados: ${completou.join(' e ')})` : ''}.`,
    ];
    const { numero, avisos } = await depoisDeCriar(ctx, {
      id, funil,
      eventos: [
        { tipo: 'sistema', titulo: 'Cliente cadastrado à mão', texto: linhas.filter(Boolean).join('\n') },
        { tipo: 'cliente', titulo: trabalhista ? 'Anuência e consentimento (LGPD) registrados' : 'Anuência do cliente: SIM', texto: `Colhida no cadastro. ${declaracao}` },
      ],
      detalhe: {
        funil, etapa, tese: teseNome, origem: origem.id, contatoId, contatoNovo, completou, responsavelId: responsavel.id,
        parceiraId: parceira ? parceira.id : null, confirmado: base.confirmado,
      },
    });
    return { ok: true, id, numero, funil, etapa, tese: teseNome, rota: trabalhista ? 'trabalhista' : 'pasta', contatoNovo, completou, avisos };
  });
}

async function criarDefesa(ctx, b, base, nomes) {
  const { origem } = base;
  const contra = umDe(b.contra, nomes('CONTRA'), 'Contra quem');
  const processo = D.cnj(b.processo, 'Número do processo');     // na máscara do CNJ, como o advogado e a parceira leem
  const tribunal = D.texto(b.tribunal, 'Tribunal e vara', { min: 3, max: 200, linha: true });
  const autor = D.texto(b.autor, 'Autor da ação', { min: 3, max: 200, linha: true });
  const tipoAcao = D.texto(b.tipoAcao, 'Tipo de ação', { min: 3, max: 200, linha: true });
  const arEm = dataDe(b.arEm, 'Recebimento do AR');
  if (arEm > ctx.hoje()) throw new Erro(400, 'Recebimento do AR: a data não pode ser depois de hoje.');
  const audienciaEm = vazio(b.audienciaEm) ? '' : instanteDe(b.audienciaEm, 'Audiência');
  const resumo = D.texto(b.resumo, 'Resumo do caso', { min: 10, max: 2000 });
  if (b.anuencia !== true) throw new Erro(400, 'Marque que o pedido da empresa foi registrado para cadastrar a defesa.');
  const responsavel = await responsavelDe(ctx, b.responsavelId);
  const empresa = await parceiraDe(ctx, b.empresaId, 'Empresa parceira');
  const prazoDefesa = R.somaProcessuais(arEm, DIAS_DEFESA);
  const digitos = R.soDigitos(processo);

  return umPorVez(`defesa:${empresa.id}:${digitos}`, async () => {
    if (!base.confirmado) {
      const filtro = { COMPANY_ID: empresa.id, [D.dx('TESE')]: await ctx.bx.lista('TESE', DEFESA) };
      const iguais = (await D.casos(ctx, { funil: 'Indicações', filtro, modulo: 'indicacoes' })).filter((c) => ativo(c) && R.soDigitos(c.processo) === digitos);
      if (iguais.length) {
        return { ok: false, casos: emOrdem(iguais), confirmar: `${empresa.nome} já tem defesa ativa do processo ${processo}: ${listaDeCasos(iguais)}. Cadastrar outra defesa do mesmo processo mesmo assim?` };
      }
    }
    const agora = ctx.agora();
    // Defesa captada por pedido manual, urgente: a parceira vê no Portal em "Captado · novo" e decide se envia a defesa.
    const id = await criarNegocioOuAvisar(ctx, 'Indicações', 'Captado · novo', {
      TITLE: `Defesa · ${processo} — ${autor}`, COMPANY_ID: empresa.id, ASSIGNED_BY_ID: responsavel.id,
      ...(await ctx.bx.campos({
        TESE: DEFESA, ORIGEM: 'Defesa captada', CAPTFORMA: 'Pedido manual', CAPTEM: agora, CONTRA: contra, PROCESSO: processo, TRIBUNAL: tribunal,
        AUTOR: autor, TIPOACAO: tipoAcao, AREM: arEm, PRZDEFESA: prazoDefesa, AUDIENCIA: !!audienciaEm, AUDEM: audienciaEm || undefined,
        URGENTE: true, RESUMO: resumo, ORCSIT: 'Aguardando',
      })),
    }, 'O Bitrix24 não confirmou a criação da defesa. Tente de novo em instantes: se ela tiver sido criada, o CRM mostra antes de criar outra do mesmo processo.');
    const linhas = [
      `Processo ${processo} · ${tribunal}.`, `${autor} · ${tipoAcao} · contra: ${contra}.`,
      `AR recebido em ${br(arEm)}; prazo de defesa até ${br(prazoDefesa)} (${DIAS_DEFESA} dias úteis${prazoDefesa === R.somaUteis(arEm, DIAS_DEFESA) ? '' : ', sem contar o recesso de 20/12 a 20/01'}).`,
      audienciaEm ? 'Audiência designada.' : '',
      `Pedido de ${empresa.nome} recebido ${origem.como} em ${br(ctx.hoje())} (origem: ${origem.id}). Responsável: ${responsavel.nome}.`,
      'A parceira decide no Portal se envia a defesa.',
    ];
    const { numero, avisos } = await depoisDeCriar(ctx, {
      id, funil: 'Indicações',
      eventos: [{ tipo: 'sistema', titulo: 'Defesa cadastrada à mão', texto: linhas.filter(Boolean).join('\n') }],
      detalhe: { funil: 'Indicações', etapa: 'Captado · novo', tese: DEFESA, origem: origem.id, empresaId: empresa.id, processo, prazoDefesa, responsavelId: responsavel.id, confirmado: base.confirmado },
    });
    return { ok: true, id, numero, funil: 'Indicações', etapa: 'Captado · novo', tese: DEFESA, rota: 'pasta', prazoDefesa, avisos };
  });
}
async function responsavelDe(ctx, v) {
  const id = typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
  const r = id && (await responsaveis(ctx)).find((x) => x.id === id);
  if (!r) throw new Erro(400, 'Responsável: escolha um colaborador ativo da lista.');
  return r;
}

module.exports = (app) => {
  app.get('/api/cadastro/painel', ACESSO, async (ctx) => {
    // O comercial não cadastra indicação nem defesa: a lista das parceiras não vai para ele (nem é lida).
    const soTrabalhista = SO_TRABALHISTA.includes(ctx.u.perfil);
    const [dic, empresas, equipe] = await Promise.all([ctx.bx.dic(), soTrabalhista ? [] : ctx.bx.empresas({ COMPANY_TYPE: IDS.tipoEmpresaParceira }), responsaveis(ctx)]);
    const nomes = (campo) => ((dic.listas || {})[campo] || []).map((i) => i.nome);
    return {
      hoje: ctx.hoje(), soTrabalhista,
      teses: TESES.map((t) => ({ id: t.id, rotulo: t.rotulo, funil: t.funil, tese: t.tese, permitida: !soTrabalhista || t.id === 'trabalhista' })),
      origens: ORIGENS.map((o) => ({ id: o.id, como: o.como, trafego: !!o.trafego })),
      responsaveis: equipe,
      parceiras: empresas.map((e) => ({ id: e.id, nome: e.nome, situacao: e.sitPortal || '' })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
      revisionais: REVISIONAIS.filter((n) => nomes('TESE').includes(n)), procedimentos: nomes('PROCED'), procedimentoDaTese: PROCEDIMENTO_DA_TESE,
      pedidos: nomes('TIPOPED'), contra: nomes('CONTRA'), comOrcamento: [...D.COM_ORCAMENTO], diasDefesa: DIAS_DEFESA,
    };
  });

  // Consulta ao digitar o documento: o nome e os casos de quem já tem cadastro (pasta única). Telefone e e-mail não saem
  // daqui: a tela só precisa saber se existem, para dizer que o cadastro vai completá-los.
  app.get('/api/cadastro/consulta', ACESSO, async (ctx) => {
    const doc = docDe(ctx.q.get('doc'));
    const tipo = doc.length === 11 ? 'CPF' : 'CNPJ';
    const contato = await ctx.bx.contatoPorDoc(doc);
    if (!contato) return { doc: R.fmtDoc(doc), tipo, contato: null, casos: [] };
    const casos = await casosDoContato(ctx, contato.id);
    return {
      doc: R.fmtDoc(doc), tipo,
      contato: { id: contato.id, nome: contato.nome, temWhatsapp: !!R.soDigitos(contato.telefone), temEmail: !!String(contato.email || '').trim() },
      casos: emOrdem(casos),
    };
  });

  app.get('/api/cadastro/prazo', ACESSO, async (ctx) => {
    const ar = dataDe(ctx.q.get('ar'), 'Recebimento do AR'), hoje = ctx.hoje(), prazo = R.somaProcessuais(ar, DIAS_DEFESA);
    return { ar, prazo, diasUteis: DIAS_DEFESA, futuro: ar > hoje, vencido: prazo < hoje, faltam: R.processuaisEntre(hoje, prazo), recesso: prazo !== R.somaUteis(ar, DIAS_DEFESA) };
  });

  app.post('/api/cadastro/criar', ACESSO, async (ctx) => {
    const b = objeto(ctx.corpo) ? ctx.corpo : {};
    const tese = TESES.find((t) => t.id === b.tese);
    if (!tese) throw new Erro(400, 'Tese: escolha uma das opções.');
    if (SO_TRABALHISTA.includes(ctx.u.perfil) && tese.id !== 'trabalhista') throw new Erro(403, 'O seu perfil cadastra só casos da tese trabalhista.');
    const origem = ORIGENS.find((o) => o.id === b.origem);
    if (!origem) throw new Erro(400, 'Origem: escolha uma das opções da lista.');
    const dic = await ctx.bx.dic();
    const nomes = (campo) => ((dic.listas || {})[campo] || []).map((i) => i.nome);
    const base = { tese, origem, confirmado: b.confirmado === true };
    return tese.id === 'defesa' ? criarDefesa(ctx, b, base, nomes) : criarDoCliente(ctx, b, base, nomes);
  });
};
module.exports.contato = { telefoneDe, emailDe };          // a pasta do cliente corrige o contato com as mesmas regras
