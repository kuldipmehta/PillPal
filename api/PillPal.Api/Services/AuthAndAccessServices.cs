using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using PillPal.Api.Data;
using PillPal.Api.Models;
using PillPal.Api.Options;

namespace PillPal.Api.Services;

public sealed class AuthTokenService
{
    private readonly PillPalOptions _options;

    public AuthTokenService(IOptions<PillPalOptions> options) => _options = options.Value;

    public static string HashPassword(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var digest = Rfc2898DeriveBytes.Pbkdf2(password, salt, 120_000, HashAlgorithmName.SHA256, 32);
        return $"pbkdf2_sha256${Convert.ToHexString(salt).ToLowerInvariant()}${Convert.ToHexString(digest).ToLowerInvariant()}";
    }

    public static bool VerifyPassword(string password, string? stored)
    {
        if (string.IsNullOrWhiteSpace(stored)) return false;
        var parts = stored.Split('$', 3);
        if (parts.Length != 3 || parts[0] != "pbkdf2_sha256") return false;
        var salt = Convert.FromHexString(parts[1]);
        var expected = Convert.FromHexString(parts[2]);
        var actual = Rfc2898DeriveBytes.Pbkdf2(password, salt, 120_000, HashAlgorithmName.SHA256, 32);
        return CryptographicOperations.FixedTimeEquals(actual, expected);
    }

    public string CreateAccessToken(string userId)
    {
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_options.SecretKey));
        var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(
            claims: new[]
            {
                new Claim(JwtRegisteredClaimNames.Sub, userId),
                new Claim(ClaimTypes.NameIdentifier, userId)
            },
            expires: DateTime.UtcNow.AddDays(7),
            signingCredentials: creds);
        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}

public sealed record SsoIdentity(string Provider, string Subject, string Email, string FullName);

public sealed class ExternalSsoService
{
    private readonly PillPalOptions _options;
    private readonly HttpClient _http;

    public ExternalSsoService(IOptions<PillPalOptions> options, HttpClient http)
    {
        _options = options.Value;
        _http = http;
    }

    public async Task<(SsoIdentity? Identity, string? Error)> VerifyAsync(
        string provider,
        string? idToken,
        string? email,
        string? fullName,
        CancellationToken ct = default)
    {
        var normalized = (provider ?? string.Empty).Trim().ToLowerInvariant();
        if (normalized is not ("google" or "microsoft" or "apple"))
            return (null, "Unsupported SSO provider. Use google, microsoft, or apple.");

        // Production path: verify Google ID token via Google's tokeninfo endpoint when configured
        if (normalized == "google" && !string.IsNullOrWhiteSpace(_options.GoogleClientId) && !string.IsNullOrWhiteSpace(idToken))
        {
            var resp = await _http.GetAsync($"https://oauth2.googleapis.com/tokeninfo?id_token={Uri.EscapeDataString(idToken)}", ct);
            if (!resp.IsSuccessStatusCode) return (null, "Invalid Google ID token");
            var payload = await resp.Content.ReadFromJsonAsync<JsonElement>(ct);
            var aud = payload.TryGetProperty("aud", out var audProp) ? audProp.GetString() : null;
            if (!string.Equals(aud, _options.GoogleClientId, StringComparison.Ordinal))
                return (null, "Google token audience mismatch");
            var sub = payload.GetProperty("sub").GetString() ?? "";
            var gEmail = payload.GetProperty("email").GetString() ?? "";
            var gName = payload.TryGetProperty("name", out var n) ? (n.GetString() ?? gEmail) : gEmail;
            return (new SsoIdentity("google", sub, gEmail.ToLowerInvariant(), gName), null);
        }

        // Dev / local testing simulation mode when OAuth client IDs are not configured yet
        if (!_options.AllowDevSsoSimulation)
            return (null, $"SSO provider '{normalized}' is not configured for this environment.");

        var cleanEmail = !string.IsNullOrWhiteSpace(email)
            ? email.Trim().ToLowerInvariant()
            : $"{normalized}.family@pillpal.local";
        var cleanName = !string.IsNullOrWhiteSpace(fullName)
            ? fullName.Trim()
            : normalized switch
            {
                "google" => "Priya (Google)",
                "microsoft" => "Priya (Microsoft 365)",
                _ => "Priya (Apple)"
            };
        var subject = $"dev_{normalized}_{cleanEmail}";
        return (new SsoIdentity(normalized, subject, cleanEmail, cleanName), null);
    }
}

public sealed class CareAccessService
{
    public async Task<(Person? Person, string Role, int StatusCode, string? Error)> ResolveAccessAsync(
        PillPalDbContext db,
        string personId,
        string userId,
        bool requireWrite = false,
        bool requirePatientOwner = false,
        CancellationToken ct = default)
    {
        var person = await db.Persons.FirstOrDefaultAsync(p => p.Id == personId, ct);
        if (person is null) return (null, "", 404, "Patient profile not found");

        if (person.OwnerUserId == userId) return (person, "patient", 200, null);
        if (requirePatientOwner) return (null, "", 403, "Only the patient owner can perform this action");

        var circle = await db.CareCircles.FirstOrDefaultAsync(c => c.PatientId == personId, ct);
        if (circle is null) return (null, "", 403, "No care circle access");

        var member = await db.CareCircleMembers
            .FirstOrDefaultAsync(m => m.CareCircleId == circle.Id && m.UserId == userId, ct);
        if (member is null) return (null, "", 403, "Not a member of this care circle");
        if (member.Role == "patient") return (person, "patient", 200, null);

        var hasConsent = await db.ConsentRecords.AnyAsync(
            c => c.PatientId == personId && c.GranteeUserId == userId && c.Active, ct);
        if (!hasConsent)
            return (null, "", 403, "Patient consent is required before a caregiver or viewer can access records");

        if (requireWrite && member.Role == "viewer")
            return (null, "", 403, "Viewer role is read-only");

        return (person, member.Role, 200, null);
    }

    public static void RecordAudit(
        PillPalDbContext db,
        string? personId,
        string? actorUserId,
        string entityType,
        string entityId,
        string action,
        object? changes = null)
    {
        db.AuditLogs.Add(new AuditLog
        {
            PersonId = personId,
            ActorUserId = actorUserId,
            EntityType = entityType,
            EntityId = entityId,
            Action = action,
            ChangesJson = JsonSerializer.Serialize(changes ?? new { })
        });
    }
}
