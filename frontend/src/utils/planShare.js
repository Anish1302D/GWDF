/**
 * Shareable & verifiable Panchayat plan links.
 *
 * - encodePlanState / decodePlanState: compact, URL-safe base64 of the Action Mode inputs, so a
 *   printed QR code re-opens the exact same plan (same block, scenario, crop mix, interventions).
 * - planVerificationCode: deterministic FNV-1a fingerprint of the plan inputs + official forecast
 *   values. Re-opening the link recomputes the code; if a printout was edited, codes won't match.
 */

const ALLOWED_TABS = new Set(["farmer", "action", "compare", "planner"]);
const ALLOWED_SCENARIOS = new Set(["normal", "minus10", "minus20", "minus30"]);
const BLOCK_RE = /^[A-Z]{2}-[A-Z0-9]{3}-[0-9]{3}$/;

function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = typeof btoa === "function" ? btoa(bin) : Buffer.from(bin, "binary").toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s) {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("binary");
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function encodePlanState(plan) {
  const compact = {
    a: Number(plan.cultivatedArea) || 0,
    u: plan.areaUnit === "acres" ? "ac" : "ha",
    w: Number(plan.numBorewells) || 0,
    p: plan.pumpingLevelId || "moderate",
    c: plan.cropShares || {},
    i: plan.interventions || {},
  };
  return toBase64Url(JSON.stringify(compact));
}

export function decodePlanState(token) {
  if (!token || typeof token !== "string" || token.length > 4000) return null;
  try {
    const obj = JSON.parse(fromBase64Url(token));
    if (!obj || typeof obj !== "object") return null;
    const area = Number(obj.a);
    const wells = Number(obj.w);
    if (!Number.isFinite(area) || area < 0 || area > 1e6) return null;
    if (!Number.isFinite(wells) || wells < 0 || wells > 1e5) return null;
    const cropShares = {};
    for (const [k, v] of Object.entries(obj.c || {})) {
      const n = Number(v);
      if (/^[a-z_]{2,20}$/.test(k) && Number.isFinite(n) && n >= 0 && n <= 100) cropShares[k] = n;
    }
    const interventions = {};
    for (const [k, v] of Object.entries(obj.i || {})) {
      if (!/^[a-z_]{2,20}$/.test(k) || !v || typeof v !== "object") continue;
      const clean = { enabled: Boolean(v.enabled) };
      for (const f of ["count", "roofSqm", "coveragePct", "shiftPct"]) {
        if (v[f] != null && Number.isFinite(Number(v[f]))) clean[f] = Math.max(0, Number(v[f]));
      }
      interventions[k] = clean;
    }
    return {
      cultivatedArea: area,
      areaUnit: obj.u === "ac" ? "acres" : "ha",
      numBorewells: Math.round(wells),
      pumpingLevelId: typeof obj.p === "string" ? obj.p.slice(0, 20) : "moderate",
      cropShares,
      interventions,
    };
  } catch {
    return null;
  }
}

/** Read deep-link parameters (?tab=&block=&scenario=&lang=&plan=) safely. */
export function readDeepLink(search) {
  const out = {};
  try {
    const params = new URLSearchParams(search || "");
    const tab = params.get("tab");
    if (tab && ALLOWED_TABS.has(tab)) out.tab = tab;
    const block = (params.get("block") || "").toUpperCase();
    if (BLOCK_RE.test(block)) out.block = block;
    const scen = params.get("scenario");
    if (scen && ALLOWED_SCENARIOS.has(scen)) out.scenario = scen;
    const lang = params.get("lang");
    if (lang && /^[a-z]{2,3}$/.test(lang)) out.lang = lang;
    const plan = params.get("plan");
    if (plan) {
      const decoded = decodePlanState(plan);
      if (decoded) out.plan = decoded;
    }
  } catch {
    // ignore malformed URLs
  }
  return out;
}

export function buildPlanUrl(baseUrl, { block, scenario, lang, plan }) {
  const params = new URLSearchParams();
  params.set("tab", "action");
  if (block) params.set("block", block);
  if (scenario) params.set("scenario", scenario);
  if (lang) params.set("lang", lang);
  if (plan) params.set("plan", encodePlanState(plan));
  return `${baseUrl}?${params.toString()}`;
}

function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}

/** Deterministic 32-bit FNV-1a fingerprint, formatted WC-XXXX-XXXX. */
export function planVerificationCode({ block, scenario, plan, forecast }) {
  const payload = stableStringify({
    b: block || "",
    s: scenario || "",
    p: plan ? JSON.parse(fromBase64Url(encodePlanState(plan))) : {},
    f: forecast
      ? {
          d: forecast.predicted_depth_mbgl ?? null,
          l: forecast.lower_bound ?? null,
          u: forecast.upper_bound ?? null,
          r: forecast.risk_class ?? null,
          m: (forecast.model_refreshed_at || "").slice(0, 10),
        }
      : {},
  });
  let h = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const hex = h.toString(16).toUpperCase().padStart(8, "0");
  return `WC-${hex.slice(0, 4)}-${hex.slice(4)}`;
}
