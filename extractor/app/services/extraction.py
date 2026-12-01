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
    r"\b(1-0-1|1-1-1|1-0-0|0-1-0|0-0-1|1-1-0|0-1-1|1-1-1-1|OD|BD|BID|TDS|TID|QID|HS|WEEKLY|once\s+daily|twice\s+daily|thrice\s+daily|bedtime)\b",
    re.IGNORECASE,
)
DURATION_RE = re.compile(r"(?:x|for)\s*(\d{1,3})\s*(days?|d|weeks?|wks?|months?|mos?)", re.IGNORECASE)
QTY_RE = re.compile(r"(?:qty|quantity|total|dispense|#)\s*[:\-]?\s*(\d+(?:\.\d+)?)", re.IGNORECASE)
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

        strength_m = STRENGTH_RE.search(line)
        freq_m = FREQ_RE.search(line)
        first_token = re.sub(r"[.\s]+$", "", line.split()[0].lower()) if line.split() else ""
        if not (strength_m or freq_m or first_token in FORM_PREFIX_MAP):
            continue

        clean_line = re.sub(r"^\d+[\).]\s*", "", line)
        tokens = clean_line.split()
        first_tok_clean = re.sub(r"[.\s]+$", "", tokens[0].lower()) if tokens else ""
        form = FORM_PREFIX_MAP.get(first_tok_clean, "tablet")
        name_part = " ".join(tokens[1:]) if first_tok_clean in FORM_PREFIX_MAP else clean_line

        strength_val = strength_m.group(1).strip() if strength_m else ""
        if strength_m:
            idx = name_part.lower().find(strength_val.lower())
            drug_name = name_part[:idx].strip(" -:,") if idx > 0 else name_part.split("-")[0].strip()
        else:
            drug_name = re.split(
                r"\b(?:OD|BD|BID|TDS|TID|QID|HS|1-0-1|1-1-1|1-0-0|0-0-1)\b",
                name_part,
                flags=re.I,
            )[0].strip(" -:,")

        if not drug_name:
            continue

        raw_freq = freq_m.group(1) if freq_m else "OD"
        norm_freq = normalize_frequency(raw_freq)
        times = default_times_for_frequency(norm_freq)
        food_timing, food_snippet = _detect_food_timing(line)

        dur_m = DURATION_RE.search(line)
        duration_days = _duration_to_days(dur_m.group(1), dur_m.group(2)) if dur_m else None

        qty_m = QTY_RE.search(line)
        quantity: Optional[float] = float(qty_m.group(1)) if qty_m else None
        if quantity is None and duration_days is not None:
            quantity = float(duration_days * len(times))

        snippets = {
            k: v
            for k, v in {
                "drug_name_as_written": drug_name,
                "strength": strength_val,
                "form": tokens[0] if first_tok_clean in FORM_PREFIX_MAP else "",
                "frequency": raw_freq if freq_m else "",
                "food_timing": food_snippet,
                "duration_days": dur_m.group(0) if dur_m else "",
                "quantity": qty_m.group(0) if qty_m else "",
            }.items()
            if v
        }

        confidence = 0.94 if (strength_val and freq_m) else 0.72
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

    return ExtractionResult(
        doctor_name=doctor_name,
        prescription_date=rx_date,
        raw_text=raw_text,
        provider=provider,
        medications=medications,
        appointments_or_tests=appointments,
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
                        return res
                except Exception:
                    pass
            ocr_text = _ocr_image_text(file_bytes)
            if ocr_text:
                result = parse_prescription_text(ocr_text, provider="tesseract_ocr")
                if result.medications:
                    return result
                return ExtractionResult(raw_text=ocr_text, provider="tesseract_ocr_no_medicines_found")
            return ExtractionResult(raw_text="", provider="image_pending_manual_review")

    return ExtractionResult(raw_text="", provider="manual")
