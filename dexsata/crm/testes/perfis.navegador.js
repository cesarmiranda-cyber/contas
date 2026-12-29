'use strict';
// Roteiro de navegador do módulo "perfis": #perfis/<aba> (Perfis e permissões, página 25 do layout).
// Modo de exemplo como a diretoria (901): cada aba, link, botão, formulário, filtro, chave, paginação, download e consulta é
// exercitado, e o que a tela grava é conferido no banco e no Bitrix24 de mentira do exemplo. Depois, o CRM sem dados de
// exemplo (cada aba vazia com a explicação), o Bitrix24 fora do ar, o administrador do Bitrix24 com perfil de advogado (a gestão,
// sem a diretoria), quem foi bloqueado sem perfil, texto hostil vindo do Bitrix24, do banco e da BrasilAPI, os outros cinco
// perfis do escritório, que não têm a tela, e quem não tem perfil, que não entra no CRM.
//   node crm/testes/perfis.navegador.js            PERFIS_IMAGENS=/pasta guarda imagens das telas pelo caminho
const path = require('node:path');
const { abrir, conferidor } = require('./navegador');
const Demo = require('../demo');
const D = require('../dominio');
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');
const Estrutura = require('../estrutura');
const Perfis = require('../modulos/perfis');

const MODULOS = ['perfis'];
const IMAGENS = process.env.PERFIS_IMAGENS || '';
const c = conferidor();

const esperar = (n, fn, arg) => n.pagina.waitForFunction(fn, arg, { timeout: 10000 }).then(() => true, () => false);
const avisou = (n, trecho) => esperar(n, (t) => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => a.textContent.includes(t)), trecho);
const avisouErro = (n, trecho) => esperar(n, (t) => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso.erro')).some((a) => a.textContent.includes(t)), trecho);
const comTexto = (n, seletor, trecho) => esperar(n, ([s, t]) => { const e = document.querySelector(s); return !!e && e.innerText.includes(t); }, [seletor, trecho]);
const semModal = (n) => esperar(n, () => !document.querySelector('.dx-modal'));
const texto = (n, seletor) => n.pagina.locator(seletor).first().innerText().catch(() => '');
const quantos = (n, seletor) => n.pagina.locator(seletor).count();
const endereco = (n) => n.pagina.evaluate(() => decodeURIComponent(location.hash));
const semTransbordo = (n) => n.pagina.evaluate(() => { const t = document.getElementById('tela'); return t.scrollWidth <= t.clientWidth + 1; });
const imagem = async (n, nome) => { if (IMAGENS) await n.imagem(path.join(IMAGENS, nome)); };
const titulo = (n) => texto(n, 'main#tela h1');
// Texto que a tela nunca pode mostrar (valor faltando que vazou para o HTML).
const vazou = (n) => n.pagina.evaluate(() => /\b(undefined|NaN|null)\b|\[object /.test(document.getElementById('tela').innerText));

// Ação que refaz a tela (DX.recarregar ou mudança de endereço): marca a tela como "carregando" antes e espera ela terminar.
async function eRefaz(n, fazer) {
  await n.pagina.evaluate(() => { document.body.dataset.pronto = '0'; });
  await fazer();
  await n.pronto();
}
const sim = (n) => n.pagina.locator('.dx-modal [data-dx-sim]').last().click();
const nao = (n) => n.pagina.locator('.dx-modal [data-dx-nao]').last().click();
const enviar = (n) => n.pagina.locator('.dx-modal button[type=submit]').last().click();
const noModal = (n) => texto(n, '.dx-modal');
const erroNoModal = (n, trecho) => esperar(n, (t) => { const e = document.querySelector('.dx-modal .dx-pergunta-e'); return !!e && !e.hidden && e.textContent.includes(t); }, trecho);

// Indicadores da tela: { rótulo: valor }.
const kpis = (n) => n.pagina.$$eval('main#tela .dx-kpi', (l) => Object.fromEntries(l.map((k) => [k.querySelector('.dx-kpi-r').textContent.trim(), k.querySelector('.dx-kpi-v').textContent.trim()])));
// Linhas da tabela do cartão de título `t` (ou do cartão com a classe `.t`): células em texto e as ações de cada linha.
const linhas = (n, t) => n.pagina.evaluate((alvo) => {
  const s = alvo.startsWith('.') ? document.querySelector(`main#tela section${alvo}`)
    : Array.from(document.querySelectorAll('main#tela section.dx-cartao')).find((x) => { const h = x.querySelector('h2'); return h && h.textContent.trim() === alvo; });
  if (!s) return null;
  return Array.from(s.querySelectorAll('tbody tr')).map((tr) => ({
    celulas: Array.from(tr.cells).map((td) => td.innerText.trim()),
    acoes: Array.from(tr.querySelectorAll('[data-a]')).map((b) => `${b.dataset.a}:${b.dataset.id || b.dataset.chave || ''}`),
  }));
}, t);
const cartao = (n, t) => n.pagina.evaluate((alvo) => {
  const s = Array.from(document.querySelectorAll('main#tela section.dx-cartao')).find((x) => { const h = x.querySelector('h2'); return h && h.textContent.trim() === alvo; });
  return s ? s.innerText : '';
}, t);
const primeira = (s) => String(s || '').split('\n')[0].trim();

const ABAS = [
  ['permissoes', 'Permissões', 'Mapa de perfis e permissões'], ['colaboradores', 'Colaboradores', 'Colaboradores'], ['termos', 'Termos', 'Termos de conformidade'],
  ['parametros', 'Parâmetros', 'Parâmetros do escritório'], ['auditoria', 'Auditoria', 'Auditoria'], ['estrutura', 'Estrutura', 'Estrutura no Bitrix24'],
  ['consultas', 'CNPJ e CEP', 'Consulta de CNPJ e CEP'], ['conexoes', 'Conexões', 'Conexões'], ['portal', 'Acesso ao Portal', 'Acesso ao Portal'],
];
const ROTULO_NIVEL = { total: 'Total', editar: 'Editar', ver: 'Ver', proprios: 'Próprios', '': '—' };
const hojeBR = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const escritas = (f) => f.chamadas.filter((x) => /\.(add|update|delete|complete)$/.test(x.metodo)).length;
const retrato = (m) => JSON.stringify({ bitrix: escritas(m.f), auditoria: m.db.get('SELECT COUNT(*) AS n FROM auditoria').n, colaboradores: m.db.all('SELECT * FROM colaboradores ORDER BY bitrix_id'), config: m.db.all('SELECT * FROM config ORDER BY k') });
const ultimaAuditoria = (m) => { const l = m.db.get('SELECT quem_id, acao, alvo, detalhe FROM auditoria ORDER BY id DESC LIMIT 1'); return { ...l, detalhe: D.ler(l.detalhe, null) }; };

// O exemplo é criado pelo servidor; guardar a instância deixa o roteiro conferir o que a tela gravou nela.
function comExemplo(opcoes) {
  const guardado = {};
  return abrir({ modulos: MODULOS, ...opcoes, montar: { demo: { criar: async (o) => Object.assign(guardado, await Demo.criar({ ...o, extensoes: MODULOS })) } } })
    .then((n) => Object.assign(n, { exemplo: guardado }));
}

// ───────────── Permissões (página 25), abas e larguras ─────────────
async function permissoes(n) {
  const p = n.pagina, m = n.exemplo;
  c.igual(await titulo(n), 'Mapa de perfis e permissões', '#perfis: título da página 25');
  c.ok((await texto(n, 'main#tela')).includes('Configurações · controle de acesso por perfil'), '#perfis: a linha de cima da página 25');
  c.igual(await p.$$eval('main#tela .dx-abas a', (l) => l.map((a) => a.textContent.trim())), ABAS.map((a) => a[1]), '#perfis: as nove abas, na ordem (a última, Acesso ao Portal, só para a diretoria)');
  c.igual(await p.$$eval('main#tela .dx-abas a[aria-current="page"]', (l) => l.map((a) => a.textContent.trim())), ['Permissões'], '#perfis: a aba Permissões fica marcada');
  c.igual((await texto(n, '.perfis-legenda')).replace(/\s+/g, ' '), 'Total cria, edita e exclui Editar altera sem excluir Ver somente leitura Próprios só o que é seu ou da sua empresa', '#perfis: legenda dos níveis, como na página 25');
  c.igual(await p.$$eval('.perfis-mapa thead th', (l) => l.map((th) => th.textContent.trim())), ['Módulo', 'Diretor', 'Coord. técnico', 'Coord. adm.', 'Financeiro', 'Advogado(a)', 'Comercial', 'Parceira'], '#perfis: colunas da matriz, como na página 25');
  const mapa = await linhas(n, '.perfis-mapa');
  c.igual(mapa.map((l) => l.celulas[0]), Object.values(R.MODULOS), '#perfis: os nove módulos, na ordem da página 25');
  const esperado = Object.keys(R.MODULOS).map((mod) => [R.MODULOS[mod], ...R.ORDEM.map((perfil) => ROTULO_NIVEL[R.nivel(perfil, mod)])]);
  c.igual(mapa.map((l) => l.celulas), esperado, '#perfis: cada célula é o nível que o servidor aplica (regras.MAPA)');
  c.igual([mapa[0].celulas[5], mapa[3].celulas[2], mapa[4].celulas[7], mapa[8].celulas[1]], ['Próprios', 'Editar', 'Próprios', 'Total'], '#perfis: células conferidas com a página 25');
  const termos = await cartao(n, 'Termos de conformidade'), auditoria = await cartao(n, 'Auditoria');
  c.ok(termos.includes('Aceite das parceiras no primeiro acesso e a cada indicação: anuência do cliente, proibição de prometer resultado e de obter vantagem sobre honorários.')
    && termos.includes('Registro com usuário, data, hora e IP. Termo vencido bloqueia novas indicações.'), '#perfis: cartão "Termos de conformidade" com o texto da página 25');
  c.ok(auditoria.includes('Toda ação de pessoas e IAs fica no log: quem, quando, o que mudou. Nenhum registro pode ser apagado.')
    && auditoria.includes('Assistentes e estagiários atuam com aprovação do advogado.'), '#perfis: cartão "Auditoria" com o texto da página 25');
  const parceiras = [...m.f.empresas.values()].filter((e) => e.COMPANY_TYPE === IDS.tipoEmpresaParceira).length;
  c.ok(termos.includes(`${parceiras} parceiras ·`) && /\d+ em dia/.test(termos), `#perfis: o cartão dos termos resume as ${parceiras} parceiras do exemplo`);
  const total = m.db.get('SELECT COUNT(*) AS n FROM auditoria').n;
  // "a última agora": logo depois da meia-noite o exemplo espreme o dia em poucos segundos e o último registro tem menos de um minuto.
  c.ok(new RegExp(`${total.toLocaleString('pt-BR')} ações registradas · a última (há \\d|agora)`).test(auditoria), `#perfis: o cartão da auditoria conta os ${total} registros do exemplo`);
  c.ok(await semTransbordo(n), '#perfis: nada transborda na largura 1500');
  await imagem(n, 'perfis-permissoes-1500.png');

  // os dois links dos cartões
  await eRefaz(n, () => p.locator('main#tela a', { hasText: 'Ver termos' }).click());
  c.ok((await endereco(n)) === '#perfis/termos' && (await titulo(n)) === 'Termos de conformidade', '#perfis: "Ver termos" abre a aba Termos');
  await n.ir('#perfis');
  await eRefaz(n, () => p.locator('main#tela a', { hasText: 'Ver auditoria' }).click());
  c.ok((await endereco(n)) === '#perfis/auditoria' && (await titulo(n)) === 'Auditoria', '#perfis: "Ver auditoria" abre a aba Auditoria');

  // cada aba pelo clique, na largura de 820 px de área (janela de 1070) e na de 1500
  for (const largura of [1070, 1500]) {
    await n.largura(largura);
    for (const [id, rotulo, h1] of ABAS) {
      await eRefaz(n, () => p.locator('main#tela .dx-abas a', { hasText: rotulo }).click());
      const destino = id === 'permissoes' ? '#perfis' : `#perfis/${id}`;
      c.ok((await endereco(n)) === destino && (await titulo(n)) === h1, `#perfis (${largura}): a aba "${rotulo}" abre ${destino} — "${h1}"`);
      // (o rótulo, sem o selo: a aba do Portal mostra quantos pediram nova senha)
      c.igual(await p.$$eval('main#tela .dx-abas a[aria-current="page"]', (l) => l.map((a) => a.querySelector('span').textContent.trim())), [rotulo], `#perfis (${largura}): a aba "${rotulo}" fica marcada`);
      c.ok(await semTransbordo(n), `#perfis/${id} (${largura}): nada transborda`);
      c.ok(!(await vazou(n)), `#perfis/${id} (${largura}): nenhum "undefined", "NaN" ou "null" na tela`);
      if (largura === 1070) await imagem(n, `perfis-${id}-1070.png`);
    }
  }
}

// ───────────── Colaboradores ─────────────
async function colaboradores(n) {
  const p = n.pagina, m = n.exemplo;
  await n.ir('#perfis/colaboradores');
  const comAcesso = m.db.get("SELECT COUNT(*) AS n FROM colaboradores WHERE ativo = 1").n;
  c.igual(await kpis(n), { 'Com acesso ao CRM': String(comAcesso), 'Na diretoria': '1', Bloqueados: '0', 'Sem perfil': '2' }, '#perfis/colaboradores: indicadores do exemplo');
  let com = await linhas(n, 'Quem tem acesso'), sem = await linhas(n, 'Usuários do Bitrix24 sem perfil');
  c.igual(com.length, comAcesso, '#perfis/colaboradores: "Quem tem acesso" lista quem tem perfil');
  const eu = com.find((l) => l.celulas[0].startsWith('Diretoria'));
  c.ok(eu && eu.celulas[0].includes('você') && eu.acoes.every((a) => a.startsWith('perfis.atua:')) && eu.celulas[4].includes('Outra pessoa da diretoria é quem muda o seu acesso.'), '#perfis/colaboradores: a própria linha diz "você" e só tem a marca de advogado(a) (ninguém muda o próprio acesso)');
  c.ok(com.filter((l) => l !== eu).every((l) => l.acoes.some((a) => a.startsWith('perfis.trocar:')) && l.acoes.some((a) => a.startsWith('perfis.bloquear:'))), '#perfis/colaboradores: os demais têm "Trocar perfil" e "Bloquear"');
  c.igual(sem.map((l) => primeira(l.celulas[0])), ['Marina Duarte', 'Paulo Teixeira'], '#perfis/colaboradores: os usuários do Bitrix24 sem perfil, com "Dar perfil"');
  c.ok(sem.every((l) => l.acoes.some((a) => a.startsWith('perfis.dar:')) && l.acoes.some((a) => a.startsWith('perfis.bloquear:'))),
    '#perfis/colaboradores: para a diretoria, quem não tem perfil tem "Dar perfil" e "Bloquear" (o administrador do Bitrix24 sem perfil entra como diretoria)');
  await imagem(n, 'perfis-colaboradores-1500.png');

  // dar perfil: cancelar não grava; dar grava, audita e a pessoa sobe para "Quem tem acesso"
  let antes = retrato(m);
  await p.click('[data-a="perfis.dar"][data-id="921"]');
  c.ok((await noModal(n)).includes('Dar perfil · Marina Duarte'), '#perfis/colaboradores: "Dar perfil" abre a pergunta com o nome da pessoa');
  c.igual(await p.$$eval('.dx-modal select[name="perfil"] option', (l) => l.map((o) => o.value).filter(Boolean)), R.INTERNOS, '#perfis/colaboradores: os seis perfis internos para escolher');
  await nao(n);
  c.ok(await semModal(n) && retrato(m) === antes, '#perfis/colaboradores: cancelar "Dar perfil" não grava nada');
  await p.click('[data-a="perfis.dar"][data-id="921"]');
  await p.locator('.dx-modal select[name="perfil"]').selectOption('advogado');
  await eRefaz(n, () => enviar(n));
  c.ok(await avisou(n, 'Marina Duarte agora entra no CRM como Advogado(a).'), '#perfis/colaboradores: aviso de perfil dado');
  let linha = m.db.get("SELECT nome, perfil, ativo FROM colaboradores WHERE bitrix_id = '921'");
  c.igual(linha, { nome: 'Marina Duarte', perfil: 'advogado', ativo: 1 }, '#perfis/colaboradores: a linha gravada no banco do exemplo, com o nome do Bitrix24');
  let a = ultimaAuditoria(m);
  // Na auditoria fica a pessoa de verdade da sessão (aqui, a identidade de desenvolvimento), com a persona em "vendoComo".
  c.ok(a.acao === 'perfis.conceder' && a.alvo === 'colaborador:921' && a.quem_id === '1' && a.detalhe.vendoComo && a.detalhe.vendoComo.persona === '901' && a.detalhe.para === 'advogado',
    `#perfis/colaboradores: "perfis.conceder" na auditoria, em nome de quem está na sessão, vendo como a Diretoria (veio ${JSON.stringify(a)})`);
  com = await linhas(n, 'Quem tem acesso');
  c.ok(com.some((l) => l.celulas[0].startsWith('Marina Duarte') && l.celulas[1] === 'Advogado(a)'), '#perfis/colaboradores: Marina passa a "Quem tem acesso", como Advogado(a)');
  c.igual((await kpis(n))['Sem perfil'], '1', '#perfis/colaboradores: "Sem perfil" cai para 1');

  // trocar perfil: vem com o perfil atual escolhido
  await p.click('[data-a="perfis.trocar"][data-id="921"]');
  c.igual(await p.locator('.dx-modal select[name="perfil"]').inputValue(), 'advogado', '#perfis/colaboradores: "Trocar perfil" vem com o perfil atual');
  await p.locator('.dx-modal select[name="perfil"]').selectOption('comercial');
  await eRefaz(n, () => enviar(n));
  c.ok(await avisou(n, 'Marina Duarte: perfil Comercial pós-venda.'), '#perfis/colaboradores: aviso de perfil trocado');
  a = ultimaAuditoria(m);
  c.ok(m.db.get("SELECT perfil FROM colaboradores WHERE bitrix_id = '921'").perfil === 'comercial' && a.acao === 'perfis.trocar' && a.detalhe.de === 'advogado' && a.detalhe.para === 'comercial', '#perfis/colaboradores: troca gravada e auditada de/para');

  // também atua como advogado(a): marca e desmarca, sem mexer no perfil
  await p.click('[data-a="perfis.atua"][data-id="902"]');
  c.ok((await noModal(n)).includes('O perfil (Coordenador técnico) e as permissões não mudam.'), '#perfis/colaboradores: a marca de advogado(a) diz que o perfil não muda');
  await eRefaz(n, () => sim(n));
  c.ok(m.db.get("SELECT atua_advogado AS n FROM colaboradores WHERE bitrix_id = '902'").n === 1, '#perfis/colaboradores: marca gravada');
  c.ok((await linhas(n, 'Quem tem acesso')).some((l) => l.celulas[1].includes('também atua como advogado(a)')), '#perfis/colaboradores: a linha mostra a marca');
  await p.click('[data-a="perfis.atua"][data-id="902"]');
  await eRefaz(n, () => sim(n));
  c.ok(m.db.get("SELECT atua_advogado AS n FROM colaboradores WHERE bitrix_id = '902'").n === 0, '#perfis/colaboradores: marca retirada');
  // quem tem prazos e casos: a confirmação diz quantos e onde transferir
  await p.click('[data-a="perfis.bloquear"][data-id="905"]');
  c.ok(/tem \d+ prazos em curso(,| e) \d+ casos abertos.*Redistribuir/s.test(await noModal(n)), `#perfis/colaboradores: o bloqueio avisa dos prazos e casos (veio ${await noModal(n)})`);
  await nao(n);
  await p.click('[data-a="perfis.trocar"][data-id="905"]');
  c.ok(/prazos em curso/.test(await noModal(n)), '#perfis/colaboradores: trocar o perfil também avisa');
  await nao(n);
  await semModal(n);

  // bloquear: cancelar não grava; confirmar bloqueia; desbloquear devolve
  antes = retrato(m);
  await p.click('[data-a="perfis.bloquear"][data-id="921"]');
  c.ok((await noModal(n)).includes('Bloquear o acesso de Marina Duarte?'), '#perfis/colaboradores: "Bloquear" pergunta antes');
  await nao(n);
  c.ok(await semModal(n) && retrato(m) === antes, '#perfis/colaboradores: cancelar o bloqueio não grava nada');
  await p.click('[data-a="perfis.bloquear"][data-id="921"]');
  await eRefaz(n, () => sim(n));
  c.ok(await avisou(n, 'Marina Duarte não entra mais no CRM.'), '#perfis/colaboradores: aviso de bloqueio');
  c.ok(m.db.get("SELECT ativo FROM colaboradores WHERE bitrix_id = '921'").ativo === 0 && ultimaAuditoria(m).acao === 'perfis.bloquear', '#perfis/colaboradores: bloqueio gravado e auditado');
  c.igual((await kpis(n)).Bloqueados, '1', '#perfis/colaboradores: indicador de bloqueados');
  linha = (await linhas(n, 'Quem tem acesso')).find((l) => l.celulas[0].startsWith('Marina Duarte'));
  c.ok(linha && linha.celulas[2].includes('Bloqueado') && linha.acoes.includes('perfis.desbloquear:921'), '#perfis/colaboradores: a linha diz "Bloqueado" e oferece "Desbloquear"');
  await p.click('[data-a="perfis.desbloquear"][data-id="921"]');
  c.ok((await noModal(n)).includes('volta a entrar no CRM com o perfil Comercial pós-venda'), '#perfis/colaboradores: "Desbloquear" diz com que perfil a pessoa volta');
  await eRefaz(n, () => sim(n));
  c.ok(await avisou(n, 'Marina Duarte voltou a entrar no CRM.'), '#perfis/colaboradores: aviso de desbloqueio');
  c.ok(m.db.get("SELECT ativo FROM colaboradores WHERE bitrix_id = '921'").ativo === 1 && ultimaAuditoria(m).acao === 'perfis.desbloquear', '#perfis/colaboradores: desbloqueio gravado e auditado');

  // bloquear quem não tem perfil (se for administrador do Bitrix24, entra como diretoria): a linha nasce bloqueada, sem perfil;
  // desbloquear devolve a pessoa à lista de quem não tem perfil
  await p.click('[data-a="perfis.bloquear"][data-id="922"]');
  c.ok((await noModal(n)).includes('Bloquear o acesso de Paulo Teixeira? Sem perfil, a pessoa só entra no CRM se for administradora do Bitrix24, e aí entra como diretoria.'),
    '#perfis/colaboradores: bloquear quem não tem perfil explica que o administrador do Bitrix24 entra como diretoria');
  await eRefaz(n, () => sim(n));
  c.ok(await avisou(n, 'Paulo Teixeira não entra mais no CRM.'), '#perfis/colaboradores: aviso de bloqueio de quem não tinha perfil');
  c.igual(m.db.get("SELECT nome, perfil, ativo FROM colaboradores WHERE bitrix_id = '922'"), { nome: 'Paulo Teixeira', perfil: '', ativo: 0 }, '#perfis/colaboradores: a linha nasce bloqueada, sem perfil, com o nome do Bitrix24');
  a = ultimaAuditoria(m);
  c.ok(a.acao === 'perfis.bloquear' && a.alvo === 'colaborador:922' && a.detalhe.perfil === null && a.detalhe.nome === 'Paulo Teixeira', `#perfis/colaboradores: bloqueio de quem não tinha perfil auditado (veio ${JSON.stringify(a)})`);
  let k = await kpis(n);
  c.ok(k.Bloqueados === '1' && k['Sem perfil'] === '0', `#perfis/colaboradores: Paulo sai de "Sem perfil" e entra em "Bloqueados" (veio ${JSON.stringify(k)})`);
  linha = (await linhas(n, 'Quem tem acesso')).find((l) => l.celulas[0].startsWith('Paulo Teixeira'));
  c.ok(linha && linha.celulas[1] === 'sem perfil' && linha.celulas[2].includes('Bloqueado') && linha.acoes.includes('perfis.dar:922') && linha.acoes.includes('perfis.desbloquear:922'),
    '#perfis/colaboradores: Paulo aparece "Bloqueado", "sem perfil", com "Dar perfil" e "Desbloquear"');
  await p.click('[data-a="perfis.desbloquear"][data-id="922"]');
  c.ok((await noModal(n)).includes('A pessoa volta para a lista de quem não tem perfil'), '#perfis/colaboradores: desbloquear quem não tem perfil diz que a pessoa volta para "sem perfil"');
  await eRefaz(n, () => sim(n));
  c.ok(await avisou(n, 'Paulo Teixeira voltou para a lista de quem não tem perfil.'), '#perfis/colaboradores: aviso de desbloqueio de quem não tem perfil');
  sem = await linhas(n, 'Usuários do Bitrix24 sem perfil');
  c.ok(sem.some((l) => primeira(l.celulas[0]) === 'Paulo Teixeira') && m.db.get("SELECT ativo FROM colaboradores WHERE bitrix_id = '922'").ativo === 1 && ultimaAuditoria(m).acao === 'perfis.desbloquear',
    '#perfis/colaboradores: Paulo volta para "Usuários do Bitrix24 sem perfil", desbloqueio gravado e auditado');
  k = await kpis(n);
  c.ok(k.Bloqueados === '0' && k['Sem perfil'] === '1', `#perfis/colaboradores: os indicadores voltam (veio ${JSON.stringify(k)})`);

  // sempre resta um diretor ativo: Paulo vira diretoria; outra pessoa bloqueia a Diretoria enquanto a tela está aberta;
  // bloquear ou rebaixar o Paulo agora é recusado, e nada é gravado
  await p.click('[data-a="perfis.dar"][data-id="922"]');
  await p.locator('.dx-modal select[name="perfil"]').selectOption('diretor');
  await eRefaz(n, () => enviar(n));
  c.igual((await kpis(n))['Na diretoria'], '2', '#perfis/colaboradores: Paulo entra para a diretoria');
  m.db.run("UPDATE colaboradores SET ativo = 0 WHERE bitrix_id = '901'");
  antes = retrato(m);
  await p.click('[data-a="perfis.bloquear"][data-id="922"]');
  await sim(n);
  c.ok(await avisouErro(n, 'Tem de restar ao menos uma pessoa ativa na diretoria'), '#perfis/colaboradores: bloquear o último diretor ativo é recusado, com o motivo');
  await p.click('[data-a="perfis.trocar"][data-id="922"]');
  await p.locator('.dx-modal select[name="perfil"]').selectOption('advogado');
  await enviar(n);
  c.ok(await erroNoModal(n, 'Tem de restar ao menos uma pessoa ativa na diretoria'), '#perfis/colaboradores: rebaixar o último diretor ativo é recusado dentro da pergunta');
  await nao(n);
  c.ok(await semModal(n) && retrato(m) === antes, '#perfis/colaboradores: as duas recusas não gravaram nada');
  m.db.run("UPDATE colaboradores SET ativo = 1 WHERE bitrix_id = '901'");
}

// ───────────── Termos de conformidade ─────────────
async function termos(n) {
  const p = n.pagina, m = n.exemplo, hoje = hojeBR();
  await n.ir('#perfis/termos');
  const k = await kpis(n), parceiras = [...m.f.empresas.values()].filter((e) => e.COMPANY_TYPE === IDS.tipoEmpresaParceira).length;
  c.igual(Object.keys(k), ['Em dia', 'Vencendo em 30 dias', 'Vencidos', 'Nunca aceitaram'], '#perfis/termos: indicadores por situação');
  c.igual(Object.values(k).reduce((s, v) => s + Number(v), 0), parceiras, '#perfis/termos: os indicadores somam as parceiras do exemplo');
  c.ok((await texto(n, 'main#tela')).includes('O aceite é feito pela parceira, no Portal do Parceiro, que guarda o registro de cada aceite com usuário, data, hora e IP.'),
    '#perfis/termos: a tela diz que o aceite é da parceira, no Portal, e onde fica o registro com usuário, data, hora e IP (página 25)');
  let l = await linhas(n, 'Parceiras');
  c.igual(l.length, parceiras, '#perfis/termos: uma linha por parceira');
  const ordem = { Vencido: 0, Vencendo: 1, 'Nunca aceito': 2, 'Em dia': 3 };
  const situacoes = l.map((x) => x.celulas[3]);
  c.ok(situacoes.every((s, i) => s in ordem && (!i || ordem[situacoes[i - 1]] <= ordem[s])), `#perfis/termos: do que pede providência para o que está em dia (veio ${situacoes.join(', ')})`);
  c.ok(l.every((x) => x.acoes.length === 1 && x.acoes[0].startsWith('perfis.vencimento:')), '#perfis/termos: cada parceira tem "Definir vencimento"');
  await imagem(n, 'perfis-termos-1500.png');

  // a que nunca aceitou: a data fica no campo da empresa e a situação continua "nunca aceito"
  const nunca = l.find((x) => x.celulas[3] === 'Nunca aceito'), idNunca = nunca.acoes[0].split(':')[1], nomeNunca = primeira(nunca.celulas[0]);
  const ate = R.somaDias(hoje, 365), antes = retrato(m);
  await p.click(`[data-a="perfis.vencimento"][data-id="${idNunca}"]`);
  c.ok((await noModal(n)).includes(`Vencimento dos termos · ${nomeNunca}`) && (await noModal(n)).includes('ainda não tem aceite registrado'), '#perfis/termos: a pergunta diz que essa parceira ainda não aceitou');
  await nao(n);
  c.ok(await semModal(n) && retrato(m) === antes, '#perfis/termos: cancelar não grava nada');
  await p.click(`[data-a="perfis.vencimento"][data-id="${idNunca}"]`);
  await p.locator('.dx-modal input[name="vencimento"]').fill(ate);
  await eRefaz(n, () => enviar(n));
  c.ok(await avisou(n, `${nomeNunca}: termos vencem em`), '#perfis/termos: aviso do vencimento definido');
  c.igual((await m.bx.empresa(Number(idNunca))).termosVenc, ate, '#perfis/termos: "Termos vencem em" gravado na empresa, no Bitrix24 do exemplo');
  let a = ultimaAuditoria(m);
  c.ok(a.acao === 'termos.vencimento' && a.alvo === `empresa:${idNunca}` && a.detalhe.para === ate, '#perfis/termos: "termos.vencimento" na auditoria, com a data');
  l = await linhas(n, 'Parceiras');
  const depois = l.find((x) => x.acoes[0] === `perfis.vencimento:${idNunca}`);
  c.ok(depois.celulas[3] === 'Nunca aceito' && depois.celulas[2].includes('vence em 365 dias'), '#perfis/termos: com a data definida e sem aceite, a parceira continua "Nunca aceito"');

  // a vencida: data antes do aceite é recusada dentro da pergunta; uma data válida põe o termo em dia
  const vencida = l.find((x) => x.celulas[3] === 'Vencido'), idVencida = vencida.acoes[0].split(':')[1];
  const antesDoAceite = retrato(m), vencidos = Number((await kpis(n)).Vencidos);
  await p.click(`[data-a="perfis.vencimento"][data-id="${idVencida}"]`);
  c.ok((await noModal(n)).includes('Aceite registrado em'), '#perfis/termos: a pergunta mostra quando a parceira aceitou');
  await p.locator('.dx-modal input[name="vencimento"]').fill('2020-01-31');
  await enviar(n);
  c.ok(await erroNoModal(n, 'não pode ser antes do aceite'), '#perfis/termos: vencimento antes do aceite é recusado, com o motivo');
  await nao(n);
  c.ok(await semModal(n) && retrato(m) === antesDoAceite, '#perfis/termos: a recusa não gravou nada');
  await p.click(`[data-a="perfis.vencimento"][data-id="${idVencida}"]`);
  await p.locator('.dx-modal input[name="vencimento"]').fill(R.somaDias(hoje, 400));
  await eRefaz(n, () => enviar(n));
  c.ok(await avisou(n, 'termos vencem em'), '#perfis/termos: aviso do novo vencimento');
  l = await linhas(n, 'Parceiras');
  c.igual(l.find((x) => x.acoes[0] === `perfis.vencimento:${idVencida}`).celulas[3], 'Em dia', '#perfis/termos: com o novo vencimento, o termo fica em dia');
  c.igual(Number((await kpis(n)).Vencidos), vencidos - 1, '#perfis/termos: o indicador de vencidos cai');
}

// ───────────── Parâmetros e automações ─────────────
async function parametros(n) {
  const p = n.pagina, m = n.exemplo, ctx = { db: m.db };
  await n.ir('#perfis/parametros');
  const pagina = await texto(n, 'main#tela');
  c.igual(await p.$$eval('main#tela section.dx-cartao h2', (l) => l.map((h) => h.textContent.trim())), ['Prazos e andamento', 'Faturas e cobrança', 'Honorários, impostos e repasses', 'Automações', 'Cópia de segurança'], '#perfis/parametros: os grupos de parâmetros e as automações');
  const numericos = Object.entries(D.PARAMS).filter(([, d]) => d.tipo !== 'sim_nao');
  c.ok(numericos.every(([, d]) => pagina.includes(d.rotulo)), '#perfis/parametros: cada parâmetro do escritório aparece com o rótulo dele');
  const semValor = numericos.filter(([k]) => D.param(ctx, k) === null).length;
  c.igual(await quantos(n, 'main#tela tbody .dx-chip:text-is("não definido")'), semValor, '#perfis/parametros: os parâmetros sem valor aparecem como "não definido"');
  c.igual(await quantos(n, '[data-a="perfis.parametro"]'), numericos.length, '#perfis/parametros: cada parâmetro tem "Alterar"');
  await imagem(n, 'perfis-parametros-1500.png');

  const linhaDe = async (rotulo) => (await n.pagina.$$eval('main#tela tbody tr', (trs, r) => trs.map((tr) => Array.from(tr.cells).map((td) => td.innerText.trim())).find((cs) => cs[0].startsWith(r)), rotulo)) || [];
  const multa = D.PARAMS.multa_pct.rotulo;
  // definir, conferir no banco e na auditoria; em branco volta a "não definido"
  await p.click('[data-a="perfis.parametro"][data-chave="multa_pct"]');
  c.ok((await noModal(n)).includes(multa), '#perfis/parametros: "Alterar" abre a pergunta do parâmetro');
  await p.locator('.dx-modal input[name="valor"]').fill('2');
  await eRefaz(n, () => enviar(n));
  c.ok(await avisou(n, 'Parâmetro salvo.'), '#perfis/parametros: aviso de parâmetro salvo');
  c.igual(D.param(ctx, 'multa_pct'), 2, '#perfis/parametros: a multa gravada no banco do exemplo');
  let a = ultimaAuditoria(m);
  c.ok(a.acao === 'parametros.definir' && a.alvo === 'parametro:multa_pct' && a.detalhe.para === 2, '#perfis/parametros: "parametros.definir" na auditoria');
  let l = await linhaDe(multa);
  c.ok(l[1] && l[1].includes('2%') && l[1].includes('definido pelo escritório'), `#perfis/parametros: a linha mostra 2% definido pelo escritório (veio ${l[1]})`);
  await p.click('[data-a="perfis.parametro"][data-chave="multa_pct"]');
  await p.locator('.dx-modal input[name="valor"]').fill('');
  await eRefaz(n, () => enviar(n));
  c.ok(await avisou(n, 'O parâmetro ficou não definido.'), '#perfis/parametros: em branco, o parâmetro fica não definido');
  l = await linhaDe(multa);
  c.ok(D.param(ctx, 'multa_pct') === null && l[1] === 'não definido', '#perfis/parametros: de volta a "não definido", no banco e na tela');

  // valor que não serve (dias com fração; percentual acima de 100) não é gravado
  let antes = retrato(m);
  await p.click('[data-a="perfis.parametro"][data-chave="parado_dias"]');
  await p.locator('.dx-modal input[name="valor"]').fill('1.5');
  await enviar(n);
  c.ok(await esperar(n, () => { const e = Array.from(document.querySelectorAll('.dx-modal .dx-erro')); return e.some((x) => !x.hidden && x.textContent.trim()); }), '#perfis/parametros: dias com fração são recusados, com o motivo na pergunta');
  await nao(n);
  await p.click('[data-a="perfis.parametro"][data-chave="aliquota_pct"]');
  await p.locator('.dx-modal input[name="valor"]').fill('150');
  await enviar(n);
  c.ok(await esperar(n, () => { const e = Array.from(document.querySelectorAll('.dx-modal .dx-erro')); return e.some((x) => !x.hidden && x.textContent.trim()); }), '#perfis/parametros: percentual acima de 100 é recusado, com o motivo na pergunta');
  await nao(n);
  c.ok(await semModal(n) && retrato(m) === antes, '#perfis/parametros: os valores recusados não gravaram nada');
  await p.click('[data-a="perfis.parametro"][data-chave="parado_dias"]');
  await p.locator('.dx-modal input[name="valor"]').fill('45');
  await eRefaz(n, () => enviar(n));
  l = await linhaDe(D.PARAMS.parado_dias.rotulo);
  c.ok(D.param(ctx, 'parado_dias') === 45 && l[1].includes('45 dias'), '#perfis/parametros: um inteiro válido é gravado e aparece na linha');

  // automações: no exemplo vêm ligadas; cada uma diz o que grava no Bitrix24 e no CRM
  const autos = await p.$$eval('.perfis-auto', (l) => l.map((x) => ({ chave: x.querySelector('input').dataset.chave, ligada: x.querySelector('input').checked, texto: x.innerText })));
  c.igual(autos.map((x) => [x.chave, x.ligada]), [['auto_distribuir', true], ['auto_andamento', true], ['auto_faturas_etapa', true], ['auto_followups', true]], '#perfis/parametros: as quatro automações, ligadas no exemplo');
  c.ok(autos.every((x) => x.texto.includes('O que grava sozinha no Bitrix24:') && x.texto.includes('No CRM:')), '#perfis/parametros: cada automação diz o que grava no Bitrix24 e no CRM');
  const diasDoPrazo = `“${D.PARAMS.dias_andamento.rotulo}”`;
  c.ok(autos[0].texto.includes('"Com o advogado · conferência"') && autos[1].texto.includes('"Dar andamento"') && autos[1].texto.includes('"Prazo criado"')
    && autos[1].texto.includes(`“${D.PARAMS.parado_dias.rotulo}”`) && autos[1].texto.includes(diasDoPrazo)
    && autos[2].texto.includes('Nenhum outro campo é alterado') && autos[3].texto.includes('Agenda de follow-up'), '#perfis/parametros: o que cada automação grava, dito com todas as letras');
  c.ok(!new RegExp(Object.keys(D.PARAMS).join('|')).test(await texto(n, 'main#tela')), '#perfis/parametros: a tela fala pelo nome do parâmetro, nunca pela chave interna');
  // no exemplo os dias do prazo "Dar andamento" não estão definidos: a automação ligada avisa que não cria nada enquanto faltar
  c.igual(await p.$$eval('.perfis-auto', (l) => l.map((x) => !!x.querySelector('.perfis-aviso'))), [false, true, false, false], '#perfis/parametros: só a automação impedida mostra aviso');
  c.ok(autos[1].texto.includes(`Falta definir acima ${diasDoPrazo}, com um número maior que zero. Sem isso, mesmo ligada, ela não cria nenhum prazo.`), '#perfis/parametros: o aviso diz qual parâmetro falta');
  await p.click('[data-a="perfis.parametro"][data-chave="dias_andamento"]');
  await p.locator('.dx-modal input[name="valor"]').fill('5');
  await eRefaz(n, () => enviar(n));
  c.ok(D.param(ctx, 'dias_andamento') === 5 && !(await quantos(n, '.perfis-auto .perfis-aviso')), '#perfis/parametros: definidos os dias do prazo, o aviso some');
  c.ok(autos[3].texto.includes('Última gravação registrada na auditoria:'), '#perfis/parametros: a última gravação da automação, lida da auditoria');
  const chave = '.perfis-auto input[data-chave="auto_faturas_etapa"]';
  antes = retrato(m);
  // o clique no desenho da chave, como a pessoa faz: o desenho deixa o clique passar para a caixa de marcar (regra da base)
  const desenho = p.locator('.perfis-auto:has(input[data-chave="auto_faturas_etapa"]) .dx-chave-t');
  await desenho.scrollIntoViewIfNeeded();
  const caixa = await desenho.boundingBox();
  await p.mouse.click(caixa.x + caixa.width / 2, caixa.y + caixa.height / 2);
  c.ok((await noModal(n)).includes('Desligar esta automação?'), '#perfis/parametros: desligar pergunta antes (o clique no desenho da chave chega à caixa de marcar)');
  await nao(n);
  c.ok(await semModal(n) && await p.locator(chave).isChecked() && retrato(m) === antes, '#perfis/parametros: cancelar deixa a chave ligada e não grava nada');
  await p.click(chave);
  await eRefaz(n, () => sim(n));
  c.ok(await avisou(n, 'Automação desligada.'), '#perfis/parametros: aviso de automação desligada');
  c.ok(D.param(ctx, 'auto_faturas_etapa') === false && !(await p.locator(chave).isChecked()) && (await texto(n, '.perfis-auto:nth-child(3) h3')).includes('desligada'), '#perfis/parametros: desligada no banco e na tela');
  await p.click(chave);
  const pergunta = await noModal(n);
  c.ok(pergunta.includes('Ligar esta automação? No Bitrix24: Em cada fatura aberta do funil Faturas muda só a etapa'), '#perfis/parametros: ligar repete o que a automação vai gravar');
  await eRefaz(n, () => sim(n));
  c.ok(await avisou(n, 'Automação ligada.') && D.param(ctx, 'auto_faturas_etapa') === true, '#perfis/parametros: ligada de novo, no banco');
  a = ultimaAuditoria(m);
  c.ok(a.acao === 'parametros.definir' && a.alvo === 'parametro:auto_faturas_etapa' && a.detalhe.de === false && a.detalhe.para === true, '#perfis/parametros: ligar e desligar ficam na auditoria');
}

// ───────────── Auditoria ─────────────
async function auditoria(n) {
  const p = n.pagina, m = n.exemplo, hoje = hojeBR();
  await n.ir('#perfis/auditoria');
  const total = m.db.get('SELECT COUNT(*) AS n FROM auditoria').n, paginas = Math.ceil(total / 50);
  let l = await linhas(n, 'Registros');
  c.igual(l.length, 50, '#perfis/auditoria: 50 registros por página');
  let pe = await texto(n, 'main#tela .dx-cartao-pe');
  c.ok(pe.includes(`1 a 50 de ${total.toLocaleString('pt-BR')} registros · página 1 de ${paginas}`), `#perfis/auditoria: rodapé com a contagem (veio ${pe})`);
  c.ok(l[0].celulas[1].startsWith('Desenvolvimento') && l[0].celulas[2].startsWith('Parâmetros · definir'), `#perfis/auditoria: o mais recente primeiro (o que a sessão acabou de fazer; veio ${l[0].celulas.join(' | ')})`);
  c.ok(/vendo como Diretoria$/.test(l[0].celulas[1]), `#perfis/auditoria: o registro feito no exemplo diz como quem a pessoa estava vendo, sem repetir o nome do perfil (veio ${l[0].celulas[1]})`);
  await imagem(n, 'perfis-auditoria-1500.png');

  // detalhe do registro
  await p.locator('main#tela tbody tr[data-a="perfis.registro"]').first().click();
  const detalhe = await noModal(n), id = m.db.get('SELECT MAX(id) AS id FROM auditoria').id;
  c.ok(detalhe.includes(`Registro nº ${id}`) && detalhe.includes('Quando') && detalhe.includes('Ação') && detalhe.includes('parametros.definir') && /\bde\b/.test(detalhe) && detalhe.includes('para'), '#perfis/auditoria: clicar na linha abre o registro inteiro, com o de/para');
  await p.locator('.dx-modal .dx-modal-x').click();
  c.ok(await semModal(n), '#perfis/auditoria: o detalhe fecha');

  // páginas
  await eRefaz(n, () => p.locator('main#tela a', { hasText: 'Mais antigos' }).click());
  pe = await texto(n, 'main#tela .dx-cartao-pe');
  c.ok((await endereco(n)).includes('pagina=2') && pe.includes(`51 a 100 de ${total.toLocaleString('pt-BR')}`), '#perfis/auditoria: "Mais antigos" vai para a página 2');
  await eRefaz(n, () => p.locator('main#tela a', { hasText: 'Mais recentes' }).click());
  c.ok(!(await endereco(n)).includes('pagina=') && (await texto(n, 'main#tela .dx-cartao-pe')).includes('página 1 de'), '#perfis/auditoria: "Mais recentes" volta à página 1');
  c.ok(await p.locator('main#tela button', { hasText: 'Mais recentes' }).isDisabled(), '#perfis/auditoria: na página 1, "Mais recentes" fica desligado');

  // filtro por pessoa (a Automação), por ação e por período
  const form = 'form[data-f="perfis.filtrar"]';
  await p.locator(`${form} select[name="quem"]`).selectOption('0');
  await eRefaz(n, () => p.locator(`${form} button[type=submit]`).click());
  const daAutomacao = m.db.get("SELECT COUNT(*) AS n FROM auditoria WHERE quem_id = '0'").n;
  l = await linhas(n, 'Registros');
  c.ok((await endereco(n)).includes('quem=0') && l.length === Math.min(50, daAutomacao) && l.every((x) => x.celulas[1].startsWith('Automação')), `#perfis/auditoria: filtro "Pessoa: Automação" deixa só os ${daAutomacao} registros dela`);
  c.ok((await texto(n, 'main#tela .dx-cartao-pe')).includes(`no filtro (${total.toLocaleString('pt-BR')} ao todo)`), '#perfis/auditoria: o rodapé diz quantos há no filtro e ao todo');
  await eRefaz(n, () => p.locator('main#tela a', { hasText: 'Limpar filtros' }).first().click());
  c.ok((await endereco(n)) === '#perfis/auditoria' && (await linhas(n, 'Registros')).length === 50, '#perfis/auditoria: "Limpar filtros" volta a tudo');

  await p.locator(`${form} select[name="acao"]`).selectOption('perfis.conceder');
  await eRefaz(n, () => p.locator(`${form} button[type=submit]`).click());
  const concedidos = m.db.get("SELECT COUNT(*) AS n FROM auditoria WHERE acao = 'perfis.conceder'").n;
  l = await linhas(n, 'Registros');
  c.ok(l.length === concedidos && l.every((x) => x.celulas[2].startsWith('Perfis · conceder')), `#perfis/auditoria: filtro "Ação: perfis.conceder" deixa os ${concedidos} registros dela`);
  // planilha do filtro
  const arq = await n.baixar(() => p.click('[data-a="perfis.exportar"]'));
  const csv = arq.bytes.toString('utf8'), filas = csv.replace(/^﻿/, '').trim().split('\r\n');
  c.ok(arq.nome === `auditoria-${hoje}.csv` && csv.charCodeAt(0) === 0xFEFF, `#perfis/auditoria: "Exportar planilha" baixa auditoria-${hoje}.csv, com BOM para o Excel (veio ${arq.nome})`);
  c.ok(filas[0] === '"Quando (Brasília)";"Quem";"Id de quem";"Ação";"Alvo";"Detalhe"' && filas.length === concedidos + 1 && filas.slice(1).every((f) => f.includes('"perfis.conceder"')), '#perfis/auditoria: a planilha tem o cabeçalho e só as linhas do filtro');

  // período: só hoje
  await n.ir('#perfis/auditoria');
  await p.locator(`${form} input[name="de"]`).fill(hoje);
  await p.locator(`${form} input[name="ate"]`).fill(hoje);
  await eRefaz(n, () => p.locator(`${form} button[type=submit]`).click());
  const deHoje = m.db.get('SELECT COUNT(*) AS n FROM auditoria WHERE quando >= ? AND quando < ?', `${hoje}T03:00:00.000Z`, `${R.somaDias(hoje, 1)}T03:00:00.000Z`).n;
  l = await linhas(n, 'Registros');
  c.ok((await endereco(n)).includes(`de=${hoje}`) && l.length === Math.min(50, deHoje), `#perfis/auditoria: período "hoje" deixa os ${deHoje} registros do dia de Brasília`);
  // período ao contrário: o erro aparece no campo e o endereço não muda
  const antesDoErro = await endereco(n);
  await p.locator(`${form} input[name="de"]`).fill(R.somaDias(hoje, 1));
  await p.locator(`${form} button[type=submit]`).click();
  c.ok(await comTexto(n, `${form} [data-campo="ate"]`, 'A data final é antes da inicial.'), '#perfis/auditoria: período ao contrário mostra o erro no campo "Até"');
  c.igual(await endereco(n), antesDoErro, '#perfis/auditoria: com o erro, o filtro não é aplicado');
  // filtro sem resultado
  await n.ir('#perfis/auditoria?de=2001-01-01&ate=2001-01-31');
  c.ok((await texto(n, 'main#tela')).includes('Nenhum registro com este filtro.'), '#perfis/auditoria: filtro sem resultado explica');
  c.ok(await p.locator('[data-a="perfis.exportar"]').isDisabled(), '#perfis/auditoria: sem registro no filtro, "Exportar planilha" fica desligado');
  await eRefaz(n, () => p.locator('main#tela .dx-vazio a', { hasText: 'Limpar filtros' }).click());
  c.igual(await endereco(n), '#perfis/auditoria', '#perfis/auditoria: "Limpar filtros" do aviso volta a tudo');
  // filtro inválido escrito no endereço: a aba continua de pé
  await n.ir('#perfis/auditoria?de=2026-02-31');
  c.ok((await texto(n, 'main#tela')).includes('Filtro inválido') && (await texto(n, 'main#tela')).includes('De: data inválida.'), '#perfis/auditoria: data impossível no endereço vira "Filtro inválido", com o motivo');
  await eRefaz(n, () => p.locator('main#tela a', { hasText: 'Limpar filtros' }).click());
  c.igual((await linhas(n, 'Registros')).length, 50, '#perfis/auditoria: "Limpar filtros" sai do filtro inválido');
  // planilha de tudo
  const agora = m.db.get('SELECT COUNT(*) AS n FROM auditoria').n;   // a exportação de antes também ficou na auditoria
  const tudo = await n.baixar(() => p.click('[data-a="perfis.exportar"]'));
  c.igual(tudo.bytes.toString('utf8').trim().split('\r\n').length, agora + 1, '#perfis/auditoria: sem filtro, a planilha leva todos os registros');
}

// ───────────── Estrutura no Bitrix24 ─────────────
async function estrutura(n) {
  const m = n.exemplo;
  await n.ir('#perfis/estrutura');
  let k = await kpis(n);
  c.ok(k['Itens esperados'] === k.Conferem && k['Pendências'] === '0', `#perfis/estrutura: no exemplo, tudo confere (veio ${JSON.stringify(k)})`);
  const funis = await linhas(n, 'Funis e etapas'), campos = await linhas(n, 'Campos personalizados'), pastas = await linhas(n, 'Pastas do Drive');
  c.igual(funis.map((l) => primeira(l.celulas[0])), Estrutura.FUNIS.map((f) => f.nome), '#perfis/estrutura: os sete funis esperados');
  c.ok(funis.every((l, i) => l.celulas[1] === `${Estrutura.FUNIS[i].etapas.length} de ${Estrutura.FUNIS[i].etapas.length}` && l.celulas[2] === 'confere'), '#perfis/estrutura: cada funil com todas as etapas conferindo');
  c.igual(campos.map((l) => [l.celulas[0], l.celulas[2]]), [['Negócio', 'confere'], ['Empresa', 'confere'], ['Contato', 'confere']], '#perfis/estrutura: campos de negócio, empresa e contato');
  c.igual(pastas.map((l) => primeira(l.celulas[0])), Estrutura.PASTAS, '#perfis/estrutura: as pastas do Drive que o CRM usa');
  c.ok((await texto(n, 'main#tela')).includes('Conferência só de leitura: nada é criado nem alterado no Bitrix24 por aqui.'), '#perfis/estrutura: a tela diz que só confere');
  await imagem(n, 'perfis-estrutura-1500.png');
  // pasta apagada e pasta fora do lugar aparecem como pendência
  const modelos = m.f.pastas.get(IDS.drive['Modelos de peça']), juris = m.f.pastas.get(IDS.drive['Jurisprudências']), pai = juris.PARENT_ID;
  m.f.pastas.delete(IDS.drive['Modelos de peça']);
  juris.PARENT_ID = String(IDS.drive.Clientes);
  await n.ir('#perfis/estrutura');
  k = await kpis(n);
  const outras = await linhas(n, 'Pastas do Drive'), de = (nome) => outras.find((l) => primeira(l.celulas[0]) === nome);
  c.igual(k['Pendências'], '2', '#perfis/estrutura: duas pendências');
  c.ok(de('Modelos de peça').celulas[1] === 'não encontrada' && de('Modelos de peça').celulas[2].includes('não existe (ou está na lixeira)'), '#perfis/estrutura: pasta apagada aparece como "não encontrada"');
  c.ok(de('Jurisprudências').celulas[1] === 'fora do lugar' && de('Jurisprudências').celulas[2].includes('deveria estar dentro de "Acervo"'), '#perfis/estrutura: pasta movida aparece como "fora do lugar", dizendo onde deveria estar');
  m.f.pastas.set(IDS.drive['Modelos de peça'], modelos);
  juris.PARENT_ID = pai;
}

// ───────────── CNPJ e CEP (BrasilAPI simulada) ─────────────
const RECEITA = {
  cnpj: '11222333000181', razao_social: 'EMPRESA DE TESTE LTDA', nome_fantasia: 'TESTE', descricao_situacao_cadastral: 'ATIVA', data_inicio_atividade: '2015-03-02',
  cnae_fiscal_descricao: 'Serviços advocatícios', porte: 'DEMAIS', natureza_juridica: 'Sociedade Empresária Limitada', email: 'contato@teste.invalid', ddd_telefone_1: '5133334444',
  cep: '90010000', descricao_tipo_de_logradouro: 'RUA', logradouro: 'DOS ANDRADAS', numero: '100', complemento: 'SALA 2', bairro: 'CENTRO HISTÓRICO', municipio: 'PORTO ALEGRE', uf: 'RS',
  qsa: [{ nome_socio: 'SÓCIA DE TESTE', qualificacao_socio: 'Sócio-Administrador' }],
};
async function consultas(n) {
  const p = n.pagina, saidas = [], original = Perfis.rede.buscar;
  const resposta = (status, corpo) => ({ ok: status >= 200 && status < 300, status, json: async () => corpo });
  Perfis.rede.buscar = async (url) => {
    saidas.push(url);
    if (url.endsWith('/api/cnpj/v1/11222333000181')) return resposta(200, RECEITA);
    if (url.endsWith('/api/cep/v1/90010000')) return resposta(200, { cep: '90010000', street: 'Rua dos Andradas', neighborhood: 'Centro Histórico', city: 'Porto Alegre', state: 'RS' });
    if (url.endsWith('/api/cep/v1/99999999')) return resposta(404, { message: 'não encontrado' });
    throw new TypeError('fetch failed');
  };
  try {
    await n.ir('#perfis/consultas');
    c.ok((await texto(n, 'main#tela')).includes('A consulta não grava nada no CRM nem no Bitrix24.'), '#perfis/consultas: a tela diz de onde vêm os dados e que nada é gravado');
    c.ok((await texto(n, '#perfis-cnpj')).includes('Digite um CNPJ') && (await texto(n, '#perfis-cep')).includes('Digite um CEP'), '#perfis/consultas: antes da consulta, cada quadro diz o que vai aparecer');
    const cnpj = 'form[data-f="perfis.cnpj"]', cep = 'form[data-f="perfis.cep"]';
    await p.locator(`${cnpj} input[name="n"]`).fill('11.222.333/0001-8');
    await p.locator(`${cnpj} button[type=submit]`).click();
    c.ok(await comTexto(n, `${cnpj} [data-campo="n"]`, 'Informe os 14 dígitos.') && saidas.length === 0, '#perfis/consultas: CNPJ incompleto é barrado no campo, sem sair para a rede');
    await p.locator(`${cnpj} input[name="n"]`).fill('11.222.333/0001-80');
    await p.locator(`${cnpj} button[type=submit]`).click();
    c.ok(await comTexto(n, '#perfis-cnpj', 'os dígitos verificadores não conferem') && (await texto(n, '#perfis-cnpj')).includes('Consulta não concluída') && saidas.length === 0, '#perfis/consultas: CNPJ com dígito errado é recusado pelo servidor, sem sair para a rede');
    await p.locator(`${cnpj} input[name="n"]`).fill('11.222.333/0001-81');
    await p.locator(`${cnpj} button[type=submit]`).click();
    c.ok(await comTexto(n, '#perfis-cnpj', 'EMPRESA DE TESTE LTDA'), '#perfis/consultas: CNPJ consultado mostra a razão social');
    const r = await texto(n, '#perfis-cnpj');
    c.ok(['11.222.333/0001-81', 'situação: ativa', 'Serviços advocatícios', 'RUA DOS ANDRADAS, 100', 'PORTO ALEGRE/RS', 'CEP 90010-000', 'SÓCIA DE TESTE', 'Sócio-Administrador'].every((t) => r.includes(t)), '#perfis/consultas: situação, atividade, endereço e sócios do CNPJ');
    c.igual(saidas, ['https://brasilapi.com.br/api/cnpj/v1/11222333000181'], '#perfis/consultas: o servidor consulta o endereço fixo da BrasilAPI, só com os dígitos');
    await p.locator(`${cep} input[name="n"]`).fill('90010-000');
    await p.locator(`${cep} button[type=submit]`).click();
    c.ok(await comTexto(n, '#perfis-cep', 'Rua dos Andradas') && (await texto(n, '#perfis-cep')).includes('Porto Alegre/RS'), '#perfis/consultas: CEP consultado mostra rua, bairro, cidade e estado');
    await p.locator(`${cep} input[name="n"]`).fill('99999-999');
    await p.locator(`${cep} button[type=submit]`).click();
    c.ok(await comTexto(n, '#perfis-cep', 'Não encontrado na base consultada.'), '#perfis/consultas: CEP que não existe diz que não foi encontrado');
    await p.locator(`${cep} input[name="n"]`).fill('01001-000');
    await p.locator(`${cep} button[type=submit]`).click();
    c.ok(await comTexto(n, '#perfis-cep', 'O serviço de consulta não respondeu.'), '#perfis/consultas: BrasilAPI fora do ar vira mensagem própria, sem derrubar a tela');
    // o navegador sem conexão com o servidor do CRM: o quadro diz o motivo em vez de ficar carregando para sempre
    const consultaDoCep = '**/api/perfis/cep?*';
    await p.route(consultaDoCep, (r) => r.abort('internetdisconnected'));
    const saiuAntes = saidas.length;
    await p.locator(`${cep} input[name="n"]`).fill('90010-000');
    await p.locator(`${cep} button[type=submit]`).click();
    c.ok(await comTexto(n, '#perfis-cep', 'Sem conexão com o servidor.') && (await texto(n, '#perfis-cep')).includes('Consulta não concluída') && !(await quantos(n, '#perfis-cep .dx-esq')) && saidas.length === saiuAntes,
      '#perfis/consultas: sem conexão com o servidor do CRM, o quadro mostra o motivo no lugar do esqueleto');
    await p.unroute(consultaDoCep);
    await p.locator(`${cep} button[type=submit]`).click();
    c.ok(await comTexto(n, '#perfis-cep', 'Rua dos Andradas'), '#perfis/consultas: com a conexão de volta, a mesma consulta funciona');
    await imagem(n, 'perfis-consultas-1500.png');
  } finally {
    Perfis.rede.buscar = original;
  }
}

// ───────────── Conexões ─────────────
async function conexoes(n) {
  const p = n.pagina;
  await n.ir('#perfis/conexoes');
  const bitrix = await texto(n, '.perfis-ok');
  c.ok(bitrix.includes('Bitrix24') && bitrix.includes('conectado') && /\d+ de 7 funis lidos e \d+ usuários ativos/.test(bitrix), `#perfis/conexoes: o Bitrix24 respondeu agora (veio ${bitrix})`);
  const nc = await p.$$eval('main#tela .dx-nc', (l) => l.map((x) => x.innerText));
  c.igual(nc.length, 5, '#perfis/conexoes: as cinco integrações que faltam');
  c.ok(nc.every((t) => t.includes('não conectado') && t.includes('O que falta:') && t.includes('À mão, hoje:')), '#perfis/conexoes: cada uma diz "não conectado", o que falta e o que se faz à mão');
  c.ok(['WhatsApp', 'Asaas', 'Diários', 'Google/Outlook', 'minutas'].every((t, i) => nc[i].includes(t)), '#perfis/conexoes: WhatsApp e IAs, Asaas, diários, agenda e IA de minutas');
  await imagem(n, 'perfis-conexoes-1500.png');
  await eRefaz(n, () => p.locator('main#tela a', { hasText: 'Conferir funis, campos e pastas' }).click());
  c.igual(await endereco(n), '#perfis/estrutura', '#perfis/conexoes: o link leva à conferência da estrutura');
}

// ───────────── Acesso ao Portal (modo de exemplo: o Portal de mentira, em memória) ─────────────
const erroDoCampo = (n, nome) => n.pagina.evaluate((x) => { const e = document.querySelector(`form[data-f="perfis.portal.liberar"] [data-campo="${x}"] .dx-erro`); return e && !e.hidden ? e.textContent : ''; }, nome);
const esperarErroDoCampo = (n, nome, trecho) => esperar(n, ([x, t]) => { const e = document.querySelector(`form[data-f="perfis.portal.liberar"] [data-campo="${x}"] .dx-erro`); return !!e && !e.hidden && e.textContent.includes(t); }, [nome, trecho]);
const listaDoPortal = (n) => n.pagina.evaluate(() => DX.api('/api/perfis/portal'));
async function preencherLiberar(n, { empresa, nome, email }) {
  const p = n.pagina, f = 'form[data-f="perfis.portal.liberar"]';
  if (empresa !== undefined) await p.locator(`${f} select[name="empresaId"]`).selectOption(String(empresa));
  await p.locator(`${f} input[name="nome"]`).fill(nome);
  await p.locator(`${f} input[name="email"]`).fill(email);
}
async function portal(n) {
  const p = n.pagina, m = n.exemplo;
  await n.ir('#perfis/portal');
  c.igual(await titulo(n), 'Acesso ao Portal', '#perfis/portal: abre');
  c.ok((await texto(n, 'main#tela')).includes('Modo de exemplo: este é um Portal de mentira'), '#perfis/portal: diz que é o Portal de mentira do exemplo');
  const k = await kpis(n);
  c.igual(k['Empresas no Portal'], '3', '#perfis/portal: três empresas do exemplo no Portal');
  const quem = await linhas(n, 'Quem tem acesso');
  c.ok(quem.length === 4 && quem.some((l) => l.celulas[3].startsWith('Ativo')) && quem.some((l) => l.celulas[3].startsWith('Aguardando senha')) && quem.some((l) => l.celulas[0].includes('empresa suspensa')),
    `#perfis/portal: "Quem tem acesso" com ativos, aguardando senha e empresa suspensa (${JSON.stringify(quem.map((l) => l.celulas[3]))})`);
  const emp = await linhas(n, 'Empresas no Portal');
  c.ok(emp.length === 3 && emp.filter((l) => l.celulas[1] === 'Suspensa').length === 1 && emp.filter((l) => l.acoes.some((a) => a.startsWith('perfis.portal.empresa'))).length === 3, '#perfis/portal: "Empresas no Portal" com Suspender/Reativar em cada uma');
  c.ok(!(await vazou(n)) && await semTransbordo(n), '#perfis/portal: sem "undefined" e nada transborda');
  await imagem(n, 'perfis-portal-1500.png');

  // a lista de empresas para liberar só tem parceiras (a suspensa não entra)
  const d0 = await listaDoPortal(n);
  const livre = d0.empresas.find((e) => !e.liberada && e.parceiro);
  const opcoes = await p.$$eval('form[data-f="perfis.portal.liberar"] select[name="empresaId"] option', (l) => l.map((o) => o.value).filter(Boolean));
  const suspensa = d0.empresas.find((e) => e.situacao === 'suspensa');
  c.ok(opcoes.includes(String(livre.id)) && !opcoes.includes(String(suspensa.id)), '#perfis/portal: a lista de empresas traz as parceiras e deixa a suspensa de fora');

  // nome sem sobrenome: erro no campo, nada enviado
  await preencherLiberar(n, { empresa: livre.id, nome: 'Fulano', email: 'fulano@exemplo.test' });
  await p.locator('form[data-f="perfis.portal.liberar"] button[type=submit]').click();
  c.ok(await esperarErroDoCampo(n, 'nome', 'Informe nome e sobrenome.'), '#perfis/portal: nome sem sobrenome avisa no campo');

  // clique duplo em "Liberar acesso": um usuário só, e o link aparece uma vez, com as três formas de mandar
  await preencherLiberar(n, { empresa: livre.id, nome: 'Teste Navegador', email: 'teste@navegador.test' });
  await p.locator('form[data-f="perfis.portal.liberar"] button[type=submit]').dblclick();
  c.ok(await esperar(n, () => !!document.querySelector('.dx-modal #perfis-portal-link')), '#perfis/portal: depois de liberar, o modal com o link');
  const link = await p.inputValue('.dx-modal #perfis-portal-link');
  c.ok(/^https:\/\/portal-do-parceiro\.exemplo\.invalid\/#convite=[A-Za-z0-9_-]{40,}$/.test(link), `#perfis/portal: o link do convite no formato do Portal (${link})`);
  const hrefs = await p.$$eval('.dx-modal a.dx-bt', (l) => l.map((a) => a.getAttribute('href')));
  const whats = hrefs.find((h) => h.startsWith('https://wa.me/?text=')), mail = hrefs.find((h) => h.startsWith('mailto:'));
  c.ok(!!whats && decodeURIComponent(whats.slice(20)).includes(link) && decodeURIComponent(whats).includes('Olá, Teste!'), '#perfis/portal: "Enviar por WhatsApp" leva a mensagem pronta com o link');
  c.ok(!!mail && mail.startsWith('mailto:?subject=Acesso%20ao%20Portal%20do%20Parceiro%20DEXSATA&body=') && decodeURIComponent(mail).includes(link), '#perfis/portal: "Enviar por e-mail" com assunto e texto (no exemplo, sem destinatário)');
  c.ok((await noModal(n)).includes('Ele não fica guardado no CRM'), '#perfis/portal: o modal avisa que o link não fica guardado');
  await p.locator('.dx-modal [data-a="perfis.portal.copiar"]').click();
  c.ok(await esperar(n, () => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => /Link copiado|copie com Ctrl\+C/.test(a.textContent))), '#perfis/portal: "Copiar link" copia (ou deixa selecionado)');
  await p.locator('.dx-modal .dx-modal-x').click();
  await semModal(n);
  const d1 = await listaDoPortal(n);
  c.igual(d1.usuarios.filter((u) => u.email === 'teste@navegador.test').length, 1, '#perfis/portal: o clique duplo não criou dois usuários');
  c.ok(!(await p.content()).includes(link.split('#convite=')[1]), '#perfis/portal: fechado o modal, o link não fica na tela');
  const aud = ultimaAuditoria(m);
  c.ok(aud.acao === 'portal.liberar' && aud.detalhe.email === 'teste@navegador.test' && !JSON.stringify(aud.detalhe).includes(link.split('#convite=')[1]), '#perfis/portal: auditado no CRM, sem o link');
  const novo = (await linhas(n, 'Quem tem acesso')).find((l) => l.celulas[2] === 'teste@navegador.test');
  c.ok(!!novo && novo.celulas[3].startsWith('Aguardando senha') && novo.celulas[3].includes('convite válido até'), '#perfis/portal: a pessoa aparece "Aguardando senha", com a validade do convite');

  // e-mail que já existe: erro no campo do e-mail
  await preencherLiberar(n, { empresa: livre.id, nome: 'Outra Pessoa', email: 'teste@navegador.test' });
  await p.locator('form[data-f="perfis.portal.liberar"] button[type=submit]').click();
  c.ok(await esperarErroDoCampo(n, 'email', 'Já existe um usuário com este e-mail nesta empresa.'), '#perfis/portal: e-mail repetido avisa no campo');
  // empresa que não é Parceiro (opção trocada à mão): a recusa do servidor aparece no campo da empresa
  const fornecedor = m.f.empresa({ nome: 'Fornecedor Qualquer', tipo: 'SUPPLIER' });
  await p.evaluate((id) => { const s = document.querySelector('form[data-f="perfis.portal.liberar"] select[name="empresaId"]'); const o = document.createElement('option'); o.value = String(id); o.textContent = 'Fornecedor'; s.append(o); s.value = String(id); }, fornecedor);
  await preencherLiberar(n, { nome: 'Ana Souza', email: 'ana@fornecedor.test' });
  await p.locator('form[data-f="perfis.portal.liberar"] button[type=submit]').click();
  c.ok(await esperarErroDoCampo(n, 'empresaId', 'não é do tipo Parceiro no Bitrix24'), '#perfis/portal: empresa que não é Parceiro avisa no campo da empresa');

  // novo convite
  await eRefaz(n, () => n.ir('#perfis/portal'));
  const alvo = d1.usuarios.find((u) => u.email === 'teste@navegador.test');
  await p.click(`[data-a="perfis.portal.convite"][data-id="${alvo.id}"]`);
  c.ok((await noModal(n)).includes('O link anterior deixa de valer'), '#perfis/portal: "Novo convite" pede confirmação');
  await sim(n);
  c.ok(await esperar(n, () => !!document.querySelector('.dx-modal #perfis-portal-link')), '#perfis/portal: o novo link aparece');
  const link2 = await p.inputValue('.dx-modal #perfis-portal-link');
  c.ok(link2 !== link && /#convite=/.test(link2), '#perfis/portal: é outro link');
  await p.locator('.dx-modal .dx-modal-x').click();
  await semModal(n);

  // bloquear e reativar
  await p.click(`[data-a="perfis.portal.usuario"][data-id="${alvo.id}"][data-op="bloquear"]`);
  c.ok((await noModal(n)).includes('Bloquear o acesso de Teste Navegador'), '#perfis/portal: "Bloquear" confirma');
  await eRefaz(n, () => sim(n));
  let l = (await linhas(n, 'Quem tem acesso')).find((x) => x.celulas[2] === 'teste@navegador.test');
  c.ok(l && l.celulas[3].startsWith('Bloqueado') && l.acoes.includes(`perfis.portal.usuario:${alvo.id}`) && !l.acoes.includes(`perfis.portal.convite:${alvo.id}`), '#perfis/portal: bloqueado, com "Reativar" e sem "Novo convite"');
  await p.click(`[data-a="perfis.portal.usuario"][data-id="${alvo.id}"][data-op="reativar"]`);
  await eRefaz(n, () => sim(n));
  l = (await linhas(n, 'Quem tem acesso')).find((x) => x.celulas[2] === 'teste@navegador.test');
  c.ok(l && l.celulas[3].startsWith('Aguardando senha'), '#perfis/portal: reativado');

  // suspender e reativar a empresa, com confirmação
  await p.click(`[data-a="perfis.portal.empresa"][data-id="${livre.id}"][data-op="suspender"]`);
  c.ok((await noModal(n)).includes('Suspender o acesso de'), '#perfis/portal: "Suspender" confirma');
  await nao(n);
  c.ok((await listaDoPortal(n)).empresas.find((e) => e.id === livre.id).situacao === 'ativa', '#perfis/portal: cancelar a confirmação não suspende');
  await p.click(`[data-a="perfis.portal.empresa"][data-id="${livre.id}"][data-op="suspender"]`);
  await eRefaz(n, () => sim(n));
  c.ok((await linhas(n, 'Empresas no Portal')).some((x) => x.acoes.includes(`perfis.portal.empresa:${livre.id}`) && x.celulas[1] === 'Suspensa'), '#perfis/portal: empresa suspensa');
  c.ok((await linhas(n, 'Quem tem acesso')).find((x) => x.celulas[2] === 'teste@navegador.test').celulas[0].includes('empresa suspensa'), '#perfis/portal: os usuários dela mostram "empresa suspensa"');
  await p.click(`[data-a="perfis.portal.empresa"][data-id="${livre.id}"][data-op="reativar"]`);
  await eRefaz(n, () => sim(n));
  c.ok((await listaDoPortal(n)).empresas.find((e) => e.id === livre.id).situacao === 'ativa', '#perfis/portal: empresa reativada');

  // "Esqueci minha senha" no Portal: o pedido do exemplo aparece no KPI, no selo da aba e no chip da pessoa; dois passos por pessoa
  await eRefaz(n, () => n.ir('#perfis/portal'));
  c.igual((await kpis(n))['Pediram nova senha'], '1', '#perfis/portal: KPI "Pediram nova senha"');
  c.igual(await p.evaluate(() => { const a = Array.from(document.querySelectorAll('main#tela .dx-abas a, main#tela [role=tab]')).find((x) => /Portal/.test(x.textContent)); const s = a && a.querySelector('.dx-nselo'); return s ? s.textContent : ''; }), '1', '#perfis/portal: selo com os pedidos em aberto na aba');
  c.ok((await texto(n, 'main#tela')).includes('pediu uma nova senha pelo "Esqueci minha senha" do Portal'), '#perfis/portal: a nota explica o que fazer com o pedido');
  const dPed = await listaDoPortal(n), pediu = dPed.usuarios.find((u) => u.pedidoSenhaEm), comDp = dPed.usuarios.find((u) => u.doisPassos);
  let lp = (await linhas(n, 'Quem tem acesso')).find((x) => x.celulas[2] === pediu.email);
  c.ok(lp && lp.celulas[3].includes('pediu nova senha') && lp.acoes.includes(`perfis.portal.convite:${pediu.id}`), `#perfis/portal: o chip "pediu nova senha" e o "Novo convite" na linha (${lp && lp.celulas[3]})`);
  const ld = (await linhas(n, 'Quem tem acesso')).find((x) => x.celulas[2] === comDp.email);
  c.ok(ld && ld.celulas[4] === 'Ativa' && ld.acoes.includes(`perfis.portal.dois-passos-usuario:${comDp.id}`), '#perfis/portal: coluna "Dois passos" e "Tirar dois passos" para quem usa');
  // exigir dois passos da empresa
  const emp1 = dPed.empresas.find((e) => e.id === pediu.empresaId);
  await p.click(`[data-a="perfis.portal.dois-passos-empresa"][data-id="${emp1.id}"][data-op="exigir"]`);
  c.ok((await noModal(n)).includes('levado a ativar'), '#perfis/portal: "Exigir dois passos" confirma e explica');
  await eRefaz(n, () => sim(n));
  c.ok((await linhas(n, 'Empresas no Portal')).find((x) => x.acoes.includes(`perfis.portal.dois-passos-empresa:${emp1.id}`)).celulas[3] === 'Exigidos', '#perfis/portal: a empresa passa a exigir');
  lp = (await linhas(n, 'Quem tem acesso')).find((x) => x.celulas[2] === pediu.email);
  c.igual(lp.celulas[4], 'Falta ativar', '#perfis/portal: quem não tem dois passos numa empresa que exige aparece "Falta ativar"');
  c.ok(ultimaAuditoria(m).acao === 'portal.exigir-dois-passos', '#perfis/portal: exigir é auditado');
  // tirar dois passos (perdeu o celular)
  await p.click(`[data-a="perfis.portal.dois-passos-usuario"][data-id="${comDp.id}"]`);
  c.ok((await noModal(n)).includes('perdeu ou trocou de celular') && (await noModal(n)).includes('ativa de novo no próximo acesso'), '#perfis/portal: "Tirar dois passos" confirma e diz que ela reativa');
  await eRefaz(n, () => sim(n));
  c.ok(!(await listaDoPortal(n)).usuarios.find((u) => u.id === comDp.id).doisPassos, '#perfis/portal: dois passos tirados');
  // editar nome e e-mail: as regras do Portal, erro no campo; HTML digitado vira texto
  await p.click(`[data-a="perfis.portal.editar"][data-id="${pediu.id}"]`);
  await p.locator('.dx-modal form[data-f="perfis.portal.editar"] input[name="nome"]').fill('Camila');
  await p.locator('.dx-modal form[data-f="perfis.portal.editar"] button[type=submit]').click();
  c.ok(await esperar(n, () => { const e = document.querySelector('.dx-modal [data-campo="nome"] .dx-erro'); return !!e && !e.hidden && /nome e sobrenome/.test(e.textContent); }), '#perfis/portal: editar com só o primeiro nome avisa no campo');
  await p.locator('.dx-modal form[data-f="perfis.portal.editar"] input[name="nome"]').fill('Camila <b>Ferraz</b> Lima');
  await p.locator('.dx-modal form[data-f="perfis.portal.editar"] input[name="email"]').fill(comDp.email);
  await p.locator('.dx-modal form[data-f="perfis.portal.editar"] button[type=submit]').click();
  c.ok(await esperar(n, () => { const e = document.querySelector('.dx-modal [data-campo="email"] .dx-erro'); return !!e && !e.hidden && /nesta empresa/.test(e.textContent); }), '#perfis/portal: e-mail de outra pessoa da empresa avisa no campo do e-mail');
  await p.locator('.dx-modal form[data-f="perfis.portal.editar"] input[name="email"]').fill(`novo.${pediu.email}`);
  await eRefaz(n, () => p.locator('.dx-modal form[data-f="perfis.portal.editar"] button[type=submit]').click());
  await semModal(n);
  lp = (await linhas(n, 'Quem tem acesso')).find((x) => x.celulas[2] === `novo.${pediu.email}`);
  c.ok(lp && lp.celulas[1].startsWith('Camila <b>Ferraz</b> Lima'), `#perfis/portal: nome e e-mail atualizados; o HTML digitado aparece como texto (${lp && lp.celulas[1]})`);
  c.ok(!(await p.$('main#tela b:text("Ferraz")')), '#perfis/portal: nada do nome virou HTML');
  c.ok(!(await vazou(n)) && await semTransbordo(n), '#perfis/portal: com as colunas novas, sem "undefined" e nada transborda');
  await n.largura(1070);
  c.ok(await semTransbordo(n), '#perfis/portal: na largura de 1070, as colunas novas não transbordam');
  await n.largura(1500);

  // materiais do Portal: a pasta DEXSATA/Materiais do portal do Drive (o que a parceira baixa em "Materiais", no Portal)
  c.ok(Array.isArray(await linhas(n, 'Materiais do Portal')), '#perfis/portal: o cartão "Materiais do Portal" aparece');
  const pdf = path.join(require('node:os').tmpdir(), `material-${process.pid}.pdf`);
  require('node:fs').writeFileSync(pdf, '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
  try {
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-a="perfis.portal.material-enviar"]')]);
    await eRefaz(n, () => fc.setFiles(pdf));
  } finally { require('node:fs').rmSync(pdf, { force: true }); }
  let mat = (await linhas(n, 'Materiais do Portal')).find((x) => x.celulas[0].startsWith('material-'));
  c.ok(!!mat && mat.acoes.some((a) => a.startsWith('perfis.portal.material-baixar:')) && mat.acoes.some((a) => a.startsWith('perfis.portal.material-apagar:')), '#perfis/portal: o material enviado aparece com "Baixar" e "Apagar"');
  c.ok(ultimaAuditoria(m).acao === 'portal.material-enviar', '#perfis/portal: o envio do material é auditado');
  const idMat = mat.acoes.find((a) => a.startsWith('perfis.portal.material-apagar:')).split(':')[1];
  await p.click(`[data-a="perfis.portal.material-apagar"][data-id="${idMat}"]`);
  c.ok((await noModal(n)).includes('Ele some do Portal para todas as parceiras'), '#perfis/portal: "Apagar" confirma e diz o efeito no Portal');
  await nao(n);
  c.ok((await linhas(n, 'Materiais do Portal')).some((x) => x.acoes.includes(`perfis.portal.material-apagar:${idMat}`)), '#perfis/portal: cancelar não apaga');
  await p.click(`[data-a="perfis.portal.material-apagar"][data-id="${idMat}"]`);
  await eRefaz(n, () => sim(n));
  mat = await linhas(n, 'Materiais do Portal');
  c.ok(!mat.some((x) => x.acoes.includes(`perfis.portal.material-apagar:${idMat}`)), '#perfis/portal: o material apagado sai da lista');

  // comunicados às parceiras: o mural do Portal (no exemplo, o Portal de mentira guarda os comunicados e as leituras)
  await eRefaz(n, () => n.ir('#perfis/portal'));
  let com = await linhas(n, 'Comunicados às parceiras');
  c.ok(Array.isArray(com) && com.some((x) => x.celulas[0].includes('Novo prazo de resposta dos chamados') && /1 de \d+ parceiras? · 1 pessoa leu/.test(x.celulas[3])), `#perfis/portal: o cartão "Comunicados às parceiras" com o comunicado do exemplo e a leitura (${JSON.stringify(com && com.map((x) => x.celulas))})`);
  const demoId = com.find((x) => x.celulas[0].includes('Novo prazo')).acoes.find((a) => a.startsWith('perfis.portal.comunicado-leitura:')).split(':')[1];
  await p.click(`[data-a="perfis.portal.comunicado-leitura"][data-id="${demoId}"]`);
  c.ok(await esperar(n, () => { const m = document.querySelector('.dx-modal'); return !!m && /Quem leu/.test(m.innerText) && /Leu em/.test(m.innerText); }), '#perfis/portal: "Quem leu" abre a lista por parceira e por pessoa');
  await p.locator('.dx-modal .dx-modal-x').click();
  await semModal(n);
  const XSS = '<img src=x onerror=alert(1)>';
  const fc = 'form[data-f="perfis.portal.comunicado"]';
  await p.fill(`${fc} [name="titulo"]`, 'ab');
  await p.fill(`${fc} [name="texto"]`, 'Texto suficiente para o teste.');
  await p.locator(`${fc} button[type=submit]`).click();
  c.ok(await esperar(n, (f) => { const e = document.querySelector(`${f} [data-campo="titulo"] .dx-erro`); return !!e && !e.hidden && e.textContent.length > 0; }, fc), '#perfis/portal: título curto avisa no campo');
  await p.fill(`${fc} [name="titulo"]`, `Recesso ${XSS}`);
  await p.fill(`${fc} [name="texto"]`, `Entre 24/12 e 02/01, só por chamado. ${XSS}`);
  await p.locator(`${fc} button[type=submit]`).click();
  c.ok((await noModal(n)).includes('Publicar "Recesso'), '#perfis/portal: publicar pede confirmação, com o título como texto');
  await eRefaz(n, () => sim(n));
  com = await linhas(n, 'Comunicados às parceiras');
  const novoC = com.find((x) => x.celulas[0].includes(`Recesso ${XSS}`));
  c.ok(!!novoC && novoC.celulas[2].startsWith('No mural'), '#perfis/portal: o comunicado publicado aparece "No mural", com o HTML como texto');
  c.igual(await quantos(n, 'main#tela img[src="x"], .dx-modal img[src="x"]'), 0, '#perfis/portal: HTML no comunicado não cria nada na tela');
  c.ok(ultimaAuditoria(m).acao === 'portal.comunicado', '#perfis/portal: publicar é auditado no CRM');
  const idC = novoC.acoes.find((a) => a.startsWith('perfis.portal.comunicado-encerrar:')).split(':')[1];
  await p.click(`[data-a="perfis.portal.comunicado-encerrar"][data-id="${idC}"]`);
  c.ok((await noModal(n)).includes('sai do mural do Portal'), '#perfis/portal: "Encerrar" confirma e diz o efeito');
  await eRefaz(n, () => sim(n));
  c.ok((await linhas(n, 'Comunicados às parceiras')).find((x) => x.acoes.includes(`perfis.portal.comunicado-leitura:${idC}`)).celulas[2].startsWith('Encerrado'), '#perfis/portal: encerrado');
  c.ok(ultimaAuditoria(m).acao === 'portal.comunicado-encerrar', '#perfis/portal: encerrar é auditado no CRM');

  await n.largura(1070);
  await n.ir('#perfis/portal');
  c.ok(await semTransbordo(n), '#perfis/portal (1070): nada transborda');
  await imagem(n, 'perfis-portal-1070.png');
  await n.largura(1500);
}

async function diretoria() {
  const n = await comExemplo({ persona: 901, rota: '#perfis' });
  try {
    c.ok((n.exemplo.falhas || []).length === 0, 'exemplo: a extensão crm/demo/perfis.js rodou sem falha');
    await permissoes(n);
    await colaboradores(n);
    await termos(n);
    await parametros(n);
    await auditoria(n);
    await estrutura(n);
    await consultas(n);
    await conexoes(n);
    await portal(n);
    // As recusas provocadas acima: 400 (último diretor bloqueado e rebaixado, vencimento antes do aceite, data impossível no
    // filtro, CNPJ com dígito errado), 404 (CEP que não existe) e 502 (BrasilAPI fora do ar), e a consulta de CEP cortada de
    // propósito (sem conexão com o servidor do CRM). O navegador registra cada uma.
    const problemas = await n.problemas([/the server responded with a status of (400|404|409|502)\b/, /pedido falhou: GET \/api\/perfis\/cep$/, /console: Failed to load resource: net::ERR_INTERNET_DISCONNECTED$/]);
    c.ok(!problemas.length, `exemplo: sem erro de JavaScript, pedido falho nem violação de CSP — ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

// ───────────── Perfis de acesso: criar, ajustar tela a tela, dar a alguém, exceção de uma pessoa, ver como, apagar; e os do Portal ─────────────
async function acessos() {
  const n = await comExemplo({ persona: 901, rota: '#perfis', modulos: ['perfis', 'faturas'] });
  const p = n.pagina, m = n.exemplo, sel = (t) => p.locator(`#perfis-telas select[data-tela="${t}"]`);
  const doPerfil = async (nome) => (await linhas(n, 'Perfis de acesso')).find((l) => primeira(l.celulas[0]).startsWith(nome));
  try {
    c.igual((await linhas(n, 'Perfis de acesso')).length, 6, 'perfis de acesso: os seis do escritório');
    c.ok((await doPerfil('Diretoria')).acoes.length === 0, 'perfis de acesso: a diretoria não se personaliza');
    await imagem(n, 'acessos-lista.png');
    await n.ir('#perfis/perfil/novo');
    c.igual(await quantos(n, '#perfis-telas select'), 16, 'novo perfil: as 16 telas');
    await p.locator('select[name="base"]').selectOption('advogado');
    await p.locator('[data-a="perfis.editor-todas"][data-como="nenhum"]').click();
    c.igual(await quantos(n, '#perfis-telas .perfis-tela.fechada'), 16, 'novo perfil: "Fechar todas"');
    await sel('prazos').selectOption('ver'); await sel('pastas').selectOption('ver'); await sel('faturas').selectOption('ver');
    c.igual(await quantos(n, '#perfis-telas .perfis-tela.fechada'), 13, 'novo perfil: três telas abertas');
    c.ok(await semTransbordo(n), 'novo perfil: nada transborda');
    await p.locator('input[name="nome"]').fill('Advogado(a)');
    await p.locator('form[data-f="perfis.acesso-salvar"] button[type=submit]').click();
    c.ok(await comTexto(n, '[data-campo="nome"]', 'nome'), 'novo perfil: nome repetido avisa no campo');
    c.igual(m.db.get('SELECT COUNT(*) AS n FROM perfis_acesso').n, 0, 'novo perfil: e não grava');
    await p.locator('input[name="nome"]').fill('Estagiário(a)');
    await imagem(n, 'acessos-editor.png');
    await eRefaz(n, () => p.locator('form[data-f="perfis.acesso-salvar"] button[type=submit]').dblclick());
    c.ok(await comTexto(n, 'main#tela', 'Estagiário(a)'), 'novo perfil: aparece na lista');
    c.igual(m.db.get('SELECT COUNT(*) AS n FROM perfis_acesso').n, 1, 'novo perfil: o clique duplo não cria dois');
    c.igual((await doPerfil('Estagiário(a)')).celulas[1], '3 de 16', 'novo perfil: 3 de 16 telas');

    // dar o perfil e abrir uma exceção
    await n.ir('#perfis/colaboradores');
    await p.locator('[data-a="perfis.trocar"][data-id="905"]').click();
    await p.locator('.dx-modal select').selectOption('p1');
    await eRefaz(n, () => enviar(n));
    c.igual({ ...m.db.get("SELECT perfil, perfil_acesso FROM colaboradores WHERE bitrix_id = '905'") }, { perfil: 'advogado', perfil_acesso: 'p1' }, 'dar perfil criado: gravado');
    await n.ir('#perfis/pessoa/905');
    c.ok((await texto(n, 'main#tela')).includes('Perfil Estagiário(a)'), 'exceção: mostra o perfil da pessoa');
    await sel('dre').selectOption('ver');
    await eRefaz(n, () => p.locator('form[data-f="perfis.acesso-pessoa"] button[type=submit]').click());
    c.igual(JSON.parse(m.db.get("SELECT ajustes FROM colaboradores WHERE bitrix_id = '905'").ajustes), { dre: 'ver' }, 'exceção: gravada');
    c.ok(/1 exceção/.test(await texto(n, 'main#tela')), 'exceção: a lista de colaboradores avisa');
    await imagem(n, 'acessos-colaboradores.png');

    // ver como: o menu só tem o que o perfil abre, e a tela só de consulta avisa e não grava
    await n.ir('#perfis');
    await Promise.all([p.waitForNavigation({ timeout: 15000 }).catch(() => null), p.locator('[data-a="dx.modo.como"][data-valor="p1"]').click()]);
    await n.pronto();
    const menu = await p.$$eval('nav#menu a[href^="#"]', (l) => l.map((a) => a.getAttribute('href').slice(1)));
    c.igual(menu.filter((x) => x !== 'ajuda').sort(), ['faturas', 'pastas', 'prazos'], 'ver como: o menu do perfil criado');
    await n.ir('#faturas');
    c.ok(/só de consulta|só consulta/i.test(await texto(n, 'main#tela')), 'ver como: a tela avisa que é só consulta');
    c.igual(await p.evaluate(() => DX.api('/api/faturas/nova', {}).then(() => 200, (e) => e.status)), 403, 'ver como: e o servidor não deixa gravar');
    await imagem(n, 'acessos-ver-como.png');
    c.igual(await quantos(n, 'main#tela a[href^="#acordos"], main#tela a[href^="#dre"]'), 0, 'ver como: sem link para tela fechada');
    await n.ir('#dre');
    c.ok((await texto(n, 'main#tela')).includes('Esta tela não está disponível'), 'ver como: tela fechada');
    await p.evaluate(() => { sessionStorage.clear(); });
  } finally { await n.fechar(); }

  // os perfis do Portal e o acesso de cada pessoa
  const q = await comExemplo({ persona: 901, rota: '#perfis/portal' });
  const g = q.pagina;
  try {
    c.igual((await linhas(q, 'Perfis do Portal')).length, 5, 'perfis do Portal: os cinco prontos');
    await g.locator('[data-a="perfis.portal.perfil"]').first().click();
    await g.locator('.dx-modal input[name="nome"]').fill('Recepção');
    for (const a of ['indicacoes', 'defesas', 'prazos', 'faturas']) await g.locator(`.dx-modal select[name="area-${a}"]`).selectOption('nao');
    await eRefaz(q, () => enviar(q));
    c.ok((await linhas(q, 'Perfis do Portal')).some((l) => primeira(l.celulas[0]) === 'Recepção'), 'perfis do Portal: criado');
    const d = await listaDoPortal(q), u = d.usuarios.find((x) => x.perfil !== 'admin') || d.usuarios[0];
    await g.locator(`[data-a="perfis.portal.acesso"][data-id="${u.id}"]`).click();
    c.ok(!(await g.locator('.dx-modal .perfis-areas').isVisible()), 'acesso no Portal: as áreas só aparecem no Personalizado');
    await g.locator('.dx-modal select[name="perfil"]').selectOption('consulta');
    await g.locator('.dx-modal select[name="perfil"]').selectOption('proprio');
    c.ok(await g.locator('.dx-modal .perfis-areas').isVisible(), 'acesso no Portal: Personalizado mostra as áreas');
    c.igual(await g.locator('.dx-modal select[name="area-prazos"]').inputValue(), 'ver', 'acesso no Portal: parte do último perfil escolhido');
    await imagem(q, 'acessos-portal-modal.png');
    await g.locator('.dx-modal select[name="area-faturas"]').selectOption('nao');
    await enviar(q);
    if (u.perfil === 'admin' && await erroNoModal(q, 'administrador')) c.ok(true, 'acesso no Portal: a empresa não fica sem administrador');
    else { await semModal(q); const v = (await listaDoPortal(q)).usuarios.find((x) => x.id === u.id); c.igual([v.perfil, v.areas.faturas, v.areas.prazos], ['proprio', 'nao', 'ver'], 'acesso no Portal: gravado'); }
    await q.ir('#perfis/portal');
    c.ok(await semTransbordo(q), 'perfis do Portal: nada transborda');
    await imagem(q, 'acessos-portal.png');
  } finally { await q.fechar(); }
}

// ───────────── CRM sem dados de exemplo: cada aba vazia com dignidade ─────────────
async function vazio() {
  const n = await abrir({ real: true, usuario: 901, rota: '#perfis', modulos: MODULOS });
  try {
    const p = n.pagina;
    c.ok((await cartao(n, 'Auditoria')).includes('Nenhuma ação registrada ainda.'), 'real: o cartão da auditoria diz que ainda não há registro');
    c.ok(/2 parceiras · 0 em dia · 2 sem aceite/.test(await cartao(n, 'Termos de conformidade')), 'real: o cartão dos termos resume as parceiras do Bitrix24');
    for (const [id, , h1] of ABAS) {
      await n.ir(id === 'permissoes' ? '#perfis' : `#perfis/${id}`);
      c.igual(await titulo(n), h1, `real #perfis/${id}: abre`);
      c.ok(!(await vazou(n)), `real #perfis/${id}: nenhum "undefined", "NaN" ou "null" na tela`);
      await imagem(n, `perfis-real-${id}-1500.png`);
    }
    await n.ir('#perfis/portal');
    const semConfig = await texto(n, 'main#tela');
    c.ok(semConfig.includes('Ligação com o Portal não configurada') && semConfig.includes('DX_PORTAL_URL') && semConfig.includes('DX_INTERNO_TOKEN') && semConfig.includes('o resto do CRM funciona normalmente'),
      'real #perfis/portal: sem DX_PORTAL_URL e DX_INTERNO_TOKEN, diz "Ligação com o Portal não configurada" e o que falta');
    c.ok(semConfig.includes('Materiais do Portal') && semConfig.includes('Nenhum material ainda') && (await quantos(n, '[data-a="perfis.portal.material-enviar"]')) === 1,
      'real #perfis/portal: sem a ligação, os materiais do Portal (Drive do Bitrix24) continuam na tela, vazios, com "Enviar material"');
    await n.ir('#perfis/auditoria');
    c.ok((await texto(n, 'main#tela')).includes('Nenhuma ação registrada ainda. Tudo o que alguém (ou uma automação) fizer no CRM aparece aqui'), 'real #perfis/auditoria: vazia, explica o que vai aparecer');
    c.ok(await p.locator('[data-a="perfis.exportar"]').isDisabled(), 'real #perfis/auditoria: sem registro, "Exportar planilha" fica desligado');
    await n.ir('#perfis/parametros');
    c.igual(await p.$$eval('.perfis-auto input', (l) => l.map((x) => x.checked)), [false, false, false, false], 'real #perfis/parametros: toda automação nasce desligada');
    c.igual(await quantos(n, '.perfis-auto .dx-chip:text-is("desligada")'), 4, 'real #perfis/parametros: e diz "desligada"');
    c.ok((await texto(n, 'main#tela')).includes('Nenhuma gravação desta automação na auditoria até agora.'), 'real #perfis/parametros: sem gravação, a automação diz que nunca gravou');
    await n.ir('#perfis/termos');
    const l = await linhas(n, 'Parceiras');
    c.ok(l.length === 2 && l.every((x) => x.celulas[3] === 'Nunca aceito' && x.celulas[2].includes('sem vencimento definido')), 'real #perfis/termos: as parceiras sem aceite, sem vencimento');
    await n.ir('#perfis/colaboradores');
    c.ok((await linhas(n, 'Usuários do Bitrix24 sem perfil')).some((x) => x.celulas[0].startsWith('Usuário sem perfil')), 'real #perfis/colaboradores: o usuário do Bitrix24 sem perfil aparece para receber um');
    await n.largura(1070);
    for (const id of ['colaboradores', 'auditoria', 'parametros']) {
      await n.ir(`#perfis/${id}`);
      c.ok(await semTransbordo(n), `real #perfis/${id} (1070): nada transborda`);
      await imagem(n, `perfis-real-${id}-1070.png`);
    }
    // o 503 de "Acesso ao Portal" sem configuração é esperado (o servidor responde assim e a tela explica)
    const problemas = await n.problemas([/status of 503\b/]);
    c.ok(!problemas.length, `real: sem erro de JavaScript, pedido falho nem violação de CSP — ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

// ───────────── Bitrix24 fora do ar ─────────────
async function semBitrix() {
  const original = console.error;
  console.error = () => {};                       // o servidor registra cada falha do Bitrix24; aqui elas são esperadas
  const n = await abrir({ real: true, usuario: 901, rota: '#perfis', modulos: MODULOS, antes: async (pagina, t) => t.f.falhar(/./, 5000) });
  try {
    const p = n.pagina;
    c.igual((await linhas(n, '.perfis-mapa')).length, 9, 'sem Bitrix24 #perfis: o mapa aparece igual (é a regra do servidor)');
    c.ok((await cartao(n, 'Termos de conformidade')).includes('O Bitrix24 não respondeu: a situação dos termos não pôde ser lida agora.'), 'sem Bitrix24 #perfis: o cartão dos termos diz o que faltou');
    await n.ir('#perfis/colaboradores');
    c.ok((await texto(n, 'main#tela')).includes('O Bitrix24 não respondeu: a lista mostra só quem já tem perfil no CRM.'), 'sem Bitrix24 #perfis/colaboradores: aviso, e a lista do banco do CRM continua');
    c.ok((await linhas(n, 'Quem tem acesso')).length === 10 && (await linhas(n, 'Usuários do Bitrix24 sem perfil')) === null, 'sem Bitrix24 #perfis/colaboradores: quem tem perfil aparece; a lista de quem não tem fica de fora');
    for (const id of ['termos', 'estrutura']) {
      await n.ir(`#perfis/${id}`);
      c.ok((await texto(n, 'main#tela .dx-erro-cx')).includes('O Bitrix24 não respondeu'), `sem Bitrix24 #perfis/${id}: cartão de erro em vez de tela quebrada`);
      await eRefaz(n, () => p.locator('main#tela .dx-erro-cx [data-a="dx.recarregar"]').click());
      c.ok((await texto(n, 'main#tela .dx-erro-cx')).includes('O Bitrix24 não respondeu'), `sem Bitrix24 #perfis/${id}: "Tentar de novo" tenta e continua explicando`);
    }
    await n.ir('#perfis/conexoes');
    const nc = await texto(n, 'main#tela .dx-nc');
    c.ok(nc.includes('Bitrix24') && nc.includes('não conectado') && nc.includes('O que aconteceu:') && nc.includes('Enquanto isso:'), 'sem Bitrix24 #perfis/conexoes: o Bitrix24 aparece "não conectado", com o que aconteceu e o que continua funcionando');
    await eRefaz(n, () => p.locator('main#tela .dx-nc [data-a="dx.recarregar"]').click());
    c.ok((await texto(n, 'main#tela .dx-nc')).includes('não conectado'), 'sem Bitrix24 #perfis/conexoes: "Testar de novo" sonda de novo');
    await imagem(n, 'perfis-sem-bitrix-conexoes.png');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `sem Bitrix24: sem erro de JavaScript, pedido falho nem violação de CSP — ${problemas.join(' | ')}`);
  } finally { await n.fechar(); console.error = original; }
}

// ───────────── administrador do Bitrix24 com outro perfil: cuida dos outros perfis, não da diretoria ─────────────
// A gestão vem do papel de administrador; dar ou tirar a diretoria e mexer em quem é (ou pode ser) dela é só da diretoria.
async function adminComOutroPerfil() {
  const n = await abrir({ real: true, usuario: 905, papel: 'ADMIN', rota: '#perfis/colaboradores', modulos: MODULOS });
  try {
    const p = n.pagina;
    c.igual(await titulo(n), 'Colaboradores', 'administrador advogado (905): a gestão abre #perfis/colaboradores');
    c.ok(!(await p.$$eval('main#tela .dx-abas a', (l) => l.map((a) => a.textContent.trim()))).includes('Acesso ao Portal'), 'administrador advogado: sem a aba "Acesso ao Portal" (é só da diretoria)');
    c.igual(await p.evaluate(() => fetch('/api/perfis/portal').then((r) => r.status)), 403, 'administrador advogado: /api/perfis/portal responde 403');
    const com = await linhas(n, 'Quem tem acesso');
    const dir = com.find((l) => l.celulas[0].startsWith('Diretoria')), eu = com.find((l) => l.celulas[0].includes('você'));
    c.ok(dir && !dir.acoes.length && dir.celulas[4].includes('Só a diretoria muda o acesso de quem é da diretoria ou não tem perfil.'), 'administrador advogado: na linha da diretoria, nenhum botão, só a explicação');
    c.ok(eu && eu.celulas[0].startsWith('Dra. Beatriz Lopes') && !eu.acoes.length, 'administrador advogado: a própria linha não tem botão');
    c.ok(com.filter((l) => l !== dir && l !== eu).every((l) => l.acoes.some((a) => a.startsWith('perfis.trocar:')) && l.acoes.some((a) => a.startsWith('perfis.bloquear:'))),
      'administrador advogado: os outros perfis continuam com "Trocar perfil" e "Bloquear"');
    const sem = (await linhas(n, 'Usuários do Bitrix24 sem perfil')).find((l) => l.celulas[0].startsWith('Usuário sem perfil'));
    c.ok(sem && sem.acoes.includes('perfis.dar:999') && !sem.acoes.some((a) => a.startsWith('perfis.bloquear:')), 'administrador advogado: quem não tem perfil tem "Dar perfil", sem "Bloquear"');
    await p.click('[data-a="perfis.dar"][data-id="999"]');
    c.igual(await p.$$eval('.dx-modal select[name="perfil"] option', (l) => l.map((o) => o.value).filter(Boolean)), R.INTERNOS.filter((x) => x !== 'diretor'), 'administrador advogado: "Dar perfil" não oferece a diretoria');
    await nao(n);
    // a diretoria bloqueou o 999 sem perfil: ele aparece bloqueado, sem botão para dar perfil nem para desbloquear
    n.db.ins('colaboradores', { bitrix_id: '999', nome: 'Usuário sem perfil', perfil: '', ativo: 0, criado_em: new Date().toISOString(), criado_por: 'Diretoria' });
    await n.ir('#perfis/colaboradores');
    const b = (await linhas(n, 'Quem tem acesso')).find((l) => l.celulas[0].startsWith('Usuário sem perfil'));
    c.ok(b && b.celulas[1] === 'sem perfil' && b.celulas[2].includes('Bloqueado') && !b.acoes.length && b.celulas[4].includes('Só a diretoria'), 'administrador advogado: quem a diretoria bloqueou sem perfil aparece "Bloqueado", sem botão');
    const antes = retrato(n);
    const status = await p.evaluate(() => Promise.all([
      ['/api/perfis/colaborador', { id: '905', perfil: 'diretor' }], ['/api/perfis/colaborador', { id: '999', perfil: 'advogado' }], ['/api/perfis/desbloquear', { id: '999' }], ['/api/perfis/bloquear', { id: '901' }],
    ].map(([u, corpo]) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DX': '1' }, body: JSON.stringify(corpo) }).then((r) => r.status))));
    c.igual(status, [403, 403, 403, 403], 'administrador advogado: pela API, dar a diretoria, liberar quem foi bloqueado sem perfil e bloquear a diretoria são 403');
    c.ok(retrato(n) === antes, 'administrador advogado: as recusas não gravaram nada');
    await imagem(n, 'perfis-admin-advogado-colaboradores.png');
    const problemas = await n.problemas([/status of 403\b/]);
    c.ok(!problemas.length, `administrador advogado: sem erro de JavaScript, pedido falho nem violação de CSP — ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

// A diretoria dá perfil a quem bloqueou sem perfil: a pessoa recebe o perfil e continua bloqueada até ser desbloqueada.
async function bloqueadoSemPerfil() {
  const n = await abrir({ real: true, usuario: 901, rota: '#perfis/colaboradores', modulos: MODULOS,
    antes: async (pagina, t) => t.db.ins('colaboradores', { bitrix_id: '999', nome: 'Usuário sem perfil', perfil: '', ativo: 0, criado_em: new Date().toISOString(), criado_por: 'Diretoria' }) });
  try {
    const p = n.pagina;
    let l = (await linhas(n, 'Quem tem acesso')).find((x) => x.celulas[0].startsWith('Usuário sem perfil'));
    c.ok(l && l.acoes.includes('perfis.dar:999') && l.acoes.includes('perfis.desbloquear:999'), 'real (diretoria): quem foi bloqueado sem perfil tem "Dar perfil" e "Desbloquear"');
    await p.click('[data-a="perfis.dar"][data-id="999"]');
    c.igual(await p.$$eval('.dx-modal select[name="perfil"] option', (x) => x.map((o) => o.value).filter(Boolean)), R.INTERNOS, 'real (diretoria): os seis perfis internos, inclusive a diretoria');
    await p.locator('.dx-modal select[name="perfil"]').selectOption('advogado');
    await eRefaz(n, () => enviar(n));
    c.ok(await avisou(n, 'Usuário sem perfil recebeu o perfil Advogado(a); o acesso continua bloqueado até ser desbloqueado.'), 'real (diretoria): o aviso diz que a pessoa continua bloqueada');
    c.igual(n.db.get("SELECT perfil, ativo FROM colaboradores WHERE bitrix_id = '999'"), { perfil: 'advogado', ativo: 0 }, 'real (diretoria): perfil gravado, bloqueio mantido');
    l = (await linhas(n, 'Quem tem acesso')).find((x) => x.celulas[0].startsWith('Usuário sem perfil'));
    c.ok(l && l.celulas[1] === 'Advogado(a)' && l.acoes.includes('perfis.trocar:999') && l.acoes.includes('perfis.desbloquear:999'), 'real (diretoria): a linha mostra o perfil, com "Trocar perfil" e "Desbloquear"');
    await p.click('[data-a="perfis.desbloquear"][data-id="999"]');
    c.ok((await noModal(n)).includes('volta a entrar no CRM com o perfil Advogado(a)'), 'real (diretoria): "Desbloquear" diz com que perfil a pessoa volta');
    await eRefaz(n, () => sim(n));
    c.ok(await avisou(n, 'Usuário sem perfil voltou a entrar no CRM.') && n.db.get("SELECT ativo FROM colaboradores WHERE bitrix_id = '999'").ativo === 1, 'real (diretoria): desbloqueado, entra como advogado');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `real (diretoria): sem erro de JavaScript, pedido falho nem violação de CSP — ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

// ───────────── texto hostil aparece como texto ─────────────
// Os dois clássicos em cada lugar em que a tela mostra texto vindo de fora: nome e cargo do usuário do Bitrix24, nome guardado no
// CRM de quem saiu do Bitrix24, nome e código da parceira, pasta do Drive renomeada, quem, ação, alvo e detalhe da auditoria, e a
// resposta da BrasilAPI. Nenhum diálogo abre, nenhum elemento nasce do texto, e ele aparece letra por letra.
const HOSTIL = '<img src=x onerror=alert(1)> "><script>alert(1)</script>';
const vezes = (texto, trecho) => String(texto || '').split(trecho).length - 1;
async function textoHostil() {
  const original = Perfis.rede.buscar;
  Perfis.rede.buscar = async (url) => ({ ok: true, status: 200, json: async () => (url.includes('/cnpj/')
    ? { ...RECEITA, razao_social: HOSTIL, nome_fantasia: HOSTIL, logradouro: HOSTIL, email: HOSTIL, qsa: [{ nome_socio: HOSTIL, qualificacao_socio: HOSTIL }] }
    : { cep: '90010000', street: HOSTIL, neighborhood: HOSTIL, city: HOSTIL, state: 'RS' }) });
  let n;
  try {
    n = await abrir({ real: true, usuario: 901, rota: '#perfis/colaboradores', modulos: MODULOS, antes: async (pagina, t) => {
      t.f.usuario({ id: 950, nome: `Ana ${HOSTIL}`, cargo: HOSTIL });
      t.db.ins('colaboradores', { bitrix_id: '951', nome: `Saiu ${HOSTIL}`, perfil: 'advogado', ativo: 1, criado_em: new Date().toISOString(), criado_por: 'Diretoria' });
      t.f.empresa({ nome: `Parceira ${HOSTIL}`, codigo: HOSTIL, termosEm: '2026-01-10T10:00:00-03:00', termosVenc: '2026-01-20' });
      t.f.pastas.get(IDS.drive.Clientes).NAME = `Clientes ${HOSTIL}`;
      t.db.ins('auditoria', { quando: new Date().toISOString(), quem_id: '950', quem_nome: `Ana ${HOSTIL}`, acao: `perfis.${HOSTIL}`, alvo: `colaborador:${HOSTIL}`,
        detalhe: JSON.stringify({ nome: HOSTIL, [HOSTIL]: HOSTIL, vendoComo: { nome: HOSTIL, perfil: 'advogado' } }) });
    } });
    const p = n.pagina;
    // nada nasce do texto: nenhum <img> com onerror, nenhum <script> com o alerta, e todo link da tela é uma rota do CRM
    const intacta = () => p.evaluate(() => !document.querySelector('img[onerror], img[src="x"]') && ![...document.scripts].some((x) => x.textContent.includes('alert(1)'))
      && [...document.querySelectorAll('main#tela a[href]')].every((a) => a.getAttribute('href').startsWith('#perfis')));

    const sem = (await linhas(n, 'Usuários do Bitrix24 sem perfil')).find((l) => l.acoes.includes('perfis.dar:950'));
    c.ok(!!sem && sem.celulas[0].startsWith(`Ana ${HOSTIL}`) && vezes(sem.celulas[0], HOSTIL) === 2, 'texto hostil #perfis/colaboradores: nome e cargo vindos do Bitrix24 aparecem como texto');
    const saiu = (await linhas(n, 'Quem tem acesso')).find((l) => l.acoes.includes('perfis.bloquear:951'));
    c.ok(!!saiu && saiu.celulas[0].startsWith(`Saiu ${HOSTIL}`), 'texto hostil #perfis/colaboradores: o nome guardado no CRM aparece como texto');
    await p.click('[data-a="perfis.dar"][data-id="950"]');
    c.ok((await noModal(n)).includes(`Dar perfil · Ana ${HOSTIL}`), 'texto hostil #perfis/colaboradores: o título de "Dar perfil" mostra o nome como texto');
    await nao(n);
    await p.click('[data-a="perfis.bloquear"][data-id="951"]');
    c.ok((await noModal(n)).includes(`Bloquear o acesso de Saiu ${HOSTIL}?`), 'texto hostil #perfis/colaboradores: a confirmação de "Bloquear" mostra o nome como texto');
    await nao(n);
    c.ok(await semModal(n) && await intacta(), 'texto hostil #perfis/colaboradores: nada nasce do texto');

    await n.ir('#perfis/termos');
    const parceira = (await linhas(n, 'Parceiras')).find((l) => l.celulas[0].startsWith('Parceira '));
    c.ok(!!parceira && parceira.celulas[0].startsWith(`Parceira ${HOSTIL}`) && vezes(parceira.celulas[0], HOSTIL) === 2, 'texto hostil #perfis/termos: nome e código da parceira aparecem como texto');
    await p.click(`[data-a="perfis.vencimento"][data-id="${parceira.acoes[0].split(':')[1]}"]`);
    c.ok((await noModal(n)).includes(`Vencimento dos termos · Parceira ${HOSTIL}`), 'texto hostil #perfis/termos: o título de "Definir vencimento" mostra o nome como texto');
    await nao(n);
    c.ok(await semModal(n) && await intacta(), 'texto hostil #perfis/termos: nada nasce do texto');

    await n.ir('#perfis/auditoria');
    const [reg] = await linhas(n, 'Registros');
    c.ok(reg.celulas[1].startsWith(`Ana ${HOSTIL}`) && reg.celulas[1].includes(`vendo como ${HOSTIL} · Advogado(a)`) && reg.celulas[2].startsWith(`Perfis · ${HOSTIL}`)
      && reg.celulas[3] === `colaborador ${HOSTIL}` && reg.celulas[4].startsWith(`nome: ${HOSTIL}`), 'texto hostil #perfis/auditoria: quem, "vendo como", ação, alvo e detalhe aparecem como texto');
    const opcoes = await p.$$eval('form[data-f="perfis.filtrar"] option', (l) => l.map((o) => o.textContent));
    c.ok(opcoes.includes(`Ana ${HOSTIL}`) && opcoes.includes(`Perfis · ${HOSTIL}`), 'texto hostil #perfis/auditoria: as opções dos filtros mostram o texto como está');
    await p.locator('main#tela tbody tr[data-a="perfis.registro"]').first().click();
    const registro = await noModal(n);
    c.ok(registro.includes(`Ana ${HOSTIL} (id 950)`) && registro.includes(`Perfis · ${HOSTIL} (perfis.${HOSTIL})`) && vezes(registro, HOSTIL) === 8,
      'texto hostil #perfis/auditoria: o registro aberto mostra quem, "vendo como", ação, alvo e cada par do detalhe como texto');
    await p.locator('.dx-modal .dx-modal-x').click();
    await p.locator('form[data-f="perfis.filtrar"] select[name="quem"]').selectOption('950');
    await eRefaz(n, () => p.locator('form[data-f="perfis.filtrar"] button[type=submit]').click());
    c.ok((await endereco(n)).includes('quem=950') && (await linhas(n, 'Registros')).length === 1, 'texto hostil #perfis/auditoria: o filtro pela pessoa de nome hostil funciona');
    c.ok(await semModal(n) && await intacta(), 'texto hostil #perfis/auditoria: nada nasce do texto');

    await n.ir('#perfis/estrutura');
    const pasta = (await linhas(n, 'Pastas do Drive')).find((l) => primeira(l.celulas[0]) === 'Clientes');
    c.ok(!!pasta && pasta.celulas[2] === `no Bitrix24 se chama "Clientes ${HOSTIL}"`, 'texto hostil #perfis/estrutura: o nome da pasta no Drive aparece como texto');
    c.ok(await intacta(), 'texto hostil #perfis/estrutura: nada nasce do texto');

    await n.ir('#perfis/consultas');
    await p.locator('form[data-f="perfis.cnpj"] input[name="n"]').fill('11.222.333/0001-81');
    await p.locator('form[data-f="perfis.cnpj"] button[type=submit]').click();
    c.ok(await comTexto(n, '#perfis-cnpj', HOSTIL) && vezes(await texto(n, '#perfis-cnpj'), HOSTIL) === 6, 'texto hostil #perfis/consultas: razão social, fantasia, contato, endereço e sócio vindos da BrasilAPI aparecem como texto');
    await p.locator('form[data-f="perfis.cep"] input[name="n"]').fill('90010-000');
    await p.locator('form[data-f="perfis.cep"] button[type=submit]').click();
    c.ok(await comTexto(n, '#perfis-cep', HOSTIL) && vezes(await texto(n, '#perfis-cep'), HOSTIL) === 3, 'texto hostil #perfis/consultas: rua, bairro e cidade vindos da BrasilAPI aparecem como texto');
    c.ok(await intacta(), 'texto hostil #perfis/consultas: nada nasce do texto');
    await imagem(n, 'perfis-texto-hostil-consultas.png');

    c.ok(!n.erros.some((e) => e.startsWith('diálogo nativo')), 'texto hostil: nenhum diálogo abriu');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `texto hostil: sem erro de JavaScript, pedido falho nem violação de CSP — ${problemas.join(' | ')}`);
  } finally {
    Perfis.rede.buscar = original;
    if (n) await n.fechar();
  }
}

// O 999 não tem perfil: não entra no CRM, e a API do módulo também o recusa.
async function semPerfil() {
  const n = await abrir({ real: true, usuario: 999, rota: '#perfis', modulos: MODULOS });
  try {
    const p = n.pagina;
    c.ok((await p.locator('body').innerText()).includes('Sem acesso') && !(await quantos(n, 'nav#menu')) && !(await quantos(n, 'main#tela')), 'sem perfil (999): o CRM mostra "Sem acesso", sem menu e sem tela');
    const status = await p.evaluate(() => Promise.all(['/api/perfis/painel', '/api/perfis/painel?aba=colaboradores', '/api/perfis/auditoria-exportar', '/api/perfis/cep?n=90010000'].map((u) => fetch(u).then((r) => r.status))));
    c.igual(status, [403, 403, 403, 403], 'sem perfil (999): a API do módulo responde 403');
    const post = await p.evaluate(() => fetch('/api/perfis/colaborador', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DX': '1' }, body: JSON.stringify({ id: '999', perfil: 'diretor' }) }).then((r) => r.status));
    c.igual(post, 403, 'sem perfil (999): dar a diretoria a si mesmo pela API é 403');
    c.igual(n.db.get("SELECT COUNT(*) AS n FROM colaboradores WHERE bitrix_id = '999'").n, 0, 'sem perfil (999): nada foi gravado');
    const problemas = await n.problemas([/pedido falhou|403/]);
    c.ok(!problemas.length, `sem perfil (999): sem erro de JavaScript nem violação de CSP — ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

// ───────────── quem não é da diretoria não tem a tela ─────────────
async function semAcesso(usuario, perfil) {
  const n = await abrir({ real: true, usuario, rota: '#perfis', modulos: MODULOS });
  try {
    const p = n.pagina;
    c.ok((await texto(n, 'main#tela')).includes('Esta tela não está disponível') && (await texto(n, 'main#tela')).includes('O seu perfil não tem acesso a #perfis'), `${perfil} (${usuario}): #perfis diz que o perfil não tem acesso`);
    c.ok(!(await texto(n, 'nav#menu')).includes('Perfis e permissões'), `${perfil} (${usuario}): o menu não mostra "Perfis e permissões"`);
    const status = await p.evaluate(() => Promise.all(['/api/perfis/painel', '/api/perfis/painel?aba=auditoria', '/api/perfis/auditoria-exportar'].map((u) => fetch(u).then((r) => r.status))));
    c.igual(status, [403, 403, 403], `${perfil} (${usuario}): a API do módulo responde 403`);
    const post = await p.evaluate(() => fetch('/api/perfis/bloquear', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DX': '1' }, body: JSON.stringify({ id: '901' }) }).then((r) => r.status));
    c.igual(post, 403, `${perfil} (${usuario}): bloquear pela API também é 403`);
    c.igual(n.db.get("SELECT ativo FROM colaboradores WHERE bitrix_id = '901'").ativo, 1, `${perfil} (${usuario}): nada foi gravado`);
    const problemas = await n.problemas([/pedido falhou|403/]);
    c.ok(!problemas.length, `${perfil} (${usuario}): sem erro de JavaScript nem violação de CSP — ${problemas.join(' | ')}`);
  } finally { await n.fechar(); }
}

(async () => {
  try {
    await diretoria();
    await acessos();
    await vazio();
    await semBitrix();
    await adminComOutroPerfil();
    await bloqueadoSemPerfil();
    await textoHostil();
    await semAcesso(905, 'advogado');
    await semAcesso(902, 'coord_tecnico');
    await semAcesso(903, 'coord_adm');
    await semAcesso(904, 'financeiro');
    await semAcesso(906, 'comercial');
    await semPerfil();
  } catch (e) {
    c.ok(false, `o roteiro parou: ${e.stack || e.message}`);
  }
  // Auditoria do front: no celular (390 × 844) a tela não pode rolar de lado (etiqueta, botão ou grade que passava da borda).
  try {
    const cel = await abrir({ persona: 901, rota: '#perfis/permissoes', modulos: MODULOS, largura: 390, altura: 844 });
    try {
      c.igual(await cel.rolagemDeLado(['#perfis/permissoes', '#perfis/colaboradores', '#perfis/termos', '#perfis/parametros', '#perfis/auditoria', '#perfis/estrutura', '#perfis/consultas', '#perfis/conexoes', '#perfis/portal']), [], 'celular 390 × 844: nenhuma rota da tela rola de lado');
      c.ok(cel.semErros(), 'celular 390 × 844: sem erro de JavaScript: ' + cel.erros.join(' | '));
    } finally { await cel.fechar(); }
  } catch (e) { c.ok(false, `celular: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  c.fim();
})();
