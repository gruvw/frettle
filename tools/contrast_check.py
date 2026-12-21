"""Checks colour contrast with axe-core on most screens and popups, in both
themes, and lists each failing colour pair with where it is.

  pip install playwright
  playwright install chromium
  python3 tools/contrast_check.py [path/to/axe.min.js]

Without a path, axe-core is loaded from jsDelivr.
"""
import collections, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parent.parent
APP = (REPO / 'web' / 'index.html').as_uri()
AXE = sys.argv[1] if len(sys.argv) > 1 else None
CDN = 'https://cdn.jsdelivr.net/npm/axe-core@4/axe.min.js'
W, P = (1440, 900), (390, 844)
MAIN = 'instrument=guitar&scale=A-minor-pentatonic&chord=C-maj7&list=D-m7_E-m7'
SCREENS = [   # name, size, link, steps: a selector to click, or 'js:' code to run
    ('main', W, MAIN, []),
    ('piano', W, 'instrument=piano&scale=A-minor-pentatonic&chord=C-maj&list=A-min', []),
    ('groups and octaves', W, MAIN, ['js:els.tglScaleGroups.click()', '#tglOctaves']),
    ('instrument menu', W, MAIN, ['#instrumentPicker']),
    ('capo menu', W, 'instrument=guitar&capo=2&chord=A-m7', ['#capoSelect']),
    ('tuning editor', W, MAIN, ['js:openTuneEdit()']),
    ('about', W, MAIN, ['#aboutOpen']),
    ('tuner', W, MAIN, ['#tunerOpen']),
    ('metronome', W, MAIN, ['#metroOpen']),
    ('name a chord', W, 'instrument=guitar&scale=C-major&chord=none', ['js:openNamer()']),
    ('share', W, MAIN, ['#shareOpen']),
    ('chord type menu', W, MAIN, ['#chordType']),
    ('reset', W, MAIN, ['#resetAll']),
    ('circle of fifths', W, 'instrument=guitar&scale=G-major&chord=E-min', ['js:openCircle()']),
    ('phone', P, 'instrument=guitar&scale=G-major&chord=G-maj&list=C-maj_D-maj', []),
    ('phone chord sheet', P, 'instrument=ukulele&scale=C-major&chord=A-min&list=F-maj_A-min', ['.tab[data-tab="chord"]']),
    ('phone scale sheet', P, 'instrument=guitar&scale=G-major&chord=G-maj', ['.tab[data-tab="scale"]']),
]
RUN = """axe.run(document, { runOnly: ['color-contrast'] }).then((r) => r.violations.flatMap((v) =>
  v.nodes.map((n) => [n.target.join(' '), (n.any[0] || {}).data || {}])))"""

with sync_playwright() as p:
    browser = p.chromium.launch()
    for scheme in ('dark', 'light'):
        found = collections.defaultdict(set)
        for name, (w, h), link, steps in SCREENS:
            phone = (w, h) == P
            ctx = browser.new_context(viewport={'width': w, 'height': h}, color_scheme=scheme, has_touch=phone, is_mobile=phone)
            page = ctx.new_page()
            page.goto(APP); page.evaluate('localStorage.clear()')
            page.goto(f'{APP}?{link}'); page.wait_for_timeout(400)
            for step in steps:
                page.evaluate(step[3:]) if step.startswith('js:') else page.click(step)
                page.wait_for_timeout(700)
            page.add_script_tag(path=AXE) if AXE else page.add_script_tag(url=CDN)
            for target, d in page.evaluate(RUN):
                found[(d.get('fgColor'), d.get('bgColor'), d.get('contrastRatio'))].add(f'{name}: {target[-70:]}')
            ctx.close()
        print(f'== {scheme}: {len(found)} failing colour pairs')
        for (fg, bg, ratio), where in sorted(found.items(), key=lambda kv: kv[0][2] or 0):
            print(f'  {fg} on {bg} = {ratio}:1, {len(where)} places')
            for spot in sorted(where)[:4]:
                print('     ', spot)
    browser.close()
