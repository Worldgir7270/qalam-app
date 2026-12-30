import * as THREE from 'three';
import { UZ, X } from './i18n.js';
import { Ink } from './ink.js';
import { Route, layout, measure } from './route.js';
import { Pen, Voice, environment, slab, PEN_LENGTH } from './pen.js';
import { surface } from './surface.js';
import { live } from './live.js';

const $ = i => document.getElementById(i), all = s => [...document.querySelectorAll(s)], root = document.documentElement;
const still = root.classList.contains('still'), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ease = t => t * t * (3 - 2 * t);
const PHRASES = ['Ertaga soat oʻnda uchrashamiz. Договор готов, осталось только подписать. Kechikmang, iltimos.', 'Добрый день! Отправляю смету на проверку. Посмотрите её, пожалуйста, до пятницы.', 'Bugungi ishlar: mijozga qoʻngʻiroq qilish, hisobotni tugatish, ertangi uchrashuvga tayyorlanish.'];
const SCRIPTS = ['Choyxonada gʻoyamizni muhokama qildik. Oʻylab koʻring, shoshilmang.', 'Çoyxonada ğoyamizni muhokama qildik. Öylab köring, şoşilmang.', 'Чойхонада ғоямизни муҳокама қилдик. Ўйлаб кўринг, шошилманг.'];
const WORDS = ['Oʻylab koʻring', 'Öylab köring', 'Ўйлаб кўринг'];
let L = 'ru', gl = null; const talk = live();

/* ───────── Пример диктовки: состояние клавиши ───────── */
const demo = { n: 0, mode: '', t0: 0, tapped: false, head: 0, total: 1, w: 0, auto: false, rest: 0, amp: 0 };
const label = () => { const x = X[L], r = demo.mode === 'rec' && !demo.auto; $('kt').textContent = r ? x.talk : x.key; $('hint').textContent = r ? (demo.tapped ? x.tap : x.rec) : x.hint; };
const setMode = m => { demo.mode = m; $('top').classList.toggle('rec', m === 'rec' && !demo.auto); label(); };
const now = () => gl ? gl.clock : performance.now();
function begin(auto = false) {
  if (demo.mode === 'rec') return; if (!auto) demo.n = (demo.n + 1) % PHRASES.length;
  Object.assign(demo, { auto, head: 0, tapped: false, t0: performance.now(), rest: 0 }); $('out').textContent = ''; gl?.phrase(); setMode('rec');
  if (!gl) typeFallback();
}
function finish() { if (demo.mode !== 'rec') return; setMode('work'); if (!gl) { clearInterval(tf); $('out').textContent = PHRASES[demo.n]; setMode(''); } }
let tf = 0; function typeFallback() { let p = 0; const t = PHRASES[demo.n]; clearInterval(tf); tf = setInterval(() => { p = Math.min(t.length, p + 1.7); $('out').textContent = t.slice(0, p | 0); }, 55); }
function down() { if (demo.mode === 'rec' && demo.auto) { demo.mode = ''; return begin(); } if (demo.mode === 'rec' && demo.tapped) finish(); else begin(); }
function up() { if (demo.mode !== 'rec' || demo.tapped || demo.auto) return; if (performance.now() - demo.t0 < 350) { demo.tapped = true; label(); } else finish(); }
function cancel() { if (demo.mode === 'rec') { clearInterval(tf); demo.head = 0; $('out').textContent = ''; setMode(''); } gl?.wipe(); }
const key = $('key'), mine = e => e.code === 'AltRight' || (e.target === key && (e.code === 'Space' || e.code === 'Enter'));
key.addEventListener('pointerdown', e => { if (e.button) return; try { key.setPointerCapture(e.pointerId); } catch {} down(); });
for (const n of ['pointerup', 'pointercancel']) key.addEventListener(n, up);
key.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => { if (e.code === 'Escape') return cancel(); if (!mine(e)) return; e.preventDefault(); if (e.repeat) return; if (e.code === 'AltRight' && talk.on) talk.down(); else down(); });
addEventListener('keyup', e => { if (mine(e)) { e.preventDefault(); talk.up(); up(); } });
addEventListener('blur', () => { if (!demo.auto) finish(); });

/* ───────── Видео: файл загружается только по нажатию ───────── */
const CLIPS = { use: { ru: '1:24', uz: '1:19' }, install: { ru: '1:35', uz: '1:25' } };
const parts = f => ({ v: f.querySelector('video'), b: f.querySelector('button'), e: f.querySelector('.verr') });
function videos(l) { all('.vid').forEach(f => { const { v, b, e } = parts(f), k = f.dataset.v; v.pause(); v.controls = false; v.removeAttribute('src'); v.load(); v.poster = `video/${k}-${l}.jpg`; [v, b].forEach(q => q.setAttribute('aria-label', X[l].vname[k])); b.hidden = false; e.hidden = true; b.querySelector('em').textContent = CLIPS[k][l]; }); }
all('.vid').forEach(f => {
  const { v, b, e } = parts(f), k = f.dataset.v;
  b.addEventListener('click', () => { e.hidden = true; v.src = `video/${k}-${L}.mp4`; v.controls = true; b.hidden = true; v.focus({ preventScroll: true }); v.play().catch(() => {}); });
  v.addEventListener('play', () => all('.vid video').forEach(o => o !== v && o.pause()));
  v.addEventListener('error', () => { if (!v.getAttribute('src')) return; v.controls = false; b.hidden = false; e.textContent = X[L].verr; e.hidden = false; });
});

/* ───────── Закреплённая шапка: видна между первым экраном и финалом ───────── */
{ const bar = $('bar'), seen = new Set(), io = new IntersectionObserver(es => { es.forEach(e => e.isIntersecting ? seen.add(e.target) : seen.delete(e.target)); const on = !seen.size; bar.classList.toggle('on', on); bar.inert = !on; }); io.observe(document.querySelector('#top nav')); io.observe(document.querySelector('#top .btn')); io.observe($('dl')); }

/* ───────── Язык и алфавит ───────── */
const RU = {}; all('[data-t]').forEach(e => RU[e.dataset.t] = e.textContent);
let script = -1;
function setScript(i) { if (i === script) return; script = i; all('#seg button').forEach((b, j) => b.setAttribute('aria-pressed', j === i)); $('scr').textContent = SCRIPTS[i]; }
$('again').addEventListener('click', () => gl?.replay());
all('#seg button').forEach((b, i) => b.addEventListener('click', () => { setScript(i); gl?.script(i); }));
function lang(l) {
  L = l; root.lang = l; document.title = X[l].title; const d = l === 'uz' ? UZ : RU;
  all('[data-t]').forEach(e => e.textContent = d[e.dataset.t]); all('.lang button').forEach(b => b.setAttribute('aria-pressed', b.dataset.l === l));
  $('shot').src = `settings-${l}.webp`; $('shot').alt = X[l].alt;
  $('qa').replaceChildren(...X[l].qa.map(([q, a], i) => { const e = document.createElement('details'), s = document.createElement('summary'), p = document.createElement('p'); s.textContent = q; p.textContent = a; e.open = !i; e.append(s, p); return e; }));
  videos(l); talk.lang(l); label(); try { localStorage.setItem('qalam-lang', l); } catch {} gl?.relayout();
}
all('.lang button').forEach(b => b.addEventListener('click', () => lang(b.dataset.l)));

/* ───────── Сцена ───────── */
function createScene() {
  const OV = 120, renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.setClearColor('#101B3D'); renderer.sortObjects = true;
  const canvas = renderer.domElement, stage = $('stage'); stage.append(canvas);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 50, 6000); scene.environment = environment(renderer);
  const keyL = new THREE.DirectionalLight('#fff6ea', 2.1); keyL.position.set(-.55, .75, 1); const rim = new THREE.DirectionalLight('#2CC9C0', 2.2); rim.position.set(1, -.5, -.25); scene.add(keyL, rim);
  const surf = surface(), ink = new Ink(9000), words = new Ink(6000, { wet: 130 }), doodle = new Ink(2600);
  const pen = new Pen(), voice = new Voice(); scene.add(surf, ink.mesh, words.mesh, doodle.mesh, pen.group, pen.halo, voice.mesh); words.mesh.renderOrder = 2; doodle.mesh.renderOrder = 2;
  ink.u.uWet.value = 110; doodle.u.uWet.value = 1;
  const capTif = new THREE.MeshPhysicalMaterial({ color: '#2CC9C0', roughness: .42, clearcoat: .5, clearcoatRoughness: .3, envMapIntensity: .75 }), capWhite = new THREE.MeshPhysicalMaterial({ color: '#f3f5fa', roughness: .5, clearcoat: .3, envMapIntensity: .8 }), glass = new THREE.MeshPhysicalMaterial({ color: '#0d1738', roughness: .5, clearcoat: .55, clearcoatRoughness: .22, envMapIntensity: .55 }), alu = new THREE.MeshStandardMaterial({ color: '#c9cfdd', roughness: .34, metalness: .75 });
  const slabs = [];                 // {mesh, box, h, r}
  let W, H, D, S = 0, V = 0, dpr = 1, route, demoRoute, vEnd = 1e9, edge = [0, 0, 0, 0], phone = false, hovers = [];
  const T = { x: 0, y: 0, z: 0 }, Q = { x: 0, y: 0, z: 0 }, P = { az: 0, el: 0, R: 60, roll: 0, z: 0, v: 0 }, P2 = { ...P };
  const tip = new THREE.Vector3(), end = new THREE.Vector3(), axis = new THREE.Vector3(), dirv = new THREE.Vector3(), fx = new THREE.Vector3(), fz = new THREE.Vector3(), basis = new THREE.Matrix4(), mean = { x: 0, y: 0 };
  const ptr = { x: 0, y: 0, sx: 0, sy: 0, wx: 0, wy: 0 }; const api = { clock: 0 };
  let spin = 0, dotT = -1, awake = 0, running = false, manual = false, last = 0, heavy = 0, frames = 0;

  function box(el, g = 0) {
    const r = el.getBoundingClientRect(), y = r.top + scrollY;
    return { x: r.left - g, y: y - g, w: r.width + 2 * g, h: r.height + 2 * g, r: r.right + g, b: y + r.height + g, cx: r.left + r.width / 2, cy: y + r.height / 2 };
  }
  function addSlab(el, g, h, r, mat, shift = 0, hgt = 0) {
    const b = el.x !== undefined ? el : box(el, g), m = slab(b.w, hgt || b.h, r, h, Math.min(h * .45, 7), mat); m.position.set(b.cx, -(b.cy + shift), 0); scene.add(m); slabs.push({ m, b: [b.cx, b.cy + shift, b.w / 2, (hgt || b.h) / 2], h, r }); return slabs.at(-1);
  }

  function build() {
    W = root.clientWidth; H = innerHeight; phone = W <= 820; D = Math.max(1200, H * 1.75);
    dpr = Math.min(devicePixelRatio || 1, phone ? 1.5 : 2); renderer.setPixelRatio(dpr); renderer.setSize(W, H + 2 * OV); cam.aspect = W / (H + 2 * OV); cam.fov = 2 * Math.atan((H + 2 * OV) / 2 / D) * 180 / Math.PI; cam.updateProjectionMatrix();
    for (const s of slabs) { scene.remove(s.m); s.m.geometry.dispose(); } slabs.length = 0; ink.clear();
    const u = surf.u; u.uW.value = W;
    const lip = box($('try')).y, ve = box($('vend')); edge = [lip - W * .317 / 3 - 60 + 14, ve.y + 10, ve.b - 40, phone ? 74 : 150]; u.uEdge.value.set(...edge);
    api.hero = addSlab($('key'), 0, 17, 18, capTif); api.hk = addSlab($('hkey'), 0, 20, phone ? 14 : 18, capWhite);
    const mb = box($('mac')); addSlab($('mac'), 0, 12, 22, glass); addSlab({ ...mb, w: mb.w + (phone ? 18 : 56), cy: mb.b + 9 }, 0, 9, 8, alu, 0, 15);
    plan(); ink.touch(); phrase(); settle(); awake = 60;
  }

  /* ───────── Маршрут ───────── */
  function plan() {
    const r = route = new Route(ink), h = .6 * H, big = phone ? clamp(W * .069, 25, 46) : clamp(W * .055, 48, 88), mid = phone ? clamp(W * .049, 18, 32) : clamp(W * .03, 34, 50), small = phone ? 13 : clamp(W * .021, 24, 34), e = phone ? 9 : 40;
    r.w = phone ? 2.3 : 3.7; api.big = big;
    const hold = o => r.pose(o);
    // Сцена: часть маршрута, которая проигрывается сама, когда её место показалось на экране. y — где это место, T — секунды
    scenes = []; let from = 0; const cut = (id, y, T) => { let q = scenes.at(-1); if (q?.id !== id) scenes.push(q = { id, k0: from, s: y - .82 * H, legs: [] }); q.legs.push({ k: r.K, T }); from = r.K; };
    const mid_ = b => b.y + Math.min(b.h * .55, .3 * H);
    const right = { az: 18, el: 34 }, left = { az: 165, el: 34 };
    // Первый экран → край листа
    const rest = box($('rest')), use = box($('use')), hero = box($('top')); r.start(rest.cx, rest.cy); r.pose({ az: 44, el: 34, R: big, roll: 0, z: 0, v: .5 });
    const s1 = box($('s1'), phone ? 14 : 30), s2 = box($('s2'), phone ? 14 : 30), s3 = box($('s3')), s4 = box($('s4'), phone ? 14 : 28);
    if (phone) { r.via([rest.cx + 60, rest.cy + 26], [W - 14, rest.cy + 90], [W - 9, hero.b - 70], [W - 30, hero.b + 40], [W * .55, hero.b + 90], [W * .42, hero.b + 50], [W * .62, hero.b + 26], [W - 16, hero.b + 120]); }
    else r.via([rest.cx - 34, rest.cy + 120], [rest.cx + 16, hero.b + 10], [W * .43, hero.b + 120], [W * .3, hero.b + 90], [W * .38, hero.b + 30], [W * .56, hero.b + 150]);
    r.pose({ az: 35, R: big, v: .15 }); cut('lip', .94 * H);
    r.into(); if (phone) r.via([W - e, use.y + 120], [W - e, s1.y - 60], [s1.r, s1.y + 26]); else r.via([W * .8, use.y + 70], [s1.r + 30, use.y + 260], [s1.r + 6, s1.y - 70], [s1.r, s1.y + 26]);
    hold({ ...right, R: mid, v: 0 }, .6); r.dir(0, 1).around(s1, 1, 26, true); cut('s1', mid_(s1));
    const L1 = phone ? 6 : Math.min(78, W - 16 - s1.r);
    // переход к письму
    if (phone) { r.via([W - 6, s1.y + 40], [W - 8, s1.b + 60]); r.pose(right); r.into().via([W - 8, s2.y - 60], [s2.r, s2.y + 24]); r.dir(0, 1).around(s2, 1, 10); cut('s2', mid_(s2)); r.via([W - 6, s2.y + 40], [W - 8, s2.b + 60]); }
    else { r.via([s1.r + L1, s1.y + 40], [s1.r + 20, s1.b + 50], [W * .62, (s1.b + s2.y) / 2 + 16]); r.pose({ az: 6, el: 40 }); r.via([s2.x + 90, (s1.b + s2.y) / 2 + 24]); r.pose({}); r.into().via([s2.x, s2.y + 24]); r.pose({ ...left, roll: 100 }); r.dir(0, 1).around(s2, -1, 8); cut('s2', mid_(s2)); r.via([s2.x - L1, s2.y + 40], [s2.x - 14, s2.b + 50], [W * .38, (s2.b + s3.y) / 2 + 16]); r.pose({ az: 174, el: 40 }); r.via([W * .5, (s2.b + s3.y) / 2 + 24]); r.pose({}); }
    // заметки: три галочки
    all('#s3 li').forEach((li, i) => { const b = box(li), x = b.x + (phone ? 12 : 16), y = b.cy; if (i || phone) r.lift(x - 13, y - 1, 30); else r.into(.8, .6).via([x - 13, y - 1]); r.pose(phone ? right : { az: 158, el: 38, R: mid }); r.line([[x - 1, y + 13], [x + 25, y - 19]]); });
    if (phone) r.lift(W - 8, s3.b + 26, 50); cut('s3', mid_(s3));
    // запрос
    if (phone) { r.pose(right); r.into().via([W - 8, s4.y - 50], [s4.r, s4.y + 30]); r.dir(0, 1).around(s4, 1, 30); }
    else { r.lift(s3.x - 60, s3.b + 20, 60); r.dir(-.3, 1).into().via([W * .5, s3.b + 70], [s4.x + 90, s4.y - 80], [s4.x, s4.y + 34]); r.pose({ ...left, roll: 40 }); r.dir(0, 1).around(s4, -1, 34); }
    const sb = box(document.querySelector('#s4 .send')); r.lift(sb.cx + 27, sb.cy, 40); r.pose({ az: phone ? 20 : -38, el: 40 }); r.arc(sb.cx, sb.cy, 27, 0, Math.PI * 2.12); r.pose({}); r.mark('use'); cut('s4', mid_(s4));
    // перелёт: перо разворачивается у самой камеры
    const fly = box($('fly')), hk = box($('hkey')), how = box($('how')), room = box($('room1'));
    r.lift(W * .62, fly.y + fly.h * .3, 120, 200); r.pose({ az: 118, el: 24, R: big * 1.5, roll: 220 });
    r.lift(W * .5, fly.y + fly.h * .75, 60, 200); r.pose({ az: 60, el: 30, R: big * 1.35, roll: 330 });
    r.lift(hk.cx, hk.cy - hk.h * .1, 90, 160); r.p[r.p.length - 2] = 20; r.pose({ az: 34, el: 40, R: mid * 1.12, roll: 360 }); cut('how', mid_(room), .8);
    // одна клавиша: нажатие → волна → строка
    r.mark('press'); r.p.push(r.x, r.y, 20, r.K += 40); r.p.push(r.x, r.y, 13, r.K += 30); cut('how', 0, .22);
    const text = L === 'uz' ? UZ.s3x : RU.s3x, x0 = phone ? room.x + 4 : hk.r + 46, avail = room.r - x0 - 6;
    let size = Math.min(phone ? 30 : 74, avail / measure(text)); if (phone) size = Math.min(27, size * 2); const probe = layout(text, { size, max: avail });
    const by = phone ? hk.b + 84 : hk.cy + size * .5, ly = layout(text, { x: x0, y: by, size, max: avail, lead: phone ? Math.min(3.6, Math.max(2.3, (room.b - by - size * .8) / size / Math.max(1, probe.lines - 1))) : 2.6 }), amp = phone ? Math.min(34, room.h * .11) : Math.min(room.h * .34, 92);
    if (phone) r.lift(x0, by - size * .5, 40); else { r.lift(hk.r + 3, hk.cy, 26); r.dir(1, 0).via([(hk.r + x0) / 2, hk.cy], [x0, by - size * .5]); } r.pose({ az: 30, v: 1 }); 
    const wy = (x, y) => { const q = (x - x0) / (phone ? .5 : 1); return y - size * .5 - amp * Math.sin(q * .118) * (.16 + .84 * Math.abs(Math.sin(q * .0135 + .5) * Math.sin(q * .0061 + 1.1))) * (.72 + .28 * Math.sin(q * .043)); };
    let li = 0; const G = ly.glyphs;
    r.write([ly, ly], { w: size * .088, group: 1, lineW: avail + 200, wave: (g, i, N) => {
      if (g.line !== li) { li = g.line; r.lift(g.x0 - 4, wy(g.x0 - 4, g.y), 40); }
      const b = G[i + 1] && G[i + 1].line === g.line ? (g.x1 + G[i + 1].x0) / 2 : g.x1 + 12, a = r.x, pts = []; const k0 = r.K; let px = r.x, py = r.y;
      const M = 4; for (let j = 0; j <= N * M; j++) { const x = a + (b - a) * j / (N * M), y = wy(x, g.y), d = Math.hypot(x - px, y - py); r.K += d * .75 + .01; r.p.push(x, y, 0, r.K); px = x; py = y; if (j % M === 0) pts.push([x, y]); } r.x = px; r.y = py; return { pts, k0, k1: r.K };
    } });
    cut('how', 0, phone ? 1.5 : 1.7); r.pose({ az: 30, v: 1 }); r.p.push(r.x, r.y, 10, r.K += 60); r.pose({ az: 24, el: 42, v: 0 }); r.mark('release'); cut('how', 0, .2); r.fronts.length = 0;
    const rows = n => Array.from({ length: n.lines }, (_, i) => { const g = n.glyphs.filter(q => q.line === i); return [g[0].x0, g.at(-1).x1, g[0].y]; });
    r.sweep('how', rows(ly), avail + 200, size * .5, phone ? 110 : 190); r.pose({}); const dot = G.at(-1); if (phone) r.lift(W - 12, dot.y - size * .2, 30); else r.lift(dot.x0 + size * .7, dot.y + size * .1, 30); r.mark('how'); from = r.K;
    // три алфавита
    const rm2 = box($('room2')), abc = box($('abc')), mx = Math.max(...WORDS.map(w => measure(w))), two = phone;
    const mw = two ? Math.max(...WORDS.flatMap(w => w.split(' ').map(measure))) : mx, sz = Math.min(rm2.w * .97 / mw, rm2.h / (two ? 5.7 : 2.9)), max = two ? mw * sz * 1.02 : 1e6, top = rm2.cy + (two ? -sz * .8 : sz * .55);
    const lays = WORDS.map(w => layout(w, { x: rm2.x + (two ? 0 : 4), y: top, size: sz, max, lead: 2.75 })), lw = rm2.w + 400; api.word = lays; api.sz = sz;
    r.pose({ az: 62, el: 30, R: mid * 1.2, roll: 420 }); r.lift(lays[0].glyphs[0].x0 + sz * .8, abc.y - H * .12, 130, 160); r.lift(lays[0].glyphs[0].x0 + sz * .7, top - sz * 1.4, 50); r.pose({ az: 44, el: 36, R: mid * 1.12, roll: 360 });
    r.write(lays, { w: sz * .082, group: 2, lineW: lw, lift: 16, seg: 30 }); r.pose({ az: 24, el: 44, R: mid }); r.mark('w0'); r.lift(r.x + sz * .5, r.y - sz * .8, 40); r.mark('abc'); cut('abc', mid_(rm2), 1.9);
    r.sweep('a1', rows(lays[0]), lw, sz * .6, phone ? 110 : 190); r.mark('w1'); r.sweep('a2', rows(lays[1]), lw, sz * .6, phone ? 110 : 190); r.mark('w2'); from = r.K; r.pose({});
    // приватность: замкнутый контур
    const c = box($('mac'), phone ? 12 : 44); c.h += phone ? 26 : 22; c.b = c.y + c.h; const pr = box($('privacy'));
    const cs = c.x + c.w * (phone ? .84 : .62), ca = phone ? 20 : 58; r.lift(cs, c.y - (phone ? 40 : 120), 140, 160); r.pose({ az: ca, el: 36, R: mid * 1.15, roll: 300 }); r.lift(cs, c.y, 20);
    const q = phone ? 30 : 58, kw = r.w; r.w = phone ? 3.4 : 5.2; const co = (x, y, a) => r.arc(x, y, q, a, a + Math.PI / 2);
    r.line([[c.r - q, c.y]]); co(c.r - q, c.y + q, -Math.PI / 2); r.line([[c.r, c.y + c.h * .4]]); r.pose({ az: 24 }); r.line([[c.r, c.b - q]]); co(c.r - q, c.b - q, 0); r.pose({ az: -28, el: 40 }); r.line([[c.x + q, c.b]]); co(c.x + q, c.b - q, Math.PI / 2); r.pose({ az: 150, el: 42 }); r.line([[c.x, c.y + q]]); co(c.x + q, c.y + q, Math.PI); r.line([[cs + 1, c.y]]); r.pose({ az: ca, el: 36 }); r.w = kw; r.mark('closed'); cut('privacy', mid_(c)); r.lift(W + 90, c.cy, 90); r.pose({}); cut('privacy', 0, .6);
    // языки
    const sh = box($('shot'), phone ? 10 : 26), n6 = box($('n67')); 
    if (phone) { r.lift(W - 8, sh.y - 130, 60); r.pose({ ...right, R: mid }); r.into().via([W - 5, sh.y - 60], [sh.r, sh.y + 26]); } else { r.lift(c.r - 30, c.b + 90, 120); r.pose({ az: 40, R: mid, roll: 360 }); r.into().via([c.r + 10, c.b + 160], [sh.r + 20, sh.y - 60], [sh.r, sh.y + 30]); r.pose({ ...right }); }
    r.dir(0, 1).around(sh, 1, phone ? 22 : 30); r.via([Math.min(W - 6, sh.r + 30), sh.y - 26]); r.mark('shot'); cut('shot', mid_(sh));
    const ns = n6.h / 1.62, nl = layout('67', { x: n6.x + (phone ? 4 : 10), y: n6.b - ns * .08, size: ns }); r.lift(W + 80, sh.cy, 60); r.pose({}); r.hop(-90, n6.cy); r.pose({ az: 158, el: 34, R: mid * 1.15 }); r.lift(nl.glyphs[0].strokes[0][0][0] - 20, nl.glyphs[0].strokes[0][0][1] - 30, 60); r.pose({ az: 58 }); r.write([nl], { w: ns * .072, dry: 1, lift: 26 }); r.pose({ az: 58 }); cut('n67', mid_(n6), 1.5); r.lift(W + 90, n6.cy + 40, 140); r.pose({ az: 30 }); cut('n67', 0, .6);
    // чистый лист, вопросы, остриё
    const ve = box($('vend')), faq = box($('faq')), qa = box($('qa'));
    const cx = W / 2, ty = edge[2]; 
    if (phone) { r.lift(W - 9, faq.y + 10, 90); r.pose({ ...right, R: small }); r.via([W - 7, faq.y + 90], [W - 6, faq.b - 60], [W - 24, faq.b + 20], [cx + 30, ty - 90], [cx, ty - 16]); r.pose({ az: 60, el: 34, R: mid }); }
    else { const x = (box(document.querySelector('#faq h2')).x + qa.x) / 2 - 30; r.lift(x, faq.y + 190, 100); r.pose({ az: 128, el: 52, R: small * 1.15 }); r.via([x + 18, faq.y + 260], [x - 16, faq.y + 340], [x + 16, faq.y + 430], [x, qa.b + 60]); cut('faq', faq.y + .4 * H); r.pose({ az: 128, el: 50 }); r.via([cx - 90, ty - 190], [cx - 8, ty - 90], [cx, ty - 18]); r.pose({ az: 58, el: 34, R: mid * 1.2, roll: 400 }); }
    r.mark('tip'); cut(phone ? 'faq' : 'tip', phone ? faq.y + .4 * H : ve.y + .2 * H); api.tops = Object.fromEntries(['use', 'how', 'abc', 'privacy', 'langs', 'faq', 'start'].map(i => [i, box($(i)).y]));
    // лист-карандаш ведёт строку к кнопке
    const dl = box($('dl'), phone ? 11 : 15), dt = box($('dot')), st = box(document.querySelector('.fin h2'));
    if (phone) { r.dir(0, 1).into().via([cx + 6, ty + 40], [W - 14, st.y - 6], [W - 7, st.y + 60], [W - 7, dl.y - 50], [dl.r, dl.y + 34]); r.pose({ ...right, R: mid }); r.dir(0, 1).around(dl, 1, 26); r.via([W - 6, dl.y + 50], [W - 7, dl.b + 100], [W * .66, (dl.b + dt.cy) / 2 + 30], [dt.cx, dt.cy]); }
    else { r.dir(0, 1).into(-1, 0).via([cx + 6, ty + 60], [Math.max(cx + 40, st.r - 0) , st.y + 80], [W * .52, dl.y - 70], [dl.r + 70, dl.y]); r.pose({ az: 40, el: 34, R: mid * 1.2 }); const q = 32, a = (x, y, t) => r.arc(x, y, q, t, t - Math.PI / 2); r.line([[dl.x + q, dl.y]]); a(dl.x + q, dl.y + q, -Math.PI / 2); r.line([[dl.x, dl.b - q]]); a(dl.x + q, dl.b - q, Math.PI); r.line([[dl.r - q, dl.b]]); a(dl.r - q, dl.b - q, Math.PI / 2); r.line([[dl.r, dl.y + 6]]); r.dir(0, -1).via([dl.r + 34, dl.y - 32], [dl.r + 76, dl.y + 26], [W * .44, dl.b + 46], [dt.cx - 90, dt.cy + 34], [dt.cx, dt.cy]); }
    r.pose({ az: 57, el: 38, R: phone ? big * 1.08 : big * 1.12, roll: 360, v: phone ? 0 : .3 }); api.dot = [dt.cx, dt.cy]; const w = r.w; r.w = phone ? 6 : 10; r.step(dt.cx + .5, dt.cy); r.w = w; r.mark('dot'); cut('start', mid_(dl), 2.1);
    const maxS = document.documentElement.scrollHeight - H; { let m = 0; for (const q of scenes) q.s = m = Math.max(m, Math.min(maxS - 8, q.s)); } r.done();
    ink.u.uSoft.value = phone ? 110 : 190; surf.u.uDot.value.set(dt.cx, dt.cy, phone ? 90 : 170, -1); dotT = -1;
  }

  /* ───────── Фраза на первом экране ───────── */
  function phrase() {
    words.clear(); const b = box($('band')), r = demoRoute = new Route(words), room = Math.max(b.h, phone ? 150 : 170), t = PHRASES[demo.n]; let size = phone ? clamp(W * .037, 13, 25) : clamp(W * .0168, 16, 25), l;
    for (;;) { l = layout(t, { x: b.x + 3, y: b.y + size * 1.7, size, max: b.w - 8, lead: phone ? 2.35 : 2.55 }); if (l.height + size * 2.3 <= room || size < 10) break; size *= .96; }
    r.start(l.glyphs[0].x0, l.glyphs[0].y - size); r.w = 1; r.write([l], { w: Math.max(phone ? 1.25 : 1.5, size * .088), dry: 2, lift: 7, skip: 2 }); demo.total = r.K; r.done(); words.touch(); words.u.uWet.value = phone ? 60 : 120;
    if (demo.mode !== 'rec') demo.head = demo.total; awake = 60;
  }

  /* ───────── След за мышью ───────── */
  let dn = 0, dcount = 0;
  function stroke(x0, y0, x1, y1, w0, w1, born) { const s = [x0, y0, x1, y1]; doodle.seg(s, s, s, 0, .001, w0, w1, 0, 0, 0, born, dn); for (const k in doodle.a) { doodle.a[k].addUpdateRange(dn * 4, 4); doodle.a[k].needsUpdate = true; } dn = (dn + 1) % doodle.max; dcount = Math.min(doodle.max, dcount + 1); doodle.geo.instanceCount = dcount; awake = Math.max(awake, 90); }
  function wipe() { dn = dcount = 0; doodle.geo.instanceCount = 0; awake = 30; }
  const blank = t => !(t instanceof Element) || !t.closest('a,button,summary,details,h1,h2,h3,p,dl,li,ol,img,.sample,.mac,nav,.win,.vid');
  const page = e => { ptr.wx = e.clientX; ptr.wy = scrollY + e.clientY; };
  if (!still) {
    addEventListener('pointermove', e => {
      ptr.x = e.clientX / W * 2 - 1; ptr.y = e.clientY / H * 2 - 1; const ox = ptr.wx, oy = ptr.wy; page(e); const d = Math.hypot(ptr.wx - ox, ptr.wy - oy); awake = Math.max(awake, 40);
      if (e.pointerType === 'mouse' && d > 1.5 && d < 260) stroke(ox, oy, ptr.wx, ptr.wy, 1.3, 1.3, api.clock / 1000 + .001);
    }, { passive: true });
    addEventListener('pointerdown', e => {
      page(e); if (e.button) return;
      if (hitPen(e.clientX, e.clientY) && blank(e.target)) { spin += Math.PI * 2; awake = 200; }
    });
  }
  const pa = new THREE.Vector3(), pb = new THREE.Vector3();
  function hitPen(x, y) { pa.copy(tip).project(cam); pb.copy(end).project(cam); const h = H + 2 * OV, ax = (pa.x + 1) / 2 * W, ay = (1 - pa.y) / 2 * h - OV, bx = (pb.x + 1) / 2 * W, by = (1 - pb.y) / 2 * h - OV, l = (bx - ax) ** 2 + (by - ay) ** 2, t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l; return t > .14 && t < 1.03 && Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t) < P.R * 1.1; }

  /* ───────── Кадр ───────── */
  const paper = y => { const u = clamp((y - edge[0]) / 160) * clamp((edge[2] - y) / 160); return u; };
  let spun = 0, press = 0, press2 = 0, idleRest = 1;
  function place(rt, K, p, out) { rt.at(K, T); let mx = 0, my = 0; const d = p.R * 2.2; for (let i = -3; i <= 3; i++) { rt.at(K + i * d / 3, Q); mx += Q.x; my += Q.y; } out.mx = mx / 7; out.my = my / 7; out.x = T.x; out.y = T.y; out.z = T.z; return out; }
  const A = {}, B = {};
  // Без анимации перо лежит в одном удачном месте на раздел
  function rest() { const m = route.marks, y = V + H * .5; for (const [e, k] of [['start', 'dot'], ['faq', 'tip'], ['langs', 'shot'], ['privacy', 'closed'], ['abc', 'w1'], ['how', 'how'], ['use', 'use']]) if (y >= api.tops[e]) return m[k]; return 0; }
  /* ───────── Время вместо прокрутки ─────────
     Прокрутка только выбирает сцену. Дальше сцена идёт по часам и никого не ждёт:
     пролистали мимо — она мгновенно дорисована, вернулись — всё уже на месте. */
  let scenes = [], cur = -1, view = -1, leg = 0, lt = 0, la = 0, lv = 0, lT = 0, done = true, head = 0, vel = 0, inkHead = 0, penK = 0;
  const FX = { how: 0, howTo: 0, rp: -1, a1: 0, a2: 0, want: 0, auto: true, wait: 0 }, hop = { t: 1, on: false, x: 0, y: 0, z: 0, mx: 0, my: 0, az: 0, el: 0, R: 60, roll: 0 };
  function run(i) { leg = i; const l = scenes[cur].legs[i]; la = head; lv = i ? 0 : vel; lt = 0; lT = l.T || clamp((l.k - la) / 2300, .55, 1.7); if (l.k > la) lv = Math.min(lv, 2.6 * (l.k - la) / lT); }
  function settle() { if (cur >= 0) { cur = Math.min(cur, scenes.length - 1); head = scenes[cur].legs.at(-1).k; done = true; vel = 0; } inkHead = head; if (cur >= scenes.findIndex(q => q.id === 'how')) FX.howTo = 1; penK = resting(); hop.t = 1; }
  const at = id => scenes[view]?.id === id, sweepK = (id, q) => { const f = route.fronts.filter(o => o.id === id), n = Math.min(f.length - 1, Math.floor(q * f.length)), o = f[n]; return o.k0 + (o.k1 - o.k0) * (q * f.length - n); };
  const front = (id, q) => { if (q <= 0) return -1e6; if (q >= 1) return 1e6; const f = route.fronts.filter(o => o.id === id), n = Math.min(f.length - 1, Math.floor(q * f.length)), o = f[n]; return o.x0 + (o.x1 - o.x0) * (q * f.length - n); };
  function resting() {
    const m = route.marks; if (view < 0) return 0; if (view === cur && !done) return head;
    if (at('how')) return FX.rp >= 0 && !FX.howTo ? m.press + 60 : FX.how < 1 ? sweepK('how', FX.how) : m.how;
    if (at('abc')) return FX.a1 > 0 && FX.a1 < 1 ? sweepK('a1', FX.a1) : FX.a2 > 0 && FX.a2 < 1 ? sweepK('a2', FX.a2) : [m.abc, m.w1, m.w2][FX.a2 >= 1 ? 2 : FX.a1 >= 1 ? 1 : 0];
    return scenes[view].legs.at(-1).k;
  }
  const to = (v, goal, d) => v < goal ? Math.min(goal, v + d) : Math.max(goal, v - d);
  function play(dt) {
    if (still) { FX.how = 1; FX.a1 = FX.want > 0 ? 1 : 0; FX.a2 = FX.want > 1 ? 1 : 0; return false; }
    let v = -1; scenes.forEach((q, i) => { if (S >= q.s - (i <= view ? 60 : 0)) v = i; }); view = v;
    if (v > cur) { const k0 = scenes[v].k0; if (k0 - head > 2200) { head = k0; vel = 0; } cur = v; done = false; if (cur > scenes.findIndex(q => q.id === 'how')) FX.howTo = 1; run(0); }
    if (!done) {
      lt += dt; const l = scenes[cur].legs[leg], u = Math.min(1, lt / lT), u2 = u * u, u3 = u2 * u, was = head, d = l.k - la;
      head = la + d * (3 * u2 - 2 * u3) + lv * lT * (u3 - 2 * u2 + u); vel = dt > 0 ? (head - was) / dt : vel;
      if (u >= 1) { head = l.k; vel = 0; if (leg + 1 < scenes[cur].legs.length) run(leg + 1); else { done = true; if (scenes[cur].id === 'how') FX.howTo = 1; } }
    }
    const gap = head - inkHead; inkHead = gap > 500 || gap < 0 ? inkHead + gap * (1 - Math.exp(-dt * 16)) : head;
    if (FX.rp >= 0) { FX.rp += dt; if (FX.rp > 1.7) FX.howTo = 1; if (FX.rp > 1.7 && FX.how >= 1) FX.rp = -1; }
    FX.how = to(FX.how, FX.howTo, dt / (FX.howTo ? .85 : .45));
    if (at('abc') && (cur > view || done) && FX.auto && FX.want < 2) { FX.wait += dt; if (FX.wait > 1.9) { FX.wait = 0; setScript(++FX.want); } }
    const a1 = FX.a1, a2 = FX.a2; if (FX.want < 2) FX.a2 = to(FX.a2, 0, dt / .7); else if (FX.a1 >= 1) FX.a2 = to(FX.a2, 1, dt / .8);
    if (FX.want > 0) FX.a1 = to(FX.a1, 1, dt / .8); else if (FX.a2 <= 0) FX.a1 = to(FX.a1, 0, dt / .7);
    const was = penK; penK = resting(); if (Math.abs(penK - was) > 380 && hop.on) hop.t = 0;
    return !done || FX.how !== FX.howTo || FX.rp >= 0 || a1 !== FX.a1 || a2 !== FX.a2 || Math.abs(head - inkHead) > 1 || (at('abc') && FX.auto && FX.want < 2);
  }
  // Перелёт пера в другое место: из точки, где его видно, по дуге
  function fly(dt) {
    if (hop.t === 0) { hop.y = clamp(hop.y, V - 260, V + H + 260); hop.my = clamp(hop.my, V - 260, V + H + 260); hop.roll += Math.round((P.roll - hop.roll) / 360) * 360; Object.assign(hop, { x0: hop.x, y0: hop.y, z0: hop.z, mx0: hop.mx, my0: hop.my, az0: hop.az, el0: hop.el, R0: hop.R, r0: hop.roll }); }
    if (hop.t < 1) {
      hop.t = Math.min(1, hop.t + dt / .6); const k = ease(hop.t), q = 1 - k; A.x += (hop.x0 - A.x) * q; A.y += (hop.y0 - A.y) * q; A.z += (hop.z0 - A.z) * q + Math.sin(k * Math.PI) * 90; A.mx += (hop.mx0 - A.mx) * q; A.my += (hop.my0 - A.my) * q;
      P.az += (hop.az0 - P.az) * q; P.el += (hop.el0 - P.el) * q; P.R += (hop.R0 - P.R) * q; P.roll += (hop.r0 - P.roll) * q;
    }
    Object.assign(hop, { on: true, x: A.x, y: A.y, z: A.z, mx: A.mx, my: A.my, az: P.az, el: P.el, R: P.R, roll: P.roll });
  }
  function step(dt) {
    const t = api.clock / 1000, playing = play(dt), U = still ? rest() : head, pk = still ? U : penK, moving = playing || hop.t < 1;
    // диктовка
    const f = 1 - Math.exp(-dt * 7);
    if (demo.mode === 'rec' && V > H * .7) finish();
    const wantDemo = demo.mode === 'rec' || demo.mode === 'work' || demo.rest > 0; demo.w += ((wantDemo ? 1 : 0) - demo.w) * (1 - Math.exp(-dt * 6)); if (demo.w < .002) demo.w = 0;
    if (demo.mode === 'rec' && demo.w > .86) { demo.head = Math.min(demo.total, demo.head + dt * demo.total / (demo.auto ? 5.2 : 7)); if (demo.auto && demo.head >= demo.total) finish(); }
    if (demo.mode === 'work') { demo.head = Math.min(demo.total, demo.head + dt * demo.total / .4); if (demo.head >= demo.total) { demo.rest = .35; $('out').textContent = PHRASES[demo.n]; demo.auto = false; setMode(''); } } else if (demo.rest > 0) demo.rest -= dt;
    words.u.uHead.value = demo.head;
    ink.u.uHead.value = still ? 1e9 : inkHead; ink.u.uFront.value.set(front('how', FX.how), -1e6, front('a1', FX.a1), front('a2', FX.a2));
    // поза
    route.poseAt(pk, P); place(route, pk, P, A); if (!still) fly(dt); let vo = still && U > 0 ? 0 : P.v;
    if (demo.w > 0) { const k = ease(clamp(demo.w)); P2.R = api.big * (phone ? .82 : .66); place(demoRoute, demo.head, P2, B); mix(k); A.z += Math.sin(k * Math.PI) * 60; P.az += (-20 - P.az) * k; P.el += (37 - P.el) * k; P.R += (P2.R - P.R) * k; vo += ((demo.mode === 'rec' ? 1 : .3) - vo) * k; }
    spun += (spin - spun) * (1 - Math.exp(-dt * 3.2));
    const idle = still || moving ? 0 : 1, sway = idle * 1.3; ptr.sx += (ptr.x - ptr.sx) * f; ptr.sy += (ptr.y - ptr.sy) * f;
    const az = (P.az + Math.sin(t * .9) * sway - ptr.sx * 5) * Math.PI / 180, el = (P.el + Math.sin(t * .7 + 1) * sway * .7 + ptr.sy * 3) * Math.PI / 180, len = PEN_LENGTH * P.R;
    dirv.set(Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el));
    tip.set(A.x, -A.y, A.z); end.set(A.mx, -A.my, A.z).addScaledVector(dirv, len); axis.copy(end).sub(tip).normalize(); end.copy(tip).addScaledVector(axis, len);
    pen.group.position.copy(tip); fz.set(0, 0, 1).addScaledVector(axis, -axis.z).normalize(); fx.crossVectors(axis, fz); pen.group.quaternion.setFromRotationMatrix(basis.makeBasis(fx, axis, fz)); pen.group.scale.setScalar(P.R); pen.body.rotation.y = P.roll * Math.PI / 180 + spun + (A.x - A.mx) * .002;
    // свет: ночь ↔ бумага
    const pp = paper(A.y); pen.lacquer.envMapIntensity = 1.15 - pp * .1; pen.wood.envMapIntensity = .62 + pp * .25; keyL.intensity = 1.5 + pp * .75; rim.intensity = 1.7 - pp * .9;
    const amp = clamp(vo); demo.amp += (amp - demo.amp) * f; const pulse = .5 + .5 * Math.sin(t * 2.1), talk = demo.amp * (.6 + .4 * Math.sin(t * 11) * Math.sin(t * 7.3));
    pen.lead.emissiveIntensity = .4 + .25 * pulse + talk * .5; voice.u.uE.value.copy(end).addScaledVector(axis, P.R * .06); voice.u.uAx.value.copy(axis); voice.u.uR.value = P.R; voice.u.uT.value = t; voice.u.uAmp.value = .1 + talk * .8; voice.u.uA.value = clamp(demo.amp * 2.2) * (1 - pp * .25); voice.u.uPaper.value = pp; voice.mesh.visible = demo.amp > .02;
    pen.halo.position.copy(tip).addScaledVector(axis, P.R * .5); pen.halo.scale.setScalar(P.R * 3.1); pen.halo.material.uniforms.uI.value = (.26 + .1 * pulse + .3 * talk) * (1 - pp * .85);
    const u = surf.u; u.uTip.value.set(tip.x, -tip.y, tip.z, P.R); u.uEnd.value.set(end.x, -end.y, end.z, 1); u.uGlow.value.set(tip.x + axis.x * P.R * .4, -tip.y - axis.y * P.R * .4, P.R * 2.4, (.42 + .1 * pulse + .25 * talk) * clamp(1.3 - A.z / 160));
    // клавиши
    const hp = demo.mode === 'rec' && !demo.auto ? 1 : 0; press += (hp - press) * (1 - Math.exp(-dt * 30)); const talkNow = FX.rp >= 0 ? !FX.howTo : U > route.marks.press + 40 && U < route.marks.release, hk2 = talkNow && !still ? 1 : 0; if (FX.rp >= 0 && !FX.howTo && at('how')) vo = 1; press2 += (hk2 - press2) * (1 - Math.exp(-dt * 24));
    api.hero.m.position.z = -10 * press; api.hk.m.position.z = -11 * press2; $('hkey').style.transform = press2 > .01 ? `translate(1px,${(3 * press2).toFixed(1)}px)` : '';
    slabs.forEach((s, i) => { const y = s.b[1]; const vis = y + s.b[3] > V - 300 && y - s.b[3] < V + H + 300; s.m.visible = vis; u.uBox.value[i].set(...s.b); u.uBoxH.value[i].set(vis ? s.h - (i === 0 ? 10 * press : i === 1 ? 11 * press2 : 0) : 0, s.r, 0, 0); });
    // точка
    if (U >= route.marks.dot - 2 && !still) { if (dotT < 0) dotT = t; } else dotT = -1; u.uDot.value.w = dotT < 0 ? -1 : ((t - dotT) * .55 < 1.6 ? (t - dotT) * .55 : -1);
    if (dotT > 0 && t - dotT < 4) awake = Math.max(awake, 10);
    // подписи к шагам и алфавит
    const on = FX.rp >= 0 ? (FX.rp < .35 ? 0 : FX.howTo ? 2 : 1) : U < route.marks.press + 60 ? 0 : U < route.marks.release ? 1 : 2; if (on !== api.on && !still) { api.on = on; all('#steps li').forEach((l, i) => l.classList.toggle('on', i <= on)); }
    doodle.u.uTime.value = t; return moving || demo.w > 0 || Math.abs(spin - spun) > .01;
  }
  function mix(k) { for (const n of ['x', 'y', 'z', 'mx', 'my']) A[n] += (B[n] - A[n]) * k; }

  function draw() {
    canvas.style.transform = `translate3d(0,${S - OV}px,0)`;
    const bg = V + H * .5 > edge[0] + 60 && V + H * .5 < edge[2] - 60 ? '#F7F8FB' : '#101B3D'; if (api.bg !== bg) document.body.style.background = api.bg = bg;
    // Внеосевая камера: лист остаётся точно под текстом, а всё, что выше листа, даёт параллакс
    const dx = still ? 0 : ptr.sx * (phone ? 0 : 70), dy = still ? 0 : -ptr.sy * (phone ? 0 : 46), hh = H + 2 * OV; cam.position.set(W / 2 + dx, -(V + H / 2) + dy, D); cam.updateProjectionMatrix(); const e = cam.projectionMatrix.elements; e[8] = -(e[0] * dx / D); e[9] = -(e[5] * dy / D); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    surf.u.uView.value.set(0, V - OV, W, hh); const px = 1 / dpr; surf.u.uPx.value = ink.u.uPx.value = words.u.uPx.value = doodle.u.uPx.value = px; words.mesh.visible = V < H * 1.4; renderer.render(scene, cam);
  }
  function setScroll(s) { if (s !== S) awake = Math.max(awake, 20); S = V = s; }
  function frame(n) {
    if (!running) return; requestAnimationFrame(frame); const raw = n - last; last = n; const dt = Math.min(.05, raw / 1000); api.clock += dt * 1000; setScroll(scrollY);
    const busy = step(dt); const live = V < H * .9 || demo.amp > .05 || dotT > 0; // дыхание пера: на первом экране, у голоса и в финале
    if (busy) awake = Math.max(awake, 12); if (still && awake <= 0) return; if (!busy && !live && awake <= 0) { if ((frames = (frames + 1) % 2)) return; } awake--; draw();
    if (raw < 200) { heavy += raw > 25 ? 1 : -.5; heavy = Math.max(0, heavy); if (heavy > 45 && dpr > 1) { heavy = 0; dpr = Math.max(1, dpr - .35); renderer.setPixelRatio(dpr); } }
  }
  const start = () => { if (running || manual || document.hidden) return; running = true; last = performance.now(); requestAnimationFrame(frame); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) running = false; else start(); });
  let rt = 0, lw = 0, lh = 0; const relayout = () => { clearTimeout(rt); rt = setTimeout(() => { if (!manual) build(); }, 120); };
  new ResizeObserver(() => { const w = root.clientWidth, h = document.body.scrollHeight; if (w !== lw || Math.abs(h - lh) > 1) { lw = w; lh = h; relayout(); } }).observe(document.body);
  addEventListener('resize', () => { if (Math.abs(innerHeight - H) > 130 || root.clientWidth !== W) relayout(); });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); running = false; root.classList.remove('gl'); stage.hidden = true; });
  setScroll(scrollY); build();
  Object.assign(api, { phrase, wipe, relayout: () => { if (manual) build(); else relayout(); }, start, script(i) { FX.auto = false; FX.want = i; awake = 60; }, replay() { if (still || FX.rp >= 0 || FX.how < 1) return; FX.rp = 0; FX.howTo = 0; awake = 60; }, stamp: () => { pen.stamp(); awake = 10; }, info: () => renderer.info.render, build,
    debug: () => ({ head, inkHead, penK, cur, view, done, fx: { ...FX }, scenes: scenes.map(q => [q.id, Math.round(q.s), ...q.legs.map(l => Math.round(l.k))]), edge, tip: tip.toArray(), V }),
    step(ms, y) { manual = true; running = false; if (y !== undefined) { root.style.scrollBehavior = 'auto'; scrollTo(0, y); } setScroll(scrollY); let left = ms / 1000; do { const d = Math.min(.05, left); api.clock += d * 1000; step(d); left -= d; } while (left > 1e-6); draw(); } });
  return api;
}

let saved = 'ru'; try { saved = localStorage.getItem('qalam-lang') || 'ru'; } catch {}
lang(saved === 'uz' ? 'uz' : 'ru'); setScript(0);
if (root.classList.contains('gl')) {
  try { await Promise.race([Promise.all([document.fonts.load('800 40px Manrope'), document.fonts.load('500 18px Manrope')]), new Promise(r => setTimeout(r, 1800))]); } catch {}
  try { gl = createScene(); root.classList.add('ready'); document.fonts.ready.then(() => { gl.stamp(); gl.relayout(); }); if (!still) begin(true); gl.start(); }
  catch (e) { console.warn('Qalam: 3D недоступно, показана обычная страница.', e); gl = null; root.classList.remove('gl'); }
}
if (!gl) $('out').textContent = PHRASES[0];
// Для проверки: останавливает цикл, ставит прокрутку, проматывает ms и рисует один кадр
window.__step = (ms = 0, y) => gl?.step(ms, y);
window.__qalam = () => gl;
