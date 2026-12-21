const fs=require('fs');
const {Document,Packer,Paragraph,TextRun,HeadingLevel,Table,TableRow,TableCell,WidthType,ShadingType}=require('docx');
const P=(t,o={})=>new Paragraph({children:[new TextRun({text:t,...o})],spacing:{after:120}});
const H=(t,l=HeadingLevel.HEADING_1)=>new Paragraph({text:t,heading:l,spacing:{before:240,after:120}});
const cel=(t,c)=>new TableCell({children:[new Paragraph({children:[new TextRun({text:String(t),bold:!!c,size:17})]})],shading:c?{type:ShadingType.CLEAR,fill:'D9E2F3'}:undefined});
const T=(l)=>new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:l.map((r,i)=>new TableRow({tableHeader:i===0,children:r.map(c=>cel(c,i===0))}))});
const doc=new Document({styles:{default:{document:{run:{font:'Calibri',size:21}}}},sections:[{children:[
new Paragraph({text:'Auditoria do frontend — CRM DEXSATA v21 e Portal do Parceiro 0.3.1',heading:HeadingLevel.TITLE}),
P('21/12/2026 · funções de todas as telas no navegador, processos de ponta a ponta e velocidade · layout mantido'),
H('1. Resumo'),
P('As 15 telas do CRM e todas as telas do Portal foram percorridas num navegador real (Chromium), com todos os perfis, em computador (1366×768) e celular (390×844), incluindo rede lenta, rede caindo, sessão vencida e duplo clique. Foram achados e corrigidos 4 defeitos + 1 melhoria grande de carregamento no CRM e 19 defeitos no Portal. Nenhuma mudança de layout.'),
T([['','CRM v21','Portal 0.3.1'],['Verificações no navegador','4.286 em 16 roteiros, 0 falhas','214 (roteiro novo), 0 falhas'],['Testes automáticos','1.102, 0 falhas','24 + 26, 0 falhas'],['Publicado e conferido','sim — 111 pedidos, 0 problemas','sim — /saude 0.3.1, página comprimida']]),
H('2. CRM — defeitos corrigidos'),
T([['Defeito','Gravidade','Correção'],
['Duplo clique em botão que abre janela fechava a janela na hora (11 telas)','média','fundo da janela ignora o 2º clique'],
['Foco do teclado se perdia ao fechar janela aberta por ação demorada (anuências, prazos, DRE)','baixa','foco volta ao botão'],
['Rolagem lateral no celular em 8 telas (pastas, executiva, publicações, DRE, IA, prazo, perfis, trabalhista)','média','regras só abaixo de 480 px; computador igual'],
['Servidor em modo de desenvolvimento recomprimia arquivos a cada pedido','média (testes)','compressão guardada'],
['Página baixava as 22 partes de todas as telas antes de mostrar qualquer coisa','velocidade','telas carregadas sob demanda, com pré-carga no menu']]),
P('Conferido e em ordem: nenhum erro de JavaScript, nenhum erro de servidor sem tratamento, nenhuma mensagem técnica, todas as janelas fecham, nenhum duplo clique grava duas vezes, sem vazamento de memória ao navegar, contadores do menu param com a aba escondida. Novo roteiro com 5 processos de ponta a ponta (publicação→prazo→pasta; cadastro→funil→pasta; acordo→DRE; fatura→DRE; anuência→pasta).'),
H('3. CRM — velocidade (4G lento simulado: 1,6 Mbps, 150 ms, CPU 4× mais lenta)'),
T([['Medida','Antes','Depois'],['Primeira abertura de uma tela','~2,1 s','~1,3 s'],['Pedidos na primeira abertura','22–24','8–10'],['Dados baixados','~230 KB','~85 KB'],['Primeiro conteúdo visível','~640 ms','~470 ms'],['Reabertura com cache','0,63–0,99 s','0,59–0,90 s'],['Troca entre telas','0,19–0,51 s','igual (0,2–0,5 s)']]),
H('4. Portal — defeitos corrigidos'),
T([['Defeito','Gravidade'],
['Tela inteira travava ao desistir de escolher um arquivo (celular/Safari)','grave'],
['Mensagem técnica "Failed to fetch" com a rede caindo; sem nova tentativa','grave'],
['Download com falha trocava a página por texto técnico e tirava a parceira do Portal','grave'],
['Abertura com o Bitrix24 fora deixava o Portal quebrado','grave'],
['Rolagem lateral no celular em Suporte, Equipe e abas da pasta','grave'],
['Painel não mostrava mudança de etapa feita pela DEXSATA até recarregar','média'],
['Sessão vencida no meio de um envio mostrava erro em dobro','média'],
['Erro interno aparecia cru na tela; endereço malformado mostrava erro técnico','média'],
['"Voltar" na nova indicação apagava o que foi digitado','média'],
['Caixas de aceite desencontradas; conferência automática não marcava','média'],
['Envio de PDF grande sem indicação de progresso','média'],
['Menu do celular não fechava com Esc/toque','média'],
['Sair com sessão vencida dava erro; filtros quebrados no Safari 15; memória do CSV','baixa'],
['Cada anexo buscava a pasta inteira de novo (5 chamadas ao Bitrix24)','velocidade'],
['Pedidos da abertura em série; faturas e suporte em série','velocidade'],
['Página sem compressão e baixada inteira a cada abertura','velocidade']]),
H('5. Portal — velocidade (4G lento simulado)'),
T([['Medida','Antes','Depois'],['Página transferida','82,7 KB','24 KB'],['Até a lista de casos aparecer','1,39 s','~0,74 s'],['Reabertura','1,41 s / 97 KB','~0,64 s / 4,5 KB'],['Pedidos em série na abertura','3','1'],['21 itens "não se aplica"','~105 chamadas ao Bitrix24','0 buscas extras']]),
H('6. Em aberto'),
P('• Servidor do Portal dorme após 60 min sem uso: a primeira parceira espera 20–60 s numa página "acordando". Pode ser desligado (custo maior no Vibe) — aguardando sua decisão.'),
P('• A 360 px (celulares bem pequenos) ainda há pequena rolagem lateral em Publicações e Executiva no CRM; resolver exigiria mudar a disposição dos botões (layout).'),
P('• Portal: formulário digitado se perde se a sessão vencer no meio do envio; mudanças da DEXSATA aparecem em até 1 minuto sem recarregar.'),
P('• A abertura do Portal dentro do Bitrix24 (moldura) foi revista no código, não no navegador.'),
]}]});
Packer.toBuffer(doc).then(b=>{fs.writeFileSync('Auditoria do frontend - CRM v21 e Portal 0.3.1.docx',b);console.log('ok')});
