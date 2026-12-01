'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const bcrypt = require('bcryptjs');
const config = require('./config');
const db = require('./db');
const game = require('./game');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg'
};
const MAX_CHARS_PER_ACCOUNT = 3;

let classes = [];

// ---------- HTTP statis ----------
const server = http.createServer((req, res) => {
  try {
    let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath === '/') urlPath = '/index.html';
    if (urlPath === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('ok'); return; }
    const file = path.normalize(path.join(PUBLIC_DIR, urlPath));
    if (file.indexOf(PUBLIC_DIR) !== 0) { res.writeHead(403); res.end('Forbidden'); return; }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
      const ext = path.extname(file).toLowerCase();
      const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' };
      if (ext === '.png' || ext === '.wav' || ext === '.mp3' || ext === '.ogg') headers['Cache-Control'] = 'public, max-age=86400';
      res.writeHead(200, headers);
      fs.createReadStream(file).pipe(res);
    });
  } catch (e) {
    res.writeHead(400); res.end('Bad request');
  }
});

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server, maxPayload: 8 * 1024 });
const loginAttempts = new Map(); // ip -> { n, reset }

function wsSend(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }

function authFail(ws, msg) { wsSend(ws, { t: 'auth_error', msg }); }

function tooManyAttempts(ip) {
  const now = Date.now();
  let a = loginAttempts.get(ip);
  if (!a || a.reset < now) { a = { n: 0, reset: now + 60000 }; loginAttempts.set(ip, a); }
  a.n++;
  return a.n > 12;
}

async function sendCharList(ws) {
  const chars = await db.getCharactersByAccount(ws.accountId);
  wsSend(ws, { t: 'auth', username: ws.username, chars, classes });
}

async function onRegister(ws, msg) {
  if (tooManyAttempts(ws.ip)) return authFail(ws, 'Terlalu banyak percobaan, coba lagi nanti');
  const username = String(msg.username || '').trim();
  const password = String(msg.password || '');
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return authFail(ws, 'Username 3-20 karakter (huruf, angka, _)');
  if (password.length < 6 || password.length > 64) return authFail(ws, 'Password 6-64 karakter');
  if (await db.getAccountByUsername(username)) return authFail(ws, 'Username sudah dipakai');
  const hash = await bcrypt.hash(password, 10);
  let id;
  try { id = await db.createAccount(username, hash, null); } catch (e) { return authFail(ws, 'Gagal mendaftar'); }
  ws.accountId = id;
  ws.username = username;
  await sendCharList(ws);
}

async function onLogin(ws, msg) {
  if (tooManyAttempts(ws.ip)) return authFail(ws, 'Terlalu banyak percobaan, coba lagi nanti');
  const username = String(msg.username || '').trim();
  const acc = await db.getAccountByUsername(username);
  const ok = acc && await bcrypt.compare(String(msg.password || ''), acc.password_hash);
  if (!ok) return authFail(ws, 'Username atau password salah');
  if (acc.banned) return authFail(ws, 'Akun ini dibanned');
  ws.accountId = acc.id;
  ws.username = acc.username;
  await db.touchLogin(acc.id);
  await sendCharList(ws);
}

async function onCreateChar(ws, msg) {
  if (!ws.accountId) return;
  const name = String(msg.name || '').trim();
  const cls = classes.find(c => c.id === Number(msg.classId));
  if (!cls) return authFail(ws, 'Class tidak valid');
  if (!/^[A-Za-z0-9]{3,12}$/.test(name)) return authFail(ws, 'Nama karakter 3-12 huruf/angka');
  const existing = await db.getCharactersByAccount(ws.accountId);
  if (existing.length >= MAX_CHARS_PER_ACCOUNT) return authFail(ws, 'Maksimal ' + MAX_CHARS_PER_ACCOUNT + ' karakter per akun');
  if (await db.characterNameExists(name)) return authFail(ws, 'Nama karakter sudah dipakai');
  try { await db.createCharacter(ws.accountId, name, cls, config.game.startGold); } catch (e) { return authFail(ws, 'Gagal membuat karakter'); }
  await sendCharList(ws);
}

async function onPlay(ws, msg) {
  if (!ws.accountId || ws.player || ws.joining) return;
  ws.joining = true;
  try {
    const row = await db.getCharacter(Number(msg.charId));
    if (!row || row.account_id !== ws.accountId) return authFail(ws, 'Karakter tidak ditemukan');
    const old = game.players.get(row.id);
    if (old) {
      if (old.ws) { wsSend(old.ws, { t: 'kicked', msg: 'Akun login dari tempat lain' }); old.ws.player = null; old.ws.close(); }
      await game.leave(old);
    }
    ws.player = await game.join(ws, row);
  } finally {
    ws.joining = false;
  }
}

wss.on('connection', (ws, req) => {
  ws.ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
  ws.alive = true;
  ws.accountId = null;
  ws.player = null;
  ws.msgCount = 0;
  ws.msgReset = Date.now() + 1000;

  ws.on('pong', () => { ws.alive = true; });

  ws.on('message', raw => {
    const now = Date.now();
    if (now > ws.msgReset) { ws.msgCount = 0; ws.msgReset = now + 1000; }
    if (++ws.msgCount > 60) return; // flood protection
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
    if (!msg || typeof msg.t !== 'string') return;

    let job;
    try {
      if (ws.player) job = game.handle(ws.player, msg);
      else if (msg.t === 'register') job = onRegister(ws, msg);
      else if (msg.t === 'login') job = onLogin(ws, msg);
      else if (msg.t === 'create_char') job = onCreateChar(ws, msg);
      else if (msg.t === 'play') job = onPlay(ws, msg);
      else if (msg.t === 'logout') { ws.accountId = null; ws.username = null; }
    } catch (e) { console.error('[ws]', e.message); }
    if (job && typeof job.catch === 'function') job.catch(e => console.error('[ws]', e && e.message ? e.message : e));
  });

  ws.on('close', () => {
    const p = ws.player;
    ws.player = null;
    if (p && game.players.get(p.id) === p) game.leave(p).catch(e => console.error('[leave]', e.message));
  });

  ws.on('error', () => {});
});

// Heartbeat: putuskan koneksi mati
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 30000);

// ---------- Start ----------
async function main() {
  try {
    await db.ping();
  } catch (e) {
    console.error('Gagal terhubung ke database:', e.message);
    console.error('Periksa DB_HOST, DB_USER, DB_PASS, DB_NAME (server/config.js atau environment variable) dan pastikan database.sql sudah diimport.');
    process.exit(1);
  }
  const items = await db.getItems();
  classes = await db.getClasses();
  if (!items.length || !classes.length) {
    console.error('Tabel items/classes kosong. Import ulang database/database.sql.');
    process.exit(1);
  }
  game.init(items, classes);
  game.startTimers();

  const dt = 1 / config.game.tickRate;
  setInterval(() => {
    try { game.update(dt); } catch (e) { console.error('[tick]', e); }
  }, 1000 * dt);

  server.listen(config.port, () => console.log('MMORPG server berjalan di port ' + config.port));
}

async function shutdown() {
  console.log('Menyimpan data player...');
  try { await game.saveAll(); } catch (e) { console.error(e.message); }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

main();
