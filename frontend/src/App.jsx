import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Droplets,
  Map as MapIcon,
  BarChart3,
  Scale,
  ClipboardList,
  Info,
  RefreshCw,
  Globe,
  ChevronDown,
  WifiOff,
} from "lucide-react";
import {
  clearApiCache,
  fetchBlocks,
  fetchForecast,
  fetchHealth,
  fetchHistory,
  fetchIndiaStatesGeoJson,
  fetchNearestBlock,
  fetchRankings,
  fetchStateBlocksGeoJson,
  fetchStatesSummary,
  isUsingFallbackCache,
  subscribeFallbackStatus,
} from "./api/wellcastApi";
import {
  formatMessage,
  getDictionary,
  getInitialLanguage,
  getLanguageMeta,
  LANGUAGES,
  persistLanguage,
} from "./i18n";
import BlockSelector from "./components/BlockSelector";
import MapView from "./components/MapView";
import RiskBadge from "./components/RiskBadge";
import ScenarioSlider from "./components/ScenarioSlider";
import ForecastChart from "./components/ForecastChart";
import AdvicePanel from "./components/AdvicePanel";
import AquiferScorecard from "./components/AquiferScorecard";
import AquiferTankCard from "./components/AquiferTankCard";
import ForecastExplainabilityCard from "./components/ForecastExplainabilityCard";
import CropAdvisor from "./components/CropAdvisor";
import WellAndRechargeSimulator from "./components/WellAndRechargeSimulator";
import WhatsAppBulletinCard from "./components/WhatsAppBulletinCard";
import CommunityWellReportCard from "./components/CommunityWellReportCard";
import ActionModeView from "./components/ActionModeView";
import CompareView from "./components/CompareView";
import PlannerView from "./components/PlannerView";
import DataLimitationsModal from "./components/DataLimitationsModal";
import { readDeepLink } from "./utils/planShare";

function gradeFromScore(score) {
  if (score <= 20) return "A";
  if (score <= 36) return "B";
  if (score <= 58) return "C";
  if (score <= 78) return "D";
  return "F";
}

export default function App() {
  const initialDeepLink = useMemo(
    () => readDeepLink(typeof window !== "undefined" ? window.location.search : ""),
    []
  );

  const [lang, setLang] = useState(() => {
    if (
      initialDeepLink.lang &&
      LANGUAGES.some((l) => l.code === initialDeepLink.lang)
    ) {
      return initialDeepLink.lang;
    }
    return getInitialLanguage();
  });
  const [activeTab, setActiveTab] = useState(() => initialDeepLink.tab || "farmer"); // "farmer" | "action" | "compare" | "planner"
  const [scenario, setScenario] = useState(() => initialDeepLink.scenario || "normal");
  const [heatStress, setHeatStress] = useState(false);

  const [healthMeta, setHealthMeta] = useState(null);
  const [statesSummary, setStatesSummary] = useState([]);
  const [indiaStatesGeoJson, setIndiaStatesGeoJson] = useState(null);

  const [selectedStateCode, setSelectedStateCode] = useState(() =>
    initialDeepLink.block ? initialDeepLink.block.slice(0, 2) : "ALL"
  );
  const [stateBlocksGeoJson, setStateBlocksGeoJson] = useState(null);
  const [blocks, setBlocks] = useState([]);
  const [selectedDistrict, setSelectedDistrict] = useState("");
  const [selectedBlockId, setSelectedBlockId] = useState(
    () => initialDeepLink.block || ""
  );

  const [forecast, setForecast] = useState(null);
  const [history, setHistory] = useState(null);

  const [plannerStateCode, setPlannerStateCode] = useState("ALL");
  const [rankingsDoc, setRankingsDoc] = useState(null);

  const [loadingInit, setLoadingInit] = useState(true);
  const [locating, setLocating] = useState(false);
  const [apiError, setApiError] = useState(null);
  const [fallbackActive, setFallbackActive] = useState(() => isUsingFallbackCache());
  const [limitsOpen, setLimitsOpen] = useState(false);

  const t = useMemo(() => getDictionary(lang), [lang]);
  const langMeta = useMemo(() => getLanguageMeta(lang), [lang]);

  useEffect(() => subscribeFallbackStatus(setFallbackActive), []);

  useEffect(() => {
    persistLanguage(lang);
    if (typeof document !== "undefined") {
      document.documentElement.lang = lang;
      if (t.pageTitle) {
        document.title = t.pageTitle;
      }
    }
  }, [lang, t.pageTitle]);

  const sortedStatesForDropdown = useMemo(() => {
    return [...statesSummary].sort((a, b) => a.state.localeCompare(b.state));
  }, [statesSummary]);

  // Apply Compound Heatwave (+1.5°C) & Pumping Surge (+15%) stress overlay when toggled
  const effectiveForecast = useMemo(() => {
    if (!forecast || !heatStress || forecast.risk_class === "Insufficient Data") {
      return forecast;
    }
    const drawExtra = 0.45;
    const newPred = Number((forecast.predicted_depth_mbgl + drawExtra).toFixed(2));
    const newLow = Number((forecast.lower_bound + 0.25).toFixed(2));
    const newHigh = Number((forecast.upper_bound + 0.6).toFixed(2));
    const newYoy = Number(((forecast.predicted_yoy_change_mbgl || 0) + drawExtra).toFixed(2));
    const newScore = Math.min(99.5, Number(((forecast.risk_score || 0) + 8.5).toFixed(1)));
    let newClass = forecast.risk_class;
    if (newScore >= 68.0) newClass = "Critical";
    else if (newScore >= 36.0 && newClass === "Safe") newClass = "Watch";

    const extraDriver = {
      label: t.scenario?.heatStressDriverLabel || "Simulated +1.5°C Heatwave & Pumping Surge",
      value_text: t.scenario?.heatStressDriverValue || "+0.45 m compound ET & borewell drawdown",
      direction: "stress",
      strength_pct: 88,
    };
    return {
      ...forecast,
      predicted_depth_mbgl: newPred,
      lower_bound: newLow,
      upper_bound: newHigh,
      predicted_yoy_change_mbgl: newYoy,
      risk_score: newScore,
      risk_class: newClass,
      resilience_grade: gradeFromScore(newScore),
      peak_temp_max_c: forecast.peak_temp_max_c != null ? forecast.peak_temp_max_c + 1.5 : null,
      top_drivers: [extraDriver, ...(forecast.top_drivers || []).slice(0, 3)],
    };
  }, [forecast, heatStress, t]);

  const loadInitialData = useCallback(async () => {
    setLoadingInit(true);
    setApiError(null);
    try {
      const [meta, stDoc, indiaGj, mhBlocks] = await Promise.all([
        fetchHealth(),
        fetchStatesSummary("normal"),
        fetchIndiaStatesGeoJson().catch(() => null),
        fetchBlocks("MH", "normal"),
      ]);
      setHealthMeta(meta);
      setStatesSummary(stDoc.states || []);
      if (indiaGj) setIndiaStatesGeoJson(indiaGj);

      const mhList = mhBlocks.blocks || [];
      setBlocks((prev) => (prev.length > 0 ? prev : mhList));
      // Prefer a block with a current 2025 observation (forecasting 2026-pre-monsoon) on initial load
      const seed =
        mhList.find((b) => b.block_id === "MH-NAG-002") ||
        mhList.find((b) => (b.current_obs_date || "") >= "2025-01-01") ||
        mhList.find((b) => b.block_name.toLowerCase() === "baramati") ||
        mhList.find((b) => b.risk_class === "Critical") ||
        mhList[0];
      if (seed) {
        setSelectedBlockId((prev) => prev || seed.block_id);
      }
    } catch (err) {
      setApiError(err.message ? { text: err.message } : { key: "apiLoadFailed" });
    } finally {
      setLoadingInit(false);
    }
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  useEffect(() => {
    let cancelled = false;
    fetchStatesSummary(scenario)
      .then((doc) => {
        if (!cancelled) setStatesSummary(doc.states || []);
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [scenario]);

  // Load state blocks GeoJSON & block list when user drills into a state OR opens Action Mode
  useEffect(() => {
    const targetSt =
      selectedStateCode !== "ALL"
        ? selectedStateCode
        : activeTab === "action"
          ? (selectedBlockId ? selectedBlockId.slice(0, 2) : "MH")
          : "ALL";
    if (targetSt === "ALL") return;
    let cancelled = false;
    Promise.all([
      selectedStateCode !== "ALL" ? fetchStateBlocksGeoJson(targetSt).catch(() => null) : Promise.resolve(null),
      fetchBlocks(targetSt, scenario),
    ])
      .then(([gj, blkDoc]) => {
        if (cancelled) return;
        if (gj) setStateBlocksGeoJson(gj);
        const list = blkDoc.blocks || [];
        setBlocks(list);
        if (list.length > 0 && !selectedBlockId.startsWith(targetSt + "-")) {
          const pick =
            list.find((b) => (b.current_obs_date || "") >= "2025-01-01" && b.risk_class !== "Insufficient Data") ||
            list.find((b) => b.risk_class !== "Insufficient Data") ||
            list[0];
          if (pick) setSelectedBlockId(pick.block_id);
        }
      })
      .catch((err) => {
        if (!cancelled) setApiError(err.message ? { text: err.message } : { key: "stateLoadFailed" });
      });
    return () => {
      cancelled = true;
    };
  }, [selectedStateCode, scenario, activeTab]);

  useEffect(() => {
    if (!selectedBlockId) return;
    let cancelled = false;
    fetchForecast(selectedBlockId, scenario)
      .then((f) => {
        if (!cancelled) setForecast(f);
      })
      .catch((err) => {
        if (!cancelled) setApiError(err.message ? { text: err.message } : { key: "forecastLoadFailed" });
      });
    return () => {
      cancelled = true;
    };
  }, [selectedBlockId, scenario]);

  useEffect(() => {
    if (!selectedBlockId) return;
    let cancelled = false;
    fetchHistory(selectedBlockId)
      .then((h) => {
        if (!cancelled) setHistory(h);
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [selectedBlockId]);

  useEffect(() => {
    if (activeTab !== "planner") return;
    let cancelled = false;
    fetchRankings(plannerStateCode, scenario, 400)
      .then((doc) => {
        if (!cancelled) setRankingsDoc(doc);
      })
      .catch((err) => {
        if (!cancelled) setApiError(err.message ? { text: err.message } : { key: "rankingsLoadFailed" });
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, plannerStateCode, scenario]);

  const handleSelectState = useCallback((stCode) => {
    setSelectedDistrict("");
    setSelectedStateCode(stCode);
  }, []);

  const handleLocateMe = useCallback(() => {
    if (!navigator.geolocation) {
      setApiError({ key: "geoUnsupported" });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await fetchNearestBlock(pos.coords.latitude, pos.coords.longitude, scenario);
          if (res?.block) {
            setSelectedDistrict("");
            setSelectedStateCode(res.block.state_code);
            setSelectedBlockId(res.block.block_id);
          }
        } catch (err) {
          setApiError(err.message ? { text: err.message } : { key: "locateFailed" });
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        setApiError({ key: "geoDenied" });
      },
      { timeout: 8000 }
    );
  }, [scenario]);

  const handleInspectFromPlanner = useCallback((blockId, stateCode, district) => {
    setSelectedStateCode(stateCode || blockId.slice(0, 2));
    setSelectedDistrict(district || "");
    setSelectedBlockId(blockId);
    setActiveTab("farmer");
  }, []);

  const modelRefreshDay = (
    effectiveForecast?.model_refreshed_at ||
    healthMeta?.model_refreshed_at ||
    healthMeta?.generated_at ||
    ""
  ).slice(0, 10) || "2026-12-09";

  return (
    <div className="app-shell">
      <header className="topbar no-print">
        <div className="brand-block">
          <div className="brand-logo">
            <Droplets size={22} aria-hidden="true" />
          </div>
          <div>
            <h1>{t.appTitle}</h1>
            <p className="brand-subtitle">{t.appSubtitle}</p>
          </div>
        </div>

        <nav className="topbar-controls" aria-label={t.primaryControlsLabel}>
          <div className="view-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "farmer"}
              className={`tab-btn ${activeTab === "farmer" ? "active" : ""}`}
              onClick={() => setActiveTab("farmer")}
            >
              <MapIcon size={15} aria-hidden="true" />
              <span>{t.farmerView}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "action"}
              className={`tab-btn ${activeTab === "action" ? "active" : ""}`}
              onClick={() => setActiveTab("action")}
            >
              <ClipboardList size={15} aria-hidden="true" />
              <span>{t.actionView || "Action Mode"}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "compare"}
              className={`tab-btn ${activeTab === "compare" ? "active" : ""}`}
              onClick={() => setActiveTab("compare")}
            >
              <Scale size={15} aria-hidden="true" />
              <span>{t.compareView}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "planner"}
              className={`tab-btn ${activeTab === "planner" ? "active" : ""}`}
              onClick={() => setActiveTab("planner")}
            >
              <BarChart3 size={15} aria-hidden="true" />
              <span>{t.plannerView}</span>
            </button>
          </div>

          <div className="lang-select-wrap" title={langMeta.englishName}>
            <Globe size={15} className="lang-select-icon" aria-hidden="true" />
            <select
              id="lang-select"
              className="lang-select"
              aria-label={t.languageSelectorLabel}
              value={lang}
              onChange={(e) => setLang(e.target.value)}
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code} title={l.englishName}>
                  {l.label}
                </option>
              ))}
            </select>
            <ChevronDown size={14} className="lang-select-chevron" aria-hidden="true" />
          </div>

          <button
            type="button"
            className="btn-outline"
            onClick={() => setLimitsOpen(true)}
          >
            <Info size={15} aria-hidden="true" />
            <span>{t.dataAndLimits}</span>
          </button>
        </nav>
      </header>

      <main className="main-container">
        {fallbackActive && (
          <div className="fallback-cache-banner card no-print" role="status">
            <div className="scenario-title-row">
              <WifiOff size={17} />
              <span>
                <strong>
                  {t.provenance?.cachedTitle || "Cached Demo Snapshot Active:"}
                </strong>{" "}
                {t.provenance?.cachedBody ||
                  "Live API timed out or is offline; serving verified cached forecasts so your workspace stays fully interactive."}
              </span>
            </div>
            <button
              type="button"
              className="btn-action-compact"
              onClick={() => {
                clearApiCache();
                loadInitialData();
              }}
            >
              <RefreshCw size={14} />
              <span>{t.provenance?.retryLive || "Retry Live API"}</span>
            </button>
          </div>
        )}

        {apiError && (
          <div className="error-banner card no-print" role="alert">
            <div>
              <strong>{t.errors.apiOfflineTitle}</strong>
              <p>{apiError.key ? t.errors[apiError.key] : apiError.text}</p>
            </div>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                clearApiCache();
                loadInitialData();
              }}
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>{t.errors.retry}</span>
            </button>
          </div>
        )}

        {loadingInit ? (
          <div className="loading-card card">{t.loadingInit}</div>
        ) : activeTab === "action" ? (
          <ActionModeView
            statesList={sortedStatesForDropdown}
            selectedStateCode={selectedStateCode}
            onSelectState={handleSelectState}
            blocks={blocks}
            selectedBlockId={selectedBlockId}
            onSelectBlock={setSelectedBlockId}
            forecast={effectiveForecast}
            scenario={scenario}
            onChangeScenario={setScenario}
            healthMeta={healthMeta}
            lang={lang}
            initialPlanState={initialDeepLink.plan || null}
            t={t}
          />
        ) : activeTab === "planner" ? (
          <PlannerView
            statesSummary={statesSummary}
            plannerStateCode={plannerStateCode}
            onChangePlannerState={setPlannerStateCode}
            rankingsDoc={rankingsDoc}
            scenario={scenario}
            onChangeScenario={setScenario}
            onInspectBlock={handleInspectFromPlanner}
            t={t}
          />
        ) : activeTab === "compare" ? (
          <>
            <ScenarioSlider scenario={scenario} onChangeScenario={setScenario} t={t} />
            <CompareView statesList={sortedStatesForDropdown} scenario={scenario} t={t} />
          </>
        ) : (
          <>
            <BlockSelector
              statesList={sortedStatesForDropdown}
              selectedStateCode={selectedStateCode}
              onSelectState={handleSelectState}
              blocks={blocks}
              selectedDistrict={selectedDistrict}
              onSelectDistrict={setSelectedDistrict}
              selectedBlockId={selectedBlockId}
              onSelectBlock={setSelectedBlockId}
              onLocateMe={handleLocateMe}
              locating={locating}
              t={t}
            />

            <div className="farmer-print-masthead print-only-block">
              <div className="report-masthead-bar">
                <div>
                  <span className="report-eyebrow">
                    {t.report?.farmerEyebrow || "WELLCAST INDIA v4 · OFFICIAL BLOCK GROUNDWATER & CROP ADVISORY"}
                  </span>
                  <h1>
                    {effectiveForecast
                      ? `${effectiveForecast.block_name} (${effectiveForecast.district}, ${effectiveForecast.state})`
                      : t.appTitle}
                  </h1>
                  <p className="report-meta-line">
                    {effectiveForecast?.block_id} · {t.planner?.scenarioLabel || "Scenario"}:{" "}
                    <strong>{t.scenario?.stops?.[scenario] || scenario}</strong> ·{" "}
                    {t.report?.generatedOn || "Generated"}: <strong>{new Date().toISOString().slice(0, 10)}</strong>
                  </p>
                </div>
                {effectiveForecast && (
                  <RiskBadge
                    riskClass={effectiveForecast.risk_class}
                    label={t.riskClasses?.[effectiveForecast.risk_class] || effectiveForecast.risk_class}
                    size="md"
                  />
                )}
              </div>
            </div>

            <div className="farmer-grid">
              <div className="farmer-left no-print">
                <MapView
                  mode={selectedStateCode === "ALL" ? "india" : "state"}
                  indiaStatesGeoJson={indiaStatesGeoJson}
                  statesSummary={statesSummary}
                  stateBlocksGeoJson={stateBlocksGeoJson}
                  blocks={blocks}
                  selectedStateCode={selectedStateCode}
                  selectedBlockId={selectedBlockId}
                  scenario={scenario}
                  onSelectState={handleSelectState}
                  onSelectBlock={setSelectedBlockId}
                  t={t}
                />
                <ScenarioSlider
                  scenario={scenario}
                  onChangeScenario={setScenario}
                  heatStress={heatStress}
                  onToggleHeatStress={setHeatStress}
                  t={t}
                />
                <WellAndRechargeSimulator forecast={effectiveForecast} t={t} />
                <CommunityWellReportCard forecast={effectiveForecast} t={t} />
                <WhatsAppBulletinCard forecast={effectiveForecast} lang={lang} t={t} />
              </div>

              <div className="farmer-right">
                {effectiveForecast && (
                  <div className="summary-card card">
                    <div className="summary-top">
                      <div>
                        <span className="eyebrow">
                          {effectiveForecast.state} · {effectiveForecast.district} · {effectiveForecast.block_id}
                        </span>
                        <h2>{effectiveForecast.block_name}</h2>
                      </div>
                      <RiskBadge
                        riskClass={effectiveForecast.risk_class}
                        label={t.riskClasses[effectiveForecast.risk_class] || effectiveForecast.risk_class}
                        size="lg"
                      />
                    </div>

                    {effectiveForecast.risk_class === "Insufficient Data" ? (
                      <div className="insufficient-notice">
                        <strong>{t.errors.insufficientTitle}</strong>
                        <p>{t.errors.insufficientBody}</p>
                      </div>
                    ) : (
                      <>
                        <div className="metrics-strip">
                          <div className="metric-box">
                            <span className="metric-label">{t.forecastCard.predictedDepth}</span>
                            <strong className="metric-main">
                              {effectiveForecast.predicted_depth_mbgl?.toFixed(2)} m
                            </strong>
                            <span className="metric-sub">{t.forecastCard.mbglUnit}</span>
                          </div>

                          <div className="metric-box">
                            <span className="metric-label">{t.forecastCard.confidenceBand}</span>
                            <strong className="metric-secondary">
                              {effectiveForecast.lower_bound?.toFixed(1)} – {effectiveForecast.upper_bound?.toFixed(1)} m
                            </strong>
                            <span className="metric-sub">
                              {t.forecastCard?.nextSeason || "Target"}: {effectiveForecast.forecast_season}
                            </span>
                          </div>

                          <div className="metric-box">
                            <span className="metric-label">{t.forecastCard.currentDepth}</span>
                            <strong className="metric-secondary">
                              {effectiveForecast.current_depth_mbgl?.toFixed(2)} m
                            </strong>
                            <span className="metric-sub">
                              {t.forecastCard.yoyChange}:{" "}
                              {effectiveForecast.predicted_yoy_change_mbgl > 0 ? "+" : ""}
                              {effectiveForecast.predicted_yoy_change_mbgl?.toFixed(2)} m
                            </span>
                          </div>
                        </div>

                        <div className="provenance-timestamps-bar">
                          <span>
                            {t.provenance?.latestObs || "Latest Well Observation"}:{" "}
                            <strong>{effectiveForecast.current_obs_date || "—"}</strong>
                          </span>
                          <span>
                            {t.provenance?.targetSeason || "Target Forecast Season"}:{" "}
                            <strong>{effectiveForecast.forecast_season}</strong>
                          </span>
                          <span>
                            {t.provenance?.modelRefreshed || "Model Refreshed"}:{" "}
                            <strong>{modelRefreshDay}</strong>
                          </span>
                          {effectiveForecast.is_historical_snapshot ? (
                            <span className="snapshot-badge snapshot-archive">
                              {t.provenance?.archiveBadge || "Historical NWIC Archive Snapshot"}
                            </span>
                          ) : (
                            <span className="snapshot-badge snapshot-current">
                              {t.provenance?.currentBadge || "Current 2025–26 Monitoring Feed"}
                            </span>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}

                <AquiferTankCard forecast={effectiveForecast} lang={lang} t={t} />
                <AquiferScorecard forecast={effectiveForecast} t={t} />
                <AdvicePanel forecast={effectiveForecast} lang={lang} t={t} />
                <ForecastExplainabilityCard forecast={effectiveForecast} t={t} />
                <ForecastChart history={history} forecast={effectiveForecast} t={t} />
              </div>
            </div>

            <div className="farmer-bottom-full">
              <CropAdvisor forecast={effectiveForecast} t={t} />
            </div>

            <div className="farmer-print-footer print-only-block">
              <p>
                <strong>{t.actionMode?.disclaimerTitle || "Planning Estimate Disclaimer:"}</strong>{" "}
                {t.report?.farmerFoot ||
                  "Forecasts combine CGWB / State Groundwater Department well series (2005–2026) and NASA POWER gridded climate normals. Intended for seasonal crop & recharge advisory; verify local borehole siting with block hydrogeologists."}
              </p>
            </div>
          </>
        )}
      </main>

      <footer className="app-footer no-print">
        <span>
          {formatMessage(t.footerSummary, {
            states: healthMeta?.states_indexed || 35,
            blocks: (healthMeta?.blocks_indexed || 5794).toLocaleString(),
          })}
        </span>
        <button type="button" className="footer-link-btn" onClick={() => setLimitsOpen(true)}>
          {t.dataAndLimits}
        </button>
      </footer>

      <DataLimitationsModal
        open={limitsOpen}
        onClose={() => setLimitsOpen(false)}
        healthMeta={healthMeta}
        t={t}
      />
    </div>
  );
}
