/* Telas "Licenças Bitrix24" e "Assinaturas de apps". Usa os helpers do index.html ($, esc, api, brl, dbr, toast, showView). */
(function () {
  const dlgCss = document.createElement('style');
  dlgCss.textContent = `#toast[popover]{top:auto;right:auto;margin:0;border:0;overflow:visible;width:max-content;max-width:min(560px,90vw);white-space:normal}.lcrow{display:grid;grid-template-columns:2fr 1fr 1fr auto;gap:8px;margin-top:6px;align-items:end}.lcgrp{border:1px solid var(--line,#e3e6ea);border-radius:10px;padding:10px;margin:8px 0}
  .lcbar{display:flex;gap:12px;align-items:center;margin:0 0 10px}.lcbar input{flex:1;max-width:520px}.chipsf{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}
  .chipf{border:1px solid var(--line,#e3e6ea);background:#fff;border-radius:999px;padding:5px 12px;font:inherit;font-size:13px;cursor:pointer;color:inherit}.chipf span{opacity:.6;margin-left:4px}.chipf.on{background:#4f46e5;border-color:#4f46e5;color:#fff}.chipf.on span{opacity:.85}
  table.lctab{table-layout:fixed;width:100%}table.lctab .chk .pill{font-size:11px;padding:2px 8px}table.lctab td{vertical-align:top;padding-top:12px;padding-bottom:12px;overflow-wrap:anywhere}.vals div{display:flex;justify-content:space-between;gap:8px;font-size:13px}.vals b{white-space:nowrap}.vals span{white-space:nowrap}.vals span{color:#667085}.vals .mg{border-top:1px solid var(--line,#e3e6ea);margin-top:3px;padding-top:3px}
  td.acao .acts{display:flex;gap:6px;justify-content:flex-end;flex-wrap:nowrap;align-items:center}.mnu{position:relative}.mnu summary{list-style:none;cursor:pointer}.mnu summary::-webkit-details-marker{display:none}
  .mnuL{position:absolute;right:0;top:100%;margin-top:4px;background:#fff;border:1px solid var(--line,#e3e6ea);border-radius:10px;box-shadow:0 8px 24px rgba(16,24,40,.14);padding:6px;z-index:20;min-width:230px;display:flex;flex-direction:column}
  .mnuL button{border:0;background:none;text-align:left;padding:8px 10px;border-radius:7px;font:inherit;font-size:13px;cursor:pointer}.mnuL button:hover{background:#f2f4f7}.mnuL button.dng{color:#b42318}
  table.lctab tbody tr[data-rid]{cursor:pointer}table.lctab tbody tr[data-rid]:hover{background:#f8f9fc}
  @media(max-width:1350px){table.lctab{table-layout:fixed;width:100%}table.lctab th:nth-child(1){width:19%!important}table.lctab th:nth-child(2){width:18%!important}table.lctab th:nth-child(3){width:26%!important}table.lctab th:nth-child(4){width:16%!important}table.lctab th:nth-child(5){width:21%!important}td.acao{padding-right:16px!important}td.acao .acts{flex-direction:column;align-items:stretch}td.acao .acts .btn,td.acao .mnu summary{width:100%;white-space:normal;box-sizing:border-box;text-align:center;padding-left:8px;padding-right:8px}.vals div{flex-wrap:wrap}.vals b,.vals span{white-space:normal}.vals .cli b{white-space:nowrap}}
.etgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:4px 12px;max-height:190px;overflow:auto}.etgrid label{display:flex;gap:8px;align-items:center;margin:0;font-weight:500;font-size:13px}.etgrid input{width:auto;flex:none;margin:0}.etgrid .pf{color:#b42318}.etgrid .gn{color:#067647}.chk{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}.chk>label{display:flex;gap:8px;align-items:center;flex:1 1 230px;margin:0;font-weight:500}.chk>label input[type=checkbox]{width:auto;flex:none;margin:0}.chk .pill{cursor:default}dialog.big{max-width:720px;width:96vw}.dlg-scroll{max-height:70vh;overflow:auto;padding-right:4px}`;
  dlgCss.textContent += `
.prow{border:1px solid var(--line,#e3e6ea);border-radius:12px;padding:10px;margin:8px 0;background:#fff;display:grid;grid-template-columns:1fr 1fr;gap:8px 10px;position:relative}.prow label{font-size:12px;margin:0 0 2px}.prow .px{position:absolute;right:8px;top:6px}
.vcli{border:2px solid #16a34a!important;background:#f0fdf4;font-weight:700;font-size:16px}.vcli-l{color:#15803d;font-weight:700}
.lctot{display:flex;gap:18px;flex-wrap:wrap;align-items:baseline;padding:10px 12px;border-radius:12px;background:#f0fdf4;border:1px solid #bbf7d0;margin-top:8px}.lctot .big{font-size:22px;font-weight:800;color:#15803d}.lctot span{font-size:12px;color:#475467}
.vals .cli span{color:#15803d;font-weight:600}.vals .cli b{font-size:13px;color:#15803d;white-space:nowrap}.prods{margin-top:4px;font-size:12px;color:#475467}.prods div{display:flex;justify-content:space-between;gap:8px}.prods b{white-space:nowrap}
`;
  document.head.appendChild(dlgCss);
  const num = v => Number(v || 0);
  const FORMAS = [['UNDEFINED', 'Cliente escolhe'], ['PIX', 'Pix'], ['BOLETO', 'Boleto'], ['CREDIT_CARD', 'Cartão']];
  let L = { licencas: [], servicos: [], assinaturas: [] }, PARC = [];
  const opt = (arr, sel) => arr.map(([v, t]) => `<option value="${esc(v)}" ${String(sel) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('');
  const val = id => $('#' + id).value;
  const clienteHtml = p => `<div class="r2"><div><label>Razão social / empresa que contratou</label><input id="${p}Emp" maxlength="120"></div><div><label>CNPJ</label><div style="display:flex;gap:6px"><input id="${p}Cnpj" maxlength="20" placeholder="00.000.000/0000-00" style="flex:1"><button type="button" class="btn sm" id="${p}Rf" title="Preenche os dados principais com a Receita Federal">Buscar na Receita</button></div></div></div>
    <div class="mini" id="${p}RfInfo" style="margin:-4px 0 8px"></div>
    <div class="r2"><div><label>Nome fantasia</label><input id="${p}Fant" maxlength="120"></div><div><label>CEP</label><input id="${p}Cep" maxlength="10" placeholder="00000-000"></div></div>
    <div class="r2"><div><label>Endereço (rua, nº, complemento)</label><input id="${p}Log" maxlength="200"></div><div><label>Bairro</label><input id="${p}Bai" maxlength="80"></div></div>
    <div class="r2"><div><label>Cidade</label><input id="${p}Cid" maxlength="80"></div><div><label>UF</label><input id="${p}Uf" maxlength="2" style="text-transform:uppercase"></div></div>
    <div class="r2"><div><label>Telefone</label><input id="${p}Tel" maxlength="40"></div><div><label>E-mail</label><input id="${p}Mail" type="email" maxlength="120"></div></div>
    <div class="r2"><div><label>Pessoa de contato (vira Contato no Bitrix24)</label><input id="${p}Ctt" maxlength="100"></div><div><label>URL do Bitrix24 do cliente</label><input id="${p}Url" maxlength="200" placeholder="empresa.bitrix24.com.br"></div></div>`;
  const setCli = (p, c = {}) => {
    const v = (id, x) => { const e = $('#' + p + id); if (e) e.value = x || ''; };
    v('Emp', c.empresa); v('Cnpj', c.cnpj ? fmtDoc(c.cnpj) : ''); v('Tel', c.telefone); v('Mail', c.email); v('Ctt', c.contato); v('Url', c.urlBitrix);
    v('Fant', c.fantasia); v('Cep', c.cep); v('Log', [c.logradouro, c.numero, c.complemento].filter(Boolean).join(', ')); v('Bai', c.bairro); v('Cid', c.cidade); v('Uf', c.uf); $('#' + p + 'RfInfo').textContent = '';
  };
  const getCli = p => ({ empresa: val(p + 'Emp'), cnpj: val(p + 'Cnpj'), telefone: val(p + 'Tel'), email: val(p + 'Mail'), contato: val(p + 'Ctt'), urlBitrix: val(p + 'Url'), fantasia: val(p + 'Fant'), cep: val(p + 'Cep'), logradouro: val(p + 'Log'), bairro: val(p + 'Bai'), cidade: val(p + 'Cid'), uf: val(p + 'Uf') });
  async function buscarRf(p) {
    const info = $('#' + p + 'RfInfo'), doc = val(p + 'Cnpj').replace(/\D/g, '');
    if (doc.length !== 14) { info.textContent = 'Informe os 14 dígitos do CNPJ para consultar a Receita.'; return; }
    const btn = $('#' + p + 'Rf'); btn.disabled = true; info.textContent = 'Consultando a Receita Federal…';
    try {
      const r = await api('GET', '/api/lic/cnpj/' + doc), e = r.endereco || {}, set = (id, x, forca) => { const el = $('#' + p + id); if (el && x && (forca || !el.value.trim())) el.value = x; };
      set('Emp', r.razaoSocial, true); set('Fant', r.fantasia, true); set('Cep', e.cep, true); set('Log', [e.logradouro, e.numero, e.complemento].filter(Boolean).join(', '), true); set('Bai', e.bairro, true); set('Cid', e.cidade, true); set('Uf', e.uf, true);
      set('Tel', r.telefone); set('Mail', r.email);
      info.innerHTML = `<b>${esc(r.situacao || '—')}</b> · ${esc(r.atividade || '')}${r.porte ? ' · ' + esc(r.porte) : ''}${r.abertura ? ' · aberta em ' + esc(r.abertura) : ''}${r.socios?.length ? '<br>Sócios: ' + esc(r.socios.join(', ')) : ''}<br><span class="mut">Fonte: ${esc(r.fonte)}</span>`;
      if (r.situacao && !/ativa/i.test(r.situacao)) toast('Atenção: situação cadastral ' + r.situacao);
    } catch (x) { info.textContent = x.message; } finally { btn.disabled = false; }
  }
  document.addEventListener('click', e => { const b = e.target.closest('button[id$="Rf"]'); if (b) buscarRf(b.id.slice(0, -2)); });
  document.addEventListener('focusout', e => { const m = /^(\w+)Cnpj$/.exec(e.target.id || ''); if (m && e.target.value.replace(/\D/g, '').length === 14 && !val(m[1] + 'Emp').trim()) buscarRf(m[1]); });

  // comissões: linhas dinâmicas (parceiro cadastrado ou nome livre) em % ou R$
  const comHtml = id => `<label>${id === 'lcCom' ? 'Split / repasses — gera títulos no Contas a pagar (parceiros, funcionários)' : 'Comissões (parceiros / funcionários)'}</label><div id="${id}"></div><button type="button" class="btn sm" data-addcom="${id}" style="margin-top:6px">+ Adicionar ${id === 'lcCom' ? 'split' : 'comissão'}</button>`;
  function comRow(id, c = {}) {
    const d = document.createElement('div'); d.className = 'lcrow';
    d.innerHTML = `<select class="cB"><option value="">Nome livre…</option>${PARC.map(p => `<option value="${p.id}" ${c.parceiroId == p.id ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select>
      <select class="cT"><option value="pct" ${c.tipo !== 'valor' ? 'selected' : ''}>% da venda</option><option value="valor" ${c.tipo === 'valor' ? 'selected' : ''}>R$ fixo</option></select>
      <input class="cV" type="number" step="0.01" min="0" value="${c.valor || ''}" placeholder="Valor / %"><button type="button" class="btn sm dng cX">×</button>
      <input class="cN" maxlength="120" placeholder="Nome (se não cadastrado)" value="${esc(c.beneficiario || '')}" style="grid-column:1/4">
      ${id === 'lcCom' ? `<select class="cBs" style="grid-column:1/3"><option value="margem" ${c.base !== 'valor' ? 'selected' : ''}>% sobre o que a Manda4 fica (recebido do cliente − pago ao Bitrix24)</option><option value="valor" ${c.base === 'valor' ? 'selected' : ''}>% sobre o total cobrado do cliente (bruto)</option></select><input class="cDv" type="date" value="${esc(c.venc || '')}" title="Vencimento do título a pagar (vazio = 1ª parcela)" style="grid-column:3/5"><select class="cMd" style="grid-column:1/5"><option value="parcelado" ${c.modo !== 'vista' ? 'selected' : ''}>Pagar acompanhando o cliente (se o cliente paga em 12x, o split também sai em 12x, nas mesmas datas)</option><option value="vista" ${c.modo === 'vista' ? 'selected' : ''}>Pagar tudo de uma vez (um único título)</option></select>` : ''}`;
    d.querySelector('.cX').onclick = () => { d.remove(); if (id === 'lcCom') totais(); }; d.querySelectorAll('.cV,.cT,.cBs').forEach(i => i.oninput = () => id === 'lcCom' && totais()); $('#' + id).appendChild(d);
  }
  const getCom = id => [...$('#' + id).children].map(r => ({ parceiroId: r.querySelector('.cB').value, tipo: r.querySelector('.cT').value, valor: r.querySelector('.cV').value, beneficiario: r.querySelector('.cN').value, base: r.querySelector('.cBs')?.value, modo: r.querySelector('.cMd')?.value, venc: r.querySelector('.cDv')?.value || undefined })).filter(c => c.valor || c.parceiroId || c.beneficiario);
  const setCom = (id, list) => { $('#' + id).innerHTML = ''; (list || []).forEach(c => comRow(id, c)); };

  const html = `
  <main id="viewLic" hidden>
    <div class="toolbar" style="padding:0 0 14px"><div class="mini" style="max-width:700px">Cada licença do Bitrix24 revendida: dados do cliente, vencimento, o que pagamos ao Bitrix, o que cobramos (com parcelas) e as comissões. Os botões lançam o <b>Contas a pagar</b> (Bitrix e comissões) e o <b>Contas a receber</b> (que emite a cobrança no Asaas).</div>
      <div style="display:flex;gap:8px"><button class="btn" id="lcCat" title="Planos e preços do Bitrix24 e regra de custo × valor do cliente">Planos e regras</button><button class="btn" id="lcLimpa" title="Apaga todas as licenças do app (os cards do Bitrix24 não são alterados)">Remover todas</button><button class="btn" id="lcSync" title="Importa e sincroniza com os cards do funil do Bitrix24">Funil do Bitrix24</button><button class="btn" id="lcRef">Atualizar</button><button class="btn pri" id="lcNova">Nova licença</button></div></div>
    <section class="kpis" id="lcKpis" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr))"></section>
    <div class="lcbar"><input id="lcBusca" type="search" placeholder="Buscar por cliente, CNPJ, URL, contato, telefone ou plano" aria-label="Buscar licenças"><span class="mini" id="lcCount"></span></div><div class="chipsf" id="lcFiltros"></div>
    <section class="card"><div class="tw"><table class="lctab"><thead><tr><th style="width:19%">Cliente</th><th style="width:19%">Vencimento e produtos</th><th style="width:24%">Valores</th><th style="width:19%">Situação</th><th style="width:19%"></th></tr></thead><tbody id="lcRows"></tbody></table></div>
    <div class="empty" id="lcEmpty" style="display:none"><b>Nenhuma licença cadastrada</b>Clique em <i>Nova licença</i> para começar.</div></section>
  </main>
  <main id="viewApps" hidden>
    <div class="toolbar" style="padding:0 0 14px"><div class="mini" style="max-width:700px">Serviços mensais de parceiros (ex.: FaleFácil). Pagamos <b>um valor por parceiro</b> (somando todos os clientes) e cobramos <b>cada cliente na sua data</b>, com todos os serviços dele numa só cobrança. Use <b>Fechar mês</b> para gerar tudo da competência (não duplica).</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="xaSync" title="Importa e sincroniza com os cards do funil de apps">Funil do Bitrix24</button><button class="btn" id="xaServ">Serviços / apps</button><button class="btn" id="xaFechar">Fechar mês</button><button class="btn pri" id="xaNova">Nova assinatura</button></div></div>
    <section class="kpis" id="xaKpis" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr))"></section>
    <section class="card"><div class="tw"><table><thead><tr><th>Cliente</th><th>Serviços</th><th class="num">Mensal</th><th class="num">Custo</th><th class="num">Margem</th><th>Cobra dia</th><th>Situação</th><th></th></tr></thead><tbody id="xaRows"></tbody></table></div>
    <div class="empty" id="xaEmpty" style="display:none"><b>Nenhuma assinatura de app</b>Cadastre primeiro os <i>Serviços / apps</i> e depois as assinaturas dos clientes.</div></section>
  </main>
  <dialog id="dLic" class="big"><form method="dialog" id="fLic"><h2 id="lcTit">Nova licença</h2><div class="dlg-scroll">
    ${clienteHtml('lc')}
    <div class="card" style="padding:10px;margin:8px 0"><label>Card do funil do Bitrix24</label><div id="lcCardAtual" class="mini" style="margin-bottom:6px"></div><div style="display:flex;gap:6px"><input id="lcCardQ" placeholder="Buscar card por nome, empresa ou nº" style="flex:1"><button type="button" class="btn sm" id="lcCardBuscar">Buscar</button></div><div id="lcCardRes" class="mini" style="margin-top:6px;max-height:150px;overflow:auto"></div><div class="mini" style="margin-top:4px">Sem card escolhido, o app cria um card novo no funil ao salvar. Ao vincular a um card existente, os dados do card prevalecem.</div></div>
    <div class="lcgrp"><b>Produtos da licença</b> <span class="mini">— cada produto tem o seu vencimento e valor; o card do funil recebe todos (aba Produtos e campo de vencimentos)</span>
      <div id="lcProds"></div><button type="button" class="btn sm" id="lcAddProd">+ Adicionar produto</button>
      <div class="lctot" id="lcTot"></div><div class="mini" id="lcPreco" style="margin-top:6px"></div></div>
    <div class="lcgrp"><b>Pagamos ao Bitrix24 (Manda4)</b><div class="r2"><div><label>Pago em (vazio = ainda não pagou)</label><input id="lcPagoEm" type="date"></div><div class="mini" style="align-self:end">O valor pago é a soma do campo "Manda4 paga" de cada produto. Gera um título no Contas a pagar com a ficha completa do cliente.</div></div></div>
    <div class="lcgrp"><b>Cobramos do cliente</b><div class="r2"><div><label id="lcParcLbl">Parcelas (sobre o total dos produtos)</label><input id="lcParc" type="number" min="1" max="60" value="1"></div><div><label>Forma de pagamento</label><select id="lcForma">${opt(FORMAS)}</select></div></div>
      <label id="lcCcWrap" style="display:none;gap:8px;align-items:flex-start;margin:6px 0"><input type="checkbox" id="lcCc" style="width:auto;flex:none;margin-top:3px"> <span><b>Cartão parcelado: o cliente informa o cartão uma vez e paga em N vezes</b> (uma cobrança no Asaas com parcelamento, repassada mês a mês). Desmarcado: uma cobrança por mês, e o cliente informa o cartão a cada mês.</span></label>
      <div class="r2"><div><label>Vencimento da 1ª parcela</label><input id="lcPV" type="date"></div><label style="display:flex;gap:8px;align-items:center;align-self:end;margin:0"><input type="checkbox" id="lcAuto" style="width:auto;flex:none"> Gerar as cobranças no Asaas automaticamente ao salvar</label></div>
      <div class="mini">Três jeitos de ter o recebimento: <b>gerar agora</b> (marque acima ou use o menu ⋯), <b>lançar parcelas à mão</b> (valor e data de cada uma, com ou sem Asaas) ou <b>vincular cobranças que já existem no Asaas</b> — tudo no menu ⋯ da licença. O status (pago, atrasado) volta para a licença e para o card.</div></div>
    ${comHtml('lcCom')}<label>Observações</label><textarea id="lcObs"></textarea><div class="res" id="lcRes"></div></div>
    <div class="foot"><button type="button" class="btn" id="lcCancel">Cancelar</button><button class="btn pri" id="lcOk">Salvar</button></div></form></dialog>
  <dialog id="dSync" class="big"><form method="dialog"><h2>Sincronizar com o funil do Bitrix24</h2><p class="dlg-sub">Cada card do funil vira uma licença. Mudou no card → atualiza o app; mudou no app → atualiza o card (a cada ~3 min e ao salvar). Dados do cliente vêm da empresa do card.</p>
    <div class="dlg-scroll"><div class="r2"><div><label>Funil dos clientes</label><select id="syFunil"></select></div><div><label>Campo → informação da licença</label><span class="mini">Escolha qual campo do card guarda cada dado</span></div></div>
    <div id="syMap"></div>
    <div class="lcgrp" style="margin-top:12px"><b>Etapas a importar</b> <span class="mini">(nenhuma marcada = todas)</span><div style="margin:6px 0"><button type="button" class="btn sm" id="syEtTodas">Marcar todas</button> <button type="button" class="btn sm" id="syEtNenhuma">Limpar</button></div><div id="syEtapas" class="etgrid"></div></div>
    <div class="chk"><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="syAtivo"> Sincronização automática ligada</label><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="syImp"> Importar cards novos do funil automaticamente (desmarcado: só sincroniza as licenças vinculadas)</label><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="syPerd"> Importar também cards perdidos</label><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="syVenc"> Importar só cards com vencimento preenchido</label></div>
    <div id="syUlt" class="mini" style="margin-top:10px"></div><div style="margin-top:8px"><button type="button" class="btn sm" id="syLimpar" title="Remove licenças de cards que não estão no funil escolhido (só as sem lançamentos)">Limpar licenças de cards fora do funil</button></div><div class="res" id="syRes"></div></div>
    <div class="foot"><button type="button" class="btn" id="syClose">Fechar</button><button type="button" class="btn pri" id="syOk">Salvar e sincronizar agora</button></div></form></dialog>
  <dialog id="dAsync" class="big"><form method="dialog"><h2>Sincronizar apps com o funil do Bitrix24</h2><p class="dlg-sub">Cada card é um serviço de um cliente; cards da mesma empresa viram uma única assinatura. Preço e renovação: mudou no card → atualiza o app; mudou no app → atualiza o card. O serviço (campo “App”) vira o catálogo; o <b>custo</b> de cada serviço você informa em <i>Serviços / apps</i>.</p>
    <div class="dlg-scroll"><label>Funil dos apps</label><select id="saFunil"></select><div id="saMap"></div>
    <div class="lcgrp" style="margin-top:12px"><b>Etapas a importar</b> <span class="mini">(nenhuma marcada = todas)</span><div style="margin:6px 0"><button type="button" class="btn sm" id="saEtTodas">Marcar todas</button> <button type="button" class="btn sm" id="saEtNenhuma">Limpar</button></div><div id="saEtapas" class="etgrid"></div></div>
    <div class="chk"><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="saAtivo"> Sincronização automática ligada</label><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="saPerd"> Importar também cards perdidos</label></div>
    <div id="saUlt" class="mini" style="margin-top:10px"></div><div class="res" id="saRes"></div></div>
    <div class="foot"><button type="button" class="btn" id="saClose">Fechar</button><button type="button" class="btn pri" id="saOk">Salvar e sincronizar agora</button></div></form></dialog>
  <dialog id="dServ" class="big"><form method="dialog"><h2>Serviços / apps dos parceiros</h2><p class="dlg-sub">Custo = o que pagamos ao parceiro por unidade/mês · Preço = o que cobramos do cliente (pode ser ajustado em cada assinatura).</p>
    <div class="dlg-scroll"><table><thead><tr><th>Serviço</th><th>Parceiro</th><th class="num">Custo</th><th class="num">Preço</th><th>Paga dia</th><th></th></tr></thead><tbody id="svRows"></tbody></table>
    <div class="lcgrp"><b id="svTit">Novo serviço</b><div class="r2"><div><label>Nome</label><input id="svNome" maxlength="100"></div><div><label>Parceiro cadastrado</label><select id="svPar"></select></div></div>
    <div class="r2"><div><label>…ou nome do fornecedor</label><input id="svForn" maxlength="120"></div><div><label>Dia do pagamento ao parceiro</label><input id="svDia" type="number" min="1" max="31" value="10"></div></div>
    <div class="r2"><div><label>Custo por unidade/mês (R$)</label><input id="svCusto" type="number" step="0.01" min="0"></div><div><label>Preço ao cliente por unidade/mês (R$)</label><input id="svPreco" type="number" step="0.01" min="0"></div></div>
    <div class="res" id="svRes"></div><button type="button" class="btn pri sm" id="svOk">Salvar serviço</button> <button type="button" class="btn sm" id="svNovo">Limpar</button></div></div>
    <div class="foot"><button type="button" class="btn" id="svClose">Fechar</button></div></form></dialog>
  <dialog id="dAss" class="big"><form method="dialog"><h2 id="asTit">Nova assinatura de apps</h2><div class="dlg-scroll">${clienteHtml('as')}
    <label>Serviços contratados</label><div id="asItens"></div><button type="button" class="btn sm" id="asAddIt" style="margin-top:6px">+ Adicionar serviço</button>
    <div class="r2"><div><label>Cobrar todo dia</label><input id="asDia" type="number" min="1" max="31" value="10"></div><div><label>Forma</label><select id="asForma">${opt(FORMAS)}</select></div></div>
    <div class="r2"><div><label>Início</label><input id="asIni" type="date"></div><div><label>Término (opcional)</label><input id="asFim" type="date"></div></div>
    ${comHtml('asCom')}<div class="chk"><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="asAtiva" checked> Assinatura ativa</label></div><div class="res" id="asRes"></div></div>
    <div class="foot"><button type="button" class="btn" id="asCancel">Cancelar</button><button class="btn pri" id="asOk">Salvar</button></div></form></dialog>
  <dialog id="dFech"><form method="dialog"><h2>Fechar mês das assinaturas</h2><p class="dlg-sub">Mostra a prévia e só então lança. O que já foi lançado no mês é ignorado.</p>
    <label>Competência</label><input id="fcMes" type="month"><div id="fcPrev" class="mini" style="margin-top:10px"></div><div class="res" id="fcRes"></div>
    <div class="foot"><button type="button" class="btn" id="fcCancel">Fechar</button><button type="button" class="btn" id="fcPrevBtn">Ver prévia</button><button type="button" class="btn pri" id="fcOk">Lançar</button></div></form></dialog>`;
  document.getElementById('viewRec').insertAdjacentHTML('afterend', html);
  const kpi = (l, v, s) => `<div class="card kpi"><div><div class="eyebrow">${l}</div><div class="v">${v}</div><div class="s">${s || ''}</div></div></div>`;
  const pill = (t, c) => `<span class="pill ${c}">${t}</span>`;

  // Feedback visível mesmo com janela (dialog) aberta e dentro do iframe do Bitrix24 (que pode bloquear confirm()).
  (function () {
    const t = document.getElementById('toast'); if (t) t.setAttribute('popover', 'manual');   // popover = camada superior, acima das janelas modais
    window.toast = m => { if (!t) return; t.textContent = m; try { t.hidePopover(); } catch { /* fechado */ } try { t.showPopover(); } catch { /* sem suporte */ } t.classList.add('show'); clearTimeout(window.__tt); window.__tt = setTimeout(() => { t.classList.remove('show'); try { t.hidePopover(); } catch { /* fechado */ } }, 5200); };
  })();
  const ask = window.ask;
  const busy = (btn, on, txt) => { if (on) { btn.dataset.t = btn.textContent; btn.textContent = txt; btn.disabled = true; } else { btn.textContent = btn.dataset.t || btn.textContent; btn.disabled = false; } };
  const res = (id, m, ok) => { const e = $('#' + id); e.textContent = m || ''; e.className = 'res' + (m ? (ok ? ' ok' : ' err') : ''); if (m) e.scrollIntoView({ block: 'nearest' }); };
  const err = id => x => res(id, x.message, false);

  async function carregar() {
    try { [L, PARC] = await Promise.all([api('GET', '/api/lic'), api('GET', '/api/parceiros').catch(() => [])]); } catch (x) { toast(x.message); return false; }
    return true;
  }
  // ---------------- licenças
  let lcPoll;
  window.loadLic = async () => { if (await carregar()) { renderLic(); clearTimeout(lcPoll); if (L.licencas.some(l => l.enviando || l.cancelando)) lcPoll = setTimeout(() => { if (!document.getElementById('viewLic').hidden) window.loadLic(); }, 4000); } };
  let LF = { q: '', f: 'todas' };
  const FILTROS = [['todas', 'Todas'], ['vencidas', 'Vencidas'], ['30d', 'Vencem em 30 dias'], ['semcob', 'Sem cobrança'], ['semband', 'Sem pagamento ao Bitrix'], ['semvalor', 'Sem valores'], ['canceladas', 'Canceladas']];
  const okFiltro = (l, f) => ({ todas: l.status !== 'cancelada', vencidas: l.status !== 'cancelada' && l.diasParaVencer !== null && l.diasParaVencer < 0, '30d': l.status !== 'cancelada' && l.diasParaVencer !== null && l.diasParaVencer >= 0 && l.diasParaVencer <= 30,
    semcob: l.status !== 'cancelada' && !l.situacaoLanc.cobranca, semband: l.status !== 'cancelada' && !l.situacaoLanc.bitrix, semvalor: l.status !== 'cancelada' && !(l.valorCliente > 0), canceladas: l.status === 'cancelada' })[f];
  const money0 = v => (v > 0 ? brl(v) : '<span class="mut">—</span>');
  function renderLic() {
    const ativas = L.licencas.filter(l => l.status !== 'cancelada'), venc30 = ativas.filter(l => okFiltro(l, '30d')), vencidas = ativas.filter(l => okFiltro(l, 'vencidas'));
    $('#lcKpis').innerHTML = kpi('Licenças ativas', ativas.length, `${vencidas.length} vencida(s) · ${venc30.length} vencem em 30 dias`) + kpi('Cliente paga (total)', brl(ativas.reduce((s, l) => s + l.valorCliente, 0)), `${ativas.filter(l => !(l.valorCliente > 0)).length} sem valor definido`) + kpi('Manda4 paga ao Bitrix', brl(ativas.reduce((s, l) => s + l.custoBitrix, 0)), '') + kpi('Margem', brl(ativas.reduce((s, l) => s + l.margem, 0)), 'valor − custo − comissões');
    $('#lcFiltros').innerHTML = FILTROS.map(([k, t]) => `<button type="button" class="chipf ${LF.f === k ? 'on' : ''}" data-f="${k}">${t} <span>${L.licencas.filter(l => okFiltro(l, k)).length}</span></button>`).join('');
    const q = LF.q.trim().toLowerCase(), qd = q.replace(/\D/g, '');
    const lista = L.licencas.filter(l => okFiltro(l, LF.f) && (!q || [l.cliente.empresa, l.cliente.urlBitrix, l.cliente.contato, l.cliente.email, l.produto, l.etapa].some(v => String(v || '').toLowerCase().includes(q)) || (qd.length >= 4 && (String(l.cliente.cnpj || '').includes(qd) || String(l.cliente.telefone || '').replace(/\D/g, '').includes(qd)))))
      .sort((a, b) => (a.diasParaVencer ?? 99999) - (b.diasParaVencer ?? 99999));
    $('#lcEmpty').style.display = lista.length ? 'none' : 'block';
    $('#lcEmpty').innerHTML = L.licencas.length ? '<b>Nenhuma licença neste filtro</b>Mude o filtro ou a busca.' : '<b>Nenhuma licença cadastrada</b>Clique em <i>Nova licença</i> ou em <i>Funil do Bitrix24</i> para importar.';
    $('#lcCount').textContent = `${lista.length} de ${L.licencas.length}`;
    $('#lcRows').innerHTML = lista.map(l => {
      const s = l.situacaoLanc, dv = l.diasParaVencer, f = l.financeiro;
      const badge = l.status === 'cancelada' ? pill('Cancelada', 'c-gray') : dv === null ? pill('Sem vencimento', 'c-amber') : dv < 0 ? pill(`Vencida há ${-dv} d`, 'c-red') : dv === 0 ? pill('Vence hoje', 'c-red') : dv <= 30 ? pill(`Vence em ${dv} d`, 'c-amber') : pill(`em ${dv} d`, 'c-gray');
      const proximo = l.status === 'cancelada' ? '' : !s.bitrix && l.custoBitrix > 0 ? ['bitrix', 'Lançar pagamento'] : !s.cobranca && l.valorCliente > 0 && !f ? ['cobranca', 'Gerar cobrança'] : '';
      const menu = `${s.bitrix ? '' : `<button type="button" data-lc="bitrix" data-id="${l.id}">Lançar pagamento ao Bitrix</button>`}${s.cobranca ? '' : `<button type="button" data-lc="cobranca" data-id="${l.id}">Gerar parcelas agora (Asaas)</button><button type="button" data-lc="parcelas" data-id="${l.id}">Lançar parcelas manualmente…</button>`}<button type="button" data-lc="refazer" data-id="${l.id}">Refazer recebimento (nova forma/parcelas)…</button><button type="button" data-lc="asaas" data-id="${l.id}">Emitir parcelas manuais no Asaas</button><button type="button" data-lc="vincular" data-id="${l.id}">${f ? 'Vínculos com o Asaas' : 'Vincular cobranças do Asaas'}</button>${l.comissoes.length && !s.comissoes ? `<button type="button" data-lc="comissoes" data-id="${l.id}">Lançar comissões</button>` : ''}${l.status === 'cancelada' && !(l.cancelamento?.erros?.length) ? '' : `<button type="button" class="dng" data-lc="cancelar" data-id="${l.id}">${l.status === 'cancelada' ? 'Repetir cancelamento' : 'Cancelar licença'}…</button>`}${s.bitrix || s.cobranca || s.comissoes ? '' : `<button type="button" class="dng" data-lc="excluir" data-id="${l.id}">Excluir</button>`}`;
      return `<tr data-rid="${l.id}" title="Clique para abrir e editar" style="${l.status === 'cancelada' ? 'opacity:.6' : ''}">
      <td><b>${esc(l.cliente.empresa)}</b><div class="mini">${esc([l.cliente.cnpj ? fmtDoc(l.cliente.cnpj) : '', l.cliente.urlBitrix].filter(Boolean).join(' · ') || 'sem CNPJ / URL')}</div><div class="mini">${esc([l.cliente.contato, l.cliente.telefone].filter(Boolean).join(' · '))}</div></td>
      <td><b>${l.vencimento ? dbr(l.vencimento) : '—'}</b> ${badge}${l.produtos && l.produtos.length > 1 ? `<div class="prods">${l.produtos.map(p => `<div><span>${esc(p.produto)}</span><b>${p.vencimento ? dbr(p.vencimento) : '—'}</b></div>`).join('')}</div>` : `<div class="mini">${esc(l.produto)}${l.periodo === 'anual' && !/anual/i.test(l.produto) ? ' · anual' : ''}</div>`}${l.dealId ? `<div class="mini"><a href="https://${esc(L.portal)}/crm/deal/details/${l.dealId}/" target="_blank" rel="noopener">Card #${l.dealId}</a>${l.etapa ? ' · ' + esc(l.etapa) : ''}${l.dealRemovido ? ' · <b style="color:#b42318" title="O card não está mais no funil escolhido (foi removido, movido ou importado de outro funil)">card fora do funil</b>' : ''}</div>` : ''}</td>
      <td class="vals"><div class="cli"><span>Cliente paga</span><b>${money0(l.valorCliente)}${l.parcelas > 1 ? ` <small>${l.parcelas}x</small>` : ''}</b></div><div><span>Manda4 paga</span><b>${money0(l.custoBitrix)}</b></div>${l.comissaoTotal > 0 ? `<div><span>Split</span><b>${brl(l.comissaoTotal)}</b></div>` : ''}${l.valorCliente > 0 ? `<div class="mg"><span>Margem</span><b>${brl(l.margem)}</b></div>` : ''}</td>
      <td>${l.enviando ? `<div style="margin-bottom:4px">${pill('Enviando ao Bitrix24…', 'c-amber')}</div>` : ''}${l.cancelando ? `<div style="margin-bottom:4px">${pill('Cancelando parcelas…', 'c-amber')}</div>` : ''}${l.cancelamento?.erros?.length ? `<div class="mini" style="color:#b42318;margin-bottom:4px">Cancelamento com falha: ${esc(l.cancelamento.erros[0]).slice(0, 160)}</div>` : l.cancelamento ? `<div class="mini" style="color:#15803d;margin-bottom:4px">Cancelado: ${l.cancelamento.canceladas} parcela(s)${l.cancelamento.canceladasPagar ? `, ${l.cancelamento.canceladasPagar} a pagar` : ''}</div>` : ''}${l.avisoSync ? `<div style="margin-bottom:4px"><span class="pill c-red" title="${esc(l.avisoSync)}">Falha no envio ao Bitrix24 — passe o mouse</span></div><div class="mini" style="color:#b42318">${esc(l.avisoSync).slice(0, 140)}</div>` : ''}<div class="chk">${pill('Bitrix ' + (s.bitrix ? '✓' : '—'), s.bitrix ? 'c-green' : 'c-gray')}${pill('Cobrança ' + (s.cobranca ? '✓' : '—'), s.cobranca ? 'c-green' : 'c-gray')}${l.comissoes.length ? pill('Comissão ' + (s.comissoes ? '✓' : '—'), s.comissoes ? 'c-green' : 'c-gray') : ''}</div>${f ? `<div class="mini" style="color:#067647">${f.pagas}/${f.qtd} pagas · recebido ${brl(f.recebido)}</div>${f.atrasado ? `<div class="mini" style="color:#b42318">atrasado ${brl(f.atrasado)}</div>` : ''}${f.proxima ? `<div class="mini">próx. ${dbr(f.proxima)}</div>` : ''}` : ''}</td>
      <td class="acao"><div class="acts"><button class="btn sm" data-lc="editar" data-id="${l.id}">Editar</button>${proximo ? `<button class="btn sm pri" data-lc="${proximo[0]}" data-id="${l.id}">${proximo[1]}</button>` : ''}<details class="mnu"><summary class="btn sm" title="Mais ações">⋯</summary><div class="mnuL">${menu}</div></details></div></td></tr>`;
    }).join('');
  }
  $('#lcFiltros').onclick = e => { const b = e.target.closest('[data-f]'); if (b) { LF.f = b.dataset.f; renderLic(); } };
  $('#lcBusca').oninput = e => { LF.q = e.target.value; renderLic(); };
  document.addEventListener('click', e => { document.querySelectorAll('details.mnu[open]').forEach(d => { if (!d.contains(e.target)) d.removeAttribute('open'); }); });
  let lcId = null;
  let LC_DEAL;   // undefined = não mexe no vínculo; número = vincular a este card; '' = desvincular
  const cardAtual = l => { const el = $('#lcCardAtual'); const id = LC_DEAL === undefined ? l?.dealId : LC_DEAL; el.innerHTML = id ? `Vinculada ao card <b>#${id}</b> ${l && l.dealId == id ? '' : '(ao salvar)'} <button type="button" class="btn sm" id="lcCardDes">Desvincular</button>` : 'Nenhum card vinculado.'; const b = $('#lcCardDes'); if (b) b.onclick = () => { LC_DEAL = ''; $('#lcCardRes').innerHTML = ''; cardAtual(lcAtual); }; };
  let lcAtual = null;
  // Cartão: mostra a opção de parcelar no cartão e deixa claro que "Parcelas" = nº de vezes.
  function cartaoUi() {
    const cc = $('#lcForma').value === 'CREDIT_CARD'; $('#lcCcWrap').style.display = cc ? 'flex' : 'none';
    $('#lcParcLbl').textContent = cc ? 'Nº de parcelas no cartão' : 'Parcelas (sobre o total dos produtos)';
  }
  document.addEventListener('change', e => { if (e.target && e.target.id === 'lcForma') { cartaoUi(); if ($('#lcForma').value === 'CREDIT_CARD') $('#lcCc').checked = +$('#lcParc').value > 1 || $('#lcCc').checked; } });
  function abrirLic(l) {
    LC_DEAL = undefined; lcAtual = l; $('#lcCardQ').value = ''; $('#lcCardRes').innerHTML = ''; cardAtual(l);
    lcId = l ? l.id : null; $('#lcTit').textContent = l ? 'Editar licença' : 'Nova licença'; res('lcRes', '');
    TOT_OV = l?.valorManual > 0 ? l.valorManual : null; $('#lcPreco').textContent = ''; $('#lcProds').innerHTML = ''; (l?.produtos?.length ? l.produtos : [{ planoId: '', periodo: 'mensal', produto: '', vencimento: '', valor: '', custo: '' }]).forEach(p => prodRow(p)); totais();
    setCli('lc', l?.cliente); $('#lcPagoEm').value = l?.pagoBitrixEm || ''; $('#lcAuto').checked = l ? l.autoCobranca !== false : true;
    $('#lcParc').value = l?.parcelas || 1; $('#lcPV').value = l?.primeiroVenc || ''; $('#lcForma').value = l?.forma || 'UNDEFINED'; $('#lcCc').checked = !!l?.cartaoParcelado; cartaoUi(); $('#lcObs').value = l?.obs || '';
    setCom('lcCom', l?.comissoes); totais(); $('#dLic').showModal();
  }
  async function buscarCardsUi() {
    const out = $('#lcCardRes'); out.textContent = 'Buscando…';
    try { const r = await api('GET', '/api/lic/cards?q=' + encodeURIComponent($('#lcCardQ').value.trim()));
      out.innerHTML = r.length ? r.map(c => `<div style="display:flex;gap:8px;align-items:center;padding:3px 0;border-bottom:1px solid var(--line,#eee)"><span style="flex:1"><b>#${c.id}</b> ${esc(c.titulo)}${c.empresa ? ' · ' + esc(c.empresa) : ''}${c.vencimento ? ' · ' + dbr(c.vencimento) : ''}${c.vinculadaA && c.vinculadaA !== lcId ? ` <span class="mut">(já vinculado: ${esc(c.vinculadaEmpresa)})</span>` : ''}</span>${c.vinculadaA && c.vinculadaA !== lcId ? '' : `<button type="button" class="btn sm" data-card="${c.id}">Vincular</button>`}</div>`).join('') : 'Nenhum card encontrado neste funil.';
    } catch (x) { out.textContent = x.message; }
  }
  $('#lcCardBuscar').onclick = buscarCardsUi; $('#lcCardQ').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); buscarCardsUi(); } };
  $('#lcCardRes').onclick = e => { const b = e.target.closest('[data-card]'); if (!b) return; LC_DEAL = +b.dataset.card; $('#lcCardRes').innerHTML = ''; cardAtual(lcAtual); };
  $('#lcLimpa').onclick = async () => {
    if (!await ask('Remover TODAS as licenças do app? Os cards do Bitrix24 não são alterados. Licenças com lançamentos financeiros ficam.')) return;
    try { const r = await api('POST', '/api/lic/licencas/limpar-todas', { confirmar: true }); toast(`${r.removidas} licença(s) removida(s)` + (r.mantidasComLancamento ? ` · ${r.mantidasComLancamento} mantida(s) por terem lançamentos` : '')); window.loadLic(); } catch (x) { toast(x.message); }
  };
  $('#lcNova').onclick = async () => { if (!PARC.length) await carregar(); abrirLic(null); };
  $('#lcRef').onclick = window.loadLic; $('#lcCancel').onclick = () => $('#dLic').close();
  $('#lcOk').onclick = async e => {
    e.preventDefault(); const btn = e.currentTarget; const b = { background: true, cliente: getCli('lc'), produtos: getProds(), autoCobranca: $('#lcAuto').checked, cartaoParcelado: $('#lcCc').checked, valorClienteManual: TOT_OV, pagoBitrixEm: val('lcPagoEm'), parcelas: val('lcParc'), primeiroVenc: val('lcPV'), forma: val('lcForma'), obs: val('lcObs'), comissoes: getCom('lcCom'), ...(LC_DEAL !== undefined ? { dealId: LC_DEAL } : {}) };
    busy(btn, true, 'Salvando…'); res('lcRes', 'Salvando…', true);
    try { const r = await api(lcId ? 'PUT' : 'POST', '/api/lic/licencas' + (lcId ? '/' + lcId : ''), b); $('#dLic').close(); toast(r.enviando ? 'Licença salva. Enviando ao Bitrix24 (empresa, contato, card) e gerando as cobranças em segundo plano…' : r.avisoSync ? 'Licença salva, mas o card não foi atualizado: ' + r.avisoSync : 'Licença salva'); window.loadLic(); } catch (x) { err('lcRes')(x); toast(x.message); } finally { busy(btn, false); }
  };
  document.addEventListener('click', e => { const b = e.target.closest('[data-addcom]'); if (b) comRow(b.dataset.addcom); });
  const dPar = document.createElement('dialog'); dPar.id = 'dPar'; dPar.className = 'big';
  dPar.innerHTML = `<form method="dialog"><h2>Lançar parcelas a receber</h2><p class="dlg-sub" id="paSub"></p><div class="dlg-scroll"><div id="paRows"></div>
    <button type="button" class="btn sm" id="paAdd" style="margin-top:6px">+ Parcela</button> <button type="button" class="btn sm" id="paIgual" title="Divide o total em parcelas mensais iguais">Dividir igualmente</button>
    <div class="lctot" id="paTot"></div>
    <label style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" id="paManual" style="width:auto;flex:none"> Sem cobrança no Asaas (só controle; o recebimento é baixado à mão)</label>
    <div class="mini">Com o Asaas ligado, cada parcela vira uma cobrança emitida e o status volta sozinho. Cobranças que já existem no Asaas: use <i>Vincular cobranças do Asaas</i>.</div><div class="res" id="paRes"></div></div>
    <div class="foot"><button type="button" class="btn" id="paCancel">Cancelar</button><button type="button" class="btn pri" id="paOk">Lançar parcelas</button></div></form>`;
  document.body.appendChild(dPar);
  let paLic = null;
  const paRow = (v = '', d = '') => { const r = document.createElement('div'); r.className = 'lcrow'; r.style.gridTemplateColumns = '1fr 1fr auto'; r.innerHTML = `<input class="paD" type="date" value="${esc(d)}"><input class="paV" type="number" step="0.01" min="0" value="${v}" placeholder="Valor (R$)"><button type="button" class="btn sm dng">×</button>`; r.querySelector('button').onclick = () => { r.remove(); paTot(); }; r.querySelector('.paV').oninput = paTot; $('#paRows').appendChild(r); };
  const paLer = () => [...document.querySelectorAll('#paRows .lcrow')].map(r => ({ venc: r.querySelector('.paD').value, valor: r.querySelector('.paV').value }));
  const paTot = () => { const t = paLer().reduce((s, x) => s + num(x.valor), 0), dif = Math.round((t - paLic.valorCliente) * 100) / 100; $('#paTot').innerHTML = `<div><span>Total das parcelas</span><div class="big">${brl(t)}</div></div><div><span>Valor da licença (cliente paga)</span><div><b>${brl(paLic.valorCliente)}</b></div></div>${dif ? `<div><span>Diferença</span><div><b style="color:#b42318">${brl(dif)}</b></div></div>` : ''}`; };
  function paIgual() { const n = Math.max(1, num($('#paRows').children.length) || paLic.parcelas || 1), tot = Math.round(paLic.valorCliente * 100), base = Math.floor(tot / n), sobra = tot - base * n, ini = paLer()[0]?.venc || paLic.primeiroVenc || paLic.vencimento || ''; $('#paRows').innerHTML = ''; for (let i = 0; i < n; i++) { let dt = ini; if (ini) { const x = new Date(ini + 'T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() + i); dt = x.toISOString().slice(0, 10); } paRow(((base + (i === 0 ? sobra : 0)) / 100).toFixed(2), dt); } paTot(); }
  function abrirParcelas(l) {
    paLic = l; $('#paSub').textContent = `${l.cliente.empresa} — ${l.produto}. Combine com o cliente o valor e a data de cada parcela.`; $('#paRows').innerHTML = ''; res('paRes', ''); $('#paManual').checked = false;
    for (let i = 0; i < (l.parcelas || 1); i++) paRow('', ''); paIgual(); dPar.showModal();
  }
  $('#paAdd').onclick = () => { paRow('', ''); paTot(); }; $('#paIgual').onclick = paIgual; $('#paCancel').onclick = () => dPar.close();
  $('#paOk').onclick = async e => {
    const b = e.currentTarget; busy(b, true, 'Lançando…');
    try { const r = await api('POST', `/api/lic/licencas/${paLic.id}/parcelas`, { parcelas: paLer(), semAsaas: $('#paManual').checked }); dPar.close(); toast(`${r.ids.length} parcela(s) lançada(s) em Contas a receber` + (r.diferenca ? ` — atenção: total difere da licença em ${brl(r.diferenca)}` : '')); window.loadLic(); }
    catch (x) { res('paRes', x.message, false); } finally { busy(b, false); }
  };
  $('#lcRows').onclick = async e => {
    let b = e.target.closest('[data-lc]');
    if (!b) { if (e.target.closest('a,summary,details,button,input,select,label')) return; const tr = e.target.closest('tr[data-rid]'); if (!tr) return; b = { dataset: { id: tr.dataset.rid, lc: 'editar' } }; } const id = b.dataset.id, a = b.dataset.lc, l = L.licencas.find(x => x.id === id);
    try {
      if (a === 'editar') return abrirLic(l);
      if (a === 'vincular') return abrirVinc(l);
      if (a === 'excluir') { if (!await ask('Excluir esta licença?')) return; await api('DELETE', '/api/lic/licencas/' + id); toast('Licença excluída'); }
      if (a === 'bitrix') { const pg = l.pagoBitrixEm ? ` (já pago em ${dbr(l.pagoBitrixEm)})` : ' — sem data de pagamento: fica como conta a pagar em aberto'; if (!await ask(`Lançar ${brl(l.custoBitrix)} no Contas a pagar para o Bitrix24${pg}?`)) return; const r = await api('POST', `/api/lic/licencas/${id}/bitrix`, {}); toast(r.pago ? 'Pagamento ao Bitrix lançado e baixado' : 'Conta a pagar criada'); }
      if (a === 'cobranca') { if (!await ask(`Gerar ${l.parcelas} parcela(s) a receber de ${brl(l.valorCliente)} para ${l.cliente.empresa}? O Asaas emite a cobrança na próxima sincronização.`)) return; const r = await api('POST', `/api/lic/licencas/${id}/cobranca`, {}); toast(`${r.ids.length} parcela(s) criada(s) em Contas a receber`); }
      if (a === 'refazer') { if (!await ask(`Refazer o recebimento de ${l.cliente.empresa}? As parcelas em aberto (e as cobranças delas no Asaas) são canceladas e geradas de novo com a forma e o nº de parcelas atuais da licença (${l.parcelas}x, ${({ PIX: 'Pix', BOLETO: 'Boleto', CREDIT_CARD: l.cartaoParcelado ? 'Cartão parcelado' : 'Cartão', UNDEFINED: 'Cliente escolhe' })[l.forma] || l.forma}).`, 'Refazer')) return; toast('Refazendo o recebimento…'); const r = await api('POST', `/api/lic/licencas/${id}/refazer`); toast(`${r.canceladas} parcela(s) cancelada(s) e ${r.ids.length} gerada(s) de novo`); }
      if (a === 'asaas') { if (!await ask('Emitir no Asaas as parcelas desta licença que estão como manuais (sem cobrança)? O cliente passa a receber as cobranças.', 'Emitir')) return; const r = await api('POST', `/api/lic/licencas/${id}/emitir-asaas`); toast(`${r.parcelas} parcela(s) enviadas ao Asaas — a emissão leva alguns segundos`); }
      if (a === 'parcelas') return abrirParcelas(l);
      if (a === 'cancelar') {
        const p = await api('POST', `/api/lic/licencas/${id}/cancelar`, { dryRun: true });
        const linhas = [`Cancelar a licença de ${l.cliente.empresa}?`, ''];
        linhas.push(p.parcelasACancelar ? `• ${p.parcelasACancelar} parcela(s) a receber em aberto serão canceladas${p.comAsaas ? ` (${p.comAsaas} também no Asaas, o cliente deixa de ser cobrado)` : ''}` : '• Nenhuma parcela a receber em aberto');
        if (p.parcelasPagas) linhas.push(`• ${p.parcelasPagas} parcela(s) já paga(s) ficam como estão`);
        linhas.push(p.pagarACancelar ? `• ${p.pagarACancelar} título(s) a pagar em aberto (Bitrix24 / split) serão cancelados` : '• Nenhum título a pagar em aberto');
        if (p.pagarPagos) linhas.push(`• ${p.pagarPagos} título(s) a pagar já pago(s) ficam como estão`);
        if (p.card) linhas.push(`• O card #${p.card} vai para a etapa de perdido do funil`);
        linhas.push('', 'Isso não pode ser desfeito pelo app.');
        if (!await ask(linhas.join('\n'), 'Cancelar licença')) return;
        const r = await api('POST', `/api/lic/licencas/${id}/cancelar`, { dryRun: false });
        toast('Licença marcada como cancelada. Cancelando as parcelas (e no Asaas) em segundo plano — acompanhe na coluna Situação.');
        return window.loadLic();
      }
      if (a === 'comissoes') { if (!await ask(`Lançar ${l.comissoes.length} comissão(ões) no Contas a pagar (${brl(l.comissaoTotal)})?`)) return; await api('POST', `/api/lic/licencas/${id}/comissoes`, {}); toast('Comissões lançadas'); }
      window.loadLic();
    } catch (x) { toast(x.message); }
  };

      // ---------------- planos do Bitrix24 e regra de valores
  const planoOpts = sel => '<option value="">— sem plano do catálogo (valores manuais) —</option>' + [...new Set((L.catalogo?.planos || []).map(p => p.familia))].map(f => `<optgroup label="${esc(f)}">${L.catalogo.planos.filter(p => p.familia === f).map(p => `<option value="${esc(p.id)}" ${p.id === sel ? 'selected' : ''}>${esc(p.nome)} (${p.usuarios} usuários) — ${brl(p.mensal)}/mês</option>`).join('')}</optgroup>`).join('');
  const mesclaTot = () => {
    const rs = [...document.querySelectorAll('#lcProds .prow')], v = rs.reduce((t, r) => t + num(r.querySelector('.pV').value), 0), c = rs.reduce((t, r) => t + num(r.querySelector('.pC').value), 0);
    return { v, c };
  };
  let TOT_OV = null;   // total combinado com o cliente (substitui a soma dos produtos)
  function totais() {
    const { v: soma, c } = mesclaTot(), v = TOT_OV != null ? TOT_OV : soma, com = getCom('lcCom').reduce((t, x) => t + (x.tipo === 'pct' ? (x.base === 'margem' ? Math.max(0, v - c) : v) * num(x.valor) / 100 : num(x.valor)), 0);
    if (!$('#lcTotCli')) {
      $('#lcTot').innerHTML = `<div><span>CLIENTE PAGA (total) — pode editar</span><input id="lcTotCli" class="big" type="number" step="0.01" min="0" style="width:100%;max-width:210px;font-weight:700"><div class="mini" id="lcTotHint"></div></div><div><span>Manda4 paga ao Bitrix24</span><div><b id="lcTotC"></b></div></div><div><span>Split (Contas a pagar)</span><div><b id="lcTotCom"></b></div></div><div><span>Margem</span><div><b id="lcTotM"></b></div></div>`;
      $('#lcTotCli').oninput = e => { const x = e.target.value === '' ? null : num(e.target.value); TOT_OV = x == null || Math.abs(x - mesclaTot().v) < 0.005 ? null : x; totais(); };
    }
    if (document.activeElement !== $('#lcTotCli')) $('#lcTotCli').value = v ? String(Math.round(v * 100) / 100) : '';
    $('#lcTotHint').innerHTML = TOT_OV != null ? `Soma dos produtos: ${brl(soma)} · <a href="#" id="lcTotAuto">usar a soma</a>` : '';
    if (TOT_OV != null) $('#lcTotAuto').onclick = e => { e.preventDefault(); TOT_OV = null; $('#lcTotCli').value = ''; totais(); };
    $('#lcTotC').textContent = brl(c); $('#lcTotCom').textContent = brl(com); $('#lcTotM').textContent = brl(v - c - com);
  }
  let BX_TIMER;
  function prodRow(p = {}) {
    const d = document.createElement('div'); d.className = 'prow'; d.dataset.bp = p.bitrixProductId || ''; d.dataset.id = p.id || '';
    d.innerHTML = `<button type="button" class="btn sm dng px" title="Remover produto">×</button>
      <div style="grid-column:1/3;padding-right:34px"><label>Plano do Bitrix24 (catálogo)</label><select class="pP">${planoOpts(p.planoId)}</select></div>
      <div><label>Produto / descrição</label><input class="pN" maxlength="100" value="${esc(p.produto || '')}" placeholder="Bitrix24 Professional — anual"></div>
      <div><label>Vencimento da licença deste produto</label><input class="pD" type="date" value="${esc(p.vencimento || '')}"></div>
      <div><label class="vcli-l">Cliente paga (R$) — valor deste produto</label><input class="pV vcli" type="number" step="0.01" min="0" value="${p.valor ?? ''}"></div>
      <div><label>Manda4 paga ao Bitrix24 (R$)</label><input class="pC" type="number" step="0.01" min="0" value="${p.custo ?? ''}"></div>
      <div><label>Cobrança no Bitrix</label><select class="pR"><option value="mensal" ${p.periodo !== 'anual' ? 'selected' : ''}>Mensal</option><option value="anual" ${p.periodo === 'anual' ? 'selected' : ''}>Anual (12 meses)</option></select></div>
      <div><label>Produto do cadastro do Bitrix24 <span class="pBt mini"></span></label><input class="pB" list="bxProdList" placeholder="buscar pelo nome…" autocomplete="off"></div>`;
    const bt = () => { d.querySelector('.pBt').textContent = d.dataset.bp ? `(vinculado #${d.dataset.bp})` : '(sem vínculo)'; }; bt();
    d.querySelector('.px').onclick = () => { d.remove(); totais(); };
    d.querySelectorAll('.pV,.pC').forEach(i => i.oninput = totais);
    d.querySelector('.pB').oninput = e => {
      const alvo = (window.__bxProd || []).find(x => x.nome === e.target.value); if (alvo) { d.dataset.bp = alvo.id; bt(); return; }
      clearTimeout(BX_TIMER); const q = e.target.value.trim(); if (q.length < 2) return;
      BX_TIMER = setTimeout(async () => { try { window.__bxProd = await api('GET', '/api/lic/produtos?q=' + encodeURIComponent(q)); $('#bxProdList').innerHTML = window.__bxProd.map(x => `<option value="${esc(x.nome)}">${brl(x.preco)}</option>`).join(''); } catch { /* sem catálogo de produtos */ } }, 350);
    };
    const aplicar = async () => {
      const planoId = d.querySelector('.pP').value; if (!planoId) return;
      try {
        const r = await api('POST', '/api/lic/preco', { planoId, periodo: d.querySelector('.pR').value });
        d.querySelector('.pN').value = r.produto; d.querySelector('.pC').value = r.custo; d.querySelector('.pV').value = r.valor;
        const bp = L.catalogo?.bitrixProdutos?.[`${planoId}:${r.periodo}`]; d.dataset.bp = bp || ''; bt(); totais();
        $('#lcPreco').innerHTML = `Tabela do Bitrix (${r.meses} ${r.meses > 1 ? 'meses' : 'mês'}): <b>${brl(r.tabela)}</b> · Manda4 paga <b>${brl(r.custo)}</b> · cliente paga <b>${brl(r.valor)}</b> — pela regra em <i>Planos e regras</i>; pode ajustar à mão.${bp ? '' : ' <span class="mut">(plano ainda não cadastrado como produto no Bitrix24 — use Planos e regras)</span>'}`;
      } catch (x) { res('lcRes', x.message, false); }
    };
    d.querySelector('.pP').onchange = aplicar; d.querySelector('.pR').onchange = aplicar;
    $('#lcProds').appendChild(d);
  }
  function getProds() {
    return [...document.querySelectorAll('#lcProds .prow')].map(r => ({ id: r.dataset.id || undefined, planoId: r.querySelector('.pP').value, periodo: r.querySelector('.pR').value, produto: r.querySelector('.pN').value, vencimento: r.querySelector('.pD').value, valor: r.querySelector('.pV').value, custo: r.querySelector('.pC').value, bitrixProductId: r.dataset.bp || undefined }));
  }
  $('#lcAddProd').onclick = () => { prodRow({ planoId: '', periodo: 'mensal' }); totais(); };
  document.body.insertAdjacentHTML('beforeend', '<datalist id="bxProdList"></datalist>');
  const dCat = document.createElement('dialog'); dCat.className = 'big'; dCat.id = 'dCat';
  dCat.innerHTML = `<form method="dialog"><h2>Planos do Bitrix24 e regra de valores</h2><p class="dlg-sub" id="ctFonte"></p><div class="dlg-scroll">
    <div class="lcgrp"><b>Regra de separação dos valores</b><div class="r2"><div><label>Desconto de parceiro (%) — Manda4 paga tabela − desconto</label><input id="ctDesc" type="number" step="0.01" min="0" max="99"></div><div><label>Margem sobre a tabela (%) — cliente paga tabela + margem</label><input id="ctMk" type="number" step="0.01" min="0" max="1000"></div></div>
    <div class="mini">Vale ao escolher um plano na licença: o <b>custo</b> vai para o Contas a pagar (Bitrix24) e o <b>valor do cliente</b> para o Contas a receber (Asaas). Pode ser ajustado em cada licença.</div></div>
    <table><thead><tr><th>Linha</th><th>Plano</th><th class="num">Usuários</th><th class="num">Mensal (R$)</th><th class="num">Anual — por mês (R$)</th><th></th></tr></thead><tbody id="ctRows"></tbody></table>
    <button type="button" class="btn sm" id="ctAdd" style="margin-top:6px">+ Adicionar plano</button><div class="res" id="ctRes"></div></div>
    <div class="foot"><button type="button" class="btn" id="ctClose">Fechar</button><button type="button" class="btn" id="ctBitrix" title="Cria/atualiza cada plano (mensal e anual) como produto do catálogo do Bitrix24, com o valor que o cliente paga">Cadastrar planos como produtos no Bitrix24</button><button type="button" class="btn pri" id="ctOk">Salvar</button></div></form>`;
  document.body.appendChild(dCat);
  const ctRow = p => { const tr = document.createElement('tr'); tr.dataset.id = p.id || '';
    tr.innerHTML = `<td><input class="ctF" value="${esc(p.familia || '')}" style="width:90px"></td><td><input class="ctN" value="${esc(p.nome || '')}" style="width:170px"></td><td class="num"><input class="ctU" type="number" value="${p.usuarios ?? ''}" style="width:70px"></td><td class="num"><input class="ctM" type="number" step="0.01" value="${p.mensal ?? ''}" style="width:90px"></td><td class="num"><input class="ctA" type="number" step="0.01" value="${p.anualMes ?? ''}" style="width:90px"></td><td><button type="button" class="btn sm dng">×</button></td>`;
    tr.querySelector('button').onclick = () => tr.remove(); $('#ctRows').appendChild(tr); };
  $('#lcCat').onclick = async () => { if (!L.catalogo) await carregar(); const c = L.catalogo; $('#ctDesc').value = c.regras.descontoParceiroPct; $('#ctMk').value = c.regras.markupPct;
    $('#ctFonte').innerHTML = `Preços de nuvem em R$ por empresa/mês, conforme <a href="${esc(c.fonte)}" target="_blank" rel="noopener">${esc(c.fonte)}</a> em ${dbr(c.atualizadoEm)}. O site muda os preços sem aviso: confira e ajuste aqui.`;
    $('#ctRows').innerHTML = ''; c.planos.forEach(ctRow); res('ctRes', ''); dCat.showModal(); };
  $('#ctAdd').onclick = () => ctRow({ familia: 'Outros' }); $('#ctClose').onclick = () => dCat.close();
  $('#ctBitrix').onclick = async e => {
    const btn = e.currentTarget; busy(btn, true, 'Verificando…');
    try {
      const pv = await api('POST', '/api/lic/catalogo/bitrix', { dryRun: true });
      if (pv.erros.length) { res('ctRes', 'Não foi possível acessar o catálogo de produtos do Bitrix24: ' + pv.erros[0], false); return; }
      if (!pv.criados && !pv.atualizados) { res('ctRes', `Os ${pv.total} produtos (planos mensais e anuais) já estão no Bitrix24 com o valor certo.`, true); toast('Nada a fazer: catálogo do Bitrix24 já está igual'); return; }
      if (!await ask(`Cadastrar no catálogo de produtos do Bitrix24?\n\n• ${pv.criados} produto(s) novo(s)\n• ${pv.atualizados} com preço/nome a atualizar\n• ${pv.iguais} já iguais\n\nO preço de cada produto é o valor que o cliente paga (tabela do site + margem da regra).`)) return;
      busy(btn, true, 'Cadastrando…'); res('ctRes', 'Cadastrando produtos no Bitrix24…', true);
      const r = await api('POST', '/api/lic/catalogo/bitrix', { dryRun: false });
      await carregar(); res('ctRes', `Pronto: ${r.criados} criado(s), ${r.atualizados} atualizado(s), ${r.iguais} já iguais.${r.erros.length ? ' Erros: ' + r.erros.join('; ') : ''}`, !r.erros.length); toast(`Produtos no Bitrix24: ${r.criados} criados, ${r.atualizados} atualizados`);
    } catch (x) { res('ctRes', x.message, false); toast(x.message); } finally { busy(btn, false); }
  };
  $('#ctOk').onclick = async e => { e.preventDefault();
    const planos = [...$('#ctRows').children].map(r => ({ id: r.dataset.id, familia: r.querySelector('.ctF').value, nome: r.querySelector('.ctN').value, usuarios: r.querySelector('.ctU').value, mensal: r.querySelector('.ctM').value, anualMes: r.querySelector('.ctA').value }));
    try { await api('PUT', '/api/lic/catalogo', { regras: { descontoParceiroPct: val('ctDesc'), markupPct: val('ctMk') }, planos }); res('ctRes', 'Salvo.', true); await carregar(); } catch (x) { err('ctRes')(x); } };

  // ---------------- vincular cobranças que já estão no Asaas
  const dVin = document.createElement('dialog'); dVin.className = 'big'; dVin.id = 'dVin';
  dVin.innerHTML = `<form method="dialog"><h2 id="vnTit">Vincular cobranças do Asaas</h2><p class="dlg-sub">Mescle a licença com o que já existe no Asaas: <b>Buscar no Asaas</b> traz só as cobranças do CNPJ deste cliente; marque as que valem e vincule. Elas passam a ser as parcelas desta licença (status, pagos e atrasos vêm do Asaas). Parcelas que o app gerou e ainda não foram emitidas/pagas são substituídas por estas, sem duplicar.</p>
    <div style="display:flex;gap:8px"><input id="vnQ" placeholder="Buscar por cliente, CNPJ, descrição ou ID do Asaas" style="flex:1"><button type="button" class="btn" id="vnBuscar">Buscar</button><button type="button" class="btn" id="vnImp" title="Busca no Asaas as cobranças do CNPJ/CPF desta licença (só deste cliente) e traz para a lista">Buscar no Asaas (este cliente)</button></div>
    <div class="dlg-scroll" style="margin-top:10px"><table><thead><tr><th></th><th>Cliente / cobrança</th><th class="num">Total</th><th>Pagas</th><th>Próx. venc.</th><th>Situação</th></tr></thead><tbody id="vnRows"></tbody></table><div class="res" id="vnRes"></div></div>
    <div class="foot"><button type="button" class="btn" id="vnClose">Fechar</button><button type="button" class="btn dng" id="vnDes">Desvincular todas</button><button type="button" class="btn pri" id="vnOk">Vincular selecionadas</button></div></form>`;
  document.body.appendChild(dVin);
  let vnLic = null, vnGrupos = [];
  async function buscarVinc() {
    try { const r = await api('GET', '/api/lic/cobrancas?q=' + encodeURIComponent(val('vnQ'))); vnGrupos = r.grupos;
      const meus = new Set((vnLic.lanc.cobranca || []).map(Number));
      $('#vnRows').innerHTML = vnGrupos.map((g, i) => { const meu = g.ids.every(x => meus.has(x)), outro = g.donoId && g.donoId !== vnLic.id;
        return `<tr><td><input type="checkbox" data-g="${i}" ${meu || outro ? 'disabled' : ''} ${meu ? 'checked' : ''}></td><td><b>${esc(g.cliente || '—')}</b><div class="mini">${esc(g.titulo)} · ${g.ids.length} parcela(s)${g.doc ? ' · ' + esc(fmtDoc(g.doc)) : ''}</div></td><td class="num">${brl(g.total)}</td><td>${g.pagas}/${g.ids.length}</td><td>${g.proxima ? dbr(g.proxima) : '—'}</td><td>${meu ? '<span class="pill c-green">Vinculada</span>' : outro ? `<span class="pill c-amber">Licença de ${esc(g.donoNome)}</span>` : '<span class="pill c-gray">Livre</span>'}</td></tr>`; }).join('') || '<tr><td colspan="6" class="mut">Nenhuma cobrança encontrada. Tente outro termo ou clique em <b>Importar do Asaas</b>.</td></tr>';
    } catch (x) { err('vnRes')(x); }
  }
  function abrirVinc(l) { vnLic = l; $('#vnTit').textContent = `Vincular cobranças — ${l.cliente.empresa}`; $('#vnQ').value = l.cliente.cnpj || l.cliente.empresa; res('vnRes', ''); $('#vnRows').innerHTML = ''; $('#vnDes').style.display = l.financeiro ? '' : 'none'; dVin.showModal(); buscarVinc(); }
  $('#vnBuscar').onclick = buscarVinc; $('#vnQ').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); buscarVinc(); } };
  $('#vnClose').onclick = () => dVin.close();
  $('#vnImp').onclick = async () => { try { res('vnRes', 'Buscando no Asaas as cobranças deste cliente…', true); const r = await api('POST', `/api/lic/licencas/${vnLic.id}/importar-asaas`, {}); res('vnRes', r.clientes ? `Asaas: ${r.analisadas} cobrança(s) deste cliente, ${r.novos} nova(s) trazida(s).` : 'Nenhum cliente com este CNPJ/CPF no Asaas.', !!r.clientes); $('#vnQ').value = vnLic.cliente.cnpj || ''; buscarVinc(); } catch (x) { err('vnRes')(x); } };
  $('#vnOk').onclick = async () => { const ids = [...document.querySelectorAll('#vnRows [data-g]:checked:not(:disabled)')].flatMap(c => vnGrupos[+c.dataset.g].ids);
    if (!ids.length) return res('vnRes', 'Marque ao menos uma cobrança livre.', false);
    try { const r = await api('POST', `/api/lic/licencas/${vnLic.id}/vincular`, { ids }); toast(`${ids.length} cobrança(s) vinculada(s)` + (r.substituidas ? ` · ${r.substituidas} parcela(s) gerada(s) substituída(s)` : '')); dVin.close(); window.loadLic(); } catch (x) { err('vnRes')(x); } };
  $('#vnDes').onclick = async () => { if (!await ask('Desvincular todas as cobranças desta licença? As cobranças continuam no Contas a receber.')) return;
    try { await api('POST', `/api/lic/licencas/${vnLic.id}/desvincular`, { ids: vnLic.lanc.cobranca }); toast('Cobranças desvinculadas'); dVin.close(); window.loadLic(); } catch (x) { err('vnRes')(x); } };

  // ---------------- sincronização com o funil

  const etapasHtml = (lista, sel) => lista.map(e => `<label class="${e.tipo === 'perdido' ? 'pf' : e.tipo === 'ganho' ? 'gn' : ''}"><input type="checkbox" value="${esc(e.id)}" ${sel.includes(e.id) ? 'checked' : ''}> ${esc(e.nome)}${e.tipo === 'perdido' ? ' (perdido)' : e.tipo === 'ganho' ? ' (ganho)' : ''}</label>`).join('') || '<span class="mini">Sem etapas (funil sem acesso).</span>';
  const etapasSel = id => [...document.querySelectorAll(`#${id} input:checked`)].map(i => i.value);
  const etapasBtns = (pre, id) => { $('#' + pre + 'EtTodas').onclick = () => document.querySelectorAll(`#${id} input`).forEach(i => { i.checked = true; }); $('#' + pre + 'EtNenhuma').onclick = () => document.querySelectorAll(`#${id} input`).forEach(i => { i.checked = false; }); };
  etapasBtns('sy', 'syEtapas'); etapasBtns('sa', 'saEtapas');
  // ao trocar de funil, recarrega a lista de etapas desse funil
  async function trocarFunil(selId, listaId, pre, url) { const cat = val(selId); try { const r = await api('GET', url + '?funil=' + encodeURIComponent(cat)); $('#' + listaId).innerHTML = etapasHtml(r.etapasFunil || [], cat === r.config.categoria ? r.config.etapas || [] : []); } catch (x) { toast(x.message); } }
  let SY = null;
  const compat = (tipo, a) => ({ text: ['string', 'enumeration', 'url', 'char', 'crm_status'], money: ['money', 'double', 'integer'], date: ['date', 'datetime'], int: ['integer', 'double'] }[a] || []).includes(tipo);
  function renderSync() {
    $('#syFunil').innerHTML = SY.funis.map(f => `<option value="${esc(f.id)}" ${f.id === SY.config.categoria ? 'selected' : ''}>${esc(f.nome)}</option>`).join('');
    $('#syMap').innerHTML = Object.keys(SY.atributos).map(a => `<div class="r2" style="margin-top:6px"><div><label style="margin:0">${esc(SY.rotulos[a])}</label></div><div><select data-sy="${a}"><option value="">— não sincronizar —</option>${SY.campos.filter(f => compat(f.tipo, SY.atributos[a]) || f.name === SY.config.map[a]).map(f => `<option value="${esc(f.name)}" ${f.name === SY.config.map[a] ? 'selected' : ''}>${esc(f.label)}${f.somenteLeitura ? ' (só leitura)' : ''}</option>`).join('')}</select></div></div>`).join('');
    $('#syEtapas').innerHTML = etapasHtml(SY.etapasFunil || [], SY.config.etapas || []); $('#syFunil').onchange = () => trocarFunil('syFunil', 'syEtapas', 'sy', '/api/lic/sync');
    $('#syAtivo').checked = SY.config.ativo; $('#syImp').checked = !!SY.config.importar; $('#syPerd').checked = SY.config.incluirPerdidos; $('#syVenc').checked = SY.config.soComVencimento;
    const u = SY.ultimo; $('#syUlt').textContent = u ? `Última sincronização ${new Date(u.em).toLocaleString('pt-BR')}: ${u.cards} card(s) no funil · ${u.importadas} importada(s)${u.ignorados ? ' · ' + u.ignorados + ' ignorado(s) sem vencimento' : ''}${u.foraDasEtapas ? ' · ' + u.foraDasEtapas + ' fora das etapas escolhidas' : ''}${u.limpas ? ' · ' + u.limpas + ' removida(s) por estarem fora do funil' : ''} · ${u.doApp} atualizada(s) pelo card · ${u.doCard} enviada(s) ao card${u.erros?.length ? ' · ' + u.erros.length + ' erro(s): ' + u.erros[0] : ''}` : 'Ainda não sincronizado.';
  }
  $('#lcSync').onclick = async () => { try { SY = await api('GET', '/api/lic/sync'); if (SY.aviso) return toast(SY.aviso + ' Abra Configurações e informe o webhook.'); renderSync(); res('syRes', ''); $('#dSync').showModal(); } catch (x) { toast(x.message); } };
  $('#syClose').onclick = () => $('#dSync').close();
  $('#syLimpar').onclick = async () => {
    const b = $('#syLimpar'); busy(b, true, 'Verificando…');
    try {
      const p = await api('POST', '/api/lic/sync/limpar', { dryRun: true });
      if (!p.orfas) return toast('Nenhuma licença fora do funil. Tudo certo.');
      const msg = `${p.orfas} licença(s) estão ligadas a cards que não estão no funil escolhido.\n\n• ${p.removiveis} serão removidas (sem nenhum lançamento financeiro).\n• ${p.comLancamentos} serão mantidas, porque já têm lançamentos ou cobranças vinculadas.\n\nOs cards no Bitrix24 não são alterados. Remover agora?`;
      if (!p.removiveis) return toast(`${p.orfas} licença(s) fora do funil, mas todas já têm lançamentos — mantidas.`);
      if (!await ask(msg)) return;
      const r = await api('POST', '/api/lic/sync/limpar', { dryRun: false }); toast(`${r.removidas} licença(s) removida(s).`); window.loadLic();
    } catch (x) { toast(x.message); } finally { busy(b, false); }
  };
  $('#syOk').onclick = async e => {
    e.preventDefault(); const map = {}; document.querySelectorAll('[data-sy]').forEach(s => { map[s.dataset.sy] = s.value; });
    const fn = SY.funis.find(f => f.id === val('syFunil'))?.nome || '';
    if (/app/i.test(fn) && !await ask(`O funil escolhido (“${fn}”) parece ser o de apps, não o de licenças do Bitrix24. Importar mesmo assim como licenças?`)) return;
    busy($('#syOk'), true, 'Sincronizando…'); try { res('syRes', 'Sincronizando…', true); SY = await api('PUT', '/api/lic/sync', { categoria: val('syFunil'), ativo: $('#syAtivo').checked, importar: $('#syImp').checked, incluirPerdidos: $('#syPerd').checked, soComVencimento: $('#syVenc').checked, etapas: etapasSel('syEtapas'), map }); const r = await api('POST', '/api/lic/sync/rodar', {});
      SY = await api('GET', '/api/lic/sync'); renderSync(); res('syRes', `Pronto: ${r.importadas} importada(s), ${r.doApp} atualizada(s) pelo card, ${r.doCard} enviada(s) ao card.`, true); window.loadLic(); toast(`Funil sincronizado: ${r.importadas} nova(s), ${r.doApp} atualizada(s) pelo card, ${r.doCard} enviada(s) ao card${r.foraDasEtapas ? `, ${r.foraDasEtapas} fora das etapas` : ''}${r.limpas ? `, ${r.limpas} removida(s) por estar(em) fora do funil` : ''}`); } catch (x) { err('syRes')(x); toast(x.message); } finally { busy($('#syOk'), false); }
  };

    // ---------------- sincronização dos apps com o funil
  let SA = null;
  const compatA = { preco: ['money', 'double', 'integer'], servico: ['enumeration', 'string'], renovacao: ['date', 'datetime'], urlBitrix: ['string', 'url'] };
  function renderSA() {
    $('#saFunil').innerHTML = SA.funis.map(f => `<option value="${esc(f.id)}" ${f.id === SA.config.categoria ? 'selected' : ''}>${esc(f.nome)}</option>`).join('');
    $('#saMap').innerHTML = Object.keys(SA.rotulos).map(k => `<div class="r2" style="margin-top:6px"><div><label style="margin:0">${esc(SA.rotulos[k])}</label></div><div><select data-sa="${k}"><option value="">— não sincronizar —</option>${SA.campos.filter(f => compatA[k].includes(f.tipo) || f.name === SA.config.map[k]).map(f => `<option value="${esc(f.name)}" ${f.name === SA.config.map[k] ? 'selected' : ''}>${esc(f.label)}${f.somenteLeitura ? ' (só leitura)' : ''}</option>`).join('')}</select></div></div>`).join('');
    $('#saEtapas').innerHTML = etapasHtml(SA.etapasFunil || [], SA.config.etapas || []); $('#saFunil').onchange = () => trocarFunil('saFunil', 'saEtapas', 'sa', '/api/lic/appsync');
    $('#saAtivo').checked = SA.config.ativo; $('#saPerd').checked = SA.config.incluirPerdidos;
    const u = SA.ultimo; $('#saUlt').textContent = u ? `Última sincronização ${new Date(u.em).toLocaleString('pt-BR')}: ${u.cards} card(s) · ${u.importados} item(ns) importado(s) em ${u.assinaturas} assinatura(s) nova(s) · ${u.doApp} atualizado(s) pelo card · ${u.doCard} enviado(s) ao card${u.erros?.length ? ' · ' + u.erros.length + ' erro(s): ' + u.erros[0] : ''}` : 'Ainda não sincronizado.';
  }
  $('#xaSync').onclick = async () => { try { SA = await api('GET', '/api/lic/appsync'); if (SA.aviso) return toast(SA.aviso + ' Abra Configurações e informe o webhook.'); renderSA(); res('saRes', ''); $('#dAsync').showModal(); } catch (x) { toast(x.message); } };
  $('#saClose').onclick = () => $('#dAsync').close();
  $('#saOk').onclick = async e => {
    e.preventDefault(); const map = {}; document.querySelectorAll('[data-sa]').forEach(s => { map[s.dataset.sa] = s.value; });
    busy($('#saOk'), true, 'Sincronizando…'); try { res('saRes', 'Sincronizando…', true); await api('PUT', '/api/lic/appsync', { categoria: val('saFunil'), ativo: $('#saAtivo').checked, incluirPerdidos: $('#saPerd').checked, etapas: etapasSel('saEtapas'), map }); const r = await api('POST', '/api/lic/appsync/rodar', {});
      SA = await api('GET', '/api/lic/appsync'); renderSA(); res('saRes', `Pronto: ${r.importados} item(ns) importado(s), ${r.assinaturas} assinatura(s) nova(s), ${r.doApp} atualizado(s) pelo card, ${r.doCard} enviado(s) ao card.`, true); window.loadApps(); toast(`Funil sincronizado: ${r.importados} item(ns) novo(s), ${r.doApp} atualizado(s) pelo card, ${r.doCard} enviado(s) ao card`); } catch (x) { err('saRes')(x); toast(x.message); } finally { busy($('#saOk'), false); }
  };

  // ---------------- serviços
  let svId = null;
  function renderServ() {
    $('#svRows').innerHTML = L.servicos.map(s => `<tr><td><b>${esc(s.nome)}</b></td><td>${esc(PARC.find(p => p.id == s.parceiroId)?.nome || s.fornecedor)}</td><td class="num">${brl(s.custoUnit)}</td><td class="num">${brl(s.precoUnit)}</td><td>${s.diaPagto}</td>
      <td><button type="button" class="btn sm" data-sv="e" data-id="${s.id}">Editar</button> <button type="button" class="btn sm dng" data-sv="x" data-id="${s.id}">×</button></td></tr>`).join('') || '<tr><td colspan="6" class="mut">Nenhum serviço cadastrado.</td></tr>';
    $('#svPar').innerHTML = `<option value="">— outro (digite ao lado) —</option>` + PARC.map(p => `<option value="${p.id}">${esc(p.nome)}</option>`).join('');
  }
  function limparServ(s) { svId = s?.id || null; $('#svTit').textContent = s ? 'Editar serviço' : 'Novo serviço'; $('#svNome').value = s?.nome || ''; $('#svPar').value = s?.parceiroId || ''; $('#svForn').value = s?.fornecedor || ''; $('#svDia').value = s?.diaPagto || 10; $('#svCusto').value = s?.custoUnit ?? ''; $('#svPreco').value = s?.precoUnit ?? ''; res('svRes', ''); }
  $('#xaServ').onclick = async () => { if (!L.servicos.length && !PARC.length) await carregar(); renderServ(); limparServ(); $('#dServ').showModal(); };
  $('#svClose').onclick = () => $('#dServ').close(); $('#svNovo').onclick = () => limparServ();
  $('#svOk').onclick = async () => {
    try { await api(svId ? 'PUT' : 'POST', '/api/lic/servicos' + (svId ? '/' + svId : ''), { nome: val('svNome'), parceiroId: val('svPar'), fornecedor: val('svForn'), diaPagto: val('svDia'), custoUnit: val('svCusto'), precoUnit: val('svPreco') }); await carregar(); renderServ(); limparServ(); renderApps(); toast('Serviço salvo'); } catch (x) { err('svRes')(x); }
  };
  $('#svRows').onclick = async e => { const b = e.target.closest('[data-sv]'); if (!b) return; const s = L.servicos.find(x => x.id === b.dataset.id); if (b.dataset.sv === 'e') return limparServ(s);
    if (!await ask('Excluir este serviço?')) return; try { await api('DELETE', '/api/lic/servicos/' + s.id); await carregar(); renderServ(); renderApps(); } catch (x) { res('svRes', x.message, false); } };

  // ---------------- assinaturas de apps
  window.loadApps = async () => { if (await carregar()) renderApps(); };
  function renderApps() {
    const a = L.assinaturas.filter(x => x.ativa);
    $('#xaKpis').innerHTML = kpi('Assinaturas ativas', a.length) + kpi('Receita mensal', brl(a.reduce((s, x) => s + x.mensal, 0))) + kpi('Custo mensal (parceiros)', brl(a.reduce((s, x) => s + x.custoMensal, 0))) + kpi('Margem mensal', brl(a.reduce((s, x) => s + x.margem, 0)));
    $('#xaEmpty').style.display = L.assinaturas.length ? 'none' : 'block';
    $('#xaRows').innerHTML = L.assinaturas.map(x => `<tr style="${x.ativa ? '' : 'opacity:.6'}"><td><b>${esc(x.cliente.empresa)}</b><small class="mut" style="display:block">${esc(fmtDoc(x.cliente.cnpj))}${x.cliente.urlBitrix ? ' · ' + esc(x.cliente.urlBitrix) : ''}</small></td>
      <td>${x.itensDet.map(i => `<span style="${i.encerrado ? 'text-decoration:line-through;opacity:.6' : ''}">${esc(i.nome || '?')} × ${i.qtd}${i.dealId ? ` · ${brl(i.precoUnit)}` : ''}</span>${i.dealId ? ` <a class="mini" href="https://${esc(L.portal)}/crm/deal/details/${i.dealId}/" target="_blank" rel="noopener" title="${esc(i.etapa || '')}">#${i.dealId}</a>` : ''}`).join('<br>')}</td><td class="num val">${brl(x.mensal)}</td><td class="num">${brl(x.custoMensal)}</td><td class="num"><b>${brl(x.margem)}</b></td><td>dia ${x.diaCobranca}</td>
      <td>${x.ativa ? pill('Ativa', 'c-green') : pill('Encerrada', 'c-gray')}${x.faturadoMes ? ' ' + pill('Faturada no mês', 'c-blue') : ''}</td>
      <td><div class="acts"><button class="btn sm" data-ap="e" data-id="${x.id}">Editar</button><button class="btn sm dng" data-ap="x" data-id="${x.id}">Excluir</button></div></td></tr>`).join('');
  }
  let asId = null;
  function itemRow(i = {}) {
    const d = document.createElement('div'); d.className = 'lcrow'; if (i.dealId) d.dataset.deal = i.dealId;
    d.innerHTML = `<select class="iS">${L.servicos.filter(s => s.ativo !== false).map(s => `<option value="${s.id}" ${i.servicoId === s.id ? 'selected' : ''}>${esc(s.nome)} — ${esc(PARC.find(p => p.id == s.parceiroId)?.nome || s.fornecedor)} (${brl(s.precoUnit)})</option>`).join('')}</select>
      <input class="iQ" type="number" min="1" value="${i.qtd || 1}" title="Quantidade"><input class="iP" type="number" step="0.01" min="0" value="${i.preco ?? ''}" placeholder="Preço un. (padrão)"><button type="button" class="btn sm dng">×</button>`;
    d.querySelector('button').onclick = () => d.remove(); $('#asItens').appendChild(d);
  }
  async function abrirAss(a) {
    if (!L.servicos.length) { toast('Cadastre primeiro os Serviços / apps.'); return $('#xaServ').click(); }
    asId = a?.id || null; $('#asTit').textContent = a ? 'Editar assinatura de apps' : 'Nova assinatura de apps'; res('asRes', ''); setCli('as', a?.cliente);
    $('#asItens').innerHTML = ''; (a?.itens?.length ? a.itens : [{}]).forEach(itemRow); $('#asDia').value = a?.diaCobranca || 10; $('#asForma').value = a?.forma || 'UNDEFINED';
    $('#asIni').value = a?.inicio || R_today(); $('#asFim').value = a?.fim || ''; $('#asAtiva').checked = a ? a.ativa : true; setCom('asCom', a?.comissoes); $('#dAss').showModal();
  }
  const R_today = () => (L.hoje || new Date().toISOString().slice(0, 10));
  $('#xaNova').onclick = async () => { if (!PARC.length && !L.servicos.length) await carregar(); abrirAss(null); };
  $('#asAddIt').onclick = () => itemRow(); $('#asCancel').onclick = () => $('#dAss').close();
  $('#asOk').onclick = async e => {
    e.preventDefault(); const itens = [...$('#asItens').children].map(r => ({ servicoId: r.querySelector('.iS').value, qtd: r.querySelector('.iQ').value, preco: r.querySelector('.iP').value, dealId: r.dataset.deal || undefined }));
    try { await api(asId ? 'PUT' : 'POST', '/api/lic/assinaturas' + (asId ? '/' + asId : ''), { cliente: getCli('as'), itens, diaCobranca: val('asDia'), forma: val('asForma'), inicio: val('asIni'), fim: val('asFim'), comissoes: getCom('asCom'), ativa: $('#asAtiva').checked }); $('#dAss').close(); toast('Assinatura salva'); window.loadApps(); } catch (x) { err('asRes')(x); }
  };
  $('#xaRows').onclick = async e => { const b = e.target.closest('[data-ap]'); if (!b) return; const a = L.assinaturas.find(x => x.id === b.dataset.id);
    if (b.dataset.ap === 'e') return abrirAss(a);
    if (!await ask('Excluir esta assinatura?')) return; try { await api('DELETE', '/api/lic/assinaturas/' + a.id); toast('Assinatura excluída'); window.loadApps(); } catch (x) { toast(x.message); } };

  // ---------------- fechar mês
  const mesAtual = () => R_today().slice(0, 7);
  $('#xaFechar').onclick = () => { $('#fcMes').value = mesAtual(); $('#fcPrev').textContent = ''; res('fcRes', ''); $('#dFech').showModal(); };
  $('#fcCancel').onclick = () => $('#dFech').close();
  const sumario = r => `<b>A receber:</b> ${r.receber.length} cobrança(s) · ${brl(r.totais.receber)}<br>${r.receber.map(x => `&nbsp;• ${esc(x.cliente)} — ${brl(x.total)} · venc. ${dbr(x.venc)}${x.ja ? ' (já lançada)' : ''}`).join('<br>')}<br><b>A pagar (parceiros):</b> ${r.pagar.length} · ${brl(r.totais.pagar)}<br>${r.pagar.map(x => `&nbsp;• ${esc(x.fornecedor)} — ${brl(x.total)} (${x.clientes} cliente(s)) · venc. ${dbr(x.venc)}${x.ja ? ' (já lançada)' : ''}`).join('<br>')}${r.comissoes.length ? `<br><b>Comissões:</b> ${r.comissoes.length} · ${brl(r.totais.comissoes)}` : ''}`;
  $('#fcPrevBtn').onclick = async () => { try { $('#fcPrev').innerHTML = sumario(await api('POST', '/api/lic/faturar', { competencia: val('fcMes'), dryRun: true })); res('fcRes', ''); } catch (x) { err('fcRes')(x); } };
  $('#fcOk').onclick = async () => { try { const r = await api('POST', '/api/lic/faturar', { competencia: val('fcMes') }); $('#fcPrev').innerHTML = sumario(r); res('fcRes', `Lançado: ${r.feito.receber.length} cobrança(s), ${r.feito.pagar.length} conta(s) a pagar, ${r.feito.comissoes.length} comissão(ões). Já existentes ignorados: ${r.feito.pulado}.`, true); window.loadApps(); } catch (x) { err('fcRes')(x); } };
})();
