# Tools

Scripts for working on Frettle, none needed to run it. Each one says how to run it at its top.

- `accidentals.py`: builds `web/accidentals.woff2`, the font for ♯ ♭ 𝄪 𝄫
- `readme_screenshots.py`: takes the README's screenshots into `docs/images`
- `a11y_check.py`: accessibility check of a few screens with axe-core, in both themes
- `contrast_check.py`: colour contrast check of most screens and popups, in both themes
- `circle_fit.py`: checks the circle of fifths' labels fit, for every scale and root

## Left as is

The checks still report these colour pairs. They are kept on purpose, for the look:

- The pale numerals on pink chips (the "i" in "i Am7"): 3.35:1 dark, 3.47:1 light, under the 4.5:1 for small text. The chord name next to them passes
- The pink tags in the Share popup: 3.77:1, dark theme
- The teal interval labels: 4.45:1, light theme, just under 4.5:1
