'use strict';
const config = require('./config');
const { ZONES, MOBS, SPAWNS, BOSSES, physDamage } = require('./data');

const MOB_RESPAWN_MS = 15000;
const LEASH = 14;

const world = {
  mobs: new Map(),
  nextId: 1
};

function rand(a, b) { return a + Math.random() * (b - a); }
function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }

function zoneById(id) { return ZONES.find(z => z.id === id); }

function spawnPos(zone) {
  return { x: rand(zone.x1 + 1, zone.x2 - 1), y: rand(zone.y1 + 1, zone.y2 - 1) };
}

function makeMob(typeKey, zoneId) {
  const t = MOBS[typeKey];
  const z = zoneById(zoneId);
  const pos = spawnPos(z);
  return {
    id: world.nextId++, kind: 'mob', key: typeKey, name: t.name, zone: zoneId,
    x: pos.x, y: pos.y, hx: pos.x, hy: pos.y,
    maxHp: t.hp, hp: t.hp, atk: t.atk, def: t.def, speed: t.speed, aggro: t.aggro, range: t.range,
    dead: false, respawnAt: 0, targetId: null, lastAttack: 0, dmgBy: new Map(), isBoss: false
  };
}

function makeBoss(key) {
  const b = BOSSES[key];
  return {
    id: world.nextId++, kind: 'boss', key, name: b.name, zone: 'lair',
    x: b.x, y: b.y, hx: b.x, hy: b.y,
    maxHp: b.hp, hp: b.hp, atk: b.atk, def: b.def, speed: b.speed, aggro: b.aggro, range: b.range,
    dead: false, respawnAt: 0, targetId: null, lastAttack: 0, lastAoe: 0, dmgBy: new Map(), isBoss: true
  };
}

function init() {
  world.mobs.clear();
  for (const s of SPAWNS) {
    for (let i = 0; i < s.count; i++) {
      const m = makeMob(s.mob, s.zone);
      world.mobs.set(m.id, m);
    }
  }
  for (const key of Object.keys(BOSSES)) {
    const b = makeBoss(key);
    world.mobs.set(b.id, b);
  }
}

function resetMob(m) {
  m.hp = m.maxHp;
  m.dead = false;
  m.targetId = null;
  m.dmgBy.clear();
  if (m.isBoss) {
    m.x = m.hx; m.y = m.hy;
  } else {
    const pos = spawnPos(zoneById(m.zone));
    m.x = m.hx = pos.x; m.y = m.hy = pos.y;
  }
}

// Catat damage ke mob. Mengembalikan true jika mob mati karenanya.
function damageMob(m, player, dmg) {
  if (m.dead) return false;
  m.hp -= dmg;
  m.dmgBy.set(player.id, (m.dmgBy.get(player.id) || 0) + dmg);
  if (!m.targetId) m.targetId = player.id;
  if (m.hp <= 0) {
    m.hp = 0;
    m.dead = true;
    m.targetId = null;
    m.respawnAt = Date.now() + (m.isBoss ? config.game.bossRespawnMs : MOB_RESPAWN_MS);
    return true;
  }
  return false;
}

// ctx: { players: Map<id, player>, hitPlayer(mob, player, dmg) }
function tick(dtSec, ctx) {
  const now = Date.now();
  for (const m of world.mobs.values()) {
    if (m.dead) {
      if (now >= m.respawnAt) resetMob(m);
      continue;
    }

    // Validasi target
    let target = m.targetId ? ctx.players.get(m.targetId) : null;
    if (target && (target.dead || dist(m.x, m.y, target.x, target.y) > m.aggro * 3 || dist(m.hx, m.hy, target.x, target.y) > LEASH + 6)) {
      m.targetId = null;
      target = null;
    }

    // Cari target baru (aggro)
    if (!target && m.aggro > 0) {
      let best = null, bestD = m.aggro;
      for (const p of ctx.players.values()) {
        if (p.dead || p.safe) continue;
        const d = dist(m.x, m.y, p.x, p.y);
        if (d < bestD) { best = p; bestD = d; }
      }
      if (best) { m.targetId = best.id; target = best; }
    }

    if (target) {
      const d = dist(m.x, m.y, target.x, target.y);
      if (d > m.range * 0.9) {
        const step = Math.min(m.speed * dtSec, d - m.range * 0.8);
        m.x += ((target.x - m.x) / d) * step;
        m.y += ((target.y - m.y) / d) * step;
      }
      // Serangan biasa
      if (d <= m.range + 0.3 && now - m.lastAttack >= 1500) {
        m.lastAttack = now;
        ctx.hitPlayer(m, target, physDamage(m.atk, target.stats.def));
      }
      // Serangan area boss
      if (m.isBoss) {
        const cfg = BOSSES[m.key];
        if (now - m.lastAoe >= cfg.aoeEveryMs) {
          m.lastAoe = now;
          for (const p of ctx.players.values()) {
            if (p.dead) continue;
            if (dist(m.x, m.y, p.x, p.y) <= cfg.aoeRadius) ctx.hitPlayer(m, p, physDamage(cfg.aoeDamage, p.stats.def), true);
          }
          ctx.bossAoe(m, cfg.aoeRadius);
        }
      }
    } else {
      // Kembali ke titik awal & pulih
      const d = dist(m.x, m.y, m.hx, m.hy);
      if (d > 0.3) {
        const step = Math.min(m.speed * dtSec, d);
        m.x += ((m.hx - m.x) / d) * step;
        m.y += ((m.hy - m.y) / d) * step;
      } else if (m.hp < m.maxHp) {
        m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.05 * dtSec);
        if (m.hp >= m.maxHp) m.dmgBy.clear();
      }
    }

    // Mob biasa tidak boleh masuk kota (zona aman)
    if (!m.isBoss) {
      const z = zoneById(m.zone);
      m.x = Math.max(z.x1, Math.min(z.x2, m.x));
      m.y = Math.max(z.y1, Math.min(z.y2, m.y));
    }
  }
}

module.exports = { world, init, tick, damageMob, dist };
