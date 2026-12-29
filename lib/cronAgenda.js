'use strict';
// Agenda do cronograma: mudança de data, ações em lote com desfazer, atrasadas, "Meu dia", carga do dia, redistribuição, avisos no Bitrix24 e IA.
const K = require('./cron'), FER = require('./feriados'), A = require('./iaAgenda');
const br = x => String(x || '').slice(0, 10).split('-').reverse().join('/'), brc = x => br(x).slice(0, 5), DIA = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'], norm = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const minutos = hm => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)), ocupa = v => v.status === 'agendada' || v.status === 'realizada', limpo = (x, n) => String(x == null ? '' : x).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, n);
const distancia = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);

function criaAgenda({ on, d, need, cons, nomeCons, cli, escopo, podeNaConsultora, visitaOk, minha, comFer, save, store, marcaConferencia, hoje, ia, bitrix, abertasDe, exigeAtiva, comentarNoNegocio, gestoresPadrao = () => [] }) {
  const quem = u => (u && (u.nome || u.usuario)) || 'sistema', admin = u => !u || u.perfil === 'admin', limite = () => Number(d.config.cargaDia) || 480;
  const avisosCfg = () => ({ manha: true, tarde: true, semanal: true, gestores: [], ...(d.config.avisos || {}) });
  const doDia = (consultora, data, menos) => d.visitas.filter(v => v.consultora === consultora && v.data === data && v.id !== menos && ocupa(v));
  const colide = (a, b) => !!(a.hora && b.hora) && minutos(a.hora) < minutos(b.hora) + b.min && minutos(b.hora) < minutos(a.hora) + a.min;
  const soma = l => l.reduce((s, v) => s + v.min, 0);
  // O que merece atenção ao colocar uma visita num dia. Só avisa: quem decide é a pessoa.
  function avisosDia(v) {
    const l = doDia(v.consultora, v.data, v.id), out = [], total = soma(l) + v.min, cm = cli(), c = cm.get(v.clienteId), nome = x => (cm.get(x.clienteId) || {}).nome || '?';
    if (total > limite()) out.push(`${nomeCons(v.consultora)} fica com ${K.fmtMin(total)} de visitas em ${brc(v.data)} (o limite do dia é ${K.fmtMin(limite())}).`);
    for (const x of l) if (colide(v, x)) out.push(`Horário junto com ${nome(x)} (${x.hora}, ${K.fmtMin(x.min)}).`);
    if (d.visitas.some(x => x.id !== v.id && x.clienteId === v.clienteId && x.data === v.data && ocupa(x))) out.push('Este cliente já tem visita nesse dia.');
    if (c && c.ativo === false) out.push('Este cliente está suspenso ou cancelado.');
    if (c) { const f = K.feriadoDoDia(c, v.data, d.feriadosCustom, new Map()); if (f.feriado.length) out.push(`Feriado na cidade do cliente: ${f.feriado.map(x => x.nome).join(' / ')}.`); }
    if (K.dow(v.data) > 4) out.push('A data cai no fim de semana.');
    return out;
  }
  // Vencida ou de hoje: a original fica como remarcada e nasce outra. Ainda no futuro: é só ajuste de agenda.
  function mudaData(v, data, { user, motivo = '', consultora = v.consultora } = {}) {
    data = K.dataOk(data); need(data !== v.data, 'Escolha uma data diferente da atual.'); need(['agendada', 'faltou'].includes(v.status), 'Só dá para mudar a data de visita agendada ou que não aconteceu.');
    need(!d.visitas.some(x => x.id !== v.id && x.clienteId === v.clienteId && x.data === data && x.status === 'agendada'), `Este cliente já tem visita marcada em ${br(data)}.`);
    const nota = motivo ? `: ${limpo(motivo, 200)}` : '';
    if (v.status === 'agendada' && v.data > hoje()) { v.obs = [v.obs, `Movida de ${br(v.data)}${nota}`].filter(Boolean).join(' · ').slice(0, 500); v.data = data; v.consultora = consultora; return { nova: v, criada: false }; }
    const nova = { id: K.uid('vs'), data, min: v.min, consultora, clienteId: v.clienteId, status: 'agendada', obs: `Remarcada de ${br(v.data)}${nota}`, origem: 'manual', remarcadaDe: v.id, ...(v.hora ? { hora: v.hora } : {}) };
    if (v.status === 'agendada') v.status = 'remarcada'; v.obs = [v.obs, `Remarcada para ${br(data)}${nota}`].filter(Boolean).join(' · ').slice(0, 500); v.remarcadaPara = nova.id; v.remarcada = { em: new Date().toISOString(), por: quem(user) }; d.visitas.push(nova);
    return { nova, criada: true };
  }
  // Melhores datas para uma visita: dia útil na cidade do cliente, com espaço na agenda e perto de outras visitas.
  function sugereDatas(v, { n = 3, desde = FER.somaDias(hoje(), 1), reserva = [], consultora = v.consultora } = {}) {
    const cm = cli(), c = cm.get(v.clienteId) || {}, cache = new Map(), out = [], perto = x => { const o = cm.get(x.clienteId) || {}; return c.bairro && norm(o.bairro) === norm(c.bairro) && norm(o.cidade) === norm(c.cidade) ? 2 : !c.cidadeAssumida && !o.cidadeAssumida && norm(o.cidade) === norm(c.cidade) ? 1 : 0; };
    for (let i = 0; i < 45 && out.length < 15; i++) {
      const data = FER.somaDias(desde, i); if (K.dow(data) > 4 || data === v.data || K.feriadoDoDia(c, data, d.feriadosCustom, cache).feriado.length) continue;
      const res = reserva.filter(x => x.data === data), l = [...doDia(consultora, data, v.id), ...res.filter(x => x.consultora === consultora)], carga = soma(l);
      if (carga + v.min > limite() || l.some(x => colide(v, x)) || d.visitas.some(x => x.id !== v.id && x.clienteId === v.clienteId && x.data === data && ocupa(x)) || res.some(x => x.clienteId === v.clienteId)) continue;
      const p = Math.max(0, ...l.map(perto)), mesmo = K.dow(data) === K.dow(v.data);
      out.push({ data, nota: i - p * 3 - (mesmo ? 1 : 0), motivo: [carga ? `${K.fmtMin(carga)} já marcadas` : 'dia livre', p === 2 ? 'perto de outra visita (mesmo bairro)' : p === 1 ? 'outra visita na mesma cidade' : '', mesmo ? 'mesmo dia da semana' : ''].filter(Boolean).join(', ') });
    }
    return out.sort((a, b) => a.nota - b.nota || a.data.localeCompare(b.data)).slice(0, n).map(({ data, motivo }) => ({ data, dia: DIA[K.dow(data)], motivo }));
  }
  const proximaDo = (v, dias = 30) => { const l = d.visitas.filter(x => x.id !== v.id && x.clienteId === v.clienteId && x.status === 'agendada' && x.data >= hoje() && distancia(hoje(), x.data) <= dias).map(x => x.data).sort(); return l[0] || ''; };
  // Dados que os cartões mostram: cidade, pendências abertas do cliente e última visita feita.
  function rica(l) {
    const cm = cli(), pend = new Map(), ult = new Map();
    for (const x of d.visitas) { if (x.relatorio) for (const z of x.relatorio.nc) if (!z.resolvida) pend.set(x.clienteId, [...(pend.get(x.clienteId) || []), x.data]); if (x.status === 'realizada' && x.data > (ult.get(x.clienteId) || '')) ult.set(x.clienteId, x.data); }
    return comFer(l).map(v => { const c = cm.get(v.clienteId) || {}; return { ...v, cidade: c.cidadeAssumida ? '' : c.cidade || '', uf: c.cidadeAssumida ? '' : c.uf || '', bairro: c.bairro || '', cuidado: c.restricao || '', suspenso: c.ativo === false, pend: (pend.get(v.clienteId) || []).filter(z => z <= v.data).length, ultima: ult.get(v.clienteId) || '' }; });
  }
  const vencidas = f => d.visitas.filter(v => v.status === 'agendada' && v.data < hoje() && f(v)), porHora = (a, b) => (a.hora || '99').localeCompare(b.hora || '99') || a.clienteNome.localeCompare(b.clienteNome);
  const alvo = (user, u) => { const e = escopo(user), q = u.searchParams.get('consultora') || ''; return e || q; };

  on('GET', '/agenda-dia', async (_, u, __, user) => {   // conferência enquanto a pessoa preenche a visita
    const q = u.searchParams, consultora = q.get('consultora') || '', data = K.dataOk(q.get('data')), e = escopo(user); need(cons(consultora) && (!e || e === consultora), 'Consultora não encontrada.', 404); const min = Math.max(0, Number(q.get('min')) || 0), v = { id: q.get('id') || '', consultora, data, min, hora: K.horaOk(q.get('hora')), clienteId: q.get('clienteId') || '' };
    return { visitas: rica(doDia(consultora, data, v.id)).sort(porHora).map(x => ({ hora: x.hora || '', cliente: x.clienteNome, min: x.min, cidade: x.cidade })), avisos: avisosDia(v) };
  });
  on('GET', '/meu-dia', async (_, u, __, user) => {
    const meu = user && user.bitrixId ? d.consultoras.find(c => c.bitrixId === user.bitrixId) : null, id = alvo(user, u) || (meu || {}).id || '', h0 = hoje(); if (!cons(id)) return { consultora: '', hoje: [], atrasadas: [], proximas: [], totalAtrasadas: 0 };
    const l = d.visitas.filter(v => v.consultora === id), atr = rica(l.filter(v => v.status === 'agendada' && v.data < h0)).sort((a, b) => b.data.localeCompare(a.data));
    return { consultora: id, nome: nomeCons(id), data: h0, limite: limite(), minutos: soma(l.filter(v => v.data === h0 && ocupa(v))), hoje: rica(l.filter(v => v.data === h0 && ['agendada', 'realizada', 'faltou'].includes(v.status))).sort(porHora), atrasadas: atr.slice(0, 5), totalAtrasadas: atr.length, proximas: rica(l.filter(v => v.status === 'agendada' && v.data > h0 && distancia(h0, v.data) <= 7)).sort((a, b) => a.data.localeCompare(b.data) || porHora(a, b)).slice(0, 12) };
  });
  on('GET', '/atrasadas', async (_, u, __, user) => {
    const id = alvo(user, u), t = norm(u.searchParams.get('q')), h0 = hoje(), l = rica(vencidas(v => !id || v.consultora === id)).filter(v => !t || norm(`${v.clienteNome} ${v.obs}`).includes(t)).map(v => ({ ...v, dias: distancia(v.data, h0) })), g = new Map();
    for (const v of l.sort((a, b) => a.data.localeCompare(b.data) || a.clienteNome.localeCompare(b.clienteNome))) { const x = g.get(v.consultora) || { id: v.consultora, nome: v.consultoraNome, total: 0, ate7: 0, ate30: 0, mais30: 0, itens: [] }; x.total++; x[v.dias <= 7 ? 'ate7' : v.dias <= 30 ? 'ate30' : 'mais30']++; x.itens.push(v); g.set(v.consultora, x); }
    const vis = (d.lotes || []).filter(x => admin(user) || x.por === quem(user));
    return { total: l.length, maisAntiga: (l[0] || {}).data || '', grupos: [...g.values()].sort((a, b) => b.total - a.total), lotes: vis.slice(-5).reverse().map(x => ({ id: x.id, em: x.em, por: x.por, texto: x.texto, n: x.itens.length, desfeito: x.desfeito || '' })) };
  });
  on('GET', '/visitas/([\\w-]+)/sugestoes', async ([id], _, __, user) => { const v = minha(id, user); return { datas: sugereDatas(v), proxima: proximaDo(v) }; });
  on('POST', '/sugestoes', async (_, __, b, user) => {   // datas para várias visitas, sem encher o mesmo dia
    const reserva = [], l = [].concat(b.ids || []).map(String).slice(0, 400).map(id => d.visitas.find(v => v.id === id)).filter(v => v && v.status === 'agendada' && podeNaConsultora(user, v.consultora)); need(l.length, 'Nenhuma visita selecionada.');
    return { itens: l.map(v => { const s = sugereDatas(v, { n: 1, reserva })[0]; if (s) reserva.push({ ...v, data: s.data }); const c = cli().get(v.clienteId) || {}; return { id: v.id, cliente: c.nome || '?', consultora: nomeCons(v.consultora), de: v.data, data: s ? s.data : '', motivo: s ? s.motivo : 'sem espaço nos próximos 45 dias', proxima: proximaDo(v) }; }) };
  });

  // ---------- lote com desfazer ----------
  const CAMPOS = ['status', 'data', 'consultora', 'obs', 'registro', 'registros', 'remarcadaPara', 'remarcada', 'loteId'], foto = v => JSON.parse(JSON.stringify(Object.fromEntries(CAMPOS.map(k => [k, v[k]])))), volta = (v, a) => { for (const k of CAMPOS) if (a[k] === undefined) delete v[k]; else v[k] = a[k]; };
  on('POST', '/visitas/lote', async (_, __, b, user) => {
    const acao = b.acao || b.status, itens = b.itens ? [].concat(b.itens).filter(x => x && x.id) : [].concat(b.ids || []).map(id => ({ id })), motivo = limpo(b.motivo, 500), fim = ['realizada', 'faltou', 'cancelada'].includes(acao);
    need(fim || ['remarcar', 'trocar'].includes(acao), 'Situação inválida.'); need(itens.length, 'Nenhuma visita selecionada.'); need(itens.length <= 400, 'Selecione no máximo 400 visitas por vez.'); if (fim) need(motivo.length >= 5, acao === 'realizada' ? 'Escreva o que foi feito nessas visitas.' : 'Informe o motivo.');
    if (acao === 'trocar') for (const x of itens) { need(cons(x.consultora), 'Escolha a consultora.'); exigeAtiva(x.consultora); need(podeNaConsultora(user, x.consultora), 'Você só altera a agenda da sua própria consultoria.', 403); }
    const lote = { id: K.uid('lt'), em: new Date().toISOString(), por: quem(user), acao, itens: [] }, h0 = hoje(), fora = [];
    for (const x of itens) {
      const v = d.visitas.find(y => y.id === String(x.id)); if (!v || v.status !== 'agendada' || !podeNaConsultora(user, v.consultora) || lote.itens.some(y => y.id === v.id)) { fora.push('visita que não está mais agendada'); continue; } if ((acao === 'realizada' || acao === 'faltou') && v.data > h0) { fora.push('visita que ainda não chegou'); continue; }
      const antes = foto(v); let nova = '';
      if (fim) { v.status = acao; const reg = { em: lote.em, por: lote.por, resultado: acao, resumo: motivo, pendencias: '', min: v.min, lote: true }; v.registros = [...(v.registros || []), reg].slice(-20); v.registro = reg; if (acao === 'realizada') marcaConferencia(v.clienteId, v.data); }
      else if (acao === 'trocar') { if (x.consultora === v.consultora) { fora.push('visita que já era dessa consultora'); continue; } v.obs = [v.obs, `Passou de ${nomeCons(v.consultora)} para ${nomeCons(x.consultora)}`].filter(Boolean).join(' · ').slice(0, 500); v.consultora = x.consultora; }
      else { try { const r = mudaData(v, x.data, { user, motivo }); if (r.criada) nova = r.nova.id; } catch (e) { volta(v, antes); fora.push(e.message); continue; } }
      v.loteId = lote.id; lote.itens.push({ id: v.id, antes, depois: [v.status, v.data, v.consultora].join('|'), ...(nova ? { nova } : {}) });
    }
    if (lote.itens.length) { const n = lote.itens.length; lote.texto = fim ? `${n} visita(s): ${K.STATUS[acao].toLowerCase()}` : acao === 'trocar' ? `${n} visita(s) trocaram de consultora` : `${n} visita(s) com nova data`; d.lotes = [...(d.lotes || []), lote].slice(-30); save(); store.log('cron', `${lote.texto} em lote, por ${lote.por}`); }
    return { atualizadas: lote.itens.length, ignoradas: fora.length, motivos: [...new Set(fora)].slice(0, 5), lote: lote.itens.length ? lote.id : '' };
  });
  on('POST', '/lotes/([\\w-]+)/desfazer', async ([id], _, __, user) => {
    const l = (d.lotes || []).find(x => x.id === id); need(l, 'Ação não encontrada.', 404); need(admin(user) || l.por === quem(user), 'Só quem fez a ação ou um administrador pode desfazer.', 403); need(!l.desfeito, 'Esta ação já foi desfeita.'); let n = 0, mantidas = 0;
    for (const x of l.itens) {   // o que alguém mexeu depois fica como está
      const v = d.visitas.find(y => y.id === x.id), nova = x.nova && d.visitas.find(y => y.id === x.nova); if (!v || v.loteId !== l.id || [v.status, v.data, v.consultora].join('|') !== x.depois || (v.registro || {}).em !== (l.acao === 'remarcar' || l.acao === 'trocar' ? (x.antes.registro || {}).em : l.em) || (x.nova && (!nova || nova.status !== 'agendada' || (nova.registros || []).length))) { mantidas++; continue; }
      const era = v.status; if (nova) d.visitas = d.visitas.filter(y => y.id !== nova.id); volta(v, x.antes); if (era === 'realizada') marcaConferencia(v.clienteId, v.data); n++;
    }
    l.desfeito = new Date().toISOString(); save(); store.log('cron', `Desfeito por ${quem(user)}: ${l.texto} (${n} voltaram, ${mantidas} mantidas)`); return { desfeitas: n, mantidas };
  });

  // ---------- redistribuir quando alguém falta (regra fixa, sem IA) ----------
  on('POST', '/redistribuir', async (_, __, b, user) => {
    need(!user || user.perfil !== 'operacional', 'Só a gestão redistribui a agenda.', 403); const id = String(b.consultora || ''), de = K.dataOk(b.de), ate = K.dataOk(b.ate || b.de); need(cons(id), 'Escolha a consultora.'); need(ate >= de && distancia(de, ate) <= 31, 'Escolha um período de até 31 dias.');
    const cm = cli(), l = d.visitas.filter(v => v.consultora === id && v.status === 'agendada' && v.data >= hoje() && v.data >= de && v.data <= ate).sort((a, x) => a.data.localeCompare(x.data) || x.min - a.min), outras = d.consultoras.filter(c => c.id !== id && c.ativo !== false), reserva = [], hist = new Map();
    for (const v of d.visitas) if (v.status === 'realizada' || v.status === 'agendada') hist.set(`${v.consultora}|${v.clienteId}`, (hist.get(`${v.consultora}|${v.clienteId}`) || 0) + 1);
    return { itens: l.map(v => {
      const c = cm.get(v.clienteId) || {}, ops = outras.map(o => { const x = [...doDia(o.id, v.data, v.id), ...reserva.filter(r => r.consultora === o.id && r.data === v.data)], carga = soma(x), conhece = hist.get(`${o.id}|${v.clienteId}`) || 0, perto = x.some(y => { const z = cm.get(y.clienteId) || {}; return !c.cidadeAssumida && !z.cidadeAssumida && norm(z.cidade) === norm(c.cidade); });
        return { id: o.id, nome: o.nome, carga, cabe: carga + v.min <= limite() && !x.some(y => colide(v, y)), nota: (conhece ? 4 + Math.min(conhece, 6) / 3 : 0) + (perto ? 2 : 0) - carga / 120, motivo: [conhece ? 'já atende este cliente' : '', perto ? 'estará na mesma cidade' : '', carga ? `${K.fmtMin(carga)} já marcadas no dia` : 'dia livre'].filter(Boolean).join(', ') }; }).sort((a, x) => x.cabe - a.cabe || x.nota - a.nota);
      const m = ops[0] && ops[0].cabe ? ops[0] : null; if (m) reserva.push({ ...v, consultora: m.id }); const s = m ? null : sugereDatas(v, { n: 1, desde: FER.somaDias(ate, 1), reserva })[0]; if (s) reserva.push({ ...v, data: s.data });
      return { id: v.id, data: v.data, hora: v.hora || '', min: v.min, cliente: c.nome || '?', cidade: c.cidadeAssumida ? '' : c.cidade || '', para: m ? m.id : '', novaData: s ? s.data : '', motivo: m ? m.motivo : s ? `ninguém tem espaço no dia; volta para ${nomeCons(id)} em ${brc(s.data)}` : 'ninguém tem espaço no dia', opcoes: ops.map(({ id: i, nome, cabe, motivo }) => ({ id: i, nome, cabe, motivo })) };
    }) };
  });

  // ---------- avisos no Bitrix24 ----------
  const relogio = (x = new Date()) => ({ data: x.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }), hm: x.toLocaleTimeString('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) });
  function msgManha(c, data) {
    const l = rica(d.visitas.filter(v => v.consultora === c.id && v.data === data && v.status === 'agendada')).sort(porHora), n = vencidas(v => v.consultora === c.id).length; if (!l.length && !n) return '';
    return [l.length ? `[Cronograma] Bom dia, ${c.nome}. Hoje: ${l.length} visita(s).` : `[Cronograma] Bom dia, ${c.nome}. Sem visitas marcadas para hoje.`, ...l.map(v => `• ${v.hora ? v.hora + ' ' : ''}${v.clienteNome} (${K.fmtMin(v.min)}${v.cidade ? ', ' + v.cidade : ''})${v.pend ? `: ${v.pend} pendência(s) aberta(s)` : ''}`), n ? `Sem registro de dias anteriores: ${n} visita(s). Abra o Cronograma em “Atrasadas”.` : ''].filter(Boolean).join('\n');
  }
  const msgTarde = (c, data) => { const l = rica(d.visitas.filter(v => v.consultora === c.id && v.data === data && v.status === 'agendada')).sort(porHora); return l.length ? [`[Cronograma] ${c.nome}, falta registrar ${l.length} visita(s) de hoje:`, ...l.map(v => `• ${v.clienteNome}`), 'Abra o Cronograma em “Meu dia” e registre o que aconteceu.'].join('\n') : ''; };
  function msgSemana(data) {
    const ini = FER.somaDias(K.segunda(data), -7), fim = FER.somaDias(ini, 6), l = d.visitas.filter(v => v.data >= ini && v.data <= fim), q = s => l.filter(v => v.status === s).length, fez = q('realizada'), sem = q('agendada'), nao = q('faltou'), venc = fez + sem + nao, g = new Map(); for (const v of vencidas(() => true)) g.set(v.consultora, (g.get(v.consultora) || 0) + 1);
    const ult = new Map(), cm = cli(); for (const v of d.visitas) if (v.status === 'realizada' && v.data > (ult.get(v.clienteId) || '')) ult.set(v.clienteId, v.data); const ativos = new Set(d.visitas.filter(v => v.status === 'agendada' && distancia(v.data, data) <= 60).map(v => v.clienteId)), frio = [...ativos].filter(id => cm.has(id) && cm.get(id).ativo !== false && (!ult.get(id) || distancia(ult.get(id), data) > 30)), tot = [...g.values()].reduce((a, x) => a + x, 0);
    if (!l.length && !tot) return '';
    return [`[Cronograma] Semana de ${brc(ini)} a ${brc(fim)}`, `• Realizadas: ${fez} de ${venc}${venc ? ` (${Math.round(fez / venc * 100)}%)` : ''}`, `• Sem registro: ${sem} · Não aconteceu: ${nao} · Remarcadas: ${q('remarcada')}`, `• Atrasadas no total: ${tot}${g.size ? ` (${[...g].sort((a, x) => x[1] - a[1]).slice(0, 5).map(([id, n]) => `${nomeCons(id)} ${n}`).join(', ')})` : ''}`, frio.length ? `• Clientes sem visita registrada há mais de 30 dias: ${frio.length} (${frio.slice(0, 5).map(id => cm.get(id).nome).join(', ')}${frio.length > 5 ? '…' : ''})` : ''].filter(Boolean).join('\n');
  }
  const gestores = () => { const g = avisosCfg().gestores; return (g.length ? g : gestoresPadrao()).map(String).filter(Boolean); };
  let enviando = false;
  async function avisar({ simular = false, agora } = {}) {
    const { data, hm } = relogio(agora), cfg = avisosCfg(), out = { enviados: [], erros: [] }, fila = [], feitos = d.avisosFeitos ||= {}, util = K.dow(data) < 5 && !(FER.feriados({ ano: Number(data.slice(0, 4)), custom: [] }).get(data) || []).some(x => !x.facultativo);
    const ativas = d.consultoras.filter(c => c.ativo !== false), add = (para, nome, msg, key) => { if (msg && (simular || !feitos[key])) fila.push({ para, nome, msg, key }); };
    for (const c of ativas) {
      const temHoje = d.visitas.some(v => v.consultora === c.id && v.data === data && v.status === 'agendada');
      if (simular || (cfg.manha && (util || temHoje) && hm >= '07:00' && hm < '12:00')) add(c.bitrixId, c.nome, msgManha(c, data), `manha|${c.id}|${data}`);
      if (simular || (cfg.tarde && hm >= '17:30' && hm < '21:00')) add(c.bitrixId, c.nome, msgTarde(c, data), `tarde|${c.id}|${data}`);
    }
    if (simular || (cfg.semanal && util && hm >= '07:00' && hm < '20:00')) { const m = msgSemana(data), g = gestores(); if (simular && !g.length) add('', 'Gestão', m, ''); for (const x of g) add(x, 'Gestão', m, `semana|${x}|${K.segunda(data)}`); }
    if (simular) return { ...out, previa: fila.map(({ nome, msg, para }) => ({ nome, msg, semUsuario: !para })) };
    if (!d.config.avisosInicio) { d.config.avisosInicio = FER.somaDias(data, 1); save(); }   // começa no dia seguinte à instalação: dá tempo de conferir a prévia
    if (!bitrix.enabled || enviando || data < d.config.avisosInicio) return out; enviando = true;
    try { for (const x of fila) { if (!x.para) continue; try { await bitrix.call('im.notify.personal.add', { USER_ID: x.para, MESSAGE: x.msg, TAG: `cron-${x.key}`.replace(/[^\w-]/g, '-') }); feitos[x.key] = data; save(); out.enviados.push(x.nome); } catch (e) { out.erros.push(`${x.nome}: ${e.message}`); } } } finally { enviando = false; }
    const corte = FER.somaDias(data, -15); let sai = 0; for (const k of Object.keys(feitos)) if (feitos[k] < corte) { delete feitos[k]; sai++; } if (sai) save();
    return out;
  }
  const cfgOut = () => ({ ...avisosCfg(), cargaDia: limite(), padrao: avisosCfg().gestores.length === 0, gestoresEfetivos: gestores(), inicio: d.config.avisosInicio > hoje() ? d.config.avisosInicio : '' });
  on('GET', '/avisos', async (_, __, ___, user) => { need(admin(user), 'Só o administrador vê os avisos.', 403); return cfgOut(); });
  on('PUT', '/avisos', async (_, __, b, user) => {
    need(admin(user), 'Só o administrador muda os avisos.', 403); const a = avisosCfg(); for (const k of ['manha', 'tarde', 'semanal']) if (b[k] !== undefined) a[k] = !!b[k]; if (b.gestores !== undefined) a.gestores = [...new Set([].concat(b.gestores || []).map(x => String(x).replace(/\D/g, '')).filter(Boolean))].slice(0, 10);
    if (b.cargaDia !== undefined) { const m = Math.round(Number(b.cargaDia)); need(m >= 60 && m <= 720, 'O limite do dia deve ficar entre 1 e 12 horas.'); d.config.cargaDia = m; } d.config.avisos = a; save(); return cfgOut();
  });
  on('POST', '/avisos/previa', async (_, __, ___, user) => { need(admin(user), 'Só o administrador vê a prévia.', 403); return avisar({ simular: true }); });

  // ---------- IA ----------
  const exigeIa = () => need(ia && ia.pronto(), 'A IA ainda não foi ativada. Um administrador informa a chave em Contas → Configurações → Integrações.', 409), pede = (nome, schema, texto) => ia.json({ sistema: A.BASE, texto, nome, schema, modelo: 'bitrix/bitrixgpt-6.0-agent', maxTokens: 6000 });
  const paraIa = v => ({ data: v.data, situacao: K.STATUS[v.status], resumo: limpo((v.registro || {}).resumo, 1500), pendencias: limpo((v.registro || {}).pendencias, 1500), nc: ((v.relatorio || {}).nc || []).map(x => ({ descricao: x.descricao, resolvida: !!x.resolvida })) });
  on('POST', '/visitas/([\\w-]+)/ia/preparar', async ([id], _, __, user) => {
    const v = minha(id, user), ant = d.visitas.filter(x => x.id !== v.id && x.clienteId === v.clienteId && x.data <= v.data && x.registro && ['realizada', 'faltou'].includes(x.status)).sort((a, b) => b.data.localeCompare(a.data)).slice(0, 4), abertas = abertasDe(v).filter(x => !x.resolvida).slice(0, 25), c = cli().get(v.clienteId) || {};
    if (!ant.length && !abertas.length) return { semHistorico: true }; exigeIa(); const x = { visitas: ant.map(paraIa), abertas, cuidado: c.restricao || '', obs: v.obs || '' };
    const r = A.montaPreparo((await pede('preparo', A.S_PREPARO, A.pedidoPreparo(x))).dados, x); r.em = new Date().toISOString(); r.base = ant.map(y => y.data); const o = d.visitas.find(y => y.id === id); if (o) { o.preparo = r; save(); } return r;
  });
  on('POST', '/visitas/([\\w-]+)/ia/registro', async ([id], _, b, user) => { const v = minha(id, user), notas = limpo(b.notas, 6000); exigeIa(); need(notas.length >= 10, 'Escreva pelo menos uma frase sobre a visita.'); const x = { notas, data: v.data }; return A.montaRapido((await pede('registro', A.S_RAPIDO, A.pedidoRapido(x))).dados, x); });
  function dadosMes(clienteId, mes, user) {
    need(K.MES_OK(mes), 'Mês inválido.'); const c = cli().get(String(clienteId || '')); need(c, 'Cliente não encontrado.', 404); const e = escopo(user), todas = d.visitas.filter(v => v.clienteId === c.id && (!e || v.consultora === e)); need(!e || todas.length, 'Você só vê os clientes da sua própria consultoria.', 403);
    const l = todas.filter(v => v.data.slice(0, 7) === mes).sort((a, b) => a.data.localeCompare(b.data)), feitas = l.filter(v => v.status === 'realizada'), ncs = todas.filter(v => v.relatorio && v.data.slice(0, 7) <= mes).flatMap(v => v.relatorio.nc.map(n => ({ ...n, visitaData: v.data }))), em = n => n.resolvida && String(n.resolvida.em || '').slice(0, 7);
    return { c, mes, visitas: feitas.map(paraIa), semRelato: feitas.filter(v => (v.registro || {}).lote || !(v.registro || {}).resumo).length, previstas: l.filter(v => !['remarcada', 'cancelada'].includes(v.status)).length, naoAconteceu: l.filter(v => v.status === 'faltou').length, minutos: soma(feitas), resolvidas: ncs.filter(n => em(n) === mes), abertas: ncs.filter(n => !n.resolvida || em(n) > mes) };
  }
  const fatos = x => ({ cliente: x.c.nome, mes: x.mes, realizadas: x.visitas.length, previstas: x.previstas, naoAconteceu: x.naoAconteceu, tempo: K.fmtMin(x.minutos), resolvidas: x.resolvidas.map(n => n.descricao), abertas: x.abertas.map(n => ({ descricao: n.descricao, acao: n.acao || '', prazo: n.prazo || '', visita: n.visitaData })), semRelato: x.semRelato });
  on('POST', '/resumo-mes', async (_, __, b, user) => { const x = dadosMes(b.clienteId, String(b.mes || ''), user); if (!b.ia) return fatos(x); need(x.visitas.length, 'Este cliente não tem visita realizada no mês.'); exigeIa(); return { ...fatos(x), texto: A.montaMes((await pede('resumo_mes', A.S_MES, A.pedidoMes(x))).dados, x) }; });
  on('POST', '/resumo-mes/doc', async (_, __, b, user) => {
    const x = dadosMes(b.clienteId, String(b.mes || ''), user), f = fatos(x), par = v => limpo(v, 6000).split('\n').map(z => z.trim()).filter(Boolean).map(z => ({ t: z })), lista = v => par(v).map(z => ({ t: `•  ${z.t.replace(/^[-•]\s*/, '')}` })), mes = x.mes.split('-').reverse().join('/'); need(par(b.resumo).length, 'Escreva o resumo antes de baixar.');
    const secoes = [{ titulo: 'Resumo do mês', paragrafos: par(b.resumo) }]; if (par(b.evolucao).length) secoes.push({ titulo: 'O que evoluiu e o que falta', paragrafos: par(b.evolucao) }); if (lista(b.repetidos).length) secoes.push({ titulo: 'Problemas que se repetiram', paragrafos: lista(b.repetidos) });
    secoes.push({ titulo: 'Resolvido no mês', paragrafos: f.resolvidas.length ? f.resolvidas.map(z => ({ t: `•  ${z}` })) : [{ t: 'Nenhuma pendência foi dada como resolvida neste mês.' }] });
    secoes.push({ titulo: 'Em aberto', paragrafos: f.abertas.length ? [] : [{ t: 'Nenhuma pendência em aberto.' }], tabelas: f.abertas.length ? [{ cab: ['Visita', 'Pendência', 'O que fazer', 'Prazo'], w: [1300, 3600, 3500, 1300], dados: f.abertas.map(z => [br(z.visita), z.descricao, z.acao, z.prazo ? br(z.prazo) : '']) }] : [] }); if (lista(b.recomendacoes).length) secoes.push({ titulo: 'Próximos passos', paragrafos: lista(b.recomendacoes) });
    const buf = require('./dossieDocx').gerar({ rascunho: true, final: true, nomeDoc: 'Resumo mensal das visitas', assina: 'Responsável pela assessoria', titulo: x.c.nome || '', geradoEm: new Date().toISOString(), identificacao: [['Cliente', x.c.nome || ''], ['Mês', mes], ['Visitas realizadas', `${f.realizadas} de ${f.previstas}`], ['Tempo de visita', f.tempo]], secoes, lacunas: [], fotos: [] });
    return { nome: `Resumo do mês - ${x.c.nome || ''} - ${x.mes}`.replace(/[\\/:*?"<>|]/g, '-').slice(0, 120) + '.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', dados: buf.toString('base64') };
  });

  return { avisosDia, mudaData, sugereDatas, rica, avisar, limite, colide };
}
module.exports = { criaAgenda };
