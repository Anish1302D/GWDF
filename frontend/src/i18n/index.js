import en from "./en.json";
import hi from "./hi.json";
import mr from "./mr.json";
import as from "./as.json";
import bn from "./bn.json";
import brx from "./brx.json";
import doi from "./doi.json";
import gu from "./gu.json";
import kn from "./kn.json";
import ks from "./ks.json";
import kok from "./kok.json";
import mai from "./mai.json";
import ml from "./ml.json";
import mni from "./mni.json";
import ne from "./ne.json";
import or from "./or.json";
import pa from "./pa.json";
import sa from "./sa.json";
import sat from "./sat.json";
import sd from "./sd.json";
import ta from "./ta.json";
import te from "./te.json";
import ur from "./ur.json";

export const DEFAULT_LANGUAGE = "en";
export const LANGUAGE_STORAGE_KEY = "wellcast_preferred_lang";

export const LANGUAGES = [
  { code: "en", label: "English", englishName: "English", dir: "ltr" },
  { code: "hi", label: "हिन्दी", englishName: "Hindi", dir: "ltr" },
  { code: "mr", label: "मराठी", englishName: "Marathi", dir: "ltr" },
  { code: "as", label: "অসমীয়া", englishName: "Assamese", dir: "ltr" },
  { code: "bn", label: "বাংলা", englishName: "Bengali", dir: "ltr" },
  { code: "brx", label: "बर'", englishName: "Bodo", dir: "ltr" },
  { code: "doi", label: "डोगरी", englishName: "Dogri", dir: "ltr" },
  { code: "gu", label: "ગુજરાતી", englishName: "Gujarati", dir: "ltr" },
  { code: "kn", label: "ಕನ್ನಡ", englishName: "Kannada", dir: "ltr" },
  { code: "ks", label: "کٲشُر", englishName: "Kashmiri", dir: "rtl" },
  { code: "kok", label: "कोंकणी", englishName: "Konkani", dir: "ltr" },
  { code: "mai", label: "मैथिली", englishName: "Maithili", dir: "ltr" },
  { code: "ml", label: "മലയാളം", englishName: "Malayalam", dir: "ltr" },
  { code: "mni", label: "ꯃꯩꯇꯩꯂꯣꯟ", englishName: "Manipuri (Meitei)", dir: "ltr" },
  { code: "ne", label: "नेपाली", englishName: "Nepali", dir: "ltr" },
  { code: "or", label: "ଓଡ଼ିଆ", englishName: "Odia", dir: "ltr" },
  { code: "pa", label: "ਪੰਜਾਬੀ", englishName: "Punjabi", dir: "ltr" },
  { code: "sa", label: "संस्कृतम्", englishName: "Sanskrit", dir: "ltr" },
  { code: "sat", label: "ᱥᱟᱱᱛᱟᱲᱤ", englishName: "Santali", dir: "ltr" },
  { code: "sd", label: "سنڌي", englishName: "Sindhi", dir: "rtl" },
  { code: "ta", label: "தமிழ்", englishName: "Tamil", dir: "ltr" },
  { code: "te", label: "తెలుగు", englishName: "Telugu", dir: "ltr" },
  { code: "ur", label: "اردو", englishName: "Urdu", dir: "rtl" },
];

const RAW_DICTIONARIES = {
  en,
  hi,
  mr,
  as,
  bn,
  brx,
  doi,
  gu,
  kn,
  ks,
  kok,
  mai,
  ml,
  mni,
  ne,
  or,
  pa,
  sa,
  sat,
  sd,
  ta,
  te,
  ur,
};

function mergeWithFallback(fallbackObj, targetObj) {
  if (!targetObj || typeof targetObj !== "object" || Array.isArray(targetObj)) {
    return targetObj ?? fallbackObj;
  }
  const merged = { ...fallbackObj };
  for (const [key, val] of Object.entries(targetObj)) {
    if (
      val &&
      typeof val === "object" &&
      !Array.isArray(val) &&
      fallbackObj[key] &&
      typeof fallbackObj[key] === "object" &&
      !Array.isArray(fallbackObj[key])
    ) {
      merged[key] = mergeWithFallback(fallbackObj[key], val);
    } else if (val !== undefined && val !== null && val !== "") {
      merged[key] = val;
    }
  }
  return merged;
}

const DICTIONARIES = Object.fromEntries(
  Object.entries(RAW_DICTIONARIES).map(([code, dict]) => [
    code,
    code === DEFAULT_LANGUAGE ? dict : mergeWithFallback(en, dict),
  ])
);

const LANGUAGE_META_BY_CODE = Object.fromEntries(
  LANGUAGES.map((item) => [item.code, item])
);

export function resolveLanguageCode(rawCode) {
  if (!rawCode || typeof rawCode !== "string") {
    return DEFAULT_LANGUAGE;
  }
  const normalized = rawCode.trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(DICTIONARIES, normalized)) {
    return normalized;
  }
  const baseSubtag = normalized.split(/[-_]/)[0];
  if (Object.prototype.hasOwnProperty.call(DICTIONARIES, baseSubtag)) {
    return baseSubtag;
  }
  return DEFAULT_LANGUAGE;
}

export function getInitialLanguage() {
  if (typeof window === "undefined") {
    return DEFAULT_LANGUAGE;
  }
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (saved) {
      return resolveLanguageCode(saved);
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return DEFAULT_LANGUAGE;
}

export function persistLanguage(langCode) {
  const validCode = resolveLanguageCode(langCode);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, validCode);
    } catch {
      // Ignore storage quota or privacy-mode errors
    }
  }
  return validCode;
}

export function getLanguageMeta(langCode) {
  const validCode = resolveLanguageCode(langCode);
  return LANGUAGE_META_BY_CODE[validCode] || LANGUAGE_META_BY_CODE[DEFAULT_LANGUAGE];
}

export function getDictionary(lang) {
  const validCode = resolveLanguageCode(lang);
  return DICTIONARIES[validCode] || DICTIONARIES[DEFAULT_LANGUAGE];
}

export function formatMessage(template, vars = {}) {
  if (typeof template !== "string") return "";
  return template.replace(/\{(\w+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) && vars[key] != null
      ? String(vars[key])
      : match
  );
}
