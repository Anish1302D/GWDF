"""Verification tests for 22 constitutional Indian languages + English i18n & advice catalog."""

from __future__ import annotations

import json
import re
from pathlib import Path

from ml.risk_rules import ADVICE_CATALOG, get_advice

REPO_ROOT = Path(__file__).resolve().parent.parent
I18N_DIR = REPO_ROOT / "frontend" / "src" / "i18n"

EXPECTED_22_INDIAN_CODES = {
    "as",
    "bn",
    "brx",
    "doi",
    "gu",
    "hi",
    "kn",
    "ks",
    "kok",
    "mai",
    "ml",
    "mni",
    "mr",
    "ne",
    "or",
    "pa",
    "sa",
    "sat",
    "sd",
    "ta",
    "te",
    "ur",
}
EXPECTED_ALL_CODES = {"en"} | EXPECTED_22_INDIAN_CODES


def _flatten(obj: dict, prefix: str = "") -> dict[str, str]:
    out: dict[str, str] = {}
    for k, v in obj.items():
        key = f"{prefix}.{k}" if prefix else k
        if isinstance(v, dict):
            out.update(_flatten(v, key))
        else:
            out[key] = str(v)
    return out


def test_ml_advice_catalog_covers_all_23_languages() -> None:
    for risk_class in ("Safe", "Watch", "Critical", "Insufficient Data"):
        advice = get_advice(risk_class)
        assert EXPECTED_ALL_CODES.issubset(advice.keys()), f"Missing codes for {risk_class}"
        for code in EXPECTED_ALL_CODES:
            assert advice[code].strip(), f"Empty advice for {risk_class}/{code}"
            assert advice[code] == ADVICE_CATALOG[risk_class][code]


def test_frontend_i18n_json_parity_and_advice_sync() -> None:
    en_data = json.loads((I18N_DIR / "en.json").read_text(encoding="utf-8"))
    en_flat = _flatten(en_data)
    placeholder_re = re.compile(r"\{(\w+)\}")

    for code in sorted(EXPECTED_ALL_CODES):
        lang_path = I18N_DIR / f"{code}.json"
        assert lang_path.is_file(), f"Missing dictionary file: {lang_path}"
        lang_data = json.loads(lang_path.read_text(encoding="utf-8"))
        lang_flat = _flatten(lang_data)

        assert set(lang_flat.keys()) == set(en_flat.keys()), f"Key mismatch in {code}.json"
        for k, en_val in en_flat.items():
            val = lang_flat[k]
            assert val.strip(), f"Empty string at {code}.json:{k}"
            assert sorted(placeholder_re.findall(val)) == sorted(placeholder_re.findall(en_val)), (
                f"Placeholder mismatch at {code}.json:{k}"
            )

        for risk_class in ("Safe", "Watch", "Critical", "Insufficient Data"):
            assert lang_data["advice"]["messages"][risk_class] == ADVICE_CATALOG[risk_class][code]
