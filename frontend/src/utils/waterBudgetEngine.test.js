import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_INTERVENTIONS,
  evaluatePanchayatWaterBudget,
  normalizeCropShares,
  toHectares,
} from "./waterBudgetEngine.js";

const SAMPLE_FORECAST = {
  block_id: "MH-PUN-002",
  block_name: "Baramati",
  district: "Pune",
  state: "Maharashtra",
  risk_class: "Watch",
  risk_score: 54.2,
  predicted_depth_mbgl: 9.4,
  lower_bound: 7.8,
  upper_bound: 11.2,
  normal_monsoon_mm: 620,
  soil_moisture_prof: 0.48,
};

test("exact seasonal water-budget identity holds for both current and proposed plans across all 4 scenarios", () => {
  const res = evaluatePanchayatWaterBudget({
    forecast: SAMPLE_FORECAST,
    cultivatedArea: 120,
    areaUnit: "ha",
    cropShares: { sugarcane: 25, paddy: 20, cotton: 15, wheat_maize: 20, oilseeds: 10, millets_pulses: 10 },
    numBorewells: 40,
    pumpingLevelId: "moderate",
    scenarioKey: "normal",
    interventions: DEFAULT_INTERVENTIONS,
  });

  assert.equal(res.scenarioComparison.length, 4);
  for (const scen of res.scenarioComparison) {
    const c = scen.current;
    assert.equal(
      c.expectedRechargeM3 + c.capturedRainwaterM3 - c.cropWaterDemandM3 - c.estimatedPumpingM3,
      c.seasonalBalanceM3,
      `Current plan identity failed for ${scen.scenarioKey}`
    );

    const p = scen.proposed;
    assert.equal(
      p.expectedRechargeM3 + p.capturedRainwaterM3 - p.cropWaterDemandM3 - p.estimatedPumpingM3,
      p.seasonalBalanceM3,
      `Proposed plan identity failed for ${scen.scenarioKey}`
    );

    assert.equal(p.seasonalBalanceLitres, p.seasonalBalanceM3 * 1000);
    assert.ok(p.seasonalBalanceM3 >= c.seasonalBalanceM3, "Interventions must not worsen balance");
  }
});

test("drought scenarios monotonically reduce seasonal balance compared to normal rainfall", () => {
  const res = evaluatePanchayatWaterBudget({
    forecast: SAMPLE_FORECAST,
    cultivatedArea: 100,
    areaUnit: "ha",
    numBorewells: 30,
    pumpingLevelId: "moderate",
    scenarioKey: "normal",
    interventions: DEFAULT_INTERVENTIONS,
  });

  const balances = res.scenarioComparison.map((s) => s.proposed.seasonalBalanceM3);
  // normal >= minus10 >= minus20 >= minus30
  assert.ok(balances[0] >= balances[1], `normal (${balances[0]}) < minus10 (${balances[1]})`);
  assert.ok(balances[1] >= balances[2], `minus10 (${balances[1]}) < minus20 (${balances[2]})`);
  assert.ok(balances[2] >= balances[3], `minus20 (${balances[2]}) < minus30 (${balances[3]})`);
});

test("disabling all interventions makes proposed plan identical to current baseline", () => {
  const noActions = {
    farm_pond: { enabled: false, count: 6 },
    check_dam: { enabled: false, count: 2 },
    recharge_pit: { enabled: false, count: 18 },
    rooftop: { enabled: false, roofSqm: 3000 },
    drip_irrigation: { enabled: false, coveragePct: 60 },
    crop_switching: { enabled: false, shiftPct: 35 },
  };
  const res = evaluatePanchayatWaterBudget({
    forecast: SAMPLE_FORECAST,
    cultivatedArea: 80,
    areaUnit: "ha",
    numBorewells: 20,
    interventions: noActions,
  });

  assert.equal(res.activeScenario.proposed.capturedRainwaterM3, 0);
  assert.equal(res.activeScenario.proposed.seasonalBalanceM3, res.activeScenario.current.seasonalBalanceM3);
  assert.equal(res.activeScenario.breakdown.totalNetImprovementM3, 0);
  // Even with actions unchecked, topThreeActions still recommends the highest-impact actions
  assert.equal(res.topThreeActions.length, 3);
});

test("acres to hectares conversion and crop share normalization are deterministic", () => {
  const ha = toHectares(247.105381, "acres");
  assert.ok(Math.abs(ha - 100) < 0.01);

  const norm = normalizeCropShares({ sugarcane: 50, millets_pulses: 50, paddy: 0, cotton: 0, wheat_maize: 0, oilseeds: 0 });
  const sum = Object.values(norm).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 100) < 1e-6);
  assert.ok(Math.abs(norm.sugarcane - 50) < 1e-6);
});
