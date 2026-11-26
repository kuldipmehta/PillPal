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
