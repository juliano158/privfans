let token = localStorage.getItem('token') || '';
let meData = null, homeData = null, currentChat = null;
let exploreCategory = 'Todas';
const CATEGORIES = ['Todas', 'Fitness', 'Beleza', 'Dança', 'Lifestyle', 'Moda', 'Música', 'Games', 'Culinária'];
const WD_LABEL = { pendente: 'Pendente', enviado: 'Enviado', concluido: 'Concluído', falhou: 'Falhou' };
function renderCats(el) {
  if (!el) return;
  el.innerHTML = '';
  CATEGORIES.forEach(cat => {
    const b = document.createElement('button');
    b.className = 'cat' + (cat === exploreCategory ? ' active' : '');
    b.textContent = cat;
    b.onclick = () => { exploreCategory = cat; switchTab('explore'); loadHome(); };
    el.appendChild(b);
  });
}
const $ = s => document.querySelector(s);
const api = async (path, opts = {}) => {
  const r = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(opts.headers || {}) } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Erro. Tente de novo.');
  return d;
};
const fileToB64 = f => new Promise((res, rej) => { const rd = new FileReader(); rd.onload = () => res(rd.result); rd.onerror = rej; rd.readAsDataURL(f); });
function showPix(p) {
  $('#pixAmount').textContent = `Valor: R$ ${Number(p.amount).toFixed(2)} — criadora recebe R$ ${Number(p.creator_share).toFixed(2)} (85%).`;
  $('#pixQr').innerHTML = p.qr_base64 ? `<img src="${p.qr_base64.startsWith('data:') ? p.qr_base64 : 'data:image/png;base64,' + p.qr_base64}">` : '';
  $('#pixCode').value = p.pix_code || '';
  $('#pixModal').hidden = false;
}
$('#pixClose').onclick = () => $('#pixModal').hidden = true;
$('#pixCopy').onclick = async () => { await navigator.clipboard.writeText($('#pixCode').value); alert('Código Pix copiado.'); };

async function loadMe() {
  meData = await api('/api/me');
  $('#logoutBtn').hidden = false;
  $('#authView').hidden = true;
  if (meData.account.verification_status === 'verified') { $('#mainView').hidden = false; $('#verifyView').hidden = true; await loadHome(); await loadAccount(); }
  else { $('#verifyView').hidden = false; $('#mainView').hidden = true; await loadVerifyStatus(); }
  await loadNotifs();
}
async function loadVerifyStatus() {
  try { const s = await api('/api/verification/status'); $('#verifyMsg').textContent = s.status === 'em_analise' ? 'Em análise. Se algo não bater, a moderação vê o motivo.' : s.status === 'rejeitado' ? 'Rejeitado: ' + (s.last?.reason || '') : ''; if (s.last?.checks) $('#verifyChecks').innerHTML = s.last.checks.map(c => `<p>${c.ok ? '✓' : '✗'} ${c.label}</p>`).join(''); } catch {}
}
async function loadHome() {
  homeData = await api('/api/home');
  renderCats($('#catChips'));
  renderCats($('#exploreCatChips'));
  const feed = $('#feedList'); feed.innerHTML = '';
  $('#feedEmpty').hidden = homeData.posts.length > 0;
  $('#liveBanner').innerHTML = homeData.creators.filter(c => c.live).map(c => `<div class="card">🔴 <b>${c.name}</b> está ao vivo agora</div>`).join('');
  homeData.posts.forEach(p => {
    const sub = homeData.mySubscriptions.includes(p.creatorId);
    const div = document.createElement('div'); div.className = 'post-card';
    div.innerHTML = `<b>${p.creatorName}</b> <span class="muted">@${p.creatorUsername}</span><p>${p.caption || ''}</p>${p.media_url ? `<img class="post-media ${sub ? 'unlocked' : ''}" src="${p.media_url}">` : ''}<p class="muted small">${sub ? 'Assinante — conteúdo liberado' : 'Assine para ver sem blur'}</p><div class="row"><button class="ghost" data-like="${p.id}">${p.liked ? '♥' : '♡'} Curtir</button><button class="ghost" data-save="${p.id}">${p.saved ? 'Salvo ✓' : 'Salvar'}</button><button class="ghost" data-report="${p.id}">Denunciar</button></div>`;
    feed.appendChild(div);
  });
  feed.querySelectorAll('[data-like]').forEach(b => b.onclick = async () => { await api(`/api/posts/${b.dataset.like}/like`, { method: 'POST' }); loadHome(); });
  feed.querySelectorAll('[data-save]').forEach(b => b.onclick = async () => { await api(`/api/posts/${b.dataset.save}/save`, { method: 'POST' }); loadHome(); });
  feed.querySelectorAll('[data-report]').forEach(b => b.onclick = async () => { await api('/api/report', { method: 'POST', body: JSON.stringify({ targetType: 'post', targetId: +b.dataset.report, reason: 'Conteúdo impróprio' }) }); alert('Denúncia enviada para moderação.'); });
  const ex = $('#exploreList'); ex.innerHTML = '';
  const sort = $('#exploreSort').value;
  let { creators } = await api('/api/explore?sort=' + sort);
  if (exploreCategory !== 'Todas') creators = creators.filter(c => (c.category || 'Lifestyle') === exploreCategory);
  $('#exploreEmpty').hidden = creators.length > 0;
  creators.forEach(c => {
    const div = document.createElement('div'); div.className = 'creator-card';
    div.innerHTML = `<b>${c.name}</b> <span class="muted">@${c.username} · ${c.category}</span><p>${c.tagline || c.bio || ''}</p><p>${c.promoPercent ? `<span class="promo">-${c.promoPercent}% HOJE</span> ` : ''}R$ ${c.price.toFixed(2)}/mês ${c.originalPrice !== c.price ? `<s class="muted">R$ ${c.originalPrice.toFixed(2)}</s>` : ''} · ${c.subsCount} assinantes</p><div class="row">${c.isMine ? `<button class="primary" data-manage="${c.id}">Gerenciar meu perfil</button>` : `<button class="primary" data-sub="${c.id}">Assinar por Pix</button><button class="ghost" data-tip="${c.id}">Mimo</button><button class="ghost" data-chat="${c.id}">Mensagem</button>`}</div>`;
    ex.appendChild(div);
  });
  ex.querySelectorAll('[data-manage]').forEach(b => b.onclick = () => { switchTab('create'); loadPanel(); });
  ex.querySelectorAll('[data-sub]').forEach(b => b.onclick = async () => { try { const p = await api('/api/subscribe', { method: 'POST', body: JSON.stringify({ creatorId: +b.dataset.sub, plan: 'Mensal' }) }); showPix(p); } catch (e) { alert(e.message); } });
  ex.querySelectorAll('[data-tip]').forEach(b => b.onclick = async () => { const v = prompt('Valor do mimo (mín. R$ 10):', '10'); if (!v) return; try { const p = await api('/api/tip', { method: 'POST', body: JSON.stringify({ creatorId: +b.dataset.tip, amount: +v }) }); showPix(p); } catch (e) { alert(e.message); } });
  ex.querySelectorAll('[data-chat]').forEach(b => b.onclick = () => openChat(+b.dataset.chat));
}
async function openChat(id) {
  currentChat = id; switchTab('chat');
  const d = await api('/api/chat/' + id);
  $('#chatBox').hidden = false; $('#chatTitle').textContent = d.creator.name;
  $('#chatMsgs').innerHTML = d.messages.map(m => `<p><b>${m.sender_id === meData.account.id ? 'Você' : d.creator.name}:</b> ${m.body === null ? '🔒 Conteúdo pago — pague para desbloquear' : m.body} ${m.price > 0 && !m.unlocked && m.sender_id !== meData.account.id ? `<button class="ghost" data-unlock="${m.id}">Desbloquear R$ ${m.price.toFixed(2)}</button>` : ''}</p>`).join('') || '<p class="muted">Nenhuma conversa ainda.</p>';
  $('#chatList').innerHTML = '';
  document.querySelectorAll('[data-unlock]').forEach(b => b.onclick = async () => { try { const p = await api(`/api/chat/message/${b.dataset.unlock}/unlock`, { method: 'POST' }); showPix(p); } catch (e) { alert(e.message); } });
}
async function loadPanel() {
  try {
    const p = await api('/api/creator/panel');
    $('#panelBox').innerHTML = `<p>Saldo disponível: <b>R$ ${p.balance.toFixed(2)}</b> · Total ganho: R$ ${p.totalEarned.toFixed(2)}</p><p class="muted small">Você fica com 85% de cada venda.</p><div class="row"><input id="wdAmount" type="number" min="10" placeholder="Valor do saque (R$)"><input id="wdPix" placeholder="Sua chave Pix" value="${p.pixKey || ''}"></div><button id="wdBtn" class="primary">Solicitar saque via Pix</button><p class="muted small">Pendente — o Pix será enviado manualmente. A chave Pix só aparece aqui, no painel da criadora — nunca na conta de fã.</p>${p.withdrawals && p.withdrawals.length ? `<ul class="wd-list">${p.withdrawals.map(w => `<li><span>R$ ${Number(w.amount).toFixed(2)}</span><span class="wd-status ${w.status}">${WD_LABEL[w.status] || w.status}</span></li>`).join('')}</ul>` : ''}`;
    $('#wdBtn').onclick = async () => { try { const r = await api('/api/creator/withdraw', { method: 'POST', body: JSON.stringify({ amount: +$('#wdAmount').value, pixKey: $('#wdPix').value }) }); alert('Pedido de saque registrado. Status: pendente — o Pix será enviado manualmente.'); loadPanel(); } catch (e) { alert(e.message); } };
  } catch { $('#panelBox').innerHTML = '<p class="muted">Crie seu perfil para ver saldo, ganhos e saques aqui.</p>'; }
}
async function loadAccount() {
  const a = meData.account;
  $('#profileBox').innerHTML = `<p><b>${a.name}</b><br>${a.email}<br>Nascimento: ${a.birth_date} · Idade: ${Math.floor((Date.now() - new Date(a.birth_date)) / 31557600000)} anos<br>Verificação 18+: <b>${a.verification_status}</b><br>Indicado por: ${a.referred_by_code || '—'}</p><div class="row"><input id="nameEdit" value="${a.name}"><button id="nameSave" class="ghost">Salvar nome</button></div>`;
  $('#nameSave').onclick = async () => { await api('/api/me/profile', { method: 'POST', body: JSON.stringify({ name: $('#nameEdit').value }) }); loadMe(); };
  const r = await api('/api/referral');
  $('#referralBox').innerHTML = `<p class="big-code">${r.code}</p><p>${r.referredCount} pessoa(s) entraram com seu código.</p><div class="row"><button id="copyRef" class="primary">Copiar código</button><button id="shareRef" class="ghost">Compartilhar</button></div>`;
  $('#copyRef').onclick = async () => { await navigator.clipboard.writeText(r.code); alert('Código copiado.'); };
  $('#shareRef').onclick = async () => { if (navigator.share) await navigator.share({ text: `Entra na plataforma com meu código ${r.code}` }); else await navigator.clipboard.writeText(r.code); };
  const s = await api('/api/saved');
  $('#savedBox').innerHTML = s.posts.length ? s.posts.map(p => `<p>${p.caption || 'Post salvo'}</p>`).join('') : '<p class="muted">Nenhum post salvo ainda.</p>';
  $('#subsBox').innerHTML = homeData?.mySubscriptions.length ? homeData.mySubscriptions.map(id => `<p>Assinatura ativa — criadora #${id}</p>`).join('') : '<p class="muted">Nenhuma assinatura ativa.</p>';
}
async function loadNotifs() {
  try { const n = await api('/api/notifications'); const c = $('#bellCount'); c.hidden = n.unreadCount === 0; c.textContent = n.unreadCount; $('#notifPanel').innerHTML = '<h3>Notificações</h3>' + (n.notifications.map(x => `<p><b>${x.title}</b><br>${x.body}</p>`).join('') || '<p class="muted">Nada por aqui ainda. Assinaturas, mimos, mensagens, lives e promoções aparecem aqui.</p>') + '<button id="markSeen" class="ghost">Marcar todas como lidas</button>'; const b = $('#markSeen'); if (b) b.onclick = async () => { await api('/api/notifications/seen', { method: 'POST' }); loadNotifs(); }; } catch {}
}
function switchTab(name) {
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tabpane').forEach(p => p.hidden = p.id !== 'tab-' + name);
  if (name === 'create') loadPanel();
  if (name === 'account') loadAccount();
  if (name === 'explore' || name === 'feed') loadHome();
}
document.querySelectorAll('.nav-btn').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
const heroRegister = $('#heroRegister'); if (heroRegister) heroRegister.onclick = () => { $('#tabRegister').click(); $('#registerForm').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
const heroLogin = $('#heroLogin'); if (heroLogin) heroLogin.onclick = () => { $('#tabLogin').click(); $('#loginForm').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
const heroCreator = $('#heroCreator'); if (heroCreator) heroCreator.onclick = () => { $('#tabRegister').click(); $('#registerForm').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
const emptyCreatorBtn = $('#emptyCreatorBtn'); if (emptyCreatorBtn) emptyCreatorBtn.onclick = () => switchTab('create');
$('#exploreSort').onchange = loadHome;
$('#bellBtn').onclick = () => { const p = $('#notifPanel'); p.hidden = !p.hidden; };
$('#logoutBtn').onclick = () => { localStorage.removeItem('token'); location.reload(); };
$('#tabLogin').onclick = () => { $('#tabLogin').classList.add('active'); $('#tabRegister').classList.remove('active'); $('#loginForm').hidden = false; $('#registerForm').hidden = true; };
$('#tabRegister').onclick = () => { $('#tabRegister').classList.add('active'); $('#tabLogin').classList.remove('active'); $('#loginForm').hidden = true; $('#registerForm').hidden = false; };
$('#loginForm').onsubmit = async e => { e.preventDefault(); try { const d = await api('/api/login', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) }); token = d.token; localStorage.setItem('token', token); loadMe(); } catch (err) { $('#authMsg').textContent = err.message; } };
$('#registerForm').onsubmit = async e => { e.preventDefault(); try { const d = await api('/api/register', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) }); token = d.token; localStorage.setItem('token', token); alert('Conta criada! Seu código de indicação é ' + d.referral_code); loadMe(); } catch (err) { $('#authMsg').textContent = err.message; } };
$('#verifyForm').onsubmit = async e => {
  e.preventDefault(); const f = new FormData(e.target);
  const body = { docType: f.get('docType'), docNumber: f.get('docNumber'), docName: f.get('docName'), cpf: f.get('cpf'), docBirthDate: f.get('docBirthDate') };
  for (const k of ['docFront', 'docBack', 'selfie']) { const file = f.get(k); if (file && file.size) body[k + 'Base64'] = await fileToB64(file); }
  try { const d = await api('/api/verification', { method: 'POST', body: JSON.stringify(body) }); $('#verifyMsg').textContent = d.status === 'aprovado' ? 'Aprovado na hora! Feed liberado.' : 'Enviado para análise manual. Motivo: ' + (d.reason || ''); $('#verifyChecks').innerHTML = (d.checks || []).map(c => `<p>${c.ok ? '✓' : '✗'} ${c.label}</p>`).join(''); if (d.status === 'aprovado') loadMe(); } catch (err) { $('#verifyMsg').textContent = err.message; }
};
$('#creatorForm').onsubmit = async e => { e.preventDefault(); try { const d = await api('/api/creators', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) }); $('#creatorMsg').textContent = 'Perfil criado! ID ' + d.id; loadPanel(); loadHome(); } catch (err) { $('#creatorMsg').textContent = err.message; } };
$('#postForm').onsubmit = async e => {
  e.preventDefault(); const f = new FormData(e.target); const body = { caption: f.get('caption') }; const file = f.get('media'); if (file && file.size) body.mediaBase64 = await fileToB64(file);
  try { await api('/api/posts', { method: 'POST', body: JSON.stringify(body) }); $('#postMsg').textContent = 'Post publicado!'; loadHome(); } catch (err) { $('#postMsg').textContent = err.message; }
};
$('#chatSend').onclick = async () => { if (!currentChat) return; await api(`/api/chat/${currentChat}/message`, { method: 'POST', body: JSON.stringify({ body: $('#chatInput').value }) }); $('#chatInput').value = ''; openChat(currentChat); };
$('#ppvSend').onclick = async () => { if (!currentChat) return; await api(`/api/chat/${currentChat}/message`, { method: 'POST', body: JSON.stringify({ body: 'Conteúdo pago por mensagem', price: +$('#ppvPrice').value, ppv: true }) }); openChat(currentChat); };
$('#promoBtn').onclick = async () => { try { await api('/api/creator/promotion', { method: 'POST', body: JSON.stringify({ percent: +$('#promoPct').value }) }); $('#createMsg2').textContent = 'Promoção criada!'; } catch (e) { $('#createMsg2').textContent = e.message; } };
$('#liveBtn').onclick = async () => { try { await api('/api/creator/live', { method: 'POST', body: JSON.stringify({ title: $('#liveTitle').value, scheduledAt: $('#liveWhen').value }) }); $('#createMsg2').textContent = 'Live agendada!'; } catch (e) { $('#createMsg2').textContent = e.message; } };
$('#lgpdBtn').onclick = async () => { await api('/api/lgpd', { method: 'POST', body: JSON.stringify({ kind: $('#lgpdKind').value }) }); alert('Pedido LGPD enviado.'); };
const LEGAL = {
  termos: '<h2>Termos de uso</h2><p>Plataforma 18+. Criadoras ficam com 85% de cada venda, a taxa do Pix (12%) é paga pela plataforma e a plataforma fica com 3% líquido. Pagamento só por Pix. Conteúdo de menores é proibido. Assinaturas são por Pix e liberam após confirmação do pagamento.</p>',
  privacidade: '<h2>Privacidade</h2><p>Seus dados (nome, e-mail, CPF e documento) servem só para verificação 18+ e pagamento. Não vendemos seus dados. Você pode pedir acesso, correção ou exclusão (LGPD) na aba Conta.</p>',
  lgpd: '<h2>LGPD</h2><p>Você pode pedir acesso, correção ou exclusão dos seus dados na aba Conta. Pedidos vão para a moderação.</p>',
  moderacao: '<h2>Moderação e denúncias</h2><p>Denuncie posts e perfis pelo botão Denunciar. A moderação analisa verificações, denúncias e pedidos LGPD, e pode remover conteúdo ou perfil.</p>'
};
document.querySelectorAll('[data-legal]').forEach(a => a.onclick = e => { e.preventDefault(); $('#legalBody').innerHTML = LEGAL[a.dataset.legal] || ''; $('#legalModal').hidden = false; });
$('#legalClose').onclick = () => $('#legalModal').hidden = true;
if (token) loadMe().catch(() => { localStorage.removeItem('token'); token = ''; });
