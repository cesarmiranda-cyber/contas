'use strict';
// Relógio falso dos roteiros de navegador:  DX_RELOGIO=2027-01-04T13:00:00Z node crm/testes/<módulo>.navegador.js
// Carregado no topo de crm/testes/navegador.js (e de base.navegador.js, que abre o Chromium por conta própria). Sem DX_RELOGIO
// não faz nada. Com ela, o "agora" do processo do roteiro (o servidor em memória, o exemplo, o Bitrix24 de mentira e as contas do
// próprio roteiro) e o de cada página do Chromium começam nesse instante e andam juntos dali, pelo mesmo deslocamento: como numa
// máquina cujo relógio marcasse esse dia. Só o "agora" muda (Date sem argumento ou chamado como função, Date.now e
// Intl.DateTimeFormat#format e #formatToParts sem data); datas com argumento, temporizadores e performance.now ficam como são.
// O page.clock do Playwright não serve para isto: a cada documento novo a página volta ao instante em que ele foi instalado.
// (O roteiro que instala o page.clock por conta própria, como base.navegador.js, parte do instante deslocado.)

// Troca o Date do lugar onde roda pelo deslocado. Roda no Node e, por addInitScript, em cada documento do Chromium: por isso não
// usa nada de fora da função. Uma vez só por lugar (a segunda chamada não desloca de novo).
function deslocar(desloc) {
  const Real = globalThis.Date;
  if (Object.prototype.hasOwnProperty.call(Real, '__dxDeslocamento')) return;
  const agora = () => Real.now() + desloc;
  const Falso = function Date(...args) {
    if (new.target === undefined) return new Real(agora()).toString();
    return Reflect.construct(Real, args.length ? args : [agora()], new.target);
  };
  Falso.prototype = Real.prototype;                   // instanceof, métodos e Date.prototype continuam os de sempre
  Object.defineProperty(Falso, 'length', { value: 7 });
  for (const [nome, valor] of [['now', function now() { return agora(); }], ['parse', Real.parse], ['UTC', Real.UTC]]) {
    Object.defineProperty(Falso, nome, { value: valor, writable: true, configurable: true });
  }
  Object.defineProperty(Falso, '__dxDeslocamento', { value: desloc });
  globalThis.Date = Falso;
  const P = Intl.DateTimeFormat.prototype;
  const format = Object.getOwnPropertyDescriptor(P, 'format');
  Object.defineProperty(P, 'format', {
    configurable: true, enumerable: format.enumerable,
    get() { const f = format.get.call(this); return (d) => f(d === undefined ? agora() : d); },
  });
  const partes = P.formatToParts;
  Object.defineProperty(P, 'formatToParts', { configurable: true, writable: true, value: function formatToParts(d) { return partes.call(this, d === undefined ? agora() : d); } });
}

// Cada contexto do Chromium (navegador.newContext ou navegador.newPage) recebe o mesmo deslocamento antes da primeira página.
function noChromium(desloc) {
  const { chromium } = require('playwright');
  if (chromium.launch.__dxDeslocamento !== undefined) return;
  const lancar = chromium.launch.bind(chromium);
  const launch = async (...a) => {
    const navegador = await lancar(...a);
    const preparados = new WeakSet();
    const preparar = async (ctx) => { if (preparados.has(ctx)) return; preparados.add(ctx); await ctx.addInitScript(deslocar, desloc); };
    const novoContexto = navegador.newContext.bind(navegador), novaPagina = navegador.newPage.bind(navegador);
    navegador.newContext = async (...b) => { const ctx = await novoContexto(...b); await preparar(ctx); return ctx; };
    navegador.newPage = async (...b) => { const pagina = await novaPagina(...b); await preparar(pagina.context()); return pagina; };
    return navegador;
  };
  Object.defineProperty(launch, '__dxDeslocamento', { value: desloc });
  chromium.launch = launch;
}

// O deslocamento que DX_RELOGIO pede (0 sem a variável); instante que não se lê é erro de quem chamou.
function deslocamentoDe(texto, agora = Date.now()) {
  if (texto === undefined || texto === '') return 0;
  const alvo = Date.parse(texto);
  if (Number.isNaN(alvo)) throw new Error(`DX_RELOGIO: "${texto}" não é um instante (ex.: 2027-01-04T13:00:00Z).`);
  return alvo - agora;
}

let deslocamento = 0;
if (process.env.DX_RELOGIO) {
  try { deslocamento = deslocamentoDe(process.env.DX_RELOGIO); } catch (e) { console.error(e.message); process.exit(2); }
  deslocar(deslocamento);           // antes do Playwright: ele e o resto do processo já nascem no relógio deslocado
  noChromium(deslocamento);
  const brasilia = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'full', timeStyle: 'short' }).format();
  console.error(`(relógio falso, DX_RELOGIO) agora = ${new Date().toISOString()} · Brasília ${brasilia}`);
}

module.exports = { deslocar, deslocamentoDe, deslocamento };
