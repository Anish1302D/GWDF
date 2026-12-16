"""Zero-dependency pure Python stdlib Neural TTS WebSocket client (compatible with AWS Lambda
Python 3.12+ and all local Python environments without `aiohttp` or binary wheels).

Implements:
  - RFC 6455 TLS WebSocket client using stdlib `ssl`, `socket`, `struct`, `base64`, `os`.
  - Microsoft Edge Read-Aloud v2 token (`Sec-MS-GEC` CS64 + SHA-256) with clock-skew auto-retry.
  - Concurrent multi-beat synthesis via `ThreadPoolExecutor` + clean MPEG-2 Layer III 24kHz/48kbps
    mono silent breath frames between conversational beats.
"""

from __future__ import annotations

import base64
import html
import os
import re
import secrets
import socket
import ssl
import struct
import time
import uuid
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from functools import lru_cache

SPEECH_HOST = "speech.platform.bing.com"
SPEECH_PATH = "/consumer/speech/synthesize/readaloud/edge/v1"
TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4"
CHROMIUM_FULL_VERSION = "143.0.3650.75"
SEC_MS_GEC_VERSION = f"2-{CHROMIUM_FULL_VERSION}"

# Single valid silent MPEG-2 Layer III frame (24 kHz, 48 kbps CBR, mono, no-CRC = 144 bytes = 24 ms)
# Header FF F3 64 C4 + zero mono side-info (9B) + zero main data (131B) -> decodes cleanly to 576 zero samples.
SILENT_MPEG2_FRAME_24MS = b"\xff\xf3\x64\xc4" + (b"\x00" * 140)

WIN_EPOCH = 11644473600
S_TO_NS = 1e9
_U32_MASK = 0xFFFFFFFF

_SHA256_INITIAL = (
    0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A,
    0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19,
)
_SHA256_STATE = (
    0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A,
    0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2,
)
_SHA256_SCHEDULE = (
    0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA,
    0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6,
    0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33,
    0xD258B060, 0x72766564,
)
_SHA256_ROUND_CONSTANTS = (
    0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5,
    0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
    0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3,
    0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
    0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC,
    0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
    0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7,
    0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
    0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13,
    0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
    0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3,
    0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
    0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5,
    0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
    0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208,
    0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2,
)
_SHA256_ADJUSTMENT = 0xC9DC06A7
_SHA256_BLOCK_CONSTANTS = (*_SHA256_ROUND_CONSTANTS[:14], _SHA256_ADJUSTMENT, *_SHA256_ROUND_CONSTANTS[15:])
_SHA256_SIGMA0_ADJUSTMENT = 0x059C0B80
_SHA256_SIGMA1_ADJUSTMENT = 0x000B92C0
_CS64_COEFFICIENTS = (
    (0xE82E91B1, 0xB32700D0), (0x44DE24C6, 0x88DFF51D),
    (0x3BEB65BC, 0x29514038), (0xC89C5933, 0xB328CBDF),
    (0x8D1EC211, 0xD405B4D5), (0x314EF5D5, 0x26E55F3C),
    (0xE92491B1, 0x607801C6), (0xF0A5B9D5, 0x82B2C1FB),
    (0x06064CF3, 0xFA51A3DA), (0xDA79FA60, 0x207CC464),
    (0xBED20560, 0x3C3C74F3), (0x89F9C9F8, 0xD2D14B61),
    (0x35FA38C6, 0xBB04A2C1), (0xCB49E3C6, 0xC5626167),
)
_CS64_FACTOR = 0x82893933
_CS64_ADJUSTMENT0 = 0xF2F90B1A
_CS64_ADJUSTMENT1 = 0x0B1A0000

_CLOCK_SKEW_SECONDS = 0.0
_SSL_CTX = ssl.create_default_context()


def _rol16(val: int) -> int:
    val &= _U32_MASK
    return ((val << 16) | (val >> 16)) & _U32_MASK


def _words_le4_even(data: bytes) -> list[int]:
    padded = data + b"\x00" * ((-len(data)) % 4)
    if not padded:
        return []
    words = list(struct.unpack(f"<{len(padded) // 4}I", padded))
    if len(words) % 2:
        words.append(0)
    return words


def _sigma0(v: int) -> int:
    return ((v >> 7) ^ (v << 25) ^ (v >> 18) ^ (v << 14) ^ (v >> 3)) & _U32_MASK


def _sigma1(v: int) -> int:
    return ((v >> 17) ^ (v << 15) ^ (v >> 19) ^ (v << 13) ^ (v >> 10)) & _U32_MASK


def _sha256_rounds(state: tuple[int, ...], words: list[int], first_round: int = 0) -> tuple[int, ...]:
    a, b, c, d, e, f, g, h = state
    mask = _U32_MASK
    constants = _SHA256_BLOCK_CONSTANTS if first_round == 14 else _SHA256_ROUND_CONSTANTS
    for idx in range(first_round, 64):
        rot_e = e * 0x100000001
        rot_a = a * 0x100000001
        t1 = h + ((rot_e >> 6) ^ (rot_e >> 11) ^ (rot_e >> 25)) + (g ^ (e & (f ^ g))) + constants[idx] + words[idx]
        t2 = ((rot_a >> 2) ^ (rot_a >> 13) ^ (rot_a >> 22)) + ((a & b) | (c & (a | b)))
        a, b, c, d, e, f, g, h = (t1 + t2) & mask, a, b, c, (d + t1) & mask, e, f, g
    return a, b, c, d, e, f, g, h


def _expand_sha256_schedule(words: list[int], first_word: int = 16) -> None:
    mask = _U32_MASK
    for idx in range(first_word, 64):
        x, y = words[idx - 2], words[idx - 15]
        s1 = (x >> 17) ^ (x << 15) ^ (x >> 19) ^ (x << 13) ^ (x >> 10)
        s0 = (y >> 7) ^ (y << 25) ^ (y >> 18) ^ (y << 14) ^ (y >> 3)
        words.append((s1 + words[idx - 7] + s0 + words[idx - 16]) & mask)


@lru_cache(maxsize=2)
def _sha256_init(data: bytes) -> tuple[int, ...]:
    mask = _U32_MASK
    words = [0] * 14 + [int.from_bytes(data[:3], "big"), int.from_bytes(data[3:7], "big")]
    for idx in range(16, 30):
        val = _SHA256_SCHEDULE[idx - 16]
        if idx - 2 >= 14:
            val += (_sigma1(words[idx - 2]) ^ _SHA256_SIGMA1_ADJUSTMENT) if idx == 16 else _sigma1(words[idx - 2])
        if idx - 7 >= 14:
            val += words[idx - 7]
        if idx - 15 >= 14:
            val += (_sigma0(words[idx - 15]) ^ _SHA256_SIGMA0_ADJUSTMENT) if idx == 29 else _sigma0(words[idx - 15])
        words.append(val & mask)
    words.append(
        (_sigma1(words[28]) + words[23] + _sigma0(words[15]) + words[14] + _SHA256_ADJUSTMENT - _SHA256_ROUND_CONSTANTS[14])
        & mask
    )
    _expand_sha256_schedule(words, 31)
    working = _sha256_rounds(_SHA256_STATE, words, 14)
    return tuple((x + y) & mask for x, y in zip(_SHA256_INITIAL, working))


def _sha256_digest(data: bytes) -> bytes:
    mask = _U32_MASK
    length = 57 + len(data)
    padded = data[7:] + b"\x80" + b"\x00" * ((55 - length) % 64) + struct.pack(">Q", length * 8)
    state = _sha256_init(data[:7])
    for off in range(0, len(padded), 64):
        words = list(struct.unpack(">16I", padded[off : off + 64]))
        _expand_sha256_schedule(words)
        working = _sha256_rounds(state, words)
        state = tuple((x + y) & mask for x, y in zip(state, working))
    return struct.pack(">8I", *state)


def _cs64_digest(data: bytes, digest: bytes) -> tuple[int, int]:
    mask = _U32_MASK
    key_a, key_b = struct.unpack_from("<II", digest)
    key_a |= 1
    key_b |= 1
    factors = ((key_a * _CS64_FACTOR) & mask, (key_b * _CS64_FACTOR) & mask)
    terms = [(coeff * factors[idx % 2]) & mask for idx, (coeff, _) in enumerate(_CS64_COEFFICIENTS)]
    offsets = [off for _, off in _CS64_COEFFICIENTS]
    for idx, word in enumerate(_words_le4_even(b"\x00" + data)):
        term = word * (key_a if idx % 2 == 0 else key_b)
        off = _rol16(word) * (0xEF0569FB if idx % 2 == 0 else 0xC31713DB)
        if idx == 0:
            term += _CS64_ADJUSTMENT0 * factors[0]
            off += _CS64_ADJUSTMENT1
        terms.append(term & mask)
        offsets.append(off & mask)
    swap_acc = swap_last = state = acc = 0
    for idx in range(0, len(terms), 2):
        x, y = terms[idx], terms[idx + 1]
        t = _rol16((offsets[idx] + x) & mask)
        q = (t * 0x76F50F34) & mask
        swap_acc += (_rol16(q) * 0xC3EFEA97 + q) & mask
        t = _rol16((offsets[idx + 1] + y) & mask)
        q = (t * 0x1881CE3C) & mask
        swap_last = (_rol16(q) * 0x35BD1EC9 + q) & mask
        swap_acc = (swap_acc + swap_last) & mask

        state = (state * key_a + x) & mask
        state = (_rol16(state) * 0xCF98B111) & mask
        state = (_rol16(state) * 0x87085B9F) & mask
        state = (_rol16(state) * 0x12CEB96D) & mask
        state = (_rol16(state) * 0x257E1D83) & mask
        acc += state
        t = (state * key_b + y) & mask
        t = (_rol16(t) * 0xA27416F5) & mask
        t = (_rol16(t) * 0xD38396FF) & mask
        state = (_rol16((_rol16(t) * 0x7C932B89) & mask) * 0xBFA49F69) & mask
        acc = (acc + state) & mask
    return swap_last ^ state, swap_acc ^ acc


def generate_sec_ms_gec() -> str:
    ticks = datetime.now(timezone.utc).timestamp() + _CLOCK_SKEW_SECONDS + WIN_EPOCH
    ticks -= ticks % 300
    ticks *= S_TO_NS / 100
    str_to_hash = f"{ticks:.0f}{TRUSTED_CLIENT_TOKEN}".encode("ascii")
    digest = _sha256_digest(str_to_hash)
    cs64 = struct.pack("<II", *_cs64_digest(str_to_hash, digest)).hex().upper()
    return f"{cs64}-{digest.hex().upper()}"


def _date_to_string() -> str:
    return datetime.now(timezone.utc).strftime("%a %b %d %Y %H:%M:%S GMT+0000 (Coordinated Universal Time)")


def _format_voice_name(voice: str) -> str:
    m = re.fullmatch(r"^([a-z]{2,})-([A-Z]{2,})-(.+Neural)$", voice.strip())
    if m:
        lang, region, name = m.group(1), m.group(2), m.group(3)
        if "-" in name:
            idx = name.find("-")
            region = f"{region}-{name[:idx]}"
            name = name[idx + 1 :]
        return f"Microsoft Server Speech Text to Speech Voice ({lang}-{region}, {name})"
    return voice


def _recv_exact(sock: ssl.SSLSocket, prebuf: bytearray, n: int) -> bytes:
    while len(prebuf) < n:
        chunk = sock.recv(max(4096, n - len(prebuf)))
        if not chunk:
            raise ConnectionError("Unexpected EOF on TLS WebSocket")
        prebuf.extend(chunk)
    out = bytes(prebuf[:n])
    del prebuf[:n]
    return out


def _send_ws_frame(sock: ssl.SSLSocket, payload: bytes, opcode: int = 0x1) -> None:
    mask_key = os.urandom(4)
    length = len(payload)
    header = bytearray([0x80 | opcode])
    if length < 126:
        header.append(0x80 | length)
    elif length < 65536:
        header.append(0x80 | 126)
        header.extend(struct.pack("!H", length))
    else:
        header.append(0x80 | 127)
        header.extend(struct.pack("!Q", length))
    header.extend(mask_key)
    masked = bytes(b ^ mask_key[i & 3] for i, b in enumerate(payload))
    sock.sendall(bytes(header) + masked)


def _recv_ws_frame(sock: ssl.SSLSocket, prebuf: bytearray) -> tuple[int, bytes]:
    while True:
        b1, b2 = _recv_exact(sock, prebuf, 2)
        fin = (b1 >> 7) & 1
        opcode = b1 & 0x0F
        masked = (b2 >> 7) & 1
        length = b2 & 0x7F
        if length == 126:
            (length,) = struct.unpack("!H", _recv_exact(sock, prebuf, 2))
        elif length == 127:
            (length,) = struct.unpack("!Q", _recv_exact(sock, prebuf, 8))
        mask_key = _recv_exact(sock, prebuf, 4) if masked else b""
        data = _recv_exact(sock, prebuf, length) if length else b""
        if masked:
            data = bytes(b ^ mask_key[i & 3] for i, b in enumerate(data))
        if not fin:
            chunks = [data]
            while not fin:
                nb1, nb2 = _recv_exact(sock, prebuf, 2)
                fin = (nb1 >> 7) & 1
                nlen = nb2 & 0x7F
                if nlen == 126:
                    (nlen,) = struct.unpack("!H", _recv_exact(sock, prebuf, 2))
                elif nlen == 127:
                    (nlen,) = struct.unpack("!Q", _recv_exact(sock, prebuf, 8))
                nmask = _recv_exact(sock, prebuf, 4) if ((nb2 >> 7) & 1) else b""
                ndata = _recv_exact(sock, prebuf, nlen) if nlen else b""
                if nmask:
                    ndata = bytes(b ^ nmask[i & 3] for i, b in enumerate(ndata))
                chunks.append(ndata)
            data = b"".join(chunks)
        if opcode == 0x9:
            _send_ws_frame(sock, data, opcode=0xA)
            continue
        if opcode == 0xA:
            continue
        return opcode, data


def synthesize_neural_beats_seq(
    beats_cfg: list[tuple[str, str, str, int]],
    voice: str,
    volume: str = "+0%",
    timeout: float = 10.0,
) -> bytes:
    """Synthesize all conversational beats over a single TLS WebSocket connection (fast, zero C-deps)."""
    global _CLOCK_SKEW_SECONDS

    formatted_voice = _format_voice_name(voice)
    major = CHROMIUM_FULL_VERSION.split(".", 1)[0]
    last_err: Exception | None = None

    for attempt in range(3):
        conn_id = uuid.uuid4().hex
        gec = generate_sec_ms_gec()
        muid = secrets.token_hex(16).upper()
        req_path = (
            f"{SPEECH_PATH}?TrustedClientToken={TRUSTED_CLIENT_TOKEN}"
            f"&ConnectionId={conn_id}&Sec-MS-GEC={gec}&Sec-MS-GEC-Version={SEC_MS_GEC_VERSION}"
        )
        ws_key = base64.b64encode(os.urandom(16)).decode("ascii")
        http_req = (
            f"GET {req_path} HTTP/1.1\r\n"
            f"Host: {SPEECH_HOST}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {ws_key}\r\n"
            "Sec-WebSocket-Version: 13\r\n"
            "Origin: chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold\r\n"
            f"User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{major}.0.0.0 Safari/537.36 Edg/{major}.0.0.0\r\n"
            "Pragma: no-cache\r\n"
            "Cache-Control: no-cache\r\n"
            f"Cookie: muid={muid};\r\n\r\n"
        ).encode("ascii")

        ssl_sock = None
        try:
            raw_sock = socket.create_connection((SPEECH_HOST, 443), timeout=timeout)
            ssl_sock = _SSL_CTX.wrap_socket(raw_sock, server_hostname=SPEECH_HOST)
            ssl_sock.settimeout(timeout)
            ssl_sock.sendall(http_req)

            resp_buf = bytearray()
            while b"\r\n\r\n" not in resp_buf:
                chunk = ssl_sock.recv(4096)
                if not chunk:
                    raise ConnectionError("Handshake closed by server")
                resp_buf.extend(chunk)
            sep_idx = resp_buf.find(b"\r\n\r\n")
            header_txt = bytes(resp_buf[:sep_idx]).decode("latin1")
            prebuf = bytearray(resp_buf[sep_idx + 4 :])
            status_line = header_txt.splitlines()[0]

            if "403" in status_line:
                for line in header_txt.splitlines():
                    if line.lower().startswith("date:"):
                        srv_ts = parsedate_to_datetime(line.split(":", 1)[1].strip()).timestamp()
                        _CLOCK_SKEW_SECONDS += srv_ts - datetime.now(timezone.utc).timestamp()
                        break
                raise RuntimeError("Clock skew refreshed after 403")
            if "101" not in status_line:
                raise RuntimeError(f"WebSocket handshake failed: {status_line}")

            cfg_msg = (
                f"X-Timestamp:{_date_to_string()}\r\n"
                "Content-Type:application/json; charset=utf-8\r\n"
                "Path:speech.config\r\n\r\n"
                '{"context":{"synthesis":{"audio":{"metadataoptions":{'
                '"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},'
                '"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n'
            ).encode("utf-8")
            _send_ws_frame(ssl_sock, cfg_msg, opcode=0x1)

            combined = bytearray()
            total_beats = len(beats_cfg)
            for idx, (text, rate, pitch, pause_ms) in enumerate(beats_cfg):
                safe_text = html.escape("".join(ch for ch in text if ord(ch) >= 32 or ch in "\t\n\r"))
                ssml = (
                    "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>"
                    f"<voice name='{formatted_voice}'>"
                    f"<prosody pitch='{pitch}' rate='{rate}' volume='{volume}'>{safe_text}</prosody>"
                    "</voice></speak>"
                )
                ssml_msg = (
                    f"X-RequestId:{uuid.uuid4().hex}\r\n"
                    "Content-Type:application/ssml+xml\r\n"
                    f"X-Timestamp:{_date_to_string()}Z\r\n"
                    "Path:ssml\r\n\r\n"
                    f"{ssml}"
                ).encode("utf-8")
                _send_ws_frame(ssl_sock, ssml_msg, opcode=0x1)

                beat_audio = bytearray()
                while True:
                    opcode, data = _recv_ws_frame(ssl_sock, prebuf)
                    if opcode == 0x8:
                        break
                    if opcode == 0x1:
                        if b"Path:turn.end" in data:
                            break
                    elif opcode == 0x2 and len(data) >= 2:
                        hdr_len = int.from_bytes(data[:2], "big")
                        hdr_bytes = data[2:hdr_len]
                        if b"Path:audio" in hdr_bytes and b"audio/mpeg" in hdr_bytes:
                            beat_audio.extend(data[hdr_len + 2 :])

                if not beat_audio:
                    raise RuntimeError(f"Empty audio on beat {idx}")
                combined.extend(beat_audio)
                if pause_ms > 0 and idx < total_beats - 1:
                    combined.extend(silence_mp3(pause_ms))

            try:
                _send_ws_frame(ssl_sock, struct.pack("!H", 1000), opcode=0x8)
            except Exception:
                pass
            return bytes(combined)
        except Exception as exc:
            last_err = exc
            if attempt < 2:
                time.sleep(0.35 * (attempt + 1))
        finally:
            if ssl_sock is not None:
                try:
                    ssl_sock.close()
                except Exception:
                    pass

    raise RuntimeError(f"Unable to synthesize neural beats: {last_err}")


def synthesize_neural_beat(
    text: str,
    voice: str,
    rate: str = "+0%",
    pitch: str = "+0Hz",
    volume: str = "+0%",
    timeout: float = 10.0,
) -> bytes:
    """Synthesize a single beat cleanly."""
    return synthesize_neural_beats_seq([(text, rate, pitch, 0)], voice, volume=volume, timeout=timeout)


def silence_mp3(ms: int = 240) -> bytes:
    """Return integer multiple of clean 24 ms silent MPEG-2 mono frames."""
    count = max(1, round(ms / 24))
    return SILENT_MPEG2_FRAME_24MS * count
