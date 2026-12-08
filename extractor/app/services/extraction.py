import base64
import datetime as dt
import io
import json
import re
from typing import Any, Dict, List, Optional, Tuple

import httpx
from pypdf import PdfReader

from app.config import get_settings
from app.schemas import (
    ExtractedAppointmentItem,
    ExtractedMedicationItem,
    ExtractionResult,
    LabVitalDraft,
)
from app.services.validation import (
    ALLOWED_FOOD_TIMINGS,
    default_times_for_frequency,
    normalize_frequency,
    validate_and_ground_medication,
)

_DIGIT_TRANS = str.maketrans("૦૧૨૩૪૫૬૭૮૯०१२३४५६७८९", "01234567890123456789")

FORM_PREFIX_MAP = {
    "tab": "tablet",
    "tablet": "tablet",
    "tablets": "tablet",
    "tabs": "tablet",
    "cap": "capsule",
    "capsule": "capsule",
    "capsules": "capsule",
    "caps": "capsule",
    "syp": "syrup",
    "syr": "syrup",
    "syrup": "syrup",
    "susp": "syrup",
    "suspension": "syrup",
    "sol": "syrup",
    "solution": "syrup",
    "inj": "injection",
    "injection": "injection",
    "inh": "inhaler",
    "inhaler": "inhaler",
    "spray": "inhaler",
    "drop": "drops",
    "drops": "drops",
    "cream": "cream",
    "oint": "cream",
    "ointment": "cream",
    "gel": "cream",
    "patch": "patch",
    "powder": "powder",
    "pudi": "powder",
    "sachet": "powder",
}

_FORM_TOKEN_GROUP = (
    r"tab(?:let|s)?|cap(?:sule|s)?|syp|syr(?:up)?|susp(?:ension)?|sol(?:ution)?|"
    r"inj(?:ection)?|inh(?:aler)?|spray|drops?|cream|oint(?:ment)?|gel|patch|powder|sachet"
)

STRENGTH_RE = re.compile(
    r"(\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|mL|ml|IU|units?|%|w/v|w/w)"
    r"(?:\s*(?:/|\+)\s*\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|mL|ml|IU|units?|%|w/v|w/w))*)",
    re.IGNORECASE,
)

# Supports 1-0-1, 1/0/1, 1--0--1, 10-10-10 ML, 2-0-2, ½-0-½, 0.5-0-0.5, 1-1-1-1
DASH_SCHED_RE = re.compile(
    r"(?<!\d)(\d+(?:\.\d+)?|½)\s*[-/]\s*(\d+(?:\.\d+)?|½)\s*[-/]\s*(\d+(?:\.\d+)?|½)"
    r"(?:\s*[-/]\s*(\d+(?:\.\d+)?|½))?"
    r"(?:\s*(ml|mL|drops?|tabs?|caps?|puffs?))?\b",
    re.IGNORECASE,
)

FREQ_WORD_RE = re.compile(
    r"\b(OD|BD|BID|TDS|TID|QID|HS|QD|SOS|PRN|STAT|WEEKLY|"
    r"two\s+times(?:\s+(?:a\s+)?day)?|2\s*times(?:\s+(?:a\s+)?day)?|"
    r"three\s+times(?:\s+(?:a\s+)?day)?|3\s*times(?:\s+(?:a\s+)?day)?|"
    r"four\s+times(?:\s+(?:a\s+)?day)?|4\s*times(?:\s+(?:a\s+)?day)?|"
    r"once(?:\s+(?:a\s+)?(?:day|daily))?|twice(?:\s+(?:a\s+)?(?:day|daily))?|thrice(?:\s+(?:a\s+)?(?:day|daily))?)\b",
    re.IGNORECASE,
)

DURATION_RE = re.compile(
    r"(?:\b(?:x|for)\b[\s;]*)?(\d{1,3})\s*/\s*(7|52)\b"
    r"|(?:\b(?:x|for)\b[\s;]*)?(\d{1,3})[\s;]*(days?|d|weeks?|wks?|months?|mos?|દિવસ|અઠવાડિયા|મહિના|दिन|हफ्ते|सप्ताह|महीने)\b",
    re.IGNORECASE,
)

QTY_RE = re.compile(
    r"(?:qty|quantity|total|dispense|#)\s*[:\-]?\s*(\d+(?:\.\d+)?)"
    r"|(\d+(?:\.\d+)?)\s*(?:tablets?|tabs?|capsules?|caps?|bottles?|strips?)\b",
    re.IGNORECASE,
)

VERB_PREFIX_RE = re.compile(r"^(?:start|take|continue|resume|give|apply|use|rx\s*:?)\s+", re.IGNORECASE)
CLAUSE_CUT_RE = re.compile(
    r"(?:\b(?:two\s+times|three\s+times|four\s+times|once|twice|thrice|OD|BD|BID|TDS|TID|QID|HS|QD|SOS|PRN|STAT|WEEKLY|"
    r"before\s+(?:food|breakfast|lunch|dinner|meals?)|after\s+(?:food|breakfast|lunch|dinner|meals?)|"
    r"with\s+(?:food|meals?)|empty\s+stomach|a\.?c\.?|p\.?c\.?)\b"
    r"|(?<!\d)(?:\d+(?:\.\d+)?|½)\s*[-/]\s*(?:\d+(?:\.\d+)?|½)\s*[-/]\s*(?:\d+(?:\.\d+)?|½)"
    r"|\b(?:x|for)[\s;]*\d+|\d{1,3}\s*(?:days?|weeks?|wks?|months?|mos?|દિવસ|दिन)\b|\(?\bqty\b|#\s*\d)",
    re.IGNORECASE,
)

DOCTOR_RE = re.compile(r"\bDr\.?\s+([A-Z][A-Za-z.\s]{2,42})", re.MULTILINE)
DATE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b")
FOLLOWUP_REL_RE = re.compile(
    r"(?:follow[\s-]?up|review|revisit|next\s+visit)\s*(?:in|after)?\s*(\d{1,3})\s*(days?|weeks?|months?)",
    re.IGNORECASE,
)
FOLLOWUP_DATE_RE = re.compile(
    r"(?:follow[\s-]?up|review|revisit|next\s+visit|ફરી\s*બતાવવાની\s*તારીખ|આવતી\s*મુલાકાત|अगली\s*जांच|पुन्हा\s*तपासણી)"
    r"[^0-9\n]{0,20}(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2})",
    re.IGNORECASE,
)
LAB_RE = re.compile(
    r"\b(?:lab|test|blood\s+test|check|આવતી\s*વખતે\s*કરવાના\s*રીપોર્ટ)\s*[:\-]?\s*([A-Za-z0-9,\s/\-]+?(?:HbA1c|Lipid\s+Profile|FBS|PPBS|CBC|Creatinine|TSH|KFT|LFT)[A-Za-z0-9,\s/\-]*)",
    re.IGNORECASE,
)

HEADER_NOISE_RE = re.compile(
    r"^\s*(?:name|patient(?:\s+name)?|address|age(?:\s*&\s*sex)?|sex|gender|treating\s+dr\.?|doctor|"
    r"department|dept|uhid|opd|ipd|presc\.?\s*no|receipt|bill|date|time|height|weight|b\.?p\.?|"
    r"pulse|spo2|temp(?:erature)?|clinical\s+notes?|chief\s+complaints?|diagnosis|allergies|"
    r"sr\.?\s+medicine|medicine\s+name|dosage|duration|qty\.?|advice|notes?|rx|signature)\b",
    re.IGNORECASE,
)

SALT_CONTINUATION_HINT_RE = re.compile(
    r"(?:\b(?:acid|sodium|potassium|hydrochloride|hcl|vit(?:amin)?|d3|b12|zinc|calcium|iron|folic|mg|mcg|iu|ml)\b"
    r"|સવારે|બપોરે|રાત્રે|સાંજે|જમ્યા|ખાલી\s*પેટે|ભૂખ્યા\s*પેટે|ચગળવી|सुबह|दोपहर|रात|शाम|खाने|खाली\s*पेट)",
    re.IGNORECASE,
)

MORNING_WORDS = ("morning", "breakfast", "savare", "savar", "subah", "સવારે", "સવાર", "सुबह")
NOON_WORDS = ("noon", "afternoon", "lunch", "bapore", "bapor", "dopahar", "બપોરે", "બપોર", "दोपहर")
NIGHT_WORDS = ("night", "bedtime", "dinner", "evening", "raatre", "raat", "sham", "sanje", "રાત્રે", "રાતે", "રાત", "સાંજે", "रात", "शाम")

_VISION_EXTRACT_PROMPT = (
    "You are a careful clinical document transcription assistant. Read this prescription, OPD slip, or lab/discharge report image "
    "(which may be a printed clinic table, thermal receipt, multi-language regional sheet, OR doctor's handwritten notes). "
    "Transcribe accurately ONLY what is visible; NEVER invent unclear values and NEVER give medical advice.\n"
    "Rules for varied prescription styles:\n"
    "1. Printed tabular formats (e.g. Sr. | Medicine Name | Dosage | Duration | Qty): a medication often spans 2 lines where line 1 has brand + form (ACICALM DSR CAP, JACFOL D TAB, DEXAHEP SYP, NEXITO 5 TAB) and line 2 has generic salt + strength (RABEPRAZOLE 20MG + DOMPERIDONE 30MG) and local-language food instructions (e.g. Gujarati સવારે=morning, બપોરે=noon, રાત્રે=night, જમ્યા પહેલા/ખાલી પેટે=before_food, જમ્યા પછી=after_food; Hindi सुबह/दोपहर/रात, खाने से पहले=before_food, खाने के बाद=after_food). Merge BOTH lines into one medication item!\n"
    "2. Handwritten prescriptions: decode doctor shorthand carefully: Tab/Cap/Syp/Inj, 1-0-1 / 1/0/1 / 1--0--1 / • - •, 10-10-10 ML (means 10ml Morning+Noon+Night -> frequency '1-1-1', dose_units_per_intake 10), ½-0-½, OD/BD/BID/TDS/TID/QID/HS/SOS/PRN, ac/BF (before_food), pc/AF (after_food), x 10d or 10/7 (10 days), #15 (qty 15). Lower confidence (<0.80) for hard-to-read handwritten parts.\n"
    "3. Also extract doctor_name, prescription_date (YYYY-MM-DD), header vitals (BP, Blood Sugar, Weight), and follow-up date or lab tests.\n"
    "Return strict JSON matching:\n"
    '{"doctor_name": string|null, "prescription_date": "YYYY-MM-DD"|null, "raw_text": string, '
    '"medications": [{"drug_name_as_written": string, "strength": string, "form": "tablet|capsule|syrup|injection|inhaler|drops|cream|patch|powder|other", '
    '"frequency": "1-0-0|0-1-0|0-0-1|1-0-1|1-1-0|0-1-1|1-1-1|OD|BD|TDS|QID|HS|SOS", "schedule_times": ["HH:MM"], '
    '"food_timing": "before_food|after_food|with_food|empty_stomach|unspecified", '
    '"duration_days": int|null, "quantity": number|null, "dose_units_per_intake": number, '
    '"source_snippets": {"drug_name_as_written": string, "strength": string, "frequency": string}, "confidence": number}], '
    '"appointments_or_tests": [{"kind": "doctor_visit|lab_test", "title": string, "days_from_now": int|null, "scheduled_date": "YYYY-MM-DD"|null, "notes": string|null, "source_snippet": string}]}'
)


def _norm_digits(text: str) -> str:
    return (text or "").translate(_DIGIT_TRANS)


def _contains_token(lower: str, words: Tuple[str, ...]) -> bool:
    for w in words:
        if w.isascii():
            if re.search(rf"\b{re.escape(w)}\b", lower):
                return True
        elif w in lower:
            return True
    return False


def _detect_food_timing(line: str) -> tuple[str, str]:
    lower = _norm_digits(line).lower()
    checks = [
        ("empty stomach", "empty_stomach"),
        ("ખાલી પેટે", "empty_stomach"),
        ("ભૂખ્યા પેટે", "empty_stomach"),
        ("खाली पेट", "empty_stomach"),
        ("before breakfast", "before_food"),
        ("before lunch", "before_food"),
        ("before dinner", "before_food"),
        ("before food", "before_food"),
        ("before meals", "before_food"),
        ("before meal", "before_food"),
        ("b/f", "before_food"),
        ("a.c.", "before_food"),
        ("ac", "before_food"),
        ("જમ્યા પહેલા", "before_food"),
        ("જમ્યા પહેલાં", "before_food"),
        ("જમવા પહેલા", "before_food"),
        ("खाने से पहले", "before_food"),
        ("भोजन से पहले", "before_food"),
        ("जेवणापूर्वी", "before_food"),
        ("after breakfast", "after_food"),
        ("after lunch", "after_food"),
        ("after dinner", "after_food"),
        ("after food", "after_food"),
        ("after meals", "after_food"),
        ("after meal", "after_food"),
        ("a/f", "after_food"),
        ("p.c.", "after_food"),
        ("pc", "after_food"),
        ("જમ્યા પછી", "after_food"),
        ("જમવા પછી", "after_food"),
        ("ખાધા પછી", "after_food"),
        ("खाने के बाद", "after_food"),
        ("भोजन के बाद", "after_food"),
        ("जेवणानंतर", "after_food"),
        ("with food", "with_food"),
        ("with meal", "with_food"),
        ("with meals", "with_food"),
        ("જમવા સાથે", "with_food"),
        ("खाने के साथ", "with_food"),
    ]
    for phrase, canonical in checks:
        if phrase.isascii():
            if phrase in ("b/f", "a/f", "a.c.", "p.c."):
                if re.search(rf"(?<!\w){re.escape(phrase)}(?!\w)", lower):
                    return canonical, phrase
            elif re.search(rf"\b{re.escape(phrase)}\b", lower):
                return canonical, phrase
        elif phrase in lower:
            return canonical, phrase
    return "unspecified", ""


def _duration_to_days(num_str: str, unit: str) -> int:
    val = int(num_str)
    u = unit.lower().strip()
    if u in ("7",):
        return val
    if u in ("52",):
        return val * 7
    if u.startswith("w") or "અઠવાડ" in u or "हफ्त" in u or "सप्ताह" in u:
        return val * 7
    if u.startswith("m") or "મહિન" in u or "महीन" in u:
        return val * 30
    return val


def _parse_flexible_date(raw: Any) -> Optional[dt.date]:
    if not raw:
        return None
    if isinstance(raw, dt.date):
        return raw
    s = _norm_digits(str(raw)).strip()
    m = DATE_RE.search(s)
    cand = m.group(1) if m else s
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d/%m/%y", "%d-%m-%y", "%d %b %Y", "%d %B %Y"):
        try:
            return dt.datetime.strptime(cand, fmt).date()
        except ValueError:
            continue
    return None


def _parse_dash_slot_value(tok: str) -> float:
    return 0.5 if tok.strip() == "½" else float(tok)


def _extract_frequency_from_text(line: str) -> Tuple[Optional[str], List[str], float, str]:
    """Returns (norm_freq_or_None, times, dose_units_per_intake, raw_snippet)."""
    norm_line = _norm_digits(line)
    dm = DASH_SCHED_RE.search(norm_line)
    if dm:
        raw_vals = [_parse_dash_slot_value(dm.group(i)) for i in (1, 2, 3) if dm.group(i) is not None]
        if dm.group(4) is not None:
            raw_vals.append(_parse_dash_slot_value(dm.group(4)))
        # Avoid false positives on dates like 26-10-2026 or BP or 10-15 days
        if all(v <= 30 for v in raw_vals) and not (len(raw_vals) == 3 and raw_vals[2] > 100):
            mask = "-".join("1" if v > 0 else "0" for v in raw_vals)
            if mask == "0-0-0":
                mask = "1-0-0"
            nonzero = [v for v in raw_vals if v > 0]
            dose_units = float(nonzero[0]) if nonzero else 1.0
            return mask, default_times_for_frequency(mask), dose_units, dm.group(0).strip()

    freq_matches = list(FREQ_WORD_RE.finditer(norm_line))
    chosen = None
    for m in freq_matches:
        if re.match(r"^(?:OD|BD|BID|TDS|TID|QID|HS|QD|SOS|PRN|STAT|WEEKLY)$", m.group(1), re.I):
            chosen = m
    if chosen is None and freq_matches:
        chosen = freq_matches[0]
    if chosen is not None:
        raw_f = chosen.group(1)
        low_f = raw_f.lower()
        if "two" in low_f or "2" in low_f or "twice" in low_f:
            nf = "BD"
        elif "three" in low_f or "3" in low_f or "thrice" in low_f:
            nf = "TDS"
        elif "four" in low_f or "4" in low_f:
            nf = "QID"
        elif "once" in low_f:
            nf = "OD"
        else:
            nf = normalize_frequency(raw_f)
        return nf, default_times_for_frequency(nf), 1.0, raw_f

    lower = norm_line.lower()
    has_m = _contains_token(lower, MORNING_WORDS)
    has_n = _contains_token(lower, NOON_WORDS)
    has_e = _contains_token(lower, NIGHT_WORDS)
    if has_m or has_n or has_e:
        mask = f"{1 if has_m else 0}-{1 if has_n else 0}-{1 if has_e else 0}"
        return mask, default_times_for_frequency(mask), 1.0, mask
    return None, ["08:00"], 1.0, ""


def _strip_form_from_head(head_part: str) -> Tuple[str, Optional[str], str]:
    """Detects Tab/Cap/Syp at either the start OR end of the medicine name."""
    tokens = head_part.split()
    if not tokens:
        return head_part, None, ""
    first_clean = re.sub(r"[.\s,:]+$", "", tokens[0].lower())
    if first_clean in FORM_PREFIX_MAP and len(tokens) > 1:
        return " ".join(tokens[1:]), FORM_PREFIX_MAP[first_clean], tokens[0]
    last_clean = re.sub(r"[.\s,:]+$", "", tokens[-1].lower())
    if last_clean in FORM_PREFIX_MAP and len(tokens) > 1:
        return " ".join(tokens[:-1]), FORM_PREFIX_MAP[last_clean], tokens[-1]
    return head_part, None, ""


def _extract_duration(line: str) -> Tuple[Optional[int], str]:
    matches = list(DURATION_RE.finditer(_norm_digits(line)))
    if not matches:
        return None, ""
    m = matches[-1]
    if m.group(1) and m.group(2):
        return _duration_to_days(m.group(1), m.group(2)), m.group(0).strip()
    return _duration_to_days(m.group(3), m.group(4)), m.group(0).strip()


def _extract_quantity(line: str, dur_span: Optional[Tuple[int, int]] = None) -> Tuple[Optional[float], str]:
    norm_line = _norm_digits(line)
    qm = QTY_RE.search(norm_line)
    if qm:
        num = qm.group(1) or qm.group(2)
        if num:
            return float(num), qm.group(0).strip()
    # Handle printed clinic tables where quantity is the final numeric column after duration (e.g. "... 10 Days   10")
    if dur_span is not None:
        tail = norm_line[dur_span[1]:].strip()
        tm = re.match(r"^\|?\s*(\d{1,4}(?:\.\d+)?)\b", tail)
        if tm:
            val = float(tm.group(1))
            if 0 < val <= 1000:
                return val, tm.group(1)
    return None, ""


def _normalize_strength_display(raw_s: str) -> str:
    return re.sub(r"(\d)\s*(mg|mcg|ug|g|ml|iu)\b", lambda m: f"{m.group(1)} {m.group(2).lower()}", raw_s.strip(), flags=re.I)


def parse_prescription_text(raw_text: str, provider: str = "local_parser") -> ExtractionResult:
    norm_raw = _norm_digits(raw_text or "")
    lines = [ln.strip() for ln in norm_raw.splitlines() if ln.strip()]

    doctor_name = None
    doc_match = DOCTOR_RE.search(norm_raw)
    if doc_match:
        cand = doc_match.group(0).strip().splitlines()[0]
        cand = re.sub(r"\s{2,}.*$", "", cand).strip(" .:-")
        if cand and not cand.lower().startswith("dr") is False:
            doctor_name = cand

    rx_date = _parse_flexible_date(norm_raw)

    medications: List[ExtractedMedicationItem] = []
    appointments: List[ExtractedAppointmentItem] = []
    med_raw_lines: List[str] = []

    for line in lines:
        fu_rel = FOLLOWUP_REL_RE.search(line)
        if fu_rel:
            days = _duration_to_days(fu_rel.group(1), fu_rel.group(2))
            appointments.append(
                ExtractedAppointmentItem(
                    kind="doctor_visit",
                    title="Doctor follow-up visit",
                    days_from_now=days,
                    scheduled_date=dt.date.today() + dt.timedelta(days=days),
                    notes=line[:200],
                    source_snippet=line,
                )
            )
            continue

        fu_dt = FOLLOWUP_DATE_RE.search(line)
        if fu_dt:
            parsed_d = _parse_flexible_date(fu_dt.group(1))
            if parsed_d:
                delta = (parsed_d - dt.date.today()).days
                appointments.append(
                    ExtractedAppointmentItem(
                        kind="doctor_visit",
                        title="Doctor follow-up visit",
                        days_from_now=delta if delta >= 0 else None,
                        scheduled_date=parsed_d,
                        notes=line[:200],
                        source_snippet=line,
                    )
                )
                continue

        lab_match = LAB_RE.search(line)
        if lab_match and not STRENGTH_RE.search(line):
            days = 30
            d_val, _ = _extract_duration(line)
            if d_val:
                days = d_val
            appointments.append(
                ExtractedAppointmentItem(
                    kind="lab_test",
                    title=lab_match.group(1).strip()[:150],
                    days_from_now=days,
                    scheduled_date=dt.date.today() + dt.timedelta(days=days),
                    notes=line[:200],
                    source_snippet=line,
                )
            )
            continue

        if HEADER_NOISE_RE.match(line) and not re.match(r"^\d+[\).:\s]+\w+", line):
            continue

        has_item_num = bool(re.match(r"^\s*(?:\d+[\).:\-]\s*|\d+\s+(?=[A-Za-z\u0A80-\u0AFF\u0900-\u097F])|[•\-*]\s+)", line))
        clean_line = re.sub(r"^\s*(?:\d+[\).:\-]\s*|\d+\s+(?=[A-Za-z\u0A80-\u0AFF\u0900-\u097F])|[•\-*]\s*)", "", line)
        clean_line = VERB_PREFIX_RE.sub("", clean_line).strip()
        tokens = clean_line.split()
        first_tok_clean = re.sub(r"[.\s]+$", "", tokens[0].lower()) if tokens else ""

        norm_freq, times, dose_units, freq_snip = _extract_frequency_from_text(line)
        has_explicit_sched = bool(DASH_SCHED_RE.search(line) or FREQ_WORD_RE.search(line))
        has_form_token = bool(re.search(rf"\b(?:{_FORM_TOKEN_GROUP})\b", clean_line, re.IGNORECASE))
        strength_m = STRENGTH_RE.search(line)
        food_timing, food_snippet = _detect_food_timing(line)

        # Merge multi-line composition / Gujarati/Hindi instruction rows into the previous medication
        if medications and not has_item_num and not has_form_token and not DASH_SCHED_RE.search(line):
            looks_like_continuation = (
                "+" in line
                or bool(SALT_CONTINUATION_HINT_RE.search(line))
                or (food_timing != "unspecified" and not FREQ_WORD_RE.search(line))
            )
            if looks_like_continuation:
                prev = medications[-1]
                changed = False
                if not prev.strength and strength_m:
                    all_strengths = [s.strip() for s in STRENGTH_RE.findall(line) if s.strip()]
                    raw_str = " + ".join(all_strengths[:3]) if len(all_strengths) > 1 and "+" in line else strength_m.group(1).strip()
                    prev.strength = _normalize_strength_display(raw_str)
                    prev.source_snippets["strength"] = raw_str if len(all_strengths) == 1 else " + ".join(all_strengths[:3])
                    changed = True
                if prev.food_timing == "unspecified" and food_timing != "unspecified":
                    prev.food_timing = food_timing
                    if food_snippet:
                        prev.source_snippets["food_timing"] = food_snippet
                    changed = True
                if norm_freq and not prev.source_snippets.get("frequency"):
                    prev.frequency = norm_freq
                    prev.schedule_times = times
                    prev.source_snippets["frequency"] = freq_snip or norm_freq
                    changed = True
                if changed:
                    prev.confidence = 0.94 if (prev.strength and prev.source_snippets.get("frequency")) else prev.confidence
                    flags, needs_conf = validate_and_ground_medication(
                        drug_name_as_written=prev.drug_name_as_written,
                        strength=prev.strength,
                        form=prev.form,
                        frequency=prev.frequency,
                        schedule_times=prev.schedule_times,
                        food_timing=prev.food_timing,
                        duration_days=prev.duration_days,
                        quantity=prev.quantity,
                        source_snippets=prev.source_snippets,
                        confidence=prev.confidence,
                        raw_ocr_text=f"{med_raw_lines[-1]}\n{line}",
                    )
                    prev.validation_flags = flags
                    prev.needs_confirmation = needs_conf
                continue

        if not (strength_m or has_explicit_sched or has_form_token):
            continue

        cut_idx = len(clean_line)
        clean_strength_m = STRENGTH_RE.search(clean_line)
        if clean_strength_m and clean_strength_m.start() > 0:
            cut_idx = min(cut_idx, clean_strength_m.start())
        cut_m = CLAUSE_CUT_RE.search(clean_line)
        if cut_m and cut_m.start() > 0:
            cut_idx = min(cut_idx, cut_m.start())

        head_part = clean_line[:cut_idx].strip(" -:,.")
        head_stripped, detected_form, form_snip = _strip_form_from_head(head_part)
        # Fallback: scan full clean_line head before frequency for trailing form token (e.g. "NEXITO 5 TAB 1-0-0")
        if detected_form is None:
            m_form = re.search(rf"\b({_FORM_TOKEN_GROUP})\b", head_part, re.IGNORECASE)
            if m_form:
                detected_form = FORM_PREFIX_MAP.get(m_form.group(1).lower(), "tablet")
                form_snip = m_form.group(1)
                head_stripped = re.sub(rf"\b{re.escape(m_form.group(1))}\b", "", head_part).strip(" -:,.")

        form = detected_form or FORM_PREFIX_MAP.get(first_tok_clean, "tablet")
        head_part = head_stripped

        strength_val = _normalize_strength_display(strength_m.group(1)) if strength_m else ""
        strength_snippet = strength_m.group(1).strip() if strength_m else ""
        if not strength_val:
            bare_m = re.search(r"\s+(\d{1,4}(?:\.\d+)?)$", head_part)
            if bare_m and 1 <= float(bare_m.group(1)) <= 2000:
                strength_snippet = bare_m.group(1)
                strength_val = f"{strength_snippet} mg"
                head_part = head_part[:bare_m.start()].strip(" -:,.")
        if not strength_val and form == "syrup":
            vol_m = re.search(r"(\d+(?:\.\d+)?)\s*ml\b", freq_snip, re.IGNORECASE)
            if vol_m:
                strength_snippet = f"{vol_m.group(1)} ml"
                strength_val = strength_snippet

        drug_name = re.sub(r"\s+", " ", head_part).strip(" -:,.")
        if not drug_name or len(drug_name) < 2:
            continue
        if drug_name == drug_name.lower():
            drug_name = drug_name.title()

        final_freq = norm_freq or "OD"
        final_times = times if norm_freq else ["08:00"]

        dur_matches = list(DURATION_RE.finditer(line))
        dur_m = dur_matches[-1] if dur_matches else None
        duration_days, dur_snip = _extract_duration(line)
        quantity, qty_snip = _extract_quantity(line, dur_m.span() if dur_m else None)
        if quantity is None and duration_days is not None:
            quantity = float(duration_days * len(final_times))

        snippets = {
            k: v
            for k, v in {
                "drug_name_as_written": drug_name,
                "strength": strength_snippet,
                "form": form_snip or (tokens[0] if first_tok_clean in FORM_PREFIX_MAP else ""),
                "frequency": freq_snip,
                "food_timing": food_snippet,
                "duration_days": dur_snip,
                "quantity": qty_snip,
            }.items()
            if v
        }

        confidence = 0.94 if (strength_val and freq_snip) else 0.74
        flags, needs_conf = validate_and_ground_medication(
            drug_name_as_written=drug_name,
            strength=strength_val,
            form=form,
            frequency=final_freq,
            schedule_times=final_times,
            food_timing=food_timing,
            duration_days=duration_days,
            quantity=quantity,
            source_snippets=snippets,
            confidence=confidence,
            raw_ocr_text=raw_text,
        )
        medications.append(
            ExtractedMedicationItem(
                drug_name_as_written=drug_name,
                strength=strength_val,
                form=form,
                frequency=final_freq,
                schedule_times=final_times,
                food_timing=food_timing,
                duration_days=duration_days,
                quantity=quantity,
                dose_units_per_intake=dose_units,
                source_snippets=snippets,
                confidence=confidence,
                validation_flags=flags,
                needs_confirmation=needs_conf,
            )
        )
        med_raw_lines.append(line)

    vitals_draft = extract_vitals_and_labs(norm_raw)
    if vitals_draft and vitals_draft.lab_notes:
        for note in vitals_draft.lab_notes:
            if not any(note in (a.notes or "") for a in appointments):
                appointments.append(
                    ExtractedAppointmentItem(
                        kind="lab_test",
                        title=note,
                        notes=note,
                        source_snippet=note,
                    )
                )

    return ExtractionResult(
        doctor_name=doctor_name,
        prescription_date=rx_date,
        raw_text=raw_text,
        provider=provider,
        medications=medications,
        appointments_or_tests=appointments,
        vitals_draft=vitals_draft,
    )


def extract_text_from_pdf(file_bytes: bytes) -> str:
    reader = PdfReader(io.BytesIO(file_bytes))
    return "\n".join((page.extract_text() or "").strip() for page in reader.pages if (page.extract_text() or "").strip())


def _clean_json_text(raw_text: str) -> str:
    text = (raw_text or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\s*```$", "", text)
    return text.strip()


def _normalize_food_value(raw: Any) -> str:
    val = str(raw or "").strip().lower()
    if val in ALLOWED_FOOD_TIMINGS:
        return val
    detected, _ = _detect_food_timing(val)
    return detected


def _normalize_form_value(raw: Any) -> str:
    val = re.sub(r"[.\s]+$", "", str(raw or "").strip().lower())
    return FORM_PREFIX_MAP.get(val, val if val in {"other"} else "tablet")


def _coerce_int(raw: Any) -> Optional[int]:
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        v = int(round(raw))
        return v if v >= 0 else None
    s = _norm_digits(str(raw))
    d_val, _ = _extract_duration(s)
    if d_val is not None:
        return d_val
    m = re.search(r"\d+", s)
    return int(m.group(0)) if m else None


def _coerce_float(raw: Any) -> Optional[float]:
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        return float(raw) if raw > 0 else None
    s = _norm_digits(str(raw))
    m = re.search(r"\d+(?:\.\d+)?", s)
    return float(m.group(0)) if m else None


def _build_result_from_ai_dict(parsed: Dict[str, Any], provider: str) -> ExtractionResult:
    raw_text = str(parsed.get("raw_text") or "").strip()
    meds: List[ExtractedMedicationItem] = []

    for item in parsed.get("medications") or []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("drug_name_as_written") or item.get("name") or "").strip()
        if len(name) < 2:
            continue
        strength = _normalize_strength_display(str(item.get("strength") or ""))
        form = _normalize_form_value(item.get("form"))
        raw_freq = str(item.get("frequency") or "OD").strip()
        nf, default_times, inferred_units, _ = _extract_frequency_from_text(raw_freq)
        norm_freq = nf or normalize_frequency(raw_freq)

        raw_times = item.get("schedule_times")
        if isinstance(raw_times, list):
            clean_times = [str(t).strip() for t in raw_times if re.match(r"^(?:[01]\d|2[0-3]):[0-5]\d$", str(t).strip())]
        else:
            clean_times = []
        schedule_times = clean_times or default_times or default_times_for_frequency(norm_freq)

        food_timing = _normalize_food_value(item.get("food_timing"))
        duration_days = _coerce_int(item.get("duration_days"))
        quantity = _coerce_float(item.get("quantity"))
        dose_units = _coerce_float(item.get("dose_units_per_intake")) or inferred_units or 1.0
        if quantity is None and duration_days is not None and duration_days > 0:
            quantity = float(duration_days * len(schedule_times))

        raw_snippets = item.get("source_snippets")
        snippets: Dict[str, str] = {}
        if isinstance(raw_snippets, dict):
            for k, v in raw_snippets.items():
                if v is not None and str(v).strip():
                    snippets[str(k)] = str(v).strip()
        snippets.setdefault("drug_name_as_written", name)
        if strength and "strength" not in snippets:
            snippets["strength"] = strength
        if raw_freq and "frequency" not in snippets:
            snippets["frequency"] = raw_freq

        try:
            confidence = float(item.get("confidence", 0.9))
        except (TypeError, ValueError):
            confidence = 0.85

        flags, needs_conf = validate_and_ground_medication(
            drug_name_as_written=name,
            strength=strength,
            form=form,
            frequency=norm_freq,
            schedule_times=schedule_times,
            food_timing=food_timing,
            duration_days=duration_days,
            quantity=quantity,
            source_snippets=snippets,
            confidence=confidence,
            raw_ocr_text=raw_text,
        )
        meds.append(
            ExtractedMedicationItem(
                drug_name_as_written=name,
                strength=strength,
                form=form,
                frequency=norm_freq,
                schedule_times=schedule_times,
                food_timing=food_timing,
                duration_days=duration_days,
                quantity=quantity,
                dose_units_per_intake=dose_units,
                source_snippets=snippets,
                confidence=confidence,
                validation_flags=flags,
                needs_confirmation=needs_conf,
            )
        )

    appts: List[ExtractedAppointmentItem] = []
    for ap in parsed.get("appointments_or_tests") or []:
        if not isinstance(ap, dict):
            continue
        title = str(ap.get("title") or "").strip()
        if not title:
            continue
        raw_kind = str(ap.get("kind") or "doctor_visit").lower()
        kind = "lab_test" if ("lab" in raw_kind or "test" in raw_kind) else "doctor_visit"
        appts.append(
            ExtractedAppointmentItem(
                kind=kind,
                title=title[:160],
                days_from_now=_coerce_int(ap.get("days_from_now")),
                scheduled_date=_parse_flexible_date(ap.get("scheduled_date")),
                notes=str(ap.get("notes") or "")[:240] or None,
                source_snippet=str(ap.get("source_snippet") or title)[:240],
            )
        )

    vitals_draft = extract_vitals_and_labs(raw_text)
    return ExtractionResult(
        doctor_name=str(parsed.get("doctor_name") or "").strip() or None,
        prescription_date=_parse_flexible_date(parsed.get("prescription_date")),
        raw_text=raw_text,
        provider=provider,
        medications=meds,
        appointments_or_tests=appts,
        vitals_draft=vitals_draft,
    )


async def _extract_with_openai_vision(file_bytes: bytes, content_type: str, api_key: str) -> Optional[ExtractionResult]:
    b64 = base64.b64encode(file_bytes).decode("ascii")
    payload = {
        "model": "gpt-4o-mini",
        "response_format": {"type": "json_object"},
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": _VISION_EXTRACT_PROMPT},
                    {"type": "image_url", "image_url": {"url": f"data:{content_type};base64,{b64}", "detail": "high"}},
                ],
            }
        ],
    }
    async with httpx.AsyncClient(timeout=45.0) as client:
        resp = await client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json=payload,
        )
        resp.raise_for_status()
        parsed = json.loads(_clean_json_text(resp.json()["choices"][0]["message"]["content"]))
        return _build_result_from_ai_dict(parsed, "openai_vision")


async def _extract_with_gemini_vision(
    file_bytes: bytes, content_type: str, api_key: str, model: str = "gemini-2.5-flash"
) -> Optional[ExtractionResult]:
    b64 = base64.b64encode(file_bytes).decode("ascii")
    payload = {
        "contents": [
            {
                "parts": [
                    {"text": _VISION_EXTRACT_PROMPT},
                    {"inline_data": {"mime_type": content_type, "data": b64}},
                ]
            }
        ],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.1},
    }
    models_to_try = [model] + ([m for m in ("gemini-2.5-flash", "gemini-2.0-flash") if m != model])
    async with httpx.AsyncClient(timeout=45.0) as client:
        for mdl in models_to_try:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{mdl}:generateContent?key={api_key}"
            resp = await client.post(url, json=payload)
            if resp.status_code in (400, 404):
                continue
            resp.raise_for_status()
            candidates = resp.json().get("candidates") or []
            parts = (candidates[0].get("content") or {}).get("parts") or [] if candidates else []
            raw_json = _clean_json_text(parts[0].get("text") or "") if parts else ""
            if not raw_json:
                continue
            parsed = json.loads(raw_json)
            return _build_result_from_ai_dict(parsed, "gemini_vision")
    return None


def extract_vitals_and_labs(raw_text: str) -> Optional[LabVitalDraft]:
    """Parses BP, Blood Sugar (FBS/PPBS/RBS), Weight, and key Lab metrics from OCR/PDF text."""
    if not raw_text or not raw_text.strip():
        return None
    text = _norm_digits(raw_text)

    systolic: Optional[int] = None
    diastolic: Optional[int] = None
    bp_m = re.search(
        r"(?:(?<![A-Za-z])B\.?\s*P\.?(?![A-Za-z])|\bblood\s*pressure\b)\s*(?:\([^)\n]{1,20}\))?\s*[:\-]?\s*(\d{2,3})\s*/\s*(\d{2,3})",
        text,
        re.IGNORECASE,
    )
    if bp_m:
        s_v, d_v = int(bp_m.group(1)), int(bp_m.group(2))
        if 60 <= s_v <= 260 and 30 <= d_v <= 180:
            systolic, diastolic = s_v, d_v

    sugar: Optional[int] = None
    sugar_ctx = "fasting"
    sug_m = re.search(
        r"\b(FBS|Fasting\s+(?:Blood\s+)?Sugar|PPBS|PP\s*Sugar|Post\s*Prandial|RBS|Random\s+(?:Blood\s+)?Sugar|Blood\s+Sugar|Glucose)\b(?:\s*\([^)\n]{1,45}\))?\s*[:\-]?\s*(\d{2,3}(?:\.\d+)?)\s*(?:mg\s*/?\s*dL)?",
        text,
        re.IGNORECASE,
    )
    if sug_m:
        label = sug_m.group(1).lower()
        val = int(round(float(sug_m.group(2))))
        if 30 <= val <= 800:
            sugar = val
            if "pp" in label or "post" in label:
                sugar_ctx = "after_meal"
            elif "rbs" in label or "random" in label:
                sugar_ctx = "random"
            else:
                sugar_ctx = "fasting"

    weight: Optional[float] = None
    wt_m = re.search(r"\b(?:Wt|Weight)\b\s*(?:\([^)\n]{1,15}\))?\s*[:\-]?\s*(\d{2,3}(?:\.\d+)?)\s*(?:kg|kgs)?", text, re.IGNORECASE)
    if wt_m:
        wv = float(wt_m.group(1))
        if 10.0 <= wv <= 300.0:
            weight = wv

    lab_notes: List[str] = []
    for pat, label, suffix in (
        (r"\bHbA1c\b\s*(?:\([^)\n]{1,12}\))?\s*[:\-]?\s*(\d{1,2}(?:\.\d+)?)\s*%?", "HbA1c", "%"),
        (r"\bTSH\b\s*(?:\([^)\n]{1,12}\))?\s*[:\-]?\s*(\d{1,2}(?:\.\d+)?)\s*(?:mIU|uIU)?", "TSH", ""),
        (r"\bCreatinine\b\s*(?:\([^)\n]{1,12}\))?\s*[:\-]?\s*(\d(?:\.\d+)?)\s*(?:mg/dL)?", "Creatinine", ""),
        (r"\bLDL\b\s*(?:\([^)\n]{1,12}\))?\s*[:\-]?\s*(\d{2,3}(?:\.\d+)?)\s*(?:mg/dL)?", "LDL Cholesterol", ""),
        (r"\b(?:Hemoglobin|Hb)\b\s*(?:\([^)\n]{1,12}\))?\s*[:\-]?\s*(\d{1,2}(?:\.\d+)?)\s*(?:g/dL)?", "Hemoglobin", ""),
        (r"\bPulse\b\s*(?:\([^)\n]{1,12}\))?\s*[:\-]?\s*(\d{2,3})", "Pulse", " bpm"),
        (r"\bSpO2\b\s*(?:\([^)\n]{1,12}\))?\s*[:\-]?\s*(\d{2,3})\s*%?", "SpO2", "%"),
    ):
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            lab_notes.append(f"{label}: {m.group(1)}{suffix}")

    if systolic is None and sugar is None and weight is None and not lab_notes:
        return None
    return LabVitalDraft(
        systolic=systolic,
        diastolic=diastolic,
        blood_sugar_mg_dl=sugar,
        sugar_context=sugar_ctx,
        weight_kg=weight,
        lab_notes=lab_notes,
    )


def _ocr_image_text(file_bytes: bytes) -> str:
    """Free, offline OCR for printed prescriptions (Tesseract) with multi-pass contrast/table tuning."""
    try:
        import pytesseract
        from PIL import Image, ImageEnhance, ImageFilter, ImageOps
    except Exception:
        return ""
    try:
        img = Image.open(io.BytesIO(file_bytes))
        img = ImageOps.exif_transpose(img).convert("L")
        if max(img.size) < 2200:
            scale = 2200 / max(img.size)
            img = img.resize((int(img.width * scale), int(img.height * scale)), Image.Resampling.LANCZOS)

        img_clean = ImageOps.autocontrast(img, cutoff=1)
        img_clean = ImageEnhance.Contrast(img_clean).enhance(1.35).filter(ImageFilter.SHARPEN)

        candidates: List[str] = []
        for psm in (4, 6, 3):
            try:
                txt = pytesseract.image_to_string(img_clean, lang="eng+guj+hin", config=f"--oem 3 --psm {psm}").strip()
            except Exception:
                txt = pytesseract.image_to_string(img_clean, config=f"--oem 3 --psm {psm}").strip()
            if txt:
                candidates.append(txt)
                if len(txt) >= 160 and psm == 4:
                    break
        return max(candidates, key=len) if candidates else ""
    except Exception:
        return ""


async def extract_prescription(
    *,
    file_bytes: Optional[bytes] = None,
    content_type: Optional[str] = None,
    ocr_text_override: Optional[str] = None,
) -> ExtractionResult:
    if ocr_text_override and ocr_text_override.strip():
        return parse_prescription_text(ocr_text_override.strip(), provider="local_parser")

    if file_bytes and content_type:
        ct = content_type.lower()
        if ct == "text/plain":
            return parse_prescription_text(file_bytes.decode("utf-8", errors="ignore"), provider="local_parser")
        if ct == "application/pdf":
            return parse_prescription_text(extract_text_from_pdf(file_bytes), provider="pypdf_parser")
        if ct.startswith("image/"):
            settings = get_settings()
            if settings.openai_api_key:
                try:
                    res = await _extract_with_openai_vision(file_bytes, ct, settings.openai_api_key)
                    if res and (res.medications or res.raw_text):
                        return res
                except Exception:
                    pass
            if settings.gemini_api_key:
                try:
                    res = await _extract_with_gemini_vision(file_bytes, ct, settings.gemini_api_key, settings.gemini_model)
                    if res and (res.medications or res.raw_text):
                        return res
                except Exception:
                    pass
            ocr_text = _ocr_image_text(file_bytes)
            if ocr_text:
                result = parse_prescription_text(ocr_text, provider="tesseract_ocr")
                if result.medications or result.vitals_draft or result.appointments_or_tests:
                    return result
                return ExtractionResult(raw_text=ocr_text, provider="tesseract_ocr_no_medicines_found")
            return ExtractionResult(raw_text="", provider="image_pending_manual_review")

    return ExtractionResult(raw_text="", provider="manual")
