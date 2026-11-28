import React from "react";
import { Award } from "lucide-react";
import { formatMessage } from "../i18n";

const GRADE_STYLE = {
  A: { bg: "#DCFCE7", fg: "#14532D", label: "Excellent Resilience" },
  B: { bg: "#E0F2FE", fg: "#0C4A6E", label: "Good Stability" },
  C: { bg: "#FEF3C7", fg: "#78350F", label: "Moderate Stress" },
  D: { bg: "#FFEDD5", fg: "#9A3412", label: "High Depletion" },
  F: { bg: "#FEE2E2", fg: "#7F1D1D", label: "Severe Aquifer Crisis" },
};

export default function AquiferScorecard({ forecast, t = {} }) {
  if (!forecast || forecast.risk_class === "Insufficient Data") return null;

  const sc = t.scorecard || {};
  const grade = forecast.resilience_grade || "C";
  const gMeta = GRADE_STYLE[grade] || GRADE_STYLE.C;
  const gradeLabel = sc.grades?.[grade] || gMeta.label;
  const minD = forecast.record_shallowest_mbgl;
  const maxD = forecast.record_deepest_mbgl;
  const pred = forecast.predicted_depth_mbgl;

  let gaugePosPct = 50;
  if (minD != null && maxD != null && maxD > minD + 0.2 && pred != null) {
    gaugePosPct = Math.min(100, Math.max(0, ((pred - minD) / (maxD - minD)) * 100));
  }

  return (
    <div className="card scorecard-card">
      <div className="scorecard-top">
        <div className="scenario-title-row">
          <Award size={19} className="accent-icon" />
          <div>
            <h3>{sc.title || "20-Year Aquifer Health Scorecard (2005–2025)"}</h3>
            <p className="muted-text">
              {sc.subtitle ||
                "Position of upcoming forecast within this block's two-decade historical water-table range"}
            </p>
          </div>
        </div>
        <div
          className="grade-pill"
          style={{ backgroundColor: gMeta.bg, color: gMeta.fg }}
        >
          <span className="grade-letter">
            {sc.gradePrefix || "Grade"} {grade}
          </span>
          <span className="grade-sub">{gradeLabel}</span>
        </div>
      </div>

      {minD != null && maxD != null && (
        <div className="range-gauge-box">
          <div className="range-labels">
            <span>
              {sc.recordBest || "Record Best (Shallowest)"}: <strong>{minD.toFixed(1)} m</strong>
            </span>
            <span>
              {sc.recordWorst || "Record Worst (Deepest)"}: <strong>{maxD.toFixed(1)} m</strong>
            </span>
          </div>
          <div className="range-track">
            <div
              className="range-marker"
              style={{ left: `${gaugePosPct}%` }}
              title={formatMessage(sc.forecastTooltip || "Forecast: {depth} m", { depth: pred })}
            />
          </div>
          <div className="range-foot">
            <span>
              {sc.seasonsMonitored || "Seasons Monitored"}:{" "}
              <strong>{forecast.seasons_monitored || "—"}</strong>
            </span>
            <span>
              {sc.fiveYrVelocity || "5-Yr Velocity"}:{" "}
              <strong>
                {forecast.depth_trend_5yr > 0 ? "+" : ""}
                {forecast.depth_trend_5yr?.toFixed(2) ?? "0.00"} m/yr
              </strong>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
