// Бумажный самолёт. Вид сверху повторяет знак Qalam: три грани карандаша сложены как крыло, нос окрашен тиффани.
import * as T from 'three';

const TAIL = 9, NOSE = 58, L = 1.42 / 52, W = 1 / 52, K = 26 / 3;       // сетка знака 64, грани шириной 17.33
const bite = x => { const a = ((x + 26) % (2 * K) + 2 * K) % (2 * K) - K; return Math.sqrt(9.6 * 9.6 - a * a) - 4.13; };   // дуги заднего края
function point(x, v, out) {
  const ax = Math.abs(x), y = TAIL + Math.max(0, bite(Math.min(25.999, Math.max(-25.999, x)))) ;
  const f = ax < K ? -(1 - ax / K) * 12.5 : (ax - K) / (2 * K) * 5.2;      // киль вниз, крылья чуть вверх
  const tip = Math.max(0, (ax - K) / (2 * K));
  return out.set((NOSE + (y - NOSE) * v - 32) * L - .02, (f * v + tip * tip * v * v * v * 2.2) * W, x * v * W);
}
function half(v0, v1) {
  const pos = [], idx = [], p = new T.Vector3(), nu = 10, nv = 10;
  for (const [a, b] of [[-26, -K], [-K, 0], [0, K], [K, 26]]) {
    const base = pos.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const x = a + (b - a) * i / nu, c = .6 - .1 * (x / 26) ** 2, lo = v0 ? c : 0, hi = v1 < 1 ? c : 1;
      point(x, lo + (hi - lo) * j / nv, p); pos.push(p.x, p.y, p.z);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const q = base + j * (nu + 1) + i, r = q + nu + 1; idx.push(q, q + 1, r, q + 1, r + 1, r); }
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
let geo;
export function makePlane() {
  geo ??= [half(1, 1), half(0, .5)];
  const mat = (color, side, o) => new T.MeshPhysicalMaterial({ color, side, roughness: .52, sheen: .35, sheenRoughness: .6, envMapIntensity: .9, shadowSide: T.DoubleSide, ...o });
  makePlane.mats ??= [mat(0xf7f9ff, T.FrontSide), mat(0x9fb6dc, T.BackSide), mat(0x2cc9c0, T.FrontSide, { emissive: 0x0d5a56 }), mat(0x1b8f8a, T.BackSide, { emissive: 0x0a4340 })];
  const g = new T.Group(), M = makePlane.mats;
  [[0, 0], [0, 1], [1, 2], [1, 3]].forEach(([a, b]) => { const m = new T.Mesh(geo[a], M[b]); m.castShadow = b % 2 === 0; m.receiveShadow = true; g.add(m); });
  return g;
}
// Точка сзади, откуда идёт след; кончики крыльев для огней
export const STERN = new T.Vector3(-.6, -.06, 0), TIPS = [new T.Vector3(-.68, .14, -.5), new T.Vector3(-.68, .14, .5)];
