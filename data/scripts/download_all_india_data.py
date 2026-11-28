"""Download Pan-India Multi-Agency Groundwater & Multi-Modal NASA Satellite Climate/Soil Archive (2005-2026).

Sources:
  1. Central Ground Water Board (CGWB) Manual Quarterly Network across all States/UTs (63 CSVs)
  2. 9 State Ground Water Department Manual Networks via NWIC:
     - Maharashtra GSDA (1970-2025)
     - Telangana SGWD (2007-2026)
     - Madhya Pradesh SGWO (1974-2025)
     - Karnataka GW Dept (up to 2026)
     - Rajasthan GWD Quarterly & Monthly (2011-2025)
     - Andhra Pradesh GW Dept (1991-2025)
     - Kerala GW Dept (1991-2025)
     - Odisha GW Dept (1991-2025)
     - Haryana GW Dept (1991-2025)
  3. NASA POWER Multi-Modal Agroclimatology & Satellite Soil Moisture Grid (172 cells, 2005-2025):
     - `PRECTOTCORR` (Precipitation mm)
     - `T2M_MAX`     (Daily Max Temperature C - heatwave / ET pumping demand)
     - `RH2M`        (Relative Humidity % - atmospheric aridity)
     - `GWETROOT`    (Root-zone satellite soil wetness 0..1)
     - `GWETPROF`    (Deep profile satellite soil wetness 0..1)
     - `elev_m`      (Grid elevation above mean sea level m)
"""

from __future__ import annotations

import calendar
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
from pathlib import Path
import ssl
import time
import urllib.request

import pandas as pd
from shapely.geometry import shape

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
RAW_LOCAL = REPO_ROOT / "data" / "raw_local"
CGWB_ALL_DIR = RAW_LOCAL / "cgwb_all_india"
STATE_GW_DIR = RAW_LOCAL / "state_gw_depts"

STATE_DEPT_PACKAGE_IDS: list[tuple[str, str]] = [
    ("kl_q", "47792b61-553c-480b-bd26-4450329f0e01"),
    ("rj_q", "80a4d746-34b5-419d-abb3-97ea3ee76085"),
    ("rj_m", "ad13ff8c-dd96-41ef-a3eb-0df94929f294"),
    ("hr_q", "d4a41ce6-8bc9-4aa0-8c5f-9fdfa8702345"),
    ("tg_m", "0000396f-0381-4154-923e-86c8e23c5f5f"),
    ("od_q", "3ee3ae9a-2664-4537-9dde-5d9a315296a7"),
    ("mp_m", "7573bf5e-5be5-4558-ae02-b7291fed47bd"),
    ("ap_q", "71e84c44-d36a-4a4e-b0b4-c08d4d6ac67c"),
    ("ka_m", "1cbc78e5-42e2-4140-a584-ec752c994955"),
]


def _ssl_ctx() -> ssl.SSLContext:
    return ssl.create_default_context()


def _download_pkg_csvs(pkg_id: str, prefix: str, out_dir: Path) -> list[tuple[str, int]]:
    out_dir.mkdir(parents=True, exist_ok=True)
    url = f"https://nwdp.nwic.gov.in/api/3/action/package_show?id={pkg_id}"
    req = urllib.request.Request(url, headers={"User-Agent": "WellCast-India/4.0"})
    with urllib.request.urlopen(req, timeout=30, context=_ssl_ctx()) as resp:
        pkg = json.loads(resp.read().decode("utf-8"))

    resources = [
        r for r in pkg["result"]["resources"]
        if (r.get("url") or "").lower().endswith(".csv") and (r.get("size") or 0) > 1000
    ]

    def _fetch(res: dict) -> tuple[str, int]:
        u = res["url"]
        fname = f"{prefix}__{u.split('/')[-1].lower()}" if prefix else u.split("/")[-1].lower()
        dest = out_dir / fname
        expected = int(res.get("size") or 0)
        if dest.exists() and dest.stat().st_size >= max(1000, int(expected * 0.95)):
            return fname, dest.stat().st_size
        for attempt in range(3):
            try:
                r_req = urllib.request.Request(u, headers={"User-Agent": "WellCast-India/4.0"})
                with urllib.request.urlopen(r_req, timeout=120, context=_ssl_ctx()) as r, open(dest, "wb") as f:
                    while chunk := r.read(1024 * 512):
                        f.write(chunk)
                return fname, dest.stat().st_size
            except Exception:
                if attempt == 2:
                    raise
                time.sleep(1.5)
        return fname, 0

    results = []
    with ThreadPoolExecutor(max_workers=6) as pool:
        for fut in as_completed([pool.submit(_fetch, r) for r in resources]):
            results.append(fut.result())
    return results


def download_all_state_gw_networks() -> int:
    # Ensure CGWB 63 files are cached
    _download_pkg_csvs("956add67-cba9-41a5-9d5c-96d73db44aef", "", CGWB_ALL_DIR)

    total_files = 0
    total_bytes = 0
    for prefix, pid in STATE_DEPT_PACKAGE_IDS:
        items = _download_pkg_csvs(pid, prefix, STATE_GW_DIR)
        total_files += len(items)
        total_bytes += sum(sz for _, sz in items)
        print(f"Downloaded State GW network [{prefix}]: {len(items)} file(s)")
    print(f"Total State GW Department files ready: {total_files} ({round(total_bytes / 1e6, 1)} MB)")
    return total_files


def download_multimodal_climate_soil_grid() -> int:
    out_csv = RAW_LOCAL / "nasa_power_india_multimodal_2005_2025.csv"
    if out_csv.exists() and out_csv.stat().st_size > 1_500_000:
        df_ex = pd.read_csv(out_csv)
        print(f"Cached 21-year multi-modal climate/soil grid found: {len(df_ex)} rows")
        return int(df_ex["grid_id"].nunique())

    gj = json.loads((RAW_LOCAL / "india_subdistricts.geojson").read_text(encoding="utf-8"))
    grid_cells: dict[tuple[float, float], str] = {}
    for feat in gj["features"]:
        c = shape(feat["geometry"]).centroid
        glat = round(round(c.y / 1.5) * 1.5, 2)
        glon = round(round(c.x / 1.5) * 1.5, 2)
        grid_cells[(glat, glon)] = f"G_{glat:.2f}_{glon:.2f}"

    pts = sorted(grid_cells.items())
    print(f"Fetching 21-Year Multi-Modal NASA Climate + Soil Moisture (2005-2025) for {len(pts)} cells...")

    def _fetch_cell(item: tuple[tuple[float, float], str]) -> list[dict]:
        (glat, glon), gid = item
        url = (
            "https://power.larc.nasa.gov/api/temporal/monthly/point?"
            "parameters=PRECTOTCORR,T2M_MAX,RH2M,GWETROOT,GWETPROF&community=AG"
            f"&longitude={glon}&latitude={glat}&start=2005&end=2025&format=JSON"
        )
        for attempt in range(4):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "WellCast-Hydrology/4.0"})
                with urllib.request.urlopen(req, timeout=40, context=_ssl_ctx()) as r:
                    data = json.loads(r.read().decode("utf-8"))
                p = data["properties"]["parameter"]
                elev_m = round(float(data.get("geometry", {}).get("coordinates", [0, 0, 0])[2]), 1)
                rain_map = p.get("PRECTOTCORR", {})
                tmax_map = p.get("T2M_MAX", {})
                rh_map = p.get("RH2M", {})
                groot_map = p.get("GWETROOT", {})
                gprof_map = p.get("GWETPROF", {})

                rows = []
                for ym, mm_day in rain_map.items():
                    yr, mo = int(ym[:4]), int(ym[4:6])
                    if mo < 1 or mo > 12 or mm_day < 0:
                        continue
                    days = calendar.monthrange(yr, mo)[1]
                    tmax = float(tmax_map.get(ym, -999))
                    rh = float(rh_map.get(ym, -999))
                    groot = float(groot_map.get(ym, -999))
                    gprof = float(gprof_map.get(ym, -999))
                    rows.append(
                        {
                            "grid_id": gid,
                            "grid_lat": glat,
                            "grid_lon": glon,
                            "elev_m": max(0.0, elev_m),
                            "month": f"{yr:04d}-{mo:02d}-01",
                            "rainfall_mm": round(float(mm_day) * days, 2),
                            "temp_max_c": round(tmax, 2) if tmax > -100 else None,
                            "humidity_pct": round(rh, 2) if rh >= 0 else None,
                            "soil_moisture_root": round(groot, 4) if groot >= 0 else None,
                            "soil_moisture_prof": round(gprof, 4) if gprof >= 0 else None,
                        }
                    )
                return rows
            except Exception:
                if attempt == 3:
                    raise
                time.sleep(1.5 * (attempt + 1))
        return []

    all_rows: list[dict] = []
    with ThreadPoolExecutor(max_workers=10) as pool:
        futs = [pool.submit(_fetch_cell, it) for it in pts]
        for idx, fut in enumerate(as_completed(futs), 1):
            all_rows.extend(fut.result())
            if idx % 35 == 0 or idx == len(pts):
                print(f"Multi-modal climate/soil fetched {idx}/{len(pts)} cells...")

    df = pd.DataFrame(all_rows).sort_values(["grid_id", "month"]).reset_index(drop=True)
    df.to_csv(out_csv, index=False)
    print(f"Saved {len(df)} multi-modal grid-month rows (2005-2025) to {out_csv.name}")
    return int(df["grid_id"].nunique())


if __name__ == "__main__":
    n_st = download_all_state_gw_networks()
    n_cells = download_multimodal_climate_soil_grid()
    print(f"V4_DATA_DOWNLOAD_COMPLETE: state_gw_files={n_st}, multimodal_cells={n_cells}")
