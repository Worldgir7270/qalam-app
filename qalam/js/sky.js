// Небо и облака на своём холсте. Облака заранее просчитаны как объём (src/clouds.py): в картинках лежит не цвет, а сколько света
// приходит с каждой из шести сторон, поэтому цвет луны и рассвета накладывается здесь. На кадр уходит один вызов рисования.
import * as T from 'three';

// Бесшовный объёмный шум: перевёрнутый Уорли в трёх масштабах даёт кучевые «кочаны»
function noise3D(n = 48) {
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const oct = [4, 8, 16].map(c => { const p = new Float32Array(c * c * c * 3); for (let i = 0; i < p.length; i++) p[i] = rnd(); return [c, p]; });
  const out = new Uint8Array(n * n * n), w = [.62, .26, .12];
  for (let z = 0, o = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, o++) {
    let v = 0;
    for (let k = 0; k < 3; k++) {
      const [c, p] = oct[k], s = c / n, fx = x * s, fy = y * s, fz = z * s, ix = fx | 0, iy = fy | 0, iz = fz | 0; let m = 9;
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let d = -1; d < 2; d++) {
        const i = (((iz + a + c) % c) * c * c + ((iy + b + c) % c) * c + (ix + d + c) % c) * 3;
        const dx = ix + d + p[i] - fx, dy = iy + b + p[i + 1] - fy, dz = iz + a + p[i + 2] - fz, q = dx * dx + dy * dy + dz * dz; if (q < m) m = q;
      }
      v += w[k] * Math.max(0, 1 - Math.sqrt(m));
    }
    out[o] = Math.min(255, v * 300);
  }
  const t = new T.Data3DTexture(out, n, n, n);
  t.format = T.RedFormat; t.minFilter = t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

const VERT = `out vec2 q; void main(){ q = position.xy; gl_Position = vec4(position.xy, 0., 1.); }`;
const HEAD = `precision highp float; precision highp sampler3D; in vec2 q; out vec4 o;
uniform sampler3D N; uniform vec3 ro, sun, lit, shade, hor, drift; uniform mat3 cam; uniform vec2 tanH; uniform float cover, time, mist;
#define MIST mix(shade * 1.5, hor, .45)
vec3 ray(){ return normalize(cam * vec3(q * tanH, -1.)); }`;

const SKY = HEAD + `
uniform vec3 top, mid; uniform float stars, haze, moon, ground, sunI, met;
float h1(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float field(vec3 d, float n, float cut){ vec3 p = d * n, i = floor(p), f = fract(p) - .5; float r = h1(i);
  vec3 j = (vec3(h1(i + 7.), h1(i + 13.), h1(i + 29.)) - .5) * .6; float tw = .72 + .28 * sin(time * (1. + r * 3.) + r * 99.);
  return step(cut, r) * smoothstep(.17, .0, length(f - j)) * tw * (.35 + .65 * h1(i + 3.)); }
void main(){
  vec3 rd = ray(); float y = rd.y;
  vec3 c = mix(mid, top, smoothstep(.04, .55, y)); c = mix(hor, c, smoothstep(-.03, .2, y));
  float mu = dot(rd, sun);
  c += lit * (pow(max(mu, 0.), 5.) * .16 + pow(max(mu, 0.), 40.) * .3 + (1. - moon) * (pow(max(mu, 0.), 160.) * .35 + pow(max(mu, 0.), 900.) * .5)) * sunI;
  float n = texture(N, vec3(rd.xz / (abs(y) + .25) * .22 + time * .002, .4)).r;
  vec3 ax = normalize(vec3(.548, -.55, -.066)); float bd = dot(rd, ax), band = exp(-pow(bd * 4.6, 2.));
  float clear = stars * (1. - haze * .8) * smoothstep(-.02, .22, y);
  if (clear > .01) {
    float s = field(rd, 60., mix(.93, .955, haze)) * 1.2 + field(rd, 130., mix(.93, .965, haze)) * .8 + field(rd, 210., mix(.95, .78, band)) * (.55 + band * .35) * (1. - haze);
    float veil = texture(N, rd * 1.3 + .2).r, lane = texture(N, rd * vec3(2.1) + .55).r;
    vec3 milk = mix(vec3(.16, .30, .46), vec3(.46, .44, .42), exp(-bd * bd * 90.)) * (.35 + veil * veil * 1.3) * (1. - .75 * smoothstep(.42, .75, lane) * exp(-bd * bd * 60.));
    c += clear * (s * mix(vec3(.80, .90, 1.), vec3(1., .93, .82), step(.6, veil)) * 1.3 + (1. - haze) * band * milk * .55);
  }
  c = mix(c, mix(hor, shade * .95 + hor * .18, smoothstep(-.02, -.26, y)), smoothstep(.035, -.035, y));      // дымка в просветах между облаками
  c = mix(c, mix(mid, hor, .55) * 1.12, haze * stars * smoothstep(.25, .9, n) * .75 * smoothstep(.75, .0, y));
  if (met < 1.) { vec2 a = vec2(.05, .30) + vec2(.50, -.14) * met, u = q * tanH / tanH.y * .4142 - a, dr = normalize(vec2(.50, -.14)); float l = dot(u, -dr), w = abs(dot(u, vec2(-dr.y, dr.x))); c += step(0., l) * exp(-l * 9.) * smoothstep(.0035, 0., w) * sin(3.1416 * met) * vec3(.85, .96, 1.) * 1.4; }
  // светило: луна ночью, солнце на рассвете
  vec3 sc = transpose(cam) * sun; vec2 m = (q * tanH - sc.xy / max(-sc.z, .01)) / .0375; float disc = smoothstep(1., .965, length(m)) * step(sc.z, -.1);   // в плоскости экрана, чтобы круг не вытягивался к краю
  float sea = texture(N, vec3(m * .17 + .3, .77)).r; c += moon * vec3(.55, .68, .95) * exp(-max(length(m) - 1., 0.) * .9) * .20 * step(sc.z, -.1);
  c = mix(c, mix(vec3(1.3, 1.26, 1.12), vec3(.93, .96, 1.) * (.70 + .45 * sea) * (1. - .25 * smoothstep(.5, 1., length(m))), moon), disc * smoothstep(-.005, .035, y) * min(1., sunI + moon));
  // земля под облаками: редкие огни дальних посёлков
  if (y < 0. && ground > .01) {
    float d = (ro.y + 15.) / -y; vec3 g = ro + rd * d + drift; float town = smoothstep(.42, .78, texture(N, vec3(g.xz * .012, .9)).r); vec3 e = vec3(.018, .034, .082) + vec3(.13, .10, .055) * town * town;
    for (int i = 0; i < 2; i++) { float fr = i == 0 ? 1.5 : 3.1; vec2 k = g.xz * fr, id = floor(k); vec3 z = vec3(id, 5. + fr); vec2 of = fract(k) - .5 - (vec2(h1(z), h1(z + 9.)) - .5) * .6; float px = d * fr * .0022, sz = max(.035, px);
      float l = step(1. - town * town * .62, h1(z + 21.)) * smoothstep(sz * 2.2, 0., length(of)) * min(1., .05 / sz + .12) * exp(-d * .010); e += mix(vec3(1., .70, .32), vec3(.42, .92, .90), step(.80, h1(z + 40.))) * l * (.5 + .7 * h1(z + 3.)); }
    e = mix(e, hor, 1. - exp(-d * .013));
    c = mix(c, e, ground);
  }
  c = mix(c, MIST, mist * (.90 + .10 * texture(N, vec3(q * .3 + time * .01, time * .02)).r));
  c *= 1. - .2 * dot(q, q) * .5;
  c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 160.;
  o = vec4(c, 1.);
}`;

const V = (x, y, z) => new T.Vector3(x, y, z), C = h => { const n = parseInt(h, 16); return V((n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); };
// Время суток. Цвета заданы сразу экранными.
const NIGHT = { top: C('060b1f'), mid: C('0f1c45'), hor: C('24406e'), lit: C('a9c3ea'), shade: C('101d47'), sun: V(.42, .36, -.83), sunI: .55, moon: 1, stars: 1, ground: 0 };
export const TIMES = {
  night: NIGHT, quiet: { ...NIGHT, sun: V(.3, .95, -.3) },
  deep: { ...NIGHT, sun: V(.62, .5, -.6) },
  land: { ...NIGHT, sun: V(-.44, .17, -.86), lit: C('9db8e6') },
  dawn: { top: C('0a1535'), mid: C('17406a'), hor: C('86a79c'), lit: C('b9d2dd'), shade: C('1a3560'), sun: V(.45, -.06, -.86), sunI: .8, moon: 0, stars: .45, ground: 0 },
  sunrise: { top: C('10265a'), mid: C('2a6289'), hor: C('f0b467'), lit: C('ffc383'), shade: C('30497a'), sun: V(.40, .085, -.91), sunI: 1.1, moon: 0, stars: .08, ground: 0 },
  gold: { top: C('123467'), mid: C('2c6d97'), hor: C('e6c79c'), lit: C('ecd2ad'), shade: C('46658f'), sun: V(.75, .42, -.5), sunI: .8, moon: 0, stars: 0, ground: 0 },
  below: { top: C('060b1f'), mid: C('0b1636'), hor: C('16294f'), lit: C('31456f'), shade: C('0b1533'), sun: V(.4, .8, -.4), sunI: .1, moon: 0, stars: .2, ground: 1 },
};
for (const k in TIMES) TIMES[k].sun = TIMES[k].sun.clone().normalize();


// ── облака ──
const COLS = 4, ROWS = 4, LEN = 124, TOP = [0.643, 0.898, 0.555, 0.812, 0.458, 0.82, 0.462, 0.768, 0.748, 0.912, 0.592, 0.692, 0.483, 0.918, 0.438, 0.792];      // TOP: высота каждого облака в картинке, из src/pack.py
const CV = `precision highp float; in vec3 position; in vec4 cell, inf; in float tall; out vec4 u; out vec2 k; out float dz, k2;
uniform vec3 ro, drift; uniform mat3 cam; uniform vec2 tanH; uniform float cover;
void main(){ float d = mod(inf.y + drift.z, ${LEN}.); dz = d; k2 = 1.; vec3 p = vec3(inf.x + position.x * inf.z, inf.w + position.y * abs(inf.z) * .5208 * tall + (cover - 1.) * 9., -d) - ro;
  vec3 v = transpose(cam) * p; u = vec4(cell.xy + vec2(position.x + .5, position.y) * vec2(${1 / COLS}, ${1 / ROWS}), position.y, cell.z); k = vec2(sign(inf.z), cell.w);
  gl_Position = d < 4. ? vec4(2., 2., 2., 1.) : vec4(v.xy / tanH, -v.z * .5, -v.z); }`;
const CF = `precision highp float; in vec4 u; in vec2 k; in float dz, k2; out vec4 o; uniform sampler2D A, B; uniform vec3 sun, lit, shade, hor; uniform float moon, sunI, mist;
#define MIST mix(shade * 1.5, hor, .45)
void main(){ float bias = mix(1.1, .2, smoothstep(12., 45., dz)); vec4 a = texture(A, u.xy, bias); float al = smoothstep(.02, .96, a.a) * smoothstep(${LEN}., ${LEN - 26}., dz) * smoothstep(4., 9., dz); if (al < .004) discard;
  vec3 b = texture(B, u.xy, bias).rgb; a.rgb *= a.rgb; b *= b; if (k.x < 0.) a.rg = a.gr;
  vec3 s = normalize(sun + vec3(0., .30, 0.)); float back = max(-s.z, 0.);
  float L = max(s.x, 0.) * a.r + max(-s.x, 0.) * a.g + max(s.y, 0.) * a.b * 1.1 + back * b.r * 1.15 + max(s.z, 0.) * b.g;
  float amb = a.b * .62 + b.g * .30 + (a.r + a.g) * .10;
  vec3 c = lit * L * mix(1.55, 1.45, moon) * k.y + (shade * mix(1.25, .80, moon) + hor * mix(.20, .14, moon)) * amb; c = 1. - exp(-c * 1.25);
  vec3 low = mix(shade * .95 + hor * .18, hor * .96, 1. - exp(-dz * .012)); float v = u.z * k2; c = mix(low, c, smoothstep(.06, .52, v) * .92 + .08); al *= smoothstep(.02, .30, v);        // подножие тонет в дымке
  c = mix(hor * .96, c, exp(-max(dz - 16., 0.) * .021)); c = mix(c, MIST, mist);
  o = vec4(c * al, al); }`;

function field(top) {
  let seed = 4242; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, c = [];
  // Крупный рельеф поля: где-то гряды, где-то ровная дымка. По длине узор замкнут, шва при полёте нет
  const q = 2 * Math.PI / LEN, hill = (x, z) => .5 + .5 * Math.sin(x * .061 + Math.sin(z * q * 2) * 1.3) * Math.cos(z * q * 3 + x * .037 + 1.1), DZ = LEN / 36;
  for (let r = 0; r < 36; r++) for (let x = -126; x < 126; x += 9.2) {
    const X = x + rnd() * 9.2 + (r & 1) * 4.6, z = (r + rnd()) * DZ, H = hill(X, z), t = rnd(), big = t > .90 && H > .45, w = big ? 17 + rnd() * 7 : 11 + rnd() * 8;
    if (H < .22 && t < .55) continue;
    c.push([X, z, w * (rnd() < .5 ? -1 : 1), -5.2 + H * 1.5 + rnd() * .5 - (big ? .9 : 0), rnd() * COLS * ROWS | 0, .84 + rnd() * .3, big ? .95 : .46 + .34 * H + rnd() * .12]);
  }
  c.sort((a, b) => b[1] - a[1]); const n = c.length, P = [], K = [], C = [], I = [], X = [];
  for (let r = 0; r < 2; r++) c.forEach(([x, z, w, y, id, k, tl]) => { const b = P.length / 3, t = Math.min(1, top[id] + .02);
    for (const [px, py] of [[-.5, 0], [.5, 0], [-.5, t], [.5, t]]) { P.push(px, py, 0); K.push(tl); C.push(id % COLS / COLS, 1 - ((id / COLS | 0) + 1) / ROWS, id, k); I.push(x, z, w, y); } X.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); });
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('tall', new T.Float32BufferAttribute(K, 1)); g.setAttribute('cell', new T.Float32BufferAttribute(C, 4)); g.setAttribute('inf', new T.Float32BufferAttribute(I, 4)); g.setIndex(X);
  return { g, n, z: c.map(q => q[1]) };
}

export class Sky {
  constructor(canvas) {
    const r = this.r = new T.WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' }); r.autoClear = false; this.q = 1.5;
    const u = this.u = { N: { value: noise3D() }, ro: { value: V(0, 3, 0) }, cam: { value: new T.Matrix3() }, tanH: { value: new T.Vector2() }, drift: { value: V(0, 0, 0) }, time: { value: 0 }, cover: { value: 1 }, mist: { value: 0 }, haze: { value: 1 }, met: { value: 2 }, A: { value: null }, B: { value: null } };
    for (const k in NIGHT) u[k] = { value: NIGHT[k].isVector3 ? NIGHT[k].clone() : NIGHT[k] };
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.scene = new T.Scene(); this.cam = new T.Camera(); this.e = new T.Euler(0, 0, 0, 'YXZ'); this.m = new T.Matrix4();
    this.scene.add(this.back = new T.Mesh(g, new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: 'in vec3 position;' + VERT, fragmentShader: SKY, uniforms: u, depthTest: false, depthWrite: false }))); this.back.frustumCulled = false;
  }
  async load(small) {
    const l = new T.TextureLoader(), s = small ? '-s' : '', [a, b] = await Promise.all([l.loadAsync(`clouds/a${s}.webp`), l.loadAsync(`clouds/b${s}.webp`)]);
    for (const t of [a, b]) { t.colorSpace = T.NoColorSpace; t.minFilter = T.LinearMipmapLinearFilter; t.wrapS = t.wrapT = T.ClampToEdgeWrapping; this.r.initTexture(t); }
    this.u.A.value = a; this.u.B.value = b; const f = this.f = field(TOP);
    this.c = new T.Mesh(f.g, new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: CV, fragmentShader: CF, uniforms: this.u, depthTest: false, depthWrite: false, transparent: true, side: T.DoubleSide, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor }));
    this.c.frustumCulled = false; this.c.renderOrder = 1; this.scene.add(this.c);
  }
  size(w, h) { this.w = w; this.h = h; this.asp = w / h; this.r.setPixelRatio(Math.min(devicePixelRatio || 1, this.q)); this.r.setSize(w, h, false); }
  time(a, b, k) { for (const n in NIGHT) { const u = this.u[n]; if (u.value.isVector3) u.value.lerpVectors(a[n], b[n], k); else u.value = a[n] + (b[n] - a[n]) * k; } this.u.sun.value.normalize(); }
  look(y, pitch, yaw, roll, fov) { this.u.ro.value.set(0, y, 0); this.e.set(pitch, yaw, roll); this.u.cam.value.setFromMatrix4(this.m.makeRotationFromEuler(this.e)); const t = Math.tan(fov / 2); this.u.tanH.value.set(t * this.asp, t); }
  draw() {
    const D = ((-this.u.drift.value.z % LEN) + LEN) % LEN, z = this.f.z; let a = 0, b = z.length; while (a < b) { const m = a + b >> 1; if (z[m] >= D) a = m + 1; else b = m; }
    this.f.g.setDrawRange(a * 6, this.f.n * 6); this.c.visible = this.u.ground.value < .98; this.r.render(this.scene, this.cam);   // от дальних к ближним
  }
}
