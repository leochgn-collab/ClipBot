// Duel Foot : outils de rendu partagés (pelouse calculée pixel par pixel, ombres portées réalistes, étalonnage)
window.Rendu = (function () {
  // qualité : « basse » pour les PC sans carte graphique (config.js : qualite: 'basse', ou ?qualite=basse dans l'adresse)
  let softGPU = false;
  const isLow = () => softGPU || /[?&]qualite=basse/.test(location.search) || ((window.FOOT_CONFIG || {}).qualite === 'basse');
  // ---------------------------------------------------------- bruit
  function hash(x, y) { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  function vnoise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y, o) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < (o || 4); i++) { s += a * vnoise(x * f + i * 17.3, y * f - i * 9.1); f *= 2.03; a *= 0.5; } return s; }
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  // ---------------------------------------------------------- sol calculé pixel par pixel
  // cam : { x, y, z, F, cy, SA, CA, VW } ; shade(x, z, d, px, py) -> [r, g, b] ou null
  function ground(canvas, cam, shade, y0, y1) {
    const c = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    y0 = Math.max(0, y0 | 0); y1 = Math.min(H, y1 || H);
    const img = c.getImageData(0, y0, W, y1 - y0), D = img.data, ddy = -cam.y;
    for (let py = y0; py < y1; py++) {
      const q = (cam.cy - py) / cam.F, den = q * cam.CA - cam.SA; if (den >= -1e-6) continue;
      const ddz = ddy * (cam.CA + q * cam.SA) / den, zc = -ddy * cam.SA + ddz * cam.CA; if (zc <= 0) continue;
      const z = cam.z + ddz, row = (py - y0) * W * 4;
      for (let px = 0; px < W; px++) {
        const x = cam.x + (px - cam.VW / 2) * zc / cam.F;
        const col = shade(x, z, zc, px, py); if (!col) continue;
        const i = row + px * 4; D[i] = col[0]; D[i + 1] = col[1]; D[i + 2] = col[2]; D[i + 3] = 255;
      }
    }
    c.putImageData(img, 0, y0);
  }

  // ---------------------------------------------------------- personnages : rendu dans un calque, lumière, ombres portées floues
  function actors(getCtx, setCtx) {
    // calques réutilisés, à la bonne taille (petits calques = rendu bien plus rapide)
    const pool = new Map();
    const get = (key, w, h) => { const bw = Math.ceil(w / 32) * 32, bh = Math.ceil(h / 32) * 32, k = key + bw + 'x' + bh; let c = pool.get(k); if (!c) { c = document.createElement('canvas'); c.width = bw; c.height = bh; pool.set(k, { c, x: c.getContext('2d') }); c = pool.get(k); } return c; };
    // o : { fx, fy, w, h (taille de la boîte en px), up (px au-dessus des pieds), down, paint, lights:[{sx, sy, a}], blur, lightX (-1..1) }
    return function draw(o) {
      const main = getCtx();
      const up = o.up || o.h, down = o.down || o.h * 0.15;
      const ox = Math.floor(o.fx - o.w / 2), oy = Math.floor(o.fy - up), W = Math.min(1400, Math.ceil(o.w) + 2), H = Math.min(1400, Math.ceil(up + down) + 2);
      const sp = get('s', W, H), S = sp.c, sc = sp.x;
      sc.setTransform(1, 0, 0, 1, 0, 0); sc.globalCompositeOperation = 'source-over'; sc.globalAlpha = 1; sc.filter = 'none'; sc.clearRect(0, 0, W + 2, H + 2);
      sc.setTransform(1, 0, 0, 1, -ox, -oy);
      setCtx(sc); try { o.paint(); } finally { setCtx(main); }
      sc.setTransform(1, 0, 0, 1, 0, 0);
      // éclairage : lumière du haut, occlusion vers les pieds, liseré côté projecteur
      const fyl = o.fy - oy, hh = o.hBody || up;
      sc.globalCompositeOperation = 'source-atop';
      const vg = sc.createLinearGradient(0, fyl - hh, 0, fyl);
      vg.addColorStop(0, 'rgba(255,246,225,.16)'); vg.addColorStop(0.45, 'rgba(255,246,225,0)'); vg.addColorStop(0.8, 'rgba(0,8,0,.12)'); vg.addColorStop(1, 'rgba(0,12,0,.38)');
      sc.fillStyle = vg; sc.fillRect(0, 0, W, H);
      const lx = o.lightX == null ? 0.6 : o.lightX, cx = o.fx - ox;
      const hg = sc.createLinearGradient(cx - o.w * 0.25, 0, cx + o.w * 0.25, 0);
      hg.addColorStop(0, lx < 0 ? 'rgba(255,250,235,.22)' : 'rgba(10,20,40,.22)'); hg.addColorStop(0.5, 'rgba(0,0,0,0)'); hg.addColorStop(1, lx < 0 ? 'rgba(10,20,40,.22)' : 'rgba(255,250,235,.22)');
      sc.fillStyle = hg; sc.fillRect(0, 0, W, H);
      sc.globalCompositeOperation = 'source-over';
      // silhouette pour les ombres : réduite puis agrandie (flou doux et rapide)
      if (o.lights && o.lights.length) {
        if (isLow()) o.lights = o.lights.slice(0, 2);
        const q = o.blurScale || 4, w2 = Math.max(2, Math.ceil(W / q)), h2 = Math.max(2, Math.ceil(H / q)), bp = get('b', w2 + 2, h2 + 2), B = bp.c, bc = bp.x;
        bc.setTransform(1, 0, 0, 1, 0, 0); bc.globalCompositeOperation = 'source-over'; bc.clearRect(0, 0, w2 + 2, h2 + 2);
        bc.imageSmoothingEnabled = true; bc.drawImage(S, 0, 0, W, H, 0, 0, w2, h2);
        bc.globalCompositeOperation = 'source-in'; bc.fillStyle = '#020802'; bc.fillRect(0, 0, w2, h2);
        bc.globalCompositeOperation = 'destination-out';
        const fg = bc.createLinearGradient(0, fyl / q, 0, (fyl - hh) / q); fg.addColorStop(0, 'rgba(0,0,0,0)'); fg.addColorStop(1, 'rgba(0,0,0,.55)');
        bc.fillStyle = fg; bc.fillRect(0, 0, w2, h2); bc.globalCompositeOperation = 'source-over';
        for (const l of o.lights) {
          main.save(); main.globalAlpha = l.a; main.translate(o.fx, o.fy); main.transform(1, 0, -l.sx, -l.sy, 0, 0);
          main.imageSmoothingEnabled = true; main.drawImage(B, 0, 0, w2, h2, ox - o.fx, oy - o.fy, W, H); main.restore();
        }
      }
      // ombre de contact (occlusion ambiante)
      if (o.ao) {
        const g = main.createRadialGradient(o.fx, o.fy, 0, o.fx, o.fy, o.ao);
        g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(0.5, 'rgba(0,0,0,.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        main.save(); main.translate(o.fx, o.fy); main.scale(1, 0.3); main.translate(-o.fx, -o.fy); main.fillStyle = g; main.beginPath(); main.arc(o.fx, o.fy, o.ao, 0, 7); main.fill(); main.restore();
      }
      main.drawImage(S, 0, 0, W, H, ox, oy, W, H);
    };
  }

  // ---------------------------------------------------------- étalonnage final (contraste, teinte, grain, vignette)
  const grainCv = document.createElement('canvas'); grainCv.width = grainCv.height = 256;
  (function () { const g = grainCv.getContext('2d'), id = g.createImageData(256, 256); for (let i = 0; i < id.data.length; i += 4) { const v = Math.random() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; } g.putImageData(id, 0, 0); })();
  let grainPat = null;
  function grade(ctx, W, H, opts) {
    opts = opts || {};
    ctx.save();
    if (isLow()) { const v = ctx.createRadialGradient(W / 2, H * 0.55, H * 0.28, W / 2, H * 0.55, H * 0.82); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.5)'); ctx.fillStyle = v; ctx.fillRect(0, 0, W, H); ctx.restore(); return; }
    ctx.globalCompositeOperation = 'soft-light';
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(70,110,200,.35)'); g.addColorStop(0.55, 'rgba(128,128,128,.0)'); g.addColorStop(1, 'rgba(255,200,120,.30)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
    const v = ctx.createRadialGradient(W / 2, H * 0.55, H * 0.28, W / 2, H * 0.55, H * 0.82);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(0,0,0,${opts.vignette == null ? 0.55 : opts.vignette})`);
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
    if (!grainPat) grainPat = ctx.createPattern(grainCv, 'repeat');
    ctx.globalAlpha = opts.grain == null ? 0.06 : opts.grain; ctx.globalCompositeOperation = 'overlay';
    ctx.translate(Math.random() * 256 | 0, Math.random() * 256 | 0); ctx.fillStyle = grainPat; ctx.fillRect(-256, -256, W + 256, H + 256);
    ctx.restore();
  }

  // 3D ou 2D ? « auto » : la 3D seulement si une vraie carte graphique est utilisée
  // (config.js : rendu: 'auto' | '3d' | 'leger' | '2d', ou ?rendu=... dans l'adresse)
  // sans carte graphique, « auto » choisit la 3D légère (image calculée en demi-résolution, une seule ombre)
  let gpuInfo = '';
  function want3D() {
    const q = (location.search.match(/[?&]rendu=(2d|3d|leger)/) || [])[1], c = (window.FOOT_CONFIG || {}).rendu;
    const mode = q || (['2d', '3d', 'leger'].includes(c) ? c : 'auto');
    if (mode === '2d' || !window.Foot3D) return false;
    try {
      const gl = document.createElement('canvas').getContext('webgl2'); if (!gl) return false;
      const e = gl.getExtension('WEBGL_debug_renderer_info'); gpuInfo = String(e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
      if (mode === '3d') return 'full';
      if (mode === 'leger') { softGPU = true; return 'lite'; }
      // 3D complète seulement avec une carte graphique dédiée (NVIDIA, AMD Radeon, Apple) ; sinon 3D légère
      const dedie = /nvidia|geforce|rtx|gtx|radeon (rx|pro|vega)|amd radeon|apple m\d/i.test(gpuInfo) && !/intel|hd graphics|uhd|iris|microsoft basic|swiftshader|llvmpipe|software/i.test(gpuInfo);
      if (!dedie) { softGPU = true; console.warn('Carte graphique non dédiée (' + gpuInfo + ') : 3D légère'); return 'lite'; }
      return 'full';
    } catch (e) { return false; }
  }
  return { isLow, want3D, gpu: () => gpuInfo, hash, vnoise, fbm, smooth, ground, actors, grade };
})();
