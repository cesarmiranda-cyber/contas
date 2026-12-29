/*
 * CRM DEXSATA — base do navegador: a casca (menu, roteador, modo de exibição) e a biblioteca global DX.
 * Arquivo único, sem dependências e sem etapa de build. As telas ficam em /telas/<módulo>.js e só usam o que está aqui.
 *
 * ───────────────────────────── REGRAS PARA QUEM ESCREVE TELA ─────────────────────────────
 *  1. HTML só pelo molde DX.H`…` (escapa toda interpolação). Nunca innerHTML, alert/confirm/prompt nem onclick= em HTML.
 *  2. Clique é data-a + DX.acao; envio de formulário é data-f + DX.form. Endereço só com DX.rota; servidor só com DX.api.
 *  3. abrir() devolve DX.H. Enquanto carrega, a casca mostra o esqueleto; erro em abrir() vira cartão com "Tentar de novo".
 *     Lista sem nada usa DX.ui.vazio(texto que explica o que apareceria ali). Integração inexistente usa DX.ui.naoConectado.
 *  4. Classes próprias da tela têm o prefixo do módulo (DX.css). As classes daqui começam com "dx-".
 *  5. A área da tela (main#tela) tem de 820 a 1600 px. Use DX.ui.grade / DX.ui.duas (quebram sozinhas) e, se precisar,
 *     @container tela (max-width: 900px) { … } no CSS da tela.
 *
 * ───────────────────────────── NÚCLEO ─────────────────────────────
 *  DX.eu                           resposta de /api/eu (só leitura).                  if (DX.eu.perfil === 'diretor') …
 *  DX.pode(modulo, acao?)          o perfil pode 'ver' | 'editar' | 'total'?          DX.pode('prazos', 'editar') → true
 *  DX.nivel(modulo)                nível do perfil no módulo ('' se não tem).         DX.nivel('acordos') → 'proprios'
 *  DX.conexao(nome)                integração ligada? (bitrix, whatsapp, asaas, diarios, agenda, ia)   DX.conexao('asaas') → false
 *  DX.hoje()                       hoje em Brasília, 'AAAA-MM-DD'.                    DX.hoje() → '2026-12-04'
 *  await DX.api(caminho, corpo?)   GET; com corpo (objeto) é POST. Erro → throw Error(mensagem do servidor), com e.status.
 *                                  const d = await DX.api('/api/prazos/painel');  await DX.api('/api/prazos/ciencia', { id: 12 });
 *  DX.url(caminho, params)         monta a consulta, pulando vazios.                  DX.url('/api/prazos/lista', { de, ate }) → '/api/prazos/lista?de=…'
 *
 * ───────────────────────────── HTML ─────────────────────────────
 *  DX.H`<b>${nome}</b>`            molde que escapa & < > " ' `; aceita outro DX.H, array (junta), número; null/undefined/false viram vazio.
 *                                  DX.H`<ul>${itens.map((i) => DX.H`<li>${i.nome}</li>`)}</ul>`
 *                                  Valor de atributo sempre entre aspas. Em href/src só entra #rota, /caminho, https:, mailto:, tel: (o resto vira "#").
 *  DX.cru(html)                    HTML de confiança, só constante do próprio código.  DX.cru('<br>')
 *  DX.attrs({ nome: valor })       atributos com escape; false/null somem, true vira atributo solto.   DX.H`<input ${DX.attrs({ name: 'urgente', type: 'checkbox', checked: c.urgente })}>`
 *  DX.juntar(lista, separador)     junta pulando vazios (null, undefined, false, ''). DX.juntar([c.cliente, c.tese], ' · ')
 *                                  Devolve DX.H, que é sempre verdadeiro (mesmo vazio): DX.juntar([…]) || 'outro' nunca usa o 'outro'.
 *  DX.juntarTexto(lista, separador)   o mesmo em texto puro ('' quando nada sobra), para aviso, confirmação, título e "|| alternativa";
 *                                  DX.H na lista entra como o texto dele. O separador padrão é '' (como em DX.juntar).
 *                                  DX.juntarTexto([p.tipo, p.cliente], ' · ') || 'Sem título'
 *  DX.montar(elemento, h)          troca o conteúdo; aceita elemento ou seletor; só DX.H (string lança erro).   DX.montar('#prazos-lista', h)
 *  DX.css(texto)                   estilo próprio da tela.                            DX.css('.prazos-agenda { display: grid }')
 *
 * ───────────────────────────── TELAS E ENDEREÇOS ─────────────────────────────
 *  DX.tela(nome, { titulo, menu, abrir })   registra #nome, #nome/a/b e #nome?k=v. abrir({ args, q }) devolve DX.H.
 *                                  menu: item do menu que fica aceso na tela que não é ela mesma item do menu (padrão: a própria
 *                                  rota). Rota que está no menu acende sempre o próprio item, e quem não vê o item não abre a tela.
 *                                  DX.tela('prazo', { titulo: 'Prazo', menu: 'prazos', abrir: async ({ args, q }) => DX.H`…` })
 *  DX.rota(nome, ...args, {q}?)    endereço com tudo codificado.                      DX.rota('prazo', 12) → '#prazo/12'   DX.rota('prazos', { periodo: 'mes' }) → '#prazos?periodo=mes'
 *  DX.ir(endereco, { trocar }?)    navega (trocar: sem criar passo no histórico).     DX.ir(DX.rota('pasta', 55, 'historico'))
 *  DX.recarregar()                 refaz a tela atual mantendo a rolagem e os modais abertos (devolve Promise; navegar fecha os modais).
 *                                  await DX.api(…, {…}); DX.fecharModais(); DX.recarregar();
 *  DX.atual()                      rota aberta: { nome, args, q }.                    DX.atual().args[0]
 *  DX.anterior()                   endereço (sem "#") de antes da última troca de endereço: de onde a pessoa veio.
 *                                  Use no lugar de ouvir 'hashchange': com as telas sob demanda, o arquivo da tela pode chegar
 *                                  depois da troca que trouxe a pessoa até ela.
 *  DX.titulo(texto)                troca o título do documento depois de carregar.    DX.titulo('Réplica · Ana C. Prado')
 *  DX.podeAbrir(rota)              a pessoa vê este item do menu? (a tela Ajuda mostra só o que ela usa)   DX.podeAbrir('dre')
 *  DX.perfilEm(rota)               o perfil que vale naquela tela (acesso personalizado muda por tela).   DX.perfilEm('dre') → 'financeiro'
 *  DX.selos()                      atualiza já os selos do menu (depois de POST isso acontece sozinho).
 *
 * ───────────────────────────── AÇÕES E FORMULÁRIOS ─────────────────────────────
 *  DX.acao(nome, (dados, el, ev) => …)      clique em [data-a="nome"]; dados = cópia do dataset (texto). Em <select>/<input> dispara
 *                                  na mudança, com dados.valor e dados.marcado. Função async: o botão fica desabilitado e girando até terminar.
 *                                  data-confirma="Texto" (e data-perigo) pergunta antes. Erro no manipulador → DX.aviso(mensagem, true).
 *                                  DX.acao('prazos.abrir', ({ id }) => DX.ir(DX.rota('prazo', id)));
 *  DX.form(nome, async (campos, form) => …) envio de <form data-f="nome">; campos = { nome: valor } (texto aparado; caixa → booleano;
 *                                  vários → array; o botão de envio com name entra junto). Sem envio duplo.
 *                                  Antes de chamar a função a casca confere os campos visíveis (obrigatório, mínimo e máximo, e-mail,
 *                                  número, data) e mostra o erro embaixo de cada um; a função só roda com tudo certo. Para conferir
 *                                  por conta própria: <form data-f="…" novalidate>, ou um botão com semConferir (ex.: "Salvar rascunho").
 *                                  DX.form('prazos.novo', async (c) => { await DX.api('/api/prazos/novo', c); DX.recarregar(); });
 *  DX.valores(form)                lê os campos de um formulário sem enviar.          DX.valores(el.form).periodo
 *  DX.erroCampo(form, nome, msg)   mostra (ou limpa, com '') o erro embaixo de um campo de DX.ui.campo; some quando a pessoa mexe no campo.
 *                                  DX.erroCampo(form, 'data', 'Passou do prazo fatal.')
 *
 * ───────────────────────────── AVISOS E MODAIS ─────────────────────────────
 *  DX.aviso(texto, erro?)          mensagem rápida no canto.                          DX.aviso('Prazo reagendado.');  DX.aviso(e.message, true);
 *  DX.modal(titulo, h, { largura, fixo, aoFechar })   abre e devolve o elemento do modal. largura: 'pequena' | 'media' | 'grande' | px.
 *                                  fixo: não fecha com Esc nem clique fora.           DX.modal('Checklist', DX.H`…`, { largura: 'grande' })
 *  DX.fecharModal()                fecha o modal de cima.
 *  DX.fecharModais()               fecha todos os modais abertos, os de baixo também (cada um chama o seu aoFechar).
 *  await DX.confirmar(texto, { perigo, titulo, botao, cancelar })   → true | false. botao: rótulo do sim; cancelar: rótulo do não
 *                                  (padrão "Cancelar"). perigo: botão vermelho, e o foco começa no não.
 *                                  if (await DX.confirmar('Cancelar este prazo?', { perigo: true, botao: 'Cancelar prazo', cancelar: 'Manter' })) …
 *  await DX.perguntar(titulo, campos, { botao, cancelar, perigo, largura, texto, enviar })   formulário curto → { nome: valor } | null.
 *                                  Campos como em DX.ui.campo; confere obrigatorio, min e max antes de fechar. botao e cancelar: rótulos;
 *                                  perigo: botão de envio vermelho; largura: como em DX.modal (padrão 'media'); texto: parágrafo acima
 *                                  dos campos. enviar: async (valores) => … roda com o modal aberto (erro aparece dentro dele, sem
 *                                  perder o que foi digitado).
 *                                  const r = await DX.perguntar('Reagendar', [{ nome: 'data', rotulo: 'Nova data', tipo: 'data', obrigatorio: true },
 *                                    { nome: 'motivo', rotulo: 'Motivo', tipo: 'area', obrigatorio: true, min: 10 }], { botao: 'Reagendar' });
 *
 * ───────────────────────────── ARQUIVOS ─────────────────────────────
 *  await DX.arquivo({ aceitar, maxMB, varios })   escolhe e lê → { nome, base64, tamanho, tipo } | null (cancelou). Tipo ou tamanho
 *                                  errado → throw. Chame no começo do manipulador do clique (o navegador exige o gesto).
 *                                  const a = await DX.arquivo({ aceitar: '.pdf', maxMB: 10 });
 *  await DX.baixar(caminho, nome?) busca com os cabeçalhos do CRM e salva (nome do Content-Disposition se não vier).   await DX.baixar(DX.url('/api/pastas/arquivo', { id }))
 *  DX.csv(nome, cabecalho, linhas) exporta para Excel (; e BOM; número com vírgula; fórmula neutralizada).   DX.csv('prazos.csv', ['Cliente', 'Fatal'], [['Ana', '04/12']])
 *
 * ───────────────────────────── FORMATOS (pt-BR, fuso de Brasília; vazio ou inválido → '—') ─────────────────────────────
 *  DX.fmt.data('2026-12-04') → '04/12' (com o ano quando não é o ano corrente)      DX.fmt.dataLonga(v) → 'Quinta-feira, 3 de dezembro de 2026'
 *  DX.fmt.dataHora(iso) → '03/12 10:42'      DX.fmt.hora(iso) → '10:42'      DX.fmt.diaSemana(v) → 'Quinta, 3 de dezembro'
 *  DX.fmt.mes('2026-12') → 'dezembro de 2026'      DX.fmt.mesCurto('2026-12') → 'Dez'      DX.fmt.relativo(data) → 'Hoje' | 'Amanhã' | 'Em 2 dias' | 'Há 3 dias'
 *  DX.fmt.ha(iso) → 'há 3h40' | 'há 12 min' | 'há 61 dias'      DX.fmt.duracao(85) → '1h25'
 *  DX.fmt.dinheiro(1234.5) → 'R$ 1.234,50'   DX.fmt.dinheiro(186420, 0) → 'R$ 186.420'   negativo → '− R$ 1.234,50'
 *  DX.fmt.numero(1234.5) → '1.234,5'      DX.fmt.pct(26.9, 1) → '26,9%'      DX.fmt.compacto(186420) → '186,4 mil'
 *  DX.fmt.doc('55264011820') → '552.640.118-20' (CPF ou CNPJ)      DX.fmt.telefone('51998201144') → '(51) 99820-1144'
 *  DX.fmt.iniciais('Dra. Beatriz Lopes') → 'BL'      DX.fmt.tamanho(1234567) → '1,2 MB'      DX.fmt.plural(3, 'prazo') → '3 prazos'
 *
 * ───────────────────────────── COMPONENTES (todos devolvem DX.H; texto passado como string é sempre escapado) ─────────────────────────────
 *  Tons: 'azul' 'verde' 'vermelho' 'laranja' 'cinza' 'roxo'. Só nos gráficos valem também 'marinho' 'celeste' 'terra' 'prata'.
 *
 *  Estrutura
 *  DX.ui.cabecalho({ sobre, trilha, titulo, sub, chips, acoes })   topo da tela.     DX.ui.cabecalho({ sobre: DX.fmt.dataLonga(DX.hoje()), titulo: 'Meus prazos', acoes: DX.ui.botao({…}) })
 *                                  trilha: [{ rotulo: 'Meus prazos', href: DX.rota('prazos') }, { rotulo: 'Réplica' }]
 *  DX.ui.pilha([h, h])             blocos um embaixo do outro, com o espaço padrão.
 *  DX.ui.fila([h, h], { separar, fim })   lado a lado, quebrando linha (botões, etiquetas).   DX.ui.fila([DX.ui.chip('TJRS'), DX.ui.chip('Urgente', 'vermelho')])
 *  DX.ui.grade([h, h, h], { min, colunas })   grade que quebra sozinha (min: largura mínima em px; ou colunas fixas: 2, 3, 4).   DX.ui.grade(cartoes, { colunas: 3 })
 *  DX.ui.duas(principal, lateral, { estreita })   coluna larga + coluna lateral; empilha quando falta largura (estreita: lateral
 *                                  menor, para tabela de muitas colunas ao lado).     DX.ui.duas([cartaoTabela], [cartaoA, cartaoB])
 *
 *  Indicadores e cartões
 *  DX.ui.kpi({ rotulo, valor, sub, tom, subTom, realce, progresso, href, acao, dados })   indicador. tom pinta o número; realce: true
 *                                  pinta também a borda; realce: 'forte' pinta o fundo (o número que resume a tela).
 *                                  DX.ui.kpi({ rotulo: 'Em atraso', valor: 3, tom: 'vermelho', realce: true })   progresso: [17, 23]
 *  DX.ui.kpis([kpi | {…}])         fileira de indicadores (aceita os objetos direto).  DX.ui.kpis([{ rotulo: 'Prazos de hoje', valor: 6 }, { rotulo: 'Em atraso', valor: 0, tom: 'verde' }])
 *  DX.ui.cartao({ etiqueta, titulo, sub, acoes, corpo, rodape, tom, contorno, id })   cartão. tom: fundo colorido (alerta); contorno: só a borda.
 *                                  DX.ui.cartao({ etiqueta: 'Clientes aguardando resposta', titulo: '2 clientes pediram para falar com você', tom: 'vermelho' })
 *  DX.ui.ficha({ titulo, texto, rodape, tom, acoes, acao, dados, href })   cartão pequeno: item de quadro, de caixa de entrada, de lista.
 *                                  DX.ui.ficha({ titulo: 'Marcos A. Silva', texto: 'sem assinatura há 24h', rodape: 'Meta · Rescisão', tom: 'vermelho' })
 *  DX.ui.lista([{ rotulo, sub, valor, tom, forte, chip, chipTom }], { linhas })   linhas "rótulo … valor" (linhas: true separa com fio).
 *                                  DX.ui.lista([{ rotulo: 'Entradas previstas', valor: 'R$ 212.300', tom: 'verde' }])
 *  DX.ui.fatos([{ rotulo, valor, sub }])   quadrinhos de resumo (fase atual, pedido, cliente).
 *  DX.ui.nota(texto, tom)          faixa de informação dentro do cartão.              DX.ui.nota('CPF não encontrado: será criada uma pasta nova.', 'verde')
 *
 *  Etiquetas
 *  DX.ui.chip(texto, tom, { cheio })   etiqueta (cinza se não disser o tom).          DX.ui.chip('Vence hoje', 'vermelho')   DX.ui.chip('3 hoje', 'vermelho', { cheio: true })
 *  DX.ui.prioridade('P1')          P1 vermelho, P2 laranja, P3 azul, Auto cinza.
 *  DX.ui.avatar(nome, { tamanho }) círculo com as iniciais ('p' | 'm' | 'g').
 *  DX.ui.variacao(13)              ▲ 13% verde, ▼ 39% vermelho ({ inverso: true } quando cair é bom).
 *  DX.ui.icone(nome)               ícone de linha: relogio pessoas caixa documento mais-circulo grafico calendario dinheiro cartao conversa play escudo ajuda
 *                                  busca fechar check alerta info seta baixar enviar anexo planilha lapis lixeira olho cadeado tomada atualizar
 *                                  mais sino pasta usuario telefone robo balanca filtro externo copiar menu recolher expandir.
 *
 *  Navegação dentro da tela
 *  DX.ui.abas([{ id, rotulo, selo, href }], ativa, acao, { vertical })   abas; sem href, cada aba é botão com data-a=acao e data-id=id.
 *                                  DX.ui.abas([{ id: 'resumo', rotulo: 'Resumo' }, { id: 'docs', rotulo: 'Documentos', selo: 24 }], 'resumo', 'prazo.aba')
 *  DX.ui.pilulas([{ id, rotulo, selo, tom }], ativa, acao)   filtros em pílula.       DX.ui.pilulas([{ id: 'hoje', rotulo: 'Hoje' }, { id: 'semana', rotulo: 'Semana' }], 'hoje', 'prazos.periodo')
 *
 *  Tabela
 *  DX.ui.tabela({ colunas, linhas, vazio, linha, altura, densa })
 *    colunas: [{ rotulo, chave, celula: (l, i) => h, sub: 'chave' | (l) => h, alinhar: 'direita' | 'centro', largura, forte }] (ou só o texto do rótulo)
 *    linhas:  objetos (lidos por chave/celula), arrays de células, ou { celulas: […], tom, forte, acao, dados } ou { secao: 'Título', tom }
 *    linha:   (l, i) => ({ acao, dados, tom, forte })  — acao torna a linha clicável (data-a) e alcançável pelo teclado
 *    altura:  px da rolagem própria com cabeçalho fixo (padrão: até 70% da janela; false deixa crescer)
 *                                  DX.ui.tabela({ colunas: [{ rotulo: 'Cliente', chave: 'cliente', sub: 'processo', forte: true },
 *                                    { rotulo: 'Fatal', celula: (p) => DX.fmt.data(p.dataFatal) }], linhas: prazos, vazio: 'Nenhum prazo para hoje.',
 *                                    linha: (p) => ({ acao: 'prazos.abrir', dados: { id: p.id } }) })
 *
 *  Estados
 *  DX.ui.vazio(texto, { titulo, acoes, icone })   lugar vazio, dizendo o que apareceria ali.
 *  DX.ui.naoConectado(nome, explicacao, { acoes })   integração que não existe (nome: whatsapp, asaas, diarios, agenda, ia, bitrix ou texto livre).
 *                                  DX.ui.naoConectado('asaas', 'Os boletos são emitidos no Asaas à mão; registre aqui o pagamento.')
 *  DX.ui.carregando(linhas?)       esqueleto para um pedaço que carrega depois.
 *  DX.ui.erro(mensagem, { titulo, acao, dados, tentar })   cartão de erro com "Tentar de novo" (padrão: refaz a tela).
 *
 *  Histórico, conversa, quadro
 *  DX.ui.linhaTempo([{ quando, titulo, texto, quem, tom }], { modo })   modo: 'linhas' (data à esquerda) | 'pontos' (etapas de um
 *                                  andamento) | 'regua' (marco em etiqueta: D-3, D0, D+3). quando: ISO/data (formata sozinho) ou texto pronto.
 *                                  DX.ui.linhaTempo(eventos)   DX.ui.linhaTempo([{ quando: 'D+3', texto: 'Alerta à coordenação', tom: 'laranja' }], { modo: 'regua' })
 *  DX.ui.conversa([{ de, texto, quando, quem }], { altura, comeco })   de: 'cliente' | 'ia' | 'humano' | 'sistema'. *negrito* do WhatsApp vale.
 *                                  Abre rolada no fim (a última mensagem); comeco: true abre no começo (texto longo para ler de cima).
 *                                  DX.ui.conversa([{ de: 'cliente', texto: 'Como está meu processo?', quando: iso }, { de: 'ia', texto: 'Olá, Ana!…' }])
 *  DX.ui.quadro([{ titulo, selo, tom, cartoes: [h], vazio }], { altura })   kanban; cada coluna rola sozinha.
 *                                  DX.ui.quadro([{ titulo: 'Novo lead', selo: 42, cartoes: leads.map((l) => DX.ui.ficha({ titulo: l.nome })) }])
 *
 *  Gráficos (SVG; passe o ponteiro para ver os valores; "Ver números" abre a tabela)
 *  DX.ui.colunas({ rotulos, series: [{ nome, tom, valores }], empilhado, formato, altura, destaque, notas, rotular })
 *                                  formato: 'numero' | 'dinheiro' | 'pct' | (v) => texto. destaque: 'ultimo' | índice.
 *                                  notas: linha extra sob cada rótulo; cada posição é texto ou { texto, tom, curto, dica } (tom da base: a nota
 *                                  sai pintada, ex.: verde no mês de lucro e vermelho no de prejuízo; curto: a forma que entra só enquanto a nota
 *                                  encostaria na vizinha — no cartão estreito, "+3 mil" no lugar de "+2,8 mil" — e sai quando volta o espaço;
 *                                  dica: linha a mais na dica da coluna, com o valor cheio).
 *                                  DX.ui.colunas({ rotulos: ['Jul', 'Ago'], series: [{ nome: 'Pacote mensal', tom: 'marinho', valores: [62, 68] }], empilhado: true, formato: 'dinheiro' })
 *                                  notas: resultados.map((v) => ({ texto: DX.fmt.dinheiro(v), tom: v < 0 ? 'vermelho' : 'verde' }))
 *  DX.ui.barras([{ rotulo, valor, tom, texto }], { total, formato, degrade })   barras horizontais (degrade: do escuro ao claro, para funil).
 *  DX.ui.rosca([{ rotulo, valor, tom }], { centro, sub, formato })   rosca com legenda.
 *  DX.ui.barra([{ rotulo, valor, tom, texto }], { legenda, formato })   barra única dividida em partes, com legenda e valores.
 *  DX.ui.progresso(valor, total, tom, { rotulo })   barra de progresso.               DX.ui.progresso(17, 23, 'azul')
 *  DX.ui.mini([18, 20, 22, 31], tom)   colunas miúdas para célula de tabela (a última em destaque).
 *
 *  Formulário
 *  DX.ui.campo({ rotulo, nome, tipo, valor, opcoes, obrigatorio, ajuda, erro, min, max, dica, linhas, largo, vazio, colunas, desabilitado, atributos })
 *    tipo: texto (padrão) email tel busca numero dinheiro data hora datahora area selecao caixa escolha varios oculto
 *    opcoes: ['A', 'B'] ou [{ valor, rotulo }] ou [{ id, nome }].  escolha = botões de opção (um);  varios = botões de opção (vários → array)
 *    min/max: caracteres nos textos; valor em numero e dinheiro; data em data.  largo: ocupa a linha inteira da grade.
 *                                  DX.ui.campo({ rotulo: 'Tese', nome: 'tese', tipo: 'escolha', opcoes: ['Trabalhista', 'Revisional bancária'], valor: 'Trabalhista' })
 *  DX.ui.campos([campo | {…}], { colunas })   grade de campos (aceita os objetos direto).   DX.ui.campos([{ rotulo: 'Nome', nome: 'nome' }, { rotulo: 'CPF', nome: 'cpf' }], { colunas: 2 })
 *                                  Formulário inteiro: <form data-f="…" class="dx-pilha"> empilha campos, notas e botões com o respiro padrão.
 *                                  DX.H`<form data-f="prazos.novo" class="dx-pilha">${DX.ui.campos([…])}${DX.ui.fila([DX.ui.botao({ rotulo: 'Salvar', tipo: 'primario', enviar: true })], { fim: true })}</form>`
 *  DX.ui.botao({ rotulo, acao, dados, tipo, pequeno, icone, href, enviar, semConferir, largo, desabilitado, confirma, titulo, nome, valor })
 *    tipo: 'primario' | 'secundario' (padrão) | 'perigo' | 'texto' | 'escuro' | 'verde'.  enviar: botão de envio do formulário
 *    (com semConferir, envia sem a conferência dos campos).
 *                                  DX.ui.botao({ rotulo: 'Abrir', acao: 'prazos.abrir', dados: { id: p.id } })   DX.ui.botao({ rotulo: 'Salvar', tipo: 'primario', enviar: true })
 *
 *  Classes soltas para o HTML da tela: dx-mt (texto apagado) · dx-pq (texto pequeno) · dx-forte · dx-dir (à direita) · dx-num (algarismos alinhados)
 *  · dx-fila · dx-pilha · dx-so-leitor (só para leitor de tela) · t-azul … t-roxo com dx-cor (pinta o texto no tom).
 *  Área com rolagem própria criada pela tela (overflow: auto no CSS do módulo) leva também position: relative, senão o texto
 *  de dx-so-leitor que estiver dentro dela estica a página por baixo.
 */
(function () {
'use strict';

const tem = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);

/* ───────────── 1. HTML seguro ───────────── */

// O resultado do molde é um objeto próprio: quem monta HTML só aceita isto, então texto cru nunca vira marcação por engano.
function Html(texto) { this.html = texto; Object.freeze(this); }
Html.prototype.toString = function () { return this.html; };

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
const escapar = (v) => String(v).replace(/[&<>"'`]/g, (c) => ESCAPES[c]);
const semTags = (v) => (v instanceof Html ? v.html.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39|#96);/g, (m, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#96': '`' }[e])) : String(v == null ? '' : v));

function emTexto(v) {
  if (v == null || v === false || v === true) return '';
  if (v instanceof Html) return v.html;
  if (Array.isArray(v)) { let s = ''; for (const x of v) s += emTexto(x); return s; }
  if (typeof v === 'function') throw new TypeError('DX.H recebeu uma função: faltou chamá-la.');
  if (typeof v === 'object' && typeof v.then === 'function') throw new TypeError('DX.H recebeu uma Promise: faltou "await" antes de montar o HTML.');
  return escapar(v);
}
function emAtributo(v) {
  if (v == null || v === false || v === true) return '';
  if (Array.isArray(v)) return v.map(emAtributo).filter(Boolean).join(' ');
  // um DX.H dentro de atributo já tem as entidades certas; só não pode fechar as aspas nem abrir tag
  if (v instanceof Html) return v.html.replace(/[<>"'`]/g, (c) => ESCAPES[c]);
  return escapar(v);
}
const ENDERECO_OK = /^(?:#|\/(?!\/)|\?|\.{1,2}\/|https?:\/\/|mailto:|tel:|blob:|data:image\/(?:png|jpeg|gif|webp);base64,)/i;
function emEndereco(v) {
  if (v == null || v === false || v === true) return '';
  const s = String(v instanceof Html ? v.html : v).trim();
  if (!s) return '';
  return ENDERECO_OK.test(s) ? escapar(s) : '#';
}
function emTag(v) {
  if (v == null || v === false || v === true) return '';
  if (v instanceof Html) return v.html;
  if (Array.isArray(v)) return v.map(emTag).filter(Boolean).join(' ');
  const s = String(v);
  return /^[a-zA-Z][a-zA-Z-]*$/.test(s) && !/^on/i.test(s) ? s : '';
}

const ATRIBUTOS_DE_ENDERECO = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'poster', 'data', 'background', 'ping']);
const moldes = new WeakMap();

// Lê as partes fixas do molde uma vez só e diz em que lugar cai cada interpolação:
// 0 texto · 1 valor de atributo entre aspas · 2 começo de atributo de endereço · 3 dentro da tag, fora de aspas.
function analisar(partes) {
  const fixo = partes.join('\u0001');
  if (/<\s*\/?\s*(script|style|iframe|frame|object|embed|base|meta|link)\b/i.test(fixo)) throw new Error('DX.H: o molde não pode ter <script>, <style>, <iframe>, <object>, <embed>, <base>, <meta> nem <link>.');
  if (/javascript\s*:/i.test(fixo)) throw new Error('DX.H: "javascript:" não entra em molde. Use data-a e DX.acao.');
  if (/<!--/.test(fixo)) throw new Error('DX.H: o molde não leva comentário HTML.');
  if (/<[^>]*\son[a-z]+\s*=/i.test(fixo)) throw new Error('DX.H: atributo de evento (onclick=…) não é permitido. Use data-a e DX.acao.');
  const ctx = [];
  let estado = 0, attr = '';
  for (let i = 0; i < partes.length; i++) {
    const s = partes[i];
    for (let k = 0; k < s.length; k++) {
      const c = s[k];
      if (estado === 0) { if (c === '<' && /[a-zA-Z/!]/.test(s[k + 1] || '')) estado = 1; }
      else if (estado === 1) {
        if (c === '>') estado = 0;
        else if (c === '"' || c === "'") {
          estado = c === '"' ? 2 : 3;
          const m = /([^\s"'<>/=]+)\s*=\s*$/.exec(s.slice(0, k));
          attr = m ? m[1].toLowerCase() : '';
          if (/^on/.test(attr) || attr === 'srcdoc') throw new Error(`DX.H: o atributo "${attr}" não é permitido. Use data-a e DX.acao.`);
        }
      } else if ((estado === 2 && c === '"') || (estado === 3 && c === "'")) { estado = 1; attr = ''; }
    }
    if (i === partes.length - 1) break;
    if (estado === 0) ctx.push(0);
    else if (estado === 1) {
      if (/=\s*$/.test(s)) throw new Error('DX.H: ponha o valor do atributo entre aspas — nome="${valor}".');
      ctx.push(3);
    } else ctx.push(ATRIBUTOS_DE_ENDERECO.has(attr) && /=\s*["']$/.test(s) ? 2 : 1);
  }
  return ctx;
}

function H(partes, ...valores) {
  if (!Array.isArray(partes) || !Array.isArray(partes.raw)) throw new TypeError('DX.H é um molde: escreva DX.H`<b>${texto}</b>`.');
  let ctx = moldes.get(partes);
  if (!ctx) { ctx = analisar(partes); moldes.set(partes, ctx); }
  let s = partes[0];
  for (let i = 0; i < valores.length; i++) {
    const v = valores[i], c = ctx[i];
    s += (c === 0 ? emTexto(v) : c === 1 ? emAtributo(v) : c === 2 ? emEndereco(v) : emTag(v)) + partes[i + 1];
  }
  return new Html(s);
}

function cru(html) {
  if (typeof html !== 'string') throw new TypeError('DX.cru só aceita texto, e só constante do próprio código.');
  return new Html(html);
}

function attrs(o) {
  let s = '';
  for (const k of Object.keys(o || {})) {
    const v = o[k];
    if (v == null || v === false) continue;
    const nome = k.toLowerCase();
    if (!/^[a-z_:][a-z0-9_:.-]*$/.test(nome) || /^on/.test(nome) || nome === 'srcdoc') throw new Error(`DX.attrs: o atributo "${k}" não é permitido.`);
    s += v === true ? ' ' + k : ' ' + k + '="' + (ATRIBUTOS_DE_ENDERECO.has(nome) ? emEndereco(v) : emAtributo(v)) + '"';
  }
  return new Html(s);
}
// { casoId: 12 } → data-caso-id="12", para o manipulador ler dados.casoId
function dadosAttr(d) {
  if (!d || typeof d !== 'object') return '';
  const o = {};
  for (const k of Object.keys(d)) {
    if (d[k] == null || d[k] === false || k === 'a' || k === 'f') continue;
    o['data-' + String(k).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())] = d[k] === true ? '1' : d[k];
  }
  return attrs(o);
}

function juntar(lista, separador) {
  const itens = (lista || []).filter((x) => x != null && x !== false && x !== '');
  return H`${itens.map((x, i) => (i ? H`${separador == null ? '' : separador}${x}` : x))}`;
}
// Texto puro de um valor, como DX.H o mostraria (DX.H vira o texto dele, sem marcação).
function textoDe(v) {
  if (v == null || v === false || v === true) return '';
  if (v instanceof Html) return semTags(v);
  if (Array.isArray(v)) return v.map(textoDe).join('');
  return String(v);
}
// O DX.juntar devolve DX.H, que é sempre "verdadeiro": para aviso, confirmação e "|| alternativa" vale esta, que devolve texto.
function juntarTexto(lista, separador) {
  return (lista || []).map(textoDe).filter((x) => x !== '').join(textoDe(separador));
}

function montar(alvo, h) {
  if (typeof h === 'string') throw new TypeError('DX.montar não aceita texto cru: monte o HTML com DX.H`…`.');
  let html;
  if (h == null || h === false) html = '';
  else if (h instanceof Html) html = h.html;
  else if (Array.isArray(h)) html = emTexto(h);
  else throw new TypeError('DX.montar só aceita o resultado de DX.H.');
  const el = typeof alvo === 'string' ? document.querySelector(alvo) : alvo;
  if (!el) return null;
  el.innerHTML = html;
  observarNotas(el);
  fecharLinks(el);
  // Quem confere os campos é a casca: o erro sai em português, embaixo de cada campo, igual em todo formulário (o balão do
  // navegador vem no idioma do navegador e some sozinho). Formulário que a tela já escreveu com novalidate fica como está.
  for (const f of el.querySelectorAll('form[data-f]:not([novalidate])')) { f.noValidate = true; f.setAttribute('data-dx-confere', ''); }
  return el;
}

const estilos = new Set();
function css(texto) {
  const t = String(texto == null ? '' : texto).trim();
  if (!t || estilos.has(t)) return;
  estilos.add(t);
  const el = document.createElement('style');
  el.setAttribute('data-dx-tela', '');
  el.textContent = t;
  document.head.appendChild(el);
}

/* ───────────── 2. Memória do navegador ───────────── */

// Dentro da moldura do Bitrix24 o navegador pode bloquear o armazenamento: nesse caso o valor vive só na memória desta página.
function cofre(nomeDoArmazem) {
  const memoria = Object.create(null);
  const armazem = () => { try { return window[nomeDoArmazem]; } catch (e) { return null; } };
  return {
    ler(chave) {
      try { const a = armazem(); const v = a && a.getItem(chave); if (v != null) return v; } catch (e) { /* bloqueado: vale a memória */ }
      return memoria[chave] || '';
    },
    guardar(chave, valor) {
      const vazio = valor == null || valor === '';
      if (vazio) delete memoria[chave]; else memoria[chave] = String(valor);
      try { const a = armazem(); if (a) { if (vazio) a.removeItem(chave); else a.setItem(chave, String(valor)); } } catch (e) { /* bloqueado: vale a memória */ }
    },
  };
}
const sessao = cofre('sessionStorage');
const duravel = cofre('localStorage');
const K = { demo: 'dx.demo', persona: 'dx.persona', como: 'dx.como', menu: 'dx.menu' };

/* ───────────── 3. Formatos ───────────── */

const FUSO = 'America/Sao_Paulo';
const fPartes = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const NADA = '—';
const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function partesDe(t) {
  const o = {};
  for (const p of fPartes.formatToParts(new Date(t))) o[p.type] = p.value;
  return { a: o.year, m: o.month, d: o.day, h: o.hour, min: o.minute };
}
// Data pura ('AAAA-MM-DD') é dia de calendário e não muda com o fuso; instante (ISO com hora) é convertido para Brasília.
function lerData(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'string') {
    const s = v.trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (m) {
      const c = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
      if (c.getUTCFullYear() !== +m[1] || c.getUTCMonth() !== +m[2] - 1 || c.getUTCDate() !== +m[3]) return null;
      return { a: m[1], m: m[2], d: m[3], temHora: false, t: c.getTime() };
    }
    if (!/^\d{4}-\d{2}-\d{2}[T ]/.test(s)) return null;
    const t = Date.parse(s);
    return Number.isFinite(t) ? Object.assign(partesDe(t), { temHora: true, t }) : null;
  }
  const t = v instanceof Date ? v.getTime() : typeof v === 'number' ? v : NaN;
  return Number.isFinite(t) ? Object.assign(partesDe(t), { temHora: true, t }) : null;
}
const hoje = () => { const p = partesDe(Date.now()); return `${p.a}-${p.m}-${p.d}`; };
const diaUTC = (d) => Date.UTC(+d.a, +d.m - 1, +d.d);
const diasAte = (d) => Math.round((diaUTC(d) - diaUTC(lerData(hoje()))) / 864e5);
const comAno = (d) => (d.a === hoje().slice(0, 4) ? `${d.d}/${d.m}` : `${d.d}/${d.m}/${d.a}`);
function numeroDe(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  if (typeof v !== 'string' || v.trim() === '') return NaN;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}
// Valor em reais como a pessoa digita: "2.500,00", "2500,5", "2.500" (ponto de milhar) ou "2500.5"
function numeroDigitado(v) {
  const s = String(v == null ? '' : v).trim().replace(/^R\$\s*/i, '');
  if (!s) return NaN;
  if (s.includes(',')) return Number(s.replace(/\./g, '').replace(',', '.'));
  return Number(/^-?\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s);
}

const fmt = {
  data(v) { const d = lerData(v); return d ? comAno(d) : NADA; },
  dataLonga(v) { const d = lerData(v); return d ? `${maiuscula(DIAS[new Date(diaUTC(d)).getUTCDay()])}, ${+d.d} de ${MESES[+d.m - 1]} de ${d.a}` : NADA; },
  diaSemana(v) { const d = lerData(v); return d ? `${maiuscula(DIAS[new Date(diaUTC(d)).getUTCDay()].replace('-feira', ''))}, ${+d.d} de ${MESES[+d.m - 1]}` : NADA; },
  dataHora(v) { const d = lerData(v); return !d ? NADA : d.temHora ? `${comAno(d)} ${d.h}:${d.min}` : comAno(d); },
  hora(v) { const d = lerData(v); return d && d.temHora ? `${d.h}:${d.min}` : NADA; },
  mes(v) { const d = lerData(/^\d{4}-\d{2}$/.test(String(v)) ? v + '-01' : v); return d ? `${MESES[+d.m - 1]} de ${d.a}` : NADA; },
  mesCurto(v) { const d = lerData(/^\d{4}-\d{2}$/.test(String(v)) ? v + '-01' : v); return d ? maiuscula(MESES[+d.m - 1].slice(0, 3)) : NADA; },
  relativo(v) {
    const d = lerData(v); if (!d) return NADA;
    const n = diasAte(d);
    return n === 0 ? 'Hoje' : n === 1 ? 'Amanhã' : n === -1 ? 'Ontem' : n > 0 ? `Em ${n} dias` : `Há ${-n} dias`;
  },
  ha(v) {
    const d = lerData(v); if (!d) return NADA;
    if (!d.temHora) { const n = diasAte(d); return n === 0 ? 'hoje' : `${n < 0 ? 'há' : 'em'} ${Math.abs(n)} dia${Math.abs(n) === 1 ? '' : 's'}`; }
    const dif = Date.now() - d.t, min = Math.floor(Math.abs(dif) / 60000), pre = dif < 0 ? 'em ' : 'há ';
    if (min < 1) return 'agora';
    if (min < 60) return `${pre}${min} min`;
    if (min < 1440) { const h = Math.floor(min / 60), m = min % 60; return `${pre}${h}h${m ? String(m).padStart(2, '0') : ''}`; }
    const dias = Math.floor(min / 1440);
    return `${pre}${dias} dia${dias === 1 ? '' : 's'}`;
  },
  duracao(minutos) {
    const n = numeroDe(minutos); if (!Number.isFinite(n) || n < 0) return NADA;
    const t = Math.round(n), h = Math.floor(t / 60), m = t % 60;
    return h ? `${h}h${m ? String(m).padStart(2, '0') : ''}` : `${m}min`;
  },
  dinheiro(v, casas) {
    const n = numeroDe(v); if (!Number.isFinite(n)) return NADA;
    const c = casas === 0 ? 0 : 2;
    const s = Math.abs(n).toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });
    return (n < 0 && s !== (0).toLocaleString('pt-BR', { minimumFractionDigits: c }) ? '− ' : '') + 'R$ ' + s;
  },
  numero(v, casas) {
    const n = numeroDe(v); if (!Number.isFinite(n)) return NADA;
    return n.toLocaleString('pt-BR', casas == null ? { maximumFractionDigits: 2 } : { minimumFractionDigits: casas, maximumFractionDigits: casas });
  },
  pct(v, casas) { const n = numeroDe(v); return Number.isFinite(n) ? fmt.numero(n, casas == null ? 0 : casas) + '%' : NADA; },
  compacto(v) {
    const n = numeroDe(v); if (!Number.isFinite(n)) return NADA;
    return n.toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).replace(/ /g, ' ');
  },
  doc(v) {
    const s = String(v == null ? '' : v).trim(), d = s.replace(/\D/g, '');
    if (d.length === 11 && !/[*]/.test(s)) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
    if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
    return s || NADA;
  },
  telefone(v) {
    const s = String(v == null ? '' : v).trim(); let d = s.replace(/\D/g, '');
    if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
    if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
    if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return s || NADA;
  },
  iniciais(nome) {
    const p = String(nome == null ? '' : nome).replace(/(^|\s)(dra?|sra?|srta)\.?(?=\s)/gi, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/)
      .filter((x) => x && !/^(de|da|do|das|dos|e)$/i.test(x));
    if (!p.length) return NADA;
    return (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  },
  tamanho(bytes) {
    const n = numeroDe(bytes); if (!Number.isFinite(n) || n < 0) return NADA;
    if (n < 1024) return `${Math.round(n)} B`;
    if (n < 1048576) return `${Math.max(1, Math.round(n / 1024))} KB`;
    return `${(n / 1048576).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
  },
  plural(n, um, varios) { const v = numeroDe(n); return `${Number.isFinite(v) ? fmt.numero(v) : 0} ${v === 1 ? um : varios || um + 's'}`; },
};

/* ───────────── 4. Servidor ───────────── */

function erroDe(mensagem, status) {
  const e = new Error(mensagem);
  e.status = status || 0;
  e.dx = true;                       // erro com mensagem para a pessoa (não é defeito de código)
  return e;
}
function cabecalhosDoModo() {
  const h = {};
  if (sessao.ler(K.demo) === '1') { h['X-DX-Demo'] = '1'; const p = sessao.ler(K.persona); if (p) h['X-DX-Persona'] = p; }
  const c = sessao.ler(K.como);
  if (c) h['X-DX-Como'] = c;
  return h;
}
const MENSAGEM_PADRAO = { 401: 'Você não tem acesso a esta função.', 403: 'Você não tem acesso a esta função.', 404: 'Não encontrado.', 413: 'O arquivo ou o pedido é grande demais.' };

async function pedir(caminho, op) {
  op = op || {};
  if (typeof caminho !== 'string' || caminho[0] !== '/' || caminho[1] === '/' || caminho.includes('\\')) throw new Error('DX.api só chama o próprio servidor: o caminho começa com "/".');
  const cab = cabecalhosDoModo();
  cab.Accept = op.bruto ? '*/*' : 'application/json';
  const pedido = { method: 'GET', headers: cab, credentials: 'same-origin', cache: 'no-store' };
  let texto = '';
  if (op.corpo != null) {
    texto = JSON.stringify(op.corpo);
    pedido.method = 'POST'; pedido.body = texto;
    cab['Content-Type'] = 'application/json'; cab['X-DX'] = '1';
  }
  const controle = new AbortController();
  pedido.signal = controle.signal;
  const limite = setTimeout(() => controle.abort(), op.bruto || texto.length > 100000 ? 120000 : 30000);
  try {
    let r;
    try { r = await fetch(caminho, pedido); }
    catch (e) { throw erroDe(controle.signal.aborted ? 'O servidor demorou para responder. Tente de novo.' : 'Sem conexão com o servidor.', 0); }
    const tipo = r.headers.get('content-type') || '';
    let d = null;
    try {
      if (r.ok && op.bruto) return { blob: await r.blob(), disposicao: r.headers.get('content-disposition') || '' };
      if (/json/i.test(tipo)) d = await r.json();
    } catch (e) {
      if (controle.signal.aborted) throw erroDe('O servidor demorou para responder. Tente de novo.', 0);
      d = null;
    }
    if (!r.ok) throw erroDe((d && typeof d.erro === 'string' && d.erro) || MENSAGEM_PADRAO[r.status] || (r.status >= 500 ? 'O servidor não conseguiu concluir. Tente de novo.' : 'Não foi possível concluir. Tente de novo.'), r.status);
    if (d === null) {
      if (r.status === 204) d = {};
      else throw erroDe('O servidor respondeu de um jeito inesperado. Tente de novo.', r.status);
    }
    if (pedido.method === 'POST') agendarSelos();
    return d;
  } finally { clearTimeout(limite); }
}
const api = (caminho, corpo) => pedir(caminho, { corpo });

function url(caminho, params) {
  const p = new URLSearchParams();
  for (const k of Object.keys(params || {})) {
    const v = params[k];
    if (v == null || v === '' || v === false) continue;
    if (Array.isArray(v)) v.forEach((x) => p.append(k, String(x))); else p.set(k, String(v));
  }
  const q = p.toString();
  return q ? caminho + (caminho.includes('?') ? '&' : '?') + q : caminho;
}

/* ───────────── 5. Avisos ───────────── */

const avisosPendentes = [];
const relogiosDeAviso = new WeakMap();
function mensagemDe(e) { return (e && typeof e.message === 'string' && e.message) || (typeof e === 'string' && e) || 'Algo deu errado. Tente de novo.'; }

function aviso(texto, erro) {
  const msg = texto instanceof Error ? mensagemDe(texto) : String(texto == null ? '' : texto).trim();
  if (!msg) return;
  if (!document.body) { avisosPendentes.push([msg, erro]); return; }
  let cx = document.getElementById('dx-avisos');
  if (!cx) { cx = document.createElement('div'); cx.id = 'dx-avisos'; document.body.appendChild(cx); }
  let el = null;
  for (const a of cx.children) if (a.dataset.msg === msg) el = a;       // a mesma mensagem ainda está na tela: só renova o tempo
  if (!el) {
    el = document.createElement('div');
    el.className = 'dx-aviso' + (erro ? ' erro' : '');
    el.setAttribute('role', erro ? 'alert' : 'status');
    el.dataset.msg = msg;
    const t = document.createElement('span'); t.textContent = msg;
    const x = document.createElement('button'); x.type = 'button'; x.className = 'dx-aviso-x'; x.setAttribute('aria-label', 'Fechar aviso'); x.textContent = '×';
    x.addEventListener('click', () => el.remove());
    el.append(t, x);
    cx.appendChild(el);
    while (cx.children.length > 4) cx.firstElementChild.remove();
  }
  clearTimeout(relogiosDeAviso.get(el));
  relogiosDeAviso.set(el, setTimeout(() => el.remove(), erro ? 9000 : 4500));
}
// TypeError, ReferenceError e parecidos são defeito de código: vão também para o console, com a pilha.
const ehDefeito = (e) => e instanceof Error && e.constructor !== Error && !e.dx;
function relatar(e) {
  if (ehDefeito(e)) { console.error(e); aviso('Algo deu errado: ' + mensagemDe(e), true); }
  else aviso(mensagemDe(e), true);
}

/* ───────────── 6. Ícones e marca ───────────── */

const ICONES = {
  ajuda: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.3a2.6 2.6 0 1 1 3.7 2.5c-.8.4-1.2.9-1.2 1.8M12 16.6v.1"/>',
  relogio: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  pessoas: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.8a3.5 3.5 0 0 1 0 6.4M18.3 14.9c1.8.8 2.9 2.5 3.2 5.1"/>',
  caixa: '<path d="M3 13l2.7-7.3A1.9 1.9 0 0 1 7.5 4.5h9a1.9 1.9 0 0 1 1.8 1.2L21 13v5.2a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.2z"/><path d="M3 13h5.2l1.4 2.5h4.8l1.4-2.5H21"/>',
  documento: '<path d="M6.5 3h7L19 8.5v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-15A1.5 1.5 0 0 1 6.5 3z"/><path d="M13.5 3v5.5H19M8.5 13h7M8.5 16.5h5"/>',
  'mais-circulo': '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  grafico: '<path d="M3.5 20.5h17M7 17v-5M12 17V6M17 17V9"/>',
  calendario: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  dinheiro: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 10v4M18 10v4"/>',
  cartao: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M6.5 15h4"/>',
  conversa: '<path d="M20.5 11.5a8.5 8.5 0 0 1-12.4 7.6L3.5 20.5l1.4-4.4A8.5 8.5 0 1 1 20.5 11.5z"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5l5.5 3.5-5.5 3.5z"/>',
  escudo: '<path d="M12 3l7.5 3v5.5c0 4.6-3 8.2-7.5 9.5-4.5-1.3-7.5-4.9-7.5-9.5V6z"/><path d="M8.8 12l2.3 2.3 4.2-4.4"/>',
  busca: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  fechar: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  alerta: '<path d="M12 4l9 15.5H3z"/><path d="M12 10v4.5M12 17.2v.3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5v.3"/>',
  seta: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  baixar: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
  enviar: '<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M5 19.5h14"/>',
  anexo: '<path d="M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"/>',
  planilha: '<path d="M6.5 3h7L19 8.5v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-15A1.5 1.5 0 0 1 6.5 3z"/><path d="M13.5 3v5.5H19M9.2 12.5l5 5M14.2 12.5l-5 5"/>',
  lapis: '<path d="M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5z"/><path d="M14.5 6l3 3"/>',
  lixeira: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.5h6.4a1.5 1.5 0 0 0 1.5-1.5l.8-12M10 11v6M14 11v6"/>',
  olho: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  cadeado: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  tomada: '<path d="M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0zM12 17v4"/>',
  atualizar: '<path d="M20 5v5h-5M4 19v-5h5"/><path d="M19.4 10A8 8 0 0 0 5.2 8.3M4.6 14a8 8 0 0 0 14.2 1.7"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  sino: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  pasta: '<path d="M3.5 6.5A1.5 1.5 0 0 1 5 5h4.2l2 2.5H19A1.5 1.5 0 0 1 20.5 9v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z"/>',
  usuario: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.8-4 3.8-6 7.5-6s6.7 2 7.5 6"/>',
  telefone: '<path d="M5.5 4h3.3l1.7 4.3-2.3 1.7a12 12 0 0 0 5.8 5.8l1.7-2.3 4.3 1.7v3.3A1.5 1.5 0 0 1 18.4 20C10.6 19.5 4.5 13.4 4 5.6A1.5 1.5 0 0 1 5.5 4z"/>',
  robo: '<rect x="4.5" y="8" width="15" height="11" rx="2.5"/><path d="M12 8V5M9 13v1.5M15 13v1.5M2.5 12.5v3M21.5 12.5v3"/><circle cx="12" cy="4" r="1"/>',
  balanca: '<path d="M12 4v16M7.5 20h9M5 7h14M5 7l-2.5 6a2.9 2.9 0 0 0 5 0zM19 7l-2.5 6a2.9 2.9 0 0 0 5 0z"/>',
  filtro: '<path d="M4 5h16l-6.2 7.5V19l-3.6 1.5v-8z"/>',
  externo: '<path d="M14 4h6v6M20 4l-9 9M18 13.5V19a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 19V8a1.5 1.5 0 0 1 1.5-1.5H11"/>',
  copiar: '<rect x="8.5" y="8.5" width="11" height="12" rx="2"/><path d="M15.5 8.5v-3A1.5 1.5 0 0 0 14 4H6a1.5 1.5 0 0 0-1.5 1.5v9A1.5 1.5 0 0 0 6 16h2.5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  recolher: '<path d="M11 7l-5 5 5 5M18 7l-5 5 5 5"/>',
  expandir: '<path d="M13 7l5 5-5 5M6 7l5 5-5 5"/>',
  ponto: '<circle cx="12" cy="12" r="3.5"/>',
};
function icone(nome) {
  return new Html('<svg class="dx-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + (tem(ICONES, nome) ? ICONES[nome] : ICONES.ponto) + '</svg>');
}
const LOGO = new Html('<svg class="dx-logo" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><defs><radialGradient id="dx-lg-f" cx="34%" cy="28%" r="85%"><stop offset="0" stop-color="#1f56b8"/><stop offset="1" stop-color="#0a1633"/></radialGradient><linearGradient id="dx-lg-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6fd3ff"/><stop offset="1" stop-color="#2456d6"/></linearGradient></defs><circle cx="32" cy="32" r="31" fill="url(#dx-lg-f)"/><circle cx="32" cy="32" r="27" fill="none" stroke="url(#dx-lg-a)" stroke-width="2.5"/><path d="M9.5 39.5c9.5 6.5 31 7.5 45-6.5" fill="none" stroke="#6fd3ff" stroke-width="1.8" stroke-linecap="round" opacity=".7"/><g fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 22.5h5.5a9.5 9.5 0 0 1 0 19h-5.5z"/><path d="M38.5 22.5l10 19M48.5 22.5l-10 19"/></g></svg>');

/* ───────────── 7. Componentes ───────────── */

const TONS = ['azul', 'verde', 'vermelho', 'laranja', 'cinza', 'roxo'];
// "tom" marca que o tom é do próprio elemento (as variáveis de cor descem para os filhos; a marca, não)
const ct = (t, padrao) => (TONS.includes(t) ? 'tom t-' + t : padrao ? 'tom t-' + padrao : '');
const classes = (...c) => c.filter(Boolean).join(' ');
const cheio = (v) => v != null && v !== '' && v !== false;
const r2 = (x) => Math.round(x * 100) / 100;

const TIPOS_DE_BOTAO = { primario: 'p', perigo: 'perigo', 'perigo-cheio': 'perigo cheio', texto: 'txt', escuro: 'escuro', verde: 'verde' };
function botao(o) {
  o = o || {};
  const soIcone = o.icone && !cheio(o.rotulo);
  const comuns = {
    class: classes('dx-bt', tem(TIPOS_DE_BOTAO, o.tipo) && TIPOS_DE_BOTAO[o.tipo], o.pequeno && 'pq', o.largo && 'largo', soIcone && 'so-icone'),
    id: o.id, title: o.titulo, 'aria-label': soIcone ? o.titulo : null, 'data-a': o.acao,
    'data-confirma': o.confirma, 'data-perigo': o.confirma && (o.perigo || o.tipo === 'perigo') ? '1' : null,
  };
  const miolo = H`${o.icone ? icone(o.icone) : ''}${cheio(o.rotulo) ? H`<span>${o.rotulo}</span>` : ''}`;
  if (o.href && !o.desabilitado) return H`<a ${attrs(Object.assign(comuns, { href: o.href }))}${dadosAttr(o.dados)}>${miolo}</a>`;
  return H`<button ${attrs(Object.assign(comuns, { type: o.enviar ? 'submit' : 'button', name: o.nome, value: o.valor, formnovalidate: !!(o.enviar && o.semConferir), disabled: !!o.desabilitado }))}${dadosAttr(o.dados)}>${miolo}</button>`;
}

function cabecalho(o) {
  o = o || {};
  const trilha = Array.isArray(o.trilha) && o.trilha.length
    ? H`<nav class="dx-trilha" aria-label="Caminho">${o.trilha.filter(Boolean).map((t, i) => H`${i ? H`<span aria-hidden="true">/</span>` : ''}${t.href ? H`<a href="${t.href}">${t.rotulo}</a>` : H`<span>${tem(t, 'rotulo') ? t.rotulo : t}</span>`}`)}</nav>` : '';
  return H`<header class="dx-cab"><div class="dx-cab-t">${trilha}${o.sobre ? H`<p class="dx-cab-sobre">${o.sobre}</p>` : ''}<h1>${o.titulo}</h1>${o.sub ? H`<p class="dx-cab-sub">${o.sub}</p>` : ''}${o.chips ? H`<div class="dx-cab-chips">${o.chips}</div>` : ''}</div>${o.acoes ? H`<div class="dx-cab-acoes">${o.acoes}</div>` : ''}</header>`;
}

const pilha = (itens) => H`<div class="dx-pilha">${itens}</div>`;
const fila = (itens, op) => H`<div class="${classes('dx-fila', op && op.separar && 'separar', op && op.fim && 'fim')}">${itens}</div>`;
function grade(itens, op) {
  op = op || {};
  const n = Math.max(0, Math.min(6, Math.round(Number(op.colunas) || 0)));
  const min = Math.max(120, Math.min(600, Number(op.min) || 240));
  return H`<div class="dx-grade" ${attrs({ 'data-n': n || null, style: n ? `--dx-n:${n}` : `--dx-min:${min}px` })}>${itens}</div>`;
}
const duas = (principal, lateral, op) => H`<div class="${classes('dx-duas', op && op.estreita && 'estreita')}"><div class="dx-pilha">${principal}</div><aside class="dx-pilha">${lateral}</aside></div>`;

function progresso(valor, total, t, op) {
  const v = numeroDe(valor) || 0, tt = numeroDe(total) || 0;
  const p = tt > 0 ? Math.max(0, Math.min(100, (v / tt) * 100)) : 0;
  const rot = (op && op.rotulo) || `${fmt.numero(v)} de ${fmt.numero(tt)}`;
  return H`<span class="dx-prog ${ct(t, 'azul')}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(p)}" aria-label="${rot}" data-dica="${rot}"><svg width="100%" height="8" aria-hidden="true" focusable="false"><rect class="dx-g-trilha" width="100%" height="8" rx="4"></rect>${p > 0 ? H`<rect class="dx-g-cheio" width="${r2(Math.max(p, 1.5))}%" height="8" rx="4"></rect>` : ''}</svg></span>`;
}

function kpi(o) {
  o = o || {};
  const valor = cheio(o.valor) || o.valor === 0 ? o.valor : NADA;
  // valor comprido ("R$ 186.420") usa um corpo menor, para caber inteiro quando a fileira tem muitos indicadores
  const cls = classes('dx-kpi', ct(o.tom), o.realce && 'realce', o.realce === 'forte' && 'forte', semTags(valor).length > 9 && 'comprido');
  const miolo = H`<span class="dx-kpi-r">${o.rotulo}</span><b class="dx-kpi-v">${valor}</b>${Array.isArray(o.progresso) ? progresso(o.progresso[0], o.progresso[1], o.tom || 'azul') : ''}${o.sub ? H`<small class="${classes('dx-kpi-s', ct(o.subTom) && 'dx-cor', ct(o.subTom))}">${o.sub}</small>` : ''}`;
  if (o.href) return H`<a class="${cls} clicavel" href="${o.href}">${miolo}</a>`;
  if (o.acao) return H`<button type="button" class="${cls} clicavel" data-a="${o.acao}"${dadosAttr(o.dados)}>${miolo}</button>`;
  return H`<div class="${cls}">${miolo}</div>`;
}
function kpis(lista) {
  const itens = (lista || []).filter(Boolean).map((k) => (k instanceof Html ? k : kpi(k)));
  return H`<div class="dx-kpis" data-n="${itens.length}">${itens}</div>`;
}

function cartao(o) {
  o = o || {};
  const cls = classes('dx-cartao', TONS.includes(o.tom) && `tinto t-${o.tom}`, !TONS.includes(o.tom) && TONS.includes(o.contorno) && `contorno t-${o.contorno}`, o.classe);
  const cab = o.etiqueta || o.titulo || o.sub || o.acoes
    ? H`<header class="dx-cartao-cab"><div class="dx-cartao-tt">${o.etiqueta ? H`<p class="dx-etq">${o.etiqueta}</p>` : ''}${o.titulo ? H`<h2>${o.titulo}</h2>` : ''}${o.sub ? H`<p class="dx-sub">${o.sub}</p>` : ''}</div>${o.acoes ? H`<div class="dx-cartao-acoes">${o.acoes}</div>` : ''}</header>` : '';
  return H`<section ${attrs({ class: cls, id: o.id })}>${cab}${cheio(o.corpo) ? H`<div class="dx-corpo">${o.corpo}</div>` : ''}${o.rodape ? H`<footer class="dx-cartao-pe">${o.rodape}</footer>` : ''}</section>`;
}

function ficha(o) {
  o = o || {};
  const comLink = o.href && !o.acoes;
  const cls = classes('dx-ficha', ct(o.tom), (o.acao || comLink) && 'clicavel', o.acoes && 'com-acoes');
  const titulo = !o.titulo ? '' : o.href && o.acoes ? H`<a class="dx-ficha-n" href="${o.href}">${o.titulo}</a>` : H`<b class="dx-ficha-n">${o.titulo}</b>`;
  const miolo = H`<div class="dx-ficha-t">${titulo}${o.texto ? H`<p>${o.texto}</p>` : ''}${o.rodape ? H`<small>${o.rodape}</small>` : ''}</div>${o.acoes ? H`<div class="dx-ficha-a">${o.acoes}</div>` : ''}`;
  if (comLink) return H`<a class="${cls}" href="${o.href}">${miolo}</a>`;
  return H`<article ${attrs({ class: cls, 'data-a': o.acao, tabindex: o.acao ? '0' : null })}${o.acao ? dadosAttr(o.dados) : ''}>${miolo}</article>`;
}

function chip(texto, t, op) { return H`<span class="${classes('dx-chip', ct(t, 'cinza'), op && op.cheio && 'cheio')}">${texto}</span>`; }

const PRIORIDADES = { p1: ['P1', 'Prioridade 1 · urgente'], p2: ['P2', 'Prioridade 2 · normal'], p3: ['P3', 'Prioridade 3 · sem urgência'], auto: ['Auto', 'Prazo criado pela automação'] };
function prioridade(p) {
  const s = String(p == null ? '' : p).trim(), k = s.toLowerCase();
  if (!tem(PRIORIDADES, k)) return s ? chip(s) : new Html('');
  return H`<span class="dx-pri ${k}" title="${PRIORIDADES[k][1]}">${PRIORIDADES[k][0]}</span>`;
}

function avatar(nome, op) {
  const t = op && (op.tamanho === 'p' || op.tamanho === 'g') ? op.tamanho : '';
  return H`<span class="${classes('dx-avatar', t)}" role="img" aria-label="${nome}" title="${nome}">${fmt.iniciais(nome)}</span>`;
}

function variacao(v, op) {
  const n = numeroDe(v);
  if (!Number.isFinite(n)) return H`<span class="dx-nada">—</span>`;
  if (n === 0) return H`<span class="dx-var">0%</span>`;
  const bom = (n > 0) !== !!(op && op.inverso);
  return H`<span class="dx-var dx-cor ${bom ? 't-verde' : 't-vermelho'}"><svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true" focusable="false"><path d="${n > 0 ? 'M5 1.5l4 7H1z' : 'M5 8.5l4-7H1z'}"></path></svg>${fmt.numero(Math.abs(n))}%<span class="dx-so-leitor">${n > 0 ? ' de alta' : ' de queda'}</span></span>`;
}

function navegacao(base, itens, ativa, acao, op) {
  op = op || {};
  const escolhida = String(ativa == null ? '' : ativa);
  const lista = (itens || []).filter(Boolean).map((it) => {
    const id = it.id == null ? '' : String(it.id), on = id === escolhida;
    const cls = classes(base + '-i', on && 'on', ct(it.tom));
    const miolo = H`<span>${it.rotulo}</span>${cheio(it.selo) || it.selo === 0 ? H`<span class="${classes('dx-nselo', ct(it.seloTom))}">${it.selo}</span>` : ''}`;
    if (it.href) return H`<a class="${cls}" href="${it.href}"${attrs({ 'aria-current': on ? 'page' : null })}>${miolo}</a>`;
    return H`<button type="button" class="${cls}" ${attrs({ 'data-a': acao, 'data-id': id, 'aria-pressed': on ? 'true' : 'false', disabled: !!it.desabilitado })}>${miolo}</button>`;
  });
  return H`<div class="${classes(base, op.vertical && 'vertical')}" role="group"${attrs({ 'aria-label': op.rotulo })}>${lista}</div>`;
}
const abas = (itens, ativa, acao, op) => navegacao('dx-abas', itens, ativa, acao, op);
const pilulas = (itens, ativa, acao, op) => navegacao('dx-pilulas', itens, ativa, acao, op);

function vazio(texto, op) {
  op = op || {};
  return H`<div class="dx-vazio">${icone(op.icone || 'caixa')}${op.titulo ? H`<b>${op.titulo}</b>` : ''}<p>${texto || 'Nada por aqui ainda.'}</p>${op.acoes ? H`<div class="dx-fila">${op.acoes}</div>` : ''}</div>`;
}

const CONEXOES = { bitrix: 'Bitrix24', whatsapp: 'WhatsApp (IA Caroline e IA Fernanda)', asaas: 'Asaas (boletos e cobrança)', diarios: 'Diários oficiais (captura de publicações)', agenda: 'Agenda do Google/Outlook', ia: 'Inteligência artificial (minutas)' };
function naoConectado(nome, explicacao, op) {
  return H`<div class="dx-nc" role="note"><span class="dx-nc-ic">${icone('tomada')}</span><div class="dx-nc-c"><p class="dx-nc-t"><b>${tem(CONEXOES, nome) ? CONEXOES[nome] : nome}</b><span class="dx-chip t-laranja">não conectado</span></p><p>${explicacao || 'Esta integração ainda não foi ligada. Enquanto isso, o registro é feito à mão.'}</p>${op && op.acoes ? H`<div class="dx-fila">${op.acoes}</div>` : ''}</div></div>`;
}

function carregando(linhas) {
  const n = Math.max(1, Math.min(12, Math.round(Number(linhas) || 3)));
  return H`<div class="dx-esq mini" role="status" aria-label="Carregando">${Array.from({ length: n }, (_, i) => H`<div class="dx-esq-l" style="width:${[92, 78, 64, 85][i % 4]}%"></div>`)}</div>`;
}
function esqueletoDeTela() {
  return H`<div class="dx-esq" data-dx-esqueleto="1" aria-hidden="true"><div class="dx-esq-l" style="width:190px"></div><div class="dx-esq-l g" style="width:360px"></div><div class="dx-esq-kpis"><i></i><i></i><i></i><i></i></div><div class="dx-esq-b"></div><div class="dx-esq-b p"></div></div><p class="dx-so-leitor" role="status">Carregando…</p>`;
}
function erro(mensagem, op) {
  op = op || {};
  return H`<div class="dx-erro-cx" role="alert">${icone('alerta')}<div><b>${op.titulo || 'Não foi possível carregar'}</b><p>${mensagem || 'Tente de novo em instantes.'}</p>${op.tentar === false ? '' : botao({ rotulo: 'Tentar de novo', acao: op.acao || 'dx.recarregar', dados: op.dados, icone: 'atualizar', pequeno: true })}</div></div>`;
}

function nota(texto, t) { return H`<p class="dx-nota ${ct(t, 'azul')}" role="note">${texto}</p>`; }

function lista(itens, op) {
  const l = (itens || []).filter(Boolean);
  if (!l.length) return vazio((op && op.vazio) || 'Nada para listar aqui.');
  return H`<dl class="${classes('dx-lista', op && op.linhas && 'com-linhas')}">${l.map((it) => H`<div class="${it.forte ? 'forte' : ''}"><dt>${cheio(it.chip) ? H`<span class="dx-chip ${ct(it.chipTom, 'cinza')}">${it.chip}</span>` : ''}<span>${it.rotulo}${it.sub ? H`<small>${it.sub}</small>` : ''}</span></dt>${cheio(it.valor) || it.valor === 0 ? H`<dd class="${classes(ct(it.tom) && 'dx-cor', ct(it.tom))}">${it.valor}</dd>` : ''}</div>`)}</dl>`;
}

function fatos(itens) {
  return H`<div class="dx-fatos">${(itens || []).filter(Boolean).map((f) => H`<div><small>${f.rotulo}</small><b>${cheio(f.valor) || f.valor === 0 ? f.valor : NADA}</b>${f.sub ? H`<span>${f.sub}</span>` : ''}</div>`)}</div>`;
}

function larguraCss(v) {
  if (typeof v === 'number' && v > 0) return `width:${v}px`;
  return typeof v === 'string' && /^\d+(\.\d+)?(px|%|em|rem|ch)$/.test(v) ? `width:${v}` : null;
}
function tabela(o) {
  o = o || {};
  const cols = (o.colunas || []).map((c) => (c && typeof c === 'object' && !(c instanceof Html) ? c : { rotulo: c }));
  const linhas = (o.linhas || []).filter((l) => l != null);
  if (!linhas.length) return vazio(o.vazio || 'Nada para mostrar aqui.');
  const alinhar = (c) => (c.alinhar === 'direita' ? 'dir' : c.alinhar === 'centro' ? 'cen' : '');
  const cab = cols.map((c) => H`<th scope="col"${attrs({ class: alinhar(c) || null, style: larguraCss(c.largura) })}>${c.rotulo}</th>`);
  const corpo = linhas.map((l, i) => {
    let meta = (typeof o.linha === 'function' && o.linha(l, i)) || {};
    let celulas = null;
    if (Array.isArray(l)) celulas = l;
    else if (typeof l === 'object' && !(l instanceof Html) && (Array.isArray(l.celulas) || tem(l, 'secao'))) { meta = Object.assign({}, l, meta); celulas = l.celulas || null; }
    if (!celulas && cheio(meta.secao)) return H`<tr class="${classes('secao', ct(meta.tom))}"><th scope="colgroup" colspan="${cols.length || 1}">${meta.secao}</th></tr>`;
    const tds = cols.map((c, j) => {
      let v = celulas ? celulas[j] : typeof c.celula === 'function' ? c.celula(l, i) : c.chave != null ? l[c.chave] : '';
      const sub = celulas || !c.sub ? null : typeof c.sub === 'function' ? c.sub(l, i) : l[c.sub];
      if (!cheio(v) && v !== 0) v = H`<span class="dx-nada">—</span>`;
      return H`<td${attrs({ class: classes(alinhar(c), c.forte && 'forte') || null })}>${v}${cheio(sub) ? H`<small>${sub}</small>` : ''}</td>`;
    });
    return H`<tr${attrs({ class: classes(meta.acao && 'clicavel', ct(meta.tom), meta.forte && 'forte') || null, 'data-a': meta.acao, tabindex: meta.acao ? '0' : null })}${meta.acao ? dadosAttr(meta.dados) : ''}>${tds}</tr>`;
  });
  const altura = o.altura === false ? 'max-height:none' : Number(o.altura) > 0 ? `max-height:${Number(o.altura)}px` : null;
  return H`<div class="dx-tabela-rol"${attrs({ style: altura })}><table class="${classes('dx-tabela', o.densa && 'densa')}"><thead><tr>${cab}</tr></thead><tbody>${corpo}</tbody></table></div>`;
}

const pareceData = (v) => v instanceof Date || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}([T ]|$)/.test(v));
function linhaTempo(itens, op) {
  op = op || {};
  const modo = op.modo === 'pontos' || op.modo === 'regua' ? op.modo : 'linhas';
  const l = (itens || []).filter(Boolean);
  if (!l.length) return vazio(op.vazio || 'Nenhum registro ainda.');
  const quando = (v) => (pareceData(v) ? fmt.dataHora(v) : v);
  return H`<ol class="dx-tempo ${modo}">${l.map((it) => H`<li class="${ct(it.tom)}">${modo === 'pontos' ? H`<span class="dx-tempo-p" aria-hidden="true"></span>` : H`<span class="dx-tempo-q">${cheio(it.quando) ? quando(it.quando) : ''}</span>`}<div class="dx-tempo-c">${it.titulo ? H`<b>${it.titulo}</b>` : ''}${it.texto ? H`<p>${it.texto}</p>` : ''}${modo === 'pontos' && cheio(it.quando) ? H`<small>${quando(it.quando)}</small>` : ''}${it.quem ? H`<small>${it.quem}</small>` : ''}</div></li>`)}</ol>`;
}

// *negrito* como no WhatsApp; o resto do texto continua sendo só texto
function comNegrito(t) {
  if (t instanceof Html) return t;
  return String(t == null ? '' : t).split(/\*([^*\n]+)\*/g).map((p, i) => (i % 2 ? H`<b>${p}</b>` : p));
}
function conversa(mensagens, op) {
  op = op || {};
  const l = (mensagens || []).filter(Boolean);
  if (!l.length) return vazio(op.vazio || 'Nenhuma mensagem nesta conversa.', { icone: 'conversa' });
  let diaAnterior = '';
  const itens = l.map((m) => {
    const de = ['cliente', 'ia', 'humano', 'sistema'].includes(m.de) ? m.de : 'sistema';
    const d = op.dias === false ? null : lerData(m.quando);
    let separador = '';
    if (d && d.temHora) { const dia = `${d.a}-${d.m}-${d.d}`; if (dia !== diaAnterior) { diaAnterior = dia; separador = H`<div class="dx-msg de-data"><span>${fmt.diaSemana(dia)}</span></div>`; } }
    if (de === 'sistema') return H`${separador}<div class="dx-msg de-sistema"><span>${m.texto}</span></div>`;
    const hora = !cheio(m.quando) ? '' : pareceData(m.quando) ? fmt.hora(m.quando) : m.quando;
    return H`${separador}<div class="dx-msg de-${de}"><div class="dx-balao">${m.quem ? H`<b class="dx-msg-q">${m.quem}</b>` : ''}<div class="dx-msg-t">${comNegrito(m.texto)}</div>${hora && hora !== NADA ? H`<time>${hora}</time>` : ''}</div></div>`;
  });
  return H`<div class="${classes('dx-conversa', op.comeco && 'comeco')}" role="log" aria-label="${op.rotulo || 'Conversa'}"${attrs({ style: Number(op.altura) > 0 ? `max-height:${Number(op.altura)}px` : null })}><div class="dx-conversa-m">${itens}</div></div>`;
}

function quadro(colunasDoQuadro, op) {
  const cols = (colunasDoQuadro || []).filter(Boolean);
  if (!cols.length) return vazio('Nenhuma etapa para mostrar.');
  return H`<div class="dx-quadro"${attrs({ style: op && Number(op.altura) > 0 ? `--dx-qa:${Number(op.altura)}px` : null })}>${cols.map((c) => {
    const cs = (c.cartoes || []).filter((x) => x != null && x !== false);
    return H`<section class="${classes('dx-qcol', ct(c.tom))}"><h3>${c.titulo}${cheio(c.selo) || c.selo === 0 ? H`<span> · ${c.selo}</span>` : ''}</h3><div class="dx-qcartoes">${cs.length ? cs : H`<p class="dx-qvazio">${c.vazio || 'Nada nesta etapa.'}</p>`}</div></section>`;
  })}</div>`;
}

/* ───────────── 8. Gráficos ───────────── */

// Ordem validada (vizinhos sempre distinguíveis, também para quem não vê cores): quem não diz o tom recebe as cores nesta sequência.
const CORES_DE_GRAFICO = ['marinho', 'azul', 'celeste', 'verde', 'laranja', 'terra', 'roxo', 'vermelho', 'cinza', 'prata'];
const ORDEM_DAS_SERIES = ['marinho', 'celeste', 'laranja', 'verde', 'roxo', 'terra', 'azul', 'vermelho'];
const corG = (t, i) => (CORES_DE_GRAFICO.includes(t) ? t : i == null ? 'marinho' : i < ORDEM_DAS_SERIES.length ? ORDEM_DAS_SERIES[i] : 'cinza');

function formatos(f) {
  if (typeof f === 'function') { const g = (v) => semTags(f(v)); return { cheio: g, curto: g }; }
  if (f === 'dinheiro') return { cheio: (v) => fmt.dinheiro(v), curto: (v) => fmt.compacto(v) };
  if (f === 'pct') return { cheio: (v) => fmt.pct(v, 1), curto: (v) => fmt.pct(v) };
  return { cheio: (v) => fmt.numero(v), curto: (v) => (Math.abs(v) >= 10000 ? fmt.compacto(v) : fmt.numero(v)) };
}
function escala(min, max) {
  if (max <= min) max = min + 1;
  const bruto = (max - min) / 4, pot = Math.pow(10, Math.floor(Math.log10(bruto))), f = bruto / pot;
  const passo = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pot;
  const lo = Math.floor(min / passo + 1e-9) * passo, hi = Math.ceil(max / passo - 1e-9) * passo;
  const marcas = [];
  for (let k = Math.round(lo / passo); k <= Math.round(hi / passo); k++) marcas.push(Number((k * passo).toPrecision(12)));
  return { min: lo, max: hi, marcas };
}
function numeros(cab, linhas) {
  return H`<details class="dx-g-num"><summary>Ver números</summary><div class="dx-tabela-rol"><table class="dx-tabela densa"><thead><tr>${cab.map((c, i) => H`<th scope="col"${attrs({ class: i ? 'dir' : null })}>${c}</th>`)}</tr></thead><tbody>${linhas.map((l) => H`<tr>${l.map((c, i) => (i ? H`<td class="dir">${c}</td>` : H`<th scope="row">${c}</th>`))}</tr>`)}</tbody></table></div></details>`;
}
// Coluna com a ponta arredondada: um <svg> interno recorta o retângulo (assim x e largura podem ser em %, e o gráfico estica com o cartão).
function marca(x, y, w, h, cor, ponta) {
  const alt = Math.max(1, h), folga = ponta ? 6 : 0;
  return H`<svg class="dx-g-marca g-${cor}" x="${r2(x)}%" y="${r2(y)}" width="${r2(w)}%" height="${r2(alt)}"><rect width="100%" y="${ponta === 'baixo' ? -folga : 0}" height="${r2(alt + folga)}" rx="${ponta ? 4 : 0}"></rect></svg>`;
}

// A nota sob o rótulo é texto ou { texto, tom, curto, dica }: com o tom ela sai pintada (verde no mês de lucro, vermelho no de
// prejuízo); curto é a forma que entra enquanto ela encostaria na vizinha (encaixarNotas); dica vai para a dica da coluna.
function notaDoGrafico(v) {
  return v && typeof v === 'object' && !(v instanceof Html) && !Array.isArray(v) ? { texto: v.texto, tom: v.tom, curto: v.curto, dica: v.dica } : { texto: v, tom: '' };
}
// Notas lado a lado: cada uma termina pelo menos FOLGA_DAS_NOTAS px antes de a seguinte começar. A que encostaria na vizinha e
// tem forma curta (data-curto) passa a ela; quando o gráfico alarga de novo, volta a forma cheia. A largura de cada uma só se sabe
// no navegador (a letra, o cartão): DX.montar entrega o gráfico ao observador, que refaz a conta a cada mudança de largura.
const FOLGA_DAS_NOTAS = 3;
function encaixarNotas(svg) {
  const notas = Array.from(svg.querySelectorAll('text.dx-g-rn'));
  if (!notas.some((t) => t.hasAttribute('data-curto')) || !svg.getBoundingClientRect().width) return;      // escondido: fica para quando aparecer
  for (const t of notas) {
    if (!t.hasAttribute('data-cheio')) t.setAttribute('data-cheio', t.textContent);
    if (t.textContent !== t.getAttribute('data-cheio')) t.textContent = t.getAttribute('data-cheio');
  }
  for (let volta = 0; volta < notas.length; volta++) {
    const caixas = notas.map((t) => t.getBoundingClientRect());
    let mudou = false;
    for (let i = 1; i < notas.length; i++) {
      if (caixas[i].left - caixas[i - 1].right >= FOLGA_DAS_NOTAS) continue;
      for (const t of [notas[i - 1], notas[i]]) {
        const curto = t.getAttribute('data-curto');
        if (curto && t.textContent !== curto) { t.textContent = curto; mudou = true; }
      }
    }
    if (!mudou) break;
  }
}
const graficosComNotas = new Set();
const observadorDasNotas = typeof ResizeObserver === 'function'
  ? new ResizeObserver((mudancas) => { for (const m of mudancas) if (m.target.isConnected) encaixarNotas(m.target); })
  : null;
function observarNotas(el) {
  for (const svg of graficosComNotas) if (!svg.isConnected) { graficosComNotas.delete(svg); if (observadorDasNotas) observadorDasNotas.unobserve(svg); }
  for (const svg of el.querySelectorAll('svg.dx-g-svg')) {
    if (!svg.querySelector('text.dx-g-rn[data-curto]')) continue;
    graficosComNotas.add(svg);
    if (observadorDasNotas) observadorDasNotas.observe(svg); else encaixarNotas(svg);
  }
}
function colunas(o) {
  o = o || {};
  const rot = (o.rotulos || []).map((r) => semTags(r));
  const series = (o.series || []).filter(Boolean).map((s, i) => ({ nome: semTags(s.nome), cor: corG(s.tom, i), v: rot.map((_, j) => { const n = numeroDe(s.valores && s.valores[j]); return Number.isFinite(n) ? n : 0; }) }));
  const n = rot.length, ns = series.length;
  if (!n || !ns) return vazio(o.vazio || 'Ainda não há números para este gráfico.', { icone: 'grafico' });
  const F = formatos(o.formato), emp = !!o.empilhado && ns > 1;
  let max = 0, min = 0;
  const totais = rot.map((_, j) => {
    let pos = 0, neg = 0;
    for (const s of series) { const v = s.v[j]; if (v >= 0) pos += v; else neg += v; if (!emp) { if (v > max) max = v; if (v < min) min = v; } }
    if (emp) { if (pos > max) max = pos; if (neg < min) min = neg; }
    return pos + neg;
  });
  const E = escala(min, max);
  const A = Math.max(80, Math.min(480, Number(o.altura) || 200));
  const rotular = o.rotular === false ? false : o.rotular === true || (n <= 8 && (ns === 1 || emp));
  // o número de uma coluna negativa fica embaixo dela: os rótulos do eixo descem um pouco para não encostar nele
  const FOLGA = rotular && min < 0 ? 14 : 0;
  const TOPO = 20, ALT = TOPO + A + FOLGA + (o.notas ? 42 : 26);
  const py = (v) => TOPO + A * (1 - (v - E.min) / (E.max - E.min));
  const y0 = py(0), slot = 100 / n;
  const destaque = o.destaque === 'ultimo' ? n - 1 : Number.isInteger(o.destaque) ? o.destaque : -1;
  const pulo = Math.ceil(n / 14);
  const grupos = [], textos = [];
  for (let j = 0; j < n; j++) {
    const centro = slot * (j + 0.5), marcas = [];
    const nota = o.notas ? notaDoGrafico(o.notas[j]) : null, comNota = !!(nota && cheio(nota.texto));
    const dica = [rot[j]].concat(series.map((s) => (ns > 1 || s.nome ? (s.nome || 'Valor') + ': ' : '') + F.cheio(s.v[j])), emp ? ['Total: ' + F.cheio(totais[j])] : [], comNota && cheio(nota.dica) ? [semTags(nota.dica)] : []).join('\n');
    let topo = y0, fundo = y0;
    if (emp) {
      const larg = Math.min(slot * 0.72, 16);
      const ultimaPos = series.reduce((a, s, k) => (s.v[j] > 0 ? k : a), -1), ultimaNeg = series.reduce((a, s, k) => (s.v[j] < 0 ? k : a), -1);
      let acP = 0, acN = 0;
      series.forEach((s, k) => {
        const v = s.v[j]; if (!v) return;
        let ya, yb;
        if (v > 0) { yb = py(acP) - (acP > 0 ? 2 : 0); acP += v; ya = py(acP); } else { ya = py(acN) + (acN < 0 ? 2 : 0); acN += v; yb = py(acN); }
        marcas.push(marca(centro - larg / 2, ya, larg, yb - ya, s.cor, k === ultimaPos ? 'cima' : k === ultimaNeg ? 'baixo' : ''));
      });
      topo = py(acP); fundo = py(acN);
    } else {
      const grupo = Math.min(slot * (ns > 1 ? 0.78 : 0.6), ns > 1 ? 8 * ns : 14);
      const vao = ns > 1 ? Math.min(0.7, grupo * 0.05) : 0, larg = (grupo - vao * (ns - 1)) / ns;
      series.forEach((s, k) => {
        const v = s.v[j]; if (!v) return;
        const ya = v > 0 ? py(v) : y0, yb = v > 0 ? y0 : py(v);
        marcas.push(marca(centro - grupo / 2 + k * (larg + vao), ya, larg, yb - ya, s.cor, v > 0 ? 'cima' : 'baixo'));
        if (ya < topo) topo = ya;
        if (yb > fundo) fundo = yb;
      });
    }
    grupos.push(H`<g class="dx-g-grupo" data-dica="${dica}"><rect class="dx-g-alvo" x="${r2(slot * j)}%" y="${TOPO}" width="${r2(slot)}%" height="${A}"></rect>${marcas}</g>`);
    if (rotular && totais[j]) textos.push(H`<text class="dx-g-rv" x="${r2(centro)}%" y="${r2(totais[j] > 0 ? topo - 6 : fundo + 14)}" text-anchor="middle">${F.curto(ns === 1 ? series[0].v[j] : totais[j])}</text>`);
    if (j % pulo === 0 || j === destaque) textos.push(H`<text class="${classes('dx-g-rx', j === destaque && 'forte')}" x="${r2(centro)}%" y="${TOPO + A + FOLGA + 18}" text-anchor="middle">${rot[j]}</text>`);
    if (comNota) {
      const curto = cheio(nota.curto) && semTags(nota.curto) !== semTags(nota.texto) ? semTags(nota.curto) : null;
      textos.push(H`<text class="${classes('dx-g-rn', ct(nota.tom))}" x="${r2(centro)}%" y="${TOPO + A + FOLGA + 35}" text-anchor="middle"${attrs({ 'data-curto': curto })}>${semTags(nota.texto)}</text>`);
    }
  }
  const marcasDoEixo = E.marcas.map((m) => [m, F.curto(m)]);
  const maisLongo = marcasDoEixo.reduce((a, m) => (m[1].length > a.length ? m[1] : a), '');
  const nomes = series.map((s) => s.nome).filter(Boolean);
  const descricao = o.descricao || `Gráfico de colunas${emp ? ' empilhadas' : ''}${nomes.length ? ': ' + nomes.join(', ') : ''}, de ${rot[0]}${n > 1 ? ' a ' + rot[n - 1] : ''}. Os números estão em "Ver números".`;
  const tabelaDeNumeros = o.tabela === false ? '' : numeros([''].concat(series.map((s) => s.nome || 'Valor'), emp ? ['Total'] : []), rot.map((r, j) => [r].concat(series.map((s) => F.cheio(s.v[j])), emp ? [F.cheio(totais[j])] : [])));
  return H`<figure class="dx-grafico">${ns > 1 ? H`<div class="dx-leg">${series.map((s) => H`<span><i class="g-${s.cor}"></i>${s.nome}</span>`)}</div>` : ''}<div class="dx-g-plano"><div class="dx-g-eixo" style="height:${ALT}px" aria-hidden="true">${marcasDoEixo.map((m) => H`<span style="top:${r2(py(m[0]))}px">${m[1]}</span>`)}<i>${maisLongo}</i></div><svg class="dx-g-svg" width="100%" height="${ALT}" role="img" aria-label="${descricao}" focusable="false">${E.marcas.filter((m) => m !== 0).map((m) => H`<line class="dx-g-grade" x1="0" x2="100%" y1="${r2(py(m))}" y2="${r2(py(m))}"></line>`)}${grupos}<line class="dx-g-base" x1="0" x2="100%" y1="${r2(y0)}" y2="${r2(y0)}"></line>${textos}</svg></div>${tabelaDeNumeros}</figure>`;
}

const DEGRADE = { 1: [1], 2: [0, 2], 3: [0, 1, 3], 4: [0, 1, 2, 3] };
function barras(itens, o) {
  o = o || {};
  const l = (itens || []).filter(Boolean).map((it) => Object.assign({}, it, { n: Math.max(0, numeroDe(it.valor) || 0) }));
  if (!l.length) return vazio(o.vazio || 'Ainda não há números para comparar.', { icone: 'grafico' });
  const F = formatos(o.formato);
  const total = Number(o.total) > 0 ? Number(o.total) : Math.max.apply(null, l.map((x) => x.n)) || 1;
  const rampa = o.degrade ? DEGRADE[Math.min(4, l.length)] : null;
  return H`<div class="dx-barras" role="list">${l.map((it, i) => {
    const p = Math.max(0, Math.min(100, (it.n / total) * 100));
    const texto = cheio(it.texto) ? it.texto : F.cheio(it.n);
    const cor = rampa ? 'r-' + rampa[Math.min(i, rampa.length - 1)] : 'g-' + corG(it.tom);
    return H`<div class="dx-barras-l" role="listitem" data-dica="${`${semTags(it.rotulo)}: ${semTags(texto)}${Number(o.total) > 0 ? ` (${fmt.pct(p)} do total)` : ''}`}"><div class="dx-barras-t"><span>${it.rotulo}</span><b>${texto}</b></div><svg class="dx-barras-b ${cor}" width="100%" height="8" aria-hidden="true" focusable="false"><rect class="dx-g-trilha" width="100%" height="8" rx="4"></rect>${p > 0 ? H`<rect class="dx-g-cheio" width="${r2(Math.max(p, 1.5))}%" height="8" rx="4"></rect>` : ''}</svg></div>`;
  })}</div>`;
}

function partesDoTodo(itens) {
  const l = (itens || []).filter(Boolean).map((p, i) => ({ rotulo: p.rotulo, nome: semTags(p.rotulo), n: Math.max(0, numeroDe(p.valor) || 0), cor: corG(p.tom, i), texto: p.texto }));
  return { l, total: l.reduce((a, x) => a + x.n, 0) };
}
function rosca(itens, o) {
  o = o || {};
  const { l, total } = partesDoTodo(itens);
  if (!l.length) return vazio(o.vazio || 'Ainda não há números para este gráfico.', { icone: 'grafico' });
  const F = formatos(o.formato), R = 52, C = 2 * Math.PI * R;
  const vivos = l.filter((x) => x.n > 0), vao = vivos.length > 1 ? 2.5 : 0;
  let ac = 0;
  const arcos = vivos.map((x) => {
    const comp = (x.n / total) * C, d = Math.max(0.5, comp - vao);
    const el = H`<circle class="dx-g-arco g-${x.cor}" cx="66" cy="66" r="${R}" fill="none" stroke-width="16" stroke-dasharray="${r2(d)} ${r2(C - d)}" stroke-dashoffset="${r2(-(ac + vao / 2))}" transform="rotate(-90 66 66)" data-dica="${`${x.nome}: ${F.cheio(x.n)} (${fmt.pct((x.n / total) * 100)})`}"></circle>`;
    ac += comp;
    return el;
  });
  const centro = cheio(o.centro) ? semTags(o.centro) : '';
  const tamanho = centro.length <= 4 ? 24 : centro.length <= 7 ? 18 : centro.length <= 10 ? 14 : 12;
  const descricao = `Gráfico de rosca: ${l.map((x) => `${x.nome} ${F.cheio(x.n)}`).join(', ')}.`;
  return H`<figure class="dx-grafico dx-rosca"><svg width="132" height="132" viewBox="0 0 132 132" role="img" aria-label="${descricao}" focusable="false"><circle class="dx-g-anel" cx="66" cy="66" r="${R}" fill="none" stroke-width="16"></circle>${arcos}${centro ? H`<text class="dx-rosca-c" x="66" y="${o.sub ? 65 : 72}" text-anchor="middle" style="font-size:${tamanho}px">${centro}</text>` : ''}${o.sub ? H`<text class="dx-rosca-s" x="66" y="${centro ? 83 : 70}" text-anchor="middle">${semTags(o.sub)}</text>` : ''}</svg><ul class="dx-leg vertical">${l.map((x) => H`<li><i class="g-${x.cor}"></i><span>${x.rotulo}</span><b>${cheio(x.texto) ? x.texto : F.cheio(x.n)}</b><small>${total > 0 ? fmt.pct((x.n / total) * 100) : NADA}</small></li>`)}</ul></figure>`;
}

function barra(partes, o) {
  o = o || {};
  const { l, total } = partesDoTodo(partes);
  if (!l.length) return vazio(o.vazio || 'Ainda não há números para este gráfico.', { icone: 'grafico' });
  const F = formatos(o.formato), fatias = [], cortes = [];
  let ac = 0;
  for (const x of l) {
    if (!x.n || !total) continue;
    const w = (x.n / total) * 100;
    if (ac > 0) cortes.push(H`<rect class="dx-g-corte" x="${r2(ac)}%" y="0" width="2" height="100%" transform="translate(-1 0)"></rect>`);
    fatias.push(H`<rect class="dx-g-fatia g-${x.cor}" x="${r2(ac)}%" y="0" width="${r2(w)}%" height="100%" data-dica="${`${x.nome}: ${cheio(x.texto) ? semTags(x.texto) : F.cheio(x.n)} (${fmt.pct(w)})`}"></rect>`);
    ac += w;
  }
  const descricao = `Divisão em partes: ${l.map((x) => `${x.nome} ${cheio(x.texto) ? semTags(x.texto) : F.cheio(x.n)}`).join(', ')}.`;
  return H`<figure class="dx-grafico dx-barra"><svg class="dx-barra-s" width="100%" height="16" role="img" aria-label="${descricao}" focusable="false"><rect class="dx-g-trilha" width="100%" height="100%"></rect>${fatias}${cortes}</svg>${o.legenda === false ? '' : H`<div class="dx-leg valores">${l.map((x) => H`<span><i class="g-${x.cor}"></i>${x.rotulo}<b>${cheio(x.texto) ? x.texto : F.cheio(x.n)}</b></span>`)}</div>`}</figure>`;
}

function mini(valores, t) {
  const v = (valores || []).map((x) => Math.max(0, numeroDe(x) || 0));
  if (!v.length) return new Html('');
  const max = Math.max.apply(null, v) || 1, n = v.length, W = n * 8 - 2, A = 24;
  return H`<svg class="dx-mini g-${corG(t === undefined ? 'azul' : t)}" width="${W}" height="${A}" viewBox="0 0 ${W} ${A}" role="img" aria-label="${`Últimos ${n} períodos: ${v.map((x) => fmt.numero(x)).join(', ')}`}" focusable="false">${v.map((x, i) => { const h = Math.max(2, (x / max) * A); return H`<rect class="${i === n - 1 ? 'forte' : ''}" x="${i * 8}" y="${r2(A - h)}" width="6" height="${r2(h)}" rx="1.5"></rect>`; })}</svg>`;
}

/* ───────────── 9. Formulários ───────────── */

const TIPOS_DE_ENTRADA = { texto: 'text', email: 'email', tel: 'tel', busca: 'search', numero: 'number', dinheiro: 'text', data: 'date', hora: 'time', datahora: 'datetime-local' };
let contadorDeCampos = 0;
function opcoesDe(lista) {
  return (lista || []).filter((p) => p != null).map((p) => {
    if (typeof p !== 'object' || p instanceof Html) return { valor: semTags(p), rotulo: p };
    const valor = String(tem(p, 'valor') ? p.valor : p.id == null ? '' : p.id);
    return { valor, rotulo: tem(p, 'rotulo') ? p.rotulo : p.nome != null ? p.nome : valor, sub: p.sub, desabilitado: !!p.desabilitado };
  });
}
function campo(o) {
  o = o || {};
  const tipo = o.tipo || 'texto', nome = o.nome == null ? '' : String(o.nome);
  if (tipo === 'oculto') return H`<input type="hidden"${attrs({ name: nome, value: o.valor == null ? '' : o.valor })}>`;
  const id = o.id || 'dx-c' + (++contadorDeCampos);
  const ajuda = o.ajuda ? H`<small class="dx-ajuda" id="${id}-a">${o.ajuda}</small>` : '';
  const erroDoCampo = H`<small class="dx-erro" id="${id}-e" role="alert"${attrs({ hidden: !o.erro })}>${o.erro || ''}</small>`;
  const descrito = classes(o.ajuda && id + '-a', id + '-e');
  const cls = classes('dx-campo', o.largo && 'largo', o.erro && 'com-erro');
  const extra = o.atributos ? attrs(o.atributos) : '';
  const comuns = { id, name: nome || null, required: !!o.obrigatorio, disabled: !!o.desabilitado, 'aria-describedby': descrito, 'aria-invalid': o.erro ? 'true' : null };
  // a marca na caixa do campo serve aos grupos de opções, em que o "required" do HTML não diz "pelo menos uma"
  const caixaDoCampo = attrs({ 'data-campo': nome, 'data-obrigatorio': o.obrigatorio ? '1' : null });
  if (tipo === 'caixa') {
    return H`<div class="${cls} caixa"${caixaDoCampo}><label class="dx-caixa"><input type="checkbox"${attrs(Object.assign(comuns, { value: '1', checked: !!o.valor }))}${extra}><span>${o.rotulo}</span></label>${ajuda}${erroDoCampo}</div>`;
  }
  if (tipo === 'escolha' || tipo === 'varios') {
    const varios = tipo === 'varios', escolhas = opcoesDe(o.opcoes);
    const marcados = varios ? (Array.isArray(o.valor) ? o.valor.map(String) : []) : [o.valor == null ? '' : String(o.valor)];
    const ops = escolhas.map((p, i) => H`<label class="dx-opcao"><input${attrs({ type: varios ? 'checkbox' : 'radio', id: i ? null : id, name: nome, value: p.valor, checked: marcados.includes(p.valor), required: !varios && !!o.obrigatorio, disabled: !!o.desabilitado || p.desabilitado, 'data-varios': varios ? '1' : null })}><span>${p.rotulo}${p.sub ? H`<small>${p.sub}</small>` : ''}</span></label>`);
    return H`<div class="${cls}"${caixaDoCampo}>${o.rotulo ? H`<span class="dx-rotulo" id="${id}-r">${o.rotulo}</span>` : ''}<div class="${classes('dx-escolha', escolhas.some((p) => p.sub) && 'com-sub')}"${attrs({ role: varios ? 'group' : 'radiogroup', 'aria-labelledby': o.rotulo ? id + '-r' : null, 'aria-describedby': descrito, 'aria-required': !varios && o.obrigatorio ? 'true' : null, style: Number(o.colunas) > 0 ? `--dx-n:${Math.round(Number(o.colunas))}` : null })}>${ops}</div>${ajuda}${erroDoCampo}</div>`;
  }
  let controle;
  if (tipo === 'area') {
    controle = H`<textarea class="dx-entrada"${attrs(Object.assign(comuns, { rows: Number(o.linhas) || 3, minlength: o.min, maxlength: o.max, placeholder: o.dica }))}${extra}>${o.valor == null ? '' : o.valor}</textarea>`;
  } else if (tipo === 'selecao') {
    const v = o.valor == null ? '' : String(o.valor), ops = opcoesDe(o.opcoes);
    const semValor = o.vazio === false || ops.some((p) => p.valor === '') || (o.obrigatorio && ops.some((p) => p.valor === v)) ? null : o.vazio || 'Escolha…';
    controle = H`<select class="dx-entrada"${attrs(comuns)}${extra}>${semValor == null ? '' : H`<option value="">${semValor}</option>`}${ops.map((p) => H`<option${attrs({ value: p.valor, selected: p.valor === v, disabled: p.desabilitado })}>${p.rotulo}</option>`)}</select>`;
  } else {
    const numerico = tipo === 'numero' || tipo === 'data' || tipo === 'hora' || tipo === 'datahora';
    const entrada = H`<input class="dx-entrada"${attrs(Object.assign(comuns, {
      type: tem(TIPOS_DE_ENTRADA, tipo) ? TIPOS_DE_ENTRADA[tipo] : 'text', value: o.valor == null ? '' : o.valor, placeholder: o.dica || (tipo === 'dinheiro' ? '0,00' : null),
      min: numerico ? o.min : null, max: numerico ? o.max : null, minlength: numerico || tipo === 'dinheiro' ? null : o.min, maxlength: numerico || tipo === 'dinheiro' ? null : o.max,
      step: tipo === 'numero' ? o.passo || 'any' : null, inputmode: tipo === 'dinheiro' ? 'decimal' : null, autocomplete: o.autocompletar || 'off',
      // o valor em reais é digitado como texto ("2.500,00"): a faixa vai em data-*, para a conferência da casca
      'data-tipo': tipo === 'dinheiro' ? 'dinheiro' : null, 'data-min': tipo === 'dinheiro' ? o.min : null, 'data-max': tipo === 'dinheiro' ? o.max : null,
    }))}${extra}>`;
    controle = tipo === 'dinheiro' ? H`<span class="dx-prefixo"><span aria-hidden="true">R$</span>${entrada}</span>` : entrada;
  }
  return H`<div class="${cls}"${caixaDoCampo}>${o.rotulo ? H`<label class="dx-rotulo" for="${id}">${o.rotulo}</label>` : ''}${controle}${ajuda}${erroDoCampo}</div>`;
}
function campos(itens, op) {
  const n = Math.max(0, Math.min(6, Math.round(Number(op && op.colunas) || 0)));
  return H`<div class="dx-campos"${attrs({ 'data-n': n || null, style: n ? `--dx-n:${n}` : null })}>${(itens || []).filter(Boolean).map((c) => (c instanceof Html ? c : campo(c)))}</div>`;
}

function valoresDe(form, botaoDeEnvio) {
  const grupos = new Map();
  for (const el of form.elements) {
    const tipo = String(el.type || '').toLowerCase();
    if (!el.name || el.disabled || ['submit', 'button', 'reset', 'file', 'image', 'fieldset', 'output'].includes(tipo)) continue;
    if (!grupos.has(el.name)) grupos.set(el.name, []);
    grupos.get(el.name).push(el);
  }
  const texto = (el) => (typeof el.value === 'string' ? el.value.trim() : el.value);
  const o = {};
  for (const [nome, els] of grupos) {
    const tipo = els[0].type;
    if (tipo === 'checkbox') o[nome] = els.length === 1 && !els[0].hasAttribute('data-varios') ? els[0].checked : els.filter((e) => e.checked).map((e) => e.value);
    else if (tipo === 'radio') { const m = els.find((e) => e.checked); o[nome] = m ? m.value : ''; }
    else if (tipo === 'select-multiple') o[nome] = Array.from(els[0].selectedOptions, (x) => x.value);
    else o[nome] = els.length > 1 ? els.map(texto) : texto(els[0]);
  }
  if (botaoDeEnvio && botaoDeEnvio.name) o[botaoDeEnvio.name] = botaoDeEnvio.value;
  return o;
}

function marcarErro(cx, mensagem) {
  const msg = String(mensagem == null ? '' : mensagem);
  cx.classList.toggle('com-erro', !!msg);
  const e = cx.querySelector('.dx-erro');
  if (e) { e.textContent = msg; e.hidden = !msg; }
  for (const c of cx.querySelectorAll('input,select,textarea')) { if (msg) c.setAttribute('aria-invalid', 'true'); else c.removeAttribute('aria-invalid'); }
}
function erroCampo(alvo, nome, mensagem) {
  const raiz = typeof alvo === 'string' ? document.querySelector(alvo) : alvo;
  const cx = raiz && Array.from(raiz.querySelectorAll('[data-campo]')).find((e) => e.dataset.campo === nome);
  if (cx) marcarErro(cx, mensagem);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// O que falta num campo, lido do próprio campo (required, min, max, minlength, type…): assim a mesma regra vale em
// DX.perguntar e em todo <form data-f>, venha o campo de DX.ui.campo ou escrito à mão.
function faltaNoCampo(el, grupo) {
  const tipo = String(el.type || '').toLowerCase(), cx = el.closest('[data-campo]'), v = el.validity || {};
  const obrigatorio = grupo.some((e) => e.required) || !!(cx && cx.hasAttribute('data-obrigatorio'));
  if (v.customError) return el.validationMessage || 'Confira o valor deste campo.';
  if (tipo === 'checkbox' || tipo === 'radio') {
    if (!obrigatorio || grupo.some((e) => e.checked)) return '';
    if (tipo === 'radio') return 'Escolha uma opção.';
    return grupo.length === 1 && !el.hasAttribute('data-varios') ? 'Marque esta opção para continuar.' : 'Escolha pelo menos uma opção.';
  }
  if (v.badInput) return tipo === 'number' ? 'Informe um número.' : 'Informe uma data válida.';
  const x = typeof el.value === 'string' ? el.value.trim() : '';
  if (!x) return obrigatorio ? (el.tagName === 'SELECT' ? 'Escolha uma opção.' : 'Preencha este campo.') : '';
  const limite = (nome) => { const a = el.getAttribute(nome); return a == null || a === '' ? null : a; };
  const emReais = el.getAttribute('data-tipo') === 'dinheiro';
  if (tipo === 'number' || emReais) {
    const n = emReais ? numeroDigitado(x) : Number(x), min = limite(emReais ? 'data-min' : 'min'), max = limite(emReais ? 'data-max' : 'max');
    if (!Number.isFinite(n)) return 'Informe um número.';
    if (min != null && n < Number(min)) return `O valor mínimo é ${fmt.numero(min)}.`;
    if (max != null && n > Number(max)) return `O valor máximo é ${fmt.numero(max)}.`;
  } else if (tipo === 'date') {
    const min = limite('min'), max = limite('max');
    if (!lerData(x)) return 'Informe uma data válida.';
    if (min && x < min) return `A data não pode ser anterior a ${fmt.data(min)}.`;
    if (max && x > max) return `A data não pode passar de ${fmt.data(max)}.`;
  } else if (tipo === 'email') {
    if (v.typeMismatch || !(el.multiple ? x.split(',') : [x]).every((p) => EMAIL.test(p.trim()))) return 'Informe um e-mail válido.';
  }
  if (['text', 'textarea', 'search', 'tel', 'url', 'password', 'email'].includes(tipo)) {
    const min = Number(limite('minlength')), max = Number(limite('maxlength'));
    if (min > 0 && x.length < min) return `Escreva pelo menos ${min} caracteres.`;
    if (max > 0 && x.length > max) return `Use no máximo ${max} caracteres.`;
    if (v.patternMismatch) return el.title || 'Confira o formato deste campo.';
  }
  // o que o navegador reprova e não está na lista acima (passo de um número, faixa de hora, endereço malformado) continua barrando o envio
  return v.rangeUnderflow || v.rangeOverflow || v.stepMismatch || v.typeMismatch ? 'Confira o valor deste campo.' : '';
}
// Campo que não aparece (parte do formulário escondida pela tela) não é cobrado: a pessoa não teria como ver nem corrigir o erro.
function aVista(el) {
  if (el.getClientRects().length) return true;
  const cx = el.closest('[data-campo]');
  return !!(cx && cx.getClientRects().length);
}
function rotuloDoCampo(el) {
  const r = (el.labels && el.labels[0] && el.labels[0].textContent) || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '';
  return r.replace(/\s+/g, ' ').trim().replace(/\s*[:*]+$/, '');
}
// Confere o formulário inteiro, mostra cada erro no seu campo, leva o foco ao primeiro e o devolve (null quando está tudo certo).
function conferirCampos(f) {
  const campos = [], grupos = new Map();          // rádios e caixas de mesmo nome valem como um campo só
  for (const el of f.elements) {
    const tipo = String(el.type || '').toLowerCase();
    if (!el.name || el.disabled || ['submit', 'button', 'reset', 'file', 'image', 'hidden', 'fieldset', 'output'].includes(tipo) || !aVista(el)) continue;
    if (tipo !== 'radio' && tipo !== 'checkbox') { campos.push([el, [el]]); continue; }
    const chave = tipo + ':' + el.name;
    if (grupos.has(chave)) grupos.get(chave).push(el);
    else { const g = [el]; grupos.set(chave, g); campos.push([el, g]); }
  }
  const porCaixa = new Map();
  let primeiro = null, solto = '';
  for (const [el, grupo] of campos) {
    const msg = faltaNoCampo(el, grupo), cx = el.closest('[data-campo]');
    if (msg && !primeiro) primeiro = el;
    if (cx && cx.querySelector('.dx-erro')) { if (!porCaixa.get(cx)) porCaixa.set(cx, msg); continue; }
    // campo escrito à mão, sem lugar para o erro: o aviso diz qual é o campo e o que falta
    for (const e of grupo) {
      if (msg) { e.setAttribute('aria-invalid', 'true'); e.setAttribute('data-dx-erro', ''); }
      else if (e.hasAttribute('data-dx-erro')) { e.removeAttribute('aria-invalid'); e.removeAttribute('data-dx-erro'); }
    }
    if (msg && !solto) { const r = rotuloDoCampo(el); solto = r ? `${r}: ${msg.charAt(0).toLowerCase()}${msg.slice(1)}` : msg; }
  }
  for (const [cx, msg] of porCaixa) marcarErro(cx, msg);
  if (solto) aviso(solto, true);
  if (primeiro) primeiro.focus();
  return primeiro;
}
// o erro some assim que a pessoa mexe no campo (na captura, para valer antes de a tela conferir de novo e, se for o caso, repor o erro)
function limparErroDoCampo(ev) {
  const el = ev.target instanceof Element ? ev.target : null;
  if (!el) return;
  const cx = el.closest('.dx-campo.com-erro');
  if (cx) marcarErro(cx, '');
  else if (el.hasAttribute('data-dx-erro')) {
    for (const e of (el.form ? Array.from(el.form.elements) : [el])) if (e.name === el.name && e.hasAttribute('data-dx-erro')) { e.removeAttribute('aria-invalid'); e.removeAttribute('data-dx-erro'); }
  }
}
document.addEventListener('input', limparErroDoCampo, true);
document.addEventListener('change', limparErroDoCampo, true);

/* ───────────── 10. Modais ───────────── */

const modais = [];
let contadorDeModais = 0;
const raizDoApp = () => document.getElementById('dx-raiz');
function focaveis(cx) {
  return Array.from(cx.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex]')).filter((e) => !e.disabled && e.tabIndex >= 0 && e.type !== 'hidden' && e.getClientRects().length);
}
function travarFundo() {
  const r = raizDoApp();
  if (r) r.inert = modais.length > 0;
  modais.forEach((m, i) => { m.fundo.inert = i < modais.length - 1; });
}
function modal(titulo, h, op) {
  op = op || {};
  const larguras = { pequena: 420, media: 560, grande: 760 };
  const largura = typeof op.largura === 'number' && op.largura > 0 ? Math.round(op.largura) : tem(larguras, op.largura) ? larguras[op.largura] : 520;
  const idTitulo = 'dx-modal-t' + (++contadorDeModais);
  const fundo = document.createElement('div');
  fundo.className = 'dx-modal-fundo';
  montar(fundo, H`<div class="dx-modal" role="${op.alerta ? 'alertdialog' : 'dialog'}" aria-modal="true" aria-labelledby="${idTitulo}" tabindex="-1" style="max-width:${largura}px"><header class="dx-modal-cab"><h2 id="${idTitulo}">${titulo}</h2>${op.fixo ? '' : H`<button type="button" class="dx-modal-x" aria-label="Fechar">${icone('fechar')}</button>`}</header><div class="dx-modal-corpo">${h}</div></div>`);
  const caixa = fundo.firstElementChild;
  // Quem abriu recebe o foco de volta. A ação async desabilita o botão enquanto roda e ele perde o foco (fica no body):
  // nesse caso volta para o botão que estava ocupado, não para o body.
  const ativo = document.activeElement;
  const m = { fundo, caixa, op, antes: ativo && ativo !== document.body ? ativo : focoOcupado && focoOcupado.isConnected ? focoOcupado : ativo };
  let apertouNoFundo = false;
  // só fecha se o clique começou e terminou no fundo (arrastar uma seleção para fora não fecha). O segundo aperto de um
  // clique duplo (detail > 1) não conta: no clique duplo no botão que abre o modal ele cai no fundo que acabou de aparecer.
  fundo.addEventListener('mousedown', (ev) => { apertouNoFundo = ev.target === fundo && !(ev.detail > 1); });
  fundo.addEventListener('click', (ev) => { if (ev.target === fundo && apertouNoFundo && !op.fixo) fecharEste(m); });
  const x = caixa.querySelector('.dx-modal-x');
  if (x) x.addEventListener('click', () => fecharEste(m));
  document.body.appendChild(fundo);
  modais.push(m);
  travarFundo();
  const corpo = caixa.querySelector('.dx-modal-corpo');
  const primeiro = corpo.querySelector('[autofocus]') || corpo.querySelector('input:not([type=hidden]):not([disabled]),select:not([disabled]),textarea:not([disabled])') || focaveis(corpo)[0] || caixa;
  primeiro.focus({ preventScroll: true });
  return caixa;
}
function fecharEste(m) {
  const i = modais.indexOf(m);
  if (i < 0) return;
  for (const x of modais.splice(i).reverse()) {
    x.fundo.remove();
    if (typeof x.op.aoFechar === 'function') { try { x.op.aoFechar(); } catch (e) { relatar(e); } }
  }
  travarFundo();
  // o botão que abriu ainda pode estar ocupado (desabilitado não recebe foco): ocupar(el, false) devolve o foco a ele depois
  const a = m.antes, pode = a && a !== document.body && a.isConnected && typeof a.focus === 'function';
  if (pode && ocupados.has(a)) { const e = estadoAntes.get(a); if (e) e.foco = true; }
  const volta = pode && !a.disabled ? a : document.getElementById('tela');
  if (volta) volta.focus({ preventScroll: true });
}
const modalDe = (caixa) => modais.find((m) => m.caixa === caixa);
function fecharModal() { if (modais.length) fecharEste(modais[modais.length - 1]); }
function fecharModais() { if (modais.length) fecharEste(modais[0]); }

function confirmar(texto, op) {
  op = op || {};
  return new Promise((resolver) => {
    let resposta = false;
    const caixa = modal(op.titulo || 'Confirmar', H`<p class="dx-confirma">${texto}</p><div class="dx-modal-pe">${botao({ rotulo: op.cancelar || 'Cancelar', dados: { dxNao: 1 } })}${botao({ rotulo: op.botao || 'Confirmar', tipo: op.perigo ? 'perigo-cheio' : 'primario', dados: { dxSim: 1 } })}</div>`, { largura: 'pequena', alerta: true, aoFechar: () => resolver(resposta) });
    const m = modalDe(caixa), sim = caixa.querySelector('[data-dx-sim]'), nao = caixa.querySelector('[data-dx-nao]');
    sim.addEventListener('click', () => { resposta = true; fecharEste(m); });
    nao.addEventListener('click', () => fecharEste(m));
    (op.perigo ? nao : sim).focus({ preventScroll: true });   // no que é destrutivo, o Enter distraído cai em "Cancelar"
  });
}

function perguntar(titulo, definicoes, op) {
  op = op || {};
  const defs = (definicoes || []).filter(Boolean);
  return new Promise((resolver) => {
    let resposta = null;
    const caixa = modal(titulo, H`<form class="dx-pergunta" novalidate>${op.texto ? H`<p class="dx-confirma">${op.texto}</p>` : ''}<div class="dx-campos" data-n="1" style="--dx-n:1">${defs.map((d) => campo(d))}</div><p class="dx-erro dx-pergunta-e" role="alert" hidden></p><div class="dx-modal-pe">${botao({ rotulo: op.cancelar || 'Cancelar', dados: { dxNao: 1 } })}${botao({ rotulo: op.botao || 'Confirmar', tipo: op.perigo ? 'perigo-cheio' : 'primario', enviar: true })}</div></form>`, { largura: op.largura || 'media', aoFechar: () => resolver(resposta) });
    const m = modalDe(caixa), form = caixa.querySelector('form'), geral = caixa.querySelector('.dx-pergunta-e'), enviar = form.querySelector('button[type=submit]');
    caixa.querySelector('[data-dx-nao]').addEventListener('click', () => fecharEste(m));
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (ocupados.has(form)) return;
      geral.hidden = true;
      if (conferirCampos(form)) return;
      const valores = valoresDe(form);
      if (typeof op.enviar === 'function') {
        ocupados.add(form); ocupar(enviar, true);
        try { await op.enviar(valores); }
        catch (e) { if (ehDefeito(e)) console.error(e); geral.textContent = mensagemDe(e); geral.hidden = false; return; }
        finally { ocupados.delete(form); ocupar(enviar, false); }
      }
      resposta = valores;
      fecharEste(m);
    });
  });
}

/* ───────────── 11. Ações e formulários por delegação ───────────── */

const acoes = Object.create(null);
const formularios = Object.create(null);
const ocupados = new WeakSet();
const estadoAntes = new WeakMap();
let focoOcupado = null;                  // o último botão ocupado que tinha o foco (para o modal aberto por ele devolver o foco)

function registrar(mapa, tipo, nome, fn, reservado) {
  if (typeof nome !== 'string' || !nome || typeof fn !== 'function') throw new TypeError(`DX.${tipo}(nome, função): faltou o nome ou a função.`);
  if (!reservado && /^dx\./.test(nome)) throw new Error(`DX.${tipo}: nomes que começam com "dx." são da casca.`);
  if (mapa[nome]) throw new Error(`DX.${tipo}: "${nome}" já foi registrada (use o nome do módulo como prefixo).`);
  mapa[nome] = fn;
}
const acao = (nome, fn) => registrar(acoes, 'acao', nome, fn);
const form = (nome, fn) => registrar(formularios, 'form', nome, fn);

function ocupar(el, sim) {
  if (!el) return;
  if (sim) {
    estadoAntes.set(el, { desabilitado: !!el.disabled, foco: document.activeElement === el });
    if (document.activeElement === el) focoOcupado = el;
    ocupados.add(el);
    el.classList.add('dx-ocupado');
    el.setAttribute('aria-busy', 'true');
    if ('disabled' in el) el.disabled = true;
    return;
  }
  const antes = estadoAntes.get(el) || {};
  estadoAntes.delete(el);
  ocupados.delete(el);
  if (focoOcupado === el) focoOcupado = null;
  el.classList.remove('dx-ocupado');
  el.removeAttribute('aria-busy');
  if ('disabled' in el) el.disabled = !!antes.desabilitado;
  // o botão desabilitado perde o foco (some, ou cai na área da tela se a pessoa clicar nele de novo); devolve, para o teclado continuar de onde estava
  const a = document.activeElement;
  if (antes.foco && el.isConnected && (!a || a === document.body || a.id === 'tela')) el.focus({ preventScroll: true });
}
const ehCampo = (el) => el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['button', 'submit', 'reset', 'image'].includes(el.type));
const ativaSozinho = (el) => ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'SUMMARY'].includes(el.tagName) || (el.tagName === 'A' && el.hasAttribute('href'));

async function disparar(el, ev) {
  const nome = el.dataset.a;
  let fn = acoes[nome];
  if (el.tagName === 'A' ? !el.getAttribute('href') : el.tagName === 'BUTTON' && el.getAttribute('type') !== 'submit') ev.preventDefault();
  // ação de uma tela cujo arquivo ainda não veio (telas sob demanda): baixa as telas e tenta de novo
  if (!fn && faltamArquivos()) { await carregarTodas(); fn = acoes[nome]; }
  if (!fn) { console.error(`DX.acao: "${nome}" não foi registrada.`); aviso('Esta ação ainda não está disponível.', true); return; }
  if (ocupados.has(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
  const dados = Object.assign({}, el.dataset);
  if (ehCampo(el)) { dados.valor = el.value; if (el.type === 'checkbox' || el.type === 'radio') dados.marcado = el.checked; }
  if (dados.confirma) {
    ocupados.add(el);
    let ok;
    try { ok = await confirmar(dados.confirma, { perigo: tem(dados, 'perigo') }); } finally { ocupados.delete(el); }
    if (!ok) return;
  }
  let r;
  try { r = fn(dados, el, ev); } catch (e) { relatar(e); return; }
  if (!r || typeof r.then !== 'function') return;
  ocupar(el, true);
  try { await r; } catch (e) { relatar(e); } finally { ocupar(el, false); }
}

document.addEventListener('click', (ev) => {
  const alvo = ev.target instanceof Element ? ev.target : null;
  if (!alvo) return;
  const link = alvo.closest('a[href^="#"]');
  // clicar no endereço em que já se está não dispara hashchange: refaz a tela na mão
  if (link && eu && !ev.defaultPrevented && ev.button === 0 && !ev.metaKey && !ev.ctrlKey && !ev.shiftKey && lerHash(link.getAttribute('href')).nome && decodificar(link.getAttribute('href')) === decodificar(location.hash)) { ev.preventDefault(); navegar(); }
  if (link && link.closest('#menu') && menuPorCima) { menuPorCima = false; aplicarMenu(); }
  if (alvo.id === 'dx-veu') { menuPorCima = false; aplicarMenu(); return; }
  const el = alvo.closest('[data-a]');
  if (!el || ehCampo(el)) return;
  const dentro = alvo.closest('a[href],button,input,select,textarea,label,summary');
  if (dentro && dentro !== el && el.contains(dentro)) return;        // clique num controle que está dentro de uma linha clicável
  disparar(el, ev);
});
document.addEventListener('change', (ev) => {
  const el = ev.target instanceof Element ? ev.target : null;
  if (el && el.hasAttribute('data-a') && ehCampo(el)) disparar(el, ev);
});
document.addEventListener('submit', async (ev) => {
  const f = ev.target;
  if (!(f instanceof HTMLFormElement)) return;
  ev.preventDefault();                                              // formulário nenhum recarrega a página
  const nome = f.dataset.f;
  if (!nome) return;
  if (!formularios[nome] && faltamArquivos()) await carregarTodas();
  const fn = formularios[nome];
  if (!fn) { console.error(`DX.form: "${nome}" não foi registrado.`); aviso('Este formulário ainda não está disponível.', true); return; }
  if (ocupados.has(f)) return;
  if (f.hasAttribute('data-dx-confere') && !(ev.submitter && ev.submitter.formNoValidate) && conferirCampos(f)) return;
  const valores = valoresDe(f, ev.submitter);
  const botoes = Array.from(f.elements).filter((e) => (e.tagName === 'BUTTON' || e.tagName === 'INPUT') && e.type === 'submit');
  const principal = ev.submitter && botoes.includes(ev.submitter) ? ev.submitter : botoes[0];
  ocupados.add(f);
  f.setAttribute('aria-busy', 'true');
  for (const b of botoes) { ocupar(b, true); if (b !== principal) b.classList.remove('dx-ocupado'); }
  try { await fn(valores, f, ev); } catch (e) { relatar(e); }
  finally { ocupados.delete(f); f.removeAttribute('aria-busy'); for (const b of botoes) ocupar(b, false); }
});
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    fecharDica();
    if (modais.length) { const m = modais[modais.length - 1]; if (!m.op.fixo) { ev.preventDefault(); fecharEste(m); } return; }
    if (menuPorCima) { menuPorCima = false; aplicarMenu(); }
    return;
  }
  if (ev.key === 'Tab' && modais.length) {
    const cx = modais[modais.length - 1].caixa, f = focaveis(cx);
    if (!f.length) { ev.preventDefault(); cx.focus(); return; }
    const a = document.activeElement, primeiro = f[0], ultimo = f[f.length - 1];
    if (!cx.contains(a) || (ev.shiftKey && (a === primeiro || a === cx))) { ev.preventDefault(); (ev.shiftKey ? ultimo : primeiro).focus(); }
    else if (!ev.shiftKey && a === ultimo) { ev.preventDefault(); primeiro.focus(); }
    return;
  }
  const el = ev.target instanceof Element ? ev.target : null;
  if ((ev.key === 'Enter' || ev.key === ' ') && el && el.hasAttribute('data-a') && !ativaSozinho(el)) { ev.preventDefault(); el.click(); }
});

/* ───────────── 12. Dica ao passar o ponteiro ───────────── */

let alvoDaDica = null;
function caixaDaDica() {
  let d = document.getElementById('dx-dica');
  if (!d) { d = document.createElement('div'); d.id = 'dx-dica'; d.setAttribute('role', 'tooltip'); d.hidden = true; document.body.appendChild(d); }
  return d;
}
function porDica(x, y, aoLado) {
  const d = caixaDaDica(), w = d.offsetWidth, h = d.offsetHeight, L = window.innerWidth, A = window.innerHeight;
  let px, py;
  if (aoLado) { const r = aoLado.getBoundingClientRect(); px = r.right + 10; py = r.top + r.height / 2 - h / 2; }
  else { px = x - w / 2; py = y - h - 14; if (py < 6) py = y + 18; }
  d.style.left = Math.max(6, Math.min(L - w - 6, px)) + 'px';
  d.style.top = Math.max(6, Math.min(A - h - 6, py)) + 'px';
}
function abrirDica(alvo, x, y) {
  const texto = alvo.getAttribute('data-dica');
  if (!texto) return fecharDica();
  alvoDaDica = alvo;
  const d = caixaDaDica();
  d.textContent = texto;
  d.hidden = false;
  if (alvo.getAttribute('data-dica-lado') === 'direita') porDica(0, 0, alvo);
  else if (x == null) { const r = alvo.getBoundingClientRect(); porDica(r.left + r.width / 2, r.top); }
  else porDica(x, y);
}
function fecharDica() {
  if (!alvoDaDica) return;
  alvoDaDica = null;
  const d = document.getElementById('dx-dica');
  if (d) d.hidden = true;
}
document.addEventListener('pointerover', (ev) => {
  if (ev.pointerType === 'touch' || !(ev.target instanceof Element)) return;
  const a = ev.target.closest('[data-dica]');
  if (a) abrirDica(a, ev.clientX, ev.clientY); else fecharDica();
});
document.addEventListener('pointermove', (ev) => { if (alvoDaDica && alvoDaDica.getAttribute('data-dica-lado') !== 'direita' && ev.pointerType !== 'touch') porDica(ev.clientX, ev.clientY); });
document.addEventListener('pointerleave', fecharDica);
document.addEventListener('focusin', (ev) => {
  const a = ev.target instanceof Element ? ev.target.closest('[data-dica]') : null;
  if (a && ev.target.matches(':focus-visible')) abrirDica(a); else fecharDica();
});
document.addEventListener('scroll', fecharDica, true);

/* ───────────── 13. Arquivos ───────────── */

function limparNome(nome) {
  return String(nome || '').replace(/[\u0000-\u001f\\/:*?"<>|]+/g, '_').replace(/^\.+/, '').trim().slice(0, 180) || 'arquivo';
}
function salvar(blob, nome) {
  const endereco = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = endereco; a.download = nome; a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(endereco), 60000);          // dá tempo de o navegador começar a gravar
}
function nomeDaDisposicao(cd) {
  let m = /filename\*\s*=\s*utf-8''([^;]+)/i.exec(cd || '');
  if (m) { try { return decodeURIComponent(m[1].trim()); } catch (e) { /* cai para o nome simples */ } }
  m = /filename\s*=\s*"((?:[^"\\]|\\.)*)"/i.exec(cd || '') || /filename\s*=\s*([^;]+)/i.exec(cd || '');
  return m ? m[1].replace(/\\(.)/g, '$1').trim() : '';
}
async function baixar(caminho, nome, corpo) {
  const r = await pedir(caminho, { corpo, bruto: true });
  const final = limparNome(nome || nomeDaDisposicao(r.disposicao));
  salvar(r.blob, final);
  return final;
}

function textoCsv(cabecalho, linhas) {
  const celula = (v) => {
    let s;
    if (v == null) s = '';
    else if (typeof v === 'number') s = Number.isFinite(v) ? String(v).replace('.', ',') : '';
    else if (typeof v === 'boolean') s = v ? 'sim' : 'não';
    else {
      s = v instanceof Date ? fmt.dataHora(v) : semTags(v);
      // célula que começa com = + - @ seria lida pelo Excel como fórmula: o apóstrofo faz valer como texto
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    }
    return '"' + s.replace(/"/g, '""') + '"';
  };
  return [cabecalho || []].concat(linhas || []).map((l) => (l || []).map(celula).join(';')).join('\r\n');
}
function csv(nome, cabecalho, linhas) {
  let n = limparNome(nome || 'exportacao');
  if (!/\.csv$/i.test(n)) n += '.csv';
  salvar(new Blob(['﻿' + textoCsv(cabecalho, linhas)], { type: 'text/csv;charset=utf-8' }), n);
}

function arquivo(op) {
  op = op || {};
  const extensoes = String(op.aceitar || '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => /^\.[a-z0-9]+$/.test(s));
  const maxMB = Number(op.maxMB) > 0 ? Number(op.maxMB) : 10;
  const conferir = (f) => {
    const nome = f.name.toLowerCase();
    if (extensoes.length && !extensoes.some((e) => nome.endsWith(e))) throw erroDe(extensoes.length === 1 ? `Envie o arquivo em ${extensoes[0].slice(1).toUpperCase()}.` : `Tipo de arquivo não aceito. Envie ${extensoes.join(', ')}.`);
    if (!f.size) throw erroDe('O arquivo está vazio.');
    if (f.size > maxMB * 1048576) throw erroDe(`O arquivo passa de ${fmt.numero(maxMB)} MB.`);
  };
  const ler = (f) => new Promise((ok, falha) => {
    const leitor = new FileReader();
    leitor.onload = () => { const s = String(leitor.result); ok({ nome: f.name, base64: s.slice(s.indexOf(',') + 1), tamanho: f.size, tipo: f.type || '' }); };
    leitor.onerror = () => falha(erroDe('Não foi possível ler o arquivo.'));
    leitor.readAsDataURL(f);
  });
  return new Promise((ok, falha) => {
    const entrada = document.createElement('input');
    entrada.type = 'file'; entrada.hidden = true; entrada.tabIndex = -1;
    entrada.setAttribute('data-dx-arquivo', '');
    if (extensoes.length) entrada.accept = extensoes.join(',');
    if (op.varios) entrada.multiple = true;
    let acabou = false;
    const acabar = (fn, v) => { if (acabou) return; acabou = true; entrada.remove(); fn(v); };
    // Desistência vem só pelo evento "cancel". Adivinhar pela volta do foco à janela devolveria "cancelou" a quem escolheu
    // um arquivo que o sistema ainda está trazendo (pasta de rede, nuvem).
    entrada.addEventListener('cancel', () => acabar(ok, null));
    entrada.addEventListener('change', async () => {
      const escolhidos = Array.from(entrada.files || []);
      if (!escolhidos.length) return acabar(ok, null);
      try {
        const lidos = [];
        for (const f of escolhidos) { conferir(f); lidos.push(await ler(f)); }
        acabar(ok, op.varios ? lidos : lidos[0]);
      } catch (e) { acabar(falha, e); }
    });
    document.body.appendChild(entrada);
    entrada.click();
  });
}

/* ───────────── 14. Menu ───────────── */

// A tabela da seção 7 do contrato, como dado. Vê o item quem cai em qualquer uma das regras:
// modulos (tem nível em algum deles) · perfis · todos · gestao (diretoria ou administrador do Bitrix24, fora do "ver como").
const MENU = [
  { grupo: 'OPERAÇÃO', itens: [
    { rota: 'prazos', rotulo: 'Meus prazos', icone: 'relogio', modulos: ['prazos'] },
    { rota: 'pastas', rotulo: 'Pastas dos clientes', icone: 'pessoas', modulos: ['indicacoes'] },
    { rota: 'indicacoes', rotulo: 'Funil de indicações', icone: 'grafico', perfis: ['diretor', 'coord_tecnico', 'coord_adm'] },
    { rota: 'acervo', rotulo: 'Jurisprudências e modelos', icone: 'documento', modulos: ['acervo'] },
    { rota: 'publicacoes', rotulo: 'Publicações e distribuição', icone: 'caixa', perfis: ['diretor', 'coord_tecnico'] },
    { rota: 'anuencias', rotulo: 'Anuências e documentos', icone: 'documento', perfis: ['diretor', 'coord_adm'] },
    { rota: 'cadastro', rotulo: 'Cadastro manual', icone: 'mais-circulo', perfis: ['diretor', 'coord_tecnico', 'coord_adm', 'comercial'] },
  ] },
  { grupo: 'TESE TRABALHISTA', itens: [
    { rota: 'funil', rotulo: 'Funil trabalhista', icone: 'grafico', modulos: ['leads'] },
    { rota: 'followup', rotulo: 'Agenda de follow-up', icone: 'calendario', modulos: ['leads'] },
    { rota: 'trabalhista', rotulo: 'Pasta trabalhista', icone: 'documento', modulos: ['leads'] },
    { rota: 'acordos', rotulo: 'Acordos e repasses', icone: 'dinheiro', modulos: ['acordos'] },
  ] },
  { grupo: 'GESTÃO', itens: [
    { rota: 'executiva', rotulo: 'Visão executiva', icone: 'grafico', perfis: ['diretor'] },
    { rota: 'dre', rotulo: 'Receitas e despesas', icone: 'grafico', modulos: ['dre'] },
    { rota: 'faturas', rotulo: 'Faturas e cobrança', icone: 'cartao', perfis: ['diretor', 'financeiro', 'coord_adm'] },
  ] },
  { grupo: 'AUTOMAÇÃO', itens: [
    { rota: 'ia', rotulo: 'IA Caroline · WhatsApp', icone: 'conversa', perfis: ['diretor', 'coord_adm', 'coord_tecnico', 'advogado'] },
    { rota: 'simulacao', rotulo: 'Simulação de conversa', icone: 'play', todos: true },
  ] },
  { grupo: 'CONFIGURAÇÕES', itens: [
    { rota: 'perfis', rotulo: 'Perfis e permissões', icone: 'escudo', perfis: ['diretor'], gestao: true },
  ] },
  { grupo: 'SUPORTE', itens: [
    { rota: 'ajuda', rotulo: 'Ajuda', icone: 'ajuda', todos: true },
  ] },
];

let eu = null;
let menuPorCima = false;                 // janela estreita: menu aberto por cima da tela, sem empurrar
const janelaEstreita = window.matchMedia('(max-width: 1099.98px)');

// Acesso personalizado (Perfis e permissões): em cada tela mexida vale outro perfil (eu.telas[rota] = { perfil, niveis, soVer }) ou
// nenhum (null = tela fechada). DX.eu.perfil e DX.eu.niveis respondem pela tela aberta; o menu olha o perfil da pessoa (euBase).
let euBase = { perfil: '', niveis: {} };
// Acesso personalizado: link para tela que a pessoa não abre vira texto; se é botão, some.
const MENU_DA_FICHA = { pasta: 'pastas', prazo: 'prazos' };
function fecharLinks(el) {
  if (!eu || !eu.telas || !Object.keys(eu.telas).length) return;
  for (const a of el.querySelectorAll('a[href^="#"]')) {
    const nome = lerHash(a.getAttribute('href')).nome, item = itemDoMenu(tem(MENU_DA_FICHA, nome) ? MENU_DA_FICHA[nome] : nome);
    if (!item || ve(item)) continue;
    if (a.classList.contains('dx-bt')) a.remove(); else a.removeAttribute('href');
  }
}
const personalizada = (rotaDoItem) => (eu && eu.telas && tem(eu.telas, rotaDoItem) ? eu.telas[rotaDoItem] : undefined);
function ve(item) {
  if (!eu) return false;
  if (personalizada(item.rota) !== undefined) return !!personalizada(item.rota);
  if (item.todos) return true;
  if (item.perfis && item.perfis.includes(euBase.perfil)) return true;
  if (item.modulos && item.modulos.some((m) => euBase.niveis && euBase.niveis[m])) return true;
  // a gestão é o servidor que dá (DX.eu.gestao); ser administrador do Bitrix24 não basta aqui se o servidor disse que não
  return !!(item.gestao && eu.gestao && !eu.como && !eu.persona);
}
function itemDoMenu(rotaDoItem) {
  for (const g of MENU) for (const it of g.itens) if (it.rota === rotaDoItem) return it;
  return null;
}
// Rota que é item do menu acende o próprio item, e o acesso é conferido por ele; o "menu" da tela vale para as outras rotas
// (a tela #acervo nasceu acesa em "Meus prazos", antes de ter item próprio).
const menuDaRota = (nome, t) => (itemDoMenu(nome) ? nome : (t && t.menu) || nome);
const semAcento = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// "Dra. Beatriz Lopes · Advogado(a)"; a persona que se chama como o perfil ("Diretoria") não repete: "Diretoria", não "Diretoria · Diretoria".
const outroPerfil = (nome, perfilNome) => !!perfilNome && semAcento(perfilNome).trim() !== semAcento(nome == null ? '' : nome).trim();

function controlesDoModo() {
  // "Ver como…" é de quem é diretoria de verdade; a chave do exemplo só aparece onde o servidor tem o modo de exemplo
  const comExemplo = !!(eu.podeDemo || eu.demo);
  if (!(comExemplo || eu.como || eu.perfilReal === 'diretor')) return '';
  const personas = eu.demo && Array.isArray(eu.personas) ? eu.personas : [];
  const perfis = (Array.isArray(eu.perfis) ? eu.perfis : []).filter((p) => p && p.id !== eu.perfilReal);
  const persona = eu.demo ? sessao.ler(K.persona) : '', como = eu.como ? sessao.ler(K.como) : '';
  return H`<div class="dx-modo" role="group" aria-label="Modo de exibição">
    ${comExemplo ? H`<label class="dx-chave"><input type="checkbox" role="switch" data-a="dx.modo.demo"${attrs({ checked: !!eu.demo })}><span class="dx-chave-t" aria-hidden="true"></span><span>Dados de exemplo</span></label>` : ''}
    ${personas.length ? H`<select class="dx-msel" data-a="dx.modo.persona" aria-label="Ver o exemplo como uma pessoa da equipe"><option value="">Como você (diretoria)</option>${personas.map((p) => H`<option${attrs({ value: p.id, selected: String(p.id) === persona })}>${p.nome}${outroPerfil(p.nome, p.perfilNome) ? H` · ${p.perfilNome}` : ''}</option>`)}</select>` : ''}
    <select class="dx-msel" data-a="dx.modo.como" aria-label="Ver como outro perfil"><option value="">Diretoria (meu perfil)</option>${perfis.map((p) => H`<option${attrs({ value: p.id, selected: p.id === como })}>${p.nome}</option>`)}</select>
  </div>`;
}
function desenharMenu() {
  const nav = document.getElementById('menu');
  if (!nav || !eu) return;
  const grupos = MENU.map((g) => ({ grupo: g.grupo, itens: g.itens.filter(ve) })).filter((g) => g.itens.length);
  montar(nav, H`<div class="dx-marca">${LOGO}<span class="dx-marca-t"><b>DEXSATA</b><small>CRM INTERNO</small></span></div>
    <label class="dx-mbusca">${icone('busca')}<input type="search" id="dx-mbusca" placeholder="Buscar no menu" aria-label="Buscar no menu" autocomplete="off" spellcheck="false"></label>
    <div class="dx-mlista">${grupos.map((g) => H`<div class="dx-mgrupo" role="group" aria-label="${g.grupo}"><p class="dx-mgrupo-t">${g.grupo}</p>${g.itens.map((it) => H`<a class="${existe(it.rota) ? 'dx-mi' : 'dx-mi dx-mi-breve'}" href="${rota(it.rota)}" data-m="${it.rota}" data-dica-lado="direita">${icone(it.icone)}<span class="dx-mi-t">${it.rotulo}</span><span class="dx-selo" data-selo="${it.rota}" hidden></span></a>`)}</div>`)}<p class="dx-mnada" hidden>Nada encontrado no menu.</p></div>
    <div class="dx-mpe">${controlesDoModo()}<div class="dx-eu">${avatar(eu.nome)}<span class="dx-eu-t"><b title="${eu.nome}">${eu.nome}</b><small>${eu.perfilNome || ''}</small></span><button type="button" class="dx-mrec" data-a="dx.menu" data-dica-lado="direita"></button></div></div>`);
  pintarSelos();
  aplicarMenu();
  if (rotaAtual) acenderMenu(rotaAtual.menu);
}
function aplicarMenu() {
  const estreita = janelaEstreita.matches;
  const recolhido = estreita ? !menuPorCima : duravel.ler(K.menu) === 'recolhido';
  document.body.classList.toggle('dx-menu-recolhido', recolhido);
  document.body.classList.toggle('dx-menu-sobre', estreita && menuPorCima);
  const b = document.querySelector('#menu .dx-mrec');
  if (b) {
    const rotulo = recolhido ? 'Abrir o menu' : 'Recolher o menu';
    b.setAttribute('aria-label', rotulo);
    b.setAttribute('aria-expanded', String(!recolhido));
    if (recolhido) b.setAttribute('data-dica', rotulo); else b.removeAttribute('data-dica');
    montar(b, icone(recolhido ? 'expandir' : 'recolher'));
  }
  // recolhido, o nome do item some: a dica ao lado diz o que é cada ícone
  for (const a of document.querySelectorAll('#menu .dx-mi')) {
    if (recolhido) a.setAttribute('data-dica', a.querySelector('.dx-mi-t').textContent); else a.removeAttribute('data-dica');
  }
  if (!recolhido) fecharDica();
}
function alternarMenu() {
  if (janelaEstreita.matches) menuPorCima = !menuPorCima;
  else duravel.guardar(K.menu, duravel.ler(K.menu) === 'recolhido' ? 'aberto' : 'recolhido');
  aplicarMenu();
}
janelaEstreita.addEventListener('change', () => { menuPorCima = false; aplicarMenu(); });

function filtrarMenu(texto) {
  const t = semAcento(texto).trim();
  let algum = false;
  for (const g of document.querySelectorAll('#menu .dx-mgrupo')) {
    let noGrupo = false;
    for (const a of g.querySelectorAll('.dx-mi')) {
      const mostra = !t || semAcento(a.querySelector('.dx-mi-t').textContent).includes(t);
      a.hidden = !mostra;
      if (mostra) noGrupo = true;
    }
    g.hidden = !noGrupo;
    if (noGrupo) algum = true;
  }
  const nada = document.querySelector('#menu .dx-mnada');
  if (nada) nada.hidden = algum;
}
document.addEventListener('input', (ev) => { if (ev.target instanceof Element && ev.target.id === 'dx-mbusca') filtrarMenu(ev.target.value); });
document.addEventListener('keydown', (ev) => {
  if (!(ev.target instanceof Element) || ev.target.id !== 'dx-mbusca') return;
  if (ev.key === 'Escape') { ev.target.value = ''; filtrarMenu(''); }
  if (ev.key === 'Enter') { const a = document.querySelector('#menu .dx-mi:not([hidden])'); if (a) { ev.preventDefault(); ev.target.value = ''; filtrarMenu(''); ir(a.getAttribute('href')); } }
});
function acenderMenu(rotaDoItem) {
  for (const a of document.querySelectorAll('#menu .dx-mi')) {
    const on = a.dataset.m === rotaDoItem;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

/* selos do menu */
let selos = {}, vezDosSelos = 0, relogioDosSelos = 0, selosEm = 0;
function pintarSelos() {
  for (const s of document.querySelectorAll('#menu [data-selo]')) {
    const n = Math.floor(Number(selos && selos[s.dataset.selo]) || 0);
    s.hidden = n <= 0;
    s.textContent = n > 99 ? '99+' : n > 0 ? String(n) : '';
    if (n > 0) s.setAttribute('aria-label', `${n} pendente${n === 1 ? '' : 's'}`); else s.removeAttribute('aria-label');
  }
}
async function atualizarSelos() {
  if (!eu) return;
  const minha = ++vezDosSelos;
  let d;
  try { d = await pedir('/api/selos'); }
  catch (e) { return; }                  // selo é conforto: sem ele o menu segue igual, e a próxima volta tenta de novo
  if (minha !== vezDosSelos || !d || typeof d !== 'object') return;
  selos = d; selosEm = Date.now();
  pintarSelos();
}
// vários POST seguidos (uma ação que grava em três lugares) viram uma atualização só
function agendarSelos() { clearTimeout(relogioDosSelos); relogioDosSelos = setTimeout(atualizarSelos, 400); }
setInterval(() => { if (eu && document.visibilityState === 'visible') atualizarSelos(); }, 90000);
document.addEventListener('visibilitychange', () => { if (eu && document.visibilityState === 'visible' && Date.now() - selosEm > 90000) atualizarSelos(); });

/* ───────────── 15. Modo de exibição (exemplo, persona, "ver como") ───────────── */

// O modo que estava ligado e não abriu na entrada: o servidor recusou e a casca entrou sem ele (buscarEu). Quem estava no exemplo
// agora está nos dados reais e tem de saber: aviso na entrada e faixa até a pessoa escolher (tentar de novo, continuar ou trocar de modo).
let modoQueCaiu = null;                  // { demo, persona, como, motivo }
function textosDaQueda(q) {
  return q.demo
    ? [eu.podeDemo ? 'Os dados de exemplo não abriram agora' : 'Os dados de exemplo foram retirados', `você está nos dados reais do Bitrix24 e o que fizer aqui vale de verdade. Motivo: ${q.motivo}`]
    : ['O "ver como" não abriu agora', `você está no seu próprio perfil (${eu.perfilNome || eu.perfil}). Motivo: ${q.motivo}`];
}

function desenharFaixas() {
  const faixa = document.getElementById('dx-faixa'), barraVazio = document.getElementById('dx-barra');
  if (faixa) {
    let h = null;
    const quem = eu.persona ? H`<span> · vendo como <b>${eu.nome}</b>${outroPerfil(eu.nome, eu.perfilNome) ? H` · ${eu.perfilNome}` : ''}</span>` : eu.como ? H`<span> · vendo como <b>${eu.perfilNome || eu.perfil}</b></span>` : '';
    if (eu.demo) {
      h = H`<span class="dx-faixa-t"><strong>DADOS DE EXEMPLO — nada aqui é real nem é gravado no Bitrix24</strong>${quem}</span><span class="dx-faixa-a">${botao({ rotulo: 'Restaurar exemplo', acao: 'dx.demo.restaurar', pequeno: true })}${eu.como && !eu.persona ? botao({ rotulo: 'Voltar ao meu perfil', acao: 'dx.como.sair', pequeno: true }) : ''}${botao({ rotulo: 'Sair do exemplo', acao: 'dx.demo.sair', pequeno: true, tipo: 'escuro' })}</span>`;
    } else if (eu.como) {
      h = H`<span class="dx-faixa-t"><strong>VENDO COMO ${String(eu.perfilNome || eu.perfil).toUpperCase()}</strong><span> — os dados são reais; o menu e as permissões são os desse perfil</span></span><span class="dx-faixa-a">${botao({ rotulo: 'Voltar ao meu perfil', acao: 'dx.como.sair', pequeno: true, tipo: 'escuro' })}</span>`;
    } else if (modoQueCaiu) {
      const q = modoQueCaiu, [titulo, resto] = textosDaQueda(q);
      h = H`<span class="dx-faixa-t"><strong>${titulo.toUpperCase()}</strong><span> — ${resto}</span></span><span class="dx-faixa-a">${!q.demo || eu.podeDemo ? botao({ rotulo: 'Tentar de novo', acao: 'dx.modo.repetir', pequeno: true }) : ''}${botao({ rotulo: q.demo ? 'Continuar nos dados reais' : 'Continuar no meu perfil', acao: 'dx.modo.dispensar', pequeno: true, tipo: 'escuro' })}</span>`;
    }
    montar(faixa, h);
    faixa.hidden = !h;
    faixa.className = eu.demo ? 'demo' : eu.como ? 'como' : modoQueCaiu ? 'queda' : '';
  }
  if (barraVazio) {
    const mostra = !!(eu.vazio && eu.podeDemo && !eu.demo);
    montar(barraVazio, mostra ? H`${icone('info')}<span>Seu Bitrix24 ainda não tem casos. Para ver as telas preenchidas como no documento, ligue os dados de exemplo.</span>${botao({ rotulo: 'Ver com dados de exemplo', acao: 'dx.demo.ligar', pequeno: true, tipo: 'primario' })}` : null);
    barraVazio.hidden = !mostra;
  }
}
function congelar(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.keys(o)) congelar(o[k]); }
  return o;
}
function definirEu(d) {
  euBase = { perfil: d.perfil, niveis: d.niveis };
  if (d.telas && Object.keys(d.telas).length) {
    const daqui = () => (rotaAtual && personalizada(rotaAtual.menu)) || euBase;
    Object.defineProperties(d, { perfil: { get: () => daqui().perfil, enumerable: true }, niveis: { get: () => daqui().niveis, enumerable: true } });
  }
  eu = congelar(d);
  // o servidor só aceita esses modos da diretoria: se ele não aplicou, a chave guardada não vale nada e sai
  if (!eu.demo) { sessao.guardar(K.demo, ''); sessao.guardar(K.persona, ''); } else if (!eu.persona) sessao.guardar(K.persona, '');
  if (!eu.como) sessao.guardar(K.como, '');
}
async function recarregarTudo() {
  const d = await pedir('/api/eu');
  if (!d || !d.perfil) throw erroDe('Esse perfil não tem acesso ao CRM.', 403);
  definirEu(d);
  desenharMenu();
  desenharFaixas();
  atualizarSelos();
  const r = lerHash(location.hash);
  try { await garantirTela(r.nome); } catch (e) { /* navegar() mostra o erro com "Tentar de novo" */ }
  const item = itemDoMenu(menuDaRota(r.nome, telas[r.nome]));
  if (item && !ve(item)) history.replaceState(null, '', inicio());     // a tela aberta não existe para o novo perfil
  await navegar();
}
async function mudarModo(m) {
  const antes = [sessao.ler(K.demo), sessao.ler(K.persona), sessao.ler(K.como)], queda = modoQueCaiu;
  modoQueCaiu = null;                    // a pessoa escolheu o modo: o aviso da entrada cumpriu o papel (se a troca falhar, ele volta)
  if (tem(m, 'demo')) { sessao.guardar(K.demo, m.demo ? '1' : ''); if (!m.demo) sessao.guardar(K.persona, ''); }
  if (tem(m, 'persona')) { sessao.guardar(K.persona, m.persona || ''); if (m.persona) sessao.guardar(K.como, ''); }
  if (tem(m, 'como')) { sessao.guardar(K.como, m.como || ''); if (m.como) sessao.guardar(K.persona, ''); }
  try { await recarregarTudo(); }
  catch (e) {
    sessao.guardar(K.demo, antes[0]); sessao.guardar(K.persona, antes[1]); sessao.guardar(K.como, antes[2]);
    modoQueCaiu = queda;
    desenharMenu();
    throw e;
  }
}
function lerModoDoEndereco() {
  let u;
  try { u = new URL(location.href); } catch (e) { return; }
  const p = u.searchParams;
  if (!p.has('demo') && !p.has('persona') && !p.has('como')) return;
  if (p.has('demo')) { const liga = p.get('demo') === '1'; sessao.guardar(K.demo, liga ? '1' : ''); if (!liga) sessao.guardar(K.persona, ''); }
  if (p.has('persona')) { const v = p.get('persona'); sessao.guardar(K.persona, /^[\w.-]{1,40}$/.test(v) ? v : ''); }
  if (p.has('como')) { const v = p.get('como'); sessao.guardar(K.como, /^[a-z_]{1,30}$/.test(v) ? v : ''); }
  p.delete('demo'); p.delete('persona'); p.delete('como');
  const q = p.toString();
  history.replaceState(null, '', u.pathname + (q ? '?' + q : '') + u.hash);
}

registrar(acoes, 'acao', 'dx.menu', alternarMenu, true);
registrar(acoes, 'acao', 'dx.recarregar', () => recarregar(), true);
registrar(acoes, 'acao', 'dx.partida', () => partida(), true);
registrar(acoes, 'acao', 'dx.modo.demo', (d) => mudarModo({ demo: !!d.marcado }), true);
registrar(acoes, 'acao', 'dx.modo.persona', (d) => mudarModo({ persona: d.valor }), true);
registrar(acoes, 'acao', 'dx.modo.como', (d) => mudarModo({ como: d.valor }), true);
registrar(acoes, 'acao', 'dx.demo.ligar', () => mudarModo({ demo: true }), true);
registrar(acoes, 'acao', 'dx.demo.sair', () => mudarModo({ demo: false }), true);
registrar(acoes, 'acao', 'dx.como.sair', () => mudarModo({ como: '' }), true);
registrar(acoes, 'acao', 'dx.modo.repetir', () => { const q = modoQueCaiu; return q ? mudarModo({ demo: q.demo, persona: q.persona, como: q.como }) : undefined; }, true);
registrar(acoes, 'acao', 'dx.modo.dispensar', () => { modoQueCaiu = null; desenharFaixas(); }, true);
registrar(acoes, 'acao', 'dx.demo.restaurar', async () => { await pedir('/api/demo/restaurar', { corpo: {} }); await recarregarTudo(); aviso('Dados de exemplo restaurados.'); }, true);

/* ───────────── 16. Roteador ───────────── */

const telas = Object.create(null);
let vezDaNavegacao = 0;

// Telas sob demanda. O servidor põe no <script> do base.js a lista "rota:arquivo" (data-telas): a casca baixa só o arquivo
// da tela aberta, os outros quando a pessoa vai a eles (e, com a primeira tela pronta, eles descem para o cache do navegador
// sem rodar). Sem a lista (casca antiga, roteiro de teste com <script> das telas), tudo chega por <script> como antes.
const ARQUIVOS = (() => {
  const s = document.currentScript, lista = s && s.getAttribute('data-telas');
  if (!lista) return null;
  const m = Object.create(null);
  for (const par of lista.trim().split(/\s+/)) {
    const i = par.indexOf(':'), nome = par.slice(0, i), arq = par.slice(i + 1);
    if (/^[a-z][a-z0-9-]*$/.test(nome) && /^\/telas\/[a-z0-9_-]+\.js(\?v=[0-9a-f]+)?$/.test(arq)) m[nome] = arq;
  }
  return m;
})();
const baixando = Object.create(null);    // arquivo → Promise do <script> dele
function carregarArquivo(arq) {
  if (!baixando[arq]) {
    baixando[arq] = new Promise((ok, falha) => {
      const el = document.createElement('script');
      el.src = arq;
      el.setAttribute('data-dx-sob-demanda', '');
      el.onload = () => ok();
      el.onerror = () => { delete baixando[arq]; el.remove(); falha(erroDe('Esta tela não carregou. Confira a sua conexão e tente de novo.', 0)); };
      document.body.appendChild(el);
    });
  }
  return baixando[arq];
}
const existe = (nome) => !!(telas[nome] || (ARQUIVOS && ARQUIVOS[nome]));
// A tela registrada (baixa o arquivo dela, se ainda não veio). Rota que não existe → undefined.
async function garantirTela(nome) {
  if (!telas[nome] && ARQUIVOS && ARQUIVOS[nome]) await carregarArquivo(ARQUIVOS[nome]);
  return telas[nome];
}
const faltamArquivos = () => !!ARQUIVOS && Object.keys(ARQUIVOS).some((n) => !telas[n]);
function carregarTodas() {
  if (!ARQUIVOS) return Promise.resolve();
  return Promise.all(Array.from(new Set(Object.values(ARQUIVOS))).map((a) => carregarArquivo(a).catch(() => {})));
}
// Com a primeira tela pronta e a rede livre, os outros arquivos descem para o cache (rel=prefetch: baixa sem rodar).
let prebuscou = false;
function prebuscar() {
  if (prebuscou || !ARQUIVOS) return;
  prebuscou = true;
  const ja = new Set(Object.keys(baixando));
  for (const arq of new Set(Object.values(ARQUIVOS))) {
    if (ja.has(arq) || jaPedidos.has(arq)) continue;
    const l = document.createElement('link');
    l.rel = 'prefetch'; l.href = arq; l.as = 'script';
    document.head.appendChild(l);
  }
}
// Espera a rede assentar (a primeira tela já pediu o que precisava): no 4G lento, baixar as outras telas logo junto
// atrasaria o próximo pedido da pessoa. Antes disso, passar o ponteiro (ou o foco) num link já busca o arquivo daquela tela.
function agendarPrebusca() {
  if (prebuscou || !ARQUIVOS) return;
  const vai = () => setTimeout(prebuscar, 5000);
  if (typeof requestIdleCallback === 'function') requestIdleCallback(vai, { timeout: 4000 }); else vai();
}
const jaPedidos = new Set();
function prebuscarDoLink(ev) {
  if (!ARQUIVOS || prebuscou) return;
  const a = ev.target instanceof Element ? ev.target.closest('a[href^="#"]') : null;
  if (!a) return;
  const nome = lerHash(a.getAttribute('href')).nome, arq = ARQUIVOS[nome];
  if (!arq || telas[nome] || baixando[arq] || jaPedidos.has(arq)) return;
  jaPedidos.add(arq);
  const l = document.createElement('link');
  l.rel = 'prefetch'; l.href = arq; l.as = 'script';
  document.head.appendChild(l);
}
document.addEventListener('pointerover', prebuscarDoLink, { passive: true });
document.addEventListener('focusin', prebuscarDoLink);
let rotaAtual = null;                    // { nome, args, q, menu }

function decodificar(t) { try { return decodeURIComponent(t); } catch (e) { return t; } }
function lerHash(hash) {
  let s = String(hash || '').replace(/^#\/*/, ''), consulta = '';
  const i = s.indexOf('?');
  if (i >= 0) { consulta = s.slice(i + 1); s = s.slice(0, i); }
  const partes = s.split('/').map(decodificar);
  while (partes.length > 1 && partes[partes.length - 1] === '') partes.pop();
  const q = {};
  for (const [k, v] of new URLSearchParams(consulta)) if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype') q[k] = v;
  return { nome: partes[0] || '', args: partes.slice(1), q };
}
function rota(nome, ...args) {
  let q = null;
  const ultimo = args[args.length - 1];
  if (ultimo && typeof ultimo === 'object' && !Array.isArray(ultimo)) q = args.pop();
  while (args.length && (args[args.length - 1] == null || args[args.length - 1] === '')) args.pop();
  let s = '#' + encodeURIComponent(String(nome == null ? '' : nome).replace(/^#/, ''));
  for (const a of args) s += '/' + encodeURIComponent(a == null ? '' : String(a));
  if (q) {
    const p = new URLSearchParams();
    for (const k of Object.keys(q)) if (q[k] != null && q[k] !== '' && q[k] !== false) p.set(k, String(q[k]));
    const t = p.toString();
    if (t) s += '?' + t;
  }
  return s;
}
function tela(nome, def) {
  if (typeof nome !== 'string' || !/^[a-z][a-z0-9-]*$/.test(nome)) throw new Error('DX.tela: o nome é a rota, em minúsculas (ex.: "prazos").');
  if (!def || typeof def.abrir !== 'function') throw new Error(`DX.tela("${nome}"): faltou a função abrir.`);
  if (telas[nome]) throw new Error(`DX.tela: "${nome}" já foi registrada.`);
  telas[nome] = { titulo: def.titulo == null ? '' : String(def.titulo), menu: def.menu ? String(def.menu) : nome, abrir: def.abrir };
}
function inicio() {
  const ini = eu && typeof eu.inicio === 'string' ? eu.inicio : '';
  const haTelas = MENU.some((g) => g.itens.some((it) => existe(it.rota)));
  const entregue = (nome) => !haTelas || existe(nome);
  if (/^#[a-z]/.test(ini) && entregue(ini.slice(1).split(/[/?]/)[0])) return ini;
  for (const g of MENU) for (const it of g.itens) if (ve(it) && entregue(it.rota)) return rota(it.rota);
  if (/^#[a-z]/.test(ini)) return ini;
  for (const g of MENU) for (const it of g.itens) if (ve(it)) return rota(it.rota);
  return '#simulacao';
}
function ir(destino, op) {
  let h = String(destino == null ? '' : destino);
  if (h && h[0] !== '#') h = '#' + h;
  if (h.length < 2) h = inicio();
  if (op && op.trocar) { history.replaceState(null, '', h); return navegar(); }
  if (decodificar(location.hash) === decodificar(h)) return navegar();
  location.hash = h;                     // o hashchange chama navegar()
  return undefined;
}
const recarregar = () => navegar({ manter: true });
const pronto = (sim) => { document.body.dataset.pronto = sim ? '1' : '0'; };

function indisponivel(nome, porPerfil) {
  return cartao({
    titulo: 'Esta tela não está disponível',
    corpo: H`<p>${porPerfil ? 'O seu perfil não tem acesso a' : 'Não existe tela no endereço'} <b>#${nome}</b>${porPerfil ? '. Se precisar dela, fale com a diretoria.' : '. Confira o endereço ou volte ao início.'}</p>${fila(botao({ rotulo: 'Ir para o início', href: inicio(), tipo: 'primario' }))}`,
  });
}
// Item que está no menu de quem entrou, mas cuja tela ainda não veio nesta versão (entrega em etapas).
function emConstrucao(item) {
  const prontas = MENU.flatMap((g) => g.itens).filter((it) => existe(it.rota) && ve(it));
  return cartao({
    titulo: 'Tela em construção',
    corpo: H`<p><b>${item.rotulo}</b> faz parte do CRM DEXSATA e entra em uma próxima atualização.</p>${prontas.length ? H`<p class="dx-sub">Já estão prontas: ${prontas.map((it, i) => H`${i ? ' · ' : ''}<a href="${rota(it.rota)}">${it.rotulo}</a>`)}.</p>` : ''}${fila(botao({ rotulo: 'Ir para o início', href: inicio(), tipo: 'primario' }))}`,
  });
}
// Depois de refazer a tela o elemento que tinha o foco já é outro: procura o equivalente pelo id, pelo nome do campo ou pela ação.
function marcaDoFoco(main) {
  const a = document.activeElement;
  if (!a || a === document.body || !main.contains(a) || a === main) return null;
  return { id: a.id, nome: a.getAttribute('name'), form: a.form ? a.form.dataset.f : '', acao: a.dataset ? a.dataset.a : '', ident: a.dataset ? a.dataset.id : '' };
}
function devolverFoco(main, m) {
  if (!m) return;
  const candidatos = Array.from(main.querySelectorAll('a[href],button,input,select,textarea,[tabindex]'));
  const alvo = (m.id && candidatos.find((e) => e.id === m.id))
    || (m.nome && candidatos.find((e) => e.getAttribute('name') === m.nome && (e.form ? e.form.dataset.f : '') === m.form))
    || (m.acao && candidatos.find((e) => e.dataset.a === m.acao && (e.dataset.id || '') === (m.ident || '')));
  (alvo || main).focus({ preventScroll: true });
}

async function navegar(op) {
  if (!eu) return;
  const manter = !!(op && op.manter);
  let r = lerHash(location.hash);
  if (!r.nome) { history.replaceState(null, '', inicio()); r = lerHash(location.hash); }
  const minha = ++vezDaNavegacao;
  const main = document.getElementById('tela');
  if (!main) return;
  if (!telas[r.nome] && ARQUIVOS && ARQUIVOS[r.nome]) {
    // o arquivo da tela ainda não veio: baixa (o menu e o acesso dependem do que a tela registra)
    pronto(false);
    if (!manter) { fecharModais(); montar(main, esqueletoDeTela()); main.scrollTop = 0; }
    let falhou = null;
    try { await garantirTela(r.nome); } catch (e) { falhou = e; }
    if (minha !== vezDaNavegacao) return;
    if (falhou || !telas[r.nome]) {
      rotaAtual = { nome: r.nome, args: r.args, q: r.q, menu: menuDaRota(r.nome, null) };
      acenderMenu(rotaAtual.menu);
      document.title = 'CRM DEXSATA';
      main.classList.remove('dx-recarregando');
      main.removeAttribute('aria-busy');
      montar(main, erro(falhou ? mensagemDe(falhou) : 'Esta tela não carregou. Recarregue a página.', { titulo: 'Não foi possível abrir esta tela' }));
      pronto(true);
      return;
    }
  }
  const t = telas[r.nome];
  rotaAtual = { nome: r.nome, args: r.args, q: r.q, menu: menuDaRota(r.nome, t) };
  if (!manter) fecharModais();
  fecharDica();
  acenderMenu(rotaAtual.menu);
  pronto(false);
  const item = itemDoMenu(rotaAtual.menu);
  if (!t || (item && !ve(item))) {
    document.title = 'CRM DEXSATA';
    main.classList.remove('dx-recarregando');
    montar(main, !t && item && ve(item) ? emConstrucao(item) : indisponivel(r.nome, !!t));
    main.scrollTop = 0;
    pronto(true);
    agendarPrebusca();
    return;
  }
  document.title = t.titulo || 'CRM DEXSATA';
  const rolagem = main.scrollTop;
  const focoNaTela = !document.activeElement || document.activeElement === document.body || main.contains(document.activeElement);
  if (manter) { main.classList.add('dx-recarregando'); main.setAttribute('aria-busy', 'true'); }
  else { montar(main, esqueletoDeTela()); main.scrollTop = 0; }
  let h, falha = null;
  try { h = await t.abrir({ args: r.args.slice(), q: Object.assign({}, r.q) }); } catch (e) { falha = e; }
  if (minha !== vezDaNavegacao) return;                              // outra navegação começou no meio: este resultado é velho
  // o foco de agora (não o do começo): o modal que fechou no meio devolveu o foco ao botão que o abriu, e é ele que se procura
  const foco = manter ? marcaDoFoco(main) : null;
  main.classList.remove('dx-recarregando');
  main.removeAttribute('aria-busy');
  try {
    if (falha) throw falha;
    const minhaTela = personalizada(rotaAtual.menu);                 // acesso só de consulta: o servidor recusa gravar, e a tela avisa
    if (h != null) montar(main, minhaTela && minhaTela.soVer && rotaAtual.menu !== 'simulacao' ? H`${nota('Nesta tela o seu acesso é só de consulta: dá para ver e baixar, mas não para mudar.')}${h}` : h);
    else if (main.querySelector('[data-dx-esqueleto]')) montar(main, null);
  } catch (e) {
    if (ehDefeito(e)) console.error(e);
    montar(main, erro(ehDefeito(e) ? 'Algo deu errado ao montar esta tela: ' + mensagemDe(e) : mensagemDe(e), { titulo: 'Não foi possível abrir esta tela' }));
  }
  if (manter) {
    main.scrollTop = rolagem;
    devolverFoco(main, foco);
    // o elemento que tinha o foco saiu com o desenho novo e não há equivalente: o foco fica na área da tela, não no body
    if (!modais.length && (!document.activeElement || document.activeElement === document.body)) main.focus({ preventScroll: true });
  }
  else if (focoNaTela) main.focus({ preventScroll: true });
  pronto(true);
  agendarPrebusca();
}
// O endereço de antes da última troca de endereço (sem o "#"), para a tela saber de onde a pessoa veio (DX.anterior()).
let enderecoAnterior = '';
window.addEventListener('hashchange', (ev) => {
  const i = String(ev.oldURL || '').indexOf('#');
  enderecoAnterior = i >= 0 ? decodificar(String(ev.oldURL).slice(i + 1)) : '';
  navegar();
});

/* ───────────── 17. Partida ───────────── */

function telaCheia(titulo, mensagem, orientacao) {
  const r = raizDoApp();
  eu = null;
  document.title = 'CRM DEXSATA';
  montar(r, H`<div class="dx-cheia"><div class="dx-cheia-cx" role="alert"><div class="dx-marca">${LOGO}<span class="dx-marca-t"><b>DEXSATA</b><small>CRM INTERNO</small></span></div><h1>${titulo}</h1><p>${mensagem}</p>${orientacao ? H`<p class="dx-mt">${orientacao}</p>` : ''}${botao({ rotulo: 'Tentar de novo', acao: 'dx.partida', icone: 'atualizar' })}</div></div>`);
  pronto(true);
}
async function buscarEu() {
  try { return await pedir('/api/eu'); }
  catch (e) {
    // Uma chave de modo velha (persona que não existe mais, por exemplo) não pode trancar ninguém do lado de fora:
    // se o servidor respondeu com erro, tenta de novo sem modo nenhum. Se nem assim, o defeito é outro e as chaves voltam.
    const antes = [sessao.ler(K.demo), sessao.ler(K.persona), sessao.ler(K.como)];
    if (!e.status || !antes.some(Boolean)) throw e;
    sessao.guardar(K.demo, ''); sessao.guardar(K.persona, ''); sessao.guardar(K.como, '');
    let d;
    try { d = await pedir('/api/eu'); }
    catch (e2) {
      sessao.guardar(K.demo, antes[0]); sessao.guardar(K.persona, antes[1]); sessao.guardar(K.como, antes[2]);
      throw e2;
    }
    // Entrou, mas sem o modo que estava ligado (quem estava no exemplo caiu nos dados reais): a partida avisa, com o motivo do servidor.
    // O modo só vale para a diretoria de verdade; para os demais a chave guardada nunca teve efeito e não há o que avisar.
    const demo = antes[0] === '1';
    if ((demo || antes[2]) && d && d.perfilReal === 'diretor') modoQueCaiu = { demo, persona: demo ? antes[1] : '', como: antes[2], motivo: mensagemDe(e) };
    return d;
  }
}
let modoLido = false;
// Primeira abertura: /api/eu e o arquivo da tela do endereço saem assim que o base.js roda, junto com o resto da página.
let euAdiantado = null;
function adiantar() {
  // adiantar é só ganho de tempo: se algo aqui falhar, a partida faz tudo do jeito de sempre
  try {
    modoLido = true;
    lerModoDoEndereco();
    modoQueCaiu = null;
    euAdiantado = buscarEu();
    euAdiantado.catch(() => {});         // quem trata é a partida
    const nome = lerHash(location.hash).nome;
    if (ARQUIVOS && ARQUIVOS[nome]) carregarArquivo(ARQUIVOS[nome]).catch(() => {});
  } catch {
    if (!euAdiantado) { modoLido = false; modoQueCaiu = null; }
  }
}
async function partida() {
  pronto(false);
  const adiantado = euAdiantado;
  euAdiantado = null;
  if (!adiantado) modoQueCaiu = null;
  if (!modoLido) { modoLido = true; lerModoDoEndereco(); }
  let r = raizDoApp();
  if (!r) { r = document.createElement('div'); r.id = 'dx-raiz'; document.body.prepend(r); }
  montar(r, H`<p class="dx-partida" role="status">Carregando o CRM DEXSATA…</p>`);
  let d;
  try { d = await (adiantado || buscarEu()); }
  catch (e) {
    // O servidor já diz o motivo (sem identidade, sem perfil, bloqueado, visitante); a linha de baixo só diz como voltar.
    if (e.status === 401) return telaCheia('Sem acesso', mensagemDe(e), 'Se você já está no Bitrix24, feche o CRM e abra de novo pelo menu.');
    if (e.status === 403) return telaCheia('Sem acesso', mensagemDe(e), 'Depois que a diretoria liberar o acesso (em "Perfis e permissões"), clique em "Tentar de novo".');
    return telaCheia('Não foi possível abrir o CRM', mensagemDe(e), 'Confira a sua conexão e tente de novo.');
  }
  if (!d || !d.perfil) return telaCheia('Sem acesso', 'Seu usuário ainda não tem perfil no CRM DEXSATA.', 'Peça à diretoria para liberar o seu perfil em "Perfis e permissões". Depois, clique em "Tentar de novo".');
  definirEu(d);
  montar(r, H`<div id="dx-faixa" role="status" hidden></div><div id="dx-app"><nav id="menu" aria-label="Menu principal"></nav><div id="dx-veu" aria-hidden="true"></div><div id="dx-lado"><div id="dx-barra" role="status" hidden></div><main id="tela" tabindex="-1"></main></div></div>`);
  desenharMenu();
  desenharFaixas();
  if (modoQueCaiu) aviso(textosDaQueda(modoQueCaiu).join(': '), true);
  // os selos esperam a primeira tela: no Bitrix24 lento, o pedido da tela vai na frente
  try { await navegar(); } finally { atualizarSelos(); }
}

window.addEventListener('error', (ev) => {
  const alvo = ev.target;
  if (alvo && alvo !== window && alvo.tagName) {                    // um arquivo do CRM não carregou
    if (alvo.hasAttribute('data-dx-sob-demanda') || (alvo.tagName === 'LINK' && alvo.rel === 'prefetch')) return;   // a casca já trata (cartão com "Tentar de novo")
    if (alvo.tagName === 'SCRIPT' || alvo.tagName === 'LINK') aviso('Uma parte do CRM não carregou. Recarregue a página; se continuar, avise o suporte.', true);
    return;
  }
  if (/ResizeObserver loop/.test(ev.message || '')) return;         // aviso inofensivo do navegador
  aviso('Algo deu errado: ' + (ev.message || 'erro inesperado') + '.', true);
}, true);
window.addEventListener('unhandledrejection', (ev) => {
  const e = ev.reason;
  aviso(e && e.dx ? mensagemDe(e) : 'Algo deu errado: ' + mensagemDe(e), true);
});

function aoCarregar() {
  for (const a of avisosPendentes.splice(0)) aviso(a[0], a[1]);
  partida();
}
if (document.readyState === 'loading') { adiantar(); document.addEventListener('DOMContentLoaded', aoCarregar); } else aoCarregar();

/* ───────────── 18. O objeto DX ───────────── */

const NIVEIS_QUE_EDITAM = ['total', 'editar', 'proprios'];
const DX = {
  get eu() { return eu; },
  pode(modulo, acaoPedida) {
    const n = (eu && eu.niveis && eu.niveis[modulo]) || '';
    if (!n) return false;
    return !acaoPedida || acaoPedida === 'ver' ? true : acaoPedida === 'editar' ? NIVEIS_QUE_EDITAM.includes(n) : n === 'total';
  },
  nivel: (modulo) => (eu && eu.niveis && eu.niveis[modulo]) || '',
  // o perfil que vale numa tela (o da pessoa, ou o que a diretoria escolheu para ela)
  perfilEm: (rotaDoItem) => { const t = rotaDoItem && personalizada(rotaDoItem); return t ? t.perfil : euBase.perfil; },
  podeAbrir: (rotaDoItem) => { const it = itemDoMenu(rotaDoItem); return !!it && ve(it); },
  conexao: (nome) => !!(eu && eu.conexoes && eu.conexoes[nome] === true),
  hoje,
  api, url,
  H, cru, attrs, juntar, juntarTexto, montar, css,
  tela, rota, ir, recarregar,
  anterior: () => enderecoAnterior,
  atual: () => (rotaAtual ? { nome: rotaAtual.nome, args: rotaAtual.args.slice(), q: Object.assign({}, rotaAtual.q) } : null),
  titulo(texto) { document.title = String(texto == null ? '' : texto) || 'CRM DEXSATA'; },
  selos: atualizarSelos,
  acao, form, valores: (f) => valoresDe(typeof f === 'string' ? document.querySelector(f) : f), erroCampo,
  aviso, modal, fecharModal, fecharModais, confirmar, perguntar,
  arquivo, baixar, csv,
  fmt: Object.freeze(fmt),
  ui: Object.freeze({
    cabecalho, pilha, fila, grade, duas,
    kpi, kpis, cartao, ficha, lista, fatos, nota,
    chip, prioridade, avatar, variacao, icone,
    abas, pilulas, tabela,
    vazio, naoConectado, carregando, erro,
    linhaTempo, conversa, quadro,
    colunas, barras, rosca, barra, progresso, mini,
    campo, campos, botao,
  }),
};
window.DX = Object.freeze(DX);
})();
