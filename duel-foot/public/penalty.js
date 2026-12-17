// ============================================================
//  DUEL DE FOOT — MODE PENALTY (séance de tirs au but)
//  Page séparée : le jeu de base (game.js) n'est pas modifié.
// ============================================================
(() => {
'use strict';
const C = window.FOOT_CONFIG || {};
const PEN = Object.assign({ piecesParTir: 30, butsPourGagner: 5, chanceBut: 0.72, bonusGardienParPiece: 0.01, bonusGardienMax: 0.4, compteARebours: 4 }, C.penalty || {});
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString('fr-FR');
const TEAMS = { A: C.equipeA, B: C.equipeB };
const OPP = (t) => (t === 'A' ? 'B' : 'A');
const PER_SHOT = Math.max(1, PEN.piecesParTir), TO_WIN = Math.max(1, PEN.butsPourGagner);
const GIFTS = C.cadeaux || [];

// ---------------------------------------------------------- écran
const VW = 1080, VH = 1920, stage = $('stage');
function fit() { const s = Math.min(innerWidth / VW, innerHeight / VH); stage.style.transform = `translate(-50%,-50%) scale(${s})`; }
addEventListener('resize', fit); fit();
const cv = $('pitch'); cv.width = VW; cv.height = VH;
let ctx = cv.getContext('2d');
const R = window.Rendu;
let inActor = false;
const drawActor = R.actors(() => ctx, (c) => { ctx = c; });
const GL_OK = R.want3D();
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hex(h) { if (h[0] !== '#') { const m = h.match(/\d+/g) || [0, 0, 0]; return m.slice(0, 3).map(Number); } const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
const rgba = (h, a) => { const [r, g, b] = hex(h); return `rgba(${r},${g},${b},${a})`; };
function shade(h, f) { let [r, g, b] = hex(h); if (f < 0) { r *= 1 + f; g *= 1 + f; b *= 1 + f; } else { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; } return `rgb(${r | 0},${g | 0},${b | 0})`; }
const lum = (h) => { const [r, g, b] = hex(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
const root = document.documentElement.style;
root.setProperty('--A1', TEAMS.A.maillot); root.setProperty('--A2', TEAMS.A.bande);
root.setProperty('--B1', TEAMS.B.maillot); root.setProperty('--B2', TEAMS.B.bande);
for (const t of ['A', 'B']) {
  const T = TEAMS[t];
  const dark = lum(T.maillot) <= lum(T.bande) ? T.maillot : T.bande, light = dark === T.maillot ? T.bande : T.maillot;
  const darkC = lum(dark) > 0.55 ? shade(dark, -0.55) : dark;
  const feed = lum(light) > 0.45 && lum(light) < 0.97 ? light : lum(dark) < 0.35 ? shade(dark, 0.55) : dark;
  T.pal = { dark: darkC, light, text: lum(T.maillot) > 0.6 ? '#0c1a2e' : '#ffffff', feed };
  root.setProperty(`--${t}D`, darkC); root.setProperty(`--${t}L`, light); root.setProperty(`--${t}T`, T.pal.text); root.setProperty(`--${t}F`, feed);
}

// ---------------------------------------------------------- caméra derrière le tireur
// monde : but centré en x = 0, ligne de but en z = 0, le terrain vers z < 0
const GW = 7.32, GH = 2.44, SPOT = -11;
const CAM = { y: 2.7, z: -24.5, F: 2350, cy: 960 };
const ANG = Math.atan2(CAM.y - 1.0, -CAM.z), SA = Math.sin(ANG), CA = Math.cos(ANG);
function P(x, y, z) {
  const dy = y - CAM.y, dz = z - CAM.z, zc = -dy * SA + dz * CA; if (zc < 0.5) return null;
  const yc = dy * CA + dz * SA, k = CAM.F / zc;
  return { x: VW / 2 + x * k, y: CAM.cy - yc * k, k };
}
function quad(c, pts, fill) { const q = pts.map(p => P(...p)); if (q.some(p => !p)) return; c.beginPath(); c.moveTo(q[0].x, q[0].y); for (const p of q.slice(1)) c.lineTo(p.x, p.y); c.closePath(); c.fillStyle = fill; c.fill(); }
function line3(c, pts, col, lw) { const q = pts.map(p => P(...p)); if (q.some(p => !p)) return; c.beginPath(); c.moveTo(q[0].x, q[0].y); for (const p of q.slice(1)) c.lineTo(p.x, p.y); c.strokeStyle = col; c.lineWidth = lw; c.stroke(); }
function glow(x, y, r, col, a) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, rgba(col, a)); g.addColorStop(1, rgba(col, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.restore();
}

// ---------------------------------------------------------- décor fixe (stade détaillé)
const bg = mk(VW, VH);
const LOWER = { rows: 12, z0: 9.5, dz: 1.9, y0: 1.0, dy: 0.95 }, UPPER = { rows: 11, z0: 34, dz: 2.0, y0: 16.2, dy: 1.15 };
const AISLE = 12;
const isAisle = (x) => { const m = ((x % AISLE) + AISLE) % AISLE; return m < 0.75 || m > AISLE - 0.75; };
const LED_Z = UPPER.z0 - 0.4, LED_Y0 = UPPER.y0 - 1.9, LED_Y1 = UPPER.y0 - 0.3;
const ROOF_Y = UPPER.y0 + UPPER.rows * UPPER.dy + 3.2, ROOF_Z = UPPER.z0 + UPPER.rows * UPPER.dz + 2;
const ROOF_LIGHTS = []; for (let x = -54; x <= 54; x += 6) ROOF_LIGHTS.push([x, ROOF_Y - 0.6, ROOF_Z - 4]);
(function buildStatic() {
  if (GL_OK) return;
  const c = bg.getContext('2d'), r = mulberry(5);
  const sky = c.createLinearGradient(0, 0, 0, 800); sky.addColorStop(0, '#020308'); sky.addColorStop(1, '#0d1222');
  c.fillStyle = sky; c.fillRect(0, 0, VW, VH);
  // toit et structure
  quad(c, [[-80, ROOF_Y, ROOF_Z - 6], [80, ROOF_Y, ROOF_Z - 6], [80, ROOF_Y + 3, ROOF_Z + 6], [-80, ROOF_Y + 3, ROOF_Z + 6]], '#151a26');
  quad(c, [[-80, ROOF_Y - 1.2, ROOF_Z - 6], [80, ROOF_Y - 1.2, ROOF_Z - 6], [80, ROOF_Y, ROOF_Z - 6], [-80, ROOF_Y, ROOF_Z - 6]], '#262d3d');
  for (let x = -60; x <= 60; x += 15) line3(c, [[x, UPPER.y0 + UPPER.rows * UPPER.dy, ROOF_Z - 2], [x, ROOF_Y, ROOF_Z - 6]], '#2c3446', 6);
  // gradins (supérieur puis inférieur), avec marches et escaliers
  const tier = (T, front) => {
    for (let i = T.rows - 1; i >= 0; i--) {
      const z0 = T.z0 + i * T.dz, y0 = T.y0 + i * T.dy, y1 = y0 + T.dy;
      quad(c, [[-80, y0, z0], [80, y0, z0], [80, y1, z0], [-80, y1, z0]], `rgb(${30 + i},${35 + i},${52 + i})`);
      quad(c, [[-80, y1, z0], [80, y1, z0], [80, y1, z0 + T.dz], [-80, y1, z0 + T.dz]], `rgb(${42 + i * 2},${48 + i * 2},${66 + i * 2})`);
      quad(c, [[-80, y1 - 0.06, z0], [80, y1 - 0.06, z0], [80, y1, z0], [-80, y1, z0]], 'rgba(255,255,255,.08)');
      for (let x = -AISLE * 6; x <= AISLE * 6; x += AISLE) quad(c, [[x - 0.75, y1 + 0.01, z0], [x + 0.75, y1 + 0.01, z0], [x + 0.75, y1 + 0.01, z0 + T.dz], [x - 0.75, y1 + 0.01, z0 + T.dz]], '#5a6275');
    }
    quad(c, [[-80, T.y0 - 1.1, T.z0 - 0.3], [80, T.y0 - 1.1, T.z0 - 0.3], [80, T.y0, T.z0 - 0.3], [-80, T.y0, T.z0 - 0.3]], front);
  };
  tier(UPPER, '#1a2030'); tier(LOWER, '#202838');
  // pelouse : dégradé, bandes de tonte, quadrillage léger
  const gz0 = -23.5, gz1 = 9;
  const hz = P(0, 0, gz1);
  R.ground(bg, { x: 0, y: CAM.y, z: CAM.z, F: CAM.F, cy: CAM.cy, SA, CA, VW }, (x, z, d, px, py) => {
    if (z < gz0 || z > gz1) return null;
    const stripe = Math.floor((z - gz0) / 2.5) % 2, cross = Math.floor((x + 60) / 5) % 2;
    let r = 38, g = 128, b = 52; if (stripe) { r = 46; g = 146; b = 62; }
    const macro = 0.84 + 0.32 * R.fbm(x * 0.11 + 3, z * 0.11, 3);
    const fine = 1 + (R.fbm(x * 4.2, z * 4.2, 2) - 0.5) * 0.3 * Math.min(1, 10 / d);
    const grain = 1 + (R.hash(px, py) - 0.5) * 0.12;
    const pool = 0.8 + 0.32 * Math.exp(-(x * x / 300 + (z + 7) * (z + 7) / 260)) + 0.12 * Math.exp(-(x * x / 40 + z * z / 30));
    const m = macro * fine * grain * pool * (cross ? 1.03 : 1) * Math.max(0.82, 1 - d * 0.004);
    // reflet spéculaire des projecteurs sur l'herbe humide, au loin
    const spec = Math.pow(Math.max(0, 1 - Math.abs(z - 4) / 8), 3) * 18 * R.fbm(x * 0.9, z * 2.5, 2);
    return [r * m + spec, g * m + spec, b * m + spec * 0.8];
  }, Math.max(0, (hz ? hz.y : 900) - 4), VH);
  // brins d'herbe (plus gros près de la caméra)
  for (let k = 0; k < 60000; k++) {
    const x = rand(-30, 30), z = rand(-23, 8.5), p = P(x, 0, z); if (!p || p.y > VH || p.x < -5 || p.x > VW + 5) continue;
    const h = Math.max(1, 0.05 * p.k), v = r();
    c.strokeStyle = v < 0.45 ? 'rgba(18,70,28,.55)' : v < 0.85 ? 'rgba(70,160,75,.45)' : 'rgba(150,215,140,.35)';
    c.lineWidth = Math.max(0.6, 0.012 * p.k); c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x + rand(-0.3, 0.3) * h, p.y - h); c.stroke();
  }
  // usure : point de penalty, surface de but, ligne du gardien
  const wear = (cx, cz, rx, rz, n, a) => {
    for (let k = 0; k < n; k++) {
      const ang = r() * 6.283, d = Math.sqrt(r()), x = cx + Math.cos(ang) * rx * d, z = cz + Math.sin(ang) * rz * d, p = P(x, 0.005, z); if (!p) continue;
      const s = (0.03 + r() * 0.07) * p.k;
      c.fillStyle = r() < 0.6 ? `rgba(120,94,58,${a * (1 - d * 0.8)})` : `rgba(86,68,44,${a * (1 - d * 0.8)})`;
      c.beginPath(); c.ellipse(p.x, p.y, s, s * 0.35, 0, 0, 7); c.fill();
    }
  };
  wear(0, SPOT, 0.9, 0.8, 1400, 0.42); wear(0, -2.4, 3.4, 2.0, 2600, 0.2); wear(0, -0.35, 3.3, 0.4, 1400, 0.4);
  // lignes (peinture légèrement irrégulière)
  const L = (pts, w) => { for (let pass = 0; pass < 2; pass++) line3(c, pts.map(([x, z]) => [x, 0.01, z]), pass ? 'rgba(255,255,255,.85)' : 'rgba(255,255,255,.25)', pass ? (w || 4) : (w || 4) + 3); };
  L([[-60, 0], [60, 0]], 5);
  L([[-20.16, 0], [-20.16, -16.5], [20.16, -16.5], [20.16, 0]]);
  L([[-9.16, 0], [-9.16, -5.5], [9.16, -5.5], [9.16, 0]]);
  const arc = []; const a = Math.acos(5.5 / 9.15); for (let i = 0; i <= 40; i++) { const t = -Math.PI / 2 - (Math.PI / 2 - a) + 2 * (Math.PI / 2 - a) * i / 40; arc.push([Math.cos(t) * 9.15, SPOT + Math.sin(t) * 9.15]); } L(arc);
  const sp = P(0, 0.01, SPOT); c.fillStyle = 'rgba(255,255,255,.95)'; c.beginPath(); c.ellipse(sp.x, sp.y, 0.13 * sp.k, 0.05 * sp.k, 0, 0, 7); c.fill();
  // ombre du but sur la pelouse
  quad(c, [[-GW / 2, 0.006, 0], [GW / 2, 0.006, 0], [GW / 2 + 0.6, 0.006, 2.2], [-GW / 2 - 0.6, 0.006, 2.2]], 'rgba(0,0,0,.22)');
  // panneaux LED au bord du terrain
  for (let i = 0; i < 14; i++) {
    const x0 = -42 + i * 6, T = TEAMS[i % 2 ? 'B' : 'A'];
    quad(c, [[x0, 0, 7.5], [x0 + 5.9, 0, 7.5], [x0 + 5.9, 0.85, 7.5], [x0, 0.85, 7.5]], T.pal.dark);
    quad(c, [[x0, 0.68, 7.49], [x0 + 5.9, 0.68, 7.49], [x0 + 5.9, 0.85, 7.49], [x0, 0.85, 7.49]], 'rgba(255,255,255,.12)');
  }
  // lumière des projecteurs sur la pelouse
  c.globalCompositeOperation = 'lighter';
  for (const [x, z, a2] of [[0, -6, 0.13], [-9, -1, 0.06], [9, -1, 0.06]]) { const p2 = P(x, 0, z); const gr = c.createRadialGradient(p2.x, p2.y, 0, p2.x, p2.y, 800); gr.addColorStop(0, `rgba(255,250,225,${a2})`); gr.addColorStop(1, 'rgba(255,250,225,0)'); c.fillStyle = gr; c.fillRect(0, 0, VW, VH); }
  c.globalCompositeOperation = 'source-over';
})();

// ---------------------------------------------------------- foule pré-rendue (floue, comme à la télé)
const CROWD = [], FLAGS = [];
(function placeCrowd() {
  const r = mulberry(17);
  for (const T of [LOWER, UPPER]) for (let i = 0; i < T.rows; i++) {
    const z = T.z0 + i * T.dz + 0.7, y = T.y0 + (i + 1) * T.dy + 0.05;
    for (let x = -62; x <= 62; x += 0.58) {
      if (isAisle(x) || r() < 0.07) continue;
      const team = x < -1.5 ? 'A' : x > 1.5 ? 'B' : (r() < 0.5 ? 'A' : 'B'), Tm = TEAMS[team];
      const pal = [Tm.maillot, Tm.maillot, Tm.bande, '#ffffff', '#1d2330', '#c9b79c', '#6b3a2a', '#2f4f7f'];
      CROWD.push({ x: x + r() * 0.12, y, z, team, col: pal[r() * pal.length | 0], skin: ['#f1c9a5', '#e0b088', '#c68a5e', '#8d5a3b', '#5a3a28'][r() * 5 | 0], hair: ['#1b1410', '#3a2a1c', '#6b4a2a', '#c9a15a', '#888'][r() * 5 | 0], ph: r() * 6.28, h: 0.9 + r() * 0.2, scarf: r() < 0.18, cap: r() < 0.1 });
      if (r() < 0.012) FLAGS.push({ x, y, z, team, ph: r() * 6.28 });
    }
  }
})();
function drawPerson(c2, p, k, cheer, frame) {
  const q = P(p.x, p.y, p.z); if (!q) return;
  const s = q.k * 0.46 * p.h, jump = cheer ? Math.abs(Math.sin(frame * 2.1 + p.ph)) * s * 0.55 : 0;
  const x = q.x, y = q.y - jump;
  if (cheer && (p.ph * 10 | 0) % 2 === 0) { c2.strokeStyle = p.skin; c2.lineWidth = s * 0.16; c2.beginPath(); c2.moveTo(x - s * 0.32, y - s * 0.95); c2.lineTo(x - s * 0.45, y - s * 1.9); c2.moveTo(x + s * 0.32, y - s * 0.95); c2.lineTo(x + s * 0.45, y - s * 1.9); c2.stroke(); }
  const g = c2.createLinearGradient(x - s * 0.45, 0, x + s * 0.45, 0); g.addColorStop(0, shade(p.col, -0.35)); g.addColorStop(0.5, p.col); g.addColorStop(1, shade(p.col, -0.45));
  c2.fillStyle = g; c2.beginPath(); c2.roundRect(x - s * 0.45, y - s * 1.08, s * 0.9, s * 1.08, s * 0.3); c2.fill();
  if (p.scarf) { const T = TEAMS[p.team]; if (cheer) { c2.fillStyle = T.bande; c2.fillRect(x - s * 0.9, y - s * 2.15, s * 1.8, s * 0.28); c2.fillStyle = T.maillot; c2.fillRect(x - s * 0.9, y - s * 2.15, s * 0.6, s * 0.28); c2.fillRect(x + s * 0.3, y - s * 2.15, s * 0.6, s * 0.28); } else { c2.fillStyle = T.bande; c2.fillRect(x - s * 0.42, y - s * 1.06, s * 0.84, s * 0.2); } }
  c2.fillStyle = p.skin; c2.beginPath(); c2.arc(x, y - s * 1.36, s * 0.27, 0, 7); c2.fill();
  c2.fillStyle = p.cap ? TEAMS[p.team].bande : p.hair; c2.beginPath(); c2.arc(x, y - s * 1.42, s * 0.27, Math.PI * 1.05, Math.PI * 1.95); c2.fill();
}
const CROWD_TOP = 0, CROWD_H = Math.ceil(P(0, LOWER.y0, LOWER.z0).y) + 10;
const crowdFrames = { A: [], B: [] };
(function prerenderCrowd() {
  if (GL_OK) return;
  for (const t of ['A', 'B']) for (let f = 0; f < 4; f++) {
    const raw = mk(VW, CROWD_H), rc = raw.getContext('2d');
    const list = CROWD.filter(p => p.team === t).sort((a, b) => b.z - a.z);
    for (const p of list) drawPerson(rc, p, 0, f > 0, f);
    const out = mk(VW, CROWD_H), oc = out.getContext('2d'); oc.filter = 'blur(1.1px)'; oc.drawImage(raw, 0, 0);
    crowdFrames[t].push(out);
  }
})();
const cheer = { A: 0, B: 0 };
function drawCrowd(t) {
  for (const k of ['A', 'B']) {
    const fr = cheer[k] > 0 ? 1 + (Math.floor(t * 7) % 3) : 0;
    ctx.drawImage(crowdFrames[k][fr], 0, CROWD_TOP);
  }
  // grands drapeaux qui flottent
  for (const f of FLAGS) {
    const T = TEAMS[f.team], q = P(f.x, f.y + 1.2, f.z); if (!q) continue;
    const s = q.k, wv = t * (cheer[f.team] > 0 ? 7 : 3) + f.ph;
    ctx.strokeStyle = '#cfd3da'; ctx.lineWidth = Math.max(1, s * 0.03); ctx.beginPath(); ctx.moveTo(q.x, q.y + s * 0.8); ctx.lineTo(q.x, q.y - s * 1.6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(q.x, q.y - s * 1.6);
    for (let i = 1; i <= 6; i++) ctx.lineTo(q.x + i * s * 0.28, q.y - s * 1.6 + Math.sin(wv + i * 0.9) * s * 0.12);
    for (let i = 6; i >= 0; i--) ctx.lineTo(q.x + i * s * 0.28, q.y - s * 0.75 + Math.sin(wv + i * 0.9) * s * 0.12);
    ctx.closePath();
    const g = ctx.createLinearGradient(q.x, 0, q.x + s * 1.7, 0); g.addColorStop(0, T.maillot); g.addColorStop(0.45, T.bande); g.addColorStop(0.55, T.bande); g.addColorStop(1, T.maillot);
    ctx.fillStyle = g; ctx.fill();
  }
  // flashs de téléphones
  for (let i = 0; i < 8; i++) { const c = CROWD[(Math.random() * CROWD.length) | 0], p = P(c.x, c.y + 0.6, c.z); if (p) glow(p.x, p.y, 10, '#ffffff', 0.8); }
}
// bandeau LED animé entre les deux étages
function drawLED(t) {
  // panneaux LED du bord du terrain (derrière le but), texte qui défile
  const a = P(-42, 0.06, 7.49), b = P(42, 0.8, 7.49); if (!a || !b) return;
  const h = a.y - b.y;
  ctx.fillStyle = '#05070c'; ctx.fillRect(0, b.y, VW, h);
  const items = [`${TEAMS.A.nom}`, '⚽ SÉANCE DE TIRS AU BUT', `${TEAMS.B.nom}`, `PREMIER À ${TO_WIN}`];
  ctx.save(); ctx.beginPath(); ctx.rect(0, b.y, VW, h); ctx.clip();
  ctx.font = `900 ${Math.round(h * 0.62)}px Arial Black, Impact, sans-serif`; ctx.textBaseline = 'middle';
  let x = -((t * 90) % 1400);
  for (let rep = 0; rep < 3; rep++) for (let i = 0; i < items.length; i++) {
    const txt = items[i], w = ctx.measureText(txt).width + 80, col = i === 0 ? TEAMS.A.pal.feed : i === 2 ? TEAMS.B.pal.feed : '#ffd23f';
    ctx.fillStyle = col; ctx.fillText(txt, x, b.y + h / 2); x += w; if (x > VW + 400) break;
  }
  ctx.fillStyle = 'rgba(0,0,0,.35)'; for (let y = b.y; y < b.y + h; y += 3) ctx.fillRect(0, y, VW, 1);
  ctx.restore();
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = 'rgba(255,220,120,.05)'; ctx.fillRect(0, b.y - 6, VW, h + 12); ctx.restore();
}
function drawLights(t) {
  for (const [x, y, z] of ROOF_LIGHTS) {
    const p = P(x, y, z); if (!p) continue;
    glow(p.x, p.y, 60, '#fff3d6', 0.75); glow(p.x, p.y, 16, '#ffffff', 1);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; const sg = ctx.createLinearGradient(p.x - 110, 0, p.x + 110, 0); sg.addColorStop(0, 'rgba(180,210,255,0)'); sg.addColorStop(0.5, 'rgba(220,235,255,.45)'); sg.addColorStop(1, 'rgba(180,210,255,0)'); ctx.fillStyle = sg; ctx.fillRect(p.x - 110, p.y - 1.5, 220, 3); ctx.restore();
  }
  // faisceaux de lumière (brume)
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const sx of [-1, 1]) {
    const p = P(sx * 30, ROOF_Y - 0.6, ROOF_Z - 4), q1 = P(sx * 4, 0, -4), q2 = P(sx * 16, 0, -10); if (!p || !q1 || !q2) continue;
    const g = ctx.createLinearGradient(p.x, p.y, (q1.x + q2.x) / 2, q1.y); g.addColorStop(0, 'rgba(255,245,215,.10)'); g.addColorStop(1, 'rgba(255,245,215,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(p.x - 30, p.y); ctx.lineTo(p.x + 30, p.y); ctx.lineTo(q2.x, q2.y); ctx.lineTo(q1.x, q1.y); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  void t;
}

// ---------------------------------------------------------- personnages détaillés
const SKINS = ['#f1c9a5', '#e0b088', '#c68a5e', '#8d5a3b', '#5a3a28'], HAIR = ['#1b1410', '#3a2a1c', '#6b4a2a', '#c9a15a', '#111'];
function person(team, gk) { return { team, gk, skin: SKINS[Math.random() * 5 | 0], hair: HAIR[Math.random() * 5 | 0], boot: ['#111', '#f5f5f5', '#ff3b30', '#ffd400', '#00c2ff', '#ff5ac8'][Math.random() * 6 | 0], style: Math.random() * 3 | 0 }; }
let shooter = person('A', false), keeperP = person('B', true);
const sh = { x: -1.1, z: SPOT - 2.6, run: 0, kick: 0, name: '', num: 10 };
const gk = { x: 0, y: 0, z: 0.25, dive: 0, dir: 0, hi: 0, bob: 0, catchT: 0 };
const ball = { x: 0, y: 0.11, z: SPOT, spin: 0, vis: true };
const trail = [];
const kitCol = (c) => (c === '#ffffff' ? '#f1f4f8' : c);
function limb(x1, y1, x2, y2, w, col, col2) {
  const g = ctx.createLinearGradient(x1 - w, 0, x1 + w, 0); g.addColorStop(0, shade(col, -0.25)); g.addColorStop(0.45, col); g.addColorStop(1, shade(col, -0.4));
  ctx.strokeStyle = col2 ? col2 : g; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}
function softShadows(x, z, w, k) {
  if (inActor) return;
  for (const [lx, lz] of [[-30, 40], [30, 40], [0, 45]]) {
    const dx = x - lx, dz = z - lz, d = Math.hypot(dx, dz), e = P(x + dx / d * 1.6, 0, z + dz / d * 1.6), s = P(x, 0, z); if (!e || !s) continue;
    ctx.fillStyle = 'rgba(0,25,0,.18)'; ctx.beginPath(); ctx.ellipse((s.x + e.x) / 2, (s.y + e.y) / 2, Math.max(w * 0.4, Math.hypot(e.x - s.x, e.y - s.y) / 2), w * 0.22, Math.atan2(e.y - s.y, e.x - s.x), 0, 7); ctx.fill();
  }
  const s = P(x, 0, z); ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.beginPath(); ctx.ellipse(s.x, s.y, w * 0.6, w * 0.16, 0, 0, 7); ctx.fill(); void k;
}

// lumières du stade (x, hauteur, z) : deux rangées de projecteurs en toiture, deux derrière la caméra
const SH_LIGHTS = [[-40, 32, 55, 0.34], [40, 32, 55, 0.34], [-48, 34, -75, 0.26], [48, 34, -75, 0.26]];
function lightsFor(x, z, hm, hpx) {
  const F0 = P(x, 0, z), out = []; if (!F0) return out;
  for (const [lx, ly, lz, a] of SH_LIGHTS) {
    const dx = x - lx, dz = z - lz, d = Math.hypot(dx, dz), L = hm * d / (ly - hm), E = P(x + dx / d * L, 0, z + dz / d * L);
    if (!E) continue; out.push({ sx: (E.x - F0.x) / hpx, sy: (E.y - F0.y) / hpx, a });
  }
  return out;
}
function actorAt(x, z, hm, wMul, upMul, paint) {
  const s = P(x, 0, z); if (!s) return; const hpx = hm * s.k;
  drawActor({ fx: s.x, fy: s.y, w: hpx * wMul, h: hpx, up: hpx * upMul, down: hpx * 0.25, hBody: hpx, lights: lightsFor(x, z, hm, hpx), blur: Math.max(1, hpx * 0.012), ao: hpx * 0.32, lightX: x < 0 ? 0.6 : -0.6,
    paint: () => { inActor = true; try { paint(); } finally { inActor = false; } } });
}
function drawShooter() {
  const T = TEAMS[shooter.team], s = P(sh.x, 0, sh.z); if (!s) return;
  const h = 1.85 * s.k, w = h * 0.36, ph = sh.run, mv = sh.moving ? Math.sin(ph) : 0;
  softShadows(sh.x, sh.z, w * 1.2, s.k);
  const J = kitCol(T.maillot), B = T.bande, S = kitCol(T.short), sock = kitCol(T.maillot);
  ctx.save(); ctx.translate(s.x, s.y - (sh.moving ? Math.abs(Math.sin(ph)) * h * 0.03 : 0)); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // jambes : cuisse, mollet (chaussette rayée), chaussure à crampons
  const leg = (side, ang, knee) => {
    const hx = side * w * 0.24, hy = -h * 0.47, kx = hx + Math.sin(ang) * h * 0.23, ky = hy + Math.cos(ang) * h * 0.23;
    const fx = kx + Math.sin(ang - knee) * h * 0.22, fy = ky + Math.cos(ang - knee) * h * 0.22;
    limb(hx, hy, kx, ky, w * 0.3, shooter.skin);
    limb(kx, ky, fx, fy, w * 0.27, sock);
    ctx.strokeStyle = B; ctx.lineWidth = w * 0.28;
    for (const t2 of [0.15, 0.28]) { ctx.beginPath(); ctx.moveTo(lerp(kx, fx, t2), lerp(ky, fy, t2)); ctx.lineTo(lerp(kx, fx, t2 + 0.05), lerp(ky, fy, t2 + 0.05)); ctx.stroke(); }
    ctx.fillStyle = shooter.boot; ctx.beginPath(); ctx.ellipse(fx, fy + w * 0.06, w * 0.17, w * 0.12, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.65)'; ctx.fillRect(fx - w * 0.12, fy + w * 0.1, w * 0.24, w * 0.035);
  };
  leg(-1, mv * 0.5, mv > 0 ? 0 : -mv * 0.6); leg(1, -mv * 0.5 - sh.kick * 1.0, (mv < 0 ? 0 : mv * 0.6) + sh.kick * 0.2);
  // short avec liseré
  ctx.fillStyle = S; ctx.beginPath(); ctx.roundRect(-w * 0.52, -h * 0.57, w * 1.04, h * 0.15, w * 0.12); ctx.fill();
  ctx.fillStyle = B; for (const sd of [-1, 1]) ctx.fillRect(sd * w * 0.48 - w * 0.03, -h * 0.57, w * 0.06, h * 0.13);
  ctx.fillStyle = 'rgba(0,0,0,.2)'; ctx.fillRect(-w * 0.01, -h * 0.5, w * 0.02, h * 0.08);
  // bras (manches courtes)
  for (const sd of [-1, 1]) {
    const sw = sh.moving ? -Math.sin(ph) * sd * 0.55 : 0;
    const ang = lerp(sd * 0.32 + sw + sh.kick * sd * 0.7, sd * (2.7 + Math.sin(performance.now() / 90) * 0.12), sh.cel || 0), sx = sd * w * 0.55, sy = -h * 0.84;
    const ex = sx + Math.sin(ang) * h * 0.14, ey = sy + Math.cos(ang) * h * 0.14, hx2 = ex + Math.sin(ang * 1.3) * h * 0.15, hy2 = ey + Math.cos(ang * 1.3) * h * 0.15;
    limb(sx, sy, ex, ey, w * 0.27, J); limb(ex, ey, hx2, hy2, w * 0.2, shooter.skin);
    ctx.fillStyle = B; ctx.beginPath(); ctx.arc(lerp(sx, ex, 0.85), lerp(sy, ey, 0.85), w * 0.13, 0, 7); ctx.fill();
  }
  // maillot : volume, bande, plis
  const g = ctx.createLinearGradient(-w * 0.6, 0, w * 0.6, 0); g.addColorStop(0, shade(J, -0.35)); g.addColorStop(0.4, shade(J, 0.12)); g.addColorStop(1, shade(J, -0.4));
  ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-w * 0.6, -h * 0.85); ctx.quadraticCurveTo(0, -h * 0.9, w * 0.6, -h * 0.85); ctx.lineTo(w * 0.52, -h * 0.54); ctx.quadraticCurveTo(0, -h * 0.52, -w * 0.52, -h * 0.54); ctx.closePath(); ctx.fill();
  ctx.save(); ctx.clip(); ctx.fillStyle = B; ctx.fillRect(-w * 0.14, -h * 0.9, w * 0.28, h * 0.4);
  ctx.strokeStyle = 'rgba(0,0,0,.12)'; ctx.lineWidth = w * 0.03; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(-w * 0.4 + i * w * 0.25, -h * 0.6); ctx.quadraticCurveTo(-w * 0.3 + i * w * 0.25, -h * 0.7, -w * 0.35 + i * w * 0.27, -h * 0.8); ctx.stroke(); }
  ctx.restore();
  ctx.fillStyle = shade(J, -0.3); ctx.beginPath(); ctx.ellipse(0, -h * 0.865, w * 0.2, w * 0.06, 0, 0, 7); ctx.fill();
  // nom et numéro dans le dos
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  let fs = h * 0.05; ctx.font = `900 ${fs}px Arial Black, Impact, sans-serif`;
  const nm = sh.name.toUpperCase().slice(0, 12), tw = ctx.measureText(nm).width; if (tw > w * 0.9) { fs *= w * 0.9 / tw; ctx.font = `900 ${fs}px Arial Black, Impact, sans-serif`; }
  ctx.fillStyle = T.texte; ctx.fillText(nm, 0, -h * 0.815);
  ctx.font = `900 ${h * 0.15}px Arial Black, Impact, sans-serif`; ctx.lineWidth = h * 0.012; ctx.strokeStyle = shade(T.texte === '#ffffff' ? '#000000' : '#ffffff', 0); ctx.strokeText(String(sh.num), 0, -h * 0.685); ctx.fillText(String(sh.num), 0, -h * 0.685);
  // nuque, tête, cheveux
  ctx.fillStyle = shooter.skin; ctx.fillRect(-w * 0.1, -h * 0.9, w * 0.2, h * 0.04);
  for (const sd of [-1, 1]) { ctx.fillStyle = shade(shooter.skin, -0.15); ctx.beginPath(); ctx.ellipse(sd * w * 0.27, -h * 0.93, w * 0.06, w * 0.09, 0, 0, 7); ctx.fill(); }
  ctx.fillStyle = shooter.skin; ctx.beginPath(); ctx.arc(0, -h * 0.94, w * 0.27, 0, 7); ctx.fill();
  const hg = ctx.createLinearGradient(0, -h * 1.02, 0, -h * 0.9); hg.addColorStop(0, shade(shooter.hair, 0.3)); hg.addColorStop(1, shooter.hair);
  ctx.save(); ctx.beginPath(); ctx.rect(-w, -h * 1.2, w * 2, h * (1.2 - (shooter.style === 1 ? 0.905 : 0.913))); ctx.clip();
  ctx.fillStyle = hg; ctx.globalAlpha = shooter.style === 2 ? 0.7 : 1;
  ctx.beginPath(); ctx.arc(0, -h * (shooter.style === 1 ? 0.955 : 0.945), w * (shooter.style === 1 ? 0.34 : 0.29), 0, 7); ctx.fill();
  ctx.globalAlpha = 0.35; ctx.strokeStyle = shade(shooter.hair, -0.5); ctx.lineWidth = Math.max(1, w * 0.012);
  for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(i * w * 0.07, -h * 0.99); ctx.quadraticCurveTo(i * w * 0.09, -h * 0.955, i * w * 0.08, -h * 0.918); ctx.stroke(); }
  ctx.globalAlpha = 1;
  if (shooter.style === 0) { const fg = ctx.createLinearGradient(0, -h * 0.935, 0, -h * 0.913); fg.addColorStop(0, 'rgba(0,0,0,0)'); fg.addColorStop(1, rgba(shooter.skin, 0.7)); ctx.fillStyle = fg; ctx.fillRect(-w * 0.3, -h * 0.935, w * 0.6, h * 0.023); }
  ctx.restore();
  ctx.restore();
}
function drawKeeper(t) {
  const T = TEAMS[keeperP.team], s = P(gk.x, 0, gk.z); if (!s) return;
  const h = 1.9 * s.k, w = h * 0.38, J = T.gardien || '#1fae5b', J2 = shade(J, -0.35);
  softShadows(gk.x, gk.z, w * 1.3, s.k);
  ctx.save();
  const lift = gk.dive * (gk.hi ? 0.9 : 0.35) * s.k, crouch = gk.dive ? 0 : 0.06 + Math.abs(Math.sin(t * 5)) * 0.02;
  ctx.translate(s.x + gk.dir * gk.dive * w * 0.2, s.y - lift);
  ctx.rotate(gk.dir * gk.dive * (gk.hi ? 0.95 : 1.2));
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // jambes fléchies (position d'attente)
  for (const sd of [-1, 1]) {
    const hx = sd * w * 0.26, hy = -h * (0.47 - crouch), kx = sd * w * (0.42 + crouch * 2), ky = -h * 0.24, fx = sd * w * 0.36, fy = 0;
    limb(hx, hy, kx, ky, w * 0.3, '#222');
    limb(kx, ky, fx, fy - w * 0.05, w * 0.27, '#2a2a2a');
    ctx.strokeStyle = J; ctx.lineWidth = w * 0.28; ctx.beginPath(); ctx.moveTo(lerp(kx, fx, 0.1), lerp(ky, fy, 0.1)); ctx.lineTo(lerp(kx, fx, 0.2), lerp(ky, fy, 0.2)); ctx.stroke();
    ctx.fillStyle = keeperP.boot; ctx.beginPath(); ctx.ellipse(fx, fy, w * 0.17, w * 0.11, 0, 0, 7); ctx.fill();
  }
  ctx.fillStyle = '#1f1f24'; ctx.beginPath(); ctx.roundRect(-w * 0.52, -h * (0.58 - crouch), w * 1.04, h * 0.15, w * 0.12); ctx.fill();
  // bras et gants
  const reachAng = gk.dive > 0 ? 2.75 : lerp(0.95 + Math.sin(t * 5) * 0.06, 2.85 + Math.sin(t * 11) * 0.12, gk.cel || 0);
  for (const sd of [-1, 1]) {
    const sx = sd * w * 0.56, sy = -h * (0.86 - crouch), ang = -sd * reachAng;
    const ex = sx + Math.sin(-ang) * h * 0.15, ey = sy + Math.cos(ang) * h * 0.15, hx2 = ex + Math.sin(-ang) * h * 0.14, hy2 = ey + Math.cos(ang) * h * 0.14;
    limb(sx, sy, ex, ey, w * 0.27, J); limb(ex, ey, hx2, hy2, w * 0.24, J2);
    const gg = ctx.createRadialGradient(hx2 - w * 0.05, hy2 - w * 0.05, 0, hx2, hy2, w * 0.22); gg.addColorStop(0, '#ffffff'); gg.addColorStop(1, '#c9ced6');
    ctx.fillStyle = gg; ctx.beginPath(); ctx.ellipse(hx2, hy2, w * 0.2, w * 0.24, ang, 0, 7); ctx.fill();
    ctx.fillStyle = T.pal.dark; ctx.fillRect(hx2 - w * 0.16, hy2 + w * 0.05, w * 0.32, w * 0.07);
  }
  // maillot à motifs
  const g = ctx.createLinearGradient(-w * 0.6, 0, w * 0.6, 0); g.addColorStop(0, shade(J, -0.3)); g.addColorStop(0.45, shade(J, 0.15)); g.addColorStop(1, shade(J, -0.35));
  ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-w * 0.58, -h * (0.88 - crouch), w * 1.16, h * 0.35, w * 0.26); ctx.fill();
  ctx.save(); ctx.clip(); ctx.strokeStyle = 'rgba(0,0,0,.14)'; ctx.lineWidth = w * 0.09; for (let i = -3; i <= 3; i++) { ctx.beginPath(); ctx.moveTo(i * w * 0.3, -h * 0.9); ctx.lineTo(i * w * 0.3 + w * 0.5, -h * 0.5); ctx.stroke(); } ctx.restore();
  ctx.fillStyle = '#111'; ctx.font = `900 ${h * 0.12}px Arial Black, Impact, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('1', w * 0.25, -h * (0.78 - crouch));
  ctx.fillStyle = J2; ctx.beginPath(); ctx.ellipse(0, -h * (0.875 - crouch), w * 0.2, w * 0.06, 0, 0, 7); ctx.fill();
  // visage
  const hy = -h * (0.95 - crouch);
  ctx.fillStyle = keeperP.skin; ctx.beginPath(); ctx.arc(0, hy, w * 0.28, 0, 7); ctx.fill();
  ctx.fillStyle = keeperP.hair; ctx.beginPath(); ctx.arc(0, hy - w * 0.03, w * 0.29, Math.PI * 1.08, Math.PI * 1.92); ctx.fill();
  ctx.fillStyle = '#111'; for (const sd of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sd * w * 0.1, hy, w * 0.035, w * 0.045, 0, 0, 7); ctx.fill(); }
  ctx.strokeStyle = shade(keeperP.hair, -0.2); ctx.lineWidth = w * 0.04; for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sd * w * 0.04, hy - w * 0.08); ctx.lineTo(sd * w * 0.17, hy - w * 0.1); ctx.stroke(); }
  ctx.strokeStyle = shade(keeperP.skin, -0.35); ctx.lineWidth = w * 0.03; ctx.beginPath(); ctx.moveTo(-w * 0.07, hy + w * 0.13); ctx.lineTo(w * 0.07, hy + w * 0.13); ctx.stroke();
  ctx.restore();
}
function drawBall() {
  if (!ball.vis) return;
  for (let i = 1; i < trail.length; i++) { const a = P(...trail[i - 1]), b = P(...trail[i]); if (!a || !b) continue; ctx.strokeStyle = `rgba(255,255,255,${i / trail.length * 0.5})`; ctx.lineWidth = i / trail.length * 0.2 * b.k; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  const g = P(ball.x, 0.005, ball.z), s = P(ball.x, ball.y, ball.z); if (!g || !s) return;
  const r = 0.11 * s.k * 1.25;
  ctx.fillStyle = `rgba(0,0,0,${clamp(0.45 - ball.y * 0.12, 0.1, 0.45)})`; ctx.beginPath(); ctx.ellipse(g.x + r * 0.2, g.y, r * 1.15, r * 0.35, 0, 0, 7); ctx.fill();
  const gr = ctx.createRadialGradient(s.x - r * 0.35, s.y - r * 0.4, r * 0.05, s.x, s.y, r * 1.05); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.7, '#e6e9ee'); gr.addColorStop(1, '#9aa1ab');
  ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, 7); ctx.fill();
  ctx.save(); ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, 7); ctx.clip();
  const pent = (cx, cy, rr, rot) => { ctx.beginPath(); for (let i = 0; i < 5; i++) { const a = rot + i * 1.2566; ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); };
  ctx.fillStyle = '#1c2028';
  pent(s.x + Math.cos(ball.spin) * r * 0.15, s.y + Math.sin(ball.spin) * r * 0.1, r * 0.3, ball.spin);
  for (let i = 0; i < 5; i++) { const a = ball.spin + i * 1.2566; pent(s.x + Math.cos(a) * r * 0.82, s.y + Math.sin(a) * r * 0.82, r * 0.26, a + Math.PI); }
  ctx.strokeStyle = 'rgba(40,40,50,.35)'; ctx.lineWidth = Math.max(0.6, r * 0.05);
  for (let i = 0; i < 5; i++) { const a = ball.spin + i * 1.2566; ctx.beginPath(); ctx.moveTo(s.x + Math.cos(a) * r * 0.3, s.y + Math.sin(a) * r * 0.3); ctx.lineTo(s.x + Math.cos(a) * r * 0.6, s.y + Math.sin(a) * r * 0.6); ctx.stroke(); }
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.beginPath(); ctx.ellipse(s.x - r * 0.38, s.y - r * 0.42, r * 0.22, r * 0.13, -0.6, 0, 7); ctx.fill();
}
let netBulge = 0, netX = 0, netY = 1;
function post(pts, lw) {
  line3(ctx, pts, '#9aa2ad', lw * 1.15);
  line3(ctx, pts, '#f6f8fb', lw * 0.85);
  line3(ctx, pts.map(([x, y, z]) => [x - 0.03, y + 0.03, z]), 'rgba(255,255,255,.95)', lw * 0.3);
}
function drawGoal(front) {
  const x0 = -GW / 2, x1 = GW / 2, D = 2.2;
  const bz = (x, y) => D * (0.55 + 0.45 * (1 - y / GH)) + netBulge * 1.1 * (0.65 + 0.35 * Math.cos((1 - netBulge) * 22)) * Math.exp(-((x - netX) ** 2 + (y - netY) ** 2) / 2.2);
  if (!front) {
    // ombre du filet + filet en losanges
    quad(ctx, [[x0, 0.007, 0], [x1, 0.007, 0], [x1, 0.007, D], [x0, 0.007, D]], 'rgba(0,0,0,.18)');
    const nl = (pts, a) => line3(ctx, pts, `rgba(255,255,255,${a})`, 1.3);
    for (let i = -10; i <= 28; i++) {
      const p1 = [], p2 = [];
      for (let j = 0; j <= 10; j++) { const y = GH * j / 10, xa = x0 + (i + j * 0.5) * GW / 18, xb = x0 + (i - j * 0.5 + 9) * GW / 18; if (xa >= x0 && xa <= x1) p1.push([xa, y, bz(xa, y)]); if (xb >= x0 && xb <= x1) p2.push([xb, y, bz(xb, y)]); }
      if (p1.length > 1) nl(p1, 0.38); if (p2.length > 1) nl(p2, 0.38);
    }
    for (const x of [x0, x1]) for (let j = 0; j <= 10; j++) { const y = GH * j / 10; nl([[x, y, 0], [x, y, bz(x, y)]], 0.3); }
    for (let i = 0; i <= 18; i++) { const x = lerp(x0, x1, i / 18); nl([[x, GH, 0], [x, GH, bz(x, GH)]], 0.3); }
    // armature arrière
    const fr = (pts) => line3(ctx, pts, 'rgba(225,230,236,.85)', 3);
    fr([[x0, GH, 0], [x0, GH * 0.75, D * 0.7], [x0, 0, D]]); fr([[x1, GH, 0], [x1, GH * 0.75, D * 0.7], [x1, 0, D]]); fr([[x0, 0, D], [x1, 0, D]]);
    return;
  }
  const lw = 0.12 * P(0, 0, 0).k;
  post([[x0, 0, 0], [x0, GH, 0]], lw); post([[x1, 0, 0], [x1, GH, 0]], lw); post([[x0, GH, 0], [x1, GH, 0]], lw);
}

// ---------------------------------------------------------- détails supplémentaires : photographes, arbitres, mottes de gazon
const PHOTOGS = [];
(function placePhotogs() {
  const r = mulberry(31);
  for (const sd of [-1, 1]) for (let i = 0; i < 6; i++) PHOTOGS.push({ x: sd * (4.9 + i * 1.45 + r() * 0.3), z: 3.4 + r() * 1.8, skin: SKINS[r() * 5 | 0], hair: HAIR[r() * 5 | 0], bib: r() < 0.5 ? '#ff7a1a' : '#c8ff2e', white: r() < 0.6, hat: r() < 0.3, fl: 0, delay: 0, ph: r() * 6 });
  PHOTOGS.sort((a, b) => b.z - a.z);
})();
function photoFlash(n, spread) { for (let i = 0; i < n; i++) { const p = PHOTOGS[Math.random() * PHOTOGS.length | 0]; p.delay = rand(0.01, spread || 0.5); } }
function drawPhotog(p, t) {
  const q = P(p.x, 0, p.z); if (!q) return;
  const s = q.k, x = q.x, y = q.y, bob = Math.sin(t * 1.3 + p.ph) * s * 0.01;
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(x, y, s * 0.42, s * 0.1, 0, 0, 7); ctx.fill();
  ctx.lineCap = 'round';
  // jambes (un genou à terre)
  limb(x - s * 0.12, y - s * 0.5, x - s * 0.2, y - s * 0.05, s * 0.15, '#2a2f3a');
  limb(x + s * 0.12, y - s * 0.5, x + s * 0.3, y - s * 0.3, s * 0.15, '#2a2f3a');
  limb(x + s * 0.3, y - s * 0.3, x + s * 0.28, y - s * 0.02, s * 0.13, '#2a2f3a');
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.ellipse(x + s * 0.3, y, s * 0.09, s * 0.04, 0, 0, 7); ctx.fill();
  // monopode
  ctx.strokeStyle = '#3a3f48'; ctx.lineWidth = Math.max(1, s * 0.025); ctx.beginPath(); ctx.moveTo(x - s * 0.02, y - s * 0.95 + bob); ctx.lineTo(x - s * 0.06, y); ctx.stroke();
  // veste + chasuble
  const jy = y - s * 1.02 + bob;
  ctx.fillStyle = '#1d222c'; ctx.beginPath(); ctx.roundRect(x - s * 0.27, jy, s * 0.54, s * 0.52, s * 0.12); ctx.fill();
  const bg2 = ctx.createLinearGradient(x - s * 0.22, 0, x + s * 0.22, 0); bg2.addColorStop(0, shade(p.bib, -0.3)); bg2.addColorStop(0.5, p.bib); bg2.addColorStop(1, shade(p.bib, -0.35));
  ctx.fillStyle = bg2; ctx.beginPath(); ctx.roundRect(x - s * 0.21, jy + s * 0.06, s * 0.42, s * 0.4, s * 0.06); ctx.fill();
  if (s > 50) { ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.font = `900 ${s * 0.075}px Arial Black, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('PHOTO', x, jy + s * 0.3); }
  // tête
  const hy = jy - s * 0.13;
  ctx.fillStyle = p.skin; ctx.beginPath(); ctx.arc(x, hy, s * 0.12, 0, 7); ctx.fill();
  ctx.fillStyle = p.hat ? '#1a1a1a' : p.hair; ctx.beginPath(); ctx.arc(x, hy - s * 0.02, s * 0.125, Math.PI, Math.PI * 2); ctx.fill();
  if (p.hat) { ctx.fillRect(x - s * 0.17, hy - s * 0.03, s * 0.18, s * 0.03); }
  // mains + boîtier + objectif tourné vers le tireur
  const cy2 = hy + s * 0.02;
  ctx.fillStyle = p.skin; for (const sd of [-1, 1]) { ctx.beginPath(); ctx.arc(x + sd * s * 0.14, cy2 + s * 0.05, s * 0.045, 0, 7); ctx.fill(); }
  ctx.fillStyle = '#121418'; ctx.beginPath(); ctx.roundRect(x - s * 0.13, cy2 - s * 0.07, s * 0.26, s * 0.15, s * 0.03); ctx.fill();
  const lr = s * 0.085;
  ctx.fillStyle = p.white ? '#e9e6dd' : '#202329'; ctx.beginPath(); ctx.arc(x, cy2 + s * 0.01, lr, 0, 7); ctx.fill();
  if (p.white) { ctx.fillStyle = '#c0281e'; ctx.beginPath(); ctx.arc(x, cy2 + s * 0.01, lr * 0.92, 0, 7); ctx.fill(); ctx.fillStyle = '#e9e6dd'; ctx.beginPath(); ctx.arc(x, cy2 + s * 0.01, lr * 0.86, 0, 7); ctx.fill(); }
  ctx.fillStyle = '#0a0c10'; ctx.beginPath(); ctx.arc(x, cy2 + s * 0.01, lr * 0.68, 0, 7); ctx.fill();
  const lg = ctx.createRadialGradient(x - lr * 0.2, cy2 - lr * 0.2, 0, x, cy2, lr * 0.6); lg.addColorStop(0, 'rgba(140,170,255,.85)'); lg.addColorStop(0.5, 'rgba(60,40,120,.6)'); lg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(x, cy2 + s * 0.01, lr * 0.6, 0, 7); ctx.fill();
  // flash
  if (p.fl > 0) { const a = p.fl / 0.12; glow(x, cy2 - s * 0.12, s * 1.6, '#eef4ff', 0.9 * a); glow(x, cy2 - s * 0.12, s * 0.25, '#ffffff', a); }
}
// arbitre et arbitre assistant (vus de face)
const REF = { x: 3.1, z: -6.2, flag: false }, AR = { x: 5.7, z: 0.1, flag: true };
function drawOfficial(o, t) {
  const s0 = P(o.x, 0, o.z); if (!s0) return;
  const h = 1.82 * s0.k, w = h * 0.34, shirt = '#e8f43a', dark = '#111318', skin = o.flag ? '#c68a5e' : '#e0b088';
  softShadows(o.x, o.z, w * 1.1, s0.k);
  ctx.save(); ctx.translate(s0.x, s0.y); ctx.lineCap = 'round';
  const br = Math.sin(t * 1.6 + o.x) * h * 0.004;
  for (const sd of [-1, 1]) {
    limb(sd * w * 0.2, -h * 0.46, sd * w * 0.26, -h * 0.24, w * 0.29, skin);
    limb(sd * w * 0.26, -h * 0.24, sd * w * 0.24, -h * 0.02, w * 0.26, dark);
    ctx.strokeStyle = shirt; ctx.lineWidth = w * 0.27; ctx.beginPath(); ctx.moveTo(sd * w * 0.258, -h * 0.215); ctx.lineTo(sd * w * 0.256, -h * 0.2); ctx.stroke();
    ctx.fillStyle = '#050505'; ctx.beginPath(); ctx.ellipse(sd * w * 0.25, 0, w * 0.17, w * 0.1, 0, 0, 7); ctx.fill();
  }
  ctx.fillStyle = dark; ctx.beginPath(); ctx.roundRect(-w * 0.48, -h * 0.56, w * 0.96, h * 0.13, w * 0.1); ctx.fill();
  // bras : sifflet levé juste avant le tir, drapeau pour l'assistant
  const whistle = !o.flag && state === 'countdown' && PEN.compteARebours - stateT < 1.1;
  for (const sd of [-1, 1]) {
    const sx = sd * w * 0.5, sy = -h * 0.82 + br;
    let ex, ey, hx, hy;
    if (whistle && sd === 1) { ex = sx + w * 0.25; ey = sy + h * 0.1; hx = w * 0.12; hy = -h * 0.91; }
    else { ex = sx + sd * w * 0.12; ey = sy + h * 0.15; hx = ex + sd * w * 0.04; hy = ey + h * 0.14; }
    limb(sx, sy, ex, ey, w * 0.25, shirt); limb(ex, ey, hx, hy, w * 0.2, skin);
    if (o.flag && sd === 1) {
      ctx.strokeStyle = '#ddd'; ctx.lineWidth = w * 0.05; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + w * 0.05, hy + h * 0.2); ctx.stroke();
      const wv = Math.sin(t * 3) * w * 0.05;
      ctx.fillStyle = '#ff2d2d'; ctx.fillRect(hx + w * 0.05, hy + h * 0.05 + wv, w * 0.42, h * 0.07);
      ctx.fillStyle = '#ffd60a'; ctx.fillRect(hx + w * 0.05, hy + h * 0.05 + wv, w * 0.21, h * 0.035); ctx.fillRect(hx + w * 0.26, hy + h * 0.085 + wv, w * 0.21, h * 0.035);
    }
  }
  const g = ctx.createLinearGradient(-w * 0.55, 0, w * 0.55, 0); g.addColorStop(0, shade(shirt, -0.35)); g.addColorStop(0.45, shade(shirt, 0.1)); g.addColorStop(1, shade(shirt, -0.4));
  ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-w * 0.55, -h * 0.86 + br, w * 1.1, h * 0.33, w * 0.2); ctx.fill();
  ctx.fillStyle = dark; ctx.fillRect(-w * 0.55, -h * 0.75 + br, w * 1.1, h * 0.012); ctx.beginPath(); ctx.moveTo(-w * 0.16, -h * 0.86 + br); ctx.lineTo(0, -h * 0.8 + br); ctx.lineTo(w * 0.16, -h * 0.86 + br); ctx.fill();
  ctx.fillStyle = '#7a7f88'; ctx.fillRect(-w * 0.32, -h * 0.79 + br, w * 0.14, w * 0.14);
  const hy = -h * 0.93 + br;
  ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(0, hy, w * 0.26, 0, 7); ctx.fill();
  ctx.fillStyle = '#1b1410'; ctx.beginPath(); ctx.arc(0, hy - w * 0.04, w * 0.265, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();
  ctx.fillStyle = '#111'; for (const sd of [-1, 1]) { ctx.beginPath(); ctx.arc(sd * w * 0.09, hy, w * 0.03, 0, 7); ctx.fill(); }
  if (whistle) { ctx.fillStyle = '#c9ccd2'; ctx.beginPath(); ctx.ellipse(w * 0.02, hy + w * 0.13, w * 0.07, w * 0.04, 0, 0, 7); ctx.fill(); }
  else { ctx.strokeStyle = shade(skin, -0.35); ctx.lineWidth = w * 0.03; ctx.beginPath(); ctx.moveTo(-w * 0.06, hy + w * 0.13); ctx.lineTo(w * 0.06, hy + w * 0.13); ctx.stroke(); }
  ctx.restore();
}
// mottes de gazon et poussière (frappe, plongeon)
const bits = [];
function turf(x, z, n, dir, up) {
  for (let i = 0; i < n; i++) bits.push({ x: x + rand(-0.1, 0.1), y: 0.03, z: z + rand(-0.1, 0.1), vx: rand(-1.2, 1.2) + (dir || 0) * rand(0.5, 2), vy: rand(1, up || 3), vz: rand(0.5, 3), r: rand(0.015, 0.045), c: Math.random() < 0.55 ? '#3f8f3a' : Math.random() < 0.6 ? '#6b5236' : '#2c6a2a', life: rand(0.8, 1.4), t: 0, rot: rand(0, 6) });
  for (let i = 0; i < n / 2; i++) smoke.push({ x: x + rand(-0.2, 0.2), y: 0.15, z, vx: rand(-0.4, 0.4), vy: rand(0.1, 0.4), vz: 0, r: rand(0.15, 0.3), t: 0, life: rand(0.6, 1.1), col: '#b8a27a', flare: false, g: 0.45 });
}
function updateBits(dt) {
  for (const b of bits) { b.t += dt; b.vy -= 9.8 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.rot += dt * 9; if (b.y < 0.005) { b.y = 0.005; b.vy *= -0.25; b.vx *= 0.5; b.vz *= 0.5; } }
  for (let i = bits.length - 1; i >= 0; i--) if (bits[i].t > bits[i].life) bits.splice(i, 1);
  for (const p of PHOTOGS) { if (p.delay > 0) { p.delay -= dt; if (p.delay <= 0) p.fl = 0.12; } p.fl = Math.max(0, p.fl - dt); }
}
function drawBits() {
  for (const b of bits) { const p = P(b.x, b.y, b.z); if (!p) continue; const r = Math.max(1, b.r * p.k); ctx.fillStyle = b.c; ctx.globalAlpha = clamp((b.life - b.t) * 3, 0, 1); ctx.beginPath(); ctx.ellipse(p.x, p.y, r, r * 0.6, b.rot, 0, 7); ctx.fill(); }
  ctx.globalAlpha = 1;
}
// grain d'image (rendu « caméra télé »)
const grainCv = mk(256, 256);
(function () { const g = grainCv.getContext('2d'), id = g.createImageData(256, 256); for (let i = 0; i < id.data.length; i += 4) { const v = Math.random() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; } g.putImageData(id, 0, 0); })();
const grainPat = ctx.createPattern(grainCv, 'repeat');
function drawGrain() { ctx.save(); ctx.globalAlpha = 0.06; ctx.globalCompositeOperation = 'overlay'; ctx.translate(Math.random() * 256 | 0, Math.random() * 256 | 0); ctx.fillStyle = grainPat; ctx.fillRect(-256, -256, VW + 256, VH + 256); ctx.restore(); }
let slowZoom = 0;

// ---------------------------------------------------------- état de la séance
let score = { A: 0, B: 0 }, pts = { A: 0, B: 0 }, hist = { A: [], B: [] }, series = { A: 0, B: 0 };
const SERIES_KEY = 'pen_series_' + TEAMS.A.court + '_' + TEAMS.B.court;
try { const s = JSON.parse(localStorage.getItem(SERIES_KEY) || 'null'); if (s) series = s; } catch (e) { /* rien */ }
let state = 'idle', stateT = 0, queue = [], cur = null, lastTaker = { A: null, B: null };
let keeperBonus = 0;
const donors = { A: new Map(), B: new Map() }, userTeam = new Map(), chatCool = new Map(), likeAcc = new Map();
const el = { sA: $('scoreA'), sB: $('scoreB'), fA: $('fillA'), fB: $('fillB'), lA: $('labA'), lB: $('labB'), gA: $('gA'), gB: $('gB'), feed: $('feed'), ann: $('ann'), annBig: $('annBig'), annSmall: $('annSmall'), flash: $('flash'), series: $('seriesTxt'), status: $('status') };
$('nameA').textContent = TEAMS.A.nom; $('nameB').textContent = TEAMS.B.nom;
for (const t of ['A', 'B']) { const n = TEAMS[t].nom.length; $('name' + t).style.fontSize = n <= 7 ? '48px' : n <= 10 ? '38px' : n <= 13 ? '32px' : '26px'; $('badge' + t).style.fontSize = TEAMS[t].court.length <= 3 ? '30px' : '22px'; }
$('badgeA').textContent = TEAMS.A.court; $('badgeB').textContent = TEAMS.B.court;
$('legTitleA').textContent = TEAMS.A.nom; $('legTitleB').textContent = TEAMS.B.nom;
$('goal').textContent = TO_WIN;
function renderSeries() { el.series.textContent = `SÉANCES GAGNÉES : ${TEAMS.A.court} ${series.A} – ${series.B} ${TEAMS.B.court}`; }
function renderHist() {
  for (const t of ['A', 'B']) {
    const h = hist[t].slice(-6), n = Math.max(5, h.length);
    let html = ''; for (let i = 0; i < n; i++) { const v = h[i]; html += `<div class="hdot ${v === 1 ? 'g' : v === 0 ? 'm' : ''}">${v === 1 ? '✓' : v === 0 ? '✕' : ''}</div>`; }
    $('hist' + t).innerHTML = html;
  }
}
function renderGauges() {
  for (const t of ['A', 'B']) {
    const v = Math.min(pts[t], PER_SHOT), q = queue.filter(x => x === t).length;
    el['f' + t].style.width = `${v / PER_SHOT * 100}%`;
    el['l' + t].textContent = `${TEAMS[t].court}  ${Math.floor(v)} / ${PER_SHOT}` + (q ? `  (+${q} tir${q > 1 ? 's' : ''})` : '');
    el['g' + t].classList.toggle('hot', v >= PER_SHOT * 0.8);
  }
  el.sA.textContent = score.A; el.sB.textContent = score.B;
}
renderSeries(); renderHist();

// cadeaux : images et prix réels (partagés avec le jeu de base)
let GIFT_INFO = {};
try { GIFT_INFO = JSON.parse(localStorage.getItem('foot_gifts') || '{}') || {}; } catch (e) { GIFT_INFO = {}; }
const giftKey = (n) => String(n || '').toLowerCase().trim();
function learnGift(name, image, coins) {
  const k = giftKey(name); if (!k) return false;
  const old = GIFT_INFO[k] || {}, nu = { image: image || old.image || '', coins: coins || old.coins || 0 };
  if (nu.image === old.image && nu.coins === old.coins) return false;
  GIFT_INFO[k] = nu; try { localStorage.setItem('foot_gifts', JSON.stringify(GIFT_INFO)); } catch (e) { /* rien */ }
  return true;
}
const giftCoins = (g) => (GIFT_INFO[giftKey(g.nom)] || {}).coins || g.pieces || 1;
function renderLegend() {
  for (const t of ['A', 'B']) {
    const list = $('legList' + t); list.innerHTML = '';
    for (const g of GIFTS.filter(g => g.equipe === t).sort((a, b) => giftCoins(a) - giftCoins(b))) {
      const info = GIFT_INFO[giftKey(g.nom)] || {}, img = g.image || info.image, c = giftCoins(g);
      const d = document.createElement('div'); d.className = 'li';
      d.innerHTML = `<div class="ic">${img ? `<img src="${esc(img)}" alt="">` : esc(g.icone || '🎁')}</div><div class="nm">${esc(g.nom)}<span class="co">🪙 ${c} pièce${c > 1 ? 's' : ''}</span></div><div class="pt">+${g.points || c}</div>`;
      list.appendChild(d);
    }
  }
}
renderLegend();
function renderDonors() {
  for (const t of ['A', 'B']) {
    const top = [...donors[t].values()].sort((a, b) => b.c - a.c).slice(0, 3);
    $('don' + t).innerHTML = top.length ? '🏆 ' + top.map((d, i) => `${['🥇', '🥈', '🥉'][i]} ${esc(d.n)} <b>${fmt(d.c)}</b>`).join('<br>') : '🏆 Meilleurs supporters…';
  }
}
renderDonors();
function feed(html) {
  const li = document.createElement('li'); li.innerHTML = html;
  el.feed.insertBefore(li, el.feed.firstChild);
  while (el.feed.children.length > 5) el.feed.removeChild(el.feed.lastChild);
  setTimeout(() => { li.style.opacity = '0'; setTimeout(() => li.remove(), 1000); }, 8000);
}
let annT = 0;
function announce(big, small, color, ms) { el.annBig.textContent = big; el.annSmall.textContent = small || ''; el.annBig.style.color = color || '#fff'; el.ann.classList.add('on'); clearTimeout(annT); annT = setTimeout(() => el.ann.classList.remove('on'), ms || 2500); }
function flash(col) { el.flash.style.transition = 'none'; el.flash.style.background = `radial-gradient(circle at 50% 50%, ${rgba(col, 0.55)}, transparent 70%)`; el.flash.style.opacity = '1'; requestAnimationFrame(() => { el.flash.style.transition = 'opacity .8s'; el.flash.style.opacity = '0'; }); }
const tname = (t) => `<span class="t${t.toLowerCase()}">${esc(TEAMS[t].court)}</span>`;

// règles du mode penalty
const KA = TEAMS.A.motsCles[0].toUpperCase(), KB = TEAMS.B.motsCles[0].toUpperCase();
const HINTS = [
  `🎯 MODE PENALTY : ${PER_SHOT} pièces = 1 tir au but pour ton équipe`,
  `🧤 Pendant le compte à rebours, l'équipe adverse aide son gardien avec ses cadeaux`,
  `🏆 Premier à ${TO_WIN} penaltys réussis gagne la séance`,
  `💬 Écris ${KA} ou ${KB} dans le chat = +${(C.chat || {}).points || 1} point gratuit`,
  `👕 Ton pseudo s'affiche dans le dos du tireur !`,
];
let hintI = 0; $('hintTxt').textContent = HINTS[hintI++];
setInterval(() => { const e = $('hintTxt'); e.classList.add('out'); setTimeout(() => { e.textContent = HINTS[hintI++ % HINTS.length]; e.classList.remove('out'); }, 400); }, 4500);
$('rulesList').innerHTML = [
  ['🎁', `Choisis ton camp : <span class="ca">${esc(TEAMS.A.nom)}</span> ou <span class="cb">${esc(TEAMS.B.nom)}</span>`],
  ['🎯', `<span class="y">${PER_SHOT} pièces = 1 tir au but</span> pour ton équipe`],
  ['🧤', `Pendant le compte à rebours, les cadeaux de l'autre équipe <span class="y">aident son gardien</span>`],
  ['🏆', `Premier à <span class="y">${TO_WIN} penaltys réussis</span> !`],
  ['💬', `Gratuit : écris <span class="ca">${KA}</span> ou <span class="cb">${KB}</span> dans le chat, et like le live`],
].map(([i, t]) => `<div class="r"><i>${i}</i><div>${t}</div></div>`).join('');
$('rules').querySelector('h2').textContent = 'MODE PENALTY';
let rulesT = 0;
function showRules(ms) { const e = $('rules'); e.classList.add('on'); clearTimeout(rulesT); rulesT = setTimeout(() => e.classList.remove('on'), ms || 6000); }
setTimeout(() => showRules(7000), 800);
setInterval(() => { if (state === 'idle') showRules(6000); }, 75000);

// ---------------------------------------------------------- séquence d'un tir
function addPoints(t, n, who) {
  if (!(n > 0)) return;
  pts[t] += n;
  if (who) lastTaker[t] = who;
  if (state === 'countdown' && cur && t !== cur.team) {
    keeperBonus = Math.min(PEN.bonusGardienMax, keeperBonus + n * PEN.bonusGardienParPiece);
    renderKB();
  }
  while (pts[t] >= PER_SHOT) { pts[t] -= PER_SHOT; queue.push(t); }
  renderGauges();
}
function renderKB() {
  const pct = Math.round(keeperBonus * 100);
  $('kbTxt').textContent = `🧤 Aide au gardien : +${pct} %`;
  $('kbFill').style.width = `${keeperBonus / PEN.bonusGardienMax * 100}%`;
}
function nextShot() {
  // alterne si les deux équipes ont des tirs en attente
  let i = 0;
  if (cur && queue.length > 1) { const j = queue.findIndex(x => x !== cur.team); if (j >= 0) i = j; }
  const t = queue.splice(i, 1)[0];
  cur = { team: t, name: lastTaker[t] || TEAMS[t].court, num: [7, 9, 10, 11, 19, 21, 23][Math.random() * 7 | 0] };
  shooter = person(t, false); keeperP = person(OPP(t), true);
  sh.name = cur.name; sh.num = cur.num; sh.x = -1.1; sh.z = SPOT - 2.6; sh.kick = 0; sh.moving = false;
  ball.x = 0; ball.y = 0.11; ball.z = SPOT; ball.vis = true; trail.length = 0;
  gk.x = 0; gk.dive = 0; gk.dir = 0; gk.hi = 0; gk.catchT = 0; netBulge = 0;
  keeperBonus = 0; renderKB();
  $('turnWho').textContent = `TIR DE ${TEAMS[t].nom}`;
  $('turnWho').style.borderColor = TEAMS[t].pal.light;
  $('kbHint').textContent = `Supporters de ${TEAMS[OPP(t)].nom} : envoyez des cadeaux pour aider votre gardien !`;
  $('turn').classList.add('on'); $('rules').classList.remove('on');
  state = 'countdown'; stateT = 0;
  renderGauges();
}
function decideShot() {
  const chance = clamp(PEN.chanceBut - keeperBonus, 0.05, 0.98), r = Math.random();
  const side = Math.random() < 0.5 ? -1 : 1;
  if (r < chance) {
    // but : le gardien part du mauvais côté, ou du bon mais trop court
    const wrong = Math.random() < 0.6;
    cur.res = 'goal'; cur.tx = side * rand(2.2, 3.35); cur.ty = rand(0.25, 2.1);
    if (Math.random() < 0.12) { cur.tx = side * rand(0, 0.6); cur.ty = rand(0.6, 1.6); gk.dir = Math.random() < 0.5 ? -1 : 1; cur.panenka = true; }
    else gk.dir = wrong ? -side : side;
    gk.hi = cur.ty > 1.3 ? 1 : 0;
  } else {
    const q = Math.random();
    if (q < 0.68) { cur.res = 'save'; cur.tx = side * rand(1.2, 2.8); cur.ty = rand(0.2, 1.8); gk.dir = side; gk.hi = cur.ty > 1.2 ? 1 : 0; }
    else if (q < 0.84) { cur.res = 'post'; cur.tx = side * (GW / 2); cur.ty = rand(0.4, 2.1); gk.dir = -side; gk.hi = 0; }
    else { cur.res = Math.random() < 0.5 ? 'wide' : 'over'; cur.tx = cur.res === 'wide' ? side * rand(4.2, 5.2) : side * rand(0.5, 3); cur.ty = cur.res === 'wide' ? rand(0.3, 1.8) : rand(2.8, 3.6); gk.dir = -side; gk.hi = 0; }
  }
}
function resolve() {
  const t = cur.team, ok = cur.res === 'goal';
  hist[t].push(ok ? 1 : 0); renderHist();
  if (ok) {
    score[t]++; renderGauges(); cheer[t] = 3.2;
    announce('BUT !', `${cur.name} marque pour ${TEAMS[t].nom}`, TEAMS[t].pal.feed === '#ffffff' ? '#ffffff' : '#ffffff', 2500);
    flash(TEAMS[t].pal.light); burst(t); flares(t, 12); punch = 1; shake = 0.8; photoFlash(14, 1.6);
    feed(`⚽ <b>${esc(cur.name)}</b> marque pour ${tname(t)} !`);
  } else {
    const o = OPP(t); cheer[o] = 2.6;
    const txt = cur.res === 'save' ? ['ARRÊT !', `Le gardien de ${TEAMS[o].nom} s'interpose`] : cur.res === 'post' ? ['POTEAU !', `${cur.name} touche le poteau`] : cur.res === 'over' ? ['AU-DESSUS !', `${cur.name} envoie le ballon dans les tribunes`] : ['À CÔTÉ !', `${cur.name} rate le cadre`];
    announce(txt[0], txt[1], '#ff8a94', 2500);
    if (cur.res === 'save') { flash(TEAMS[o].pal.light); flares(o, 8); shake = 0.5; photoFlash(8, 1.2); }
    feed(`❌ ${tname(t)} : ${txt[0].toLowerCase().replace(' !', '')} ${keeperBonus > 0 ? `(gardien aidé +${Math.round(keeperBonus * 100)} %)` : ''}`);
  }
  state = 'result'; stateT = 0;
}
function sessionWon(t) {
  series[t]++; try { localStorage.setItem(SERIES_KEY, JSON.stringify(series)); } catch (e) { /* rien */ }
  renderSeries();
  announce(TEAMS[t].nom, `REMPORTE LA SÉANCE ${score.A} – ${score.B} !`, '#ffd23f', 5200);
  burst(t); burst(t); cheer[t] = 6; flares(t, 22); firework(t);
  feed(`🏆 ${tname(t)} remporte la séance de tirs au but !`);
  state = 'win'; stateT = 0;
}

// ---------------------------------------------------------- effets
const conf = [], smoke = [], fireworks = [];
let punch = 0, shake = 0;
function burst(t) { const T = TEAMS[t]; for (let i = 0; i < 150; i++) conf.push({ x: rand(0, VW), y: rand(-400, 0), vx: rand(-90, 90), vy: rand(300, 700), r: rand(0, 6), vr: rand(-9, 9), c: [T.maillot, T.bande, '#ffffff', '#ffd23f'][i % 4], w: rand(12, 24) }); }
function flares(t, n) { const T = TEAMS[t]; for (let i = 0; i < n; i++) { const x = t === 'A' ? rand(-50, -6) : rand(6, 50); smoke.push({ x, y: rand(4, 18), z: rand(14, 38), vx: rand(-1, 1), vy: rand(1.5, 3), vz: 0, r: rand(1.5, 3), t: 0, life: rand(5, 8), col: i % 3 ? T.pal.light : '#ff3b1f', flare: i % 3 === 0 }); } }
function firework(t) { const T = TEAMS[t]; for (let k = 0; k < 4; k++) { const cx = rand(150, VW - 150), cy = rand(480, 700), col = [T.pal.light, T.bande, '#ffd23f', '#ffffff'][k % 4]; for (let i = 0; i < 60; i++) { const a = i / 60 * 6.283, sp = rand(150, 380); fireworks.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: -k * 0.35, life: 1.4, col: col[0] === '#' ? col : '#ffffff' }); } } }

// ---------------------------------------------------------- événements du live
const findRule = (g) => { const n = String(g.name || '').toLowerCase().trim(); return GIFTS.find(r => (r.id != null && String(r.id) === String(g.id)) || String(r.nom || '').toLowerCase().trim() === n); };
function teamFromText(txt) {
  const s = ' ' + String(txt || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ') + ' ';
  const has = (t) => TEAMS[t].motsCles.some(k => s.includes(' ' + k.toLowerCase() + ' '));
  const a = has('A'), b = has('B'); return a && !b ? 'A' : b && !a ? 'B' : null;
}
function onGift(m) {
  const u = m.user || { id: '?', nick: '?' }, g = m.gift || {}, count = Math.max(1, m.count | 0);
  if (learnGift(g.name, g.image, g.coins)) renderLegend();
  const rule = findRule(g);
  const t = rule ? rule.equipe : (C.cadeau_inconnu === 'camp' ? userTeam.get(u.id) : null);
  if (!t) return;
  const n = rule && rule.points ? rule.points * count : (g.coins || (rule && rule.pieces) || 1) * count;
  userTeam.set(u.id, t);
  const d = donors[t].get(u.id) || { n: u.nick, c: 0 }; d.c += n; d.n = u.nick; donors[t].set(u.id, d); renderDonors();
  const helps = state === 'countdown' && cur && t !== cur.team;
  addPoints(t, n, u.nick);
  feed(`${esc(rule ? rule.icone || '🎁' : '🎁')} <b>${esc(u.nick)}</b> +${fmt(n)} pour ${tname(t)}${helps ? ' 🧤' : ''}`);
}
function onChat(m) {
  const u = m.user || {}, t = teamFromText(m.text); if (!t) return;
  userTeam.set(u.id, t);
  const now = performance.now() / 1000, last = chatCool.get(u.id) || -1e9, cfg = C.chat || { points: 1, attente: 10 };
  if (now - last < cfg.attente) return;
  chatCool.set(u.id, now); addPoints(t, cfg.points);
}
function onLike(m) {
  const u = m.user || {}, t = userTeam.get(u.id), cfg = C.likes; if (!t || !cfg) return;
  const v = (likeAcc.get(u.id) || 0) + Math.max(1, m.count | 0), n = Math.floor(v / cfg.tous_les); likeAcc.set(u.id, v % cfg.tous_les);
  if (n > 0) addPoints(t, n * cfg.points);
}
// nouvel abonné : bandeau + carillon (même rendu que le jeu de base)
let audioCtx = null;
function chime() {
  const cfg = C.abonnement || {}; if (cfg.son === false) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === 'suspended') audioCtx.resume();
    const t0 = audioCtx.currentTime, out = audioCtx.createGain(); out.gain.value = cfg.volume == null ? 0.6 : cfg.volume; out.connect(audioCtx.destination);
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => { const o = audioCtx.createOscillator(), g = audioCtx.createGain(), s = t0 + i * 0.09; o.frequency.value = f; g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.35, s + 0.015); g.gain.exponentialRampToValueAtTime(0.001, s + 0.9); o.connect(g).connect(out); o.start(s); o.stop(s + 1); });
  } catch (e) { /* son indisponible */ }
}
const followQueue = []; let followBusy = false;
function nextFollow() {
  const u = followQueue.shift(); if (!u) { followBusy = false; return; }
  followBusy = true;
  const t = userTeam.get(u.id), p2 = (C.abonnement || {}).points || 0, av = $('followAv');
  $('followName').textContent = u.nick || 'Nouvel abonné';
  $('followTxt').textContent = t && p2 > 0 ? `+${p2} points pour ${TEAMS[t].court} !` : 'Merci pour l\'abonnement !';
  if (u.avatar) { av.style.backgroundImage = `url("${String(u.avatar).replace(/"/g, '')}")`; av.textContent = ''; } else { av.style.backgroundImage = ''; av.textContent = '➕'; }
  $('follow').classList.add('on'); chime();
  setTimeout(() => { $('follow').classList.remove('on'); setTimeout(nextFollow, 450); }, 3200);
}
function onFollow(m) {
  const u = m.user || { id: '?', nick: '?' };
  followQueue.push(u); if (followQueue.length > 6) followQueue.splice(0, followQueue.length - 6); if (!followBusy) nextFollow();
  const t = userTeam.get(u.id), p2 = (C.abonnement || {}).points || 0;
  if (t && p2 > 0) addPoints(t, p2, u.nick);
  feed(`➕ <b>${esc(u.nick)}</b> s'abonne${t && p2 > 0 ? ` : +${p2} pour ${tname(t)}` : ' !'}`);
}
addEventListener('pointerdown', () => { try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch (e) { /* rien */ } }, { once: true });
function setStatus(text, cls) { el.status.textContent = text; el.status.className = cls || ''; }
function handle(m) {
  if (!m || typeof m !== 'object') return;
  if (m.type === 'reload') { setTimeout(() => location.reload(), 300); return; }
  if (m.type === 'resetSeries') { series = { A: 0, B: 0 }; try { localStorage.removeItem(SERIES_KEY); } catch (e) { /* rien */ } renderSeries(); return; }
  if (m.type === 'giftlist') { let ch = false; for (const g of m.gifts || []) ch = learnGift(g.name, g.image, g.coins) || ch; if (ch) renderLegend(); return; }
  if (m.type === 'gift') onGift(m); else if (m.type === 'chat') onChat(m); else if (m.type === 'like') onLike(m); else if (m.type === 'follow') onFollow(m);
  else if (m.type === 'status') setStatus(m.text, m.state === 'live' ? 'live' : m.state === 'connecting' ? 'wait' : 'err');
}
window.FootPenalty = { handle, _step: (sec) => { let t = performance.now() / 1000; for (let k = 0; k < sec / 0.02; k++) { t += 0.02; update(0.02, t); } }, _3d: () => ({ S3, ph: PHOTOGS.map(p => [p.fl, p.delay]) }), dbg: () => ({ state, cur: cur && { team: cur.team, res: cur.res }, score, queue: queue.slice(), keeperBonus }) };

const FORCE_DEMO = window.FORCE_DEMO || /[?&]demo/.test(location.search);
function connectWS() {
  const url = (location.protocol === 'http:' || location.protocol === 'https:') ? (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws' : 'ws://localhost:8080/ws';
  let ws; try { ws = new WebSocket(url); } catch (e) { setStatus('Serveur introuvable', 'err'); return; }
  ws.onopen = () => setStatus('Serveur connecté', 'wait');
  ws.onmessage = (ev) => { try { handle(JSON.parse(ev.data)); } catch (e) { /* ignoré */ } };
  ws.onclose = () => { setStatus('Serveur non connecté', 'err'); setTimeout(connectWS, 3000); };
}
if (window.FORCE_DEMO) setStatus('Démo', 'wait'); else connectWS();

// panneau de test
const NAMES = ['Brian', 'Julie', 'Cricri', 'maxence360', 'Yann', 'Lola_44', 'Nino', 'Sarah.b', 'Kevin_TTV', 'Inès', 'Toto', 'Mélanie', 'Rayan13', 'Enzo75'];
const fake = () => { const n = NAMES[Math.random() * NAMES.length | 0]; return { id: n + (Math.random() * 3 | 0), nick: n }; };
const demo = $('demo');
const toggleDemo = (f) => demo.classList.toggle('on', f != null ? f : !demo.classList.contains('on'));
$('demoBtn').onclick = () => toggleDemo();
addEventListener('keydown', e => { if (e.key === 'd' || e.key === 'D') toggleDemo(); });
const sim = (g) => handle({ type: 'gift', user: fake(), gift: { name: g.nom, coins: giftCoins(g) }, count: 1 });
for (const g of GIFTS) { const b = document.createElement('button'); b.className = g.equipe === 'A' ? 'a' : 'b'; b.textContent = `${g.icone || '🎁'} ${g.nom} (${giftCoins(g)})`; b.onclick = () => sim(g); $('demo' + g.equipe).appendChild(b); }
$('dChatA').onclick = () => handle({ type: 'chat', user: fake(), text: TEAMS.A.motsCles[0] });
$('dChatB').onclick = () => handle({ type: 'chat', user: fake(), text: TEAMS.B.motsCles[0] });
$('dFollow').onclick = () => { const u = fake(); if (Math.random() < 0.6) userTeam.set(u.id, Math.random() < 0.5 ? 'A' : 'B'); handle({ type: 'follow', user: u }); };
$('dLikes').onclick = () => { const u = fake(); userTeam.set(u.id, Math.random() < 0.5 ? 'A' : 'B'); handle({ type: 'like', user: u, count: 100 }); };
$('dReset').onclick = () => { series = { A: 0, B: 0 }; try { localStorage.removeItem(SERIES_KEY); } catch (e) { /* rien */ } score = { A: 0, B: 0 }; pts = { A: 0, B: 0 }; hist = { A: [], B: [] }; queue = []; renderSeries(); renderHist(); renderGauges(); state = 'idle'; $('turn').classList.remove('on'); };
let auto = false, autoT = 0;
const setAuto = (v) => { auto = v; $('dAuto').textContent = auto ? '⏸️ Démo auto' : '▶️ Démo auto'; };
$('dAuto').onclick = () => setAuto(!auto);
if (FORCE_DEMO) { toggleDemo(true); setAuto(true); }
function autoStep(dt) {
  if (!auto) return; autoT -= dt; if (autoT > 0) return; autoT = rand(0.3, 1.2);
  if (Math.random() < 0.3) { handle({ type: 'chat', user: fake(), text: Math.random() < 0.5 ? KA : 'allez ' + KB }); return; }
  const w = GIFTS.map(g => 1 / Math.pow(giftCoins(g), 0.55)); let s = w.reduce((a, b) => a + b, 0) * Math.random();
  for (let i = 0; i < GIFTS.length; i++) { s -= w[i]; if (s <= 0) { sim(GIFTS[i]); return; } }
}

// ---------------------------------------------------------- boucle
function update(dt, t) {
  autoStep(dt);
  for (const k of ['A', 'B']) if (cheer[k] > 0) cheer[k] -= dt;
  netBulge = Math.max(0, netBulge - dt * 0.7);
  if (state === 'idle') {
    // le tireur jongle tranquillement en attendant
    sh.moving = false;
    if (queue.length) nextShot();
  } else if (state === 'countdown') {
    stateT += dt;
    const left = Math.max(0, PEN.compteARebours - stateT);
    $('turnCd').textContent = left > 0 ? Math.ceil(left) : 'GO';
    gk.x = Math.sin(t * 2.2) * 0.6;
    if (stateT >= PEN.compteARebours) { $('turn').classList.remove('on'); decideShot(); state = 'runup'; stateT = 0; }
  } else if (state === 'runup') {
    stateT += dt;
    const k = clamp(stateT / 1.0, 0, 1);
    sh.x = lerp(-1.1, -0.4, ease(k)); sh.z = lerp(SPOT - 2.6, SPOT - 0.7, ease(k)); sh.moving = true; sh.run += dt * 13;
    gk.x = Math.sin(t * 3) * 0.35 * (1 - k);
    if (k >= 1) { sh.kick = 1; sh.moving = false; state = 'flight'; stateT = 0; cur.dur = cur.panenka ? 0.75 : 0.42; turf(0, SPOT - 0.1, 14, 0, 2.5); photoFlash(5, 0.3); }
  } else if (state === 'flight') {
    stateT += dt;
    const k = clamp(stateT / cur.dur, 0, 1);
    sh.kick = Math.max(0, 1 - stateT * 2);
    // le gardien plonge
    gk.dive = clamp((stateT - 0.05) / 0.3, 0, 1);
    if (gk.dive >= 1 && !cur.landed) { cur.landed = true; turf(gk.x + gk.dir * 1.2, gk.z, 16, gk.dir, 2); }
    const reach = cur.res === 'save' ? cur.tx : gk.dir * (cur.panenka ? 2.6 : 2.2);
    gk.x = lerp(0, reach * 0.55, ease(gk.dive));
    let endZ = 0, endX = cur.tx, endY = cur.ty;
    if (cur.res === 'goal') endZ = 1.6; else if (cur.res === 'wide' || cur.res === 'over') endZ = 8;
    ball.x = lerp(0, endX, k); ball.z = lerp(SPOT, endZ, k);
    ball.y = lerp(0.11, endY, k) + (cur.panenka ? Math.sin(k * Math.PI) * 1.2 : Math.sin(k * Math.PI) * 0.3);
    ball.spin += dt * 30;
    trail.push([ball.x, ball.y, ball.z]); if (trail.length > 14) trail.shift();
    if (k >= 1) {
      if (cur.res === 'goal') { netBulge = 1; netX = cur.tx; netY = cur.ty; ball.z = 1.4; ball.y = Math.max(0.12, ball.y * 0.4); }
      else if (cur.res === 'save') { gk.catchT = 1; ball.vis = Math.random() < 0.5; if (ball.vis) { ball.x = cur.tx * 1.3; ball.z = -3; ball.y = 0.11; } }
      else if (cur.res === 'post') { ball.x = cur.tx * 0.8; ball.z = -6; ball.y = 0.11; shake = 0.6; }
      else ball.vis = false;
      trail.length = 0;
      resolve();
    }
  } else if (state === 'result') {
    stateT += dt;
    if (!cur.landed && cur.res !== 'save') { cur.landed = true; turf(gk.x + gk.dir * 1.2, gk.z, 16, gk.dir, 2); }
    if (cur.res === 'save' && stateT > 1.0) { gk.dive = Math.max(0, gk.dive - dt * 2.5); gk.cel = Math.min(1, (gk.cel || 0) + dt * 3); }
    if (cur.res === 'goal' && stateT > 0.5) sh.cel = Math.min(1, (sh.cel || 0) + dt * 4);
    if (stateT > 2.8) {
      if (score[cur.team] >= TO_WIN) sessionWon(cur.team);
      else { state = 'idle'; stateT = 0; ball.vis = true; ball.x = 0; ball.z = SPOT; ball.y = 0.11; sh.x = -1.1; sh.z = SPOT - 2.6; gk.dive = 0; gk.x = 0; gk.cel = 0; sh.cel = 0; }
    }
  } else if (state === 'win') {
    stateT += dt;
    if (stateT > 5.5) { score = { A: 0, B: 0 }; hist = { A: [], B: [] }; renderHist(); renderGauges(); state = 'idle'; ball.vis = true; ball.x = 0; ball.z = SPOT; gk.dive = 0; gk.x = 0; gk.cel = 0; sh.cel = 0; showRules(6000); }
  }
  for (const c of conf) { c.x += c.vx * dt; c.y += c.vy * dt; c.r += c.vr * dt; }
  for (let i = conf.length - 1; i >= 0; i--) if (conf[i].y > VH + 40) conf.splice(i, 1);
  for (const m of smoke) { m.t += dt; m.x += m.vx * dt; m.y += m.vy * dt; m.r += dt * (m.g || 1.6); }
  for (let i = smoke.length - 1; i >= 0; i--) if (smoke[i].t > smoke[i].life) smoke.splice(i, 1);
  for (const f of fireworks) { f.t += dt; if (f.t > 0) { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += 160 * dt; f.vx *= 0.985; } }
  for (let i = fireworks.length - 1; i >= 0; i--) if (fireworks[i].t > fireworks[i].life) fireworks.splice(i, 1);
  updateBits(dt);
  punch = Math.max(0, punch - dt * 0.6); shake = Math.max(0, shake - dt * 1.6);
}
// ---------------------------------------------------------- VRAIE 3D (WebGL2)
const F3 = window.Foot3D, M3 = F3 && F3.M, rgb = (h) => F3.hexRGB(h && h[0] === '#' ? h : '#ffffff');
let S3 = null, K3 = null, OVK = 1;
const tex3 = {};
function canvasOf(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function initGL() {
  const LITE = GL_OK === 'lite', glc = LITE ? canvasOf(Math.round(VW * 0.42), Math.round(VH * 0.42)) : canvasOf(VW, VH); glc.id = 'gl3d';
  glc.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;background:linear-gradient(#020309,#0b1020 45%,#0d1426)';
  cv.parentNode.insertBefore(glc, cv);
  S3 = F3.create(glc, {
    lite: LITE, logicalW: VW, logicalH: VH,
    camera: { x: 0, y: CAM.y, z: CAM.z, F: CAM.F, ang: ANG, near: 0.4, far: 260 }, low: R.isLow(),
    lights: [{ pos: [-40, 32, 55], col: [1.25, 1.18, 1.05] }, { pos: [40, 32, 55], col: [1.25, 1.18, 1.05] }, { pos: [-48, 34, -75], col: [0.8, 0.8, 0.84] }, { pos: [48, 34, -75], col: [0.8, 0.8, 0.84] }],
    shadowCenter: [0, 0, -6], shadowRadius: 20,
    postFx: { dof: 1, focusNear: 5, focusFar: 30, range: 26, bloom: 0.55, vig: 0.6, grain: 0.035, skyTop: [0.008, 0.01, 0.025], skyBot: [0.04, 0.05, 0.09] },
    env: { sky: [0.08, 0.09, 0.13], gnd: [0.03, 0.05, 0.03], fog: [0.03, 0.035, 0.06], fogD: 0.004, expo: 1.08 },
  });
  S3.lite = LITE; K3 = F3.humanKit(S3);
  // mode léger : la surcouche 2D (drapeaux, confettis, fumigènes) est aussi calculée en demi-résolution
  if (LITE) { cv.width = VW >> 1; cv.height = VH >> 1; OVK = 0.5; }
  buildPitch3D(); buildStadium3D(); buildGoal3D(); buildCrowd3D();
  tex3.ball = S3.texture(ballCanvas());
  K3.ball = S3.mesh(F3.sphereGeo(28, 18));
  K3.cyl = S3.mesh(F3.lathe([[1, 0.0001], [1, 1], [0, 1], [0, 0.0001]], 16));
  cv.style.background = 'transparent';
}
// pelouse : texture calculée (bandes, nuances, usure, lignes peintes)
function buildPitch3D() {
  const X0 = -24, X1 = 24, Z0 = -24.5, Z1 = 9.6, W = 2048, H = 2048, c = canvasOf(W, H), x = c.getContext('2d'), img = x.createImageData(W, H), D = img.data;
  for (let j = 0; j < H; j++) {
    const z = Z0 + (j + 0.5) / H * (Z1 - Z0);
    for (let i = 0; i < W; i++) {
      const wx = X0 + (i + 0.5) / W * (X1 - X0);
      const stripe = Math.floor((z + 23.5) / 2.5) & 1, cross = Math.floor((wx + 60) / 5) & 1;
      let r = 38, g = 124, b = 50; if (stripe) { r = 46; g = 142; b = 60; }
      const macro = 0.84 + 0.32 * R.fbm(wx * 0.11 + 3, z * 0.11, 3), fine = 1 + (R.fbm(wx * 4.2, z * 4.2, 2) - 0.5) * 0.26, grain = 1 + (R.hash(i, j) - 0.5) * 0.16;
      const m = macro * fine * grain * (cross ? 1.03 : 1);
      let rr = r * m, gg = g * m, bb = b * m;
      // usure : point de penalty, devant le but, surface du gardien
      let w = Math.max(Math.exp(-((wx * wx) / 0.9 + (z - SPOT) * (z - SPOT) / 0.7)), 0.8 * Math.exp(-((wx * wx) / 9 + (z + 0.6) * (z + 0.6) / 0.35)), 0.45 * Math.exp(-((wx * wx) / 14 + (z + 2.6) * (z + 2.6) / 3)));
      w *= R.smooth(0.3, 0.62, R.fbm(wx * 2.2, z * 2.2, 3) + w * 0.3);
      if (w > 0.01) { const k = Math.min(1, w * 1.05); rr = lerp(rr, 112 * m, k); gg = lerp(gg, 88 * m, k); bb = lerp(bb, 56 * m, k); }
      const o = (j * W + i) * 4; D[o] = rr; D[o + 1] = gg; D[o + 2] = bb; D[o + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  const tx = (wx) => (wx - X0) / (X1 - X0) * W, ty = (z) => (z - Z0) / (Z1 - Z0) * H;
  x.lineCap = 'round'; x.lineJoin = 'round';
  const L = (pts) => { for (const [lw, col] of [[0.16, 'rgba(255,255,255,.35)'], [0.12, 'rgba(250,252,250,.92)']]) { x.strokeStyle = col; x.lineWidth = lw * W / (X1 - X0); x.beginPath(); pts.forEach(([a, z], k) => (k ? x.lineTo(tx(a), ty(z)) : x.moveTo(tx(a), ty(z)))); x.stroke(); } };
  L([[-60, 0], [60, 0]]); L([[-20.16, 0], [-20.16, -16.5], [20.16, -16.5], [20.16, 0]]); L([[-9.16, 0], [-9.16, -5.5], [9.16, -5.5], [9.16, 0]]);
  const arc = [], a0 = Math.acos(5.5 / 9.15); for (let i = 0; i <= 60; i++) { const t = -Math.PI / 2 - (Math.PI / 2 - a0) + 2 * (Math.PI / 2 - a0) * i / 60; arc.push([Math.cos(t) * 9.15, SPOT + Math.sin(t) * 9.15]); } L(arc);
  x.fillStyle = 'rgba(250,252,250,.95)'; x.beginPath(); x.ellipse(tx(0), ty(SPOT), 0.12 * W / 48, 0.12 * H / (Z1 - Z0), 0, 0, 7); x.fill();
  // petits éclats de peinture usée sur les lignes
  for (let k = 0; k < 900; k++) { x.fillStyle = `rgba(40,110,45,${0.3 + Math.random() * 0.4})`; x.fillRect(Math.random() * W, Math.random() * H, 2, 2); }
  tex3.pitch = S3.texture(c);
  {
    {
    const n = S3.lite ? 70000 : R.isLow() ? 45000 : 140000, B = new Float32Array(n * 4); let k = 0;
    while (k < n) {
      const z = -19.5 + Math.pow(Math.random(), 1.6) * 17.5, half = (z - CAM.z) * 0.245 + 0.4, x = (Math.random() * 2 - 1) * half;
      B[k * 4] = x; B[k * 4 + 1] = z; B[k * 4 + 2] = Math.random() * 6.283; B[k * 4 + 3] = 0.035 + Math.random() * 0.04; k++;
    }
    S3.setGrass(B, tex3.pitch, [X0, Z0, 1 / (X1 - X0), 1 / (Z1 - Z0)]);
  } }
  S3.addStatic(S3.mesh(F3.quadGeo([X0, 0, Z0], [X1, 0, Z0], [X1, 0, Z1], [X0, 0, Z1], [0, 1, 0])), M3.id(), { tex: tex3.pitch, rough: 0.92, spec: 0.05, rim: 0, det: 0.55, detScale: 2.2, recv: true });
  // au-delà : pelouse simple
  S3.addStatic(S3.mesh(F3.quadGeo([-90, -0.01, -30], [90, -0.01, -30], [90, -0.01, 12], [-90, -0.01, 12], [0, 1, 0])), M3.id(), { col: [0.14, 0.42, 0.18], rough: 0.95, spec: 0.02, rim: 0 });
}
function buildStadium3D() {
  const parts = [], box = (cx, cy, cz, w, h, d, col) => parts.push({ g: F3.boxGeo(w, h, d), m: M3.T(cx, cy, cz), col });
  for (const T of [UPPER, LOWER]) {
    for (let i = 0; i < T.rows; i++) {
      const z0 = T.z0 + i * T.dz, y0 = T.y0 + i * T.dy, y1 = y0 + T.dy, k = i / T.rows;
      box(0, (y0 + y1) / 2 - 0.5, z0 + 0.1, 170, T.dy + 1, 0.2, [0.13 + k * 0.03, 0.15 + k * 0.03, 0.21 + k * 0.03]);
      box(0, y1 - 0.08, z0 + T.dz / 2, 170, 0.16, T.dz, [0.2 + k * 0.04, 0.22 + k * 0.04, 0.3 + k * 0.04]);
      for (let ax = -AISLE * 6; ax <= AISLE * 6; ax += AISLE) box(ax, y1 + 0.01, z0 + T.dz / 2, 1.4, 0.04, T.dz, [0.36, 0.38, 0.44]);
      // sièges vides (rangées)
      box(0, y1 + 0.25, z0 + 0.55, 170, 0.45, 0.12, [0.1, 0.18, 0.4]);
    }
    box(0, T.y0 - 0.55, T.z0 - 0.35, 170, 1.1, 0.3, [0.08, 0.1, 0.15]);
    box(0, T.y0 - 3, T.z0 + 1, 170, 4, 1, [0.06, 0.07, 0.1]);
  }
  // toit, poutres, projecteurs
  box(0, ROOF_Y + 1.5, ROOF_Z, 170, 1.2, 16, [0.09, 0.1, 0.14]);
  box(0, ROOF_Y - 0.6, ROOF_Z - 6, 170, 1.4, 0.6, [0.2, 0.22, 0.28]);
  for (let px = -60; px <= 60; px += 15) box(px, (UPPER.y0 + UPPER.rows * UPPER.dy + ROOF_Y) / 2, ROOF_Z - 2, 0.5, ROOF_Y - UPPER.y0 - UPPER.rows * UPPER.dy + 2, 0.5, [0.2, 0.22, 0.28]);
  // mur de fond derrière les panneaux, bancs des photographes
  box(0, 0.5, 9.2, 170, 1, 0.3, [0.1, 0.12, 0.16]);
  const g = F3.merge(parts);
  S3.addStatic(S3.mesh(g), M3.id(), { rough: 0.8, spec: 0.1, rim: 0.05, cast: false });
  // panneaux lumineux du toit
  const lights = F3.merge(ROOF_LIGHTS.map(([lx, ly, lz]) => ({ g: F3.boxGeo(4.6, 0.9, 0.3), m: M3.T(lx, ly, lz - 2.2), col: [1, 0.97, 0.9] })));
  S3.addStatic(S3.mesh(lights), M3.id(), { emis: 2.2 });
  // panneaux LED au bord du terrain (texte qui défile)
  const lc = canvasOf(4096, 128), lx = lc.getContext('2d');
  lx.fillStyle = '#04060b'; lx.fillRect(0, 0, 4096, 128);
  const items = [TEAMS.A.nom, '⚽ SÉANCE DE TIRS AU BUT', TEAMS.B.nom, `PREMIER À ${TO_WIN}`];
  lx.font = '900 80px Arial Black, Impact, sans-serif'; lx.textBaseline = 'middle';
  let px = 30, k = 0; while (px < 4096) { const it = items[k % 4], col = k % 4 === 0 ? TEAMS.A.pal.feed : k % 4 === 2 ? TEAMS.B.pal.feed : '#ffd23f'; lx.fillStyle = col; lx.fillText(it, px, 66); px += lx.measureText(it).width + 110; k++; }
  lx.fillStyle = 'rgba(0,0,0,.35)'; for (let y = 0; y < 128; y += 4) lx.fillRect(0, y, 4096, 1.5);
  tex3.led = S3.texture(lc, { repeat: true });
  K3.led = S3.mesh(F3.quadGeo([-42, 0.06, 7.49], [42, 0.06, 7.49], [42, 0.86, 7.49], [-42, 0.86, 7.49], [0, 0, -1], [0, 1, 1, 0]));
  S3.addStatic(S3.mesh(F3.boxGeo(84.4, 0.95, 0.3)), M3.T(0, 0.47, 7.66), { col: [0.06, 0.07, 0.09], rough: 0.6, cast: true });
}
// filet : texture en losanges, fond déformable
function netCanvas() { const c = canvasOf(256, 256), x = c.getContext('2d'); x.strokeStyle = 'rgba(245,248,252,1)'; x.lineWidth = 13; for (let i = -1; i <= 1; i++) { x.beginPath(); x.moveTo(i * 256, 0); x.lineTo(i * 256 + 256, 256); x.stroke(); x.beginPath(); x.moveTo(i * 256 + 256, 0); x.lineTo(i * 256, 256); x.stroke(); } return c; }
const NX = 26, NY = 10;
function buildGoal3D() {
  tex3.net = S3.texture(netCanvas(), { repeat: true });
  const x0 = -GW / 2, x1 = GW / 2, D = 2.2;
  K3.netBack = S3.mesh(F3.gridGeo(NX, NY), true);
  K3.netPos = new Float32Array((NX + 1) * (NY + 1) * 3);
  const side = (sx) => { const g = F3.gridGeo(8, NY); for (let j = 0; j <= NY; j++) for (let i = 0; i <= 8; i++) { const y = GH * j / NY, zb = D * (0.55 + 0.45 * (1 - y / GH)), o = (j * 9 + i) * 3; g.p[o] = sx; g.p[o + 1] = y; g.p[o + 2] = zb * i / 8; g.u[(j * 9 + i) * 2] = zb * i / 8 / 0.16; g.u[(j * 9 + i) * 2 + 1] = y / 0.16; } return g; };
  const netMat = { tex: tex3.net, blend: true, shAlpha: 0.35, two: true, col: [1, 1, 1], rough: 0.8, spec: 0.1, rim: 0.4, cast: true };
  S3.addStatic(S3.mesh(side(x0)), M3.id(), netMat); S3.addStatic(S3.mesh(side(x1)), M3.id(), netMat);
  const top = F3.gridGeo(NX, 4); for (let j = 0; j <= 4; j++) for (let i = 0; i <= NX; i++) { const o = (j * (NX + 1) + i), xx = x0 + GW * i / NX, zz = D * 0.55 * j / 4; top.p[o * 3] = xx; top.p[o * 3 + 1] = GH; top.p[o * 3 + 2] = zz; top.u[o * 2] = (xx - x0) / 0.16; top.u[o * 2 + 1] = zz / 0.16; }
  S3.addStatic(S3.mesh(top), M3.id(), netMat);
  K3.netMat = netMat;
  // poteaux et barre (cylindres), armature arrière
  const cyl = S3.mesh(F3.lathe([[1, 0.0001], [1, 1], [0, 1], [0, 0.0001]], 20)), r = 0.062, postM = { col: [0.97, 0.98, 1], rough: 0.25, spec: 0.7, rim: 0.2, cast: true };
  S3.addStatic(cyl, M3.chain(M3.T(x0 - r, 0, 0), M3.S(r, GH + r, r)), postM); S3.addStatic(cyl, M3.chain(M3.T(x1 + r, 0, 0), M3.S(r, GH + r, r)), postM);
  S3.addStatic(cyl, M3.chain(M3.T(x0 - 2 * r, GH + r, 0), M3.RZ(-Math.PI / 2), M3.S(r, GW + 4 * r, r)), postM);
  const bar = { col: [0.75, 0.77, 0.8], rough: 0.4, spec: 0.4, cast: true }, rb = 0.025;
  for (const sx of [x0, x1]) { S3.addStatic(cyl, M3.chain(M3.T(sx, 0, D), M3.RX(-Math.atan2(D * 0.45, GH * 0.75) * 0 + 0), M3.S(rb, 0.05, rb)), bar); S3.addStatic(cyl, M3.chain(M3.T(sx, 0, 0.02), M3.RX(Math.PI / 2), M3.S(rb, D, rb)), bar); }
  S3.addStatic(cyl, M3.chain(M3.T(x0, 0.02, D), M3.RZ(-Math.PI / 2), M3.S(rb, GW, rb)), bar);
}
function updateNet() {
  const x0 = -GW / 2, D = 2.2, P3 = K3.netPos, u = new Float32Array((NX + 1) * (NY + 1) * 2);
  const amp = netBulge * 1.1 * (0.65 + 0.35 * Math.cos((1 - netBulge) * 22));
  for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
    const x = x0 + GW * i / NX, y = GH * j / NY, o = j * (NX + 1) + i;
    const z = D * (0.55 + 0.45 * (1 - y / GH)) + amp * Math.exp(-((x - netX) ** 2 + (y - netY) ** 2) / 2.2);
    P3[o * 3] = x; P3[o * 3 + 1] = y; P3[o * 3 + 2] = z; u[o * 2] = (x - x0) / 0.16; u[o * 2 + 1] = y / 0.16;
  }
  K3.netBack.update(P3);
  if (!K3.netUV) { const gl = S3.gl; gl.bindVertexArray(K3.netBack.vao); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, u, gl.STATIC_DRAW); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null); K3.netUV = true; }
  S3.draw(K3.netBack, M3.id(), K3.netMat);
}
function buildCrowd3D() {
  const people = CROWD.filter((c, i) => !S3.lite || i % 2 === 0).map(c => ({ x: c.x, y: c.y - 0.05, z: c.z - 0.2, ph: (c.ph / 6.283) % 1, col: rgb(c.col), skin: rgb(c.skin), team: c.team === 'A' ? 0 : 1 }));
  S3.setCrowd(people, 0.92);
}
// ballon : texture à pentagones (12 sommets d'un icosaèdre)
function ballCanvas() {
  const W = 512, H = 256, c = canvasOf(W, H), x = c.getContext('2d'), img = x.createImageData(W, H), D = img.data, g = (1 + Math.sqrt(5)) / 2;
  const V = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]].map(v => { const l = Math.hypot(...v); return v.map(a => a / l); });
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const th = i / W * Math.PI * 2, ph = j / H * Math.PI, d = [Math.cos(th) * Math.sin(ph), Math.cos(ph), Math.sin(th) * Math.sin(ph)];
    let best = -1, second = -1; for (const v of V) { const dd = v[0] * d[0] + v[1] * d[1] + v[2] * d[2]; if (dd > best) { second = best; best = dd; } else if (dd > second) second = dd; }
    const ang = Math.acos(Math.min(1, best)), o = (j * W + i) * 4;
    let col = ang < 0.33 ? 28 : 238; if (Math.abs(best - second) < 0.012 && ang >= 0.33) col = 170;
    D[o] = col; D[o + 1] = col; D[o + 2] = col + (col > 200 ? 6 : 4); D[o + 3] = 255;
  }
  x.putImageData(img, 0, 0); return c;
}
// tenues
const kitCache = {};
function shirtTex(T, num, name, gk, key) {
  const k = key || `${T.court}|${num}|${name}|${gk}`; if (kitCache[k]) return kitCache[k];
  return (kitCache[k] = S3.texture(F3.shirtCanvas(T, num, name, gk)));
}
function plainShirt(col, txt) { const k = 'plain' + col + txt; if (kitCache[k]) return kitCache[k]; const c = canvasOf(256, 128), x = c.getContext('2d'); x.fillStyle = col; x.fillRect(0, 0, 256, 128); x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, 0, 256, 6); if (txt) { x.font = '900 22px Arial Black, sans-serif'; x.textAlign = 'center'; x.fillStyle = 'rgba(0,0,0,.75)'; x.fillText(txt, 64, 60); x.fillText(txt, 192, 60); } return (kitCache[k] = S3.texture(c)); }
function lookOf(pp, T, tex, gk) {
  const J = gk ? (T.gardien || '#1fae5b') : T.maillot;
  return { skin: rgb(pp.skin), hair: rgb(pp.hair), hairStyle: pp.style, shirt: tex, sleeve: rgb(J), shorts: gk ? [0.1, 0.1, 0.12] : rgb(T.short), sock: gk ? [0.1, 0.1, 0.12] : rgb(T.maillot === '#ffffff' ? '#eef2f6' : T.maillot), sockBand: gk ? rgb(J) : rgb(T.bande), boot: rgb(pp.boot), gloves: gk ? [0.96, 0.97, 0.98] : null, gloveBand: gk ? rgb(T.pal.dark) : null };
}
const blendPose = (a, b, k) => { const o = {}; for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) { const va = a[key], vb = b[key]; if (Array.isArray(va) || Array.isArray(vb)) { const A0 = va || [0, 0], B0 = vb || [0, 0]; o[key] = [lerp(A0[0], B0[0], k), lerp(A0[1], B0[1], k)]; } else if (typeof (va ?? vb) === 'number') o[key] = lerp(va || 0, vb || 0, k); } return o; };
const offLook = { skin: rgb('#e0b088'), hair: rgb('#1b1410'), hairStyle: 2, sleeve: rgb('#e8f43a'), shorts: [0.06, 0.06, 0.07], sock: [0.06, 0.06, 0.07], sockBand: rgb('#e8f43a'), boot: [0.05, 0.05, 0.05] };
function drawPeople3D(t) {
  const A = F3.A;
  // tireur
  const T = TEAMS[shooter.team];
  const ls = lookOf(shooter, T, shirtTex(T, sh.num, (sh.name || '').toUpperCase().slice(0, 12), false), false);
  let pose;
  if (state === 'runup') { const k = clamp(stateT / 1.0, 0, 1); pose = k < 0.8 ? A.run(sh.run, 0.9) : blendPose(A.run(sh.run, 0.9), A.kick((k - 0.8) / 0.2 * 0.5), (k - 0.8) / 0.2); }
  else if (sh.kick > 0) pose = A.kick(0.5 + 0.5 * (1 - sh.kick));
  else pose = A.idle(t, 0.4);
  if (sh.cel > 0) pose = blendPose(pose, A.cheer(t, 0), sh.cel);
  const head = state === 'runup' ? Math.atan2(0.7, 1.9) : 0.08;
  F3.drawHuman(S3, K3, ls, Object.assign(pose, { x: sh.x, z: sh.z, heading: head, s: 1 }));
  // gardien (face à la caméra)
  const TK = TEAMS[keeperP.team], lk = lookOf(keeperP, TK, shirtTex(TK, 1, '', true), true);
  let kp = A.keeper(t);
  if (gk.dive > 0) kp = blendPose(kp, A.dive(-gk.dir, 1, gk.hi), ease(gk.dive));
  if (gk.cel > 0) kp = blendPose(kp, A.cheer(t, 1), gk.cel);
  F3.drawHuman(S3, K3, lk, Object.assign(kp, { x: gk.x, z: gk.z, heading: Math.PI, s: 1.02 }));
  // arbitre et assistant
  const ref = plainShirt('#e8f43a', ''), refPose = state === 'countdown' && PEN.compteARebours - stateT < 1.1 ? Object.assign(A.idle(t, 2), { sh: [0.05, 2.4], el: [0.3, 1.6], shAbd: [0.13, 0.4] }) : A.idle(t, 2);
  F3.drawHuman(S3, K3, Object.assign({}, offLook, { shirt: ref }), Object.assign(refPose, { x: REF.x, z: REF.z, heading: -Math.PI * 0.62, s: 0.99, headYaw: 0.4 }));
  const arPose = Object.assign(A.idle(t, 3), { sh: [0.05, 0.6], el: [0.2, 0.5] });
  F3.drawHuman(S3, K3, Object.assign({}, offLook, { shirt: ref, skin: rgb('#c68a5e') }), Object.assign(arPose, { x: AR.x, z: AR.z, heading: Math.PI, s: 0.98, prop: (el) => {
    const hand = M3.chain(el, M3.T(0, -0.28, 0.02));
    S3.draw(K3.cyl, M3.chain(hand, M3.RX(-0.4), M3.T(0, -0.05, 0), M3.S(0.009, 0.55, 0.009)), { col: [0.85, 0.85, 0.85], rough: 0.4, cast: true });
    const wv = Math.sin(t * 3) * 0.15;
    S3.draw(K3.box, M3.chain(hand, M3.RX(-0.4), M3.T(0, 0.38, 0.17), M3.RX(wv), M3.S(0.01, 0.26, 0.34)), { col: [1, 0.2, 0.15], rough: 0.8, two: true, cast: true });
  } }));
  // photographes à genoux
  for (const [pi, p] of PHOTOGS.entries()) {
    if (S3.lite && pi % 2) continue;
    const kp2 = F3.A.kneel();
    F3.drawHuman(S3, K3, { skin: rgb(p.skin), hair: rgb(p.hair), hairStyle: p.hat ? 2 : 0, shirt: plainShirt(p.bib, 'PHOTO'), sleeve: [0.12, 0.13, 0.16], shorts: [0.15, 0.16, 0.2], sock: [0.15, 0.16, 0.2], boot: [0.06, 0.06, 0.06] },
      Object.assign(kp2, { x: p.x, z: p.z, heading: Math.PI + (p.x > 0 ? 0.25 : -0.25), s: 0.97, prop: (el) => {
        const cam = M3.chain(el, M3.T(0.13, -0.3, 0.05));
        S3.draw(K3.box, M3.chain(cam, M3.S(0.14, 0.11, 0.1)), { col: [0.06, 0.06, 0.07], rough: 0.4, spec: 0.5, cast: true });
        S3.draw(K3.lens, M3.chain(cam, M3.T(0, 0, 0.2), M3.RX(Math.PI / 2), M3.S(0.055, 0.32, 0.055)), { col: p.white ? [0.92, 0.9, 0.85] : [0.1, 0.1, 0.11], rough: 0.35, spec: 0.6, cast: true });
        S3.draw(K3.cyl, M3.chain(cam, M3.T(0, -0.06, 0.15), M3.S(0.012, -0.75, 0.012)), { col: [0.2, 0.2, 0.22], cast: true });
      } }));
  }
  // zones où les ombres bougent (mode léger) et ombres de contact sous les pieds
  S3.zone(sh.x, sh.z, 2); S3.zone(gk.x, gk.z, 2.6, 1.6); S3.zone(REF.x, REF.z, 2); S3.zone(AR.x, AR.z, 2); if (ball.vis) S3.zone(ball.x, ball.z, ball.y + 0.3, 0.4);
  PHOTOGS.forEach((p, i) => { if (!S3.lite || i % 2 === 0) S3.zone(p.x, p.z, 1.3); });
  S3.contact(sh.x, sh.z, 0.42, 0.3); S3.contact(gk.x, gk.z, 0.5 + gk.dive * 0.5, 0.32); S3.contact(REF.x, REF.z, 0.4, 0.28); S3.contact(AR.x, AR.z, 0.4, 0.28);
  PHOTOGS.forEach((p, i) => { if (!S3.lite || i % 2 === 0) S3.contact(p.x, p.z, 0.45, 0.4); });
  if (ball.vis) S3.contact(ball.x, ball.z, 0.16 + ball.y * 0.1, 0.16 + ball.y * 0.1);
  // ballon
  if (ball.vis) S3.draw(K3.ball, M3.chain(M3.T(ball.x, ball.y, ball.z), M3.RX(ball.spin), M3.RY(ball.spin * 0.3), M3.S(0.11)), { tex: tex3.ball, rough: 0.35, spec: 0.55, rim: 0.15, cast: true });
}
// éléments 2D par-dessus la 3D : drapeaux, flashs, fumigènes, traînée du ballon
function drawFlags2D(t) {
  for (const f of FLAGS) {
    const T = TEAMS[f.team], q = P(f.x, f.y + 1.2, f.z); if (!q) continue;
    const s = q.k, wv = t * (cheer[f.team] > 0 ? 7 : 3) + f.ph;
    ctx.strokeStyle = '#cfd3da'; ctx.lineWidth = Math.max(1, s * 0.03); ctx.beginPath(); ctx.moveTo(q.x, q.y + s * 0.8); ctx.lineTo(q.x, q.y - s * 1.6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(q.x, q.y - s * 1.6);
    for (let i = 1; i <= 6; i++) ctx.lineTo(q.x + i * s * 0.28, q.y - s * 1.6 + Math.sin(wv + i * 0.9) * s * 0.12);
    for (let i = 6; i >= 0; i--) ctx.lineTo(q.x + i * s * 0.28, q.y - s * 0.75 + Math.sin(wv + i * 0.9) * s * 0.12);
    ctx.closePath(); const g = ctx.createLinearGradient(q.x, 0, q.x + s * 1.7, 0); g.addColorStop(0, T.maillot); g.addColorStop(0.45, T.bande); g.addColorStop(0.55, T.bande); g.addColorStop(1, T.maillot); ctx.fillStyle = g; ctx.fill();
  }
  for (let i = 0; i < 8; i++) { const c = CROWD[(Math.random() * CROWD.length) | 0], p = P(c.x, c.y + 1.5, c.z); if (p) glow(p.x, p.y, 9, '#ffffff', 0.8); }
}
function drawTrail2D() {
  for (let i = 1; i < trail.length; i++) { const a = P(...trail[i - 1]), b = P(...trail[i]); if (!a || !b) continue; ctx.strokeStyle = `rgba(255,255,255,${i / trail.length * 0.45})`; ctx.lineWidth = i / trail.length * 0.18 * b.k; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
}
function draw3D(t) {
  // même cadrage que l'ancienne vue : zoom sur le but, ralenti, tremblement, léger mouvement de caméra TV
  let s = 1, ox = 0, oy = 0;
  const Tr = (dx, dy) => { ox += s * dx; oy += s * dy; }, Sc = (k) => { s *= k; };
  if (punch > 0 && !S3.lite) { const g = P(0, 1.2, 0), z = 1 + 0.12 * punch; Tr(g.x, g.y); Sc(z); Tr(-g.x, -g.y); }
  if (shake > 0 && !S3.lite) Tr(rand(-1, 1) * 12 * shake, rand(-1, 1) * 8 * shake);
  if (slowZoom > 0.001 && !S3.lite) { const g = P(0, 1.0, 0), z = 1 + 0.07 * ease(slowZoom); Tr(g.x, g.y); Sc(z); Tr(-g.x, -g.y); }
  Tr(VW / 2, VH / 2); Sc(1.012); Tr(-VW / 2, -VH / 2);
  if (!S3.lite) Tr(Math.sin(t * 0.37) * 3, Math.sin(t * 0.29 + 1) * 2);
  S3.screenXform(s, ox, oy);
  S3.crowd.cheer.A = clamp(cheer.A, 0, 1); S3.crowd.cheer.B = clamp(cheer.B, 0, 1);
  S3.draw(K3.led, M3.id(), { tex: tex3.led, emis: 1.25, uv: [3, 1, -((t * 0.035) % 1), 0], noShadow: true });
  updateNet();
  drawPeople3D(t);
  S3.render(t);
  // surcouche 2D
  ctx.setTransform(OVK, 0, 0, OVK, 0, 0); ctx.clearRect(0, 0, VW, VH);
  ctx.setTransform(s * OVK, 0, 0, s * OVK, ox * OVK, oy * OVK);
  drawFlags2D(t); if (!S3.lite) drawLights(t);
  for (const [pi, p] of PHOTOGS.entries()) if (p.fl > 0 && !(S3.lite && pi % 2)) { const q = P(p.x, 0.75, p.z - 0.4); if (q) { const a = p.fl / 0.12; glow(q.x, q.y, q.k * 1.8, '#eef4ff', 0.9 * a); glow(q.x, q.y, q.k * 0.3, '#ffffff', a); } }
  for (const m of smoke) { const p = P(m.x, m.y, m.z); if (!p) continue; const a = Math.min(1, m.t * 2) * (1 - m.t / m.life), r = m.r * p.k * 1.4; const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r); g.addColorStop(0, rgba(m.col, 0.45 * a)); g.addColorStop(1, rgba(m.col, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill(); if (m.flare && m.t < m.life * 0.7) { const f = P(m.x - m.vx * m.t, m.y - m.vy * m.t, m.z); if (f) glow(f.x, f.y, 36, '#ff5a1f', 0.9); } }
  drawTrail2D(); drawBits();
  ctx.setTransform(OVK, 0, 0, OVK, 0, 0);
  if (S3.lite) { const v = ctx.createRadialGradient(VW / 2, VH * 0.55, VH * 0.28, VW / 2, VH * 0.55, VH * 0.82); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.5)'); ctx.fillStyle = v; ctx.fillRect(0, 0, VW, VH); }
  for (const c of conf) { ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.r); ctx.fillStyle = c.c; ctx.fillRect(-c.w / 2, -c.w / 4, c.w, c.w / 2); ctx.restore(); }
  for (const f of fireworks) { if (f.t <= 0) continue; const a = 1 - f.t / f.life; glow(f.x, f.y, 9, f.col, a); ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.fillRect(f.x - 1.5, f.y - 1.5, 3, 3); }
}
try { if (F3 && GL_OK) initGL(); } catch (e) { console.warn('3D indisponible, rendu 2D :', e); S3 = null; const g = document.getElementById('gl3d'); if (g) g.remove(); }
function draw(t) {
  if (S3) { draw3D(t); return; }
  ctx.save();
  if (punch > 0) { const g = P(0, 1.2, 0), z = 1 + 0.12 * punch; ctx.translate(g.x, g.y); ctx.scale(z, z); ctx.translate(-g.x, -g.y); }
  if (shake > 0) ctx.translate(rand(-1, 1) * 12 * shake, rand(-1, 1) * 8 * shake);
  if (slowZoom > 0.001) { const g = P(0, 1.0, 0), z = 1 + 0.07 * ease(slowZoom); ctx.translate(g.x, g.y); ctx.scale(z, z); ctx.translate(-g.x, -g.y); }
  ctx.translate(VW / 2, VH / 2); ctx.scale(1.012, 1.012); ctx.translate(-VW / 2, -VH / 2);
  ctx.translate(Math.sin(t * 0.37) * 3, Math.sin(t * 0.29 + 1) * 2); // léger mouvement de caméra TV
  ctx.drawImage(bg, 0, 0);
  drawCrowd(t);
  drawLED(t);
  drawLights(t);
  for (const p of PHOTOGS) drawPhotog(p, t);
  for (const m of smoke) { const p = P(m.x, m.y, m.z); if (!p) continue; const a = Math.min(1, m.t * 2) * (1 - m.t / m.life), r = m.r * p.k * 1.4; const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r); g.addColorStop(0, rgba(m.col, 0.45 * a)); g.addColorStop(1, rgba(m.col, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill(); if (m.flare && m.t < m.life * 0.7) { const f = P(m.x - m.vx * m.t, m.y - m.vy * m.t, m.z); if (f) glow(f.x, f.y, 36, '#ff5a1f', 0.9); } }
  drawGoal(false);
  const items = [{ z: REF.z, d: () => actorAt(REF.x, REF.z, 1.82, 1.5, 1.2, () => drawOfficial(REF, t)) }, { z: AR.z, d: () => actorAt(AR.x, AR.z, 1.82, 1.8, 1.2, () => drawOfficial(AR, t)) }, { z: gk.z, d: () => actorAt(gk.x, gk.z, 1.9, 3.2, 1.7, () => drawKeeper(t)) }, { z: 0, d: () => drawGoal(true) }, { z: ball.z, d: drawBall }, { z: sh.z, d: () => actorAt(sh.x, sh.z, 1.85, 1.8, 1.25, drawShooter) }];
  items.sort((a, b) => b.z - a.z);
  for (const it of items) it.d();
  drawBits();
  ctx.restore();
  R.grade(ctx, VW, VH, { vignette: 0.55, grain: 0.06 });
  for (const c of conf) { ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.r); ctx.fillStyle = c.c; ctx.fillRect(-c.w / 2, -c.w / 4, c.w, c.w / 2); ctx.restore(); }
  for (const f of fireworks) { if (f.t <= 0) continue; const a = 1 - f.t / f.life; glow(f.x, f.y, 9, f.col, a); ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.fillRect(f.x - 1.5, f.y - 1.5, 3, 3); }
}
renderGauges();
let last = performance.now();
function frame(now) { const raw = clamp((now - last) / 1000, 0, 0.05);
  const slow = cur && (cur.res === 'goal' || cur.res === 'save') && ((state === 'flight' && stateT > cur.dur * 0.5) || (state === 'result' && stateT < 0.35));
  slowZoom = clamp(slowZoom + (slow ? raw * 4 : -raw * 1.5), 0, 1);
  const dt = raw * (slow ? 0.3 : 1); last = now; update(dt, now / 1000); draw(now / 1000); requestAnimationFrame(frame); }
requestAnimationFrame(frame);
})();
