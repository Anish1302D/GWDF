# 💧 WellCast: Groundwater Depletion Forecaster
 
> **See groundwater stress before it hits.**
> Block-level groundwater forecasts for Indian farmers and water planners, built on AWS.
 
Built for the **Campus to Cloud Hackathon sponsored by AWS** (Techfest 2026-27, IIT Bombay).
 
| | |
|---|---|
| **Live prototype** | https://d3h5de8dszpl4v.cloudfront.net |
| **Demo video** | `<link>` *(under 3 minutes)* |
| **AWS Builder Center alias** | `<your-alias>` |
| **Team** | `<names>` |
 
---
 
## Table of contents
 
1. [Problem](#1-problem)
2. [Who it helps](#2-who-it-helps)
3. [Solution overview](#3-solution-overview)
4. [Architecture](#4-architecture)
5. [AWS services and why](#5-aws-services-and-why)
6. [Data](#6-data)
7. [ML approach](#7-ml-approach)
8. [API reference](#8-api-reference)
9. [Repository structure](#9-repository-structure)
10. [Implementation plan](#10-implementation-plan)
11. [Setup and deployment](#11-setup-and-deployment)
12. [Cost guardrails](#12-cost-guardrails)
13. [Impact and metrics](#13-impact-and-metrics)
14. [Limitations and honest caveats](#14-limitations-and-honest-caveats)
15. [Roadmap](#15-roadmap)
16. [Hackathon submission checklist](#16-hackathon-submission-checklist)
---
 
## 1. Problem
 
India is the world's largest extractor of groundwater, and a large share of irrigation and drinking water depends on it. The problem is not only that water is depleting, but that **nobody sees it coming at a local level**.
 
- **Farmers** decide what to sow and whether to drill deeper without knowing if the aquifer beneath them will last the season.
- **Block and district planners** rely on periodic assessments that are outdated by the time they are published.
- **The data exists** (rainfall, monitoring-well levels, extraction stage) but is scattered across portals and spreadsheets, and is rarely turned into a *forward-looking*, *local* warning.
## 2. Who it helps
 
| User | What they get |
|---|---|
| Farmers | A simple block-level risk rating (Safe / Watch / Critical), a forecast for the coming season and crop-water advice |
| Block and district planners | A ranked list of blocks most at risk, trends, and scenario analysis for allocating tankers, recharge structures and subsidies |
| NGOs and researchers | Explorable data and downloadable forecasts |
 
## 3. Solution overview
 
WellCast ingests rainfall and groundwater-level data, joins them at **block level**, trains a forecasting model, and serves the predictions through:
 
- a **farmer-facing web app** (map, risk badge, plain-language advice), and
- a **planner dashboard** (ranked blocks, trends, scenarios).
**Key features**
 
- 🗺️ **All-India Interactive Map (`35` States/UTs, `5,794` Blocks)** with **3-Mode Choropleth Switcher** (*Risk Class* · *Predicted Depth (m)* · *5-Yr Depletion Trend*), GPS *"Near Me"*, and **Offline/Timeout Cached Fallback**
- 🛠️ **Action Mode — Panchayat Water Budget & Action Planner:** Deterministic seasonal water-balance calculator (`expected recharge + captured rainwater − crop water demand − estimated pumping = seasonal balance`) across cultivated area, crop mix, borewells, pumping intensity, 4 rainfall scenarios (`100%–70%`), and 6 supply/demand interventions, outputting a **1-Page Printable Panchayat Action Plan** & **Localized WhatsApp Advisory**
- 📝 **Report Today's Well Level (`Community Reported`):** Anonymous field well-level reporting (`date`, `depth`, `m/ft`, `well type`, `note`) explicitly badged *Community Reported (Unverified)* so single crowdsourced entries never silently alter official forecasts
- 📈 **Stacked Physics-Guided AI Ensemble** (`Monotone XGBoost` + `Scikit-Learn HistGBM` + `Dual Season Specialists` + `Conformalized Quantile Regression P10–P90`) trained on **3.47M well readings (`2005–2026`)** + **NASA Satellite Soil Moisture & Heat**, displaying separated **Latest Observation Date**, **Target Forecast Season**, and **Model Refresh Date**
- 🧠 **Explainable AI ("Why This Forecast?") & 20-Year Aquifer Health Scorecard (`A–F` Grade)** showing live NASA deep soil wetness, peak heat demand, elevation, and 20-year shallowest-to-deepest range gauge
- 🌧️ **Compound Climate Stress Simulator:** Precomputed `100% / 90% / 80% / 70%` rainfall drought slider **plus** live **`+1.5°C` Extreme Heatwave & `+15%` Pumping Surge** stress overlay
- 🌾 **Crop Water-Budget Advisor, Borewell Safe-Depth & Rooftop/Farm-Pond Recharge Simulator**, and **Cross-India 3-Block Compare Studio**
- 📲 **One-Click Gram Panchayat / KVK WhatsApp Bulletin** & **23-Language Localization** (`English` + all `22` Constitutional Indian Languages)
- 📊 **National & State Planner Leaderboard** with CSV export across `4,140` actively forecasted blocks
---
 
## 4. Architecture

### 4.1 Deployed AWS architecture (`ap-southeast-2`)

```mermaid
flowchart LR
    subgraph Sources["Public data sources (2005-2026)"]
        A1[NASA POWER Climate & Soil Moisture]
        A2[CGWB + 10 State GW Dept Wells]
        A3[Census / LGD Block Boundaries]
    end

    subgraph Batch["Reproducible Local / Batch Pipeline"]
        ETL[Python + DuckDB Feature Pipeline]
        ML[Stacked XGBoost + HistGBM + CQR]
    end

    subgraph Storage["Amazon S3 (ap-southeast-2, Private)"]
        S1[(raw/ & curated/ Parquet)]
        S2[(forecasts/ Parquet)]
        S3[(api/ State-Sharded JSONs)]
        SW[(Private Web Bucket)]
    end

    subgraph Serving["Live AWS Serverless Serving Layer"]
        AT[Amazon Athena SQL<br/>wellcast.forecasts]
        L[AWS Lambda Python 3.12<br/>wellcast-api]
        APIGW[Amazon API Gateway<br/>HTTP API v2]
        CF[Amazon CloudFront OAC<br/>HTTPS Global CDN]
        CW[Amazon CloudWatch Logs & IAM]
    end

    Sources --> ETL --> ML
    ETL --> S1
    ML --> S2 --> AT
    ML --> S3 --> L --> APIGW --> CF
    SW --> CF
    CW -.-> L
```
 
### 4.2 Data pipeline (sequence)
 
```mermaid
sequenceDiagram
    autonumber
    participant Dev as Data script
    participant S3 as S3 (raw)
    participant Glue as Glue Crawler
    participant Ath as Athena
    participant SM as SageMaker
    participant S3F as S3 (forecasts)
    participant API as Lambda + API Gateway
    participant UI as React app
 
    Dev->>S3: Upload cleaned CSV/Parquet
    S3->>Glue: Crawl and register schema
    Glue->>Ath: Tables available in Data Catalog
    Ath->>S3: CTAS creates feature table (curated/)
    S3->>SM: Training data
    SM->>S3F: Model artifacts and forecast Parquet
    UI->>API: GET /blocks/{id}/forecast
    API->>Ath: Query forecast table
    Ath->>S3F: Read results
    API-->>UI: JSON (risk, forecast, confidence)
```
 
### 4.3 Request flow for a farmer
 
```mermaid
flowchart TD
    U[Farmer opens WellCast] --> M[Selects state, district, block on map]
    M --> R[React app calls API Gateway]
    R --> L[Lambda]
    L --> C{Cached in memory<br/>or S3 JSON?}
    C -- yes --> J[Return JSON]
    C -- no --> Q[Run Athena query]
    Q --> J
    J --> V[UI shows risk badge, forecast chart, advice]
```
 
### 4.4 Data model
 
```mermaid
erDiagram
    BLOCK ||--o{ RAINFALL_MONTHLY : has
    BLOCK ||--o{ WATER_LEVEL : has
    BLOCK ||--o{ FORECAST : has
    BLOCK {
        string block_id PK
        string state
        string district
        string block_name
        string extraction_stage
        float lat
        float lon
    }
    RAINFALL_MONTHLY {
        string block_id FK
        date month
        float rainfall_mm
        float departure_from_normal_pct
    }
    WATER_LEVEL {
        string block_id FK
        date obs_date
        string season
        float depth_mbgl
    }
    FORECAST {
        string block_id FK
        date forecast_season
        float predicted_depth_mbgl
        float lower_bound
        float upper_bound
        string risk_class
        string scenario
    }
```
 
---
 
## 5. AWS services actually deployed (and why)

Active deployment region: **`ap-southeast-2` (Asia Pacific — Sydney)** (CloudFront edge delivery is global).

| Service | Status | Role in WellCast | Why this choice |
|---|---|---|---|
| **Amazon S3** | **Deployed & Running** | Private Data Lake (`wellcast-data-959053115998`: `raw/`, `curated/`, `forecasts/`, `api/`) and Private Web Bucket (`wellcast-web-959053115998`) | Durable Parquet & JSON storage with Block Public Access ON and zero idle database cost |
| **Amazon Athena** | **Deployed & Queried** | Serverless Trino SQL over S3 Parquet (`wellcast.forecasts`, `wellcast.block`) | Pay-per-query SQL analytics without running RDS/EC2 servers |
| **AWS Lambda** | **Deployed & Running** | Python 3.12 function (`wellcast-api`) serving 8 endpoints (`/health`, `/states`, `/blocks`, `/blocks/nearest`, `/forecast`, `/history`, `/reports`, `/rankings`) with 5-minute memory cache | Sub-15 ms warm latency under the Lambda Always-Free allowance |
| **Amazon API Gateway** | **Deployed & Running** | HTTP API v2 (`wellcast-http-api`, `5u9mcpa8vk`) with CORS routing `ANY /{proxy+}` to Lambda | ~70% lower cost and lower latency than REST API v1 |
| **Amazon CloudFront** | **Deployed & Running** | Global HTTPS CDN (`d3h5de8dszpl4v.cloudfront.net`) reading private S3 via **Origin Access Control (OAC)** | Fast rural 4G asset delivery over HTTPS while keeping S3 buckets completely private |
| **AWS IAM & CloudWatch** | **Deployed & Running** | Least-privilege role (`wellcast-lambda-role` scoped to `s3:GetObject` on `api/*`) + Lambda execution logs | Security and observability baseline |

*Transparency note:* Model training (`ml/train.py`) and 4-scenario batch scoring (`ml/make_forecasts.py`) execute as an offline/batch pipeline (with a SageMaker script-mode entry point included in `ml/` for optional managed retraining). **Glue Crawler, QuickSight, EventBridge, and 24/7 SageMaker inference endpoints are intentionally NOT deployed**, keeping monthly cloud cost under **\$1.00 USD** while our built-in React Planner Dashboard provides interactive rankings and CSV export directly in the app.
 
---
 
## 6. Data
 
> ⚠️ **Verify availability and licence terms of every dataset before use, and cite each one in the final submission.**
 
| Dataset | Typical source | Use |
|---|---|---|
| Groundwater level (monitoring wells, pre- and post-monsoon) | CGWB / India-WRIS | Target variable |
| Rainfall (monthly, district or gridded) | IMD / data.gov.in | Main predictor |
| Block extraction stage (Safe / Semi-critical / Critical / Over-exploited) | CGWB assessment reports | Context feature and label cross-check |
| Block boundaries (GeoJSON) | Public administrative boundary datasets | Map rendering |
 
**Scope for the prototype:** start with **one state** (for example Maharashtra), then show a clear path to national coverage.
 
**Rules we follow**
 
- No fabricated data. Where data is missing, we say so in the UI.
- Interpolated or imputed values are flagged.
- Every dataset is credited in `DATA_SOURCES.md`.
---
 
## 7. ML approach
 
**Goal:** predict next-season groundwater depth (metres below ground level) per block and derive a risk class.
 
**Features**
 
- Rolling 3- and 6-month rainfall totals
- Rainfall departure from the long-term normal
- Previous season's water-level change
- Current depth and 5-year trend
- Extraction stage (encoded)
- Season (pre-monsoon / post-monsoon)
**Models**
 
| Stage | Model | Reason |
|---|---|---|
| Baseline | Seasonal naive (last year's same season) | A sanity benchmark to beat |
| Main | XGBoost regressor (SageMaker built-in or script mode) | Strong on small tabular data, fast to train |
| Uncertainty | Quantile regression (10th / 90th percentile) | Shows a confidence range, not one number |
 
**Risk classes** (thresholds to be calibrated on the chosen state)
 
| Class | Meaning |
|---|---|
| 🟢 Safe | Stable or recovering water level |
| 🟡 Watch | Falling beyond a set rate or nearing a critical depth |
| 🔴 Critical | Rapid decline or very deep and still falling |
 
**Evaluation:** time-based split (train on earlier years, test on the latest). Report MAE against the baseline. Never use random splits for time-series data.
 
**Scenarios:** run the model with rainfall set to 100%, 90%, 80% and 70% of normal and store all results, so the UI slider is instant and costs nothing at runtime.
 
---
 
## 8. API reference
 
Base URL (Live AWS Deployment in `ap-southeast-2`): `https://5u9mcpa8vk.execute-api.ap-southeast-2.amazonaws.com`
 
| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Health check, active AWS region (`ap-southeast-2`), latest observation date, model refresh date, and target forecast season |
| `GET` | `/states?scenario=normal` | National state-by-state groundwater risk summary (`35` States/UTs) |
| `GET` | `/blocks?state=MH&district=&scenario=normal` | List blocks in a state (or `ALL`) with risk class, depth, and snapshot metadata |
| `GET` | `/blocks/nearest?lat=&lon=&scenario=normal` | Nearest block lookup via Haversine GPS distance |
| `GET` | `/blocks/{block_id}/forecast?scenario=normal` | Block forecast, `P10–P90` CQR bounds, XAI drivers, scorecard grade, and separated timestamps |
| `GET` | `/blocks/{block_id}/history` | Multi-decade seasonal water-level and monsoon rainfall history |
| `GET` / `POST` | `/blocks/{block_id}/reports` | List or submit anonymous `Community Reported` well readings (never mutates official forecasts) |
| `GET` | `/rankings?state=ALL&limit=50` | Top at-risk blocks across India or a single state |
 
**Example response**
 
```json
{
  "block_id": "MH-PUN-012",
  "block_name": "Example Block",
  "scenario": "normal",
  "forecast_season": "2027-pre-monsoon",
  "predicted_depth_mbgl": 14.2,
  "lower_bound": 12.9,
  "upper_bound": 15.6,
  "risk_class": "Watch",
  "advice": "Prefer low-water crops and plan recharge before the dry season."
}
```
 
---
 
## 9. Repository structure
 
```
wellcast/
├── README.md
├── DATA_SOURCES.md
├── LICENSE
├── docs/
│   ├── architecture.png
│   ├── idea-brief.md
│   └── build-summary.md
├── data/
│   ├── sample/                  # small sample files only
│   └── scripts/
│       ├── fetch_and_clean.py
│       └── upload_to_s3.sh
├── sql/
│   ├── 01_create_tables.sql
│   ├── 02_features.sql
│   └── 03_serving_views.sql
├── ml/
│   ├── train.py                 # SageMaker script-mode entry point
│   ├── evaluate.py
│   ├── make_forecasts.py
│   └── requirements.txt
├── backend/
│   ├── lambda_handler.py
│   ├── athena_client.py
│   └── requirements.txt
├── frontend/
│   ├── package.json
│   ├── public/
│   └── src/
│       ├── components/          # Map, RiskBadge, ForecastChart, ScenarioSlider
│       ├── i18n/                # en.json, hi.json, mr.json
│       └── App.jsx
└── infra/
    ├── iam-policies/
    └── deploy.sh
```
 
---

## 10. Implementation plan

Full operational planning and engineering specifications live in [`Docs/`](./Docs/README.md) and [`ai_logs/`](./ai_logs/SESSION_INDEX.md):

- [`Docs/IMPLEMENTATION_PLAN.md`](./Docs/IMPLEMENTATION_PLAN.md) — 10-phase end-to-end hackathon roadmap and fallback gates
- [`Docs/EXECUTION_PLAN.md`](./Docs/EXECUTION_PLAN.md) — 44-task operational runbook (`T0.1`–`T10.4`), decision register, and tracker
- [`Docs/WORKFLOW.md`](./Docs/WORKFLOW.md) — Git, AI session, Data, ML, API, and CloudFront workflows
- [`Docs/ARCHITECTURE_AND_DATA_SPEC.md`](./Docs/ARCHITECTURE_AND_DATA_SPEC.md) — S3 lake layout, schemas, and zero-leakage Athena SQL
- [`Docs/ML_SPEC.md`](./Docs/ML_SPEC.md) — Residual Monotone XGBoost, P10/P90 quantiles, risk calibration, and scenarios
- [`Docs/API_AND_FRONTEND_SPEC.md`](./Docs/API_AND_FRONTEND_SPEC.md) — REST contracts, 7-step React/Leaflet UI spec, and EN/HI/MR localization
- [`Docs/AWS_INFRA_AND_SECURITY.md`](./Docs/AWS_INFRA_AND_SECURITY.md) — Least-privilege IAM JSON policies, Budgets, and CloudFront OAC
- [`Docs/TESTING_AND_QA_CHECKLIST.md`](./Docs/TESTING_AND_QA_CHECKLIST.md) — 5-layer test suite, demo video script, and Judge Q&A guide

---

## 11. Setup and deployment

### Local end-to-end execution

```powershell
# 1. Create virtual environment and install dependencies
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r ml/requirements.txt pytest

# 2. Run data cleaning, SQL feature engineering, ML training, and 4-scenario JSON export
.\.venv\Scripts\python.exe data/scripts/fetch_and_clean.py
.\.venv\Scripts\python.exe data/scripts/build_features_local.py
.\.venv\Scripts\python.exe ml/train.py
.\.venv\Scripts\python.exe ml/make_forecasts.py

# 3. Run unit & end-to-end verification suite
.\.venv\Scripts\python.exe -m pytest -v

# 4. Start local Lambda API server (Terminal 1) and React Vite app (Terminal 2)
.\.venv\Scripts\python.exe backend/local_server.py --port 8000
cd frontend && npm install && npm run dev
```

### AWS deployment (`ap-southeast-2` — Live Reference Deployment)

See [`Docs/AWS_CONSOLE_DEPLOYMENT_GUIDE.md`](./Docs/AWS_CONSOLE_DEPLOYMENT_GUIDE.md) for zero-CLI browser upload steps using `infra/package_for_console_upload.py` (`infra/build/lambda_api.zip`, `infra/s3_data_bucket_upload/`, and `frontend/dist/`).

---

## 12. Cost guardrails

- **AWS Budgets** alert configured before any cloud resource creation
- **Short-lived SageMaker Training Jobs** (`MaxRuntimeInSeconds=600` on `ml.m5.large`) — zero persistent notebooks or hosted endpoints
- **Precomputed static S3 JSON** for all 4 rainfall scenarios (`100%`, `90%`, `80%`, `70%`) plus 5-minute Lambda memory cache
- **Snappy Parquet** storage + Athena workgroup `100 MB` per-query scan limit + 7-day S3 lifecycle rule on `athena-results/`
- **Estimated monthly run cost:** **< \$1.00 USD** at single-state prototype scale

---

## 13. Impact and metrics

Verified Pan-India v4 results across **35 States & Union Territories (`5,794` sub-districts / blocks across `674` districts)**:

| Metric | Verified Pan-India v4 Result |
|---|---|
| Raw monitoring-well records processed (`2005–2026`) | **`3,465,391` readings** across CGWB (`63` state CSVs) + **10 State GW Depts** (`MH`, `TG`, `MP`, `KA`, `RJ`, `AP`, `KL`, `OD`, `HR`) |
| Multi-modal NASA POWER climate & satellite soil wetness (`2005–2025`) | **`1,460,088` block-months** (`PRECTOTCORR`, `T2M_MAX`, `RH2M`, `GWETROOT`, `GWETPROF`, `elev_m` across `172` grid cells) |
| Clean zero-leakage supervised transitions (`33` features) | **`108,486` 6-month transitions** (`131,427` causal block-season rows; `97.66%` spatial/alias match rate) |
| Actively forecasted sub-districts / blocks | **`4,140` blocks** (`1,654` sparse blocks transparently marked `Insufficient Data`) |
| Chronological multi-state split | Train `2006–2022` (`101,286` rows) · Val `2023` (`4,272` rows) · Untouched Holdout `2024` (`1,939` rows across `12` states) |
| Seasonal Naive baseline (`2024` national holdout) | `MAE = 2.6358 m` · `RMSE = 6.1133 m` · `R² = 0.8428` (`Pre-Monsoon MAE = 2.8522 m`) |
| **WellCast v4 Stacked Ensemble (`XGB + HistGBM + Specialists`)** | **`MAE = 2.3261 m` (+11.75% skill)** · **`RMSE = 5.6105 m` (+8.22% skill)** · **`R² = 0.8676`** (**`Pre-Monsoon MAE = 2.4069 m`, +15.61% skill**) |
| **Conformalized Quantile Regression (`P10–P90`) coverage** | **`76.64%`** on untouched holdout (`MedAE = 1.03 m`, see [`Docs/MODEL_TRAINING_REPORT.md`](./Docs/MODEL_TRAINING_REPORT.md)) |
| Web-optimized boundary GeoJSONs | `INDIA_states.geojson` (`212.4 KB`) + `35` lazy-loaded state GeoJSONs (`134.3 KB` avg) |

---

## 14. Limitations and honest caveats

- **Zero fabricated data:** Blocks with fewer than 4 historical seasonal observations are explicitly labelled `Insufficient Data` rather than imputed with synthetic numbers.
- **Spatial resolution:** Block water levels represent the median of public CGWB/GSDA monitoring wells within each taluka; individual borewells can vary due to fractured Deccan basalt geology and local pumping. Monthly precipitation is derived from district-level NASA POWER agroclimatology grids (`2012–2025`).
- **Decision support:** Forecasts complement — and do not replace — local hydrogeological surveys or official GSDA/CGWB advisories.

---

## 15. Roadmap

1. **Multi-state onboarding:** Extend the state-agnostic `<STATE2>-<DIST3>-<SEQ3>` pipeline to Gujarat, Rajasthan, Karnataka, Punjab, and Telangana via NWIC feeds.
2. **Higher-resolution gridded & telemetry fusion:** Incorporate IMD `0.25°` gridded daily rainfall and NWIC 6-hourly DWLR telemetry stations where station density permits.
3. **Automated seasonal refresh:** Activate EventBridge scheduled seasonal re-ingestion and notifications for district water officers ahead of pre-monsoon sowing.

---

## 16. Hackathon submission checklist

- [x] Verified public datasets cited with licences in [`DATA_SOURCES.md`](./DATA_SOURCES.md)
- [x] Leak-free SQL feature pipeline (`sql/01`–`03`) and chronological holdout evaluation (`ml/train.py`, `ml/evaluate.py`)
- [x] Precomputed 100% / 90% / 80% / 70% rainfall scenarios and multilingual advice (English, Hindi, Marathi)
- [x] Serverless Lambda API (`backend/lambda_handler.py`) + React & Leaflet web app (`frontend/`) + Planner CSV export
- [x] Least-privilege IAM policies (`infra/iam-policies/`), deploy scripts (`infra/deploy.ps1`), and Idea Brief / Build Summary (`Docs/`)
- [ ] Deploy live CloudFront URL, record `< 3 min` demo video, and submit on Techfest portal (target: 29 Nov evening)
