"""Pan-India v4 Stacked Ensemble Forecast, Explainable AI (XAI) & State-Sharded API Exporter.

Scores next-season groundwater depth (`mbgl`), CQR-calibrated P10-P90 uncertainty bounds,
per-block Explainable AI (`top_drivers`), 20-year Aquifer Health Scorecards (`A-F` grades +
record shallowest/deepest gauges), and state-calibrated risk classes across all Indian States & UTs
and 4 rainfall scenarios (`normal` 100%, `minus10` 90%, `minus20` 80%, `minus30` 70%).
"""

from __future__ import annotations

import json
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import duckdb
import joblib
import numpy as np
import pandas as pd
import xgboost as xgb

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from ml.evaluate import FEATURE_COLUMNS, enforce_prediction_bounds  # noqa: E402
from ml.risk_rules import (  # noqa: E402
    calibrate_state_thresholds_from_data,
    classify_risk,
    compute_resilience_grade,
    get_advice,
)
from ml.train import predict_blended_delta  # noqa: E402

SCENARIO_CONFIG: list[tuple[str, int, float]] = [
    ("normal", 100, 1.00),
    ("minus10", 90, 0.90),
    ("minus20", 80, 0.80),
    ("minus30", 70, 0.70),
]


def _next_season_label(obs_date_str: str, season: str) -> str:
    yr = int(str(obs_date_str)[:4])
    if season == "pre-monsoon":
        return f"{yr}-post-monsoon"
    return f"{yr + 1}-pre-monsoon"


def _load_models(
    artifacts_dir: Path,
) -> tuple[xgb.XGBRegressor, xgb.XGBRegressor | None, xgb.XGBRegressor | None, Any, xgb.XGBRegressor, xgb.XGBRegressor, dict[str, Any]]:
    metrics = json.loads((artifacts_dir / "metrics.json").read_text(encoding="utf-8"))
    m_p50 = xgb.XGBRegressor()
    m_p10 = xgb.XGBRegressor()
    m_p90 = xgb.XGBRegressor()
    m_p50.load_model(str(artifacts_dir / "model_p50.json"))
    m_p10.load_model(str(artifacts_dir / "model_p10.json"))
    m_p90.load_model(str(artifacts_dir / "model_p90.json"))

    m_pre = None
    m_post = None
    if (artifacts_dir / "model_pre_p50.json").is_file() and (artifacts_dir / "model_post_p50.json").is_file():
        m_pre = xgb.XGBRegressor()
        m_post = xgb.XGBRegressor()
        m_pre.load_model(str(artifacts_dir / "model_pre_p50.json"))
        m_post.load_model(str(artifacts_dir / "model_post_p50.json"))

    m_hgb = None
    if (artifacts_dir / "model_hgb_p50.joblib").is_file():
        m_hgb = joblib.load(artifacts_dir / "model_hgb_p50.joblib")

    return m_p50, m_pre, m_post, m_hgb, m_p10, m_p90, metrics


def _build_scenario_features(infer_df: pd.DataFrame, mult: float) -> tuple[pd.DataFrame, np.ndarray]:
    df_s = infer_df.copy()
    r3_norm = df_s["rain_3m_normal_mm"].fillna(df_s["rain_3m_mm"]).clip(lower=0.0)
    r6_norm = df_s["rain_6m_normal_mm"].fillna(df_s["rain_6m_mm"]).clip(lower=0.0)
    r12_norm = df_s["rain_12m_normal_mm"].fillna(df_s["rain_12m_mm"]).clip(lower=1.0)
    r24_norm = df_s["rain_24m_normal_mm"].fillna(df_s["rain_24m_mm"]).clip(lower=1.0)

    prior_12m = (df_s["rain_24m_mm"] - df_s["rain_12m_mm"]).clip(lower=0.0)

    df_s["rain_3m_mm"] = (mult * r3_norm).round(2)
    df_s["rain_6m_mm"] = (mult * r6_norm).round(2)
    df_s["rain_12m_mm"] = (mult * r12_norm).round(2)
    df_s["rain_24m_mm"] = (prior_12m + df_s["rain_12m_mm"]).round(2)

    df_s["rain_departure_6m_pct"] = round((mult - 1.0) * 100.0, 2)
    df_s["rain_departure_12m_pct"] = round((mult - 1.0) * 100.0, 2)
    df_s["rain_departure_24m_pct"] = (((df_s["rain_24m_mm"] - r24_norm) / r24_norm) * 100.0).round(2)

    # Physically couple vadose soil moisture & hydrothermal balance with drought multiplier
    if "soil_moisture_root_3m" in df_s.columns:
        df_s["soil_moisture_root_3m"] = (df_s["soil_moisture_root_3m"].fillna(0.42) * (0.35 + 0.65 * mult)).round(4)
    if "soil_moisture_prof_6m" in df_s.columns:
        df_s["soil_moisture_prof_6m"] = (df_s["soil_moisture_prof_6m"].fillna(0.45) * (0.45 + 0.55 * mult)).round(4)
    if "hydrothermal_index_6m" in df_s.columns and "peak_temp_max_6m_c" in df_s.columns:
        denom = np.maximum(df_s["peak_temp_max_6m_c"].fillna(34.0) * 6.0, 30.0)
        df_s["hydrothermal_index_6m"] = (df_s["rain_6m_mm"] / denom).round(3)

    eff_soil_prof = (
        df_s["soil_moisture_prof_6m"].to_numpy(dtype=float)
        if "soil_moisture_prof_6m" in df_s.columns
        else np.full(len(df_s), 0.45)
    )

    X = df_s[FEATURE_COLUMNS].copy()
    for c in FEATURE_COLUMNS:
        X[c] = pd.to_numeric(X[c], errors="coerce")
    return X, eff_soil_prof


def _compute_top_drivers(
    row: Any,
    rain_pct: int,
    eff_soil_prof: float,
) -> list[dict[str, Any]]:
    candidates: list[dict[str, Any]] = []

    # 1. Current water-table anomaly vs long-term block seasonal equilibrium
    anom = float(getattr(row, "curr_anomaly_vs_season_mean", 0.0) or 0.0)
    anom_stress = anom > 0.12
    candidates.append(
        {
            "label": "Aquifer Equilibrium Anomaly",
            "value_text": (
                f"+{anom:.1f} m deeper than normal"
                if anom_stress
                else f"{abs(anom):.1f} m shallower than normal"
            ),
            "direction": "stress" if anom_stress else "relief",
            "strength_pct": int(min(96, max(18, round(25 + abs(anom) * 18)))),
        }
    )

    # 2. Rainfall / Drought Scenario Departure
    obs_rain_dep = float(getattr(row, "rain_departure_12m_pct", 0.0) or 0.0)
    eff_rain_dep = float(rain_pct - 100) if rain_pct < 100 else obs_rain_dep
    rain_stress = eff_rain_dep < -3.0
    candidates.append(
        {
            "label": "Monsoon Recharge Balance" if rain_pct == 100 else f"Simulated Drought ({rain_pct}% Rain)",
            "value_text": f"{eff_rain_dep:+.0f}% vs 20-yr normal",
            "direction": "stress" if rain_stress else "relief",
            "strength_pct": int(min(96, max(20, round(24 + abs(eff_rain_dep) * 2.1)))),
        }
    )

    # 3. NASA Satellite Deep-Profile Soil Wetness
    soil_pct = int(round(eff_soil_prof * 100))
    soil_stress = eff_soil_prof < 0.43
    candidates.append(
        {
            "label": "NASA Deep Soil Wetness",
            "value_text": f"{soil_pct}% profile saturation ({'dry vadose' if soil_stress else 'moist recharge'})",
            "direction": "stress" if soil_stress else "relief",
            "strength_pct": int(min(94, max(18, round(22 + abs(eff_soil_prof - 0.46) * 190)))),
        }
    )

    # 4. 5-Year Structural Depletion Velocity
    tr5 = float(getattr(row, "depth_trend_5yr", 0.0) or 0.0)
    tr_stress = tr5 > 0.12
    candidates.append(
        {
            "label": "5-Yr Aquifer Depletion Velocity",
            "value_text": f"{tr5:+.2f} m/yr {'drop' if tr_stress else 'recovery/stable'}",
            "direction": "stress" if tr_stress else "relief",
            "strength_pct": int(min(95, max(16, round(20 + abs(tr5) * 48)))),
        }
    )

    # 5. Peak 6-Month Evapotranspirative Heat Demand
    tmax = float(getattr(row, "peak_temp_max_6m_c", 34.0) or 34.0)
    heat_stress = tmax >= 38.5
    candidates.append(
        {
            "label": "Peak Evapotranspirative Heat",
            "value_text": f"{tmax:.1f}°C 6-mo peak ({'high ET demand' if heat_stress else 'moderate ET'})",
            "direction": "stress" if heat_stress else "relief",
            "strength_pct": int(min(92, max(15, round(18 + abs(tmax - 36.5) * 8.5)))),
        }
    )

    candidates.sort(key=lambda item: item["strength_pct"], reverse=True)
    return candidates[:4]


def main() -> None:
    processed = REPO_ROOT / "data" / "processed_local"
    artifacts_dir = REPO_ROOT / "ml" / "artifacts_local"
    api_dir = processed / "api"
    forecasts_parquet_dir = processed / "forecasts"
    forecasts_parquet_dir.mkdir(parents=True, exist_ok=True)

    if api_dir.exists():
        for child in api_dir.iterdir():
            if child.name == "geojson":
                continue
            if child.is_dir():
                shutil.rmtree(child)
            else:
                child.unlink()

    for sub in ("blocks", "forecasts_bundle", "history_bundle", "rankings"):
        (api_dir / sub).mkdir(parents=True, exist_ok=True)

    blocks_df = pd.read_parquet(processed / "raw" / "block" / "blocks.parquet")
    wl_df = pd.read_parquet(processed / "raw" / "water_level" / "water_level.parquet")
    rain_df = pd.read_parquet(processed / "raw" / "rainfall_monthly" / "rainfall_monthly.parquet")
    infer_df = pd.read_parquet(processed / "curated" / "ml_inference" / "latest_features.parquet")

    m_p50, m_pre, m_post, m_hgb, m_p10, m_p90, metrics = _load_models(artifacts_dir)
    global_thresholds = metrics["calibrated_risk_thresholds"]
    state_thresholds = calibrate_state_thresholds_from_data(wl_df)

    model_version = metrics["model_version"]
    cqr_offset = float(metrics.get("cqr_offset_mbgl", 0.0))
    blend_weights = metrics.get("season_blend_weights")
    res_q10 = float(metrics.get("residual_q10_mbgl", -1.2))
    res_q90 = float(metrics.get("residual_q90_mbgl", 1.2))
    use_fallback = metrics.get("active_serving_strategy") == "baseline_plus_trend_fallback"
    is_residual = metrics.get("target_formulation") == "residual_over_seasonal_naive"
    generated_ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    rain_df["month_dt"] = pd.to_datetime(rain_df["month"])
    rain_df["yr"] = rain_df["month_dt"].dt.year
    rain_df["mo"] = rain_df["month_dt"].dt.month
    monsoon_df = (
        rain_df[rain_df["mo"].isin([6, 7, 8, 9])]
        .groupby(["block_id", "yr"], as_index=False)
        .agg(rainfall_mm=("rainfall_mm", "sum"), normal_mm=("normal_rainfall_mm", "sum"))
        .sort_values(["block_id", "yr"])
    )
    monsoon_df["departure_pct"] = np.where(
        monsoon_df["normal_mm"] > 1.0,
        ((monsoon_df["rainfall_mm"] - monsoon_df["normal_mm"]) / monsoon_df["normal_mm"]) * 100.0,
        0.0,
    ).round(1)
    normal_monsoon_lookup: dict[str, float] = (
        monsoon_df.groupby("block_id")["normal_mm"].median().round(1).to_dict()
    )

    infer_df["obs_date_str"] = infer_df["obs_date"].astype(str)
    infer_df["next_season_label"] = [
        _next_season_label(d, s) for d, s in zip(infer_df["obs_date_str"], infer_df["season"])
    ]

    # Eligible blocks across India: >= 4 seasonal observations and latest obs >= 2021
    infer_df["latest_year"] = infer_df["obs_date_str"].str.slice(0, 4).astype(int)
    eligible_df = (
        infer_df[(infer_df["block_total_obs"] >= 4) & (infer_df["latest_year"] >= 2021)]
        .copy()
        .reset_index(drop=True)
    )
    latest_obs_date = str(eligible_df["obs_date_str"].max())
    earliest_active_obs_date = str(eligible_df["obs_date_str"].min())
    latest_subset = eligible_df[eligible_df["obs_date_str"] == latest_obs_date]
    dominant_forecast_season = str(latest_subset["next_season_label"].mode().iloc[0])
    current_feed_blocks_n = int((eligible_df["latest_year"] >= 2025).sum())
    archive_blocks_n = int((eligible_df["latest_year"] < 2025).sum())

    scenario_predictions: dict[str, dict[str, dict[str, Any]]] = {}
    s_codes = eligible_df["season_code"].to_numpy()
    base_anchor = eligible_df["prev_depth_mbgl"].fillna(eligible_df["depth_mbgl"]).to_numpy(dtype=float)

    for scen_key, rain_pct, mult in SCENARIO_CONFIG:
        X_s, eff_soil_prof = _build_scenario_features(eligible_df, mult)
        if use_fallback:
            trend = np.clip(eligible_df["depth_trend_5yr"].fillna(0.0).to_numpy(dtype=float), -2.0, 2.0)
            p50_raw = base_anchor + 0.5 * trend + (1.0 - mult) * 3.5
            p10_raw = p50_raw + res_q10
            p90_raw = p50_raw + res_q90
        else:
            offset = base_anchor if is_residual else 0.0
            if m_pre is not None and m_post is not None and blend_weights is not None:
                delta_pred = predict_blended_delta(
                    X_s, s_codes, m_p50, m_pre, m_post, blend_weights, m_hgb=m_hgb
                )
            else:
                delta_pred = m_p50.predict(X_s)
            p50_raw = offset + delta_pred
            p10_raw = offset + m_p10.predict(X_s) - cqr_offset
            p90_raw = offset + m_p90.predict(X_s) + cqr_offset

        p50, low, high = enforce_prediction_bounds(p50_raw, p10_raw, p90_raw)
        scen_map: dict[str, dict[str, Any]] = {}
        for idx, row in enumerate(eligible_df.itertuples(index=False)):
            st_c = str(row.block_id)[:2]
            t_state = state_thresholds.get(st_c, global_thresholds)
            ref_same = float(row.prev_depth_mbgl) if pd.notna(row.prev_depth_mbgl) else float(row.depth_mbgl)
            yoy_delta = round(float(p50[idx]) - ref_same, 2)
            trend_5 = float(row.depth_trend_5yr) if pd.notna(row.depth_trend_5yr) else 0.0
            r_class, r_score = classify_risk(float(p50[idx]), yoy_delta, trend_5, t_state)
            grade = compute_resilience_grade(r_class, r_score)

            rec_min = getattr(row, "record_shallowest_mbgl", None)
            rec_max = getattr(row, "record_deepest_mbgl", None)
            tmax = getattr(row, "peak_temp_max_6m_c", None)

            obs_str = str(row.obs_date)
            is_hist_snap = int(obs_str[:4]) < 2025
            scen_map[row.block_id] = {
                "scenario": scen_key,
                "rainfall_pct_of_normal": rain_pct,
                "forecast_season": _next_season_label(obs_str, str(row.season)),
                "current_obs_date": obs_str,
                "is_historical_snapshot": is_hist_snap,
                "snapshot_type": "historical_nwic_archive" if is_hist_snap else "current_2025_2026_feed",
                "model_refreshed_at": generated_ts,
                "current_depth_mbgl": round(float(row.depth_mbgl), 2),
                "predicted_depth_mbgl": float(p50[idx]),
                "lower_bound": float(low[idx]),
                "upper_bound": float(high[idx]),
                "predicted_yoy_change_mbgl": yoy_delta,
                "depth_trend_5yr": round(trend_5, 2),
                "well_count": int(row.well_count),
                "seasons_monitored": int(getattr(row, "block_total_obs", 0)),
                "record_shallowest_mbgl": round(float(rec_min), 2) if pd.notna(rec_min) else None,
                "record_deepest_mbgl": round(float(rec_max), 2) if pd.notna(rec_max) else None,
                "soil_moisture_prof": round(float(eff_soil_prof[idx]), 3),
                "peak_temp_max_c": round(float(tmax), 1) if pd.notna(tmax) else None,
                "risk_class": r_class,
                "risk_score": r_score,
                "resilience_grade": grade,
                "top_drivers": _compute_top_drivers(row, rain_pct, float(eff_soil_prof[idx])),
            }
        scenario_predictions[scen_key] = scen_map

    means = {
        s: round(float(np.mean([v["predicted_depth_mbgl"] for v in scenario_predictions[s].values()])), 3)
        for s, _, _ in SCENARIO_CONFIG
    }
    assert means["normal"] <= means["minus10"] + 1e-6 <= means["minus20"] + 2e-6 <= means["minus30"] + 3e-6, (
        f"Scenario monotonicity violated! Mean predicted depths: {means}"
    )

    parquet_rows: list[dict[str, Any]] = []
    blocks_by_state = {st: grp for st, grp in blocks_df.groupby("state_code")}

    for scen_key, rain_pct, _ in SCENARIO_CONFIG:
        all_blocks_compact: list[dict[str, Any]] = []
        all_rankings: list[dict[str, Any]] = []
        national_summary = {
            "total_blocks": int(len(blocks_df)),
            "critical": 0,
            "watch": 0,
            "safe": 0,
            "insufficient_data": 0,
        }
        states_summary_rows: list[dict[str, Any]] = []

        for st_code, st_df in sorted(blocks_by_state.items()):
            state_name = str(st_df["state"].iloc[0])
            st_forecasts_bundle: dict[str, dict[str, Any]] = {}
            st_blocks_list: list[dict[str, Any]] = []
            st_rankings: list[dict[str, Any]] = []
            st_counts = {
                "total_blocks": int(len(st_df)),
                "critical": 0,
                "watch": 0,
                "safe": 0,
                "insufficient_data": 0,
            }
            st_depths: list[float] = []
            st_trends: list[float] = []
            st_scores: list[float] = []

            for b in st_df.itertuples(index=False):
                pred_info = scenario_predictions[scen_key].get(b.block_id)
                norm_monsoon = float(normal_monsoon_lookup.get(b.block_id, 750.0))
                blk_elev = round(float(getattr(b, "elev_m", 250.0) or 250.0), 1)
                if pred_info is None:
                    st_counts["insufficient_data"] += 1
                    national_summary["insufficient_data"] += 1
                    payload = {
                        "block_id": b.block_id,
                        "state_code": st_code,
                        "state": b.state,
                        "district": b.district,
                        "block_name": b.block_name,
                        "granularity": b.granularity,
                        "elev_m": blk_elev,
                        "scenario": scen_key,
                        "rainfall_pct_of_normal": rain_pct,
                        "forecast_season": dominant_forecast_season,
                        "current_obs_date": None,
                        "is_historical_snapshot": False,
                        "snapshot_type": "insufficient_monitoring_history",
                        "model_refreshed_at": generated_ts,
                        "current_depth_mbgl": None,
                        "predicted_depth_mbgl": None,
                        "lower_bound": None,
                        "upper_bound": None,
                        "predicted_yoy_change_mbgl": None,
                        "depth_trend_5yr": None,
                        "normal_monsoon_mm": norm_monsoon,
                        "extraction_stage": b.extraction_stage,
                        "risk_class": "Insufficient Data",
                        "risk_score": 0.0,
                        "resilience_grade": "-",
                        "seasons_monitored": 0,
                        "record_shallowest_mbgl": None,
                        "record_deepest_mbgl": None,
                        "soil_moisture_prof": None,
                        "peak_temp_max_c": None,
                        "top_drivers": [],
                        "well_count": 0,
                        "is_imputed_history": False,
                        "rainfall_source_level": "nasa_power_multimodal_gridded",
                        "advice": get_advice("Insufficient Data"),
                        "available_scenarios": [s[0] for s in SCENARIO_CONFIG],
                    }
                else:
                    rc = pred_info["risk_class"]
                    st_counts[rc.lower()] += 1
                    national_summary[rc.lower()] += 1
                    st_depths.append(pred_info["predicted_depth_mbgl"])
                    st_trends.append(pred_info["depth_trend_5yr"])
                    st_scores.append(pred_info["risk_score"])
                    payload = {
                        "block_id": b.block_id,
                        "state_code": st_code,
                        "state": b.state,
                        "district": b.district,
                        "block_name": b.block_name,
                        "granularity": b.granularity,
                        "elev_m": blk_elev,
                        "scenario": scen_key,
                        "rainfall_pct_of_normal": rain_pct,
                        "forecast_season": pred_info["forecast_season"],
                        "current_obs_date": pred_info["current_obs_date"],
                        "is_historical_snapshot": pred_info["is_historical_snapshot"],
                        "snapshot_type": pred_info["snapshot_type"],
                        "model_refreshed_at": pred_info["model_refreshed_at"],
                        "current_depth_mbgl": pred_info["current_depth_mbgl"],
                        "predicted_depth_mbgl": pred_info["predicted_depth_mbgl"],
                        "lower_bound": pred_info["lower_bound"],
                        "upper_bound": pred_info["upper_bound"],
                        "predicted_yoy_change_mbgl": pred_info["predicted_yoy_change_mbgl"],
                        "depth_trend_5yr": pred_info["depth_trend_5yr"],
                        "normal_monsoon_mm": norm_monsoon,
                        "extraction_stage": b.extraction_stage,
                        "risk_class": rc,
                        "risk_score": pred_info["risk_score"],
                        "resilience_grade": pred_info["resilience_grade"],
                        "seasons_monitored": pred_info["seasons_monitored"],
                        "record_shallowest_mbgl": pred_info["record_shallowest_mbgl"],
                        "record_deepest_mbgl": pred_info["record_deepest_mbgl"],
                        "soil_moisture_prof": pred_info["soil_moisture_prof"],
                        "peak_temp_max_c": pred_info["peak_temp_max_c"],
                        "top_drivers": pred_info["top_drivers"],
                        "well_count": pred_info["well_count"],
                        "is_imputed_history": False,
                        "rainfall_source_level": "nasa_power_multimodal_gridded",
                        "advice": get_advice(rc),
                        "available_scenarios": [s[0] for s in SCENARIO_CONFIG],
                    }
                    rank_entry = {
                        "block_id": b.block_id,
                        "state_code": st_code,
                        "state": b.state,
                        "district": b.district,
                        "block_name": b.block_name,
                        "extraction_stage": b.extraction_stage,
                        "current_depth_mbgl": pred_info["current_depth_mbgl"],
                        "predicted_depth_mbgl": pred_info["predicted_depth_mbgl"],
                        "lower_bound": pred_info["lower_bound"],
                        "upper_bound": pred_info["upper_bound"],
                        "predicted_yoy_change_mbgl": pred_info["predicted_yoy_change_mbgl"],
                        "depth_trend_5yr": pred_info["depth_trend_5yr"],
                        "well_count": pred_info["well_count"],
                        "risk_class": rc,
                        "risk_score": pred_info["risk_score"],
                        "resilience_grade": pred_info["resilience_grade"],
                    }
                    st_rankings.append(rank_entry)
                    all_rankings.append(dict(rank_entry))

                st_forecasts_bundle[b.block_id] = payload
                compact_blk = {
                    "block_id": b.block_id,
                    "state_code": st_code,
                    "state": b.state,
                    "district": b.district,
                    "block_name": b.block_name,
                    "lat": float(b.lat),
                    "lon": float(b.lon),
                    "current_obs_date": payload["current_obs_date"],
                    "forecast_season": payload["forecast_season"],
                    "is_historical_snapshot": payload["is_historical_snapshot"],
                    "current_depth_mbgl": payload["current_depth_mbgl"],
                    "predicted_depth_mbgl": payload["predicted_depth_mbgl"],
                    "lower_bound": payload["lower_bound"],
                    "upper_bound": payload["upper_bound"],
                    "depth_trend_5yr": payload["depth_trend_5yr"],
                    "well_count": payload["well_count"],
                    "risk_class": payload["risk_class"],
                    "risk_score": payload["risk_score"],
                    "resilience_grade": payload["resilience_grade"],
                }
                st_blocks_list.append(compact_blk)
                all_blocks_compact.append(compact_blk)

                parquet_rows.append(
                    {
                        "block_id": b.block_id,
                        "state_code": st_code,
                        "state": b.state,
                        "district": b.district,
                        "block_name": b.block_name,
                        "scenario": scen_key,
                        "rainfall_pct_of_normal": rain_pct,
                        "forecast_season": payload["forecast_season"],
                        "current_depth_mbgl": payload["current_depth_mbgl"],
                        "predicted_depth_mbgl": payload["predicted_depth_mbgl"],
                        "lower_bound": payload["lower_bound"],
                        "upper_bound": payload["upper_bound"],
                        "predicted_yoy_change_mbgl": payload["predicted_yoy_change_mbgl"],
                        "depth_trend_5yr": payload["depth_trend_5yr"],
                        "risk_class": payload["risk_class"],
                        "risk_score": payload["risk_score"],
                        "resilience_grade": payload["resilience_grade"],
                        "model_version": model_version,
                        "generated_at": pd.Timestamp.now(tz="UTC"),
                    }
                )

            (api_dir / "forecasts_bundle" / f"{st_code}_{scen_key}.json").write_text(
                json.dumps(st_forecasts_bundle, ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8",
            )
            st_blocks_doc = {
                "state_code": st_code,
                "state": state_name,
                "granularity": "block",
                "scenario": scen_key,
                "forecast_season": dominant_forecast_season,
                "count": len(st_blocks_list),
                "blocks": st_blocks_list,
            }
            (api_dir / "blocks" / f"{st_code}_{scen_key}.json").write_text(
                json.dumps(st_blocks_doc, ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8",
            )
            if st_code == "MH" and scen_key == "normal":
                (api_dir / "blocks.json").write_text(
                    json.dumps(st_blocks_doc, ensure_ascii=False, separators=(",", ":")),
                    encoding="utf-8",
                )

            st_rankings.sort(key=lambda r: (r["risk_score"], r["predicted_depth_mbgl"] or 0.0), reverse=True)
            for idx, item in enumerate(st_rankings, start=1):
                item["rank"] = idx
            st_rank_doc = {
                "state_code": st_code,
                "state": state_name,
                "scenario": scen_key,
                "forecast_season": dominant_forecast_season,
                "summary": st_counts,
                "rankings": st_rankings,
            }
            (api_dir / "rankings" / f"{st_code}_{scen_key}.json").write_text(
                json.dumps(st_rank_doc, ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8",
            )

            forecasted_n = st_counts["critical"] + st_counts["watch"] + st_counts["safe"]
            if forecasted_n == 0:
                st_rc = "Insufficient Data"
                st_score = 0.0
                mean_d = None
                mean_tr = None
            else:
                crit_share = st_counts["critical"] / forecasted_n
                watch_share = st_counts["watch"] / forecasted_n
                st_score = round(float(np.percentile(st_scores, 75)) if st_scores else 0.0, 1)
                mean_d = round(float(np.mean(st_depths)), 2)
                mean_tr = round(float(np.mean(st_trends)), 2) if st_trends else 0.0
                if crit_share >= 0.22 or st_score >= 68.0:
                    st_rc = "Critical"
                elif (crit_share + watch_share) >= 0.35 or st_score >= 40.0:
                    st_rc = "Watch"
                else:
                    st_rc = "Safe"

            states_summary_rows.append(
                {
                    "state_code": st_code,
                    "state": state_name,
                    "lat": round(float(st_df["lat"].mean()), 3),
                    "lon": round(float(st_df["lon"].mean()), 3),
                    "total_blocks": st_counts["total_blocks"],
                    "forecasted_blocks": forecasted_n,
                    "critical": st_counts["critical"],
                    "watch": st_counts["watch"],
                    "safe": st_counts["safe"],
                    "insufficient_data": st_counts["insufficient_data"],
                    "mean_predicted_depth_mbgl": mean_d,
                    "mean_trend_5yr": mean_tr,
                    "risk_class": st_rc,
                    "risk_score": st_score,
                }
            )

        (api_dir / "blocks" / f"ALL_{scen_key}.json").write_text(
            json.dumps(
                {
                    "state_code": "ALL",
                    "state": "All India",
                    "granularity": "block",
                    "scenario": scen_key,
                    "forecast_season": dominant_forecast_season,
                    "count": len(all_blocks_compact),
                    "blocks": all_blocks_compact,
                },
                ensure_ascii=False,
                separators=(",", ":"),
            ),
            encoding="utf-8",
        )

        all_rankings.sort(key=lambda r: (r["risk_score"], r["predicted_depth_mbgl"] or 0.0), reverse=True)
        for idx, item in enumerate(all_rankings, start=1):
            item["rank"] = idx
        all_rank_doc = {
            "state_code": "ALL",
            "state": "All India",
            "scenario": scen_key,
            "forecast_season": dominant_forecast_season,
            "summary": national_summary,
            "rankings": all_rankings[:1000],
        }
        (api_dir / "rankings" / f"ALL_{scen_key}.json").write_text(
            json.dumps(all_rank_doc, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        if scen_key == "normal":
            (api_dir / "rankings" / "ALL.json").write_text(
                json.dumps(all_rank_doc, ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8",
            )

        states_summary_rows.sort(key=lambda s: (s["risk_score"], s["critical"]), reverse=True)
        st_sum_doc = {
            "scope": "All India",
            "scenario": scen_key,
            "forecast_season": dominant_forecast_season,
            "summary": national_summary,
            "states": states_summary_rows,
        }
        (api_dir / f"states_summary_{scen_key}.json").write_text(
            json.dumps(st_sum_doc, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        if scen_key == "normal":
            (api_dir / "states_summary.json").write_text(
                json.dumps(st_sum_doc, ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8",
            )

    wl_sorted = wl_df.sort_values(["block_id", "obs_date"])
    wl_by_blk = {k: g for k, g in wl_sorted.groupby("block_id")}
    rain_by_blk = {k: g for k, g in monsoon_df.groupby("block_id")}

    for st_code, st_df in sorted(blocks_by_state.items()):
        st_hist_bundle: dict[str, dict[str, Any]] = {}
        for b in st_df.itertuples(index=False):
            g_wl = wl_by_blk.get(b.block_id)
            wl_items = [
                {
                    "obs_date": str(r.obs_date),
                    "season": r.season,
                    "depth_mbgl": float(r.depth_mbgl),
                    "well_count": int(r.well_count),
                    "is_imputed": bool(r.is_imputed),
                }
                for r in (g_wl.tail(28).itertuples(index=False) if g_wl is not None else [])
            ]
            g_rn = rain_by_blk.get(b.block_id)
            rn_items = [
                {
                    "period": f"{int(r.yr)}-monsoon",
                    "rainfall_mm": round(float(r.rainfall_mm), 1),
                    "normal_mm": round(float(r.normal_mm), 1),
                    "departure_pct": float(r.departure_pct),
                }
                for r in (g_rn.tail(15).itertuples(index=False) if g_rn is not None else [])
            ]
            st_hist_bundle[b.block_id] = {
                "block_id": b.block_id,
                "state_code": st_code,
                "state": b.state,
                "block_name": b.block_name,
                "district": b.district,
                "normal_monsoon_mm": float(normal_monsoon_lookup.get(b.block_id, 750.0)),
                "water_levels": wl_items,
                "rainfall_seasonal": rn_items,
            }
        (api_dir / "history_bundle" / f"{st_code}.json").write_text(
            json.dumps(st_hist_bundle, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

    forecasts_df = pd.DataFrame(parquet_rows)
    f_parquet_path = forecasts_parquet_dir / "forecasts.parquet"
    forecasts_df.to_parquet(f_parquet_path, index=False)

    meta_doc = {
        "scope": "All-India v4 Multi-Modal & Multi-Agency (2005-2026)",
        "aws_region": "ap-southeast-2",
        "model_version": model_version,
        "serving_strategy": metrics.get("active_serving_strategy"),
        "forecast_season": dominant_forecast_season,
        "latest_observation_date": latest_obs_date,
        "earliest_active_observation_date": earliest_active_obs_date,
        "current_feed_blocks_2025_plus": current_feed_blocks_n,
        "historical_archive_blocks_2021_2024": archive_blocks_n,
        "archive_snapshot_note": (
            "Blocks with 2025 monitoring readings forecast 2026 seasons; blocks whose latest published "
            "NWIC agency archive ends in 2021-2024 are explicitly labelled Historical NWIC Archive Snapshot."
        ),
        "states_indexed": int(blocks_df["state_code"].nunique()),
        "blocks_indexed": int(len(blocks_df)),
        "blocks_forecasted": int(len(eligible_df)),
        "holdout_mae_mbgl": metrics["holdout_evaluation"]["xgboost_model"]["mae"],
        "baseline_mae_mbgl": metrics["holdout_evaluation"]["baseline_seasonal_naive"]["mae"],
        "skill_vs_baseline_pct": metrics["holdout_evaluation"]["skill_vs_baseline_pct"],
        "rmse_skill_vs_baseline_pct": metrics["holdout_evaluation"]["rmse_skill_vs_baseline_pct"],
        "p10_p90_coverage_pct": metrics["holdout_evaluation"]["p10_p90_coverage_pct"],
        "mean_interval_width_mbgl": metrics["holdout_evaluation"]["mean_interval_width_mbgl"],
        "ablation_holdout": metrics.get("ablation_holdout", {}),
        "scenario_mean_predicted_depth_mbgl": means,
        "model_refreshed_at": generated_ts,
        "generated_at": generated_ts,
    }
    (api_dir / "meta.json").write_text(json.dumps(meta_doc, indent=2), encoding="utf-8")

    con = duckdb.connect(":memory:")
    con.execute(f"CREATE VIEW forecasts AS SELECT * FROM read_parquet('{f_parquet_path.as_posix()}');")
    top8 = con.execute(
        """
        SELECT block_id, state, district, block_name, current_depth_mbgl, predicted_depth_mbgl, risk_class, risk_score, resilience_grade
        FROM forecasts
        WHERE scenario = 'normal' AND risk_class <> 'Insufficient Data'
        ORDER BY risk_score DESC
        LIMIT 8
        """
    ).fetchdf()
    print("=== ALL-INDIA v4 FORECAST SUMMARY ===")
    print(json.dumps(meta_doc, indent=2))
    print("=== TOP 8 AT-RISK BLOCKS ACROSS INDIA (NORMAL SCENARIO) ===")
    print(top8.to_string(index=False))


if __name__ == "__main__":
    main()
