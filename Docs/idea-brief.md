# WellCast: Idea Brief

> **Event:** Campus to Cloud Hackathon sponsored by AWS (Techfest 2026-27, IIT Bombay)

| Field | Value |
|---|---|
| **Project Name** | WellCast: Pan-India Groundwater Depletion Forecaster |
| **Tagline** | *See groundwater stress before it hits.* |
| **Geographic Scope** | **All-India** — **`35` States & UTs**, **`674` Districts**, **`5,794` Sub-Districts / Blocks** (`4,140` actively forecasted) |
| **Live CloudFront Prototype URL** | https://d3h5de8dszpl4v.cloudfront.net |
| **Live AWS API Health Check** | https://5u9mcpa8vk.execute-api.ap-southeast-2.amazonaws.com/health |
| **Team Name / ID** | `<TEAM_NAME> / <TECHFEST_TEAM_ID>` |
| **AWS Builder Center Alias** | `<BUILDER_CENTER_ALIAS>` |
| **Public Code Repository** | `https://github.com/Anish1302D/GWDF` |

---

## 1. The Problem

India is the world's largest extractor of groundwater, supplying the majority of rural drinking water and agricultural irrigation. Yet **groundwater depletion remains invisible at the local decision level until borewells run dry**:

- **Farmers** commit to water-intensive crops (sugarcane, summer paddy) or take loans to drill deeper borewells before knowing whether their local aquifer will endure the upcoming dry season.
- **Block and District Water Planners** depend on periodic assessments that are backward-looking and published months after seasonal shifts occur.
- **Fragmented Public Data:** Monitoring-well depths (CGWB + State GW Departments), satellite soil wetness & heat anomalies (NASA POWER), and sub-district boundaries sit across disconnected portals, rarely fused into a **forward-looking, explainable, multilingual local warning**.

---

## 2. Who It Helps

| Target User | Pain Point Solved | What WellCast Delivers |
|---|---|---|
| **Farmers & Gram Panchayats** | Uncertainty over seasonal water availability, borewell dry-out risk, and village crop/recharge budgeting | **Action Mode — Panchayat Water Budget & Action Planner** (1-page printable PDF + WhatsApp plan), **Report Today's Well Level (`Community Reported`)**, All-India map, **Safe / Watch / Critical** rating, **20-Year Scorecard (`A–F`)**, **Crop Matrix**, **Borewell & Recharge Simulators**, and **English + all 22 Constitutional Indian Languages** |
| **Block & District Water Planners** | Difficulty prioritizing limited water tankers, check dams, and micro-irrigation subsidies | National & State **Priority Ranking Dashboards**, **3-Mode Choropleth Map** (*Risk Class / Depth / 5-Yr Velocity*), **Cross-India 3-Block Compare Studio**, CSV export, and **-10% / -20% / -30% Drought + +1.5°C Heatwave Stress Testing** |
| **NGOs & Researchers** | High friction cleaning & joining multi-decade hydrology and satellite records | Open, reproducible pipeline over **`3.47M`** official well readings (`2005–2026`) + **`1.46M`** NASA satellite soil-moisture/climate rows, **Explainable AI (`XAI`) drivers**, CQR `P10–P90` bounds, and strict zero-fabricated-data integrity |

---

## 3. How WellCast Works on AWS

1. **Multi-Agency & Satellite Data Fusion (`2005–2026`):** Combines **`3,465,391`** raw monitoring-well readings from **CGWB** (`63` state archives) and **10 State Ground Water Departments** (`MH`, `TG`, `MP`, `KA`, `RJ`, `AP`, `KL`, `OD`, `HR`) with **21-year NASA POWER Satellite Soil Moisture (`GWETROOT`, `GWETPROF`), Precipitation (`PRECTOTCORR`), Peak Heat (`T2M_MAX`), Humidity, and Elevation**, matching **`97.66%`** of readings across `5,794` canonical sub-districts.
2. **Serverless Lakehouse Analytics (Amazon S3 + Amazon Athena):** Stores Snappy Parquet tables (`raw/`, `curated/`, `forecasts/`) in private S3 and queries them via serverless Trino SQL (`wellcast.forecasts`), computing **`33` strictly causal hydrological, spatial, and intra-seasonal features** across **`108,486` leak-free 6-month transitions**.
3. **Stacked Physics-Guided AI + Conformal Uncertainty:** Blends depth-wise **Monotone L1 XGBoost**, leaf-wise **Scikit-Learn Monotone `HistGradientBoostingRegressor`**, and **Dual Pre/Post-Monsoon Specialists** with **Conformalized Quantile Regression (`P10–P90`)**:
   - Beats Seasonal Naive on the untouched multi-state holdout (**`MAE = 2.3261 m` vs `2.6358 m`, `+11.75%` overall skill**; **`Pre-Monsoon MAE = 2.4069 m` vs `2.8522 m`, `+15.61%` dry-season skill**; **`R² = 0.8676`**; **`76.64%` CQR coverage**).
4. **Instant Edge Serving at Sub-\$1/Month (AWS Lambda + API Gateway + CloudFront OAC):** Precomputes state-sharded JSON bundles across all 4 drought scenarios in private S3, served via `wellcast-api` Lambda (`5-min` memory cache) and CloudFront HTTPS CDN — delivering sub-50 ms interactions on rural 4G phones with **zero idle compute or GPU servers**.
