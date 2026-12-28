'use strict';
// node scripts/setup.js            → mostra o plano
// node scripts/setup.js --aplicar  → cria etapas e campos no SPA
const { createVibe } = require('../lib/vibe'); const { setup } = require('../lib/setup');
const aplicar = process.argv.includes('--aplicar'), esperado = process.env.PORTAL || 'originallocacoes.bitrix24.com.br';
(async () => {
  const vibe = createVibe({ base: process.env.VIBE_URL, key: process.env.VIBE_API_KEY });
  const portal = (await vibe.get('/v1/me')).data.portal;
  if (portal !== esperado) throw new Error(`Esta chave é do portal ${portal}, não de ${esperado}. Nada foi feito.`);
  const r = await setup(vibe, Number(process.env.SPA_ID) || 1078, { aplicar, log: console.log });
  if (!aplicar) for (const p of r.plano) console.log('-', p.txt);
  console.log(`\nSPA "${r.nome}", funil ${r.funil}${r.vazio ? ' (vazio)' : ' (já tem registros)'}. ${r.plano.length} passos, ${r.pendente} pendentes.`);
  if (r.sobras.length) console.log('Etapas que já existiam e foram mantidas:', r.sobras.join(', '));
  if (aplicar && r.pendente) process.exitCode = 1;
})().catch(e => { console.error(e.message); process.exit(1); });
