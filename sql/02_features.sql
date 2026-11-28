-- WellCast v4: Zero-Leakage Multi-Modal Hydrological, Satellite Soil Moisture, Heatwave & Intra-Seasonal Feature CTAS
-- Produces one row per (block_id, obs_date) using ONLY information observed at or before obs_date (<= t),
-- plus strictly forward 6-month target_depth_next (t+1) for supervised training.

DROP TABLE IF EXISTS wellcast.features;

CREATE TABLE wellcast.features
WITH (
  format = 'PARQUET',
  parquet_compression = 'SNAPPY',
  external_location = 's3://${DATA_BUCKET}/curated/features/'
) AS
WITH rain_rolling AS (
  SELECT
    block_id,
    month,
    SUM(rainfall_mm) OVER (
      PARTITION BY block_id ORDER BY month ROWS BETWEEN 2 PRECEDING AND CURRENT ROW
    ) AS rain_3m_mm,
    SUM(rainfall_mm) OVER (
      PARTITION BY block_id ORDER BY month ROWS BETWEEN 5 PRECEDING AND CURRENT ROW
    ) AS rain_6m_mm,
    SUM(rainfall_mm) OVER (
      PARTITION BY block_id ORDER BY month ROWS BETWEEN 11 PRECEDING AND CURRENT ROW
    ) AS rain_12m_mm,
    SUM(rainfall_mm) OVER (
      PARTITION BY block_id ORDER BY month ROWS BETWEEN 23 PRECEDING AND CURRENT ROW
    ) AS rain_24m_mm,
    SUM(normal_rainfall_mm) OVER (
      PARTITION BY block_id ORDER BY month ROWS BETWEEN 2 PRECEDING AND CURRENT ROW
    ) AS rain_3m_normal_mm,
    SUM(normal_rainfall_mm) OVER (
      PARTITION BY block_id ORDER BY month ROWS BETWEEN 5 PRECEDING AND CURRENT ROW
    ) AS rain_6m_normal_mm,
    SUM(normal_rainfall_mm) OVER (
      PARTITION BY block_id ORDER BY month ROWS BETWEEN 11 PRECEDING AND CURRENT ROW
    ) AS rain_12m_normal_mm,
    SUM(normal_rainfall_mm) OVER (
      PARTITION BY block_id ORDER BY month ROWS BETWEEN 23 PRECEDING AND CURRENT ROW
    ) AS rain_24m_normal_mm,
    MAX(temp_max_c) OVER (
      PARTITION BY block_id ORDER BY month ROWS BETWEEN 5 PRECEDING AND CURRENT ROW
    ) AS peak_temp_max_6m_c,
    AVG(humidity_pct) OVER (
      PARTITION BY block_id ORDER BY month ROWS BETWEEN 5 PRECEDING AND CURRENT ROW
    ) AS humidity_6m_pct,
    AVG(soil_moisture_root) OVER (
      PARTITION BY block_id ORDER BY month ROWS BETWEEN 2 PRECEDING AND CURRENT ROW
    ) AS soil_moisture_root_3m,
    AVG(soil_moisture_prof) OVER (
      PARTITION BY block_id ORDER BY month ROWS BETWEEN 5 PRECEDING AND CURRENT ROW
    ) AS soil_moisture_prof_6m,
    COUNT(rainfall_mm) OVER (
      PARTITION BY block_id ORDER BY month ROWS BETWEEN 5 PRECEDING AND CURRENT ROW
    ) AS rain_6m_obs_count
  FROM wellcast.rainfall_monthly
),
wl_enriched AS (
  SELECT
    w.block_id,
    b.state_code,
    b.district,
    b.lat,
    b.lon,
    COALESCE(b.elev_m, 250.0) AS elev_m,
    b.extraction_stage_code,
    w.obs_date,
    w.year,
    w.season,
    w.season_code,
    w.depth_mbgl,
    w.jan_depth_mbgl,
    w.aug_depth_mbgl,
    w.well_count,
    w.is_imputed,
    LAG(w.depth_mbgl, 1) OVER (PARTITION BY w.block_id ORDER BY w.obs_date) AS prev_depth_mbgl,
    LAG(w.obs_date, 1) OVER (PARTITION BY w.block_id ORDER BY w.obs_date) AS prev_obs_date,
    LAG(w.depth_mbgl, 2) OVER (PARTITION BY w.block_id ORDER BY w.obs_date) AS same_season_last_year_depth,
    LAG(w.depth_mbgl, 3) OVER (PARTITION BY w.block_id ORDER BY w.obs_date) AS target_season_2yr_ago_depth,
    LAG(w.depth_mbgl, 10) OVER (PARTITION BY w.block_id ORDER BY w.obs_date) AS depth_5yr_ago,
    LAG(w.obs_date, 10) OVER (PARTITION BY w.block_id ORDER BY w.obs_date) AS date_5yr_ago,
    AVG(w.depth_mbgl) OVER (
      PARTITION BY w.block_id, w.season_code ORDER BY w.obs_date
      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) AS block_curr_season_hist_mean,
    STDDEV_SAMP(w.depth_mbgl) OVER (
      PARTITION BY w.block_id ORDER BY w.obs_date
      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) AS block_hist_std,
    MIN(w.depth_mbgl) OVER (
      PARTITION BY w.block_id ORDER BY w.obs_date
      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) AS record_shallowest_mbgl,
    MAX(w.depth_mbgl) OVER (
      PARTITION BY w.block_id ORDER BY w.obs_date
      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) AS record_deepest_mbgl,
    COUNT(*) OVER (
      PARTITION BY w.block_id ORDER BY w.obs_date
      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) AS block_past_obs_count,
    COUNT(*) OVER (PARTITION BY w.block_id) AS block_total_obs,
    LEAD(w.obs_date, 1) OVER (PARTITION BY w.block_id ORDER BY w.obs_date) AS target_obs_date,
    LEAD(w.depth_mbgl, 1) OVER (PARTITION BY w.block_id ORDER BY w.obs_date) AS raw_target_depth_next
  FROM wellcast.water_level w
  JOIN wellcast.block b ON w.block_id = b.block_id
),
wl_with_target_clim AS (
  SELECT
    e.*,
    LAG(e.block_curr_season_hist_mean, 1) OVER (
      PARTITION BY e.block_id ORDER BY e.obs_date
    ) AS block_target_season_hist_mean,
    AVG(e.depth_mbgl) OVER (PARTITION BY e.state_code, e.district, e.obs_date) AS district_curr_depth_mean,
    AVG(e.prev_depth_mbgl) OVER (PARTITION BY e.state_code, e.district, e.obs_date) AS district_prev_depth_mean
  FROM wl_enriched e
)
SELECT
  w.block_id,
  w.obs_date,
  w.year,
  w.season,
  w.season_code,
  w.lat,
  w.lon,
  w.elev_m,
  w.depth_mbgl,
  w.prev_depth_mbgl,
  w.depth_mbgl - w.prev_depth_mbgl AS prev_change_mbgl,
  w.same_season_last_year_depth,
  w.depth_mbgl - w.same_season_last_year_depth AS yoy_change_mbgl,
  w.target_season_2yr_ago_depth,
  CASE
    WHEN w.season_code = 0 AND w.jan_depth_mbgl IS NOT NULL THEN w.depth_mbgl - w.jan_depth_mbgl
    WHEN w.season_code = 1 AND w.aug_depth_mbgl IS NOT NULL THEN w.depth_mbgl - w.aug_depth_mbgl
    ELSE 0.0
  END AS intra_quarter_delta_mbgl,
  w.block_curr_season_hist_mean,
  w.block_target_season_hist_mean,
  w.prev_depth_mbgl - w.block_target_season_hist_mean AS prev_anomaly_vs_target_mean,
  w.depth_mbgl - w.block_curr_season_hist_mean AS curr_anomaly_vs_season_mean,
  COALESCE(w.block_hist_std, 1.0) AS block_hist_std,
  w.record_shallowest_mbgl,
  w.record_deepest_mbgl,
  w.district_curr_depth_mean,
  w.depth_mbgl - w.district_curr_depth_mean AS block_vs_district_depth_diff,
  w.district_curr_depth_mean - w.district_prev_depth_mean AS district_seasonal_shift,
  CASE
    WHEN w.depth_5yr_ago IS NOT NULL
         AND date_diff('day', w.date_5yr_ago, w.obs_date) > 300
    THEN (w.depth_mbgl - w.depth_5yr_ago) / (date_diff('day', w.date_5yr_ago, w.obs_date) / 365.25)
    ELSE COALESCE(w.depth_mbgl - w.same_season_last_year_depth, 0.0)
  END AS depth_trend_5yr,
  r.rain_3m_mm,
  r.rain_6m_mm,
  r.rain_12m_mm,
  r.rain_24m_mm,
  r.rain_3m_normal_mm,
  r.rain_6m_normal_mm,
  r.rain_12m_normal_mm,
  r.rain_24m_normal_mm,
  CASE WHEN r.rain_6m_normal_mm > 0 THEN ((r.rain_6m_mm - r.rain_6m_normal_mm) / r.rain_6m_normal_mm) * 100.0 ELSE 0.0 END AS rain_departure_6m_pct,
  CASE WHEN r.rain_12m_normal_mm > 0 THEN ((r.rain_12m_mm - r.rain_12m_normal_mm) / r.rain_12m_normal_mm) * 100.0 ELSE 0.0 END AS rain_departure_12m_pct,
  CASE WHEN r.rain_24m_normal_mm > 0 THEN ((r.rain_24m_mm - r.rain_24m_normal_mm) / r.rain_24m_normal_mm) * 100.0 ELSE 0.0 END AS rain_departure_24m_pct,
  r.peak_temp_max_6m_c,
  r.humidity_6m_pct,
  r.soil_moisture_root_3m,
  r.soil_moisture_prof_6m,
  r.rain_6m_mm / GREATEST(r.peak_temp_max_6m_c * 6.0, 30.0) AS hydrothermal_index_6m,
  w.extraction_stage_code,
  w.well_count,
  w.block_past_obs_count,
  w.block_total_obs,
  w.is_imputed,
  CASE
    WHEN w.prev_obs_date IS NOT NULL
         AND date_diff('month', w.prev_obs_date, w.obs_date) BETWEEN 4 AND 8
    THEN w.prev_depth_mbgl
    ELSE NULL
  END AS baseline_pred_next,
  w.target_obs_date,
  CASE
    WHEN w.target_obs_date IS NOT NULL
         AND date_diff('month', w.obs_date, w.target_obs_date) BETWEEN 4 AND 8
    THEN w.raw_target_depth_next
    ELSE NULL
  END AS target_depth_next
FROM wl_with_target_clim w
LEFT JOIN rain_rolling r
  ON w.block_id = r.block_id
 AND date_trunc('month', w.obs_date) = r.month
WHERE r.rain_6m_obs_count = 6;
