"""Build the Aquifer Time-Machine dataset (state x year groundwater depth anomalies, 2005 -> Forecast).

Method (100% deterministic, observed readings only, zero fabricated values):
  * Uses only observed (non-imputed) block-median well readings from
    `raw/water_level/water_level.parquet` (CGWB / India-WRIS + State GW Dept series).
  * Seasonally matched baseline: for each `(block_id, season)` pair, baseline = mean depth over
    2005-2008. Seasonal anomaly for year Y = `depth(Y, season) - baseline(block_id, season)`
    (positive = water table dropped deeper; negative = water table recovered shallower).
  * If a block has both pre- and post-monsoon readings in year Y, its annual anomaly is their mean.
  * State value for year Y = median anomaly across blocks in that state that have BOTH a 2005-2008
    baseline and an observed reading in year Y (strictly paired comparison so network changes
    never bias the trend).
  * Final "Forecast" frame pairs every actively forecasted block in `forecasts.parquet` (all 4
    monsoon scenarios) against its matching target-season 2005-2008 baseline (falling back to the
    block's overall 2005-2008 mean baseline if only one season existed in 2005-2008).

Output: `frontend/src/data/stateTimeline.json` (lazy-loaded when Time-Machine mode is opened).
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

REPO = Path(__file__).resolve().parents[2]
PROCESSED = REPO / "data" / "processed_local"
OUT = REPO / "frontend" / "src" / "data" / "stateTimeline.json"

BASELINE_YEARS = (2005, 2006, 2007, 2008)
MIN_BLOCKS = 3
SCENARIOS = ("normal", "minus10", "minus20", "minus30")


def _agg_states(df: pd.DataFrame) -> dict:
    out = {}
    for sc, g in df.groupby("state_code"):
        valid = g.dropna(subset=["anom"])
        n = int(len(valid))
        if n < MIN_BLOCKS:
            out[sc] = {"n": n}
            continue
        pct_drop = round(float((valid["anom"] > 1.0).mean() * 100.0), 1)
        out[sc] = {
            "a": round(float(valid["anom"].median()), 2),
            "d": round(float(valid["depth"].median()), 2),
            "n": n,
            "p": pct_drop,
        }
    return out


def _agg_national(df: pd.DataFrame) -> dict:
    valid = df.dropna(subset=["anom"])
    n = int(len(valid))
    if n < MIN_BLOCKS:
        return {"n": n}
    return {
        "a": round(float(valid["anom"].median()), 2),
        "d": round(float(valid["depth"].median()), 2),
        "n": n,
        "pctDeclined1m": round(float((valid["anom"] > 1.0).mean() * 100.0), 1),
    }


def main() -> None:
    wl = pd.read_parquet(PROCESSED / "raw" / "water_level" / "water_level.parquet")
    wl = wl[~wl["is_imputed"]].copy()
    wl["state_code"] = wl["block_id"].str[:2]

    # Season-matched 2005-2008 baseline per (block_id, season)
    base_season = (
        wl[wl["year"].isin(BASELINE_YEARS)]
        .groupby(["block_id", "season"], as_index=False)["depth_mbgl"]
        .mean()
        .rename(columns={"depth_mbgl": "base_depth"})
    )
    base_any = (
        wl[wl["year"].isin(BASELINE_YEARS)]
        .groupby("block_id", as_index=False)["depth_mbgl"]
        .mean()
        .rename(columns={"depth_mbgl": "base_any_depth"})
    )

    merged = wl.merge(base_season, on=["block_id", "season"], how="inner")
    merged["anom_s"] = merged["depth_mbgl"] - merged["base_depth"]

    per_block_year = merged.groupby(["block_id", "state_code", "year"], as_index=False).agg(
        anom=("anom_s", "mean"),
        depth=("depth_mbgl", "mean"),
    )

    years = sorted(int(y) for y in per_block_year["year"].unique() if 2005 <= y <= 2025)
    frames = []
    for y in years:
        g = per_block_year[per_block_year["year"] == y]
        frames.append(
            {
                "id": str(y),
                "year": y,
                "label": str(y),
                "kind": "observed",
                "states": _agg_states(g),
                "india": _agg_national(g),
            }
        )

    fc = pd.read_parquet(PROCESSED / "forecasts" / "forecasts.parquet")
    fc = fc[fc["predicted_depth_mbgl"].notna()].copy()
    fc["target_season"] = fc["forecast_season"].apply(
        lambda s: "pre-monsoon" if "pre-monsoon" in str(s) else "post-monsoon"
    )
    fc = fc.merge(
        base_season,
        left_on=["block_id", "target_season"],
        right_on=["block_id", "season"],
        how="left",
    ).merge(base_any, on="block_id", how="left")
    fc["ref_base"] = fc["base_depth"].fillna(fc["base_any_depth"])
    fc = fc[fc["ref_base"].notna()].copy()
    fc["depth"] = fc["predicted_depth_mbgl"]
    fc["anom"] = fc["depth"] - fc["ref_base"]

    forecast_frames = {}
    for scen in SCENARIOS:
        g = fc[fc["scenario"] == scen]
        forecast_frames[scen] = {
            "id": "forecast",
            "year": 2026,
            "label": "2026 Forecast",
            "kind": "forecast",
            "scenario": scen,
            "states": _agg_states(g),
            "india": _agg_national(g),
        }

    names = (
        pd.read_parquet(PROCESSED / "raw" / "block" / "blocks.parquet")[["state_code", "state"]]
        .drop_duplicates("state_code")
        .set_index("state_code")["state"]
        .to_dict()
    )

    doc = {
        "metric": "seasonal_depth_anomaly_vs_2005_2008_m",
        "baseline_years": list(BASELINE_YEARS),
        "min_blocks": MIN_BLOCKS,
        "source": "CGWB / India-WRIS NWIC + State GW Dept observed block-median well series (2005-2025) + WellCast v4 forecast",
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "baseline_blocks": int(base_any.shape[0]),
        "state_names": names,
        "frames": frames,
        "forecast": forecast_frames,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"WROTE {OUT} ({OUT.stat().st_size / 1024:.1f} KB); baseline_blocks={base_any.shape[0]}")
    for f in frames:
        ok = sum(1 for v in f["states"].values() if "a" in v)
        print(f"  {f['year']}: states={ok:2d} india={f['india']}")
    for scen, f in forecast_frames.items():
        ok = sum(1 for v in f["states"].values() if "a" in v)
        print(f"  Forecast[{scen}]: states={ok:2d} india={f['india']}")


if __name__ == "__main__":
    main()
