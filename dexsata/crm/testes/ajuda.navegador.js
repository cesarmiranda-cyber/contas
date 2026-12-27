'use strict';
// Roteiro de navegador da tela #ajuda: cada perfil vê o passo a passo das telas do menu dele, todo tópico abre, a busca acha,
// "Abrir esta tela" leva à tela, nada estoura em janela estreita.   node crm/testes/ajuda.navegador.js
require('./relogio');
const { abrir, conferidor } = require('./navegador');
const Demo = require('../demo');
const c = conferidor();
const PESSOAS = { diretor: 901, coord_tecnico: 902, coord_adm: 903, financeiro: 904, advogado: 905, comercial: 906 };

(async () => {
  const n = await abrir({ persona: 901, rota: '#ajuda', montar: { demo: { criar: (o) => Demo.criar(o) } } });
  const p = n.pagina, ir = async (r) => { await p.evaluate((x) => { location.hash = x; }, r); await p.waitForTimeout(60); await n.pronto(); };
  const corpo = () => p.evaluate(() => document.querySelector('main#tela').innerText);
  try {
    for (const [perfil, id] of Object.entries(PESSOAS)) {
      await p.goto(`${n.url}/?demo=1&persona=${id}#ajuda`); await n.pronto();
      const menu = await p.$$eval('#menu .dx-mi', (l) => l.map((a) => a.dataset.m).filter((r) => r !== 'ajuda'));
      const topicos = await p.$$eval('.ajuda-lista a', (l) => l.map((a) => a.getAttribute('href')));
      c.ok(topicos.length >= menu.length, `${perfil}: ${topicos.length} tópicos para ${menu.length} telas`);
      const destinos = new Set();
      for (const t of topicos) {
        await ir(t);
        const r = await p.evaluate(() => { const m = document.querySelector('main#tela'), b = Array.from(m.querySelectorAll('a')).find((a) => a.textContent.trim() === 'Abrir esta tela'); return { guias: m.querySelectorAll('.ajuda-passos').length, passos: m.querySelectorAll('.ajuda-passos li').length, href: b && b.getAttribute('href'), texto: m.innerText, cabe: document.documentElement.scrollWidth <= window.innerWidth }; });
        if (r.href) destinos.add(r.href.slice(1).split('/')[0]);
        c.ok(r.guias > 0 && r.passos >= r.guias && !/\[\[|\]\]|undefined|\[object/.test(r.texto) && r.cabe, `${perfil}: ${t} abre com os passos`);
      }
      c.igual([...menu].filter((m) => !destinos.has(m)), [], `${perfil}: toda tela do menu tem passo a passo`);
      c.igual([...destinos].filter((m) => !menu.includes(m)), [], `${perfil}: nenhum passo a passo de tela que não abre`);
      if (perfil === 'advogado') {
        await ir('#ajuda/pastas'); const t = await corpo();
        c.ok(t.includes('Conferir a pasta') && !t.includes('Distribuir ou trocar o advogado'), 'advogado: só as ações dele na pasta');
        await ir('#ajuda/portal'); c.ok((await corpo()).includes('Este passo a passo não existe'), 'advogado: tópico de outro perfil não abre');
      }
    }
    await p.goto(`${n.url}/?demo=1&persona=901#ajuda`); await n.pronto();
    await p.fill('.ajuda-busca input', 'usuario parceira'); await p.press('.ajuda-busca input', 'Enter'); await p.waitForTimeout(80); await n.pronto();
    c.ok((await corpo()).includes('Criar o usuário de uma parceira'), 'busca sem acento acha o passo a passo');
    await ir('#ajuda?busca=zzzz'); c.ok((await corpo()).includes('Nenhum passo a passo encontrado'), 'busca sem resultado avisa');
    await ir('#ajuda?busca=%3Cimg%20src%3Dx%3E'); c.ok((await p.locator('main#tela img').count()) === 0, 'o texto buscado não vira HTML');
    await ir('#ajuda/portal'); await p.getByRole('link', { name: 'Abrir esta tela' }).click(); await p.waitForTimeout(80); await n.pronto();
    c.igual(await p.evaluate(() => location.hash), '#perfis/portal', '"Abrir esta tela" leva à aba certa');
    const S = process.env.DX_IMAGENS;
    await p.setViewportSize({ width: 390, height: 800 });
    for (const r of ['#ajuda', '#ajuda/prazos']) { await ir(r); c.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${r}: cabe em 390 px`); }
    await p.setViewportSize({ width: 1366, height: 900 });
    if (S) for (const [r, f] of [['#ajuda', 'indice'], ['#ajuda/pastas', 'pastas']]) { await ir(r); await p.screenshot({ path: `${S}/ajuda-${f}.png` }); }
    const erros = await n.problemas(); c.ok(!erros.length, `sem erro no navegador ${erros.join(' | ')}`);
  } finally { await n.fechar(); }
  c.fim();
})().catch((e) => { console.error(e); process.exit(1); });
