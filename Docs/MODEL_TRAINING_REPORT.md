# WellCast Pan-India v4: Stacked Multi-Architecture AI & Validation Report

> **Active Model Artifact:** `wellcast-stacked-xgb-hgb-cqr-v4-20261128` (`ml/artifacts_local/`)  
> **National Scope:** **35 Indian States & Union Territories** · **674 Districts** · **5,794 Sub-Districts / Blocks** (`4,140` actively forecasted blocks; `1,654` sparse/unmonitored blocks transparently marked `Insufficient Data`)  
> **Multi-Agency & Satellite Data Scale (2005–2026):** **3,465,391** official CGWB + 10 State Ground Water Department well readings + **1,460,088** multi-modal NASA POWER climate & satellite soil-moisture block-months -> **108,486** leak-free 6-month supervised transitions (`33` features)

---

## 1. Stacked Physics-Guided Ensemble Architecture (`6` Artifacts)

WellCast v4 predicts **6-month seasonal residual change over the Seasonal Naive baseline** (`y_delta = target_depth_next - prev_depth_mbgl`) across **`108,486` causal block-season transitions** (`2005–2026`) by combining two distinct gradient-boosting tree architectures with season specialists and conformal quantile calibration:

1. **Global Residual Monotone L1 XGBoost (`model_p50.json`):** `267` depth-wise trees (`objective = reg:absoluteerror`, `max_depth = 6`, `min_child_weight = 24`, `lr = 0.025`, `L1 = 2.0`, `L2 = 8.0`).
2. **Leaf-Wise Monotone L1 Histogram Gradient Boosting (`model_hgb_p50.joblib`):** `240` iterations of Scikit-Learn `HistGradientBoostingRegressor` (`loss = "absolute_error"`, `max_leaf_nodes = 45`, `max_depth = 7`, `min_samples_leaf = 30`, `l2_regularization = 5.0`), providing structural ensemble diversity against depth-wise XGBoost.
3. **Pre-Monsoon Drawdown Specialist XGBoost (`model_pre_p50.json`):** `226` trees dedicated to `Post-Monsoon (Nov) -> Pre-Monsoon (May)` dry-season pumping & heatwave drawdown.
4. **Post-Monsoon Recharge Specialist XGBoost (`model_post_p50.json`):** `226` trees dedicated to `Pre-Monsoon (May) -> Post-Monsoon (Nov)` monsoon infiltration & vadose recharge.
5. **Walk-Forward Optimized 3-Way Meta-Blend:**
   - **Pre-Monsoon Target (`season_code = 1`):** `0.35 * Global_XGB + 0.50 * HistGBM + 0.20 * PreSpecialist_XGB`
   - **Post-Monsoon Target (`season_code = 0`):** `0.15 * HistGBM + 0.65 * PostSpecialist_XGB`
6. **Conformalized Quantile Regression (`model_p10.json` + `model_p90.json` + CQR offset `-0.0757 m`):** Finite-sample Romano et al. (2019) conformal calibration delivering honest **`76.64%` holdout coverage** across both `2 m` coastal blocks and `118 m` North Gujarat deep alluvial aquifers.

### Physics-Guided Monotonicity Constraints (`MONOTONE_ARRAY` across all `33` features)
- **`-1` (Moisture -> Non-Increasing Depth):** `rain_3m_mm`, `rain_6m_mm`, `rain_12m_mm`, `rain_24m_mm`, `rain_departure_6m_pct`, `rain_departure_12m_pct`, `rain_departure_24m_pct`, `soil_moisture_root_3m`, `soil_moisture_prof_6m`, `hydrothermal_index_6m`.
- **`+1` (Extreme Heat -> Non-Decreasing Depth):** `peak_temp_max_6m_c`.
- **Verified National Scenario Monotonicity (`4,140` blocks):** `normal: 7.821 m` ≤ `minus10: 7.907 m` ≤ `minus20: 7.958 m` ≤ `minus30: 7.994 m`.

---

## 2. 4-Fold Expanding-Window Walk-Forward CV (`2020–2023`)

| Candidate Configuration | Walk-Forward Mean OOF MAE (`m`) | Walk-Forward Baseline MAE (`m`) | OOF Skill vs Baseline | Median Trees |
|---|---|---|---|---|
| Seasonal Naive Baseline (`prev_depth_mbgl`) | `2.4068` | `2.4068` | `0.00%` | — |
| `shallow_l1_strong_reg` (`depth=4`) | `2.0972` | `2.4068` | `+12.86%` | `319` |
| `balanced_l1_med_reg` (`depth=5`) | `2.0892` | `2.4068` | `+13.20%` | `236` |
| **`deep_l1_national_v4` (`depth=6`, Selected)** | **`2.0856`** | **`2.4068`** | **`+13.35%`** | **`267`** |
| `deep7_l1_multimodal_v4` (`depth=7`) | `2.0876` | `2.4068` | `+13.26%` | `330` |

---

## 3. Untouched 2024 Multi-State Holdout & Architecture Ablation (`12` States, `1,939` Rows)

Evaluated strictly chronologically (`Train: 2006–2022` `101,286` rows · `Val: 2023` `4,272` rows · `Untouched Holdout Test: 2024` `1,939` rows across `12` states; final production ensemble then refit on all **`108,463`** rows through `2026`):

| Model / Architecture Ablation | Overall MAE (`m`) | Median AE (`m`) | RMSE (`m`) | `R²` | Pre-Monsoon MAE (`996` rows) | Post-Monsoon MAE (`943` rows) | Skill vs Baseline |
|---|---|---|---|---|---|---|---|
| Historical Block Seasonal Climatology | `3.4611` | `1.664` | `7.2068` | `0.7816` | `3.6161` | `3.2974` | `-31.31%` |
| Seasonal Naive Baseline (Same Season Last Yr) | `2.6358` | `1.120` | `6.1133` | `0.8428` | `2.8522` | `2.4072` | `0.00%` |
| Global Monotone XGBoost Only | `2.3617` | — | — | — | — | — | `+10.40%` |
| Monotone Scikit-Learn HistGBM Only | `2.3089` | — | — | — | — | — | `+12.40%` |
| **WellCast v4 Stacked Ensemble + CQR (Production)** | **`2.3261`** | **`1.030`** | **`5.6105`** | **`0.8676`** | **`2.4069` (`+15.61%`)** | **`2.2406` (`+6.92%`)** | **`+11.75%` MAE (`+8.22%` RMSE)** |

---

## 4. Top Multi-Modal Hydrological, Satellite & Topographic Features (`33` Features)

1. `prev_anomaly_vs_target_mean` (`13.48%`) — Causal mean-reversion pull toward block seasonal equilibrium
2. `prev_change_mbgl` (`13.41%`) — Preceding 6-month seasonal drawdown/recharge amplitude
3. `season_code` (`7.51%`) — Dry pre-monsoon vs wet post-monsoon transition regime
4. `curr_anomaly_vs_season_mean` (`5.37%`) — Current aquifer stress relative to 20-year normal
5. `lat` (`3.87%`), `yoy_change_mbgl` (`3.58%`), `prev_depth_mbgl` (`3.57%`), `target_season_2yr_ago_depth` (`3.25%`), `district_seasonal_shift` (`3.09%`), `block_hist_std` (`3.02%`)
6. **New v4 Multi-Modal & Intra-Seasonal Signals:** `hydrothermal_index_6m` (`2.90%`, #11), `humidity_6m_pct` (`2.35%`, #14), `soil_moisture_root_3m` (`1.96%`, #16), `soil_moisture_prof_6m` (`1.70%`, #21), `intra_quarter_delta_mbgl` (`1.56%`, #23, January Rabi & August mid-monsoon velocities), `elev_m` (`1.25%`), and `peak_temp_max_6m_c` (`0.84%`).
