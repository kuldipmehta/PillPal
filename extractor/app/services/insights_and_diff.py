import re
from typing import Dict, List, Optional, Tuple

import httpx

from app.config import get_settings
from app.schemas import (
    PreBriefRequest,
    PreBriefResult,
    RxDiffItem,
    RxDiffRequest,
    RxDiffResult,
)

# Canonical active-salt groups for duplicate/brand detection across common chronic medicines in India
_SALT_GROUPS: Dict[str, str] = {
    "metformin": "metformin",
    "glycomet": "metformin",
    "gluconorm": "metformin",
    "obimet": "metformin",
    "telmisartan": "telmisartan",
    "telma": "telmisartan",
    "telmikind": "telmisartan",
    "tazloc": "telmisartan",
    "cresar": "telmisartan",
    "amlodipine": "amlodipine",
    "amlogard": "amlodipine",
    "stamlo": "amlodipine",
    "amlopres": "amlodipine",
    "atorvastatin": "atorvastatin",
    "atorva": "atorvastatin",
    "tonact": "atorvastatin",
    "storvas": "atorvastatin",
    "rosuvastatin": "rosuvastatin",
    "rosuvas": "rosuvastatin",
    "rozavel": "rosuvastatin",
    "pantoprazole": "pantoprazole",
    "pantocid": "pantoprazole",
    "pan": "pantoprazole",
    "pantodac": "pantoprazole",
    "paracetamol": "paracetamol",
    "dolo": "paracetamol",
    "crocin": "paracetamol",
    "calpol": "paracetamol",
    "glimepiride": "glimepiride",
    "amaryl": "glimepiride",
    "glimy": "glimepiride",
    "losartan": "losartan",
    "losar": "losartan",
    "repace": "losartan",
    "ecosprin": "aspirin",
    "aspirin": "aspirin",
    "clopidogrel": "clopidogrel",
    "clopilet": "clopidogrel",
    "thyroxine": "levothyroxine",
    "thyronorm": "levothyroxine",
    "eltroxin": "levothyroxine",
}


def _norm_drug_token(name: str) -> Tuple[str, Optional[str]]:
    clean = re.sub(r"\b\d+(?:\.\d+)?\s*(?:mg|mcg|ml|g|iu)\b", " ", (name or "").lower())
    clean = re.sub(r"\b(?:tab|tablet|tablets|cap|capsule|syp|syrup|inj|dr)\b", " ", clean)
    clean = re.sub(r"[^a-z0-9]+", " ", clean).strip()
    first = clean.split()[0] if clean else ""
    salt = _SALT_GROUPS.get(first)
    return clean, salt


def compute_rx_diff(req: RxDiffRequest) -> RxDiffResult:
    lang = (req.language or "en").lower()
    items: List[RxDiffItem] = []

    for inc in req.incoming_medications:
        inc_clean, inc_salt = _norm_drug_token(inc.drug_name_as_written)
        inc_label = f"{inc.drug_name_as_written} {inc.strength}".strip()
        inc_sched = f"{inc.frequency} ({inc.food_timing})".strip()

        matched = None
        same_salt = None
        for ex in req.existing_medications:
            ex_clean, ex_salt = _norm_drug_token(ex.drug_name_as_written)
            if not inc_clean or not ex_clean:
                continue
            if inc_clean == ex_clean or (len(inc_clean) >= 4 and (inc_clean in ex_clean or ex_clean in inc_clean)):
                matched = ex
                break
            if inc_salt and ex_salt and inc_salt == ex_salt:
                same_salt = ex

        if matched is not None:
            ex_label = f"{matched.drug_name_as_written} {matched.strength}".strip()
            str_changed = (matched.strength or "").strip().lower() != (inc.strength or "").strip().lower()
            freq_changed = bool(matched.frequency) and matched.frequency.upper() != (inc.frequency or "").upper()
            food_changed = (
                bool(matched.food_timing)
                and matched.food_timing != "unspecified"
                and (inc.food_timing or "unspecified") != "unspecified"
                and matched.food_timing != inc.food_timing
            )
            if str_changed:
                msg = (
                    f"{matched.drug_name_as_written}: માપ બદલાયું ({matched.strength or '—'} → {inc.strength or '—'})"
                    if lang == "gu"
                    else f"{matched.drug_name_as_written}: खुराक बदली ({matched.strength or '—'} → {inc.strength or '—'})"
                    if lang == "hi"
                    else f"{matched.drug_name_as_written}: strength changed ({matched.strength or '—'} → {inc.strength or '—'})"
                )
                items.append(RxDiffItem(change_type="strength_changed", drug_name=inc.drug_name_as_written, previous_label=ex_label, new_label=inc_label, summary=msg))
            elif freq_changed or food_changed:
                msg = (
                    f"{matched.drug_name_as_written}: સમય બદલાયો ({matched.frequency} → {inc_sched})"
                    if lang == "gu"
                    else f"{matched.drug_name_as_written}: समय बदला ({matched.frequency} → {inc_sched})"
                    if lang == "hi"
                    else f"{matched.drug_name_as_written}: schedule changed ({matched.frequency} → {inc_sched})"
                )
                items.append(RxDiffItem(change_type="schedule_changed", drug_name=inc.drug_name_as_written, previous_label=ex_label, new_label=inc_label, summary=msg))
            else:
                msg = (
                    f"{inc_label} પહેલાથી જ ચાલુ છે"
                    if lang == "gu"
                    else f"{inc_label} पहले से सक्रिय है"
                    if lang == "hi"
                    else f"{inc_label} matches your active routine"
                )
                items.append(RxDiffItem(change_type="unchanged", drug_name=inc.drug_name_as_written, previous_label=ex_label, new_label=inc_label, summary=msg))
        elif same_salt is not None:
            ex_label = f"{same_salt.drug_name_as_written} {same_salt.strength}".strip()
            msg = (
                f"{inc_label} અને ચાલુ {ex_label} બંનેમાં એક જ ઘટક ({inc_salt}) હોઈ શકે છે — ડૉક્ટર સાથે ખાતરી કરો."
                if lang == "gu"
                else f"{inc_label} और सक्रिय {ex_label} में एक ही सॉल्ट ({inc_salt}) हो सकता है — डॉक्टर से पुष्टि करें।"
                if lang == "hi"
                else f"{inc_label} may share active ingredient ({inc_salt}) with active {ex_label}."
            )
            items.append(RxDiffItem(change_type="possible_duplicate_salt", drug_name=inc.drug_name_as_written, previous_label=ex_label, new_label=inc_label, summary=msg))
        else:
            msg = (
                f"નવી દવા ઉમેરાઈ: {inc_label}"
                if lang == "gu"
                else f"नई दवा जोड़ी गई: {inc_label}"
                if lang == "hi"
                else f"New medicine added: {inc_label}"
            )
            items.append(RxDiffItem(change_type="added", drug_name=inc.drug_name_as_written, new_label=inc_label, summary=msg))

    changes = sum(1 for i in items if i.change_type != "unchanged")
    if lang == "gu":
        hdr = f"હાલની દવાઓ સાથે સરખામણી: {changes} ફેરફાર / નવી દવા મળી." if items else "કોઈ દવા મળી નથી."
    elif lang == "hi":
        hdr = f"वर्तमान रूटीन से तुलना: {changes} बदलाव / नई दवा मिली।" if items else "कोई दवा नहीं मिली।"
    else:
        hdr = f"Compared with your active routine: {changes} change(s) or new item(s) detected." if items else "No medications to compare."

    return RxDiffResult(provider="rx_diff_analyzer", summary=hdr, items=items)


def _deterministic_pre_brief(req: PreBriefRequest) -> PreBriefResult:
    lang = (req.language or "en").lower()
    slot_counts = {
        "morning": req.morning_missed,
        "noon": req.noon_missed,
        "night": req.night_missed,
    }
    weakest = max(slot_counts, key=lambda k: slot_counts[k]) if max(slot_counts.values()) > 0 else None

    vitals_bits_en: List[str] = []
    vitals_bits_hi: List[str] = []
    vitals_bits_gu: List[str] = []
    if req.avg_bp or req.latest_bp:
        bp_val = req.avg_bp or req.latest_bp
        vitals_bits_en.append(f"average/latest BP {bp_val} mmHg")
        vitals_bits_hi.append(f"औसत/ताजा BP {bp_val} mmHg")
        vitals_bits_gu.append(f"સરેરાશ/તાજું BP {bp_val} mmHg")
    if req.avg_sugar_mg_dl or req.latest_sugar:
        sg_val = f"{req.avg_sugar_mg_dl} mg/dL avg" if req.avg_sugar_mg_dl else (req.latest_sugar or "")
        vitals_bits_en.append(f"blood sugar {sg_val}")
        vitals_bits_hi.append(f"ब्लड शुगर {req.avg_sugar_mg_dl or req.latest_sugar}")
        vitals_bits_gu.append(f"બ્લડ શુગર {req.avg_sugar_mg_dl or req.latest_sugar}")
    if req.latest_weight_kg:
        vitals_bits_en.append(f"weight {req.latest_weight_kg} kg")
        vitals_bits_hi.append(f"वजन {req.latest_weight_kg} kg")
        vitals_bits_gu.append(f"વજન {req.latest_weight_kg} kg")

    slot_names = {
        "en": {"morning": "Morning", "noon": "Afternoon", "night": "Night"},
        "hi": {"morning": "सुबह", "noon": "दोपहर", "night": "रात"},
        "gu": {"morning": "સવાર", "noon": "બપોર", "night": "રાત"},
    }

    tips: List[str] = []
    if lang == "gu":
        summary = (
            f"છેલ્લા {req.days} દિવસમાં {req.person_name} નું દવા પાલન {req.adherence_rate_percent}% રહ્યું "
            f"({req.taken} લીધી, {req.missed} ચૂકી)."
        )
        if vitals_bits_gu:
            summary += " નોંધાયેલા રીડિંગ્સ: " + ", ".join(vitals_bits_gu) + "."
        if weakest:
            tips.append(
                f"{slot_names['gu'][weakest]} ના ડોઝ સૌથી વધુ ({slot_counts[weakest]} વખત) ચૂક્યા છે — "
                "ભોજનનો રિમાઇન્ડર સમય ૧૫-૩૦ મિનિટ ખસેડવાનો વિચાર કરો."
            )
        if req.missed >= 3:
            tips.append("ચૂકી ગયેલી દવાઓ માટે ડૉક્ટર વિઝિટ પહેલાં પરિવાર ચેક-ઇન રિમાઇન્ડર ચાલુ રાખો.")
        disclaimer = "આ માત્ર નોંધાયેલા રિમાઇન્ડર અને હેલ્થ રીડિંગ્સનો સારાંશ છે — કોઈ તબીબી સલાહ નથી."
    elif lang == "hi":
        summary = (
            f"पिछले {req.days} दिनों में {req.person_name} का दवा पालन {req.adherence_rate_percent}% रहा "
            f"({req.taken} ली गईं, {req.missed} छूटीं)।"
        )
        if vitals_bits_hi:
            summary += " दर्ज रीडिंग: " + ", ".join(vitals_bits_hi) + "।"
        if weakest:
            tips.append(
                f"{slot_names['hi'][weakest]} की खुराक सबसे अधिक ({slot_counts[weakest]} बार) छूटी — "
                "भोजन अलार्म का समय 15-30 मिनट समायोजित करके देखें।"
            )
        if req.missed >= 3:
            tips.append("लगातार छूट रही खुराकों के लिए परिवार चेक-इन अलर्ट सक्रिय रखें।")
        disclaimer = "यह केवल दर्ज रिमाइंडर और वाइटल्स का सारांश है — चिकित्सीय सलाह नहीं है।"
    else:
        summary = (
            f"Over the last {req.days} days, {req.person_name} achieved {req.adherence_rate_percent}% adherence "
            f"({req.taken} taken, {req.missed} missed, {req.skipped} skipped)."
        )
        if vitals_bits_en:
            summary += " Recorded vitals: " + ", ".join(vitals_bits_en) + "."
        if weakest:
            tips.append(
                f"{slot_names['en'][weakest]} doses were missed most often ({slot_counts[weakest]} time(s)) — "
                "consider adjusting your meal anchor time by 15–30 minutes in Meal Settings."
            )
        if req.missed == 0 and req.taken > 0:
            tips.append("Great consistency — zero missed doses in this period.")
        disclaimer = "Summary of recorded reminders and vitals only — not medical advice. Discuss changes with your doctor."

    return PreBriefResult(
        provider="insights_summarizer",
        summary=summary,
        routine_tips=tips,
        weakest_slot=weakest,
        disclaimer=disclaimer,
    )


async def generate_pre_visit_brief(req: PreBriefRequest) -> PreBriefResult:
    base = _deterministic_pre_brief(req)
    settings = get_settings()
    if not settings.openai_api_key and not settings.gemini_api_key:
        return base

    lang_name = {"gu": "Gujarati", "hi": "Hindi", "en": "English"}.get((req.language or "en").lower(), "English")
    prompt = (
        f"Write a concise 2-sentence doctor-visit pre-brief in {lang_name} strictly summarizing ONLY the numbers below, "
        "followed by 1 practical non-medical reminder routine tip if doses were missed. NEVER diagnose, recommend drugs, or give medical advice.\n"
        f"Data: {req.model_dump_json()}"
    )

    try:
        if settings.openai_api_key:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(
                    "https://api.openai.com/v1/chat/completions",
                    headers={"Authorization": f"Bearer {settings.openai_api_key}"},
                    json={
                        "model": "gpt-4o-mini",
                        "messages": [{"role": "user", "content": prompt}],
                        "temperature": 0.2,
                    },
                )
                resp.raise_for_status()
                text = (resp.json()["choices"][0]["message"]["content"] or "").strip()
                if text:
                    return PreBriefResult(
                        provider="openai_pre_brief",
                        summary=text,
                        routine_tips=base.routine_tips,
                        weakest_slot=base.weakest_slot,
                        disclaimer=base.disclaimer,
                    )
        elif settings.gemini_api_key:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent?key={settings.gemini_api_key}"
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(
                    url,
                    json={"contents": [{"parts": [{"text": prompt}]}]},
                )
                resp.raise_for_status()
                candidates = resp.json().get("candidates") or []
                parts = (candidates[0].get("content") or {}).get("parts") or [] if candidates else []
                text = (parts[0].get("text") or "").strip() if parts else ""
                if text:
                    return PreBriefResult(
                        provider="gemini_pre_brief",
                        summary=text,
                        routine_tips=base.routine_tips,
                        weakest_slot=base.weakest_slot,
                        disclaimer=base.disclaimer,
                    )
    except Exception:
        pass

    return base
