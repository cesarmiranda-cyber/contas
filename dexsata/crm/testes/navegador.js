'use strict';
// Ajudante dos roteiros de navegador (crm/testes/<módulo>.navegador.js) e ferramenta de imagem.
// Sobe o CRM em memória, abre a tela no Chromium como uma persona do modo de exemplo e junta as verificações.
// Nada aqui fala com o Bitrix24 de verdade: o modo de exemplo usa os dados de crm/demo.js e o modo "real"
// usa um Bitrix24 de mentira vazio (é como o CRM do cliente está hoje).
// Outro dia: DX_RELOGIO=2027-01-04T13:00:00Z node crm/testes/<módulo>.navegador.js — servidor, exemplo, roteiro e Chromium andam juntos nesse relógio (relogio.js); sem a variável, nada muda.
//
//   const { abrir, conferidor, pdfMinimo, wordMinimo } = require('./navegador');
//   const c = conferidor();
//   const n = await abrir({ persona: 905, rota: '#prazos', modulos: ['prazos'] });   // real: true → CRM sem dados de exemplo (Bitrix24 de mentira)
//     modulos: carrega só esses módulos do servidor, só essas telas e só essas extensões do exemplo (as dos vizinhos, talvez pela metade, ficam de fora)
//     real + usuario: 905 → entra como esse colaborador de teste (cabeçalhos do Gateway);  real + como: 'advogado' → diretoria vendo como outro perfil
//     antes: async (pagina, t) => { t.f.novo(…) }  prepara o Bitrix24 de mentira antes de a tela carregar
//     (ou pagina.route('**/api/prazos/**', …) para responder à tela com um JSON de rascunho antes de a rota existir)
//   c.ok((await n.pagina.locator('main#tela h1').first().innerText()).includes('Meus prazos'), 'título da tela');
//   await n.ir('#prazo/12');                       // navega e espera a tela terminar de desenhar
//   await n.pagina.click('[data-a="prazo.reagendar"]');
//   await n.pronto();                              // espera a tela (depois de uma ação que recarrega)
//   const d = await n.baixar(() => n.pagina.click('[data-a="prazos.exportar"]'));   // → { nome, bytes }
//   await n.escolherArquivo(() => n.pagina.click('[data-a="prazo.anexar"]'), { nome: 'protocolo.pdf', bytes: pdfMinimo() });
//   await n.imagem('/tmp/…/prazos.png');           // a tela inteira (a casca rola por dentro; fullPage sozinho não pega)
//   await n.imagem('/tmp/…/prazos-janela.png', { janela: true });   // só a janela, no tamanho de agora, sem esticar: a imagem da
//                                                  // tela inteira estica a janela e esconde defeito de altura (veja em 1366 × 600)
//   await n.largura(1070);                         // muda a largura da janela e espera a tela se rearrumar (depois: n.imagem de novo)
//   await n.largura(1366, 600);                    // largura e altura (janela de notebook dentro do Bitrix24)
//   c.ok(n.semErros(), 'sem erro de JavaScript nem violação de CSP: ' + n.erros.join(' | '));
//   await n.fechar();
//   c.fim();                                       // imprime "N verificações, M falhas" e marca o código de saída
//
//   fotografar(pagina, caminho, { janela })        // a imagem de n.imagem para uma página do Playwright aberta por outro caminho
//
// Só imagem, pela linha de comando:
//   node crm/testes/navegador.js --persona 905 --rota '#prazos' --saida /caminho/x.png
//        [--largura 1500] [--altura 950] [--janela] [--real] [--usuario 905] [--como advogado] [--modulos prazos,prazo] [--clicar 'seletor']... [--esperar 300]
//        [--tolerar 'expressão regular']...       mensagem esperada que não conta como PROBLEMA (sai como "tolerado:"), ex.: o console do
//                                                  Chromium num 404 que a tela espera: --real --usuario 905 --rota '#pasta/1001' --tolerar 'status of 404'
require('./relogio');                // primeiro: com DX_RELOGIO, tudo o que o roteiro carrega e calcula depois já nasce no relógio deslocado
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ESPERA = 20000;

// PDF e Word mínimos que passam nas conferências de D.pdf e D.word (assinatura e extensão).
const pdfMinimo = (texto = 'Documento de teste') => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]>>endobj\n% ${texto}\ntrailer<</Root 1 0 R>>\n%%EOF\n`, 'latin1');
const wordMinimo = () => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0x00, 0x00]), Buffer.alloc(120, 0x20)]);

// Enquanto as telas são escritas ao mesmo tempo, o arquivo da tela vizinha pode estar pela metade e derrubaria a conferência
// de erros de JavaScript. Com a lista de módulos, o navegador recebe a casca e só as telas citadas (cópia numa pasta temporária).
function publicoSo(nomes) {
  const origem = path.join(__dirname, '..', 'public');
  const destino = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-publico-'));
  for (const d of fs.readdirSync(origem, { withFileTypes: true })) if (d.isFile()) fs.copyFileSync(path.join(origem, d.name), path.join(destino, d.name));
  fs.mkdirSync(path.join(destino, 'telas'));
  for (const nome of nomes) {
    const arquivo = path.join(origem, 'telas', `${nome}.js`);
    if (fs.existsSync(arquivo)) fs.copyFileSync(arquivo, path.join(destino, 'telas', `${nome}.js`));
  }
  return destino;
}

// Depois de mudar o tamanho da janela, o desenho só fica pronto alguns quadros adiante.
async function assentar(pagina) {
  await pagina.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  await pagina.waitForTimeout(60);
}

// Imagem de uma página do Playwright (n.imagem é esta; base.navegador.js usa direto, com a página dele).
// Padrão: a tela inteira. A casca tem a altura da janela e rola por dentro, então a janela é esticada até caber tudo.
// Bloco que rola por conta própria (tabela alta, quadro, conversa) aparece como a pessoa vê: com a rolagem dele. Para isso, durante
// a foto, a altura máxima de cada um fica presa no valor de agora: a da tabela (70vh) cresceria junto com a janela esticada, e a
// página longa nunca caberia nas 5 voltas. Depois da foto tudo volta: a janela e o estilo de cada bloco.
// { janela: true }: só a janela, no tamanho de agora, sem esticar.
async function fotografar(pagina, caminho, op = {}) {
  fs.mkdirSync(path.dirname(caminho), { recursive: true });
  await assentar(pagina);
  if (op.janela) { await pagina.screenshot({ path: caminho }); return caminho; }
  const janela = pagina.viewportSize();
  await pagina.evaluate(() => {
    const presos = [];
    for (const el of document.querySelectorAll('*')) {
      const c = getComputedStyle(el);
      if (!/^(auto|scroll|overlay)$/.test(c.overflowY) || c.maxHeight === 'none') continue;
      presos.push({ el, valor: el.style.getPropertyValue('max-height'), prioridade: el.style.getPropertyPriority('max-height'), semEstilo: !el.hasAttribute('style') });
      el.style.setProperty('max-height', c.maxHeight, 'important');           // 70vh já vem em px no estilo calculado
    }
    window.__dxFoto = presos;
  });
  try {
    for (let volta = 0; volta < 5; volta += 1) {
      const sobra = await pagina.evaluate(() => {
        const presos = new Set((window.__dxFoto || []).map((p) => p.el));
        const falta = (el) => (el ? Math.max(0, el.scrollHeight - el.clientHeight) : 0);
        let maior = Math.max(falta(document.scrollingElement), falta(document.querySelector('main#tela')));
        // o corpo do modal acompanha a altura da janela: cresce até caber tudo (quem tem altura máxima própria fica com a rolagem dele)
        for (const modal of document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"]')) {
          for (const el of [modal, ...modal.querySelectorAll('*')]) {
            if (presos.has(el)) continue;
            const rolagem = getComputedStyle(el).overflowY;
            if (rolagem === 'auto' || rolagem === 'scroll') maior = Math.max(maior, falta(el));
          }
        }
        return maior;
      });
      if (sobra < 2) break;
      const atual = pagina.viewportSize();
      if (atual.height >= 16000) break;
      await pagina.setViewportSize({ width: atual.width, height: Math.min(atual.height + sobra + (volta ? 0 : 8), 16000) });
      await assentar(pagina);
    }
    await pagina.screenshot({ path: caminho });
  } finally {
    await pagina.evaluate(() => {
      for (const p of window.__dxFoto || []) {
        if (p.valor) p.el.style.setProperty('max-height', p.valor, p.prioridade); else p.el.style.removeProperty('max-height');
        if (p.semEstilo && !p.el.getAttribute('style')) p.el.removeAttribute('style');
      }
      delete window.__dxFoto;
    }).catch(() => {});
    const depois = pagina.viewportSize();
    if (depois.height !== janela.height || depois.width !== janela.width) { await pagina.setViewportSize(janela); await assentar(pagina); }
  }
  return caminho;
}

async function abrir(o = {}) {
  const { persona, como, usuario, real = false, largura = 1500, altura = 950, modulos, relogio, antes } = o;
  // Só aqui: quem usa só fotografar ou lerOpcoes (base.navegador.js, base.test.js) não carrega o servidor do CRM.
  const { montar, USUARIOS } = require('./apoio');
  const rota = String(o.rota || '').replace(/^#/, '');
  const { chromium } = require('playwright');
  const publico = modulos ? publicoSo(o.telas || modulos) : null;
  const limpar = () => { if (publico) fs.rmSync(publico, { recursive: true, force: true }); };
  // dev: true → pedido sem cabeçalho do Gateway entra como administrador (diretoria), que é quem pode ligar o exemplo e as personas.
  let t;
  try {
    // Com a lista de módulos, o exemplo roda só as extensões desses módulos (crm/demo/<m>.js): a do vizinho pode estar pela metade.
    let demo = null;
    if (modulos && !real) {
      let Demo;
      try { Demo = require('../demo'); } catch (e) { throw new Error(`os dados de exemplo (crm/demo.js) ainda não carregam — ${String(e.message).split('\n')[0]}. Enquanto isso, confira a tela com real: true.`); }
      demo = { criar: (op) => Demo.criar({ ...op, extensoes: o.extensoes || modulos }) };
    }
    // Com usuario (só no modo real): o navegador manda os cabeçalhos que o Gateway mandaria para esse colaborador de teste (901–910, 999).
    t = await montar({ dev: !usuario, ...(modulos ? { modulos, pastas: { publico } } : {}), ...(demo ? { demo } : {}), ...(relogio ? { relogio } : {}), ...(o.montar || {}) });
  } catch (e) { limpar(); throw e; }
  let navegador;
  try {
    // Sem isto, nesta máquina os campos de data saem em formato americano e nome de arquivo com acento vira "download".
    const ambiente = { ...process.env, LANGUAGE: 'pt_BR' };
    if (!/utf-?8/i.test(process.env.LC_ALL || process.env.LC_CTYPE || process.env.LANG || '')) ambiente.LC_ALL = 'C.UTF-8';
    navegador = await chromium.launch({ args: ['--no-proxy-server', '--lang=pt-BR'], env: ambiente });
    const conhecido = usuario ? USUARIOS.find((u) => u.id === String(usuario)) : null;
    const identidade = usuario ? { 'x-vibe-user-id': String(usuario), 'x-vibe-user-role': o.papel || 'MEMBER', ...(conhecido ? { 'x-vibe-user-name-encoded': encodeURIComponent(conhecido.nome) } : {}) } : null;
    const contexto = await navegador.newContext({ viewport: { width: largura, height: altura }, acceptDownloads: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', ...(identidade ? { extraHTTPHeaders: identidade } : {}) });
    const pagina = await contexto.newPage();
    const erros = [];
    pagina.on('pageerror', (e) => erros.push(`exceção: ${e.message}`));
    pagina.on('console', (m) => { if (m.type() === 'error') erros.push(`console: ${m.text()}`); });
    pagina.on('requestfailed', (r) => { if (!/ERR_ABORTED/.test((r.failure() || {}).errorText || '')) erros.push(`pedido falhou: ${r.method()} ${new URL(r.url()).pathname}`); });
    pagina.on('dialog', (d) => { erros.push(`diálogo nativo (${d.type()}): ${d.message()}`); d.dismiss().catch(() => {}); });
    await pagina.addInitScript(() => {
      window.__csp = [];
      document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
    });

    const pronto = async () => {
      try { await pagina.waitForFunction(() => document.body && document.body.dataset.pronto === '1', null, { timeout: ESPERA }); }
      catch { throw new Error(`a tela não terminou de desenhar em ${ESPERA / 1000} s (rota ${await pagina.evaluate(() => location.hash)})${real ? '' : ' — os dados de exemplo (crm/demo.js) existem e carregam?'}`); }
    };
    // antes(pagina): roda antes de a tela carregar — serve para preparar o Bitrix24 de mentira (modo real) ou interceptar pedidos (pagina.route).
    if (antes) await antes(pagina, t);
    const consulta = new URLSearchParams();
    if (!real) consulta.set('demo', '1');
    if (!real && persona) consulta.set('persona', String(persona));
    if (como) consulta.set('como', String(como));
    await pagina.goto(`${t.url}/?${consulta}${rota ? `#${rota}` : ''}`);
    await pronto();

    const n = {
      pagina, erros, pronto, app: t.app, url: t.url, f: t.f, db: t.db,
      // Vai para outra rota (ou refaz a atual) e espera a tela terminar.
      async ir(destino) {
        const alvo = String(destino || '').replace(/^#/, '');
        await pagina.evaluate((h) => {
          document.body.dataset.pronto = '0';
          if (location.hash.replace(/^#/, '') === h) window.DX.recarregar(); else location.hash = h;
        }, alvo);
        await pronto();
      },
      // Erros de JavaScript, pedidos que falharam, diálogos nativos e violações de CSP. tolerados: expressões regulares a ignorar.
      async problemas(tolerados = []) {
        const csp = await pagina.evaluate(() => window.__csp || []).catch(() => []);
        return [...erros, ...csp.map((v) => `CSP: ${v}`)].filter((e) => !tolerados.some((r) => r.test(e)));
      },
      semErros(tolerados = []) { return !erros.filter((e) => !tolerados.some((r) => r.test(e))).length; },
      // Dispara um download (clique num botão que chama DX.baixar ou DX.csv) e devolve o arquivo.
      async baixar(acao) {
        const [d] = await Promise.all([pagina.waitForEvent('download', { timeout: ESPERA }), acao()]);
        return { nome: d.suggestedFilename(), bytes: fs.readFileSync(await d.path()) };
      },
      // Responde ao seletor de arquivo aberto por DX.arquivo.
      async escolherArquivo(acao, { nome, bytes, tipo = 'application/pdf' }) {
        const [seletor] = await Promise.all([pagina.waitForEvent('filechooser', { timeout: ESPERA }), acao()]);
        await seletor.setFiles({ name: nome, mimeType: tipo, buffer: bytes });
      },
      // Muda a largura da janela (por exemplo 1070; com a altura também, 1366 × 600) e espera a tela se rearrumar.
      async largura(px, alturaPx) {
        await pagina.setViewportSize({ width: px, height: alturaPx || pagina.viewportSize().height });
        await assentar(pagina);
      },
      // Rotas em que a área da tela (ou o documento) rola de lado na janela de agora: [] quando nenhuma. Ex.: no celular,
      // await n.largura(390, 844); c.igual(await n.rolagemDeLado(['#pastas', '#pasta/1001']), [], 'celular: nada rola de lado')
      async rolagemDeLado(rotas) {
        const saida = [];
        for (const r of rotas) {
          await n.ir(r);
          await assentar(pagina);
          const m = await pagina.evaluate(() => {
            const main = document.querySelector('main#tela'), doc = document.scrollingElement;
            return { tela: main ? main.scrollWidth - main.clientWidth : 0, doc: doc.scrollWidth - doc.clientWidth };
          });
          if (m.tela > 1 || m.doc > 1) saida.push(`${r} (tela +${m.tela}px, documento +${m.doc}px)`);
        }
        return saida;
      },
      // Imagem da tela inteira (com { janela: true }, só a janela): veja fotografar, no começo do arquivo.
      imagem: (caminho, op) => fotografar(pagina, caminho, op),
      async fechar() { await navegador.close().catch(() => {}); await t.fechar(); limpar(); },
    };
    return n;
  } catch (e) {
    if (navegador) await navegador.close().catch(() => {});
    await t.fechar();
    limpar();
    throw e;
  }
}

// Junta as verificações de um roteiro e fecha com a linha que o orquestrador lê.
function conferidor() {
  let total = 0;
  const falhas = [];
  return {
    ok(condicao, descricao) { total += 1; if (!condicao) { falhas.push(descricao); console.log(`FALHA: ${descricao}`); } return Boolean(condicao); },
    // Texto, número e booleano por identidade; lista e objeto pelo conteúdo.
    igual(obtido, esperado, descricao) {
      const mesmo = obtido === esperado || (obtido !== null && esperado !== null && typeof obtido === 'object' && typeof esperado === 'object' && JSON.stringify(obtido) === JSON.stringify(esperado));
      return this.ok(mesmo, `${descricao} (esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)})`);
    },
    get falhas() { return falhas.slice(); },
    fim() { console.log(`${total} verificações, ${falhas.length} falhas`); if (falhas.length) process.exitCode = 1; return falhas.length; },
  };
}

const USO = "Uso: node crm/testes/navegador.js --persona 905 --rota '#prazos' --saida /caminho/x.png [--largura 1500] [--altura 950] [--janela] [--real [--usuario 905 | --como advogado]] [--modulos a,b] [--clicar 'seletor']... [--esperar 300] [--tolerar 'expressão regular']...";

// As opções da linha de comando, à parte para o teste conferir sem abrir navegador. --real, --janela: sem valor;
// --clicar e --tolerar: podem repetir (--tolerar vira RegExp; sem expressão seria tolerar tudo, então é erro).
function lerOpcoes(argv) {
  const o = { clicar: [], tolerar: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const chave = argv[i];
    if (chave === '--real' || chave === '--janela') o[chave.slice(2)] = true;
    else if (chave === '--clicar') o.clicar.push(argv[i += 1]);
    else if (chave === '--tolerar') {
      const texto = argv[i += 1];
      if (texto == null || texto === '') throw new Error('--tolerar precisa de uma expressão regular depois (ex.: --tolerar "status of 404").');
      try { o.tolerar.push(new RegExp(texto)); } catch (e) { throw new Error(`--tolerar: "${texto}" não é uma expressão regular válida (${e.message}).`); }
    } else if (chave.startsWith('--')) o[chave.slice(2)] = argv[i += 1];
  }
  return o;
}

async function linhaDeComando(argv) {
  let o;
  try { o = lerOpcoes(argv); } catch (e) { console.error(`ERRO: ${e.message}\n${USO}`); process.exitCode = 2; return; }
  if (!o.saida) { console.error(USO); process.exitCode = 2; return; }
  const n = await abrir({ persona: o.persona, como: o.como, usuario: o.usuario, rota: o.rota, real: o.real, largura: Number(o.largura) || 1500, altura: Number(o.altura) || 950, modulos: o.modulos ? o.modulos.split(',') : undefined });
  try {
    for (const seletor of o.clicar) { await n.pagina.click(seletor, { timeout: ESPERA }); await n.pronto(); }
    if (o.esperar) await n.pagina.waitForTimeout(Number(o.esperar));
    console.log(`imagem: ${await n.imagem(o.saida, { janela: !!o.janela })}`);
    const todos = await n.problemas();
    const problemas = await n.problemas(o.tolerar);
    for (const p of todos) console.log(`${problemas.includes(p) ? 'PROBLEMA' : 'tolerado'}: ${p}`);
    if (problemas.length) process.exitCode = 1;
  } finally { await n.fechar(); }
}

module.exports = { abrir, conferidor, pdfMinimo, wordMinimo, fotografar, lerOpcoes };

if (require.main === module) linhaDeComando(process.argv.slice(2)).catch((e) => { console.error(`ERRO: ${e.message}`); process.exitCode = 1; });
