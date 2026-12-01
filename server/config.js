'use strict';
// Konfigurasi server. Bisa di-override lewat environment variable (cPanel > Setup Node.js App).
module.exports = {
  port: parseInt(process.env.PORT || '3000', 10),
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'cpaneluser_mmo',
    password: process.env.DB_PASS || 'GANTI_PASSWORD',
    database: process.env.DB_NAME || 'cpaneluser_mmorpg',
    connectionLimit: 10
  },
  game: {
    tickRate: 10,              // update dunia per detik
    saveIntervalMs: 60000,     // simpan data player ke DB tiap 60 detik
    mapWidth: 64,
    mapHeight: 64,
    startGold: 100,
    maxLevel: 50,
    pvpMinLevel: 5,            // PvP bebas aktif mulai level ini
    chatMaxLength: 200,
    chatCooldownMs: 800,
    tradeTimeoutMs: 60000,
    maxInventory: 30,
    guildCreateCost: 5000,
    guildMaxMembers: 30,
    pkKarmaPenalty: 100,       // karma bertambah saat membunuh player non-PK
    pkRedThreshold: 300,       // karma di atas ini = nama merah (PK)
    pkDeathGoldLossPct: 10,    // PK yang mati kehilangan % gold
    respawnDelayMs: 3000,
    bossRespawnMs: 300000,     // boss raid respawn 5 menit setelah mati
    jwtSecret: process.env.SESSION_SECRET || 'GANTI_SECRET_ACAK'
  }
};
