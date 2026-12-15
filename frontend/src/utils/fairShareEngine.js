/**
 * Fair-Share Water Quota Engine (deterministic, explainable).
 *
 * Splits a village's SUSTAINABLE seasonal groundwater budget into a per-household
 * irrigation allowance, after first protecting nature and drinking water:
 *
 *   sustainableSupply = expectedRecharge + capturedRainwater          (from water-budget engine)
 *   environmentalReserve = sustainableSupply x envReservePct           (natural discharge / baseflow)
 *   drinkingReserve = population x lpcd x seasonDays / 1000            (JJM 55 L/person/day norm)
 *   irrigationPool = sustainableSupply - environmentalReserve - drinkingReserve
 *
 *   Each household quota = equalLifelineShare + landProportionalShare
 *     equalLifelineShare     = irrigationPool x equityPct / totalHouseholds
 *     landProportionalShare  = irrigationPool x (1 - equityPct) x (householdLandHa / totalLandHa)
 *
 * The equal "lifeline" component protects marginal farmers (who hold most households but
 * little land). Identity: env + drinking + sum(quotas) = sustainableSupply (when pool > 0).
 */

import { LITRES_PER_M3 } from "./waterBudgetEngine.js";

// Agriculture Census 2015-16 (All-India): share of operational holdings & average size per class.
// Semi-medium (2-4 ha) and medium (4-10 ha) are merged into one "medium" class.
export const HOLDING_CLASSES = [
  { id: "marginal", rangeLabel: "< 1 ha", avgHa: 0.38, sharePct: 68.5 },
  { id: "small", rangeLabel: "1–2 ha", avgHa: 1.4, sharePct: 17.6 },
  { id: "medium", rangeLabel: "2–10 ha", avgHa: 3.55, sharePct: 13.3 },
  { id: "large", rangeLabel: "> 10 ha", avgHa: 17.07, sharePct: 0.6 },
];

export const DRINKING_LPCD = 55; // Jal Jeevan Mission functional tap connection norm
export const DEFAULT_ENV_RESERVE_PCT = 10; // GEC-2015 allows 5-10% natural discharge allowance
export const DEFAULT_EQUITY_PCT = 30;
export const DEFAULT_PUMP_LPH = 6200; // ~ moderate preset: 28,000 L/day over 4.5 h
export const PERSONS_PER_HOUSEHOLD = 4.8;

export function averageHoldingHa() {
  return HOLDING_CLASSES.reduce((acc, c) => acc + (c.sharePct / 100) * c.avgHa, 0);
}

/** Default household counts per holding class that roughly fill the cultivated area. */
export function defaultHouseholdsForArea(areaHa) {
  const total = Math.max(1, Math.round((Number(areaHa) || 0) / averageHoldingHa()));
  const out = {};
  for (const c of HOLDING_CLASSES) {
    out[c.id] = Math.max(0, Math.round((total * c.sharePct) / 100));
  }
  return out;
}

export function defaultPopulationForHouseholds(households) {
  const total = Object.values(households || {}).reduce((a, v) => a + (Number(v) || 0), 0);
  return Math.round(total * PERSONS_PER_HOUSEHOLD);
}

export function computeFairShareQuota({
  budget,
  households,
  population,
  equityPct = DEFAULT_EQUITY_PCT,
  envReservePct = DEFAULT_ENV_RESERVE_PCT,
  lpcd = DRINKING_LPCD,
  pumpLitresPerHour = DEFAULT_PUMP_LPH,
  usePlan = "proposed",
}) {
  const scen = budget?.activeScenario;
  const plan = scen?.[usePlan] || scen?.proposed;
  const seasonDays = Math.max(1, Number(budget?.seasonDays) || 120);

  const sustainableM3 = Math.max(
    0,
    Math.round((plan?.expectedRechargeM3 || 0) + (plan?.capturedRainwaterM3 || 0))
  );
  const envPct = Math.min(50, Math.max(0, Number(envReservePct) || 0));
  const eqPct = Math.min(100, Math.max(0, Number(equityPct) || 0));
  const envReserveM3 = Math.round((sustainableM3 * envPct) / 100);

  const pop = Math.max(0, Math.round(Number(population) || 0));
  const drinkingDemandM3 = Math.round((pop * Math.max(0, Number(lpcd) || 0) * seasonDays) / LITRES_PER_M3);
  const afterEnvM3 = sustainableM3 - envReserveM3;
  const drinkingReserveM3 = Math.min(drinkingDemandM3, Math.max(0, afterEnvM3));
  const drinkingCoveredPct =
    drinkingDemandM3 > 0 ? Math.round((drinkingReserveM3 / drinkingDemandM3) * 100) : 100;
  const irrigationPoolM3 = Math.max(0, afterEnvM3 - drinkingReserveM3);

  const counts = HOLDING_CLASSES.map((c) => ({
    ...c,
    count: Math.max(0, Math.round(Number(households?.[c.id]) || 0)),
  }));
  const totalHouseholds = counts.reduce((a, c) => a + c.count, 0);
  const totalLandHa = counts.reduce((a, c) => a + c.count * c.avgHa, 0);

  const equalShareM3 = totalHouseholds > 0 ? (irrigationPoolM3 * eqPct) / 100 / totalHouseholds : 0;
  const landPoolM3 = (irrigationPoolM3 * (100 - eqPct)) / 100;

  const currentPumpingM3 = Math.max(0, Number(scen?.current?.estimatedPumpingM3) || 0);
  const lph = Math.max(500, Number(pumpLitresPerHour) || DEFAULT_PUMP_LPH);

  const classes = counts.map((c) => {
    const landShare = totalLandHa > 0 ? c.avgHa / totalLandHa : 0;
    const perHouseholdM3 = totalHouseholds > 0 ? equalShareM3 + landPoolM3 * landShare : 0;
    const perHouseholdLitres = perHouseholdM3 * LITRES_PER_M3;
    const litresPerDay = perHouseholdLitres / seasonDays;
    const currentDrawM3 = currentPumpingM3 * landShare;
    const cutPct =
      currentDrawM3 > 0 ? Math.max(0, Math.round((1 - perHouseholdM3 / currentDrawM3) * 100)) : 0;
    return {
      id: c.id,
      rangeLabel: c.rangeLabel,
      avgHa: c.avgHa,
      count: c.count,
      perHouseholdM3: Math.round(perHouseholdM3),
      perHouseholdLitres: Math.round(perHouseholdLitres),
      perHectareM3: c.avgHa > 0 ? Math.round(perHouseholdM3 / c.avgHa) : 0,
      litresPerDay: Math.round(litresPerDay),
      pumpMinutesPerDay: Math.round((litresPerDay / lph) * 60),
      currentDrawM3: Math.round(currentDrawM3),
      cutPct,
      classTotalM3: Math.round(perHouseholdM3 * c.count),
    };
  });

  const allocatedM3 = classes.reduce((a, c) => a + c.perHouseholdM3 * c.count, 0);
  const villageCutPct =
    currentPumpingM3 > 0 ? Math.max(0, Math.round((1 - irrigationPoolM3 / currentPumpingM3) * 100)) : 0;

  let status = "ok";
  if (irrigationPoolM3 <= 0) status = "drinking_only";
  else if (villageCutPct >= 40) status = "severe_cut";
  else if (villageCutPct > 0) status = "moderate_cut";

  return {
    seasonDays,
    sustainableM3,
    envReservePct: envPct,
    envReserveM3,
    population: pop,
    drinkingDemandM3,
    drinkingReserveM3,
    drinkingCoveredPct,
    irrigationPoolM3,
    equityPct: eqPct,
    totalHouseholds,
    totalLandHa: Number(totalLandHa.toFixed(2)),
    classes,
    allocatedM3,
    currentPumpingM3: Math.round(currentPumpingM3),
    villageCutPct,
    pumpLitresPerHour: lph,
    status,
  };
}
