# WellCast Pan-India v4 Data Sources & Multi-Modal Attribution Registry

> **Core Integrity Policy (Verified Across All 35 States & UTs, 2005–2026):**
> 1. **Zero fabricated data.** All **3,465,391** raw groundwater readings, **43,344** multi-modal NASA satellite climate & soil-wetness grid-months (**1,460,088** block-months), and **5,794** sub-district boundary polygons originate from authentic public government and scientific archives.
> 2. **Explicit gaps.** `1,654` sub-districts lacking `>= 4` valid historical seasonal observations or recent (`>= 2021`) monitoring are transparently marked `"Insufficient Data"` on the map rather than imputed with synthetic numbers.
> 3. **Flagged provenance.** `is_imputed = False` and `rainfall_source_level = "nasa_power_multimodal_gridded"` are carried in Parquet tables and API JSON bundles.

---

## 1. Verified Pan-India v4 Scope Summary

| Field | Verified Value |
|---|---|
| **Geographic Scope** | **All-India (`35` States & Union Territories, `674` Districts, `5,794` Sub-Districts / Blocks)** |
| **Actively Forecasted Blocks** | **`4,140` Sub-Districts / Blocks** (`4,539` blocks with historical groundwater series; `4,140` eligible for live `2021+` forecasting) |
| **Temporal Coverage** | **21+ Years:** Groundwater `2005-05-01` to `2026-05-01` · Multi-Modal Climate & Soil Moisture `2005-01-01` to `2025-12-01` |
| **Supervised ML Transitions** | **`108,486` leak-free 6-month transitions** (`131,427` causal feature rows; `135,404` total block-season water-level rows) |
| **Last Verified Date** | `2026-11-28` |

---

## 2. Verified Dataset Registry

### Dataset 1A: Central Ground Water Board (CGWB) Pan-India Manual Quarterly Network
- **Agency / Portal:** Central Ground Water Board (CGWB), Ministry of Jal Shakti — via National Water Data Portal (`NWIC` CKAN package `956add67-cba9-41a5-9d5c-96d73db44aef`)
- **Coverage:** **63 official state CSV files (`187.9 MB`)** spanning all Indian States & UTs (`1991–2020` and `2021–2025`), extracting May (`pre-monsoon`), November (`post-monsoon`), plus **January (Rabi pumping)** and **August (mid-monsoon recharge)** intra-seasonal readings.
- **Licence:** Government Open Data License – India (GODL) / NWIC Open Data.

### Dataset 1B: 10 State Ground Water Department Manual Monitoring Networks (Up to 2026)
- **Agency / Portal:** Official State Ground Water Departments via NWIC (`nwdp.nwic.gov.in`):
  1. **Maharashtra (`GSDA`):** `1970–2025` (`91.5 MB`)
  2. **Telangana (`SGWD`):** Monthly manual levels `2007–2026`
  3. **Madhya Pradesh (`SGWD`):** Monthly manual levels `1974–2025`
  4. **Karnataka (`SGWD`):** Monthly manual levels `1971–2026` (`3` multi-decade CSVs)
  5. **Rajasthan (`SGWD`):** Quarterly & block manual levels `1991–2025` (`3` CSVs)
  6. **Andhra Pradesh, Haryana, Kerala, Odisha (`SGWD`):** Quarterly manual levels `1991–2025` (`8` CSVs, `293.7 MB` total across `data/raw_local/state_gw_depts/`)
- **Combined Raw Observations Scanned:** **`3,465,391` well readings** -> **`2,452,945`** valid `2005–2026` station readings (**`97.66%` spatial/alias block match rate**) -> **`1,074,183`** de-duplicated seasonal station-readings across **`4,539`** blocks in **`32`** States/UTs.

### Dataset 2: 21-Year Multi-Modal NASA POWER Climate & Satellite Soil Moisture Grid (`2005–2025`)
- **Agency / Portal:** NASA Langley Research Center — `NASA POWER` Agroclimatology & Land Surface Assimilation Archive (`https://power.larc.nasa.gov/api/temporal/monthly/point`)
- **Variables Ingested (`5` monthly + `1` static topographic):**
  - `PRECTOTCORR` — Bias-corrected monthly precipitation (`mm`) + `2005–2024` calendar-month normals
  - `T2M_MAX` — Peak monthly 2-metre air temperature (`°C`) for evapotranspirative heat stress
  - `RH2M` — Relative humidity at 2 metres (`%`)
  - `GWETROOT` — Root-zone soil wetness fraction (`0.0–1.0`)
  - `GWETPROF` — Surface-to-bedrock profile soil moisture saturation (`0.0–1.0`)
  - `elev_m` — Grid surface elevation (`m ASL`) from NASA POWER GeoJSON header
- **Coverage:** **`172` nationwide `1.5°` cells** (`43,344` cell-months, `2005–2025`) mapped to **`1,460,088` block-month rows**.
- **Licence:** Open Scientific Data / Public Domain (credit: NASA POWER Project).

### Dataset 3: All-India State & Sub-District Administrative Boundaries
- **Source:** Census of India / Local Government Directory (LGD) Shapefile/GeoJSON (`INDIA_STATES.geojson` & `INDIAN_SUB_DISTRICTS.geojson`)
- **Web Optimization:** Simplified into `INDIA_states.geojson` (**`212.4 KB`**) plus `35` lazy-loaded per-state block GeoJSON files (`frontend/public/geo/states/<STATE_CODE>_blocks.geojson`, averaging **`134.3 KB`** per state).

### Dataset 4: Crop Water Productivity, Holding Structure & Public Scheme Reference Parameters (Action Mode)
- **Minimum Support Prices (MSP) & Sugarcane FRP:** Cabinet Committee on Economic Affairs (CCEA) / Directorate of Economics & Statistics (`DES`, Ministry of Agriculture & Farmers Welfare) — mandated MSP rates for **Kharif Marketing Season (KMS) 2025–26**, **Rabi Marketing Season (RMS) 2026–27**, and **Sugarcane Fair & Remunerative Price (FRP) 2025–26** (`₹355/quintal` at `10.25%` basic recovery), paired with indicative All-India crop yields from *Agricultural Statistics at a Glance* (gross output value only; excludes input costs).
- **Operational Landholding Distribution:** *All-India Report on Agriculture Census 2015–16* (Ministry of Agriculture & Farmers Welfare) — operational holding shares and class-average holding areas (`68.5%` Marginal `<1 ha`, `17.6%` Small `1–2 ha`, `13.3%` Semi-Medium & Medium `2–10 ha`, `0.6%` Large `>10 ha`).
- **Rural Drinking-Water Priority Norm:** *Jal Jeevan Mission (JJM) Operational Guidelines* (Department of Drinking Water & Sanitation, Ministry of Jal Shakti) — **55 Litres Per Capita Per Day (LPCD)** protected before seasonal irrigation allocation, alongside **10% natural discharge/baseflow reserve** (*CGWB GEC-2015*).
- **Government Scheme Convergence Catalog:** Public guideline summaries for **PMKSY — Per Drop More Crop (PDMC)**, **MGNREGA + PMKSY-Watershed (`Khet Talab` / check-dams)**, **Jal Shakti Abhiyan: Catch the Rain**, **Atal Bhujal Yojana**, **National Food Security & Nutrition Mission (NFSM / Shree Anna)**, and **15th Finance Commission Tied Water Grants**.
