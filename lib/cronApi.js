'use strict';
const fs = require('fs');
const path = require('path');
const K = require('./cron');
const FER = require('./feriados');
const R = require('./rules');
const { chave, similar, acharUnica } = require('./bxEmpresas'), V = require('./iaVisitas'), { validaImagens } = require('./iaVibe');

const FUNIL = 6;   // "Assessoria Recorrente / RT"
// API do processo Cronograma (/api/cron/*). Clientes vêm do cadastro de empresas do Bitrix24; consultoras são usuários do Bitrix24.
function createCronApi({ bitrix, bx, funil, cnpjApi, store, dir, seedFile, confSeedFile, ia, gestores }) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'cron.json');
  let d = { consultoras: [], clientes: [], visitas: [], modelos: [], feriadosCustom: [], conferencia: [], confMeses: {}, confGeral: { obsClientes: [] }, config: { funilId: FUNIL } };
  if (fs.existsSync(file)) try { d = { ...d, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch (e) { const c = `${file}.ilegivel-${Date.now()}`; fs.copyFileSync(file, c); store.log('erro', `Cronograma: arquivo de dados ilegível (${e.message}). Cópia guardada em ${path.basename(c)}`); }
  const save = () => { const t = file + '.tmp'; fs.writeFileSync(t, JSON.stringify(d)); fs.renameSync(t, file); };
  const hoje = () => R.todayBR();
  const semAcento = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const need = (c, m, s = 400) => { if (!c) throw Object.assign(new Error(m), { status: s }); };
  const PAD = { cidade: 'São Paulo', uf: 'SP' };   // cliente sem cidade no cadastro: assume São Paulo/SP (aviso na tela)
  const cli = () => new Map(d.clientes.map(c => [c.id, { ...c, cidade: c.cidade || PAD.cidade, uf: c.uf || PAD.uf, cidadeAssumida: !c.cidade }]));
  const cons = id => d.consultoras.find(c => c.id === id || c.nome === id);
  const consultoraAtiva = id => { const c = cons(id); return !c || c.ativo !== false; };
  const exigeAtiva = id => need(consultoraAtiva(id), 'Essa consultora está inativa. Ative-a em Configurações ou escolha outra.');
  const nomeCons = id => (cons(id) || {}).nome || id;

  // Carga inicial (uma vez): cronograma de outubro importado do PDF, preparado fora do repositório.
  if (seedFile && !d.semeado && !d.visitas.length && fs.existsSync(seedFile)) {
    try {
      const s = JSON.parse(fs.readFileSync(seedFile, 'utf8')), porNome = new Map();
      for (const n of s.consultoras) d.consultoras.push({ id: K.uid('co'), nome: n, bitrixId: '' });
      for (const c of s.clientes) { const x = { id: K.uid('cl'), ...K.validaCliente(c), sugestaoId: c.sugestaoId || '' }; d.clientes.push(x); porNome.set(c.nome, x.id); }
      for (const v of s.visitas) { const c = d.consultoras.find(x => x.nome === v.consultora); if (c && porNome.has(v.cliente)) d.visitas.push({ id: K.uid('vs'), data: v.data, min: v.min, consultora: c.id, clienteId: porNome.get(v.cliente), status: 'agendada', obs: '', origem: 'importacao' }); }
      const bases = [...new Set(d.visitas.map(v => K.segunda(v.data)))].sort();
      d.modelos = K.derivaModelos(d.visitas, bases); d.semeado = true; save();
      store.log('cron', `Carga inicial: ${d.consultoras.length} consultora(s), ${d.clientes.length} cliente(s), ${d.visitas.length} visita(s), ${d.modelos.length} modelo(s) de recorrência`);
    } catch (e) { store.log('erro', `Cronograma: carga inicial falhou: ${e.message}`); }
  }

  // Carga inicial da lista de conferência (maio a outubro): um registro por estabelecimento e mês; clientes ligados aos do cronograma.
  if (confSeedFile && !d.conferenciaSemeada && fs.existsSync(confSeedFile)) {
    try {
      const s = JSON.parse(fs.readFileSync(confSeedFile, 'utf8')), porChave = new Map(d.clientes.map(c => [chave(c.nome), c]));
      const consId = nome => { let c = d.consultoras.find(x => x.nome === nome); if (!c) { c = { id: K.uid('co'), nome, bitrixId: '' }; d.consultoras.push(c); } return c.id; };
      const acha = nome => {
        let c = porChave.get(chave(nome)) || d.clientes.find(x => similar(x.nome, nome) >= 0.8);
        if (!c) { const v = s.clientes[nome] || {}; c = { id: K.uid('cl'), ...K.validaCliente({ nome, ...v }), sugestaoId: v.sugestaoId || '' }; d.clientes.push(c); }
        porChave.set(chave(nome), c); return c;
      };
      const meses = Object.keys(s.meses).sort(); let n = 0;
      for (const m of meses) {
        d.confMeses[m] = { obs: s.meses[m].obsMes || [] };
        for (const l of s.meses[m].linhas) { const c = acha(l.nome); d.conferencia.push({ id: K.uid('cf'), mes: m, clienteId: c.id, estabelecimento: l.nome, consultoras: l.consultoras.map(consId), consultoraTxt: l.consultoraTxt, horasTxt: l.horasTxt, min: l.min, freqTxt: l.freqTxt, freqTipo: l.freqTipo, freqN: l.freqN, semanas: l.semanas, obs: '' }); n++;
          if (m === meses[meses.length - 1]) { c.freqTxt = l.freqTxt; c.horasTxt = l.horasTxt; if (l.consultoras[0]) c.consultoraPadrao = consId(l.consultoras[0]); } }
      }
      d.confGeral = { obsClientes: s.obsClientes || [] };
      for (const linha of d.confGeral.obsClientes) { const nome = linha.split(':')[0]; const c = d.clientes.find(x => similar(x.nome, nome) >= 0.5); if (c && linha.includes(':')) c.restricao = linha.slice(linha.indexOf(':') + 1).trim().replace(/;$/, ''); }
      d.conferenciaSemeada = true; save(); store.log('cron', `Carga da lista de conferência: ${n} linha(s) em ${meses.length} mês(es)`);
    } catch (e) { store.log('erro', `Cronograma: carga da conferência falhou: ${e.message}`); }
  }

  // O X da lista de conferência acompanha as visitas realizadas: marca a semana quando há visita realizada e desmarca quando deixa de haver.
  function marcaConferencia(clienteId, data) {
    const { mes, i } = K.indiceSemana(data), c = cli().get(clienteId); if (!c) return false;
    const feita = d.visitas.some(v => v.clienteId === clienteId && v.status === 'realizada' && v.data.slice(0, 7) === mes && K.indiceSemana(v.data).i === i);
    let r = d.conferencia.find(x => x.mes === mes && x.clienteId === clienteId);
    if (!r) { if (!feita) return false; const [tp, n] = K.freqDeTexto(c.freqTxt), vs = d.visitas.find(v => v.clienteId === clienteId && v.status === 'realizada' && v.data.slice(0, 7) === mes);
      r = { id: K.uid('cf'), mes, clienteId, estabelecimento: c.nome, consultoras: vs ? [vs.consultora] : [], consultoraTxt: '', horasTxt: c.horasTxt || '', min: null, freqTxt: c.freqTxt || '', freqTipo: tp, freqN: n, semanas: [false, false, false, false, false], obs: 'Criada a partir de visita realizada' }; d.conferencia.push(r); }
    if (r.semanas[i] === feita) return false; r.semanas[i] = feita; return true;
  }
  const dealUrl = id => `https://${bx.host()}/crm/deal/details/${id}/`;
  async function comentarNoNegocio(c, msg) {
    if (!bitrix.enabled || !c || !c.dealId) return;
    try { await bitrix.call('crm.timeline.comment.add', { fields: { ENTITY_ID: c.dealId, ENTITY_TYPE: 'deal', COMMENT: msg } }); } catch (e) { store.log('erro', `Cronograma: comentário não gravado no negócio ${c.dealId} de ${c.nome}: ${e.message}`); }
  }
  const podeNaConsultora = (user, consultoraId) => {
    if (!user || user.perfil !== 'operacional') return true;
    const c = cons(consultoraId); return !!(c && c.bitrixId && c.bitrixId === user.bitrixId);
  };
  // Quem enxerga o quê: consultora (perfil operacional) só vê a própria agenda, salvo se o administrador a incluiu em "pode ver tudo".
  const verTudoIds = () => d.config.verTudo || [];
  const escopo = user => {   // null = vê tudo; senão, o id da consultora (ou '-' se o usuário não está ligado a nenhuma)
    if (!user || user.perfil !== 'operacional') return null;
    const meu = d.consultoras.find(c => c.bitrixId && c.bitrixId === user.bitrixId); if (meu && verTudoIds().includes(meu.id)) return null; return meu ? meu.id : '-';
  };
  const vOpts = () => ({ consultoraOk: n => !!cons(n), clienteOk: id => d.clientes.some(c => c.id === id) });
  const visitaOk = id => d.visitas.find(v => v.id === id) || (() => { throw Object.assign(new Error('Visita não encontrada.'), { status: 404 }); })();
  const comFer = l => { const cm = cli(); return K.marcaFeriados(l, cm, d.feriadosCustom).map(v => ({ ...v, clienteNome: (cm.get(v.clienteId) || {}).nome || '?', consultoraNome: nomeCons(v.consultora) })); };

  const routes = [];
  const on = (m, re, h) => routes.push([m, new RegExp(`^/api/cron${re}$`), h]);

  on('GET', '/bootstrap', async (_, __, ___, user) => {
    const meu = user && user.bitrixId ? d.consultoras.find(c => c.bitrixId === user.bitrixId) : null;
    return { hoje: hoje(), host: bx.host(), funilId: d.config.funilId, status: K.STATUS, dias: K.DIAS, consultoras: d.consultoras.filter(c => !escopo(user) || c.id === escopo(user)).map(c => ({ ...c, ativo: c.ativo !== false, verTudo: verTudoIds().includes(c.id) })), escopoProprio: !!escopo(user), minhaConsultora: meu ? meu.id : '',
      semVinculo: d.consultoras.filter(c => !c.bitrixId && c.ativo !== false).length, clientes: d.clientes.length, semEmpresa: d.clientes.filter(c => !c.empresaBitrixId).length, semNegocio: d.clientes.filter(c => c.empresaBitrixId && !c.dealId).length, semContato: d.clientes.filter(c => c.empresaBitrixId && !c.contatoBitrixId).length, modelos: d.modelos.length, cargaDia: AG.limite(), iaPronta: !!(ia && ia.pronto()), atrasadas: d.visitas.filter(v => v.status === 'agendada' && v.data < hoje() && (!escopo(user) || v.consultora === escopo(user))).length };
  });
  on('GET', '/semana', async (_, u, __, user) => {
    const esc = escopo(user); const ini = K.segunda(K.dataOk(u.searchParams.get('data') || hoje())), uteis = K.semana(ini), fds = [5, 6].map(i => FER.somaDias(ini, i)), q = semAcento(u.searchParams.get('q')), fc = esc || u.searchParams.get('consultora') || '';
    let l = comFer(d.visitas.filter(v => v.data >= ini && v.data <= fds[1] && (!esc || v.consultora === esc)));
    const dias = [...uteis, ...fds.filter(x => l.some(v => v.data === x))];   // sábado e domingo só aparecem quando há visita
    if (q) l = l.filter(v => semAcento(`${v.clienteNome} ${v.obs}`).includes(q));
    const linhas = d.consultoras.filter(c => !fc || c.id === fc).map(c => ({ consultora: c, dias: dias.map(dt => l.filter(v => v.consultora === c.id && v.data === dt).sort((a, b) => a.clienteNome.localeCompare(b.clienteNome))), minutos: l.filter(v => v.consultora === c.id && !['cancelada', 'remarcada', 'faltou'].includes(v.status)).reduce((s, v) => s + v.min, 0) }));
    const nac = new Map([ini, fds[1]].flatMap(x => [...FER.feriados({ ano: Number(x.slice(0, 4)), custom: [] })]));   // a semana pode passar da virada do ano
    return { inicio: ini, fim: dias.at(-1), dias: dias.map(dt => ({ data: dt, nacional: (nac.get(dt) || []).map(x => ({ nome: x.nome, facultativo: x.facultativo })) })), linhas, total: l.length, comFeriado: l.filter(v => v.feriado).length, semConsultora: 0 };
  });
  // Visitas de um período (dia, semana, mês ou lista), com os mesmos filtros em todas as visões.
  on('GET', '/periodo', async (_, u, __, user) => {
    const esc = escopo(user), q = u.searchParams, de = K.dataOk(q.get('de')), ate = K.dataOk(q.get('ate')); need(ate >= de && K.semanasEntre(de, ate) <= 16, 'Período inválido (máximo de 16 semanas).');
    const t = semAcento(q.get('q')), fc = esc || q.get('consultora') || '', fs = q.get('status') || '', ff = q.get('feriado') === '1', fu = (q.get('uf') || '').toUpperCase(), fcl = q.get('cliente') || '';
    const abertas = q.get('abertas') === '1', h0 = hoje();   // o quadro traz também toda visita vencida sem registro, por mais antiga que seja
    let l = AG.rica(d.visitas.filter(v => ((v.data >= de && v.data <= ate) || (abertas && v.status === 'agendada' && v.data < h0)) && (!fc || v.consultora === fc) && (!fs || v.status === fs) && (!fcl || v.clienteId === fcl)));
    const cm = cli(); l = l.filter(v => (!t || semAcento(`${v.clienteNome} ${v.obs}`).includes(t)) && (!ff || v.feriado) && (!fu || (cm.get(v.clienteId) || {}).uf === fu));
    l.sort((a, b) => a.data.localeCompare(b.data) || a.consultoraNome.localeCompare(b.consultoraNome) || (a.hora || '99').localeCompare(b.hora || '99') || a.clienteNome.localeCompare(b.clienteNome));
    const nac = []; for (let y = Number(de.slice(0, 4)); y <= Number(ate.slice(0, 4)); y++) for (const [data, ls] of FER.feriados({ ano: y, custom: [] })) if (data >= de && data <= ate) nac.push({ data, nome: ls.map(x => x.nome).join(' / '), facultativo: ls.every(x => x.facultativo) });
    const ativos = l.filter(v => !['cancelada', 'remarcada', 'faltou'].includes(v.status)), porDia = new Map(); for (const v of d.visitas) if (v.data >= de && v.data <= ate && (v.status === 'agendada' || v.status === 'realizada')) { const k = `${v.consultora}|${v.data}`; porDia.set(k, [...(porDia.get(k) || []), v]); }
    const cargas = {}; for (const [k, x] of porDia) { const m = x.reduce((s, v) => s + v.min, 0); if (m > AG.limite() && (!fc || k.startsWith(fc + '|'))) cargas[k] = m; } for (const v of l) if (v.hora && v.status === 'agendada') v.conflito = (porDia.get(`${v.consultora}|${v.data}`) || []).some(x => x.id !== v.id && AG.colide(v, x));
    return { cargas, de, ate, total: l.length, comFeriado: l.filter(v => v.feriado).length, minutos: ativos.reduce((s, v) => s + v.min, 0), realizadas: l.filter(v => v.status === 'realizada').length, itens: l, feriadosNacionais: nac };
  });
  const naoFutura = (status, data) => need(!['realizada', 'faltou'].includes(status) || data <= hoje(), `A visita está marcada para ${data.split('-').reverse().join('/')} e ainda não chegou. Se ela já aconteceu, mude a data primeiro.`);
  // Quem foi remarcada (ou não aconteceu e já ganhou outra data) tem uma substituta na agenda: mexer na original duplicaria a visita.
  const substituta = v => v.remarcadaPara && d.visitas.find(x => x.id === v.remarcadaPara && x.status !== 'cancelada');
  const semRepetida = m => need(!d.modelos.some(x => x.clienteId === m.clienteId && x.consultora === m.consultora && x.dow === m.dow && x.ativo && (!x.fim || x.fim >= m.inicio)), 'Já existe uma recorrência ativa desse cliente com essa consultora nesse dia da semana (veja Configurações → Recorrências).');
  on('POST', '/visitas', async (_, __, b, user) => {
    const v = K.validaVisita(b, vOpts()); need(podeNaConsultora(user, v.consultora), 'Você só altera a agenda da sua própria consultoria.', 403);
    exigeAtiva(v.consultora); naoFutura(v.status, v.data);
    const m = b.repetir && b.repetir.freq ? { id: K.uid('md'), ...K.validaModelo({ ...b.repetir, data: v.data, min: v.min, hora: v.hora, consultora: v.consultora, clienteId: v.clienteId }, vOpts()) } : null; if (m) semRepetida(m);   // confere tudo antes de gravar a visita
    const x = { id: K.uid('vs'), ...v, origem: 'manual' }, avisos = AG.avisosDia(x); d.visitas.push(x); if (x.status === 'realizada') marcaConferencia(x.clienteId, x.data);
    let rec = null;   // repetição: cria o modelo e já gera as próximas visitas
    if (m) { d.modelos.push(m); x.modeloId = m.id; x.ocorrencia = x.data; x.origem = 'recorrencia'; rec = { modelo: m.id, criadas: gerarAdiante({ semanas: 8, modelo: m }) }; }
    save(); return { ...comFer([x])[0], recorrencia: rec, avisos };
  });
  on('PUT', '/visitas/([\\w-]+)', async ([id], _, b, user) => {
    const v = visitaOk(id); need(podeNaConsultora(user, v.consultora), 'Você só altera a agenda da sua própria consultoria.', 403);
    const n = { ...v, ...K.validaVisita({ ...v, ...b }, vOpts()), id, origem: v.origem }; need(podeNaConsultora(user, n.consultora), 'Você só altera a agenda da sua própria consultoria.', 403);
    if (n.consultora !== v.consultora) exigeAtiva(n.consultora); if (n.status !== v.status || n.data !== v.data) naoFutura(n.status, n.data);
    if (n.status !== v.status) { const s = substituta(v); need(!s || n.status === 'remarcada', `Esta visita já foi trocada pela de ${s && s.data.split('-').reverse().join('/')}. Altere a nova.`); }
    if (v.status === 'agendada' && n.status === 'agendada' && n.data !== v.data && v.data <= hoje() && n.data >= hoje()) { const r = AG.mudaData(v, n.data, { user, consultora: n.consultora }), nv = r.nova; Object.assign(nv, { min: n.min, hora: n.hora, clienteId: n.clienteId }); if (b.obs && b.obs !== v.obs) nv.obs = [nv.obs, n.obs].join(' · ').slice(0, 500); save(); return { ...comFer([nv])[0], remarcada: true, avisos: AG.avisosDia(nv) }; }   // vencida que ganha data nova: conta como remarcação
    const statusMudou = n.status !== v.status; d.visitas[d.visitas.indexOf(v)] = n; if ((statusMudou && (n.status === 'realizada' || v.status === 'realizada')) || (v.status === 'realizada' && (n.data !== v.data || n.clienteId !== v.clienteId))) { marcaConferencia(n.clienteId, n.data); if (v.data !== n.data || v.clienteId !== n.clienteId) marcaConferencia(v.clienteId, v.data); } save();
    if (statusMudou && (n.status === 'realizada' || n.status === 'faltou')) comentarNoNegocio(cli().get(n.clienteId), `Visita de ${n.data.split('-').reverse().join('/')} (${K.fmtMin(n.min)}) — ${K.STATUS[n.status]} · ${nomeCons(n.consultora)}.${n.obs ? ' ' + n.obs : ''}`);
    return { ...comFer([n])[0], avisos: n.status === 'agendada' ? AG.avisosDia(n) : [] };
  });
  // Registro da visita pela consultora: resultado + relato do que foi feito + pendências. Fica no histórico da visita e vai ao negócio do cliente no Bitrix24.
  on('POST', '/visitas/([\\w-]+)/registrar', async ([id], _, b, user) => {
    const v = visitaOk(id); need(podeNaConsultora(user, v.consultora), 'Você só altera a agenda da sua própria consultoria.', 403);
    const resultado = ['realizada', 'faltou', 'cancelada'].includes(b.resultado) ? b.resultado : ''; need(resultado, 'Escolha o que aconteceu.'); naoFutura(resultado, v.data); { const s = v.status === 'remarcada' && substituta(v); need(!s, `Esta visita foi remarcada para ${s && s.data.split('-').reverse().join('/')}. Registre a nova.`, 409); }
    const txt = (x, n) => String(x == null ? '' : x).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, n), resumo = txt(b.resumo, 3000), obs = txt(b.obs, 500), comRel = resultado === 'realizada' && b.relatorio && typeof b.relatorio === 'object', novoRel = comRel ? V.limpa(b.relatorio, () => K.uid('nc'), v.relatorio) : null;
    const pend = txt(b.pendencias, 2000); let pendencias = pend; if (novoRel && novoRel.nc.length) pendencias = [pendencias, V.textoPend(novoRel.nc)].filter(Boolean).join('\n').slice(0, 6000);
    const novaData = resultado === 'faltou' && b.novaData ? K.dataOk(b.novaData) : ''; if (novaData) need(novaData >= hoje() && novaData !== v.data, 'A nova data deve ser de hoje em diante.'); if (novaData) need(!d.visitas.some(x => x.id !== v.id && x.clienteId === v.clienteId && x.data === novaData && x.status === 'agendada'), 'Este cliente já tem visita marcada nessa data.');
    need(resumo.length >= 5, resultado === 'realizada' ? 'Descreva o que foi feito na visita.' : 'Informe o motivo.');
    let min = v.min; if (resultado === 'realizada' && b.min !== undefined) { min = Math.round(Number(b.min)); need(Number.isFinite(min) && min >= 15 && min <= 720, 'A duração deve ficar entre 15 minutos e 12 horas.'); }
    const fotos = comRel && Array.isArray(b.relatorio.fotos) && b.relatorio.fotos.length ? validaImagens(b.relatorio.fotos, 8) : null; if (fotos) need(fotos.every(x => x.startsWith('data:image/jpeg')), 'Foto inválida: use JPG.');
    const reg = { em: new Date().toISOString(), por: (user && (user.nome || user.usuario)) || 'sistema', resultado, resumo, pendencias, pend, min };
    const antes = v.status; v.status = resultado; v.min = min; if (obs) v.obs = obs; v.registros = [...(v.registros || []), reg].slice(-20); v.registro = reg;
    if (comRel) { gravaRelatorio(v, novoRel, fotos, reg); resolve(v, b.relatorio.resolvidas, reg.por); }
    if (antes === 'realizada' || resultado === 'realizada') marcaConferencia(v.clienteId, v.data); const outra = novaData ? AG.mudaData(v, novaData, { user, motivo: resumo.slice(0, 120) }).nova : null; save();
    const br = x => x.split('-').reverse().join('/');
    comentarNoNegocio(cli().get(v.clienteId), `Visita de ${br(v.data)} (${K.fmtMin(min)}) — ${K.STATUS[resultado]} · ${nomeCons(v.consultora)}.\n${resumo}${pendencias ? '\nPendências / próximos passos: ' + pendencias : ''}${outra ? `\nNova data: ${br(outra.data)}.` : ''}`);
    return { ...comFer([v])[0], novaData: outra ? outra.data : '' };
  });
  // ---------- relatório da visita com IA (lib/iaVisitas.js): a IA organiza anotações e fotos; quem confere e grava é a consultora ----------
  const dirFotos = id => path.join(dir, 'visitas', String(id).replace(/[^\w-]/g, '')), minha = (id, user) => { const v = visitaOk(id); need(podeNaConsultora(user, v.consultora), 'Você só vê e altera as visitas da sua própria consultoria.', 403); return v; };
  const abertasDe = v => d.visitas.filter(x => x.clienteId === v.clienteId && x.id !== v.id && x.data <= v.data && x.relatorio).sort((a, b) => a.data.localeCompare(b.data)).flatMap(x => x.relatorio.nc.filter(n => !n.resolvida || n.resolvida.visita === v.id).map(n => ({ ...n, visita: x.id, visitaData: x.data })));
  function gravaRelatorio(v, r, fotos, reg) {
    let l = (v.relatorio || {}).fotos || []; if (fotos) { fs.rmSync(dirFotos(v.id), { recursive: true, force: true }); fs.mkdirSync(dirFotos(v.id), { recursive: true }); l = fotos.map((u, i) => { const buf = Buffer.from(u.slice(u.indexOf(',') + 1), 'base64'), arq = `foto${i + 1}.jpeg`; fs.writeFileSync(path.join(dirFotos(v.id), arq), buf); return arq; }); }
    v.relatorio = { em: reg.em, por: reg.por, resumo: reg.resumo, ...r, nc: r.nc.map(x => ({ ...x, foto: x.foto <= l.length ? x.foto : 0 })), fotos: l };
  }
  function resolve(v, ids, por) { const s = new Set(Array.isArray(ids) ? ids.map(String) : []); for (const a of abertasDe(v)) { const n = d.visitas.find(x => x.id === a.visita).relatorio.nc.find(x => x.id === a.id); if (s.has(n.id)) n.resolvida ||= { em: v.data, visita: v.id, por }; else if (n.resolvida && n.resolvida.visita === v.id) delete n.resolvida; } save(); }
  on('GET', '/visitas/([\\w-]+)/pendencias', async ([id], _, __, user) => ({ abertas: abertasDe(minha(id, user)), iaPronta: !!(ia && ia.pronto()) }));
  on('POST', '/visitas/([\\w-]+)/ia/relatorio', async ([id], _, b, user) => {
    const v = minha(id, user); need(ia && ia.pronto(), 'A IA ainda não foi ativada. Um administrador informa a chave em Contas → Configurações → Integrações.', 409); const notas = String(b.notas || '').trim().slice(0, 12000), imagens = Array.isArray(b.fotos) && b.fotos.length ? validaImagens(b.fotos, 8) : [], abertas = abertasDe(v); need(notas.length >= 10 || imagens.length, 'Escreva as anotações ou escolha as fotos.');
    const r = await ia.json({ sistema: V.SISTEMA, texto: V.pedido({ notas, data: v.data, abertas, fotos: imagens.length }), imagens, nome: 'visita', schema: V.SCHEMA, modelo: 'bitrix/bitrixgpt-6.0-agent', maxTokens: 10000 }); return V.monta(r.dados, { notas, abertas, fotos: imagens.length, data: v.data });
  });
  on('POST', '/visitas/([\\w-]+)/relatorio/doc', async ([id], _, __, user) => {
    const v = minha(id, user), R = v.relatorio; need(R, 'Esta visita não tem relatório.', 404); const c = cli().get(v.clienteId) || {}, br = V.br, ant = abertasDe(v), P = (l, vazio) => (l.length ? l.map(x => ({ t: `•  ${x}` })) : [{ t: vazio }]);
    const W = [450, 3500, 3150, 1400, 1200], cab = ['Nº', 'O que foi encontrado', 'O que fazer', 'Quem faz', 'Prazo'], secoes = [{ titulo: 'Resumo da visita', paragrafos: R.resumo.split('\n').filter(Boolean).map(x => ({ t: x })) }];
    if (R.conformes.length) secoes.push({ titulo: 'Pontos adequados', paragrafos: P(R.conformes) });
    secoes.push({ titulo: 'Não conformidades e plano de ação', paragrafos: R.nc.length ? [] : [{ t: 'Nenhuma não conformidade registrada nesta visita.' }], tabelas: R.nc.length ? [{ cab, w: W, dados: R.nc.map((x, i) => [i + 1, `${x.local ? x.local + ': ' : ''}${x.descricao}${x.foto ? ` (foto ${x.foto})` : ''}`, x.acao, x.responsavel, x.prazo ? br(x.prazo) : '']) }] : [] });
    if (ant.length) secoes.push({ titulo: 'Pendências das visitas anteriores', paragrafos: [], tabelas: [{ cab: ['Visita', 'Pendência', 'O que fazer', 'Situação'], w: [1300, 3500, 3300, 1600], dados: ant.map(x => [br(x.visitaData), `${x.local ? x.local + ': ' : ''}${x.descricao}`, x.acao, x.resolvida ? 'Resolvida' : 'Em aberto']) }] });
    if (R.orientacoes.length) secoes.push({ titulo: 'Orientações dadas', paragrafos: P(R.orientacoes) });
    const jpeg = b => { for (let i = 2; i < b.length - 9;) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) }; i += 2 + b.readUInt16BE(i + 2); } return { w: 4, h: 3 }; };
    const fotos = R.fotos.map((a, i) => { const f = path.join(dirFotos(v.id), a); if (!fs.existsSync(f)) return null; const dados = fs.readFileSync(f), n = R.nc.findIndex(x => x.foto === i + 1); return { dados, ...jpeg(dados), legenda: `Foto ${i + 1}${n >= 0 ? `: ${R.nc[n].descricao.slice(0, 120)}` : ''}` }; }).filter(Boolean);
    const buf = require('./dossieDocx').gerar({ rascunho: true, final: true, nomeDoc: 'Relatório de visita técnica', assina: 'Responsável pela visita', titulo: c.nome || '', geradoEm: R.em, identificacao: [['Cliente', c.nome || ''], ['Data da visita', br(v.data)], ['Duração', K.fmtMin(v.min)], ['Consultora', nomeCons(v.consultora)]], secoes, lacunas: [], fotos });
    return { nome: `Relatório de visita - ${c.nome || ''} - ${v.data}`.replace(/[\\/:*?"<>|]/g, '-').slice(0, 120) + '.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', dados: buf.toString('base64') };
  });
  on('DELETE', '/visitas/([\\w-]+)', async ([id], _, __, user) => { const v = visitaOk(id); need(podeNaConsultora(user, v.consultora), 'Você só altera a agenda da sua própria consultoria.', 403); if (v.relatorio) fs.rmSync(dirFotos(v.id), { recursive: true, force: true }); d.visitas = d.visitas.filter(x => x.id !== id); if (v.modeloId) { (d.ignoradas ||= []).push(`${v.modeloId}|${K.segunda(v.ocorrencia || v.data)}`); if (d.ignoradas.length > 5000) d.ignoradas.splice(0, d.ignoradas.length - 5000); } if (v.status === 'realizada') marcaConferencia(v.clienteId, v.data); save(); return { ok: true }; });
  on('POST', '/visitas/([\\w-]+)/mover', async ([id], _, b, user) => {
    const v = visitaOk(id); const n = K.validaVisita({ ...v, data: b.data || v.data, consultora: b.consultora || v.consultora }, vOpts());
    need(podeNaConsultora(user, v.consultora) && podeNaConsultora(user, n.consultora), 'Você só altera a agenda da sua própria consultoria.', 403);
    if (n.consultora !== v.consultora) exigeAtiva(n.consultora); need(!['remarcada', 'cancelada'].includes(v.status), 'Esta visita foi remarcada ou cancelada e fica só no histórico.');
    if (n.data !== v.data && v.status === 'agendada' && v.data <= hoje() && n.data >= hoje()) { const r = AG.mudaData(v, n.data, { user, consultora: n.consultora }); save(); return { ...comFer([r.nova])[0], remarcada: true, avisos: AG.avisosDia(r.nova) }; }
    naoFutura(v.status, n.data); d.visitas[d.visitas.indexOf(v)] = { ...v, data: n.data, consultora: n.consultora, obs: n.data !== v.data ? [v.obs, `Movida de ${v.data.split('-').reverse().join('/')}`].filter(Boolean).join(' · ').slice(0, 500) : v.obs }; if (v.status === 'realizada' && n.data !== v.data) { marcaConferencia(v.clienteId, n.data); marcaConferencia(v.clienteId, v.data); } save(); const nv = d.visitas.find(x => x.id === id); return { ...comFer([nv])[0], avisos: nv.status === 'agendada' ? AG.avisosDia(nv) : [] };
  });
  // Nova oportunidade no funil Comercial B2B a partir de uma visita (ex.: rótulo fora do contrato de consultoria).
  on('POST', '/visitas/([\\w-]+)/oportunidade', async ([id], _, b, user) => {
    need(bitrix.enabled, 'Conecte o webhook do Bitrix24 primeiro.', 409);
    const v = visitaOk(id); need(podeNaConsultora(user, v.consultora), 'Você só altera a agenda da sua própria consultoria.', 403);
    const c = cli().get(v.clienteId), titulo = String(b.titulo || '').trim().slice(0, 200); need(titulo.length >= 3, 'Descreva a oportunidade (mínimo de 3 letras).'); need(c && c.empresaBitrixId, 'Vincule primeiro a empresa do cliente no Bitrix24.');
    const br = x => x.split('-').reverse().join('/'), f = { TITLE: `${c.nome} — ${titulo}`, CATEGORY_ID: 0, COMPANY_ID: c.empresaBitrixId, SOURCE_DESCRIPTION: 'Visita técnica', COMMENTS: `Criada a partir da visita de ${br(v.data)} (${nomeCons(v.consultora)}).${b.detalhes ? '\n' + String(b.detalhes).slice(0, 3000) : ''}` };
    const resp = (cons(v.consultora) || {}).bitrixId; if (resp) f.ASSIGNED_BY_ID = resp; if (c.contatoBitrixId) f.CONTACT_ID = c.contatoBitrixId;
    const dealId = await funil.criar(f); v.oportunidadeId = dealId; v.obs = [v.obs, `Oportunidade criada: ${titulo}`].filter(Boolean).join(' · ').slice(0, 500); save();
    comentarNoNegocio(c, `Nova oportunidade comercial criada na visita de ${br(v.data)}: ${titulo}.`); store.log('cron', `Oportunidade comercial ${dealId} criada a partir da visita de ${c.nome}`);
    return { dealId, url: `https://${bx.host()}/crm/deal/details/${dealId}/` };
  });
  // Mudar a data: vencida ou de hoje vira "remarcada" e nasce outra; futura só muda de dia.
  on('POST', '/visitas/([\\w-]+)/remarcar', async ([id], _, b, user) => {
    const v = visitaOk(id); need(podeNaConsultora(user, v.consultora), 'Você só altera a agenda da sua própria consultoria.', 403);
    const r = AG.mudaData(v, b.data, { user, motivo: b.motivo }); save(); return { ...comFer([r.nova])[0], remarcada: r.criada, avisos: AG.avisosDia(r.nova) };
  });
  // Gera as visitas das recorrências para as próximas semanas (a partir da semana atual); idempotente.
  function gerarAdiante({ semanas = 4, modelo = null } = {}) {   // só recorrências criadas de propósito (auto); as antigas ficam como estão até serem ativadas
    let criadas = 0; const h0 = hoje(), base = K.segunda(h0), mods = modelo ? [modelo] : d.modelos.filter(m => m.auto === true);
    for (let i = 0; i < semanas; i++) { const nov = K.gerarSemana({ modelos: mods, todos: d.modelos, desde: h0, seg: FER.somaDias(base, 7 * i), existentes: d.visitas, clientesPorId: cli(), custom: d.feriadosCustom, consultoraAtiva, ignoradas: new Set(d.ignoradas || []) }); d.visitas.push(...nov); criadas += nov.length; }
    if (criadas) { save(); store.log('cron', `${criadas} visita(s) geradas automaticamente pelas recorrências`); } return criadas;
  }
  // Remove as visitas que o gerador automático antigo criou para todos os modelos (a partir de 25/11/2026, sem modelo vinculado, ainda agendadas e sem registro).
  const geradaPeloJob = v => v.origem === 'recorrencia' && !v.modeloId && v.status === 'agendada' && v.data >= hoje() && !(v.registros || []).length && parseInt((/^vs_([0-9a-z]{8})/.exec(v.id) || [])[1] || '0', 36) >= Date.UTC(2026, 10, 25);
  on('POST', '/visitas/limpar-automaticas', async (_, __, b, user) => {
    need(!user || user.perfil === 'admin', 'Só o administrador limpa visitas em lote.', 403); const alvo = d.visitas.filter(geradaPeloJob);
    if (b.simular !== false) return { simulacao: true, removiveis: alvo.length };
    const ids = new Set(alvo.map(v => v.id)); d.visitas = d.visitas.filter(v => !ids.has(v.id)); save(); store.log('cron', `${ids.size} visita(s) geradas automaticamente foram removidas pela limpeza`); return { removidas: ids.size };
  });
  on('POST', '/semana/gerar', async (_, __, b, user) => {
    need(!user || user.perfil !== 'operacional', 'Só a gestão gera a agenda da equipe.', 403);
    const n = Math.min(8, Math.max(1, Number(b.semanas) || 1)); let criadas = 0;
    for (let i = 0; i < n; i++) { const seg = FER.somaDias(K.segunda(K.dataOk(b.data || hoje())), 7 * i), nov = K.gerarSemana({ modelos: d.modelos, todos: d.modelos, seg, existentes: d.visitas, clientesPorId: cli(), custom: d.feriadosCustom, consultoraAtiva, ignoradas: new Set(d.ignoradas || []) }); d.visitas.push(...nov); criadas += nov.length; }
    save(); store.log('cron', `${criadas} visita(s) geradas a partir das recorrências`); return { criadas };
  });
  on('POST', '/semana/remarcar-feriados', async (_, u, b, user) => {
    const ini = K.segunda(K.dataOk(b.data || hoje())), fim = FER.somaDias(ini, 6), cm = cli(), cache = new Map(); let n = 0;
    for (const v of comFer(d.visitas.filter(x => x.data >= ini && x.data <= fim && podeNaConsultora(user, x.consultora)))) {
      if (!v.feriado || !v.sugestao || (b.desde && v.data < K.dataOk(b.desde))) continue; const o = d.visitas.find(x => x.id === v.id), { mapa } = K.feriadoDoDia(cm.get(v.clienteId), v.data, d.feriadosCustom, cache);
      let nova = v.sugestao; while (nova && d.visitas.some(x => x.id !== o.id && x.clienteId === o.clienteId && x.data === nova && ['agendada', 'realizada'].includes(x.status))) nova = FER.proximoUtil(nova, mapa); if (!nova) continue;   // não põe duas visitas do cliente no mesmo dia
      o.obs = [o.obs, `Remarcada de ${o.data.split('-').reverse().join('/')}: feriado (${v.feriado})`].filter(Boolean).join(' · ').slice(0, 500); o.data = nova; n++;
    }
    if (n) save(); return { remarcadas: n };
  });

  // ---------- clientes (origem: empresas do Bitrix24) ----------
  on('GET', '/clientes', async (_, u) => {
    const q = semAcento(u.searchParams.get('q')), f = u.searchParams.get('filtro') || '', pp = 30, pg = Math.max(1, Number(u.searchParams.get('page')) || 1);
    let l = d.clientes.filter(c => (!q || semAcento(c.nome).includes(q)) && (!f || (f === 'semempresa' ? !c.empresaBitrixId : f === 'semnegocio' ? c.empresaBitrixId && !c.dealId : f === 'semcontato' ? c.empresaBitrixId && !c.contatoBitrixId : true)));
    const paginas = Math.max(1, Math.ceil(l.length / pp)), p = Math.min(pg, paginas);
    return { total: l.length, pagina: p, paginas, itens: l.slice((p - 1) * pp, p * pp).map(c => ({ ...c, cidadeAssumida: !c.cidade, contatoUrl: c.contatoBitrixId ? `https://${bx.host()}/crm/contact/details/${c.contatoBitrixId}/` : '', visitas: d.visitas.filter(v => v.clienteId === c.id).length, dealUrl: c.dealId ? dealUrl(c.dealId) : '' })) };
  });
  on('POST', '/clientes', async (_, __, b) => {
    const v = K.validaCliente(b); need(!d.clientes.some(c => chave(c.nome) === chave(v.nome)), 'Já existe um cliente com esse nome no cronograma.');
    if (v.empresaBitrixId) { const e = await bx.porId(v.empresaBitrixId); need(e, 'Empresa não encontrada no Bitrix24.'); v.cidade = v.cidade || e.cidade; v.uf = v.uf || e.uf; }
    const x = { id: K.uid('cl'), ...v, sugestaoId: '' }; d.clientes.push(x); save(); return x;
  });
  // Possíveis clientes duplicados (nomes muito parecidos) e fusão: visitas, conferência e recorrências passam para o cliente que fica.
  on('GET', '/clientes-duplicados', async () => {
    const cl = d.clientes.filter(c => c.ativo !== false), conta = id => d.visitas.filter(v => v.clienteId === id).length + d.conferencia.filter(r => r.clienteId === id).length, out = [];
    for (let i = 0; i < cl.length; i++) for (let j = i + 1; j < cl.length; j++) { const sm = similar(cl[i].nome, cl[j].nome); if (sm >= 0.6) out.push({ a: { id: cl[i].id, nome: cl[i].nome, empresaBitrixId: cl[i].empresaBitrixId || '', uso: conta(cl[i].id) }, b: { id: cl[j].id, nome: cl[j].nome, empresaBitrixId: cl[j].empresaBitrixId || '', uso: conta(cl[j].id) }, similaridade: Math.round(sm * 100) / 100 }); }
    return out.sort((x, y) => y.similaridade - x.similaridade).slice(0, 200);
  });
  on('POST', '/clientes/([\\w-]+)/mesclar', async ([origemId], _, b) => {
    const o = d.clientes.find(x => x.id === origemId), t = d.clientes.find(x => x.id === String(b.destinoId || '')); need(o && t, 'Cliente não encontrado.', 404); need(o.id !== t.id, 'Escolha dois clientes diferentes.');
    need(!(o.empresaBitrixId && t.empresaBitrixId && o.empresaBitrixId !== t.empresaBitrixId), 'Os dois clientes já estão ligados a empresas diferentes do Bitrix24. Confira antes de juntar.', 409);
    let visitas = 0, linhas = 0; for (const v of d.visitas) if (v.clienteId === o.id) { v.clienteId = t.id; visitas++; }
    for (const m of d.modelos.slice()) if (m.clienteId === o.id) { if (d.modelos.some(x => x.clienteId === t.id && x.consultora === m.consultora && x.dow === m.dow)) d.modelos = d.modelos.filter(x => x !== m); else m.clienteId = t.id; }
    for (const r of d.conferencia.slice()) if (r.clienteId === o.id) { const rb = d.conferencia.find(x => x.mes === r.mes && x.clienteId === t.id); if (rb) { rb.semanas = rb.semanas.map((x, i) => x || r.semanas[i]); rb.obs = [rb.obs, r.obs].filter(Boolean).join(' · ').slice(0, 500); d.conferencia = d.conferencia.filter(x => x !== r); } else { r.clienteId = t.id; r.estabelecimento = t.nome; } linhas++; }
    for (const k of ['empresaBitrixId', 'contatoBitrixId', 'contatoNome', 'dealId', 'cidade', 'uf', 'freqTxt', 'horasTxt', 'restricao', 'consultoraPadrao', 'cnpj', 'razao', 'email', 'telefone', 'cep', 'bairro', 'padrao']) if (!t[k] && o[k]) t[k] = o[k];
    d.clientes = d.clientes.filter(x => x.id !== o.id); save(); store.log('cron', `Clientes mesclados: "${o.nome}" → "${t.nome}" (${visitas} visita(s), ${linhas} linha(s) de conferência)`); return { visitas, linhas, cliente: t };
  });
  on('GET', '/clientes/([\\w-]+)/contatos', async ([id]) => { const c = d.clientes.find(x => x.id === id); need(c, 'Cliente não encontrado.', 404); need(c.empresaBitrixId, 'Vincule primeiro a empresa do Bitrix24.'); return bx.contatos(c.empresaBitrixId); });
  on('PUT', '/clientes/([\\w-]+)', async ([id], _, b) => {
    const c = d.clientes.find(x => x.id === id); need(c, 'Cliente não encontrado.', 404);
    const v = K.validaCliente({ ...c, ...b });
    if (v.empresaBitrixId && v.empresaBitrixId !== c.empresaBitrixId) { const e = await bx.porId(v.empresaBitrixId); need(e, 'Empresa não encontrada no Bitrix24.'); if (!b.cidade) v.cidade = v.cidade || e.cidade; if (!b.uf) v.uf = v.uf || e.uf; }
    if (v.empresaBitrixId !== c.empresaBitrixId) { v.contatoBitrixId = b.contatoBitrixId !== undefined ? v.contatoBitrixId : ''; v.contatoNome = b.contatoBitrixId !== undefined ? v.contatoNome : ''; }   // trocou a empresa: o contato antigo não vale mais
    if (v.contatoBitrixId && v.contatoBitrixId !== c.contatoBitrixId) { need(v.empresaBitrixId, 'Vincule primeiro a empresa.'); const ct = (await bx.contatos(v.empresaBitrixId)).find(x => x.id === v.contatoBitrixId); need(ct, 'Esse contato não pertence à empresa no Bitrix24.'); v.contatoNome = ct.nome; }
    if (!v.contatoBitrixId) v.contatoNome = ''; if (b.contatoBitrixId !== undefined) c.semContatoAuto = !v.contatoBitrixId;   // quem escolheu “nenhum” não é ligado de novo pela rotina
    Object.assign(c, v, { sugestaoId: v.empresaBitrixId ? '' : c.sugestaoId }); save(); return c;
  });
  on('GET', '/empresas', async (_, u) => bx.buscar(u.searchParams.get('q') || ''));
  on('GET', '/clientes/([\\w-]+)/sugestoes', async ([id]) => { const c = d.clientes.find(x => x.id === id); need(c, 'Cliente não encontrado.', 404); return bx.sugestoes(c.nome, 4); });
  // Cria no Bitrix24 as empresas dos clientes que ainda não têm. Nunca cria quando já existe empresa igual (vincula) nem quando há empresa parecida (fica para decisão humana).
  on('POST', '/empresas/criar-pendentes', async (_, __, b) => (b.simular !== false ? criarPendentes(b) : umaVez(() => criarPendentes(b))));
  async function criarPendentes(b) {
    need(bitrix.enabled, 'Conecte o webhook do Bitrix24 primeiro.', 409); const simular = b.simular !== false, lote = Math.min(60, Math.max(1, Number(b.lote) || 25)), emp = await bx.listar(true);
    const cls = d.clientes.filter(c => !c.empresaBitrixId && c.ativo !== false).map(c => { const ig = acharUnica(c.nome, emp); if (ig) return { c, acao: 'vincular', alvo: ig };
      const top = emp.map(e => ({ e, s: similar(c.nome, e.nome) })).sort((x, y) => y.s - x.s)[0]; return top && top.s >= 0.3 ? { c, acao: 'sugestao', alvo: top.e } : { c, acao: 'criar' }; });
    const acionaveis = cls.filter(x => x.acao !== 'sugestao'), cont = { vincular: acionaveis.filter(x => x.acao === 'vincular').length, criar: acionaveis.filter(x => x.acao === 'criar').length, comSugestao: cls.length - acionaveis.length };
    if (simular) return { simulacao: true, ...cont, itens: cls.slice(0, 300).map(x => ({ cliente: x.c.nome, acao: x.acao, empresa: x.alvo ? x.alvo.nome : '' })) };
    let criadas = 0, vinculadas = 0; const erros = [];
    for (const x of acionaveis.slice(0, lote)) {
      try {
        let e = x.alvo;
        if (!e) { try { e = await bx.criar({ nome: x.c.nome, cidade: x.c.cidade, uf: x.c.uf }); criadas++; } catch (er) { if (er.status === 409 && er.existente) e = er.existente; else throw er; } }
        x.c.empresaBitrixId = e.id; x.c.cidade = x.c.cidade || e.cidade || ''; x.c.uf = x.c.uf || e.uf || ''; x.c.sugestaoId = ''; if (x.acao === 'vincular') vinculadas++;
      } catch (er) { erros.push(`${x.c.nome}: ${er.message}`); }
    }
    save(); store.log('cron', `Empresas no Bitrix24: ${criadas} criada(s), ${vinculadas} vinculada(s) a existentes`);
    return { criadas, vinculadas, restantes: Math.max(0, acionaveis.length - lote), comSugestao: cont.comSugestao, erros: erros.slice(0, 10) };
  }
  // Rotina de hora em hora e botões não podem gravar no Bitrix24 ao mesmo tempo: criariam empresas ou negócios em dobro.
  let sincronizando = false;
  async function umaVez(f) { need(!sincronizando, 'Já há uma sincronização com o Bitrix24 em andamento. Tente de novo em um minuto.', 409); sincronizando = true; try { return await f(); } finally { sincronizando = false; } }
  // ---------- reconciliação com o Bitrix24: empresas, contatos, usuários, funil e etapas ----------
  const ESTAGIO_ATIVO = 'Ativo', INATIVOS = ['suspens', 'cancelad', 'inativ'];
  // Cadastro único: os dados do cliente (nome, CNPJ, razão, cidade, UF, e-mail, telefone) vêm da empresa no Bitrix24. Quem muda lá, muda aqui na próxima sincronização.
  function sincronizarDados(emp, simular) {
    const por = new Map(emp.map(e => [e.id, e])); let n = 0;
    for (const c of d.clientes) { const e = c.empresaBitrixId && por.get(c.empresaBitrixId); if (!e) continue;
      const novo = { nome: e.nome, cnpj: e.cnpj, razao: e.razao, cidade: e.cidade || c.cidade, uf: e.uf || c.uf, email: e.email, telefone: e.telefone, cep: e.cep, bairro: e.bairro };
      const dif = Object.keys(novo).filter(k => novo[k] !== undefined && String(c[k] || '') !== String(novo[k] || '')); if (!dif.length) continue; n++;
      if (!simular) for (const k of dif) c[k] = novo[k]; }
    return n;
  }
  const reconciliar = (o = {}) => (o.simular === false ? umaVez(() => reconciliaTudo(o)) : reconciliaTudo(o));
  async function reconciliaTudo({ simular = true, funis = true } = {}) {
    need(bitrix.enabled, 'Conecte o webhook do Bitrix24 primeiro.', 409);
    const rel = { empresas: 0, contatos: 0, consultoras: 0, criados: 0, vinculados: 0, etapas: 0, desativados: 0, reativados: 0, semEmpresa: 0, erros: [], itens: [] };
    const emp = await bx.listar(true);
    for (const c of d.clientes.filter(x => !x.empresaBitrixId)) {   // 1) empresa: nome igual ou muito parecido e único (sem chute)
      const ex = acharUnica(c.nome, emp);
      if (ex) { rel.empresas++; if (!simular) { c.empresaBitrixId = ex.id; c.cidade = c.cidade || ex.cidade; c.uf = c.uf || ex.uf; c.sugestaoId = ''; } }
    }
    rel.dados = sincronizarDados(emp, simular);
    if (!simular) for (const c of d.clientes.filter(x => x.empresaBitrixId && (!x.cidade || !x.uf))) { const e = emp.find(y => y.id === c.empresaBitrixId); if (e) { c.cidade = c.cidade || e.cidade; c.uf = c.uf || e.uf; } }
    if (!simular) for (const c of d.clientes.filter(x => x.empresaBitrixId && !x.contatoBitrixId && !x.semContatoAuto)) {   // 2) contato: só quando a empresa tem exatamente um
      try { const l = await bx.contatos(c.empresaBitrixId); if (l.length === 1) { c.contatoBitrixId = l[0].id; c.contatoNome = l[0].nome; rel.contatos++; } } catch (e) { rel.erros.push(`contato de ${c.nome}: ${e.message}`); if (rel.erros.length >= 3) break; }   // uma empresa com problema não segura as outras
    }
    try { const us = await usuariosBitrix(), pn = x => String(x).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(' ')[0];   // 3) consultoras ↔ usuários do Bitrix24 pelo primeiro nome
      for (const c of d.consultoras.filter(x => !x.bitrixId && !x.semAuto && x.ativo !== false)) { const m = us.filter(u => pn(u.nome) === pn(c.nome) && !d.consultoras.some(x => x.bitrixId === u.id)); if (m.length === 1) { rel.consultoras++; if (!simular) c.bitrixId = m[0].id; } }
    } catch (e) { rel.erros.push(`usuários: ${e.message}`); }
    if (funis) await sincronizaFunil(); else rel.semEmpresa = d.clientes.filter(c => !c.empresaBitrixId && c.ativo !== false).length;
    if (!simular) { save(); store.log('cron', `Reconciliação com o Bitrix24: ${rel.empresas} empresa(s), ${rel.contatos} contato(s), ${rel.consultoras} consultora(s), ${rel.criados} negócio(s) criado(s), ${rel.vinculados} vinculado(s), ${rel.desativados} desativado(s) pelo funil`); }
    return rel;
    // 4) funil: um negócio por cliente com empresa (reaproveita o que já existe; nunca duplica)
    async function sincronizaFunil() {
    const est = await funil.estagios(d.config.funilId), ativo = est.find(e => new RegExp(`\\b${ESTAGIO_ATIVO}`, 'i').test(e.nome)) || est[0], etapaDe = id => est.find(e => e.id === id) || { nome: '', semantica: '' }, parado = e => e.semantica === 'F' || INATIVOS.some(t => e.nome.toLowerCase().includes(t));   // “Inativo” não é “Ativo”
    const deals = await funil.negocios(d.config.funilId);
    for (const c of d.clientes.filter(x => x.empresaBitrixId && x.ativo !== false && !x.dealId)) {
      const doCli = deals.filter(x => String(x.COMPANY_ID) === c.empresaBitrixId), ex = doCli.find(x => x.CLOSED !== 'Y') || doCli.filter(x => parado(etapaDe(x.STAGE_ID))).at(-1);   // cliente cancelado no funil não ganha negócio novo como “Ativo”
      if (ex) { rel.vinculados++; if (!simular) { c.dealId = String(ex.ID); if (!c.contatoBitrixId && ex.CONTACT_ID && String(ex.CONTACT_ID) !== '0') c.contatoBitrixId = String(ex.CONTACT_ID); } continue; }
      const resp = (d.visitas.filter(v => v.clienteId === c.id).map(v => cons(v.consultora)).find(x => x && x.bitrixId) || cons(c.consultoraPadrao) || {}).bitrixId || '';
      rel.criados++; rel.itens.push({ cliente: c.nome, acao: 'criar' });
      if (simular) continue;
      try {
        const f = { TITLE: `Assessoria recorrente — ${c.nome}`.slice(0, 250), CATEGORY_ID: d.config.funilId, COMPANY_ID: c.empresaBitrixId, STAGE_ID: ativo.id };
        if (resp) f.ASSIGNED_BY_ID = resp; if (c.contatoBitrixId) f.CONTACT_ID = c.contatoBitrixId;
        c.dealId = await funil.criar(f); deals.push({ ID: c.dealId, COMPANY_ID: c.empresaBitrixId, CLOSED: 'N', STAGE_ID: ativo.id });
      } catch (e) { rel.criados--; rel.erros.push(`${c.nome}: ${e.message}`); }
    }
    if (!simular) for (const c of d.clientes.filter(x => x.dealId)) {   // 5) etapa do funil manda no cliente: Suspenso/Cancelado tira da agenda; voltando a Ativo, volta
      const dl = deals.find(x => String(x.ID) === c.dealId); if (!dl) continue; const et = etapaDe(dl.STAGE_ID), inativo = parado(et); c.etapaFunil = et.nome;
      if (inativo && c.ativo !== false) { c.ativo = false; rel.desativados++; } else if (!inativo && c.ativo === false && c.desativadoPeloFunil) { c.ativo = true; rel.reativados++; }
      c.desativadoPeloFunil = inativo;
    }
    rel.semEmpresa = d.clientes.filter(c => !c.empresaBitrixId && c.ativo !== false).length;
    }
  }
  on('POST', '/reconciliar', async (_, __, b) => reconciliar({ simular: b.simular !== false }));
  on('POST', '/vincular-auto', async () => { const r = await reconciliar({ simular: false, funis: false }); return { vinculados: r.empresas, contatos: r.contatos, semEmpresa: r.semEmpresa, erros: r.erros.slice(0, 5) }; });
  on('POST', '/funil/sincronizar', async (_, __, b) => { const r = await reconciliar({ simular: b.simular !== false }); return b.simular !== false ? { simulacao: true, criar: r.criados, vincular: r.vinculados, semEmpresa: r.semEmpresa, dados: r.dados, itens: r.itens.slice(0, 200) } : { criados: r.criados, vinculados: r.vinculados, dados: r.dados, erros: r.erros.slice(0, 20) }; });

  // ---------- consultoras = usuários do Bitrix24 ----------
  async function usuariosBitrix() {
    need(bitrix.enabled, 'Conecte o webhook do Bitrix24 primeiro.', 409);
    const out = []; let start = 0;
    for (let i = 0; i < 20; i++) { const r = await bitrix.call('user.get', { FILTER: { ACTIVE: true }, start }); for (const x of r.result || []) out.push({ id: String(x.ID), nome: [x.NAME, x.LAST_NAME].filter(Boolean).join(' ') }); if (r.next === undefined) break; start = r.next; }
    return out;
  }
  on('GET', '/usuarios-bitrix', usuariosBitrix);
  on('PUT', '/consultoras/([\\w-]+)', async ([id], _, b) => {
    const c = d.consultoras.find(x => x.id === id); need(c, 'Consultora não encontrada.', 404);
    if (b.bitrixId !== undefined) { const bid = String(b.bitrixId || '').replace(/\D/g, ''); need(!bid || !d.consultoras.some(x => x.bitrixId === bid && x.id !== id), 'Esse usuário do Bitrix24 já está ligado a outra consultora.'); c.bitrixId = bid; c.semAuto = !bid; }   // desligada de propósito: a rotina não liga de novo
    if (b.nome !== undefined) { const nome = String(b.nome).trim().slice(0, 60); need(nome.length >= 2, 'Informe o nome.'); need(!d.consultoras.some(x => x.id !== id && x.nome.toLowerCase() === nome.toLowerCase()), 'Já existe uma consultora com esse nome.'); c.nome = nome; }
    let futuras = 0; if (b.ativo !== undefined) { c.ativo = !!b.ativo; if (!c.ativo) futuras = d.visitas.filter(v => v.consultora === id && v.status === 'agendada' && v.data >= hoje()).length; store.log('cron', `Consultora ${c.nome} ${c.ativo ? 'ativada' : 'inativada'}`); }
    save(); return { ...c, visitasFuturas: futuras, modelosAtivos: d.modelos.filter(m => m.consultora === id && m.ativo).length };
  });
  // Passa para outra consultora as visitas futuras agendadas e as recorrências (ex.: quando alguém sai da equipe).
  on('POST', '/consultoras/([\\w-]+)/transferir', async ([id], _, b) => {
    const de = d.consultoras.find(x => x.id === id), para = d.consultoras.find(x => x.id === b.para); need(de && para && de.id !== para.id, 'Escolha a outra consultora.'); need(para.ativo !== false, 'A consultora de destino está inativa.');
    let v = 0, m = 0; for (const x of d.visitas) if (x.consultora === id && x.status === 'agendada' && x.data >= hoje()) { x.consultora = para.id; v++; } for (const x of d.modelos) if (x.consultora === id) { x.consultora = para.id; m++; } for (const c of d.clientes) { if (c.consultoraPadrao === id) c.consultoraPadrao = para.id; if (c.padrao && c.padrao.consultora === id) c.padrao.consultora = para.id; }
    save(); store.log('cron', `${v} visita(s) e ${m} recorrência(s) de ${de.nome} passaram para ${para.nome}`); return { visitas: v, recorrencias: m };
  });
  on('POST', '/consultoras', async (_, __, b) => { const nome = String(b.nome || '').trim().slice(0, 60); need(nome.length >= 2, 'Informe o nome.'); need(!d.consultoras.some(c => c.nome.toLowerCase() === nome.toLowerCase()), 'Já existe uma consultora com esse nome.'); const bid = String(b.bitrixId || '').replace(/\D/g, ''); need(!bid || !d.consultoras.some(x => x.bitrixId === bid), 'Esse usuário do Bitrix24 já está ligado a outra consultora.'); const c = { id: K.uid('co'), nome, bitrixId: bid, ativo: true }; d.consultoras.push(c); save(); return c; });
  on('POST', '/consultoras/visibilidade', async (_, __, b) => {   // quem pode ver a agenda de todas (administradores já veem)
    const ids = [].concat(b.ids || []).map(String).filter(id => d.consultoras.some(c => c.id === id)); d.config.verTudo = [...new Set(ids)]; save(); store.log('cron', `Consultoras que veem tudo: ${ids.map(nomeCons).join(', ') || 'nenhuma'}`); return { verTudo: d.config.verTudo };
  });
  on('POST', '/consultoras/auto', async () => {
    const us = await usuariosBitrix(); let n = 0;
    const pn = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(' ')[0];
    for (const c of d.consultoras.filter(x => !x.bitrixId)) { const m = us.filter(u => pn(u.nome) === pn(c.nome) && !d.consultoras.some(x => x.bitrixId === u.id)); if (m.length === 1) { c.bitrixId = m[0].id; n++; } }
    if (n) save(); return { ligadas: n, pendentes: d.consultoras.filter(c => !c.bitrixId).length };
  });

  // ---------- feriados ----------
  on('GET', '/feriados', async (_, u) => {
    const ano = Number(u.searchParams.get('ano')) || Number(hoje().slice(0, 4)), m = FER.feriados({ cidade: u.searchParams.get('cidade') || '', uf: u.searchParams.get('uf') || '', ano, custom: d.feriadosCustom });
    return [...m].sort().flatMap(([data, l]) => l.map(x => ({ data, ...x })));
  });
  on('GET', '/feriados-custom', async () => d.feriadosCustom);
  on('POST', '/feriados-custom', async (_, __, b) => {
    const nome = String(b.nome || '').trim().slice(0, 80), bruta = String(b.data || '').trim(), g = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(bruta), data = g ? [g[3], g[2].padStart(2, '0'), g[1].padStart(2, '0')].filter(Boolean).join('-') : bruta; need(nome.length >= 2, 'Informe o nome do feriado.');
    try { need(/^(\d{4}-)?\d{2}-\d{2}$/.test(data)); K.dataOk(data.length === 5 ? `2028-${data}` : data); } catch { need(false, 'Data inválida. Use DD/MM (todo ano) ou DD/MM/AAAA.'); }
    const x = { id: K.uid('fc'), data, cidade: String(b.cidade || '').trim().slice(0, 80), uf: String(b.uf || '').trim().toUpperCase().slice(0, 2), nome }; d.feriadosCustom.push(x); save(); return x;
  });
  on('DELETE', '/feriados-custom/([\\w-]+)', async ([id]) => { d.feriadosCustom = d.feriadosCustom.filter(x => x.id !== id); save(); return { ok: true }; });

  // ---------- lista de conferência mensal ----------
  const cOpts = () => ({ consultoraOk: id => !!cons(id), clienteOk: id => d.clientes.some(c => c.id === id) });
  // 2x por semana: cada semana marcada vale as visitas registradas nela (ou o combinado, quando o X foi posto à mão).
  const feitasNoMes = r => { const n = r.freqTipo === 'semanal' ? r.freqN || 1 : 1; if (n < 2) return r.semanas.filter(Boolean).length; const q = [0, 0, 0, 0, 0]; for (const v of d.visitas) if (v.clienteId === r.clienteId && v.status === 'realizada' && v.data.slice(0, 7) === r.mes) q[K.indiceSemana(v.data).i]++; return r.semanas.reduce((s, x, i) => s + (x ? Math.min(n, q[i] || n) : 0), 0); };
  const comFreq = b => { if (b.freqN !== undefined || (b.freqTxt === undefined && b.freqTipo === undefined)) return b; const [tp, n] = K.freqDeTexto(b.freqTxt), tipo = b.freqTipo || tp; return { ...b, freqTipo: tipo, freqN: tipo === tp ? n : 1 }; };
  const confOut = r => { const c = cli().get(r.clienteId) || {}; return { ...r, clienteNome: c.nome || r.estabelecimento, empresaBitrixId: c.empresaBitrixId || '', dealId: c.dealId || '', restricao: c.restricao || '', consultoraNomes: r.consultoras.map(nomeCons).join(' / ') || r.consultoraTxt || '', marcadas: r.semanas.filter(Boolean).length, realizado: feitasNoMes(r), previsto: K.previstoDe(r) }; };
  const resumoMes = mes => {
    const l = d.conferencia.filter(x => x.mes === mes).map(confOut), por = new Map();
    for (const r of l) { if (r.previsto == null) continue; const id = r.consultoras[0] || '', x = por.get(id) || { consultora: id ? nomeCons(id) : 'Sem consultora', linhas: 0, previsto: 0, realizado: 0 }; x.linhas++; x.previsto += r.previsto; x.realizado += Math.min(r.realizado, r.previsto); por.set(id, x); }
    const comFreq = l.filter(r => r.previsto != null), prev = comFreq.reduce((s, r) => s + r.previsto, 0), real = comFreq.reduce((s, r) => s + Math.min(r.realizado, r.previsto), 0);
    const col = Array.from({ length: 5 }, (_, i) => l.filter(r => r.semanas[i]).length), media = (col[0] + col[1] + col[2] + col[3]) / 4;
    return { mes, linhas: l.length, semFrequencia: l.length - comFreq.length, previsto: prev, realizado: real, pct: prev ? Math.round((real / prev) * 100) : null, completas: comFreq.filter(r => r.realizado >= r.previsto).length, porConsultora: [...por.values()].map(x => ({ ...x, pct: x.previsto ? Math.round((x.realizado / x.previsto) * 100) : null })).sort((a, b) => a.consultora.localeCompare(b.consultora)),
      avisoSemana5: l.length >= 20 && col[4] >= 0.8 * l.length && col[4] > 2 * media ? `A 5ª semana está marcada em ${Math.round((col[4] / l.length) * 100)}% das linhas, bem acima das outras semanas. Confira se são mesmo visitas concluídas.` : '' };
  };
  const confOk = id => d.conferencia.find(x => x.id === id) || (() => { throw Object.assign(new Error('Registro não encontrado.'), { status: 404 }); })();
  // Indicadores do cronograma (mês), a partir das visitas registradas. Respeita o escopo da consultora.
  on('GET', '/dashboard', async (_, u, __, user) => {
    const esc = escopo(user), mes = u.searchParams.get('mes') || hoje().slice(0, 7), fc = esc || u.searchParams.get('consultora') || ''; need(K.MES_OK(mes), 'Mês inválido.');
    const h0 = hoje(), pct = (a, b) => (b ? Math.round((a / b) * 100) : null), vis = d.visitas.filter(v => !fc || v.consultora === fc), noMes = m => vis.filter(v => v.data.slice(0, 7) === m);
    const conta = l => { const r = { total: l.length, realizadas: 0, semRelato: 0, semRegistro: 0, aRealizar: 0, minARealizar: 0, faltou: 0, remarcadas: 0, canceladas: 0, minPrev: 0, minReal: 0 };
      for (const v of l) { if (v.status === 'realizada') { r.realizadas++; r.minReal += v.min; if ((v.registro || {}).lote) r.semRelato++; } else if (v.status === 'agendada') { if (v.data < h0) r.semRegistro++; else { r.aRealizar++; r.minARealizar += v.min; } } else if (v.status === 'faltou') r.faltou++; else if (v.status === 'remarcada') r.remarcadas++; else if (v.status === 'cancelada') r.canceladas++;
        if (v.status !== 'cancelada' && v.status !== 'remarcada') r.minPrev += v.min; }
      r.vencidas = r.realizadas + r.semRegistro + r.faltou; r.cumprimento = pct(r.realizadas, r.vencidas); return r; };
    const lm = noMes(mes), k = conta(lm), cm = cli();
    const porConsultora = d.consultoras.filter(c => (!fc || c.id === fc) && (c.ativo !== false || lm.some(v => v.consultora === c.id))).map(c => ({ id: c.id, nome: c.nome, ativo: c.ativo !== false, ...conta(lm.filter(v => v.consultora === c.id)), clientes: new Set(lm.filter(v => v.consultora === c.id).map(v => v.clienteId)).size })).filter(x => x.total).sort((a, b) => b.total - a.total);
    const meses = []; { let [y, m] = mes.split('-').map(Number); for (let i = 5; i >= 0; i--) { const t = new Date(Date.UTC(y, m - 1 - i, 1)); meses.push(`${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`); } }
    const serie = meses.map(m => { const c = conta(noMes(m)); return { mes: m, previstas: c.total - c.canceladas - c.remarcadas, realizadas: c.realizadas, cumprimento: c.cumprimento, horas: c.minReal }; });
    const porCli = new Map(); for (const v of lm) { if (v.status === 'cancelada' || v.status === 'remarcada') continue; const x = porCli.get(v.clienteId) || { id: v.clienteId, nome: (cm.get(v.clienteId) || {}).nome || '?', previstas: 0, realizadas: 0, semRegistro: 0 }; x.previstas++; if (v.status === 'realizada') x.realizadas++; if (v.status === 'agendada' && v.data < h0) x.semRegistro++; porCli.set(v.clienteId, x); }
    const clientes = [...porCli.values()], semVisita = clientes.filter(x => !x.realizadas && x.previstas && lm.some(v => v.clienteId === x.id && v.data < h0 && v.status !== 'cancelada' && v.status !== 'remarcada')).sort((a, b) => b.previstas - a.previstas).slice(0, 15);
    const atrasadasTotal = vis.filter(v => v.status === 'agendada' && v.data < h0).length, mods = d.modelos.filter(m => !fc || m.consultora === fc);
    const diaSem = [0, 1, 2, 3, 4, 5, 6].map(i => ({ dia: K.DIAS[i], visitas: lm.filter(v => v.status !== 'cancelada' && v.status !== 'remarcada' && K.dow(v.data) === i).length })).filter((x, i) => i < 5 || x.visitas);
    return { mes, escopoProprio: !!esc, ...k, atrasadasTotal, porConsultora, serie, diaSemana: diaSem,
      clientes: { previstos: clientes.length, atendidos: clientes.filter(x => x.realizadas).length, cobertura: pct(clientes.filter(x => x.realizadas).length, clientes.length), semVisita, comAtraso: clientes.filter(x => x.semRegistro).sort((a, b) => b.semRegistro - a.semRegistro).slice(0, 10) },
      origem: { recorrencia: lm.filter(v => v.origem === 'recorrencia').length, manual: lm.filter(v => v.origem !== 'recorrencia').length }, recorrencias: { ativas: mods.filter(m => m.ativo).length, pausadas: mods.filter(m => !m.ativo).length },
      feriados: lm.filter(v => /Remarcada de [\d/]+: feriado \(/.test(v.obs || '')).length, mediaMin: k.realizadas ? Math.round(k.minReal / k.realizadas) : 0 };
  });
  on('GET', '/conferencia/meses', async () => {
    const ms = [...new Set([hoje().slice(0, 7), ...Object.keys(d.confMeses), ...d.conferencia.map(x => x.mes)])].sort().reverse();
    return ms.map(m => ({ mes: m, linhas: d.conferencia.filter(x => x.mes === m).length, obs: (d.confMeses[m] || {}).obs || [] }));
  });
  on('GET', '/conferencia/resumo', async (_, u, __, user) => { const m = u.searchParams.get('mes') || ''; need(K.MES_OK(m), 'Mês inválido.'); const r = resumoMes(m), esc = escopo(user); if (esc) { const meu = nomeCons(esc); r.porConsultora = r.porConsultora.filter(x => x.consultora === meu); } return r; });
  on('GET', '/conferencia/geral', async () => d.confGeral);
  on('PUT', '/conferencia/geral', async (_, __, b) => { d.confGeral = { obsClientes: [].concat(b.obsClientes || []).map(x => String(x).slice(0, 300)).filter(Boolean).slice(0, 100) }; save(); return d.confGeral; });
  on('PUT', '/conferencia/mes/(\\d{4}-\\d{2})', async ([m], _, b) => { need(K.MES_OK(m), 'Mês inválido.'); (d.confMeses[m] ||= { obs: [] }).obs = [].concat(b.obs || []).map(x => String(x).slice(0, 300)).filter(Boolean).slice(0, 50); save(); return d.confMeses[m]; });
  on('GET', '/conferencia', async (_, u, __, user) => {
    const q = u.searchParams, mes = q.get('mes') || '', t = semAcento(q.get('q')), fc = escopo(user) || q.get('consultora') || '', ff = q.get('freq') || '', fv = q.get('vinculo') || '', pp = 40, pg = Math.max(1, Number(q.get('page')) || 1);
    let l = d.conferencia.filter(x => (!mes || x.mes === mes) && (!fc || x.consultoras.includes(fc)) && (!ff || x.freqTipo === ff)).map(confOut)
      .filter(x => (!t || semAcento(`${x.clienteNome} ${x.estabelecimento} ${x.obs}`).includes(t)) && (!fv || (fv === 'sem' ? !x.empresaBitrixId : !!x.empresaBitrixId)));
    const paginas = Math.max(1, Math.ceil(l.length / pp)), p = Math.min(pg, paginas);
    return { total: l.length, pagina: p, paginas, itens: l.slice((p - 1) * pp, p * pp), marcadas: l.reduce((s, x) => s + x.marcadas, 0) };
  });
  on('GET', '/clientes/([\\w-]+)/conferencia', async ([id], _, __, user) => d.conferencia.filter(x => x.clienteId === id && (!escopo(user) || x.consultoras.includes(escopo(user)))).sort((a, b) => b.mes.localeCompare(a.mes)).map(confOut));
  on('POST', '/conferencia', async (_, __, b) => { const v = K.validaConferencia(comFreq(b), cOpts()), c = d.clientes.find(x => x.id === v.clienteId); need(!d.conferencia.some(x => x.mes === v.mes && x.clienteId === v.clienteId), 'Esse cliente já está na lista deste mês.'); const x = { id: K.uid('cf'), ...v, estabelecimento: c.nome }; d.conferencia.push(x); save(); return confOut(x); });
  on('PUT', '/conferencia/([\\w-]+)', async ([id], _, b) => { const r = confOk(id), v = K.validaConferencia({ ...r, ...(b.freqTxt === undefined || (b.freqTxt === r.freqTxt && (b.freqTipo ?? r.freqTipo) === r.freqTipo) ? b : comFreq(b)) }, cOpts()); const n = { ...r, ...v, id }; d.conferencia[d.conferencia.indexOf(r)] = n; save(); return confOut(n); });
  on('DELETE', '/conferencia/([\\w-]+)', async ([id]) => { confOk(id); d.conferencia = d.conferencia.filter(x => x.id !== id); save(); return { ok: true }; });

  // Frequência padrão do cliente: guarda o combinado e cria a recorrência com um clique.
  // ---- Cadastro único do cliente: edita aqui e grava no Bitrix24 (ou edita no Bitrix24 e a sincronização traz) + consulta à Receita Federal pelo CNPJ ----
  on('PUT', '/clientes/([\\w-]+)/cadastro', async ([id], _, b) => {
    const c = d.clientes.find(x => x.id === id); need(c, 'Cliente não encontrado.', 404);
    const dados = {}; for (const k of ['nome', 'cnpj', 'razao', 'cidade', 'uf', 'cep', 'bairro', 'email', 'telefone']) if (b[k] !== undefined) dados[k] = String(b[k]).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 160);
    if (dados.nome !== undefined) { need(dados.nome.length >= 2, 'Informe o nome do cliente.'); need(!d.clientes.some(x => x.id !== id && chave(x.nome) === chave(dados.nome)), 'Já existe outro cliente com esse nome no cronograma.'); }
    if (dados.cnpj) { need(cnpjApi ? cnpjApi.cnpjValido(dados.cnpj) : dados.cnpj.replace(/\D/g, '').length === 14, 'CNPJ inválido.'); dados.cnpj = dados.cnpj.replace(/\D/g, ''); }
    if (dados.email) need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dados.email), 'E-mail inválido.'); if (dados.uf) { dados.uf = dados.uf.toUpperCase().slice(0, 2); need(/^[A-Z]{2}$/.test(dados.uf), 'UF inválida.'); }
    let noBitrix = false; if (c.empresaBitrixId && bitrix.enabled) { await bx.atualizar(c.empresaBitrixId, dados); noBitrix = true; }
    Object.assign(c, dados); save(); store.log('cron', `Cadastro de ${c.nome} atualizado${noBitrix ? ' (gravado no Bitrix24)' : ' (só no app: sem empresa no Bitrix24)'}`); return { ...c, gravadoNoBitrix: noBitrix };
  });
  on('POST', '/clientes/consultar-cnpj', async (_, __, b) => { need(cnpjApi, 'Consulta de CNPJ indisponível.', 409); return cnpjApi.consultar(b.cnpj); });   // dados públicos da Receita (BrasilAPI) para pré-preencher
  on('POST', '/clientes/sincronizar-dados', async (_, __, b) => { need(bitrix.enabled, 'Conecte o webhook do Bitrix24 primeiro.', 409); const emp = await bx.listar(true), n = sincronizarDados(emp, b.simular !== false); if (b.simular === false && n) save(); return { alterados: n, simulacao: b.simular !== false }; });
  // Completa, pela Receita, razão social/cidade/UF vazios das empresas dos clientes do cronograma (nada preenchido é sobrescrito).
  on('POST', '/clientes/completar-cnpj', async (_, __, b) => {
    need(bitrix.enabled && cnpjApi, 'Conecte o webhook do Bitrix24 primeiro.', 409); const simular = b.simular !== false, lote = Math.min(40, Math.max(1, Number(b.lote) || 20)), emp = await bx.listar(true), ids = new Set(d.clientes.map(c => c.empresaBitrixId).filter(Boolean));
    const pend = emp.filter(e => ids.has(e.id) && cnpjApi.cnpjValido(e.cnpj) && (!e.razao || !e.cidade || !e.uf) && !(d.cnpjFalhas || {})[e.cnpj]);
    if (simular) return { simulacao: true, pendentes: pend.length, semCnpj: emp.filter(e => ids.has(e.id) && !cnpjApi.cnpjValido(e.cnpj)).length };
    let completas = 0; const erros = []; d.cnpjFalhas ||= {};
    for (const e of pend.slice(0, lote)) { try { const r = await cnpjApi.consultar(e.cnpj); if (await bx.completar(e.id, r)) completas++; else d.cnpjFalhas[e.cnpj] = 'nada a completar'; } catch (er) { if (er.status === 429) { erros.push('Limite de consultas da Receita atingido; tente de novo em alguns minutos.'); break; } d.cnpjFalhas[e.cnpj] = er.message.slice(0, 80); erros.push(`${e.nome}: ${er.message}`); } await new Promise(r => setTimeout(r, 350)); }
    sincronizarDados(await bx.listar(true), false); save(); return { completas, restantes: Math.max(0, pend.length - lote), erros: erros.slice(0, 10) };
  });
  on('POST', '/clientes/([\\w-]+)/recorrencia', async ([id], _, b, user) => {
    const c = d.clientes.find(x => x.id === id); need(c, 'Cliente não encontrado.', 404);
    const p = { freq: b.freq, cada: b.cada, data: b.data, min: b.min, consultora: b.consultora, fim: b.fim, clienteId: id }, m = { id: K.uid('md'), ...K.validaModelo(p, vOpts()) };
    exigeAtiva(m.consultora); need(podeNaConsultora(user, m.consultora), 'Você só altera a agenda da sua própria consultoria.', 403);
    semRepetida(m);
    d.modelos.push(m); c.padrao = { freq: m.freq, cada: m.cada, min: m.min, consultora: m.consultora, dow: m.dow }; if (!c.consultoraPadrao) c.consultoraPadrao = m.consultora;
    const criadas = gerarAdiante({ semanas: 8, modelo: m }); save(); return { modelo: m, criadas };
  });
  // ---------- modelos de recorrência ----------
  on('GET', '/modelos', async (_, __, ___, user) => d.modelos.filter(m => !escopo(user) || m.consultora === escopo(user)).map(m => ({ ...m, clienteNome: (cli().get(m.clienteId) || {}).nome || '?', consultoraNome: nomeCons(m.consultora), diaNome: K.DIAS[m.dow], freqNome: m.freq === 'personalizado' ? `A cada ${m.cada} semana(s)` : K.FREQ_MODELO[m.freq] })));
  on('POST', '/modelos', async (_, __, b, user) => {
    const m = { id: K.uid('md'), ...K.validaModelo(b, vOpts()) }; exigeAtiva(m.consultora); need(podeNaConsultora(user, m.consultora), 'Você só altera a agenda da sua própria consultoria.', 403);
    d.modelos.push(m); const criadas = gerarAdiante({ semanas: 8, modelo: m }); save(); return { modelo: m, criadas };
  });
  on('PUT', '/modelos/([\\w-]+)', async ([id], _, b, user) => {
    const m = d.modelos.find(x => x.id === id); need(m, 'Modelo não encontrado.', 404); need(podeNaConsultora(user, m.consultora), 'Você só altera a agenda da sua própria consultoria.', 403);
    if ((b.ativo !== undefined || b.auto !== undefined) && b.freq === undefined && b.fim === undefined) { if (b.ativo !== undefined) m.ativo = !!b.ativo; if (b.auto !== undefined) { m.auto = !!b.auto; if (m.auto) gerarAdiante({ semanas: 4, modelo: m }); } save(); return m; }
    const n = K.validaModelo({ ...m, data: b.data || m.inicio || FER.somaDias(m.ancora, m.dow), ...b }, vOpts()); need(podeNaConsultora(user, n.consultora), 'Você só altera a agenda da sua própria consultoria.', 403);
    Object.assign(m, n, { ativo: b.ativo !== undefined ? !!b.ativo : m.ativo }); save(); return m;
  });
  on('DELETE', '/modelos/([\\w-]+)', async ([id], _, b, user) => {   // as visitas já criadas ficam; só deixa de gerar novas
    const m = d.modelos.find(x => x.id === id); need(m, 'Modelo não encontrado.', 404); need(podeNaConsultora(user, m.consultora), 'Você só altera a agenda da sua própria consultoria.', 403);
    d.modelos = d.modelos.filter(x => x.id !== id); save(); return { ok: true };
  });
  on('POST', '/modelos/gerar', async (_, __, b) => ({ criadas: gerarAdiante({ semanas: Math.min(12, Math.max(1, Number(b.semanas) || 4)) }) }));

  const AG = require('./cronAgenda').criaAgenda({ on, d, need, cons, nomeCons, cli, escopo, podeNaConsultora, visitaOk, minha, comFer, save, store, marcaConferencia, hoje, ia, bitrix, abertasDe, exigeAtiva, comentarNoNegocio, gestoresPadrao: gestores });
  // sinais de cada cliente para a Carteira: faltas em 90 dias, última visita feita e pendência vencida (visita sem registro não conta como sumiço)
  function sinais() {
    const h = hoje(), de = new Date(Date.parse(h + 'T00:00:00Z') - 90 * 864e5).toISOString().slice(0, 10), porCli = new Map(), out = new Map(); for (const v of d.visitas) (porCli.get(v.clienteId) || porCli.set(v.clienteId, []).get(v.clienteId)).push(v);
    for (const c of d.clientes) { if (!c.empresaBitrixId) continue; const l = porCli.get(c.id) || [], feitas = l.filter(v => v.status === 'realizada').map(v => v.data).sort(), ultima = feitas.at(-1) || '', semReg = l.some(v => !['realizada', 'faltou', 'cancelada', 'remarcada'].includes(v.status) && v.data < h && v.data > ultima);
      out.set(String(c.empresaBitrixId), { faltas: l.filter(v => v.status === 'faltou' && v.data >= de && v.data <= h).length, ultima, temAgenda: !semReg && !!ultima, pendVencidas: l.flatMap(v => (v.relatorio && v.relatorio.nc) || []).filter(n => !n.resolvida && n.prazo && n.prazo < h).length }); }
    return out;
  }
  return {
    sinais, avisar: AG.avisar, reconciliar, comFer, gerarAdiante, dados: () => d,
    async handle(method, pathname, u, readBody, user) {
      for (const [m, re, h] of routes) { const g = m === method && pathname.match(re); if (g) return { json: await h(g.slice(1), u, ['POST', 'PUT'].includes(method) ? await readBody() : {}, user) }; }
      return null;
    },
  };
}
module.exports = { createCronApi };
