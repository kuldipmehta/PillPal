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


class ExtractionResult(BaseModel):
    doctor_name: Optional[str] = None
    prescription_date: Optional[dt.date] = None
    raw_text: str = ""
    provider: str = "local_parser"
    medications: List[ExtractedMedicationItem] = Field(default_factory=list)
    appointments_or_tests: List[ExtractedAppointmentItem] = Field(default_factory=list)


class ExistingMedicationRef(BaseModel):
    id: str
    drug_name_as_written: str
    strength: str = ""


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


class AssistantParseResult(BaseModel):
    intent: Literal["add_medication", "refill", "routine_question", "clarify"] = "add_medication"
    provider: str = "multilingual_rule_assistant"
    reply: str
    medications: List[AssistantMedicationDraft] = Field(default_factory=list)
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
    unclear_notes: List[str] = Field(default_factory=list)
    missing_fields: List[str] = Field(default_factory=list)
