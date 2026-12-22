// Duel Foot : moteur 3D (WebGL2) — ombres temps réel, matériaux, foule instanciée, joueurs articulés
window.Foot3D = (function () {
  'use strict';
  // ---------------------------------------------------------- maths (matrices colonne par colonne, comme WebGL)
  const M = {
    id() { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; },
    mul(a, b) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { o[i * 4 + j] = a[j] * b[i * 4] + a[4 + j] * b[i * 4 + 1] + a[8 + j] * b[i * 4 + 2] + a[12 + j] * b[i * 4 + 3]; } return o; },
    T(x, y, z) { const m = M.id(); m[12] = x; m[13] = y; m[14] = z; return m; },
    S(x, y, z) { const m = M.id(); m[0] = x; m[5] = y == null ? x : y; m[10] = z == null ? x : z; return m; },
    RX(a) { const c = Math.cos(a), s = Math.sin(a), m = M.id(); m[5] = c; m[6] = s; m[9] = -s; m[10] = c; return m; },
    RY(a) { const c = Math.cos(a), s = Math.sin(a), m = M.id(); m[0] = c; m[2] = -s; m[8] = s; m[10] = c; return m; },
    RZ(a) { const c = Math.cos(a), s = Math.sin(a), m = M.id(); m[0] = c; m[1] = s; m[4] = -s; m[5] = c; return m; },
    chain(...ms) { let o = ms[0]; for (let i = 1; i < ms.length; i++) o = M.mul(o, ms[i]); return o; },
    ortho(l, r, b, t, n, f) { const m = M.id(); m[0] = 2 / (r - l); m[5] = 2 / (t - b); m[10] = -2 / (f - n); m[12] = -(r + l) / (r - l); m[13] = -(t + b) / (t - b); m[14] = -(f + n) / (f - n); return m; },
    lookAt(e, c, up) {
      let fx = c[0] - e[0], fy = c[1] - e[1], fz = c[2] - e[2]; let l = Math.hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l;
      let sx = fy * up[2] - fz * up[1], sy = fz * up[0] - fx * up[2], sz = fx * up[1] - fy * up[0]; l = Math.hypot(sx, sy, sz); sx /= l; sy /= l; sz /= l;
      const ux = sy * fz - sz * fy, uy = sz * fx - sx * fz, uz = sx * fy - sy * fx, m = M.id();
      m[0] = sx; m[4] = sy; m[8] = sz; m[1] = ux; m[5] = uy; m[9] = uz; m[2] = -fx; m[6] = -fy; m[10] = -fz;
      m[12] = -(sx * e[0] + sy * e[1] + sz * e[2]); m[13] = -(ux * e[0] + uy * e[1] + uz * e[2]); m[14] = fx * e[0] + fy * e[1] + fz * e[2]; return m;
    },
  };

  // ---------------------------------------------------------- géométrie
  function G() { return { p: [], n: [], u: [], c: null, i: [] }; }
  function lathe(profile, seg, g) {
    // profile : [[y, r], ...] du haut vers le bas ; axe vertical
    g = g || G(); const base = g.p.length / 3, N = profile.length;
    for (let i = 0; i < N; i++) {
      const [y, r] = profile[i], a = profile[Math.max(0, i - 1)], b = profile[Math.min(N - 1, i + 1)];
      let tr = b[1] - a[1], ty = b[0] - a[0], nr = -ty, ny = tr; const l = Math.hypot(nr, ny) || 1; nr /= l; ny /= l;
      for (let k = 0; k <= seg; k++) {
        const t = k / seg * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
        g.p.push(c * r, y, s * r); g.n.push(c * nr, ny, s * nr); g.u.push(k / seg, i / (N - 1));
      }
    }
    for (let i = 0; i < N - 1; i++) for (let k = 0; k < seg; k++) { const a = base + i * (seg + 1) + k, b = a + seg + 1; g.i.push(a, b, a + 1, a + 1, b, b + 1); }
    return g;
  }
  // segment arrondi qui descend de y=0 à y=-L (rayon haut r0, bas r1)
  function limbGeo(r0, r1, L, seg, capN) {
    const pr = []; const cap = capN || 5;
    for (let i = 0; i <= cap; i++) { const a = Math.PI / 2 * (1 - i / cap); pr.push([Math.sin(a) * r0, Math.cos(a) * r0]); }
    for (let i = 1; i < 4; i++) { const t = i / 4; pr.push([-L * t, r0 + (r1 - r0) * t]); }
    for (let i = 0; i <= cap; i++) { const a = Math.PI / 2 * i / cap; pr.push([-L - Math.sin(a) * r1, Math.cos(a) * r1]); }
    pr[0][1] = 0.0001; pr[pr.length - 1][1] = 0.0001;
    return lathe(pr, seg || 12);
  }
  function sphereGeo(seg, rings, top) {
    const pr = []; const n = rings || 10, a1 = top ? Math.PI / 2 : Math.PI;
    for (let i = 0; i <= n; i++) { const a = a1 * i / n; pr.push([Math.cos(a), Math.max(0.0001, Math.sin(a))]); }
    return lathe(pr, seg || 16);
  }
  function boxGeo(w, h, d, col) {
    const g = G(), x = w / 2, y = h / 2, z = d / 2;
    const F = [[[1, 0, 0], [[x, -y, -z], [x, y, -z], [x, y, z], [x, -y, z]]], [[-1, 0, 0], [[-x, -y, z], [-x, y, z], [-x, y, -z], [-x, -y, -z]]], [[0, 1, 0], [[-x, y, -z], [-x, y, z], [x, y, z], [x, y, -z]]], [[0, -1, 0], [[-x, -y, z], [-x, -y, -z], [x, -y, -z], [x, -y, z]]], [[0, 0, 1], [[x, -y, z], [x, y, z], [-x, y, z], [-x, -y, z]]], [[0, 0, -1], [[-x, -y, -z], [-x, y, -z], [x, y, -z], [x, -y, -z]]]];
    for (const [nn, q] of F) { const b = g.p.length / 3; for (let k = 0; k < 4; k++) { g.p.push(...q[k]); g.n.push(...nn); g.u.push(k === 0 || k === 1 ? 0 : 1, k === 1 || k === 2 ? 1 : 0); } g.i.push(b, b + 1, b + 2, b, b + 2, b + 3); }
    if (col) g.c = new Array(g.p.length / 3).fill(col).flat();
    return g;
  }
  function quadGeo(a, b, c, d, nrm, uv) {
    const g = G(); g.p.push(...a, ...b, ...c, ...d); for (let k = 0; k < 4; k++) g.n.push(...nrm);
    const U = uv || [0, 0, 1, 1]; g.u.push(U[0], U[1], U[2], U[1], U[2], U[3], U[0], U[3]); g.i.push(0, 1, 2, 0, 2, 3); return g;
  }
  function gridGeo(nx, ny) { // plan [0,1]x[0,1] en (x, y), positions recalculées ensuite
    const g = G();
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { g.p.push(i / nx, j / ny, 0); g.n.push(0, 0, -1); g.u.push(i / nx, j / ny); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; g.i.push(a, b, a + 1, a + 1, b, b + 1); }
    return g;
  }
  function merge(list) { // list : [{g, m (matrice), col}]
    const out = G(); out.c = [];
    for (const { g, m, col } of list) {
      const b = out.p.length / 3, n = g.p.length / 3;
      for (let k = 0; k < n; k++) {
        const x = g.p[k * 3], y = g.p[k * 3 + 1], z = g.p[k * 3 + 2];
        out.p.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
        const nx = g.n[k * 3], ny = g.n[k * 3 + 1], nz = g.n[k * 3 + 2];
        let ax = m[0] * nx + m[4] * ny + m[8] * nz, ay = m[1] * nx + m[5] * ny + m[9] * nz, az = m[2] * nx + m[6] * ny + m[10] * nz; const l = Math.hypot(ax, ay, az) || 1;
        out.n.push(ax / l, ay / l, az / l); out.u.push(g.u[k * 2], g.u[k * 2 + 1]);
        if (g.c) out.c.push(g.c[k * 3], g.c[k * 3 + 1], g.c[k * 3 + 2]); else out.c.push(...(col || [1, 1, 1]));
      }
      for (const i of g.i) out.i.push(i + b);
    }
    return out;
  }

  // ---------------------------------------------------------- shaders
  const VS = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aU; layout(location=3) in vec3 aC;
uniform mat4 uM, uVP;
out vec3 vW; out vec3 vN; out vec2 vU; out vec3 vC;
void main(){ vec4 w = uM * vec4(aP,1.); vW = w.xyz; vN = mat3(uM) * aN; vU = aU; vC = aC; gl_Position = uVP * w; }`;
  const LIGHT_FN = `
uniform highp sampler2DArrayShadow uSh; uniform mat4 uShVP[4]; uniform vec3 uLD[4]; uniform vec3 uLC[4]; uniform int uNL, uShN; uniform float uShTex, uNO, uLite;
uniform vec3 uSky, uGnd, uEye, uFog; uniform float uFogD, uExpo;
float shadowAt(mat4 vp, float layer, vec3 w, vec3 n){
  vec4 lp = vp * vec4(w + n * uNO, 1.); vec3 p = lp.xyz / lp.w * .5 + .5;
  if (p.x < 0. || p.x > 1. || p.y < 0. || p.y > 1. || p.z > 1.) return 1.;
  if (uLite > .5) return texture(uSh, vec4(p.xy, layer, p.z - 0.0002));
  float s = 0.; float d = uShTex * 1.3;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) s += texture(uSh, vec4(p.xy + vec2(x, y) * d, layer, p.z - 0.0002));
  return s / 9.;
}
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
uniform float uWrap;
vec3 lightK(vec3 alb, vec3 N, vec3 V, vec3 Ld, vec3 Lc, float sh, float rough, float spec){
  vec3 L = normalize(Ld); float d = max((dot(N, L) + uWrap) / (1. + uWrap), 0.); vec3 H = normalize(L + V); float sp = pow(max(dot(N, H), 0.), mix(90., 6., rough)) * spec;
  return (alb * d + sp) * Lc * sh;
}
vec3 shade(vec3 alb, vec3 w, vec3 N, float rough, float spec, float rim){
  vec3 V = normalize(uEye - w);
  vec3 col = alb * mix(uGnd, uSky, N.y * .5 + .5);
  col += lightK(alb, N, V, uLD[0], uLC[0], (uShN > 0 ? shadowAt(uShVP[0], 0., w, N) : 1.), rough, spec);
  if (uNL > 1) col += lightK(alb, N, V, uLD[1], uLC[1], (uShN > 1 ? shadowAt(uShVP[1], 1., w, N) : 1.), rough, spec);
  if (uNL > 2) col += lightK(alb, N, V, uLD[2], uLC[2], (uShN > 2 ? shadowAt(uShVP[2], 2., w, N) : 1.), rough, spec);
  if (uNL > 3) col += lightK(alb, N, V, uLD[3], uLC[3], (uShN > 3 ? shadowAt(uShVP[3], 3., w, N) : 1.), rough, spec);
  col += alb * pow(1. - max(dot(N, V), 0.), 3.) * rim;
  float dist = length(uEye - w); col = mix(col, uFog, 1. - exp(-dist * uFogD));
  return pow(aces(col * uExpo), vec3(1. / 2.2));
}`;
  const FS = `#version 300 es
precision highp float;
in vec3 vW; in vec3 vN; in vec2 vU; in vec3 vC;
uniform vec3 uCol; uniform sampler2D uTex; uniform float uUseTex, uEmis, uRough, uSpec, uRim, uAlpha, uTwo, uDetAmt, uDetScale; uniform vec4 uUVT; uniform sampler2D uDet; uniform float uDbg;
${LIGHT_FN}
out vec4 o;
void main(){
  vec4 t = uUseTex > .5 ? texture(uTex, vU * uUVT.xy + uUVT.zw) : vec4(1.);
  if (t.a < uAlpha) discard;
  vec3 alb = pow(t.rgb * uCol * vC, vec3(2.2));
  if (uDetAmt > 0.) { float d = texture(uDet, vW.xz * uDetScale).r; alb *= mix(1., d * 2., uDetAmt); }
  if (uEmis > 0.) { o = vec4(pow(alb * uEmis, vec3(1./2.2)), t.a); return; }
  vec3 N = normalize(vN); if (uTwo > .5 && dot(N, uEye - vW) < 0.) N = -N;
  o = vec4(shade(alb, vW, N, uRough, uSpec, uRim), t.a < 1. && uAlpha <= 0. ? t.a : 1.);
  if (uDbg > 2.5) { o = vec4(pow(lightK(alb, N, normalize(uEye - vW), uLD[0], uLC[0], shadowAt(uShVP[0], 0., vW, N), uRough, uSpec), vec3(1./2.2)), 1.); return; }
  if (uDbg > 1.5) { o = vec4(vec3(dot(N, normalize(uLD[0]))), 1.); return; }
  if (uDbg > 0.5) { vec4 lp = uShVP[0] * vec4(vW, 1.); vec3 p = lp.xyz / lp.w * .5 + .5; o = vec4(shadowAt(uShVP[0], 0., vW, N), p.z, fract(p.x*10.), 1.); }
}`;
  const VS_SH = `#version 300 es
layout(location=0) in vec3 aP; layout(location=2) in vec2 aU; uniform mat4 uM, uVP; out vec2 vU;
void main(){ vU = aU; gl_Position = uVP * uM * vec4(aP,1.); }`;
  const FS_SH = `#version 300 es
precision mediump float; in vec2 vU; uniform sampler2D uTex; uniform float uAlpha; uniform vec4 uUVT; out vec4 o;
void main(){ if (uAlpha > 0. && texture(uTex, vU * uUVT.xy + uUVT.zw).a < uAlpha) discard; o = vec4(1.); }`;
  // foule : une instance par spectateur
  const VS_CROWD = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aU;
layout(location=4) in vec4 iP; layout(location=5) in vec3 iCol; layout(location=6) in vec4 iSkin;
uniform mat4 uVP; uniform float uTime, uCheerA, uCheerB, uScale;
out vec3 vW; out vec3 vN; out vec3 vAlb;
void main(){
  float team = iSkin.w, ch = team < .5 ? uCheerA : uCheerB, ph = iP.w;
  vec3 p = aP; float part = aU.x;
  float armsUp = step(.5, fract(ph * 7.31)) * step(.01, ch);
  if (part > 1.5 && armsUp > .5) p.y = 1.42 + (1.42 - p.y) * 1.1;
  float jump = ch > 0. ? abs(sin(uTime * 9. + ph * 6.28)) * .35 * ch : max(0., sin(uTime * 1.3 + ph * 6.28)) * .03;
  vec3 w = iP.xyz + vec3(p.x, p.y + jump, p.z) * uScale;
  vW = w; vN = aN; vAlb = part > .5 && part < 1.5 ? iSkin.rgb : (part > 1.5 ? (armsUp > .5 ? iSkin.rgb : iCol) : iCol);
  if (part > 2.5) vAlb = vec3(.12, .09, .07);
  gl_Position = uVP * vec4(w, 1.);
}`;
  const FS_CROWD = `#version 300 es
precision highp float; in vec3 vW; in vec3 vN; in vec3 vAlb;
uniform vec3 uSky, uGnd, uEye, uFog, uKey; uniform float uFogD; out vec4 o;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
void main(){ vec3 N = normalize(vN), a = pow(vAlb, vec3(2.2)); vec3 c = a * mix(uGnd, uSky, N.y * .5 + .5) * 1.4 + a * max(dot(N, normalize(uKey)), 0.) * .55;
  float d = length(uEye - vW); c = mix(c, uFog, 1. - exp(-d * uFogD)); o = vec4(pow(aces(c * 1.1), vec3(1./2.2)), 1.); }`;

  const VS_FULL = `#version 300 es
out vec2 v; void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); v = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
  const FS_BLUR = `#version 300 es
precision highp float; in vec2 v; uniform sampler2D uSrc; uniform vec2 uStep; uniform float uThr; out vec4 o;
void main(){ const float w[5] = float[5](.227, .195, .122, .054, .016); vec4 c = texture(uSrc, v) * w[0];
  for (int i = 1; i < 5; i++) { c += texture(uSrc, v + uStep * float(i)) * w[i]; c += texture(uSrc, v - uStep * float(i)) * w[i]; }
  if (uThr > 0.) { float l = dot(c.rgb, vec3(.299, .587, .114)); c.rgb *= smoothstep(uThr, 1., l) * 1.6; }
  o = c; }`;
  const FS_COMP = `#version 300 es
precision highp float; in vec2 v; uniform sampler2D uScene, uDepth, uHalf, uBloom; uniform float uN, uF, uDof, uFocusNear, uFocusFar, uRange, uBloomK, uVig, uTime, uGrain;
uniform vec3 uSkyTop, uSkyBot; uniform float uGrade; out vec4 o;
float lin(float d){ float z = d * 2. - 1.; return 2. * uN * uF / (uF + uN - z * (uF - uN)); }
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  float dr = texture(uDepth, v).r, d = lin(dr);
  vec4 s = texture(uScene, v), b = texture(uHalf, v);
  float coc = uDof * clamp(max((d - uFocusFar) / uRange, (uFocusNear - d) / uFocusNear), 0., 1.);
  if (dr >= .99999) coc = uDof;
  vec3 c = mix(s.rgb, b.rgb, coc);
  vec3 sky = mix(uSkyBot, uSkyTop, v.y);
  if (dr >= .99999) c = mix(sky, c, s.a);
  c += texture(uBloom, v).rgb * uBloomK;
  if (uGrade < .5) { o = vec4(c, 1.); return; }
  // étalonnage : contraste doux, saturation, hautes lumières chaudes, ombres froides
  float l = dot(c, vec3(.299, .587, .114));
  c = mix(vec3(l), c, 1.12);
  c = mix(c, c * c * (3. - 2. * c), .22);
  c *= mix(vec3(.96, .99, 1.05), vec3(1.04, 1.0, .95), smoothstep(.2, .8, l));
  vec2 q = v - .5; q.x *= .5625; c *= 1. - uVig * pow(length(q) * 1.6, 2.4);
  c += (h(v * vec2(1080., 1920.) + fract(uTime * 13.7)) - .5) * uGrain;
  o = vec4(c, 1.);
}`;
  // brins d'herbe en vraie 3D (instanciés), couleur prise sur la texture de la pelouse
  const VS_GRASS = `#version 300 es
layout(location=0) in vec3 aP; layout(location=4) in vec4 iB;
uniform mat4 uVP; uniform mat4 uShVP[4]; uniform vec3 uLD[4], uLC[4]; uniform int uNL, uShN; uniform highp sampler2DArrayShadow uSh;
uniform sampler2D uTex; uniform vec4 uRect; uniform float uTime, uExpo, uFogD; uniform vec3 uSky, uEye, uFog;
out vec3 vC;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
float sh(mat4 m, float layer, vec3 w){ if (int(layer) >= uShN) return 1.; vec4 lp = m * vec4(w, 1.); vec3 p = lp.xyz / lp.w * .5 + .5; if (p.x < 0. || p.x > 1. || p.y < 0. || p.y > 1.) return 1.; return texture(uSh, vec4(p.xy, layer, p.z - .0004)); }
void main(){
  vec2 uv = vec2((iB.x - uRect.x) * uRect.z, (iB.y - uRect.y) * uRect.w);
  vec3 g = texture(uTex, uv).rgb;
  float wear = clamp((g.r - g.g * .8) * 6., 0., 1.), white = smoothstep(.6, .85, g.g);
  float hh = iB.w * (1. - wear * .8);
  float c = cos(iB.z), s = sin(iB.z), y = aP.y;
  float wind = sin(uTime * 1.6 + iB.x * .9 + iB.y * .6) * .06 + .18 + fract(iB.z * 5.3) * .25;
  vec3 lp = vec3(aP.x * .0075 * (1. - y * .85), y * hh, y * y * wind * hh);
  vec3 w = vec3(iB.x + lp.x * c - lp.z * s, lp.y, iB.y + lp.x * s + lp.z * c);
  vec3 alb = pow(g * (.78 + .44 * fract(iB.z * 3.17)), vec3(2.2)) * mix(.3, 1.12, y);
  vec3 L = uSky * 1.3;
  L += uLC[0] * max(normalize(uLD[0]).y, 0.) * sh(uShVP[0], 0., w);
  if (uNL > 1) L += uLC[1] * max(normalize(uLD[1]).y, 0.) * sh(uShVP[1], 1., w);
  if (uNL > 2) L += uLC[2] * max(normalize(uLD[2]).y, 0.) * sh(uShVP[2], 2., w);
  if (uNL > 3) L += uLC[3] * max(normalize(uLD[3]).y, 0.) * sh(uShVP[3], 3., w);
  vec3 col = alb * L * (1. + y * .25);
  col = mix(col, uFog, 1. - exp(-length(uEye - w) * uFogD));
  vC = pow(aces(col * uExpo), vec3(1. / 2.2));
  gl_Position = uVP * vec4(w, 1.);
}`;
  const VS_SO = `#version 300 es
layout(location=0) in vec3 aP; uniform mat4 uM, uVP; out vec3 vW; void main(){ vec4 w = uM * vec4(aP, 1.); vW = w.xyz; gl_Position = uVP * w; }`;
  const FS_SO = `#version 300 es
precision highp float; in vec3 vW; uniform highp sampler2DArrayShadow uSh; uniform mat4 uShVP[4]; uniform int uShN; uniform float uShTex; uniform vec4 uStr; out vec4 o;
float sh(mat4 m, float layer){ vec4 lp = m * vec4(vW, 1.); vec3 p = lp.xyz / lp.w * .5 + .5; if (p.x < 0. || p.x > 1. || p.y < 0. || p.y > 1. || p.z > 1.) return 1.;
  float s = 0.; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) s += texture(uSh, vec4(p.xy + vec2(x, y) * uShTex * 2.6, layer, p.z - .0003)); return s / 9.; }
void main(){ float k = 1. - (1. - sh(uShVP[0], 0.)) * uStr.x;
  if (uShN > 1) k *= 1. - (1. - sh(uShVP[1], 1.)) * uStr.y;
  if (uShN > 2) k *= 1. - (1. - sh(uShVP[2], 2.)) * uStr.z;
  if (uShN > 3) k *= 1. - (1. - sh(uShVP[3], 3.)) * uStr.w;
  if (k > .995) discard; o = vec4(0., 0., 0., 1. - k); }`;
  const FS_GRASS = `#version 300 es
precision mediump float; in vec3 vC; out vec4 o; void main(){ o = vec4(vC, 1.); }`;
  // ---------------------------------------------------------- création de la scène
  function create(canvas, opt) {
    const lite = !!opt.lite, usePost = opt.post !== false && !lite;
    const gl = canvas.getContext('webgl2', { antialias: !usePost && !lite, alpha: true, premultipliedAlpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 indisponible');
    const low = !!opt.low;
    const prog = (vs, fs) => {
      const mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); return sh; };
      const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const U = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i), name = info.name.replace(/\[0\]$/, ''); U[name] = gl.getUniformLocation(p, info.name); }
      return { p, U };
    };
    const P = prog(VS, FS), PS = prog(VS_SH, FS_SH), PC = prog(VS_CROWD, FS_CROWD), PB = prog(VS_FULL, FS_BLUR), PK = prog(VS_FULL, FS_COMP), PG = prog(VS_GRASS, FS_GRASS), PO = prog(VS_SO, FS_SO);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');

    function mesh(g, dynamic) {
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const buf = (loc, data, size) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), dynamic && loc === 0 ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); return b; };
      const pb = buf(0, g.p, 3); buf(1, g.n, 3); buf(2, g.u, 2); if (g.c) buf(3, g.c, 3);
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      const big = g.p.length / 3 > 65535; gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, big ? new Uint32Array(g.i) : new Uint16Array(g.i), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return { vao, g, n: g.i.length, type: big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, colors: !!g.c, pb, update(pos) { gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos); } };
    }
    function texture(src, o) {
      o = o || {}; const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      const wrap = o.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, o.repeatT === false ? gl.CLAMP_TO_EDGE : wrap);
      gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      return { t, update(s) { gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, s || src); gl.generateMipmap(gl.TEXTURE_2D); } };
    }
    // texture de détail (grain de l'herbe vu de près)
    const det = document.createElement('canvas'); det.width = det.height = 256;
    { const c = det.getContext('2d'), id = c.createImageData(256, 256); for (let i = 0; i < id.data.length; i += 4) { const v = 110 + Math.random() * 36; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; } c.putImageData(id, 0, 0); c.globalAlpha = 0.5; c.strokeStyle = 'rgb(160,160,160)'; for (let k = 0; k < 2200; k++) { const x = Math.random() * 256, y = Math.random() * 256; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (Math.random() - 0.5) * 2, y - 3 - Math.random() * 4); c.stroke(); } c.globalAlpha = 0.45; c.strokeStyle = 'rgb(70,70,70)'; for (let k = 0; k < 1600; k++) { const x = Math.random() * 256, y = Math.random() * 256; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (Math.random() - 0.5) * 2, y - 2 - Math.random() * 3); c.stroke(); } }
    const detTex = texture(det, { repeat: true });
    const white = texture((() => { const c = document.createElement('canvas'); c.width = c.height = 4; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 4, 4); return c; })());

    // ombres : une texture de profondeur par projecteur (tableau de 4 couches)
    const SHS = lite ? 1024 : low ? 1024 : 2048, shTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, shTex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT24, SHS, SHS, 4);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const shFB = gl.createFramebuffer();

    // caméra : même projection que les anciennes vues (x écran = VW/2 + x*F/profondeur)
    const VW = canvas.width, VH = canvas.height, cam = opt.camera, LW = opt.logicalW || VW, LH = opt.logicalH || VH;
    const SA = Math.sin(cam.ang), CA = Math.cos(cam.ang);
    const view = M.id();
    view[0] = 1; view[4] = 0; view[8] = 0;
    view[1] = 0; view[5] = CA; view[9] = SA;
    view[2] = 0; view[6] = SA; view[10] = -CA;
    view[12] = -cam.x; view[13] = -(CA * cam.y + SA * cam.z); view[14] = -(SA * cam.y - CA * cam.z);
    const near = cam.near || 0.3, far = cam.far || 400, proj = new Float32Array(16);
    proj[0] = cam.F / (LW / 2); proj[5] = cam.F / (LH / 2); proj[10] = (far + near) / (near - far); proj[11] = -1; proj[14] = 2 * far * near / (near - far);
    const baseVP = M.mul(proj, view);
    let VPm = baseVP;
    const eye = [cam.x, cam.y, cam.z];

    // projecteurs qui portent des ombres
    const shN = lite ? 1 : low ? 2 : 4;
    const L = opt.lights.slice(0, 4).map(l => {
      const c = opt.shadowCenter, R = opt.shadowRadius;
      let dx = l.pos[0] - c[0], dy = l.pos[1] - c[1], dz = l.pos[2] - c[2]; const d = Math.hypot(dx, dy, dz); dx /= d; dy /= d; dz /= d;
      const e = [c[0] + dx * R * 3, c[1] + dy * R * 3, c[2] + dz * R * 3];
      const vp = M.mul(M.ortho(-R, R, -R, R, R * 0.5, R * 6), M.lookAt(e, c, Math.abs(dy) > 0.98 ? [0, 0, 1] : [0, 1, 0]));
      return { dir: [dx, dy, dz], col: l.col, vp };
    });
    const shVP = new Float32Array(64), LD = new Float32Array(12), LC = new Float32Array(12);
    L.forEach((l, i) => { shVP.set(l.vp, i * 16); LD.set(l.dir, i * 3); LC.set(l.col, i * 3); });

    // tampons de rendu : scène multi-échantillonnée, puis flou (profondeur de champ) et halo lumineux
    const cache = lite && opt.cacheStatic !== false;
    const pp = {};
    if (usePost || cache) {
      const smp = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 1);
      const rb = (fmt) => { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, smp, fmt, VW, VH); return r; };
      const tex2 = (w, h, ifmt, fmt, type, filt) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, null); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
      const fbo = (col, dep) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); if (col) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, col, 0); if (dep) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dep, 0); return f; };
      pp.ms = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, pp.ms);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb(gl.RGBA8)); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb(gl.DEPTH_COMPONENT24));
      pp.scene = tex2(VW, VH, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR); pp.depth = tex2(VW, VH, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.NEAREST);
      pp.res = fbo(pp.scene, pp.depth);
      const hw = VW >> 1, hh = VH >> 1, qw = VW >> 2, qh = VH >> 2;
      pp.hA = tex2(hw, hh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR); pp.hB = tex2(hw, hh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
      pp.qA = tex2(qw, qh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR); pp.qB = tex2(qw, qh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
      pp.fhA = fbo(pp.hA); pp.fhB = fbo(pp.hB); pp.fqA = fbo(pp.qA); pp.fqB = fbo(pp.qB);
      pp.ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      pp.dims = { hw, hh, qw, qh };
      pp.vao = gl.createVertexArray();
    }
    const postOpt = Object.assign({ dof: 0, focusNear: 1, focusFar: 1e9, range: 1, bloom: 0.55, vig: 0.55, grain: 0.035, skyTop: [0.01, 0.012, 0.03], skyBot: [0.05, 0.065, 0.12] }, opt.postFx || {});
    function blur(src, dstFB, w, h, sx, sy, thr) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dstFB); gl.viewport(0, 0, w, h); gl.useProgram(PB.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src); gl.uniform1i(PB.U.uSrc, 0); gl.uniform2f(PB.U.uStep, sx, sy); gl.uniform1f(PB.U.uThr, thr || 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function postPass(t, target, grade) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, pp.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, pp.res);
      gl.blitFramebuffer(0, 0, VW, VH, 0, 0, VW, VH, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      gl.blitFramebuffer(0, 0, VW, VH, 0, 0, VW, VH, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(pp.vao);
      const D = pp.dims;
      blur(pp.scene, pp.fhA, D.hw, D.hh, 2.2 / VW, 0); blur(pp.hA, pp.fhB, D.hw, D.hh, 0, 2.2 / VH);
      blur(pp.scene, pp.fqA, D.qw, D.qh, 4 / VW, 0, 0.72); blur(pp.qA, pp.fqB, D.qw, D.qh, 0, 4 / VH);
      blur(pp.qB, pp.fqA, D.qw, D.qh, 9 / VW, 0); blur(pp.qA, pp.fqB, D.qw, D.qh, 0, 9 / VH);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target || null); gl.viewport(0, 0, VW, VH); gl.useProgram(PK.p); const K = PK.U; gl.uniform1f(K.uGrade, grade === false ? 0 : 1);
      const bind = (u, unit, tx) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tx); gl.uniform1i(u, unit); };
      bind(K.uScene, 0, pp.scene); bind(K.uDepth, 1, pp.depth); bind(K.uHalf, 2, pp.hB); bind(K.uBloom, 3, pp.qB);
      gl.uniform1f(K.uN, near); gl.uniform1f(K.uF, far); gl.uniform1f(K.uDof, postOpt.dof); gl.uniform1f(K.uFocusNear, postOpt.focusNear); gl.uniform1f(K.uFocusFar, postOpt.focusFar); gl.uniform1f(K.uRange, postOpt.range);
      gl.uniform1f(K.uBloomK, postOpt.bloom); gl.uniform1f(K.uVig, postOpt.vig); gl.uniform1f(K.uTime, t); gl.uniform1f(K.uGrain, postOpt.grain);
      gl.uniform3fv(K.uSkyTop, postOpt.skyTop); gl.uniform3fv(K.uSkyBot, postOpt.skyBot);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null); gl.enable(gl.DEPTH_TEST);
    }
    let grass = null;
    function setGrass(blades, pitchTex, rect) {
      const g = { p: [-0.5, 0, 0, 0.5, 0, 0, -0.38, 0.5, 0, 0.38, 0.5, 0, 0, 1, 0], i: [0, 1, 2, 1, 3, 2, 2, 3, 4] };
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      let b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(g.p), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, blades, gl.STATIC_DRAW); gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(4, 1);
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(g.i), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      grass = { vao, count: blades.length / 4, tex: pitchTex, rect };
    }
    // ombre de contact (assombrissement doux sous les pieds)
    const aoC = document.createElement('canvas'); aoC.width = aoC.height = 128;
    { const x = aoC.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(0,0,0,.75)'); g.addColorStop(0.45, 'rgba(0,0,0,.35)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); }
    const aoTex = texture(aoC), aoMesh = mesh(quadGeo([-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1], [0, 1, 0]));
    const statics = [], frame = [];
    let crowd = null;
    const env = Object.assign({ sky: [0.22, 0.26, 0.36], gnd: [0.09, 0.14, 0.08], fog: [0.02, 0.025, 0.04], fogD: 0.002 }, opt.env || {});

    function item(meshObj, m, mat) { return { mesh: meshObj, m, mat: mat || {} }; }
    function setMat(U, mat) {
      const c = mat.col || [1, 1, 1];
      gl.uniform3f(U.uCol, c[0], c[1], c[2]);
      gl.uniform1f(U.uRough, mat.rough == null ? 0.7 : mat.rough); gl.uniform1f(U.uSpec, mat.spec == null ? 0.25 : mat.spec); gl.uniform1f(U.uRim, mat.rim == null ? 0.15 : mat.rim);
      gl.uniform1f(U.uEmis, mat.emis || 0); gl.uniform1f(U.uTwo, mat.two ? 1 : 0); gl.uniform1f(U.uWrap, mat.wrap || 0);
      gl.uniform1f(U.uAlpha, mat.alpha || 0);
      gl.uniform1f(U.uDetAmt, mat.det || 0); gl.uniform1f(U.uDetScale, mat.detScale || 3);
      const uv = mat.uv || [1, 1, 0, 0]; gl.uniform4f(U.uUVT, uv[0], uv[1], uv[2], uv[3]);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, (mat.tex || white).t); gl.uniform1f(U.uUseTex, mat.tex ? 1 : 0);
    }
    function drawItems(list, U, shadowPass) {
      for (const it of list) {
        if (shadowPass && it.mat.noShadow) continue;
        if (!shadowPass) setMat(U, it.mat);
        else { const uv = it.mat.uv || [1, 1, 0, 0]; gl.uniform4f(U.uUVT, uv[0], uv[1], uv[2], uv[3]); gl.uniform1f(U.uAlpha, it.mat.shAlpha != null ? it.mat.shAlpha : (it.mat.alpha || 0)); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, (it.mat.tex || white).t); }
        gl.uniformMatrix4fv(U.uM, false, it.m);
        gl.bindVertexArray(it.mesh.vao);
        if (!it.mesh.colors) gl.vertexAttrib3f(3, 1, 1, 1);
        gl.drawElements(gl.TRIANGLES, it.mesh.n, it.mesh.type, 0);
      }
    }
    let shadowsDirty = true;
    // ---- mode léger : le décor fixe (stade, pelouse, foule) est calculé une seule fois puis recopié à chaque image ;
    // seules les zones d'ombre des joueurs et les objets qui bougent sont redessinés
    const cfb = {};
    if (cache) {
      const mk = () => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); for (const [att, fmt] of [[gl.COLOR_ATTACHMENT0, gl.RGBA8], [gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24]]) { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, fmt, VW, VH); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, att, gl.RENDERBUFFER, r); } return f; };
      cfb.final = mk(); cfb.work = mk(); cfb.ok = pp.ok && gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      // part de chaque projecteur dans l'éclairage du sol (pour assombrir juste ce qu'il faut sous les joueurs)
      const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; let tot = lum(env.sky) * 1.0;
      const part = L.map(l => lum(l.col) * Math.max(0, l.dir[1])); part.forEach(p => tot += p);
      cfb.str = [0, 1, 2, 3].map(i => Math.min(0.38, (part[i] || 0) / tot * 0.65));
    }
    let bgVP = null, bgFrame = 0, zones = [];
    let bgSets = {}, lastBg = -100;
    function renderBg(key, fr, nL) {
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, VW, VH); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
      gl.useProgram(PS.p); gl.bindFramebuffer(gl.FRAMEBUFFER, shFB); gl.viewport(0, 0, SHS, SHS); gl.colorMask(false, false, false, false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
      for (let i = 0; i < nL; i++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, shTex, 0, i); gl.clear(gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(PS.U.uVP, false, L[i].vp); drawItems(statics.filter(s => s.mat.cast), PS.U, true); }
      gl.disable(gl.POLYGON_OFFSET_FILL); gl.colorMask(true, true, true, true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, pp.ms); gl.viewport(0, 0, VW, VH);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const sOpaque = statics.filter(s => !s.mat.blend), sBlend = statics.filter(s => s.mat.blend);
      const U = mainUniforms(nL, true); drawItems(sOpaque, U, false); drawGrass(0, nL);
      if (crowd) { const ka = crowd.cheer.A, kb = crowd.cheer.B; crowd.cheer.A = key.includes('A') ? 1 : 0; crowd.cheer.B = key.includes('B') ? 1 : 0; drawCrowdNow(0.04 + fr * 0.115); crowd.cheer.A = ka; crowd.cheer.B = kb; }
      blended(sBlend);
      postPass(0, fb, false);
      gl.enable(gl.DEPTH_TEST);
      return (bgSets[key + fr] = { fb });
    }
    function mainUniforms(nSh, pcf) {
      gl.useProgram(P.p); const U = P.U;
      gl.uniformMatrix4fv(U.uVP, false, VPm);
      gl.uniformMatrix4fv(U.uShVP, false, shVP); gl.uniform3fv(U.uLD, LD); gl.uniform3fv(U.uLC, LC); gl.uniform1i(U.uNL, L.length); gl.uniform1i(U.uShN, nSh == null ? Math.min(shN, L.length) : nSh); gl.uniform1f(U.uLite, pcf === true ? 0 : lite ? 1 : 0); gl.uniform1f(U.uShTex, 1 / SHS); gl.uniform1f(U.uNO, 3 * opt.shadowRadius / SHS); gl.uniform1f(U.uDbg, window.__dbgShadow || 0);
      gl.uniform3fv(U.uSky, env.sky); gl.uniform3fv(U.uGnd, env.gnd); gl.uniform3fv(U.uEye, eye); gl.uniform3fv(U.uFog, env.fog); gl.uniform1f(U.uFogD, env.fogD); gl.uniform1f(U.uExpo, env.expo || 1);
      gl.uniform1i(U.uTex, 0); gl.uniform1i(U.uSh, 1); gl.uniform1i(U.uDet, 2);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, shTex);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, detTex.t);
      return U;
    }
    function drawGrass(t, nSh) {
      if (!grass) return;
      gl.useProgram(PG.p); const G2 = PG.U;
      gl.uniformMatrix4fv(G2.uVP, false, VPm); gl.uniformMatrix4fv(G2.uShVP, false, shVP); gl.uniform3fv(G2.uLD, LD); gl.uniform3fv(G2.uLC, LC); gl.uniform1i(G2.uNL, L.length); gl.uniform1i(G2.uShN, nSh == null ? Math.min(shN, L.length) : nSh);
      gl.uniform4fv(G2.uRect, grass.rect); gl.uniform1f(G2.uTime, t); gl.uniform1f(G2.uExpo, env.expo || 1); gl.uniform1f(G2.uFogD, env.fogD); gl.uniform3fv(G2.uSky, env.sky); gl.uniform3fv(G2.uEye, eye); gl.uniform3fv(G2.uFog, env.fog);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, grass.tex.t); gl.uniform1i(G2.uTex, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, shTex); gl.uniform1i(G2.uSh, 1);
      gl.bindVertexArray(grass.vao); gl.drawElementsInstanced(gl.TRIANGLES, 9, gl.UNSIGNED_SHORT, 0, grass.count);
    }
    function drawCrowdNow(t) {
      if (!crowd) return;
      gl.useProgram(PC.p); const C = PC.U;
      gl.uniformMatrix4fv(C.uVP, false, VPm); gl.uniform1f(C.uTime, t); gl.uniform1f(C.uCheerA, crowd.cheer.A); gl.uniform1f(C.uCheerB, crowd.cheer.B); gl.uniform1f(C.uScale, crowd.scale);
      gl.uniform3fv(C.uSky, env.sky); gl.uniform3fv(C.uGnd, env.gnd); gl.uniform3fv(C.uEye, eye); gl.uniform3fv(C.uFog, env.fog); gl.uniform1f(C.uFogD, env.fogD); gl.uniform3fv(C.uKey, L[0] ? L[0].dir : [0, 1, 0]);
      gl.bindVertexArray(crowd.vao); gl.drawElementsInstanced(gl.TRIANGLES, crowd.n, gl.UNSIGNED_SHORT, 0, crowd.count);
    }
    function blended(list) {
      gl.useProgram(P.p);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      drawItems(list, P.U, false);
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    // rectangle de l'écran (en pixels du calque) où un objet peut projeter son ombre sur le sol
    function zoneRect(x, z, h, r) {
      const pts = [[x - r, z - r], [x + r, z - r], [x - r, z + r], [x + r, z + r]];
      for (let i = 0; i < Math.min(shN, L.length); i++) { const d = L[i].dir, k = h / Math.max(0.15, d[1]); pts.push([x - d[0] * k - r, z - d[2] * k - r], [x - d[0] * k + r, z - d[2] * k + r], [x - d[0] * k - r, z - d[2] * k + r], [x - d[0] * k + r, z - d[2] * k - r]); }
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const [px, pz] of pts) {
        const m = VPm, cx = m[0] * px + m[8] * pz + m[12], cy = m[1] * px + m[9] * pz + m[13], cw = m[3] * px + m[11] * pz + m[15];
        if (cw <= 0.01) { x0 = 0; y0 = 0; x1 = VW; y1 = VH; break; }
        const sx = (cx / cw * 0.5 + 0.5) * VW, sy = (cy / cw * 0.5 + 0.5) * VH;
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      }
      x0 = Math.max(0, Math.floor(x0) - 2); y0 = Math.max(0, Math.floor(y0) - 2); x1 = Math.min(VW, Math.ceil(x1) + 2); y1 = Math.min(VH, Math.ceil(y1) + 2);
      if (x1 > x0 && y1 > y0) zones.push([x0, y0, x1 - x0, y1 - y0]);
    }
    function render(t) {
      gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
      const useCache = cache && cfb.ok;
      // 1) cartes d'ombres
      if (!useCache) {
      gl.useProgram(PS.p); gl.bindFramebuffer(gl.FRAMEBUFFER, shFB); gl.viewport(0, 0, SHS, SHS);
      gl.uniform1i(PS.U.uTex, 0);
      gl.colorMask(false, false, false, false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
      for (let i = 0; i < Math.min(shN, L.length); i++) {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, shTex, 0, i);
        gl.clear(gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(PS.U.uVP, false, L[i].vp);
        drawItems(statics.filter(s => s.mat.cast), PS.U, true); drawItems(frame, PS.U, true);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL); gl.colorMask(true, true, true, true);
      }
      const sOpaque = statics.filter(s => !s.mat.blend), sBlend = statics.filter(s => s.mat.blend);
      const fOpaque = frame.filter(s => !s.mat.blend), fBlend = frame.filter(s => s.mat.blend);
      if (useCache) {
        // 2a) décor en haute qualité (4 ombres douces, herbe 3D, flou d'arrière-plan, halo), calculé une fois.
        // La foule qui fait la fête : 3 images pré-calculées par camp, jouées en boucle (aucun recalcul pendant le jeu)
        bgFrame++;
        const nL = Math.min(4, L.length);
        if (bgVP !== VPm) { for (const k in bgSets) gl.deleteFramebuffer(bgSets[k].fb); bgSets = {}; bgVP = VPm; }
        const ca = crowd && crowd.cheer.A > 0, cb = crowd && crowd.cheer.B > 0;
        const key = ca && cb ? 'AB' : ca ? 'A' : cb ? 'B' : 'idle', fr = key === 'idle' ? 0 : Math.floor(t * 7) % 3;
        let target = bgSets[key + fr];
        if (!target) {
          const avail = bgSets[key + '0'] || bgSets[key + '1'] || bgSets[key + '2'];
          if (!avail || !bgSets.idle0 || bgFrame - lastBg > 4) { target = renderBg(key, fr, nL); lastBg = bgFrame; } else target = avail;
        } else if (key === 'idle' && bgFrame - lastBg > 12 && bgFrame > 30) {
          // préparer à l'avance les images de fête, une de temps en temps
          const next = ['A0', 'B0', 'A1', 'B1', 'A2', 'B2', 'AB0', 'AB1', 'AB2'].find(k => !bgSets[k]);
          if (next) { renderBg(next.replace(/\d/, ''), +next.slice(-1), nL); lastBg = bgFrame; }
        }
        gl.enable(gl.DEPTH_TEST);
        // 2b) ombres des personnages seulement
        gl.useProgram(PS.p); gl.bindFramebuffer(gl.FRAMEBUFFER, shFB); gl.viewport(0, 0, SHS, SHS); gl.colorMask(false, false, false, false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
        const nD = Math.min(shN, L.length);
        for (let i = 0; i < nD; i++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, shTex, 0, i); gl.clear(gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(PS.U.uVP, false, L[i].vp); drawItems(frame, PS.U, true); }
        gl.disable(gl.POLYGON_OFFSET_FILL); gl.colorMask(true, true, true, true);
        // 2c) image : copie du décor, ombres posées sur la pelouse (et l'herbe), puis personnages
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, cfb.work);
        gl.blitFramebuffer(0, 0, VW, VH, 0, 0, VW, VH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, pp.res);
        gl.blitFramebuffer(0, 0, VW, VH, 0, 0, VW, VH, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
        gl.bindFramebuffer(gl.FRAMEBUFFER, cfb.work); gl.viewport(0, 0, VW, VH);
        const recv = sOpaque.filter(s => s.mat.recv);
        if (recv.length && zones.length) {
          gl.useProgram(PO.p); const O = PO.U;
          gl.uniformMatrix4fv(O.uVP, false, VPm); gl.uniformMatrix4fv(O.uShVP, false, shVP); gl.uniform1i(O.uShN, nD); gl.uniform1f(O.uShTex, 1 / SHS); gl.uniform4fv(O.uStr, cfb.str); gl.uniform1i(O.uSh, 1);
          gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, shTex);
          gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.depthFunc(gl.LEQUAL);
          gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-4, -64);
          gl.enable(gl.SCISSOR_TEST);
          for (const z of zones) { gl.scissor(z[0], z[1], z[2], z[3]); for (const it of recv) { gl.uniformMatrix4fv(O.uM, false, it.m); gl.bindVertexArray(it.mesh.vao); gl.drawElements(gl.TRIANGLES, it.mesh.n, it.mesh.type, 0); } }
          gl.disable(gl.SCISSOR_TEST); gl.disable(gl.POLYGON_OFFSET_FILL); gl.depthFunc(gl.LESS); gl.depthMask(true); gl.disable(gl.BLEND);
        }
        const U = mainUniforms(nD, false);
        drawItems(fOpaque, U, false); blended(fBlend);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, cfb.work); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
        gl.blitFramebuffer(0, 0, VW, VH, 0, 0, VW, VH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
        gl.bindVertexArray(null); frame.length = 0; zones = []; batchIdx = 0;
        return;
      }
      const post = usePost && pp.ok;
      gl.bindFramebuffer(gl.FRAMEBUFFER, post ? pp.ms : null); gl.viewport(0, 0, VW, VH);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      // 2) scène éclairée
      const U = mainUniforms();
      drawItems(sOpaque.concat(fOpaque), U, false);
      drawGrass(t);
      drawCrowdNow(t);
      blended(sBlend.concat(fBlend));
      gl.bindVertexArray(null);
      frame.length = 0; zones = []; batchIdx = 0;
      if (post) postPass(t);
    }
    function setCrowd(people, scale) {
      // people : [{x, y, z, ph, col:[r,g,b], skin:[r,g,b], team:0|1}]
      const parts = [];
      const sg = lite ? 5 : 8; const body = lathe([[1.42, 0.0001], [1.4, 0.13], [1.3, 0.21], [0.95, 0.2], [0.55, 0.19], [0.5, 0.0001]], sg); body.u = body.u.map((v, i) => (i % 2 === 0 ? 0 : v)); parts.push({ g: body, m: M.id() });
      const head = sphereGeo(sg, lite ? 4 : 6); head.u = head.u.map((v, i) => (i % 2 === 0 ? 1 : v)); parts.push({ g: head, m: M.chain(M.T(0, 1.62, 0), M.S(0.12, 0.14, 0.12)) });
      for (const s of [-1, 1]) { const a = limbGeo(0.055, 0.045, 0.5, lite ? 4 : 6); a.u = a.u.map((v, i) => (i % 2 === 0 ? 2 : v)); parts.push({ g: a, m: M.chain(M.T(s * 0.24, 1.38, 0.02), M.RZ(s * 0.12)) }); }
      const hair = sphereGeo(sg, lite ? 2 : 4, true); hair.u = hair.u.map((v, i) => (i % 2 === 0 ? 3 : v)); parts.push({ g: hair, m: M.chain(M.T(0, 1.65, -0.01), M.S(0.125, 0.12, 0.13)) });
      const g = merge(parts);
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const buf = (loc, data, size, inst) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); if (inst) gl.vertexAttribDivisor(loc, 1); };
      buf(0, g.p, 3); buf(1, g.n, 3); buf(2, g.u, 2);
      const ip = [], ic = [], is = [];
      for (const p of people) { ip.push(p.x, p.y, p.z, p.ph); ic.push(...p.col); is.push(...p.skin, p.team); }
      buf(4, ip, 4, true); buf(5, ic, 3, true); buf(6, is, 4, true);
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(g.i), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      crowd = { vao, n: g.i.length, count: people.length, cheer: { A: 0, B: 0 }, scale: scale || 1 };
      return crowd;
    }
    // déformation 2D de l'image (zoom sur un but, tremblement) appliquée à la caméra
    function screenXform(s, ox, oy) {
      if (screenXform.last && screenXform.last[0] === s && screenXform.last[1] === ox && screenXform.last[2] === oy) return;
      screenXform.last = [s, ox, oy];
      if (s === 1 && !ox && !oy) { VPm = baseVP; return; }
      const A = M.id(); A[0] = s; A[5] = s; A[12] = s - 1 + 2 * ox / LW; A[13] = 1 - s - 2 * oy / LH;
      VPm = M.mul(A, baseVP);
    }
    let batch = null, batchIdx = 0; const dyn = {};
    function endBatch(key) {
      const list = batch; batch = null; if (!list || !list.length) return; key = key || 'h' + batchIdx;
      let nv = 0, ni = 0; for (const it of list) { nv += it.mesh.g.p.length / 3; ni += it.mesh.g.i.length; }
      let d = dyn[key];
      if (!d || d.cap < nv || d.icap < ni) {
        const cap = Math.ceil(nv * 1.3), icap = Math.ceil(ni * 1.3);
        const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
        const mkb = (loc, size, n) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, n * size * 4, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); return b; };
        d = { vao, cap, icap, pb: mkb(0, 3, cap), nb: mkb(1, 3, cap), ub: mkb(2, 2, cap), cb: mkb(3, 3, cap), ib: gl.createBuffer(), P: new Float32Array(cap * 3), N: new Float32Array(cap * 3), UV: new Float32Array(cap * 2), C: new Float32Array(cap * 3), I: new Uint16Array(icap), colors: true, type: gl.UNSIGNED_SHORT, n: 0 };
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, d.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, icap * 2, gl.DYNAMIC_DRAW); gl.bindVertexArray(null);
        dyn[key] = d;
      }
      const P3 = d.P, N3 = d.N, C3 = d.C, I3 = d.I; let v = 0, ii = 0;
      for (const it of list) {
        const g = it.mesh.g, m = it.m, c = it.mat.col || [1, 1, 1], n = g.p.length / 3, base = v;
        const cr = Math.pow(c[0], 1), cg = c[1], cb = c[2];
        for (let k = 0; k < n; k++) {
          const x = g.p[k * 3], y = g.p[k * 3 + 1], z = g.p[k * 3 + 2], o = v * 3;
          P3[o] = m[0] * x + m[4] * y + m[8] * z + m[12]; P3[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; P3[o + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
          const nx = g.n[k * 3], ny = g.n[k * 3 + 1], nz = g.n[k * 3 + 2];
          N3[o] = m[0] * nx + m[4] * ny + m[8] * nz; N3[o + 1] = m[1] * nx + m[5] * ny + m[9] * nz; N3[o + 2] = m[2] * nx + m[6] * ny + m[10] * nz;
          C3[o] = cr; C3[o + 1] = cg; C3[o + 2] = cb; v++;
        }
        for (const i of g.i) I3[ii++] = i + base;
      }
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, d.pb); gl.bufferData(gl.ARRAY_BUFFER, P3.subarray(0, v * 3), gl.STREAM_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, d.nb); gl.bufferData(gl.ARRAY_BUFFER, N3.subarray(0, v * 3), gl.STREAM_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, d.cb); gl.bufferData(gl.ARRAY_BUFFER, C3.subarray(0, v * 3), gl.STREAM_DRAW);
      gl.bindVertexArray(d.vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, d.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, I3.subarray(0, ii), gl.STREAM_DRAW); gl.bindVertexArray(null);
      d.n = ii;
      frame.push(item(d, M.id(), { col: [1, 1, 1], rough: 0.6, spec: 0.22, rim: 0.22, wrap: 0.3, cast: true }));
    }
    return {
      beginBatch() { batch = []; batchIdx++; }, endBatch,
      gl, M, mesh, texture, render, setCrowd, setGrass, screenXform, postOpt, lite,
      addStatic(meshObj, m, mat) { statics.push(item(meshObj, m, mat)); },
      draw(meshObj, m, mat) { if (batch && mat && !mat.tex && !mat.blend && !mat.emis && !mat.two && meshObj.g) batch.push(item(meshObj, m, mat)); else frame.push(item(meshObj, m, mat)); },
      zone(x, z, h, r) { if (cache) zoneRect(x, z, h, r || 0.6); },
      contact(x, z, rx, rz, a) { frame.push(item(aoMesh, M.chain(M.T(x, 0.012, z), M.S(rx, 1, rz)), { tex: aoTex, blend: true, emis: 1, col: [0, 0, 0], noShadow: true, alphaMul: a })); },
      get crowd() { return crowd; },
      debug() { gl.bindFramebuffer(gl.FRAMEBUFFER, shFB); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, shTex, 0, 0); const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return { st, complete: gl.FRAMEBUFFER_COMPLETE, err: gl.getError(), L: L.length, names: Object.keys(P.U), nl: gl.getUniform(P.p, P.U.uNL), lc: Array.from(gl.getUniform(P.p, P.U.uLC) || []), psU: Object.keys(PS.U) }; },
    };
  }

  // ---------------------------------------------------------- joueurs 3D articulés
  function hexRGB(h) { if (!h || h[0] !== '#') return [1, 1, 1]; const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }
  function humanKit(S) {
    const lo = !!S.lite, sg = lo ? 7 : 12, cp = lo ? 2 : 5, sp = lo ? 9 : 18, rg = lo ? 6 : 12;
    const limb = (a, b, l, n) => S.mesh(limbGeo(a, b, l, lo ? Math.min(n || sg, sg) : (n || sg), cp));
    const g = {
      torso: S.mesh(lathe([[0.6, 0.0001], [0.59, 0.12], [0.56, 0.2], [0.5, 0.215], [0.36, 0.2], [0.2, 0.175], [0.06, 0.165], [0, 0.0001]], lo ? 12 : 20)),
      hips: S.mesh(lathe([[0.04, 0.0001], [0.04, 0.17], [-0.1, 0.18], [-0.2, 0.175], [-0.2, 0.0001]], lo ? 10 : 18)),
      thigh: limb(0.085, 0.062, 0.44), shortLeg: limb(0.098, 0.09, 0.15),
      shin: limb(0.058, 0.04, 0.44), sock: limb(0.064, 0.047, 0.34),
      upper: limb(0.052, 0.043, 0.27, 10), sleeve: limb(0.064, 0.06, 0.12, 10),
      fore: limb(0.042, 0.033, 0.25, 10), sphere: S.mesh(sphereGeo(sp, rg)), cap: S.mesh(sphereGeo(sp, lo ? 4 : 8, true)),
      neck: limb(0.055, 0.055, 0.08, 10), boot: S.mesh(sphereGeo(lo ? 8 : 12, lo ? 5 : 8)),
      collar: S.mesh(lathe([[0.03, 0.0001], [0.03, 0.068], [0.0, 0.075], [-0.01, 0.0001]], 16)),
      box: S.mesh(boxGeo(1, 1, 1)), lens: S.mesh(lathe([[0.5, 0.0001], [0.5, 1], [-0.5, 1], [-0.5, 0.0001]], lo ? 8 : 14)),
    };
    return g;
  }
  // texture du maillot : bande, numéro et nom dans le dos
  function shirtCanvas(T, num, name, gk) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d');
    const J = gk ? (T.gardien || '#1fae5b') : T.maillot, B = gk ? '#111111' : T.bande;
    const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, J); g.addColorStop(1, J); x.fillStyle = J; x.fillRect(0, 0, 512, 256);
    if (gk) { x.strokeStyle = 'rgba(0,0,0,.18)'; x.lineWidth = 10; for (let i = -10; i < 30; i++) { x.beginPath(); x.moveTo(i * 26, 0); x.lineTo(i * 26 + 120, 256); x.stroke(); } }
    else { x.fillStyle = B; x.fillRect(0.25 * 512 - 34, 0, 68, 256); x.fillRect(0.75 * 512 - 34, 0, 68, 256); }
    // col
    x.fillStyle = gk ? '#111' : B; x.fillRect(0, 0, 512, 12);
    // plis
    x.strokeStyle = 'rgba(0,0,0,.08)'; x.lineWidth = 3; for (let i = 0; i < 12; i++) { x.beginPath(); x.moveTo(i * 44 + 10, 140); x.quadraticCurveTo(i * 44 + 30, 190, i * 44 + 20, 250); x.stroke(); }
    const tc = gk ? '#111' : (T.texte || '#fff'), oc = tc.toLowerCase() === '#ffffff' || tc.toLowerCase() === '#fff' ? 'rgba(0,0,0,.6)' : 'rgba(255,255,255,.7)';
    // dos : numéro + nom (le dos est à u = 0.75, la texture est vue à l'envers horizontalement depuis l'arrière)
    x.save(); x.translate(0.75 * 512, 0); x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    if (name) { let fs = 26; x.font = `900 ${fs}px Arial Black, Impact, sans-serif`; const w = x.measureText(name).width; if (w > 120) { fs *= 120 / w; x.font = `900 ${fs}px Arial Black, Impact, sans-serif`; } x.fillStyle = tc; x.fillText(name, 0, 52); }
    x.font = '900 92px Arial Black, Impact, sans-serif'; x.lineWidth = 6; x.strokeStyle = oc; x.strokeText(String(num), 0, 128); x.fillStyle = tc; x.fillText(String(num), 0, 128);
    x.restore();
    // devant : petit numéro + écusson
    x.save(); x.translate(0.25 * 512, 0); x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '900 40px Arial Black, Impact, sans-serif'; x.fillStyle = tc; x.fillText(String(num), 0, 150);
    x.fillStyle = gk ? '#111' : B; x.beginPath(); x.arc(-34, 70, 12, 0, 7); x.fill(); x.strokeStyle = tc; x.lineWidth = 2; x.stroke(); x.restore();
    return c;
  }
  // pose : { x, y, z, heading, lean, roll, crouch, hip:[g, d], knee:[g, d], abd:[g, d] (jambes), sh:[g, d], shAbd:[g, d], el:[g, d], headYaw, s (échelle) }
  function drawHuman(S, K, look, p) {
    const lite = S.lite; S.beginBatch();
    const s = p.s || 1, mat = (col, extra) => Object.assign({ col, cast: true }, extra || {});
    const skin = mat(look.skin, { rough: 0.5, spec: 0.22, rim: 0.25, wrap: 0.45 });
    const root = M.chain(M.T(p.x, p.y || 0, p.z), M.RY(p.heading || 0), M.RZ(p.roll || 0), M.RX(p.pitch || 0), M.S(s));
    const pel = M.chain(root, M.T(0, 0.95 - (p.crouch || 0) + (p.bob || 0), 0), M.RX(p.lean || 0));
    // bassin + short
    S.draw(K.hips, pel, mat(look.shorts, { rough: 0.6 }));
    S.draw(K.torso, M.chain(pel, M.RY(p.twist || 0), M.S(1, 1, 0.66)), { col: [1, 1, 1], tex: look.shirt, rough: 0.62, spec: 0.2, rim: 0.32, wrap: 0.2, uv: [1, 1, 0, 0] });
    const chest = M.chain(pel, M.RY(p.twist || 0));
    S.draw(K.neck, M.chain(chest, M.T(0, 0.66, 0)), skin);
    if (!lite) S.draw(K.collar, M.chain(chest, M.T(0, 0.6, 0), M.S(1, 1, 0.8)), { col: look.collar || look.sleeve, rough: 0.7, cast: false });
    for (const sd of [-1, 1]) { S.draw(K.sphere, M.chain(chest, M.T(sd * 0.19, 0.5, 0), M.S(0.075, 0.07, 0.07)), { col: look.sleeve, rough: 0.75, cast: true }); S.draw(K.sphere, M.chain(pel, M.T(sd * 0.09, -0.07, 0), M.S(0.1, 0.09, 0.1)), { col: look.shorts, rough: 0.6, cast: false }); }
    const head = M.chain(chest, M.T(0, 0.74, 0), M.RY(p.headYaw || 0), M.RX(p.headPitch || 0));
    S.draw(K.sphere, M.chain(head, M.S(0.1, 0.122, 0.112)), skin);
    if (!lite) for (const sd of [-1, 1]) S.draw(K.sphere, M.chain(head, M.T(sd * 0.1, -0.005, -0.005), M.S(0.018, 0.032, 0.022)), skin);
    S.draw(K.sphere, M.chain(head, M.T(0, -0.012, 0.11), M.S(0.017, 0.024, 0.02)), skin);
    if (!lite) for (const sd of [-1, 1]) { S.draw(K.sphere, M.chain(head, M.T(sd * 0.036, 0.012, 0.097), M.S(0.013, 0.009, 0.008)), mat([0.05, 0.04, 0.04], { rough: 0.2, spec: 0.8, cast: false })); S.draw(K.box, M.chain(head, M.T(sd * 0.037, 0.035, 0.1), M.RZ(sd * 0.15), M.S(0.03, 0.006, 0.006)), mat(look.hair, { cast: false })); }
    if (!lite) S.draw(K.box, M.chain(head, M.T(0, -0.055, 0.098), M.S(0.035, 0.006, 0.01)), mat([0.45, 0.22, 0.2], { cast: false }));
    const hs = look.hairStyle || 0;
    if (hs === 1) S.draw(K.sphere, M.chain(head, M.T(0, 0.04, -0.012), M.S(0.135, 0.13, 0.138)), mat(look.hair, { rough: 0.95, spec: 0.05 }));
    else S.draw(K.cap, M.chain(head, M.T(0, 0.012, -0.008), M.RX(-0.22), M.S(0.108 + (hs === 2 ? -0.004 : 0.004), 0.125, 0.12)), mat(look.hair, { rough: 0.9, spec: 0.08 }));
    // jambes
    for (const [i, sd] of [[0, -1], [1, 1]]) {
      const hip = M.chain(pel, M.T(sd * 0.095, -0.06, 0), M.RZ(sd * ((p.abd && p.abd[i]) || 0.03)), M.RX(-(p.hip ? p.hip[i] : 0)));
      S.draw(K.thigh, hip, skin);
      S.draw(K.shortLeg, M.chain(hip, M.T(0, 0.04, 0)), mat(look.shorts, { rough: 0.6 }));
      const knee = M.chain(hip, M.T(0, -0.44, 0), M.RX(p.knee ? p.knee[i] : 0));
      if (!lite) S.draw(K.sphere, M.chain(knee, M.S(0.066)), skin);
      S.draw(K.shin, knee, skin);
      S.draw(K.sock, M.chain(knee, M.T(0, -0.09, 0)), mat(look.sock, { rough: 0.8 }));
      if (look.sockBand) S.draw(K.sock, M.chain(knee, M.T(0, -0.11, 0), M.S(1.02, 0.12, 1.02)), mat(look.sockBand, { rough: 0.8 }));
      const ank = M.chain(knee, M.T(0, -0.45, 0), M.RX((p.hip ? p.hip[i] : 0) - (p.knee ? p.knee[i] : 0) + (p.lean ? -p.lean : 0) + ((p.foot && p.foot[i]) || 0)));
      S.draw(K.boot, M.chain(ank, M.T(0, -0.02, 0.055), M.S(0.052, 0.042, 0.135)), mat(look.boot, { rough: 0.35, spec: 0.5 }));
      if (!lite) S.draw(K.box, M.chain(ank, M.T(0, -0.055, 0.05), M.S(0.09, 0.012, 0.25)), mat([0.95, 0.95, 0.95], { rough: 0.5 }));
    }
    // bras
    for (const [i, sd] of [[0, -1], [1, 1]]) {
      const sh = M.chain(chest, M.T(sd * 0.215, 0.52, 0), M.RZ(sd * ((p.shAbd && p.shAbd[i]) || 0.12)), M.RX(-(p.sh ? p.sh[i] : 0)));
      S.draw(K.upper, sh, skin);
      S.draw(K.sleeve, M.chain(sh, M.T(0, 0.02, 0)), { col: look.sleeve, rough: 0.75, cast: true });
      const el = M.chain(sh, M.T(0, -0.27, 0), M.RX(-(p.el ? p.el[i] : 0.15)));
      if (!lite) S.draw(K.sphere, M.chain(el, M.S(0.044)), skin);
      S.draw(K.fore, el, skin);
      if (look.gloves) { S.draw(K.sphere, M.chain(el, M.T(0, -0.29, 0.01), M.S(0.055, 0.075, 0.04)), mat(look.gloves, { rough: 0.6 })); S.draw(K.sphere, M.chain(el, M.T(0, -0.23, 0), M.S(0.048, 0.03, 0.045)), mat(look.gloveBand || [0.1, 0.1, 0.1])); }
      else S.draw(K.sphere, M.chain(el, M.T(0, -0.28, 0.005), M.S(0.04, 0.052, 0.025)), skin);
      if (p.prop && i === 1) p.prop(el);
    }
    S.endBatch();
    return { root, chest, head };
  }
  // ---------------------------------------------------------- animations
  const A = {
    idle(t, ph) { const b = Math.sin(t * 2 + (ph || 0)) * 0.006; return { bob: b, hip: [0.02, -0.02], knee: [0.06, 0.06], sh: [0.05, -0.03], shAbd: [0.13, 0.13], el: [0.25, 0.3], lean: 0.03 }; },
    run(ph, sp) {
      const k = Math.min(1, sp), s = Math.sin(ph), c = Math.cos(ph);
      return { bob: Math.abs(c) * 0.04 * k - 0.02 * k, lean: 0.12 * k + 0.02, hip: [0.65 * s * k, -0.65 * s * k], knee: [(0.25 + 0.95 * Math.max(0, -s)) * k + 0.05, (0.25 + 0.95 * Math.max(0, s)) * k + 0.05],
        sh: [-0.6 * s * k, 0.6 * s * k], el: [0.9 * k + 0.2, 0.9 * k + 0.2], shAbd: [0.15, 0.15], twist: 0.12 * s * k };
    },
    kick(k) { // k : 0 -> 1 (élan arrière puis frappe)
      const back = Math.sin(Math.min(1, k * 2) * Math.PI / 2), fwd = k > 0.5 ? Math.sin((k - 0.5) * 2 * Math.PI / 2) : 0;
      return { lean: -0.1 + fwd * 0.05, hip: [0.15, -0.7 * back * (1 - fwd) + 1.3 * fwd], knee: [0.35, 1.3 * back * (1 - fwd) + 0.2 * fwd], sh: [0.5 * fwd - 0.2, -0.6 * fwd + 0.3], shAbd: [0.6, 0.5], el: [0.4, 0.4], twist: 0.25 * fwd };
    },
    keeper(t) { const b = Math.sin(t * 5) * 0.01; return { crouch: 0.17 + b, lean: 0.35, hip: [0.6, 0.6], knee: [1.05, 1.05], abd: [0.18, 0.18], sh: [0.55, 0.55], shAbd: [0.75, 0.75], el: [0.65, 0.65], headPitch: -0.3 }; },
    dive(dir, a, hi) { return { roll: -dir * a * (hi ? 1.25 : 1.45), y: a * (hi ? 0.95 : 0.35), lean: 0.1, hip: [0.3, 0.1], knee: [0.4, 0.2], sh: [0, 0], shAbd: [2.7 * a + 0.3, 2.7 * a + 0.3], el: [0.1, 0.1], crouch: 0.05 * (1 - a) }; },
    cheer(t, ph) { const w = Math.sin(t * 10 + (ph || 0)) * 0.15; return { bob: Math.abs(Math.sin(t * 8 + (ph || 0))) * 0.05, hip: [0, 0], knee: [0.1, 0.1], sh: [0.3, 0.3], shAbd: [2.6 + w, 2.6 - w], el: [0.3, 0.3], lean: -0.08, headPitch: -0.3 }; },
    kneel() { return { crouch: 0.48, lean: 0.12, hip: [1.5, -0.1], knee: [1.6, 1.9], foot: [0, 0.2], sh: [1.25, 1.25], shAbd: [0.35, 0.35], el: [1.6, 1.6], headPitch: 0 }; },
  };

  return { create, M, lathe, limbGeo, sphereGeo, boxGeo, quadGeo, gridGeo, merge, humanKit, shirtCanvas, drawHuman, A, hexRGB };
})();
