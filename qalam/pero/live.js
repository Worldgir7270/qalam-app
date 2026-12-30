// Живая проба: посетитель говорит, текст встаёт туда, где стоит курсор. Модель загружается только по кнопке.
const TOTAL = 37.1e6, LIMIT = 120;
const T = {
  ru: { load: 'Включить диктовку', again: 'Попробовать ещё раз', go: 'Начать говорить', stop: 'Закончить', wait: 'Дописываю…', busy: 'Загрузка', unpack: 'Почти готово…',
    idle: 'Один раз загрузится модель, 37 МБ. Лучше по Wi‑Fi.', ready: 'Готово. Поставьте курсор, нажмите кнопку и говорите.', keys: 'Или зажмите правый Option на клавиатуре.', rec: 'Слушаю. Говорите на узбекском, русском или вперемешку.', done: 'Поставьте курсор в любое место и продолжайте.',
    silent: 'Микрофон молчит. Проверьте, что он включён и выбран в настройках.', denied: 'Браузер не дал доступ к микрофону. Разрешите его для этого сайта и попробуйте снова.', frame: 'В этом окне просмотра микрофон закрыт. На самом сайте диктовка заработает.', old: 'Этот браузер не умеет распознавать речь на странице. Попробуйте свежий Safari или Chrome.', fail: 'Не удалось загрузить модель. Проверьте интернет и попробуйте снова.', ph: 'Поставьте сюда курсор. Ваши слова появятся здесь.' },
  uz: { load: 'Diktovkani yoqish', again: 'Yana urinib koʻrish', go: 'Gapirishni boshlash', stop: 'Tugatish', wait: 'Yozib tugatyapman…', busy: 'Yuklanmoqda', unpack: 'Deyarli tayyor…',
    idle: 'Model bir marta yuklanadi, 37 MB. Wi‑Fi orqali maʼqul.', ready: 'Tayyor. Kursorni qoʻying, tugmani bosing va gapiring.', keys: 'Yoki klaviaturada oʻng Option tugmasini bosib turing.', rec: 'Eshityapman. Oʻzbekcha, ruscha yoki aralash gapiring.', done: 'Kursorni istalgan joyga qoʻying va davom eting.',
    silent: 'Mikrofondan ovoz kelmayapti. Yoqilganini va sozlamalarda tanlanganini tekshiring.', denied: 'Brauzer mikrofonga ruxsat bermadi. Shu sayt uchun ruxsat bering va qayta urinib koʻring.', frame: 'Bu koʻrish oynasida mikrofon yopiq. Saytning oʻzida diktovka ishlaydi.', old: 'Bu brauzer sahifada nutqni taniy olmaydi. Yangi Safari yoki Chromeʼda urinib koʻring.', fail: 'Model yuklanmadi. Internetni tekshirib, qayta urinib koʻring.', ph: 'Kursorni shu yerga qoʻying. Soʻzlaringiz shu yerda paydo boʻladi.' }
};
const PROC = `class P extends AudioWorkletProcessor{constructor(){super();this.r=sampleRate/16000;this.t=0;this.p=0;this.q=0;this.o=[]}
process(i){const c=i[0][0];if(!c)return true;const r=this.r,n=c.length,x=new Float32Array(n);
for(let j=0;j<n;j++){const a=j>0?c[j-1]:this.p,b=c[j],d=j+1<n?c[j+1]:c[j];x[j]=r>=2?(a+b+d)/3:b}
let t=this.t;while(t<n-1){const k=Math.floor(t),f=t-k,a=k<0?this.q:x[k];this.o.push(a+(x[k+1]-a)*f);t+=r}
this.t=t-n;this.p=c[n-1];this.q=x[n-1];
if(this.o.length>=640){const o=Float32Array.from(this.o);this.o=[];this.port.postMessage(o,[o.buffer])}return true}}
registerProcessor("p",P)`;
const LAT = { ö: 'oʻ', Ö: 'Oʻ', ğ: 'gʻ', Ğ: 'Gʻ', ş: 'sh', Ş: 'Sh', ç: 'ch', Ç: 'Ch' };
const latin = s => s.replace(/[öÖğĞşŞçÇ]/g, c => LAT[c]);
const join = ws => ws.map((w, i) => (i && !w.join ? ' ' : '') + w.text).join('');

export function live() {
  const $ = i => document.getElementById(i), box = $('note'), btn = $('talk'), msg = $('lmsg'), bar = $('lbar'), win = $('win');
  let L = 'ru', st = 'off', say = 'idle', worker = null, mic = null, pre = '', post = '', done = [], open = [], tail = [], sum = 0, peak = 0, t0 = 0, held = false, want = false;
  const paint = () => {
    const x = T[L]; box.placeholder = x.ph; win.dataset.s = st; btn.disabled = st === 'load' || st === 'wait';
    btn.lastElementChild.textContent = st === 'rec' ? x.stop : st === 'wait' ? x.wait : st === 'ready' ? x.go : st === 'load' ? x.busy : say === 'idle' ? x.load : x.again;
    msg.textContent = x[say] + (say === 'ready' && matchMedia('(hover:hover)').matches ? ' ' + x.keys : ''); bar.hidden = st !== 'load';
  };
  const set = (s, m) => { st = s; if (m) say = m; paint(); };
  // Всё, что распознано за эту запись, стоит между текстом до курсора и после него
  function text() {
    const t = latin([done, open, tail].filter(a => a.length).map(join).join(' ')), gap = pre && !/\s$/.test(pre) && t ? ' ' : '', gap2 = post && !/^\s/.test(post) && t ? ' ' : '';
    box.value = pre + gap + t + gap2 + post; const c = (pre + gap + t).length; if (document.activeElement === box) box.setSelectionRange(c, c); if (!post) box.scrollTop = box.scrollHeight;
  }
  function onmessage({ data: m }) {
    if (m.type === 'progress') { bar.firstElementChild.style.width = m.done * 100 + '%'; btn.lastElementChild.textContent = `${T[L].busy} ${Math.round(m.done * 100)}%`; }
    else if (m.type === 'unpack') btn.lastElementChild.textContent = T[L].unpack;
    else if (m.type === 'ready') { set('ready', 'ready'); box.focus({ preventScroll: true }); }
    else if (m.type === 'events') { for (const e of m.ev) { if (e.type === 'commit') { done.push(...e.words); open = []; tail = []; } else if (e.type === 'replace') { done = [...e.words]; open = []; tail = []; } else if (e.type === 'partial') { open = e.open; tail = e.tail; } } text(); }
    else if (m.type === 'stopped') { open = []; tail = []; box.readOnly = false; if (st === 'wait') set('ready', say === 'silent' ? 'silent' : 'done'); }
    else if (m.type === 'error') { console.warn('Qalam:', m.text); closeMic(); worker?.terminate(); worker = null; box.readOnly = false; set('off', 'fail'); }
  }
  function load() {
    if (self !== top && !document.featurePolicy?.allowsFeature?.('microphone')) return set('off', 'frame');
    if (!navigator.mediaDevices?.getUserMedia || !self.AudioWorkletNode || !self.DecompressionStream || !self.WebAssembly) return set('off', 'old');
    worker = new Worker('live/worker.js'); worker.onmessage = onmessage; worker.onerror = e => { e.preventDefault(); onmessage({ data: { type: 'error', text: e.message } }); };
    worker.postMessage({ type: 'init', total: TOTAL }); set('load');
  }
  async function openMic(raw) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: raw ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : true });
    const ctx = new AudioContext(), url = URL.createObjectURL(new Blob([PROC], { type: 'text/javascript' }));
    try { await ctx.audioWorklet.addModule(url); } catch (e) { stream.getTracks().forEach(t => t.stop()); ctx.close(); throw e; } finally { URL.revokeObjectURL(url); }
    const node = new AudioWorkletNode(ctx, 'p'); node.port.onmessage = e => chunk(e.data); ctx.createMediaStreamSource(stream).connect(node); if (ctx.state === 'suspended') await ctx.resume();
    return { stream, ctx, raw };
  }
  const closeMic = () => { mic?.stream.getTracks().forEach(t => t.stop()); mic?.ctx.close(); mic = null; btn.style.setProperty('--v', 0); };
  function chunk(x) {
    if (st !== 'rec') return; let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); peak = Math.max(peak, p); sum += x.length; btn.style.setProperty('--v', Math.min(1, p * 3).toFixed(2));
    if (sum > 32000 && peak < .001 && mic) { sum = 0; if (mic.raw) { closeMic(); openMic(false).then(m => { if (st === 'rec') mic = m; else { mic = m; closeMic(); } }).catch(() => {}); } else { say = 'silent'; stop(); return; } }
    worker.postMessage({ type: 'audio', x }, [x.buffer]); if (performance.now() - t0 > LIMIT * 1000) stop();
  }
  async function start() {
    if (st !== 'ready' || want) return; want = true;
    try { const m = await openMic(true); mic = m; } catch (e) { want = false; console.warn('Qalam:', e); return set('ready', 'denied'); }
    if (!want) { closeMic(); return; } want = false;
    const a = box.selectionStart, b = box.selectionEnd; pre = box.value.slice(0, a); post = box.value.slice(b); done = []; open = []; tail = []; sum = peak = 0; t0 = performance.now(); box.readOnly = true;
    worker.postMessage({ type: 'start', lang: 'uz-Latin-Russian' }); set('rec', 'rec');
  }
  function stop() { if (want && st === 'ready') { want = false; return; } if (st !== 'rec') return; closeMic(); set('wait'); worker.postMessage({ type: 'stop' }); }
  btn.addEventListener('pointerdown', e => e.preventDefault());   // курсор остаётся в тексте
  btn.addEventListener('click', () => { if (st === 'off') load(); else if (st === 'ready') start(); else if (st === 'rec') stop(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); }); addEventListener('blur', () => { if (held) { held = false; stop(); } }); addEventListener('pagehide', closeMic);
  let near = false; new IntersectionObserver(e => { near = e.at(-1).isIntersecting; if (!near) stop(); }, { threshold: .15 }).observe(win);
  paint();
  return {
    lang(l) { L = l; paint(); }, get on() { return near && (st === 'ready' || st === 'rec'); },
    down() { if (st === 'rec') { stop(); return; } held = true; start(); }, up() { if (held) { held = false; stop(); } }
  };
}
