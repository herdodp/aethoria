'use strict';
const mysql = require('mysql2/promise');
const config = require('./config');

const pool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.database,
  waitForConnections: true,
  connectionLimit: config.db.connectionLimit,
  charset: 'utf8mb4',
  supportBigNumbers: true,
  bigNumberStrings: false
});

async function query(sql, params) {
  const [rows] = await pool.query(sql, params || []);
  return rows;
}

async function one(sql, params) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

// ---------- Akun ----------
async function getAccountByUsername(username) {
  return one('SELECT * FROM accounts WHERE username = ?', [username]);
}

async function createAccount(username, hash, email) {
  const r = await query('INSERT INTO accounts (username, password_hash, email) VALUES (?,?,?)', [username, hash, email || null]);
  return r.insertId;
}

async function touchLogin(accountId) {
  await query('UPDATE accounts SET last_login = NOW() WHERE id = ?', [accountId]);
}

// ---------- Karakter ----------
async function getCharactersByAccount(accountId) {
  return query('SELECT id, name, class_id, level, gold FROM characters WHERE account_id = ?', [accountId]);
}

async function getCharacter(id) {
  return one('SELECT * FROM characters WHERE id = ?', [id]);
}

async function characterNameExists(name) {
  return !!(await one('SELECT id FROM characters WHERE name = ?', [name]));
}

async function createCharacter(accountId, name, cls, startGold) {
  const r = await query(
    'INSERT INTO characters (account_id, name, class_id, hp, mp, gold) VALUES (?,?,?,?,?,?)',
    [accountId, name, cls.id, cls.base_hp, cls.base_mp, startGold]
  );
  const id = r.insertId;
  await query('INSERT INTO inventory (character_id, item_id, quantity) VALUES (?,?,?),(?,?,?)', [id, 1, 5, id, 2, 3]);
  return id;
}

async function getClasses() {
  return query('SELECT * FROM classes ORDER BY id');
}

async function getItems() {
  return query('SELECT * FROM items ORDER BY id');
}

async function saveCharacter(c) {
  await query(
    `UPDATE characters SET level=?, exp=?, hp=?, mp=?, gold=?, stat_points=?, str_bonus=?, int_bonus=?, dex_bonus=?, vit_bonus=?,
     pos_x=?, pos_y=?, karma=?, pk_kills=?, pvp_kills=?, pvp_deaths=?, mob_kills=?, boss_kills=?, guild_id=?, guild_rank=?,
     equip_weapon=?, equip_armor=?, equip_accessory=?, last_seen=NOW() WHERE id=?`,
    [c.level, c.exp, Math.max(1, Math.round(c.hp)), Math.round(c.mp), c.gold, c.statPoints, c.strBonus, c.intBonus, c.dexBonus, c.vitBonus,
     c.x, c.y, c.karma, c.pkKills, c.pvpKills, c.pvpDeaths, c.mobKills, c.bossKills, c.guildId, c.guildRank,
     c.equip.weapon || null, c.equip.armor || null, c.equip.accessory || null, c.id]
  );
}

// ---------- Inventori ----------
async function getInventory(characterId) {
  return query('SELECT id, item_id, quantity FROM inventory WHERE character_id = ? ORDER BY id', [characterId]);
}

// Simpan inventori penuh (hapus lalu isi ulang dalam satu transaksi)
async function saveInventory(characterId, slots) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('DELETE FROM inventory WHERE character_id = ?', [characterId]);
    if (slots.length) {
      const values = slots.map(s => [characterId, s.itemId, s.qty]);
      await conn.query('INSERT INTO inventory (character_id, item_id, quantity) VALUES ?', [values]);
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

// ---------- Guild ----------
async function getGuild(id) {
  return one('SELECT * FROM guilds WHERE id = ?', [id]);
}

async function guildNameOrTagExists(name, tag) {
  return !!(await one('SELECT id FROM guilds WHERE name = ? OR tag = ?', [name, tag]));
}

async function createGuild(name, tag, leaderId) {
  const r = await query('INSERT INTO guilds (name, tag, leader_character_id) VALUES (?,?,?)', [name, tag, leaderId]);
  return r.insertId;
}

async function deleteGuild(id) {
  await query('DELETE FROM guilds WHERE id = ?', [id]);
}

async function setGuildLeader(guildId, leaderId) {
  await query('UPDATE guilds SET leader_character_id = ? WHERE id = ?', [leaderId, guildId]);
}

async function guildMembers(guildId) {
  return query('SELECT id, name, level, class_id, guild_rank FROM characters WHERE guild_id = ? ORDER BY guild_rank DESC, level DESC', [guildId]);
}

async function guildMemberCount(guildId) {
  const r = await one('SELECT COUNT(*) AS n FROM characters WHERE guild_id = ?', [guildId]);
  return r ? r.n : 0;
}

async function setCharacterGuild(characterId, guildId, rank) {
  await query('UPDATE characters SET guild_id = ?, guild_rank = ? WHERE id = ?', [guildId, rank, characterId]);
}

async function listGuilds() {
  return query(
    `SELECT g.id, g.name, g.tag, COUNT(c.id) AS members FROM guilds g
     LEFT JOIN characters c ON c.guild_id = g.id GROUP BY g.id ORDER BY members DESC LIMIT 30`
  );
}

// ---------- Log ----------
async function logTrade(a, b, goldA, goldB, itemsA, itemsB) {
  await query('INSERT INTO trade_logs (char_a, char_b, gold_a, gold_b, items_a, items_b) VALUES (?,?,?,?,?,?)',
    [a, b, goldA, goldB, JSON.stringify(itemsA), JSON.stringify(itemsB)]);
}

async function logChat(channel, from, to, guildId, message) {
  await query('INSERT INTO chat_logs (channel, from_character, to_character, guild_id, message) VALUES (?,?,?,?,?)',
    [channel, from || null, to || null, guildId || null, String(message).slice(0, 255)]);
}

async function logPvp(killer, victim, isPk, karma, gold, mapId) {
  await query('INSERT INTO pvp_logs (killer_id, victim_id, is_pk, karma_change, gold_dropped, map_id) VALUES (?,?,?,?,?,?)',
    [killer, victim, isPk ? 1 : 0, karma, gold, mapId || 1]);
}

async function logBossKill(bossKey, participants, topCharId, topDamage) {
  await query('INSERT INTO boss_kills (boss_key, participants, top_character_id, top_damage) VALUES (?,?,?,?)',
    [bossKey, participants, topCharId || null, topDamage]);
}

// ---------- Leaderboard ----------
async function leaderboard() {
  return query('SELECT name, level, class_id, pvp_kills, boss_kills, karma FROM characters ORDER BY level DESC, exp DESC LIMIT 20');
}

async function ping() {
  await query('SELECT 1');
}

module.exports = {
  pool, query, one, ping,
  getAccountByUsername, createAccount, touchLogin,
  getCharactersByAccount, getCharacter, characterNameExists, createCharacter, getClasses, getItems, saveCharacter,
  getInventory, saveInventory,
  getGuild, guildNameOrTagExists, createGuild, deleteGuild, setGuildLeader, guildMembers, guildMemberCount, setCharacterGuild, listGuilds,
  logTrade, logChat, logPvp, logBossKill, leaderboard
};
