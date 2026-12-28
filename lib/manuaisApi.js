'use strict';
// Rotas da IA dos manuais: rascunho em partes (a tela chama uma por vez e pode parar e continuar), Word final e conferência do documento pronto.
const fs = require('fs'), path = require('path');
const M = require('./iaManuais'), N = require('./iaNegocios');
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', POR_VEZ = 3;
function criaManuais({ on, need, ia, d, item, save, negocio, respostasDoBitrix, dirImg, dirBase, bx, quem }) {
  const agora = () => new Date().toISOString(), txt = (v, n) => String(v == null ? '' : v).replace(/\u0000/g, '').trim().slice(0, n), guarda = (arq, buf) => { fs.mkdirSync(path.dirname(arq), { recursive: true }); fs.writeFileSync(arq + '.tmp', buf); fs.renameSync(arq + '.tmp', arq); };
  const arqCard = id => path.join(dirImg(id), 'manual-base.docx'), arqModelo = id => path.join(dirBase, 'manuais-modelos', `${String(id).replace(/\W/g, '')}.docx`), ID = '/manuais/negocios/([A-Za-z]?\\d+)/ia';
  const word = b => { const buf = Buffer.from(String(b.dados || '').replace(/^data:[^,]*,/, ''), 'base64'); need(buf.length && buf.length <= 15e6, 'O Word está vazio ou passa de 15 MB.'); need(/\.docx$/i.test(String(b.arquivo || '')), 'Envie o modelo em Word (.docx). Se for .doc, abra no Word e salve como .docx.'); M.paragrafos(buf); return buf; };
  const cliente = async n => (n.empresaId && await bx.porId(n.empresaId).catch(() => null)) || { nome: '', razao: '', cnpj: '' };
  // o que se sabe do cliente: cadastro do Bitrix24, respostas do formulário e o que a equipe acrescentou
  async function dadosDe(id, n, it) {
    const c = await cliente(n), resp = await respostasDoBitrix(id).catch(() => []), cad = [['Nome', c.nome], ['Razão social', c.razao], ['CNPJ', c.cnpj], ['Endereço', [c.endereco, c.bairro, c.cidade, c.uf, c.cep].filter(Boolean).join(', ')], ['Telefone', c.telefone]].filter(([, v]) => v);
    return { c, resp, temResposta: resp.length > 0 || !!(it.manualExtra || ''), texto: [...cad.map(([k, v]) => `${k}: ${v}`), ...resp.map(r => `${r.pergunta}: ${r.resposta}`), it.manualExtra || ''].filter(Boolean).join('\n').slice(0, 24000) };
  }
  const resumo = x => x && { modo: x.modo, titulo: x.titulo, arquivo: x.arquivo || '', total: x.total, feitas: x.feitas.length, proxima: Array.from({ length: x.total }, (_, i) => i).find(i => !x.feitas.includes(i)) ?? null, trocas: (x.trocas || []).map(z => ({ de: z.de.slice(0, 220), para: z.para.slice(0, 400), motivo: z.motivo, conferir: z.conferir })), secoes: (x.secoes || []).map(z => ({ titulo: z.titulo, conferir: z.conferir, tam: z.texto.length })), faltas: x.faltas, em: x.em, por: x.por };
  const visao = async id => { const n = await negocio('manuais', id), it = item(id), D = await dadosDe(id, n, it), mb = it.modeloBase; return { iaPronta: !!(ia && ia.pronto()), respostas: D.resp.length, extra: it.manualExtra || '', temModelo: !!(mb && fs.existsSync(arqModelo(mb.id))), modelo: mb ? mb.titulo : '', pops: M.POPS, rascunho: resumo(it.manualIa) || null, conferencia: it.manualConf || null }; };
  on('GET', `${ID}/manual`, async ([id]) => visao(id));
  on('PUT', `${ID}/manual`, async ([id], _, b) => { await negocio('manuais', id); item(id).manualExtra = txt(b.extra, 12000); save(); return visao(id); });
  on('POST', `${ID}/manual-ler`, async ([id], _, b, user) => {   // questionário em PDF, Word ou foto → texto organizado para a pessoa conferir e salvar
    await negocio('manuais', id); const m = N.material(b), x = await N.pede(ia, 'dados_manual', 'Você organiza respostas de clientes sobre o estabelecimento deles, em português do Brasil. Copie os fatos com as palavras do cliente; nunca complete nem deduza.', `Liste os fatos sobre o estabelecimento que estão no material: atividade, produtos, número de funcionários, estrutura, equipamentos, água, resíduos, pragas, horários, responsáveis.\n\nCOMO RESPONDER\n- fatos: um por item, no formato "assunto: informação".${N.cola(m)}`, { type: 'object', additionalProperties: false, properties: { fatos: { type: 'array', items: { type: 'string' } } }, required: ['fatos'] }, m.imagens);
    const l = (Array.isArray(x.fatos) ? x.fatos : []).map(v => txt(v, 500).replace(/\s+/g, ' ')).filter(Boolean).slice(0, 80); need(l.length, 'Não encontrei informação do estabelecimento neste arquivo.'); item(id).notas.push({ em: agora(), por: quem(user), t: `Dados do estabelecimento lidos por IA (${m.arquivo || 'texto colado'}): ${l.length} item(ns), a conferir` }); save(); return { texto: l.join('\n') };
  });
  on('POST', `${ID}/manual`, async ([id], _, b, user) => {   // começa um rascunho (o anterior é substituído)
    const n = await negocio('manuais', id), it = item(id), D = await dadosDe(id, n, it); need(ia && ia.pronto(), 'A IA ainda não foi ativada.', 409); need(D.temResposta, 'Ainda não há dados do estabelecimento. Espere o questionário, leia o arquivo do cliente ou escreva o que você já sabe.');
    const base = { em: agora(), por: quem(user), feitas: [], faltas: [] }; let x;
    if (b.modo === 'modelo') { let buf; if (b.dados) { buf = word(b); } else { const mb = it.modeloBase, a = mb && arqModelo(mb.id); need(a && fs.existsSync(a), 'O modelo escolhido não tem o arquivo em Word. Envie o arquivo aqui ou na Biblioteca de modelos.'); buf = fs.readFileSync(a); } guarda(arqCard(id), buf); x = { ...base, modo: 'modelo', titulo: txt(b.dados ? String(b.arquivo).replace(/\.docx$/i, '') : it.modeloBase.titulo, 120), arquivo: txt(b.arquivo, 120), total: M.partes(M.paragrafos(buf)).length, trocas: [] }; }
    else { const pop = M.POPS[b.pop]; need(b.modo === 'manual' || (b.modo === 'pop' && pop), 'Escolha o que escrever.'); const l = pop ? M.SEC_POP : M.MANUAL; x = { ...base, modo: b.modo, servico: b.industria ? false : true, titulo: pop ? `POP: ${pop}` : 'Manual de Boas Práticas', total: Math.ceil(l.length / POR_VEZ), secoes: l.map((titulo, i) => ({ n: i + 1, titulo, texto: '', conferir: '' })) }; }
    it.manualIa = x; it.notas.push({ em: agora(), por: quem(user), t: `Rascunho com IA iniciado: ${x.titulo}` }); save(); return resumo(x);
  });
  const junta = (a, l) => { const v = new Set(a.map(M.plano)); for (const z of l) if (!v.has(M.plano(z)) && a.length < 60) { v.add(M.plano(z)); a.push(z); } };
  const rodando = new Set();
  on('POST', `${ID}/manual/parte`, async ([id], _, b) => {
    const n = await negocio('manuais', id), it = item(id), x = it.manualIa, i = Number(b.i); need(x && Number.isInteger(i) && i >= 0 && i < x.total, 'Comece o rascunho de novo.'); if (x.feitas.includes(i)) return resumo(x); need(!rodando.has(id), 'Já existe uma parte sendo escrita neste cartão. Aguarde.', 409); rodando.add(id);
    try {
      const D = await dadosDe(id, n, it);
      if (x.modo === 'modelo') { const ps = M.paragrafos(fs.readFileSync(arqCard(id))), paras = M.partes(ps)[i].map(k => [k + 1, ps[k]]), todos = ps.join('\n'), nomes = outrosNomes(await bx.listar().catch(() => []), D.c, todos), r = M.montaAdapta(await N.pede(ia, 'adapta_manual', M.SIS, M.pedidoAdapta({ dados: D.texto, nomes, paras }), M.S_ADAPTA, [], 16000), { paras, dados: D.texto }); if (it.manualIa !== x) return resumo(it.manualIa); x.trocas.push(...r.trocas); junta(x.faltas, r.faltas); }
      else { const l = x.secoes.slice(i * POR_VEZ, i * POR_VEZ + POR_VEZ), arg = { titulo: x.titulo, dados: D.texto, legislacao: (it.modeloBase || {}).legislacao || '', servico: x.servico, secoes: l.map(z => [z.n, z.titulo]) }, r = M.montaSec(await N.pede(ia, 'secoes_manual', M.SIS, M.pedidoSec(arg), M.S_SEC, [], 14000), arg); if (it.manualIa !== x) return resumo(it.manualIa); r.secoes.forEach(z => { x.secoes[z.n - 1] = z; }); junta(x.faltas, r.faltas); }
      x.feitas.push(i); save(); return resumo(x);
    } finally { rodando.delete(id); }
  });
  const outrosNomes = (emps, c, texto) => { const p = ` ${M.plano(texto)} `, meu = [c.nome, c.razao].map(M.plano).filter(Boolean); return [...new Set(emps.flatMap(e => [e.nome, e.razao]).filter(v => { const q = M.plano(v); return q.length >= 6 && q.split(' ').length >= 2 && !/nutri ?mix/.test(q) && !meu.some(m => m.includes(q) || q.includes(m)) && p.includes(` ${q} `); }))].slice(0, 10); };
  on('POST', `${ID}/manual/doc`, async ([id]) => {
    const n = await negocio('manuais', id), it = item(id), x = it.manualIa; need(x, 'Ainda não há rascunho.'); need(x.feitas.length === x.total, 'O rascunho ainda não terminou. Continue antes de baixar.'); const c = await cliente(n); let buf;
    if (x.modo === 'modelo') buf = M.aplica(fs.readFileSync(arqCard(id)), x.trocas);
    else buf = require('./dossieDocx').gerar({ rascunho: true, nomeDoc: x.titulo, titulo: c.nome || n.titulo, geradoEm: agora(), quem: 'A equipe técnica', assina: 'Responsável técnico', identificacao: [['Estabelecimento', c.razao || c.nome || n.titulo], ['CNPJ', c.cnpj || ''], ['Endereço', [c.endereco, c.cidade, c.uf].filter(Boolean).join(', ')], ['Normas', (it.modeloBase || {}).legislacao || (x.servico ? 'RDC Anvisa 216/2004. Confirmar a norma do estado e do município.' : 'A definir')]],
      secoes: x.secoes.map(z => ({ titulo: z.titulo, paragrafos: z.texto.split('\n').map(v => v.trim()).filter(Boolean).map((v, i, a) => ({ t: v.replace(/^[-•]\s*/, '•  '), alerta: i === a.length - 1 ? z.conferir : '' })) })), lacunas: x.faltas, fotos: [] });
    return { nome: `${x.titulo} - ${c.nome || n.titulo} - RASCUNHO`.replace(/[\\/:*?"<>|]/g, '-').slice(0, 140) + '.docx', mime: DOCX, dados: buf.toString('base64') };
  });
  on('POST', `${ID}/manual/conferir`, async ([id], _, b, user) => {   // documento pronto: regras primeiro; a IA só procura contradição com o que o cliente informou
    const n = await negocio('manuais', id), it = item(id), D = await dadosDe(id, n, it), ps = M.paragrafos(word(b)), texto = ps.join('\n'), itens = M.confereRegras(ps, { cliente: { ...D.c, nome: D.c.nome || n.titulo }, outros: outrosNomes(await bx.listar().catch(() => []), D.c, texto) }); let aviso = '';
    if (D.temResposta && ia && ia.pronto()) { const parte = texto.slice(0, 60000); if (parte.length < texto.length) aviso = 'O documento é longo: a IA leu só o começo. As outras conferências valem para ele inteiro.'; try { for (const p of M.montaConf(await N.pede(ia, 'confere_manual', M.SIS, M.pedidoConf({ dados: D.texto, texto: parte }), M.S_CONF), parte)) itens.push({ nivel: 'aviso', t: `${p.problema} Trecho: “${p.trecho}”` }); } catch (e) { aviso = `A IA não conseguiu ler: ${e.message}`; } } else aviso = 'Sem dados do cliente para comparar o conteúdo: conferi só nome, CNPJ e pontos por completar.';
    it.manualConf = { arquivo: txt(b.arquivo, 120), em: agora(), por: quem(user), itens, aviso }; it.notas.push({ em: agora(), por: quem(user), t: `Documento conferido (${txt(b.arquivo, 80)}): ${itens.length ? `${itens.length} ponto(s) a ver` : 'nada apontado'}` }); save(); return it.manualConf;
  });
  on('POST', '/manuais/modelos/(\\w+)/arquivo', async ([id], _, b) => { const m = (d().modelos || []).find(x => x.id === id); need(m, 'Modelo não encontrado.', 404); guarda(arqModelo(id), word(b)); m.arquivo = txt(b.arquivo, 120); m.arquivoEm = agora(); save(); return { ok: true, arquivo: m.arquivo }; });
}
module.exports = { criaManuais };
