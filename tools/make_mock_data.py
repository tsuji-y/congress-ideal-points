#!/usr/bin/env python3
"""Generate MOCK data for the site (site/docs/data/).

Real values: icpsr, name, party, state, district, read from Voteview HSall_members.csv (Congress >= 46,
House/Senate rows). The Voteview scores themselves (DW-NOMINATE, Nokken-Poole) are NEVER written to the
output: the script reads nominate_dim1/2 only to make plausible fake values.

Everything else is SYNTHETIC (see the FAKE MEASURE RECIPES below). The output is only for
developing the front end; meta.json says "mock": true (schema_version 2; measures and series carry no status key).

The measures, chamber-level series, groups, sources and methods text come from the definitions passed with
--meta / --methods (default: measures_meta.json and methods_src.json of the estimation pipeline, which sits next to
this site's folder in the author's workspace and is not part of this repository); only the values are fake.

Usage:  python3 tools/make_mock_data.py [--src HSall_members.csv] [--meta measures_meta.json]
                                         [--methods methods_src.json] [--out DIR]
Default --out is tests/fixtures/data (NOT docs/data, so real data is never overwritten by accident).
To refresh the published mock:  --out docs/data
Also writes a MOCK of the variant "noproc" (procedural votes excluded) to <out>/noproc/ and adds the matching
`variants` entry to meta.json (see the VARIANT RECIPE below). Its random draws come from a second seeded RNG, so the
default files do not depend on it.
Fixed seed: the output is reproducible.  Standard library only.
"""
import argparse
import csv
import json
import math
import os
import random
import statistics
from collections import defaultdict

SEED = 20261205
HERE = os.path.dirname(os.path.abspath(__file__))
# Default: the Voteview member file in the shared data folder of the author's workspace (four levels up from tools/);
# elsewhere pass --src with the path to a copy of HSall_members.csv downloaded from https://voteview.com/data
DEFAULT_SRC = os.path.join(HERE, "..", "..", "..", "..", "data", "NOMINATE", "voteview_20261205", "HSall_members.csv")
DEFAULT_OUT = os.path.join(HERE, "..", "tests", "fixtures", "data")
DEFAULT_META = os.path.join(HERE, "..", "..", "pipeline", "export", "measures_meta.json")
DEFAULT_METHODS = os.path.join(HERE, "..", "..", "pipeline", "export", "methods_src.json")
CMIN, CMAX = 46, 119

# ---------------------------------------------------------------------------------------------
# FAKE MEASURE RECIPES (all random draws come from one seeded RNG; z() = z-score within
# congress x chamber; "dev" = deviation from the party median within congress x chamber)
#   irt1       = z( nom_d1 + N(0, 0.12) )                       one dimension, standardized per congress
#   irt2_d1    = z( nom_d1 + N(0, 0.20) )
#   irt2_d2    = z( nom_d2 + N(0, 0.25) )
#   sg         = z( 0.9 * nom_d1 + N(0, 0.20) ), 3% set missing  ("lopsided votes only")
#   pirt       = dev(nom_d1) / sd_within_party + N(0, 0.25)       within-party position only
#   hier       = z( nom_d1 + state effect + N(0, 0.18) )         state effect ~ N(0, 0.08) per state-congress
#   hier_resid = hier - party median of hier + N(0, 0.10)        deviation from the covariate prediction
#   pu         = clip( 90 - 7*|dev(nom_d1)|/sd_within_party + 3*(c-46)/73 + N(0, 3), 20, 100 )   percent
#   br_aj      = one scale for both chambers: nom_d1 + 0.02*(c-109) + N(0, 0.15), standardized to mean 0 / sd 1 over
#                all rows of Congress 101-117; values are kept only for Congress 102-116 (the real display rule:
#                the 101st and 117th are edge Congresses)
# chamber series (per congress x chamber):
#   pu_vote_share = clip(45 + 25*(c-46)/73 + N(0, 3), 0, 100)
#   sg_party_sig_1d = clip(30 + 40*(c-46)/73 + N(0, 5), 0, 100);  sg_party_sig_2d = sg_party_sig_1d - 5 + N(0, 2)
#   irt1_cor_nom  = Pearson correlation of the fake irt1 with nom_d1 in that congress/chamber
#   n_rollcalls   = round(400 + 12*(c-46) + N(0, 60))  (fake)
#   irt1_pcp / irt2_pcp = clip(88 + 2*(c-46)/73 + N(0, 1.5) [+ 3 for 2-D], 0, 100)   percent
#   pirt_gain     = clip(4 + 6*(c-46)/73 + N(0, 1.5), 0, 100)    percentage points
#   hier_r2       = clip(55 + 20*(c-46)/73 + N(0, 4), 0, 100)    percent
#   hier_coef_rep / south_dem / south_rep = 0.6 + 0.4*(c-46)/73 / 0.8 - 0.8*(c-46)/73 / 0.2 + 0.6*(c-46)/73, + N(0, 0.1)   SD units
#   aj_link_cols  = round(120 + 6*(c-101) + N(0, 8)) per congress x chamber      count, Congress 101-117 only
#   aj_cosp_in    = round(900 + 150*(c-101) + N(0, 80))                         count, Congress 101-117 only
#   aj_bridge_votes = round(60 + 4*(c-101) + N(0, 6)), one value per Congress (same in both chambers)   count, 101-117 only
#   any other series id: random walk around 50 (percent) or 0 (others); proc_share (share of procedural votes) is then
#         emptied outside House 83-119 and Senate 91-119, where the real roll calls are not classified
# VARIANT RECIPE ("noproc": the version without procedural votes; the id is never "np", which is Voteview's Nokken-Poole)
#   congresses: House 83-119, Senate 91-119 (like the real classification, which starts where PIPC does)
#   rows: those rows of the default files in the variant's Congresses, with 3% dropped at random (members under 20 votes);
#         values = default value + noise (position measures N(0, 0.1); pu 1.5*N(0, 1) clipped to 0-100); an empty
#         default value stays empty; sg is empty for the whole House of the 100th and the whole Senate of the 110th
#         ("classified, but no value for the measure")
#   chamber_congress: one row per variant (chamber, Congress); n_members counts the kept rows; n_rollcalls = 80% of the
#         default; each series = default value + small noise, empty stays empty; the aj_* series are not in the variant;
#         proc_share is an empty column (as in the real export)
#   meta.json: measures / chamber_series with the Congresses that really have a finite value (series without any value,
#         such as proc_share, are left out)
# ---------------------------------------------------------------------------------------------

VARIANT_ID = "noproc"
VARIANT_CONGRESSES = {"H": range(83, 120), "S": range(91, 120)}
VARIANT_SEED = SEED + 1
VARIANT_DROP = 0.03
VARIANT_EMPTY_SG = {("H", 100), ("S", 110)}


def num(s):
    if s is None or s == "":
        return None
    try:
        v = float(s)
    except ValueError:
        return None
    return v if math.isfinite(v) else None


def zscore_groups(vals, groups):
    """vals: list of float|None; groups: list of keys. Returns z-scores (None stays None)."""
    by = defaultdict(list)
    for v, g in zip(vals, groups):
        if v is not None:
            by[g].append(v)
    st = {g: (statistics.mean(a), statistics.pstdev(a) or 1.0) for g, a in by.items() if len(a) > 1}
    out = []
    for v, g in zip(vals, groups):
        if v is None or g not in st:
            out.append(None)
        else:
            out.append((v - st[g][0]) / st[g][1])
    return out


def pearson(xs, ys):
    pairs = [(x, y) for x, y in zip(xs, ys) if x is not None and y is not None]
    if len(pairs) < 3:
        return None
    mx = statistics.mean(p[0] for p in pairs)
    my = statistics.mean(p[1] for p in pairs)
    sxx = sum((p[0] - mx) ** 2 for p in pairs)
    syy = sum((p[1] - my) ** 2 for p in pairs)
    sxy = sum((p[0] - mx) * (p[1] - my) for p in pairs)
    return sxy / math.sqrt(sxx * syy) if sxx > 0 and syy > 0 else None


def fmt(v, d=4):
    return "" if v is None else ("%." + str(d) + "f") % v


def party_of(code):
    return "D" if code == 100 else "R" if code == 200 else "O"


def read_rows(src):
    rows, seen = [], set()
    with open(src, newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["chamber"] not in ("House", "Senate"):
                continue
            c = int(r["congress"])
            if c < CMIN or c > CMAX:
                continue
            ch = "H" if r["chamber"] == "House" else "S"
            key = (c, ch, r["icpsr"])
            if key in seen:
                continue
            seen.add(key)
            pc = r["party_code"]
            rows.append({
                "congress": c, "ch": ch, "icpsr": int(r["icpsr"]),
                "party_code": int(float(pc)) if pc != "" else 0,
                "state": r["state_abbrev"], "district": int(float(r["district_code"] or 0)),
                "name": r["bioname"], "bioguide": r["bioguide_id"],
                "born": r["born"], "died": r["died"],
                "nom_d1": num(r["nominate_dim1"]), "nom_d2": num(r["nominate_dim2"]),  # used only to make fake values; never written out
            })
    rows.sort(key=lambda r: (r["congress"], r["ch"], r["state"], r["district"], r["icpsr"]))
    return rows


def make_measures(rows, rng):
    n = len(rows)
    g = [(r["congress"], r["ch"]) for r in rows]
    gp = [(r["congress"], r["ch"], party_of(r["party_code"])) for r in rows]
    # always draw the same number of random numbers per row so output is stable
    nz = [[rng.gauss(0, 1) for _ in range(10)] for _ in range(n)]
    miss = [rng.random() for _ in range(n)]
    state_eff = {}
    for r in rows:
        k = (r["congress"], r["state"])
        if k not in state_eff:
            state_eff[k] = rng.gauss(0, 0.08)

    def add(a, b):
        return None if a is None else a + b

    n1 = [r["nom_d1"] for r in rows]
    n2 = [r["nom_d2"] for r in rows]
    irt1 = zscore_groups([add(n1[i], 0.12 * nz[i][0]) for i in range(n)], g)
    irt2_d1 = zscore_groups([add(n1[i], 0.20 * nz[i][1]) for i in range(n)], g)
    irt2_d2 = zscore_groups([add(n2[i], 0.25 * nz[i][2]) for i in range(n)], g)
    sg = zscore_groups([None if (n1[i] is None or miss[i] < 0.03) else 0.9 * n1[i] + 0.20 * nz[i][3] for i in range(n)], g)
    hier = zscore_groups([None if n1[i] is None else n1[i] + state_eff[(rows[i]["congress"], rows[i]["state"])] + 0.18 * nz[i][4]
                          for i in range(n)], g)

    # party medians within congress x chamber x party
    def party_median(vals):
        by = defaultdict(list)
        for v, k in zip(vals, gp):
            if v is not None:
                by[k].append(v)
        return {k: statistics.median(a) for k, a in by.items()}, {k: (statistics.pstdev(a) or 1.0) for k, a in by.items()}

    med_n1, sd_n1 = party_median(n1)
    med_h, _ = party_median(hier)
    out = {}
    pirt, pu, hres, br = [], [], [], []
    for i, r in enumerate(rows):
        k = gp[i]
        c = r["congress"]
        if n1[i] is None:
            pirt.append(None); pu.append(None); hres.append(None); br.append(None)
            continue
        dev = n1[i] - med_n1[k]
        s = sd_n1[k]
        pirt.append(dev / s + 0.25 * nz[i][5])
        pu.append(max(20.0, min(100.0, 90 - 7 * abs(dev) / s + 3 * (c - 46) / 73 + 3 * nz[i][6])))
        hres.append((hier[i] - med_h[k]) + 0.10 * nz[i][7] if hier[i] is not None and k in med_h else None)
        br.append(n1[i] + 0.02 * (c - 109) + 0.15 * nz[i][8] if 101 <= c <= 117 else None)
    # one scale over all rows of Congress 101-117 (both chambers): mean 0, sd 1; then show only 102-116
    one = [(i, v) for i, v in enumerate(br) if v is not None]
    if one:
        mu = statistics.mean(v for _, v in one)
        sd = statistics.pstdev([v for _, v in one]) or 1.0
        for i, v in one:
            br[i] = (v - mu) / sd if 102 <= rows[i]["congress"] <= 116 else None
    out.update(irt1=irt1, irt2_d1=irt2_d1, irt2_d2=irt2_d2, sg=sg, pirt=pirt, hier=hier, hier_resid=hres, pu=pu, br_aj=br)
    return out


def chamber_series(rows, fake, rng, series_ids):
    by = defaultdict(list)
    for i, r in enumerate(rows):
        by[(r["congress"], r["ch"])].append(i)
    out = []
    walk = {}
    for c in range(CMIN, CMAX + 1):
        bridge_votes = max(1, round(60 + 4 * (c - 101) + 6 * rng.gauss(0, 1)))  # same in both chambers
        for ch in ("H", "S"):
            idx = by.get((c, ch), [])
            f = (c - 46) / 73
            pu_share = max(0, min(100, 45 + 25 * f + 3 * rng.gauss(0, 1)))
            s1 = max(0, min(100, 30 + 40 * f + 5 * rng.gauss(0, 1)))
            s2 = max(0, min(100, s1 - 5 + 2 * rng.gauss(0, 1)))
            cor = pearson([fake["irt1"][i] for i in idx], [rows[i]["nom_d1"] for i in idx])
            o = {
                "congress": c, "chamber": ch, "n_members": len(idx),
                "n_rollcalls": max(50, round(400 + 12 * (c - 46) + 60 * rng.gauss(0, 1))),
                "pu_vote_share": pu_share, "sg_party_sig_1d": s1, "sg_party_sig_2d": s2, "irt1_cor_nom": cor,
                "irt1_pcp": max(0, min(100, 88 + 2 * f + 1.5 * rng.gauss(0, 1))),
                "irt2_pcp": max(0, min(100, 91 + 2 * f + 1.5 * rng.gauss(0, 1))),
                "pirt_gain": max(0, min(100, 4 + 6 * f + 1.5 * rng.gauss(0, 1))),
                "hier_r2": max(0, min(100, 55 + 20 * f + 4 * rng.gauss(0, 1))),
                "hier_coef_rep": 0.6 + 0.4 * f + 0.1 * rng.gauss(0, 1),
                "hier_coef_south_dem": 0.8 - 0.8 * f + 0.1 * rng.gauss(0, 1),
                "hier_coef_south_rep": 0.2 + 0.6 * f + 0.1 * rng.gauss(0, 1),
                "aj_link_cols": max(1, round(120 + 6 * (c - 101) + 8 * rng.gauss(0, 1))) if 101 <= c <= 117 else None,
                "aj_cosp_in": max(1, round(900 + 150 * (c - 101) + 80 * rng.gauss(0, 1))) if 101 <= c <= 117 else None,
                "aj_bridge_votes": bridge_votes if 101 <= c <= 117 else None,
            }
            for sid in series_ids:
                if sid not in o:  # unknown series: random walk
                    k = (sid, ch)
                    walk[k] = walk.get(k, 50.0) + rng.gauss(0, 1.5)
                    o[sid] = walk[k]
            # the share of procedural votes exists only where the roll calls are classified (PIPC: House 83-, Senate 91-),
            # as in the real export; the draw above is kept so that the other mock values do not change
            if "proc_share" in o and c not in VARIANT_CONGRESSES[ch]:
                o["proc_share"] = None
            out.append(o)
    return out


def make_variant(rows, fake, cs, cols, src_meta):
    """Mock of the variant: kept row indexes, fake values by column, chamber rows and the variant meta.json."""
    rng = random.Random(VARIANT_SEED)
    keep, vfake = [], {c: {} for c in cols}
    for i, r in enumerate(rows):
        if r["congress"] not in VARIANT_CONGRESSES[r["ch"]]:
            continue
        drop = rng.random()
        z = {c: rng.gauss(0, 1) for c in cols}  # always the same number of draws per row
        if drop < VARIANT_DROP:
            continue
        keep.append(i)
        for c in cols:
            v = fake[c][i]
            if v is not None and c == "pu":
                v = max(0.0, min(100.0, v + 1.5 * z[c]))
            elif v is not None:
                v = v + 0.1 * z[c]
            if c == "sg" and (r["ch"], r["congress"]) in VARIANT_EMPTY_SG:
                v = None
            vfake[c][i] = v
    kept_by = defaultdict(int)
    for i in keep:
        kept_by[(rows[i]["congress"], rows[i]["ch"])] += 1
    series = [x for x in src_meta["chamber_series"] if not x["id"].startswith("aj_")]
    unit = {x["id"]: x.get("unit") for x in src_meta["chamber_series"]}
    vcs = []
    for o in cs:
        if o["congress"] not in VARIANT_CONGRESSES[o["chamber"]]:
            continue
        z = {x["id"]: rng.gauss(0, 1) for x in series}
        w = {"congress": o["congress"], "chamber": o["chamber"], "n_members": kept_by[(o["congress"], o["chamber"])],
             "n_rollcalls": max(30, round(0.8 * o["n_rollcalls"]))}
        for x in series:
            v, u = o.get(x["id"]), unit[x["id"]]
            if v is not None:
                if u == "percent":
                    v = max(0.0, min(100.0, v + 1.5 * z[x["id"]]))
                elif u == "correlation":
                    v = max(-1.0, min(1.0, v + 0.02 * z[x["id"]]))
                elif u == "count":
                    v = max(1, round(v * (1 + 0.03 * z[x["id"]])))
                elif u == "points":
                    v = max(0.0, v + 0.3 * z[x["id"]])
                else:
                    v = v + 0.05 * z[x["id"]]
            w[x["id"]] = v
        if "proc_share" in w:
            w["proc_share"] = None  # the real variant export leaves this column empty (its values are those of the default)
        vcs.append(w)

    def with_value(pairs):
        """pairs: (chamber, congress) with a value -> {"H": [...], "S": [...]} sorted."""
        out = {"H": set(), "S": set()}
        for ch, c in pairs:
            out[ch].add(c)
        return {ch: sorted(out[ch]) for ch in ("H", "S")}

    top = with_value((rows[i]["ch"], rows[i]["congress"]) for i in keep)
    measures = []
    for m in src_meta["measures"]:
        pairs = [(rows[i]["ch"], rows[i]["congress"]) for i in keep if any(vfake[c][i] is not None for c in m["columns"])]
        measures.append({"id": m["id"], "columns": m["columns"], "congresses": with_value(pairs)})
    # as in the real variant export: only the series with at least one value are listed
    vseries = [{"id": x["id"], "congresses": with_value((w["chamber"], w["congress"]) for w in vcs if w[x["id"]] is not None)}
               for x in series if any(w[x["id"]] is not None for w in vcs)]
    vmeta = {
        "schema_version": 2, "mock": True, "generated_at": "2026-12-06T00:00:00Z", "variant": VARIANT_ID,
        "congress_min": CMIN, "congress_max": CMAX, "congresses": top, "measures": measures, "chamber_series": vseries,
    }
    return {"keep": keep, "fake": vfake, "cs": vcs, "meta": vmeta}


def write_variant(out, rows, cols, sid, unit, v):
    d = os.path.join(out, VARIANT_ID)
    os.makedirs(d, exist_ok=True)
    for ch in ("H", "S"):
        with open(os.path.join(d, "scores_%s.csv" % ch), "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f, lineterminator="\n")
            w.writerow(["congress", "icpsr", "party_code", "state", "district"] + cols)
            for i in v["keep"]:
                r = rows[i]
                if r["ch"] != ch:
                    continue
                w.writerow([r["congress"], r["icpsr"], r["party_code"], r["state"], r["district"]] +
                           [fmt(v["fake"][c][i], 1 if c == "pu" else 4) for c in cols])
    with open(os.path.join(d, "chamber_congress.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["congress", "chamber", "n_members", "n_rollcalls"] + sid)
        for o in v["cs"]:
            w.writerow([o["congress"], o["chamber"], o["n_members"], o["n_rollcalls"]] +
                       [fmt(o.get(s_), 0 if unit[s_] == "count" else 3) for s_ in sid])
    with open(os.path.join(d, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(v["meta"], f, ensure_ascii=False, indent=1)
        f.write("\n")


def build_meta(meta_path, rows, fake, cs):
    """Definitions from --meta + computed coverage; every measure and series is marked mock."""
    src = json.load(open(meta_path, encoding="utf-8"))
    cong_with = defaultdict(set)  # column -> congresses with a value
    for i, r in enumerate(rows):
        for c in fake:
            if fake[c][i] is not None:
                cong_with[c].add(r["congress"])
    measures = []
    for m in src["measures"]:
        m = dict(m)
        cs_ = set().union(*[cong_with[c] for c in m["columns"]]) if m["columns"] else set()
        if not cs_:
            raise SystemExit("no values for measure %s (unknown columns %s?)" % (m["id"], m["columns"]))
        m["coverage"] = [min(cs_), max(cs_)]
        m.pop("status", None)
        measures.append(m)
    series = []
    for sr in src["chamber_series"]:
        sr = dict(sr)
        cgs = [o["congress"] for o in cs if o.get(sr["id"]) is not None]
        sr["coverage"] = [min(cgs), max(cgs)]
        sr.pop("status", None)
        series.append(sr)
    return {
        "schema_version": 2, "mock": True, "generated_at": "2026-12-06T00:00:00Z",
        "congress_min": CMIN, "congress_max": CMAX,
        "congresses": [{"congress": c, "start_year": 1789 + 2 * (c - 1), "end_year": 1791 + 2 * (c - 1)} for c in range(CMIN, CMAX + 1)],
        "parties": src["parties"], "sources": src["sources"], "groups": src["groups"],
        "measures": measures, "chamber_series": series,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=DEFAULT_SRC)
    ap.add_argument("--meta", default=DEFAULT_META)
    ap.add_argument("--methods", default=DEFAULT_METHODS)
    ap.add_argument("--out", default=DEFAULT_OUT)
    a = ap.parse_args()
    out = os.path.abspath(a.out)
    os.makedirs(out, exist_ok=True)
    rng = random.Random(SEED)
    rows = read_rows(a.src)
    fake = make_measures(rows, rng)
    src_meta = json.load(open(a.meta, encoding="utf-8"))
    cols = [c for m in src_meta["measures"] for c in m["columns"]]
    known = set(fake)
    missing = [c for c in cols if c not in known]
    if missing:
        raise SystemExit("no mock recipe for columns: %s" % missing)
    cs = chamber_series(rows, fake, rng, [x["id"] for x in src_meta["chamber_series"]])
    meta = build_meta(a.meta, rows, fake, cs)
    variant = make_variant(rows, fake, cs, cols, src_meta)
    meta["variants"] = [{"id": VARIANT_ID, "dir": VARIANT_ID + "/", "congresses": variant["meta"]["congresses"]}]

    for ch in ("H", "S"):
        with open(os.path.join(out, "scores_%s.csv" % ch), "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f, lineterminator="\n")
            w.writerow(["congress", "icpsr", "party_code", "state", "district"] + cols)
            for i, r in enumerate(rows):
                if r["ch"] != ch:
                    continue
                w.writerow([r["congress"], r["icpsr"], r["party_code"], r["state"], r["district"]] +
                           [fmt(fake[c][i], 1 if c == "pu" else 4) for c in cols])

    seen, mem = set(), []
    for r in rows:
        if r["icpsr"] in seen:
            continue
        seen.add(r["icpsr"])
        mem.append((r["icpsr"], r["name"], r["bioguide"], r["born"].split(".")[0], r["died"].split(".")[0]))
    mem.sort()
    with open(os.path.join(out, "members.csv"), "w", encoding="utf-8", newline="") as f:
        f.write("icpsr,name,bioguide,born,died\n")
        for icpsr, name, bio, born, died in mem:
            f.write('%d,"%s",%s,%s,%s\n' % (icpsr, name.replace('"', '""'), bio, born, died))

    sid = [x["id"] for x in src_meta["chamber_series"]]
    unit = {x["id"]: x.get("unit") for x in src_meta["chamber_series"]}
    with open(os.path.join(out, "chamber_congress.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["congress", "chamber", "n_members", "n_rollcalls"] + sid)
        for o in cs:
            w.writerow([o["congress"], o["chamber"], o["n_members"], o["n_rollcalls"]] + [fmt(o[s_], 0 if unit[s_] == "count" else 3) for s_ in sid])

    with open(os.path.join(out, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
        f.write("\n")
    with open(a.methods, encoding="utf-8") as f, open(os.path.join(out, "methods.json"), "w", encoding="utf-8") as g:
        json.dump(json.load(f), g, ensure_ascii=False, indent=1)
        g.write("\n")
    write_variant(out, rows, cols, sid, unit, variant)
    print("rows:", len(rows), "members:", len(mem), "variant rows:", len(variant["keep"]), "->", out)


if __name__ == "__main__":
    main()
