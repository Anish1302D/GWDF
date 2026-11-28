import React from "react";
import { Cpu, ThermometerSun, Droplet, Mountain } from "lucide-react";

export default function ForecastExplainabilityCard({ forecast }) {
  if (!forecast || forecast.risk_class === "Insufficient Data") return null;

  const drivers = forecast.top_drivers || [];
  const soilProfPct =
    forecast.soil_moisture_prof != null
      ? `${Math.round(forecast.soil_moisture_prof * 100)}%`
      : "—";
  const maxTempTxt =
    forecast.peak_temp_max_c != null ? `${forecast.peak_temp_max_c.toFixed(1)}°C` : "—";
  const elevTxt = forecast.elev_m != null ? `${Math.round(forecast.elev_m)} m` : "—";

  return (
    <div className="card xai-card">
      <div className="scenario-title-row">
        <Cpu size={18} className="accent-icon" aria-hidden="true" />
        <div>
          <h3>Explainable AI — Key Hydro-Climatic Drivers</h3>
          <p className="muted-text">
            Stacked Ensemble (XGBoost + HistGBM + CQR) physical telemetry &amp; factor attribution
          </p>
        </div>
      </div>

      <div className="telemetry-badges-row">
        <div className="telemetry-chip">
          <Droplet size={14} className="accent-icon" />
          <span>NASA Deep Soil Wetness: <strong>{soilProfPct}</strong></span>
        </div>
        <div className="telemetry-chip">
          <ThermometerSun size={14} className="accent-icon" />
          <span>Peak Heat Demand: <strong>{maxTempTxt}</strong></span>
        </div>
        <div className="telemetry-chip">
          <Mountain size={14} className="accent-icon" />
          <span>Elevation: <strong>{elevTxt} ASL</strong></span>
        </div>
      </div>

      {drivers.length > 0 && (
        <div className="drivers-list">
          {drivers.map((d, idx) => {
            const isStress = d.direction === "stress";
            return (
              <div key={idx} className="driver-row">
                <div className="driver-row-head">
                  <span className="driver-label">{d.label}</span>
                  <span className={`driver-val ${isStress ? "delta-bad" : "delta-good"}`}>
                    {d.value_text}
                  </span>
                </div>
                <div className="driver-bar-bg">
                  <div
                    className={`driver-bar-fill ${isStress ? "bar-stress" : "bar-relief"}`}
                    style={{ width: `${Math.min(100, Math.max(12, d.strength_pct || 35))}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
