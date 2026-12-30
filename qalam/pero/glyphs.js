// Однолинейный шрифт Qalam: каждая буква задана движением пера, а не контуром.
// Сетка: базовая линия y=0, строчная -100, верх -146. Углы разбиты на отдельные штрихи.
const O = 'M44 -100A44 50 0 1 0 44 0A44 50 0 1 0 44 -100';
const stem = x => `M${x} -100L${x} 0`;
const dot = (x, y) => `M${x} ${y}L${x + 1} ${y}`;
const dia = 'M24 -138L25 -138|M63 -138L64 -138';
const breve = (x, y = -146) => `M${x - 27} ${y}C${x - 20} ${y + 22} ${x + 20} ${y + 22} ${x + 27} ${y}`;
const arch = (x, w) => `M${x} -56A${w / 2} 44 0 0 1 ${x + w} -56L${x + w} 0`;
const C = 'M80 -79A44 50 0 1 0 80 -21';
const S = 'M66 -81C58 -95 47 -101 35 -101C17 -101 5 -91 5 -76C5 -43 71 -58 71 -26C71 -8 55 1 37 1C21 1 8 -6 1 -20';
const EE = 'M2 -52L86 -52A43 50 0 1 0 76 -15';
const Y = 'M0 -100L42 -4|M82 -100L38 10C28 34 17 45 -2 43';
const I = `${stem(0)}|M0 0L74 -100|${stem(74)}`;
const K = `${stem(0)}|M66 -100L0 -40|M23 -60L70 0`;
const G = `${O}|M88 -100L88 8A42 38 0 0 1 9 24`;
const DE = 'M24 -100C24 -50 20 -18 8 0|M24 -100L80 -100|M80 -100L80 0|M-4 0L96 0|M-4 0L-4 26|M96 0L96 26';
const cap = 'M66 -146A66 73 0 1 0 66 0A66 73 0 1 0 66 -146';
const tail = 'M44 2C59 13 55 35 32 36';

export const F = {
  a: [88, `${O}|${stem(88)}`], b: [88, `M0 -150L0 0|${O}`], c: [80, C], d: [88, `${O}|M88 -150L88 0`], e: [86, EE],
  f: [54, 'M56 -147C30 -151 20 -138 20 -114L20 0|M0 -100L50 -100'], g: [88, G], h: [76, `M0 -150L0 0|${arch(0, 76)}`],
  i: [0, `${stem(0)}|${dot(0, -138)}`], j: [18, `M18 -100L18 14C18 32 8 42 -10 40|${dot(18, -138)}`],
  k: [72, 'M0 -150L0 0|M66 -100L0 -36|M24 -58L72 0'], l: [22, 'M0 -150L0 -24C0 -8 8 0 24 -1'],
  m: [128, `${stem(0)}|M0 -60A32 40 0 0 1 64 -60L64 0|M64 -60A32 40 0 0 1 128 -60L128 0`],
  n: [76, `${stem(0)}|${arch(0, 76)}`], o: [88, O], p: [88, `M0 -100L0 46|${O}`], q: [88, `${O}|M88 -100L88 46`],
  r: [46, `${stem(0)}|M0 -52C2 -84 20 -100 48 -98`], s: [70, S], t: [52, 'M20 -138L20 -24C20 -6 32 2 52 -2|M0 -100L52 -100'],
  u: [76, `M0 -100L0 -44A38 44 0 0 0 76 -44|${stem(76)}`], v: [80, 'M0 -100L40 0|M80 -100L40 0'], x: [74, 'M0 -100L74 0|M74 -100L0 0'],
  y: [82, Y], z: [74, 'M4 -100L70 -100|M70 -100L2 0|M2 0L74 0'], 'ʻ': [12, 'M13 -152C1 -148 -3 -134 5 -122'],
  'ç': [80, `${C}|${tail}`], 'ş': [70, `${S}|M36 2C51 13 47 35 24 36`], 'ğ': [88, `${G}|${breve(44)}`], 'ö': [88, `${O}|${dia}`],
  E: [76, 'M0 -146L0 0|M0 -146L74 -146|M0 -76L66 -76|M0 0L76 0'], K: [88, 'M0 -146L0 0|M84 -146L0 -56|M28 -86L90 0'],
  B: [86, 'M0 -146L0 0|M0 -146L46 -146A34 34 0 0 1 46 -78L0 -78|M46 -78L48 -78A39 39 0 0 1 48 0L0 0'], T: [104, 'M0 -146L104 -146|M52 -146L52 0'],
  O: [132, cap], 'Ö': [132, `${cap}|${dot(46, -180)}|${dot(86, -180)}`],
  'а': [88, `${O}|${stem(88)}`], 'б': [88, `M76 -150C26 -144 -2 -124 0 -50|${O}`],
  'в': [72, `${stem(0)}|M0 -100L38 -100A23 23 0 0 1 38 -54L0 -54|M38 -54L44 -54A27 27 0 0 1 44 0L0 0`],
  'г': [58, `${stem(0)}|M0 -100L58 -100`], 'ғ': [58, `${stem(0)}|M0 -100L58 -100|M-16 -50L38 -50`], 'д': [92, DE], 'е': [86, EE], 'ё': [86, `${EE}|${dia}`],
  'ж': [112, 'M4 -100L54 -48|M44 -58L0 0|M56 -100L56 0|M108 -100L58 -48|M68 -58L112 0'],
  'з': [70, 'M4 -84C14 -105 65 -108 65 -77C65 -60 50 -54 30 -54|M30 -54C57 -54 71 -46 71 -28C71 7 12 9 0 -18'],
  'и': [74, I], 'й': [74, `${I}|${breve(37)}`], 'к': [70, K], 'қ': [82, `${K}|M70 0L82 0|M82 0L82 24`],
  'л': [80, `M22 -100C22 -40 20 0 -4 0|M22 -100L80 -100|${stem(80)}`], 'м': [98, 'M0 0L0 -100|M0 -100L49 -24|M49 -24L98 -100|M98 -100L98 0'],
  'н': [74, `${stem(0)}|M0 -52L74 -52|${stem(74)}`], 'о': [88, O], 'п': [74, `${stem(0)}|M0 -100L74 -100|${stem(74)}`], 'р': [88, `M0 -100L0 46|${O}`],
  'с': [80, C], 'т': [80, 'M0 -100L80 -100|M40 -100L40 0'], 'у': [82, Y], 'ў': [82, `${Y}|${breve(41)}`], 'ф': [112, `M56 -150L56 46|M56 -100A56 50 0 1 0 56 0A56 50 0 1 0 56 -100`],
  'х': [74, 'M0 -100L74 0|M74 -100L0 0'], 'ц': [90, `${stem(0)}|M0 0L90 0|${stem(74)}|M90 0L90 26`], 'ч': [72, `M0 -100L0 -72C0 -46 22 -38 72 -44|${stem(72)}`],
  'ш': [112, `${stem(0)}|M0 0L112 0|${stem(56)}|${stem(112)}`], 'щ': [128, `${stem(0)}|M0 0L128 0|${stem(56)}|${stem(112)}|M128 0L128 26`],
  'ь': [70, `${stem(0)}|M0 -58L41 -58A29 29 0 0 1 41 0L0 0`], 'ы': [98, `${stem(0)}|M0 -58L38 -58A29 29 0 0 1 38 0L0 0|${stem(98)}`],
  'ю': [122, `${stem(0)}|M0 -52L32 -52|M78 -100A45 50 0 1 0 78 0A45 50 0 1 0 78 -100`], 'я': [72, `${stem(72)}|M72 -100L32 -100A27 27 0 0 0 32 -46L72 -46|M36 -46L0 0`],
  'Г': [78, 'M0 -146L0 0|M0 -146L78 -146'], 'О': [132, cap], 'П': [100, 'M0 -146L0 0|M0 -146L100 -146|M100 -146L100 0'],
  'Д': [112, 'M28 -146C28 -70 22 -20 8 0|M28 -146L98 -146|M98 -146L98 0|M-6 0L114 0|M-6 0L-6 28|M114 0L114 28'],
  'Ў': [94, `M0 -146L49 -44|M94 -146L46 -34C36 -10 24 2 2 0|${breve(47, -190)}`],
  '.': [2, dot(0, -3)], ',': [6, 'M5 -4C7 9 3 19 -6 27'], '!': [2, `M0 -146L0 -44|${dot(0, -3)}`], ':': [2, `${dot(0, -88)}|${dot(0, -3)}`],
  '6': [92, 'M66 -144C22 -112 0 -84 0 -46A46 46 0 1 0 92 -46A46 46 0 1 0 0 -46'], '7': [88, 'M0 -144L90 -144|M90 -144L30 0'],
};
const GAP = 25, SPACE = 48, cache = new Map();
const probe = document.createElementNS('http://www.w3.org/2000/svg', 'path');

/** Штрихи знака: массив ломаных [[x,y],…] в единицах сетки. */
export function strokes(ch) {
  if (cache.has(ch)) return cache.get(ch);
  const g = F[ch];
  const out = g ? g[1].split('|').map(d => {
    probe.setAttribute('d', d);
    const L = probe.getTotalLength(), n = Math.max(1, Math.ceil(L / (/[AC]/.test(d) ? 4.5 : 40)));
    return Array.from({ length: n + 1 }, (_, i) => { const p = probe.getPointAtLength(L * i / n); return [p.x, p.y]; });
  }) : [];
  cache.set(ch, out); return out;
}
// «oʻ» и «gʻ» живут одной буквой: так они перетекают в ö/ў и ğ/ғ
const split = w => w.match(/.ʻ|./gu) || [];
const width = c => [...c].reduce((s, ch, i) => s + (i ? 10 : 0) + (F[ch] ? F[ch][0] : 0), 0);
const wordW = w => split(w).reduce((s, c, i) => s + (i ? GAP : 0) + width(c), 0);

/** Раскладка строки. Возвращает буквы с готовыми координатами и габарит. */
export function layout(text, { x = 0, y = 0, size = 20, max = 1e9, lead = 2.5, align = 'left' }) {
  const k = size / 100, lines = [[]]; let cur = 0;
  for (const w of text.split(' ')) {
    const ww = wordW(w), add = (lines.at(-1).length ? GAP * 2 + SPACE : 0) + ww;
    if (lines.at(-1).length && (cur + add) * k > max) { lines.push([w]); cur = ww; } else { lines.at(-1).push(w); cur += add; }
  }
  const out = []; let W = 0;
  lines.forEach((ws, li) => {
    const lw = ws.reduce((s, w, i) => s + (i ? GAP * 2 + SPACE : 0) + wordW(w), 0) * k; W = Math.max(W, lw);
    let px = x + (align === 'center' ? (max - lw) / 2 : 0); const py = y + li * size * lead;
    ws.forEach(w => { for (const c of split(w)) {
      const st = []; let ox = px;
      for (const [i, ch] of [...c].entries()) { if (i) ox += 10 * k; for (const s of strokes(ch)) st.push(s.map(p => [ox + p[0] * k, py + p[1] * k])); ox += (F[ch] ? F[ch][0] : 0) * k; }
      out.push({ c, line: li, x0: px, x1: ox, cx: (px + ox) / 2, y: py, strokes: st }); px = ox + GAP * k;
    } px += (GAP + SPACE) * k; });
  });
  return { glyphs: out, lines: lines.length, width: W, height: (lines.length - 1) * size * lead };
}
export const measure = t => layout(t, { size: 100 }).width / 100;
/** n+1 точек через равные расстояния. */
export function resample(p, n) {
  const d = [0]; for (let i = 1; i < p.length; i++) d.push(d[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  const L = d.at(-1) || 1, out = []; let j = 0;
  for (let i = 0; i <= n; i++) { const t = L * i / n; while (j < p.length - 2 && d[j + 1] < t) j++; const f = Math.min(1, Math.max(0, (t - d[j]) / ((d[j + 1] - d[j]) || 1))); out.push([p[j][0] + (p[j + 1][0] - p[j][0]) * f, p[j][1] + (p[j + 1][1] - p[j][1]) * f]); }
  return out;
}
