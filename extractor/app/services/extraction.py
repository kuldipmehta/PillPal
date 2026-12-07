import base64
import datetime as dt
import io
import json
import re
from typing import List, Optional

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
    default_times_for_frequency,
    normalize_frequency,
    validate_and_ground_medication,
)

FORM_PREFIX_MAP = {
    "tab": "tablet",
    "tablet": "tablet",
    "tabs": "tablet",
    "cap": "capsule",
    "capsule": "capsule",
    "caps": "capsule",
    "syp": "syrup",
    "syrup": "syrup",
    "inj": "injection",
    "injection": "injection",
    "inh": "inhaler",
    "inhaler": "inhaler",
    "drop": "drops",
    "drops": "drops",
    "cream": "cream",
    "oint": "cream",
    "patch": "patch",
}

STRENGTH_RE = re.compile(
    r"(\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|mL|ml|IU|units?|%)"
    r"(?:\s*(?:/|\+)\s*\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|mL|ml|IU|units?|%))?)",
    re.IGNORECASE,
)
FREQ_RE = re.compile(
    r"\b(1-0-1|1-1-1|1-0-0|0-1-0|0-0-1|1-1-0|0-1-1|1-1-1-1|OD|BD|BID|TDS|TID|QID|HS|WEEKLY|"
    r"two\s+times(?:\s+(?:a\s+)?day)?|2\s*times(?:\s+(?:a\s+)?day)?|"
    r"three\s+times(?:\s+(?:a\s+)?day)?|3\s*times(?:\s+(?:a\s+)?day)?|"
    r"once(?:\s+(?:a\s+)?(?:day|daily))?|twice(?:\s+(?:a\s+)?(?:day|daily))?|thrice(?:\s+(?:a\s+)?(?:day|daily))?)\b",
    re.IGNORECASE,
)
DURATION_RE = re.compile(r"(?:x|for)[\s;]*(\d{1,3})[\s;]*(days?|d|weeks?|wks?|months?|mos?)", re.IGNORECASE)
QTY_RE = re.compile(r"(?:qty|quantity|total|dispense|#)\s*[:\-]?\s*(\d+(?:\.\d+)?)", re.IGNORECASE)
VERB_PREFIX_RE = re.compile(r"^(?:start|take|continue|resume|give|apply|use|rx\s*:?)\s+", re.IGNORECASE)
CLAUSE_CUT_RE = re.compile(
    r"(?:\b(?:two\s+times|three\s+times|once|twice|thrice|OD|BD|BID|TDS|TID|QID|HS|WEEKLY|"
    r"before\s+(?:food|breakfast|meals)|after\s+(?:food|breakfast|meals|dinner)|with\s+(?:food|meal)|empty\s+stomach)\b"
    r"|\b(?:1-0-1|1-1-1|1-0-0|0-1-0|0-0-1|1-1-0|0-1-1|1-1-1-1)\b|(?:x|for)[\s;]*\d+|\(?\bqty\b|#\s*\d)",
    re.IGNORECASE,
)
DOCTOR_RE = re.compile(r"\bDr\.?\s+[A-Z][A-Za-z.\s]{2,40}", re.MULTILINE)
DATE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2}|\d{2}/\d{2}/\d{4})\b")
FOLLOWUP_RE = re.compile(
    r"(?:follow[\s-]?up|review|revisit|next\s+visit)\s*(?:in|after)?\s*(\d{1,3})\s*(days?|weeks?|months?)",
    re.IGNORECASE,
)
LAB_RE = re.compile(
    r"\b(?:lab|test|blood\s+test|check)\s*[:\-]?\s*([A-Za-z0-9,\s/\-]+?(?:HbA1c|Lipid\s+Profile|FBS|PPBS|CBC|Creatinine|TSH|BP|KFT|LFT)[A-Za-z0-9,\s/\-]*)",
    re.IGNORECASE,
)


def _detect_food_timing(line: str) -> tuple[str, str]:
    lower = line.lower()
    checks = [
        ("empty stomach", "empty_stomach"),
        ("before breakfast", "before_food"),
        ("before food", "before_food"),
        ("before meals", "before_food"),
        ("after food", "after_food"),
        ("after meals", "after_food"),
        ("after breakfast", "after_food"),
        ("after dinner", "after_food"),
        ("with food", "with_food"),
        ("with meal", "with_food"),
    ]
    for phrase, canonical in checks:
        if re.search(rf"\b{re.escape(phrase)}\b", lower):
            return canonical, phrase
    return "unspecified", ""


def _duration_to_days(num_str: str, unit: str) -> int:
    val = int(num_str)
    u = unit.lower()
    if u.startswith("w"):
        return val * 7
    if u.startswith("m"):
        return val * 30
    return val


def parse_prescription_text(raw_text: str, provider: str = "local_parser") -> ExtractionResult:
    lines = [ln.strip() for ln in (raw_text or "").splitlines() if ln.strip()]
    doctor_name = None
    doc_match = DOCTOR_RE.search(raw_text or "")
    if doc_match:
        doctor_name = doc_match.group(0).strip().splitlines()[0]

    rx_date: Optional[dt.date] = None
    date_match = DATE_RE.search(raw_text or "")
    if date_match:
        raw_d = date_match.group(1)
        for fmt in ("%Y-%m-%d", "%d/%m/%Y"):
            try:
                rx_date = dt.datetime.strptime(raw_d, fmt).date()
                break
            except ValueError:
                continue

    medications: List[ExtractedMedicationItem] = []
    appointments: List[ExtractedAppointmentItem] = []

    for line in lines:
        fu_match = FOLLOWUP_RE.search(line)
        if fu_match:
            days = _duration_to_days(fu_match.group(1), fu_match.group(2))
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

        lab_match = LAB_RE.search(line)
        if lab_match and not STRENGTH_RE.search(line):
            days = 30
            d_match = DURATION_RE.search(line) or re.search(r"in\s+(\d{1,3})\s*(days?|weeks?|months?)", line, re.I)
            if d_match:
                days = _duration_to_days(d_match.group(1), d_match.group(2))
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

        clean_line = re.sub(r"^\s*(?:\d+[\).:\-]\s*|[•\-*]\s*)", "", line)
        clean_line = VERB_PREFIX_RE.sub("", clean_line).strip()
        tokens = clean_line.split()
        first_tok_clean = re.sub(r"[.\s]+$", "", tokens[0].lower()) if tokens else ""

        strength_m = STRENGTH_RE.search(line)
        freq_matches = list(FREQ_RE.finditer(line))
        if not (strength_m or freq_matches or first_tok_clean in FORM_PREFIX_MAP):
            continue

        form = FORM_PREFIX_MAP.get(first_tok_clean, "tablet")
        name_part = " ".join(tokens[1:]) if first_tok_clean in FORM_PREFIX_MAP else clean_line

        cut_idx = len(name_part)
        clean_strength_m = STRENGTH_RE.search(name_part)
        if clean_strength_m and clean_strength_m.start() > 0:
            cut_idx = min(cut_idx, clean_strength_m.start())
        cut_m = CLAUSE_CUT_RE.search(name_part)
        if cut_m and cut_m.start() > 0:
            cut_idx = min(cut_idx, cut_m.start())

        head_part = name_part[:cut_idx].strip(" -:,.")
        strength_val = strength_m.group(1).strip() if strength_m else ""
        strength_snippet = strength_val
        if not strength_val:
            bare_m = re.search(r"\s+(\d{1,4}(?:\.\d+)?)$", head_part)
            if bare_m and 1 <= float(bare_m.group(1)) <= 2000:
                strength_snippet = bare_m.group(1)
                strength_val = f"{strength_snippet} mg"
                head_part = head_part[:bare_m.start()].strip(" -:,.")

        drug_name = re.sub(r"\s+", " ", head_part).strip(" -:,.")
        if not drug_name:
            continue
        if drug_name == drug_name.lower():
            drug_name = drug_name.title()

        chosen_freq = None
        for m in freq_matches:
            if re.match(r"^(?:1-0-1|1-1-1|1-0-0|0-1-0|0-0-1|1-1-0|0-1-1|1-1-1-1|OD|BD|BID|TDS|TID|QID|HS|WEEKLY)$", m.group(1), re.I):
                chosen_freq = m
        if chosen_freq is None and freq_matches:
            chosen_freq = freq_matches[0]

        raw_freq = chosen_freq.group(1) if chosen_freq else "OD"
        low_f = raw_freq.lower()
        if "two" in low_f or "2" in low_f or "twice" in low_f:
            norm_freq = "BD"
        elif "three" in low_f or "3" in low_f or "thrice" in low_f:
            norm_freq = "TDS"
        elif "once" in low_f:
            norm_freq = "OD"
        else:
            norm_freq = normalize_frequency(raw_freq)
        times = default_times_for_frequency(norm_freq)
        food_timing, food_snippet = _detect_food_timing(line)

        dur_matches = list(DURATION_RE.finditer(line))
        dur_m = dur_matches[-1] if dur_matches else None
        duration_days = _duration_to_days(dur_m.group(1), dur_m.group(2)) if dur_m else None

        qty_m = QTY_RE.search(line)
        quantity: Optional[float] = float(qty_m.group(1)) if qty_m else None
        if quantity is None and duration_days is not None:
            quantity = float(duration_days * len(times))

        snippets = {
            k: v
            for k, v in {
                "drug_name_as_written": drug_name,
                "strength": strength_snippet,
                "form": tokens[0] if first_tok_clean in FORM_PREFIX_MAP else "",
                "frequency": raw_freq if chosen_freq else "",
                "food_timing": food_snippet,
                "duration_days": dur_m.group(0) if dur_m else "",
                "quantity": qty_m.group(0) if qty_m else "",
            }.items()
            if v
        }

        confidence = 0.94 if (strength_val and chosen_freq) else 0.72
        flags, needs_conf = validate_and_ground_medication(
            drug_name_as_written=drug_name,
            strength=strength_val,
            form=form,
            frequency=norm_freq,
            schedule_times=times,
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
                frequency=norm_freq,
                schedule_times=times,
                food_timing=food_timing,
                duration_days=duration_days,
                quantity=quantity,
                source_snippets=snippets,
                confidence=confidence,
                validation_flags=flags,
                needs_confirmation=needs_conf,
            )
        )

    vitals_draft = extract_vitals_and_labs(raw_text)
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


async def _extract_with_openai_vision(file_bytes: bytes, content_type: str, api_key: str) -> Optional[ExtractionResult]:
    b64 = base64.b64encode(file_bytes).decode("ascii")
    prompt = (
        "Extract this prescription into strict JSON matching: "
        "{doctor_name, prescription_date (YYYY-MM-DD or null), raw_text, "
        "medications: [{drug_name_as_written, strength, form, frequency, schedule_times, "
        "food_timing, duration_days, quantity, source_snippets, confidence}], "
        "appointments_or_tests: [{kind, title, days_from_now, notes, source_snippet}]}. "
        "Do NOT give medical advice or guess unclear values."
    )
    payload = {
        "model": "gpt-4o-mini",
        "response_format": {"type": "json_object"},
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": f"data:{content_type};base64,{b64}"}},
                ],
            }
        ],
    }
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json=payload,
        )
        resp.raise_for_status()
        parsed = json.loads(resp.json()["choices"][0]["message"]["content"])
        parsed["provider"] = "openai_vision"
        result = ExtractionResult.model_validate(parsed)
        for med in result.medications:
            flags, needs_conf = validate_and_ground_medication(
                drug_name_as_written=med.drug_name_as_written,
                strength=med.strength,
                form=med.form,
                frequency=med.frequency,
                schedule_times=med.schedule_times,
                food_timing=med.food_timing,
                duration_days=med.duration_days,
                quantity=med.quantity,
                source_snippets=med.source_snippets,
                confidence=med.confidence,
                raw_ocr_text=result.raw_text,
            )
            med.validation_flags = flags
            med.needs_confirmation = needs_conf
        return result


async def _extract_with_gemini_vision(
    file_bytes: bytes, content_type: str, api_key: str, model: str = "gemini-2.0-flash"
) -> Optional[ExtractionResult]:
    b64 = base64.b64encode(file_bytes).decode("ascii")
    prompt = (
        "Extract this prescription or lab/discharge report into strict JSON matching: "
        "{doctor_name, prescription_date (YYYY-MM-DD or null), raw_text, "
        "medications: [{drug_name_as_written, strength, form, frequency, schedule_times, "
        "food_timing, duration_days, quantity, source_snippets, confidence}], "
        "appointments_or_tests: [{kind, title, days_from_now, notes, source_snippet}]}. "
        "Do NOT give medical advice or guess unclear values."
    )
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    payload = {
        "contents": [
            {
                "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": content_type, "data": b64}},
                ]
            }
        ],
        "generationConfig": {"responseMimeType": "application/json"},
    }
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(url, json=payload)
        resp.raise_for_status()
        candidates = resp.json().get("candidates") or []
        parts = (candidates[0].get("content") or {}).get("parts") or [] if candidates else []
        raw_json = (parts[0].get("text") or "").strip() if parts else ""
        if not raw_json:
            return None
        parsed = json.loads(raw_json)
        parsed["provider"] = "gemini_vision"
        result = ExtractionResult.model_validate(parsed)
        for med in result.medications:
            flags, needs_conf = validate_and_ground_medication(
                drug_name_as_written=med.drug_name_as_written,
                strength=med.strength,
                form=med.form,
                frequency=med.frequency,
                schedule_times=med.schedule_times,
                food_timing=med.food_timing,
                duration_days=med.duration_days,
                quantity=med.quantity,
                source_snippets=med.source_snippets,
                confidence=med.confidence,
                raw_ocr_text=result.raw_text,
            )
            med.validation_flags = flags
            med.needs_confirmation = needs_conf
        result.vitals_draft = result.vitals_draft or extract_vitals_and_labs(result.raw_text)
        return result


def extract_vitals_and_labs(raw_text: str) -> Optional[LabVitalDraft]:
    """Parses BP, Blood Sugar (FBS/PPBS/RBS), Weight, and key Lab metrics (HbA1c, TSH, Creatinine, Lipid) from OCR/PDF text."""
    if not raw_text or not raw_text.strip():
        return None
    text = raw_text.translate(str.maketrans("૦૧૨૩૪૫૬૭૮૯०१२३४५६७८९", "01234567890123456789"))

    systolic: Optional[int] = None
    diastolic: Optional[int] = None
    bp_m = re.search(r"(?:\bBP\b|blood\s*pressure)\s*[:\-]?\s*(\d{2,3})\s*/\s*(\d{2,3})", text, re.IGNORECASE)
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
    wt_m = re.search(r"\b(?:Wt|Weight)\b\s*[:\-]?\s*(\d{2,3}(?:\.\d+)?)\s*(?:kg|kgs)?", text, re.IGNORECASE)
    if wt_m:
        wv = float(wt_m.group(1))
        if 10.0 <= wv <= 300.0:
            weight = wv

    lab_notes: List[str] = []
    for pat, label in (
        (r"\bHbA1c\b\s*[:\-]?\s*(\d{1,2}(?:\.\d+)?)\s*%?", "HbA1c"),
        (r"\bTSH\b\s*[:\-]?\s*(\d{1,2}(?:\.\d+)?)\s*(?:mIU|uIU)?", "TSH"),
        (r"\bCreatinine\b\s*[:\-]?\s*(\d(?:\.\d+)?)\s*(?:mg/dL)?", "Creatinine"),
        (r"\bLDL\b\s*[:\-]?\s*(\d{2,3}(?:\.\d+)?)\s*(?:mg/dL)?", "LDL Cholesterol"),
        (r"\bHemoglobin|Hb\b\s*[:\-]?\s*(\d{1,2}(?:\.\d+)?)\s*(?:g/dL)?", "Hemoglobin"),
    ):
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            unit = "%" if label == "HbA1c" else ""
            lab_notes.append(f"{label}: {m.group(1)}{unit}")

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
    """Free, offline OCR for clearly printed prescriptions (Tesseract). Returns '' if OCR is unavailable."""
    try:
        import pytesseract
        from PIL import Image, ImageOps
    except Exception:
        return ""
    try:
        img = Image.open(io.BytesIO(file_bytes))
        img = ImageOps.exif_transpose(img).convert("L")
        # Phone photos are often small/soft: upscale and boost contrast before OCR.
        if max(img.size) < 1800:
            scale = 1800 / max(img.size)
            img = img.resize((int(img.width * scale), int(img.height * scale)))
        img = ImageOps.autocontrast(img)
        try:
            text = pytesseract.image_to_string(img, lang="eng+guj+hin", config="--oem 3 --psm 6")
        except Exception:
            text = pytesseract.image_to_string(img, config="--oem 3 --psm 6")
        return text.strip()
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
                    if res:
                        if not res.vitals_draft:
                            res.vitals_draft = extract_vitals_and_labs(res.raw_text)
                        return res
                except Exception:
                    pass
            if settings.gemini_api_key:
                try:
                    res = await _extract_with_gemini_vision(file_bytes, ct, settings.gemini_api_key, settings.gemini_model)
                    if res:
                        return res
                except Exception:
                    pass
            ocr_text = _ocr_image_text(file_bytes)
            if ocr_text:
                result = parse_prescription_text(ocr_text, provider="tesseract_ocr")
                if result.medications or result.vitals_draft:
                    return result
                return ExtractionResult(raw_text=ocr_text, provider="tesseract_ocr_no_medicines_found")
            return ExtractionResult(raw_text="", provider="image_pending_manual_review")

    return ExtractionResult(raw_text="", provider="manual")
