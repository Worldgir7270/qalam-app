// Страница: язык, демонстрация диктовки, проверка сети, алфавиты. Небо подключается отдельно и не обязательно.
import { UZ, X } from './i18n.js';
const $ = i => document.getElementById(i), all = s => [...document.querySelectorAll(s)];

// Готовые фразы: целые предложения на трёх языках
const PHRASES = [
  ['Ertaga uchrashamiz.', 'Договор готов.', 'Send me the file.'],
  ['Bozorga bordim.', 'Молоко купил.', 'Call me later.'],
  ['Hammasi joyida.', 'Жду вас в шесть.', 'See you soon!'],
  ['Hisobot tayyor.', 'Проверьте цифры.', 'Thank you!']];
export const SCRIPTS = [
  ['Choyxonada', 'gʻoyamizni', 'muhokama qildik.'],
  ['Çoyxonada', 'ğoyamizni', 'muhokama qildik.'],
  ['Чойхонада', 'ғоямизни', 'муҳокама қилдик.']];

// Общее состояние страницы и сцены
export const S = {
  lang: 'ru', phrases: PHRASES, n: 0, r: 0, mode: 'intro', held: false, latched: false, wait: 0, loop: 0,
  abc: 0, abcR: 0, net: 'on', lines: 0, clock: null, manual: false,
  reduced: matchMedia('(prefers-reduced-motion:reduce)').matches, ver: 0,
  e: 0, abcE: 0, span: 1, dur: 3000, pace: 1, speed: 0, LOOP: 1500,   // e: ход строки с мягкой остановкой; span: во сколько раз путь длиннее самих букв; dur: мс на строку
};
const now = () => S.clock ?? performance.now(); S.now = now;
const LOOP = 1500, RATE = 17;              // мс на петлю назад к началу строки; знаков в секунду

// ── демонстрация: один такт зовёт сцена (или таймер, если сцены нет) ──
const len = () => PHRASES[S.n].join(' ').length;
const ease = u => u < .8 ? u / .9 : 1 - (1 - u) ** 2 / .36;      // ровно пишет и плавно тормозит в конце
S.tick = dt => { step(dt); S.e = ease(S.r); S.abcE = ease(S.abcR); };
function step(dt) {
  S.abcR = Math.min(1, S.abcR + dt / 2200);
  S.speed = RATE / 1000 / len() / .9 * S.pace; S.dur = len() / RATE * 1000 * S.span; S.pace += ((S.mode === 'end' ? 2.2 : 1) - S.pace) * (1 - Math.exp(-dt / 180));
  if (S.reduced) { if (S.mode) finish(); return; }
  if (S.mode === 'intro' || S.mode === 'rec' || S.mode === 'end') {
    if (S.loop < 1) { const over = S.loop + dt / LOOP - 1; S.loop = Math.min(1, S.loop + dt / LOOP); if (S.loop > .45 && S.swap) { S.swap = false; S.ver++; S.r = 0; plain(); } if (over <= 0) return; dt = over * LOOP; }
    if (S.r < 1) { S.r = Math.min(1, S.r + dt * S.pace / S.dur); if (S.r === 1) { S.wait = 0; S.lines++; } }
    else if (S.mode === 'rec') { S.wait += dt; if (S.wait > 1000) next(); }
    else { S.mode = ''; label(); }
  }
}
function finish() { if (S.swap) { S.swap = false; S.ver++; } S.loop = S.r = 1; S.lines++; S.mode = S.held ? 'rec' : ''; plain(); if (S.held) S.mode = ''; label(); }
function next() { S.n = (S.n + 1) % PHRASES.length; S.loop = 0; S.swap = true; }
function begin() { if (S.mode === 'rec') return; S.mode = 'rec'; S.held = true; S.t0 = performance.now(); S.latched = false; next(); label(); }
function end() { if (S.mode !== 'rec') { S.held = false; label(); return; } S.held = false; S.latched = false; S.mode = 'end'; label(); }
function cancel() { if (S.mode !== 'rec') return; S.held = S.latched = false; S.mode = 'end'; label(); }
function up() { if (!S.held || S.latched) return; if (performance.now() - S.t0 < 350) { S.latched = true; label(); } else end(); }
function down() { S.latched && S.mode === 'rec' ? end() : begin(); }
function plain() { all('.sky:not([data-slot=abc]) .plain').forEach(p => p.replaceChildren(...PHRASES[S.n].flatMap(t => { const i = document.createElement('i'); i.textContent = t; return [i, ' ']; }))); }
function label() { const on = S.mode === 'rec' && S.held; all('.hold').forEach(b => { b.toggleAttribute('data-on', on); b.lastElementChild.textContent = on ? X[S.lang].talk : dict('key'); }); }
all('.hold').forEach(b => {
  b.addEventListener('pointerdown', e => { if (e.button) return; try { b.setPointerCapture(e.pointerId); } catch {} down(); });
  b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('contextmenu', e => e.preventDefault());
  // скринридеры шлют click без указателя
  b.addEventListener('click', e => { if (e.detail === 0 && !e.pointerType && !S.keyed) { if (S.mode === 'rec') end(); else { begin(); S.latched = true; } } });
});
const mine = e => e.code === 'AltRight' || (e.target.classList?.contains('hold') && (e.code === 'Space' || e.code === 'Enter'));
addEventListener('keydown', e => { if (e.code === 'Escape') return cancel(); if (!mine(e)) return; e.preventDefault(); S.keyed = true; if (!e.repeat) down(); });
addEventListener('keyup', e => { if (mine(e)) { e.preventDefault(); up(); setTimeout(() => { S.keyed = false; }); } });
addEventListener('blur', () => { if (S.held) end(); });

// ── сеть: настоящая (события браузера) и имитация переключателем ──
let sim = false, since = 0, base = 0, timer = 0, loaded = false;
function net() {
  const real = navigator.onLine === false, was = S.net;
  S.net = real ? 'off' : sim ? 'sim' : 'on';
  if (S.net !== was) { since = Date.now(); base = S.lines; }
  const off = S.net !== 'on', x = X[S.lang];
  document.documentElement.classList.toggle('off', off);
  $('strip').hidden = !off; $('stoff').hidden = S.net !== 'sim'; $('sim').setAttribute('aria-checked', sim);
  $('state').classList.toggle('ok', loaded);
  $('state').lastElementChild.textContent = S.net === 'off' ? x.off : S.net === 'sim' ? x.sim : loaded ? x.ready : x.load;
  if (S.net !== was) $('live').textContent = S.net === 'off' ? x.s1off + ' ' + x.off : S.net === 'sim' ? x.s1sim : was === 'off' ? x.back : '';
  clearInterval(timer); if (off) { timer = setInterval(count, 500); count(); }
}
function count() {
  const s = Math.floor((Date.now() - since) / 1000), x = X[S.lang], n = S.lines - base;
  $('st1').textContent = S.net === 'off' ? x.s1off : x.s1sim;
  $('st2').textContent = S.net === 'off' ? x.s2(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, n) : x.s2sim(n);
}
addEventListener('offline', net); addEventListener('online', net);
$('sim').addEventListener('click', () => { sim = !sim; net(); });
$('stoff').addEventListener('click', () => { sim = false; net(); if (document.activeElement === document.body) $('sim').focus({ preventScroll: true }); });

// ── алфавиты ──
function script(i) { S.abc = i; S.abcR = 0; S.ver++; [...$('seg').children].forEach((b, k) => b.setAttribute('aria-pressed', k === i)); $('scr').textContent = SCRIPTS[i].join(' '); }
$('seg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) script([...$('seg').children].indexOf(b)); });

// ── видеоинструкции: файл грузится только по нажатию, у каждого языка своя озвучка ──
const CLIPS = { use: { ru: '1:24', uz: '1:19' }, install: { ru: '1:35', uz: '1:25' } };
const parts = f => ({ v: f.querySelector('video'), b: f.querySelector('button'), e: f.querySelector('.verr') });
function videos(l) {
  all('.vid').forEach(f => { const { v, b, e } = parts(f), k = f.dataset.v; v.pause(); v.controls = false; v.removeAttribute('src'); v.load(); v.poster = `video/${k}-${l}.jpg`; [v, b].forEach(q => q.setAttribute('aria-label', X[l].vname[k])); b.hidden = false; e.hidden = true; b.querySelector('em').textContent = CLIPS[k][l]; });
}
all('.vid').forEach(f => {
  const { v, b, e } = parts(f), k = f.dataset.v;
  b.addEventListener('click', () => { e.hidden = true; v.src = `video/${k}-${S.lang}.mp4`; v.controls = true; b.hidden = true; v.focus({ preventScroll: true }); v.play().catch(() => {}); });
  v.addEventListener('play', () => all('.vid video').forEach(o => o !== v && o.pause()));
  v.addEventListener('error', () => { if (!v.getAttribute('src')) return; v.controls = false; b.hidden = false; e.textContent = X[S.lang].verr; e.hidden = false; });
});

// ── язык страницы ──
const RU = {}; all('[data-t]').forEach(e => RU[e.dataset.t] = e.innerHTML);
const dict = k => (S.lang === 'uz' ? UZ : RU)[k];
function lang(l) {
  S.lang = l; document.documentElement.lang = l; document.title = X[l].title;
  all('[data-t]').forEach(e => { e.innerHTML = dict(e.dataset.t); });            // словарь свой, чужих строк тут нет
  all('.lang button').forEach(b => b.setAttribute('aria-pressed', b.dataset.l === l));
  $('shot').src = `settings-${l}.webp`; $('shot').alt = X[l].alt;
  $('names').replaceChildren(...X[l].names.map(n => { const s = document.createElement('span'); s.textContent = n; return s; }));
  $('qa').replaceChildren(...X[l].qa.map(([q, a], i) => { const e = document.createElement('details'), s = document.createElement('summary'), p = document.createElement('p'); s.textContent = q; p.textContent = a; e.open = !i; e.append(s, p); return e; }));
  videos(l);
  label(); net(); S.relayout?.(); try { localStorage.setItem('qalam-lang', l); } catch {}
}
all('.lang button').forEach(b => b.addEventListener('click', () => lang(b.dataset.l)));
let saved = 'ru'; try { saved = localStorage.getItem('qalam-lang') || 'ru'; } catch {}
plain(); script(0); S.loop = 1; lang(saved === 'uz' ? 'uz' : 'ru');

// ── всё, что понадобится без сети, забираем сразу: шрифты всех наборов, обе картинки, модули ──
const fonts = Promise.all([500, 600, 700, 800].map(w => document.fonts.load(`${w} 40px Manrope`, 'Aя қғҳ ʻʼ ğş → ⌥')));
const pics = Promise.all(['ru', 'uz'].map(l => { const i = new Image(); i.src = `settings-${l}.webp`; (S.keep ??= []).push(i); return i.decode(); }));

const probe = () => { try { const c = document.createElement('canvas').getContext('webgl2'); const ok = !!c; c?.getExtension('WEBGL_lose_context')?.loseContext(); return ok; } catch { return false; } };
const plainMode = S.fallback = () => { document.body.classList.add('nogl'); S.loop = S.r = 1; S.mode = ''; let t = performance.now(); setInterval(() => { const n = performance.now(); S.tick(n - t); t = n; }, 60); };
window.__ready = (async () => {
  let ok = false; await fonts.catch(() => {});
  if (probe() && !new URLSearchParams(location.search).has('nogl')) {
    try { const m = await import('./scene.js'); await m.start(S, SCRIPTS); ok = true; }
    catch (e) { console.warn('3D недоступно, страница работает без него', e); }
  }
  if (!ok) plainMode();
  try { await pics; loaded = true; } catch {}
  net();
  // Если посетитель без сети обновит страницу, она откроется снова
  if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
  return ok;
})();
