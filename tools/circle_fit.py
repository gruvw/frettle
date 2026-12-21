"""Checks that the circle of fifths fits at a screen width: every wedge
label inside its wedge, the centre text inside the centre, and the bottom
bar inside the popup, for every scale and root, with triads and with 7ths.

  pip install playwright
  playwright install chromium
  python3 tools/circle_fit.py [width, default 320]

"smallest label" is the most a label had to shrink (1: not at all).
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parent.parent
APP = (REPO / 'web' / 'index.html').as_uri()
WIDTH = int(sys.argv[1]) if len(sys.argv) > 1 else 320
CHECK = """() => {
  const A = COF_ARC, outside = [];
  let least = 1;
  for (const g of els.cofWheel.querySelectorAll('.cof-label')) {
    const w = cof.wedges[Number(g.dataset.k)];
    for (const t of g.children) {
      least = Math.min(least, Number(t.getAttribute('font-size')) / COF_SIZE[w.ring][t.classList.contains('cof-name') ? 0 : 1]);
      const b = t.getBBox(), slack = b.height * 0.12;   // the text box is taller than the letters
      const corners = [[b.x, b.y + slack], [b.x + b.width, b.y + slack], [b.x, b.y + b.height - slack], [b.x + b.width, b.y + b.height - slack]];
      const inside = corners.every(([x, y]) => {
        const dx = x - 200, dy = 200 - y, r = Math.hypot(dx, dy);
        let a = Math.atan2(dx, dy) - w.i * A; a = Math.atan2(Math.sin(a), Math.cos(a));
        return r <= COF_R[w.ring] - 1 && r >= COF_R[w.ring + 1] + 1 && Math.abs(a) < A / 2 && r * Math.sin(A / 2 - Math.abs(a)) >= 1;
      });
      if (!inside) outside.push(t.textContent);
    }
  }
  const centre = [...els.cofWheel.querySelectorAll('.cof-centre text')].every((t) => {
    const b = t.getBBox(), dy = Math.max(Math.abs(b.y + b.height * 0.15 - 200), Math.abs(b.y + b.height * 0.85 - 200));
    return b.width / 2 <= Math.sqrt(Math.max(0, (COF_R[3] - 2) ** 2 - dy ** 2));
  });
  const fits = (el) => el.scrollWidth <= el.clientWidth + 1;
  const bar = fits(els.cofRel) && fits(els.cofRel.parentElement) && fits(els.cof);
  return { outside, least, centre, bar };
}"""

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': WIDTH, 'height': 900}, color_scheme='dark')
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(APP); page.evaluate('localStorage.clear()')
    page.goto(APP + '?chord=C-maj&scale=C-major'); page.wait_for_timeout(1000)
    page.mouse.move(0, 0)
    page.evaluate('openCircle()'); page.wait_for_timeout(200)
    outside, problems, least = {}, set(), 1
    for scale in page.evaluate('ALL_SCALES.map((s) => s.id)'):
        for root in range(12):
            for sevenths in (False, True):
                r = page.evaluate('(a) => { Object.assign(state.scale, { on: true, root: a.root, type: a.scale, letter: null }); state.sevenths = a.sevenths; render(); return (' + CHECK + ')(); }',
                                  {'root': root, 'scale': scale, 'sevenths': sevenths})
                where = f"{scale}, root {root}{', 7ths' if sevenths else ''}"
                least = min(least, r['least'])
                for text in r['outside']:
                    outside.setdefault(text, where)
                if not r['centre']: problems.add(f'centre: {where}')
                if not r['bar']: problems.add(f'bottom bar: {where}')
    print(f'{WIDTH}px: smallest label {least:.2f}')
    print('labels outside their wedge:', outside or 'none')
    print('other problems:', sorted(problems) or 'none')
    print('page errors:', errors or 'none')
    browser.close()
