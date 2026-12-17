// ============================================================
//  DUEL DE FOOT — serveur : relie ton live TikTok au jeu
//  Page de gestion : http://localhost:8080/admin.html
//  Utilisation : node server.js ton_pseudo_tiktok
//  Puis ouvre http://localhost:8080 (ou ajoute-le comme source navigateur dans OBS / LIVE Studio)
// ============================================================
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

let WebSocketServer;
try { ({ WebSocketServer } = require('ws')); }
catch (e) { console.error('Module "ws" manquant : lance d\'abord "npm install" dans ce dossier.'); process.exit(1); }

const PORT = Number(process.env.PORT) || 8080;
const USERNAME = String(process.argv[2] || process.env.TIKTOK_USER || '').trim().replace(/^@/, '');
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.json': 'application/json', '.mp3': 'audio/mpeg' };

// ---------- réglages enregistrés par la page de gestion
const SETTINGS = path.join(__dirname, 'reglages.json');
const ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || '');
const crypto = require('crypto');
function passOK(req) {
  const h = String(req.headers.authorization || '');
  if (!h.startsWith('Basic ')) return false;
  const given = Buffer.from(h.slice(6), 'base64').toString('utf8');
  const pw = given.includes(':') ? given.slice(given.indexOf(':') + 1) : given;
  const a = crypto.createHash('sha256').update(pw).digest(), b = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}
// Sans mot de passe : réservé au PC du serveur (et jamais via un proxy). Avec ADMIN_PASSWORD : accessible partout, avec mot de passe.
const isLocal = (req) => ADMIN_PASSWORD
  ? passOK(req)
  : (!req.headers['x-forwarded-for'] && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress));
function askPassword(res) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Gestion Duel Foot", charset="UTF-8"', 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Mot de passe requis'); }
function sendJSON(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); }
function handleApi(req, res, p) {
  if (p === '/api/settings' && req.method === 'GET') {
    fs.readFile(SETTINGS, 'utf8', (err, txt) => { if (err) return sendJSON(res, 200, {}); try { sendJSON(res, 200, JSON.parse(txt)); } catch (e) { sendJSON(res, 200, {}); } });
    return true;
  }
  if (p === '/api/settings' && req.method === 'POST') {
    if (!isLocal(req)) { sendJSON(res, ADMIN_PASSWORD ? 401 : 403, { error: ADMIN_PASSWORD ? 'Mot de passe requis' : 'Réservé à ce PC' }); return true; }
    let body = '';
    req.on('data', c => { body += c; if (body.length > 200000) req.destroy(); });
    req.on('end', () => {
      let obj; try { obj = JSON.parse(body); } catch (e) { return sendJSON(res, 400, { error: 'JSON invalide' }); }
      if (!obj || typeof obj !== 'object' || !obj.equipeA || !obj.equipeB) return sendJSON(res, 400, { error: 'Réglages incomplets' });
      fs.writeFile(SETTINGS, JSON.stringify(obj, null, 2), (err) => {
        if (err) return sendJSON(res, 500, { error: err.message });
        console.log(`⚙️  Réglages enregistrés : ${obj.equipeA.nom} contre ${obj.equipeB.nom}`);
        broadcast({ type: 'reload' });
        sendJSON(res, 200, { ok: true });
      });
    });
    return true;
  }
  if (p === '/api/settings' && req.method === 'DELETE') {
    if (!isLocal(req)) { sendJSON(res, ADMIN_PASSWORD ? 401 : 403, { error: ADMIN_PASSWORD ? 'Mot de passe requis' : 'Réservé à ce PC' }); return true; }
    fs.unlink(SETTINGS, () => { broadcast({ type: 'reload' }); sendJSON(res, 200, { ok: true }); });
    return true;
  }
  if (p === '/api/reset-series' && req.method === 'POST') {
    if (!isLocal(req)) { sendJSON(res, ADMIN_PASSWORD ? 401 : 403, { error: ADMIN_PASSWORD ? 'Mot de passe requis' : 'Réservé à ce PC' }); return true; }
    broadcast({ type: 'resetSeries' }); sendJSON(res, 200, { ok: true });
    return true;
  }
  if (p === '/api/status' && req.method === 'GET') { sendJSON(res, 200, { status: lastStatus, clients: wss.clients.size, user: USERNAME }); return true; }
  return false;
}

// ---------- fichiers du jeu
const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch (e) { res.writeHead(400); return res.end(); }
  if (p.startsWith('/api/')) { if (!handleApi(req, res, p)) { res.writeHead(404); res.end(); } return; }
  if (p === '/') p = '/index.html';
  if (p === '/admin' || p === '/gestion') p = '/admin.html';
  if (ADMIN_PASSWORD && p === '/admin.html' && !passOK(req)) return askPassword(res);
  if (p === '/penalty' || p === '/penaltys') p = '/penalty.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Introuvable'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
});

// ---------- WebSocket vers la page du jeu
const wss = new WebSocketServer({ server, path: '/ws' });
let lastStatus = { type: 'status', state: 'idle', text: 'Démarrage…' };
function broadcast(obj) {
  const s = JSON.stringify(obj);
  for (const c of wss.clients) if (c.readyState === 1) c.send(s);
}
function status(state, text) {
  lastStatus = { type: 'status', state, text };
  console.log(`[${new Date().toLocaleTimeString('fr-FR')}] ${text}`);
  broadcast(lastStatus);
}
wss.on('connection', ws => { ws.send(JSON.stringify(lastStatus)); if (giftList) ws.send(JSON.stringify({ type: 'giftlist', gifts: giftList })); });

// ---------- normalisation des événements (compatible v1 et v2 de tiktok-live-connector)
function pickUser(d) {
  const u = d.user || d;
  const pic = u.profilePictureUrl || (u.profilePicture && ((u.profilePicture.url || u.profilePicture.urls || [])[0])) || '';
  return { id: String(u.uniqueId || u.userId || u.nickname || '?'), nick: String(u.nickname || u.uniqueId || '?'), avatar: String(pic || '') };
}
function handleGift(d) {
  const det = d.giftDetails || d.gift || {};
  const type = d.giftType != null ? d.giftType : det.giftType;
  const repeatEnd = !!d.repeatEnd;
  if (Number(type) === 1 && !repeatEnd) return;          // série en cours : on attend la fin
  const count = Math.max(1, Number(d.repeatCount) || 1);
  const gift = {
    id: d.giftId != null ? d.giftId : det.id,
    name: String(d.giftName || det.giftName || det.name || `Cadeau ${d.giftId}`),
    coins: Number(d.diamondCount != null ? d.diamondCount : (det.diamondCount != null ? det.diamondCount : det.diamond_count)) || 0,
    image: String(d.giftPictureUrl || (det.giftImage && det.giftImage.giftPictureUrl) || '')
  };
  const user = pickUser(d);
  console.log(`🎁 ${user.nick} → "${gift.name}" x${count} (${gift.coins} pièces, id ${gift.id})`);
  broadcast({ type: 'gift', user, gift, count });
}

// ---------- connexion au live TikTok
async function loadLib() {
  try { return require('tiktok-live-connector'); }
  catch (e) { try { return await import('tiktok-live-connector'); } catch (e2) { return null; } }
}
let conn = null, retryTimer = null;
function scheduleReconnect(sec, why) {
  if (retryTimer) return;
  status('offline', `${why} Nouvel essai dans ${sec} s.`);
  retryTimer = setTimeout(() => { retryTimer = null; connect(); }, sec * 1000);
}
let Conn = null;
async function connect() {
  if (conn) { try { conn.removeAllListeners && conn.removeAllListeners(); conn.disconnect && conn.disconnect(); } catch (e) { /* rien */ } }
  const opts = {};
  if (process.env.SIGN_API_KEY) opts.signApiKey = process.env.SIGN_API_KEY;
  conn = new Conn(USERNAME, opts);
  conn.on('gift', d => { try { handleGift(d); } catch (e) { console.error('Cadeau illisible :', e.message); } });
  conn.on('like', d => broadcast({ type: 'like', user: pickUser(d), count: Number(d.likeCount) || 1 }));
  conn.on('follow', d => { const user = pickUser(d); console.log(`➕ ${user.nick} s'abonne`); broadcast({ type: 'follow', user }); });
  conn.on('chat', d => broadcast({ type: 'chat', user: pickUser(d), text: String(d.comment || '') }));
  conn.on('streamEnd', () => scheduleReconnect(30, 'Le live est terminé.'));
  conn.on('disconnected', () => scheduleReconnect(10, 'Déconnecté du live.'));
  conn.on('error', e => console.error('Erreur TikTok :', (e && (e.message || e.info)) || e));
  status('connecting', `Connexion au live de @${USERNAME}…`);
  try {
    await conn.connect();
    status('live', `Connecté au live de @${USERNAME}`);
    sendGiftList();
  } catch (err) {
    const msg = String((err && err.message) || err);
    console.log('Détail TikTok :', msg);
    let why;
    if (/user_not_found|19881007/i.test(msg)) why = `TikTok ne trouve pas de live pour @${USERNAME}. Vérifie le pseudo (celui de l'adresse tiktok.com/@…) et lance le live AVANT le jeu.`;
    else if (/SIGI_STATE|blocked|captcha|403/i.test(msg)) why = `TikTok n'a pas donné le live de @${USERNAME} : le live n'est sans doute pas encore lancé (ou TikTok bloque un moment).`;
    else if (/offline|not live|LIVE has ended|isn't online/i.test(msg)) why = `@${USERNAME} n'est pas en live pour l'instant.`;
    else why = `Impossible de rejoindre le live de @${USERNAME} (${msg.slice(0, 160)}).`;
    scheduleReconnect(30, why);
  }
}
// liste des cadeaux disponibles (nom, prix, image officielle) pour la légende du jeu
let giftList = null;
async function sendGiftList() {
  try {
    const fn = conn.getAvailableGifts || conn.fetchAvailableGifts;
    if (!fn) return;
    const raw = await fn.call(conn);
    const arr = Array.isArray(raw) ? raw : (raw && (raw.gifts || raw.giftList)) || [];
    giftList = arr.map(g => ({
      name: String(g.name || g.giftName || ''),
      coins: Number(g.diamond_count != null ? g.diamond_count : g.diamondCount) || 0,
      image: String((g.image && ((g.image.url_list || g.image.urlList || [])[0])) || (g.icon && ((g.icon.url_list || g.icon.urlList || [])[0])) || g.giftPictureUrl || '')
    })).filter(g => g.name);
    console.log(`🎁 ${giftList.length} cadeaux récupérés (images et prix pour la légende).`);
    broadcast({ type: 'giftlist', gifts: giftList });
  } catch (e) { console.log('Liste des cadeaux indisponible :', (e && e.message) || e); }
}
async function startTikTok() {
  const lib = await loadLib();
  if (!lib) return status('error', 'Module "tiktok-live-connector" manquant : lance "npm install".');
  const L = lib.default && !lib.TikTokLiveConnection && !lib.WebcastPushConnection ? lib.default : lib;
  Conn = L.TikTokLiveConnection || L.WebcastPushConnection;
  // pas de service payant Euler Stream : on garde seulement les méthodes gratuites de TikTok
  const RC = L.RoomIdRouteConfig || lib.RoomIdRouteConfig;
  if (RC) { try { RC.skipFetchRoomIdFromEulerRoute = true; } catch (e) { /* rien */ } }
  if (!Conn) return status('error', 'Version de tiktok-live-connector non reconnue.');
  connect();
}

server.listen(PORT, () => {
  console.log('==============================================');
  console.log(` Jeu        : http://localhost:${PORT}`);
  console.log(` Mode test  : http://localhost:${PORT}/?demo`);
  console.log(` Penalty    : http://localhost:${PORT}/penalty.html`);
  console.log(` Gestion    : http://localhost:${PORT}/admin.html`);
  console.log('==============================================');
  if (USERNAME) startTikTok();
  else status('nouser', 'Aucun pseudo TikTok donné : mode test uniquement (node server.js ton_pseudo)');
});
