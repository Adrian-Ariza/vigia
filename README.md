# Vigía

Landslide risk on a 100 m grid over hillside neighbourhoods of Pamplona (Norte de Santander, Colombia), cross-checked with citizen photo reports sent through Telegram.

Status: **stage 4 of 6 (citizen reports)**. Remaining: integration hardening and demo rehearsal.

## Stage 1: data pipeline

`vigia-build-dataset` builds the training inputs from open sources:

| Output (`data/processed/`) | Content | Source |
|---|---|---|
| `segments.geojson` | The road split into ~1 km segments, with municipality, slope and elevation statistics and the number of inventoried landslides within 500 m | OSRM (OpenStreetMap), Copernicus DEM GLO-30, SGC inventory, DesInventar boundaries |
| `sgc_inventory.geojson` | Landslide inventory points around the corridor | Servicio Geológico Colombiano |
| `desinventar_norte_de_santander.csv` | Dated disaster records for the department, flagged when the municipality is on the corridor | DesInventar Colombia |
| `rainfall_daily.csv` | Daily precipitation for each rainfall cell and corridor municipality | Open-Meteo historical API |
| `dataset_report.json` | Counts and coverage of everything above | — |

### Run

```bash
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
vigia-build-dataset                  # full run, about 4 minutes
vigia-build-dataset --skip-rainfall  # skip the slowest step
```

### Checks

```bash
pytest
ruff check src tests && ruff format --check src tests
mypy src
```

## Stage 2: risk models

No open source gives both the place and the date of past landslides in the region, so the model has two parts:

- **Susceptibility (where):** XGBoost on terrain features (elevation, slope, local relief, curvature, aspect) from Copernicus DEM. Positives are the 391 SGC inventory points inside Norte de Santander; negatives are 3910 random points at least 500 m away. Scored with 5-fold spatial cross-validation over 0.25° blocks.
- **Trigger (when):** XGBoost on rainfall (the 3-day window plus the 3, 7, 15 and 30 days before) and month. One row per municipality and day for 39 municipalities; the label is a DesInventar landslide record in the next 72 hours. Train 1981-2005, validation 2006-2009, test 2010-2017.
- **Risk:** a fixed matrix combines both levels (`vigia.models.risk`). A dry forecast keeps every cell at "bajo".

```bash
vigia-train-susceptibility
vigia-build-trigger-data      # resumable; Open-Meteo rate limits may need several runs
vigia-train-trigger
vigia-build-area-grid --name pamplona --bbox -72.668 7.355 -72.628 7.398
```

### Measured results

Susceptibility, spatial cross-validation (prevalence 0.0909):

| Model | ROC-AUC | PR-AUC |
|---|---|---|
| baseline_slope | 0.567 ± 0.0534 | 0.1066 ± 0.0218 |
| logistic | 0.5943 ± 0.0912 | 0.119 ± 0.0319 |
| xgboost | 0.6643 ± 0.0532 | 0.1541 ± 0.0343 |

Trigger, test years 2010-2017 (392 positive rows of 113892, 39 municipalities):

| Model | ROC-AUC | PR-AUC | Share of days flagged "alto" | Recall at "alto" |
|---|---|---|---|---|
| baseline_rain_window | 0.7368 | 0.0092 | 0.0325 | 0.1327 |
| logistic | 0.7409 | 0.0087 | 0.0391 | 0.1378 |
| xgboost | 0.7392 | 0.0101 | 0.0399 | 0.1735 |

The susceptibility model clearly beats slope alone. The trigger model only edges out the 3-day rainfall rule: most of the signal is in that one variable. Precision is low because recorded landslides are rare; the output is a relative risk level, not a forecast of a specific event.

## Stage 3: API and map

The demo covers four hillside barrios of Pamplona: Santa Marta, El Progreso, Brighton and Santa Cruz. `vigia-build-demo-area` picks the hotspots of the susceptibility grid near the town centre and assigns each to the nearest barrio reference point (a school named after the barrio, or the OpenStreetMap neighbourhood node). Outlines are approximate. Santa Marta is classified as high mass-movement hazard in Pamplona's land-use plan (PBOT, 2015 diagnosis), and a UIS thesis reports landslides in Santa Marta and El Progreso.

The map has two sliders:

- **Extra rain over the next 3 days**, added to the Open-Meteo forecast.
- **Rain over the previous month**, which stands for how wet the soil is. Off by default (the observed value is used).

The trigger model is very sensitive to the previous month: in the dry season even 250 mm in 3 days stays "bajo", while after a wet month 60 mm is enough for "alto". Clicking a cell shows why, from the SHAP contributions of both models.

### Run the demo

```bash
vigia-build-demo-area                    # data/demo/*.geojson (already included)
cd web && npm install && npm run build && cd ..
uvicorn vigia.api.app:create_app --factory --port 8000
# open http://localhost:8000
```

For development, run `npm run dev` in `web/` (it proxies `/api` to port 8000).

| Route | Purpose |
|---|---|
| `GET /api/health` | Service status |
| `GET /api/barrios` | Barrio outlines |
| `GET /api/risk?extra_rain_mm=&month_rain_mm=` | Risk level for every cell, rainfall used and per-barrio counts |
| `GET /api/cells/{id}/explanation?extra_rain_mm=&month_rain_mm=` | Why a cell has its level |

Without internet, the API uses the last forecast it downloaded (`data/demo/forecast_snapshot.json`); the base map needs internet.

## Stage 4: citizen reports

A citizen (or a judge at the fair) sends a photo to the Telegram bot and picks the barrio, or shares a location. The API classifies the photo, compares it with the risk shown on the map and stores the report. Within about 3 seconds the map shows a pin, a notice and the updated risk.

**Comparison with the model.** Reports are compared with the scenario on screen (the map sends its sliders to `PUT /api/scenario`), so the demo still makes sense in the dry season:

| Photo | Model risk at that cell | Result |
|---|---|---|
| Event, confidence ≥ 60 % | medio or alto | Confirmado |
| Event, confidence ≥ 60 % | bajo | Alerta no prevista |
| Event, confidence < 60 % | any | Dudosa (asks for another photo) |
| No event | any | Sin evento |

**Map adjustment (a fixed rule, not learned).** For 72 hours after a confirmed or unexpected event, its cell is marked as an event and cells within 200 m go up one risk level. Photos without an event, or with low confidence, do not change the map.

**Privacy.** Photos are re-encoded as JPEG without metadata (this drops any GPS position the phone stored). The bot does not send or store who reported.

### Photo classifier

- **Landslide and fire:** CLIP (`openai/clip-vit-base-patch32`, pinned revision) used zero-shot with English prompts per class, including "nothing happening" prompts such as mountain landscapes.
- **Flood:** a logistic-regression head on CLIP embeddings, trained on 160 images of a compact AlleyFloodNet subset. It decides between flood and no event whenever CLIP picks one of those two.
- Runs on CPU with ONNX Runtime; torch is only needed to re-export the model.

Measured results:

| Test set | Result |
|---|---|
| AlleyFloodNet test split (40 photos, unseen) | flood head accuracy 0.95, precision 1.0, recall 0.9; zero-shot alone: accuracy 0.75, precision 0.667 |
| 73 Wikimedia Commons photos, 4 classes (used to tune prompts, so optimistic) | accuracy 0.877; events detected 39/39; normal photos flagged as an event 8/34 |

The main weakness is false landslides on rocky mountain landscapes. AlleyFloodNet only covers floods; there is no landslide training data yet.

### Run the bot

1. In Telegram, talk to **@BotFather**, send `/newbot` and follow the steps. Keep the token private.
2. Copy `.env.example` to `.env` and set `TELEGRAM_BOT_TOKEN` and `VIGIA_BOT_USERNAME`.
3. Start the API and, in a second terminal, the bot:

```bash
uvicorn vigia.api.app:create_app --factory --port 8000
vigia-bot
```

The map shows the bot's QR code. If Telegram is not available, the map has an upload form ("Enviar un reporte desde aquí"), hidden when `VIGIA_REPORTS_TOKEN` is set.

### Photo model files

`data/models/photo/` holds the prompt embeddings, the flood head and the reports. The ONNX image encoder (about 350 MB) is not committed; rebuild it with:

```bash
pip install -e ".[photo-export]"
vigia-export-photo-model
vigia-train-flood-head --data path/to/AlleyFloodNet_compacto
vigia-eval-photo --images path/to/photos --labels path/to/labels.csv
```

| Route | Purpose |
|---|---|
| `GET/PUT /api/scenario` | Scenario on screen, used to compare reports |
| `POST /api/reports` | Photo plus `barrio_id`, or `lat` and `lon` |
| `GET /api/reports?since_id=` | Reports from the last 72 hours |
| `GET /api/reports/{id}/photo` | Stored photo, without metadata |
| `GET /api/config`, `GET /api/bot-qr.svg` | Bot link and QR code for the map |

## Data limitations

- **The SGC inventory has locations but no dates.** It can say *where* landslides happen, not *when*.
- **DesInventar has dates but no coordinates.** Records are located only by municipality, and corridor coverage ends in 2017.
- **Rainfall is reanalysis, not station data.** Open-Meteo's archive is gridded at about 0.1°; local totals can differ from IDEAM stations.
- **The route comes from the public OSRM demo server**, which follows the fastest path and may change if OpenStreetMap changes.
- **Copernicus DEM is a surface model.** In built-up areas, buildings add false slope, so urban cells are noisier than hillsides.
- **The SGC inventory reflects where mapping was done**, not only where landslides happen; DesInventar reflects what was reported.
- **Susceptibility is trained at department scale** and applied to 100 m cells in Pamplona; it has not been validated against local Pamplona records.

## Data sources and licences

- Road geometry: © OpenStreetMap contributors (ODbL), routed with OSRM.
- Elevation: Copernicus DEM GLO-30, © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA.
- Landslide inventory: Servicio Geológico Colombiano.
- Disaster records: DesInventar Sendai, Colombia.
- Rainfall: Open-Meteo (CC BY 4.0).
- Photo model: CLIP by OpenAI (MIT licence).
- Flood head: trained on a subset of AlleyFloodNet (Lee, O. and Joo, H., *AlleyFloodNet: A Ground-Level Image Dataset for Rapid Flood Detection in Economically and Flood-Vulnerable Areas*, Electronics 2025, 14(10), 2082, doi:10.3390/electronics14102082). Only the learned weights are included; the images are not redistributed.
- Evaluation photos: Wikimedia Commons (not included in this repository).
- Barrio reference points: OpenStreetMap Nominatim. Hazard context: Pamplona PBOT diagnosis (2015) and a UIS geotechnical thesis on Pamplona barrios.

## License

Code released under the [MIT License](LICENSE). Data and models from third parties keep their own licences, listed above.
