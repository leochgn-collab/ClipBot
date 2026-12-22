// ============================================================
//  DUEL DE FOOT — moteur (canvas 2D, aucune dépendance)
// ============================================================
(() => {
'use strict';
const C = window.FOOT_CONFIG || {};
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, t) => a + (b - a) * t;
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString('fr-FR');
const TEAMS = { A: C.equipeA, B: C.equipeB };
const PER_GOAL = C.piecesParBut || 100, TO_WIN = C.butsPourGagner || 3;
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
const SPRITE = GL_OK !== 'full'; // rendu 2D par sprites (sans GPU dédiée)
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hex(h) { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
const rgba = (h, a) => { const [r, g, b] = hex(h); return `rgba(${r},${g},${b},${a})`; };
function shade(h, f) { let [r, g, b] = hex(h); if (f < 0) { r *= 1 + f; g *= 1 + f; b *= 1 + f; } else { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; } return `rgb(${r | 0},${g | 0},${b | 0})`; }

// couleurs d'équipe dans le CSS
const root = document.documentElement.style;
root.setProperty('--A1', TEAMS.A.maillot); root.setProperty('--A2', TEAMS.A.bande);
root.setProperty('--B1', TEAMS.B.maillot); root.setProperty('--B2', TEAMS.B.bande);
const lum = (h) => { const [r, g, b] = hex(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
function teamPalette(T) {
  const dark = lum(T.maillot) <= lum(T.bande) ? T.maillot : T.bande, light = dark === T.maillot ? T.bande : T.maillot;
  const darkC = lum(dark) > 0.55 ? shade(dark, -0.55) : dark;
  const feed = lum(light) > 0.45 && lum(light) < 0.97 ? light : lum(dark) < 0.35 ? shade(dark, 0.55) : dark;
  return { dark: darkC, light, text: lum(T.maillot) > 0.6 ? '#0c1a2e' : '#ffffff', feed };
}
for (const t of ['A', 'B']) {
  const pl = teamPalette(TEAMS[t]); TEAMS[t].pal = pl;
  root.setProperty(`--${t}D`, pl.dark); root.setProperty(`--${t}L`, pl.light); root.setProperty(`--${t}T`, pl.text); root.setProperty(`--${t}F`, pl.feed);
}

// ---------------------------------------------------------- terrain et caméra
const PW = 68, PL = 105, CX = PW / 2;           // terrain réel (m)
const GW = 16, GH = 5.6, GD = 3.4;              // buts agrandis (style arcade)
const SCALE = 4.1;                                // joueurs et ballon agrandis
const CAM = { x: CX, y: 190, z: -95, F: 3068, cy: 960 };
const tgt = [CX, 0, 50], dy = CAM.y - tgt[1], dz = tgt[2] - CAM.z;
const ANG = Math.atan2(dy, dz), SA = Math.sin(ANG), CA = Math.cos(ANG);
function P(x, y, z) {
  const ddx = x - CAM.x, ddy = y - CAM.y, ddz = z - CAM.z;
  const zc = -ddy * SA + ddz * CA; if (zc < 1) return null;
  const yc = ddy * CA + ddz * SA, k = CAM.F / zc;
  return { x: VW / 2 + ddx * k, y: CAM.cy - yc * k, k };
}
function poly(pts, fill, stroke, lw) {
  if (pts.some(p => !p)) return;
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y); ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2; ctx.stroke(); }
}
function line3(pts, col, lw) {
  const q = pts.map(p => P(p[0], p[1], p[2])); if (q.some(p => !p)) return;
  ctx.beginPath(); ctx.moveTo(q[0].x, q[0].y); for (let i = 1; i < q.length; i++) ctx.lineTo(q[i].x, q[i].y);
  ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke();
}

// ---------------------------------------------------------- décor fixe (pré-rendu)
const bg = mk(VW, VH);
const CROWD = [];
(function buildStatic() {
  const c = bg.getContext('2d');
  const r = mulberry(11);
  const Pp = (x, y, z) => P(x, y, z);
  const q = (pts, fill) => { const pp = pts.map(p => Pp(...p)); if (pp.some(p => !p)) return; c.beginPath(); c.moveTo(pp[0].x, pp[0].y); for (const p of pp.slice(1)) c.lineTo(p.x, p.y); c.closePath(); c.fillStyle = fill; c.fill(); };
  // ciel / toit du stade
  const sky = c.createLinearGradient(0, 0, 0, 900); sky.addColorStop(0, '#04060d'); sky.addColorStop(1, '#141a2e');
  c.fillStyle = sky; c.fillRect(0, 0, VW, VH);
  // tribunes : gradins en marches
  const tiers = 14;
  const stand = (side) => {
    for (let i = tiers - 1; i >= 0; i--) {
      const y0 = i * 1.5, y1 = y0 + 1.5, d0 = 6 + i * 2.2, d1 = d0 + 2.2;
      if (side === 'L') { q([[-d0, y0, -12], [-d0, y0, PL + 12], [-d0, y1, PL + 12], [-d0, y1, -12]], `rgba(40,46,66,${0.9})`); q([[-d0, y1, -12], [-d0, y1, PL + 12], [-d1, y1, PL + 12], [-d1, y1, -12]], `rgb(${30 + i * 2},${34 + i * 2},${50 + i * 2})`); }
      else if (side === 'R') { q([[PW + d0, y0, -12], [PW + d0, y0, PL + 12], [PW + d0, y1, PL + 12], [PW + d0, y1, -12]], 'rgba(40,46,66,.9)'); q([[PW + d0, y1, -12], [PW + d0, y1, PL + 12], [PW + d1, y1, PL + 12], [PW + d1, y1, -12]], `rgb(${30 + i * 2},${34 + i * 2},${50 + i * 2})`); }
      else { q([[-d0, y0, PL + d0], [PW + d0, y0, PL + d0], [PW + d0, y1, PL + d0], [-d0, y1, PL + d0]], 'rgba(40,46,66,.9)'); q([[-d0, y1, PL + d0], [PW + d0, y1, PL + d0], [PW + d1, y1, PL + d1], [-d1, y1, PL + d1]], `rgb(${30 + i * 2},${34 + i * 2},${50 + i * 2})`); }
      // spectateurs
      const n = side === 'T' ? 120 : 95;
      for (let k = 0; k < n; k++) {
        let x, z, y = y1 + 0.2;
        if (side === 'L') { x = -(d0 + 1.1); z = -10 + k * (PL + 20) / n + r() * 0.6; }
        else if (side === 'R') { x = PW + d0 + 1.1; z = -10 + k * (PL + 20) / n + r() * 0.6; }
        else { x = -d0 + k * (PW + 2 * d0) / n + r() * 0.6; z = PL + d0 + 1.1; }
        const team = side === 'L' ? 'A' : side === 'R' ? 'B' : (x < CX ? 'A' : 'B');
        const T = TEAMS[team], pal = [T.maillot, T.bande, T.maillot, '#ffffff', T.bande, '#d9c3a5', '#3a2a20'];
        CROWD.push({ x, y, z, team, col: pal[r() * pal.length | 0], skin: ['#f1c9a5', '#d9a77c', '#8d5a3b', '#5a3a28'][r() * 4 | 0], ph: r() * 6.28, flag: r() < 0.05 });
      }
    }
  };
  stand('T'); stand('L'); stand('R');
  // pelouse calculée pixel par pixel : bandes de tonte, nuances, éclairage des 4 projecteurs, usure
  const LP = [[-26, PL + 26], [PW + 26, PL + 26], [-26, 30], [PW + 26, 30]];
  const hz = Pp(CX, 0, PL + 6);
  if (!GL_OK) R.ground(bg, { x: CAM.x, y: CAM.y, z: CAM.z, F: CAM.F, cy: CAM.cy, SA, CA, VW }, (x, z, d, px, py) => {
    if (x < -6 || x > PW + 6 || z < -12 || z > PL + 6) return null;
    const inG = x >= -4 && x <= PW + 4 && z >= -4 && z <= PL + 4;
    let lum = 0; for (const [lx, lz] of LP) { const dd = (x - lx) * (x - lx) + (z - lz) * (z - lz); lum += 1 / (1 + dd / 2600); }
    const light = 0.7 + 0.45 * lum;
    const macro = 0.86 + 0.3 * R.fbm(x * 0.06, z * 0.06, 3), fine = 1 + (R.fbm(x * 1.4, z * 1.4, 2) - 0.5) * 0.24, grain = 1 + (R.hash(px, py) - 0.5) * 0.1;
    let r, g, b;
    if (!inG) { r = 24; g = 78; b = 36; }
    else {
      if (Math.floor(z / (PL / 20)) & 1) { r = 46; g = 146; b = 63; } else { r = 39; g = 129; b = 54; }
      if (x >= 0 && x <= PW && (Math.floor(x / (PW / 8)) & 1)) { r *= 1.045; g *= 1.045; b *= 1.045; }
    }
    const m = light * macro * fine * grain; r *= m; g *= m; b *= m;
    if (inG) {
      let w = 0;
      for (const zz of [3.2, PL - 3.2]) w = Math.max(w, Math.exp(-((x - CX) * (x - CX) / 45 + (z - zz) * (z - zz) / 7)));
      for (const zz of [11, PL - 11]) w = Math.max(w, 0.85 * Math.exp(-((x - CX) * (x - CX) / 2.2 + (z - zz) * (z - zz) / 2.2)));
      w = Math.max(w, 0.4 * Math.exp(-((x - CX) * (x - CX) / 5 + (z - PL / 2) * (z - PL / 2) / 5)));
      w *= R.smooth(0.3, 0.65, R.fbm(x * 0.8, z * 0.8, 3) + w * 0.25);
      if (w > 0.01) { const k = w * 0.8; r = lerp(r, 120 * light, k); g = lerp(g, 97 * light, k); b = lerp(b, 62 * light, k); }
    }
    return [r, g, b];
  }, Math.max(0, (hz ? hz.y : 300) - 4), VH);
  // lignes
  c.lineCap = 'round';
  const L = (pts) => { const pp = pts.map(p => Pp(p[0], 0.01, p[1])); if (pp.some(p => !p)) return; c.beginPath(); c.moveTo(pp[0].x, pp[0].y); for (const p of pp.slice(1)) c.lineTo(p.x, p.y); c.strokeStyle = 'rgba(255,255,255,.92)'; c.lineWidth = Math.max(2, 0.22 * pp[0].k); c.stroke(); };
  const circle = (cx, cz, rad, a0 = 0, a1 = Math.PI * 2) => { const pts = []; for (let i = 0; i <= 64; i++) { const a = a0 + (a1 - a0) * i / 64; pts.push([cx + Math.cos(a) * rad, cz + Math.sin(a) * rad]); } L(pts); };
  L([[0, 0], [PW, 0], [PW, PL], [0, PL], [0, 0]]);
  L([[0, PL / 2], [PW, PL / 2]]);
  circle(CX, PL / 2, 9.15);
  for (const [zg, dir] of [[0, 1], [PL, -1]]) {
    L([[CX - 20.16, zg], [CX - 20.16, zg + dir * 16.5], [CX + 20.16, zg + dir * 16.5], [CX + 20.16, zg]]);
    L([[CX - 9.16, zg], [CX - 9.16, zg + dir * 5.5], [CX + 9.16, zg + dir * 5.5], [CX + 9.16, zg]]);
    const a = Math.acos(5.5 / 9.15);
    if (dir > 0) circle(CX, 11, 9.15, Math.PI / 2 - (Math.PI / 2 - a), Math.PI / 2 + (Math.PI / 2 - a));
    else circle(CX, PL - 11, 9.15, -Math.PI / 2 - (Math.PI / 2 - a), -Math.PI / 2 + (Math.PI / 2 - a));
    const s = Pp(CX, 0.01, zg + dir * 11); c.fillStyle = '#fff'; c.beginPath(); c.arc(s.x, s.y, 4, 0, 7); c.fill();
  }
  for (const [zg, dir] of [[0, -1], [PL, 1]]) q([[CX - GW / 2, 0, zg], [CX + GW / 2, 0, zg], [CX + GW / 2 + 1.2, 0, zg + dir * (GD + 2)], [CX - GW / 2 - 1.2, 0, zg + dir * (GD + 2)]], 'rgba(0,0,0,.24)');
  const cs = Pp(CX, 0.01, PL / 2); c.fillStyle = '#fff'; c.beginPath(); c.arc(cs.x, cs.y, 5, 0, 7); c.fill();
  for (const [x, z] of [[0, 0], [PW, 0], [0, PL], [PW, PL]]) {
    const a0 = x === 0 ? (z === 0 ? 0 : -Math.PI / 2) : (z === 0 ? Math.PI / 2 : Math.PI);
    circle(x, z, 1, a0, a0 + Math.PI / 2);
  }
  // banderoles des supporters sur le devant des tribunes
  const banner = (txt, side, bgc, fg) => {
    const chars = [...txt], n = chars.length;
    for (let i = 0; i < n; i++) {
      let x, z, y = 0.9;
      if (side === 'L') { x = -6.05; z = 18 + (PL - 36) * (i + 0.5) / n; }
      else if (side === 'R') { x = PW + 6.05; z = PL - 18 - (PL - 36) * (i + 0.5) / n; }
      else { x = CX - 26 + 52 * (i + 0.5) / n; z = PL + 6.05; }
      const half = side === 'T' ? 26 / n : (PL - 36) / n / 2;
      const a = side === 'T' ? [x - half, 0.1, z] : [x, 0.1, z - half], b = side === 'T' ? [x + half, 0.1, z] : [x, 0.1, z + half];
      q([a, b, [b[0], 1.7, b[2]], [a[0], 1.7, a[2]]], bgc);
      const pc = Pp(x, y, z); if (!pc) continue;
      c.save(); c.font = `900 ${Math.round(1.3 * pc.k)}px Arial Black, Impact, sans-serif`; c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.translate(pc.x, pc.y); if (side !== 'T') c.scale(0.45, 1); c.fillText(chars[i], 0, 0); c.restore();
    }
  };
  banner(`ALLEZ ${TEAMS.A.court === 'OM' ? "L'OM" : TEAMS.A.nom} !`, 'L', TEAMS.A.pal.dark, '#ffffff');
  banner(`ALLEZ ${TEAMS.B.court === 'OM' ? "L'OM" : TEAMS.B.nom} !`, 'R', TEAMS.B.pal.dark, '#ffffff');
  banner(`${TEAMS.A.court}  ✦  ${TEAMS.B.court}`, 'T', '#11151f', '#ffd23f');
  // mâts des projecteurs
  for (const [x, y, z] of [[-26, 34, PL + 26], [PW + 26, 34, PL + 26], [-26, 34, 30], [PW + 26, 34, 30]]) {
    const a = Pp(x, 0, z), b = Pp(x, y - 2, z); if (!a || !b) continue;
    c.strokeStyle = '#2b3142'; c.lineWidth = Math.max(3, 0.8 * b.k); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
    const w = 6 * b.k, h = 3.5 * b.k; c.fillStyle = '#1d2230'; c.fillRect(b.x - w / 2, b.y - h, w, h);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { c.fillStyle = '#fffbe8'; c.fillRect(b.x - w / 2 + (i + 0.2) * w / 4, b.y - h + (j + 0.2) * h / 3, w / 4 * 0.6, h / 3 * 0.6); }
  }
  // lumière des projecteurs sur la pelouse
  c.globalCompositeOperation = 'lighter';
  for (const [x, z] of [[-10, PL + 10], [PW + 10, PL + 10], [-10, -10], [PW + 10, -10]]) {
    const p = Pp(x * 0.5 + CX * 0.5, 0, z * 0.5 + PL * 0.25); if (!p) continue;
    const gr = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, 700); gr.addColorStop(0, 'rgba(255,250,220,.10)'); gr.addColorStop(1, 'rgba(255,250,220,0)');
    c.fillStyle = gr; c.fillRect(0, 0, VW, VH);
  }
  c.globalCompositeOperation = 'source-over';
})();

// ---------------------------------------------------------- joueurs
const SKINS = ['#f1c9a5', '#e0b088', '#c68a5e', '#8d5a3b', '#5a3a28'];
const HAIR = ['#1b1410', '#3a2a1c', '#6b4a2a', '#c9a15a', '#111'];
const players = [];
function addPlayer(team, role, num, bx, bz) {
  players.push({ id: players.length, slow: 0, team, role, num, bx, bz, x: bx, z: bz, vx: 0, vz: 0, run: Math.random() * 6, boot: ['#111', '#f5f5f5', '#ff3b30', '#ffd400', '#00c2ff', '#ff5ac8'][Math.random() * 6 | 0], long: Math.random() < 0.25, skin: SKINS[Math.random() * SKINS.length | 0], hair: HAIR[Math.random() * HAIR.length | 0], kick: 0, dive: 0, diveDir: 0, jump: 0 });
}
// A défend en bas (z = 0) et attaque vers le haut ; B l'inverse
addPlayer('A', 'gk', 1, CX, 2); addPlayer('B', 'gk', 16, CX, PL - 2);
const formA = [[CX - 14, 28, 4], [CX + 14, 28, 5], [CX - 8, 46, 8], [CX + 9, 50, 10], [CX, 58, 9]];
for (const [x, z, n] of formA) { addPlayer('A', n === 9 ? 'st' : 'f', n, x, z); addPlayer('B', n === 9 ? 'st' : 'f', n === 9 ? 9 : n + 10, PW - x, PL - z); }
const striker = (t) => players.find(p => p.team === t && p.role === 'st');
const keeper = (t) => players.find(p => p.team === t && p.role === 'gk');

function drawPlayer(p, sp) {
  const s = sp || P(p.x, 0, p.z); if (!s) return;
  const T = TEAMS[p.team], gk = p.role === 'gk';
  const h = sp ? sp.h : 1.85 * SCALE * s.k, w = h * 0.36;
  const moving = sp ? sp.moving : Math.hypot(p.vx, p.vz) > 0.4;
  const ph = sp ? sp.ph : p.run, sw = moving ? Math.sin(ph) * 0.5 : 0;
  const jy = sp || p.jump <= 0 ? 0 : Math.abs(Math.sin(p.jump * 9)) * h * 0.18;
  if (!inActor) {
  // ombres (une par projecteur) + ombre de contact
  for (const [lx, , lz] of LIGHTS) {
    const dx = p.x - lx, dz = p.z - lz, dl = Math.hypot(dx, dz) || 1, e = P(p.x + dx / dl * 1.85 * SCALE * 0.9, 0, p.z + dz / dl * 1.85 * SCALE * 0.9);
    if (!e) continue;
    const mx = (s.x + e.x) / 2, my = (s.y + e.y) / 2, ang = Math.atan2(e.y - s.y, e.x - s.x), len = Math.hypot(e.x - s.x, e.y - s.y) / 2;
    ctx.fillStyle = 'rgba(0,20,0,.16)'; ctx.beginPath(); ctx.ellipse(mx, my, Math.max(len, w * 0.3), w * 0.22, ang, 0, 7); ctx.fill();
  }
  ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.beginPath(); ctx.ellipse(s.x, s.y, w * 0.55, w * 0.16, 0, 0, 7); ctx.fill();
  }
  ctx.save(); ctx.translate(s.x, s.y - jy);
  if (p.dive) ctx.rotate(p.diveDir * p.dive * 1.25);
  const jersey = gk ? T.gardien : T.maillot, stripe = gk ? shade(T.gardien, -0.3) : T.bande, shorts = gk ? '#222' : T.short;
  const sock = gk ? '#222' : T.maillot;
  // jambes
  ctx.lineCap = 'round';
  const leg = (off, ang, kick) => {
    ctx.save(); ctx.translate(off * w * 0.28, -h * 0.47); ctx.rotate(ang + kick);
    ctx.strokeStyle = p.skin; ctx.lineWidth = w * 0.26; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, h * 0.22); ctx.stroke();
    ctx.strokeStyle = sock === '#ffffff' ? '#e8eef5' : sock; ctx.lineWidth = w * 0.28; ctx.beginPath(); ctx.moveTo(0, h * 0.22); ctx.lineTo(0, h * 0.42); ctx.stroke();
    ctx.fillStyle = p.boot; ctx.beginPath(); ctx.ellipse(w * 0.06, h * 0.455, w * 0.21, w * 0.11, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fillRect(-w * 0.08, h * 0.43, w * 0.16, w * 0.04);
    ctx.restore();
  };
  leg(-1, sw, 0); leg(1, -sw, -p.kick * 1.4);
  // short
  ctx.fillStyle = shorts === '#ffffff' ? '#f2f5f8' : shorts; ctx.beginPath(); ctx.roundRect(-w * 0.5, -h * 0.56, w, h * 0.14, w * 0.12); ctx.fill();
  // maillot
  const g = ctx.createLinearGradient(-w * 0.55, 0, w * 0.55, 0);
  g.addColorStop(0, shade(jersey, -0.25)); g.addColorStop(0.4, shade(jersey, 0.12)); g.addColorStop(1, shade(jersey, -0.35));
  ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-w * 0.55, -h * 0.86, w * 1.1, h * 0.33, w * 0.25); ctx.fill();
  ctx.fillStyle = stripe; ctx.fillRect(-w * 0.14, -h * 0.85, w * 0.28, h * 0.31);
  ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = Math.max(1, w * 0.04); ctx.beginPath(); ctx.roundRect(-w * 0.55, -h * 0.86, w * 1.1, h * 0.33, w * 0.25); ctx.stroke();
  ctx.fillStyle = gk ? '#111' : stripe; ctx.beginPath(); ctx.ellipse(0, -h * 0.855, w * 0.2, w * 0.07, 0, 0, 7); ctx.fill();
  const lg = ctx.createLinearGradient(0, -h * 0.86, 0, -h * 0.53); lg.addColorStop(0, 'rgba(255,255,255,.18)'); lg.addColorStop(1, 'rgba(0,0,0,.18)');
  ctx.fillStyle = lg; ctx.beginPath(); ctx.roundRect(-w * 0.55, -h * 0.86, w * 1.1, h * 0.33, w * 0.25); ctx.fill();
  // bras
  const arm = (side) => {
    ctx.save(); ctx.translate(side * w * 0.52, -h * 0.82); ctx.rotate(side * (0.25 + (moving ? Math.sin(ph) * side * 0.4 : 0)) + (p.jump > 0 ? -side * 2.6 : 0));
    ctx.strokeStyle = jersey === '#ffffff' ? '#eef2f6' : jersey; ctx.lineWidth = w * 0.24; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, h * 0.1); ctx.stroke();
    ctx.strokeStyle = p.skin; ctx.lineWidth = w * 0.2; ctx.beginPath(); ctx.moveTo(0, h * 0.1); ctx.lineTo(0, h * 0.26); ctx.stroke(); ctx.restore();
  };
  arm(-1); arm(1);
  // numéro
  ctx.fillStyle = gk ? '#111' : T.texte; ctx.font = `900 ${Math.round(h * 0.15)}px Arial Black, Impact, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(p.num), 0, -h * 0.7);
  // tête
  ctx.fillStyle = p.skin; ctx.beginPath(); ctx.arc(0, -h * 0.93, w * 0.3, 0, 7); ctx.fill();
  const hg = ctx.createRadialGradient(-w * 0.1, -h * 0.96, 0, 0, -h * 0.93, w * 0.32); hg.addColorStop(0, 'rgba(255,255,255,.25)'); hg.addColorStop(1, 'rgba(0,0,0,.15)');
  ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(0, -h * 0.93, w * 0.3, 0, 7); ctx.fill();
  ctx.fillStyle = p.hair; ctx.beginPath(); ctx.arc(0, -h * 0.96, w * 0.31, Math.PI * (p.long ? 0.85 : 1.05), Math.PI * (p.long ? 2.15 : 1.95)); ctx.fill();
  if (gk) { ctx.fillStyle = '#fff'; for (const sd of [-1, 1]) { ctx.beginPath(); ctx.arc(sd * w * 0.6, -h * 0.58, w * 0.15, 0, 7); ctx.fill(); } }
  ctx.restore();
}

// ---------------------------------------------------------- sprites (rendu sans GPU)
const SPR = new Map();
function playerSprite(p) {
  const s = P(p.x, 0, p.z); if (!s) return;
  const h = 1.85 * SCALE * s.k;
  const hq = Math.max(6, Math.round(h / 3) * 3);
  const moving = Math.hypot(p.vx, p.vz) > 0.4;
  const TAU = Math.PI * 2;
  const phq = moving ? Math.round((((p.run % TAU) + TAU) % TAU) / TAU * 32) % 32 : 0;
  const q = { ...p, kick: Math.round((p.kick || 0) * 8) / 8, dive: Math.round((p.dive || 0) * 8) / 8, diveDir: p.diveDir || 0, jump: p.jump > 0 ? 1 : 0 };
  const key = [p.team, p.role, p.num, p.skin, p.hair, p.boot, p.long ? 1 : 0, hq, phq, moving ? 1 : 0, q.kick, q.dive, q.diveDir, q.jump].join('|');
  let spr = SPR.get(key);
  if (!spr) {
    if (SPR.size > 3000) SPR.clear();
    const W = Math.ceil(hq * 1.6) + 4, H = Math.ceil(hq * 1.7) + 4, ox = W / 2, oy = Math.round(hq * 1.05) + 2;
    const c = mk(W, H), sv = ctx; ctx = c.getContext('2d'); inActor = true;
    try { drawPlayer(q, { x: ox, y: oy, h: hq, ph: phq / 32 * TAU, moving }); } finally { inActor = false; ctx = sv; }
    spr = { c, ox, oy }; SPR.set(key, spr);
  }
  const sc = h / hq, w = h * 0.36;
  const moving2 = Math.hypot(p.vx, p.vz) > 0.4;
  const jy = (q.jump ? Math.abs(Math.sin(p.jump * 9)) * h * 0.18 : 0) + (moving2 ? Math.abs(Math.sin(p.run * 2)) * h * 0.022 : 0);
  for (const [lx, , lz] of LIGHTS) {
    const dx = p.x - lx, dz = p.z - lz, dl = Math.hypot(dx, dz) || 1, e = P(p.x + dx / dl * 1.85 * SCALE * 0.9, 0, p.z + dz / dl * 1.85 * SCALE * 0.9);
    if (!e) continue;
    const mx = (s.x + e.x) / 2, my = (s.y + e.y) / 2, ang = Math.atan2(e.y - s.y, e.x - s.x), len = Math.hypot(e.x - s.x, e.y - s.y) / 2;
    ctx.fillStyle = 'rgba(0,20,0,.16)'; ctx.beginPath(); ctx.ellipse(mx, my, Math.max(len, w * 0.3), w * 0.22, ang, 0, 7); ctx.fill();
  }
  ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.beginPath(); ctx.ellipse(s.x, s.y, w * 0.55, w * 0.16, 0, 0, 7); ctx.fill();
  ctx.drawImage(spr.c, s.x - spr.ox * sc, s.y - jy - spr.oy * sc, spr.c.width * sc, spr.c.height * sc);
}
function playerActor(p) {
  const s = P(p.x, 0, p.z); if (!s) return; const hpx = 1.85 * SCALE * s.k, lights = [];
  for (const [lx, ly, lz] of LIGHTS) {
    const dx = p.x - lx, dz = p.z - lz, d = Math.hypot(dx, dz) || 1, L = 1.85 * SCALE * d / ly * 0.55, E = P(p.x + dx / d * L, 0, p.z + dz / d * L);
    if (E) lights.push({ sx: (E.x - s.x) / hpx, sy: (E.y - s.y) / hpx, a: 0.22 });
  }
  drawActor({ fx: s.x, fy: s.y, w: hpx * (p.dive ? 2.8 : 1.6), h: hpx, up: hpx * 1.4, down: hpx * 0.3, hBody: hpx, lights, blur: Math.max(0.8, hpx * 0.015), ao: hpx * 0.42, lightX: p.x < CX ? 0.6 : -0.6,
    paint: () => { inActor = true; try { drawPlayer(p); } finally { inActor = false; } } });
}
// ---------------------------------------------------------- ballon
const ball = { x: CX, y: 0, z: PL / 2, vx: 0, vy: 0, vz: 0, spin: 0 };
const trail = [];
function drawBall() {
  if (state === 'shot') { trail.push({ x: ball.x, y: ball.y, z: ball.z }); if (trail.length > 14) trail.shift(); } else if (trail.length) trail.shift();
  for (let i = 1; i < trail.length; i++) {
    const a = P(trail[i - 1].x, trail[i - 1].y + 1, trail[i - 1].z), b = P(trail[i].x, trail[i].y + 1, trail[i].z); if (!a || !b) continue;
    ctx.strokeStyle = `rgba(255,255,255,${i / trail.length * 0.6})`; ctx.lineWidth = i / trail.length * 0.5 * SCALE * b.k; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  const g = P(ball.x, 0, ball.z), s = P(ball.x, ball.y + 0.45 * SCALE * 0.6, ball.z); if (!g || !s) return;
  const r = 0.42 * SCALE * s.k;
  ctx.fillStyle = `rgba(0,0,0,${clamp(0.4 - ball.y * 0.03, 0.08, 0.4)})`; ctx.beginPath(); ctx.ellipse(g.x + r * 0.3, g.y, r * (1 - ball.y * 0.02), r * 0.35, 0, 0, 7); ctx.fill();
  const gr = ctx.createRadialGradient(s.x - r * 0.35, s.y - r * 0.35, r * 0.1, s.x, s.y, r);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#b9c0c9');
  ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, 7); ctx.fill();
  ctx.save(); ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, 7); ctx.clip();
  ctx.fillStyle = '#1b1f26';
  const pent = (cx, cy, rr, rot) => { ctx.beginPath(); for (let i = 0; i < 5; i++) { const a = rot + i * 1.2566; ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); };
  pent(s.x + Math.cos(ball.spin) * r * 0.12, s.y + Math.sin(ball.spin) * r * 0.08, r * 0.3, ball.spin);
  for (let i = 0; i < 5; i++) { const a = ball.spin + i * 1.2566; pent(s.x + Math.cos(a) * r * 0.82, s.y + Math.sin(a) * r * 0.82, r * 0.26, a + Math.PI); }
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.beginPath(); ctx.ellipse(s.x - r * 0.38, s.y - r * 0.42, r * 0.22, r * 0.13, -0.6, 0, 7); ctx.fill();
}

// ---------------------------------------------------------- buts et filets
const nets = { A: 0, B: 0 }; // gonflement du filet dans lequel on marque
function drawGoal(zLine, dir, bulge) {
  // dir = +1 : le filet part vers z > zLine (but du haut), -1 vers z < zLine
  const x0 = CX - GW / 2, x1 = CX + GW / 2, zb = zLine + dir * (GD + bulge * 1.2);
  const net = 'rgba(255,255,255,.35)';
  // filet du fond, côtés, dessus
  for (let i = 0; i <= 14; i++) { const x = lerp(x0, x1, i / 14); line3([[x, 0, zb], [x, GH * 0.85, zb], [x, GH, zLine + dir * 0.6]], net, 1.2); }
  for (let j = 0; j <= 7; j++) { const y = GH * 0.85 * j / 7; line3([[x0, y, zb], [x1, y, zb]], net, 1.2); }
  for (let j = 0; j <= 5; j++) { const t = j / 5; line3([[x0, GH * lerp(1, 0.85, t), lerp(zLine + dir * 0.6, zb, t)], [x1, GH * lerp(1, 0.85, t), lerp(zLine + dir * 0.6, zb, t)]], net, 1.2); }
  for (const x of [x0, x1]) for (let j = 0; j <= 6; j++) { const y = GH * j / 6; line3([[x, y, zLine], [x, Math.min(y, GH * 0.85), zb]], net, 1.2); }
  // poteaux et barre
  const pw = 0.4 * (P(CX, 0, zLine).k);
  line3([[x0, 0, zLine], [x0, GH, zLine], [x1, GH, zLine], [x1, 0, zLine]], '#7d8694', Math.max(5, pw * 1.3));
  line3([[x0, 0, zLine], [x0, GH, zLine], [x1, GH, zLine], [x1, 0, zLine]], '#f4f6f8', Math.max(4, pw));
  line3([[x0 - 0.12, 0, zLine], [x0 - 0.12, GH + 0.1, zLine], [x1 - 0.12, GH + 0.1, zLine]], 'rgba(255,255,255,.9)', Math.max(1.5, pw * 0.3));
  line3([[x0, 0, zLine], [x0, 0, zb], [x1, 0, zb], [x1, 0, zLine]], 'rgba(255,255,255,.6)', 2);
}

// ---------------------------------------------------------- foule et projecteurs
const cheer = { A: 0, B: 0 };
function personB(c2, c, f) {
  const jump = f ? Math.abs(Math.sin(f * 2.2 + c.ph)) * 0.9 : 0;
  const p = P(c.x, c.y + jump, c.z); if (!p) return;
  const s = p.k * 0.55, x = p.x, y = p.y;
  if (f && (c.ph * 100 | 0) % 3 === 0) { c2.strokeStyle = c.skin; c2.lineWidth = s * 0.22; c2.lineCap = 'round'; c2.beginPath(); c2.moveTo(x - s * 0.35, y - s * 0.9); c2.lineTo(x - s * 0.55, y - s * 2.3); c2.moveTo(x + s * 0.35, y - s * 0.9); c2.lineTo(x + s * 0.55, y - s * 2.3); c2.stroke(); }
  const g = c2.createLinearGradient(x - s * 0.5, 0, x + s * 0.5, 0); g.addColorStop(0, shade(c.col, -0.4)); g.addColorStop(0.5, c.col); g.addColorStop(1, shade(c.col, -0.5));
  c2.fillStyle = g; c2.beginPath(); c2.roundRect(x - s * 0.5, y - s * 1.05, s, s * 1.05, s * 0.3); c2.fill();
  c2.fillStyle = c.skin; c2.beginPath(); c2.arc(x, y - s * 1.32, s * 0.3, 0, 7); c2.fill();
  c2.fillStyle = 'rgba(30,20,15,.9)'; c2.beginPath(); c2.arc(x, y - s * 1.4, s * 0.31, Math.PI * 1.05, Math.PI * 1.95); c2.fill();
}
const crowdFrames = { A: [], B: [] };
function prerenderCrowd() {
  const list = CROWD.map(c => ({ c, p: P(c.x, c.y, c.z) })).filter(o => o.p).sort((a, b) => a.p.k - b.p.k);
  for (const t of ['A', 'B']) for (let f = 0; f < 3; f++) {
    const raw = mk(VW, VH), rc = raw.getContext('2d');
    for (const { c } of list) if (c.team === t) personB(rc, c, f);
    const out = mk(VW, VH), oc = out.getContext('2d'); oc.filter = 'blur(0.7px)'; oc.drawImage(raw, 0, 0); crowdFrames[t].push(out);
  }
}
function drawCrowd(t) {
  if (!S3 && !crowdFrames.A.length) prerenderCrowd();
  if (!S3) for (const k of ['A', 'B']) ctx.drawImage(crowdFrames[k][cheer[k] > 0 ? 1 + (Math.floor(t * 7) % 2) : 0], 0, 0);
  for (const c of CROWD) {
    if (!c.flag) continue;
    const jump = cheer[c.team] > 0 ? Math.abs(Math.sin(t * 9 + c.ph)) * 0.9 : Math.max(0, Math.sin(t * 1.3 + c.ph)) * 0.12;
    const p = P(c.x, c.y + jump, c.z); if (!p) continue;
    const s = p.k * 0.55;
    if (c.flag) {
      const T = TEAMS[c.team], wv = Math.sin(t * (cheer[c.team] > 0 ? 9 : 3) + c.ph);
      ctx.strokeStyle = '#ddd'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(p.x, p.y - s); ctx.lineTo(p.x, p.y - s * 5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p.x, p.y - s * 5); ctx.quadraticCurveTo(p.x + s * 2, p.y - s * (5 + wv * 0.8), p.x + s * 4, p.y - s * 5 + wv * s * 0.5);
      ctx.lineTo(p.x + s * 4, p.y - s * 3 + wv * s * 0.5); ctx.quadraticCurveTo(p.x + s * 2, p.y - s * (3 + wv * 0.8), p.x, p.y - s * 3); ctx.closePath();
      const fg = ctx.createLinearGradient(p.x, 0, p.x + s * 4, 0); fg.addColorStop(0, T.maillot); fg.addColorStop(0.5, T.bande); fg.addColorStop(1, T.maillot === '#ffffff' ? '#ffffff' : T.maillot);
      ctx.fillStyle = fg; ctx.fill();
    }
  }
  // flashs de téléphones
  for (let i = 0; i < 6; i++) {
    const c = CROWD[(Math.random() * CROWD.length) | 0], p = P(c.x, c.y + 1, c.z); if (!p) continue;
    glow(p.x, p.y, 10, '#ffffff', 0.7);
  }
}
function glow(x, y, r, col, a) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, rgba(col, a)); g.addColorStop(1, rgba(col, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.restore();
}
function drawBoards(t) {
  // panneaux LED le long des lignes de touche
  for (const side of [-1, 1]) {
    const x = side < 0 ? -2.5 : PW + 2.5;
    for (let i = 0; i < 14; i++) {
      const z0 = -2 + i * 7.9, z1 = z0 + 7.6;
      const phase = (Math.floor(t * 1.5) + i) % 4;
      const T = TEAMS[phase < 2 ? 'A' : 'B'];
      const a = P(x, 0, z0), b = P(x, 0, z1), c2 = P(x, 1.3, z1), d = P(x, 1.3, z0);
      poly([a, b, c2, d], phase % 2 ? T.maillot : T.bande);
      poly([P(x, 1.0, z0), P(x, 1.0, z1), P(x, 1.3, z1), P(x, 1.3, z0)], 'rgba(255,255,255,.18)');
    }
  }
}
const LIGHTS = [[-26, 34, PL + 26], [PW + 26, 34, PL + 26], [-26, 34, 30], [PW + 26, 34, 30]];
if (SPRITE) { // lumières et étalonnage cuits une fois dans le décor
  const sv = ctx; ctx = bg.getContext('2d');
  for (const [x, y, z] of LIGHTS) { const p = P(x, y, z); if (p) { glow(p.x, p.y, 120, '#fff6dc', 0.9); glow(p.x, p.y, 30, '#ffffff', 1); } }
  ctx = sv;
}

// ---------------------------------------------------------- état du match
let score = { A: 0, B: 0 }, pts = { A: 0, B: 0 }, series = { A: 0, B: 0 };
const SERIES_KEY = 'foot_series_' + TEAMS.A.court + '_' + TEAMS.B.court;
try { const s = JSON.parse(localStorage.getItem(SERIES_KEY) || 'null'); if (s) series = s; } catch (e) { /* rien */ }
let state = 'play', stateT = 0, scorer = null, shot = null, queue = [];
const donors = { A: new Map(), B: new Map() }, userTeam = new Map(), chatCool = new Map(), likeAcc = new Map();

const el = { sA: $('scoreA'), sB: $('scoreB'), fA: $('fillA'), fB: $('fillB'), lA: $('labA'), lB: $('labB'), gA: $('gA'), gB: $('gB'), feed: $('feed'), ann: $('ann'), annBig: $('annBig'), annSmall: $('annSmall'), flash: $('flash'), series: $('seriesTxt'), status: $('status') };
$('nameA').textContent = TEAMS.A.nom; $('nameB').textContent = TEAMS.B.nom;
for (const t of ['A', 'B']) { const n = TEAMS[t].nom.length, e = $('name' + t); e.style.fontSize = n <= 7 ? '48px' : n <= 10 ? '38px' : n <= 13 ? '32px' : '26px'; }
for (const t of ['A', 'B']) { const n = TEAMS[t].court.length; $('badge' + t).style.fontSize = n <= 3 ? '30px' : '22px'; }
$('badgeA').textContent = TEAMS.A.court; $('badgeB').textContent = TEAMS.B.court;
$('legTitleA').textContent = TEAMS.A.nom; $('legTitleB').textContent = TEAMS.B.nom;
$('goal').textContent = TO_WIN;
function renderSeries() { el.series.textContent = `MATCHS GAGNÉS : ${TEAMS.A.court} ${series.A} – ${series.B} ${TEAMS.B.court}`; }
renderSeries();
function renderGauges() {
  for (const t of ['A', 'B']) {
    const v = Math.min(pts[t], PER_GOAL);
    el['f' + t].style.width = `${v / PER_GOAL * 100}%`;
    el['l' + t].textContent = `${TEAMS[t].court}  ${Math.floor(v)} / ${PER_GOAL}` + (queue.filter(q => q === t).length ? `  (+${queue.filter(q => q === t).length} but)` : '');
    el['g' + t].classList.toggle('hot', v >= PER_GOAL * 0.8);
  }
  el.sA.textContent = score.A; el.sB.textContent = score.B;
}
// images et prix réels des cadeaux (envoyés par TikTok via le serveur, gardés en mémoire)
let GIFT_INFO = {};
try { GIFT_INFO = JSON.parse(localStorage.getItem('foot_gifts') || '{}') || {}; } catch (e) { GIFT_INFO = {}; }
const giftKey = (n) => String(n || '').toLowerCase().trim();
function learnGift(name, image, coins) {
  const k = giftKey(name); if (!k) return false;
  const old = GIFT_INFO[k] || {};
  const nu = { image: image || old.image || '', coins: coins || old.coins || 0 };
  if (nu.image === old.image && nu.coins === old.coins) return false;
  GIFT_INFO[k] = nu; try { localStorage.setItem('foot_gifts', JSON.stringify(GIFT_INFO)); } catch (e) { /* rien */ }
  return true;
}
const giftCoins = (g) => (GIFT_INFO[giftKey(g.nom)] || {}).coins || g.pieces || 1;
function renderLegend() {
  for (const t of ['A', 'B']) {
    const list = $('legList' + t); list.innerHTML = '';
    for (const g of GIFTS.filter(g => g.equipe === t).sort((a, b) => giftCoins(a) - giftCoins(b))) {
      const info = GIFT_INFO[giftKey(g.nom)] || {}, img = g.image || info.image, c = giftCoins(g), pts = g.points || c;
      const d = document.createElement('div'); d.className = 'li';
      d.innerHTML = `<div class="ic">${img ? `<img src="${esc(img)}" alt="">` : esc(g.icone || '🎁')}</div><div class="nm">${esc(g.nom)}<span class="co">🪙 ${c} pièce${c > 1 ? 's' : ''}</span></div><div class="pt">+${pts}</div>`;
      list.appendChild(d);
    }
  }
}
renderLegend();

// ---------------------------------------------------------- règles affichées
const KA = TEAMS.A.motsCles[0].toUpperCase(), KB = TEAMS.B.motsCles[0].toUpperCase();
const HINTS = [
  `🎁 Envoie un cadeau de ton équipe : ses pièces remplissent la jauge`,
  `⚽ ${PER_GOAL} pièces = 1 BUT pour ton équipe !`,
  `🏆 La première équipe à ${TO_WIN} buts gagne le match`,
  `💬 Écris ${KA} ou ${KB} dans le chat = +${(C.chat || {}).points || 1} point gratuit`,
  `❤️ Tes likes comptent aussi pour ton équipe`,
  `👇 Les cadeaux de chaque équipe sont en bas de l'écran`,
];
let hintI = 0;
function nextHint() {
  const e = $('hintTxt'); e.classList.add('out');
  setTimeout(() => { e.textContent = HINTS[hintI++ % HINTS.length]; e.classList.remove('out'); }, 400);
}
$('hintTxt').textContent = HINTS[hintI++];
setInterval(nextHint, 4500);
$('rulesList').innerHTML = [
  ['🎁', `Choisis ton camp : <span class="ca">${esc(TEAMS.A.nom)}</span> ou <span class="cb">${esc(TEAMS.B.nom)}</span>`],
  ['🪙', `Chaque cadeau ajoute ses pièces à la jauge de <span class="y">son équipe</span> (liste en bas)`],
  ['⚽', `<span class="y">${PER_GOAL} pièces = 1 BUT</span>`],
  ['🏆', `Premier à <span class="y">${TO_WIN} buts</span> = victoire !`],
  ['💬', `Gratuit : écris <span class="ca">${KA}</span> ou <span class="cb">${KB}</span> dans le chat, et like le live`],
].map(([i, t]) => `<div class="r"><i>${i}</i><div>${t}</div></div>`).join('');
let rulesT = 0;
function showRules(ms) { const e = $('rules'); e.classList.add('on'); clearTimeout(rulesT); rulesT = setTimeout(() => e.classList.remove('on'), ms || 6000); }
setTimeout(() => showRules(7000), 800);
setInterval(() => { if (state === 'play') showRules(6000); }, 75000);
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
function announce(big, small, color, ms) {
  el.annBig.textContent = big; el.annSmall.textContent = small || ''; el.annBig.style.color = color || '#fff';
  el.ann.classList.add('on'); clearTimeout(annT); annT = setTimeout(() => el.ann.classList.remove('on'), ms || 2500);
}
function flash(col) { el.flash.style.transition = 'none'; el.flash.style.background = `radial-gradient(circle at 50% 50%, ${rgba(col, 0.55)}, transparent 70%)`; el.flash.style.opacity = '1'; requestAnimationFrame(() => { el.flash.style.transition = 'opacity .8s'; el.flash.style.opacity = '0'; }); }
const tname = (t) => `<span class="t${t.toLowerCase()}">${esc(TEAMS[t].court)}</span>`;

// ---------------------------------------------------------- points et buts
function addPoints(t, n) {
  if (!(n > 0)) return;
  pts[t] += n;
  while (pts[t] >= PER_GOAL) { pts[t] -= PER_GOAL; queue.push(t); }
  renderGauges();
}
function startShot(t) {
  scorer = t; state = 'runup'; stateT = 0;
  const cur = match.owner && match.owner.team === t && match.owner.role !== 'gk' ? match.owner : null;
  const st = cur || striker(t), dir = t === 'A' ? 1 : -1, goalZ = t === 'A' ? PL : 0;
  match.owner = null; match.receiver = null; match.shotSave = false; ball.vy = 0;
  const sx = CX + rand(-10, 10), sz = goalZ - dir * rand(17, 22);
  const st0 = st; st0.x = lerp(st0.x, ball.x, 0.6); st0.z = lerp(st0.z, ball.z - dir * 1.3, 0.6);
  shot = { st, dur: clamp(Math.hypot(sx - ball.x, sz - ball.z) / 18, 0.9, 2.2), from: { x: ball.x, z: ball.z }, spot: { x: sx, z: sz }, goalZ, dir, tx: CX + (Math.random() < 0.5 ? -1 : 1) * rand(2.5, GW / 2 - 1.2), ty: rand(0.8, GH - 1.2) };
  const gk = keeper(t === 'A' ? 'B' : 'A'); gk.diveDir = shot.tx > CX ? -1 : 1; // le gardien plonge du mauvais côté
}
function goalScored() {
  $('rules').classList.remove('on');
  const t = scorer, o = t === 'A' ? 'B' : 'A';
  score[t]++; renderGauges();
  nets[o] = 1; cheer[t] = 3.2;
  for (const p of players) if (p.team === t) p.jump = 2.6;
  announce('BUT !', `${TEAMS[t].nom}  ${score.A} – ${score.B}`, t === 'A' ? '#ffffff' : '#9fdcff', 2600);
  flash(t === 'A' ? TEAMS.A.bande : TEAMS.B.bande);
  burst(t); flares(t, 14);
  punch = 1; shake = 1; punchAt = { x: CX, z: t === 'A' ? PL : 0 };
  feed(`⚽ <b>BUT</b> pour ${tname(t)} ! ${score.A} – ${score.B}`);
  state = 'goal'; stateT = 0;
}
function matchWon(t) {
  $('rules').classList.remove('on');
  series[t]++; try { localStorage.setItem(SERIES_KEY, JSON.stringify(series)); } catch (e) { /* rien */ }
  renderSeries();
  announce(`${TEAMS[t].nom}`, `REMPORTE LE MATCH ${score.A} – ${score.B} !`, t === 'A' ? '#ffffff' : '#9fdcff', 5200);
  burst(t); burst(t); cheer[t] = 6; flares(t, 24); firework(t);
  feed(`🏆 ${tname(t)} remporte le match !`);
  state = 'win'; stateT = 0;
}
function kickoff(t) {
  ball.x = CX; ball.z = PL / 2; ball.y = 0; ball.vx = ball.vz = ball.vy = 0;
  for (const p of players) { p.x = p.bx; p.z = p.bz; p.vx = p.vz = 0; p.dive = 0; p.kick = 0; p.slow = 0; }
  state = 'play'; stateT = 0; scorer = null; shot = null;
  const k = t || (Math.random() < 0.5 ? 'A' : 'B'), st = striker(k);
  st.x = CX + 0.5; st.z = PL / 2 - DIR[k] * 1.6; giveBall(st); match.holdMax = 0.6;
}

// ---------------------------------------------------------- confettis, fumigènes, feux d'artifice
const conf = [], smoke = [], fireworks = [];
let punch = 0, shake = 0, punchAt = null;
function flares(t, n) {
  const T = TEAMS[t];
  for (let i = 0; i < n; i++) {
    const side = t === 'A' ? -1 : 1, x = side < 0 ? -rand(8, 22) : PW + rand(8, 22), z = rand(5, PL - 5), y = rand(3, 14);
    smoke.push({ x, y, z, vx: rand(-1, 1), vy: rand(1.5, 3), vz: rand(-1, 1), r: rand(1.5, 3), t: 0, life: rand(5, 8), col: i % 3 ? T.bande : '#ff3b1f', flare: i % 3 === 0 });
  }
}
function firework(t) {
  const T = TEAMS[t];
  for (let k = 0; k < 4; k++) {
    const cx = rand(150, VW - 150), cy = rand(420, 700), col = [T.maillot, T.bande, '#ffd23f', '#ffffff'][k % 4];
    for (let i = 0; i < 60; i++) { const a = i / 60 * 6.283, sp = rand(150, 380); fireworks.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: -k * 0.35, life: 1.4, col }); }
  }
}
function burst(t) {
  const T = TEAMS[t];
  for (let i = 0; i < 160; i++) conf.push({ x: rand(0, VW), y: rand(-400, 0), vx: rand(-90, 90), vy: rand(300, 700), r: rand(0, 6), vr: rand(-9, 9), c: [T.maillot, T.bande, '#ffffff', '#ffd23f'][i % 4], w: rand(12, 24) });
}

// ---------------------------------------------------------- événements du live
const findRule = (g) => { const n = String(g.name || '').toLowerCase().trim(); return GIFTS.find(r => (r.id != null && String(r.id) === String(g.id)) || String(r.nom || '').toLowerCase().trim() === n); };
function teamFromText(txt) {
  const s = ' ' + String(txt || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ') + ' ';
  const has = (t) => TEAMS[t].motsCles.some(k => s.includes(' ' + k.toLowerCase() + ' '));
  const a = has('A'), b = has('B');
  return a && !b ? 'A' : b && !a ? 'B' : null;
}
function onGift(m) {
  const u = m.user || { id: '?', nick: '?' }, g = m.gift || {}, count = Math.max(1, m.count | 0);
  if (learnGift(g.name, g.image, g.coins)) renderLegend();
  const rule = findRule(g);
  let t = rule ? rule.equipe : (C.cadeau_inconnu === 'camp' ? userTeam.get(u.id) : null);
  if (!t) return;
  const n = rule && rule.points ? rule.points * count : (g.coins || (rule && rule.pieces) || 1) * count;
  userTeam.set(u.id, t);
  const d = donors[t].get(u.id) || { n: u.nick, c: 0 }; d.c += n; d.n = u.nick; donors[t].set(u.id, d); renderDonors();
  addPoints(t, n);
  feed(`${esc(rule ? rule.icone || '🎁' : '🎁')} <b>${esc(u.nick)}</b> +${fmt(n)} pour ${tname(t)}`);
}
function onChat(m) {
  const u = m.user || {}, t = teamFromText(m.text); if (!t) return;
  userTeam.set(u.id, t);
  const now = performance.now() / 1000, last = chatCool.get(u.id) || -1e9, cfg = C.chat || { points: 1, attente: 10 };
  if (now - last < cfg.attente) return;
  chatCool.set(u.id, now);
  addPoints(t, cfg.points);
}
function onLike(m) {
  const u = m.user || {}, t = userTeam.get(u.id), cfg = C.likes; if (!t || !cfg) return;
  const v = (likeAcc.get(u.id) || 0) + Math.max(1, m.count | 0);
  const n = Math.floor(v / cfg.tous_les); likeAcc.set(u.id, v % cfg.tous_les);
  if (n > 0) addPoints(t, n * cfg.points);
}
// ---------------------------------------------------------- nouvel abonné : bandeau + son
let audioCtx = null;
function chime() {
  const cfg = C.abonnement || {}; if (cfg.son === false) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t0 = audioCtx.currentTime, vol = cfg.volume == null ? 0.6 : cfg.volume;
    const out = audioCtx.createGain(); out.gain.value = vol; out.connect(audioCtx.destination);
    // petit carillon montant : do – mi – sol – do
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain(), o2 = audioCtx.createOscillator(), g2 = audioCtx.createGain();
      const s = t0 + i * 0.09;
      o.type = 'sine'; o.frequency.value = f; o2.type = 'triangle'; o2.frequency.value = f * 2;
      g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.35, s + 0.015); g.gain.exponentialRampToValueAtTime(0.001, s + 0.9);
      g2.gain.setValueAtTime(0, s); g2.gain.linearRampToValueAtTime(0.08, s + 0.01); g2.gain.exponentialRampToValueAtTime(0.001, s + 0.4);
      o.connect(g).connect(out); o2.connect(g2).connect(out); o.start(s); o2.start(s); o.stop(s + 1); o2.stop(s + 0.5);
    });
  } catch (e) { /* son indisponible */ }
}
const followQueue = [];
let followBusy = false;
function showFollow(u) {
  followQueue.push(u);
  if (followQueue.length > 6) followQueue.splice(0, followQueue.length - 6);
  if (!followBusy) nextFollow();
}
function nextFollow() {
  const u = followQueue.shift(); if (!u) { followBusy = false; return; }
  followBusy = true;
  const el2 = $('follow'), av = $('followAv'), t = userTeam.get(u.id);
  $('followName').textContent = u.nick || 'Nouvel abonné';
  const pts2 = (C.abonnement || {}).points || 0;
  $('followTxt').textContent = t && pts2 > 0 ? `+${pts2} points pour ${TEAMS[t].court} !` : 'Merci pour l\'abonnement !';
  if (u.avatar) { av.style.backgroundImage = `url("${String(u.avatar).replace(/"/g, '')}")`; av.textContent = ''; }
  else { av.style.backgroundImage = ''; av.textContent = '➕'; }
  el2.classList.add('on'); chime();
  setTimeout(() => { el2.classList.remove('on'); setTimeout(nextFollow, 450); }, 3200);
}
function onFollow(m) {
  const u = m.user || { id: '?', nick: '?' };
  showFollow(u);
  const t = userTeam.get(u.id), pts2 = (C.abonnement || {}).points || 0;
  if (t && pts2 > 0) addPoints(t, pts2);
  feed(`➕ <b>${esc(u.nick)}</b> s'abonne${t && pts2 > 0 ? ` : +${pts2} pour ${tname(t)}` : ' !'}`);
}
function setStatus(text, cls) { el.status.textContent = text; el.status.className = cls || ''; }
function handle(m) {
  if (!m || typeof m !== 'object') return;
  if (m.type === 'reload') { setTimeout(() => location.reload(), 300); return; }
  if (m.type === 'resetSeries') { series = { A: 0, B: 0 }; try { localStorage.removeItem(SERIES_KEY); } catch (e) { /* rien */ } renderSeries(); return; }
  if (m.type === 'giftlist') { let ch = false; for (const g of m.gifts || []) ch = learnGift(g.name, g.image, g.coins) || ch; if (ch) renderLegend(); return; }
  if (m.type === 'gift') onGift(m); else if (m.type === 'chat') onChat(m); else if (m.type === 'like') onLike(m); else if (m.type === 'follow') onFollow(m);
  else if (m.type === 'status') setStatus(m.text, m.state === 'live' ? 'live' : m.state === 'connecting' ? 'wait' : 'err');
}
window.FootDuel = { handle, _step: (sec) => { let t = performance.now() / 1000; for (let k = 0; k < sec / 0.02; k++) { t += 0.02; update(0.02, t); } }, dbg: () => ({ owner: match.owner ? match.owner.team + match.owner.num : null, recv: match.receiver ? match.receiver.team + match.receiver.num : null, shot: match.shotSave, ball: [ball.x.toFixed(1), ball.z.toFixed(1)], state }) };

addEventListener('pointerdown', () => { try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch (e) { /* rien */ } }, { once: true });
const FORCE_DEMO = window.FORCE_DEMO || /[?&]demo/.test(location.search);
function connectWS() {
  const url = (location.protocol === 'http:' || location.protocol === 'https:') ? (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws' : 'ws://localhost:8080/ws';
  let ws; try { ws = new WebSocket(url); } catch (e) { setStatus('Serveur introuvable', 'err'); return; }
  ws.onopen = () => setStatus('Serveur connecté', 'wait');
  ws.onmessage = (ev) => { try { handle(JSON.parse(ev.data)); } catch (e) { /* ignoré */ } };
  ws.onclose = () => { setStatus('Serveur non connecté', 'err'); setTimeout(connectWS, 3000); };
}
if (window.FORCE_DEMO) setStatus('Démo', 'wait'); else connectWS();

// ---------------------------------------------------------- panneau de test
const NAMES = ['Brian', 'Julie', 'Cricri', 'maxence360', 'Yann', 'Lola_44', 'Nino', 'Sarah.b', 'Kevin_TTV', 'Inès', 'Toto', 'Mélanie', 'Rayan13', 'Enzo75'];
const fake = () => { const n = NAMES[Math.random() * NAMES.length | 0]; return { id: n + (Math.random() * 3 | 0), nick: n }; };
const demo = $('demo');
const toggleDemo = (f) => demo.classList.toggle('on', f != null ? f : !demo.classList.contains('on'));
$('demoBtn').onclick = () => toggleDemo();
addEventListener('keydown', e => { if (e.key === 'd' || e.key === 'D') toggleDemo(); });
const sim = (g) => handle({ type: 'gift', user: fake(), gift: { name: g.nom, coins: giftCoins(g) }, count: 1 });
for (const g of GIFTS) { const b = document.createElement('button'); b.className = g.equipe === 'A' ? 'a' : 'b'; b.textContent = `${g.icone || '🎁'} ${g.nom} (${g.pieces || 1})`; b.onclick = () => sim(g); $('demo' + g.equipe).appendChild(b); }
$('dChatA').onclick = () => handle({ type: 'chat', user: fake(), text: TEAMS.A.motsCles[0] });
$('dChatB').onclick = () => handle({ type: 'chat', user: fake(), text: 'allez l' + TEAMS.B.motsCles[0] });
$('dFollow').onclick = () => { const u = fake(); if (Math.random() < 0.6) userTeam.set(u.id, Math.random() < 0.5 ? 'A' : 'B'); handle({ type: 'follow', user: u }); };
$('dLikes').onclick = () => { const u = fake(); userTeam.set(u.id, Math.random() < 0.5 ? 'A' : 'B'); handle({ type: 'like', user: u, count: 100 }); };
$('dReset').onclick = () => { series = { A: 0, B: 0 }; try { localStorage.removeItem(SERIES_KEY); } catch (e) { /* rien */ } score = { A: 0, B: 0 }; pts = { A: 0, B: 0 }; queue = []; renderSeries(); renderGauges(); kickoff(); };
let auto = false, autoT = 0;
const setAuto = (v) => { auto = v; $('dAuto').textContent = auto ? '⏸️ Démo auto' : '▶️ Démo auto'; };
$('dAuto').onclick = () => setAuto(!auto);
if (FORCE_DEMO) { toggleDemo(true); setAuto(true); }
function autoStep(dt) {
  if (!auto) return; autoT -= dt; if (autoT > 0) return; autoT = rand(0.25, 1.1);
  const r = Math.random();
  if (r < 0.04) { const u = fake(); userTeam.set(u.id, Math.random() < 0.5 ? 'A' : 'B'); handle({ type: 'follow', user: u }); return; }
  if (r < 0.35) { handle({ type: 'chat', user: fake(), text: Math.random() < 0.5 ? 'PSG !!' : 'allez l\'OM' }); return; }
  const w = GIFTS.map(g => 1 / Math.pow(g.pieces || 1, 0.55)); let s = w.reduce((a, b) => a + b, 0) * Math.random();
  for (let i = 0; i < GIFTS.length; i++) { s -= w[i]; if (s <= 0) { sim(GIFTS[i]); return; } }
}

// ---------------------------------------------------------- simulation
function movePlayer(p, tx, tz, speed, dt) {
  const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
  const sp = d > 0.3 ? Math.min(speed, d * 2) : 0;
  const vx = d > 0 ? dx / d * sp : 0, vz = d > 0 ? dz / d * sp : 0;
  // accélération douce, freinage plus net : le joueur ne se met pas à l'arrêt instantanément
  const speedNow = Math.hypot(p.vx, p.vz), speedWant = Math.hypot(vx, vz);
  const rate = speedWant >= speedNow ? 2.2 : 3.6;
  p.vx = lerp(p.vx, vx, Math.min(1, dt * rate)); p.vz = lerp(p.vz, vz, Math.min(1, dt * rate));
  p.x += p.vx * dt; p.z += p.vz * dt;
  p.run += Math.hypot(p.vx, p.vz) * dt * 1.2;
}
// ---------------------------------------------------------- intelligence de jeu
const DIR = { A: 1, B: -1 }, OWN = { A: 0, B: PL }, OPP = (t) => (t === 'A' ? 'B' : 'A');
const match = { owner: null, receiver: null, hold: 0, holdMax: 1.5, shotSave: false, keeperHold: 0 };
const pops = [];
const teamPl = (t, withGk) => players.filter(p => p.team === t && (withGk || p.role !== 'gk'));
function facing(p) { const sp = Math.hypot(p.vx, p.vz); return sp > 0.6 ? { x: p.vx / sp, z: p.vz / sp } : { x: 0, z: DIR[p.team] }; }
function nearest(list, x, z, skip) { let b = null, bd = 1e9; for (const p of list) { if (p === skip) continue; const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; b = p; } } return [b, bd]; }
function giveBall(p) { match.owner = p; match.receiver = null; match.hold = 0; match.holdMax = rand(0.7, 2.2); match.shotSave = false; ball.y = 0; ball.vy = 0; }
function kickBall(tx, tz, speed, loft) { const dx = tx - ball.x, dz = tz - ball.z, d = Math.hypot(dx, dz) || 1; ball.vx = dx / d * speed; ball.vz = dz / d * speed; ball.vy = loft || 0; match.owner = null; }
function pop(x, z, text, col) { pops.push({ x, z, text, col, t: 0 }); }
function passFrom(p) {
  const t = p.team, dir = DIR[t], opps = teamPl(OPP(t), true);
  let best = null, bs = -1e9;
  for (const m of teamPl(t, true)) {
    if (m === p) continue;
    const dx = m.x - p.x, dz = m.z - p.z, d = Math.hypot(dx, dz);
    if (d < 4 || d > 48) continue;
    let open = 99;
    for (const o of opps) { const k = clamp(((o.x - p.x) * dx + (o.z - p.z) * dz) / (d * d), 0, 1); open = Math.min(open, Math.hypot(o.x - (p.x + dx * k), o.z - (p.z + dz * k))); }
    const sc = dz * dir * 0.12 + Math.min(open, 8) * 0.9 - d * 0.04 + (m.role === 'gk' ? -8 : 0) + rand(0, 2.5);
    if (sc > bs) { bs = sc; best = m; }
  }
  if (!best) return false;
  const tx = best.x + best.vx * 0.5, tz = best.z + best.vz * 0.5, d = Math.hypot(tx - ball.x, tz - ball.z);
  p.kick = 0.6; kickBall(tx, tz, clamp(d * 1.4 + 7, 14, 30), d > 26 ? 7 : 0); match.receiver = best;
  return true;
}
function playSim(dt, now) {
  for (const p of players) { if (p.slow > 0) p.slow -= dt; if (p.dive > 0 && !(match.shotSave && match.receiver === p)) p.dive = Math.max(0, p.dive - dt * 1.5); }
  // --- ballon libre (passe, tir, rebond)
  if (!match.owner) {
    ball.x += ball.vx * dt; ball.z += ball.vz * dt; ball.y += ball.vy * dt; ball.vy -= 22 * dt;
    if (ball.y < 0) { ball.y = 0; ball.vy = ball.vy < -4 ? -ball.vy * 0.35 : 0; }
    const fr = Math.exp(-(ball.y > 0.1 || match.shotSave ? 0.15 : 0.8) * dt); ball.vx *= fr; ball.vz *= fr;
    if (match.shotSave && Math.hypot(ball.vx, ball.vz) < 5) { const gk = keeper(ball.z < PL / 2 ? 'A' : 'B'); giveBall(gk); match.keeperHold = 1.1; }
    ball.spin += Math.hypot(ball.vx, ball.vz) * dt * 0.8;
    if (match.shotSave && (ball.z < 1.2 || ball.z > PL - 1.2)) {
      const gk = keeper(ball.z < PL / 2 ? 'A' : 'B'); giveBall(gk); match.keeperHold = 1.1; pop(gk.x, gk.z, 'ARRÊT !', '#ffffff');
    }
    if (ball.x < 0.6 || ball.x > PW - 0.6) { ball.vx *= -0.5; ball.x = clamp(ball.x, 0.6, PW - 0.6); }
    if (ball.z < 1 || ball.z > PL - 1) { ball.vz *= -0.5; ball.z = clamp(ball.z, 1, PL - 1); }
    if (!match.owner && ball.y < 1.6) {
      let got = null, gd = 1e9;
      for (const p of players) {
        if (p.slow > 0) continue;
        const d = Math.hypot(p.x - ball.x, p.z - ball.z), r = p === match.receiver ? 2.3 : p.role === 'gk' ? 2.6 : 1.7;
        if (d < r && d < gd) { gd = d; got = p; }
      }
      if (got) {
        const wasShot = match.shotSave, intended = match.receiver;
        if (wasShot && got.role === 'gk') { pop(got.x, got.z, 'ARRÊT !', '#ffffff'); match.keeperHold = 1.1; }
        else if (intended && got.team !== intended.team) pop(got.x, got.z, 'INTERCEPTION', TEAMS[got.team].pal.feed);
        giveBall(got); if (wasShot && got.role === 'gk') match.keeperHold = 1.1;
      }
    }
  }
  // --- porteur du ballon
  if (match.owner) {
    const p = match.owner, t = p.team, dir = DIR[t], oT = OPP(t), goalZ = OWN[oT];
    match.hold += dt;
    if (p.role === 'gk') {
      movePlayer(p, clamp(p.x, CX - 5, CX + 5), OWN[t] + dir * 4, 3, dt);
      match.keeperHold -= dt;
      if (match.keeperHold <= 0 && match.hold > 0.9) { if (!passFrom(p)) { p.kick = 1; kickBall(CX + rand(-18, 18), OWN[t] + dir * 50, 27, 10); } }
    } else {
      const toGoal = Math.abs(goalZ - p.z);
      const tx = clamp(p.x + Math.sin(now * 0.9 + p.id * 1.7) * 4 + (CX - p.x) * (toGoal < 30 ? 0.35 : 0.05), 3, PW - 3);
      movePlayer(p, tx, p.z + dir * 9, 6.3 * (p.slow > 0 ? 0.4 : 1), dt);
      const [o, od] = nearest(teamPl(oT), p.x, p.z);
      if (toGoal < 26 && !queue.length && match.hold > 0.4 && Math.random() < dt * 0.9) {
        p.kick = 1; kickBall(CX + rand(-GW / 2 - 4, GW / 2 + 4), goalZ, 34, rand(2, 6));
        match.shotSave = true; match.receiver = keeper(oT);
        const gk = keeper(oT); gk.diveDir = Math.sign(ball.vx || 1) * -1;
      } else if (match.hold > match.holdMax || od < 3.2 || toGoal < 9) {
        if (!passFrom(p) && (match.hold > match.holdMax + 1 || od < 2.2)) { p.kick = 1; kickBall(clamp(p.x + rand(-20, 20), 6, PW - 6), p.z + dir * rand(28, 40), 26, 9); }
      } else if (o && od < 1.6) {
        const fav = clamp((pts[oT] - pts[t]) / PER_GOAL, -1, 1);
        if (Math.random() < dt * (1.5 + fav * 1.3)) { p.slow = 0.9; o.kick = 0.5; giveBall(o); pop(o.x, o.z, 'TACLE !', TEAMS[o.team].pal.feed); }
      }
    }
    if (match.owner) {
      const q = match.owner, f = facing(q);
      ball.x = q.x + f.x * 1.5; ball.z = q.z + f.z * 1.5; ball.y = 0; ball.vx = q.vx; ball.vz = q.vz;
      ball.spin += Math.hypot(q.vx, q.vz) * dt * 0.8;
    }
  }
  // --- déplacements sans ballon
  const possT = match.owner ? match.owner.team : match.receiver && !match.shotSave ? match.receiver.team : null;
  const chasers = {};
  if (!match.owner) for (const t of ['A', 'B']) chasers[t] = nearest(teamPl(t), ball.x, ball.z)[0];
  let presser = null, cover = null;
  if (match.owner && match.owner.role !== 'gk') { const list = teamPl(OPP(match.owner.team)); presser = nearest(list, match.owner.x, match.owner.z)[0]; cover = nearest(list, match.owner.x, match.owner.z, presser)[0]; }
  for (const p of players) {
    if (p === match.owner) continue;
    const t = p.team, dir = DIR[t], own = OWN[t], sp = p.slow > 0 ? 0.4 : 1;
    if (p.role === 'gk') {
      let tx = CX + (ball.x - CX) * 0.28, tz = own + dir * (Math.abs(ball.z - own) < 25 ? 3.5 : 1.8);
      if (match.shotSave && match.receiver === p) {
        const tt = Math.abs(own - ball.z) / Math.max(1, Math.abs(ball.vz));
        tx = ball.x + ball.vx * tt; tz = own + dir * 1.2;
        if (Math.abs(tx - p.x) > 1.5 && tt < 0.4) { p.diveDir = tx > p.x ? -1 : 1; p.dive = Math.min(0.7, p.dive + dt * 3); }
      }
      movePlayer(p, clamp(tx, CX - GW / 2 + 0.8, CX + GW / 2 - 0.8), tz, 7 * sp, dt);
      continue;
    }
    if (p === match.receiver) { movePlayer(p, ball.x + ball.vx * 0.35, ball.z + ball.vz * 0.35, 8.5 * sp, dt); continue; }
    if (!match.owner && chasers[t] === p && !match.shotSave) { movePlayer(p, ball.x, ball.z, 8 * sp, dt); continue; }
    if (p === presser) { const q = match.owner, g = OWN[t]; movePlayer(p, q.x + (CX - q.x) * 0.05, q.z + (g - q.z) * 0.04, 7.6 * sp, dt); continue; }
    const depth = Math.abs(p.bz - own), prog = clamp(Math.abs(ball.z - own), 0, PL);
    let tx, tz;
    // zone par poste : la largeur suit peu le ballon, pour que les joueurs restent étalés
    if (possT === t) { tz = own + dir * (depth * 0.55 + prog * 0.6 + 5); tx = CX + (p.bx - CX) * 1.15 + (ball.x - CX) * 0.1; }
    else { tz = own + dir * (depth * 0.45 + prog * 0.42); tx = CX + (p.bx - CX) * 0.85 + (ball.x - CX) * 0.15; }
    if (p === cover) { tx = lerp(tx, ball.x, 0.5); tz = lerp(tz, own + dir * Math.max(8, Math.abs(ball.z - own) - 8), 0.6); }
    tx += Math.sin(now * 0.5 + p.id) * 0.6;
    movePlayer(p, clamp(tx, 2, PW - 2), clamp(tz, 3, PL - 3), (Math.hypot(tx - p.x, tz - p.z) > 10 ? 7 : 5) * sp, dt);
  }
  // séparation : les joueurs ne se superposent pas
  for (let i = 0; i < players.length; i++) for (let j = i + 1; j < players.length; j++) {
    const a = players[i], b = players[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), min = a.team === b.team ? 3 : 2;
    if (d > 0.01 && d < min) { const push = (min - d) * 0.25, ux = dx / d, uz = dz / d; if (a !== match.owner) { a.x -= ux * push; a.z -= uz * push; } if (b !== match.owner) { b.x += ux * push; b.z += uz * push; } }
  }
  for (const p of pops) p.t += dt;
  for (let i = pops.length - 1; i >= 0; i--) if (pops[i].t > 1.4) pops.splice(i, 1);
}
let wanderT = 0;
function update(dt, t) {
  autoStep(dt);
  for (const k of ['A', 'B']) { if (cheer[k] > 0) cheer[k] -= dt; if (nets[k] > 0) nets[k] = Math.max(0, nets[k] - dt * 0.6); }
  for (const p of players) { if (p.jump > 0) p.jump = Math.max(0, p.jump - dt); if (p.kick > 0) p.kick = Math.max(0, p.kick - dt * 3); }
  const momentum = clamp((pts.A - pts.B) / PER_GOAL, -1, 1);
  if (state === 'play') {
    wanderT += dt; void momentum;
    playSim(dt, t);
    if (queue.length && (!match.owner || match.owner.role !== 'gk' || match.hold > 0.3)) startShot(queue.shift());
  } else if (state === 'runup') {
    stateT += dt;
    const dur = shot.dur, k = clamp(stateT / dur, 0, 1), e = k * k * (3 - 2 * k);
    ball.x = lerp(shot.from.x, shot.spot.x, e); ball.z = lerp(shot.from.z, shot.spot.z, e); ball.y = 0; ball.spin += dt * 8;
    const st = shot.st, wx = ball.x, wz = ball.z - shot.dir * 1.3;
    st.vx = (wx - st.x) / Math.max(dt, 1e-3); st.vz = (wz - st.z) / Math.max(dt, 1e-3);
    st.x = lerp(st.x, wx, Math.min(1, dt * 10)); st.z = lerp(st.z, wz, Math.min(1, dt * 10)); st.run += dt * 14;
    for (const p of players) if (p !== shot.st && p.role !== 'gk') movePlayer(p, p.x + (ball.x - p.x) * 0.3, p.z + (ball.z - p.z) * 0.3, 5, dt);
    if (stateT >= shot.dur) { state = 'shot'; stateT = 0; shot.st.kick = 1; }
  } else if (state === 'shot') {
    stateT += dt;
    const k = clamp(stateT / 0.55, 0, 1);
    ball.x = lerp(shot.spot.x, shot.tx, k); ball.z = lerp(shot.spot.z, shot.goalZ + shot.dir * 1.5, k);
    ball.y = shot.ty * Math.sin(k * Math.PI * 0.6) / Math.sin(Math.PI * 0.6); ball.spin += dt * 30;
    const gk = keeper(scorer === 'A' ? 'B' : 'A'); gk.dive = clamp(stateT / 0.35, 0, 1); gk.x += gk.diveDir * dt * 9;
    if (k >= 1) goalScored();
  } else if (state === 'goal') {
    stateT += dt;
    if (stateT > 3.2) { if (score[scorer] >= TO_WIN) matchWon(scorer); else kickoff(OPP(scorer)); }
  } else if (state === 'win') {
    stateT += dt;
    if (stateT > 5.5) { score = { A: 0, B: 0 }; renderGauges(); kickoff(); showRules(6000); }
  }
  for (const c of conf) { c.x += c.vx * dt; c.y += c.vy * dt; c.r += c.vr * dt; }
  for (const m of smoke) { m.t += dt; m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt; m.r += dt * 1.6; }
  for (let i = smoke.length - 1; i >= 0; i--) if (smoke[i].t > smoke[i].life) smoke.splice(i, 1);
  for (const f of fireworks) { f.t += dt; if (f.t > 0) { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += 160 * dt; f.vx *= 0.985; } }
  for (let i = fireworks.length - 1; i >= 0; i--) if (fireworks[i].t > fireworks[i].life) fireworks.splice(i, 1);
  punch = Math.max(0, punch - dt * 0.55); shake = Math.max(0, shake - dt * 1.6);
  for (let i = conf.length - 1; i >= 0; i--) if (conf[i].y > VH + 40) conf.splice(i, 1);
  void t;
}

// ---------------------------------------------------------- rendu
// ---------------------------------------------------------- VRAIE 3D (WebGL2)
const F3 = window.Foot3D, M3 = F3 && F3.M, rgb = (h) => F3.hexRGB(h && h[0] === '#' ? h : '#ffffff');
let S3 = null, K3 = null, OVK = 1;
const tex3 = {}, kitCache = {};
function canvasOf(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function initGL() {
  const LITE = GL_OK === 'lite', ECH = LITE ? ((/[?&]echelle=1\b/.test(location.search)) ? 1 : 0.42) : 1, glc = LITE ? canvasOf(Math.round(VW * ECH), Math.round(VH * ECH)) : canvasOf(VW, VH); glc.id = 'gl3d';
  glc.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;background:linear-gradient(#020309,#0b1020 40%,#0d1426)';
  cv.parentNode.insertBefore(glc, cv);
  S3 = F3.create(glc, {
    lite: LITE, logicalW: VW, logicalH: VH,
    camera: { x: CAM.x, y: CAM.y, z: CAM.z, F: CAM.F, ang: ANG, near: 40, far: 700 }, low: R.isLow(),
    lights: LIGHTS.map(([x, y, z]) => ({ pos: [x, y * 2.4, z], col: [0.95, 0.92, 0.85] })), // projecteurs placés plus haut : ombres moins longues
    shadowCenter: [CX, 0, PL / 2], shadowRadius: 74,
    postFx: { dof: 0.55, focusNear: 1, focusFar: 260, range: 120, bloom: 0.5, vig: 0.5, grain: 0.03, skyTop: [0.008, 0.01, 0.025], skyBot: [0.04, 0.05, 0.09] },
    env: { sky: [0.09, 0.1, 0.14], gnd: [0.03, 0.05, 0.03], fog: [0.03, 0.035, 0.06], fogD: 0.0006, expo: 0.95 },
  });
  S3.lite = LITE; K3 = F3.humanKit(S3);
  // mode léger : la surcouche 2D (drapeaux, confettis, fumigènes) est aussi calculée en demi-résolution
  if (LITE) { OVK = ECH >= 1 ? 1 : 0.5; cv.width = Math.round(VW * OVK); cv.height = Math.round(VH * OVK); }
  K3.ball = S3.mesh(F3.sphereGeo(24, 16));
  K3.cyl = S3.mesh(F3.lathe([[1, 0.0001], [1, 1], [0, 1], [0, 0.0001]], 16));
  tex3.ball = S3.texture(ballCanvas());
  buildPitch3D(); buildStadium3D(); buildGoals3D();
  S3.setCrowd(CROWD.filter((c, i) => !S3.lite || i % 2 === 0).map(c => ({ x: c.x, y: c.y - 0.2, z: c.z, ph: (c.ph / 6.283) % 1, col: rgb(c.col), skin: rgb(c.skin), team: c.team === 'A' ? 0 : 1 })), 1.25);
}
function buildPitch3D() {
  const X0 = -8, X1 = PW + 8, Z0 = -14, Z1 = PL + 8, W = 2048, H = 2048, c = canvasOf(W, H), x = c.getContext('2d'), img = x.createImageData(W, H), D = img.data;
  const LP = LIGHTS.map(([a, , b]) => [a, b]);
  for (let j = 0; j < H; j++) {
    const z = Z0 + (j + 0.5) / H * (Z1 - Z0);
    for (let i = 0; i < W; i++) {
      const wx = X0 + (i + 0.5) / W * (X1 - X0), inG = wx >= -4 && wx <= PW + 4 && z >= -4 && z <= PL + 4;
      let r, g, b;
      if (!inG) { r = 24; g = 70; b = 34; }
      else { if (Math.floor(z / (PL / 20)) & 1) { r = 46; g = 142; b = 60; } else { r = 38; g = 124; b = 51; } if (wx >= 0 && wx <= PW && (Math.floor(wx / (PW / 8)) & 1)) { r *= 1.045; g *= 1.045; b *= 1.045; } }
      const m = (0.86 + 0.3 * R.fbm(wx * 0.06, z * 0.06, 3)) * (1 + (R.fbm(wx * 1.4, z * 1.4, 2) - 0.5) * 0.24) * (1 + (R.hash(i, j) - 0.5) * 0.12);
      r *= m; g *= m; b *= m;
      if (inG) {
        let w = 0;
        for (const zz of [3.2, PL - 3.2]) w = Math.max(w, Math.exp(-((wx - CX) * (wx - CX) / 45 + (z - zz) * (z - zz) / 7)));
        for (const zz of [11, PL - 11]) w = Math.max(w, 0.85 * Math.exp(-((wx - CX) * (wx - CX) / 2.2 + (z - zz) * (z - zz) / 2.2)));
        w = Math.max(w, 0.4 * Math.exp(-((wx - CX) * (wx - CX) / 5 + (z - PL / 2) * (z - PL / 2) / 5)));
        w *= R.smooth(0.3, 0.65, R.fbm(wx * 0.8, z * 0.8, 3) + w * 0.25);
        if (w > 0.01) { const k = w * 0.8; r = lerp(r, 112 * m, k); g = lerp(g, 90 * m, k); b = lerp(b, 58 * m, k); }
      }
      const o = (j * W + i) * 4; D[o] = r; D[o + 1] = g; D[o + 2] = b; D[o + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  const tx = (a) => (a - X0) / (X1 - X0) * W, ty = (z) => (z - Z0) / (Z1 - Z0) * H;
  x.lineCap = 'round'; x.lineJoin = 'round';
  const L = (pts) => { for (const [lw, col] of [[0.34, 'rgba(255,255,255,.3)'], [0.24, 'rgba(250,252,250,.93)']]) { x.strokeStyle = col; x.lineWidth = lw * W / (X1 - X0); x.beginPath(); pts.forEach(([a, z], k) => (k ? x.lineTo(tx(a), ty(z)) : x.moveTo(tx(a), ty(z)))); x.stroke(); } };
  const circle = (cx, cz, rad, a0 = 0, a1 = Math.PI * 2) => { const pts = []; for (let i = 0; i <= 80; i++) { const a = a0 + (a1 - a0) * i / 80; pts.push([cx + Math.cos(a) * rad, cz + Math.sin(a) * rad]); } L(pts); };
  L([[0, 0], [PW, 0], [PW, PL], [0, PL], [0, 0]]); L([[0, PL / 2], [PW, PL / 2]]); circle(CX, PL / 2, 9.15);
  for (const [zg, dir] of [[0, 1], [PL, -1]]) {
    L([[CX - 20.16, zg], [CX - 20.16, zg + dir * 16.5], [CX + 20.16, zg + dir * 16.5], [CX + 20.16, zg]]);
    L([[CX - 9.16, zg], [CX - 9.16, zg + dir * 5.5], [CX + 9.16, zg + dir * 5.5], [CX + 9.16, zg]]);
    const a = Math.acos(5.5 / 9.15);
    if (dir > 0) circle(CX, 11, 9.15, Math.PI / 2 - (Math.PI / 2 - a), Math.PI / 2 + (Math.PI / 2 - a)); else circle(CX, PL - 11, 9.15, -Math.PI / 2 - (Math.PI / 2 - a), -Math.PI / 2 + (Math.PI / 2 - a));
    x.fillStyle = '#fff'; x.beginPath(); x.arc(tx(CX), ty(zg + dir * 11), 0.25 * W / (X1 - X0), 0, 7); x.fill();
  }
  x.fillStyle = '#fff'; x.beginPath(); x.arc(tx(CX), ty(PL / 2), 0.3 * W / (X1 - X0), 0, 7); x.fill();
  for (const [cx0, cz0] of [[0, 0], [PW, 0], [0, PL], [PW, PL]]) { const a0 = cx0 === 0 ? (cz0 === 0 ? 0 : -Math.PI / 2) : (cz0 === 0 ? Math.PI / 2 : Math.PI); circle(cx0, cz0, 1, a0, a0 + Math.PI / 2); }
  tex3.pitch = S3.texture(c);
  S3.addStatic(S3.mesh(F3.quadGeo([X0, 0, Z0], [X1, 0, Z0], [X1, 0, Z1], [X0, 0, Z1], [0, 1, 0])), M3.id(), { tex: tex3.pitch, rough: 0.92, spec: 0.05, rim: 0, det: 0.35, detScale: 0.8, recv: true });
  S3.addStatic(S3.mesh(F3.quadGeo([-120, -0.02, -120], [PW + 120, -0.02, -120], [PW + 120, -0.02, PL + 120], [-120, -0.02, PL + 120], [0, 1, 0])), M3.id(), { col: [0.07, 0.09, 0.12], rough: 0.9, spec: 0.02, rim: 0 });
}
function buildStadium3D() {
  const parts = [], box = (cx, cy, cz, w, h, d, col) => parts.push({ g: F3.boxGeo(w, h, d), m: M3.T(cx, cy, cz), col });
  const tiers = 14;
  for (let i = 0; i < tiers; i++) {
    const y0 = i * 1.5, y1 = y0 + 1.5, d0 = 6 + i * 2.2, k = i / tiers, riser = [0.12 + k * 0.03, 0.14 + k * 0.03, 0.2 + k * 0.03], tread = [0.2 + k * 0.04, 0.22 + k * 0.04, 0.3 + k * 0.04];
    const zl = PL + 24, zc = (PL) / 2;
    box(-d0 - 1.1, y1 - 0.75, zc, 2.2, 1.5, zl, riser); box(-d0 - 1.1, y1 - 0.05, zc, 2.2, 0.1, zl, tread);
    box(PW + d0 + 1.1, y1 - 0.75, zc, 2.2, 1.5, zl, riser); box(PW + d0 + 1.1, y1 - 0.05, zc, 2.2, 0.1, zl, tread);
    box(CX, y1 - 0.75, PL + d0 + 1.1, PW + 2 * d0 + 4.4, 1.5, 2.2, riser); box(CX, y1 - 0.05, PL + d0 + 1.1, PW + 2 * d0 + 4.4, 0.1, 2.2, tread);
  }
  // toits
  const ty = tiers * 1.5 + 6, dd = 6 + tiers * 2.2;
  box(-dd + 2, ty, PL / 2, 14, 0.8, PL + 26, [0.07, 0.08, 0.11]); box(PW + dd - 2, ty, PL / 2, 14, 0.8, PL + 26, [0.07, 0.08, 0.11]); box(CX, ty, PL + dd - 2, PW + 2 * dd, 0.8, 14, [0.07, 0.08, 0.11]);
  // mâts des projecteurs
  for (const [lx, ly, lz] of LIGHTS) { box(lx, ly / 2, lz, 1.2, ly, 1.2, [0.2, 0.22, 0.28]); box(lx, ly, lz, 7, 4, 1.2, [0.1, 0.11, 0.14]); }
  S3.addStatic(S3.mesh(F3.merge(parts)), M3.id(), { rough: 0.8, spec: 0.1, rim: 0.05 });
  const lamps = [];
  for (const [lx, ly, lz] of LIGHTS) { const dx = CX - lx, dz = PL / 2 - lz, a = Math.atan2(dx, dz); for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) lamps.push({ g: F3.boxGeo(1.3, 0.9, 0.3), m: M3.chain(M3.T(lx, ly, lz), M3.RY(a), M3.T(-2.4 + i * 1.6, -1.1 + j * 1.1, 0.7)), col: [1, 0.98, 0.9] }); }
  S3.addStatic(S3.mesh(F3.merge(lamps)), M3.id(), { emis: 2.5 });
  // panneaux LED le long des lignes de touche
  const lc = canvasOf(2048, 64), lx = lc.getContext('2d');
  for (let i = 0; i < 8; i++) { const T = TEAMS[i % 2 ? 'B' : 'A']; lx.fillStyle = i % 4 < 2 ? T.maillot : T.bande; lx.fillRect(i * 256, 0, 256, 64); lx.fillStyle = lum(i % 4 < 2 ? T.maillot : T.bande) > 0.6 ? '#111' : '#fff'; lx.font = '900 40px Arial Black, Impact, sans-serif'; lx.textAlign = 'center'; lx.textBaseline = 'middle'; lx.fillText(T.court, i * 256 + 128, 34); }
  tex3.boards = S3.texture(lc, { repeat: true });
  K3.boardL = S3.mesh(F3.quadGeo([-2.5, 0, -2], [-2.5, 0, PL + 3], [-2.5, 1.3, PL + 3], [-2.5, 1.3, -2], [1, 0, 0], [0, 1, 1, 0]));
  K3.boardR = S3.mesh(F3.quadGeo([PW + 2.5, 0, PL + 3], [PW + 2.5, 0, -2], [PW + 2.5, 1.3, -2], [PW + 2.5, 1.3, PL + 3], [-1, 0, 0], [0, 1, 1, 0]));
  for (const sx of [-2.65, PW + 2.65]) S3.addStatic(S3.mesh(F3.boxGeo(0.25, 1.35, PL + 5)), M3.T(sx, 0.67, PL / 2 + 0.5), { col: [0.05, 0.05, 0.06], cast: true });
  // banderoles des supporters
  const banner = (txt, bg, fg, w, h) => { const c = canvasOf(1024, 128), b = c.getContext('2d'); b.fillStyle = bg; b.fillRect(0, 0, 1024, 128); b.fillStyle = fg; b.font = '900 96px Arial Black, Impact, sans-serif'; b.textAlign = 'center'; b.textBaseline = 'middle'; b.fillText(txt, 512, 68, 1000); return S3.texture(c); };
  const tA = banner(`ALLEZ ${TEAMS.A.court === 'OM' ? "L'OM" : TEAMS.A.nom} !`, TEAMS.A.pal.dark, '#ffffff'), tB = banner(`ALLEZ ${TEAMS.B.court === 'OM' ? "L'OM" : TEAMS.B.nom} !`, TEAMS.B.pal.dark, '#ffffff'), tT = banner(`${TEAMS.A.court}  ✦  ${TEAMS.B.court}`, '#11151f', '#ffd23f');
  S3.addStatic(S3.mesh(F3.quadGeo([-6.05, 0.1, 18], [-6.05, 0.1, PL - 18], [-6.05, 1.7, PL - 18], [-6.05, 1.7, 18], [1, 0, 0], [0, 1, 1, 0])), M3.id(), { tex: tA, rough: 0.9, spec: 0.05 });
  S3.addStatic(S3.mesh(F3.quadGeo([PW + 6.05, 0.1, PL - 18], [PW + 6.05, 0.1, 18], [PW + 6.05, 1.7, 18], [PW + 6.05, 1.7, PL - 18], [-1, 0, 0], [0, 1, 1, 0])), M3.id(), { tex: tB, rough: 0.9, spec: 0.05 });
  S3.addStatic(S3.mesh(F3.quadGeo([CX - 26, 0.1, PL + 6.05], [CX + 26, 0.1, PL + 6.05], [CX + 26, 1.7, PL + 6.05], [CX - 26, 1.7, PL + 6.05], [0, 0, -1], [0, 1, 1, 0])), M3.id(), { tex: tT, rough: 0.9, spec: 0.05 });
}
function netCanvas() { const c = canvasOf(256, 256), x = c.getContext('2d'); x.strokeStyle = 'rgba(245,248,252,1)'; x.lineWidth = 16; for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(i * 64, 0); x.lineTo(i * 64, 256); x.stroke(); x.beginPath(); x.moveTo(0, i * 64); x.lineTo(256, i * 64); x.stroke(); } return c; }
function buildGoals3D() {
  tex3.net = S3.texture(netCanvas(), { repeat: true });
  K3.netMat = { tex: tex3.net, blend: true, noShadow: true, two: true, col: [1, 1, 1], rough: 0.8, spec: 0.1, rim: 0.4, cast: true };
  K3.nets = {};
  for (const [key, zLine, dir] of [['A', 0, -1], ['B', PL, 1]]) {
    const g = { back: S3.mesh(F3.gridGeo(16, 6), true), top: S3.mesh(F3.gridGeo(16, 3), true), l: S3.mesh(F3.gridGeo(4, 6), true), r: S3.mesh(F3.gridGeo(4, 6), true), zLine, dir };
    K3.nets[key] = g;
    const postM = { col: [0.97, 0.98, 1], rough: 0.25, spec: 0.7, rim: 0.2, cast: true }, rr = 0.22, x0 = CX - GW / 2, x1 = CX + GW / 2;
    S3.addStatic(K3.cyl, M3.chain(M3.T(x0 - rr, 0, zLine), M3.S(rr, GH + rr, rr)), postM); S3.addStatic(K3.cyl, M3.chain(M3.T(x1 + rr, 0, zLine), M3.S(rr, GH + rr, rr)), postM);
    S3.addStatic(K3.cyl, M3.chain(M3.T(x0 - 2 * rr, GH + rr, zLine), M3.RZ(-Math.PI / 2), M3.S(rr, GW + 4 * rr, rr)), postM);
  }
}
function setGrid(meshObj, nx, ny, fn) {
  const pos = new Float32Array((nx + 1) * (ny + 1) * 3);
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const o = (j * (nx + 1) + i) * 3, p = fn(i / nx, j / ny); pos[o] = p[0]; pos[o + 1] = p[1]; pos[o + 2] = p[2]; }
  meshObj.update(pos);
}
function drawNets3D() {
  for (const key of ['A', 'B']) {
    const g = K3.nets[key], zL = g.zLine, d = g.dir, bulge = nets[key], x0 = CX - GW / 2, x1 = CX + GW / 2;
    const zb = (y, x) => zL + d * (GD + bulge * 1.2 * Math.sin(Math.PI * (x - x0) / GW) * (0.6 + 0.4 * (1 - y / GH)));
    setGrid(g.back, 16, 6, (u, v) => { const x = lerp(x0, x1, u), y = GH * 0.85 * v; return [x, y, zb(y, x)]; });
    setGrid(g.top, 16, 3, (u, v) => { const x = lerp(x0, x1, u); return [x, GH * lerp(1, 0.85, v), lerp(zL + d * 0.6, zb(GH * 0.85, x), v)]; });
    setGrid(g.l, 4, 6, (u, v) => { const y = GH * v; return [x0, Math.min(y, lerp(GH, GH * 0.85, u)), lerp(zL, zb(Math.min(y, GH * 0.85), x0), u)]; });
    setGrid(g.r, 4, 6, (u, v) => { const y = GH * v; return [x1, Math.min(y, lerp(GH, GH * 0.85, u)), lerp(zL, zb(Math.min(y, GH * 0.85), x1), u)]; });
    for (const [m, sx, sy] of [[g.back, GW / 1.1, GH / 1.1], [g.top, GW / 1.1, 1], [g.l, GD / 1.1, GH / 1.1], [g.r, GD / 1.1, GH / 1.1]]) S3.draw(m, M3.id(), Object.assign({}, K3.netMat, { uv: [sx, sy, 0, 0] }));
  }
}
function ballCanvas() {
  const W = 512, H = 256, c = canvasOf(W, H), x = c.getContext('2d'), img = x.createImageData(W, H), D = img.data, g = (1 + Math.sqrt(5)) / 2;
  const V = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]].map(v => { const l = Math.hypot(...v); return v.map(a => a / l); });
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const th = i / W * Math.PI * 2, ph = j / H * Math.PI, d = [Math.cos(th) * Math.sin(ph), Math.cos(ph), Math.sin(th) * Math.sin(ph)];
    let best = -1; for (const v of V) best = Math.max(best, v[0] * d[0] + v[1] * d[1] + v[2] * d[2]);
    const col = Math.acos(Math.min(1, best)) < 0.33 ? 28 : 238, o = (j * W + i) * 4; D[o] = D[o + 1] = col; D[o + 2] = col + 5; D[o + 3] = 255;
  }
  x.putImageData(img, 0, 0); return c;
}
function shirtTex(T, num, gk) { const k = `${T.court}|${num}|${gk}`; return kitCache[k] || (kitCache[k] = S3.texture(F3.shirtCanvas(T, num, '', gk))); }
function drawPlayers3D(t) {
  const A = F3.A;
  for (const p of players) {
    const T = TEAMS[p.team], gk = p.role === 'gk', J = gk ? (T.gardien || '#1fae5b') : T.maillot, sp = Math.hypot(p.vx, p.vz);
    const look = { skin: rgb(p.skin), hair: rgb(p.hair), hairStyle: p.long ? 1 : 0, shirt: shirtTex(T, p.num, gk), sleeve: rgb(J), shorts: gk ? [0.1, 0.1, 0.12] : rgb(T.short), sock: gk ? [0.1, 0.1, 0.12] : rgb(T.maillot === '#ffffff' ? '#eef2f6' : T.maillot), sockBand: gk ? rgb(J) : rgb(T.bande), boot: rgb(p.boot), gloves: gk ? [0.96, 0.97, 0.98] : null, gloveBand: gk ? rgb(T.pal.dark) : null };
    let want = sp > 0.4 ? Math.atan2(p.vx, p.vz) : Math.atan2(ball.x - p.x, ball.z - p.z);
    if (gk && sp < 0.4) want = p.team === 'A' ? Math.atan2(ball.x - p.x, Math.max(4, ball.z - p.z)) * 0.6 : Math.PI + Math.atan2(-(ball.x - p.x), Math.max(4, p.z - ball.z)) * 0.6;
    if (p.hd == null) p.hd = want;
    let dh = want - p.hd; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI; p.hd += dh * 0.18;
    let pose = sp > 0.4 ? A.run(p.run * 3.2, clamp(sp / 8, 0.35, 1)) : (gk ? A.keeper(t + p.id) : A.idle(t, p.id));
    if (p.kick > 0) pose = blendPose(pose, A.kick(0.5 + 0.5 * (1 - p.kick)), Math.min(1, p.kick * 3));
    if (p.dive > 0) pose = blendPose(pose, A.dive(p.diveDir * Math.sign(Math.cos(p.hd) || 1), 1, 0), ease(Math.min(1, p.dive)));
    if (p.jump > 0) pose = blendPose(pose, A.cheer(t, p.id), Math.min(1, p.jump));
    S3.contact(p.x, p.z, 2.4, 1.6); S3.zone(p.x, p.z, 1.85 * SCALE * 1.3 + (p.jump > 0 ? 2 : 0), 3.5);
    F3.drawHuman(S3, K3, look, Object.assign(pose, { x: p.x, z: p.z, heading: p.hd, s: SCALE * 1.3, y: (pose.y || 0) * SCALE * 1.3 }));
  }
  S3.contact(ball.x, ball.z, 1 + ball.y * 0.08, 1 + ball.y * 0.08); S3.zone(ball.x, ball.z, ball.y + 1.5, 1.2);
  S3.draw(K3.ball, M3.chain(M3.T(ball.x, ball.y + 0.75, ball.z), M3.RX(ball.spin), M3.RY(ball.spin * 0.4), M3.S(0.75)), { tex: tex3.ball, rough: 0.35, spec: 0.55, rim: 0.15, cast: true });
}
const blendPose = (a, b, k) => { const o = {}; for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) { const va = a[key], vb = b[key]; if (Array.isArray(va) || Array.isArray(vb)) { const A0 = va || [0, 0], B0 = vb || [0, 0]; o[key] = [lerp(A0[0], B0[0], k), lerp(A0[1], B0[1], k)]; } else if (typeof (va ?? vb) === 'number') o[key] = lerp(va || 0, vb || 0, k); } return o; };
const ease = (k) => k * k * (3 - 2 * k);
function draw3D(t) {
  let s = 1, ox = 0, oy = 0;
  if (punch > 0 && punchAt && !S3.lite) { const g = P(punchAt.x, 2, punchAt.z), e = 1 - Math.pow(1 - Math.min(1, (1 - punch) * 4), 3), z = 1 + 0.22 * (punch > 0.75 ? e : punch / 0.75); ox = g.x - z * g.x; oy = g.y - z * g.y; s = z; }
  if (shake > 0 && !S3.lite) { ox += rand(-1, 1) * 14 * shake; oy += rand(-1, 1) * 10 * shake; }
  S3.screenXform(s, ox, oy);
  S3.crowd.cheer.A = clamp(cheer.A, 0, 1); S3.crowd.cheer.B = clamp(cheer.B, 0, 1);
  const off = -((t * 0.04) % 1);
  S3.draw(K3.boardL, M3.id(), { tex: tex3.boards, emis: 1.2, uv: [4, 1, off, 0], noShadow: true });
  S3.draw(K3.boardR, M3.id(), { tex: tex3.boards, emis: 1.2, uv: [4, 1, off, 0], noShadow: true });
  drawNets3D(); drawPlayers3D(t);
  S3.render(t);
  ctx.setTransform(OVK, 0, 0, OVK, 0, 0); ctx.clearRect(0, 0, VW, VH);
  ctx.setTransform(s * OVK, 0, 0, s * OVK, ox * OVK, oy * OVK);
  for (const [x, y, z] of LIGHTS) { const p = P(x, y, z); if (p) { glow(p.x, p.y, 120, '#fff6dc', 0.85); glow(p.x, p.y, 30, '#ffffff', 1); } }
  drawCrowd(t);
  // traînée du ballon
  for (let i = 1; i < trail.length; i++) { const a = P(trail[i - 1].x, trail[i - 1].y + 0.6, trail[i - 1].z), b = P(trail[i].x, trail[i].y + 0.6, trail[i].z); if (!a || !b) continue; ctx.strokeStyle = `rgba(255,255,255,${i / trail.length * 0.5})`; ctx.lineWidth = i / trail.length * 0.9 * b.k; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  if (state === 'shot') { trail.push({ x: ball.x, y: ball.y, z: ball.z }); if (trail.length > 14) trail.shift(); } else if (trail.length) trail.shift();
  for (const q of pops) {
    const p = P(q.x, 7 + q.t * 3, q.z); if (!p) continue;
    ctx.save(); ctx.globalAlpha = clamp(1.4 - q.t, 0, 1); ctx.font = '900 40px "Arial Black", Impact, sans-serif'; ctx.textAlign = 'center';
    ctx.lineWidth = 8; ctx.strokeStyle = '#000'; ctx.lineJoin = 'round'; ctx.strokeText(q.text, p.x, p.y); ctx.fillStyle = q.col; ctx.fillText(q.text, p.x, p.y); ctx.restore();
  }
  for (const m of smoke) {
    const p = P(m.x, m.y, m.z); if (!p) continue;
    const a = Math.min(1, m.t * 2) * (1 - m.t / m.life), r = m.r * p.k * 1.4;
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r); g.addColorStop(0, rgba(m.col, 0.45 * a)); g.addColorStop(1, rgba(m.col, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill();
    if (m.flare && m.t < m.life * 0.7) { const f = P(m.x - m.vx * m.t, m.y - m.vy * m.t, m.z - m.vz * m.t); if (f) { glow(f.x, f.y, 40 + Math.random() * 12, '#ff5a1f', 0.9); glow(f.x, f.y, 10, '#ffffff', 1); } }
  }
  ctx.setTransform(OVK, 0, 0, OVK, 0, 0);
  if (S3.lite) { const v = ctx.createRadialGradient(VW / 2, VH * 0.55, VH * 0.28, VW / 2, VH * 0.55, VH * 0.82); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.5)'); ctx.fillStyle = v; ctx.fillRect(0, 0, VW, VH); }
  for (const c of conf) { ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.r); ctx.fillStyle = c.c; ctx.fillRect(-c.w / 2, -c.w / 4, c.w, c.w / 2); ctx.restore(); }
  for (const f of fireworks) { if (f.t <= 0) continue; const a = 1 - f.t / f.life; glow(f.x, f.y, 9, f.col === '#ffffff' ? '#ffffff' : f.col, a); ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.fillRect(f.x - 1.5, f.y - 1.5, 3, 3); }
}
try { if (F3 && GL_OK === 'full') initGL(); } catch (e) { console.warn('3D indisponible, rendu 2D :', e); S3 = null; const g = document.getElementById('gl3d'); if (g) g.remove(); }
function draw(t) {
  if (S3) { draw3D(t); return; }
  ctx.save();
  if (punch > 0 && punchAt) {
    const g = P(punchAt.x, 2, punchAt.z), e = 1 - Math.pow(1 - Math.min(1, (1 - punch) * 4), 3), z = 1 + 0.22 * (punch > 0.75 ? e : punch / 0.75);
    ctx.translate(g.x, g.y); ctx.scale(z, z); ctx.translate(-g.x, -g.y);
  }
  if (shake > 0) ctx.translate(rand(-1, 1) * 14 * shake, rand(-1, 1) * 10 * shake);
  ctx.drawImage(bg, 0, 0);
  drawCrowd(t);
  if (!SPRITE) for (const [x, y, z] of LIGHTS) { const p = P(x, y, z); if (p) { glow(p.x, p.y, 120, '#fff6dc', 0.9); glow(p.x, p.y, 30, '#ffffff', 1); } }
  drawBoards(t);
  drawGoal(PL, 1, nets.B);
  const items = players.map(p => ({ z: p.z, d: SPRITE ? () => playerSprite(p) : () => playerActor(p) }));
  items.push({ z: ball.z - 0.01, d: drawBall });
  items.sort((a, b) => b.z - a.z);
  for (const it of items) it.d();
  drawGoal(0, -1, nets.A);
  for (const q of pops) {
    const p = P(q.x, 7 + q.t * 3, q.z); if (!p) continue;
    ctx.save(); ctx.globalAlpha = clamp(1.4 - q.t, 0, 1); ctx.font = '900 40px "Arial Black", Impact, sans-serif'; ctx.textAlign = 'center';
    ctx.lineWidth = 8; ctx.strokeStyle = '#000'; ctx.lineJoin = 'round'; ctx.strokeText(q.text, p.x, p.y); ctx.fillStyle = q.col; ctx.fillText(q.text, p.x, p.y); ctx.restore();
  }
  for (const m of smoke) {
    const p = P(m.x, m.y, m.z); if (!p) continue;
    const a = Math.min(1, m.t * 2) * (1 - m.t / m.life), r = m.r * p.k * 1.4;
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r); g.addColorStop(0, rgba(m.col, 0.45 * a)); g.addColorStop(1, rgba(m.col, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill();
    if (m.flare && m.t < m.life * 0.7) { const f = P(m.x - m.vx * m.t, m.y - m.vy * m.t, m.z - m.vz * m.t); if (f) { glow(f.x, f.y, 40 + Math.random() * 12, '#ff5a1f', 0.9); glow(f.x, f.y, 10, '#ffffff', 1); } }
  }
  ctx.restore();
  R.grade(ctx, VW, VH, { vignette: 0.5, grain: 0.05 });
  for (const c of conf) { ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.r); ctx.fillStyle = c.c; ctx.fillRect(-c.w / 2, -c.w / 4, c.w, c.w / 2); ctx.restore(); }
  for (const f of fireworks) { if (f.t <= 0) continue; const a = 1 - f.t / f.life; glow(f.x, f.y, 9, f.col === '#ffffff' ? '#ffffff' : f.col, a); ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.fillRect(f.x - 1.5, f.y - 1.5, 3, 3); }
}
renderGauges();
kickoff();
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05); last = now;
  update(dt, now / 1000); draw(now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
})();
