/**
 * Deterministic, Explainable Panchayat Seasonal Water-Budget & Action Planner Engine.
 *
 * Core Exact Identity (in cubic metres m³ and Litres L; 1 m³ = 1,000 L):
 *   expectedRecharge + capturedRainwater - cropWaterDemand - estimatedPumping = seasonalBalance
 *
 * Hydrological Basis:
 *   - 1 mm of water over 1 hectare (10,000 m²) = 10 m³ = 10,000 Litres.
 *   - Natural rainfall infiltration uses transparent CGWB GEC-2015 infiltration factor
 *     (base 0.13 adjusted deterministically within [0.10, 0.17] by satellite soil wetness).
 *   - Crop groundwater/irrigation demand accounts for on-field effective rainfall (green water)
 *     so crops only draw unmet seasonal water need from local water resources.
 *   - Interventions (farm ponds, check dams, recharge pits, rooftop harvesting, drip irrigation,
 *     and high-to-low water crop switching) are bounded by physical catchment runoff ceilings.
 */

export const ACRES_PER_HECTARE = 2.47105381;
export const LITRES_PER_M3 = 1000;

export const ACTION_CROPS = [
  {
    id: "sugarcane",
    label: "Sugarcane",
    waterMm: 1850,
    dripSavePct: 48,
    isHighWater: true,
    defaultSharePct: 18,
  },
  {
    id: "paddy",
    label: "Paddy (Rice)",
    waterMm: 1200,
    dripSavePct: 32,
    isHighWater: true,
    defaultSharePct: 22,
  },
  {
    id: "cotton",
    label: "Cotton",
    waterMm: 740,
    dripSavePct: 45,
    isHighWater: true,
    defaultSharePct: 15,
  },
  {
    id: "wheat_maize",
    label: "Wheat / Maize",
    waterMm: 510,
    dripSavePct: 35,
    isHighWater: false,
    defaultSharePct: 20,
  },
  {
    id: "oilseeds",
    label: "Soybean / Groundnut / Mustard",
    waterMm: 440,
    dripSavePct: 36,
    isHighWater: false,
    defaultSharePct: 10,
  },
  {
    id: "millets_pulses",
    label: "Millets & Pulses (Bajra / Jowar / Chana / Tur)",
    waterMm: 330,
    dripSavePct: 30,
    isHighWater: false,
    defaultSharePct: 15,
  },
];

export const PUMPING_LEVELS = {
  low: {
    id: "low",
    label: "Low (2.5 hrs/day · 15,000 L/well/day)",
    dailyLitresPerWell: 15000,
    seasonDays: 110,
  },
  moderate: {
    id: "moderate",
    label: "Moderate (4.5 hrs/day · 28,000 L/well/day)",
    dailyLitresPerWell: 28000,
    seasonDays: 120,
  },
  high: {
    id: "high",
    label: "High (7.0 hrs/day · 45,000 L/well/day)",
    dailyLitresPerWell: 45000,
    seasonDays: 130,
  },
  very_high: {
    id: "very_high",
    label: "Intensive Summer Pumping (9.5 hrs/day · 62,000 L/well/day)",
    dailyLitresPerWell: 62000,
    seasonDays: 135,
  },
};

export const SCENARIO_META = [
  { key: "normal", pct: 100, mult: 1.0, label: "100% Normal Monsoon" },
  { key: "minus10", pct: 90, mult: 0.9, label: "90% (-10% Mild Deficit)" },
  { key: "minus20", pct: 80, mult: 0.8, label: "80% (-20% Drought)" },
  { key: "minus30", pct: 70, mult: 0.7, label: "70% (-30% Severe Drought)" },
];

export const DEFAULT_INTERVENTIONS = {
  farm_pond: { enabled: true, count: 6 },
  check_dam: { enabled: true, count: 2 },
  recharge_pit: { enabled: true, count: 18 },
  rooftop: { enabled: true, roofSqm: 3000 },
  drip_irrigation: { enabled: true, coveragePct: 60 },
  crop_switching: { enabled: true, shiftPct: 35 },
};

export function toHectares(areaValue, areaUnit = "ha") {
  const numeric = Math.max(0, Number(areaValue) || 0);
  return areaUnit === "acres" ? numeric / ACRES_PER_HECTARE : numeric;
}

export function fromHectares(areaHa, areaUnit = "ha") {
  const ha = Math.max(0, Number(areaHa) || 0);
  return areaUnit === "acres" ? ha * ACRES_PER_HECTARE : ha;
}

export function normalizeCropShares(rawShares = {}) {
  const entries = ACTION_CROPS.map((c) => [
    c.id,
    Math.max(0, Number(rawShares[c.id] ?? c.defaultSharePct) || 0),
  ]);
  const total = entries.reduce((acc, [, v]) => acc + v, 0);
  if (total <= 0) {
    return Object.fromEntries(ACTION_CROPS.map((c) => [c.id, c.defaultSharePct]));
  }
  return Object.fromEntries(entries.map(([id, v]) => [id, (v / total) * 100]));
}

export function computeInfiltrationFactor(forecast) {
  const base = 0.13;
  if (!forecast || forecast.soil_moisture_prof == null) {
    return base;
  }
  // Slightly higher natural percolation on moister permeable profiles, bounded [0.10, 0.17]
  const adj = base + (Number(forecast.soil_moisture_prof) - 0.45) * 0.08;
  return Number(Math.min(0.17, Math.max(0.1, adj)).toFixed(3));
}

function computeCropAreasAfterSwitch(areaHa, normShares, shiftPct) {
  const clampedShift = Math.min(100, Math.max(0, Number(shiftPct) || 0)) / 100;
  const baseAreas = {};
  const proposedAreas = {};
  let totalShiftedHa = 0;
  const cropShifts = [];

  for (const c of ACTION_CROPS) {
    const ha = (areaHa * (normShares[c.id] || 0)) / 100;
    baseAreas[c.id] = ha;
    proposedAreas[c.id] = ha;
  }

  if (clampedShift > 0) {
    for (const c of ACTION_CROPS) {
      if (c.isHighWater && baseAreas[c.id] > 0.01) {
        const deltaHa = baseAreas[c.id] * clampedShift;
        proposedAreas[c.id] = Math.max(0, baseAreas[c.id] - deltaHa);
        totalShiftedHa += deltaHa;
        cropShifts.push({
          fromCropId: c.id,
          fromCropLabel: c.label,
          toCropId: "millets_pulses",
          toCropLabel: "Millets & Pulses (Bajra / Jowar / Chana / Tur)",
          shiftedHa: Number(deltaHa.toFixed(2)),
          waterSavedPerHaM3: (c.waterMm - 330) * 10,
        });
      }
    }
    proposedAreas.millets_pulses = (proposedAreas.millets_pulses || 0) + totalShiftedHa;
  }

  return { baseAreas, proposedAreas, totalShiftedHa, cropShifts };
}

function computeCropDemandM3(cropAreasHa, scenarioRainMm, dripCoveragePct = 0) {
  const dripFrac = Math.min(100, Math.max(0, Number(dripCoveragePct) || 0)) / 100;
  let demandM3 = 0;

  for (const c of ACTION_CROPS) {
    const ha = cropAreasHa[c.id] || 0;
    if (ha <= 0) continue;
    // Effective on-field rainfall offsets up to 48% of seasonal monsoon rain, capped at 55% of crop water need
    const effectiveGreenRainMm = Math.min(c.waterMm * 0.55, scenarioRainMm * 0.48);
    const netBlueNeedMm = Math.max(40, c.waterMm - effectiveGreenRainMm);
    const dripMultiplier = 1 - dripFrac * (c.dripSavePct / 100);
    // 1 mm over 1 ha = 10 m³
    demandM3 += ha * 10 * netBlueNeedMm * dripMultiplier;
  }

  return Math.round(demandM3);
}

function computeSupplyInterventionsM3(interventions, scenarioRainMm, areaHa) {
  const rainScale = Math.max(0.25, scenarioRainMm / 750);
  // Physical micro-watershed runoff capture ceiling (max 55% of total rain on 1.6x command catchment)
  const catchmentRunoffCeilingM3 = Math.round(areaHa * 1.6 * 10 * scenarioRainMm * 0.55);

  const rawByAction = {
    farm_pond:
      interventions?.farm_pond?.enabled
        ? Math.round(Math.max(0, Number(interventions.farm_pond.count) || 0) * 2350 * rainScale)
        : 0,
    check_dam:
      interventions?.check_dam?.enabled
        ? Math.round(Math.max(0, Number(interventions.check_dam.count) || 0) * 11500 * rainScale)
        : 0,
    recharge_pit:
      interventions?.recharge_pit?.enabled
        ? Math.round(Math.max(0, Number(interventions.recharge_pit.count) || 0) * 440 * rainScale)
        : 0,
    rooftop:
      interventions?.rooftop?.enabled
        ? Math.round(Math.max(0, Number(interventions.rooftop.roofSqm) || 0) * (scenarioRainMm / 1000) * 0.8)
        : 0,
  };

  const uncappedTotal =
    rawByAction.farm_pond + rawByAction.check_dam + rawByAction.recharge_pit + rawByAction.rooftop;

  if (uncappedTotal <= catchmentRunoffCeilingM3 || uncappedTotal === 0) {
    return { byActionM3: rawByAction, totalCapturedM3: uncappedTotal, cappedByRunoff: false };
  }

  const ratio = catchmentRunoffCeilingM3 / uncappedTotal;
  const scaled = {
    farm_pond: Math.round(rawByAction.farm_pond * ratio),
    check_dam: Math.round(rawByAction.check_dam * ratio),
    recharge_pit: Math.round(rawByAction.recharge_pit * ratio),
    rooftop: Math.round(rawByAction.rooftop * ratio),
  };
  const totalScaled = scaled.farm_pond + scaled.check_dam + scaled.recharge_pit + scaled.rooftop;
  return { byActionM3: scaled, totalCapturedM3: totalScaled, cappedByRunoff: true };
}

function classifyPlanFeasibility(balanceM3, totalInflowM3, riskClass) {
  const denom = Math.max(1, totalInflowM3);
  const ratio = balanceM3 / denom;
  if (balanceM3 >= 0 && !(riskClass === "Critical" && ratio < 0.03)) {
    return {
      status: "feasible",
      label: "Feasible — Positive Seasonal Water Balance",
      summary:
        "Expected aquifer recharge plus harvested rainwater fully covers projected crop water demand and borewell extraction.",
    };
  }
  if (ratio >= -0.12) {
    return {
      status: "conditional",
      label: "Conditionally Feasible — Near-Balance (Strict Pumping Cap Required)",
      summary:
        "Plan is within 12% of seasonal recharge balance; feasible only if summer borewell hours are strictly rationed and micro-irrigation is enforced.",
    };
  }
  return {
    status: "unfeasible",
    label: "Unfeasible — Net Aquifer Deficit Persists",
    summary:
      "Extraction and crop water demand exceed seasonal recharge + harvested water. Expand low-water crop switching, drip coverage, or recharge structures.",
  };
}

/**
 * Evaluate Current vs Proposed Panchayat Water Budget for a single scenario AND across all 4 scenarios.
 */
export function evaluatePanchayatWaterBudget({
  forecast,
  cultivatedArea = 100,
  areaUnit = "ha",
  cropShares = {},
  numBorewells = 30,
  pumpingLevelId = "moderate",
  customDailyLitresPerWell = null,
  scenarioKey = "normal",
  interventions = DEFAULT_INTERVENTIONS,
}) {
  const areaHa = toHectares(cultivatedArea, areaUnit);
  const normShares = normalizeCropShares(cropShares);
  const normalMonsoonMm = Math.max(120, Number(forecast?.normal_monsoon_mm) || 750);
  const infiltrationFactor = computeInfiltrationFactor(forecast);
  const wellsCount = Math.max(0, Math.round(Number(numBorewells) || 0));

  const pumpPreset = PUMPING_LEVELS[pumpingLevelId] || PUMPING_LEVELS.moderate;
  const dailyLitresPerWell =
    customDailyLitresPerWell != null && Number(customDailyLitresPerWell) > 0
      ? Number(customDailyLitresPerWell)
      : pumpPreset.dailyLitresPerWell;
  const seasonDays = pumpPreset.seasonDays;

  const basePumpingM3 = Math.round((wellsCount * dailyLitresPerWell * seasonDays) / LITRES_PER_M3);

  const evalSingleScenario = (scenMeta) => {
    const scenarioRainMm = Number((normalMonsoonMm * scenMeta.mult).toFixed(1));

    // 1. Natural expected recharge (same physical aquifer area for Current vs Proposed)
    const expectedRechargeM3 = Math.round(areaHa * 10 * scenarioRainMm * infiltrationFactor);

    // 2. Current Plan (0 new interventions)
    const currentCapturedM3 = 0;
    const { baseAreas, proposedAreas, totalShiftedHa, cropShifts } = computeCropAreasAfterSwitch(
      areaHa,
      normShares,
      interventions?.crop_switching?.enabled ? interventions.crop_switching.shiftPct : 0
    );

    const currentCropDemandM3 = computeCropDemandM3(baseAreas, scenarioRainMm, 0);
    const currentPumpingM3 = basePumpingM3;
    // Exact identity: expected_recharge + captured_rainwater - crop_water_demand - estimated_pumping
    const currentBalanceM3 =
      expectedRechargeM3 + currentCapturedM3 - currentCropDemandM3 - currentPumpingM3;

    // 3. Proposed Action Plan
    const supply = computeSupplyInterventionsM3(interventions, scenarioRainMm, areaHa);
    const proposedCapturedM3 = supply.totalCapturedM3;

    const dripCov = interventions?.drip_irrigation?.enabled
      ? Number(interventions.drip_irrigation.coveragePct) || 0
      : 0;
    const demandAfterSwitchOnlyM3 = computeCropDemandM3(proposedAreas, scenarioRainMm, 0);
    const proposedCropDemandM3 = computeCropDemandM3(proposedAreas, scenarioRainMm, dripCov);

    // Demand reduction proportionally reduces required irrigation pumping hours (up to 45% reduction)
    const cropDemandReductionRatio =
      currentCropDemandM3 > 0
        ? Math.max(0, (currentCropDemandM3 - proposedCropDemandM3) / currentCropDemandM3)
        : 0;
    const pumpingReductionRatio = Math.min(0.45, cropDemandReductionRatio * 0.65);
    const proposedPumpingM3 = Math.round(currentPumpingM3 * (1 - pumpingReductionRatio));

    // Exact identity: expected_recharge + captured_rainwater - crop_water_demand - estimated_pumping
    const proposedBalanceM3 =
      expectedRechargeM3 + proposedCapturedM3 - proposedCropDemandM3 - proposedPumpingM3;

    const cropSwitchSavedM3 = Math.max(0, currentCropDemandM3 - demandAfterSwitchOnlyM3);
    const dripSavedM3 = Math.max(0, demandAfterSwitchOnlyM3 - proposedCropDemandM3);
    const pumpingSavedM3 = Math.max(0, currentPumpingM3 - proposedPumpingM3);
    const totalDemandAndPumpingSavedM3 = cropSwitchSavedM3 + dripSavedM3 + pumpingSavedM3;
    const totalNetImprovementM3 = proposedBalanceM3 - currentBalanceM3;

    const riskClass = forecast?.risk_class || "Watch";
    const currentFeasibility = classifyPlanFeasibility(
      currentBalanceM3,
      expectedRechargeM3 + currentCapturedM3,
      riskClass
    );
    const proposedFeasibility = classifyPlanFeasibility(
      proposedBalanceM3,
      expectedRechargeM3 + proposedCapturedM3,
      riskClass
    );

    return {
      scenarioKey: scenMeta.key,
      rainfallPct: scenMeta.pct,
      scenarioLabel: scenMeta.label,
      scenarioRainMm,
      current: {
        expectedRechargeM3,
        capturedRainwaterM3: currentCapturedM3,
        cropWaterDemandM3: currentCropDemandM3,
        estimatedPumpingM3: currentPumpingM3,
        seasonalBalanceM3: currentBalanceM3,
        seasonalBalanceLitres: currentBalanceM3 * LITRES_PER_M3,
        feasibility: currentFeasibility,
      },
      proposed: {
        expectedRechargeM3,
        capturedRainwaterM3: proposedCapturedM3,
        cropWaterDemandM3: proposedCropDemandM3,
        estimatedPumpingM3: proposedPumpingM3,
        seasonalBalanceM3: proposedBalanceM3,
        seasonalBalanceLitres: proposedBalanceM3 * LITRES_PER_M3,
        feasibility: proposedFeasibility,
      },
      breakdown: {
        bySupplyActionM3: supply.bySupplyActionM3 || supply.byActionM3,
        cappedByRunoff: supply.cappedByRunoff,
        cropSwitchSavedM3,
        dripSavedM3,
        pumpingSavedM3,
        waterCapturedM3: proposedCapturedM3,
        waterCapturedLitres: proposedCapturedM3 * LITRES_PER_M3,
        waterSavedM3: totalDemandAndPumpingSavedM3,
        waterSavedLitres: totalDemandAndPumpingSavedM3 * LITRES_PER_M3,
        totalNetImprovementM3,
        totalNetImprovementLitres: totalNetImprovementM3 * LITRES_PER_M3,
        totalShiftedHa: Number(totalShiftedHa.toFixed(2)),
        cropShifts,
        baseAreasHa: baseAreas,
        proposedAreasHa: proposedAreas,
      },
    };
  };

  const scenarioComparison = SCENARIO_META.map(evalSingleScenario);
  const activeResult =
    scenarioComparison.find((s) => s.scenarioKey === scenarioKey) || scenarioComparison[0];

  // Rank Top 3 Recommended Actions deterministically — evaluate both enabled impacts AND untapped high-impact actions!
  const b = activeResult.breakdown;
  const candidateActions = [
    {
      id: "drip_irrigation",
      title: `Adopt Drip / Micro-Irrigation (${
        interventions?.drip_irrigation?.enabled ? interventions.drip_irrigation.coveragePct : 60
      }% area)`,
      enabled: Boolean(interventions?.drip_irrigation?.enabled),
      impactM3: interventions?.drip_irrigation?.enabled
        ? b.dripSavedM3 + Math.round(b.pumpingSavedM3 * 0.55)
        : Math.round(activeResult.current.cropWaterDemandM3 * 0.22),
      category: "demand",
      detail:
        "Replaces flood irrigation with drip/sprinkler lines, cutting on-field evaporation and borewell pumping hours.",
    },
    {
      id: "crop_switching",
      title: `Shift High-Water Crops to Millets & Pulses (${
        interventions?.crop_switching?.enabled ? interventions.crop_switching.shiftPct : 35
      }% shift)`,
      enabled: Boolean(interventions?.crop_switching?.enabled),
      impactM3: interventions?.crop_switching?.enabled
        ? b.cropSwitchSavedM3 + Math.round(b.pumpingSavedM3 * 0.45)
        : Math.round(
            ((b.baseAreasHa.sugarcane || 0) * 15200 +
              (b.baseAreasHa.paddy || 0) * 8700 +
              (b.baseAreasHa.cotton || 0) * 4100) *
              0.35
          ),
      category: "crop",
      detail:
        "Reallocates water-intensive sugarcane/paddy/cotton acreage into drought-hardy millets, gram, and tur.",
    },
    {
      id: "check_dam",
      title: `Construct / Desilt Check Dams (${
        interventions?.check_dam?.enabled ? interventions.check_dam.count : 2
      } structures)`,
      enabled: Boolean(interventions?.check_dam?.enabled),
      impactM3: interventions?.check_dam?.enabled
        ? b.bySupplyActionM3.check_dam
        : Math.round(2 * 11500 * (activeResult.scenarioRainMm / 750)),
      category: "supply",
      detail: "Impounds monsoon nala runoff to recharge shallow dug wells and downstream borewells.",
    },
    {
      id: "farm_pond",
      title: `Excavate Farm Ponds / Khet Talab (${
        interventions?.farm_pond?.enabled ? interventions.farm_pond.count : 6
      } ponds)`,
      enabled: Boolean(interventions?.farm_pond?.enabled),
      impactM3: interventions?.farm_pond?.enabled
        ? b.bySupplyActionM3.farm_pond
        : Math.round(6 * 2350 * (activeResult.scenarioRainMm / 750)),
      category: "supply",
      detail: "Captures farm-plot sheet runoff for percolation and critical protective irrigation.",
    },
    {
      id: "recharge_pit",
      title: `Install Borewell Recharge Shafts / Pits (${
        interventions?.recharge_pit?.enabled ? interventions.recharge_pit.count : 18
      } pits)`,
      enabled: Boolean(interventions?.recharge_pit?.enabled),
      impactM3: interventions?.recharge_pit?.enabled
        ? b.bySupplyActionM3.recharge_pit
        : Math.round(18 * 440 * (activeResult.scenarioRainMm / 750)),
      category: "supply",
      detail: "Channels filtered monsoon runoff directly into depleted fracture/alluvial zones.",
    },
    {
      id: "rooftop",
      title: `Panchayat & School Rooftop Rainwater Harvesting (${
        interventions?.rooftop?.enabled ? interventions.rooftop.roofSqm : 3000
      } m²)`,
      enabled: Boolean(interventions?.rooftop?.enabled),
      impactM3: interventions?.rooftop?.enabled
        ? b.bySupplyActionM3.rooftop
        : Math.round(3000 * (activeResult.scenarioRainMm / 1000) * 0.8),
      category: "supply",
      detail: "Recharges clean roof runoff into drinking-water handpumps and panchayat dug wells.",
    },
  ];

  const topThreeActions = candidateActions
    .filter((a) => a.impactM3 > 0)
    .sort((a, b2) => b2.impactM3 - a.impactM3)
    .slice(0, 3)
    .map((a, idx) => ({
      ...a,
      rank: idx + 1,
      impactLitres: a.impactM3 * LITRES_PER_M3,
    }));

  // If high-water crops exist even when crop_switching is currently unchecked, compute recommended crop shifts for advisory
  const recommendedCropChanges =
    b.cropShifts.length > 0
      ? b.cropShifts
      : computeCropAreasAfterSwitch(areaHa, normShares, 30).cropShifts;

  return {
    areaHa: Number(areaHa.toFixed(2)),
    areaDisplay: Number(cultivatedArea) || 0,
    areaUnit,
    normalizedCropShares: normShares,
    numBorewells: wellsCount,
    dailyLitresPerWell,
    seasonDays,
    normalMonsoonMm,
    infiltrationFactor,
    activeScenario: activeResult,
    scenarioComparison,
    topThreeActions,
    recommendedCropChanges,
    assumptions: {
      infiltrationPct: Number((infiltrationFactor * 100).toFixed(1)),
      effectiveGreenRainCapPct: 48,
      runoffCaptureCeilingPct: 55,
      seasonPumpingDays: seasonDays,
      dailyLitresPerWell,
    },
  };
}
