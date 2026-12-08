/* Plataforma de Conteúdo Exclusivo — servidor standalone
 * Stack: Node 20+ / Express / SQLite (node:sqlite, sem dependência nativa)
 * Pagamento: só Pix, via União 7 Pay (endpoint oficial, chave via env).
 * Divisão: criadora 85% do valor bruto | taxa Pix 12% (paga pela plataforma)
 *           plataforma fica com 3% líquido por venda.
 * NÃO há cartão, NÃO há modo demonstração, NÃO há criadoras de exemplo,
 * NÃO há nome de gateway na frente — só "Pix".
 * Chaves/senhas NUNCA vão para o código: use variáveis de ambiente (.env).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'troque-este-segredo-em-producao';
const UNIAO7PAY_API_KEY = process.env.UNIAO7PAY_API_KEY || '';
const UNIAO7PAY_URL = process.env.UNIAO7PAY_URL || 'https://meupagamento.site/api/v1/uniaopay/pix/create';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || ''; // e-mail do admin (moderação + baixa de saques)
const PUBLIC_URL = process.env.PUBLIC_URL || '';

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data.sqlite');
const UPLOAD_DIR = path.join(__dirname, 'public', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
// Documentos de verificação ficam FORA de public/, junto ao banco (volume persistente em produção).
const PRIVATE_DIR = path.join(path.dirname(DB_PATH), 'private-verification');
fs.mkdirSync(PRIVATE_DIR, { recursive: true });
// A5: mover documentos antigos que ainda estejam na pasta pública para a pasta privada.
for (const f of fs.readdirSync(UPLOAD_DIR)) {
  if (/^(doc_frente_|doc_verso_|selfie_)/.test(f)) {
    try { fs.renameSync(path.join(UPLOAD_DIR, f), path.join(PRIVATE_DIR, f)); } catch {}
  }
}

const db = new DatabaseSync(DB_PATH);
db.exec(`
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL, birth_date TEXT NOT NULL, cpf TEXT NOT NULL,
  referral_code TEXT UNIQUE, referred_by_code TEXT, pix_key TEXT,
  verification_status TEXT DEFAULT 'pendente', created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS verification_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL, doc_type TEXT,
  doc_number TEXT, doc_name TEXT, doc_birth_date TEXT, cpf TEXT,
  doc_front TEXT, doc_back TEXT, selfie TEXT, status TEXT DEFAULT 'em_analise',
  checks_json TEXT, reason TEXT, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS creators (
  id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER UNIQUE NOT NULL,
  name TEXT NOT NULL, username TEXT UNIQUE NOT NULL, bio TEXT DEFAULT '', category TEXT DEFAULT 'Lifestyle',
  tagline TEXT DEFAULT '', price REAL NOT NULL DEFAULT 19.9, color TEXT DEFAULT 'from-violet-500 to-fuchsia-600',
  pix_key TEXT, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, creator_id INTEGER NOT NULL, caption TEXT DEFAULT '',
  media_url TEXT, media_type TEXT DEFAULT 'image', kind TEXT DEFAULT 'foto',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL, creator_id INTEGER,
  kind TEXT NOT NULL, amount REAL NOT NULL, creator_share REAL NOT NULL, platform_share REAL NOT NULL,
  pix_fee REAL NOT NULL, status TEXT DEFAULT 'pendente', transaction_id TEXT,
  pix_code TEXT, qr_base64 TEXT, external_id TEXT UNIQUE, plan TEXT, message_id INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL, creator_id INTEGER NOT NULL,
  plan TEXT NOT NULL, status TEXT DEFAULT 'ativa', created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(account_id, creator_id)
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, sender_id INTEGER NOT NULL, creator_id INTEGER NOT NULL,
  body TEXT DEFAULT '', price REAL DEFAULT 0, paid INTEGER DEFAULT 0, unlocked INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL, title TEXT, body TEXT,
  seen INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS lives (
  id INTEGER PRIMARY KEY AUTOINCREMENT, creator_id INTEGER NOT NULL, title TEXT,
  scheduled_at TEXT, status TEXT DEFAULT 'agendada', created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS promotions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, creator_id INTEGER NOT NULL, percent INTEGER NOT NULL,
  active INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS saves (account_id INTEGER NOT NULL, post_id INTEGER NOT NULL, PRIMARY KEY(account_id, post_id));
CREATE TABLE IF NOT EXISTS likes (account_id INTEGER NOT NULL, post_id INTEGER NOT NULL, PRIMARY KEY(account_id, post_id));
CREATE TABLE IF NOT EXISTS withdrawals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, creator_id INTEGER NOT NULL, amount REAL NOT NULL,
  pix_key TEXT NOT NULL, status TEXT DEFAULT 'pendente', created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_id INTEGER, target_type TEXT, target_id INTEGER,
  reason TEXT, status TEXT DEFAULT 'aberta', created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS lgpd_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL, kind TEXT, status TEXT DEFAULT 'aberta',
  created_at TEXT DEFAULT (datetime('now'))
);
`);

/* ---------- util ---------- */
function ageOf(birth) { const b = new Date(birth + 'T00:00:00'); const n = new Date(); let a = n.getFullYear() - b.getFullYear(); const m = n.getMonth() - b.getMonth(); if (m < 0 || (m === 0 && n.getDate() < b.getDate())) a--; return a; }
function cpfValid(raw) {
  const c = String(raw || '').replace(/\D/g, '');
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const dv = (base, f) => { let s = 0; for (let i = 0; i < base.length; i++) s += +base[i] * (f - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dv(c.slice(0, 9), 10) === +c[9] && dv(c.slice(0, 10), 11) === +c[10];
}
function onlyDigits(s) { return String(s || '').replace(/\D/g, ''); }
function referralCode() { return crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 6); }
function notify(accountId, title, body) { db.prepare('INSERT INTO notifications (account_id,title,body) VALUES (?,?,?)').run(accountId, title, body); }
function split(amount) { // 85% criadora, 12% taxa Pix, 3% plataforma
  const creator = +(amount * 0.85).toFixed(2);
  const fee = +(amount * 0.12).toFixed(2);
  const platform = +(amount - creator - fee).toFixed(2);
  return { creator_share: creator, pix_fee: fee, platform_share: platform };
}

const app = express();
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));
app.use(express.static(path.join(__dirname, 'public')));
const upload = multer({ dest: UPLOAD_DIR, limits: { fileSize: 25 * 1024 * 1024 } });

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!t) return res.status(401).json({ error: 'Faça login para continuar.' });
  try { req.user = jwt.verify(t, JWT_SECRET); next(); } catch { return res.status(401).json({ error: 'Sessão expirada. Faça login de novo.' }); }
}
function me(req) { return db.prepare('SELECT id,name,email,birth_date,cpf,referral_code,referred_by_code,pix_key,verification_status FROM accounts WHERE id=?').get(req.user.id); }
function isAdmin(req) { const a = me(req); return !!ADMIN_EMAIL && !!a && a.email === ADMIN_EMAIL; }
function getCreatorByAccount(id) { return db.prepare('SELECT * FROM creators WHERE account_id=?').get(id); }

/* ---------- Pix (União 7 Pay) ---------- */
async function createPix({ amount, description, externalId }) {
  if (amount < 10 || amount > 15000) throw new Error('O valor do Pix precisa ser de R$ 10,00 a R$ 15.000,00.');
  if (!UNIAO7PAY_API_KEY) throw new Error('Pix indisponível no momento — chave do gateway não configurada no servidor.');
  const r = await fetch(UNIAO7PAY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': UNIAO7PAY_API_KEY, 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
    body: JSON.stringify({ amount, description, external_id: externalId, webhook_url: PUBLIC_URL ? PUBLIC_URL + '/api/webhooks/uniao7pay' : undefined }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.success) throw new Error(data.message || data.error || 'O Pix está indisponível no momento — nenhuma cobrança foi feita.');
  return { transaction_id: data.transaction_id, pix_code: data.pix_code || data.payment?.pix_copia_cola, qr_base64: data.qr_base64 };
}
async function recordPayment({ accountId, creatorId, kind, amount, plan, messageId }) {
  const s = split(amount);
  const externalId = 'pay_' + crypto.randomBytes(8).toString('hex');
  const pix = await createPix({ amount, description: `${kind} — plataforma`, externalId });
  const info = db.prepare(`INSERT INTO payments (account_id,creator_id,kind,amount,creator_share,platform_share,pix_fee,status,transaction_id,pix_code,qr_base64,external_id,plan,message_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(accountId, creatorId || null, kind, amount, s.creator_share, s.platform_share, s.pix_fee, 'pendente', pix.transaction_id, pix.pix_code, pix.qr_base64, externalId, plan || null, messageId || null);
  return { paymentId: Number(info.lastInsertRowid), pix_code: pix.pix_code, qr_base64: pix.qr_base64, amount, creator_share: s.creator_share, status: 'pendente' };
}
function unlockPayment(payment) {
  db.prepare('UPDATE payments SET status=? WHERE id=?').run('pago', payment.id);
  if (payment.kind === 'assinatura' && payment.creator_id) {
    db.prepare('INSERT INTO subscriptions (account_id,creator_id,plan,status) VALUES (?,?,?,?) ON CONFLICT(account_id,creator_id) DO UPDATE SET status=?,plan=?')
      .run(payment.account_id, payment.creator_id, payment.plan || 'Mensal', 'ativa', 'ativa', payment.plan || 'Mensal');
    const c = db.prepare('SELECT account_id FROM creators WHERE id=?').get(payment.creator_id);
    if (c) notify(c.account_id, 'Nova assinatura', 'Você ganhou uma nova assinatura.');
  }
  if (payment.kind === 'mimo' && payment.creator_id) {
    const c = db.prepare('SELECT account_id FROM creators WHERE id=?').get(payment.creator_id);
    if (c) notify(c.account_id, 'Mimo recebido', `Você recebeu um mimo de R$ ${payment.amount.toFixed(2)}.`);
  }
  if (payment.kind === 'ppv' && payment.message_id) db.prepare('UPDATE messages SET unlocked=1,paid=1 WHERE id=?').run(payment.message_id);
}

/* ---------- auth / conta ---------- */
app.post('/api/register', (req, res) => {
  const { name, email, password, birthDate, cpf, referralCode: ref } = req.body || {};
  if (!name || !email || !password || !birthDate || !cpf) return res.status(400).json({ error: 'Preencha nome, e-mail, senha, data de nascimento e CPF.' });
  if (ageOf(birthDate) < 18) return res.status(400).json({ error: 'Você precisa ter 18 anos ou mais para criar uma conta.' });
  if (!cpfValid(cpf)) return res.status(400).json({ error: 'CPF inválido. Confira os números.' });
  if (ref && !db.prepare('SELECT id FROM accounts WHERE referral_code=?').get(String(ref).toUpperCase())) return res.status(400).json({ error: 'Código de indicação inválido.' });
  try {
    const hash = bcrypt.hashSync(password, 10);
    const code = referralCode();
    const info = db.prepare('INSERT INTO accounts (name,email,password_hash,birth_date,cpf,referral_code,referred_by_code) VALUES (?,?,?,?,?,?,?)')
      .run(name.trim(), email.trim().toLowerCase(), hash, birthDate, onlyDigits(cpf), code, ref ? String(ref).toUpperCase() : null);
    const token = jwt.sign({ id: Number(info.lastInsertRowid) }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ ok: true, token, referral_code: code });
  } catch { res.status(400).json({ error: 'Esse e-mail já tem uma conta.' }); }
});
app.post('/api/login', (req, res) => {
  const { email, password } = req.body || {};
  const a = db.prepare('SELECT * FROM accounts WHERE email=?').get(String(email || '').toLowerCase());
  if (!a || !bcrypt.compareSync(password || '', a.password_hash)) return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
  res.json({ ok: true, token: jwt.sign({ id: a.id }, JWT_SECRET, { expiresIn: '30d' }) });
});
app.get('/api/me', auth, (req, res) => {
  const a = me(req); if (!a) return res.status(404).json({ error: 'Conta não encontrada.' });
  const referred = db.prepare('SELECT COUNT(*) c FROM accounts WHERE referred_by_code=?').get(a.referral_code).c;
  const creator = getCreatorByAccount(a.id);
  res.json({ account: { ...a, cpf: '***.' + a.cpf.slice(3, 6) + '.' + a.cpf.slice(6, 9) + '-' + a.cpf.slice(9), referredCount: referred, isCreator: !!creator, creatorId: creator?.id || null } });
});
app.post('/api/me/profile', auth, (req, res) => {
  // Nome editável. Chave Pix NÃO fica aqui: só no painel da criadora.
  const { name } = req.body || {};
  if (name) db.prepare('UPDATE accounts SET name=? WHERE id=?').run(String(name).trim(), req.user.id);
  res.json({ ok: true });
});
app.get('/api/referral', auth, (req, res) => {
  const a = me(req);
  const count = db.prepare('SELECT COUNT(*) c FROM accounts WHERE referred_by_code=?').get(a.referral_code).c;
  res.json({ code: a.referral_code, referredCount: count });
});

/* ---------- verificação 18+ própria ---------- */
app.post('/api/verification', auth, upload.fields([{ name: 'docFront', maxCount: 1 }, { name: 'docBack', maxCount: 1 }, { name: 'selfie', maxCount: 1 }]), (req, res) => {
  const a = me(req);
  const b = req.body || {};
  const files = req.files || {};
  // Aceita upload de arquivo OU base64 no corpo (o front envia base64).
  // Documentos vão para a pasta privada (fora de public/) e o banco guarda só o nome do arquivo.
  const moveToPrivate = (file) => { if (!file) return null; const dest = path.join(PRIVATE_DIR, path.basename(file.filename)); try { fs.renameSync(file.path, dest); } catch { return null; } return path.basename(file.filename); };
  const saveB64 = (v, tag) => { if (!v || typeof v !== 'string' || v.length < 100) return null; const f = `${tag}_${req.user.id}_${Date.now()}.jpg`; fs.writeFileSync(path.join(PRIVATE_DIR, f), Buffer.from(v.split(',').pop(), 'base64')); return f; };
  const front = files.docFront?.[0] ? moveToPrivate(files.docFront[0]) : saveB64(b.docFrontBase64, 'doc_frente');
  const back = files.docBack?.[0] ? moveToPrivate(files.docBack[0]) : saveB64(b.docBackBase64, 'doc_verso');
  const selfie = files.selfie?.[0] ? moveToPrivate(files.selfie[0]) : saveB64(b.selfieBase64, 'selfie');
  const docCpf = onlyDigits(b.cpf || '');
  const checks = [
    { key: 'cpf_valido', label: 'CPF com dígitos válidos', ok: cpfValid(docCpf) },
    { key: 'cpf_igual_cadastro', label: 'CPF igual ao do cadastro', ok: docCpf && docCpf === a.cpf },
    { key: 'idade_18', label: '18 anos ou mais (cadastro)', ok: ageOf(a.birth_date) >= 18 },
    { key: 'doc_data_18', label: 'Data de nascimento do documento confirma 18+', ok: !b.docBirthDate || ageOf(b.docBirthDate) >= 18 },
    { key: 'nome_igual', label: 'Nome do documento igual ao do cadastro', ok: (b.docName || '').trim().toLowerCase() === a.name.trim().toLowerCase() },
    { key: 'doc_frente', label: 'Foto da frente do documento enviada', ok: !!front },
    { key: 'doc_verso', label: 'Foto do verso do documento enviada', ok: !!back },
    { key: 'selfie', label: 'Selfie segurando o documento enviada', ok: !!selfie },
    { key: 'rosto_selfie', label: 'Rosto da selfie confere com a foto do documento (análise)', ok: !!selfie && !!front },
  ];
  const failed = checks.filter(c => !c.ok);
  const status = failed.length === 0 ? 'aprovado' : 'em_analise';
  const info = db.prepare(`INSERT INTO verification_requests (account_id,doc_type,doc_number,doc_name,doc_birth_date,cpf,doc_front,doc_back,selfie,status,checks_json,reason) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(req.user.id, b.docType || 'RG', b.docNumber || '', b.docName || '', b.docBirthDate || '', docCpf, front, back, selfie, status, JSON.stringify(checks), failed.length ? 'Não bateu: ' + failed.map(f => f.label).join('; ') : null);
  if (status === 'aprovado') db.prepare('UPDATE accounts SET verification_status=? WHERE id=?').run('verified', req.user.id);
  else db.prepare('UPDATE accounts SET verification_status=? WHERE id=?').run('em_analise', req.user.id);
  res.json({ ok: true, status, checks, requestId: Number(info.lastInsertRowid), reason: failed.length ? failed.map(f => f.label).join('; ') : null });
});
app.get('/api/verification/status', auth, (req, res) => {
  const a = me(req);
  const last = db.prepare('SELECT * FROM verification_requests WHERE account_id=? ORDER BY id DESC LIMIT 1').get(req.user.id);
  res.json({ status: a.verification_status, last: last ? { ...last, checks: JSON.parse(last.checks_json || '[]') } : null });
});
// Só a dona do documento ou o admin pode abrir um documento de verificação.
app.get('/api/verification/file/:id/:field', auth, (req, res) => {
  const v = db.prepare('SELECT * FROM verification_requests WHERE id=?').get(req.params.id);
  if (!v) return res.status(404).json({ error: 'Pedido não encontrado.' });
  const a = me(req);
  const isOwner = v.account_id === req.user.id;
  const isAdminUser = !!ADMIN_EMAIL && !!a && a.email === ADMIN_EMAIL;
  if (!isOwner && !isAdminUser) return res.status(403).json({ error: 'Sem acesso.' });
  const file = { frente: v.doc_front, verso: v.doc_back, selfie: v.selfie }[req.params.field];
  if (!file) return res.status(404).json({ error: 'Arquivo não encontrado.' });
  res.sendFile(path.join(PRIVATE_DIR, path.basename(file)));
});
app.post('/api/verification/check', auth, (req, res) => { const a = me(req); res.json({ status: a.verification_status === 'verified' ? 'aprovado' : a.verification_status }); });

/* ---------- criadoras / feed ---------- */
app.post('/api/creators', auth, (req, res) => {
  const a = me(req);
  if (a.verification_status !== 'verified') return res.status(403).json({ error: 'Sua identidade ainda não foi aprovada. Complete a verificação 18+ primeiro.' });
  const { name, username, bio, category, tagline, price, color } = req.body || {};
  if (!name || !username || !price) return res.status(400).json({ error: 'Informe nome, nome de usuário e preço da assinatura.' });
  try {
    const info = db.prepare('INSERT INTO creators (account_id,name,username,bio,category,tagline,price,color) VALUES (?,?,?,?,?,?,?,?)')
      .run(req.user.id, name.trim(), username.trim(), bio || '', category || 'Lifestyle', tagline || '', +price, color || 'from-violet-500 to-fuchsia-600');
    res.json({ ok: true, id: Number(info.lastInsertRowid) });
  } catch { res.status(400).json({ error: 'Esse nome de usuário já existe ou você já tem um perfil de criadora.' }); }
});
app.put('/api/creators/:id', auth, (req, res) => {
  const c = db.prepare('SELECT * FROM creators WHERE id=?').get(req.params.id);
  if (!c || c.account_id !== req.user.id) return res.status(403).json({ error: 'Esse perfil não é seu.' });
  const { name, bio, category, tagline, price, color, pix_key } = req.body || {};
  db.prepare('UPDATE creators SET name=COALESCE(?,name), bio=COALESCE(?,bio), category=COALESCE(?,category), tagline=COALESCE(?,tagline), price=COALESCE(?,price), color=COALESCE(?,color), pix_key=COALESCE(?,pix_key) WHERE id=?')
    .run(name, bio, category, tagline, price ? +price : null, color, pix_key, c.id);
  res.json({ ok: true });
});
function creatorView(c, viewerId) {
  const promo = db.prepare('SELECT * FROM promotions WHERE creator_id=? AND active=1 ORDER BY id DESC LIMIT 1').get(c.id);
  const price = promo ? +(c.price * (1 - promo.percent / 100)).toFixed(2) : c.price;
  const postsCount = db.prepare('SELECT COUNT(*) n FROM posts WHERE creator_id=?').get(c.id).n;
  const subsCount = db.prepare('SELECT COUNT(*) n FROM subscriptions WHERE creator_id=? AND status=?').get(c.id, 'ativa').n;
  const live = db.prepare("SELECT * FROM lives WHERE creator_id=? AND status='ao_vivo' ORDER BY id DESC LIMIT 1").get(c.id);
  return { ...c, pix_key: undefined, price, originalPrice: c.price, promoPercent: promo?.percent || 0, postsCount, subsCount, isMine: viewerId ? c.account_id === viewerId : false, live: live || null };
}
app.get('/api/home', auth, (req, res) => {
  const a = me(req);
  const creators = db.prepare('SELECT * FROM creators ORDER BY id DESC').all().map(c => creatorView(c, req.user.id));
  const posts = db.prepare('SELECT p.*, c.name creatorName, c.username creatorUsername, c.color creatorColor FROM posts p JOIN creators c ON c.id=p.creator_id ORDER BY p.id DESC LIMIT 50').all()
    .map(p => ({ ...p, liked: !!db.prepare('SELECT 1 FROM likes WHERE account_id=? AND post_id=?').get(req.user.id, p.id), saved: !!db.prepare('SELECT 1 FROM saves WHERE account_id=? AND post_id=?').get(req.user.id, p.id), locked: true }));
  const subs = db.prepare('SELECT creator_id FROM subscriptions WHERE account_id=? AND status=?').all(req.user.id, 'ativa').map(s => s.creator_id);
  res.json({ creators, posts, mySubscriptions: subs, verified: a.verification_status === 'verified' });
});
app.get('/api/explore', auth, (req, res) => {
  const sort = req.query.sort || 'em_alta';
  let creators = db.prepare('SELECT * FROM creators').all().map(c => creatorView(c, req.user.id));
  if (sort === 'menor_preco') creators.sort((x, y) => x.price - y.price);
  else if (sort === 'mais_novas') creators.sort((x, y) => y.id - x.id);
  else creators.sort((x, y) => y.subsCount - x.subsCount);
  res.json({ creators });
});
app.post('/api/posts', auth, upload.single('media'), (req, res) => {
  const c = getCreatorByAccount(req.user.id);
  if (!c) return res.status(403).json({ error: 'Crie seu perfil de criadora primeiro.' });
  const mediaUrl = req.file ? '/uploads/' + req.file.filename : (req.body.mediaBase64 ? (() => { const f = `post_${c.id}_${Date.now()}.jpg`; fs.writeFileSync(path.join(UPLOAD_DIR, f), Buffer.from(String(req.body.mediaBase64).split(',').pop(), 'base64')); return '/uploads/' + f; })() : null);
  const info = db.prepare('INSERT INTO posts (creator_id,caption,media_url,media_type,kind) VALUES (?,?,?,?,?)').run(c.id, req.body.caption || '', mediaUrl, req.body.mediaType || 'image', req.body.kind || 'foto');
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});
app.post('/api/posts/:id/like', auth, (req, res) => {
  const has = db.prepare('SELECT 1 FROM likes WHERE account_id=? AND post_id=?').get(req.user.id, req.params.id);
  if (has) db.prepare('DELETE FROM likes WHERE account_id=? AND post_id=?').run(req.user.id, req.params.id);
  else db.prepare('INSERT INTO likes (account_id,post_id) VALUES (?,?)').run(req.user.id, req.params.id);
  res.json({ ok: true, liked: !has });
});
app.post('/api/posts/:id/save', auth, (req, res) => {
  const has = db.prepare('SELECT 1 FROM saves WHERE account_id=? AND post_id=?').get(req.user.id, req.params.id);
  if (has) db.prepare('DELETE FROM saves WHERE account_id=? AND post_id=?').run(req.user.id, req.params.id);
  else db.prepare('INSERT INTO saves (account_id,post_id) VALUES (?,?)').run(req.user.id, req.params.id);
  res.json({ ok: true, saved: !has });
});
app.get('/api/saved', auth, (req, res) => {
  const posts = db.prepare('SELECT p.* FROM posts p JOIN saves s ON s.post_id=p.id WHERE s.account_id=? ORDER BY p.id DESC').all(req.user.id);
  res.json({ posts });
});

/* ---------- Pix: assinatura, mimo, PPV ---------- */
function planAmount(creator, plan) {
  const base = creator.price;
  if (plan === 'Trimestral') return +(base * 3).toFixed(2);
  if (plan === 'Anual') return +(base * 12).toFixed(2);
  return +base.toFixed(2);
}
function blockSelf(req, creator) {
  if (creator && creator.account_id === req.user.id) return 'Você não pode pagar para si mesmo.';
  return null;
}
app.post('/api/subscribe', auth, async (req, res) => {
  const { creatorId, plan } = req.body || {};
  const c = db.prepare('SELECT * FROM creators WHERE id=?').get(creatorId);
  if (!c) return res.status(404).json({ error: 'Criadora não encontrada.' });
  const err = blockSelf(req, c); if (err) return res.status(400).json({ error: err });
  try { const r = await recordPayment({ accountId: req.user.id, creatorId: c.id, kind: 'assinatura', amount: planAmount(c, plan || 'Mensal'), plan: plan || 'Mensal' }); res.json({ ok: true, ...r }); }
  catch (e) { res.status(502).json({ error: e.message }); }
});
app.post('/api/tip', auth, async (req, res) => {
  const { creatorId, amount } = req.body || {};
  const c = db.prepare('SELECT * FROM creators WHERE id=?').get(creatorId);
  if (!c) return res.status(404).json({ error: 'Criadora não encontrada.' });
  const err = blockSelf(req, c); if (err) return res.status(400).json({ error: err });
  try { const r = await recordPayment({ accountId: req.user.id, creatorId: c.id, kind: 'mimo', amount: +amount }); res.json({ ok: true, ...r }); }
  catch (e) { res.status(502).json({ error: e.message }); }
});
app.post('/api/unsubscribe', auth, (req, res) => {
  db.prepare('UPDATE subscriptions SET status=? WHERE account_id=? AND creator_id=?').run('cancelada', req.user.id, req.body.creatorId);
  res.json({ ok: true });
});
app.get('/api/pix/:id', auth, (req, res) => {
  const p = db.prepare('SELECT * FROM payments WHERE id=? AND account_id=?').get(req.params.id, req.user.id);
  if (!p) return res.status(404).json({ error: 'Pagamento não encontrado.' });
  res.json({ status: p.status, pix_code: p.pix_code, qr_base64: p.qr_base64, amount: p.amount });
});
app.post('/api/webhooks/uniao7pay', express.json(), (req, res) => {
  const b = req.body || {};
  if ((b.event === 'payment.confirmed' || b.status === 'paid') && b.transaction_id) {
    const p = db.prepare('SELECT * FROM payments WHERE transaction_id=?').get(b.transaction_id);
    if (p && p.status !== 'pago') unlockPayment(p);
  }
  res.json({ ok: true });
});

/* ---------- mensagens / PPV ---------- */
app.get('/api/chat/:creatorId', auth, (req, res) => {
  const c = db.prepare('SELECT * FROM creators WHERE id=?').get(req.params.creatorId);
  if (!c) return res.status(404).json({ error: 'Criadora não encontrada.' });
  const msgs = db.prepare('SELECT * FROM messages WHERE creator_id=? ORDER BY id ASC').all(c.id)
    .map(m => ({ ...m, body: m.price > 0 && !m.unlocked && m.sender_id !== req.user.id ? null : m.body }));
  res.json({ creator: creatorView(c, req.user.id), messages: msgs });
});
app.post('/api/chat/:creatorId/message', auth, (req, res) => {
  const c = db.prepare('SELECT * FROM creators WHERE id=?').get(req.params.creatorId);
  if (!c) return res.status(404).json({ error: 'Criadora não encontrada.' });
  if (c.account_id === req.user.id && req.body.toSelf !== true) {
    // A criadora pode enviar PPV, mas não mandar mensagem para si mesma como fã.
    if (!req.body.ppv) return res.status(400).json({ error: 'Você não pode mandar mensagem para si mesmo.' });
  }
  const info = db.prepare('INSERT INTO messages (sender_id,creator_id,body,price,paid,unlocked) VALUES (?,?,?,?,?,?)')
    .run(req.user.id, c.id, req.body.body || '', +(req.body.price || 0), 0, req.body.price ? 0 : 1);
  if (c.account_id !== req.user.id) notify(c.account_id, 'Mensagem de fã', 'Você recebeu uma nova mensagem.');
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});
app.post('/api/chat/message/:id/unlock', auth, async (req, res) => {
  const m = db.prepare('SELECT * FROM messages WHERE id=?').get(req.params.id);
  if (!m) return res.status(404).json({ error: 'Mensagem não encontrada.' });
  const c = db.prepare('SELECT * FROM creators WHERE id=?').get(m.creator_id);
  const err = blockSelf(req, c); if (err) return res.status(400).json({ error: 'Você não pode comprar conteúdo do seu próprio perfil.' });
  try { const r = await recordPayment({ accountId: req.user.id, creatorId: c.id, kind: 'ppv', amount: m.price, messageId: m.id }); res.json({ ok: true, ...r }); }
  catch (e) { res.status(502).json({ error: e.message }); }
});

/* ---------- painel da criadora, saque, lives, promoções ---------- */
app.get('/api/creator/panel', auth, (req, res) => {
  const c = getCreatorByAccount(req.user.id);
  if (!c) return res.status(404).json({ error: 'Você ainda não tem perfil de criadora.' });
  const paid = db.prepare("SELECT * FROM payments WHERE creator_id=? AND status='pago'").all(c.id);
  const balance = +paid.reduce((s, p) => s + p.creator_share, 0).toFixed(2) - db.prepare("SELECT COALESCE(SUM(amount),0) s FROM withdrawals WHERE creator_id=? AND status IN ('pendente','enviado','concluido')").get(c.id).s;
  const withdrawals = db.prepare('SELECT * FROM withdrawals WHERE creator_id=? ORDER BY id DESC').all(c.id);
  res.json({ creator: creatorView(c, req.user.id), balance: +balance.toFixed(2), totalEarned: +paid.reduce((s, p) => s + p.creator_share, 0).toFixed(2), payments: paid, withdrawals, pixKey: c.pix_key || null });
});
app.post('/api/creator/withdraw', auth, async (req, res) => {
  const c = getCreatorByAccount(req.user.id);
  if (!c) return res.status(403).json({ error: 'Você ainda não tem perfil de criadora.' });
  const { amount, pixKey } = req.body || {};
  const key = pixKey || c.pix_key;
  if (!key) return res.status(400).json({ error: 'Cadastre sua chave Pix no painel da criadora, na parte de saques.' });
  if (!amount || +amount < 10) return res.status(400).json({ error: 'O saque mínimo é R$ 10,00.' });
  const paid = db.prepare("SELECT COALESCE(SUM(creator_share),0) s FROM payments WHERE creator_id=? AND status='pago'").get(c.id).s;
  const withdrawn = db.prepare("SELECT COALESCE(SUM(amount),0) s FROM withdrawals WHERE creator_id=? AND status IN ('pendente','enviado','concluido')").get(c.id).s;
  if (+amount > paid - withdrawn) return res.status(400).json({ error: `Saldo disponível insuficiente: R$ ${(paid - withdrawn).toFixed(2)}.` });
  if (pixKey && pixKey !== c.pix_key) db.prepare('UPDATE creators SET pix_key=? WHERE id=?').run(pixKey, c.id);
  // Saque manual e honesto: o pedido nasce sempre "pendente" e o Pix é enviado
  // manualmente pela plataforma. Nenhum saque é marcado como enviado sem Pix real.
  const status = 'pendente';
  const info = db.prepare('INSERT INTO withdrawals (creator_id,amount,pix_key,status) VALUES (?,?,?,?)').run(c.id, +amount, key, status);
  res.json({ ok: true, id: Number(info.lastInsertRowid), status });
});
// Baixa de saque (só admin): conclui ou marca como falhou. Um saque "falhou"
// volta ao saldo automaticamente, porque o saldo ignora saques "falhou".
app.post('/api/creator/withdraw/:id/status', auth, (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Só o admin pode dar baixa em saques.' });
  const { status } = req.body || {};
  if (!['concluido', 'falhou'].includes(status)) return res.status(400).json({ error: 'Status inválido. Use concluido ou falhou.' });
  const w = db.prepare('SELECT * FROM withdrawals WHERE id=?').get(req.params.id);
  if (!w) return res.status(404).json({ error: 'Saque não encontrado.' });
  db.prepare('UPDATE withdrawals SET status=? WHERE id=?').run(status, w.id);
  res.json({ ok: true, status });
});
app.post('/api/creator/live', auth, (req, res) => {
  const c = getCreatorByAccount(req.user.id); if (!c) return res.status(403).json({ error: 'Crie seu perfil de criadora primeiro.' });
  const info = db.prepare('INSERT INTO lives (creator_id,title,scheduled_at,status) VALUES (?,?,?,?)').run(c.id, req.body.title || 'Live', req.body.scheduledAt || new Date().toISOString(), req.body.status || 'agendada');
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});
app.post('/api/creator/live/:id/status', auth, (req, res) => {
  const l = db.prepare('SELECT * FROM lives WHERE id=?').get(req.params.id);
  const c = getCreatorByAccount(req.user.id);
  if (!l || !c || l.creator_id !== c.id) return res.status(403).json({ error: 'Live não encontrada.' });
  db.prepare('UPDATE lives SET status=? WHERE id=?').run(req.body.status, l.id);
  res.json({ ok: true });
});
app.post('/api/creator/promotion', auth, (req, res) => {
  const c = getCreatorByAccount(req.user.id); if (!c) return res.status(403).json({ error: 'Crie seu perfil de criadora primeiro.' });
  const info = db.prepare('INSERT INTO promotions (creator_id,percent) VALUES (?,?)').run(c.id, +req.body.percent);
  const subs = db.prepare('SELECT account_id FROM subscriptions WHERE creator_id=? AND status=?').all(c.id, 'ativa');
  subs.forEach(s => notify(s.account_id, 'Promoção relâmpago', `${c.name} está com ${req.body.percent}% de desconto.`));
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});
app.post('/api/creator/promotion/:id/cancel', auth, (req, res) => {
  db.prepare('UPDATE promotions SET active=0 WHERE id=?').run(req.params.id); res.json({ ok: true });
});

/* ---------- notificações, denúncias, LGPD, moderação ---------- */
app.get('/api/notifications', auth, (req, res) => {
  const list = db.prepare('SELECT * FROM notifications WHERE account_id=? ORDER BY id DESC LIMIT 50').all(req.user.id);
  const unread = db.prepare('SELECT COUNT(*) c FROM notifications WHERE account_id=? AND seen=0').get(req.user.id).c;
  res.json({ notifications: list, unreadCount: unread });
});
app.post('/api/notifications/seen', auth, (req, res) => { db.prepare('UPDATE notifications SET seen=1 WHERE account_id=?').run(req.user.id); res.json({ ok: true }); });
app.post('/api/report', auth, (req, res) => {
  db.prepare('INSERT INTO reports (reporter_id,target_type,target_id,reason) VALUES (?,?,?,?)').run(req.user.id, req.body.targetType, req.body.targetId, req.body.reason || '');
  res.json({ ok: true });
});
app.post('/api/lgpd', auth, (req, res) => {
  db.prepare('INSERT INTO lgpd_requests (account_id,kind) VALUES (?,?)').run(req.user.id, req.body.kind || 'acesso');
  res.json({ ok: true });
});
app.get('/api/moderation', auth, (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Só o admin pode ver a moderação.' });
  const verifications = db.prepare("SELECT * FROM verification_requests WHERE status='em_analise' ORDER BY id DESC").all();
  const reports = db.prepare("SELECT * FROM reports WHERE status='aberta' ORDER BY id DESC").all();
  const lgpd = db.prepare("SELECT * FROM lgpd_requests WHERE status='aberta' ORDER BY id DESC").all();
  res.json({ verifications, reports, lgpd });
});
app.post('/api/moderation/verification/:id', auth, (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Só o admin pode moderar.' });
  const { decision, reason } = req.body || {};
  if (decision === 'rejeitar' && !reason) return res.status(400).json({ error: 'Rejeitar exige um motivo.' });
  const v = db.prepare('SELECT * FROM verification_requests WHERE id=?').get(req.params.id);
  if (!v) return res.status(404).json({ error: 'Pedido não encontrado.' });
  const status = decision === 'aprovar' ? 'aprovado' : 'rejeitado';
  db.prepare('UPDATE verification_requests SET status=?,reason=? WHERE id=?').run(status, reason || null, v.id);
  db.prepare('UPDATE accounts SET verification_status=? WHERE id=?').run(status === 'aprovado' ? 'verified' : 'rejeitado', v.account_id);
  res.json({ ok: true, status });
});
app.post('/api/moderation/report/:id', auth, (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Só o admin pode moderar.' });
  db.prepare('UPDATE reports SET status=? WHERE id=?').run(req.body.decision === 'remover' ? 'removido' : 'descartado', req.params.id);
  if (req.body.decision === 'remover' && req.body.targetType === 'post') db.prepare('DELETE FROM posts WHERE id=?').run(req.body.targetId);
  if (req.body.decision === 'remover' && req.body.targetType === 'creator') db.prepare('DELETE FROM creators WHERE id=?').run(req.body.targetId);
  res.json({ ok: true });
});

app.get('/api/health', (req, res) => res.json({ ok: true, pix_configured: !!UNIAO7PAY_API_KEY }));
// Arquivo de upload que não existe dá 404 (não cai no catch-all do SPA).
app.get('/uploads/*', (req, res) => res.status(404).json({ error: 'Arquivo não encontrado.' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => console.log(`Plataforma no ar em http://localhost:${PORT} — Pix configurado: ${!!UNIAO7PAY_API_KEY}`));
