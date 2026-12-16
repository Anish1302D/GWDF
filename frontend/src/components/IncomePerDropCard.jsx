import React, { useMemo } from "react";
import { IndianRupee, Landmark } from "lucide-react";
import { estimateCropShiftIncome, rankIncomePerDrop } from "../utils/incomePerDropEngine";
import { getRegionalCropProfile } from "../utils/regionalCrops";
import { formatMessage } from "../i18n";

export const ACTION_SCHEME_MAP = {
  drip_irrigation: {
    code: "PMKSY-PDMC",
    defaultName: "PMKSY — Per Drop More Crop (Micro-Irrigation)",
    defaultBenefit: "45%–55% capital subsidy on drip & sprinkler systems (higher tier for small & marginal farmers)",
    ministry: "MoA&FW",
  },
  crop_switching: {
    code: "NFSM / Shree Anna",
    defaultName: "National Food Security & Nutrition Mission (Pulses & Millets)",
    defaultBenefit: "Certified seed minikits, cluster demonstrations & MSP procurement via NAFED / NCCF",
    ministry: "MoA&FW",
  },
  farm_pond: {
    code: "MGNREGA + PMKSY-WDC",
    defaultName: "MGNREGA Farm Pond (Khet Talab) & Watershed Convergence",
    defaultBenefit: "100% unskilled wage funding + material grant for individual & community farm ponds",
    ministry: "MoRD / DoLR",
  },
  check_dam: {
    code: "MGNREGA + JSA-CTR",
    defaultName: "MGNREGA + Jal Shakti Abhiyan: Catch the Rain",
    defaultBenefit: "Gram Panchayat nala check-dam construction & pre-monsoon desilting works shelf",
    ministry: "MoJS / MoRD",
  },
  recharge_pit: {
    code: "Atal Bhujal / JSA",
    defaultName: "Atal Bhujal Yojana & Jal Shakti Abhiyan Recharge Structures",
    defaultBenefit: "Community incentive & watershed grant for borewell recharge shafts and soak pits",
    ministry: "MoJS / CGWB",
  },
  rooftop: {
    code: "15th FC Tied + JSA",
    defaultName: "15th Finance Commission Tied Water Grant & Jal Shakti Abhiyan",
    defaultBenefit: "Panchayat & government school rooftop rainwater harvesting tied sanitation/water allocation",
    ministry: "MoPR / MoJS",
  },
};

function fmtRsCompact(rs) {
  const abs = Math.abs(Number(rs) || 0);
  const sign = rs < 0 ? "-" : "";
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)} Lakh`;
  return `${sign}₹${Math.round(abs).toLocaleString("en-IN")}`;
}

export default function IncomePerDropCard({
  budget,
  forecast,
  localizeActionTitle,
  t = {},
}) {
  const ipd = t.incomePerDrop || {};
  const sch = t.schemes || {};
  const activeScen = budget?.activeScenario;

  const regionalProfile = useMemo(() => getRegionalCropProfile(forecast), [forecast]);

  const ranked = useMemo(
    () =>
      rankIncomePerDrop({
        normalMonsoonMm: budget?.normalMonsoonMm || 750,
        rainfallPct: activeScen?.rainfallPct || 100,
        allowedCropIds: regionalProfile.cropIds,
      }),
    [budget?.normalMonsoonMm, activeScen?.rainfallPct, regionalProfile.cropIds]
  );

  const shiftImpact = useMemo(
    () =>
      estimateCropShiftIncome(
        activeScen?.breakdown?.baseAreasHa || {},
        activeScen?.breakdown?.proposedAreasHa || {},
        activeScen?.scenarioRainMm || 750
      ),
    [activeScen]
  );

  const cropName = (id) => ipd.crops?.[id] || id.charAt(0).toUpperCase() + id.slice(1);

  return (
    <div className="card income-drop-card">
      <div className="scenario-title-row">
        <IndianRupee size={19} className="accent-icon" />
        <div>
          <h3>{ipd.title || "Income per Drop (₹ Earned per 1,000 Litres of Irrigation Water)"}</h3>
          <p className="muted-text">
            {ipd.subtitle ||
              "Ranks crops by gross farmer value at official Government MSP / FRP (2025–27) per kilolitre of blue irrigation water"}
          </p>
        </div>
      </div>

      {/* Village Water Productivity Summary */}
      <div className="ipd-kpi-strip">
        <div className="metric-box">
          <span className="metric-label">{ipd.kpiCurrProd || "Current Mix Productivity"}</span>
          <strong className="metric-secondary">₹{shiftImpact.baseRupeesPerKL} / 1,000 L</strong>
          <span className="metric-sub">
            {ipd.kpiGross || "Gross MSP Value"}: {fmtRsCompact(shiftImpact.baseGrossRs)}
          </span>
        </div>
        <div className="metric-box">
          <span className="metric-label">{ipd.kpiPropProd || "Proposed Mix Productivity"}</span>
          <strong className="metric-main">₹{shiftImpact.proposedRupeesPerKL} / 1,000 L</strong>
          <span className="metric-sub">
            {ipd.kpiGross || "Gross MSP Value"}: {fmtRsCompact(shiftImpact.proposedGrossRs)}
          </span>
        </div>
        <div className="metric-box">
          <span className="metric-label">{ipd.kpiIrrSaved || "Crop-Shift Water Saved"}</span>
          <strong className="metric-secondary delta-good">
            {shiftImpact.irrigationSavedM3 >= 0 ? "+" : ""}
            {shiftImpact.irrigationSavedM3.toLocaleString("en-IN")} m³
          </strong>
          <span className="metric-sub">
            {(shiftImpact.irrigationSavedM3 / 100).toFixed(1)} Lakh L
          </span>
        </div>
      </div>

      {/* Ranked Crop Table */}
      <div className="table-wrap" style={{ marginTop: "0.65rem" }}>
        <table className="rankings-table">
          <thead>
            <tr>
              <th>#</th>
              <th>{ipd.colCrop || "Crop"}</th>
              <th>{ipd.colMsp || "MSP / FRP (₹/q)"}</th>
              <th>{ipd.colIrr || "Irrigation Need"}</th>
              <th>{ipd.colGrossHa || "Gross ₹/ha"}</th>
              <th>{ipd.colPerKL || "₹ per 1,000 L"}</th>
            </tr>
          </thead>
          <tbody>
            {ranked.rows.map((r) => (
              <tr key={r.id}>
                <td>{r.rank}</td>
                <td>
                  <strong>{cropName(r.id)}</strong>
                </td>
                <td>
                  ₹{r.price.toLocaleString("en-IN")}{" "}
                  <span className="muted-text" style={{ fontSize: "0.72rem" }}>
                    ({r.priceRef})
                  </span>
                </td>
                <td>{r.irrigationMm} mm</td>
                <td>₹{r.grossRsPerHa.toLocaleString("en-IN")}</td>
                <td>
                  <div className="ipd-bar-cell">
                    <strong>₹{r.rupeesPerKL.toFixed(1)}</strong>
                    <div className="ipd-mini-track" aria-hidden="true">
                      <div
                        className="ipd-mini-fill"
                        style={{
                          width: `${r.relativePct}%`,
                          backgroundColor:
                            r.relativePct >= 55
                              ? "#16A34A"
                              : r.relativePct >= 35
                              ? "#D97706"
                              : "#DC2626",
                        }}
                      />
                    </div>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="muted-text" style={{ marginTop: "0.45rem", fontSize: "0.77rem" }}>
        {ipd.disclaimer ||
          "Indicative gross value using CCEA-approved MSP (KMS 2025–26 & RMS 2026–27) / Sugarcane FRP (2025–26) and DES national average yields; excludes input costs and local mandi price variation."}
      </p>

      {/* Government Funding Scheme Convergence Matcher */}
      {budget?.topThreeActions?.length > 0 && (
        <div className="scheme-matcher-box">
          <div className="scenario-title-row" style={{ marginBottom: "0.5rem" }}>
            <Landmark size={17} className="accent-icon" />
            <h4>{sch.title || "Government Scheme Convergence for Your Top 3 Actions"}</h4>
          </div>
          <div className="scheme-cards-list">
            {budget.topThreeActions.map((act) => {
              const meta = ACTION_SCHEME_MAP[act.id] || ACTION_SCHEME_MAP.recharge_pit;
              const sName = sch.names?.[act.id] || meta.defaultName;
              const sBenefit = sch.benefits?.[act.id] || meta.defaultBenefit;
              return (
                <div key={act.id} className="scheme-item">
                  <div className="scheme-item-head">
                    <span className="scheme-code-badge">{meta.code}</span>
                    <strong>
                      {localizeActionTitle ? localizeActionTitle(act) : act.title}
                    </strong>
                  </div>
                  <div className="scheme-item-body">
                    <strong>{sName}</strong> — {sBenefit}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="muted-text" style={{ marginTop: "0.4rem", fontSize: "0.75rem" }}>
            {formatMessage(
              sch.footnote ||
                "Verify active Gram Panchayat convergence work-shelf & beneficiary eligibility with your Block Development Officer / Agriculture Assistant.",
              {}
            )}
          </p>
        </div>
      )}
    </div>
  );
}
