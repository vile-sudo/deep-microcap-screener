# The India site's script

These files are `/static/app.js`. There is no `app.js` on disk: the server joins the files in this
folder, in file-name order, each time one of them changes (`backend/app/app_bundle.py`).

| File | What is in it |
|---|---|
| `00-prelude.js` | Runs first: `"use strict"` and `fetchJSON` |
| `10-core.js` | Loads the board's data; icons, stat tiles, shared state, switching pages, the menu |
| `20-board.js` … `24-url-columns-export.js` | Screens: filters, the table, the scorecard drawer, transcripts, watchlist, compare, the URL, CSV |
| `30-charts.js` … `35-market.js` | Screen any Chart, Movers, Deals, IPO Reports, News, Market |
| `40-account.js` … `42-logic-gates.js` | Account menu, alerts and notifications, the admin's Logic Gates |
| `50-reports.js`, `51-sector-research.js` | Research Reports, Sector & Themes |
| `60-overview.js` … `62-companies.js` | Overview and the Today feed, Results Calendar, Companies and the company page |
| `70-results-preview.js`, `71-marginpulse.js` | Results Preview, MarginPulse |
| `72-sector-strength.js` … `74-sector-strength-charts.js` | Sector Strength: the page, the compare view, the charts |
| `90-start.js` | The last lines of start-up: restore the URL's state and open the first page |
| `99-run.js` | Runs last: calls `boot()` and shows a message if it fails |

## What to know before editing

- **Everything from `10-` to `90-` is the inside of one function, `boot()`.** The join adds its opening
  line after `00-prelude.js` and its closing `}` before `99-run.js`. So every file can use anything
  declared in any other, exactly as when this was one file.
- **Order matters for `const` and `let`.** A function can be called from an earlier file, but a `const`
  cannot be read before the line that declares it has run. Keep a page's state next to its functions.
- **A new page gets a new file.** Pick a number that puts it after anything whose `const`s it reads at
  start-up. Nothing else needs registering.
- **A line number in a browser error is a line of the joined script.** From `backend/`:
  `python -m app.app_bundle where 6431` prints the file and line it came from.
- **After a change, bump `app.js?v=` in `frontend/index.html`** so browsers fetch the new script.
