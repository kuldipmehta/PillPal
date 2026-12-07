import json
from typing import Optional

from fastapi import FastAPI, File, Form, UploadFile

from app.schemas import (
    AssistantParseRequest,
    AssistantParseResult,
    AssistantPhotoParseResult,
    ExistingMedicationRef,
    ExtractionResult,
    PreBriefRequest,
    PreBriefResult,
    RxDiffRequest,
    RxDiffResult,
)
from app.services.chat_assistant import parse_assistant_message, parse_assistant_photo
from app.services.extraction import extract_prescription
from app.services.insights_and_diff import compute_rx_diff, generate_pre_visit_brief

app = FastAPI(
    title="PillPal Extraction Service",
    version="0.1.0",
    description="Prescription OCR/Vision extraction, deterministic rule checking, and grounding service.",
)


@app.get("/health")
def health():
    return {"status": "ok", "service": "pillpal-extractor"}


@app.post("/api/v1/extract", response_model=ExtractionResult)
async def extract_endpoint(
    file: Optional[UploadFile] = File(default=None),
    ocr_text_override: Optional[str] = Form(default=None),
):
    file_bytes: Optional[bytes] = None
    content_type: Optional[str] = None
    if file is not None:
        file_bytes = await file.read()
        content_type = file.content_type or "application/octet-stream"
    return await extract_prescription(
        file_bytes=file_bytes,
        content_type=content_type,
        ocr_text_override=ocr_text_override,
    )


@app.post("/api/v1/assistant/parse", response_model=AssistantParseResult)
async def parse_assistant_endpoint(req: AssistantParseRequest):
    return await parse_assistant_message(req)


@app.post("/api/v1/assistant/parse-photo", response_model=AssistantPhotoParseResult)
async def parse_assistant_photo_endpoint(
    file: Optional[UploadFile] = File(default=None),
    message: str = Form(default=""),
    language: str = Form(default="en"),
    existing_medications_json: str = Form(default="[]"),
    ocr_text_override: Optional[str] = Form(default=None),
):
    file_bytes: Optional[bytes] = None
    content_type: Optional[str] = None
    if file is not None:
        file_bytes = await file.read()
        content_type = file.content_type or "application/octet-stream"
    try:
        raw_existing = json.loads(existing_medications_json or "[]")
        existing = [ExistingMedicationRef.model_validate(item) for item in raw_existing]
    except Exception:
        existing = []
    return await parse_assistant_photo(
        file_bytes=file_bytes,
        content_type=content_type,
        message=message,
        language=language,
        existing_medications=existing,
        ocr_text_override=ocr_text_override,
    )


@app.post("/api/v1/rx/diff", response_model=RxDiffResult)
async def rx_diff_endpoint(req: RxDiffRequest):
    return compute_rx_diff(req)


@app.post("/api/v1/insights/pre-brief", response_model=PreBriefResult)
async def pre_brief_endpoint(req: PreBriefRequest):
    return await generate_pre_visit_brief(req)
