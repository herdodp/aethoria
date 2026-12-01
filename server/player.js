'use strict';
const config = require('./config');
const { expForLevel } = require('./data');

// Jangkauan serangan dasar per class (dalam tile)
const CLASS_RANGE = { 1: 1.9, 2: 6.5, 3: 7.5, 4: 5.5 };
// Skill aktif per class: cost MP, pengali damage, cooldown (ms), area radius
const CLASS_SKILLS = {
  1: { name: 'Power Strike', mp: 15, mult: 2.2, cd: 4000, radius: 0, type: 'phys', range: 2.2 },
  2: { name: 'Fireball',     mp: 25, mult: 2.4, cd: 3500, radius: 2.5, type: 'magic', range: 7 },
  3: { name: 'Multi Shot',   mp: 18, mult: 1.8, cd: 3500, radius: 2.0, type: 'phys', range: 8 },
  4: { name: 'Holy Heal',    mp: 30, mult: 0,   cd: 5000, radius: 5.0, type: 'heal', range: 6 }
};

function createPlayer(row, cls, inventoryRows, itemsById) {
  const p = {
    id: row.id,
    accountId: row.account_id,
    name: row.name,
    classId: row.class_id,
    level: row.level,
    exp: Number(row.exp),
    hp: row.hp,
    mp: row.mp,
    gold: Number(row.gold),
    statPoints: row.stat_points,
    strBonus: row.str_bonus,
    intBonus: row.int_bonus,
    dexBonus: row.dex_bonus,
    vitBonus: row.vit_bonus,
    x: row.pos_x,
    y: row.pos_y,
    karma: row.karma,
    pkKills: row.pk_kills,
    pvpKills: row.pvp_kills,
    pvpDeaths: row.pvp_deaths,
    mobKills: row.mob_kills,
    bossKills: row.boss_kills,
    guildId: row.guild_id,
    guildRank: row.guild_rank,
    equip: { weapon: row.equip_weapon, armor: row.equip_armor, accessory: row.equip_accessory },
    inv: [],
    cls,
    ws: null,
    dead: false,
    deadAt: 0,
    target: null,
    lastAttack: 0,
    lastSkill: 0,
    lastChat: 0,
    lastMove: 0,
    dirty: false,
    trade: null,
    pvpFlagUntil: 0,
    stats: null
  };
  for (const r of inventoryRows) {
    if (itemsById[r.item_id]) p.inv.push({ itemId: r.item_id, qty: r.quantity });
  }
  recalc(p, itemsById);
  if (p.hp > p.stats.maxHp) p.hp = p.stats.maxHp;
  if (p.mp > p.stats.maxMp) p.mp = p.stats.maxMp;
  return p;
}

function recalc(p, itemsById) {
  const c = p.cls;
  const lv = p.level - 1;
  let atk = 0, def = 0, matk = 0, hpB = 0, mpB = 0;
  for (const slot of ['weapon', 'armor', 'accessory']) {
    const it = itemsById[p.equip[slot]];
    if (it) { atk += it.atk; def += it.def; matk += it.matk; hpB += it.hp_bonus; mpB += it.mp_bonus; }
  }
  const str = c.base_str + p.strBonus + Math.floor(lv * 0.8);
  const int = c.base_int + p.intBonus + Math.floor(lv * 0.8);
  const dex = c.base_dex + p.dexBonus + Math.floor(lv * 0.5);
  const vit = c.base_vit + p.vitBonus + Math.floor(lv * 0.6);
  p.stats = {
    str, int, dex, vit,
    maxHp: c.base_hp + lv * c.hp_per_level + p.vitBonus * 8 + hpB,
    maxMp: c.base_mp + lv * c.mp_per_level + p.intBonus * 5 + mpB,
    atk: Math.round(str * 2 + dex * 0.6 + atk),
    matk: Math.round(int * 2.4 + matk),
    def: Math.round(vit * 0.9 + def),
    crit: Math.min(0.5, 0.03 + dex * 0.004),
    attackCd: Math.max(450, 1100 - dex * 8),
    speed: 4.2,
    range: CLASS_RANGE[p.classId] || 1.9
  };
}

// Serangan dasar: Warrior/Archer pakai atk, Mage/Priest pakai matk
function basicPower(p) {
  return (p.classId === 2 || p.classId === 4) ? p.stats.matk : p.stats.atk;
}

// ---------- Inventori ----------
function countItem(p, itemId) {
  let n = 0;
  for (const s of p.inv) if (s.itemId === itemId) n += s.qty;
  return n;
}

function canAdd(p, item, qty) {
  if (item.stackable && p.inv.some(s => s.itemId === item.id)) return true;
  return p.inv.length < config.game.maxInventory;
}

function addItem(p, item, qty) {
  qty = Math.max(1, Math.floor(qty));
  if (item.stackable) {
    const s = p.inv.find(x => x.itemId === item.id);
    if (s) { s.qty += qty; p.dirty = true; return true; }
    if (p.inv.length >= config.game.maxInventory) return false;
    p.inv.push({ itemId: item.id, qty });
    p.dirty = true;
    return true;
  }
  if (p.inv.length + qty > config.game.maxInventory) return false;
  for (let i = 0; i < qty; i++) p.inv.push({ itemId: item.id, qty: 1 });
  p.dirty = true;
  return true;
}

// Hapus qty item; mengembalikan true jika berhasil
function removeItem(p, itemId, qty) {
  qty = Math.max(1, Math.floor(qty));
  if (countItem(p, itemId) < qty) return false;
  for (let i = p.inv.length - 1; i >= 0 && qty > 0; i--) {
    const s = p.inv[i];
    if (s.itemId !== itemId) continue;
    const take = Math.min(s.qty, qty);
    s.qty -= take;
    qty -= take;
    if (s.qty <= 0) p.inv.splice(i, 1);
  }
  p.dirty = true;
  return true;
}

// ---------- Level & EXP ----------
// Mengembalikan jumlah level yang naik
function gainExp(p, amount, itemsById) {
  if (p.level >= config.game.maxLevel) return 0;
  p.exp += Math.floor(amount);
  let ups = 0;
  while (p.level < config.game.maxLevel && p.exp >= expForLevel(p.level)) {
    p.exp -= expForLevel(p.level);
    p.level++;
    p.statPoints += 3;
    ups++;
  }
  if (p.level >= config.game.maxLevel) p.exp = 0;
  if (ups) {
    recalc(p, itemsById);
    p.hp = p.stats.maxHp;
    p.mp = p.stats.maxMp;
  }
  p.dirty = true;
  return ups;
}

// Status PK berdasarkan karma
function isPK(p) {
  return p.karma >= config.game.pkRedThreshold;
}

module.exports = { CLASS_SKILLS, createPlayer, recalc, basicPower, countItem, canAdd, addItem, removeItem, gainExp, isPK };
