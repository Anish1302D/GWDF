"""Pan-India v4 Multi-Agency & Multi-Modal Lakehouse Builder (2005-2026, 21+ Years).

Ingests authentic public datasets cached in `data/raw_local/`:
  1. All-India Sub-District & State Boundaries (`5,795` canonical blocks across `35` States/UTs)
  2. Central Ground Water Board (CGWB) Manual Quarterly Network (`63` state CSVs, 2005-2025,
     capturing Pre-Monsoon, Post-Monsoon, PLUS January Rabi & August Mid-Monsoon intra-seasonal signals!)
  3. 10 State Ground Water Department Manual Networks (`MH`, `TG`, `MP`, `KA`, `RJ`, `AP`, `KL`, `OD`, `HR`, up to 2026!)
  4. NASA POWER 21-Year Multi-Modal Climate & Satellite Soil Moisture Grid (`2005-2025`, `172` cells:
     Precipitation, Max Temperature, Relative Humidity, Root-Zone Soil Wetness, Deep Profile Soil Wetness, Elevation)
"""

from __future__ import annotations

import difflib
import json
import re
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from shapely.geometry import Point, mapping, shape
from shapely.strtree import STRtree

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
RAW_LOCAL = REPO_ROOT / "data" / "raw_local"
PROCESSED_LOCAL = REPO_ROOT / "data" / "processed_local"
SAMPLE_DIR = REPO_ROOT / "data" / "sample"
FRONTEND_GEO_DIR = REPO_ROOT / "frontend" / "public" / "geo"
ALIASES_PATH = Path(__file__).resolve().parent / "name_aliases.json"


def _load_aliases() -> dict[str, dict[str, str]]:
    return json.loads(ALIASES_PATH.read_text(encoding="utf-8"))


def normalize_text(val: Any) -> str:
    if val is None or (isinstance(val, float) and np.isnan(val)):
        return ""
    s = str(val).strip().upper()
    if s in ("-", "--", "NA", "N/A", "NONE", "NULL", "NAN"):
        return ""
    s = s.replace("&", " AND ")
    s = re.sub(r"\([^)]*\)", " ", s)
    s = re.sub(r"[^A-Z0-9 ]+", " ", s)
    s = re.sub(
        r"\b(TALUKA|TEHSIL|TAHSIL|BLOCK|MANDAL|SUBDISTRICT|SUB DISTRICT|CIRCLE|C D BLOCK|URBAN|RURAL)\b",
        " ",
        s,
    )
    return re.sub(r"\s+", " ", s).strip()


def normalize_state(val: Any, aliases: dict[str, dict[str, str]]) -> str:
    raw = str(val or "").strip().upper()
    if raw in aliases["states"]:
        return aliases["states"][raw]
    norm = normalize_text(val)
    return aliases["states"].get(norm, norm)


def normalize_district(val: Any, state_code: str, aliases: dict[str, dict[str, str]]) -> str:
    norm = normalize_text(val)
    if state_code != "MH" and norm in (
        "AURANGABAD",
        "HAMIRPUR",
        "PRATAPGARH",
        "BILASPUR",
        "BALRAMPUR",
        "RAIGARH",
    ):
        return norm
    return aliases["districts"].get(norm, norm)


def normalize_block(val: Any, aliases: dict[str, dict[str, str]]) -> str:
    norm = normalize_text(val)
    return aliases["blocks"].get(norm, norm)


def _round_coords(coords: Any, decimals: int = 4) -> Any:
    if isinstance(coords, (list, tuple)):
        if coords and isinstance(coords[0], (int, float)):
            return [round(float(coords[0]), decimals), round(float(coords[1]), decimals)]
        return [_round_coords(c, decimals) for c in coords]
    return coords


def _assign_district_codes(districts_sorted: list[str]) -> dict[str, str]:
    used: set[str] = set()
    mapping_out: dict[str, str] = {}
    for d in districts_sorted:
        letters = re.sub(r"[^A-Z0-9]", "", d)
        cands = [
            letters[:3].ljust(3, "X"),
            (letters[:2] + letters[-1:]).ljust(3, "X"),
            (letters[:1] + letters[2:4]).ljust(3, "X"),
        ]
        for idx in range(1, 100):
            cands.append(f"{letters[:2].ljust(2, 'X')}{idx % 10}")
            cands.append(f"{letters[:1].ljust(1, 'X')}{idx:02d}")
        chosen = next(c for c in cands if len(c) == 3 and c not in used)
        used.add(chosen)
        mapping_out[d] = chosen
    return mapping_out


def build_all_india_blocks_and_geojsons(
    aliases: dict[str, dict[str, str]]
) -> tuple[pd.DataFrame, list[Any], dict[str, int]]:
    sub_gj = json.loads((RAW_LOCAL / "india_subdistricts.geojson").read_text(encoding="utf-8"))

    grouped: dict[tuple[str, str, str], dict[str, Any]] = {}
    for feat in sub_gj["features"]:
        props = feat["properties"]
        st_norm = normalize_state(props.get("stname", ""), aliases)
        st_code = aliases["state_codes"].get(st_norm)
        if not st_code:
            continue
        dt_norm = normalize_district(props.get("dtname", ""), st_code, aliases)
        blk_norm = normalize_block(props.get("sdtname", ""), aliases) or dt_norm
        geom = shape(feat["geometry"])
        if not geom.is_valid:
            geom = geom.buffer(0)

        key = (st_code, dt_norm, blk_norm)
        if key not in grouped:
            c = geom.centroid
            grouped[key] = {
                "state_code": st_code,
                "state_display": st_norm.title(),
                "district_norm": dt_norm,
                "district_display": dt_norm.title(),
                "block_norm": blk_norm,
                "block_display": (props.get("sdtname") or dt_norm).strip().title(),
                "lat": round(float(c.y), 4),
                "lon": round(float(c.x), 4),
                "geom": geom,
            }
        else:
            merged = grouped[key]["geom"].union(geom)
            c = merged.centroid
            grouped[key]["geom"] = merged
            grouped[key]["lat"] = round(float(c.y), 4)
            grouped[key]["lon"] = round(float(c.x), 4)

    states_districts: dict[str, set[str]] = {}
    for st_code, dt_norm, _ in grouped:
        states_districts.setdefault(st_code, set()).add(dt_norm)

    state_dist_codes: dict[tuple[str, str], str] = {}
    for st_code, dset in states_districts.items():
        dc_map = _assign_district_codes(sorted(dset))
        for d_n, code3 in dc_map.items():
            state_dist_codes[(st_code, d_n)] = code3

    sorted_keys = sorted(grouped.keys())
    seq_tracker: dict[tuple[str, str], int] = {}
    block_rows: list[dict[str, Any]] = []
    polys: list[Any] = []
    state_features: dict[str, list[dict[str, Any]]] = {}

    for st_code, dt_norm, blk_norm in sorted_keys:
        rec = grouped[(st_code, dt_norm, blk_norm)]
        d_code = state_dist_codes[(st_code, dt_norm)]
        seq_tracker[(st_code, d_code)] = seq_tracker.get((st_code, d_code), 0) + 1
        seq = seq_tracker[(st_code, d_code)]
        block_id = f"{st_code}-{d_code}-{seq:03d}"

        block_rows.append(
            {
                "block_id": block_id,
                "state_code": st_code,
                "state": rec["state_display"],
                "district": rec["district_display"],
                "block_name": rec["block_display"],
                "district_norm": dt_norm,
                "block_norm": blk_norm,
                "extraction_stage": "Unknown",
                "extraction_stage_code": -1,
                "lat": rec["lat"],
                "lon": rec["lon"],
                "granularity": "block",
            }
        )
        polys.append(rec["geom"])

        simp = rec["geom"].simplify(0.0065, preserve_topology=True)
        g_json = mapping(simp)
        g_json["coordinates"] = _round_coords(g_json["coordinates"], 4)
        state_features.setdefault(st_code, []).append(
            {
                "type": "Feature",
                "properties": {
                    "block_id": block_id,
                    "state_code": st_code,
                    "state": rec["state_display"],
                    "district": rec["district_display"],
                    "block_name": rec["block_display"],
                },
                "geometry": g_json,
            }
        )

    states_geo_dir = FRONTEND_GEO_DIR / "states"
    states_geo_dir.mkdir(parents=True, exist_ok=True)
    state_file_sizes_kb: dict[str, int] = {}
    for st_code, feats in state_features.items():
        fc_txt = json.dumps({"type": "FeatureCollection", "features": feats}, separators=(",", ":"))
        (states_geo_dir / f"{st_code}_blocks.geojson").write_text(fc_txt, encoding="utf-8")
        state_file_sizes_kb[st_code] = int(round(len(fc_txt.encode("utf-8")) / 1024.0))
        if st_code == "MH":
            (FRONTEND_GEO_DIR / "MH_blocks.geojson").write_text(fc_txt, encoding="utf-8")

    st_gj_raw = json.loads((RAW_LOCAL / "india_states.geojson").read_text(encoding="utf-8"))
    st_merged: dict[str, Any] = {}
    st_names: dict[str, str] = {}
    for feat in st_gj_raw["features"]:
        props = feat["properties"]
        s_raw = props.get("STNAME") or props.get("STNAME_SH") or ""
        s_norm = normalize_state(s_raw, aliases)
        s_code = aliases["state_codes"].get(s_norm)
        if not s_code:
            continue
        geom = shape(feat["geometry"])
        if not geom.is_valid:
            geom = geom.buffer(0)
        st_merged[s_code] = geom if s_code not in st_merged else st_merged[s_code].union(geom)
        st_names[s_code] = s_norm.title()

    india_st_feats = []
    for s_code in sorted(st_merged.keys()):
        simp_s = st_merged[s_code].simplify(0.015, preserve_topology=True)
        gs_json = mapping(simp_s)
        gs_json["coordinates"] = _round_coords(gs_json["coordinates"], 3)
        c = st_merged[s_code].centroid
        india_st_feats.append(
            {
                "type": "Feature",
                "properties": {
                    "state_code": s_code,
                    "state": st_names[s_code],
                    "lat": round(float(c.y), 3),
                    "lon": round(float(c.x), 3),
                },
                "geometry": gs_json,
            }
        )
    (FRONTEND_GEO_DIR / "INDIA_states.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": india_st_feats}, separators=(",", ":")),
        encoding="utf-8",
    )

    return pd.DataFrame(block_rows), polys, state_file_sizes_kb


def _parse_generic_well_csv(p: Path, tag_prefix: str) -> pd.DataFrame | None:
    """Parse heterogeneous CGWB & State Ground Water Department CSV layouts into standard columns."""
    if not p.exists() or p.stat().st_size < 500:
        return None
    try:
        df = pd.read_csv(p, low_memory=False)
    except Exception:
        return None

    cols = {re.sub(r"\s+", " ", c).strip().lower(): c for c in df.columns}

    # Case 1: NWIC Standard CGWB / State Quarterly CSV
    if "groundwater level quarterly manual (meter)" in cols:
        wl_col = cols["groundwater level quarterly manual (meter)"]
        st_col = cols.get("state")
        dt_col = cols.get("district")
        teh_col = cols.get("tehsil")
        blk_col = cols.get("block")
        id_col = cols.get("station")
        tm_col = cols.get("data acquisition time")
        lat_col = cols.get("latitude")
        lon_col = cols.get("longitude")
        teh_s = df[teh_col].astype(str).str.strip() if teh_col else pd.Series([""] * len(df))
        blk_s = df[blk_col].astype(str).str.strip() if blk_col else teh_s
        return pd.DataFrame(
            {
                "well_id": f"{tag_prefix}_" + df[id_col].astype(str).str.strip() + "_" + df[st_col].astype(str).str[:4],
                "state_raw": df[st_col],
                "district_raw": df[dt_col],
                "block_raw": np.where(teh_s.isin(["-", "", "nan", "None"]), blk_s, teh_s),
                "lat": pd.to_numeric(df[lat_col], errors="coerce") if lat_col else np.nan,
                "lon": pd.to_numeric(df[lon_col], errors="coerce") if lon_col else np.nan,
                "obs_dt": pd.to_datetime(df[tm_col], dayfirst=True, errors="coerce"),
                "depth_mbgl": pd.to_numeric(df[wl_col], errors="coerce"),
            }
        )

    # Case 2: Flexible State GW Dept Monthly/Quarterly layouts (Telangana, MP, Rajasthan, Karnataka, MH GSDA)
    wl_cand = next((cols[k] for k in cols if "water level" in k or "ground water" in k), None)
    dt_cand = next((cols[k] for k in cols if "date" in k), None)
    st_cand = next((cols[k] for k in cols if k.startswith("state") and "code" not in k), None)
    dist_cand = next((cols[k] for k in cols if k.startswith("district") and "code" not in k), None)
    blk_cand = next(
        (cols[k] for k in cols if ("block" in k or "tahsil" in k or "taluk" in k or "mandal" in k) and "code" not in k),
        None,
    )
    vil_cand = next((cols[k] for k in cols if "village" in k and "code" not in k), None)
    id_cand = next((cols[k] for k in cols if "well id" in k or "well no" in k or "station" in k), None)
    lat_cand = next((cols[k] for k in cols if "latitude" in k), None)
    lon_cand = next((cols[k] for k in cols if "longitude" in k), None)

    if not (wl_cand and dt_cand and st_cand and dist_cand):
        return None

    if id_cand:
        wid = f"{tag_prefix}_" + df[id_cand].astype(str).str.strip()
    else:
        wid = (
            f"{tag_prefix}_"
            + df[dist_cand].astype(str).str.strip()
            + "_"
            + (df[blk_cand].astype(str).str.strip() if blk_cand else "")
            + "_"
            + (df[vil_cand].astype(str).str.strip() if vil_cand else "")
            + "_"
            + (df[lat_cand].astype(str).str.strip() if lat_cand else "")
        )
    return pd.DataFrame(
        {
            "well_id": wid,
            "state_raw": df[st_cand],
            "district_raw": df[dist_cand],
            "block_raw": df[blk_cand] if blk_cand else "",
            "lat": pd.to_numeric(df[lat_cand], errors="coerce") if lat_cand else np.nan,
            "lon": pd.to_numeric(df[lon_cand], errors="coerce") if lon_cand else np.nan,
            "obs_dt": pd.to_datetime(df[dt_cand], dayfirst=True, errors="coerce"),
            "depth_mbgl": pd.to_numeric(df[wl_cand], errors="coerce"),
        }
    )


def build_all_india_water_levels(
    blocks_df: pd.DataFrame,
    polys: list[Any],
    aliases: dict[str, dict[str, str]],
    min_year: int = 2005,
) -> tuple[pd.DataFrame, dict[str, Any]]:
    exact_map: dict[tuple[str, str, str], str] = {
        (r.state_code, r.district_norm, r.block_norm): r.block_id for r in blocks_df.itertuples()
    }
    dist_to_blocks: dict[tuple[str, str], list[str]] = {}
    for r in blocks_df.itertuples():
        dist_to_blocks.setdefault((r.state_code, r.district_norm), []).append(r.block_norm)

    tree = STRtree(polys)
    idx_to_block_id = blocks_df["block_id"].tolist()

    frames: list[pd.DataFrame] = []
    for p in sorted((RAW_LOCAL / "cgwb_all_india").glob("*.csv")):
        parsed = _parse_generic_well_csv(p, "CGWB")
        if parsed is not None:
            frames.append(parsed)

    state_gw_dir = RAW_LOCAL / "state_gw_depts"
    if state_gw_dir.exists():
        for p in sorted(state_gw_dir.glob("*.csv")):
            tag = p.name.split("__")[0].upper()
            parsed = _parse_generic_well_csv(p, f"SGWD_{tag}")
            if parsed is not None:
                frames.append(parsed)

    gsda_p = RAW_LOCAL / "gsda_mh_1970_2025.csv"
    if gsda_p.exists():
        parsed_gsda = _parse_generic_well_csv(gsda_p, "GSDA_MH")
        if parsed_gsda is not None:
            frames.append(parsed_gsda)

    combined = pd.concat(frames, ignore_index=True)
    total_scanned = int(len(combined))

    combined = combined.dropna(subset=["obs_dt", "depth_mbgl"]).copy()
    combined["year"] = combined["obs_dt"].dt.year
    combined["month"] = combined["obs_dt"].dt.month
    combined = combined[
        (combined["year"] >= min_year)
        & (combined["year"] <= 2026)
        & (combined["depth_mbgl"] > 0.0)
        & (combined["depth_mbgl"] <= 250.0)
    ].copy()

    # Resolve unique stations -> block_id once
    stations = combined[["well_id", "state_raw", "district_raw", "block_raw", "lat", "lon"]].drop_duplicates(
        subset=["well_id"]
    )
    station_to_block: dict[str, str | None] = {}
    for row in stations.itertuples(index=False):
        st_norm = normalize_state(row.state_raw, aliases)
        st_code = aliases["state_codes"].get(st_norm, "")
        dt_norm = normalize_district(row.district_raw, st_code, aliases)
        blk_norm = normalize_block(row.block_raw, aliases)

        bid = exact_map.get((st_code, dt_norm, blk_norm))
        if bid is None and (st_code, dt_norm) in dist_to_blocks and blk_norm:
            m = difflib.get_close_matches(blk_norm, dist_to_blocks[(st_code, dt_norm)], n=1, cutoff=0.82)
            if m:
                bid = exact_map[(st_code, dt_norm, m[0])]

        if bid is None and pd.notna(row.lat) and pd.notna(row.lon):
            la, lo = float(row.lat), float(row.lon)
            if 6.0 <= la <= 37.5 and 68.0 <= lo <= 98.0:
                pt = Point(lo, la)
                for idx in tree.query(pt):
                    if polys[int(idx)].contains(pt):
                        bid = idx_to_block_id[int(idx)]
                        break
        station_to_block[row.well_id] = bid

    combined["block_id"] = combined["well_id"].map(station_to_block)
    matched_rows = int(combined["block_id"].notna().sum())
    match_pct = round(100.0 * matched_rows / max(len(combined), 1), 2)
    combined = combined.dropna(subset=["block_id"]).copy()

    # Extract Intra-Seasonal January (months 1-2) and August (months 7-9) medians per (block_id, year)
    jan_sub = combined[combined["month"].isin([1, 2])].groupby(["block_id", "year"], as_index=False)["depth_mbgl"].median().rename(columns={"depth_mbgl": "jan_depth_mbgl"})
    aug_sub = combined[combined["month"].isin([7, 8, 9])].groupby(["block_id", "year"], as_index=False)["depth_mbgl"].median().rename(columns={"depth_mbgl": "aug_depth_mbgl"})

    # Main semi-annual target series: Pre-Monsoon (Mar-Jun -> May 1) & Post-Monsoon (Oct-Dec -> Nov 1)
    seasonal = combined[combined["month"].isin([3, 4, 5, 6, 10, 11, 12])].copy()
    seasonal["season"] = np.where(seasonal["month"].isin([3, 4, 5, 6]), "pre-monsoon", "post-monsoon")
    seasonal["season_code"] = np.where(seasonal["season"] == "pre-monsoon", 0, 1)
    seasonal["month_priority"] = np.where(
        seasonal["season_code"] == 0, (5 - seasonal["month"]).abs(), (11 - seasonal["month"]).abs()
    )
    seasonal = seasonal.sort_values(["well_id", "year", "season_code", "month_priority"])
    seasonal = seasonal.drop_duplicates(subset=["well_id", "year", "season_code"], keep="first").copy()

    seasonal["obs_date"] = np.where(
        seasonal["season_code"] == 0,
        seasonal["year"].astype(str) + "-05-01",
        seasonal["year"].astype(str) + "-11-01",
    )

    wl_agg = (
        seasonal.groupby(["block_id", "obs_date", "year", "season", "season_code"], as_index=False)
        .agg(depth_mbgl=("depth_mbgl", "median"), well_count=("well_id", "nunique"))
        .sort_values(["block_id", "obs_date"])
        .reset_index(drop=True)
    )
    wl_agg = wl_agg.merge(jan_sub, on=["block_id", "year"], how="left")
    wl_agg = wl_agg.merge(aug_sub, on=["block_id", "year"], how="left")

    wl_agg["depth_mbgl"] = wl_agg["depth_mbgl"].round(2)
    wl_agg["jan_depth_mbgl"] = wl_agg["jan_depth_mbgl"].round(2)
    wl_agg["aug_depth_mbgl"] = wl_agg["aug_depth_mbgl"].round(2)
    wl_agg["obs_date"] = pd.to_datetime(wl_agg["obs_date"]).dt.date
    wl_agg["year"] = wl_agg["year"].astype("int32")
    wl_agg["season_code"] = wl_agg["season_code"].astype("int32")
    wl_agg["well_count"] = wl_agg["well_count"].astype("int32")
    wl_agg["is_imputed"] = False

    stats = {
        "total_raw_well_readings_scanned": total_scanned,
        "valid_matched_readings_2005_plus": int(len(combined)),
        "seasonal_well_readings_2005_plus": int(len(seasonal)),
        "block_match_rate_pct": match_pct,
        "unique_blocks_with_water_levels": int(wl_agg["block_id"].nunique()),
        "states_with_water_levels": int(wl_agg["block_id"].str.slice(0, 2).nunique()),
        "block_season_rows": int(len(wl_agg)),
        "min_obs_date": str(wl_agg["obs_date"].min()),
        "max_obs_date": str(wl_agg["obs_date"].max()),
    }
    return wl_agg, stats


def build_multimodal_climate(blocks_df: pd.DataFrame) -> tuple[pd.DataFrame, pd.Series, dict[str, Any]]:
    mm_csv = RAW_LOCAL / "nasa_power_india_multimodal_2005_2025.csv"
    if not mm_csv.exists():
        mm_csv = RAW_LOCAL / "nasa_power_india_grid_monthly_2012_2025.csv"

    gdf = pd.read_csv(mm_csv)
    for col, default in [
        ("elev_m", 250.0),
        ("temp_max_c", 32.0),
        ("humidity_pct", 60.0),
        ("soil_moisture_root", 0.45),
        ("soil_moisture_prof", 0.45),
    ]:
        if col not in gdf.columns:
            gdf[col] = default
        else:
            gdf[col] = pd.to_numeric(gdf[col], errors="coerce").fillna(default)

    gdf["month_dt"] = pd.to_datetime(gdf["month"])
    gdf["cal_month"] = gdf["month_dt"].dt.month
    gdf["year"] = gdf["month_dt"].dt.year

    clim = (
        gdf[(gdf["year"] >= 2005) & (gdf["year"] <= 2024)]
        .groupby(["grid_id", "cal_month"], as_index=False)["rainfall_mm"]
        .mean()
        .rename(columns={"rainfall_mm": "normal_rainfall_mm"})
    )
    clim["normal_rainfall_mm"] = clim["normal_rainfall_mm"].round(2)
    gdf = gdf.merge(clim, on=["grid_id", "cal_month"], how="left")
    gdf["departure_from_normal_pct"] = np.where(
        gdf["normal_rainfall_mm"] > 1.0,
        ((gdf["rainfall_mm"] - gdf["normal_rainfall_mm"]) / gdf["normal_rainfall_mm"]) * 100.0,
        0.0,
    ).round(2)

    cells = gdf[["grid_id", "grid_lat", "grid_lon", "elev_m"]].drop_duplicates(subset=["grid_id"]).reset_index(drop=True)
    cell_lats = cells["grid_lat"].to_numpy()
    cell_lons = cells["grid_lon"].to_numpy()
    cell_ids = cells["grid_id"].tolist()
    cell_elevs = cells["elev_m"].tolist()

    blk_grid_ids: list[str] = []
    blk_elevs: list[float] = []
    for r in blocks_df.itertuples(index=False):
        d2 = (cell_lats - float(r.lat)) ** 2 + (cell_lons - float(r.lon)) ** 2
        idx = int(np.argmin(d2))
        blk_grid_ids.append(cell_ids[idx])
        blk_elevs.append(float(cell_elevs[idx]))

    blk_map = pd.DataFrame({"block_id": blocks_df["block_id"], "grid_id": blk_grid_ids})
    expanded = blk_map.merge(
        gdf[
            [
                "grid_id",
                "month_dt",
                "rainfall_mm",
                "normal_rainfall_mm",
                "departure_from_normal_pct",
                "temp_max_c",
                "humidity_pct",
                "soil_moisture_root",
                "soil_moisture_prof",
            ]
        ],
        on="grid_id",
        how="inner",
    )
    expanded["month"] = expanded["month_dt"].dt.date
    expanded["rainfall_source_level"] = "nasa_power_multimodal_gridded"
    expanded["is_imputed"] = False

    out_cols = [
        "block_id",
        "month",
        "rainfall_mm",
        "normal_rainfall_mm",
        "departure_from_normal_pct",
        "temp_max_c",
        "humidity_pct",
        "soil_moisture_root",
        "soil_moisture_prof",
        "rainfall_source_level",
        "is_imputed",
    ]
    expanded = expanded[out_cols].sort_values(["block_id", "month"]).reset_index(drop=True)

    stats = {
        "grid_cells_covered": int(len(cells)),
        "blocks_mapped": int(expanded["block_id"].nunique()),
        "block_month_rows": int(len(expanded)),
        "min_month": str(expanded["month"].min()),
        "max_month": str(expanded["month"].max()),
    }
    return expanded, pd.Series(blk_elevs, index=blocks_df.index), stats


def main() -> None:
    aliases = _load_aliases()
    blocks_df, polys, st_geo_kb = build_all_india_blocks_and_geojsons(aliases)
    wl_df, wl_stats = build_all_india_water_levels(blocks_df, polys, aliases, min_year=2005)
    rain_df, blk_elevs, rain_stats = build_multimodal_climate(blocks_df)

    blocks_df["elev_m"] = blk_elevs.round(1)
    block_cols = [
        "block_id",
        "state_code",
        "state",
        "district",
        "block_name",
        "extraction_stage",
        "extraction_stage_code",
        "lat",
        "lon",
        "elev_m",
        "granularity",
    ]
    blocks_clean = blocks_df[block_cols].copy()
    blocks_clean["extraction_stage_code"] = blocks_clean["extraction_stage_code"].astype("int32")

    assert blocks_clean["block_id"].is_unique
    assert not wl_df.duplicated(subset=["block_id", "obs_date"]).any()
    assert not rain_df.duplicated(subset=["block_id", "month"]).any()

    for sub in ("block", "water_level", "rainfall_monthly"):
        (PROCESSED_LOCAL / "raw" / sub).mkdir(parents=True, exist_ok=True)

    blocks_clean.to_parquet(PROCESSED_LOCAL / "raw" / "block" / "blocks.parquet", index=False)
    wl_df.to_parquet(PROCESSED_LOCAL / "raw" / "water_level" / "water_level.parquet", index=False)
    rain_df.to_parquet(PROCESSED_LOCAL / "raw" / "rainfall_monthly" / "rainfall_monthly.parquet", index=False)

    SAMPLE_DIR.mkdir(parents=True, exist_ok=True)
    blocks_clean.head(50).to_csv(SAMPLE_DIR / "blocks_sample.csv", index=False)
    wl_df.head(50).to_csv(SAMPLE_DIR / "water_level_sample.csv", index=False)
    rain_df.head(50).to_csv(SAMPLE_DIR / "rainfall_monthly_sample.csv", index=False)

    report = {
        "scope": "All-India v4 Multi-Agency & Multi-Modal (2005-2026)",
        "total_states_and_uts": int(blocks_clean["state_code"].nunique()),
        "total_districts": int(blocks_clean[["state_code", "district"]].drop_duplicates().shape[0]),
        "total_canonical_blocks": int(len(blocks_clean)),
        "india_states_geojson_kb": round((FRONTEND_GEO_DIR / "INDIA_states.geojson").stat().st_size / 1024.0, 1),
        "per_state_geojson_avg_kb": round(float(np.mean(list(st_geo_kb.values()))), 1),
        "water_level": wl_stats,
        "climate_and_soil": rain_stats,
    }
    (PROCESSED_LOCAL / "cleaning_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
