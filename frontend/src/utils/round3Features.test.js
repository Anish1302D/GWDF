import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_INTERVENTIONS, evaluatePanchayatWaterBudget } from "./waterBudgetEngine.js";
import {
  HOLDING_CLASSES,
  averageHoldingHa,
  computeFairShareQuota,
  defaultHouseholdsForArea,
} from "./fairShareEngine.js";
import {
  INCOME_CROPS,
  computeCropEconomics,
  estimateCropShiftIncome,
  rankIncomePerDrop,
} from "./incomePerDropEngine.js";
import { buildPlanUrl, decodePlanState, encodePlanState, planVerificationCode, readDeepLink } from "./planShare.js";
import { getRegionalCropProfile, resolveZoneId } from "./regionalCrops.js";

const FORECAST = {
  block_id: "MH-PUN-002",
  risk_class: "Watch",
  predicted_depth_mbgl: 9.4,
  lower_bound: 7.8,
  upper_bound: 11.2,
  normal_monsoon_mm: 620,
  soil_moisture_prof: 0.48,
  model_refreshed_at: "2026-12-09T15:08:17Z",
};

function budgetFor(scenarioKey = "normal", extra = {}) {
  return evaluatePanchayatWaterBudget({
    forecast: FORECAST,
    cultivatedArea: 120,
    numBorewells: 35,
    scenarioKey,
    interventions: DEFAULT_INTERVENTIONS,
    ...extra,
  });
}

// ---------------- Fair-Share Quota ----------------

test("fair-share: env reserve + drinking + all household quotas add up to sustainable supply", () => {
  const budget = budgetFor();
  const households = defaultHouseholdsForArea(budget.areaHa);
  const q = computeFairShareQuota({ budget, households, population: 300, equityPct: 30 });
  assert.ok(q.irrigationPoolM3 > 0);
  const total = q.envReserveM3 + q.drinkingReserveM3 + q.allocatedM3;
  // household rounding tolerance: 1 m³ per household
  assert.ok(Math.abs(total - q.sustainableM3) <= q.totalHouseholds + 1, `${total} vs ${q.sustainableM3}`);
});

test("fair-share: equal lifeline share raises marginal farmer quota per hectare", () => {
  const budget = budgetFor();
  const households = defaultHouseholdsForArea(budget.areaHa);
  const pureLand = computeFairShareQuota({ budget, households, population: 300, equityPct: 0 });
  const withEquity = computeFairShareQuota({ budget, households, population: 300, equityPct: 40 });
  const m0 = pureLand.classes.find((c) => c.id === "marginal");
  const m1 = withEquity.classes.find((c) => c.id === "marginal");
  const l0 = pureLand.classes.find((c) => c.id === "large");
  const l1 = withEquity.classes.find((c) => c.id === "large");
  assert.ok(m1.perHouseholdM3 > m0.perHouseholdM3);
  assert.ok(l1.perHouseholdM3 < l0.perHouseholdM3);
  // pure land split -> identical allowance per hectare for every class
  const perHa = pureLand.classes.filter((c) => c.count > 0).map((c) => c.perHectareM3);
  assert.ok(Math.max(...perHa) - Math.min(...perHa) <= 1);
});

test("fair-share: drinking water is protected first; huge population leaves zero irrigation pool", () => {
  const budget = budgetFor("minus30");
  const households = defaultHouseholdsForArea(budget.areaHa);
  const q = computeFairShareQuota({ budget, households, population: 500000 });
  assert.equal(q.irrigationPoolM3, 0);
  assert.equal(q.status, "drinking_only");
  assert.ok(q.drinkingCoveredPct < 100);
  assert.ok(q.classes.every((c) => c.perHouseholdM3 === 0));
});

test("fair-share: default households roughly fill the cultivated area", () => {
  assert.ok(Math.abs(averageHoldingHa() - 1.08) < 0.02);
  const hh = defaultHouseholdsForArea(120);
  const land = HOLDING_CLASSES.reduce((a, c) => a + hh[c.id] * c.avgHa, 0);
  assert.ok(Math.abs(land - 120) / 120 < 0.1, `land=${land}`);
});

// ---------------- Income per Drop ----------------

test("income-per-drop: rupees per kL equals gross value / irrigation volume", () => {
  for (const crop of INCOME_CROPS) {
    const e = computeCropEconomics(crop, 750);
    const expected = (crop.yieldQ * crop.price) / (e.irrigationMm * 10);
    assert.ok(Math.abs(e.rupeesPerKL - expected) < 0.2, crop.id);
    assert.ok(e.irrigationMm >= 40);
  }
});

test("income-per-drop: drought raises kharif irrigation need and ranking is sorted", () => {
  const normal = rankIncomePerDrop({ normalMonsoonMm: 750, rainfallPct: 100 });
  const drought = rankIncomePerDrop({ normalMonsoonMm: 750, rainfallPct: 70 });
  const pN = normal.rows.find((r) => r.id === "paddy");
  const pD = drought.rows.find((r) => r.id === "paddy");
  assert.ok(pD.irrigationMm > pN.irrigationMm);
  assert.ok(pD.rupeesPerKL < pN.rupeesPerKL);
  for (let i = 1; i < normal.rows.length; i += 1) {
    assert.ok(normal.rows[i - 1].rupeesPerKL >= normal.rows[i].rupeesPerKL);
  }
  assert.equal(normal.rows[0].relativePct, 100);
});

test("income-per-drop: crop shift from the water budget saves irrigation water", () => {
  const budget = budgetFor();
  const b = budget.activeScenario.breakdown;
  const res = estimateCropShiftIncome(b.baseAreasHa, b.proposedAreasHa, budget.activeScenario.scenarioRainMm);
  assert.ok(res.irrigationSavedM3 > 0);
  assert.ok(res.proposedRupeesPerKL > res.baseRupeesPerKL);
  assert.equal(res.grossChangeRs, res.proposedGrossRs - res.baseGrossRs);
});

// ---------------- Shareable / verifiable plan links ----------------

test("plan links: encode/decode round-trip and deep-link parsing", () => {
  const plan = {
    cultivatedArea: 120,
    areaUnit: "ha",
    numBorewells: 35,
    pumpingLevelId: "high",
    cropShares: { sugarcane: 18, paddy: 22 },
    interventions: DEFAULT_INTERVENTIONS,
  };
  const decoded = decodePlanState(encodePlanState(plan));
  assert.equal(decoded.cultivatedArea, 120);
  assert.equal(decoded.pumpingLevelId, "high");
  assert.deepEqual(decoded.cropShares, plan.cropShares);
  assert.equal(decoded.interventions.check_dam.count, 2);

  const url = buildPlanUrl("https://example.org/", { block: "MH-PUN-002", scenario: "minus20", lang: "mr", plan });
  const link = readDeepLink(url.split("?")[1]);
  assert.equal(link.tab, "action");
  assert.equal(link.block, "MH-PUN-002");
  assert.equal(link.scenario, "minus20");
  assert.equal(link.lang, "mr");
  assert.equal(link.plan.numBorewells, 35);

  assert.deepEqual(readDeepLink("?block=<script>&scenario=evil&tab=x"), {});
  assert.equal(decodePlanState("not-base64!!"), null);
});

test("plan links: verification code is deterministic and changes when inputs change", () => {
  const plan = { cultivatedArea: 120, areaUnit: "ha", numBorewells: 35, cropShares: {}, interventions: {} };
  const a = planVerificationCode({ block: "MH-PUN-002", scenario: "normal", plan, forecast: FORECAST });
  const b = planVerificationCode({ block: "MH-PUN-002", scenario: "normal", plan, forecast: FORECAST });
  const c = planVerificationCode({
    block: "MH-PUN-002",
    scenario: "normal",
    plan: { ...plan, numBorewells: 36 },
    forecast: FORECAST,
  });
  assert.match(a, /^WC-[0-9A-F]{4}-[0-9A-F]{4}$/);
  assert.equal(a, b);
  assert.notEqual(a, c);
});

// ---------------- Regional ICAR Crop Suitability ----------------

test("regional crops: adapts crop catalog to agro-climatic zones and excludes non-growing crops", () => {
  const kerala = getRegionalCropProfile({ state_code: "KL", district: "Thrissur", elev_m: 12, normal_monsoon_mm: 2400 });
  assert.equal(resolveZoneId({ state_code: "KL", district: "Thrissur", elev_m: 12 }), "west_coast_humid");
  assert.ok(kerala.cropIds.includes("coconut"));
  assert.ok(kerala.cropIds.includes("paddy"));
  assert.ok(!kerala.cropIds.includes("cotton"));
  assert.ok(!kerala.cropIds.includes("apple"));
  assert.equal(kerala.defaultActionMix.cotton, 0);

  const ladakh = getRegionalCropProfile({ state_code: "LA", district: "Leh", elev_m: 3500, normal_monsoon_mm: 180 });
  assert.ok(ladakh.cropIds.includes("barley"));
  assert.ok(ladakh.cropIds.includes("apple"));
  assert.ok(!ladakh.cropIds.includes("sugarcane"));
  assert.ok(!ladakh.cropIds.includes("cotton"));
  assert.ok(!ladakh.cropIds.includes("coconut"));

  const vidarbha = getRegionalCropProfile({ state_code: "MH", district: "Nagpur", elev_m: 310, normal_monsoon_mm: 950 });
  const westMh = getRegionalCropProfile({ state_code: "MH", district: "Pune", elev_m: 560, normal_monsoon_mm: 620 });
  assert.ok(vidarbha.cropIds.includes("cotton"));
  assert.ok(vidarbha.cropIds.includes("soybean"));
  assert.ok(westMh.cropIds.includes("sugarcane"));
  assert.notDeepEqual(vidarbha.defaultActionMix, westMh.defaultActionMix);

  const rajasthanArid = getRegionalCropProfile({ state_code: "RJ", district: "Jodhpur", elev_m: 230, normal_monsoon_mm: 320 });
  assert.ok(rajasthanArid.cropIds.includes("bajra"));
  assert.ok(rajasthanArid.cropIds.includes("mustard"));
  assert.ok(!rajasthanArid.cropIds.includes("paddy"));
  assert.ok(!rajasthanArid.cropIds.includes("sugarcane"));

  const rankedKerala = rankIncomePerDrop({ normalMonsoonMm: 2400, allowedCropIds: kerala.cropIds });
  assert.ok(rankedKerala.rows.some((r) => r.id === "coconut"));
  assert.ok(!rankedKerala.rows.some((r) => r.id === "cotton"));
});
