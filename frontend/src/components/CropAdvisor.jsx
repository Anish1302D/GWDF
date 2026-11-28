import React, { useMemo, useState } from "react";
import { Wheat, CheckCircle2, AlertTriangle, XCircle } from "lucide-react";
import { formatMessage } from "../i18n";

const CROPS = [
  { id: "bajra", name: "Bajra (Pearl Millet)", season: "Kharif", waterMm: 300, dripSavePct: 30 },
  { id: "chana", name: "Chana (Chickpea / Gram)", season: "Rabi", waterMm: 320, dripSavePct: 35 },
  { id: "mustard", name: "Mustard (Sarson)", season: "Rabi", waterMm: 340, dripSavePct: 30 },
  { id: "jowar", name: "Jowar (Sorghum)", season: "Kharif/Rabi", waterMm: 360, dripSavePct: 30 },
  { id: "tur", name: "Tur / Arhar (Pigeonpea)", season: "Kharif", waterMm: 480, dripSavePct: 40 },
  { id: "wheat", name: "Wheat", season: "Rabi", waterMm: 480, dripSavePct: 35 },
  { id: "groundnut", name: "Groundnut", season: "Kharif/Summer", waterMm: 510, dripSavePct: 40 },
  { id: "soybean", name: "Soybean", season: "Kharif", waterMm: 530, dripSavePct: 35 },
  { id: "maize", name: "Maize", season: "Kharif/Rabi", waterMm: 560, dripSavePct: 40 },
  { id: "cotton", name: "Cotton", season: "Kharif", waterMm: 740, dripSavePct: 48 },
  { id: "paddy", name: "Paddy (Rice)", season: "Kharif/Rabi", waterMm: 1200, dripSavePct: 35 },
  { id: "sugarcane", name: "Sugarcane", season: "Annual", waterMm: 1850, dripSavePct: 50 },
];

export default function CropAdvisor({ forecast, t = {} }) {
  const [onlyRecommended, setOnlyRecommended] = useState(false);
  const ct = t.crops || {};
  const notesT = ct.notes || {};
  const namesT = ct.names || {};
  const seasonsT = ct.seasons || {};

  const evaluated = useMemo(() => {
    if (!forecast || forecast.risk_class === "Insufficient Data") return [];
    const rc = forecast.risk_class;
    const upper = forecast.upper_bound ?? forecast.predicted_depth_mbgl ?? 10;
    const rainPct = (forecast.rainfall_pct_of_normal || 100) / 100.0;
    const effectiveMonsoonMm = (forecast.normal_monsoon_mm || 750) * rainPct;

    return CROPS.map((c) => {
      const localName = namesT[c.id] || c.name;
      const localSeason = seasonsT[c.season] || c.season;
      let status = "recommended"; // "recommended" | "drip" | "avoid"
      let note = formatMessage(
        notesT.fitsBudget || "Fits seasonal water budget (~{waterMm} mm).",
        { waterMm: c.waterMm }
      );

      if (rc === "Critical" || upper >= 20) {
        if (c.waterMm >= 700) {
          status = "avoid";
          note = formatMessage(
            notesT.criticalAvoid ||
              "High aquifer depletion risk ({upper} m P90) — avoid water-intensive {crop}.",
            { upper: upper.toFixed(1), crop: localName }
          );
        } else if (c.waterMm >= 460) {
          status = "drip";
          note = formatMessage(
            notesT.criticalDrip || "Cultivate only with drip/sprinkler (~{pct}% water saved).",
            { pct: c.dripSavePct }
          );
        } else {
          status = "recommended";
          note = formatMessage(
            notesT.criticalRecommended ||
              "Low-water drought-hardy crop (~{waterMm} mm) well suited for stressed blocks.",
            { waterMm: c.waterMm }
          );
        }
      } else if (rc === "Watch" || effectiveMonsoonMm < 580) {
        if (c.waterMm >= 1150) {
          status = "avoid";
          note = formatMessage(
            notesT.watchAvoid || "Exceeds safe recharge budget ({rain} mm scenario rain).",
            { rain: Math.round(effectiveMonsoonMm) }
          );
        } else if (c.waterMm >= 520) {
          status = "drip";
          note = formatMessage(
            notesT.watchDrip || "Use micro-irrigation ({pct}% water saving) to protect water table.",
            { pct: c.dripSavePct }
          );
        }
      } else {
        if (c.waterMm >= 1500 && effectiveMonsoonMm < 950) {
          status = "drip";
          note = formatMessage(
            notesT.safeDrip ||
              "Pair with subsurface/drip irrigation ({pct}% saving) to prevent drawdown.",
            { pct: c.dripSavePct }
          );
        }
      }

      return { ...c, localName, localSeason, status, note };
    });
  }, [forecast, namesT, seasonsT, notesT]);

  if (!evaluated.length) return null;

  const visible = onlyRecommended
    ? evaluated.filter((c) => c.status !== "avoid")
    : evaluated;

  const scenarioRain = Math.round(
    ((forecast.normal_monsoon_mm || 750) * (forecast.rainfall_pct_of_normal || 100)) / 100
  );

  return (
    <div className="card crop-advisor-card">
      <div className="section-head-split">
        <div className="scenario-title-row">
          <Wheat size={19} className="accent-icon" aria-hidden="true" />
          <div>
            <h3>{ct.title || "Smart Crop Water-Budget & Sowing Matrix"}</h3>
            <p className="muted-text">
              {formatMessage(
                ct.subtitle ||
                  "Matched to predicted depth ({depth} m) & {rain} mm scenario monsoon rain",
                {
                  depth: forecast.predicted_depth_mbgl?.toFixed(1) ?? "—",
                  rain: scenarioRain,
                }
              )}
            </p>
          </div>
        </div>
        <label className="inline-toggle">
          <input
            type="checkbox"
            checked={onlyRecommended}
            onChange={(e) => setOnlyRecommended(e.target.checked)}
          />
          <span>{ct.hideHighRisk || "Hide high-risk crops"}</span>
        </label>
      </div>

      <div className="crop-grid">
        {visible.map((c) => (
          <div key={c.id} className={`crop-tile crop-${c.status}`}>
            <div className="crop-tile-top">
              <strong>{c.localName}</strong>
              {c.status === "recommended" && (
                <span className="crop-pill pill-ok">
                  <CheckCircle2 size={13} /> {ct.statusRecommended || "Recommended"}
                </span>
              )}
              {c.status === "drip" && (
                <span className="crop-pill pill-warn">
                  <AlertTriangle size={13} /> {ct.statusDrip || "Drip Only"}
                </span>
              )}
              {c.status === "avoid" && (
                <span className="crop-pill pill-bad">
                  <XCircle size={13} /> {ct.statusAvoid || "Avoid"}
                </span>
              )}
            </div>
            <div className="crop-meta">
              {c.localSeason} · {ct.waterNeed || "Water need"}: <strong>{c.waterMm} mm</strong>
            </div>
            <p className="crop-note">{c.note}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
