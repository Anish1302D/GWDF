import React from "react";
import { Cpu, ThermometerSun, Droplet, Mountain } from "lucide-react";
import { formatMessage } from "../i18n";

function translateDriver(driver, xai) {
  const driversT = xai.drivers || {};
  const valuesT = xai.values || {};
  let label = driver.label;
  let valueText = driver.value_text;

  if (driver.label === "Aquifer Equilibrium Anomaly" && driversT.equilibriumAnomaly) {
    label = driversT.equilibriumAnomaly;
  } else if (driver.label === "Monsoon Recharge Balance" && driversT.monsoonBalance) {
    label = driversT.monsoonBalance;
  } else if (driver.label === "NASA Deep Soil Wetness" && driversT.soilWetness) {
    label = driversT.soilWetness;
  } else if (driver.label === "5-Yr Aquifer Depletion Velocity" && driversT.depletionVelocity) {
    label = driversT.depletionVelocity;
  } else if (driver.label === "Peak Evapotranspirative Heat" && driversT.peakHeat) {
    label = driversT.peakHeat;
  } else {
    const droughtMatch = driver.label?.match(/^Simulated Drought \((\d+)% Rain\)$/);
    if (droughtMatch && driversT.simulatedDrought) {
      label = formatMessage(driversT.simulatedDrought, { pct: droughtMatch[1] });
    }
  }

  let m;
  if ((m = valueText?.match(/^\+([\d.]+) m deeper than normal$/)) && valuesT.deeperNormal) {
    valueText = formatMessage(valuesT.deeperNormal, { val: m[1] });
  } else if ((m = valueText?.match(/^([\d.]+) m shallower than normal$/)) && valuesT.shallowerNormal) {
    valueText = formatMessage(valuesT.shallowerNormal, { val: m[1] });
  } else if ((m = valueText?.match(/^([+-]?\d+)% vs 20-yr normal$/)) && valuesT.vsNormal) {
    valueText = formatMessage(valuesT.vsNormal, { val: m[1] });
  } else if ((m = valueText?.match(/^(\d+)% profile saturation \(dry vadose\)$/)) && valuesT.profileDry) {
    valueText = formatMessage(valuesT.profileDry, { pct: m[1] });
  } else if ((m = valueText?.match(/^(\d+)% profile saturation \(moist recharge\)$/)) && valuesT.profileMoist) {
    valueText = formatMessage(valuesT.profileMoist, { pct: m[1] });
  } else if ((m = valueText?.match(/^([+-]?[\d.]+) m\/yr drop$/)) && valuesT.velDrop) {
    valueText = formatMessage(valuesT.velDrop, { val: m[1] });
  } else if ((m = valueText?.match(/^([+-]?[\d.]+) m\/yr recovery\/stable$/)) && valuesT.velRecovery) {
    valueText = formatMessage(valuesT.velRecovery, { val: m[1] });
  } else if ((m = valueText?.match(/^([\d.]+)°C 6-mo peak \(high ET demand\)$/)) && valuesT.heatHigh) {
    valueText = formatMessage(valuesT.heatHigh, { val: m[1] });
  } else if ((m = valueText?.match(/^([\d.]+)°C 6-mo peak \(moderate ET\)$/)) && valuesT.heatModerate) {
    valueText = formatMessage(valuesT.heatModerate, { val: m[1] });
  }

  return { label, valueText };
}

export default function ForecastExplainabilityCard({ forecast, t = {} }) {
  if (!forecast || forecast.risk_class === "Insufficient Data") return null;

  const xai = t.xai || {};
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
          <h3>{xai.title || "Explainable AI — Key Hydro-Climatic Drivers"}</h3>
          <p className="muted-text">
            {xai.subtitle ||
              "Stacked Ensemble (XGBoost + HistGBM + CQR) physical telemetry & factor attribution"}
          </p>
        </div>
      </div>

      <div className="telemetry-badges-row">
        <div className="telemetry-chip">
          <Droplet size={14} className="accent-icon" />
          <span>
            {xai.soilWetness || "NASA Deep Soil Wetness"}: <strong>{soilProfPct}</strong>
          </span>
        </div>
        <div className="telemetry-chip">
          <ThermometerSun size={14} className="accent-icon" />
          <span>
            {xai.peakHeat || "Peak Heat Demand"}: <strong>{maxTempTxt}</strong>
          </span>
        </div>
        <div className="telemetry-chip">
          <Mountain size={14} className="accent-icon" />
          <span>
            {xai.elevation || "Elevation"}: <strong>{elevTxt} {xai.asl || "ASL"}</strong>
          </span>
        </div>
      </div>

      {drivers.length > 0 && (
        <div className="drivers-list">
          {drivers.map((d, idx) => {
            const isStress = d.direction === "stress";
            const { label, valueText } = translateDriver(d, xai);
            return (
              <div key={idx} className="driver-row">
                <div className="driver-row-head">
                  <span className="driver-label">{label}</span>
                  <span className={`driver-val ${isStress ? "delta-bad" : "delta-good"}`}>
                    {valueText}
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
