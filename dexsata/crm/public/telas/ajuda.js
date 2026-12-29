/*
 * CRM DEXSATA — tela "ajuda": #ajuda (índice e busca) e #ajuda/<tópico> (o passo a passo de uma tela).
 * Conteúdo fixo, sem rota no servidor. Cada tópico só aparece para quem abre a tela dele (DX.podeAbrir) e cada guia só para
 * os perfis que fazem aquilo (`quem`). [[Texto]] é o nome exato de um botão, aba, campo ou item de menu: testes/ajuda.test.js confere
 * que ele existe na tela do tópico (`rota`) ou nas citadas em `usa`. Mudou o nome de um botão? O teste aponta o guia a corrigir.
 */
(function () {
'use strict';
const H = DX.H, ui = DX.ui;

DX.css(`
.ajuda-busca { display: flex; align-items: flex-start; gap: 8px; margin: 18px 0; }
.ajuda-busca .dx-campo { flex: 1 1 auto; min-width: 0; }
.ajuda-passos { margin: 0; padding-left: 22px; display: grid; gap: 8px; }
.ajuda-passos li { padding-left: 4px; line-height: 1.5; }
.ajuda-passos li::marker { font-weight: 700; color: #2456d6; }
.ajuda-indice { margin: 0; padding: 0; list-style: none; display: grid; gap: 8px; }
.ajuda-lista { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
`);

// D diretoria · T coordenação técnica · A coordenação administrativa · F financeiro · V advogado(a) · C comercial
const LETRA = { diretor: 'D', coord_tecnico: 'T', coord_adm: 'A', financeiro: 'F', advogado: 'V', comercial: 'C' };

const TOPICOS = [
  // ───────────── Comece por aqui ─────────────
  { id: 'inicio', grupo: 'COMECE POR AQUI', titulo: 'Primeiros passos no CRM', resumo: 'Como entrar, achar uma tela e entender os avisos.', guias: [
    { t: 'Entrar e se localizar', passos: [
      'Abra o CRM DEXSATA dentro do Bitrix24, já com o seu usuário: não há senha separada.',
      'O menu à esquerda mostra só as telas do seu perfil. O nome do perfil aparece embaixo do seu nome, no pé do menu.',
      'Para achar uma tela depressa, digite em [[Buscar no menu]] e tecle Enter.',
      'O número ao lado de um item do menu é o que está esperando por você naquela tela.',
    ] },
    { t: 'Quando uma tela não aparece ou avisa que você não tem acesso', passos: [
      'Confira o seu perfil no pé do menu.',
      'Se ele estiver errado, peça à diretoria para trocar em Perfis e permissões, aba Colaboradores.',
      'Se a mensagem disser que o caso já mudou de etapa, outra pessoa agiu antes: recarregue a página e veja a etapa atual.',
    ] },
    { t: 'Ver o CRM como outro perfil', quem: 'D', passos: [
      'No pé do menu, abra a lista que mostra [[Diretoria (meu perfil)]] e escolha o perfil.',
      'O menu e as telas passam a ser os daquele perfil.',
      'Para voltar, escolha [[Diretoria (meu perfil)]] de novo.',
    ] },
    { t: 'O que ainda é feito à mão', passos: [
      'O WhatsApp das IAs, o boleto e PIX do Asaas, a captura automática de publicações, a agenda Google/Outlook e a redação de peças por IA ainda não estão conectados.',
      'Nessas partes o CRM prepara o texto ou o lembrete, a pessoa faz pelo canal do escritório e registra no CRM.',
      'A tela avisa “não conectado” sempre que for o caso: nada é enviado sem que alguém envie.',
    ] },
  ] },
  { id: 'indicacao-completa', rota: 'pastas', grupo: 'COMECE POR AQUI', titulo: 'Do pedido da parceira ao processo', resumo: 'O caminho inteiro de uma indicação e quem age em cada etapa.', guias: [
    { t: 'As etapas, na ordem', passos: [
      'Pedido: a parceira envia a indicação pelo Portal e o caso entra em “Aguardando anuência do cliente”.',
      'Anuência: a coordenação envia a mensagem 1 ao cliente e registra a resposta. Sem o SIM, o caso não anda.',
      'Orçamento: revisão de imóveis, agronegócio, exibição de documentos e defesas de empresa passam antes por “Aguardando precificação”. A coordenação técnica define o valor e a parceira aprova no Portal. As demais teses pulam esta etapa.',
      'Distribuição: a coordenação técnica escolhe o advogado e o caso vai para “Com o advogado · conferência”.',
      'Conferência: o advogado aceita a pasta, devolve à parceira ou reprova. No aceite nasce o prazo da peça.',
      'Protocolo: com a peça protocolada e o número do processo registrado, o caso vira processo ativo.',
      'Encerramento: com o resultado registrado, o caso vai para “Encerrada com êxito” ou “Encerrada sem êxito”.',
    ], obs: 'Cada mudança de etapa aqui também muda o negócio no Bitrix24 e aparece para a parceira no Portal.' },
  ] },
  { id: 'trabalhista-completa', rota: 'funil', grupo: 'COMECE POR AQUI', titulo: 'Do lead trabalhista ao acordo', resumo: 'O caminho inteiro de um caso trabalhista e quem age em cada etapa.', guias: [
    { t: 'As etapas, na ordem', passos: [
      'Novo lead: o comercial faz o primeiro contato e passa para “Em qualificação”.',
      'Em qualificação: o comercial registra vínculo, período, pedidos e reclamada.',
      'Contrato enviado: o comercial gera o contrato, envia e registra o envio.',
      'Assinado · reunião: registra a assinatura e marca a reunião de boas-vindas.',
      'Documentos pendentes: reúne todos os itens do checklist.',
      'Pasta com a advogada: a advogada confere, inicia o prazo de protocolo e protocola, ou devolve ao comercial.',
      'Protocolada · processo ativo: a advogada movimenta a fase até o acordo ou a sentença.',
      'Acordo: o financeiro registra o acordo, os recebimentos e os repasses ao cliente.',
    ] },
  ] },

  // ───────────── Operação ─────────────
  { id: 'prazos', rota: 'prazos', grupo: 'OPERAÇÃO', titulo: 'Meus prazos', resumo: 'Fila de prazos, retornos das parceiras, agenda e ferramentas.', guias: [
    { t: 'Ver o que vence', passos: [
      'Abra [[Meus prazos]] e escolha [[Hoje]], [[Semana]], [[Mês]] ou [[Todos]]. [[Todos]] mostra também o que vence depois do mês.',
      'Confira os números do topo: [[Prazos de hoje]], [[Em atraso]] e [[Esta semana]].',
      'Clique em um prazo para abrir a tela dele, com documentos, modelos e ações.',
      'Para levar a lista ao Excel, use [[Exportar prazos para Excel]].',
    ], obs: 'A fila segue a data interna. O prazo fatal é o limite do processo e aparece ao lado.' },
    { t: 'Ver os prazos de um advogado', quem: 'DT', passos: [
      'Em [[Meus prazos]], abra a lista [[Todos os advogados]] e escolha a pessoa.',
      'Para voltar a ver a equipe toda, escolha [[Todos os advogados]].',
    ] },
    { t: 'Pedir algo à parceira', quem: 'DTV', passos: [
      'Clique em [[Novo prazo para parceira]].',
      'Escolha o [[Caso]] e preencha o [[Título]] e [[O que a parceira precisa fazer]].',
      'Em [[Documentos pedidos]], escreva um por linha (até 20).',
      'Informe o [[Vencimento para a parceira]] e, se houver, o prazo fatal.',
      'Clique em [[Criar e avisar a parceira]]. O pedido aparece no Portal dela.',
    ] },
    { t: 'Validar o que a parceira devolveu', quem: 'DTV', passos: [
      'Em [[Retornos das parceiras]], abra o retorno: abrir registra a sua ciência.',
      'Baixe e confira cada documento.',
      'Se estiver certo, clique em [[Validar]] (ou [[Validar a baixa]], quando ela pediu para encerrar sem entregar).',
      'Se faltar algo, use [[Recusar com orientação]] e explique o que corrigir: o prazo volta para ela.',
      'Se ela pediu mais prazo, use [[Prorrogar]] e informe o novo vencimento.',
    ] },
    { t: 'Consultar o supervisor', quem: 'V', passos: [
      'Em [[Consultas ao supervisor]], abra [[Nova consulta em um prazo]] e escolha o prazo.',
      'Descreva a dúvida e clique em [[Enviar ao supervisor para validação]].',
      'A resposta aparece nessa mesma lista.',
    ] },
    { t: 'Usar a agenda', quem: 'DTV', passos: [
      'Clique em [[+ Compromisso]] e preencha [[O quê]], [[Dia]], [[Hora]] e [[Tipo]].',
      'Clique em [[Incluir na agenda]].',
      'Para levar os compromissos ao Google ou Outlook, abra [[Sincronizar com Google/Outlook]] e use [[Baixar agenda (.ics)]]: depois importe o arquivo na sua agenda.',
    ], obs: 'A ligação automática com Google e Outlook ainda não existe: mudou a agenda, baixe o arquivo de novo.' },
    { t: 'Ferramentas do advogado', quem: 'DTV', passos: [
      '[[Calculadora de prazos]]: informe a intimação, os dias e a contagem, e clique em [[Calcular]]. Ela considera feriados nacionais e o recesso de 20/12 a 20/01; confira os do tribunal. Se a causa corre no recesso, marque [[Conta (causa que corre no recesso)]].',
      '[[Checklist de protocolo]]: marque cada item antes de protocolar.',
      '[[Modelos de petição]] e [[Banco de teses]]: abrem o acervo do escritório.',
    ] },
  ] },
  { id: 'prazo', rota: 'prazos', usa: ['prazo'], grupo: 'OPERAÇÃO', titulo: 'Dentro de um prazo', resumo: 'Cumprir, protocolar, reagendar, pedir revisão e consultar.', guias: [
    { t: 'Preparar a peça', passos: [
      'Abra o prazo em [[Meus prazos]].',
      'Na aba [[Resumo]], leia o caso e baixe o que precisa em [[Documentos para esta peça]], ou tudo de uma vez em [[Baixar todos em PDF (.zip)]].',
      'Na aba [[Modelos de peça]], baixe o Word mais próximo do caso e preencha os dados.',
      'Na aba [[Jurisprudências]], baixe as decisões da tese.',
    ] },
    { t: 'Enviar a peça para revisão', quem: 'V', passos: [
      'Em [[Ações do prazo]], clique em [[Enviar peça para revisão do supervisor]] e escolha o arquivo da peça.',
      'Se quiser, deixe um recado.',
      'Clique em [[Enviar para revisão]] e acompanhe em [[Revisão da peça pelo supervisor]].',
    ] },
    { t: 'Revisar a peça de um advogado', quem: 'DT', passos: [
      'Abra o prazo e use [[Baixar a peça enviada]].',
      'Clique em [[Validar peça]] se estiver pronta.',
      'Se precisar mudar algo, clique em [[Pedir ajuste]] e diga o quê.',
    ] },
    { t: 'Cumprir o prazo', quem: 'DTV', passos: [
      'Em [[Cumprir prazo]], clique em [[Anexe o comprovante de protocolo (PDF)]] e escolha o arquivo.',
      'Se o prazo não exige protocolo, marque essa opção e escreva a justificativa.',
      'Clique no botão de cumprir. No prazo da peça inicial, ele também registra o protocolo do caso: informe o número do processo e a vara.',
    ] },
    { t: 'Reagendar, devolver ou tirar dúvida', quem: 'DTV', passos: [
      '[[Reagendar]]: muda só a data interna, com motivo. O prazo fatal não muda.',
      '[[Devolver à parceira (pedir documentos)]]: cria um pedido para ela no Portal.',
      '[[Consultar coordenador (@)]]: envia uma pergunta ao supervisor sobre este prazo.',
    ] },
    { t: 'Corrigir a data fatal ou cancelar', quem: 'DT', passos: [
      'Em [[Ações do prazo]], use [[Corrigir data fatal]] ou [[Cancelar prazo]].',
      'Escreva o motivo: ele fica no histórico do cliente.',
    ] },
  ] },
  { id: 'pastas', rota: 'pastas', grupo: 'OPERAÇÃO', titulo: 'Pastas dos clientes', resumo: 'A pasta de cada indicação: conferir, distribuir, protocolar, conversar.', guias: [
    { t: 'Achar e abrir uma pasta', passos: [
      'Abra [[Pastas dos clientes]] e escreva em [[Buscar]]: nome, número do caso ou CPF completo.',
      'Clique na linha do cliente.',
      'Use as seções da pasta: [[Resumo]], [[Prazos]], [[Documentos]], [[Histórico]], [[Processo e movimentações]] e as demais.',
      'As ações possíveis na etapa atual ficam em [[Ações nesta etapa]], no Resumo.',
    ], obs: 'Se um botão não aparece, a etapa atual não permite aquela ação ou ela é de outro perfil.' },
    { t: 'Registrar a resposta do cliente à anuência', quem: 'DTA', passos: [
      'Na pasta, clique em [[Registrar resposta do cliente]].',
      'Escolha [[1 - SIM]] ou [[2 - NÃO]].',
      'No SIM, descreva em [[Como respondeu]] por onde, quando e com que palavras: é a prova da anuência.',
      'Clique em [[Registrar resposta]]. No SIM o caso anda; no NÃO fica pendente até alguém esclarecer com o cliente.',
    ] },
    { t: 'Desfazer um SIM ou cancelar a indicação', quem: 'DT', passos: [
      'SIM registrado por engano: use [[Desfazer anuência]] e escreva o motivo.',
      'O cliente não vai seguir: use [[Cancelar indicação]]. O motivo vai para a parceira.',
    ] },
    { t: 'Enviar o orçamento à parceira', quem: 'DT', passos: [
      'Em um caso “Aguardando precificação”, clique em [[Precificar]].',
      'Informe o valor e clique em [[Enviar orçamento]]. A parceira aprova ou recusa no Portal.',
      'Valor errado e ela ainda não respondeu? Use [[Corrigir valor]].',
    ] },
    { t: 'Distribuir ou trocar o advogado', quem: 'DT', passos: [
      'Em “Aguardando distribuição”, clique em [[Distribuir]] e escolha o advogado, vendo quantos prazos cada um tem.',
      'Para trocar depois, use [[Redistribuir]]: os prazos abertos vão junto.',
    ] },
    { t: 'Conferir a pasta', quem: 'DTV', passos: [
      'Clique em [[Conferir a pasta]] e abra cada documento: legível, completo e dentro da validade.',
      'Tudo certo: [[Aceitar a pasta]]. Começa o limite de protocolo e nasce o prazo da peça.',
      'Falta algo: [[Devolver à parceira]], com a orientação do que refazer.',
      'O caso não tem condições: [[Reprovar]], com o motivo.',
    ] },
    { t: 'Protocolar e acompanhar o processo', quem: 'DTV', passos: [
      'Com a peça protocolada, clique em [[Registrar protocolo]] e informe o número do processo (CNJ) e a vara.',
      'A cada andamento, use [[Movimentar fase]]. A parceira vê a fase nova no Portal.',
      'Número digitado errado: [[Corrigir número]].',
      'Processo terminado: [[Encerrar caso]], com o resultado e o motivo.',
    ] },
    { t: 'Reabrir um caso', quem: 'D', passos: [
      'Na pasta encerrada ou reprovada, clique em [[Reabrir caso]] e escreva o motivo.',
      'Os prazos que tinham sido cancelados não voltam: crie os que faltarem.',
    ] },
    { t: 'Criar prazos e pedidos', quem: 'DTV', passos: [
      'Na seção [[Prazos]], clique em [[Novo prazo]] para um prazo do advogado.',
      'Para pedir algo à parceira, clique em [[Criar prazo para parceira]], preencha e clique em [[Enviar à parceira]].',
    ] },
    { t: 'Falar com a parceira e anotar', quem: 'DTV', passos: [
      'No [[Histórico]], use [[Conversa com a parceira]]: ela lê e responde pelo Portal.',
      'Em [[Chamados da parceira]], responda e depois clique em [[Resolver]].',
      'Em [[Anotações internas]], escreva o que só a equipe pode ver.',
      'Telefone ou e-mail errado: [[Corrigir contato]].',
    ] },
  ] },
  { id: 'indicacoes', rota: 'indicacoes', grupo: 'OPERAÇÃO', titulo: 'Funil de indicações', resumo: 'Tudo o que as parceiras enviam pelo Portal, em colunas por etapa.', guias: [
    { t: 'Acompanhar o que chegou do Portal', passos: [
      'Abra [[Funil de indicações]] e escolha a aba: Indicações e defesas, Chamados das parceiras, Diligências da parceira, Documentos monitorados ou Atividade no Portal.',
      'Escolha a [[Parceira]] e o período, ou escreva em [[Buscar]], e clique em [[Filtrar]].',
      'Clique em um cartão para ver o resumo e ir à tela que age naquela etapa.',
      'As etapas encerradas vêm recolhidas: clique em [[Mostrar]].',
    ], obs: 'Esta tela mostra; as etapas mudam na Pasta do cliente, em Anuências ou em Publicações.' },
    { t: 'Ver o que cada pessoa da parceira fez', passos: [
      'Abra a aba Atividade no Portal.',
      'A lista traz quando, quem e o que fez: envio, anexo, mensagem, ciência, aprovação e chamado.',
    ] },
    { t: 'Tratar um orçamento recusado', quem: 'DT', passos: [
      'Abra o cartão em “Orçamento recusado”.',
      'Se a parceira aceitou negociar, clique em [[Recuperado]], informe o valor e o que foi combinado: o orçamento volta para ela aprovar.',
      'Se não houver acordo, clique em [[Perdido]].',
    ] },
  ] },
  { id: 'acervo', rota: 'acervo', grupo: 'OPERAÇÃO', titulo: 'Jurisprudências e modelos', resumo: 'O acervo de decisões e de modelos de peça do escritório.', guias: [
    { t: 'Achar e baixar', passos: [
      'Abra [[Jurisprudências e modelos]] e escolha [[Jurisprudências]] ou [[Modelos de peça]].',
      'Filtre pela tese ou escreva em [[Buscar]].',
      'Clique em [[Baixar PDF]] ou [[Baixar Word]].',
    ] },
    { t: 'Enviar um arquivo novo', quem: 'DT', passos: [
      'Escolha a aba e a [[Tese (subpasta)]].',
      'Escolha o arquivo: PDF para decisões, Word (.docx) para modelos, até 10 MB.',
      'Dê ao arquivo um nome completo (tribunal, tema, parte): a sugestão na tela do prazo usa o nome.',
      'Para tirar um arquivo, use [[Apagar do acervo]]: ele vai para a lixeira do Drive.',
    ] },
  ] },
  { id: 'publicacoes', rota: 'publicacoes', grupo: 'OPERAÇÃO', titulo: 'Publicações e distribuição', resumo: 'Caixa da coordenação técnica: publicações, pastas novas, orçamentos e peças.', guias: [
    { t: 'Registrar e distribuir uma publicação', passos: [
      'Clique em [[Registrar publicação]] e preencha [[Fonte]], [[Data da publicação]], [[Nº do processo]] e [[Texto da publicação]].',
      'O CRM sugere o tipo de prazo, o advogado e as datas por regra. Leia a explicação da sugestão.',
      'Se estiver certa, clique em [[Distribuir]]. Se não, clique em [[Ajustar]], corrija e distribua.',
      'Publicação sem prazo: [[Marcar ciente]].',
      'Várias com sugestão completa: [[Aceitar todas as sugestões]].',
    ], obs: 'A captura automática dos diários não está conectada: registre à mão cada publicação recebida.' },
    { t: 'Precificar e distribuir pastas novas', passos: [
      'Em [[Acusar recebimento e precificar]], informe o [[Valor do orçamento]] e clique em [[Enviar orçamento]].',
      'Nas [[Pastas novas a distribuir]], escolha o [[Advogado]] e clique em [[Distribuir]].',
    ] },
    { t: 'Revisar peças e responder consultas', passos: [
      'Em [[Validar ou pedir correção]], abra a peça e use [[Validar]] ou [[Pedir ajuste]].',
      'Em [[Consultas dos advogados]], clique em [[Responder]].',
      'Nos chamados sem resposta, use [[Responder ou cobrar]].',
    ] },
    { t: 'Cuidar de atrasos e processos parados', passos: [
      'Abra os números [[Em atraso]] e [[Vencem em 48h]] para ver a lista.',
      'Use [[Transferir para…]] para passar o prazo a outro advogado, ou [[Corrigir o prazo fatal]] se a data estiver errada.',
      'Em processo parado, use [[Criar prazo "Dar andamento"]].',
      'Para um recado geral, clique em [[Publicar aviso para a equipe]].',
    ] },
  ] },
  { id: 'anuencias', rota: 'anuencias', grupo: 'OPERAÇÃO', titulo: 'Anuências e documentos', resumo: 'Agenda diária da coordenação administrativa: anuências, documentos e cobranças.', guias: [
    { t: 'Seguir a agenda do dia', passos: [
      'Abra [[Anuências e documentos]] e veja a [[Agenda diária de providências]].',
      'Clique no botão de cada linha para fazer o que ela pede.',
      'Marque a caixa da linha quando terminar. Marcou errado? Desmarque: a reabertura também fica registrada.',
    ] },
    { t: 'Pedir a anuência ao cliente', passos: [
      'Em [[Anuências pendentes]], clique em [[Enviar mensagem]].',
      'Clique em [[Copiar texto]] e envie pelo WhatsApp do escritório.',
      'Volte e clique em [[Marquei como enviada]].',
      'Quando o cliente responder, clique no pedido dele, depois em [[Registrar resposta]], escolha [[1 - SIM]] ou [[2 - NÃO]] e descreva como ele respondeu.',
      'Sem resposta, use [[Reenviar mensagem]] ou [[Avisar parceira]] para ela falar com o cliente.',
    ] },
    { t: 'Cobrar documentos, comercial e parcelas', passos: [
      'Em [[Documentos com a parceira]], cobre a parceira: a mensagem aparece no Portal.',
      'Em [[Follow-ups do comercial atrasados]], envie o aviso ao responsável.',
      'Em [[Cobranças]], abra a parcela ou a fatura, copie a mensagem e envie pelo canal do escritório.',
      'Em [[Chamados das parceiras]], use [[Enviar resposta]] e, no fim, [[Marcar como resolvido]].',
    ] },
  ] },
  { id: 'cadastro', rota: 'cadastro', grupo: 'OPERAÇÃO', titulo: 'Cadastro manual', resumo: 'Para o cliente que chegou por fora do Portal e do tráfego pago.', guias: [
    { t: 'Cadastrar um cliente', passos: [
      'Abra [[Cadastro manual]] e escolha a tese.',
      'Digite primeiro o [[CPF ou CNPJ]]: se o cliente já existir, o CRM usa a mesma pasta em vez de criar outra.',
      'Preencha [[Nome completo]], [[WhatsApp]], [[Origem]] e os campos da tese.',
      'Marque a confirmação da anuência só se o cliente realmente pediu o atendimento e assinou o termo.',
      'Clique no botão azul do final. O nome dele diz para onde o caso vai.',
      'Se já houver caso ativo da mesma tese, o CRM pergunta antes de criar outro.',
    ] },
    { t: 'Cadastrar uma defesa de empresa', quem: 'DTA', passos: [
      'Escolha [[Defesa de empresa]] e a [[Empresa parceira]].',
      'Preencha [[Contra quem]], [[Número do processo (CNJ)]], [[Tribunal e vara]], [[Autor da ação]] e [[Recebimento do AR]].',
      'Clique em [[Cadastrar defesa e enviar à parceira]]: ela decide no Portal se quer a defesa.',
    ] },
  ] },

  // ───────────── Tese trabalhista ─────────────
  { id: 'funil', rota: 'funil', usa: ['trabalhista'], grupo: 'TESE TRABALHISTA', titulo: 'Funil trabalhista', resumo: 'Do primeiro contato à pasta com a advogada.', guias: [
    { t: 'Acompanhar os leads', passos: [
      'Abra [[Funil trabalhista]]: cada coluna é uma etapa e cada cartão, um lead.',
      'O cartão diz o que falta e o próximo passo. Clique nele para abrir a pasta trabalhista.',
    ] },
    { t: 'Levar um lead do contato ao contrato', quem: 'DTC', passos: [
      'Lead que não entrou sozinho: clique em [[+ Cadastro manual]].',
      'Depois do primeiro contato, clique em [[Qualificar]] no cartão.',
      'Na pasta trabalhista, seção de qualificação, preencha os dados e clique em [[Salvar a qualificação]].',
      'De volta ao funil, clique em [[Enviar contrato]]. Se o modelo já foi enviado ao CRM, use [[Gerar contrato em Word]].',
      'Envie o contrato pelo canal do escritório e clique em [[Registrar envio]].',
      'Quando voltar assinado, clique em [[Contrato assinado]], informe a data e, se quiser, a reunião de boas-vindas.',
    ] },
    { t: 'Reunir documentos e entregar à advogada', quem: 'DTC', passos: [
      'Clique em [[Pedir documentos]] no cartão.',
      'Na pasta trabalhista, seção [[Documentos]], use [[Anexar PDF]] em cada item ou [[Não se aplica]], com a justificativa.',
      'Com o checklist completo, o botão [[Enviar pasta]] aparece no cartão: escolha a [[Advogada responsável]].',
    ], obs: 'Se o botão Enviar pasta não aparece, ainda falta documento: o cartão diz qual.' },
    { t: 'Desqualificar ou reabrir', quem: 'DTVC', passos: [
      'Clique no X do cartão, escolha o [[Motivo]] e clique em [[Desqualificar]].',
      'O lead vai para a lista de desqualificados. A advogada do caso, a coordenação técnica ou a diretoria podem usar [[Reabrir lead]].',
    ] },
    { t: 'Trocar o modelo do contrato', quem: 'DT', passos: [
      'Clique em [[Modelo do contrato]] e use [[Baixar exemplo]] para ver os campos que o CRM preenche.',
      'Monte o seu arquivo em Word (.docx) com os mesmos campos.',
      'Clique em [[Enviar modelo]] ou [[Trocar modelo]].',
    ] },
  ] },
  { id: 'followup', rota: 'followup', usa: ['funil'], grupo: 'TESE TRABALHISTA', titulo: 'Agenda de follow-up', resumo: 'Quem precisa de retorno, quando e por qual canal.', guias: [
    { t: 'Trabalhar a agenda', passos: [
      'Abra [[Agenda de follow-up]] e escolha [[Hoje]], [[Semana]] ou o mês.', 'A coordenação e a diretoria também podem trocar entre [[Meus]] e [[Todos]].',
      'Os atrasados aparecem primeiro.',
    ] },
    { t: 'Criar, concluir e adiar', quem: 'DTVC', passos: [
      'Clique em [[+ Novo follow-up]], escolha o [[Lead]] e preencha [[O quê]], [[Dia]], [[Canal]] e [[Responsável]]. Depois, [[Agendar]].',
      'Fez o contato? Conclua o follow-up e escreva [[Como foi o contato]].',
      'Não conseguiu? Use [[Adiar]], com o novo dia e o motivo.',
      'Não faz mais sentido? Use [[Cancelar follow-up]].',
    ] },
    { t: 'Orçamentos recusados pelas parceiras', quem: 'DTC', passos: [
      'Eles entram na agenda para o comercial tentar recuperar.',
      'Combinou um valor? Clique em [[Recuperado]] e informe o valor e o que foi combinado.',
      'Sem acordo? Clique em [[Perdido]].',
    ] },
  ] },
  { id: 'trabalhista', rota: 'trabalhista', grupo: 'TESE TRABALHISTA', titulo: 'Pasta trabalhista', resumo: 'Qualificação, contrato, documentos, prazos e fase de cada caso.', guias: [
    { t: 'Achar e abrir um caso', passos: [
      'Abra [[Pasta trabalhista]] e escreva em [[Buscar]] ou filtre pela etapa.',
      'Clique na linha. As seções vão do [[Resumo]] ao [[Histórico]].',
      'Para levar os documentos, use [[Baixar todos em PDF]].',
    ] },
    { t: 'Completar a pasta', quem: 'DTVC', passos: [
      'Em [[Documentos]], use [[Anexar PDF]] em cada item, ou [[Não se aplica]] com a justificativa.',
      'Em [[Contrato]], anexe o contrato assinado.',
      'Em [[Reunião]], clique em [[Marcar reunião]] e, depois dela, anexe a ata.',
    ] },
    { t: 'Conferir e protocolar', quem: 'DTV', passos: [
      'Confira os documentos e a qualificação.',
      'Tudo certo: [[Conferir e iniciar prazo de protocolo]]. O CRM cria o prazo.',
      'Falta algo: [[Devolver ao comercial]], dizendo o quê.',
      'Com a ação distribuída, clique em [[Registrar protocolo]] e informe o número e a vara.',
      'Em [[Processo e fase]], use [[Movimentar a fase]] a cada andamento e [[Encerrar o caso]] no fim.',
    ] },
  ] },
  { id: 'acordos', rota: 'acordos', grupo: 'TESE TRABALHISTA', titulo: 'Acordos e repasses', resumo: 'Parcelas das reclamadas, repasse ao cliente e remuneração.', guias: [
    { t: 'Acompanhar as parcelas', passos: [
      'Abra [[Acordos e repasses]]: a tela mostra as parcelas do mês.',
      'Filtre por [[Atrasadas]], [[A receber]] ou [[Recebidas]] e mude o mês nas setas.',
      'Clique em uma parcela para ver valor, honorários e repasse.',
    ] },
    { t: 'Registrar um acordo', quem: 'DF', passos: [
      'Clique em [[+ Registrar acordo]] e escolha o [[Caso trabalhista]].',
      'Informe [[Valor total do acordo]], [[Número de parcelas]], [[Primeiro vencimento]] e [[Honorários do escritório (%)]].',
      'Confira as parcelas e clique em [[Registrar acordo]].',
    ] },
    { t: 'Receber e repassar', quem: 'DF', passos: [
      'Quando a reclamada pagar, abra a parcela e clique em [[Registrar recebimento]].',
      'Faça a transferência ao cliente no banco.',
      'Abra a parcela, clique em [[Registrar repasse ao cliente]], informe a data e o valor, anexe o comprovante em PDF e clique em [[Registrar repasse]].',
      'Registrou errado? Abra a parcela e desfaça, com o motivo.',
      'Parcela atrasada: [[Avisar a advogada]].',
    ], obs: 'O CRM não movimenta dinheiro: ele registra o que foi feito no banco.' },
  ] },

  // ───────────── Gestão ─────────────
  { id: 'executiva', rota: 'executiva', grupo: 'GESTÃO', titulo: 'Visão executiva', resumo: 'O retrato do mês para a diretoria.', guias: [
    { t: 'Ler e exportar o mês', passos: [
      'Abra [[Visão executiva]] e escolha o mês.',
      'Veja [[Faturado no mês]], [[Recebido]] e [[Resultado do mês]]. Embaixo ficam a previsão dos próximos 30 dias e as parceiras.',
      'Ordene as parceiras [[Por indicações]], [[Por faturamento]] ou [[Por variação]] e clique em uma para ver os detalhes.',
      'Clique em [[Exportar relatório]] para levar os números.',
    ] },
  ] },
  { id: 'dre', rota: 'dre', grupo: 'GESTÃO', titulo: 'Receitas e despesas', resumo: 'Resultado da empresa, lançamentos e pagamentos.', guias: [
    { t: 'Ver o resultado', passos: [
      'Abra [[Receitas e despesas]] e escolha [[Mês]], [[Trimestre]] ou [[Ano]].',
      'O resultado conta pelo dia em que o dinheiro entrou ou saiu.',
      'Para levar, clique em [[Exportar DRE (Excel / PDF)]].',
    ] },
    { t: 'Lançar uma despesa ou receita', passos: [
      'Clique em [[+ Lançar despesa ou receita]] e escolha [[Despesa (saída)]] ou [[Receita avulsa (entrada)]].',
      'Preencha [[Título]], [[Valor]], [[Vencimento]] e [[Categoria]].',
      'Se repete todo mês, marque em [[Recorrência]].',
      'Clique em [[Lançar]].',
    ] },
    { t: 'Pagar, receber e agendar', passos: [
      'Na lista de lançamentos, clique em [[Pagar]] ou [[Receber]].',
      'Informe a data e o valor. No pagamento, anexe o comprovante se tiver.',
      'Para deixar marcado, abra a despesa e use [[Agendar pagamento]].',
      'Errou? Abra a despesa e use [[Desfazer pagamento]] ou [[Cancelar despesa]].',
    ] },
    { t: 'Gerar as despesas que se repetem', passos: [
      'No começo do mês, clique em [[Gerar as despesas recorrentes do mês]].',
      'Confira a lista, desmarque o que não vale e clique em [[Gerar as despesas marcadas]].',
    ] },
  ] },
  { id: 'faturas', rota: 'faturas', grupo: 'GESTÃO', titulo: 'Faturas e cobrança', resumo: 'Faturas das parceiras, lembretes e recebimentos.', guias: [
    { t: 'Acompanhar as faturas', passos: [
      'Abra [[Faturas e cobrança]] e filtre por a vencer, vencidas ou pagas.',
      'Clique em uma fatura para ver atraso, encargos e lembretes.',
      'Use [[Exportar]] para levar a lista ao Excel.',
    ] },
    { t: 'Lançar faturas', quem: 'DF', passos: [
      'Pacote mensal: clique no botão de gerar as faturas do mês, confira a lista e clique em [[Gerar as faturas marcadas]].',
      'Uma só: clique em [[Nova fatura]] e escolha o tipo.',
      'No [[Orçamento aprovado]], informe o [[Número do caso]]: a parceira vem do caso.',
      'Clique em [[Lançar fatura]]. Ela aparece na hora no Portal da parceira.',
    ], obs: 'O Asaas não está conectado: gere o boleto ou o PIX por fora e envie à parceira.' },
    { t: 'Enviar lembretes', quem: 'DF', passos: [
      'Clique em [[Enviar]] na fatura que tem lembrete a fazer.',
      'Copie o texto em [[Copiar texto]] e envie por e-mail ou WhatsApp do escritório.',
      'Clique em [[Marquei como enviado]].',
    ] },
    { t: 'Registrar o pagamento', quem: 'DF', passos: [
      'Abra a fatura e clique em [[Registrar recebimento]].',
      'Informe [[Pago em]] e [[Valor recebido]].',
      'Se veio menos, escolha [[Lançar o restante como nova fatura]] ou [[Dar como desconto]].',
      'Registrou errado: [[Desfazer recebimento]]. Fatura indevida: [[Cancelar fatura]].',
    ] },
    { t: 'Manter as etapas em dia', quem: 'DF', passos: [
      'Clique em [[Atualizar situação das faturas]]: cada uma vai para a etapa que a data pede.',
    ] },
  ] },

  // ───────────── Automação ─────────────
  { id: 'ia', rota: 'ia', grupo: 'AUTOMAÇÃO', titulo: 'IA Caroline · WhatsApp', resumo: 'Pedidos de anuência e fila de conversas.', guias: [
    { t: 'Trabalhar os pedidos de anuência', quem: 'DTA', passos: [
      'Em [[Pedidos aguardando anuência]], clique em [[Enviar mensagem 1]].',
      'Clique em [[Copiar texto]], envie pelo WhatsApp do escritório e volte para clicar em [[Marquei como enviada]].',
      'Sem resposta, use [[Avisar parceira agora]].',
      'Quando o cliente responder, clique em [[Registrar resposta do cliente]].',
    ], obs: 'O WhatsApp ainda não está conectado: a IA não envia nem responde sozinha.' },
    { t: 'Atender uma conversa', passos: [
      'Quando o WhatsApp estiver conectado, as conversas aparecem em [[Fila de conversas]].',
      'Clique em [[Assumir conversa (pausa a IA)]] para responder você mesmo.',
      'Ao terminar, clique em [[Devolver à IA]].',
    ] },
  ] },
  { id: 'simulacao', rota: 'simulacao', usa: ['ia'], grupo: 'AUTOMAÇÃO', titulo: 'Simulação de conversa', resumo: 'Exemplo de como a IA vai conversar com o cliente.', guias: [
    { t: 'Ver a simulação', passos: [
      'Abra [[Simulação de conversa]] e escolha um cenário.',
      'Use [[Avançar]] e [[Voltar]] para seguir as mensagens, e [[Reiniciar]] para recomeçar.',
      'Ao lado, veja o que aconteceria no CRM. Nada é enviado nem gravado.',
    ] },
  ] },

  // ───────────── Configurações ─────────────
  { id: 'perfis', rota: 'perfis', grupo: 'CONFIGURAÇÕES', titulo: 'Perfis e permissões', resumo: 'Quem entra no CRM, o que cada um vê e as regras do escritório.', guias: [
    { t: 'Dar acesso a uma pessoa da equipe', passos: [
      'A pessoa precisa ter usuário no Bitrix24.',
      'Em [[Perfis e permissões]], abra a aba [[Colaboradores]].',
      'Em [[Usuários do Bitrix24 sem perfil]], clique em [[Dar perfil]] e escolha o perfil.',
      'Para mudar depois, use [[Trocar perfil]]. Para tirar o acesso, [[Bloquear]].',
      'Coordenação técnica ou diretoria que também cuida de casos: ative [[Também atua como advogado(a)]].',
    ] },
    { t: 'Criar ou mudar um perfil de acesso', quem: 'D', passos: [
      'Na aba [[Permissões]], em [[Perfis de acesso]], clique em [[Novo perfil]]. Para mudar um que já existe, use [[Personalizar]]; para partir de um parecido, [[Duplicar]].',
      'Dê o [[Nome do perfil]] e escolha em [[Parte do perfil]] o que mais se parece com ele.',
      'Em cada tela, escolha: sem acesso, só consulta, só o que é da pessoa ou acesso completo. [[Fechar todas]] e [[Liberar todas]] adiantam o trabalho.',
      'Clique em [[Criar perfil]]. Use [[Ver como]] para conferir o que a pessoa vai ver.',
      'Na aba [[Colaboradores]], dê o perfil a quem precisa em [[Dar perfil]] ou [[Trocar perfil]].',
    ], obs: 'Mudou um perfil? Vale para todas as pessoas que o usam, já no próximo clique delas. A diretoria sempre abre tudo.' },
    { t: 'Abrir ou fechar uma tela só para uma pessoa', quem: 'D', passos: [
      'Na aba [[Colaboradores]], clique em [[Telas]] na linha da pessoa.',
      'Mude só as telas diferentes do perfil dela e clique em [[Salvar]].',
    ], obs: 'Trocar o perfil da pessoa apaga as exceções dela.' },
    { t: 'Ajustar as regras do escritório', passos: [
      'Abra a aba [[Parâmetros]] e clique em [[Alterar]] na regra: dias para protocolar, multa, juros, honorários e outras.',
      'Em [[Automações]], ligue só o que quiser que o CRM faça sozinho. Leia a descrição antes.',
      'Em [[Cópia de segurança]], use [[Baixar]] de vez em quando e guarde o arquivo fora do CRM, em lugar seguro.',
    ] },
    { t: 'Conferir quem fez o quê', passos: [
      'Abra a aba [[Auditoria]], preencha o período, a pessoa ou a ação e clique em [[Filtrar]].',
      'Clique em uma linha para ver o detalhe, ou use [[Exportar planilha]].',
    ] },
    { t: 'Outras abas', passos: [
      '[[Permissões]]: o que cada perfil vê e faz.',
      '[[Termos]]: validade dos termos de conformidade das parceiras, com [[Definir vencimento]].',
      '[[Estrutura]] e [[Conexões]]: se os funis, os campos e as integrações estão certos.',
      '[[CNPJ e CEP]]: consulta rápida de empresa e endereço.',
    ] },
  ] },
  { id: 'portal', rota: 'perfis', abre: ['perfis', 'portal'], quem: 'D', grupo: 'CONFIGURAÇÕES', titulo: 'Acesso ao Portal do Parceiro', resumo: 'Criar o usuário da parceira, reenviar convite, suspender e publicar avisos.', guias: [
    { t: 'Criar o usuário de uma parceira', passos: [
      'Em [[Perfis e permissões]], abra a aba [[Acesso ao Portal]].',
      'Em [[Liberar acesso]], escolha a [[Empresa parceira]] e preencha [[Nome completo]] e [[E-mail]].',
      'Escolha o [[Perfil de acesso]]. A primeira pessoa da empresa tem de ser administradora.',
      'Clique em [[Liberar acesso]] e depois em [[Copiar link]].',
      'Envie o link à pessoa. Ela cria a própria senha e entra no Portal.',
    ], obs: 'O link vale 72 horas, serve uma vez e só aparece na hora. O login do Portal é separado do Bitrix24.' },
    { t: 'Escolher o que a pessoa vê no Portal', passos: [
      'Em [[Quem tem acesso]], clique em [[Acesso]] na linha da pessoa.',
      'Escolha um perfil pronto ou [[Personalizado…]] para marcar área por área.',
      'Para criar um perfil que sirva a todas as parceiras, use [[Novo perfil do Portal]] em [[Perfis do Portal]].',
    ], obs: 'O administrador da parceira também escolhe o perfil da equipe dele, na tela Equipe do Portal.' },
    { t: 'Resolver problemas de acesso', passos: [
      'Esqueceu a senha ou o link venceu: [[Novo convite]].',
      'Perdeu o celular do código: [[Tirar dois passos]].',
      'Nome ou e-mail errado: [[Editar]].',
      'Saiu da empresa: [[Bloquear]].',
    ] },
    { t: 'Controlar a empresa inteira', passos: [
      'Em [[Empresas no Portal]], use [[Suspender]] para tirar o acesso de todos e [[Reativar]] para devolver.',
      'Use [[Exigir dois passos]] para obrigar o código do celular naquela empresa.',
    ] },
    { t: 'Publicar avisos e materiais', passos: [
      'Em [[Comunicados às parceiras]], preencha o título, para quem é e o texto, e clique em [[Publicar no Portal]].',
      'Use [[Quem leu]] para conferir a leitura e [[Encerrar]] para tirar do ar.',
      'Em [[Materiais do Portal]], use [[Enviar material]] para modelos e guias.',
    ] },
  ] },
];

// ───────────── o que esta pessoa vê ─────────────
const semAcento = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const limpo = (s) => s.replace(/\[\[|\]\]/g, '');
// em cada tela vale o perfil que a pessoa tem nela (acesso personalizado)
const daPessoa = (quem, rota) => !quem || quem.includes(LETRA[DX.eu && DX.perfilEm(rota)] || '?');
function topicosDaPessoa() {
  return TOPICOS.filter((t) => daPessoa(t.quem, t.rota) && (!t.rota || DX.podeAbrir(t.rota)))
    .map((t) => Object.assign({}, t, { guias: t.guias.filter((g) => daPessoa(g.quem, t.rota)) }))
    .filter((t) => t.guias.length);
}
// "[[Botão]]" vira negrito; o resto é texto comum (DX.H escapa).
const rico = (s) => H`${s.split(/\[\[|\]\]/).map((p, i) => (i % 2 ? H`<b>${p}</b>` : p))}`;

function cartaoDoGuia(g) {
  return ui.cartao({ titulo: g.t, corpo: H`<div class="dx-pilha"><ol class="ajuda-passos">${g.passos.map((p) => H`<li>${rico(p)}</li>`)}</ol>${g.obs ? ui.nota(g.obs) : ''}</div>` });
}
function formBusca(valor) {
  return H`<form data-f="ajuda.buscar" class="ajuda-busca" role="search" novalidate>${ui.campo({ nome: 'busca', tipo: 'busca', valor, max: 80, dica: 'O que você quer fazer? Ex.: protocolar, repasse, dar acesso' })}
    ${ui.botao({ rotulo: 'Buscar', icone: 'busca', enviar: true })}${valor ? ui.botao({ rotulo: 'Limpar', tipo: 'texto', href: DX.rota('ajuda') }) : ''}</form>`;
}
function telaIndice(topicos, busca) {
  const cab = ui.cabecalho({ titulo: 'Ajuda', sub: 'Passo a passo de cada tela do seu perfil.' });
  if (busca) {
    const palavras = semAcento(busca).split(/\s+/).filter(Boolean), achados = [];
    for (const t of topicos) for (const g of t.guias) {
      const alvo = semAcento(limpo([t.titulo, g.t, ...g.passos, g.obs || ''].join(' ')));
      if (palavras.every((p) => alvo.includes(p))) achados.push({ t, g });
    }
    // o que tem a palavra no nome do guia vem primeiro
    achados.sort((a, b) => palavras.filter((p) => semAcento(b.g.t).includes(p)).length - palavras.filter((p) => semAcento(a.g.t).includes(p)).length);
    return H`${cab}${formBusca(busca)}${achados.length
      ? H`<div class="dx-pilha">${achados.map(({ t, g }) => H`<div><p class="dx-pq dx-mt"><a href="${DX.rota('ajuda', t.id)}">${t.titulo}</a></p>${cartaoDoGuia(g)}</div>`)}</div>`
      : ui.vazio(`Nada com “${busca}”. Tente uma palavra só, como o nome do botão ou da tela.`, { titulo: 'Nenhum passo a passo encontrado', icone: 'busca' })}`;
  }
  const grupos = Array.from(new Set(topicos.map((t) => t.grupo)));
  return H`${cab}${formBusca('')}<div class="dx-pilha">${grupos.map((n) => H`<section><h2 class="dx-pq dx-mt">${n}</h2><div class="ajuda-lista">${topicos.filter((t) => t.grupo === n)
    .map((t) => ui.ficha({ titulo: t.titulo, texto: t.resumo, rodape: DX.fmt.plural(t.guias.length, 'guia', 'guias'), href: DX.rota('ajuda', t.id) }))}</div></section>`)}</div>`;
}
function telaTopico(t, topicos) {
  const acoes = t.rota ? ui.botao({ rotulo: 'Abrir esta tela', icone: 'seta', tipo: 'primario', href: DX.rota(...(t.abre || [t.rota])) }) : null;
  const cab = ui.cabecalho({ trilha: [{ rotulo: 'Ajuda', href: DX.rota('ajuda') }, { rotulo: t.titulo }], titulo: t.titulo, sub: t.resumo, acoes });
  const outros = topicos.filter((x) => x.grupo === t.grupo && x.id !== t.id);
  const lado = outros.length ? [ui.cartao({ titulo: 'Veja também', corpo: H`<ul class="ajuda-indice">${outros.map((x) => H`<li><a href="${DX.rota('ajuda', x.id)}">${x.titulo}</a></li>`)}</ul>` })] : [];
  return H`${cab}${formBusca('')}${ui.duas(t.guias.map(cartaoDoGuia), lado)}`;
}

DX.tela('ajuda', {
  titulo: 'Ajuda',
  topicos: TOPICOS,
  abrir: async ({ args, q }) => {
    const topicos = topicosDaPessoa(), t = args[0] ? topicos.find((x) => x.id === args[0]) : null;
    if (args[0] && !t) return H`${ui.cabecalho({ titulo: 'Ajuda' })}${ui.vazio('Este passo a passo não existe ou é de uma tela que o seu perfil não usa.', { titulo: 'Nada por aqui', acoes: ui.botao({ rotulo: 'Ver a ajuda do meu perfil', href: DX.rota('ajuda') }) })}`;
    if (t) { DX.titulo(`Ajuda · ${t.titulo}`); return telaTopico(t, topicos); }
    return telaIndice(topicos, String(q.busca || '').trim().slice(0, 80));
  },
});
DX.form('ajuda.buscar', (c) => DX.ir(c.busca ? DX.rota('ajuda', { busca: c.busca }) : DX.rota('ajuda')));
})();
