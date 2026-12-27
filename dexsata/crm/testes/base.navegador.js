'use strict';
// Roteiro de navegador da base do CRM: a casca (menu, roteador, modo de exibição) e a biblioteca DX.
//
//   node crm/testes/base.navegador.js [--saida <pasta das imagens>] [--porta 4160] [--so <trecho do nome da seção>]
//   DX_RELOGIO=2027-01-04T13:00:00Z node crm/testes/base.navegador.js     o roteiro e o Chromium nesse relógio (crm/testes/relogio.js)
//
// Sobe um servidor de arquivos só para o teste (com os cabeçalhos do servidor de verdade e o <!--TELAS--> trocado),
// simula /api dentro do navegador e registra as próprias telas: não depende do servidor do CRM nem das telas dos módulos.
// Termina com "N verificações, M falhas" e sai com código diferente de zero se algo falhar.

require('./relogio');                // primeiro (DX_RELOGIO): o roteiro e o Playwright já nascem no relógio deslocado
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const R = require('../../lib/regras');

const argumento = (nome) => { const i = process.argv.indexOf('--' + nome); return i > 0 ? process.argv[i + 1] : ''; };
const PUBLICO = path.join(__dirname, '..', 'public');
// Na construção da v0.2 as imagens vão para a pasta de rascunho do agente; fora dela, para a pasta temporária do sistema.
const RASCUNHO = '/tmp/claude-0/s/111833730562/scratchpad/base';
const SAIDA = argumento('saida') || process.env.DX_IMAGENS || (fs.existsSync(RASCUNHO) ? RASCUNHO : path.join(os.tmpdir(), 'dexsata-crm-base'));
const PORTAS = argumento('porta') ? [Number(argumento('porta'))] : [4160, 4161, 4162, 4163, 4164];
const SO = argumento('so');

/* ───────────── O contrato (seção 7), como tabela ───────────── */

// [grupo, rota, rótulo, quem vê]. quem vê: { modulos } = tem nível em algum deles · { perfis } · { todos }.
const TABELA_7 = [
  ['OPERAÇÃO', 'prazos', 'Meus prazos', { modulos: ['prazos'] }],
  ['OPERAÇÃO', 'pastas', 'Pastas dos clientes', { modulos: ['indicacoes'] }],
  ['OPERAÇÃO', 'indicacoes', 'Funil de indicações', { perfis: ['diretor', 'coord_tecnico', 'coord_adm'] }],
  ['OPERAÇÃO', 'acervo', 'Jurisprudências e modelos', { modulos: ['acervo'] }],
  ['OPERAÇÃO', 'publicacoes', 'Publicações e distribuição', { perfis: ['diretor', 'coord_tecnico'] }],
  ['OPERAÇÃO', 'anuencias', 'Anuências e documentos', { perfis: ['diretor', 'coord_adm'] }],
  ['OPERAÇÃO', 'cadastro', 'Cadastro manual', { perfis: ['diretor', 'coord_tecnico', 'coord_adm', 'comercial'] }],
  ['TESE TRABALHISTA', 'funil', 'Funil trabalhista', { modulos: ['leads'] }],
  ['TESE TRABALHISTA', 'followup', 'Agenda de follow-up', { modulos: ['leads'] }],
  ['TESE TRABALHISTA', 'trabalhista', 'Pasta trabalhista', { modulos: ['leads'] }],
  ['TESE TRABALHISTA', 'acordos', 'Acordos e repasses', { modulos: ['acordos'] }],
  ['GESTÃO', 'executiva', 'Visão executiva', { perfis: ['diretor'] }],
  ['GESTÃO', 'dre', 'Receitas e despesas', { modulos: ['dre'] }],
  ['GESTÃO', 'faturas', 'Faturas e cobrança', { perfis: ['diretor', 'financeiro', 'coord_adm'] }],
  ['AUTOMAÇÃO', 'ia', 'IA Caroline · WhatsApp', { perfis: ['diretor', 'coord_adm', 'coord_tecnico', 'advogado'] }],
  ['AUTOMAÇÃO', 'simulacao', 'Simulação de conversa', { todos: true }],
  ['CONFIGURAÇÕES', 'perfis', 'Perfis e permissões', { perfis: ['diretor'] }],
  ['SUPORTE', 'ajuda', 'Ajuda', { todos: true }],
];
// O que cada perfil tem de ver, escrito à mão a partir da tabela (o teste também confere esta lista contra as regras).
const MENU_ESPERADO = {
  diretor: [['OPERAÇÃO', ['prazos', 'pastas', 'indicacoes', 'acervo', 'publicacoes', 'anuencias', 'cadastro']], ['TESE TRABALHISTA', ['funil', 'followup', 'trabalhista', 'acordos']], ['GESTÃO', ['executiva', 'dre', 'faturas']], ['AUTOMAÇÃO', ['ia', 'simulacao']], ['CONFIGURAÇÕES', ['perfis']], ['SUPORTE', ['ajuda']]],
  coord_tecnico: [['OPERAÇÃO', ['prazos', 'pastas', 'indicacoes', 'acervo', 'publicacoes', 'cadastro']], ['TESE TRABALHISTA', ['funil', 'followup', 'trabalhista', 'acordos']], ['AUTOMAÇÃO', ['ia', 'simulacao']], ['SUPORTE', ['ajuda']]],
  coord_adm: [['OPERAÇÃO', ['prazos', 'pastas', 'indicacoes', 'anuencias', 'cadastro']], ['TESE TRABALHISTA', ['funil', 'followup', 'trabalhista', 'acordos']], ['GESTÃO', ['faturas']], ['AUTOMAÇÃO', ['ia', 'simulacao']], ['SUPORTE', ['ajuda']]],
  financeiro: [['TESE TRABALHISTA', ['acordos']], ['GESTÃO', ['dre', 'faturas']], ['AUTOMAÇÃO', ['simulacao']], ['SUPORTE', ['ajuda']]],
  advogado: [['OPERAÇÃO', ['prazos', 'pastas', 'acervo']], ['TESE TRABALHISTA', ['funil', 'followup', 'trabalhista', 'acordos']], ['AUTOMAÇÃO', ['ia', 'simulacao']], ['SUPORTE', ['ajuda']]],
  comercial: [['OPERAÇÃO', ['prazos', 'cadastro']], ['TESE TRABALHISTA', ['funil', 'followup', 'trabalhista', 'acordos']], ['AUTOMAÇÃO', ['simulacao']], ['SUPORTE', ['ajuda']]],
};
const ROTULO = Object.fromEntries(TABELA_7.map((l) => [l[1], l[2]]));
const PESSOAS = {
  diretor: { id: '901', nome: 'Diretoria', iniciais: 'D' }, coord_tecnico: { id: '902', nome: 'Carlos Mendes', iniciais: 'CM' },
  coord_adm: { id: '903', nome: 'Patrícia Rocha', iniciais: 'PR' }, financeiro: { id: '904', nome: 'Setor financeiro', iniciais: 'SF' },
  advogado: { id: '905', nome: 'Dra. Beatriz Lopes', iniciais: 'BL' }, comercial: { id: '906', nome: 'Lúcia Andrade', iniciais: 'LA' },
};
const INICIO = { diretor: '#executiva', coord_tecnico: '#publicacoes', coord_adm: '#anuencias', financeiro: '#faturas', advogado: '#prazos', comercial: '#followup' };
const TEXTO_FAIXA = 'DADOS DE EXEMPLO — nada aqui é real nem é gravado no Bitrix24';
const TEXTO_VAZIO = 'Seu Bitrix24 ainda não tem casos. Para ver as telas preenchidas como no documento, ligue os dados de exemplo.';
const MAUS = [
  '<img src=x onerror=window.__xss=1>', '"><script>window.__xss=1</script>', 'javascript:window.__xss=1', "' onmouseover='window.__xss=1",
  '</textarea><script>window.__xss=1</script>', '<svg onload=window.__xss=1>', '`${window.__xss=1}`', '&lt;b&gt;negrito&lt;/b&gt;',
];

/* ───────────── Telas do roteiro (este código roda no navegador, servido como /telas/roteiro.js) ───────────── */

function telasDoRoteiro() {
  const { H, ui } = DX;
  const T = window.__t = { chamadas: [], vezesErro: 0, vezesRolagem: 0, aberturas: 0 };

  DX.css(`
    .gal-h { margin: 0 0 12px; padding-bottom: 8px; border-bottom: 1px solid var(--ln); color: var(--mt); font-size: 12px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; }
    .gal-leve { font-weight: 400; }
    .gal-icones { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 8px; }
    .gal-icones span { display: flex; align-items: center; gap: 8px; padding: 6px 9px; border: 1px solid var(--ln); border-radius: 8px; background: #fff; font-size: 12px; }
    .gal-citacao { margin: 8px 0 12px; padding: 10px 12px; border-radius: 8px; background: #f5f7fa; }
    .gal-dias { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
    .gal-dia { padding: 6px 2px; border-radius: 8px; background: var(--cz2); font-size: 12.5px; text-align: center; }
    .gal-dia b { display: block; font-size: 18px; line-height: 1.2; }
    .gal-dia.on { background: var(--az); color: #fff; }
    .gal-sub { margin: 0; padding-left: 10px; border-left: 2px solid var(--ln); color: var(--mt); font-size: 12.5px; line-height: 1.6; }
  `);

  const nada = () => {};
  DX.acao('gal.nada', nada);
  DX.acao('gal.aviso', () => DX.aviso('Prazo reagendado para 10/12.'));
  DX.acao('gal.aviso-erro', () => DX.aviso('O Bitrix24 não respondeu. Tente de novo.', true));
  DX.acao('gal.modal', () => {
    DX.modal('Checklist de protocolo', H`
      <p class="dx-mt">Confira documentos, custas e gratuidade antes de protocolar a Réplica · Ana C. Prado.</p>
      ${ui.pilha([
        ui.campos([{ rotulo: 'Número do protocolo', nome: 'protocolo', dica: '0000000-00.0000.0.00.0000', obrigatorio: true }, { rotulo: 'Data do protocolo', nome: 'data', tipo: 'data', valor: '2026-12-04' }], { colunas: 2 }),
        ui.campo({ rotulo: 'Custas recolhidas ou gratuidade deferida', nome: 'custas', tipo: 'caixa', valor: true }),
        ui.campo({ rotulo: 'Observação para a parceira', nome: 'obs', tipo: 'area', ajuda: 'A parceira vê este texto no Portal.' }),
        ui.nota('O comprovante em PDF vai para a pasta “Protocolos” do caso.', 'verde'),
      ])}
      <div class="dx-modal-pe">${ui.botao({ rotulo: 'Cancelar', acao: 'gal.fechar' })}${ui.botao({ rotulo: 'Anexar comprovante', icone: 'anexo', acao: 'gal.nada' })}${ui.botao({ rotulo: 'Registrar protocolo', tipo: 'primario', acao: 'gal.fechar' })}</div>`, { largura: 'media' });
  });
  DX.acao('gal.fechar', () => DX.fecharModal());
  DX.acao('gal.confirmar', async () => { const ok = await DX.confirmar('Cancelar o prazo “Emenda à inicial · Maria A. Souza”? A parceira é avisada no Portal.', { perigo: true, titulo: 'Cancelar prazo', botao: 'Cancelar prazo', cancelar: 'Manter' }); DX.aviso(ok ? 'Prazo cancelado.' : 'Nada foi alterado.'); });
  DX.acao('gal.perguntar', async () => {
    const r = await DX.perguntar('Reagendar prazo', [
      { nome: 'data', rotulo: 'Nova data interna', tipo: 'data', obrigatorio: true, valor: '2026-12-09', ajuda: 'Não pode passar do prazo fatal (10/12).' },
      { nome: 'motivo', rotulo: 'Motivo', tipo: 'area', obrigatorio: true, min: 10, dica: 'Fica registrado no histórico do prazo.' },
      { nome: 'avisar', rotulo: 'Avisar o coordenador', tipo: 'caixa', valor: true },
    ], { botao: 'Reagendar' });
    if (r) DX.aviso('Prazo reagendado.');
  });
  DX.form('gal.form', async (campos) => { T.galForm = campos; DX.aviso('Cadastro conferido (nada foi gravado).'); });

  const secao = (id, titulo, corpo) => H`<section class="gal-secao" id="gal-${id}"><h2 class="gal-h">${titulo}</h2>${ui.pilha(corpo)}</section>`;
  const mil = (l) => l.map((v) => v * 1000);

  /* ----- página 11 do documento: Meus prazos ----- */
  const PRAZOS = [
    { id: 1, p: 'P1', prazo: 'Réplica', cliente: 'Ana C. Prado', proc: '5001234-12.2026.8.21.0001', interna: 'Hoje', fatal: '04/12', urgente: true },
    { id: 2, p: 'P1', prazo: 'Petição inicial', cliente: 'Luana T. Freitas', proc: 'SOL-2026-0970 · revisão de empréstimo', interna: 'Hoje', fatal: '05/12' },
    { id: 3, p: 'P2', prazo: 'Emenda à inicial', cliente: 'Maria A. Souza', proc: 'aguardando documentos da parceira', interna: 'Hoje', fatal: '10/12' },
    { id: 4, p: 'Auto', prazo: 'Dar andamento', cliente: 'Lia F. Couto', proc: 'sem movimentação há 61 dias', interna: 'Hoje', fatal: '5 dias úteis' },
    { id: 5, p: 'P3', prazo: 'Apelação', cliente: 'Joana L. Mota', proc: '5004411-08.2026.8.21.0022', interna: 'Hoje', fatal: '15/12' },
    { id: 6, p: 'P3', prazo: 'Provas finais', cliente: 'Marcos V. Teles', proc: '5009876-33.2026.8.21.0010', interna: 'Hoje', fatal: '11/12' },
  ];
  const telaPrazos = () => H`
    ${ui.cabecalho({ sobre: 'Quinta-feira, 3 de dezembro de 2026', titulo: 'Meus prazos — Dra. Beatriz Lopes', acoes: [ui.botao({ rotulo: 'Exportar prazos para Excel', icone: 'planilha', acao: 'gal.nada' }), H`<select class="dx-entrada" style="width:auto" aria-label="Período"><option>Semana atual</option><option>Mês atual</option></select>`] })}
    ${ui.kpis([{ rotulo: 'Prazos de hoje', valor: 6 }, { rotulo: 'Em atraso', valor: 0, tom: 'verde' }, { rotulo: 'Esta semana', valor: 19 }, { rotulo: 'Cumpridos no mês', valor: 48 }, { rotulo: 'Clientes aguardando você', valor: 2 }])}
    ${ui.grade([
      ui.cartao({ tom: 'vermelho', etiqueta: 'Clientes aguardando resposta', titulo: '2 clientes pediram para falar com você', sub: 'Ana C. Prado há 3h40 · Otávio B. Ramos há 1h05' }),
      ui.cartao({ tom: 'azul', etiqueta: 'Retornos das parceiras', titulo: 'Revisa Mais devolveu 2 documentos', sub: 'Emenda à inicial · Maria A. Souza · fatal 10/12 · abrir pasta' }),
      ui.cartao({ tom: 'laranja', etiqueta: 'Coordenador e automações', titulo: '1 peça validada · 1 prazo automático', sub: 'Réplica aprovada por Carlos Mendes · Lia F. Couto parada há 61 dias' }),
    ], { colunas: 3 })}
    ${ui.cartao({ tom: 'azul', titulo: 'Novas pastas distribuídas para você', sub: '“Conferir pasta” dá ciência automática (registrada no histórico). Devolver ou cumprir só dentro do prazo.', acoes: ui.chip('2 aguardando aceite', 'azul', { cheio: true }),
      corpo: ui.pilha([
        ui.ficha({ titulo: H`Carla M. Ribeiro <span class="gal-leve">· Revisão veicular · SOL-2026-0981</span>`, rodape: 'Revisa Mais Consultoria · 20 docs enviados, 1 “não se aplica” justificado', acoes: [ui.chip('Conferência IA ok', 'verde'), ui.botao({ rotulo: 'Conferir pasta', tipo: 'primario', acao: 'gal.nada' })] }),
        ui.ficha({ titulo: H`Otávio B. Ramos <span class="gal-leve">· Defesa em busca e apreensão · SOL-2026-0979</span>`, rodape: 'Crédito Justo Assessoria · urgente — liminar cumprida em 01/12', acoes: [ui.chip('Urgente', 'vermelho'), ui.botao({ rotulo: 'Conferir pasta', tipo: 'primario', acao: 'gal.nada' })] }),
      ]) })}
    ${ui.duas([
      ui.cartao({ titulo: 'Prazos de hoje · por prioridade', acoes: ui.pilulas([{ id: 'hoje', rotulo: 'Hoje' }, { id: 'semana', rotulo: 'Semana' }, { id: 'mes', rotulo: 'Mês' }], 'hoje', 'gal.nada'),
        corpo: ui.tabela({ linhas: PRAZOS, linha: (l) => ({ acao: 'gal.nada', dados: { id: l.id } }), colunas: [
          { rotulo: 'Prioridade', celula: (l) => ui.prioridade(l.p) },
          { rotulo: 'Prazo', chave: 'prazo', forte: true },
          { rotulo: 'Cliente / processo', chave: 'cliente', sub: 'proc' },
          { rotulo: 'Data interna', chave: 'interna' },
          { rotulo: 'Prazo fatal', celula: (l) => (l.urgente ? H`<b class="dx-cor t-vermelho">${l.fatal}</b>` : l.fatal) },
          { rotulo: 'Ações', celula: (l) => ui.botao({ rotulo: 'Abrir', acao: 'gal.nada', dados: { id: l.id } }) },
        ] }) }),
      ui.cartao({ titulo: 'Agenda · semana de 3 a 9 de dezembro', sub: 'Prazos, audiências, parceiras e compromissos', acoes: ui.botao({ rotulo: 'Compromisso', icone: 'mais', pequeno: true, acao: 'gal.nada' }),
        corpo: ui.linhaTempo([
          { quando: 'Qui 3', titulo: 'Réplica · Ana C. Prado', texto: 'prazo · P1', tom: 'azul' },
          { quando: 'Sex 4 · 10h', titulo: 'Audiência de instrução', texto: 'Vera L. Campos · online', tom: 'laranja' },
          { quando: 'Seg 7 · 9h', titulo: 'Reunião de equipe', texto: 'com o supervisor', tom: 'roxo' },
          { quando: 'Ter 8', titulo: 'Prazo da parceira vence', texto: 'Revisa Mais · documentos', tom: 'verde' },
        ]) }),
    ], [
      ui.cartao({ titulo: 'Próximos dias', corpo: H`<div class="gal-dias">${[['Qui 3', 6], ['Sex 4', 4], ['Seg 7', 3], ['Ter 8', 5], ['Qua 9', 1]].map((d, i) => H`<div class="gal-dia ${i ? '' : 'on'}">${d[0]}<b>${d[1]}</b></div>`)}</div><p class="dx-mt dx-pq" style="margin-top:10px">Adiante prazos de dias seguintes quando terminar os de hoje.</p>` }),
      ui.cartao({ titulo: 'Retornos das parceiras', sub: 'Abrir registra a ciência. Dentro do prazo: cumprir com protocolo anexado ou devolver à parceira com orientações complementares.',
        corpo: ui.pilha([
          ui.ficha({ titulo: H`João P. Lima <span class="gal-leve">· prazo “Emenda à inicial”</span>`, rodape: 'Revisa Mais anexou CTPS e extratos hoje 09:30', acoes: ui.botao({ rotulo: 'Abrir e dar ciência', tipo: 'primario', pequeno: true, acao: 'gal.nada' }) }),
          ui.ficha({ tom: 'vermelho', titulo: 'Pedido de baixa · Maria A. Souza', texto: 'Parceira sem contato com a cliente · 4 tentativas registradas', rodape: 'Prazo fatal 10/12: decidir se peticiona com o que há ou pede dilação.', acoes: ui.botao({ rotulo: 'Abrir e dar ciência', tipo: 'primario', pequeno: true, acao: 'gal.nada' }) }),
        ]) }),
      ui.cartao({ titulo: 'Criar prazo para parceira', sub: 'Intimado a complementar documentos? Crie o prazo e a empresa parceira recebe o aviso no CRM dela.', corpo: ui.botao({ rotulo: 'Novo prazo para parceira', largo: true, acao: 'gal.nada' }) }),
    ])}
    ${ui.duas([
      ui.cartao({ titulo: 'Ferramentas do advogado', corpo: ui.grade([
        ['Minuta com IA', 'Rascunho de réplica, emenda ou recurso a partir da contestação e da sentença do caso'], ['Modelos de petição', 'Biblioteca por tipo de ação, preenchida com os dados do cliente'],
        ['Calculadora de prazos', 'Dias úteis com feriados nacionais, estaduais e do tribunal'], ['Checklist de protocolo', 'Confere documentos, custas e gratuidade antes de protocolar'],
      ].map((f) => ui.ficha({ titulo: f[0], texto: f[1], acao: 'gal.nada' })), { colunas: 2 }) }),
    ], [
      ui.cartao({ titulo: 'Consultas ao supervisor', acoes: ui.chip('1 aguardando', 'laranja'), corpo: H`
        <form data-f="gal.form" class="dx-pilha">
          ${ui.campo({ rotulo: 'Nova consulta em um prazo', nome: 'consulta', tipo: 'area', dica: 'Digite @ para mencionar o supervisor e descreva a dúvida' })}
          ${ui.botao({ rotulo: 'Enviar ao supervisor para validação', tipo: 'escuro', largo: true, enviar: true })}
        </form>` }),
    ])}`;

  /* ----- página 14: Publicações e distribuição ----- */
  const telaPublicacoes = () => H`
    ${ui.cabecalho({ sobre: 'Coordenador técnico · acesso amplo, exceto financeiro', titulo: 'Publicações do dia e distribuição de prazos', acoes: ui.abas([{ id: 'dia', rotulo: 'Dia' }, { id: 'semana', rotulo: 'Semana' }, { id: 'mes', rotulo: 'Mês' }], 'dia', 'gal.nada') })}
    ${ui.kpis([
      { rotulo: 'Publicações hoje', valor: 23, progresso: [17, 23], sub: '17 distribuídas · faltam 6 para zerar' }, { rotulo: 'Prazos hoje (equipe)', valor: 41 },
      { rotulo: 'Em atraso', valor: 3, tom: 'vermelho', realce: true }, { rotulo: 'Vencem em 48h', valor: 12, tom: 'laranja' }, { rotulo: 'Pastas novas a distribuir', valor: 8, sub: 'automático amanhã 07:00' },
    ])}
    ${ui.grade([
      ui.cartao({ tom: 'azul', etiqueta: 'Precificar pedidos', titulo: '2 aguardando orçamento', sub: 'Defesa · Revisa Mais · recebido 14:02 — Revisão imobiliária · Bruna K. Dias', corpo: ui.botao({ rotulo: 'Acusar recebimento e precificar', acao: 'gal.nada' }) }),
      ui.cartao({ etiqueta: 'Validar peças', titulo: '1 peça pendente com você', sub: 'Apelação · Joana L. Mota · Beatriz Lopes · fatal 15/12', corpo: ui.botao({ rotulo: 'Validar ou pedir correção', acao: 'gal.nada' }) }),
      ui.cartao({ tom: 'laranja', etiqueta: 'Parados há 60+ dias', titulo: '7 processos · prazo criado', sub: '5 com o advogado · 2 já peticionados · mais antigo: 94 dias', corpo: ui.botao({ rotulo: 'Ver lista', acao: 'gal.nada' }) }),
      ui.cartao({ tom: 'vermelho', etiqueta: 'Esperando resposta', titulo: '3 chamados · 2 clientes na IA', sub: 'CH-0234 · aguardando há 3h20 — Ana C. Prado · aguardando há 3h40', corpo: ui.botao({ rotulo: 'Responder ou cobrar', acao: 'gal.nada' }) }),
    ], { colunas: 4 })}
    ${ui.duas([
      ui.cartao({ titulo: 'Caixa de publicações · 6 restantes', acoes: ui.botao({ rotulo: 'Aceitar todas as sugestões da IA', acao: 'gal.nada' }), corpo: ui.pilha([
        H`<form data-f="gal.form">
          <p>${ui.chip('DJE-RS · 03/12', 'azul')} <span class="dx-mt dx-pq">5007321-45.2026.8.21.0001 · Maria A. Souza · Revisa Mais</span></p>
          <p class="gal-citacao">“Intime-se a parte autora para, no prazo de 15 dias, apresentar réplica à contestação…”</p>
          ${ui.campos([
            { rotulo: 'Tipo', nome: 'tipo', tipo: 'selecao', opcoes: ['Réplica', 'Apelação', 'Provas'], valor: 'Réplica' }, { rotulo: 'Advogado', nome: 'advogado', tipo: 'selecao', opcoes: [{ id: 905, nome: 'Dra. Beatriz Lopes' }, { id: 908, nome: 'Dr. André Melo' }], valor: 905 },
            { rotulo: 'Início', nome: 'inicio', tipo: 'data', valor: '2026-12-04' }, { rotulo: 'Data limite interna', nome: 'limite', tipo: 'data', valor: '2026-12-21' },
            { rotulo: 'Prioridade', nome: 'prioridade', tipo: 'selecao', opcoes: [{ valor: 'P1', rotulo: 'P1 · urgente' }, { valor: 'P2', rotulo: 'P2 · normal' }, { valor: 'P3', rotulo: 'P3 · sem urgência' }], valor: 'P2' },
          ], { colunas: 5 })}
          ${ui.fila([H`<span class="dx-cor t-azul dx-pq">IA: prazo fatal calculado 23/12 (15 dias úteis). Sugerido: Dra. Beatriz — menor carga e já atua no caso.</span>`, ui.botao({ rotulo: 'Distribuir', tipo: 'primario', enviar: true })], { separar: true })}
        </form>`,
        ui.ficha({ titulo: H`<span class="gal-leve">${ui.chip('DJE-RS', 'azul')} Sentença de improcedência · Joana L. Mota</span>`, rodape: 'IA sugere: Apelação · 15 dias úteis · Dr. Rodrigo Pires · P1', acoes: [ui.botao({ rotulo: 'Ajustar', acao: 'gal.nada' }), ui.botao({ rotulo: 'Distribuir', tipo: 'primario', acao: 'gal.nada' })] }),
        ui.ficha({ titulo: H`<span class="gal-leve">${ui.chip('DJEN', 'azul')} Despacho: especificação de provas · Marcos V. Teles</span>`, rodape: 'IA sugere: Provas · 5 dias úteis · Dr. André Melo · P2', acoes: [ui.botao({ rotulo: 'Ajustar', acao: 'gal.nada' }), ui.botao({ rotulo: 'Distribuir', tipo: 'primario', acao: 'gal.nada' })] }),
        ui.ficha({ titulo: H`<span class="gal-leve">${ui.chip('DJE-SC')} Ato ordinatório — ciência de juntada · Paulo R. Antunes</span>`, rodape: 'IA sugere: sem prazo · arquivar como ciente', acoes: ui.botao({ rotulo: 'Marcar ciente', acao: 'gal.nada' }) }),
      ]) }),
    ], [
      ui.cartao({ titulo: 'Tempo por complexidade', acoes: H`<span class="dx-mt dx-pq">30 dias úteis</span>`, sub: 'Padrão: N1 (REsp/RE) 2h · N2 (inicial, réplica) 1h30 · N3 (emenda, provas, manifestações) 1h. Conta só horas úteis.',
        corpo: ui.tabela({ densa: true, altura: false, colunas: [{ rotulo: 'Advogado', chave: 'n', sub: 's', forte: true }, { rotulo: 'Índice', alinhar: 'direita', celula: (l) => ui.chip('Índice ' + l.i + '%', l.i >= 95 ? 'verde' : l.i >= 80 ? 'laranja' : 'vermelho') }],
          linhas: [{ n: 'Beatriz Lopes', s: 'N1·N2·N3: 2·18·28 · 59h padrão em 56h líquidas', i: 105 }, { n: 'André Melo', s: 'N1·N2·N3: 1·20·25 · 57h padrão em 60h líquidas', i: 95 }, { n: 'Juliana Reis', s: 'N1·N2·N3: 0·15·35 · 57h30 padrão em 66h líquidas', i: 87 }, { n: 'Rodrigo Pires', s: 'N1·N2·N3: 3·10·12 · 33h padrão em 47h líquidas', i: 70 }] }) }),
      ui.cartao({ contorno: 'vermelho', titulo: H`<span class="dx-cor t-vermelho">Prazos em atraso</span>`, corpo: ui.pilha([
        ui.ficha({ tom: 'vermelho', titulo: H`Contestação de embargos <span class="gal-leve">· Rodrigo Pires</span>`, rodape: 'interno venceu 02/12 · fatal 04/12', acoes: [ui.botao({ rotulo: 'Transferir para…', pequeno: true, acao: 'gal.nada' }), ui.botao({ rotulo: 'Marcar urgente', pequeno: true, acao: 'gal.nada' })] }),
        ui.ficha({ tom: 'vermelho', titulo: H`Emenda à inicial <span class="gal-leve">· Juliana Reis</span>`, rodape: 'interno venceu ontem · fatal 09/12' }),
      ]) }),
      ui.cartao({ titulo: 'Consultas dos advogados', acoes: ui.chip('2 aguardando', 'laranja'), corpo: ui.pilha([
        ui.ficha({ titulo: H`Beatriz Lopes <span class="gal-leve">· Apelação · Joana L. Mota</span>`, texto: 'Recorro só da capitalização ou também dos honorários?', rodape: 'fatal 15/12 · enviada 10:05', acoes: [ui.botao({ rotulo: 'Responder', pequeno: true, acao: 'gal.nada' }), ui.botao({ rotulo: 'Validar e devolver', tipo: 'verde', pequeno: true, acao: 'gal.nada' })] }),
      ]) }),
      ui.cartao({ titulo: 'Avisos de prioridade', sub: 'Fixe um aviso no topo da agenda de um advogado ou de toda a equipe.', corpo: H`<form data-f="gal.form" class="dx-pilha">${ui.campo({ nome: 'aviso', tipo: 'area', valor: 'Priorizar busca e apreensão antes das réplicas nesta semana.', atributos: { 'aria-label': 'Aviso de prioridade' } })}${ui.botao({ rotulo: 'Publicar aviso para a equipe', tipo: 'escuro', largo: true, enviar: true })}</form>` }),
    ])}`;

  /* ----- página 17: Funil trabalhista ----- */
  const lead = (titulo, texto, rodape, tom) => ui.ficha({ titulo, texto, rodape, tom, acao: 'gal.nada' });
  const telaFunil = () => H`
    ${ui.cabecalho({ sobre: 'Tese trabalhista · leads do tráfego pago do escritório', titulo: 'Funil trabalhista', acoes: [ui.botao({ rotulo: 'Cadastro manual', icone: 'mais', href: DX.rota('cadastro') }), ui.botao({ rotulo: 'Agenda de follow-up', tipo: 'primario', href: DX.rota('followup') })] })}
    ${ui.kpis([
      { rotulo: 'Leads no mês', valor: 142, sub: 'R$ 66,90 por lead' }, { rotulo: 'Qualificados pela IA Fernanda', valor: 48, sub: '34% dos leads' }, { rotulo: 'Contratos assinados', valor: 19, tom: 'verde', sub: 'R$ 500,00 por contrato' },
      { rotulo: 'Follow-ups vencendo hoje', valor: 5, tom: 'laranja', realce: true }, { rotulo: 'Pastas com a advogada', valor: 3, sub: 'protocolo em até 5 dias' },
    ])}
    ${ui.quadro([
      { titulo: 'Novo lead', selo: 42, cartoes: [lead('Carlos E. Souza', 'IA Fernanda iniciou conversa', 'Meta · Rescisão · há 3 min'), lead('Tatiane M. Rocha', 'aguardando 1ª resposta', 'Google · Horas extras · há 12 min')] },
      { titulo: 'Em qualificação', selo: 18, cartoes: [lead('Diego F. Lima', 'vínculo, período e verbas', 'Meta · Rescisão · há 1h'), lead('Juliana A. Neves', 'pediu para falar com humano', 'Google · FGTS · há 2h', 'laranja')] },
      { titulo: 'Contrato enviado', selo: 11, cartoes: [lead('Marcos A. Silva', 'sem assinatura há 24h', 'Meta · Rescisão · follow-up hoje 10h', 'vermelho'), lead('Paulo T. Ramos', 'enviado hoje 09:10', 'Google · Insalubridade · follow-up amanhã')] },
      { titulo: 'Assinado · reunião', selo: 7, cartoes: [lead('Paula R. Dias', 'reunião hoje 14h com Dra. Renata', 'Meta · Assédio · comercial Lúcia')] },
      { titulo: 'Documentos pendentes', selo: 6, cartoes: [lead('Diego F. Lima', 'faltam CTPS e holerites', 'Meta · Rescisão · 3º aviso hoje', 'laranja')] },
      { titulo: 'Pasta com a advogada', selo: 3, cartoes: [lead('Renata S. Costa', 'conferência · protocolo até 11/12', 'Google · Horas extras · Dra. Renata')] },
    ])}
    ${ui.duas([
      ui.cartao({ titulo: 'Fase dos processos trabalhistas · 86', acoes: ui.botao({ rotulo: 'Abrir uma pasta', tipo: 'texto', href: DX.rota('trabalhista') }), corpo: ui.barra([
        { rotulo: 'Pendente de distribuição', valor: 6, tom: 'cinza' }, { rotulo: 'Distribuído', valor: 21, tom: 'marinho' }, { rotulo: 'Audiência inicial', valor: 9, tom: 'azul' }, { rotulo: 'Acordo', valor: 14, tom: 'verde' },
        { rotulo: 'Instrução', valor: 7, tom: 'celeste' }, { rotulo: 'Sentenciado', valor: 8, tom: 'roxo' }, { rotulo: 'Recurso', valor: 4, tom: 'laranja' }, { rotulo: 'Execução', valor: 5, tom: 'terra' }, { rotulo: 'Arquivado', valor: 12, tom: 'prata' },
      ]) }),
    ], [
      ui.cartao({ titulo: 'Desqualificados · 9', corpo: ui.lista([{ rotulo: 'Prazo prescricional vencido', valor: 4 }, { rotulo: 'Sem vínculo de emprego', valor: 3 }, { rotulo: 'Sem resposta após 5 dias', valor: 2 }]), rodape: 'A desqualificação é revisada pela advogada antes de encerrar.' }),
    ])}`;

  /* ----- página 21: Visão executiva ----- */
  const PARCEIRAS = [
    { e: 'Revisa Mais Consultoria', ind: 18, anu: 12, def: 5, tot: 35, nov: 31, v: 13, m: [22, 26, 28, 30, 31, 35], fat: 'R$ 48.900', ab: '' },
    { e: 'Crédito Justo Assessoria', ind: 22, anu: 21, def: 7, tot: 50, nov: 38, v: 32, m: [18, 20, 24, 30, 38, 50], fat: 'R$ 41.250', ab: 'R$ 3.240' },
    { e: 'Agro Direito Consultoria', ind: 9, anu: 8, def: 2, tot: 19, nov: 31, v: -39, m: [30, 33, 34, 32, 31, 19], fat: 'R$ 29.700', ab: 'R$ 1.120' },
    { e: 'Ponte Revisional', ind: 14, anu: 6, def: 3, tot: 23, nov: 22, v: 5, m: [16, 18, 20, 21, 22, 23], fat: 'R$ 22.600', ab: '' },
    { e: 'Nova Revisão Ltda.', ind: 5, anu: 3, def: 1, tot: 9, nov: 20, v: -55, m: [26, 25, 22, 21, 20, 9], fat: 'R$ 9.800', ab: '' },
  ];
  const telaExecutiva = () => H`
    ${ui.cabecalho({ sobre: 'Diretoria · acesso irrestrito', titulo: 'Visão executiva — dezembro de 2026', acoes: [ui.botao({ rotulo: 'Exportar relatório', acao: 'gal.nada' }), ui.botao({ rotulo: 'Período: mês atual', tipo: 'escuro', acao: 'gal.nada' })] })}
    ${ui.kpis([
      { rotulo: 'Faturado no mês', valor: 'R$ 186.420', sub: '+14% vs. novembro', subTom: 'verde' }, { rotulo: 'Recebido', valor: 'R$ 141.900', sub: '76% do faturado' },
      { rotulo: 'Inadimplência', valor: 'R$ 4.360', tom: 'vermelho', sub: '2 parceiras em mora' }, { rotulo: 'Resultado do mês', valor: 'R$ 50.087', sub: H`26,9% · <a href="${DX.rota('dre')}">ver receitas e despesas</a>` },
    ])}
    ${ui.duas([
      ui.cartao({ titulo: 'Faturamento por linha · últimos 6 meses', corpo: ui.colunas({ rotulos: ['Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'], empilhado: true, formato: 'dinheiro', destaque: 'ultimo', altura: 230, series: [
        { nome: 'Pacote mensal', tom: 'marinho', valores: mil([68, 74, 79, 83, 95, 105.5]) }, { nome: 'Honorários trabalhistas', tom: 'celeste', valores: mil([18, 20, 24, 26, 31, 36.5]) }, { nome: 'Orçamentos e defesas', tom: 'laranja', valores: mil([10, 11, 13, 14, 17, 22.2]) },
      ] }) }),
    ], [
      ui.cartao({ titulo: 'Provisão · próximos 30 dias', corpo: H`
        ${ui.lista([{ rotulo: 'Entradas previstas', valor: 'R$ 212.300', tom: 'verde' }, { rotulo: 'Saídas previstas', valor: 'R$ 136.440', tom: 'vermelho' }])}
        <p class="gal-sub" style="margin-top:10px">Folha e pró-labore · R$ 92.400<br>Remunerações trabalhistas · R$ 7.380<br>Impostos e taxas · R$ 11.300<br>Tráfego pago · R$ 9.500 · aluguel · R$ 6.800</p>
        ${ui.lista([{ rotulo: 'Saldo projetado', valor: 'R$ 75.860', forte: true }, { rotulo: '', valor: '' }].slice(0, 1))}` }),
    ])}
    ${ui.duas([
      ui.cartao({ titulo: 'Empresas parceiras · indicações e faturamento', acoes: ui.pilulas([{ id: 'ind', rotulo: 'Por indicações' }, { id: 'fat', rotulo: 'Por faturamento' }, { id: 'var', rotulo: 'Por variação' }], 'ind', 'gal.nada'),
        corpo: ui.tabela({ linhas: PARCEIRAS, colunas: [
          { rotulo: 'Empresa', chave: 'e', forte: true }, { rotulo: 'Indicações', chave: 'ind' }, { rotulo: 'Com anuência', chave: 'anu' }, { rotulo: 'Defesas', chave: 'def' },
          { rotulo: 'Total dez.', chave: 'tot', forte: true }, { rotulo: 'Nov.', chave: 'nov' }, { rotulo: 'Variação', celula: (l) => ui.variacao(l.v) }, { rotulo: '6 meses', celula: (l) => ui.mini(l.m) },
          { rotulo: 'Faturado no mês', chave: 'fat', forte: true, alinhar: 'direita' }, { rotulo: 'Em aberto', alinhar: 'direita', celula: (l) => (l.ab ? H`<span class="dx-cor t-vermelho">${l.ab}</span>` : '') },
        ] }) }),
    ], [
      ui.cartao({ titulo: 'Alertas comerciais', corpo: ui.pilha([
        ui.ficha({ tom: 'vermelho', titulo: H`<span class="dx-cor">Nova Revisão · queda de 55%</span>`, rodape: '3º mês seguido em queda. Sugestão: contato comercial.' }),
        ui.ficha({ tom: 'laranja', titulo: H`<span class="dx-cor">Crédito Justo · maior volume, em mora</span>`, rodape: 'Maior crescimento (+32%), mas com R$ 3.240 vencidos há 12 dias.' }),
        ui.ficha({ tom: 'azul', titulo: H`<span class="dx-cor">Bom Crédito · nova parceira</span>`, rodape: '6 indicações no primeiro mês.' }),
      ]) }),
      ui.cartao({ titulo: 'Concentração da receita', corpo: ui.barra([{ rotulo: 'Revisa Mais', valor: 31, tom: 'marinho' }, { rotulo: 'Crédito Justo', valor: 26, tom: 'azul' }, { rotulo: 'Agro Direito', valor: 19, tom: 'celeste' }, { rotulo: 'Demais', valor: 24, tom: 'prata' }], { formato: 'pct' }), rodape: 'As 2 maiores parceiras somam 57% do faturamento do mês.' }),
    ], { estreita: true })}
    ${ui.duas([
      ui.cartao({ titulo: 'Produtividade por complexidade · 30 dias úteis', acoes: H`<span class="dx-mt dx-pq">hoje: 41 prazos · 26 concluídos · 3 atrasados</span>`,
        corpo: ui.tabela({ colunas: [{ rotulo: '#', chave: 'n' }, { rotulo: 'Advogado', chave: 'a', forte: true }, { rotulo: 'Prazos N1 · N2 · N3', chave: 'p' }, { rotulo: 'Horas-padrão', chave: 'hp' }, { rotulo: 'Horas líquidas', chave: 'hl' }, { rotulo: 'Índice ajustado', celula: (l) => ui.chip(l.i + '%', l.i >= 95 ? 'verde' : l.i >= 80 ? 'laranja' : 'vermelho') }, { rotulo: 'Atrasados', celula: (l) => H`<span class="dx-cor ${l.at ? 't-vermelho' : 't-verde'}">${l.at}</span>` }, { rotulo: 'Reagend.', chave: 'r' }],
          linhas: [{ n: 1, a: 'Beatriz Lopes', p: '2 · 18 · 28', hp: '59h', hl: '56h', i: 105, at: 0, r: '4%' }, { n: 2, a: 'André Melo', p: '1 · 20 · 25', hp: '57h', hl: '60h', i: 95, at: 0, r: '9%' }, { n: 3, a: 'Juliana Reis', p: '0 · 15 · 35', hp: '57h30', hl: '66h', i: 87, at: 1, r: '12%' }, { n: 4, a: 'Rodrigo Pires', p: '3 · 10 · 12', hp: '33h', hl: '47h', i: 70, at: 2, r: '27%' }] }),
        rodape: 'Índice = horas-padrão ÷ horas líquidas. Padrão: N1 2h · N2 1h30 · N3 1h. Só dias úteis, sem a 1h de refeição e sem tempo indireto.' }),
    ], [
      ui.cartao({ titulo: 'Funil das indicações · mês', corpo: ui.barras([{ rotulo: 'Indicações recebidas', valor: 142 }, { rotulo: 'Com anuência e contrato', valor: 128 }, { rotulo: 'Aceitos pelos advogados', valor: 119 }, { rotulo: 'Ações protocoladas', valor: 104 }], { degrade: true }) }),
      ui.cartao({ titulo: 'Tese trabalhista · mês', corpo: ui.lista([{ rotulo: 'Leads do tráfego pago', valor: 142 }, { rotulo: 'Contratos assinados', valor: '19 · 13%' }, { rotulo: 'Custo por contrato', valor: 'R$ 500,00' }, { rotulo: 'Acordos a receber (90 dias)', valor: 'R$ 214.000' }]), rodape: H`<a href="${DX.rota('funil')}">Abrir funil trabalhista</a>` }),
    ], { estreita: true })}`;

  /* ----- página 22: Receitas e despesas ----- */
  const DRE = [
    { secao: 'Receitas (entradas)' },
    ['Pacotes mensais das parceiras', 'R$ 168.240,00', '83,5%'], ['Orçamentos aprovados (defesas, imóveis, agro)', 'R$ 7.800,00', '3,9%'], ['Honorários trabalhistas recebidos', 'R$ 24.600,00', '12,2%'], ['Multas e juros recebidos', 'R$ 890,00', '0,4%'],
    { celulas: ['Receita bruta', 'R$ 201.530,00', '100,0%'], forte: true },
    { secao: '(−) Remuneração sobre honorários trabalhistas', tom: 'vermelho' },
    ['Advogada trabalhista · 20% do lucro dos honorários', -4920, '2,4%'], ['Comercial · 10% do lucro dos honorários', -2460, '1,2%'],
    { secao: '(−) Impostos e taxas', tom: 'vermelho' },
    ['Impostos sobre a receita (exemplo 6%)', -12091.8, '6,0%'], ['Taxas Asaas · 36 boletos', -71.64, '0,0%'],
    { celulas: ['Receita líquida', 'R$ 181.986,56', '90,3%'], forte: true },
    { secao: '(−) Despesas operacionais', tom: 'vermelho' },
    ['Folha de salários e encargos', -78400, '38,9%'], ['Pró-labore', -14000, '6,9%'], ['Tráfego pago e marketing (trabalhista)', -9500, '4,7%'], ['Aluguel e condomínio', -6800, '3,4%'],
    { celulas: ['Total de despesas', -119040, '59,1%'], forte: true },
    { celulas: ['Resultado do mês (lucro)', 'R$ 62.946,56', '31,2%'], forte: true, tom: 'verde' },
  ];
  const valorDre = (v) => (typeof v === 'number' ? H`<span class="dx-cor t-vermelho">${DX.fmt.dinheiro(v)}</span>` : v);
  const LANCAMENTOS = [
    ['01/12', 'Saída', 'Aluguel e condomínio', 'Imobiliária Centro', 'R$ 6.800,00', 'Pago', 'mensal'], ['02/12', 'Entrada', 'Fatura pacote nov. · Revisa Mais', 'Asaas', 'R$ 660,00', 'Recebido', ''],
    ['03/12', 'Saída', 'Tráfego pago · campanha trabalhista', 'Meta', 'R$ 3.200,00', 'Pago', 'campanha dez.'], ['05/12', 'Saída', 'Folha de salários · novembro', 'Equipe (14)', 'R$ 78.400,00', 'Agendado', 'mensal'],
    ['10/12', 'Entrada', 'Pacotes mensais · 12 parceiras', 'Asaas', 'R$ 168.240,00', 'A receber', 'mensal'],
  ];
  const TOM_SITUACAO = { Pago: 'verde', Recebido: 'verde', Agendado: 'laranja', 'A receber': 'cinza' };
  const telaDre = () => H`
    ${ui.cabecalho({ sobre: 'Financeiro e diretoria · visão completa', titulo: 'Receitas e despesas · resultado da empresa', sub: 'Competência novembro/2026 · todas as entradas, repasses, impostos e gastos em um só lugar (valores de exemplo)',
      acoes: [ui.botao({ rotulo: 'Exportar DRE (Excel / PDF)', acao: 'gal.nada' }), ui.botao({ rotulo: 'Lançar despesa ou receita', icone: 'mais', tipo: 'primario', acao: 'gal.nada' })] })}
    ${ui.kpis([
      { rotulo: 'Receita bruta', valor: 'R$ 201.530,00', sub: '+23% vs. outubro', subTom: 'verde' }, { rotulo: 'Remunerações, impostos e taxas', valor: DX.fmt.dinheiro(-19543.44), tom: 'vermelho', sub: 'advogada, comercial, impostos, Asaas' },
      { rotulo: 'Despesas operacionais', valor: DX.fmt.dinheiro(-119040), tom: 'vermelho', sub: 'folha, tráfego pago, aluguel e outros' }, { rotulo: 'Resultado do mês', valor: 'R$ 62.946,56', tom: 'verde', realce: 'forte', sub: 'margem de 31,2% da receita bruta' },
      { rotulo: 'Saldo em conta hoje', valor: 'R$ 212.480,00', sub: 'conciliado com o Asaas e o banco' },
    ])}
    ${ui.duas([
      ui.cartao({ titulo: 'DRE gerencial · novembro/2026', acoes: ui.pilulas([{ id: 'mes', rotulo: 'Mês' }, { id: 'tri', rotulo: 'Trimestre' }, { id: 'ano', rotulo: 'Ano' }], 'mes', 'gal.nada'),
        corpo: ui.tabela({ altura: false, colunas: [{ rotulo: 'Conta' }, { rotulo: 'Valor', alinhar: 'direita' }, { rotulo: '% da receita', alinhar: 'direita' }], linhas: DRE.map((l) => (Array.isArray(l) ? [l[0], valorDre(l[1]), l[2]] : l.celulas ? Object.assign({}, l, { celulas: [l.celulas[0], valorDre(l.celulas[1]), l.celulas[2]] }) : l)) }) }),
    ], [
      ui.cartao({ titulo: 'Entradas × saídas · 6 meses', acoes: H`<span class="dx-mt dx-pq">R$ mil</span>`, corpo: ui.colunas({ rotulos: ['Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov'], formato: 'dinheiro', destaque: 'ultimo', altura: 190, notas: ['+22 mil', '+22 mil', '+24 mil', '+28 mil', '+42 mil', '+50 mil'],
        series: [{ nome: 'Entradas', tom: 'azul', valores: mil([133, 136, 144, 150, 185, 208]) }, { nome: 'Saídas', tom: 'laranja', valores: mil([111, 114, 120, 122, 143, 158]) }] }) }),
      ui.cartao({ titulo: 'Para onde vai cada R$ 100 recebido', corpo: ui.barra([{ rotulo: 'Remunerações', valor: 3.7, tom: 'cinza' }, { rotulo: 'Impostos e taxas', valor: 6, tom: 'prata' }, { rotulo: 'Folha e pró-labore', valor: 45.8, tom: 'marinho' }, { rotulo: 'Tráfego pago', valor: 4.7, tom: 'roxo' }, { rotulo: 'Aluguel e outros', valor: 8.5, tom: 'laranja' }, { rotulo: 'Lucro', valor: 31.2, tom: 'verde' }], { formato: (v) => DX.fmt.dinheiro(v) }) }),
      ui.cartao({ titulo: 'Tráfego pago · tese trabalhista', corpo: ui.lista([{ rotulo: 'Investido em novembro', valor: 'R$ 9.500,00' }, { rotulo: 'Leads recebidos', valor: '142 · R$ 66,90 por lead' }, { rotulo: 'Contratos assinados', valor: '19 · R$ 500,00 por contrato' }]), rodape: 'Origem e campanha vêm do lead. Anúncios só informativos (Provimento 205/2021).' }),
      ui.cartao({ contorno: 'azul', titulo: 'Conta de terceiros · acordos', corpo: ui.lista([{ rotulo: 'Recebido das reclamadas', valor: 'R$ 82.000,00' }, { rotulo: 'Repassado aos clientes', valor: 'R$ 57.400,00' }, { rotulo: 'Honorários (entram na receita)', valor: 'R$ 24.600,00', forte: true }]) }),
    ])}
    ${ui.cartao({ titulo: 'Lançamentos · entradas e saídas', acoes: ui.pilulas([{ id: 'todos', rotulo: 'Todos' }, { id: 'entradas', rotulo: 'Entradas', tom: 'verde' }, { id: 'saidas', rotulo: 'Saídas', tom: 'vermelho' }, { id: 'folha', rotulo: 'Folha' }, { id: 'leads', rotulo: 'Leads' }, { id: 'aluguel', rotulo: 'Aluguel' }], 'todos', 'gal.nada'),
      corpo: ui.tabela({ colunas: [{ rotulo: 'Data' }, { rotulo: 'Tipo' }, { rotulo: 'Descrição', forte: true }, { rotulo: 'Favorecido / origem' }, { rotulo: 'Valor', alinhar: 'direita', forte: true }, { rotulo: 'Situação' }, { rotulo: 'Recorrência' }],
        linhas: LANCAMENTOS.map((l) => [l[0], ui.chip(l[1], l[1] === 'Entrada' ? 'verde' : 'vermelho'), l[2], l[3], l[4], ui.chip(l[5], TOM_SITUACAO[l[5]]), l[6]]) }),
      rodape: 'Faturas pagas, parcelas de acordo e repasses entram sozinhos. Folha, leads, aluguel e demais gastos são lançados pelo financeiro, com categoria, comprovante e recorrência.' })}`;

  /* ----- galeria: tudo o que DX.ui tem ----- */
  const NOMES_DE_ICONE = ['relogio', 'pessoas', 'caixa', 'documento', 'mais-circulo', 'grafico', 'calendario', 'dinheiro', 'cartao', 'conversa', 'play', 'escudo', 'busca', 'fechar', 'check', 'alerta', 'info', 'seta', 'baixar', 'enviar', 'anexo', 'planilha', 'lapis', 'lixeira', 'olho', 'cadeado', 'tomada', 'atualizar', 'mais', 'sino', 'pasta', 'usuario', 'telefone', 'robo', 'balanca', 'filtro', 'externo', 'copiar', 'menu', 'recolher', 'expandir'];
  const TONS = ['azul', 'verde', 'vermelho', 'laranja', 'cinza', 'roxo'];
  const telaGaleria = ({ q }) => H`
    ${ui.cabecalho({ trilha: [{ rotulo: 'Meus prazos', href: DX.rota('prazos') }, { rotulo: 'Galeria' }], titulo: 'Galeria de componentes', sub: 'Tudo o que DX.ui oferece, com dados parecidos com os do documento de layout.', chips: [ui.chip('TJRS'), ui.chip('Urgente', 'vermelho'), ui.chip('Revisa Mais', 'azul')], acoes: [ui.botao({ rotulo: 'Secundário', acao: 'gal.nada' }), ui.botao({ rotulo: 'Primário', tipo: 'primario', acao: 'gal.nada' })] })}

    ${secao('etiquetas', 'Etiquetas, prioridades, avatares e botões', [
      ui.cartao({ titulo: 'Etiquetas', corpo: ui.pilha([
        ui.fila(TONS.map((t) => ui.chip(t[0].toUpperCase() + t.slice(1), t))),
        ui.fila(TONS.map((t) => ui.chip('3 hoje', t, { cheio: true }))),
        ui.fila([ui.prioridade('P1'), ui.prioridade('P2'), ui.prioridade('P3'), ui.prioridade('Auto'), ui.avatar('Dra. Beatriz Lopes', { tamanho: 'p' }), ui.avatar('Carlos Mendes'), ui.avatar('Diretoria', { tamanho: 'g' }), ui.variacao(13), ui.variacao(-39), ui.variacao(0), ui.variacao(-8, { inverso: true }), ui.mini([18, 20, 24, 30, 38, 50]), ui.mini([30, 33, 34, 32, 31, 19], 'laranja')]),
      ]) }),
      ui.cartao({ titulo: 'Botões', corpo: ui.pilha([
        ui.fila([ui.botao({ rotulo: 'Primário', tipo: 'primario', acao: 'gal.aviso' }), ui.botao({ rotulo: 'Secundário', acao: 'gal.aviso' }), ui.botao({ rotulo: 'Perigo', tipo: 'perigo', acao: 'gal.aviso-erro' }), ui.botao({ rotulo: 'Texto', tipo: 'texto', acao: 'gal.nada' }), ui.botao({ rotulo: 'Escuro', tipo: 'escuro', acao: 'gal.nada' }), ui.botao({ rotulo: 'Verde', tipo: 'verde', acao: 'gal.nada' }),
          ui.botao({ rotulo: 'Exportar', icone: 'baixar', acao: 'gal.nada' }), ui.botao({ icone: 'lapis', titulo: 'Editar', acao: 'gal.nada' }), ui.botao({ rotulo: 'Desabilitado', desabilitado: true }), H`<button type="button" class="dx-bt p dx-ocupado" disabled aria-busy="true"><span>Salvando</span></button>`, H`<button type="button" class="dx-bt dx-ocupado" disabled aria-busy="true"><span>Carregando</span></button>`]),
        ui.fila([ui.botao({ rotulo: 'Pequeno', pequeno: true, acao: 'gal.nada' }), ui.botao({ rotulo: 'Pequeno primário', pequeno: true, tipo: 'primario', acao: 'gal.nada' }), ui.botao({ rotulo: 'Anexar', pequeno: true, icone: 'anexo', acao: 'gal.nada' }), ui.botao({ icone: 'lixeira', pequeno: true, tipo: 'perigo', titulo: 'Excluir', acao: 'gal.nada', confirma: 'Excluir este lançamento?' }),
          ui.botao({ rotulo: 'Abrir modal', acao: 'gal.modal', id: 'gal-b-modal' }), ui.botao({ rotulo: 'Confirmar…', acao: 'gal.confirmar', id: 'gal-b-confirmar' }), ui.botao({ rotulo: 'Perguntar…', acao: 'gal.perguntar', id: 'gal-b-perguntar' }), ui.botao({ rotulo: 'Link para prazos', href: DX.rota('prazos'), icone: 'seta' })]),
      ]) }),
      ui.cartao({ titulo: 'Ícones', corpo: H`<div class="gal-icones">${NOMES_DE_ICONE.map((n) => H`<span>${ui.icone(n)}${n}</span>`)}</div>` }),
    ])}

    ${secao('indicadores', 'Indicadores e cartões', [
      ui.kpis([{ rotulo: 'Publicações hoje', valor: 23, progresso: [17, 23], sub: '17 distribuídas · faltam 6' }, { rotulo: 'Em atraso', valor: 3, tom: 'vermelho', realce: true }, { rotulo: 'Vencem em 48h', valor: 12, tom: 'laranja', sub: 'ver lista', href: DX.rota('prazos', { periodo: '48h' }) }, { rotulo: 'Resultado do mês', valor: 'R$ 62.946,56', tom: 'verde', realce: 'forte', sub: 'margem de 31,2%' }]),
      ui.kpis([{ rotulo: 'Clicável (ação)', valor: 19, acao: 'gal.aviso', sub: 'abre a lista' }, { rotulo: 'Sem valor', valor: '' }, { rotulo: 'Realce sem tom', valor: 86, realce: true }, { rotulo: 'Realce forte sem tom', valor: 'R$ 186.420', realce: 'forte', sub: '+14% vs. novembro', subTom: 'verde' }]),
      ui.grade(TONS.map((t) => ui.cartao({ tom: t, etiqueta: 'Alerta em ' + t, titulo: '2 clientes pediram para falar com você', sub: 'Ana C. Prado há 3h40 · Otávio B. Ramos há 1h05', corpo: ui.botao({ rotulo: 'Responder', pequeno: true, acao: 'gal.nada' }) })), { colunas: 3 }),
      ui.grade([
        ui.cartao({ titulo: 'Cartão com ações e rodapé', sub: 'Subtítulo do cartão', acoes: [ui.chip('1 aguardando', 'laranja'), ui.botao({ rotulo: 'Abrir', pequeno: true, acao: 'gal.nada' })], corpo: ui.fatos([{ rotulo: 'Fase atual', valor: 'Réplica', sub: 'desde 28/11' }, { rotulo: 'Pedido', valor: 'Revisão veicular' }, { rotulo: 'Cliente', valor: 'Ana C. Prado', sub: '552.640.118-20' }]), rodape: 'Rodapé com observação do cartão.' }),
        ui.cartao({ contorno: 'verde', titulo: 'Cartão só com contorno', corpo: ui.pilha([ui.lista([{ rotulo: 'Entradas previstas', valor: 'R$ 212.300', tom: 'verde' }, { rotulo: 'Saídas previstas', sub: 'folha, impostos e tráfego', valor: 'R$ 136.440', tom: 'vermelho' }, { rotulo: 'Em mora', chip: '2', chipTom: 'vermelho', valor: 'R$ 4.360' }, { rotulo: 'Saldo projetado', valor: 'R$ 75.860', forte: true }]), ui.nota('CPF não encontrado no Bitrix24: será criada uma pasta nova.', 'verde'), ui.nota('O boleto é emitido no Asaas; aqui fica só o registro.', 'laranja')]) }),
        ui.cartao({ titulo: 'Documentos para esta peça', acoes: ui.botao({ rotulo: 'Baixar todos em PDF', pequeno: true, acao: 'gal.nada' }), corpo: ui.lista(['Contestação do Banco X.pdf', 'Contrato juntado pela ré.pdf', 'Parecer contábil (pasta da parceira).pdf', 'Contrato original (pasta da parceira).pdf'].map((d) => ({ rotulo: d, valor: H`<a href="${DX.rota('galeria')}">Baixar PDF</a>` })), { linhas: true }), rodape: 'Lista com fios: DX.ui.lista(itens, { linhas: true }).' }),
      ], { colunas: 3 }),
      ui.grade([ui.ficha({ titulo: 'Ficha simples', texto: 'Texto da ficha', rodape: 'Rodapé · há 3 min' }), ui.ficha({ titulo: 'Ficha clicável', texto: 'abre com clique ou Enter', acao: 'gal.aviso', dados: { id: 7 } }), ui.ficha({ tom: 'laranja', titulo: 'Ficha com tom e link', texto: 'pediu para falar com humano', href: DX.rota('ia') }), ui.ficha({ tom: 'verde', titulo: 'Com ações', rodape: 'validada ontem 17:40', acoes: ui.botao({ rotulo: 'Ver', pequeno: true, acao: 'gal.nada' }) })], { colunas: 4 }),
    ])}

    ${secao('abas', 'Abas e pílulas', [
      ui.cartao({ titulo: 'Abas', acoes: ui.pilulas([{ id: 'hoje', rotulo: 'Hoje' }, { id: 'semana', rotulo: 'Semana', selo: 19 }, { id: 'mes', rotulo: 'Mês' }], q.periodo || 'hoje', 'gal.nada'), corpo: ui.pilha([
        ui.abas([{ id: 'resumo', rotulo: 'Resumo' }, { id: 'docs', rotulo: 'Documentos', selo: 24 }, { id: 'prazos', rotulo: 'Prazos', selo: 3, seloTom: 'vermelho' }, { id: 'historico', rotulo: 'Histórico', href: DX.rota('galeria', { aba: 'historico' }) }, { id: 'fin', rotulo: 'Financeiro', desabilitado: true }], q.aba || 'docs', 'gal.nada', { rotulo: 'Seções da pasta' }),
        ui.pilulas([{ id: 'todos', rotulo: 'Todos' }, { id: 'entradas', rotulo: 'Entradas', tom: 'verde' }, { id: 'saidas', rotulo: 'Saídas', tom: 'vermelho' }, { id: 'folha', rotulo: 'Folha' }, { id: 'acordos', rotulo: 'Acordos', tom: 'roxo' }], 'entradas', 'gal.nada'),
        H`<div style="max-width:260px">${ui.abas([{ id: 'resumo', rotulo: 'Resumo do caso' }, { id: 'pedido', rotulo: 'Pedido da parceira', selo: 20 }, { id: 'juizo', rotulo: 'Juízo e decisões', selo: 4 }, { id: 'pecas', rotulo: 'Peças do escritório' }], 'pedido', 'gal.nada', { vertical: true, rotulo: 'Pasta do cliente' })}</div>`,
      ]) }),
    ])}

    ${secao('formulario', 'Formulário', [
      ui.cartao({ titulo: 'Cadastro manual de caso', sub: 'Para clientes que não vieram de empresa parceira nem do tráfego pago.', corpo: H`<form data-f="gal.form" class="dx-pilha" id="gal-form">
        ${ui.campo({ rotulo: 'Tese', nome: 'tese', tipo: 'escolha', colunas: 4, valor: 'Trabalhista', opcoes: [{ valor: 'Trabalhista', rotulo: 'Trabalhista', sub: 'rescisão, horas extras, FGTS' }, { valor: 'Revisional', rotulo: 'Revisional bancária', sub: 'veículo, empréstimo, cartão' }, { valor: 'Defesa', rotulo: 'Defesa em execução', sub: 'busca e apreensão' }, { valor: 'Outra', rotulo: 'Outra', sub: 'descreva no campo de observação' }] })}
        ${ui.campos([
          { rotulo: 'Nome completo', nome: 'nome', obrigatorio: true, valor: 'Ana Carolina Prado' }, { rotulo: 'CPF', nome: 'cpf', valor: '552.640.118-20', ajuda: 'Só números ou com pontos.' }, { rotulo: 'WhatsApp', nome: 'fone', tipo: 'tel', dica: '(51) 99999-0000' },
          { rotulo: 'E-mail', nome: 'email', tipo: 'email', valor: 'ana.prado', erro: 'Informe um e-mail válido.' }, { rotulo: 'Valor da causa', nome: 'valor', tipo: 'dinheiro', valor: '48.900,00' }, { rotulo: 'Advogado responsável', nome: 'advogado', tipo: 'selecao', opcoes: [{ id: 905, nome: 'Dra. Beatriz Lopes' }, { id: 907, nome: 'Dra. Renata Moura' }, { id: 908, nome: 'Dr. André Melo' }] },
          { rotulo: 'Data do contrato', nome: 'contrato', tipo: 'data', valor: '2026-12-03' }, { rotulo: 'Hora da reunião', nome: 'hora', tipo: 'hora', valor: '14:00' }, { rotulo: 'Parcelas', nome: 'parcelas', tipo: 'numero', valor: 12, min: 1, max: 48 },
          { rotulo: 'Documentos já recebidos', nome: 'docs', tipo: 'varios', largo: true, valor: ['CTPS', 'Holerites'], opcoes: ['CTPS', 'Holerites', 'Termo de rescisão', 'Extrato do FGTS', 'Contrato de trabalho'] },
          { rotulo: 'Observação', nome: 'obs', tipo: 'area', largo: true, dica: 'O que o cliente contou no primeiro atendimento' },
          { rotulo: 'Campo desabilitado', nome: 'numero', valor: 'SOL-2026-0981', desabilitado: true }, { rotulo: 'Busca', nome: 'busca', tipo: 'busca', dica: 'Nome, CPF ou processo' }, { nome: 'origem', tipo: 'oculto', valor: 'manual' },
        ], { colunas: 3 })}
        ${ui.nota('CPF não encontrado no Bitrix24: será criada uma pasta nova para o cliente.', 'verde')}
        ${ui.campo({ rotulo: 'Cliente autorizou o contato por WhatsApp (LGPD)', nome: 'lgpd', tipo: 'caixa', valor: true, ajuda: 'O aceite fica registrado na pasta.' })}
        ${ui.fila([ui.botao({ rotulo: 'Limpar', acao: 'gal.nada' }), ui.botao({ rotulo: 'Salvar rascunho', enviar: true, semConferir: true, nome: 'modo', valor: 'rascunho' }), ui.botao({ rotulo: 'Cadastrar caso', tipo: 'primario', enviar: true, nome: 'modo', valor: 'final' })], { fim: true })}
      </form>` }),
    ])}

    ${secao('tabela', 'Tabela', [
      ui.cartao({ titulo: 'Prazos da equipe', sub: 'Cabeçalho fixo, linha clicável e rolagem própria', acoes: ui.botao({ rotulo: 'Exportar', icone: 'baixar', pequeno: true, acao: 'gal.nada' }), corpo: ui.tabela({ altura: 260, linha: (l) => ({ acao: 'gal.aviso', dados: { id: l.id }, tom: l.atrasado ? 'vermelho' : '' }), linhas: PRAZOS.concat(PRAZOS.map((p) => Object.assign({}, p, { id: p.id + 10, atrasado: p.id === 2 }))), colunas: [
        { rotulo: 'Prioridade', celula: (l) => ui.prioridade(l.p), largura: 96 }, { rotulo: 'Prazo', chave: 'prazo', forte: true }, { rotulo: 'Cliente / processo', chave: 'cliente', sub: 'proc' }, { rotulo: 'Responsável', celula: () => H`${ui.avatar('Dra. Beatriz Lopes', { tamanho: 'p' })} Beatriz` },
        { rotulo: 'Andamento', celula: (l) => ui.progresso(l.id % 6, 5, l.id % 2 ? 'azul' : 'verde') }, { rotulo: 'Prazo fatal', chave: 'fatal', alinhar: 'direita' }, { rotulo: '', celula: () => ui.botao({ rotulo: 'Abrir', pequeno: true, acao: 'gal.nada' }) },
      ] }) }),
      ui.grade([
        ui.cartao({ titulo: 'Tabela densa, com seções e totais', corpo: ui.tabela({ densa: true, colunas: ['Conta', { rotulo: 'Valor', alinhar: 'direita' }, { rotulo: '%', alinhar: 'direita' }], linhas: [{ secao: 'Receitas (entradas)' }, ['Pacotes mensais', 'R$ 168.240,00', '83,5%'], ['Honorários trabalhistas', 'R$ 24.600,00', '12,2%'], { celulas: ['Receita bruta', 'R$ 201.530,00', '100,0%'], forte: true }, { secao: '(−) Despesas', tom: 'vermelho' }, ['Folha de salários', valorDre(-78400), '38,9%'], ['Sem valor', '', null], { celulas: ['Resultado', 'R$ 62.946,56', '31,2%'], forte: true, tom: 'verde' }] }) }),
        ui.cartao({ titulo: 'Tabela vazia', corpo: ui.tabela({ colunas: ['Prazo', 'Cliente'], linhas: [], vazio: 'Nenhum prazo para hoje. Os prazos distribuídos pelo coordenador aparecem aqui.' }) }),
      ], { colunas: 2 }),
    ])}

    ${secao('estados', 'Estados', [
      ui.grade([
        ui.cartao({ titulo: 'Vazio', corpo: ui.vazio('Quando a parceira devolver um documento, ele aparece aqui para você dar ciência.', { titulo: 'Nenhum retorno das parceiras', acoes: ui.botao({ rotulo: 'Ver todas as pastas', pequeno: true, href: DX.rota('pastas') }) }) }),
        ui.cartao({ titulo: 'Não conectado', corpo: ui.pilha([ui.naoConectado('asaas', 'Os boletos são emitidos no Asaas à mão; registre aqui o pagamento quando cair.', { acoes: ui.botao({ rotulo: 'Registrar pagamento', pequeno: true, acao: 'gal.nada' }) }), ui.naoConectado('whatsapp')]) }),
        ui.cartao({ titulo: 'Carregando', corpo: ui.carregando(4) }),
        ui.cartao({ titulo: 'Erro', corpo: ui.erro('O Bitrix24 não respondeu em 30 segundos.', { acao: 'gal.aviso' }) }),
      ], { colunas: 2 }),
    ])}

    ${secao('tempo', 'Linha do tempo', [
      ui.grade([
        ui.cartao({ titulo: 'Histórico (linhas)', corpo: ui.linhaTempo([{ quando: '2026-12-03T13:42:00Z', titulo: 'Réplica protocolada', texto: 'Protocolo 5001234-12 anexado à pasta “Protocolos”.', quem: 'Dra. Beatriz Lopes' }, { quando: '2026-12-02T20:05:00Z', titulo: 'Peça validada pelo coordenador', texto: 'Mantida a prioridade P1.', quem: 'Carlos Mendes', tom: 'verde' }, { quando: '2026-11-28', titulo: 'Prazo distribuído', texto: 'Réplica · 15 dias úteis · fatal 04/12', tom: 'azul' }]) }),
        ui.cartao({ titulo: 'Etapas (pontos)', corpo: ui.linhaTempo([{ quando: '12/11', titulo: 'Contrato assinado', texto: 'Assinatura digital conferida', tom: 'verde' }, { quando: '18/11', titulo: 'Documentos completos', tom: 'verde' }, { quando: 'hoje', titulo: 'Pasta com a advogada', texto: 'Protocolo até 11/12', tom: 'azul' }, { titulo: 'Audiência inicial', texto: 'ainda sem data' }], { modo: 'pontos' }) }),
        ui.cartao({ titulo: 'Régua de cobrança automática (régua)', corpo: ui.linhaTempo([{ quando: 'D-3', texto: 'Lembrete por e-mail e no portal' }, { quando: 'D0', texto: 'Aviso de vencimento + link do boleto/Pix' }, { quando: 'D+3', texto: 'Alerta à coordenação para cobrança', tom: 'laranja' }, { quando: 'D+10', texto: 'Sugestão de suspensão de acesso (aprovação manual)', tom: 'vermelho' }], { modo: 'regua' }) }),
      ], { colunas: 3 }),
    ])}

    ${secao('conversa', 'Conversa', [
      ui.grade([
        ui.cartao({ titulo: 'IA Caroline · Ana C. Prado', acoes: ui.chip('aguardando humano', 'laranja'), corpo: ui.conversa([
          { de: 'cliente', texto: 'Oi, queria saber como está meu processo', quando: '2026-12-02T20:31:00Z' },
          { de: 'ia', quem: 'IA Caroline', texto: 'Olá, Ana! Sou a Caroline, assistente virtual da DEXSATA. Seu processo *5001234-12.2026.8.21.0001* está na fase de *réplica*: o banco apresentou a defesa e a Dra. Beatriz responde até 04/12.', quando: '2026-12-02T20:31:30Z' },
          { de: 'cliente', texto: 'Mas eu vou ter que ir na audiência?\nPosso falar com a advogada?', quando: '2026-12-03T12:02:00Z' },
          { de: 'sistema', texto: 'Cliente pediu atendimento humano · prazo de resposta: 4h úteis' },
          { de: 'humano', quem: 'Dra. Beatriz Lopes', texto: 'Ana, bom dia! Aqui é a Dra. Beatriz. Por enquanto não há audiência marcada; se houver, eu aviso com antecedência.', quando: '2026-12-03T15:42:00Z' },
          { de: 'cliente', texto: 'Obrigada, doutora!', quando: '2026-12-03T15:44:00Z' },
        ], { altura: 380 }) }),
        ui.cartao({ titulo: 'Conversa vazia', corpo: ui.conversa([]) }),
        ui.cartao({ titulo: 'Mensagem longa para ler de cima (abre no começo)', id: 'gal-comeco', corpo: ui.conversa([
          { de: 'ia', quem: 'IA Caroline', texto: 'Olá, Ana! Aqui é a Caroline, assistente virtual da DEXSATA Advocacia. A Revisa Mais Consultoria indicou o seu caso de revisão do contrato de financiamento do veículo para o nosso escritório. Para seguirmos, precisamos da sua anuência: responda *SIM* se concorda que a DEXSATA cuide do seu processo, ou *NÃO* se preferir não seguir. Os honorários e as condições estão no contrato que a parceira apresentou. Depois do seu SIM, a Dra. Beatriz Lopes recebe a pasta e confere os documentos em até 2 dias úteis. Se tiver qualquer dúvida, é só perguntar por aqui.' },
          { de: 'cliente', texto: 'SIM' },
        ], { altura: 150, comeco: true, rotulo: 'Mensagem 1 completa' }) }),
      ], { colunas: 2 }),
    ])}

    ${secao('quadro', 'Quadro', [
      ui.quadro([
        { titulo: 'Novo lead', selo: 42, cartoes: ['Carlos E. Souza', 'Tatiane M. Rocha', 'Rafael P. Nunes', 'Bianca T. Alves', 'Sérgio M. Pinto', 'Helena R. Faria', 'Igor S. Campos'].map((n, i) => lead(n, 'IA Fernanda iniciou conversa', 'Meta · Rescisão · há ' + (3 + i * 4) + ' min')) },
        { titulo: 'Contrato enviado', selo: 11, cartoes: [lead('Marcos A. Silva', 'sem assinatura há 24h', 'follow-up hoje 10h', 'vermelho'), lead('Paulo T. Ramos', 'enviado hoje 09:10', 'follow-up amanhã')] },
        { titulo: 'Em atraso', selo: 2, tom: 'vermelho', cartoes: [lead('Juliana A. Neves', 'pediu para falar com humano', 'há 2h', 'laranja')] },
        { titulo: 'Assinado', selo: 0, cartoes: [], vazio: 'Nenhum contrato assinado hoje.' },
      ], { altura: 330 }),
    ])}

    ${secao('graficos', 'Gráficos', [
      ui.grade([
        ui.cartao({ titulo: 'Colunas empilhadas', corpo: ui.colunas({ rotulos: ['Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'], empilhado: true, formato: 'dinheiro', destaque: 'ultimo', series: [{ nome: 'Pacote mensal', valores: mil([68, 74, 79, 83, 95, 105.5]) }, { nome: 'Honorários trabalhistas', valores: mil([18, 20, 24, 26, 31, 36.5]) }, { nome: 'Orçamentos e defesas', valores: mil([10, 11, 13, 14, 17, 22.2]) }] }) }),
        ui.cartao({ titulo: 'Colunas agrupadas', corpo: ui.colunas({ rotulos: ['Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov'], formato: 'dinheiro', destaque: 5, notas: [22, -6, 24, 28, 42, 50].map((v) => ({ texto: (v < 0 ? '−' : '+') + Math.abs(v) + ' mil', tom: v < 0 ? 'vermelho' : 'verde' })), series: [{ nome: 'Entradas', tom: 'azul', valores: mil([133, 136, 144, 150, 185, 208]) }, { nome: 'Saídas', tom: 'laranja', valores: mil([111, 142, 120, 122, 143, 158]) }] }) }),
        ui.cartao({ titulo: 'Colunas simples', corpo: ui.colunas({ rotulos: ['Sem 45', 'Sem 46', 'Sem 47', 'Sem 48', 'Sem 49'], series: [{ nome: 'Prazos cumpridos', tom: 'verde', valores: [38, 44, 41, 52, 48] }] }) }),
        ui.cartao({ titulo: 'Colunas com valores negativos', corpo: ui.colunas({ rotulos: ['Ago', 'Set', 'Out', 'Nov'], formato: 'dinheiro', series: [{ nome: 'Resultado', tom: 'marinho', valores: [28300, -6400, 41900, 62946.56] }] }) }),
        ui.cartao({ titulo: 'Barras', corpo: ui.pilha([ui.barras([{ rotulo: 'Indicações recebidas', valor: 142 }, { rotulo: 'Com anuência e contrato', valor: 128 }, { rotulo: 'Aceitos pelos advogados', valor: 119 }, { rotulo: 'Ações protocoladas', valor: 104 }], { degrade: true }), ui.barras([{ rotulo: 'Meta', valor: 78, tom: 'azul' }, { rotulo: 'Google', valor: 46, tom: 'verde' }, { rotulo: 'Indicação de cliente', valor: 12, tom: 'roxo', texto: '12 leads' }, { rotulo: 'Sem origem', valor: 0, tom: 'cinza' }], { total: 142 })]) }),
        ui.cartao({ titulo: 'Rosca, barra dividida e progresso', corpo: ui.pilha([
          ui.rosca([{ rotulo: 'Meta', valor: 78 }, { rotulo: 'Google', valor: 46 }, { rotulo: 'Indicação', valor: 12 }, { rotulo: 'Orgânico', valor: 6 }], { centro: '142', sub: 'leads' }),
          ui.barra([{ rotulo: 'Pendente', valor: 6, tom: 'cinza' }, { rotulo: 'Distribuído', valor: 21, tom: 'marinho' }, { rotulo: 'Audiência', valor: 9, tom: 'azul' }, { rotulo: 'Acordo', valor: 14, tom: 'verde' }, { rotulo: 'Instrução', valor: 7, tom: 'celeste' }, { rotulo: 'Sentenciado', valor: 8, tom: 'roxo' }, { rotulo: 'Recurso', valor: 4, tom: 'laranja' }, { rotulo: 'Execução', valor: 5, tom: 'terra' }, { rotulo: 'Arquivado', valor: 12, tom: 'prata' }]),
          H`<div class="dx-pilha" style="--dx-vao:8px">${TONS.map((t, i) => ui.progresso(i * 5 + 3, 28, t))}</div>`,
        ]) }),
      ], { colunas: 2 }),
    ])}`;

  DX.tela('galeria', { titulo: 'Galeria de componentes', menu: 'prazos', abrir: async (o) => { T.aberturas++; return telaGaleria(o); } });
  DX.tela('prazos', { titulo: 'Meus prazos', abrir: async () => telaPrazos() });
  DX.tela('publicacoes', { titulo: 'Publicações e distribuição', abrir: async () => telaPublicacoes() });
  DX.tela('funil', { titulo: 'Funil trabalhista', abrir: async () => telaFunil() });
  DX.tela('executiva', { titulo: 'Visão executiva', abrir: async () => telaExecutiva() });
  DX.tela('dre', { titulo: 'Receitas e despesas', abrir: async () => telaDre() });
  // as outras rotas do menu ganham uma tela mínima, para o menu inteiro abrir alguma coisa
  for (const [rota, titulo] of [['pastas', 'Pastas dos clientes'], ['indicacoes', 'Funil de indicações'], ['anuencias', 'Anuências e documentos'], ['cadastro', 'Cadastro manual'], ['followup', 'Agenda de follow-up'], ['trabalhista', 'Pasta trabalhista'], ['acordos', 'Acordos e repasses'], ['faturas', 'Faturas e cobrança'], ['ia', 'IA Caroline · WhatsApp'], ['simulacao', 'Simulação de conversa'], ['perfis', 'Perfis e permissões']]) {
    DX.tela(rota, { titulo, abrir: async () => H`${ui.cabecalho({ titulo })}${ui.cartao({ corpo: ui.vazio('Tela de apoio do roteiro: ' + titulo + '.') })}<p id="t-rota">${rota}</p>` });
  }
  // como a tela de verdade (telas/acervo.js), que nasceu acesa em "Meus prazos": agora que é item do menu, acende o próprio item
  // e quem não vê o item não abre a tela, mesmo vendo "Meus prazos"
  DX.tela('acervo', { titulo: 'Jurisprudências e modelos', menu: 'prazos', abrir: async () => H`${ui.cabecalho({ titulo: 'Jurisprudências e modelos' })}${ui.cartao({ corpo: ui.vazio('Tela de apoio do roteiro: Jurisprudências e modelos.') })}<p id="t-rota">acervo</p>` });

  /* ----- telas de apoio do roteiro ----- */
  DX.tela('t-args', { titulo: 'Argumentos', menu: 'pastas', abrir: async ({ args, q }) => H`<pre id="t-args">${JSON.stringify({ args, q })}</pre>` });
  DX.tela('t-erro', { titulo: 'Tela que falha', abrir: async () => { T.vezesErro++; if (T.vezesErro < 2) throw new Error('Falha simulada <b>uma</b> vez'); return H`<p id="t-ok">Agora abriu.</p>`; } });
  DX.tela('t-servidor', { titulo: 'Erro do servidor', abrir: async () => { const d = await DX.api('/api/falha'); return H`<p>${d.ok}</p>`; } });
  DX.tela('t-lenta', { titulo: 'Lenta', abrir: () => new Promise((ok) => { T.soltarLenta = () => ok(H`<p id="t-lenta">LENTA</p>`); }) });
  DX.tela('t-rapida', { titulo: 'Rápida', abrir: async () => H`<p id="t-rapida">RÁPIDA</p>` });
  DX.tela('t-rolagem', { titulo: 'Rolagem', abrir: async () => { T.vezesRolagem++; return H`<div id="t-alto" style="height:3000px">vez ${T.vezesRolagem} <button id="t-foco" class="dx-bt" data-a="gal.nada" style="margin-top:900px">Foco</button></div>`; } });
  DX.tela('t-defeito', { titulo: 'Defeito', abrir: async () => { const x = null; return x.campo; } });
  DX.tela('t-texto', { titulo: 'Texto cru', abrir: async () => '<b id="t-cru">texto cru</b>' });
  DX.tela('t-sem-menu', { titulo: 'Detalhe do prazo', menu: 'publicacoes', abrir: async () => H`<p id="t-sem-menu">detalhe</p>` });
  // quadro, tabela e conversa postos direto na tela (sem cartão em volta), entre dois blocos altos
  DX.tela('t-baixa', { titulo: 'Janela baixa', abrir: async () => H`
    <div style="height:420px">antes</div>
    ${ui.quadro([{ titulo: 'Novo lead', selo: 3, cartoes: ['Carlos E. Souza', 'Tatiane M. Rocha', 'Rafael P. Nunes'].map((nome) => ui.ficha({ titulo: nome, texto: 'IA Fernanda iniciou conversa' })) }, { titulo: 'Assinado', selo: 0, cartoes: [] }])}
    ${ui.tabela({ colunas: ['Cliente', 'Prazo'], linhas: [['Ana C. Prado', 'Réplica'], ['Luana T. Freitas', 'Petição inicial'], ['Maria A. Souza', 'Emenda à inicial']] })}
    ${ui.conversa([{ de: 'cliente', texto: 'Como está meu processo?' }, { de: 'ia', texto: 'Olá, Ana! Seu processo está na fase de réplica.' }, { de: 'humano', quem: 'Dra. Beatriz Lopes', texto: 'Bom dia! Qualquer novidade eu aviso.' }])}
    <div style="height:420px">depois</div>
    ${ui.cartao({ titulo: 'Tabela comprida', id: 't-comprida', corpo: ui.tabela({ altura: 160, colunas: ['Empresa', 'Variação'], linhas: Array.from({ length: 60 }, (x, i) => ['Empresa ' + (i + 1), ui.variacao(i % 2 ? 13 : -39)]) }) })}` });

  // página comprida com uma tabela de 70vh (o limite padrão de DX.ui.tabela) no meio: a foto da tela inteira tem de sair inteira
  // (com a tabela crescendo junto com a janela esticada, as 5 voltas da foto não alcançavam o fim da página)
  DX.tela('t-longa', { titulo: 'Página comprida', abrir: async () => H`
    ${ui.cabecalho({ titulo: 'Página comprida', sub: 'Tabela alta no meio e mais conteúdo depois dela.' })}
    <div style="height:500px">antes</div>
    ${ui.cartao({ titulo: 'Tabela alta', id: 't-longa-tabela', corpo: ui.tabela({ colunas: ['Cliente', 'Prazo'], linhas: Array.from({ length: 200 }, (x, i) => ['Cliente ' + (i + 1), 'Prazo ' + (i + 1)]) }) })}
    <div style="height:700px">depois</div>
    <p id="t-fim">fim da página</p>` });

  DX.acao('t.simples', (dados, el, ev) => { T.chamadas.push({ a: 'simples', dados, tag: el.tagName, tipo: ev.type }); });
  DX.acao('t.lenta', async (dados) => { T.chamadas.push({ a: 'lenta', dados }); await new Promise((r) => { T.soltarAcao = r; }); });
  DX.acao('t.falha', async () => { throw new Error('Não deu: <img src=x onerror=window.__xss=1>'); });
  DX.acao('t.falha-sinc', () => { throw new Error('Falha na hora.'); });
  DX.acao('t.linha', (dados) => { T.chamadas.push({ a: 'linha', dados }); });
  DX.acao('t.dentro', (dados) => { T.chamadas.push({ a: 'dentro', dados }); });
  DX.acao('t.select', (dados) => { T.chamadas.push({ a: 'select', dados }); });
  DX.acao('t.arquivo', async (dados) => {
    T.arquivo = undefined; T.arquivoErro = '';
    try { T.arquivo = await DX.arquivo({ aceitar: dados.aceitar, maxMB: Number(dados.max) }); } catch (e) { T.arquivoErro = e.message; throw e; }
  });
  DX.acao('t.modal', () => {
    T.modalFechou = 0;
    DX.modal('Checklist de protocolo', H`<p>Confira antes de protocolar.</p><input id="m-a" class="dx-entrada" aria-label="Primeiro"><input id="m-b" class="dx-entrada" aria-label="Segundo"><div class="dx-modal-pe"><button id="m-c" type="button" class="dx-bt">Cancelar</button><button id="m-d" type="button" class="dx-bt p">Registrar</button></div>`, { aoFechar: () => { T.modalFechou++; } });
  });
  DX.form('t.form', async (campos) => { T.chamadas.push({ a: 'form', campos }); await new Promise((r) => { T.soltarForm = r; }); });
  DX.form('t.form-falha', async () => { throw new Error('Formulário recusado pelo servidor.'); });
  DX.tela('t-acoes', { titulo: 'Ações', abrir: async () => H`
    <div class="dx-fila">
      <button id="b-simples" type="button" class="dx-bt" data-a="t.simples" data-id="12" data-caso-id="55">Simples</button>
      <button id="b-lenta" type="button" class="dx-bt p" data-a="t.lenta" data-id="7">Lenta</button>
      <button id="b-falha" type="button" class="dx-bt" data-a="t.falha">Falha</button>
      <button id="b-falha-sinc" type="button" class="dx-bt" data-a="t.falha-sinc">Falha na hora</button>
      <button id="b-sem" type="button" class="dx-bt" data-a="t.nao-existe">Sem registro</button>
      <button id="b-confirma" type="button" class="dx-bt perigo" data-a="t.simples" data-id="99" data-confirma="Cancelar este prazo?" data-perigo="1">Com confirmação</button>
      <button id="b-arquivo" type="button" class="dx-bt" data-a="t.arquivo" data-aceitar=".pdf" data-max="1">Arquivo</button>
      <button id="b-modal" type="button" class="dx-bt" data-a="t.modal">Abrir modal</button>
      <span id="b-span" role="button" tabindex="0" data-a="t.simples" data-id="span">Elemento que não é botão</span>
      <select id="s-periodo" class="dx-entrada" style="width:auto" data-a="t.select" data-origem="filtro" aria-label="Período"><option value="hoje">Hoje</option><option value="semana">Semana</option></select>
      <label><input id="c-urgente" type="checkbox" data-a="t.select"> Só urgentes</label>
    </div>
    ${ui.tabela({ colunas: [{ rotulo: 'Cliente', chave: 'c' }, { rotulo: 'Ações', celula: (l) => H`<button type="button" class="dx-bt pq t-dentro" data-a="t.dentro" data-id="${l.id}">Dentro</button> <a class="t-link" href="#t-acoes">link</a>` }], linhas: [{ id: 1, c: 'Ana C. Prado' }, { id: 2, c: 'Luana T. Freitas' }], linha: (l) => ({ acao: 't.linha', dados: { id: l.id, casoId: 500 + l.id } }) })}
    <form id="f1" data-f="t.form">
      <input name="nome" value="  Ana C. Prado  " aria-label="Nome">
      <input type="checkbox" name="urgente" checked aria-label="Urgente"><input type="checkbox" name="aceite" aria-label="Aceite">
      <input type="checkbox" name="teses" value="trabalhista" data-varios checked aria-label="t1"><input type="checkbox" name="teses" value="revisional" data-varios aria-label="t2"><input type="checkbox" name="teses" value="defesa" data-varios checked aria-label="t3">
      <input type="checkbox" name="unica" value="a" data-varios checked aria-label="u">
      <input type="radio" name="pri" value="P1" aria-label="P1"><input type="radio" name="pri" value="P2" checked aria-label="P2"><input type="radio" name="semradio" value="x" aria-label="x">
      <select name="adv" aria-label="Advogado"><option value="905" selected>Beatriz</option><option value="907">Renata</option></select>
      <select name="multi" multiple aria-label="Vários"><option value="a" selected>a</option><option value="b">b</option><option value="c" selected>c</option></select>
      <input type="number" name="valor" value="1500.50" step="any" aria-label="Valor"><textarea name="obs" aria-label="Obs">  texto com espaços  </textarea>
      <input type="hidden" name="id" value="55"><input name="tel" value="1" aria-label="Tel 1"><input name="tel" value=" 2 " aria-label="Tel 2">
      <input name="desligado" value="x" disabled aria-label="Desligado"><input type="file" name="anexo" aria-label="Anexo">
      <button id="f1-b" class="dx-bt p" type="submit" name="modo" value="rascunho">Salvar</button><button id="f1-c" class="dx-bt" type="submit" name="modo" value="final">Concluir</button>
    </form>
    <form id="f2"><input name="x" value="1" aria-label="x"><button id="f2-b" class="dx-bt">Enviar sem data-f</button></form>
    <form id="f3" data-f="t.form-falha"><button id="f3-b" class="dx-bt">Formulário que falha</button></form>
    <form id="f4" data-f="t.nao-existe"><button id="f4-b" class="dx-bt">Formulário sem registro</button></form>` });

  DX.form('t.conferido', async (campos) => { T.chamadas.push({ a: 'conferido', campos }); });
  DX.tela('t-form', { titulo: 'Conferência de formulário', abrir: async () => H`
    ${ui.cartao({ titulo: 'Novo acordo trabalhista', sub: 'Formulário de apoio do roteiro: a casca confere os campos antes de entregar.', corpo: H`<form id="f5" data-f="t.conferido" class="dx-pilha">
      ${ui.campos([
        { rotulo: 'Nome do cliente', nome: 'nome', obrigatorio: true }, { rotulo: 'E-mail', nome: 'email', tipo: 'email' }, { rotulo: 'Parcelas', nome: 'parcelas', tipo: 'numero', min: 1, max: 48 },
        { rotulo: 'Valor do acordo', nome: 'valor', tipo: 'dinheiro', min: 100, max: 500000 }, { rotulo: 'Primeiro vencimento', nome: 'data', tipo: 'data', max: '2026-12-10' }, { rotulo: 'Advogada responsável', nome: 'adv', tipo: 'selecao', obrigatorio: true, opcoes: [{ id: 905, nome: 'Dra. Beatriz Lopes' }, { id: 907, nome: 'Dra. Renata Moura' }] },
        { rotulo: 'Tese', nome: 'tese', tipo: 'escolha', obrigatorio: true, opcoes: ['Trabalhista', 'Revisional bancária', 'Defesa de empresa'], largo: true },
        { rotulo: 'Documentos recebidos', nome: 'docs', tipo: 'varios', obrigatorio: true, opcoes: ['CTPS', 'Holerites', 'Termo de rescisão'], largo: true },
        { rotulo: 'Motivo do acordo', nome: 'motivo', tipo: 'area', min: 10, largo: true },
      ], { colunas: 3 })}
      ${ui.campo({ rotulo: 'Cliente leu e aceitou as condições', nome: 'aceite', tipo: 'caixa', obrigatorio: true })}
      <div hidden>${ui.campo({ rotulo: 'Parte que a tela escondeu', nome: 'escondido', obrigatorio: true })}</div>
      <label class="dx-rotulo">Código da pasta: <input id="f5-solto" class="dx-entrada" name="codigo" required></label>
      ${ui.fila([ui.botao({ rotulo: 'Salvar rascunho', enviar: true, semConferir: true, nome: 'modo', valor: 'rascunho', id: 'f5-r' }), ui.botao({ rotulo: 'Registrar acordo', tipo: 'primario', enviar: true, nome: 'modo', valor: 'final', id: 'f5-b' })], { fim: true })}
    </form>` })}
    <form id="f6" data-f="t.conferido" novalidate><input name="x" required aria-label="x"><button id="f6-b" class="dx-bt">Formulário que a tela confere sozinha</button></form>
    <form id="f7" data-f="t.conferido" class="dx-fila"><input id="f7-p" class="dx-entrada" style="width:260px" name="protocolo" required minlength="5" aria-label="Número do protocolo"><button id="f7-b" class="dx-bt p">Dar baixa</button></form>` });

  const MAUS = window.__maus || [];
  const blocoMau = (m, i) => H`<section class="x-bloco" data-i="${i}">
    <p class="x-texto">${m}</p>
    <a class="x-link" href="${m}" title="${m}" data-x="${m}">link ${i}</a>
    <a class="x-link2" href='${m}' title='${m}'>aspas simples</a>
    <span class="x-src" src="${m}" action="${m}" formaction="${m}"></span>
    <input class="x-input" value="${m}" placeholder="${m}" aria-label="x">
    <textarea class="x-area" aria-label="x">${m}</textarea>
    <div class="x-solto" ${m}></div>
    <span class="x-dica" tabindex="0" data-dica="${m}">dica</span>
    ${ui.cabecalho({ sobre: m, titulo: m, sub: m, chips: ui.chip(m), trilha: [{ rotulo: m, href: m }, { rotulo: m }] })}
    ${ui.kpis([{ rotulo: m, valor: m, sub: m, href: m }, { rotulo: m, valor: m, acao: 't.simples', dados: { x: m } }])}
    ${ui.cartao({ etiqueta: m, titulo: m, sub: m, corpo: H`<p>${m}</p>`, rodape: m, id: 'x-cartao-' + i })}
    ${ui.ficha({ titulo: m, texto: m, rodape: m, acao: 't.simples', dados: { x: m } })}${ui.ficha({ titulo: m, href: m })}${ui.ficha({ titulo: m, href: m, acoes: ui.botao({ rotulo: m, href: m }) })}
    ${ui.lista([{ rotulo: m, sub: m, valor: m, chip: m }])}${ui.lista([{ rotulo: m, valor: m }], { linhas: true })}${ui.fatos([{ rotulo: m, valor: m, sub: m }])}${ui.nota(m)}
    ${ui.chip(m, 'azul')}${ui.chip(m, m)}${ui.prioridade(m)}${ui.avatar(m)}${ui.icone(m)}
    ${ui.abas([{ id: m, rotulo: m, selo: m }, { id: 'b', rotulo: m, href: m }], m, m)}${ui.pilulas([{ id: m, rotulo: m, tom: m }], '', 't.simples')}
    ${ui.tabela({ colunas: [{ rotulo: m, chave: 'a', sub: 'b', largura: m }, m], linhas: [{ a: m, b: m }, [m, m], { secao: m }, { celulas: [m, m], tom: m }], linha: () => ({ acao: 't.simples', dados: { x: m } }) })}
    ${ui.tabela({ colunas: [m], linhas: [], vazio: m })}
    ${ui.vazio(m, { titulo: m, icone: m })}${ui.naoConectado(m, m)}${ui.erro(m, { titulo: m })}
    ${ui.linhaTempo([{ quando: m, titulo: m, texto: m, quem: m, tom: m }])}${ui.linhaTempo([{ quando: m, titulo: m }], { modo: 'pontos' })}${ui.linhaTempo([{ quando: m, texto: m, tom: m }], { modo: 'regua' })}
    ${ui.conversa([{ de: 'cliente', texto: m, quando: m, quem: m }, { de: 'ia', texto: '*' + m + '*' }, { de: 'sistema', texto: m }, { de: m, texto: m }], { rotulo: m })}
    ${ui.quadro([{ titulo: m, selo: m, tom: m, cartoes: [ui.ficha({ titulo: m })] }, { titulo: m, cartoes: [], vazio: m }])}
    ${ui.colunas({ rotulos: [m, 'B'], series: [{ nome: m, tom: m, valores: [1, 2] }, { nome: 'S2', valores: [2, 1] }], notas: [m, { texto: m, tom: m }], formato: () => m, descricao: m })}
    ${ui.colunas({ rotulos: [m], series: [{ nome: m, valores: [3] }], empilhado: true })}
    ${ui.barras([{ rotulo: m, valor: 3, texto: m, tom: m }])}${ui.rosca([{ rotulo: m, valor: 3, texto: m }], { centro: m, sub: m })}${ui.barra([{ rotulo: m, valor: 3, texto: m }])}
    ${ui.progresso(1, 2, m, { rotulo: m })}${ui.mini([1, 2], m)}
    ${ui.campos([{ rotulo: m, nome: 'c' + i, valor: m, ajuda: m, erro: m, dica: m }, { rotulo: m, nome: 'd' + i, tipo: 'selecao', opcoes: [m, { valor: m + '2', rotulo: m }], valor: m, vazio: m },
      { rotulo: m, nome: 'e' + i, tipo: 'escolha', opcoes: [{ valor: m, rotulo: m, sub: m }], valor: m }, { rotulo: m, nome: 'f' + i, tipo: 'area', valor: m }, { rotulo: m, nome: 'g' + i, tipo: 'caixa', valor: true },
      { rotulo: m, nome: 'h' + i, tipo: 'varios', opcoes: [m], valor: [m] }, { rotulo: m, nome: m, tipo: m, valor: m, atributos: { title: m, 'data-y': m } }, { nome: 'o' + i, tipo: 'oculto', valor: m }, { rotulo: m, nome: 'p' + i, tipo: 'dinheiro', valor: m }])}
    ${ui.botao({ rotulo: m, acao: 't.simples', dados: { x: m }, titulo: m, id: 'x-bta-' + i })}${ui.botao({ rotulo: m, href: m })}${ui.botao({ rotulo: m, acao: 't.simples', confirma: m, nome: m, valor: m, id: 'x-bt-' + i })}
  </section>`;
  DX.tela('t-maus', { titulo: 'Textos maliciosos', abrir: async () => H`${MAUS.map(blocoMau)}` });
}

/* ───────────── Servidor de arquivos do teste ───────────── */

// A mesma CSP do servidor do CRM (ARQUITETURA.md, seção 2): moldura só por endereço exato, nunca curinga.
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors https://dexsata.bitrix24.com.br https://vibecode.bitrix24.com";
const SEGURANCA = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': CSP };
const ESTATICOS = { '/base.css': 'text/css; charset=utf-8', '/base.js': 'text/javascript; charset=utf-8', '/icone.svg': 'image/svg+xml' };
const apiNoServidor = [];

function criarServidor() {
  return http.createServer((req, res) => {
    const caminho = new URL(req.url, 'http://local').pathname;
    const enviar = (status, tipo, corpo) => { res.writeHead(status, Object.assign({ 'Content-Type': tipo }, SEGURANCA)); res.end(corpo); };
    try {
      if (caminho === '/') {
        const html = fs.readFileSync(path.join(PUBLICO, 'index.html'), 'utf8');
        return enviar(200, 'text/html; charset=utf-8', html.replace('<!--TELAS-->', '<script src="/telas/roteiro.js"></script>'));
      }
      if (ESTATICOS[caminho]) return enviar(200, ESTATICOS[caminho], fs.readFileSync(path.join(PUBLICO, caminho.slice(1))));
      if (caminho === '/telas/roteiro.js') return enviar(200, 'text/javascript; charset=utf-8', `window.__maus = ${JSON.stringify(MAUS)};\n(${telasDoRoteiro.toString()})();\n`);
      if (caminho.startsWith('/api/')) apiNoServidor.push(caminho);          // a simulação do navegador deixou passar: é falha do roteiro
      return enviar(404, 'application/json; charset=utf-8', '{"erro":"Endereço não encontrado."}');
    } catch (e) {
      return enviar(500, 'text/plain; charset=utf-8', String(e && e.message));
    }
  });
}
function escutar(servidor, portas) {
  return new Promise((ok, falha) => {
    const tentar = (i) => {
      if (i >= portas.length) return falha(new Error(`Nenhuma porta livre entre ${portas.join(', ')}.`));
      servidor.once('error', () => tentar(i + 1));
      // A porta vem do próprio servidor: quando a primeira está ocupada, o retorno da tentativa que falhou também é chamado
      // ao escutar na seguinte, e devolver portas[i] mandava as páginas para o servidor de outro roteiro rodando ao mesmo tempo.
      servidor.listen(portas[i], '127.0.0.1', () => { servidor.removeAllListeners('error'); ok(servidor.address().port); });
    };
    tentar(0);
  });
}

/* ───────────── /api simulada ───────────── */

const PDF_DE_TESTE = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n', 'latin1');

// Mesma conta do servidor de verdade (crm/server.js): só a diretoria muda de modo; persona e "ver como" não se somam.
function euDe(estado, cab) {
  const real = estado.perfil, diretor = real === 'diretor';
  const u = { id: PESSOAS[real].id, nome: PESSOAS[real].nome, admin: !!estado.admin, perfil: real, demo: false, como: false, persona: '' };
  const personas = R.INTERNOS.map((p) => ({ id: PESSOAS[p].id, nome: PESSOAS[p].nome, perfil: p, perfilNome: R.PERFIS[p] })).concat([{ id: '907', nome: 'Dra. Renata Moura', perfil: 'advogado', perfilNome: R.PERFIS.advogado }]);
  if (diretor && !estado.semDemo && cab['x-dx-demo'] === '1') {
    u.demo = true;
    const p = personas.find((x) => x.id === cab['x-dx-persona']);
    if (p) Object.assign(u, { id: p.id, nome: p.nome, admin: false, perfil: p.perfil, persona: p.id });
  }
  const como = cab['x-dx-como'] || '';
  if (diretor && !u.persona && como !== real && R.INTERNOS.includes(como)) { u.perfil = como; u.como = true; }
  return Object.assign({
    versao: '0.2.0', id: u.id, nome: u.nome, admin: u.admin, perfil: u.perfil, perfilNome: R.PERFIS[u.perfil], perfilReal: real,
    niveis: Object.fromEntries(Object.keys(R.MODULOS).map((m) => [m, R.nivel(u.perfil, m)])),
    gestao: diretor || !!estado.admin, podeDemo: diretor && !estado.semDemo, demo: u.demo, como: u.como, persona: u.persona,
    personas: u.demo ? personas : [], perfis: R.INTERNOS.map((p) => ({ id: p, nome: R.PERFIS[p] })),
    inicio: INICIO[u.perfil], vazio: !!estado.vazio && !u.demo,
    conexoes: { bitrix: true, whatsapp: false, asaas: false, diarios: false, agenda: false, ia: false },
  }, estado.euExtra);
}

async function simularApi(page, estado) {
  await page.route('**/api/**', async (rota) => {
    const req = rota.request(), u = new URL(req.url()), cab = req.headers();
    const pedido = { metodo: req.method(), caminho: u.pathname, consulta: u.search, cab, corpo: req.postData() };
    estado.pedidos.push(pedido);
    const json = (status, corpo, extra) => rota.fulfill({ status, headers: Object.assign({ 'content-type': 'application/json; charset=utf-8' }, extra), body: JSON.stringify(corpo) });
    try {
      const especial = estado.respostas[u.pathname];
      if (especial) {
        const r = await especial(pedido);
        if (r === 'abortar') return await rota.abort('failed');
        if (r === 'pendurar') return undefined;                              // nunca responde (teste do tempo limite)
        if (r && r.bruto) return await rota.fulfill(r.bruto);
        if (r) return await json(r.status || 200, r.corpo === undefined ? {} : r.corpo, r.cabecalhos);
      }
      if (u.pathname === '/api/eu') return await json(200, euDe(estado, cab));
      if (u.pathname === '/api/selos') return await json(200, estado.selos);
      if (u.pathname === '/api/demo/restaurar' && req.method() === 'POST') { estado.restauracoes++; return await json(200, { ok: true }); }
      if (u.pathname === '/api/eco') return await json(200, { ok: true, metodo: req.method(), corpo: req.postData() ? JSON.parse(req.postData()) : null });
      if (u.pathname === '/api/arquivo') {
        if (u.searchParams.get('id') === '404') return await json(404, { erro: 'Arquivo não encontrado.' });
        return await rota.fulfill({ status: 200, headers: { 'content-type': 'application/pdf', 'content-disposition': "attachment; filename=\"peticao.pdf\"; filename*=UTF-8''Peti%C3%A7%C3%A3o%20inicial.pdf" }, body: PDF_DE_TESTE });
      }
      return await json(404, { erro: 'Endereço não encontrado.' });
    } catch (e) {
      if (!/closed|disposed|handled/i.test(String(e && e.message))) throw e;   // a página fechou no meio do pedido
      return undefined;
    }
  });
}

/* ───────────── Apoio do roteiro ───────────── */

let total = 0, falhas = 0, secaoAtual = '';
const imagens = [];
function confere(condicao, nome, detalhe) {
  total++;
  if (condicao) return true;
  falhas++;
  const extra = detalhe === undefined ? '' : '\n          ' + (typeof detalhe === 'string' ? detalhe : JSON.stringify(detalhe)).slice(0, 1500);
  console.log(`FALHOU  ${secaoAtual} › ${nome}${extra}`);
  return false;
}
const ordenado = (v) => (Array.isArray(v) ? v.map(ordenado) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordenado(v[k])])) : v);
function igual(obtido, esperado, nome) {
  const a = JSON.stringify(ordenado(obtido)), b = JSON.stringify(ordenado(esperado));
  return confere(a === b, nome, a === b ? undefined : `esperado ${b}\n          obtido   ${a}`);
}

let navegador = null, BASE = '';
const pronto = (page) => page.waitForFunction(() => document.body && document.body.dataset.pronto === '1', null, { timeout: 15000 });
const quadros = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
// Navega por dentro (DX.ir) e espera a tela nova terminar: só o "pronto" não basta, porque o hashchange chega depois.
async function ir(page, hash) {
  await page.evaluate((h) => { DX.ir(h); }, hash);
  await page.waitForFunction((h) => {
    const a = DX.atual(), alvo = decodeURIComponent(h.replace(/^#/, '').split('?')[0]).replace(/\/+$/, '');
    return a && [a.nome].concat(a.args).join('/') === alvo && document.body.dataset.pronto === '1';
  }, hash, { timeout: 15000 });
}
async function sessao(op = {}) {
  const estado = { perfil: op.perfil || 'diretor', admin: !!op.admin, vazio: !!op.vazio, semDemo: !!op.semDemo, selos: { prazos: 6, publicacoes: 6, followup: 5 }, euExtra: op.euExtra || {}, respostas: op.respostas || {}, pedidos: [], restauracoes: 0 };
  const contexto = await navegador.newContext({ viewport: { width: op.largura || 1500, height: op.altura || 900 }, locale: op.idioma || 'pt-BR', timezoneId: op.fuso || 'America/Sao_Paulo', acceptDownloads: true });
  const page = await contexto.newPage();
  const s = { page, estado, contexto, erros: [], dialogos: [], tolerados: [] };
  page.on('console', (m) => { if (m.type() === 'error') s.erros.push(m.text()); });
  page.on('pageerror', (e) => s.erros.push('erro não tratado: ' + e.message));
  page.on('dialog', (d) => { s.dialogos.push(d.message()); d.dismiss().catch(() => {}); });
  await simularApi(page, estado);
  if (op.relogio) await page.clock.install();
  if (op.abrir !== false) {
    await page.goto(BASE + '/' + (op.consulta || '') + (op.hash || ''));
    if (op.esperar !== false) await pronto(page);
  }
  return s;
}
async function encerrar(s) {
  const inesperados = s.erros.filter((e) => !s.tolerados.some((r) => r.test(e)));
  confere(inesperados.length === 0, 'console sem mensagem de erro', inesperados);
  confere(s.dialogos.length === 0, 'nenhum diálogo nativo (alert/confirm/prompt)', s.dialogos);
  // quem rola são o menu e a área da tela; nada pode esticar o documento (nem texto invisível posicionado, que não aparece em imagem)
  const sobra = await s.page.evaluate(() => [document.documentElement.scrollWidth - window.innerWidth, document.documentElement.scrollHeight - window.innerHeight]).catch(() => null);
  if (sobra) igual(sobra.map((v) => Math.max(0, v)), [0, 0], 'o documento não passa da janela, nem para o lado nem para baixo');
  await s.contexto.close();
}
async function secao(nome, fn, op) {
  if (SO && !nome.includes(SO)) return;
  secaoAtual = nome;
  const antes = falhas, inicio = Date.now();
  let s = null;
  try {
    s = op === false ? null : await sessao(op);
    await fn(s);
  } catch (e) {
    confere(false, 'a seção terminou sem exceção', String((e && e.stack) || e).split('\n').slice(0, 6).join('\n          '));
  }
  if (s) { try { await encerrar(s); } catch (e) { confere(false, 'encerrar a sessão', String(e && e.message)); } }
  console.log(`${falhas === antes ? 'ok     ' : 'FALHOU '} ${nome} (${((Date.now() - inicio) / 1000).toFixed(1)}s)`);
}
const pedidosDe = (s, caminho, metodo) => s.estado.pedidos.filter((p) => p.caminho === caminho && (!metodo || p.metodo === metodo));
const ultimo = (lista) => lista[lista.length - 1];
const menuDaTela = (page) => page.evaluate(() => Array.from(document.querySelectorAll('#menu .dx-mgrupo')).filter((g) => !g.hidden).map((g) => [
  g.querySelector('.dx-mgrupo-t').textContent, Array.from(g.querySelectorAll('.dx-mi')).filter((a) => !a.hidden).map((a) => ({ rota: a.dataset.m, rotulo: a.querySelector('.dx-mi-t').textContent, href: a.getAttribute('href') })),
]));
const avisos = (page) => page.evaluate(() => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).map((a) => ({ texto: a.querySelector('span').textContent, erro: a.classList.contains('erro') })));
// a faixa do topo como a pessoa a vê: null quando escondida
const faixaDe = (page) => page.evaluate(() => {
  const f = document.getElementById('dx-faixa');
  if (!f || f.hidden) return null;
  const resto = f.querySelector('.dx-faixa-t > span');
  return { classe: f.className, titulo: f.querySelector('strong').textContent, texto: resto ? resto.textContent : '', botoes: Array.from(f.querySelectorAll('button')).map((b) => b.textContent) };
});
const limparAvisos = (page) => page.evaluate(() => { for (const a of document.querySelectorAll('#dx-avisos .dx-aviso')) a.remove(); });

// Imagem da tela inteira: como quem rola é o <main>, a janela cresce até caber tudo.
async function foto(page, nome, op = {}) {
  const largura = op.largura || page.viewportSize().width, altura = op.altura || 900;
  await page.setViewportSize({ width: largura, height: altura });
  if (op.inteira !== false) {
    await quadros(page);
    const sobra = await page.evaluate(() => { const m = document.getElementById('tela'); return m ? m.scrollHeight - m.clientHeight : 0; });
    if (sobra > 0) await page.setViewportSize({ width: largura, height: Math.min(altura + sobra + 2, 12000) });
  }
  await quadros(page);
  const arquivo = path.join(SAIDA, nome + '.png');
  if (op.seletor) await page.locator(op.seletor).first().screenshot({ path: arquivo, animations: 'disabled' });
  else await page.screenshot({ path: arquivo, animations: 'disabled' });
  imagens.push(arquivo);
  return arquivo;
}
// Nada pode passar da borda direita da área da tela, nem a página ganhar rolagem horizontal.
const medidas = (page) => page.evaluate(() => {
  const m = document.getElementById('tela'), borda = m.getBoundingClientRect().right;
  const vazam = [];
  for (const e of m.querySelectorAll('.dx-cartao, .dx-kpi, .dx-cab, .dx-quadro, .dx-kpis, .dx-grade, .dx-duas, .dx-ficha, .dx-bt, .dx-campo')) {
    const r = e.getBoundingClientRect();
    if (r.width && r.right > borda + 0.5 && !e.closest('.dx-tabela-rol, .dx-quadro')) vazam.push(e.className + ' ' + Math.round(r.right - borda));
  }
  const cortados = Array.from(m.querySelectorAll('.dx-kpi-v, .dx-cab h1, .dx-cartao h2, .dx-bt')).filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className + ': ' + e.textContent.trim().slice(0, 30));
  // onde a rolagem da tela deveria acabar: no fim do último bloco, mais o respiro de baixo (ou na altura da área, se o conteúdo for curto)
  const ultimo = m.lastElementChild, fim = ultimo.getBoundingClientRect().bottom - m.getBoundingClientRect().top + m.scrollTop + parseFloat(getComputedStyle(m).paddingBottom);
  return { menu: Math.round(document.getElementById('menu').getBoundingClientRect().width), area: Math.round(m.getBoundingClientRect().width), rolagemDaTela: m.scrollWidth - m.clientWidth, rolagemDaPagina: document.documentElement.scrollWidth - window.innerWidth, paginaParaBaixo: Math.max(0, document.documentElement.scrollHeight - window.innerHeight), vazioNoFim: Math.max(0, Math.round(m.scrollHeight - Math.max(fim, m.clientHeight) - 2)), vazam, cortados };
});
// Bloco com rolagem própria (quadro, tabela, conversa) fica com a altura do conteúdo, até o limite dele: menor que isso é ter sido espremido.
const espremidos = (page) => page.evaluate(() => Array.from(document.querySelectorAll('#tela .dx-quadro, #tela .dx-tabela-rol, #tela .dx-conversa')).filter((e) => {
  if (!e.getClientRects().length) return false;
  const limite = parseFloat(getComputedStyle(e).maxHeight);
  return e.clientHeight + 3 < Math.min(e.scrollHeight, Number.isFinite(limite) ? limite - 2 : Infinity);
}).map((e) => `${e.className}: ${e.clientHeight} de ${e.scrollHeight}`));

/* ───────────── As seções ───────────── */

async function rodar() {
  fs.mkdirSync(SAIDA, { recursive: true });
  const servidor = criarServidor();
  const porta = await escutar(servidor, PORTAS);
  BASE = `http://127.0.0.1:${porta}`;
  // Numa máquina sem idioma configurado (LANG vazio) o navegador não consegue sugerir nome de arquivo com acento e cai em "download".
  // E quem desenha <input type="date"> é o idioma do navegador, não o da página: com pt_BR as imagens saem em dd/mm/aaaa, como no escritório.
  const ambiente = Object.assign({}, process.env, { LANGUAGE: 'pt_BR' });
  if (!/utf-?8/i.test(process.env.LC_ALL || process.env.LC_CTYPE || process.env.LANG || '')) ambiente.LC_ALL = 'C.UTF-8';
  navegador = await chromium.launch({ args: ['--no-proxy-server', '--lang=pt-BR'], env: ambiente });
  console.log(`Base em ${BASE} · imagens em ${SAIDA}`);

  try {
    await secao('arquivos da base', async () => {
      const html = fs.readFileSync(path.join(PUBLICO, 'index.html'), 'utf8');
      const js = fs.readFileSync(path.join(PUBLICO, 'base.js'), 'utf8'), css = fs.readFileSync(path.join(PUBLICO, 'base.css'), 'utf8');
      confere(/<html lang="pt-BR">/.test(html), 'index.html em pt-BR');
      confere(/<meta name="viewport"/.test(html) && /<title>CRM DEXSATA<\/title>/.test(html) && /rel="icon" href="\/icone\.svg"/.test(html), 'index.html com viewport, título e ícone');
      confere(/<script src="\/base\.js"><\/script>\s*<!--TELAS-->/.test(html), 'base.js sem defer e o marcador <!--TELAS--> logo depois');
      confere(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html) && !/<style/i.test(html) && !/\son[a-z]+\s*=/i.test(html) && !/\sstyle\s*=/i.test(html), 'index.html sem script, estilo ou evento embutido');
      confere(!/\beval\s*\(|new\s+Function\b|document\.write|insertAdjacentHTML|outerHTML\s*=/.test(js), 'base.js sem eval, new Function, document.write, insertAdjacentHTML');
      igual((js.match(/\.innerHTML\b/g) || []).length, 1, 'um único innerHTML em base.js (o de DX.montar)');
      confere(!/\b(alert|confirm|prompt)\s*\(/.test(js.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')), 'base.js não chama alert, confirm nem prompt');
      const externos = (t) => (t.match(/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"')]*/gi) || []).filter((x) => !/w3\.org|exemplo\.com/.test(x));
      igual(externos(css), [], 'base.css sem endereço externo (fonte, imagem, CDN)');
      igual(externos(js.replace(/\/\*[\s\S]*?\*\//g, '')), [], 'base.js sem endereço externo');
      confere(!/@import|@font-face/.test(css), 'base.css sem @import nem @font-face');
      confere(!/\b(import|export)\s+[\w{*]|\brequire\s*\(/.test(js.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')), 'base.js sem módulos ES nem require');
    }, false);

    await secao('partida: sem acesso e sem conexão', async (s) => {
      const { page, estado } = s;
      s.tolerados.push(/Failed to load resource/);
      // 403: usuário sem perfil
      await pronto(page);
      const tela = await page.evaluate(() => ({ titulo: document.querySelector('.dx-cheia h1') && document.querySelector('.dx-cheia h1').textContent, texto: document.querySelector('.dx-cheia').textContent, menu: !!document.getElementById('menu'), imgs: document.querySelectorAll('.dx-cheia img').length, eu: DX.eu }));
      igual(tela.titulo, 'Sem acesso', '403 em /api/eu abre a tela "Sem acesso"');
      confere(tela.texto.includes('Seu usuário ainda não tem perfil no CRM DEXSATA. <img src=x onerror=window.__xss=1>'), 'mostra a mensagem do servidor como texto', tela.texto);
      confere(!tela.menu && tela.imgs === 0 && tela.eu === null, 'sem menu, sem elemento injetado e DX.eu nulo');
      // as mensagens abaixo são as do servidor de verdade (crm/server.js): a casca mostra o motivo e, embaixo, só como voltar
      const textos = () => page.evaluate(() => [document.querySelector('.dx-cheia h1').textContent].concat(Array.from(document.querySelectorAll('.dx-cheia-cx > p')).map((p) => p.textContent)));
      estado.respostas['/api/eu'] = () => ({ status: 403, corpo: { erro: 'Seu usuário ainda não tem perfil no CRM DEXSATA. Peça à diretoria para liberar seu acesso.' } });
      await page.click('.dx-cheia [data-a="dx.partida"]');
      await page.waitForFunction(() => /liberar seu acesso\./.test(document.body.textContent));
      igual(await textos(), ['Sem acesso', 'Seu usuário ainda não tem perfil no CRM DEXSATA. Peça à diretoria para liberar seu acesso.', 'Depois que a diretoria liberar o acesso (em "Perfis e permissões"), clique em "Tentar de novo".'], '403: o motivo que o servidor deu e como voltar depois de liberado');
      await foto(page, 'sem-acesso', { inteira: false });
      // 401 também
      estado.respostas['/api/eu'] = () => ({ status: 401, corpo: { erro: 'Abra o CRM DEXSATA pelo menu do Bitrix24, com seu usuário da DEXSATA.' } });
      await page.click('.dx-cheia [data-a="dx.partida"]');
      await page.waitForFunction(() => /Abra o CRM DEXSATA pelo menu/.test(document.body.textContent));
      igual(await textos(), ['Sem acesso', 'Abra o CRM DEXSATA pelo menu do Bitrix24, com seu usuário da DEXSATA.', 'Se você já está no Bitrix24, feche o CRM e abra de novo pelo menu.'], '401 também abre "Sem acesso", com a orientação de quem chegou sem a identidade do Bitrix24');
      // falha de rede
      estado.respostas['/api/eu'] = () => 'abortar';
      await page.click('.dx-cheia [data-a="dx.partida"]');
      await page.waitForFunction(() => /Sem conexão com o servidor\./.test(document.body.textContent));
      igual(await page.textContent('.dx-cheia h1'), 'Não foi possível abrir o CRM', 'falha de rede abre a tela de erro');
      confere(await page.isVisible('.dx-cheia [data-a="dx.partida"]'), 'com botão "Tentar de novo"');
      igual(await page.evaluate(() => document.body.dataset.pronto), '1', 'pronto = 1 mesmo em erro');
      await foto(page, 'erro-de-partida', { inteira: false });
      // 500 sem JSON
      estado.respostas['/api/eu'] = () => ({ bruto: { status: 502, contentType: 'text/html', body: '<h1>Bad Gateway</h1>' } });
      await page.click('.dx-cheia [data-a="dx.partida"]');
      await page.waitForFunction(() => /O servidor não conseguiu concluir/.test(document.body.textContent));
      confere(true, 'erro 502 sem JSON vira mensagem genérica');
      // resposta sem perfil
      estado.respostas['/api/eu'] = () => ({ corpo: { nome: 'Fulano', perfil: '' } });
      await page.click('.dx-cheia [data-a="dx.partida"]');
      await page.waitForFunction(() => /ainda não tem perfil/.test(document.body.textContent));
      igual(await page.textContent('.dx-cheia h1'), 'Sem acesso', 'resposta sem perfil também é "Sem acesso"');
      // volta a funcionar
      delete estado.respostas['/api/eu'];
      await page.click('.dx-cheia [data-a="dx.partida"]');
      await page.waitForSelector('#menu .dx-mi');
      await pronto(page);
      igual(await page.evaluate(() => location.hash), '#executiva', '"Tentar de novo" abre o CRM quando o servidor volta');
    }, { respostas: { '/api/eu': () => ({ status: 403, corpo: { erro: 'Seu usuário ainda não tem perfil no CRM DEXSATA. <img src=x onerror=window.__xss=1>' } }) } });

    // A lista escrita à mão tem de ser a que sai das regras do contrato (módulo → nível em lib/regras).
    await secao('menu: tabela da seção 7 × regras', async () => {
      for (const perfil of R.INTERNOS) {
        const grupos = [];
        for (const [grupo, rota, , quem] of TABELA_7) {
          const ve = quem.todos || (quem.perfis && quem.perfis.includes(perfil)) || (quem.modulos && quem.modulos.some((m) => R.nivel(perfil, m)));
          if (!ve) continue;
          if (!grupos.length || ultimo(grupos)[0] !== grupo) grupos.push([grupo, []]);
          ultimo(grupos)[1].push(rota);
        }
        igual(grupos, MENU_ESPERADO[perfil], `lista esperada de ${perfil} confere com as regras`);
      }
      igual(Object.keys(MENU_ESPERADO), R.INTERNOS, 'os 6 perfis internos estão na tabela');
    }, false);

    for (const perfil of R.INTERNOS) {
      await secao(`menu e partida: ${perfil}`, async (s) => {
        const { page } = s;
        const esperado = MENU_ESPERADO[perfil].map(([g, rotas]) => [g, rotas.map((r) => ({ rota: r, rotulo: ROTULO[r], href: '#' + r }))]);
        igual(await menuDaTela(page), esperado, 'grupos, itens, rótulos e endereços exatamente como na tabela');
        const d = await page.evaluate(() => ({
          hash: location.hash, titulo: document.title, pronto: document.body.dataset.pronto, aceso: Array.from(document.querySelectorAll('#menu .dx-mi.on')).map((a) => a.dataset.m), atual: Array.from(document.querySelectorAll('#menu [aria-current="page"]')).map((a) => a.dataset.m),
          nome: document.querySelector('.dx-eu-t b').textContent, perfil: document.querySelector('.dx-eu-t small').textContent, iniciais: document.querySelector('.dx-eu .dx-avatar').textContent,
          marca: document.querySelector('.dx-marca-t').textContent, busca: document.getElementById('dx-mbusca').placeholder, modo: !!document.querySelector('.dx-modo'), principal: document.getElementById('tela').tagName, nav: document.getElementById('menu').tagName,
          selos: Object.fromEntries(Array.from(document.querySelectorAll('#menu .dx-selo')).filter((x) => !x.hidden).map((x) => [x.dataset.selo, x.textContent])), eu: DX.eu.perfil, congelado: Object.isFrozen(DX.eu) && Object.isFrozen(DX) && Object.isFrozen(DX.ui),
        }));
        igual(d.hash, INICIO[perfil], 'sem rota no endereço abre DX.eu.inicio');
        const rotaInicio = INICIO[perfil].slice(1);
        igual([d.aceso, d.atual], [[rotaInicio], [rotaInicio]], 'acende o item do menu da tela aberta');
        igual(d.titulo, ROTULO[rotaInicio], 'título do documento = título da tela');
        igual([d.nome, d.perfil, d.iniciais], [PESSOAS[perfil].nome, R.PERFIS[perfil], PESSOAS[perfil].iniciais], 'rodapé com iniciais, nome e perfil');
        igual([d.marca, d.busca], ['DEXSATACRM INTERNO', 'Buscar no menu'], 'marca "DEXSATA · CRM INTERNO" e busca');
        igual(d.modo, perfil === 'diretor', 'controles de exemplo e "ver como" só para a diretoria');
        igual([d.principal, d.nav, d.pronto, d.eu], ['MAIN', 'NAV', '1', perfil], 'pontos fixos: main#tela, nav#menu, pronto = 1, DX.eu');
        confere(d.congelado, 'DX, DX.ui e DX.eu são só leitura');
        const selosEsperados = {};
        for (const [g, rotas] of MENU_ESPERADO[perfil]) for (const r of rotas) if (s.estado.selos[r] && g) selosEsperados[r] = String(s.estado.selos[r]);
        igual(d.selos, selosEsperados, 'selos de /api/selos nos itens que o perfil vê');
        const pe = pedidosDe(s, '/api/eu')[0];
        confere(pe && pe.metodo === 'GET' && !('x-dx' in pe.cab) && !('x-dx-demo' in pe.cab) && !('content-type' in pe.cab), 'GET /api/eu sem X-DX, sem Content-Type e sem cabeçalho de modo');
        // todo item do menu abre a própria tela e acende a si mesmo (só ele)
        const acesos = [];
        for (const [, rotas] of MENU_ESPERADO[perfil]) for (const r of rotas) {
          await page.click(`#menu .dx-mi[data-m="${r}"]`);
          await page.waitForFunction((x) => DX.atual().nome === x && document.body.dataset.pronto === '1', r);
          const aceso = await page.evaluate(() => Array.from(document.querySelectorAll('#menu .dx-mi.on')).map((a) => a.dataset.m).join(' + '));
          if (aceso !== r) acesos.push(r + ' acendeu ' + (aceso || 'nada'));
        }
        igual(acesos, [], 'clicar em cada item abre a tela e deixa aceso só o item clicado');
        // rota de outro perfil não abre
        const proibida = TABELA_7.map((l) => l[1]).find((r) => !MENU_ESPERADO[perfil].some(([, rotas]) => rotas.includes(r)));
        if (proibida) {
          await ir(page, '#' + proibida);
          const t = await page.textContent('#tela');
          confere(/Esta tela não está disponível/.test(t) && /não tem acesso/.test(t), `rota fora do perfil (#${proibida}) mostra "não disponível"`, t);
        }
        // #acervo é do item "Jurisprudências e modelos": quem não vê o item não abre a tela, mesmo vendo "Meus prazos" (o "menu" dela)
        if (!MENU_ESPERADO[perfil].some(([, rotas]) => rotas.includes('acervo'))) {
          await ir(page, '#acervo');
          igual([/Esta tela não está disponível/.test(await page.textContent('#tela')), await page.evaluate(() => !!document.getElementById('t-rota'))], [true, false], '#acervo fica fechada para quem não vê "Jurisprudências e modelos"');
        }
      }, { perfil });
    }

    await secao('menu: administrador do Bitrix24, busca e selos', async (s) => {
      const { page, estado } = s;
      const m = await menuDaTela(page);
      igual(m.map(([g, itens]) => [g, itens.map((i) => i.rota)]), [...MENU_ESPERADO.financeiro.slice(0, -1), ['CONFIGURAÇÕES', ['perfis']], ['SUPORTE', ['ajuda']]], 'administrador do Bitrix24 com outro perfil também vê "Perfis e permissões"');
      // busca sem acento
      await page.fill('#dx-mbusca', 'simulacao');
      igual((await menuDaTela(page)).map(([g, itens]) => [g, itens.map((i) => i.rota)]), [['AUTOMAÇÃO', ['simulacao']]], 'busca ignora acento e esconde grupo sem item');
      await page.fill('#dx-mbusca', 'RECEITAS E');
      igual((await menuDaTela(page)).map(([g, itens]) => [g, itens.map((i) => i.rota)]), [['GESTÃO', ['dre']]], 'busca ignora maiúsculas');
      await page.fill('#dx-mbusca', 'zzz');
      igual([await menuDaTela(page), await page.isVisible('#menu .dx-mnada')], [[], true], 'sem resultado: "Nada encontrado no menu."');
      await page.fill('#dx-mbusca', 'acord');
      await page.press('#dx-mbusca', 'Enter');
      await page.waitForFunction(() => DX.atual().nome === 'acordos' && document.body.dataset.pronto === '1');
      igual([await page.inputValue('#dx-mbusca'), (await menuDaTela(page)).length], ['', 5], 'Enter abre o primeiro resultado e limpa a busca');
      await page.fill('#dx-mbusca', 'fat');
      await page.press('#dx-mbusca', 'Escape');
      igual([await page.inputValue('#dx-mbusca'), (await menuDaTela(page)).length], ['', 5], 'Esc limpa a busca');
      // selos: depois de um POST, de novo; 99+; zero some; valor que não é número some
      const antes = pedidosDe(s, '/api/selos').length;
      estado.selos = { acordos: 150, dre: 0, faturas: '<img src=x onerror=window.__xss=1>', simulacao: 4, inexistente: 9 };
      await page.evaluate(() => Promise.all([DX.api('/api/eco', { a: 1 }), DX.api('/api/eco', { a: 2 }), DX.api('/api/eco', { a: 3 })]));
      await page.waitForFunction(() => document.querySelector('#menu [data-selo="acordos"]').textContent === '99+');
      igual(pedidosDe(s, '/api/selos').length, antes + 1, 'três POST seguidos atualizam os selos uma vez só');
      igual(await page.evaluate(() => Object.fromEntries(Array.from(document.querySelectorAll('#menu .dx-selo')).map((x) => [x.dataset.selo, x.hidden ? null : x.textContent]))), { acordos: '99+', dre: null, faturas: null, simulacao: '4', perfis: null, ajuda: null }, 'selo: 99+ acima de 99, some com zero ou com valor inválido');
      const n = pedidosDe(s, '/api/selos').length;
      await page.evaluate(() => DX.api('/api/eco'));
      await page.waitForTimeout(700);
      igual(pedidosDe(s, '/api/selos').length, n, 'GET não mexe nos selos');
      estado.respostas['/api/selos'] = () => ({ status: 500, corpo: { erro: 'fora' } });
      s.tolerados.push(/Failed to load resource/);
      await page.evaluate(() => DX.selos());
      igual([await page.textContent('#menu [data-selo="acordos"]'), (await avisos(page)).length], ['99+', 0], 'falha em /api/selos não derruba o menu nem vira aviso');
    }, { perfil: 'financeiro', admin: true });

    // Quem tem a gestão ("Perfis e permissões") é o servidor que diz (DX.eu.gestao); a casca não a dá por conta própria a quem é
    // administrador do Bitrix24 (DX.eu.admin). Hoje o servidor dá a gestão a todo administrador (seção acima); se a regra mudar lá, o menu acompanha.
    await secao('menu: a gestão segue só DX.eu.gestao', async (s) => {
      const { page } = s;
      igual([await page.evaluate(() => [DX.eu.admin, DX.eu.gestao]), (await menuDaTela(page)).map(([g, itens]) => [g, itens.map((i) => i.rota)])], [[true, false], MENU_ESPERADO.financeiro], 'administrador do Bitrix24 a quem o servidor não deu a gestão não vê "Perfis e permissões"');
      await ir(page, '#perfis');
      const t = await page.textContent('#tela');
      confere(/Esta tela não está disponível/.test(t) && !/em construção/.test(t), 'e #perfis não abre', t);
    }, { perfil: 'financeiro', admin: true, euExtra: { gestao: false } });

    await secao('selos: a cada 90 s e tempo limite do servidor', async (s) => {
      const { page, estado } = s;
      const n0 = pedidosDe(s, '/api/selos').length;
      igual(n0, 1, 'selos pedidos na partida');
      await page.clock.fastForward(60000);
      await page.waitForTimeout(150);
      igual(pedidosDe(s, '/api/selos').length, n0, 'antes de 90 s não pede de novo');
      estado.selos = { prazos: 31 };
      await page.clock.fastForward(31000);
      await page.waitForFunction(() => document.querySelector('#menu [data-selo="prazos"]').textContent === '31');
      igual(pedidosDe(s, '/api/selos').length, n0 + 1, 'depois de 90 s com a aba visível, atualiza os selos');
      // aba escondida (outra aba do Bitrix24 na frente): a sondagem para; ao voltar depois de 90 s, atualiza na hora
      const visibilidade = (v) => page.evaluate((x) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, v);
      await visibilidade('hidden');
      await page.clock.fastForward(200000);
      await page.waitForTimeout(150);
      igual(pedidosDe(s, '/api/selos').length, n0 + 1, 'aba escondida: nenhum pedido de selos em 200 s');
      estado.selos = { prazos: 32 };
      await visibilidade('visible');
      await page.waitForFunction(() => document.querySelector('#menu [data-selo="prazos"]').textContent === '32');
      igual(pedidosDe(s, '/api/selos').length, n0 + 2, 'a aba volta depois de 90 s: atualiza os selos na hora, uma vez');
      await visibilidade('hidden'); await visibilidade('visible');
      await page.waitForTimeout(150);
      igual(pedidosDe(s, '/api/selos').length, n0 + 2, 'esconder e mostrar logo em seguida não pede de novo');
      // tempo limite: 30 s
      estado.respostas['/api/pendurado'] = () => 'pendurar';
      s.tolerados.push(/Failed to load resource/);
      await page.evaluate(() => { window.__p = DX.api('/api/pendurado').then(() => 'respondeu', (e) => e.message + '|' + e.status); });
      await page.waitForTimeout(200);
      await page.clock.fastForward(29000);
      await page.waitForTimeout(100);
      igual(await page.evaluate(() => Promise.race([window.__p, new Promise((r) => setTimeout(() => r('esperando'), 50))])), 'esperando', 'aos 29 s ainda espera');
      await page.clock.fastForward(1500);
      igual(await page.evaluate(() => window.__p), 'O servidor demorou para responder. Tente de novo.|0', 'aos 30 s desiste com mensagem clara');
    }, { relogio: true, perfil: 'advogado' });

    await secao('roteador', async (s) => {
      const { page } = s;
      igual(await page.evaluate(() => [DX.rota('prazo', 12), DX.rota('pasta', 55, 'histórico'), DX.rota('prazos', { periodo: 'mês atual', vazio: '', nulo: null }), DX.rota('a', 'b/c', 'd e', { x: 'y&z' }), DX.rota('perfis', '')]),
        ['#prazo/12', '#pasta/55/hist%C3%B3rico', '#prazos?periodo=m%C3%AAs+atual', '#a/b%2Fc/d%20e?x=y%26z', '#perfis'], 'DX.rota codifica argumentos e consulta');
      await page.goto(BASE + '/#t-args/12/a%20b/c%2Fd?x=1&y=dois%20tr%C3%AAs&vazio=');
      await page.waitForSelector('#t-args');
      await pronto(page);
      igual(JSON.parse(await page.textContent('#t-args')), { args: ['12', 'a b', 'c/d'], q: { x: '1', y: 'dois três', vazio: '' } }, 'args e q chegam decodificados em abrir()');
      igual(await page.evaluate(() => DX.atual()), { nome: 't-args', args: ['12', 'a b', 'c/d'], q: { x: '1', y: 'dois três', vazio: '' } }, 'DX.atual()');
      igual(await page.evaluate(() => [document.title, Array.from(document.querySelectorAll('#menu .dx-mi.on')).map((a) => a.dataset.m)]), ['Argumentos', ['pastas']], 'título da tela e item do menu indicado em "menu"');
      await ir(page, '#t-sem-menu');
      igual(await page.evaluate(() => Array.from(document.querySelectorAll('#menu .dx-mi.on')).map((a) => a.dataset.m)), ['publicacoes'], 'tela de detalhe acende o item do módulo');
      await ir(page, '#acervo');
      igual(await page.evaluate(() => [Array.from(document.querySelectorAll('#menu .dx-mi.on')).map((a) => a.dataset.m), document.getElementById('t-rota').textContent]), [['acervo'], 'acervo'], 'rota que é item do menu acende o próprio item, mesmo com outro "menu" na tela (#acervo, menu: prazos)');
      await ir(page, '#galeria');
      igual(await page.evaluate(() => Array.from(document.querySelectorAll('#menu .dx-mi.on')).map((a) => a.dataset.m)), ['prazos'], 'rota fora do menu continua acendendo o "menu" da tela');
      await ir(page, DX_ROTA_ARGS);
      igual(JSON.parse(await page.textContent('#t-args')), { args: ['x', 'y'], q: { a: '1' } }, 'DX.ir com endereço montado por DX.rota');

      // rota que não existe
      await ir(page, '#nao-existe/9');
      let t = await page.textContent('#tela');
      confere(/Esta tela não está disponível/.test(t) && /#nao-existe/.test(t), 'rota não registrada: cartão "Esta tela não está disponível"', t);
      igual(await page.evaluate(() => [document.title, document.body.dataset.pronto, document.querySelectorAll('#menu .dx-mi.on').length]), ['CRM DEXSATA', '1', 0], 'título padrão, pronto = 1 e nenhum item aceso');
      await foto(page, 'tela-indisponivel', { inteira: false });
      await ir(page, '#<img src=x onerror=window.__xss=1>');
      t = await page.textContent('#tela');
      confere(t.includes('#<img src=x onerror=window.__xss=1>') && await page.evaluate(() => !document.querySelector('#tela img') && window.__xss === undefined), 'endereço malicioso aparece como texto');

      // erro em abrir() e "Tentar de novo"
      await ir(page, '#t-erro');
      t = await page.evaluate(() => ({ alerta: document.querySelector('#tela [role=alert]').textContent, b: !!document.querySelector('#tela [role=alert] b b'), botao: document.querySelector('#tela [data-a="dx.recarregar"]').textContent, pronto: document.body.dataset.pronto }));
      confere(t.alerta.includes('Falha simulada <b>uma</b> vez') && !t.b, 'erro em abrir(): cartão com a mensagem (como texto)', t);
      igual([t.botao, t.pronto], ['Tentar de novo', '1'], 'com "Tentar de novo" e pronto = 1');
      await foto(page, 'tela-erro', { inteira: false });
      await page.click('#tela [data-a="dx.recarregar"]');
      await page.waitForSelector('#t-ok');
      confere(true, '"Tentar de novo" refaz a tela');
      s.tolerados.push(/Failed to load resource/);
      s.estado.respostas['/api/falha'] = () => ({ status: 500, corpo: { erro: 'O Bitrix24 não respondeu. <img src=x onerror=window.__xss=1>' } });
      await ir(page, '#t-servidor');
      t = await page.textContent('#tela [role=alert]');
      confere(t.includes('O Bitrix24 não respondeu. <img src=x onerror=window.__xss=1>') && await page.evaluate(() => !document.querySelector('#tela img')), 'mensagem de erro do servidor aparece como texto', t);
      s.tolerados.push(/TypeError/);
      await ir(page, '#t-defeito');
      confere(/Algo deu errado ao montar esta tela/.test(await page.textContent('#tela [role=alert]')), 'defeito de código na tela vira cartão de erro (e vai para o console)');
      confere(s.erros.some((e) => /TypeError/.test(e)), 'o defeito fica registrado no console');
      await ir(page, '#t-texto');
      t = await page.evaluate(() => ({ cru: !!document.getElementById('t-cru'), texto: document.getElementById('tela').textContent }));
      confere(!t.cru && /DX\.montar não aceita texto cru/.test(t.texto), 'abrir() que devolve texto cru não é montado', t);

      // esqueleto, pronto = 0 e corrida entre duas navegações
      await page.evaluate(() => { location.hash = '#t-lenta'; });
      await page.waitForFunction(() => typeof window.__t.soltarLenta === 'function' && DX.atual().nome === 't-lenta');
      igual(await page.evaluate(() => [document.body.dataset.pronto, !!document.querySelector('#tela [data-dx-esqueleto]'), document.title]), ['0', true, 'Lenta'], 'enquanto carrega: pronto = 0, esqueleto e título já trocado');
      await page.waitForTimeout(450);
      await foto(page, 'esqueleto', { inteira: false });
      await page.evaluate(() => { location.hash = '#t-rapida'; });
      await page.waitForSelector('#t-rapida');
      await page.evaluate(() => window.__t.soltarLenta());
      await page.waitForTimeout(150);
      igual(await page.evaluate(() => [!!document.getElementById('t-rapida'), !!document.getElementById('t-lenta'), document.title, document.body.dataset.pronto, location.hash]), [true, false, 'Rápida', '1', '#t-rapida'], 'resultado atrasado da primeira navegação é descartado');

      // rolagem: volta ao topo ao navegar, fica onde estava em DX.recarregar
      await ir(page, '#t-rolagem');
      await page.evaluate(() => { document.getElementById('tela').scrollTop = 700; document.getElementById('t-foco').focus(); });
      await page.evaluate(() => DX.recarregar());
      igual(await page.evaluate(() => [document.getElementById('tela').scrollTop, document.getElementById('t-alto').textContent.trim().slice(0, 5), document.activeElement.id, document.body.dataset.pronto]), [700, 'vez 2', 't-foco', '1'], 'DX.recarregar refaz a tela e mantém a rolagem e o foco');
      await ir(page, '#t-rapida');
      await ir(page, '#t-rolagem');
      igual(await page.evaluate(() => document.getElementById('tela').scrollTop), 0, 'navegar volta a rolagem ao topo');
      // clicar no link do endereço atual refaz a tela
      await ir(page, '#galeria');
      const n = await page.evaluate(() => window.__t.aberturas);
      await page.click('#menu .dx-mi[data-m="prazos"]');
      await page.waitForFunction(() => DX.atual().nome === 'prazos' && document.body.dataset.pronto === '1');
      await page.click('#menu .dx-mi[data-m="prazos"]');
      await pronto(page);
      await ir(page, '#galeria');
      await page.evaluate(() => DX.ir('#galeria'));
      await pronto(page);
      igual(await page.evaluate(() => window.__t.aberturas), n + 2, 'DX.ir para o endereço atual refaz a tela');
      igual(await page.evaluate(() => { const antes = history.length; DX.ir('#t-rapida', { trocar: true }); return [history.length - antes, location.hash]; }), [0, '#t-rapida'], 'DX.ir(…, { trocar: true }) não cria passo no histórico');
      await pronto(page);
      // voltar do navegador
      await ir(page, '#t-args/1');
      await ir(page, '#t-args/2');
      await page.goBack();
      await page.waitForFunction(() => document.getElementById('t-args') && /"1"/.test(document.getElementById('t-args').textContent));
      confere(true, 'voltar do navegador reabre a tela anterior');
      igual(await page.evaluate(() => { try { DX.tela('t-rapida', { abrir: () => {} }); return 'aceitou'; } catch (e) { return 'recusou'; } }), 'recusou', 'registrar a mesma tela duas vezes é erro');
      igual(await page.evaluate(() => { DX.titulo('Réplica · Ana C. Prado'); return document.title; }), 'Réplica · Ana C. Prado', 'DX.titulo troca o título do documento');
    }, { perfil: 'diretor', hash: '#t-rapida' });

    await secao('DX.H e DX.montar', async (s) => {
      const r = await s.page.evaluate(() => {
        const H = DX.H, o = {};
        const lanca = (fn) => { try { fn(); return ''; } catch (e) { return e.constructor.name + ': ' + e.message; } };
        const m = '<img src=x onerror=window.__xss=1>';
        o.texto = H`<b>${'<i>'}</b>`.html;
        o.seis = H`${'&<>"\'`'}`.html;
        o.aninhado = H`<p>${H`<b>${'a&b'}</b>`}</p>`.html;
        o.lista = H`<ul>${['a', '<b>'].map((x) => H`<li>${x}</li>`)}</ul>`.html;
        o.misto = H`${['<a>', 1, null, false, undefined, 0, true, H`<i>x</i>`]}`.html;
        o.vazios = H`[${null}|${undefined}|${false}|${true}|${0}|${''}]`.html;
        o.tipo = [typeof H`a`, String(H`a<b>`), H`a` instanceof Object, Object.isFrozen(H`a`)];
        o.atributo = H`<a title="${'"><script>x</script>'}" data-x='${"' onmouseover='x"}'>t</a>`.html;
        o.classes = H`<div class="a ${['b', null, 'c']} ${false}">x</div>`.html;
        o.htmlEmAtributo = H`<a title="${H`<b>"x"</b>`}">t</a>`.html;
        o.enderecos = ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'data:text/html,<script>x</script>', '//mal.exemplo.com', 'vbscript:x', '#prazo/12', '/api/x?a=1&b=2', 'https://exemplo.com/a', 'mailto:a@exemplo.com', 'tel:+5551999', './x', '?a=1', ''].map((u) => /href="([^"]*)"/.exec(H`<a href="${u}">x</a>`.html)[1]);
        o.enderecoNoMeio = H`<a href="#prazo/${'a b<'}">x</a>`.html;
        o.solto = [H`<div ${'onclick=alert(1)'}>x</div>`.html, H`<input ${'disabled'}>`.html, H`<input ${m}>`.html, H`<input ${'onfocus'}>`.html];
        o.attrs = H`<input${DX.attrs({ name: 'n', checked: true, disabled: false, value: '"x"', title: null, href: 'javascript:x' })}>`.html;
        o.juntar = DX.juntar(['Ana', '', null, '<b>', false, 'TJRS'], ' · ').html;
        o.cru = DX.cru('<br>').html;
        o.erros = [
          lanca(() => H('texto')), lanca(() => H`<a onclick="${1}">x</a>`), lanca(() => H`<a href=${'x'}>y</a>`), lanca(() => H`<script>${1}</script>`), lanca(() => H`<a href="javascript:${1}">x</a>`),
          lanca(() => H`<p>${Promise.resolve(1)}</p>`), lanca(() => H`<p>${() => 1}</p>`), lanca(() => DX.cru(1)), lanca(() => DX.attrs({ onclick: 'x' })), lanca(() => H`<iframe src="${'x'}"></iframe>`), lanca(() => H`<p style="x" ONLOAD = "${1}">`), lanca(() => H`<!-- ${1} -->`), lanca(() => H`<div srcdoc="${1}">`),
        ].map((e) => (e ? e.split(':')[0] : 'NÃO LANÇOU'));
        const alvo = document.createElement('div');
        document.body.appendChild(alvo);
        alvo.id = 'alvo-de-teste';
        o.montarTexto = lanca(() => DX.montar(alvo, '<b>x</b>'));
        o.montarNumero = lanca(() => DX.montar(alvo, 5));
        o.montarObjeto = lanca(() => DX.montar(alvo, { html: '<b>falso</b>', toString: () => '<b>falso</b>' }));
        DX.montar(alvo, H`<p>${m}</p>`);
        o.montou = [alvo.querySelectorAll('img').length, alvo.textContent];
        DX.montar('#alvo-de-teste', [H`<i>a</i>`, 'b<c>', null]);
        o.montouLista = alvo.innerHTML;
        DX.montar(alvo, null);
        o.limpou = alvo.innerHTML;
        o.semElemento = DX.montar('#nao-existe-este-id', H`x`);
        alvo.remove();
        o.xss = window.__xss;
        return o;
      });
      igual(r.texto, '<b>&lt;i&gt;</b>', 'escapa a interpolação');
      igual(r.seis, '&amp;&lt;&gt;&quot;&#39;&#96;', 'escapa & < > " \' e crase');
      igual(r.aninhado, '<p><b>a&amp;b</b></p>', 'aceita outro DX.H sem escapar de novo');
      igual(r.lista, '<ul><li>a</li><li>&lt;b&gt;</li></ul>', 'aceita lista e junta');
      igual(r.misto, '&lt;a&gt;10<i>x</i>', 'lista mista: texto escapado, número, vazios ignorados');
      igual(r.vazios, '[||||0|]', 'null, undefined, false e true viram vazio; 0 aparece');
      igual(r.tipo, ['object', 'a<b>', true, true], 'o resultado é um objeto próprio (não é texto) e não muda');
      igual(r.atributo, '<a title="&quot;&gt;&lt;script&gt;x&lt;/script&gt;" data-x=\'&#39; onmouseover=&#39;x\'>t</a>', 'escapa dentro de atributo com aspas duplas e simples');
      igual(r.classes, '<div class="a b c ">x</div>', 'lista em atributo vira classes');
      igual(r.htmlEmAtributo, '<a title="&lt;b&gt;&quot;x&quot;&lt;/b&gt;">t</a>', 'DX.H dentro de atributo não fecha as aspas');
      igual(r.enderecos, ['#', '#', '#', '#', '#', '#prazo/12', '/api/x?a=1&amp;b=2', 'https://exemplo.com/a', 'mailto:a@exemplo.com', 'tel:+5551999', './x', '?a=1', ''], 'href só aceita #rota, /caminho, https:, mailto:, tel: — o resto vira "#"');
      igual(r.enderecoNoMeio, '<a href="#prazo/a b&lt;">x</a>', 'interpolação no meio do endereço é escapada');
      igual(r.solto, ['<div >x</div>', '<input disabled>', '<input >', '<input >'], 'interpolação solta dentro da tag só aceita nome simples de atributo');
      igual(r.attrs, '<input name="n" checked value="&quot;x&quot;" href="#">', 'DX.attrs escapa, omite falsos e confere endereço');
      igual([r.juntar, r.cru], ['Ana · &lt;b&gt; · TJRS', '<br>'], 'DX.juntar e DX.cru');
      igual(r.erros, ['TypeError', 'Error', 'Error', 'Error', 'Error', 'TypeError', 'TypeError', 'TypeError', 'Error', 'Error', 'Error', 'Error', 'Error'], 'molde perigoso é recusado na hora (onclick, script, javascript:, valor sem aspas, Promise…)');
      confere(/^TypeError: DX\.montar não aceita texto cru/.test(r.montarTexto), 'DX.montar recusa texto', r.montarTexto);
      confere(/^TypeError/.test(r.montarNumero) && /^TypeError/.test(r.montarObjeto), 'DX.montar recusa número e objeto que imita DX.H', [r.montarNumero, r.montarObjeto]);
      igual(r.montou, [0, '<img src=x onerror=window.__xss=1>'], 'DX.montar com DX.H: texto malicioso fica texto');
      igual([r.montouLista, r.limpou, r.semElemento, r.xss === undefined], ['<i>a</i>b&lt;c&gt;', '', null, true], 'DX.montar aceita lista, limpa com null e ignora elemento que não existe');
    }, { hash: '#t-rapida' });

    await secao('textos maliciosos em todos os componentes', async (s) => {
      const { page } = s;
      await page.waitForSelector('.x-bloco');
      const semInjecao = () => page.evaluate(() => {
        const suspeitos = [];
        for (const e of document.querySelectorAll('*')) {
          for (const n of e.getAttributeNames()) if (/^on/i.test(n) || n === 'srcdoc') suspeitos.push(e.tagName + '[' + n + ']');
          for (const n of ['href', 'src', 'action', 'formaction', 'xlink:href']) { const v = e.getAttribute(n); if (v && /^\s*(javascript|vbscript|data:text)/i.test(v)) suspeitos.push(e.tagName + '[' + n + '=' + v + ']'); }
        }
        const scripts = Array.from(document.scripts).map((x) => x.getAttribute('src') || 'EMBUTIDO');
        return { suspeitos, scripts, proibidos: document.querySelectorAll('#tela img, #tela script, #tela iframe, #tela object, #tela embed, #tela svg[onload], #dx-avisos img, .dx-modal img, .dx-modal script, #menu img, #menu script, #dx-faixa img, #dx-dica *').length, xss: window.__xss === undefined };
      });
      igual(await semInjecao(), { suspeitos: [], scripts: ['/base.js', '/telas/roteiro.js'], proibidos: 0, xss: true }, 'nenhum elemento, atributo de evento ou endereço perigoso entrou na página');
      const blocos = await page.evaluate(() => Array.from(document.querySelectorAll('.x-bloco')).map((b) => ({
        texto: b.querySelector('.x-texto').textContent, filhosDoTexto: b.querySelector('.x-texto').children.length,
        href: b.querySelector('.x-link').getAttribute('href'), title: b.querySelector('.x-link').getAttribute('title'), dado: b.querySelector('.x-link').dataset.x, href2: b.querySelector('.x-link2').getAttribute('href'), title2: b.querySelector('.x-link2').getAttribute('title'),
        src: [b.querySelector('.x-src').getAttribute('src'), b.querySelector('.x-src').getAttribute('action'), b.querySelector('.x-src').getAttribute('formaction')],
        valor: b.querySelector('.x-input').value, dica: b.querySelector('.x-input').placeholder, area: b.querySelector('.x-area').value, solto: b.querySelector('.x-solto').getAttributeNames(),
        celula: b.querySelector('.dx-tabela tbody td').firstChild.textContent, grafico: b.querySelector('.dx-g-svg').getAttribute('aria-label'), rotuloDoGrafico: b.querySelector('.dx-g-rx').textContent, legenda: b.querySelector('.dx-leg span').textContent,
        campo: b.querySelector('.dx-campo input.dx-entrada').value, selecao: b.querySelector('select.dx-entrada').value, textoDaArea: b.querySelector('textarea.dx-entrada').value, kpi: b.querySelector('.dx-kpi-v').textContent, chip: b.querySelector('.dx-chip').textContent,
        cartao: b.querySelector('.dx-cartao h2').textContent, conversa: b.querySelector('.dx-msg.de-cliente .dx-msg-t').textContent, negrito: b.querySelector('.dx-msg.de-ia .dx-msg-t').textContent, botao: b.querySelector('button[id^="x-bta-"]').textContent, dadoDoBotao: b.querySelector('button[id^="x-bta-"]').dataset.x,
        hrefs: Array.from(b.querySelectorAll('a[href]')).map((a) => a.getAttribute('href')).filter((h) => h !== '#'),
      })));
      igual(blocos.length, MAUS.length, 'um bloco por texto malicioso');
      MAUS.forEach((m, i) => {
        const b = blocos[i] || {};
        igual([b.texto, b.filhosDoTexto], [m, 0], `[${i}] em DX.H o texto aparece igual e sem virar elemento`);
        igual([b.href, b.title, b.dado, b.href2, b.title2, b.src], ['#', m, m, '#', m, ['#', '#', '#']], `[${i}] em atributo: valor intacto; em href/src/action vira "#"`);
        igual([b.valor, b.dica, b.area, b.solto], [m, m, m, ['class']], `[${i}] em value, placeholder e textarea; solto na tag é descartado`);
        igual([b.celula, b.kpi, b.chip, b.cartao, b.conversa, b.botao, b.dadoDoBotao], [m, m, m, m, m, m, m], `[${i}] em célula de tabela, indicador, etiqueta, cartão, conversa e botão`);
        igual([b.grafico, b.rotuloDoGrafico, b.legenda], [m, m, m], `[${i}] em gráfico (descrição, rótulo do eixo e legenda)`);
        igual([b.campo, b.selecao, b.textoDaArea, b.hrefs], [m, m, m, []], `[${i}] em campos de formulário; nenhum link com endereço vindo do dado`);
      });
      // dica (ao passar o ponteiro), aviso, modal, confirmar e perguntar
      for (let i = 0; i < MAUS.length; i++) {
        const m = MAUS[i];
        await page.evaluate((k) => document.querySelectorAll('.x-dica')[k].scrollIntoView({ block: 'center' }), i);
        await page.hover(`.x-bloco[data-i="${i}"] .x-dica`);
        igual(await page.evaluate(() => { const d = document.getElementById('dx-dica'); return [d.hidden, d.textContent, d.children.length]; }), [false, m, 0], `[${i}] na dica`);
        await page.mouse.move(2, 2);
        await page.evaluate((t) => { DX.aviso(t); DX.aviso(t + ' (erro)', true); }, m);
        igual(await avisos(page), [{ texto: m, erro: false }, { texto: m + ' (erro)', erro: true }], `[${i}] no aviso`);
        await limparAvisos(page);
        await page.evaluate((t) => { DX.modal(t, DX.H`<p class="m-texto">${t}</p>`); }, m);
        igual(await page.evaluate(() => [document.querySelector('.dx-modal h2').textContent, document.querySelector('.dx-modal .m-texto').textContent, document.querySelector('.dx-modal .m-texto').children.length]), [m, m, 0], `[${i}] no modal`);
        await page.evaluate(() => DX.fecharModal());
        await page.evaluate((t) => { window.__c = DX.confirmar(t, { titulo: t, botao: t, cancelar: t }); }, m);
        igual(await page.evaluate(() => [document.querySelector('.dx-modal h2').textContent, document.querySelector('.dx-confirma').textContent, document.querySelector('[data-dx-sim]').textContent, document.querySelector('[data-dx-nao]').textContent]), [m, m, m, m], `[${i}] no confirmar`);
        await page.keyboard.press('Escape');
        await page.evaluate((t) => { window.__c = DX.perguntar(t, [{ nome: 'a', rotulo: t, valor: t, ajuda: t, dica: t }, { nome: 'b', rotulo: t, tipo: 'selecao', opcoes: [t], valor: t }, { nome: 'c', rotulo: t, tipo: 'escolha', opcoes: [t] }], { texto: t, botao: t }); }, m);
        igual(await page.evaluate(() => { const f = document.querySelector('.dx-pergunta'); return [f.querySelector('.dx-rotulo').textContent, f.querySelector('input.dx-entrada').value, f.querySelector('.dx-ajuda').textContent, f.querySelector('select').value, f.querySelector('.dx-opcao span').textContent, f.querySelector('button[type=submit]').textContent]; }), [m, m, m, m, m, m], `[${i}] no perguntar`);
        await page.keyboard.press('Escape');
      }
      igual(await semInjecao(), { suspeitos: [], scripts: ['/base.js', '/telas/roteiro.js'], proibidos: 0, xss: true }, 'depois de dica, aviso, modal, confirmar e perguntar: nada injetado');
      // nome, perfil e personas maliciosos vindos do servidor
      const rodape = await page.evaluate(() => [document.querySelector('.dx-eu-t b').textContent, document.querySelector('.dx-eu-t small').textContent, document.querySelector('.dx-eu .dx-avatar').getAttribute('title'), Array.from(document.querySelectorAll('.dx-msel option')).map((x) => x.textContent).filter((x) => /img/.test(x)).length]);
      igual(rodape, [MAUS[0], MAUS[1], MAUS[0], 1], 'nome e perfil maliciosos vindos de /api/eu aparecem como texto no menu');
    }, { hash: '#t-maus', euExtra: { nome: MAUS[0], perfilNome: MAUS[1], perfis: [{ id: 'advogado', nome: MAUS[0] }, { id: 'comercial', nome: 'Comercial pós-venda' }] } });

    await secao('ações por delegação', async (s) => {
      const { page } = s;
      const chamadas = () => page.evaluate(() => window.__t.chamadas.splice(0));
      await page.click('#b-simples');
      igual(await chamadas(), [{ a: 'simples', dados: { a: 't.simples', id: '12', casoId: '55' }, tag: 'BUTTON', tipo: 'click' }], 'clique em [data-a] chama a ação com os dados do elemento');
      // ação demorada: botão desabilitado, sem repetição
      const lenta = () => page.evaluate(() => { const b = document.getElementById('b-lenta'); return [b.disabled, b.getAttribute('aria-busy'), b.classList.contains('dx-ocupado'), document.activeElement === b]; });
      await page.focus('#b-lenta');
      await page.keyboard.press('Enter');
      igual((await lenta()).slice(0, 3), [true, 'true', true], 'enquanto a ação roda o botão fica desabilitado e com indicador');
      await page.keyboard.press('Enter');
      await page.keyboard.press(' ');
      await page.evaluate(() => window.__t.soltarAcao());
      await page.waitForFunction(() => !document.getElementById('b-lenta').disabled);
      igual([await lenta(), await page.evaluate(() => window.__t.chamadas.length)], [[false, null, false, true], 1], 'pelo teclado: ao terminar, o botão volta ao normal e continua com o foco');
      await chamadas();
      await page.click('#b-lenta');
      await page.evaluate(() => { const b = document.getElementById('b-lenta'); b.click(); b.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await page.dblclick('#b-lenta', { force: true }).catch(() => {});
      igual((await page.evaluate(() => window.__t.chamadas.length)), 1, 'cliques repetidos durante a ação não a chamam de novo');
      await foto(page, 'botao-ocupado', { inteira: false, seletor: '.dx-fila' });
      await page.evaluate(() => window.__t.soltarAcao());
      await page.waitForFunction(() => !document.getElementById('b-lenta').disabled);
      igual(await lenta(), [false, null, false, true], 'com o mouse, mesmo clicando no botão ocupado, o foco volta para ele no fim');
      await chamadas();
      // erro vira aviso
      await page.click('#b-falha');
      await page.waitForSelector('#dx-avisos .dx-aviso.erro');
      igual(await avisos(page), [{ texto: 'Não deu: <img src=x onerror=window.__xss=1>', erro: true }], 'erro no manipulador vira aviso de erro (como texto)');
      await limparAvisos(page);
      await page.click('#b-falha-sinc');
      igual(await avisos(page), [{ texto: 'Falha na hora.', erro: true }], 'erro em manipulador que não é async também');
      await limparAvisos(page);
      s.tolerados.push(/DX\.acao: "t\.nao-existe" não foi registrada/, /DX\.form: "t\.nao-existe" não foi registrado/);
      await page.click('#b-sem');
      igual(await avisos(page), [{ texto: 'Esta ação ainda não está disponível.', erro: true }], 'ação sem registro avisa (e registra no console)');
      await limparAvisos(page);
      // confirmação declarada no HTML
      await page.click('#b-confirma');
      await page.waitForSelector('.dx-modal [data-dx-nao]');
      igual(await page.evaluate(() => [document.querySelector('.dx-confirma').textContent, document.activeElement.textContent]), ['Cancelar este prazo?', 'Cancelar'], 'data-confirma pergunta antes; com data-perigo o foco fica em "Cancelar"');
      await page.click('.dx-modal [data-dx-nao]');
      igual(await chamadas(), [], 'cancelou: a ação não roda');
      await page.click('#b-confirma');
      await page.click('.dx-modal [data-dx-sim]');
      await page.waitForFunction(() => window.__t.chamadas.length === 1);
      igual((await chamadas())[0].dados.id, '99', 'confirmou: a ação roda');
      // elemento que não é botão: Enter e espaço
      await page.focus('#b-span');
      await page.keyboard.press('Enter');
      await page.keyboard.press(' ');
      igual((await chamadas()).map((c) => c.dados.id), ['span', 'span'], 'Enter e espaço acionam elemento com data-a que não é botão');
      // campos: disparam na mudança, com valor e marcado
      await page.selectOption('#s-periodo', 'semana');
      await page.check('#c-urgente');
      igual(await chamadas(), [{ a: 'select', dados: { a: 't.select', origem: 'filtro', valor: 'semana' } }, { a: 'select', dados: { a: 't.select', valor: 'on', marcado: true } }], '<select> e caixa com data-a disparam na mudança, com dados.valor e dados.marcado');
      // linha clicável
      await page.click('.dx-tabela tbody tr:nth-child(2) td:first-child');
      igual(await chamadas(), [{ a: 'linha', dados: { a: 't.linha', id: '2', casoId: '502' } }], 'linha clicável da tabela chama a ação com os dados');
      await page.click('.dx-tabela tbody tr:nth-child(1) .t-dentro');
      igual(await chamadas(), [{ a: 'dentro', dados: { a: 't.dentro', id: '1' } }], 'botão dentro da linha não aciona a linha');
      await page.focus('.dx-tabela tbody tr:nth-child(1)');
      await page.keyboard.press('Enter');
      igual((await chamadas()).map((c) => c.a), ['linha'], 'linha clicável funciona pelo teclado');
      igual(await page.evaluate(() => { try { DX.acao('t.simples', () => {}); return 'aceitou'; } catch (e) { return 'recusou'; } }), 'recusou', 'registrar a mesma ação duas vezes é erro');
      igual(await page.evaluate(() => { try { DX.acao('dx.menu', () => {}); return 'aceitou'; } catch (e) { return 'recusou'; } }), 'recusou', 'nomes "dx." são reservados à casca');

      // formulário
      await page.click('#f1-b');
      await page.waitForFunction(() => window.__t.chamadas.length === 1);
      const esperado = { nome: 'Ana C. Prado', urgente: true, aceite: false, teses: ['trabalhista', 'defesa'], unica: ['a'], pri: 'P2', semradio: '', adv: '905', multi: ['a', 'c'], valor: '1500.50', obs: 'texto com espaços', id: '55', tel: ['1', '2'], modo: 'rascunho' };
      igual((await page.evaluate(() => window.__t.chamadas[0])).campos, esperado, 'DX.form entrega os campos como objeto (caixa → booleano; vários → lista; texto aparado; botão de envio)');
      igual(await page.evaluate(() => [document.getElementById('f1-b').disabled, document.getElementById('f1-c').disabled, document.getElementById('f1-b').classList.contains('dx-ocupado'), document.getElementById('f1-c').classList.contains('dx-ocupado'), document.getElementById('f1').getAttribute('aria-busy')]), [true, true, true, false, 'true'], 'durante o envio os botões ficam desabilitados e o que foi clicado gira');
      await page.evaluate(() => { const f = document.getElementById('f1'); f.requestSubmit(); f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
      igual(await page.evaluate(() => window.__t.chamadas.length), 1, 'envio repetido durante o envio é ignorado');
      await page.evaluate(() => window.__t.soltarForm());
      await page.waitForFunction(() => !document.getElementById('f1-b').disabled);
      await chamadas();
      await page.click('#f1-c');
      await page.waitForFunction(() => window.__t.chamadas.length === 1);
      igual((await page.evaluate(() => window.__t.chamadas[0])).campos.modo, 'final', 'o valor do botão clicado entra nos campos');
      await page.evaluate(() => window.__t.soltarForm());
      await page.waitForFunction(() => !document.getElementById('f1-b').disabled);
      igual(await page.evaluate(() => DX.valores(document.getElementById('f1')).teses), ['trabalhista', 'defesa'], 'DX.valores lê o formulário sem enviar');
      const url = page.url();
      await page.click('#f2-b');
      await page.waitForTimeout(150);
      igual(page.url(), url, 'formulário sem data-f não recarrega a página');
      await page.click('#f3-b');
      await page.waitForSelector('#dx-avisos .dx-aviso.erro');
      igual(await avisos(page), [{ texto: 'Formulário recusado pelo servidor.', erro: true }], 'erro no envio vira aviso');
      await limparAvisos(page);
      await page.click('#f4-b');
      igual(await avisos(page), [{ texto: 'Este formulário ainda não está disponível.', erro: true }], 'formulário sem registro avisa');
    }, { hash: '#t-acoes' });

    await secao('formulários: a casca confere os campos antes de entregar', async (s) => {
      const { page } = s;
      const erros = () => page.evaluate(() => Object.fromEntries(Array.from(document.querySelectorAll('#f5 [data-campo]')).filter((c) => !c.querySelector('.dx-erro').hidden).map((c) => [c.dataset.campo, c.querySelector('.dx-erro').textContent])));
      const chamadas = () => page.evaluate(() => window.__t.chamadas.splice(0));
      const dez10 = await page.evaluate(() => DX.fmt.data('2026-12-10'));
      igual(await page.evaluate(() => [document.getElementById('f5').noValidate, document.getElementById('f5').hasAttribute('data-dx-confere'), document.getElementById('f6').hasAttribute('data-dx-confere')]), [true, true, false], 'DX.montar troca o balão do navegador pela conferência da casca (menos onde a tela escreveu novalidate)');
      await page.click('#f5-b');
      igual([await erros(), await chamadas(), await avisos(page)], [{ nome: 'Preencha este campo.', adv: 'Escolha uma opção.', tese: 'Escolha uma opção.', docs: 'Escolha pelo menos uma opção.', aceite: 'Marque esta opção para continuar.' }, [], [{ texto: 'Código da pasta: preencha este campo.', erro: true }]],
        'envio vazio: cada obrigatório mostra o seu erro, o opcional vazio e o campo escondido não; campo escrito à mão vira aviso; nada é entregue');
      igual(await page.evaluate(() => [document.activeElement.name, document.activeElement.getAttribute('aria-invalid'), document.getElementById('f5-solto').getAttribute('aria-invalid'), document.querySelector('#f5 [data-campo="tese"] input').getAttribute('aria-invalid')]), ['nome', 'true', 'true', 'true'], 'o foco vai para o primeiro campo com erro; todos ficam marcados como inválidos');
      await limparAvisos(page);
      await page.mouse.move(2, 2);
      await foto(page, 'formulario-com-erros', { inteira: false, seletor: '#tela .dx-cartao' });
      await page.keyboard.type('Ana C. Prado');
      igual(Object.keys(await erros()).sort(), ['aceite', 'adv', 'docs', 'tese'], 'ao digitar, o erro daquele campo some na hora (os outros ficam)');
      await page.fill('#f5 [name=email]', 'ana.prado');
      await page.fill('#f5 [name=motivo]', '  curto ');
      await page.fill('#f5 [name=parcelas]', '0');
      await page.fill('#f5 [name=valor]', '50,00');
      await page.fill('#f5 [name=data]', '2026-12-11');
      await page.check('#f5 [name=tese][value="Revisional bancária"]');
      await page.check('#f5 [name=docs][value="CTPS"]');
      await page.selectOption('#f5 [name=adv]', '905');
      await page.check('#f5 [name=aceite]');
      await page.fill('#f5-solto', 'SOL-2026-0981');
      igual(await page.evaluate(() => document.getElementById('f5-solto').hasAttribute('aria-invalid')), false, 'o campo escrito à mão também perde a marca ao ser corrigido');
      await page.click('#f5-b');
      igual([await erros(), await chamadas(), await avisos(page), await page.evaluate(() => document.activeElement.name)], [{ email: 'Informe um e-mail válido.', parcelas: 'O valor mínimo é 1.', valor: 'O valor mínimo é 100.', data: `A data não pode passar de ${dez10}.`, motivo: 'Escreva pelo menos 10 caracteres.' }, [], [], 'email'],
        'e-mail, mínimo de número, mínimo em reais, data máxima e mínimo de caracteres, com mensagem em português embaixo de cada campo');
      await page.fill('#f5 [name=parcelas]', '');
      await page.type('#f5 [name=parcelas]', 'e');
      await page.fill('#f5 [name=valor]', 'abc');
      await page.click('#f5-b');
      igual([(await erros()).parcelas, (await erros()).valor], ['Informe um número.', 'Informe um número.'], 'o que não é número é recusado (campo numérico e campo em reais)');
      await page.fill('#f5 [name=parcelas]', '49');
      await page.fill('#f5 [name=valor]', '600.000,00');
      await page.click('#f5-b');
      igual([(await erros()).parcelas, (await erros()).valor, await chamadas()], ['O valor máximo é 48.', 'O valor máximo é 500.000.', []], 'máximo de número e máximo em reais');
      await page.fill('#f5 [name=email]', 'ana.prado@email.com');
      await page.fill('#f5 [name=motivo]', '  Cliente pediu mais prazo  ');
      await page.fill('#f5 [name=parcelas]', '12');
      await page.fill('#f5 [name=valor]', '2.500');
      await page.fill('#f5 [name=data]', '2026-12-09');
      await page.click('#f5-b');
      await page.waitForFunction(() => window.__t.chamadas.length === 1);
      igual([await erros(), await chamadas()], [{}, [{ a: 'conferido', campos: { nome: 'Ana C. Prado', email: 'ana.prado@email.com', parcelas: '12', valor: '2.500', data: '2026-12-09', adv: '905', tese: 'Revisional bancária', docs: ['CTPS'], motivo: 'Cliente pediu mais prazo', aceite: true, escondido: '', codigo: 'SOL-2026-0981', modo: 'final' } }]],
        'com tudo certo a função recebe os campos ("2.500" em reais vale dois mil e quinhentos)');
      await page.fill('#f5 [name=nome]', '');
      await page.click('#f5-r');
      await page.waitForFunction(() => window.__t.chamadas.length === 1);
      igual([(await chamadas())[0].campos.modo, await erros()], ['rascunho', {}], 'botão com semConferir envia sem conferir');
      // Enter dentro do campo (envio sem clicar no botão) passa pela mesma conferência
      await page.focus('#f7-p');
      await page.keyboard.press('Enter');
      igual([await chamadas(), await avisos(page), await page.evaluate(() => [document.activeElement.id, document.getElementById('f7-p').getAttribute('aria-invalid')])], [[], [{ texto: 'Número do protocolo: preencha este campo.', erro: true }], ['f7-p', 'true']], 'Enter num campo vazio e obrigatório não entrega: avisa e mantém o foco');
      await limparAvisos(page);
      await page.keyboard.type('123');
      await page.keyboard.press('Enter');
      igual([await chamadas(), await avisos(page)], [[], [{ texto: 'Número do protocolo: escreva pelo menos 5 caracteres.', erro: true }]], 'atributos do HTML (minlength) valem nos campos escritos à mão');
      await limparAvisos(page);
      await page.keyboard.type('45-6');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => window.__t.chamadas.length === 1);
      igual([(await chamadas())[0].campos, await avisos(page)], [{ protocolo: '12345-6' }, []], 'corrigido, o Enter entrega');
      await page.click('#f6-b');
      await page.waitForFunction(() => window.__t.chamadas.length === 1);
      igual((await chamadas())[0].campos, { x: '' }, 'formulário com novalidate escrito pela tela é entregue como está');
      igual(await page.evaluate(() => { const f = document.getElementById('f5'); DX.erroCampo(f, 'data', 'Passou do prazo fatal.'); const c = f.querySelector('[data-campo="data"]'); const antes = c.querySelector('.dx-erro').textContent; c.querySelector('input').dispatchEvent(new Event('input', { bubbles: true })); return [antes, c.querySelector('.dx-erro').hidden]; }), ['Passou do prazo fatal.', true], 'erro posto pela tela com DX.erroCampo também some quando a pessoa mexe no campo');
    }, { perfil: 'coord_adm', hash: '#t-form' });

    await secao('modal, confirmar e perguntar', async (s) => {
      const { page } = s;
      const aberto = () => page.evaluate(() => document.querySelectorAll('.dx-modal').length);
      await page.click('#b-modal');
      igual(await page.evaluate(() => { const m = document.querySelector('.dx-modal'); return [m.getAttribute('role'), m.getAttribute('aria-modal'), document.getElementById(m.getAttribute('aria-labelledby')).textContent, document.activeElement.id, document.getElementById('dx-raiz').inert]; }), ['dialog', 'true', 'Checklist de protocolo', 'm-a', true], 'modal com papel de diálogo, título, foco no primeiro campo e o fundo inerte');
      await foto(page, 'modal-simples', { inteira: false });
      const focos = [];
      for (let i = 0; i < 7; i++) { await page.keyboard.press('Tab'); focos.push(await page.evaluate(() => (document.querySelector('.dx-modal').contains(document.activeElement) ? document.activeElement.id || document.activeElement.className : 'FORA'))); }
      igual(focos, ['m-b', 'm-c', 'm-d', 'dx-modal-x', 'm-a', 'm-b', 'm-c'], 'Tab dá a volta dentro do modal');
      await page.focus('.dx-modal-x');
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Shift+Tab');
      igual(await page.evaluate(() => document.activeElement.id), 'm-a', 'Shift+Tab também fica dentro');
      await page.keyboard.press('Shift+Tab');
      igual(await page.evaluate(() => document.activeElement.className), 'dx-modal-x', 'do primeiro, Shift+Tab vai ao último');
      await page.keyboard.press('Escape');
      igual([await aberto(), await page.evaluate(() => [document.activeElement.id, document.getElementById('dx-raiz').inert, window.__t.modalFechou])], [0, ['b-modal', false, 1]], 'Esc fecha, devolve o foco a quem abriu e chama aoFechar');
      await page.click('#b-modal');
      await page.mouse.click(8, 8);
      igual(await aberto(), 0, 'clique fora fecha');
      await page.click('#b-modal');
      await page.click('.dx-modal h2');
      await page.mouse.move(700, 450); await page.mouse.down(); await page.mouse.move(8, 8); await page.mouse.up();
      igual(await aberto(), 1, 'clique dentro (ou arrasto que termina fora) não fecha');
      await page.click('.dx-modal-x');
      igual(await aberto(), 0, 'o X fecha');
      // clique duplo no botão que abre o modal: o segundo aperto cai no fundo que acabou de aparecer e não pode fechar o modal
      await page.dblclick('#b-modal');
      igual(await aberto(), 1, 'clique duplo no botão que abre o modal deixa o modal aberto');
      await page.mouse.click(8, 8);
      igual(await aberto(), 0, 'depois do clique duplo, um clique fora ainda fecha');
      // modal aberto por ação async (o botão fica ocupado e perde o foco): ao fechar, o foco volta ao botão, não ao body
      await page.evaluate(() => {
        DX.acao('t.modal-lento', async () => { await new Promise((ok) => setTimeout(ok, 60)); DX.modal('Depois do servidor', DX.H`<p>Resposta.</p>`); });
        const b = document.createElement('button'); b.type = 'button'; b.id = 'b-modal-lento'; b.className = 'dx-bt'; b.dataset.a = 't.modal-lento'; b.textContent = 'Lento';
        document.getElementById('b-modal').after(b);
      });
      await page.click('#b-modal-lento');
      await page.waitForSelector('.dx-modal');
      await page.waitForFunction(() => !document.getElementById('b-modal-lento').disabled);
      await page.keyboard.press('Escape');
      igual([await aberto(), await page.evaluate(() => document.activeElement.id)], [0, 'b-modal-lento'], 'modal aberto por ação async: Esc fecha e o foco volta ao botão que abriu');
      await page.evaluate(() => {
        DX.acao('t.modal-espera', async () => { await new Promise((ok) => setTimeout(ok, 30)); DX.modal('Ainda ocupado', DX.H`<p>…</p>`); await new Promise((ok) => { window.__soltar = ok; }); });
        const b = document.createElement('button'); b.type = 'button'; b.id = 'b-modal-espera'; b.className = 'dx-bt'; b.dataset.a = 't.modal-espera'; b.textContent = 'Espera';
        document.getElementById('b-modal-lento').after(b);
      });
      await page.click('#b-modal-espera');
      await page.waitForSelector('.dx-modal');
      await page.keyboard.press('Escape');
      await page.evaluate(() => window.__soltar());
      await page.waitForFunction(() => !document.getElementById('b-modal-espera').disabled);
      igual(await page.evaluate(() => document.activeElement.id), 'b-modal-espera', 'modal fechado com o botão ainda ocupado: o foco volta a ele quando a ação termina');
      await page.evaluate(() => { document.getElementById('b-modal-lento').remove(); document.getElementById('b-modal-espera').remove(); });
      // modal fixo
      await page.evaluate(() => { window.__m = DX.modal('Processando', DX.H`<p>Aguarde o Bitrix24…</p><button id="m-ok" type="button" class="dx-bt">Ok</button>`, { fixo: true, largura: 'pequena' }); });
      await page.keyboard.press('Escape');
      await page.mouse.click(8, 8);
      igual([await aberto(), await page.evaluate(() => [!!document.querySelector('.dx-modal-x'), window.__m.style.maxWidth, window.__m.classList.contains('dx-modal')])], [1, [false, '420px', true]], 'modal fixo não fecha com Esc nem clique fora, não tem X; DX.modal devolve o elemento');
      // empilhados
      await page.evaluate(() => { window.__c = DX.confirmar('Tem certeza?'); });
      igual([await aberto(), await page.evaluate(() => document.querySelector('.dx-modal-fundo').inert)], [2, true], 'um modal sobre o outro: o de baixo fica inerte');
      await page.keyboard.press('Escape');
      igual([await aberto(), await page.evaluate(() => window.__c)], [1, false], 'Esc fecha só o de cima');
      await page.evaluate(() => DX.fecharModal());
      igual(await aberto(), 0, 'DX.fecharModal fecha');
      // DX.fecharModais: todos de uma vez (ex.: salvou no modal de cima e o de baixo também tem de sair)
      await page.click('#b-modal');
      await page.evaluate(() => { window.__c = DX.confirmar('Registrar o protocolo?'); });
      igual(await aberto(), 2, 'dois modais abertos, um sobre o outro');
      await page.evaluate(() => DX.fecharModais());
      igual([await aberto(), await page.evaluate(async () => [await window.__c, window.__t.modalFechou, document.getElementById('dx-raiz').inert, document.activeElement.id])], [0, [false, 1, false, 'b-modal']], 'DX.fecharModais fecha os dois com uma chamada: o confirmar responde false, o de baixo chama aoFechar e o foco volta a quem abriu');
      igual(await page.evaluate(() => { DX.fecharModais(); return document.querySelectorAll('.dx-modal').length; }), 0, 'DX.fecharModais sem modal aberto não faz nada');
      // navegar fecha o modal
      await page.click('#b-modal');
      await ir(page, '#t-rapida');
      igual(await aberto(), 0, 'navegar para outra tela fecha os modais');
      await ir(page, '#t-acoes');

      // confirmar
      const confirma = async (op, gesto) => { await page.evaluate((o) => { window.__c = DX.confirmar('Cancelar este prazo?', o).then((v) => { window.__cv = v; return v; }); window.__cv = 'pendente'; }, op); await gesto(); return page.evaluate(() => window.__c); };
      igual(await page.evaluate(() => { const p = DX.confirmar('x'); const r = p instanceof Promise; DX.fecharModal(); return r; }), true, 'DX.confirmar devolve Promise');
      igual(await confirma({}, () => page.click('[data-dx-sim]')), true, 'confirmar: botão "Confirmar" → true');
      igual(await confirma({}, () => page.click('[data-dx-nao]')), false, 'confirmar: "Cancelar" → false');
      igual(await confirma({}, () => page.keyboard.press('Escape')), false, 'confirmar: Esc → false');
      igual(await confirma({}, () => page.mouse.click(8, 8)), false, 'confirmar: clique fora → false');
      igual(await confirma({}, () => page.keyboard.press('Enter')), true, 'confirmar pelo teclado: Enter confirma (foco no botão principal)');
      igual(await confirma({ perigo: true }, () => page.keyboard.press('Enter')), false, 'confirmar perigoso: o foco começa em "Cancelar"');
      igual(await confirma({ perigo: true }, async () => { await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); }), true, 'confirmar perigoso pelo teclado: Tab e Enter confirmam');
      await page.evaluate(() => { window.__c = DX.confirmar('Cancelar o prazo “Emenda à inicial · Maria A. Souza”?', { perigo: true, titulo: 'Cancelar prazo', botao: 'Cancelar prazo', cancelar: 'Manter' }); });
      igual(await page.evaluate(() => [document.querySelector('.dx-modal').getAttribute('role'), document.querySelector('.dx-modal h2').textContent, document.querySelector('[data-dx-sim]').textContent, document.querySelector('[data-dx-nao]').textContent]), ['alertdialog', 'Cancelar prazo', 'Cancelar prazo', 'Manter'], 'confirmar aceita título e rótulos');
      await foto(page, 'confirmar', { inteira: false });
      await page.keyboard.press('Escape');

      // perguntar
      const CAMPOS = [{ nome: 'data', rotulo: 'Nova data', tipo: 'data', obrigatorio: true, max: '2026-12-10' }, { nome: 'motivo', rotulo: 'Motivo', tipo: 'area', obrigatorio: true, min: 10 }, { nome: 'tipo', rotulo: 'Prioridade', tipo: 'selecao', opcoes: ['P1', 'P2'], valor: 'P2' }, { nome: 'valor', rotulo: 'Multa', tipo: 'dinheiro', min: 1 }, { nome: 'avisar', rotulo: 'Avisar o coordenador', tipo: 'caixa' }, { nome: 'aceite', rotulo: 'Li e concordo', tipo: 'caixa', obrigatorio: true }];
      const pergunta = (op) => page.evaluate(([c, o]) => { window.__pv = 'pendente'; window.__c = DX.perguntar('Reagendar prazo', c, o).then((v) => { window.__pv = v; return v; }); }, [CAMPOS, op || { botao: 'Reagendar' }]);
      const errosDoForm = () => page.evaluate(() => Object.fromEntries(Array.from(document.querySelectorAll('.dx-pergunta [data-campo]')).filter((c) => !c.querySelector('.dx-erro').hidden).map((c) => [c.dataset.campo, c.querySelector('.dx-erro').textContent])));
      const dez10 = await page.evaluate(() => DX.fmt.data('2026-12-10'));          // com o ano, se o roteiro rodar depois de 2026
      await pergunta();
      igual(await page.evaluate(() => [document.querySelector('.dx-pergunta button[type=submit]').textContent, document.activeElement.name, document.querySelector('.dx-pergunta').noValidate]), ['Reagendar', 'data', true], 'perguntar: botão com o rótulo pedido e foco no primeiro campo');
      await page.click('.dx-pergunta button[type=submit]');
      igual([await errosDoForm(), await aberto(), await page.evaluate(() => [window.__pv, document.activeElement.name])], [{ data: 'Preencha este campo.', motivo: 'Preencha este campo.', aceite: 'Marque esta opção para continuar.' }, 1, ['pendente', 'data']], 'perguntar não fecha sem os obrigatórios: mostra o erro em cada campo e foca o primeiro');
      await foto(page, 'perguntar-com-erro', { inteira: false });
      await page.fill('.dx-pergunta [name=data]', '2026-12-15');
      await page.fill('.dx-pergunta [name=motivo]', '  curto  ');
      await page.fill('.dx-pergunta [name=valor]', 'abc');
      await page.check('.dx-pergunta [name=aceite]');
      await page.click('.dx-pergunta button[type=submit]');
      igual(await errosDoForm(), { data: `A data não pode passar de ${dez10}.`, motivo: 'Escreva pelo menos 10 caracteres.', valor: 'Informe um número.' }, 'perguntar confere mínimo de caracteres, data máxima e número');
      await page.fill('.dx-pergunta [name=data]', '2026-12-09');
      await page.fill('.dx-pergunta [name=motivo]', '  Cliente pediu mais prazo  ');
      await page.fill('.dx-pergunta [name=valor]', '0,50');
      await page.click('.dx-pergunta button[type=submit]');
      igual(await errosDoForm(), { valor: 'O valor mínimo é 1.' }, 'perguntar confere valor mínimo; os erros corrigidos somem');
      await page.fill('.dx-pergunta [name=valor]', '2.500,00');
      await page.click('.dx-pergunta button[type=submit]');
      igual([await page.evaluate(() => window.__c), await aberto()], [{ data: '2026-12-09', motivo: 'Cliente pediu mais prazo', tipo: 'P2', valor: '2.500,00', avisar: false, aceite: true }, 0], 'perguntar devolve os valores (texto aparado) e fecha');
      await pergunta();
      await page.keyboard.press('Escape');
      igual(await page.evaluate(() => window.__c), null, 'perguntar: Esc → null');
      await pergunta();
      igual(await page.evaluate(() => [document.querySelector('.dx-modal').style.maxWidth, document.querySelector('.dx-pergunta [data-dx-nao]').textContent, document.querySelector('.dx-pergunta button[type=submit]').className]), ['560px', 'Cancelar', 'dx-bt p'], 'perguntar sem opções: largura média, "Cancelar" e botão principal azul');
      await page.click('.dx-pergunta [data-dx-nao]');
      igual(await page.evaluate(() => window.__c), null, 'perguntar: "Cancelar" → null');
      // as opções da documentação: cancelar (rótulo do não), perigo (envio vermelho), largura (como em DX.modal) e texto
      await page.evaluate(() => { window.__c = DX.perguntar('Excluir modelo do acervo', [{ nome: 'motivo', rotulo: 'Motivo', obrigatorio: true }], { botao: 'Excluir', cancelar: 'Manter', perigo: true, largura: 'grande', texto: 'O arquivo sai do acervo para todos.' }); });
      igual(await page.evaluate(() => { const m = document.querySelector('.dx-modal'), e = m.querySelector('button[type=submit]'); return [m.style.maxWidth, m.querySelector('[data-dx-nao]').textContent, e.textContent, e.className, m.querySelector('.dx-pergunta > .dx-confirma').textContent]; }), ['760px', 'Manter', 'Excluir', 'dx-bt perigo cheio', 'O arquivo sai do acervo para todos.'], 'perguntar aceita cancelar, perigo, largura e texto');
      await page.click('.dx-pergunta [data-dx-nao]');
      igual(await page.evaluate(() => window.__c), null, 'perguntar: o "não" com outro rótulo também devolve null');
      // só pelo teclado
      await page.evaluate(() => { window.__c = DX.perguntar('Devolver à parceira', [{ nome: 'quem', rotulo: 'Para quem', obrigatorio: true }, { nome: 'texto', rotulo: 'Orientação', tipo: 'area', obrigatorio: true, min: 10 }], { botao: 'Devolver' }); });
      await page.keyboard.press('Enter');
      igual([await errosDoForm(), await aberto()], [{ quem: 'Preencha este campo.', texto: 'Preencha este campo.' }, 1], 'perguntar pelo teclado: Enter vazio não fecha');
      await page.keyboard.type('Revisa Mais');
      await page.keyboard.press('Tab');
      await page.keyboard.type('Faltam os extratos de 2024.');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      igual(await page.evaluate(() => window.__c), { quem: 'Revisa Mais', texto: 'Faltam os extratos de 2024.' }, 'perguntar pelo teclado: digitar, Tab até o botão e Enter');
      // enviar com o modal aberto
      await page.evaluate(() => { window.__tentativas = 0; window.__c = DX.perguntar('Baixa do prazo', [{ nome: 'protocolo', rotulo: 'Protocolo', obrigatorio: true, valor: '123' }], { enviar: async (v) => { window.__tentativas++; if (window.__tentativas < 2) throw new Error('O Bitrix24 recusou o protocolo ' + v.protocolo + '.'); } }); });
      await page.click('.dx-pergunta button[type=submit]');
      await page.waitForSelector('.dx-pergunta-e:not([hidden])');
      igual([await page.textContent('.dx-pergunta-e'), await aberto(), await page.inputValue('.dx-pergunta [name=protocolo]')], ['O Bitrix24 recusou o protocolo 123.', 1, '123'], 'perguntar com "enviar": o erro aparece dentro do modal e nada se perde');
      await page.click('.dx-pergunta button[type=submit]');
      igual(await page.evaluate(() => window.__c), { protocolo: '123' }, 'na segunda tentativa conclui e fecha');
    }, { hash: '#t-acoes' });

    await secao('DX.arquivo, DX.csv e DX.baixar', async (s) => {
      const { page } = s;
      page.on('filechooser', () => {});                                     // sem ninguém escutando, o navegador sem janela cancela a escolha na hora
      const escolher = async (arquivo) => { const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#b-arquivo')]); await fc.setFiles(arquivo); };
      const estadoDoArquivo = () => page.evaluate(() => ({ arquivo: window.__t.arquivo, erro: window.__t.arquivoErro, entradas: document.querySelectorAll('input[data-dx-arquivo]').length, ocupado: document.getElementById('b-arquivo').disabled }));
      await escolher({ name: 'Contrato.PDF', mimeType: 'application/pdf', buffer: PDF_DE_TESTE });
      await page.waitForFunction(() => window.__t.arquivo !== undefined);
      igual(await estadoDoArquivo(), { arquivo: { nome: 'Contrato.PDF', base64: PDF_DE_TESTE.toString('base64'), tamanho: PDF_DE_TESTE.length, tipo: 'application/pdf' }, erro: '', entradas: 0, ocupado: false }, 'DX.arquivo lê o PDF e devolve { nome, base64, tamanho }');
      await escolher({ name: 'nota.txt', mimeType: 'text/plain', buffer: Buffer.from('texto') });
      await page.waitForFunction(() => window.__t.arquivoErro);
      igual([await estadoDoArquivo(), await avisos(page)], [{ erro: 'Envie o arquivo em PDF.', entradas: 0, ocupado: false }, [{ texto: 'Envie o arquivo em PDF.', erro: true }]], 'tipo errado é recusado com mensagem');
      await limparAvisos(page);
      await escolher({ name: 'falso.pdf.exe', mimeType: 'application/pdf', buffer: PDF_DE_TESTE });
      await page.waitForFunction(() => window.__t.arquivoErro);
      igual((await estadoDoArquivo()).erro, 'Envie o arquivo em PDF.', 'vale a extensão de verdade (o fim do nome)');
      await limparAvisos(page);
      // tamanho: pelo input escondido, com setInputFiles
      await page.click('#b-arquivo');
      await page.waitForSelector('input[data-dx-arquivo]', { state: 'attached' });
      igual(await page.evaluate(() => { const i = document.querySelector('input[data-dx-arquivo]'); return [i.accept, i.hidden, i.multiple]; }), ['.pdf', true, false], 'o seletor de arquivo é um input escondido com o tipo aceito');
      await page.setInputFiles('input[data-dx-arquivo]', { name: 'grande.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(1024 * 1024 + 10, 37) });
      await page.waitForFunction(() => window.__t.arquivoErro);
      igual(await estadoDoArquivo(), { erro: 'O arquivo passa de 1 MB.', entradas: 0, ocupado: false }, 'arquivo acima do limite é recusado');
      await limparAvisos(page);
      await page.click('#b-arquivo');
      await page.waitForSelector('input[data-dx-arquivo]', { state: 'attached' });
      await page.setInputFiles('input[data-dx-arquivo]', { name: 'vazio.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(0) });
      await page.waitForFunction(() => window.__t.arquivoErro);
      igual((await estadoDoArquivo()).erro, 'O arquivo está vazio.', 'arquivo vazio é recusado');
      await limparAvisos(page);
      await page.click('#b-arquivo');
      await page.waitForSelector('input[data-dx-arquivo]', { state: 'attached' });
      await page.evaluate(() => document.querySelector('input[data-dx-arquivo]').dispatchEvent(new Event('cancel')));
      await page.waitForFunction(() => window.__t.arquivo === null);
      igual(await estadoDoArquivo(), { arquivo: null, erro: '', entradas: 0, ocupado: false }, 'desistir da escolha devolve null');

      // CSV
      const [csv] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => DX.csv('prazos de março', ['Cliente', 'Valor', 'Obs'], [['Ana "A" Prado', 1234.5, '=SOMA(A1)'], ['José; Silva', -3, '+55 51'], ['Linha\nquebrada', null, '@x'], [true, 0, '-1'], [DX.H`<b>Negrito</b>`, undefined, '\tTab']]))]);
      const bytes = fs.readFileSync(await csv.path());
      igual(csv.suggestedFilename(), 'prazos de março.csv', 'DX.csv põe a extensão .csv e mantém os acentos do nome');
      igual([bytes[0], bytes[1], bytes[2]], [0xef, 0xbb, 0xbf], 'CSV começa com BOM (o Excel lê os acentos)');
      igual(bytes.slice(3).toString('utf8'), ['"Cliente";"Valor";"Obs"', '"Ana ""A"" Prado";"1234,5";"\'=SOMA(A1)"', '"José; Silva";"-3";"\'+55 51"', '"Linha\nquebrada";"";"\'@x"', '"sim";"0";"\'-1"', '"Negrito";"";"\'\tTab"'].join('\r\n'), 'CSV com ; , aspas dobradas, vírgula decimal e fórmula neutralizada (= + - @)');
      // baixar
      await page.evaluate(() => { sessionStorage.setItem('dx.demo', '1'); });
      const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => DX.baixar('/api/arquivo?id=7'))]);
      igual([dl.suggestedFilename(), fs.readFileSync(await dl.path()).equals(PDF_DE_TESTE)], ['Petição inicial.pdf', true], 'DX.baixar usa o nome do Content-Disposition (UTF-8) e grava os bytes');
      const pd = ultimo(pedidosDe(s, '/api/arquivo'));
      igual([pd.metodo, pd.cab['x-dx-demo'], pd.consulta], ['GET', '1', '?id=7'], 'o pedido do arquivo leva os cabeçalhos do modo de exibição');
      const [dl2] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => DX.baixar('/api/arquivo?id=7', 'meu/arquivo:final.pdf'))]);
      igual(dl2.suggestedFilename(), 'meu_arquivo_final.pdf', 'nome sugerido é usado (sem caracteres de caminho)');
      s.tolerados.push(/Failed to load resource/);
      igual(await page.evaluate(() => DX.baixar('/api/arquivo?id=404').then(() => 'baixou', (e) => e.message + '|' + e.status)), 'Arquivo não encontrado.|404', 'erro ao baixar vira Error com a mensagem do servidor');
      await page.evaluate(() => { sessionStorage.removeItem('dx.demo'); });
    }, { hash: '#t-acoes' });

    await secao('DX.api', async (s) => {
      const { page, estado } = s;
      s.tolerados.push(/Failed to load resource/);
      igual(await page.evaluate(() => DX.api('/api/eco', { id: 12, texto: 'ação' })), { ok: true, metodo: 'POST', corpo: { id: 12, texto: 'ação' } }, 'com corpo é POST em JSON');
      let p = ultimo(pedidosDe(s, '/api/eco'));
      igual([p.metodo, p.cab['content-type'], p.cab['x-dx'], p.cab.accept, p.corpo], ['POST', 'application/json', '1', 'application/json', '{"id":12,"texto":"ação"}'], 'POST leva Content-Type: application/json e X-DX: 1');
      await page.evaluate(() => DX.api(DX.url('/api/eco', { de: '2026-12-01', vazio: '', nulo: null, lista: ['a', 'b'], texto: 'a b&c' })));
      p = ultimo(pedidosDe(s, '/api/eco'));
      igual([p.metodo, p.consulta, 'x-dx' in p.cab, 'content-type' in p.cab, p.corpo], ['GET', '?de=2026-12-01&lista=a&lista=b&texto=a+b%26c', false, false, null], 'sem corpo é GET, sem X-DX; DX.url monta a consulta');
      const falha = (caminho, corpo) => page.evaluate(([c, b]) => DX.api(c, b).then(() => 'respondeu', (e) => [e.message, e.status, e instanceof Error]), [caminho, corpo]);
      estado.respostas['/api/falha'] = (ped) => ({ status: ped.metodo === 'POST' ? 400 : 500, corpo: { erro: 'Informe o motivo com pelo menos 10 caracteres.' } });
      igual(await falha('/api/falha', {}), ['Informe o motivo com pelo menos 10 caracteres.', 400, true], 'resposta de erro vira Error com a mensagem do servidor (corpo.erro) e o status');
      estado.respostas['/api/falha'] = () => ({ bruto: { status: 500, contentType: 'text/html', body: '<h1>erro</h1>' } });
      igual(await falha('/api/falha'), ['O servidor não conseguiu concluir. Tente de novo.', 500, true], 'erro sem JSON vira mensagem genérica');
      estado.respostas['/api/falha'] = () => ({ status: 403, corpo: {} });
      igual(await falha('/api/falha'), ['Você não tem acesso a esta função.', 403, true], 'erro 403 sem mensagem');
      estado.respostas['/api/falha'] = () => ({ status: 422, corpo: { erro: { codigo: 1 } } });
      igual(await falha('/api/falha'), ['Não foi possível concluir. Tente de novo.', 422, true], 'corpo.erro que não é texto não vira mensagem');
      estado.respostas['/api/falha'] = () => 'abortar';
      igual(await falha('/api/falha'), ['Sem conexão com o servidor.', 0, true], 'sem rede: "Sem conexão com o servidor."');
      estado.respostas['/api/falha'] = () => ({ bruto: { status: 200, contentType: 'text/html', body: '<html>página de login</html>' } });
      igual(await falha('/api/falha'), ['O servidor respondeu de um jeito inesperado. Tente de novo.', 200, true], 'resposta 200 que não é JSON é erro');
      const fora = await page.evaluate(() => Promise.all(['https://mal.exemplo.com/api/x', '//mal.exemplo.com/x', 'api/eu', '/\\mal.exemplo.com'].map((c) => DX.api(c).then(() => 'chamou', () => 'recusou'))));
      igual(fora, ['recusou', 'recusou', 'recusou', 'recusou'], 'DX.api só chama o próprio servidor');
      // POST que falha não mexe nos selos; POST que dá certo, sim
      await page.waitForTimeout(700);                                       // os POST de cima ainda têm uma atualização de selos agendada
      const n = pedidosDe(s, '/api/selos').length;
      estado.respostas['/api/falha'] = () => ({ status: 500, corpo: { erro: 'x' } });
      await falha('/api/falha', {});
      await page.waitForTimeout(700);
      igual(pedidosDe(s, '/api/selos').length, n, 'POST que falha não atualiza os selos');
      await page.evaluate(() => Promise.all([DX.api('/api/eco', {}), DX.api('/api/eco', {}), DX.api('/api/eco', {})]));
      await page.waitForTimeout(700);
      igual(pedidosDe(s, '/api/selos').length, n + 1, 'POST que dá certo atualiza os selos pouco depois (três seguidos, uma atualização só)');
      igual(await page.evaluate(() => [DX.conexao('bitrix'), DX.conexao('asaas'), DX.conexao('nao-existe'), DX.pode('prazos'), DX.pode('prazos', 'editar'), DX.pode('prazos', 'total'), DX.pode('dre'), DX.nivel('acordos'), DX.nivel('dre')]), [true, false, false, true, true, false, false, 'proprios', ''], 'DX.conexao, DX.pode e DX.nivel leem DX.eu');
    }, { perfil: 'advogado', hash: '#t-rapida' });

    await secao('modo de exibição: exemplo, persona e "ver como"', async (s) => {
      const { page, estado } = s;
      const chaves = () => page.evaluate(() => [sessionStorage.getItem('dx.demo'), sessionStorage.getItem('dx.persona'), sessionStorage.getItem('dx.como')]);
      const modo = (p) => [p.cab['x-dx-demo'] || null, p.cab['x-dx-persona'] || null, p.cab['x-dx-como'] || null];
      const faixa = () => page.evaluate(() => { const f = document.getElementById('dx-faixa'); return f.hidden ? null : { texto: f.querySelector('strong').textContent, classe: f.className, botoes: Array.from(f.querySelectorAll('button')).map((b) => b.textContent) }; });
      igual(await page.evaluate(() => ({ chave: document.querySelector('.dx-chave input').checked, chaveTexto: document.querySelector('.dx-chave').textContent.trim(), selects: Array.from(document.querySelectorAll('.dx-msel')).map((x) => x.options[0].textContent), como: Array.from(document.querySelectorAll('[data-a="dx.modo.como"] option')).map((o) => o.value) })),
        { chave: false, chaveTexto: 'Dados de exemplo', selects: ['Diretoria (meu perfil)'], como: ['', 'coord_tecnico', 'coord_adm', 'financeiro', 'advogado', 'comercial'] }, 'diretoria: chave "Dados de exemplo" desligada e "Ver como…" com os outros perfis');
      igual([await faixa(), await chaves()], [null, [null, null, null]], 'sem modo ligado: sem faixa e sem chaves');
      // liga o exemplo clicando direto na caixa da chave: o desenho fica por cima dela e deixa o clique passar
      igual(await page.evaluate(() => { const c = document.querySelector('.dx-chave input'), r = c.getBoundingClientRect(); return [document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === c, getComputedStyle(document.querySelector('.dx-chave-t')).pointerEvents]; }), [true, 'none'], 'no meio da chave quem pega o clique é a caixa de marcar, não o desenho');
      await page.click('.dx-chave input', { timeout: 5000 });
      await page.waitForSelector('#dx-faixa:not([hidden])');
      await pronto(page);
      igual(await faixa(), { texto: TEXTO_FAIXA, classe: 'demo', botoes: ['Restaurar exemplo', 'Sair do exemplo'] }, 'faixa fixa do modo de exemplo, com "Restaurar exemplo" e "Sair do exemplo"');
      igual([await chaves(), modo(ultimo(pedidosDe(s, '/api/eu'))), await page.evaluate(() => DX.eu.demo)], [['1', null, null], ['1', null, null], true], 'ligar grava dx.demo = 1 e recarrega /api/eu com X-DX-Demo: 1');
      await page.waitForFunction(() => true);
      await page.evaluate(() => DX.api('/api/eco', { a: 1 }));
      let p = ultimo(pedidosDe(s, '/api/eco'));
      igual([modo(p), p.cab['x-dx'], p.cab['content-type']], [['1', null, null], '1', 'application/json'], 'os pedidos seguintes levam X-DX-Demo: 1');
      igual(await page.evaluate(() => Array.from(document.querySelectorAll('[data-a="dx.modo.persona"] option')).map((o) => o.value + ':' + o.textContent)), ['', '901', '902', '903', '904', '905', '906', '907'].map((id, i) => (i ? id + ':' : ':Como você (diretoria)')).map((x, i) => (i ? x + [null, 'Diretoria', 'Carlos Mendes · Coordenador técnico', 'Patrícia Rocha · Coordenação administrativa', 'Setor financeiro · Financeiro', 'Dra. Beatriz Lopes · Advogado(a)', 'Lúcia Andrade · Comercial pós-venda', 'Dra. Renata Moura · Advogado(a)'][i] : x)), 'com o exemplo ligado aparece o seletor de persona (DX.eu.personas); a persona que se chama como o perfil ("Diretoria") não repete o nome');
      await foto(page, 'faixa-exemplo', { inteira: false });
      // persona
      await page.selectOption('[data-a="dx.modo.persona"]', '905');
      await page.waitForFunction(() => DX.eu.id === '905' && document.body.dataset.pronto === '1');
      igual([await chaves(), modo(ultimo(pedidosDe(s, '/api/eu')))], [['1', '905', null], ['1', '905', null]], 'persona grava dx.persona e manda X-DX-Persona');
      igual((await menuDaTela(page)).map(([g, itens]) => [g, itens.map((i) => i.rota)]), MENU_ESPERADO.advogado, 'o menu passa a ser o da persona (advogada)');
      igual(await page.evaluate(() => [document.querySelector('.dx-eu-t b').textContent, location.hash, document.getElementById('dx-faixa').textContent.includes('vendo como Dra. Beatriz Lopes'), document.querySelector('[data-a="dx.modo.persona"]').value, !!document.querySelector('.dx-modo')]), ['Dra. Beatriz Lopes', '#prazos', true, '905', true], 'rodapé, tela inicial e faixa mostram a persona; os controles continuam ali');
      await foto(page, 'faixa-exemplo-persona', { inteira: false });
      // restaurar
      const eus = pedidosDe(s, '/api/eu').length;
      await page.click('[data-a="dx.demo.restaurar"]');
      await page.waitForFunction(() => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => /restaurados/.test(a.textContent)));
      p = ultimo(pedidosDe(s, '/api/demo/restaurar'));
      igual([estado.restauracoes, p.metodo, modo(p), p.cab['x-dx'], p.cab['content-type'], pedidosDe(s, '/api/eu').length > eus], [1, 'POST', ['1', '905', null], '1', 'application/json', true], '"Restaurar exemplo" faz POST /api/demo/restaurar e recarrega tudo');
      await limparAvisos(page);
      igual(await page.evaluate(() => document.querySelector('#dx-faixa .dx-faixa-t > span').textContent), ' · vendo como Dra. Beatriz Lopes · Advogado(a)', 'faixa da persona: nome e perfil');
      await page.selectOption('[data-a="dx.modo.persona"]', '901');
      await page.waitForFunction(() => DX.eu.persona === '901' && document.body.dataset.pronto === '1');
      igual(await page.evaluate(() => [document.querySelector('#dx-faixa .dx-faixa-t > span').textContent, document.querySelector('[data-a="dx.modo.persona"] option:checked').textContent, document.querySelector('.dx-eu-t b').textContent]), [' · vendo como Diretoria', 'Diretoria', 'Diretoria'], 'persona "Diretoria" (perfil Diretoria): faixa e seletor dizem só "Diretoria", sem " · Diretoria"');
      // "ver como" desliga a persona
      await page.selectOption('[data-a="dx.modo.como"]', 'coord_adm');
      await page.waitForFunction(() => DX.eu.como === true && document.body.dataset.pronto === '1');
      igual([await chaves(), modo(ultimo(pedidosDe(s, '/api/eu')))], [['1', null, 'coord_adm'], ['1', null, 'coord_adm']], '"Ver como…" grava dx.como, manda X-DX-Como e solta a persona');
      igual((await menuDaTela(page)).map(([g, itens]) => [g, itens.map((i) => i.rota)]), MENU_ESPERADO.coord_adm, 'o menu passa a ser o do perfil escolhido, sem "Perfis e permissões"');
      igual((await faixa()).botoes, ['Restaurar exemplo', 'Voltar ao meu perfil', 'Sair do exemplo'], 'faixa com exemplo e "ver como" juntos');
      // sair do exemplo: fica só o "ver como"
      await page.click('[data-a="dx.demo.sair"]');
      await page.waitForFunction(() => DX.eu.demo === false && document.body.dataset.pronto === '1');
      igual([await chaves(), modo(ultimo(pedidosDe(s, '/api/eu'))), await faixa()], [[null, null, 'coord_adm'], [null, null, 'coord_adm'], { texto: 'VENDO COMO COORDENAÇÃO ADMINISTRATIVA', classe: 'como', botoes: ['Voltar ao meu perfil'] }], '"Sair do exemplo" tira os cabeçalhos do exemplo; a faixa do "ver como" continua');
      await foto(page, 'faixa-ver-como', { inteira: false });
      await page.click('[data-a="dx.como.sair"]');
      await page.waitForFunction(() => DX.eu.como === false && document.body.dataset.pronto === '1');
      igual([await chaves(), await faixa(), (await menuDaTela(page)).length, await page.evaluate(() => document.querySelector('.dx-chave input').checked)], [[null, null, null], null, 6, false], '"Voltar ao meu perfil" limpa tudo: sem faixa, menu da diretoria');
      await page.evaluate(() => DX.api('/api/eco', {}));
      igual(modo(ultimo(pedidosDe(s, '/api/eco'))), [null, null, null], 'e os pedidos voltam a sair sem cabeçalho de modo');
      // a tela aberta some do menu do novo perfil → vai para o início dele
      await ir(page, '#dre');
      await page.selectOption('[data-a="dx.modo.como"]', 'advogado');
      await page.waitForFunction(() => DX.eu.perfil === 'advogado' && document.body.dataset.pronto === '1');
      igual(await page.evaluate(() => [location.hash, DX.atual().nome]), ['#prazos', 'prazos'], 'se a tela aberta não existe para o novo perfil, abre o início dele');
      // falha ao trocar: volta atrás e avisa
      s.tolerados.push(/Failed to load resource/);
      estado.respostas['/api/eu'] = () => ({ status: 500, corpo: { erro: 'Dados de exemplo indisponíveis.' } });
      await page.click('.dx-chave');
      await page.waitForSelector('#dx-avisos .dx-aviso.erro');
      igual([await avisos(page), await chaves(), await page.evaluate(() => [document.querySelector('.dx-chave input').checked, DX.eu.demo])], [[{ texto: 'Dados de exemplo indisponíveis.', erro: true }], [null, null, 'advogado'], [false, false]], 'se a troca falha, as chaves voltam ao que eram e a pessoa é avisada');
      delete estado.respostas['/api/eu'];
    }, { perfil: 'diretor' });

    await secao('modo de exibição: endereço, chaves antigas e perfis sem direito', async (s) => {
      const { page } = s;
      await page.goto(BASE + '/?demo=1&persona=905&como=advogado&outro=fica#funil');
      await pronto(page);
      igual(await page.evaluate(() => [location.search, location.hash, sessionStorage.getItem('dx.demo'), sessionStorage.getItem('dx.persona'), sessionStorage.getItem('dx.como'), DX.eu.id, DX.eu.demo]), ['?outro=fica', '#funil', '1', '905', null, '905', true], '?demo=1&persona=905&como=… grava as chaves e limpa o endereço (a persona vale; o "ver como" que o servidor não aplicou sai)');
      const p = pedidosDe(s, '/api/eu')[0];
      igual([p.cab['x-dx-demo'], p.cab['x-dx-persona'], p.cab['x-dx-como']], ['1', '905', 'advogado'], 'o primeiro /api/eu já leva os cabeçalhos');
      igual(await page.evaluate(() => document.getElementById('dx-faixa').querySelector('strong').textContent), TEXTO_FAIXA, 'e a faixa do exemplo aparece');
      // a aba guarda o modo: recarregar mantém
      await page.reload();
      await pronto(page);
      igual(await page.evaluate(() => [DX.eu.demo, DX.eu.id, location.hash]), [true, '905', '#funil'], 'recarregar a página mantém o modo (sessionStorage)');
      await page.goto(BASE + '/?demo=0');
      await pronto(page);
      igual(await page.evaluate(() => [location.search, sessionStorage.getItem('dx.demo'), sessionStorage.getItem('dx.persona'), DX.eu.demo]), ['', null, null, false], '?demo=0 desliga');
      await page.goto(BASE + '/?persona=<script>&como=DROP TABLE');
      await pronto(page);
      igual(await page.evaluate(() => [location.search, sessionStorage.getItem('dx.persona'), sessionStorage.getItem('dx.como')]), ['', null, null], 'valores estranhos no endereço são descartados');
    }, { perfil: 'diretor', abrir: false });

    await secao('modo de exibição: quem não é diretoria', async (s) => {
      const { page } = s;
      await page.goto(BASE + '/?demo=1&como=diretor#prazos');
      await pronto(page);
      igual(await page.evaluate(() => [!!document.querySelector('.dx-modo'), document.getElementById('dx-faixa').hidden, document.getElementById('dx-barra').hidden, sessionStorage.getItem('dx.demo'), sessionStorage.getItem('dx.como'), DX.eu.perfil]), [false, true, true, null, null, 'advogado'], 'sem controles, sem faixa; chaves que o servidor ignorou são apagadas');
      await page.evaluate(() => DX.api('/api/eco', {}));
      const p = ultimo(pedidosDe(s, '/api/eco'));
      igual(['x-dx-demo' in p.cab, 'x-dx-como' in p.cab], [false, false], 'e os pedidos seguintes saem sem os cabeçalhos');
      // chave guardada e uma falha passageira na entrada: a casca repete sem o modo, mas não fala de modo que "não abriu" (nunca valeu para este perfil)
      s.tolerados.push(/Failed to load resource/);
      s.estado.respostas['/api/eu'] = (ped) => (ped.cab['x-dx-demo'] || ped.cab['x-dx-como'] ? { status: 502, corpo: { erro: 'O Bitrix24 não respondeu.' } } : null);
      await page.goto(BASE + '/?demo=1&como=coord_adm#prazos');
      await pronto(page);
      igual([await faixaDe(page), await avisos(page), await page.evaluate(() => DX.eu.perfil)], [null, [], 'advogado'], 'quem não é diretoria não recebe faixa nem aviso de modo que não abriu');
    }, { perfil: 'advogado', vazio: true, abrir: false });

    await secao('modo de exibição: chave velha não tranca a entrada', async (s) => {
      const { page, estado } = s;
      s.tolerados.push(/Failed to load resource/);
      estado.respostas['/api/eu'] = (ped) => (ped.cab['x-dx-demo'] ? { status: 503, corpo: { erro: 'Dados de exemplo indisponíveis.' } } : null);
      await page.goto(BASE + '/?demo=1&persona=905');
      await pronto(page);
      igual(await page.evaluate(() => [!!document.getElementById('menu'), DX.eu && DX.eu.demo, sessionStorage.getItem('dx.demo')]), [true, false, null], 'se /api/eu recusa o modo guardado, a casca entra sem ele');
      // ...mas não calada: quem estava no exemplo (num treino, numa demonstração) e recarregou fica sabendo que agora está nos dados reais
      igual([await faixaDe(page), await avisos(page)], [
        { classe: 'queda', titulo: 'OS DADOS DE EXEMPLO NÃO ABRIRAM AGORA', texto: ' — você está nos dados reais do Bitrix24 e o que fizer aqui vale de verdade. Motivo: Dados de exemplo indisponíveis.', botoes: ['Tentar de novo', 'Continuar nos dados reais'] },
        [{ texto: 'Os dados de exemplo não abriram agora: você está nos dados reais do Bitrix24 e o que fizer aqui vale de verdade. Motivo: Dados de exemplo indisponíveis.', erro: true }],
      ], 'e avisa: faixa "os dados de exemplo não abriram" (até a pessoa escolher) e aviso de erro, com o motivo do servidor');
      // servidor fora do ar para todo mundo: a escolha guardada não se perde por causa disso
      estado.respostas['/api/eu'] = () => ({ status: 503, corpo: { erro: 'Servidor em manutenção.' } });
      await page.goto(BASE + '/?demo=1&persona=905');
      await pronto(page);
      igual(await page.evaluate(() => [document.querySelector('.dx-cheia h1').textContent, document.querySelector('.dx-cheia p').textContent, sessionStorage.getItem('dx.demo'), sessionStorage.getItem('dx.persona')]), ['Não foi possível abrir o CRM', 'Servidor em manutenção.', '1', '905'], 'se o servidor falha com e sem o modo, aparece o erro e o modo guardado continua');
      delete estado.respostas['/api/eu'];
      await page.click('.dx-cheia button');
      await page.waitForFunction(() => window.DX && DX.eu && document.body.dataset.pronto === '1');
      igual(await page.evaluate(() => [DX.eu.demo, DX.eu.persona, DX.eu.perfil]), [true, '905', 'advogado'], '"Tentar de novo" entra com o modo que estava guardado');
    }, { perfil: 'diretor', abrir: false });

    await secao('modo de exibição: o modo que não abriu na entrada', async (s) => {
      const { page, estado } = s;
      s.tolerados.push(/Failed to load resource/);
      const chaves = () => page.evaluate(() => [sessionStorage.getItem('dx.demo'), sessionStorage.getItem('dx.persona'), sessionStorage.getItem('dx.como')]);
      const modo = (p) => [p.cab['x-dx-demo'] || null, p.cab['x-dx-persona'] || null, p.cab['x-dx-como'] || null];
      const recusaExemplo = (ped) => (ped.cab['x-dx-demo'] ? { status: 503, corpo: { erro: 'Dados de exemplo indisponíveis.' } } : null);
      const QUEDA = { classe: 'queda', titulo: 'OS DADOS DE EXEMPLO NÃO ABRIRAM AGORA', texto: ' — você está nos dados reais do Bitrix24 e o que fizer aqui vale de verdade. Motivo: Dados de exemplo indisponíveis.', botoes: ['Tentar de novo', 'Continuar nos dados reais'] };
      estado.respostas['/api/eu'] = recusaExemplo;
      await page.goto(BASE + '/?demo=1&persona=905#prazos');
      await pronto(page);
      igual([await faixaDe(page), await chaves(), await page.evaluate(() => [DX.eu.demo, DX.eu.perfil])], [QUEDA, [null, null, null], [false, 'diretor']], 'entrou sem o exemplo: faixa da queda, chaves limpas, perfil real');
      await foto(page, 'faixa-exemplo-nao-abriu', { inteira: false });
      await page.evaluate(() => DX.api('/api/eco', {}));
      igual(modo(ultimo(pedidosDe(s, '/api/eco'))), [null, null, null], 'e os pedidos seguintes saem sem cabeçalho de modo (não ficam batendo no exemplo que caiu)');
      // "Tentar de novo" com o exemplo ainda fora: a troca falha como qualquer troca (volta atrás e avisa) e a faixa continua
      await limparAvisos(page);
      await page.click('#dx-faixa [data-a="dx.modo.repetir"]');
      await page.waitForSelector('#dx-avisos .dx-aviso.erro');
      await pronto(page);
      igual([modo(ultimo(pedidosDe(s, '/api/eu'))), await avisos(page), await chaves(), await faixaDe(page), await page.evaluate(() => DX.eu.demo)], [['1', '905', null], [{ texto: 'Dados de exemplo indisponíveis.', erro: true }], [null, null, null], QUEDA, false], '"Tentar de novo" pede o mesmo modo (exemplo como a persona); se falha, avisa e a faixa da queda fica');
      // o exemplo voltou: "Tentar de novo" entra nele, como a persona de antes
      delete estado.respostas['/api/eu'];
      await limparAvisos(page);
      await page.click('#dx-faixa [data-a="dx.modo.repetir"]');
      await page.waitForFunction(() => DX.eu.demo === true && document.body.dataset.pronto === '1');
      igual([await faixaDe(page), await chaves(), await page.evaluate(() => DX.eu.persona)], [{ classe: 'demo', titulo: TEXTO_FAIXA, texto: ' · vendo como Dra. Beatriz Lopes · Advogado(a)', botoes: ['Restaurar exemplo', 'Sair do exemplo'] }, ['1', '905', null], '905'], 'com o exemplo de volta, "Tentar de novo" entra nele como a persona de antes');
      await page.click('[data-a="dx.demo.sair"]');
      await page.waitForFunction(() => DX.eu.demo === false && document.body.dataset.pronto === '1');
      igual(await faixaDe(page), null, 'trocar de modo encerra o aviso: saindo do exemplo, a faixa da queda não volta');
      // "Continuar nos dados reais": a pessoa escolheu ficar; a faixa sai e nada mais muda
      estado.respostas['/api/eu'] = recusaExemplo;
      await page.goto(BASE + '/?demo=1#prazos');
      await pronto(page);
      igual(await faixaDe(page), QUEDA, 'de novo: o exemplo não abriu na entrada');
      const eus = pedidosDe(s, '/api/eu').length;
      await page.click('#dx-faixa [data-a="dx.modo.dispensar"]');
      await page.waitForSelector('#dx-faixa', { state: 'hidden' });
      igual([await faixaDe(page), await chaves(), pedidosDe(s, '/api/eu').length, await page.evaluate(() => [DX.eu.demo, document.querySelector('.dx-chave input').checked])], [null, [null, null, null], eus, [false, false]], '"Continuar nos dados reais" tira a faixa e fica como está (sem pedir nada ao servidor)');
      // "ver como" que não abriu (o servidor não recusa o "ver como", mas uma falha qualquer na entrada faz a casca repetir sem ele)
      estado.respostas['/api/eu'] = (ped) => (ped.cab['x-dx-como'] ? { status: 502, corpo: { erro: 'O Bitrix24 não respondeu.' } } : null);
      await page.goto(BASE + '/?como=advogado#prazos');
      await pronto(page);
      igual([await faixaDe(page), await avisos(page), await page.evaluate(() => [DX.eu.perfil, DX.eu.como])], [
        { classe: 'queda', titulo: 'O "VER COMO" NÃO ABRIU AGORA', texto: ' — você está no seu próprio perfil (Diretoria). Motivo: O Bitrix24 não respondeu.', botoes: ['Tentar de novo', 'Continuar no meu perfil'] },
        [{ texto: 'O "ver como" não abriu agora: você está no seu próprio perfil (Diretoria). Motivo: O Bitrix24 não respondeu.', erro: true }],
        ['diretor', false],
      ], '"ver como" que não abriu na entrada: faixa e aviso dizem que a pessoa está no próprio perfil');
      delete estado.respostas['/api/eu'];
      await page.click('#dx-faixa [data-a="dx.modo.repetir"]');
      await page.waitForFunction(() => DX.eu.como === true && document.body.dataset.pronto === '1');
      igual([(await faixaDe(page)).titulo, await chaves()], ['VENDO COMO ADVOGADO(A)', [null, null, 'advogado']], '"Tentar de novo" volta ao "ver como" de antes');
    }, { perfil: 'diretor', abrir: false });

    await secao('modo de exibição: o exemplo não abriu e o servidor está sem exemplo', async (s) => {
      const { page, estado } = s;
      s.tolerados.push(/Failed to load resource/);
      // o motivo vem do servidor: entra como texto na faixa e no aviso, nunca como HTML
      estado.respostas['/api/eu'] = (ped) => (ped.cab['x-dx-demo'] ? { status: 503, corpo: { erro: 'Dados de exemplo indisponíveis. <img src=x onerror=window.__xss=1>' } } : null);
      await page.goto(BASE + '/?demo=1#prazos');
      await pronto(page);
      igual([(await faixaDe(page)).botoes, await page.evaluate(() => [DX.eu.podeDemo, !!document.querySelector('.dx-chave')])], [['Continuar nos dados reais'], [false, false]], 'sem exemplo no servidor (podeDemo falso), a faixa não oferece "Tentar de novo"');
      igual([(await faixaDe(page)).texto.endsWith('Motivo: Dados de exemplo indisponíveis. <img src=x onerror=window.__xss=1>'), (await avisos(page))[0].texto.endsWith('<img src=x onerror=window.__xss=1>'), await page.evaluate(() => [document.querySelectorAll('#dx-faixa img, #dx-avisos img').length, typeof window.__xss])], [true, true, [0, 'undefined']], 'motivo com HTML aparece como texto na faixa e no aviso');
    }, { perfil: 'diretor', abrir: false, semDemo: true });

    await secao('CRM vazio: barra que oferece os dados de exemplo', async (s) => {
      const { page } = s;
      igual(await page.evaluate(() => { const b = document.getElementById('dx-barra'); return [b.hidden, b.querySelector('span').textContent, b.querySelector('button').textContent, b.parentElement.id, document.getElementById('tela').contains(b)]; }), [false, TEXTO_VAZIO, 'Ver com dados de exemplo', 'dx-lado', false], 'DX.eu.vazio + podeDemo: barra no topo da área da tela, fora do <main>');
      await foto(page, 'barra-crm-vazio', { inteira: false });
      await page.click('#dx-barra button');
      await page.waitForFunction(() => DX.eu.demo === true && document.body.dataset.pronto === '1');
      igual(await page.evaluate(() => [document.getElementById('dx-barra').hidden, document.getElementById('dx-faixa').hidden, sessionStorage.getItem('dx.demo'), document.querySelector('.dx-chave input').checked]), [true, false, '1', true], '"Ver com dados de exemplo" liga o exemplo: some a barra, entra a faixa');
      await page.click('[data-a="dx.demo.sair"]');
      await page.waitForFunction(() => DX.eu.demo === false && document.body.dataset.pronto === '1');
      igual(await page.evaluate(() => document.getElementById('dx-barra').hidden), false, 'ao sair do exemplo a barra volta');
    }, { perfil: 'diretor', vazio: true });

    await secao('CRM vazio sem direito ao exemplo', async (s) => {
      const { page } = s;
      igual(await page.evaluate(() => [document.getElementById('dx-barra').hidden, !!document.querySelector('.dx-chave'), Array.from(document.querySelectorAll('.dx-modo .dx-msel')).map((x) => x.options[0].textContent)]), [true, false, ['Diretoria (meu perfil)']], 'diretoria sem exemplo disponível (podeDemo falso): sem barra e sem a chave do exemplo; o "Ver como…" continua, porque não depende do exemplo');
      await page.selectOption('[data-a="dx.modo.como"]', 'financeiro');
      await page.waitForFunction(() => DX.eu.como === true && document.body.dataset.pronto === '1');
      igual(await page.evaluate(() => [DX.eu.perfil, sessionStorage.getItem('dx.como'), document.getElementById('dx-faixa').querySelector('strong').textContent, !!document.querySelector('.dx-chave'), document.querySelector('[data-a="dx.modo.como"]').value, document.getElementById('dx-barra').hidden]), ['financeiro', 'financeiro', 'VENDO COMO FINANCEIRO', false, 'financeiro', true], 'e funciona sem o exemplo: troca o perfil, mostra a faixa e segue sem a chave');
      await page.click('[data-a="dx.como.sair"]');
      await page.waitForFunction(() => DX.eu.como === false && document.body.dataset.pronto === '1');
      igual(await page.evaluate(() => [DX.eu.perfil, sessionStorage.getItem('dx.como'), document.getElementById('dx-faixa').hidden, !!document.querySelector('[data-a="dx.modo.como"]')]), ['diretor', null, true, true], '"Voltar ao meu perfil" desfaz');
    }, { perfil: 'diretor', vazio: true, semDemo: true });

    await secao('menu recolhível', async (s) => {
      const { page } = s;
      const m = () => page.evaluate(() => ({ menu: Math.round(document.getElementById('menu').getBoundingClientRect().width), area: Math.round(document.getElementById('tela').getBoundingClientRect().width), recolhido: document.body.classList.contains('dx-menu-recolhido'), sobre: document.body.classList.contains('dx-menu-sobre'), guardado: localStorage.getItem('dx.menu'), botao: document.querySelector('.dx-mrec').getAttribute('aria-label'), expandido: document.querySelector('.dx-mrec').getAttribute('aria-expanded') }));
      igual(await m(), { menu: 264, area: 1236, recolhido: false, sobre: false, guardado: null, botao: 'Recolher o menu', expandido: 'true' }, 'janela larga: menu aberto');
      await page.click('.dx-mrec');
      await page.waitForFunction(() => Math.round(document.getElementById('menu').getBoundingClientRect().width) === 64);
      igual(await m(), { menu: 64, area: 1436, recolhido: true, sobre: false, guardado: 'recolhido', botao: 'Abrir o menu', expandido: 'false' }, 'recolhido: 64 px, só ícones; a área da tela ganha o espaço');
      igual(await page.evaluate(() => { const i = document.querySelector('#menu .dx-mi'); const t = i.querySelector('.dx-mi-t').getBoundingClientRect(); return [t.width <= 1, i.querySelector('.dx-mi-t').textContent, getComputedStyle(document.querySelector('.dx-eu-t')).display, document.querySelector('.dx-eu .dx-avatar').textContent, getComputedStyle(document.querySelector('.dx-mbusca')).display]; }), [true, 'Meus prazos', 'none', 'D', 'none'], 'recolhido: os nomes somem da vista (ficam para o leitor de tela) e o rodapé mostra só as iniciais');
      await page.hover('#menu .dx-mi[data-m="publicacoes"]');
      igual(await page.evaluate(() => [document.getElementById('dx-dica').hidden, document.getElementById('dx-dica').textContent]), [false, 'Publicações e distribuição'], 'recolhido: passar o ponteiro mostra o nome do item');
      await foto(page, 'menu-recolhido-1500', { inteira: false });
      await page.mouse.move(700, 400);
      await page.reload();
      await pronto(page);
      igual((await m()).menu, 64, 'a escolha é lembrada ao recarregar');
      await page.click('.dx-mrec');
      await page.waitForFunction(() => Math.round(document.getElementById('menu').getBoundingClientRect().width) === 264);
      igual([(await m()).guardado, (await m()).recolhido], ['aberto', false], 'abrir de novo também é lembrado');
      // janela estreita: recolhe sozinho, sem mexer na escolha guardada
      await page.setViewportSize({ width: 1070, height: 800 });
      await page.waitForFunction(() => Math.round(document.getElementById('menu').getBoundingClientRect().width) === 64);
      igual(await m(), { menu: 64, area: 1006, recolhido: true, sobre: false, guardado: 'aberto', botao: 'Abrir o menu', expandido: 'false' }, 'abaixo de 1100 px o menu recolhe sozinho');
      await page.click('.dx-mrec');
      await page.waitForFunction(() => Math.round(document.getElementById('menu').getBoundingClientRect().width) === 264);
      igual(await m(), { menu: 264, area: 1006, recolhido: false, sobre: true, guardado: 'aberto', botao: 'Recolher o menu', expandido: 'true' }, 'janela estreita: o menu abre por cima, sem espremer a tela');
      await foto(page, 'menu-por-cima-1070', { inteira: false, altura: 800 });
      await page.keyboard.press('Escape');
      igual((await m()).sobre, false, 'Esc fecha o menu aberto por cima');
      await page.click('.dx-mrec');
      await page.click('#dx-veu', { position: { x: 600, y: 300 } });
      igual((await m()).sobre, false, 'clicar fora fecha');
      await page.click('.dx-mrec');
      await page.click('#menu .dx-mi[data-m="funil"]');
      await page.waitForFunction(() => DX.atual().nome === 'funil' && document.body.dataset.pronto === '1');
      await page.waitForFunction(() => Math.round(document.getElementById('menu').getBoundingClientRect().width) === 64);
      igual([(await m()).sobre, (await m()).menu], [false, 64], 'escolher um item navega e fecha o menu');
      await page.setViewportSize({ width: 1500, height: 900 });
      await page.waitForFunction(() => Math.round(document.getElementById('menu').getBoundingClientRect().width) === 264);
      igual((await m()).recolhido, false, 'de volta à janela larga vale a escolha guardada');
    }, { perfil: 'diretor', hash: '#prazos' });

    await secao('formatos (DX.fmt) em outro fuso e idioma', async (s) => {
      const r = await s.page.evaluate(() => {
        const f = DX.fmt, agora = Date.now(), ha = (min) => new Date(agora - min * 60000).toISOString();
        const ano = DX.hoje().slice(0, 4), dia = (n) => new Date(Date.parse(DX.hoje() + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
        return {
          data: [f.data(ano + '-12-04'), f.data('2019-03-09'), f.data(ano + '-12-04T02:30:00Z'), f.data(new Date(Date.UTC(2019, 0, 1, 12)))],
          longa: [f.dataLonga('2026-12-03'), f.dataLonga('2026-12-04T01:30:00Z'), f.diaSemana('2026-12-03')],
          hora: [f.dataHora('2019-12-03T13:42:00Z'), f.hora('2026-12-03T13:42:00Z'), f.hora('2026-07-01T02:05:00Z'), f.dataHora(ano + '-06-03'), f.hora('2026-12-03')],
          mes: [f.mes('2026-12'), f.mes('2026-03-15'), f.mesCurto('2026-12'), f.mesCurto('2026-01-31')],
          dinheiro: [f.dinheiro(1234.5), f.dinheiro(186420, 0), f.dinheiro(-1234.5), f.dinheiro(0), f.dinheiro('62946.56'), f.dinheiro(-0.001)],
          numero: [f.numero(1234.5), f.numero(1234567), f.numero(0.126), f.numero(3, 2), f.pct(26.9, 1), f.pct(13), f.compacto(186420), f.compacto(950)],
          doc: [f.doc('55264011820'), f.doc('552.640.118-20'), f.doc('12345678000195'), f.doc('123'), f.telefone('51998201144'), f.telefone('+55 (51) 3333-4444'), f.telefone('5551998201144')],
          ha: [f.ha(ha(0.2)), f.ha(ha(12)), f.ha(ha(220)), f.ha(ha(180)), f.ha(ha(61 * 1440 + 5)), f.ha(ha(1445)), f.ha(ha(-30.5)), f.ha(dia(-3)), f.ha(dia(0))],
          relativo: [f.relativo(dia(0)), f.relativo(dia(1)), f.relativo(dia(-1)), f.relativo(dia(2)), f.relativo(dia(-3))],
          iniciais: [f.iniciais('Dra. Beatriz Lopes'), f.iniciais('Diretoria'), f.iniciais('carlos eduardo mendes'), f.iniciais('Dr. André de Melo'), f.iniciais('Setor financeiro'), f.iniciais('Maria A. Souza')],
          outros: [f.tamanho(500), f.tamanho(20480), f.tamanho(1234567), f.duracao(85), f.duracao(58), f.duracao(120), f.plural(1, 'prazo'), f.plural(3, 'prazo'), f.plural(2, 'ação', 'ações')],
          vazios: [f.data(''), f.data(null), f.data(undefined), f.data('abc'), f.data('2026-02-30'), f.data('04/12/2026'), f.data(NaN), f.dataLonga(''), f.dataLonga('x'), f.dataHora(null), f.dataHora('ontem'), f.hora(''), f.hora('10:42'), f.mes(''), f.mesCurto('13'), f.relativo(''), f.ha(''), f.ha('x'),
            f.dinheiro(null), f.dinheiro(''), f.dinheiro('abc'), f.dinheiro(undefined), f.dinheiro(NaN), f.dinheiro(Infinity), f.numero(null), f.numero(''), f.numero('1.234,5'), f.pct(''), f.compacto(null), f.doc(''), f.doc(null), f.telefone(''), f.iniciais(''), f.iniciais(null), f.iniciais('...'), f.tamanho(''), f.tamanho(-1), f.duracao(''), f.duracao(-5)],
          hoje: [/^\d{4}-\d{2}-\d{2}$/.test(DX.hoje()), DX.hoje() === new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())],
          fuso: [Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.language],
        };
      });
      igual(r.fuso, ['Asia/Tokyo', 'en-US'], 'o navegador do teste está em Tóquio e em inglês');
      igual(r.data, ['04/12', '09/03/2019', '03/12', '01/01/2019'], 'data: dd/mm (com o ano quando não é o corrente); instante convertido para Brasília');
      igual(r.longa, ['Quinta-feira, 3 de dezembro de 2026', 'Quinta-feira, 3 de dezembro de 2026', 'Quinta, 3 de dezembro'], 'dataLonga e diaSemana');
      igual(r.hora, ['03/12/2019 10:42', '10:42', '23:05', '03/06', '—'], 'dataHora e hora no fuso de Brasília');
      igual(r.mes, ['dezembro de 2026', 'março de 2026', 'Dez', 'Jan'], 'mes e mesCurto');
      igual(r.dinheiro, ['R$ 1.234,50', 'R$ 186.420', '− R$ 1.234,50', 'R$ 0,00', 'R$ 62.946,56', 'R$ 0,00'], 'dinheiro');
      igual(r.numero, ['1.234,5', '1.234.567', '0,13', '3,00', '26,9%', '13%', '186,4 mil', '950'], 'numero, pct e compacto');
      igual(r.doc, ['552.640.118-20', '552.640.118-20', '12.345.678/0001-95', '123', '(51) 99820-1144', '(51) 3333-4444', '(51) 99820-1144'], 'doc (CPF e CNPJ) e telefone');
      igual(r.ha, ['agora', 'há 12 min', 'há 3h40', 'há 3h', 'há 61 dias', 'há 1 dia', 'em 30 min', 'há 3 dias', 'hoje'], 'ha');
      igual(r.relativo, ['Hoje', 'Amanhã', 'Ontem', 'Em 2 dias', 'Há 3 dias'], 'relativo');
      igual(r.iniciais, ['BL', 'D', 'CM', 'AM', 'SF', 'MS'], 'iniciais');
      igual(r.outros, ['500 B', '20 KB', '1,2 MB', '1h25', '58min', '2h', '1 prazo', '3 prazos', '2 ações'], 'tamanho, duracao e plural');
      igual(r.vazios, r.vazios.map(() => '—'), 'entrada vazia ou inválida vira "—" em todos os formatos');
      igual(r.hoje, [true, true], 'DX.hoje() é o dia de Brasília');
    }, { fuso: 'Asia/Tokyo', idioma: 'en-US', hash: '#t-rapida' });

    await secao('erros globais e avisos', async (s) => {
      const { page } = s;
      s.tolerados.push(/estouro de teste/, /promessa de teste/, /erro não tratado/);
      await page.evaluate(() => { setTimeout(() => { throw new Error('estouro de teste'); }, 0); });
      await page.waitForSelector('#dx-avisos .dx-aviso.erro');
      confere(/Algo deu errado: .*estouro de teste/.test((await avisos(page))[0].texto), 'erro não tratado vira aviso na tela', await avisos(page));
      await limparAvisos(page);
      await page.evaluate(() => { Promise.reject(new Error('promessa de teste')); });
      await page.waitForSelector('#dx-avisos .dx-aviso.erro');
      confere(/Algo deu errado: promessa de teste/.test((await avisos(page))[0].texto), 'promessa rejeitada sem tratamento vira aviso');
      await limparAvisos(page);
      await page.evaluate(() => { DX.api('/api/nao-existe'); });
      s.tolerados.push(/Failed to load resource/);
      await page.waitForSelector('#dx-avisos .dx-aviso.erro');
      igual(await avisos(page), [{ texto: 'Endereço não encontrado.', erro: true }], 'DX.api sem tratamento de erro mostra a mensagem do servidor');
      await limparAvisos(page);
      // avisos: mesma mensagem não repete; no máximo 4; fecha no X; some sozinho
      await page.evaluate(() => { DX.aviso('Prazo reagendado.'); DX.aviso('Prazo reagendado.'); DX.aviso(''); DX.aviso(null); });
      igual(await avisos(page), [{ texto: 'Prazo reagendado.', erro: false }], 'aviso: a mesma mensagem não empilha; vazio é ignorado');
      igual(await page.evaluate(() => { const a = document.querySelector('.dx-aviso'); return [a.getAttribute('role'), a.querySelector('button').getAttribute('aria-label')]; }), ['status', 'Fechar aviso'], 'aviso anunciado ao leitor de tela, com botão de fechar');
      await page.evaluate(() => { for (let i = 1; i <= 6; i++) DX.aviso('Aviso ' + i, i === 6); });
      igual((await avisos(page)).map((a) => a.texto), ['Aviso 3', 'Aviso 4', 'Aviso 5', 'Aviso 6'], 'no máximo 4 avisos de cada vez');
      await foto(page, 'avisos', { inteira: false });
      await page.click('.dx-aviso .dx-aviso-x');
      igual((await avisos(page)).length, 3, 'o X fecha o aviso');
      await limparAvisos(page);
      await page.clock.install();
      await page.evaluate(() => { DX.aviso('Some sozinho.'); DX.aviso('Erro fica mais tempo.', true); });
      await page.clock.fastForward(5000);
      igual((await avisos(page)).map((a) => a.texto), ['Erro fica mais tempo.'], 'o aviso comum some em poucos segundos; o de erro fica mais');
      await page.clock.fastForward(5000);
      igual(await avisos(page), [], 'e depois some também');
    }, { hash: '#t-rapida' });

    // ───── a galeria: todos os componentes, o foco pelo teclado e as larguras ─────
    const SELETOR_DE = {
      cabecalho: '.dx-cab', pilha: '.dx-pilha', fila: '.dx-fila', grade: '.dx-grade', duas: null, kpi: '.dx-kpi', kpis: '.dx-kpis', cartao: '.dx-cartao', ficha: '.dx-ficha', lista: '.dx-lista', fatos: '.dx-fatos', nota: '.dx-nota',
      chip: '.dx-chip', prioridade: '.dx-pri', avatar: '.dx-avatar', variacao: '.dx-var', icone: '.gal-icones .dx-ic', abas: '.dx-abas', pilulas: '.dx-pilulas', tabela: '.dx-tabela', vazio: '.dx-vazio', naoConectado: '.dx-nc', carregando: '.dx-esq.mini', erro: '.dx-erro-cx',
      linhaTempo: '.dx-tempo', conversa: '.dx-conversa', quadro: '.dx-quadro', colunas: '.dx-g-svg', barras: '.dx-barras', rosca: '.dx-rosca', barra: '.dx-barra', progresso: '.dx-prog', mini: '.dx-mini', campo: '.dx-campo', campos: '.dx-campos', botao: '.dx-bt',
    };
    await secao('galeria: todos os componentes', async (s) => {
      const { page } = s;
      const r = await page.evaluate((sel) => ({ ui: Object.keys(DX.ui).sort(), faltam: Object.keys(sel).filter((k) => sel[k] && !document.querySelector('#tela ' + sel[k])), secoes: Array.from(document.querySelectorAll('.gal-secao')).map((x) => x.id) }), SELETOR_DE);
      igual(r.ui, Object.keys(SELETOR_DE).sort(), 'a galeria conhece todos os componentes de DX.ui');
      igual(r.faltam, [], 'todos os componentes aparecem na galeria');
      const contrato = ['kpi', 'cartao', 'chip', 'abas', 'pilulas', 'tabela', 'vazio', 'naoConectado', 'linhaTempo', 'barra', 'conversa', 'prioridade', 'avatar', 'colunas', 'barras', 'rosca', 'progresso', 'quadro', 'campo'];
      igual(contrato.filter((k) => !r.ui.includes(k)), [], 'DX.ui tem todos os componentes da seção 7 do contrato');
      igual(await page.evaluate(() => ['eu', 'api', 'H', 'cru', 'montar', 'tela', 'rota', 'ir', 'recarregar', 'acao', 'form', 'aviso', 'modal', 'fecharModal', 'confirmar', 'perguntar', 'arquivo', 'baixar', 'csv', 'fmt', 'ui', 'css', 'conexao'].filter((k) => !(k in DX))), [], 'DX tem todas as funções da seção 7');
      igual(await page.evaluate(() => ['data', 'dataLonga', 'dataHora', 'hora', 'dinheiro', 'numero', 'doc', 'ha', 'iniciais'].filter((k) => typeof DX.fmt[k] !== 'function')), [], 'DX.fmt tem todos os formatos da seção 7');
      // tons e prioridades
      const cor = await page.evaluate(() => { const c = (sel) => getComputedStyle(document.querySelector(sel)).backgroundColor; return { p1: c('.dx-pri.p1'), p2: c('.dx-pri.p2'), p3: c('.dx-pri.p3'), auto: c('.dx-pri.auto'), fonte: getComputedStyle(document.body).fontFamily }; });
      igual([cor.p1, cor.p2, cor.p3, cor.auto], ['rgb(198, 47, 47)', 'rgb(180, 83, 9)', 'rgb(232, 238, 252)', 'rgb(238, 240, 244)'], 'prioridades: P1 vermelho, P2 laranja, P3 azul, Auto cinza');
      // gráficos: descrição, tabela de números e dica com os valores
      const g = await page.evaluate(() => Array.from(document.querySelectorAll('#gal-graficos .dx-grafico')).map((f) => ({ papel: (f.querySelector('svg[role=img]') || {}).getAttribute ? f.querySelector('svg[role=img]').getAttribute('aria-label').length > 10 : false, numeros: !!f.querySelector('.dx-g-num table') || !!f.querySelector('.dx-leg b') })));
      confere(g.length >= 6 && g.every((x) => x.papel && x.numeros), 'todo gráfico tem descrição em texto e os valores legíveis (tabela "Ver números" ou legenda com valores)', g);
      await page.locator('#gal-graficos .dx-g-grupo').nth(5).scrollIntoViewIfNeeded();
      await page.locator('#gal-graficos .dx-g-grupo').nth(5).hover();
      igual(await page.evaluate(() => document.getElementById('dx-dica').textContent), 'Dez\nPacote mensal: R$ 105.500,00\nHonorários trabalhistas: R$ 36.500,00\nOrçamentos e defesas: R$ 22.200,00\nTotal: R$ 164.200,00', 'passar o ponteiro numa coluna mostra os valores de todas as séries');
      await foto(page, 'dica-do-grafico', { inteira: false });
      await page.mouse.move(2, 2);
      igual(await page.evaluate(() => { const d = document.querySelector('#gal-graficos .dx-g-num'); d.open = true; return Array.from(d.querySelectorAll('tbody tr')).pop().textContent; }), 'DezR$ 105.500,00R$ 36.500,00R$ 22.200,00R$ 164.200,00', '"Ver números" traz a tabela do gráfico');
      await page.evaluate(() => { document.querySelector('#gal-graficos .dx-g-num').open = false; });
      // tabela: cabeçalho fixo dentro do cartão e rolagem própria
      const tb = await page.evaluate(() => { const r = document.querySelector('#gal-tabela .dx-tabela-rol'); r.scrollTop = 200; const th = r.querySelector('thead th').getBoundingClientRect(), cx = r.getBoundingClientRect(); return { rola: r.scrollHeight > r.clientHeight, fixo: Math.abs(th.top - cx.top) < 1.5, tela: document.getElementById('tela').scrollTop }; });
      igual([tb.rola, tb.fixo], [true, true], 'tabela: rolagem própria com o cabeçalho fixo dentro do cartão');
      await page.evaluate(() => { document.querySelector('#gal-tabela .dx-tabela-rol').scrollTop = 0; });
      // quadro: a coluna rola sozinha
      igual(await page.evaluate(() => { const c = document.querySelector('#gal-quadro .dx-qcartoes'); return [c.scrollHeight > c.clientHeight, getComputedStyle(c).overflowY]; }), [true, 'auto'], 'quadro: coluna cheia rola por conta própria');
      // conversa com { comeco: true }: abre no começo (a primeira mensagem à vista, a última embaixo, fora da caixa)
      igual(await page.evaluate(() => { const c = document.querySelector('#gal-comeco .dx-conversa'), r = c.getBoundingClientRect(), p = c.querySelector('.dx-msg').getBoundingClientRect(), u = c.querySelector('.dx-msg:last-child').getBoundingClientRect(); return [c.className, getComputedStyle(c).flexDirection, c.scrollHeight > c.clientHeight, c.scrollTop, p.top >= r.top - 1 && p.top < r.bottom, u.top >= r.bottom - 1]; }), ['dx-conversa comeco', 'column', true, 0, true, true], 'conversa com { comeco: true }: abre no começo, com a primeira mensagem à vista');
      igual(await page.evaluate(() => [document.querySelector('#gal-conversa .dx-conversa').className, getComputedStyle(document.querySelector('#gal-conversa .dx-conversa')).flexDirection]), ['dx-conversa', 'column-reverse'], 'conversa sem a opção continua abrindo no fim');
      // gráfico: nota { texto, tom } sai pintada; nota de texto, na cor apagada de sempre
      igual(await page.evaluate(() => {
        const cor = (e) => [e.textContent, e.getAttribute('class'), getComputedStyle(e).fill, getComputedStyle(e).fontWeight];
        const pintadas = Array.from(document.querySelectorAll('#gal-graficos .dx-grafico')[1].querySelectorAll('.dx-g-rn')).slice(0, 2).map(cor);
        const d = document.createElement('div');
        document.getElementById('tela').appendChild(d);
        DX.montar(d, DX.ui.colunas({ rotulos: ['Jun'], series: [{ nome: 'Resultado', valores: [1] }], notas: ['+1 mil'] }));
        const simples = cor(d.querySelector('.dx-g-rn'));
        d.remove();
        return pintadas.concat([simples]);
      }), [['+22 mil', 'dx-g-rn tom t-verde', 'rgb(10, 107, 60)', '600'], ['−6 mil', 'dx-g-rn tom t-vermelho', 'rgb(179, 36, 36)', '600'], ['+1 mil', 'dx-g-rn', 'rgb(102, 112, 133)', '400']], 'gráfico: nota { texto, tom } sai pintada (verde no mês de lucro, vermelho no de prejuízo); nota de texto, na cor apagada');
      // gráfico: a nota que encostaria na vizinha passa à forma curta (nota.curto) e volta à cheia quando o gráfico alarga
      igual(await page.evaluate(async () => {
        const quadros = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
        const d = document.createElement('div');
        d.style.width = '250px';
        document.getElementById('tela').appendChild(d);
        const notas = [2.2, 2.8, 6.8, 20, 48, 47].map((v) => ({ texto: `+${String(v).replace('.', ',')} mil`, curto: `+${Math.round(v)} mil`, tom: 'verde' }));
        DX.montar(d, DX.ui.colunas({ rotulos: ['Dez', 'Jan', 'Fev', 'Mar', 'Abr', 'Mai'], series: [{ nome: 'Entradas', valores: [1, 2, 3, 4, 5, 6] }], notas }));
        const textos = () => Array.from(d.querySelectorAll('.dx-g-rn')).map((e) => e.textContent).join(' ');
        await quadros();
        const estreito = textos();
        d.style.width = '900px';
        await quadros();
        const largo = textos();
        d.remove();
        return [estreito, largo];
      }), ['+2 mil +3 mil +7 mil +20 mil +48 mil +47 mil', '+2,2 mil +2,8 mil +6,8 mil +20 mil +48 mil +47 mil'], 'gráfico: sem espaço, a nota que tem forma curta perde a casa decimal; com espaço, volta a cheia');
      igual(await page.evaluate(() => ['juntar', 'juntarTexto', 'fecharModais'].filter((k) => typeof DX[k] !== 'function')), [], 'DX.juntar, DX.juntarTexto e DX.fecharModais estão no DX');
      // conversa: abre no fim
      igual(await page.evaluate(() => { const c = document.querySelector('#gal-conversa .dx-conversa'); const u = c.querySelector('.dx-msg:last-child').getBoundingClientRect(), r = c.getBoundingClientRect(); return [c.scrollHeight > c.clientHeight, u.bottom <= r.bottom + 1 && u.top >= r.top, c.querySelectorAll('.de-data').length, c.querySelector('.de-ia .dx-msg-t b').textContent]; }), [true, true, 2, '5001234-12.2026.8.21.0001'], 'conversa: abre na última mensagem, separa os dias e aceita *negrito*');
      // formulário da galeria: o e-mail está errado de propósito
      const CADASTRO = { tese: 'Trabalhista', nome: 'Ana Carolina Prado', cpf: '552.640.118-20', fone: '', email: 'ana.prado', valor: '48.900,00', advogado: '', contrato: '2026-12-03', hora: '14:00', parcelas: '12', docs: ['CTPS', 'Holerites'], obs: '', busca: '', origem: 'manual', lgpd: true };
      const erroDoEmail = () => page.evaluate(() => { const c = document.querySelector('#gal-form [data-campo="email"]'); return [c.classList.contains('com-erro'), c.querySelector('.dx-erro').hidden ? '' : c.querySelector('.dx-erro').textContent]; });
      await page.click('#gal-form button[value="final"]');
      igual([await page.evaluate(() => [window.__t.galForm === undefined, document.activeElement.name]), await erroDoEmail()], [[true, 'email'], [true, 'Informe um e-mail válido.']], 'formulário com campo inválido não é entregue: o erro fica embaixo do campo e o foco vai para ele');
      await page.click('#gal-form button[value="rascunho"]');
      await page.waitForFunction(() => window.__t.galForm);
      igual(await page.evaluate(() => window.__t.galForm), Object.assign({}, CADASTRO, { modo: 'rascunho' }), 'botão com semConferir entrega os campos como estão');
      await page.evaluate(() => { window.__t.galForm = undefined; });
      await page.fill('#gal-form [name=email]', 'ana.prado@email.com');
      igual(await erroDoEmail(), [false, ''], 'ao corrigir o campo, o erro some na hora');
      await page.click('#gal-form button[value="final"]');
      await page.waitForFunction(() => window.__t.galForm);
      igual(await page.evaluate(() => window.__t.galForm), Object.assign({}, CADASTRO, { email: 'ana.prado@email.com', modo: 'final' }), 'os campos de DX.ui.campo chegam certos em DX.form');
      await limparAvisos(page);
      igual(await page.evaluate(() => { const f = document.getElementById('gal-form'); DX.erroCampo(f, 'cpf', 'CPF inválido.'); const c = f.querySelector('[data-campo="cpf"]'); const a = [c.classList.contains('com-erro'), c.querySelector('.dx-erro').textContent, c.querySelector('input').getAttribute('aria-invalid')]; DX.erroCampo(f, 'cpf', ''); return a.concat([c.classList.contains('com-erro'), c.querySelector('.dx-erro').hidden]); }), [true, 'CPF inválido.', 'true', false, true], 'DX.erroCampo mostra e limpa o erro de um campo');
      igual(await page.evaluate(() => Array.from(document.querySelectorAll('#gal-form .dx-campo')).filter((c) => { const e = c.querySelector('input:not([type=hidden]),select,textarea'); const r = c.querySelector('.dx-rotulo, .dx-caixa'); return e && !(r && (r.getAttribute('for') === e.id || r.contains(e) || c.querySelector('[role=radiogroup],[role=group]'))); }).length), 0, 'todo campo tem rótulo ligado ao controle');
      await page.evaluate(() => { document.getElementById('tela').scrollTop = 0; });
      await page.click('#gal-b-modal');
      await page.waitForSelector('.dx-modal');
      await foto(page, 'modal', { inteira: false });
      await page.keyboard.press('Escape');
      await page.click('#gal-b-perguntar');
      await page.waitForSelector('.dx-pergunta');
      await foto(page, 'perguntar', { inteira: false });
      await page.keyboard.press('Escape');
    }, { perfil: 'diretor', hash: '#galeria' });

    await secao('foco visível pelo teclado', async (s) => {
      const { page } = s;
      await page.evaluate(() => { document.getElementById('dx-mbusca').focus(); });
      const semFoco = [], cortados = [], vistos = new Set();
      let passos = 0, anterior = '';
      for (; passos < 700; passos++) {
        await page.keyboard.press('Tab');
        const d = await page.evaluate(() => {
          const e = document.activeElement;
          if (!e || e === document.body) return { id: 'BODY', ok: true, fim: true };
          const forte = (x) => { const c = getComputedStyle(x); return c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 2; };
          const escondido = e.matches('input') && getComputedStyle(e).opacity === '0';
          let ok = forte(e), dono = e;
          if (!ok && escondido && e.nextElementSibling) { dono = e.nextElementSibling; ok = forte(dono); }
          if (!ok && e.closest('.dx-prefixo')) { dono = e.closest('.dx-prefixo'); ok = forte(dono); }
          // o contorno fica por fora do elemento: uma área que rola (ou corta) e não deixa folga em volta come o contorno
          let cortado = '';
          if (ok) {
            const c = getComputedStyle(dono), d = Math.max(0, parseFloat(c.outlineWidth) + parseFloat(c.outlineOffset)), q = dono.getBoundingClientRect();
            for (let a = dono.parentElement; d > 0 && a && a !== document.body && !cortado; a = a.parentElement) {
              const ca = getComputedStyle(a);
              if (ca.overflowX === 'visible' && ca.overflowY === 'visible') continue;
              const ra = a.getBoundingClientRect(), x0 = ra.left + a.clientLeft - a.scrollLeft, y0 = ra.top + a.clientTop - a.scrollTop;
              const falta = Math.max(x0 - (q.left - d), y0 - (q.top - d), (q.right + d) - (x0 + a.scrollWidth), (q.bottom + d) - (y0 + a.scrollHeight));
              if (falta > 0.5) cortado = `cortado em ${Math.round(falta * 10) / 10} px por ${a.id ? '#' + a.id : '.' + String(a.className).split(' ')[0]}`;
            }
          }
          if (!ok && e.closest('.dx-mbusca')) ok = getComputedStyle(e.closest('.dx-mbusca')).boxShadow !== 'none';
          if (!ok && e.tagName === 'TR') ok = getComputedStyle(e.cells[0]).backgroundColor !== 'rgba(0, 0, 0, 0)';
          const r = e.getBoundingClientRect(), dentro = e.closest('#menu') ? 'menu' : e.closest('#tela') ? 'tela' : 'fora';
          if (!e.dataset.dxVisto) e.dataset.dxVisto = String(Math.random());
          return { id: e.dataset.dxVisto, ok, cortado, onde: dentro, visivel: r.width > 0 && r.height > 0, quem: e.tagName + '.' + String(e.className).slice(0, 40) + (e.name ? '[' + e.name + ']' : '') + ' ' + (e.textContent || '').trim().slice(0, 24) };
        });
        if (d.fim || (vistos.has(d.id) && d.id !== anterior)) break;
        anterior = d.id;
        if (vistos.has(d.id)) continue;
        vistos.add(d.id);
        if (!d.ok || !d.visivel) semFoco.push(d.quem);
        if (d.cortado) cortados.push(d.quem + ' — ' + d.cortado);
      }
      confere(vistos.size > 120, 'o Tab percorre menu, botões, abas, campos, linhas e fichas da galeria', vistos.size);
      igual(semFoco, [], 'todo elemento alcançável pelo teclado mostra o foco');
      igual(cortados, [], 'nenhum contorno de foco é cortado pela área de rolagem em que o elemento está');
      igual(await page.evaluate(() => { const f = (sel) => { const e = document.querySelector(sel); e.focus(); return e.matches(':focus-visible') || e === document.activeElement; }; return [f('#gal-tabela tr.clicavel'), f('.dx-ficha.clicavel[tabindex]'), f('.dx-kpi.clicavel')]; }), [true, true, true], 'linha clicável, ficha clicável e indicador clicável entram na ordem do teclado');
    }, { perfil: 'diretor', hash: '#galeria' });

    await secao('janela baixa: bloco que rola por dentro mantém a altura', async (s) => {
      const { page } = s;
      const alturas = () => page.evaluate(() => ['.dx-quadro', '.dx-tabela-rol', '.dx-conversa'].map((sel) => Math.round(document.querySelector('#tela > ' + sel).getBoundingClientRect().height)));
      const baixa = await alturas();
      igual(await espremidos(page), [], 'quadro, tabela e conversa postos direto na tela não são espremidos quando o conteúdo passa da janela');
      igual(await page.evaluate(() => { const m = document.getElementById('tela'); return m.scrollHeight > m.clientHeight + 400; }), true, 'quem rola é a área da tela');
      // o texto invisível de cada linha ("de alta", "de queda") fica dentro da tabela que rola: não estica a tela nem o documento
      const m = await medidas(page);
      igual([await page.evaluate(() => { const r = document.querySelector('#t-comprida .dx-tabela-rol'); return [r.querySelectorAll('.dx-so-leitor').length, r.scrollHeight > 1500, r.clientHeight <= 160]; }), m.vazioNoFim, m.paginaParaBaixo], [[60, true, true], 0, 0], 'tabela comprida com rolagem própria: o texto só para leitor de tela não cria rolagem para o vazio, nem na tela nem no documento');
      await page.setViewportSize({ width: 1500, height: 2400 });
      await quadros(page);
      igual(baixa, await alturas(), 'as alturas na janela baixa são as mesmas da janela alta');
      confere(baixa.every((a) => a > 100), 'e são as do conteúdo', baixa);
      await page.setViewportSize({ width: 1500, height: 480 });
      await ir(page, '#funil');
      await quadros(page);
      igual([await espremidos(page), await page.evaluate(() => document.querySelector('#tela .dx-quadro').getBoundingClientRect().height > 150)], [[], true], '#funil em janela baixa: o quadro continua inteiro');
    }, { perfil: 'diretor', largura: 1500, altura: 480, hash: '#t-baixa' });

    await secao('detalhes da linguagem visual do documento', async (s) => {
      const { page } = s;
      // página 21: as fileiras com tabela de muitas colunas usam a lateral estreita
      const d = await page.evaluate(() => Array.from(document.querySelectorAll('#tela .dx-duas')).map((x) => ({ estreita: x.classList.contains('estreita'), lateral: Math.round(x.querySelector('aside').getBoundingClientRect().width), sobra: Math.max(0, ...Array.from(x.querySelectorAll('.dx-tabela-rol')).map((r) => r.scrollWidth - r.clientWidth)) })));
      igual(d.map((x) => x.estreita), [false, true, true], 'DX.ui.duas aceita { estreita }');
      confere(d[1].lateral < d[0].lateral - 30 && d[1].lateral >= 280, 'a lateral estreita é menor que a normal e não passa do mínimo', d);
      igual([d[1].sobra, d[2].sobra], [0, 0], 'com a lateral estreita, as tabelas largas da página 21 cabem sem rolagem horizontal em 1500 px');
      const link = '#tela .dx-kpi-s a';
      igual(await page.evaluate((sel) => { const c = getComputedStyle(document.querySelector(sel)); return [c.fontWeight, c.textDecorationLine, c.color]; }, link), ['600', 'none', 'rgb(36, 86, 214)'], 'link: azul em negrito, sem sublinhado');
      await page.hover(link);
      igual(await page.evaluate((sel) => getComputedStyle(document.querySelector(sel)).textDecorationLine, link), 'underline', 'link: sublinha ao apontar');
      await ir(page, '#funil');
      igual(await page.evaluate(() => { const f = document.querySelector('.dx-qcartoes .dx-ficha.tom'), c = getComputedStyle(f); return [c.backgroundColor, c.borderTopColor !== getComputedStyle(document.querySelector('.dx-qcartoes .dx-ficha:not(.tom)')).borderTopColor, getComputedStyle(f.querySelector('p')).color]; }), ['rgb(255, 255, 255)', true, 'rgb(71, 84, 103)'], 'quadro: o cartão marcado continua branco e com o texto normal; só a borda muda');
      await ir(page, '#publicacoes');
      igual(await page.evaluate(() => { const f = document.querySelector('#tela form:not([class])'); return Math.round(f.querySelector('.dx-fila').getBoundingClientRect().top - f.querySelector('.dx-campos').getBoundingClientRect().bottom); }), 14, 'formulário escrito sem classe: os blocos da biblioteca ganham o respiro padrão');
    }, { perfil: 'diretor', hash: '#executiva' });

    for (const [largura, nome] of [[1070, '1070 px'], [1850, '1850 px'], [884, 'área de 820 px']]) {
      await secao(`larguras: janela de ${nome}`, async (s) => {
        const { page } = s;
        for (const rota of ['galeria', 'prazos', 'publicacoes', 'funil', 'executiva', 'dre']) {
          await ir(page, '#' + rota);
          await quadros(page);
          const m = await medidas(page);
          const esperadoMenu = largura < 1100 ? 64 : 264;
          igual([m.menu, m.area, m.rolagemDaTela, m.rolagemDaPagina, m.vazam, m.cortados], [esperadoMenu, largura - esperadoMenu, 0, 0, [], []], `#${rota}: menu de ${esperadoMenu} px, nada vaza nem é cortado e não há rolagem horizontal`);
          igual([m.vazioNoFim, m.paginaParaBaixo], [0, 0], `#${rota}: a rolagem da tela acaba onde acaba o conteúdo e o documento não passa da janela`);
          igual(await espremidos(page), [], `#${rota}: nenhum bloco com rolagem própria é espremido`);
        }
      }, { perfil: 'diretor', largura, altura: 900, hash: '#galeria' });
    }

    // A foto dos roteiros (navegador.js: n.imagem, --saida) estica a janela até caber a tela inteira. A tabela tem altura máxima
    // de 70vh: se crescesse junto com a janela, a página nunca caberia e a imagem sairia cortada.
    await secao('foto da tela inteira (navegador.js)', async (s) => {
      const { page } = s;
      const { fotografar } = require('./navegador');
      const ALTURA = 600, LARGURA = 1200;
      const png = (arquivo) => { const b = fs.readFileSync(arquivo); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
      await page.evaluate(() => {
        window.__medidas = [];
        window.addEventListener('resize', () => requestAnimationFrame(() => {
          const m = document.getElementById('tela'), rol = document.querySelector('#t-longa-tabela .dx-tabela-rol');
          window.__medidas.push({ altura: innerHeight, sobra: m.scrollHeight - m.clientHeight, tabela: rol.clientHeight, fim: document.getElementById('t-fim').getBoundingClientRect().bottom });
        }));
      });
      const antes = await page.evaluate(() => { const m = document.getElementById('tela'), rol = document.querySelector('#t-longa-tabela .dx-tabela-rol'); return { sobra: m.scrollHeight - m.clientHeight, tabela: rol.clientHeight, rola: rol.scrollHeight > rol.clientHeight, limite: getComputedStyle(rol).maxHeight }; });
      igual([antes.limite, antes.rola, antes.sobra > 1000], [ALTURA * 0.7 + 'px', true, true], 'a tela de apoio tem tabela de 70vh com rolagem própria e passa muito da janela');
      const arquivo = await fotografar(page, path.join(SAIDA, 'foto-pagina-comprida.png'));
      imagens.push(arquivo);
      const medidas = await page.evaluate(() => window.__medidas);
      const maior = medidas.reduce((a, m) => (m.altura > a.altura ? m : a), { altura: 0 });
      igual([maior.sobra < 2, maior.fim <= maior.altura, Math.abs(maior.tabela - antes.tabela) <= 1], [true, true, true], 'na janela esticada cabe a página inteira: a tabela fica presa na altura de antes e o fim da página aparece');
      const [largura, altura] = png(arquivo);
      confere(largura === LARGURA && altura === maior.altura && altura >= ALTURA + antes.sobra && altura <= ALTURA + antes.sobra + 12, 'a imagem tem a largura da janela e a altura da página inteira', { largura, altura, sobra: antes.sobra, medidas });
      igual(await page.evaluate(() => { const rol = document.querySelector('#t-longa-tabela .dx-tabela-rol'); return [innerWidth, innerHeight, rol.getAttribute('style'), getComputedStyle(rol).maxHeight, '__dxFoto' in window]; }), [LARGURA, ALTURA, null, ALTURA * 0.7 + 'px', false], 'depois da foto a janela e o estilo da tabela voltam ao que eram');
      // { janela: true }: só o que está na janela, no tamanho de agora
      const vezes = medidas.length;
      const soJanela = await fotografar(page, path.join(SAIDA, 'foto-pagina-comprida-janela.png'), { janela: true });
      imagens.push(soJanela);
      igual([png(soJanela), (await page.evaluate(() => window.__medidas)).length], [[LARGURA, ALTURA], vezes], '{ janela: true }: a imagem é só a janela, sem esticar');
    }, { perfil: 'diretor', largura: 1200, altura: 600, hash: '#t-longa' });

    // ───── imagens para conferência ─────
    await secao('imagens', async (s) => {
      const { page } = s;
      await foto(page, 'casca-executiva-1500');
      await ir(page, '#galeria');
      await foto(page, 'galeria-1500');
      for (const id of await page.evaluate(() => Array.from(document.querySelectorAll('.gal-secao')).map((x) => x.id))) await foto(page, 'galeria-' + id.replace('gal-', ''), { seletor: '#' + id });
      await ir(page, '#funil');
      await foto(page, 'casca-funil-1500');
      await page.setViewportSize({ width: 1850, height: 900 });
      await ir(page, '#executiva');
      await foto(page, 'casca-executiva-1850', { largura: 1850 });
      await page.setViewportSize({ width: 1070, height: 900 });
      await page.waitForFunction(() => Math.round(document.getElementById('menu').getBoundingClientRect().width) === 64);
      await foto(page, 'casca-executiva-1070', { largura: 1070 });
      await ir(page, '#galeria');
      await foto(page, 'galeria-1070', { largura: 1070 });
      await page.setViewportSize({ width: 884, height: 900 });
      await ir(page, '#funil');
      await foto(page, 'casca-funil-area-820', { largura: 884 });
      // notebook pequeno dentro do Bitrix24: a moldura fica baixa; menu e tela rolam cada um por si
      await page.setViewportSize({ width: 1366, height: 600 });
      await ir(page, '#executiva');
      await page.waitForFunction(() => Math.round(document.getElementById('menu').getBoundingClientRect().width) === 264);
      await foto(page, 'casca-executiva-1366x600', { largura: 1366, altura: 600, inteira: false });
      const baixo = await page.evaluate(() => { const l = document.querySelector('#menu .dx-mlista'), m = document.getElementById('tela'), pe = document.querySelector('#menu .dx-eu').getBoundingClientRect(); return [l.clientHeight > 150, l.scrollHeight > l.clientHeight, m.scrollHeight > m.clientHeight, pe.bottom <= window.innerHeight, document.documentElement.scrollHeight <= window.innerHeight]; });
      igual(baixo, [true, true, true, true, true], 'janela de 1366 × 600: a lista do menu e a tela rolam por dentro, o rodapé do menu fica à vista e a página não rola');
      confere(imagens.every((a) => fs.statSync(a).size > 3000), 'as imagens foram gravadas', imagens.length);
    }, { perfil: 'diretor', hash: '#executiva' });
    await secao('imagens: advogada', async (s) => {
      await foto(s.page, 'casca-prazos-1500');
      await s.page.setViewportSize({ width: 1070, height: 900 });
      await s.page.waitForFunction(() => Math.round(document.getElementById('menu').getBoundingClientRect().width) === 64);
      await foto(s.page, 'casca-prazos-1070', { largura: 1070 });
    }, { perfil: 'advogado', hash: '#prazos' });
    await secao('imagens: coordenador técnico', async (s) => { await foto(s.page, 'casca-publicacoes-1500'); }, { perfil: 'coord_tecnico', hash: '#publicacoes' });
    await secao('imagens: financeiro', async (s) => { await foto(s.page, 'casca-dre-1500'); }, { perfil: 'financeiro', hash: '#dre' });

    secaoAtual = 'roteiro';
    igual(apiNoServidor, [], 'nenhum pedido de /api escapou da simulação');
  } finally {
    await navegador.close().catch(() => {});
    await new Promise((ok) => servidor.close(ok));
  }
}

// DX.rota('t-args', 'x', 'y', { a: 1 }) escrito por extenso, para conferir que DX.ir aceita o que DX.rota monta
const DX_ROTA_ARGS = '#t-args/x/y?a=1';

rodar().then(() => {
  if (imagens.length) console.log('Imagens:\n' + imagens.map((a) => '  ' + a).join('\n'));
  console.log(`${total} verificações, ${falhas} falhas`);
  process.exit(falhas ? 1 : 0);
}, (e) => {
  console.error(e);
  console.log(`${total} verificações, ${falhas + 1} falhas`);
  process.exit(1);
});
