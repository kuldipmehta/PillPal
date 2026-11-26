namespace PillPal.Api.Contracts;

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
    string? Note);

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

public sealed record AdherenceHistoryDto(
    string PersonId,
    string PersonName,
    string Disclaimer,
    AdherenceSummaryDto Summary,
    List<DoseEventDto> Events);

public sealed record NotificationDto(
    string Id,
    string PersonId,
    string Channel,
    string Category,
    string Message,
    bool Read,
    DateTimeOffset CreatedAt);

public sealed record SafetyCheckRequest(string Text);

public sealed record SafetyCheckResponse(
    string Category,
    bool Blocked,
    string Message,
    List<string> MatchedRules);
