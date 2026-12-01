'use strict';
// Logika inti game (otoritatif di server): combat, PK, raid, trade, guild, chat, tick dunia.
const config = require('./config');
const db = require('./db');
const data = require('./data');
const P = require('./player');
const W = require('./world');

const G = config.game;
const world = W.world;
const NPC = { x: 32, y: 30 };
const VIEW = 30;
const FLAG_MS = 15000;

const players = new Map();   // characterId -> player
const byName = new Map();    // nama lowercase -> player
const guilds = new Map();    // guildId -> {id,name,tag}
const bossState = new Map(); // mobId -> sedang mati?
let itemsById = {};
let classesById = {};
let events = [];

const logErr = e => console.error('[game]', e && e.message ? e.message : e);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r2 = n => Math.round(n * 100) / 100;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function cint(v, min, max, def) {
  v = Math.floor(Number(v));
  if (!Number.isFinite(v)) return def;
  return clamp(v, min, max);
}

function cleanText(s, max) {
  return String(s == null ? '' : s).split('').filter(c => { const k = c.charCodeAt(0); return k >= 32 && k !== 127; }).join('').trim().slice(0, max);
}

// ---------- Kirim data ----------
function send(p, obj) {
  if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(obj));
}
function broadcast(obj) {
  const s = JSON.stringify(obj);
  for (const p of players.values()) if (p.ws && p.ws.readyState === 1) p.ws.send(s);
}
function notice(p, msg, kind) { send(p, { t: 'notice', msg, kind: kind || 'info' }); }
function sysChat(msg) { broadcast({ t: 'chat', ch: 'system', from: 'System', msg, ts: Date.now() }); }
function pushEv(ev) { if (events.length < 600) events.push(ev); }
function dmgEv(x, y, v, crit, tk, tid) { pushEv({ e: 'dmg', x: r2(x), y: r2(y), v, c: crit ? 1 : 0, tk, tid }); }

function guildOf(p) { return p.guildId ? guilds.get(p.guildId) : null; }
async function loadGuild(id) {
  if (!id || guilds.has(id)) return;
  const g = await db.getGuild(id);
  if (g) guilds.set(g.id, { id: g.id, name: g.name, tag: g.tag });
}

function youPayload(p) {
  const s = p.stats;
  const g = guildOf(p);
  return {
    id: p.id, name: p.name, classId: p.classId, level: p.level, exp: p.exp, expNext: data.expForLevel(p.level),
    hp: Math.round(p.hp), maxHp: s.maxHp, mp: Math.round(p.mp), maxMp: s.maxMp, gold: p.gold, statPoints: p.statPoints,
    stats: { str: s.str, int: s.int, dex: s.dex, vit: s.vit, atk: s.atk, matk: s.matk, def: s.def, crit: Math.round(s.crit * 100), attackCd: s.attackCd, range: s.range, speed: s.speed },
    equip: p.equip, karma: p.karma, pk: P.isPK(p), pkKills: p.pkKills, pvpKills: p.pvpKills, pvpDeaths: p.pvpDeaths,
    mobKills: p.mobKills, bossKills: p.bossKills, guild: g ? { name: g.name, tag: g.tag } : null, guildRank: p.guildRank,
    x: r2(p.x), y: r2(p.y)
  };
}
function sendYou(p) { send(p, { t: 'you', you: youPayload(p) }); }
function sendInv(p) { send(p, { t: 'inv', inv: p.inv }); }

function mobDefs() {
  const out = {};
  for (const [k, v] of Object.entries(data.MOBS)) out[k] = { name: v.name, color: v.color, boss: false };
  for (const [k, v] of Object.entries(data.BOSSES)) out[k] = { name: v.name, color: v.color, boss: true };
  return out;
}

function enterPayload(p) {
  return {
    t: 'enter', you: youPayload(p), inv: p.inv,
    items: Object.values(itemsById), classes: Object.values(classesById), skills: P.CLASS_SKILLS,
    zones: data.ZONES, shop: data.SHOP, npc: NPC, map: { w: data.MAP_W, h: data.MAP_H },
    mobs: mobDefs(), config: { pvpMinLevel: G.pvpMinLevel, pkRedThreshold: G.pkRedThreshold, maxInventory: G.maxInventory, guildCreateCost: G.guildCreateCost, chatMaxLength: G.chatMaxLength }
  };
}

// ---------- Init, join, leave, save ----------
function init(items, classes) {
  itemsById = {};
  classesById = {};
  for (const i of items) itemsById[i.id] = i;
  for (const c of classes) classesById[c.id] = c;
  W.init();
}

async function join(ws, row) {
  const cls = classesById[row.class_id];
  if (!cls) throw new Error('Class tidak valid');
  const invRows = await db.getInventory(row.id);
  const p = P.createPlayer(row, cls, invRows, itemsById);
  p.ws = ws;
  p.input = { dx: 0, dy: 0 };
  p.safe = false;
  p.lastHit = 0;
  p.lastPotion = 0;
  p.tradeInvite = null;
  p.guildInvite = null;
  p.x = clamp(p.x, 1, data.MAP_W - 1);
  p.y = clamp(p.y, 1, data.MAP_H - 1);
  await loadGuild(p.guildId);
  if (p.guildId && !guilds.has(p.guildId)) { p.guildId = null; p.guildRank = 0; }
  players.set(p.id, p);
  byName.set(p.name.toLowerCase(), p);
  send(p, enterPayload(p));
  return p;
}

function savePlayer(p) {
  p.saveChain = (p.saveChain || Promise.resolve()).then(async () => {
    try {
      const needInv = p.dirty;
      p.dirty = false;
      await db.saveCharacter(p);
      if (needInv) await db.saveInventory(p.id, p.inv.map(s => ({ itemId: s.itemId, qty: s.qty })));
    } catch (e) { p.dirty = true; logErr(e); }
  });
  return p.saveChain;
}

async function leave(p) {
  cancelTrade(p, 'Lawan trade keluar');
  players.delete(p.id);
  if (byName.get(p.name.toLowerCase()) === p) byName.delete(p.name.toLowerCase());
  p.ws = null;
  await savePlayer(p);
}

function saveAll() {
  return Promise.all(Array.from(players.values()).map(savePlayer));
}

// ---------- Reward & kill ----------
function giveExp(p, amount) {
  const ups = P.gainExp(p, amount, itemsById);
  if (ups) {
    pushEv({ e: 'lvl', id: p.id, x: r2(p.x), y: r2(p.y) });
    notice(p, 'Level up! Sekarang level ' + p.level, 'good');
  }
  sendYou(p);
}

function giveItem(p, itemId, qty) {
  const it = itemsById[itemId];
  if (!it) return false;
  if (!P.addItem(p, it, qty)) { notice(p, 'Inventory penuh!', 'warn'); return false; }
  notice(p, 'Mendapat ' + it.name + ' x' + qty, 'loot');
  return true;
}

function rollDrops(p, drops) {
  for (const d of drops) {
    if (Math.random() < d[1]) giveItem(p, d[0], Math.floor(rand(d[2], d[3] + 1)));
  }
  sendInv(p);
}

function onMobKilled(m, killer) {
  pushEv({ e: 'die', x: r2(m.x), y: r2(m.y), k: 'm', key: m.key });
  if (m.isBoss) { onBossKilled(m); return; }
  const t = data.MOBS[m.key];
  killer.mobKills++;
  killer.gold += Math.floor(rand(t.gold[0], t.gold[1] + 1));
  giveExp(killer, t.exp);
  rollDrops(killer, t.drops);
}

// Hadiah raid dibagi sesuai kontribusi damage; top damage dapat kesempatan drop ekstra
function onBossKilled(m) {
  const cfg = data.BOSSES[m.key];
  const parts = [];
  let total = 0;
  for (const [pid, dmg] of m.dmgBy) {
    const pl = players.get(pid);
    if (pl) { parts.push({ pl, dmg }); total += dmg; }
  }
  if (!parts.length) return;
  parts.sort((a, b) => b.dmg - a.dmg);
  const top = parts[0];
  for (const { pl, dmg } of parts) {
    const share = dmg / total;
    if (share < 0.01) continue;
    pl.bossKills++;
    const gold = Math.floor(cfg.gold * share);
    pl.gold += gold;
    giveExp(pl, Math.floor(cfg.exp * share));
    notice(pl, 'Hadiah raid: +' + gold + ' gold (kontribusi ' + Math.round(share * 100) + '%)', 'good');
    for (const d of cfg.drops) {
      if ((pl === top.pl && Math.random() < d[1]) || Math.random() < d[2]) giveItem(pl, d[0], 1);
    }
    sendInv(pl);
    sendYou(pl);
  }
  sysChat(cfg.name + ' telah dikalahkan oleh ' + parts.length + ' pemain! Damage tertinggi: ' + top.pl.name + ' (' + Math.round(top.dmg) + ')');
  db.logBossKill(m.key, parts.length, top.pl.id, Math.round(top.dmg)).catch(logErr);
}

// killer = player (PvP) atau null (monster)
function killPlayer(v, killer) {
  if (v.dead) return;
  const t = Date.now();
  v.dead = true;
  v.deadAt = t;
  v.hp = 0;
  v.input = { dx: 0, dy: 0 };
  cancelTrade(v, 'Kamu mati');
  pushEv({ e: 'die', x: r2(v.x), y: r2(v.y), k: 'p', id: v.id });
  send(v, { t: 'dead', by: killer ? killer.name : 'monster' });
  if (!killer) return;

  const wasPK = P.isPK(v);
  const innocent = !wasPK && v.pvpFlagUntil < t;
  v.pvpDeaths++;
  killer.pvpKills++;
  let karma = 0, gold = 0;
  if (innocent) {
    const before = P.isPK(killer);
    karma = G.pkKarmaPenalty;
    killer.karma += karma;
    killer.pkKills++;
    pushEv({ e: 'pk', x: r2(v.x), y: r2(v.y), id: killer.id, vid: v.id });
    notice(killer, 'Kamu membunuh player tidak bersalah! Karma +' + karma, 'warn');
    if (!before && P.isPK(killer)) sysChat(killer.name + ' kini menjadi Player Killer (PK)! Hati-hati.');
  } else if (wasPK) {
    killer.karma = Math.max(0, killer.karma - 30);
    notice(killer, 'Kamu mengalahkan PK ' + v.name + '. Karma berkurang.', 'good');
  }
  if (wasPK) {
    gold = Math.floor(v.gold * G.pkDeathGoldLossPct / 100);
    v.gold -= gold;
    killer.gold += gold;
    if (gold > 0) { notice(v, 'Kamu kehilangan ' + gold + ' gold karena mati sebagai PK', 'warn'); notice(killer, 'Mendapat ' + gold + ' gold dari PK', 'loot'); }
  }
  db.logPvp(killer.id, v.id, innocent, karma, gold, 1).catch(logErr);
  sendYou(killer);
  sendYou(v);
}

function respawn(p) {
  p.dead = false;
  p.x = 32 + rand(-3, 3);
  p.y = 32 + rand(-3, 3);
  p.hp = Math.round(p.stats.maxHp * 0.6);
  p.mp = Math.round(p.stats.maxMp * 0.6);
  p.lastHit = 0;
  p.pvpFlagUntil = 0;
  p.input = { dx: 0, dy: 0 };
  send(p, { t: 'respawn', x: r2(p.x), y: r2(p.y) });
  sendYou(p);
}

function mobHitsPlayer(m, pl, dmg) {
  if (pl.dead || pl.safe) return;
  pl.hp -= dmg;
  pl.lastHit = Date.now();
  dmgEv(pl.x, pl.y, dmg, false, 'p', pl.id);
  if (pl.hp <= 0) killPlayer(pl, null);
}

// ---------- Combat ----------
function resolveTarget(msg) {
  const id = Number(msg.id);
  if (!Number.isInteger(id)) return null;
  if (msg.k === 'm') {
    const m = world.mobs.get(id);
    return m && !m.dead ? { kind: 'm', ent: m } : null;
  }
  if (msg.k === 'p') {
    const o = players.get(id);
    return o && !o.dead ? { kind: 'p', ent: o } : null;
  }
  return null;
}

function canPvp(p, t) {
  if (t === p) return false;
  if (p.safe || t.safe) { notice(p, 'Tidak bisa PvP di zona aman', 'warn'); return false; }
  if (p.level < G.pvpMinLevel || t.level < G.pvpMinLevel) { notice(p, 'PvP aktif mulai level ' + G.pvpMinLevel, 'warn'); return false; }
  if (p.guildId && p.guildId === t.guildId) { notice(p, 'Tidak bisa menyerang anggota guild', 'warn'); return false; }
  return true;
}

function dealMob(p, m, dmg, crit) {
  dmgEv(m.x, m.y, dmg, crit, 'm', m.id);
  if (W.damageMob(m, p, dmg)) onMobKilled(m, p);
}

function dealPlayer(p, t, dmg, crit) {
  const now = Date.now();
  // Menyerang player yang tidak PK dan tidak sedang flag = agresor
  if (!P.isPK(t) && t.pvpFlagUntil <= now) p.pvpFlagUntil = now + FLAG_MS;
  t.hp -= dmg;
  t.lastHit = now;
  dmgEv(t.x, t.y, dmg, crit, 'p', t.id);
  if (t.hp <= 0) killPlayer(t, p);
}

function basicAttack(p, msg) {
  const now = Date.now();
  if (now - p.lastAttack < p.stats.attackCd - 60) return;
  const tg = resolveTarget(msg);
  if (!tg) return;
  if (dist(p, tg.ent) > p.stats.range + 1.2) return;
  if (tg.kind === 'p' && !canPvp(p, tg.ent)) return;
  p.lastAttack = now;
  const crit = Math.random() < p.stats.crit;
  const power = P.basicPower(p) * (crit ? 1.7 : 1);
  pushEv({ e: 'atk', id: p.id, c: p.classId, tx: r2(tg.ent.x), ty: r2(tg.ent.y) });
  if (tg.kind === 'm') dealMob(p, tg.ent, data.physDamage(power, tg.ent.def), crit);
  else dealPlayer(p, tg.ent, data.physDamage(power, tg.ent.stats.def), crit);
}

function useSkill(p, msg) {
  const sk = P.CLASS_SKILLS[p.classId];
  const now = Date.now();
  if (!sk || now - p.lastSkill < sk.cd) return;
  if (p.mp < sk.mp) { notice(p, 'MP tidak cukup', 'warn'); return; }

  if (sk.type === 'heal') {
    p.mp -= sk.mp;
    p.lastSkill = now;
    const amt = Math.round(p.stats.matk * 1.6 + 40);
    pushEv({ e: 'skill', c: p.classId, id: p.id, x: r2(p.x), y: r2(p.y), r: sk.radius });
    for (const o of players.values()) {
      if (o.dead || dist(p, o) > sk.radius) continue;
      const before = o.hp;
      o.hp = Math.min(o.stats.maxHp, o.hp + amt);
      if (o.hp > before) pushEv({ e: 'heal', x: r2(o.x), y: r2(o.y), v: Math.round(o.hp - before) });
    }
    return;
  }

  const tg = resolveTarget(msg);
  if (!tg) return;
  if (dist(p, tg.ent) > sk.range + 1.2) return;
  if (tg.kind === 'p' && !canPvp(p, tg.ent)) return;
  p.mp -= sk.mp;
  p.lastSkill = now;
  pushEv({ e: 'skill', c: p.classId, id: p.id, x: r2(tg.ent.x), y: r2(tg.ent.y), r: sk.radius, fx: r2(p.x), fy: r2(p.y) });
  const crit = Math.random() < p.stats.crit;
  const power = (sk.type === 'magic' ? p.stats.matk : p.stats.atk) * sk.mult * (crit ? 1.5 : 1);

  if (tg.kind === 'p') {
    dealPlayer(p, tg.ent, data.physDamage(power, tg.ent.stats.def), crit);
    return;
  }
  const center = tg.ent;
  const hit = [];
  for (const m of world.mobs.values()) {
    if (m.dead) continue;
    if (m === center || (sk.radius > 0 && W.dist(m.x, m.y, center.x, center.y) <= sk.radius)) hit.push(m);
  }
  for (const m of hit) dealMob(p, m, data.physDamage(power, m.def), crit);
}

// ---------- Inventori, equipment, toko ----------
function removeSlot(p, idx, qty) {
  const s = p.inv[idx];
  if (!s) return;
  s.qty -= qty;
  if (s.qty <= 0) p.inv.splice(idx, 1);
  p.dirty = true;
}

function clampVitals(p) {
  if (p.hp > p.stats.maxHp) p.hp = p.stats.maxHp;
  if (p.mp > p.stats.maxMp) p.mp = p.stats.maxMp;
}

function useItem(p, msg) {
  const idx = Number(msg.slot);
  if (!Number.isInteger(idx)) return;
  const s = p.inv[idx];
  if (!s) return;
  const it = itemsById[s.itemId];
  if (!it) return;
  if (it.type === 'potion') {
    const now = Date.now();
    if (now - p.lastPotion < 800) return;
    if (it.heal_hp > 0 && it.heal_mp <= 0 && p.hp >= p.stats.maxHp) { notice(p, 'HP sudah penuh', 'warn'); return; }
    if (it.heal_mp > 0 && it.heal_hp <= 0 && p.mp >= p.stats.maxMp) { notice(p, 'MP sudah penuh', 'warn'); return; }
    p.lastPotion = now;
    removeSlot(p, idx, 1);
    p.hp = Math.min(p.stats.maxHp, p.hp + it.heal_hp);
    p.mp = Math.min(p.stats.maxMp, p.mp + it.heal_mp);
    if (it.heal_hp > 0) pushEv({ e: 'heal', x: r2(p.x), y: r2(p.y), v: it.heal_hp });
    sendInv(p);
    sendYou(p);
  } else if (it.type === 'weapon' || it.type === 'armor' || it.type === 'accessory') {
    equipItem(p, idx, it);
  }
}

function equipItem(p, idx, it) {
  if (p.level < it.req_level) { notice(p, 'Butuh level ' + it.req_level, 'warn'); return; }
  if (it.req_class && it.req_class !== p.classId) { notice(p, 'Item ini tidak untuk class kamu', 'warn'); return; }
  const old = p.equip[it.type];
  removeSlot(p, idx, 1);
  p.equip[it.type] = it.id;
  if (old) P.addItem(p, itemsById[old], 1);
  P.recalc(p, itemsById);
  clampVitals(p);
  p.dirty = true;
  sendInv(p);
  sendYou(p);
}

function unequip(p, msg) {
  const slot = msg.slot;
  if (slot !== 'weapon' && slot !== 'armor' && slot !== 'accessory') return;
  const id = p.equip[slot];
  if (!id) return;
  const it = itemsById[id];
  if (!P.canAdd(p, it, 1)) { notice(p, 'Inventory penuh', 'warn'); return; }
  P.addItem(p, it, 1);
  p.equip[slot] = null;
  P.recalc(p, itemsById);
  clampVitals(p);
  p.dirty = true;
  sendInv(p);
  sendYou(p);
}

function nearNpc(p) { return Math.hypot(p.x - NPC.x, p.y - NPC.y) <= 10; }

function buy(p, msg) {
  if (!nearNpc(p)) { notice(p, 'Dekati NPC toko di kota', 'warn'); return; }
  if (P.isPK(p)) { notice(p, 'Player Killer ditolak oleh penjaga toko!', 'warn'); return; }
  const id = cint(msg.itemId, 1, 1e9, 0);
  const it = itemsById[id];
  if (!it || data.SHOP.indexOf(id) < 0) return;
  const qty = cint(msg.qty, 1, it.stackable ? 99 : 5, 1);
  const cost = it.buy_price * qty;
  if (p.gold < cost) { notice(p, 'Gold tidak cukup', 'warn'); return; }
  if (!P.addItem(p, it, qty)) { notice(p, 'Inventory penuh', 'warn'); return; }
  p.gold -= cost;
  notice(p, 'Membeli ' + it.name + ' x' + qty, 'good');
  sendInv(p);
  sendYou(p);
}

function sell(p, msg) {
  if (!nearNpc(p)) { notice(p, 'Dekati NPC toko di kota', 'warn'); return; }
  const idx = Number(msg.slot);
  if (!Number.isInteger(idx)) return;
  const s = p.inv[idx];
  if (!s) return;
  const it = itemsById[s.itemId];
  if (!it || it.sell_price <= 0) { notice(p, 'Item ini tidak bisa dijual', 'warn'); return; }
  const qty = cint(msg.qty, 1, s.qty, 1);
  p.gold += it.sell_price * qty;
  removeSlot(p, idx, qty);
  notice(p, 'Menjual ' + it.name + ' x' + qty, 'good');
  sendInv(p);
  sendYou(p);
}

function addStat(p, msg) {
  if (p.statPoints <= 0) return;
  const map = { str: 'strBonus', int: 'intBonus', dex: 'dexBonus', vit: 'vitBonus' };
  const key = map[msg.stat];
  if (!key) return;
  p[key]++;
  p.statPoints--;
  P.recalc(p, itemsById);
  p.dirty = true;
  sendYou(p);
}

// ---------- Chat ----------
function chat(p, msg) {
  const now = Date.now();
  if (now - p.lastChat < G.chatCooldownMs) { notice(p, 'Terlalu cepat mengirim chat', 'warn'); return; }
  const text = cleanText(msg.msg, G.chatMaxLength);
  if (!text) return;
  const g = guildOf(p);
  const base = { t: 'chat', ch: msg.ch, from: p.name, msg: text, ts: now, pk: P.isPK(p), tag: g ? g.tag : null };
  if (msg.ch === 'global') {
    p.lastChat = now;
    broadcast(base);
    db.logChat('global', p.id, null, null, text).catch(logErr);
  } else if (msg.ch === 'local') {
    p.lastChat = now;
    for (const o of players.values()) if (dist(p, o) <= 20) send(o, base);
  } else if (msg.ch === 'guild') {
    if (!p.guildId) { notice(p, 'Kamu belum punya guild', 'warn'); return; }
    p.lastChat = now;
    for (const o of players.values()) if (o.guildId === p.guildId) send(o, base);
    db.logChat('guild', p.id, null, p.guildId, text).catch(logErr);
  } else if (msg.ch === 'private') {
    const o = byName.get(String(msg.to || '').toLowerCase());
    if (!o || o === p) { notice(p, 'Player tidak ditemukan / tidak online', 'warn'); return; }
    p.lastChat = now;
    const m2 = Object.assign({}, base, { to: o.name });
    send(o, m2);
    send(p, m2);
    db.logChat('private', p.id, o.id, null, text).catch(logErr);
  }
}

// ---------- Trade ----------
function tradePartner(p) { return p.trade ? players.get(p.trade.withId) : null; }

function sendTrade(p) {
  const o = tradePartner(p);
  if (!o || !o.trade) return;
  send(p, { t: 'trade', with: o.name, mine: p.trade.offer, theirs: o.trade.offer, mineOk: p.trade.confirmed, theirsOk: o.trade.confirmed });
}

function cancelTrade(p, reason, ok) {
  if (!p.trade) return;
  const o = tradePartner(p);
  p.trade = null;
  send(p, { t: 'trade_end', reason: reason || 'Trade dibatalkan', ok: !!ok });
  if (o && o.trade && o.trade.withId === p.id) {
    o.trade = null;
    send(o, { t: 'trade_end', reason: reason || 'Trade dibatalkan', ok: !!ok });
  }
}

function tradeRequest(p, msg) {
  const o = byName.get(String(msg.name || '').toLowerCase());
  if (!o || o === p) { notice(p, 'Player tidak ditemukan / tidak online', 'warn'); return; }
  if (p.trade || o.trade) { notice(p, 'Salah satu pemain sedang trade', 'warn'); return; }
  if (o.dead || dist(p, o) > 10) { notice(p, 'Target terlalu jauh (maks 10 tile)', 'warn'); return; }
  o.tradeInvite = { from: p.id, until: Date.now() + 15000 };
  send(o, { t: 'trade_invite', from: p.name });
  notice(p, 'Permintaan trade dikirim ke ' + o.name, 'info');
}

function tradeAccept(p) {
  const inv = p.tradeInvite;
  p.tradeInvite = null;
  if (!inv || inv.until < Date.now()) { notice(p, 'Permintaan trade sudah kedaluwarsa', 'warn'); return; }
  const a = players.get(inv.from);
  if (!a || a.trade || p.trade || a.dead || dist(a, p) > 12) { notice(p, 'Trade tidak bisa dimulai', 'warn'); return; }
  p.trade = { withId: a.id, offer: { gold: 0, items: [] }, confirmed: false };
  a.trade = { withId: p.id, offer: { gold: 0, items: [] }, confirmed: false };
  sendTrade(p);
  sendTrade(a);
}

function tradeDecline(p) {
  const inv = p.tradeInvite;
  p.tradeInvite = null;
  if (!inv) return;
  const a = players.get(inv.from);
  if (a) notice(a, p.name + ' menolak trade', 'warn');
}

function tradeOffer(p, msg) {
  const o = tradePartner(p);
  if (!p.trade || !o || !o.trade) return;
  const gold = cint(msg.gold, 0, p.gold, 0);
  const agg = {};
  const list = Array.isArray(msg.items) ? msg.items.slice(0, 10) : [];
  for (const e of list) {
    if (!e) continue;
    const id = cint(e.itemId, 1, 1e9, 0);
    const qty = cint(e.qty, 1, 9999, 0);
    const it = itemsById[id];
    if (!it || !it.tradable || !qty) continue;
    agg[id] = Math.min(P.countItem(p, id), (agg[id] || 0) + qty);
  }
  const items = [];
  for (const id of Object.keys(agg)) if (agg[id] > 0) items.push({ itemId: Number(id), qty: agg[id] });
  p.trade.offer = { gold, items };
  p.trade.confirmed = false;
  o.trade.confirmed = false;
  sendTrade(p);
  sendTrade(o);
}

function tradeConfirm(p) {
  const o = tradePartner(p);
  if (!p.trade || !o || !o.trade) return;
  p.trade.confirmed = true;
  if (o.trade.confirmed) { executeTrade(p, o).catch(logErr); return; }
  sendTrade(p);
  sendTrade(o);
}

async function executeTrade(a, b) {
  const oa = a.trade.offer, ob = b.trade.offer;
  if (a.dead || b.dead || dist(a, b) > 15) { cancelTrade(a, 'Pemain terlalu jauh atau mati'); return; }
  if (a.gold < oa.gold || b.gold < ob.gold) { cancelTrade(a, 'Gold tidak cukup'); return; }
  for (const i of oa.items) if (P.countItem(a, i.itemId) < i.qty) { cancelTrade(a, 'Item tidak lengkap'); return; }
  for (const i of ob.items) if (P.countItem(b, i.itemId) < i.qty) { cancelTrade(a, 'Item tidak lengkap'); return; }
  const snapA = JSON.stringify(a.inv), snapB = JSON.stringify(b.inv);
  let ok = true;
  for (const i of oa.items) P.removeItem(a, i.itemId, i.qty);
  for (const i of ob.items) P.removeItem(b, i.itemId, i.qty);
  for (const i of oa.items) if (!P.addItem(b, itemsById[i.itemId], i.qty)) ok = false;
  for (const i of ob.items) if (!P.addItem(a, itemsById[i.itemId], i.qty)) ok = false;
  if (!ok) {
    a.inv = JSON.parse(snapA);
    b.inv = JSON.parse(snapB);
    cancelTrade(a, 'Inventory penuh, trade dibatalkan');
    sendInv(a);
    sendInv(b);
    return;
  }
  a.gold = a.gold - oa.gold + ob.gold;
  b.gold = b.gold - ob.gold + oa.gold;
  a.dirty = true;
  b.dirty = true;
  cancelTrade(a, 'Trade berhasil!', true);
  sendInv(a); sendInv(b); sendYou(a); sendYou(b);
  await Promise.all([savePlayer(a), savePlayer(b)]);
  db.logTrade(a.id, b.id, oa.gold, ob.gold, oa.items, ob.items).catch(logErr);
}

// ---------- Guild ----------
function guildSys(gid, text) {
  for (const o of players.values()) {
    if (o.guildId === gid) send(o, { t: 'chat', ch: 'guild', from: 'Guild', msg: text, ts: Date.now() });
  }
}

async function sendGuildInfo(p) {
  if (!p.guildId) { send(p, { t: 'guild', guild: null }); return; }
  await loadGuild(p.guildId);
  const g = guilds.get(p.guildId);
  if (!g) { send(p, { t: 'guild', guild: null }); return; }
  const rows = await db.guildMembers(p.guildId);
  const members = rows.map(r => ({ id: r.id, name: r.name, level: r.level, classId: r.class_id, rank: r.guild_rank, online: players.has(r.id) }));
  send(p, { t: 'guild', guild: { id: g.id, name: g.name, tag: g.tag, max: G.guildMaxMembers }, members, rank: p.guildRank });
}

async function guildCreate(p, msg) {
  if (p.guildId) { notice(p, 'Kamu sudah punya guild', 'warn'); return; }
  const name = cleanText(msg.name, 16);
  const tag = cleanText(msg.tag, 5).toUpperCase();
  if (!/^[A-Za-z0-9 ]{3,16}$/.test(name)) { notice(p, 'Nama guild 3-16 huruf/angka', 'warn'); return; }
  if (!/^[A-Z0-9]{2,5}$/.test(tag)) { notice(p, 'Tag guild 2-5 huruf/angka', 'warn'); return; }
  if (p.gold < G.guildCreateCost) { notice(p, 'Butuh ' + G.guildCreateCost + ' gold untuk membuat guild', 'warn'); return; }
  if (await db.guildNameOrTagExists(name, tag)) { notice(p, 'Nama atau tag guild sudah dipakai', 'warn'); return; }
  let gid;
  try { gid = await db.createGuild(name, tag, p.id); } catch (e) { notice(p, 'Gagal membuat guild', 'warn'); logErr(e); return; }
  p.gold -= G.guildCreateCost;
  p.guildId = gid;
  p.guildRank = 2;
  guilds.set(gid, { id: gid, name, tag });
  await db.setCharacterGuild(p.id, gid, 2);
  notice(p, 'Guild ' + name + ' berhasil dibuat!', 'good');
  sendYou(p);
  await sendGuildInfo(p);
}

async function guildInvite(p, msg) {
  if (!p.guildId || p.guildRank < 1) { notice(p, 'Hanya leader/officer yang bisa mengundang', 'warn'); return; }
  const o = byName.get(String(msg.name || '').toLowerCase());
  if (!o || o === p) { notice(p, 'Player tidak online', 'warn'); return; }
  if (o.guildId) { notice(p, o.name + ' sudah punya guild', 'warn'); return; }
  if ((await db.guildMemberCount(p.guildId)) >= G.guildMaxMembers) { notice(p, 'Guild sudah penuh', 'warn'); return; }
  const g = guildOf(p);
  o.guildInvite = { guildId: p.guildId, until: Date.now() + 30000 };
  send(o, { t: 'guild_invite', from: p.name, guild: g ? g.name : '' });
  notice(p, 'Undangan dikirim ke ' + o.name, 'info');
}

async function guildAccept(p) {
  const inv = p.guildInvite;
  p.guildInvite = null;
  if (!inv || inv.until < Date.now() || p.guildId) { notice(p, 'Undangan tidak valid', 'warn'); return; }
  await loadGuild(inv.guildId);
  if (!guilds.has(inv.guildId)) { notice(p, 'Guild sudah tidak ada', 'warn'); return; }
  if ((await db.guildMemberCount(inv.guildId)) >= G.guildMaxMembers) { notice(p, 'Guild sudah penuh', 'warn'); return; }
  p.guildId = inv.guildId;
  p.guildRank = 0;
  await db.setCharacterGuild(p.id, p.guildId, 0);
  guildSys(p.guildId, p.name + ' bergabung ke guild.');
  sendYou(p);
  await sendGuildInfo(p);
}

async function guildLeave(p) {
  if (!p.guildId) return;
  const gid = p.guildId;
  if (p.guildRank === 2) {
    const others = (await db.guildMembers(gid)).filter(m => m.id !== p.id);
    if (!others.length) {
      await db.setCharacterGuild(p.id, null, 0);
      await db.deleteGuild(gid);
      guilds.delete(gid);
    } else {
      const nl = others[0];
      await db.setCharacterGuild(nl.id, gid, 2);
      await db.setGuildLeader(gid, nl.id);
      await db.setCharacterGuild(p.id, null, 0);
      const on = players.get(nl.id);
      if (on) { on.guildRank = 2; notice(on, 'Kamu sekarang pemimpin guild', 'good'); sendYou(on); }
      guildSys(gid, nl.name + ' menjadi pemimpin guild baru.');
    }
  } else {
    await db.setCharacterGuild(p.id, null, 0);
  }
  p.guildId = null;
  p.guildRank = 0;
  guildSys(gid, p.name + ' keluar dari guild.');
  notice(p, 'Kamu keluar dari guild', 'info');
  sendYou(p);
  send(p, { t: 'guild', guild: null });
}

async function guildKick(p, msg) {
  if (!p.guildId || p.guildRank < 1) { notice(p, 'Hanya leader/officer yang bisa kick', 'warn'); return; }
  const row = await db.one('SELECT id, name, guild_id, guild_rank FROM characters WHERE name = ?', [cleanText(msg.name, 16)]);
  if (!row || row.guild_id !== p.guildId || row.id === p.id) { notice(p, 'Bukan anggota guild kamu', 'warn'); return; }
  if (row.guild_rank >= p.guildRank) { notice(p, 'Tidak bisa mengeluarkan anggota dengan pangkat setara/lebih tinggi', 'warn'); return; }
  await db.setCharacterGuild(row.id, null, 0);
  const on = players.get(row.id);
  if (on) {
    on.guildId = null;
    on.guildRank = 0;
    notice(on, 'Kamu dikeluarkan dari guild', 'warn');
    sendYou(on);
    send(on, { t: 'guild', guild: null });
  }
  guildSys(p.guildId, row.name + ' dikeluarkan dari guild.');
  await sendGuildInfo(p);
}

async function guildSetRank(p, msg) {
  if (!p.guildId || p.guildRank !== 2) { notice(p, 'Hanya leader yang bisa mengatur pangkat', 'warn'); return; }
  const rank = msg.rank === 1 ? 1 : 0;
  const row = await db.one('SELECT id, name, guild_id FROM characters WHERE name = ?', [cleanText(msg.name, 16)]);
  if (!row || row.guild_id !== p.guildId || row.id === p.id) { notice(p, 'Bukan anggota guild kamu', 'warn'); return; }
  await db.setCharacterGuild(row.id, p.guildId, rank);
  const on = players.get(row.id);
  if (on) { on.guildRank = rank; sendYou(on); }
  guildSys(p.guildId, row.name + (rank === 1 ? ' dipromosikan menjadi Officer.' : ' diturunkan menjadi Member.'));
  await sendGuildInfo(p);
}

// ---------- Dispatcher pesan in-game ----------
const DEAD_OK = new Set(['chat', 'move', 'guild_info', 'guild_list', 'leaderboard']);
const axis = v => { v = Number(v); return Number.isFinite(v) ? clamp(v, -1, 1) : 0; };

function handle(p, msg) {
  if (p.dead && !DEAD_OK.has(msg.t)) return;
  switch (msg.t) {
    case 'move': p.input = p.dead ? { dx: 0, dy: 0 } : { dx: axis(msg.dx), dy: axis(msg.dy) }; return;
    case 'attack': return basicAttack(p, msg);
    case 'skill': return useSkill(p, msg);
    case 'use': return useItem(p, msg);
    case 'unequip': return unequip(p, msg);
    case 'buy': return buy(p, msg);
    case 'sell': return sell(p, msg);
    case 'stat': return addStat(p, msg);
    case 'chat': return chat(p, msg);
    case 'trade_req': return tradeRequest(p, msg);
    case 'trade_accept': return tradeAccept(p);
    case 'trade_decline': return tradeDecline(p);
    case 'trade_offer': return tradeOffer(p, msg);
    case 'trade_confirm': return tradeConfirm(p);
    case 'trade_cancel': return cancelTrade(p, 'Trade dibatalkan oleh ' + p.name);
    case 'guild_info': return sendGuildInfo(p);
    case 'guild_list': return db.listGuilds().then(rows => send(p, { t: 'guild_list', rows }));
    case 'guild_create': return guildCreate(p, msg);
    case 'guild_invite': return guildInvite(p, msg);
    case 'guild_accept': return guildAccept(p);
    case 'guild_decline': p.guildInvite = null; return;
    case 'guild_leave': return guildLeave(p);
    case 'guild_kick': return guildKick(p, msg);
    case 'guild_rank': return guildSetRank(p, msg);
    case 'leaderboard': return db.leaderboard().then(rows => send(p, { t: 'leaderboard', rows }));
  }
}

// ---------- Tick dunia ----------
function update(dt) {
  const now = Date.now();
  for (const p of players.values()) {
    p.safe = data.zoneAt(Math.floor(p.x), Math.floor(p.y)).safe;
    if (p.dead) {
      if (now - p.deadAt >= G.respawnDelayMs) respawn(p);
      continue;
    }
    const inp = p.input;
    const len = Math.hypot(inp.dx, inp.dy);
    if (len > 0.01) {
      const k = p.stats.speed * dt / Math.max(1, len);
      p.x = clamp(p.x + inp.dx * k, 0.5, data.MAP_W - 0.5);
      p.y = clamp(p.y + inp.dy * k, 0.5, data.MAP_H - 0.5);
    }
    const calm = now - p.lastHit > 5000;
    const hpRate = p.safe ? 0.03 : (calm ? 0.006 : 0);
    const mpRate = p.safe ? 0.04 : 0.01;
    p.hp = Math.min(p.stats.maxHp, p.hp + p.stats.maxHp * hpRate * dt);
    p.mp = Math.min(p.stats.maxMp, p.mp + p.stats.maxMp * mpRate * dt);
    if (p.trade) {
      const o = tradePartner(p);
      if (!o || dist(p, o) > 15) cancelTrade(p, 'Pemain terlalu jauh');
    }
  }

  W.tick(dt, {
    players,
    hitPlayer: mobHitsPlayer,
    bossAoe: (m, r) => pushEv({ e: 'boss_aoe', x: r2(m.x), y: r2(m.y), r })
  });

  const mobList = [];
  const bossList = [];
  for (const m of world.mobs.values()) {
    if (m.isBoss) {
      if (bossState.get(m.id) && !m.dead) sysChat(m.name + ' telah muncul di Dragon Lair! Raid dimulai!');
      bossState.set(m.id, m.dead);
      bossList.push({ k: m.key, id: m.id, hp: Math.round(m.hp), mh: m.maxHp, d: m.dead ? 1 : 0, x: r2(m.x), y: r2(m.y), rs: m.dead ? Math.max(0, m.respawnAt - now) : 0 });
    }
    if (!m.dead) mobList.push({ id: m.id, k: m.key, x: r2(m.x), y: r2(m.y), hp: Math.round(m.hp), mh: m.maxHp, b: m.isBoss ? 1 : 0 });
  }
  const plist = [];
  for (const p of players.values()) {
    const g = guildOf(p);
    plist.push({ id: p.id, n: p.name, c: p.classId, l: p.level, x: r2(p.x), y: r2(p.y), hp: Math.round(p.hp), mh: p.stats.maxHp, d: p.dead ? 1 : 0, g: g ? g.tag : null, pk: P.isPK(p) ? 1 : 0, fl: p.pvpFlagUntil > now ? 1 : 0 });
  }

  for (const p of players.values()) {
    if (!p.ws || p.ws.readyState !== 1) continue;
    const near = (x, y) => Math.abs(x - p.x) <= VIEW && Math.abs(y - p.y) <= VIEW;
    send(p, {
      t: 's', ts: now,
      me: { x: r2(p.x), y: r2(p.y), hp: Math.round(p.hp), mp: Math.round(p.mp), mh: p.stats.maxHp, mm: p.stats.maxMp, d: p.dead ? 1 : 0, rs: p.dead ? Math.max(0, G.respawnDelayMs - (now - p.deadAt)) : 0 },
      p: plist.filter(o => o.id !== p.id && near(o.x, o.y)),
      m: mobList.filter(o => near(o.x, o.y)),
      bs: bossList,
      ev: events.filter(e => near(e.x === undefined ? p.x : e.x, e.y === undefined ? p.y : e.y))
    });
  }
  events = [];
}

function startTimers() {
  // Simpan berkala + peluruhan karma (-10 per menit online)
  setInterval(() => {
    for (const p of players.values()) {
      if (p.karma > 0) {
        const wasPK = P.isPK(p);
        p.karma = Math.max(0, p.karma - 10);
        if (wasPK && !P.isPK(p)) { notice(p, 'Kamu tidak lagi berstatus PK.', 'good'); sendYou(p); }
      }
      savePlayer(p);
    }
  }, G.saveIntervalMs);
}

module.exports = { init, join, leave, handle, update, saveAll, startTimers, savePlayer, players, NPC };
