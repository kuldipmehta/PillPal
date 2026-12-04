using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Mail;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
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
        CancellationToken ct = default,
        string? code = null,
        string? codeVerifier = null,
        string? redirectUri = null,
        string? clientId = null)
    {
        var normalized = (provider ?? string.Empty).Trim().ToLowerInvariant();
        if (normalized is not ("google" or "microsoft" or "apple"))
            return (null, "Unsupported SSO provider. Use google, microsoft, or apple.");

        // 1) Production OAuth 2.0 Authorization Code + PKCE exchange
        if (!string.IsNullOrWhiteSpace(code) && !string.IsNullOrWhiteSpace(redirectUri))
        {
            return normalized switch
            {
                "google" => await ExchangeGoogleCodeAsync(code, codeVerifier, redirectUri, clientId, ct),
                "microsoft" => await ExchangeMicrosoftCodeAsync(code, codeVerifier, redirectUri, clientId, ct),
                _ => await ExchangeAppleCodeAsync(code, redirectUri, clientId, ct),
            };
        }

        // 2) Production ID Token verification
        if (normalized == "google" && !string.IsNullOrWhiteSpace(idToken))
            return await VerifyGoogleIdTokenAsync(idToken, clientId, ct);

        if (normalized == "microsoft" && !string.IsNullOrWhiteSpace(idToken))
            return VerifyMicrosoftJwtClaims(idToken, clientId);

        if (normalized == "apple" && !string.IsNullOrWhiteSpace(idToken))
            return VerifyAppleJwtClaims(idToken, clientId);

        // 3) Dev / local testing simulation mode when OAuth client IDs are not configured yet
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

    private async Task<(SsoIdentity? Identity, string? Error)> ExchangeGoogleCodeAsync(
        string code,
        string? codeVerifier,
        string redirectUri,
        string? requestedClientId,
        CancellationToken ct)
    {
        var clientId = !string.IsNullOrWhiteSpace(requestedClientId) ? requestedClientId.Trim() : _options.GoogleClientId;
        if (string.IsNullOrWhiteSpace(clientId))
            return (null, "Google Client ID is not configured.");

        var form = new Dictionary<string, string>
        {
            ["grant_type"] = "authorization_code",
            ["code"] = code,
            ["client_id"] = clientId,
            ["redirect_uri"] = redirectUri,
        };
        if (!string.IsNullOrWhiteSpace(codeVerifier)) form["code_verifier"] = codeVerifier;
        if (!string.IsNullOrWhiteSpace(_options.GoogleClientSecret)) form["client_secret"] = _options.GoogleClientSecret;

        var resp = await _http.PostAsync("https://oauth2.googleapis.com/token", new FormUrlEncodedContent(form), ct);
        var body = await resp.Content.ReadFromJsonAsync<JsonElement>(ct);
        if (!resp.IsSuccessStatusCode)
        {
            var errMsg = body.TryGetProperty("error_description", out var d) ? d.GetString() : "Google authorization code exchange failed.";
            return (null, errMsg);
        }

        if (body.TryGetProperty("id_token", out var idTok) && !string.IsNullOrWhiteSpace(idTok.GetString()))
            return await VerifyGoogleIdTokenAsync(idTok.GetString()!, clientId, ct);

        if (body.TryGetProperty("access_token", out var accTok) && !string.IsNullOrWhiteSpace(accTok.GetString()))
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, "https://openidconnect.googleapis.com/v1/userinfo");
            req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", accTok.GetString());
            var uResp = await _http.SendAsync(req, ct);
            if (!uResp.IsSuccessStatusCode) return (null, "Could not fetch Google user profile.");
            var u = await uResp.Content.ReadFromJsonAsync<JsonElement>(ct);
            var sub = u.TryGetProperty("sub", out var s) ? s.GetString() ?? "" : "";
            var gEmail = u.TryGetProperty("email", out var e) ? e.GetString() ?? "" : "";
            var gName = u.TryGetProperty("name", out var n) ? (n.GetString() ?? gEmail) : gEmail;
            if (string.IsNullOrWhiteSpace(sub) || string.IsNullOrWhiteSpace(gEmail)) return (null, "Google profile missing email.");
            return (new SsoIdentity("google", sub, gEmail.ToLowerInvariant(), gName), null);
        }

        return (null, "Google token response did not include an identity token.");
    }

    private async Task<(SsoIdentity? Identity, string? Error)> VerifyGoogleIdTokenAsync(
        string idToken,
        string? requestedClientId,
        CancellationToken ct)
    {
        var resp = await _http.GetAsync($"https://oauth2.googleapis.com/tokeninfo?id_token={Uri.EscapeDataString(idToken)}", ct);
        if (!resp.IsSuccessStatusCode) return (null, "Invalid Google ID token");
        var payload = await resp.Content.ReadFromJsonAsync<JsonElement>(ct);
        var expectedAud = !string.IsNullOrWhiteSpace(_options.GoogleClientId) ? _options.GoogleClientId : requestedClientId;
        var aud = payload.TryGetProperty("aud", out var audProp) ? audProp.GetString() : null;
        if (!string.IsNullOrWhiteSpace(expectedAud) && !string.Equals(aud, expectedAud, StringComparison.Ordinal))
            return (null, "Google token audience mismatch");
        var sub = payload.TryGetProperty("sub", out var subProp) ? subProp.GetString() ?? "" : "";
        var gEmail = payload.TryGetProperty("email", out var emProp) ? emProp.GetString() ?? "" : "";
        var gName = payload.TryGetProperty("name", out var n) ? (n.GetString() ?? gEmail) : gEmail;
        if (string.IsNullOrWhiteSpace(sub) || string.IsNullOrWhiteSpace(gEmail)) return (null, "Google token missing email.");
        return (new SsoIdentity("google", sub, gEmail.ToLowerInvariant(), gName), null);
    }

    private async Task<(SsoIdentity? Identity, string? Error)> ExchangeMicrosoftCodeAsync(
        string code,
        string? codeVerifier,
        string redirectUri,
        string? requestedClientId,
        CancellationToken ct)
    {
        var clientId = !string.IsNullOrWhiteSpace(requestedClientId) ? requestedClientId.Trim() : _options.MicrosoftClientId;
        if (string.IsNullOrWhiteSpace(clientId))
            return (null, "Microsoft 365 Client ID is not configured.");

        var form = new Dictionary<string, string>
        {
            ["grant_type"] = "authorization_code",
            ["code"] = code,
            ["client_id"] = clientId,
            ["redirect_uri"] = redirectUri,
            ["scope"] = "openid profile email User.Read",
        };
        if (!string.IsNullOrWhiteSpace(codeVerifier)) form["code_verifier"] = codeVerifier;
        if (!string.IsNullOrWhiteSpace(_options.MicrosoftClientSecret)) form["client_secret"] = _options.MicrosoftClientSecret;

        var resp = await _http.PostAsync("https://login.microsoftonline.com/common/oauth2/v2.0/token", new FormUrlEncodedContent(form), ct);
        var body = await resp.Content.ReadFromJsonAsync<JsonElement>(ct);
        if (!resp.IsSuccessStatusCode)
        {
            var errMsg = body.TryGetProperty("error_description", out var d) ? d.GetString() : "Microsoft 365 code exchange failed.";
            return (null, errMsg);
        }

        if (body.TryGetProperty("access_token", out var accTok) && !string.IsNullOrWhiteSpace(accTok.GetString()))
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, "https://graph.microsoft.com/oidc/userinfo");
            req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", accTok.GetString());
            var uResp = await _http.SendAsync(req, ct);
            if (uResp.IsSuccessStatusCode)
            {
                var u = await uResp.Content.ReadFromJsonAsync<JsonElement>(ct);
                var sub = u.TryGetProperty("sub", out var s) ? s.GetString() ?? "" : "";
                var mEmail = (u.TryGetProperty("email", out var e) ? e.GetString() : null)
                    ?? (u.TryGetProperty("preferred_username", out var p) ? p.GetString() : null) ?? "";
                var mName = (u.TryGetProperty("name", out var n) ? n.GetString() : null) ?? mEmail;
                if (!string.IsNullOrWhiteSpace(sub) && !string.IsNullOrWhiteSpace(mEmail))
                    return (new SsoIdentity("microsoft", sub, mEmail.ToLowerInvariant(), mName), null);
            }
        }

        if (body.TryGetProperty("id_token", out var idTok) && !string.IsNullOrWhiteSpace(idTok.GetString()))
            return VerifyMicrosoftJwtClaims(idTok.GetString()!, clientId);

        return (null, "Microsoft 365 response did not include an identity.");
    }

    private (SsoIdentity? Identity, string? Error) VerifyMicrosoftJwtClaims(string idToken, string? expectedClientId)
    {
        var claims = DecodeJwtPayload(idToken);
        if (claims is null) return (null, "Invalid Microsoft ID token.");
        var aud = claims.Value.TryGetProperty("aud", out var a) ? a.GetString() : null;
        var checkAud = !string.IsNullOrWhiteSpace(_options.MicrosoftClientId) ? _options.MicrosoftClientId : expectedClientId;
        if (!string.IsNullOrWhiteSpace(checkAud) && !string.Equals(aud, checkAud, StringComparison.OrdinalIgnoreCase))
            return (null, "Microsoft token audience mismatch.");
        var sub = (claims.Value.TryGetProperty("oid", out var oid) ? oid.GetString() : null)
            ?? (claims.Value.TryGetProperty("sub", out var s) ? s.GetString() : null) ?? "";
        var email = (claims.Value.TryGetProperty("email", out var em) ? em.GetString() : null)
            ?? (claims.Value.TryGetProperty("preferred_username", out var pu) ? pu.GetString() : null) ?? "";
        var name = (claims.Value.TryGetProperty("name", out var nm) ? nm.GetString() : null) ?? email;
        if (string.IsNullOrWhiteSpace(sub) || string.IsNullOrWhiteSpace(email)) return (null, "Microsoft token missing email.");
        return (new SsoIdentity("microsoft", sub, email.ToLowerInvariant(), name), null);
    }

    private async Task<(SsoIdentity? Identity, string? Error)> ExchangeAppleCodeAsync(
        string code,
        string redirectUri,
        string? requestedClientId,
        CancellationToken ct)
    {
        var clientId = !string.IsNullOrWhiteSpace(requestedClientId) ? requestedClientId.Trim() : _options.AppleClientId;
        if (string.IsNullOrWhiteSpace(clientId) || string.IsNullOrWhiteSpace(_options.AppleClientSecret))
            return (null, "Apple Client ID and signed Client Secret are required on the server for Sign in with Apple.");

        var form = new Dictionary<string, string>
        {
            ["grant_type"] = "authorization_code",
            ["code"] = code,
            ["client_id"] = clientId,
            ["client_secret"] = _options.AppleClientSecret,
            ["redirect_uri"] = redirectUri,
        };
        var resp = await _http.PostAsync("https://appleid.apple.com/auth/token", new FormUrlEncodedContent(form), ct);
        var body = await resp.Content.ReadFromJsonAsync<JsonElement>(ct);
        if (!resp.IsSuccessStatusCode) return (null, "Apple authorization code exchange failed.");
        var idTok = body.TryGetProperty("id_token", out var tok) ? tok.GetString() : null;
        if (string.IsNullOrWhiteSpace(idTok)) return (null, "Apple token response missing id_token.");
        return VerifyAppleJwtClaims(idTok, clientId);
    }

    private (SsoIdentity? Identity, string? Error) VerifyAppleJwtClaims(string idToken, string? expectedClientId)
    {
        var claims = DecodeJwtPayload(idToken);
        if (claims is null) return (null, "Invalid Apple ID token.");
        var aud = claims.Value.TryGetProperty("aud", out var a) ? a.GetString() : null;
        var checkAud = !string.IsNullOrWhiteSpace(_options.AppleClientId) ? _options.AppleClientId : expectedClientId;
        if (!string.IsNullOrWhiteSpace(checkAud) && !string.Equals(aud, checkAud, StringComparison.Ordinal))
            return (null, "Apple token audience mismatch.");
        var sub = claims.Value.TryGetProperty("sub", out var s) ? s.GetString() ?? "" : "";
        var email = (claims.Value.TryGetProperty("email", out var e) ? e.GetString() : null) ?? $"{sub}@privaterelay.appleid.com";
        if (string.IsNullOrWhiteSpace(sub)) return (null, "Apple token missing subject.");
        return (new SsoIdentity("apple", sub, email.ToLowerInvariant(), email), null);
    }

    private static JsonElement? DecodeJwtPayload(string jwt)
    {
        var parts = jwt.Split('.');
        if (parts.Length < 2) return null;
        var padded = parts[1].Replace('-', '+').Replace('_', '/');
        padded += (padded.Length % 4) switch { 2 => "==", 3 => "=", _ => "" };
        var bytes = Convert.FromBase64String(padded);
        return JsonSerializer.Deserialize<JsonElement>(bytes);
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

public interface IPasswordResetEmailSender
{
    bool IsConfigured { get; }
    Task<bool> SendResetLinkAsync(string toEmail, string fullName, string resetUrl, CancellationToken ct = default);
    Task<bool> SendVerificationLinkAsync(string toEmail, string fullName, string verifyUrl, CancellationToken ct = default);
}

public sealed class PasswordResetEmailSender : IPasswordResetEmailSender
{
    private readonly PillPalOptions _options;
    private readonly HttpClient _http;
    private readonly ILogger<PasswordResetEmailSender> _logger;

    public PasswordResetEmailSender(
        IOptions<PillPalOptions> options,
        HttpClient http,
        ILogger<PasswordResetEmailSender> logger)
    {
        _options = options.Value;
        _http = http;
        _logger = logger;
    }

    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(_options.EmailWebhookUrl)
        || !string.IsNullOrWhiteSpace(_options.BrevoApiKey)
        || !string.IsNullOrWhiteSpace(_options.ResendApiKey)
        || !string.IsNullOrWhiteSpace(_options.SmtpHost);

    public async Task<bool> SendResetLinkAsync(string toEmail, string fullName, string resetUrl, CancellationToken ct = default)
    {
        var recipientName = string.IsNullOrWhiteSpace(fullName) ? "there" : WebUtility.HtmlEncode(fullName.Trim());
        var encodedUrl = WebUtility.HtmlEncode(resetUrl);
        var subject = "Reset your PillPal password";
        var textBody =
            $"Hi {fullName},\n\nWe received a request to reset your PillPal password.\n" +
            $"Open this link within 30 minutes to set a new password:\n{resetUrl}\n\n" +
            "If you did not request this, you can safely ignore this email.";
        var htmlBody =
            $"<div style=\"font-family:sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0f1f24;\">" +
            $"<h2 style=\"color:#0c625b;margin-top:0;\">Reset your PillPal password</h2>" +
            $"<p>Hi {recipientName},</p>" +
            $"<p>We received a request to reset your PillPal password. Click the button below within <strong>30 minutes</strong> to create a new password:</p>" +
            $"<p style=\"margin:24px 0;\"><a href=\"{encodedUrl}\" style=\"background:#0c625b;color:#ffffff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:700;display:inline-block;\">Create New Password</a></p>" +
            $"<p style=\"font-size:13px;color:#586975;\">Or copy and paste this link:<br/><a href=\"{encodedUrl}\">{encodedUrl}</a></p>" +
            $"<p style=\"font-size:12px;color:#586975;\">If you did not request this reset, you can safely ignore this email.</p>" +
            $"</div>";
        return await SendEmailAsync(toEmail, fullName, subject, textBody, htmlBody, resetUrl, ct);
    }

    public async Task<bool> SendVerificationLinkAsync(string toEmail, string fullName, string verifyUrl, CancellationToken ct = default)
    {
        var recipientName = string.IsNullOrWhiteSpace(fullName) ? "there" : WebUtility.HtmlEncode(fullName.Trim());
        var encodedUrl = WebUtility.HtmlEncode(verifyUrl);
        var subject = "Verify your PillPal email address";
        var textBody =
            $"Welcome to PillPal, {fullName}!\n\nPlease verify your email address to activate your account and sign in:\n{verifyUrl}\n\n" +
            "This link expires in 24 hours. If you did not create this account, you can safely ignore this email.";
        var htmlBody =
            $"<div style=\"font-family:sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0f1f24;\">" +
            $"<h2 style=\"color:#0c625b;margin-top:0;\">Verify your PillPal account</h2>" +
            $"<p>Hi {recipientName},</p>" +
            $"<p>Thanks for registering on PillPal! Click the button below to verify your email address and sign in:</p>" +
            $"<p style=\"margin:24px 0;\"><a href=\"{encodedUrl}\" style=\"background:#0c625b;color:#ffffff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:700;display:inline-block;\">Verify Email &amp; Sign In</a></p>" +
            $"<p style=\"font-size:13px;color:#586975;\">Or copy and paste this link:<br/><a href=\"{encodedUrl}\">{encodedUrl}</a></p>" +
            $"<p style=\"font-size:12px;color:#586975;\">This verification link expires in 24 hours.</p>" +
            $"</div>";
        return await SendEmailAsync(toEmail, fullName, subject, textBody, htmlBody, verifyUrl, ct);
    }

    private async Task<bool> SendEmailAsync(
        string toEmail,
        string fullName,
        string subject,
        string textBody,
        string htmlBody,
        string actionUrl,
        CancellationToken ct)
    {

        if (!string.IsNullOrWhiteSpace(_options.EmailWebhookUrl))
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, _options.EmailWebhookUrl.Trim());
            var payload = new
            {
                secret = _options.EmailWebhookSecret ?? string.Empty,
                to = toEmail,
                subject,
                text = textBody,
                html = htmlBody,
            };
            req.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
            using var resp = await _http.SendAsync(req, ct);
            if (!resp.IsSuccessStatusCode)
            {
                var errBody = await resp.Content.ReadAsStringAsync(ct);
                _logger.LogWarning("Email webhook failed ({Status}): {Body}", (int)resp.StatusCode, errBody);
                return false;
            }
            var okBody = await resp.Content.ReadAsStringAsync(ct);
            if (okBody.Contains("\"ok\":false", StringComparison.OrdinalIgnoreCase))
            {
                _logger.LogWarning("Email webhook rejected payload: {Body}", okBody);
                return false;
            }
            return true;
        }

        if (!string.IsNullOrWhiteSpace(_options.BrevoApiKey))
        {
            var senderEmail = ExtractEmailAddress(_options.EmailFromAddress, _options.SmtpUsername);
            using var req = new HttpRequestMessage(HttpMethod.Post, "https://api.brevo.com/v3/smtp/email");
            req.Headers.TryAddWithoutValidation("api-key", _options.BrevoApiKey.Trim());
            var payload = new
            {
                sender = new { name = "PillPal", email = senderEmail },
                to = new[] { new { email = toEmail, name = string.IsNullOrWhiteSpace(fullName) ? toEmail : fullName.Trim() } },
                subject,
                htmlContent = htmlBody,
                textContent = textBody,
            };
            req.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
            using var resp = await _http.SendAsync(req, ct);
            if (resp.IsSuccessStatusCode) return true;
            var errBody = await resp.Content.ReadAsStringAsync(ct);
            _logger.LogWarning("Brevo password reset email failed ({Status}): {Body}", (int)resp.StatusCode, errBody);
            return false;
        }

        if (!string.IsNullOrWhiteSpace(_options.ResendApiKey))
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, "https://api.resend.com/emails");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.ResendApiKey.Trim());
            var payload = new
            {
                from = string.IsNullOrWhiteSpace(_options.EmailFromAddress) ? "PillPal <onboarding@resend.dev>" : _options.EmailFromAddress.Trim(),
                to = new[] { toEmail },
                subject,
                html = htmlBody,
                text = textBody,
            };
            req.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
            using var resp = await _http.SendAsync(req, ct);
            if (resp.IsSuccessStatusCode) return true;
            var errBody = await resp.Content.ReadAsStringAsync(ct);
            _logger.LogWarning("Resend password reset email failed ({Status}): {Body}", (int)resp.StatusCode, errBody);
            return false;
        }

        if (!string.IsNullOrWhiteSpace(_options.SmtpHost))
        {
            try
            {
                var fromAddr = ExtractEmailAddress(_options.EmailFromAddress, _options.SmtpUsername);
                using var message = new MailMessage(fromAddr, toEmail, subject, htmlBody) { IsBodyHtml = true };
                using var smtp = new SmtpClient(_options.SmtpHost.Trim(), _options.SmtpPort)
                {
                    EnableSsl = _options.SmtpUseSsl,
                    DeliveryMethod = SmtpDeliveryMethod.Network,
                    Timeout = 12000,
                };
                if (!string.IsNullOrWhiteSpace(_options.SmtpUsername))
                {
                    smtp.UseDefaultCredentials = false;
                    smtp.Credentials = new NetworkCredential(_options.SmtpUsername.Trim(), _options.SmtpPassword);
                }
                await smtp.SendMailAsync(message, ct);
                return true;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "SMTP password reset email failed for {Email}", toEmail);
                return false;
            }
        }

        _logger.LogInformation("No email provider configured. Action link for {Email}: {Url}", toEmail, actionUrl);
        return false;
    }

    private static string ExtractEmailAddress(string? configuredFrom, string? fallback)
    {
        if (!string.IsNullOrWhiteSpace(configuredFrom))
        {
            var start = configuredFrom.IndexOf('<');
            var end = configuredFrom.IndexOf('>');
            if (start >= 0 && end > start)
                return configuredFrom[(start + 1)..end].Trim();
            if (configuredFrom.Contains('@'))
                return configuredFrom.Trim();
        }
        return string.IsNullOrWhiteSpace(fallback) ? "noreply@pillpal.app" : fallback.Trim();
    }
}
