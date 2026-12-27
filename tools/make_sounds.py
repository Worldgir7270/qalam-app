# Генерирует мягкие звуки Qalam (WAV 44.1 кГц, моно). Запуск: python3 tools/make_sounds.py
import math, struct, wave, os, sys
SR = 44100
out = sys.argv[1] if len(sys.argv) > 1 else "assets/sounds"
os.makedirs(out, exist_ok=True)

def note(freq, dur, start, amp=0.5, bright=0.18):
    # «стеклянная» нота: основной тон + лёгкий обертон, быстрая атака, плавное затухание
    n = int(dur * SR); s0 = int(start * SR)
    res = []
    for i in range(n):
        t = i / SR
        env = min(1.0, t / 0.004) * math.exp(-t * 9.0)
        v = math.sin(2*math.pi*freq*t) + bright*math.sin(2*math.pi*freq*2*t) + 0.05*math.sin(2*math.pi*freq*3*t)
        res.append((s0 + i, amp * env * v))
    return res

def render(name, notes, total):
    buf = [0.0] * int(total * SR)
    for nt in notes:
        for idx, v in nt:
            if idx < len(buf): buf[idx] += v
    peak = max(abs(x) for x in buf) or 1
    fade = int(0.01 * SR)
    for i in range(fade): buf[-1-i] *= i / fade
    with wave.open(os.path.join(out, name + ".wav"), "w") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(b"".join(struct.pack("<h", int(x / peak * 0.8 * 32767)) for x in buf))

# начало записи: две ноты вверх (ре → ля), «слушаю»
render("qalam_start",  [note(587.3, 0.35, 0.0, 0.8), note(880.0, 0.45, 0.07)], 0.55)
# конец записи: две ноты вниз (ля → ре), «записал»
render("qalam_stop",   [note(880.0, 0.35, 0.0, 0.8), note(587.3, 0.45, 0.07)], 0.55)
# отмена: одна короткая низкая нота
render("qalam_cancel", [note(392.0, 0.30, 0.0, 0.8, 0.08)], 0.35)
# ничего не распознано: две одинаковые низкие ноты
render("qalam_error",  [note(311.1, 0.22, 0.0, 0.8, 0.08), note(311.1, 0.30, 0.13, 0.8, 0.08)], 0.45)
# скопировано: одна короткая высокая нота
render("qalam_copy",   [note(1174.7, 0.25, 0.0, 0.8, 0.1)], 0.3)
