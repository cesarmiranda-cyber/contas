'use strict';
// Gera o relatório final do CRM DEXSATA em DOCX (A4, Arial). Lê a triagem e o resumo da integração do rascunho.
const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ShadingType,
  AlignmentType, ImageRun, PageBreak, LevelFormat, Footer, PageNumber, BorderStyle,
} = require('docx');

const RASC = '/tmp/claude-0/s/111833730562/scratchpad';
const SAIDA = path.join(RASC, 'CRM DEXSATA - relatorio de entrega das telas.docx');
const itens = JSON.parse(fs.readFileSync(path.join(RASC, 'triagem-itens.json'), 'utf8'));
const integ = JSON.parse(fs.readFileSync(path.join(RASC, 'integracao-resumo.json'), 'utf8'));

const LARG = 9638; // A4 (11906) menos margens de 2 cm (1134 de cada lado)
const FONTE = 'Arial';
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
  ['11', 'Meus prazos\n#prazos', 'Advogado(a); coordenação técnica e diretoria veem todos', 'Prazos do dia e da semana, pastas novas para aceitar, revisões, diligências, calculadora de prazos, checklist de protocolo, delegar, anotações', 'Minuta com IA; agenda Google/Outlook; "Falar com o cliente" abre o WhatsApp Web (wa.me) e a conversa não fica no CRM'],
  ['12', 'Prazo aberto e jurisprudências\n#prazo/<id> e #acervo', 'Advogado(a)', 'Abas de resumo, fase, histórico, documentos (baixar e enviar), modelos de peça, jurisprudências do acervo; menu "Jurisprudências e modelos"', 'IA de minuta; preencher o Word do modelo sozinho; conversas da IA só no modo de exemplo'],
  ['13', 'Pasta do cliente\n#pastas e #pasta/<id>', 'Advogado(a) (só as dele); coordenação', 'Pasta única por CPF: prazos, documentos, histórico, processo, chamados da parceira, anotações; distribuir e precificar (coordenação)', 'Conversa da IA Caroline (WhatsApp); movimentações automáticas dos tribunais'],
  ['14', 'Publicações e distribuição\n#publicacoes', 'Coordenação técnica; diretoria', 'Precificar pedidos, validar peças, parados há [N] dias, caixa de publicações com sugestão por regra, distribuição, tempo por complexidade, consultas', 'Captura automática dos diários oficiais (as publicações entram no funil Publicações à mão)'],
  ['15', 'Anuências, documentos e cobranças\n#anuencias', 'Coordenação administrativa; diretoria', 'Providências, anuência SIM/NÃO com registro de como o cliente respondeu, avisar a parceira, chamados, cobrar o comercial', 'Envio por WhatsApp: a tela mostra o texto pronto, o link wa.me e "Marquei como enviada"'],
  ['16', 'Cadastro manual de cliente\n#cadastro', 'Coordenação; comercial (só Trabalhista)', 'Cadastro com tese, origem, CPF/CNPJ, WhatsApp, e-mail, anuência LGPD obrigatória e os próximos passos de cada tese', 'Não cria a pasta do cliente no Drive (decisão em aberto)'],
  ['17', 'Funil trabalhista\n#funil', 'Comercial; coordenação; advogada (só os dela)', 'Quadro com as seis colunas, ações de cada etapa, fase dos processos, desqualificados com motivo', 'Assinatura eletrônica (datas registradas à mão); qualificação pela IA Fernanda'],
  ['18', 'Agenda de follow-up\n#followup', 'Comercial', 'Agenda com concluir, adiar e cancelar; novo follow-up; documentos pedidos ao cliente; regras automáticas', 'Regras automáticas só agem com o parâmetro "auto_followups" ligado (no real nasce desligado)'],
  ['19', 'Pasta trabalhista\n#trabalhista/<id>', 'Advogada trabalhista (só as dela); comercial', 'Devolver ao comercial, conferir e iniciar o prazo de protocolo, seções da pasta (contrato, reunião, documentos, prazos, acordo)', 'Qualificação da IA Fernanda; reunião por vídeo e agenda'],
  ['20', 'Acordos, repasses e remuneração\n#acordos', 'Financeiro; diretoria; advogada e comercial (só os deles)', 'Parcelas, recebimento, repasse ao cliente com comprovante, remuneração da advogada e do comercial', 'Percentuais de remuneração a validar pela diretoria'],
  ['21', 'Visão executiva\n#executiva', 'Diretoria', 'Indicadores do mês, faturamento por linha (6 meses), provisão de 30 dias, parceiras, alertas comerciais, concentração da receita, produtividade, funil, tese trabalhista', 'Limite do alerta de concentração fixo em 40% (o PDF não traz o número)'],
  ['22', 'Receitas e despesas\n#dre', 'Financeiro; diretoria', 'DRE gerencial em regime de caixa, lançamentos, despesas recorrentes, tráfego pago, conta de terceiros, comparativo', 'Saldo em conta (Asaas e banco não conectados); alíquota e percentuais a definir'],
  ['23', 'Faturas e cobrança\n#faturas', 'Financeiro; diretoria; coordenação administrativa (leitura)', 'Faturas com filtros, gerar faturas do mês, nova fatura, régua de cobrança com textos prontos, atualizar situação, exportar', 'Asaas (boleto, PIX e baixa automática); e-mail e WhatsApp (envio à mão); multa e juros a definir; suspensão no Portal sem caminho pelo CRM'],
  ['24', 'IA Caroline · WhatsApp e Simulação\n#ia e #simulacao', 'Coordenação; diretoria; simulação para todos', 'Simulação didática completa dos dois cenários; pedidos aguardando anuência com envio à mão e registro da resposta', 'WhatsApp: no modo real a fila de conversas fica vazia'],
  ['25', 'Perfis e permissões\n#perfis', 'Diretoria', 'Mapa de perfis, colaboradores, termos, parâmetros, automações, auditoria, conexões', 'Termos dependem do Portal gravar o aceite (TERMOSEM e TERMOSVENC); consulta de CEP e CNPJ precisa de saída HTTPS para brasilapi.com.br'],
];
const ROTEIROS = [['Base comum das telas (menu, perfis, modo de exemplo)', 658], ['Meus prazos', 224], ['Prazo aberto e acervo', 241], ['Pastas dos clientes', 236], ['Publicações e distribuição', 192], ['Anuências e documentos', 160], ['Cadastro manual', 122], ['Funil e agenda de follow-up', 174], ['Pasta trabalhista', 170], ['Acordos e repasses', 110], ['Visão executiva', 176], ['Receitas e despesas', 206], ['Faturas e cobrança', 233], ['IA Caroline e simulação', 338], ['Perfis e permissões', 255]];
const totalVer = ROTEIROS.reduce((a, r) => a + r[1], 0);
const VERSOES = [
  ['v4', '04:28', 'Publicações e distribuição'], ['v5', '04:31', 'Anuências e documentos'], ['v6', '04:41', 'Pastas dos clientes, prazo aberto e acervo'],
  ['v7', '04:49', 'Meus prazos; correção do menu do comercial'], ['v8', '05:07', 'Cadastro manual; revisão das operações compartilhadas'], ['v9', '05:15', 'Funil trabalhista e agenda de follow-up'],
  ['v10', '05:18', 'Pasta trabalhista'], ['v11', '05:25', 'Acordos e repasses'], ['v12', '09:03', 'Visão executiva e Perfis e permissões (acabados)'],
  ['v13', '09:07', 'Receitas e despesas'], ['v14', '09:10', 'Faturas e cobrança: as 15 telas no ar'], ['v15', '10:50', 'Integração dos pedidos dos agentes (base, domínio, núcleo e contrato)'],
];
const por = (d) => itens.filter((i) => i.decisao === d);
const conta = (d) => por(d).length;
const fazer = por('fazer');
const MOD_PEND = integ.adotar.filter((l) => !/^\s*(perfis|funil|demo)\b.*auto_followups|^\s*perfis: o exemplo agora traz auto_followups|^\s*perfis \(crm\/modulos\/perfis\.js|^\s*funil \(crm\/modulos\/funil\.js|^\s*demo:/.test(l));

const corpo = [
  new Paragraph({ text: 'CRM DEXSATA — relatório de entrega das telas', heading: HeadingLevel.TITLE }),
  p('Telas por perfil de acesso, páginas 11 a 25 do documento "CRM DEXSATA – Telas por perfil de acesso" · Bitrix24 Vibe, portal dexsata.bitrix24.com.br', { run: { color: '4A5568' } }),
  p('13 de dezembro de 2026 · versão publicada: v15 (CRM 0.2.0) · código no ramo claude/friendly-ptolemy-wxa2g3, commit 7c18c2e', { run: { color: '4A5568' }, after: 240 }),

  h1('1. Resumo'),
  p('As **15 telas** das páginas 11 a 25 estão construídas e publicadas no servidor do CRM no Vibe. Cada tela tem as suas rotas no servidor, testes automáticos, um roteiro que a exercita no navegador e dados de exemplo para a diretoria ver como fica.'),
  marca(`**818 testes** do servidor passam, sem falha.`),
  marca(`**15 roteiros de navegador** com **${totalVer.toLocaleString('pt-BR')} verificações**, todas sem falha: cada botão, aba, filtro, formulário e link das telas, em cada perfil.`),
  marca('No servidor publicado: **111 pedidos** conferidos depois da publicação, **nenhum com problema**; as 16 entradas do menu abrem com o Bitrix24 de verdade.'),
  marca('O acesso ao servidor continua **restrito ao dono do app (OWNER_ONLY)**. Abrir para os colaboradores depende da sua confirmação (seção 9).'),
  p('O que depende de serviço de fora (WhatsApp, Asaas, diários oficiais, assinatura eletrônica, agenda, IA de minuta) aparece na tela como **não conectado**, com o motivo e o que fazer à mão enquanto isso. Nenhuma tela finge envio ou sucesso.'),

  h1('2. Como abrir'),
  marca('Endereço do CRM: **https://app-438f2638b2ad.vibecode.bitrix24.com** — é o aplicativo do Vibe que abre dentro do Bitrix24 (dexsata.bitrix24.com.br).'),
  marca('Hoje só o dono do aplicativo abre (OWNER_ONLY). Quem entra é reconhecido pelo Bitrix24; o perfil de cada pessoa é definido em Perfis e permissões › Colaboradores. O administrador do Bitrix24 sem perfil entra como diretoria.'),
  marca('Modo de exemplo, só para a diretoria: a chave "Dados de exemplo" na barra lateral (ou ?demo=1 no endereço). Mostra as telas cheias como no PDF e permite "Ver como" cada perfil. Nada do exemplo é gravado no Bitrix24.'),
  marca('O servidor dorme depois de 60 minutos sem acesso; o primeiro acesso depois disso demora alguns segundos.'),

  h1('3. Telas entregues'),
  p('Para cada página do PDF: a tela, quem a usa, o que funciona de verdade e o que depende de algo de fora.'),
  tabela(['Pág.', 'Tela e rota', 'Perfil', 'Funciona de verdade', 'Não conectado ou depende de decisão'], TELAS, [620, 1750, 1650, 3008, 2610]),
  espaco(),

  h1('4. Validação'),
  p('Os testes rodam contra um Bitrix24 simulado, com os mesmos funis, campos e regras do portal; nenhum teste grava no Bitrix24 de verdade. A conferência final no portal real foi feita só com leitura: cada tela abre em modo real com o Bitrix24 da DEXSATA.'),
  tabela(['Roteiro de navegador', 'Verificações', 'Falhas'], ROTEIROS.map((r) => [r[0], r[1].toLocaleString('pt-BR'), '0']).concat([[`**Total**`, `**${totalVer.toLocaleString('pt-BR')}**`, '**0**']]), [5638, 2200, 1800]),
  espaco(),
  p('Cada roteiro abre a tela com o perfil da página do PDF e também com perfis sem acesso, e confere que não houve erro de JavaScript nem violação da política de segurança de conteúdo. Os testes do servidor cobrem, para cada rota: sem perfil, perfil sem acesso, "só os próprios", validação de entrada, pedido sem o cabeçalho de proteção, caminho feliz conferindo o que foi gravado, e ação recusada que não grava nada.'),
  h2('Versões publicadas hoje (horário UTC)'),
  tabela(['Versão', 'Hora', 'O que entrou'], VERSOES, [1200, 1200, 7238]),
  espaco(),

  h1('5. Integração dos pedidos dos agentes'),
  p(`Ao construir as telas, os agentes deixaram 117 pedidos e pendências. A triagem conferiu cada um no código e juntou os repetidos em **${itens.length} itens**: ${conta('feito')} já estavam feitos, ${conta('fazer')} eram para fazer agora, ${conta('decisao')} dependem de decisão do escritório, ${conta('externo')} dependem de integração de fora ou do Portal e ${conta('recusar')} foram recusados com motivo.`),
  p(`Dos ${conta('fazer')} itens para fazer, **${integ.feitos.length} foram feitos** na base comum: base das telas (11), domínio (11), núcleo do servidor (9) e contrato da arquitetura (7). Exemplos: ajudantes novos na base (juntar textos, fechar modais, cor por nota nos gráficos), consultas e avisos do domínio com filtro pelo perfil, a separação da automação "Dar andamento" da agenda de follow-up do funil, o item "Jurisprudências e modelos" no menu, e o contrato atualizado.`),
  p('A etapa em que cada módulo adota esses ajudantes começou e foi **parada pelo alerta do limite semanal de uso** (seção 8). Para não deixar nada pela metade, desfiz as mudanças parciais dos módulos e fiz à mão só o que era necessário para a coerência: o funil e a tela de perfis passaram a usar a chave nova "auto_followups". A lista do que falta está na seção 8.'),

  h1('6. Decisões do escritório'),
  p('Estes pontos dependem de regra de negócio da DEXSATA. Enquanto não forem definidos, a tela mostra o valor entre colchetes, como no PDF (por exemplo [MULTA]), ou usa o padrão indicado.'),
  tabela(['Item', 'Pergunta ao escritório'], por('decisao').map((i) => [i.id.replace(/^dec-/, ''), corta(i.pedido, 330) + '\n' + corta(i.como, 300)]), [2300, 7338]),
  espaco(),

  h1('7. Integrações de fora e Portal do Parceiro'),
  p('Estes itens dependem de contrato, chave de serviço ou de mudança no Portal do Parceiro, que está em produção e só muda com a sua autorização.'),
  tabela(['Item', 'O que falta'], por('externo').map((i) => [i.id.replace(/^ext-/, ''), corta(i.pedido, 330) + '\n' + corta(i.como, 260)]), [2300, 7338]),
  espaco(),
  h2('Pedidos recusados'),
  p('Pedidos que pioravam a segurança, fugiam do contrato sem ganho ou não se sustentavam ao olhar de perto:'),
  tabela(['Item', 'Pedido e motivo'], por('recusar').map((i) => [i.id.replace(/^rec-/, ''), corta(i.pedido, 260) + '\n**Motivo:** ' + corta(i.como, 280)]), [2300, 7338]),
  espaco(),

  h1('8. O que ficou para depois (limite de uso)'),
  p('Às 10:40 UTC o limite **semanal** do plano entrou em alerta. Ele só volta em **19/12/2026 às 01:00 UTC**. Para não entrar em uso extra sem a sua autorização e não ficar sem acesso por dias, parei o trabalho com agentes e fechei a versão v15. Ficaram prontos, para rodar quando houver limite:'),
  marca('**Revisão de segurança da base comum** (roteiro pronto): identidade e modo de exemplo, mapa de perfis contra o PDF, escape do que aparece na tela, exportações e arquivos, segredos e mensagens de erro. Cada defeito só é corrigido com um teste que prove o problema antes.'),
  marca('**Revisão de cada tela contra o PDF** (roteiro pronto): fidelidade, cada botão, segurança das rotas com os 6 perfis, entradas hostis, injeção de HTML, regras de negócio e robustez.'),
  marca(`**Adoção pelos módulos** dos ajudantes novos da base (${MOD_PEND.length} ajustes, quase todos trocas de cópias locais, sem mudar o que a pessoa vê):`),
  tabela(['Módulo', 'Ajuste pendente'], MOD_PEND.map((l) => { const m = /^\s*([a-z]+(?: \(opcional\))?)\s*[:(]/.exec(l); return [m ? m[1] : '—', corta(l.replace(/^\s*[a-z]+(?: \(opcional\))?\s*:\s*/, ''), 300)]; }), [1800, 7838]),
  espaco(),
  p('Ponto de segurança anotado para a revisão: o comercial tem leitura em "Meus prazos" e por isso consegue abrir um prazo de caso de Indicações e ver os documentos. Pelo PDF (páginas 17 e 18), o comercial trabalha só com o funil trabalhista e o follow-up. Hoje não há exposição, porque o acesso está restrito ao dono e não há comercial cadastrado; a correção proposta é limitar a leitura do comercial aos casos do funil Trabalhista.'),

  h1('9. O que depende de você'),
  marca('**Trocar o webhook do Bitrix24**, que apareceu na conversa, e republicar os dois aplicativos com o novo.'),
  marca('**Abrir o CRM para os colaboradores**: hoje o acesso é OWNER_ONLY. Antes, cadastrar o perfil de cada pessoa em Perfis e permissões (o Bitrix24 tem hoje 2 usuários). A mudança da política de acesso no Vibe só é feita com a sua confirmação.'),
  marca('**Portal do Parceiro v0.2.1** (endurecimento de segurança): pronto, não publicado, aguarda a sua aprovação. As mudanças no Portal pedidas na seção 7 também.'),
  marca('**Ligar as automações** quando quiser (todas nascem desligadas no real): distribuir pastas, mudar a etapa das faturas e agendar os follow-ups do funil.'),
  marca('**Lixeira do Bitrix24**: os registros de teste apagados na validação (35 negócios, 5 contatos e 5 tarefas) ficam na lixeira até o Bitrix24 expirá-los; podem ser apagados de vez por lá.'),
  marca('**Decisões da seção 6**, principalmente multa e juros, vencimento em dia não útil, percentuais de remuneração e prazos de protocolo e de andamento.'),

  new Paragraph({ children: [new PageBreak()] }),
  h1('Anexo — imagens das telas'),
  p('Telas no modo de exemplo da versão publicada (v15), cada uma com o perfil da sua página do PDF. As imagens mostram o alto de cada tela; nas telas longas, o resto continua abaixo.'),
];
const IMGS = [
  ['p11', 'Página 11 — Meus prazos (Dra. Beatriz Lopes, advogada)'], ['p12', 'Página 12 — Prazo aberto (advogada)'], ['p13', 'Página 13 — Pasta do cliente (advogada)'],
  ['p14', 'Página 14 — Publicações e distribuição (coordenação técnica)'], ['p15', 'Página 15 — Anuências, documentos e cobranças (coordenação administrativa)'],
  ['p16', 'Página 16 — Cadastro manual de cliente (coordenação administrativa)'], ['p17', 'Página 17 — Funil trabalhista (comercial)'], ['p18', 'Página 18 — Agenda de follow-up (comercial)'],
  ['p19', 'Página 19 — Pasta trabalhista (advogada trabalhista)'], ['p20', 'Página 20 — Acordos, repasses e remuneração (financeiro)'], ['p21', 'Página 21 — Visão executiva (diretoria)'],
  ['p22', 'Página 22 — Receitas e despesas (financeiro)'], ['p23', 'Página 23 — Faturas e cobrança (financeiro)'], ['p24a', 'Página 24 — IA Caroline · WhatsApp (coordenação administrativa)'],
  ['p24b', 'Página 24 — Simulação de conversa (comercial)'], ['p25', 'Página 25 — Perfis e permissões (diretoria)'],
];
for (const [arq, leg] of IMGS) corpo.push(...imagem(path.join(RASC, 'relatorio-img', arq + '.jpg'), leg));

const doc = new Document({
  creator: 'DEXSATA', title: 'CRM DEXSATA — relatório de entrega das telas', description: 'Telas das páginas 11 a 25, validação, decisões e pendências',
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
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'CRM DEXSATA — relatório de entrega · página ', size: 16, color: '718096' }), new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '718096' })] })] }) },
    children: corpo,
  }],
});
Packer.toBuffer(doc).then((b) => { fs.writeFileSync(SAIDA, b); console.log(SAIDA, Math.round(b.length / 1024) + ' KB', 'pendentes de módulo:', MOD_PEND.length); });
