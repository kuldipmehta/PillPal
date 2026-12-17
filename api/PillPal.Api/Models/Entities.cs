using System.ComponentModel.DataAnnotations;

namespace PillPal.Api.Models;

public sealed class User
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    [Required] public string Email { get; set; } = string.Empty;
    [Required] public string FullName { get; set; } = string.Empty;
    public string? HashedPassword { get; set; }
    public string AuthProvider { get; set; } = "email"; // email | google | microsoft | apple
    public bool EmailVerified { get; set; } = true;
    public string PreferredLanguage { get; set; } = "en";
    public string Timezone { get; set; } = "UTC";
    public string? PhoneNumber { get; set; }
    public DateOnly? DateOfBirth { get; set; }
    public string? Gender { get; set; }
    public string? BloodGroup { get; set; }
    public string? City { get; set; }
    public string? EmergencyContactName { get; set; }
    public string? EmergencyContactPhone { get; set; }
    public string? AvatarDataUrl { get; set; }
    public DateTimeOffset? LastLoginAt { get; set; }
    public string? LastLoginProvider { get; set; }
    public string? LastLoginDevice { get; set; }
    public string? LastLoginIp { get; set; }
    public DateTimeOffset? PreviousLoginAt { get; set; }
    public string? PreviousLoginProvider { get; set; }
    public string? PreviousLoginDevice { get; set; }
    public string? PreviousLoginIp { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public List<ExternalLogin> ExternalLogins { get; set; } = new();
}

public sealed class EmailVerificationToken
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    [Required] public string UserId { get; set; } = string.Empty;
    [Required] public string TokenHash { get; set; } = string.Empty;
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? UsedAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public User? User { get; set; }
}

public sealed class ExternalLogin
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    [Required] public string UserId { get; set; } = string.Empty;
    [Required] public string Provider { get; set; } = string.Empty; // google | microsoft | apple
    [Required] public string ProviderSubject { get; set; } = string.Empty;
    public DateTimeOffset LinkedAt { get; set; } = DateTimeOffset.UtcNow;

    public User? User { get; set; }
}

public sealed class PasswordResetToken
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    [Required] public string UserId { get; set; } = string.Empty;
    [Required] public string TokenHash { get; set; } = string.Empty;
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? UsedAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public User? User { get; set; }
}

public sealed class Person
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    [Required] public string OwnerUserId { get; set; } = string.Empty;
    [Required] public string DisplayName { get; set; } = string.Empty;
    public DateOnly? DateOfBirth { get; set; }
    public string Timezone { get; set; } = "UTC";
    public string PreferredLanguage { get; set; } = "en";
    public bool VoiceRemindersEnabled { get; set; } = true;
    public bool SeniorMode { get; set; } = false;
    public string UiMode { get; set; } = "adult"; // adult | elder | child
    public double TextScale { get; set; } = 1.0;
    public string BreakfastTime { get; set; } = "08:00";
    public string LunchTime { get; set; } = "13:00";
    public string DinnerTime { get; set; } = "20:00";
    public int BeforeFoodOffsetMinutes { get; set; } = 30;
    public int AfterFoodOffsetMinutes { get; set; } = 30;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public CareCircle? CareCircle { get; set; }
    public List<Prescription> Prescriptions { get; set; } = new();
    public List<Medication> Medications { get; set; } = new();
}

public sealed class Prescription
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    [Required] public string PersonId { get; set; } = string.Empty;
    public string? UploadedByUserId { get; set; }
    public string? BlobId { get; set; }
    public string? OriginalFilename { get; set; }
    public string? ContentType { get; set; }
    public string SourceType { get; set; } = "photo"; // photo | pdf | manual
    public string? DoctorName { get; set; }
    public DateOnly? PrescriptionDate { get; set; }
    public string? RawOcrText { get; set; }
    public string ExtractionProvider { get; set; } = "fastapi_extractor";
    public string Status { get; set; } = "draft"; // draft | confirmed | archived
    public string? ConfirmedByUserId { get; set; }
    public DateTimeOffset? ConfirmedAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public Person? Person { get; set; }
    public List<Medication> Medications { get; set; } = new();
}

public sealed class Medication
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    [Required] public string PersonId { get; set; } = string.Empty;
    public string? PrescriptionId { get; set; }

    [Required] public string DrugNameAsWritten { get; set; } = string.Empty;
    public string Strength { get; set; } = string.Empty;
    public string Form { get; set; } = "tablet";
    public string Frequency { get; set; } = "OD";
    public string ScheduleTimesJson { get; set; } = "[\"08:00\"]";
    public string FoodTiming { get; set; } = "unspecified";
    public int? DurationDays { get; set; }
    public double? Quantity { get; set; }
    public double? QuantityRemaining { get; set; }
    public double DoseUnitsPerIntake { get; set; } = 1.0;
    public string? PillColor { get; set; }
    public string? PillShape { get; set; }

    public string SourceSnippetsJson { get; set; } = "{}";
    public string FieldOriginsJson { get; set; } = "{}";
    public string ValidationFlagsJson { get; set; } = "[]";
    public double Confidence { get; set; } = 1.0;
    public bool NeedsConfirmation { get; set; } = true;

    public string Status { get; set; } = "draft"; // draft | active | paused | completed
    public int Version { get; set; } = 1;
    public DateOnly StartDate { get; set; } = DateOnly.FromDateTime(DateTime.UtcNow);
    public DateOnly? EndDate { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;

    public Person? Person { get; set; }
    public Prescription? Prescription { get; set; }
    public List<DoseEvent> DoseEvents { get; set; } = new();
    public List<RefillRecord> Refills { get; set; } = new();
}

public sealed class DoseEvent
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    [Required] public string PersonId { get; set; } = string.Empty;
    [Required] public string MedicationId { get; set; } = string.Empty;
    public DateTimeOffset PlannedAt { get; set; }
    public DateTimeOffset? SnoozedUntil { get; set; }
    public string Status { get; set; } = "pending"; // pending | snoozed | taken | skipped | missed
    public DateTimeOffset? ActedAt { get; set; }
    public string? ActedByUserId { get; set; }
    public string? Note { get; set; }
    public bool CaregiverAlertSent { get; set; } = false;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public Medication? Medication { get; set; }
}

public sealed class RefillRecord
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    [Required] public string PersonId { get; set; } = string.Empty;
    [Required] public string MedicationId { get; set; } = string.Empty;
    public double QuantityAdded { get; set; }
    public string? RecordedByUserId { get; set; }
    public string? Note { get; set; }
    public DateTimeOffset RefilledAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class AppointmentOrTest
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    [Required] public string PersonId { get; set; } = string.Empty;
    public string? PrescriptionId { get; set; }
    public string Kind { get; set; } = "doctor_visit"; // doctor_visit | lab_test
    [Required] public string Title { get; set; } = string.Empty;
    public DateTimeOffset ScheduledAt { get; set; }
    public string? Location { get; set; }
    public string? Notes { get; set; }
    public string? SourceSnippet { get; set; }
    public string Status { get; set; } = "upcoming"; // upcoming | completed | cancelled
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class NotificationEvent
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    [Required] public string PersonId { get; set; } = string.Empty;
    [Required] public string RecipientUserId { get; set; } = string.Empty;
    public string Channel { get; set; } = "in_app";
    public string Category { get; set; } = "dose_reminder";
    [Required] public string Message { get; set; } = string.Empty;
    public bool Read { get; set; } = false;
    public DateTimeOffset? AcknowledgedAt { get; set; }
    public string? AcknowledgedByUserId { get; set; }
    public string? AcknowledgedByName { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class CareCircle
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    [Required] public string PatientId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public Person? Patient { get; set; }
    public List<CareCircleMember> Members { get; set; } = new();
}

public sealed class CareCircleMember
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    [Required] public string CareCircleId { get; set; } = string.Empty;
    [Required] public string UserId { get; set; } = string.Empty;
    [Required] public string Role { get; set; } = "caregiver"; // patient | caregiver | viewer
    public string RelationshipLabel { get; set; } = "family";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public CareCircle? CareCircle { get; set; }
    public User? User { get; set; }
}

public sealed class ConsentRecord
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    [Required] public string PatientId { get; set; } = string.Empty;
    [Required] public string GrantedByUserId { get; set; } = string.Empty;
    [Required] public string GranteeUserId { get; set; } = string.Empty;
    public string Scope { get; set; } = "view_adherence_and_alerts";
    public bool Active { get; set; } = true;
    public DateTimeOffset GrantedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? RevokedAt { get; set; }
}

public sealed class AuditLog
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    public string? PersonId { get; set; }
    public string? ActorUserId { get; set; }
    [Required] public string EntityType { get; set; } = string.Empty;
    [Required] public string EntityId { get; set; } = string.Empty;
    [Required] public string Action { get; set; } = string.Empty;
    public string ChangesJson { get; set; } = "{}";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class VitalReading
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString();
    [Required] public string PersonId { get; set; } = string.Empty;
    public string? RecordedByUserId { get; set; }
    public int? Systolic { get; set; }
    public int? Diastolic { get; set; }
    public int? BloodSugarMgDl { get; set; }
    public string? SugarContext { get; set; } // fasting | after_meal | random
    public double? WeightKg { get; set; }
    public string? Note { get; set; }
    public DateTimeOffset RecordedAt { get; set; } = DateTimeOffset.UtcNow;
}
