'use strict';
// Gera o relatório do CRM DEXSATA em DOCX (A4, Arial) para a versão publicada v18.
// Lê do rascunho: numeros.json (contar-tudo.sh), publicacao.json (escrito depois de publicar) e triagem-itens.json.
const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ShadingType,
  AlignmentType, ImageRun, PageBreak, LevelFormat, Footer, PageNumber, BorderStyle,
} = require('docx');

const RASC = '/tmp/claude-0/s/111833730562/scratchpad';
const SAIDA = path.join(RASC, 'CRM DEXSATA - relatorio de entrega v18.docx');
const ler = (f) => JSON.parse(fs.readFileSync(path.join(RASC, f), 'utf8'));
const num = ler('numeros.json');
const pub = ler('publicacao.json');
const itens = ler('triagem-itens.json');

const LARG = 9638; // A4 (11906) menos margens de 2 cm (1134 de cada lado)
const FONTE = 'Arial';
const fmt = (n) => Number(n).toLocaleString('pt-BR');
const corta = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };

// Texto com **negrito** simples.
const runs = (texto, base = {}) => String(texto).split(/(\*\*[^*]+\*\*)/).filter(Boolean)
  .map((t) => (t.startsWith('**') ? new TextRun({ text: t.slice(2, -2), bold: true, ...base }) : new TextRun({ text: t, ...base })));
const p = (texto, o = {}) => new Paragraph({ children: runs(texto, o.run || {}), spacing: { after: o.after ?? 120 }, alignment: o.alinhar, keepNext: o.keepNext });
const marca = (texto) => new Paragraph({ children: runs(texto), numbering: { reference: 'marcas', level: 0 }, spacing: { after: 60 } });
const h1 = (t) => new Paragraph({ text: t, heading: HeadingLevel.HEADING_1 });
const h2 = (t) => new Paragraph({ text: t, heading: HeadingLevel.HEADING_2 });

const borda = { style: BorderStyle.SINGLE, size: 4, color: 'C9D1DD' };
const bordas = { top: borda, bottom: borda, left: borda, right: borda };
function tabela(cab, linhas, larguras) {
  const soma = larguras.reduce((a, b) => a + b, 0);
  if (soma !== LARG) throw new Error(`tabela com largura ${soma}, esperado ${LARG}: ${cab.join(' | ')}`);
  const celula = (txt, i, topo) => new TableCell({
    width: { size: larguras[i], type: WidthType.DXA },
    borders: bordas,
    shading: topo ? { type: ShadingType.CLEAR, color: 'auto', fill: 'DCE3EE' } : undefined,
    margins: { top: 60, bottom: 60, left: 90, right: 90 },
    children: String(txt).split('\n').map((linha) => new Paragraph({ children: runs(linha, { size: 18, bold: topo || undefined }), spacing: { after: 40 } })),
  });
  return new Table({
    width: { size: soma, type: WidthType.DXA },
    columnWidths: larguras,
    rows: [
      new TableRow({ tableHeader: true, children: cab.map((c, i) => celula(c, i, true)) }),
      ...linhas.map((l) => new TableRow({ cantSplit: true, children: l.map((c, i) => celula(c, i, false)) })),
    ],
  });
}
const espaco = () => new Paragraph({ text: '', spacing: { after: 80 } });

function imagem(arquivo, legenda) {
  const buf = fs.readFileSync(arquivo);
  // Tamanho do JPEG lido do cabeçalho SOF.
  let w = 0, h = 0;
  for (let i = 2; i < buf.length;) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1], len = buf.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = buf.readUInt16BE(i + 5); w = buf.readUInt16BE(i + 7); break; }
    i += 2 + len;
  }
  if (!w || !h) throw new Error('JPEG sem tamanho: ' + arquivo);
  let largura = 640, altura = Math.round(largura * h / w);
  const MAX = 860;
  if (altura > MAX) { largura = Math.round(largura * MAX / altura); altura = MAX; }
  return [
    new Paragraph({ children: [new ImageRun({ type: 'jpg', data: buf, transformation: { width: largura, height: altura }, altText: { title: legenda, description: legenda, name: path.basename(arquivo) } })], alignment: AlignmentType.CENTER, spacing: { after: 60 }, keepNext: true }),
    new Paragraph({ children: runs(legenda, { size: 18, italics: true, color: '4A5568' }), alignment: AlignmentType.CENTER, spacing: { after: 200 } }),
  ];
}

// ---------- conteúdo ----------
const TELAS = [
  ['11', 'Meus prazos\n#prazos', 'Advogado(a); coordenação técnica e diretoria veem todos; o comercial vê só os de casos trabalhistas', 'Prazos do dia e da semana, pastas novas para conferir (a conferência fica registrada no histórico) e aceitar, revisões, diligências, calculadora de prazos, checklist de protocolo, delegar, anotações', 'Minuta com IA; agenda Google/Outlook; "Falar com o cliente" abre o WhatsApp Web (wa.me) e a conversa não fica no CRM'],
  ['12', 'Prazo aberto e jurisprudências\n#prazo/<id> e #acervo', 'Advogado(a)', 'Abas de resumo, fase, histórico, documentos (baixar um a um ou num pacote .zip de até 120 arquivos e 60 MB), modelos de peça, jurisprudências do acervo; item "Jurisprudências e modelos" no menu', 'IA de minuta; preencher o Word do modelo sozinho; conversas da IA só no modo de exemplo'],
  ['13', 'Pasta do cliente\n#pastas e #pasta/<id>', 'Advogado(a) (só as dele); coordenação', 'Pasta única por CPF: prazos, documentos, histórico, processo, chamados da parceira, anotações; distribuir e precificar (coordenação)', 'Conversa da IA Caroline (WhatsApp); movimentações automáticas dos tribunais'],
  ['14', 'Publicações e distribuição\n#publicacoes', 'Coordenação técnica; diretoria', 'Precificar pedidos, validar peças, parados há [N] dias, caixa de publicações com sugestão por regra, distribuição, tempo por complexidade, consultas', 'Captura automática dos diários oficiais (as publicações entram no funil Publicações à mão)'],
  ['15', 'Anuências, documentos e cobranças\n#anuencias', 'Coordenação administrativa; diretoria', 'Providências ("Hoje" reúne as vencidas, as de hoje e as dos próximos 2 dias úteis), anuência SIM/NÃO com registro de como o cliente respondeu, avisar a parceira, chamados, cobrar o comercial', 'Envio por WhatsApp: a tela mostra o texto pronto, o link wa.me e "Marquei como enviada"'],
  ['16', 'Cadastro manual de cliente\n#cadastro', 'Coordenação; comercial (só Trabalhista)', 'Cadastro com tese, origem, CPF/CNPJ, WhatsApp, e-mail, anuência LGPD obrigatória e os próximos passos de cada tese', 'Não cria a pasta do cliente no Drive (decisão em aberto)'],
  ['17', 'Funil trabalhista\n#funil', 'Comercial; coordenação; advogada (só os dela)', 'Quadro com as seis colunas, ações de cada etapa, fase dos processos, desqualificados com motivo', 'Assinatura eletrônica (datas registradas à mão); qualificação pela IA Fernanda'],
  ['18', 'Agenda de follow-up\n#followup', 'Comercial', 'Agenda com concluir, adiar e cancelar; novo follow-up; documentos pedidos ao cliente; regras automáticas', 'Regras automáticas só agem com o parâmetro "auto_followups" ligado (no real nasce desligado)'],
  ['19', 'Pasta trabalhista\n#trabalhista/<id>', 'Advogada trabalhista (só as dela); comercial', 'Devolver ao comercial, conferir e iniciar o prazo de protocolo, seções da pasta (contrato, reunião, documentos, prazos, acordo)', 'Qualificação da IA Fernanda; reunião por vídeo e agenda'],
  ['20', 'Acordos, repasses e remuneração\n#acordos', 'Financeiro; diretoria; advogada e comercial (só os deles)', 'Parcelas, recebimento, repasse ao cliente com comprovante, remuneração da advogada e do comercial, com "Lançar a diferença" quando entra parcela depois do lançamento', 'Base e percentuais da remuneração a validar pela diretoria'],
  ['21', 'Visão executiva\n#executiva', 'Diretoria', 'Indicadores do mês, faturamento por linha (6 meses), provisão de 30 dias, parceiras, alertas comerciais, concentração da receita, produtividade, funil, tese trabalhista', 'Limite do alerta de concentração fixo em 40% (o PDF não traz o número)'],
  ['22', 'Receitas e despesas\n#dre', 'Financeiro; diretoria', 'DRE gerencial em regime de caixa, lançamentos, despesas recorrentes, tráfego pago, conta de terceiros, comparativo', 'Saldo em conta (Asaas e banco não conectados); alíquota e percentuais a definir'],
  ['23', 'Faturas e cobrança\n#faturas', 'Financeiro; diretoria; coordenação administrativa (leitura)', 'Faturas com filtros, gerar faturas do mês, nova fatura, régua de cobrança com textos prontos, atualizar situação, exportar', 'Asaas (boleto, PIX e baixa automática); e-mail e WhatsApp (envio à mão); multa e juros a definir; suspensão no Portal sem caminho pelo CRM'],
  ['24', 'IA Caroline · WhatsApp e Simulação\n#ia e #simulacao', 'Coordenação; diretoria; simulação para todos', 'Simulação didática completa dos dois cenários; pedidos aguardando anuência com envio à mão e registro da resposta (o NÃO não encerra o pedido)', 'WhatsApp: no modo real a fila de conversas fica vazia'],
  ['25', 'Perfis e permissões\n#perfis', 'Diretoria', 'Mapa de perfis, colaboradores, termos, parâmetros, automações, auditoria, conexões', 'Termos dependem do Portal gravar o aceite (TERMOSEM e TERMOSVENC); consulta de CEP e CNPJ precisa de saída HTTPS para brasilapi.com.br'],
];

const NOMES = {
  base: 'Base comum das telas (menu, perfis, modo de exemplo)', prazos: 'Meus prazos', prazo: 'Prazo aberto e acervo', pastas: 'Pastas dos clientes',
  publicacoes: 'Publicações e distribuição', anuencias: 'Anuências e documentos', cadastro: 'Cadastro manual', funil: 'Funil e agenda de follow-up',
  trabalhista: 'Pasta trabalhista', acordos: 'Acordos e repasses', executiva: 'Visão executiva', dre: 'Receitas e despesas', faturas: 'Faturas e cobrança',
  ia: 'IA Caroline e simulação', perfis: 'Perfis e permissões',
};
const ROTEIROS = Object.keys(NOMES).map((k) => {
  const r = num.navegador[k];
  if (!r) throw new Error('numeros.json sem o roteiro ' + k);
  return [NOMES[k], fmt(r.verificacoes), fmt(r.falhas)];
});
if (Object.keys(num.navegador).length !== ROTEIROS.length) throw new Error('numeros.json tem roteiros fora da lista');

const VERSOES = [
  ['v4', '13/12 04:28', 'Publicações e distribuição'], ['v5', '13/12 04:31', 'Anuências e documentos'], ['v6', '13/12 04:41', 'Pastas dos clientes, prazo aberto e acervo'],
  ['v7', '13/12 04:49', 'Meus prazos; correção do menu do comercial'], ['v8', '13/12 05:07', 'Cadastro manual; revisão das operações compartilhadas'], ['v9', '13/12 05:15', 'Funil trabalhista e agenda de follow-up'],
  ['v10', '13/12 05:18', 'Pasta trabalhista'], ['v11', '13/12 05:25', 'Acordos e repasses'], ['v12', '13/12 09:03', 'Visão executiva e Perfis e permissões (acabados)'],
  ['v13', '13/12 09:07', 'Receitas e despesas'], ['v14', '13/12 09:10', 'Faturas e cobrança: as 15 telas no ar'], ['v15', '13/12 10:50', 'Integração dos pedidos dos agentes (base, domínio, núcleo e contrato)'],
  ['v16', '14/12 03:48', 'Os 14 módulos adotam os ajudantes comuns da base, no lugar das cópias locais'],
  ['v17', '14/12 06:35', 'Revisão de segurança da base: 16 achados corrigidos'],
  [pub.versao, `14/12 ${pub.hora}`, 'Revisão de cada tela contra o PDF, verificação independente da base, contrato atualizado e fechamento das pontas'],
];

const SEGURANCA = [
  ['Comercial e casos de Indicações', 'Pelo prazo, o comercial abria caso, documentos e histórico do funil Indicações, e o painel, o selo e a agenda (.ics) dele traziam esses prazos. Agora ele não alcança caso de Indicações por nenhum caminho. O financeiro, que não tem módulo de funil, alcança os dois funis. Caso sem funil conta como Indicações.'],
  ['Administrador do Bitrix24 e a diretoria (5 achados)', 'Um administrador do Bitrix24 com outro perfil podia se dar a diretoria e até bloquear a diretoria de verdade. Agora só a diretoria de verdade dá ou tira o perfil de diretoria e bloqueia quem é ou pode ser diretoria; ninguém muda o próprio perfil; a tela de perfis diz a verdade sobre o administrador sem perfil, e bloqueá-lo cria a linha já bloqueada.'],
  ['Parceira com administrador', 'Uma linha com perfil de parceira entrava como diretoria quando a pessoa era administradora do Bitrix24. Agora recebe 403.'],
  ['Quem pode abrir o CRM dentro de outra página', 'A política de segurança aceitava o portal de qualquer empresa no Bitrix24 e qualquer app do Vibe. Agora lista só os dois endereços que abrem o CRM: dexsata.bitrix24.com.br e vibecode.bitrix24.com.'],
  ['Modo de exemplo que falha', 'Ao recarregar, se o exemplo não abria, a tela entrava nos dados reais sem avisar. Agora mostra uma faixa vermelha dizendo que o exemplo falhou.'],
  ['Percentual de honorários', 'Um texto enorme no campo travava o CRM inteiro. Agora o campo aceita no máximo 20 caracteres, e a leitura não tem mais custo que cresce ao quadrado.'],
  ['E-mail em link', 'Um "?bcc=" no e-mail cadastrado mandaria cópia oculta da cobrança para fora. Agora só vira link o e-mail que segue um padrão estrito, e a tela codifica o endereço.'],
  ['Fila do Bitrix24 (2 achados)', 'Um pedido abandonado continuava gastando a fila, e uma tela grande punha dezenas de chamadas na frente de todo mundo. Agora as leituras têm prazo (25 segundos; 110 para downloads), o pedido abandonado é cancelado, e cada pedido anda na sua vez numa raia própria. A gravação nunca é cortada no meio, e o total continua em 2 chamadas ao mesmo tempo.'],
  ['Pacote de documentos do prazo', 'Não tinha teto e baixava tudo de uma vez. Agora são no máximo 120 arquivos e 60 MB, baixados 4 de cada vez.'],
  ['Funis lidos inteiros', 'A rotina de follow-ups e a lista trabalhista liam o funil inteiro: 120 chamadas para 5 leads, e, passados 3.000 negócios, leads em aberto sumiam sem aviso. Agora a leitura é por grupo de etapas ou por janela de datas, e a tela avisa quando o teto corta.'],
  ['Arquivos do banco', 'O banco local nascia legível por qualquer conta da máquina. Agora os arquivos ficam com permissão só do dono (600), e pasta nova com 700.'],
];

const REVISAO = [
  ['Meus prazos (p. 11)', '"Cumpridos no mês" do comercial contava casos de Indicações (no exemplo, 22 em vez de 4). "Conferir pasta" agora grava a ciência no histórico, como diz o PDF. A tela não diz mais "a parceira foi avisada" quando o aviso falhou. Texto limpo pela regra comum; número do WhatsApp só com dígitos.'],
  ['Prazo aberto e acervo (p. 12)', 'Com o negócio movido à mão de funil, o comercial ainda baixava os arquivos do caso: agora o prazo é conferido pelo funil atual do negócio. O pacote .zip diz qual documento faltou e nunca sai pela metade. A tela do acervo acende o seu próprio item no menu, e não mais "Meus prazos".'],
  ['Pastas dos clientes (p. 13)', 'A conferência marca quando os dias até o protocolo ainda não foram definidos em Parâmetros; o texto da defesa que vence antes do limite ficou certo; "Resposta enviada" saiu, porque o CRM não envia nada pelo WhatsApp. Entraram 8 testes de segurança e robustez.'],
  ['Publicações (p. 14)', 'O mesmo envio feito duas vezes ao mesmo tempo criava duas publicações; agora não. A distribuição que dá certo só em parte diz o que ficou feito. "Ciente · sem prazo" é recusado quando já há prazo. A sugestão por regra não confunde mais "solicitação" e "licitação" com citação.'],
  ['Anuências (p. 15)', 'A agenda "Hoje" contava dias corridos e, na sexta-feira, sumia com o que vence na segunda. Agora "Hoje" reúne as vencidas, as de hoje e as dos próximos 2 dias úteis, testado com relógio falso numa sexta-feira (18/12) e na véspera de Natal. Data impossível é recusada; os estados vazios explicam o que faz um item aparecer; a borda vermelha das cobranças só aparece com fatura vencida.'],
  ['Cadastro (p. 16)', 'Quando o contato é criado mas o negócio falha no Bitrix24, a tela diz o que ficou gravado. O comercial não recebe mais a lista de parceiras. A ordem dos campos segue o PDF, e o roteiro de navegador não quebra mais na virada do ano.'],
  ['Funil e follow-up (p. 17 e 18)', 'Acima de 5.000 registros a rotina deixaria de ver os follow-ups que ela mesma agendou e agendaria de novo a cada 30 minutos; corrigido. Nome com mais de 120 caracteres não para mais a rotina, a falha de um caso não derruba os outros, e o lead que mudou de etapa não vira mais erro 500 quando o follow-up falha.'],
  ['Pasta trabalhista (p. 19)', 'A auditoria só é gravada depois do checklist; qualificação e reunião não gravam duas vezes no clique dobrado; cada arquivo sai com o tipo certo pela extensão (nunca como página da web); "Hoje/Amanhã" da reunião segue o horário de Brasília; "Assumir conversa" fica habilitado no exemplo, como na página.'],
  ['Acordos (p. 20)', 'A remuneração lançada no meio do mês deixava sem pagar a parcela recebida depois; agora a linha mostra o lançado e o que falta, com "Lançar a diferença". Cinco ajustes de fidelidade ao PDF, entre eles "20% do lucro dos honorários".'],
  ['Visão executiva (p. 21)', 'Os funis eram lidos inteiros e, acima de 3.000 negócios, os mais antigos sumiam sem aviso (uma fatura vencida antiga saía da inadimplência). Agora a leitura é por período e etapa, com aviso. O funil das indicações nunca passa de 100%, a parceira que volta depois de meses não aparece como "nova", e o clique duplo não abre e fecha o modal no mesmo gesto.'],
  ['Receitas e despesas (p. 22)', 'Leitura por período, sem perder lançamentos antigos; as despesas recorrentes não se repetem; a falha no meio diz quais despesas já foram criadas; a fatura só com "Recebido em" entra na DRE; as cores das notas seguem o PDF.'],
  ['Faturas (p. 23)', 'A leitura não perde faturas antigas e avisa quando corta; "Enviar lembrete" e "Lembretes de hoje" funcionam com a tabela filtrada; o campo "Parceira" só aceita empresa parceira.'],
  ['IA Caroline e simulação (p. 24)', 'A resposta NÃO tirava o pedido da lista e dizia "o pedido foi encerrado". Pelo PDF e pelo contrato, o NÃO não encerra: o pedido continua pendente e o SIM ainda vale. Agora a tela mostra isso.'],
  ['Perfis e permissões (p. 25)', 'A consulta de CNPJ e CEP mostra o formulário mesmo quando a conexão cai; os textos e o aviso do "Dar andamento" ficaram certos; a aba Termos explica que o registro de cada aceite (usuário, data, hora e IP) fica no Portal do Parceiro.'],
];

// Preenchidos depois de rodar a conferência final e o fechamento.
const CONFERENCIA = [
  'Na conferência final, a suíte inteira e os 15 roteiros rodaram também com o relógio adiantado para quatro momentos, no horário de Brasília: segunda-feira 21/12 às 10:00, sexta-feira 18/12 às 18:00, sábado 19/12 às 11:00 e sexta-feira 18/12 às 23:50. Tudo passou, sem falha. Rodadas extras na noite de 31/12, em 04/01/2027 e em sete dias de junho de 2027 acharam roteiros presos à data de hoje e uma tabela da DRE que rolava para o lado em tela estreita. Os seis pontos foram corrigidos.',
];
const FECHAMENTO = [
  '**Registro sem repetição:** quando o prazo de uma leitura passa, as telas de pastas e de prazo escrevem uma linha só no registro, como manda o contrato.',
  '**Índices no banco** para os follow-ups de cada caso, que o funil e a pasta trabalhista leem a cada abertura, e para a auditoria por alvo, lida no histórico de cada caso e na conferência de mensagem repetida.',
  '**IA para a advogada:** a fila de conversas inclui os casos de que ela é a responsável, mesmo antes de existir prazo, sem abrir caso de outra advogada.',
  '**Chamados de caso trabalhista** passam a mostrar número, cliente e advogado, sem uma chamada ao Bitrix24 por chamado.',
  '**Anuências:** a mesma mensagem sobre o mesmo item, mandada de novo em menos de 10 minutos (clique duplo ou duas abas abertas), é recusada; texto diferente sai na hora.',
  '**Limpeza de texto igual em todas as telas:** anuências, DRE, funil e publicações passaram a usar a regra comum, que tira as marcas invisíveis capazes de inverter a ordem do texto.',
  '**Meus prazos** avisa quando a lista de casos foi cortada no teto de 300 por funil.',
  '**Contrato** com a regra do funil por perfil em todos os lugares em que ela vale.',
  '**Relógio falso nos roteiros:** qualquer roteiro pode rodar em outra data (variável DX_RELOGIO), com o servidor, o exemplo e o navegador andando juntos. Com ele, os 15 roteiros passaram sem falha em 01/12/2026, 04/01/2027, 01/06/2027 e 30/06/2027.',
  '**Modo de exemplo firme em qualquer dia:** a vitrine dos acordos (página 20) e a parceira nova da visão executiva (página 21) aparecem em todos os dias, conferido de 01/12/2026 a 31/12/2027. O exemplo de hoje não mudou.',
  '**Notas do gráfico da DRE** passam a uma forma curta (sem a casa decimal, ou sem o "R$" abaixo de mil) só quando encostariam na vizinha, em tela estreita.',
  '**Conferência independente:** um terceiro agente tirou cada correção numa cópia do código e viu o teste cair. Achou e corrigiu 3 pontos: a mesma trava faltava em "Avisar parceira agora", na tela da IA, que mandaria a mesma mensagem duas vezes à parceira; e dois testes de clique duplo passavam mesmo sem a trava (agora simulam a demora da rede e falham sem ela).',
  'Um item foi refutado com prova: as rotas de prazo que conferem só o funil gravado no prazo não podem ser usadas pelo comercial, o único perfil que não alcança os dois funis. Um teste fixa isso, para o caso de o mapa de permissões mudar.',
];
const PENDENCIAS_TECNICAS = [
  '**Diferenças conhecidas do exemplo (página 21):** a Bom Crédito aparece com 4 indicações, e o PDF mostra 6; o primeiro alerta do dia muda conforme a data, e o PDF abre com "Nova Revisão · queda de 55%". Ficaram assim para não mexer no exemplo além do necessário.',
  '**Notas do gráfico da DRE:** um resultado a partir de R$ 99.500 (por exemplo "+128 mil") não tem forma curta; dois meses vizinhos assim encostariam em tela estreita. Não acontece no exemplo, cujo maior resultado é "+57 mil". Abaixo de mil, a forma curta perde o "R$" ("−566"), e o cartão diz "em R$".',
  '**Clique na mesma hora em duas telas:** a trava de mensagem repetida vale por tela. Um clique em Anuências e outro na tela da IA sobre o mesmo pedido, no mesmo instante, ainda podem sair os dois; a janela é o tempo do comentário no Bitrix24. Fechá-la pede uma trava comum a todos os módulos.',
  '**Fila de conversas da advogada:** cada abertura lê no Bitrix24 os casos das conversas que ainda não estão com ela, num filtro só por funil; com muitas conversas, convém ler em lotes. Hoje não pesa: no modo real a fila fica vazia até o WhatsApp ser conectado.',
];

const NOVAS_DECISOES = [
  ['Administrador do Bitrix24 sem perfil', 'Hoje entra como diretoria. Deve ser assim sempre, ou só até existir uma pessoa com perfil de diretoria?'],
  ['Administrador com outro perfil', 'Um administrador do Bitrix24 cadastrado com outro perfil (por exemplo, financeiro) mantém os itens de gestão? Pode dar o primeiro perfil a alguém?'],
  ['Administrador com perfil desconhecido', 'Quando a linha de um administrador traz um perfil que o CRM não conhece (apagado, renomeado ou digitado errado), hoje ele entra como diretoria. Deve entrar, ou ficar sem acesso?'],
  ['Comercial e prazos de Indicações', 'Hoje o comercial não vê prazo nem caso de Indicações; pelas páginas 17 e 18 ele trabalha só com o funil trabalhista. Confirmar.'],
  ['Comercial e nomes de contatos', 'Na consulta do cadastro, o comercial vê o nome de um contato que só tem casos de Indicações, porque a pasta é única por CPF. Confirmar se pode.'],
  ['Comercial e a IA de outra comercial', 'A comercial não vê o estado da IA nas conversas de outra comercial. Confirmar.'],
  ['E-mail com caracteres raros', 'O e-mail com caracteres pouco comuns antes do @ não vira link (aparece só como texto). Confirmar se basta.'],
  ['Responsável no cadastro', 'Escolher o advogado em "Responsável" não distribui o caso para ele (o advogado do caso fica vazio). Deve distribuir?'],
  ['Advogado com prazo transferido', 'O advogado que recebeu só um prazo transferido não abre a pasta do cliente. Deve abrir?'],
  ['Agenda de anuências', '"Hoje" reúne as vencidas, as de hoje e as dos próximos 2 dias úteis. Vencimentos: documentos com a parceira no dia seguinte; fatura e parcela no dia seguinte ao vencimento; chamado no dia em que chegou. Confirmar os prazos e o horizonte.'],
  ['Remuneração nos acordos', 'A tela segue o PDF ("do lucro dos honorários") e diz que a base hoje são os honorários das parcelas recebidas no mês. Definir se o lucro desconta impostos e custos, e conferir o modelo do comercial com as regras da OAB.'],
  ['Mensagem repetida nas anuências', 'A mesma mensagem sobre o mesmo item é recusada por 10 minutos; depois disso sai de novo, como novo lembrete. Confirmar o intervalo.'],
  ['Selo de Publicações', 'O selo do menu conta as publicações pendentes e as pastas aguardando distribuição (14 no exemplo); a página 14 mostra 6, só a caixa de publicações. Qual das duas contagens?'],
];
const ANTIGAS = itens.filter((i) => i.decisao === 'decisao' && i.id !== 'dec-comercial-prazo-indicacoes' && i.id !== 'dec-remuneracao');
const externos = itens.filter((i) => i.decisao === 'externo');

const corpo = [
  new Paragraph({ text: 'CRM DEXSATA — relatório de entrega (v18)', heading: HeadingLevel.TITLE }),
  p('Telas por perfil de acesso, páginas 11 a 25 do documento "CRM DEXSATA – Telas por perfil de acesso" · Bitrix24 Vibe, portal dexsata.bitrix24.com.br', { run: { color: '4A5568' } }),
  p(`14 de dezembro de 2026 · versão publicada: ${pub.versao} (${pub.hora} UTC) · código no ramo claude/friendly-ptolemy-wxa2g3, commit ${pub.commit}`, { run: { color: '4A5568' }, after: 240 }),

  h1('1. Resumo'),
  p('As **15 telas** das páginas 11 a 25 (16 entradas no menu) estão construídas, revisadas e publicadas no servidor do CRM no Vibe. Este relatório substitui o da v15, de 13/12, e conta o que mudou desde então. Foram três rodadas, todas com testes:'),
  marca('**Adoção da base pelos módulos (v16):** cada tela passou a usar os ajudantes comuns da base (limpeza de texto, valores em reais, parâmetro não definido, avisos e histórico), no lugar das cópias locais.'),
  marca('**Revisão de segurança da base (v17):** 16 achados, todos corrigidos com um teste que mostrava o problema antes da correção (seção 5).'),
  marca(`**Revisão de cada tela contra o PDF (${pub.versao}):** fidelidade, cada botão, acesso por perfil, entradas hostis, regras de negócio e desempenho, mais uma verificação independente da base, o contrato da arquitetura atualizado e o fechamento das pontas (seções 6 e 7).`),
  p('Números da versão publicada:', { keepNext: true }),
  marca(`**${fmt(num.suite.passaram)} testes** do servidor passam${num.suite.falharam ? `, **${fmt(num.suite.falharam)} falham**` : ', nenhum falha'}.`),
  marca(`**15 roteiros de navegador** com **${fmt(num.total)} verificações**${num.falhas ? `, **${fmt(num.falhas)} falhas**` : ', nenhuma falha'}.`),
  marca(`No servidor publicado: **${fmt(pub.pedidos)} pedidos** conferidos depois da publicação, ${pub.problemas ? `**${fmt(pub.problemas)} com problema**` : '**nenhum com problema**'}; as 16 entradas do menu abrem com o Bitrix24 de verdade.`),
  marca('O acesso ao servidor continua **restrito ao dono do app (OWNER_ONLY)**. Abrir para os colaboradores depende da sua confirmação (seção 10).'),
  p('O que depende de serviço de fora (WhatsApp, Asaas, diários oficiais, assinatura eletrônica, agenda, IA de minuta) aparece na tela como **não conectado**, com o motivo e o que fazer à mão enquanto isso. Nenhuma tela finge envio ou sucesso: a revisão tirou as últimas mensagens que diziam "enviado" ou "avisado" sem que nada tivesse saído.'),

  h1('2. Como abrir'),
  marca('Endereço do CRM: **https://app-438f2638b2ad.vibecode.bitrix24.com**. É o aplicativo do Vibe que abre dentro do Bitrix24 (dexsata.bitrix24.com.br), pelo item do menu à esquerda.'),
  marca('Hoje só o dono do aplicativo abre (OWNER_ONLY). Quem entra é reconhecido pelo Bitrix24; o perfil de cada pessoa é definido em Perfis e permissões › Colaboradores. O administrador do Bitrix24 sem perfil entra como diretoria (ver a decisão na seção 8).'),
  marca('Modo de exemplo, só para a diretoria: a chave "Dados de exemplo" na barra lateral (ou ?demo=1 no endereço). Mostra as telas cheias como no PDF e permite "Ver como" cada perfil. Nada do exemplo é gravado no Bitrix24, e, se o exemplo falhar, uma faixa vermelha avisa.'),
  marca('O servidor dorme depois de 60 minutos sem acesso; o primeiro acesso depois disso demora alguns segundos.'),

  new Paragraph({ children: [new PageBreak()] }),
  h1('3. Telas entregues'),
  p('Para cada página do PDF: a tela, quem a usa, o que funciona de verdade e o que depende de algo de fora.'),
  tabela(['Pág.', 'Tela e rota', 'Perfil', 'Funciona de verdade', 'Não conectado ou depende de decisão'], TELAS, [620, 1750, 1650, 3008, 2610]),
  espaco(),

  h1('4. Validação'),
  p('Os testes rodam contra um Bitrix24 simulado, com os mesmos funis, campos e regras do portal; nenhum teste grava no Bitrix24 de verdade. Depois de cada publicação, um roteiro confere o servidor real só com leitura: cada tela abre em modo real com o Bitrix24 da DEXSATA.'),
  tabela(['Roteiro de navegador', 'Verificações', 'Falhas'], ROTEIROS.concat([['**Total**', `**${fmt(num.total)}**`, `**${fmt(num.falhas)}**`]]), [5638, 2200, 1800]),
  espaco(),
  p('Cada roteiro abre a tela com o perfil da página do PDF e com perfis sem acesso, e confere que não houve erro de JavaScript nem violação da política de segurança de conteúdo. Nesta rodada os roteiros passaram a conferir também: texto hostil vindo do Bitrix24 (por exemplo <img onerror> e <script> em nomes e títulos) aparecendo só como texto, links só pelas rotas do CRM, clique duplo, telas vazias e datas que não quebram na virada do mês ou do ano.'),
  p('Os testes do servidor cobrem, rota a rota: os 6 perfis, sem perfil e sem identidade; "só os próprios" também por id direto; entrada estranha (lista, objeto, __proto__, texto gigante, data impossível); leitura que não grava nada; o Bitrix24 falhando no meio da ação; clique duplo; a virada do dia no horário de Brasília; e o número de chamadas ao Bitrix24, que não pode crescer com a quantidade de registros.'),
  ...CONFERENCIA.map((t) => p(t)),
  h2('Versões publicadas (horário UTC)'),
  tabela(['Versão', 'Data e hora', 'O que entrou'], VERSOES, [1100, 1500, 7038]),
  espaco(),

  h1('5. Revisão de segurança da base (v17)'),
  p('Nove agentes revisaram a base comum em quatro frentes: perfis e permissões, identidade e modo de exemplo, o que sai para a tela e para os arquivos, e segredos e erros. Os **16 achados** foram corrigidos, cada um com um teste que falhava antes da correção. Agrupados por assunto:'),
  tabela(['Assunto', 'O que estava errado e o que mudou'], SEGURANCA, [2400, 7238]),
  espaco(),
  p('Como o acesso ao CRM está restrito ao dono do aplicativo, nenhum colaborador ou parceira podia usar esses pontos; eles precisavam estar fechados antes de abrir o CRM para a equipe.'),

  h1(`6. Revisão de cada tela contra o PDF (${pub.versao})`),
  p('Cada tela foi revisada por um agente contra a sua página do PDF, nas larguras de 1500 e 1070 pixels, com o perfil da página e com os outros perfis. A revisão cobriu fidelidade ao PDF, cada botão e link, acesso rota a rota, entradas hostis, texto com HTML vindo do Bitrix24, clique duplo, falha do Bitrix24 no meio da ação, virada do dia em Brasília e o número de chamadas ao Bitrix24. **Nenhuma revisão achou falha crítica de segurança.** As correções principais:'),
  tabela(['Tela', 'Principais correções'], REVISAO, [2400, 7238]),
  espaco(),
  h2('Verificação independente da base'),
  p('Um agente que não escreveu a base tentou derrubar as correções de segurança. Achou e corrigiu **2 defeitos reais**: o comercial ainda alcançava casos de Indicações por quatro caminhos indiretos (caso por número, lista de casos, IA e anexos de acordos), e os selos do menu gravavam uma linha de registro por selo quando o prazo da leitura passava. Os demais pontos se sustentaram: cancelamento do pedido abandonado, prazos das leituras, raias da fila, identidade, política de segurança e permissões dos arquivos.'),
  h2('Contrato da arquitetura'),
  p('O documento ARQUITETURA.md, o contrato que todos os módulos seguem, ganhou as regras novas. As gerais (e-mail em link, leitura por período com aviso de corte, alcance de funil por perfil, prazos das leituras) entraram nas seções comuns; as de cada módulo, numa subseção nova. Cada frase foi conferida no código.'),

  h1('7. Fechamento das pontas'),
  p('Por último, dois agentes fecharam as pontas que as revisões deixaram, e um terceiro, que não as escreveu, tentou derrubar as mudanças e rodou tudo de novo:'),
  ...FECHAMENTO.map((t) => marca(t)),

  h1('8. Decisões do escritório'),
  p('Estes pontos dependem de regra de negócio da DEXSATA. Enquanto não forem definidos, a tela mostra o valor entre colchetes, como no PDF (por exemplo [MULTA]), ou usa o padrão indicado.'),
  h2('Novas, desta rodada'),
  tabela(['Assunto', 'Pergunta ao escritório (e como está hoje)'], NOVAS_DECISOES, [2400, 7238]),
  espaco(),
  h2('Da triagem de 13/12, ainda em aberto'),
  tabela(['Item', 'Pergunta ao escritório'], ANTIGAS.map((i) => [i.id.replace(/^dec-/, ''), corta(i.pedido, 330) + '\n' + corta(i.como, 300)]), [2300, 7338]),
  espaco(),

  h1('9. Limites técnicos e o que não está conectado'),
  marca('**Não conectados:** Asaas (boleto, PIX e baixa automática), WhatsApp (IA Caroline e IA Fernanda), diários oficiais, assinatura eletrônica, agenda Google/Outlook e IA de minuta. A tela mostra "não conectado" e o caminho à mão.'),
  marca('**Teto de leitura:** cada leitura do Bitrix24 traz no máximo 3.000 registros, e a tela avisa quando o teto corta (funis, faturas, DRE, visão executiva). O painel do funil ainda lê até 3.000 negócios encerrados a cada abertura.'),
  marca('**Pacote de documentos:** sai em .zip (não num PDF único) e custa 4 chamadas ao Bitrix24 por arquivo (83 chamadas para 20 PDFs), porque cada arquivo é conferido antes de entrar.'),
  marca('**Travas de "um de cada vez"** (clique duplo e rotinas) valem dentro de um processo do servidor. O Vibe roda uma instância do CRM, então hoje bastam; com mais de uma instância, precisariam ir para o banco.'),
  marca('**Consulta de CNPJ e CEP** precisa de saída HTTPS para brasilapi.com.br.'),
  marca('**Pasta de dados no servidor:** /opt/data/dexsata já existia com permissão 755. O código fecha só as pastas novas (700) e os arquivos do banco (600); fechar essa pasta é um comando no servidor.'),
  ...PENDENCIAS_TECNICAS.map((t) => marca(t)),
  h2('Integrações de fora e Portal do Parceiro'),
  p('Estes itens dependem de contrato, chave de serviço ou de mudança no Portal do Parceiro, que está em produção e só muda com a sua autorização.'),
  tabela(['Item', 'O que falta'], externos.map((i) => [i.id.replace(/^ext-/, ''), corta(i.pedido, 330) + '\n' + corta(i.como, 260)]), [2300, 7338]),
  espaco(),

  h1('10. O que depende de você'),
  marca('**Trocar o webhook do Bitrix24**, que apareceu na conversa, e republicar os dois aplicativos com o novo.'),
  marca('**Abrir o CRM para os colaboradores**: hoje o acesso é OWNER_ONLY. Antes, cadastrar o perfil de cada pessoa em Perfis e permissões. A mudança da política de acesso no Vibe só é feita com a sua confirmação.'),
  marca('**Portal do Parceiro**: a v0.2.1 (endurecimento de segurança) está pronta e não publicada. Também mexem no Portal e aguardam a sua autorização: trocar o curinga da política de quem pode abrir o Portal dentro de outra página (portal/server.js, linha 345) e gravar o aceite dos termos (TERMOSEM e TERMOSVENC) na empresa do Bitrix24.'),
  marca('**Ligar as automações** quando quiser (todas nascem desligadas no real): distribuir pastas, mudar a etapa das faturas e agendar os follow-ups do funil.'),
  marca('**Lixeira do Bitrix24**: os registros de teste apagados na validação de 13/12 (35 negócios, 5 contatos e 5 tarefas) ficam na lixeira até o Bitrix24 expirá-los; podem ser apagados de vez por lá.'),
  marca('**Decisões da seção 8**, principalmente as do administrador do Bitrix24, multa e juros, vencimento em dia não útil, remuneração e prazos de protocolo e de andamento.'),

  new Paragraph({ children: [new PageBreak()] }),
  h1('Anexo — imagens das telas'),
  p(`Telas no modo de exemplo da versão publicada (${pub.versao}), cada uma com o perfil da sua página do PDF. As imagens mostram o alto de cada tela; nas telas longas, o resto continua abaixo.`),
];

const IMGS = [
  ['p11', 'Página 11 — Meus prazos (advogada)'], ['p12', 'Página 12 — Prazo aberto (advogada)'], ['p13', 'Página 13 — Pasta do cliente (advogada)'],
  ['p14', 'Página 14 — Publicações e distribuição (coordenação técnica)'], ['p15', 'Página 15 — Anuências, documentos e cobranças (coordenação administrativa)'],
  ['p16', 'Página 16 — Cadastro manual de cliente (coordenação administrativa)'], ['p17', 'Página 17 — Funil trabalhista (comercial)'], ['p18', 'Página 18 — Agenda de follow-up (comercial)'],
  ['p19', 'Página 19 — Pasta trabalhista (advogada trabalhista)'], ['p20', 'Página 20 — Acordos, repasses e remuneração (financeiro)'], ['p21', 'Página 21 — Visão executiva (diretoria)'],
  ['p22', 'Página 22 — Receitas e despesas (financeiro)'], ['p23', 'Página 23 — Faturas e cobrança (financeiro)'], ['p24a', 'Página 24 — IA Caroline · WhatsApp (coordenação administrativa)'],
  ['p24b', 'Página 24 — Simulação de conversa (comercial)'], ['p25', 'Página 25 — Perfis e permissões (diretoria)'],
];
for (const [arq, leg] of IMGS) corpo.push(...imagem(path.join(RASC, 'relatorio-img', arq + '.jpg'), leg));

const doc = new Document({
  creator: 'DEXSATA', title: 'CRM DEXSATA — relatório de entrega (v18)', description: 'Telas das páginas 11 a 25, revisões, validação, decisões e pendências',
  styles: {
    default: { document: { run: { font: FONTE, size: 22 } } },
    paragraphStyles: [
      { id: 'Title', name: 'Title', basedOn: 'Normal', next: 'Normal', run: { font: FONTE, size: 40, bold: true, color: '13213C' }, paragraph: { spacing: { before: 0, after: 160 }, keepNext: true } },
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONTE, size: 30, bold: true, color: '13213C' }, paragraph: { spacing: { before: 320, after: 140 }, keepNext: true, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONTE, size: 24, bold: true, color: '13213C' }, paragraph: { spacing: { before: 220, after: 100 }, keepNext: true, outlineLevel: 1 } },
    ],
  },
  numbering: { config: [{ reference: 'marcas', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } } } }] }] },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'CRM DEXSATA — relatório de entrega (v18) · página ', size: 16, color: '718096' }), new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '718096' })] })] }) },
    children: corpo,
  }],
});
Packer.toBuffer(doc).then((b) => {
  fs.writeFileSync(SAIDA, b);
  console.log(SAIDA, Math.round(b.length / 1024) + ' KB', '· decisões antigas:', ANTIGAS.length, '· externos:', externos.length,
    '· fechamento:', FECHAMENTO.length, '· conferência:', CONFERENCIA.length);
});
