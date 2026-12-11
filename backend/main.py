from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
import httpx
import json
import asyncio
import os
from typing import Optional
from dotenv import load_dotenv

load_dotenv()

app = FastAPI(title="AutoVerse API", description="Car data and image search API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:4173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

CARQUERY_BASE  = "https://www.carqueryapi.com/api/0.3/"
COMMONS_API    = "https://commons.wikimedia.org/w/api.php"
WIKI_API       = "https://en.wikipedia.org/w/api.php"
WIKI_REST      = "https://en.wikipedia.org/api/rest_v1"
UNSPLASH_API   = "https://api.unsplash.com"

UNSPLASH_ACCESS_KEY = os.getenv("UNSPLASH_ACCESS_KEY", "")

CARQUERY_HEADERS = {
    "User-Agent": "AutoVerse/1.0 (car enthusiast application)",
    "Accept": "text/javascript,application/json,*/*",
    "Referer": "https://www.carqueryapi.com/",
}

VALID_MIMES = {"image/jpeg", "image/jpg", "image/png", "image/webp"}

# ── CarQuery helper ────────────────────────────────────────────────────────────

async def carquery_get(params: dict) -> dict:
    """Proxy a request to CarQuery API, handling its JSONP response format."""
    async with httpx.AsyncClient(timeout=20.0) as client:
        try:
            response = await client.get(
                CARQUERY_BASE,
                params={**params, "callback": "cb"},
                headers=CARQUERY_HEADERS,
            )
            response.raise_for_status()
            text = response.text.strip()

            if text.startswith("cb("):
                inner = text[3:].rstrip(");").rstrip(")")
                return json.loads(inner)

            return response.json()

        except httpx.HTTPStatusError as e:
            raise HTTPException(status_code=502, detail=f"CarQuery API returned {e.response.status_code}")
        except Exception as e:
            raise HTTPException(status_code=502, detail=f"CarQuery error: {str(e)}")


# ── CarQuery endpoints ─────────────────────────────────────────────────────────

@app.get("/api/makes")
async def get_makes():
    data = await carquery_get({"cmd": "getMakes"})
    return [
        {
            "make_id": m["make_id"],
            "make_display": m["make_display"],
            "make_country": m.get("make_country", ""),
            "make_is_common": m.get("make_is_common", "0") == "1",
        }
        for m in data.get("Makes", [])
    ]


@app.get("/api/models/{make}")
async def get_models(make: str):
    data = await carquery_get({"cmd": "getModels", "make": make})
    return [
        {"model_name": m["model_name"], "model_make_id": m["model_make_id"]}
        for m in data.get("Models", [])
    ]


@app.get("/api/years/{make}/{model}")
async def get_years(make: str, model: str):
    data = await carquery_get({"cmd": "getTrims", "make": make, "model": model})
    years = sorted(
        set(t["model_year"] for t in data.get("Trims", []) if t.get("model_year")),
        reverse=True,
    )
    return years


@app.get("/api/trims/{make}/{model}/{year}")
async def get_trims(make: str, model: str, year: str):
    data = await carquery_get({"cmd": "getTrims", "make": make, "model": model, "year": year})
    trims = data.get("Trims", [])
    if not trims:
        raise HTTPException(status_code=404, detail=f"No trims found for {year} {make} {model}")
    return trims


# ── Unsplash image helpers ─────────────────────────────────────────────────────

async def _unsplash_search_single(client: httpx.AsyncClient, query: str, per_page: int = 5) -> list[dict]:
    """Search Unsplash for photos with a single query. Returns formatted image dicts."""
    if not UNSPLASH_ACCESS_KEY:
        return []
    try:
        resp = await client.get(
            f"{UNSPLASH_API}/search/photos",
            params={
                "query": query,
                "per_page": per_page,
                "orientation": "landscape",
            },
            headers={"Authorization": f"Client-ID {UNSPLASH_ACCESS_KEY}"},
            timeout=10.0,
        )
        if resp.status_code != 200:
            return []
        data = resp.json()
        results = []
        for photo in data.get("results", []):
            results.append({
                "url": photo["urls"].get("regular", photo["urls"]["small"]),
                "fullUrl": photo["urls"]["full"],
                "width": photo["width"],
                "height": photo["height"],
                "title": photo.get("description") or photo.get("alt_description") or query,
                "source": "Unsplash",
                "sourceUrl": photo["links"]["html"],
                "photographerName": photo["user"]["name"],
                "photographerUrl": photo["user"]["links"]["html"],
                "downloadUrl": photo["links"]["download_location"],
            })
        return results
    except Exception:
        return []


async def _unsplash_search(client: httpx.AsyncClient, make: str, model: str, year: str) -> list[dict]:
    """Try multiple Unsplash queries from specific to broad, deduplicate results."""
    if not UNSPLASH_ACCESS_KEY:
        return []
    queries = []
    if year:
        queries.append(f"{year} {make} {model} car")
    queries.append(f"{make} {model} car")
    if year:
        queries.append(f"{make} {model} {year}")

    all_results = await asyncio.gather(*[_unsplash_search_single(client, q, 5) for q in queries])

    seen_ids: set[str] = set()
    merged: list[dict] = []
    for batch in all_results:
        for img in batch:
            url = img["sourceUrl"]
            if url not in seen_ids:
                seen_ids.add(url)
                merged.append(img)

    return merged[:5]


async def _unsplash_trigger_download(client: httpx.AsyncClient, download_url: str):
    """Trigger Unsplash download endpoint (required by API TOS)."""
    if not UNSPLASH_ACCESS_KEY or not download_url:
        return
    try:
        await client.get(
            download_url,
            headers={"Authorization": f"Client-ID {UNSPLASH_ACCESS_KEY}"},
            timeout=5.0,
        )
    except Exception:
        pass


# ── Wikimedia Commons image helpers ───────────────────────────────────────────

async def _commons_search(client: httpx.AsyncClient, query: str, limit: int = 25) -> list[str]:
    """Search Wikimedia Commons File namespace, return list of File: titles."""
    try:
        resp = await client.get(
            COMMONS_API,
            params={
                "action": "query",
                "list": "search",
                "srsearch": query,
                "srnamespace": "6",       # File namespace only
                "srlimit": str(limit),
                "format": "json",
                "origin": "*",
            },
            timeout=10.0,
        )
        hits = resp.json().get("query", {}).get("search", [])
        return [h["title"] for h in hits]
    except Exception:
        return []


async def _fetch_image_infos(client: httpx.AsyncClient, titles: list[str]) -> list[dict]:
    """Batch-fetch imageinfo for a list of File titles; returns filtered image dicts."""
    if not titles:
        return []
    try:
        resp = await client.get(
            COMMONS_API,
            params={
                "action": "query",
                "titles": "|".join(titles[:20]),   # API max
                "prop": "imageinfo",
                "iiprop": "url|mime|size",
                "iiurlwidth": "1200",               # generate a 1200-wide thumbnail URL
                "format": "json",
                "origin": "*",
            },
            timeout=10.0,
        )
        pages = resp.json().get("query", {}).get("pages", {})
        results = []
        for page_id, page in pages.items():
            if int(page_id) < 0:        # -1 = not found
                continue
            ii_list = page.get("imageinfo", [])
            if not ii_list:
                continue
            ii = ii_list[0]

            mime = ii.get("mime", "")
            if mime not in VALID_MIMES:
                continue

            # Use thumburl (1200px) when available, else full url
            display_url = ii.get("thumburl") or ii.get("url", "")
            full_url    = ii.get("url", "")

            if not display_url:
                continue

            width  = ii.get("thumbwidth")  or ii.get("width",  0)
            height = ii.get("thumbheight") or ii.get("height", 0)

            # Reject very small images
            if width < 350 or height < 200:
                continue

            # Reject very portrait images (logos, interior detail shots)
            if height > 0 and width / height < 0.8:
                continue

            results.append({
                "url":     display_url,
                "fullUrl": full_url,
                "mime":    mime,
                "width":   width,
                "height":  height,
                "title":   page.get("title", "").replace("File:", "").rsplit(".", 1)[0],
                "source":  "Wikimedia Commons",
                "sourceUrl": f"https://commons.wikimedia.org/wiki/{page.get('title','').replace(' ', '_')}",
            })
        return results
    except Exception:
        return []


def _relevance_score(img: dict, make: str, model: str, year: str) -> float:
    """Higher score = more relevant. PNG gets bonus; year match gets bonus."""
    title = img["title"].lower()
    make_words  = [w for w in make.lower().split()  if len(w) > 2]
    model_words = [w for w in model.lower().split() if len(w) > 2]

    score = 0.0
    if any(w in title for w in make_words):  score += 2.0
    if any(w in title for w in model_words): score += 2.0
    if year and year in title:               score += 3.0   # year in filename is very specific
    if img.get("mime") == "image/png":       score += 1.0   # PNG may be transparent
    score += min(img.get("width", 0), 2400) / 2400          # prefer larger images
    return score


async def _wikipedia_article_images(client: httpx.AsyncClient, make: str, model: str, year: str) -> list[dict]:
    """
    Grab images from the Wikipedia article about the car.
    Returns the lead image plus any additional images from the article body.
    """
    queries = [f"{year} {make} {model}", f"{make} {model}"] if year else [f"{make} {model}"]
    for q in queries:
        try:
            search = await client.get(
                WIKI_API,
                params={"action": "query", "list": "search", "srsearch": q,
                        "format": "json", "srlimit": 5, "origin": "*"},
                timeout=8.0,
            )
            hits = search.json().get("query", {}).get("search", [])
            for hit in hits:
                title = hit["title"].replace(" ", "_")

                # Check lead image via summary
                summary = await client.get(
                    f"{WIKI_REST}/page/summary/{title}",
                    headers={"Accept": "application/json"},
                    timeout=8.0,
                )
                if summary.status_code != 200:
                    continue
                sdata = summary.json()
                desc = (sdata.get("description", "") + " " + sdata.get("extract", "")).lower()
                if not any(kw in desc for kw in ("automobile", "car", "vehicle", "motor", "sedan", "coupe", "suv", "truck", "hatchback", "wagon", "pickup", "minivan", "crossover")):
                    continue

                page_url = sdata.get("content_urls", {}).get("desktop", {}).get("page", "")
                results: list[dict] = []
                seen_urls: set[str] = set()

                # Lead image
                original  = sdata.get("originalimage", {}).get("source", "")
                thumbnail = sdata.get("thumbnail", {}).get("source", "")
                lead_url  = original or thumbnail
                if lead_url:
                    seen_urls.add(lead_url)
                    results.append({
                        "url":       lead_url,
                        "fullUrl":   lead_url,
                        "mime":      "image/jpeg",
                        "width":     sdata.get("originalimage", {}).get("width", 800),
                        "height":    sdata.get("originalimage", {}).get("height", 500),
                        "title":     sdata.get("title", f"{make} {model}"),
                        "source":    "Wikipedia",
                        "sourceUrl": page_url,
                    })

                # Also fetch all images from the article via MediaWiki API
                try:
                    img_resp = await client.get(
                        WIKI_API,
                        params={
                            "action": "query",
                            "titles": hit["title"],
                            "prop": "images",
                            "imlimit": "50",
                            "format": "json",
                            "origin": "*",
                        },
                        timeout=8.0,
                    )
                    pages = img_resp.json().get("query", {}).get("pages", {})
                    file_titles = []
                    for p in pages.values():
                        for img in p.get("images", []):
                            ft = img["title"]
                            # Only keep photo-like files, skip icons/logos/svgs
                            lower = ft.lower()
                            if any(lower.endswith(ext) for ext in (".jpg", ".jpeg", ".png", ".webp")):
                                if not any(skip in lower for skip in ("logo", "icon", "flag", "map", "emblem", "seal", "coat_of_arms", "commons-logo", "wiki")):
                                    file_titles.append(ft)

                    if file_titles:
                        infos = await _fetch_image_infos(client, file_titles[:20])
                        for info in infos:
                            if info["url"] not in seen_urls:
                                seen_urls.add(info["url"])
                                info["source"] = "Wikipedia"
                                info["sourceUrl"] = page_url
                                results.append(info)
                except Exception:
                    pass

                if results:
                    return results[:5]
        except Exception:
            continue
    return []


# ── Car images endpoint ────────────────────────────────────────────────────────

@app.get("/api/car-images")
async def get_car_images(
    make:  str = Query(...),
    model: str = Query(...),
    year:  str = Query(""),
):
    """
    Return up to 5 photos of the requested car.
    Cascade: Unsplash → Wikipedia article images → Wikimedia Commons search.
    """
    year_prefix = f"{year} " if year else ""

    async with httpx.AsyncClient(follow_redirects=True) as client:
        # 1) Try Unsplash first (most likely to have nice photos)
        unsplash_results = await _unsplash_search(client, make, model, year)
        if unsplash_results:
            # Trigger download tracking for displayed photos (Unsplash TOS)
            download_tasks = [
                _unsplash_trigger_download(client, img["downloadUrl"])
                for img in unsplash_results
                if img.get("downloadUrl")
            ]
            if download_tasks:
                await asyncio.gather(*download_tasks)
            return unsplash_results

        # 2) Wikipedia article images (accurate for specific models)
        wiki_imgs = await _wikipedia_article_images(client, make, model, year)
        if wiki_imgs:
            return wiki_imgs

        # 3) Fallback: Wikimedia Commons broad search
        queries = [
            f"{year_prefix}{make} {model}",
            f"{make} {model}",
            f"{make} {model} automobile",
        ]

        collected_titles: list[str] = []
        seen_titles: set[str] = set()

        search_tasks = [_commons_search(client, q) for q in queries]
        all_results  = await asyncio.gather(*search_tasks)

        for title_list in all_results:
            for t in title_list:
                if t not in seen_titles:
                    seen_titles.add(t)
                    collected_titles.append(t)

        all_infos: list[dict] = []
        chunk_tasks = [
            _fetch_image_infos(client, collected_titles[i : i + 20])
            for i in range(0, min(len(collected_titles), 60), 20)
        ]
        chunks = await asyncio.gather(*chunk_tasks)
        for chunk in chunks:
            all_infos.extend(chunk)

        seen_urls: set[str] = set()
        unique_infos: list[dict] = []
        for img in all_infos:
            if img["url"] not in seen_urls:
                seen_urls.add(img["url"])
                unique_infos.append(img)

        unique_infos.sort(
            key=lambda img: _relevance_score(img, make, model, year),
            reverse=True,
        )
        top = unique_infos[:5]

    return top


# ── Health check ───────────────────────────────────────────────────────────────

@app.get("/api/health")
async def health():
    return {"status": "ok"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
