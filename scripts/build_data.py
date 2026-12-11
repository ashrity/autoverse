#!/usr/bin/env python3
"""
Build AutoVerse's static car database.

Sources (all free, US-government public domain):
  * EPA / DOE fueleconomy.gov "vehicles" dataset  – every make / model / year /
    trim sold in the US since 1984, with engine, drivetrain and efficiency data.
  * EPA "Data on Cars used for Testing Fuel Economy" – rated horsepower, which
    is matched onto the vehicles above by year, make, model, engine size and
    cylinder count.

Output (written to frontend/public/data/):
  index.json           – makes -> models -> years (small; loaded on page start)
  makes/<slug>.json    – every trim for one make (loaded on demand)

Usage:  python scripts/build_data.py [--cache DIR]
Needs:  pip install openpyxl
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import io
import json
import re
import shutil
import sys
import time
import urllib.request
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "frontend" / "public" / "data"

VEHICLES_URL = "https://www.fueleconomy.gov/feg/epadata/vehicles.csv.zip"
# Community mirror of the same dataset; lags behind, used only if the official
# download is unreachable.
VEHICLES_MIRROR = (
    "https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/"
    "all-vehicles-model/exports/csv?delimiter=%2C"
)
TESTCAR_PAGE = (
    "https://www.epa.gov/compliance-and-fuel-economy-data/"
    "data-cars-used-testing-fuel-economy"
)
USER_AGENT = "autoverse-data-builder/1.0 (static site build script)"


# ── download helpers ──────────────────────────────────────────────────────────

def fetch(url: str, cache: Path | None, name: str, tries: int = 3) -> bytes:
    if cache:
        hit = cache / name
        if hit.exists():
            return hit.read_bytes()
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=180) as resp:
                data = resp.read()
            if cache:
                cache.mkdir(parents=True, exist_ok=True)
                (cache / name).write_bytes(data)
            return data
        except Exception as exc:  # noqa: BLE001 - report and retry
            last = exc
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"download failed: {url}: {last}")


def read_csv(data: bytes) -> list[dict]:
    text = data.decode("utf-8-sig", errors="replace")
    rows = []
    for row in csv.DictReader(io.StringIO(text)):
        rows.append({(k or "").strip().lower(): (v or "").strip() for k, v in row.items()})
    return rows


# ── vehicles ──────────────────────────────────────────────────────────────────

def load_vehicles(cache: Path | None) -> tuple[list[dict], str]:
    try:
        raw = fetch(VEHICLES_URL, cache, "vehicles.csv.zip")
        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            inner = next(n for n in zf.namelist() if n.lower().endswith(".csv"))
            rows = read_csv(zf.read(inner))
        if len(rows) < 30000:
            raise RuntimeError(f"only {len(rows)} rows")
        return rows, "fueleconomy.gov"
    except Exception as exc:  # noqa: BLE001
        print(f"!! official EPA download failed ({exc}); using mirror", file=sys.stderr)
    rows = read_csv(fetch(VEHICLES_MIRROR, cache, "vehicles-mirror.csv"))
    if len(rows) < 30000:
        raise RuntimeError("mirror returned too few rows")
    return rows, "fueleconomy.gov (via opendatasoft mirror)"


def num(v, cast=float):
    try:
        x = cast(float(v))
    except (TypeError, ValueError):
        return None
    return x


def pos(v, cast=float):
    """Positive number or None (EPA uses 0 / -1 for 'not applicable')."""
    x = num(v, cast)
    return x if x is not None and x > 0 else None


def slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def tokens(s: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", s.lower())


def norm_make(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower())


def trim_label(model: str, base: str) -> str:
    """'911 Carrera 4S Cabriolet' with base '911' -> 'Carrera 4S Cabriolet'."""
    if base and model.lower().startswith(base.lower()):
        rest = model[len(base):].strip(" -/")
        return rest
    return model


# ── horsepower (EPA test-car lists) ───────────────────────────────────────────

def parse_testcar_rows(rows: list[dict]) -> list[tuple]:
    """Return (year, make_norm|None, model_tokens, litres|None, cyl|None, hp)."""
    out = []
    for r in rows:
        if "represented test veh model" in r:  # 2010+ layout
            year = num(r.get("model year"), int)
            make = norm_make(r.get("represented test veh make", ""))
            model = r.get("represented test veh model", "")
            litres = pos(r.get("test veh displacement (l)"))
            cyl = pos(r.get("# of cylinders and rotors"), int)
            hp = pos(r.get("rated horsepower"), int)
        elif "cl_nm" in r:  # 2000-2009 layout: no make, cubic inches
            year = num(r.get("mdlyr_dt"), int)
            make = None
            model = r.get("cl_nm", "")
            cid = pos(r.get("gbe_cid_msr"))
            litres = cid / 61.024 if cid else None
            cyl = pos(r.get("vc_cyl_cnt"), int)
            hp = pos(r.get("vc_rtd_hp_msr"), int)
        else:
            continue
        if not year or not hp or not model or hp > 2500:
            continue
        out.append((year, make, frozenset(tokens(model)), litres, cyl, hp))
    return out


def read_xlsx(data: bytes) -> list[dict]:
    import openpyxl  # imported lazily so --help works without it

    wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    ws = wb.worksheets[0]
    it = ws.iter_rows(values_only=True)
    header = [str(h or "").strip().lower() for h in next(it)]
    rows = []
    for vals in it:
        rows.append({h: ("" if v is None else str(v).strip()) for h, v in zip(header, vals)})
    return rows


def load_testcars(cache: Path | None) -> dict[int, list[tuple]]:
    by_year: dict[int, set] = defaultdict(set)
    try:
        page = fetch(TESTCAR_PAGE, cache, "testcar-page.html").decode("utf-8", "replace")
    except Exception as exc:  # noqa: BLE001
        print(f"!! could not read EPA test-car page ({exc}); no horsepower data", file=sys.stderr)
        return {}
    links = sorted(set(re.findall(r'href="(https://www\.epa\.gov/[^"]*te?stcar[^"]*\.(?:xlsx|csv))"', page)))
    for url in links:
        name = url.rsplit("/", 1)[1]
        try:
            data = fetch(url, cache, name)
            rows = read_xlsx(data) if name.endswith(".xlsx") else read_csv(data)
            parsed = parse_testcar_rows(rows)
        except Exception as exc:  # noqa: BLE001
            print(f"!! skipping {name}: {exc}", file=sys.stderr)
            continue
        for rec in parsed:
            by_year[rec[0]].add(rec)
        print(f"   test cars: {name}: {len(parsed)} rows")
    return {y: list(v) for y, v in by_year.items()}


GENERIC = {"2wd", "4wd", "awd", "fwd", "rwd", "4x4", "4x2", "ffv", "pickup", "truck",
           "wagon", "sedan", "coupe", "convertible", "hatchback", "van", "cab", "the"}


def match_hp(testcars: dict[int, list[tuple]], v: dict) -> int | None:
    make = norm_make(v["make"])
    vt = set(tokens(v["model"]))
    base = [t for t in tokens(v["basemodel"] or v["model"]) if t not in GENERIC]
    if not base:
        return None
    litres, cyl = pos(v.get("displ")), pos(v.get("cylinders"), int)

    for offset in (0, -1, 1, -2):
        best_key, best_hp = None, []
        for (_, c_make, c_tok, c_l, c_cyl, hp) in testcars.get(v["_year"] + offset, ()):
            if c_make is not None and not (c_make == make or c_make in make or make in c_make):
                continue
            if litres:
                if not c_l or abs(c_l - litres) > 0.08:
                    continue
                if cyl and c_cyl and cyl != c_cyl:
                    continue
            elif c_l and c_l > 0.05:
                continue  # electric car vs. combustion test vehicle
            if not all(t in c_tok for t in base):
                continue
            shared = len(vt & c_tok)
            key = (shared, -len(c_tok - vt))
            if best_key is None or key > best_key:
                best_key, best_hp = key, [hp]
            elif key == best_key:
                best_hp.append(hp)
        if best_hp:
            # Several equally good candidates: take the most common rating.
            return Counter(best_hp).most_common(1)[0][0]
    return None


# ── build ─────────────────────────────────────────────────────────────────────

def build_trim(v: dict, hp: int | None) -> dict:
    t = {
        "id": v["id"],
        "name": v["model"],
        "trim": trim_label(v["model"], v["basemodel"]),
        "displ": pos(v.get("displ")),
        "cyl": pos(v.get("cylinders"), int),
        "eng": v.get("eng_dscr") or None,
        "turbo": v.get("tcharger") in ("T", "true", "True") or None,
        "sc": v.get("scharger") == "S" or None,
        "drive": v.get("drive") or None,
        "trans": v.get("trany") or None,
        "fuel": v.get("fueltype1") or None,
        "fuel2": v.get("fueltype2") or None,
        "atv": v.get("atvtype") or None,
        "cls": v.get("vclass") or None,
        "city": pos(v.get("city08"), int),
        "hwy": pos(v.get("highway08"), int),
        "comb": pos(v.get("comb08"), int),
        "cityA": pos(v.get("citya08"), int),
        "hwyA": pos(v.get("highwaya08"), int),
        "combA": pos(v.get("comba08"), int),
        "co2": pos(v.get("co2tailpipegpm"), round),
        "range": pos(v.get("range"), int) or pos(v.get("rangea"), int),
        "motor": v.get("evmotor") or None,
        "charge240": pos(v.get("charge240")),
        "fuelCost": pos(v.get("fuelcost08"), int),
        "feScore": pos(v.get("fescore"), int),
        "ghgScore": pos(v.get("ghgscore"), int),
        "paxVol": pos(v.get("pv4"), int) or pos(v.get("pv2"), int) or pos(v.get("hpv"), int),
        "cargoVol": pos(v.get("lv4"), int) or pos(v.get("lv2"), int) or pos(v.get("hlv"), int),
        "startStop": v.get("startstop") == "Y" or None,
        "guzzler": bool(v.get("guzzler")) or None,
        "hp": hp,
    }
    return {k: val for k, val in t.items() if val not in (None, "", False)}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--cache", type=Path, default=None, help="directory to cache downloads in")
    args = ap.parse_args()

    print("-> downloading EPA vehicle database")
    vehicles, source = load_vehicles(args.cache)
    print(f"   {len(vehicles)} vehicle records from {source}")

    print("-> downloading EPA test-car lists (horsepower)")
    testcars = load_testcars(args.cache)

    # make -> model -> year -> [trims]
    tree: dict = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))
    seen = set()
    matched = total = 0
    for v in vehicles:
        year = num((v.get("year") or "")[:4], int)
        make, model = v.get("make"), v.get("model")
        if not (year and make and model):
            continue
        v["_year"] = year
        v["basemodel"] = v.get("basemodel") or model
        hp = match_hp(testcars, v) if testcars else None
        trim = build_trim(v, hp)
        sig = (make, year) + tuple(sorted((k, str(x)) for k, x in trim.items() if k not in ("id", "hp")))
        if sig in seen:
            continue
        seen.add(sig)
        total += 1
        matched += hp is not None
        tree[make][v["basemodel"]][year].append(trim)

    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "makes").mkdir(parents=True)

    index_makes = []
    years_all = []
    for make in sorted(tree, key=str.lower):
        slug = slugify(make)
        models_out, models_idx, count = {}, [], 0
        for model in sorted(tree[make], key=str.lower):
            by_year = tree[make][model]
            models_out[model] = {
                str(y): sorted(by_year[y], key=lambda t: (t["name"].lower(), t.get("displ") or 0, t.get("trans") or ""))
                for y in sorted(by_year, reverse=True)
            }
            ys = sorted(by_year, reverse=True)
            years_all += ys
            count += sum(len(by_year[y]) for y in ys)
            models_idx.append({"name": model, "years": ys})
        (OUT / "makes" / f"{slug}.json").write_text(
            json.dumps({"make": make, "models": models_out}, separators=(",", ":")), encoding="utf-8"
        )
        index_makes.append({"id": slug, "name": make, "count": count, "models": models_idx})

    index = {
        "generated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d"),
        "source": source,
        "trims": total,
        "withHp": matched,
        "yearMin": min(years_all),
        "yearMax": max(years_all),
        "makes": index_makes,
    }
    (OUT / "index.json").write_text(json.dumps(index, separators=(",", ":")), encoding="utf-8")

    print(f"-> wrote {len(index_makes)} makes, {total} trims "
          f"({matched} with horsepower), years {index['yearMin']}-{index['yearMax']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
