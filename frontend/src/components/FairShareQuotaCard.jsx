import React, { useEffect, useMemo, useState } from "react";
import { Users, RotateCcw, ShieldCheck } from "lucide-react";
import {
  DEFAULT_EQUITY_PCT,
  DRINKING_LPCD,
  computeFairShareQuota,
  defaultHouseholdsForArea,
  defaultPopulationForHouseholds,
} from "../utils/fairShareEngine";
import { formatMessage } from "../i18n";

function fmtLakhL(litres) {
  const v = Number(litres) || 0;
  if (v >= 1e7) return `${(v / 1e7).toFixed(2)} Cr L`;
  if (v >= 1e5) return `${(v / 1e5).toFixed(2)} Lakh L`;
  return `${Math.round(v).toLocaleString("en-IN")} L`;
}

function fmtPumpDuration(mins) {
  const m = Math.max(0, Math.round(Number(mins) || 0));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}h ${rem}m` : `${h}h`;
}

export default function FairShareQuotaCard({ budget, t = {} }) {
  const fq = t.fairQuota || {};

  const [households, setHouseholds] = useState(() =>
    defaultHouseholdsForArea(budget?.areaHa || 120)
  );
  const [population, setPopulation] = useState(() =>
    defaultPopulationForHouseholds(defaultHouseholdsForArea(budget?.areaHa || 120))
  );
  const [equityPct, setEquityPct] = useState(DEFAULT_EQUITY_PCT);
  const [customEdited, setCustomEdited] = useState(false);

  // Auto-scale households & population when cultivatedArea preset/input changes unless manually overridden
  useEffect(() => {
    if (customEdited || !budget?.areaHa) return;
    const hh = defaultHouseholdsForArea(budget.areaHa);
    setHouseholds(hh);
    setPopulation(defaultPopulationForHouseholds(hh));
  }, [budget?.areaHa, customEdited]);

  const handleResetDefaults = () => {
    const hh = defaultHouseholdsForArea(budget?.areaHa || 120);
    setHouseholds(hh);
    setPopulation(defaultPopulationForHouseholds(hh));
    setEquityPct(DEFAULT_EQUITY_PCT);
    setCustomEdited(false);
  };

  const quota = useMemo(
    () =>
      computeFairShareQuota({
        budget,
        households,
        population,
        equityPct,
      }),
    [budget, households, population, equityPct]
  );

  const sust = Math.max(1, quota.sustainableM3);
  const envShareBar = Math.round((quota.envReserveM3 / sust) * 100);
  const drinkShareBar = Math.round((quota.drinkingReserveM3 / sust) * 100);
  const irrShareBar = Math.max(0, 100 - envShareBar - drinkShareBar);

  const classLabel = (id, rangeLabel) => {
    const map = {
      marginal: fq.classMarginal || "Marginal Farmers",
      small: fq.classSmall || "Small Farmers",
      medium: fq.classMedium || "Medium Farmers",
      large: fq.classLarge || "Large Farmers",
    };
    return `${map[id] || id} (${rangeLabel})`;
  };

  return (
    <div className="card fair-quota-card">
      <div className="section-head-split">
        <div className="scenario-title-row">
          <Users size={19} className="accent-icon" />
          <div>
            <h3>{fq.title || "Panchayat Fair-Share Water Quota (Per-Family Allowance)"}</h3>
            <p className="muted-text">
              {fq.subtitle ||
                "Protects drinking water (JJM 55 LPCD) & aquifer baseflow first, then divides sustainable irrigation fairly across households"}
            </p>
          </div>
        </div>
        {customEdited && (
          <button type="button" className="btn-action-compact" onClick={handleResetDefaults}>
            <RotateCcw size={13} />
            <span>{fq.resetBtn || "Reset Census Defaults"}</span>
          </button>
        )}
      </div>

      <div className="fair-controls-grid">
        <label className="field-label">
          <span>{fq.popLabel || "Village Population (Drinking Priority)"}</span>
          <input
            type="number"
            min={10}
            max={200000}
            step={10}
            value={population}
            onChange={(e) => {
              setCustomEdited(true);
              setPopulation(Math.max(0, Number(e.target.value) || 0));
            }}
            className="input-control"
          />
        </label>

        <label className="field-label">
          <span>
            {formatMessage(
              fq.equityLabel || "Lifeline Equity Share for All Families: {pct}%",
              { pct: equityPct }
            )}
          </span>
          <input
            type="range"
            min={0}
            max={60}
            step={5}
            value={equityPct}
            onChange={(e) => setEquityPct(Number(e.target.value))}
            className="timeline-range"
          />
          <small className="muted-text">
            {fq.equityHint ||
              "0% = strictly proportional to land; 30% = 30% equal lifeline per family + 70% by landholding"}
          </small>
        </label>
      </div>

      {/* Priority Waterfall Bar */}
      <div className="quota-waterfall-box">
        <div className="quota-waterfall-labels">
          <span>
            {fq.envReserve || "Baseflow Reserve (10%)"}:{" "}
            <strong>{quota.envReserveM3.toLocaleString("en-IN")} m³</strong>
          </span>
          <span>
            <ShieldCheck size={13} style={{ verticalAlign: "text-bottom", marginRight: 3 }} />
            {formatMessage(fq.drinkingReserve || "Drinking ({lpcd} LPCD · {cov}%)", {
              lpcd: DRINKING_LPCD,
              cov: quota.drinkingCoveredPct,
            })}
            : <strong>{quota.drinkingReserveM3.toLocaleString("en-IN")} m³</strong>
          </span>
          <span>
            {fq.irrigationPool || "Sustainable Irrigation Pool"}:{" "}
            <strong>{quota.irrigationPoolM3.toLocaleString("en-IN")} m³</strong>
          </span>
        </div>
        <div className="quota-bar-track" aria-hidden="true">
          <div className="quota-seg seg-env" style={{ width: `${envShareBar}%` }} />
          <div className="quota-seg seg-drink" style={{ width: `${drinkShareBar}%` }} />
          <div className="quota-seg seg-irr" style={{ width: `${irrShareBar}%` }} />
        </div>
      </div>

      <div className="table-wrap" style={{ marginTop: "0.65rem" }}>
        <table className="rankings-table">
          <thead>
            <tr>
              <th>{fq.colHolding || "Farmer Holding Class"}</th>
              <th>{fq.colFamilies || "Families"}</th>
              <th>{fq.colSeasonalQuota || "Seasonal Quota / Family"}</th>
              <th>{fq.colDailyLitres || "Daily Allowance"}</th>
              <th>{fq.colPumpTime || "Safe Pump Runtime / Day"}</th>
            </tr>
          </thead>
          <tbody>
            {quota.classes.map((c) => (
              <tr key={c.id}>
                <td>
                  <strong>{classLabel(c.id, c.rangeLabel)}</strong>
                </td>
                <td>
                  <input
                    type="number"
                    min={0}
                    max={50000}
                    value={households[c.id] ?? c.count}
                    aria-label={classLabel(c.id, c.rangeLabel)}
                    onChange={(e) => {
                      const nextVal = Math.max(0, Math.round(Number(e.target.value) || 0));
                      setCustomEdited(true);
                      setHouseholds((prev) => ({ ...prev, [c.id]: nextVal }));
                    }}
                    className="input-control quota-hh-input"
                  />
                </td>
                <td>
                  <strong>{c.perHouseholdM3.toLocaleString("en-IN")} m³</strong>{" "}
                  <span className="muted-text">({fmtLakhL(c.perHouseholdLitres)})</span>
                </td>
                <td>{c.litresPerDay.toLocaleString("en-IN")} L/d</td>
                <td>
                  <span className="crop-pill pill-ok">
                    {fmtPumpDuration(c.pumpMinutesPerDay)}/{fq.dayShort || "day"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="muted-text" style={{ marginTop: "0.5rem", fontSize: "0.78rem" }}>
        {formatMessage(
          fq.footnote ||
            "Based on Agriculture Census 2015–16 holding weights, Jal Jeevan Mission 55 LPCD drinking norm, and {lph} L/hr standard borewell discharge over {days} season days.",
          {
            lph: quota.pumpLitresPerHour.toLocaleString("en-IN"),
            days: quota.seasonDays,
          }
        )}
      </p>
    </div>
  );
}
