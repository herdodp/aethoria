'use strict';
// ================= Klien Aldoria Online (2.5D isometrik, Canvas) =================
const $ = id => document.getElementById(id);
const TW = 32, TH = 16; // setengah ukuran tile iso (64x32)

const S = {
  ws: null, connected: false, mode: 'login', classes: [], chars: [], selClass: 1,
  you: null, inv: [], items: {}, skills: {}, zones: [], shop: [], npc: { x: 32, y: 30 }, map: { w: 64, h: 64 }, mobDefs: {}, cfg: {},
  me: { x: 32, y: 32, hp: 1, mp: 1, dead: 0, rs: 0 }, px: 32, py: 32, dir: 0, moving: false,
  players: new Map(), mobs: new Map(), bosses: [], target: null, auto: false, fx: [], deco: [],
  chCh: 'global', input: { dx: 0, dy: 0 }, sentInput: '0,0', keys: {}, lastSkill: 0, trade: null, invite: null, inGame: false,
  zone: null, bgm: null, muted: false, scale: 1, w: 0, h: 0, camX: 0, camY: 0, touch: false
};
const RN = ['', 'Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'];
const RC = ['', '#aaa', '#6ad88a', '#6a9aff', '#c06aff', '#ffa820'];
const CLASS_NAMES = { 1: 'warrior', 2: 'mage', 3: 'archer', 4: 'priest' };

// ---------- Gambar ----------
const imgCache = {};
function img(p) {
  let i = imgCache[p];
  if (!i) { i = new Image(); i.src = 'assets/' + p + '.png'; imgCache[p] = i; }
  return i.complete && i.naturalWidth ? i : null;
}

// ---------- Audio ----------
const sfxCache = {};
const sfxLast = {};
function sfx(name, vol) {
  if (S.muted) return;
  const now = performance.now();
  if (sfxLast[name] && now - sfxLast[name] < 70) return;
  sfxLast[name] = now;
  let a = sfxCache[name];
  if (!a) { a = new Audio('assets/sfx/' + name + '.wav'); sfxCache[name] = a; }
  const c = a.cloneNode();
  c.volume = vol === undefined ? 0.5 : vol;
  c.play().catch(() => {});
}
function setBgm(name) {
  if (S.bgmName === name) return;
  S.bgmName = name;
  if (S.bgm) { S.bgm.pause(); S.bgm = null; }
  if (!name) return;
  const a = new Audio('assets/sfx/' + name + '.wav');
  a.loop = true; a.volume = 0.22;
  S.bgm = a;
  if (!S.muted) a.play().catch(() => {});
}
function toggleMute() {
  S.muted = !S.muted;
  $('btn-mute').textContent = 'Suara: ' + (S.muted ? 'Off' : 'On');
  if (S.bgm) { if (S.muted) S.bgm.pause(); else S.bgm.play().catch(() => {}); }
}

// ---------- Jaringan ----------
function connect() {
  const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  const ws = new WebSocket(url);
  S.ws = ws;
  ws.onopen = () => { S.connected = true; $('conn-status').textContent = 'Terhubung ke server'; $('conn-status').className = 'conn on'; };
  ws.onclose = () => {
    S.connected = false; S.inGame = false;
    $('conn-status').textContent = 'Koneksi terputus. Menyambung ulang...'; $('conn-status').className = 'conn';
    showScreen('auth'); setBgm(null);
    setTimeout(connect, 2500);
  };
  ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } onMsg(m); };
}
function send(o) { if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(o)); }

function showScreen(n) {
  for (const s of ['auth', 'chars', 'game']) $('screen-' + s).classList.toggle('hidden', s !== n);
}

function onMsg(m) {
  switch (m.t) {
    case 'auth': S.classes = m.classes; S.chars = m.chars; renderChars(); showScreen('chars'); break;
    case 'auth_error': $('auth-msg').textContent = m.msg; $('char-msg').textContent = m.msg; break;
    case 'enter': onEnter(m); break;
    case 'you': S.you = m.you; onYou(); break;
    case 'inv': S.inv = m.inv; if (!$('panel-inv').classList.contains('hidden')) renderInv(); break;
    case 'notice': notice(m.msg, m.kind); if (m.kind === 'loot') sfx('loot'); else if (m.kind === 'warn') sfx('error', 0.3); break;
    case 'chat': addChat(m); break;
    case 's': onSnap(m); break;
    case 'dead': $('death-screen').classList.remove('hidden'); $('death-by').textContent = 'Dikalahkan oleh ' + m.by; S.auto = false; S.target = null; break;
    case 'respawn': $('death-screen').classList.add('hidden'); S.px = m.x; S.py = m.y; break;
    case 'trade': S.trade = m; sfx('click'); renderTrade(); break;
    case 'trade_end': S.trade = null; renderTrade(); notice(m.reason, m.ok ? 'good' : 'warn'); if (m.ok) sfx('trade'); break;
    case 'trade_invite': showInvite(m.from + ' mengajak trade', 'trade_accept', 'trade_decline'); break;
    case 'guild_invite': showInvite(m.from + ' mengundang ke guild ' + m.guild, 'guild_accept', 'guild_decline'); break;
    case 'guild': renderGuild(m); break;
    case 'guild_list': renderGuildList(m.rows); break;
    case 'leaderboard': renderRank(m.rows); break;
    case 'kicked': alert(m.msg); break;
  }
}

function onEnter(m) {
  S.you = m.you; S.inv = m.inv; S.items = {};
  for (const i of m.items) S.items[i.id] = i;
  S.skills = m.skills; S.zones = m.zones; S.shop = m.shop; S.npc = m.npc; S.map = m.map; S.mobDefs = m.mobs; S.cfg = m.config;
  S.px = m.you.x; S.py = m.you.y; S.me = { x: m.you.x, y: m.you.y, hp: m.you.hp, mp: m.you.mp, dead: 0, rs: 0 };
  S.players.clear(); S.mobs.clear(); S.bosses = []; S.fx = []; S.target = null; S.auto = false; S.trade = null; S.zone = null;
  buildDeco();
  showScreen('game'); S.inGame = true;
  $('chat-log').innerHTML = '';
  $('guild-cost').textContent = S.cfg.guildCreateCost;
  $('death-screen').classList.add('hidden');
  document.querySelectorAll('.panel').forEach(p => p.classList.add('hidden'));
  resize(); onYou();
  const sk = S.skills[S.you.classId];
  $('skill-name').textContent = sk ? sk.name : 'Skill';
  addChat({ ch: 'system', from: 'System', msg: 'Selamat datang di Aldoria Online! WASD = jalan, klik target, Spasi = serang, Q = skill.' });
}

// ---------- Auth UI ----------
$('tab-login').onclick = () => setMode('login');
$('tab-register').onclick = () => setMode('register');
function setMode(m) {
  S.mode = m;
  $('tab-login').classList.toggle('active', m === 'login');
  $('tab-register').classList.toggle('active', m === 'register');
  $('auth-submit').textContent = m === 'login' ? 'Masuk' : 'Daftar';
  $('auth-msg').textContent = '';
}
$('auth-submit').onclick = submitAuth;
$('auth-pass').addEventListener('keydown', e => { if (e.key === 'Enter') submitAuth(); });
function submitAuth() {
  if (!S.connected) { $('auth-msg').textContent = 'Belum terhubung ke server'; return; }
  $('auth-msg').textContent = '';
  send({ t: S.mode, username: $('auth-user').value, password: $('auth-pass').value });
  sfx('click', 0.2);
}
$('btn-logout').onclick = () => { send({ t: 'logout' }); showScreen('auth'); };

function charThumb(classId) {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 48;
  const im = new Image();
  im.onload = () => c.getContext('2d').drawImage(im, 0, 0, 32, 48, 0, 0, 32, 48);
  im.src = 'assets/chars/' + CLASS_NAMES[classId] + '.png';
  return c;
}
function renderChars() {
  const list = $('char-list');
  list.innerHTML = '';
  for (const ch of S.chars) {
    const d = document.createElement('div');
    d.className = 'char-item';
    d.appendChild(charThumb(ch.class_id));
    const cls = S.classes.find(c => c.id === ch.class_id);
    const info = document.createElement('div');
    info.className = 'info';
    info.innerHTML = '<b></b><br><small></small>';
    info.querySelector('b').textContent = ch.name;
    info.querySelector('small').textContent = (cls ? cls.name : '') + ' - Lv ' + ch.level + ' - ' + ch.gold + ' gold';
    d.appendChild(info);
    d.onclick = () => { send({ t: 'play', charId: ch.id }); sfx('click', 0.2); };
    list.appendChild(d);
  }
  const cl = $('class-list');
  cl.innerHTML = '';
  for (const c of S.classes) {
    const d = document.createElement('div');
    d.className = 'class-card' + (c.id === S.selClass ? ' sel' : '');
    d.appendChild(charThumb(c.id));
    const b = document.createElement('b'); b.textContent = c.name; d.appendChild(b);
    const p = document.createElement('div'); p.textContent = c.description; d.appendChild(p);
    d.onclick = () => { S.selClass = c.id; renderChars(); };
    cl.appendChild(d);
  }
}
$('btn-create').onclick = () => {
  $('char-msg').textContent = '';
  send({ t: 'create_char', name: $('new-name').value, classId: S.selClass });
};

// ---------- Dekorasi dunia ----------
function hash(x, y) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function zoneAt(x, y) {
  for (const z of S.zones) if (x >= z.x1 && x <= z.x2 && y >= z.y1 && y <= z.y2) return z;
  return S.zones[0];
}
function tileKind(x, y) {
  const z = zoneAt(x, y);
  switch (z.id) {
    case 'town': return (Math.abs(x - 32) <= 1 || Math.abs(y - 32) <= 1) ? 'stone' : 'grass';
    case 'forest': return 'forest';
    case 'plains': return 'plains';
    case 'crypt': return 'crypt';
    default: return hash(x, y) < 0.06 ? 'lava' : 'dirt';
  }
}
function buildDeco() {
  S.deco = [];
  for (let y = 0; y < S.map.h; y++) for (let x = 0; x < S.map.w; x++) {
    const z = zoneAt(x, y);
    if (z.id === 'town') continue;
    const r = hash(x + 100, y + 7);
    if (r > 0.06) continue;
    if (Math.hypot(x - 32, y - 54) < 6) continue;
    const kind = (z.id === 'forest' || z.id === 'plains') ? (r < 0.045 ? 'tree' : 'rock') : 'rock';
    S.deco.push({ k: kind, x: x + 0.5, y: y + 0.5 });
  }
  for (const h of [[25, 25], [39, 25], [25, 39], [39, 39]]) S.deco.push({ k: 'house', x: h[0] + 0.5, y: h[1] + 0.5 });
  S.deco.push({ k: 'fountain', x: 32.5, y: 35.5 });
  S.deco.push({ k: 'npc', x: S.npc.x, y: S.npc.y });
}
const DECO_IMG = { tree: ['deco/tree', 24, 58], rock: ['deco/rock', 20, 26], house: ['deco/house', 48, 84], fountain: ['deco/fountain', 32, 48], npc: ['deco/npc_shop', 20, 50] };

// ---------- Snapshot ----------
function onSnap(m) {
  S.me.x = m.me.x; S.me.y = m.me.y; S.me.hp = m.me.hp; S.me.mp = m.me.mp; S.me.maxHp = m.me.mh; S.me.maxMp = m.me.mm; S.me.dead = m.me.d; S.me.rs = m.me.rs;
  if (Math.hypot(S.px - m.me.x, S.py - m.me.y) > 3) { S.px = m.me.x; S.py = m.me.y; }
  if (S.you) { S.you.hp = m.me.hp; S.you.mp = m.me.mp; S.you.maxHp = m.me.mh; S.you.maxMp = m.me.mm; }
  const seen = new Set();
  for (const p of m.p) {
    seen.add(p.id);
    let e = S.players.get(p.id);
    if (!e) { e = { id: p.id, x: p.x, y: p.y, dir: 0, mv: 0 }; S.players.set(p.id, e); }
    const dx = p.x - e.tx, dy = p.y - e.ty;
    if (e.tx !== undefined && Math.hypot(dx, dy) > 0.02) { e.dir = dirFromWorld(dx, dy); e.mv = performance.now(); }
    e.tx = p.x; e.ty = p.y; e.n = p.n; e.c = p.c; e.l = p.l; e.hp = p.hp; e.mh = p.mh; e.d = p.d; e.g = p.g; e.pk = p.pk; e.fl = p.fl;
  }
  for (const id of S.players.keys()) if (!seen.has(id)) S.players.delete(id);
  const seenM = new Set();
  for (const o of m.m) {
    seenM.add(o.id);
    let e = S.mobs.get(o.id);
    if (!e) { e = { id: o.id, x: o.x, y: o.y }; S.mobs.set(o.id, e); }
    e.tx = o.x; e.ty = o.y; e.k = o.k; e.hp = o.hp; e.mh = o.mh; e.b = o.b;
  }
  for (const id of S.mobs.keys()) if (!seenM.has(id)) S.mobs.delete(id);
  // boss yang baru hidup lagi = auman
  for (const b of m.bs) {
    const old = S.bosses.find(x => x.id === b.id);
    if (old && old.d && !b.d) sfx('boss_roar', 0.7);
  }
  S.bosses = m.bs;
  for (const ev of m.ev) onEvent(ev);
  if (S.target) {
    const t = S.target.k === 'm' ? S.mobs.get(S.target.id) : S.players.get(S.target.id);
    if (!t || (S.target.k === 'p' && t.d)) { S.target = null; S.auto = false; }
  }
}

function dirFromWorld(dx, dy) {
  const sx = dx - dy, sy = dx + dy;
  if (Math.abs(sx) > Math.abs(sy)) return sx < 0 ? 1 : 2;
  return sy < 0 ? 3 : 0;
}

function onEvent(ev) {
  const now = performance.now();
  switch (ev.e) {
    case 'dmg':
      S.fx.push({ t: 'text', x: ev.x, y: ev.y, s: String(ev.v), c: ev.tk === 'p' && ev.tid === S.you.id ? '#ff6a6a' : (ev.c ? '#ffe040' : '#ffffff'), big: ev.c, t0: now, d: 900 });
      S.fx.push({ t: 'spark', i: 'fx/spark_hit', x: ev.x, y: ev.y, t0: now, d: 250, sz: 28 });
      sfx(ev.tk === 'p' && ev.tid === S.you.id ? 'hurt' : 'hit', 0.35);
      break;
    case 'heal':
      S.fx.push({ t: 'text', x: ev.x, y: ev.y, s: '+' + ev.v, c: '#6aff9a', t0: now, d: 900 });
      S.fx.push({ t: 'spark', i: 'fx/spark_heal', x: ev.x, y: ev.y, t0: now, d: 500, sz: 40 });
      break;
    case 'atk': {
      const pl = ev.id === S.you.id ? { x: S.px, y: S.py } : S.players.get(ev.id);
      if (ev.c === 3 && pl) S.fx.push({ t: 'proj', i: 'fx/arrow', x: pl.x, y: pl.y, tx: ev.tx, ty: ev.ty, t0: now, d: 220 });
      else if ((ev.c === 2 || ev.c === 4) && pl) S.fx.push({ t: 'proj', i: ev.c === 2 ? 'fx/spark_fire' : 'fx/spark_magic', x: pl.x, y: pl.y, tx: ev.tx, ty: ev.ty, t0: now, d: 260, sz: 22 });
      else S.fx.push({ t: 'spark', i: 'fx/spark_hit', x: ev.tx, y: ev.ty, t0: now, d: 200, sz: 34 });
      sfx(ev.c === 1 ? 'slash' : ev.c === 3 ? 'bow' : 'magic', 0.3);
      break;
    }
    case 'skill': {
      const key = ev.c === 2 ? 'fx/spark_fire' : ev.c === 4 ? 'fx/spark_heal' : ev.c === 3 ? 'fx/spark_hit' : 'fx/spark_hit';
      S.fx.push({ t: 'ring', x: ev.x, y: ev.y, r: ev.r || 1.5, t0: now, d: 500 });
      S.fx.push({ t: 'spark', i: key, x: ev.x, y: ev.y, t0: now, d: 500, sz: 64 });
      sfx(ev.c === 1 ? 'slash' : ev.c === 2 ? 'fire' : ev.c === 3 ? 'bow' : 'heal', 0.5);
      break;
    }
    case 'die':
      S.fx.push({ t: 'spark', i: 'fx/spark_fire', x: ev.x, y: ev.y, t0: now, d: 500, sz: 56 });
      if (ev.k === 'p' && ev.id === S.you.id) sfx('die'); else sfx('mobdie', 0.4);
      break;
    case 'lvl':
      S.fx.push({ t: 'ring', x: ev.x, y: ev.y, r: 2, t0: now, d: 900 });
      S.fx.push({ t: 'text', x: ev.x, y: ev.y - 1, s: 'LEVEL UP!', c: '#ffe040', big: 1, t0: now, d: 1500 });
      if (ev.id === S.you.id) sfx('levelup', 0.6);
      break;
    case 'pk':
      S.fx.push({ t: 'ring', x: ev.x, y: ev.y, r: 1.5, t0: now, d: 600, red: 1 });
      sfx('pk', 0.5);
      break;
    case 'boss_aoe':
      S.fx.push({ t: 'ring', x: ev.x, y: ev.y, r: ev.r, t0: now, d: 700, red: 1 });
      sfx('boss_aoe', 0.6);
      break;
  }
}

// ---------- HUD ----------
function onYou() {
  const y = S.you;
  if (!y) return;
  $('hud-name').textContent = y.name + (y.guild ? ' [' + y.guild.tag + ']' : '');
  $('hud-lv').textContent = 'Lv ' + y.level;
  $('hud-gold').textContent = y.gold.toLocaleString('id-ID');
  const pk = $('hud-pk');
  if (y.pk) { pk.textContent = 'PLAYER KILLER - Karma ' + y.karma; pk.className = 'hud-line pk'; }
  else if (y.karma > 0) { pk.textContent = 'Karma: ' + y.karma; pk.className = 'hud-line'; }
  else { pk.textContent = ''; pk.className = 'hud-line'; }
  for (const id of ['inv', 'stat', 'shop']) if (!$('panel-' + id).classList.contains('hidden')) renderPanel(id);
}
function updateBars() {
  const y = S.you;
  if (!y) return;
  const mh = S.me.maxHp || y.maxHp, mm = S.me.maxMp || y.maxMp;
  $('bar-hp').style.width = Math.max(0, S.me.hp / mh * 100) + '%';
  $('txt-hp').textContent = S.me.hp + ' / ' + mh;
  $('bar-mp').style.width = Math.max(0, S.me.mp / mm * 100) + '%';
  $('txt-mp').textContent = S.me.mp + ' / ' + mm;
  $('bar-xp').style.width = Math.min(100, y.exp / y.expNext * 100) + '%';
  $('txt-xp').textContent = y.exp + ' / ' + y.expNext;
  const z = zoneAt(Math.floor(S.px), Math.floor(S.py));
  $('hud-zone').textContent = z.name + (z.safe ? ' (Zona Aman)' : ' (PvP aktif)');
  if (S.zone !== z.id) { S.zone = z.id; }
  const boss = S.bosses.find(b => !b.d && Math.hypot(b.x - S.px, b.y - S.py) < 30);
  setBgm(boss ? 'bgm_boss' : z.safe ? 'bgm_town' : 'bgm_field');
  const bb = $('boss-bar');
  if (boss) {
    bb.classList.remove('hidden');
    $('boss-name').textContent = (S.mobDefs[boss.k] ? S.mobDefs[boss.k].name : 'Boss');
    $('boss-hp').style.width = (boss.hp / boss.mh * 100) + '%';
    $('boss-txt').textContent = boss.hp.toLocaleString('id-ID') + ' / ' + boss.mh.toLocaleString('id-ID');
  } else bb.classList.add('hidden');
  // target box
  const tb = $('target-box');
  if (S.target) {
    const t = S.target.k === 'm' ? S.mobs.get(S.target.id) : S.players.get(S.target.id);
    if (t) {
      tb.classList.remove('hidden');
      $('target-name').textContent = S.target.k === 'm' ? (S.mobDefs[t.k] ? S.mobDefs[t.k].name : '?') : t.n + ' Lv' + t.l;
      $('target-hp').style.width = (t.hp / t.mh * 100) + '%';
    }
  } else tb.classList.add('hidden');
  // skill cooldown
  const sk = S.skills[y.classId];
  if (sk) {
    const left = Math.max(0, sk.cd - (performance.now() - S.lastSkill));
    $('skill-cd').style.height = (left / sk.cd * 100) + '%';
  }
  // death
  if (S.me.dead) $('death-timer').textContent = 'Bangkit dalam ' + Math.ceil(S.me.rs / 1000) + ' detik...';
}

function notice(msg, kind) {
  const d = document.createElement('div');
  d.className = 'notice ' + (kind || '');
  d.textContent = msg;
  $('notices').appendChild(d);
  while ($('notices').children.length > 5) $('notices').removeChild($('notices').firstChild);
  setTimeout(() => d.remove(), 4000);
}

// ---------- Chat ----------
function addChat(m) {
  const log = $('chat-log');
  const d = document.createElement('div');
  d.className = 'c-' + m.ch;
  const label = { global: '[G]', local: '[L]', guild: '[Guild]', private: '[PM]', system: '' }[m.ch] || '';
  if (m.ch !== 'system' && m.from === 'Guild') {
    d.textContent = label + ' ' + m.msg;
  } else if (m.ch === 'system') {
    d.textContent = m.msg;
  } else {
    const nm = document.createElement('span');
    nm.className = 'c-name' + (m.pk ? ' c-pk' : '');
    const who = m.ch === 'private' && m.to && S.you && m.from === S.you.name ? 'ke ' + m.to : m.from;
    nm.textContent = (m.tag ? '[' + m.tag + '] ' : '') + who;
    nm.onclick = () => { if (m.from !== S.you.name) setChannel('private', m.from); };
    d.appendChild(document.createTextNode(label + ' '));
    d.appendChild(nm);
    d.appendChild(document.createTextNode(': ' + m.msg));
    if (m.ch === 'private' && m.from !== S.you.name) sfx('msg', 0.4);
  }
  log.appendChild(d);
  while (log.children.length > 120) log.removeChild(log.firstChild);
  log.scrollTop = log.scrollHeight;
}
function setChannel(ch, to) {
  S.chCh = ch;
  document.querySelectorAll('#chat-tabs button').forEach(b => b.classList.toggle('active', b.dataset.ch === ch));
  $('chat-to').classList.toggle('hidden', ch !== 'private');
  if (to) $('chat-to').value = to;
  $('chat-input').focus();
}
document.querySelectorAll('#chat-tabs button').forEach(b => { b.onclick = () => setChannel(b.dataset.ch); });
function sendChat() {
  const inp = $('chat-input');
  const text = inp.value.trim();
  if (text) send({ t: 'chat', ch: S.chCh, msg: text, to: $('chat-to').value });
  inp.value = '';
  inp.blur();
}

// ---------- Panel ----------
function togglePanel(name) {
  const p = $('panel-' + name);
  const open = p.classList.contains('hidden');
  document.querySelectorAll('.panel').forEach(x => x.classList.add('hidden'));
  if (!open) return;
  p.classList.remove('hidden');
  if (name === 'guild') { send({ t: 'guild_info' }); send({ t: 'guild_list' }); }
  if (name === 'rank') send({ t: 'leaderboard' });
  if (name === 'trade') renderTrade();
  renderPanel(name);
  sfx('click', 0.25);
}
function renderPanel(name) {
  if (name === 'inv') renderInv();
  else if (name === 'stat') renderStat();
  else if (name === 'shop') renderShop();
}
document.querySelectorAll('#menu button[data-panel]').forEach(b => { b.onclick = () => togglePanel(b.dataset.panel); });
document.querySelectorAll('.panel .close').forEach(b => { b.onclick = () => b.closest('.panel').classList.add('hidden'); });
$('btn-mute').onclick = toggleMute;

function itemTip(it) {
  const lines = ['<b style="color:' + RC[it.rarity] + '">' + esc(it.name) + '</b> <small>(' + RN[it.rarity] + ')</small>'];
  lines.push(esc(it.description || ''));
  const st = [];
  if (it.atk) st.push('ATK +' + it.atk); if (it.matk) st.push('MATK +' + it.matk); if (it.def) st.push('DEF +' + it.def);
  if (it.hp_bonus) st.push('HP +' + it.hp_bonus); if (it.mp_bonus) st.push('MP +' + it.mp_bonus);
  if (it.heal_hp) st.push('Pulihkan ' + it.heal_hp + ' HP'); if (it.heal_mp) st.push('Pulihkan ' + it.heal_mp + ' MP');
  if (st.length) lines.push(st.join(', '));
  if (it.req_level > 1) lines.push('Butuh Lv ' + it.req_level);
  if (it.req_class) { const c = S.classes.find(x => x.id === it.req_class); if (c) lines.push('Class: ' + esc(c.name)); }
  lines.push('Jual: ' + it.sell_price + ' gold' + (it.tradable ? '' : ' - tidak bisa di-trade'));
  return lines.join('<br>');
}
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function attachTip(el, it) {
  el.onmouseenter = e => { const t = $('tooltip'); t.innerHTML = itemTip(it); t.classList.remove('hidden'); moveTip(e); };
  el.onmousemove = moveTip;
  el.onmouseleave = () => $('tooltip').classList.add('hidden');
}
function moveTip(e) {
  const t = $('tooltip');
  t.style.left = Math.min(window.innerWidth - 230, e.clientX + 14) + 'px';
  t.style.top = Math.min(window.innerHeight - 120, e.clientY + 14) + 'px';
}
function cell(it, qty) {
  const c = document.createElement('div');
  c.className = 'cell r' + it.rarity;
  const im = document.createElement('img');
  im.src = 'assets/icons/' + it.icon + '.png';
  c.appendChild(im);
  if (qty > 1) { const q = document.createElement('span'); q.className = 'q'; q.textContent = qty; c.appendChild(q); }
  attachTip(c, it);
  return c;
}

function renderInv() {
  $('inv-count').textContent = '(' + S.inv.length + '/' + S.cfg.maxInventory + ')';
  const eq = $('equip-row');
  eq.innerHTML = '';
  for (const slot of ['weapon', 'armor', 'accessory']) {
    const id = S.you.equip[slot];
    const it = id ? S.items[id] : null;
    const c = it ? cell(it, 1) : document.createElement('div');
    if (!it) c.className = 'cell';
    const sm = document.createElement('small'); sm.textContent = { weapon: 'Senjata', armor: 'Armor', accessory: 'Aksesori' }[slot]; c.appendChild(sm);
    if (it) c.onclick = () => { send({ t: 'unequip', slot }); sfx('equip', 0.4); };
    eq.appendChild(c);
  }
  const g = $('inv-grid');
  g.innerHTML = '';
  S.inv.forEach((s, idx) => {
    const it = S.items[s.itemId];
    if (!it) return;
    const c = cell(it, s.qty);
    c.onclick = () => {
      if (S.trade) { addToOffer(it, s.itemId); return; }
      send({ t: 'use', slot: idx });
      if (it.type !== 'potion') sfx('equip', 0.4);
    };
    c.oncontextmenu = e => { e.preventDefault(); send({ t: 'sell', slot: idx, qty: e.shiftKey ? s.qty : 1 }); sfx('coin', 0.4); };
    g.appendChild(c);
  });
}

function renderStat() {
  const y = S.you, s = y.stats;
  const cls = S.classes.find(c => c.id === y.classId);
  const add = k => y.statPoints > 0 ? '<button class="stat-add" data-s="' + k + '">+</button>' : '';
  const rows = [
    ['Class', cls ? esc(cls.name) : ''], ['Level', y.level], ['Poin stat', y.statPoints],
    ['STR' + add('str'), s.str], ['INT' + add('int'), s.int], ['DEX' + add('dex'), s.dex], ['VIT' + add('vit'), s.vit],
    ['ATK', s.atk], ['MATK', s.matk], ['DEF', s.def], ['Crit', s.crit + '%'], ['Jangkauan', s.range],
    ['Karma', y.karma + (y.pk ? ' (PK)' : '')], ['PK kills', y.pkKills], ['PvP kill / mati', y.pvpKills + ' / ' + y.pvpDeaths],
    ['Monster dibunuh', y.mobKills], ['Boss dibunuh', y.bossKills], ['Guild', y.guild ? esc(y.guild.name) : '-']
  ];
  $('stat-body').innerHTML = '<table>' + rows.map(r => '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td></tr>').join('') + '</table>';
  $('stat-body').querySelectorAll('.stat-add').forEach(b => { b.onclick = () => { send({ t: 'stat', stat: b.dataset.s }); sfx('click', 0.25); }; });
}

function renderShop() {
  const l = $('shop-list');
  l.innerHTML = '';
  for (const id of S.shop) {
    const it = S.items[id];
    if (!it) continue;
    const d = document.createElement('div');
    d.className = 'shop-item';
    const im = document.createElement('img'); im.src = 'assets/icons/' + it.icon + '.png'; d.appendChild(im);
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = it.name; d.appendChild(nm);
    const pr = document.createElement('span'); pr.className = 'pr'; pr.textContent = it.buy_price + 'g'; d.appendChild(pr);
    const b = document.createElement('button'); b.className = 'btn small'; b.textContent = 'Beli';
    b.onclick = () => { send({ t: 'buy', itemId: id, qty: 1 }); sfx('coin', 0.4); };
    d.appendChild(b);
    if (it.stackable) {
      const b2 = document.createElement('button'); b2.className = 'btn small'; b2.textContent = 'x10';
      b2.onclick = () => { send({ t: 'buy', itemId: id, qty: 10 }); sfx('coin', 0.4); };
      d.appendChild(b2);
    }
    attachTip(d, it);
    l.appendChild(d);
  }
}

// ---------- Trade ----------
$('trade-send').onclick = () => { send({ t: 'trade_req', name: $('trade-name').value }); };
$('trade-update').onclick = () => sendOffer(S.trade ? S.trade.mine.items : []);
$('trade-confirm').onclick = () => { sendOffer(S.trade ? S.trade.mine.items : []); setTimeout(() => send({ t: 'trade_confirm' }), 120); };
$('trade-cancel').onclick = () => send({ t: 'trade_cancel' });
function sendOffer(items) { send({ t: 'trade_offer', gold: Math.max(0, Math.floor(Number($('trade-gold').value) || 0)), items }); }
function addToOffer(it, itemId) {
  if (!it.tradable) { notice('Item ini tidak bisa di-trade', 'warn'); return; }
  const items = S.trade.mine.items.map(x => ({ itemId: x.itemId, qty: x.qty }));
  const e = items.find(x => x.itemId === itemId);
  const have = S.inv.filter(s => s.itemId === itemId).reduce((a, s) => a + s.qty, 0);
  if (e) { if (e.qty < have) e.qty++; } else items.push({ itemId, qty: 1 });
  sendOffer(items);
}
function renderOffer(el, offer, mine) {
  el.innerHTML = '';
  for (const o of offer.items) {
    const it = S.items[o.itemId];
    if (!it) continue;
    const c = cell(it, o.qty);
    if (mine) c.onclick = () => sendOffer(S.trade.mine.items.filter(x => x.itemId !== o.itemId));
    el.appendChild(c);
  }
}
function renderTrade() {
  const act = !!S.trade;
  $('trade-idle').classList.toggle('hidden', act);
  $('trade-active').classList.toggle('hidden', !act);
  if (!act) return;
  const t = S.trade;
  $('trade-with').textContent = t.with;
  $('trade-their-gold').textContent = t.theirs.gold;
  renderOffer($('trade-mine'), t.mine, true);
  renderOffer($('trade-theirs'), t.theirs, false);
  $('trade-mine-ok').textContent = t.mineOk ? 'Kamu sudah konfirmasi' : 'Belum konfirmasi';
  $('trade-mine-ok').className = 'ok-flag' + (t.mineOk ? ' yes' : '');
  $('trade-their-ok').textContent = t.theirsOk ? 'Lawan sudah konfirmasi' : 'Lawan belum konfirmasi';
  $('trade-their-ok').className = 'ok-flag' + (t.theirsOk ? ' yes' : '');
  if (document.activeElement !== $('trade-gold')) $('trade-gold').value = t.mine.gold;
  if ($('panel-trade').classList.contains('hidden')) { document.querySelectorAll('.panel').forEach(x => x.classList.add('hidden')); $('panel-trade').classList.remove('hidden'); }
}

// ---------- Undangan ----------
function showInvite(text, yes, no) {
  S.invite = { yes, no };
  $('invite-text').textContent = text;
  $('invite-box').classList.remove('hidden');
  sfx('msg', 0.4);
  clearTimeout(S.inviteTimer);
  S.inviteTimer = setTimeout(() => $('invite-box').classList.add('hidden'), 15000);
}
$('invite-yes').onclick = () => { if (S.invite) send({ t: S.invite.yes }); $('invite-box').classList.add('hidden'); };
$('invite-no').onclick = () => { if (S.invite) send({ t: S.invite.no }); $('invite-box').classList.add('hidden'); };

// ---------- Guild ----------
$('guild-create').onclick = () => send({ t: 'guild_create', name: $('guild-name').value, tag: $('guild-tag').value });
$('guild-invite').onclick = () => send({ t: 'guild_invite', name: $('guild-invite-name').value });
$('guild-leave').onclick = () => { if (confirm('Keluar dari guild?')) send({ t: 'guild_leave' }); };
const RANK_NAME = ['Member', 'Officer', 'Leader'];
function renderGuild(m) {
  $('guild-none').classList.toggle('hidden', !!m.guild);
  $('guild-has').classList.toggle('hidden', !m.guild);
  if (!m.guild) return;
  $('guild-title').textContent = '[' + m.guild.tag + '] ' + m.guild.name + ' (' + m.members.length + '/' + m.guild.max + ')';
  $('guild-admin').classList.toggle('hidden', m.rank < 1);
  const box = $('guild-members');
  box.innerHTML = '';
  for (const mem of m.members) {
    const d = document.createElement('div');
    d.className = 'm';
    const l = document.createElement('span');
    l.innerHTML = '<span class="' + (mem.online ? 'on' : 'off') + '">&#9679;</span> ';
    l.appendChild(document.createTextNode(mem.name + ' Lv' + mem.level + ' - ' + RANK_NAME[mem.rank]));
    d.appendChild(l);
    const r = document.createElement('span');
    if (m.rank >= 1 && mem.name !== S.you.name && mem.rank < m.rank) {
      const k = document.createElement('button'); k.textContent = 'Kick';
      k.onclick = () => send({ t: 'guild_kick', name: mem.name }); r.appendChild(k);
    }
    if (m.rank === 2 && mem.name !== S.you.name) {
      const p = document.createElement('button'); p.textContent = mem.rank === 1 ? 'Turunkan' : 'Promosi';
      p.onclick = () => send({ t: 'guild_rank', name: mem.name, rank: mem.rank === 1 ? 0 : 1 }); r.appendChild(p);
    }
    d.appendChild(r);
    box.appendChild(d);
  }
}
function renderGuildList(rows) {
  const l = $('guild-list');
  l.innerHTML = '';
  if (!rows.length) { l.textContent = 'Belum ada guild.'; return; }
  for (const g of rows) {
    const d = document.createElement('div');
    d.className = 'g';
    d.textContent = '[' + g.tag + '] ' + g.name + ' - ' + g.members + ' anggota';
    l.appendChild(d);
  }
}
function renderRank(rows) {
  const b = $('rank-body');
  b.innerHTML = '';
  rows.forEach((r, i) => {
    const d = document.createElement('div');
    d.className = 'rk';
    const cn = (S.classes.find(c => c.id === r.class_id) || {}).name || '';
    d.innerHTML = '<span><b>#' + (i + 1) + '</b> ' + esc(r.name) + ' <small>(' + esc(cn) + ')</small></span><span>Lv ' + r.level + ' | PvP ' + r.pvp_kills + ' | Boss ' + r.boss_kills + '</span>';
    b.appendChild(d);
  });
}

// ---------- Input ----------
function chatFocused() { return document.activeElement && document.activeElement.tagName === 'INPUT'; }
window.addEventListener('keydown', e => {
  if (!S.inGame) return;
  if (e.key === 'Enter') {
    if (document.activeElement === $('chat-input')) sendChat(); else if (!chatFocused()) { e.preventDefault(); $('chat-input').focus(); }
    return;
  }
  if (e.key === 'Escape') {
    if (chatFocused()) document.activeElement.blur();
    document.querySelectorAll('.panel').forEach(x => x.classList.add('hidden'));
    $('ctx-menu').classList.add('hidden');
    S.target = null; S.auto = false;
    return;
  }
  if (chatFocused()) return;
  const k = e.key.toLowerCase();
  S.keys[k] = true;
  if (k === ' ') { e.preventDefault(); attackNow(true); }
  else if (k === 'q') useSkill();
  else if (k === '1') usePotion('hp');
  else if (k === '2') usePotion('mp');
  else if (k === 'i') togglePanel('inv');
  else if (k === 'c') togglePanel('stat');
  else if (k === 'g') togglePanel('guild');
  else if (k === 't') togglePanel('trade');
  else if (k === 'l') togglePanel('rank');
  else if (k === 'm') toggleMute();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
});
window.addEventListener('keyup', e => { delete S.keys[e.key.toLowerCase()]; });
window.addEventListener('blur', () => { S.keys = {}; });

function keyAxis() {
  const k = S.keys;
  let sx = 0, sy = 0; // arah di layar
  if (k['w'] || k['arrowup']) sy -= 1;
  if (k['s'] || k['arrowdown']) sy += 1;
  if (k['a'] || k['arrowleft']) sx -= 1;
  if (k['d'] || k['arrowright']) sx += 1;
  return [sx, sy];
}
function pushInput() {
  let [sx, sy] = keyAxis();
  if (S.joy) { sx = S.joy.x; sy = S.joy.y; }
  // layar -> dunia isometrik
  let dx = sx + sy, dy = sy - sx;
  const len = Math.hypot(dx, dy);
  if (len > 1) { dx /= len; dy /= len; }
  dx = Math.round(dx * 100) / 100; dy = Math.round(dy * 100) / 100;
  S.input = { dx, dy };
  const key = dx + ',' + dy;
  if (key !== S.sentInput) { S.sentInput = key; send({ t: 'move', dx, dy }); }
}

function nearestMob(maxD) {
  let best = null, bd = maxD;
  for (const m of S.mobs.values()) {
    const d = Math.hypot(m.x - S.px, m.y - S.py);
    if (d < bd) { bd = d; best = m; }
  }
  return best;
}
function attackNow(fromKey) {
  if (S.me.dead) return;
  if (!S.target && fromKey) {
    const m = nearestMob(9);
    if (m) S.target = { k: 'm', id: m.id };
  }
  if (!S.target) return;
  if (fromKey && S.target.k === 'm') S.auto = true;
  send({ t: 'attack', k: S.target.k, id: S.target.id });
}
function useSkill() {
  if (S.me.dead || !S.you) return;
  const sk = S.skills[S.you.classId];
  if (!sk) return;
  if (sk.type !== 'heal' && !S.target) {
    const m = nearestMob(9);
    if (m) S.target = { k: 'm', id: m.id }; else return;
  }
  if (performance.now() - S.lastSkill < sk.cd) return;
  S.lastSkill = performance.now();
  send({ t: 'skill', k: S.target ? S.target.k : 'm', id: S.target ? S.target.id : 0 });
}
function usePotion(kind) {
  for (let i = 0; i < S.inv.length; i++) {
    const it = S.items[S.inv[i].itemId];
    if (!it || it.type !== 'potion') continue;
    if ((kind === 'hp' && it.heal_hp > 0) || (kind === 'mp' && it.heal_mp > 0)) { send({ t: 'use', slot: i }); sfx('click', 0.25); return; }
  }
  notice('Tidak punya potion ' + kind.toUpperCase(), 'warn');
}
$('slot-atk').onclick = () => attackNow(true);
$('slot-skill').onclick = useSkill;
$('slot-hp').onclick = () => usePotion('hp');
$('slot-mp').onclick = () => usePotion('mp');

setInterval(() => {
  if (!S.inGame || S.me.dead) return;
  if (S.keys[' '] && !chatFocused()) attackNow(false);
  else if (S.auto && S.target && S.target.k === 'm') attackNow(false);
}, 250);

// ---------- Klik di canvas ----------
const canvas = $('canvas');
const ctx = canvas.getContext('2d');
function toScreen(x, y) { return [(x - y) * TW - S.camX, (x + y) * TH - S.camY]; }
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  if (!S.inGame) return;
  $('ctx-menu').classList.add('hidden');
  const mx = e.clientX / S.scale, my = e.clientY / S.scale;
  let best = null, bd = 9999;
  const test = (kind, ent, name, rad, ty) => {
    const [sx, sy] = toScreen(ent.x, ent.y);
    const d = Math.hypot(mx - sx, my - (sy - ty));
    if (d < rad && d < bd) { bd = d; best = { k: kind, id: ent.id, ent, name }; }
  };
  for (const m of S.mobs.values()) test('m', m, '', m.b ? 90 : 30, m.b ? 50 : 18);
  for (const p of S.players.values()) if (!p.d) test('p', p, p.n, 30, 24);
  if (!best) return;
  if (best.k === 'm') { S.target = { k: 'm', id: best.id }; S.auto = true; sfx('click', 0.2); return; }
  S.target = { k: 'p', id: best.id }; S.auto = false;
  const menu = $('ctx-menu');
  menu.innerHTML = '';
  const hd = document.createElement('div'); hd.className = 'hd'; hd.textContent = best.name + ' Lv' + best.ent.l; menu.appendChild(hd);
  const opt = (label, fn) => { const d = document.createElement('div'); d.textContent = label; d.onclick = () => { fn(); menu.classList.add('hidden'); }; menu.appendChild(d); };
  opt('Serang (PvP)', () => { S.target = { k: 'p', id: best.id }; attackNow(false); });
  opt('Trade', () => send({ t: 'trade_req', name: best.name }));
  opt('Pesan Pribadi', () => setChannel('private', best.name));
  if (S.you.guildRank >= 1) opt('Undang Guild', () => send({ t: 'guild_invite', name: best.name }));
  menu.style.left = Math.min(e.clientX, window.innerWidth - 150) + 'px';
  menu.style.top = Math.min(e.clientY, window.innerHeight - 150) + 'px';
  menu.classList.remove('hidden');
});

// ---------- Sentuh (mobile) ----------
(function initTouch() {
  const joy = $('joystick'), stick = $('stick');
  let id = null;
  function upd(t) {
    const r = joy.getBoundingClientRect();
    let dx = t.clientX - (r.left + r.width / 2), dy = t.clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy), max = r.width / 2;
    if (len > max) { dx = dx / len * max; dy = dy / len * max; }
    stick.style.left = (35 + dx) + 'px'; stick.style.top = (35 + dy) + 'px';
    S.joy = len < 8 ? { x: 0, y: 0 } : { x: dx / max, y: dy / max };
  }
  joy.addEventListener('touchstart', e => { e.preventDefault(); id = e.changedTouches[0].identifier; upd(e.changedTouches[0]); }, { passive: false });
  joy.addEventListener('touchmove', e => { e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === id) upd(t); }, { passive: false });
  const end = e => { for (const t of e.changedTouches) if (t.identifier === id) { id = null; S.joy = null; stick.style.left = '35px'; stick.style.top = '35px'; } };
  joy.addEventListener('touchend', end); joy.addEventListener('touchcancel', end);
  $('m-atk').addEventListener('touchstart', e => { e.preventDefault(); attackNow(true); }, { passive: false });
  $('m-skill').addEventListener('touchstart', e => { e.preventDefault(); useSkill(); }, { passive: false });
  window.addEventListener('touchstart', () => {
    if (!S.touch) { S.touch = true; $('joystick').classList.remove('hidden'); $('mobile-btns').classList.remove('hidden'); }
  }, { once: true });
})();

// ---------- Render ----------
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  S.scale = w < 900 ? 0.75 : 1;
  canvas.width = w; canvas.height = h;
  S.w = w / S.scale; S.h = h / S.scale;
}
window.addEventListener('resize', resize);

function drawLabel(text, x, y, color, size) {
  ctx.font = 'bold ' + (size || 11) + 'px Segoe UI, Arial';
  ctx.textAlign = 'center';
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.85)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color; ctx.fillText(text, x, y);
}
function drawHp(x, y, w, ratio, color) {
  ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, 6);
  ctx.fillStyle = color; ctx.fillRect(x - w / 2, y, w * Math.max(0, Math.min(1, ratio)), 4);
}

function drawChar(classId, dir, frame, sx, sy, alpha) {
  const im = img('chars/' + CLASS_NAMES[classId]);
  const sh = img('fx/shadow');
  if (sh) ctx.drawImage(sh, sx - 20, sy - 8);
  if (!im) return;
  const f = dir * 2 + frame;
  ctx.globalAlpha = alpha === undefined ? 1 : alpha;
  ctx.drawImage(im, f * 32, 0, 32, 48, sx - 24, sy - 66, 48, 72);
  ctx.globalAlpha = 1;
}

function render(dt) {
  ctx.setTransform(S.scale, 0, 0, S.scale, 0, 0);
  ctx.fillStyle = '#0d0b14';
  ctx.fillRect(0, 0, S.w, S.h);
  const now = performance.now();
  S.camX = (S.px - S.py) * TW - S.w / 2;
  S.camY = (S.px + S.py) * TH - S.h / 2 + 20;

  // rentang tile terlihat
  const inv = (sx, sy) => { const wx = (sx + S.camX) / TW, wy = (sy + S.camY) / TH; return [(wx + wy) / 2, (wy - wx) / 2]; };
  const cs = [inv(0, 0), inv(S.w, 0), inv(0, S.h), inv(S.w, S.h)];
  const minX = Math.max(0, Math.floor(Math.min(...cs.map(c => c[0])) - 2)), maxX = Math.min(S.map.w - 1, Math.ceil(Math.max(...cs.map(c => c[0])) + 2));
  const minY = Math.max(0, Math.floor(Math.min(...cs.map(c => c[1])) - 2)), maxY = Math.min(S.map.h - 1, Math.ceil(Math.max(...cs.map(c => c[1])) + 2));

  for (let ty = minY; ty <= maxY; ty++) for (let tx = minX; tx <= maxX; tx++) {
    const [sx, sy] = toScreen(tx + 0.5, ty + 0.5);
    if (sx < -40 || sx > S.w + 40 || sy < -24 || sy > S.h + 24) continue;
    const t = img('tiles/' + tileKind(tx, ty));
    if (t) ctx.drawImage(t, sx - 32, sy - 16);
  }

  // interpolasi
  const k = Math.min(1, dt * 12);
  for (const e of S.players.values()) { e.x += (e.tx - e.x) * k; e.y += (e.ty - e.y) * k; }
  for (const e of S.mobs.values()) { e.x += (e.tx - e.x) * k; e.y += (e.ty - e.y) * k; }

  // prediksi gerak pemain lokal
  if (!S.me.dead) {
    const sp = S.you.stats.speed;
    const len = Math.hypot(S.input.dx, S.input.dy);
    S.moving = len > 0.01;
    if (S.moving) {
      const kk = sp * dt / Math.max(1, len);
      S.px += S.input.dx * kk; S.py += S.input.dy * kk;
      S.dir = dirFromWorld(S.input.dx, S.input.dy);
    }
    const ex = S.me.x - S.px, ey = S.me.y - S.py;
    const bl = Math.min(1, dt * 5);
    S.px += ex * bl; S.py += ey * bl;
  } else { S.moving = false; }
  S.px = Math.max(0.5, Math.min(S.map.w - 0.5, S.px));
  S.py = Math.max(0.5, Math.min(S.map.h - 0.5, S.py));

  // daftar gambar terurut kedalaman
  const list = [];
  for (const d of S.deco) {
    const [sx, sy] = toScreen(d.x, d.y);
    if (sx < -120 || sx > S.w + 120 || sy < -60 || sy > S.h + 160) continue;
    list.push({ z: d.x + d.y, f: () => { const c = DECO_IMG[d.k]; const im = img(c[0]); if (im) ctx.drawImage(im, sx - c[1], sy - c[2]); } });
  }
  for (const m of S.mobs.values()) {
    const [sx, sy] = toScreen(m.x, m.y);
    if (sx < -150 || sx > S.w + 150 || sy < -100 || sy > S.h + 200) continue;
    list.push({ z: m.x + m.y, f: () => {
      const def = S.mobDefs[m.k] || { name: '?' };
      const im = img('mobs/' + m.k);
      const sh = img('fx/shadow');
      if (sh) ctx.drawImage(sh, sx - (m.b ? 60 : 20), sy - 8, m.b ? 120 : 40, m.b ? 40 : 20);
      if (im) ctx.drawImage(im, sx - im.naturalWidth / 2, sy - im.naturalHeight + 8);
      const top = sy - (im ? im.naturalHeight : 40) - 2;
      if (m.hp < m.mh || (S.target && S.target.k === 'm' && S.target.id === m.id)) drawHp(sx, top, m.b ? 90 : 36, m.hp / m.mh, '#e85a5a');
      drawLabel(def.name, sx, top - 4, m.b ? '#ff8a4a' : '#ffd0d0', m.b ? 13 : 11);
      if (S.target && S.target.k === 'm' && S.target.id === m.id) { ctx.strokeStyle = '#ff4040'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(sx, sy, m.b ? 50 : 22, m.b ? 22 : 10, 0, 0, 7); ctx.stroke(); }
    } });
  }
  for (const p of S.players.values()) {
    const [sx, sy] = toScreen(p.x, p.y);
    if (sx < -60 || sx > S.w + 60 || sy < -60 || sy > S.h + 100) continue;
    list.push({ z: p.x + p.y, f: () => {
      const mv = now - p.mv < 250;
      drawChar(p.c, p.dir, mv && Math.floor(now / 180) % 2 ? 1 : 0, sx, sy, p.d ? 0.4 : 1);
      const col = p.pk ? '#ff4a4a' : p.fl ? '#ffa040' : '#ffffff';
      drawHp(sx, sy - 82, 36, p.hp / p.mh, p.pk ? '#e84a4a' : '#5ae87a');
      drawLabel((p.g ? '[' + p.g + '] ' : '') + p.n + ' Lv' + p.l, sx, sy - 88, col);
      if (S.target && S.target.k === 'p' && S.target.id === p.id) { ctx.strokeStyle = '#ff4040'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(sx, sy, 22, 10, 0, 0, 7); ctx.stroke(); }
    } });
  }
  {
    const [sx, sy] = toScreen(S.px, S.py);
    list.push({ z: S.px + S.py, f: () => {
      const y = S.you;
      drawChar(y.classId, S.dir, S.moving && Math.floor(now / 180) % 2 ? 1 : 0, sx, sy, S.me.dead ? 0.4 : 1);
      drawHp(sx, sy - 82, 40, S.me.hp / (S.me.maxHp || y.maxHp), y.pk ? '#e84a4a' : '#5ae87a');
      drawLabel((y.guild ? '[' + y.guild.tag + '] ' : '') + y.name + ' Lv' + y.level, sx, sy - 88, y.pk ? '#ff4a4a' : '#f5d062');
    } });
  }
  list.sort((a, b) => a.z - b.z);
  for (const o of list) o.f();

  // efek
  S.fx = S.fx.filter(f => now - f.t0 < f.d);
  for (const f of S.fx) {
    const t = (now - f.t0) / f.d;
    if (f.t === 'text') {
      const [sx, sy] = toScreen(f.x, f.y);
      ctx.globalAlpha = 1 - t * t;
      drawLabel(f.s, sx, sy - 60 - t * 40, f.c, f.big ? 20 : 14);
      ctx.globalAlpha = 1;
    } else if (f.t === 'spark') {
      const [sx, sy] = toScreen(f.x, f.y);
      const im = img(f.i);
      if (im) { ctx.globalAlpha = 1 - t; const s = f.sz * (0.6 + t * 0.8); ctx.drawImage(im, sx - s / 2, sy - 24 - s / 2, s, s); ctx.globalAlpha = 1; }
    } else if (f.t === 'proj') {
      const x = f.x + (f.tx - f.x) * t, y = f.y + (f.ty - f.y) * t;
      const [sx, sy] = toScreen(x, y);
      const im = img(f.i);
      if (!im) continue;
      if (f.i === 'fx/arrow') {
        const [ax, ay] = toScreen(f.x, f.y), [bx, by] = toScreen(f.tx, f.ty);
        ctx.save(); ctx.translate(sx, sy - 30); ctx.rotate(Math.atan2(by - ay, bx - ax)); ctx.drawImage(im, -12, -4); ctx.restore();
      } else ctx.drawImage(im, sx - f.sz / 2, sy - 30 - f.sz / 2, f.sz, f.sz);
    } else if (f.t === 'ring') {
      const [sx, sy] = toScreen(f.x, f.y);
      const im = img('fx/ring');
      if (!im) continue;
      const w = f.r * 2 * TW * (0.4 + t * 0.7), h = w / 2;
      ctx.globalAlpha = (1 - t) * 0.9;
      if (f.red) { ctx.fillStyle = 'rgba(255,60,30,.25)'; ctx.beginPath(); ctx.ellipse(sx, sy, w / 2, h / 2, 0, 0, 7); ctx.fill(); }
      ctx.drawImage(im, sx - w / 2, sy - h / 2, w, h);
      ctx.globalAlpha = 1;
    }
  }

  drawMinimap();
}

function drawMinimap() {
  const mc = $('minimap'), g = mc.getContext('2d');
  const w = mc.width, sc = w / S.map.w;
  g.clearRect(0, 0, w, w);
  for (const z of S.zones) { g.fillStyle = z.color; g.fillRect(z.x1 * sc, z.y1 * sc, (z.x2 - z.x1 + 1) * sc, (z.y2 - z.y1 + 1) * sc); }
  g.fillStyle = '#ff5050';
  for (const m of S.mobs.values()) g.fillRect(m.x * sc - 1, m.y * sc - 1, m.b ? 5 : 2, m.b ? 5 : 2);
  for (const p of S.players.values()) { g.fillStyle = p.pk ? '#ff2020' : '#60b0ff'; g.fillRect(p.x * sc - 1.5, p.y * sc - 1.5, 3, 3); }
  g.fillStyle = '#fff'; g.fillRect(S.px * sc - 2.5, S.py * sc - 2.5, 5, 5);
  g.fillStyle = '#ffd040'; g.fillRect(S.npc.x * sc - 1.5, S.npc.y * sc - 1.5, 3, 3);
}

let last = performance.now(), hudT = 0;
function loop(t) {
  const dt = Math.min(0.1, (t - last) / 1000);
  last = t;
  if (S.inGame && S.you) {
    pushInput();
    render(dt);
    hudT += dt;
    if (hudT > 0.08) { hudT = 0; updateBars(); }
  }
  requestAnimationFrame(loop);
}

resize();
connect();
requestAnimationFrame(loop);
