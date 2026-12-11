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
import hashlib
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


def load_testcars(cache: Path | None) -> tuple[dict[int, list[tuple]], list[dict]]:
    """Returns (horsepower lookup by year, raw rows in the 2010+ layout)."""
    by_year: dict[int, set] = defaultdict(set)
    raw: list[dict] = []
    try:
        page = fetch(TESTCAR_PAGE, cache, "testcar-page.html").decode("utf-8", "replace")
    except Exception as exc:  # noqa: BLE001
        print(f"!! could not read EPA test-car page ({exc}); no horsepower data", file=sys.stderr)
        return {}, []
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
        raw += [r for r in rows if "represented test veh model" in r]
        print(f"   test cars: {name}: {len(parsed)} rows")
    return {y: list(v) for y, v in by_year.items()}, raw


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


# ── newest model years (EPA certification data) ──────────────────────────────
# The fuel-economy dataset lags behind new model years (and its mirror lags
# further). EPA's test-car lists are published earlier, so they are used to add
# models/years the main dataset does not cover yet. These entries have engine,
# power and drivetrain data but no fuel-economy label values.

TC_DRIVE = {
    "2-wheel drive, front": "Front-Wheel Drive",
    "2-wheel drive, rear": "Rear-Wheel Drive",
    "all wheel drive": "All-Wheel Drive",
    "4-wheel drive": "4-Wheel Drive",
    "part-time 4-wheel drive": "Part-time 4-Wheel Drive",
}


def tc_transmission(kind: str, gears: int | None) -> str | None:
    k = kind.lower()
    g = gears or ""
    if not k:
        return None
    if k.startswith("manual"):
        return f"Manual {g}-spd" if g else "Manual"
    if "continuously variable" in k:
        return f"Automatic (AV-S{g})" if ("selectable" in k and g) else "Automatic (variable gear ratios)"
    if k.startswith("automated manual"):
        if not g:
            return "Automatic"
        return f"Automatic (AM-S{g})" if "selectable" in k else f"Automatic (AM{g})"
    if k.startswith("semi-automatic") and g:
        return f"Automatic (S{g})"
    return f"Automatic {g}-spd" if g else "Automatic"


def tidy_model(name: str, make: str = "") -> str:
    name = re.sub(r"\s+", " ", name).strip()
    if name.isupper():
        name = " ".join(w.capitalize() if (w.isalpha() and len(w) >= 4) else w for w in name.split(" "))
    # "Ford Maverick AWD" filed under Ford -> "Maverick AWD"
    if make and name.lower().startswith(make.lower() + " "):
        name = name[len(make) + 1:]
    return name


# Spellings used in the test-car lists that differ from the main dataset.
MAKE_ALIASES = {"bmx": "bmw", "rangerover": "landrover", "mercedes": "mercedesbenz", "mercedesamg": "mercedesbenz"}


def squash(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower())


def supplement_from_testcars(tree: dict, rows: list[dict], vehicles: list[dict]) -> int:
    """Add (make, model, year) combinations the main dataset has no data for."""
    if not rows:
        return 0
    data_max = max(v["_year"] for v in vehicles if v.get("_year"))
    year_cap = dt.date.today().year + 2

    make_names = {norm_make(m): m for m in tree}

    def resolve_make(raw: str) -> str | None:
        key = norm_make(raw)
        key = MAKE_ALIASES.get(key, key)
        if not key or key.isdigit():
            return None  # junk rows
        if key in make_names:
            return make_names[key]
        # "Bugatti Rimac", "Pagani SpA", "INEOS Automotive Ltd" -> the known make
        for known_key, name in make_names.items():
            if len(known_key) >= 5 and key.startswith(known_key):
                return name
        name = raw.title() if raw.isupper() or raw.islower() else raw
        make_names[key] = name
        return name

    # Known model names per make, as (tokens, squashed name, base model, is_full_model_name)
    known: dict[str, list[tuple]] = defaultdict(set)
    for v in vehicles:
        if v.get("_year"):
            known[v["make"]].add((tuple(tokens(v["model"])), squash(v["model"]), v["basemodel"], True))
            known[v["make"]].add((tuple(tokens(v["basemodel"])), squash(v["basemodel"]), v["basemodel"], False))
    known = {m: sorted((k for k in ks if k[0]), key=lambda k: -len(k[1])) for m, ks in known.items()}

    cache: dict[tuple, tuple] = {}

    def place(make: str, model: str) -> tuple[str, str]:
        """Find the (make, base model) an EPA test-car model name belongs to."""
        key = (make, model)
        if key in cache:
            return cache[key]
        mt, flat = tuple(tokens(model)), squash(model)
        found = None
        # 1. same make: a known model/base name is a word-prefix of this one
        for t, _, base, _ in known.get(make, ()):
            if mt[: len(t)] == t:
                found = (make, base)
                break
        # 2. same make, ignoring spacing/punctuation ("C 300 4MATIC" = "C300 4matic")
        if not found:
            for _, sq, base, full in known.get(make, ()):
                if full and len(sq) >= 4 and flat.startswith(sq):
                    found = (make, base)
                    break
        # 3. filed under the parent company (MINI / Rolls-Royce under BMW, Lexus under Toyota)
        if not found:
            for other, entries in known.items():
                if other == make:
                    continue
                for t, _, base, full in entries:
                    strong = (full and len(t) >= 2) or (not full and len(t[0]) >= 5)
                    if strong and mt[: len(t)] == t:
                        found = (other, base)
                        break
                if found:
                    break
        cache[key] = found or (make, model)
        return cache[key]

    covered = {(make, base, year) for make in tree for base in tree[make] for year in tree[make][base]}
    seen, added = set(), 0
    for r in rows:
        year = num(r.get("model year"), int)
        raw_make = r.get("represented test veh make", "").strip()
        hp = pos(r.get("rated horsepower"), int)
        if not (year and raw_make and hp) or not (data_max <= year <= year_cap) or hp > 2500:
            continue
        make = resolve_make(raw_make)
        model = tidy_model(r.get("represented test veh model", ""), make or "")
        if not make or not model:
            continue
        make, base = place(make, model)
        if (make, base, year) in covered:
            continue

        litres = pos(r.get("test veh displacement (l)"))
        electric = not litres or litres < 0.05
        fuel_desc = r.get("test fuel type description", "").lower()
        gears = pos(r.get("# of gears"), int)
        trim = {
            "name": model,
            "trim": trim_label(model, base),
            "displ": None if electric else round(litres, 1),
            "cyl": None if electric else pos(r.get("# of cylinders and rotors"), int),
            "drive": TC_DRIVE.get(r.get("drive system description", "").lower()),
            "trans": tc_transmission(r.get("tested transmission type", ""), gears),
            "hp": hp,
            "prelim": True,
        }
        if electric and "hydrogen" in fuel_desc:
            trim.update(fuel="Hydrogen", atv="FCV")
        elif electric:
            trim.update(fuel="Electricity", atv="EV")
        elif "diesel" in fuel_desc:
            trim.update(fuel="Diesel", atv="Diesel")
        else:
            trim["fuel"] = "Gasoline"
            if re.search(r"\bphev\b|plug-in|e-hybrid", model, re.I):
                trim["atv"] = "Plug-in Hybrid"
            elif re.search(r"\bhybrid\b|\bhev\b", model, re.I):
                trim["atv"] = "Hybrid"
        trim = {k: val for k, val in trim.items() if val not in (None, "", False)}

        # One entry per distinct configuration (a car is tested many times)
        sig = (make, year) + tuple(sorted((k, str(x)) for k, x in trim.items() if k not in ("fuel", "atv")))
        if sig in seen:
            continue
        seen.add(sig)
        trim["id"] = "c" + hashlib.md5(repr(sig).encode()).hexdigest()[:9]
        tree[make][base][year].append(trim)
        added += 1
    return added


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
    testcars, testcar_rows = load_testcars(args.cache)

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

    extra = supplement_from_testcars(tree, testcar_rows, vehicles)
    if extra:
        print(f"   added {extra} trims for recent model years from EPA certification data")
    total += extra
    matched += extra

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
