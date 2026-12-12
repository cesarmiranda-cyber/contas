'use strict';
// Apoio dos testes: sobe um CRM de verdade (criarApp) numa porta livre, com banco em memória e os colaboradores
// 901–910 já com perfil. Se o teste não trouxer o próprio Bitrix24, entra o de mentira, com os mesmos usuários e duas parceiras.
//
//   const t = await montar({ relogio, demo, modulosExtras, bitrix });       // tudo opcional; o resto das opções vai para criarApp
//   const t = await montar({ modulos: ['prazos', 'prazo'] });               // carrega de crm/modulos só os módulos citados
//   t.get(caminho, { usuario = 901, papel, demo, como, persona, cabecalhos }) → { status, corpo, cabecalhos, bytes }
//   t.post(caminho, corpo, { …, semXDX, tipo })        t.pedir(metodo, caminho, { …, corpo })
//   t.rotina('modulo.nome')    roda a rotina agora e espera (erro incluído)
//   t.f · t.db · t.app · t.url · t.empresas (nome → id, no Bitrix24 de mentira) · await t.fechar()
//
// No app de teste as rotinas não rodam sozinhas (em produção rodam depois do primeiro pedido e a cada intervalo): rodando
// por baixo, a rotina de um módulo mexeria nos dados do teste de outro, em momento que ninguém controla. O teste roda a sua
// com t.rotina(); montar({ rotinas: true }) liga o comportamento de produção.
const http = require('node:http');
const path = require('node:path');
const R = require('../../lib/regras');
const { criarApp } = require('../server');

// Mesmos ids das personas do modo de exemplo (seção 8 do contrato). O 999 existe no Bitrix24, mas não tem perfil no CRM.
const USUARIOS = Object.freeze([
  { id: '901', nome: 'Diretoria', perfil: 'diretor' },
  { id: '902', nome: 'Carlos Mendes', perfil: 'coord_tecnico' },
  { id: '903', nome: 'Patrícia Rocha', perfil: 'coord_adm' },
  { id: '904', nome: 'Setor financeiro', perfil: 'financeiro' },
  { id: '905', nome: 'Dra. Beatriz Lopes', perfil: 'advogado' },
  { id: '906', nome: 'Lúcia Andrade', perfil: 'comercial' },
  { id: '907', nome: 'Dra. Renata Moura', perfil: 'advogado' },
  { id: '908', nome: 'Dr. André Melo', perfil: 'advogado' },
  { id: '909', nome: 'Dra. Juliana Reis', perfil: 'advogado' },
  { id: '910', nome: 'Dr. Rodrigo Pires', perfil: 'advogado' },
  { id: '999', nome: 'Usuário sem perfil', perfil: '' },
].map(Object.freeze));
const PARCEIRAS = Object.freeze([
  { nome: 'Revisa Mais Consultoria', cnpj: '11222333000181', codigo: 'RM' },
  { nome: 'Crédito Justo Assessoria', cnpj: '12345678000195', codigo: 'CJ' },
].map(Object.freeze));

// Pedido HTTP sem conveniência nenhuma: o caminho vai como foi escrito (o fetch resolveria "..", %2e e afins antes de enviar)
// e cada pedido usa uma conexão própria, para o servidor fechar limpo no fim do teste.
function pedirA(porta, metodo, caminho, cabecalhos, corpo) {
  return new Promise((ok, falha) => {
    const req = http.request({ host: '127.0.0.1', port: porta, method: metodo, path: caminho, headers: cabecalhos, agent: false }, (res) => {
      const partes = [];
      res.on('data', (parte) => partes.push(parte));
      res.on('error', falha);
      res.on('end', () => {
        const bytes = Buffer.concat(partes);
        let lido = bytes.toString('utf8');
        if (String(res.headers['content-type'] || '').startsWith('application/json')) {
          try { lido = JSON.parse(lido); } catch { /* resposta que diz ser JSON e não é: o teste recebe o texto e decide */ }
        }
        ok({ status: res.statusCode, corpo: lido, cabecalhos: res.headers, bytes });
      });
    });
    req.on('error', falha);
    req.end(corpo);
  });
}

// Cabeçalhos que o Gateway do Vibe poria (identidade) e os que a casca manda (modo de exibição, X-DX).
function cabecalhosDe(o, comCorpo) {
  const h = {};
  const usuario = o.usuario === undefined ? 901 : o.usuario;
  if (usuario !== null && usuario !== false) {                 // usuario: null = pedido que não passou pelo Gateway
    h['x-vibe-user-id'] = String(usuario);
    h['x-vibe-user-role'] = o.papel || 'MEMBER';
    const conhecido = USUARIOS.find((u) => u.id === String(usuario));
    if (conhecido) h['x-vibe-user-name-encoded'] = encodeURIComponent(conhecido.nome);
  }
  if (o.demo) h['x-dx-demo'] = '1';
  if (o.como) h['x-dx-como'] = String(o.como);
  if (o.persona) h['x-dx-persona'] = String(o.persona);
  if (comCorpo) {
    if (o.tipo !== null) h['content-type'] = o.tipo === undefined ? 'application/json' : String(o.tipo);
    if (!o.semXDX) h['x-dx'] = '1';
  }
  // cabecalhos: acrescenta ou troca; valor null ou undefined tira o cabeçalho
  for (const [nome, v] of Object.entries(o.cabecalhos || {})) {
    if (v === null || v === undefined) delete h[nome.toLowerCase()]; else h[nome.toLowerCase()] = String(v);
  }
  return h;
}

// O núcleo carrega todos os arquivos de crm/modulos e não sobe se um deles tem defeito. Enquanto os módulos são escritos
// ao mesmo tempo, o arquivo do vizinho pode estar pela metade: com a lista, o teste de um módulo só depende dos citados.
function soEstes(nomes, pasta, extras) {
  if (!Array.isArray(nomes) || nomes.some((n) => typeof n !== 'string' || !/^[a-z0-9][a-z0-9_-]*$/.test(n))) {
    throw new Error("montar: modulos é a lista dos módulos a carregar, pelo nome do arquivo em crm/modulos sem \".js\" — por exemplo ['prazos'].");
  }
  if (extras === null || typeof extras !== 'object') throw new Error('montar: modulosExtras tem de ser um objeto { nome: (app) => { … } }.');
  const escolhidos = {};
  for (const nome of [...new Set(nomes)].sort()) {
    if (Object.hasOwn(extras, nome)) throw new Error(`montar: "${nome}" está em modulos e em modulosExtras.`);
    try { escolhidos[nome] = require(path.join(pasta, `${nome}.js`)); } catch (e) { throw new Error(`montar: modulos/${nome}.js não carregou — ${e.message}`, { cause: e }); }
  }
  return { ...escolhidos, ...extras };
}

async function montar(opcoes = {}) {
  const { bitrix, modulos, ...resto } = opcoes;
  const relogio = opcoes.relogio || (() => new Date());
  if (modulos !== undefined) {
    const pasta = (resto.pastas && resto.pastas.modulos) || path.join(__dirname, '..', 'modulos');
    resto.modulosExtras = soEstes(modulos, pasta, resto.modulosExtras || {});
    resto.pastas = { ...resto.pastas, modulos: path.join(__dirname, 'nenhum-modulo') };       // pasta que não existe: nada é carregado sozinho
  }
  const empresas = {};
  let f = null, bx = bitrix;
  if (!bx) {
    // Carregado só aqui: quem traz o próprio Bitrix24 não depende do de mentira.
    f = require('../bitrix-falso').criar({ relogio });
    for (const u of USUARIOS) f.usuario({ id: u.id, nome: u.nome, cargo: R.PERFIS[u.perfil] || '' });
    for (const p of PARCEIRAS) empresas[p.nome] = f.empresa({ ...p });
    bx = f.bx;
  }
  let app;
  try {
    app = criarApp({ banco: ':memory:', dev: false, rotinas: false, ...resto, relogio, bitrix: bx });
  } catch (e) {
    if (modulos !== undefined || !(e instanceof Error) || !e.message.startsWith('Registro de rotas: ')) throw e;
    throw new Error(`${e.message}\n(apoio) Se o defeito está no módulo de outra pessoa, teste só o seu: montar({ modulos: ['<nome>'] }).`, { cause: e });
  }
  try {
    const quando = relogio().toISOString();
    for (const u of USUARIOS) {
      if (u.perfil) app.db.run('INSERT OR IGNORE INTO colaboradores (bitrix_id, nome, perfil, ativo, criado_em, criado_por) VALUES (?, ?, ?, 1, ?, ?)', u.id, u.nome, u.perfil, quando, 'teste');
    }
    await new Promise((ok, falha) => { app.servidor.once('error', falha); app.servidor.listen(0, '127.0.0.1', ok); });
  } catch (e) {
    await app.fechar();
    throw e;
  }
  const porta = app.servidor.address().port;

  function pedir(metodo, caminho, o = {}) {
    const comCorpo = o.corpo !== undefined;
    const corpo = !comCorpo ? undefined : typeof o.corpo === 'string' || Buffer.isBuffer(o.corpo) ? o.corpo : JSON.stringify(o.corpo);
    return pedirA(porta, metodo, caminho, cabecalhosDe(o, comCorpo), corpo);
  }
  return {
    app, f, empresas, porta,
    db: app.db,
    url: `http://127.0.0.1:${porta}`,
    pedir,
    get: (caminho, o = {}) => pedir('GET', caminho, { ...o, corpo: undefined }),
    // corpo: objeto (vai como JSON); texto ou Buffer vão como estão, para testar envio malformado
    post: (caminho, corpo, o = {}) => pedir('POST', caminho, { ...o, corpo: corpo === undefined ? {} : corpo }),
    rotina: (nome) => app.rodarRotina(nome),
    fechar: () => app.fechar(),
  };
}

module.exports = { montar, USUARIOS, PARCEIRAS };
