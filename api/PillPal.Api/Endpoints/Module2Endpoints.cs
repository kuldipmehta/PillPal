using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.EntityFrameworkCore;
using PillPal.Api.Contracts;
using PillPal.Api.Data;
using PillPal.Api.Models;
using PillPal.Api.Services;

namespace PillPal.Api.Endpoints;

public static class Module2Endpoints
{
    private static string GetUserId(ClaimsPrincipal user) =>
        user.FindFirstValue(ClaimTypes.NameIdentifier) ?? user.FindFirstValue("sub") ?? string.Empty;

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
        DoseSchedulerService.EstimateDaysUntilRefill(m));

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

    public static void MapModule2Endpoints(this WebApplication app)
    {
        var api = app.MapGroup("/api/v1");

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
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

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
                    return Results.Json(new { detail = "Prescription file exceeds 10 MB limit" }, statusCode: 413);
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
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

            var rx = new Prescription
            {
                PersonId = person.Id,
                UploadedByUserId = uid,
                SourceType = "manual",
                DoctorName = req.DoctorName,
                PrescriptionDate = req.PrescriptionDate,
                ExtractionProvider = "manual",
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
                    FieldOriginsJson = JsonSerializer.Serialize(origins),
                    ValidationFlagsJson = JsonSerializer.Serialize(flags),
                    Confidence = 1.0,
                    NeedsConfirmation = !req.ActivateImmediately,
                    Status = req.ActivateImmediately ? "active" : "draft",
                    EndDate = mIn.DurationDays.HasValue ? DateOnly.FromDateTime(DateTime.UtcNow.AddDays(mIn.DurationDays.Value)) : null
                };
                rx.Medications.Add(med);
                if (req.ActivateImmediately)
                {
                    await db.SaveChangesAsync(ct);
                    await scheduler.GenerateDoseEventsAsync(db, med, person, ct: ct);
                }
            }

            CareAccessService.RecordAudit(db, person.Id, uid, "prescription", rx.Id, "manual_create",
                new { req.ActivateImmediately, med_count = rx.Medications.Count });
            await db.SaveChangesAsync(ct);

            return Results.Created($"/api/v1/prescriptions/{rx.Id}", ToRxDto(rx, blobs));
        }).RequireAuthorization();

        api.MapGet("/persons/{personId}/prescriptions", async (string personId, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, PrivateBlobStorageService blobs, CancellationToken ct) =>
        {
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, GetUserId(principal), ct: ct);
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

            var list = (await db.Prescriptions
                .Where(r => r.PersonId == personId)
                .Include(r => r.Medications)
                .ToListAsync(ct))
                .OrderByDescending(r => r.CreatedAt);
            return Results.Ok(list.Select(r => ToRxDto(r, blobs)).ToList());
        }).RequireAuthorization();

        api.MapGet("/persons/{personId}/medications", async (string personId, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, CancellationToken ct) =>
        {
            var (person, _, code, err) = await access.ResolveAccessAsync(db, personId, GetUserId(principal), ct: ct);
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

            var meds = (await db.Medications.Where(m => m.PersonId == personId).ToListAsync(ct))
                .OrderByDescending(m => m.CreatedAt);
            return Results.Ok(meds.Select(ToMedDto).ToList());
        }).RequireAuthorization();

        api.MapPatch("/medications/{medId}", async (string medId, MedicationUpdateRequest req, ClaimsPrincipal principal, PillPalDbContext db, CareAccessService access, DoseSchedulerService scheduler, CancellationToken ct) =>
        {
            var uid = GetUserId(principal);
            var med = await db.Medications.FirstOrDefaultAsync(m => m.Id == medId, ct);
            if (med is null) return Results.NotFound(new { detail = "Medication not found" });

            var (person, _, code, err) = await access.ResolveAccessAsync(db, med.PersonId, uid, requireWrite: true, ct: ct);
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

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

            med.Version += 1;
            med.UpdatedAt = DateTimeOffset.UtcNow;
            med.FieldOriginsJson = JsonSerializer.Serialize(origins);

            var times = JsonSerializer.Deserialize<List<string>>(med.ScheduleTimesJson) ?? new() { "08:00" };
            var rxText = med.PrescriptionId is not null
                ? await db.Prescriptions.Where(r => r.Id == med.PrescriptionId).Select(r => r.RawOcrText).FirstOrDefaultAsync(ct)
                : null;
            var (flags, _) = MedicationRuleValidator.ValidateAndGround(
                med.DrugNameAsWritten, med.Strength, med.Frequency, times, med.DurationDays, med.Quantity,
                snippets, origins, med.Confidence, rxText);
            med.ValidationFlagsJson = JsonSerializer.Serialize(flags);

            if (med.Status == "active")
                await scheduler.GenerateDoseEventsAsync(db, med, person, ct: ct);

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
            if (person is null) return Results.Json(new { detail = err }, statusCode: code);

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
            if (!ok) return Results.Json(new { detail = reason }, statusCode: 403);
            var data = await blobs.ReadAsync(blobId, ct);
            if (data is null) return Results.NotFound();
            var provider = new FileExtensionContentTypeProvider();
            if (!provider.TryGetContentType(blobId, out var contentType)) contentType = "application/octet-stream";
            return Results.File(data, contentType);
        });
    }
}
