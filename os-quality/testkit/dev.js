'use strict';
// Ambiente de desenvolvimento: API imitada em memória com dados fictícios. Não fala com o Bitrix.
const os = require('os'), fs = require('fs'), path = require('path');
const { createMock } = require('./mock'), base = require('./base'), { createVibe } = require('../lib/vibe'), { setup } = require('../lib/setup'), { createApp } = require('../server'), { createIa } = require('../lib/ia');
(async () => {
  const mock = createMock(base()), vibe = createVibe({ base: await mock.abrir(), key: 'dev' }); if (!process.env.VAZIO) await setup(vibe, 1078, { aplicar: true });
  const u = { id: 1, nome: 'Edmilson', papel: 'admin' }, app = createApp({ vibe, ia: createIa({ key: process.env.VIBE_IA_KEY }), spa: 1078, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'osq-dev-')), dev: u });
  if (!process.env.VAZIO) {
    const et = (await app.os.meta()).etapas, vs = ['Hilux 2.8 2019', 'Amarok 2.0 2014', 'S10 2.8 2017', 'Ranger 3.2 2016', 'Sprinter 415 2015', 'L200 Triton 2018', 'Master 2.3 2020'], cs = ['João Exemplo', 'Transportadora Exemplo Ltda', 'Maria Modelo', 'Oficina Fictícia', 'Fazenda Amostra'];
    for (let i = 0; i < 14; i++) {
      const o = await app.os.criar({ chave: `semente-de-teste-${100 + i}`, contactId: i % 2 ? 0 : 11, companyId: i % 2 ? 21 : 0, assignedById: 9, campos: { clienteNome: cs[i % 5], telefone: '+5562999990001', veiculo: vs[i % 7], tecnico: 7 + i % 2, prioridade: ['Normal', 'Alta', 'Normal', 'Urgente', 'Baixa'][i % 5], previsao: i % 4 ? '2027-01-0' + (1 + i % 8) : '2026-12-28', defeito: 'Falhando em baixa rotação', entrada: '2026-12-2' + i % 8 + 'T09:00' }, itens: [...(i % 3 ? [] : [{ tipo: 'Bomba de alta', marca: 'Bosch', modelo: '0445 010 512', serie: `BA-${i}` }]), ...[1, 2, 3, 4].slice(0, 1 + i % 4).map(n => ({ tipo: 'Bico injetor', marca: 'Bosch', modelo: '0445 110 682', serie: `BI-${i}${n}` }))], servicos: [{ descricao: 'Teste de bancada', tipo: 'Teste', qtd: 1 + i % 4, valor: 80, tecnico: 7 + i % 2, inicio: '2026-12-28T08:00', fim: '2026-12-28T10:00' }], pecas: i % 2 ? [{ produtoId: 32, descricao: 'Kit reparo bico common rail', codigo: 'F00RJ02056', qtd: 2, valor: 145.9 }] : [], vendas: i === 4 ? [{ produtoId: 31, descricao: 'Bico injetor Hilux 2.8 (novo)', serie: 'NV-1', valor: 1890, condicao: 'Novo' }] : [] }, u);
      if (i) await app.os.mudarStatus(o.id, { stageId: et[[0, 1, 3, 7, 12, 3, 1, 13, 4, 6, 7, 11, 1, 7][i]].id }, u);
    }
  }
  const z = mock.db.zap, fs_ = f => (process.env[f] && fs.existsSync(process.env[f]) ? fs.readFileSync(process.env[f]) : Buffer.alloc(0));
  z.arquivos.push({ id: 51, chatId: 901, name: 'peca.jpg', type: 'image', extension: 'jpg', size: 1000, buf: fs_('FOTO') });
  z.diz(901, 500, 'Boa tarde! Minha S10 2.8 2017 tá falhando em alta e batendo'); z.diz(901, 9, 'Boa tarde! Pode trazer. São quantos bicos?'); z.diz(901, 500, 'Vou deixar 2 bicos bosch aí amanhã, manda a foto de um'); z.diz(901, 500, '', 51);
  z.diz(902, 500, 'Obrigado, ficou ótimo');
  app.config.dados.tecnicos = [7, 8]; app.config.dados.precos = [{ id: 1, tipo: 'servico', nome: 'Teste de bico', para: 'Bico injetor', codigo: '', valor: 80 }, { id: 2, tipo: 'servico', nome: 'Reparo de bico common rail', para: 'Bico injetor', codigo: '', valor: 350 }, { id: 3, tipo: 'peca', nome: 'Kit de vedação do bico', para: 'Bico injetor', codigo: 'KV1', valor: 95.5 }];
  if (process.env.CONTROLE) require('http').createServer((q, r) => { const u = new URL(q.url, 'http://x'); z.diz(901, 500, u.searchParams.get('t')); r.end('ok'); }).listen(+process.env.CONTROLE, '127.0.0.1');
  app.server.listen(+process.env.PORT || 3999, '127.0.0.1', () => console.log('dev: http://127.0.0.1:' + (process.env.PORT || 3999)));
})();
