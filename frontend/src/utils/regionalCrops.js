/**
 * Pan-India Agro-Climatic & District-Aware Regional Crop Profile Engine.
 *
 * Maps every Indian State/UT (`35` codes), sub-state agro-ecological belt (e.g. Vidarbha vs
 * Konkan vs Western Maharashtra, Arid West Rajasthan vs East Rajasthan, Coastal vs Deccan),
 * and elevation/monsoon regime to the subset of crops that ACTUALLY cultivate in that block,
 * excluding climatically unsuitable crops (e.g. no tropical cotton/sugarcane in Ladakh/HP hills;
 * no arid bajra/barley in Kerala/Assam/Islands).
 *
 * Basis: ICAR National Agricultural Research Project (NARP) 15 Agro-Climatic Zones &
 * Directorate of Economics & Statistics (DES) State Crop Area Shares.
 */

export const ALL_CROP_CATALOG = [
  { id: "bajra", name: "Bajra (Pearl Millet)", season: "Kharif", waterMm: 300, dripSavePct: 30 },
  { id: "moong", name: "Moong (Green Gram)", season: "Kharif/Summer", waterMm: 300, dripSavePct: 35 },
  { id: "barley", name: "Barley (Jau)", season: "Rabi", waterMm: 290, dripSavePct: 30 },
  { id: "chana", name: "Chana (Chickpea / Gram)", season: "Rabi", waterMm: 320, dripSavePct: 35 },
  { id: "mustard", name: "Mustard (Sarson)", season: "Rabi", waterMm: 340, dripSavePct: 30 },
  { id: "ragi", name: "Ragi (Finger Millet / Nachni)", season: "Kharif", waterMm: 340, dripSavePct: 32 },
  { id: "jowar", name: "Jowar (Sorghum)", season: "Kharif/Rabi", waterMm: 360, dripSavePct: 30 },
  { id: "tur", name: "Tur / Arhar (Pigeonpea)", season: "Kharif", waterMm: 480, dripSavePct: 40 },
  { id: "wheat", name: "Wheat", season: "Rabi", waterMm: 480, dripSavePct: 35 },
  { id: "groundnut", name: "Groundnut", season: "Kharif/Summer", waterMm: 510, dripSavePct: 40 },
  { id: "apple", name: "Apple / Temperate Orchard & Rajma", season: "Kharif/Rabi", waterMm: 520, dripSavePct: 42 },
  { id: "soybean", name: "Soybean", season: "Kharif", waterMm: 530, dripSavePct: 35 },
  { id: "maize", name: "Maize", season: "Kharif/Rabi", waterMm: 560, dripSavePct: 40 },
  { id: "ginger", name: "Ginger / Turmeric (Spices)", season: "Kharif", waterMm: 620, dripSavePct: 40 },
  { id: "cotton", name: "Cotton", season: "Kharif", waterMm: 740, dripSavePct: 48 },
  { id: "coconut", name: "Coconut / Arecanut Plantation", season: "Annual", waterMm: 950, dripSavePct: 45 },
  { id: "paddy", name: "Paddy (Rice)", season: "Kharif/Rabi", waterMm: 1200, dripSavePct: 35 },
  { id: "sugarcane", name: "Sugarcane", season: "Annual", waterMm: 1850, dripSavePct: 50 },
];

// Zone definitions with:
//   cropIds: crops that actually grow in this agro-climatic belt
//   defaultActionMix: default % shares for Action Mode's 6 aggregate crop buckets
const ZONES = {
  trans_gangetic: {
    id: "trans_gangetic",
    cropIds: ["wheat", "paddy", "cotton", "mustard", "bajra", "maize", "moong", "chana", "barley", "sugarcane"],
    defaultActionMix: { sugarcane: 6, paddy: 38, cotton: 12, wheat_maize: 34, oilseeds: 4, millets_pulses: 6 },
  },
  upper_gangetic: {
    id: "upper_gangetic",
    cropIds: ["wheat", "paddy", "sugarcane", "mustard", "maize", "chana", "tur", "moong", "bajra", "barley"],
    defaultActionMix: { sugarcane: 22, paddy: 30, cotton: 0, wheat_maize: 32, oilseeds: 6, millets_pulses: 10 },
  },
  east_gangetic_delta: {
    id: "east_gangetic_delta",
    cropIds: ["paddy", "wheat", "maize", "mustard", "moong", "chana", "ginger", "groundnut"],
    defaultActionMix: { sugarcane: 4, paddy: 56, cotton: 0, wheat_maize: 20, oilseeds: 10, millets_pulses: 10 },
  },
  eastern_plateau: {
    cropIds: ["paddy", "ragi", "tur", "chana", "moong", "mustard", "maize", "groundnut", "ginger"],
    defaultActionMix: { sugarcane: 2, paddy: 52, cotton: 0, wheat_maize: 14, oilseeds: 10, millets_pulses: 22 },
  },
  northeast_hills: {
    cropIds: ["paddy", "maize", "mustard", "ginger", "moong", "soybean", "ragi"],
    defaultActionMix: { sugarcane: 2, paddy: 52, cotton: 0, wheat_maize: 18, oilseeds: 12, millets_pulses: 16 },
  },
  western_himalaya: {
    cropIds: ["apple", "barley", "wheat", "maize", "mustard", "ginger", "moong"],
    defaultActionMix: { sugarcane: 0, paddy: 4, cotton: 0, wheat_maize: 48, oilseeds: 12, millets_pulses: 36 },
  },
  arid_west_rj: {
    cropIds: ["bajra", "moong", "mustard", "chana", "barley", "jowar", "groundnut", "wheat", "cotton"],
    defaultActionMix: { sugarcane: 0, paddy: 0, cotton: 10, wheat_maize: 14, oilseeds: 24, millets_pulses: 52 },
  },
  semi_arid_east_rj: {
    cropIds: ["bajra", "mustard", "wheat", "chana", "soybean", "maize", "jowar", "moong", "groundnut"],
    defaultActionMix: { sugarcane: 0, paddy: 2, cotton: 4, wheat_maize: 24, oilseeds: 30, millets_pulses: 40 },
  },
  gujarat_semi_arid: {
    cropIds: ["cotton", "groundnut", "bajra", "wheat", "mustard", "tur", "moong", "jowar", "sugarcane", "paddy"],
    defaultActionMix: { sugarcane: 8, paddy: 8, cotton: 30, wheat_maize: 14, oilseeds: 22, millets_pulses: 18 },
  },
  central_malwa_mp: {
    cropIds: ["soybean", "wheat", "chana", "mustard", "maize", "tur", "moong", "cotton", "paddy"],
    defaultActionMix: { sugarcane: 4, paddy: 12, cotton: 8, wheat_maize: 30, oilseeds: 28, millets_pulses: 18 },
  },
  mh_vidarbha_marathwada: {
    cropIds: ["cotton", "soybean", "tur", "chana", "jowar", "moong", "wheat", "groundnut", "paddy"],
    defaultActionMix: { sugarcane: 4, paddy: 8, cotton: 32, wheat_maize: 10, oilseeds: 26, millets_pulses: 20 },
  },
  mh_western_plateau: {
    cropIds: ["sugarcane", "jowar", "bajra", "wheat", "soybean", "chana", "tur", "groundnut", "maize"],
    defaultActionMix: { sugarcane: 24, paddy: 4, cotton: 4, wheat_maize: 20, oilseeds: 14, millets_pulses: 34 },
  },
  west_coast_humid: {
    cropIds: ["paddy", "coconut", "ragi", "ginger", "groundnut", "moong"],
    defaultActionMix: { sugarcane: 2, paddy: 46, cotton: 0, wheat_maize: 4, oilseeds: 28, millets_pulses: 20 },
  },
  deccan_southern: {
    cropIds: ["paddy", "ragi", "jowar", "groundnut", "cotton", "tur", "maize", "bajra", "moong", "chana", "sugarcane"],
    defaultActionMix: { sugarcane: 10, paddy: 24, cotton: 14, wheat_maize: 12, oilseeds: 14, millets_pulses: 26 },
  },
  east_coast_delta: {
    cropIds: ["paddy", "coconut", "groundnut", "moong", "sugarcane", "cotton", "maize", "ragi"],
    defaultActionMix: { sugarcane: 10, paddy: 48, cotton: 6, wheat_maize: 8, oilseeds: 14, millets_pulses: 14 },
  },
  islands_tropical: {
    cropIds: ["coconut", "paddy", "ginger", "moong", "maize"],
    defaultActionMix: { sugarcane: 0, paddy: 45, cotton: 0, wheat_maize: 5, oilseeds: 35, millets_pulses: 15 },
  },
};

const KONKAN_DISTRICTS = new Set([
  "thane", "palghar", "raigad", "ratnagiri", "sindhudurg", "mumbai", "mumbai suburban",
]);

const WEST_NORTH_MH_DISTRICTS = new Set([
  "pune", "satara", "sangli", "kolhapur", "solapur", "nashik", "ahilyanagar", "ahmednagar",
  "dhule", "nandurbar", "jalgaon",
]);

const ARID_RJ_DISTRICTS = new Set([
  "jodhpur", "jodhpur rural", "bikaner", "jaisalmer", "barmer", "balotra", "churu", "nagaur",
  "didwana kuchaman", "sikar", "jhunjhunu", "jalor", "sanchore", "pali", "phalodi", "hanumangarh", "sri ganganagar",
]);

const WEST_COAST_DISTRICTS = new Set([
  "dakshina kannada", "udupi", "uttara kannada", "kanniyakumari",
]);

const EAST_COAST_DELTA_DISTRICTS = new Set([
  "thanjavur", "thiruvarur", "nagapattinam", "mayiladuthurai", "cuddalore", "chengalpattu",
  "villupuram", "krishna", "ntr", "east godavari", "west godavari", "konaseema", "kakinada",
  "eluru", "guntur", "bapatla", "puri", "kendrapara", "jagatsinghpur", "bhadrak", "balasore",
]);

export function resolveZoneId(forecast) {
  const sc = (forecast?.state_code || "MH").toUpperCase();
  const dist = (forecast?.district || "").trim().toLowerCase();
  const elev = Number(forecast?.elev_m);

  // Alpine / high Himalayan blocks anywhere above 1,250 m (except NE spice hills handled cleanly)
  if (sc === "LA" || sc === "JK" || sc === "HP") {
    return "western_himalaya";
  }
  if (sc === "UK") {
    return !Number.isNaN(elev) && elev >= 850 ? "western_himalaya" : "upper_gangetic";
  }
  if (sc === "SK" || sc === "AR") {
    return !Number.isNaN(elev) && elev >= 1800 ? "western_himalaya" : "northeast_hills";
  }
  if (["AS", "ML", "MN", "MZ", "NL", "TR"].includes(sc)) {
    return "northeast_hills";
  }
  if (["PB", "HR", "DL", "CH"].includes(sc)) {
    return "trans_gangetic";
  }
  if (sc === "UP") {
    return "upper_gangetic";
  }
  if (sc === "BR" || sc === "WB") {
    return "east_gangetic_delta";
  }
  if (sc === "JH" || sc === "CG") {
    return "eastern_plateau";
  }
  if (sc === "OD") {
    return EAST_COAST_DELTA_DISTRICTS.has(dist) ? "east_coast_delta" : "eastern_plateau";
  }
  if (sc === "RJ") {
    return ARID_RJ_DISTRICTS.has(dist) ? "arid_west_rj" : "semi_arid_east_rj";
  }
  if (sc === "GJ" || sc === "DN") {
    return "gujarat_semi_arid";
  }
  if (sc === "MP") {
    return "central_malwa_mp";
  }
  if (sc === "MH") {
    if (KONKAN_DISTRICTS.has(dist)) return "west_coast_humid";
    if (WEST_NORTH_MH_DISTRICTS.has(dist)) return "mh_western_plateau";
    return "mh_vidarbha_marathwada";
  }
  if (sc === "KL" || sc === "GA") {
    return "west_coast_humid";
  }
  if (sc === "AN" || sc === "LD") {
    return "islands_tropical";
  }
  if (sc === "PY") {
    return "east_coast_delta";
  }
  if (sc === "KA") {
    return WEST_COAST_DISTRICTS.has(dist) ? "west_coast_humid" : "deccan_southern";
  }
  if (sc === "TN" || sc === "AP") {
    return EAST_COAST_DELTA_DISTRICTS.has(dist) ? "east_coast_delta" : "deccan_southern";
  }
  if (sc === "TG") {
    return "deccan_southern";
  }
  return "mh_vidarbha_marathwada";
}

export function getRegionalCropProfile(forecast) {
  const zoneId = resolveZoneId(forecast);
  const zone = ZONES[zoneId] || ZONES.mh_vidarbha_marathwada;
  const normalRain = Number(forecast?.normal_monsoon_mm);
  const elev = Number(forecast?.elev_m);

  const allowed = zone.cropIds.filter((cid) => {
    // Micro-climate guardrails inside any state:
    if (!Number.isNaN(elev) && elev >= 1500 && ["sugarcane", "cotton", "coconut", "bajra"].includes(cid)) {
      return false;
    }
    if (!Number.isNaN(normalRain) && normalRain < 430 && cid === "sugarcane") {
      return false;
    }
    return true;
  });

  const crops = allowed
    .map((id) => ALL_CROP_CATALOG.find((c) => c.id === id))
    .filter(Boolean);

  return {
    zoneId,
    cropIds: allowed,
    crops,
    defaultActionMix: zone.defaultActionMix,
  };
}
