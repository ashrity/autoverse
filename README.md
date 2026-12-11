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
- **AI assistant** — ask "show me details for a 2024 Ford Mustang Dark Horse";
  it retrieves the matching records from the database, answers from them and
  opens the car's page (needs the one-time setup below)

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

## AI assistant setup

The assistant uses retrieval-augmented generation: the browser finds the
database records that match the question (`frontend/src/lib/retrieval.js`) and
sends them, with the conversation, to a small proxy (`worker/`) that calls the
Claude API. The proxy exists so the **API key never reaches the browser** — a
key placed in a static site can be read and used by anyone.

The proxy is a Cloudflare Worker (free plan is enough). One-time setup:

1. Create a free [Cloudflare](https://dash.cloudflare.com/sign-up) account.
   Note your **Account ID** (Workers & Pages overview) and create an **API
   token** with the "Edit Cloudflare Workers" template.
2. Add three repository secrets (Settings → Secrets and variables → Actions),
   or from a terminal:
   ```bash
   gh secret set ANTHROPIC_API_KEY        # your Claude Console API key
   gh secret set CLOUDFLARE_API_TOKEN
   gh secret set CLOUDFLARE_ACCOUNT_ID
   ```
3. Run the **Deploy AI assistant** workflow (Actions tab → Run workflow). Its
   log prints the Worker URL, like
   `https://autoverse-assistant.<your-subdomain>.workers.dev`.
4. Tell the site where the Worker is, then redeploy the site:
   ```bash
   gh variable set ASSISTANT_URL --body "https://autoverse-assistant.<your-subdomain>.workers.dev"
   gh workflow run "Build and deploy to GitHub Pages"
   ```

The "Ask AI" button appears on the live site once `ASSISTANT_URL` is set.

| Setting | Where | Purpose |
|---------|-------|---------|
| `ANTHROPIC_API_KEY` | GitHub secret → Worker secret | Claude API key (never in the repo or the site) |
| `ASSISTANT_URL` | GitHub repository variable | Worker URL baked into the site build |
| `CLAUDE_MODEL` | `worker/wrangler.toml` | Model that answers (default `claude-opus-5-5`) |
| `ALLOWED_ORIGINS` | `worker/wrangler.toml` | Sites allowed to call the Worker |

Usage is billed to your Claude Console account. The Worker limits each visitor
to 15 questions a minute and caps message and answer sizes; set a spend limit
in the Claude Console as well.

To run the assistant locally: copy `worker/.dev.vars.example` to
`worker/.dev.vars` and add your key, run `npm install && npm run dev` in
`worker/`, and put `VITE_ASSISTANT_URL=http://localhost:8787` in
`frontend/.env.local`.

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
├── .github/workflows/
│   ├── deploy.yml                 # build + deploy the site to GitHub Pages
│   └── deploy-assistant.yml       # deploy the assistant Worker
├── scripts/build_data.py          # downloads EPA data -> static JSON database
├── worker/                        # Cloudflare Worker: holds the API key, calls Claude
└── frontend/
    ├── public/data/               # generated database (not committed)
    └── src/
        ├── App.jsx                # routing between home / make / car pages
        ├── components/            # Header, SearchBox, Home, MakeView, CarView,
        │                          # MediaPanel, ModelViewer, ImageGallery, StatsPanel
        └── lib/                   # data loading + search, media lookups,
                                   # dimensions, formatters, hash router
```
