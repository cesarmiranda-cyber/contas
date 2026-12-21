# Estado do trabalho (CRM DEXSATA v0.2) — para reler depois de compactação

Regras do usuário: responder em pt-BR; NUNCA continuar em uso extra (overage) sem autorização; "gera sempre docx";
nada de PR; commit+push no ramo claude/friendly-ptolemy-wxa2g3 antes de encerrar turno; não mexer na política de acesso.
Modelo da sessão: Opus (trocado pelo usuário em 13/12 ~02:14 UTC; Fable esgotou o limite semanal até 19/12 01:00 UTC).
Limite: conferir get_session → external_metadata.rate_limit_info. Ausente/"allowed" = ok; "allowed_warning" = não lançar
fluxo novo; "rejected" ou isUsingOverage=true = TaskStop em tudo, commit+push, reagendar (send_later) para depois do resetsAt.

Publicado (v3 no Vibe, 12/12 23:32 UTC): CRM v0.2.0 com ia, executiva, perfis; demais telas aparecem "em construção".
Publicado (v4 no Vibe, 13/12 04:28 UTC): + publicacoes (pacote feito do HEAD com FONTE=fonte-head/dexsata; 75 pedidos, 0 problema).
Publicado (v5, 13/12 04:31 UTC): + anuencias.
Publicado (v11, 13/12 ~05:30 UTC): + acordos (HEAD 59a39f4 + executiva/perfis de 1eeadc9, sem os roteiros parciais deles; suíte 729/729).
Publicado (v15, 13/12 ~11:00 UTC): integração (fundação: base, domínio, núcleo, contrato) + funil/perfis com auto_followups; HEAD 7c18c2e; suíte 818/818; todos os roteiros 0 falhas. Integração PARADA na etapa Módulos por alerta do limite SEMANAL (seven_day allowed_warning às 10:40; volta 19/12 01:00 UTC). Parciais dos módulos dre/funil guardados em parciais-modulos/diff-parado-1041.patch (descartados).
Publicado (v14, 13/12 ~09:10 UTC): TODAS as 15 telas (HEAD d474c05 completo, sem SO_MODULOS); suíte 778/778; navegador faturas 233, dre 206, base 632; ver-pacote real 15 telas ok; v13 (09:07) tinha + dre.
Publicado (v12, 13/12 09:03 UTC): executiva + perfis acabados, do HEAD 0dd1f3e sem sobreposição (dre/faturas fora do pacote); suíte 730/730; navegador executiva 176, perfis 255, base 632, 0 falhas; produção 111 pedidos, 0 problemas; OWNER_ONLY.
Publicado (v10, 13/12 ~05:30 UTC): + trabalhista (HEAD 1fa150b + executiva/perfis de 1eeadc9; suíte 729/729).
Publicado (v9, 13/12 05:15 UTC): + funil (#funil e #followup). Fonte: HEAD 209d7a4 com executiva/perfis (módulo, tela, demo, testes) de 1eeadc9, porque o agente de executiva+perfis está mexendo neles. Suíte da combinação: 729/729.
Publicado (v8, 13/12 05:07 UTC): + cadastro + operacoes.js revisado (commit 1eeadc9). 99 pedidos, 0 problema. Suíte 676/676.
Publicado (v7, 13/12 04:49 UTC): + prazos; menu: comercial sem 'Pastas dos clientes' (commit 0a261c6). 85 pedidos, 0 problema.
Publicado (v6, 13/12 04:41 UTC): + pastas, prazo, acervo (SO_MODULOS="ia executiva perfis publicacoes anuencias pastas prazo acervo"). ver-pacote aceita --persona 903 (modo exemplo vendo como a persona).
Como montar do HEAD: rm -rf fonte-head && mkdir fonte-head && (cd /home/user/contas && git archive HEAD dexsata) | tar x -C fonte-head && FONTE=$PWD/fonte-head/dexsata SO_MODULOS="…" bash pacote-crm.sh
Servidor CRM 20dbb492-d50f-4001-87cc-0b887a95f460 → https://app-438f2638b2ad.vibecode.bitrix24.com (OWNER_ONLY).

Publicar em lote (na pasta de rascunho /tmp/claude-0/s/111833730562/scratchpad):
  SO_MODULOS="ia executiva perfis <novos>" bash pacote-crm.sh && node ver-pacote.js && bash publicar-crm.sh && node conferir-producao.js
  (sem SO_MODULOS vai tudo que está em crm/modulos, crm/public/telas e crm/demo)

Módulos (crm/modulos, public/telas, testes, demo): ia pronto+revisado; executiva e perfis publicados (faltam roteiro
de navegador e dados de exemplo de executiva); publicacoes parcial (6 testes falhando); prazos e pastas só servidor;
prazo, anuencias, cadastro, funil, trabalhista, acordos, dre, faturas não começados. Operações compartilhadas: 52/52 testes,
revisão adversarial pendente.

Fluxos: wf-c.js (operações + telas, args {modulos, retomar}); wf-telas.js (args {modulos, modo:'construir'|'revisar'|'ambos',
retomar, relatos, modelo}); wf-ajustes.js (args {retomar}).
Bateria: cd /home/user/contas/dexsata && node --test crm/testes/*.test.js   ·   roteiros: node crm/testes/<m>.navegador.js
PDF: /root/.claude/uploads/4d8770eb-a45b-513f-ad54-2aaf86e54f2c/e5a65580-CRM_DEXSATA_-_vs_07_de_dez.pdf (telas p.11–25)

Lançados em 13/12 03:43 UTC: wz4dvtsdz (run wf_81552d74-797, wf-c.js: operações + publicacoes/prazos/pastas retomados)
e wsjcinh8t (run wf_45deceaa-d5b, wf-telas.js: prazo, anuencias, cadastro, funil). Depois: trabalhista, acordos, dre,
faturas; depois executiva+perfis com retomar. Diários: journal em /root/.claude/projects/-home-user-contas/4d8770eb-a45b-513f-ad54-2aaf86e54f2c/subagents/workflows/<run>/journal.jsonl

Lançado 13/12 04:45 UTC: wieeh25vf (run wf_ad4ef277-2d7, wf-telas.js construir trabalhista, acordos, dre, faturas).
Prontos e publicados até v6: ia, executiva, perfis, publicacoes, anuencias, pastas, prazo, acervo. Prontos não publicados: prazos (04:43).
Em curso: ops revisão adversarial (wf_81552d74-797), cadastro e funil (wf_45deceaa-d5b).
Pedidos dos agentes consolidados em pedidos-agentes.json (tratar na integração depois que os fluxos acabarem).
Vigia: Monitor com bash vigia.sh <runs...>.
PARA A REVISÃO DE SEGURANÇA: o comercial (prazos 'ver', indicacoes '') abre #prazo/<id> de caso de Indicações e vê resumo,
documentos e jurisprudências do caso (regra "quem vê o prazo vê o caso"). Decidir se prazos 'ver' do comercial deve cobrir
só casos do funil Trabalhista. (Produção é OWNER_ONLY e não há comercial cadastrado: sem exposição hoje.)
v7 = 0a261c6 (operacoes.js verificado ali); depois disso operacoes.js recebe a revisão adversarial em curso — não publicar operacoes.js parcial

Lançado 13/12 05:06 UTC: wgwqd2692 (run wf_9f4a67d4-cc4, wf-telas construir executiva+perfis com retomar). wz4dvtsdz TERMINOU (ops revisadas).

wsjcinh8t TERMINOU (prazo, anuencias, cadastro, funil).

relatos.js: junta relatos por módulo em relatos/<m>.json e regenera pedidos-agentes.json. wf-telas modo revisar agora lê relatos/<m>.json.
PLANO DEPOIS DA CONSTRUÇÃO (escrito 05:25 UTC):
 1) node relatos.js (regenera pedidos-agentes.json e relatos/<m>.json)
 2) Workflow scriptPath wf-integracao.js (triagem → fundação por área → módulos adotam → conferir tudo); commit; publicar
 3) Workflow wf-telas.js {modo:'revisar', modulos:[todos os 14]} (lê relatos/<m>.json); commit; publicar
 4) revisão de segurança do app inteiro (escrever wf-seguranca.js: achar por dimensão → verificar adversarial → consertar); publicar
 5) relatório final pt-BR + DOCX (SendUserFile) — incluir decisões pendentes do escritório (itens 'decisao' da triagem) e integrações externas
05:25 UTC: limite em allowed_warning → parei wgwqd2692 (executiva+perfis, run wf_9f4a67d4-cc4) — retomar depois com wf-telas {modulos:['executiva','perfis'], retomar:['executiva','perfis'], modo:'construir'}. Não lançar fluxo novo até o reinício (08:40 UTC).
05:51 UTC: limite "rejected" + isUsingOverage=true (virou entre 05:46 e 05:50) → TaskStop wieeh25vf (dre+faturas, run wf_ad4ef277-2d7) e nada mais rodando.
RETOMADA (depois das 08:40 UTC, conferir get_session antes):
 a) wf-telas {modulos:['dre','faturas'], retomar:['dre','faturas'], modo:'construir'} e wf-telas {modulos:['executiva','perfis'], retomar:['executiva','perfis'], modo:'construir'}
 b) publicar dre/faturas quando prontos (fonte: HEAD; executiva/perfis de 1eeadc9 até o acabamento deles terminar)
 c) depois o PLANO DEPOIS DA CONSTRUÇÃO acima (relatos.js → wf-integracao.js → revisar → segurança → relatório+DOCX)
Retomada agendada: trigger trig_01S27VLig2CHUTNeCjwndfe5 para 08:42 UTC.
08:43 UTC (retomada, limite liberado): lançados w5l7ej1s3 (run wf_af74ec0f-717: dre+faturas com retomar) e w6cl4qhn8 (run wf_e395db3b-591: executiva+perfis com retomar). Vigiar: N=34 bash vigia.sh wf_af74ec0f-717 wf_e395db3b-591
08:51 UTC: limite allowed, nova janela termina 13:40 UTC (resetsAt 1797169200).
08:55 UTC: executiva (acabamento) PRONTO no run wf_e395db3b-591; perfis ainda em curso. Publicar executiva+perfis juntos (do HEAD, sem o truque de 1eeadc9) quando perfis terminar.

[13/12 09:13 UTC] Integração lançada: wywnvqhzh (run wf_de56f2e9-88e, wf-integracao.js com lotes de 3 módulos). Retomar: Workflow({scriptPath: wf-integracao.js, resumeFromRunId: 'wf_de56f2e9-88e'}). Depois: commit+publicar; wf-telas modo revisar (15 módulos); wf-seguranca; publicação final; relatório + DOCX.

[14/12 02:02 UTC] Usuário: "pode continuar" (autoriza seguir agora, inclusive uso extra se o limite semanal acabar). Integração retomada: wntetp4q9 (run wf_de56f2e9-88e, etapa Módulos + Conferir). Depois: wf-seguranca.js; wf-telas.js modo revisar (14); publicar; atualizar relatório DOCX.

Publicado (v16, 14/12 ~04:00 UTC): etapa Módulos da integração + rotina publicacoes.andamento + Perfis; HEAD f998814; suíte 851/851; 15 roteiros 3.520 verificações 0 falhas.

- 14/12 03:50 UTC — v16 publicada (f998814). Revisão de segurança da fundação lançada: Workflow wosew2j22, run wf_8df86583-9c6 (wf-seguranca.js com decisões roteadas ao dono do arquivo).

## Revisão de segurança (run wf_8df86583-9c6) — achados: perfis 4, identidade 5, saída 2, segredos 5
Conferir no diff ANTES de publicar a v17:
- frame-ancestors (id-moldura-curinga): manter https://dexsata.bitrix24.com.br e, por segurança, https://vibecode.bitrix24.com (handlerUrl do Vibe redireciona dentro da moldura do portal). Portal do Parceiro tem a mesma CSP (portal/server.js:345) — só anotar, não mexer.
- banco 0600/0700 (segredos-banco-permissoes): chmod em /opt/data/dexsata NÃO pode derrubar o servidor se falhar (EPERM) — try/catch.
- pedido abandonado / prazo total (segredos-pedido-abandonado): cancelar só o que ainda não foi enviado; rota de escrita não pode parar no meio sem aviso.
- fila do Bitrix24 (segredos-fila-rajada): não aumentar a taxa total (limite do Bitrix24 ~2/s por webhook).
- admin do Bitrix24 (perfis-admin-*, id-admin-*): decisão do escritório; conferir que o dono (ADMIN, sem linha) continua entrando como diretoria enquanto não houver diretoria definida.
- 05:2x UTC — corretores: domínio (comercial só Trabalhista em prazos/histórico), casca (faixa quando o exemplo não abre; menu de gestão só pelo servidor), núcleo (moldura dexsata.bitrix24.com.br + vibecode.bitrix24.com; parceira com ADMIN → 403; GET abandonado/25 s → 503, POST nunca cortado; raia por pedido na fila do Bitrix24; banco 600/pasta nova 700). Suíte 862/864 (2 testes de prazo/prazos esperavam o vazamento — para o corretor de módulos/conferência). Commits d23108f, cc61219.
  Decisões novas: admin do Bitrix24 sem linha = diretoria para sempre? (a) só até haver diretoria; (b) fica, e Perfis mostra. Admin com perfil desconhecido na linha. Comercial e prazos de Indicações (hoje: não vê).
  Pendências anotadas: /opt/data/dexsata já existe 755 (código não mexe em pasta existente; o crm.db fica 600); Portal tem a mesma CSP com curinga (portal/server.js:345 — só com autorização); lotes em faturas.js:172 e prazo.js:488; logs 499 em pastas.js:172 e prazo.js:337; cumpridosNoMes (prazos.js:126) conta Indicações para o comercial; casoDoPrazo confia no funil gravado.
- 06:0x UTC — corretor de módulos: 7 achados reais, 6 corrigidos + 1 ajuste de menor privilégio (admin com outro perfil não se dá diretoria nem mexe na diretoria; bloquear admin sem linha; pctDe ≤20 chars; e-mail estrito p/ mailto; pacote ≤120 arquivos/60 MB reais, 4 por vez; funil lido por grupo de etapas). Suíte 881/881. Conferência do conjunto rodando.
  Pendências p/ revisão por tela: faturas.js:171, executiva.js:285, dre.js:320 leem funis inteiros (corte 3.000 calado); cumpridosNoMes (prazos.js:126); casoDoPrazo (prazo.js) confia no funil gravado; logs 499 (pastas.js:172, prazo.js:337); D.email/DX.mailto na base; ARQUITETURA.md sem as regras novas de Perfis, pacote, e-mail e funil.
  Decisões novas: admin com outro perfil mantém a gestão? Admin com outro perfil dá o primeiro perfil? E-mails com caracteres raros antes do @?

Publicado (v17, 14/12 06:35 UTC): revisão de segurança da base; HEAD 88f40ee; suíte 883/883; 15 roteiros 3.599 verificações 0 falhas (conferido por mim, contar-tudo.sh); ver-pacote "tudo certo"; conferir-producao 111 pedidos · 0 com problema; OWNER_ONLY.
- 14/12 06:37 UTC — revisão final lançada: Workflow wlgb5w1rm, run wf_c0750fed-642 (wf-revisao-final.js: verificar base ∥ wf-telas revisar 14 → contrato → conferir com relógio falso). Notas por módulo em notas-revisar.json.
- 07:3x UTC — verificar a base: 2 defeitos reais corrigidos (comercial chegava a caso de Indicações por D.casoPorId/D.casos de outros módulos, D.ia com caso e D.anexos.baixar de acordos; /api/selos escrevia uma linha por selo no prazo do GET). Suíte 901/901. Revisão de prazos: 6 defeitos corrigidos (cumpridos do comercial, "Conferir pasta" sem ciência, marcas de direção, aviso falso à parceira, wa.me, texto vazio).
  PARA DEPOIS DO FLUXO (não estão no prompt do contrato/conferir): ARQUITETURA.md — regra do funil em D.casos/D.casoPorId/casoConferido/anexos.baixar (linhas ~278, 280, 373-374, 397, 404-405, 653); pastas.js:172 e prazo.js:340 — repassar também o erro que é o motivo do sinal (503 do prazo), não só 499; pedidos de domínio da revisão de prazos (diligencias.decidir/prorrogar devolver falha do aviso; prazos.listar com período de cumprimento/contar; consultas.listar com máximo).
  Revisão prazo/acervo: casoDoPrazo pelo funil real (404), D.texto no prazo e acervo, juntarTexto, menu do acervo, .zip recusa documento sumido com nome; 916 testes; prazo.navegador 298/0. Pedido: D.prazos.obter/prazoVisivel e D.revisao.arquivo usam o funil gravado (fundação).
- 08:2x–10:1x UTC — revisões das telas concluídas (pastas, publicacoes, anuencias, cadastro, funil, trabalhista, acordos, executiva, dre, faturas, ia, perfis); suíte 1017/1017 depois do contrato. Contrato (ARQUITETURA.md +98/−5) salvo em eb0062f. Pendentes do contrato: textoDe local em anuencias/dre/funil/publicacoes (sem tirar marcas de direção); rotas de prazo do domínio conferem o funil gravado; /api/prazos/casos cortado sem aviso na tela → entraram como itens 7–9 em wf-fechamento.js.
- 10:17 UTC — rate_limit_info: isUsingOverage true (limite semanal esgotado; volta 19/12 01:00 UTC). Usuário autorizou seguir ("pode continuar"); avisado no chat.
- 10:4x UTC — "conferir o conjunto" rodando matriz de relógio falso (pasta conj/ no rascunho); ajustou acordos.navegador.js e ia.navegador.js (datas fixas). Gerador novo do relatório: gerar-relatorio-v18.js (lê numeros.json, publicacao.json, triagem-itens.json; CONFERENCIA/FECHAMENTO/PENDENCIAS_TECNICAS a preencher).
- 11:3x UTC — revisão final concluída (wf_c0750fed-642: 17 agentes, 0 erros). Conferir o conjunto: suíte 1017/1017; 15 roteiros 4151/0 no relógio real; relógio falso (seg 21/12 10:00, sex 18/12 18:00, sáb 19/12 11:00, sex 18/12 23:50 BRT) tudo 0 falhas; extras 31/12 23:50, 04/01/2027, junho/2027 → 6 correções (ia/acordos/pastas/dre roteiros, dre.js flex-wrap 820 px, porta do base). Commits 3da1483, 2c5b1d8, d469e0b. Pendentes: datas do exemplo em acordos (início/fim do mês), notas da DRE a 1070 px, relógio falso no repo, "nova parceira" some em algumas datas → itens 10–12 do fechamento.
- 11:4x UTC — fechamento lançado: Workflow wwdre2cqa, run wf_fd42859d-79e (wf-fechamento.js: fechar 1–9 → datas do exemplo e relógio 10–12 → conferir). Base do diff: d469e0b.
- 13:3x UTC — fechamento concluído (wf_fd42859d-79e: 3 agentes, 0 erros). Fechar: itens 1,3,4,5,6,7,9 corrigidos, 2 completado, 8 refutado (teste de fixação); 1032/0, 4177/0. Datas: relógio falso no repo (crm/testes/relogio.js, DX_RELOGIO), demo.js firme em qualquer dia (varredura 01/12/2026–31/12/2027), notas curtas da DRE; 1037/0, 4182/0, relógio falso em vários instantes 0 falhas. Conferir: 3 correções (#ia avisar-parceira com a regra de 10 min; 2 testes de clique duplo que passavam sem a trava); 1038/0; 4182/0; DX_RELOGIO 2027-01-04 e 2026-12-18 0 falhas. Commits d67b62c, c666439, c323f16, 8df5ae7, 3bd5745.
- 13:4x UTC — eu: índice auditoria(alvo, acao) com 2 testes (falharam antes) → d45f965. contar-tudo.sh 3 rodando (b97e0rw36) para a v18.

Publicado (v18, 14/12 13:44 UTC): revisão de cada tela contra o PDF, verificação da base, contrato, fechamento das pontas e índice da auditoria; HEAD b5c28d3 (código d45f965); suíte 1040/1040; 15 roteiros 4.182 verificações 0 falhas (contar-tudo.sh, conferido por mim); ver-pacote "tudo certo"; publicar HTTP 200 "versão guardada: v18", running, OWNER_ONLY; conferir-producao 111 pedidos · 0 com problema.

## 20–21/12 — auditoria, correções e validação real
- Auditoria de backend (DOCX enviado). Portal 0.3.0 publicado (ec1a686): 13 correções. CRM v19 (c1a773b): 12 correções. CRM v20 (35fdcc4): leituras das telas em batch (bx.juntos).
- Banca real: crm/testes/real-processos.js + real-guarda.js. Rodar: DX_BITRIX_WEBHOOK=… node crm/testes/real-processos.js --portal portal --responsaveis 11 --chefe 1 (de uma cópia git archive HEAD).
- Rodada 5 (v20): 196 passos, 188 OK, 8 pulados com motivo, 0 falhas, LIMPO. conferir-producao v20: 111 pedidos, 0 problemas.
- Pendente do usuário: trocar webhook e republicar; conferir robôs dos funis.
