from typing import Optional

from fastapi import FastAPI, File, Form, UploadFile

from app.schemas import AssistantParseRequest, AssistantParseResult, ExtractionResult
from app.services.chat_assistant import parse_assistant_message
from app.services.extraction import extract_prescription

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
