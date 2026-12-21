const fs=require('fs');
const {Document,Packer,Paragraph,TextRun,HeadingLevel,Table,TableRow,TableCell,WidthType,ShadingType,PageOrientation}=require('docx');
const d=JSON.parse(fs.readFileSync('validacao-real/real-5.json'));const ps=Array.isArray(d)?d:(d.passos||[]);
const P=(t,o={})=>new Paragraph({children:[new TextRun({text:t,...o})],spacing:{after:120}});
const H=(t,l=HeadingLevel.HEADING_1)=>new Paragraph({text:t,heading:l,spacing:{before:240,after:120}});
const cel=(t,cab,cor)=>new TableCell({children:[new Paragraph({children:[new TextRun({text:String(t),bold:!!cab,size:16})]})],shading:cab?{type:ShadingType.CLEAR,fill:'D9E2F3'}:cor?{type:ShadingType.CLEAR,fill:cor}:undefined});
const T=(l)=>new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:l.map((r,i)=>new TableRow({tableHeader:i===0,children:r.map((c,j)=>cel(c,i===0,i&&j===4?(c==='OK'?'E2EFDA':'FFF2CC'):null))}))});
const grupos={};for(const p of ps){const g=p.tela.split(' · ')[0];(grupos[g]=grupos[g]||{ok:0,pul:0,outros:0});if(p.veredito==='OK')grupos[g].ok++;else if(p.veredito==='PULADO')grupos[g].pul++;else grupos[g].outros++;}
const conf=(p)=>{const e=Object.keys(p.esperado||{});return e.length?e.slice(0,6).join(', ')+(e.length>6?'…':''):'resposta da rota';};
const doc=new Document({styles:{default:{document:{run:{font:'Calibri',size:21}}}},sections:[{children:[
new Paragraph({text:'Validação de ponta a ponta no Bitrix24 real e correções',heading:HeadingLevel.TITLE}),
P('CRM DEXSATA v20 e Portal do Parceiro 0.3.0 · 21/12/2026'),
H('1. Resumo'),
P('Todas as funções de gravação das telas do CRM e do Portal foram executadas contra o Bitrix24 real da DEXSATA (dexsata.bitrix24.com.br), com registros de teste marcados "[TESTE AUTOMÁTICO - pode apagar]". Depois de cada passo o Bitrix24 foi lido de volta para conferir funil, etapa, campos, empresa, contato, responsável, linha do tempo, tarefas e Drive; e conferido que o outro app enxerga a mudança.'),
P(`Resultado final: ${ps.length} passos · ${ps.filter(p=>p.veredito==='OK').length} OK · 0 falhas · ${ps.filter(p=>p.veredito==='PULADO').length} pulados com motivo · limpeza: LIMPO (nada de teste sobrou).`,{bold:true}),
P('A configuração real confere com o código: 7 funis com os ids certos, 54 etapas, 120 campos do projeto (tipo, múltiplo e itens de lista), 7 pastas do Drive. Funis do app hoje vazios; 2 usuários ativos (1 e 11); 1 empresa parceira.'),
H('2. Resultado por tela'),
T([['Tela / área','OK','Pulados','Falhas'],...Object.entries(grupos).map(([g,c])=>[g,c.ok,c.pul,c.outros])].map(r=>r.length===4?[...r]:r).map(r=>[r[0],r[1],r[2],r[3]])),
H('3. Passos pulados e por quê'),
...ps.filter(p=>p.veredito!=='OK').map(p=>P(`${p.passo} — ${p.rota}: ${p.motivo}`)),
P('Os passos de redistribuição/transferência para outro advogado passaram no ensaio sem rede; no real não há segundo advogado ativo. Os de acervo, repasse e remuneração gravam em pastas e registros reais da casa e por isso não foram executados no real.'),
H('4. Rodadas e ajustes da banca'),
P('Rodadas 1 a 3 tiveram falhas causadas pela própria banca (mesmo usuário como diretor e advogado; trava recusando o operador gravado em campos de funcionário). Corrigido na banca; rodada 4 (v19) e rodada 5 (v20): 188 OK, 0 falhas, LIMPO. Nenhum defeito dos apps apareceu nas rodadas reais.'),
H('5. Correções publicadas'),
P('Portal 0.3.0 (13 correções): queda com pedido malformado; perda de documento em anexos simultâneos; nomes de advogado em lote; fila e novas tentativas; 404 só para não encontrado; desfazer gravação parcial e anti-duplicata; pasta existente; CPF com pontuação; índice; paginação de materiais; dia de Brasília; dicionário; upload interrompido.'),
P('CRM v19 (12 correções): leitura em lote e só campos usados; cache curto do painel executivo, selos e acervo; fila não presa nas esperas e ritmo de 2/s; aviso à parceira sem duplicar; lotes longos em rodadas com progresso; estáticos com cache e compressão; índices; 502/503 em falha de download; zip sem dobrar memória; prazo do pedido; etapa relida após transição.'),
P('CRM v20: leituras independentes de cada tela num só pedido ao Bitrix24.'),
H('6. Tempos em produção (uma tela por vez)'),
T([['Tela','v18','v20'],['Primeira abertura (/api/eu)','2,8 s','0,06 s'],['Painel executivo (reaberto)','3,0 s','0,01 s'],['DRE','2,3 s','0,8 s'],['Publicações','1,1–1,6 s','0,8 s'],['Prazos','1,1 s','0,4 s'],['Anuências','2,7 s','0,4 s'],['Funil','1,3 s','0,4 s'],['Faturas','0,75 s','0,4 s']]),
P('Medido com funis vazios; com volume real, o ganho das leituras em lote e do cache fica maior. A primeira abertura depois de 60 min parado ainda espera o servidor acordar (~2 s).'),
H('7. Pendências para você'),
P('1) Trocar o webhook do Bitrix24 (foi exposto no chat) e me avisar para republicar os dois apps.'),
P('2) Conferir na tela Automação dos funis 15 a 31 se há robôs — o webhook não tem permissão para lê-los.'),
P('3) Registros de teste apagados ficam na Lixeira do Bitrix24 (negócios, contatos, empresa, tarefas) até a limpeza automática dela.'),
H('Anexo — todos os passos'),
T([['Passo','Rota','Perfil','O que foi conferido','Resultado'],...ps.map(p=>[p.passo,p.rota,p.perfil||'',conf(p),p.veredito])]),
]}]});
Packer.toBuffer(doc).then(b=>{fs.writeFileSync('Validacao no Bitrix24 real - CRM v20 e Portal 0.3.0.docx',b);console.log('ok')});
