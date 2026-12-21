"""Takes the README's screenshots into docs/images, compressed losslessly.

  pip install playwright pyoxipng
  playwright install chromium
  python3 tools/readme_screenshots.py
"""
from pathlib import Path
import oxipng
from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parent.parent
APP = (REPO / 'web' / 'index.html').as_uri()
OUT = REPO / 'docs' / 'images'
PHONE = dict(viewport={'width': 390, 'height': 844}, device_scale_factor=3, is_mobile=True, has_touch=True)
SHOTS = [   # name, browser, link, tab to open
    ('desktop', dict(viewport={'width': 1440, 'height': 900}, device_scale_factor=2),
     '?instrument=guitar&scale=A-minor-pentatonic&chord=A-m7&list=D-m7_E-m7', None),
    ('phone-neck', PHONE, '?instrument=guitar&scale=G-major&chord=G-maj&list=C-maj_D-maj', None),
    ('phone-chord', PHONE, '?instrument=ukulele&scale=C-major&chord=A-min.2-0-0-0&list=F-maj_G-maj', 'chord'),
]

with sync_playwright() as p:
    browser = p.chromium.launch()
    for name, opts, link, tab in SHOTS:
        ctx = browser.new_context(color_scheme='dark', reduced_motion='reduce', **opts)
        page = ctx.new_page()
        page.goto(APP); page.evaluate('localStorage.clear()')
        page.goto(APP + link); page.wait_for_timeout(800)
        if tab:
            page.click(f'.tab[data-tab="{tab}"]'); page.wait_for_timeout(800)
        if not opts.get('has_touch'):
            page.mouse.move(0, 0)   # no hover
        page.wait_for_timeout(300)
        path = OUT / f'{name}.png'
        page.screenshot(path=str(path))
        oxipng.optimize(path, level=4, strip=oxipng.StripChunks.safe())
        print(path.relative_to(REPO))
        ctx.close()
    browser.close()
