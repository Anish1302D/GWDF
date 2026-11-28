# Session 07 — v4 Multi-Agency 21-Year Data Expansion, Stacked Multi-Architecture AI & 6 XAI/Farmer Features

- **Date:** `2026-11-28` (`21:30–22:45 IST`)
- **Scope:** Pan-India v4 Multi-Modal Lakehouse (`2005–2026`), Stacked `XGBoost + HistGBM + Dual Specialists + CQR` Ensemble, and 6 Interactive Platform Features

## 1. Authentic Public Data Expansion (`2005–2026`, Zero Fabricated Data)
- Extended `data/scripts/download_all_india_data.py` and `data/scripts/fetch_and_clean.py`:
  - Added **16 official State Ground Water Department manual monitoring CSVs (`293.7 MB`)** from NWIC across **9 additional states** (`Telangana 2007–2026`, `Madhya Pradesh 1974–2025`, `Karnataka 1971–2026`, `Rajasthan`, `Andhra Pradesh`, `Haryana`, `Kerala`, `Odisha`) alongside the `63` CGWB state CSVs (`187.9 MB`) and `GSDA-Maharashtra` (`91.5 MB`).
  - Extracted **intra-seasonal January (Rabi pumping) and August (mid-monsoon recharge)** medians alongside May (`pre-monsoon`) and November (`post-monsoon`), expanding scanned records from `2.03M` to **`3,465,391` well readings** (`97.66%` spatial/alias match rate) and clean supervised transitions from `45,964` to **`108,486` (`2.36x` larger)**.
  - Downloaded **21-year (`2005–2025`) Multi-Modal NASA POWER Climate & Satellite Soil Moisture** across all `172` India `1.5°` cells (`PRECTOTCORR`, `T2M_MAX`, `RH2M`, `GWETROOT`, `GWETPROF`, `elev_m`), producing **`1,460,088` block-month rows**.

## 2. Stacked Physics-Guided v4 AI Ensemble (`ml/train.py`, `ml/evaluate.py`, `ml/make_forecasts.py`)
- Expanded feature matrix to **`33` strictly causal features** (`v4_multimodal_soil_heat_intraseasonal`) with physics-guided monotone constraints (`-1` on precipitation, departures, `soil_moisture_root_3m`, `soil_moisture_prof_6m`, `hydrothermal_index_6m`; `+1` on `peak_temp_max_6m_c`).
- Added leaf-wise **Scikit-Learn `HistGradientBoostingRegressor` (`loss="absolute_error"`, `model_hgb_p50.joblib`)** stacked via walk-forward OOF optimization alongside **Global Monotone XGBoost (`model_p50.json`)**, **Pre/Post-Monsoon Specialists (`model_pre_p50.json`, `model_post_p50.json`)**, and **Conformalized Quantile Regression (`model_p10.json`, `model_p90.json`)**.
- **Untouched 2024 Multi-State Holdout (`12` states, `1,939` block-seasons):**
  - Seasonal Naive Baseline: `MAE = 2.6358 m` · `RMSE = 6.1133 m` · `R² = 0.8428` (`Pre-Monsoon MAE = 2.8522 m`)
  - **WellCast v4 Stacked Ensemble:** **`MAE = 2.3261 m` (`+11.75%` skill)** · **`RMSE = 5.6105 m` (`+8.22%` skill)** · **`R² = 0.8676`** · **`Pre-Monsoon MAE = 2.4069 m` (`+15.61%` skill)** · **`P10–P90` Coverage = `76.64%`**.
  - Forecasted blocks across India increased from `3,998` to **`4,140` sub-districts / blocks**.

## 3. Six New Platform Features Delivered
1. **Explainable AI ("Why This Forecast?") Card (`ForecastExplainabilityCard.jsx`):** Per-block ranked physical driver attribution + live NASA deep soil wetness, peak heat demand, and elevation badges.
2. **20-Year Aquifer Health Scorecard (`AquiferScorecard.jsx`):** `A–F` resilience grading and 20-year (`2005–2025`) record shallowest-to-deepest range gauge.
3. **3-Mode Interactive Choropleth Map (`MapView.jsx`):** Instant toggle between *Risk Class*, *Predicted Depth (m)*, and *5-Yr Depletion Trend* on both national and state maps.
4. **Compound Extreme Heatwave & Pumping Surge Stress Toggle (`ScenarioSlider.jsx`, `App.jsx`):** Simulates `+1.5°C` heatwave / `+15%` extraction stress on top of rainfall drought scenarios.
5. **Gram Panchayat / KVK WhatsApp Bulletin Generator (`WhatsAppBulletinCard.jsx`):** One-click copyable/shareable localized WhatsApp advisory.
6. **5-Language Localization (`EN`, `HI`, `MR`, `PA` Punjabi, `TA` Tamil):** Added Punjabi (`pa.json`) and Tamil (`ta.json`) across UI and `ml/risk_rules.py` advisories.
