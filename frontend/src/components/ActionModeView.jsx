import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ClipboardList,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Printer,
  Copy,
  Check,
  Sprout,
  Droplets,
  ShieldAlert,
  FileCheck2,
  Link2,
  ShieldCheck,
} from "lucide-react";
import qrcode from "qrcode-generator";
import {
  ACTION_CROPS,
  DEFAULT_INTERVENTIONS,
  PUMPING_LEVELS,
  SCENARIO_META,
  evaluatePanchayatWaterBudget,
  fromHectares,
} from "../utils/waterBudgetEngine";
import {
  computeFairShareQuota,
  defaultHouseholdsForArea,
  defaultPopulationForHouseholds,
} from "../utils/fairShareEngine";
import {
  estimateCropShiftIncome,
  rankIncomePerDrop,
} from "../utils/incomePerDropEngine";
import { getRegionalCropProfile } from "../utils/regionalCrops";
import { buildPlanUrl, planVerificationCode } from "../utils/planShare";
import { formatMessage } from "../i18n";
import RiskBadge from "./RiskBadge";
import FairShareQuotaCard from "./FairShareQuotaCard";
import IncomePerDropCard, { ACTION_SCHEME_MAP } from "./IncomePerDropCard";

function fmtM3(val) {
  const sign = val < 0 ? "-" : "";
  return `${sign}${Math.abs(Math.round(val)).toLocaleString("en-IN")} m³`;
}

function fmtSignedM3(val) {
  const sign = val > 0 ? "+" : val < 0 ? "-" : "";
  return `${sign}${Math.abs(Math.round(val)).toLocaleString("en-IN")} m³`;
}

function fmtLitresReadable(litres) {
  const abs = Math.abs(Number(litres) || 0);
  const sign = litres < 0 ? "-" : "";
  if (abs >= 1e7) {
    return `${sign}${(abs / 1e7).toFixed(2)} Cr L (${sign}${Math.round(abs).toLocaleString("en-IN")} L)`;
  }
  if (abs >= 1e5) {
    return `${sign}${(abs / 1e5).toFixed(2)} Lakh L (${sign}${Math.round(abs).toLocaleString("en-IN")} L)`;
  }
  return `${sign}${Math.round(abs).toLocaleString("en-IN")} L`;
}

export default function ActionModeView({
  statesList,
  selectedStateCode,
  onSelectState,
  blocks,
  selectedBlockId,
  onSelectBlock,
  forecast,
  scenario,
  onChangeScenario,
  healthMeta,
  lang,
  initialPlanState = null,
  t = {},
}) {
  const regionalProfile = useMemo(() => getRegionalCropProfile(forecast), [forecast]);

  const [cultivatedArea, setCultivatedArea] = useState(
    () => initialPlanState?.cultivatedArea ?? 120
  );
  const [areaUnit, setAreaUnit] = useState(
    () => initialPlanState?.areaUnit || "ha"
  ); // "ha" | "acres"
  const [cropMixCustom, setCropMixCustom] = useState(() =>
    Boolean(initialPlanState?.cropShares && Object.keys(initialPlanState.cropShares).length > 0)
  );
  const [cropShares, setCropShares] = useState(() => {
    const defaults = regionalProfile.defaultActionMix;
    return initialPlanState?.cropShares && Object.keys(initialPlanState.cropShares).length > 0
      ? { ...defaults, ...initialPlanState.cropShares }
      : defaults;
  });

  useEffect(() => {
    if (cropMixCustom) return;
    setCropShares(regionalProfile.defaultActionMix);
  }, [regionalProfile, cropMixCustom]);
  const [numBorewells, setNumBorewells] = useState(
    () => initialPlanState?.numBorewells ?? 35
  );
  const [pumpingLevelId, setPumpingLevelId] = useState(
    () =>
      initialPlanState?.pumpingLevelId && PUMPING_LEVELS[initialPlanState.pumpingLevelId]
        ? initialPlanState.pumpingLevelId
        : "moderate"
  );
  const [interventions, setInterventions] = useState(() => {
    if (!initialPlanState?.interventions) return DEFAULT_INTERVENTIONS;
    const merged = { ...DEFAULT_INTERVENTIONS };
    for (const k of Object.keys(DEFAULT_INTERVENTIONS)) {
      if (initialPlanState.interventions[k]) {
        merged[k] = { ...DEFAULT_INTERVENTIONS[k], ...initialPlanState.interventions[k] };
      }
    }
    return merged;
  });

  const [planGenerated, setPlanGenerated] = useState(() => Boolean(initialPlanState));
  const [copiedWa, setCopiedWa] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const planSheetRef = useRef(null);

  const am = t.actionMode || {};
  const prov = t.provenance || {};

  const effectiveStateCode =
    selectedStateCode && selectedStateCode !== "ALL"
      ? selectedStateCode
      : forecast?.state_code || "MH";

  const budget = useMemo(
    () =>
      evaluatePanchayatWaterBudget({
        forecast,
        cultivatedArea,
        areaUnit,
        cropShares,
        numBorewells,
        pumpingLevelId,
        scenarioKey: scenario,
        interventions,
      }),
    [
      forecast,
      cultivatedArea,
      areaUnit,
      cropShares,
      numBorewells,
      pumpingLevelId,
      scenario,
      interventions,
    ]
  );

  const rawShareSum = useMemo(
    () => Object.values(cropShares).reduce((acc, v) => acc + (Number(v) || 0), 0),
    [cropShares]
  );

  const activeScen = budget.activeScenario;
  const feas = activeScen.proposed.feasibility;
  const curr = activeScen.current;
  const prop = activeScen.proposed;
  const brk = activeScen.breakdown;

  const feasLabelLocal =
    feas.status === "feasible"
      ? am.feasibility?.feasibleLabel || feas.label
      : feas.status === "conditional"
      ? am.feasibility?.conditionalLabel || feas.label
      : am.feasibility?.unfeasibleLabel || feas.label;

  const reportQuota = useMemo(() => {
    const hh = defaultHouseholdsForArea(budget.areaHa);
    const pop = defaultPopulationForHouseholds(hh);
    return computeFairShareQuota({ budget, households: hh, population: pop });
  }, [budget]);

  const reportIncomeRank = useMemo(
    () =>
      rankIncomePerDrop({
        normalMonsoonMm: budget.normalMonsoonMm,
        rainfallPct: activeScen.rainfallPct,
        allowedCropIds: regionalProfile.cropIds,
      }),
    [budget.normalMonsoonMm, activeScen.rainfallPct, regionalProfile.cropIds]
  );

  const reportCropShiftEcon = useMemo(
    () =>
      estimateCropShiftIncome(
        brk.baseAreasHa,
        brk.proposedAreasHa,
        activeScen.scenarioRainMm
      ),
    [brk.baseAreasHa, brk.proposedAreasHa, activeScen.scenarioRainMm]
  );

  const feasSummaryLocal =
    feas.status === "feasible"
      ? am.feasibility?.feasibleSummary || feas.summary
      : feas.status === "conditional"
      ? am.feasibility?.conditionalSummary || feas.summary
      : am.feasibility?.unfeasibleSummary || feas.summary;

  const localizeActionTitle = (act) => {
    const valById = {
      drip_irrigation: interventions.drip_irrigation.enabled
        ? interventions.drip_irrigation.coveragePct
        : 60,
      crop_switching: interventions.crop_switching.enabled
        ? interventions.crop_switching.shiftPct
        : 35,
      check_dam: interventions.check_dam.enabled ? interventions.check_dam.count : 2,
      farm_pond: interventions.farm_pond.enabled ? interventions.farm_pond.count : 6,
      recharge_pit: interventions.recharge_pit.enabled ? interventions.recharge_pit.count : 18,
      rooftop: interventions.rooftop.enabled ? interventions.rooftop.roofSqm : 3000,
    };
    const tpl = am.actionTitles?.[act.id];
    return tpl ? formatMessage(tpl, { val: valById[act.id] ?? "" }) : act.title;
  };

  const localizeActionDetail = (act) => am.actionDetails?.[act.id] || act.detail;
  const localizeCropLabel = (cropId, fallback) => am.cropLabels?.[cropId] || fallback;
  const localizeScenLabel = (scenKey, fallback) => am.scenNames?.[scenKey] || fallback;

  const modelRefreshDate =
    (
      forecast?.model_refreshed_at ||
      healthMeta?.model_refreshed_at ||
      healthMeta?.generated_at ||
      ""
    ).slice(0, 10) || "2026-12-09";

  const latestObsDate = forecast?.current_obs_date || healthMeta?.latest_observation_date || "—";
  const isHistoricalArchive = Boolean(forecast?.is_historical_snapshot);

  const updateIntervention = (id, patch) => {
    setInterventions((prev) => ({
      ...prev,
      [id]: { ...prev[id], ...patch },
    }));
  };

  const applyPresetScale = (haValue, wellsValue) => {
    setAreaUnit("ha");
    setCultivatedArea(haValue);
    setNumBorewells(wellsValue);
  };

  const unitLocalLabel =
    areaUnit === "acres" ? am.unitAcres || "Acres" : am.unitHa || "ha";

  const currentPlanPayload = useMemo(
    () => ({
      cultivatedArea,
      areaUnit,
      numBorewells,
      pumpingLevelId,
      cropShares,
      interventions,
    }),
    [cultivatedArea, areaUnit, numBorewells, pumpingLevelId, cropShares, interventions]
  );

  const verifyCode = useMemo(
    () =>
      planVerificationCode({
        block: forecast?.block_id || selectedBlockId,
        scenario,
        plan: currentPlanPayload,
        forecast,
      }),
    [forecast, selectedBlockId, scenario, currentPlanPayload]
  );

  const sharePlanUrl = useMemo(() => {
    const base =
      typeof window !== "undefined" && window.location?.origin
        ? `${window.location.origin}${window.location.pathname}`
        : "https://d3h5de8dszpl4v.cloudfront.net/";
    return buildPlanUrl(base, {
      block: forecast?.block_id || selectedBlockId,
      scenario,
      lang,
      plan: currentPlanPayload,
    });
  }, [forecast?.block_id, selectedBlockId, scenario, lang, currentPlanPayload]);

  const qrSvgMarkup = useMemo(() => {
    try {
      const qr = qrcode(0, "M");
      qr.addData(sharePlanUrl);
      qr.make();
      return qr.createSvgTag({ cellSize: 2, margin: 1, scalable: true });
    } catch {
      return "";
    }
  }, [sharePlanUrl]);

  const handleCopyPlanLink = async () => {
    try {
      await navigator.clipboard.writeText(sharePlanUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // ignore clipboard error
    }
  };

  const whatsappText = useMemo(() => {
    if (!forecast) return "";
    const topLines = budget.topThreeActions
      .map((a) => {
        const schCode = ACTION_SCHEME_MAP[a.id]?.code;
        const schSuffix = schCode ? ` [${schCode}]` : "";
        return `  ${a.rank}. ${localizeActionTitle(a)}${schSuffix} -> ${fmtM3(a.impactM3)} (${(
          a.impactLitres / 1e5
        ).toFixed(1)} Lakh L)`;
      })
      .join("\n");

    const riskLocal = t.riskClasses?.[forecast.risk_class] || forecast.risk_class;
    const snapTag = isHistoricalArchive
      ? formatMessage(
          prov.archiveBadgeWithDate || "Historical NWIC Archive Snapshot (Obs: {date})",
          { date: latestObsDate }
        )
      : `${prov.latestObs || "Obs"}: ${latestObsDate}`;

    return [
      `💧 *${t.appTitle || "WellCast"} — ${am.waHeader || "Panchayat Seasonal Water Action Plan"}*`,
      `📍 *${t.bulletin?.msgBlock || "Block"}:* ${forecast.block_name}, ${forecast.district} (${forecast.state} · ${forecast.block_id})`,
      `🌧️ *${t.planner?.scenarioLabel || "Scenario"}:* ${localizeScenLabel(
        activeScen.scenarioKey,
        activeScen.scenarioLabel
      )} (${activeScen.scenarioRainMm} mm)`,
      `⚠️ *${t.bulletin?.msgRisk || "Risk"}:* ${riskLocal} | ${
        t.bulletin?.msgForecast || "Forecast"
      }: ${
        forecast.predicted_depth_mbgl != null
          ? `${forecast.predicted_depth_mbgl.toFixed(1)} m`
          : "N/A"
      } (80%: ${forecast.lower_bound?.toFixed(1) ?? "—"}–${forecast.upper_bound?.toFixed(1) ?? "—"} m)`,
      `📊 *${am.waVerdict || "Plan Verdict"}:* ${feasLabelLocal}`,
      `• ${am.waCurrBal || "Current Seasonal Balance"}: ${fmtSignedM3(curr.seasonalBalanceM3)}`,
      `• ${am.waPropBal || "Proposed Seasonal Balance"}: ${fmtSignedM3(
        prop.seasonalBalanceM3
      )} (+${fmtM3(brk.totalNetImprovementM3)} / ${(brk.totalNetImprovementLitres / 1e5).toFixed(
        1
      )} Lakh L)`,
      `🛠️ *${am.waTop3 || "Top 3 Priority Actions"}:*`,
      topLines,
      `📐 *${am.waAssumptions || "Assumptions"}:* ${budget.areaHa} ha · ${
        budget.numBorewells
      } wells (${budget.dailyLitresPerWell.toLocaleString("en-IN")} L/d × ${
        budget.seasonDays
      }d) · ${budget.assumptions.infiltrationPct}%`,
      `🕒 *${am.waTimestamps || "Timestamps"}:* ${snapTag} · ${
        prov.targetSeason || "Target"
      }: ${forecast.forecast_season} · ${prov.modelRefreshed || "Refresh"}: ${modelRefreshDate}`,
      `🔐 *${am.verifyCodeLabel || "Verification Seal"}:* ${verifyCode}`,
      `ℹ️ _${
        am.waDisclaimer ||
        "Planning estimate based on public CGWB/State & NASA data; not a site-specific hydrogeological guarantee."
      }_`,
    ].join("\n");
  }, [
    forecast,
    budget,
    activeScen,
    feasLabelLocal,
    curr,
    prop,
    brk,
    t,
    am,
    prov,
    isHistoricalArchive,
    latestObsDate,
    modelRefreshDate,
    interventions,
    verifyCode,
  ]);

  const handleGeneratePlan = () => {
    setPlanGenerated(true);
    setTimeout(() => {
      planSheetRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  };

  const handleCopyWa = async () => {
    try {
      await navigator.clipboard.writeText(whatsappText);
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 2200);
    } catch {
      // ignore clipboard error
    }
  };

  return (
    <section className="action-mode-section" dir="auto">
      {initialPlanState && (
        <div className="verified-plan-banner card no-print" role="status">
          <ShieldCheck size={17} />
          <span>
            <strong>{am.verifiedLinkTitle || "Verified Panchayat Plan Loaded:"}</strong>{" "}
            {formatMessage(
              am.verifiedLinkBody ||
                "Inputs & forecast fingerprint ({code}) restored from QR / share link.",
              { code: verifyCode }
            )}
          </span>
        </div>
      )}
      {/* Top Block & Context Selector */}
      <div className="card action-header-card no-print">
        <div className="section-head-split">
          <div className="scenario-title-row">
            <ClipboardList size={21} className="accent-icon" aria-hidden="true" />
            <div>
              <h2>{am.title || "Action Mode — Panchayat Water Budget & Action Planner"}</h2>
              <p className="muted-text">
                {am.subtitle ||
                  "Deterministic village water-balance calculator: test crop shifts, micro-irrigation, and recharge structures across normal & drought monsoons"}
              </p>
            </div>
          </div>
          <div className="action-scale-presets">
            <span className="sub-code">{am.quickScale || "Quick Scale:"}</span>
            <button
              type="button"
              className="btn-action-compact"
              onClick={() => applyPresetScale(15, 6)}
            >
              {am.presetFarm || "Farm Cluster (15 ha)"}
            </button>
            <button
              type="button"
              className="btn-action-compact"
              onClick={() => applyPresetScale(120, 35)}
            >
              {am.presetPanchayat || "Gram Panchayat (120 ha)"}
            </button>
            <button
              type="button"
              className="btn-action-compact"
              onClick={() => applyPresetScale(280, 75)}
            >
              {am.presetWatershed || "Watershed (280 ha)"}
            </button>
          </div>
        </div>

        <div className="action-block-bar">
          <div className="selector-field">
            <label htmlFor="action-state-select">
              {t.selector?.stateLabel || "State / Union Territory"}
            </label>
            <select
              id="action-state-select"
              value={effectiveStateCode}
              onChange={(e) => onSelectState(e.target.value)}
            >
              {statesList.map((st) => (
                <option key={st.state_code} value={st.state_code}>
                  {st.state} (
                  {formatMessage(t.selector?.blocksCount || "{forecasted}/{total} blocks", {
                    forecasted: st.forecasted_blocks,
                    total: st.total_blocks,
                  })}
                  )
                </option>
              ))}
            </select>
          </div>

          <div className="selector-field">
            <label htmlFor="action-block-select">{t.selectBlock || "Block / Taluka"}</label>
            <select
              id="action-block-select"
              value={selectedBlockId || ""}
              onChange={(e) => onSelectBlock(e.target.value)}
            >
              {blocks.length === 0 && forecast ? (
                <option value={forecast.block_id}>
                  {forecast.block_name} ({forecast.district})
                </option>
              ) : (
                blocks.map((b) => (
                  <option key={b.block_id} value={b.block_id}>
                    {b.block_name} ({b.district}) — {t.riskClasses?.[b.risk_class] || b.risk_class}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="selector-field">
            <label>{am.rainScenarioLabel || "Monsoon Rainfall Scenario"}</label>
            <div className="scenario-chips">
              {SCENARIO_META.map((sc) => (
                <button
                  key={sc.key}
                  type="button"
                  className={`scenario-chip ${scenario === sc.key ? "active" : ""}`}
                  onClick={() => onChangeScenario(sc.key)}
                >
                  {sc.pct}%
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Requirement #1: Current Groundwater Risk, Forecast Uncertainty & Separated Timestamps */}
      {forecast && (
        <div className="card action-risk-strip no-print">
          <div className="action-risk-top">
            <div>
              <span className="eyebrow">
                {forecast.state} · {forecast.district} · {forecast.block_id}
              </span>
              <h3>
                {formatMessage(
                  am.riskHeading || "{block} — Current Risk & Forecast Uncertainty",
                  { block: forecast.block_name }
                )}
              </h3>
            </div>
            <div className="action-badges-inline">
              {isHistoricalArchive ? (
                <span className="snapshot-badge snapshot-archive">
                  {formatMessage(
                    prov.archiveBadgeWithDate || "Historical NWIC Archive Snapshot (Obs: {date})",
                    { date: latestObsDate }
                  )}
                </span>
              ) : (
                <span className="snapshot-badge snapshot-current">
                  {prov.currentBadge || "Current 2025–26 Monitoring Feed"}
                </span>
              )}
              <RiskBadge
                riskClass={forecast.risk_class}
                label={t.riskClasses?.[forecast.risk_class] || forecast.risk_class}
                size="md"
              />
            </div>
          </div>

          <div className="action-context-kpis">
            <div className="metric-box">
              <span className="metric-label">
                {formatMessage(am.forecastDepthLabel || "Forecast Depth ({pct}% Rain)", {
                  pct: activeScen.rainfallPct,
                })}
              </span>
              <strong className="metric-secondary">
                {forecast.predicted_depth_mbgl != null
                  ? `${forecast.predicted_depth_mbgl.toFixed(2)} ${t.map?.unitMbgl || "m bgl"}`
                  : t.riskClasses?.["Insufficient Data"] || "Insufficient Data"}
              </strong>
              <span className="metric-sub">
                {formatMessage(am.cqrUncertainty || "80% CQR Uncertainty: {low} – {high} m", {
                  low: forecast.lower_bound != null ? forecast.lower_bound.toFixed(1) : "—",
                  high: forecast.upper_bound != null ? forecast.upper_bound.toFixed(1) : "—",
                })}
              </span>
            </div>

            <div className="metric-box">
              <span className="metric-label">
                {am.scenarioRainLabel || "Scenario Monsoon Rain"}
              </span>
              <strong className="metric-secondary">{activeScen.scenarioRainMm} mm</strong>
              <span className="metric-sub">
                {formatMessage(
                  am.normalAndInfil || "Normal: {normal} mm · Infiltration: {infil}%",
                  {
                    normal: Math.round(budget.normalMonsoonMm),
                    infil: budget.assumptions.infiltrationPct,
                  }
                )}
              </span>
            </div>

            <div className="metric-box">
              <span className="metric-label">
                {prov.latestObs || "Latest Well Observation"}
              </span>
              <strong className="metric-secondary">{latestObsDate}</strong>
              <span className="metric-sub">
                {formatMessage(
                  am.observedDepthWells || "Observed Depth: {depth} m ({wells} wells)",
                  {
                    depth:
                      forecast.current_depth_mbgl != null
                        ? forecast.current_depth_mbgl.toFixed(2)
                        : "—",
                    wells: forecast.well_count || 0,
                  }
                )}
              </span>
            </div>

            <div className="metric-box">
              <span className="metric-label">
                {am.horizonAndRefresh || "Target Horizon & Model Refresh"}
              </span>
              <strong className="metric-secondary">{forecast.forecast_season}</strong>
              <span className="metric-sub">
                {prov.modelRefreshed || "Model Refreshed"}: {modelRefreshDate}
              </span>
            </div>
          </div>
        </div>
      )}

      <div className="action-main-grid no-print">
        {/* LEFT COLUMN: USER INPUTS */}
        <div className="action-inputs-col">
          <div className="card">
            <h3>{am.sec1Title || "1. Cultivated Area & Borewell Pumping"}</h3>
            <div className="sim-inputs-grid-3" style={{ marginTop: "0.65rem" }}>
              <div className="selector-field">
                <label htmlFor="am-area">{am.areaLabel || "Cultivated Area"}</label>
                <input
                  id="am-area"
                  type="number"
                  min={1}
                  max={50000}
                  step={1}
                  value={cultivatedArea}
                  onChange={(e) => setCultivatedArea(Math.max(1, Number(e.target.value) || 1))}
                />
              </div>
              <div className="selector-field">
                <label htmlFor="am-area-unit">{am.areaUnitLabel || "Area Unit"}</label>
                <select
                  id="am-area-unit"
                  value={areaUnit}
                  onChange={(e) => {
                    const next = e.target.value;
                    if (next !== areaUnit) {
                      setCultivatedArea((prev) =>
                        next === "acres"
                          ? Math.round(prev * 2.47105)
                          : Math.max(1, Math.round(prev / 2.47105))
                      );
                      setAreaUnit(next);
                    }
                  }}
                >
                  <option value="ha">{am.unitHa || "Hectares (ha)"}</option>
                  <option value="acres">{am.unitAcres || "Acres"}</option>
                </select>
              </div>
              <div className="selector-field">
                <label htmlFor="am-wells">{am.wellsLabel || "Active Borewells / Wells"}</label>
                <input
                  id="am-wells"
                  type="number"
                  min={0}
                  max={5000}
                  step={1}
                  value={numBorewells}
                  onChange={(e) => setNumBorewells(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
            </div>

            <div className="selector-field">
              <label htmlFor="am-pumping">
                {am.pumpingLabel || "Estimated Seasonal Pumping Level"}
              </label>
              <select
                id="am-pumping"
                value={pumpingLevelId}
                onChange={(e) => setPumpingLevelId(e.target.value)}
              >
                {Object.values(PUMPING_LEVELS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {am.pumpingLevels?.[p.id] || p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="card">
            <div className="section-head-split" style={{ marginBottom: "0.5rem" }}>
              <div>
                <h3>{am.sec2Title || "2. Current Crop Mix (% of Cultivated Area)"}</h3>
                <p className="muted-text">
                  {formatMessage(
                    am.allocatedSum || "Allocated sum: {pct}% (auto-normalized to {ha} ha)",
                    { pct: Math.round(rawShareSum), ha: budget.areaHa }
                  )}
                </p>
              </div>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setCropMixCustom(false);
                  setCropShares(regionalProfile.defaultActionMix);
                }}
              >
                {am.resetMix || "Reset Default Mix"}
              </button>
            </div>

            <div className="crop-mix-list">
              {ACTION_CROPS.map((c) => {
                const normPct = budget.normalizedCropShares[c.id] || 0;
                const cropAreaDisp = fromHectares((budget.areaHa * normPct) / 100, areaUnit);
                const cLabel = localizeCropLabel(c.id, c.label);
                return (
                  <div key={c.id} className="crop-mix-row">
                    <div className="crop-mix-label">
                      <strong>{cLabel}</strong>
                      <span className="sub-code">
                        {c.waterMm} mm · {cropAreaDisp.toFixed(1)} {unitLocalLabel} (
                        {normPct.toFixed(0)}%)
                      </span>
                    </div>
                    <div className="crop-mix-controls">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={cropShares[c.id] ?? 0}
                        onChange={(e) => {
                          setCropMixCustom(true);
                          setCropShares((prev) => ({
                            ...prev,
                            [c.id]: Number(e.target.value),
                          }));
                        }}
                        aria-label={cLabel}
                      />
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={cropShares[c.id] ?? 0}
                        onChange={(e) => {
                          setCropMixCustom(true);
                          setCropShares((prev) => ({
                            ...prev,
                            [c.id]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                          }));
                        }}
                        className="crop-pct-num"
                        aria-label={`${cLabel} %`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card">
            <h3>{am.sec3Title || "3. Available Supply & Demand Interventions"}</h3>
            <p className="muted-text" style={{ marginBottom: "0.75rem" }}>
              {am.sec3Subtitle ||
                "Toggle and size structures or demand-side shifts available to the Gram Panchayat"}
            </p>

            <div className="interventions-list">
              <div className="intervention-item">
                <label className="intervention-check">
                  <input
                    type="checkbox"
                    checked={interventions.farm_pond.enabled}
                    onChange={(e) =>
                      updateIntervention("farm_pond", { enabled: e.target.checked })
                    }
                  />
                  <span>
                    <strong>{am.interventions?.farm_pond || "Farm Ponds (Khet Talab)"}</strong>
                    <small className="sub-code">
                      {am.interventions?.farm_pond_sub || "~2,350 m³ capture/pond at normal rain"}
                    </small>
                  </span>
                </label>
                <div className="intervention-qty">
                  <input
                    type="number"
                    min={0}
                    max={500}
                    disabled={!interventions.farm_pond.enabled}
                    value={interventions.farm_pond.count}
                    onChange={(e) =>
                      updateIntervention("farm_pond", {
                        count: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                  <span>{am.interventions?.farm_pond_unit || "ponds"}</span>
                </div>
              </div>

              <div className="intervention-item">
                <label className="intervention-check">
                  <input
                    type="checkbox"
                    checked={interventions.check_dam.enabled}
                    onChange={(e) =>
                      updateIntervention("check_dam", { enabled: e.target.checked })
                    }
                  />
                  <span>
                    <strong>{am.interventions?.check_dam || "Check Dams / Nala Bunds"}</strong>
                    <small className="sub-code">
                      {am.interventions?.check_dam_sub || "~11,500 m³ stream recharge/dam"}
                    </small>
                  </span>
                </label>
                <div className="intervention-qty">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    disabled={!interventions.check_dam.enabled}
                    value={interventions.check_dam.count}
                    onChange={(e) =>
                      updateIntervention("check_dam", {
                        count: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                  <span>{am.interventions?.check_dam_unit || "dams"}</span>
                </div>
              </div>

              <div className="intervention-item">
                <label className="intervention-check">
                  <input
                    type="checkbox"
                    checked={interventions.recharge_pit.enabled}
                    onChange={(e) =>
                      updateIntervention("recharge_pit", { enabled: e.target.checked })
                    }
                  />
                  <span>
                    <strong>
                      {am.interventions?.recharge_pit || "Borewell Recharge Pits / Shafts"}
                    </strong>
                    <small className="sub-code">
                      {am.interventions?.recharge_pit_sub || "~440 m³ direct recharge/pit"}
                    </small>
                  </span>
                </label>
                <div className="intervention-qty">
                  <input
                    type="number"
                    min={0}
                    max={2000}
                    disabled={!interventions.recharge_pit.enabled}
                    value={interventions.recharge_pit.count}
                    onChange={(e) =>
                      updateIntervention("recharge_pit", {
                        count: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                  <span>{am.interventions?.recharge_pit_unit || "pits"}</span>
                </div>
              </div>

              <div className="intervention-item">
                <label className="intervention-check">
                  <input
                    type="checkbox"
                    checked={interventions.rooftop.enabled}
                    onChange={(e) =>
                      updateIntervention("rooftop", { enabled: e.target.checked })
                    }
                  />
                  <span>
                    <strong>{am.interventions?.rooftop || "Rooftop Rainwater Harvesting"}</strong>
                    <small className="sub-code">
                      {am.interventions?.rooftop_sub || "80% capture on school/house roofs"}
                    </small>
                  </span>
                </label>
                <div className="intervention-qty">
                  <input
                    type="number"
                    min={0}
                    max={500000}
                    step={250}
                    disabled={!interventions.rooftop.enabled}
                    value={interventions.rooftop.roofSqm}
                    onChange={(e) =>
                      updateIntervention("rooftop", {
                        roofSqm: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                  <span>m²</span>
                </div>
              </div>

              <div className="intervention-item">
                <label className="intervention-check">
                  <input
                    type="checkbox"
                    checked={interventions.drip_irrigation.enabled}
                    onChange={(e) =>
                      updateIntervention("drip_irrigation", { enabled: e.target.checked })
                    }
                  />
                  <span>
                    <strong>
                      {am.interventions?.drip || "Drip / Sprinkler Micro-Irrigation"}
                    </strong>
                    <small className="sub-code">
                      {am.interventions?.drip_sub ||
                        "Cuts crop demand by 30–48% on covered area"}
                    </small>
                  </span>
                </label>
                <div className="intervention-qty">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    disabled={!interventions.drip_irrigation.enabled}
                    value={interventions.drip_irrigation.coveragePct}
                    onChange={(e) =>
                      updateIntervention("drip_irrigation", {
                        coveragePct: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                  />
                  <span>{am.interventions?.drip_unit || "% area"}</span>
                </div>
              </div>

              <div className="intervention-item">
                <label className="intervention-check">
                  <input
                    type="checkbox"
                    checked={interventions.crop_switching.enabled}
                    onChange={(e) =>
                      updateIntervention("crop_switching", { enabled: e.target.checked })
                    }
                  />
                  <span>
                    <strong>
                      {am.interventions?.crop_switch ||
                        "Crop Switching (High-Water → Millets/Pulses)"}
                    </strong>
                    <small className="sub-code">
                      {am.interventions?.crop_switch_sub ||
                        "Shifts Sugarcane/Paddy/Cotton to low-water crops"}
                    </small>
                  </span>
                </label>
                <div className="intervention-qty">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    disabled={!interventions.crop_switching.enabled}
                    value={interventions.crop_switching.shiftPct}
                    onChange={(e) =>
                      updateIntervention("crop_switching", {
                        shiftPct: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                  />
                  <span>{am.interventions?.crop_switch_unit || "% shift"}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: TRANSPARENT WATER BUDGET & OUTPUTS 2..8 */}
        <div className="action-results-col">
          <div
            className={`card feasibility-banner feas-${
              feas.status === "feasible"
                ? "safe"
                : feas.status === "conditional"
                ? "watch"
                : "critical"
            }`}
          >
            <div className="feas-head">
              {feas.status === "feasible" ? (
                <CheckCircle2 size={22} />
              ) : feas.status === "conditional" ? (
                <AlertTriangle size={22} />
              ) : (
                <XCircle size={22} />
              )}
              <div>
                <strong>{feasLabelLocal}</strong>
                <p>{feasSummaryLocal}</p>
              </div>
            </div>

            <div className="impact-dual-grid">
              <div className="impact-stat-box">
                <span className="metric-label">
                  {am.capturedLabel || "Rainwater Captured (Supply Added)"}
                </span>
                <strong>{fmtM3(brk.waterCapturedM3)}</strong>
                <span className="metric-sub">{fmtLitresReadable(brk.waterCapturedLitres)}</span>
              </div>
              <div className="impact-stat-box">
                <span className="metric-label">
                  {am.savedLabel || "Demand & Pumping Saved"}
                </span>
                <strong>{fmtM3(brk.waterSavedM3)}</strong>
                <span className="metric-sub">{fmtLitresReadable(brk.waterSavedLitres)}</span>
              </div>
              <div className="impact-stat-box">
                <span className="metric-label">
                  {am.proposedBalanceLabel || "Proposed Seasonal Balance"}
                </span>
                <strong>{fmtSignedM3(prop.seasonalBalanceM3)}</strong>
                <span className="metric-sub">{fmtLitresReadable(prop.seasonalBalanceLitres)}</span>
              </div>
            </div>
          </div>

          <div className="card">
            <h3>
              {am.eqTitle || "Seasonal Water-Budget Equation: Current vs Proposed Plan"}
            </h3>
            <div className="equation-formula-bar">
              <code>
                {am.eqFormula ||
                  "Expected Recharge + Captured Rainwater − Crop Water Demand − Estimated Pumping = Seasonal Balance"}
              </code>
            </div>

            <div className="table-wrap">
              <table className="rankings-table budget-compare-table">
                <thead>
                  <tr>
                    <th>{am.colComponent || "Water-Budget Component"}</th>
                    <th>{am.colCurrent || "Current Plan"}</th>
                    <th>{am.colProposed || "Proposed Plan"}</th>
                    <th>{am.colImpact || "Net Impact (m³ & Litres)"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <strong>{am.rowRecharge || "+ Expected Natural Recharge"}</strong>
                      <div className="sub-code">
                        {budget.areaHa} ha × {activeScen.scenarioRainMm} mm ×{" "}
                        {budget.assumptions.infiltrationPct}%
                      </div>
                    </td>
                    <td>{fmtM3(curr.expectedRechargeM3)}</td>
                    <td>{fmtM3(prop.expectedRechargeM3)}</td>
                    <td className="sub-code">{am.naturalBaseline || "0 m³ (Natural baseline)"}</td>
                  </tr>
                  <tr>
                    <td>
                      <strong>{am.rowCaptured || "+ Captured Rainwater"}</strong>
                      <div className="sub-code">
                        {am.rowCapturedSub || "Ponds + Check Dams + Pits + Rooftops"}
                      </div>
                    </td>
                    <td>{fmtM3(curr.capturedRainwaterM3)}</td>
                    <td className="delta-good">{fmtM3(prop.capturedRainwaterM3)}</td>
                    <td className="delta-good">
                      +{fmtM3(brk.waterCapturedM3)}
                      <div className="sub-code">+{fmtLitresReadable(brk.waterCapturedLitres)}</div>
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>{am.rowCropDemand || "− Crop Irrigation Demand"}</strong>
                      <div className="sub-code">
                        {am.rowCropDemandSub || "Net irrigation need after effective rain"}
                      </div>
                    </td>
                    <td>{fmtM3(curr.cropWaterDemandM3)}</td>
                    <td>{fmtM3(prop.cropWaterDemandM3)}</td>
                    <td className="delta-good">
                      −{fmtM3(curr.cropWaterDemandM3 - prop.cropWaterDemandM3)}
                      <div className="sub-code">
                        {fmtLitresReadable(
                          (curr.cropWaterDemandM3 - prop.cropWaterDemandM3) * 1000
                        )}
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>{am.rowPumping || "− Estimated Borewell Pumping"}</strong>
                      <div className="sub-code">
                        {budget.numBorewells} ×{" "}
                        {budget.dailyLitresPerWell.toLocaleString("en-IN")} L/d ×{" "}
                        {budget.seasonDays}d
                      </div>
                    </td>
                    <td>{fmtM3(curr.estimatedPumpingM3)}</td>
                    <td>{fmtM3(prop.estimatedPumpingM3)}</td>
                    <td className="delta-good">
                      −{fmtM3(brk.pumpingSavedM3)}
                      <div className="sub-code">{fmtLitresReadable(brk.pumpingSavedM3 * 1000)}</div>
                    </td>
                  </tr>
                  <tr className="budget-total-row">
                    <td>
                      <strong>{am.rowBalance || "= Seasonal Water Balance"}</strong>
                    </td>
                    <td className={curr.seasonalBalanceM3 >= 0 ? "delta-good" : "delta-bad"}>
                      <strong>{fmtSignedM3(curr.seasonalBalanceM3)}</strong>
                      <div className="sub-code">{fmtLitresReadable(curr.seasonalBalanceLitres)}</div>
                    </td>
                    <td className={prop.seasonalBalanceM3 >= 0 ? "delta-good" : "delta-bad"}>
                      <strong>{fmtSignedM3(prop.seasonalBalanceM3)}</strong>
                      <div className="sub-code">{fmtLitresReadable(prop.seasonalBalanceLitres)}</div>
                    </td>
                    <td className="delta-good">
                      <strong>+{fmtM3(brk.totalNetImprovementM3)}</strong>
                      <div className="sub-code">
                        +{fmtLitresReadable(brk.totalNetImprovementLitres)}
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="scenario-title-row" style={{ marginBottom: "0.65rem" }}>
              <Droplets size={18} className="accent-icon" />
              <h3>
                {am.top3Title ||
                  "Top 3 Recommended Panchayat Actions (Ranked by Water Gain)"}
              </h3>
            </div>
            <div className="top-actions-list">
              {budget.topThreeActions.map((act) => (
                <div key={act.id} className="top-action-card">
                  <div className="top-action-head">
                    <span className="action-rank-badge">#{act.rank}</span>
                    <strong>{localizeActionTitle(act)}</strong>
                    <span className="action-impact-pill">
                      {fmtM3(act.impactM3)} · {(act.impactLitres / 1e5).toFixed(1)} Lakh L
                    </span>
                  </div>
                  <p className="crop-note">{localizeActionDetail(act)}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="scenario-title-row" style={{ marginBottom: "0.55rem" }}>
              <Sprout size={18} className="accent-icon" />
              <h3>{am.cropShiftTitle || "Recommended Crop-Area Reallocation"}</h3>
            </div>
            {budget.recommendedCropChanges.length === 0 ? (
              <p className="muted-text">
                {am.cropShiftEmpty ||
                  "Current crop mix already avoids water-intensive sugarcane, paddy, and cotton."}
              </p>
            ) : (
              <div className="crop-shifts-list">
                {budget.recommendedCropChanges.map((cs) => {
                  const areaConverted = fromHectares(cs.shiftedHa, areaUnit);
                  const savedM3 = Math.round(cs.shiftedHa * cs.waterSavedPerHaM3 * 0.6);
                  const fromName = localizeCropLabel(cs.fromCropId, cs.fromCropLabel);
                  const toName = localizeCropLabel("millets_pulses", cs.toCropLabel);
                  return (
                    <div key={cs.fromCropId} className="crop-shift-row">
                      <div>
                        <strong>
                          {formatMessage(
                            am.cropShiftRow || "Shift {area} {unit} of {from} → {to}",
                            {
                              area: areaConverted.toFixed(1),
                              unit: unitLocalLabel,
                              from: fromName,
                              to: toName,
                            }
                          )}
                        </strong>
                      </div>
                      <span className="delta-good">
                        {formatMessage(am.savesApprox || "Saves ~{m3} ({lakhL} Lakh L)", {
                          m3: fmtM3(savedM3),
                          lakhL: ((savedM3 * 1000) / 1e5).toFixed(1),
                        })}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* BALANCED BOTTOM TWO-COLUMN ANALYTICS & GOVERNANCE GRID */}
      <div className="action-bottom-grid no-print">
        <div className="action-bottom-col">
          <FairShareQuotaCard budget={budget} t={t} />

          <div className="card">
            <h3>
              {am.stressTableTitle ||
                "Resilience Stress-Test Across Normal & Drought Scenarios"}
            </h3>
            <div className="table-wrap" style={{ marginTop: "0.55rem" }}>
              <table className="rankings-table">
                <thead>
                  <tr>
                    <th>{am.colScen || "Rainfall Scenario"}</th>
                    <th>{am.colRain || "Rain (mm)"}</th>
                    <th>{am.colCurrBal || "Current Balance"}</th>
                    <th>{am.colPropBal || "Proposed Balance"}</th>
                    <th>{am.colFeas || "Plan Feasibility"}</th>
                  </tr>
                </thead>
                <tbody>
                  {budget.scenarioComparison.map((sc) => (
                    <tr
                      key={sc.scenarioKey}
                      className={sc.scenarioKey === scenario ? "active-scen-row" : ""}
                    >
                      <td>
                        <strong>{localizeScenLabel(sc.scenarioKey, sc.scenarioLabel)}</strong>
                      </td>
                      <td>{sc.scenarioRainMm} mm</td>
                      <td
                        className={sc.current.seasonalBalanceM3 >= 0 ? "delta-good" : "delta-bad"}
                      >
                        {fmtSignedM3(sc.current.seasonalBalanceM3)}
                      </td>
                      <td
                        className={sc.proposed.seasonalBalanceM3 >= 0 ? "delta-good" : "delta-bad"}
                      >
                        <strong>{fmtSignedM3(sc.proposed.seasonalBalanceM3)}</strong>
                      </td>
                      <td>
                        <span
                          className={`crop-pill ${
                            sc.proposed.feasibility.status === "feasible"
                              ? "pill-ok"
                              : sc.proposed.feasibility.status === "conditional"
                              ? "pill-warn"
                              : "pill-bad"
                          }`}
                        >
                          {sc.proposed.feasibility.status === "feasible"
                            ? am.pillFeasible || "Feasible"
                            : sc.proposed.feasibility.status === "conditional"
                            ? am.pillConditional || "Conditional"
                            : am.pillDeficit || "Deficit"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card disclaimer-cta-card">
            <div className="planning-disclaimer">
              <ShieldAlert size={18} className="accent-icon" style={{ flexShrink: 0 }} />
              <p>
                <strong>{am.disclaimerTitle || "Planning Estimate Disclaimer:"}</strong>{" "}
                {am.disclaimerBody ||
                  "This seasonal water budget is a deterministic planning estimate derived from block-median public CGWB/State well series, NASA POWER gridded climate normals, and standard GEC-2015 / FAO crop-water coefficients. It is not a site-specific hydrogeological survey or borewell yield guarantee."}
              </p>
            </div>

            <button
              type="button"
              className="btn-primary btn-generate-plan"
              onClick={handleGeneratePlan}
            >
              <FileCheck2 size={18} />
              <span>
                {am.generateBtn ||
                  "Generate Panchayat Action Plan (1-Page Printable PDF & WhatsApp)"}
              </span>
            </button>
          </div>
        </div>

        <div className="action-bottom-col">
          <IncomePerDropCard
            budget={budget}
            forecast={forecast}
            localizeActionTitle={localizeActionTitle}
            t={t}
          />
        </div>
      </div>

      {/* GENERATED ONE-PAGE PRINTABLE PANCHAYAT ACTION PLAN & LOCALIZED WHATSAPP ADVISORY */}
      {planGenerated && forecast && (
        <div ref={planSheetRef} className="card generated-plan-sheet">
          <div className="section-head-split no-print">
            <div className="scenario-title-row">
              <FileCheck2 size={20} className="accent-icon" />
              <div>
                <h3>{am.sheetTitle || "Generated Panchayat Seasonal Water Action Plan"}</h3>
                <p className="muted-text">
                  {am.sheetSubtitle ||
                    "Ready for 1-page Gram Sabha / Panchayat printout and localized WhatsApp sharing"}
                </p>
              </div>
            </div>
            <div className="bulletin-btns">
              <button type="button" className="btn-primary" onClick={() => window.print()}>
                <Printer size={15} />
                <span>{am.printBtn || "Print / Save 1-Page PDF"}</span>
              </button>
              <button type="button" className="btn-action-compact" onClick={handleCopyPlanLink}>
                {copiedLink ? <Check size={14} /> : <Link2 size={14} />}
                <span>
                  {copiedLink
                    ? am.copiedLink || "Link Copied!"
                    : am.copyLinkBtn || "Copy Verifiable Link"}
                </span>
              </button>
              <button type="button" className="btn-action-compact" onClick={handleCopyWa}>
                {copiedWa ? <Check size={14} /> : <Copy size={14} />}
                <span>
                  {copiedWa
                    ? am.copiedWa || "Copied!"
                    : am.copyWaBtn || "Copy WhatsApp Text"}
                </span>
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(whatsappText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-wa"
              >
                {am.shareWaBtn || "Share on WhatsApp"}
              </a>
            </div>
          </div>

          <div className="printable-advisory-body executive-report">
            {/* EXECUTIVE MASTHEAD */}
            <div className="report-masthead-bar">
              <div>
                <span className="report-eyebrow">
                  {t.report?.panchayatEyebrow ||
                    "WELLCAST INDIA v4 · GRAM PANCHAYAT WATER SECURITY & ACTION DOSSIER"}
                </span>
                <h2>
                  {formatMessage(
                    am.printHeading ||
                      "WellCast Panchayat Water Action Plan — {block} ({district}, {state})",
                    {
                      block: forecast.block_name,
                      district: forecast.district,
                      state: forecast.state,
                    }
                  )}
                </h2>
                <p className="report-meta-line">
                  <strong>{forecast.block_id}</strong> ·{" "}
                  {localizeScenLabel(activeScen.scenarioKey, activeScen.scenarioLabel)} (
                  {activeScen.scenarioRainMm} mm) · {budget.areaHa} ha ({budget.numBorewells}{" "}
                  {am.wellsLabel || "Wells"}) · {t.report?.generatedOn || "Generated"}:{" "}
                  <strong>{new Date().toISOString().slice(0, 10)}</strong> ·{" "}
                  <code>{verifyCode}</code>
                </p>
              </div>
              <RiskBadge
                riskClass={forecast.risk_class}
                label={t.riskClasses?.[forecast.risk_class] || forecast.risk_class}
                size="md"
              />
            </div>

            {/* EXECUTIVE 4-KPI SUMMARY */}
            <div className="report-kpi-grid-4">
              <div className="report-kpi-box">
                <span>{t.forecastCard?.predictedDepth || "Forecast Depth"}</span>
                <strong>
                  {forecast.predicted_depth_mbgl != null
                    ? `${forecast.predicted_depth_mbgl.toFixed(2)} m (${Math.round(
                        forecast.predicted_depth_mbgl * 3.28084
                      )} ft)`
                    : "N/A"}
                </strong>
                <small>
                  80%: {forecast.lower_bound?.toFixed(1) ?? "—"}–
                  {forecast.upper_bound?.toFixed(1) ?? "—"} m
                </small>
              </div>
              <div className="report-kpi-box">
                <span>{am.colCurrBal || "Current Seasonal Balance"}</span>
                <strong className={curr.seasonalBalanceM3 >= 0 ? "delta-good" : "delta-bad"}>
                  {fmtSignedM3(curr.seasonalBalanceM3)}
                </strong>
                <small>{fmtLitresReadable(curr.seasonalBalanceLitres)}</small>
              </div>
              <div className="report-kpi-box">
                <span>{am.colPropBal || "Proposed Seasonal Balance"}</span>
                <strong className={prop.seasonalBalanceM3 >= 0 ? "delta-good" : "delta-bad"}>
                  {fmtSignedM3(prop.seasonalBalanceM3)}
                </strong>
                <small>{feasLabelLocal}</small>
              </div>
              <div className="report-kpi-box report-kpi-highlight">
                <span>{am.colImpact || "Total Net Water Gain"}</span>
                <strong className="delta-good">+{fmtM3(brk.totalNetImprovementM3)}</strong>
                <small>{fmtLitresReadable(brk.totalNetImprovementLitres)}</small>
              </div>
            </div>

            {/* SECTION 1: GROUNDWATER PROVENANCE & TELEMETRY */}
            <div className="report-section-block">
              <h4 className="report-sec-title">
                {am.printSec1 || "1. Groundwater Forecast, Telemetry & Data Provenance"}
              </h4>
              <div className="report-meta-grid-2">
                <div>
                  <strong>{prov.latestObs || "Latest Well Observation"}:</strong> {latestObsDate}{" "}
                  (
                  {isHistoricalArchive
                    ? prov.archiveBadge || "Historical NWIC Archive Snapshot"
                    : prov.currentBadge || "Current 2025–26 Monitoring Feed"}
                  )
                </div>
                <div>
                  <strong>{prov.targetSeason || "Target Forecast Season"}:</strong>{" "}
                  {forecast.forecast_season} ·{" "}
                  <strong>{prov.modelRefreshed || "Model Refreshed"}:</strong> {modelRefreshDate}
                </div>
                <div>
                  <strong>{am.normalAndInfil ? (am.scenarioRainLabel || "Monsoon Rain") : "Monsoon Rain"}:</strong>{" "}
                  {activeScen.scenarioRainMm} mm ({Math.round(budget.normalMonsoonMm)} mm normal ·{" "}
                  {budget.assumptions.infiltrationPct}% infiltration)
                </div>
                <div>
                  <strong>{am.waVerdict || "Feasibility Verdict"}:</strong> {feasSummaryLocal}
                </div>
              </div>
            </div>

            {/* SECTION 2: SEASONAL WATER-BUDGET BALANCE SHEET */}
            <div className="report-section-block">
              <h4 className="report-sec-title">
                {am.eqTitle || "2. Seasonal Water-Budget Accounting Sheet (Current vs. Proposed)"}
              </h4>
              <table className="rankings-table report-table">
                <thead>
                  <tr>
                    <th>{am.colComponent || "Water-Budget Component"}</th>
                    <th>{am.colCurrent || "Current Plan"}</th>
                    <th>{am.colProposed || "Proposed Plan"}</th>
                    <th>{am.colImpact || "Net Impact (m³ & Litres)"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{am.rowRecharge || "+ Expected Natural Recharge"}</td>
                    <td>{fmtM3(curr.expectedRechargeM3)}</td>
                    <td>{fmtM3(prop.expectedRechargeM3)}</td>
                    <td>{am.naturalBaseline || "0 m³ (Natural baseline)"}</td>
                  </tr>
                  <tr>
                    <td>{am.rowCaptured || "+ Captured Rainwater (Supply Interventions)"}</td>
                    <td>{fmtM3(curr.capturedRainwaterM3)}</td>
                    <td className="delta-good">{fmtM3(prop.capturedRainwaterM3)}</td>
                    <td className="delta-good">
                      +{fmtM3(brk.waterCapturedM3)} ({(brk.waterCapturedLitres / 1e5).toFixed(1)} Lakh L)
                    </td>
                  </tr>
                  <tr>
                    <td>{am.rowCropDemand || "− Crop Irrigation Demand"}</td>
                    <td>{fmtM3(curr.cropWaterDemandM3)}</td>
                    <td>{fmtM3(prop.cropWaterDemandM3)}</td>
                    <td className="delta-good">
                      −{fmtM3(curr.cropWaterDemandM3 - prop.cropWaterDemandM3)}
                    </td>
                  </tr>
                  <tr>
                    <td>{am.rowPumping || "− Estimated Borewell Pumping"}</td>
                    <td>{fmtM3(curr.estimatedPumpingM3)}</td>
                    <td>{fmtM3(prop.estimatedPumpingM3)}</td>
                    <td className="delta-good">−{fmtM3(brk.pumpingSavedM3)}</td>
                  </tr>
                  <tr className="budget-total-row">
                    <td>
                      <strong>{am.rowBalance || "= Net Seasonal Water Balance"}</strong>
                    </td>
                    <td className={curr.seasonalBalanceM3 >= 0 ? "delta-good" : "delta-bad"}>
                      <strong>{fmtSignedM3(curr.seasonalBalanceM3)}</strong>
                    </td>
                    <td className={prop.seasonalBalanceM3 >= 0 ? "delta-good" : "delta-bad"}>
                      <strong>{fmtSignedM3(prop.seasonalBalanceM3)}</strong>
                    </td>
                    <td className="delta-good">
                      <strong>+{fmtM3(brk.totalNetImprovementM3)}</strong> (
                      {fmtLitresReadable(brk.totalNetImprovementLitres)})
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* SECTION 3: PRIORITIZED WORKS ROADMAP & SCHEME CONVERGENCE */}
            <div className="report-section-block">
              <h4 className="report-sec-title">
                {am.printSec3 || "3. Prioritized Panchayat Actions, Scheme Convergence & Crop Shifts"}
              </h4>
              <table className="rankings-table report-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{am.top3Title || "Recommended Action"}</th>
                    <th>{am.colImpact || "Water Gain"}</th>
                    <th>{t.schemes?.title || "Government Funding Scheme"}</th>
                  </tr>
                </thead>
                <tbody>
                  {budget.topThreeActions.map((a) => {
                    const meta = ACTION_SCHEME_MAP[a.id];
                    const sName = t.schemes?.names?.[a.id] || meta?.defaultName || "";
                    return (
                      <tr key={a.id}>
                        <td>
                          <strong>#{a.rank}</strong>
                        </td>
                        <td>
                          <strong>{localizeActionTitle(a)}</strong>
                          <div className="sub-code">{localizeActionDetail(a)}</div>
                        </td>
                        <td className="delta-good">
                          <strong>{fmtM3(a.impactM3)}</strong>
                          <div className="sub-code">{(a.impactLitres / 1e5).toFixed(1)} Lakh L</div>
                        </td>
                        <td>
                          {meta && <span className="scheme-code-badge">{meta.code}</span>}{" "}
                          <span>{sName}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {budget.recommendedCropChanges.length > 0 && (
                <div className="report-inline-shifts">
                  <strong>{am.cropShiftTitle || "Recommended Crop-Area Reallocation"}:</strong>{" "}
                  {budget.recommendedCropChanges
                    .map((cs) => {
                      const areaC = fromHectares(cs.shiftedHa, areaUnit);
                      return formatMessage(
                        am.cropShiftRow || "Shift {area} {unit} of {from} → {to}",
                        {
                          area: areaC.toFixed(1),
                          unit: unitLocalLabel,
                          from: localizeCropLabel(cs.fromCropId, cs.fromCropLabel),
                          to: localizeCropLabel("millets_pulses", cs.toCropLabel),
                        }
                      );
                    })
                    .join(" · ")}
                </div>
              )}
            </div>

            {/* SECTION 4: FAIR-SHARE QUOTA & INCOME PER DROP */}
            <div className="print-grid-2 report-section-block">
              <div className="print-box">
                <h4>
                  {t.report?.secQuotaIncome || "4A. Fair-Share Household Water Quota"} (JJM 55 LPCD)
                </h4>
                <p className="sub-code" style={{ marginBottom: "0.35rem" }}>
                  {t.fairQuota?.envReserve || "Baseflow Reserve"}:{" "}
                  <strong>{reportQuota.envReserveM3.toLocaleString("en-IN")} m³</strong> ·{" "}
                  {t.fairQuota?.irrigationPool || "Irrigation Pool"}:{" "}
                  <strong>{reportQuota.irrigationPoolM3.toLocaleString("en-IN")} m³</strong>
                </p>
                <table className="rankings-table report-table">
                  <thead>
                    <tr>
                      <th>{t.fairQuota?.colHolding || "Class"}</th>
                      <th>{t.fairQuota?.colFamilies || "HH"}</th>
                      <th>{t.fairQuota?.colSeasonalQuota || "Quota/HH"}</th>
                      <th>{t.fairQuota?.colPumpTime || "Pump/Day"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportQuota.classes.map((c) => {
                      const lblMap = {
                        marginal: t.fairQuota?.classMarginal || "Marginal",
                        small: t.fairQuota?.classSmall || "Small",
                        medium: t.fairQuota?.classMedium || "Medium",
                        large: t.fairQuota?.classLarge || "Large",
                      };
                      return (
                        <tr key={c.id}>
                          <td>
                            {lblMap[c.id]} ({c.rangeLabel})
                          </td>
                          <td>{c.count}</td>
                          <td>
                            <strong>{c.perHouseholdM3.toLocaleString("en-IN")} m³</strong>
                          </td>
                          <td>
                            {Math.floor(c.pumpMinutesPerDay / 60)}h {c.pumpMinutesPerDay % 60}m
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="print-box">
                <h4>
                  {t.report?.topCropsMsp || "4B. Water Productivity (₹ per 1,000 L at MSP)"}
                </h4>
                <p className="sub-code" style={{ marginBottom: "0.35rem" }}>
                  {t.incomePerDrop?.kpiCurrProd || "Current"}:{" "}
                  <strong>₹{reportCropShiftEcon.baseRupeesPerKL}/kL</strong> →{" "}
                  {t.incomePerDrop?.kpiPropProd || "Proposed"}:{" "}
                  <strong className="delta-good">
                    ₹{reportCropShiftEcon.proposedRupeesPerKL}/kL
                  </strong>
                </p>
                <table className="rankings-table report-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>{t.incomePerDrop?.colCrop || "Crop"}</th>
                      <th>{t.incomePerDrop?.colIrr || "Need"}</th>
                      <th>{t.incomePerDrop?.colPerKL || "₹ / 1,000 L"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportIncomeRank.rows.slice(0, 4).map((r) => (
                      <tr key={r.id}>
                        <td>{r.rank}</td>
                        <td>
                          <strong>{t.incomePerDrop?.crops?.[r.id] || r.id}</strong>
                        </td>
                        <td>{r.irrigationMm} mm</td>
                        <td className="delta-good">
                          <strong>₹{r.rupeesPerKL.toFixed(1)}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* SECTION 5: 4-SCENARIO DROUGHT STRESS-TEST */}
            <div className="report-section-block">
              <h4 className="report-sec-title">
                {am.stressTableTitle || "5. Resilience Stress-Test Across Normal & Drought Scenarios"}
              </h4>
              <table className="rankings-table report-table">
                <thead>
                  <tr>
                    <th>{am.colScen || "Rainfall Scenario"}</th>
                    <th>{am.colRain || "Rain (mm)"}</th>
                    <th>{am.colCurrBal || "Current Balance"}</th>
                    <th>{am.colPropBal || "Proposed Balance"}</th>
                    <th>{am.colFeas || "Feasibility"}</th>
                  </tr>
                </thead>
                <tbody>
                  {budget.scenarioComparison.map((sc) => (
                    <tr
                      key={sc.scenarioKey}
                      className={sc.scenarioKey === scenario ? "active-scen-row" : ""}
                    >
                      <td>
                        <strong>{localizeScenLabel(sc.scenarioKey, sc.scenarioLabel)}</strong>
                      </td>
                      <td>{sc.scenarioRainMm} mm</td>
                      <td
                        className={sc.current.seasonalBalanceM3 >= 0 ? "delta-good" : "delta-bad"}
                      >
                        {fmtSignedM3(sc.current.seasonalBalanceM3)}
                      </td>
                      <td
                        className={sc.proposed.seasonalBalanceM3 >= 0 ? "delta-good" : "delta-bad"}
                      >
                        <strong>{fmtSignedM3(sc.proposed.seasonalBalanceM3)}</strong>
                      </td>
                      <td>
                        {sc.proposed.feasibility.status === "feasible"
                          ? am.pillFeasible || "Feasible"
                          : sc.proposed.feasibility.status === "conditional"
                          ? am.pillConditional || "Conditional"
                          : am.pillDeficit || "Deficit"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* SECTION 6: QR VERIFICATION, ASSUMPTIONS & GRAM SABHA SIGN-OFF */}
            <div className="qr-verify-box">
              {qrSvgMarkup && (
                <div
                  className="qr-svg-wrap"
                  aria-label={am.qrAria || "QR code linking to verifiable online Panchayat plan"}
                  dangerouslySetInnerHTML={{ __html: qrSvgMarkup }}
                />
              )}
              <div className="qr-verify-meta">
                <div>
                  <strong>{am.verifyCodeLabel || "Verification Seal"}:</strong>{" "}
                  <code className="verify-code-chip">{verifyCode}</code>
                </div>
                <p>
                  {am.qrVerifyDesc ||
                    "Scan QR to reopen this exact Panchayat plan live on WellCast and verify that inputs, forecast bounds, and timestamps match this printout."}
                </p>
              </div>
            </div>

            <div className="report-signoff-row">
              <div>
                <div className="signoff-line" />
                <span>{t.report?.signOffPrepared || "Gram Sevak / Panchayat Secretary"}</span>
              </div>
              <div>
                <div className="signoff-line" />
                <span>{t.report?.signOffSarpanch || "Sarpanch / Water Committee Chair"}</span>
              </div>
              <div>
                <div className="signoff-line" />
                <span>{t.report?.signOffOfficer || "Block Agriculture / BDO Officer"}</span>
              </div>
            </div>

            <div className="print-assumptions-foot">
              {formatMessage(
                am.printAssumptions ||
                  "Explicit Planning Assumptions & Disclaimer: Natural infiltration {infil}% of monsoon rain; effective crop green-water cap {green}%; {wells} wells pumping {daily} L/day over {days} days.",
                {
                  infil: budget.assumptions.infiltrationPct,
                  green: budget.assumptions.effectiveGreenRainCapPct,
                  wells: budget.numBorewells,
                  daily: budget.dailyLitresPerWell.toLocaleString("en-IN"),
                  days: budget.assumptions.seasonPumpingDays,
                }
              )}{" "}
              ·{" "}
              {am.disclaimerBody ||
                "Deterministic planning estimate; not a site-specific hydrogeological guarantee."}{" "}
              ({lang.toUpperCase()})
            </div>
          </div>

          <div className="no-print" style={{ marginTop: "0.75rem" }}>
            <strong style={{ fontSize: "0.82rem" }}>
              {am.waPreviewLabel || "Localized WhatsApp Message Preview:"}
            </strong>
            <pre className="bulletin-preview">{whatsappText}</pre>
          </div>
        </div>
      )}
    </section>
  );
}
