/* Sessão do navegador: o token fica no próprio navegador e vai em cada pedido (Authorization). Nenhum dado do app é carregado sem login. */
const NM = {
  get token() { try { return localStorage.getItem('nm.token') || ''; } catch { return ''; } },
  set token(t) { try { t ? localStorage.setItem('nm.token', t) : localStorage.removeItem('nm.token'); } catch { /* sem armazenamento */ } },
  // volta para a tela de login, lembrando para onde ir depois
  paraLogin() { NM.token = ''; const v = location.pathname + location.search + location.hash; location.href = '/' + (v !== '/' ? '?voltar=' + encodeURIComponent(v) : ''); },
};
// Retorno do login pelo Bitrix24: o token chega no fragmento da URL (nunca vai ao servidor nem a logs) e é guardado.
(() => { const m = /^#bx=([\w.-]+)$/.exec(location.hash); if (m) { NM.token = m[1]; history.replaceState(null, '', location.pathname + location.search); } })();
async function nmFetch(url, o = {}) {
  const h = { ...(o.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(NM.token ? { Authorization: 'Bearer ' + NM.token } : {}) };
  const r = await fetch(url, { method: o.method || 'GET', headers: h, body: o.body !== undefined ? JSON.stringify(o.body) : undefined });
  const novo = r.headers.get('X-Auth-Token'); if (novo) NM.token = novo;   // renovação automática da sessão
  return r;
}
async function nmJson(m, u, b, { semRedirect } = {}) {
  const r = await nmFetch(u, { method: m, body: b === null ? undefined : b }), j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.auth && !semRedirect) { NM.paraLogin(); throw new Error('Sessão expirada. Faça login novamente.'); }
  if (r.status === 403 && j.trocarSenha && !semRedirect) { location.href = '/'; throw new Error('Defina uma nova senha.'); }
  const bruto = String((j.error && typeof j.error === 'object' ? (j.error.message || '') : j.error) || j.message || '');
  if (/Black Hole app subdomain|Authentication required/i.test(bruto)) {   // resposta do gateway do Vibe+, não do app: a sessão do Bitrix24 expirou
    try { const k = 'nm.reauth', ag = Date.now(); if (ag - Number(sessionStorage.getItem(k) || 0) > 60000) { sessionStorage.setItem(k, String(ag)); setTimeout(() => location.reload(), 600); } } catch { /* sem armazenamento */ }
    throw new Error('A sessão do Bitrix24 expirou. Estou recarregando a página; se o erro continuar, abra o aplicativo de novo pelo menu do Bitrix24.');
  }
  if (/did not get a response from the app in time/i.test(bruto)) throw new Error('O servidor demorou mais que o limite para responder. A operação pode ter sido concluída: confira antes de repetir.');
  if (!r.ok) { const m = j.error && typeof j.error === 'object' ? (j.error.message || j.error.description || JSON.stringify(j.error)) : (j.error || j.message); throw new Error(m || ('Erro ' + r.status)); }
  return j;
}
// download de arquivo protegido (anexos, CSV): busca com o token e entrega ao navegador
async function nmBaixar(url, nome) {
  const r = await nmFetch(url);
  if (r.status === 401) { NM.paraLogin(); return; }
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'Não foi possível baixar o arquivo.'); }
  const cd = r.headers.get('Content-Disposition') || '', m = /filename\*=UTF-8''([^;]+)/i.exec(cd) || /filename="?([^";]+)"?/i.exec(cd);
  const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = m ? decodeURIComponent(m[1]) : (nome || 'arquivo'); document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

// Mantém a sessão do Vibe+/Bitrix24 viva enquanto a aba está aberta (a sessão do gateway expira sem uso e derruba as chamadas).
try { setInterval(() => { if (!document.hidden && NM.token) nmFetch('/api/auth/me').catch(() => {}); }, 6 * 60 * 1000); } catch { /* sem timers */ }
