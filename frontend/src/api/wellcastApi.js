import { DEMO_FALLBACK } from "./demoFallbackData";

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/$/, "");
const LKG_PREFIX = "wellcast_lkg_v4:";
const COMMUNITY_LOCAL_KEY = "wellcast_community_reports_v1";

const memCache = new Map();
let fallbackActive = false;
const fallbackListeners = new Set();

function setFallbackActive(flag) {
  const next = Boolean(flag);
  if (fallbackActive !== next) {
    fallbackActive = next;
    fallbackListeners.forEach((fn) => {
      try {
        fn(fallbackActive);
      } catch {
        // ignore listener error
      }
    });
  }
}

export function isUsingFallbackCache() {
  return fallbackActive;
}

export function subscribeFallbackStatus(listener) {
  fallbackListeners.add(listener);
  return () => fallbackListeners.delete(listener);
}

function readLkgStorage(cacheKey) {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LKG_PREFIX + cacheKey);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeLkgStorage(cacheKey, data) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LKG_PREFIX + cacheKey, JSON.stringify(data));
  } catch {
    // ignore storage quota limits
  }
}

async function fetchJsonWithFallback(url, { useCache = true, lkgKey = "", bundledFallback = null } = {}) {
  if (useCache && memCache.has(url)) {
    return memCache.get(url);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7500);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const errBody = await res.json();
        detail = errBody.error || detail;
      } catch {
        // ignore JSON parse error
      }
      const err = new Error(detail);
      err.status = res.status;
      throw err;
    }
    const data = await res.json();
    if (useCache) {
      memCache.set(url, data);
    }
    if (lkgKey) {
      writeLkgStorage(lkgKey, data);
    }
    if (url.startsWith(API_BASE)) {
      setFallbackActive(false);
    }
    return data;
  } catch (err) {
    // Do not mask explicit 400/404 validation responses when server responded directly
    if (err?.status === 400 || err?.status === 404) {
      throw err;
    }
    if (lkgKey) {
      const saved = readLkgStorage(lkgKey);
      if (saved) {
        setFallbackActive(true);
        return saved;
      }
    }
    const fallbackVal = typeof bundledFallback === "function" ? bundledFallback() : bundledFallback;
    if (fallbackVal != null) {
      setFallbackActive(true);
      return fallbackVal;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function clearApiCache() {
  memCache.clear();
}

export function fetchHealth() {
  return fetchJsonWithFallback(`${API_BASE}/health`, {
    useCache: false,
    lkgKey: "health",
    bundledFallback: () => DEMO_FALLBACK.health,
  });
}

export function fetchStatesSummary(scenario = "normal") {
  return fetchJsonWithFallback(
    `${API_BASE}/states?scenario=${encodeURIComponent(scenario)}`,
    {
      useCache: true,
      lkgKey: `states:${scenario}`,
      bundledFallback: () =>
        scenario === "minus30"
          ? DEMO_FALLBACK.statesSummary.minus30
          : DEMO_FALLBACK.statesSummary.normal,
    }
  );
}

export function fetchBlocks(stateCode = "MH", scenario = "normal") {
  return fetchJsonWithFallback(
    `${API_BASE}/blocks?state=${encodeURIComponent(stateCode)}&scenario=${encodeURIComponent(scenario)}`,
    {
      useCache: true,
      lkgKey: `blocks:${stateCode}:${scenario}`,
      bundledFallback: () =>
        DEMO_FALLBACK.blocksByState[stateCode] || DEMO_FALLBACK.blocksByState.MH,
    }
  );
}

export function fetchNearestBlock(lat, lon, scenario = "normal") {
  return fetchJsonWithFallback(
    `${API_BASE}/blocks/nearest?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&scenario=${encodeURIComponent(scenario)}`,
    {
      useCache: false,
      bundledFallback: () => ({
        distance_km: 12.4,
        block: DEMO_FALLBACK.blocksByState.MH.blocks[0],
      }),
    }
  );
}

export function fetchForecast(blockId, scenario = "normal") {
  return fetchJsonWithFallback(
    `${API_BASE}/blocks/${encodeURIComponent(blockId)}/forecast?scenario=${encodeURIComponent(scenario)}`,
    {
      useCache: true,
      lkgKey: `forecast:${blockId}:${scenario}`,
      bundledFallback: () => {
        const scenBag = DEMO_FALLBACK.forecasts[scenario] || DEMO_FALLBACK.forecasts.normal;
        return (
          scenBag[blockId] ||
          DEMO_FALLBACK.forecasts.normal[blockId] ||
          scenBag["MH-NAG-002"] ||
          Object.values(scenBag)[0]
        );
      },
    }
  );
}

export function fetchHistory(blockId) {
  return fetchJsonWithFallback(`${API_BASE}/blocks/${encodeURIComponent(blockId)}/history`, {
    useCache: true,
    lkgKey: `history:${blockId}`,
    bundledFallback: () =>
      DEMO_FALLBACK.histories[blockId] ||
      DEMO_FALLBACK.histories["MH-NAG-002"] ||
      Object.values(DEMO_FALLBACK.histories)[0],
  });
}

export function fetchRankings(stateCode = "ALL", scenario = "normal", limit = 400) {
  return fetchJsonWithFallback(
    `${API_BASE}/rankings?state=${encodeURIComponent(stateCode)}&scenario=${encodeURIComponent(scenario)}&limit=${limit}`,
    {
      useCache: true,
      lkgKey: `rankings:${stateCode}:${scenario}`,
      bundledFallback: () => {
        if (stateCode === "ALL") return DEMO_FALLBACK.rankingsAll;
        const filtered = DEMO_FALLBACK.rankingsAll.rankings
          .filter((r) => r.state_code === stateCode)
          .map((r, idx) => ({ ...r, rank: idx + 1 }));
        return {
          ...DEMO_FALLBACK.rankingsAll,
          state_code: stateCode,
          count: filtered.length,
          rankings: filtered,
        };
      },
    }
  );
}

export function fetchIndiaStatesGeoJson() {
  return fetchJsonWithFallback(`/geo/INDIA_states.geojson`, {
    useCache: true,
  });
}

export function fetchStateBlocksGeoJson(stateCode) {
  return fetchJsonWithFallback(
    `/geo/states/${encodeURIComponent(stateCode)}_blocks.geojson`,
    {
      useCache: true,
    }
  );
}

function readLocalCommunityMap() {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(COMMUNITY_LOCAL_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeLocalCommunityMap(mapObj) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(COMMUNITY_LOCAL_KEY, JSON.stringify(mapObj));
  } catch {
    // ignore storage errors
  }
}

function mergeCommunityLists(remoteList = [], localList = []) {
  const byId = new Map();
  for (const item of [...remoteList, ...localList]) {
    if (item && item.report_id && !byId.has(item.report_id)) {
      byId.set(item.report_id, item);
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    String(b.submitted_at || "").localeCompare(String(a.submitted_at || ""))
  );
}

export async function fetchCommunityWellReports(blockId) {
  const cleanId = String(blockId || "").trim().toUpperCase();
  if (!cleanId) return [];
  const localMap = readLocalCommunityMap();
  const localItems = localMap[cleanId] || [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${API_BASE}/blocks/${encodeURIComponent(cleanId)}/reports`, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (res.ok) {
      const data = await res.json();
      return mergeCommunityLists(data.reports || [], localItems);
    }
  } catch {
    // fall back cleanly to local browser reports
  } finally {
    clearTimeout(timer);
  }
  return localItems;
}

export async function submitCommunityWellReport(blockId, payload) {
  const cleanId = String(blockId || "").trim().toUpperCase();
  const unit = payload.unit === "ft" ? "ft" : "m";
  const rawDepth = Number(payload.depth_value);
  const depthMbgl = Number((unit === "ft" ? rawDepth * 0.3048 : rawDepth).toFixed(2));
  const nowIso = new Date().toISOString();

  let serverReport = null;
  let storageMode = "local_demo_fallback";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(`${API_BASE}/blocks/${encodeURIComponent(cleanId)}/reports`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (res.status === 400) {
      const errDoc = await res.json().catch(() => ({}));
      throw new Error(errDoc.error || "Invalid community well report input.");
    }
    if (res.ok) {
      const doc = await res.json();
      serverReport = doc.report || null;
      storageMode = doc.storage_mode || "api_recorded";
    }
  } catch (err) {
    if (err.message && err.message.includes("Invalid")) {
      throw err;
    }
    // Network/CORS/404 on older Lambda deployment -> graceful local browser fallback
  } finally {
    clearTimeout(timer);
  }

  const finalRecord = serverReport || {
    report_id: `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    block_id: cleanId,
    observed_date: payload.observed_date,
    depth_input: Number(rawDepth.toFixed(2)),
    input_unit: unit,
    depth_mbgl: depthMbgl,
    well_type: payload.well_type || "dug_well",
    note: String(payload.note || "").slice(0, 240),
    source_label: "Community Reported",
    verification_status: "Community Reported (Unverified)",
    affects_official_forecast: false,
    submitted_at: nowIso,
  };

  const localMap = readLocalCommunityMap();
  const merged = mergeCommunityLists([finalRecord], localMap[cleanId] || []).slice(0, 50);
  localMap[cleanId] = merged;
  writeLocalCommunityMap(localMap);

  return {
    report: finalRecord,
    storageMode,
    reports: merged,
  };
}

const ttsAudioCache = new Map();

export async function fetchNeuralVoiceAdvisory({ text, lang = "en", gender = "female" }) {
  const cleanText = String(text || "").trim();
  if (!cleanText) throw new Error("Empty speech text");
  const key = `v3:${lang}:${gender}:${cleanText}`;
  if (ttsAudioCache.has(key)) {
    return ttsAudioCache.get(key);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 22000);
  try {
    const res = await fetch(`${API_BASE}/tts`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ text: cleanText, lang, gender }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`TTS HTTP ${res.status}`);
    }
    const doc = await res.json();
    if (!doc?.audio_base64) {
      throw new Error("Missing audio_base64");
    }
    const dataUrl = `data:${doc.mime || "audio/mpeg"};base64,${doc.audio_base64}`;
    const entry = { dataUrl, voice: doc.voice, engine: doc.engine };
    ttsAudioCache.set(key, entry);
    if (ttsAudioCache.size > 40) {
      const oldest = ttsAudioCache.keys().next().value;
      ttsAudioCache.delete(oldest);
    }
    return entry;
  } finally {
    clearTimeout(timer);
  }
}
