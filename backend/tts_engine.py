"""Humanized Conversational Indian Neural Text-to-Speech Engine for WellCast.

Key Humanization Features:
  1. Distinct Expressive Female ("Didi") & Male ("Dada") Indian Neural Voices Everywhere:
     Uses our zero-dependency pure-stdlib WebSocket neural client (`edge_neural_client.py`)
     so AWS Lambda AND local dev BOTH run distinct expressive Indian female & male voices:
       - Marathi:   mr-IN-AarohiNeural (Tai)      vs mr-IN-ManoharNeural (Dada)
       - Hindi:     hi-IN-SwaraNeural (Didi)      vs hi-IN-MadhurNeural (Bhaiya)
       - English:   en-IN-NeerjaExpressiveNeural  vs en-IN-PrabhatNeural
       - Kannada:   kn-IN-SapnaNeural (Akka)      vs kn-IN-GaganNeural (Anna)
       - Tamil:     ta-IN-PallaviNeural (Akka)    vs ta-IN-ValluvarNeural (Anna)
       - Telugu:    te-IN-ShrutiNeural (Akka)     vs te-IN-MohanNeural (Anna)
       - Malayalam: ml-IN-SobhanaNeural (Chechi)  vs ml-IN-MidhunNeural (Chettan)
       - Gujarati:  gu-IN-DhwaniNeural (Didi)     vs gu-IN-NiranjanNeural (Bhai)
       - Bengali:   bn-IN-TanishaaNeural (Didi)   vs bn-IN-BashkarNeural (Dada)
       - Urdu:      ur-IN-GulNeural (Baji)        vs ur-IN-SalmanNeural (Bhai)
       - Nepali:    ne-NP-HemkalaNeural (Didi)    vs ne-NP-SagarNeural (Dai)
       - Punjabi:   wavenet-pa (Bhen, female)     vs hi-IN-MadhurNeural (Veer, male)
  2. Native Indic Place-Name Phonetic Transliteration:
     Converts ASCII block & district names (e.g. "Hingna", "Nagpur") into the target Indian
     script before synthesis so voices never abruptly switch into a robotic English accent mid-sentence.
  3. Natural Breathing Pauses & Conversational Prosody Contour:
     Synthesizes 4 dialogue beats concurrently with persona-tuned rate/pitch micro-contours
     and inserts 240-312 ms clean silent MPEG-2 breath pauses between beats.
"""

from __future__ import annotations

import base64
import json
import re
import sys
import urllib.parse
import urllib.request
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from typing import Any

try:
    from backend.edge_neural_client import silence_mp3, synthesize_neural_beat
except ImportError:
    from edge_neural_client import silence_mp3, synthesize_neural_beat  # type: ignore

EDGE_NEURAL_VOICES: dict[str, tuple[str, str]] = {
    "en": ("en-IN-NeerjaExpressiveNeural", "en-IN-PrabhatNeural"),
    "mr": ("mr-IN-AarohiNeural", "mr-IN-ManoharNeural"),
    "kok": ("mr-IN-AarohiNeural", "mr-IN-ManoharNeural"),
    "hi": ("hi-IN-SwaraNeural", "hi-IN-MadhurNeural"),
    "mai": ("hi-IN-SwaraNeural", "hi-IN-MadhurNeural"),
    "doi": ("hi-IN-SwaraNeural", "hi-IN-MadhurNeural"),
    "sa": ("hi-IN-SwaraNeural", "hi-IN-MadhurNeural"),
    "brx": ("hi-IN-SwaraNeural", "hi-IN-MadhurNeural"),
    "or": ("hi-IN-SwaraNeural", "hi-IN-MadhurNeural"),
    "sat": ("hi-IN-SwaraNeural", "hi-IN-MadhurNeural"),
    "bn": ("bn-IN-TanishaaNeural", "bn-IN-BashkarNeural"),
    "as": ("bn-IN-TanishaaNeural", "bn-IN-BashkarNeural"),
    "mni": ("bn-IN-TanishaaNeural", "bn-IN-BashkarNeural"),
    "gu": ("gu-IN-DhwaniNeural", "gu-IN-NiranjanNeural"),
    "kn": ("kn-IN-SapnaNeural", "kn-IN-GaganNeural"),
    "ml": ("ml-IN-SobhanaNeural", "ml-IN-MidhunNeural"),
    "ta": ("ta-IN-PallaviNeural", "ta-IN-ValluvarNeural"),
    "te": ("te-IN-ShrutiNeural", "te-IN-MohanNeural"),
    "ur": ("ur-IN-GulNeural", "ur-IN-SalmanNeural"),
    "ks": ("ur-IN-GulNeural", "ur-IN-SalmanNeural"),
    "sd": ("ur-IN-GulNeural", "ur-IN-SalmanNeural"),
    "ne": ("ne-NP-HemkalaNeural", "ne-NP-SagarNeural"),
}

WAVENET_LANG_MAP: dict[str, str] = {
    "en": "en-IN",
    "hi": "hi",
    "mr": "mr",
    "kok": "mr",
    "mai": "hi",
    "doi": "hi",
    "sa": "hi",
    "brx": "hi",
    "or": "hi",
    "sat": "hi",
    "bn": "bn",
    "as": "bn",
    "mni": "bn",
    "gu": "gu",
    "kn": "kn",
    "ml": "ml",
    "pa": "pa",
    "ta": "ta",
    "te": "te",
    "ur": "ur",
    "ks": "ur",
    "sd": "ur",
    "ne": "ne",
}

# Conversational pacing & pitch contours + natural breathing pauses (ms) between thoughts
FEMALE_BEAT_PROSODY: list[tuple[str, str, int]] = [
    ("-2%", "+2Hz", 264),  # Beat 0: warm conversational greeting
    ("-6%", "+0Hz", 336),  # Beat 1: empathetic ground observation
    ("-3%", "+2Hz", 288),  # Beat 2: practical, caring farm advice
    ("-5%", "+0Hz", 0),    # Beat 3: reassuring unhurried sign-off
]

MALE_BEAT_PROSODY: list[tuple[str, str, int]] = [
    ("-4%", "-2Hz", 264),  # Beat 0: warm elder-brother greeting
    ("-8%", "-4Hz", 336),  # Beat 1: calm, grounded observation check
    ("-5%", "-2Hz", 288),  # Beat 2: practical advice
    ("-7%", "-4Hz", 0),    # Beat 3: unhurried reassuring sign-off
]

KNOWN_DEVANAGARI_PLACES: dict[str, str] = {
    "maharashtra": "महाराष्ट्र",
    "nagpur": "नागपूर",
    "hingna": "हिंगणा",
    "pune": "पुणे",
    "baramati": "बारामती",
    "amravati": "अमरावती",
    "achalpur": "अचलपूर",
    "buldhana": "बुलढाणा",
    "khamgaon": "खामगाव",
    "solapur": "सोलापूर",
    "pandharpur": "पंढरपूर",
    "nashik": "नाशिक",
    "ahilyanagar": "अहिल्यानगर",
    "ahmednagar": "अहमदनगर",
    "aurangabad": "औरंगाबाद",
    "chhatrapati": "छत्रपती",
    "sambhajinagar": "संभाजीनगर",
    "jalgaon": "जळगाव",
    "kolhapur": "कोल्हापूर",
    "satara": "सातारा",
    "sangli": "सांगली",
    "latur": "लातूर",
    "beed": "बीड",
    "nanded": "नांदेड",
    "wardha": "वर्धा",
    "yavatmal": "यवतमाळ",
    "akola": "अकोला",
    "thane": "ठाणे",
    "raigad": "रायगड",
    "ratnagiri": "रत्नागिरी",
    "sindhudurg": "सिंधुदुर्ग",
    "mumbai": "मुंबई",
    "punjab": "पंजाब",
    "moga": "मोगा",
    "nihal": "निहाल",
    "singhwala": "सिंगवाला",
    "amritsar": "अमृतसर",
    "patiala": "पटियाला",
    "samana": "समाना",
    "ajmer": "अजमेर",
    "pisangan": "पीसांगन",
    "jodhpur": "जोधपूर",
    "balesar": "बालेसर",
    "jaipur": "जयपूर",
    "charkhi": "चरखी",
    "dadri": "दादरी",
    "fatehabad": "फतेहाबाद",
    "tohana": "टोहाना",
    "ludhiana": "लुधियाना",
    "hisar": "हिसार",
    "karnal": "करनाल",
    "indore": "इंदौर",
    "bhopal": "भोपाल",
    "ujjain": "उज्जैन",
    "lucknow": "लखनऊ",
    "varanasi": "वाराणसी",
    "patna": "पटना",
    "rajkot": "राजकोट",
    "ahmedabad": "अहमदाबाद",
    "surat": "सूरत",
    "vadodara": "वडोदरा",
    "bengaluru": "बेंगलुरु",
    "mysuru": "मैसूरु",
    "belagavi": "बेळगावी",
    "hyderabad": "हैदराबाद",
    "warangal": "वारंगल",
    "chennai": "चेन्नई",
    "coimbatore": "कोयंबतूर",
    "madurai": "मदुरै",
    "kolkata": "कोलकाता",
}

BRAHMIC_OFFSETS: dict[str, int] = {
    "gu": 0x0180,
    "pa": 0x0100,
    "bn": 0x0080,
    "as": 0x0080,
    "mni": 0x0080,
    "te": 0x0300,
    "kn": 0x0380,
    "ml": 0x0400,
}

_CONSONANTS_DEVA: list[tuple[str, str]] = [
    ("ksh", "क्ष"), ("dny", "ज्ञ"), ("gya", "ज्ञ"), ("chh", "छ"),
    ("sh", "श"), ("kh", "ख"), ("gh", "घ"), ("ch", "च"), ("jh", "झ"),
    ("th", "थ"), ("dh", "ध"), ("ph", "फ"), ("bh", "भ"), ("ng", "ंग"),
    ("nk", "ंक"), ("nt", "ंत"), ("nd", "ंद"), ("mb", "ंब"), ("mp", "ंप"),
    ("k", "क"), ("g", "ग"), ("c", "क"), ("j", "ज"), ("t", "त"),
    ("d", "द"), ("n", "न"), ("p", "प"), ("f", "फ"), ("b", "ब"),
    ("m", "म"), ("y", "य"), ("r", "र"), ("l", "ल"), ("v", "व"),
    ("w", "व"), ("s", "स"), ("z", "ज़"), ("h", "ह"), ("q", "क"), ("x", "क्स"),
]

_VOWELS_INDEP_DEVA: list[tuple[str, str]] = [
    ("aa", "आ"), ("ee", "ई"), ("oo", "ऊ"), ("ai", "ऐ"), ("au", "औ"), ("ou", "औ"),
    ("a", "अ"), ("i", "इ"), ("u", "उ"), ("e", "ए"), ("o", "ओ"),
]

_VOWELS_MATRA_DEVA: list[tuple[str, str]] = [
    ("aa", "ा"), ("ee", "ी"), ("oo", "ू"), ("ai", "ै"), ("au", "ौ"), ("ou", "ौ"),
    ("a", ""), ("i", "ि"), ("u", "ु"), ("e", "े"), ("o", "ो"),
]


def _latin_word_to_devanagari(word: str) -> str:
    low = word.lower()
    if low in KNOWN_DEVANAGARI_PLACES:
        return KNOWN_DEVANAGARI_PLACES[low]
    out: list[str] = []
    i = 0
    n = len(low)
    while i < n:
        ch = low[i]
        if not ch.isalpha():
            out.append(ch)
            i += 1
            continue
        c_match = None
        for pat, deva_c in _CONSONANTS_DEVA:
            if low.startswith(pat, i):
                c_match = (pat, deva_c)
                break
        if c_match:
            pat, deva_c = c_match
            i += len(pat)
            if deva_c.startswith("ं"):
                out.append(deva_c)
                continue
            v_match = None
            for vpat, matra in _VOWELS_MATRA_DEVA:
                if low.startswith(vpat, i):
                    v_match = (vpat, matra)
                    break
            if v_match:
                vpat, matra = v_match
                i += len(vpat)
                out.append(deva_c + matra)
            else:
                out.append(deva_c + ("्" if (i < n and low[i].isalpha()) else ""))
        else:
            v_ind = None
            for vpat, indep in _VOWELS_INDEP_DEVA:
                if low.startswith(vpat, i):
                    v_ind = (vpat, indep)
                    break
            if v_ind:
                out.append(v_ind[1])
                i += len(v_ind[0])
            else:
                out.append(ch)
                i += 1
    return "".join(out)


def _deva_to_target_script(deva_str: str, lang: str) -> str:
    if lang in ("mr", "kok", "hi", "mai", "doi", "sa", "brx", "ne", "or", "sat"):
        return deva_str
    offset = BRAHMIC_OFFSETS.get(lang)
    if offset is None:
        return deva_str
    shifted: list[str] = []
    for ch in deva_str.replace("ज़", "ज"):
        cp = ord(ch)
        if 0x0901 <= cp <= 0x0939 or 0x093E <= cp <= 0x094D:
            shifted.append(chr(cp + offset))
        else:
            shifted.append(ch)
    return "".join(shifted)


def _gurmukhi_to_devanagari(text: str) -> str:
    """Map Gurmukhi script cleanly into Devanagari for male Punjabi synthesis when using hi-IN-MadhurNeural."""
    out: list[str] = []
    i = 0
    while i < len(text):
        ch = text[i]
        cp = ord(ch)
        if ch == "ੰ":  # tippi -> anusvara
            out.append("ं")
        elif ch == "ੱ":  # addak gemination marker -> duplicate next consonant via halant if present
            if i + 1 < len(text) and 0x0A15 <= ord(text[i + 1]) <= 0x0A39:
                nxt = chr(ord(text[i + 1]) - 0x0100)
                out.append(nxt + "्")
        elif 0x0A01 <= cp <= 0x0A4D:
            out.append(chr(cp - 0x0100))
        elif ch == "ੜ":
            out.append("ड़")
        elif ch == "ਸ਼":
            out.append("श")
        elif ch == "ਖ਼":
            out.append("ख़")
        elif ch == "ਗ਼":
            out.append("ग़")
        elif ch == "ਜ਼":
            out.append("ज़")
        elif ch == "ਫ਼":
            out.append("फ़")
        else:
            out.append(ch)
        i += 1
    return "".join(out)


def _transliterate_ascii_places(text: str, lang: str) -> str:
    if lang in ("en", "ta", "ur", "ks", "sd"):
        return text

    def _repl(match: re.Match[str]) -> str:
        return _deva_to_target_script(_latin_word_to_devanagari(match.group(0)), lang)

    return re.sub(r"\b[A-Za-z]{2,}\b", _repl, text)


_AUDIO_CACHE: OrderedDict[str, dict[str, Any]] = OrderedDict()
_MAX_CACHE_ITEMS = 64


def _prepare_conversational_beats(text: str, lang: str) -> list[str]:
    cleaned = (text or "").strip()
    cleaned = cleaned.replace(
        "/",
        " या " if lang in ("hi", "mai", "doi", "sa", "brx") else (" किंवा " if lang in ("mr", "kok") else " or "),
    )
    cleaned = cleaned.replace("m³", " cubic metres ")
    # Turn literary ellipses & em-dashes into clean natural comma/breath phrasing so TTS voices never read symbols awkwardly
    cleaned = cleaned.replace("...", ", ").replace("…", ", ").replace(" — ", ", ").replace("—", ", ")
    if lang == "as":
        cleaned = cleaned.replace("ৰ", "র").replace("ৱ", "ব")

    cleaned = _transliterate_ascii_places(cleaned, lang)

    if "||" in cleaned:
        raw_beats = [b.strip() for b in cleaned.split("||") if b.strip()]
    else:
        sents = [s.strip() for s in re.split(r"(?<=[।.!?])\s+", cleaned) if s.strip()]
        raw_beats = sents if len(sents) <= 4 else [sents[0], " ".join(sents[1:-2]), sents[-2], sents[-1]]

    return [re.sub(r"\s+", " ", b)[:420] for b in raw_beats if b]


def _synthesize_humanized_neural_beats(beats: list[str], voice_name: str, gender: str) -> bytes:
    contour = MALE_BEAT_PROSODY if gender == "male" else FEMALE_BEAT_PROSODY

    def _run_one(item: tuple[int, str]) -> bytes:
        idx, btext = item
        rate, pitch, pause_ms = contour[min(idx, len(contour) - 1)]
        audio = synthesize_neural_beat(btext, voice_name, rate=rate, pitch=pitch, timeout=5.0)
        if pause_ms > 0 and idx < len(beats) - 1:
            return audio + silence_mp3(pause_ms)
        return audio

    with ThreadPoolExecutor(max_workers=2) as pool:
        parts = list(pool.map(_run_one, list(enumerate(beats))))
    return b"".join(parts)


def _split_short_chunks(text: str, max_len: int = 172) -> list[str]:
    joined = text.replace("||", " ")
    parts = [p.strip() for p in re.split(r"(?<=[।.!?])\s+", joined) if p.strip()]
    chunks: list[str] = []
    for part in parts:
        rem = part
        while len(rem) > max_len:
            cut = rem.rfind(" ", 0, max_len)
            if cut <= 0:
                cut = max_len
            chunks.append(rem[:cut].strip())
            rem = rem[cut:].strip()
        if rem:
            chunks.append(rem)
    return chunks or [joined[:max_len]]


def _wavenet_fallback_mp3(beats: list[str], tl: str) -> bytes:
    buf = bytearray()
    for seg in _split_short_chunks(" ".join(beats)):
        qs = urllib.parse.urlencode({"ie": "UTF-8", "client": "gtx", "tl": tl, "q": seg, "ttsspeed": "0.96"})
        req = urllib.request.Request(
            f"https://translate.googleapis.com/translate_tts?{qs}",
            headers={"User-Agent": "Mozilla/5.0"},
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            buf.extend(resp.read())
    if not buf:
        raise RuntimeError("Fallback TTS returned empty audio")
    return bytes(buf)


def synthesize_speech_payload(text: str, lang: str = "en", gender: str = "female") -> dict[str, Any]:
    lang_clean = (lang or "en").strip().lower()
    gender_clean = "male" if (gender or "").strip().lower() == "male" else "female"
    beats = _prepare_conversational_beats(text, lang_clean)
    if not beats:
        raise ValueError("Text to synthesize cannot be empty.")

    cache_key = f"v3:{lang_clean}:{gender_clean}:{'|'.join(beats)}"
    if cache_key in _AUDIO_CACHE:
        _AUDIO_CACHE.move_to_end(cache_key)
        return _AUDIO_CACHE[cache_key]

    audio_bytes: bytes | None = None
    voice_used = ""
    engine_used = ""

    # Special handling for Punjabi male ("Dada / ਵੀਰ"): convert Gurmukhi -> Devanagari for warm Indian male MadhurNeural
    if lang_clean == "pa" and gender_clean == "male":
        try:
            deva_beats = [_gurmukhi_to_devanagari(b) for b in beats]
            audio_bytes = _synthesize_humanized_neural_beats(deva_beats, "hi-IN-MadhurNeural", "male")
            voice_used = "hi-IN-MadhurNeural(pa)"
            engine_used = "indian_neural_stdlib_v3"
        except Exception:
            audio_bytes = None
    elif lang_clean in EDGE_NEURAL_VOICES:
        female_v, male_v = EDGE_NEURAL_VOICES[lang_clean]
        target_voice = male_v if gender_clean == "male" else female_v
        try:
            audio_bytes = _synthesize_humanized_neural_beats(beats, target_voice, gender_clean)
            voice_used = target_voice
            engine_used = "indian_neural_stdlib_v3"
        except Exception:
            audio_bytes = None

    if not audio_bytes:
        tl = WAVENET_LANG_MAP.get(lang_clean, "en-IN")
        audio_bytes = _wavenet_fallback_mp3(beats, tl)
        voice_used = f"wavenet-{tl}"
        engine_used = "indian_wavenet_stdlib"

    result = {
        "audio_base64": base64.b64encode(audio_bytes).decode("ascii"),
        "mime": "audio/mpeg",
        "lang": lang_clean,
        "gender": gender_clean,
        "voice": voice_used,
        "engine": engine_used,
        "beats": len(beats),
    }
    _AUDIO_CACHE[cache_key] = result
    if len(_AUDIO_CACHE) > _MAX_CACHE_ITEMS:
        _AUDIO_CACHE.popitem(last=False)
    return result


def _cli_stdin() -> None:
    raw = sys.stdin.buffer.read().decode("utf-8", errors="replace")
    req = json.loads(raw or "{}")
    out = synthesize_speech_payload(
        text=str(req.get("text") or ""),
        lang=str(req.get("lang") or "en"),
        gender=str(req.get("gender") or "female"),
    )
    sys.stdout.buffer.write(json.dumps(out).encode("utf-8"))


if __name__ == "__main__":
    _cli_stdin()
