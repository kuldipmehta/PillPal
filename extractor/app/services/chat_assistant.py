import base64
import datetime as dt
import json
import re
from typing import Dict, List, Optional, Tuple

import httpx

from app.config import get_settings
from app.schemas import (
    AssistantMedicationDraft,
    AssistantParseRequest,
    AssistantParseResult,
    AssistantPhotoParseResult,
    ExistingMedicationRef,
    LabVitalDraft,
    LogActionDraft,
)
from app.services.extraction import extract_prescription, extract_vitals_and_labs
from app.services.validation import default_times_for_frequency, normalize_frequency

_DIGIT_TRANS = str.maketrans("૦૧૨૩૪૫૬૭૮૯०१२३४५६७८९", "01234567890123456789")

QUESTION_KEYWORDS = (
    "what ",
    "which ",
    "when ",
    "how many",
    "did i",
    "did ",
    "missed",
    "running out",
    "tonight",
    "today",
    "tomorrow",
    "schedule",
    "summary",
    "list ",
    "show ",
    "aaje",
    "raatre kai",
    "કઈ દવા",
    "ક્યારે",
    "કેટલી",
    "આજે",
    "रात्रि",
    "कौन सी दवा",
    "कब लेनी",
    "आज की",
    "कितनी",
)

REFILL_KEYWORDS = (
    "refill",
    "stock",
    "bought more",
    "add more",
    "extra",
    "restock",
    "રિફિલ",
    "સ્ટોક",
    "વધુ",
    "रिफिल",
    "स्टॉक",
    "और खरीदी",
)

MORNING_WORDS = (
    "morning",
    "savare",
    "savar",
    "suvar",
    "subah",
    "breakfast",
    "nasta",
    "સવારે",
    "સવાર",
    "નાસ્તા",
    "सुबह",
    "नाश्ते",
    "સવારની",
)

NOON_WORDS = (
    "afternoon",
    "noon",
    "lunch",
    "bapore",
    "bapor",
    "dopahar",
    "બપોરે",
    "બપોર",
    "दोपहर",
)

NIGHT_WORDS = (
    "night",
    "bedtime",
    "dinner",
    "evening",
    "raatre",
    "ratre",
    "raat",
    "rat",
    "sham",
    "sanje",
    "રાત્રે",
    "રાતે",
    "રાત",
    "સાંજે",
    "रात",
    "शाम",
    "સોતી વખતે",
)

FORM_KEYWORDS: List[Tuple[Tuple[str, ...], str]] = [
    (("capsule", "capsules", "cap", "caps", "કેપ્સ્યુલ", "कैप्सूल"), "capsule"),
    (("syrup", "syp", "liquid", "સીરપ", "सिरप"), "syrup"),
    (("drops", "drop", "ટીપાં", "बूंद"), "drops"),
    (("injection", "inj", "ઇન્જેક્શન", "इंजेक्शन"), "injection"),
    (("inhaler", "inh", "pump", "પંપ", "पंप"), "inhaler"),
    (("cream", "oint", "ointment", "gel", "મલમ", "मलहम"), "cream"),
    (("powder", "pudi", "sachet", "ફાંકી", "चूर्ण"), "powder"),
    (("tablet", "tablets", "tab", "tabs", "goli", "golis", "ગોળી", "ગોળીઓ", "गोली", "गोलियां"), "tablet"),
]

STRENGTH_RE = re.compile(
    r"\b(\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|ml|iu|units?|%)"
    r"(?:\s*(?:/|\+)\s*\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|ml|iu|units?|%))?)\b",
    re.IGNORECASE,
)

PATTERN_RE = re.compile(r"\b(1-0-1|1-1-1|1-0-0|0-1-0|0-0-1|1-1-0|0-1-1|1-1-1-1|OD|BD|BID|TDS|TID|QID|HS)\b", re.IGNORECASE)

DURATION_RE = re.compile(
    r"(?:for|x|mate|માટે|liye|लिए|tak|तक|sudhi|સુધી)?\s*"
    r"(\d{1,3})\s*"
    r"(days?|divas|divash|din|weeks?|wks?|athvadiya|saptah|months?|mos?|mahina|mahino|mahine|"
    r"દિવસ|અઠવાડિયા|અઠવાડિયું|મહિના|મહિનો|दिन|हफ्ते|सप्ताह|महीने|महीना)\b",
    re.IGNORECASE,
)

QTY_RE = re.compile(
    r"(?:qty|quantity|stock|total|refill|add|bought|got|pack|સ્ટોક|स्टॉक|કુલ|कुल)?\s*[:\-]?\s*"
    r"(\d{1,4}(?:\.\d+)?)\s*"
    r"(tablets?|tabs?|capsules?|caps?|goli|golis|strips?|strip|bottles?|units?|pcs|"
    r"ગોળી|ગોળીઓ|પત્તું|પત્તા|સ્ટ્રીપ|गोली|गोलियां|पत्ते|पत्ता|स्ट्रिप)\b"
    r"|(?:qty|quantity|stock|refill)\s*[:\-]?\s*(\d{1,4}(?:\.\d+)?)",
    re.IGNORECASE,
)

FILLER_WORDS_RE = re.compile(
    r"\b(?:please|plz|add|start|take|give|put|enter|log|record|create|update|fix|line\s*\d+|is|"
    r"umero|umero|lakho|nakhjo|chalu|levani|levanu|che|chhe|aapo|karo|mate|pachi|pahela|pehla|"
    r"jodo|jode|jodna|daalo|daalen|lena|leni|hai|hain|ko|ke|ki|ka|se|liye|aur|ane|and|with|for|of|the|a|an|"
    r"two\s+times|three\s+times|twice|thrice|once|daily|day|a\s+day|be\s+vaar|tran\s+vaar|ek\s+vaar|"
    r"per\s+day|every\s+day|before|after|empty|stomach|food|meal|meals|breakfast|lunch|dinner|bedtime|"
    r"morning|afternoon|noon|evening|night|savare|savar|bapore|bapor|raatre|ratre|raat|sham|sanje|"
    r"subah|dopahar|jamya|khavya|khane|nasta|bhukhya|pete|khali|pet|"
    r"tab|tablet|tablets|tabs|cap|capsule|capsules|caps|syp|syrup|inj|injection|inh|inhaler|drop|drops|cream|oint|goli|golis)\b",
    re.IGNORECASE,
)

NON_ASCII_FILLERS = (
    "કૃપા",
    "ઉમેરો",
    "ઉમેરવું",
    "લખો",
    "નાખો",
    "ચાલુ",
    "લેવાની",
    "લેવાનું",
    "છે",
    "માટે",
    "પછી",
    "પહેલા",
    "અને",
    "દવા",
    "ગોળીઓ",
    "ગોળી",
    "કેપ્સ્યુલ",
    "સીરપ",
    "સવારે",
    "સવાર",
    "બપોરે",
    "બપોર",
    "રાત્રે",
    "રાતે",
    "રાત",
    "સાંજે",
    "નાસ્તા",
    "જમ્યા",
    "ભૂખ્યા",
    "પેટે",
    "ખાધા",
    "દિવસ",
    "અઠવાડિયા",
    "મહિના",
    "મહિનો",
    "રિફિલ",
    "સ્ટોક",
    "જોડો",
    "जोड़ें",
    "जोड़ो",
    "डालें",
    "शुरू",
    "लेनी",
    "है",
    "हैं",
    "के",
    "लिए",
    "बाद",
    "पहले",
    "और",
    "दवा",
    "गोलियां",
    "गोली",
    "कैप्सूल",
    "सिरप",
    "सुबह",
    "दोपहर",
    "रात",
    "शाम",
    "नाश्ते",
    "खाने",
    "से",
    "खाली",
    "पेट",
    "दिन",
    "हफ्ते",
    "महीने",
    "रिफिल",
    "स्टॉक",
    "करें",
    "કરો",
)


def _norm_digits(text: str) -> str:
    return (text or "").translate(_DIGIT_TRANS)


def _contains_any(lower: str, words: Tuple[str, ...]) -> bool:
    for w in words:
        if w.isascii():
            if re.search(rf"\b{re.escape(w)}\b", lower):
                return True
        elif w in lower:
            return True
    return False


def _detect_food_timing(lower: str) -> Tuple[str, bool]:
    if _contains_any(lower, ("empty stomach", "bhukhya pete", "ભૂખ્યા પેટે", "khali pet", "खाली पेट")):
        return "before_food", True
    if _contains_any(
        lower,
        (
            "before food",
            "before meal",
            "before meals",
            "before breakfast",
            "b/f",
            "jamya pahela",
            "jamya pehla",
            "nasta pahela",
            "khane se pehle",
            "khane se pahele",
            "જમ્યા પહેલા",
            "નાસ્તા પહેલા",
            "જમવા પહેલા",
            "ખાતા પહેલા",
            "खाने से पहले",
            "नाश्ते से पहले",
        ),
    ):
        return "before_food", True
    if _contains_any(
        lower,
        (
            "after food",
            "after meal",
            "after meals",
            "after breakfast",
            "after dinner",
            "a/f",
            "jamya pachi",
            "jamya pachhi",
            "khavya pachi",
            "nasta pachi",
            "khane ke baad",
            "khane k bad",
            "જમ્યા પછી",
            "નાસ્તા પછી",
            "ખાધા પછી",
            "જમીને",
            "ખાઈને",
            "खाने के बाद",
            "खाना खाकर",
        ),
    ):
        return "after_food", True
    if _contains_any(lower, ("with food", "with meal", "jamva sathe", "જમવા સાથે", "ખાતા સાથે", "खाने के साथ")):
        return "with_food", True
    return "after_food", False


def _detect_slots(lower: str) -> Tuple[bool, bool, bool, str, bool]:
    pat_m = PATTERN_RE.search(lower)
    if pat_m:
        code = normalize_frequency(pat_m.group(1))
        if code in ("1-0-1", "BD", "BID"):
            return True, False, True, "1-0-1", True
        if code in ("1-1-1", "TDS", "TID"):
            return True, True, True, "1-1-1", True
        if code == "1-0-0" or code == "OD":
            return True, False, False, code, True
        if code == "0-1-0":
            return False, True, False, "0-1-0", True
        if code in ("0-0-1", "HS"):
            return False, False, True, code, True
        if code == "1-1-0":
            return True, True, False, "1-1-0", True
        if code == "0-1-1":
            return False, True, True, "0-1-1", True
        if code in ("1-1-1-1", "QID"):
            return True, True, True, "1-1-1-1", True

    m = _contains_any(lower, MORNING_WORDS)
    n = _contains_any(lower, NOON_WORDS)
    e = _contains_any(lower, NIGHT_WORDS)
    if m or n or e:
        freq = f"{1 if m else 0}-{1 if n else 0}-{1 if e else 0}"
        return m, n, e, freq, True

    if _contains_any(lower, ("three times", "3 times", "thrice", "tran vaar", "ત્રણ વાર", "तीन बार")):
        return True, True, True, "1-1-1", True
    if _contains_any(lower, ("two times", "2 times", "twice", "be vaar", "બે વાર", "दो बार")):
        return True, False, True, "1-0-1", True
    if _contains_any(lower, ("once", "ek vaar", "એક વાર", "एक बार", "daily")):
        return True, False, False, "OD", True

    return True, False, False, "OD", False


def _slots_to_times(morning: bool, noon: bool, night: bool) -> List[str]:
    times: List[str] = []
    if morning:
        times.append("08:00")
    if noon:
        times.append("13:00")
    if night:
        times.append("20:00")
    return times or ["08:00"]


def _detect_form(lower: str) -> str:
    for keywords, canonical in FORM_KEYWORDS:
        if _contains_any(lower, keywords):
            return canonical
    return "tablet"


def _duration_days_from_match(num_str: str, unit_str: str) -> int:
    val = max(1, min(365, int(num_str)))
    u = unit_str.lower()
    if any(k in u for k in ("w", "athvadi", "saptah", "અઠવાડ", "हफ्त", "सप्ताह")):
        return min(365, val * 7)
    if any(k in u for k in ("m", "mahin", "મહિન", "महीन")):
        return min(365, val * 30)
    return val


def _match_existing(drug_name: str, full_lower: str, existing: List[ExistingMedicationRef]) -> Optional[ExistingMedicationRef]:
    if not existing:
        return None
    norm_drug = re.sub(r"[^a-z0-9\u0a80-\u0aff\u0900-\u097f]+", " ", drug_name.lower()).strip()
    for med in existing:
        cand = re.sub(r"[^a-z0-9\u0a80-\u0aff\u0900-\u097f]+", " ", med.drug_name_as_written.lower()).strip()
        if not cand:
            continue
        if cand == norm_drug or (len(cand) >= 4 and (cand in norm_drug or norm_drug in cand)):
            return med
        if len(cand) >= 4 and cand in full_lower:
            return med
    return None


def _split_clauses(message: str) -> List[str]:
    text = _norm_digits(message).strip()
    parts = re.split(r"(?:\n|;|(?:\s+(?:ane|અને|aur|और|and)\s+(?=(?:tab|tablet|cap|syp|goli|add|refill|\d+\s*(?:mg|ml)|[a-z\u0a80-\u0aff\u0900-\u097f]{3,}))))", text, flags=re.IGNORECASE)
    merged: List[str] = []
    for p in parts:
        cleaned = p.strip(" ,.")
        if not cleaned:
            continue
        low = cleaned.lower()
        # Keep short slot additions like "and night" with the preceding clause
        if merged and (low in ("night", "noon", "afternoon", "morning", "raatre", "bapore", "રાત્રે", "બપોરે", "रात", "दोपहर") or len(cleaned.split()) <= 2 and not STRENGTH_RE.search(cleaned)):
            merged[-1] = f"{merged[-1]} and {cleaned}"
        else:
            merged.append(cleaned)
    return merged or [text]


def _extract_clause_draft(clause: str, existing: List[ExistingMedicationRef], is_refill_hint: bool) -> Optional[AssistantMedicationDraft]:
    norm = _norm_digits(clause).strip()
    lower = norm.lower()

    duration_days: Optional[int] = None
    strip_spans: List[Tuple[int, int]] = []

    for m in DURATION_RE.finditer(norm):
        duration_days = _duration_days_from_match(m.group(1), m.group(2))
        strip_spans.append(m.span())

    quantity: Optional[float] = None
    for m in QTY_RE.finditer(norm):
        num = m.group(1) or m.group(3)
        unit = (m.group(2) or "").lower()
        if num:
            val = float(num)
            if any(s in unit for s in ("strip", "પત્ત", "સ્ટ્રીપ", "पत्त", "स्ट्रिप")) and val <= 20:
                val = val * 10.0
            quantity = val
            strip_spans.append(m.span())

    # Remove duration/quantity fragments before scanning drug name & strength
    chars = list(norm)
    for start, end in strip_spans:
        for i in range(start, min(end, len(chars))):
            chars[i] = " "
    cleaned_for_drug = re.sub(r"\s+", " ", "".join(chars)).strip()

    strength_val = ""
    s_match = STRENGTH_RE.search(cleaned_for_drug)
    if s_match:
        strength_val = re.sub(r"\s+", " ", s_match.group(1)).strip()
        cleaned_for_drug = (cleaned_for_drug[: s_match.start()] + " " + cleaned_for_drug[s_match.end() :]).strip()

    cleaned_for_drug = PATTERN_RE.sub(" ", cleaned_for_drug)
    cleaned_for_drug = FILLER_WORDS_RE.sub(" ", cleaned_for_drug)
    for w in NON_ASCII_FILLERS:
        cleaned_for_drug = cleaned_for_drug.replace(w, " ")

    # Check bare numeric strength attached to drug name like "Pantocid 40" or "Dolo 650"
    if not strength_val:
        bare_m = re.search(r"\b(\d{1,4}(?:\.\d+)?)\b", cleaned_for_drug)
        if bare_m:
            num_val = float(bare_m.group(1))
            if 1 <= num_val <= 2000:
                strength_val = f"{bare_m.group(1)} mg"
                cleaned_for_drug = (cleaned_for_drug[: bare_m.start()] + " " + cleaned_for_drug[bare_m.end() :]).strip()

    drug_name = re.sub(r"[\s,.:;\-]+", " ", cleaned_for_drug).strip()
    if drug_name.isascii() and drug_name == drug_name.lower():
        drug_name = drug_name.title()

    matched_existing = _match_existing(drug_name, lower, existing)
    if not drug_name and matched_existing:
        drug_name = matched_existing.drug_name_as_written
        if not strength_val and matched_existing.strength:
            strength_val = matched_existing.strength
    elif matched_existing and not strength_val and matched_existing.strength:
        strength_val = matched_existing.strength

    if not drug_name or len(drug_name) < 2:
        return None

    morning, noon, night, freq, slot_explicit = _detect_slots(lower)
    schedule_times = _slots_to_times(morning, noon, night)
    food_timing, food_explicit = _detect_food_timing(lower)
    form = _detect_form(lower)

    if quantity is None and duration_days is not None:
        quantity = float(duration_days * len(schedule_times))

    action_mode = "refill" if (matched_existing is not None and (is_refill_hint or not slot_explicit)) else "add"

    missing: List[str] = []
    if not strength_val and action_mode == "add":
        missing.append("strength")
    if not slot_explicit and action_mode == "add":
        missing.append("schedule")
    if not food_explicit and action_mode == "add":
        missing.append("food_timing")
    if quantity is None and duration_days is None:
        missing.append("quantity")

    return AssistantMedicationDraft(
        drug_name_as_written=drug_name,
        strength=strength_val,
        form=form,
        frequency=freq if slot_explicit else normalize_frequency(freq),
        morning=morning,
        noon=noon,
        night=night,
        schedule_times=schedule_times,
        food_timing=food_timing,
        duration_days=duration_days,
        quantity=quantity,
        dose_units_per_intake=1.0,
        matched_existing_med_id=matched_existing.id if matched_existing else None,
        matched_existing_med_name=matched_existing.drug_name_as_written if matched_existing else None,
        action_mode=action_mode,
        missing_fields=missing,
        confidence=0.92 if not missing else 0.78,
    )


def _localized_reply(lang: str, intent: str, meds: List[AssistantMedicationDraft], missing: List[str]) -> str:
    l = (lang or "en").lower()
    if intent == "clarify":
        if l == "gu":
            return "મને દવાનું નામ સ્પષ્ટ સમજાયું નથી. કૃપા કરીને આ રીતે કહો: 'સવારે જમ્યા પહેલા પૅન-ડી ૪૦ ૧૫ દિવસ માટે ઉમેરો'."
        if l == "hi":
            return "मुझे दवा का नाम स्पष्ट नहीं समझ आया। कृपया ऐसे बोलें या लिखें: 'सुबह खाने से पहले पैन-डी 40 15 दिन के लिए जोड़ें'।"
        return "I couldn't catch the medicine name clearly. Try saying or typing: 'Add Pantocid 40 mg morning before food for 15 days'."

    names = ", ".join(f"{m.drug_name_as_written} {m.strength}".strip() for m in meds)
    if intent == "refill":
        if l == "gu":
            return f"રિફિલ ડ્રાફ્ટ તૈયાર છે: {names}. સ્ટોક વધારવા માટે નીચે 'Confirm' બટન દબાવો."
        if l == "hi":
            return f"रिफिल ड्राफ्ट तैयार है: {names}। स्टॉक जोड़ने के लिए नीचे 'Confirm' दबाएँ।"
        return f"Refill draft ready for {names}. Review the quantity below and tap Confirm to add stock."

    if missing:
        if l == "gu":
            return f"{names} માટે ડ્રાફ્ટ તૈયાર છે. સમય, ખોરાક અથવા સ્ટોક તપાસીને Confirm દબાવો એટલે સ્ટોક ભરાઈ જશે."
        if l == "hi":
            return f"{names} का ड्राफ्ट तैयार है। समय, भोजन या स्टॉक जांचकर Confirm दबाएँ, तभी स्टॉक भरेगा।"
        return f"Draft ready for {names}. Check timing or stock chips below, then tap Confirm to fill stock and schedule reminders."

    if l == "gu":
        return f"{names} ડ્રાફ્ટ તૈયાર છે. વિગતો તપાસી 'Confirm & Fill Stock' દબાવો."
    if l == "hi":
        return f"{names} का ड्राफ्ट तैयार है। विवरण जांचकर 'Confirm & Fill Stock' दबाएँ।"
    return f"Ready to save {names}. Review the preview card below and tap Confirm to fill stock & alarms."


async def _try_openai_parse(req: AssistantParseRequest, api_key: str) -> Optional[AssistantParseResult]:
    existing_text = ", ".join(f"{m.drug_name_as_written} ({m.strength})" for m in req.existing_medications) or "none"
    prompt = (
        "You are PillPal's multilingual medication entry & schedule parser for English, Hindi, Gujarati, Hinglish, and Gujlish. "
        "NEVER give medical advice or dosing recommendations. Only extract user-stated medicines, schedule slots, food timing, duration_days, and stock quantity, OR classify routine questions.\n"
        f"Language: {req.language}\n"
        f"Existing active medicines for matching refills: {existing_text}\n"
        f"Optional OCR context: {req.ocr_context or 'none'}\n"
        f"User message: {req.message}\n"
        "Return strict JSON: "
        '{"intent":"add_medication|refill|routine_question|clarify","reply":"short localized confirmation asking user to review before stock fills",'
        '"medications":[{"drug_name_as_written":"","strength":"","form":"tablet","morning":true,"noon":false,"night":false,'
        '"food_timing":"before_food|after_food|with_food|unspecified","duration_days":null,"quantity":null,"action_mode":"add|refill","missing_fields":[]}],'
        '"missing_fields":[]}'
    )
    payload = {
        "model": "gpt-4o-mini",
        "response_format": {"type": "json_object"},
        "messages": [{"role": "user", "content": prompt}],
    }
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json=payload,
        )
        resp.raise_for_status()
        raw = json.loads(resp.json()["choices"][0]["message"]["content"])

    intent = raw.get("intent", "clarify")
    if intent == "routine_question":
        return AssistantParseResult(
            intent="routine_question",
            provider="openai_assistant",
            reply=str(raw.get("reply") or ""),
            medications=[],
            needs_user_confirmation=False,
        )

    meds: List[AssistantMedicationDraft] = []
    for item in raw.get("medications") or []:
        name = str(item.get("drug_name_as_written") or "").strip()
        if len(name) < 2:
            continue
        m = bool(item.get("morning", False))
        n = bool(item.get("noon", False))
        e = bool(item.get("night", False))
        if not (m or n or e):
            m = True
        times = _slots_to_times(m, n, e)
        dur = item.get("duration_days")
        qty = item.get("quantity")
        if qty is None and dur:
            qty = float(int(dur) * len(times))
        matched = _match_existing(name, name.lower(), req.existing_medications)
        action_mode = "refill" if (item.get("action_mode") == "refill" and matched) else "add"
        meds.append(
            AssistantMedicationDraft(
                drug_name_as_written=name,
                strength=str(item.get("strength") or "").strip(),
                form=str(item.get("form") or "tablet").lower(),
                frequency=f"{1 if m else 0}-{1 if n else 0}-{1 if e else 0}",
                morning=m,
                noon=n,
                night=e,
                schedule_times=times,
                food_timing=str(item.get("food_timing") or "after_food"),
                duration_days=int(dur) if dur else None,
                quantity=float(qty) if qty is not None else None,
                matched_existing_med_id=matched.id if matched else None,
                matched_existing_med_name=matched.drug_name_as_written if matched else None,
                action_mode=action_mode,
                missing_fields=[str(x) for x in (item.get("missing_fields") or [])],
                confidence=0.93,
            )
        )

    if not meds and intent in ("add_medication", "refill"):
        intent = "clarify"
    all_missing = sorted({f for med in meds for f in med.missing_fields})
    return AssistantParseResult(
        intent=intent,
        provider="openai_assistant",
        reply=str(raw.get("reply") or _localized_reply(req.language, intent, meds, all_missing)),
        medications=meds,
        missing_fields=all_missing,
        suggested_chips=["morning", "noon", "night", "before_food", "after_food", "15_days", "30_days"],
        needs_user_confirmation=True,
    )


def _try_parse_log_action(norm_msg: str, lower: str, language: str) -> Optional[AssistantParseResult]:
    """Detects natural EN/HI/GU Talk-to-Log statements for marking doses taken and/or logging BP, Sugar, Weight."""
    took_words = (
        "took ", "i took", "taken", "marked ", "already took", "completed ",
        "lidhi", "lidhu", "khadhi", "le li", "le liya", "kha li", "kha liya",
        "લીધી", "લીધું", "ખાધી", "લઈ લીધી",
        "ली", "लिया", "ली है", "खाई", "खा ली",
    )
    is_add_word = _contains_any(lower, ("add ", "start ", "prescribe", "ઉમેરો", "શરૂ", "जोड़ें", "शुरू"))
    has_took = _contains_any(lower, took_words) and not is_add_word

    bp_m = re.search(r"(?:\bbp\b|blood\s*pressure|બીપી|बीपी)\s*[:\-is]*\s*(\d{2,3})\s*/\s*(\d{2,3})", lower)
    if not bp_m:
        bp_m = re.search(r"\b(\d{2,3})\s*/\s*(\d{2,3})\b", lower)
    sys_v: Optional[int] = None
    dia_v: Optional[int] = None
    if bp_m:
        sv, dv = int(bp_m.group(1)), int(bp_m.group(2))
        if 60 <= sv <= 260 and 30 <= dv <= 180:
            sys_v, dia_v = sv, dv

    sug_m = re.search(r"(?:\bsugar\b|\bglucose\b|\bfbs\b|\bppbs\b|\brbs\b|શુગર|સુગર|शुगर)\s*[:\-is]*\s*(\d{2,3})", lower)
    sug_v: Optional[int] = None
    sug_ctx = "fasting"
    if sug_m:
        val = int(sug_m.group(1))
        if 30 <= val <= 800:
            sug_v = val
            if _contains_any(lower, ("after", "pp", "meal", "jamya pachi", "જમ્યા પછી", "खाने के बाद")):
                sug_ctx = "after_meal"
            elif _contains_any(lower, ("random", "anytime", "rbs", "ગમે ત્યારે", "कभी भी")):
                sug_ctx = "random"

    wt_m = re.search(r"(?:\bweight\b|\bwt\b|વજન|वजन)\s*[:\-is]*\s*(\d{2,3}(?:\.\d+)?)\s*(?:kg|kgs)?", lower)
    wt_v: Optional[float] = None
    if wt_m:
        wv = float(wt_m.group(1))
        if 10.0 <= wv <= 300.0:
            wt_v = wv

    if not has_took and sys_v is None and sug_v is None and wt_v is None:
        return None

    slot: Optional[str] = None
    if has_took:
        if _contains_any(lower, MORNING_WORDS):
            slot = "morning"
        elif _contains_any(lower, NOON_WORDS):
            slot = "noon"
        elif _contains_any(lower, NIGHT_WORDS):
            slot = "night"
        else:
            slot = "all"

    log = LogActionDraft(
        mark_dose_taken=has_took,
        dose_slot=slot,  # type: ignore[arg-type]
        systolic=sys_v,
        diastolic=dia_v,
        blood_sugar_mg_dl=sug_v,
        sugar_context=sug_ctx,  # type: ignore[arg-type]
        weight_kg=wt_v,
        note=norm_msg[:140],
    )

    l = (language or "en").lower()
    parts: List[str] = []
    if has_took:
        slot_lbl = {
            "en": {"morning": "Morning dose", "noon": "Afternoon dose", "night": "Night dose", "all": "Due dose(s)"},
            "hi": {"morning": "सुबह की दवा", "noon": "दोपहर की दवा", "night": "रात की दवा", "all": "बाकी दवा"},
            "gu": {"morning": "સવારની દવા", "noon": "બપોરની દવા", "night": "રાતની દવા", "all": "બાકી દવા"},
        }.get(l, {"morning": "Morning dose", "noon": "Afternoon dose", "night": "Night dose", "all": "Due dose(s)"})
        parts.append(slot_lbl.get(slot or "all", "Dose"))
    if sys_v and dia_v:
        parts.append(f"BP {sys_v}/{dia_v}")
    if sug_v:
        parts.append(f"Sugar {sug_v} mg/dL")
    if wt_v:
        parts.append(f"{wt_v} kg")

    joined = " + ".join(parts)
    if l == "gu":
        reply = f"તૈયાર છે: {joined}. નીચે 'Save Log' દબાવો એટલે નોંધાઈ જશે."
    elif l == "hi":
        reply = f"तैयार है: {joined}। नीचे 'Save Log' दबाएँ ताकि यह लॉग सेव हो जाए।"
    else:
        reply = f"Ready to log: {joined}. Review below and tap Save Log to record it."

    return AssistantParseResult(
        intent="log_action",
        provider="talk_to_log_assistant",
        reply=reply,
        medications=[],
        log_draft=log,
        suggested_chips=[],
        needs_user_confirmation=True,
    )


async def parse_assistant_message(req: AssistantParseRequest) -> AssistantParseResult:
    norm_msg = _norm_digits(req.message).strip()
    lower = norm_msg.lower()

    log_hit = _try_parse_log_action(norm_msg, lower, req.language)
    if log_hit is not None:
        return log_hit

    is_question = _contains_any(lower, QUESTION_KEYWORDS) or ("?" in norm_msg and not _contains_any(lower, ("add", "refill", "ઉમેરો", "जोड़ें")))
    if is_question:
        return AssistantParseResult(
            intent="routine_question",
            provider="multilingual_rule_assistant",
            reply="",
            medications=[],
            needs_user_confirmation=False,
        )

    settings = get_settings()
    if settings.openai_api_key:
        try:
            ai_res = await _try_openai_parse(req, settings.openai_api_key)
            if ai_res is not None:
                return ai_res
        except Exception:
            pass
    elif settings.gemini_api_key:
        try:
            gemini_url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent"
                f"?key={settings.gemini_api_key}"
            )
            prompt = (
                "You are PillPal's multilingual medication entry parser (EN/HI/GU/Hinglish/Gujlish). Never give medical advice. "
                f"Language: {req.language}. Message: {req.message}. "
                'Return strict JSON: {"intent":"add_medication|refill|routine_question|clarify","reply":"short message",'
                '"medications":[{"drug_name_as_written":"","strength":"","form":"tablet","morning":true,"noon":false,"night":false,'
                '"food_timing":"after_food","duration_days":null,"quantity":null,"action_mode":"add"}],"missing_fields":[]}'
            )
            async with httpx.AsyncClient(timeout=20.0) as client:
                resp = await client.post(
                    gemini_url,
                    json={
                        "contents": [{"parts": [{"text": prompt}]}],
                        "generationConfig": {"responseMimeType": "application/json"},
                    },
                )
                resp.raise_for_status()
                cands = resp.json().get("candidates") or []
                parts = (cands[0].get("content") or {}).get("parts") or [] if cands else []
                raw = json.loads(parts[0]["text"]) if parts else {}
                g_meds = raw.get("medications") or []
                if g_meds:
                    drafts_g = [
                        AssistantMedicationDraft(
                            drug_name_as_written=str(it.get("drug_name_as_written") or "").strip(),
                            strength=str(it.get("strength") or "").strip(),
                            form=str(it.get("form") or "tablet").lower(),
                            frequency=f"{1 if it.get('morning', True) else 0}-{1 if it.get('noon', False) else 0}-{1 if it.get('night', False) else 0}",
                            morning=bool(it.get("morning", True)),
                            noon=bool(it.get("noon", False)),
                            night=bool(it.get("night", False)),
                            schedule_times=_slots_to_times(bool(it.get("morning", True)), bool(it.get("noon", False)), bool(it.get("night", False))),
                            food_timing=str(it.get("food_timing") or "after_food"),
                            duration_days=it.get("duration_days"),
                            quantity=it.get("quantity"),
                            action_mode="add",
                        )
                        for it in g_meds
                        if len(str(it.get("drug_name_as_written") or "").strip()) >= 2
                    ]
                    if drafts_g:
                        return AssistantParseResult(
                            intent=raw.get("intent", "add_medication"),
                            provider="gemini_assistant",
                            reply=str(raw.get("reply") or _localized_reply(req.language, "add_medication", drafts_g, [])),
                            medications=drafts_g,
                            needs_user_confirmation=True,
                        )
        except Exception:
            pass

    is_refill_hint = _contains_any(lower, REFILL_KEYWORDS)
    drafts: List[AssistantMedicationDraft] = []
    for clause in _split_clauses(norm_msg):
        draft = _extract_clause_draft(clause, req.existing_medications, is_refill_hint)
        if draft is not None:
            drafts.append(draft)

    if not drafts:
        return AssistantParseResult(
            intent="clarify",
            provider="multilingual_rule_assistant",
            reply=_localized_reply(req.language, "clarify", [], ["drug_name"]),
            medications=[],
            missing_fields=["drug_name"],
            suggested_chips=["morning", "after_food", "15_days"],
            needs_user_confirmation=True,
        )

    has_refill = all(d.action_mode == "refill" for d in drafts)
    intent = "refill" if has_refill else "add_medication"
    all_missing = sorted({f for d in drafts for f in d.missing_fields})
    chips: List[str] = ["morning", "noon", "night", "before_food", "after_food", "15_days", "30_days"]

    return AssistantParseResult(
        intent=intent,
        provider="multilingual_rule_assistant",
        reply=_localized_reply(req.language, intent, drafts, all_missing),
        medications=drafts,
        missing_fields=all_missing,
        suggested_chips=chips,
        needs_user_confirmation=True,
    )


_LOC_WORDS: Dict[str, Dict[str, str]] = {
    "en": {
        "morning": "Morning",
        "noon": "Afternoon",
        "night": "Night",
        "before_food": "Before food",
        "after_food": "After food",
        "with_food": "With food",
        "unspecified": "Anytime",
        "days": "days",
        "stock": "Stock",
        "tablet": "tablet",
        "capsule": "capsule",
        "syrup": "syrup",
        "drops": "drops",
        "injection": "injection",
        "inhaler": "inhaler",
        "cream": "cream",
        "powder": "powder",
        "other": "unit",
        "rx_from": "Prescription from",
        "summary_hdr": "Translated Prescription",
        "no_meds": "I could not clearly read any medicine from this photo. Please speak or type what the doctor wrote and I will create the stock draft.",
    },
    "hi": {
        "morning": "सुबह",
        "noon": "दोपहर",
        "night": "रात",
        "before_food": "खाने से पहले",
        "after_food": "खाने के बाद",
        "with_food": "खाने के साथ",
        "unspecified": "किसी भी समय",
        "days": "दिन",
        "stock": "स्टॉक",
        "tablet": "गोली",
        "capsule": "कैप्सूल",
        "syrup": "सिरप",
        "drops": "बूंद",
        "injection": "इंजेक्शन",
        "inhaler": "इन्हेलर",
        "cream": "मलहम",
        "powder": "चूर्ण",
        "other": "इकाई",
        "rx_from": "डॉक्टर पर्चा:",
        "summary_hdr": "पर्चे का सरल अनुवाद",
        "no_meds": "फोटो से दवा स्पष्ट नहीं पढ़ी जा सकी। कृपया माइक से बोलें या टाइप करें, मैं स्टॉक ड्राफ्ट बना दूँगा।",
    },
    "gu": {
        "morning": "સવારે",
        "noon": "બપોરે",
        "night": "રાત્રે",
        "before_food": "જમ્યા પહેલાં",
        "after_food": "જમ્યા પછી",
        "with_food": "જમવા સાથે",
        "unspecified": "કોઈપણ સમયે",
        "days": "દિવસ",
        "stock": "સ્ટોક",
        "tablet": "ગોળી",
        "capsule": "કેપ્સ્યુલ",
        "syrup": "સીરપ",
        "drops": "ટીપાં",
        "injection": "ઇન્જેક્શન",
        "inhaler": "ઇન્હેલર",
        "cream": "મલમ",
        "powder": "પાવડર",
        "other": "નંગ",
        "rx_from": "ડૉક્ટર પ્રિસ્ક્રિપ્શન:",
        "summary_hdr": "પ્રિસ્ક્રિપ્શનનો સરળ અનુવાદ",
        "no_meds": "ફોટોમાંથી દવા સ્પષ્ટ વંચાઈ નથી. કૃપા કરીને માઇકથી બોલો અથવા ટાઇપ કરો, હું સ્ટોક ડ્રાફ્ટ બનાવી આપીશ.",
    },
}


def build_localized_rx_summary(
    lang: str,
    doctor_name: Optional[str],
    meds: List[AssistantMedicationDraft],
) -> str:
    l = (lang or "en").lower()
    w = _LOC_WORDS.get(l, _LOC_WORDS["en"])
    if not meds:
        return w["no_meds"]

    lines: List[str] = []
    header = f"{w['summary_hdr']}" + (f" ({w['rx_from']} {doctor_name})" if doctor_name else "")
    lines.append(header + ":")
    for idx, m in enumerate(meds, start=1):
        slots: List[str] = []
        if m.morning:
            slots.append(w["morning"])
        if m.noon:
            slots.append(w["noon"])
        if m.night:
            slots.append(w["night"])
        slot_txt = " + ".join(slots) if slots else w["morning"]
        food_txt = w.get(m.food_timing, w["after_food"])
        form_txt = w.get((m.form or "tablet").lower(), w["other"])
        parts = [f"{idx}) {m.drug_name_as_written} {m.strength}".strip(), slot_txt, food_txt]
        if m.duration_days:
            parts.append(f"{m.duration_days} {w['days']}")
        if m.quantity:
            q_num = int(m.quantity) if float(m.quantity).is_integer() else m.quantity
            parts.append(f"{w['stock']}: {q_num} {form_txt}")
        lines.append(" · ".join(parts))
    return "\n".join(lines)


def _slots_from_times_or_freq(schedule_times: List[str], freq: str) -> Tuple[bool, bool, bool]:
    norm_f = normalize_frequency(freq)
    if norm_f in ("1-0-1", "BD", "BID"):
        return True, False, True
    if norm_f in ("1-1-1", "TDS", "TID", "1-1-1-1", "QID"):
        return True, True, True
    if norm_f in ("1-0-0", "OD", "WEEKLY"):
        return True, False, False
    if norm_f == "0-1-0":
        return False, True, False
    if norm_f in ("0-0-1", "HS"):
        return False, False, True
    if norm_f == "1-1-0":
        return True, True, False
    if norm_f == "0-1-1":
        return False, True, True
    m = any(int(t.split(":")[0]) < 11 for t in schedule_times if ":" in t)
    n = any(11 <= int(t.split(":")[0]) < 16 for t in schedule_times if ":" in t)
    e = any(int(t.split(":")[0]) >= 16 for t in schedule_times if ":" in t)
    if not (m or n or e):
        return True, False, False
    return m, n, e


async def _try_openai_vision_chat(
    file_bytes: bytes,
    content_type: str,
    note: str,
    language: str,
    existing: List[ExistingMedicationRef],
    api_key: str,
) -> Optional[AssistantPhotoParseResult]:
    b64 = base64.b64encode(file_bytes).decode("ascii")
    existing_text = ", ".join(f"{m.drug_name_as_written} ({m.strength})" for m in existing) or "none"
    lang_name = {"gu": "Gujarati", "hi": "Hindi", "en": "English"}.get((language or "en").lower(), "English")
    prompt = (
        f"Read this doctor prescription image and translate all medicines, timings (morning/noon/night), "
        f"food rules (before/after food), durations, and instructions clearly into {lang_name}. "
        "NEVER invent unclear numbers or give medical dosing advice.\n"
        f"User note alongside photo: {note or 'none'}\n"
        f"Existing active medicines (for refill matching): {existing_text}\n"
        "Return strict JSON: "
        '{"doctor_name":null,"prescription_date":"YYYY-MM-DD or null","raw_text":"",'
        '"translated_summary":"clear multi-line translation in ' + lang_name + '",'
        '"unclear_notes":["any unreadable items or empty"],'
        '"medications":[{"drug_name_as_written":"","strength":"","form":"tablet","morning":true,"noon":false,"night":false,'
        '"food_timing":"before_food|after_food|with_food|unspecified","duration_days":null,"quantity":null,"missing_fields":[]}]}'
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
        raw = json.loads(resp.json()["choices"][0]["message"]["content"])

    drafts: List[AssistantMedicationDraft] = []
    for item in raw.get("medications") or []:
        name = str(item.get("drug_name_as_written") or "").strip()
        if len(name) < 2:
            continue
        m = bool(item.get("morning", False))
        n = bool(item.get("noon", False))
        e = bool(item.get("night", False))
        if not (m or n or e):
            m = True
        times = _slots_to_times(m, n, e)
        dur = item.get("duration_days")
        qty = item.get("quantity")
        if qty is None and dur:
            qty = float(int(dur) * len(times))
        matched = _match_existing(name, name.lower(), existing)
        drafts.append(
            AssistantMedicationDraft(
                drug_name_as_written=name,
                strength=str(item.get("strength") or "").strip(),
                form=str(item.get("form") or "tablet").lower(),
                frequency=f"{1 if m else 0}-{1 if n else 0}-{1 if e else 0}",
                morning=m,
                noon=n,
                night=e,
                schedule_times=times,
                food_timing=str(item.get("food_timing") or "after_food"),
                duration_days=int(dur) if dur else None,
                quantity=float(qty) if qty is not None else None,
                matched_existing_med_id=matched.id if matched else None,
                matched_existing_med_name=matched.drug_name_as_written if matched else None,
                action_mode="add",
                missing_fields=[str(x) for x in (item.get("missing_fields") or [])],
                confidence=0.9,
            )
        )

    rx_date = None
    if raw.get("prescription_date"):
        try:
            rx_date = dt.date.fromisoformat(str(raw["prescription_date"]))
        except ValueError:
            rx_date = None

    summary = str(raw.get("translated_summary") or "").strip() or build_localized_rx_summary(
        language, raw.get("doctor_name"), drafts
    )
    unclear = [str(u) for u in (raw.get("unclear_notes") or []) if str(u).strip()]
    all_missing = sorted({f for d in drafts for f in d.missing_fields})
    reply = _localized_reply(language, "add_medication" if drafts else "clarify", drafts, all_missing)

    return AssistantPhotoParseResult(
        provider="openai_vision_translator",
        doctor_name=raw.get("doctor_name"),
        prescription_date=rx_date,
        raw_text=str(raw.get("raw_text") or ""),
        translated_summary=summary,
        reply=reply,
        medications=drafts,
        vitals_draft=extract_vitals_and_labs(str(raw.get("raw_text") or "")),
        unclear_notes=unclear,
        missing_fields=all_missing,
    )


async def _try_gemini_vision_chat(
    file_bytes: bytes,
    content_type: str,
    note: str,
    language: str,
    existing: List[ExistingMedicationRef],
    api_key: str,
    model: str = "gemini-2.0-flash",
) -> Optional[AssistantPhotoParseResult]:
    b64 = base64.b64encode(file_bytes).decode("ascii")
    lang_name = {"gu": "Gujarati", "hi": "Hindi", "en": "English"}.get((language or "en").lower(), "English")
    prompt = (
        f"Read this prescription or lab report image and summarize medicines, timings, and any BP/sugar/weight lab numbers in {lang_name}. "
        f"Note: {note or 'none'}. NEVER invent unclear values or give medical advice. Return strict JSON: "
        '{"doctor_name":null,"raw_text":"","translated_summary":"","unclear_notes":[],"medications":[{"drug_name_as_written":"","strength":"","form":"tablet","morning":true,"noon":false,"night":false,"food_timing":"after_food","duration_days":null,"quantity":null}]}'
    )
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(
            url,
            json={
                "contents": [{"parts": [{"text": prompt}, {"inline_data": {"mime_type": content_type, "data": b64}}]}],
                "generationConfig": {"responseMimeType": "application/json"},
            },
        )
        resp.raise_for_status()
        cands = resp.json().get("candidates") or []
        parts = (cands[0].get("content") or {}).get("parts") or [] if cands else []
        raw = json.loads(parts[0]["text"]) if parts else None
    if not raw:
        return None
    drafts: List[AssistantMedicationDraft] = []
    for item in raw.get("medications") or []:
        name = str(item.get("drug_name_as_written") or "").strip()
        if len(name) < 2:
            continue
        m = bool(item.get("morning", True))
        n = bool(item.get("noon", False))
        e = bool(item.get("night", False))
        times = _slots_to_times(m, n, e)
        matched = _match_existing(name, name.lower(), existing)
        drafts.append(
            AssistantMedicationDraft(
                drug_name_as_written=name,
                strength=str(item.get("strength") or "").strip(),
                form=str(item.get("form") or "tablet").lower(),
                frequency=f"{1 if m else 0}-{1 if n else 0}-{1 if e else 0}",
                morning=m,
                noon=n,
                night=e,
                schedule_times=times,
                food_timing=str(item.get("food_timing") or "after_food"),
                duration_days=item.get("duration_days"),
                quantity=item.get("quantity"),
                matched_existing_med_id=matched.id if matched else None,
                matched_existing_med_name=matched.drug_name_as_written if matched else None,
            )
        )
    raw_text = str(raw.get("raw_text") or "")
    vitals = extract_vitals_and_labs(raw_text)
    summary = str(raw.get("translated_summary") or "").strip() or build_localized_rx_summary(language, raw.get("doctor_name"), drafts)
    reply = _localized_reply(language, "add_medication" if drafts else "clarify", drafts, [])
    return AssistantPhotoParseResult(
        provider="gemini_vision_translator",
        doctor_name=raw.get("doctor_name"),
        raw_text=raw_text,
        translated_summary=summary,
        reply=reply,
        medications=drafts,
        vitals_draft=vitals,
        unclear_notes=[str(x) for x in (raw.get("unclear_notes") or [])],
    )


async def parse_assistant_photo(
    *,
    file_bytes: Optional[bytes],
    content_type: Optional[str],
    message: str,
    language: str,
    existing_medications: List[ExistingMedicationRef],
    ocr_text_override: Optional[str] = None,
) -> AssistantPhotoParseResult:
    note = _norm_digits(message or "").strip()
    ct = (content_type or "image/jpeg").lower()
    settings = get_settings()

    if file_bytes and ct.startswith("image/") and not ocr_text_override:
        if settings.openai_api_key:
            try:
                ai_res = await _try_openai_vision_chat(
                    file_bytes, ct, note, language, existing_medications, settings.openai_api_key
                )
                if ai_res is not None:
                    return ai_res
            except Exception:
                pass
        if settings.gemini_api_key:
            try:
                ai_res = await _try_gemini_vision_chat(
                    file_bytes, ct, note, language, existing_medications, settings.gemini_api_key, settings.gemini_model
                )
                if ai_res is not None:
                    return ai_res
            except Exception:
                pass

    extracted = await extract_prescription(
        file_bytes=file_bytes,
        content_type=ct if file_bytes else None,
        ocr_text_override=ocr_text_override,
    )

    # Check if user attached an override note (e.g. "15 days stock") alongside the photo
    note_dur: Optional[int] = None
    note_qty: Optional[float] = None
    if note:
        dm = DURATION_RE.search(note)
        if dm:
            note_dur = _duration_days_from_match(dm.group(1), dm.group(2))
        qm = QTY_RE.search(note)
        if qm:
            num = qm.group(1) or qm.group(3)
            if num:
                note_qty = float(num)

    drafts: List[AssistantMedicationDraft] = []
    unclear: List[str] = []

    for item in extracted.medications:
        m, n, e = _slots_from_times_or_freq(item.schedule_times, item.frequency)
        times = _slots_to_times(m, n, e)
        dur = item.duration_days or note_dur
        qty = item.quantity
        if qty is None and note_qty is not None:
            qty = note_qty
        elif qty is None and dur is not None:
            qty = float(dur * len(times))

        matched = _match_existing(item.drug_name_as_written, item.drug_name_as_written.lower(), existing_medications)
        missing: List[str] = []
        if not item.strength:
            missing.append("strength")
        if not item.food_timing or item.food_timing == "unspecified":
            missing.append("food_timing")
        if qty is None and dur is None:
            missing.append("quantity")

        if item.validation_flags:
            unclear.append(f"{item.drug_name_as_written}: {', '.join(item.validation_flags)}")

        drafts.append(
            AssistantMedicationDraft(
                drug_name_as_written=item.drug_name_as_written,
                strength=item.strength,
                form=item.form,
                frequency=item.frequency,
                morning=m,
                noon=n,
                night=e,
                schedule_times=times,
                food_timing=item.food_timing if item.food_timing != "unspecified" else "after_food",
                duration_days=dur,
                quantity=qty,
                dose_units_per_intake=item.dose_units_per_intake,
                matched_existing_med_id=matched.id if matched else None,
                matched_existing_med_name=matched.drug_name_as_written if matched else None,
                action_mode="add",
                missing_fields=missing,
                confidence=item.confidence,
            )
        )

    # If photo was unreadable/empty but user also spoke/typed a medicine in the note, parse that cleanly
    if not drafts and note:
        note_parsed = await parse_assistant_message(
            AssistantParseRequest(message=note, language=language, existing_medications=existing_medications)
        )
        drafts = note_parsed.medications

    translated_summary = build_localized_rx_summary(language, extracted.doctor_name, drafts)
    all_missing = sorted({f for d in drafts for f in d.missing_fields})
    reply = _localized_reply(language, "add_medication" if drafts else "clarify", drafts, all_missing)

    return AssistantPhotoParseResult(
        provider=f"{extracted.provider}_translator",
        doctor_name=extracted.doctor_name,
        prescription_date=extracted.prescription_date,
        raw_text=extracted.raw_text,
        translated_summary=translated_summary,
        reply=reply,
        medications=drafts,
        vitals_draft=extracted.vitals_draft,
        unclear_notes=unclear,
        missing_fields=all_missing,
    )
