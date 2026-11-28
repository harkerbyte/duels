/* Thunder Dojo 3D renderer. A small software renderer for the fight: smooth-lofted bodies, real 3D arenas, element
 * forms, blood and finishing moves. The rules, networking and chat live in kombat.js; this file only draws.
 * Speed: meshes are projected once, faces are bucketed into a few flat tones per part, parts (not faces) are depth sorted,
 * and every part costs one outline stroke plus a handful of fills. No glow, no bloom. */
(function () {
"use strict";
const C = window.KombatCore; if (!C) return;
const { CH, pose, ik, viewAct, SC, GY, H, clamp, lerp, rnd, MOVES, ATTACKS } = C;
const F = 700, NEAR = 22, OUT = 2.1;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const rgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const LIGHT = norm([-.45, .8, .55]), FILL = norm([.6, .3, -.5]), TONES = [.42, .56, .7, .84, 1, 1.14];
let CAPS = { on: false, id: 0, ox: 0, vx: 3.2, flash: 0 }, RT = null, LO = null, LOg = null, ZBUF = null, IDBUF = null, PLO = null, K3 = null;
let g = null, cam = null, VIEW = { cx: 400, cy: 210, f: F, w: 800 }, R = null, PR = null, unlit = false, floorClip = false;
const colCache = new Map();
function toneStr(col, i) {
  const key = (((col[0] | 0) << 16) | ((col[1] | 0) << 8) | (col[2] | 0)) * 8 + i; let s = colCache.get(key);
  if (!s) { const k = TONES[i]; s = "rgb(" + Math.min(255, Math.round(col[0] * k)) + "," + Math.min(255, Math.round(col[1] * k)) + "," + Math.min(255, Math.round(col[2] * k)) + ")"; if (colCache.size > 4000) colCache.clear(); colCache.set(key, s); }
  return s;
}
/* ---------------------------------------------------------------- the mesh pipeline */
let Vf = new Float64Array(9000), Vn = 0, Qf = new Float64Array(12000), Qn = 0;       // scratch mesh: vertices, quads (4 indices + outward normal)
let POOL = new Float32Array(1 << 18), PP = 0, parts = [];                             // projected faces of this frame
const SV = new Float64Array(9000);
const vtx = (x, y, z) => { Vf[Vn++] = x; Vf[Vn++] = y; Vf[Vn++] = z; return Vn / 3 - 1; };
const quad = (a, b, c, d, nx, ny, nz) => { Qf[Qn++] = a; Qf[Qn++] = b; Qf[Qn++] = c; Qf[Qn++] = d; Qf[Qn++] = nx; Qf[Qn++] = ny; Qf[Qn++] = nz; };
function flushMesh(col, bias = 0) {
  if (CAPS.on) return capMesh(col);
  const nv = Vn / 3, nq = Qn / 7, P = cam.pos, Rr = cam.right, U = cam.up, Fw = cam.fwd;
  for (let i = 0; i < nv; i++) {
    const x = Vf[3 * i] - P[0], y = Vf[3 * i + 1] - P[1], z = Vf[3 * i + 2] - P[2];
    SV[3 * i] = x * Rr[0] + y * Rr[1] + z * Rr[2]; SV[3 * i + 1] = x * U[0] + y * U[1] + z * U[2]; SV[3 * i + 2] = x * Fw[0] + y * Fw[1] + z * Fw[2];
  }
  { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, behind = false;   // skip meshes that are entirely off screen
    for (let i = 0; i < nv; i++) { const z = SV[3 * i + 2]; if (z < NEAR) { behind = true; break; } const w = VIEW.f / z, x = VIEW.cx + SV[3 * i] * w, y = VIEW.cy - SV[3 * i + 1] * w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (!behind && (x1 < -40 || x0 > VIEW.w + 40 || y1 < -40 || y0 > H + 40)) return; }
  const tone = new Int8Array(nq), counts = [0, 0, 0, 0, 0, 0]; let zsum = 0, zn = 0;
  for (let q = 0; q < nq; q++) {
    const o = q * 7, a = Qf[o] * 3, b = Qf[o + 1] * 3, c = Qf[o + 2] * 3, d = Qf[o + 3] * 3; tone[q] = -1;
    if (SV[a + 2] < NEAR || SV[b + 2] < NEAR || SV[c + 2] < NEAR || SV[d + 2] < NEAR) continue;
    const nx = Qf[o + 4], ny = Qf[o + 5], nz = Qf[o + 6];
    const cx = (Vf[a] + Vf[b] + Vf[c] + Vf[d]) / 4 - P[0], cy = (Vf[a + 1] + Vf[b + 1] + Vf[c + 1] + Vf[d + 1]) / 4 - P[1], cz = (Vf[a + 2] + Vf[b + 2] + Vf[c + 2] + Vf[d + 2]) / 4 - P[2];
    const facing = nx * cx + ny * cy + nz * cz; if (facing > 0) continue;                           // facing away
    if (floorClip && cy + P[1] < 1) continue;                                                      // below the floor: swallowed by the ground
    let k;
    if (unlit) k = 4; else {
      const dl = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]), df = Math.max(0, nx * FILL[0] + ny * FILL[1] + nz * FILL[2]), L = Math.hypot(cx, cy, cz) || 1, rim = 1 - Math.abs(facing) / L;
      k = Math.round(1 + 4 * (.18 + .62 * dl + .2 * df) + (rim > .72 ? 1 : 0)); k = k < 0 ? 0 : k > 5 ? 5 : k;
    }
    tone[q] = k; counts[k]++; zsum += (SV[a + 2] + SV[b + 2] + SV[c + 2] + SV[d + 2]) / 4; zn++;
  }
  if (!zn) return; const part = { z: zsum / zn + bias, col, s: PP, e: 0, ts: [0, 0, 0, 0, 0, 0, 0] };
  for (let t = 0; t < 6; t++) {
    part.ts[t] = PP;
    for (let q = 0; q < nq; q++) if (tone[q] === t) {
      const o = q * 7;
      for (let k = 0; k < 4; k++) { const i = Qf[o + k] * 3, w = VIEW.f / SV[i + 2]; POOL[PP++] = VIEW.cx + SV[i] * w + cam.sx; POOL[PP++] = VIEW.cy - SV[i + 1] * w + cam.sy; }
    }
  }
  part.ts[6] = part.e = PP; parts.push(part); if (PP > POOL.length - 4000) PP = POOL.length - 4000;
}
/* ---------------------------------------------------------------- pixel look: the same meshes, splatted as chunky voxels into a low-res z-buffer */
const rgbCache = new Map();
function toneRGB(col, k) { const key = (((col[0] | 0) << 16) | ((col[1] | 0) << 8) | (col[2] | 0)) * 8 + k; let v = rgbCache.get(key); if (v === undefined) { const m = TONES[k]; v = [Math.min(255, Math.round(col[0] * m)), Math.min(255, Math.round(col[1] * m)), Math.min(255, Math.round(col[2] * m))]; if (rgbCache.size > 4000) rgbCache.clear(); rgbCache.set(key, v); } return v; }
const SX = new Float64Array(3200), SY = new Float64Array(3200);
function capMesh(col) {
  const nv = Vn / 3, nq = Qn / 7, P = cam.pos, Rr = cam.right, U = cam.up, Fw = cam.fwd, T = RT, PXs = T.PX, fl = CAPS.flash, VX = CAPS.vx;
  for (let i = 0; i < nv; i++) {
    const x = Vf[3 * i] - P[0], y = Vf[3 * i + 1] - P[1], z = Vf[3 * i + 2] - P[2], vz = x * Fw[0] + y * Fw[1] + z * Fw[2]; SV[3 * i + 2] = vz;
    if (vz < NEAR) { SX[i] = SY[i] = 0; continue; } const k = VIEW.f / vz;
    SX[i] = (VIEW.cx + (x * Rr[0] + y * Rr[1] + z * Rr[2]) * k + cam.sx) / PXs; SY[i] = (VIEW.cy - (x * U[0] + y * U[1] + z * U[2]) * k + cam.sy) / PXs;
  }
  for (let q = 0; q < nq; q++) {
    const o = q * 7, ia = Qf[o], ib = Qf[o + 1], ic = Qf[o + 2], id = Qf[o + 3], nx = Qf[o + 4], ny = Qf[o + 5], nz = Qf[o + 6], a = ia * 3, b = ib * 3, c = ic * 3, d = id * 3;
    if (SV[a + 2] < NEAR || SV[b + 2] < NEAR || SV[c + 2] < NEAR || SV[d + 2] < NEAR) continue;
    const cx = (Vf[a] + Vf[b] + Vf[c] + Vf[d]) / 4 - P[0], cy = (Vf[a + 1] + Vf[b + 1] + Vf[c + 1] + Vf[d + 1]) / 4 - P[1], cz = (Vf[a + 2] + Vf[b + 2] + Vf[c + 2] + Vf[d + 2]) / 4 - P[2];
    if (nx * cx + ny * cy + nz * cz > 0) continue; if (floorClip && cy + P[1] < 1) continue;
    let k; if (unlit) k = 4; else { const dl = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]), df = Math.max(0, nx * FILL[0] + ny * FILL[1] + nz * FILL[2]); k = Math.round(1 + 4 * (.18 + .62 * dl + .2 * df)); k = k < 0 ? 0 : k > 5 ? 5 : k; }
    const rgb = toneRGB(col, k); let r0 = rgb[0], g0 = rgb[1], b0 = rgb[2]; if (fl > 0) { r0 += (255 - r0) * fl; g0 += (255 - g0) * fl; b0 += (255 - b0) * fl; }
    if (!rasterTri(T, ia, ib, ic, r0, g0, b0, VX) | !rasterTri(T, ia, ic, id, r0, g0, b0, VX)) { /* both may be empty: draw the centre so thin parts never vanish */ }
    const mx = Math.round((SX[ia] + SX[ib] + SX[ic] + SX[id]) / 4 - .5), my = Math.round((SY[ia] + SY[ib] + SY[ic] + SY[id]) / 4 - .5);
    if (mx >= 0 && my >= 0 && mx < T.w && my < T.h) { const idx = my * T.w + mx, z = (SV[a + 2] + SV[b + 2] + SV[c + 2] + SV[d + 2]) / 4; if (z < T.zb[idx] && T.idb[idx] === 0) { T.zb[idx] = z; const p = idx * 4; T.data[p] = r0; T.data[p + 1] = g0; T.data[p + 2] = b0; T.data[p + 3] = 255; T.idb[idx] = CAPS.id; } }
  }
  Vn = 0; Qn = 0;
}
/* one flat-shaded triangle into the low-res z-buffer; every other layer of world height is a touch darker, like stacked slices */
function rasterTri(T, i0, i1, i2, r, g_, b, VX) {
  const x0 = SX[i0], y0 = SY[i0], x1 = SX[i1], y1 = SY[i1], x2 = SX[i2], y2 = SY[i2], w = T.w, h = T.h;
  const minx = Math.max(0, Math.floor(Math.min(x0, x1, x2))), maxx = Math.min(w - 1, Math.ceil(Math.max(x0, x1, x2))), miny = Math.max(0, Math.floor(Math.min(y0, y1, y2))), maxy = Math.min(h - 1, Math.ceil(Math.max(y0, y1, y2)));
  const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0); if (area > -1e-6 && area < 1e-6) return false; const inv = 1 / area;
  const z0 = SV[i0 * 3 + 2], z1 = SV[i1 * 3 + 2], z2 = SV[i2 * 3 + 2], h0 = Vf[i0 * 3 + 1], h1 = Vf[i1 * 3 + 1], h2 = Vf[i2 * 3 + 1], zb = T.zb, idb = T.idb, data = T.data, cid = CAPS.id; let wrote = false;
  for (let y = miny; y <= maxy; y++) {
    const py = y + .5;
    for (let x = minx; x <= maxx; x++) {
      const px = x + .5, w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) * inv, w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) * inv, w2 = 1 - w0 - w1;
      if (w0 < -.02 || w1 < -.02 || w2 < -.02) continue; const z = w0 * z0 + w1 * z1 + w2 * z2, idx = y * w + x; if (z >= zb[idx]) continue;
      zb[idx] = z; const par = (Math.floor((w0 * h0 + w1 * h1 + w2 * h2) / VX) & 1) ? .9 : 1, p = idx * 4; data[p] = r * par; data[p + 1] = g_ * par; data[p + 2] = b * par; data[p + 3] = 255; idb[idx] = cid; wrote = true;
      if (x < T.x0) T.x0 = x; if (x + 1 > T.x1) T.x1 = x + 1; if (y < T.y0) T.y0 = y; if (y + 1 > T.y1) T.y1 = y + 1;
    }
  }
  return wrote;
}
function outlinePass(T) {   // a dark one pixel line around everything that was splatted
  const { data, idb, w, h } = T, x0 = Math.max(0, T.x0 - 1), x1 = Math.min(w - 1, T.x1 + 1), y0 = Math.max(0, T.y0 - 1), y1 = Math.min(h - 1, T.y1 + 1);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * w + x; if (idb[i] !== 0) continue; if ((x > 0 && idb[i - 1] > 0 && idb[i - 1] < 9) || (x < w - 1 && idb[i + 1] > 0 && idb[i + 1] < 9) || (y > 0 && idb[i - w] > 0 && idb[i - w] < 9) || (y < h - 1 && idb[i + w] > 0 && idb[i + w] < 9)) { const p = i * 4; data[p] = 14; data[p + 1] = 10; data[p + 2] = 20; data[p + 3] = 255; idb[i] = 9; } }
}
const BAY = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
let LUTS = null;
function posterize(T) {   // few colours per channel with an ordered dither: the retro palette look
  if (!LUTS) { LUTS = []; for (let b = 0; b < 16; b++) { const l = new Uint8Array(256), o = (b - 7.5) * .75; for (let v = 0; v < 256; v++) { const q = Math.round((v + o) / 26) * 26; l[v] = q < 0 ? 0 : q > 255 ? 255 : q; } LUTS.push(l); } }
  const { data, w, h } = T;
  for (let y = 0; y < h; y++) { const row = (y & 3) * 4; for (let x = 0; x < w; x++) { const l = LUTS[BAY[row + (x & 3)]], p = (y * w + x) * 4; data[p] = l[data[p]]; data[p + 1] = l[data[p + 1]]; data[p + 2] = l[data[p + 2]]; } }
}
function ensureLo(w, h) {
  try {
    if (!LO) { LO = document.createElement("canvas"); LOg = LO.getContext("2d", { willReadFrequently: true }); }
    if (!LOg || !LOg.getImageData) return false; if (LO.width !== w || LO.height !== h) { LO.width = w; LO.height = h; }
    if (!ZBUF || ZBUF.length !== w * h) { ZBUF = new Float32Array(w * h); IDBUF = new Uint8Array(w * h); } return true;
  } catch (e) { return false; }
}
const STATS = { parts: 0, faces: 0, calls: 0 };
function drawParts() {
  STATS.parts = parts.length; STATS.faces = PP / 8; let calls = 0; for (const p of parts) { calls += 1; for (let t = 0; t < 6; t++) if (p.ts[t] !== p.ts[t + 1]) calls++; } STATS.calls = calls;
  parts.sort((a, b) => b.z - a.z); g.lineJoin = "round"; g.lineWidth = OUT; g.strokeStyle = "rgba(8,6,12,.9)";
  for (const p of parts) {
    g.beginPath(); for (let i = p.s; i < p.e; i += 8) { g.moveTo(POOL[i], POOL[i + 1]); g.lineTo(POOL[i + 2], POOL[i + 3]); g.lineTo(POOL[i + 4], POOL[i + 5]); g.lineTo(POOL[i + 6], POOL[i + 7]); g.closePath(); } g.stroke();
    for (let t = 0; t < 6; t++) {
      if (p.ts[t] === p.ts[t + 1]) continue;
      g.beginPath(); for (let i = p.ts[t]; i < p.ts[t + 1]; i += 8) { g.moveTo(POOL[i], POOL[i + 1]); g.lineTo(POOL[i + 2], POOL[i + 3]); g.lineTo(POOL[i + 4], POOL[i + 5]); g.lineTo(POOL[i + 6], POOL[i + 7]); g.closePath(); }
      g.fillStyle = toneStr(p.col, t); g.fill();
    }
  }
  parts.length = 0; PP = 0;
}
/* ---------------------------------------------------------------- builders: each one is a convex-ish part */
const ROWS = new Int32Array(2048);
function loft(Rg, col, sides = 8, caps = true, bias = 0) {
  if (CAPS.on) sides = Math.max(6, Math.round(sides * .62));
  Vn = 0; Qn = 0; const n = Rg.length;
  for (let i = 0; i < n; i++) {
    const a = Rg[i > 0 ? i - 1 : 0], b = Rg[i < n - 1 ? i + 1 : n - 1]; let ax0 = b[0] - a[0], ax1 = b[1] - a[1], ax2 = b[2] - a[2]; const al = Math.sqrt(ax0 * ax0 + ax1 * ax1 + ax2 * ax2) || 1; ax0 /= al; ax1 /= al; ax2 /= al;
    let u0 = ax1, u1 = -ax0, u2 = 0; let ul = Math.sqrt(u0 * u0 + u1 * u1);   // axis x Z
    if (ul < .2) { u0 = 0; u1 = ax2; u2 = -ax1; ul = Math.sqrt(u1 * u1 + u2 * u2) || 1; } u0 /= ul; u1 /= ul; u2 /= ul;
    const v0 = ax1 * u2 - ax2 * u1, v1 = ax2 * u0 - ax0 * u2, v2 = ax0 * u1 - ax1 * u0, r = Rg[i];
    for (let j = 0; j < sides; j++) { const th = j / sides * 6.2832, cs = Math.cos(th) * r[3], sn = Math.sin(th) * r[4]; ROWS[i * sides + j] = vtx(r[0] + u0 * cs + v0 * sn, r[1] + u1 * cs + v1 * sn, r[2] + u2 * cs + v2 * sn); }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < sides; j++) {
    const k = (j + 1) % sides, a = ROWS[i * sides + j], b = ROWS[i * sides + k], c = ROWS[(i + 1) * sides + k], d = ROWS[(i + 1) * sides + j], r = Rg[i];
    const mx = (Vf[a * 3] + Vf[b * 3]) / 2 - r[0], my = (Vf[a * 3 + 1] + Vf[b * 3 + 1]) / 2 - r[1], mz = (Vf[a * 3 + 2] + Vf[b * 3 + 2]) / 2 - r[2], l = Math.sqrt(mx * mx + my * my + mz * mz) || 1;
    quad(a, b, c, d, mx / l, my / l, mz / l);
  }
  if (caps) for (const sg of [-1, 1]) {
    const ri = sg < 0 ? 0 : n - 1, a = Rg[ri > 0 ? ri - 1 : 0], b = Rg[ri < n - 1 ? ri + 1 : n - 1]; let ax0 = b[0] - a[0], ax1 = b[1] - a[1], ax2 = b[2] - a[2]; const al = Math.sqrt(ax0 * ax0 + ax1 * ax1 + ax2 * ax2) || 1;
    for (let j = 1; j < sides - 1; j++) quad(ROWS[ri * sides], ROWS[ri * sides + j], ROWS[ri * sides + j + 1], ROWS[ri * sides + j + 1], ax0 / al * sg, ax1 / al * sg, ax2 / al * sg);
  }
  flushMesh(col, bias);
}
function capsule(p0, p1, r0, r1, col, sides = 8, bias = 0) {
  const a = norm(sub(p1, p0)), e = (p, k) => [p[0] + a[0] * k, p[1] + a[1] * k, p[2] + a[2] * k];
  if (CAPS.on) { loft([[...e(p0, -r0 * .55), r0 * .8, r0 * .8], [...p0, r0, r0], [...p1, r1, r1], [...e(p1, r1 * .55), r1 * .8, r1 * .8]], col, sides, false, bias); return; }
  loft([[...e(p0, -r0 * .8), r0 * .5, r0 * .5], [...e(p0, -r0 * .4), r0 * .88, r0 * .88], [...p0, r0, r0], [...p1, r1, r1], [...e(p1, r1 * .4), r1 * .88, r1 * .88], [...e(p1, r1 * .8), r1 * .5, r1 * .5]], col, sides, false, bias);
}
function blob(c, rx, ry, rz, col, rings = 5, segs = 9, bias = 0) {
  if (CAPS.on) { rings = Math.max(3, Math.round(rings * .7)); segs = Math.max(6, Math.round(segs * .62)); }
  const Rg = []; for (let i = 0; i <= rings; i++) { const th = i / rings * Math.PI; Rg.push([c[0], c[1] + ry * Math.cos(th), c[2], Math.max(.001, rx * Math.sin(th)), Math.max(.001, rz * Math.sin(th))]); }
  loft(Rg, col, segs, false, bias);
}
const sphere = (c, r, col, rings = 4, segs = 8, bias = 0) => blob(c, r, r, r, col, rings, segs, bias);
const cone = (base, tip, r, col, sides = 6, bias = 0) => loft([[...base, r, r], [...tip, .01, .01]], col, sides, true, bias);
function box(c, sx, sy, sz, col, bias = 0) {
  Vn = 0; Qn = 0; const hx = sx / 2, hy = sy / 2, hz = sz / 2, i = [];
  for (const dx of [-1, 1]) for (const dy of [-1, 1]) for (const dz of [-1, 1]) i.push(vtx(c[0] + dx * hx, c[1] + dy * hy, c[2] + dz * hz));
  quad(i[4], i[6], i[7], i[5], 1, 0, 0); quad(i[0], i[1], i[3], i[2], -1, 0, 0); quad(i[2], i[3], i[7], i[6], 0, 1, 0); quad(i[0], i[4], i[5], i[1], 0, -1, 0); quad(i[1], i[5], i[7], i[3], 0, 0, 1); quad(i[0], i[2], i[6], i[4], 0, 0, -1);
  flushMesh(col, bias);
}
function slab(a, b, c, d, col, nrm, bias = 0) { Vn = 0; Qn = 0; quad(vtx(...a), vtx(...b), vtx(...c), vtx(...d), nrm[0], nrm[1], nrm[2]); flushMesh(col, bias); }
const lerp3 = (a, b, k) => mix(a, b, k);

/* ---------------------------------------------------------------- camera, sky and floor (clipped, so they never drop out) */
function setCamera(E, rdt, t) {
  const me = E.me, foe = E.foe, mid = (me.x + foe.x) / 2, gap = Math.abs(me.x - foe.x), ar = (E.lw || 800) / H;
  let dist = lerp(430, 680, clamp(gap / 520, 0, 1)) * (ar < 1.6 ? lerp(1.25, 1, clamp((ar - 1.15) / .45, 0, 1)) : 1), yaw = .24 + .06 * (mid - 400) / 400, tx = clamp(mid, 230, 570), ty = K3 && K3.look !== "smooth" ? 70 : 78, h = K3 && K3.look !== "smooth" ? 118 : 70;
  const w = me.act === "fatal" ? me : foe.act === "fatal" ? foe : null;
  if (w && R.fin) { const k = clamp((t - w.at) / 3600, 0, 1), e = Math.sin(k * Math.PI), v = w === me ? foe : me; dist *= 1 - .38 * e; yaw += Math.sin(k * Math.PI * 1.5) * .7; tx = lerp(tx, R.parts ? R.parts.reduce((a, q) => a + q.a[0], 0) / R.parts.length : v.x, e * .85); ty = 90; h = lerp(70, 40, e); }
  if (!R.cam) R.cam = { dist, yaw, tx, ty, h };
  const c = R.cam, k = Math.min(1, rdt * (w ? 8 : 4.5)); c.dist += (dist - c.dist) * k; c.yaw += (yaw - c.yaw) * k; c.tx += (tx - c.tx) * k; c.ty += (ty - c.ty) * k; c.h += (h - c.h) * k;
  const sx = rnd(-E.shake, E.shake) * 1.2, sy = rnd(-E.shake, E.shake) * 1.2;
  makeCam([c.tx + Math.sin(c.yaw) * c.dist, c.ty + c.h, Math.cos(c.yaw) * c.dist], [c.tx, c.ty, 0], sx, sy);
}
function makeCam(pos, target, sx = 0, sy = 0) { const fwd = norm(sub(target, pos)), right = norm(cross(fwd, [0, 1, 0])); cam = { pos, fwd, right, up: cross(right, fwd), sx, sy }; }
const view = p => { const x = p[0] - cam.pos[0], y = p[1] - cam.pos[1], z = p[2] - cam.pos[2]; return [x * cam.right[0] + y * cam.right[1] + z * cam.right[2], x * cam.up[0] + y * cam.up[1] + z * cam.up[2], x * cam.fwd[0] + y * cam.fwd[1] + z * cam.fwd[2]]; };
const scr = v => { const k = VIEW.f / v[2]; return [VIEW.cx + v[0] * k + cam.sx, VIEW.cy - v[1] * k + cam.sy, v[2], k]; };
const proj = p => { const v = view(p); return v[2] < NEAR ? null : scr(v); };
function clipNear(vs) { const o = []; for (let i = 0; i < vs.length; i++) { const a = vs[i], b = vs[(i + 1) % vs.length], ai = a[2] >= NEAR, bi = b[2] >= NEAR; if (ai) o.push(a); if (ai !== bi) { const k = (NEAR - a[2]) / (b[2] - a[2]); o.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, NEAR]); } } return o; }
function worldPoly(pts, fill) { const c = clipNear(pts.map(view)); if (c.length < 3) return; g.fillStyle = fill; g.beginPath(); c.forEach((p, i) => { const s = scr(p); i ? g.lineTo(s[0], s[1]) : g.moveTo(s[0], s[1]); }); g.closePath(); g.fill(); }
function worldLine(a, b, col, w) { let p = view(a), q = view(b); if (p[2] < NEAR && q[2] < NEAR) return; if (p[2] < NEAR) { const k = (NEAR - p[2]) / (q[2] - p[2]); p = [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, NEAR]; } else if (q[2] < NEAR) { const k = (NEAR - q[2]) / (p[2] - q[2]); q = [q[0] + (p[0] - q[0]) * k, q[1] + (p[1] - q[1]) * k, NEAR]; } const s = scr(p), e = scr(q); g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(s[0], s[1]); g.lineTo(e[0], e[1]); g.stroke(); }
function horizonY() { const fh = norm([cam.fwd[0], 0, cam.fwd[2]]), p = view([cam.pos[0] + fh[0] * 9000, 0, cam.pos[2] + fh[2] * 9000]); return VIEW.cy - p[1] / p[2] * VIEW.f + cam.sy; }
function drawSky(A) { const hy = clamp(horizonY(), 40, H + 40), n = A.sky.length, hh = Math.max(hy, 1) / n; g.fillStyle = A.floor.far || A.floor.col; g.fillRect(0, 0, VIEW.w, H); for (let i = 0; i < n; i++) { g.fillStyle = A.sky[i]; g.fillRect(0, i * hh, VIEW.w, hh + 1.5); } }
/* ---------------------------------------------------------------- effects: sparks, blood, decals */
const spark = (x, yScreen, n, col, spd = 220, life = .45) => { if (!R) return; for (let i = 0; i < Math.min(n, 40); i++) { const a = rnd(0, 6.283), s = spd * rnd(.3, 1); R.p.push({ x, y: Math.max(2, GY - yScreen), z: rnd(-14, 14), vx: Math.cos(a) * s, vy: Math.abs(Math.sin(a)) * s * .9 + 40, vz: rnd(-60, 60), l: life * rnd(.6, 1.2), m: life, col, s: rnd(2, 4.5), blood: false }); } if (R.p.length > 420) R.p.splice(0, R.p.length - 420); };
function bleed(x, y, z, n, dirx, power = 260) { if (!R || !R.gore) return; for (let i = 0; i < n; i++) R.p.push({ x, y, z, vx: dirx * power * rnd(.2, 1) + rnd(-80, 80), vy: rnd(60, power * 1.1), vz: rnd(-120, 120), l: rnd(.7, 1.6), m: 1.4, col: Math.random() < .3 ? "#8f1418" : "#c4191f", s: rnd(2, 4.5), blood: true }); if (R.p.length > 420) R.p.splice(0, R.p.length - 420); }
function stepFx(dt) {
  for (const p of R.p) { p.l -= dt; p.vy -= (p.blood ? 1100 : 700) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (p.y <= 0) { p.y = 0; if (p.blood && p.l > 0) { R.decals.push({ x: p.x, z: p.z, r: p.s * rnd(1.4, 3), col: Math.random() < .5 ? "#7a0f12" : "#9b1519" }); if (R.decals.length > 120) R.decals.shift(); p.l = 0; } else { p.vy *= -.3; p.vx *= .7; } } }
  R.p = R.p.filter(p => p.l > 0);
}
function drawFloor(A, E) {
  const fl = A.floor, X0 = fl.x0 ?? -3000, X1 = fl.x1 ?? 3800, Z0 = fl.z0 ?? -3000, Z1 = fl.z1 ?? 600;
  if (A.under) worldPoly([[-4000, A.under.y, -4000], [5000, A.under.y, -4000], [5000, A.under.y, 800], [-4000, A.under.y, 800]], A.under.col(E));
  worldPoly([[X0, 0, Z0], [X1, 0, Z0], [X1, 0, Z1], [X0, 0, Z1]], fl.col);
  if (fl.grid) { const gx = fl.grid[0], gz = fl.grid[1], gc = fl.grid[2]; for (let x = Math.ceil(Math.max(X0, -500) / gx) * gx; x <= Math.min(X1, 1300); x += gx) worldLine([x, 0, Math.max(Z0, -330)], [x, 0, Math.min(Z1, 320)], gc, 1.4); for (let z = Math.ceil(Math.max(Z0, -320) / gz) * gz; z <= Math.min(Z1, 320); z += gz) worldLine([Math.max(X0, -500), 0, z], [Math.min(X1, 1300), 0, z], gc, 1.4); }
  g.fillStyle = "#000"; const m = new Map();
  for (const d of R.decals) { const p = proj([d.x, 0, d.z]); if (!p) continue; let a = m.get(d.col); if (!a) { a = []; m.set(d.col, a); } a.push(p, d.r); }
  for (const [col, a] of m) { g.fillStyle = col; g.beginPath(); for (let i = 0; i < a.length; i += 2) { const p = a[i], r = a[i + 1]; g.moveTo(p[0] + r * p[3], p[1]); g.ellipse(p[0], p[1], r * p[3], r * p[3] * .32, 0, 0, 7); } g.fill(); }
}
const shadow = (x, y, z, r) => { const p = proj([x, 0, z]); if (!p) return; g.fillStyle = "rgba(0,0,0," + clamp(.34 - y / 500, .1, .34) + ")"; g.beginPath(); g.ellipse(p[0], p[1], r * p[3], r * p[3] * .3, 0, 0, 7); g.fill(); };

/* ---------------------------------------------------------------- one fighter: the 2D keyframe pose drives a 3D skeleton */
function rig(f, isMe, t, E) {
  const c = CH[f.ch], act = f.actOv3 || viewAct(f, isMe, E), el = t - f.at, Q = pose(f, act, el, t), s = SC * c.sc, th = -Q.rot, cs = Math.cos(th), sn = Math.sin(th);
  const zo = f.sideAt !== undefined && t - f.sideAt < 400 ? 70 * Math.sin(clamp((t - f.sideAt) / 400, 0, 1) * Math.PI) : 0;
  const P = (lx, ly, lz = 0) => { const ux = lx, uy = -ly * Q.sq, x = ux * cs - uy * sn, y = ux * sn + uy * cs; return [f.x + (f.jit3 || 0) + f.face * s * x, f.y + (Q.dy + y / s) * s - (f.sink || 0) * 190, lz * s + zo]; };
  const leg = (h, foot, z) => { const [ex, ey, fx, fy] = ik(h[0], h[1], foot[0], foot[1], 24, 22, 1); return [P(h[0], h[1], z), P(ex, ey, z), P(fx, fy, z)]; };
  const arm = (a, hand, z) => { const [ex, ey, fx, fy] = ik(a[0], a[1] + 5, hand[0], hand[1], 17, 17, -1); return [P(a[0], a[1] + 5, z), P(ex, ey, z), P(fx, fy, z)]; };
  const hL = Q.hip, sL = Q.sh;
  return { lf: leg([hL[0] + 5, hL[1]], Q.ff, 9), lb: leg([hL[0] - 5, hL[1]], Q.bf, -9), af: arm(sL, Q.fh, 15), ab: arm(sL, Q.bh, -15), hip: P(hL[0], hL[1]), sh: P(sL[0], sL[1]), head: P(Q.head[0], Q.head[1]), s, Q };
}
const ribbon = (arr, w, col) => { for (let i = 1; i < arr.length; i++) { const a = arr[i - 1].p, b = arr[i].p, m = mix(a, b, .5), n = norm(sub(cam.pos, m)), z = mul(cam.right, w * (1 - i / arr.length * .45)); slab(add(a, z), sub(a, z), sub(b, z), add(b, z), col, n); } };
function cloth(f, j, c, s, dt) {
  const key = f.slot + f.ch; R.cloth[key] = R.cloth[key] || {};
  const spec = c.scarf ? [8, 9, rgb("#1f5a4a"), 3.4] : c.tail ? [6, 8, rgb("#5b2a86"), 3.6] : c.cape ? (c.look === "shade" ? [9, 13, rgb("#3d3850"), 7.5] : [7, 12, rgb("#2f5f8f"), 7]) : [5, 7, rgb("#d62828"), 2.2];
  const arr = R.cloth[key].a || (R.cloth[key].a = []), n = spec[0], len = spec[1] * s, a0 = c.cape ? add(j.sh, [0, -5 * s, -4 * s]) : add(j.head, [-f.face * 7 * s, -1 * s, 0]);
  if (arr.length !== n) { arr.length = 0; for (let i = 0; i < n; i++) arr.push({ p: add(a0, [-f.face * i * len, 0, 0]), o: add(a0, [-f.face * i * len, 0, 0]) }); }
  arr[0].p = a0; arr[0].o = a0; const k = Math.min(dt, .04);
  for (let i = 1; i < n; i++) { const q = arr[i], v = mul(sub(q.p, q.o), .9); q.o = q.p; q.p = add(add(q.p, v), [-f.face * 380 * k * k - f.vx * k * k * 4, -520 * k * k, 0]); const d = sub(q.p, arr[i - 1].p), l = Math.hypot(d[0], d[1], d[2]) || 1; q.p = add(arr[i - 1].p, mul(d, len / l)); if (q.p[1] < 2) q.p[1] = 2; }
  ribbon(arr, spec[3] * s, spec[2]);
}
function body(f, j, t, dt) {
  const c = CH[f.ch], s = j.s, L = c.look, fz = f.face, robe = L === "robe", bare = L === "bare" || L === "brute", masked = L === "ninja" || L === "suit" || L === "shade";
  const skin = rgb(c.skin), top = rgb(bare ? c.skin : c.c1), pants = rgb(c.pants), boot = rgb(c.boot), acc = rgb(c.c2), pale = [238, 234, 222], dark = [26, 22, 32];
  const bulk = { bare: 1.1, brute: 1.3, armor: 1.1, robe: 1, ninja: .9, suit: .88, shade: .94 }[L] || 1;
  const tr = c.tw * s * .55 * bulk, lw = c.lw * s * .5, aw = c.aw * s * .5 * (robe ? 1.1 : 1), hip = j.hip, sh = j.sh, hp = j.head, hr = 10.5 * s;
  const sp = k => mix(hip, sh, k), Y = (v, dy) => add(v, [0, dy, 0]), at = (a, b, k) => mix(a, b, k);
  /* legs: thigh, shin, boot cuff, heel and toe box */
  for (const l of [j.lb, j.lf]) {
    capsule(l[0], l[1], lw * 1.25, lw * .95, pants, 8); capsule(l[1], l[2], lw * .95, lw * .62, pants, 8);
    const up = norm(sub(l[1], l[2])); capsule(l[2], add(l[2], mul(up, 12 * s)), lw * .82, lw * .84, robe ? pale : boot, 8);
    blob(add(l[2], [fz * 4.5 * s, -2.5 * s, 0]), 9 * s, 4.6 * s, 4.9 * s, boot, 4, 8); blob(add(l[2], [fz * 11.5 * s, -3.4 * s, 0]), 5.6 * s, 3.6 * s, 4.6 * s, boot, 4, 8);
    if (L === "armor") capsule(at(l[2], l[1], .18), at(l[2], l[1], .66), lw * 1.08, lw * 1.0, acc, 8);
    if (L === "brute") capsule(at(l[1], l[0], .0), at(l[1], l[0], .3), lw * 1.2, lw * 1.2, rgb("#2a1a10"), 8);
  }
  /* torso: pelvis and a ribcage that widens to the shoulders, shoulder caps, belt, neck */
  if (robe) {   // Raijin's long coat skirt in one flared loft, with a pale hem
    loft([[...sp(.28), tr * .95, tr * 1.1], [...Y(hip, -6 * s), tr * 1.18, tr * 1.3], [...Y(hip, -22 * s), 17 * s, 21 * s], [...Y(hip, -37 * s), 21 * s, 26 * s]], top, 12, true);
    loft([[...Y(hip, -34 * s), 21.4 * s, 26.4 * s], [...Y(hip, -39 * s), 21.8 * s, 26.8 * s]], pale, 12, true, -.5);
  } else loft([[...Y(hip, -9 * s), tr * .8, tr * 1.14], [...sp(0), tr * .86, tr * 1.22], [...sp(.3), tr * .78, tr * 1.02]], pants, 10, true);
  loft([[...sp(.26), tr * .8, tr * 1.04], [...sp(.62), tr * .98, tr * 1.3], [...sp(.95), tr * .88, c.tw * s * .6 * bulk], [...Y(sh, 5 * s), tr * .45, tr * .62]], top, 10, true);
  for (const z of [-1, 1]) sphere(add(sh, [0, -1 * s, z * c.tw * s * .56 * bulk]), aw * 1.3, top, 3, 8);
  loft([[...Y(sp(.03), -2 * s), tr * .9, tr * 1.2], [...Y(sp(.03), 3.5 * s), tr * .92, tr * 1.22]], acc, 10, true, -.4);
  capsule(Y(sh, 2 * s), Y(hp, -8 * s), 4.8 * s, 4.2 * s, skin, 8);
  /* arms and hands */
  const sleeve = bare ? skin : top, wsl = robe ? 1.32 : 1;
  const doArm = a => {
    capsule(a[0], a[1], aw * 1.2 * wsl, aw * .98 * wsl, sleeve, 8); capsule(a[1], a[2], aw * .98 * wsl, aw * .72 * wsl * (robe ? 1.15 : 1), sleeve, 8);
    if (robe) capsule(at(a[1], a[2], .8), a[2], aw * 1.0, aw * .9, pale, 8);
    if (L === "armor") capsule(at(a[1], a[2], .28), at(a[1], a[2], .84), aw * 1.06, aw * .96, acc, 8);
    if (L === "shade") capsule(at(a[1], a[2], .3), at(a[1], a[2], .88), aw * 1.06, aw * .94, dark, 8);
    if (L === "bare") capsule(at(a[1], a[2], .55), at(a[1], a[2], .93), aw * .94, aw * .9, acc, 8);
    if (L === "brute") capsule(at(a[1], a[2], .12), at(a[1], a[2], .86), aw * 1.12, aw * 1.04, acc, 8);
    const hc = robe || L === "bare" ? skin : L === "armor" || L === "brute" ? acc : boot;
    blob(a[2], aw * .98, aw * .86, aw * .82, hc, 3, 7); capsule(add(a[2], [fz * aw * .4, aw * .5, 0]), add(a[2], [fz * aw * 1.1, aw * .95, 0]), aw * .36, aw * .28, hc, 5);
    if (c.blades) { const d = norm(sub(a[2], a[1])); capsule(a[2], add(a[2], add(mul(d, 26 * s), [0, 3, 0])), 1.6 * s, .5 * s, [226, 229, 240], 4); }
  };
  doArm(j.ab); doArm(j.af);
  /* head: cranium, jaw, nose, eyes, brow, ears */
  const face = L === "ninja" || L === "suit" ? rgb(c.c1) : skin, eyeCol = robe ? [210, 236, 255] : masked ? acc : [255, 255, 255];
  blob(hp, hr * .94, hr * 1.1, hr * .9, face, 6, 10); blob(add(hp, [fz * 1.8 * s, -5.2 * s, 0]), hr * .68, hr * .58, hr * .72, face, 4, 8);
  cone(add(hp, [fz * hr * .9, -.6 * s, 0]), add(hp, [fz * (hr + 3.4 * s), -2.6 * s, 0]), 1.9 * s, face, 4);
  for (const z of [-1, 1]) { sphere(add(hp, [fz * hr * .86, 1.9 * s, z * 3.6 * s]), 1.8 * s, eyeCol, 2, 5, -2); blob(add(hp, [0, -.6 * s, z * hr * .95]), 1.6 * s, 2.6 * s, 1.2 * s, face, 2, 5); }
  capsule(add(hp, [fz * hr * .86, 4.8 * s, -5.2 * s]), add(hp, [fz * hr * .86, 4.8 * s, 5.2 * s]), (robe ? 1.3 : .9) * s, (robe ? 1.3 : .9) * s, robe ? pale : mix([20, 16, 24], rgb(c.hair), .6), 5, -2);
  if (masked) blob(add(hp, [fz * 1.4 * s, -5 * s, 0]), hr * .8, hr * .62, hr * .78, L === "shade" ? dark : rgb("#0c1512"), 4, 9, -1);
  /* costumes */
  if (robe) {   // Raijin: V collar, lightning emblem, sash knot, tiered straw hat, strap, beard
    const m = sp(.6); slab(add(sp(.96), [fz * tr * .95, 0, -tr * .55]), add(sp(.96), [fz * tr * .95, 0, tr * .55]), add(sp(.42), [fz * tr * .96, 0, 0]), add(sp(.42), [fz * tr * .96, 0, 0]), pale, [fz, 0, 0], -1);
    unlit = true; const x = fz * tr * 1.02, pt = [[8, -4.5], [1.5, 2], [4.5, 2], [-3, 9.5]]; for (let i = 0; i < 3; i++) { const a = add(m, [x, pt[i][0] * s, pt[i][1] * s]), b = add(m, [x, pt[i + 1][0] * s, pt[i + 1][1] * s]); slab(add(a, [0, 0, -1.5 * s]), add(a, [0, 0, 1.5 * s]), add(b, [0, 0, 1.5 * s]), add(b, [0, 0, -1.5 * s]), [255, 226, 110], [fz, 0, 0], -2); } unlit = false;
    const knot = add(hip, [-fz * tr * 1.0, 8 * s, 0]); sphere(knot, 4.4 * s, acc, 3, 6); for (const z of [-1, 1]) capsule(knot, add(knot, [-fz * 3 * s, -17 * s, z * 4 * s]), 1.9 * s, 1.1 * s, acc, 5);
    const bs = add(hp, [0, 3 * s, 0]), straw = [201, 164, 92];
    loft([[...bs, 29.5 * s, 29.5 * s], [...Y(bs, 7 * s), 21 * s, 21 * s], [...Y(bs, 15 * s), 11.5 * s, 11.5 * s], [...Y(bs, 26 * s), .6 * s, .6 * s]], straw, 12, true);
    loft([[...Y(bs, -.5 * s), 29.8 * s, 29.8 * s], [...Y(bs, 1.4 * s), 29.8 * s, 29.8 * s]], [170, 134, 70], 12, true, -1);
    for (const [hh, rr] of [[7, 21], [15, 11.5]]) loft([[...Y(bs, hh * s - .6), rr * s + 1.4 * s, rr * s + 1.4 * s], [...Y(bs, hh * s + 1.4 * s), rr * s + 1.4 * s, rr * s + 1.4 * s]], [180, 143, 78], 12, true, -1);
    loft([[...Y(hp, 4 * s), hr * 1.04, hr * 1.04], [...Y(hp, 8 * s), hr * 1.04, hr * 1.04]], top, 10, true, -1);
    for (const z of [-1, 1]) capsule(add(hp, [0, 3.2 * s, z * 26 * s]), add(hp, [fz * 2 * s, -6 * s, z * 8 * s]), .8 * s, .8 * s, [60, 48, 32], 4, -1);
    for (const z of [-1, 1]) cone(add(hp, [fz * hr * .9, -4.6 * s, z * 1.5 * s]), add(hp, [fz * hr * .5, -8.5 * s, z * 11 * s]), 1.6 * s, pale, 4);
    cone(add(hp, [fz * 3.5 * s, -hr * .8, 0]), add(hp, [fz * 4 * s, -hr - 15 * s, 0]), 5.6 * s, pale, 6); sphere(add(hp, [-fz * hr * .8, -1 * s, 0]), 4.2 * s, pale, 2, 5);
  } else if (L === "bare") {   // Ember
    for (const z of [-1, 1]) blob(add(sp(.7), [fz * tr * .98, 0, z * 5.8 * s]), 4.4 * s, 5 * s, 5.6 * s, [186, 121, 86], 3, 7);
    for (let i = 0; i < 3; i++) for (const z of [-1, 1]) blob(add(sp(.46 - i * .13), [fz * tr * .98, 0, z * 3.3 * s]), 2.6 * s, 2.6 * s, 3 * s, [183, 118, 84], 2, 6);
    loft([[...Y(sp(.05), -2 * s), tr * 1.0, tr * 1.24], [...Y(sp(.05), 4 * s), tr * 1.02, tr * 1.26]], pants, 10, true, -1);
    loft([[...Y(hp, 2 * s), hr * 1.0, hr * 1.0], [...Y(hp, 6 * s), hr * 1.0, hr * 1.0]], rgb("#d62828"), 10, true, -1);
    for (let i = -1; i <= 1; i++) cone(add(hp, [i * 4 * s, 8 * s, 0]), add(hp, [i * 5 * s - fz * 3, 19 * s, i * 2 * s]), 3.6 * s, rgb(c.hair), 4); sphere(add(hp, [-fz * 3 * s, 14 * s, 0]), 4 * s, rgb(c.hair), 3, 6);
  } else if (L === "armor") {   // Frost
    loft([[...sp(.3), tr * 1.0, tr * 1.1], [...sp(.62), tr * 1.14, tr * 1.38], [...sp(.95), tr * 1.0, c.tw * s * .64], [...Y(sh, 3 * s), tr * .6, tr * .8]], acc, 10, true, -1);
    for (const z of [-1, 1]) { sphere(add(sh, [0, 1 * s, z * c.tw * s * .58 * bulk]), 9 * s, acc, 4, 8, -1); cone(add(sh, [0, 6 * s, z * c.tw * s * .62]), add(sh, [-fz * 2 * s, 17 * s, z * c.tw * s * .88]), 3 * s, acc, 5); }
    loft([[...Y(hp, 1 * s), hr * 1.08, hr * 1.1], [...Y(hp, 6.5 * s), hr * .98, hr * 1.0]], acc, 10, true, -1); blob(add(hp, [0, 3.5 * s, 0]), hr * 1.02, hr * .7, hr * 1.02, acc, 3, 10, -1);
    capsule(add(hp, [fz * hr * .9, -.5 * s, -5 * s]), add(hp, [fz * hr * .9, -.5 * s, 5 * s]), 1.9 * s, 1.9 * s, [20, 30, 50], 5, -2);
    for (const z of [-1, 1]) cone(add(hp, [0, 5 * s, z * 8 * s]), add(hp, [-fz * 3 * s, 24 * s, z * 15 * s]), 3.8 * s, acc, 5);
  } else if (L === "ninja" || L === "suit") {   // Jade, Viper
    blob(add(hp, [-fz * 1.2 * s, 1.6 * s, 0]), hr * 1.1, hr * 1.14, hr * 1.06, rgb(c.c1), 5, 9, -1); cone(add(hp, [-fz * hr * .7, 2 * s, 0]), add(hp, [-fz * (hr + 12 * s), -3 * s, 0]), 4.8 * s, rgb(c.c1), 6);
    for (const z of [-1, 1]) sphere(add(sh, [0, 0, z * c.tw * s * .54]), 6.8 * s, boot, 3, 7);
    capsule(add(sp(.95), [fz * tr * .9, 0, -6 * s]), add(sp(.05), [fz * tr * .98, 0, 6 * s]), 1.0 * s, 1.0 * s, acc, 5, -1); capsule(add(sp(.95), [fz * tr * .9, 0, 6 * s]), add(sp(.05), [fz * tr * .98, 0, -6 * s]), 1.0 * s, 1.0 * s, acc, 5, -1);
  } else if (L === "brute") {   // Titan
    for (const z of [-1, 1]) { sphere(add(sh, [0, 2 * s, z * c.tw * s * .58]), 10.5 * s, acc, 4, 8, -1); cone(add(sh, [0, 8 * s, z * c.tw * s * .6]), add(sh, [0, 15 * s, z * c.tw * s * .6]), 2.6 * s, acc, 5); }
    capsule(add(sp(.95), [fz * tr * .92, 0, -9 * s]), add(sp(.05), [fz * tr * 1.0, 0, 9 * s]), 2.3 * s, 2.3 * s, rgb("#2a1a10"), 5, -1); capsule(add(sp(.95), [fz * tr * .92, 0, 9 * s]), add(sp(.05), [fz * tr * 1.0, 0, -9 * s]), 2.3 * s, 2.3 * s, rgb("#2a1a10"), 5, -1);
    loft([[...Y(sp(.04), -3 * s), tr * 1.06, tr * 1.3], [...Y(sp(.04), 5 * s), tr * 1.08, tr * 1.32]], pants, 10, true, -1); sphere(add(hip, [fz * tr * 1.1, 8 * s, 0]), 3.6 * s, acc, 3, 6);
    cone(add(hp, [fz * 3 * s, -hr * .8, 0]), add(hp, [fz * 4 * s, -hr - 11 * s, 0]), 6.6 * s, rgb("#2a1a10"), 6); loft([[...Y(hp, 4 * s), hr * 1.0, hr * 1.0], [...Y(hp, 6.4 * s), hr * 1.0, hr * 1.0]], rgb("#7a5230"), 10, true, -1);
  } else if (L === "shade") {   // Shade: hood and peak, uneven pauldrons, harness, tassels
    blob(add(hp, [-fz * 1.4 * s, 1.6 * s, 0]), hr * 1.14, hr * 1.18, hr * 1.08, rgb(c.c1), 5, 9, -1); cone(add(hp, [-fz * hr * .6, 2 * s, 0]), add(hp, [-fz * (hr + 15 * s), -5 * s, 0]), 5.6 * s, rgb(c.c1), 6);
    loft([[...Y(hp, 4.4 * s), hr * 1.1, hr * 1.1], [...Y(hp, 6.4 * s), hr * 1.1, hr * 1.1]], acc, 10, true, -1);
    const big = add(sh, [0, 1 * s, -c.tw * s * .6]), small = add(sh, [0, 0, c.tw * s * .56]); sphere(big, 10.5 * s, boot, 4, 8, -1); for (let i = 0; i < 3; i++) cone(add(big, [-fz * (2 + i * 3) * s, 6 * s, -i * 2 * s]), add(big, [-fz * (6 + i * 4) * s, 18 * s - i * 3 * s, -i * 4.5 * s]), 2.9 * s, boot, 4); sphere(small, 7.4 * s, boot, 3, 7, -1);
    capsule(add(sp(.95), [fz * tr * .9, 0, -6 * s]), add(sp(.05), [fz * tr * 1.0, 0, 6 * s]), 1.2 * s, 1.2 * s, acc, 5, -1); capsule(add(sp(.95), [fz * tr * .9, 0, 6 * s]), add(sp(.05), [fz * tr * 1.0, 0, -6 * s]), 1.2 * s, 1.2 * s, acc, 5, -1);
    for (const z of [-7, 0, 7]) capsule(add(hip, [fz * tr * 1.1, 9 * s, z * s]), add(hip, [fz * (tr * 1.1 + s), -9 * s - Math.abs(z) * .5 * s, z * s]), 1.4 * s, .8 * s, z ? dark : acc, 4);
    if (Math.random() < .1) spark(f.x - fz * 8, GY - (f.y + 100 * c.sc), 1, "#8a8a9a", 26, 1);
  }
  if (c.scarf || c.tail || c.tails || c.cape) cloth(f, j, c, s, dt);
}

/* ---------------------------------------------------------------- six real 3D arenas */
const sr = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };       // stable pseudo-random, so scenery never jumps around
const cyl = (x, y, z, h, r0, r1, col, sides = 8, bias = 0) => loft([[x, y, z, r0, r0], [x, y + h, z, r1, r1]], col, sides, true, bias);
const bx = (x, y, z, sx, sy, sz, col, bias = 0) => box([x, y + sy / 2, z], sx, sy, sz, col, bias);
const pyr = (x, y, z, r, h, col, sides = 4) => cone([x, y, z], [x, y + h, z], r, col, sides);
const glowy = (fn) => { unlit = true; fn(); unlit = false; };
const mountains = (cols, zs, n, hmin, hmax, snow) => { for (let i = 0; i < n; i++) { const z = zs[0] + sr(i + 3) * (zs[1] - zs[0]), x = -700 + i * (2200 / n) + sr(i) * 160, h = hmin + sr(i + 9) * (hmax - hmin), r = h * (.85 + sr(i + 5) * .5); pyr(x, -2, z, r, h, cols[i % cols.length], 6); if (snow) pyr(x, h * .68, z, r * .34, h * .32, snow, 6); } };
const ARENA = {
  temple: { sky: ["#3d86d6", "#5b9ddd", "#7fb5e6", "#9fd0f0", "#bfe0f5"], floor: { col: "#bfae8c", far: "#d9eefa", grid: [100, 75, "rgba(80,60,40,.3)"] },
    build(t) {
      mountains([[108, 140, 176], [138, 166, 196]], [-1700, -1100], 9, 350, 720, [236, 242, 248]);
      bx(400, 0, -335, 1900, 62, 36, [125, 125, 128]); for (let x = -480; x < 1300; x += 60) bx(x, 62, -335, 14, 14, 36, [150, 150, 154], -1);
      for (let i = 0; i < 17; i++) { const x = -420 + i * 110, b = Math.sin(t / 260 + i) * 2; blob([x, 76 + b, -300], 10, 14, 10, i % 2 ? [43, 43, 46] : [200, 116, 42], 3, 8); sphere([x, 98 + b, -300], 6.5, [224, 176, 140], 3, 7); bx(x, 102 + b, -300, 11, 3, 11, [17, 17, 17]); }
      bx(400, 0, -520, 560, 34, 250, [136, 136, 140]); bx(400, 34, -520, 380, 126, 170, [138, 26, 26]); bx(400, 160, -520, 480, 16, 240, [20, 16, 15]); pyr(400, 176, -520, 280, 84, [20, 16, 15], 4); bx(400, 156, -430, 470, 6, 10, [217, 164, 65]);
      for (const x of [260, 330, 470, 540]) cyl(x, 34, -430, 126, 12, 12, [179, 32, 42], 10); bx(400, 34, -433, 100, 106, 8, [26, 12, 12]); bx(400, 34, -470, 36, 30, 36, [217, 164, 65]); bx(400, 64, -476, 26, 36, 22, [58, 42, 82]); sphere([400, 108, -476], 8, [232, 201, 160], 3, 7); bx(400, 112, -476, 18, 6, 18, [17, 17, 17]);
      for (const sx of [110, 690]) { bx(sx, 0, -230, 70, 52, 70, [140, 140, 140]); bx(sx, 52, -230, 84, 10, 84, [168, 168, 168]); const g0 = [217, 164, 65]; capsule([sx - 18, 62, -230], [sx - 26, 110, -230], 7, 7, g0, 6); capsule([sx - 26, 110, -230], [sx + 4, 140, -230], 7, 6, g0, 6); capsule([sx + 4, 140, -230], [sx + 20, 172, -230], 6, 5, g0, 6); cone([sx + 20, 182, -230], [sx + 50, 170, -230], 8, g0, 5); }
      glowy(() => { for (const x of [170, 630]) { sphere([x, 150 + Math.sin(t / 300 + x) * 3, -300], 8, [255, 179, 71], 3, 7); } });
    } },
  lava: { sky: ["#1a0710", "#2a0c18", "#3a0d18", "#5a1420", "#7a1c24"], floor: { col: "#4a3030", far: "#c8341e", x0: -3000, x1: 3800, z0: -125, z1: 125, grid: [100, 62, "rgba(0,0,0,.35)"] }, under: { y: -95, col: () => "#c8341e" },
    build(t) {
      glowy(() => sphere([700, 520, -2000], 150, [232, 85, 58], 5, 10));
      mountains([[42, 12, 24], [58, 18, 32]], [-1900, -900], 9, 400, 800); glowy(() => { for (let i = 0; i < 9; i++) { const x = -700 + i * 244 + sr(i) * 160, h = 400 + sr(i + 9) * 400, z = -1900 + sr(i + 3) * 1000; if (i % 2) pyr(x, h * .86, z, h * .1, h * .14, [255, 138, 58], 6); } });
      bx(400, -10, -135, 3200, 26, 20, [70, 48, 48]); bx(400, -10, 135, 3200, 26, 20, [70, 48, 48]);
      for (let x = -600; x < 1500; x += 130) { for (const z of [-135, 135]) { bx(x, 16, z, 16, 26, 16, [96, 70, 70]); } cyl(x + 40, -95, 0, 95, 18, 22, [56, 38, 38], 8); }
      glowy(() => { for (let x = -500; x < 1400; x += 260) for (const z of [-135, 135]) cone([x, 44, z], [x + Math.sin(t / 90 + x) * 3, 70 + Math.sin(t / 70 + x) * 6, z], 8, [255, 140, 40], 5); });
      for (let i = 0; i < 6; i++) { const x = -300 + i * 300 + sr(i) * 80; pyr(x, -95, -300 - sr(i + 2) * 200, 60, 160 + sr(i + 4) * 120, [58, 38, 40], 5); }
    },
    ambient(t, dt) { if (Math.random() < .35) R.p.push({ x: rnd(-300, 1100), y: -90, z: rnd(-600, 300), vx: 0, vy: rnd(60, 160), vz: 0, l: rnd(1, 2.2), m: 2, col: "#ff8a3a", s: rnd(2, 4), blood: false, g: -20, free: true }); } },
  peak: { sky: ["#10203d", "#1d3560", "#33558a", "#5c88b8", "#9db9d6"], floor: { col: "#e6eef7", far: "#dfe9f5", grid: [100, 75, "rgba(120,150,190,.35)"] },
    build(t) {
      glowy(() => sphere([-500, 560, -2200], 70, [241, 246, 255], 4, 8));
      mountains([[223, 233, 245], [190, 205, 225], [208, 220, 236]], [-1900, -800], 11, 420, 900, [255, 255, 255]);
      for (let i = 0; i < 14; i++) { const x = -420 + i * 135 + sr(i) * 60, z = -280 - sr(i + 3) * 380, h = 50 + sr(i + 7) * 150; pyr(x, 0, z, 18 + sr(i) * 14, h, [176, 214, 240], 5); }
      for (let i = 0; i < 6; i++) { const x = -300 + i * 290, z = -600 - sr(i) * 300; sphere([x, 25, z], 55 + sr(i) * 40, [236, 244, 252], 3, 8); }
    },
    ambient(t, dt) { for (let k = 0; k < 2; k++) R.p.push({ x: rnd(-300, 1100), y: 380, z: rnd(-700, 280), vx: rnd(-20, 5), vy: rnd(-130, -80), vz: 0, l: rnd(3, 5), m: 4, col: "#ffffff", s: rnd(2, 3.4), blood: false, g: 0, free: true }); } },
  city: { sky: ["#07061a", "#0c0a2a", "#14103a", "#1f1850", "#2d2266"], floor: { col: "#2c2745", far: "#14103a", grid: [100, 75, "rgba(255,210,63,.18)"] },
    build(t) {
      const cols = [[23, 19, 58], [29, 24, 72], [20, 17, 50]];
      for (let i = 0; i < 18; i++) { const x = -800 + i * 130 + sr(i) * 50, z = -520 - sr(i + 1) * 900, w = 90 + sr(i + 2) * 90, h = 260 + sr(i + 3) * 520; bx(x, 0, z, w, h, w * .8, cols[i % 3]); glowy(() => { for (let k = 0; k < 4; k++) if (sr(i * 7 + k) > .25) bx(x, h * (.18 + k * .2), z + w * .41, w * .8, 6, 2, [242, 201, 76], -1); }); }
      glowy(() => { bx(150, 190, -300, 100, 26, 6, Math.floor(t / 500) % 6 ? [255, 61, 129] : [122, 26, 58]); bx(640, 210, -340, 120, 22, 6, [39, 224, 255]); });
      bx(400, 0, -140, 2400, 46, 30, [60, 52, 96]); bx(400, 46, -140, 2400, 6, 36, [90, 80, 130], -1); cyl(-120, 46, -150, 90, 3, 3, [90, 80, 130], 6); cyl(900, 46, -150, 60, 3, 3, [90, 80, 130], 6);
      bx(-240, 46, -170, 90, 40, 60, [48, 42, 78]); cyl(120, 46, -190, 60, 22, 22, [70, 62, 100], 10); pyr(120, 106, -190, 28, 24, [70, 62, 100], 10);
      glowy(() => { for (let x = -300; x < 1200; x += 200) bx(x, .5, 0, 70, 1, 5, [255, 210, 63], -3); });
    } },
  bamboo: { sky: ["#f2b37a", "#f5c490", "#f8d3a2", "#fbe3b6", "#fdf0d0"], floor: { col: "#8a6a45", far: "#fbe3b6", grid: [100, 75, "rgba(60,40,20,.25)"] },
    build(t) {
      glowy(() => sphere([560, 330, -1800], 120, [255, 243, 209], 4, 9));
      for (let i = 0; i < 46; i++) { const z = -140 - sr(i + 1) * 760, x = -500 + sr(i) * 1700, sw = Math.sin(t / 900 + i) * 6 * (z / -900 + .3), h = 420, r = 6 + sr(i + 4) * 3; cyl(x, 0, z, h * .5, r, r, i % 2 ? [79, 138, 74] : [61, 114, 64], 6); cyl(x + sw * .5, h * .5, z, h * .5, r, r * .8, i % 2 ? [79, 138, 74] : [61, 114, 64], 6); if (i % 3 === 0) cone([x + sw, h * .8, z], [x + sw + 40, h * .8 + 6, z], 8, [47, 106, 56], 4); }
      for (const x of [300, 500]) cyl(x, 0, -280, 190, 11, 11, [179, 32, 42], 10); bx(400, 170, -280, 280, 14, 18, [179, 32, 42]); bx(400, 150, -280, 230, 8, 12, [20, 16, 15]);
      glowy(() => { for (const x of [250, 550]) sphere([x, 120 + Math.sin(t / 400 + x) * 3, -270], 9, [255, 179, 71], 3, 7); });
    } },
  ruins: { sky: ["#e8873a", "#ee9a4c", "#f4b068", "#f8c680", "#fbd58a"], floor: { col: "#d9a85c", far: "#fbd58a", grid: [100, 75, "rgba(120,80,30,.3)"] },
    build(t) {
      glowy(() => sphere([400, 150, -2300], 260, [255, 233, 168], 5, 10));
      for (let i = 0; i < 7; i++) { const x = -800 + i * 340, z = -1500 - sr(i) * 500; blob([x, 0, z], 520, 90 + sr(i + 2) * 90, 200, i % 2 ? [201, 137, 74] : [176, 114, 54], 4, 10); }
      pyr(900, 0, -1300, 260, 330, [201, 160, 96], 4); pyr(-200, 0, -1600, 340, 420, [190, 148, 84], 4);
      for (const [x, h] of [[100, 130], [200, 90], [570, 150], [680, 100], [-80, 110]]) { cyl(x, 0, -300 - sr(x) * 60, h, 17, 17, [217, 178, 122], 8); bx(x, h, -300 - sr(x) * 60, 52, 12, 52, [193, 154, 98]); if (x > 560) pyr(x + 6, h + 12, -300 - sr(x) * 60, 15, 22, [193, 154, 98], 4); }
      cyl(330, 0, -400, 170, 20, 20, [217, 178, 122], 8); cyl(470, 0, -400, 170, 20, 20, [217, 178, 122], 8); bx(400, 170, -400, 220, 22, 46, [201, 160, 100]);
      for (let i = 0; i < 5; i++) blob([-300 + i * 300, 0, -250 - sr(i) * 200], 90, 14 + sr(i) * 10, 40, [233, 192, 121], 3, 8);
    },
    ambient(t, dt) { if (Math.random() < .5) R.p.push({ x: rnd(-300, 1100), y: rnd(10, 60), z: rnd(-500, 280), vx: rnd(70, 140), vy: rnd(-4, 8), vz: 0, l: rnd(2, 4), m: 3, col: "#f3dca4", s: rnd(2, 3.4), blood: false, g: 0, free: true }); } },
};

/* ---------------------------------------------------------------- element forms (every fighter has one, like Shade's shadow dive) */
const FORM = {
  sink: { a: [34, 26, 48], b: [122, 104, 176] }, bolt: { a: [235, 245, 255], b: [158, 216, 255] }, flame: { a: [255, 140, 26], b: [192, 57, 43], c: [255, 210, 63] },
  spirit: { a: [125, 255, 176], b: [40, 120, 90] }, ice: { a: [191, 232, 255], b: [120, 170, 214] }, mist: { a: [199, 125, 255], b: [70, 150, 90] }, stone: { a: [154, 106, 58], b: [110, 100, 92] },
};
const poolCol = { sink: ["#0a0710", "#050309", "rgba(122,104,176,.7)"], bolt: ["#2a2f3a", "#161a22", "rgba(190,230,255,.9)"], flame: ["#7a1a0a", "#3a0d06", "rgba(255,170,60,.9)"], spirit: ["#1d5a45", "#0f3a2d", "rgba(160,255,200,.8)"], ice: ["#a8d4ee", "#7fb4d8", "rgba(235,248,255,.95)"], mist: ["#4a2a66", "#2a1a3c", "rgba(210,150,255,.8)"], stone: ["#6a4a2a", "#3a2a1a", "rgba(200,170,120,.8)"] };
function sinkOf(E, f, t) {
  if (R.swallow && R.swallow.V === f) return R.swallow.k;
  if (f.sh) return clamp((t - f.shAt) / 260, 0, 1);
  const o = t - f.shOut; return o < 260 ? 1 - o / 260 : 0;
}
function pool(x, r, kind, t, wob = 1) {
  const p = proj([x, 0, 0]); if (!p) return; const k = p[3], pc = poolCol[kind] || poolCol.sink, el = (a, col, al) => { g.globalAlpha = al; g.fillStyle = col; g.beginPath(); g.ellipse(p[0], p[1], a * k, a * k * .34, 0, 0, 7); g.fill(); g.globalAlpha = 1; };
  el(r * 1.1, pc[0], .55); el(r, pc[1], .94);
  g.strokeStyle = pc[2]; g.lineWidth = 1.4; g.beginPath();
  for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + t / 800 * wob, l = r * (1.05 + .22 * Math.sin(t / 130 + i * 2)); g.moveTo(p[0] + Math.cos(a) * r * .6 * k, p[1] + Math.sin(a) * r * .6 * k * .34); g.lineTo(p[0] + Math.cos(a) * l * k, p[1] + Math.sin(a) * l * k * .34); }
  g.stroke(); g.beginPath(); g.ellipse(p[0], p[1], r * .92 * k, r * .92 * k * .34, 0, 0, 7); g.stroke();
}
function spike(x, z, h, lean, t, i, w, col, lit = true, n = 4) { let a = [x, 0, z]; for (let k = 1; k <= n; k++) { const u = k / n, b = [x + lean * u * u + Math.sin(t / 160 + i * 1.9 + k) * 4 * u, h * u, z + Math.cos(t / 190 + i) * 3 * u]; if (!lit) unlit = true; capsule(a, b, w * (1 - (k - 1) / n) + .6, w * (1 - u) + .5, col, 5); unlit = false; a = b; } }
/* the body of a fighter in element form */
function formBody(f, t) {
  const c = CH[f.ch], kind = c.form.kind, x = f.x, y = f.y, P = FORM[kind], s = c.sc;
  if (kind === "sink") return;
  if (kind === "bolt") { unlit = true; for (let w = 0; w < 2; w++) { let a = [x, y, rnd(-2, 2)]; const sd = Math.floor(t / 45) + w * 7; for (let i = 1; i <= 7; i++) { const b = [x + Math.sin(sd * 3.1 + i * 2.3) * (14 - w * 5), y + i * 22 * s, Math.cos(sd * 1.7 + i) * 8]; capsule(a, b, 3.6 - w * 1.6, 3.6 - w * 1.6, w ? P.b : P.a, 5); a = b; } } sphere([x, y + 70 * s, 0], 9, P.a, 3, 6); unlit = false; return; }
  if (kind === "flame") { unlit = true; const cs = [P.b, P.a, P.c]; for (let i = 0; i < 6; i++) { const w = 30 - i * 3.4, h = 55 + i * 18 + Math.sin(t / 70 + i) * 10, o = Math.sin(t / 90 + i * 1.7) * 5; cone([x + o, y + 4, i % 2 ? 6 : -6], [x + o * 1.6, y + h, 0], w, cs[i % 3], 6); } unlit = false; return; }
  if (kind === "spirit") { const bob = Math.sin(t / 260) * 8; sphere([x, y + 96 * s + bob, 0], 17, [196, 255, 222], 4, 8); cone([x, y + 90 * s + bob, 0], [x - f.face * 8, y + 4 + bob * .3, 0], 21, P.a, 8); for (let i = 0; i < 4; i++) cone([x - f.face * i * 7, y + 40 + i * 10 + bob, (i - 1.5) * 8], [x - f.face * (28 + i * 8), y + 14 + bob, (i - 1.5) * 12], 6, P.b, 4); glowless(); return; }
  if (kind === "ice") { for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283 + .4, h = 70 + (i % 3) * 32; cone([x + Math.cos(a) * 18, y, Math.sin(a) * 14], [x + Math.cos(a) * 7, y + h, Math.sin(a) * 5], 12 - (i % 2) * 3, i % 2 ? P.a : [220, 244, 255], 5); } blob([x, y + 8, 0], 26, 12, 22, P.b, 3, 8); return; }
  if (kind === "mist") { for (let i = 0; i < 7; i++) { const a = t / 420 + i * 2.1, r0 = 16 + (i % 3) * 5; sphere([x + Math.cos(a) * 20, y + 18 + i * 13 + Math.sin(a * 1.3) * 6, Math.sin(a) * 12], r0, i % 2 ? P.a : P.b, 5, 10); } return; }
  if (kind === "stone") { blob([x, y + 22, 0], 40, 24, 32, P.a, 4, 8); blob([x - f.face * 4, y + 56, 0], 30, 20, 25, P.b, 4, 8); blob([x + f.face * 6, y + 86, 0], 19, 16, 17, P.a, 3, 7); for (let i = 0; i < 4; i++) cone([x + (i - 1.5) * 15, y + 70 + (i % 2) * 8, (i % 2 ? 12 : -12)], [x + (i - 1.5) * 19, y + 106 + (i % 2) * 8, (i % 2 ? 14 : -14)], 6, P.b, 4); return; }
}
function glowless() { }
/* strikes launched from element form, and the passive damage field */
function formStrike(f, E, t) {
  const m = MOVES[f.act]; if (!ATTACKS.includes(f.act) || !m || !m.dur) return; const kind = f.c.form.kind, P = FORM[kind], el = t - f.at, p = clamp(el / (m.dur * .55), 0, 1) * (1 - clamp((el - m.dur * .6) / (m.dur * .4), 0, 1)), z = f.face;
  for (let i = 0; i < 4; i++) { const col = kind === "sink" ? [30, 24, 44] : kind === "flame" ? (i % 2 ? P.a : P.b) : kind === "bolt" ? P.a : P.a, lit = !(kind === "bolt" || kind === "flame"); spike(f.x + z * 14, (i - 1.5) * 8, 26 + 40 * p + (f.act === "kick" ? 0 : i * 5), z * (60 + 120 * p) * (.7 + i * .12), t, i, 8, col, lit); }
}
function formField(A, V, E, t) {
  const tk = A.c.form.tick, kind = A.c.form.kind, P = FORM[kind]; if (!tk || V.sh) return; const dx = Math.abs(A.x - V.x); if (dx >= tk.r || (tk.ground && V.y > 0)) return;
  if (kind === "sink") { pool(V.x, 26, "sink", t, 1); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; spike(V.x + Math.cos(a) * 20, Math.sin(a) * 14, 30 + (i % 3) * 14, -Math.cos(a) * 10, t, i, 5, [30, 24, 44]); } }
  else if (kind === "bolt") { unlit = true; let a = [A.x, A.y + 60, 0]; const sd = Math.floor(t / 50); for (let i = 1; i <= 5; i++) { const k = i / 5, b = [lerp(A.x, V.x, k) + Math.sin(sd + i * 3) * 9, lerp(A.y + 60, V.y + 70, k) + Math.cos(sd * 2 + i) * 9, Math.sin(sd + i) * 6]; capsule(a, b, 2.2, 2.2, P.a, 4); a = b; } unlit = false; }
  else if (kind === "flame") { for (let i = 0; i < 4; i++) { const a = i / 4 * 6.283 + t / 300; spike(V.x + Math.cos(a) * 14, Math.sin(a) * 10, 40 + (i % 2) * 24, 0, t, i, 7, i % 2 ? P.a : P.b, false); } }
  else if (kind === "spirit") { for (let i = 0; i < 4; i++) { const a = i / 4 * 6.283 + t / 380; spike(V.x + Math.cos(a) * 20, Math.sin(a) * 12, 46 + (i % 2) * 20, Math.cos(a) * -12, t, i, 4, P.a); } }
  else if (kind === "ice") { pool(V.x, 40, "ice", t, .3); for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283; cone([V.x + Math.cos(a) * 24, 0, Math.sin(a) * 16], [V.x + Math.cos(a) * 14, 26 + (i % 3) * 14, Math.sin(a) * 9], 7, i % 2 ? P.a : [220, 244, 255], 5); } }
  else if (kind === "mist") { for (let i = 0; i < 5; i++) { const a = t / 300 + i * 1.3; sphere([V.x + Math.cos(a) * 18, 18 + i * 14, Math.sin(a) * 12], 14, i % 2 ? P.a : P.b, 3, 7); } }
  else if (kind === "stone") { pool(V.x, 60, "stone", t, .2); for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283; cone([V.x + Math.cos(a) * 34, 0, Math.sin(a) * 20], [V.x + Math.cos(a) * 26, 30 + (i % 2) * 14, Math.sin(a) * 15], 9, P.a, 4); } }
}
/* ---------------------------------------------------------------- powers: delayed strikes and being bound */
function zoneGround(E, t) {   // the marks on the floor: Thunder Call's target ring, scorch under a pillar
  for (const z of E.zones || []) {
    const p = proj([z.x, 0, 0]); if (!p) continue;
    if (z.kind === "sky" && t < z.t0) { const k = clamp((t - z.tel) / (z.t0 - z.tel), 0, 1), r = (z.p.r + 10) * (1.5 - .5 * k) * p[3]; g.strokeStyle = "rgba(190,230,255,.95)"; g.lineWidth = 2.5; g.beginPath(); g.ellipse(p[0], p[1], r, r * .34, 0, 0, 7); g.stroke(); g.beginPath(); g.ellipse(p[0], p[1], r * .5, r * .17, 0, 0, 7); g.stroke(); }
    else if (t >= z.t0 && t < z.t1 + 600) { g.fillStyle = z.kind === "sky" ? "rgba(20,24,34,.8)" : "rgba(60,20,8,.75)"; const r = (z.p.r + 6) * p[3]; g.beginPath(); g.ellipse(p[0], p[1], r, r * .34, 0, 0, 7); g.fill(); }
  }
  for (const f of [E.me, E.foe]) if (f.rootUntil > t && f.bindKind) pool(f.x, 40, f.bindKind, t, .5);
}
function zoneMeshes(E, t) {
  for (const z of E.zones || []) {
    if (z.kind === "sky" && t >= z.t0 && t < z.t1 + 220) { const f = 1 - clamp((t - z.t1) / 220, 0, 1); unlit = true; let a = [z.x + rnd(-6, 6), 430, 0]; for (let i = 1; i <= 8; i++) { const b = [z.x + rnd(-14, 14) * (i < 8 ? 1 : .2), 430 - i * 54, rnd(-6, 6)]; capsule(a, b, 4.5 * f + 1, 4.5 * f + 1, [235, 245, 255], 4); a = b; } unlit = false; }
    else if (z.kind === "pillar" && t >= z.t0) { const up = clamp((t - z.t0) / 140, 0, 1), dn = 1 - clamp((t - z.t1) / 250, 0, 1), h = 150 * up * dn; if (h > 4) { unlit = true; const cs = [[192, 57, 43], [255, 140, 26], [255, 210, 63]]; for (let i = 0; i < 3; i++) cone([z.x + (i - 1) * 7, 0, (i - 1) * 4], [z.x + Math.sin(t / 60 + i) * 6, h * (1 - i * .18), 0], 30 - i * 7, cs[i], 6); unlit = false; } }
  }
}
function boundFx(V, t) {   // the opponent held in place: each element holds in its own way
  const kind = V.bindKind, P = FORM[kind], x = V.x, y = V.y; if (!P) return;
  if (kind === "sink") for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283; spike(x + Math.cos(a) * 22, Math.sin(a) * 16, 60 + (i % 3) * 22, -Math.cos(a) * 14, t, i, 6, [66, 54, 96]); }
  else if (kind === "bolt") { unlit = true; for (let i = 0; i < 4; i++) { const a = i / 4 * 6.283 + t / 500; let p = [x + Math.cos(a) * 30, y, Math.sin(a) * 18]; for (let n = 1; n <= 5; n++) { const q = [x + Math.cos(a) * 30 + rnd(-5, 5), y + n * 32, Math.sin(a) * 18]; capsule(p, q, 2, 2, P.a, 4); p = q; } } unlit = false; }
  else if (kind === "flame") { unlit = true; for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; cone([x + Math.cos(a) * 32, y, Math.sin(a) * 20], [x + Math.cos(a) * 28, y + 60 + (i % 3) * 22 + Math.sin(t / 70 + i) * 8, Math.sin(a) * 18], 9, i % 2 ? P.a : P.b, 5); } unlit = false; }
  else if (kind === "spirit") for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283 + t / 700; spike(x + Math.cos(a) * 24, Math.sin(a) * 16, 70 + (i % 2) * 40, Math.cos(a) * -10, t, i, 4, P.a); }
  else if (kind === "ice") { for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283 + .3; cone([x + Math.cos(a) * 28, y, Math.sin(a) * 18], [x + Math.cos(a) * 18, y + 55 + (i % 3) * 32, Math.sin(a) * 12], 11, i % 2 ? P.a : [225, 246, 255], 5); } }
  else if (kind === "mist") for (let i = 0; i < 6; i++) { const a = t / 260 + i * 1.05; sphere([x + Math.cos(a) * 28, y + 14 + i * 22, Math.sin(a) * 16], 13, i % 2 ? P.a : P.b, 4, 8); }
  else if (kind === "stone") { for (const z of [-14, 14]) blob([x, y + 14, z], 22, 16, 12, P.a, 3, 8); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; cone([x + Math.cos(a) * 30, y, Math.sin(a) * 18], [x + Math.cos(a) * 20, y + 44 + (i % 2) * 18, Math.sin(a) * 12], 9, P.b, 4); } }
}
/* ---------------------------------------------------------------- projectiles */
function proj3(b, t) {
  const p = b.p, y = p.h !== undefined ? p.h : p.low ? 10 : 62, d = b.d, pos = [b.x, y, 0], col = rgb(p.col); unlit = true;
  if (p.kind === "boomerang") { const sp = t / 55; for (let i = 0; i < 3; i++) { const a = sp + i * 2.094; capsule(pos, [b.x + Math.cos(a) * 22, y + Math.sin(a) * 22, Math.sin(a * 2) * 4], 3.2, 1.2, col, 5); } sphere(pos, 5, [230, 255, 240], 2, 5); unlit = false; return; }
  if (p.kind === "bolt") { for (let i = 0; i < 4; i++) capsule([b.x - d * (i * 12), y + Math.sin(t / 30 + i * 2) * 6, 0], [b.x - d * ((i + 1) * 12), y + Math.sin(t / 30 + i * 2 + 2) * 6, 0], 2.6, 2.6, col, 5); }
  else if (p.kind === "wave") { for (let i = -3; i <= 3; i++) capsule([b.x - d * Math.abs(i) * 5, y + i * 7, 0], [b.x - d * Math.abs(i + 1) * 5, y + (i + 1) * 7, 0], 3, 3, col, 5); }
  unlit = false;
  if (p.kind === "smoke") { const r = b.r || p.r; for (let i = 0; i < 5; i++) sphere([b.x - d * i * r * .55, y + Math.sin(t / 150 + i * 1.7) * r * .35, Math.cos(t / 190 + i) * r * .5], r * (1 - i * .1), i % 2 ? [128, 126, 142] : [162, 160, 176], 3, 7); if (Math.random() < .5) spark(b.x - d * r, GY - y, 1, "#8a8a9a", 40, .8); }
  else if (p.kind === "ice" || p.kind === "volley") cone(add(pos, [-d * 34, 0, 0]), add(pos, [d * 30, 0, 0]), 9, col, 6);
  else if (p.kind === "quake") { for (let i = 0; i < 3; i++) cone([b.x - d * i * 16, 0, 0], [b.x - d * i * 16, 26 - i * 6, 0], 11, col, 5); }
  else if (p.kind !== "bolt" && p.kind !== "wave" && p.kind !== "volley" && p.kind !== "boomerang") { sphere(pos, p.r * 1.3, col, 4, 9); unlit = true; sphere(pos, p.r * .6, [255, 255, 255], 3, 7); unlit = false; if (p.kind === "fire") { unlit = true; cone(add(pos, [-d * p.r * 1.2, 0, 0]), add(pos, [-d * (p.r * 1.2 + 24), 0, 0]), p.r * .9, rgb("#ffb347"), 6); unlit = false; } }
}
/* ---------------------------------------------------------------- the finishing move: effect, then the victim comes apart (or is swallowed) */
function startCut(E, W0, V, t) {
  const c = CH[V.ch], j = rig(V, V === E.me, t, E), dir = V.x >= W0.x ? 1 : -1, s = j.s, mk = (a, b, r, col, kind) => ({ a: [...a], b: [...b], va: [dir * rnd(90, 330), rnd(380, 700), rnd(-200, 200)], vb: [dir * rnd(90, 330), rnd(380, 700), rnd(-200, 200)], len: Math.hypot(...sub(a, b)) || 8, r, col, kind });
  const bare = c.look === "bare" || c.look === "brute", sleeve = rgb(bare ? c.skin : c.c1), top = rgb(bare ? c.skin : c.c1), pants = rgb(c.pants);
  R.parts = [mk(j.hip, j.sh, c.tw * s * .55, top, "t"), mk(j.head, add(j.head, [0, 1, 0]), 10.5 * s, rgb(c.hat === "hood" ? c.c1 : c.skin), "h"), mk(j.af[0], j.af[2], c.aw * s * .5, sleeve, "a"), mk(j.ab[0], j.ab[2], c.aw * s * .5, sleeve, "a"), mk(j.lf[0], j.lf[2], c.lw * s * .5, pants, "l"), mk(j.lb[0], j.lb[2], c.lw * s * .5, pants, "l")];
  R.partsAt = t; R.victim = V; V.hidden3 = true; R.bleedUntil = t + 2600;
  if (R.gore) for (const p of R.parts) bleed(p.a[0], p.a[1], p.a[2], 40, dir, 460); else for (const p of R.parts) spark(p.a[0], GY - p.a[1], 14, c.c1, 240, .9);
}
function stepParts(dt, t) {
  if (!R.parts) return;
  for (const q of R.parts) {
    for (const [pt, v] of [["a", "va"], ["b", "vb"]]) { q[v][1] -= 1500 * dt; for (let i = 0; i < 3; i++) q[pt][i] += q[v][i] * dt; if (q[pt][1] < q.r) { q[pt][1] = q.r; if (q[v][1] < -120 && R.gore && Math.random() < .5) R.decals.push({ x: q[pt][0], z: q[pt][2], r: rnd(4, 9), col: "#8f1418" }); q[v][1] *= -.3; q[v][0] *= .9; q[v][2] *= .9; } }
    for (let i = 0; i < 2; i++) { const d = sub(q.b, q.a), l = Math.hypot(d[0], d[1], d[2]) || 1, k = (l - q.len) / l * .5; q.a = add(q.a, mul(d, k)); q.b = sub(q.b, mul(d, k)); }
    if (q.kind !== "h" && R.gore && t < R.bleedUntil && Math.random() < .8) bleed(q.a[0], q.a[1], q.a[2], 2, 0, 170);
  }
}
function drawPartsGore() { for (const q of R.parts) { if (q.kind === "h") sphere(q.a, q.r, q.col, 4, 8); else capsule(q.a, q.b, q.r, q.r * .85, q.col, 6); } }
function finisher(E, W0, V, t) {
  const el = t - W0.at, vx = V.x, ch = W0.ch;
  if (ch === "shade") {
    const k = clamp((el - 900) / 1800, 0, 1), grow = clamp((el - 250) / 600, 0, 1) * (1 - clamp((el - 2900) / 600, 0, 1));
    R.pool = { x: vx, r: 80 * grow }; R.swallow = { V, k };
    if (k < 1) { V.actOv3 = Math.floor(t / 110) % 2 ? "hit" : "dizzy"; V.jit3 = Math.sin(t / 26) * 5 * (1 - k); }
    if (el > 350 && el < 3000) for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283 + el / 700; spike(vx + Math.cos(a) * 46 * (1 - k * .6), Math.sin(a) * 26, 40 + 80 * (1 - k * .7) * ((i % 3) + 1) / 3, -Math.cos(a) * 36, t, i, 6, [30, 24, 44]); }
    R.dim = Math.sin(clamp(el / 3600, 0, 1) * Math.PI); return;
  }
  if (el > 330 && el < 900) { const k = (el - 330) / 570; unlit = true;
    if (ch === "raijin") for (let i = 0; i < 3; i++) { let p = [vx + rnd(-14, 14), 300, rnd(-10, 10)]; for (let n = 0; n < 6; n++) { const q = [vx + rnd(-16, 16), 300 - (n + 1) * 50, rnd(-10, 10)]; capsule(p, q, 2.6, 2.6, [235, 245, 255], 4); p = q; } }
    else if (ch === "ember") for (let i = 0; i < 6; i++) cone([vx + (i - 2.5) * 14, 0, rnd(-8, 8)], [vx + (i - 2.5) * 12, 60 + i * 12 + rnd(0, 20), 0], 12, i % 2 ? rgb("#ff8c1a") : rgb("#c0392b"), 5);
    else if (ch === "frost") { unlit = false; for (let i = 0; i < 5; i++) cone([vx + (i - 2) * 16, 0, rnd(-10, 10)], [vx + (i - 2) * 11, 80 + i * 14, 0], 8, rgb("#bfe8ff"), 5); }
    else if (ch === "titan") { unlit = false; const y = lerp(260, 80, Math.min(1, k * 2)); cyl(vx, y - 20, 0, 60, 36, 36, rgb("#9a6a3a"), 6); }
    else for (let i = 0; i < 3; i++) capsule([vx - 80, 160 - i * 40, 0], [vx + 80, 40 + i * 30, 0], 1.8, 1.8, [235, 235, 245], 4);
    unlit = false;
  }
  if (el > 520 && !R.parts && R.victimKey !== W0.at) { R.victimKey = W0.at; if (V.act !== "ko") startCut(E, W0, V, t); }
}
/* ---------------------------------------------------------------- the frame */
function newRun(gen) { return { gen, p: [], decals: [], cloth: {}, parts: null, victimKey: null, gore: true, cam: null, fin: null, swallow: null, pool: null, dim: 0 }; }
function renderSmooth(E, ctx2, t, rt, rdt, dt) {
  g = ctx2; const lw = E.lw || 800; VIEW = { cx: lw / 2, cy: 210, f: F, w: lw };
  if (!R || R.gen !== E.gen) R = newRun(E.gen); R.gore = E.gore !== false;
  const A = ARENA[E.arena] || ARENA.temple, W0 = E.me.act === "fatal" ? E.me : E.foe.act === "fatal" ? E.foe : null;
  if (!W0) { R.swallow = null; R.pool = null; if (R.parts) { (R.victim || {}).hidden3 = false; R.parts = null; } R.victimKey = null; R.fin = null; } else if (!R.fin) R.fin = { at: W0.at };
  setCamera(E, rdt, t); parts.length = 0; PP = 0;
  drawSky(A); drawFloor(A, E); stepFx(dt); if (A.ambient && dt > 0) A.ambient(t, dt); stepParts(dt, t);
  if (W0) finisher(E, W0, W0 === E.me ? E.foe : E.me, t);
  for (const f of [E.me, E.foe]) f.sink = sinkOf(E, f, t);
  for (const f of [E.me, E.foe]) { const c = CH[f.ch], kind = c.form.kind; if (f.sink >= 1) pool(f.x, 36 * c.sc, kind, t, 1 + Math.abs(f.mv) / 120); else { if (f.sink > 0) pool(f.x, 36 * c.sc * f.sink, kind, t); if (!(R.swallow && R.swallow.V === f)) shadow(f.x, f.y, 0, 34 * c.sc); } }
  if (R.pool && R.pool.r > 1) pool(R.pool.x, R.pool.r, "sink", t, .6);
  zoneGround(E, t); A.build(t);
  for (const [a, v] of [[E.me, E.foe], [E.foe, E.me]]) if (a.sh && a.sink >= 1) formField(a, v, E, t);
  for (const f of [E.me, E.foe]) {
    if (f.hidden3 || (R.swallow && R.swallow.V === f && R.swallow.k >= 1)) continue;
    if (f.sink >= 1) { formBody(f, t); formStrike(f, E, t); continue; }
    floorClip = f.sink > 0; const j = rig(f, f === E.me, t, E); body(f, j, t, dt); floorClip = false;
  }
  for (const f of [E.me, E.foe]) { f.actOv3 = null; f.jit3 = 0; if (f.rootUntil > t && !f.hidden3) boundFx(f, t); }
  zoneMeshes(E, t); for (const b of E.balls) proj3(b, t);
  if (R.parts) drawPartsGore();
  drawParts();
  const dots = []; for (const p of R.p) { const q = proj([p.x, p.y, p.z]); if (q) dots.push(p, q); }
  for (let i = 0; i < dots.length; i += 2) { const p = dots[i], q = dots[i + 1]; g.globalAlpha = clamp(p.l / p.m * 2, 0, 1); g.fillStyle = p.col; const s = p.s * q[3] * 1.2; if (p.blood) { g.beginPath(); g.arc(q[0], q[1], s * .55, 0, 7); g.fill(); } else g.fillRect(q[0] - s / 2, q[1] - s / 2, s, s); } g.globalAlpha = 1;
  if (R.dim > .02) { g.fillStyle = "rgba(10,6,20," + (.42 * R.dim).toFixed(3) + ")"; g.fillRect(0, 0, lw, H); } R.dim = 0;
  for (const f of [E.me, E.foe]) if (f.bubble && f.bubble.until > t) { const q = proj([f.x, f.y + 190 * CH[f.ch].sc, 0]); if (!q) continue; const tx = f.bubble.text.slice(0, 40); g.font = "600 13px Inter,system-ui,sans-serif"; const w = g.measureText(tx).width + 16, bx2 = clamp(q[0] - w / 2, 4, lw - w - 4); g.fillStyle = "#fff"; g.strokeStyle = "#000"; g.lineWidth = 2; g.beginPath(); g.rect(bx2, q[1] - 12, w, 24); g.fill(); g.stroke(); g.fillStyle = "#000"; g.textAlign = "left"; g.fillText(tx, bx2 + 8, q[1] + 5); }
}
function overlay(E, ctx2, lw, t) {
  g = ctx2;
  if (R.dim > .02) { g.fillStyle = "rgba(10,6,20," + (.42 * R.dim).toFixed(3) + ")"; g.fillRect(0, 0, lw, H); } R.dim = 0;
  for (const f of [E.me, E.foe]) if (f.bubble && f.bubble.until > t) { const q = proj([f.x, f.y + 190 * CH[f.ch].sc, 0]); if (!q) continue; const tx = f.bubble.text.slice(0, 40); g.font = "600 13px Inter,system-ui,sans-serif"; const w = g.measureText(tx).width + 16, bx2 = clamp(q[0] - w / 2, 4, lw - w - 4); g.fillStyle = "#fff"; g.strokeStyle = "#000"; g.lineWidth = 2; g.beginPath(); g.rect(bx2, q[1] - 12, w, 24); g.fill(); g.stroke(); g.fillStyle = "#000"; g.textAlign = "left"; g.fillText(tx, bx2 + 8, q[1] + 5); }
}
/* the pixel (sprite-stack) look: scenery as flat polygons at low resolution, fighters and effects as stacked voxel slices */
function renderStack(E, main, t, rt, rdt, dt) {
  const base = K3.look === "chunk" ? 3 : 2, lw = E.lw || 800, PX = Math.max(base, E.q < .6 ? 4 : E.q < .85 ? 3 : 2), w = Math.ceil(lw / PX), h = Math.ceil(H / PX); if (!ensureLo(w, h)) return false;
  g = LOg; g.setTransform(1 / PX, 0, 0, 1 / PX, 0, 0); VIEW = { cx: lw / 2, cy: 210, f: F, w: lw };
  if (!R || R.gen !== E.gen) R = newRun(E.gen); R.gore = E.gore !== false;
  const A = ARENA[E.arena] || ARENA.temple, W0 = E.me.act === "fatal" ? E.me : E.foe.act === "fatal" ? E.foe : null;
  if (!W0) { R.swallow = null; R.pool = null; if (R.parts) { (R.victim || {}).hidden3 = false; R.parts = null; } R.victimKey = null; R.fin = null; } else if (!R.fin) R.fin = { at: W0.at };
  setCamera(E, rdt, t); parts.length = 0; PP = 0; CAPS.on = false;
  drawSky(A); drawFloor(A, E); stepFx(dt); if (A.ambient && dt > 0) A.ambient(t, dt); stepParts(dt, t);
  for (const f of [E.me, E.foe]) f.sink = sinkOf(E, f, t);
  for (const f of [E.me, E.foe]) { const c = CH[f.ch], kind = c.form.kind; if (f.sink >= 1) pool(f.x, 36 * c.sc, kind, t, 1 + Math.abs(f.mv) / 120); else { if (f.sink > 0) pool(f.x, 36 * c.sc * f.sink, kind, t); if (!(R.swallow && R.swallow.V === f)) shadow(f.x, f.y, 0, 34 * c.sc); } }
  if (R.pool && R.pool.r > 1) pool(R.pool.x, R.pool.r, "sink", t, .6);
  zoneGround(E, t); A.build(t); drawParts();
  const img = g.getImageData(0, 0, w, h); ZBUF.fill(1e9); IDBUF.fill(0); RT = { data: img.data, zb: ZBUF, idb: IDBUF, w, h, PX, x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 }; CAPS.on = true; CAPS.vx = 4.2;
  if (W0) { CAPS.id = 3; CAPS.ox = 0; CAPS.flash = 0; finisher(E, W0, W0 === E.me ? E.foe : E.me, t); }
  for (const f of [E.me, E.foe]) f.sink = sinkOf(E, f, t);
  for (const [a, v] of [[E.me, E.foe], [E.foe, E.me]]) if (a.sh && a.sink >= 1) { CAPS.id = 3; CAPS.ox = 0; CAPS.flash = 0; formField(a, v, E, t); }
  for (const f of [E.me, E.foe]) {
    if (f.hidden3 || (R.swallow && R.swallow.V === f && R.swallow.k >= 1)) continue;
    CAPS.id = f === E.me ? 1 : 2; CAPS.ox = f.x; CAPS.flash = clamp(1 - (t - f.hurtAt) / 140, 0, 1) * .75;
    if (f.sink >= 1) { formBody(f, t); formStrike(f, E, t); continue; }
    floorClip = f.sink > 0; const j = rig(f, f === E.me, t, E); body(f, j, t, dt); floorClip = false;
  }
  for (const f of [E.me, E.foe]) { f.actOv3 = null; f.jit3 = 0; if (f.rootUntil > t && !f.hidden3) { CAPS.id = 3; CAPS.ox = 0; CAPS.flash = 0; boundFx(f, t); } }
  CAPS.id = 3; CAPS.ox = 0; CAPS.flash = 0; zoneMeshes(E, t); for (const b of E.balls) proj3(b, t); if (R.parts) drawPartsGore();
  CAPS.on = false; outlinePass(RT); posterize(RT); g.putImageData(img, 0, 0);
  g.setTransform(1, 0, 0, 1, 0, 0);   // particles as single pixels, drawn in low-res coordinates
  for (const p of R.p) { const q = proj([p.x, p.y, p.z]); if (!q) continue; g.globalAlpha = 1; g.fillStyle = p.col; const sz = Math.max(1, Math.round(p.s * q[3] * 1.1 / PX)); g.fillRect(Math.round(q[0] / PX - sz / 2), Math.round(q[1] / PX - sz / 2), sz, sz); }
  main.imageSmoothingEnabled = false; main.drawImage(LO, 0, 0, w, h, 0, 0, lw, H); overlay(E, main, lw, t); return true;
}
function render(E, ctx2, t, rt, rdt, dt) { if (!(K3 && K3.look !== "smooth" && renderStack(E, ctx2, t, rt, rdt, dt))) renderSmooth(E, ctx2, t, rt, rdt, dt); }
function previewStack(ctx2, f, t, w, h) {
  const PXp = 2, lw = Math.ceil(w / PXp), lh = Math.ceil(h / PXp); try { if (!PLO) PLO = document.createElement("canvas"); const pg = PLO.getContext("2d"); if (!pg || !pg.createImageData) return false; if (PLO.width !== lw || PLO.height !== lh) { PLO.width = lw; PLO.height = lh; }
    const keep = [g, R, cam, VIEW, RT]; R = PR = PR || newRun(-1); R.gore = false; VIEW = { cx: w / 2, cy: h * .52, f: h * 1.68, w };
    const yaw = .55 + Math.sin(t / 1800) * .35; makeCam([Math.sin(yaw) * 330, 110, Math.cos(yaw) * 330], [0, 74, 0]);
    const img = pg.createImageData(lw, lh), zb = new Float32Array(lw * lh).fill(1e9), idb = new Uint8Array(lw * lh); RT = { data: img.data, zb, idb, w: lw, h: lh, PX: PXp, x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 }; parts.length = 0; PP = 0;
    g = ctx2; ctx2.clearRect(0, 0, w, h); shadow(0, 0, 0, 34 * CH[f.ch].sc);
    CAPS.on = true; CAPS.id = 1; CAPS.ox = 0; CAPS.vx = 4.2; CAPS.flash = 0; if (!f.warm3) { f.warm3 = 1; for (let i = 0; i < 24; i++) { const j0 = rig(f, false, t, null); body(f, j0, t, .016); } }
    const j = rig(f, false, t, null); body(f, j, t, .016); CAPS.on = false; outlinePass(RT); posterize(RT); pg.putImageData(img, 0, 0); ctx2.imageSmoothingEnabled = false; ctx2.drawImage(PLO, 0, 0, lw, lh, 0, 0, w, h);
    [g, R, cam, VIEW, RT] = keep; return true; } catch (e) { return false; }
}
/* a small turntable portrait for the fighter select screen */
function preview(ctx2, f, t, w, h) {
  if (K3 && K3.look !== "smooth" && previewStack(ctx2, f, t, w, h)) return;
  const keep = [g, R, cam, VIEW]; g = ctx2; R = PR = PR || newRun(-1); R.gore = false; VIEW = { cx: w / 2, cy: h * .52, f: h * 1.68, w }; parts.length = 0; PP = 0;
  const yaw = .55 + Math.sin(t / 1800) * .35; makeCam([Math.sin(yaw) * 330, 95, Math.cos(yaw) * 330], [0, 78, 0]);
  g.clearRect(0, 0, w, h); shadow(0, 0, 0, 34 * CH[f.ch].sc);
  if (!f.warm3) { f.warm3 = 1; for (let i = 0; i < 24; i++) { const j0 = rig(f, false, t, null); body(f, j0, t, .016); parts.length = 0; PP = 0; } }
  const j = rig(f, false, t, null); body(f, j, t, .016); drawParts(); [g, R, cam, VIEW] = keep;
}
K3 = window.Kombat3D = { ready: true, look: "stack", render, preview, spark, stats: STATS, hit(E, V, d, blk, lethal) {
  if (!R) return; const dir = V.x >= (V === E.me ? E.foe : E.me).x ? 1 : -1;
  spark(V.x, GY - 85, blk ? 6 : 10 + d, blk ? "#9fd8ff" : "#ffe08a", blk ? 140 : 260);
  if (!blk) bleed(V.x, 85, 0, 6 + d, dir, 240);
  if (lethal) bleed(V.x, 70, 0, 40, dir, 380);
}, reset() { R = null; } };
})();
