using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using PillPal.Api.Data;
using PillPal.Api.Models;
using PillPal.Api.Services;
using Xunit;

namespace PillPal.Tests;

public sealed class Module3to5Tests : IClassFixture<WebApplicationFactory<Program>>
{
    private readonly WebApplicationFactory<Program> _factory;

    public Module3to5Tests(WebApplicationFactory<Program> factory)
    {
        var dbPath = Path.Combine(Path.GetTempPath(), $"pillpal_m35_test_{Guid.NewGuid():N}.db");
        var blobDir = Path.Combine(Path.GetTempPath(), $"pillpal_m35_blobs_{Guid.NewGuid():N}");
        _factory = factory.WithWebHostBuilder(b =>
        {
            b.UseSetting("PillPal:DatabaseConnectionString", $"Data Source={dbPath}");
            b.UseSetting("PillPal:BlobDir", blobDir);
            b.UseSetting("PillPal:ExtractionServiceUrl", "http://127.0.0.1:59999");
        });
    }

    [Fact]
    public async Task DoseActions_Refills_MissedCaregiverAlerts_AndHistoryExport()
    {
        var client = _factory.CreateClient();
        var pReg = await client.PostAsJsonAsync("/api/v1/auth/register", new
        {
            email = $"p35_{Guid.NewGuid():N}@example.com",
            full_name = "Asha Devi",
            password = "StrongPassword123",
            timezone = "Asia/Kolkata"
        });
        pReg.EnsureSuccessStatusCode();
        var pToken = (await pReg.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;

        var cReg = await client.PostAsJsonAsync("/api/v1/auth/sso/google", new
        {
            email = $"c35_{Guid.NewGuid():N}@gmail.com",
            full_name = "Priya Devi"
        });
        cReg.EnsureSuccessStatusCode();
        var cDoc = await cReg.Content.ReadFromJsonAsync<JsonElement>();
        var cToken = cDoc.GetProperty("access_token").GetString()!;
        var cUid = cDoc.GetProperty("user").GetProperty("id").GetString()!;
        var cEmail = cDoc.GetProperty("user").GetProperty("email").GetString()!;

        var pClient = _factory.CreateClient();
        pClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", pToken);
        var cClient = _factory.CreateClient();
        cClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", cToken);

        var personResp = await pClient.PostAsJsonAsync("/api/v1/persons", new { display_name = "Asha Devi", timezone = "Asia/Kolkata" });
        var personId = (await personResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;

        await pClient.PostAsJsonAsync($"/api/v1/persons/{personId}/members", new { email = cEmail, role = "caregiver", relationship_label = "daughter" });
        await pClient.PostAsJsonAsync($"/api/v1/persons/{personId}/consents", new { grantee_user_id = cUid });

        // Create active medication with quantity 6 -> 1 taken leaves 5 days remaining
        var rxResp = await pClient.PostAsJsonAsync($"/api/v1/persons/{personId}/prescriptions/manual", new
        {
            activate_immediately = true,
            medications = new[]
            {
                new { drug_name_as_written = "Metformin", strength = "500 mg", frequency = "OD", quantity = 6 }
            }
        });
        rxResp.EnsureSuccessStatusCode();
        var medId = (await rxResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("medications")[0].GetProperty("id").GetString()!;

        var doses = await pClient.GetFromJsonAsync<JsonElement[]>($"/api/v1/persons/{personId}/doses");
        Assert.NotEmpty(doses!);
        var doseId = doses![0].GetProperty("id").GetString()!;

        var actResp = await pClient.PostAsJsonAsync($"/api/v1/doses/{doseId}/action", new { action = "taken" });
        actResp.EnsureSuccessStatusCode();
        Assert.Equal("taken", (await actResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("status").GetString());

        var meds = await pClient.GetFromJsonAsync<JsonElement[]>($"/api/v1/persons/{personId}/medications");
        Assert.Equal(5, meds![0].GetProperty("quantity_remaining").GetDouble());
        Assert.Equal(5, meds![0].GetProperty("days_until_refill").GetInt32());

        // Refill adds 30 tablets -> 35 remaining
        var refResp = await pClient.PostAsJsonAsync($"/api/v1/medications/{medId}/refill", new { quantity_added = 30 });
        refResp.EnsureSuccessStatusCode();
        meds = await pClient.GetFromJsonAsync<JsonElement[]>($"/api/v1/persons/{personId}/medications");
        Assert.Equal(35, meds![0].GetProperty("quantity_remaining").GetDouble());

        // Add overdue dose and run scheduler tick -> caregiver receives privacy-safe alert
        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PillPalDbContext>();
            db.DoseEvents.Add(new DoseEvent
            {
                PersonId = personId,
                MedicationId = medId,
                PlannedAt = DateTimeOffset.UtcNow.AddHours(-2),
                Status = "pending"
            });
            await db.SaveChangesAsync();
            var scheduler = scope.ServiceProvider.GetRequiredService<DoseSchedulerService>();
            await scheduler.RunTickAsync(db);
        }

        var notifs = await cClient.GetFromJsonAsync<JsonElement[]>("/api/v1/notifications");
        Assert.NotEmpty(notifs!);
        Assert.DoesNotContain("Metformin", notifs![0].GetProperty("message").GetString()!);

        // Doctor history JSON + CSV
        var hist = await pClient.GetFromJsonAsync<JsonElement>($"/api/v1/persons/{personId}/history");
        Assert.Equal(1, hist.GetProperty("summary").GetProperty("taken").GetInt32());
        Assert.Equal(1, hist.GetProperty("summary").GetProperty("missed").GetInt32());

        var csvResp = await pClient.GetAsync($"/api/v1/persons/{personId}/history?export=csv");
        csvResp.EnsureSuccessStatusCode();
        var csv = await csvResp.Content.ReadAsStringAsync();
        Assert.Contains("Metformin", csv);
    }

    [Fact]
    public async Task SafetyGuardrails_BlockMedicalQuestionsAndEmergencies()
    {
        var client = _factory.CreateClient();
        var reg = await client.PostAsJsonAsync("/api/v1/auth/sso/apple", new { email = $"saf_{Guid.NewGuid():N}@icloud.com" });
        var token = (await reg.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        var advice = await (await client.PostAsJsonAsync("/api/v1/safety/check", new { text = "Should I double my dose?" }))
            .Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(advice.GetProperty("blocked").GetBoolean());
        Assert.Equal("medical_question", advice.GetProperty("category").GetString());

        var emerg = await (await client.PostAsJsonAsync("/api/v1/safety/check", new { text = "Severe chest pain and trouble breathing" }))
            .Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(emerg.GetProperty("blocked").GetBoolean());
        Assert.Equal("emergency", emerg.GetProperty("category").GetString());
    }

    [Fact]
    public async Task MealTimes_ScheduleAndRescheduleBeforeAndAfterFoodDoses()
    {
        var client = _factory.CreateClient();
        var reg = await client.PostAsJsonAsync("/api/v1/auth/sso/google", new { email = $"meal_{Guid.NewGuid():N}@gmail.com", full_name = "Kiran Patel" });
        reg.EnsureSuccessStatusCode();
        var token = (await reg.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        var personResp = await client.PostAsJsonAsync("/api/v1/persons", new
        {
            display_name = "Ramesh Patel",
            timezone = "UTC",
            breakfast_time = "08:30",
            lunch_time = "13:15",
            dinner_time = "20:45",
            before_food_offset_minutes = 30,
            after_food_offset_minutes = 45
        });
        personResp.EnsureSuccessStatusCode();
        var personJson = await personResp.Content.ReadFromJsonAsync<JsonElement>();
        var personId = personJson.GetProperty("id").GetString()!;
        Assert.Equal("08:30", personJson.GetProperty("breakfast_time").GetString());
        Assert.Equal(45, personJson.GetProperty("after_food_offset_minutes").GetInt32());

        var rxResp = await client.PostAsJsonAsync($"/api/v1/persons/{personId}/prescriptions/manual", new
        {
            activate_immediately = true,
            medications = new[]
            {
                new { drug_name_as_written = "Pantoprazole", strength = "40 mg", frequency = "OD", food_timing = "before_food", quantity = 30 },
                new { drug_name_as_written = "Metformin", strength = "500 mg", frequency = "1-0-1", food_timing = "after_food", quantity = 60 }
            }
        });
        rxResp.EnsureSuccessStatusCode();

        var doses = await client.GetFromJsonAsync<JsonElement[]>($"/api/v1/persons/{personId}/doses?days_ahead=2&days_back=0");
        Assert.NotEmpty(doses!);

        // Pantoprazole before breakfast: 08:30 - 30m = 08:00 UTC
        var beforeTimes = doses!.Where(d => d.GetProperty("drug_name_as_written").GetString() == "Pantoprazole")
            .Select(d => DateTimeOffset.Parse(d.GetProperty("planned_at").GetString()!).ToString("HH:mm")).Distinct().ToList();
        Assert.Contains("08:00", beforeTimes);

        // Metformin after breakfast & dinner: 08:30 + 45m = 09:15, 20:45 + 45m = 21:30
        var afterTimes = doses!.Where(d => d.GetProperty("drug_name_as_written").GetString() == "Metformin")
            .Select(d => DateTimeOffset.Parse(d.GetProperty("planned_at").GetString()!).ToString("HH:mm")).Distinct().ToList();
        Assert.Contains("09:15", afterTimes);
        Assert.Contains("21:30", afterTimes);

        // Update breakfast_time to 09:00 -> pending doses should automatically reschedule to 08:30 (before) and 09:45 (after)
        var patchResp = await client.PatchAsJsonAsync($"/api/v1/persons/{personId}", new { breakfast_time = "09:00" });
        patchResp.EnsureSuccessStatusCode();

        var updatedDoses = await client.GetFromJsonAsync<JsonElement[]>($"/api/v1/persons/{personId}/doses?days_ahead=2&days_back=0");
        var updatedBefore = updatedDoses!.Where(d => d.GetProperty("drug_name_as_written").GetString() == "Pantoprazole")
            .Select(d => DateTimeOffset.Parse(d.GetProperty("planned_at").GetString()!).ToString("HH:mm")).Distinct().ToList();
        var updatedAfter = updatedDoses!.Where(d => d.GetProperty("drug_name_as_written").GetString() == "Metformin")
            .Select(d => DateTimeOffset.Parse(d.GetProperty("planned_at").GetString()!).ToString("HH:mm")).Distinct().ToList();

        Assert.Contains("08:30", updatedBefore);
        Assert.Contains("09:45", updatedAfter);
    }

    [Fact]
    public async Task Plans_And_AppVersion_ExposeMonthlyQuarterlyAnnual_WithUnconfiguredGateway()
    {
        using var client = _factory.CreateClient();

        var versionResp = await client.GetAsync("/api/v1/app/version");
        versionResp.EnsureSuccessStatusCode();
        var versionJson = await versionResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("PillPal", versionJson.GetProperty("app_name").GetString());
        Assert.Equal("com.pillpal.familyapp", versionJson.GetProperty("package_id").GetString());

        var plansResp = await client.GetAsync("/api/v1/plans");
        plansResp.EnsureSuccessStatusCode();
        var catalog = await plansResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(catalog.GetProperty("payment_gateway_configured").GetBoolean());
        var plans = catalog.GetProperty("plans").EnumerateArray().ToList();
        Assert.Contains(plans, p => p.GetProperty("billing_cycle").GetString() == "monthly");
        Assert.Contains(plans, p => p.GetProperty("billing_cycle").GetString() == "quarterly");
        Assert.Contains(plans, p => p.GetProperty("billing_cycle").GetString() == "annual");

        var regResp = await client.PostAsJsonAsync("/api/v1/auth/sso/google", new
        {
            email = $"plan_{Guid.NewGuid():N}@gmail.com",
            full_name = "Plan User",
            timezone = "Asia/Kolkata"
        });
        regResp.EnsureSuccessStatusCode();
        var token = (await regResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        var intentResp = await client.PostAsJsonAsync("/api/v1/plans/checkout-intent", new { plan_code = "premium_annual", currency = "INR" });
        intentResp.EnsureSuccessStatusCode();
        var intentJson = await intentResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(intentJson.GetProperty("payment_gateway_configured").GetBoolean());
        Assert.Equal("payment_gateway_not_configured", intentJson.GetProperty("status").GetString());
        Assert.Equal("premium_annual", intentJson.GetProperty("plan").GetProperty("code").GetString());
    }
}
