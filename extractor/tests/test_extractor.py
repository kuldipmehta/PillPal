from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_extract_text_prescription_grounds_snippets_and_flags_uncertain():
    rx_text = (
        "Dr. S. Nair\n"
        "Date: 2026-11-24\n"
        "1) Tab. Metformin 500 mg 1-0-1 after food x 30 days (Qty: 60)\n"
        "2) Tab. Glimepiride OD before breakfast\n"
        "Lab: HbA1c in 90 days"
    )
    resp = client.post("/api/v1/extract", data={"ocr_text_override": rx_text})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["doctor_name"] == "Dr. S. Nair"
    assert len(data["medications"]) == 2

    m1 = data["medications"][0]
    assert m1["drug_name_as_written"] == "Metformin"
    assert m1["strength"] == "500 mg"
    assert m1["frequency"] == "1-0-1"
    assert m1["source_snippets"]["strength"] == "500 mg"
    assert m1["validation_flags"] == []

    # Missing strength on Glimepiride triggers deterministic flag
    m2 = data["medications"][1]
    assert m2["drug_name_as_written"] == "Glimepiride"
    assert "unverified_or_missing_strength" in m2["validation_flags"]
    assert "low_extraction_confidence" in m2["validation_flags"]

    assert len(data["appointments_or_tests"]) == 1
    assert data["appointments_or_tests"][0]["kind"] == "lab_test"


def test_extract_natural_rx_strips_verbs_and_parses_bare_strength():
    rx_text = (
        "Dr Ashish Sheth\n"
        "Date: 2026-11-30\n"
        "1) Start tab aceclo para two times day for 15;days after food 1-0-1 after food x 6 days (Qty: 12)\n"
        "2) Tab. Pantocid. 40 once for before breakfast x 6 days #6"
    )
    resp = client.post("/api/v1/extract", data={"ocr_text_override": rx_text})
    assert resp.status_code == 200, resp.text
    meds = resp.json()["medications"]
    assert len(meds) == 2

    assert meds[0]["drug_name_as_written"] == "Aceclo Para"
    assert meds[0]["frequency"] == "1-0-1"
    assert meds[0]["food_timing"] == "after_food"
    assert meds[0]["quantity"] == 12

    assert meds[1]["drug_name_as_written"] == "Pantocid"
    assert meds[1]["strength"] == "40 mg"
    assert meds[1]["frequency"] == "OD"
    assert meds[1]["food_timing"] == "before_food"
    assert meds[1]["quantity"] == 6


def test_assistant_parses_gujarati_and_gujlish_with_stock_and_slots():
    resp = client.post(
        "/api/v1/assistant/parse",
        json={
            "message": "સવારે જમ્યા પહેલા પૅન-ડી ૪૦ ૧૫ દિવસ માટે ઉમેરો",
            "language": "gu",
            "existing_medications": [],
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["intent"] == "add_medication"
    assert data["needs_user_confirmation"] is True
    assert len(data["medications"]) == 1
    med = data["medications"][0]
    assert med["strength"] == "40 mg"
    assert med["morning"] is True
    assert med["noon"] is False
    assert med["night"] is False
    assert med["food_timing"] == "before_food"
    assert med["duration_days"] == 15
    assert med["quantity"] == 15.0


def test_assistant_matches_existing_medicine_for_refill_draft():
    resp = client.post(
        "/api/v1/assistant/parse",
        json={
            "message": "Refill Dolo 650 15 tablets",
            "language": "en",
            "existing_medications": [
                {"id": "med-1", "drug_name_as_written": "Dolo", "strength": "650 mg"}
            ],
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["intent"] == "refill"
    assert data["medications"][0]["matched_existing_med_id"] == "med-1"
    assert data["medications"][0]["quantity"] == 15.0
    assert data["medications"][0]["action_mode"] == "refill"


def test_assistant_detects_routine_question_without_creating_draft():
    resp = client.post(
        "/api/v1/assistant/parse",
        json={
            "message": "What medicines do I take tonight?",
            "language": "en",
            "existing_medications": [],
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["intent"] == "routine_question"
    assert data["medications"] == []


def test_assistant_photo_translates_prescription_into_gujarati_and_prepares_stock():
    rx_text = (
        "Dr. S. Patel\n"
        "1) Tab. Pantocid 40 mg OD before food x 15 days\n"
        "2) Tab. Metformin 500 mg 1-0-1 after food x 10 days"
    )
    resp = client.post(
        "/api/v1/assistant/parse-photo",
        data={
            "ocr_text_override": rx_text,
            "language": "gu",
            "message": "",
            "existing_medications_json": "[]",
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["doctor_name"] == "Dr. S. Patel"
    assert len(data["medications"]) == 2
    assert data["medications"][0]["quantity"] == 15.0
    assert data["medications"][1]["quantity"] == 20.0
    assert "સવારે" in data["translated_summary"]
    assert "જમ્યા પહેલાં" in data["translated_summary"]
    assert "દિવસ" in data["translated_summary"]


def test_talk_to_log_parses_combined_gujarati_dose_and_vitals():
    resp = client.post(
        "/api/v1/assistant/parse",
        json={
            "message": "સવારની દવા લીધી અને બીપી ૧૩૦/૮૫ અને શુગર 118",
            "language": "gu",
            "existing_medications": [],
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["intent"] == "log_action"
    log = data["log_draft"]
    assert log["mark_dose_taken"] is True
    assert log["dose_slot"] == "morning"
    assert log["systolic"] == 130
    assert log["diastolic"] == 85
    assert log["blood_sugar_mg_dl"] == 118


def test_lab_report_extraction_parses_bp_sugar_weight_and_hba1c():
    report = (
        "City Diagnostics Lab Report\n"
        "BP: 128/82 mmHg\n"
        "FBS (Fasting Blood Sugar): 114 mg/dL\n"
        "HbA1c: 6.8%\n"
        "Weight: 67.5 kg\n"
    )
    resp = client.post("/api/v1/extract", data={"ocr_text_override": report})
    assert resp.status_code == 200, resp.text
    vitals = resp.json()["vitals_draft"]
    assert vitals["systolic"] == 128
    assert vitals["diastolic"] == 82
    assert vitals["blood_sugar_mg_dl"] == 114
    assert vitals["sugar_context"] == "fasting"
    assert vitals["weight_kg"] == 67.5
    assert any("HbA1c: 6.8%" in n for n in vitals["lab_notes"])


def test_rx_diff_and_pre_brief_work_without_llm_key():
    diff_resp = client.post(
        "/api/v1/rx/diff",
        json={
            "language": "en",
            "incoming_medications": [
                {"drug_name_as_written": "Metformin", "strength": "1000 mg", "frequency": "1-0-1", "food_timing": "after_food"},
                {"drug_name_as_written": "Telma", "strength": "40 mg", "frequency": "OD", "food_timing": "after_food"},
                {"drug_name_as_written": "Dolo", "strength": "650 mg", "frequency": "OD", "food_timing": "after_food"},
            ],
            "existing_medications": [
                {"id": "m1", "drug_name_as_written": "Metformin", "strength": "500 mg", "frequency": "1-0-1", "food_timing": "after_food"},
                {"id": "m2", "drug_name_as_written": "Telmisartan", "strength": "40 mg", "frequency": "OD", "food_timing": "after_food"},
            ],
        },
    )
    assert diff_resp.status_code == 200, diff_resp.text
    items = diff_resp.json()["items"]
    assert items[0]["change_type"] == "strength_changed"
    assert items[1]["change_type"] == "possible_duplicate_salt"
    assert items[2]["change_type"] == "added"

    brief_resp = client.post(
        "/api/v1/insights/pre-brief",
        json={
            "person_name": "Kantilal",
            "language": "en",
            "days": 30,
            "total_events": 30,
            "taken": 24,
            "skipped": 1,
            "missed": 5,
            "adherence_rate_percent": 80.0,
            "morning_missed": 1,
            "noon_missed": 0,
            "night_missed": 4,
            "avg_bp": "132/84",
            "avg_sugar_mg_dl": 122,
        },
    )
    assert brief_resp.status_code == 200, brief_resp.text
    brief = brief_resp.json()
    assert brief["weakest_slot"] == "night"
    assert "80.0%" in brief["summary"]
    assert len(brief["routine_tips"]) >= 1
