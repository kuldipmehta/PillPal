namespace PillPal.Api.Contracts;

public sealed record RegisterRequest(
    string Email,
    string FullName,
    string Password,
    string PreferredLanguage = "en",
    string Timezone = "UTC");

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

public sealed record ForgotPasswordRequest(string Email);

public sealed record UserDto(
    string Id,
    string Email,
    string FullName,
    string AuthProvider,
    string PreferredLanguage,
    string Timezone);

public sealed record TokenResponse(string AccessToken, string TokenType, UserDto User);

public sealed record PersonCreateRequest(
    string DisplayName,
    DateOnly? DateOfBirth = null,
    string Timezone = "UTC",
    string PreferredLanguage = "en",
    bool VoiceRemindersEnabled = true,
    bool SeniorMode = false);

public sealed record PersonUpdateRequest(
    string? DisplayName = null,
    string? Timezone = null,
    string? PreferredLanguage = null,
    bool? VoiceRemindersEnabled = null,
    bool? SeniorMode = null);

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
    bool ConsentActive);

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
    object Changes,
    DateTimeOffset CreatedAt);
