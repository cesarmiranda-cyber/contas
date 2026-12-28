'use strict';
// Definição única dos campos da OS no SPA. O setup cria a partir daqui e o app lê/grava a partir daqui.
// tipo = tipo do Bitrix24. `f` = formato usado pelo app. `sis` = preenchido só pelo servidor. `multi` = aceita vários arquivos.
const PREFIXO = 'OSQ_';
const texto = (rows = 1) => ({ SIZE: 60, ROWS: rows });
const dec = { PRECISION: 2 };

const LISTAS = {
  prioridade: ['Baixa', 'Normal', 'Alta', 'Urgente'],
  origem: ['Anúncio', 'Site', 'Indicação', 'Balcão', 'WhatsApp', 'Cliente antigo', 'Outro'],
  formaPgto: ['À vista', 'Pix', 'Cartão', 'Parcelado', 'Faturado'],
  statusPgto: ['Pendente', 'Parcial', 'Pago'],
  // Opções das linhas repetíveis (gravadas dentro da lista, não são campos do Bitrix).
  tipoItem: ['Bico injetor', 'Bomba injetora', 'Bomba de alta', 'Outro'],
  servicoItem: ['Teste', 'Reparo', 'Limpeza', 'Codificação', 'Diagnóstico', 'Outro'],
  resultado: ['Aprovado', 'Reprovado', 'Reparado'],
  destino: ['Devolvido ao cliente', 'Substituído', 'Vendido novo', 'Casco retido'],
  condicao: ['Novo', 'Remanufaturado', 'Usado'],
};

const C = (key, code, tipo, label, secao, extra = {}) => ({ key, code: PREFIXO + code, tipo, label, secao, ...extra });
const CAMPOS = [
  // 1. Cliente (retrato do cadastro no momento da OS; o vínculo com Contato/Empresa é o campo nativo "Cliente")
  C('clienteNome', 'CLIENTE_NOME', 'string', 'Cliente · Nome / Razão social', 'cliente', { filtro: 'S' }),
  C('cpfCnpj', 'CPF_CNPJ', 'string', 'Cliente · CPF/CNPJ', 'cliente', { filtro: 'S' }),
  C('telefone', 'TELEFONE', 'string', 'Cliente · Telefone / WhatsApp principal', 'cliente'),
  C('telefone2', 'TELEFONE2', 'string', 'Cliente · Telefone alternativo', 'cliente'),
  C('email', 'EMAIL', 'string', 'Cliente · E-mail', 'cliente'),
  C('endRua', 'END_RUA', 'string', 'Endereço · Rua', 'cliente'),
  C('endNumero', 'END_NUMERO', 'string', 'Endereço · Número', 'cliente'),
  C('endBairro', 'END_BAIRRO', 'string', 'Endereço · Bairro', 'cliente'),
  C('endCidade', 'END_CIDADE', 'string', 'Endereço · Cidade', 'cliente'),
  C('endUf', 'END_UF', 'string', 'Endereço · UF', 'cliente'),
  C('endCep', 'END_CEP', 'string', 'Endereço · CEP', 'cliente'),
  C('contatoResp', 'CONTATO_RESP', 'string', 'Cliente · Contato responsável (quem autoriza)', 'cliente'),
  C('origem', 'ORIGEM', 'enumeration', 'Cliente · Origem', 'cliente', { lista: 'origem', filtro: 'I' }),
  C('obsCliente', 'OBS_CLIENTE', 'string', 'Cliente · Observações', 'cliente', { settings: texto(4) }),
  // 2. Cabeçalho
  C('numero', 'NUMERO', 'integer', 'Nº da OS', 'cabecalho', { sis: true, filtro: 'I' }),
  C('entrada', 'ENTRADA', 'datetime', 'Data/hora de entrada', 'cabecalho', { filtro: 'I' }),
  C('previsao', 'PREVISAO', 'date', 'Data prevista de entrega', 'cabecalho', { filtro: 'I' }),
  C('pronto', 'PRONTO', 'datetime', 'Data/hora pronto', 'cabecalho', { filtro: 'I' }),
  C('saida', 'SAIDA', 'datetime', 'Data/hora de saída/entrega', 'cabecalho', { filtro: 'I' }),
  C('garantiaDias', 'GARANTIA_DIAS', 'integer', 'Garantia · Prazo (dias)', 'cabecalho'),
  C('garantiaAte', 'GARANTIA_ATE', 'date', 'Garantia até', 'cabecalho', { sis: true, filtro: 'I' }),
  C('prioridade', 'PRIORIDADE', 'enumeration', 'Prioridade', 'cabecalho', { lista: 'prioridade', filtro: 'I' }),
  C('tecnico', 'TECNICO', 'employee', 'Técnico responsável', 'cabecalho', { filtro: 'I' }),
  C('veiculo', 'VEICULO', 'string', 'Veículo / aplicação', 'cabecalho', { filtro: 'S' }),
  C('defeito', 'DEFEITO', 'string', 'Defeito / reclamação do cliente', 'cabecalho', { settings: texto(5) }),
  C('acessorios', 'ACESSORIOS', 'string', 'Acessórios entregues', 'cabecalho'),
  C('obsGerais', 'OBS_GERAIS', 'string', 'Observações gerais', 'cabecalho', { settings: texto(4) }),
  C('obsInternas', 'OBS_INTERNAS', 'string', 'Observações internas (não aparece para o cliente)', 'cabecalho', { settings: texto(4) }),
  // 3 a 6. Listas: versão legível no card + números de série pesquisáveis
  C('itensTxt', 'ITENS', 'string', 'Itens de entrada', 'itens', { sis: true, settings: texto(8) }),
  C('series', 'SERIES', 'string', 'Nº de série · itens de entrada', 'itens', { sis: true, settings: texto(5), filtro: 'S' }),
  C('qtdItens', 'QTD_ITENS', 'integer', 'Quantidade de itens', 'itens', { sis: true }),
  C('retorno', 'RETORNO', 'boolean', 'Retorno (série já passou pela casa)', 'itens', { sis: true, filtro: 'I' }),
  C('servicosTxt', 'SERVICOS', 'string', 'Serviços / mão de obra', 'servicos', { sis: true, settings: texto(8) }),
  C('totalHoras', 'TOTAL_HORAS', 'double', 'Total de horas', 'servicos', { sis: true, settings: dec }),
  C('pecasTxt', 'PECAS', 'string', 'Peças utilizadas no reparo', 'pecas', { sis: true, settings: texto(8) }),
  C('vendasTxt', 'VENDAS', 'string', 'Produtos vendidos', 'vendas', { sis: true, settings: texto(6) }),
  C('seriesVendidas', 'SERIES_VENDIDAS', 'string', 'Nº de série · produtos vendidos', 'vendas', { sis: true, settings: texto(4), filtro: 'S' }),
  C('cascos', 'CASCOS', 'string', 'Nº de série · cascos retidos', 'vendas', { sis: true, settings: texto(3), filtro: 'S' }),
  // 7. Laudo
  C('laudo', 'LAUDO', 'string', 'Laudo técnico', 'laudo', { settings: texto(8) }),
  C('valoresMedidos', 'VALORES_MEDIDOS', 'string', 'Valores medidos / códigos de calibração', 'laudo', { settings: texto(5) }),
  C('recomendacao', 'RECOMENDACAO', 'string', 'Recomendação ao cliente', 'laudo', { settings: texto(3) }),
  C('laudoArq', 'LAUDO_ARQ', 'file', 'Laudo · Anexos (teste de bancada)', 'laudo', { multi: true }),
  // 8. Fotos e documentos
  C('fotosEntrada', 'FOTOS_ENTRADA', 'file', 'Fotos da entrada', 'fotos', { multi: true }),
  C('fotosProcesso', 'FOTOS_PROCESSO', 'file', 'Fotos do processo', 'fotos', { multi: true }),
  C('fotosEntrega', 'FOTOS_ENTREGA', 'file', 'Fotos da entrega', 'fotos', { multi: true }),
  C('autorizacaoArq', 'AUTORIZACAO_ARQ', 'file', 'Comprovante de autorização do cliente', 'fotos', { multi: true }),
  // 9. Valores e condições
  C('sinal', 'SINAL', 'money', 'Adiantamento / sinal', 'pagamento'),
  C('sinalData', 'SINAL_DATA', 'date', 'Data do adiantamento', 'pagamento'),
  C('totalMao', 'TOTAL_MAO', 'money', 'Total mão de obra', 'valores', { sis: true }),
  C('totalPecas', 'TOTAL_PECAS', 'money', 'Total peças', 'valores', { sis: true }),
  C('totalVendas', 'TOTAL_VENDAS', 'money', 'Total vendas', 'valores', { sis: true }),
  C('outros', 'OUTROS', 'money', 'Deslocamento / outros', 'valores'),
  C('desconto', 'DESCONTO', 'money', 'Desconto total', 'desconto'),
  C('total', 'TOTAL', 'money', 'Total da OS', 'valores', { sis: true }),
  C('formaPgto', 'FORMA_PGTO', 'enumeration', 'Forma de pagamento', 'pagamento', { lista: 'formaPgto', filtro: 'I' }),
  C('statusPgto', 'STATUS_PGTO', 'enumeration', 'Status do pagamento', 'pagamento', { lista: 'statusPgto', filtro: 'I' }),
  C('orcAprovado', 'ORC_APROVADO', 'boolean', 'Orçamento aprovado?', 'orcamento', { filtro: 'I' }),
  C('orcData', 'ORC_DATA', 'datetime', 'Orçamento · Data/hora da aprovação', 'orcamento'),
  C('orcPor', 'ORC_POR', 'string', 'Orçamento · Quem aprovou', 'orcamento'),
  // Controle
  C('motivoCancel', 'MOTIVO_CANCEL', 'string', 'Motivo do cancelamento', 'controle', { sis: true, settings: texto(2) }),
  C('statusDesde', 'STATUS_DESDE', 'datetime', 'No status atual desde', 'controle', { sis: true }),
  C('busca', 'BUSCA', 'string', '[app] Índice de busca — não editar', 'controle', { sis: true, settings: texto(2) }),
  C('jItens', 'J_ITENS', 'string', '[app] Itens — não editar', 'controle', { sis: true, settings: texto(2) }),
  C('jServicos', 'J_SERVICOS', 'string', '[app] Serviços — não editar', 'controle', { sis: true, settings: texto(2) }),
  C('jPecas', 'J_PECAS', 'string', '[app] Peças — não editar', 'controle', { sis: true, settings: texto(2) }),
  C('jVendas', 'J_VENDAS', 'string', '[app] Vendas — não editar', 'controle', { sis: true, settings: texto(2) }),
  C('jHistorico', 'J_HISTORICO', 'string', '[app] Histórico de status — não editar', 'controle', { sis: true, settings: texto(2) }),
];
const POR_KEY = Object.fromEntries(CAMPOS.map(c => [c.key, c]));

// Etapas do documento (§10). `code` é fixo: renomear a etapa no Bitrix não quebra as regras do app.
// `reuso` = etapa padrão do SPA novo que é aproveitada em vez de criada.
const ETAPAS = [
  { code: 'OSQ_RECEBIDO', nome: 'Chegou / Recebido', cor: '#5B8DEF', reuso: 'NEW' },
  { code: 'OSQ_AVALIACAO', nome: 'Aguardando avaliação do técnico', cor: '#7A7FE8', reuso: 'PREPARATION' },
  { code: 'OSQ_COTACAO', nome: 'Aguardando cotação de peças', cor: '#9B77DD', reuso: 'CLIENT' },
  { code: 'OSQ_AUTORIZACAO', nome: 'Aguardando autorização do cliente', cor: '#E0A12E' },
  { code: 'OSQ_AUTORIZADO', nome: 'Autorizado', cor: '#3FA796' },
  { code: 'OSQ_PEDIR_PECAS', nome: 'Aguardando pedido de peças', cor: '#D98A4B' },
  { code: 'OSQ_PECAS', nome: 'Aguardando peças chegarem', cor: '#CF7550' },
  { code: 'OSQ_PRODUCAO', nome: 'Em produção', cor: '#2E86C1' },
  { code: 'OSQ_FINAL', nome: 'Fase final', cor: '#2A9BB5' },
  { code: 'OSQ_EMBALAGEM', nome: 'Embalagem', cor: '#4AA3A2' },
  { code: 'OSQ_LAUDOS', nome: 'Aguardando laudos', cor: '#8A8FB5' },
  { code: 'OSQ_GARANTIA', nome: 'Garantia', cor: '#C2557A' },
  { code: 'OSQ_PRONTO', nome: 'Pronto para retirada', cor: '#58A840' },
  { code: 'OSQ_DEVOLUCAO', nome: 'Aguardando devolução', cor: '#C98A6B' },
  { code: 'OSQ_ENTREGUE', nome: 'Entregue / Encerrado', cor: '#2F7D32', semantics: 'S', reuso: 'SUCCESS' },
  { code: 'OSQ_NAO_AUT', nome: 'Não autorizado / devolvido sem reparo', cor: '#B0594F', semantics: 'F', reuso: 'FAIL' },
  { code: 'OSQ_CANCELADA', nome: 'Cancelada', cor: '#8C8C8C', semantics: 'F' },
];
module.exports = { CAMPOS, POR_KEY, LISTAS, ETAPAS, PREFIXO };
