// Полёт. Передний план (самолёт, следы, строки, полосы) живёт в пикселях блоков .slot на странице,
// поэтому 3D всегда стоит на отведённом месте и не наезжает на текст. Его холст прокручивается вместе со страницей
// (и лишь догоняет её с запасом сверху и снизу), поэтому картинка не дрожит относительно текста. Фон (sky.js) живёт на своём холсте.
import * as T from 'three';
import { Sky, TIMES } from './sky.js';
import { makePlane, STERN } from './plane.js';

const D = 10, FOV = 30 * Math.PI / 180, PI = Math.PI;
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); }, mix = (a, b, k) => a + (b - a) * k;
const TIF = [.24, .86, .81], WHITE = [.95, .97, 1], SAF = [.98, .76, .34], RED = [1, .30, .32], COL = [TIF, WHITE, SAF];
let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;

export async function start(S, SCRIPTS) {
  const canvas = document.getElementById('gl');
  const R = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  R.setClearColor(0, 0); R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
  R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap;
  const phone = () => innerWidth <= 820;
  const sky = new Sky(document.getElementById('sky')), U = sky.u, scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, .5, 90);
  await sky.load(phone());

  // ── свет: небо вокруг из кода, ключевой со стороны светила, контровой сзади ──
  {
    const s = new T.Scene(), dome = new T.Mesh(new T.SphereGeometry(20, 24, 16), new T.ShaderMaterial({ side: T.BackSide, vertexShader: 'varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: 'varying vec3 v; void main(){ float y = v.y; vec3 c = mix(vec3(.10,.17,.34), vec3(.34,.48,.78), smoothstep(-.2,.9,y)); c += vec3(2.6,2.5,2.3) * smoothstep(.86,.95, dot(v, normalize(vec3(.4,.8,.55)))); c += vec3(.5,1.5,1.6) * smoothstep(.9,.97, dot(v, normalize(vec3(-.9,.1,-.3)))); gl_FragColor = vec4(c,1.); }' }));
    s.add(dome); const p = new T.PMREMGenerator(R); scene.environment = p.fromScene(s, .03).texture; p.dispose(); dome.geometry.dispose(); dome.material.dispose();
  }
  const key = new T.DirectionalLight(0xffffff, 2.2), rim = new T.DirectionalLight(0xffffff, 1.6);
  key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -.0006; key.shadow.normalBias = .012; key.shadow.radius = 5;
  Object.assign(key.shadow.camera, { left: -4.6, right: 4.6, top: 3.6, bottom: -3.6, near: 1, far: 22 });
  key.target.position.set(0, 0, -D); rim.target.position.set(0, 0, -D); scene.add(key, key.target, rim, rim.target);

  // ── блоки страницы ──
  let W = 1, H = 1, HF = 1, M = 0, upp = 1, dpr = 1, cap = 2, total = 1;   // HF: высота холста с запасом M сверху и снизу
  const slots = {}, secs = [];
  document.querySelectorAll('[data-slot]').forEach(el => { const g = new T.Group(); g.matrixAutoUpdate = false; scene.add(g); slots[el.dataset.slot] = { el, g, x: 0, y: 0, w: 1, h: 1, on: false }; });
  document.querySelectorAll('[data-s]').forEach(el => secs[el.dataset.s] = { el, c: 0 });

  // ── светящиеся точки, один материал на все огни ──
  const G = { time: U.time, px: { value: 1 }, mouse: { value: new T.Vector2(9, 9) }, asp: { value: 1 } }; let touch = null;
  function glow(n, depth = false) {
    const g = new T.BufferGeometry(); for (const [k, s] of [['position', 3], ['col', 3], ['inf', 3]]) g.setAttribute(k, new T.BufferAttribute(new Float32Array(n * s), s));   // inf: размер, порог появления, фаза
    const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: depth, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor, uniforms: { ...G, p: { value: 1 }, hover: { value: 0 }, dim: { value: 1 } },
      vertexShader: `attribute vec3 col, inf; varying vec4 c; uniform float p, time, px, hover, asp, dim; uniform vec2 mouse;
        void main(){ vec4 m = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * m; float on = smoothstep(inf.y, inf.y + .03, p);
          vec2 d = (gl_Position.xy / gl_Position.w - mouse) * vec2(asp, 1.); float h = hover * exp(-dot(d, d) * 16.);
          c = vec4(col * dim * (.82 + .18 * sin(time * 2. + inf.z)) * (1. + h * 1.6), on); gl_PointSize = on * inf.x * px * (1. + h * .8) * ${D.toFixed(1)} / -m.z; }`,
      fragmentShader: `varying vec4 c; void main(){ float r = length(gl_PointCoord - .5) * 2.; float a = smoothstep(.3, .16, r) + .42 * pow(max(1. - r, 0.), 2.6); gl_FragColor = vec4((c.rgb * a + smoothstep(.2, .05, r) * .35) * c.a, 1.); }` });
    const o = new T.Points(g, m); o.frustumCulled = false; o.renderOrder = 5; o.n = 0;
    o.put = (x, y, z, c, size, at = -1, k = 1) => { const i = o.n++; g.attributes.position.setXYZ(i, x, y, z); g.attributes.col.setXYZ(i, c[0] * k, c[1] * k, c[2] * k); g.attributes.inf.setXYZ(i, size, at, rnd() * 6.3); };
    o.done = () => { for (const k in g.attributes) g.attributes[k].needsUpdate = true; g.setDrawRange(0, o.n); };
    return o;
  }

  // ── инверсионные следы: до трёх лент, форма задаётся функцией ──
  const NSEG = 72;
  function trails(strands = 3) {
    const n = strands * (NSEG + 1) * 2, g = new T.BufferGeometry(), ix = [];
    for (const [k, s] of [['position', 3], ['nrm', 3], ['inf', 4]]) g.setAttribute(k, new T.BufferAttribute(new Float32Array(n * s), s).setUsage(T.DynamicDrawUsage));  // nrm: нормаль и полуширина; inf: t, сторона, номер, длина
    for (let k = 0; k < strands; k++) for (let i = 0; i < NSEG; i++) { const a = (k * (NSEG + 1) + i) * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(ix);
    const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
      uniforms: { N: U.N, time: U.time, reveal: { value: 1 }, sway: { value: 5 }, shift: { value: new T.Vector2() }, alpha: { value: 1 }, col: { value: COL.map(c => new T.Vector3(...c)) } },
      vertexShader: `attribute vec3 nrm; attribute vec4 inf; varying vec4 v; varying float w; uniform float time, sway; uniform vec2 shift;
        void main(){ vec3 p = position; p.xy += nrm.xy * nrm.z * inf.y; p.y += sin(time * .7 + inf.x * 9. + inf.z * 2.1) * sway * inf.x * (1. - inf.x) * 3.; p.xy += shift * inf.x * inf.x * inf.x; v = inf; w = nrm.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
      fragmentShader: `precision highp sampler3D; uniform sampler3D N; uniform float time, reveal, alpha; uniform vec3 col[3]; varying vec4 v; varying float w;
        void main(){ float along = v.w / max(w, 34.); float n = texture(N, vec3(along * .034 - time * .012, v.y * .13 + v.z * .37, .3)).r, n2 = texture(N, vec3(along * .10 + v.y * .05, v.y * .26 + v.z * .2, .7)).r;
          float y = v.y + (n - .5) * .7 * (1. - v.x * .7); float a = max(exp(-y * y * 3.6) - .03, 0.) * smoothstep(1., .72, abs(v.y)) * (.50 + .85 * n2) * smoothstep(0., .16, v.x) * smoothstep(reveal, reveal - .03, v.x) * alpha;
          int k = int(v.z + .5); vec3 c = mix(col[k], vec3(1.), .10 + .22 * exp(-y * y * 9.)); c *= mix(.70, 1.08, smoothstep(-.8, .7, v.y + (n2 - .5) * .9)); a = clamp(a * 1.15, 0., .92); gl_FragColor = vec4(c * a, a); }` });
    const o = new T.Mesh(g, m); o.frustumCulled = false; o.renderOrder = 3;
    const P = new T.Vector3(), Q = new T.Vector3(), Z = new T.Vector3();
    // f(k, t, out) возвращает точку, wide(k, t) полуширину
    o.shape = (f, wide) => {
      const { position: A, nrm: B, inf: I } = g.attributes; let j = 0;
      for (let k = 0; k < strands; k++) { let len = 0; f(k, 0, Z);
        for (let i = 0; i <= NSEG; i++) { const t = i / NSEG; f(k, t, P); f(k, Math.min(1, t + .004), Q); let e = 1; if (t > .995) { Z.copy(P); f(k, t - .004, Q); e = -1; } else if (i) { len += P.distanceTo(Z); } Z.copy(P);
          let nx = -(Q.y - P.y) * e, ny = (Q.x - P.x) * e; const l = Math.hypot(nx, ny) || 1, h = wide(k, t); nx /= l; ny /= l;
          for (let s = -1; s < 2; s += 2) { A.setXYZ(j, P.x, P.y, P.z); B.setXYZ(j, nx, ny, h); I.setXYZW(j, t, s, strands > 1 ? k : o.k ?? 1, len); j++; } } }
      A.needsUpdate = B.needsUpdate = I.needsUpdate = true;
    };
    return o;
  }
  // Плавная кривая через точки
  const curve = pts => { const c = new T.CatmullRomCurve3(pts.map(p => new T.Vector3(p[0], -p[1], p[2])), false, 'centripetal'); return (t, o) => c.getPoint(t, o); };

  // ── строка в небе: буквы из пара ──
  const TW = 2048, RH = 176, FS = 116, PAD = 46;
  function skyText(set) {
    const tex = set[0];
    const g = new T.BufferGeometry(), a = [], ix = [], n = 40;
    for (let r = 0; r < 3; r++) for (let i = 0; i <= n; i++) { const b = a.length / 3; a.push(r, i / n, 0, r, i / n, 1); if (i < n) ix.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    g.setAttribute('position', new T.Float32BufferAttribute(a, 3)); g.setIndex(ix);
    const u = { map: { value: tex.tex }, N: U.N, time: U.time, row: { value: [0, 1, 2].map(() => new T.Vector4()) }, em: { value: 40 }, on: { value: new T.Vector3() }, arc: { value: new T.Vector2(0, 1000) }, fade: { value: 1 }, dusk: { value: 0 } };
    const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, side: T.DoubleSide, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, uniforms: u,
      vertexShader: `uniform vec4 row[3]; uniform float em; uniform vec2 arc; varying vec4 v; void main(){ int r = int(position.x + .5); vec4 q = row[r]; float full = q.z + em * ${(2 * PAD / FS).toFixed(4)};
        float x = q.x - em * ${(PAD / FS).toFixed(4)} + position.y * full, y = q.y + (position.z - .5) * em * ${(RH / FS).toFixed(4)} + arc.x * pow(clamp(x / arc.y, 0., 1.), 2.);
        v = vec4(position.y * full / em * ${(FS / TW).toFixed(6)}, (2. - position.x + position.z) / 3., position.x, position.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(x, y, 0., 1.); }`,
      fragmentShader: `precision highp sampler3D; uniform sampler2D map; uniform sampler3D N; uniform float time, fade, dusk; uniform vec3 on; varying vec4 v;
        void main(){ float r = v.z < .5 ? on.x : v.z < 1.5 ? on.y : on.z; float age = r - v.w; if (age < 0.) discard;
          vec2 q = v.xy * vec2(${(TW / RH / 3).toFixed(3)}, 1.); float n = texture(N, vec3(q * 2.2 + vec2(-time * .012, 0.), time * .008 + v.z * .3)).r - .5, n2 = texture(N, vec3(q * 6.1, .4 + v.z * .21)).r;
          float soft = smoothstep(0., .25, age); vec2 uv = v.xy + vec2(n * .0011, n * .0065) * (.3 + soft);
          vec4 t = texture2D(map, uv), g = textureLod(map, uv + vec2(0., .004), 4.3); float puff = smoothstep(.25, .75, n2 + (1. - fade) * -.7);
          vec4 c = t * (.80 + .20 * puff) + g * (.26 + .3 * puff) * (1. - t.a); c.rgb += t.a * .12 * exp(-age * 14.); float under = textureLod(map, uv + vec2(0., .012), 5.).a; c.rgb += vec3(.03, .07, .17) * under * dusk * .8 * (1. - c.a); c.a += under * dusk * .8 * (1. - c.a);
          gl_FragColor = c * smoothstep(0., .012, age) * smoothstep(0., .6, fade); }` });
    const o = new T.Mesh(g, m); o.frustumCulled = false; o.renderOrder = 4; o.u = u; o.src = tex; o.gap = 0; o.span = 1; o.sum = i => set[i].wid[0] + set[i].wid[1] + set[i].wid[2]; o.use = i => { o.src = set[i]; u.map.value = o.src.tex; };
    // раскладка: одна длинная строка или три коротких
    o.fit = (w, h, line, max) => {
      const e = o.src.wid, mx = o.src.max; o.line = line; o.w = w;
      if (line) { const sum = mx.sum + .7, room = w > 900 ? 210 : 120, em = Math.min(max, (w - room - 50) / sum), y = -h * .42; let x = 50; u.em.value = em; u.arc.value.set(h * .15, w); for (let i = 0; i < 3; i++) { u.row.value[i].set(x, y, e[i] * em, 0); x += (e[i] + .35) * em; } o.gap = .35; }
      else { const big = mx.big, em = Math.min(max, (w - (phone() ? 92 : Math.min(170, W * .115) * 1.12)) / (big + .8), h / 5), step = em * 1.52, y = -h * .5 + step; u.em.value = em; u.arc.value.set(em * .3, w); for (let i = 0; i < 3; i++) u.row.value[i].set(em * (phone() ? .15 : .3) + i * em * .28, y - i * step, e[i] * em, 0); o.gap = 7; }
      o.span = (e[0] + e[1] + e[2] + 2 * o.gap) / (e[0] + e[1] + e[2]);
    };
    const yAt = (i, x) => u.row.value[i].y + u.arc.value.x * clamp(x / u.arc.value.y) ** 2;
    // r 0..1 → где сейчас остриё строки; out: x, y, наклон, петля
    o.head = (r, out) => {
      const L = o.src.wid, sum = L[0] + L[1] + L[2] + 2 * o.gap; let at = r * sum; out.loop = 0;
      for (let i = 0; i < 3; i++) {
        const q = u.row.value[i]; ['x', 'y', 'z'].forEach((a, k) => { if (k === i) u.on.value[a] = clamp(at / L[i]) * 1.0; });
        if (at <= L[i] || i === 2) { if (out.i === undefined) { out.i = i; out.x = q.x + q.z * clamp(at / L[i]); out.y = yAt(i, out.x); } if (at <= L[i]) { for (let k = i + 1; k < 3; k++) u.on.value['xyz'[k]] = 0; return; } }
        at -= L[i];
        if (i < 2 && at < o.gap) { const n = u.row.value[i + 1]; for (let k = i + 1; k < 3; k++) u.on.value['xyz'[k]] = 0; const k = at / o.gap, x0 = q.x + q.z; out.i = i; if (o.line) { out.x = mix(x0, n.x, k); out.y = yAt(i, out.x); } else { out.loop = k; out.x = x0; out.y = yAt(i, x0); out.bx = n.x; out.by = yAt(i + 1, n.x); } return; }
        at -= o.gap;
      }
    };
    return o;
  }
  function textTexture() {
    const c = document.createElement('canvas'); c.width = TW; c.height = RH * 3; const x = c.getContext('2d'), tex = new T.CanvasTexture(c); tex.colorSpace = T.NoColorSpace; tex.premultiplyAlpha = true; tex.anisotropy = 4; tex.minFilter = T.LinearMipmapLinearFilter;
    const css = a => `rgb(${a.map(v => v * 255 | 0)})`;
    return { tex, wid: [1, 1, 1], set(rows, mark) {
      x.clearRect(0, 0, TW, RH * 3); x.font = `800 ${FS}px Manrope, system-ui, sans-serif`; x.textBaseline = 'middle'; try { x.letterSpacing = '-2px'; } catch {}
      rows.forEach((t, i) => { this.wid[i] = x.measureText(t).width / FS;
        if (!mark) { x.fillStyle = css(COL[i]); x.fillText(t, PAD, RH * (i + .5) + 4); return; }
        for (const m of t.matchAll(mark)) { x.fillStyle = css(m[1] ? TIF : WHITE); x.fillText(m[0], PAD + x.measureText(t.slice(0, m.index)).width, RH * (i + .5) + 4); } });
      tex.needsUpdate = true; return this; } };
  }
  // Все фразы рисуются заранее: смена строки не останавливает кадр
  const MARK = /(sh|ch|[oOgG]ʻ|Ch|[şçöğŞÇÖĞ]|[шчўғЧ])|[^]/g, pack = (list, mark) => { const a = list.map(r => textTexture().set(r, mark)), max = { big: Math.max(...a.flatMap(t => t.wid)), sum: Math.max(...a.map(t => t.wid[0] + t.wid[1] + t.wid[2])) }; a.forEach(t => { t.max = max; R.initTexture(t.tex); }); return a; };
  const tPhrase = pack(S.phrases), tAbc = pack(SCRIPTS, MARK), txt = { hero: skyText(tPhrase), wifi: skyText(tPhrase), abc: skyText(tAbc) }; for (const k in txt) slots[k].g.add(txt[k]);

  // ── самолёт ──
  const plane = new T.Group(), body = makePlane(); plane.add(body); scene.add(plane);
  const lamps = glow(1); lamps.put(-.66, .02, 0, RED, 30); lamps.done(); lamps.renderOrder = 6; plane.add(lamps);
  const pose = { x: 0, y: 0, z: 0, s: 0, head: 0, yaw: 0, tilt: 0, el: 0 }, mouse = { x: 0, y: 0, sx: 0, sy: 0 }, qz = new T.Quaternion(), qy = new T.Quaternion(), qx = new T.Quaternion(), AX = new T.Vector3(1, 0, 0), AY = new T.Vector3(0, 1, 0), AZ = new T.Vector3(0, 0, 1);
  const h = {};
  // Возврат к началу следующей строки: кривая Эрмита, скорость на стыках совпадает со скоростью письма
  function swing(sl, a, b, k, v0, v1, size) {
    const k2 = k * k, k3 = k2 * k, h1 = k3 - 2 * k2 + k, h2 = 3 * k2 - 2 * k3, h3 = k3 - k2, d1 = 3 * k2 - 4 * k + 1, d2 = 6 * k - 6 * k2, d3 = 3 * k2 - 2 * k, dip = Math.sin(PI * k) ** 2;
    pose.x = sl.x + a[0] + (b[0] - a[0]) * h2 + v0 * h1 + v1 * h3; pose.y = sl.y - a[1] - (b[1] - a[1]) * h2 + dip * size * .25;
    const vx = (b[0] - a[0]) * d2 + v0 * d1 + v1 * d3; pose.head = .12 - PI * ss(.25, -.25, vx / Math.max(200, Math.abs(b[0] - a[0]))) * (b[1] > a[1] ? -1 : 1);   // нос смотрит туда, куда летим
    pose.z = -dip * 130; pose.tilt = .86 + dip * .35;
  }
  const from = [0, 0], to = [0, 0];
  function writer(sl, t, r, loop, size) {            // самолёт на острие строки
    delete h.i; t.head(r, h); pose.s = size; pose.yaw = .42; pose.tilt = .86; pose.z = 0;
    const q = t.u.row.value, off = size * .60, slope = 2 * t.u.arc.value.x / t.u.arc.value.y;
    if (loop < 1) { t.tip ??= [h.x + off, h.y + off * slope * .8]; to[0] = q[0].x + off; to[1] = q[0].y + off * slope * .8; swing(sl, t.tip, to, loop, 0, S.speed * t.sum(S.n) * t.u.em.value * S.LOOP, size); return; }
    t.tip = null;
    if (h.loop && !t.line) { const len = t.gap * t.u.em.value; from[0] = h.x + off; from[1] = h.y; to[0] = h.bx + off; to[1] = h.by; swing(sl, from, to, h.loop, len, len, size); }
    else { pose.x = sl.x + h.x + off; pose.y = sl.y - h.y - off * slope * .8; pose.head = slope * .9 * clamp(h.x / t.w) + .12; }
  }
  // Поза в каждом разделе; между разделами самолёт перелетает сам (см. fly)
  const stops = [
    { slot: 'hero', f: sl => writer(sl, txt.hero, S.e, S.loop, phone() ? 104 : Math.min(200, W * .125)) },
    { slot: 'wifi', f: sl => writer(sl, txt.wifi, S.e, S.loop, phone() ? 100 : Math.min(170, W * .115)) },
    { slot: 'tri', f: sl => { pose.x = sl.x + sl.w * .70; pose.y = sl.y + sl.h * .27; pose.z = -60; pose.s = Math.min(sl.w * .46, 290); pose.head = .62; pose.yaw = .62; pose.tilt = 1.0; } },
    { slot: 'speed', f: (sl, p) => { const k = road.k(p); pose.x = sl.x + road.x(k) + 60; pose.y = sl.y + road.y(k) - 6; pose.s = phone() ? 92 : 165; pose.head = .10 - .06 * k; pose.yaw = .38; pose.tilt = .8; } },
    { slot: 'abc', f: sl => writer(sl, txt.abc, S.reduced ? 1 : S.abcE, 1, phone() ? 84 : Math.min(150, W * .1)) },
    null,
    { slot: 'acc', f: (sl, p) => { const k = S.reduced ? .6 : (phone() ? ss(.28, .58, p) : ss(.38, .72, p)); pose.x = sl.x + sl.w * mix(.235, .30, k); pose.y = sl.y + mix(sl.h * (phone() ? .52 : .66), sl.h * .02, k); pose.z = 120; pose.s = mix(phone() ? 84 : 135, 60, k); pose.head = PI / 2 - .05; pose.yaw = 0; pose.tilt = 1.35; pose.el = -.7; pose.s *= 1 - ss(.85, 1, k); } },
    null, null, null,
    { slot: 'land', f: (sl, p) => { land.fly(land.p, v0); const s = 1; pose.x = sl.x + v0.x; pose.y = sl.y - v0.y; pose.z = v0.z; pose.s = land.size * s; pose.head = land.nose; pose.yaw = -1.12; pose.tilt = .1; pose.el = .62 * ss(.3, .7, land.p) + .12; } },
  ];
  const v0 = new T.Vector3(), v1 = new T.Vector3();

  // ── следы трёх языков ──
  const tHero = trails(), tWifi = trails(), tTri = trails(), tLand = trails(); slots.hero.g.add(tHero); slots.wifi.g.add(tWifi); slots.tri.g.add(tTri); slots.land.g.add(tLand);

  // ── путь: 26 огоньков-минут и отрезок 45 секунд в том же масштабе ──
  const road = { p: glow(27), full: trails(1), cut: trails(1), w: 1, h: 1, k: p => S.reduced ? 1 : ss(.24, .51, p), x: k => mix(4, road.w - (phone() ? 66 : 150), k), y: k => road.h * (phone() ? .52 : .44) - Math.sin(k * PI * .8) * road.h * .07 };
  road.full.k = 1; road.cut.k = 0; slots.speed.g.add(road.full, road.cut, road.p); road.cut.renderOrder = 4;

  // ── Mac как ночной аэродром ──
  const mac = new T.Group(); slots.mac.g.add(mac); let flow, macKeys;
  {
    const rr = (w, d, r) => { const s = new T.Shape(), x = -w / 2, y = -d / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + d - r); s.quadraticCurveTo(x + w, y + d, x + w - r, y + d); s.lineTo(x + r, y + d); s.quadraticCurveTo(x, y + d, x, y + d - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s; };
    const slab = (w, d, t, r) => { const g = new T.ExtrudeGeometry(rr(w, d, r), { depth: t, bevelSize: .006, bevelThickness: .006, bevelSegments: 3, curveSegments: 8 }); g.rotateX(-PI / 2); return g; };
    const metal = new T.MeshStandardMaterial({ color: 0x26345f, metalness: .55, roughness: .42 }), dark = new T.MeshStandardMaterial({ color: 0x0d1638, roughness: .55, metalness: .2 });
    const add = (g, m, x, y, z) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.receiveShadow = o.castShadow = true; mac.add(o); return o; };
    add(slab(1, .66, .026, .045), metal, 0, 0, .345); add(slab(1, .66, .012, .045), metal, 0, .004, -.345);
    const hinge = add(new T.CylinderGeometry(.011, .011, .72, 12), dark, 0, .016, 0); hinge.rotation.z = PI / 2;
    add(slab(.9, .29, .001, .012), dark, 0, .031, .20); add(slab(.36, .20, .002, .018), new T.MeshStandardMaterial({ color: 0x33447a, metalness: .5, roughness: .34 }), 0, .031, .535);
    // клавиши как кварталы: у каждой своя высота
    const cells = []; for (let r = 0; r < 5; r++) for (let i = 0; i < 13; i++) { if (r === 4 && i > 3 && i < 9) { if (i === 4) cells.push([6, r, 5]); continue; } cells.push([i, r, 1]); }
    macKeys = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1).translate(0, .5, 0), new T.MeshStandardMaterial({ roughness: .5, metalness: .15 }), cells.length); macKeys.castShadow = macKeys.receiveShadow = true;
    const m = new T.Matrix4(), c = new T.Color(), win = glow(190, true); let opt = null;
    cells.forEach(([i, r, w], n) => { const x = (i - 6) * .067, z = .20 + (r - 2) * .054, isOpt = r === 4 && i === 10, y = w > 1 ? .012 : isOpt ? .034 : .014 + rnd() * rnd() * .06, bw = .056 * w + .011 * (w - 1);
      m.makeScale(bw, y, .043).setPosition(x, .037, z); macKeys.setMatrixAt(n, m); macKeys.setColorAt(n, isOpt ? c.set(0x2cc9c0) : c.set(0x1c2a56).offsetHSL(0, 0, (rnd() - .5) * .05)); if (isOpt) opt = [x, .037 + y, z];
      if (!isOpt && rnd() < .62) for (let q = 0; q < 1 + rnd() * 2.4; q++) win.put(x + (rnd() - .5) * bw * .7, .037 + y * (.35 + rnd() * .5), z + .023, rnd() < .72 ? [1, .74, .38] : TIF, 9, -1, 1.1); });
    mac.add(macKeys);
    // экран: перрон и три строки текста, самолёты стоят
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 660; const x = cv.getContext('2d'); x.fillStyle = '#081027'; x.fillRect(0, 0, 1024, 660);
    x.fillStyle = '#141f45'; x.beginPath(); x.roundRect(70, 60, 884, 118, 12); x.fill(); x.fillRect(180, 178, 40, 180); x.fillRect(800, 178, 40, 180); x.beginPath(); x.roundRect(70, 330, 884, 270, 16); x.fill();
    x.fillStyle = '#dfe8ff'; for (let i = 0; i < 12; i++) x.fillRect(130 + i * 66, 115, 34, 7); for (let i = 0; i < 6; i++) { x.fillRect(84, 74 + i * 16, 30, 7); x.fillRect(910, 74 + i * 16, 30, 7); }
    x.lineWidth = 4; x.strokeStyle = '#2CC9C0'; x.setLineDash([16, 12]); x.beginPath(); x.moveTo(200, 180); x.lineTo(200, 350); x.lineTo(820, 350); x.lineTo(820, 180); x.stroke();
    x.setLineDash([]); [['#2CC9C0', 'Ertaga uchrashamiz.'], ['#fff', 'Договор готов.'], ['#F7C465', 'Send me the file.']].forEach(([f, t], i) => { x.fillStyle = f; x.font = '800 54px Manrope, sans-serif'; x.fillText(t, 110, 420 + i * 72); });
    const ct = new T.CanvasTexture(cv); ct.colorSpace = T.SRGBColorSpace; ct.anisotropy = 8;
    const scr = new T.Mesh(new T.PlaneGeometry(.94, .60).rotateX(-PI / 2), new T.MeshStandardMaterial({ color: 0x222222, map: ct, emissive: 0xffffff, emissiveMap: ct, emissiveIntensity: .85, roughness: .4 })); scr.position.set(0, .0235, -.345); scr.receiveShadow = true; mac.add(scr);
    [.17, .28, .39].forEach((px, i) => { const p = makePlane(); p.scale.setScalar(.115); p.position.set(px, .062, -.20 + i * .012); p.rotation.y = PI / 2 + .18; mac.add(p); });
    // ограда аэродрома светится, поток идёт от клавиши к строкам и дальше не выходит
    const ring = glow(110, true), W1 = .53, D1 = .72; for (let i = 0; i < 104; i++) { const s = i / 104 * 4, k = s % 1, e = s | 0, a = [[mix(-W1, W1, k), -D1], [W1, mix(-D1, D1, k)], [mix(W1, -W1, k), D1], [-W1, mix(D1, -D1, k)]][e]; ring.put(a[0], .012, a[1], TIF, 17, -1, 1); } ring.done(); win.done(); mac.add(ring, win);
    flow = glow(16); for (let i = 0; i < 16; i++) flow.put(0, 0, 0, i % 3 ? WHITE : TIF, 15); flow.done(); mac.add(flow);
    const path = new T.CatmullRomCurve3([new T.Vector3(...opt), new T.Vector3(.18, .09, .12), new T.Vector3(-.02, .07, -.02), new T.Vector3(-.30, .06, -.16), new T.Vector3(-.36, .03, -.26)]);
    flow.run = t => { const a = flow.geometry.attributes; for (let i = 0; i < 16; i++) { const k = (t * .16 + i / 16) % 1; path.getPoint(k, v1); a.position.setXYZ(i, v1.x, v1.y, v1.z); a.inf.setX(i, 17 * Math.sin(PI * k)); } a.position.needsUpdate = a.inf.needsUpdate = true; };
  }

  // ── две полосы по сто огней ──
  const asphalt = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { lines: { value: 0 } }, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `varying vec2 v; void main(){ float e = smoothstep(0.,.04,v.x)*smoothstep(1.,.96,v.x), f = smoothstep(0.,.03,v.y)*smoothstep(1.,.72,v.y); float a = e*f*.92; vec3 c = mix(vec3(.055,.085,.185), vec3(.085,.125,.25), v.y);
      float mid = step(abs(v.x-.5),.011)*step(.5,fract(v.y*16.)); float bars = step(.028,v.y)*step(v.y,.065)*step(.5,fract(v.x*9.+.25))*step(abs(v.x-.5),.44); c += vec3(.62,.70,.86)*(mid*.55+bars*.7); gl_FragColor = vec4(c, a); }` });
  const lanes = [10, 97].map((bad, L) => {
    const g = new T.Group(), strip = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-PI / 2).translate(0, 0, -.5), asphalt), dots = glow(100); strip.renderOrder = 2; g.add(strip, dots); slots.acc.g.add(g);
    const order = [...Array(100).keys()].map(i => [Math.sin(i * 91.7 + L * 5.1) * 1e4 % 1, i]).sort((a, b) => a[0] - b[0]).slice(0, bad).map(a => a[1]); return { g, strip, dots, bad: new Set(order) };
  });

  // ── 67 огней-городов ──
  const city = glow(67 * 34), spots = []; slots.city.g.add(city); const names = document.getElementById('names'); let citySize = 0;

  // ── посадка ──
  const land = { strip: new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-PI / 2).translate(0, 0, -.5), asphalt), dots: glow(140), shadow: null, w: 400, L: 5200, a: .098, p: 1, size: 200, nose: 0, cx: 0, h: 1,
    at(d, o) { return o.set(land.cx, -land.h + d * Math.sin(land.a), -d * Math.cos(land.a)); },
    fly(p, o) { const d = p < .62 ? mix(4600, 1050, p / .62) : mix(1050, land.stop, 1 - (1 - (p - .62) / .38) ** 2), up = p < .62 ? (1 - p / .62) ** 1.8 * 640 : 0; land.at(d, o); o.y += up + land.size * .15; o.x += up * 5.4; } };
  land.strip.renderOrder = 2; slots.land.g.add(land.strip, land.dots);
  { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(2,5,16,.75)'); g.addColorStop(1, 'rgba(2,5,16,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    land.shadow = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-PI / 2), new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false, toneMapped: false })); land.shadow.renderOrder = 3; slots.land.g.add(land.shadow); }

  // ── раскладка ──
  let ver = -1, shaped = '';
  function phrases() { ver = S.ver; txt.hero.use(S.n); txt.wifi.use(S.n); txt.abc.use(S.abc); fitText(); }
  function fitText() {
    const a = slots.hero, b = slots.wifi, c = slots.abc; txt.hero.fit(a.w, a.h, !phone() && a.w > 760, 66); txt.wifi.fit(b.w, b.h, false, 66); txt.abc.fit(c.w, c.h, false, 74); const key = [a.w, a.h, b.w, b.h, txt.hero.line].join(); if (key === shaped) return; shaped = key;
    for (const [t, tr, sl] of [[txt.hero, tHero, a], [txt.wifi, tWifi, b]]) {
      const q = t.u.row.value[0], em = t.u.em.value, x0 = q.x - em * .1, y0 = -q.y, w = sl.w, hh = sl.h, one = t.line;
      const c0 = one ? curve([[w * 1.14, hh * .98, 380], [w * .72, hh * .80, 230], [w * .30, hh * .84, 90], [w * .03, hh * .80, 20], [-w * .018, hh * .60, 0], [x0 - em * .75, y0 + em * .3, 0], [x0 - em * .12, y0, 0]])
        : curve([[w * 1.1, hh * 1.0, 260], [w * .66, hh * .95, 140], [w * .2, hh * .98, 60], [-em * .55, hh * .72, 0], [-em * .55, y0 + em * .6, 0], [x0, y0, 0]]);
      tr.shape((k, t, o) => { c0(t, o); const s = (1 - ss(.35, .97, t)) * (k - 1) * hh * (one ? .115 : .11); o.y -= s * (.75 + .25 * Math.sin(t * 7 + k)); o.x += s * .25 * ss(.45, .8, t); return o; }, (k, t) => mix(one ? 40 : 24, em * .16, ss(0, .95, t)));
    }
  }
  function layout() {
    W = document.documentElement.clientWidth; H = sky.r.domElement.clientHeight || innerHeight; dpr = Math.min(devicePixelRatio || 1, phone() ? 1.5 : 2, cap);
    M = Math.round(Math.min(240, H * .2)); HF = H + 2 * M; canvas.style.height = HF + 'px'; R.setPixelRatio(dpr); R.setSize(W, HF, false); upp = 2 * D * Math.tan(FOV / 2) / H; cam.fov = 360 / PI * Math.atan(Math.tan(FOV / 2) * HF / H); cam.aspect = W / HF; cam.updateProjectionMatrix(); sky.size(W, H); G.px.value = dpr; G.asp.value = W / HF;
    const sy = scrollY; total = document.documentElement.scrollHeight;
    for (const k in slots) { const s = slots[k], r = s.el.getBoundingClientRect(); s.x = r.left; s.top = r.top + sy; s.w = r.width; s.h = r.height; }
    secs.forEach(s => { const r = s.el.getBoundingClientRect(); s.c = r.top + sy + r.height / 2; s.hh = r.height; });
    phrases();
    { const { w, h: hh } = slots.tri, st = [[.02, .79], [.42, .81], [.86, .79]].map(([x, y]) => curve([[w * x, hh * y, 620], [w * mix(.38, x, .5), hh * .72, 260], [w * .465, hh * .56, 60], [w * .505, hh * .46, 0], [w * .575, hh * .365, -40]]));
      tTri.shape((k, t, o) => { st[k](t, o); o.x += (k - 1) * 7 * (1 - ss(.6, 1, t)); return o; }, (k, t) => mix(w * .11, 9, ss(0, .85, t))); tTri.material.uniforms.sway.value = 8; }
    { const s = slots.speed; road.w = s.w; road.h = s.h; const v = (a, b) => (k, t, o) => { const q = mix(a, b, t); return o.set(road.x(q), -road.y(q), 0); }; road.full.shape(v(0, 1), (k, t) => mix(phone() ? 13 : 24, phone() ? 7 : 10, t)); road.cut.shape(v(-.012, 45 / 1560), () => phone() ? 12 : 20); road.cut.material.uniforms.sway.value = road.full.material.uniforms.sway.value = 0;
      road.p.n = 0; for (let i = 1; i <= 26; i++) { const q = i / 26; road.p.put(road.x(q), -road.y(q) - (phone() ? 22 : 36), 0, [1, .93, .74], phone() ? 24 : 46, q - .02, 1); } road.p.done(); }
    { const s = slots.mac, w = Math.min(s.w * .86, s.h * .70, 620); mac.scale.setScalar(w); mac.position.set(s.w * .52, -s.h * .52, -40); mac.rotation.set(.98, -.34, 0, 'XYZ'); }
    { const s = slots.acc, foot = 86, hh = s.h - foot, w = Math.min(s.w * .33, 230), a = .42, len = Math.min(hh / Math.sin(a) * 1.02, 1500);
      lanes.forEach((q, i) => { q.g.position.set(s.w * (i ? .755 : .245), -hh + 4, 0); q.g.rotation.x = a; q.strip.scale.set(w * 1.35, 1, len); q.dots.n = 0;
        for (let k = 0; k < 100; k++) { const c = k % 4, r = k / 4 | 0, bad = q.bad.has(k), z = (r + .9) / 26 * len, dx = bad ? (rnd() < .5 ? -1 : 1) * w * (.05 + rnd() * .12) : 0; q.dots.put((c - 1.5) / 3 * w + dx, 2, -z - (bad ? (rnd() - .5) * len * .02 : 0), bad ? RED : TIF, (phone() ? 19 : 30) * (bad ? 1.05 : 1), r / 25 * .9, bad ? .95 : 1); } q.dots.done(); }); }
    { const s = slots.city, m = phone(), cols = m ? 2 : 4, a = .36, dep = Math.min(1500, s.h * .82 / Math.sin(a)); seed = 77; spots.length = 0; citySize = m ? 8 : 16;
      const pt = (x, d) => [x, -s.h * .96 + d * Math.sin(a), -d * Math.cos(a)];
      for (let i = 0; i < 16; i++) { const r = i / cols | 0, rows = 16 / cols, c = i % cols, wide = 1 + r * .16; spots.push(pt(s.w * (.5 + ((c + .5 + (r % 2 ? .16 : -.12) + (rnd() - .5) * .16) / cols - .5) * wide * .94), dep * (.09 + .86 * (r + rnd() * .22) / rows))); }
      let guard = 0; while (spots.length < 67 && guard++ < 4000) { const d = dep * rnd(), wide = 1 + d / dep * .75, p = pt(s.w * (.5 + (rnd() - .5) * wide), d); if (spots.every((q, i) => !(i < 16 && Math.abs(q[0] - p[0]) < (m ? 50 : 105) && q[2] - p[2] > 40 && q[2] - p[2] < 290) && Math.hypot(q[0] - p[0], (q[2] - p[2]) * .8) > (i < 16 ? 74 : 52) * (m ? .55 : 1))) spots.push(p); }
      city.n = 0; spots.forEach((p, i) => { const big = i < 16, col = i % 5 === 0 ? TIF : i % 7 === 3 ? WHITE : [1, .77, .42], rad = (big ? 34 : 17 + rnd() * 10) * (m ? .55 : 1); city.put(p[0], p[1], p[2], col, (big ? 96 : 50) * (m ? .5 : 1), -1, .6);
        for (let k = 0; k < (big ? 33 : 18); k++) { const q = rad / 3.4, g = () => Math.round((rnd() + rnd() + rnd() - 1.5) * 1.5 * rad / q) * q, u = g(), w = g(), ca = Math.cos(i), sa = Math.sin(i), x = u * ca - w * sa, d = (u * sa + w * ca) * 1.7; city.put(p[0] + x, p[1] + d * Math.sin(a), p[2] - d * Math.cos(a), col, (big ? 14 : 12) * (m ? .62 : 1), -1, (.5 + rnd() * .7) * (m ? .7 : 1)); } }); city.done(); }
    { const s = slots.land, m = phone(); land.h = s.h - 8; land.cx = s.w / 2; land.w = Math.min(m ? 270 : 520, s.w * .8); land.size = m ? 170 : 300; land.stop = m ? 420 : 560; land.strip.position.set(land.cx, -land.h, 0); land.strip.rotation.x = land.a; land.strip.scale.set(land.w, 1, land.L);
      land.dots.n = 0; const sz = m ? 20 : 30; for (let i = 0; i < 30; i++) { const d = 20 + (i / 29) ** 1.25 * land.L * .98; for (const e of [-1, 1]) { land.at(d, v0); land.dots.put(v0.x + e * land.w * .54, v0.y, v0.z, i < 4 ? TIF : [1, .87, .62], sz, 1 - (i + 1) / 30 - .05); } }
      for (let i = 0; i < 15; i++) { land.at(12, v0); land.dots.put(v0.x + (i / 14 - .5) * land.w * .98, v0.y, v0.z, TIF, sz, .9); }
      land.dots.done(); }
  }

  // ── полёт фона по разделам: высота, тангаж, курс, время суток ──
  const T_ = TIMES, WORLD = [[T_.night, 3.5, .150, 0, 1], [T_.deep, 3.5, .235, -.06, 1], [T_.dawn, 3.2, .10, -.12, 1.02], [T_.sunrise, 3.1, .10, 0, 1], [T_.gold, 3.6, .17, .16, .98],
    [T_.below, -5.2, -.85, .1, .9], [T_.below, -6, -.62, .3, .9], [T_.below, -5.6, -.52, .1, .9], [T_.quiet, 3.5, .13, 0, 1], [T_.quiet, 3.5, .20, .1, 1], [T_.land, 3.0, .0, 0, 1.02]];
  let drawn = true, met = 2, wasOff = false, sPos = 0, sSm = -1, yS = 0, yV = 0, haze = 1, speed = .5, last = 0, fade = 1; const col = new T.Color();
  function where(y) { const m = y + H / 2; let i = 0; while (i < secs.length - 2 && m > secs[i + 1].c) i++; return clamp((m - secs[i].c) / (secs[i + 1].c - secs[i].c)) + i; }

  function frame(now, dt, snap) {
    const y = scrollY; if (sSm < 0 || snap || Math.abs(y - yS) > H * 6) { yS = y; yV = 0; } else { const w = 11, q = dt / 1000, e = Math.exp(-w * q), c = yS - y, k = (yV + w * c) * q; yS = y + (c + k) * e; yV = (yV - w * k) * e; }   // пружина без перелёта: колесо мыши и рывки прокрутки сглажены
    sSm = where(yS); sPos = sSm;
    if (!S.manual) S.tick(dt); if (ver !== S.ver) phrases();
    S.span = sPos > .5 ? txt.wifi.span : txt.hero.span;
    const d = dt / 1000, off = S.net !== 'on', rec = S.mode === 'rec' && S.loop >= 1; U.time.value = now / 1000;
    haze += ((off ? 0 : 1) - haze) * (snap && dt > 1500 ? 1 : 1 - Math.exp(-d * 1.5)); speed += ((S.reduced ? 0 : rec ? 3.2 : .8) - speed) * (1 - Math.exp(-d * 1.6)); U.drift.value.z -= d * speed;
    mouse.sx += (mouse.x - mouse.sx) * (1 - Math.exp(-d * 3)); mouse.sy += (mouse.y - mouse.sy) * (1 - Math.exp(-d * 3));

    // фон
    const i = Math.min(WORLD.length - 2, Math.floor(sSm)), f = sSm - i, A = WORLD[i], B = WORLD[i + 1], dive = (A[1] > 0) !== (B[1] > 0), down = B[1] < 0;
    const kt = dive ? (down ? ss(.05, .5, f) : ss(.5, .95, f)) : ss(.1, .9, f), ky = dive ? (down ? ss(.38, .92, f) : ss(.08, .62, f)) : ss(.1, .9, f);
    sky.time(A[0], B[0], kt); U.haze.value = haze; U.stars.value *= 1 + .7 * (1 - haze); if (off !== wasOff) { wasOff = off; met = off && !S.reduced ? 0 : 2; } met = Math.min(2, met + d / 1.3); U.met.value = met; U.cover.value = mix(A[4], B[4], ky) * (.90 + .10 * haze);
    let pb = B[2]; if (i === WORLD.length - 2) { const s = slots.land, v = .5 - (s.top - yS + s.h * .31) / H; pb = -Math.atan(clamp(v, -.6, .5) * 2 * Math.tan(PI / 8)); }   // горизонт держится у дальнего конца полосы
    { const hgt = mix(A[1], B[1], ky); U.mist.value = ss(2.4, -.2, hgt) * ss(-4.9, -2.4, hgt); }
    sky.look(mix(A[1], B[1], ky), mix(A[2], pb, ky) + mouse.sy * .012, mix(A[3], B[3], ky) - mouse.sx * .05, -mouse.sx * .018, 45 * PI / 180);
    const L = U.lit.value, su = U.sun.value; key.color.setRGB(mix(L.x, 1, .35), mix(L.y, 1, .35), mix(L.z, 1, .35), T.SRGBColorSpace); key.position.set(su.x * 7, 7.5, -D + 6.5); rim.color.setRGB(L.x, L.y, L.z, T.SRGBColorSpace); rim.position.set(su.x * 9, 2 + su.y * 6, -D - 8);
    const bright = clamp((L.x + L.y + L.z) / 2.4); key.intensity = mix(1.7, 2.7, bright); rim.intensity = mix(1, 2.4, bright); scene.environmentIntensity = mix(.55, .85, bright);

    // блоки
    for (const k in slots) { const s = slots[k]; s.y = s.top - y; s.on = s.y < H + M && s.y + s.h > -M; s.g.visible = s.on; if (s.on) {   // точка схода каждого блока в его центре, а не в центре окна: картинка не меняется при прокрутке
        s.cx = (s.x + s.w / 2 - W / 2) * upp; s.cy = (H / 2 - s.y - s.h / 2) * upp;
        s.g.matrix.set(upp, 0, -s.cx / D * upp, (s.x - W / 2) * upp, 0, upp, -s.cy / D * upp, (H / 2 - s.y) * upp, 0, 0, upp, -D, 0, 0, 0, 1); s.g.matrixWorldNeedsUpdate = true; } s.p = clamp((H - s.top + yS) / (H + s.h)); }
    const r = S.e, fd = S.loop < 1 ? (S.loop < .45 && S.swap ? 1 - S.loop / .42 : 0) : 1; txt.hero.u.fade.value = txt.wifi.u.fade.value = clamp(fd);
    for (const k of ['hero', 'wifi', 'abc']) if (slots[k].on) { txt[k].u.dusk.value = Math.max(.6, ss(.45, .95, bright)); delete h.i; txt[k].head(k === 'abc' ? (S.reduced ? 1 : S.abcE) : S.swap ? 1 : r, h); }
    if (slots.speed.on) { const k = road.k(slots.speed.p); road.p.material.uniforms.p.value = k; road.full.material.uniforms.reveal.value = k * 1.02 + .001; road.full.material.uniforms.alpha.value = .8; }
    if (slots.mac.on) { mac.rotation.y = -.34 + mouse.sx * .16; mac.rotation.x = .98 + mouse.sy * .05; flow.run(S.reduced ? 2 : now / 1000); }
    if (slots.acc.on) { const k = S.reduced ? 1 : phone() ? ss(.26, .48, slots.acc.p) : ss(.36, .60, slots.acc.p); lanes.forEach(q => q.dots.material.uniforms.p.value = k); }
    if (slots.city.on) { city.material.uniforms.hover.value = 1; slots.city.g.updateMatrixWorld(true); labels(); }
    if (slots.land.on) {
      const s = slots.land, rest = clamp((yS + H - s.top - s.h * .35) / (H * .62)); land.p = S.reduced ? 1 : clamp(rest); land.dots.material.uniforms.p.value = S.reduced ? 1 : ss(0, .5, rest) * 1.02; land.nose = mix(-.16, 0, ss(.4, .7, land.p));
      const p = land.p; tLand.shape((k, t, o) => { const v = p * (.12 + .88 * t); land.fly(v, o); const age = p - v; const sp = 1 - Math.exp(-age * age * 9); o.x += (k - 1) * sp * (phone() ? 90 : 190); o.y += sp * 26 * (k === 1 ? 1.5 : 1) - land.size * .02; o.z -= land.size * .5; return o; }, (k, t) => mix(phone() ? 34 : 60, 9, t));
      land.fly(p, v0); land.shadow.visible = p > .45; land.at(Math.max(land.stop, p < .62 ? 1050 + (0.62 - p) * 5700 : -(v0.z) / Math.cos(land.a)), v1); land.shadow.position.set(v0.x, v1.y + 3, v0.z); land.shadow.scale.set(land.size * 1.05, 1, land.size * 1.7); land.shadow.material.opacity = ss(.5, .62, p);
    }
    fly(now, d, y, snap); if (touch) G.mouse.value.set(touch[0], touch[1] * H / HF); else G.mouse.value.set(mouse.x, mouse.y * H / HF);
    canvas.style.transform = `translate3d(0,${y - M}px,0)`; sky.draw(); const any = plane.visible || Object.values(slots).some(s => s.on); if (any || drawn) R.render(scene, cam); drawn = any;
  }
  // Самолёт один на всю страницу. Когда цель меняется скачком (другой раздел, новая строка), разница запоминается вместе со скоростью
  // и плавно тает: путь и скорость нигде не рвутся.
  let barrel = 0, was = null, headS = 0, bankS = 0, vxS = 0, vyS = 0; const Pv = new T.Vector3(), KEYS = ['x', 'y', 'z', 's', 'yaw', 'tilt', 'el'], off = {}, vel = {}, prev = {}, cur = {}, rate = {}; KEYS.forEach(k => { rate[k] = off[k] = vel[k] = prev[k] = cur[k] = 0; });
  let far = 0;
  function fly(now, d, y, snap) {
    const i = Math.floor(sPos), f = sPos - i, id = Math.min(stops.length - 1, f < .5 ? i : i + 1), st = stops[id]; let sl = null, gone = false;
    pose.el = 0; pose.z = 0;
    if (st) { sl = slots[st.slot]; const top = sl.y; sl.y = sl.top; st.f(sl, sl.p); sl.y = top; }        // цель в координатах страницы
    else { sl = slots.mac; gone = true; pose.x = W + 340; pose.y = yS + H * .3; pose.s = 60; pose.head = .3; pose.yaw = .4; pose.tilt = .9; }
    if (S.reduced || snap || !was) { KEYS.forEach(k => { off[k] = vel[k] = rate[k] = 0; prev[k] = cur[k] = pose[k]; }); headS = pose.head; vxS = vyS = bankS = 0; if (!was && !S.reduced && !snap) { off.x = -420 - pose.x; off.y = -60; } }
    else if (was !== (st ?? 'none') || Math.hypot(pose.x - prev.x, pose.y - prev.y) > 130) KEYS.forEach(k => { off[k] = cur[k] - pose[k]; vel[k] = rate[k]; });   // скорость тоже переходит к новой цели
    was = st ?? 'none'; const w = gone ? 1.7 : 2.9, e = Math.exp(-w * d), px = cur.x, py = cur.y;
    KEYS.forEach(k => { const c = off[k], q = (vel[k] + w * c) * d; off[k] = (c + q) * e; vel[k] = (vel[k] - w * q) * e; prev[k] = pose[k]; const v = pose[k] + off[k]; if (d > 0) rate[k] = (v - cur[k]) / d; cur[k] = v; });
    far = Math.hypot(off.x, off.y); const go = ss(30, 260, far);
    if (d > 0) { const m = 1 - Math.exp(-d * 7); vxS += ((cur.x - px) / d - vxS) * m; vyS += ((cur.y - py) / d - vyS) * m; }
    let aim = pose.head; if (go > 0 && Math.hypot(vxS, vyS) > 40) { let a = Math.atan2(-vyS, vxS) - aim; a -= Math.round(a / (2 * PI)) * 2 * PI; aim += a * go * .8; }
    if (!snap) { let a = aim - headS; a -= Math.round(a / (2 * PI)) * 2 * PI; const m = 1 - Math.exp(-d * 8), turn = a * m; headS += turn; bankS += (clamp(d ? turn / d * .16 : 0, -.6, .6) - bankS) * (1 - Math.exp(-d * 5)); }
    KEYS.forEach(k => { pose[k] = cur[k]; }); pose.y -= y; pose.head = headS; plane.visible = false;
    if (pose.x > W + 280 || pose.y < -M - 200 || pose.y > H + M + 200) return; const s = pose.s, bank = bankS;
    const land_ = st?.slot === 'land', t = now / 1000, live = S.reduced || land_ ? 0 : 1;
    barrel = Math.max(0, barrel - d / 1.1); const br = barrel ? (1 - barrel) ** 2 * (3 - 2 * (1 - barrel)) * 2 * PI : 0;
    pose.y += live * Math.sin(t * 1.1) * 3.5; plane.visible = s > 2;
    const zz = pose.z * upp / D; plane.position.set((pose.x - W / 2) * upp - sl.cx * zz, (H / 2 - pose.y) * upp - sl.cy * zz, -D + pose.z * upp); plane.scale.setScalar(s / 1.42 * upp);
    qz.setFromAxisAngle(AZ, pose.head + live * (Math.sin(t * .8) * .018 + mouse.sy * .10)); qy.setFromAxisAngle(AY, pose.yaw - live * mouse.sx * .22); qx.setFromAxisAngle(AX, pose.tilt + bank + br + live * (Math.sin(t * .9) * .05 + mouse.sx * .42));
    plane.quaternion.setFromAxisAngle(AX, pose.el).multiply(qz).multiply(qy).multiply(qx);
    lamps.material.uniforms.dim.value = S.held && S.mode === 'rec' ? 1.5 : .12 + .5 * Math.max(0, Math.sin(t * 2.4)) ** 12; lamps.geometry.attributes.inf.setX(0, s * .16); lamps.geometry.attributes.inf.needsUpdate = true;
    if (st?.slot === 'tri') { Pv.copy(STERN).applyQuaternion(plane.quaternion).multiplyScalar(s / 1.42); tTri.material.uniforms.shift.value.set(pose.x - sl.x + Pv.x - sl.w * .575, -(pose.y - sl.y) + Pv.y + sl.h * .365).multiplyScalar(1 - ss(20, 160, far)); }
  }
  const lab = new T.Vector3();
  function labels() { const s = slots.city, k = names.children; for (let i = 0; i < k.length; i++) { const p = spots[i]; lab.set(p[0], p[1], p[2]).applyMatrix4(s.g.matrixWorld).applyMatrix4(cam.projectionMatrix); const el = k[i], w = el._w ??= el.offsetWidth, x = clamp((lab.x * .5 + .5) * W - s.x - w / 2, 2, s.w - w - 2); el.style.transform = `translate(${x.toFixed(1)}px,${((.5 - lab.y * .5) * HF - M - s.y - (phone() ? 32 : 46)).toFixed(1)}px)`; } }

  // ── ввод ──
  addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; mouse.x = e.clientX / W * 2 - 1; mouse.y = 1 - e.clientY / H * 2; if (S.reduced) once(); }, { passive: true });
  addEventListener('pointerdown', e => { if (e.pointerType === 'touch') touch = [e.clientX / W * 2 - 1, 1 - e.clientY / H * 2]; }, { passive: true });
  addEventListener('click', e => { if (!plane.visible || S.reduced || e.target.closest('a,button,summary,input')) return; if (Math.hypot(e.clientX - pose.x, e.clientY - pose.y) < Math.max(44, pose.s * .55)) barrel = 1; });

  // ── цикл ──
  let raf = 0, step = 16.7, slow = 0, cnt = 0; const loop = now => {
    raf = requestAnimationFrame(loop); let dt = now - last; last = now; if (dt <= 0) return; if (dt > 120) dt = 16.7;       // после паузы продолжаем с того же места
    step += (Math.min(dt, 50) - step) * .25;                                            // случайный длинный кадр растекается по соседним и не виден
    if (cnt++ > 60) { slow += (dt - slow) * .03; if (slow > 21 && cnt > 160) { cnt = 0; slow = 0; if (sky.q > .8) { sky.q *= .8; sky.size(W, H); } else if (cap > 1.25) { cap = 1.25; layout(); } } }
    frame(now, step); };
  const go = () => { cancelAnimationFrame(raf); if (S.manual || document.hidden) return; if (S.reduced) { once(); return; } last = performance.now(); step = 16.7; raf = requestAnimationFrame(loop); };
  let q = 0; const once = () => { if (q || S.manual) return; q = requestAnimationFrame(() => { q = 0; frame(4000, 16, true); }); };
  document.addEventListener('visibilitychange', go);
  if (S.reduced) { addEventListener('scroll', once, { passive: true }); addEventListener('offline', () => { frame(4000, 2000, true); }); addEventListener('online', () => frame(4000, 2000, true)); new MutationObserver(() => { if (!S.manual) frame(4000, 2000, true); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }); document.addEventListener('click', () => setTimeout(once, 30)); document.addEventListener('keydown', () => setTimeout(once, 30)); }
  let rz = 0; const re = () => { if (rz) return; rz = requestAnimationFrame(() => { rz = 0; layout(); if (S.reduced) once(); }); }; S.relayout = () => { layout(); if (S.reduced) once(); };
  new ResizeObserver(re).observe(document.body); addEventListener('resize', re);
  for (const c of [canvas, sky.r.domElement]) c.addEventListener('webglcontextlost', e => { e.preventDefault(); cancelAnimationFrame(raf); document.body.classList.add('nogl'); S.fallback?.(); });
  layout(); frame(0, 0, true); was = null; go();
  // Проверка: ровно один кадр при заданных часах и прокрутке
  window.__step = (ms, y, live) => { S.manual = true; cancelAnimationFrame(raf); if (y !== undefined) scrollTo({ top: y, behavior: 'instant' }); let left = clamp(ms - (S.clock ?? 0), 0, 20000); S.clock = ms; while (left > 0) { S.tick(Math.min(16, left)); left -= 16; } frame(ms, live ? live : 2000, !live); R.getContext().finish(); return { x: pose.x, py: pose.y + scrollY, hd: headS, vis: plane.visible, sky: sky.r.info.render, s: sPos, mode: S.mode, r: S.r, calls: R.info.render.calls, tris: R.info.render.triangles }; };
}
