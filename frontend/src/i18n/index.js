import en from "./en.json";
import hi from "./hi.json";
import mr from "./mr.json";
import pa from "./pa.json";
import ta from "./ta.json";

export const LANGUAGES = [
  { code: "en", label: "EN" },
  { code: "hi", label: "हिन्दी" },
  { code: "mr", label: "मराठी" },
  { code: "pa", label: "ਪੰਜਾਬੀ" },
  { code: "ta", label: "தமிழ்" },
];

const DICTIONARIES = { en, hi, mr, pa, ta };

export function getDictionary(lang) {
  return DICTIONARIES[lang] || DICTIONARIES.en;
}
