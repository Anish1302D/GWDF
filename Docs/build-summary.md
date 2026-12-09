# WellCast Pan-India v4: AWS Build Summary

> **Event:** Campus to Cloud Hackathon sponsored by AWS (Techfest 2026-27, IIT Bombay)  
> **Live CloudFront HTTPS URL:** https://d3h5de8dszpl4v.cloudfront.net  
> **Live API Gateway Endpoint:** https://5u9mcpa8vk.execute-api.ap-southeast-2.amazonaws.com/health  
> **AWS Region & Account:** `ap-southeast-2` (Asia Pacific — Sydney)  
> **Architecture Diagram:** [`Docs/architecture.svg`](./architecture.svg)

---

## 1. Architecture Overview

WellCast implements a **serverless, zero-idle-compute AWS lakehouse and precomputed edge-serving architecture** scaling across **all 35 Indian States & Union Territories (`5,794` sub-districts / blocks)** with lazy-loaded per-state GeoJSONs (`~134 KB/state`), state-sharded S3 API JSON bundles, and **sub-\$1/month** operational cost.

![WellCast AWS Architecture](./architecture.svg)

---

## 2. AWS Services Deployed & Engineering Justification

| AWS Service | Role in WellCast | Why This Service Was Chosen |
|---|---|---|
| **Amazon S3** | Private Data Lake (`wellcast-data-959053115998`: `raw/`, `curated/`, `models/`, `forecasts/`, `api/`, `athena-results/`) + Private Web bucket (`wellcast-web-959053115998`) | Durable Apache Parquet-native storage with zero idle database cost |
| **Amazon Athena** | Serverless Trino SQL over S3 (`wellcast.forecasts`, `wellcast.block`) for ad-hoc analytics, zero-leakage feature SQL (`sql/02_features.sql`), and national Top-10 risk queries | Pay-per-query SQL directly on Snappy Parquet with zero servers to keep alive |
| **AWS Lambda** | Python 3.12 function (`wellcast-api`, `256 MB`) serving state-sharded S3 `api/` JSONs across 8 routes (including `GET/POST /blocks/{id}/reports` for `Community Reported` readings) with a 5-minute in-memory TTL cache | Sub-15 ms warm latency, automatic scaling, and Free Tier friendly |
| **Amazon API Gateway** | HTTP API v2 (`wellcast-http-api`, ID `5u9mcpa8vk`) routing `ANY /{proxy+}` + CORS (`GET, POST, OPTIONS`) to `wellcast-api` | ~70% lower cost and lower latency than REST API v1 |
| **Amazon CloudFront** | Global HTTPS CDN (`E1PSBF4RXSN2MC`, `d3h5de8dszpl4v.cloudfront.net`) serving the React + Leaflet + MapTiler SPA (with **Action Mode**, **Offline Cached Fallback**, and **23 languages**) from private S3 via **Origin Access Control (OAC)** | Fast mobile 4G asset delivery over HTTPS while keeping S3 buckets 100% private |
| **AWS IAM & CloudWatch Logs** | Scoped least-privilege `WellCastReadApiJson` policy (`s3:GetObject` on `api/*` only) + Lambda CloudWatch execution logs + AWS Free Plan spend cap | Enforces least privilege and zero risk of surprise charges |

> **Honest Scope Note:** Model training (`ml/train.py`) and 4-scenario batch scoring (`ml/make_forecasts.py`) run as a reproducible offline batch pipeline (with a SageMaker script-mode entry point included for optional cloud retraining). **QuickSight, EventBridge, Glue Crawler, and persistent SageMaker endpoints are NOT deployed** — keeping monthly cloud spend under **\$1.00 USD**.

---

## 3. Verified Pan-India v4 Data & Stacked AI Results

| Property / Metric | Verified Pan-India v4 Result |
|---|---|
| **Geographic Scope** | **All-India — `35` States & UTs, `674` Districts, `5,794` Sub-Districts / Blocks** (`4,140` actively forecasted; `1,654` sparse blocks marked `Insufficient Data`) |
| **Raw Public Records Processed (`2005–2026`)** | **`3,465,391`** well readings across CGWB (`63` state CSVs) + **10 State GW Depts** (`MH`, `TG`, `MP`, `KA`, `RJ`, `AP`, `KL`, `OD`, `HR`) + **`1,460,088`** multi-modal NASA POWER climate & satellite soil-moisture block-months |
| **Clean Zero-Leakage Feature Table** | **`131,427`** causal block-season rows (`33` features), **`108,486`** 6-month supervised transitions (`0` duplicate keys, `97.66%` match rate) |
| **Chronological Multi-State Split** | Train: `2006–2022` (`101,286` rows) · Val: `2023` (`4,272` rows) · Untouched Holdout Test: `2024` (`1,939` rows across `12` states) |
| **Seasonal Naive Baseline (Holdout)** | `MAE = 2.6358 m` · `RMSE = 6.1133 m` · `R² = 0.8428` (`Pre-Monsoon MAE = 2.8522 m`) |
| **WellCast v4 Stacked Ensemble (`XGBoost + HistGBM + Dual Specialists`)** | **`MAE = 2.3261 m` (+11.75% skill)** · **`RMSE = 5.6105 m` (+8.22% skill)** · **`R² = 0.8676`** (**`Pre-Monsoon MAE = 2.4069 m`, +15.61% skill**) |
| **Conformalized Quantile Regression (`P10–P90`)** | **`76.64%`** empirical holdout coverage (`MedAE = 1.03 m`) |
| **National Drought Monotonicity (`4,140` blocks)** | `normal`: `7.821 m` ≤ `minus10`: `7.907 m` ≤ `minus20`: `7.958 m` ≤ `minus30`: `7.994 m` |
| **Localization & Accessibility** | Full UI & advisory support across **English + all 22 Scheduled Indian Languages** (`23` languages total via compact header dropdown) |
