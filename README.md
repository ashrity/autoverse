# AutoVerse — The Automotive Encyclopedia

Specs, interactive 3D models and photos for every car sold in the US since 1984.

**Live site:** https://ashrity.github.io/autoverse/

AutoVerse is a fully static site: there is no server to run or pay for. GitHub
Actions builds the car database and the site, and publishes it to GitHub Pages.

## Features

- **Instant search** — type "porsche 911" or "2019 civic" (press `/` to focus)
- **Browse** by make → model → year → trim, with shareable links for every car
- **Interactive 3D models** — the closest-matching community model for the
  selected year and trim, embedded from Sketchfab
- **Photos** — year- and trim-matched photos from Wikimedia Commons, used when
  no 3D model exists (and always available in the Photos tab)
- **Spec sheets** — horsepower, engine, drivetrain, EPA fuel economy, range,
  emissions, dimensions and weight, in US or metric units
- **Recently viewed** cars, remembered in your browser

## Data sources (all free, no API keys)

| Data | Source | When |
|------|--------|------|
| Makes, models, years, trims, engine, drivetrain, efficiency | [fueleconomy.gov](https://www.fueleconomy.gov/feg/download.shtml) (U.S. EPA / DOE) | build time |
| Horsepower | [EPA test-car data](https://www.epa.gov/compliance-and-fuel-economy-data/data-cars-used-testing-fuel-economy), matched by year, make, model and engine (model years 2000+) | build time |
| Newest model years not yet in the fuel-economy dataset | EPA test-car data (engine, power, drivetrain only) | build time |
| Dimensions, curb weight | [NHTSA vPIC](https://vpic.nhtsa.dot.gov/api/) Canadian Vehicle Specifications | in the browser |
| 3D models | [Sketchfab](https://sketchfab.com) search + embed | in the browser |
| Photos | [Wikimedia Commons](https://commons.wikimedia.org) | in the browser |

The database covers US-market vehicles. 3D models are community-made and are
chosen by best match on name, year and trim, so they can differ in detail from
the exact car.

## Run locally

```bash
# 1. Build the car database (writes frontend/public/data/, takes ~1 minute)
pip install -r scripts/requirements.txt
python scripts/build_data.py

# 2. Start the site
cd frontend
npm install
npm run dev        # http://localhost:5173
```

## Deployment

`.github/workflows/deploy.yml` runs on every push to `main`, every Monday (to
pick up new EPA data), and on demand from the Actions tab. It builds the
database, builds the site with Vite and deploys `frontend/dist` to GitHub Pages.

## Project structure

```
autoverse/
├── .github/workflows/deploy.yml   # build + deploy to GitHub Pages
├── scripts/build_data.py          # downloads EPA data -> static JSON database
├── frontend/
│   ├── public/data/               # generated database (not committed)
│   └── src/
│       ├── App.jsx                # routing between home / make / car pages
│       ├── components/            # Header, SearchBox, Home, MakeView, CarView,
│       │                          # MediaPanel, ModelViewer, ImageGallery, StatsPanel
│       └── lib/                   # data loading + search, media lookups,
│                                  # dimensions, formatters, hash router
└── backend/                       # legacy FastAPI proxy (CarQuery + Unsplash);
                                   # not used by the deployed site
```
