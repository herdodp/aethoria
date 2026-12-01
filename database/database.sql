-- ============================================================
-- MMORPG WEB - Database Schema (MySQL 5.7+ / MariaDB 10.3+)
-- Import lewat cPanel > phpMyAdmin > pilih database > Import
-- ============================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ------------------------------------------------------------
-- Akun
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `accounts` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `username` VARCHAR(24) NOT NULL,
  `password_hash` VARCHAR(100) NOT NULL,
  `email` VARCHAR(100) DEFAULT NULL,
  `is_admin` TINYINT(1) NOT NULL DEFAULT 0,
  `banned` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_login` TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
-- Definisi class
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `classes` (
  `id` TINYINT UNSIGNED NOT NULL,
  `name` VARCHAR(24) NOT NULL,
  `description` VARCHAR(255) DEFAULT NULL,
  `base_hp` INT NOT NULL,
  `base_mp` INT NOT NULL,
  `base_str` INT NOT NULL,
  `base_int` INT NOT NULL,
  `base_dex` INT NOT NULL,
  `base_vit` INT NOT NULL,
  `hp_per_level` INT NOT NULL,
  `mp_per_level` INT NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `classes` (`id`,`name`,`description`,`base_hp`,`base_mp`,`base_str`,`base_int`,`base_dex`,`base_vit`,`hp_per_level`,`mp_per_level`) VALUES
(1,'Warrior','Petarung jarak dekat dengan HP dan pertahanan tinggi.',150,30,12,3,6,12,18,3),
(2,'Mage','Penyihir dengan serangan sihir area berdaya rusak besar.',90,120,3,14,6,6,9,14),
(3,'Archer','Penyerang jarak jauh yang cepat dan presisi.',110,50,7,5,14,8,12,5),
(4,'Priest','Penyembuh pendukung yang menjaga party tetap hidup.',100,100,4,12,6,9,10,12)
ON DUPLICATE KEY UPDATE `name`=VALUES(`name`);

-- ------------------------------------------------------------
-- Guild
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `guilds` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(24) NOT NULL,
  `tag` VARCHAR(5) NOT NULL,
  `leader_character_id` INT UNSIGNED NOT NULL,
  `bank_gold` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_guild_name` (`name`),
  UNIQUE KEY `uq_guild_tag` (`tag`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
-- Karakter
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `characters` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `account_id` INT UNSIGNED NOT NULL,
  `name` VARCHAR(16) NOT NULL,
  `class_id` TINYINT UNSIGNED NOT NULL,
  `level` SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  `exp` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `hp` INT NOT NULL,
  `mp` INT NOT NULL,
  `gold` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `stat_points` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  `str_bonus` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  `int_bonus` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  `dex_bonus` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  `vit_bonus` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  `map_id` TINYINT UNSIGNED NOT NULL DEFAULT 1,
  `pos_x` FLOAT NOT NULL DEFAULT 32,
  `pos_y` FLOAT NOT NULL DEFAULT 32,
  `karma` INT NOT NULL DEFAULT 0,
  `pk_kills` INT UNSIGNED NOT NULL DEFAULT 0,
  `pvp_kills` INT UNSIGNED NOT NULL DEFAULT 0,
  `pvp_deaths` INT UNSIGNED NOT NULL DEFAULT 0,
  `mob_kills` INT UNSIGNED NOT NULL DEFAULT 0,
  `boss_kills` INT UNSIGNED NOT NULL DEFAULT 0,
  `guild_id` INT UNSIGNED DEFAULT NULL,
  `guild_rank` TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '0=member,1=officer,2=leader',
  `equip_weapon` INT UNSIGNED DEFAULT NULL,
  `equip_armor` INT UNSIGNED DEFAULT NULL,
  `equip_accessory` INT UNSIGNED DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_seen` TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_char_name` (`name`),
  KEY `idx_account` (`account_id`),
  KEY `idx_guild` (`guild_id`),
  CONSTRAINT `fk_char_account` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_char_class` FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`),
  CONSTRAINT `fk_char_guild` FOREIGN KEY (`guild_id`) REFERENCES `guilds`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
-- Definisi item
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `items` (
  `id` INT UNSIGNED NOT NULL,
  `name` VARCHAR(40) NOT NULL,
  `type` ENUM('weapon','armor','accessory','potion','material','misc') NOT NULL,
  `rarity` TINYINT UNSIGNED NOT NULL DEFAULT 1 COMMENT '1=common,2=uncommon,3=rare,4=epic,5=legendary',
  `icon` VARCHAR(40) NOT NULL,
  `description` VARCHAR(160) DEFAULT NULL,
  `atk` INT NOT NULL DEFAULT 0,
  `def` INT NOT NULL DEFAULT 0,
  `matk` INT NOT NULL DEFAULT 0,
  `hp_bonus` INT NOT NULL DEFAULT 0,
  `mp_bonus` INT NOT NULL DEFAULT 0,
  `heal_hp` INT NOT NULL DEFAULT 0,
  `heal_mp` INT NOT NULL DEFAULT 0,
  `req_level` SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  `req_class` TINYINT UNSIGNED DEFAULT NULL COMMENT 'NULL = semua class',
  `stackable` TINYINT(1) NOT NULL DEFAULT 0,
  `tradable` TINYINT(1) NOT NULL DEFAULT 1,
  `buy_price` INT UNSIGNED NOT NULL DEFAULT 0,
  `sell_price` INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `items` (`id`,`name`,`type`,`rarity`,`icon`,`description`,`atk`,`def`,`matk`,`hp_bonus`,`mp_bonus`,`heal_hp`,`heal_mp`,`req_level`,`req_class`,`stackable`,`tradable`,`buy_price`,`sell_price`) VALUES
(1,'Health Potion','potion',1,'potion_red','Memulihkan 80 HP.',0,0,0,0,0,80,0,1,NULL,1,1,25,8),
(2,'Mana Potion','potion',1,'potion_blue','Memulihkan 60 MP.',0,0,0,0,0,0,60,1,NULL,1,1,30,10),
(3,'Greater Health Potion','potion',2,'potion_red2','Memulihkan 250 HP.',0,0,0,0,0,250,0,15,NULL,1,1,90,30),
(4,'Greater Mana Potion','potion',2,'potion_blue2','Memulihkan 200 MP.',0,0,0,0,0,0,200,15,NULL,1,1,100,35),
(10,'Iron Sword','weapon',1,'sword_iron','Pedang besi standar.',14,0,0,0,0,0,0,1,1,0,1,180,60),
(11,'Steel Sword','weapon',2,'sword_steel','Pedang baja tajam.',32,0,0,0,0,0,0,12,1,0,1,650,220),
(12,'Dragon Slayer','weapon',4,'sword_epic','Pedang legendaris pembunuh naga.',78,0,0,0,0,0,0,30,1,0,1,0,2500),
(13,'Oak Staff','weapon',1,'staff_oak','Tongkat sihir dari kayu oak.',3,0,16,0,20,0,0,1,2,0,1,180,60),
(14,'Crystal Staff','weapon',2,'staff_crystal','Tongkat dengan kristal mana.',5,0,36,0,60,0,0,12,2,0,1,650,220),
(15,'Archmage Staff','weapon',4,'staff_epic','Tongkat arkana penuh kekuatan.',8,0,85,0,150,0,0,30,2,0,1,0,2500),
(16,'Short Bow','weapon',1,'bow_short','Busur pendek ringan.',13,0,0,0,0,0,0,1,3,0,1,180,60),
(17,'Hunter Bow','weapon',2,'bow_hunter','Busur pemburu akurat.',30,0,0,0,0,0,0,12,3,0,1,650,220),
(18,'Windpiercer','weapon',4,'bow_epic','Busur legendaris secepat angin.',74,0,0,0,0,0,0,30,3,0,1,0,2500),
(19,'Wooden Mace','weapon',1,'mace_wood','Gada kayu untuk penyembuh.',8,0,12,0,15,0,0,1,4,0,1,180,60),
(20,'Holy Mace','weapon',2,'mace_holy','Gada suci bercahaya.',18,0,30,20,50,0,0,12,4,0,1,650,220),
(21,'Divine Scepter','weapon',4,'mace_epic','Tongkat dewa penuh berkah.',25,0,70,100,140,0,0,30,4,0,1,0,2500),
(30,'Leather Armor','armor',1,'armor_leather','Baju kulit sederhana.',0,8,0,30,0,0,0,1,NULL,0,1,150,50),
(31,'Chain Mail','armor',2,'armor_chain','Zirah rantai kokoh.',0,20,0,80,0,0,0,12,NULL,0,1,600,200),
(32,'Plate Armor','armor',3,'armor_plate','Zirah baja tebal.',0,38,0,180,0,0,0,25,NULL,0,1,1800,600),
(33,'Dragon Scale Armor','armor',4,'armor_epic','Zirah dari sisik naga.',0,65,0,350,50,0,0,35,NULL,0,1,0,3000),
(40,'Silver Ring','accessory',2,'ring_silver','Cincin perak penambah tenaga.',4,2,4,40,20,0,0,5,NULL,0,1,400,130),
(41,'Ruby Amulet','accessory',3,'amulet_ruby','Liontin rubi bertuah.',10,5,10,120,40,0,0,20,NULL,0,1,1500,500),
(42,'Phoenix Pendant','accessory',4,'amulet_epic','Liontin phoenix, tahan maut.',18,12,18,300,100,0,0,35,NULL,0,1,0,2800),
(50,'Slime Gel','material',1,'mat_gel','Lendir dari slime.',0,0,0,0,0,0,0,1,NULL,1,1,0,4),
(51,'Wolf Fang','material',1,'mat_fang','Taring serigala liar.',0,0,0,0,0,0,0,1,NULL,1,1,0,9),
(52,'Goblin Ear','material',1,'mat_ear','Telinga goblin.',0,0,0,0,0,0,0,1,NULL,1,1,0,14),
(53,'Bone Fragment','material',2,'mat_bone','Serpihan tulang skeleton.',0,0,0,0,0,0,0,1,NULL,1,1,0,22),
(54,'Dragon Scale','material',4,'mat_scale','Sisik naga yang langka.',0,0,0,0,0,0,0,1,NULL,1,1,0,800),
(55,'Dragon Heart','misc',5,'mat_heart','Jantung naga, sangat berharga.',0,0,0,0,0,0,0,1,NULL,0,1,0,3500)
ON DUPLICATE KEY UPDATE `name`=VALUES(`name`);

-- ------------------------------------------------------------
-- Inventori karakter
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `inventory` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `character_id` INT UNSIGNED NOT NULL,
  `item_id` INT UNSIGNED NOT NULL,
  `quantity` INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  KEY `idx_inv_char` (`character_id`),
  CONSTRAINT `fk_inv_char` FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_inv_item` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
-- Log trade antar player (audit anti-cheat)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `trade_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `char_a` INT UNSIGNED NOT NULL,
  `char_b` INT UNSIGNED NOT NULL,
  `gold_a` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `gold_b` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `items_a` TEXT DEFAULT NULL COMMENT 'JSON [{item_id,qty}]',
  `items_b` TEXT DEFAULT NULL COMMENT 'JSON [{item_id,qty}]',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_trade_a` (`char_a`),
  KEY `idx_trade_b` (`char_b`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
-- Log chat (moderasi)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `chat_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `channel` ENUM('global','local','guild','private','system') NOT NULL,
  `from_character` INT UNSIGNED DEFAULT NULL,
  `to_character` INT UNSIGNED DEFAULT NULL,
  `guild_id` INT UNSIGNED DEFAULT NULL,
  `message` VARCHAR(255) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_chat_time` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
-- Log PvP / PK (pembunuhan antar player)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `pvp_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `killer_id` INT UNSIGNED NOT NULL,
  `victim_id` INT UNSIGNED NOT NULL,
  `is_pk` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = pembunuhan terhadap player non-PK',
  `karma_change` INT NOT NULL DEFAULT 0,
  `gold_dropped` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `map_id` TINYINT UNSIGNED NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_pvp_killer` (`killer_id`),
  KEY `idx_pvp_victim` (`victim_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
-- Riwayat boss raid (kontribusi damage & hadiah)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `boss_kills` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `boss_key` VARCHAR(32) NOT NULL,
  `participants` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  `top_character_id` INT UNSIGNED DEFAULT NULL,
  `top_damage` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `killed_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_boss_key` (`boss_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET FOREIGN_KEY_CHECKS = 1;
