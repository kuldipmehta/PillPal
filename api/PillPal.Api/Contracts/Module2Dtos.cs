using System.Text.Json.Serialization;

namespace PillPal.Api.Contracts;

public sealed class FastApiExtractionResult
{
    [JsonPropertyName("doctor_name")] public string? DoctorName { get; set; }
    [JsonPropertyName("prescription_date")] public DateOnly? PrescriptionDate { get; set; }
    [JsonPropertyName("raw_text")] public string RawText { get; set; } = string.Empty;
    [JsonPropertyName("provider")] public string Provider { get; set; } = "local_parser";
    [JsonPropertyName("medications")] public List<FastApiExtractedMed> Medications { get; set; } = new();
    [JsonPropertyName("appointments_or_tests")] public List<FastApiExtractedAppt> AppointmentsOrTests { get; set; } = new();
}

public sealed class FastApiExtractedAppt
{
    [JsonPropertyName("kind")] public string Kind { get; set; } = "doctor_visit";
    [JsonPropertyName("title")] public string Title { get; set; } = string.Empty;
    [JsonPropertyName("days_from_now")] public int? DaysFromNow { get; set; }
    [JsonPropertyName("scheduled_date")] public DateOnly? ScheduledDate { get; set; }
    [JsonPropertyName("notes")] public string? Notes { get; set; }
    [JsonPropertyName("source_snippet")] public string SourceSnippet { get; set; } = string.Empty;
}

public sealed class FastApiExtractedMed
{
    [JsonPropertyName("drug_name_as_written")] public string DrugNameAsWritten { get; set; } = string.Empty;
    [JsonPropertyName("strength")] public string Strength { get; set; } = string.Empty;
    [JsonPropertyName("form")] public string Form { get; set; } = "tablet";
    [JsonPropertyName("frequency")] public string Frequency { get; set; } = "OD";
    [JsonPropertyName("schedule_times")] public List<string> ScheduleTimes { get; set; } = new() { "08:00" };
    [JsonPropertyName("food_timing")] public string FoodTiming { get; set; } = "unspecified";
    [JsonPropertyName("duration_days")] public int? DurationDays { get; set; }
    [JsonPropertyName("quantity")] public double? Quantity { get; set; }
    [JsonPropertyName("dose_units_per_intake")] public double DoseUnitsPerIntake { get; set; } = 1.0;
    [JsonPropertyName("source_snippets")] public Dictionary<string, string> SourceSnippets { get; set; } = new();
    [JsonPropertyName("confidence")] public double Confidence { get; set; } = 0.9;
}

public sealed record MedicationDto(
    string Id,
    string PersonId,
    string? PrescriptionId,
    string DrugNameAsWritten,
    string Strength,
    string Form,
    string Frequency,
    List<string> ScheduleTimes,
    string FoodTiming,
    int? DurationDays,
    double? Quantity,
    double? QuantityRemaining,
    double DoseUnitsPerIntake,
    Dictionary<string, string> SourceSnippets,
    Dictionary<string, string> FieldOrigins,
    List<string> ValidationFlags,
    double Confidence,
    bool NeedsConfirmation,
    string Status,
    int Version,
    DateOnly StartDate,
    DateOnly? EndDate,
    int? DaysUntilRefill);

public sealed record MedicationUpdateRequest(
    string? DrugNameAsWritten = null,
    string? Strength = null,
    string? Form = null,
    string? Frequency = null,
    List<string>? ScheduleTimes = null,
    string? FoodTiming = null,
    int? DurationDays = null,
    double? Quantity = null,
    double? QuantityRemaining = null,
    double? DoseUnitsPerIntake = null,
    string? Status = null);

public sealed record ManualMedicationInput(
    string DrugNameAsWritten,
    string Strength = "",
    string Form = "tablet",
    string Frequency = "OD",
    List<string>? ScheduleTimes = null,
    string FoodTiming = "unspecified",
    int? DurationDays = 30,
    double? Quantity = 30,
    double DoseUnitsPerIntake = 1.0);

public sealed record ManualPrescriptionCreateRequest(
    string? DoctorName,
    DateOnly? PrescriptionDate,
    List<ManualMedicationInput> Medications,
    bool ActivateImmediately = false);

public sealed record PrescriptionDto(
    string Id,
    string PersonId,
    string SourceType,
    string? OriginalFilename,
    string? SignedImageUrl,
    string? DoctorName,
    DateOnly? PrescriptionDate,
    string? RawOcrText,
    string ExtractionProvider,
    string Status,
    DateTimeOffset? ConfirmedAt,
    DateTimeOffset CreatedAt,
    List<MedicationDto> Medications);

public sealed record ConfirmPrescriptionRequest(List<string>? MedicationIds = null, DateOnly? StartDate = null);
