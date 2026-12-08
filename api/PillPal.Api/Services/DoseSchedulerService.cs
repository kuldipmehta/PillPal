using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PillPal.Api.Data;
using PillPal.Api.Models;
using PillPal.Api.Options;

namespace PillPal.Api.Services;

public sealed class DoseSchedulerService
{
    /// <summary>How many days of future dose events are kept ready (phones schedule alarms from these).</summary>
    public const int DefaultHorizonDays = 14;

    private static DateTimeOffset _lastHorizonTopUp = DateTimeOffset.MinValue;
    private static readonly object HorizonLock = new();

    private readonly PillPalOptions _options;

    public DoseSchedulerService(IOptions<PillPalOptions> options) => _options = options.Value;

    public static TimeZoneInfo ResolveTimeZone(string? tzId)
    {
        if (string.IsNullOrWhiteSpace(tzId)) return TimeZoneInfo.Utc;
        try { return TimeZoneInfo.FindSystemTimeZoneById(tzId); }
        catch { return TimeZoneInfo.Utc; }
    }

    public static async Task<HashSet<string>> ResolveCaregiverRecipientsAsync(
        PillPalDbContext db,
        Person person,
        CancellationToken ct = default)
    {
        var recipients = new HashSet<string> { person.OwnerUserId };
        var circle = await db.CareCircles.FirstOrDefaultAsync(c => c.PatientId == person.Id, ct);
        if (circle is not null)
        {
            var cgIds = await db.CareCircleMembers
                .Where(m => m.CareCircleId == circle.Id && m.Role == "caregiver")
                .Select(m => m.UserId)
                .ToListAsync(ct);
            foreach (var cgId in cgIds)
            {
                if (await db.ConsentRecords.AnyAsync(c => c.PatientId == person.Id && c.GranteeUserId == cgId && c.Active, ct))
                    recipients.Add(cgId);
            }
        }
        return recipients;
    }

    public static async Task<int> TryQueueRefillAlertAsync(
        PillPalDbContext db,
        Medication med,
        Person person,
        DateTimeOffset now,
        CancellationToken ct = default)
    {
        if (!string.Equals(med.Status, "active", StringComparison.OrdinalIgnoreCase) || med.QuantityRemaining is null)
            return 0;

        var unitsLeft = med.QuantityRemaining.Value;
        var doseUnit = Math.Max(0.25, med.DoseUnitsPerIntake);
        var daysLeft = EstimateDaysUntilRefill(med) ?? 0;
        var todayLocal = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, ResolveTimeZone(person.Timezone)).DateTime);
        var courseEndedWithStock = med.EndDate.HasValue && todayLocal > med.EndDate.Value && unitsLeft > 0;

        string tierPrefix;
        string msg;
        if (unitsLeft <= 0)
        {
            tierPrefix = "Stock finished:";
            msg = $"Stock finished: {med.DrugNameAsWritten} ({person.DisplayName}) has 0 left. Tap Refills to restock or mark completed.";
        }
        else if (courseEndedWithStock)
        {
            tierPrefix = "Course date ended";
            msg = $"Course date ended ({unitsLeft:0.##} left): {med.DrugNameAsWritten} ({person.DisplayName}) still has stock from missed doses. Refill or mark completed.";
        }
        else if (unitsLeft <= Math.Max(1.0, doseUnit))
        {
            tierPrefix = "Last dose alert:";
            msg = $"Last dose alert: {med.DrugNameAsWritten} ({person.DisplayName}) has only {unitsLeft:0.##} left. Refill soon or mark completed.";
        }
        else if (daysLeft <= 5)
        {
            tierPrefix = "Refill soon:";
            msg = $"Refill soon: {med.DrugNameAsWritten} ({person.DisplayName}) has {unitsLeft:0.##} left (~{daysLeft} day(s)).";
        }
        else
        {
            return 0;
        }

        var existingForMed = (await db.NotificationEvents
            .Where(n => n.PersonId == person.Id && n.Category == "refill_low")
            .ToListAsync(ct))
            .Where(n => n.CreatedAt >= now.AddHours(-24)
                && n.Message.StartsWith(tierPrefix, StringComparison.OrdinalIgnoreCase)
                && n.Message.Contains(med.DrugNameAsWritten, StringComparison.OrdinalIgnoreCase))
            .Any();

        if (existingForMed) return 0;

        var recipients = await ResolveCaregiverRecipientsAsync(db, person, ct);
        foreach (var rid in recipients)
        {
            db.NotificationEvents.Add(new NotificationEvent
            {
                PersonId = person.Id,
                RecipientUserId = rid,
                Channel = rid == person.OwnerUserId ? "in_app" : "push",
                Category = "refill_low",
                Message = msg
            });
        }
        return recipients.Count;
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

    public static string NormalizeMealTime(string? hhmm, string fallback)
    {
        if (!string.IsNullOrWhiteSpace(hhmm) && TimeOnly.TryParse(hhmm.Trim(), out var parsed))
            return parsed.ToString("HH:mm");
        return fallback;
    }

    /// <summary>
    /// Maps medication dose slots onto the patient's Breakfast / Lunch / Dinner times
    /// and shifts before_food / after_food doses by the configured minute offsets.
    /// </summary>
    public static List<TimeOnly> ResolveMealBasedTimes(Medication med, Person person)
    {
        var rawTimes = JsonSerializer.Deserialize<List<string>>(med.ScheduleTimesJson) ?? new() { "08:00" };
        var breakfast = TimeOnly.TryParse(person.BreakfastTime, out var b) ? b : new TimeOnly(8, 0);
        var lunch = TimeOnly.TryParse(person.LunchTime, out var l) ? l : new TimeOnly(13, 0);
        var dinner = TimeOnly.TryParse(person.DinnerTime, out var d) ? d : new TimeOnly(20, 0);

        var foodShift = med.FoodTiming switch
        {
            "before_food" => -Math.Clamp(person.BeforeFoodOffsetMinutes, 0, 180),
            "after_food" => Math.Clamp(person.AfterFoodOffsetMinutes, 0, 180),
            _ => 0,
        };

        var result = new List<TimeOnly>();
        foreach (var hhmm in rawTimes)
        {
            if (!TimeOnly.TryParse(hhmm, out var slot)) continue;
            var anchor = rawTimes.Count <= 3
                ? (slot.Hour < 11 ? breakfast : slot.Hour < 16 ? lunch : dinner)
                : slot;
            var adjusted = anchor.AddMinutes(foodShift);
            if (!result.Contains(adjusted)) result.Add(adjusted);
        }
        if (result.Count == 0) result.Add(breakfast.AddMinutes(foodShift));
        return result;
    }

    public async Task<int> GenerateDoseEventsAsync(
        PillPalDbContext db,
        Medication med,
        Person person,
        int horizonDays = DefaultHorizonDays,
        CancellationToken ct = default)
    {
        if (med.Status != "active") return 0;
        var nowUtc = DateTimeOffset.UtcNow;

        var tz = ResolveTimeZone(person.Timezone);
        var todayLocal = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, tz).DateTime);
        var startDay = med.StartDate > todayLocal ? med.StartDate : todayLocal;
        var endDay = startDay.AddDays(horizonDays - 1);
        if (med.EndDate.HasValue && med.EndDate.Value < endDay) endDay = med.EndDate.Value;

        var times = ResolveMealBasedTimes(med, person);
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

            foreach (var time in times)
            {
                var localDt = DateTime.SpecifyKind(day.ToDateTime(time), DateTimeKind.Unspecified);
                var offset = tz.GetUtcOffset(localDt);
                var plannedUtc = new DateTimeOffset(localDt, offset).ToUniversalTime();
                // Never create doses that are already in the past: they would instantly be marked "missed"
                // and trigger false caregiver alerts (e.g. activating a medicine at 3 PM created a missed 8 AM dose).
                if (plannedUtc < nowUtc) continue;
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

    public async Task ReschedulePendingDosesForMedicationAsync(
        PillPalDbContext db,
        Medication med,
        Person person,
        CancellationToken ct = default)
    {
        var now = DateTimeOffset.UtcNow;
        var pending = (await db.DoseEvents
            .Where(d => d.MedicationId == med.Id && d.Status == "pending")
            .ToListAsync(ct))
            .Where(d => d.PlannedAt >= now)
            .ToList();
        if (pending.Count > 0) db.DoseEvents.RemoveRange(pending);
        await db.SaveChangesAsync(ct);

        if (med.Status == "active")
            await GenerateDoseEventsAsync(db, med, person, ct: ct);
    }

    public async Task ReschedulePendingDosesForPersonAsync(
        PillPalDbContext db,
        Person person,
        CancellationToken ct = default)
    {
        var now = DateTimeOffset.UtcNow;
        var pending = (await db.DoseEvents
            .Where(d => d.PersonId == person.Id && d.Status == "pending")
            .ToListAsync(ct))
            .Where(d => d.PlannedAt >= now)
            .ToList();
        if (pending.Count > 0) db.DoseEvents.RemoveRange(pending);
        await db.SaveChangesAsync(ct);

        var activeMeds = await db.Medications
            .Where(m => m.PersonId == person.Id && m.Status == "active")
            .ToListAsync(ct);
        foreach (var med in activeMeds)
            await GenerateDoseEventsAsync(db, med, person, ct: ct);
    }

    /// <summary>
    /// Rolls the dose window forward for one person: previously doses were generated only once (7 days)
    /// at confirmation time, so reminders silently stopped after the first week.
    /// </summary>
    public async Task<int> EnsureDoseHorizonForPersonAsync(PillPalDbContext db, Person person, CancellationToken ct = default)
    {
        var activeMeds = await db.Medications
            .Where(m => m.PersonId == person.Id && m.Status == "active")
            .ToListAsync(ct);
        var created = 0;
        foreach (var med in activeMeds)
            created += await GenerateDoseEventsAsync(db, med, person, ct: ct);
        if (created > 0) await db.SaveChangesAsync(ct);
        return created;
    }

    /// <summary>Tops up every active medication's dose window (runs at most once per hour from the background tick).</summary>
    public async Task<int> EnsureDoseHorizonForAllAsync(PillPalDbContext db, CancellationToken ct = default)
    {
        lock (HorizonLock)
        {
            if (DateTimeOffset.UtcNow - _lastHorizonTopUp < TimeSpan.FromHours(1)) return 0;
            _lastHorizonTopUp = DateTimeOffset.UtcNow;
        }

        var personIds = await db.Medications
            .Where(m => m.Status == "active")
            .Select(m => m.PersonId)
            .Distinct()
            .ToListAsync(ct);
        var created = 0;
        foreach (var pid in personIds)
        {
            var person = await db.Persons.FirstOrDefaultAsync(p => p.Id == pid, ct);
            if (person is not null) created += await EnsureDoseHorizonForPersonAsync(db, person, ct);
        }
        return created;
    }

    public async Task<object> RunTickAsync(PillPalDbContext db, CancellationToken ct = default)
    {
        await EnsureDoseHorizonForAllAsync(db, ct);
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

        // Refill alerts (<= 5 days remaining, <= 1 dose left, 0 left, or leftover after end date)
        var activeMeds = await db.Medications.Where(m => m.Status == "active").ToListAsync(ct);
        var personCache = new Dictionary<string, Person?>();
        foreach (var med in activeMeds)
        {
            if (!personCache.TryGetValue(med.PersonId, out var person))
            {
                person = await db.Persons.FirstOrDefaultAsync(p => p.Id == med.PersonId, ct);
                personCache[med.PersonId] = person;
            }
            if (person is null) continue;
            refillAlerts += await TryQueueRefillAlertAsync(db, med, person, now, ct);
        }

        // Family Missed-Dose Digest: when >= 2 consecutive doses are missed in the last 24h, send a summary alert to owner & consented caregivers
        var digestCutoff = now.AddHours(-24);
        var digestCooldown = now.AddHours(-6);
        var recentEventsByPerson = (await db.DoseEvents
            .ToListAsync(ct))
            .Where(d => d.PlannedAt >= digestCutoff && d.PlannedAt <= now)
            .GroupBy(d => d.PersonId);

        foreach (var group in recentEventsByPerson)
        {
            var streak = 0;
            foreach (var ev in group.OrderByDescending(d => d.PlannedAt))
            {
                if (ev.Status == "missed") streak++;
                else if (ev.Status is "taken" or "skipped") break;
            }
            if (streak < 2) continue;

            var alreadySent = (await db.NotificationEvents
                .Where(n => n.PersonId == group.Key && n.Category == "missed_dose_digest")
                .ToListAsync(ct))
                .Any(n => n.CreatedAt >= digestCooldown);
            if (alreadySent) continue;

            var person = await db.Persons.FirstOrDefaultAsync(p => p.Id == group.Key, ct);
            if (person is null) continue;

            var recipients = await ResolveCaregiverRecipientsAsync(db, person, ct);
            var digestMsg = $"Family digest: {person.DisplayName} has missed {streak} consecutive scheduled doses. Please check in.";
            foreach (var rid in recipients)
            {
                db.NotificationEvents.Add(new NotificationEvent
                {
                    PersonId = person.Id,
                    RecipientUserId = rid,
                    Channel = rid == person.OwnerUserId ? "in_app" : "push",
                    Category = "missed_dose_digest",
                    Message = digestMsg
                });
                caregiverAlerts++;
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

            try
            {
                await Task.Delay(TimeSpan.FromSeconds(_options.SchedulerIntervalSeconds), stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
        }
    }
}
