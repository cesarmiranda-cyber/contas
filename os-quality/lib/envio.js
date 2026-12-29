'use strict';
// Documento da OS em PDF: para baixar ou para ir como anexo na conversa de WhatsApp do cliente da própria OS.
const R = require('./regras');
const { documento, TITULO } = require('./pdf');
const { erro } = R, NOME = { recibo: 'Recebimento', orcamento: 'Orcamento', laudo: 'Laudo' };

function createEnvio({ os, zap }) {
  async function gerar(id, tipo, u) {
    if (!Object.hasOwn(TITULO, tipo)) throw erro(400, 'Documento inválido.');
    if ((tipo !== 'laudo' && R.semContato(u.perfil)) || (tipo === 'orcamento' && R.semValor(u.perfil))) throw erro(403, 'Seu perfil não abre este documento.');
    const o = await os.obter(id), v = R.ocultar(o, u.perfil), c = v.campos;
    if (tipo === 'orcamento' && !(c.total > 0)) throw erro(400, 'O orçamento ainda está sem valor.');
    if (tipo === 'laudo' && !String(c.laudo || '').trim() && !v.itens.some(l => l.laudo || l.resultado)) throw erro(400, 'O laudo ainda está vazio.');
    const agora = new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 16), tecnico = c.tecnico ? (await os.usuarios()).find(x => x.id === Number(c.tecnico))?.nome || '' : '';
    return { os: o, titulo: TITULO[tipo], nome: `OS-${String(c.numero || id).replace(/\W/g, '')}-${NOME[tipo]}.pdf`, buf: documento(v, tipo, { agora, tecnico }) };
  }
  async function enviar(id, b, u) {
    const d = await gerar(id, b.tipo, u), s = await zap.daOs(d.os);
    // A conversa sai do cadastro da OS, nunca do navegador: o documento de um cliente não vai para outro.
    if (!s) throw erro(404, 'Este cliente ainda não tem conversa no WhatsApp da Quality. Baixe o PDF e mande pelo seu WhatsApp.');
    const r = await zap.anexar(s.chatId, d.nome, d.buf, R.txt(b.texto, 1000), b.chave), nota = R.txt(b.texto, 300);
    if (r.novo) await os.comentar(id, `${d.titulo} em PDF enviado pelo WhatsApp por ${u.nome}${nota ? `: ${nota}` : ''}`);
    return { ok: true };
  }
  return { gerar, enviar };
}
module.exports = { createEnvio };
