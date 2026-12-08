import re
from typing import Dict, List, Optional, Tuple

FREQUENCY_DEFAULT_TIMES: Dict[str, List[str]] = {
    "OD": ["08:00"],
    "1-0-0": ["08:00"],
    "0-1-0": ["13:00"],
    "0-0-1": ["21:00"],
    "HS": ["21:00"],
    "BD": ["08:00", "20:00"],
    "BID": ["08:00", "20:00"],
    "1-0-1": ["08:00", "20:00"],
    "1-1-0": ["08:00", "13:00"],
    "0-1-1": ["13:00", "20:00"],
    "TDS": ["08:00", "13:00", "20:00"],
    "TID": ["08:00", "13:00", "20:00"],
    "1-1-1": ["08:00", "13:00", "20:00"],
    "QID": ["08:00", "12:00", "16:00", "20:00"],
    "1-1-1-1": ["08:00", "12:00", "16:00", "20:00"],
    "WEEKLY": ["09:00"],
    "SOS": ["08:00"],
    "PRN": ["08:00"],
    "CUSTOM": ["08:00"],
}

ALLOWED_FORMS = {
    "tablet",
    "capsule",
    "syrup",
    "injection",
    "inhaler",
    "drops",
    "cream",
    "patch",
    "powder",
    "other",
}

ALLOWED_FOOD_TIMINGS = {
    "before_food",
    "after_food",
    "with_food",
    "empty_stomach",
    "anytime",
    "unspecified",
}

STRENGTH_PATTERN = re.compile(
    r"^\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|ml|iu|units?|%|w/v|w/w)"
    r"(?:\s*(?:/|\+)\s*\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|ml|iu|units?|%|w/v|w/w))*$",
    re.IGNORECASE,
)
TIME_PATTERN = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")


def normalize_frequency(freq: str) -> str:
    cleaned = (freq or "").strip().upper().replace(" ", "").replace("/", "-").replace("--", "-")
    aliases = {
        "ONCEDAILY": "OD",
        "ONCE": "OD",
        "QD": "OD",
        "STAT": "OD",
        "TWICEDAILY": "BD",
        "TWICE": "BD",
        "THRICEDAILY": "TDS",
        "BEDTIME": "HS",
        "ATNIGHT": "HS",
        "PRN": "SOS",
    }
    return aliases.get(cleaned, cleaned or "OD")


def default_times_for_frequency(freq: str) -> List[str]:
    norm = normalize_frequency(freq)
    return list(FREQUENCY_DEFAULT_TIMES.get(norm, ["08:00"]))


def _snippet_grounded(snippet: str, raw_text: str) -> bool:
    if not snippet or not snippet.strip():
        return False
    if not raw_text or not raw_text.strip():
        return True
    norm_raw = re.sub(r"\s+", " ", raw_text.lower())
    norm_snip = re.sub(r"\s+", " ", snippet.strip().lower())
    if norm_snip in norm_raw:
        return True
    if re.sub(r"\s+", "", norm_snip) in re.sub(r"\s+", "", norm_raw):
        return True
    tokens = [tok for tok in re.split(r"[\s,;:\-/]+", norm_snip) if len(tok) >= 2]
    if not tokens:
        return False
    matched = sum(1 for tok in tokens if tok in norm_raw)
    return matched / len(tokens) >= 0.6


def validate_and_ground_medication(
    *,
    drug_name_as_written: str,
    strength: str,
    form: str,
    frequency: str,
    schedule_times: List[str],
    food_timing: str,
    duration_days: Optional[int],
    quantity: Optional[float],
    source_snippets: Dict[str, str],
    confidence: float,
    raw_ocr_text: Optional[str] = None,
) -> Tuple[List[str], bool]:
    """Deterministic rule checker and grounding checker for extracted drafts."""
    flags: List[str] = []

    if not drug_name_as_written or len(drug_name_as_written.strip()) < 2:
        flags.append("missing_drug_name")
    if not strength or not STRENGTH_PATTERN.match(strength.strip()):
        flags.append("unverified_or_missing_strength")
    if (form or "").strip().lower() not in ALLOWED_FORMS:
        flags.append("unrecognized_form")
    if normalize_frequency(frequency) not in FREQUENCY_DEFAULT_TIMES:
        flags.append("unrecognized_frequency_pattern")
    if not schedule_times or any(not TIME_PATTERN.match(t) for t in schedule_times):
        flags.append("invalid_schedule_times")
    if (food_timing or "").strip().lower() not in ALLOWED_FOOD_TIMINGS:
        flags.append("unrecognized_food_timing")
    if duration_days is not None and (duration_days < 1 or duration_days > 365):
        flags.append("implausible_duration_days")
    if quantity is not None and (quantity <= 0 or quantity > 2000):
        flags.append("implausible_quantity")
    if confidence < 0.85:
        flags.append("low_extraction_confidence")

    for fname, fval in (
        ("drug_name_as_written", drug_name_as_written),
        ("strength", strength),
        ("frequency", frequency),
    ):
        if not fval:
            continue
        snippet = source_snippets.get(fname, "")
        if not _snippet_grounded(snippet, raw_ocr_text or ""):
            flags.append(f"ungrounded_{fname}")

    return flags, True
