'use strict';
// CRM DEXSATA — dados de exemplo (modo de exemplo e material de desenvolvimento das telas). Contrato: crm/ARQUITETURA.md, seção 10.
// Um Bitrix24 de mentira e um banco em memória preenchidos com o que o PDF de layout mostra (páginas 11 a 25), com datas
// relativas a hoje. Nada aqui fala com o Bitrix24 de verdade. Sem Math.random: gerador com semente fixa (mesmos dados a cada criação).
//
// ============================== ELENCO ==============================
// PERSONAS (usuários do Bitrix24 de mentira e colaboradores do CRM; os mesmos ids, nomes e perfis do apoio dos testes)
//   901 Diretoria (diretor) · 902 Carlos Mendes (coord_tecnico, o supervisor das peças) · 903 Patrícia Rocha (coord_adm)
//   904 Setor financeiro (financeiro) · 906 Lúcia Andrade (comercial pós-venda, dona dos follow-ups do funil trabalhista)
// ADVOGADOS (o número é o índice de produtividade dos últimos 30 dias úteis, como na página 21)
//   905 Dra. Beatriz Lopes — a das páginas 11 a 13: 6 prazos para hoje, 4 para amanhã, 3, 5 e 1 nos dias seguintes (1,06)
//   907 Dra. Renata Moura — trabalhista: recebe as pastas do comercial e os acordos (1,00)
//   908 Dr. André Melo — uma réplica devolvida para ajuste pelo supervisor (0,93)
//   909 Dra. Juliana Reis — uma emenda em atraso, com consulta aberta ao supervisor (0,87)
//   910 Dr. Rodrigo Pires — dois prazos em atraso e sete reagendamentos (0,71)
// PARCEIRAS (nome, código, pacote do mês e a situação que cada uma mostra)
//   Revisa Mais Consultoria (RM) · R$ 45.700 · em dia; a das páginas 12 e 13 (Camila Duarte envia as indicações)
//   Crédito Justo Assessoria (CJ) · R$ 38.850 · maior volume e em mora: R$ 3.240 vencidos há 13 dias, contestados no chamado CH-0234
//   Agro Direito Consultoria (AD) · R$ 29.700 · indicações em queda, termos de conformidade vencendo e um orçamento de R$ 1.120 vencido
//   Ponte Revisional (PR) · R$ 20.700 · termos de conformidade vencidos desde o último dia útil; pacote do mês vencendo em breve
//   Nova Revisão Ltda. (NR) · R$ 9.800 · indicações em queda; pagou o mês passado com atraso (multa) e teve uma fatura emitida com valor errado
//   Bom Crédito Assessoria (BC) · R$ 4.170 · parceira nova: seis indicações no primeiro mês, primeiro pacote (uma fatura em duplicidade
//     foi cancelada) e o termo de conformidade da empresa ainda sem aceite
// CASOS-VITRINE (ids em Demo.VITRINE; os nomes e os ids não mudam)
//   Ana Carolina Prado (casoId, pág. 12 e 13) — revisão veicular contra o Banco X pela Revisa Mais, com a Dra. Beatriz; o banco juntou
//     contrato divergente, a liminar saiu hoje e a réplica P1 vence hoje (prazoId), com a peça validada com ajuste; pediu a advogada à IA Caroline.
//   Marcos Antônio Silva (casoTrabId, pág. 19) — lead do Meta Ads "Rescisão" contra a Transportes Alfa Ltda.; contrato assinado, reunião
//     feita, documentos completos, pasta enviada hoje à Dra. Renata (ainda sem conferência: "Pendente de distribuição").
//   Carla M. Ribeiro (casoConferenciaId, SOL-…-0981) — revisão veicular da Revisa Mais, anuência ontem, distribuída hoje à Dra. Beatriz.
//   Otávio B. Ramos (casoUrgenteId, SOL-…-0979) — defesa em busca e apreensão da Crédito Justo, urgente, aguardando o aceite da Dra. Beatriz.
//   João P. Lima (casoAnuenciaId, SOL-…-0986) — indicação da Crédito Justo sem anuência há 72h, com dois lembretes ("Quem são vocês?").
//   Maria A. Souza (casoDiligenciaId) — empréstimo com emenda à inicial para hoje; a Revisa Mais pediu baixa da diligência depois de quatro
//     tentativas de contato (diligenciaId). A mesma cliente tem a revisão do veículo, com a publicação pendente de hoje (publicacaoId).
//   Edson R. Farias (casoPrecificarId) — defesa da própria Revisa Mais (danos morais), recebida hoje, aguardando o orçamento.
//   Joana L. Mota (casoRevisaoId) — improcedência na revisão veicular; a apelação está com o supervisor (prazoRevisaoId) e há consulta aberta (consultaId).
//   Nelson G. Batista (casoAtrasadoId) — cédula rural da Agro Direito; a impugnação aos embargos do banco está atrasada com o Dr. Rodrigo (prazoAtrasadoId).
//   José P. Lima (casoRetornoId) — a Revisa Mais entregou hoje os documentos da emenda; falta a advogada validar (diligenciaEntregueId).
//   Lia F. Couto (prazoAutoId) — processo parado há 61 dias: a automação criou hoje o prazo "Dar andamento".
//   Juliana A. Neves (leadHumanoId) — lead do Google Ads "FGTS" em qualificação, que pediu para falar com uma pessoa (conversaHumanoId).
//   Mateus A. Silva (leadContratoId) — contrato enviado ontem e ainda sem assinatura: follow-up automático "Cobrar assinatura" às 10h (followupId).
//   Priscila R. Dias (casoAcordoId) — acordo de R$ 12.000 em 4 parcelas com a Clínica Vida; a parcela 2/4 está atrasada há 2 dias (parcelaAtrasadaId).
//   Sérgio T. Lima (casoRepasseId) — acordo de R$ 18.000 em 6 parcelas com o Mercado Bom Preço; a 4/6 foi recebida e aguarda o repasse (parcelaRepasseId).
//   Fora dos casos: fatura vencida da Crédito Justo (faturaVencidaId), chamado CH-0234 (chamadoId) e folha de salários agendada (despesaAgendadaId).
// O RESTO DO ELENCO (nomes do documento e gerados, sempre os mesmos) segue a mesma regra: o mesmo cliente tem a mesma história em todas as telas.
// O que é de um módulo só (roteiros A e B da simulação, conversas a mais das IAs) nasce na extensão dele, em crm/demo/<módulo>.js.
// ====================================================================
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const R = require('../lib/regras');
const Banco = require('./banco');
const Falso = require('./bitrix-falso');
const IDS = require('../bitrix/ids.json');
const { nomeArquivo, MARCA_DEXSATA, MARCA_PARCEIRA } = require('./dominio/base');
// Teses que passam por orçamento: a lista do domínio (a mesma do Portal), para o exemplo nunca se separar dela.
const { COM_ORCAMENTO } = require('./dominio');
// A mensagem que a transição anuencia-nao deixa para a parceira (crm/dominio/casos.js): o NÃO não encerra o pedido, que fica
// pendente até o cliente esclarecer ou a parceira pedir o cancelamento. demo.test.js confere que é o texto que D.transicao grava.
const MSG_ANUENCIA_NAO = 'O cliente respondeu NÃO ao pedido de anuência. Sem a concordância dele a indicação não segue para o advogado. O pedido fica pendente: converse com o cliente e, se ele concordar, avise por aqui para registrarmos a anuência; se a indicação não for seguir, peça o cancelamento por aqui.';

const PERSONAS = Object.freeze([
  { id: '901', nome: 'Diretoria', perfil: 'diretor', cargo: 'Diretoria' },
  { id: '902', nome: 'Carlos Mendes', perfil: 'coord_tecnico', cargo: 'Coordenador técnico' },
  { id: '903', nome: 'Patrícia Rocha', perfil: 'coord_adm', cargo: 'Coordenadora administrativa' },
  { id: '904', nome: 'Setor financeiro', perfil: 'financeiro', cargo: 'Financeiro' },
  { id: '905', nome: 'Dra. Beatriz Lopes', perfil: 'advogado', cargo: 'Advogada' },
  { id: '906', nome: 'Lúcia Andrade', perfil: 'comercial', cargo: 'Comercial pós-venda' },
  { id: '907', nome: 'Dra. Renata Moura', perfil: 'advogado', cargo: 'Advogada trabalhista' },
  { id: '908', nome: 'Dr. André Melo', perfil: 'advogado', cargo: 'Advogado' },
  { id: '909', nome: 'Dra. Juliana Reis', perfil: 'advogado', cargo: 'Advogada' },
  { id: '910', nome: 'Dr. Rodrigo Pires', perfil: 'advogado', cargo: 'Advogado' },
].map(Object.freeze));

// Ids dos itens que o PDF mostra abertos. São estáveis porque estes registros são sempre os primeiros a nascer, nesta ordem.
const VITRINE = Object.freeze({
  prazoId: 1,                  // pág. 12 — prazo "Réplica · Ana C. Prado" (P1, peça validada com ajuste)
  casoId: 1001,                // pág. 13 — pasta de Ana Carolina Prado (funil Indicações, processo ativo)
  casoTrabId: 1002,            // pág. 19 — pasta trabalhista de Marcos Antônio Silva (Pasta com a advogada, sem conferência)
  casoConferenciaId: 1003,     // pág. 11 e 24 — Carla M. Ribeiro, pasta nova aguardando o aceite da Dra. Beatriz
  casoUrgenteId: 1004,         // pág. 11 — Otávio B. Ramos, defesa em busca e apreensão, urgente, aguardando aceite
  casoAnuenciaId: 1005,        // pág. 15 e 24 — João P. Lima, indicação sem anuência há 72h
  casoDiligenciaId: 1006,      // pág. 11 — Maria A. Souza, caso da emenda à inicial (dono da diligência abaixo)
  diligenciaId: 1007,          // pág. 11 — diligência em validação: a parceira pediu baixa, com 4 tentativas registradas
  publicacaoId: 1008,          // pág. 14 — publicação pendente (DJE-RS, réplica de Maria A. Souza)
  faturaVencidaId: 1009,       // pág. 23 — fatura da Crédito Justo vencida há 13 dias
  chamadoId: 1010,             // pág. 14 — chamado CH-0234, aberto e sem resposta há 3h20
  casoAcordoId: 1011,          // pág. 20 — trabalhista com acordo parcelado (Clínica Vida, 4 parcelas)
  parcelaAtrasadaId: 1012,     // pág. 20 — parcela 2/4 do acordo acima, atrasada 2 dias
  casoPrecificarId: 1013,      // pág. 14 — defesa da Revisa Mais recebida hoje, aguardando orçamento
  casoRevisaoId: 1014,         // pág. 11 e 14 — Joana L. Mota (apelação com a peça na mão do supervisor)
  leadHumanoId: 1015,          // pág. 17 — Juliana A. Neves, lead em qualificação que pediu para falar com humano
  casoAtrasadoId: 1016,        // pág. 14 — caso do prazo em atraso do Dr. Rodrigo Pires
  leadContratoId: 1017,        // pág. 17 e 18 — lead com contrato enviado e sem assinatura há 24h
  despesaAgendadaId: 1018,     // pág. 22 — folha de salários agendada
  casoRepasseId: 1019,         // pág. 20 — Sérgio T. Lima, acordo com a Mercado Bom Preço
  parcelaRepasseId: 1020,      // pág. 20 — parcela 4/6 recebida, aguardando o repasse ao cliente
  casoRetornoId: 1021,         // pág. 11 — José P. Lima, caso com retorno da parceira para validar
  diligenciaEntregueId: 1022,  // pág. 11 — diligência entregue hoje (CTPS e extratos), aguardando a validação da advogada
  prazoRevisaoId: 2,           // pág. 11 e 14 — "Apelação · Joana L. Mota", com o supervisor (peça enviada para revisão)
  prazoAtrasadoId: 3,          // pág. 14 — "Contestação · embargos", Dr. Rodrigo Pires, data interna vencida ontem
  prazoAutoId: 4,              // pág. 11 — "Dar andamento · Lia F. Couto", criado pela automação (processo parado há 61 dias)
  consultaId: 1,               // pág. 11 e 14 — consulta aguardando o supervisor (Apelação · Joana L. Mota)
  conversaId: 1,               // pág. 13 — IA Caroline com Ana C. Prado, aguardando humano há 3h40
  conversaTrabId: 2,           // pág. 19 — qualificação da IA Fernanda com Marcos A. Silva
  conversaHumanoId: 3,         // pág. 17 — IA Fernanda com Juliana A. Neves, que pediu para falar com humano
  followupId: 1,               // pág. 18 — "Cobrar assinatura", hoje às 10h, automático (lead de leadContratoId)
});

// ---------- utilidades puras ----------
// Gerador com semente fixa (mulberry32): mesmos dados a cada criação.
function gerador(semente) {
  let a = semente >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// CPF e CNPJ fictícios com dígito verificador válido, a partir da raiz (9 e 12 dígitos).
function cpfDe(raiz) {
  const d = String(raiz).padStart(9, '0').slice(0, 9).split('').map(Number);
  for (const t of [9, 10]) { let s = 0; for (let i = 0; i < t; i++) s += d[i] * (t + 1 - i); d.push(((s * 10) % 11) % 10); }
  return d.join('');
}
function cnpjDe(raiz) {
  const d = String(raiz).padStart(12, '0').slice(0, 12).split('').map(Number);
  for (const n of [12, 13]) { let s = 0, p = n - 7; for (let i = 0; i < n; i++) { s += d[i] * p--; if (p < 2) p = 9; } const r = s % 11; d.push(r < 2 ? 0 : 11 - r); }
  return d.join('');
}
// Número único de processo (CNJ) com o dígito conferido pelo módulo 97. j: 8 = justiça estadual, 5 = do trabalho.
function cnj(sequencial, ano, j, tribunal, origem) {
  const n = String(sequencial).padStart(7, '0'), resto = `${ano}${j}${String(tribunal).padStart(2, '0')}${String(origem).padStart(4, '0')}`;
  const dd = 98n - (BigInt(`${n}${resto}00`) % 97n);
  return `${n}-${String(dd).padStart(2, '0')}.${ano}.${j}.${String(tribunal).padStart(2, '0')}.${String(origem).padStart(4, '0')}`;
}
// PDF mínimo válido (uma página com o título), com tabela de referências certa.
function pdfMinimo(titulo) {
  const texto = String(titulo || 'Documento').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, ' ').replace(/[\\()]/g, ' ').slice(0, 90);
  const fluxo = `BT /F1 12 Tf 60 780 Td (${texto}) Tj ET`;
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${fluxo.length} >>\nstream\n${fluxo}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let corpo = '%PDF-1.4\n';
  const posicoes = [];
  objetos.forEach((o, i) => { posicoes.push(corpo.length); corpo += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = corpo.length;
  corpo += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${posicoes.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`
    + `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(corpo, 'latin1');
}
// CRC-32 (o zlib.crc32 só existe do Node 22.2 em diante).
let tabelaCrc = null;
function crc32(dados) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(dados) >>> 0;
  if (!tabelaCrc) { tabelaCrc = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; tabelaCrc[n] = c >>> 0; } }
  let c = 0xFFFFFFFF;
  for (const b of dados) c = tabelaCrc[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
// ZIP sem compressão: é o que basta para um .docx que o Word abre.
function zip(arquivos) {
  const locais = [], centrais = [];
  let posicao = 0;
  for (const a of arquivos) {
    const nome = Buffer.from(a.nome, 'utf8'), dados = Buffer.from(a.dados, 'utf8'), crc = crc32(dados);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8); local.writeUInt16LE(0, 10); local.writeUInt16LE(0x5a21, 12);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(dados.length, 18); local.writeUInt32LE(dados.length, 22); local.writeUInt16LE(nome.length, 26); local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(0, 10); central.writeUInt16LE(0, 12); central.writeUInt16LE(0x5a21, 14);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(dados.length, 20); central.writeUInt32LE(dados.length, 24); central.writeUInt16LE(nome.length, 28); central.writeUInt32LE(posicao, 42);
    locais.push(local, nome, dados);
    centrais.push(central, nome);
    posicao += 30 + nome.length + dados.length;
  }
  const tamanhoCentral = centrais.reduce((s, b) => s + b.length, 0), fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(arquivos.length, 8); fim.writeUInt16LE(arquivos.length, 10); fim.writeUInt32LE(tamanhoCentral, 12); fim.writeUInt32LE(posicao, 16);
  return Buffer.concat([...locais, ...centrais, fim]);
}
const xml = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Word (.docx) mínimo válido: um parágrafo por linha.
function wordMinimo(linhas) {
  const paragrafos = [].concat(linhas || 'Modelo').map((l) => `<w:p><w:r><w:t xml:space="preserve">${xml(l)}</w:t></w:r></w:p>`).join('');
  return zip([
    { nome: '[Content_Types].xml', dados: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
    { nome: '_rels/.rels', dados: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { nome: 'word/document.xml', dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragrafos}<w:sectPr/></w:body></w:document>` },
  ]);
}


// Nome curto do arquivo de cada item do checklist (o nome completo do item fica em regras.checklist).
const ARQUIVO_DO_ITEM = {
  procuracao: 'Procuração', rg_cpf: 'Documento com foto e CPF', residencia: 'Comprovante de residência', ctps: 'CTPS', extratos: 'Extratos bancários',
  irpf: 'Declaração de IRPF', hipossuficiencia: 'Declaração de hipossuficiência', veiculo: 'CRLV do veículo', quitacao: 'Comprovante da última parcela',
  contrato: 'Contrato de financiamento', consumidor_gov: 'Protocolo Consumidor.gov', termo_contratacao: 'Termo de contratação', registrato: 'Registrato',
  notificacao: 'Notificação extrajudicial', ar: 'AR da notificação', dados_bancarios: 'Dados bancários', ficha_comercial: 'Ficha de análise comercial',
  laudo: 'Parecer contábil preliminar', seguro_req: 'Requerimento da apólice de seguro', seguro_resp: 'Resposta da seguradora', consentimento: 'Termo de consentimento',
  inicial_autor: 'Petição inicial do autor', citacao_ar: 'Carta de citação e AR', contrato_social: 'Contrato social e cartão CNPJ', defesa_docs: 'Documentos de defesa',
  rescisao: 'Termo de rescisão', fgts: 'Extrato do FGTS', holerites: 'Holerite', provas: 'Conversas de WhatsApp', contrato_honorarios: 'Contrato de honorários', ata_reuniao: 'Ata da reunião',
};
const PROCEDIMENTO = { 'Revisão de veículos': 'Financiamento veicular', 'Revisão de empréstimos': 'Empréstimo', 'Revisão de imóveis': 'Financiamento imobiliário' };
const RM = 'Revisa Mais Consultoria', CJ = 'Crédito Justo Assessoria', AD = 'Agro Direito Consultoria', PR = 'Ponte Revisional', NR = 'Nova Revisão Ltda.', BC = 'Bom Crédito Assessoria';
// Idade (dias úteis) do caso mais antigo da parceira nova (BC): a partir dela, o que a BC fez é espremido dentro do mês (s.daNova).
const NOVA_DIAS = 9;
const VEI = 'Revisão de veículos', EMP = 'Revisão de empréstimos', IMO = 'Revisão de imóveis', AGRO = 'Agronegócio', EXI = 'Exibição de documentos', BUSCA = 'Busca e apreensão', DEF = 'Defesa da empresa';
// Quem usa o Portal em cada parceira. O Portal grava "Nome <e-mail>" em quem enviou e só o nome nas conversas.
const GENTE = {
  [RM]: ['Camila Duarte', 'camila.duarte@revisamais.example'], [CJ]: ['Rafael Antunes', 'rafael.antunes@creditojusto.example'], [AD]: ['Tiago Vargas', 'tiago.vargas@agrodireito.example'],
  [PR]: ['Sabrina Kunz', 'sabrina.kunz@ponterevisional.example'], [NR]: ['Douglas Peixoto', 'douglas.peixoto@novarevisao.example'], [BC]: ['Érica Bastos', 'erica.bastos@bomcredito.example'],
};
const daCasa = (parceira) => GENTE[parceira][0];
const envia = (parceira) => `${GENTE[parceira][0]} <${GENTE[parceira][1]}>`;
const BANCOS = ['Banco Planalto S.A.', 'Financeira Rodobem S.A.', 'Banco Meridional S.A.', 'Banco Confiança S.A.', 'Crediforte Financeira S.A.', 'Banco Atlântico S.A.', 'Financeira Aurora S.A.', 'Banco Sulamérica Financiamentos S.A.'];
const FOROS = [[1, 'Porto Alegre'], [8, 'Canoas'], [10, 'Caxias do Sul'], [19, 'Novo Hamburgo'], [22, 'Pelotas'], [27, 'Santa Maria'], [33, 'São Leopoldo']];
const RESUMOS = {
  [VEI]: ['Financiamento de veículo com juros acima da média de mercado e tarifas não contratadas. Cliente quer revisar o contrato e manter o veículo.', 'Contrato de financiamento veicular com capitalização mensal não pactuada e seguro embutido. Parcelas em dia.', 'Veículo financiado em 60 parcelas; a taxa cobrada é maior que a do contrato. Cliente pede a revisão das parcelas.'],
  [EMP]: ['Empréstimo pessoal com juros abusivos e venda casada de seguro. Cliente tentou acordo no Consumidor.gov, sem resposta.', 'Empréstimo consignado com taxa acima da contratada e desconto maior que a margem. Cliente pede a revisão.', 'Refinanciamentos sucessivos de empréstimo pessoal elevaram a dívida. Cliente quer revisar os contratos.'],
  [IMO]: ['Financiamento imobiliário com saldo devedor que não diminui. Cliente pede a revisão do índice de correção e dos seguros.', 'Contrato de financiamento de imóvel com cobrança de taxa de obra depois da entrega das chaves.'],
  [AGRO]: ['Cédula de crédito rural com encargos acima do pactuado e seguro não contratado. Produtor pede a revisão e o alongamento da dívida.', 'Financiamento de custeio agrícola com juros acima do limite do crédito rural. Safra frustrada por estiagem.'],
  [EXI]: ['Banco não entregou a cópia do contrato nem os extratos pedidos pelo cliente. Ação de exibição de documentos.'],
  [BUSCA]: ['Banco ajuizou busca e apreensão do veículo. Cliente quer purgar a mora e discutir os encargos do contrato.'],
};
const NOMES = [['Adriana', 'Aline', 'Bianca', 'Camila', 'Cristiane', 'Daniela', 'Eliane', 'Flávia', 'Gabriela', 'Heloísa', 'Isabela', 'Jaqueline', 'Karina', 'Larissa', 'Marta', 'Natália', 'Olívia', 'Rafaela', 'Raquel', 'Sabrina', 'Tânia', 'Vanessa', 'Viviane', 'Yasmin'],
  ['Alexandre', 'Anderson', 'Bernardo', 'Caio', 'Cristiano', 'Daniel', 'Eduardo', 'Fabrício', 'Gilberto', 'Henrique', 'Ivan', 'Jorge', 'Leonardo', 'Luciano', 'Maurício', 'Nilton', 'Osvaldo', 'Rafael', 'Ricardo', 'Samuel', 'Thiago', 'Valdir', 'Vinícius', 'William']];
const SOBRENOMES = ['Almeida', 'Amaral', 'Azevedo', 'Barbosa', 'Borges', 'Braga', 'Cardoso', 'Carvalho', 'Cavalcanti', 'Coelho', 'Cunha', 'Farias', 'Ferraz', 'Figueiredo', 'Fonseca', 'Garcia', 'Gomes', 'Leal', 'Machado', 'Martins', 'Medeiros', 'Moraes', 'Moreira', 'Nogueira', 'Oliveira', 'Pacheco', 'Peixoto', 'Pereira', 'Pinto', 'Queiroz', 'Rezende', 'Ribas', 'Sales', 'Santana', 'Santos', 'Schmidt', 'Siqueira', 'Soares', 'Tavares', 'Vasconcelos', 'Xavier'];
const INICIAIS = 'ABCDEFGHJLMNOPRSTV';
const hm = (h, m) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
const br = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const reais = (v) => `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ---------- estado de uma criação ----------
function contexto(relogio) {
  const agora = relogio(), agoraMs = agora.getTime(), hoje = R.hojeBR(agora);
  const f = Falso.criar({ relogio }), db = Banco.abrir(':memory:');
  const dia = (n) => R.somaDias(hoje, n);
  const antes = (d, n) => { let r = n; while (r > 0) { d = R.somaDias(d, -1); if (R.diaUtil(d)) r--; } return d; };       // n dias úteis antes do dia d
  // util(n): hoje + n dias úteis; n negativo volta n dias úteis.
  const util = (n) => (n >= 0 ? R.somaUteis(hoje, n) : antes(hoje, -n));
  // recente(n): o dia de n dias atrás ou, se ele não for útil, o dia útil anterior.
  const recente = (n) => { let d = dia(-n); while (!R.diaUtil(d)) d = R.somaDias(d, -1); return d; };
  const iso = (ms) => new Date(ms).toISOString();
  const ms = (d, hhmm) => Date.parse(`${d}T${hhmm}:00-03:00`);
  const as = (d, hhmm) => iso(ms(d, hhmm));
  // O que "já aconteceu hoje" (10:42, 14:02…) nunca fica no futuro: quando o exemplo é criado antes das 14:05, o dia até
  // essa hora é espremido, na mesma ordem, entre a meia-noite e agora.
  const meiaNoite = ms(hoje, '00:00'), ancora = ms(hoje, '14:05');
  const jaHoje = (hhmm) => { const t = ms(hoje, hhmm); return iso(agoraMs >= ancora ? Math.min(t, agoraMs) : meiaNoite + Math.round((Math.min(t, ancora) - meiaNoite) * (agoraMs - meiaNoite) / (ancora - meiaNoite))); };
  // em(d, hh:mm): instante de algo que já aconteceu (dia passado, ou hoje até agora).
  const em = (d, hhmm) => (d >= hoje ? jaHoje(hhmm) : as(d, hhmm));
  const ha = (minutos) => iso(agoraMs - Math.round(minutos) * 60000);
  // Meses: mesDe(-1) é o mês passado ('AAAA-MM'); diaDoMes(mes, 31) nunca passa do último dia; somaMeses conserva o dia.
  const mesDe = (n, base = hoje) => { const t = Number(base.slice(0, 4)) * 12 + Number(base.slice(5, 7)) - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
  const diaDoMes = (mes, d) => `${mes}-${String(Math.min(d, new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate())).padStart(2, '0')}`;
  const somaMeses = (d, n) => diaDoMes(mesDe(n, d), Number(d.slice(8, 10)));
  // O que a vitrine mostra "neste mês" (página 20: a parcela recebida, o repasse feito, a parcela a receber) tem de cair no mês
  // de hoje em qualquer dia, também nos primeiros e nos últimos. desteMes(d): o dia d que já passou, se é deste mês; senão o
  // primeiro dia útil deste mês, se já chegou, ou hoje. ateOFimDoMes(d): o dia d que ainda vem, sem passar do último dia do mês.
  const primeiroDoMes = `${hoje.slice(0, 7)}-01`, ultimoDoMes = diaDoMes(hoje.slice(0, 7), 31);
  const primeiroUtil = R.diaUtil(primeiroDoMes) ? primeiroDoMes : R.somaUteis(primeiroDoMes, 1);
  const desteMes = (d) => (d >= primeiroDoMes ? d : primeiroUtil <= hoje ? primeiroUtil : hoje);
  const ateOFimDoMes = (d) => (d <= ultimoDoMes ? d : ultimoDoMes);
  // A parceira nova (Bom Crédito, página 21: "nova parceira") começou a indicar neste mês. O caso mais antigo dela tem NOVA_DIAS
  // dias úteis; quando essa idade passaria do começo do mês, o que ela fez é espremido, na mesma ordem, entre a meia-noite do
  // dia 1º e agora (como jaHoje faz com o dia). Nos outros dias, nada muda.
  const inicioDoMes = ms(primeiroDoMes, '00:00'), desdeANova = ms(antes(hoje, NOVA_DIAS), '00:00');
  const daNova = (instante) => {
    const t = Date.parse(instante);
    if (desdeANova >= inicioDoMes || t > agoraMs || agoraMs <= desdeANova) return instante;
    return iso(inicioDoMes + Math.round((Math.max(t, desdeANova) - desdeANova) * (agoraMs - inicioDoMes) / (agoraMs - desdeANova)));
  };
  const P = Object.fromEntries(PERSONAS.map((p) => [p.id, p]));
  const s = { f, db, bx: f.bx, relogio, agora, agoraMs, agoraIso: iso(agoraMs), hoje, dia, util, antes, recente, iso, ms, as, em, jaHoje, ha, mesDe, diaDoMes, somaMeses, desteMes, ateOFimDoMes, daNova, P,
    empresas: {}, cnpjs: {}, casos: {}, clientes: {}, porId: new Map(), sorteio: gerador(20261207), totalDeClientes: 0, nomesUsados: 0, numerosUsados: new Set(), processos: 0, pdfs: new Map(), c: {} };
  // Número do caso no estilo do documento (SOL-2026-0981): quanto mais antigo o caso, menor o número.
  s.numero = (criadoEm, pedido, ano = criadoEm.slice(0, 4)) => {
    let n = pedido;
    if (!n) { n = Math.max(20, 989 - Math.round(R.uteisEntre(criadoEm, hoje) * 3.1)); while (s.numerosUsados.has(n)) n--; }
    s.numerosUsados.add(n);
    return `SOL-${ano}-${String(n).padStart(4, '0')}`;
  };
  // Nomes de quem não aparece no documento: sempre os mesmos, na mesma ordem.
  s.nome = () => {
    for (;;) {
      const i = s.nomesUsados++, nome = `${NOMES[i % 2][(i * 7 + 3) % 24]} ${INICIAIS[(i * 5 + 1) % INICIAIS.length]}. ${SOBRENOMES[(i * 11 + 4) % SOBRENOMES.length]}`;
      if (!s.clientes[nome]) return nome;
    }
  };
  return s;
}

// ---------- construtores (gravam direto no Bitrix24 de mentira e no banco) ----------
// Cliente pelo nome: quem já existe é reaproveitado (o mesmo cliente pode ter mais de um caso). cpf: '' = lead ainda sem CPF.
function cliente(s, nome, o = {}) {
  if (s.clientes[nome]) return s.clientes[nome];
  const n = s.totalDeClientes++;
  const cpf = o.cpf === undefined ? cpfDe(201000000 + n * 3141593) : o.cpf;
  const telefone = o.telefone || `55519${String(81000000 + ((n * 104729) % 18999999)).padStart(8, '0')}`;
  const email = o.email === undefined ? `${nome.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '')}@email.example` : o.email;
  const id = s.f.contato({ nome, cpf, telefone, email, lgpdEm: o.lgpdEm, whatsOk: o.lgpdEm ? true : undefined });
  const c = { id, nome, cpf, telefone, pastaId: 0 };
  s.clientes[nome] = c;
  return c;
}
// Pasta do caso no Drive, no padrão do Portal: Clientes/<CPF> - <Nome>/<número>. Sem cliente (defesa): Clientes/Empresa <id>/<número>.
function pastaDoCaso(s, caso) {
  if (caso.pastaId) return caso.pastaId;
  let dono;
  if (caso.cliente) {
    const c = caso.cliente;
    if (!c.pastaId) { c.pastaId = s.f.pasta(IDS.drive.Clientes, nomeArquivo(`${c.cpf || 'sem-cpf'} - ${c.nome}`)); s.f.contatos.get(c.id).UF_CRM_DX_PASTA = String(c.pastaId); }
    dono = c.pastaId;
  } else dono = s.f.pasta(IDS.drive.Clientes, `Empresa ${caso.empresaId}`);
  caso.pastaId = s.f.pasta(dono, nomeArquivo(caso.numero));
  s.f.negocios.get(caso.id).UF_CRM_DX_PASTA = String(caso.pastaId);
  return caso.pastaId;
}
// Um arquivo de verdade numa categoria da pasta do caso. PDF por padrão; word: true faz um .docx.
function arquivar(s, caso, categoria, nome, { em, word } = {}) {
  if (!caso.categorias) caso.categorias = {};
  const pasta = caso.categorias[categoria] || (caso.categorias[categoria] = s.f.pasta(pastaDoCaso(s, caso), categoria));
  let bytes = s.pdfs.get(nome);
  if (!bytes) { bytes = word ? wordMinimo([nome.replace(/\.docx$/, ''), 'Documento de exemplo do CRM DEXSATA.']) : pdfMinimo(nome.replace(/\.pdf$/, '')); s.pdfs.set(nome, bytes); }
  const id = s.f.arquivo(pasta, nomeArquivo(nome), bytes, { em });
  return { id, nome: s.f.arquivos.get(id).NAME, tamanho: bytes.length, em: em || s.agoraIso };
}
// Checklist do caso com arquivos de verdade. faltam: itens pendentes; naoAplica: { item: justificativa }; varios: { item: quantidade }.
function documentos(s, caso, lista, { em, faltam = [], naoAplica = {}, varios = {}, categoria = 'Pedido da parceira' } = {}) {
  const guardado = {};
  for (const i of R.checklist(lista)) {
    if (faltam.includes(i.item)) continue;
    if (Object.hasOwn(naoAplica, i.item)) { guardado[i.item] = { situacao: 'nao_aplica', arquivos: [], justificativa: naoAplica[i.item] }; continue; }
    const quantos = varios[i.item] || 1, arquivos = [];
    for (let k = 1; k <= quantos; k++) arquivos.push(arquivar(s, caso, categoria, `${String(i.n).padStart(2, '0')} - ${ARQUIVO_DO_ITEM[i.item] || i.item}${quantos > 1 ? ` ${k}` : ''}.pdf`, { em }));
    guardado[i.item] = { situacao: 'enviado', arquivos, justificativa: '' };
  }
  s.f.negocios.get(caso.id).UF_CRM_DX_CHECKLIST = JSON.stringify(guardado);
  caso.checklist = guardado;
  return guardado;
}
// Negócio do funil Indicações. o: { cliente, empresa, tese, numero, criado (ISO), advogado, … códigos curtos de bitrix/campos.json }.
function indicacao(s, etapa, o) {
  const { cliente: c, empresa, tese, numero, criado, advogado, titulo, ...campos } = o;
  const empresaId = empresa ? s.empresas[empresa] : undefined;
  const defesa = tese === DEF;
  const nomeDoCaso = titulo || (defesa ? `Defesa · ${campos.AUTOR || numero}` : c ? c.nome : numero);
  const id = s.f.novo('Indicações', etapa, {
    TITLE: defesa ? `${nomeDoCaso} — ${campos.TIPOACAO || 'defesa da empresa'}` : `${nomeDoCaso} — ${tese}`,
    COMPANY_ID: empresaId, CONTACT_ID: c ? c.id : undefined, ASSIGNED_BY_ID: advogado || '902', DATE_CREATE: criado,
    NUMERO: numero, TESE: tese, PROCED: PROCEDIMENTO[tese], ORIGEM: defesa ? 'Defesa manual' : empresa ? 'Indicação' : 'Cadastro manual',
    ORCSIT: COM_ORCAMENTO.includes(tese) ? 'Aguardando' : 'Não se aplica', ADVOGADO: advogado, ...campos,
  });
  const caso = { id, funil: 'Indicações', etapa, numero, titulo: nomeDoCaso, cliente: c || null, empresa: empresa || '', empresaId: empresaId || 0, tese, defesa, advogado: advogado || '', pastaId: 0, criado };
  s.casos[numero] = id;
  s.porId.set(id, caso);
  return caso;
}
// Negócio do funil Trabalhista (lead do tráfego pago do escritório; sem empresa parceira).
function trabalhista(s, etapa, o) {
  const { cliente: c, numero, criado, advogado, comercial, canal, campanha, pedidos, ...campos } = o;
  const id = s.f.novo('Trabalhista', etapa, {
    TITLE: `${c.nome} — Reclamação trabalhista`, CONTACT_ID: c.id, ASSIGNED_BY_ID: advogado || comercial || '906', DATE_CREATE: criado,
    NUMERO: numero || undefined, TESE: 'Trabalhista', ORIGEM: 'Lead de tráfego', CAMPANHA: campanha ? `${canal || 'Meta Ads'} · ${campanha}` : undefined,
    UTM_SOURCE: canal ? (canal.startsWith('Google') ? 'google' : 'meta') : undefined, UTM_CAMPAIGN: campanha || undefined,
    TIPOPED: pedidos || (campanha ? [campanha] : undefined), ADVOGADO: advogado, COMERCIAL: comercial, ...campos,
  });
  const num = numero || `TRB-${String(criado || s.hoje).slice(0, 4)}-${String(id).padStart(4, '0')}`;
  if (!numero) s.f.negocios.get(id).UF_CRM_DX_NUMERO = num;
  const caso = { id, funil: 'Trabalhista', etapa, numero: num, titulo: c.nome, cliente: c, empresa: '', empresaId: 0, tese: 'Trabalhista', advogado: advogado || '', comercial: comercial || '', pastaId: 0, criado };
  s.casos[num] = id;
  s.porId.set(id, caso);
  return caso;
}

// Nos construtores por idade, nenhuma data da cadeia passa de hoje (num sábado, "o dia útil seguinte" ainda não chegou).
const ateHoje = (s, d) => (d > s.hoje ? s.hoje : d);
// O ano do número do caso é o da criação. Só o da parceira nova pode sair do ano da idade (s.daNova a leva para o ano novo).
const anoDe = (s, parceira, criado) => (parceira === BC ? R.hojeBR(new Date(criado)).slice(0, 4) : undefined);

// Indicação de tese revisional com a cadeia de datas montada pela idade (dias úteis desde o envio) e pela etapa em que parou:
// envio → mensagem 1 → anuência (+1) → [orçamento (+2) → aprovação (+3)] → distribuição (dia útil seguinte, 07:00) → aceite → protocolo (+4).
// o: { adv, horas (aguardando há tantas horas), lembretes, semMsg1, orcamento, urgente, numero, seq, foro, processo, tribunal, banco, fase, detalhe, mov (dia), resultado, motivo, resumo }
const PASSO = { 'Rascunho': 0, 'Cancelada': 0, 'Aguardando anuência do cliente': 1, 'Cliente respondeu NÃO': 1, 'Aguardando precificação': 2, 'Orçamento para aprovar': 3, 'Orçamento recusado': 3,
  'Aguardando distribuição': 4, 'Com o advogado · conferência': 5, 'Devolvida · complementar documentos': 5, 'Reprovada': 5, 'Aprovada · em elaboração': 6,
  'Protocolada · processo ativo': 7, 'Encerrada com êxito': 7, 'Encerrada sem êxito': 7 };
function revisional(s, etapa, nome, parceira, tese, idade, o = {}) {
  const { util } = s, passo = PASSO[etapa], orc = COM_ORCAMENTO.includes(tese);
  // A parceira nova só indicou neste mês: os instantes dela passam por s.daNova (nos dias em que já cabem no mês, nada muda).
  const doMes = parceira === BC ? s.daNova : (instante) => instante, em = (d, hhmm) => doMes(s.em(d, hhmm)), ha = (minutos) => doMes(s.ha(minutos));
  const d0 = util(-idade), d = (n) => ateHoje(s, R.somaUteis(d0, n)), min = 3 + Math.floor(s.sorteio() * 50), relativo = o.horas !== undefined;
  const lista = RESUMOS[tese] || RESUMOS[VEI];
  const c = { RESUMO: o.resumo || lista[Math.floor(s.sorteio() * lista.length)], URGENTE: o.urgente || undefined, PARTECONT: o.banco || BANCOS[Math.floor(s.sorteio() * BANCOS.length)] };
  const dias = { d0 };
  let criado = em(d0, hm(9, min)), anuenciaEm = '';
  if (relativo) criado = ha(o.horas * 60 + 45);
  if (passo >= 1) {
    const envio = relativo ? ha(o.horas * 60 + 5) : em(d0, hm(10, min));
    Object.assign(c, { ENVPOR: parceira ? envia(parceira) : 'Patrícia Rocha', ENVEM: envio, ACEITESEM: parceira ? envio : undefined, ANURESP: 'Sem resposta', LEMBRETES: o.lembretes || 0 });
    if (!o.semMsg1 && parceira) c.MSG1EM = relativo ? ha(o.horas * 60) : em(d0, hm(10, min + 5));
    if (etapa === 'Cliente respondeu NÃO') { anuenciaEm = em(idade >= 1 ? d(1) : d0, hm(18, min)); Object.assign(c, { ANURESP: 'NÃO', ANUEM: anuenciaEm, LEMBRETES: 1 }); }
  }
  if (passo >= 2) { anuenciaEm = parceira ? em(d(1), hm(9, min)) : c.ENVEM; Object.assign(c, { ANURESP: 'SIM', ANUEM: anuenciaEm }); dias.anuencia = parceira ? d(1) : d0; }
  let livre = 1;                                 // dia útil (a contar do envio) em que o caso ficou livre para distribuir
  if (orc && passo >= 3) Object.assign(c, { ORCVALOR: o.orcamento || 3200, ORCSIT: etapa === 'Orçamento recusado' ? 'Recusado' : 'Enviado', ORCEM: em(d(2), hm(11, min)) });
  if (orc && passo >= 4) { c.ORCSIT = 'Aprovado'; livre = 3; dias.aprovado = d(3); }
  if (passo >= 5) { c.DISTEM = em(d(livre + 1), '07:00'); dias.dist = d(livre + 1); }
  if (passo >= 6) { Object.assign(c, { ACEITEEM: em(d(livre + 1), hm(10, min)), LIMPROT: R.somaUteis(d(livre + 1), 5) }); dias.aceite = d(livre + 1); dias.limite = c.LIMPROT; }
  if (passo >= 7) {
    const prot = d(livre + 5), foro = o.foro || FOROS[Math.floor(s.sorteio() * FOROS.length)], vara = 1 + Math.floor(s.sorteio() * 9);
    const mov = o.mov || prot;
    Object.assign(c, { PROTEM: em(prot, hm(16, min)), PROCESSO: o.processo || cnj(o.seq || 5001300 + (s.processos++) * 137, prot.slice(0, 4), 8, 21, foro[0]),
      TRIBUNAL: o.tribunal || `TJRS · ${vara}ª Vara Cível de ${foro[1]}`, VLCAUSA: o.causa || 15000 + Math.floor(s.sorteio() * 600) * 100,
      FASE: o.fase || 'Distribuído', FASEDET: o.detalhe, FASEEM: o.mov ? em(mov, hm(9, min)) : em(prot, hm(16, min)), ULTMOVEM: mov, RESULTADO: o.resultado || 'Em curso' });
    dias.prot = prot;
  }
  if (o.motivo) c.MOTENC = o.motivo;
  Object.assign(c, o.campos);
  const lgpdEm = c.ANURESP === 'SIM' ? anuenciaEm : undefined;
  const caso = indicacao(s, etapa, { cliente: cliente(s, nome, { lgpdEm }), empresa: parceira || '', tese, numero: s.numero(d0, o.numero, anoDe(s, parceira, criado)), criado, advogado: passo >= 5 ? o.adv : undefined, ...c });
  caso.dias = dias;
  caso.enviadoEm = c.ENVEM || '';
  caso.anuenciaEm = anuenciaEm;
  caso.orcamento = orc && passo >= 3 ? { valor: c.ORCVALOR, situacao: c.ORCSIT } : null;
  return caso;
}

// Defesa da empresa parceira (sem cliente final): captação ou pedido manual → precificação → orçamento (+1) → aprovação (+2) →
// documentos (+3) → distribuição (+4, 07:00) → aceite → contestação protocolada (+8). o: { autor, acao, contra, seq, foro, orcamento, adv, captada, audiencia (dia) }
const PASSO_DEFESA = { 'Captado · novo': 0, 'Não reconheço': 0, 'Arquivado': 0, 'Aguardando precificação': 1, 'Orçamento para aprovar': 2, 'Orçamento recusado': 2, 'Aprovado · enviar documentos': 3,
  'Aguardando distribuição': 4, 'Com o advogado · conferência': 5, 'Aprovada · em elaboração': 6, 'Em defesa · processo ativo': 7 };
function defesa(s, etapa, parceira, idade, o = {}) {
  const { util, antes } = s, passo = PASSO_DEFESA[etapa];
  const doMes = parceira === BC ? s.daNova : (instante) => instante, em = (d, hhmm) => doMes(s.em(d, hhmm));   // a parceira nova: ver revisional
  const d0 = util(-idade), d = (n) => ateHoje(s, R.somaUteis(d0, n)), min = 3 + Math.floor(s.sorteio() * 50), foro = o.foro || FOROS[Math.floor(s.sorteio() * FOROS.length)], vara = 1 + Math.floor(s.sorteio() * 9);
  const ar = antes(d0, 3), captada = passo === 0 || !!o.captada, criado = em(d0, captada ? hm(7, min) : hm(13, min));
  const c = {
    ORIGEM: captada ? 'Defesa captada' : 'Defesa manual', CAPTFORMA: captada ? 'IA' : 'Pedido manual', CAPTEM: captada ? criado : undefined, CONTRA: o.contra || 'CNPJ da empresa',
    // o documento que gerou a captação: o CNPJ da parceira ou o CPF do sócio, já mascarado (como a captação grava)
    DOCMONIT: captada ? (o.contra === 'Sócio' && s.pacotes[parceira].socio ? R.mascara(cpfDe(s.pacotes[parceira].socio)) : R.fmtDoc(s.cnpjs[parceira])) : undefined,
    PROCESSO: cnj(o.seq, antes(d0, 8).slice(0, 4), 8, 21, foro[0]), TRIBUNAL: `TJRS · ${vara}ª Vara Cível de ${foro[1]}`, AUTOR: o.autor, TIPOACAO: o.acao, URGENTE: passo >= 1 ? true : undefined,
  };
  const dias = { d0 };
  if (passo >= 1) Object.assign(c, { ENVPOR: envia(parceira), ENVEM: em(d0, hm(14, min)), AREM: ar, PRZDEFESA: R.somaUteis(ar, 15), AUDIENCIA: !!o.audiencia, AUDEM: o.audiencia ? s.as(o.audiencia, '14:30') : undefined,
    RESUMO: o.resumo || `${o.autor} move ação de ${String(o.acao).toLowerCase()} contra a parceira. Citação recebida em ${br(ar)}; prazo de defesa até ${br(R.somaUteis(ar, 15))}.` });
  if (passo >= 2) Object.assign(c, { ORCVALOR: o.orcamento || 2400, ORCSIT: etapa === 'Orçamento recusado' ? 'Recusado' : 'Enviado', ORCEM: em(d(1), hm(11, min)) });
  if (passo >= 3) { c.ORCSIT = 'Aprovado'; dias.aprovado = d(2); }
  if (passo >= 5) { c.DISTEM = em(d(4), '07:00'); dias.dist = d(4); }
  if (passo >= 6) { const limite = R.somaUteis(d(4), 5); Object.assign(c, { ACEITEEM: em(d(4), hm(10, min)), LIMPROT: limite < c.PRZDEFESA ? limite : c.PRZDEFESA }); dias.aceite = d(4); dias.limite = c.LIMPROT; }
  if (passo >= 7) {
    const prot = d(8), mov = o.mov || prot;
    Object.assign(c, { PROTEM: em(prot, hm(16, min)), FASE: o.fase || 'Contestação e réplica', FASEDET: o.detalhe || 'Contestação apresentada', FASEEM: o.mov ? em(mov, hm(9, min)) : em(prot, hm(16, min)), ULTMOVEM: mov, RESULTADO: 'Em curso' });
    dias.prot = prot;
  }
  Object.assign(c, o.campos);
  const caso = indicacao(s, etapa, { empresa: parceira, tese: DEF, numero: s.numero(d0, o.numero, anoDe(s, parceira, criado)), criado, advogado: passo >= 5 ? o.adv : undefined, ...c });
  caso.dias = dias;
  caso.enviadoEm = c.ENVEM || '';
  caso.prazoDefesa = c.PRZDEFESA || '';
  caso.orcamento = passo >= 2 ? { valor: c.ORCVALOR, situacao: c.ORCSIT } : null;
  return caso;
}

// Lead trabalhista com a cadeia: anúncio → qualificação pela IA Fernanda → contrato enviado (+1) → assinado (+2) → reunião (+3) →
// pasta com a advogada (+5) → conferência (+6) → protocolo (+9). o: { min (lead de há tantos minutos), contEnv, reuniao, aceite, limite, fase,
// mov (dia), resultado, acordo: [valor, parcelas], motivo, motivoDesq, vinculo, periodo, reclamada, pedidos, resumo, comercial }
const PASSO_LEAD = { 'Novo lead': 0, 'Em qualificação': 1, 'Desqualificado': 1, 'Contrato enviado': 2, 'Assinado · reunião': 3, 'Documentos pendentes': 4, 'Pasta com a advogada': 5,
  'Protocolada · processo ativo': 6, 'Encerrada com êxito ou acordo': 6, 'Encerrada sem êxito': 6 };
// Função (sem gênero, porque o nome do lead é sorteado) e as duas empresas do ramo; a posição casa uma lista com a outra.
const VINCULOS = ['Auxiliar de produção', 'Atendente de loja', 'Motorista', 'Caixa de supermercado', 'Atendente de telemarketing', 'Auxiliar de cozinha', 'Vigilante', 'Servente de obras', 'Auxiliar de enfermagem', 'Auxiliar de escritório'];
const RECLAMADAS = [['Indústria de Calçados Vale Ltda.', 'Fábrica de Móveis Araucária Ltda.'], ['Lojas Ponto Certo Ltda.', 'Comércio de Confecções Bela Vista Ltda.'],
  ['Transportadora Rota Sul Ltda.', 'Viação Coxilha Ltda.'], ['Supermercado Econômico Ltda.', 'Mercado Vila Nova Ltda.'], ['Central de Atendimento Fale Mais Ltda.', 'Contato Certo Teleatendimento Ltda.'],
  ['Restaurante Sabor da Serra Ltda.', 'Churrascaria Galpão Velho Ltda.'], ['Segurança Guardião Ltda.', 'Vigilância Sentinela Ltda.'], ['Construtora Horizonte Ltda.', 'Engenharia e Obras Planalto Ltda.'],
  ['Hospital Vale do Sol Ltda.', 'Casa de Repouso Recanto Feliz Ltda.'], ['Metalúrgica Gaúcha Ltda.', 'Distribuidora Campo Bom Ltda.']];
const INSALUBRES = [0, 5, 7, 8];   // campanha de insalubridade: só função com exposição a agente nocivo
const mesAno = (m) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;
function lead(s, etapa, nome, idade, canal, campanha, o = {}) {
  const { util, em, ha, as } = s, passo = PASSO_LEAD[etapa];
  const d0 = util(-idade), d = (n) => ateHoje(s, R.somaUteis(d0, n)), min = 3 + Math.floor(s.sorteio() * 50), k = Math.floor(s.sorteio() * VINCULOS.length);
  const criado = o.min !== undefined ? ha(o.min) : em(d0, hm(8 + Math.floor(s.sorteio() * 12), min));
  const j = campanha === 'Insalubridade' ? INSALUBRES[(k + min) % INSALUBRES.length] : (k + min + idade) % VINCULOS.length;
  const saida = s.mesDe(-1 - (k % 3), d0), entrada = s.mesDe(-14 - ((k * 13 + min * 3 + idade) % 75), saida);   // mês em que o vínculo terminou e em que começou
  const c = { RESUMO: o.resumo };
  const dias = { d0 };
  if (passo >= 1) Object.assign(c, { VINCULO: o.vinculo || `${VINCULOS[j]} · CTPS assinada`, PERIODO: o.periodo || `${mesAno(entrada)} a ${mesAno(saida)}`, RECLAMADA: o.reclamada || RECLAMADAS[j][(min >> 1) % 2] });
  if (etapa === 'Desqualificado') c.MOTDESQ = o.motivoDesq;
  if (passo >= 2) c.CONTENVEM = o.contEnv || em(d(1), hm(10, min));
  if (passo >= 3) { c.CONTASSEM = em(d(2), hm(8, min)); c.REUNIAOEM = o.reuniao || (d(3) > s.hoje ? as(d(3), '14:00') : em(d(3), '14:00')); dias.assinado = d(2); dias.reuniao = d(3); }
  if (passo >= 5) { c.DISTEM = em(d(5), hm(9, min)); c.FASEDET = 'Pendente de distribuição'; dias.dist = d(5); }
  if (passo >= 6 || o.aceite) { c.ACEITEEM = em(d(6), hm(15, min)); c.LIMPROT = o.limite || R.somaUteis(d(6), 5); dias.aceite = d(6); dias.limite = c.LIMPROT; }
  if (passo >= 6) {
    const prot = d(9), vara = 1 + Math.floor(s.sorteio() * 30), mov = o.mov || prot;
    Object.assign(c, { PROTEM: em(prot, hm(16, min)), PROCESSO: cnj(20100 + (s.processos++) * 37, prot.slice(0, 4), 5, 4, vara), TRIBUNAL: `${vara}ª Vara do Trabalho de Porto Alegre · TRT4`,
      FASEDET: o.fase || 'Distribuído', FASEEM: o.mov ? em(mov, hm(9, min)) : em(prot, hm(16, min)), ULTMOVEM: mov, RESULTADO: o.resultado || (o.acordo ? 'Acordo' : 'Em curso'), MOTENC: o.motivo });
    if (o.acordo) Object.assign(c, { ACVALOR: o.acordo[0], ACPARC: o.acordo[1], ACPERC: 30 });
    dias.prot = prot;
  }
  Object.assign(c, o.campos);
  const assinou = passo >= 3;
  const caso = trabalhista(s, etapa, {
    cliente: cliente(s, nome, assinou ? { lgpdEm: c.CONTASSEM } : { cpf: '', email: '' }), criado, advogado: passo >= 5 ? '907' : undefined, comercial: passo >= 1 || o.comercial ? '906' : undefined,
    canal, campanha, pedidos: o.pedidos, ...c,
  });
  caso.dias = dias;
  caso.reclamada = c.RECLAMADA || '';
  caso.acordo = o.acordo || null;
  return caso;
}

const paraParceira = (s, id, autorId, quando, texto) => s.f.comentario(id, `${MARCA_DEXSATA} ${texto}`, { autorId, quando });
const daParceira = (s, id, quem, quando, texto) => s.f.comentario(id, `${MARCA_PARCEIRA} ${quem}\n${texto}`, { quando });
const notaInterna = (s, id, autorId, quando, texto) => s.f.comentario(id, texto, { autorId, quando });

// Prazo no banco do app. o: { tipo, prioridade, advogado, inicio, interna, fatal, status, ciencia, cumprido, minutos, revisao…, auto, criado, criadoPor }
function prazo(s, caso, o) {
  const adv = s.P[o.advogado || caso.advogado] || {};
  const d = s.f.negocios.get(caso.id);
  return s.db.ins('prazos', {
    caso_id: caso.id, funil: caso.funil, cliente: o.cliente || caso.apelido || caso.titulo, processo: d.UF_CRM_DX_PROCESSO || '', parceira: caso.empresa || '', tese: caso.tese,
    tipo: o.tipo, nivel: R.TIPOS_PRAZO[o.tipo] || 'N3', prioridade: o.prioridade || 'P2', auto: o.auto ? 1 : 0, advogado_id: adv.id || null, advogado_nome: adv.nome || null,
    inicio: o.inicio || null, data_interna: o.interna || null, data_fatal: o.fatal || null, status: o.status || 'aberto', ciencia_em: o.ciencia || null, cumprido_em: o.cumprido || null,
    protocolo_arquivo: o.protocoloArquivo || null, protocolo_nome: o.protocoloNome || null, sem_protocolo: o.semProtocolo || null,
    revisao: o.revisao || '', revisao_arquivo: o.revisaoArquivo || null, revisao_nome: o.revisaoNome || null, revisao_nota: o.revisaoNota || null, revisao_em: o.revisaoEm || null, revisao_por: o.revisaoPor || null,
    reagendamentos: o.reagendamentos || 0, publicacao_id: o.publicacaoId || null, minutos: o.minutos || null, criado_por: o.criadoPor || (o.auto ? 'Automação' : 'Carlos Mendes'), criado_em: o.criado || s.agoraIso,
  });
}
// Evento do histórico do caso. quem: id de persona, 'ia' (Caroline), 'fernanda' ou 'auto'.
function evento(s, caso, quando, tipo, titulo, texto, quem, prazoId) {
  const p = quem === 'ia' ? { id: '0', nome: 'IA Caroline' } : quem === 'fernanda' ? { id: '0', nome: 'IA Fernanda' } : quem === 'auto' || !quem ? { id: '0', nome: 'Automação' } : s.P[quem] || { id: '0', nome: String(quem) };
  return s.db.ins('eventos', { caso_id: caso.id, prazo_id: prazoId || null, quando, quem_id: p.id, quem_nome: p.nome, tipo, titulo, texto: texto || '' });
}
// Conversa de uma IA com as mensagens: [[de, texto, quando], …].
function conversaIa(s, caso, ia, estado, mensagens, { aguardaDesde, assumidaPor, assumidaEm } = {}) {
  const ultima = mensagens.length ? mensagens[mensagens.length - 1][2] : s.agoraIso, quem = assumidaPor ? s.P[assumidaPor] : null;
  const id = s.db.ins('ia_conversas', { caso_id: caso.id, ia, cliente: caso.apelido || caso.cliente.nome, telefone: caso.cliente.telefone, estado, aguarda_desde: aguardaDesde || null,
    assumida_por_id: quem ? quem.id : null, assumida_por_nome: quem ? quem.nome : null, assumida_em: assumidaEm || null, atualizado_em: ultima });
  for (const [de, texto, quando] of mensagens) s.db.ins('ia_mensagens', { conversa_id: id, de, texto, quando });
  return id;
}

// ---------- 1. pessoas e parceiras ----------
function pessoasEParceiras(s) {
  const { f, db, dia, util, as } = s;
  for (const p of PERSONAS) {
    f.usuario({ id: p.id, nome: p.nome, cargo: p.cargo });
    db.ins('colaboradores', { bitrix_id: p.id, nome: p.nome, perfil: p.perfil, ativo: 1, criado_em: as(dia(-200), '09:00'), criado_por: 'Diretoria' });
  }
  // Termos de conformidade: em dia (RM, CJ, NR), vencendo em 2 dias (AD), vencidos (PR: valeram até o dia útil anterior, o da última
  // indicação dela — termo vencido bloqueia novas indicações) e nunca aceitos (BC: a parceira nova ainda não assinou o termo da empresa).
  const parceiras = [
    { nome: RM, codigo: 'RM', cnpj: '11222333000181', pacote: 45700, diaVenc: 10, fin: 'revisamais', termosEm: as(dia(-95), '10:14'), termosVenc: dia(270), socio: '318204977', socioNome: 'Marcelo A. Ritter' },
    { nome: CJ, codigo: 'CJ', cnpj: '12345678000195', pacote: 38850, diaVenc: 21, fin: 'creditojusto', termosEm: as(dia(-160), '15:02'), termosVenc: dia(205), socio: '402915683', socioNome: 'Juliana P. Castro' },
    { nome: AD, codigo: 'AD', cnpj: cnpjDe('274019850001'), pacote: 29700, diaVenc: 5, fin: 'agrodireito', termosEm: as(dia(-363), '11:30'), termosVenc: dia(2) },
    { nome: PR, codigo: 'PR', cnpj: cnpjDe('318847260001'), pacote: 20700, diaVenc: 1, fin: 'ponterevisional', termosEm: as(R.somaDias(util(-1), -365), '09:48'), termosVenc: util(-1), socio: '275530846', socioNome: 'Fernando L. Ponte' },
    { nome: NR, codigo: 'NR', cnpj: cnpjDe('406215730001'), pacote: 9800, diaVenc: 15, fin: 'novarevisao', termosEm: as(dia(-212), '16:40'), termosVenc: dia(153) },
    { nome: BC, codigo: 'BC', cnpj: cnpjDe('523390180001'), pacote: 4170, diaVenc: 10, fin: 'bomcredito' },
  ];
  parceiras.forEach((p, i) => {
    s.cnpjs[p.nome] = p.cnpj;
    s.empresas[p.nome] = f.empresa({ nome: p.nome, cnpj: p.cnpj, codigo: p.codigo, pacote: p.pacote, diaVenc: p.diaVenc, sitPortal: 'Ativa',
      finEmail: `financeiro@${p.fin}.example`, finWhats: `55519${String(96100000 + i * 11317)}`, termosEm: p.termosEm, termosVenc: p.termosVenc,
      // Documentos monitorados como o Portal grava ("tipo|documento|nome|papel"); a Bom Crédito, nova, ainda não cadastrou nenhum.
      monitorados: p.nome === BC ? [] : [`CNPJ|${p.cnpj}|${p.nome}|Empresa`, ...(p.socio ? [`CPF|${cpfDe(p.socio)}|${p.socioNome}|Sócio administrador`] : [])] });
  });
  s.pacotes = Object.fromEntries(parceiras.map((p) => [p.nome, p]));
}

// ---------- 2. vitrine: os registros que o documento mostra abertos (sempre os primeiros, sempre nesta ordem) ----------
function vitrine(s) {
  const { f, dia, util, as, jaHoje, ha, hoje, recente, somaMeses } = s;
  const v = {}, mais = R.somaUteis, diaDe = (iso) => R.hojeBR(new Date(iso));
  s.numerosUsados.add(970);                              // reservado para Luana T. Freitas (pág. 11)
  let d0, d1, d2, dp;

  // 1001 — Ana Carolina Prado (pág. 12 e 13)
  d0 = util(-45); d1 = mais(d0, 1); d2 = mais(d0, 2); dp = mais(d2, 4);
  const ana = cliente(s, 'Ana Carolina Prado', { cpf: cpfDe('552640118'), telefone: '5551998114420', lgpdEm: as(d1, '09:12') });
  v.ana = indicacao(s, 'Protocolada · processo ativo', {
    cliente: ana, empresa: RM, tese: VEI, numero: s.numero(d0, 674), criado: as(d0, '15:20'), advogado: '905',
    RESUMO: 'Financiamento de veículo com o Banco X: juros acima da média de mercado e capitalização mensal não pactuada. Cliente quer revisar o contrato e manter o veículo.',
    ENVPOR: envia(RM), ENVEM: as(d0, '16:05'), ACEITESEM: as(d0, '16:05'), ANURESP: 'SIM', MSG1EM: as(d0, '16:10'), ANUEM: as(d1, '09:12'), LEMBRETES: 0,
    DISTEM: as(d2, '07:00'), ACEITEEM: as(d2, '10:20'), LIMPROT: mais(d2, 5), PROTEM: as(dp, '16:41'),
    PROCESSO: cnj(5001234, dp.slice(0, 4), 8, 21, 1), TRIBUNAL: 'TJRS · 3ª Vara Cível de Porto Alegre', PARTECONT: 'Banco X S.A.', VLCAUSA: 48600,
    FASE: 'Contestação e réplica', FASEDET: 'Contestação apresentada · ré juntou contrato divergente', FASEEM: as(util(-9), '09:30'), ULTMOVEM: hoje, RESULTADO: 'Em curso',
  });
  Object.assign(v.ana, { apelido: 'Ana C. Prado', dias: { d0, anuencia: d1, dist: d2, aceite: d2, limite: mais(d2, 5), prot: dp }, anuenciaEm: as(d1, '09:12') });

  // 1002 — Marcos Antônio Silva (pág. 19)
  const marcos = cliente(s, 'Marcos Antônio Silva', { cpf: cpfDe('417330912'), telefone: '5551997340912', lgpdEm: as(util(-4), '19:42') });
  v.marcos = trabalhista(s, 'Pasta com a advogada', {
    cliente: marcos, criado: as(util(-4), '19:40'), advogado: '907', comercial: '906', canal: 'Meta Ads', campanha: 'Rescisão', pedidos: ['Rescisão', 'FGTS', 'Horas extras'],
    RESUMO: 'Auxiliar de logística dispensado sem receber a multa do FGTS. Fazia horas extras todos os dias e não tinha o intervalo intrajornada completo.',
    VINCULO: 'Auxiliar de logística · CTPS assinada', PERIODO: '03/2023 a 10/2026', RECLAMADA: 'Transportes Alfa Ltda.', TRIBUNAL: 'Porto Alegre · TRT4',
    CONTENVEM: as(util(-3), '10:00'), CONTASSEM: as(util(-2), '08:15'), REUNIAOEM: as(util(-1), '14:00'), DISTEM: jaHoje('09:30'), FASEDET: 'Pendente de distribuição',
  });
  Object.assign(v.marcos, { apelido: 'Marcos A. Silva', dias: { d0: util(-4), assinado: util(-2), reuniao: util(-1), dist: hoje }, reclamada: 'Transportes Alfa Ltda.' });

  // 1003 — Carla M. Ribeiro (pág. 11 e 24, cenário A)
  d0 = util(-1);
  const carla = cliente(s, 'Carla M. Ribeiro', { lgpdEm: as(d0, '09:12') });
  v.carla = indicacao(s, 'Com o advogado · conferência', {
    cliente: carla, empresa: RM, tese: VEI, numero: s.numero(d0, 981), criado: as(d0, '08:40'), advogado: '905',
    RESUMO: 'Financiamento veicular com parcelas em dia. Cliente pede a revisão dos juros e a retirada do seguro embutido no contrato.',
    ENVPOR: envia(RM), ENVEM: as(d0, '09:00'), ACEITESEM: as(d0, '09:00'), ANURESP: 'SIM', MSG1EM: as(d0, '09:05'), ANUEM: as(d0, '09:12'), LEMBRETES: 0,
    DISTEM: jaHoje('07:00'), PARTECONT: 'Financeira Rodobem S.A.',
  });
  Object.assign(v.carla, { dias: { d0, anuencia: d0, dist: hoje }, anuenciaEm: as(d0, '09:12') });

  // 1004 — Otávio B. Ramos (pág. 11): busca e apreensão, urgente
  d0 = util(-3);
  const otavio = cliente(s, 'Otávio B. Ramos', { lgpdEm: as(d0, '11:20') });
  v.otavio = indicacao(s, 'Com o advogado · conferência', {
    cliente: otavio, empresa: CJ, tese: BUSCA, numero: s.numero(d0, 979), criado: as(d0, '10:02'), advogado: '905', URGENTE: true,
    RESUMO: `Banco ajuizou busca e apreensão do veículo; a liminar foi cumprida em ${br(util(-2))}. Cliente quer purgar a mora e reaver o carro.`,
    ENVPOR: envia(CJ), ENVEM: as(d0, '10:30'), ACEITESEM: as(d0, '10:30'), ANURESP: 'SIM', MSG1EM: as(d0, '10:35'), ANUEM: as(d0, '11:20'), LEMBRETES: 0,
    DISTEM: as(util(-1), '07:00'), PROCESSO: cnj(5011872, util(-8).slice(0, 4), 8, 21, 8), TRIBUNAL: 'TJRS · 1ª Vara Cível de Canoas', PARTECONT: 'Banco Meridional S.A.',
  });
  Object.assign(v.otavio, { dias: { d0, anuencia: d0, dist: util(-1) }, anuenciaEm: as(d0, '11:20') });

  // 1005 — João P. Lima (pág. 15 e 24, cenário B): 72h sem responder, 2 lembretes
  const joao = cliente(s, 'João P. Lima');
  v.joao = indicacao(s, 'Aguardando anuência do cliente', {
    cliente: joao, empresa: CJ, tese: EMP, numero: s.numero(diaDe(ha(72 * 60 + 40)), 986), criado: ha(72 * 60 + 40),
    RESUMO: 'Empréstimo pessoal com juros abusivos. A Crédito Justo já fez a reclamação administrativa contra o banco, sem acordo.',
    ENVPOR: envia(CJ), ENVEM: ha(72 * 60 + 5), ACEITESEM: ha(72 * 60 + 5), ANURESP: 'Sem resposta', MSG1EM: ha(72 * 60), LEMBRETES: 2, PARTECONT: 'Banco Planalto S.A.',
  });
  Object.assign(v.joao, { dias: { d0: diaDe(ha(72 * 60 + 40)) }, enviadoEm: ha(72 * 60 + 5) });

  // 1006 — Maria A. Souza, o caso da emenda à inicial (pág. 11)
  d0 = util(-30); d1 = mais(d0, 1); d2 = mais(d0, 2); dp = mais(d2, 4);
  const maria = cliente(s, 'Maria A. Souza', { lgpdEm: as(d1, '14:10') });
  v.mariaEmenda = indicacao(s, 'Protocolada · processo ativo', {
    cliente: maria, empresa: RM, tese: EMP, numero: s.numero(d0, 772), criado: as(d0, '11:05'), advogado: '905',
    RESUMO: 'Empréstimo consignado com taxa acima da contratada. O juízo mandou emendar a inicial com o contrato e os comprovantes de renda.',
    ENVPOR: envia(RM), ENVEM: as(d0, '11:40'), ACEITESEM: as(d0, '11:40'), ANURESP: 'SIM', MSG1EM: as(d0, '11:45'), ANUEM: as(d1, '14:10'), LEMBRETES: 1,
    DISTEM: as(d2, '07:00'), ACEITEEM: as(d2, '09:15'), LIMPROT: mais(d2, 5), PROTEM: as(dp, '15:20'),
    PROCESSO: cnj(5008815, dp.slice(0, 4), 8, 21, 1), TRIBUNAL: 'TJRS · 5ª Vara Cível de Porto Alegre', PARTECONT: 'Banco Confiança S.A.', VLCAUSA: 22400,
    FASE: 'Distribuído', FASEDET: 'Emenda à inicial determinada', FASEEM: as(util(-6), '10:00'), ULTMOVEM: util(-6), RESULTADO: 'Em curso',
  });
  Object.assign(v.mariaEmenda, { dias: { d0, anuencia: d1, dist: d2, aceite: d2, limite: mais(d2, 5), prot: dp }, anuenciaEm: as(d1, '14:10') });

  // 1007 — diligência com pedido de baixa (pág. 11, "Pedido de baixa · Maria A. Souza")
  v.diligencia = f.novo('Diligências da parceira', 'Com o advogado · validando', {
    TITLE: 'Emenda à inicial · Maria A. Souza', COMPANY_ID: s.empresas[RM], ASSIGNED_BY_ID: '905', DATE_CREATE: as(util(-5), '11:10'),
    CASO: v.mariaEmenda.id, PEDIDO: 'O juízo determinou a emenda da inicial. Precisamos do contrato de empréstimo assinado, dos três últimos contracheques, do extrato do benefício e do comprovante de residência atualizado.',
    ITENS: ['Contrato de empréstimo assinado', 'Três últimos contracheques', 'Extrato do benefício (HISCON)', 'Comprovante de residência atualizado'],
    VENCE: util(3), PRZFATAL: util(5), CIENCIAEM: as(util(-5), '14:32'), CIENCIAPOR: daCasa(RM), CONCLUSAO: 'Pedido de baixa', MOTBAIXA: 'Sem contato com o cliente final',
    INFOHIST: 'Enviamos o contrato e o comprovante de residência que já tínhamos. A cliente não atende nem responde desde a semana passada.',
    RISCOEM: jaHoje('09:48'), RISCOPOR: envia(RM), DECISAO: 'Pendente', RECUSAS: 0,
  });

  // 1008 — publicação pendente (pág. 14): réplica no outro processo de Maria A. Souza
  v.diaMaria2 = util(-52);
  v.processoMaria = cnj(5007321, mais(v.diaMaria2, 6).slice(0, 4), 8, 21, 1);
  v.publicacao = f.novo('Publicações', 'Pendente', {
    TITLE: `DJE-RS · ${v.processoMaria} · Maria A. Souza`, COMPANY_ID: s.empresas[RM], DATE_CREATE: jaHoje('06:40'),
    FONTE: 'DJE-RS', PUBEM: hoje, PROCESSO: v.processoMaria, TRIBUNAL: 'TJRS · 7ª Vara Cível de Porto Alegre',
    TEXTO: 'Intime-se a parte autora para, no prazo de 15 dias, apresentar réplica à contestação e aos documentos juntados pela parte ré.',
    SUGESTAO: 'Réplica · 15 dias úteis · Dra. Beatriz Lopes · P2',
  });

  // 1009 — fatura vencida da Crédito Justo (pág. 23): o excedente que a parceira contesta no chamado CH-0234
  v.faturaVencida = f.novo('Faturas', 'Vencida', {
    TITLE: 'Pacote mensal · excedente de indicações', COMPANY_ID: s.empresas[CJ], DATE_CREATE: as(dia(-23), '08:00'), OPPORTUNITY: 3240, CURRENCY_ID: 'BRL',
    FATTIPO: 'Pacote mensal', COMPET: s.mesDe(-1), VENCE: dia(-13), REGUA: ['D-3', 'D0', 'D+3', 'D+10'],
  });

  // 1010 — chamado aberto há 3h20 (pág. 14)
  v.chamado = f.novo('Chamados', 'Aberto', {
    TITLE: 'Boleto do pacote com valor diferente do combinado', COMPANY_ID: s.empresas[CJ], DATE_CREATE: ha(200), NUMERO: 'CH-0234', DESTINO: 'Financeiro', ABERTOPOR: daCasa(CJ),
  });
  daParceira(s, v.chamado, daCasa(CJ), ha(200), 'O boleto que chegou veio com um excedente que não reconhecemos. Podem conferir quantas indicações entraram na conta?');

  // 1011 e 1012 — acordo com a Clínica Vida e a parcela 2/4 atrasada (pág. 20)
  d0 = util(-105);
  const priscila = cliente(s, 'Priscila R. Dias', { lgpdEm: as(mais(d0, 2), '09:10') });
  const acordoPriscila = recente(45);
  v.acordo = trabalhista(s, 'Protocolada · processo ativo', {
    cliente: priscila, criado: as(d0, '09:40'), advogado: '907', comercial: '906', canal: 'Meta Ads', campanha: 'Assédio', pedidos: ['Assédio', 'Rescisão'],
    RESUMO: 'Recepcionista dispensada após denunciar assédio moral. Acordo homologado em audiência.',
    VINCULO: 'Recepcionista · CTPS assinada', PERIODO: '02/2022 a 06/2026', RECLAMADA: 'Clínica Vida Ltda.', TRIBUNAL: '4ª Vara do Trabalho de Porto Alegre · TRT4',
    CONTENVEM: as(mais(d0, 1), '10:00'), CONTASSEM: as(mais(d0, 2), '09:10'), REUNIAOEM: as(mais(d0, 3), '15:00'), DISTEM: as(mais(d0, 5), '09:00'), ACEITEEM: as(mais(d0, 6), '11:00'),
    LIMPROT: mais(d0, 11), PROTEM: as(mais(d0, 9), '16:00'), PROCESSO: cnj(20417, mais(d0, 9).slice(0, 4), 5, 4, 4),
    FASEDET: 'Acordo', FASEEM: as(acordoPriscila, '15:30'), ULTMOVEM: acordoPriscila, RESULTADO: 'Acordo', ACVALOR: 12000, ACPARC: 4, ACPERC: 30,
  });
  Object.assign(v.acordo, { dias: { d0, assinado: mais(d0, 2), reuniao: mais(d0, 3), dist: mais(d0, 5), aceite: mais(d0, 6), prot: mais(d0, 9), acordo: acordoPriscila }, reclamada: 'Clínica Vida Ltda.', curta: 'Clínica Vida', acordo: [12000, 4] });
  v.parcelaAtrasada = f.novo('Faturas', 'Vencida', {
    TITLE: 'Parcela 2/4 · Priscila R. Dias × Clínica Vida', DATE_CREATE: as(acordoPriscila, '16:00'), OPPORTUNITY: 3000, CURRENCY_ID: 'BRL',
    FATTIPO: 'Parcela de acordo', CASO: v.acordo.id, PARCELA: '2/4', VENCE: dia(-2), HONOR: 900, COMPET: dia(-2).slice(0, 7),
  });

  // 1013 — defesa da Revisa Mais recebida hoje às 14:02, aguardando orçamento (pág. 14)
  d0 = util(-4);
  v.precificar = indicacao(s, 'Aguardando precificação', {
    empresa: RM, tese: DEF, numero: s.numero(hoje, 988), criado: jaHoje('13:40'), URGENTE: true, ORIGEM: 'Defesa manual', CAPTFORMA: 'Pedido manual', CONTRA: 'CNPJ da empresa',
    PROCESSO: cnj(5014420, util(-9).slice(0, 4), 8, 21, 1), TRIBUNAL: 'TJRS · 2º Juizado Especial Cível de Porto Alegre', AUTOR: 'Edson R. Farias', TIPOACAO: 'Indenização por danos morais',
    AREM: d0, PRZDEFESA: mais(d0, 15), AUDIENCIA: true, AUDEM: as(util(12), '14:30'),
    RESUMO: 'Ex-cliente da consultoria alega cobrança indevida e pede danos morais. Citação recebida pelo correio.', ENVPOR: envia(RM), ENVEM: jaHoje('14:02'),
  });
  Object.assign(v.precificar, { dias: { d0: hoje }, enviadoEm: jaHoje('14:02'), prazoDefesa: mais(d0, 15) });

  // 1014 — Joana L. Mota (pág. 11 e 14): sentença de improcedência, apelação com o supervisor
  d0 = util(-128); d1 = mais(d0, 1); d2 = mais(d0, 2); dp = mais(d2, 4);
  const joana = cliente(s, 'Joana L. Mota', { lgpdEm: as(d1, '10:00') });
  v.joana = indicacao(s, 'Protocolada · processo ativo', {
    cliente: joana, empresa: CJ, tese: VEI, numero: s.numero(d0, 131), criado: as(d0, '10:10'), advogado: '905',
    RESUMO: 'Revisional de financiamento veicular. Sentença de improcedência sem analisar a capitalização de juros.',
    ENVPOR: envia(CJ), ENVEM: as(d0, '10:40'), ACEITESEM: as(d0, '10:40'), ANURESP: 'SIM', MSG1EM: as(d0, '10:45'), ANUEM: as(d1, '10:00'), LEMBRETES: 0,
    DISTEM: as(d2, '07:00'), ACEITEEM: as(d2, '09:40'), LIMPROT: mais(d2, 5), PROTEM: as(dp, '17:05'),
    PROCESSO: cnj(5004411, dp.slice(0, 4), 8, 21, 22), TRIBUNAL: 'TJRS · 2ª Vara Cível de Pelotas', PARTECONT: 'Banco Sulamérica Financiamentos S.A.', VLCAUSA: 61300,
    FASE: 'Julgado improcedente', FASEDET: 'Sentença de improcedência · prazo de apelação em curso', FASEEM: as(util(-7), '08:10'), ULTMOVEM: util(-7), RESULTADO: 'Em curso',
  });
  Object.assign(v.joana, { dias: { d0, anuencia: d1, dist: d2, aceite: d2, limite: mais(d2, 5), prot: dp }, anuenciaEm: as(d1, '10:00') });

  // 1015 — Juliana A. Neves (pág. 17): em qualificação, pediu para falar com uma pessoa há 2h
  const juliana = cliente(s, 'Juliana A. Neves', { cpf: '', email: '' });
  v.leadHumano = trabalhista(s, 'Em qualificação', { cliente: juliana, criado: ha(150), comercial: '906', canal: 'Google Ads', campanha: 'FGTS',
    RESUMO: 'Diz que a empresa não depositou o FGTS nos últimos dois anos. Pediu para falar com uma pessoa.', VINCULO: 'Balconista · CTPS assinada', RECLAMADA: 'Farmácia Bem Viver Ltda.' });
  v.leadHumano.dias = { d0: diaDe(ha(150)) };

  // 1016 — Nelson G. Batista: o caso do prazo em atraso do Dr. Rodrigo Pires (pág. 14)
  d0 = util(-290); d1 = mais(d0, 1); d2 = mais(d0, 4); dp = mais(d2, 4);
  const nelson = cliente(s, 'Nelson G. Batista', { lgpdEm: as(d1, '10:00') });
  v.atrasado = indicacao(s, 'Protocolada · processo ativo', {
    cliente: nelson, empresa: AD, tese: AGRO, numero: s.numero(d0, 405), criado: as(d0, '09:00'), advogado: '910',
    RESUMO: 'Cédula rural com encargos acima do pactuado. Sentença favorável em execução provisória: o banco opôs embargos.', ENVPOR: envia(AD), ENVEM: as(d0, '09:30'), ACEITESEM: as(d0, '09:30'),
    ANURESP: 'SIM', MSG1EM: as(d0, '09:35'), ANUEM: as(d1, '10:00'), LEMBRETES: 0, ORCVALOR: 4800, ORCSIT: 'Aprovado', ORCEM: as(mais(d0, 2), '11:00'),
    DISTEM: as(d2, '07:00'), ACEITEEM: as(d2, '10:00'), LIMPROT: mais(d2, 5), PROTEM: as(dp, '15:00'),
    PROCESSO: cnj(5002290, dp.slice(0, 4), 8, 21, 41), TRIBUNAL: 'TJRS · Vara Cível de Cruz Alta', PARTECONT: 'Banco do Campo S.A.', VLCAUSA: 184000,
    FASE: 'Em recurso', FASEDET: 'Recurso especial pendente · embargos do banco à execução provisória', FASEEM: as(util(-9), '09:00'), ULTMOVEM: util(-9), RESULTADO: 'Em curso',
  });
  Object.assign(v.atrasado, { dias: { d0, anuencia: d1, aprovado: mais(d0, 3), dist: d2, aceite: d2, limite: mais(d2, 5), prot: dp }, anuenciaEm: as(d1, '10:00'), orcamento: { valor: 4800, situacao: 'Aprovado' } });

  // 1017 — Mateus A. Silva: contrato enviado e sem assinatura há 24h (pág. 17 e 18)
  const mateus = cliente(s, 'Mateus A. Silva', { cpf: '', email: '' });
  v.leadContrato = trabalhista(s, 'Contrato enviado', {
    cliente: mateus, criado: ha(27 * 60), comercial: '906', canal: 'Meta Ads', campanha: 'Rescisão', RESUMO: 'Dispensado sem aviso prévio e sem as verbas da rescisão.',
    VINCULO: 'Operador de empilhadeira · CTPS assinada', PERIODO: '08/2021 a 11/2026', RECLAMADA: 'Distribuidora Pampa Ltda.', CONTENVEM: ha(24 * 60),
  });
  v.leadContrato.dias = { d0: diaDe(ha(27 * 60)) };

  // 1018 — folha de salários agendada (pág. 22)
  v.despesaAgendada = f.novo('Despesas', 'Agendada', {
    TITLE: 'Folha de salários', DATE_CREATE: as(dia(-4), '09:00'), OPPORTUNITY: 78400, CURRENCY_ID: 'BRL',
    DESPCAT: 'Folha e encargos', FAVOREC: 'Equipe (14)', RECORR: 'Mensal', COMPET: util(2).slice(0, 7), VENCE: util(2), PAGOEM: util(2), DESPORIG: 'Folha',
  });

  // 1019 e 1020 — Sérgio T. Lima: acordo com a Mercado Bom Preço, parcela 4/6 recebida e ainda não repassada (pág. 20)
  d0 = util(-150);
  const sergio = cliente(s, 'Sérgio T. Lima', { lgpdEm: as(mais(d0, 2), '09:00') });
  const acordoSergio = recente(108);
  v.repasse = trabalhista(s, 'Protocolada · processo ativo', {
    cliente: sergio, criado: as(d0, '11:00'), advogado: '907', comercial: '906', canal: 'Google Ads', campanha: 'Horas extras', pedidos: ['Horas extras', 'Rescisão'],
    RESUMO: 'Repositor com horas extras habituais não pagas. Acordo em seis parcelas homologado.',
    VINCULO: 'Repositor · CTPS assinada', PERIODO: '05/2020 a 03/2026', RECLAMADA: 'Mercado Bom Preço Ltda.', TRIBUNAL: '12ª Vara do Trabalho de Porto Alegre · TRT4',
    CONTENVEM: as(mais(d0, 1), '10:00'), CONTASSEM: as(mais(d0, 2), '09:00'), REUNIAOEM: as(mais(d0, 3), '15:00'), DISTEM: as(mais(d0, 5), '09:00'), ACEITEEM: as(mais(d0, 6), '11:00'),
    LIMPROT: mais(d0, 11), PROTEM: as(mais(d0, 9), '16:00'), PROCESSO: cnj(20933, mais(d0, 9).slice(0, 4), 5, 4, 12),
    FASEDET: 'Acordo', FASEEM: as(acordoSergio, '15:30'), ULTMOVEM: acordoSergio, RESULTADO: 'Acordo', ACVALOR: 18000, ACPARC: 6, ACPERC: 30,
  });
  // A 4/6 entrou no último dia útil, mas sempre dentro deste mês (no primeiro dia útil do mês, entrou hoje): a pílula "Recebidas"
  // e a remuneração do mês (pág. 20) contam com ela em qualquer dia.
  const recebida = s.desteMes(util(-1));
  Object.assign(v.repasse, { dias: { d0, assinado: mais(d0, 2), reuniao: mais(d0, 3), dist: mais(d0, 5), aceite: mais(d0, 6), prot: mais(d0, 9), acordo: acordoSergio, parcela: recebida }, reclamada: 'Mercado Bom Preço Ltda.', curta: 'Mercado Bom Preço', acordo: [18000, 6] });
  v.parcelaRepasse = f.novo('Faturas', 'Recebida · aguardando repasse', {
    TITLE: 'Parcela 4/6 · Sérgio T. Lima × Mercado Bom Preço', DATE_CREATE: as(acordoSergio, '16:00'), OPPORTUNITY: 3000, CURRENCY_ID: 'BRL',
    FATTIPO: 'Parcela de acordo', CASO: v.repasse.id, PARCELA: '4/6', VENCE: recebida, HONOR: 900, COMPET: recebida.slice(0, 7), PAGOEM: recebida, RECEBEM: recebida, VLPAGO: 3000,
  });

  // 1021 e 1022 — José P. Lima: a Revisa Mais entregou hoje os documentos da emenda (pág. 11, "Retornos das parceiras")
  d0 = util(-22); d1 = mais(d0, 1); d2 = mais(d0, 2); dp = mais(d2, 4);
  const jose = cliente(s, 'José P. Lima', { lgpdEm: as(d1, '10:00') });
  v.retorno = indicacao(s, 'Protocolada · processo ativo', {
    cliente: jose, empresa: RM, tese: EMP, numero: s.numero(d0, 824), criado: as(d0, '10:00'), advogado: '905',
    RESUMO: 'Empréstimo pessoal com seguro embutido. O juízo pediu comprovação de renda para a gratuidade.', ENVPOR: envia(RM), ENVEM: as(d0, '10:30'), ACEITESEM: as(d0, '10:30'),
    ANURESP: 'SIM', MSG1EM: as(d0, '10:35'), ANUEM: as(d1, '10:00'), LEMBRETES: 0, DISTEM: as(d2, '07:00'), ACEITEEM: as(d2, '09:00'), LIMPROT: mais(d2, 5), PROTEM: as(dp, '16:00'),
    PROCESSO: cnj(5010077, dp.slice(0, 4), 8, 21, 1), TRIBUNAL: 'TJRS · 8ª Vara Cível de Porto Alegre', PARTECONT: 'Financeira Aurora S.A.', VLCAUSA: 17800,
    FASE: 'Distribuído', FASEDET: 'Emenda à inicial determinada', FASEEM: as(util(-4), '10:00'), ULTMOVEM: util(-4), RESULTADO: 'Em curso',
  });
  Object.assign(v.retorno, { dias: { d0, anuencia: d1, dist: d2, aceite: d2, limite: mais(d2, 5), prot: dp }, anuenciaEm: as(d1, '10:00') });
  v.diligenciaEntregue = f.novo('Diligências da parceira', 'Com o advogado · validando', {
    TITLE: 'Emenda à inicial · José P. Lima', COMPANY_ID: s.empresas[RM], ASSIGNED_BY_ID: '905', DATE_CREATE: as(util(-3), '10:20'),
    CASO: v.retorno.id, PEDIDO: 'Para a emenda à inicial, envie a CTPS e os extratos bancários dos últimos três meses do cliente.', ITENS: ['CTPS (física ou digital)', 'Extratos bancários dos últimos 3 meses'],
    VENCE: util(2), PRZFATAL: util(6), CIENCIAEM: as(util(-3), '13:05'), CIENCIAPOR: daCasa(RM), CONCLUSAO: 'Entrega dos documentos', DECISAO: 'Pendente', RECUSAS: 0,
  });
  s.v = v;
  return v;
}

// ---------- 3. funil Indicações: todas as etapas ----------
function indicacoes(s, v) {
  const { util, hoje, dia, as, em } = s, c = s.c;
  const rev = (etapa, nome, parceira, tese, idade, o) => revisional(s, etapa, nome || s.nome(), parceira, tese, idade, o);
  const def = (etapa, parceira, idade, o) => defesa(s, etapa, parceira, idade, o);

  c.rascunhos = [rev('Rascunho', 'Helena R. Duarte', RM, VEI, 0), rev('Rascunho', null, BC, EMP, 2)];
  c.captados = [
    def('Captado · novo', AD, 1, { autor: 'Cooperativa Vale Verde', acao: 'Cobrança', seq: 5013402 }),
    def('Captado · novo', CJ, 0, { autor: 'Rogério M. Dutra', acao: 'Indenização por danos morais', contra: 'Sócio', seq: 5013517 }),
  ];
  // Aguardando anuência: João P. Lima (vitrine, 72h) e Bruno C. Viana (26h, 1 lembrete) — os dois pedidos que a tela da IA mostra.
  c.bruno = rev('Aguardando anuência do cliente', 'Bruno C. Viana', RM, VEI, 1, { horas: 26, lembretes: 1 });
  c.bruna = rev('Aguardando precificação', 'Bruna K. Dias', RM, IMO, 2);
  c.precificar = [v.precificar, c.bruna, rev('Aguardando precificação', null, CJ, EXI, 1)];
  c.orcar = [
    rev('Orçamento para aprovar', 'Renato V. Guimarães', AD, AGRO, 5, { orcamento: 5200 }),
    def('Orçamento para aprovar', PR, 2, { autor: 'Elaine T. Borba', acao: 'Rescisão contratual', seq: 5013120, orcamento: 2600 }),
  ];
  c.aprovadas = [
    def('Aprovado · enviar documentos', CJ, 3, { autor: 'Marta I. Fonseca', acao: 'Rescisão contratual', contra: 'Sócio', seq: 5012001, orcamento: 2400 }),
    def('Aprovado · enviar documentos', PR, 2, { autor: 'Condomínio Solar das Acácias', acao: 'Cobrança', seq: 5012544, orcamento: 1900, audiencia: util(9) }),
  ];
  // Aguardando distribuição: o que ficou livre depois da distribuição das 07:00 de hoje.
  c.distribuir = [
    rev('Aguardando distribuição', 'Vitória N. Lacerda', PR, EMP, 1), rev('Aguardando distribuição', null, RM, VEI, 1), rev('Aguardando distribuição', null, CJ, VEI, 1, { urgente: true }),
    rev('Aguardando distribuição', null, CJ, EMP, 1), rev('Aguardando distribuição', null, BC, VEI, 1), rev('Aguardando distribuição', null, CJ, EMP, 1),
    rev('Aguardando distribuição', null, RM, IMO, 3, { orcamento: 3200 }),
    rev('Aguardando distribuição', 'Eduardo S. Brandão', '', EMP, 1),          // cadastro manual do escritório: sem parceira e sem orçamento
  ];
  c.conferencia = [v.carla, v.otavio,
    rev('Com o advogado · conferência', null, PR, EMP, 2, { adv: '908' }), rev('Com o advogado · conferência', null, BC, VEI, 2, { adv: '909' }), rev('Com o advogado · conferência', null, BC, EMP, 2, { adv: '910' })];
  c.devolvidas = [rev('Devolvida · complementar documentos', 'Gustavo H. Teixeira', PR, VEI, 5, { adv: '908' }), rev('Devolvida · complementar documentos', null, CJ, EMP, 4, { adv: '910' })];
  // Aprovada · em elaboração: a petição inicial tem de ser protocolada até o limite (5 dias úteis depois do aceite).
  c.luana = rev('Aprovada · em elaboração', 'Luana T. Freitas', PR, EMP, 5, { adv: '905', numero: 970 });
  c.elaboracao = [c.luana, rev('Aprovada · em elaboração', null, RM, VEI, 3, { adv: '905' }), rev('Aprovada · em elaboração', null, CJ, VEI, 4, { adv: '908' }),
    rev('Aprovada · em elaboração', null, RM, EMP, 6, { adv: '909' }), rev('Aprovada · em elaboração', null, CJ, BUSCA, 7, { adv: '910', urgente: true }), rev('Aprovada · em elaboração', null, NR, VEI, 9, { adv: '910' })];

  // Protocolada · processo ativo. [nome, parceira, tese, idade em dias úteis, advogado, { fase, detalhe, mov, … }]
  const ano = (idade) => R.somaUteis(util(-idade), 6).slice(0, 4);
  const ativos = [
    ['Lia F. Couto', CJ, VEI, 96, '905', { fase: 'Citação', detalhe: 'Aguardando a citação do banco', mov: dia(-61), banco: 'Banco Atlântico S.A.' }],
    ['Marcos V. Teles', RM, VEI, 110, '905', { fase: 'Instrução e provas', detalhe: 'Intimação para especificar provas', mov: util(-3), processo: cnj(5009876, ano(110), 8, 21, 10), tribunal: 'TJRS · 4ª Vara Cível de Caxias do Sul' }],
    ['Vera L. Campos', RM, EMP, 75, '905', { fase: 'Instrução e provas', detalhe: 'Audiência de instrução designada', mov: util(-10), campos: { AUDIENCIA: true, AUDEM: as(util(1), '10:00') } }],
    ['Paulo R. Antunes', CJ, VEI, 380, '905', { fase: 'Em recurso', detalhe: 'Recurso especial interposto · contrarrazões ao recurso do banco', mov: util(-2), numero: 233, processo: cnj(5003456, ano(380), 8, 24, 23), tribunal: 'TJSC · 3ª Câmara de Direito Comercial' }],
    ['Maria A. Souza', RM, VEI, 52, '905', { fase: 'Contestação e réplica', detalhe: 'Contestação apresentada pelo banco', mov: hoje, processo: v.processoMaria, tribunal: 'TJRS · 7ª Vara Cível de Porto Alegre' }],
    [null, RM, VEI, 12, '905', { fase: 'Distribuído' }], [null, CJ, EMP, 18, '905', { fase: 'Contestação e réplica', detalhe: 'Contestação apresentada pelo banco', mov: hoje }], [null, PR, VEI, 34, '905', { fase: 'Citação', mov: util(-14) }],
    [null, RM, EMP, 41, '905', { fase: 'Contestação e réplica', mov: util(-11) }], [null, NR, VEI, 58, '905', { fase: 'Contestação e réplica', mov: util(-20) }],
    [null, RM, IMO, 66, '905', { fase: 'Instrução e provas', mov: util(-8), orcamento: 3900 }], [null, CJ, VEI, 83, '905', { fase: 'Julgado procedente', detalhe: 'Sentença de procedência parcial', mov: util(-15) }],
    ['Felipe A. Nunes', RM, VEI, 60, '908', { fase: 'Instrução e provas', detalhe: 'Intimação para especificar provas', mov: hoje }],
    [null, CJ, VEI, 10, '908', { fase: 'Distribuído' }], [null, AD, EMP, 16, '908', { fase: 'Distribuído' }], [null, PR, EMP, 28, '908', { fase: 'Citação', mov: util(-9) }],
    [null, RM, VEI, 44, '908', { fase: 'Contestação e réplica', mov: util(-6) }], [null, NR, VEI, 190, '908', { fase: 'Instrução e provas', detalhe: 'Perícia grafotécnica deferida · recurso especial pendente no agravo da tutela', mov: util(-18) }],
    [null, CJ, EMP, 125, '908', { fase: 'Citação', detalhe: 'Carta de citação devolvida', mov: dia(-75) }],
    [null, RM, VEI, 11, '909', { fase: 'Distribuído' }], [null, CJ, VEI, 22, '909', { fase: 'Citação', mov: util(-7) }], [null, RM, EMP, 37, '909', { fase: 'Contestação e réplica', mov: util(-4) }],
    [null, PR, VEI, 49, '909', { fase: 'Distribuído', detalhe: 'Emenda à inicial determinada', mov: util(-8) }], ['Clara B. Fontoura', CJ, VEI, 63, '909', { fase: 'Em recurso', detalhe: 'Apelação do banco · contrarrazões', mov: hoje }],
    [null, RM, VEI, 90, '909', { fase: 'Julgado procedente', detalhe: 'Sentença de procedência · apelação do banco', mov: util(-30) }], [null, AD, AGRO, 118, '909', { fase: 'Instrução e provas', detalhe: 'Perícia contábil pendente', mov: dia(-64), orcamento: 2000 }],
    ['Sandra M. Vieira', CJ, EMP, 95, '910', { fase: 'Julgado improcedente', detalhe: 'Sentença de improcedência publicada', mov: hoje }],
    [null, RM, VEI, 14, '910', { fase: 'Distribuído' }], [null, PR, EMP, 31, '910', { fase: 'Citação', mov: util(-12) }], [null, RM, VEI, 55, '910', { fase: 'Contestação e réplica', mov: util(-5) }],
    [null, NR, EMP, 77, '910', { fase: 'Instrução e provas', mov: util(-16) }], [null, AD, AGRO, 132, '910', { fase: 'Citação', detalhe: 'Aguardando retorno da carta precatória', mov: dia(-90), orcamento: 3000 }],
  ];
  c.novosAtivos = ativos.map(([nome, parceira, tese, idade, adv, o]) => rev('Protocolada · processo ativo', nome, parceira, tese, idade, { adv, ...o }));
  [c.lia, c.marcosTeles, c.vera, c.paulo, c.maria2] = c.novosAtivos;
  const doNome = (nome) => c.novosAtivos.find((x) => x.titulo === nome);
  c.felipe = doNome('Felipe A. Nunes'); c.clara = doNome('Clara B. Fontoura'); c.sandra = doNome('Sandra M. Vieira');
  c.ativos = [v.ana, v.mariaEmenda, v.joana, v.atrasado, v.retorno, ...c.novosAtivos];
  c.parados = c.novosAtivos.filter((x) => s.f.negocios.get(x.id).UF_CRM_DX_ULTMOVEM <= dia(-60));
  s.f.negocios.get(v.publicacao).UF_CRM_DX_CASO = String(c.maria2.id);

  // Em defesa · processo ativo: contestação protocolada, com prazo de defesa e audiência.
  c.defesas = [
    def('Em defesa · processo ativo', AD, 12, { autor: 'Sementes Pampa Ltda.', acao: 'Cobrança', seq: 5013388, orcamento: 1120, adv: '909' }),
    def('Em defesa · processo ativo', CJ, 24, { autor: 'Regina C. Moura', acao: 'Indenização por danos morais', seq: 5010342, orcamento: 2480, adv: '908', fase: 'Instrução e provas', detalhe: 'Audiência de conciliação designada', mov: util(-6), audiencia: util(6) }),
    def('Em defesa · processo ativo', PR, 30, { autor: 'Anderson L. Pacheco', acao: 'Rescisão contratual', contra: 'Sócio', seq: 5009127, orcamento: 4200, adv: '910', mov: util(-13) }),
    def('Em defesa · processo ativo', RM, 48, { autor: 'Paulo S. Medeiros', acao: 'Indenização por danos materiais', seq: 5006120, orcamento: 4800, adv: '908', fase: 'Instrução e provas', detalhe: 'Réplica do autor juntada', mov: util(-12), audiencia: util(14) }),
  ];

  c.encerradas = [
    rev('Encerrada com êxito', 'Rosana P. Azevedo', RM, VEI, 160, { adv: '909', fase: 'Acordo homologado', resultado: 'Acordo', motivo: 'Acordo homologado com redução do saldo devedor.', mov: util(-20) }),
    rev('Encerrada com êxito', null, CJ, EMP, 175, { adv: '905', fase: 'Julgado procedente', resultado: 'Com êxito', motivo: 'Sentença de procedência transitada em julgado: juros limitados à média de mercado.', mov: util(-35) }),
    rev('Encerrada com êxito', null, PR, VEI, 190, { adv: '908', fase: 'Arquivado', resultado: 'Com êxito', motivo: 'Cumprimento de sentença concluído; valores levantados pelo cliente.', mov: util(-50) }),
    rev('Encerrada sem êxito', 'Cláudio M. Barros', CJ, VEI, 170, { adv: '909', fase: 'Arquivado', resultado: 'Sem êxito', motivo: 'Improcedência mantida em grau de recurso.', mov: util(-28) }),
    rev('Encerrada sem êxito', null, NR, EMP, 150, { adv: '910', fase: 'Arquivado', resultado: 'Sem êxito', motivo: 'Cliente desistiu da ação depois da citação.', mov: util(-40) }),
  ];
  c.lia2 = rev('Cliente respondeu NÃO', 'Lia S. Prates', CJ, EMP, 2);
  c.naos = [c.lia2, rev('Cliente respondeu NÃO', null, RM, VEI, 6)];
  c.recusados = [
    rev('Orçamento recusado', 'Ivone C. Marques', NR, EXI, 14, { orcamento: 1900, motivo: 'Recusa do orçamento: Preço' }),
    def('Orçamento recusado', BC, 9, { autor: 'Loja Estrela Móveis Ltda.', acao: 'Cobrança', seq: 5011730, orcamento: 3600, campos: { MOTENC: 'Recusa do orçamento: Prazo — a audiência é antes da data proposta' } }),
  ];
  c.reprovadas = [
    rev('Reprovada', 'Wagner L. Sampaio', NR, VEI, 18, { adv: '910', motivo: 'Contrato quitado há mais de cinco anos: pretensão prescrita.' }),
    rev('Reprovada', null, AD, EMP, 25, { adv: '908', motivo: 'Os documentos não comprovam a cobrança que o cliente quer discutir.' }),
  ];
  c.canceladas = [
    rev('Cancelada', 'Débora F. Antunes', BC, VEI, 9, { motivo: 'Cancelada pela parceira antes do envio.' }),
    rev('Cancelada', null, RM, EMP, 30, { motivo: 'Indicação em duplicidade: o cliente já tem caso no escritório.' }),
  ];
  def('Não reconheço', PR, 11, { autor: 'Banco Atlântico S.A.', acao: 'Execução de título extrajudicial', contra: 'Sócio', seq: 5009903 });
  def('Não reconheço', RM, 20, { autor: 'Município de Canoas', acao: 'Execução fiscal', seq: 5008466 });
  def('Arquivado', CJ, 22, { autor: 'Fazenda Pública do Estado', acao: 'Execução fiscal', seq: 5007708 });
  def('Arquivado', AD, 40, { autor: 'Agropecuária Três Irmãos Ltda.', acao: 'Cobrança', seq: 5005219 });

  // Conversa com a parceira (com as marcas que o Portal lê) e anotações internas.
  const fim = (caso, n, hhmm) => { const t = em(R.somaUteis(caso.dias.d0, n) > hoje ? hoje : R.somaUteis(caso.dias.d0, n), hhmm); return caso.empresa === BC ? s.daNova(t) : t; };
  const [dev1, dev2] = c.devolvidas;
  paraParceira(s, dev1.id, '908', fim(dev1, 3, '11:20'), 'A pasta foi devolvida para complementação de documentos.\nOrientação do advogado: O contrato de financiamento veio sem a página das assinaturas e falta o extrato com as parcelas pagas.\nDepois de anexar o que falta, envie os documentos de novo pelo Portal.');
  daParceira(s, dev1.id, daCasa(PR), fim(dev1, 4, '09:15'), 'Recebido. Já pedimos ao cliente a via completa do contrato; o extrato enviamos até amanhã.');
  paraParceira(s, dev2.id, '910', fim(dev2, 3, '15:40'), 'A pasta foi devolvida para complementação de documentos.\nOrientação do advogado: A procuração está sem assinatura e o comprovante de residência tem mais de 90 dias.\nDepois de anexar o que falta, envie os documentos de novo pelo Portal.');
  for (const r of c.reprovadas) paraParceira(s, r.id, r.advogado, fim(r, 3, '16:10'), `A indicação foi reprovada pelo escritório. Motivo: ${s.f.negocios.get(r.id).UF_CRM_DX_MOTENC}`);
  for (const o of [...c.orcar, ...c.aprovadas, ...c.recusados]) paraParceira(s, o.id, '902', fim(o, o.defesa ? 1 : 2, '11:30'), `O orçamento deste caso está disponível: ${reais(o.orcamento.valor)}. Aprove ou recuse o orçamento no Portal para o caso seguir.`);
  for (const n of c.naos) paraParceira(s, n.id, '903', fim(n, 1, '18:30'), MSG_ANUENCIA_NAO);
  daParceira(s, c.bruna.id, daCasa(RM), fim(c.bruna, 1, '10:05'), 'A cliente tem urgência: o banco marcou o leilão do imóvel. Conseguem passar o orçamento ainda hoje?');
  notaInterna(s, c.bruna.id, '903', fim(c.bruna, 1, '10:40'), 'Pedi prioridade ao Carlos na precificação: há leilão do imóvel marcado.');
  notaInterna(s, v.otavio.id, '903', s.jaHoje('08:50'), 'O cliente ligou duas vezes hoje cedo. Conferência da pasta com prioridade.');
  paraParceira(s, v.ana.id, '905', as(util(-16), '10:05'), 'Para o pedido de gratuidade, precisamos da declaração de hipossuficiência atualizada e assinada pela cliente.');
  daParceira(s, v.ana.id, daCasa(RM), as(util(-13), '11:02'), 'Segue a declaração de hipossuficiência assinada. Está na pasta, em "Retornos da parceira".');
  notaInterna(s, v.ana.id, '905', as(util(-9), '09:45'), 'A ré juntou contrato com taxa diferente da cobrada. Avaliar perícia contábil na réplica.');
  daParceira(s, v.mariaEmenda.id, daCasa(RM), s.jaHoje('09:50'), 'Não conseguimos contato com a cliente. Enviamos o que temos e pedimos a baixa da diligência, com o termo de risco assinado.');
}

// ---------- 4. funil Trabalhista: leads do tráfego pago, do anúncio ao acordo ----------
function trabalhistas(s, v) {
  const { util, hoje, as, jaHoje, recente } = s, c = s.c;
  const novo = (etapa, nome, idade, canal, campanha, o) => lead(s, etapa, nome || s.nome(), idade, canal, campanha, o);
  const META = 'Meta Ads', GOOGLE = 'Google Ads';

  c.novos = [
    novo('Novo lead', 'Carlos E. Souza', 0, META, 'Rescisão', { min: 3 }), novo('Novo lead', 'Tatiane M. Rocha', 0, GOOGLE, 'Horas extras', { min: 12 }),
    novo('Novo lead', null, 0, META, 'FGTS', { min: 47 }), novo('Novo lead', null, 0, GOOGLE, 'Insalubridade', { min: 95 }),
    novo('Novo lead', 'Taís M. Rocha', 2, META, 'Rescisão', { resumo: 'Não respondeu às mensagens da IA Fernanda.' }),
  ];
  c.qualificando = [v.leadHumano,
    novo('Em qualificação', 'Douglas F. Lima', 0, META, 'Rescisão', { min: 60, resumo: 'Dispensado há dois meses; diz que não recebeu as verbas da rescisão.' }),
    novo('Em qualificação', null, 1, GOOGLE, 'Horas extras'), novo('Em qualificação', null, 1, META, 'Vínculo sem registro', { vinculo: 'Entregas de moto · sem registro em CTPS', reclamada: 'Expresso Tele-Entregas Ltda.' })];
  c.contratos = [v.leadContrato,
    novo('Contrato enviado', 'Paulo T. Ramos', 1, GOOGLE, 'Insalubridade', { contEnv: jaHoje('09:10') }), novo('Contrato enviado', null, 2, META, 'Rescisão'), novo('Contrato enviado', null, 4, META, 'Horas extras')];
  c.reunioes = [
    novo('Assinado · reunião', 'Paula R. Dias', 3, META, 'Assédio', { reuniao: as(hoje, '14:00') }), novo('Assinado · reunião', null, 2, GOOGLE, 'Rescisão', { reuniao: as(util(1), '10:00') }),
    novo('Assinado · reunião', null, 2, META, 'FGTS', { reuniao: as(util(1), '15:30') }), novo('Assinado · reunião', null, 2, META, 'Rescisão', { reuniao: as(util(2), '11:00') })];
  c.docs = [
    novo('Documentos pendentes', 'Diego F. Lima', 7, META, 'Rescisão'), novo('Documentos pendentes', 'Rebeca S. Costa', 6, GOOGLE, 'Horas extras'),
    novo('Documentos pendentes', null, 5, META, 'FGTS'), novo('Documentos pendentes', null, 9, GOOGLE, 'Insalubridade'), novo('Documentos pendentes', null, 12, META, 'Rescisão')];
  c.renataCosta = novo('Pasta com a advogada', 'Renata S. Costa', 7, GOOGLE, 'Horas extras', { aceite: true, limite: util(4) });
  c.pastas = [v.marcos, c.renataCosta, novo('Pasta com a advogada', null, 6, META, 'Rescisão')];

  // Protocolada, por fase do processo. Os acordos têm as parcelas no funil Faturas (ver financeiro()).
  const ativo = (nome, idade, canal, campanha, fase, o) => novo('Protocolada · processo ativo', nome, idade, canal, campanha, { fase, ...o });
  c.trabAtivos = [
    ativo(null, 12, META, 'Rescisão', 'Distribuído'), ativo(null, 15, GOOGLE, 'Horas extras', 'Distribuído'), ativo(null, 19, META, 'FGTS', 'Distribuído'),
    ativo(null, 34, META, 'Rescisão', 'Audiência inicial', { mov: util(-6), campos: { AUDIENCIA: true, AUDEM: as(util(3), '09:30') } }),
    ativo(null, 38, GOOGLE, 'Insalubridade', 'Audiência inicial', { mov: util(-9), campos: { AUDIENCIA: true, AUDEM: as(util(6), '13:40') } }),
    ativo(null, 45, META, 'Assédio', 'Audiência inicial', { mov: util(-4), campos: { AUDIENCIA: true, AUDEM: as(util(11), '10:20') } }),
    ativo(null, 70, GOOGLE, 'Horas extras', 'Instrução', { mov: util(-6) }), ativo(null, 88, META, 'Insalubridade', 'Instrução', { mov: util(-21) }),
    ativo(null, 120, META, 'Rescisão', 'Sentenciado', { mov: util(-8) }), ativo(null, 135, GOOGLE, 'Horas extras', 'Sentenciado', { mov: util(-17) }),
    ativo(null, 160, META, 'Vínculo sem registro', 'Recurso', { mov: util(-30), vinculo: 'Servente de obras · sem registro em CTPS', reclamada: 'Construtora Horizonte Ltda.' }), ativo(null, 210, GOOGLE, 'Rescisão', 'Execução', { mov: util(-12) }),
  ];
  // [nome, idade, canal, campanha, reclamada, nome curto, valor, parcelas, dia do acordo, função]
  const acordos = [
    ['Marcelo A. Silva', 95, META, 'Rescisão', 'Transportes Alfa Ltda.', 'Transportes Alfa', 30000, 10, recente(80), 'Motorista'],
    ['Igor N. Paiva', 60, GOOGLE, 'Rescisão', 'Construtora Sul Ltda.', 'Construtora Sul', 45000, 1, recente(12), 'Pedreiro'],
    [null, 140, META, 'Horas extras', 'Frigorífico Boa Vista Ltda.', 'Frigorífico Boa Vista', 48000, 8, recente(125), 'Auxiliar de produção'],
    [null, 80, GOOGLE, 'Assédio', 'Rede Hoteleira Serra Ltda.', 'Rede Hoteleira Serra', 40000, 5, recente(58), 'Recepcionista'],
    [null, 55, META, 'FGTS', 'Metalúrgica Gaúcha Ltda.', 'Metalúrgica Gaúcha', 27000, 3, recente(40), 'Auxiliar de produção'],
    [null, 190, GOOGLE, 'Horas extras', 'Supermercado Econômico Ltda.', 'Supermercado Econômico', 60000, 12, recente(226), 'Caixa de supermercado'],
  ];
  c.acordos = [v.acordo, v.repasse, ...acordos.map(([nome, idade, canal, campanha, reclamada, curta, valor, parcelas, quando, funcao]) =>
    Object.assign(ativo(nome, idade, canal, campanha, 'Acordo', { mov: quando, reclamada, vinculo: `${funcao} · CTPS assinada`, acordo: [valor, parcelas] }), { curta }))];
  [c.marcelo, c.igor, c.frigorifico, c.hotel, c.metalurgica, c.supermercado] = c.acordos.slice(2);

  c.trabEncerrados = [
    novo('Encerrada com êxito ou acordo', 'Fabiana O. Castro', 200, META, 'Rescisão', { fase: 'Arquivado', mov: util(-22), resultado: 'Acordo', reclamada: 'Padaria Estrela Ltda.', vinculo: 'Atendente de balcão · CTPS assinada', acordo: [36000, 1], motivo: 'Acordo pago à vista e repassado à cliente.' }),
    novo('Encerrada com êxito ou acordo', null, 230, GOOGLE, 'Horas extras', { fase: 'Arquivado', mov: util(-20), resultado: 'Acordo', reclamada: 'Oficina Mecânica Central Ltda.', vinculo: 'Auxiliar de oficina · CTPS assinada', acordo: [54000, 3], motivo: 'Acordo quitado em três parcelas e repassado ao cliente.' }),
    novo('Encerrada com êxito ou acordo', null, 260, META, 'FGTS', { fase: 'Arquivado', mov: util(-44), resultado: 'Com êxito', motivo: 'Sentença de procedência cumprida; valores levantados.' }),
    novo('Encerrada sem êxito', 'Leandro B. Rosa', 220, GOOGLE, 'Horas extras', { fase: 'Arquivado', mov: util(-18), resultado: 'Sem êxito', motivo: 'Improcedência transitada em julgado.' }),
    novo('Encerrada sem êxito', null, 180, META, 'Insalubridade', { fase: 'Arquivado', mov: util(-27), resultado: 'Sem êxito', motivo: 'Perícia não constatou insalubridade; cliente não quis recorrer.' }),
  ];
  c.desqualificados = [
    novo('Desqualificado', 'Simone A. Brito', 4, META, 'Rescisão', { motivoDesq: 'Prazo prescricional vencido', periodo: `${mesAno(s.mesDe(-130))} a ${mesAno(s.mesDe(-31))}`, resumo: 'Saiu da empresa há mais de dois anos.' }),
    novo('Desqualificado', null, 6, GOOGLE, 'Vínculo sem registro', { motivoDesq: 'Sem vínculo de emprego', vinculo: 'Serviço eventual em eventos, pago por diária', reclamada: 'Buffet Sabor e Festa Ltda.', periodo: `${mesAno(s.mesDe(-7))} a ${mesAno(s.mesDe(-2))}`,
      resumo: 'Trabalhava por diária, sem subordinação nem habitualidade.' }),
    novo('Desqualificado', null, 8, META, 'Horas extras', { motivoDesq: 'Sem resposta após 5 dias', resumo: 'Parou de responder depois da primeira mensagem.' }),
  ];
}

// ---------- 5. diligências, publicações e chamados ----------
function operacao(s, v) {
  const { f, util, hoje, as, em, jaHoje, ha } = s, c = s.c;
  const ativo = (adv, n) => c.novosAtivos.filter((x) => x.advogado === adv && !x.titulo.match(/Couto|Teles|Campos|Antunes|Souza|Nunes|Fontoura|Vieira/))[n];

  // Diligências da parceira. O que a parceira entregou fica em "Retornos da parceira" (ver arquivos()).
  // o: { etapa, caso, titulo, pedido, itens, criada (dias úteis atrás), vence, fatal, ciencia: [dia, hora], conclusao, motivo, info, risco (ISO), decisao, orient, recusas, maisPrazo, entregues, tentativas }
  c.diligencias = [];
  const dilig = (etapa, caso, titulo, o) => {
    const criada = o.criada === 0 ? jaHoje(o.hora || '08:30') : as(util(-o.criada), o.hora || '10:20'), quem = daCasa(caso.empresa);
    const id = f.novo('Diligências da parceira', etapa, {
      TITLE: `${titulo} · ${caso.titulo}`, COMPANY_ID: caso.empresaId, ASSIGNED_BY_ID: caso.advogado, DATE_CREATE: criada, CASO: caso.id, PEDIDO: o.pedido, ITENS: o.itens,
      VENCE: o.vence, PRZFATAL: o.fatal, CIENCIAEM: o.ciencia ? em(o.ciencia[0], o.ciencia[1]) : undefined, CIENCIAPOR: o.ciencia ? quem : undefined,
      CONCLUSAO: o.conclusao, MOTBAIXA: o.motivo, INFOHIST: o.info, RISCOEM: o.risco, RISCOPOR: o.risco ? envia(caso.empresa) : undefined,
      DECISAO: o.decisao || (o.conclusao ? 'Pendente' : undefined), ORIENT: o.orient, RECUSAS: o.recusas || 0, MAISPRAZO: o.maisPrazo,
    });
    c.diligencias.push({ id, caso, entregues: o.entregues || {}, tentativas: o.tentativas || [], em: o.entregueEm });
    return id;
  };
  dilig('Novo · dar ciência', c.vera, 'Testemunhas para a audiência', { criada: 0, pedido: 'A audiência de instrução foi designada. Envie o rol com até três testemunhas (nome completo, CPF e telefone) e os comprovantes de pagamento das parcelas deste ano.',
    itens: ['Rol de testemunhas', 'Comprovantes de pagamento das parcelas'], vence: util(3), fatal: util(5) });
  dilig('Novo · dar ciência', c.felipe, 'Documentos para as provas', { criada: 0, hora: '10:40', pedido: 'O juízo intimou hoje as partes a especificar provas. Precisamos do laudo de avaliação do veículo e dos e-mails trocados com o banco.',
    itens: ['Laudo de avaliação do veículo', 'E-mails trocados com o banco'], vence: util(2), fatal: util(4) });
  const emenda = c.novosAtivos.find((x) => x.advogado === '909' && x.dias.d0 === util(-49));
  dilig('Em andamento', emenda, 'Emenda à inicial', { criada: 4, pedido: 'O juízo determinou a emenda da inicial. Envie o contrato de financiamento completo, o comprovante de renda e a declaração de hipossuficiência.',
    itens: ['Contrato de financiamento completo', 'Comprovante de renda', 'Declaração de hipossuficiência'], vence: util(2), fatal: util(6), ciencia: [util(-4), '14:10'],
    entregues: { 1: 'Contrato de financiamento completo.pdf' }, entregueEm: as(util(-2), '15:22') });
  dilig('Em andamento', ativo('910', 1), 'Comprovante de endereço', { criada: 6, pedido: 'A carta de citação voltou. Precisamos do comprovante de endereço atual do cliente e de um telefone de contato.',
    itens: ['Comprovante de endereço atual', 'Telefone de contato do cliente'], vence: util(1), fatal: util(4), ciencia: [util(-6), '11:40'], maisPrazo: 'O cliente está viajando a trabalho e volta na próxima semana. Pedimos mais 5 dias.',
    tentativas: [{ data: util(-3), meio: 'WhatsApp', resultado: 'Respondeu que está viajando e envia na volta' }] });
  dilig('Em andamento', ativo('905', 3), 'Extratos da conta', { criada: 7, pedido: 'Para a réplica, envie os extratos da conta dos últimos 12 meses, em PDF legível.', itens: ['Extratos da conta dos últimos 12 meses'],
    vence: util(1), fatal: util(3), ciencia: [util(-7), '15:05'], conclusao: 'Entrega dos documentos', decisao: 'Recusado', orient: 'O extrato enviado está ilegível e faltam três meses. Reenvie em PDF legível, com todas as páginas.', recusas: 1,
    entregues: { 1: 'Extratos da conta (foto).pdf' }, entregueEm: as(util(-3), '10:12') });
  c.diligenciaAna = dilig('Cumprido e baixado', v.ana, 'Declaração de hipossuficiência', { criada: 16, pedido: 'Para o pedido de gratuidade, envie a declaração de hipossuficiência atualizada e assinada pela cliente.',
    itens: ['Declaração de hipossuficiência atualizada'], vence: util(-11), fatal: util(-9), ciencia: [util(-16), '13:20'], conclusao: 'Entrega dos documentos', decisao: 'Validado',
    entregues: { 1: 'Declaração de hipossuficiência atualizada.pdf' }, entregueEm: as(util(-13), '11:02') });
  dilig('Cumprido e baixado', ativo('908', 3), 'Documento do veículo', { criada: 20, pedido: 'Envie o CRLV atualizado do veículo e o comprovante de quitação do IPVA.', itens: ['CRLV atualizado', 'Comprovante do IPVA'],
    vence: util(-15), fatal: util(-12), ciencia: [util(-20), '16:00'], conclusao: 'Entrega dos documentos', decisao: 'Validado', entregues: { 1: 'CRLV atualizado.pdf', 2: 'Comprovante do IPVA.pdf' }, entregueEm: as(util(-17), '09:40') });
  dilig('Cumprido e baixado', ativo('910', 2), 'Procuração atualizada', { criada: 12, pedido: 'A procuração juntada está sem data. Envie nova via assinada pelo cliente.', itens: ['Procuração assinada e datada'],
    vence: util(-7), fatal: util(-5), ciencia: [util(-12), '10:50'], conclusao: 'Entrega dos documentos', decisao: 'Validado', entregues: { 1: 'Procuração assinada e datada.pdf' }, entregueEm: as(util(-9), '14:30') });
  dilig('Baixado a pedido, com termo de risco', ativo('909', 2), 'Comprovante de renda', { criada: 18, pedido: 'O juízo pediu comprovação de renda para manter a gratuidade. Envie os três últimos contracheques ou a declaração de IRPF.',
    itens: ['Três últimos contracheques ou IRPF'], vence: util(-13), fatal: util(-10), ciencia: [util(-18), '09:35'], conclusao: 'Pedido de baixa', motivo: 'Cliente não tem o documento',
    info: 'O cliente trabalha como autônomo e não declara imposto de renda. Não tem contracheque nem outro comprovante formal.', risco: as(util(-14), '11:05'), decisao: 'Baixa aprovada',
    tentativas: [{ data: util(-16), meio: 'Ligação', resultado: 'Cliente informou que não tem contracheque' }, { data: util(-15), meio: 'WhatsApp', resultado: 'Confirmou por escrito que não tem o documento' }] });
  dilig('Baixado a pedido, com termo de risco', ativo('908', 4), 'Contrato original', { criada: 25, pedido: 'Envie a via original do contrato de financiamento para a perícia grafotécnica.', itens: ['Via original do contrato'],
    vence: util(-20), fatal: util(-16), ciencia: [util(-25), '15:15'], conclusao: 'Pedido de baixa', motivo: 'Outro', info: 'O cliente perdeu a via original numa enchente. Só existe a cópia digital que já está na pasta.',
    risco: as(util(-21), '10:10'), decisao: 'Baixa aprovada', tentativas: [{ data: util(-23), meio: 'Ligação', resultado: 'Cliente explicou que perdeu o documento na enchente' }] });
  dilig('Cancelado', ativo('905', 4), 'Comprovante de residência', { criada: 9, pedido: 'Envie o comprovante de residência atualizado do cliente.', itens: ['Comprovante de residência atualizado'], vence: util(-4), fatal: util(-2), ciencia: [util(-9), '11:00'],
    info: 'Cancelada pelo escritório: o documento já estava na pasta do caso.' });
  dilig('Cancelado', ativo('910', 4), 'Certidão de matrícula', { criada: 14, pedido: 'Envie a certidão de matrícula atualizada do imóvel dado em garantia.', itens: ['Certidão de matrícula atualizada'], vence: util(-9), fatal: util(-6),
    info: 'Cancelada pelo escritório: o juízo dispensou o documento.' });

  // Publicações. Pendentes (com sugestão de prazo), distribuídas (o prazo criado é ligado em banco()) e cientes.
  c.pubs = {};
  const pub = (etapa, caso, fonte, publicada, texto, o = {}) => {
    const d = caso ? f.negocios.get(caso.id) : null, processo = o.processo || d.UF_CRM_DX_PROCESSO;
    return f.novo('Publicações', etapa, {
      TITLE: `${fonte} · ${processo}${caso ? ` · ${caso.titulo}` : ''}`, COMPANY_ID: caso && caso.empresaId ? caso.empresaId : undefined, DATE_CREATE: publicada === hoje ? jaHoje(o.hora || '06:40') : as(publicada, '06:40'),
      FONTE: fonte, PUBEM: publicada, PROCESSO: processo, TRIBUNAL: o.tribunal || (d && d.UF_CRM_DX_TRIBUNAL) || undefined, TEXTO: texto, SUGESTAO: o.sugestao, CASO: caso ? caso.id : undefined,
      ADVOGADO: o.dist || o.ciente ? caso.advogado : undefined, DISTEM: o.dist ? em(publicada, o.dist) : o.ciente ? em(publicada, o.ciente) : undefined, PRZFATAL: o.fatal,
    });
  };
  pub('Pendente', c.sandra, 'DJE-RS', hoje, 'Julgo improcedentes os pedidos formulados na inicial. Condeno a parte autora ao pagamento das custas e dos honorários, suspensa a exigibilidade pela gratuidade. Publique-se. Intimem-se.',
    { sugestao: 'Apelação · 15 dias úteis · Dr. Rodrigo Pires · P1' });
  pub('Pendente', c.felipe, 'DJE-RS', hoje, 'Intimem-se as partes para que, no prazo de 5 dias, especifiquem as provas que pretendem produzir, justificando a pertinência.', { sugestao: 'Provas · 5 dias úteis · Dr. André Melo · P2' });
  pub('Pendente', c.paulo, 'DJE-SC', hoje, 'Certifico a juntada do recurso especial interposto pela parte autora. Aguarde-se o decurso do prazo de contrarrazões.', { sugestao: 'Sem prazo · marcar como ciente' });
  pub('Pendente', c.clara, 'DJEN', hoje, 'Recebo a apelação interposta pela parte ré. Intime-se a parte autora para apresentar contrarrazões no prazo de 15 dias.', { sugestao: 'Contrarrazões · 15 dias úteis · Dra. Juliana Reis · P2' });
  pub('Pendente', null, 'DJEN', hoje, 'Intime-se a parte autora para regularizar a representação processual no prazo de 15 dias, sob pena de extinção.',
    { processo: cnj(5031177, util(-70).slice(0, 4), 8, 21, 19), tribunal: 'TJRS · 2ª Vara Cível de Novo Hamburgo', sugestao: 'Processo não encontrado entre os casos do escritório · conferir o número' });
  c.pubs.ana = pub('Distribuída · prazo criado', v.ana, 'DJE-RS', util(-8), 'Intime-se a parte autora para se manifestar sobre a contestação e os documentos juntados, no prazo de 15 dias.', { dist: '08:10', fatal: util(1) });
  c.pubs.mariaEmenda = pub('Distribuída · prazo criado', v.mariaEmenda, 'DJE-RS', util(-6), 'Emende a parte autora a inicial, no prazo de 15 dias, juntando o contrato e os comprovantes de renda, sob pena de indeferimento.', { dist: '10:30', fatal: util(5) });
  c.pubs.joana = pub('Distribuída · prazo criado', v.joana, 'DJE-RS', util(-7), 'Julgo improcedentes os pedidos. Custas e honorários pela parte autora, suspensa a exigibilidade. Publique-se. Intimem-se.', { dist: '08:30', fatal: util(8) });
  c.pubs.nelson = pub('Distribuída · prazo criado', v.atrasado, 'DJE-RS', util(-9), 'Recebo os embargos à execução. Intime-se a parte embargada para impugnação no prazo de 15 dias.', { dist: '09:20', fatal: util(1) });
  c.pubs.marcosTeles = pub('Distribuída · prazo criado', c.marcosTeles, 'DJE-RS', util(-3), 'Intimem-se as partes para especificarem as provas que pretendem produzir, no prazo comum de 10 dias.', { dist: '09:05', fatal: util(6) });
  c.pubs.jose = pub('Distribuída · prazo criado', v.retorno, 'DJE-RS', util(-4), 'Emende a parte autora a inicial para comprovar a hipossuficiência alegada, no prazo de 15 dias.', { dist: '10:00', fatal: util(6) });
  pub('Ciente · sem prazo', ativo('905', 1), 'DJE-RS', util(-5), 'Juntada de aviso de recebimento positivo. Aguarde-se o prazo de contestação.', { ciente: '09:12' });
  pub('Ciente · sem prazo', ativo('908', 2), 'DJE-RS', util(-9), 'Cite-se a parte ré, por carta com aviso de recebimento, para contestar no prazo legal.', { ciente: '08:47' });
  pub('Ciente · sem prazo', ativo('909', 1), 'DJEN', util(-7), 'Expedida carta de citação. Aguarde-se o retorno do aviso de recebimento.', { ciente: '10:20' });

  // Chamados das parceiras (o CH-0234 é o da vitrine).
  const chamado = (etapa, numero, parceira, destino, assunto, criado, falas, o = {}) => {
    const id = f.novo('Chamados', etapa, { TITLE: assunto, COMPANY_ID: s.empresas[parceira], DATE_CREATE: criado, NUMERO: numero, DESTINO: destino, ABERTOPOR: daCasa(parceira),
      RESP1EM: o.resposta, RESPPOR: o.por, CASO: o.caso ? o.caso.id : undefined });
    for (const [de, quando, texto] of falas) (de === 'p' ? daParceira(s, id, daCasa(parceira), quando, texto) : paraParceira(s, id, de, quando, texto));
    return id;
  };
  chamado('Aberto', 'CH-0235', RM, 'Sistemas', 'Não consigo anexar arquivo maior no Portal', ha(50), [['p', ha(50), 'O extrato de um cliente tem 28 MB e o Portal recusa o envio. Existe outro jeito de mandar?']]);
  chamado('Aberto', 'CH-0233', PR, 'Dúvida técnica', 'Cliente com dois contratos: uma indicação ou duas?', as(util(-1), '16:40'), [['p', as(util(-1), '16:40'), 'O mesmo cliente tem um financiamento de veículo e um empréstimo pessoal no mesmo banco. Mandamos uma indicação só ou uma para cada contrato?']]);
  chamado('Respondido', 'CH-0231', AD, 'Financeiro', 'Segunda via do boleto do pacote', as(util(-2), '09:15'), [['p', as(util(-2), '09:15'), 'Não recebemos o boleto deste mês por e-mail. Podem reenviar?'],
    ['904', as(util(-2), '10:02'), 'Reenviamos o boleto para o e-mail do financeiro. O mesmo documento está no Portal, em Financeiro.']], { resposta: as(util(-2), '10:02'), por: '904' });
  chamado('Respondido', 'CH-0232', RM, 'Dúvida técnica', 'Qual documento serve como comprovante de renda?', as(util(-1), '11:20'), [['p', as(util(-1), '11:20'), 'A cliente Maria A. Souza é aposentada e não tem contracheque. O extrato do benefício serve para a emenda?'],
    ['905', as(util(-1), '13:48'), 'Serve, sim: o extrato do benefício (HISCON) dos últimos três meses substitui os contracheques.']], { resposta: as(util(-1), '13:48'), por: '905', caso: v.mariaEmenda });
  chamado('Resolvido', 'CH-0228', CJ, 'Sistemas', 'Usuário novo no Portal', as(util(-8), '14:05'), [['p', as(util(-8), '14:05'), 'Contratamos uma nova analista. Como criamos o acesso dela ao Portal?'],
    ['903', as(util(-8), '14:40'), 'O acesso foi criado e o convite seguiu para o e-mail informado. Ela define a senha no primeiro acesso.'], ['p', as(util(-8), '15:10'), 'Recebido, obrigado!']], { resposta: as(util(-8), '14:40'), por: '903' });
  chamado('Resolvido', 'CH-0229', NR, 'Financeiro', 'Nota fiscal do pacote do mês passado', as(util(-6), '10:30'), [['p', as(util(-6), '10:30'), 'Precisamos da nota fiscal do pacote do mês passado para fechar a contabilidade.'],
    ['904', as(util(-6), '11:55'), 'A nota fiscal foi emitida e enviada ao e-mail do financeiro de vocês.']], { resposta: as(util(-6), '11:55'), por: '904' });
  chamado('Cancelado', 'CH-0230', BC, 'Financeiro', 'Dúvida sobre o vencimento do primeiro pacote', as(util(-5), '09:00'), [['p', as(util(-5), '09:00'), 'Podem desconsiderar: encontramos a informação no contrato.']]);
  chamado('Cancelado', 'CH-0227', PR, 'Sistemas', 'Erro ao abrir o Portal', as(util(-11), '08:20'), [['p', as(util(-11), '08:20'), 'O Portal não abria hoje cedo, mas já voltou ao normal. Chamado aberto por engano.']]);
}

// ---------- 6. financeiro: faturas (pacotes, orçamentos e parcelas de acordo) e despesas ----------
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const mesPorExtenso = (mes) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;
function financeiro(s, v) {
  const { f, dia, hoje, as, mesDe, somaMeses } = s, c = s.c;
  c.comprovantes = [];                                    // { tipo, id, nome, dia } — os arquivos e a tabela anexos saem em arquivos() e banco()
  const entre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
  // A etapa das faturas em aberto segue a data, pela mesma regra do domínio (aviso de 3 dias).
  const etapaAberta = (vence) => (vence < hoje ? 'Vencida' : entre(hoje, vence) <= 3 ? 'Vence em breve' : 'A vencer');
  const cobranca = (n) => ({ BOLETO: `https://www.asaas.example/b/pdf/${String(880000 + n * 7919).slice(0, 6)}${n}`, ASAASCOB: `pay_${(48271 * (n + 11)).toString(36)}${(69621 * (n + 3)).toString(36)}`,
    PIX: `00020126580014br.gov.bcb.pix0136${String(1e9 + n * 2654435).padStart(10, '0')}-dexsata-exemplo5204000053039865802BR5907DEXSATA6012PORTO ALEGRE6304${String(1000 + (n * 37) % 9000)}` });
  const regua = (vence) => ['D-3', 'D0', 'D+3', 'D+10'].filter((_, i) => [-3, 0, 3, 10][i] <= entre(vence, hoje));
  let n = 0;
  // o: { tipo, titulo, valor, vence, empresa, caso, compet, criada, parcela, honor, pago: dia, pagoValor, multa, repasse: dia | false, cancelada }
  const fatura = (o) => {
    n++;
    const paga = !!o.pago, parcela = o.tipo === 'Parcela de acordo';
    const etapa = o.cancelada ? 'Cancelada' : !paga ? etapaAberta(o.vence) : parcela && !o.repasse ? 'Recebida · aguardando repasse' : 'Paga';
    const id = f.novo('Faturas', etapa, {
      TITLE: o.titulo, COMPANY_ID: o.empresa ? s.empresas[o.empresa] : undefined, ASSIGNED_BY_ID: '904', DATE_CREATE: o.criada || s.em(R.somaDias(o.vence, -10), '08:00'), OPPORTUNITY: o.valor, CURRENCY_ID: 'BRL',
      FATTIPO: o.tipo, COMPET: o.compet || o.vence.slice(0, 7), VENCE: o.vence, CASO: o.caso ? o.caso.id : undefined, PARCELA: o.parcela, HONOR: o.honor,
      PAGOEM: o.pago, VLPAGO: paga ? o.pagoValor || o.valor : undefined, MULTA: o.multa, RECEBEM: paga && parcela ? o.pago : undefined,
      REPEM: o.repasse || undefined, REPVALOR: o.repasse ? o.valor - o.honor : undefined, REGUA: paga || o.cancelada || parcela || !regua(o.vence).length ? undefined : regua(o.vence),
      ...(parcela || o.cancelada ? {} : cobranca(n)),
    });
    if (o.repasse) c.comprovantes.push({ tipo: 'comprovante_repasse', id, nome: `Repasse - fatura ${id} - comprovante de transferência.pdf`, dia: o.repasse });
    return id;
  };

  // Pacotes mensais: seis ciclos pagos e o ciclo atual. O vencimento do ciclo atual é contado a partir de hoje, para o exemplo
  // ter sempre faturas a vencer, vencendo em breve e pagas; os ciclos anteriores vencem no mesmo dia dos meses anteriores.
  // [parceira, [valor do ciclo M-6 … M], vencimento do ciclo atual, pago em (ciclo atual)]
  const pacotes = [
    [RM, [33000, 34500, 36000, 36500, 40400, 45700, 45700], dia(6)], [CJ, [18000, 20500, 22000, 24400, 31250, 35610, 38850], dia(9)],
    [AD, [27500, 28500, 30000, 31000, 36900, 41290, 29700], dia(-7), dia(-8)], [PR, [9000, 10500, 11500, 12500, 20150, 20700, 20700], dia(2)],
    [NR, [13500, 14000, 14500, 15000, 19500, 21700, 9800], dia(-3), dia(-3)], [BC, [0, 0, 0, 0, 0, 0, 4170], dia(3)],
  ];
  for (const [parceira, valores, venceAtual, pagoAtual] of pacotes) {
    const diaVenc = Math.min(28, Number(venceAtual.slice(8, 10)));
    s.f.empresas.get(s.empresas[parceira]).UF_CRM_DX_DIAVENC = String(diaVenc);
    valores.forEach((valor, i) => {
      if (!valor) return;
      const k = 6 - i, compet = mesDe(-k), vence = k ? somaMeses(venceAtual, -k) : venceAtual;
      const o = { tipo: 'Pacote mensal', titulo: `Pacote mensal · ${mesPorExtenso(compet)}`, valor, vence, empresa: parceira, compet };
      if (k) Object.assign(o, { pago: R.somaDias(vence, -(i % 3)) });
      else if (pagoAtual) o.pago = pagoAtual;
      // A Nova Revisão pagou o ciclo passado com 6 dias de atraso: multa e juros entraram no recebimento.
      if (parceira === NR && k === 1) Object.assign(o, { pago: R.somaDias(vence, 6), pagoValor: valor + 590, multa: 590 });
      fatura(o);
    });
  }
  fatura({ tipo: 'Pacote mensal', titulo: `Pacote mensal · ${mesPorExtenso(mesDe(-2))} (emitida com valor errado)`, valor: 19900, vence: somaMeses(dia(-3), -2), empresa: NR, compet: mesDe(-2), cancelada: true });
  fatura({ tipo: 'Pacote mensal', titulo: `Pacote mensal · ${mesPorExtenso(mesDe(0))} (emitida em duplicidade)`, valor: 4170, vence: dia(3), empresa: BC, compet: mesDe(0), cancelada: true });

  // Orçamentos aprovados: uma fatura por caso, vencendo 10 dias depois da aprovação.
  const comOrcamento = [...c.ativos, ...c.defesas, ...c.aprovadas, ...c.distribuir].filter((x) => x.orcamento && x.orcamento.situacao === 'Aprovado');
  for (const caso of comOrcamento) {
    const aprovado = caso.dias.aprovado, valor = caso.orcamento.valor, recente = R.uteisEntre(aprovado, hoje) <= 3;
    const o = { tipo: 'Orçamento', titulo: `Orçamento · ${caso.numero} · ${caso.titulo}`, valor, vence: R.somaDias(aprovado, 10), empresa: caso.empresa || undefined, caso, criada: s.em(aprovado, '17:00') };
    if (valor === 1120) o.vence = dia(-4);                // a fatura de orçamento vencida da Agro Direito (pág. 21)
    else if (valor === 4200) Object.assign(o, { pago: R.somaDias(o.vence, 5), pagoValor: 4500, multa: 300 });
    else if (!recente && R.somaDias(o.vence, -2) <= hoje) o.pago = R.somaDias(o.vence, -2);
    const id = fatura(o);
    s.f.negocios.get(caso.id).UF_CRM_DX_ORCFATURA = String(id);
  }

  // Parcelas dos acordos trabalhistas: honorários de 30% e repasse de 70% ao cliente.
  // [caso, parcela de referência, vencimento dela, estado da referência: 'aberta' | 'recebida' | 'repassada']
  const parcelas = (caso, ref, venceRef, estado, o = {}) => {
    const [total, quantas] = caso.acordo, valor = total / quantas, honor = Math.round(valor * 0.3), criada = as(caso.dias.acordo, '16:00');
    const ids = {};
    for (let p = 1; p <= quantas; p++) {
      const vence = somaMeses(venceRef, p - ref), titulo = `Parcela ${p}/${quantas} · ${caso.titulo} × ${caso.curta}`;
      if (o.vitrine && p === ref) { ids[p] = o.vitrine; continue; }                // a parcela da vitrine já existe
      const dados = { tipo: 'Parcela de acordo', titulo, valor, vence, caso, parcela: `${p}/${quantas}`, honor, criada };
      if (p < ref || (p === ref && estado !== 'aberta')) Object.assign(dados, { pago: vence, repasse: p === ref && estado === 'recebida' ? false : R.somaDias(vence, 2 + (p % 3)) });
      ids[p] = fatura(dados);
    }
    return ids;
  };
  for (const x of c.acordos) x.dias.acordo = x.dias.acordo || R.hojeBR(new Date(s.f.negocios.get(x.id).UF_CRM_DX_FASEEM));
  parcelas(v.acordo, 2, dia(-2), 'aberta', { vitrine: v.parcelaAtrasada });
  parcelas(v.repasse, 4, v.repasse.dias.parcela, 'recebida', { vitrine: v.parcelaRepasse });
  // Neste mês há sempre parcela a receber (a do Marcelo, que no fim do mês vence até o último dia) e repasse feito (o da
  // metalúrgica, três dias depois do pagamento e nunca antes do dia 1º): página 20, "A receber" e "Repasses feitos no mês".
  parcelas(c.marcelo, 3, s.ateOFimDoMes(dia(5)), 'aberta');
  parcelas(c.igor, 1, dia(10), 'aberta');
  c.parcelaRepasseAtrasado = parcelas(c.frigorifico, 4, dia(-8), 'recebida')[4];
  parcelas(c.hotel, 2, dia(-6), 'aberta');
  parcelas(c.metalurgica, 1, R.somaDias(s.desteMes(dia(-6)), -3), 'repassada');
  parcelas(c.supermercado, 8, dia(2), 'aberta');             // a mais antiga: há honorários recebidos em cada um dos últimos seis meses
  // Os dois acordos já quitados (casos encerrados): à vista, e em três parcelas.
  const [fabiana, oficina] = c.trabEncerrados;
  Object.assign(fabiana, { curta: 'Padaria Estrela' }).dias.acordo = R.somaDias(s.recente(38), -15);
  Object.assign(oficina, { curta: 'Oficina Mecânica Central' }).dias.acordo = R.somaDias(somaMeses(dia(-35), -2), -12);
  parcelas(fabiana, 1, s.recente(38), 'repassada');
  parcelas(oficina, 3, dia(-35), 'repassada');

  // Despesas: seis vencimentos passados de cada categoria e os do ciclo atual. A competência é o mês do vencimento.
  let m = 0;
  const despesa = (o) => {
    m++;
    const paga = !!o.pago, etapa = o.cancelada ? 'Cancelada' : o.agendada ? 'Agendada' : paga ? 'Paga' : o.vence < hoje ? 'Atrasada' : 'A pagar';
    const id = f.novo('Despesas', etapa, {
      TITLE: o.titulo, ASSIGNED_BY_ID: '904', DATE_CREATE: s.em(R.somaDias(o.vence, -12), '09:00'), OPPORTUNITY: o.valor, CURRENCY_ID: 'BRL', DESPCAT: o.categoria, FAVOREC: o.favorecido,
      RECORR: o.recorrencia || 'Mensal', COMPET: o.compet || o.vence.slice(0, 7), VENCE: o.vence, PAGOEM: o.agendada || o.pago || undefined, VLPAGO: paga ? o.valor : undefined, DESPORIG: o.origem,
    });
    if (paga && R.somaDias(o.pago, 100) >= hoje) c.comprovantes.push({ tipo: 'comprovante_despesa', id, nome: `Despesa ${id} - comprovante de pagamento.pdf`, dia: o.pago });
    return id;
  };
  // O imposto e a remuneração sobre honorários saem das próprias faturas: 6% da receita lançada no mês anterior (pacotes,
  // orçamentos e os honorários das parcelas de acordo) e 20% + 10% dos honorários recebidos no mês anterior.
  const receitaDe = {}, honorariosDe = {}, cancelada = f.etapa('Faturas', 'Cancelada'), centavos = (n) => Math.round(n * 100) / 100;
  for (const d of f.negocios.values()) {
    if (Number(d.CATEGORY_ID) !== IDS.funis.Faturas || d.STAGE_ID === cancelada) continue;
    const parcela = !!d.UF_CRM_DX_PARCELA, honor = parseFloat(d.UF_CRM_DX_HONOR) || 0, compet = d.UF_CRM_DX_COMPET, recebida = String(d.UF_CRM_DX_RECEBEM || '').slice(0, 7);
    receitaDe[compet] = (receitaDe[compet] || 0) + (parcela ? honor : Number(d.OPPORTUNITY) || 0);
    if (parcela && recebida) honorariosDe[recebida] = (honorariosDe[recebida] || 0) + honor;
  }
  // Valores por vencimento, do mais antigo (seis meses atrás) ao do ciclo atual (o da página 22).
  const folha = [66000, 67500, 69000, 71000, 73500, 76200, 78400], prolabore = [12000, 12000, 12000, 12000, 14000, 14000, 14000], asaas = [38.9, 41.2, 44.75, 49.8, 58.3, 71.64];
  const aluguel = [6500, 6500, 6500, 6800, 6800, 6800], sistemas = [4300, 4300, 4600, 4600, 4900, 4900], contabilidade = [2000, 2000, 2000, 2200, 2200, 2200], energia = [1180, 1240, 1410, 1290, 1220, 1350];
  // energia[i] é o total da categoria "Energia e telefonia" no mês: a conta de luz e a da internet, que é fixa (a mesma do ciclo atual).
  const internet = 420;
  const trafego = [[['Meta Ads · Rescisão', 3500], ['Google Ads · Horas extras', 2500]], [['Meta Ads · Rescisão', 3600], ['Google Ads · Horas extras', 2900]], [['Meta Ads · Rescisão', 3800], ['Google Ads · Horas extras', 3400]],
    [['Meta Ads · Rescisão', 3600], ['Google Ads · Horas extras', 2600], ['Meta Ads · FGTS', 1800]], [['Meta Ads · Rescisão', 3700], ['Google Ads · Horas extras', 3000], ['Meta Ads · Assédio', 2100]],
    [['Meta Ads · Rescisão', 3800], ['Google Ads · Horas extras', 3200], ['Meta Ads · FGTS', 2500]]];
  const outras = [['Material de escritório', 'Papelaria Central Ltda.', 740], ['Manutenção dos computadores', 'TecnoSul Informática Ltda.', 1320], ['Certificados digitais', 'Certisign S.A.', 980],
    ['Cartório e cópias autenticadas', '2º Tabelionato de Porto Alegre', 610], ['Confraternização da equipe', 'Restaurante Sabor da Serra Ltda.', 1750], ['Custas e cópias de processos', 'Tribunal de Justiça do RS', 1890]];
  // Folha, pró-labore, imposto e remuneração: o vencimento do ciclo atual é daqui a poucos dias (em aberto); os seis anteriores estão pagos.
  for (let k = 6; k >= 0; k--) {
    const i = 6 - k, atras = (d) => somaMeses(d, -k), pago = (vence) => (k ? { pago: vence } : {});
    // cada uma se refere ao mês anterior ao do próprio vencimento
    // (a remuneração do ciclo atual vence até o último dia deste mês: é sempre a dos honorários do mês passado, e a deste mês
    // ainda está por lançar, como na página 20)
    const venceR = atras(s.ateOFimDoMes(dia(5)));
    const base = mesDe(-1, atras(dia(8))), deQue = mesPorExtenso(base), baseR = mesDe(-1, venceR), deQueR = mesPorExtenso(baseR), honor = honorariosDe[baseR] || 0;
    // (a folha do ciclo atual é a despesa agendada da vitrine)
    if (k) despesa({ titulo: 'Folha de salários', valor: folha[i], categoria: 'Folha e encargos', favorecido: 'Equipe (14)', vence: atras(dia(2)), origem: 'Folha', pago: atras(dia(2)) });
    despesa({ titulo: 'Pró-labore dos sócios', valor: prolabore[i], categoria: 'Pró-labore', favorecido: 'Sócios (2)', vence: atras(dia(3)), origem: 'Pró-labore', ...pago(atras(dia(3))) });
    despesa({ titulo: `Simples Nacional · receita de ${deQue}`, valor: centavos((receitaDe[base] || 98000) * 0.06), categoria: 'Impostos e taxas', favorecido: 'Receita Federal', vence: atras(dia(8)),
      origem: `6% sobre a receita de ${deQue}`, ...pago(atras(dia(8))) });
    if (!honor) continue;                                  // mês sem honorários recebidos: não há remuneração a pagar
    despesa({ titulo: `Remuneração da advogada · honorários de ${deQueR}`, valor: centavos(honor * 0.2), categoria: 'Remuneração sobre honorários', favorecido: 'Dra. Renata Moura', vence: venceR,
      origem: `20% dos honorários de acordos recebidos em ${deQueR}`, ...pago(venceR) });
    despesa({ titulo: `Remuneração do comercial · honorários de ${deQueR}`, valor: centavos(honor * 0.1), categoria: 'Remuneração sobre honorários', favorecido: 'Lúcia Andrade', vence: venceR,
      origem: `10% dos honorários de acordos recebidos em ${deQueR}`, ...pago(venceR) });
  }
  // As demais categorias: seis vencimentos passados, todos pagos.
  for (let k = 6; k >= 1; k--) {
    const i = 6 - k, atras = (d) => somaMeses(d, -k);
    despesa({ titulo: `Tarifas de cobrança · ${mesPorExtenso(atras(dia(-12)).slice(0, 7))}`, valor: asaas[i], categoria: 'Impostos e taxas', favorecido: 'Asaas', vence: atras(dia(-12)), origem: 'Tarifas dos boletos e do Pix', pago: atras(dia(-12)) });
    despesa({ titulo: 'Aluguel e condomínio da sede', valor: aluguel[i], categoria: 'Aluguel e condomínio', favorecido: 'Imobiliária Moinhos Ltda.', vence: atras(dia(-6)), origem: 'Contrato de locação', pago: atras(dia(-6)) });
    despesa({ titulo: 'Sistemas (Bitrix24, assinatura digital e jurídico)', valor: sistemas[i], categoria: 'Sistemas', favorecido: 'Diversos fornecedores', vence: atras(dia(8)), origem: 'Assinaturas mensais', pago: atras(dia(8)) });
    despesa({ titulo: 'Honorários contábeis', valor: contabilidade[i], categoria: 'Contabilidade', favorecido: 'Contábil Farroupilha Ltda.', vence: atras(dia(4)), origem: 'Contrato mensal', pago: atras(dia(4)) });
    // Luz e internet em contas separadas, com os títulos, favorecidos e vencimentos do ciclo atual: a prévia das recorrentes reconhece as duas.
    despesa({ titulo: 'Energia elétrica', valor: energia[i] - internet, categoria: 'Energia e telefonia', favorecido: 'CEEE Equatorial', vence: atras(dia(6)), origem: 'Conta de consumo', pago: atras(dia(6)) });
    despesa({ titulo: 'Internet e telefonia', valor: internet, categoria: 'Energia e telefonia', favorecido: 'Operadora Sul Telecom', vence: atras(dia(-2)), origem: 'Conta de consumo', pago: atras(dia(-2)) });
    for (const [campanha, valor] of trafego[i]) despesa({ titulo: `Tráfego pago · ${campanha}`, valor, categoria: 'Tráfego pago', favorecido: campanha.split(' · ')[0], recorrencia: 'Por campanha', vence: atras(dia(-4)), origem: `Campanha ${campanha}`, pago: atras(dia(-4)) });
    despesa({ titulo: outras[i][0], valor: outras[i][2], categoria: 'Outras', favorecido: outras[i][1], recorrencia: 'Não repete', vence: atras(dia(-9)), origem: 'Lançamento manual', pago: atras(dia(-9)) });
  }
  // O ciclo atual: pagas, a pagar, agendadas, atrasadas e canceladas.
  despesa({ titulo: 'Aluguel e condomínio da sede', valor: 6800, categoria: 'Aluguel e condomínio', favorecido: 'Imobiliária Moinhos Ltda.', vence: dia(-6), origem: 'Contrato de locação', pago: dia(-6) });
  despesa({ titulo: 'Tráfego pago · Meta Ads · Rescisão', valor: 3200, categoria: 'Tráfego pago', favorecido: 'Meta Ads', recorrencia: 'Por campanha', vence: dia(-4), origem: 'Campanha Meta Ads · Rescisão', pago: dia(-4) });
  despesa({ titulo: 'Tráfego pago · Google Ads · Horas extras', valor: 3200, categoria: 'Tráfego pago', favorecido: 'Google Ads', recorrencia: 'Por campanha', vence: dia(9), origem: 'Campanha Google Ads · Horas extras' });
  despesa({ titulo: 'Tráfego pago · Meta Ads · FGTS', valor: 3100, categoria: 'Tráfego pago', favorecido: 'Meta Ads', recorrencia: 'Por campanha', vence: dia(12), origem: 'Campanha Meta Ads · FGTS' });
  despesa({ titulo: 'Sistemas (Bitrix24, assinatura digital e jurídico)', valor: 4900, categoria: 'Sistemas', favorecido: 'Diversos fornecedores', vence: dia(8), origem: 'Assinaturas mensais' });
  despesa({ titulo: 'Honorários contábeis', valor: 2200, categoria: 'Contabilidade', favorecido: 'Contábil Farroupilha Ltda.', vence: dia(4), origem: 'Contrato mensal', agendada: dia(4) });
  despesa({ titulo: 'Energia elétrica', valor: 930, categoria: 'Energia e telefonia', favorecido: 'CEEE Equatorial', vence: dia(6), origem: 'Conta de consumo' });
  despesa({ titulo: 'Internet e telefonia', valor: internet, categoria: 'Energia e telefonia', favorecido: 'Operadora Sul Telecom', vence: dia(-2), origem: 'Conta de consumo' });
  despesa({ titulo: 'Manutenção do ar-condicionado', valor: 1250, categoria: 'Outras', favorecido: 'Clima Frio Serviços Ltda.', recorrencia: 'Não repete', vence: dia(-5), origem: 'Lançamento manual' });
  despesa({ titulo: 'Seguro do escritório', valor: 890, categoria: 'Outras', favorecido: 'Seguradora Farol S.A.', recorrencia: 'Não repete', vence: dia(7), origem: 'Apólice anual', agendada: dia(7) });
  despesa({ titulo: 'Curso de atualização em direito bancário', valor: 1800, categoria: 'Outras', favorecido: 'Escola Superior da Advocacia', recorrencia: 'Não repete', vence: dia(10), origem: 'Lançamento manual', cancelada: true });
  despesa({ titulo: 'Assinatura de sistema em duplicidade', valor: 349, categoria: 'Sistemas', favorecido: 'Diversos fornecedores', recorrencia: 'Não repete', vence: somaMeses(dia(8), -1), origem: 'Cobrança em duplicidade estornada', cancelada: true });
}

// ---------- 7. Drive: checklists com arquivos de verdade, pastas dos casos e o que as parceiras entregaram ----------
const NAO_APLICA = {
  [EMP]: { veiculo: 'Empréstimo sem garantia de veículo.' },
  [IMO]: { veiculo: 'Financiamento de imóvel: não há veículo.' },
  [AGRO]: { veiculo: 'Crédito rural: não há veículo financiado.', ctps: 'Produtor rural: não tem CTPS.' },
  [EXI]: { veiculo: 'Ação de exibição de documentos: não há veículo.', laudo: 'O parecer depende dos documentos que o banco não entregou.' },
  [BUSCA]: { consumidor_gov: 'Ação proposta pelo banco: não houve reclamação administrativa.' },
};
function arquivos(s, v) {
  const { f, util, as, em, jaHoje, ha, hoje } = s, c = s.c;
  const campo = (caso, codigo) => { const valor = f.negocios.get(caso.id)[`UF_CRM_DX_${codigo}`]; return valor ? s.iso(Date.parse(valor)) : ''; };
  // Os documentos sobem dez minutos antes do envio da indicação.
  const antesDoEnvio = (caso) => { const envio = campo(caso, 'ENVEM'); return envio ? s.iso(Date.parse(envio) - 600000) : em(caso.dias.d0, '09:40'); };

  // Vitrine: a pasta de Ana Carolina Prado tem as sete categorias (pág. 13).
  documentos(s, v.ana, 'revisional', { em: antesDoEnvio(v.ana) });
  for (const [categoria, nomes, quando] of [
    ['Indicação e termos aceitos', ['Registro da indicação.pdf', 'Termos de conformidade aceitos.pdf', 'Print da anuência (WhatsApp).pdf', 'Contrato de honorários assinado.pdf'], as(v.ana.dias.anuencia, '09:13')],
    ['Juízo e decisões', ['Despacho - citação.pdf', 'Contestação do Banco X.pdf', 'Contrato juntado pela ré.pdf'], as(util(-9), '09:30')],
    ['Juízo e decisões', ['Decisão - liminar deferida.pdf'], jaHoje('10:42')],
    ['Retornos da parceira', ['Comprovante de residência atualizado.pdf'], as(util(-13), '11:04')],
    ['Peças do escritório', ['Petição inicial.pdf', 'Emenda à inicial.pdf', 'Manifestação sobre a citação.pdf', 'Pedido de tutela de urgência.pdf'], as(v.ana.dias.prot, '16:30')],
  ]) for (const nome of nomes) arquivar(s, v.ana, categoria, nome, { em: quando });
  c.pecaAna = arquivar(s, v.ana, 'Peças do escritório', 'replica_ana_prado_v1.docx', { em: as(util(-1), '14:10'), word: true });
  c.pecaJoana = arquivar(s, v.joana, 'Peças do escritório', 'apelacao_joana_mota_v1.docx', { em: jaHoje('09:38'), word: true });
  documentos(s, v.marcos, 'trabalhista', { em: jaHoje('09:20'), categoria: 'Documentos do cliente', varios: { holerites: 12 } });
  documentos(s, v.carla, 'revisional', { em: antesDoEnvio(v.carla), naoAplica: { seguro_resp: 'A seguradora ainda não respondeu ao requerimento; o protocolo do pedido está no item anterior.' } });
  documentos(s, v.otavio, 'revisional', { em: antesDoEnvio(v.otavio), naoAplica: { seguro_req: 'Contrato sem seguro.', seguro_resp: 'Contrato sem seguro.', consumidor_gov: 'Ação proposta pelo banco: não houve reclamação administrativa.' } });
  documentos(s, v.joao, 'revisional', { em: antesDoEnvio(v.joao), naoAplica: { veiculo: 'Empréstimo sem garantia de veículo.' } });

  // Teses revisionais: os 21 itens do checklist da parceira. O rascunho ainda está pela metade.
  const feitos = new Set([v.ana, v.carla, v.otavio, v.joao]);
  const revisionais = [v.mariaEmenda, v.joana, v.atrasado, v.retorno, c.bruno, c.bruna, c.precificar[2], c.orcar[0], ...c.distribuir, ...c.conferencia, ...c.devolvidas, ...c.elaboracao, ...c.novosAtivos,
    ...c.encerradas, ...c.naos, c.recusados[0], ...c.reprovadas];
  for (const caso of revisionais) if (!feitos.has(caso)) documentos(s, caso, 'revisional', { em: antesDoEnvio(caso), naoAplica: NAO_APLICA[caso.tese] });
  documentos(s, c.rascunhos[0], 'revisional', { em: jaHoje('09:50'), faltam: R.checklist('revisional').slice(12).map((i) => i.item) });
  for (const caso of c.ativos) {
    if (caso === v.ana) continue;
    arquivar(s, caso, 'Indicação e termos aceitos', 'Registro da indicação.pdf', { em: campo(caso, 'ENVEM') });
    arquivar(s, caso, 'Indicação e termos aceitos', 'Print da anuência (WhatsApp).pdf', { em: campo(caso, 'ANUEM') });
    arquivar(s, caso, 'Peças do escritório', 'Petição inicial.pdf', { em: em(caso.dias.prot, '15:30') });
    // quem protocolou há mais tempo não tem o prazo da petição inicial entre os cumpridos recentes: o comprovante entra direto
    if (caso.dias.prot < util(-45)) arquivar(s, caso, 'Protocolos', 'Comprovante de protocolo - petição inicial.pdf', { em: campo(caso, 'PROTEM') });
  }

  // Defesas da empresa: a inicial e a citação chegam com o pedido; o restante, depois do orçamento aprovado.
  for (const caso of [v.precificar, c.orcar[1], ...c.aprovadas, ...c.defesas, c.recusados[1]]) {
    documentos(s, caso, 'defesa_empresa', { em: antesDoEnvio(caso), faltam: caso.etapa === 'Em defesa · processo ativo' ? [] : ['contrato_social', 'procuracao', 'defesa_docs'] });
  }
  for (const caso of c.defesas) {
    arquivar(s, caso, 'Peças do escritório', 'Contestação.pdf', { em: em(caso.dias.prot, '15:30') });
    if (caso.dias.prot < util(-45)) arquivar(s, caso, 'Protocolos', 'Comprovante de protocolo - contestação.pdf', { em: campo(caso, 'PROTEM') });
  }

  // Trabalhista: os documentos são do cliente e ficam em "Documentos do cliente".
  const docs = (caso, o) => documentos(s, caso, 'trabalhista', { categoria: 'Documentos do cliente', em: campo(caso, 'REUNIAOEM') || campo(caso, 'CONTASSEM'), ...o });
  const [diego, rebeca, t3, t4, t5] = c.docs;
  docs(diego, { faltam: ['ctps', 'holerites'] });
  docs(rebeca, { em: jaHoje('08:40'), varios: { holerites: 3 } });
  docs(t3, { faltam: ['rescisao', 'fgts', 'provas'] });
  docs(t4, { faltam: ['holerites'] });
  docs(t5, { faltam: ['ctps', 'rescisao', 'fgts', 'holerites', 'provas'] });
  const soContrato = R.checklist('trabalhista').map((i) => i.item).filter((i) => i !== 'contrato_honorarios');
  for (const caso of c.reunioes) docs(caso, { em: campo(caso, 'CONTASSEM'), faltam: soContrato });
  for (const caso of [c.renataCosta, c.pastas[2], ...c.trabAtivos, ...c.acordos, ...c.trabEncerrados]) {
    docs(caso, { em: campo(caso, 'DISTEM') });
    if (caso.dias.prot) arquivar(s, caso, 'Peças do escritório', 'Reclamação trabalhista.pdf', { em: em(caso.dias.prot, '15:30') });
    if (caso.dias.prot && caso.dias.prot < util(-45)) arquivar(s, caso, 'Protocolos', 'Comprovante de protocolo - petição inicial.pdf', { em: campo(caso, 'PROTEM') });
    if (caso.acordo) arquivar(s, caso, 'Juízo e decisões', 'Ata de audiência - acordo homologado.pdf', { em: campo(caso, 'FASEEM') });
  }

  // Diligências: o que a parceira entregou fica em "Retornos da parceira"; o registro guarda qual arquivo é de qual item.
  const guardar = (id, itens, tentativas) => { f.negocios.get(id).UF_CRM_DX_TENTATIVAS = JSON.stringify({ itens, tentativas }); };
  guardar(v.diligencia, {
    1: arquivar(s, v.mariaEmenda, 'Retornos da parceira', 'Contrato de empréstimo assinado.pdf', { em: as(util(-2), '16:12') }),
    4: arquivar(s, v.mariaEmenda, 'Retornos da parceira', 'Comprovante de residência atualizado.pdf', { em: as(util(-2), '16:14') }),
  }, [
    { data: util(-4), meio: 'WhatsApp', resultado: 'Mensagem entregue, sem resposta' }, { data: util(-3), meio: 'Ligação', resultado: 'Chamou até cair' },
    { data: util(-2), meio: 'Ligação', resultado: 'Caixa postal' }, { data: util(-1), meio: 'WhatsApp', resultado: 'Mensagem visualizada, sem resposta' },
  ]);
  guardar(v.diligenciaEntregue, {
    1: arquivar(s, v.retorno, 'Retornos da parceira', 'CTPS digital.pdf', { em: jaHoje('09:28') }),
    2: arquivar(s, v.retorno, 'Retornos da parceira', 'Extratos bancários - 3 meses.pdf', { em: jaHoje('09:30') }),
  }, []);
  for (const d of c.diligencias) {
    const itens = {};
    for (const [n, nome] of Object.entries(d.entregues)) itens[n] = arquivar(s, d.caso, 'Retornos da parceira', nome, { em: d.em });
    if (Object.keys(itens).length || d.tentativas.length) guardar(d.id, itens, d.tentativas);
  }

  // Comprovantes do financeiro: DEXSATA/Financeiro/Comprovantes/AAAA-MM (a tabela anexos é preenchida em banco()).
  const raiz = f.pasta(f.pasta(IDS.drive.DEXSATA, 'Financeiro'), 'Comprovantes'), meses = {}, bytes = pdfMinimo('Comprovante');
  for (const k of c.comprovantes) {
    const mes = k.dia.slice(0, 7), pasta = meses[mes] || (meses[mes] = f.pasta(raiz, mes));
    k.quando = em(k.dia, '11:00');
    k.arquivoId = f.arquivo(pasta, k.nome, bytes, { em: k.quando });
    k.tamanho = bytes.length;
  }
}

// ---------- 8. banco do app ----------
function banco(s, v) {
  const { db, f, util, as, em, jaHoje, ha, hoje, antes } = s, c = s.c, mais = R.somaUteis, nomeDe = (id) => s.P[id].nome;
  // Parâmetros: os valores que o documento mostra. Onde ele mostra colchetes ([DIAS], [N], [MULTA], [JUROS]) fica sem valor.
  // As automações ficam ligadas no exemplo.
  const parametros = { dias_protocolo: 5, parado_dias: 60, anuencia_aviso_h: 72, fatura_aviso_dias: 3, aliquota_pct: 6, honorarios_pct: 30, rem_advogada_pct: 20, rem_comercial_pct: 10, repasse_dias: 5,
    auto_distribuir: true, auto_andamento: true, auto_faturas_etapa: true, auto_followups: true };
  for (const [k, valor] of Object.entries(parametros)) db.ins('config', { k, v: JSON.stringify(valor) });

  // ----- prazos da vitrine (ids 1 a 4, nesta ordem) -----
  const pAna = prazo(s, v.ana, { tipo: 'Réplica', prioridade: 'P1', inicio: util(-8), interna: hoje, fatal: util(1), ciencia: as(util(-8), '08:14'), criado: as(util(-8), '08:10'), publicacaoId: c.pubs.ana,
    revisao: 'validada', revisaoArquivo: c.pecaAna.id, revisaoNome: c.pecaAna.nome, revisaoNota: 'incluir pedido de perícia contábil', revisaoEm: as(util(-1), '17:40'), revisaoPor: 'Carlos Mendes' });
  const pJoana = prazo(s, v.joana, { tipo: 'Apelação', prioridade: 'P3', inicio: util(-7), interna: hoje, fatal: util(8), ciencia: as(util(-7), '09:02'), criado: as(util(-7), '08:30'), status: 'com_supervisor', publicacaoId: c.pubs.joana,
    revisao: 'enviada', revisaoArquivo: c.pecaJoana.id, revisaoNome: c.pecaJoana.nome, revisaoNota: 'Foquei na capitalização de juros. Confira, por favor, o pedido subsidiário sobre os honorários.', revisaoEm: jaHoje('09:40'), revisaoPor: 'Dra. Beatriz Lopes' });
  const pNelson = prazo(s, v.atrasado, { tipo: 'Contestação', prioridade: 'P1', inicio: util(-9), interna: util(-1), fatal: util(1), ciencia: as(util(-9), '10:12'), criado: as(util(-9), '09:20'), reagendamentos: 2, publicacaoId: c.pubs.nelson });
  prazo(s, c.lia, { tipo: 'Dar andamento', prioridade: 'P2', auto: true, inicio: hoje, interna: hoje, criado: jaHoje('07:00') });

  // ----- demais prazos em curso -----
  // [caso, tipo, prioridade, data interna, prazo fatal, { início (dias úteis atrás), … }]
  const gerados = (adv) => c.novosAtivos.filter((x) => x.advogado === adv && !/Couto|Teles|Campos|Antunes|Souza|Nunes|Fontoura|Vieira/.test(x.titulo));
  const g5 = gerados('905'), g8 = gerados('908'), g9 = gerados('909'), g0 = gerados('910'), el = c.elaboracao, df = c.defesas, tr = c.trabAtivos;
  const inicial = (caso, interna, o) => [caso, 'Petição inicial', 'P1', interna || caso.dias.limite, caso.dias.limite, { auto: true, desde: caso.dias.aceite, por: nomeDe(caso.advogado), ...o }];
  const emCurso = [
    // Dra. Beatriz Lopes: hoje (com os quatro da vitrine são os 6 da página 11), amanhã (4), +2 (3), +3 (5), +4 (1) e mais adiante
    inicial(c.luana, hoje, { reagendamentos: 1 }), [v.mariaEmenda, 'Emenda à inicial', 'P2', hoje, util(5), { desde: util(-6), publicacao: 'mariaEmenda' }], [c.marcosTeles, 'Provas', 'P3', hoje, util(6), { desde: util(-3), publicacao: 'marcosTeles' }],
    [c.vera, 'Audiência', 'P2', util(1), util(1), { desde: util(-10) }], [g5[1], 'Manifestação', 'P3', util(1), util(3)], [g5[3], 'Réplica', 'P2', util(1), util(3), { desde: util(-11) }], inicial(el[1], util(1), { reagendamentos: 1 }),
    [v.retorno, 'Emenda à inicial', 'P2', util(2), util(6), { desde: util(-4), publicacao: 'jose' }], [c.paulo, 'Contrarrazões', 'P2', util(2), util(9), { desde: util(-2) }], [g5[2], 'Manifestação', 'P3', util(2), util(4)],
    [g5[5], 'Provas', 'P2', util(3), util(5), { desde: util(-8) }], [g5[4], 'Manifestação', 'P3', util(3), util(6)], [g5[6], 'Contrarrazões', 'P2', util(3), util(8), { desde: util(-5) }], [g5[0], 'Emenda à inicial', 'P3', util(3), util(8)],
    [c.marcosTeles, 'Manifestação', 'P3', util(3), util(7)],
    [g5[3], 'Manifestação', 'P3', util(4), util(9)],
    [v.otavio, 'Contestação', 'P1', util(8), util(10), { desde: util(-1) }], [g5[1], 'Réplica', 'P2', util(9), util(12), { semCiencia: true, desde: hoje }], [g5[5], 'Audiência', 'P2', util(12), util(12), { semCiencia: true, desde: hoje }],
    // Dr. André Melo: 4 para hoje (um com ajuste pedido pelo supervisor)
    [g8[3], 'Réplica', 'P2', hoje, util(4), { desde: util(-6), reagendamentos: 1, revisao: 'ajuste', revisaoNome: 'replica_v1.docx', revisaoNota: 'Refazer o cálculo do indébito com a taxa média do Banco Central e citar o repetitivo do STJ.', revisaoEm: as(util(-1), '16:05'), revisaoPor: 'Carlos Mendes' }],
    [g8[5], 'Dar andamento', 'P2', hoje, null, { auto: true, desde: hoje, semCiencia: true }], [g8[2], 'Manifestação', 'P3', hoje, util(2)], [g8[4], 'Provas', 'P2', hoje, util(3), { reagendamentos: 2 }],
    inicial(el[2]), [df[1], 'Audiência', 'P2', util(6), util(6), { desde: util(-6) }], [df[3], 'Manifestação', 'P3', util(3), util(5)], [g8[1], 'Emenda à inicial', 'P3', util(5), util(9)], [df[3], 'Audiência', 'P2', util(14), util(14), { desde: util(-12) }],
    // Dra. Juliana Reis: 1 em atraso (com consulta ao supervisor) e 3 para hoje
    [g9[3], 'Emenda à inicial', 'P2', util(-1), util(6), { desde: util(-8), reagendamentos: 2 }],
    [g9[5], 'Dar andamento', 'P2', hoje, null, { auto: true, desde: hoje, semCiencia: true }], [g9[2], 'Réplica', 'P2', hoje, util(5), { desde: util(-4), reagendamentos: 1 }], inicial(el[3], hoje),
    [df[0], 'Manifestação', 'P3', util(4), util(7)], [g9[1], 'Manifestação', 'P3', util(3), util(5)], [g9[4], 'Embargos de declaração', 'P2', util(6), util(6)], [g9[0], 'Emenda à inicial', 'P3', util(7), util(10), { semCiencia: true, desde: hoje }],
    // Dr. Rodrigo Pires: 2 em atraso (o da vitrine e uma petição inicial fora do limite) e 2 para hoje
    inicial(el[5]), inicial(el[4]), [g0[4], 'Dar andamento', 'P2', hoje, null, { auto: true, desde: hoje, semCiencia: true }],
    [g0[2], 'Réplica', 'P2', util(2), util(5), { desde: util(-5), reagendamentos: 2, status: 'com_supervisor', revisao: 'enviada', revisaoNome: 'replica_v2.docx', revisaoNota: 'Segunda versão, com a impugnação aos documentos da contestação.', revisaoEm: jaHoje('11:20'), revisaoPor: 'Dr. Rodrigo Pires' }],
    [g0[3], 'Provas', 'P3', util(4), util(6), { reagendamentos: 1 }], [df[2], 'Manifestação', 'P3', util(5), util(8)], [g0[1], 'Manifestação', 'P3', util(6), util(9)],
    // Dra. Renata Moura (trabalhista)
    inicial(c.renataCosta), [tr[3], 'Audiência', 'P2', util(3), util(3), { desde: util(-6) }], [tr[4], 'Audiência', 'P2', util(6), util(6), { desde: util(-9) }], [tr[5], 'Audiência', 'P2', util(11), util(11), { desde: util(-4) }],
    [tr[6], 'Provas', 'P3', util(2), util(5)], [tr[8], 'Embargos de declaração', 'P2', hoje, util(3), { desde: util(-8) }], [c.marcelo, 'Manifestação', 'P3', hoje, util(2)],
  ];
  const revisoes = [];
  for (const [caso, tipo, prioridade, interna, fatal, o = {}] of emCurso) {
    const desde = o.desde || util(-2), criado = em(desde, o.auto && tipo === 'Dar andamento' ? '07:00' : '08:40');
    const dados = { tipo, prioridade, auto: o.auto, inicio: desde, interna, fatal, ciencia: o.semCiencia ? undefined : em(desde, '09:25'), criado, criadoPor: o.por, reagendamentos: o.reagendamentos,
      publicacaoId: o.publicacao ? c.pubs[o.publicacao] : undefined, status: o.status, revisao: o.revisao, revisaoNota: o.revisaoNota, revisaoEm: o.revisaoEm, revisaoPor: o.revisaoPor };
    if (o.revisaoNome) { const peca = arquivar(s, caso, 'Peças do escritório', o.revisaoNome, { em: o.revisaoEm, word: true }); Object.assign(dados, { revisaoArquivo: peca.id, revisaoNome: peca.nome }); }
    const id = prazo(s, caso, dados);
    if (o.publicacao) f.negocios.get(c.pubs[o.publicacao]).UF_CRM_DX_PRZCRIADO = String(id);
    if (o.revisao) revisoes.push([caso, id, o]);
    if (caso === g9[3]) c.prazoJuliana = id;
    if (caso === g8[3] && tipo === 'Réplica') c.prazoAndre = id;
  }
  for (const [chave, id] of [['ana', pAna], ['joana', pJoana], ['nelson', pNelson]]) f.negocios.get(c.pubs[chave]).UF_CRM_DX_PRZCRIADO = String(id);
  // Dois cancelados pela coordenação.
  for (const [caso, tipo, motivo] of [[g5[2], 'Audiência', 'Audiência redesignada pelo juízo: o prazo foi refeito com a nova data.'], [g8[0], 'Emenda à inicial', 'A emenda foi dispensada: o juízo reconsiderou o despacho.']]) {
    const id = prazo(s, caso, { tipo, prioridade: 'P3', inicio: util(-9), interna: util(-4), fatal: util(-2), status: 'cancelado', ciencia: as(util(-9), '09:30'), criado: as(util(-9), '08:50') });
    evento(s, caso, as(util(-5), '15:10'), 'prazo', 'Prazo cancelado', `${tipo}: ${motivo}`, '902', id);
  }

  // ----- prazos cumpridos: comprovante em "Protocolos", tempo líquido da peça e o registro no histórico -----
  const cumprir = (caso, tipo, quando, hora, minutos, o = {}) => {
    const cumprido = o.instante || em(quando, hora), desde = antes(quando, o.duracao || 6);
    const arq = o.semProtocolo ? null : arquivar(s, caso, 'Protocolos', o.arquivo || `Comprovante de protocolo - ${tipo.toLowerCase()}.pdf`, { em: cumprido });
    const id = prazo(s, caso, { tipo, prioridade: o.prioridade || 'P2', auto: o.auto, inicio: o.desde || desde, interna: o.interna || quando, fatal: o.fatal || mais(quando, 2), status: 'cumprido', ciencia: as(o.desde || desde, '09:20'),
      cumprido, criado: as(o.desde || desde, '08:45'), criadoPor: o.por, protocoloArquivo: arq ? arq.id : undefined, protocoloNome: arq ? arq.nome : undefined, semProtocolo: o.semProtocolo, minutos, reagendamentos: o.reagendamentos });
    db.ins('tempos', { usuario_id: caso.advogado, data: quando, categoria: 'peca', prazo_id: id, minutos });
    if (!o.semEvento) evento(s, caso, cumprido, 'prazo', arq ? 'Prazo cumprido com protocolo' : 'Prazo cumprido sem protocolo', arq ? `${tipo}: ${arq.nome} anexado` : `${tipo}: ${o.semProtocolo}`, caso.advogado, id);
    return id;
  };
  // Tempo líquido por nível, na ordem em que os prazos de cada advogado são lançados (N2 = 90 min e N3 = 60 min de tempo-padrão).
  const liquido = { 905: { N2: [82, 88, 85, 90, 80], N3: [55, 60, 58, 62, 54, 59, 58], N1: [103] }, 908: { N2: [95, 100, 90, 98, 92], N3: [60, 65, 62, 58, 64, 63], N1: [150] },
    909: { N2: [100, 105, 95, 100], N3: [70, 72, 68, 75, 65, 70, 71, 69, 70], N1: [110] }, 910: { N2: [130, 135, 125], N3: [95, 100, 90], N1: [127] }, 907: { N2: [88, 92, 85, 95, 90], N3: [61, 59, 63], N1: [115] } };
  const conta = {};
  const minutos = (adv, tipo) => { const nivel = R.TIPOS_PRAZO[tipo], lista = liquido[adv][nivel], k = `${adv}${nivel}`; conta[k] = (conta[k] || 0) + 1; return lista[(conta[k] - 1) % lista.length]; };
  // A petição inicial (ou a contestação, nas defesas) de quem protocolou nos últimos 45 dias úteis: cumprida na hora do protocolo.
  const protocolados = [...c.ativos, ...c.defesas, ...c.trabAtivos, ...c.acordos].filter((x) => x !== v.ana && x.dias.prot && x.dias.prot >= util(-45)).sort((a, b) => (a.dias.prot < b.dias.prot ? 1 : a.dias.prot > b.dias.prot ? -1 : a.id - b.id));
  for (const caso of protocolados) {
    const tipo = caso.defesa ? 'Contestação' : 'Petição inicial';
    cumprir(caso, tipo, caso.dias.prot, '16:00', minutos(caso.advogado, tipo), { auto: true, por: nomeDe(caso.advogado), instante: s.iso(Date.parse(f.negocios.get(caso.id).UF_CRM_DX_PROTEM)),
      desde: caso.dias.aceite, interna: caso.dias.limite < caso.dias.prot ? caso.dias.prot : caso.dias.limite, fatal: caso.dias.limite < caso.dias.prot ? caso.dias.prot : caso.dias.limite, prioridade: 'P1' });
  }
  // [caso, tipo, dia, hora, { … }] — os demais cumpridos dos últimos 30 dias úteis; os de hoje ficam por último
  const feitosNoPeriodo = [
    [c.paulo, 'Recurso especial', util(-14), '17:10'], [v.ana, 'Manifestação', util(-21), '15:05', { arquivo: 'Comprovante de protocolo - manifestação.pdf' }], [g5[3], 'Manifestação', util(-18), '11:40'],
    [g5[4], 'Emenda à inicial', util(-15), '16:20'], [c.vera, 'Provas', util(-11), '14:35'], [c.marcosTeles, 'Manifestação', util(-7), '10:50'], [g5[5], 'Manifestação', hoje, '10:15'], [g5[6], 'Embargos de declaração', hoje, '11:30'],
    [g8[4], 'Recurso especial', util(-19), '18:02', { arquivo: 'Comprovante de protocolo - recurso especial (agravo da tutela).pdf' }], [c.felipe, 'Réplica', util(-13), '16:48'], [g8[2], 'Manifestação', util(-20), '10:12', { reagendamentos: 1 }], [g8[4], 'Provas', util(-12), '15:27'],
    [c.felipe, 'Manifestação', util(-9), '11:05'], [df[3], 'Manifestação', util(-5), '14:14'], [g8[0], 'Manifestação', hoje, '09:55'], [g8[1], 'Manifestação', hoje, '11:48'],
    [g9[4], 'Contrarrazões', util(-10), '17:25', { reagendamentos: 2 }], [g9[1], 'Dar andamento', util(-13), '10:30', { semProtocolo: 'Processo conferido no sistema do tribunal: a carta de citação já tinha sido expedida.' }],
    [g9[2], 'Emenda à inicial', util(-22), '15:42'], [g9[3], 'Manifestação', util(-17), '11:18'], [g9[4], 'Embargos de declaração', util(-27), '16:05'], [c.clara, 'Manifestação', util(-8), '14:50', { reagendamentos: 1 }],
    [df[0], 'Manifestação', util(-2), '10:40'], [g9[0], 'Emenda à inicial', util(-3), '16:32'], [g9[2], 'Manifestação', hoje, '09:20'], [c.clara, 'Manifestação', hoje, '11:05'],
    [v.atrasado, 'Recurso especial', util(-20), '18:20', { reagendamentos: 1 }], [g0[2], 'Manifestação', util(-14), '15:15', { reagendamentos: 1 }], [g0[3], 'Provas', util(-10), '11:22'], [g0[0], 'Emenda à inicial', hoje, '10:35'],
    [tr[6], 'Manifestação', util(-12), '14:08'], [tr[6], 'Audiência', util(-6), '10:45', { semProtocolo: 'Audiência de instrução realizada: a ata é juntada ao processo pela própria vara.' }], [tr[8], 'Manifestação', util(-8), '16:11'],
  ];
  for (const [caso, tipo, quando, hora, o] of feitosNoPeriodo) cumprir(caso, tipo, quando, hora, minutos(caso.advogado, tipo), o);
  // Mais antigos (fora do período do índice): a petição inicial e a emenda de Ana Carolina Prado, como na página 13.
  const dAna = v.ana.dias;
  c.inicialAna = cumprir(v.ana, 'Petição inicial', dAna.prot, '16:41', 96, { auto: true, por: 'Dra. Beatriz Lopes', instante: as(dAna.prot, '16:41'), desde: dAna.aceite, interna: dAna.prot, fatal: dAna.limite, prioridade: 'P1',
    arquivo: 'comprovante_protocolo_inicial.pdf', reagendamentos: 1, semEvento: true });
  cumprir(v.ana, 'Emenda à inicial', util(-33), '15:12', 64, { arquivo: 'Comprovante de protocolo - emenda.pdf' });
  cumprir(v.joana, 'Réplica', util(-40), '16:30', 91);
  cumprir(v.atrasado, 'Contrarrazões', util(-36), '11:15', 102);

  // Tempo indireto dos últimos dias (conferência de pasta, atendimento pela IA, audiência e reunião), em minutos.
  const indireto = { 905: [135, 90, 90, 60], 908: [120, 75, 75, 60], 909: [105, 75, 180, 60], 910: [90, 60, 30, 60], 907: [60, 45, 120, 90] };
  for (const [adv, valores] of Object.entries(indireto)) {
    ['conferencia', 'ia', 'audiencia', 'reuniao'].forEach((categoria, i) => {
      [util(-2), util(-9), util(-16)].forEach((data) => db.ins('tempos', { usuario_id: adv, data, categoria, prazo_id: null, minutos: valores[i] / 3 }));
    });
  }

  // ----- histórico: o de Ana Carolina Prado (pág. 13) e o de Marcos Antônio Silva (pág. 19) são os do documento -----
  const a = v.ana;
  evento(s, a, as(dAna.d0, '16:05'), 'parceira', 'Indicação recebida', 'Revisa Mais · 4 aceites de conformidade registrados (IP 177.x.x.x)', 'auto');
  evento(s, a, as(dAna.anuencia, '09:12'), 'cliente', 'Anuência do cliente e contrato', 'respondeu 1 - SIM à IA Caroline e assinou o contrato digital · print salvo', 'ia');
  evento(s, a, as(dAna.aceite, '10:20'), 'coordenador', 'Distribuição e aceite da advogada', 'Dra. Beatriz Lopes conferiu os 21 documentos', '905');
  evento(s, a, as(mais(dAna.aceite, 3), '18:05'), 'prazo', 'Reagendamento', `Petição inicial: de ${br(mais(dAna.aceite, 3))} para ${br(dAna.prot)} · motivo: aguardar documento da parceira · por Beatriz Lopes`, '905', c.inicialAna);
  evento(s, a, as(dAna.prot, '16:41'), 'prazo', 'Prazo cumprido com protocolo', 'comprovante_protocolo_inicial.pdf anexado', '905', c.inicialAna);
  evento(s, a, as(util(-13), '11:02'), 'parceira', 'Retorno da parceira', 'declaração de hipossuficiência enviada · validada e baixada', '905');
  evento(s, a, as(util(-8), '08:10'), 'prazo', 'Prazo de réplica distribuído', 'Réplica distribuída por Carlos Mendes', '902', pAna);
  evento(s, a, as(util(-1), '17:40'), 'coordenador', 'Validação do coordenador', 'Carlos Mendes: impugnar documento e pedir perícia contábil', '902', pAna);
  evento(s, a, jaHoje('10:42'), 'processo', 'Movimentação do processo', 'liminar deferida · cliente avisada pela IA', 'ia');
  const m = v.marcos;
  evento(s, m, as(util(-4), '19:40'), 'sistema', 'Lead chegou do anúncio "Rescisão" (Meta Ads)', '', 'auto');
  evento(s, m, as(util(-4), '19:42'), 'cliente', 'IA Fernanda qualificou: vínculo, período e verbas', 'conversa salva', 'fernanda');
  evento(s, m, as(util(-3), '10:00'), 'cliente', 'Contrato enviado', 'lembrete em 24h', '906');
  evento(s, m, as(util(-2), '08:15'), 'cliente', 'Contrato assinado digitalmente', '', 'auto');
  evento(s, m, as(util(-1), '14:00'), 'cliente', 'Reunião com Lúcia (comercial) e Dra. Renata', 'ata anexada', '906');
  evento(s, m, jaHoje('09:30'), 'documento', 'Documentos completos', 'pasta enviada à advogada', '906');
  // Os outros casos da vitrine e o que a equipe fez hoje.
  evento(s, v.joana, as(util(-7), '08:30'), 'prazo', 'Prazo criado', `Apelação para Dra. Beatriz Lopes · data interna ${br(hoje)} · prazo fatal ${br(util(8))}`, '902', pJoana);
  evento(s, v.joana, jaHoje('09:40'), 'coordenador', 'Peça enviada para revisão do supervisor', `${c.pecaJoana.nome} — Foquei na capitalização de juros. Confira, por favor, o pedido subsidiário sobre os honorários.`, '905', pJoana);
  evento(s, v.atrasado, as(util(-9), '09:20'), 'prazo', 'Prazo criado', `Contestação para Dr. Rodrigo Pires · data interna ${br(util(-4))} · prazo fatal ${br(util(1))}`, '902', pNelson);
  evento(s, v.atrasado, as(util(-4), '17:30'), 'prazo', 'Reagendamento', `Contestação: de ${br(util(-4))} para ${br(util(-2))} · motivo: aguardando a planilha de cálculo do perito assistente`, '910', pNelson);
  evento(s, v.atrasado, as(util(-2), '18:10'), 'prazo', 'Reagendamento', `Contestação: de ${br(util(-2))} para ${br(util(-1))} · motivo: planilha recebida no fim do dia, falta revisar os cálculos`, '910', pNelson);
  evento(s, v.mariaEmenda, as(util(-5), '11:10'), 'parceira', 'Diligência pedida à parceira', 'Emenda à inicial: contrato, contracheques, extrato do benefício e comprovante de residência', '905');
  evento(s, v.mariaEmenda, jaHoje('09:48'), 'parceira', 'Pedido de baixa da diligência', 'Revisa Mais: sem contato com o cliente final · termo de risco assinado', 'auto');
  evento(s, v.retorno, jaHoje('09:30'), 'parceira', 'Retorno da parceira', 'CTPS e extratos bancários entregues · aguardando validação', 'auto');
  evento(s, v.otavio, as(util(-1), '07:00'), 'coordenador', 'Caso distribuído com urgência', 'Busca e apreensão com liminar cumprida: conferência prioritária', 'auto');
  evento(s, v.leadHumano, ha(120), 'cliente', 'Cliente pediu atendimento humano', 'IA Fernanda avisou a equipe comercial', 'fernanda');
  evento(s, v.leadContrato, ha(24 * 60), 'cliente', 'Contrato enviado', 'lembrete em 24h', '906');
  for (const [caso, id, o] of revisoes) {
    if (o.revisao === 'ajuste') evento(s, caso, o.revisaoEm, 'coordenador', 'Supervisor pediu ajuste na peça', o.revisaoNota, '902', id);
    else evento(s, caso, o.revisaoEm, 'coordenador', 'Peça enviada para revisão do supervisor', `${o.revisaoNome} — ${o.revisaoNota}`, caso.advogado, id);
  }
  for (const caso of c.parados) evento(s, caso, jaHoje('07:00'), 'prazo', 'Prazo criado', `Dar andamento para ${nomeDe(caso.advogado)} · data interna ${br(hoje)} · criado automaticamente`, 'auto');

  // ----- consultas ao supervisor: aguardando (1 e 3), validada (2 e 5) e respondida (4) -----
  const consulta = (prazoId, caso, autor, assunto, status, falas, fechado) => {
    const id = db.ins('consultas', { prazo_id: prazoId, caso_id: caso.id, autor_id: autor, autor_nome: nomeDe(autor), assunto, status, criado_em: falas[0][2], fechado_em: fechado || null });
    for (const [quem, texto, quando] of falas) db.ins('consulta_msgs', { consulta_id: id, autor_id: quem, autor_nome: nomeDe(quem), texto, quando });
    evento(s, caso, falas[0][2], 'coordenador', 'Consulta ao supervisor', assunto, autor, prazoId);
    if (falas.length > 1) evento(s, caso, falas[1][2], 'coordenador', 'Consulta respondida pelo supervisor', assunto, falas[1][0], prazoId);
    if (fechado) evento(s, caso, fechado, 'coordenador', 'Consulta validada e devolvida pelo supervisor', assunto, '902', prazoId);
    return id;
  };
  consulta(pJoana, v.joana, '905', 'Apelação · Joana L. Mota', 'aguardando', [['905', '@Carlos Mendes a sentença não analisou a capitalização de juros. Recorro só desse ponto ou também dos honorários?', jaHoje('10:05')]]);
  consulta(pAna, v.ana, '905', 'Réplica · Ana C. Prado', 'validada', [['905', 'A ré juntou contrato diferente do da inicial. Peço perícia?', as(util(-1), '16:20')],
    ['902', 'Sim, impugne o documento e peça perícia contábil. Mantida a prioridade P1.', as(util(-1), '17:38')]], as(util(-1), '17:39'));
  consulta(c.prazoJuliana, g9[3], '909', `Emenda à inicial · ${g9[3].titulo}`, 'aguardando', [['909', 'Juízo pediu valor da causa recalculado. Uso o parecer contábil?', jaHoje('11:15')]]);
  consulta(c.prazoAndre, g8[3], '908', `Réplica · ${g8[3].titulo}`, 'respondida', [['908', 'O banco juntou planilha nova na contestação. Impugno agora ou espero a perícia?', as(util(-1), '10:30')],
    ['902', 'Impugne já na réplica, ponto a ponto, e reitere o pedido de perícia contábil.', as(util(-1), '11:12')]]);
  consulta(pNelson, v.atrasado, '910', 'Contestação · Nelson G. Batista', 'validada', [['910', 'Os embargos discutem só os juros de mora. Vale impugnar também a planilha do banco?', as(util(-6), '14:40')],
    ['902', 'Vale. Impugne a planilha e junte o cálculo do perito assistente.', as(util(-6), '15:55')], ['910', 'Combinado, peço a planilha ao perito hoje.', as(util(-6), '16:10')]], as(util(-6), '16:30'));

  // ----- avisos da coordenação -----
  const aviso = (autor, alvo, texto, quando, ativo = 1) => db.ins('avisos', { autor_id: autor, autor_nome: nomeDe(autor), alvo, texto, ativo, criado_em: quando });
  aviso('902', 'equipe', 'Priorizar busca e apreensão antes das réplicas nesta semana.', as(util(-1), '08:05'));
  aviso('903', 'equipe', 'O sistema do TJRS fica fora do ar hoje das 12h às 14h para manutenção. Protocolem antes ou depois.', jaHoje('08:20'));
  aviso('902', '905', 'Beatriz, a audiência de Vera L. Campos de amanhã será por videoconferência: o link está na pasta do caso.', jaHoje('08:45'));
  aviso('902', 'equipe', 'Escala do plantão do recesso publicada no mural.', as(util(-12), '09:00'), 0);

  // ----- agenda da semana -----
  const agenda = (usuario, data, hora, titulo, tipo, duracao, detalhe, caso) => db.ins('agenda', { usuario_id: usuario, data, hora, titulo, detalhe: detalhe || '', tipo, duracao_min: duracao, caso_id: caso ? caso.id : null, criado_em: as(util(-3), '09:00') });
  agenda('905', hoje, '14:00', 'Retorno à cliente Maria A. Souza', 'compromisso', 30, 'Explicar a emenda à inicial e pedir os contracheques', v.mariaEmenda);
  agenda('905', util(1), '10:00', 'Audiência de instrução · Vera L. Campos', 'audiencia', 90, 'Videoconferência · o link está na pasta do caso', c.vera);
  agenda('905', util(2), '09:00', 'Reunião de equipe', 'reuniao', 60, 'Pauta: prazos da semana e casos urgentes');
  agenda('905', util(4), '15:00', 'Despacho com o juiz · Otávio B. Ramos', 'compromisso', 45, '1ª Vara Cível de Canoas · pedido de restituição do veículo', v.otavio);
  agenda('908', hoje, '11:00', 'Despacho com o coordenador', 'reuniao', 30, 'Ajustes da réplica devolvida');
  agenda('908', util(2), '09:00', 'Reunião de equipe', 'reuniao', 60, 'Pauta: prazos da semana e casos urgentes');
  agenda('908', util(6), '14:30', `Audiência de conciliação · ${df[1].titulo}`, 'audiencia', 60, 'Defesa da Crédito Justo Assessoria', df[1]);
  agenda('909', util(1), '13:30', 'Atendimento por vídeo · cliente', 'compromisso', 30, 'Explicar a sentença e os próximos passos', g9[4]);
  agenda('909', util(2), '09:00', 'Reunião de equipe', 'reuniao', 60, 'Pauta: prazos da semana e casos urgentes');
  agenda('910', util(2), '09:00', 'Reunião de equipe', 'reuniao', 60, 'Pauta: prazos da semana e casos urgentes');
  agenda('910', util(3), '16:00', 'Reunião com o perito assistente', 'compromisso', 45, 'Planilha de cálculo dos embargos', v.atrasado);
  agenda('907', util(1), '10:00', `Reunião de assinatura · ${c.reunioes[1].titulo}`, 'reuniao', 45, 'Com Lúcia (comercial)', c.reunioes[1]);
  agenda('907', util(3), '09:30', `Audiência inicial · ${tr[3].titulo}`, 'audiencia', 60, s.f.negocios.get(tr[3].id).UF_CRM_DX_TRIBUNAL, tr[3]);
  agenda('906', hoje, '14:00', 'Reunião de assinatura · Paula R. Dias', 'reuniao', 45, 'Com a Dra. Renata Moura', c.reunioes[0]);
  agenda('906', util(1), '10:00', `Reunião de assinatura · ${c.reunioes[1].titulo}`, 'reuniao', 45, 'Com a Dra. Renata Moura', c.reunioes[1]);
  agenda('906', util(1), '15:30', `Reunião de assinatura · ${c.reunioes[2].titulo}`, 'reuniao', 45, 'Com a Dra. Renata Moura', c.reunioes[2]);
  agenda('906', util(2), '11:00', `Reunião de assinatura · ${c.reunioes[3].titulo}`, 'reuniao', 45, 'Com a Dra. Renata Moura', c.reunioes[3]);
  agenda('902', hoje, '17:00', 'Distribuição dos prazos da semana', 'compromisso', 60, 'Publicações pendentes e redistribuições');
  agenda('902', util(2), '09:00', 'Reunião de equipe', 'reuniao', 60, 'Pauta: prazos da semana e casos urgentes');
  agenda('903', util(1), '14:00', 'Reunião com a Revisa Mais Consultoria', 'reuniao', 60, 'Pedidos devolvidos e diligências em aberto');

  // ----- follow-ups do comercial (pág. 18): de hoje, atrasados, futuros, feitos e cancelado; automáticos (IA Fernanda) e manuais -----
  // [caso, quando, o que fazer, detalhe, responsável ('ia' = automático: a IA Fernanda executa e a responsável é a comercial), canal, { status, feitoEm, feitoPor, criado }]
  const seguir = (caso, quando, oque, detalhe, quem, canal, o = {}) => db.ins('followups', { caso_id: caso.id, cliente: caso.titulo, quando, oque, detalhe, responsavel_id: quem === 'ia' ? '906' : quem, responsavel_nome: nomeDe(quem === 'ia' ? '906' : quem),
    canal, auto: quem === 'ia' ? 1 : 0, status: o.status || 'aberto', feito_em: o.feitoEm || null, feito_por: o.feitoPor || null, criado_em: o.criado || as(util(-1), '18:00') });
  const [, douglas] = c.qualificando, [, pauloRamos, , contratoParado] = c.contratos, [paula, r2, r3] = c.reunioes, [diego, rebeca] = c.docs, tais = c.novos[4];
  seguir(v.leadContrato, as(hoje, '10:00'), 'Cobrar assinatura', '24h sem assinar', 'ia', 'WhatsApp automático', { criado: ha(24 * 60) });
  seguir(v.leadHumano, as(hoje, '15:00'), 'Ligar para a cliente', 'Pediu para falar com uma pessoa', '906', 'Telefone', { criado: ha(118) });
  seguir(paula, as(hoje, '14:00'), 'Reunião de assinatura', 'Com a Dra. Renata Moura', '906', 'Videochamada');
  seguir(diego, hoje, 'Cobrar documentos', 'Faltam a CTPS e os holerites · 3º aviso', '906', 'Ligação + WhatsApp');
  seguir(rebeca, hoje, 'Enviar a pasta à advogada', 'Documentos completos', '906', 'CRM');
  seguir(v.marcos, hoje, 'Conferir a pasta e dar o aceite', 'Pasta enviada hoje pelo comercial', '907', 'CRM', { criado: jaHoje('09:30') });
  seguir(tais, as(util(-1), '10:00'), 'Retomar o lead', 'Sem resposta há 2 dias', '906', 'WhatsApp', { criado: as(util(-2), '18:00') });
  seguir(contratoParado, as(util(-2), '09:00'), 'Cobrar assinatura', 'Contrato enviado há 3 dias', 'ia', 'WhatsApp automático', { criado: as(util(-3), '11:00') });
  seguir(pauloRamos, as(util(1), '09:10'), 'Cobrar assinatura', 'Lembrete de 24h do contrato', 'ia', 'WhatsApp automático', { criado: jaHoje('09:10') });
  seguir(douglas, as(util(1), '11:00'), 'Retomar a qualificação', 'Ficou de enviar o termo de rescisão', '906', 'WhatsApp');
  seguir(r2, as(util(1), '10:00'), 'Reunião de assinatura', 'Com a Dra. Renata Moura', '906', 'Videochamada');
  seguir(r3, as(util(1), '15:30'), 'Reunião de assinatura', 'Com a Dra. Renata Moura', '906', 'Videochamada');
  seguir(v.marcos, as(util(-3), '10:00'), 'Cobrar assinatura', 'Lembrete de 24h do contrato', 'ia', 'WhatsApp automático', { status: 'feito', feitoEm: as(util(-2), '08:16'), feitoPor: 'IA Fernanda', criado: as(util(-3), '10:00') });
  seguir(v.marcos, as(util(-1), '14:00'), 'Reunião de assinatura', 'Com a Dra. Renata Moura', '906', 'Videochamada', { status: 'feito', feitoEm: as(util(-1), '14:50'), feitoPor: 'Lúcia Andrade', criado: as(util(-2), '09:00') });
  seguir(c.renataCosta, as(util(-2), '09:00'), 'Enviar a pasta à advogada', 'Documentos completos', '906', 'CRM', { status: 'feito', feitoEm: as(util(-2), '09:40'), feitoPor: 'Lúcia Andrade', criado: as(util(-3), '17:00') });
  seguir(c.desqualificados[2], as(util(-3), '10:00'), 'Retomar o lead', 'Sem resposta', '906', 'WhatsApp', { status: 'cancelado', criado: as(util(-6), '10:00') });
  // os dois primeiros avisos dos documentos de Diego F. Lima (automáticos, a cada 2 dias úteis) e o lembrete de 72h do contrato de Paulo T. Ramos
  seguir(diego, as(util(-4), '15:10'), 'Cobrar documentos', 'Lista dos documentos enviada depois da reunião · 1º aviso', 'ia', 'WhatsApp automático', { status: 'feito', feitoEm: as(util(-4), '15:10'), feitoPor: 'IA Fernanda', criado: as(util(-4), '15:00') });
  seguir(diego, as(util(-2), '10:00'), 'Cobrar documentos', 'Faltam a CTPS e os holerites · 2º aviso', 'ia', 'WhatsApp automático', { status: 'feito', feitoEm: as(util(-2), '10:00'), feitoPor: 'IA Fernanda', criado: as(util(-4), '15:10') });
  seguir(pauloRamos, as(util(3), '09:10'), 'Cobrar assinatura', 'Lembrete de 72h do contrato', 'ia', 'WhatsApp + aviso ao comercial', { criado: jaHoje('09:10') });

  // ----- conversas das IAs (ids 1 a 3, nesta ordem). As conversas dos cenários A e B da página 24 (Carla M. Ribeiro, João P. Lima e
  // Bruno C. Viana) e a que a coordenação assumiu (Otávio B. Ramos) vêm da extensão demo/ia.js, com os textos do módulo da IA. -----
  const t0 = Math.max(s.agoraMs - 220 * 60000, Date.parse(jaHoje('10:45')));
  conversaIa(s, a, 'caroline', 'aguarda_humano', [
    ['cliente', 'Como está meu processo?', s.iso(t0 - 120000)],
    ['ia', 'Olá, Ana! A liminar foi deferida hoje. O próximo passo é a réplica, que está com a Dra. Beatriz.', s.iso(t0 - 90000)],
    ['cliente', 'Quero falar com a advogada sobre a liminar', s.iso(t0 - 15000)],
    ['ia', 'Claro! Já avisei a Dra. Beatriz Lopes.', s.iso(t0)],
  ], { aguardaDesde: s.iso(t0) });
  const q = Date.parse(as(util(-4), '19:40'));
  conversaIa(s, m, 'fernanda', 'encerrada', [
    ['ia', 'Olá, Marcos! Sou a Fernanda, assistente virtual do escritório. Você trabalhou com carteira assinada?', s.iso(q + 20000)],
    ['cliente', 'Sim, 3 anos. Saí em outubro.', s.iso(q + 55000)],
    ['ia', 'Recebeu todas as verbas da rescisão? Fazia horas extras?', s.iso(q + 70000)],
    ['cliente', 'Não recebi a multa do FGTS e fazia extra todo dia.', s.iso(q + 110000)],
  ]);
  // Juliana A. Neves espera há 2h — nunca mais do que Ana, que é quem abre a fila. Logo depois da meia-noite, quando Ana espera há
  // menos de um minuto, o piso de 1 minuto passaria Juliana à frente: então ela chegou um segundo depois de Ana.
  const espera = Math.min(120 * 60000, Math.max(60000, s.agoraMs - t0 - 600000)), j0 = Math.min(s.agoraMs, Math.max(s.agoraMs - espera, t0 + 1000));
  conversaIa(s, v.leadHumano, 'fernanda', 'aguarda_humano', [
    ['ia', 'Olá, Juliana! Sou a Fernanda, assistente virtual do escritório. Você trabalhou com carteira assinada?', s.iso(j0 - 28 * 60000)],
    ['cliente', 'Sim, mas a empresa não depositou meu FGTS. Prefiro falar com uma pessoa.', s.iso(j0 - 60000)],
    ['ia', 'Sem problema, Juliana. Vou chamar alguém da nossa equipe para falar com você.', s.iso(j0)],
  ], { aguardaDesde: s.iso(j0) });

  // ----- comprovantes do financeiro (os arquivos já estão no Drive) -----
  for (const k of c.comprovantes) db.ins('anexos', { tipo: k.tipo, negocio_id: k.id, arquivo_id: k.arquivoId, nome: k.nome, tamanho: k.tamanho, criado_em: k.quando, criado_por: 'Setor financeiro' });
}

// ---------- 9. acervo: jurisprudências (PDF) e modelos de peça (Word), em subpastas por tema ----------
// Os nomes citam a tese e o tipo de peça, que é por onde a sugestão da IA e a busca da tela encontram o arquivo.
const ACERVO_JURIS = {
  'Revisão de veículos': [
    'TJRS · apelação cível · capitalização de juros não pactuada', 'STJ · recurso repetitivo · capitalização mensal', 'TJRS · contrato divergente juntado pela ré',
    'TJRS · apelação cível · tarifa de avaliação do bem sem prova do serviço', 'STJ · súmula 530 · taxa média de mercado', 'TJRS · agravo de instrumento · liminar para manter a posse do veículo',
  ],
  'Revisão de empréstimos': [
    'STJ · recurso repetitivo · juros remuneratórios e taxa média', 'TJRS · apelação cível · empréstimo consignado e margem', 'TJRS · apelação cível · seguro prestamista como venda casada',
    'TJSC · apelação cível · repetição do indébito em dobro',
  ],
  'Revisão de imóveis': ['STJ · recurso especial · capitalização na tabela Price', 'TJRS · apelação cível · seguro habitacional e livre escolha', 'TJRS · agravo de instrumento · suspensão do leilão extrajudicial'],
  'Busca e apreensão': ['STJ · recurso repetitivo · purgação da mora pelo valor integral', 'TJRS · agravo de instrumento · notificação inválida e mora não comprovada', 'TJRS · apelação cível · encargos abusivos afastam a mora'],
  'Agronegócio': ['STJ · recurso especial · alongamento da dívida rural', 'TJRS · apelação cível · cédula rural e juros acima de 12% ao ano'],
  'Exibição de documentos': ['STJ · recurso repetitivo · exibição de documentos e pedido administrativo prévio', 'TJRS · apelação cível · exibição de contrato e honorários'],
  'Trabalhista': ['TST · súmula 338 · ônus da prova da jornada', 'TRT4 · recurso ordinário · horas extras e cartão de ponto britânico', 'TRT4 · recurso ordinário · vínculo sem registro e prova testemunhal', 'TST · recurso de revista · insalubridade e laudo pericial'],
};
const ACERVO_MODELOS = {
  'Revisão de veículos': [
    'Réplica · TJRS · Banco X · contrato divergente', 'Réplica · TJRS · Banco X · revisional veicular', 'Petição inicial · revisional veicular · capitalização e tarifas',
    'Emenda à inicial · revisional veicular · comprovante de residência', 'Apelação · revisional veicular · sentença de improcedência', 'Contrarrazões · revisional veicular · apelação do banco',
  ],
  'Revisão de empréstimos': ['Petição inicial · revisional de empréstimo · juros acima da taxa média', 'Réplica · revisional de empréstimo · consignado', 'Embargos de declaração · omissão sobre a repetição do indébito'],
  'Revisão de imóveis': ['Petição inicial · revisional imobiliária · tabela Price', 'Manifestação · laudo contábil · financiamento imobiliário'],
  'Busca e apreensão': ['Contestação · busca e apreensão · mora não comprovada', 'Agravo de instrumento · busca e apreensão · liminar'],
  'Defesa da empresa': ['Contestação · ação de cobrança · defesa da parceira', 'Contestação · indenizatória · defesa da parceira', 'Contestação de embargos · execução'],
  'Exibição de documentos': ['Petição inicial · exibição de documentos · contrato bancário'],
  'Trabalhista': ['Petição inicial · reclamatória trabalhista · rescisão e FGTS', 'Petição inicial · reclamatória trabalhista · horas extras', 'Manifestação · acordo trabalhista · minuta', 'Recurso ordinário · horas extras'],
};
function acervo(s) {
  let n = 0;
  const guardar = (raiz, temas, ext, bytesDe) => {
    for (const [tema, nomes] of Object.entries(temas)) {
      const pasta = s.f.pasta(raiz, tema);
      // o acervo foi montado aos poucos: cada arquivo entrou num dia (útil) diferente dos últimos meses
      for (const nome of nomes) s.f.arquivo(pasta, nomeArquivo(`${nome}.${ext}`), bytesDe(nome, tema), { em: s.as(s.recente(12 + ((n++ * 17) % 230)), hm(9 + (n % 8), (n * 13) % 60)) });
    }
  };
  guardar(IDS.drive['Jurisprudências'], ACERVO_JURIS, 'pdf', (nome) => pdfMinimo(nome));
  guardar(IDS.drive['Modelos de peça'], ACERVO_MODELOS, 'docx', (nome, tema) => wordMinimo([nome, `Modelo de peça do escritório · ${tema}.`, 'EXCELENTÍSSIMO SENHOR DOUTOR JUIZ DE DIREITO…', 'Documento de exemplo do CRM DEXSATA.']));
}

// ---------- 10. extensões e criação ----------
// Cada crm/demo/<módulo>.js exporta (s) => { … } e acrescenta o que a tela dele precisa. Extensão que falha é pulada: o exemplo abre igual.
async function rodarExtensoes(s, pasta, quais) {
  const falhas = [];
  let nomes = [];
  try {
    nomes = fs.readdirSync(pasta, { withFileTypes: true }).filter((d) => d.isFile() && d.name.endsWith('.js')).map((d) => d.name.slice(0, -3)).sort();
  } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e; }
  if (Array.isArray(quais)) {
    const pedidas = quais.map(String);
    for (const q of pedidas) if (!nomes.includes(q)) falhas.push({ arquivo: `${q}.js`, erro: 'A extensão pedida não existe em crm/demo.' });
    nomes = nomes.filter((n) => pedidas.includes(n));
  }
  for (const nome of nomes) {
    try {
      const montar = require(path.join(pasta, `${nome}.js`));
      if (typeof montar !== 'function') throw new Error('a extensão tem de exportar uma função (s) => { … }.');
      await montar(s);
    } catch (e) {
      console.error(`dados de exemplo: a extensão demo/${nome}.js falhou e foi pulada —`, e);
      falhas.push({ arquivo: `${nome}.js`, erro: String((e && e.message) || e) });
    }
  }
  return falhas;
}

// criar({ relogio, extensoes }) → { bx, db, f, personas, falhas }
//   relogio   — () => Date; todas as datas são relativas ao dia de Brasília que ele der.
//   extensoes — lista de nomes (sem ".js") para rodar só essas; sem a opção, rodam todas as de crm/demo em ordem alfabética.
//   pasta     — só para o teste: outra pasta de extensões no lugar de crm/demo.
async function criar({ relogio = () => new Date(), extensoes, pasta } = {}) {
  const s = contexto(relogio);
  try {
    s.db.tx(() => {
      pessoasEParceiras(s);
      const v = vitrine(s);
      indicacoes(s, v);
      trabalhistas(s, v);
      operacao(s, v);
      financeiro(s, v);
      arquivos(s, v);
      banco(s, v);
      acervo(s);
    });
    // Os ajudantes de hora são os da base: as(d, hh:mm), em(d, hh:mm) (algo que já aconteceu), jaHoje(hh:mm) (hoje, nunca no
    // futuro) e ha(minutos) — a extensão não reescreve a regra do "já aconteceu hoje".
    const publico = { f: s.f, db: s.db, bx: s.bx, relogio, hoje: s.hoje, dia: s.dia, util: s.util, P: s.P, empresas: s.empresas, casos: s.casos,
      as: s.as, em: s.em, jaHoje: s.jaHoje, ha: s.ha };
    const falhas = await rodarExtensoes(publico, pasta || path.join(__dirname, 'demo'), extensoes);
    s.bx.limparCache();
    return { bx: s.bx, db: s.db, f: s.f, personas: PERSONAS.map((p) => ({ ...p })), falhas };
  } catch (e) {
    s.db.fechar();
    throw e;
  }
}

module.exports = { PERSONAS, VITRINE, criar, pdfMinimo, wordMinimo, cpfDe, cnpjDe, cnj };
