/*! Ditado por voz: põe um botão 🎤 em cada campo de texto. Sem dependências, um arquivo só.
 *
 *   <script src="voz-cliente.js"></script>
 *   <script>VozDitado.iniciar({ endpoint: '/api/transcrever' })</script>
 *
 * Opções (todas opcionais):
 *   endpoint    URL da rota que recebe { audio: <base64>, mime }  e responde { texto }.   Padrão '/api/transcrever'
 *   seletor     campos que ganham o botão.                                                  Padrão 'textarea'
 *   raiz        elemento observado para campos que aparecem depois (janelas, abas).         Padrão document.body
 *   cabecalhos  () => ({ ... }) cabeçalhos extras (autenticação) por chamada.
 *   enviar      async ({ audio, mime }) => ({ texto })   troca o envio inteiro (se não usar o endpoint padrão).
 *   onEvento    (tipo, mensagem, dados) => {}   para registrar o que acontece (diagnóstico).
 *   textos      sobrescreve mensagens.
 * Como funciona: grava pelo navegador (MediaRecorder); se o microfone estiver bloqueado (comum em apps dentro do celular),
 * abre o gravador do próprio aparelho. Áudios maiores que ~900 KB são cortados em partes de 40 s (WAV 16 kHz mono) e
 * transcritos em sequência, para não esbarrar em limites de tamanho de envio.
 */
(function (global) {
  'use strict';
  var T0 = { pedindo: 'Pedindo acesso ao microfone… se aparecer um aviso, toque em Permitir.', gravando: 'Gravando… toque no microfone para parar', bloqueado: 'Microfone bloqueado neste aplicativo. Abrindo o gravador do celular…',
    semMic: 'Não consegui acessar o microfone. Abrindo o gravador do celular…', abrindo: 'Abrindo o gravador do celular… escolha "Gravador" ou "Gravar áudio". Se nada abrir, grave no app Gravador do celular e escolha o arquivo.',
    vazia: 'Gravação vazia. Toque no microfone, fale e toque de novo para parar.', preparando: 'Preparando o áudio…', transcrevendo: 'Transcrevendo…', naoEntendi: 'Não entendi o áudio. Tente de novo falando mais perto.',
    grande: 'Arquivo grande demais. Grave em partes menores.', ok: 'Transcrito. Revise o texto antes de salvar.', titulo: 'Falar em vez de digitar' };
  var MAX = 80 * 1024 * 1024, CORTE_KB = 900, PARTE_S = 40, TAXA = 16000, MAX_GRAVACAO_S = 300;

  var CSS = '.vz{position:relative}.vz textarea,.vz input{padding-right:46px}.vz .vz-mic{position:absolute;top:6px;right:6px;width:34px;height:34px;border-radius:50%;border:1px solid #cfd4dc;background:#f5f6f8;color:#333;cursor:pointer;font-size:16px;line-height:1;display:flex;align-items:center;justify-content:center;padding:0}' +
    '.vz .vz-mic:hover{background:#e8f0fe}.vz .vz-mic.rec{background:#d93025;border-color:#d93025;color:#fff;animation:vzp 1.1s infinite}.vz .vz-mic.busy{opacity:.6;cursor:wait}.vz .vz-st{font-size:12px;color:#667;margin-top:3px}.vz .vz-st.err{color:#d93025}@keyframes vzp{50%{box-shadow:0 0 0 6px rgba(217,48,37,.2)}}';

  function iniciar(opc) {
    opc = opc || {};
    var T = Object.assign({}, T0, opc.textos || {});
    var endpoint = opc.endpoint || '/api/transcrever', seletor = opc.seletor || 'textarea';
    var evento = opc.onEvento || function () {};
    var temMic = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
    var ativo = null;
    if (!document.getElementById('vz-css')) { var s = document.createElement('style'); s.id = 'vz-css'; s.textContent = CSS; document.head.appendChild(s); }

    function msg(st, t, err) { st.textContent = t || ''; st.className = 'vz-st' + (err ? ' err' : ''); }
    function b64(blob) { return new Promise(function (res, rej) { var f = new FileReader(); f.onload = function () { res(String(f.result).split(',')[1] || ''); }; f.onerror = rej; f.readAsDataURL(blob); }); }
    function tipoGravacao() { var l = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']; for (var i = 0; i < l.length; i++) if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(l[i])) return l[i]; return ''; }

    // ---- envio ----
    async function envia(blob, campo) {
      var t0 = Date.now(), r;
      try {
        var corpo = { audio: await b64(blob), mime: blob.type || 'audio/mp4' };
        if (opc.enviar) r = await opc.enviar(corpo);
        else {
          var resp = await fetch(endpoint, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, opc.cabecalhos ? opc.cabecalhos() : {}), body: JSON.stringify(corpo) });
          var j = await resp.json().catch(function () { return {}; });
          if (!resp.ok) throw new Error(typeof j.error === 'string' ? j.error : 'Erro ' + resp.status);
          r = j;
        }
      } catch (e) { evento('voz', 'parte falhou: ' + e.message, { kb: Math.round(blob.size / 1024), ms: Date.now() - t0 }); throw e; }
      evento('voz', 'parte ok', { kb: Math.round(blob.size / 1024), ms: Date.now() - t0, letras: (r.texto || '').length });
      if (r.texto) { var v = campo.value; campo.value = v && !/\s$/.test(v) ? v + ' ' + r.texto : v + r.texto; campo.dispatchEvent(new Event('input', { bubbles: true })); }
      return !!r.texto;
    }
    // Decodifica e corta em partes de PARTE_S segundos (WAV 16 kHz mono ≈ 1,3 MB cada).
    async function pedacos(blob) {
      var AC = window.AudioContext || window.webkitAudioContext, OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!AC || !OAC) return null;
      try {
        var ab = await blob.arrayBuffer(), ctx = new AC();
        var buf = await new Promise(function (res, rej) { var p = ctx.decodeAudioData(ab, res, rej); if (p && p.catch) p.catch(rej); });
        try { ctx.close(); } catch (e) {}
        var off = new OAC(1, Math.ceil(buf.duration * TAXA), TAXA), src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
        var rend = await new Promise(function (res, rej) { var p = off.startRendering(); if (p && p.then) p.then(res, rej); else off.oncomplete = function (e) { res(e.renderedBuffer); }; });
        var pcm = rend.getChannelData(0), T = PARTE_S * TAXA, out = [];
        for (var k = 0; k < pcm.length; k += T) out.push(wav(pcm.subarray(k, Math.min(k + T, pcm.length)), TAXA));
        return out;
      } catch (e) { return null; }
    }
    function wav(f, taxa) {
      var d = new DataView(new ArrayBuffer(44 + f.length * 2));
      function s(o, t) { for (var i = 0; i < t.length; i++) d.setUint8(o + i, t.charCodeAt(i)); }
      s(0, 'RIFF'); d.setUint32(4, 36 + f.length * 2, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, taxa, true); d.setUint32(28, taxa * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); s(36, 'data'); d.setUint32(40, f.length * 2, true);
      for (var k = 0; k < f.length; k++) { var v = Math.max(-1, Math.min(1, f[k])); d.setInt16(44 + k * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
      return new Blob([d], { type: 'audio/wav' });
    }
    async function transcreve(blob, campo, btn, st, seg) {
      evento('voz', 'início da transcrição', { kb: Math.round(blob.size / 1024), mime: blob.type, seg: seg });
      if (blob.size > MAX) { msg(st, T.grande, true); return; }
      btn.classList.add('busy'); btn.disabled = true; msg(st, T.preparando);
      try {
        var lista = blob.size > CORTE_KB * 1024 ? await pedacos(blob) : null;
        evento('voz', lista ? 'cortado em ' + lista.length + ' parte(s)' : 'enviado inteiro', { kb: Math.round(blob.size / 1024) });
        if (!lista) lista = [blob];
        var algum = false, falhas = 0;
        for (var k = 0; k < lista.length; k++) {
          msg(st, lista.length > 1 ? 'Transcrevendo parte ' + (k + 1) + ' de ' + lista.length + '…' : T.transcrevendo);
          try { if (await envia(lista[k], campo)) algum = true; }
          catch (e) { try { if (await envia(lista[k], campo)) algum = true; } catch (e2) { falhas++; if (lista.length === 1) throw e2; } }   // uma nova tentativa por parte
        }
        if (!algum) msg(st, T.naoEntendi, true);
        else msg(st, falhas ? 'Transcrito, mas ' + falhas + ' parte(s) falharam. Revise o texto.' : T.ok, !!falhas);
      } catch (e) { msg(st, e.message || 'Falha na transcrição.', true); }
      btn.classList.remove('busy'); btn.disabled = false;
    }

    // ---- gravação ----
    function gravadorNativo(btn, campo, st) {
      var inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'audio/*,video/*'; inp.setAttribute('capture', 'microphone'); inp.style.display = 'none';
      inp.onchange = function () { var f = inp.files && inp.files[0]; inp.remove(); if (f) transcreve(f, campo, btn, st, 0); else msg(st, ''); };
      document.body.appendChild(inp); msg(st, T.abrindo, true); inp.click();
    }
    function para() { if (ativo && ativo.rec && ativo.rec.state !== 'inactive') ativo.rec.stop(); }
    async function toca(btn, campo, st) {
      if (ativo) { if (ativo.btn === btn) return para(); para(); }
      evento('voz', 'toque no microfone', { gravaDireto: temMic ? 1 : 0, secure: window.isSecureContext ? 1 : 0 });
      if (!temMic) return gravadorNativo(btn, campo, st);
      var a = { btn: btn, chunks: [] };
      try {
        msg(st, T.pedindo);
        a.stream = await Promise.race([navigator.mediaDevices.getUserMedia({ audio: true }), new Promise(function (_, rej) { setTimeout(function () { rej(Object.assign(new Error('sem resposta'), { name: 'Timeout' })); }, 6000); })]);
      } catch (e) {
        evento('voz', 'microfone indisponível: ' + e.name + ' ' + e.message, {});
        msg(st, /notallowed|permission|denied|security/i.test(e.name + e.message) ? T.bloqueado : T.semMic + ' (' + (e.name || 'erro') + ')', true);
        return gravadorNativo(btn, campo, st);
      }
      var tipo = tipoGravacao();
      try { a.rec = new MediaRecorder(a.stream, tipo ? { mimeType: tipo } : undefined); } catch (e) { try { a.stream.getTracks().forEach(function (x) { x.stop(); }); } catch (e2) {} return gravadorNativo(btn, campo, st); }
      a.rec.ondataavailable = function (e) { if (e.data && e.data.size) a.chunks.push(e.data); };
      a.rec.onstop = function () {
        var blob = new Blob(a.chunks, { type: a.rec.mimeType || tipo || 'audio/webm' }), seg = Math.round((Date.now() - a.t0) / 1000);
        clearInterval(a.timer); try { a.stream.getTracks().forEach(function (x) { x.stop(); }); } catch (e) {} btn.classList.remove('rec'); if (ativo === a) ativo = null;
        evento('voz', 'gravação parou', { kb: Math.round(blob.size / 1024), seg: seg, mime: blob.type });
        if (!blob.size || seg < 1) { msg(st, T.vazia, true); return; }
        transcreve(blob, campo, btn, st, seg);
      };
      a.t0 = Date.now(); a.rec.start(); btn.classList.add('rec'); ativo = a; msg(st, T.gravando);
      a.timer = setInterval(function () { var s = Math.round((Date.now() - a.t0) / 1000); msg(st, 'Gravando ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' — toque no microfone para parar'); if (s >= MAX_GRAVACAO_S) para(); }, 500);
    }

    // ---- botões nos campos ----
    function decora(campo) {
      if (campo.dataset.vz || campo.closest('.vz')) return; campo.dataset.vz = '1';
      var w = document.createElement('div'); w.className = 'vz'; campo.parentNode.insertBefore(w, campo); w.appendChild(campo);
      var st = document.createElement('div'); st.className = 'vz-st';
      var b = document.createElement('button'); b.type = 'button'; b.className = 'vz-mic'; b.title = T.titulo; b.setAttribute('aria-label', 'Gravar áudio'); b.textContent = '🎤';
      b.addEventListener('click', function (e) { e.preventDefault(); toca(b, campo, st); });
      w.appendChild(b); w.appendChild(st);
    }
    var raiz = opc.raiz || document.body;
    function varre() { raiz.querySelectorAll(seletor).forEach(decora); }
    varre(); new MutationObserver(varre).observe(raiz, { childList: true, subtree: true });
    return { varre: varre, parar: para };
  }
  global.VozDitado = { iniciar: iniciar };
})(window);
