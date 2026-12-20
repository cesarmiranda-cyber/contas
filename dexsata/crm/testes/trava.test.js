'use strict';
// M1: uma trava só para o CRM inteiro (D.umPorVez, crm/dominio/vez.js). #anuencias e #ia mexem no mesmo caso — o aviso à
// parceira e o registro da mensagem 1 — e, com uma trava em cada módulo, os dois cliques ao mesmo tempo passavam juntos: o
// aviso saía duas vezes e um dos dois LEMBRETES + 1 se perdia. Aqui o Bitrix24 de mentira responde devagar, para os dois
// pedidos se cruzarem de verdade.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const Falso = require('../bitrix-falso');
const Bitrix = require('../bitrix');
const { MARCA_DEXSATA } = require('../dominio/base');
const D = require('../dominio');

async function cena(t) {
  const f = Falso.criar();
  for (const u of ['901', '903']) f.usuario({ id: u, nome: `Usuário ${u}` });
  const lento = async (url, o) => { await new Promise((ok) => setTimeout(ok, 40)); return f.buscar(url, o); };
  const bx = Bitrix.criar(Falso.BASE, lento, { ritmo: 0 });
  const a = await montar({ modulos: ['anuencias', 'ia'], bitrix: bx });
  t.after(() => a.fechar());
  const empresa = f.empresa({ nome: 'Parceira X', cnpj: '11222333000181' });
  const contato = f.contato({ nome: 'Maria Souza', cpf: '52998224725' });
  return { a, f, bx, empresa, contato };
}

test('aviso à parceira pelas duas telas ao mesmo tempo: sai uma mensagem só, o outro clique é a repetição (409)', async (t) => {
  const { a, f, bx, empresa, contato } = await cena(t);
  const id = f.novo('Indicações', 'Aguardando anuência do cliente', { COMPANY_ID: empresa, CONTACT_ID: contato, TITLE: 'caso' });
  const texto = 'O cliente ainda não respondeu ao pedido de anuência, por favor fale com ele.';
  const [r1, r2] = await Promise.all([
    a.post('/api/anuencias/avisar-parceira', { id, assunto: 'anuencia', texto }, { usuario: 903 }),
    a.post('/api/ia/avisar-parceira', { id, texto }, { usuario: 901 }),
  ]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409], JSON.stringify([r1.corpo, r2.corpo]));
  const mensagens = (await bx.comentarios(id)).filter((c) => c.texto.startsWith(MARCA_DEXSATA));
  assert.equal(mensagens.length, 1, 'uma mensagem para a parceira, não duas');
  assert.equal((await a.post('/api/ia/avisar-parceira', { id, texto }, { usuario: 901 })).status, 409, 'e a repetição depois também');
});

test('mensagem 1 marcada pelas duas telas ao mesmo tempo: um lembrete entra, o outro clique é recusado — nenhum se perde', async (t) => {
  const { a, f, empresa, contato } = await cena(t);
  const id = f.novo('Indicações', 'Aguardando anuência do cliente', { COMPANY_ID: empresa, CONTACT_ID: contato, TITLE: 'caso', MSG1EM: '2026-12-10T12:00:00.000Z' });
  const [r1, r2] = await Promise.all([
    a.post('/api/anuencias/mensagem-enviada', { id, envios: 1 }, { usuario: 903 }),
    a.post('/api/ia/msg1-enviada', { id, envios: 1 }, { usuario: 901 }),
  ]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409], JSON.stringify([r1.corpo, r2.corpo]));
  assert.equal(Number(f.negocios.get(Number(id))[D.dx('LEMBRETES')]), 1);
  // em seguida, cada tela com o número que vê agora: os dois lembretes contam
  assert.equal((await a.post('/api/ia/msg1-enviada', { id, envios: 2 }, { usuario: 901 })).status, 200);
  assert.equal((await a.post('/api/anuencias/mensagem-enviada', { id, envios: 3 }, { usuario: 903 })).status, 200);
  assert.equal(Number(f.negocios.get(Number(id))[D.dx('LEMBRETES')]), 3);
});

test('a trava é uma só: D.umPorVez de módulos diferentes com a mesma chave espera, com chaves diferentes não', async () => {
  const vez = require('../dominio/vez');
  assert.equal(D.umPorVez, vez.umPorVez, 'o domínio expõe a mesma trava');
  const ordem = [];
  const devagar = (nome, ms) => async () => { ordem.push(`${nome}:começo`); await new Promise((ok) => setTimeout(ok, ms)); ordem.push(`${nome}:fim`); };
  await Promise.all([D.umPorVez('caso:1', devagar('a', 30)), vez.umPorVez('caso:1', devagar('b', 1)), D.umPorVez('caso:2', devagar('c', 1))]);
  assert.deepEqual(ordem.filter((x) => !x.startsWith('c')), ['a:começo', 'a:fim', 'b:começo', 'b:fim']);
  assert.ok(ordem.indexOf('c:fim') < ordem.indexOf('a:fim'), 'outra chave não espera');
});
