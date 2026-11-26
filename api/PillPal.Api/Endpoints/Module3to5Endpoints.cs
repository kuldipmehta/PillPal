using System.Security.Claims;
using System.Text;
using Microsoft.EntityFrameworkCore;
using PillPal.Api.Contracts;
using PillPal.Api.Data;
using PillPal.Api.Models;
using PillPal.Api.Services;

namespace PillPal.Api.Endpoints;

public static class Module3to5Endpoints
{
    private static string GetUserId(ClaimsPrincipal user) =>
        user.FindFirstValue(ClaimTypes.NameIdentifier) ?? user.FindFirstValue("sub") ?? string.Empty;

    public static void MapModule3to5Endpoints(this WebApplication app)
    {
        var api = app.MapGroup("/api/v1");

        // --- MODULE 3: DOSES & ACTIONS (TAKEN / SNOOZE / SKIP) ---
        api.MapGet("/persons/{personId}/doses", async (
            string personId,
            ClaimsPrincipal principal,
            PillPalDbContext db,
            CareAccessService access,
            CancellationToken ct,
            int days_ahead = 7,
            int days_back = 1) =>
        {
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, GetUserId(principal), ct: ct);
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

            var now = DateTimeOffset.UtcNow;
            var start = now.AddDays(-Math.Clamp(days_back, 0, 90));
            var end = now.AddDays(Math.Clamp(days_ahead, 0, 30) + 1);
            var events = (await db.DoseEvents.Where(d => d.PersonId == personId).ToListAsync(ct))
                .Where(d => d.PlannedAt >= start && d.PlannedAt <= end)
                .OrderBy(d => d.PlannedAt)
                .ToList();
            var medMap = await db.Medications.Where(m => m.PersonId == personId).ToDictionaryAsync(m => m.Id, ct);

            return Results.Ok(events.Select(ev =>
            {
                medMap.TryGetValue(ev.MedicationId, out var m);
                return new DoseEventDto(ev.Id, ev.PersonId, ev.MedicationId, m?.DrugNameAsWritten, m?.Strength, m?.FoodTiming,
                    ev.PlannedAt, ev.SnoozedUntil, ev.Status, ev.ActedAt, ev.Note);
            }).ToList());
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
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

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
                        med.QuantityRemaining = Math.Max(0, med.QuantityRemaining.Value - med.DoseUnitsPerIntake);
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

            return Results.Ok(new DoseEventDto(ev.Id, ev.PersonId, ev.MedicationId, med?.DrugNameAsWritten, med?.Strength,
                med?.FoodTiming, ev.PlannedAt, ev.SnoozedUntil, ev.Status, ev.ActedAt, ev.Note));
        }).RequireAuthorization();

        // --- MODULE 4: REFILLS, APPOINTMENTS & PRIVACY-SAFE ALERTS ---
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
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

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
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

            var list = (await db.AppointmentsAndTests.Where(a => a.PersonId == personId).ToListAsync(ct))
                .OrderBy(a => a.ScheduledAt)
                .Select(a => new AppointmentDto(a.Id, a.PersonId, a.PrescriptionId, a.Kind, a.Title,
                    a.ScheduledAt, a.Location, a.Notes, a.SourceSnippet, a.Status))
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
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

            var appt = new AppointmentOrTest
            {
                PersonId = personId,
                Kind = req.Kind == "lab_test" ? "lab_test" : "doctor_visit",
                Title = req.Title.Trim(),
                ScheduledAt = req.ScheduledAt,
                Location = req.Location,
                Notes = req.Notes,
                Status = "upcoming"
            };
            db.AppointmentsAndTests.Add(appt);
            CareAccessService.RecordAudit(db, personId, uid, "appointment", appt.Id, "create_appointment",
                new { appt.Title, appt.Kind });
            await db.SaveChangesAsync(ct);

            return Results.Created($"/api/v1/persons/{personId}/appointments",
                new AppointmentDto(appt.Id, appt.PersonId, appt.PrescriptionId, appt.Kind, appt.Title,
                    appt.ScheduledAt, appt.Location, appt.Notes, appt.SourceSnippet, appt.Status));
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
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

            if (req.Status is not null) appt.Status = req.Status;
            if (req.ScheduledAt.HasValue) appt.ScheduledAt = req.ScheduledAt.Value;
            if (req.Location is not null) appt.Location = req.Location;
            if (req.Notes is not null) appt.Notes = req.Notes;
            await db.SaveChangesAsync(ct);

            return Results.Ok(new AppointmentDto(appt.Id, appt.PersonId, appt.PrescriptionId, appt.Kind, appt.Title,
                appt.ScheduledAt, appt.Location, appt.Notes, appt.SourceSnippet, appt.Status));
        }).RequireAuthorization();

        api.MapGet("/notifications", async (ClaimsPrincipal principal, PillPalDbContext db, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var list = (await db.NotificationEvents.Where(n => n.RecipientUserId == uid).ToListAsync(ct))
                .OrderByDescending(n => n.CreatedAt)
                .Take(50)
                .Select(n => new NotificationDto(n.Id, n.PersonId, n.Channel, n.Category, n.Message, n.Read, n.CreatedAt))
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
            return Results.Ok(new NotificationDto(notif.Id, notif.PersonId, notif.Channel, notif.Category, notif.Message, notif.Read, notif.CreatedAt));
        }).RequireAuthorization();

        api.MapPost("/scheduler/tick", async (PillPalDbContext db, DoseSchedulerService scheduler, CancellationToken ct) =>
            Results.Ok(await scheduler.RunTickAsync(db, ct))).RequireAuthorization();

        // --- MODULE 5: DOCTOR VISIT HISTORY & SAFETY GUARDRAILS ---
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
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

            var cutoff = DateTimeOffset.UtcNow.AddDays(-Math.Clamp(days, 1, 365));
            var events = (await db.DoseEvents.Where(d => d.PersonId == personId).ToListAsync(ct))
                .Where(d => d.PlannedAt >= cutoff)
                .OrderByDescending(d => d.PlannedAt)
                .ToList();
            var medMap = await db.Medications.Where(m => m.PersonId == personId).ToDictionaryAsync(m => m.Id, ct);

            var dtos = events.Select(e =>
            {
                medMap.TryGetValue(e.MedicationId, out var m);
                return new DoseEventDto(e.Id, e.PersonId, e.MedicationId, m?.DrugNameAsWritten, m?.Strength, m?.FoodTiming,
                    e.PlannedAt, e.SnoozedUntil, e.Status, e.ActedAt, e.Note);
            }).ToList();

            if (string.Equals(export, "csv", StringComparison.OrdinalIgnoreCase))
            {
                var sb = new StringBuilder();
                sb.AppendLine("Planned Time (UTC),Medicine,Strength,Status,Acted At (UTC),Note");
                foreach (var item in dtos)
                    sb.AppendLine($"\"{item.PlannedAt:O}\",\"{item.DrugNameAsWritten}\",\"{item.Strength}\",\"{item.Status}\",\"{item.ActedAt:O}\",\"{item.Note}\"");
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
                dtos));
        }).RequireAuthorization();

        api.MapPost("/safety/check", (SafetyCheckRequest req) =>
            Results.Ok(SafetyGuardrailService.Evaluate(req.Text))).RequireAuthorization();
    }
}
