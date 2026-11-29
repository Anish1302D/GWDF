import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Droplets, Map as MapIcon, BarChart3, Scale, Info, RefreshCw } from "lucide-react";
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
} from "./api/wellcastApi";
import { getDictionary, LANGUAGES } from "./i18n";
import BlockSelector from "./components/BlockSelector";
import MapView from "./components/MapView";
import RiskBadge from "./components/RiskBadge";
import ScenarioSlider from "./components/ScenarioSlider";
import ForecastChart from "./components/ForecastChart";
import AdvicePanel from "./components/AdvicePanel";
import AquiferScorecard from "./components/AquiferScorecard";
import ForecastExplainabilityCard from "./components/ForecastExplainabilityCard";
import CropAdvisor from "./components/CropAdvisor";
import WellAndRechargeSimulator from "./components/WellAndRechargeSimulator";
import WhatsAppBulletinCard from "./components/WhatsAppBulletinCard";
import CompareView from "./components/CompareView";
import PlannerView from "./components/PlannerView";
import DataLimitationsModal from "./components/DataLimitationsModal";

function gradeFromScore(score) {
  if (score <= 20) return "A";
  if (score <= 36) return "B";
  if (score <= 58) return "C";
  if (score <= 78) return "D";
  return "F";
}

export default function App() {
  const [lang, setLang] = useState("en");
  const [activeTab, setActiveTab] = useState("farmer"); // "farmer" | "compare" | "planner"
  const [scenario, setScenario] = useState("normal");
  const [heatStress, setHeatStress] = useState(false);

  const [healthMeta, setHealthMeta] = useState(null);
  const [statesSummary, setStatesSummary] = useState([]);
  const [indiaStatesGeoJson, setIndiaStatesGeoJson] = useState(null);

  const [selectedStateCode, setSelectedStateCode] = useState("ALL");
  const [stateBlocksGeoJson, setStateBlocksGeoJson] = useState(null);
  const [blocks, setBlocks] = useState([]);
  const [selectedDistrict, setSelectedDistrict] = useState("");
  const [selectedBlockId, setSelectedBlockId] = useState("");

  const [forecast, setForecast] = useState(null);
  const [history, setHistory] = useState(null);

  const [plannerStateCode, setPlannerStateCode] = useState("ALL");
  const [rankingsDoc, setRankingsDoc] = useState(null);

  const [loadingInit, setLoadingInit] = useState(true);
  const [locating, setLocating] = useState(false);
  const [apiError, setApiError] = useState("");
  const [limitsOpen, setLimitsOpen] = useState(false);

  const t = useMemo(() => getDictionary(lang), [lang]);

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
      label: "Simulated +1.5°C Heatwave & Pumping Surge",
      value_text: "+0.45 m compound ET & borewell drawdown",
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
  }, [forecast, heatStress]);

  const loadInitialData = useCallback(async () => {
    setLoadingInit(true);
    setApiError("");
    try {
      const [meta, stDoc, indiaGj, mhBlocks] = await Promise.all([
        fetchHealth(),
        fetchStatesSummary("normal"),
        fetchIndiaStatesGeoJson(),
        fetchBlocks("MH", "normal"),
      ]);
      setHealthMeta(meta);
      setStatesSummary(stDoc.states || []);
      setIndiaStatesGeoJson(indiaGj);

      const mhList = mhBlocks.blocks || [];
      const seed =
        mhList.find((b) => b.block_name.toLowerCase() === "baramati") ||
        mhList.find((b) => b.risk_class === "Critical") ||
        mhList[0];
      if (seed) {
        setSelectedBlockId((prev) => prev || seed.block_id);
      }
    } catch (err) {
      setApiError(err.message || "Failed to load WellCast Pan-India API");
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

  useEffect(() => {
    if (selectedStateCode === "ALL") return;
    let cancelled = false;
    Promise.all([
      fetchStateBlocksGeoJson(selectedStateCode),
      fetchBlocks(selectedStateCode, scenario),
    ])
      .then(([gj, blkDoc]) => {
        if (cancelled) return;
        setStateBlocksGeoJson(gj);
        const list = blkDoc.blocks || [];
        setBlocks(list);
        if (list.length > 0 && !selectedBlockId.startsWith(selectedStateCode + "-")) {
          const pick = list.find((b) => b.risk_class !== "Insufficient Data") || list[0];
          if (pick) setSelectedBlockId(pick.block_id);
        }
      })
      .catch((err) => {
        if (!cancelled) setApiError(err.message || "Failed to load state boundaries");
      });
    return () => {
      cancelled = true;
    };
  }, [selectedStateCode, scenario]);

  useEffect(() => {
    if (!selectedBlockId) return;
    let cancelled = false;
    fetchForecast(selectedBlockId, scenario)
      .then((f) => {
        if (!cancelled) setForecast(f);
      })
      .catch((err) => {
        if (!cancelled) setApiError(err.message || "Error loading block forecast");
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
        if (!cancelled) setApiError(err.message || "Error loading rankings");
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
      setApiError("Geolocation is not supported by this browser.");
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
          setApiError(err.message || "Could not locate nearest block");
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        setApiError("Location permission denied — select your State and Block from the dropdowns.");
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

        <nav className="topbar-controls" aria-label="Primary Controls">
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
              aria-selected={activeTab === "compare"}
              className={`tab-btn ${activeTab === "compare" ? "active" : ""}`}
              onClick={() => setActiveTab("compare")}
            >
              <Scale size={15} aria-hidden="true" />
              <span>Compare Blocks</span>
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

          <div className="lang-switcher" role="group" aria-label="Language selector">
            {LANGUAGES.map((l) => (
              <button
                key={l.code}
                type="button"
                className={`lang-btn ${lang === l.code ? "active" : ""}`}
                onClick={() => setLang(l.code)}
              >
                {l.label}
              </button>
            ))}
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
        {apiError && (
          <div className="error-banner card no-print" role="alert">
            <div>
              <strong>{t.errors.apiOfflineTitle}</strong>
              <p>{apiError}</p>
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
          <div className="loading-card card">Loading All-India groundwater forecasts &amp; state maps…</div>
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

            <div className="farmer-grid">
              <div className="farmer-left no-print-map-controls">
                <MapView
                  mode={selectedStateCode === "ALL" ? "india" : "state"}
                  indiaStatesGeoJson={indiaStatesGeoJson}
                  statesSummary={statesSummary}
                  stateBlocksGeoJson={stateBlocksGeoJson}
                  blocks={blocks}
                  selectedStateCode={selectedStateCode}
                  selectedBlockId={selectedBlockId}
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
                <WellAndRechargeSimulator forecast={effectiveForecast} />
                <WhatsAppBulletinCard forecast={effectiveForecast} lang={lang} />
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
                          <span className="metric-sub">{effectiveForecast.forecast_season}</span>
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
                    )}
                  </div>
                )}

                <AquiferScorecard forecast={effectiveForecast} />
                <AdvicePanel forecast={effectiveForecast} lang={lang} t={t} />
                <ForecastExplainabilityCard forecast={effectiveForecast} />
                <ForecastChart history={history} forecast={effectiveForecast} t={t} />
                <CropAdvisor forecast={effectiveForecast} />
              </div>
            </div>
          </>
        )}
      </main>

      <footer className="app-footer no-print">
        <span>
          WellCast Pan-India v4 ({healthMeta?.states_indexed || 35} States &amp; UTs ·{" "}
          {healthMeta?.blocks_indexed?.toLocaleString() || "5,795"} Sub-Districts) · CGWB, 10 State GW Depts &amp; NASA
          Satellite Soil Moisture
        </span>
        <button type="button" className="footer-link-btn" onClick={() => setLimitsOpen(true)}>
          {t.dataAndLimits}
        </button>
      </footer>

      <DataLimitationsModal
        open={limitsOpen}
        onClose={() => setLimitsOpen(false)}
        healthMeta={healthMeta}
      />
    </div>
  );
}
