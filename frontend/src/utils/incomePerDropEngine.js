/**
 * Income-per-Drop Engine: gross crop value earned per 1,000 litres (1 m³) of irrigation water.
 *
 *   effectiveRainMm  = season-specific share of the block's scenario monsoon rain
 *   irrigationMm     = max(40, cropWaterMm - effectiveRainMm)
 *   irrigationM3/ha  = irrigationMm x 10              (1 mm over 1 ha = 10 m³ = 10,000 L)
 *   grossRsPerHa     = yieldQuintalPerHa x pricePerQuintal
 *   rupeesPerKL      = grossRsPerHa / irrigationM3PerHa (1 m³ = 1 kilolitre = 1,000 L)
 *
 * Prices: Government MSP (CACP) for Kharif Marketing Season 2025-26 and Rabi Marketing Season
 * 2026-27; sugarcane uses the 2025-26 Fair & Remunerative Price (FRP).
 * Yields: indicative All-India averages (DES, Agricultural Statistics at a Glance) and editable.
 * GROSS value only — excludes input costs; local market prices and yields vary.
 */

import { ACTION_CROPS } from "./waterBudgetEngine.js";

export const INCOME_CROPS = [
  { id: "paddy", season: "kharif", waterMm: 1200, yieldQ: 43, price: 2369, priceRef: "MSP KMS 2025-26" },
  { id: "sugarcane", season: "annual", waterMm: 1850, yieldQ: 790, price: 355, priceRef: "FRP 2025-26" },
  { id: "cotton", season: "kharif", waterMm: 740, yieldQ: 13, price: 7710, priceRef: "MSP KMS 2025-26" },
  { id: "wheat", season: "rabi", waterMm: 450, yieldQ: 35.5, price: 2585, priceRef: "MSP RMS 2026-27" },
  { id: "maize", season: "kharif", waterMm: 500, yieldQ: 33.5, price: 2400, priceRef: "MSP KMS 2025-26" },
  { id: "soybean", season: "kharif", waterMm: 450, yieldQ: 11, price: 5328, priceRef: "MSP KMS 2025-26" },
  { id: "groundnut", season: "kharif", waterMm: 500, yieldQ: 18, price: 7263, priceRef: "MSP KMS 2025-26" },
  { id: "mustard", season: "rabi", waterMm: 350, yieldQ: 14.5, price: 6200, priceRef: "MSP RMS 2026-27" },
  { id: "bajra", season: "kharif", waterMm: 350, yieldQ: 15, price: 2775, priceRef: "MSP KMS 2025-26" },
  { id: "jowar", season: "kharif", waterMm: 400, yieldQ: 10.5, price: 3699, priceRef: "MSP KMS 2025-26" },
  { id: "ragi", season: "kharif", waterMm: 340, yieldQ: 17.5, price: 4886, priceRef: "MSP KMS 2025-26" },
  { id: "barley", season: "rabi", waterMm: 290, yieldQ: 29, price: 2150, priceRef: "MSP RMS 2026-27" },
  { id: "tur", season: "kharif", waterMm: 500, yieldQ: 8, price: 8000, priceRef: "MSP KMS 2025-26" },
  { id: "gram", season: "rabi", waterMm: 300, yieldQ: 12, price: 5875, priceRef: "MSP RMS 2026-27" },
  { id: "moong", season: "kharif", waterMm: 300, yieldQ: 5.5, price: 8768, priceRef: "MSP KMS 2025-26" },
  { id: "coconut", season: "annual", waterMm: 950, yieldQ: 11.5, price: 11582, priceRef: "MSP Copra 2025-26" },
  { id: "ginger", season: "kharif", waterMm: 620, yieldQ: 52, price: 4200, priceRef: "NHB Indicative" },
  { id: "apple", season: "annual", waterMm: 520, yieldQ: 68, price: 5200, priceRef: "NHB Indicative" },
];

// Effective (green-water) rain rules per growing season.
const SEASON_RAIN_RULES = {
  kharif: { capOfNeed: 0.55, shareOfRain: 0.48 }, // grown during monsoon (same as water-budget engine)
  rabi: { capOfNeed: 0.3, shareOfRain: 0.08 }, // winter crop on residual soil moisture
  annual: { capOfNeed: 0.4, shareOfRain: 0.4 }, // 12-month crop spans monsoon + dry season
};

// Water-budget crop groups -> representative crops (simple average).
export const GROUP_TO_CROPS = {
  sugarcane: ["sugarcane"],
  paddy: ["paddy"],
  cotton: ["cotton"],
  wheat_maize: ["wheat", "maize"],
  oilseeds: ["soybean", "groundnut", "mustard"],
  millets_pulses: ["bajra", "jowar", "tur", "gram"],
};

export function computeCropEconomics(crop, scenarioRainMm, yieldOverrideQ = null) {
  const rule = SEASON_RAIN_RULES[crop.season] || SEASON_RAIN_RULES.kharif;
  const rain = Math.max(0, Number(scenarioRainMm) || 0);
  const effectiveRainMm = Math.min(crop.waterMm * rule.capOfNeed, rain * rule.shareOfRain);
  const irrigationMm = Math.max(40, crop.waterMm - effectiveRainMm);
  const irrigationM3PerHa = irrigationMm * 10;
  const yieldQ = yieldOverrideQ != null && Number(yieldOverrideQ) > 0 ? Number(yieldOverrideQ) : crop.yieldQ;
  const grossRsPerHa = yieldQ * crop.price;
  const rupeesPerKL = grossRsPerHa / irrigationM3PerHa;
  const litresPerKg = (irrigationM3PerHa * 1000) / (yieldQ * 100);
  return {
    id: crop.id,
    season: crop.season,
    priceRef: crop.priceRef,
    price: crop.price,
    yieldQ,
    waterMm: crop.waterMm,
    effectiveRainMm: Math.round(effectiveRainMm),
    irrigationMm: Math.round(irrigationMm),
    irrigationLitresPerHa: Math.round(irrigationM3PerHa * 1000),
    grossRsPerHa: Math.round(grossRsPerHa),
    rupeesPerKL: Number(rupeesPerKL.toFixed(1)),
    litresPerKg: Math.round(litresPerKg),
  };
}

export function rankIncomePerDrop({ normalMonsoonMm = 750, rainfallPct = 100, yieldOverrides = {}, allowedCropIds = null } = {}) {
  const rain = (Math.max(120, Number(normalMonsoonMm) || 750) * (Number(rainfallPct) || 100)) / 100;
  // Map CropAdvisor ID 'chana' cleanly to IncomeCrop ID 'gram' when filtering regionally
  let allowedSet = null;
  if (Array.isArray(allowedCropIds) && allowedCropIds.length > 0) {
    allowedSet = new Set(allowedCropIds.map((id) => (id === "chana" ? "gram" : id)));
  }
  const sourceCrops = allowedSet ? INCOME_CROPS.filter((c) => allowedSet.has(c.id)) : INCOME_CROPS;
  const rows = sourceCrops.map((c) => computeCropEconomics(c, rain, yieldOverrides[c.id]));
  rows.sort((a, b) => b.rupeesPerKL - a.rupeesPerKL);
  const best = rows[0]?.rupeesPerKL || 1;
  return {
    scenarioRainMm: Number(rain.toFixed(1)),
    rows: rows.map((r, idx) => ({ ...r, rank: idx + 1, relativePct: Math.round((r.rupeesPerKL / best) * 100) })),
  };
}

function groupEconomics(groupId, scenarioRainMm) {
  const members = (GROUP_TO_CROPS[groupId] || [])
    .map((id) => INCOME_CROPS.find((c) => c.id === id))
    .filter(Boolean)
    .map((c) => computeCropEconomics(c, scenarioRainMm));
  if (members.length === 0) return { grossRsPerHa: 0, irrigationM3PerHa: 0 };
  const avg = (key) => members.reduce((a, m) => a + m[key], 0) / members.length;
  return {
    grossRsPerHa: avg("grossRsPerHa"),
    irrigationM3PerHa: avg("irrigationLitresPerHa") / 1000,
  };
}

/**
 * Gross crop value & income-per-drop for current vs proposed crop areas from the water budget.
 */
export function estimateCropShiftIncome(baseAreasHa = {}, proposedAreasHa = {}, scenarioRainMm = 750) {
  let baseGross = 0;
  let propGross = 0;
  let baseWaterM3 = 0;
  let propWaterM3 = 0;
  for (const g of ACTION_CROPS) {
    const econ = groupEconomics(g.id, scenarioRainMm);
    const bHa = Number(baseAreasHa[g.id]) || 0;
    const pHa = Number(proposedAreasHa[g.id]) || 0;
    baseGross += bHa * econ.grossRsPerHa;
    propGross += pHa * econ.grossRsPerHa;
    baseWaterM3 += bHa * econ.irrigationM3PerHa;
    propWaterM3 += pHa * econ.irrigationM3PerHa;
  }
  const basePerKL = baseWaterM3 > 0 ? baseGross / baseWaterM3 : 0;
  const propPerKL = propWaterM3 > 0 ? propGross / propWaterM3 : 0;
  return {
    baseGrossRs: Math.round(baseGross),
    proposedGrossRs: Math.round(propGross),
    grossChangeRs: Math.round(propGross - baseGross),
    baseIrrigationM3: Math.round(baseWaterM3),
    proposedIrrigationM3: Math.round(propWaterM3),
    irrigationSavedM3: Math.round(baseWaterM3 - propWaterM3),
    baseRupeesPerKL: Number(basePerKL.toFixed(1)),
    proposedRupeesPerKL: Number(propPerKL.toFixed(1)),
  };
}
