'use strict';
// Roteiro de navegador do módulo "cadastro": #cadastro (Cadastro manual de cliente, página 16 do layout).
// Modo de exemplo como coordenação administrativa (903): cada botão de tese, os campos de escolha, a consulta do documento
// enquanto se digita (inválido, cliente novo e cliente do exemplo com caso ativo da mesma tese), os dados do lead, a defesa
// com o prazo do AR e o erro do CNJ embaixo do campo, a confirmação de caso repetido, o Cancelar e o envio de cada caminho,
// conferidos no Bitrix24 de exemplo. Depois o comercial (906, só trabalhista), a advogada (905, sem acesso), o CRM sem
// dados (Bitrix24 de mentira, 903), com e sem empresa parceira, HTML nos dados do Bitrix24 (aparece como texto) e o Bitrix24
// fora na hora de criar o caso (mensagem clara; a nova tentativa, com duplo clique, cria um caso só).
//   node crm/testes/cadastro.navegador.js            CADASTRO_IMAGENS=/pasta guarda imagens das telas
const path = require('node:path');
const { abrir, conferidor } = require('./navegador');
const Demo = require('../demo');
const R = require('../../lib/regras');

const MODULOS = ['cadastro'];
const IMAGENS = process.env.CADASTRO_IMAGENS || '';
const CPF_NOVO = '50822134748', CPF_INVALIDO = '50822134790';
const CNJ_ERRADO = '0801234-85.2026.8.21.0010', CNJ = '0801234-84.2026.8.21.0010';
const c = conferidor();

const esperar = (n, fn, arg) => n.pagina.waitForFunction(fn, arg, { timeout: 10000 }).then(() => true, () => false);
const avisou = (n, trecho) => esperar(n, (t) => Array.from(document.querySelectorAll('#dx-avisos .dx-aviso')).some((a) => a.textContent.includes(t)), trecho);
// A casca só renova o tempo de um aviso igual que ainda está na tela: antes de cada ação, os avisos da anterior saem.
const limparAvisos = (n) => n.pagina.evaluate(() => document.querySelectorAll('#dx-avisos .dx-aviso').forEach((a) => a.remove()));
const clicar = async (n, seletor) => { await limparAvisos(n); await n.pagina.click(seletor); };
const comTexto = (n, seletor, trecho) => esperar(n, ([s, t]) => { const e = document.querySelector(s); return !!e && e.innerText.includes(t); }, [seletor, trecho]);
const texto = (n, seletor) => n.pagina.locator(seletor).first().innerText().catch(() => '');
const quantos = (n, seletor) => n.pagina.locator(seletor).count();
const visivel = (n, seletor) => n.pagina.isVisible(seletor);
const valor = (n, nome) => n.pagina.evaluate((k) => { const f = document.getElementById('cadastro-form'); return f ? window.DX.valores(f)[k] : undefined; }, nome);
const escolhido = (n, nome) => n.pagina.locator(`#cadastro-form select[name=${nome}] option:checked`).innerText().catch(() => '');
const semTransbordo = (n) => n.pagina.evaluate(() => { const t = document.getElementById('tela'); return t.scrollWidth <= t.clientWidth + 1; });
const imagem = async (n, nome) => { if (IMAGENS) await n.imagem(path.join(IMAGENS, nome)); };
// O modal de cima é o único fundo sem "inert" (a casca trava os de baixo).
const MODAL = '.dx-modal-fundo:not([inert]) .dx-modal';
const comModal = (n, titulo) => comTexto(n, `${MODAL} .dx-modal-cab h2`, titulo);
const confirmar = async (n) => { await n.pagina.waitForSelector(`${MODAL} [data-dx-sim]`, { timeout: 10000 }); await clicar(n, `${MODAL} [data-dx-sim]`); };
const desistir = async (n) => { await n.pagina.waitForSelector(`${MODAL} [data-dx-nao]`, { timeout: 10000 }); await n.pagina.click(`${MODAL} [data-dx-nao]`); };
const semModal = (n) => esperar(n, () => !document.querySelector('.dx-modal'));
const ENVIAR = '#cadastro-enviar', CANCELAR = '#cadastro-form [data-a="cadastro.cancelar"]';
const F = (s) => `#cadastro-form ${s}`;
const botaoEnviar = (n) => texto(n, ENVIAR);
const tese = (n, id) => n.pagina.check(F(`input[name=tese][value=${id}]`));
const passoAtual = (n) => texto(n, '#cadastro-depois .cadastro-passo.atual');
const esperarNota = (n, trecho) => comTexto(n, '#cadastro-consulta', trecho);
const erroNoCampo = (n, nome, trecho) => comTexto(n, F(`[data-campo="${nome}"] .dx-erro`), trecho);
const hashFoi = (n, re) => esperar(n, (fonte) => new RegExp(fonte).test(location.hash), re.source);
const idDaRota = async (n) => Number((await n.pagina.evaluate(() => location.hash)).split('/')[1]);
// O "change" (máscara do CPF e do WhatsApp) vem quando a pessoa sai do campo.
const sair = (n, nome) => n.pagina.locator(F(`[name=${nome}]`)).first().press('Tab');
const uf = (f, id, curto) => (f.negocios.get(Number(id)) || {})[`UF_CRM_DX_${curto}`];
const titulos = (db, id) => db.all('SELECT titulo FROM eventos WHERE caso_id = ? ORDER BY id', id).map((e) => e.titulo);
// O número do caso leva o ano de hoje em Brasília (o roteiro roda com o relógio de verdade).
const numero = (prefixo, hoje, id) => `${prefixo}-${hoje.slice(0, 4)}-${String(id).padStart(4, '0')}`;
// CPF válido que o Bitrix24 (de exemplo ou de mentira) ainda não tem: o roteiro não depende de qual CPF o exemplo sorteou.
function cpfLivre(f, de) {
  const usados = new Set([...f.contatos.values()].map((x) => String(x.UF_CRM_HUB_CPF || '').replace(/\D/g, '')));
  for (let base = de; ; base += 7) {
    const d = String(base).padStart(9, '0').split('').map(Number);
    for (const t of [9, 10]) { let s = 0; for (let i = 0; i < t; i += 1) s += d[i] * (t + 1 - i); d.push(((s * 10) % 11) % 10); }
    const cpf = d.join('');
    if (R.docValido(cpf) && !usados.has(cpf)) return cpf;
  }
}
// Ordem dos blocos como na página 16: cada seletor tem de vir depois do anterior no formulário.
const emOrdem = (n, seletores) => n.pagina.evaluate((l) => l.every((s, i) => {
  const el = document.querySelector(s), antes = i ? document.querySelector(l[i - 1]) : null;
  return !!el && (!antes || !!(antes.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
}), seletores);
// Nenhum elemento da página com atributo de evento (onerror, onload…): HTML vindo de dado virou texto.
const semAtributoDeEvento = (n) => n.pagina.evaluate(() => !Array.from(document.querySelectorAll('*')).some((el) => Array.from(el.attributes).some((a) => /^on/i.test(a.name))));

// O exemplo é criado pelo servidor; guardar a instância deixa o roteiro conferir o que a tela gravou nela.
function comExemplo(opcoes) {
  const guardado = {};
  return abrir({ modulos: MODULOS, ...opcoes, montar: { demo: { criar: async (o) => Object.assign(guardado, await Demo.criar({ ...o, extensoes: MODULOS })) } } })
    .then((n) => Object.assign(n, { exemplo: guardado }));
}

async function coordenacao() {
  const n = await comExemplo({ persona: 903, rota: '#cadastro' });
  const ex = n.exemplo, p = n.pagina;
  try {
    const hoje = await p.evaluate(() => window.DX.hoje());
    const dia = await p.evaluate((d) => window.DX.fmt.data(d), hoje);
    c.igual(await texto(n, 'main#tela h1'), 'Cadastro manual de cliente', 'título da página 16');
    c.ok((await texto(n, '.dx-cab')).includes('CRM interno · qualquer tese'), 'linha de cima: qualquer tese');
    c.ok(await esperar(n, () => !!document.querySelector('#menu a[href="#cadastro"][aria-current="page"]')), 'menu: "Cadastro manual" marcado');
    c.igual(await quantos(n, F('input[name=tese]')), 6, 'seis botões de tese');
    c.igual(await valor(n, 'tese'), 'trabalhista', 'abre em Trabalhista');
    c.igual(await valor(n, 'origem'), 'Atendimento direto', 'origem padrão: atendimento direto');
    c.igual(await escolhido(n, 'responsavelId'), 'Lúcia Andrade · comercial', 'responsável padrão no trabalhista: o comercial');
    c.igual(await botaoEnviar(n), 'Cadastrar e iniciar esteira trabalhista', 'botão do trabalhista');
    c.ok((await passoAtual(n)).startsWith('Trabalhista:'), '"Depois do cadastro" destaca o trabalhista');
    c.ok((await texto(n, '#cadastro-depois')).includes('Se o CPF já existir, o caso é vinculado à mesma pasta'), 'quadro: a regra da pasta única');
    c.ok((await texto(n, '#cadastro-consulta')).includes('Digite o CPF ou CNPJ'), 'nota da consulta antes de digitar');
    c.ok(!(await visivel(n, '#cadastro-defesa')) && !(await visivel(n, '#cadastro-revisional')) && !(await visivel(n, '#cadastro-parceira')), 'trabalhista: sem campos de defesa, de revisional e de parceira');
    c.ok(await emOrdem(n, [F('input[name=tese]'), F('select[name=origem]'), F('select[name=responsavelId]'), F('input[name=nome]'), F('input[name=doc]'), F('input[name=whatsapp]'),
      F('input[name=email]'), F('textarea[name=resumo]'), '#cadastro-consulta', F('input[name=anuencia]'), CANCELAR, ENVIAR]), 'os blocos na ordem da página 16 (tese, origem e responsável, cliente, resumo, nota, anuência, botões)');
    c.ok(await emOrdem(n, ['#cadastro-form', '#cadastro-depois']), '"Depois do cadastro" ao lado do formulário');
    c.ok(await emOrdem(n, ['#cadastro-consulta', '#cadastro-lead', F('input[name=anuencia]')]), 'os dados opcionais do lead ficam depois da nota: o e-mail segue direto para o resumo, como no PDF');
    await imagem(n, 'cadastro-903-1500.png');

    // Enviar vazio: a casca aponta cada campo obrigatório e nada é gravado.
    const negocios = ex.f.negocios.size, contatos = ex.f.contatos.size;
    await clicar(n, ENVIAR);
    c.ok(await erroNoCampo(n, 'nome', 'Preencha este campo.'), 'enviar vazio: erro embaixo do nome');
    c.ok(await erroNoCampo(n, 'anuencia', 'Marque esta opção'), 'enviar vazio: erro embaixo da anuência');
    c.igual(ex.f.negocios.size, negocios, 'enviar vazio não cria negócio');

    // A consulta enquanto se digita: inválido, depois cliente novo.
    await p.fill(F('input[name=doc]'), CPF_INVALIDO);
    c.ok(await esperarNota(n, 'CPF inválido: confira os números digitados.'), 'CPF inválido: aviso na hora');
    await p.fill(F('input[name=doc]'), CPF_NOVO);
    c.ok(await esperarNota(n, 'CPF não encontrado: será criada uma pasta nova.'), 'CPF novo: pasta nova');
    await sair(n, 'doc');
    c.igual(await p.inputValue(F('input[name=doc]')), '508.221.347-48', 'o CPF ganha pontos e traço ao sair do campo');
    await p.fill(F('input[name=nome]'), 'Fábio L. Correia');
    await p.fill(F('input[name=whatsapp]'), '51998201144');
    await sair(n, 'whatsapp');
    c.igual(await p.inputValue(F('input[name=whatsapp]')), '(51) 99820-1144', 'o WhatsApp ganha a máscara ao sair do campo');
    await p.fill(F('input[name=email]'), 'fabio.correia@email.com');
    await p.click('#cadastro-lead > summary');
    c.ok(await visivel(n, F('input[name=reclamada]')), '"Dados do lead (opcional)" abre');
    await p.check(F('input[name=pedidos][value="Vínculo sem registro"]'));
    await p.fill(F('input[name=reclamada]'), 'Comercial Sul Ltda.');
    await p.fill(F('input[name=vinculo]'), 'Vendedor, sem registro');
    await p.fill(F('input[name=periodo]'), '03/2023 a 05/2025');
    await p.fill(F('input[name=campanha]'), 'Indicação de cliente antigo');
    await p.fill(F('textarea[name=resumo]'), 'Trabalhou 2 anos como vendedor sem registro em carteira. Procurou o escritório presencialmente.');
    await p.selectOption(F('select[name=origem]'), 'Telefone ou WhatsApp');
    c.ok(await comTexto(n, '#cadastro-anuencia-t', `pediu o atendimento por telefone ou WhatsApp em ${dia}`), 'a origem muda o texto da anuência');
    await p.selectOption(F('select[name=origem]'), 'Atendimento direto');
    c.ok(await comTexto(n, '#cadastro-anuencia-t', `pediu o atendimento pessoalmente em ${dia}. Termo de consentimento (LGPD) assinado.`), 'anuência como no layout');
    await p.check(F('input[name=anuencia]'));
    await imagem(n, 'cadastro-903-preenchido.png');
    await clicar(n, ENVIAR);
    c.ok(await hashFoi(n, /^#trabalhista\/\d+$/), 'trabalhista cadastrado: vai para a pasta trabalhista');
    c.ok(await avisou(n, 'Cadastro feito: TRB-'), 'aviso com o número do caso');
    const trab = await idDaRota(n), d = ex.f.negocios.get(trab);
    c.ok(!!d && d.STAGE_ID === ex.f.etapa('Trabalhista', 'Novo lead'), 'Bitrix24 de exemplo: negócio em "Novo lead"');
    c.igual([d && d.ASSIGNED_BY_ID, uf(ex.f, trab, 'COMERCIAL'), uf(ex.f, trab, 'RECLAMADA'), uf(ex.f, trab, 'NUMERO')], ['906', '906', 'Comercial Sul Ltda.', numero('TRB', hoje, trab)], 'responsável, comercial, dados do lead e número');
    c.igual(ex.f.contatos.size, contatos + 1, 'cliente novo: um contato criado');
    const novo = ex.f.contatos.get(Number(d && d.CONTACT_ID)) || {};
    const doNovo = ex.f.chamadas.filter((x) => (x.metodo === 'crm.contact.add' && (x.params.fields || {}).UF_CRM_HUB_CPF === CPF_NOVO)
      || (x.metodo === 'crm.contact.update' && Number(x.params.id) === Number(novo.ID))).map((x) => x.metodo);
    c.ok(!!novo.UF_CRM_DX_LGPDEM && doNovo.join() === 'crm.contact.add', `cliente novo: o contato nasce com o consentimento (LGPD), sem atualização depois (${doNovo.join(', ')})`);
    c.igual(titulos(ex.db, trab), ['Cliente cadastrado à mão', 'Anuência e consentimento (LGPD) registrados'], 'histórico do caso');

    // Revisional (#cadastro?tese=…): procedimento sugerido, parceira, precificação e o cliente que o exemplo já tem.
    await n.ir('#cadastro?tese=revisional');
    c.igual(await valor(n, 'tese'), 'revisional', '#cadastro?tese=revisional abre na revisional');
    c.ok(await visivel(n, F('select[name=teseRevisional]')) && await visivel(n, F('select[name=procedimento]')) && await visivel(n, F('select[name=parceiraId]')), 'revisional: tese, procedimento e parceira aparecem');
    c.igual(await escolhido(n, 'responsavelId'), 'Carlos Mendes · coordenação técnica', 'responsável padrão fora do trabalhista: coordenação técnica');
    c.igual(await escolhido(n, 'parceiraId'), 'Nenhuma · atendimento direto', 'parceira: nenhuma, de saída');
    await p.selectOption(F('select[name=teseRevisional]'), 'Revisão de imóveis');
    c.igual(await valor(n, 'procedimento'), 'Financiamento imobiliário', 'a tese revisional sugere o procedimento');
    c.igual(await botaoEnviar(n), 'Cadastrar e enviar para distribuição', 'sem parceira: distribuição');
    await p.selectOption(F('select[name=parceiraId]'), { label: 'Revisa Mais Consultoria' });
    c.igual(await botaoEnviar(n), 'Cadastrar e enviar para precificação', 'imóveis com parceira: precificação');
    c.ok((await passoAtual(n)).includes('a Revisa Mais Consultoria aprova no Portal'), 'o quadro explica a precificação');
    await p.selectOption(F('select[name=teseRevisional]'), 'Revisão de veículos');
    c.igual(await valor(n, 'procedimento'), 'Financiamento veicular', 'veículos: financiamento veicular');
    c.igual(await botaoEnviar(n), 'Cadastrar e enviar para distribuição', 'veículos com parceira: distribuição (sem orçamento)');
    await p.selectOption(F('select[name=parceiraId]'), '');
    c.ok((await passoAtual(n)).includes('sem parceira'), 'sem parceira: o quadro volta ao atendimento direto');
    const ana = [...ex.f.contatos.values()].find((x) => x.NAME === 'Ana' && /Prado/.test(x.LAST_NAME));
    await p.fill(F('input[name=doc]'), ana.UF_CRM_HUB_CPF);
    c.ok(await esperarNota(n, 'CPF já cadastrado: Ana Carolina Prado.'), 'cliente do exemplo: o nome aparece');
    c.ok(await esperarNota(n, 'Já existe caso ativo de Revisão de veículos'), 'aviso de caso ativo da mesma tese');
    c.igual(await p.getAttribute('#cadastro-consulta a', 'href'), `#pasta/${Demo.VITRINE.casoId}`, 'o caso da pasta tem link');
    const ativoDaAna = ((await texto(n, '#cadastro-consulta')).match(/Já existe caso ativo de Revisão de veículos \(([^)]+)\)/) || [])[1] || '';
    c.ok(/^SOL-\d{4}-\d{4}/.test(ativoDaAna), `o aviso cita o número do caso ativo (${ativoDaAna})`);
    c.igual(await p.inputValue(F('input[name=nome]')), 'Ana Carolina Prado', 'o nome vem do cadastro');
    await imagem(n, 'cadastro-903-cliente-existente.png');
    await p.fill(F('input[name=whatsapp]'), '(51) 99999-0000');
    await p.fill(F('textarea[name=resumo]'), 'Segundo financiamento de veículo, também com juros acima da média.');
    await p.check(F('input[name=anuencia]'));
    const antes = ex.f.negocios.size;
    await clicar(n, ENVIAR);
    c.ok(await comModal(n, 'Caso ativo da mesma tese'), 'caso repetido: pergunta antes de gravar');
    c.ok(!!ativoDaAna && (await texto(n, `${MODAL} .dx-confirma`)).includes(ativoDaAna.split(',')[0]), 'a pergunta cita o caso ativo');
    await desistir(n);
    c.ok(await semModal(n), '"Cancelar" fecha a pergunta');
    c.igual(ex.f.negocios.size, antes, 'desistir não grava');
    await clicar(n, ENVIAR);
    await confirmar(n);
    c.ok(await hashFoi(n, /^#pasta\/\d+$/), 'confirmado: vai para a pasta do caso');
    const rev = await idDaRota(n);
    c.igual([(ex.f.negocios.get(rev) || {}).CONTACT_ID, (ex.f.negocios.get(rev) || {}).STAGE_ID], [String(ana.ID), ex.f.etapa('Indicações', 'Aguardando distribuição')], 'mesma pasta da Ana, em "Aguardando distribuição"');
    c.igual(ex.f.contatos.size, contatos + 1, 'cliente que já existe: nenhum contato novo');
    const consentimento = Date.parse((ex.f.contatos.get(Number(ana.ID)) || {}).UF_CRM_DX_LGPDEM || '');
    c.ok(Math.abs(Date.now() - consentimento) < 10 * 60 * 1000, 'cliente que já existe: o consentimento (LGPD) de agora fica no contato');

    // Defesa de empresa: some o cliente, entram o processo e o prazo do AR; o erro do CNJ volta embaixo do campo.
    await n.ir('#cadastro');
    await tese(n, 'defesa');
    c.ok(!(await visivel(n, F('input[name=nome]'))) && !(await visivel(n, '#cadastro-consulta')) && await visivel(n, F('input[name=processo]')), 'defesa: some o cliente, aparecem os dados do processo');
    c.igual(await botaoEnviar(n), 'Cadastrar defesa e enviar à parceira', 'botão da defesa');
    c.ok((await texto(n, '#cadastro-anuencia-t')).startsWith('Pedido da empresa registrado.'), 'a caixa da defesa fala do pedido da empresa');
    c.ok((await passoAtual(n)).startsWith('Defesa de empresa:'), 'o quadro destaca a defesa');
    c.igual(await escolhido(n, 'responsavelId'), 'Carlos Mendes · coordenação técnica', 'defesa: coordenação técnica');
    c.ok((await texto(n, '#cadastro-prazo')).includes('Informe o recebimento do AR'), 'prazo: pede o AR');
    await p.selectOption(F('select[name=empresaId]'), { label: 'Revisa Mais Consultoria' });
    // a situação da parceira no Portal: cinza quando ativa; laranja quando suspensa ou sem Portal
    c.ok(await comTexto(n, '#cadastro-situacao-portal', 'Portal do Parceiro: ativo.'), 'defesa: diz que a parceira tem o Portal ativo');
    c.igual(await quantos(n, '#cadastro-situacao-portal .laranja, #cadastro-situacao-portal .t-laranja'), 0, 'defesa: parceira ativa, sem aviso laranja');
    await p.check(F('input[name=contra][value="CNPJ da empresa"]'));
    await p.fill(F('input[name=processo]'), CNJ_ERRADO);
    await p.fill(F('input[name=tribunal]'), 'TJRS · 2ª Vara Cível de Canoas');
    await p.fill(F('input[name=autor]'), 'João da Silva');
    await p.fill(F('input[name=tipoAcao]'), 'Ação de cobrança');
    const ar = R.somaDias(hoje, -3), prazo = R.somaProcessuais(ar, 15);
    await p.fill(F('input[name=arEm]'), ar);
    await sair(n, 'arEm');
    const prazoBr = await p.evaluate((x) => window.DX.fmt.data(x), prazo);
    c.ok(await comTexto(n, '#cadastro-prazo', `Prazo de defesa: ${prazoBr}`), 'o prazo de defesa aparece: AR + 15 dias úteis');
    await p.fill(F('input[name=audienciaEm]'), `${R.somaDias(hoje, 40)}T14:30`);
    await p.fill(F('textarea[name=resumo]'), 'Cobrança de serviços contra a empresa parceira.');
    await p.check(F('input[name=anuencia]'));
    const antesDaDefesa = ex.f.negocios.size;
    await clicar(n, ENVIAR);
    c.ok(await erroNoCampo(n, 'processo', 'confira o número CNJ (20 dígitos, com os dígitos verificadores)'), 'CNJ errado: o erro do servidor (D.cnj) aparece embaixo do campo');
    c.igual(ex.f.negocios.size, antesDaDefesa, 'CNJ errado não grava');
    await imagem(n, 'cadastro-903-defesa.png');
    await p.fill(F('input[name=processo]'), CNJ);
    await clicar(n, ENVIAR);
    c.ok(await hashFoi(n, /^#pasta\/\d+$/), 'defesa cadastrada: vai para a pasta');
    const def = await idDaRota(n), dd = ex.f.negocios.get(def) || {};
    c.igual([dd.STAGE_ID, dd.CONTACT_ID, uf(ex.f, def, 'URGENTE'), uf(ex.f, def, 'AUDIENCIA'), String(uf(ex.f, def, 'PRZDEFESA')).slice(0, 10)],
      [ex.f.etapa('Indicações', 'Captado · novo'), null, '1', '1', prazo], 'defesa: "Captado · novo", sem contato, urgente, com audiência e prazo');
    c.igual(titulos(ex.db, def), ['Defesa cadastrada à mão'], 'histórico da defesa');

    // Cancelar: vazio só avisa; com algo digitado pergunta, "Continuar o cadastro" mantém e "Descartar" limpa.
    await n.ir('#cadastro');
    await clicar(n, CANCELAR);
    c.ok(await avisou(n, 'Cadastro cancelado: nada foi gravado.'), 'Cancelar com o formulário vazio só avisa');
    await p.fill(F('input[name=nome]'), 'Rascunho de Teste');
    await clicar(n, CANCELAR);
    c.ok(await comModal(n, 'Cancelar o cadastro'), 'Cancelar com algo digitado pergunta antes');
    await desistir(n);
    c.igual(await p.inputValue(F('input[name=nome]')), 'Rascunho de Teste', '"Continuar o cadastro" mantém o que foi digitado');
    await clicar(n, CANCELAR);
    await confirmar(n);
    c.ok(await avisou(n, 'Cadastro cancelado: nada foi gravado.'), '"Descartar" avisa');
    c.ok(await esperar(n, () => { const e = document.querySelector('#cadastro-form input[name=nome]'); return !!e && e.value === ''; }), '"Descartar" limpa o formulário');

    // Cada botão de tese troca o botão de envio, o quadro e os campos; o responsável escolhido à mão fica.
    for (const [id, botao, passo] of [
      ['exibicao', 'Cadastrar e enviar para distribuição', 'Revisional ou exibição:'], ['busca', 'Cadastrar e enviar para distribuição', 'Busca e apreensão:'],
      ['outra', 'Cadastrar e enviar para distribuição', 'Outra tese:'], ['revisional', 'Cadastrar e enviar para distribuição', 'Revisional ou exibição:'],
      ['defesa', 'Cadastrar defesa e enviar à parceira', 'Defesa de empresa:'], ['trabalhista', 'Cadastrar e iniciar esteira trabalhista', 'Trabalhista:'],
    ]) {
      await tese(n, id);
      c.igual(await botaoEnviar(n), botao, `tese ${id}: botão de envio`);
      c.ok((await passoAtual(n)).startsWith(passo), `tese ${id}: "Depois do cadastro"`);
      c.igual(await visivel(n, '#cadastro-parceira'), !['trabalhista', 'defesa'].includes(id), `tese ${id}: campo "Parceira que indicou"`);
      c.igual(await visivel(n, '#cadastro-lead'), id === 'trabalhista', `tese ${id}: dados do lead`);
    }
    await tese(n, 'exibicao');
    await p.selectOption(F('select[name=parceiraId]'), { label: 'Crédito Justo Assessoria' });
    c.igual(await botaoEnviar(n), 'Cadastrar e enviar para precificação', 'exibição com parceira: precificação');
    await p.selectOption(F('select[name=responsavelId]'), '907');
    await tese(n, 'trabalhista');
    c.igual(await valor(n, 'responsavelId'), '907', 'o responsável escolhido à mão não muda com a tese');

    // Exibição de documentos com a parceira que indicou: vai para a precificação, com a parceira no negócio.
    await tese(n, 'exibicao');
    c.igual(await escolhido(n, 'parceiraId'), 'Crédito Justo Assessoria', 'a parceira escolhida continua ao voltar para a exibição');
    await p.fill(F('input[name=doc]'), cpfLivre(ex.f, 123456700));
    c.ok(await esperarNota(n, 'CPF não encontrado'), 'exibição: cliente novo');
    await p.fill(F('input[name=nome]'), 'Teresa M. Quadros');
    await p.fill(F('input[name=whatsapp]'), '(51) 98888-7777');
    await p.fill(F('textarea[name=resumo]'), 'O banco não entrega a cópia do contrato de empréstimo pedida há dois meses.');
    await p.check(F('input[name=anuencia]'));
    await clicar(n, ENVIAR);
    c.ok(await hashFoi(n, /^#pasta\/\d+$/), 'exibição com parceira: vai para a pasta');
    c.ok(await avisou(n, 'Aguardando precificação'), 'o aviso diz a etapa: Aguardando precificação');
    const exib = await idDaRota(n), de = ex.f.negocios.get(exib) || {};
    const cj = [...ex.f.empresas.values()].find((e) => e.TITLE === 'Crédito Justo Assessoria') || {};
    c.igual([de.STAGE_ID, String(de.COMPANY_ID), de.ASSIGNED_BY_ID, uf(ex.f, exib, 'NUMERO'), String(uf(ex.f, exib, 'ANURESP')), String(uf(ex.f, exib, 'ORCSIT'))],
      [ex.f.etapa('Indicações', 'Aguardando precificação'), String(cj.ID), '907', numero('SOL', hoje, exib), String(ex.f.lista('ANURESP', 'SIM')), String(ex.f.lista('ORCSIT', 'Aguardando'))],
      'exibição com parceira: "Aguardando precificação", a parceira e o responsável no negócio, número SOL, anuência SIM e orçamento aguardando');

    await n.ir('#cadastro');
    await n.largura(1070);
    c.ok(await semTransbordo(n), '1070 px: nada transborda');
    await imagem(n, 'cadastro-903-1070.png');
    await n.largura(1600);
    c.ok(await semTransbordo(n), '1600 px: nada transborda');
    await n.largura(1500);
    // As duas recusas provocadas acima (CPF inválido na consulta, CNJ errado no envio) o navegador anota como erro de carga.
    const problemas = await n.problemas();
    const recusas = problemas.filter((x) => /status of 400 \(Bad Request\)/.test(x)), outros = problemas.filter((x) => !recusas.includes(x));
    c.igual(recusas.length, 2, 'coordenação: só as duas recusas provocadas');
    c.ok(!outros.length, `coordenação: sem erro de JavaScript nem violação de CSP ${outros.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

async function comercial() {
  const n = await comExemplo({ persona: 906, rota: '#cadastro?tese=defesa' });
  const p = n.pagina;
  try {
    c.igual(await valor(n, 'tese'), 'trabalhista', 'comercial: ?tese=defesa cai no trabalhista');
    c.igual(await quantos(n, F('input[name=tese]:disabled')), 5, 'comercial: as outras cinco teses ficam desabilitadas');
    c.ok((await texto(n, '#cadastro-form')).includes('O seu perfil cadastra só a tese trabalhista'), 'comercial: a nota explica');
    c.ok((await texto(n, '.dx-cab')).includes('CRM interno · tese trabalhista'), 'comercial: linha de cima');
    c.igual(await escolhido(n, 'responsavelId'), 'Lúcia Andrade · comercial', 'comercial: a própria pessoa é a responsável');
    c.igual(await quantos(n, '#cadastro-depois .cadastro-passo'), 1, 'comercial: o quadro mostra só o trabalhista');
    const marcos = [...n.exemplo.f.contatos.values()].find((x) => x.NAME === 'Marcos');
    await p.fill(F('input[name=doc]'), marcos.UF_CRM_HUB_CPF);
    c.ok(await esperarNota(n, 'CPF já cadastrado: Marcos Antônio Silva.'), 'comercial: acha o cliente trabalhista');
    c.ok(await esperarNota(n, 'Já existe caso ativo de Trabalhista'), 'comercial: caso trabalhista ativo avisado');
    c.igual(await p.getAttribute('#cadastro-consulta a', 'href'), `#trabalhista/${Demo.VITRINE.casoTrabId}`, 'comercial: link para a pasta trabalhista');
    await imagem(n, 'cadastro-906.png');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `comercial: sem erro de JavaScript nem violação de CSP ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

async function semAcesso() {
  const n = await abrir({ real: true, usuario: 905, rota: '#cadastro', modulos: MODULOS });
  try {
    c.ok(await comTexto(n, 'main#tela', 'não está disponível'), 'advogada: #cadastro não abre');
    c.igual(await quantos(n, '#menu a[href="#cadastro"]'), 0, 'advogada: o item não aparece no menu');
    c.igual(await quantos(n, '#cadastro-form'), 0, 'advogada: nenhum formulário');
  } finally {
    await n.fechar();
  }
}

// CRM sem dados de exemplo: o que existe no Bitrix24 de mentira (as duas parceiras de teste e a equipe) e nada inventado.
async function real() {
  const n = await abrir({ real: true, usuario: 903, rota: '#cadastro', modulos: MODULOS });
  const p = n.pagina;
  try {
    c.igual(await texto(n, 'main#tela h1'), 'Cadastro manual de cliente', 'real: a tela abre');
    const parceiras = await p.locator(F('select[name=parceiraId] option')).allInnerTexts();
    c.igual(parceiras, ['Nenhuma · atendimento direto', 'Crédito Justo Assessoria', 'Revisa Mais Consultoria'], 'real: só as parceiras do Bitrix24');
    await p.fill(F('input[name=doc]'), CPF_NOVO);
    c.ok(await esperarNota(n, 'CPF não encontrado'), 'real: CPF novo');
    await p.fill(F('input[name=nome]'), 'Fábio L. Correia');
    await p.fill(F('input[name=whatsapp]'), '(51) 99820-1144');
    await p.fill(F('textarea[name=resumo]'), 'Trabalhou 2 anos como vendedor sem registro em carteira.');
    await p.check(F('input[name=anuencia]'));
    await clicar(n, ENVIAR);
    c.ok(await hashFoi(n, /^#trabalhista\/\d+$/), 'real: cadastrado');
    const id = await idDaRota(n);
    c.ok(n.f.negocios.has(id) && n.f.negocios.get(id).STAGE_ID === n.f.etapa('Trabalhista', 'Novo lead'), 'real: negócio no Bitrix24');
    c.igual(n.db.get('SELECT COUNT(*) AS n FROM auditoria WHERE acao = ?', 'cadastro.criar').n, 1, 'real: auditoria');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `real: sem erro de JavaScript nem violação de CSP ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

async function realParceiraSuspensa() {
  const ids = {};
  const n = await abrir({ real: true, usuario: 903, rota: '#cadastro?tese=defesa', modulos: MODULOS, antes: async (pagina, t) => {
    t.f.empresas.clear();
    ids.suspensa = t.f.empresa({ nome: 'Alfa Suspensa', SITPORTAL: 'Suspensa' });
    ids.sem = t.f.empresa({ nome: 'Beta Sem Portal', SITPORTAL: '' });
  } });
  try {
    const p = n.pagina;
    await p.selectOption(F('select[name=empresaId]'), String(ids.suspensa));
    c.ok(await comTexto(n, '#cadastro-situacao-portal .dx-nota.laranja, #cadastro-situacao-portal .dx-nota.t-laranja', 'está com a situação “Suspensa”'), 'defesa: parceira suspensa no Portal, aviso laranja');
    await p.selectOption(F('select[name=empresaId]'), String(ids.sem));
    c.ok(await comTexto(n, '#cadastro-situacao-portal', 'ainda não tem acesso ao Portal'), 'defesa: parceira sem Portal, aviso');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `real com parceira suspensa: sem erro de JavaScript nem violação de CSP ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

async function realSemParceira() {
  const n = await abrir({ real: true, usuario: 903, rota: '#cadastro?tese=defesa', modulos: MODULOS, antes: async (pagina, t) => t.f.empresas.clear() });
  try {
    c.igual(await valor(n, 'tese'), 'defesa', 'real sem parceira: abre na defesa');
    c.ok((await texto(n, '#cadastro-defesa')).includes('Nenhuma empresa parceira cadastrada no Bitrix24'), 'real sem parceira: a defesa explica o que falta');
    c.igual(await quantos(n, F('select[name=empresaId] option')), 1, 'real sem parceira: só "Escolha a empresa…"');
    await imagem(n, 'cadastro-real-sem-parceira.png');
    await tese(n, 'outra');
    c.igual(await n.pagina.locator(F('select[name=parceiraId] option')).allInnerTexts(), ['Nenhuma · atendimento direto'], 'real sem parceira: indicação só sem parceira');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `real sem parceira: sem erro de JavaScript nem violação de CSP ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

// Texto com HTML no Bitrix24 (nome do cliente, número e processo dos casos, nome da parceira e do colaborador) aparece como
// texto: nenhum elemento ganha atributo de evento, nenhum diálogo abre, nem na pergunta de caso repetido.
const ISCA = '<img src=x onerror=alert(1)>', ISCA2 = '"><script>alert(2)</script>';
async function injecao() {
  let dialogos = 0;
  const cpf = '11144477735';
  const n = await abrir({
    real: true, usuario: 903, rota: '#cadastro', modulos: MODULOS,
    antes: async (pagina, t) => {
      pagina.on('dialog', (d) => { dialogos += 1; d.dismiss().catch(() => {}); });
      const contato = t.f.contato({ nome: `Ana ${ISCA}`, cpf, telefone: '5551999990000' });
      t.f.novo('Trabalhista', 'Contrato enviado', { TITLE: `Lead ${ISCA}`, CONTACT_ID: contato, NUMERO: `TRB${ISCA2}` });
      t.f.novo('Indicações', 'Aguardando distribuição', { TITLE: `Caso ${ISCA}`, CONTACT_ID: contato, TESE: 'Revisão de veículos', NUMERO: `SOL${ISCA}`, PROCESSO: ISCA2 });
      t.f.empresa({ nome: `Parceira ${ISCA2}`, cnpj: '19131243000197', codigo: 'XS' });
      t.f.usuario({ id: '911', nome: `Colega ${ISCA}` });
      t.db.run('INSERT INTO colaboradores (bitrix_id, nome, perfil, ativo, criado_em, criado_por) VALUES (?, ?, ?, 1, ?, ?)', '911', `Colega ${ISCA}`, 'coord_tecnico', new Date().toISOString(), 'teste');
    },
  });
  const p = n.pagina;
  try {
    await p.fill(F('input[name=doc]'), cpf);
    c.ok(await esperarNota(n, `CPF já cadastrado: Ana ${ISCA}.`), 'injeção: o nome do cliente com HTML aparece como texto');
    c.ok(await esperarNota(n, 'completa o e-mail, sem duplicar o cliente; o WhatsApp do cadastro fica como está.'), 'a nota diz o que o cadastro completa e o que fica como está');
    c.ok(await esperarNota(n, `TRB${ISCA2}`), 'injeção: o número do caso com HTML aparece como texto');
    c.ok((await p.locator(F('select[name=responsavelId] option')).allInnerTexts()).includes(`Colega ${ISCA} · coordenação técnica`), 'injeção: o nome do colaborador com HTML aparece como texto');
    await tese(n, 'outra');
    c.ok((await p.locator(F('select[name=parceiraId] option')).allInnerTexts()).includes(`Parceira ${ISCA2}`), 'injeção: o nome da parceira com HTML aparece como texto');
    await tese(n, 'revisional');
    await p.selectOption(F('select[name=teseRevisional]'), 'Revisão de veículos');
    c.ok(await esperarNota(n, `Já existe caso ativo de Revisão de veículos (SOL${ISCA})`), 'injeção: o aviso de caso repetido cita o número como texto');
    c.ok(await esperarNota(n, `Aguardando distribuição · ${ISCA2}`), 'injeção: o processo com HTML aparece como texto');
    c.ok((await p.getAttribute('#cadastro-consulta a', 'href') || '').startsWith('#'), 'injeção: o link do caso é a rota do CRM');
    await p.fill(F('input[name=nome]'), 'Ana Prado');
    await p.fill(F('input[name=whatsapp]'), '(51) 99999-0000');
    await p.fill(F('textarea[name=resumo]'), 'Segundo financiamento de veículo com juros acima da média.');
    await p.check(F('input[name=anuencia]'));
    await clicar(n, ENVIAR);
    c.ok(await comModal(n, 'Caso ativo da mesma tese'), 'injeção: a pergunta de caso repetido abre');
    c.ok((await texto(n, `${MODAL} .dx-confirma`)).includes(`Ana ${ISCA} já tem um caso ativo de Revisão de veículos: SOL${ISCA}`), 'injeção: a pergunta mostra o nome e o número como texto');
    await imagem(n, 'cadastro-injecao.png');
    c.ok(await semAtributoDeEvento(n), 'injeção: nenhum elemento com onerror/onload na página');
    c.igual(await quantos(n, 'main#tela img, main#tela script, .dx-modal img, .dx-modal script'), 0, 'injeção: nenhuma imagem nem script criado a partir dos dados');
    await desistir(n);
    c.igual(dialogos, 0, 'injeção: nenhum diálogo disparou');
    const problemas = await n.problemas();
    c.ok(!problemas.length, `injeção: sem erro de JavaScript nem violação de CSP ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

// Bitrix24 fora na hora de criar o negócio: a mensagem diz o que aconteceu e o formulário fica como estava; a nova tentativa
// (com duplo clique) usa o mesmo contato e cria um caso só.
async function falhaEDuploClique() {
  // A primeira gravação do número (crm.deal.update) também falha: o caso criado sem número tem de ser avisado na tela.
  const n = await abrir({ real: true, usuario: 903, rota: '#cadastro', modulos: MODULOS, antes: async (pagina, t) => { t.f.falhar('crm.deal.add', 1); t.f.falhar('crm.deal.update', 1); } });
  const p = n.pagina;
  try {
    await p.fill(F('input[name=doc]'), CPF_NOVO);
    c.ok(await esperarNota(n, 'CPF não encontrado'), 'falha: CPF novo');
    await p.fill(F('input[name=nome]'), 'Fábio L. Correia');
    await p.fill(F('input[name=whatsapp]'), '(51) 99820-1144');
    await p.fill(F('textarea[name=resumo]'), 'Trabalhou 2 anos como vendedor sem registro em carteira.');
    await p.check(F('input[name=anuencia]'));
    await clicar(n, ENVIAR);
    c.ok(await avisou(n, 'O Bitrix24 não confirmou a criação do caso. O contato do cliente já foi criado'), 'falha: a mensagem diz que o caso não foi confirmado e que o contato ficou');
    c.igual(await p.evaluate(() => location.hash), '#cadastro', 'falha: a tela fica no cadastro');
    c.igual(await p.inputValue(F('input[name=nome]')), 'Fábio L. Correia', 'falha: o que foi digitado continua no formulário');
    c.igual([n.f.contatos.size, n.f.negocios.size], [1, 0], 'falha: o contato ficou, o caso não');
    await limparAvisos(n);
    await p.dblclick(ENVIAR);
    c.ok(await hashFoi(n, /^#trabalhista\/\d+$/), 'nova tentativa com duplo clique: cadastrado');
    c.igual([n.f.contatos.size, n.f.negocios.size], [1, 1], 'nova tentativa: o mesmo contato e um caso só');
    const id = await idDaRota(n), hoje = await p.evaluate(() => window.DX.hoje());
    c.ok(await avisou(n, `O caso foi criado, mas o número ${numero('TRB', hoje, id)} não foi gravado no Bitrix24`), 'número que não gravou: a tela avisa, sem desfazer o cadastro');
    c.igual(uf(n.f, id, 'NUMERO') || '', '', 'número que não gravou: o caso existe sem o número, como o aviso diz');
    const problemas = (await n.problemas()).filter((x) => !/status of 502/.test(x));
    c.ok(!problemas.length, `falha: sem erro de JavaScript nem violação de CSP ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

// Bitrix24 fora ao abrir: a tela diz o que houve, sem formulário pela metade; "Tentar de novo" abre quando ele volta.
async function painelFora() {
  const n = await abrir({ real: true, usuario: 903, rota: '#cadastro', modulos: MODULOS, antes: async (pagina, t) => t.f.falhar('crm.company.list', 1) });
  try {
    c.ok(await comTexto(n, 'main#tela .dx-erro-cx', 'O Bitrix24 não respondeu'), 'Bitrix24 fora ao abrir: a tela diz o que houve');
    c.igual(await quantos(n, '#cadastro-form'), 0, 'Bitrix24 fora ao abrir: nenhum formulário pela metade');
    await n.pagina.click('main#tela .dx-erro-cx [data-a="dx.recarregar"]');
    c.ok(await comTexto(n, 'main#tela h1', 'Cadastro manual de cliente') && await esperar(n, () => !!document.getElementById('cadastro-form')), '"Tentar de novo" abre o formulário quando o Bitrix24 volta');
    const problemas = (await n.problemas()).filter((x) => !/status of 502/.test(x));
    c.ok(!problemas.length, `Bitrix24 fora ao abrir: sem erro de JavaScript nem violação de CSP ${problemas.join(' | ')}`);
  } finally {
    await n.fechar();
  }
}

(async () => {
  for (const etapa of [coordenacao, comercial, semAcesso, real, realSemParceira, realParceiraSuspensa, injecao, falhaEDuploClique, painelFora]) {
    try { await etapa(); } catch (e) { c.ok(false, `${etapa.name}: ${(e && e.stack) || e}`); }
  }
  // Auditoria do front: no celular (390 × 844) a tela não pode rolar de lado (etiqueta, botão ou grade que passava da borda).
  try {
    const cel = await abrir({ persona: 903, rota: '#cadastro', modulos: MODULOS, largura: 390, altura: 844 });
    try {
      c.igual(await cel.rolagemDeLado(['#cadastro', '#cadastro?tese=defesa', '#cadastro?tese=trabalhista']), [], 'celular 390 × 844: nenhuma rota da tela rola de lado');
      c.ok(cel.semErros(), 'celular 390 × 844: sem erro de JavaScript: ' + cel.erros.join(' | '));
    } finally { await cel.fechar(); }
  } catch (e) { c.ok(false, `celular: o roteiro parou — ${String((e && e.message) || e).split('\n')[0]}`); }
  c.fim();
})();
