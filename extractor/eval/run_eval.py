"""
50-sample prescription extraction evaluation harness.
Tracks field-level accuracy and a separate dangerous error rate (wrong strength or frequency).
"""
import json
from typing import List

from app.services.extraction import parse_prescription_text


def build_50_synthetic_samples() -> List[dict]:
    templates = [
        ("Tab. Metformin 500 mg 1-0-1 after food x 30 days (Qty: 60)", "Metformin", "500 mg", "tablet", "1-0-1", "after_food", 30),
        ("Tab. Amlodipine 5 mg OD before breakfast x 30 days #30", "Amlodipine", "5 mg", "tablet", "OD", "before_food", 30),
        ("Tab. Telmisartan 40 mg 1-0-0 after breakfast x 30 days", "Telmisartan", "40 mg", "tablet", "1-0-0", "after_food", 30),
        ("Tab. Glimepiride 2 mg BD before food x 15 days", "Glimepiride", "2 mg", "tablet", "BD", "before_food", 15),
        ("Tab. Atorvastatin 10 mg HS at bedtime x 30 days", "Atorvastatin", "10 mg", "tablet", "HS", "unspecified", 30),
        ("Inj. Insulin Glargine 10 IU 0-0-1 after dinner x 30 days", "Insulin Glargine", "10 IU", "injection", "0-0-1", "after_food", 30),
        ("Cap. Pantoprazole 40 mg OD empty stomach x 14 days", "Pantoprazole", "40 mg", "capsule", "OD", "empty_stomach", 14),
        ("Tab. Losartan 50 mg 1-0-1 after meals x 30 days", "Losartan", "50 mg", "tablet", "1-0-1", "after_food", 30),
        ("Tab. Levothyroxine 50 mcg OD empty stomach x 60 days", "Levothyroxine", "50 mcg", "tablet", "OD", "empty_stomach", 60),
        ("Syp. Lactulose 15 mL BD after dinner x 10 days", "Lactulose", "15 mL", "syrup", "BD", "after_food", 10),
    ]
    samples = []
    for idx in range(50):
        t1 = templates[idx % len(templates)]
        t2 = templates[(idx + 3) % len(templates)]
        raw = (
            f"Dr. R. Mehta\n"
            f"Date: 2026-11-{(idx % 25) + 1:02d}\n"
            f"1) {t1[0]}\n"
            f"2) {t2[0]}\n"
            f"Follow up in 30 days\n"
            f"Lab: HbA1c in 90 days"
        )
        samples.append(
            {
                "id": f"rx_{idx + 1:02d}",
                "raw_text": raw,
                "expected": [
                    {
                        "drug_name_as_written": t1[1],
                        "strength": t1[2],
                        "form": t1[3],
                        "frequency": t1[4],
                        "food_timing": t1[5],
                        "duration_days": t1[6],
                    },
                    {
                        "drug_name_as_written": t2[1],
                        "strength": t2[2],
                        "form": t2[3],
                        "frequency": t2[4],
                        "food_timing": t2[5],
                        "duration_days": t2[6],
                    },
                ],
            }
        )
    return samples


def run_evaluation() -> dict:
    samples = build_50_synthetic_samples()
    fields = ["drug_name_as_written", "strength", "form", "frequency", "food_timing", "duration_days"]
    field_correct = {f: 0 for f in fields}
    field_total = {f: 0 for f in fields}
    total_meds = 0
    dangerous_errors = 0

    for sample in samples:
        res = parse_prescription_text(sample["raw_text"])
        for i, exp in enumerate(sample["expected"]):
            total_meds += 1
            pred = res.medications[i] if i < len(res.medications) else None
            med_danger = False
            for f in fields:
                field_total[f] += 1
                if pred is None:
                    if f in ("strength", "frequency"):
                        med_danger = True
                    continue
                if str(getattr(pred, f)).strip().lower() == str(exp[f]).strip().lower():
                    field_correct[f] += 1
                elif f in ("strength", "frequency"):
                    med_danger = True
            if med_danger:
                dangerous_errors += 1

    return {
        "total_samples": len(samples),
        "total_medications": total_meds,
        "field_accuracy_percent": {
            f: round((field_correct[f] / field_total[f]) * 100.0, 2) if field_total[f] else 0.0
            for f in fields
        },
        "dangerous_errors": dangerous_errors,
        "dangerous_error_rate_percent": round((dangerous_errors / total_meds) * 100.0, 2) if total_meds else 0.0,
    }


if __name__ == "__main__":
    print(json.dumps(run_evaluation(), indent=2))
