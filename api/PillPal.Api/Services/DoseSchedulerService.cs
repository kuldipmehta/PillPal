using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PillPal.Api.Data;
using PillPal.Api.Models;
using PillPal.Api.Options;

namespace PillPal.Api.Services;

public sealed class DoseSchedulerService
{
    private readonly PillPalOptions _options;

    public DoseSchedulerService(IOptions<PillPalOptions> options) => _options = options.Value;

    public static TimeZoneInfo ResolveTimeZone(string? tzId)
    {
        if (string.IsNullOrWhiteSpace(tzId)) return TimeZoneInfo.Utc;
        try { return TimeZoneInfo.FindSystemTimeZoneById(tzId); }
        catch { return TimeZoneInfo.Utc; }
    }

    public static int? EstimateDaysUntilRefill(Medication med)
    {
        if (med.QuantityRemaining is null) return null;
        if (med.QuantityRemaining <= 0) return 0;
        var times = JsonSerializer.Deserialize<List<string>>(med.ScheduleTimesJson) ?? new() { "08:00" };
        var daily = Math.Max(1, times.Count) * Math.Max(0.25, med.DoseUnitsPerIntake);
        if (string.Equals(med.Frequency, "WEEKLY", StringComparison.OrdinalIgnoreCase))
            daily = Math.Max(0.1, med.DoseUnitsPerIntake / 7.0);
        return (int)Math.Floor(med.QuantityRemaining.Value / daily);
    }

    public async Task<int> GenerateDoseEventsAsync(
        PillPalDbContext db,
        Medication med,
        Person person,
        int horizonDays = 7,
        CancellationToken ct = default)
    {
        if (med.Status != "active") return 0;

        var tz = ResolveTimeZone(person.Timezone);
        var todayLocal = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, tz).DateTime);
        var startDay = med.StartDate > todayLocal ? med.StartDate : todayLocal;
        var endDay = startDay.AddDays(horizonDays - 1);
        if (med.EndDate.HasValue && med.EndDate.Value < endDay) endDay = med.EndDate.Value;

        var times = JsonSerializer.Deserialize<List<string>>(med.ScheduleTimesJson) ?? new() { "08:00" };
        var existing = (await db.DoseEvents
            .Where(d => d.MedicationId == med.Id)
            .Select(d => d.PlannedAt)
            .ToListAsync(ct)).ToHashSet();

        var created = 0;
        for (var day = startDay; day <= endDay; day = day.AddDays(1))
        {
            if (string.Equals(med.Frequency, "WEEKLY", StringComparison.OrdinalIgnoreCase) &&
                (day.DayNumber - med.StartDate.DayNumber) % 7 != 0)
                continue;

            foreach (var hhmm in times)
            {
                if (!TimeOnly.TryParse(hhmm, out var time)) continue;
                var localDt = DateTime.SpecifyKind(day.ToDateTime(time), DateTimeKind.Unspecified);
                var offset = tz.GetUtcOffset(localDt);
                var plannedUtc = new DateTimeOffset(localDt, offset).ToUniversalTime();
                if (existing.Contains(plannedUtc)) continue;

                db.DoseEvents.Add(new DoseEvent
                {
                    PersonId = person.Id,
                    MedicationId = med.Id,
                    PlannedAt = plannedUtc,
                    Status = "pending"
                });
                created++;
            }
        }
        return created;
    }

    public async Task<object> RunTickAsync(PillPalDbContext db, CancellationToken ct = default)
    {
        var now = DateTimeOffset.UtcNow;
        var graceCutoff = now.AddMinutes(-_options.MissedGraceMinutes);
        var missedMarked = 0;
        var caregiverAlerts = 0;
        var remindersSent = 0;
        var refillAlerts = 0;

        var openEvents = await db.DoseEvents
            .Where(d => d.Status == "pending" || d.Status == "snoozed")
            .ToListAsync(ct);

        foreach (var ev in openEvents)
        {
            var dueAt = ev.SnoozedUntil ?? ev.PlannedAt;
            var person = await db.Persons.FirstOrDefaultAsync(p => p.Id == ev.PersonId, ct);
            if (person is null) continue;

            if (dueAt <= graceCutoff)
            {
                ev.Status = "missed";
                missedMarked++;

                if (!ev.CaregiverAlertSent)
                {
                    var circle = await db.CareCircles.FirstOrDefaultAsync(c => c.PatientId == person.Id, ct);
                    if (circle is not null)
                    {
                        var caregivers = await db.CareCircleMembers
                            .Where(m => m.CareCircleId == circle.Id && m.Role == "caregiver")
                            .ToListAsync(ct);

                        foreach (var cg in caregivers)
                        {
                            var consented = await db.ConsentRecords.AnyAsync(
                                c => c.PatientId == person.Id && c.GranteeUserId == cg.UserId && c.Active, ct);
                            if (!consented) continue;

                            db.NotificationEvents.Add(new NotificationEvent
                            {
                                PersonId = person.Id,
                                RecipientUserId = cg.UserId,
                                Channel = "push",
                                Category = "missed_dose_caregiver",
                                Message = $"Missed dose check-in: {person.DisplayName} has an unlogged scheduled dose."
                            });
                            caregiverAlerts++;
                        }
                    }
                    ev.CaregiverAlertSent = true;
                }
            }
            else if (dueAt <= now)
            {
                var tz = ResolveTimeZone(person.Timezone);
                var localStr = TimeZoneInfo.ConvertTime(dueAt, tz).ToString("h:mm tt");
                var msg = $"Time for your {localStr} medicines.";
                var recent = (await db.NotificationEvents
                    .Where(n => n.PersonId == person.Id && n.RecipientUserId == person.OwnerUserId && n.Category == "dose_reminder" && n.Message == msg)
                    .ToListAsync(ct))
                    .Any(n => n.CreatedAt >= now.AddMinutes(-30));

                if (!recent)
                {
                    db.NotificationEvents.Add(new NotificationEvent
                    {
                        PersonId = person.Id,
                        RecipientUserId = person.OwnerUserId,
                        Channel = "local_alarm",
                        Category = "dose_reminder",
                        Message = msg
                    });
                    remindersSent++;
                }
            }
        }

        // Refill alerts (<= 5 days remaining, privacy-safe generic wording)
        var activeMeds = await db.Medications.Where(m => m.Status == "active").ToListAsync(ct);
        foreach (var med in activeMeds)
        {
            var daysLeft = EstimateDaysUntilRefill(med);
            if (daysLeft is null || daysLeft > 5) continue;
            var person = await db.Persons.FirstOrDefaultAsync(p => p.Id == med.PersonId, ct);
            if (person is null) continue;

            var genericMsg = $"Refill check: a medicine in {person.DisplayName}'s routine runs out in {daysLeft} day(s).";
            var recent = (await db.NotificationEvents
                .Where(n => n.PersonId == person.Id && n.Category == "refill_low" && n.Message == genericMsg)
                .ToListAsync(ct))
                .Any(n => n.CreatedAt >= now.AddHours(-24));

            if (!recent)
            {
                db.NotificationEvents.Add(new NotificationEvent
                {
                    PersonId = person.Id,
                    RecipientUserId = person.OwnerUserId,
                    Channel = "in_app",
                    Category = "refill_low",
                    Message = genericMsg
                });
                refillAlerts++;
            }
        }

        await db.SaveChangesAsync(ct);
        return new
        {
            reminders_sent = remindersSent,
            missed_marked = missedMarked,
            caregiver_alerts = caregiverAlerts,
            refill_alerts = refillAlerts
        };
    }
}

public sealed class DoseSchedulerHostedService : BackgroundService
{
    private readonly IServiceScopeFactory _scopeFactory;
    private readonly PillPalOptions _options;

    public DoseSchedulerHostedService(IServiceScopeFactory scopeFactory, IOptions<PillPalOptions> options)
    {
        _scopeFactory = scopeFactory;
        _options = options.Value;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = _scopeFactory.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<PillPalDbContext>();
                var scheduler = scope.ServiceProvider.GetRequiredService<DoseSchedulerService>();
                await scheduler.RunTickAsync(db, stoppingToken);
            }
            catch
            {
                // Keep hosted scheduler loop resilient
            }

            await Task.Delay(TimeSpan.FromSeconds(_options.SchedulerIntervalSeconds), stoppingToken);
        }
    }
}
