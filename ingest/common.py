"""Utilidades compartidas por los ingestores."""
import json
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
SEED = ROOT / "data" / "seed"
WORK = ROOT / "data" / "work"
OUT = ROOT / "public" / "data"
for p in (RAW, WORK, OUT):
    p.mkdir(parents=True, exist_ok=True)

UA = {"User-Agent": "Mozilla/5.0 (atlas-sp; datos abiertos)"}

STOP = {"de", "del", "la", "las", "el", "los", "y", "e", "i", "en", "a", "para", "por", "d", "l"}


def norm(s: str) -> str:
    """Normaliza un nombre para comparar: sin tildes, minúsculas, sin signos."""
    if not s:
        return ""
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode()
    s = re.sub(r"[^a-z0-9]+", " ", s.lower())
    return " ".join(w for w in s.split() if w not in STOP)


def fix_text(s):
    """Recompone textos con mojibake típico (UTF-8 leído como Latin-1)."""
    if not isinstance(s, str):
        return s
    if "Ã" in s or "Â" in s:
        try:
            return s.encode("latin-1").decode("utf-8")
        except UnicodeError:
            return s
    return s.strip()


def dump(obj, path: Path, compact=True):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        if compact:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
        else:
            json.dump(obj, f, ensure_ascii=False, indent=1)


def load(path: Path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)
