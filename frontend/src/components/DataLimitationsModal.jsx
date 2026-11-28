import React from "react";
import { X, Info } from "lucide-react";

export default function DataLimitationsModal({ open, onClose, healthMeta }) {
  if (!open) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="limits-title">
      <div className="modal-panel card">
        <div className="modal-header">
          <div className="modal-title-row">
            <Info size={20} className="accent-icon" aria-hidden="true" />
            <h2 id="limits-title">Pan-India v4 Data Sources, Stacked AI &amp; Honest Caveats</h2>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-content">
          <h4>1. Authentic Multi-Agency &amp; Satellite Datasets (2005–2026)</h4>
          <ul>
            <li>
              <strong>Pan-India Groundwater Monitoring Networks (Target):</strong> Central Ground Water Board (CGWB)
              Manual Quarterly Wells across all Indian States &amp; UTs (63 state datasets) PLUS 10 State Ground Water
              Department networks (Maharashtra GSDA, Telangana, Madhya Pradesh, Karnataka, Rajasthan, Andhra Pradesh,
              Kerala, Odisha, Haryana — up to 2026) via the Government of India National Water Data Portal (NWIC),
              including January Rabi &amp; August mid-monsoon intra-seasonal signals.
            </li>
            <li>
              <strong>21-Year Multi-Modal NASA POWER Climate &amp; Satellite Soil Moisture (2005–2025):</strong>{" "}
              Monthly Precipitation (<code>PRECTOTCORR</code>), Max Heat Demand (<code>T2M_MAX</code>), Relative
              Humidity (<code>RH2M</code>), Root-Zone Soil Wetness (<code>GWETROOT</code>), Deep Profile Soil Wetness (
              <code>GWETPROF</code>), and Elevation across 172 nationwide 1.5° hydro-climatic grid cells.
            </li>
            <li>
              <strong>Administrative Boundaries:</strong> Census of India / LGD All-India State &amp; Sub-District
              (Block / Tehsil / Taluka / Mandal) GeoJSON boundaries (
              <code>{healthMeta?.blocks_indexed?.toLocaleString() || "5,795"}</code> units across{" "}
              <code>{healthMeta?.states_indexed || 35}</code> States &amp; UTs).
            </li>
          </ul>

          <h4>2. Stacked Multi-Architecture AI &amp; Conformal Uncertainty</h4>
          <ul>
            <li>
              <strong>Stacked Physics-Guided Ensemble (XGBoost + HistGBM + Dual Specialists + CQR):</strong> Blends
              depth-wise Monotone L1 XGBoost, leaf-wise Scikit-Learn Monotone Histogram Gradient Boosting, and
              season-specific drawdown/recharge specialists with hydrological monotonicity constraints (<code>-1</code>{" "}
              on rainfall &amp; satellite soil wetness, <code>+1</code> on extreme heatwaves).
            </li>
            <li>
              Active Model: <code>{healthMeta?.model_version || "wellcast-stacked-xgb-hgb-cqr-v4"}</code> · Forecasted
              Units: <code>{healthMeta?.blocks_forecasted?.toLocaleString() || "All eligible blocks"}</code> · Holdout
              MAE: <code>{healthMeta?.holdout_mae_mbgl ?? "—"} m</code> (
              <code>+{healthMeta?.skill_vs_baseline_pct ?? "—"}%</code> skill over seasonal naive).
            </li>
          </ul>

          <h4>3. Limitations &amp; Responsible Use</h4>
          <ul>
            <li>
              <strong>Zero Fabricated Data:</strong> Sub-districts with fewer than 4 historical seasonal observations
              are explicitly marked <em>Insufficient Data</em> rather than filled with synthetic predictions.
            </li>
            <li>
              <strong>Decision Support Only:</strong> Block medians, Explainable AI drivers, and crop/recharge
              simulators guide seasonal planning and do not substitute for site-specific hydrogeological surveys.
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
