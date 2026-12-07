import datetime as dt
from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class ExtractedMedicationItem(BaseModel):
    drug_name_as_written: str
    strength: str = ""
    form: str = "tablet"
    frequency: str = "OD"
    schedule_times: List[str] = Field(default_factory=lambda: ["08:00"])
    food_timing: str = "unspecified"
    duration_days: Optional[int] = None
    quantity: Optional[float] = None
    dose_units_per_intake: float = 1.0
    source_snippets: Dict[str, str] = Field(default_factory=dict)
    confidence: float = 0.9
    validation_flags: List[str] = Field(default_factory=list)
    needs_confirmation: bool = True


class ExtractedAppointmentItem(BaseModel):
    kind: Literal["doctor_visit", "lab_test"] = "doctor_visit"
    title: str
    days_from_now: Optional[int] = None
    scheduled_date: Optional[dt.date] = None
    notes: Optional[str] = None
    source_snippet: str = ""


class LabVitalDraft(BaseModel):
    systolic: Optional[int] = None
    diastolic: Optional[int] = None
    blood_sugar_mg_dl: Optional[int] = None
    sugar_context: str = "fasting"
    weight_kg: Optional[float] = None
    lab_notes: List[str] = Field(default_factory=list)


class ExtractionResult(BaseModel):
    doctor_name: Optional[str] = None
    prescription_date: Optional[dt.date] = None
    raw_text: str = ""
    provider: str = "local_parser"
    medications: List[ExtractedMedicationItem] = Field(default_factory=list)
    appointments_or_tests: List[ExtractedAppointmentItem] = Field(default_factory=list)
    vitals_draft: Optional[LabVitalDraft] = None


class ExistingMedicationRef(BaseModel):
    id: str
    drug_name_as_written: str
    strength: str = ""
    frequency: str = ""
    food_timing: str = ""


class AssistantParseRequest(BaseModel):
    message: str
    language: str = "en"
    existing_medications: List[ExistingMedicationRef] = Field(default_factory=list)
    ocr_context: Optional[str] = None


class AssistantMedicationDraft(BaseModel):
    drug_name_as_written: str
    strength: str = ""
    form: str = "tablet"
    frequency: str = "OD"
    morning: bool = True
    noon: bool = False
    night: bool = False
    schedule_times: List[str] = Field(default_factory=lambda: ["08:00"])
    food_timing: str = "after_food"
    duration_days: Optional[int] = None
    quantity: Optional[float] = None
    dose_units_per_intake: float = 1.0
    matched_existing_med_id: Optional[str] = None
    matched_existing_med_name: Optional[str] = None
    action_mode: Literal["add", "refill"] = "add"
    missing_fields: List[str] = Field(default_factory=list)
    confidence: float = 0.88


class LogActionDraft(BaseModel):
    mark_dose_taken: bool = False
    dose_slot: Optional[Literal["morning", "noon", "night", "all"]] = None
    drug_hint: Optional[str] = None
    systolic: Optional[int] = None
    diastolic: Optional[int] = None
    blood_sugar_mg_dl: Optional[int] = None
    sugar_context: Literal["fasting", "after_meal", "random"] = "fasting"
    weight_kg: Optional[float] = None
    note: Optional[str] = None


class AssistantParseResult(BaseModel):
    intent: Literal["add_medication", "refill", "routine_question", "log_action", "clarify"] = "add_medication"
    provider: str = "multilingual_rule_assistant"
    reply: str
    medications: List[AssistantMedicationDraft] = Field(default_factory=list)
    log_draft: Optional[LogActionDraft] = None
    missing_fields: List[str] = Field(default_factory=list)
    suggested_chips: List[str] = Field(default_factory=list)
    needs_user_confirmation: bool = True


class AssistantPhotoParseResult(BaseModel):
    provider: str = "multilingual_photo_assistant"
    doctor_name: Optional[str] = None
    prescription_date: Optional[dt.date] = None
    raw_text: str = ""
    translated_summary: str
    reply: str
    medications: List[AssistantMedicationDraft] = Field(default_factory=list)
    vitals_draft: Optional[LabVitalDraft] = None
    unclear_notes: List[str] = Field(default_factory=list)
    missing_fields: List[str] = Field(default_factory=list)


class RxDiffMedInput(BaseModel):
    drug_name_as_written: str
    strength: str = ""
    frequency: str = ""
    food_timing: str = ""


class RxDiffRequest(BaseModel):
    language: str = "en"
    incoming_medications: List[RxDiffMedInput] = Field(default_factory=list)
    existing_medications: List[ExistingMedicationRef] = Field(default_factory=list)


class RxDiffItem(BaseModel):
    change_type: Literal["added", "strength_changed", "schedule_changed", "possible_duplicate_salt", "unchanged"]
    drug_name: str
    previous_label: Optional[str] = None
    new_label: str
    summary: str


class RxDiffResult(BaseModel):
    provider: str = "rx_diff_analyzer"
    summary: str
    items: List[RxDiffItem] = Field(default_factory=list)


class PreBriefRequest(BaseModel):
    person_name: str
    language: str = "en"
    days: int = 30
    total_events: int = 0
    taken: int = 0
    skipped: int = 0
    missed: int = 0
    adherence_rate_percent: float = 100.0
    morning_missed: int = 0
    noon_missed: int = 0
    night_missed: int = 0
    latest_bp: Optional[str] = None
    avg_bp: Optional[str] = None
    latest_sugar: Optional[str] = None
    avg_sugar_mg_dl: Optional[int] = None
    latest_weight_kg: Optional[float] = None


class PreBriefResult(BaseModel):
    provider: str = "insights_summarizer"
    summary: str
    routine_tips: List[str] = Field(default_factory=list)
    weakest_slot: Optional[str] = None
    disclaimer: str = (
        "Summary of recorded reminders and vitals only — not medical advice. "
        "Discuss any timing or medicine changes with your doctor."
    )
