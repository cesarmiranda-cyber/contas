# Campos personalizados do projeto DEXSATA no Bitrix24 (prefixo UF_CRM_DX_).
# Tipos: s texto, t texto longo, e lista, m dinheiro, i inteiro, n número, d data, dt data e hora,
#        b sim/não, u funcionário, f arquivo. Sufixo * = vários valores.
EMPRESA = [
 ('CODIGO','Código da parceira','s'), ('SITPORTAL','Situação no portal','e',['Ativa','Suspensa','Encerrada']),
 ('PACOTE','Valor do pacote mensal','m'), ('DIAVENC','Dia de vencimento','i'), ('FINEMAIL','E-mail do financeiro','s'),
 ('FINWHATS','WhatsApp do financeiro','s'), ('TERMOSEM','Termos aceitos em','dt'), ('TERMOSVENC','Termos vencem em','d'),
 ('DOCSMONIT','Documentos monitorados','s*'), ('ASAASCLI','Cliente no Asaas','s'),
]   # CNPJ: reaproveita o campo UF_CRM_CNPJ que já existe
CONTATO = [
 ('PASTA','Pasta no Drive','i'), ('LGPDEM','Consentimento LGPD em','dt'), ('WHATSOK','WhatsApp confirmado','b'),
 ('BANCO','Dados bancários para restituição','s'),
]   # CPF: reaproveita o campo UF_CRM_HUB_CPF que já existe
NEGOCIO = [
 # comuns aos funis de casos
 ('NUMERO','Número','s'),
 ('TESE','Tese','e',['Revisão de veículos','Revisão de empréstimos','Revisão de imóveis','Agronegócio','Exibição de documentos','Busca e apreensão','Defesa da empresa','Trabalhista','Outra']),
 ('ORIGEM','Origem','e',['Indicação','Indicação incidental','Defesa captada','Defesa manual','Cadastro manual','Lead de tráfego']),
 ('URGENTE','Urgente','b'), ('RESUMO','Resumo do caso','t'), ('ADVOGADO','Advogado responsável','u'),
 ('ENVPOR','Enviado por','s'), ('ENVEM','Enviado em','dt'), ('DISTEM','Distribuído em','dt'),
 ('ACEITEEM','Aceite do advogado em','dt'), ('LIMPROT','Limite de protocolo','d'), ('PROTEM','Protocolado em','dt'),
 ('PROCESSO','Nº do processo','s'), ('TRIBUNAL','Tribunal e vara','s'), ('PARTECONT','Parte contrária','s'),
 ('FASE','Fase processual','e',['Distribuído','Citação','Contestação e réplica','Instrução e provas','Julgado procedente','Julgado improcedente','Em recurso','Acordo homologado','Arquivado']),
 ('FASEDET','Detalhe da fase','s'), ('FASEEM','Fase atualizada em','dt'), ('ULTMOVEM','Última movimentação em','d'),
 ('VLCAUSA','Valor da causa','m'), ('RESULTADO','Resultado','e',['Em curso','Com êxito','Sem êxito','Acordo','Sem resultado']),
 ('MOTENC','Motivo de encerramento','s'), ('PASTA','Pasta no Drive','i'), ('CHECKLIST','Checklist de documentos','t'),
 ('CASOORIG','Caso de origem','i'),
 # indicações (orçamento também usado em Defesas)
 ('PROCED','Procedimento','e',['Financiamento veicular','Financiamento imobiliário','Empréstimo','Outro']),
 ('ANURESP','Anuência: resposta','e',['Sem resposta','SIM','NÃO']), ('ANUEM','Anuência em','dt'),
 ('MSG1EM','Mensagem 1 enviada em','dt'), ('LEMBRETES','Lembretes enviados','i'), ('ASSUMIDA','Conversa assumida por','u'),
 ('ORCVALOR','Orçamento: valor','m'), ('ORCSIT','Orçamento: situação','e',['Não se aplica','Aguardando','Enviado','Aprovado','Recusado']),
 ('ORCEM','Orçamento: enviado em','dt'), ('ORCFATURA','Fatura do orçamento','i'), ('ACEITESEM','Aceites de conformidade em','dt'),
 # defesas
 ('CONTRA','Contra','e',['CNPJ da empresa','Sócio']), ('DOCMONIT','Documento monitorado','s'), ('AUTOR','Autor da ação','s'),
 ('TIPOACAO','Tipo de ação','s'), ('CAPTFORMA','Forma de captação','e',['IA','Pedido manual']), ('CAPTEM','Captado em','dt'),
 ('AREM','Recebimento do AR','d'), ('PRZDEFESA','Prazo de defesa','d'), ('AUDIENCIA','Audiência designada','b'), ('AUDEM','Data da audiência','dt'),
 # trabalhista
 ('CAMPANHA','Campanha de origem','s'),
 ('TIPOPED','Tipo de pedido','e*',['Rescisão','Horas extras','FGTS','Insalubridade','Assédio','Vínculo sem registro','Outro']),
 ('VINCULO','Vínculo e cargo','s'), ('PERIODO','Período trabalhado','s'), ('RECLAMADA','Reclamada','s'), ('COMERCIAL','Comercial responsável','u'),
 ('CONTENVEM','Contrato enviado em','dt'), ('CONTASSEM','Contrato assinado em','dt'), ('REUNIAOEM','Reunião em','dt'),
 ('MOTDESQ','Motivo de desqualificação','e',['Prazo prescricional vencido','Sem vínculo de emprego','Sem resposta após 5 dias','Outro']),
 ('ACVALOR','Acordo: valor total','m'), ('ACPARC','Acordo: número de parcelas','i'), ('ACPERC','Acordo: percentual de honorários','n'),
 # compartilhados pelos funis de apoio e financeiros
 ('CASO','Caso relacionado','i'), ('VENCE','Vencimento','d'), ('PAGOEM','Pago em','d'),
 # diligências da parceira
 ('PRZINT','Prazo interno (tarefa)','i'), ('PEDIDO','O que foi pedido','t'), ('ITENS','Itens pedidos','s*'), ('PRZFATAL','Prazo fatal judicial','d'),
 ('CIENCIAEM','Ciência em','dt'), ('CIENCIAPOR','Ciência por','s'), ('CONCLUSAO','Conclusão','e',['Entrega dos documentos','Pedido de baixa']),
 ('MOTBAIXA','Motivo da baixa','e',['Sem contato com o cliente final','Cliente não tem o documento','Outro']),
 ('TENTATIVAS','Tentativas de contato','t'), ('INFOHIST','Informações para o histórico','t'), ('RISCOEM','Termo de risco aceito em','dt'),
 ('RISCOPOR','Termo de risco aceito por','s'), ('DECISAO','Decisão do advogado','e',['Pendente','Validado','Recusado','Baixa aprovada']),
 ('ORIENT','Orientação do advogado','t'), ('RECUSAS','Recusas','i'), ('MAISPRAZO','Pedido de mais prazo','s'),
 # publicações
 ('FONTE','Fonte da publicação','e',['DJE-RS','DJE-SC','DJEN','Outro']), ('PUBEM','Data da publicação','d'), ('TEXTO','Texto da publicação','t'),
 ('SUGESTAO','Sugestão da IA','t'), ('PRZCRIADO','Prazo criado (tarefa)','i'),
 # chamados
 ('DESTINO','Destino do chamado','e',['Financeiro','Sistemas','Dúvida técnica']), ('ABERTOPOR','Aberto por','s'),
 ('RESP1EM','Primeira resposta em','dt'), ('RESPPOR','Respondido por','u'),
 # parcelas de acordo
 ('PARCELA','Parcela','s'), ('RECEBEM','Recebido em','d'), ('REPVALOR','Repasse ao cliente: valor','m'), ('REPEM','Repasse em','d'),
 ('REPCOMP','Comprovante do repasse','f'), ('HONOR','Honorários: valor','m'),
 # faturas
 ('FATTIPO','Tipo de fatura','e',['Pacote mensal','Orçamento','Parcela de acordo']), ('COMPET','Competência','s'), ('VLPAGO','Valor pago','m'),
 ('MULTA','Multa e juros','m'), ('ASAASCOB','Cobrança no Asaas','s'), ('BOLETO','Link do boleto','s'), ('PIX','Pix copia e cola','t'),
 ('REGUA','Lembretes da régua enviados','s*'),
 # despesas
 ('DESPCAT','Categoria da despesa','e',['Folha e encargos','Pró-labore','Tráfego pago','Aluguel e condomínio','Sistemas','Contabilidade','Energia e telefonia','Impostos e taxas','Remuneração sobre honorários','Outras']),
 ('FAVOREC','Favorecido','s'), ('RECORR','Recorrência','e',['Não repete','Mensal','Por campanha']), ('COMPROV','Comprovante','f'),
 ('DESPORIG','Origem da despesa','s'),
]
