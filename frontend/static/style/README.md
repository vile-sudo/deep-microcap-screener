# The stylesheet

These files are `/static/style.css`. There is no `style.css` on disk: the server joins the files in
this folder, in file-name order, each time one of them changes (`backend/app/app_bundle.py`).
Nothing is added between them, so the joined stylesheet is exactly these files end to end.

## What to know before editing

- **File order is the cascade.** A rule in a later file overrides the same rule in an earlier one.
  The stylesheet grew in layers, and several files restyle things an earlier file set up: the two
  "pass" files, the look, identity and design layers, and `90-sharp-pass.css`, which resets much of
  the decoration. If a change seems to have no effect, a later file is probably overriding it.
- **Where to put a new rule.** A page's own styles go in that page's file (`63-companies.css`,
  `93-marginpulse.css`, ...). Files numbered above `90` come after the sharp pass, so rules there are
  not overridden by it; a new page's file belongs there too.
- **The current look is `95-desk.css`.** It sets the typeface (Inter, served from `static/fonts/`),
  the navy masthead, the page and panel colours, and what "selected" looks like on buttons and tabs.
  Change the site-wide look there. Its dark-mode exceptions are hand-written in `static/dark-extra.css`.
- **Each file must be whole.** Do not leave a rule, a comment or an `@media` block open at the end of
  a file; a test checks this.
- **Dark mode is generated.** After any change here, run `python frontend/tools/build_dark_css.py`
  and commit `dark.css` with it; a test fails if it is out of date. Hand-written dark-mode fixes go
  in `dark-extra.css`.
- **Then bump `style.css?v=` (and `dark.css?v=`) in `frontend/index.html`** so browsers fetch the
  new stylesheet. `frontend/us.html` loads the same one.
- **A line number from the browser's inspector is a line of the joined stylesheet.** From `backend/`:
  `python -m app.app_bundle where 2790 css` prints the file and line it came from.
