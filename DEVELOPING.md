# Development notes

A static, build-free site (plain JavaScript ES modules + SVG) for comparing ideal point estimates of members of the
U.S. Congress (Congresses 46-119, House and Senate) under different estimation assumptions.
GitHub Pages serves `docs/` as it is. Nothing is loaded from outside the site (no CDN, web fonts, npm packages or analytics).
All URLs are relative, so it works under `https://<user>.github.io/<repo>/`.

Commands below are run from the repository root.

## Layout

```
docs/                      <- published directory
  index.html  .nojekyll
  assets/
    app.js               entry point: loads data, state <-> URL hash, renders the active tab
    state.js             state defaults, hash parsing/serialising (pure)
    util.js              CSV parser, median/quantile/correlation, nice ticks, hash helpers (pure)
    data.js              data loading, indexing, per-congress/party statistics cache
    i18n.js              ja/en dictionary for all UI strings (measure names come from meta.json)
    dom.js               DOM/SVG helpers, tooltip, party colours/markers, plot frame, axes, picker
    ui.js                form controls, congress picker, member search, "how to read" box
    lineplot.js          time-series panel (crosshair, keyboard, table view)
    scatter.js           scatter panel (hover/click/keyboard picker, member highlight)
    timeseries.js distribution.js compare.js member.js about.js   one file per tab
    styles.css
  data/                  data files (contract below)
tools/
  make_mock_data.py      builds mock data from the canonical definitions (python3 standard library only)
  validate_data.mjs      checks a data directory against the data contract (node)
tests/*.test.mjs         unit tests (node --test)
tests/fixtures/data/     mock data used by the tests (the tests never read docs/data)
```

## View locally

```
python3 -m http.server --directory docs 8765
# open http://localhost:8765/
```

## Commands

```
node tools/validate_data.mjs [dir]            # default: docs/data
node tools/validate_data.mjs tests/fixtures/data
node --test tests/*.test.mjs                  # unit tests (use the glob; a bare directory does not work on node 26)
for f in docs/assets/*.js; do node --check "$f"; done
# mock data from the canonical definitions (fixed seed, reproducible). Default output: tests/fixtures/data
python3 tools/make_mock_data.py --src <HSall_members.csv> --meta <measures_meta.json> --methods <methods_src.json>
# refresh the published mock explicitly (the default never writes to docs/data): add --out docs/data
```

`measures_meta.json` and `methods_src.json` (the definitions of the measures and the text of the Methods tab) are made by the
estimation pipeline, which is not part of this repository; `tests/fixtures/data/meta.json` and `methods.json` are copies of them.
`HSall_members.csv` is Voteview's member file (https://voteview.com/data).

The mock takes only the member list (icpsr, name, party, state, district) from Voteview HSall_members.csv; every measure and
chamber-level series is synthetic, and meta.json says `"mock": true` (a banner is shown). Voteview's own scores
(DW-NOMINATE, Nokken-Poole: `nom_*`, `np_*`) are never written, and `validate_data.mjs` fails if such a column or a `nom`/`np`
measure appears. `br_aj` is mock for Congresses 102-116 only (the 101st and 117th are edge Congresses and show no value).
Coverage is computed from the values.

## Putting real data in

1. Copy the 6 files written by the export step of the estimation pipeline (`meta.json`, `scores_H.csv`, `scores_S.csv`,
   `members.csv`, `chamber_congress.csv`, `methods.json`) to `docs/data/`.
2. Run `node tools/validate_data.mjs` and make sure it prints `OK`.
3. Check `meta.json` has `"mock": false` (otherwise the mock banner stays).

## Data contract (`docs/data/`)

* `meta.json`: `schema_version` (2; version 1, up to December 2026, also had a `status` field on every measure and series,
  and its position measures other than `br_aj` were standardized within each chamber and Congress), `mock` (true shows a banner),
  congress range, parties, sources, measure groups,
  `measures[]` (id, group, label/desc/notes in ja+en, `columns` (1 or 2), `kind` position|percent,
  `time_comparable` none (standardized within each chamber and Congress) | members (put on one scale across Congresses and
  both chambers through members who served in more than one of them) | bills (bridged on identical bills) | definition
  (same definition in every Congress), `between_party`, `coverage`),
  and `chamber_series[]` (columns of `chamber_congress.csv`; `unit` is percent, correlation, points (percentage points, 1 decimal), sd (SD units, 2 decimals), count or index; points and sd get a zero reference line).
* `scores_H.csv`, `scores_S.csv`: `congress,icpsr,party_code,state,district` followed by every column named in `meta.measures[].columns`; empty = missing.
* `members.csv`: `icpsr,name,bioguide,born,died` (name quoted, "LASTNAME, First").
* `chamber_congress.csv`: `congress,chamber,n_members,n_rollcalls` plus one column per `chamber_series` id.
* `methods.json`: `sections[]` (id, title ja/en, body ja/en = array of paragraphs) and `references[]` (key, text).

Party is derived from `party_code`: 100 = D, 200 = R, anything else = O. The UI is built from `meta.json` only, so measures can be
added or removed without code changes. `sources[].url` may be null.

## URL state

`#/<tab>?key=value&...` with tabs `ts`, `dist`, `cmp`, `mem`, `about`. Only values that differ from the defaults are written.
Keys: `lang`; ts: `tm td tch tstat tidx tms tcs thl tfrom tto` (period); dist: `dm dc dv` (dv = sc | h1 | h2 for 2-D measures); cmp: `xm xd ym yd cc cch chl`; mem: `mem`.

## Behaviour notes

* Gap statistic is Republican minus Democrat. The index base is the first Congress with a value inside the selected period.
* Percent measures/series get an axis fitted to the values (clamped to 0-100), not fixed 0-100.
* Right-end line labels are spread vertically (at least 13px apart, order kept, inside the plot; clusters are centred on their end points); a thin leader line is drawn when a label moves more than 4px.
* `fetch` of the data files is retried twice (after 300 ms and 900 ms) on network errors and 5xx; 4xx is not retried.
* The "chamber-level series" picker is closed unless a series is selected (e.g. `tcs` in the URL); the user's own open/close choice is kept while the page is open (not in the URL).
* Time-series period: without `tfrom`/`tto` in the URL the x range is the main measure's coverage (`tm`); overlay measures and series do not widen it. The "All Congresses" button writes an explicit full range.
* A statistic the measure cannot have (e.g. `tstat=gap` for a measure with `between_party: false`) is reset to the default and the URL is rewritten; the statistic menu lists only usable statistics.
* `sources[].url` / `retrieved` may be null (nothing is shown for a null value).
* The Methods tab has an in-page contents list; its links scroll without changing the URL hash (the hash holds the app state).

## Colours

Democrat `#1f6fb5` (circle, solid line), Republican `#d0452f` (triangle, dashed), Other `#8f8f8f` (diamond, dotted; gray on purpose).
Parties are always told apart by marker shape / dash and by legends and tooltips as well as colour.
