import { layout, measure, resample } from './glyphs.js';
// Маршрут пера: одна дорожка на всю страницу. K — пройденный путь, всё остальное читается из него.
export class Route {
  constructor(ink) { this.ink = ink; this.K = 0; this.p = []; this.poses = []; this.keys = []; this.fronts = []; this.marks = {}; this.w = 3.5; this.nf = .9; }
  // Срез пера: горизонталь тоньше, диагональ толще
  nib(dx, dy) { const o = this.nf; this.nf += (.62 + .56 * Math.abs(Math.sin(Math.atan2(dy, dx) + .75)) - o) * .3; return o; }
  start(x, y) { this.x = x; this.y = y; this.p.push(x, y, 0, 0); return this; }
  step(x, y, z = 0, ink = true, dry = 0) {
    const L = Math.hypot(x - this.x, y - this.y) || .001, k0 = this.K; this.K += ink ? L : Math.max(L * .5, .5);
    if (ink) { const s = [this.x, this.y, x, y], n = this.nib(x - this.x, y - this.y); this.ink.seg(s, s, s, k0, this.K, this.w * n, this.w * this.nf, 0, 0, dry); }
    this.x = x; this.y = y; this.p.push(x, y, z, this.K);
  }
  line(pts) { this.prev = null; for (const [x, y] of pts) { const n = Math.ceil(Math.hypot(x - this.x, y - this.y) / 40), a = this.x, b = this.y; for (let i = 1; i <= n; i++) this.step(a + (x - a) * i / n, b + (y - b) * i / n); } return this; }
  /** Плавная кривая через точки (Кэтмелл — Ром). */
  via(...pts) {
    const P = [[this.x, this.y], ...pts], n = P.length, D = P.slice(1).map((p, i) => Math.hypot(p[0] - P[i][0], p[1] - P[i][1]) || 1), U = P.slice(1).map((p, i) => [(p[0] - P[i][0]) / D[i], (p[1] - P[i][1]) / D[i]]);
    const T = P.map((_, i) => { if (i === 0) return this.prev || U[0]; if (i === n - 1) return this.out || U[n - 2]; const a = D[i], b = D[i - 1], x = U[i - 1][0] * a + U[i][0] * b, y = U[i - 1][1] * a + U[i][1] * b, l = Math.hypot(x, y) || 1; return [x / l, y / l]; });
    for (let i = 0; i < n - 1; i++) {
      const b = P[i], c = P[i + 1], d = D[i] * 1.12, m = Math.max(2, Math.ceil(D[i] / 7));
      for (let j = 1; j <= m; j++) { const t = j / m, t2 = t * t, t3 = t2 * t, h1 = 2 * t3 - 3 * t2 + 1, h2 = (t3 - 2 * t2 + t) * d, h3 = -2 * t3 + 3 * t2, h4 = (t3 - t2) * d; this.step(h1 * b[0] + h2 * T[i][0] + h3 * c[0] + h4 * T[i + 1][0], h1 * b[1] + h2 * T[i][1] + h3 * c[1] + h4 * T[i + 1][1]); }
    }
    this.prev = T[n - 1]; this.out = null; return this;
  }
  /** Направление, с которым линия входит в следующую кривую. */
  dir(x, y) { const l = Math.hypot(x, y); this.prev = [x / l, y / l]; return this; }
  /** Следующая кривая придёт в последнюю точку сверху вниз. */
  into(x = 0, y = 1) { this.out = [x, y]; return this; }
  /** Перенос за краем экрана. */
  hop(x, y) { this.p.push(x, y, 60, this.K += .01); this.x = x; this.y = y; this.prev = null; return this; }
  arc(cx, cy, r, a0, a1) { const n = Math.ceil(Math.abs(a1 - a0) * r / 8); for (let i = 1; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; this.step(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } return this; }
  /** Перелёт без чернил, дугой над листом. */
  lift(x, y, h = 60, extra = 0) { this.prev = null; const a = this.x, b = this.y, L = Math.hypot(x - a, y - b), n = Math.max(4, Math.min(28, Math.ceil(L / 24))); const k0 = this.K; for (let i = 1; i <= n; i++) { const t = i / n, e = t * t * (3 - 2 * t); this.step(a + (x - a) * e, b + (y - b) * e, Math.sin(t * Math.PI) * h, false); if (extra) this.p[this.p.length - 1] = this.K = k0 + (L * .5 + extra) * t; } return this; }
  /** Петля вокруг блока: приходит сверху по боку, обходит и пересекает себя. side: 1 правый бок, -1 левый. */
  around(b, side, r, tail) {
    const X = u => side > 0 ? b.x + b.w * u : b.x + b.w * (1 - u), S = side, y0 = b.y, y1 = b.y + b.h, R = X(1), L = X(0);
    const q = (cx, cy, a0, a1) => { const n = Math.ceil(r / 5); for (let i = 1; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; this.step(cx + S * Math.cos(a) * r, cy + Math.sin(a) * r); } };
    this.line([[R, y1 - r]]); q(R - S * r, y1 - r, 0, Math.PI / 2);
    if (tail) this.line([[R - S * r - S * 26, y1], [R - S * r - S * 8, y1 + 34], [R - S * r - S * 70, y1]]);
    this.line([[L + S * r, y1]]); q(L + S * r, y1 - r, Math.PI / 2, Math.PI); this.line([[L, y0 + r]]); q(L + S * r, y0 + r, Math.PI, Math.PI * 1.5); this.line([[R - S * 10, y0]]);
    return this.dir(S * 30, 0);
  }
  pose(o) { this.poses.push({ K: this.K, ...(this.poses.at(-1) || {}), ...o, K: this.K }); return this; }
  key(s) { const l = this.keys.at(-1); if (l) s = Math.max(s, l[0] + 1); this.keys.push([s, this.K]); return this; }
  mark(n) { this.marks[n] = this.K; return this; }

  /** Буквы: пишутся штрих за штрихом. states — до трёх раскладок с одинаковым числом букв. */
  write(states, { w, dry = 1, group = 0, lineW = 0, wave = null, lift = 9, skip = 1, seg = 11 }) {
    const [A, B = A, C = B] = states, N = seg;
    if (group) A.glyphs.forEach((g, gi) => {
      const G = [g, B.glyphs[gi], C.glyphs[gi]].map(q => q.strokes), m = Math.max(...G.map(s => s.length)), gx = g.cx + g.line * lineW;
      const rs = G.map(s => Array.from({ length: m }, (_, i) => resample(s[Math.min(i, s.length - 1)], N)));
      if (wave) { const a = wave(g, gi, N); for (let s = 0; s < m; s++) rs[0][s] = a.pts; for (let s = 0; s < m; s++) for (let i = 0; i < N; i++) this.ink.seg(...rs.map(r => [...r[s][i], ...r[s][i + 1]]), a.k0 + (a.k1 - a.k0) * i / N, a.k0 + (a.k1 - a.k0) * (i + 1) / N, w, w, group, gx, dry); return; }
      const kk = []; g.strokes.forEach(st => { this.lift(st[0][0], st[0][1], lift); const k0 = this.K; for (let i = 1; i < st.length; i++) { const L = Math.hypot(st[i][0] - this.x, st[i][1] - this.y); this.K += L; this.x = st[i][0]; this.y = st[i][1]; this.p.push(this.x, this.y, 0, this.K); } kk.push([k0, this.K]); });
      for (let s = 0; s < m; s++) { const [k0, k1] = kk[Math.min(s, kk.length - 1)]; for (let i = 0; i < N; i++) this.ink.seg(...rs.map(r => [...r[s][i], ...r[s][i + 1]]), k0 + (k1 - k0) * i / N, k0 + (k1 - k0) * (i + 1) / N, w, w, group, gx, dry); }
    });
    else for (const g of A.glyphs) for (const s0 of g.strokes) { const st = s0.filter((_, i) => i % skip === 0 || i === s0.length - 1); this.lift(st[0][0], st[0][1], lift); const pw = this.w; this.w = w; for (let i = 1; i < st.length; i++) this.step(st[i][0], st[i][1], 0, true, dry); this.w = pw; }
    return this;
  }
  /** Проход над строкой: фронт переплавки едет вместе с пером. */
  sweep(id, lines, lineW, rise, soft = 190) {
    lines.forEach(([x0, x1, y], i) => { this.lift(x0 - 60, y - rise, 40); const k0 = this.K; this.lift(x1 + 90, y - rise, 18); this.fronts.push({ id, k0, k1: this.K, x0: x0 - 60 + i * lineW, x1: x1 + soft + 20 + i * lineW }); }); return this;
  }
  done() { this.t = new Float32Array(this.p); this.n = this.t.length / 4; this.c = 0; this.p = null; return this; }
  at(K, o) {
    const t = this.t; let lo = 0, hi = this.n - 1; if (K <= 0) { o.x = t[0]; o.y = t[1]; o.z = t[2]; return o; } if (K >= t[hi * 4 + 3]) { o.x = t[hi * 4]; o.y = t[hi * 4 + 1]; o.z = t[hi * 4 + 2]; return o; }
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m * 4 + 3] <= K) lo = m; else hi = m; }
    const a = lo * 4, b = hi * 4, f = (K - t[a + 3]) / ((t[b + 3] - t[a + 3]) || 1); o.x = t[a] + (t[b] - t[a]) * f; o.y = t[a + 1] + (t[b + 1] - t[a + 1]) * f; o.z = t[a + 2] + (t[b + 2] - t[a + 2]) * f; return o;
  }
  poseAt(K, o) {
    const p = this.poses; let i = 0; while (i < p.length - 1 && p[i + 1].K <= K) i++; const a = p[i], b = p[i + 1] || a, u = Math.min(1, Math.max(0, (K - a.K) / ((b.K - a.K) || 1))), f = u * u * (3 - 2 * u);
    for (const k of ['az', 'el', 'R', 'roll', 'z', 'v']) o[k] = a[k] + (b[k] - a[k]) * f; return o;
  }
  target(s) { const k = this.keys; if (s <= k[0][0]) return k[0][1]; for (let i = 1; i < k.length; i++) if (s <= k[i][0]) return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * (s - k[i - 1][0]) / (k[i][0] - k[i - 1][0]); return k.at(-1)[1]; }
  front(id, K) { let v = -1e6; for (const f of this.fronts) if (f.id === id && K >= f.k0) v = f.x0 + (f.x1 - f.x0) * Math.min(1, (K - f.k0) / (f.k1 - f.k0)); return v; }
}
export { layout, measure };
