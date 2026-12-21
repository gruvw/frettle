"""Runs the axe-core accessibility checker on a few screens, in both themes,
and lists what it finds.

  pip install playwright
  playwright install chromium
  python3 tools/a11y_check.py [path/to/axe.min.js]

Without a path, axe-core is loaded from jsDelivr.
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parent.parent
APP = (REPO / 'web' / 'index.html').as_uri()
AXE = sys.argv[1] if len(sys.argv) > 1 else None
CDN = 'https://cdn.jsdelivr.net/npm/axe-core@4/axe.min.js'
SCREENS = [   # name, size, link, phone
    ('guitar desktop', (1440, 900), 'instrument=guitar&scale=A-minor-pentatonic&chord=C-maj7&list=D-m7_E-m7', False),
    ('piano desktop', (1440, 900), 'instrument=piano&scale=A-minor-pentatonic&chord=C-maj', False),
    ('guitar phone', (390, 844), 'instrument=guitar&scale=G-major&chord=G-maj&list=C-maj', True),
]
RUN = """axe.run(document, { resultTypes: ['violations'] }).then((r) => r.violations.map((v) => ({
  id: v.id, impact: v.impact, n: v.nodes.length,
  ex: v.nodes.slice(0, 3).map((n) => n.target.join(' ') + ' :: ' + (n.any[0] || n.all[0] || n.none[0] || {}).message) })))"""

with sync_playwright() as p:
    browser = p.chromium.launch()
    for scheme in ('dark', 'light'):
        for name, (w, h), link, phone in SCREENS:
            ctx = browser.new_context(viewport={'width': w, 'height': h}, color_scheme=scheme, has_touch=phone, is_mobile=phone)
            page = ctx.new_page()
            page.goto(APP); page.evaluate('localStorage.clear()')
            page.goto(f'{APP}?{link}'); page.wait_for_timeout(500)
            page.add_script_tag(path=AXE) if AXE else page.add_script_tag(url=CDN)
            found = page.evaluate(RUN)
            print(f'== {scheme} / {name}: {len(found)} kinds of problem')
            for v in found:
                print(f"  {v['id']} ({v['impact']}), {v['n']} places")
                for ex in v['ex']:
                    print('     ', ex)
            ctx.close()
    browser.close()
