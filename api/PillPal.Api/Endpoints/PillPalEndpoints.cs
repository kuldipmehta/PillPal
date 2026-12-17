using System.Net;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PillPal.Api.Contracts;
using PillPal.Api.Data;
using PillPal.Api.Models;
using PillPal.Api.Options;
using PillPal.Api.Services;

namespace PillPal.Api.Endpoints;

/// <summary>
/// Unified Minimal API route registration for PillPal (Auth, Care Circle, Prescriptions, Doses, Refills, History & Safety).
/// </summary>
public static class PillPalEndpoints
{
    private static string GetUserId(ClaimsPrincipal user) =>
        user.FindFirstValue(ClaimTypes.NameIdentifier) ?? user.FindFirstValue("sub") ?? string.Empty;

    private static IResult Error(string detail, int statusCode) =>
        Results.Json(new { detail }, statusCode: statusCode);

    private static string CsvCell(string? value) =>
        $"\"{(value ?? string.Empty).Replace("\"", "\"\"")}\"";

    private static string HashResetToken(string rawToken) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(rawToken))).ToLowerInvariant();

    private static string ResolveSafeFrontendBaseUrl(string? requested, PillPalOptions opts)
    {
        var fallback = string.IsNullOrWhiteSpace(opts.FrontendBaseUrl)
            ? "https://web-production-5430aa28.up.railway.app"
            : opts.FrontendBaseUrl.Trim().TrimEnd('/');

        if (string.IsNullOrWhiteSpace(requested) || !Uri.TryCreate(requested.Trim(), UriKind.Absolute, out var uri))
            return fallback;

        if (uri.Scheme is not ("http" or "https"))
            return fallback;

        var origin = $"{uri.Scheme}://{uri.Authority}";
        if (uri.IsLoopback)
            return origin;

        if (Uri.TryCreate(fallback, UriKind.Absolute, out var fbUri) && string.Equals(uri.Authority, fbUri.Authority, StringComparison.OrdinalIgnoreCase))
            return origin;

        var allowed = (opts.AllowedOrigins ?? string.Empty)
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (allowed.Any(a => a != "*" && string.Equals(a.TrimEnd('/'), origin, StringComparison.OrdinalIgnoreCase)))
            return origin;

        return fallback;
    }

    private static UserDto ToUserDto(User u) =>
        new(
            u.Id,
            u.Email,
            u.FullName,
            u.AuthProvider,
            u.PreferredLanguage,
            u.Timezone,
            u.EmailVerified,
            u.PhoneNumber,
            u.DateOfBirth,
            u.Gender,
            u.BloodGroup,
            u.City,
            u.EmergencyContactName,
            u.EmergencyContactPhone,
            u.AvatarDataUrl,
            u.LastLoginAt,
            u.LastLoginProvider,
            u.LastLoginDevice,
            u.LastLoginIp,
            u.PreviousLoginAt,
            u.PreviousLoginProvider,
            u.PreviousLoginDevice,
            u.PreviousLoginIp);

    private static string? ResolveClientIp(HttpContext http)
    {
        var forwarded = http.Request.Headers["X-Forwarded-For"].FirstOrDefault();
        var raw = !string.IsNullOrWhiteSpace(forwarded)
            ? forwarded.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).FirstOrDefault()
            : http.Request.Headers["X-Real-IP"].FirstOrDefault() ?? http.Connection.RemoteIpAddress?.ToString();
        if (string.IsNullOrWhiteSpace(raw)) return null;
        if (raw == "::1") raw = "127.0.0.1";
        return CleanOptionalText(raw, 64);
    }

    private static string ResolveClientDevice(HttpContext http)
    {
        var ua = http.Request.Headers.UserAgent.FirstOrDefault() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(ua)) return "PillPal App";

        var os = ua.Contains("Android", StringComparison.OrdinalIgnoreCase) ? "Android"
            : ua.Contains("iPhone", StringComparison.OrdinalIgnoreCase) ? "iPhone"
            : ua.Contains("iPad", StringComparison.OrdinalIgnoreCase) ? "iPad"
            : ua.Contains("Windows", StringComparison.OrdinalIgnoreCase) ? "Windows"
            : ua.Contains("Mac OS X", StringComparison.OrdinalIgnoreCase) || ua.Contains("Macintosh", StringComparison.OrdinalIgnoreCase) ? "macOS"
            : ua.Contains("Linux", StringComparison.OrdinalIgnoreCase) ? "Linux"
            : string.Empty;

        if (ua.Contains("PillPal", StringComparison.OrdinalIgnoreCase) || ua.Contains("Capacitor", StringComparison.OrdinalIgnoreCase) || ua.Contains("wv)", StringComparison.OrdinalIgnoreCase))
            return string.IsNullOrEmpty(os) ? "Mobile App" : $"{os} App";

        var browser = ua.Contains("Edg/", StringComparison.OrdinalIgnoreCase) ? "Edge"
            : ua.Contains("OPR/", StringComparison.OrdinalIgnoreCase) || ua.Contains("Opera", StringComparison.OrdinalIgnoreCase) ? "Opera"
            : ua.Contains("Chrome/", StringComparison.OrdinalIgnoreCase) || ua.Contains("CriOS/", StringComparison.OrdinalIgnoreCase) ? "Chrome"
            : ua.Contains("Firefox/", StringComparison.OrdinalIgnoreCase) || ua.Contains("FxiOS/", StringComparison.OrdinalIgnoreCase) ? "Firefox"
            : ua.Contains("Safari/", StringComparison.OrdinalIgnoreCase) ? "Safari"
            : string.Empty;

        if (!string.IsNullOrEmpty(browser) && !string.IsNullOrEmpty(os))
            return $"{browser} · {os}";
        if (!string.IsNullOrEmpty(browser)) return browser;
        if (!string.IsNullOrEmpty(os)) return os;
        return CleanOptionalText(ua, 60) ?? "Web Browser";
    }

    private static void RecordUserLogin(
        User user,
        string provider,
        string auditAction,
        HttpContext http,
        PillPalDbContext db)
    {
        if (user.LastLoginAt is not null)
        {
            user.PreviousLoginAt = user.LastLoginAt;
            user.PreviousLoginProvider = user.LastLoginProvider;
            user.PreviousLoginDevice = user.LastLoginDevice;
            user.PreviousLoginIp = user.LastLoginIp;
        }

        var now = DateTimeOffset.UtcNow;
        var device = ResolveClientDevice(http);
        var ip = ResolveClientIp(http);

        user.LastLoginAt = now;
        user.LastLoginProvider = CleanOptionalText(provider, 32) ?? "email";
        user.LastLoginDevice = device;
        user.LastLoginIp = ip;

        CareAccessService.RecordAudit(
            db,
            null,
            user.Id,
            "user",
            user.Id,
            auditAction,
            new
            {
                provider = user.LastLoginProvider,
                device,
                ip_address = ip,
                email = user.Email,
                logged_in_at = now,
            });
    }

    private static string? CleanOptionalText(string? value, int maxLen = 120)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var trimmed = value.Trim();
        return trimmed.Length > maxLen ? trimmed[..maxLen] : trimmed;
    }

    private static async Task<bool> SendVerificationEmailAsync(
        User user,
        string? requestedAppBaseUrl,
        PillPalDbContext db,
        PillPalOptions opts,
        IPasswordResetEmailSender emailSender,
        CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        var existingUnused = await db.EmailVerificationTokens
            .Where(t => t.UserId == user.Id && t.UsedAt == null)
            .ToListAsync(ct);
        foreach (var old in existingUnused)
            old.UsedAt = now;

        var rawToken = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32))
            .Replace('+', '-').Replace('/', '_').TrimEnd('=');
        db.EmailVerificationTokens.Add(new EmailVerificationToken
        {
            UserId = user.Id,
            TokenHash = HashResetToken(rawToken),
            ExpiresAt = now.AddHours(24),
            CreatedAt = now,
        });
        CareAccessService.RecordAudit(db, null, user.Id, "user", user.Id, "request_email_verification", new { user.Email });
        await db.SaveChangesAsync(ct);

        var baseUrl = ResolveSafeFrontendBaseUrl(requestedAppBaseUrl, opts);
        var verifyUrl = $"{baseUrl}/?verify_token={Uri.EscapeDataString(rawToken)}";
        return await emailSender.SendVerificationLinkAsync(user.Email, user.FullName, verifyUrl, ct);
    }

    private static string NormalizeUiMode(string? mode, bool seniorMode)
    {
        var m = (mode ?? "").Trim().ToLowerInvariant();
        if (m is "child" or "elder" or "adult") return m;
        return seniorMode ? "elder" : "adult";
    }

    private static PersonDto ToPersonDto(Person p, string role, bool consented) => new(
        p.Id, p.OwnerUserId, p.DisplayName, p.DateOfBirth,
        p.Timezone, p.PreferredLanguage, p.VoiceRemindersEnabled, p.SeniorMode, role, consented,
        p.BreakfastTime, p.LunchTime, p.DinnerTime, p.BeforeFoodOffsetMinutes, p.AfterFoodOffsetMinutes,
        NormalizeUiMode(p.UiMode, p.SeniorMode),
        p.TextScale > 0 ? p.TextScale : 1.0);

    private static ConsentDto ToConsentDto(ConsentRecord c) =>
        new(c.Id, c.PatientId, c.GranteeUserId, c.Scope, c.Active, c.GrantedAt, c.RevokedAt);

    private static MedicationDto ToMedDto(Medication m) => new(
        m.Id,
        m.PersonId,
        m.PrescriptionId,
        m.DrugNameAsWritten,
        m.Strength,
        m.Form,
        m.Frequency,
        JsonSerializer.Deserialize<List<string>>(m.ScheduleTimesJson) ?? new() { "08:00" },
        m.FoodTiming,
        m.DurationDays,
        m.Quantity,
        m.QuantityRemaining,
        m.DoseUnitsPerIntake,
        JsonSerializer.Deserialize<Dictionary<string, string>>(m.SourceSnippetsJson) ?? new(),
        JsonSerializer.Deserialize<Dictionary<string, string>>(m.FieldOriginsJson) ?? new(),
        JsonSerializer.Deserialize<List<string>>(m.ValidationFlagsJson) ?? new(),
        m.Confidence,
        m.NeedsConfirmation,
        m.Status,
        m.Version,
        m.StartDate,
        m.EndDate,
        DoseSchedulerService.EstimateDaysUntilRefill(m),
        m.PillColor,
        m.PillShape);

    private static PrescriptionDto ToRxDto(Prescription rx, PrivateBlobStorageService blobs) => new(
        rx.Id,
        rx.PersonId,
        rx.SourceType,
        rx.OriginalFilename,
        rx.BlobId is not null ? blobs.GenerateSignedUrl(rx.BlobId) : null,
        rx.DoctorName,
        rx.PrescriptionDate,
        rx.RawOcrText,
        rx.ExtractionProvider,
        rx.Status,
        rx.ConfirmedAt,
        rx.CreatedAt,
        rx.Medications.Select(ToMedDto).ToList());

    private static DoseEventDto ToDoseDto(DoseEvent ev, Medication? med) => new(
        ev.Id, ev.PersonId, ev.MedicationId,
        med?.DrugNameAsWritten, med?.Strength, med?.FoodTiming,
        ev.PlannedAt, ev.SnoozedUntil, ev.Status, ev.ActedAt, ev.Note,
        med?.PillColor, med?.PillShape);

    private static VitalReadingDto ToVitalDto(VitalReading v) => new(
        v.Id, v.PersonId, v.Systolic, v.Diastolic, v.BloodSugarMgDl,
        v.SugarContext, v.WeightKg, v.Note, v.RecordedAt);

    private static AppointmentDto ToAppointmentDto(AppointmentOrTest a) => new(
        a.Id, a.PersonId, a.PrescriptionId, a.Kind, a.Title,
        a.ScheduledAt, a.Location, a.Notes, a.SourceSnippet, a.Status);

    private static NotificationDto ToNotificationDto(NotificationEvent n) => new(
        n.Id, n.PersonId, n.Channel, n.Category, n.Message, n.Read, n.CreatedAt, n.AcknowledgedAt, n.AcknowledgedByName);

    public static void MapPillPalEndpoints(this WebApplication app)
    {
        var api = app.MapGroup("/api/v1");

        // =================================================================
        // 1. Identity & Authentication (Email + Google / OAuth 2.0 PKCE)
        // =================================================================
        api.MapPost("/auth/register", async (
            RegisterRequest req,
            HttpContext http,
            PillPalDbContext db,
            AuthTokenService tokens,
            IOptions<PillPalOptions> opts,
            IPasswordResetEmailSender emailSender,
            CancellationToken ct) =>
        {
            var email = (req.Email ?? string.Empty).Trim().ToLowerInvariant();
            if (string.IsNullOrWhiteSpace(email) || !email.Contains('@') || string.IsNullOrWhiteSpace(req.Password) || req.Password.Length < 6)
                return Results.BadRequest(new { detail = "Valid email and password (min 6 chars) are required." });

            var requireVerify = emailSender.IsConfigured;
            var existing = await db.Users.FirstOrDefaultAsync(u => u.Email == email, ct);
            if (existing is not null)
            {
                if (!existing.EmailVerified && requireVerify)
                {
                    await SendVerificationEmailAsync(existing, req.AppBaseUrl, db, opts.Value, emailSender, ct);
                    return Results.Ok(new RegisterResponse(
                        null,
                        "bearer",
                        ToUserDto(existing),
                        true,
                        $"This email is already registered but not verified yet. A fresh verification link was sent to {email}."));
                }
                return Results.Conflict(new { detail = "An account with this email already exists." });
            }

            var user = new User
            {
                Email = email,
                FullName = (req.FullName ?? string.Empty).Trim(),
                HashedPassword = AuthTokenService.HashPassword(req.Password),
                AuthProvider = "email",
                EmailVerified = !requireVerify,
                PreferredLanguage = req.PreferredLanguage,
                Timezone = req.Timezone
            };
            db.Users.Add(user);
            if (!requireVerify)
            {
                RecordUserLogin(user, "email", "register_email", http, db);
            }
            else
            {
                CareAccessService.RecordAudit(db, null, user.Id, "user", user.Id, "register_email", new { email, requireVerify });
            }
            await db.SaveChangesAsync(ct);

            if (requireVerify)
            {
                var sent = await SendVerificationEmailAsync(user, req.AppBaseUrl, db, opts.Value, emailSender, ct);
                if (!sent)
                    return Error("Account created, but we could not send the verification email. Please check email settings or try Resend Verification.", 502);

                return Results.Created("/api/v1/auth/me", new RegisterResponse(
                    null,
                    "bearer",
                    ToUserDto(user),
                    true,
                    $"Account created! Please click the verification link sent to {email} (check spam if needed) before signing in."));
            }

            return Results.Created("/api/v1/auth/me", new RegisterResponse(tokens.CreateAccessToken(user.Id), "bearer", ToUserDto(user), false, null));
        });

        api.MapPost("/auth/login", async (LoginRequest req, HttpContext http, PillPalDbContext db, AuthTokenService tokens, CancellationToken ct) =>
        {
            var email = (req.Email ?? string.Empty).Trim().ToLowerInvariant();
            var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email, ct);
            if (user is null || !AuthTokenService.VerifyPassword(req.Password, user.HashedPassword))
                return Error("Invalid email or password.", 401);

            if (!user.EmailVerified)
                return Error("Please verify your email address first. Check your inbox (and spam folder) or resend the verification link.", 403);

            RecordUserLogin(user, "email", "login_email", http, db);
            await db.SaveChangesAsync(ct);
            return Results.Ok(new TokenResponse(tokens.CreateAccessToken(user.Id), "bearer", ToUserDto(user)));
        });

        api.MapPost("/auth/verify-email", async (VerifyEmailRequest req, HttpContext http, PillPalDbContext db, AuthTokenService tokens, CancellationToken ct) =>
        {
            var rawToken = (req.Token ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(rawToken))
                return Error("Verification link token is missing or invalid.", 400);

            var tokenHash = HashResetToken(rawToken);
            var now = DateTimeOffset.UtcNow;
            var record = await db.EmailVerificationTokens
                .Include(t => t.User)
                .FirstOrDefaultAsync(t => t.TokenHash == tokenHash, ct);
            if (record?.User is null || record.UsedAt is not null || record.ExpiresAt <= now)
                return Error("This email verification link has expired or already been used. Please request a new one.", 400);

            record.User.EmailVerified = true;
            record.UsedAt = now;
            RecordUserLogin(record.User, "email", "verify_email", http, db);
            await db.SaveChangesAsync(ct);

            return Results.Ok(new TokenResponse(tokens.CreateAccessToken(record.User.Id), "bearer", ToUserDto(record.User)));
        });

        api.MapPost("/auth/resend-verification", async (
            ResendVerificationRequest req,
            PillPalDbContext db,
            IOptions<PillPalOptions> opts,
            IPasswordResetEmailSender emailSender,
            CancellationToken ct) =>
        {
            var email = (req.Email ?? string.Empty).Trim().ToLowerInvariant();
            if (string.IsNullOrWhiteSpace(email) || !email.Contains('@'))
                return Error("Please enter a valid email address.", 400);

            if (!emailSender.IsConfigured)
                return Error("Email sending is not configured on the server.", 503);

            var genericMsg = $"If an unverified account exists for {email}, a verification link has been sent. Please check your inbox (and spam folder).";
            var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email, ct);
            if (user is null || user.EmailVerified)
                return Results.Ok(new { message = genericMsg });

            var sent = await SendVerificationEmailAsync(user, req.AppBaseUrl, db, opts.Value, emailSender, ct);
            if (!sent)
                return Error("Could not deliver the verification email. Please try again shortly.", 502);

            return Results.Ok(new { message = genericMsg });
        });

        api.MapGet("/auth/sso/config", (IOptions<PillPalOptions> opts) =>
        {
            var o = opts.Value;
            return Results.Ok(new
            {
                google_client_id = o.GoogleClientId,
                microsoft_client_id = o.MicrosoftClientId,
                apple_client_id = o.AppleClientId,
                dev_simulation_enabled = o.AllowDevSsoSimulation,
            });
        });

        api.MapGet("/auth/sso/mobile-bounce", (HttpRequest request) =>
        {
            var qs = request.QueryString.Value ?? string.Empty;
            var deepLink = $"com.pillpal.familyapp://oauth/callback{qs}";
            var escaped = WebUtility.HtmlEncode(deepLink);
            var html = $"<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Returning to PillPal...</title></head><body style='font-family:sans-serif;text-align:center;padding:40px;'><h2>Returning to PillPal...</h2><p><a href='{escaped}'>Tap here if the app does not open automatically</a></p><script>window.location.replace({JsonSerializer.Serialize(deepLink)});</script></body></html>";
            return Results.Content(html, "text/html; charset=utf-8");
        });

        api.MapPost("/auth/sso/{provider}", async (
            string provider,
            SsoLoginRequest req,
            HttpContext http,
            PillPalDbContext db,
            ExternalSsoService sso,
            AuthTokenService tokens,
            CancellationToken ct) =>
        {
            var (identity, error) = await sso.VerifyAsync(
                provider, req.IdToken, req.Email, req.FullName, ct,
                req.Code, req.CodeVerifier, req.RedirectUri, req.ClientId);
            if (identity is null)
                return Results.BadRequest(new { detail = error ?? "SSO verification failed." });

            var ext = await db.ExternalLogins
                .Include(e => e.User)
                .FirstOrDefaultAsync(e => e.Provider == identity.Provider && e.ProviderSubject == identity.Subject, ct);

            User user;
            var action = "login_sso";
            if (ext?.User is not null)
            {
                user = ext.User;
            }
            else
            {
                user = await db.Users.FirstOrDefaultAsync(u => u.Email == identity.Email, ct)
                    ?? new User
                    {
                        Email = identity.Email,
                        FullName = identity.FullName,
                        AuthProvider = identity.Provider,
                        PreferredLanguage = req.PreferredLanguage,
                        Timezone = req.Timezone
                    };

                if (db.Entry(user).State == EntityState.Detached)
                {
                    db.Users.Add(user);
                    action = "register_sso";
                }

                db.ExternalLogins.Add(new ExternalLogin
                {
                    UserId = user.Id,
                    Provider = identity.Provider,
                    ProviderSubject = identity.Subject
                });
            }

            RecordUserLogin(user, identity.Provider, action, http, db);
            await db.SaveChangesAsync(ct);

            return Results.Ok(new TokenResponse(tokens.CreateAccessToken(user.Id), "bearer", ToUserDto(user)));
        });

        api.MapPost("/auth/forgot-password", async (
            ForgotPasswordRequest req,
            PillPalDbContext db,
            IOptions<PillPalOptions> opts,
            IPasswordResetEmailSender emailSender,
            CancellationToken ct) =>
        {
            var email = (req.Email ?? string.Empty).Trim().ToLowerInvariant();
            if (string.IsNullOrWhiteSpace(email) || !email.Contains('@'))
                return Error("Please enter a valid email address.", 400);

            if (!emailSender.IsConfigured)
                return Error("Email sending is not configured on the server yet. Add PillPal__EmailWebhookUrl (free Google Apps Script), PillPal__BrevoApiKey, or Gmail SMTP credentials in Railway Variables.", 503);

            var genericMsg = $"If an account exists for {email}, a password reset link has been sent. Please check your inbox (and spam folder).";
            var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email, ct);
            if (user is null)
                return Results.Ok(new { message = genericMsg });

            var existingUnused = await db.PasswordResetTokens
                .Where(t => t.UserId == user.Id && t.UsedAt == null)
                .ToListAsync(ct);
            var now = DateTimeOffset.UtcNow;
            foreach (var old in existingUnused)
                old.UsedAt = now;

            var rawToken = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32))
                .Replace('+', '-').Replace('/', '_').TrimEnd('=');
            var tokenHash = HashResetToken(rawToken);
            db.PasswordResetTokens.Add(new PasswordResetToken
            {
                UserId = user.Id,
                TokenHash = tokenHash,
                ExpiresAt = now.AddMinutes(30),
                CreatedAt = now,
            });
            CareAccessService.RecordAudit(db, null, user.Id, "user", user.Id, "request_password_reset", new { email });
            await db.SaveChangesAsync(ct);

            var baseUrl = ResolveSafeFrontendBaseUrl(req.AppBaseUrl, opts.Value);
            var resetUrl = $"{baseUrl}/?reset_token={Uri.EscapeDataString(rawToken)}";
            var sent = await emailSender.SendResetLinkAsync(user.Email, user.FullName, resetUrl, ct);
            if (!sent)
                return Error("Could not deliver the reset email. Please check the configured Brevo/Resend/SMTP credentials or Railway API logs.", 502);

            return Results.Ok(new { message = genericMsg });
        });

        api.MapPost("/auth/reset-password", async (ResetPasswordRequest req, PillPalDbContext db, CancellationToken ct) =>
        {
            var rawToken = (req.Token ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(rawToken))
                return Error("Reset link token is missing or invalid.", 400);
            if (string.IsNullOrEmpty(req.NewPassword) || req.NewPassword.Length < 8)
                return Error("New password must be at least 8 characters.", 400);
            if (!string.Equals(req.NewPassword, req.ConfirmPassword, StringComparison.Ordinal))
                return Error("New password and confirm password do not match.", 400);

            var tokenHash = HashResetToken(rawToken);
            var now = DateTimeOffset.UtcNow;
            var record = await db.PasswordResetTokens
                .Include(t => t.User)
                .FirstOrDefaultAsync(t => t.TokenHash == tokenHash, ct);
            if (record?.User is null || record.UsedAt is not null || record.ExpiresAt <= now)
                return Error("This password reset link has expired or already been used. Please request a new one.", 400);

            record.User.HashedPassword = AuthTokenService.HashPassword(req.NewPassword);
            record.UsedAt = now;
            CareAccessService.RecordAudit(db, null, record.User.Id, "user", record.User.Id, "reset_password");
            await db.SaveChangesAsync(ct);

            return Results.Ok(new { message = "Password updated successfully. You can now sign in with your new password." });
        });

        api.MapGet("/auth/me", async (ClaimsPrincipal principal, PillPalDbContext db, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var user = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == uid, ct);
            return user is null ? Results.Unauthorized() : Results.Ok(ToUserDto(user));
        }).RequireAuthorization();

        api.MapPatch("/auth/me", async (ClaimsPrincipal principal, UserProfileUpdateRequest req, PillPalDbContext db, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var user = await db.Users.FirstOrDefaultAsync(u => u.Id == uid, ct);
            if (user is null) return Results.Unauthorized();

            if (req.FullName is not null)
            {
                var cleanName = req.FullName.Trim();
                if (string.IsNullOrWhiteSpace(cleanName))
                    return Error("Full name cannot be empty.", 400);
                user.FullName = cleanName.Length > 120 ? cleanName[..120] : cleanName;
            }
            if (req.PhoneNumber is not null) user.PhoneNumber = CleanOptionalText(req.PhoneNumber, 32);
            if (req.DateOfBirth.HasValue) user.DateOfBirth = req.DateOfBirth;
            if (req.Gender is not null) user.Gender = CleanOptionalText(req.Gender, 32);
            if (req.BloodGroup is not null) user.BloodGroup = CleanOptionalText(req.BloodGroup, 12);
            if (req.City is not null) user.City = CleanOptionalText(req.City, 80);
            if (req.EmergencyContactName is not null) user.EmergencyContactName = CleanOptionalText(req.EmergencyContactName, 100);
            if (req.EmergencyContactPhone is not null) user.EmergencyContactPhone = CleanOptionalText(req.EmergencyContactPhone, 32);
            if (!string.IsNullOrWhiteSpace(req.PreferredLanguage))
                user.PreferredLanguage = req.PreferredLanguage.Trim().ToLowerInvariant();

            if (req.AvatarUrl is not null)
            {
                var avatar = req.AvatarUrl.Trim();
                if (avatar.Length == 0)
                {
                    user.AvatarDataUrl = null;
                }
                else
                {
                    var isValidImageDataUrl =
                        (avatar.StartsWith("data:image/jpeg;base64,", StringComparison.OrdinalIgnoreCase)
                         || avatar.StartsWith("data:image/jpg;base64,", StringComparison.OrdinalIgnoreCase)
                         || avatar.StartsWith("data:image/png;base64,", StringComparison.OrdinalIgnoreCase)
                         || avatar.StartsWith("data:image/webp;base64,", StringComparison.OrdinalIgnoreCase))
                        && avatar.Length <= 450_000;
                    if (!isValidImageDataUrl)
                        return Error("Profile picture must be a compressed PNG, JPEG, or WebP image under 350 KB.", 400);
                    user.AvatarDataUrl = avatar;
                }
            }

            CareAccessService.RecordAudit(db, null, user.Id, "user", user.Id, "update_user_profile");
            await db.SaveChangesAsync(ct);
            return Results.Ok(ToUserDto(user));
        }).RequireAuthorization();

        api.MapGet("/auth/logins", async (ClaimsPrincipal principal, PillPalDbContext db, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var loginActions = new[] { "login_email", "login_sso", "register_sso", "verify_email", "register_email" };
            var rows = (await db.AuditLogs
                .AsNoTracking()
                .Where(a => a.ActorUserId == uid && loginActions.Contains(a.Action))
                .ToListAsync(ct))
                .OrderByDescending(a => a.CreatedAt)
                .Take(20)
                .Select(a =>
                {
                    var prov = "email";
                    string? dev = null;
                    string? ip = null;
                    try
                    {
                        using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(a.ChangesJson) ? "{}" : a.ChangesJson);
                        var root = doc.RootElement;
                        if (root.TryGetProperty("provider", out var p) && p.ValueKind == JsonValueKind.String)
                            prov = p.GetString() ?? "email";
                        if (root.TryGetProperty("device", out var d) && d.ValueKind == JsonValueKind.String)
                            dev = d.GetString();
                        if (root.TryGetProperty("ip_address", out var ipEl) && ipEl.ValueKind == JsonValueKind.String)
                            ip = ipEl.GetString();
                    }
                    catch
                    {
                        /* ignore malformed legacy JSON */
                    }
                    return new LoginHistoryItemDto(a.Id, a.Action, prov, dev, ip, a.CreatedAt);
                })
                .ToList();
            return Results.Ok(rows);
        }).RequireAuthorization();

        api.MapDelete("/auth/account", async (ClaimsPrincipal principal, PillPalDbContext db, PrivateBlobStorageService blobs, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var ownedPersons = await db.Persons.Where(p => p.OwnerUserId == uid).Include(p => p.Prescriptions).ToListAsync(ct);
            foreach (var rx in ownedPersons.SelectMany(p => p.Prescriptions))
            {
                if (!string.IsNullOrEmpty(rx.BlobId)) blobs.Delete(rx.BlobId);
            }
            db.Persons.RemoveRange(ownedPersons);
            var user = await db.Users.FirstOrDefaultAsync(u => u.Id == uid, ct);
            if (user is not null) db.Users.Remove(user);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization();

        // =================================================================
        // 2. Patient Profiles, Care Circle & Explicit Consent
        // =================================================================
        api.MapPost("/persons", async (PersonCreateRequest req, ClaimsPrincipal principal, PillPalDbContext db, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var person = new Person
            {
                OwnerUserId = uid,
                DisplayName = req.DisplayName.Trim(),
                DateOfBirth = req.DateOfBirth,
                Timezone = req.Timezone,
                PreferredLanguage = req.PreferredLanguage,
                VoiceRemindersEnabled = req.VoiceRemindersEnabled,
                SeniorMode = req.SeniorMode || string.Equals(req.UiMode, "elder", StringComparison.OrdinalIgnoreCase),
                UiMode = NormalizeUiMode(req.UiMode, req.SeniorMode),
                TextScale = req.TextScale.HasValue ? Math.Clamp(req.TextScale.Value, 0.9, 1.45) : (req.SeniorMode ? 1.15 : 1.0),
                BreakfastTime = DoseSchedulerService.NormalizeMealTime(req.BreakfastTime, "08:00"),
                LunchTime = DoseSchedulerService.NormalizeMealTime(req.LunchTime, "13:00"),
                DinnerTime = DoseSchedulerService.NormalizeMealTime(req.DinnerTime, "20:00"),
                BeforeFoodOffsetMinutes = Math.Clamp(req.BeforeFoodOffsetMinutes, 0, 180),
                AfterFoodOffsetMinutes = Math.Clamp(req.AfterFoodOffsetMinutes, 0, 180)
            };
            db.Persons.Add(person);

            var circle = new CareCircle { PatientId = person.Id, Name = $"{person.DisplayName}'s Care Circle" };
            db.CareCircles.Add(circle);
            db.CareCircleMembers.Add(new CareCircleMember
            {
                CareCircleId = circle.Id,
                UserId = uid,
                Role = "patient",
                RelationshipLabel = "self"
            });

            CareAccessService.RecordAudit(db, person.Id, uid, "person", person.Id, "create_person", new { person.DisplayName });
            await db.SaveChangesAsync(ct);

            return Results.Created($"/api/v1/persons/{person.Id}", ToPersonDto(person, "patient", true));
        }).RequireAuthorization();

        api.MapGet("/persons", async (ClaimsPrincipal principal, PillPalDbContext db, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var owned = await db.Persons.AsNoTracking().Where(p => p.OwnerUserId == uid).ToListAsync(ct);
            var list = owned.Select(p => ToPersonDto(p, "patient", true)).ToList();
            var seen = owned.Select(p => p.Id).ToHashSet();

            // Batch-load shared care circle profiles to avoid per-member N+1 queries
            var memberships = await db.CareCircleMembers.AsNoTracking().Where(m => m.UserId == uid).ToListAsync(ct);
            if (memberships.Count > 0)
            {
                var circleIds = memberships.Select(m => m.CareCircleId).Distinct().ToList();
                var circles = await db.CareCircles.AsNoTracking()
                    .Where(c => circleIds.Contains(c.Id))
                    .ToDictionaryAsync(c => c.Id, ct);
                var patientIds = circles.Values.Select(c => c.PatientId).Where(id => !seen.Contains(id)).Distinct().ToList();

                if (patientIds.Count > 0)
                {
                    var sharedPersons = await db.Persons.AsNoTracking()
                        .Where(p => patientIds.Contains(p.Id))
                        .ToDictionaryAsync(p => p.Id, ct);
                    var consentedPatientIds = (await db.ConsentRecords.AsNoTracking()
                        .Where(c => patientIds.Contains(c.PatientId) && c.GranteeUserId == uid && c.Active)
                        .Select(c => c.PatientId)
                        .ToListAsync(ct)).ToHashSet();

                    foreach (var m in memberships)
                    {
                        if (!circles.TryGetValue(m.CareCircleId, out var circle)) continue;
                        if (seen.Contains(circle.PatientId) || !sharedPersons.TryGetValue(circle.PatientId, out var p)) continue;
                        if (m.Role != "patient" && !consentedPatientIds.Contains(p.Id)) continue;
                        seen.Add(p.Id);
                        list.Add(ToPersonDto(p, m.Role, true));
                    }
                }
            }

            return Results.Ok(list);
        }).RequireAuthorization();

        api.MapPatch("/persons/{personId}", async (string personId, PersonUpdateRequest req, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, DoseSchedulerService scheduler, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var (person, role, code, err) = await access.ResolveAccessAsync(db, personId, uid, requireWrite: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var mealChanged = false;
            if (req.DisplayName is not null) person.DisplayName = req.DisplayName.Trim();
            if (req.Timezone is not null) { person.Timezone = req.Timezone; mealChanged = true; }
            if (req.PreferredLanguage is not null) person.PreferredLanguage = req.PreferredLanguage;
            if (req.VoiceRemindersEnabled.HasValue) person.VoiceRemindersEnabled = req.VoiceRemindersEnabled.Value;
            if (req.UiMode is not null)
            {
                person.UiMode = NormalizeUiMode(req.UiMode, person.SeniorMode);
                person.SeniorMode = person.UiMode == "elder";
            }
            if (req.SeniorMode.HasValue)
            {
                person.SeniorMode = req.SeniorMode.Value;
                if (req.UiMode is null)
                {
                    person.UiMode = req.SeniorMode.Value ? "elder" : (person.UiMode == "elder" ? "adult" : person.UiMode);
                }
            }
            if (req.TextScale.HasValue)
            {
                person.TextScale = Math.Clamp(req.TextScale.Value, 0.9, 1.45);
            }
            if (req.BreakfastTime is not null) { person.BreakfastTime = DoseSchedulerService.NormalizeMealTime(req.BreakfastTime, person.BreakfastTime); mealChanged = true; }
            if (req.LunchTime is not null) { person.LunchTime = DoseSchedulerService.NormalizeMealTime(req.LunchTime, person.LunchTime); mealChanged = true; }
            if (req.DinnerTime is not null) { person.DinnerTime = DoseSchedulerService.NormalizeMealTime(req.DinnerTime, person.DinnerTime); mealChanged = true; }
            if (req.BeforeFoodOffsetMinutes.HasValue) { person.BeforeFoodOffsetMinutes = Math.Clamp(req.BeforeFoodOffsetMinutes.Value, 0, 180); mealChanged = true; }
            if (req.AfterFoodOffsetMinutes.HasValue) { person.AfterFoodOffsetMinutes = Math.Clamp(req.AfterFoodOffsetMinutes.Value, 0, 180); mealChanged = true; }

            CareAccessService.RecordAudit(db, person.Id, uid, "person", person.Id, "update_person", req);
            await db.SaveChangesAsync(ct);

            if (mealChanged)
            {
                await scheduler.ReschedulePendingDosesForPersonAsync(db, person, ct);
                await db.SaveChangesAsync(ct);
            }

            return Results.Ok(ToPersonDto(person, role, true));
        }).RequireAuthorization();

        api.MapGet("/persons/{personId}/members", async (string personId, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, CancellationToken ct) =>
        {
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, GetUserId(principal), ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var circle = await db.CareCircles.AsNoTracking().FirstOrDefaultAsync(c => c.PatientId == personId, ct);
            if (circle is null) return Results.Ok(Array.Empty<CareCircleMemberDto>());

            var members = await db.CareCircleMembers.AsNoTracking().Where(m => m.CareCircleId == circle.Id).ToListAsync(ct);
            var userIds = members.Select(m => m.UserId).Distinct().ToList();
            var usersById = await db.Users.AsNoTracking().Where(u => userIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, ct);
            var consentedUserIds = (await db.ConsentRecords.AsNoTracking()
                .Where(c => c.PatientId == personId && userIds.Contains(c.GranteeUserId) && c.Active)
                .Select(c => c.GranteeUserId)
                .ToListAsync(ct)).ToHashSet();

            var outList = members
                .Where(m => usersById.ContainsKey(m.UserId))
                .Select(m =>
                {
                    var u = usersById[m.UserId];
                    var consented = m.Role == "patient" || consentedUserIds.Contains(u.Id);
                    return new CareCircleMemberDto(m.Id, u.Id, u.Email, u.FullName, m.Role, m.RelationshipLabel, consented);
                })
                .ToList();

            return Results.Ok(outList);
        }).RequireAuthorization();

        api.MapPost("/persons/{personId}/members", async (string personId, InviteMemberRequest req, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, uid, requirePatientOwner: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var target = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Email == req.Email.Trim().ToLowerInvariant(), ct);
            if (target is null) return Results.NotFound(new { detail = "No registered PillPal user found with that email." });

            var circle = await db.CareCircles.AsNoTracking().FirstOrDefaultAsync(c => c.PatientId == personId, ct);
            if (circle is null) return Results.NotFound();

            if (await db.CareCircleMembers.AnyAsync(m => m.CareCircleId == circle.Id && m.UserId == target.Id, ct))
                return Results.Conflict(new { detail = "User is already in this care circle." });

            var member = new CareCircleMember
            {
                CareCircleId = circle.Id,
                UserId = target.Id,
                Role = req.Role == "viewer" ? "viewer" : "caregiver",
                RelationshipLabel = req.RelationshipLabel
            };
            db.CareCircleMembers.Add(member);
            CareAccessService.RecordAudit(db, personId, uid, "care_circle_member", target.Id, "invite_member", new { member.Role });
            await db.SaveChangesAsync(ct);

            return Results.Created($"/api/v1/persons/{personId}/members",
                new CareCircleMemberDto(member.Id, target.Id, target.Email, target.FullName, member.Role, member.RelationshipLabel, false));
        }).RequireAuthorization();

        api.MapPost("/persons/{personId}/consents", async (string personId, ConsentGrantRequest req, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, uid, requirePatientOwner: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var existing = await db.ConsentRecords.AsNoTracking().FirstOrDefaultAsync(
                c => c.PatientId == personId && c.GranteeUserId == req.GranteeUserId && c.Active, ct);
            if (existing is not null) return Results.Ok(ToConsentDto(existing));

            var consent = new ConsentRecord
            {
                PatientId = personId,
                GrantedByUserId = uid,
                GranteeUserId = req.GranteeUserId,
                Scope = req.Scope,
                Active = true
            };
            db.ConsentRecords.Add(consent);
            CareAccessService.RecordAudit(db, personId, uid, "consent", consent.Id, "grant_consent", new { req.GranteeUserId, req.Scope });
            await db.SaveChangesAsync(ct);

            return Results.Created($"/api/v1/persons/{personId}/consents", ToConsentDto(consent));
        }).RequireAuthorization();

        api.MapPost("/persons/{personId}/consents/{granteeUserId}/revoke", async (string personId, string granteeUserId, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, uid, requirePatientOwner: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var consent = await db.ConsentRecords.FirstOrDefaultAsync(
                c => c.PatientId == personId && c.GranteeUserId == granteeUserId && c.Active, ct);
            if (consent is null) return Results.NotFound(new { detail = "Active consent not found." });

            consent.Active = false;
            consent.RevokedAt = DateTimeOffset.UtcNow;
            CareAccessService.RecordAudit(db, personId, uid, "consent", consent.Id, "revoke_consent", new { granteeUserId });
            await db.SaveChangesAsync(ct);

            return Results.Ok(ToConsentDto(consent));
        }).RequireAuthorization();

        api.MapGet("/persons/{personId}/audit-logs", async (string personId, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, CancellationToken ct) =>
        {
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, GetUserId(principal), ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var logs = (await db.AuditLogs.AsNoTracking().Where(a => a.PersonId == personId).ToListAsync(ct))
                .OrderByDescending(a => a.CreatedAt)
                .Take(100)
                .Select(a => new AuditLogDto(a.Id, a.PersonId, a.ActorUserId, a.EntityType, a.EntityId, a.Action,
                    JsonSerializer.Deserialize<Dictionary<string, object>>(a.ChangesJson) ?? new(), a.CreatedAt))
                .ToList();
            return Results.Ok(logs);
        }).RequireAuthorization();

        // =================================================================
        // 3. Prescriptions, AI Extraction, Grounding & Signed Blobs
        // =================================================================
        api.MapPost("/persons/{personId}/prescriptions/upload", async (
            string personId,
            HttpRequest request,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            PrivateBlobStorageService blobs,
            ExtractionClient extractor,
            CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, uid, requireWrite: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var form = await request.ReadFormAsync(ct);
            var file = form.Files.GetFile("file");
            var ocrTextOverride = form["ocr_text_override"].FirstOrDefault();
            var sourceType = form["source_type"].FirstOrDefault() ?? "photo";

            byte[]? bytes = null;
            string? filename = null;
            string? contentType = null;
            string? blobId = null;

            if (file is not null)
            {
                if (file.Length > 10 * 1024 * 1024)
                    return Error("Prescription file exceeds 10 MB limit", 413);
                using var ms = new MemoryStream();
                await file.CopyToAsync(ms, ct);
                bytes = ms.ToArray();
                filename = file.FileName;
                contentType = file.ContentType;
                blobId = await blobs.SaveAsync(bytes, Path.GetExtension(filename), ct);
                if (string.Equals(contentType, "application/pdf", StringComparison.OrdinalIgnoreCase))
                    sourceType = "pdf";
            }

            var extracted = await extractor.ExtractAsync(bytes, filename, contentType, ocrTextOverride, ct);

            var rx = new Prescription
            {
                PersonId = person.Id,
                UploadedByUserId = uid,
                BlobId = blobId,
                OriginalFilename = filename,
                ContentType = contentType,
                SourceType = sourceType,
                DoctorName = extracted.DoctorName,
                PrescriptionDate = extracted.PrescriptionDate,
                RawOcrText = extracted.RawText,
                ExtractionProvider = extracted.Provider,
                Status = "draft"
            };
            db.Prescriptions.Add(rx);

            foreach (var item in extracted.Medications)
            {
                var origins = new Dictionary<string, string>
                {
                    ["drug_name_as_written"] = "ai_extracted",
                    ["strength"] = "ai_extracted",
                    ["frequency"] = "ai_extracted",
                    ["food_timing"] = "ai_extracted"
                };
                var (flags, needsConf) = MedicationRuleValidator.ValidateAndGround(
                    item.DrugNameAsWritten, item.Strength, item.Frequency, item.ScheduleTimes,
                    item.DurationDays, item.Quantity, item.SourceSnippets, origins, item.Confidence, extracted.RawText);

                rx.Medications.Add(new Medication
                {
                    PersonId = person.Id,
                    PrescriptionId = rx.Id,
                    DrugNameAsWritten = item.DrugNameAsWritten,
                    Strength = item.Strength,
                    Form = item.Form,
                    Frequency = item.Frequency,
                    ScheduleTimesJson = JsonSerializer.Serialize(item.ScheduleTimes),
                    FoodTiming = item.FoodTiming,
                    DurationDays = item.DurationDays,
                    Quantity = item.Quantity,
                    QuantityRemaining = item.Quantity,
                    DoseUnitsPerIntake = item.DoseUnitsPerIntake,
                    SourceSnippetsJson = JsonSerializer.Serialize(item.SourceSnippets),
                    FieldOriginsJson = JsonSerializer.Serialize(origins),
                    ValidationFlagsJson = JsonSerializer.Serialize(flags),
                    Confidence = item.Confidence,
                    NeedsConfirmation = needsConf,
                    Status = "draft"
                });
            }

            foreach (var appt in extracted.AppointmentsOrTests)
            {
                var date = appt.ScheduledDate ?? DateOnly.FromDateTime(DateTime.UtcNow.AddDays(appt.DaysFromNow ?? 14));
                db.AppointmentsAndTests.Add(new AppointmentOrTest
                {
                    PersonId = person.Id,
                    PrescriptionId = rx.Id,
                    Kind = appt.Kind,
                    Title = appt.Title,
                    ScheduledAt = new DateTimeOffset(date.ToDateTime(new TimeOnly(9, 0)), TimeSpan.Zero),
                    Notes = appt.Notes,
                    SourceSnippet = appt.SourceSnippet,
                    Status = "upcoming"
                });
            }

            CareAccessService.RecordAudit(db, person.Id, uid, "prescription", rx.Id, "upload_and_extract_draft",
                new { provider = extracted.Provider, med_count = rx.Medications.Count });
            await db.SaveChangesAsync(ct);

            return Results.Created($"/api/v1/prescriptions/{rx.Id}", ToRxDto(rx, blobs));
        }).RequireAuthorization().DisableAntiforgery();

        api.MapPost("/persons/{personId}/prescriptions/manual", async (
            string personId,
            ManualPrescriptionCreateRequest req,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            PrivateBlobStorageService blobs,
            DoseSchedulerService scheduler,
            CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, uid, requireWrite: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var rx = new Prescription
            {
                PersonId = person.Id,
                UploadedByUserId = uid,
                SourceType = "manual",
                DoctorName = req.DoctorName,
                PrescriptionDate = req.PrescriptionDate,
                ExtractionProvider = string.IsNullOrWhiteSpace(req.ExtractionProvider) ? "manual" : req.ExtractionProvider.Trim(),
                Status = req.ActivateImmediately ? "confirmed" : "draft",
                ConfirmedByUserId = req.ActivateImmediately ? uid : null,
                ConfirmedAt = req.ActivateImmediately ? DateTimeOffset.UtcNow : null
            };
            db.Prescriptions.Add(rx);

            foreach (var mIn in req.Medications)
            {
                var normFreq = MedicationRuleValidator.NormalizeFrequency(mIn.Frequency);
                var times = mIn.ScheduleTimes ?? MedicationRuleValidator.DefaultTimesForFrequency(normFreq);
                var origins = new Dictionary<string, string>
                {
                    ["drug_name_as_written"] = "user_edit",
                    ["strength"] = "user_edit",
                    ["frequency"] = "user_edit",
                    ["food_timing"] = "user_edit"
                };
                var (flags, _) = MedicationRuleValidator.ValidateAndGround(
                    mIn.DrugNameAsWritten, mIn.Strength, normFreq, times, mIn.DurationDays, mIn.Quantity,
                    new(), origins, 1.0, null);

                var med = new Medication
                {
                    PersonId = person.Id,
                    PrescriptionId = rx.Id,
                    DrugNameAsWritten = mIn.DrugNameAsWritten,
                    Strength = mIn.Strength,
                    Form = mIn.Form,
                    Frequency = normFreq,
                    ScheduleTimesJson = JsonSerializer.Serialize(times),
                    FoodTiming = mIn.FoodTiming,
                    DurationDays = mIn.DurationDays,
                    Quantity = mIn.Quantity,
                    QuantityRemaining = mIn.Quantity,
                    DoseUnitsPerIntake = mIn.DoseUnitsPerIntake,
                    PillColor = CleanOptionalText(mIn.PillColor, 24),
                    PillShape = CleanOptionalText(mIn.PillShape, 24),
                    FieldOriginsJson = JsonSerializer.Serialize(origins),
                    ValidationFlagsJson = JsonSerializer.Serialize(flags),
                    Confidence = 1.0,
                    NeedsConfirmation = !req.ActivateImmediately,
                    Status = req.ActivateImmediately ? "active" : "draft",
                    EndDate = mIn.DurationDays.HasValue ? DateOnly.FromDateTime(DateTime.UtcNow.AddDays(mIn.DurationDays.Value)) : null
                };
                rx.Medications.Add(med);
            }

            await db.SaveChangesAsync(ct);

            if (req.ActivateImmediately)
            {
                foreach (var med in rx.Medications)
                    await scheduler.GenerateDoseEventsAsync(db, med, person, ct: ct);
            }

            CareAccessService.RecordAudit(db, person.Id, uid, "prescription", rx.Id, "manual_create",
                new { req.ActivateImmediately, med_count = rx.Medications.Count });
            await db.SaveChangesAsync(ct);

            return Results.Created($"/api/v1/prescriptions/{rx.Id}", ToRxDto(rx, blobs));
        }).RequireAuthorization();

        api.MapGet("/persons/{personId}/prescriptions", async (string personId, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, PrivateBlobStorageService blobs, CancellationToken ct) =>
        {
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, GetUserId(principal), ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var list = (await db.Prescriptions
                .AsNoTracking()
                .Where(r => r.PersonId == personId)
                .Include(r => r.Medications)
                .ToListAsync(ct))
                .OrderByDescending(r => r.CreatedAt);
            return Results.Ok(list.Select(r => ToRxDto(r, blobs)).ToList());
        }).RequireAuthorization();

        api.MapGet("/persons/{personId}/medications", async (string personId, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, CancellationToken ct) =>
        {
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, GetUserId(principal), ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var meds = (await db.Medications.AsNoTracking().Where(m => m.PersonId == personId).ToListAsync(ct))
                .OrderByDescending(m => m.CreatedAt);
            return Results.Ok(meds.Select(ToMedDto).ToList());
        }).RequireAuthorization();

        api.MapPatch("/medications/{medId}", async (string medId, MedicationUpdateRequest req, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, DoseSchedulerService scheduler, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var med = await db.Medications.FirstOrDefaultAsync(m => m.Id == medId, ct);
            if (med is null) return Results.NotFound(new { detail = "Medication not found" });

            var (person, _, code, err) = await access.ResolveAccessAsync(db, med.PersonId, uid, requireWrite: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var origins = JsonSerializer.Deserialize<Dictionary<string, string>>(med.FieldOriginsJson) ?? new();
            var snippets = JsonSerializer.Deserialize<Dictionary<string, string>>(med.SourceSnippetsJson) ?? new();
            var before = new { med.DrugNameAsWritten, med.Strength, med.Frequency, med.FoodTiming, med.Quantity };

            if (req.DrugNameAsWritten is not null) { med.DrugNameAsWritten = req.DrugNameAsWritten; origins["drug_name_as_written"] = "user_edit"; }
            if (req.Strength is not null) { med.Strength = req.Strength; origins["strength"] = "user_edit"; }
            if (req.Form is not null) med.Form = req.Form;
            if (req.Frequency is not null)
            {
                med.Frequency = MedicationRuleValidator.NormalizeFrequency(req.Frequency);
                if (req.ScheduleTimes is null)
                    med.ScheduleTimesJson = JsonSerializer.Serialize(MedicationRuleValidator.DefaultTimesForFrequency(med.Frequency));
                origins["frequency"] = "user_edit";
            }
            if (req.ScheduleTimes is not null) med.ScheduleTimesJson = JsonSerializer.Serialize(req.ScheduleTimes);
            if (req.FoodTiming is not null) { med.FoodTiming = req.FoodTiming; origins["food_timing"] = "user_edit"; }
            if (req.DurationDays.HasValue) { med.DurationDays = req.DurationDays; med.EndDate = med.StartDate.AddDays(req.DurationDays.Value); }
            if (req.Quantity.HasValue)
            {
                med.Quantity = req.Quantity;
                if (!req.QuantityRemaining.HasValue) med.QuantityRemaining = req.Quantity;
            }
            if (req.QuantityRemaining.HasValue) med.QuantityRemaining = req.QuantityRemaining;
            if (req.DoseUnitsPerIntake.HasValue) med.DoseUnitsPerIntake = req.DoseUnitsPerIntake.Value;
            if (req.Status is not null) med.Status = req.Status;
            if (req.PillColor is not null) med.PillColor = CleanOptionalText(req.PillColor, 24);
            if (req.PillShape is not null) med.PillShape = CleanOptionalText(req.PillShape, 24);

            med.Version += 1;
            med.UpdatedAt = DateTimeOffset.UtcNow;
            med.FieldOriginsJson = JsonSerializer.Serialize(origins);

            var times = JsonSerializer.Deserialize<List<string>>(med.ScheduleTimesJson) ?? new() { "08:00" };
            var rxText = med.PrescriptionId is not null
                ? await db.Prescriptions.AsNoTracking().Where(r => r.Id == med.PrescriptionId).Select(r => r.RawOcrText).FirstOrDefaultAsync(ct)
                : null;
            var (flags, _) = MedicationRuleValidator.ValidateAndGround(
                med.DrugNameAsWritten, med.Strength, med.Frequency, times, med.DurationDays, med.Quantity,
                snippets, origins, med.Confidence, rxText);
            med.ValidationFlagsJson = JsonSerializer.Serialize(flags);

            // Always clear future pending doses; they are regenerated only while the medicine is active
            // (previously a stopped medicine kept ringing until its old dose events ran out).
            await scheduler.ReschedulePendingDosesForMedicationAsync(db, med, person, ct);

            CareAccessService.RecordAudit(db, med.PersonId, uid, "medication", med.Id, "edit_medication",
                new { med.Version, before, after = new { med.DrugNameAsWritten, med.Strength, med.Frequency, med.FoodTiming, med.Quantity } });
            await db.SaveChangesAsync(ct);

            return Results.Ok(ToMedDto(med));
        }).RequireAuthorization();

        api.MapPost("/prescriptions/{prescriptionId}/confirm", async (string prescriptionId, ConfirmPrescriptionRequest req, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, PrivateBlobStorageService blobs, DoseSchedulerService scheduler, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var rx = await db.Prescriptions.Include(r => r.Medications).FirstOrDefaultAsync(r => r.Id == prescriptionId, ct);
            if (rx is null) return Results.NotFound(new { detail = "Prescription not found" });

            var (person, _, code, err) = await access.ResolveAccessAsync(db, rx.PersonId, uid, requireWrite: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var startDate = req.StartDate ?? DateOnly.FromDateTime(DateTime.UtcNow);
            var targetIds = req.MedicationIds?.ToHashSet();
            var activated = new List<string>();

            foreach (var med in rx.Medications)
            {
                if (targetIds is not null && !targetIds.Contains(med.Id)) continue;
                med.Status = "active";
                med.NeedsConfirmation = false;
                med.StartDate = startDate;
                if (med.DurationDays.HasValue) med.EndDate = startDate.AddDays(med.DurationDays.Value);
                if (med.QuantityRemaining is null && med.Quantity.HasValue) med.QuantityRemaining = med.Quantity;
                await scheduler.GenerateDoseEventsAsync(db, med, person, ct: ct);
                activated.Add(med.Id);
            }

            rx.Status = "confirmed";
            rx.ConfirmedByUserId = uid;
            rx.ConfirmedAt = DateTimeOffset.UtcNow;

            CareAccessService.RecordAudit(db, rx.PersonId, uid, "prescription", rx.Id, "confirm_and_activate",
                new { activated_medications = activated, start_date = startDate.ToString("yyyy-MM-dd") });
            await db.SaveChangesAsync(ct);

            return Results.Ok(ToRxDto(rx, blobs));
        }).RequireAuthorization();

        api.MapGet("/blobs/{blobId}", async (string blobId, long expires, string sig, PrivateBlobStorageService blobs, CancellationToken ct) =>
        {
            var (ok, reason) = blobs.VerifySignedUrl(blobId, expires, sig);
            if (!ok) return Error(reason ?? "Invalid or expired URL", 403);
            var data = await blobs.ReadAsync(blobId, ct);
            if (data is null) return Results.NotFound();
            var provider = new FileExtensionContentTypeProvider();
            if (!provider.TryGetContentType(blobId, out var contentType)) contentType = "application/octet-stream";
            return Results.File(data, contentType);
        });

        // =================================================================
        // 4. Dose Queue, Refills, Appointments & Alerts
        // =================================================================
        api.MapGet("/persons/{personId}/doses", async (
            string personId,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            DoseSchedulerService scheduler,
            CancellationToken ct,
            int days_ahead = 7,
            int days_back = 1) =>
        {
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, GetUserId(principal), ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            // Keep the upcoming dose window filled so the phone can always schedule its alarms.
            await scheduler.EnsureDoseHorizonForPersonAsync(db, person, ct);

            var now = DateTimeOffset.UtcNow;
            var start = now.AddDays(-Math.Clamp(days_back, 0, 90));
            var end = now.AddDays(Math.Clamp(days_ahead, 0, 30) + 1);
            var events = (await db.DoseEvents.AsNoTracking().Where(d => d.PersonId == personId).ToListAsync(ct))
                .Where(d => d.PlannedAt >= start && d.PlannedAt <= end)
                .OrderBy(d => d.PlannedAt)
                .ToList();
            var medMap = await db.Medications.AsNoTracking().Where(m => m.PersonId == personId).ToDictionaryAsync(m => m.Id, ct);

            return Results.Ok(events.Select(ev => ToDoseDto(ev, medMap.GetValueOrDefault(ev.MedicationId))).ToList());
        }).RequireAuthorization();

        api.MapPost("/doses/{doseId}/action", async (
            string doseId,
            DoseActionRequest req,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var ev = await db.DoseEvents.FirstOrDefaultAsync(d => d.Id == doseId, ct);
            if (ev is null) return Results.NotFound(new { detail = "Dose event not found" });

            var (person, _, code, err) = await access.ResolveAccessAsync(db, ev.PersonId, uid, requireWrite: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            if (!string.IsNullOrWhiteSpace(req.Note))
            {
                var safety = SafetyGuardrailService.Evaluate(req.Note);
                if (safety.Blocked) return Results.BadRequest(new { detail = safety.Message });
                ev.Note = req.Note;
            }

            var now = DateTimeOffset.UtcNow;
            var med = await db.Medications.FirstOrDefaultAsync(m => m.Id == ev.MedicationId, ct);
            var prevStatus = ev.Status;

            switch (req.Action.ToLowerInvariant())
            {
                case "taken":
                    ev.Status = "taken";
                    ev.ActedAt = now;
                    ev.ActedByUserId = uid;
                    ev.SnoozedUntil = null;
                    if (prevStatus != "taken" && med?.QuantityRemaining is not null)
                    {
                        med.QuantityRemaining = Math.Max(0, med.QuantityRemaining.Value - med.DoseUnitsPerIntake);
                        await DoseSchedulerService.TryQueueRefillAlertAsync(db, med, person, now, ct);
                    }
                    break;
                case "snooze":
                    ev.Status = "snoozed";
                    ev.SnoozedUntil = now.AddMinutes(Math.Clamp(req.SnoozeMinutes, 5, 180));
                    ev.ActedByUserId = uid;
                    break;
                case "skip":
                    ev.Status = "skipped";
                    ev.ActedAt = now;
                    ev.ActedByUserId = uid;
                    ev.SnoozedUntil = null;
                    break;
                default:
                    return Results.BadRequest(new { detail = "Action must be taken, snooze, or skip" });
            }

            CareAccessService.RecordAudit(db, ev.PersonId, uid, "dose_event", ev.Id, $"dose_{req.Action}",
                new { prevStatus, newStatus = ev.Status });
            await db.SaveChangesAsync(ct);

            return Results.Ok(ToDoseDto(ev, med));
        }).RequireAuthorization();

        api.MapPost("/medications/{medId}/refill", async (
            string medId,
            RefillCreateRequest req,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            CancellationToken ct) =>
        {
            if (req.QuantityAdded <= 0) return Results.BadRequest(new { detail = "Quantity added must be > 0" });
            var uid = GetUserId(principal);
            var med = await db.Medications.FirstOrDefaultAsync(m => m.Id == medId, ct);
            if (med is null) return Results.NotFound(new { detail = "Medication not found" });

            var (person, _, code, err) = await access.ResolveAccessAsync(db, med.PersonId, uid, requireWrite: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            med.QuantityRemaining = (med.QuantityRemaining ?? 0) + req.QuantityAdded;
            var refill = new RefillRecord
            {
                PersonId = med.PersonId,
                MedicationId = med.Id,
                QuantityAdded = req.QuantityAdded,
                RecordedByUserId = uid,
                Note = req.Note
            };
            db.RefillRecords.Add(refill);
            CareAccessService.RecordAudit(db, med.PersonId, uid, "refill", refill.Id, "add_refill",
                new { med_id = med.Id, req.QuantityAdded });
            await db.SaveChangesAsync(ct);

            return Results.Created($"/api/v1/medications/{medId}/refill",
                new RefillDto(refill.Id, refill.MedicationId, refill.QuantityAdded, refill.Note, refill.RefilledAt));
        }).RequireAuthorization();

        api.MapGet("/persons/{personId}/appointments", async (
            string personId,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            CancellationToken ct) =>
        {
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, GetUserId(principal), ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var list = (await db.AppointmentsAndTests.AsNoTracking().Where(a => a.PersonId == personId).ToListAsync(ct))
                .OrderBy(a => a.ScheduledAt)
                .Select(ToAppointmentDto)
                .ToList();
            return Results.Ok(list);
        }).RequireAuthorization();

        api.MapPost("/persons/{personId}/appointments", async (
            string personId,
            AppointmentCreateRequest req,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, uid, requireWrite: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var appt = new AppointmentOrTest
            {
                PersonId = personId,
                Kind = req.Kind == "lab_test" ? "lab_test" : "doctor_visit",
                Title = req.Title.Trim(),
                ScheduledAt = req.ScheduledAt.ToUniversalTime(),
                Location = req.Location,
                Notes = req.Notes,
                Status = "upcoming"
            };
            db.AppointmentsAndTests.Add(appt);
            CareAccessService.RecordAudit(db, personId, uid, "appointment", appt.Id, "create_appointment",
                new { appt.Title, appt.Kind });
            await db.SaveChangesAsync(ct);

            return Results.Created($"/api/v1/persons/{personId}/appointments", ToAppointmentDto(appt));
        }).RequireAuthorization();

        api.MapPatch("/appointments/{appointmentId}", async (
            string appointmentId,
            AppointmentUpdateRequest req,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            CancellationToken ct) =>
        {
            var appt = await db.AppointmentsAndTests.FirstOrDefaultAsync(a => a.Id == appointmentId, ct);
            if (appt is null) return Results.NotFound();
            var (person, _, code, err) = await access.ResolveAccessAsync(db, appt.PersonId, GetUserId(principal), requireWrite: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            if (req.Status is not null) appt.Status = req.Status;
            if (req.ScheduledAt.HasValue) appt.ScheduledAt = req.ScheduledAt.Value.ToUniversalTime();
            if (req.Location is not null) appt.Location = req.Location;
            if (req.Notes is not null) appt.Notes = req.Notes;
            await db.SaveChangesAsync(ct);

            return Results.Ok(ToAppointmentDto(appt));
        }).RequireAuthorization();

        api.MapGet("/notifications", async (ClaimsPrincipal principal, PillPalDbContext db, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var ownedIds = await db.Persons.AsNoTracking()
                .Where(p => p.OwnerUserId == uid)
                .Select(p => p.Id)
                .ToListAsync(ct);
            var consentedIds = await db.ConsentRecords.AsNoTracking()
                .Where(c => c.GranteeUserId == uid && c.Active)
                .Select(c => c.PatientId)
                .ToListAsync(ct);
            var accessibleIds = ownedIds.Concat(consentedIds).Distinct().ToHashSet();

            var rawList = (await db.NotificationEvents.AsNoTracking()
                .Where(n => n.RecipientUserId == uid || accessibleIds.Contains(n.PersonId))
                .ToListAsync(ct))
                .OrderByDescending(n => n.RecipientUserId == uid)
                .ThenByDescending(n => n.AcknowledgedAt.HasValue)
                .ThenByDescending(n => n.CreatedAt)
                .ToList();

            var list = rawList
                .GroupBy(n => (n.PersonId, n.Category, n.Message))
                .Select(g => g.OrderByDescending(x => x.AcknowledgedAt.HasValue).ThenByDescending(x => x.RecipientUserId == uid).ThenByDescending(x => x.CreatedAt).First())
                .OrderByDescending(n => n.CreatedAt)
                .Take(50)
                .Select(ToNotificationDto)
                .ToList();
            return Results.Ok(list);
        }).RequireAuthorization();

        api.MapPost("/notifications/{notificationId}/read", async (string notificationId, ClaimsPrincipal principal, PillPalDbContext db, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var notif = await db.NotificationEvents.FirstOrDefaultAsync(n => n.Id == notificationId && n.RecipientUserId == uid, ct);
            if (notif is null) return Results.NotFound();
            notif.Read = true;
            await db.SaveChangesAsync(ct);
            return Results.Ok(ToNotificationDto(notif));
        }).RequireAuthorization();

        api.MapPost("/notifications/{notificationId}/acknowledge", async (
            string notificationId,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var notif = await db.NotificationEvents.FirstOrDefaultAsync(n => n.Id == notificationId, ct);
            if (notif is null) return Results.NotFound(new { detail = "Notification not found." });

            var (person, _, code, err) = await access.ResolveAccessAsync(db, notif.PersonId, uid, requireWrite: false, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var actor = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == uid, ct);
            var actorName = !string.IsNullOrWhiteSpace(actor?.FullName) ? actor.FullName : (actor?.Email ?? "Caregiver");
            var now = DateTimeOffset.UtcNow;

            var windowStart = notif.CreatedAt.AddMinutes(-10);
            var windowEnd = notif.CreatedAt.AddMinutes(10);
            var related = (await db.NotificationEvents
                .Where(n => n.PersonId == notif.PersonId && n.Category == notif.Category && n.Message == notif.Message)
                .ToListAsync(ct))
                .Where(n => n.CreatedAt >= windowStart && n.CreatedAt <= windowEnd)
                .ToList();

            foreach (var item in related)
            {
                item.Read = true;
                item.AcknowledgedAt ??= now;
                item.AcknowledgedByUserId ??= uid;
                item.AcknowledgedByName ??= actorName;
            }

            CareAccessService.RecordAudit(db, notif.PersonId, uid, "notification", notif.Id, "acknowledge_alert",
                new { actorName, category = notif.Category });
            await db.SaveChangesAsync(ct);
            return Results.Ok(ToNotificationDto(notif));
        }).RequireAuthorization();

        api.MapPost("/persons/{personId}/caregiver-digest", async (
            string personId,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, uid, requireWrite: false, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var now = DateTimeOffset.UtcNow;
            var cutoff = now.AddHours(-24);
            var recent = (await db.DoseEvents
                .AsNoTracking()
                .Where(d => d.PersonId == personId)
                .ToListAsync(ct))
                .Where(d => d.PlannedAt >= cutoff && d.PlannedAt <= now)
                .OrderByDescending(d => d.PlannedAt)
                .ToList();

            var overdueCount = recent.Count(d =>
                d.Status == "missed" || ((d.Status is "pending" or "snoozed") && (d.SnoozedUntil ?? d.PlannedAt) <= now));

            var recipients = new HashSet<string> { person.OwnerUserId, uid };
            var circle = await db.CareCircles.AsNoTracking().FirstOrDefaultAsync(c => c.PatientId == personId, ct);
            if (circle is not null)
            {
                var cgIds = await db.CareCircleMembers.AsNoTracking()
                    .Where(m => m.CareCircleId == circle.Id && m.Role == "caregiver")
                    .Select(m => m.UserId)
                    .ToListAsync(ct);
                foreach (var cgId in cgIds)
                {
                    if (await db.ConsentRecords.AnyAsync(c => c.PatientId == personId && c.GranteeUserId == cgId && c.Active, ct))
                        recipients.Add(cgId);
                }
            }

            var msg = overdueCount > 0
                ? $"Family digest: {person.DisplayName} has {overdueCount} unlogged or missed dose(s) in the last 24h. Please check in."
                : $"Family digest: Check-in requested for {person.DisplayName}'s daily medication routine.";

            var created = new List<NotificationEvent>();
            foreach (var rid in recipients)
            {
                var evt = new NotificationEvent
                {
                    PersonId = person.Id,
                    RecipientUserId = rid,
                    Channel = rid == uid ? "in_app" : "push",
                    Category = "missed_dose_digest",
                    Message = msg
                };
                db.NotificationEvents.Add(evt);
                created.Add(evt);
            }

            CareAccessService.RecordAudit(db, person.Id, uid, "notification", created[0].Id, "send_caregiver_digest",
                new { overdueCount, recipients = recipients.Count });
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/v1/persons/{personId}/caregiver-digest", created.Select(ToNotificationDto).ToList());
        }).RequireAuthorization();

        api.MapPost("/scheduler/tick", async (PillPalDbContext db, DoseSchedulerService scheduler, CancellationToken ct) =>
            Results.Ok(await scheduler.RunTickAsync(db, ct))).RequireAuthorization();

        // =================================================================
        // 5. Doctor Visit History & Deterministic Safety Guardrails
        // =================================================================
        api.MapGet("/persons/{personId}/history", async (
            string personId,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            CancellationToken ct,
            int days = 30,
            string? export = null) =>
        {
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, GetUserId(principal), ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var cutoff = DateTimeOffset.UtcNow.AddDays(-Math.Clamp(days, 1, 365));
            var events = (await db.DoseEvents.AsNoTracking().Where(d => d.PersonId == personId).ToListAsync(ct))
                .Where(d => d.PlannedAt >= cutoff)
                .OrderByDescending(d => d.PlannedAt)
                .ToList();
            var medMap = await db.Medications.AsNoTracking().Where(m => m.PersonId == personId).ToDictionaryAsync(m => m.Id, ct);
            var vitals = (await db.VitalReadings.AsNoTracking().Where(v => v.PersonId == personId).ToListAsync(ct))
                .Where(v => v.RecordedAt >= cutoff)
                .OrderByDescending(v => v.RecordedAt)
                .ToList();

            var dtos = events.Select(e => ToDoseDto(e, medMap.GetValueOrDefault(e.MedicationId))).ToList();
            var vitalDtos = vitals.Select(ToVitalDto).ToList();

            if (string.Equals(export, "csv", StringComparison.OrdinalIgnoreCase))
            {
                var sb = new StringBuilder();
                sb.AppendLine("Planned Time (UTC),Medicine,Strength,Status,Acted At (UTC),Note");
                foreach (var item in dtos)
                {
                    sb.AppendLine(string.Join(",",
                        CsvCell(item.PlannedAt.ToString("O")),
                        CsvCell(item.DrugNameAsWritten),
                        CsvCell(item.Strength),
                        CsvCell(item.Status),
                        CsvCell(item.ActedAt?.ToString("O")),
                        CsvCell(item.Note)));
                }
                if (vitalDtos.Count > 0)
                {
                    sb.AppendLine();
                    sb.AppendLine("Recorded At (UTC),Blood Pressure (mmHg),Blood Sugar (mg/dL),Sugar Timing,Weight (kg),Note");
                    foreach (var v in vitalDtos)
                    {
                        var bp = v.Systolic.HasValue && v.Diastolic.HasValue ? $"{v.Systolic}/{v.Diastolic}" : "";
                        sb.AppendLine(string.Join(",",
                            CsvCell(v.RecordedAt.ToString("O")),
                            CsvCell(bp),
                            CsvCell(v.BloodSugarMgDl?.ToString()),
                            CsvCell(v.SugarContext),
                            CsvCell(v.WeightKg?.ToString()),
                            CsvCell(v.Note)));
                    }
                }
                return Results.File(Encoding.UTF8.GetBytes(sb.ToString()), "text/csv", $"pillpal-history-{personId[..8]}.csv");
            }

            var taken = events.Count(e => e.Status == "taken");
            var skipped = events.Count(e => e.Status == "skipped");
            var missed = events.Count(e => e.Status == "missed");
            var pending = events.Count(e => e.Status is "pending" or "snoozed");
            var completed = taken + skipped + missed;
            var rate = completed > 0 ? Math.Round((double)taken / completed * 100.0, 1) : 100.0;

            return Results.Ok(new AdherenceHistoryDto(
                person.Id,
                person.DisplayName,
                SafetyGuardrailService.FixedMedicalAdviceMessage,
                new AdherenceSummaryDto(events.Count, taken, skipped, missed, pending, rate),
                dtos,
                vitalDtos));
        }).RequireAuthorization();

        api.MapGet("/persons/{personId}/vitals", async (
            string personId,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            CancellationToken ct) =>
        {
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, GetUserId(principal), ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var rows = (await db.VitalReadings.AsNoTracking().Where(v => v.PersonId == personId).ToListAsync(ct))
                .OrderByDescending(v => v.RecordedAt)
                .Take(30)
                .Select(ToVitalDto)
                .ToList();
            return Results.Ok(rows);
        }).RequireAuthorization();

        api.MapPost("/persons/{personId}/vitals", async (
            string personId,
            VitalCreateRequest req,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, uid, requireWrite: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            if (!req.Systolic.HasValue && !req.Diastolic.HasValue && !req.BloodSugarMgDl.HasValue && !req.WeightKg.HasValue)
                return Error("Enter at least one reading (Blood Pressure, Blood Sugar, or Weight).", 400);

            if (req.Systolic.HasValue && (req.Systolic.Value < 40 || req.Systolic.Value > 300))
                return Error("Systolic BP must be between 40 and 300.", 400);
            if (req.Diastolic.HasValue && (req.Diastolic.Value < 20 || req.Diastolic.Value > 200))
                return Error("Diastolic BP must be between 20 and 200.", 400);
            if (req.BloodSugarMgDl.HasValue && (req.BloodSugarMgDl.Value < 20 || req.BloodSugarMgDl.Value > 900))
                return Error("Blood sugar must be between 20 and 900 mg/dL.", 400);
            if (req.WeightKg.HasValue && (req.WeightKg.Value < 1 || req.WeightKg.Value > 400))
                return Error("Weight must be between 1 and 400 kg.", 400);

            var sugarCtx = (req.SugarContext ?? "fasting").Trim().ToLowerInvariant();
            if (sugarCtx is not ("fasting" or "after_meal" or "random")) sugarCtx = "fasting";

            var reading = new VitalReading
            {
                PersonId = person.Id,
                RecordedByUserId = uid,
                Systolic = req.Systolic,
                Diastolic = req.Diastolic,
                BloodSugarMgDl = req.BloodSugarMgDl,
                SugarContext = req.BloodSugarMgDl.HasValue ? sugarCtx : null,
                WeightKg = req.WeightKg,
                Note = CleanOptionalText(req.Note, 180),
                RecordedAt = DateTimeOffset.UtcNow,
            };
            db.VitalReadings.Add(reading);
            CareAccessService.RecordAudit(db, person.Id, uid, "vital_reading", reading.Id, "log_vitals",
                new { reading.Systolic, reading.Diastolic, reading.BloodSugarMgDl, reading.WeightKg });
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/v1/persons/{personId}/vitals", ToVitalDto(reading));
        }).RequireAuthorization();

        api.MapDelete("/vitals/{vitalId}", async (
            string vitalId,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var reading = await db.VitalReadings.FirstOrDefaultAsync(v => v.Id == vitalId, ct);
            if (reading is null) return Results.NotFound(new { detail = "Vital reading not found." });

            var (person, _, code, err) = await access.ResolveAccessAsync(db, reading.PersonId, uid, requireWrite: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            db.VitalReadings.Remove(reading);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization();

        api.MapPost("/safety/check", (SafetyCheckRequest req) =>
            Results.Ok(SafetyGuardrailService.Evaluate(req.Text))).RequireAuthorization();

        api.MapPost("/persons/{personId}/assistant/chat", async (
            string personId,
            AssistantChatRequest req,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            ExtractionClient extractor,
            CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, uid, requireWrite: false, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var (writePerson, _, _, _) = await access.ResolveAccessAsync(db, personId, uid, requireWrite: true, ct: ct);
            var canWrite = writePerson is not null;

            var safety = SafetyGuardrailService.Evaluate(req.Message);
            if (safety.Blocked)
            {
                return Results.Ok(new AssistantChatResponse(
                    Intent: "safety_blocked",
                    Provider: "safety_guardrail",
                    Blocked: true,
                    SafetyCategory: safety.Category,
                    Reply: safety.Message,
                    CanCommitStock: false,
                    NeedsUserConfirmation: false,
                    Medications: new(),
                    MissingFields: new(),
                    SuggestedChips: new()));
            }

            var activeMeds = await db.Medications
                .AsNoTracking()
                .Where(m => m.PersonId == personId && m.Status == "active")
                .ToListAsync(ct);

            var parsed = await extractor.ParseAssistantAsync(
                req.Message,
                string.IsNullOrWhiteSpace(req.Language) ? person.PreferredLanguage : req.Language,
                activeMeds.Select(m => (m.Id, m.DrugNameAsWritten, m.Strength)),
                req.OcrContext,
                ct);

            if (string.Equals(parsed.Intent, "routine_question", StringComparison.OrdinalIgnoreCase))
            {
                var tz = DoseSchedulerService.ResolveTimeZone(person.Timezone);
                var nowLocal = TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, tz);
                var todayStartUtc = new DateTimeOffset(nowLocal.Date, tz.GetUtcOffset(nowLocal)).ToUniversalTime();
                var todayEndUtc = todayStartUtc.AddDays(1);

                var todayDoses = (await db.DoseEvents
                    .AsNoTracking()
                    .Where(d => d.PersonId == personId)
                    .ToListAsync(ct))
                    .Where(d => d.PlannedAt >= todayStartUtc && d.PlannedAt < todayEndUtc)
                    .OrderBy(d => d.PlannedAt)
                    .ToList();

                var medLookup = activeMeds.ToDictionary(m => m.Id, m => m);
                var pendingLines = todayDoses
                    .Where(d => d.Status is "pending" or "snoozed")
                    .Select(d =>
                    {
                        var localDt = TimeZoneInfo.ConvertTime(d.SnoozedUntil ?? d.PlannedAt, tz);
                        var mName = medLookup.TryGetValue(d.MedicationId, out var med)
                            ? $"{med.DrugNameAsWritten} {med.Strength}".Trim()
                            : "Medicine";
                        return $"{localDt:h:mm tt} · {mName}";
                    })
                    .ToList();

                var lowStock = activeMeds
                    .Select(m => (Med: m, RefillDays: DoseSchedulerService.EstimateDaysUntilRefill(m)))
                    .Where(x => x.RefillDays is <= 7)
                    .Select(x => $"{x.Med.DrugNameAsWritten} ({x.RefillDays}d)")
                    .ToList();

                var lang = (req.Language ?? person.PreferredLanguage ?? "en").ToLowerInvariant();
                var answer = BuildRoutineAnswer(lang, person.DisplayName, activeMeds.Count, pendingLines, lowStock);

                return Results.Ok(new AssistantChatResponse(
                    Intent: "routine_question",
                    Provider: parsed.Provider,
                    Blocked: false,
                    SafetyCategory: null,
                    Reply: answer,
                    CanCommitStock: canWrite,
                    NeedsUserConfirmation: false,
                    Medications: new(),
                    MissingFields: new(),
                    SuggestedChips: new()));
            }

            return Results.Ok(new AssistantChatResponse(
                Intent: parsed.Intent,
                Provider: parsed.Provider,
                Blocked: false,
                SafetyCategory: null,
                Reply: parsed.Reply,
                CanCommitStock: canWrite,
                NeedsUserConfirmation: parsed.NeedsUserConfirmation,
                Medications: parsed.Medications,
                MissingFields: parsed.MissingFields,
                SuggestedChips: parsed.SuggestedChips,
                LogDraft: parsed.LogDraft));
        }).RequireAuthorization();

        api.MapPost("/persons/{personId}/assistant/commit-log", async (
            string personId,
            LogActionDraftDto req,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, uid, requireWrite: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var dosesMarked = 0;
            if (req.MarkDoseTaken)
            {
                var tz = DoseSchedulerService.ResolveTimeZone(person.Timezone);
                var nowLocal = TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, tz);
                var todayStartUtc = new DateTimeOffset(nowLocal.Date, tz.GetUtcOffset(nowLocal)).ToUniversalTime();
                var todayEndUtc = todayStartUtc.AddDays(1);

                var candidates = (await db.DoseEvents
                    .Where(d => d.PersonId == personId && (d.Status == "pending" || d.Status == "snoozed" || d.Status == "missed"))
                    .ToListAsync(ct))
                    .Where(d => d.PlannedAt >= todayStartUtc && d.PlannedAt < todayEndUtc)
                    .ToList();

                var medMap = await db.Medications.Where(m => m.PersonId == personId).ToDictionaryAsync(m => m.Id, ct);
                foreach (var ev in candidates)
                {
                    var localHr = TimeZoneInfo.ConvertTime(ev.SnoozedUntil ?? ev.PlannedAt, tz).Hour;
                    var slotMatch = req.DoseSlot switch
                    {
                        "morning" => localHr < 12,
                        "noon" => localHr >= 12 && localHr < 17,
                        "night" => localHr >= 17,
                        _ => true
                    };
                    if (!slotMatch) continue;
                    ev.Status = "taken";
                    ev.ActedAt = DateTimeOffset.UtcNow;
                    ev.ActedByUserId = uid;
                    ev.SnoozedUntil = null;
                    if (medMap.TryGetValue(ev.MedicationId, out var med) && med.QuantityRemaining is not null)
                        med.QuantityRemaining = Math.Max(0, med.QuantityRemaining.Value - med.DoseUnitsPerIntake);
                    dosesMarked++;
                }
            }

            VitalReadingDto? vitalDto = null;
            if (req.Systolic.HasValue || req.Diastolic.HasValue || req.BloodSugarMgDl.HasValue || req.WeightKg.HasValue)
            {
                var reading = new VitalReading
                {
                    PersonId = person.Id,
                    RecordedByUserId = uid,
                    Systolic = req.Systolic,
                    Diastolic = req.Diastolic,
                    BloodSugarMgDl = req.BloodSugarMgDl,
                    SugarContext = req.BloodSugarMgDl.HasValue ? (req.SugarContext ?? "fasting") : null,
                    WeightKg = req.WeightKg,
                    Note = CleanOptionalText(req.Note, 180),
                    RecordedAt = DateTimeOffset.UtcNow
                };
                db.VitalReadings.Add(reading);
                vitalDto = ToVitalDto(reading);
            }

            CareAccessService.RecordAudit(db, person.Id, uid, "assistant", person.Id, "voice_commit_log",
                new { dosesMarked, hasVital = vitalDto is not null });
            await db.SaveChangesAsync(ct);

            var msg = dosesMarked > 0 && vitalDto is not null
                ? $"Marked {dosesMarked} dose(s) taken and saved health vitals."
                : dosesMarked > 0
                    ? $"Marked {dosesMarked} dose(s) taken."
                    : vitalDto is not null
                        ? "Health vitals saved."
                        : "No matching pending doses found for today.";

            return Results.Ok(new AssistantCommitLogResponse(dosesMarked, vitalDto, msg));
        }).RequireAuthorization();

        api.MapGet("/persons/{personId}/prescriptions/{prescriptionId}/diff", async (
            string personId,
            string prescriptionId,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            ExtractionClient extractor,
            CancellationToken ct,
            string lang = "en") =>
        {
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, GetUserId(principal), ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var rx = await db.Prescriptions.Include(r => r.Medications)
                .FirstOrDefaultAsync(r => r.Id == prescriptionId && r.PersonId == personId, ct);
            if (rx is null) return Results.NotFound(new { detail = "Prescription not found." });

            var otherActive = await db.Medications.AsNoTracking()
                .Where(m => m.PersonId == personId && m.Status == "active" && m.PrescriptionId != prescriptionId)
                .ToListAsync(ct);

            var orderedRxMeds = rx.Medications.OrderBy(m => m.CreatedAt).ThenBy(m => m.DrugNameAsWritten);
            var diff = await extractor.ComputeRxDiffAsync(
                string.IsNullOrWhiteSpace(lang) ? person.PreferredLanguage : lang,
                orderedRxMeds.Select(m => (m.DrugNameAsWritten, m.Strength, m.Frequency, m.FoodTiming)),
                otherActive.Select(m => (m.Id, m.DrugNameAsWritten, m.Strength, m.Frequency, m.FoodTiming)),
                ct);
            return Results.Ok(diff);
        }).RequireAuthorization();

        api.MapGet("/persons/{personId}/insights", async (
            string personId,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            ExtractionClient extractor,
            CancellationToken ct,
            int days = 30,
            string lang = "en") =>
        {
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, GetUserId(principal), ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var cutoff = DateTimeOffset.UtcNow.AddDays(-Math.Clamp(days, 1, 365));
            var events = (await db.DoseEvents.AsNoTracking().Where(d => d.PersonId == personId).ToListAsync(ct))
                .Where(d => d.PlannedAt >= cutoff)
                .ToList();
            var taken = events.Count(e => e.Status == "taken");
            var skipped = events.Count(e => e.Status == "skipped");
            var missed = events.Count(e => e.Status == "missed");
            var completed = taken + skipped + missed;
            var rate = completed > 0 ? Math.Round((double)taken / completed * 100.0, 1) : 100.0;

            var tz = DoseSchedulerService.ResolveTimeZone(person.Timezone);
            int mMiss = 0, nMiss = 0, eMiss = 0;
            foreach (var ev in events.Where(x => x.Status == "missed"))
            {
                var h = TimeZoneInfo.ConvertTime(ev.PlannedAt, tz).Hour;
                if (h < 12) mMiss++;
                else if (h < 17) nMiss++;
                else eMiss++;
            }

            var vitals = (await db.VitalReadings.AsNoTracking().Where(v => v.PersonId == personId).ToListAsync(ct))
                .Where(v => v.RecordedAt >= cutoff)
                .OrderByDescending(v => v.RecordedAt)
                .ToList();

            var bpList = vitals.Where(v => v.Systolic.HasValue && v.Diastolic.HasValue).ToList();
            string? latestBp = bpList.Count > 0 ? $"{bpList[0].Systolic}/{bpList[0].Diastolic}" : null;
            string? avgBp = bpList.Count > 0
                ? $"{Math.Round(bpList.Average(v => v.Systolic!.Value))}/{Math.Round(bpList.Average(v => v.Diastolic!.Value))}"
                : null;
            var sugList = vitals.Where(v => v.BloodSugarMgDl.HasValue).ToList();
            string? latestSugar = sugList.Count > 0 ? $"{sugList[0].BloodSugarMgDl} mg/dL" : null;
            int? avgSugar = sugList.Count > 0 ? (int)Math.Round(sugList.Average(v => v.BloodSugarMgDl!.Value)) : null;
            double? latestWeight = vitals.FirstOrDefault(v => v.WeightKg.HasValue)?.WeightKg;

            var brief = await extractor.GeneratePreBriefAsync(
                person.DisplayName,
                string.IsNullOrWhiteSpace(lang) ? person.PreferredLanguage : lang,
                days,
                events.Count,
                taken,
                skipped,
                missed,
                rate,
                mMiss,
                nMiss,
                eMiss,
                latestBp,
                avgBp,
                latestSugar,
                avgSugar,
                latestWeight,
                ct);
            return Results.Ok(brief);
        }).RequireAuthorization();

        api.MapPost("/persons/{personId}/assistant/photo", async (
            string personId,
            HttpRequest request,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            PrivateBlobStorageService blobs,
            ExtractionClient extractor,
            CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, uid, requireWrite: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            var form = await request.ReadFormAsync(ct);
            var file = form.Files.GetFile("file");
            var message = form["message"].FirstOrDefault() ?? string.Empty;
            var language = form["language"].FirstOrDefault() ?? person.PreferredLanguage;
            var ocrOverride = form["ocr_text_override"].FirstOrDefault();

            if (!string.IsNullOrWhiteSpace(message))
            {
                var safety = SafetyGuardrailService.Evaluate(message);
                if (safety.Blocked)
                {
                    return Results.Ok(new AssistantPhotoResponse(
                        DraftPrescriptionId: string.Empty,
                        SignedImageUrl: null,
                        DoctorName: null,
                        RawOcrText: string.Empty,
                        TranslatedSummary: safety.Message,
                        Reply: safety.Message,
                        Provider: "safety_guardrail",
                        Blocked: true,
                        SafetyCategory: safety.Category,
                        CanCommitStock: false,
                        Medications: new(),
                        UnclearNotes: new(),
                        MissingFields: new()));
                }
            }

            if (file is null && string.IsNullOrWhiteSpace(ocrOverride))
                return Error("Please attach a prescription photo or file.", 400);

            byte[]? bytes = null;
            string? filename = null;
            string? contentType = null;
            string? blobId = null;
            var sourceType = "photo";

            if (file is not null)
            {
                if (file.Length > 10 * 1024 * 1024)
                    return Error("Prescription file exceeds 10 MB limit", 413);
                using var ms = new MemoryStream();
                await file.CopyToAsync(ms, ct);
                bytes = ms.ToArray();
                filename = file.FileName;
                contentType = file.ContentType;
                blobId = await blobs.SaveAsync(bytes, Path.GetExtension(filename), ct);
                if (string.Equals(contentType, "application/pdf", StringComparison.OrdinalIgnoreCase))
                    sourceType = "pdf";
            }

            var activeMeds = await db.Medications
                .AsNoTracking()
                .Where(m => m.PersonId == personId && m.Status == "active")
                .ToListAsync(ct);

            var parsed = await extractor.ParseAssistantPhotoAsync(
                bytes,
                filename,
                contentType,
                ocrOverride,
                message,
                language,
                activeMeds.Select(m => (m.Id, m.DrugNameAsWritten, m.Strength)),
                ct);

            var rx = new Prescription
            {
                PersonId = person.Id,
                UploadedByUserId = uid,
                BlobId = blobId,
                OriginalFilename = filename,
                ContentType = contentType,
                SourceType = sourceType,
                DoctorName = parsed.DoctorName,
                PrescriptionDate = parsed.PrescriptionDate,
                RawOcrText = parsed.RawText,
                ExtractionProvider = parsed.Provider,
                Status = "draft"
            };
            db.Prescriptions.Add(rx);

            foreach (var m in parsed.Medications)
            {
                var times = m.ScheduleTimes.Count > 0
                    ? m.ScheduleTimes
                    : MedicationRuleValidator.DefaultTimesForFrequency(m.Frequency);
                var origins = new Dictionary<string, string>
                {
                    ["drug_name_as_written"] = "ai_extracted",
                    ["strength"] = "ai_extracted",
                    ["frequency"] = "ai_extracted",
                    ["food_timing"] = "ai_extracted"
                };
                var (flags, _) = MedicationRuleValidator.ValidateAndGround(
                    m.DrugNameAsWritten, m.Strength, m.Frequency, times, m.DurationDays, m.Quantity,
                    new(), origins, m.Confidence, parsed.RawText);

                rx.Medications.Add(new Medication
                {
                    PersonId = person.Id,
                    PrescriptionId = rx.Id,
                    DrugNameAsWritten = m.DrugNameAsWritten,
                    Strength = m.Strength,
                    Form = m.Form,
                    Frequency = m.Frequency,
                    ScheduleTimesJson = JsonSerializer.Serialize(times),
                    FoodTiming = m.FoodTiming,
                    DurationDays = m.DurationDays,
                    Quantity = m.Quantity,
                    QuantityRemaining = m.Quantity,
                    DoseUnitsPerIntake = m.DoseUnitsPerIntake,
                    FieldOriginsJson = JsonSerializer.Serialize(origins),
                    ValidationFlagsJson = JsonSerializer.Serialize(flags),
                    Confidence = m.Confidence,
                    NeedsConfirmation = true,
                    Status = "draft"
                });
            }

            CareAccessService.RecordAudit(db, person.Id, uid, "prescription", rx.Id, "upload_and_extract_draft",
                new { provider = parsed.Provider, med_count = rx.Medications.Count, channel = "chat_photo" });
            await db.SaveChangesAsync(ct);

            return Results.Ok(new AssistantPhotoResponse(
                DraftPrescriptionId: rx.Id,
                SignedImageUrl: rx.BlobId is not null ? blobs.GenerateSignedUrl(rx.BlobId) : null,
                DoctorName: parsed.DoctorName,
                RawOcrText: parsed.RawText,
                TranslatedSummary: parsed.TranslatedSummary,
                Reply: parsed.Reply,
                Provider: parsed.Provider,
                Blocked: false,
                SafetyCategory: null,
                CanCommitStock: true,
                Medications: parsed.Medications,
                UnclearNotes: parsed.UnclearNotes,
                MissingFields: parsed.MissingFields,
                VitalsDraft: parsed.VitalsDraft));
        }).RequireAuthorization().DisableAntiforgery();

        api.MapPost("/prescriptions/{prescriptionId}/confirm-chat", async (
            string prescriptionId,
            ConfirmChatPhotoRequest req,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            PrivateBlobStorageService blobs,
            DoseSchedulerService scheduler,
            CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var rx = await db.Prescriptions.Include(r => r.Medications).FirstOrDefaultAsync(r => r.Id == prescriptionId, ct);
            if (rx is null) return Results.NotFound(new { detail = "Draft prescription not found" });

            var (person, _, code, err) = await access.ResolveAccessAsync(db, rx.PersonId, uid, requireWrite: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            // Replace draft cards with the user's verified/edited meds while keeping the original doctor photo intact
            if (rx.Medications.Count > 0)
            {
                db.Medications.RemoveRange(rx.Medications);
                rx.Medications.Clear();
            }

            if (!string.IsNullOrWhiteSpace(req.DoctorName))
                rx.DoctorName = req.DoctorName.Trim();
            if (!string.IsNullOrWhiteSpace(req.ExtractionProvider))
                rx.ExtractionProvider = req.ExtractionProvider.Trim();

            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            foreach (var mIn in req.Medications)
            {
                var normFreq = MedicationRuleValidator.NormalizeFrequency(mIn.Frequency);
                var times = mIn.ScheduleTimes ?? MedicationRuleValidator.DefaultTimesForFrequency(normFreq);
                var origins = new Dictionary<string, string>
                {
                    ["drug_name_as_written"] = "user_edit",
                    ["strength"] = "user_edit",
                    ["frequency"] = "user_edit",
                    ["food_timing"] = "user_edit"
                };
                var (flags, _) = MedicationRuleValidator.ValidateAndGround(
                    mIn.DrugNameAsWritten, mIn.Strength, normFreq, times, mIn.DurationDays, mIn.Quantity,
                    new(), origins, 1.0, rx.RawOcrText);

                var med = new Medication
                {
                    PersonId = person.Id,
                    PrescriptionId = rx.Id,
                    DrugNameAsWritten = mIn.DrugNameAsWritten,
                    Strength = mIn.Strength,
                    Form = mIn.Form,
                    Frequency = normFreq,
                    ScheduleTimesJson = JsonSerializer.Serialize(times),
                    FoodTiming = mIn.FoodTiming,
                    DurationDays = mIn.DurationDays,
                    Quantity = mIn.Quantity,
                    QuantityRemaining = mIn.Quantity,
                    DoseUnitsPerIntake = mIn.DoseUnitsPerIntake,
                    PillColor = CleanOptionalText(mIn.PillColor, 24),
                    PillShape = CleanOptionalText(mIn.PillShape, 24),
                    FieldOriginsJson = JsonSerializer.Serialize(origins),
                    ValidationFlagsJson = JsonSerializer.Serialize(flags),
                    Confidence = 1.0,
                    NeedsConfirmation = false,
                    Status = "active",
                    StartDate = today,
                    EndDate = mIn.DurationDays.HasValue ? today.AddDays(mIn.DurationDays.Value) : null
                };
                rx.Medications.Add(med);
                db.Medications.Add(med);
            }

            rx.Status = "confirmed";
            rx.ConfirmedByUserId = uid;
            rx.ConfirmedAt = DateTimeOffset.UtcNow;

            await db.SaveChangesAsync(ct);

            foreach (var med in rx.Medications)
                await scheduler.GenerateDoseEventsAsync(db, med, person, ct: ct);

            CareAccessService.RecordAudit(db, person.Id, uid, "prescription", rx.Id, "confirm_and_activate",
                new { channel = "chat_photo_confirmed", med_count = rx.Medications.Count });
            await db.SaveChangesAsync(ct);

            return Results.Ok(ToRxDto(rx, blobs));
        }).RequireAuthorization();

        api.MapDelete("/prescriptions/{prescriptionId}/draft", async (
            string prescriptionId,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            PrivateBlobStorageService blobs,
            CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var rx = await db.Prescriptions.Include(r => r.Medications).FirstOrDefaultAsync(r => r.Id == prescriptionId, ct);
            if (rx is null) return Results.NotFound();
            if (!string.Equals(rx.Status, "draft", StringComparison.OrdinalIgnoreCase))
                return Error("Only unconfirmed drafts can be discarded.", 400);

            var (person, _, code, err) = await access.ResolveAccessAsync(db, rx.PersonId, uid, requireWrite: true, ct: ct);
            if (person is null) return Error(err ?? "Access denied.", code);

            if (!string.IsNullOrWhiteSpace(rx.BlobId))
                blobs.Delete(rx.BlobId);

            db.Medications.RemoveRange(rx.Medications);
            db.Prescriptions.Remove(rx);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization();

        api.MapGet("/app/version", async (IHttpClientFactory httpFactory, IOptions<PillPalOptions> opts, CancellationToken ct) =>
        {
            var frontendBase = ResolveSafeFrontendBaseUrl(null, opts.Value);
            const string apkUrl = "https://github.com/kuldipmehta/PillPal/releases/download/mobile-latest/PillPal-android-debug.apk";
            var otaUrl = $"{frontendBase}/ota/version.json";

            var cached = CachedMobileReleaseVersion;
            if (cached is not null && (DateTimeOffset.UtcNow - CachedMobileReleaseAt) < TimeSpan.FromMinutes(5))
            {
                return Results.Ok(new
                {
                    latest_android_version_code = cached.Value.Code,
                    latest_android_version_name = cached.Value.Name,
                    android_apk_url = apkUrl,
                    ota_version_url = otaUrl,
                });
            }

            var code = 1;
            var name = "1.0.0";
            try
            {
                using var client = httpFactory.CreateClient();
                client.Timeout = TimeSpan.FromSeconds(5);
                client.DefaultRequestHeaders.UserAgent.ParseAdd("PillPal-Api/1.0");
                using var resp = await client.GetAsync("https://api.github.com/repos/kuldipmehta/PillPal/releases/tags/mobile-latest", ct);
                if (resp.IsSuccessStatusCode)
                {
                    var doc = await resp.Content.ReadFromJsonAsync<JsonElement>(ct);
                    var body = doc.TryGetProperty("body", out var bProp) ? bProp.GetString() : null;
                    var parsed = ParseBuildNumberFromReleaseBody(body);
                    if (parsed > 1)
                    {
                        code = parsed;
                        name = $"1.0.{parsed}";
                    }
                    CachedMobileReleaseVersion = (code, name);
                    CachedMobileReleaseAt = DateTimeOffset.UtcNow;
                }
            }
            catch
            {
                // Return safe fallback when GitHub API is unreachable or offline
            }

            return Results.Ok(new
            {
                app_name = "PillPal",
                package_id = "com.pillpal.familyapp",
                min_supported_version = "1.0.0",
                latest_android_version_code = code,
                latest_android_version_name = name,
                android_apk_url = apkUrl,
                ota_version_url = otaUrl,
            });
        }).AllowAnonymous();

        // =================================================================
        // 7. Care Plans & Payment Gateway Scaffold (Preview / Unconfigured)
        // =================================================================
        api.MapGet("/plans", (IPaymentGatewayService payments) =>
            Results.Ok(payments.GetCatalog()))
            .AllowAnonymous();

        api.MapPost("/plans/checkout-intent", async (
            CheckoutIntentRequest req,
            ClaimsPrincipal principal,
            IPaymentGatewayService payments,
            CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var res = await payments.CreateCheckoutIntentAsync(uid, req, ct);
            return Results.Ok(res);
        }).RequireAuthorization();
    }

    private static (int Code, string Name)? CachedMobileReleaseVersion;
    private static DateTimeOffset CachedMobileReleaseAt = DateTimeOffset.MinValue;

    public static int ParseBuildNumberFromReleaseBody(string? body)
    {
        if (string.IsNullOrWhiteSpace(body)) return 1;
        var m = Regex.Match(body, @"Build\s*#(\d+)", RegexOptions.IgnoreCase);
        return m.Success && int.TryParse(m.Groups[1].Value, out var code) && code > 0 ? code : 1;
    }

    private static string BuildRoutineAnswer(
        string lang,
        string personName,
        int activeCount,
        List<string> pendingToday,
        List<string> lowStock)
    {
        var pendingText = pendingToday.Count > 0 ? string.Join("; ", pendingToday.Take(5)) : null;
        var refillText = lowStock.Count > 0 ? string.Join(", ", lowStock) : null;

        if (lang == "gu")
        {
            var baseMsg = pendingText is not null
                ? $"{personName} માટે આજની બાકી દવાઓ ({pendingToday.Count}): {pendingText}."
                : $"{personName} માટે આજની બધી દવાઓ પૂર્ણ થઈ ગઈ છે (કુલ {activeCount} ચાલુ દવાઓ).";
            return refillText is not null ? $"{baseMsg} ઓછો સ્ટોક: {refillText}." : baseMsg;
        }
        if (lang == "hi")
        {
            var baseMsg = pendingText is not null
                ? $"{personName} की आज की बाकी दवाइयाँ ({pendingToday.Count}): {pendingText}।"
                : $"{personName} की आज की सभी दवाइयाँ पूरी हो चुकी हैं (कुल {activeCount} सक्रिय दवाइयाँ)।";
            return refillText is not null ? $"{baseMsg} कम स्टॉक: {refillText}।" : baseMsg;
        }
        var enMsg = pendingText is not null
            ? $"Upcoming today for {personName} ({pendingToday.Count} due): {pendingText}."
            : $"All scheduled doses for {personName} today are completed ({activeCount} active medicines).";
        return refillText is not null ? $"{enMsg} Low stock: {refillText}." : enMsg;
    }
}
