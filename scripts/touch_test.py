"""Whole flow with simulated touch on a phone-sized screen, in live (real time) mode.
Runs the system-keyboard path (default on touch) and the drawn keyboard (?kb=1), then the edge cases."""
import pathlib, sys
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parents[1]
URL = (ROOT / 'index.html').as_uri()
ok = True

def report(name, checks):
    global ok
    failed = [k for k, v in checks.items() if not v]
    ok &= not failed
    print(('PASS ' if not failed else 'FAIL ') + name + ('' if not failed else f'  failed: {failed}'), f'({len(checks)} checks)')

with sync_playwright() as p:
    b = p.chromium.launch()
    runs = [(390, 760, 'no-preference', 'dark', 'preset'), (360, 740, 'reduce', 'dark', 'system keyboard'),
            (390, 760, 'no-preference', 'light', 'drawn keyboard'), (360, 740, 'reduce', 'light', 'preset')]
    for w, h, motion, theme, entry in runs:
        ctx = b.new_context(viewport={'width': w, 'height': h}, has_touch=True, is_mobile=True, reduced_motion=motion)
        pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        drawn = entry == 'drawn keyboard'
        pg.goto(f'{URL}?theme={theme}' + ('&kb=1' if drawn else '')); pg.wait_for_timeout(700); cdp = ctx.new_cdp_session(pg)
        k = min(w / 440, h / 900)
        state = lambda: pg.evaluate('VoicePins.state()')
        def touch(kind, x=None, y=None): cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if x is None else [{'x': x, 'y': y}]})
        def swipe(x0, y0, x1, y1, hold=0, rest=300):
            touch('touchStart', x0, y0); pg.wait_for_timeout(hold or 30)
            for i in range(1, 21): touch('touchMove', x0 + (x1 - x0) * i / 20, y0 + (y1 - y0) * i / 20); pg.wait_for_timeout(25)
            pg.wait_for_timeout(rest); s = state(); touch('touchEnd'); pg.wait_for_timeout(900); return s
        def keys(text):
            for i, ch in enumerate(text):
                if i and ch.isupper(): pg.locator('#kb [data-key="shift"]:visible').tap(); pg.wait_for_timeout(60)
                if ch == '?': pg.locator('#kb [data-key="123"]:visible').tap(); pg.wait_for_timeout(250)
                pg.locator(f'#kb [data-key="{"space" if ch == " " else ch.lower()}"]:visible').tap(); pg.wait_for_timeout(40)
        starts, dur = pg.evaluate('[VoicePins.starts, VoicePins.duration]'); target = min(starts[1:], key=lambda s: abs(s - dur / 2))
        r = pg.locator('#hit').bounding_box(); raw = min(dur - .5, target + 4.2); x = r['x'] + r['width'] * raw / dur; y = r['y'] + r['height'] / 2
        scrub = swipe(x, y, x + (target + .25 - raw) / .085 * k, y, hold=700)
        checks = {'snap': scrub['draft']['snapped']}
        if entry == 'preset':
            pg.get_by_role('button', name='Deadline', exact=True).tap(); want = 'Deadline'
        else:
            pg.locator('#namer input').tap(); pg.wait_for_timeout(900); want = 'Pricing call'
            checks['keyboard shown only when drawn'] = pg.locator('#kb').is_visible() == drawn
            if drawn:
                keys('Pricing call'); checks['capitalised by itself'] = pg.locator('#namer input').input_value() == want
                pg.locator('#kb [data-key="return"]:visible').tap()
            else:
                pg.keyboard.type(want); pg.locator('#pinit').tap()
        pg.wait_for_timeout(1500)
        checks['pin and name'] = [q['label'] for q in state()['pins']] == [want]
        pg.locator('.tag').tap(); pg.wait_for_timeout(600); checks['jump'] = state()['playing']
        t = pg.locator('.tag').bounding_box(); i = pg.locator('#input').bounding_box()
        swipe(t['x'] + t['width'] / 2, t['y'] + t['height'] / 2, i['x'] + i['width'] / 2, i['y'] + 8); checks['dock'] = state()['quote'] == 'docked'
        if drawn:
            pg.locator('#input').tap(); pg.wait_for_timeout(900)
            c = pg.locator('#composer').bounding_box(); kb = pg.locator('#kb').bounding_box()
            checks['composer sits above keyboard'] = c['y'] + c['height'] <= kb['y'] + 1
            keys('Can we move this to Friday?'); checks['reply typed'] = pg.locator('#input').input_value() == 'Can we move this to Friday?'
        else:
            pg.locator('#input').fill('Can we move this to Friday?')
        pg.locator('#send').tap(); pg.wait_for_timeout(2800)
        checks['send'] = state()['sent'] and state()['messages'] == 1
        checks['group reply'] = 'Friday works' in pg.inner_text('#answer')
        pg.locator('#sentslice').tap(); pg.wait_for_timeout(500)
        playing = state(); checks['replay'] = playing['playing'] and playing['until'] is not None
        pg.locator('#input').fill('Thank you'); pg.locator('#send').tap(); pg.wait_for_timeout(900)
        checks['second message keeps the first'] = pg.locator('.sent').count() == 2
        checks['theme'] = pg.evaluate('document.documentElement.dataset.theme') == theme
        checks['no errors'] = not errs
        report(f'{w}px {motion} {theme}, {entry}', checks); ctx.close()

    # edge cases, driven by mouse and keyboard
    pg = b.new_page(viewport={'width': 720, 'height': 900}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'{URL}?capture&theme=dark')
    def run(seconds): pg.evaluate(f'for(let i=0;i<{int(seconds * 60)};i++)VoicePins.frame(1/60)')
    state = lambda: pg.evaluate('VoicePins.state()')
    def hold(t): pg.mouse.move(239 + t / 48 * 256, 452); pg.mouse.down(); run(.8); pg.mouse.up(); run(1)
    def pin(t, label): hold(t); pg.locator('#namer input').fill(label); pg.locator('#namer input').press('Enter'); run(1.5)
    checks = {}
    hold(24); pg.mouse.click(360, 700); run(1); checks['tap outside cancels'] = state()['mode'] == 'idle' and not state()['pins']
    hold(24); pg.keyboard.press('Escape'); run(1); checks['Escape cancels'] = state()['mode'] == 'idle' and not state()['pins']
    hold(24); pg.mouse.click(263, 450); run(1); checks['dismiss tap does not press what is behind'] = not state()['playing']
    for t, label in [(8, 'Pricing call'), (15.2, 'Marketing budget'), (24, 'Deadline moved'), (33.4, 'Design review'), (41.1, 'Next steps')]: pin(t, label)
    boxes = sorted(pg.eval_on_selector_all('.tag', 'e => e.map(x => { const r = x.getBoundingClientRect(); return [r.left, r.right] })'))
    checks['five tags never overlap'] = len(boxes) == 5 and all(a[1] <= c[0] for a, c in zip(boxes, boxes[1:])) and boxes[-1][1] <= 503
    hold(4); run(.5); checks['sixth pin is refused with a reason'] = len(state()['pins']) == 5 and 'Hold a pin' in pg.inner_text('#toast')
    run(3)
    box = pg.locator('.tag').nth(1).bounding_box(); pg.mouse.move(box['x'] + box['width'] / 2, box['y'] + 12); pg.mouse.down(); run(.8); pg.mouse.up(); run(.4)
    checks['long press offers removal without playing'] = pg.locator('#remove').is_visible() and not state()['playing']
    pg.locator('#remove').click(); run(.8); checks['remove'] = len(state()['pins']) == 4
    pg.locator('.tag').first.focus(); pg.keyboard.press('Delete'); run(.5); checks['Delete key removes'] = len(state()['pins']) == 3
    pg.locator('#hit').focus(); pg.keyboard.press('Enter'); run(1); checks['Enter on waveform starts a pin'] = state()['mode'] == 'naming'
    pg.keyboard.press('Escape'); run(1)
    pg.locator('#input').fill('Hello'); pg.locator('#input').press('Enter'); run(1); checks['plain message sends'] = state()['messages'] == 1
    pg.locator('#input').fill('   '); pg.locator('#input').press('Enter'); run(.5); checks['blank message ignored'] = state()['messages'] == 1
    checks['no errors'] = not errs
    report('edge cases', checks)
    b.close()
sys.exit(0 if ok else 1)
