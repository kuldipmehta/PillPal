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
