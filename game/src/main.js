// Lanternwater — a dusk-lake fishing game. Canvas 2D, no assets, no network.
// Loop: aim -> hold to charge the cast -> watch the bobber -> strike on the
// bite -> work the tension meter through the fish's surges -> log the catch,
// sell it at the shop board, upgrade gear, and beat the falling light.
import { SPECIES, RARITY_COLORS, rollSpecies, rollCatch, UPGRADES, gearStats, nextPrice, buyUpgrade, sellAll, logTotals, dayGrade, CASTS_PER_DAY } from './species.js';
import { makeRng, hash01 } from './random.js';
import { sfx, unlockAudio, toggleMute, isMuted } from './audio.js';

const W = 1280, H = 720, SURFACE = 428;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
canvas.width = W; canvas.height = H;

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const seed = Number(params.get('seed') ?? (Math.random() * 1e9)) >>> 0;
let rand = makeRng(seed);

const S = {
  mode: 'title', paused: false, t: 0, day: 1,
  castsLeft: CASTS_PER_DAY, coins: 40, gear: { rod: 0, lure: 0, line: 0 },
  log: [], aimX: 860, power: 0, powerDir: 1, holding: false,
  bobber: null, castFly: null, waitTimer: 0, biteTimer: 0, nibbles: 0,
  hooked: null, message: '', messageT: 0, buttons: [], daySold: 0,
  fish: [], particles: [], ripples: [], reelClickT: 0,
};

function spawnFish() {
  S.fish = [];
  for (let i = 0; i < 11; i++) {
    const sp = SPECIES[Math.floor(rand() * 8)];
    S.fish.push({
      sp, x: 420 + rand() * 800, y: 478 + rand() * 178,
      dir: rand() < 0.5 ? -1 : 1, speed: 14 + rand() * 26,
      phase: rand() * 6.28, scale: 0.55 + rand() * 0.75,
    });
  }
}
spawnFish();

function say(msg, secs = 2.6) { S.message = msg; S.messageT = secs; statusEl.textContent = msg; }
const stats = () => gearStats(S.gear);
const zoneOf = (x) => (x < 705 ? 0 : x < 965 ? 1 : 2);
const zoneName = ['Near shallows', 'Mid lake', 'Deep water'];
function predictedLanding() {
  if (S.mode !== 'charging') return S.aimX;
  return Math.min(1215, Math.max(455, 330 + (S.aimX - 330) * (0.45 + 0.68 * S.power / 100)));
}
function splash(x, y, n = 16, spread = 90) {
  for (let i = 0; i < n; i++) S.particles.push({
    x, y, vx: (rand() - 0.5) * spread, vy: -(40 + rand() * 130),
    life: 0.45 + rand() * 0.4, r: 1.5 + rand() * 2.6,
  });
  S.ripples.push({ x, y: SURFACE + 4, r: 6, a: 0.75 });
}
function endCastToAim(msg) {
  S.bobber = null; S.hooked = null; S.holding = false;
  if (msg) say(msg);
  if (S.castsLeft <= 0) return finishDay();
  S.mode = 'aim';
}
function finishDay() {
  const before = logTotals(S.log).unsoldValue;
  const res = sellAll(S.log, S.coins);
  S.coins = res.coins; S.daySold = before;
  S.mode = 'dayend'; S.bobber = null; S.hooked = null;
  sfx.dayEnd();
  say(`Day ${S.day} done — the market paid ${before} coins for the unsold catch.`);
}
function startDay(keepProgress) {
  if (!keepProgress) { S.coins = 40; S.gear = { rod: 0, lure: 0, line: 0 }; S.day = 1; }
  S.log = []; S.castsLeft = CASTS_PER_DAY; S.bobber = null; S.hooked = null;
  S.mode = 'aim'; S.paused = false; spawnFish();
  say(`Day ${S.day} on Lanternwater — ${CASTS_PER_DAY} casts before dark.`);
}

// ---- actions -------------------------------------------------------------
function pressAction() {
  unlockAudio();
  if (S.paused) { S.paused = false; return; }
  switch (S.mode) {
    case 'title': startDay(false); break;
    case 'aim': S.mode = 'charging'; S.power = 0; S.powerDir = 1; break;
    case 'bite': hookFish(); break;
    case 'reeling': S.holding = true; break;
    case 'caught':
      if (S.castsLeft <= 0) finishDay(); else S.mode = 'aim';
      break;
    case 'dayend': S.day++; startDay(true); break;
  }
}
function releaseAction() {
  if (S.mode === 'charging') doCast();
  if (S.mode === 'reeling') S.holding = false;
}
function doCast() {
  const landX = predictedLanding();
  S.castsLeft--;
  S.castFly = { t: 0, fromX: rodTip().x, fromY: rodTip().y, toX: landX };
  S.mode = 'castfly';
  sfx.cast();
}
function hookFish() {
  const zone = zoneOf(S.bobber.x);
  const sp = rollSpecies(zone, S.gear.lure, rand);
  S.hooked = {
    sp, x: S.bobber.x, y: SURFACE + 26, progress: 0, tension: 18,
    surge: false, surgeT: 1.1 + rand() * 1.2, startX: S.bobber.x,
  };
  S.mode = 'reeling'; S.holding = false;
  splash(S.bobber.x, SURFACE, 22, 130);
  sfx.hook();
  say(`Hooked! Something ${sp.strength > 0.85 ? 'heavy' : 'lively'} is on the line…`);
}
function landFish() {
  const c = rollCatch(S.hooked.sp, rand);
  c.sold = false; c.day = S.day;
  S.log.push(c);
  S.lastCatch = c;
  splash(372, SURFACE, 30, 160);
  sfx.catchFish(c.rarity === 'Epic' || c.rarity === 'Legendary');
  S.mode = 'caught'; S.hooked = null; S.bobber = null; S.holding = false;
  say(`Caught a ${c.name} — ${c.weightKg.toFixed(2)} kg, worth ${c.value} coins!`);
}
function shopAction(id) {
  if (id === 'sell') {
    const res = sellAll(S.log, S.coins);
    if (res.soldCount === 0) { sfx.denied(); say('Nothing unsold in the creel.'); return; }
    S.coins = res.coins; sfx.coin();
    say(`Sold ${res.soldCount} fish for ${res.soldValue} coins.`);
    return;
  }
  const res = buyUpgrade(S.gear, S.coins, id);
  if (!res.ok) { sfx.denied(); say(nextPrice(S.gear, id) === null ? 'Already the finest there is.' : 'Not enough coins yet — sell some fish.'); return; }
  S.gear = res.gear; S.coins = res.coins; sfx.buy();
  const up = UPGRADES.find((u) => u.id === id);
  say(`Bought the ${up.tiers[S.gear[id]]}!`);
}

// ---- update --------------------------------------------------------------
function update(dt) {
  S.t += dt;
  if (S.messageT > 0) S.messageT -= dt;
  for (const f of S.fish) {
    f.x += f.dir * f.speed * dt;
    f.phase += dt * 2.2;
    if (f.x < 395) { f.x = 395; f.dir = 1; }
    if (f.x > 1245) { f.x = 1245; f.dir = -1; }
  }
  S.particles = S.particles.filter((p) => (p.life -= dt) > 0);
  for (const p of S.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 420 * dt; }
  S.ripples = S.ripples.filter((r) => (r.a -= dt * 0.55) > 0);
  for (const r of S.ripples) r.r += dt * 46;

  if (S.mode === 'charging') {
    S.power += S.powerDir * 135 * dt;
    if (S.power >= 100) { S.power = 100; S.powerDir = -1; }
    if (S.power <= 0) { S.power = 0; S.powerDir = 1; }
  } else if (S.mode === 'castfly') {
    const c = S.castFly; c.t += dt / 0.78;
    if (c.t >= 1) {
      S.bobber = { x: c.toX, dip: 0 };
      S.castFly = null; S.mode = 'waiting';
      const [lo, hi] = stats().biteDelay;
      S.waitTimer = lo + rand() * (hi - lo); S.nibbles = 0;
      splash(c.toX, SURFACE, 14, 80); sfx.splash();
      say(`${zoneName[zoneOf(c.toX)]}… now we wait. Watch the bobber.`);
    }
  } else if (S.mode === 'waiting') {
    S.waitTimer -= dt;
    // the nearest shadow drifts in to inspect the bait
    let near = null, nd = 1e9;
    for (const f of S.fish) { const d = Math.abs(f.x - S.bobber.x); if (d < nd) { nd = d; near = f; } }
    if (near) {
      near.dir = S.bobber.x > near.x ? 1 : -1;
      near.x += Math.sign(S.bobber.x - near.x) * Math.min(Math.abs(S.bobber.x - near.x), 55 * dt);
      near.y += ((SURFACE + 34) - near.y) * Math.min(1, dt * 1.4);
    }
    if (S.waitTimer < 1.1 && S.nibbles === 0) { S.nibbles = 1; S.bobber.dip = 0.5; sfx.plip(); splash(S.bobber.x, SURFACE, 5, 40); }
    if (S.waitTimer < 0.45 && S.nibbles === 1) { S.nibbles = 2; S.bobber.dip = 0.8; sfx.plip(); }
    if (S.waitTimer <= 0) {
      S.mode = 'bite'; S.biteTimer = stats().hookWindow;
      S.bobber.dip = 1.6; splash(S.bobber.x, SURFACE, 18, 110); sfx.bite();
      say('BITE! Strike now — click or press Space!');
    }
  } else if (S.mode === 'bite') {
    S.biteTimer -= dt;
    if (S.biteTimer <= 0) { sfx.escape(); endCastToAim('Too slow — it spat the hook and vanished.'); }
  } else if (S.mode === 'reeling') {
    const h = S.hooked, st = stats();
    h.surgeT -= dt;
    if (h.surgeT <= 0) {
      h.surge = !h.surge;
      h.surgeT = h.surge ? 0.85 + rand() * 0.55 : 1.5 + rand() * 1.1;
      if (h.surge) { sfx.surge(); splash(h.x, SURFACE, 12, 100); }
    }
    if (S.holding) {
      h.progress += (st.reelSpeed / (0.72 + h.sp.strength * 0.55)) * (h.surge ? 0.32 : 1) * dt;
      h.tension += (h.surge ? st.tensionRate * (0.75 + h.sp.strength * 0.6) : 11) * dt;
      S.reelClickT -= dt;
      if (S.reelClickT <= 0) { S.reelClickT = 0.09; sfx.reel(); }
      if (rand() < dt * 7) splash(h.x, SURFACE, 4, 70);
    } else {
      h.tension -= 46 * dt;
      h.progress -= (h.surge ? 0.035 : 0.004) * dt;
    }
    h.tension = Math.max(0, h.tension);
    h.progress = Math.max(0, h.progress);
    h.x = h.startX + (372 - h.startX) * h.progress;
    h.y = SURFACE + 16 + Math.sin(S.t * 9) * 7;
    if (h.tension >= st.tensionCap) { sfx.snap(); endCastToAim('SNAP! The line gave out — ease off during surges.'); }
    else if (h.progress >= 1) landFish();
  }
  if (S.bobber && S.mode !== 'bite') S.bobber.dip *= Math.max(0, 1 - dt * 3);
}

// ---- drawing helpers -----------------------------------------------------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function panel(x, y, w, h, fill = 'rgba(16,24,38,0.82)') {
  rr(x, y, w, h, 14); ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = 'rgba(255,209,102,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
}
function text(str, x, y, size = 18, color = '#f4ead2', align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillText(str, x + 1.5, y + 1.5);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}
const dayFrac = () => 1 - S.castsLeft / CASTS_PER_DAY;
function rodTip() {
  const bend = S.mode === 'reeling' ? Math.min(46, S.hooked.tension * 0.42)
    : S.mode === 'charging' ? S.power * 0.22 : 6;
  return { x: 392 - bend * 0.55, y: 262 + bend };
}

function drawSky() {
  const f = dayFrac();
  const g = ctx.createLinearGradient(0, 0, 0, SURFACE);
  g.addColorStop(0, f > 0.7 ? '#2b2a55' : '#3d4a7a');
  g.addColorStop(0.45, '#8a5a7d');
  g.addColorStop(0.78, '#e07a4e');
  g.addColorStop(1, '#f7b267');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, SURFACE);
  // stars fade in as the light goes
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  for (let i = 0; i < 70; i++) {
    const x = hash01(i * 3 + 1) * W, y = hash01(i * 7 + 2) * 210;
    ctx.globalAlpha = Math.max(0, f - 0.25) * (0.4 + hash01(i) * 0.6);
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.globalAlpha = 1;
  // sun sinking toward the ridge
  const sunX = 905, sunY = 268 + f * 128;
  const glow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 190);
  glow.addColorStop(0, 'rgba(255,214,140,0.85)'); glow.addColorStop(1, 'rgba(255,160,80,0)');
  ctx.fillStyle = glow; ctx.fillRect(sunX - 200, sunY - 200, 400, 400);
  ctx.beginPath(); ctx.arc(sunX, sunY, 44, 0, 6.29); ctx.fillStyle = '#ffd98e'; ctx.fill();
  ctx.beginPath(); ctx.arc(sunX, sunY, 38, 0, 6.29); ctx.fillStyle = '#fff0c0'; ctx.fill();
  // clouds
  ctx.fillStyle = 'rgba(90,52,84,0.55)';
  for (let i = 0; i < 6; i++) {
    const cx = ((hash01(i * 11 + 5) * 1400 + S.t * (4 + i)) % 1450) - 90;
    const cy = 52 + hash01(i * 13) * 130, s = 0.7 + hash01(i * 17) * 0.9;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 86 * s, 17 * s, 0, 0, 6.29);
    ctx.ellipse(cx + 52 * s, cy + 6, 58 * s, 13 * s, 0, 0, 6.29);
    ctx.ellipse(cx - 58 * s, cy + 7, 50 * s, 12 * s, 0, 0, 6.29);
    ctx.fill();
  }
  // birds heading home
  ctx.strokeStyle = 'rgba(40,30,55,0.8)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const bx = ((i * 173 + S.t * 26) % 1500) - 110, by = 92 + i * 17 + Math.sin(S.t * 2 + i) * 5;
    const flap = Math.sin(S.t * 7 + i * 1.7) * 5;
    ctx.beginPath();
    ctx.moveTo(bx - 11, by - flap); ctx.quadraticCurveTo(bx - 4, by + 3, bx, by);
    ctx.quadraticCurveTo(bx + 4, by + 3, bx + 11, by - flap); ctx.stroke();
  }
  // mountain ridges
  const ridge = (base, amp, color, seedOff) => {
    ctx.beginPath(); ctx.moveTo(0, SURFACE);
    for (let x = 0; x <= W; x += 32) {
      const y = base - (Math.sin(x * 0.004 + seedOff) * 0.5 + 0.5) * amp - hash01(x + seedOff * 100) * amp * 0.35;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, SURFACE); ctx.closePath(); ctx.fillStyle = color; ctx.fill();
  };
  ridge(392, 120, 'rgba(74,58,102,0.75)', 2);
  ridge(420, 74, 'rgba(48,44,80,0.92)', 5);
  // pine treeline on the far shore
  ctx.fillStyle = '#22352f';
  ctx.fillRect(0, SURFACE - 16, W, 16);
  for (let x = 6; x < W; x += 17) {
    const hgt = 30 + hash01(x * 3) * 46;
    if (x > 300 && x < 420) continue; // gap where the dock meets the shore
    ctx.beginPath();
    ctx.moveTo(x, SURFACE - 12 - hgt); ctx.lineTo(x + 9, SURFACE - 10); ctx.lineTo(x - 9, SURFACE - 10);
    ctx.closePath(); ctx.fill();
  }
}

function drawWater() {
  const g = ctx.createLinearGradient(0, SURFACE, 0, H);
  g.addColorStop(0, '#e8905c'); g.addColorStop(0.08, '#7d6a8a');
  g.addColorStop(0.3, '#2e5f74'); g.addColorStop(0.65, '#1d4258'); g.addColorStop(1, '#122c3e');
  ctx.fillStyle = g; ctx.fillRect(0, SURFACE, W, H - SURFACE);
  // sun glitter path
  for (let i = 0; i < 90; i++) {
    const y = SURFACE + 6 + hash01(i * 19) * 190;
    const spread = 26 + (y - SURFACE) * 0.55;
    const x = 905 + (hash01(i * 23 + Math.floor(S.t * 2)) - 0.5) * 2 * spread;
    ctx.fillStyle = `rgba(255,205,130,${0.1 + hash01(i * 29) * 0.3})`;
    ctx.fillRect(x, y, 12 + hash01(i * 31) * 30, 2.4);
  }
  // drifting ripple strokes
  ctx.strokeStyle = 'rgba(200,230,240,0.16)'; ctx.lineWidth = 1.6;
  for (let i = 0; i < 42; i++) {
    const y = SURFACE + 14 + hash01(i * 37) * 250;
    const x = ((hash01(i * 41) * 1400 + S.t * (7 + hash01(i) * 9)) % 1400) - 60;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 26 + hash01(i * 43) * 44, y); ctx.stroke();
  }
  // god rays under the surface
  ctx.fillStyle = 'rgba(255,214,150,0.05)';
  for (let i = 0; i < 5; i++) {
    const x = 620 + i * 130 + Math.sin(S.t * 0.4 + i) * 14;
    ctx.beginPath();
    ctx.moveTo(x, SURFACE); ctx.lineTo(x + 44, SURFACE); ctx.lineTo(x - 30, H); ctx.lineTo(x - 84, H);
    ctx.closePath(); ctx.fill();
  }
  // lake bed: sand, rocks, weed
  ctx.fillStyle = '#1a3442';
  ctx.beginPath(); ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 64) ctx.lineTo(x, 688 - hash01(x * 7) * 20);
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(70,150,110,0.55)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const x = 380 + hash01(i * 47) * 880, hgt = 34 + hash01(i * 53) * 58;
    const sway = Math.sin(S.t * 1.3 + i * 1.4) * 8;
    ctx.beginPath(); ctx.moveTo(x, 700);
    ctx.quadraticCurveTo(x + sway, 700 - hgt * 0.6, x + sway * 1.7, 700 - hgt); ctx.stroke();
  }
  // lily pads
  for (let i = 0; i < 7; i++) {
    const x = 470 + hash01(i * 59) * 740, y = SURFACE + 12 + hash01(i * 61) * 46;
    ctx.fillStyle = 'rgba(46,110,74,0.9)';
    ctx.beginPath(); ctx.ellipse(x, y, 24, 7, 0, 0.35, 5.9); ctx.lineTo(x, y); ctx.closePath(); ctx.fill();
    if (i % 3 === 0) { ctx.fillStyle = '#f2a7c3'; ctx.beginPath(); ctx.arc(x + 8, y - 4, 5, 0, 6.29); ctx.fill(); }
  }
}

function drawFishShape(sp, x, y, len, dir, wiggle, alpha = 1) {
  ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1); ctx.globalAlpha = alpha;
  const hgt = len * (sp.eel ? 0.16 : 0.34);
  const bend = Math.sin(wiggle) * len * 0.05;
  // tail
  ctx.fillStyle = sp.color;
  ctx.beginPath();
  ctx.moveTo(-len * 0.42, bend * 0.4);
  ctx.lineTo(-len * 0.66, -hgt * 0.85 + bend);
  ctx.lineTo(-len * 0.58, bend * 0.6);
  ctx.lineTo(-len * 0.66, hgt * 0.85 + bend);
  ctx.closePath(); ctx.fill();
  // body
  const g = ctx.createLinearGradient(0, -hgt, 0, hgt);
  g.addColorStop(0, sp.color); g.addColorStop(1, sp.belly);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-len * 0.48, bend * 0.3);
  ctx.quadraticCurveTo(-len * 0.1, -hgt * 1.15, len * 0.34, -hgt * 0.42);
  ctx.quadraticCurveTo(len * 0.55, 0, len * 0.34, hgt * 0.46);
  ctx.quadraticCurveTo(-len * 0.1, hgt * 1.1, -len * 0.48, bend * 0.3);
  ctx.closePath(); ctx.fill();
  // dorsal fin
  ctx.fillStyle = sp.color; ctx.globalAlpha = alpha * 0.85;
  ctx.beginPath();
  ctx.moveTo(-len * 0.12, -hgt * 0.92);
  ctx.quadraticCurveTo(len * 0.05, -hgt * 1.55, len * 0.2, -hgt * 0.66);
  ctx.closePath(); ctx.fill();
  ctx.globalAlpha = alpha;
  // pattern
  ctx.save();
  ctx.beginPath(); ctx.ellipse(0, 0, len * 0.5, hgt, 0, 0, 6.29); ctx.clip();
  if (sp.pattern === 'bars') {
    ctx.fillStyle = 'rgba(20,40,30,0.35)';
    for (let i = 0; i < 4; i++) ctx.fillRect(-len * 0.34 + i * len * 0.19, -hgt, len * 0.07, hgt * 2);
  } else if (sp.pattern === 'spots' || sp.pattern === 'stars') {
    ctx.fillStyle = sp.pattern === 'stars' ? 'rgba(255,240,180,0.9)' : 'rgba(40,30,40,0.4)';
    for (let i = 0; i < 12; i++) {
      ctx.beginPath();
      ctx.arc(-len * 0.4 + hash01(i * 3 + len) * len * 0.75, (hash01(i * 7 + len) - 0.5) * hgt * 1.4, 2.6, 0, 6.29);
      ctx.fill();
    }
  } else if (sp.pattern === 'patches') {
    ctx.fillStyle = 'rgba(224,110,60,0.75)';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.ellipse(-len * 0.3 + i * len * 0.2, (hash01(i * 9 + len) - 0.5) * hgt, len * 0.1, hgt * 0.5, 0.4, 0, 6.29);
      ctx.fill();
    }
  } else if (sp.pattern === 'plates') {
    ctx.strokeStyle = 'rgba(230,238,244,0.55)'; ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(-len * 0.3 + i * len * 0.16, 0, 4.5, 0, 6.29); ctx.stroke(); }
  } else if (sp.pattern === 'crown') {
    ctx.fillStyle = 'rgba(255,244,200,0.85)';
    ctx.beginPath();
    ctx.moveTo(len * 0.18, -hgt * 0.95); ctx.lineTo(len * 0.24, -hgt * 1.5); ctx.lineTo(len * 0.31, -hgt * 1.0);
    ctx.lineTo(len * 0.38, -hgt * 1.45); ctx.lineTo(len * 0.43, -hgt * 0.85); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(160,90,20,0.4)';
    for (let i = 0; i < 3; i++) ctx.fillRect(-len * 0.3 + i * len * 0.2, -hgt, len * 0.05, hgt * 2);
  } else { // stripe
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(-len * 0.48, -hgt * 0.16, len * 0.96, hgt * 0.32);
  }
  ctx.restore();
  // gill + eye + mouth
  ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(len * 0.26, 0, hgt * 0.72, -1.1, 1.1); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(len * 0.38, -hgt * 0.28, Math.max(2.6, len * 0.045), 0, 6.29); ctx.fill();
  ctx.fillStyle = '#14202c'; ctx.beginPath(); ctx.arc(len * 0.4, -hgt * 0.28, Math.max(1.5, len * 0.026), 0, 6.29); ctx.fill();
  ctx.restore();
}

function drawDockAndAngler() {
  // dock posts + planks
  ctx.fillStyle = '#4a3524';
  for (const x of [36, 150, 268, 352]) ctx.fillRect(x, 452, 16, 150);
  ctx.fillStyle = 'rgba(20,40,55,0.35)';
  for (const x of [36, 150, 268, 352]) ctx.fillRect(x, 560, 16, 42);
  for (let i = 0; i < 9; i++) {
    const x = -6 + i * 46;
    ctx.fillStyle = i % 2 ? '#7a5636' : '#86603c';
    ctx.fillRect(x, 440, 43, 15);
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(x, 451, 43, 4);
    ctx.fillStyle = '#3d2a1a';
    ctx.beginPath(); ctx.arc(x + 7, 447, 2, 0, 6.29); ctx.arc(x + 36, 447, 2, 0, 6.29); ctx.fill();
  }
  // shore grass tufts at the left edge
  ctx.strokeStyle = '#2c4a38'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  for (let i = 0; i < 16; i++) {
    const x = hash01(i * 67) * 60, sway = Math.sin(S.t * 1.6 + i) * 3;
    ctx.beginPath(); ctx.moveTo(x, 446); ctx.quadraticCurveTo(x + sway, 420, x + sway * 2, 404 - hash01(i) * 22); ctx.stroke();
  }
  // lantern post with warm glow (the namesake)
  const lx = 96, ly = 318;
  ctx.fillStyle = '#3d2a1a'; ctx.fillRect(lx - 4, ly, 8, 124);
  ctx.fillRect(lx - 4, ly - 6, 40, 7);
  const glow = ctx.createRadialGradient(lx + 30, ly + 22, 4, lx + 30, ly + 22, 120 + Math.sin(S.t * 7) * 6);
  glow.addColorStop(0, 'rgba(255,196,96,0.55)'); glow.addColorStop(1, 'rgba(255,170,70,0)');
  ctx.fillStyle = glow; ctx.fillRect(lx - 100, ly - 100, 260, 260);
  ctx.strokeStyle = '#2c1e12'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(lx + 30, ly); ctx.lineTo(lx + 30, ly + 8); ctx.stroke();
  rr(lx + 16, ly + 8, 28, 36, 5); ctx.fillStyle = '#ffca6a'; ctx.fill();
  ctx.strokeStyle = '#4a3524'; ctx.lineWidth = 3; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(lx + 30, ly + 8); ctx.lineTo(lx + 30, ly + 44); ctx.stroke();
  ctx.fillStyle = '#fff3cf'; ctx.beginPath(); ctx.arc(lx + 30, ly + 26, 6.5, 0, 6.29); ctx.fill();
  // creel bucket with the day's catch tails poking out
  ctx.fillStyle = '#5d7a8a';
  ctx.beginPath(); ctx.moveTo(150, 442); ctx.lineTo(158, 402); ctx.lineTo(196, 402); ctx.lineTo(204, 442); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#48626f'; ctx.fillRect(156, 398, 42, 8);
  if (S.log.length) {
    const sp = SPECIES.find((s) => s.id === S.log[S.log.length - 1].speciesId) || SPECIES[1];
    drawFishShape(sp, 178, 398, 40, 1, S.t * 6);
  }
  // tackle crate
  ctx.fillStyle = '#6d4c2e'; ctx.fillRect(28, 408, 52, 34);
  ctx.strokeStyle = '#4a3524'; ctx.lineWidth = 2.4; ctx.strokeRect(28, 408, 52, 34);
  ctx.beginPath(); ctx.moveTo(28, 425); ctx.lineTo(80, 425); ctx.stroke();

  // ---- angler ----
  const ax = 258, feet = 440, bob = Math.sin(S.t * 1.8) * 1.6;
  const lean = S.mode === 'reeling' ? -7 : S.mode === 'charging' ? -S.power * 0.05 : 0;
  ctx.save(); ctx.translate(ax + lean, feet + bob * 0.3);
  // legs + boots
  ctx.fillStyle = '#3c4a63';
  ctx.fillRect(-13, -58, 11, 52); ctx.fillRect(4, -58, 11, 52);
  ctx.fillStyle = '#2c2118'; ctx.fillRect(-16, -9, 17, 9); ctx.fillRect(3, -9, 18, 9);
  // coat
  const coat = ctx.createLinearGradient(0, -128, 0, -52);
  coat.addColorStop(0, '#c65f3d'); coat.addColorStop(1, '#a34a2e');
  ctx.fillStyle = coat;
  rr(-19, -130, 40, 78, 11); ctx.fill();
  ctx.fillStyle = '#8f3f26'; ctx.fillRect(-19, -66, 40, 7);
  ctx.fillStyle = '#f2d492'; ctx.fillRect(-3, -66, 8, 7);
  // scarf
  ctx.fillStyle = '#e9c46a'; rr(-13, -138, 30, 13, 6); ctx.fill();
  ctx.fillRect(-16, -128, 9, 26 + Math.sin(S.t * 2.4) * 2);
  // head + hat
  ctx.fillStyle = '#f0c297'; ctx.beginPath(); ctx.arc(3, -148, 15, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#5d4030'; ctx.beginPath(); ctx.arc(3, -141, 12, 0.15, 2.6); ctx.fill(); // beard
  ctx.fillStyle = '#2c4a3e';
  ctx.beginPath(); ctx.ellipse(3, -160, 24, 6, 0, 0, 6.29); ctx.fill();
  rr(-11, -178, 28, 20, 7); ctx.fill();
  ctx.fillStyle = '#e9c46a'; ctx.fillRect(-11, -163, 28, 5);
  ctx.fillStyle = '#14202c'; ctx.beginPath(); ctx.arc(13, -149, 2.2, 0, 6.29); ctx.fill();
  // arms reaching to the rod grip
  ctx.strokeStyle = '#b35436'; ctx.lineWidth = 11; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(12, -118); ctx.quadraticCurveTo(38, -104, 56, -96); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(10, -104); ctx.quadraticCurveTo(30, -92, 44, -84); ctx.stroke();
  ctx.fillStyle = '#f0c297';
  ctx.beginPath(); ctx.arc(57, -96, 6, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(45, -84, 6, 0, 6.29); ctx.fill();
  ctx.restore();

  // ---- rod + line ----
  const grip = { x: ax + lean + 50, y: feet - 92 + bob * 0.3 };
  const tip = rodTip();
  ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(grip.x - 22, grip.y + 13);
  ctx.quadraticCurveTo((grip.x + tip.x) / 2, (grip.y + tip.y) / 2 - 26, tip.x, tip.y); ctx.stroke();
  ctx.strokeStyle = '#7a5636'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(grip.x, grip.y);
  ctx.quadraticCurveTo((grip.x + tip.x) / 2, (grip.y + tip.y) / 2 - 26, tip.x, tip.y); ctx.stroke();
  // reel
  ctx.fillStyle = '#c9a227'; ctx.beginPath(); ctx.arc(grip.x + 4, grip.y + 13, 8, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#8a6d14'; ctx.beginPath(); ctx.arc(grip.x + 4, grip.y + 13, 3.4, 0, 6.29); ctx.fill();

  let lineEnd = null;
  if (S.mode === 'castfly') {
    const c = S.castFly, t = Math.min(1, c.t);
    lineEnd = { x: c.fromX + (c.toX - c.fromX) * t, y: c.fromY + (SURFACE - c.fromY) * t - Math.sin(t * Math.PI) * 150 };
  } else if (S.bobber && (S.mode === 'waiting' || S.mode === 'bite')) {
    lineEnd = { x: S.bobber.x, y: SURFACE + S.bobber.dip * 7 };
  } else if (S.mode === 'reeling' && S.hooked) {
    lineEnd = { x: S.hooked.x - 26, y: S.hooked.y - 4 };
  } else if (S.mode === 'aim' || S.mode === 'charging' || S.mode === 'title' || S.mode === 'shop') {
    lineEnd = { x: tip.x + 16, y: tip.y + 64 + Math.sin(S.t * 2) * 3 };
  }
  if (lineEnd) {
    ctx.strokeStyle = S.mode === 'reeling' && S.hooked && S.hooked.tension > stats().tensionCap * 0.8
      ? 'rgba(255,90,80,0.95)' : 'rgba(240,246,250,0.85)';
    ctx.lineWidth = 1.7;
    const sag = S.mode === 'reeling' ? 4 : 34;
    ctx.beginPath(); ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo((tip.x + lineEnd.x) / 2, (tip.y + lineEnd.y) / 2 + sag, lineEnd.x, lineEnd.y);
    ctx.stroke();
    if (S.mode !== 'reeling') drawBobber(lineEnd.x, lineEnd.y);
  }
  return lineEnd;
}
function drawBobber(x, y) {
  ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.arc(x, y, 7, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#f8f4e8'; ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI); ctx.fill();
  ctx.strokeStyle = '#8a2a33'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(x, y, 7, 0, 6.29); ctx.stroke();
  ctx.fillStyle = '#ffd166'; ctx.fillRect(x - 1.4, y - 15, 2.8, 9);
}

function drawScene() {
  drawSky();
  drawWater();
  // underwater fish shadows / silhouettes
  for (const f of S.fish) {
    const y = f.y + Math.sin(f.phase) * 6;
    drawFishShape(f.sp, f.x, y, 74 * f.scale, f.dir, f.phase * 2.4, 0.5);
  }
  // bubbles
  ctx.strokeStyle = 'rgba(210,240,250,0.5)'; ctx.lineWidth = 1.3;
  for (let i = 0; i < 22; i++) {
    const x = 400 + hash01(i * 71) * 850;
    const y = 690 - ((S.t * (16 + hash01(i) * 22) + hash01(i * 73) * 240) % 240);
    ctx.beginPath(); ctx.arc(x + Math.sin(S.t * 2 + i) * 4, y, 2 + hash01(i * 79) * 3, 0, 6.29); ctx.stroke();
  }
  // aim marker + cast arc preview
  if (S.mode === 'aim' || S.mode === 'charging') {
    const land = predictedLanding();
    const pulse = 1 + Math.sin(S.t * 5) * 0.14;
    ctx.strokeStyle = 'rgba(255,209,102,0.95)'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.ellipse(land, SURFACE + 5, 30 * pulse, 8 * pulse, 0, 0, 6.29); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(land, SURFACE + 5, 15 * pulse, 4.4 * pulse, 0, 0, 6.29); ctx.stroke();
    const tip = rodTip();
    ctx.setLineDash([5, 8]); ctx.strokeStyle = 'rgba(255,240,200,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo((tip.x + land) / 2, Math.min(tip.y, SURFACE) - 150 - (S.mode === 'charging' ? S.power : 30), land, SURFACE);
    ctx.stroke(); ctx.setLineDash([]);
    panel(land - 82, SURFACE - 52, 164, 30, 'rgba(16,24,38,0.72)');
    text(`${zoneName[zoneOf(land)]} · ${Math.round((land - 330) / 9)} m`, land, SURFACE - 37, 15, '#ffd166', 'center');
  }
  // hooked fish thrashing at the surface
  if (S.mode === 'reeling' && S.hooked) {
    const h = S.hooked;
    const len = 96 + h.sp.strength * 52;
    const tilt = Math.sin(S.t * 10) * 0.16;
    ctx.save(); ctx.translate(h.x, h.y); ctx.rotate(tilt); ctx.translate(-h.x, -h.y);
    drawFishShape(h.sp, h.x, h.y, len, -1, S.t * 13);
    ctx.restore();
    ctx.strokeStyle = 'rgba(230,248,255,0.8)'; ctx.lineWidth = 2.2;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(h.x, SURFACE + 6, 34 + i * 22 + Math.sin(S.t * 6 + i) * 5, 8 + i * 4, 0, 0, 6.29);
      ctx.stroke();
    }
  }
  drawDockAndAngler();
  // foreground reeds, right bank
  ctx.strokeStyle = '#24402f'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  for (let i = 0; i < 14; i++) {
    const x = 1196 + hash01(i * 83) * 80, sway = Math.sin(S.t * 1.5 + i * 1.3) * 5;
    ctx.beginPath(); ctx.moveTo(x, 720);
    ctx.quadraticCurveTo(x + sway, 620, x + sway * 2, 540 - hash01(i * 89) * 90); ctx.stroke();
    if (i % 3 === 0) { ctx.fillStyle = '#6d4c2e'; rr(x + sway * 1.6 - 4, 566 - hash01(i * 89) * 90, 8, 34, 4); ctx.fill(); }
  }
  // ripples + splash particles
  for (const r of S.ripples) {
    ctx.strokeStyle = `rgba(225,246,255,${Math.max(0, r.a)})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.28, 0, 0, 6.29); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(235,250,255,0.92)';
  for (const p of S.particles) { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.29); ctx.fill(); }
  // bite prompt
  if (S.mode === 'bite' && S.bobber) {
    const bx = S.bobber.x, by = SURFACE - 86 + Math.sin(S.t * 14) * 4;
    ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.arc(bx, by, 27, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3.4; ctx.stroke();
    text('!', bx, by + 1, 38, '#ffffff', 'center', 800);
    // shrinking strike window
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(bx - 34, by + 38, 68 * Math.max(0, S.biteTimer / stats().hookWindow), 6);
  }
}

function meter(x, y, w, frac, color, label, dangerAt = 2) {
  panel(x - 10, y - 24, w + 20, 52, 'rgba(16,24,38,0.78)');
  text(label, x, y - 11, 14.5, '#cfe3d8', 'left', 700);
  rr(x, y + 2, w, 15, 7); ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fill();
  const f = Math.min(1, Math.max(0, frac));
  rr(x, y + 2, Math.max(14, w * f), 15, 7);
  ctx.fillStyle = f >= dangerAt ? '#e63946' : color; ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.2;
  rr(x, y + 2, w, 15, 7); ctx.stroke();
}

function drawHud() {
  const tot = logTotals(S.log);
  panel(14, 12, 1252, 58);
  text('LANTERNWATER', 32, 41, 21, '#ffd166', 'left', 800);
  text(`Day ${S.day}`, 218, 41, 17, '#f4ead2', 'left', 700);
  // casts left as little bobbers
  text('Casts', 292, 41, 15, '#9fc6d8', 'left', 700);
  for (let i = 0; i < CASTS_PER_DAY; i++) {
    const x = 348 + i * 17;
    ctx.globalAlpha = i < S.castsLeft ? 1 : 0.22;
    ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.arc(x, 41, 6, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#f8f4e8'; ctx.beginPath(); ctx.arc(x, 41, 6, 0, Math.PI); ctx.fill();
  }
  ctx.globalAlpha = 1;
  const item = (label, value, x, color = '#f4ead2') => {
    text(label, x, 30, 13, '#9fc6d8', 'left', 700);
    text(value, x, 52, 19, color, 'left', 800);
  };
  item('CAUGHT', `${tot.count} fish`, 612);
  item('TOTAL WEIGHT', `${tot.weightKg.toFixed(2)} kg`, 730);
  item('CREEL VALUE', `${tot.unsoldValue} coins`, 892, '#ffd166');
  item('COINS', `${S.coins}`, 1052, '#ffd166');
  text(isMuted() ? 'M: sound off' : 'M: sound on', 1248, 41, 13.5, '#9fc6d8', 'right', 600);

  // contextual prompt bar
  const prompts = {
    title: 'Enter / click — start the day',
    aim: 'Mouse / ← → aim · HOLD Space or mouse to charge the cast · B shop & log · P pause',
    charging: 'Release to cast! Farther water hides rarer fish',
    castfly: 'Away it goes…',
    waiting: 'Wait for the bobber to plunge…',
    bite: 'BITE! Click or press Space NOW!',
    reeling: S.hooked?.surge ? 'SURGE! Let go or the line will snap!' : 'HOLD Space / mouse to reel in',
    caught: 'Enter / click — keep fishing · B shop & log',
    shop: '1 sell all · 2 rod · 3 lure · 4 line · B / Esc back to the dock',
    dayend: 'Enter / click — start the next day (gear and coins carry over)',
  };
  panel(190, 664, 900, 44, 'rgba(13,20,32,0.86)');
  text(S.messageT > 0 && S.mode !== 'reeling' ? S.message : (prompts[S.mode] || ''), 640, 686, 17.5,
    S.mode === 'bite' ? '#ff8fa3' : '#f4ead2', 'center', 700);

  if (S.mode === 'charging') {
    meter(430, 596, 420, S.power / 100, S.power > 82 ? '#e07a4e' : '#ffd166', `CAST POWER  ${Math.round(S.power)}%`);
  }
  if (S.mode === 'reeling' && S.hooked) {
    const cap = stats().tensionCap;
    meter(430, 552, 420, S.hooked.tension / cap, '#7fc4e8',
      `LINE TENSION  ${Math.round(S.hooked.tension / cap * 100)}%${S.hooked.surge ? '  — SURGE!' : ''}`, 0.8);
    meter(430, 614, 420, S.hooked.progress, '#8fd6a4', `REELING IN  ${Math.round(S.hooked.progress * 100)}%`);
  }
}

function button(x, y, w, h, label, action, disabled = false, accent = false) {
  rr(x, y, w, h, 10);
  ctx.fillStyle = disabled ? 'rgba(90,100,115,0.55)' : accent ? '#c65f3d' : 'rgba(46,95,116,0.92)';
  ctx.fill();
  ctx.strokeStyle = disabled ? 'rgba(255,255,255,0.15)' : 'rgba(255,209,102,0.65)';
  ctx.lineWidth = 1.6; ctx.stroke();
  text(label, x + w / 2, y + h / 2, 16.5, disabled ? '#aeb9c4' : '#fff6e0', 'center', 750);
  if (!disabled) S.buttons.push({ x, y, w, h, action });
}

function drawLogList(x, y, w, maxRows) {
  const rows = S.log.slice(-maxRows).reverse();
  if (!rows.length) { text('The creel is empty — go catch something.', x, y + 16, 16, '#9fc6d8'); return; }
  rows.forEach((c, i) => {
    const ry = y + i * 31;
    if (i % 2 === 0) { rr(x - 8, ry - 14, w + 16, 29, 7); ctx.fillStyle = 'rgba(255,255,255,0.055)'; ctx.fill(); }
    const sp = SPECIES.find((s) => s.id === c.speciesId);
    if (sp) drawFishShape(sp, x + 30, ry, 52, 1, i * 1.7);
    text(`${c.name}${c.trophy ? ' ★' : ''}`, x + 66, ry, 16, RARITY_COLORS[c.rarity], 'left', 700);
    text(`${c.weightKg.toFixed(2)} kg · ${c.lengthCm} cm`, x + w - 118, ry, 15, '#cfe3d8', 'right');
    text(c.sold ? 'sold' : `${c.value}c`, x + w, ry, 16, c.sold ? '#8fa3ad' : '#ffd166', 'right', 800);
  });
}

function drawTitle() {
  panel(330, 92, 620, 470, 'rgba(14,20,36,0.88)');
  text('LANTERNWATER', 640, 152, 54, '#ffd166', 'center', 800);
  text('One dock, fourteen casts, and the light going down.', 640, 196, 18.5, '#cfe3d8', 'center', 600);
  const sp = SPECIES[4];
  drawFishShape(sp, 640, 260, 126, 1, S.t * 3);
  const lines = [
    'Aim with the mouse or ← →, HOLD Space to charge, release to cast.',
    'Farther, deeper water hides rarer — and stronger — fish.',
    'When the bobber plunges and “!” flashes, strike at once!',
    'Then HOLD to reel, but let go while the fish surges,',
    'or the line tension will snap it free.',
    'Sell the creel at the shop board (B) and upgrade rod, lure & line.',
  ];
  lines.forEach((l, i) => text(l, 640, 324 + i * 26, 17, '#f4ead2', 'center', 600));
  button(490, 486, 300, 52, '▶  Start fishing', 'start', false, true);
}

function drawCaught() {
  const c = S.lastCatch; if (!c) return;
  const sp = SPECIES.find((s) => s.id === c.speciesId);
  panel(390, 116, 500, 380, 'rgba(14,24,36,0.92)');
  text(c.trophy ? '★ TROPHY CATCH! ★' : 'CAUGHT!', 640, 156, 30, '#ffd166', 'center', 800);
  if (sp) drawFishShape(sp, 640, 246, 212, 1, S.t * 5);
  text(c.name, 640, 326, 30, RARITY_COLORS[c.rarity], 'center', 800);
  text(`${c.rarity} · ${c.weightKg.toFixed(2)} kg · ${c.lengthCm} cm`, 640, 360, 19, '#cfe3d8', 'center', 700);
  text(`Worth ${c.value} coins at market`, 640, 390, 20, '#ffd166', 'center', 800);
  const tot = logTotals(S.log);
  text(`Creel: ${tot.count} fish · ${tot.weightKg.toFixed(2)} kg · ${tot.unsoldValue} coins unsold`, 640, 420, 16.5, '#f4ead2', 'center', 600);
  button(500, 440, 280, 44, S.castsLeft > 0 ? 'Keep fishing →' : 'See the day’s tally →', 'continue', false, true);
}

function drawShop() {
  panel(96, 92, 1088, 548, 'rgba(13,21,34,0.94)');
  text('Catch Log & Market Stall', 140, 132, 30, '#ffd166', 'left', 800);
  const tot = logTotals(S.log);
  text(`Day ${S.day} · ${tot.count} caught · ${tot.weightKg.toFixed(2)} kg · creel worth ${tot.unsoldValue} coins · purse ${S.coins} coins`,
    140, 166, 17, '#cfe3d8', 'left', 700);
  ctx.strokeStyle = 'rgba(255,209,102,0.3)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(140, 188); ctx.lineTo(1140, 188); ctx.stroke();
  text('TODAY’S CATCH LOG', 140, 214, 15, '#9fc6d8', 'left', 800);
  drawLogList(140, 248, 520, 9);
  text(`Log total: ${tot.value} coins of fish`, 140, 548, 17, '#ffd166', 'left', 800);
  button(140, 572, 250, 46, `1 · Sell all (${tot.unsoldValue}c)`, 'sell', tot.unsoldValue === 0, true);
  button(408, 572, 250, 46, 'B · Back to the dock', 'close');

  text('GEAR UPGRADES', 712, 214, 15, '#9fc6d8', 'left', 800);
  UPGRADES.forEach((up, i) => {
    const y = 248 + i * 112;
    panel(712, y - 34, 428, 100, 'rgba(255,255,255,0.05)');
    text(`${up.name}: ${up.tiers[S.gear[up.id]]}`, 732, y - 12, 19, '#f4ead2', 'left', 800);
    for (let p = 0; p < 4; p++) {
      ctx.fillStyle = p <= S.gear[up.id] ? '#ffd166' : 'rgba(255,255,255,0.18)';
      ctx.beginPath(); ctx.arc(738 + p * 22, y + 16, 7, 0, 6.29); ctx.fill();
    }
    text(up.blurb, 838, y + 16, 15, '#9fc6d8', 'left', 600);
    const price = nextPrice(S.gear, up.id);
    button(732, y + 30, 388, 34,
      price === null ? 'Finest there is ✓' : `${i + 2} · ${up.tiers[S.gear[up.id] + 1]} — ${price} coins`,
      up.id, price === null || S.coins < price);
  });
  const st = stats();
  text(`Hook window ${st.hookWindow.toFixed(2)}s · tension limit ${Math.round(st.tensionCap)} · bites in ${st.biteDelay[0].toFixed(1)}–${st.biteDelay[1].toFixed(1)}s`,
    712, 592, 15.5, '#cfe3d8', 'left', 600);
}

function drawDayEnd() {
  const tot = logTotals(S.log);
  const { grade, title } = dayGrade(tot.value, tot.count);
  panel(240, 84, 800, 552, 'rgba(13,21,34,0.94)');
  text(`Day ${S.day} — the lanterns come on`, 640, 128, 32, '#ffd166', 'center', 800);
  // grade medallion
  ctx.beginPath(); ctx.arc(356, 224, 56, 0, 6.29);
  ctx.fillStyle = '#c65f3d'; ctx.fill();
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 4; ctx.stroke();
  text(grade, 356, 226, 58, '#fff6e0', 'center', 800);
  text(title, 356, 300, 18, '#ffd166', 'center', 800);
  const lines = [
    [`Fish caught`, `${tot.count}`],
    [`Total weight`, `${tot.weightKg.toFixed(2)} kg`],
    [`Market paid for unsold catch`, `${S.daySold} coins`],
    [`What the day was worth`, `${tot.value} coins`],
    [`Purse for tomorrow`, `${S.coins} coins`],
  ];
  lines.forEach(([k, v], i) => {
    text(k, 452, 182 + i * 36, 18, '#cfe3d8', 'left', 600);
    text(v, 986, 182 + i * 36, 19, i === 3 ? '#ffd166' : '#f4ead2', 'right', 800);
  });
  if (tot.best) text(`Best fish: ${tot.best.name} — ${tot.best.weightKg.toFixed(2)} kg, ${tot.best.value} coins`,
    640, 374, 17.5, RARITY_COLORS[tot.best.rarity], 'center', 800);
  ctx.strokeStyle = 'rgba(255,209,102,0.3)';
  ctx.beginPath(); ctx.moveTo(300, 398); ctx.lineTo(980, 398); ctx.stroke();
  drawLogList(320, 428, 640, 4);
  button(490, 574, 300, 48, `Start day ${S.day + 1} →`, 'nextday', false, true);
}

function render() {
  S.buttons = [];
  drawScene();
  drawHud();
  if (S.mode === 'title') drawTitle();
  else if (S.mode === 'caught') drawCaught();
  else if (S.mode === 'shop') drawShop();
  else if (S.mode === 'dayend') drawDayEnd();
  if (S.paused) {
    ctx.fillStyle = 'rgba(8,12,22,0.62)'; ctx.fillRect(0, 0, W, H);
    panel(440, 268, 400, 170, 'rgba(14,20,36,0.95)');
    text('PAUSED', 640, 322, 38, '#ffd166', 'center', 800);
    text('P / Esc — resume · R — restart the day', 640, 372, 17, '#cfe3d8', 'center', 600);
  }
}

// ---- input ---------------------------------------------------------------
function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
}
canvas.addEventListener('pointermove', (e) => {
  const p = canvasPos(e);
  if (S.mode === 'aim' || S.mode === 'charging') S.aimX = Math.min(1215, Math.max(470, p.x));
});
canvas.addEventListener('pointerdown', (e) => {
  unlockAudio();
  const p = canvasPos(e);
  const b = S.buttons.find((btn) => p.x >= btn.x && p.x <= btn.x + btn.w && p.y >= btn.y && p.y <= btn.y + btn.h);
  if (b) { handleButton(b.action); return; }
  if (S.mode === 'shop') return;
  pressAction();
});
window.addEventListener('pointerup', () => releaseAction());
function handleButton(action) {
  if (action === 'start') startDay(false);
  else if (action === 'continue') pressAction();
  else if (action === 'nextday') pressAction();
  else if (action === 'close') S.mode = S.castsLeft > 0 ? 'aim' : 'dayend';
  else shopAction(action);
}
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if ([' ', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k)) e.preventDefault();
  if (e.repeat) return;
  unlockAudio();
  if (k === 'm') { say(toggleMute() ? 'Sound off.' : 'Sound on.'); return; }
  if (k === 'p' || (k === 'escape' && S.mode !== 'shop')) {
    if (S.mode !== 'title' && S.mode !== 'dayend') S.paused = !S.paused;
    return;
  }
  if (S.paused) return;
  if (k === 'r') { rand = makeRng(seed + S.day * 7919); startDay(false); return; }
  if (k === 'arrowleft' || k === 'a') S.aimX = Math.max(470, S.aimX - 42);
  else if (k === 'arrowright' || k === 'd') S.aimX = Math.min(1215, S.aimX + 42);
  else if (k === 'b' || k === 'l' || (k === 'escape' && S.mode === 'shop')) {
    if (S.mode === 'shop') S.mode = 'aim';
    else if (S.mode === 'aim' || S.mode === 'caught') S.mode = 'shop';
  }
  else if (S.mode === 'shop' && ['1', '2', '3', '4'].includes(k)) {
    shopAction(['sell', 'rod', 'lure', 'line'][Number(k) - 1]);
  }
  else if (k === ' ' || k === 'enter') pressAction();
});
window.addEventListener('keyup', (e) => {
  if (e.key === ' ') releaseAction();
});

// ---- staged screenshot scenes (?shot=cover|title|shop|dayend) ------------
// Deterministic: seeded RNG, frozen clock, hand-staged state. The renders are
// the game's own drawing code, exactly as a player would see it.
function stageShot(name) {
  rand = makeRng(20261213);
  S.t = 14.2; S.day = 2; S.coins = 342;
  S.gear = { rod: 1, lure: 1, line: 1 };
  const mk = (id, w, len, v, sold = false, trophy = false) => {
    const sp = SPECIES.find((s) => s.id === id);
    return { speciesId: id, name: sp.name, rarity: sp.rarity, weightKg: w, lengthCm: len, value: v, sold, trophy, day: 2 };
  };
  S.log = [
    mk('minnow', 0.24, 14, 6, true), mk('perch', 0.86, 29, 29, true),
    mk('dace', 0.62, 25, 24), mk('trout', 1.94, 46, 113),
    mk('bass', 2.71, 52, 179), mk('koi', 3.38, 66, 507, false, true),
  ];
  S.castsLeft = 7;
  spawnFish();
  if (name === 'title') {
    S.mode = 'title'; S.log = []; S.coins = 40; S.gear = { rod: 0, lure: 0, line: 0 };
    S.castsLeft = CASTS_PER_DAY; S.day = 1;
  } else if (name === 'shop') {
    S.mode = 'shop';
  } else if (name === 'dayend') {
    S.log.push(mk('pike', 4.12, 81, 346), mk('trout', 1.22, 38, 71), mk('bass', 1.58, 41, 104));
    S.castsLeft = 0; S.daySold = 1257; S.coins = 1599;
    for (const c of S.log) c.sold = true;
    S.mode = 'dayend';
  } else { // cover: mid-reel, a Moonveil Koi thrashing on the line during a surge
    S.mode = 'reeling';
    const sp = SPECIES.find((s) => s.id === 'koi');
    S.hooked = { sp, x: 742, y: SURFACE + 14, progress: 0.46, tension: 86, surge: true, surgeT: 9, startX: 1040 };
    S.bobber = { x: 1040, dip: 1 };
    S.holding = false;
    for (let i = 0; i < 26; i++) S.particles.push({
      x: 742 + (rand() - 0.5) * 150, y: SURFACE - rand() * 46,
      vx: (rand() - 0.5) * 60, vy: -30 - rand() * 80, life: 0.8, r: 1.6 + rand() * 2.6,
    });
    S.ripples.push({ x: 742, y: SURFACE + 6, r: 52, a: 0.7 }, { x: 742, y: SURFACE + 6, r: 92, a: 0.45 });
    say('SURGE! Let go or the line will snap!');
  }
}

// ---- main loop -----------------------------------------------------------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!SHOT && !S.paused) update(dt);
  render();
  requestAnimationFrame(frame);
}
if (SHOT) stageShot(SHOT);
window.__lanternwater = { state: S, startDay, pressAction, releaseAction, shopAction };
requestAnimationFrame(frame);
