'use strict';
// Planos de nuvem do Bitrix24 (R$ por empresa/mês) — página oficial https://www.bitrix24.com.br/prices/ em 05/12/2026.
// mensal = cobrança mensal · anualMes = valor mensal equivalente na cobrança anual. Editável na tela (tabela muda sem aviso).
const FONTE = 'https://www.bitrix24.com.br/prices/';
const DATA = '2026-12-05';
const ESS = [['Basic', 5, 399, 279], ['Standard', 50, 799, 559], ['Professional', 100, 1599, 1119],
  ['Enterprise 250', 250, 3199, 2239], ['Enterprise 500', 500, 5149, 3599], ['Enterprise 1000', 1000, 6399, 4479], ['Enterprise 2000', 2000, 12799, 8959],
  ['Enterprise 3000', 3000, 19199, 13439], ['Enterprise 4000', 4000, 25599, 17919], ['Enterprise 5000', 5000, 31999, 22399], ['Enterprise 6000', 6000, 38399, 26879],
  ['Enterprise 7000', 7000, 44799, 31359], ['Enterprise 8000', 8000, 51199, 35839], ['Enterprise 9000', 9000, 57599, 40319], ['Enterprise 10000', 10000, 63999, 44799]];
const VIBE = [['Basic Vibe+', 5, 549, 363], ['Standard Vibe+', 50, 1099, 660], ['Professional Vibe+', 100, 2199, 1320],
  ['Enterprise 250 Vibe+', 250, 4399, 2640], ['Enterprise 500 Vibe+', 500, 7099, 4260], ['Enterprise 1000 Vibe+', 1000, 8899, 5340], ['Enterprise 2000 Vibe+', 2000, 17799, 10680],
  ['Enterprise 3000 Vibe+', 3000, 26699, 19199], ['Enterprise 4000 Vibe+', 4000, 35599, 25599], ['Enterprise 5000 Vibe+', 5000, 44499, 31999], ['Enterprise 6000 Vibe+', 6000, 53399, 38399],
  ['Enterprise 7000 Vibe+', 7000, 62299, 44799], ['Enterprise 8000 Vibe+', 8000, 71199, 51199], ['Enterprise 9000 Vibe+', 9000, 80099, 57599], ['Enterprise 10000 Vibe+', 10000, 88999, 63999]];
const mk = (familia, l) => l.map(([nome, usuarios, mensal, anualMes]) => ({ id: nome.toLowerCase().replace(/[^a-z0-9+]+/g, '-').replace(/\+/g, 'plus').replace(/^-|-$/g, ''), familia, nome, usuarios, mensal, anualMes }));
const PLANOS = [{ id: 'free', familia: 'Essentials', nome: 'Free', usuarios: 2, mensal: 0, anualMes: 0 }, ...mk('Essentials', ESS), ...mk('Vibe+', VIBE)];
module.exports = { PLANOS, FONTE, DATA };
