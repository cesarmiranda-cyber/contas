'use strict';
// PDF dos documentos da OS (recebimento, orçamento e laudo), sem dependências. Segue o mesmo conteúdo da tela de impressão.
const zlib = require('zlib');
const { normal, negrito, logo } = require('./pdfdados');
const { cent } = require('./regras');

const TITULO = { recibo: 'Nota de recebimento', orcamento: 'Orçamento', laudo: 'Laudo técnico' };
const EXTRA = { '€': 128, '‚': 130, '„': 132, '…': 133, '‰': 137, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '™': 153 };
const bytes = s => [...String(s).normalize('NFC')].map(c => { const n = c.codePointAt(0); return EXTRA[c] || (n >= 32 && n < 127) || (n >= 160 && n < 256) ? EXTRA[c] || n : c === '\t' ? 32 : n < 32 || n === 0x200d || (n >= 0xfe00 && n <= 0xfe0f) ? 0 : 63; }).filter(Boolean);
const brl = v => `R$ ${Math.abs(Number(v) || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`.replace(/^/, Number(v) < 0 ? '-' : '');
const dBR = s => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : ''), dhBR = s => (s ? `${dBR(s)} ${s.slice(11, 16)}`.trim() : '');

const LARG = 595.28, ALT = 841.89, M = 42, UTIL = LARG - 2 * M, PE = 50;
function folha() {
  const pags = []; let c, y;
  const larg = (s, t, b) => bytes(s).reduce((a, n) => a + (b ? negrito : normal)[n - 32], 0) * t / 1000;
  const nova = () => { c = []; pags.push(c); y = ALT - M; };
  const esc = s => { let r = ''; for (const n of bytes(s)) r += n > 126 || n === 40 || n === 41 || n === 92 ? `\\${n.toString(8).padStart(3, '0')}` : String.fromCharCode(n); return r; };
  const p = {
    escreve: (s, x, yy, t = 9.5, b) => { if (s) c.push(`BT /${b ? 'B' : 'N'} ${t} Tf ${x.toFixed(2)} ${yy.toFixed(2)} Td (${esc(s)}) Tj ET`); },
    direita: (s, x, yy, t, b) => p.escreve(s, x - larg(s, t, b), yy, t, b),
    centro: (s, x, yy, t) => p.escreve(s, x - larg(s, t) / 2, yy, t),
    risca: (x1, x2, yy, e = 0.5, cor = 0.7) => c.push(`${cor} G ${e} w ${x1.toFixed(2)} ${yy.toFixed(2)} m ${x2.toFixed(2)} ${yy.toFixed(2)} l S 0 G`),
    imagem: (x, yy, w, h) => c.push(`q ${w} 0 0 ${h} ${x} ${yy} cm /L Do Q`),
    cabe: h => { if (y - h < PE) { nova(); return false; } return true; },
    get y() { return y; }, desce: h => { y -= h; },
    // Quebra por palavra; palavra maior que a coluna é cortada.
    quebra(s, w, t = 9.5, b) {
      const r = [];
      for (const par of String(s ?? '').replace(/\r/g, '').split('\n')) {
        let l = '';
        for (let pal of par.split(/[ \t]+/)) {
          if (l && larg(`${l} ${pal}`, t, b) > w) { r.push(l); l = ''; }
          while (larg(pal, t, b) > w) { let n = pal.length - 1; while (n > 1 && larg(pal.slice(0, n), t, b) > w) n--; r.push(pal.slice(0, n)); pal = pal.slice(n); }
          l = l ? `${l} ${pal}` : pal;
        }
        r.push(l);
      }
      return r;
    },
    titulo(s) { p.cabe(46); y -= 20; p.escreve(s, M, y, 10.5, true); y -= 5; p.risca(M, LARG - M, y); y -= 13; },
    texto(s) { for (const l of p.quebra(s, UTIL)) { p.cabe(13); p.escreve(l, M, y); y -= 12.5; } y += 2; },
    // Pares "rótulo: valor" em duas colunas.
    pares(l) {
      const w = UTIL / 2 - 10, item = ([r, v]) => { const lr = larg(`${r}: `, 9.5, true); return { r, lr, ls: p.quebra(v, w - lr) }; };
      for (let i = 0; i < l.length; i += 2) { const d = l.slice(i, i + 2).map(item), h = Math.max(...d.map(x => x.ls.length)) * 12.5; p.cabe(h); d.forEach((x, j) => { const cx = M + j * (UTIL / 2 + 6); p.escreve(`${x.r}:`, cx, y, 9.5, true); x.ls.forEach((t, k) => p.escreve(t, cx + x.lr, y - k * 12.5)); }); y -= h + 1.5; }
      y += 2;
    },
    // cols: [nome, peso, àDireita]
    tabela(cols, linhas) {
      const s = cols.reduce((a, x) => a + x[1], 0), ws = cols.map(x => x[1] / s * UTIL), xs = ws.map((_, i) => M + ws.slice(0, i).reduce((a, b) => a + b, 0)), T = 9;
      const poe = (cel, b) => { cel.forEach((ls, i) => ls.forEach((t, k) => (cols[i][2] ? p.direita(t, xs[i] + ws[i] - 4, y - k * 11.5, T, b) : p.escreve(t, xs[i] + 3, y - k * 11.5, T, b)))); };
      const topo = () => { poe(cols.map(x => [x[0]]), true); y -= 5; p.risca(M, LARG - M, y, 0.6, 0.55); y -= 12; };
      p.cabe(40); topo();
      for (const l of linhas) { const cel = l.map((v, i) => p.quebra(v ?? '', ws[i] - 7, T)), n = Math.max(...cel.map(x => x.length)); if (!p.cabe(Math.min(n * 11.5 + 6, ALT - 2 * M - 40))) topo();
        // Linha maior que a página continua na seguinte.
        for (let k = 0; k < n;) { const cabem = Math.max(1, Math.floor((y - PE) / 11.5) + 1), parte = cel.map(x => x.slice(k, k + cabem)), h = Math.min(cabem, n - k); poe(parte); k += h; y -= (h - 1) * 11.5; if (k < n) { nova(); topo(); } }
        y -= 5; p.risca(M, LARG - M, y, 0.4, 0.82); y -= 12; }
      y += 6;
    },
    fecha(rodape, titulo) {
      pags.forEach((q, i) => { c = q; p.escreve(rodape, M, 28, 8); p.direita(`Página ${i + 1} de ${pags.length}`, LARG - M, 28, 8); });
      const obj = [], n = pags.length, larguras = a => `[${a.join(' ')}]`, fonte = (nome, a) => `<</Type/Font/Subtype/Type1/BaseFont/${nome}/Encoding/WinAnsiEncoding/FirstChar 32/LastChar 255/Widths ${larguras(a)}>>`;
      obj.push('<</Type/Catalog/Pages 2 0 R/Lang(pt-BR)>>', `<</Type/Pages/Count ${n}/Kids[${pags.map((_, i) => `${7 + i * 2} 0 R`).join(' ')}]>>`, fonte('Helvetica', normal), fonte('Helvetica-Bold', negrito));
      const z = Buffer.from(logo.z, 'base64'); obj.push([`<</Type/XObject/Subtype/Image/Width ${logo.w}/Height ${logo.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/FlateDecode/Length ${z.length}>>`, z], `<</Title(${esc(titulo)})>>`);
      pags.forEach((q, i) => { const s = zlib.deflateSync(Buffer.from(q.join('\n'), 'latin1')); obj.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${LARG} ${ALT}]/Resources<</Font<</N 3 0 R/B 4 0 R>>/XObject<</L 5 0 R>>>>/Contents ${8 + i * 2} 0 R>>`, [`<</Filter/FlateDecode/Length ${s.length}>>`, s]); });
      const partes = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')], pos = []; let t = partes[0].length;
      const poe = b => { partes.push(b); t += b.length; };
      obj.forEach((o, i) => { pos.push(t); poe(Buffer.from(`${i + 1} 0 obj\n${Array.isArray(o) ? o[0] : o}\n`, 'latin1')); if (Array.isArray(o)) { poe(Buffer.from('stream\n')); poe(o[1]); poe(Buffer.from('\nendstream\n')); } poe(Buffer.from('endobj\n')); });
      const x = t; poe(Buffer.from(`xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${pos.map(v => `${String(v).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${obj.length + 1}/Root 1 0 R/Info 6 0 R>>\nstartxref\n${x}\n%%EOF\n`)); return Buffer.concat(partes);
    },
  };
  nova(); return p;
}

function documento(o, tipo, { agora, tecnico }) {
  const c = o.campos, p = folha(), T = TITULO[tipo], laudo = tipo === 'laudo', cheio = l => l.filter(x => x[1]), jun = (l, s) => l.filter(Boolean).join(s);
  const lh = 40, lw = lh * logo.w / logo.h, bl = (t, v) => { if (String(v || '').trim()) { p.titulo(t); p.texto(v); } };
  p.desce(lh); p.imagem(M, p.y, lw, lh); p.escreve('Quality Diesel', M + lw + 14, p.y + 23, 14, true); p.escreve(T, M + lw + 14, p.y + 9, 9.5);
  p.direita(`OS ${c.numero || o.id}`, LARG - M, p.y + 23, 14, true); p.direita(dhBR(tipo === 'recibo' ? c.entrada : agora), LARG - M, p.y + 9, 9.5); p.desce(8); p.risca(M, LARG - M, p.y, 1.4, 0);
  p.titulo('Cliente');
  p.pares(cheio([['Nome', c.clienteNome], ['CPF/CNPJ', c.cpfCnpj], ['Telefone', c.telefone], ['E-mail', c.email], ['Endereço', jun([jun([c.endRua, c.endNumero], ', '), c.endBairro, jun([c.endCidade, c.endUf], '/'), c.endCep], ' · ')], ['Quem autoriza', c.contatoResp], ['Veículo', c.veiculo], ['Previsão', laudo ? '' : dBR(c.previsao)]]));
  if (o.itens.length) {
    p.titulo('Itens recebidos'); const serie = l => l.serie || 'Sem série visível';
    if (laudo) p.tabela([['#', 0.5], ['Item', 2.4], ['Modelo', 1.7], ['Nº de série', 1.8], ['Resultado', 1.6], ['Observação', 2.6]], o.itens.map((l, i) => [i + 1, jun([l.tipo, l.marca], ' '), l.modelo, serie(l), l.resultado, l.laudo]));
    else p.tabela([['#', 0.5], ['Item', 3], ['Modelo', 1.7], ['Nº de série', 1.9], ['Serviço', 1.7], ['Estado na entrada', 2.2]], o.itens.map((l, i) => [i + 1, jun([l.tipo, l.marca, l.descricao], ' '), l.modelo, serie(l), l.servico, l.estado]));
  }
  if (!laudo) bl('Defeito informado pelo cliente', c.defeito);
  if (tipo === 'recibo') { bl('Acessórios entregues', c.acessorios); bl('Observações', c.obsGerais); }
  if (tipo === 'orcamento') {
    const tot = l => brl(cent(l.qtd * l.valor) - (l.desconto || 0)), q = l => String(l.qtd).replace('.', ',');
    if (o.servicos.length) { p.titulo('Mão de obra'); p.tabela([['Serviço', 5], ['Qtd', 0.8, 1], ['Valor unit.', 1.5, 1], ['Total', 1.5, 1]], o.servicos.map(l => [l.descricao, q(l), brl(l.valor), tot(l)])); }
    if (o.pecas.length) { p.titulo('Peças'); p.tabela([['Peça', 3.8], ['Código', 1.5], ['Qtd', 0.8, 1], ['Valor unit.', 1.5, 1], ['Total', 1.5, 1]], o.pecas.map(l => [l.descricao, l.codigo, q(l), brl(l.valor), tot(l)])); }
    if (o.vendas.length) { p.titulo('Produtos'); p.tabela([['Produto', 3], ['Condição', 1.3], ['Nº de série', 1.5], ['Qtd', 0.8, 1], ['Valor unit.', 1.5, 1], ['Total', 1.5, 1]], o.vendas.map(l => [l.descricao, l.condicao, l.serie, q(l), brl(l.valor), tot(l)])); }
    const sinal = Number(c.sinal) || 0, ls = [Number(c.outros) > 0 && ['Deslocamento / outros', c.outros], Number(c.desconto) > 0 && ['Desconto', -c.desconto], ['Total', c.total], sinal > 0 && ['Adiantamento', -sinal], sinal > 0 && ['Restante', cent(c.total - sinal)]].filter(Boolean);
    p.cabe(ls.length * 17 + 14); p.desce(16); for (const [n, v] of ls) { p.escreve(n, M + 3, p.y, 10, true); p.direita(brl(v), LARG - M - 4, p.y, 10, true); p.desce(5); p.risca(M, LARG - M, p.y, 0.4, 0.82); p.desce(12); }
    if (c.garantiaDias) p.pares([['Garantia', `${c.garantiaDias} dias a partir da entrega`]]);
  }
  if (laudo) { bl('Laudo', c.laudo); bl('Valores medidos', c.valoresMedidos); bl('Recomendação', c.recomendacao); if (tecnico) { p.cabe(26); p.desce(14); p.pares([['Técnico', tecnico]]); } }
  else { p.cabe(84); p.desce(64); const w = UTIL / 2 - 18; p.risca(M, M + w, p.y, 0.7, 0); p.risca(LARG - M - w, LARG - M, p.y, 0.7, 0); p.desce(12); p.centro(tipo === 'recibo' ? 'Assinatura do cliente' : 'Autorizo o serviço (cliente)', M + w / 2, p.y, 9); p.centro('Quality Diesel', LARG - M - w / 2, p.y, 9); }
  return p.fecha(`Quality Diesel · ${T} · OS ${c.numero || o.id}`, `${T} - OS ${c.numero || o.id}`);
}
module.exports = { documento, TITULO, brl };
