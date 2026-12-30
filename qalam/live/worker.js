// Распознавание речи прямо в браузере: tinyasr (WebAssembly, Apache-2.0). Звук отсюда никуда не отправляется.
let x = null, model = 0, S = 0;
const enc = new TextEncoder(), dec = new TextDecoder(), mem = () => new Uint8Array(x.memory.buffer);
const str = p => { if (!p) return ''; const m = mem(); let e = p; while (m[e]) e++; return dec.decode(m.slice(p, e)); };
const put = b => { const p = x.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length]; };
const free = ([p, n]) => x.tinyasr_dealloc(p, n);
const send = p => postMessage({ type: 'events', ev: JSON.parse(str(p)) });
async function get(url, on) {
  const r = await fetch(url); if (!r.ok) throw new Error(url + ': ' + r.status);
  const parts = [], rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); on?.(value.length); }
  const blob = new Blob(parts), h = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  return h[0] === 31 && h[1] === 139 ? new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : blob.arrayBuffer();
}
async function init(total) {
  let got = 0; const on = n => postMessage({ type: 'progress', done: Math.min(1, (got += n) / total) });
  const wasm = async () => { try { const b = await get('tinyasr-relaxed.wasm', on); if (WebAssembly.validate(b)) return b; } catch {} return get('tinyasr.wasm', on); };
  const [w, vad, uz] = await Promise.all([wasm(), get('silero_vad.onnx.gz', on), get('uz.tzf.gz', on)]);
  postMessage({ type: 'unpack' });
  x = (await WebAssembly.instantiate(w, { env: { now: () => performance.now() / 1000 } })).instance.exports;
  const a = put(new Uint8Array(uz)), v = put(new Uint8Array(vad)), err = x.tinyasr_alloc(256);
  model = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 256); free(a); free(v); if (!model) throw new Error(str(err) || 'model');
  x.tinyasr_dealloc(err, 256); postMessage({ type: 'ready' });
}
function finish() { if (S) { send(x.tinyasr_session_finish(S)); x.tinyasr_session_free(S); S = 0; } }
let queue = Promise.resolve();
onmessage = e => { queue = queue.then(() => handle(e.data)).catch(err => postMessage({ type: 'error', text: String(err?.message || err) })); };
async function handle(m) {
  if (m.type === 'init') await init(m.total);
  else if (m.type === 'start') { finish(); const l = put(enc.encode(m.lang + '\0')), err = x.tinyasr_alloc(512); mem()[err] = 0; S = x.tinyasr_session_new(model, l[0], x.tinyasr_clock(), 1, 0, err, 512); const t = str(err); free(l); x.tinyasr_dealloc(err, 512); if (!S) throw new Error(t || 'session'); }
  else if (m.type === 'audio' && S) { const n = m.x.length, p = x.tinyasr_alloc(n * 4); new Float32Array(x.memory.buffer, p, n).set(m.x); try { send(x.tinyasr_session_push(S, p, n)); } finally { x.tinyasr_dealloc(p, n * 4); } }
  else if (m.type === 'stop') { finish(); postMessage({ type: 'stopped' }); }
}
