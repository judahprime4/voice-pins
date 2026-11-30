"""Records docs/demo-dark.mp4 and docs/demo-light.mp4 (1440x1800, 60 fps) by driving index.html with real pointer and keyboard input.
usage: python3 scripts/record.py [dark|light]   (needs Playwright with Chromium, NumPy, ffmpeg)"""
import json, pathlib, shutil, subprocess, sys, tempfile, wave
import numpy as np
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
THEME = sys.argv[1] if len(sys.argv) > 1 else 'dark'
assert THEME in ('dark', 'light'), 'theme must be dark or light'
FR = pathlib.Path(tempfile.mkdtemp()); OUT = ROOT / 'docs' / f'demo-{THEME}.mp4'; OUT.parent.mkdir(exist_ok=True); FPS = 60

with sync_playwright() as p:
    browser = p.chromium.launch(); page = browser.new_page(viewport={'width': 720, 'height': 900}, device_scale_factor=2)
    errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto((ROOT / 'index.html').as_uri() + f'?capture&theme={THEME}'); page.evaluate('document.fonts.ready')
    n = 0; mouse = [610.0, 780.0]; ring = {'a': 0.0, 'goal': 0.0, 's': 1.15, 'sg': 1.15}

    # Headless Chromium can hand back a half-painted frame. Capture until two shots agree.
    shot = lambda: page.screenshot(type='jpeg', quality=94, caret='initial')
    def settled():
        last = shot()
        for _ in range(5):
            again = shot()
            if again == last: break
            last = again
        return last

    def step(count=1):
        global n
        for _ in range(count):
            ring['a'] += (ring['goal'] - ring['a']) * .22; ring['s'] += (ring['sg'] - ring['s']) * .25
            page.evaluate("([x,y,a,s])=>{const t=document.getElementById('touch');t.style.translate=x+'px '+y+'px';t.style.opacity=a;t.style.scale=s;VoicePins.frame(1/60)}", [*mouse, ring['a'], ring['s']])
            (FR / f'{n:05d}.jpg').write_bytes(settled()); n += 1

    def glide(x, y, frames):
        sx, sy = mouse
        for i in range(1, frames + 1):
            k = i / frames; k = k * k * k * (k * (k * 6 - 15) + 10)
            mouse[0] = sx + (x - sx) * k; mouse[1] = sy + (y - sy) * k; page.mouse.move(*mouse); step()

    def appear(x, y):
        mouse[0], mouse[1] = x + 34, y + 46; ring['goal'] = 1; glide(x, y, 20)
    def down(): ring['sg'] = .82; page.mouse.down(); step(2)
    def up(): ring['sg'] = 1.15; page.mouse.up(); step(2)
    def centre(sel, fx=.5):
        b = page.locator(sel).bounding_box(); return b['x'] + b['width'] * fx, b['y'] + b['height'] / 2
    def tap(sel, fx=.5):
        appear(*centre(sel, fx)); step(4); down(); up(); ring['goal'] = 0

    state = lambda: page.evaluate('VoicePins.state()')
    starts = page.evaluate('VoicePins.starts'); dur = page.evaluate('VoicePins.duration')
    nearest = lambda f: min(starts[1:], key=lambda s: abs(s - dur * f))
    budget, deadline = nearest(.15), nearest(.5)
    X = lambda t: 239 + t / dur * 256

    def type_out(text):
        # No finger on screen: each key rises as its letter arrives, at an uneven, human pace.
        pace = [13, 11, 14, 10, 12, 15, 11, 13, 12, 10]       # frames per key: about five keys a second
        for i, ch in enumerate(text):
            if ch == '?':
                page.evaluate('VoicePins.numbers()'); step(18)
            page.keyboard.type(ch); step(17 if ch == ' ' else pace[i % len(pace)])

    def make_pin(target, label, quick, typed=False):
        raw = min(dur - .5, target + 4.2)
        appear(X(raw), 452); step(4); down(); step(26 if quick else 40)
        sx = mouse[0]; want = sx + (target + .25 - raw) / .085
        if not quick:
            glide(sx + (want - sx) * .4, 455, 28); step(12)
        glide(want, 456, 26 if quick else 46); step(14 if quick else 34)
        assert state()['draft']['snapped'], state()
        up(); ring['goal'] = 0; step(22 if quick else 36)
        if typed:
            tap('#namer input', .3); step(22)                    # the keyboard rises
            type_out(label)
            step(14); page.keyboard.press('Enter'); step(66)      # "done" lights up, the name folds into a pin
        else:
            tap(f'#namer .row button:has-text("{label}")'); step(48 if quick else 70)

    step(48)
    make_pin(deadline, 'Deadline', False)                     # hold, snap, pin
    make_pin(budget, 'Pricing call', True, typed=True)         # a second one, named in your own words
    tap('.tag[data-label="Deadline"]'); step(96)              # jump: the header becomes now-playing
    # carry the slice into a reply
    appear(*centre('.tag[data-label="Deadline"]')); step(4); down(); step(8)
    glide(mouse[0] - 26, mouse[1] + 74, 34); step(20)
    glide(388, 842, 46); step(6); up(); ring['goal'] = 0; step(46)
    assert state()['quote'] == 'docked', state()
    tap('#input', .35); step(24)                              # keyboard and composer rise together
    type_out('Can we do Friday?')
    step(14); page.keyboard.press('Enter'); step(190)         # sent; the group answers
    tap('#sentslice', .6); step(130)                           # tap the slice: hear that exact moment
    final = state(); events = page.evaluate('VoicePins.events')
    assert final['sent'] and len(final['pins']) == 2 and not errors, (final, errors)
    browser.close()

# Sound: soft interface cues, plus the real recording during playback when one is prepared.
sr = 44100; total = int(n / FPS * sr); mix = np.zeros(total + sr)
tones = {'lift': (300, 40, .12), 'snap': (1150, 75, .2), 'land': (420, 30, .2), 'pick': (520, 45, .13), 'dock': (360, 30, .16), 'send': (700, 28, .16), 'answer': (880, 24, .13)}
rng = np.random.default_rng(7)
for kind, ms, _ in events:
    if kind == 'key':  # a soft key click
        t = np.arange(int(sr * .035)) / sr
        s = (.05 * rng.standard_normal(len(t)) * np.exp(-t * 520) + .06 * np.sin(2 * np.pi * rng.uniform(1500, 1750) * t) * np.exp(-t * 210)) * np.minimum(1, t * 3000)
        i = int(ms / 1000 * sr); mix[i:i + len(s)] += s
    if kind in tones:
        f, decay, gain = tones[kind]; t = np.arange(int(sr * .18)) / sr
        s = gain * np.sin(2 * np.pi * f * t) * np.exp(-t * decay) * np.minimum(1, t * 600)
        i = int(ms / 1000 * sr); mix[i:i + len(s)] += s
voice_file = ROOT / 'assets' / 'voice.wav'
if 'window.VOICE = null' not in (ROOT / 'src' / 'voice-data.js').read_text() and voice_file.exists():
    with wave.open(str(voice_file)) as w:
        voice = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16) / 32768
    on = None
    for kind, ms, arg in events + [['pause', n / FPS * 1000, None]]:
        if on and kind in ('play', 'pause'):
            i = int(on[0] / 1000 * sr); j = int(on[1] * sr); length = max(0, min(int((ms - on[0]) / 1000 * sr), len(voice) - j, len(mix) - i))
            mix[i:i + length] += voice[j:j + length] * .9; on = None
        if kind == 'play': on = (ms, arg)
wav = FR / 'mix.wav'
with wave.open(str(wav), 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((np.clip(mix[:total], -1, 1) * 32767).astype(np.int16).tobytes())
seconds = n / FPS
assert seconds <= 29.9, f'{seconds:.2f}s is over the 30 second limit. Shorten the script; speeding up would rush the typing.'
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(FPS), '-i', str(FR / '%05d.jpg'), '-i', str(wav),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', '-t', f'{seconds:.3f}', str(OUT)], check=True)
shutil.rmtree(FR)
print(json.dumps({'seconds': round(seconds, 2), 'events': [(k, round(m / 1000, 1)) for k, m, _ in events if k != 'key'], 'keys': sum(k == 'key' for k, _, _ in events)}))
