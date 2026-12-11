'use strict';
// Produtos de uma licença: um cliente pode ter vários (ex.: Bitrix24 Standard + Enterprise), cada um com seu vencimento e valor.
// Os campos "planos" da licença (produto, vencimento, valorCliente, custoBitrix) passam a ser o resumo dos produtos.
const money = v => { const n = Math.round(Number(String(v ?? '').replace(',', '.')) * 100) / 100; return Number.isFinite(n) && n >= 0 ? n : NaN; };
const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s));
const r2 = n => Math.round(n * 100) / 100;
const dbr = s => String(s || '').split('-').reverse().join('/');
const fail = (status, msg) => { const e = new Error(msg); e.status = status; return e; };

// Produtos da licença; licença antiga (um produto só, nos campos soltos) vira lista de um item.
function produtosDe(l) {
  if (Array.isArray(l.produtos) && l.produtos.length) return l.produtos;
  return [{ id: 'p1', planoId: l.planoId || '', periodo: l.periodo || 'mensal', produto: l.produto || 'Licença Bitrix24', vencimento: l.vencimento || '', valor: l.valorCliente || 0, custo: l.custoBitrix || 0 }];
}

function normalizar(lista, { planos = [], lenient = false } = {}) {
  if (!Array.isArray(lista) || !lista.length) throw fail(400, 'Inclua pelo menos um produto.');
  if (lista.length > 20) throw fail(400, 'No máximo 20 produtos por licença.');
  return lista.map((p, i) => {
    const plano = p.planoId ? planos.find(x => x.id === p.planoId) : null;
    if (p.planoId && !plano) throw fail(400, `Produto ${i + 1}: plano inválido.`);
    const nome = String(p.produto || '').trim().slice(0, 100) || (plano ? `Bitrix24 ${plano.nome}` : '');
    if (!nome) throw fail(400, `Produto ${i + 1}: informe o nome.`);
    const valor = money(p.valor ?? 0), custo = money(p.custo ?? 0);
    if (Number.isNaN(valor) || Number.isNaN(custo)) throw fail(400, `Produto ${i + 1}: valores inválidos.`);
    if (p.vencimento && !isDay(p.vencimento)) throw fail(400, `Produto ${i + 1}: vencimento inválido.`);
    if (!p.vencimento && !lenient) throw fail(400, `Produto ${i + 1}: informe o vencimento da assinatura.`);
    const bp = parseInt(p.bitrixProductId, 10);
    return { id: String(p.id || `p${i + 1}`).slice(0, 20), planoId: p.planoId || '', periodo: p.periodo === 'anual' ? 'anual' : 'mensal', produto: nome, vencimento: p.vencimento || '', valor, custo, ...(bp > 0 ? { bitrixProductId: bp } : {}) };
  });
}

// Resumo nos campos da licença: vence o que vence primeiro, soma os valores.
function agregar(l) {
  const ps = produtosDe(l);
  if (!(Array.isArray(l.produtos) && l.produtos.length)) return l;
  const datas = ps.map(p => p.vencimento).filter(Boolean).sort();
  l.vencimento = datas[0] || '';
  l.valorCliente = l.valorManual > 0 ? r2(l.valorManual) : r2(ps.reduce((s, p) => s + p.valor, 0));   // valorManual: total combinado com o cliente (desconto/ajuste) no lugar da soma dos produtos
  l.custoBitrix = r2(ps.reduce((s, p) => s + p.custo, 0));
  l.produto = ps.map(p => p.produto).join(' + ').slice(0, 200);
  l.planoId = ps[0].planoId; l.periodo = ps[0].periodo;
  return l;
}

// Depois de o card mudar (sync): com um produto só o card manda; com vários o app manda e o resumo é refeito.
function conciliar(l) {
  if (!(Array.isArray(l.produtos) && l.produtos.length)) return;
  if (l.produtos.length === 1) { delete l.valorManual; const p = l.produtos[0]; p.produto = l.produto; p.vencimento = l.vencimento; p.valor = l.valorCliente; p.custo = l.custoBitrix; }
  else agregar(l);
}

const linhasVencimento = l => produtosDe(l).filter(p => p.vencimento).map(p => `${p.produto}: ${dbr(p.vencimento)}`);

module.exports = { produtosDe, normalizar, agregar, conciliar, linhasVencimento, dbr };
