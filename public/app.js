let token = localStorage.getItem('token') || '';
let meData = null, homeData = null, currentChat = null;
let exploreCategory = 'Todas';
let currentCreator = null, creatorFilter = 'Todos', creatorTab = 'posts';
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
const esc = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const avatar = (name, cls) => `<div class="avatar${cls ? ' ' + cls : ''}">${esc((name || '?')[0])}</div>`;
const seal = `<span class="verified-seal" title="Verificada">&#10003;</span>`;
const lockSvg = `<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`;
const heartSvg = `<svg viewBox="0 0 24 24"><path d="M12 20.5C7 16.5 3 13.3 3 9.3 3 6.4 5.2 4.5 7.7 4.5c1.7 0 3.3.9 4.3 2.4 1-1.5 2.6-2.4 4.3-2.4 2.5 0 4.7 1.9 4.7 4.8 0 4-4 7.2-9 11.2z"/></svg>`;
const commentSvg = `<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-8 8H4l2.3-2.9A8 8 0 1 1 21 12z"/></svg>`;
const saveSvg = `<svg viewBox="0 0 24 24"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z"/></svg>`;
const fmtDate = iso => { try { return new Date(iso).toLocaleDateString('pt-BR'); } catch { return ''; } };
const brl = v => 'R$ ' + Number(v).toFixed(2).replace('.', ',');
function lockedBlock(creatorId, label) {
  return `<div class="locked-media"><div class="locked-p">P</div><div class="lock">${lockSvg}</div><p>${label || 'Conteúdo bloqueado — assine para desbloquear'}</p><button class="primary" data-sub="${creatorId}">Assinar por Pix</button></div>`;
}
function showPix(p) {
  $('#pixAmount').textContent = `Valor: ${brl(p.amount)} — criadora recebe ${brl(p.creator_share)} (85%).`;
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
  $('#liveBanner').innerHTML = homeData.creators.filter(c => c.live).map(c => `<div class="card">&#128308; <b>${esc(c.name)}</b> está ao vivo agora</div>`).join('');
  homeData.posts.forEach(p => {
    const sub = homeData.mySubscriptions.includes(p.creatorId);
    const div = document.createElement('div'); div.className = 'post-card';
    const media = !p.media_url ? '' : sub
      ? (p.media_type === 'video' ? `<video class="post-media" src="${p.media_url}" controls></video>` : `<img class="post-media" src="${p.media_url}">`)
      : lockedBlock(p.creator_id);
    div.innerHTML = `<div class="post-head">${avatar(p.creatorName)}<div><div class="post-name">${esc(p.creatorName)} ${seal}</div><div class="post-handle">@${esc(p.creatorUsername)}</div></div><span class="post-date">${fmtDate(p.created_at)}</span></div><p>${esc(p.caption || '')}</p>${media}${sub ? '' : '<p class="muted small">Assine para ver sem bloqueio</p>'}<div class="post-actions"><button class="action-btn${p.liked ? ' liked' : ''}" data-like="${p.id}">${heartSvg} Curtir</button><button class="action-btn" data-comment="${p.creator_id}">${commentSvg} Comentar</button><button class="action-btn" data-save="${p.id}">${saveSvg} ${p.saved ? 'Salvo' : 'Salvar'}</button><button class="action-btn" data-report="${p.id}">Denunciar</button></div>`;
    feed.appendChild(div);
  });
  feed.querySelectorAll('[data-like]').forEach(b => b.onclick = async () => { await api(`/api/posts/${b.dataset.like}/like`, { method: 'POST' }); loadHome(); });
  feed.querySelectorAll('[data-save]').forEach(b => b.onclick = async () => { await api(`/api/posts/${b.dataset.save}/save`, { method: 'POST' }); loadHome(); });
  feed.querySelectorAll('[data-comment]').forEach(b => b.onclick = () => openChat(+b.dataset.comment));
  feed.querySelectorAll('[data-report]').forEach(b => b.onclick = async () => { await api('/api/report', { method: 'POST', body: JSON.stringify({ targetType: 'post', targetId: +b.dataset.report, reason: 'Conteúdo impróprio' }) }); alert('Denúncia enviada para moderação.'); });
  feed.querySelectorAll('[data-sub]').forEach(b => b.onclick = async () => { try { const p = await api('/api/subscribe', { method: 'POST', body: JSON.stringify({ creatorId: +b.dataset.sub, plan: 'Mensal' }) }); showPix(p); } catch (e) { alert(e.message); } });
  const ex = $('#exploreList'); ex.innerHTML = '';
  const sort = $('#exploreSort').value;
  let { creators } = await api('/api/explore?sort=' + sort);
  if (exploreCategory !== 'Todas') creators = creators.filter(c => (c.category || 'Lifestyle') === exploreCategory);
  $('#exploreEmpty').hidden = creators.length > 0;
  creators.forEach(c => {
    const div = document.createElement('div'); div.className = 'creator-card';
    div.innerHTML = `<div class="post-head">${avatar(c.name)}<div><div class="post-name"><a href="#" data-profile="${c.id}" style="color:inherit">${esc(c.name)}</a> ${seal}</div><div class="post-handle">@${esc(c.username)} · ${esc(c.category)}</div></div><span class="post-date"><span class="price">${brl(c.price)}/mês</span></span></div><p>${esc(c.tagline || c.bio || '')}</p><p>${c.promoPercent ? `<span class="promo">-${c.promoPercent}% HOJE</span> ` : ''}${c.originalPrice !== c.price ? `<s class="muted">${brl(c.originalPrice)}</s> ` : ''}${c.subsCount} assinantes</p><div class="row">${c.isMine ? `<button class="primary" data-manage="${c.id}">Gerenciar meu perfil</button><button class="ghost" data-profile-btn="${c.id}">Ver meu perfil</button>` : `<button class="primary" data-sub="${c.id}">Assinar por Pix</button><button class="ghost" data-tip="${c.id}">Mimo</button><button class="ghost" data-chat="${c.id}">Mensagem</button>`}</div>`;
    ex.appendChild(div);
  });
  ex.querySelectorAll('[data-profile]').forEach(a => a.onclick = e => { e.preventDefault(); openCreator(+a.dataset.profile); });
  ex.querySelectorAll('[data-profile-btn]').forEach(b => b.onclick = () => openCreator(+b.dataset.profileBtn));
  ex.querySelectorAll('[data-manage]').forEach(b => b.onclick = () => { switchTab('create'); loadPanel(); });
  ex.querySelectorAll('[data-sub]').forEach(b => b.onclick = async () => { try { const p = await api('/api/subscribe', { method: 'POST', body: JSON.stringify({ creatorId: +b.dataset.sub, plan: 'Mensal' }) }); showPix(p); } catch (e) { alert(e.message); } });
  ex.querySelectorAll('[data-tip]').forEach(b => b.onclick = async () => { const v = prompt('Valor do mimo (mín. R$ 10):', '10'); if (!v) return; try { const p = await api('/api/tip', { method: 'POST', body: JSON.stringify({ creatorId: +b.dataset.tip, amount: +v }) }); showPix(p); } catch (e) { alert(e.message); } });
  ex.querySelectorAll('[data-chat]').forEach(b => b.onclick = () => openChat(+b.dataset.chat));
}
function creatorPosts(c) { return (homeData?.posts || []).filter(p => p.creator_id === c.id || p.creatorId === c.id); }
function openCreator(id) {
  const c = (homeData?.creators || []).find(x => x.id === id);
  if (!c) return;
  currentCreator = c; creatorFilter = 'Todos'; creatorTab = 'posts';
  renderCreatorProfile();
  document.querySelectorAll('.tabpane').forEach(p => p.hidden = true);
  $('#creatorView').hidden = false;
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  window.scrollTo({ top: 0 });
}
function renderCreatorProfile() {
  const c = currentCreator; if (!c) return;
  const sub = homeData.mySubscriptions.includes(c.id);
  const posts = creatorPosts(c);
  const photos = posts.filter(p => p.media_type !== 'video').length;
  const videos = posts.filter(p => p.media_type === 'video').length;
  const paid = posts.filter(p => !sub).length;
  const bio = c.bio || c.tagline || '';
  const bioShort = bio.length > 120;
  const plans = [
    { name: '1 mês', plan: 'Mensal', price: c.price },
    { name: '3 meses', plan: 'Trimestral', price: +(c.price * 3).toFixed(2) },
    { name: '12 meses', plan: 'Anual', price: +(c.price * 12).toFixed(2) },
  ];
  let grid = posts.slice();
  if (creatorFilter === 'Fotos') grid = grid.filter(p => p.media_type !== 'video');
  if (creatorFilter === 'Vídeos') grid = grid.filter(p => p.media_type === 'video');
  if (creatorFilter === 'Pagos') grid = grid.filter(p => !sub);
  const gridHtml = grid.length ? grid.map(p => {
    if (!p.media_url) return `<div class="grid-item"><div class="locked-mini"><span class="mini-p">P</span>${lockSvg}</div></div>`;
    if (sub) return `<div class="grid-item">${p.media_type === 'video' ? `<video src="${p.media_url}" controls></video>` : `<img src="${p.media_url}">`}</div>`;
    return `<div class="grid-item"><div class="locked-mini"><span class="mini-p">P</span>${lockSvg}</div></div>`;
  }).join('') : '<p class="muted">Nenhum conteúdo nesse filtro ainda.</p>';
  const listHtml = posts.length ? posts.map(p => {
    const media = !p.media_url ? '' : sub
      ? (p.media_type === 'video' ? `<video class="post-media" src="${p.media_url}" controls></video>` : `<img class="post-media" src="${p.media_url}">`)
      : lockedBlock(c.id);
    return `<div class="post-card"><p>${esc(p.caption || '')}</p>${media}<div class="post-actions"><button class="action-btn" data-like="${p.id}">${heartSvg} Curtir</button><button class="action-btn" data-save="${p.id}">${saveSvg} Salvar</button></div></div>`;
  }).join('') : '<p class="muted">Nenhuma postagem ainda.</p>';
  $('#creatorProfile').innerHTML = `<div class="creator-profile">
    <div class="cover"><div class="cover-p">P</div></div>
    <div class="creator-head">
      ${avatar(c.name, 'lg')}
      <div class="creator-name">${esc(c.name)} ${seal}</div>
      <div class="post-handle">@${esc(c.username)} · ${esc(c.category)}</div>
      <p class="creator-bio">${esc(bioShort ? bio.slice(0, 120) + '…' : bio)} ${bioShort ? `<button class="read-more" id="bioMore">Ler mais</button>` : ''}</p>
      <div class="counters"><span>&#128247; <b>${photos}</b> fotos</span><span>&#127909; <b>${videos}</b> vídeos</span><span>&#128274; <b>${paid}</b> postagens pagas</span><span>&#9829; <b>${c.subsCount}</b> assinantes</span></div>
      ${c.isMine ? `<button class="plan-btn" data-manage-profile="${c.id}"><span>Gerenciar meu perfil</span><span class="plan-price">Criadora</span></button>`
        : plans.map(pl => `<button class="plan-btn" data-plan="${pl.plan}" data-creator="${c.id}"><span>${pl.name}${c.promoPercent ? ` · -${c.promoPercent}%` : ''}</span><span class="plan-price">${brl(pl.price)}</span></button>`).join('')}
      ${c.isMine ? '' : `<div class="row"><button class="ghost" data-tip-profile="${c.id}">Enviar mimo</button><button class="ghost" data-chat-profile="${c.id}">Enviar mensagem</button></div>`}
    </div>
    <div class="profile-tabs"><button class="tab${creatorTab === 'posts' ? ' active' : ''}" data-ptab="posts">Postagens</button><button class="tab${creatorTab === 'media' ? ' active' : ''}" data-ptab="media">Mídias</button></div>
    <div class="filter-row">${['Todos', 'Fotos', 'Vídeos', 'Pagos'].map(f => `<button class="filter-pill${creatorFilter === f ? ' active' : ''}" data-filter="${f}">${f}</button>`).join('')}</div>
    ${creatorTab === 'posts' ? `<div>${listHtml}</div>` : `<div class="media-grid">${gridHtml}</div>`}
  </div>`;
  const bioBtn = $('#bioMore');
  if (bioBtn) bioBtn.onclick = () => { const el = bioBtn.parentElement; el.innerHTML = esc(bio); };
  document.querySelectorAll('[data-ptab]').forEach(b => b.onclick = () => { creatorTab = b.dataset.ptab; renderCreatorProfile(); });
  document.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => { creatorFilter = b.dataset.filter; renderCreatorProfile(); });
  document.querySelectorAll('[data-plan]').forEach(b => b.onclick = async () => { try { const p = await api('/api/subscribe', { method: 'POST', body: JSON.stringify({ creatorId: +b.dataset.creator, plan: b.dataset.plan }) }); showPix(p); } catch (e) { alert(e.message); } });
  document.querySelectorAll('[data-manage-profile]').forEach(b => b.onclick = () => { switchTab('create'); loadPanel(); });
  document.querySelectorAll('[data-tip-profile]').forEach(b => b.onclick = async () => { const v = prompt('Valor do mimo (mín. R$ 10):', '10'); if (!v) return; try { const p = await api('/api/tip', { method: 'POST', body: JSON.stringify({ creatorId: +b.dataset.tipProfile, amount: +v }) }); showPix(p); } catch (e) { alert(e.message); } });
  document.querySelectorAll('[data-chat-profile]').forEach(b => b.onclick = () => openChat(+b.dataset.chatProfile));
  document.querySelectorAll('#creatorProfile [data-like]').forEach(b => b.onclick = async () => { await api(`/api/posts/${b.dataset.like}/like`, { method: 'POST' }); loadHome(); renderCreatorProfile(); });
  document.querySelectorAll('#creatorProfile [data-save]').forEach(b => b.onclick = async () => { await api(`/api/posts/${b.dataset.save}/save`, { method: 'POST' }); loadHome(); renderCreatorProfile(); });
  document.querySelectorAll('#creatorProfile [data-sub]').forEach(b => b.onclick = async () => { try { const p = await api('/api/subscribe', { method: 'POST', body: JSON.stringify({ creatorId: +b.dataset.sub, plan: 'Mensal' }) }); showPix(p); } catch (e) { alert(e.message); } });
}
async function openChat(id) {
  currentChat = id; switchTab('chat');
  const d = await api('/api/chat/' + id);
  $('#chatBox').hidden = false; $('#chatTitle').textContent = d.creator.name;
  $('#chatMsgs').innerHTML = d.messages.map(m => `<div class="chat-msg"><b>${m.sender_id === meData.account.id ? 'Você' : esc(d.creator.name)}:</b> ${m.body === null ? '&#128274; Conteúdo pago — pague para desbloquear' : esc(m.body)} ${m.price > 0 && !m.unlocked && m.sender_id !== meData.account.id ? `<button class="ghost" data-unlock="${m.id}">Desbloquear ${brl(m.price)}</button>` : ''}</div>`).join('') || '<p class="muted">Nenhuma conversa ainda.</p>';
  $('#chatList').innerHTML = '';
  document.querySelectorAll('[data-unlock]').forEach(b => b.onclick = async () => { try { const p = await api(`/api/chat/message/${b.dataset.unlock}/unlock`, { method: 'POST' }); showPix(p); } catch (e) { alert(e.message); } });
}
async function loadPanel() {
  try {
    const p = await api('/api/creator/panel');
    $('#panelBox').innerHTML = `<p>Saldo disponível: <b class="price">${brl(p.balance)}</b> · Total ganho: ${brl(p.totalEarned)}</p><p class="muted small">Você fica com 85% de cada venda.</p><div class="row"><input id="wdAmount" type="number" min="10" placeholder="Valor do saque (R$)"><input id="wdPix" placeholder="Sua chave Pix" value="${p.pixKey || ''}"></div><button id="wdBtn" class="primary">Solicitar saque via Pix</button><p class="muted small">Pendente — o Pix será enviado manualmente. A chave Pix só aparece aqui, no painel da criadora — nunca na conta de fã.</p>${p.withdrawals && p.withdrawals.length ? `<ul class="wd-list">${p.withdrawals.map(w => `<li><span>${brl(w.amount)}</span><span class="wd-status ${w.status}">${WD_LABEL[w.status] || w.status}</span></li>`).join('')}</ul>` : ''}`;
    $('#wdBtn').onclick = async () => { try { const r = await api('/api/creator/withdraw', { method: 'POST', body: JSON.stringify({ amount: +$('#wdAmount').value, pixKey: $('#wdPix').value }) }); alert('Pedido de saque registrado. Status: pendente — o Pix será enviado manualmente.'); loadPanel(); } catch (e) { alert(e.message); } };
  } catch { $('#panelBox').innerHTML = '<p class="muted">Crie seu perfil para ver saldo, ganhos e saques aqui.</p>'; }
}
async function loadAccount() {
  const a = meData.account;
  $('#profileBox').innerHTML = `<p><b>${esc(a.name)}</b><br>${esc(a.email)}<br>Nascimento: ${esc(a.birth_date)} · Idade: ${Math.floor((Date.now() - new Date(a.birth_date)) / 31557600000)} anos<br>Verificação 18+: <b>${esc(a.verification_status)}</b><br>Indicado por: ${esc(a.referred_by_code || '—')}</p><div class="row"><input id="nameEdit" value="${esc(a.name)}"><button id="nameSave" class="ghost">Salvar nome</button></div>`;
  $('#nameSave').onclick = async () => { await api('/api/me/profile', { method: 'POST', body: JSON.stringify({ name: $('#nameEdit').value }) }); loadMe(); };
  const r = await api('/api/referral');
  $('#referralBox').innerHTML = `<p class="big-code">${esc(r.code)}</p><p>${r.referredCount} pessoa(s) entraram com seu código.</p><div class="row"><button id="copyRef" class="primary">Copiar código</button><button id="shareRef" class="ghost">Compartilhar</button></div>`;
  $('#copyRef').onclick = async () => { await navigator.clipboard.writeText(r.code); alert('Código copiado.'); };
  $('#shareRef').onclick = async () => { if (navigator.share) await navigator.share({ text: `Entra na plataforma com meu código ${r.code}` }); else await navigator.clipboard.writeText(r.code); };
  const s = await api('/api/saved');
  $('#savedBox').innerHTML = s.posts.length ? s.posts.map(p => `<p>${esc(p.caption || 'Post salvo')}</p>`).join('') : '<p class="muted">Nenhum post salvo ainda.</p>';
  $('#subsBox').innerHTML = homeData?.mySubscriptions.length ? homeData.mySubscriptions.map(id => `<p>Assinatura ativa — criadora #${id}</p>`).join('') : '<p class="muted">Nenhuma assinatura ativa.</p>';
}
async function loadNotifs() {
  try { const n = await api('/api/notifications'); const c = $('#bellCount'); c.hidden = n.unreadCount === 0; c.textContent = n.unreadCount; $('#notifPanel').innerHTML = '<h3>Notificações</h3>' + (n.notifications.map(x => `<p><b>${esc(x.title)}</b><br>${esc(x.body)}</p>`).join('') || '<p class="muted">Nada por aqui ainda. Assinaturas, mimos, mensagens, lives e promoções aparecem aqui.</p>') + '<button id="markSeen" class="ghost">Marcar todas como lidas</button>'; const b = $('#markSeen'); if (b) b.onclick = async () => { await api('/api/notifications/seen', { method: 'POST' }); loadNotifs(); }; } catch {}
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
const loadMoreBtn = $('#loadMoreBtn'); if (loadMoreBtn) loadMoreBtn.onclick = () => loadHome();
const forgotLink = $('#forgotLink'); if (forgotLink) forgotLink.onclick = () => { $('#authMsg').textContent = 'Para recuperar a senha, fale com o suporte da plataforma.'; };
const creatorBack = $('#creatorBack'); if (creatorBack) creatorBack.onclick = () => switchTab('explore');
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
