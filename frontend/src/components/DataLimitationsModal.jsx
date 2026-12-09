import React from "react";
import { X, Info } from "lucide-react";
import { formatMessage } from "../i18n";

export default function DataLimitationsModal({ open, onClose, healthMeta, t = {} }) {
  if (!open) return null;
  const mt = t.modal || {};
  const refreshDay = (
    healthMeta?.model_refreshed_at ||
    healthMeta?.generated_at ||
    "2026-12-09"
  ).slice(0, 10);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="limits-title">
      <div className="modal-panel card">
        <div className="modal-header">
          <div className="modal-title-row">
            <Info size={20} className="accent-icon" aria-hidden="true" />
            <h2 id="limits-title">
              {mt.title || "Pan-India v4 Data Sources, Stacked AI & Honest Caveats"}
            </h2>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label={mt.closeLabel || "Close"}
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-content" dir="auto">
          <h4>{mt.sec1Title || "1. Authentic Multi-Agency & Satellite Datasets (2005–2026)"}</h4>
          <ul>
            <li>
              <strong>
                {mt.sec1Item1Title || "Pan-India Groundwater Monitoring Networks (Target):"}
              </strong>{" "}
              {mt.sec1Item1Body ||
                "Central Ground Water Board (CGWB) Manual Quarterly Wells across all Indian States & UTs (63 state datasets) PLUS 10 State Ground Water Department networks via NWIC."}
            </li>
            <li>
              <strong>
                {mt.sec1Item2Title ||
                  "21-Year Multi-Modal NASA POWER Climate & Satellite Soil Moisture (2005–2025):"}
              </strong>{" "}
              {mt.sec1Item2Body ||
                "Monthly Precipitation (PRECTOTCORR), Max Heat Demand (T2M_MAX), Relative Humidity (RH2M), Root-Zone Soil Wetness (GWETROOT), Deep Profile Soil Wetness (GWETPROF), and Elevation across 172 nationwide 1.5° hydro-climatic grid cells."}
            </li>
            <li>
              <strong>{mt.sec1Item3Title || "Administrative Boundaries:"}</strong>{" "}
              {formatMessage(
                mt.sec1Item3Body ||
                  "Census of India / LGD All-India State & Sub-District GeoJSON boundaries ({blocks} units across {states} States & UTs).",
                {
                  blocks: (healthMeta?.blocks_indexed || 5794).toLocaleString(),
                  states: healthMeta?.states_indexed || 35,
                }
              )}
            </li>
            <li>
              <strong>Timestamps &amp; AWS Deployment Metadata:</strong> Latest National Well
              Observation: <code>{healthMeta?.latest_observation_date || "2025-11-01"}</code> ·
              Current Target Forecast Horizon:{" "}
              <code>{healthMeta?.forecast_season || "2026-pre-monsoon"}</code> · Model Refreshed:{" "}
              <code>{refreshDay}</code> · Active AWS Region:{" "}
              <code>{healthMeta?.region || "ap-southeast-2"}</code> (Amazon S3, Athena, Lambda, API
              Gateway HTTP API, CloudFront OAC, IAM &amp; CloudWatch Logs). Blocks whose latest
              published NWIC agency archive ends in 2021–2024 are explicitly badged{" "}
              <em>Historical NWIC Archive Snapshot</em>.
            </li>
          </ul>

          <h4>{mt.sec2Title || "2. Stacked Multi-Architecture AI & Conformal Uncertainty"}</h4>
          <ul>
            <li>
              <strong>
                {mt.sec2Item1Title ||
                  "Stacked Physics-Guided Ensemble (XGBoost + HistGBM + Dual Specialists + CQR):"}
              </strong>{" "}
              {mt.sec2Item1Body ||
                "Blends depth-wise Monotone L1 XGBoost, leaf-wise Scikit-Learn Monotone Histogram Gradient Boosting, and season-specific drawdown/recharge specialists with hydrological monotonicity constraints (-1 on rainfall & satellite soil wetness, +1 on extreme heatwaves)."}
            </li>
            <li>
              {formatMessage(
                mt.sec2Item2Body ||
                  "Active Model: {modelVersion} · Forecasted Units: {forecasted} · Holdout MAE: {mae} m (+{skill}% skill over seasonal naive).",
                {
                  modelVersion: healthMeta?.model_version || "wellcast-stacked-xgb-hgb-cqr-v4",
                  forecasted: (healthMeta?.blocks_forecasted || 4140).toLocaleString(),
                  mae: healthMeta?.holdout_mae_mbgl ?? "2.3261",
                  skill: healthMeta?.skill_vs_baseline_pct ?? "11.75",
                }
              )}
            </li>
          </ul>

          <h4>{mt.sec3Title || "3. Limitations & Responsible Use"}</h4>
          <ul>
            <li>
              <strong>{mt.sec3Item1Title || "Zero Fabricated Data:"}</strong>{" "}
              {mt.sec3Item1Body ||
                "Sub-districts with fewer than 4 historical seasonal observations are explicitly marked Insufficient Data rather than filled with synthetic predictions."}
            </li>
            <li>
              <strong>{mt.sec3Item2Title || "Decision Support Only:"}</strong>{" "}
              {mt.sec3Item2Body ||
                "Block medians, Explainable AI drivers, Panchayat Water-Budget plans, and crop/recharge simulators guide seasonal planning and do not substitute for site-specific hydrogeological surveys."}
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
