using System.Security.Claims;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PillPal.Api.Contracts;
using PillPal.Api.Data;
using PillPal.Api.Models;
using PillPal.Api.Options;
using PillPal.Api.Services;

namespace PillPal.Api.Endpoints;

public static class Module1Endpoints
{
    private static string GetUserId(ClaimsPrincipal user) =>
        user.FindFirstValue(ClaimTypes.NameIdentifier) ?? user.FindFirstValue("sub") ?? string.Empty;

    private static UserDto ToUserDto(User u) =>
        new(u.Id, u.Email, u.FullName, u.AuthProvider, u.PreferredLanguage, u.Timezone);

    public static void MapModule1Endpoints(this WebApplication app)
    {
        var api = app.MapGroup("/api/v1");

        // --- AUTH (EMAIL + GOOGLE / MICROSOFT 365 / APPLE SSO) ---
        api.MapPost("/auth/register", async (RegisterRequest req, PillPalDbContext db, AuthTokenService tokens, CancellationToken ct) =>
        {
            var email = req.Email.Trim().ToLowerInvariant();
            if (string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(req.Password) || req.Password.Length < 6)
                return Results.BadRequest(new { detail = "Valid email and password (min 6 chars) are required." });

            if (await db.Users.AnyAsync(u => u.Email == email, ct))
                return Results.Conflict(new { detail = "An account with this email already exists." });

            var user = new User
            {
                Email = email,
                FullName = req.FullName.Trim(),
                HashedPassword = AuthTokenService.HashPassword(req.Password),
                AuthProvider = "email",
                PreferredLanguage = req.PreferredLanguage,
                Timezone = req.Timezone
            };
            db.Users.Add(user);
            CareAccessService.RecordAudit(db, null, user.Id, "user", user.Id, "register_email", new { email });
            await db.SaveChangesAsync(ct);

            return Results.Created("/api/v1/auth/me", new TokenResponse(tokens.CreateAccessToken(user.Id), "bearer", ToUserDto(user)));
        });

        api.MapPost("/auth/login", async (LoginRequest req, PillPalDbContext db, AuthTokenService tokens, CancellationToken ct) =>
        {
            var email = req.Email.Trim().ToLowerInvariant();
            var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email, ct);
            if (user is null || !AuthTokenService.VerifyPassword(req.Password, user.HashedPassword))
                return Results.Json(new { detail = "Invalid email or password." }, statusCode: 401);

            CareAccessService.RecordAudit(db, null, user.Id, "user", user.Id, "login_email");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new TokenResponse(tokens.CreateAccessToken(user.Id), "bearer", ToUserDto(user)));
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
            var escaped = System.Net.WebUtility.HtmlEncode(deepLink);
            var html = $"<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Returning to PillPal...</title></head><body style='font-family:sans-serif;text-align:center;padding:40px;'><h2>Returning to PillPal...</h2><p><a href='{escaped}'>Tap here if the app does not open automatically</a></p><script>window.location.replace({JsonSerializer.Serialize(deepLink)});</script></body></html>";
            return Results.Content(html, "text/html; charset=utf-8");
        });

        api.MapPost("/auth/sso/{provider}", async (
            string provider,
            SsoLoginRequest req,
            PillPalDbContext db,
            ExternalSsoService sso,
            AuthTokenService tokens,
            CancellationToken ct) =>
        {
            var (identity, error) = await sso.VerifyAsync(
                provider,
                req.IdToken,
                req.Email,
                req.FullName,
                ct,
                req.Code,
                req.CodeVerifier,
                req.RedirectUri,
                req.ClientId);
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

            CareAccessService.RecordAudit(db, null, user.Id, "user", user.Id, action, new { identity.Provider, identity.Email });
            await db.SaveChangesAsync(ct);

            return Results.Ok(new TokenResponse(tokens.CreateAccessToken(user.Id), "bearer", ToUserDto(user)));
        });

        api.MapPost("/auth/forgot-password", (ForgotPasswordRequest req) =>
            Results.Ok(new { message = $"If {req.Email.Trim()} is registered, password reset instructions have been queued." }));

        api.MapGet("/auth/me", async (ClaimsPrincipal principal, PillPalDbContext db, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var user = await db.Users.FirstOrDefaultAsync(u => u.Id == uid, ct);
            return user is null ? Results.Unauthorized() : Results.Ok(ToUserDto(user));
        }).RequireAuthorization();

        api.MapDelete("/auth/account", async (ClaimsPrincipal principal, PillPalDbContext db, PrivateBlobStorageService blobs, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var ownedPersons = await db.Persons.Where(p => p.OwnerUserId == uid).Include(p => p.Prescriptions).ToListAsync(ct);
            foreach (var p in ownedPersons)
            {
                foreach (var rx in p.Prescriptions)
                    if (!string.IsNullOrEmpty(rx.BlobId)) blobs.Delete(rx.BlobId);
            }
            db.Persons.RemoveRange(ownedPersons);
            var user = await db.Users.FirstOrDefaultAsync(u => u.Id == uid, ct);
            if (user is not null) db.Users.Remove(user);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization();

        // --- PATIENT PROFILES (PERSON) ---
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
                SeniorMode = req.SeniorMode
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

            return Results.Created($"/api/v1/persons/{person.Id}", new PersonDto(
                person.Id, person.OwnerUserId, person.DisplayName, person.DateOfBirth,
                person.Timezone, person.PreferredLanguage, person.VoiceRemindersEnabled, person.SeniorMode, "patient", true));
        }).RequireAuthorization();

        api.MapGet("/persons", async (ClaimsPrincipal principal, PillPalDbContext db, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var list = new List<PersonDto>();
            var seen = new HashSet<string>();

            var owned = await db.Persons.Where(p => p.OwnerUserId == uid).ToListAsync(ct);
            foreach (var p in owned)
            {
                seen.Add(p.Id);
                list.Add(new PersonDto(p.Id, p.OwnerUserId, p.DisplayName, p.DateOfBirth,
                    p.Timezone, p.PreferredLanguage, p.VoiceRemindersEnabled, p.SeniorMode, "patient", true));
            }

            var memberships = await db.CareCircleMembers.Where(m => m.UserId == uid).ToListAsync(ct);
            foreach (var m in memberships)
            {
                var circle = await db.CareCircles.FirstOrDefaultAsync(c => c.Id == m.CareCircleId, ct);
                if (circle is null || seen.Contains(circle.PatientId)) continue;
                var p = await db.Persons.FirstOrDefaultAsync(x => x.Id == circle.PatientId, ct);
                if (p is null) continue;
                var consented = m.Role == "patient" || await db.ConsentRecords.AnyAsync(
                    c => c.PatientId == p.Id && c.GranteeUserId == uid && c.Active, ct);
                if (!consented) continue;
                seen.Add(p.Id);
                list.Add(new PersonDto(p.Id, p.OwnerUserId, p.DisplayName, p.DateOfBirth,
                    p.Timezone, p.PreferredLanguage, p.VoiceRemindersEnabled, p.SeniorMode, m.Role, true));
            }
            return Results.Ok(list);
        }).RequireAuthorization();

        api.MapPatch("/persons/{personId}", async (string personId, PersonUpdateRequest req, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var (person, role, code, err) = await access.ResolveAccessAsync(db, personId, uid, requireWrite: true, ct: ct);
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

            if (req.DisplayName is not null) person.DisplayName = req.DisplayName.Trim();
            if (req.Timezone is not null) person.Timezone = req.Timezone;
            if (req.PreferredLanguage is not null) person.PreferredLanguage = req.PreferredLanguage;
            if (req.VoiceRemindersEnabled.HasValue) person.VoiceRemindersEnabled = req.VoiceRemindersEnabled.Value;
            if (req.SeniorMode.HasValue) person.SeniorMode = req.SeniorMode.Value;

            CareAccessService.RecordAudit(db, person.Id, uid, "person", person.Id, "update_person", req);
            await db.SaveChangesAsync(ct);

            return Results.Ok(new PersonDto(person.Id, person.OwnerUserId, person.DisplayName, person.DateOfBirth,
                person.Timezone, person.PreferredLanguage, person.VoiceRemindersEnabled, person.SeniorMode, role, true));
        }).RequireAuthorization();

        // --- CARE CIRCLE MEMBERS & EXPLICIT CONSENT ---
        api.MapGet("/persons/{personId}/members", async (string personId, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, CancellationToken ct) =>
        {
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, GetUserId(principal), ct: ct);
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

            var circle = await db.CareCircles.FirstOrDefaultAsync(c => c.PatientId == personId, ct);
            if (circle is null) return Results.Ok(Array.Empty<CareCircleMemberDto>());

            var members = await db.CareCircleMembers.Where(m => m.CareCircleId == circle.Id).ToListAsync(ct);
            var outList = new List<CareCircleMemberDto>();
            foreach (var m in members)
            {
                var u = await db.Users.FirstOrDefaultAsync(x => x.Id == m.UserId, ct);
                if (u is null) continue;
                var consented = m.Role == "patient" || await db.ConsentRecords.AnyAsync(
                    c => c.PatientId == personId && c.GranteeUserId == u.Id && c.Active, ct);
                outList.Add(new CareCircleMemberDto(m.Id, u.Id, u.Email, u.FullName, m.Role, m.RelationshipLabel, consented));
            }
            return Results.Ok(outList);
        }).RequireAuthorization();

        api.MapPost("/persons/{personId}/members", async (string personId, InviteMemberRequest req, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, uid, requirePatientOwner: true, ct: ct);
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

            var target = await db.Users.FirstOrDefaultAsync(u => u.Email == req.Email.Trim().ToLowerInvariant(), ct);
            if (target is null) return Results.NotFound(new { detail = "No registered PillPal user found with that email." });

            var circle = await db.CareCircles.FirstOrDefaultAsync(c => c.PatientId == personId, ct);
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
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

            var existing = await db.ConsentRecords.FirstOrDefaultAsync(
                c => c.PatientId == personId && c.GranteeUserId == req.GranteeUserId && c.Active, ct);
            if (existing is not null)
                return Results.Ok(new ConsentDto(existing.Id, existing.PatientId, existing.GranteeUserId, existing.Scope, existing.Active, existing.GrantedAt, existing.RevokedAt));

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

            return Results.Created($"/api/v1/persons/{personId}/consents",
                new ConsentDto(consent.Id, consent.PatientId, consent.GranteeUserId, consent.Scope, consent.Active, consent.GrantedAt, consent.RevokedAt));
        }).RequireAuthorization();

        api.MapPost("/persons/{personId}/consents/{granteeUserId}/revoke", async (string personId, string granteeUserId, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, uid, requirePatientOwner: true, ct: ct);
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

            var consent = await db.ConsentRecords.FirstOrDefaultAsync(
                c => c.PatientId == personId && c.GranteeUserId == granteeUserId && c.Active, ct);
            if (consent is null) return Results.NotFound(new { detail = "Active consent not found." });

            consent.Active = false;
            consent.RevokedAt = DateTimeOffset.UtcNow;
            CareAccessService.RecordAudit(db, personId, uid, "consent", consent.Id, "revoke_consent", new { granteeUserId });
            await db.SaveChangesAsync(ct);

            return Results.Ok(new ConsentDto(consent.Id, consent.PatientId, consent.GranteeUserId, consent.Scope, consent.Active, consent.GrantedAt, consent.RevokedAt));
        }).RequireAuthorization();

        api.MapGet("/persons/{personId}/audit-logs", async (string personId, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, CancellationToken ct) =>
        {
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, GetUserId(principal), ct: ct);
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);
            var logs = (await db.AuditLogs.Where(a => a.PersonId == personId).ToListAsync(ct))
                .OrderByDescending(a => a.CreatedAt)
                .Take(100)
                .Select(a => new AuditLogDto(a.Id, a.PersonId, a.ActorUserId, a.EntityType, a.EntityId, a.Action,
                    JsonSerializer.Deserialize<Dictionary<string, object>>(a.ChangesJson) ?? new(), a.CreatedAt))
                .ToList();
            return Results.Ok(logs);
        }).RequireAuthorization();
    }
}
