using System.Text.Json.Serialization;

namespace PillPal.Api.Contracts;

// =========================================================================
// Identity & Authentication
// =========================================================================

public sealed record RegisterRequest(
    string Email,
    string FullName,
    string Password,
    string PreferredLanguage = "en",
    string Timezone = "UTC",
    string? AppBaseUrl = null);

public sealed record LoginRequest(string Email, string Password);

public sealed record SsoLoginRequest(
    string? IdToken,
    string? Email,
    string? FullName,
    string PreferredLanguage = "en",
    string Timezone = "UTC",
    string? Code = null,
    string? CodeVerifier = null,
    string? RedirectUri = null,
    string? ClientId = null);

public sealed record ForgotPasswordRequest(string Email, string? AppBaseUrl = null);

public sealed record ResetPasswordRequest(string Token, string NewPassword, string ConfirmPassword);

public sealed record VerifyEmailRequest(string Token);

public sealed record ResendVerificationRequest(string Email, string? AppBaseUrl = null);

public sealed record UserProfileUpdateRequest(
    string? FullName = null,
    string? PhoneNumber = null,
    DateOnly? DateOfBirth = null,
    string? Gender = null,
    string? BloodGroup = null,
    string? City = null,
    string? EmergencyContactName = null,
    string? EmergencyContactPhone = null,
    string? PreferredLanguage = null,
    string? AvatarUrl = null);

public sealed record UserDto(
    string Id,
    string Email,
    string FullName,
    string AuthProvider,
    string PreferredLanguage,
    string Timezone,
    bool EmailVerified = true,
    string? PhoneNumber = null,
    DateOnly? DateOfBirth = null,
    string? Gender = null,
    string? BloodGroup = null,
    string? City = null,
    string? EmergencyContactName = null,
    string? EmergencyContactPhone = null,
    string? AvatarUrl = null,
    DateTimeOffset? LastLoginAt = null,
    string? LastLoginProvider = null,
    string? LastLoginDevice = null,
    string? LastLoginIp = null,
    DateTimeOffset? PreviousLoginAt = null,
    string? PreviousLoginProvider = null,
    string? PreviousLoginDevice = null,
    string? PreviousLoginIp = null);

public sealed record LoginHistoryItemDto(
    string Id,
    string Action,
    string Provider,
    string? Device,
    string? IpAddress,
    DateTimeOffset LoggedInAt);

public sealed record TokenResponse(string AccessToken, string TokenType, UserDto User);

public sealed record RegisterResponse(
    string? AccessToken,
    string TokenType,
    UserDto User,
    bool RequiresVerification = false,
    string? Message = null);

// =========================================================================
// Patient Profiles, Care Circle & Consent
// =========================================================================

public sealed record PersonCreateRequest(
    string DisplayName,
    DateOnly? DateOfBirth = null,
    string Timezone = "UTC",
    string PreferredLanguage = "en",
    bool VoiceRemindersEnabled = true,
    bool SeniorMode = false,
    string BreakfastTime = "08:00",
    string LunchTime = "13:00",
    string DinnerTime = "20:00",
    int BeforeFoodOffsetMinutes = 30,
    int AfterFoodOffsetMinutes = 30,
    string? UiMode = null,
    double? TextScale = null);

public sealed record PersonUpdateRequest(
    string? DisplayName = null,
    string? Timezone = null,
    string? PreferredLanguage = null,
    bool? VoiceRemindersEnabled = null,
    bool? SeniorMode = null,
    string? BreakfastTime = null,
    string? LunchTime = null,
    string? DinnerTime = null,
    int? BeforeFoodOffsetMinutes = null,
    int? AfterFoodOffsetMinutes = null,
    string? UiMode = null,
    double? TextScale = null);

public sealed record PersonDto(
    string Id,
    string OwnerUserId,
    string DisplayName,
    DateOnly? DateOfBirth,
    string Timezone,
    string PreferredLanguage,
    bool VoiceRemindersEnabled,
    bool SeniorMode,
    string YourRole,
    bool ConsentActive,
    string BreakfastTime = "08:00",
    string LunchTime = "13:00",
    string DinnerTime = "20:00",
    int BeforeFoodOffsetMinutes = 30,
    int AfterFoodOffsetMinutes = 30,
    string UiMode = "adult",
    double TextScale = 1.0);

public sealed record InviteMemberRequest(string Email, string Role, string RelationshipLabel = "family");

public sealed record CareCircleMemberDto(
    string Id,
    string UserId,
    string Email,
    string FullName,
    string Role,
    string RelationshipLabel,
    bool ConsentActive);

public sealed record ConsentGrantRequest(string GranteeUserId, string Scope = "view_adherence_and_alerts");

public sealed record ConsentDto(
    string Id,
    string PatientId,
    string GranteeUserId,
    string Scope,
    bool Active,
    DateTimeOffset GrantedAt,
    DateTimeOffset? RevokedAt);

public sealed record AuditLogDto(
    string Id,
    string? PersonId,
    string? ActorUserId,
    string EntityType,
    string EntityId,
    string Action,
    Dictionary<string, object> Changes,
    DateTimeOffset CreatedAt);

// =========================================================================
// Prescriptions, AI Extraction & Medications
// =========================================================================

public sealed class LabVitalDraftDto
{
    [JsonPropertyName("systolic")] public int? Systolic { get; set; }
    [JsonPropertyName("diastolic")] public int? Diastolic { get; set; }
    [JsonPropertyName("blood_sugar_mg_dl")] public int? BloodSugarMgDl { get; set; }
    [JsonPropertyName("sugar_context")] public string SugarContext { get; set; } = "fasting";
    [JsonPropertyName("weight_kg")] public double? WeightKg { get; set; }
    [JsonPropertyName("lab_notes")] public List<string> LabNotes { get; set; } = new();
}

public sealed class FastApiExtractionResult
{
    [JsonPropertyName("doctor_name")] public string? DoctorName { get; set; }
    [JsonPropertyName("prescription_date")] public DateOnly? PrescriptionDate { get; set; }
    [JsonPropertyName("raw_text")] public string RawText { get; set; } = string.Empty;
    [JsonPropertyName("provider")] public string Provider { get; set; } = "local_parser";
    [JsonPropertyName("medications")] public List<FastApiExtractedMed> Medications { get; set; } = new();
    [JsonPropertyName("appointments_or_tests")] public List<FastApiExtractedAppt> AppointmentsOrTests { get; set; } = new();
    [JsonPropertyName("vitals_draft")] public LabVitalDraftDto? VitalsDraft { get; set; }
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
    int? DaysUntilRefill,
    string? PillColor = null,
    string? PillShape = null);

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
    string? Status = null,
    string? PillColor = null,
    string? PillShape = null);

public sealed record ManualMedicationInput(
    string DrugNameAsWritten,
    string Strength = "",
    string Form = "tablet",
    string Frequency = "OD",
    List<string>? ScheduleTimes = null,
    string FoodTiming = "unspecified",
    int? DurationDays = 30,
    double? Quantity = 30,
    double DoseUnitsPerIntake = 1.0,
    string? PillColor = null,
    string? PillShape = null);

public sealed record ManualPrescriptionCreateRequest(
    string? DoctorName,
    DateOnly? PrescriptionDate,
    List<ManualMedicationInput> Medications,
    bool ActivateImmediately = false,
    string? ExtractionProvider = null);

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

// =========================================================================
// Dose Events, Refills, Appointments, Notifications & Safety
// =========================================================================

public sealed record DoseEventDto(
    string Id,
    string PersonId,
    string MedicationId,
    string? DrugNameAsWritten,
    string? Strength,
    string? FoodTiming,
    DateTimeOffset PlannedAt,
    DateTimeOffset? SnoozedUntil,
    string Status,
    DateTimeOffset? ActedAt,
    string? Note,
    string? PillColor = null,
    string? PillShape = null);

public sealed record DoseActionRequest(string Action, int SnoozeMinutes = 15, string? Note = null);

public sealed record RefillCreateRequest(double QuantityAdded, string? Note = null);

public sealed record RefillDto(
    string Id,
    string MedicationId,
    double QuantityAdded,
    string? Note,
    DateTimeOffset RefilledAt);

public sealed record AppointmentCreateRequest(
    string Kind,
    string Title,
    DateTimeOffset ScheduledAt,
    string? Location = null,
    string? Notes = null);

public sealed record AppointmentUpdateRequest(
    string? Status = null,
    DateTimeOffset? ScheduledAt = null,
    string? Location = null,
    string? Notes = null);

public sealed record AppointmentDto(
    string Id,
    string PersonId,
    string? PrescriptionId,
    string Kind,
    string Title,
    DateTimeOffset ScheduledAt,
    string? Location,
    string? Notes,
    string? SourceSnippet,
    string Status);

public sealed record AdherenceSummaryDto(
    int TotalEvents,
    int Taken,
    int Skipped,
    int Missed,
    int Pending,
    double AdherenceRatePercent);

public sealed record VitalCreateRequest(
    int? Systolic = null,
    int? Diastolic = null,
    int? BloodSugarMgDl = null,
    string? SugarContext = "fasting",
    double? WeightKg = null,
    string? Note = null);

public sealed record VitalReadingDto(
    string Id,
    string PersonId,
    int? Systolic,
    int? Diastolic,
    int? BloodSugarMgDl,
    string? SugarContext,
    double? WeightKg,
    string? Note,
    DateTimeOffset RecordedAt);

public sealed record AdherenceHistoryDto(
    string PersonId,
    string PersonName,
    string Disclaimer,
    AdherenceSummaryDto Summary,
    List<DoseEventDto> Events,
    List<VitalReadingDto>? Vitals = null);

public sealed record NotificationDto(
    string Id,
    string PersonId,
    string Channel,
    string Category,
    string Message,
    bool Read,
    DateTimeOffset CreatedAt,
    DateTimeOffset? AcknowledgedAt = null,
    string? AcknowledgedByName = null);

public sealed record SafetyCheckRequest(string Text);

public sealed record SafetyCheckResponse(
    string Category,
    bool Blocked,
    string Message,
    List<string> MatchedRules);

public sealed record AssistantChatRequest(
    string Message,
    string Language = "en",
    string? OcrContext = null);

public sealed class AssistantMedicationDraftDto
{
    [JsonPropertyName("drug_name_as_written")] public string DrugNameAsWritten { get; set; } = string.Empty;
    [JsonPropertyName("strength")] public string Strength { get; set; } = string.Empty;
    [JsonPropertyName("form")] public string Form { get; set; } = "tablet";
    [JsonPropertyName("frequency")] public string Frequency { get; set; } = "OD";
    [JsonPropertyName("morning")] public bool Morning { get; set; } = true;
    [JsonPropertyName("noon")] public bool Noon { get; set; }
    [JsonPropertyName("night")] public bool Night { get; set; }
    [JsonPropertyName("schedule_times")] public List<string> ScheduleTimes { get; set; } = new() { "08:00" };
    [JsonPropertyName("food_timing")] public string FoodTiming { get; set; } = "after_food";
    [JsonPropertyName("duration_days")] public int? DurationDays { get; set; }
    [JsonPropertyName("quantity")] public double? Quantity { get; set; }
    [JsonPropertyName("dose_units_per_intake")] public double DoseUnitsPerIntake { get; set; } = 1.0;
    [JsonPropertyName("matched_existing_med_id")] public string? MatchedExistingMedId { get; set; }
    [JsonPropertyName("matched_existing_med_name")] public string? MatchedExistingMedName { get; set; }
    [JsonPropertyName("action_mode")] public string ActionMode { get; set; } = "add";
    [JsonPropertyName("missing_fields")] public List<string> MissingFields { get; set; } = new();
    [JsonPropertyName("confidence")] public double Confidence { get; set; } = 0.85;
}

public sealed class LogActionDraftDto
{
    [JsonPropertyName("mark_dose_taken")] public bool MarkDoseTaken { get; set; }
    [JsonPropertyName("dose_slot")] public string? DoseSlot { get; set; }
    [JsonPropertyName("drug_hint")] public string? DrugHint { get; set; }
    [JsonPropertyName("systolic")] public int? Systolic { get; set; }
    [JsonPropertyName("diastolic")] public int? Diastolic { get; set; }
    [JsonPropertyName("blood_sugar_mg_dl")] public int? BloodSugarMgDl { get; set; }
    [JsonPropertyName("sugar_context")] public string SugarContext { get; set; } = "fasting";
    [JsonPropertyName("weight_kg")] public double? WeightKg { get; set; }
    [JsonPropertyName("note")] public string? Note { get; set; }
}

public sealed class FastApiAssistantParseResult
{
    [JsonPropertyName("intent")] public string Intent { get; set; } = "add_medication";
    [JsonPropertyName("provider")] public string Provider { get; set; } = "multilingual_rule_assistant";
    [JsonPropertyName("reply")] public string Reply { get; set; } = string.Empty;
    [JsonPropertyName("medications")] public List<AssistantMedicationDraftDto> Medications { get; set; } = new();
    [JsonPropertyName("log_draft")] public LogActionDraftDto? LogDraft { get; set; }
    [JsonPropertyName("missing_fields")] public List<string> MissingFields { get; set; } = new();
    [JsonPropertyName("suggested_chips")] public List<string> SuggestedChips { get; set; } = new();
    [JsonPropertyName("needs_user_confirmation")] public bool NeedsUserConfirmation { get; set; } = true;
}

public sealed record AssistantChatResponse(
    string Intent,
    string Provider,
    bool Blocked,
    string? SafetyCategory,
    string Reply,
    bool CanCommitStock,
    bool NeedsUserConfirmation,
    List<AssistantMedicationDraftDto> Medications,
    List<string> MissingFields,
    List<string> SuggestedChips,
    LogActionDraftDto? LogDraft = null);

public sealed class FastApiAssistantPhotoResult
{
    [JsonPropertyName("provider")] public string Provider { get; set; } = "multilingual_photo_assistant";
    [JsonPropertyName("doctor_name")] public string? DoctorName { get; set; }
    [JsonPropertyName("prescription_date")] public DateOnly? PrescriptionDate { get; set; }
    [JsonPropertyName("raw_text")] public string RawText { get; set; } = string.Empty;
    [JsonPropertyName("translated_summary")] public string TranslatedSummary { get; set; } = string.Empty;
    [JsonPropertyName("reply")] public string Reply { get; set; } = string.Empty;
    [JsonPropertyName("medications")] public List<AssistantMedicationDraftDto> Medications { get; set; } = new();
    [JsonPropertyName("vitals_draft")] public LabVitalDraftDto? VitalsDraft { get; set; }
    [JsonPropertyName("unclear_notes")] public List<string> UnclearNotes { get; set; } = new();
    [JsonPropertyName("missing_fields")] public List<string> MissingFields { get; set; } = new();
}

public sealed record AssistantPhotoResponse(
    string DraftPrescriptionId,
    string? SignedImageUrl,
    string? DoctorName,
    string RawOcrText,
    string TranslatedSummary,
    string Reply,
    string Provider,
    bool Blocked,
    string? SafetyCategory,
    bool CanCommitStock,
    List<AssistantMedicationDraftDto> Medications,
    List<string> UnclearNotes,
    List<string> MissingFields,
    LabVitalDraftDto? VitalsDraft = null);

public sealed class RxDiffItemDto
{
    [JsonPropertyName("change_type")] public string ChangeType { get; set; } = "added";
    [JsonPropertyName("drug_name")] public string DrugName { get; set; } = string.Empty;
    [JsonPropertyName("previous_label")] public string? PreviousLabel { get; set; }
    [JsonPropertyName("new_label")] public string NewLabel { get; set; } = string.Empty;
    [JsonPropertyName("summary")] public string Summary { get; set; } = string.Empty;
}

public sealed class RxDiffResultDto
{
    [JsonPropertyName("provider")] public string Provider { get; set; } = "rx_diff_analyzer";
    [JsonPropertyName("summary")] public string Summary { get; set; } = string.Empty;
    [JsonPropertyName("items")] public List<RxDiffItemDto> Items { get; set; } = new();
}

public sealed class PreBriefResultDto
{
    [JsonPropertyName("provider")] public string Provider { get; set; } = "insights_summarizer";
    [JsonPropertyName("summary")] public string Summary { get; set; } = string.Empty;
    [JsonPropertyName("routine_tips")] public List<string> RoutineTips { get; set; } = new();
    [JsonPropertyName("weakest_slot")] public string? WeakestSlot { get; set; }
    [JsonPropertyName("disclaimer")] public string Disclaimer { get; set; } = string.Empty;
}

public sealed record AssistantCommitLogResponse(
    int DosesMarked,
    VitalReadingDto? VitalSaved,
    string Message);

public sealed record ConfirmChatPhotoRequest(
    string? DoctorName,
    List<ManualMedicationInput> Medications,
    string? ExtractionProvider = null);

// =========================================================================
// Subscription Plans & Payment Gateway Scaffold (Preview / Unconfigured)
// =========================================================================

public sealed record SubscriptionPlanDto(
    string Code,
    string BillingCycle,
    string Name,
    string Tagline,
    int PriceInr,
    int PriceUsdCents,
    string PriceLabelInr,
    string PriceLabelUsd,
    string? PeriodSuffix,
    int SavingsPercent,
    bool Highlighted,
    List<string> Features);

public sealed record SubscriptionCatalogResponse(
    bool PaymentGatewayConfigured,
    string GatewayProvider,
    string GatewayStatusMessage,
    List<SubscriptionPlanDto> Plans);

public sealed record CheckoutIntentRequest(
    string PlanCode,
    string? Currency = "INR");

public sealed record CheckoutIntentResponse(
    bool PaymentGatewayConfigured,
    string GatewayProvider,
    string Status,
    string Message,
    SubscriptionPlanDto Plan);
