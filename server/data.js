'use strict';
// Data statis game: monster, boss, zona, rumus. Dipakai server (otoritatif) dan dikirim ke client.

const MAP_W = 64;
const MAP_H = 64;

// Zona di peta (koordinat tile). safe = tidak bisa PvP/PK.
const ZONES = [
  { id: 'town',    name: 'Aldoria Town',     x1: 22, y1: 22, x2: 42, y2: 42, safe: true,  color: '#8fbf6a' },
  { id: 'forest',  name: 'Whispering Woods', x1: 0,  y1: 0,  x2: 63, y2: 21, safe: false, color: '#4e8a3e' },
  { id: 'plains',  name: 'Golden Plains',    x1: 0,  y1: 22, x2: 21, y2: 63, safe: false, color: '#c9b458' },
  { id: 'crypt',   name: 'Bone Crypt',       x1: 43, y1: 22, x2: 63, y2: 63, safe: false, color: '#6b6577' },
  { id: 'lair',    name: 'Dragon Lair',      x1: 22, y1: 43, x2: 42, y2: 63, safe: false, color: '#8a3b2e' }
];

function zoneAt(x, y) {
  for (const z of ZONES) {
    if (x >= z.x1 && x <= z.x2 && y >= z.y1 && y <= z.y2) return z;
  }
  return ZONES[0];
}

// Tipe monster. drops: [item_id, chance 0..1, min, max]
const MOBS = {
  slime:    { name: 'Slime',          hp: 60,   atk: 6,   def: 1,  exp: 12,  gold: [3, 8],    speed: 1.0, aggro: 0,  range: 1.3, color: '#5fd16a', zone: 'plains', drops: [[50, 0.7, 1, 2], [1, 0.08, 1, 1]] },
  wolf:     { name: 'Wild Wolf',      hp: 130,  atk: 14,  def: 3,  exp: 30,  gold: [8, 18],   speed: 2.4, aggro: 5,  range: 1.4, color: '#9a9a9a', zone: 'forest', drops: [[51, 0.6, 1, 2], [1, 0.1, 1, 1]] },
  goblin:   { name: 'Goblin',         hp: 220,  atk: 22,  def: 6,  exp: 55,  gold: [15, 35],  speed: 2.0, aggro: 6,  range: 1.4, color: '#7ab648', zone: 'plains', drops: [[52, 0.5, 1, 1], [30, 0.04, 1, 1], [2, 0.1, 1, 1]] },
  skeleton: { name: 'Skeleton',       hp: 380,  atk: 36,  def: 12, exp: 110, gold: [30, 70],  speed: 1.8, aggro: 6,  range: 1.4, color: '#e6e2d3', zone: 'crypt',  drops: [[53, 0.55, 1, 2], [31, 0.03, 1, 1], [3, 0.08, 1, 1], [40, 0.03, 1, 1]] },
  drake:    { name: 'Lesser Drake',   hp: 900,  atk: 62,  def: 22, exp: 260, gold: [80, 160], speed: 2.0, aggro: 7,  range: 1.6, color: '#c0583c', zone: 'lair',   drops: [[54, 0.12, 1, 1], [32, 0.04, 1, 1], [41, 0.03, 1, 1], [4, 0.1, 1, 1]] }
};

// Jumlah spawn per zona
const SPAWNS = [
  { mob: 'slime',    count: 14, zone: 'plains' },
  { mob: 'goblin',   count: 10, zone: 'plains' },
  { mob: 'wolf',     count: 16, zone: 'forest' },
  { mob: 'skeleton', count: 14, zone: 'crypt'  },
  { mob: 'drake',    count: 8,  zone: 'lair'   }
];

// Boss raid: dikalahkan bersama. Hadiah dibagi sesuai kontribusi damage.
const BOSSES = {
  dragon_king: {
    name: 'Ignareth, the Dragon King',
    hp: 60000, atk: 140, def: 40, exp: 20000, gold: 20000,
    x: 32, y: 54, speed: 2.2, aggro: 9, range: 2.4,
    color: '#ff5a2a',
    // Serangan area tiap beberapa detik
    aoeEveryMs: 6000, aoeRadius: 4.5, aoeDamage: 180,
    // Hadiah: [item_id, chance untuk top-damage, chance semua peserta]
    drops: [[12, 0.30, 0.02], [15, 0.30, 0.02], [18, 0.30, 0.02], [21, 0.30, 0.02], [33, 0.40, 0.05], [42, 0.30, 0.04], [54, 1.0, 0.6], [55, 1.0, 0.15]]
  }
};

// Toko NPC di Town
const SHOP = [1, 2, 3, 4, 10, 13, 16, 19, 30, 40, 11, 14, 17, 20, 31];

// Level & EXP
function expForLevel(level) {
  return Math.floor(80 * Math.pow(level, 1.9));
}

// Rumus damage (server otoritatif)
function physDamage(atk, def) {
  const base = atk * (0.9 + Math.random() * 0.2);
  const reduced = base * (100 / (100 + def * 2));
  return Math.max(1, Math.round(reduced));
}

module.exports = { MAP_W, MAP_H, ZONES, zoneAt, MOBS, SPAWNS, BOSSES, SHOP, expForLevel, physDamage };
