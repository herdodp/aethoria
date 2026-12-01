'use strict';
// Generator efek suara & musik (WAV 16-bit mono) tanpa dependency. Jalankan: node tools/generate_sounds.js
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'public', 'assets', 'sfx');
const SR = 22050;

function wavBuffer(samples) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}

let seed = 99;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function noise() { return rnd() * 2 - 1; }

function makeBuf(sec) { return new Float32Array(Math.floor(SR * sec)); }

// Tambah nada: freq bisa berubah linear (f0 -> f1), envelope attack-decay
function tone(buf, start, dur, f0, f1, vol, shape, attack) {
  const s0 = Math.floor(start * SR);
  const n = Math.floor(dur * SR);
  let phase = 0;
  attack = attack === undefined ? 0.005 : attack;
  for (let i = 0; i < n && s0 + i < buf.length; i++) {
    const t = i / n;
    const f = f0 + (f1 - f0) * t;
    phase += 2 * Math.PI * f / SR;
    let w;
    if (shape === 'square') w = Math.sin(phase) >= 0 ? 0.6 : -0.6;
    else if (shape === 'saw') w = ((phase / (2 * Math.PI)) % 1) * 2 - 1;
    else if (shape === 'tri') w = Math.asin(Math.sin(phase)) * 2 / Math.PI;
    else w = Math.sin(phase);
    const a = Math.min(1, (i / SR) / attack);
    const env = a * Math.pow(1 - t, 1.6);
    buf[s0 + i] += w * env * vol;
  }
}

// Noise burst dengan low-pass sederhana
function noiseBurst(buf, start, dur, vol, lp, decay) {
  const s0 = Math.floor(start * SR);
  const n = Math.floor(dur * SR);
  let prev = 0;
  for (let i = 0; i < n && s0 + i < buf.length; i++) {
    const t = i / n;
    prev = prev + (noise() - prev) * lp;
    buf[s0 + i] += prev * Math.pow(1 - t, decay || 2) * vol;
  }
}

function save(name, buf) {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name + '.wav'), wavBuffer(buf));
}

const N = { C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.0, A3: 220.0, B3: 246.94 };

// ---------- Efek ----------
function sfxSlash() { const b = makeBuf(0.22); noiseBurst(b, 0, 0.2, 0.7, 0.5, 2.5); tone(b, 0, 0.12, 900, 300, 0.25, 'saw'); return b; }
function sfxBow() { const b = makeBuf(0.25); tone(b, 0, 0.1, 220, 120, 0.4, 'tri'); noiseBurst(b, 0.04, 0.18, 0.4, 0.8, 3); return b; }
function sfxMagic() { const b = makeBuf(0.5); tone(b, 0, 0.45, 400, 1200, 0.3, 'sine', 0.02); tone(b, 0.05, 0.4, 600, 1500, 0.15, 'tri', 0.02); return b; }
function sfxFire() { const b = makeBuf(0.6); noiseBurst(b, 0, 0.55, 0.6, 0.2, 1.5); tone(b, 0, 0.5, 300, 80, 0.4, 'saw'); return b; }
function sfxHeal() { const b = makeBuf(0.7); [N.C5, N.E5, N.G5].forEach((f, i) => tone(b, i * 0.1, 0.4, f, f, 0.3, 'sine', 0.01)); return b; }
function sfxHit() { const b = makeBuf(0.18); noiseBurst(b, 0, 0.15, 0.7, 0.35, 3); tone(b, 0, 0.12, 180, 60, 0.6, 'sine'); return b; }
function sfxHurt() { const b = makeBuf(0.3); tone(b, 0, 0.25, 320, 110, 0.5, 'square'); noiseBurst(b, 0, 0.12, 0.3, 0.5, 2); return b; }
function sfxDie() { const b = makeBuf(0.9); tone(b, 0, 0.8, 400, 40, 0.5, 'saw'); noiseBurst(b, 0, 0.5, 0.3, 0.2, 2); return b; }
function sfxMobDie() { const b = makeBuf(0.4); tone(b, 0, 0.35, 260, 60, 0.45, 'square'); noiseBurst(b, 0, 0.2, 0.3, 0.4, 2); return b; }
function sfxLevelUp() { const b = makeBuf(1.2); [N.C4, N.E4, N.G4, N.C5, N.E5, N.G5].forEach((f, i) => tone(b, i * 0.12, 0.5, f, f, 0.3, 'tri', 0.01)); return b; }
function sfxCoin() { const b = makeBuf(0.3); tone(b, 0, 0.08, 1318, 1318, 0.3, 'square'); tone(b, 0.07, 0.22, 1760, 1760, 0.3, 'square'); return b; }
function sfxLoot() { const b = makeBuf(0.35); tone(b, 0, 0.1, 700, 900, 0.3, 'tri'); tone(b, 0.08, 0.2, 1000, 1300, 0.3, 'tri'); return b; }
function sfxClick() { const b = makeBuf(0.08); tone(b, 0, 0.06, 900, 700, 0.3, 'square'); return b; }
function sfxEquip() { const b = makeBuf(0.25); noiseBurst(b, 0, 0.1, 0.5, 0.6, 3); tone(b, 0.05, 0.15, 500, 350, 0.3, 'tri'); return b; }
function sfxTrade() { const b = makeBuf(0.6); [N.G4, N.C5, N.E5].forEach((f, i) => tone(b, i * 0.14, 0.3, f, f, 0.3, 'sine', 0.01)); return b; }
function sfxError() { const b = makeBuf(0.3); tone(b, 0, 0.12, 200, 200, 0.4, 'square'); tone(b, 0.13, 0.15, 150, 150, 0.4, 'square'); return b; }
function sfxMsg() { const b = makeBuf(0.2); tone(b, 0, 0.08, 880, 880, 0.2, 'sine'); tone(b, 0.08, 0.1, 1175, 1175, 0.2, 'sine'); return b; }
function sfxPk() { const b = makeBuf(0.8); tone(b, 0, 0.7, 110, 90, 0.5, 'saw'); tone(b, 0.2, 0.5, 164, 130, 0.35, 'square'); return b; }
function sfxBossRoar() {
  const b = makeBuf(2.0);
  tone(b, 0, 1.8, 90, 45, 0.55, 'saw', 0.05);
  tone(b, 0, 1.6, 135, 60, 0.35, 'square', 0.05);
  noiseBurst(b, 0, 1.6, 0.45, 0.15, 1.2);
  return b;
}
function sfxBossAoe() { const b = makeBuf(0.9); tone(b, 0, 0.8, 140, 30, 0.7, 'sine'); noiseBurst(b, 0, 0.7, 0.6, 0.2, 1.5); return b; }

// ---------- Musik latar (loop) ----------
function music(bpm, bars, chords, melody, bassShape, leadShape, leadVol) {
  const beat = 60 / bpm;
  const sec = bars * 4 * beat;
  const b = makeBuf(sec);
  for (let bar = 0; bar < bars; bar++) {
    const ch = chords[bar % chords.length];
    // bass
    for (let k = 0; k < 4; k++) tone(b, (bar * 4 + k) * beat, beat * 0.9, ch[0] / 2, ch[0] / 2, 0.22, bassShape, 0.01);
    // pad akor
    ch.forEach(f => tone(b, bar * 4 * beat, beat * 3.9, f, f, 0.07, 'sine', 0.2));
  }
  melody.forEach(([step, note, len]) => {
    tone(b, step * beat * 0.5, len * beat * 0.5, note, note, leadVol, leadShape, 0.01);
  });
  // fade tepi agar loop mulus
  const fade = Math.floor(0.05 * SR);
  for (let i = 0; i < fade; i++) { const k = i / fade; b[i] *= k; b[b.length - 1 - i] *= k; }
  return b;
}

function bgmTown() {
  const chords = [[N.C4, N.E4, N.G4], [N.A3, N.C4, N.E4], [N.F3, N.A3, N.C4], [N.G3, N.B3, N.D4]];
  const mel = [];
  const pattern = [N.E5, N.D5, N.C5, N.D5, N.E5, N.E5, N.E5, 0, N.D5, N.D5, N.D5, 0, N.E5, N.G5, N.G5, 0];
  for (let bar = 0; bar < 8; bar++) {
    pattern.forEach((nt, i) => { if (nt) mel.push([bar * 8 + (i % 8), bar % 2 ? nt * 0.75 : nt, 1]); });
  }
  return music(96, 8, chords, mel.filter((_, i) => i % 2 === 0), 'tri', 'sine', 0.16);
}

function bgmField() {
  const chords = [[N.A3, N.C4, N.E4], [N.F3, N.A3, N.C4], [N.G3, N.B3, N.D4], [N.E3, N.G3, N.B3]];
  const mel = [];
  const notes = [N.A4, N.C5, N.E5, N.D5, N.C5, N.B4, N.A4, N.G4];
  for (let bar = 0; bar < 8; bar++) for (let i = 0; i < 8; i += 2) mel.push([bar * 8 + i, notes[(i / 2 + bar) % notes.length], 2]);
  return music(110, 8, chords, mel, 'tri', 'tri', 0.14);
}

function bgmBoss() {
  const chords = [[N.A3, N.C4, N.E4], [N.A3, N.C4, N.E4], [N.F3, N.A3, N.C4], [N.E3, N.G3, N.B3]];
  const mel = [];
  const notes = [N.A4, N.A4, N.C5, N.A4, N.E5, N.A4, N.D5, N.C5];
  for (let bar = 0; bar < 8; bar++) for (let i = 0; i < 8; i++) mel.push([bar * 8 + i, notes[i], 1]);
  return music(150, 8, chords, mel, 'saw', 'square', 0.12);
}

function main() {
  save('slash', sfxSlash()); save('bow', sfxBow()); save('magic', sfxMagic()); save('fire', sfxFire()); save('heal', sfxHeal());
  save('hit', sfxHit()); save('hurt', sfxHurt()); save('die', sfxDie()); save('mobdie', sfxMobDie());
  save('levelup', sfxLevelUp()); save('coin', sfxCoin()); save('loot', sfxLoot()); save('click', sfxClick()); save('equip', sfxEquip());
  save('trade', sfxTrade()); save('error', sfxError()); save('msg', sfxMsg()); save('pk', sfxPk());
  save('boss_roar', sfxBossRoar()); save('boss_aoe', sfxBossAoe());
  save('bgm_town', bgmTown()); save('bgm_field', bgmField()); save('bgm_boss', bgmBoss());
  console.log('Efek suara & musik selesai dibuat di ' + OUT);
}

main();
