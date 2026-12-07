using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using PillPal.Api.Services;
using Xunit;

namespace PillPal.Tests;

public sealed class Module1Tests : IClassFixture<WebApplicationFactory<Program>>
{
    private readonly WebApplicationFactory<Program> _factory;

    public Module1Tests(WebApplicationFactory<Program> factory)
    {
        var dbPath = Path.Combine(Path.GetTempPath(), $"pillpal_m1_test_{Guid.NewGuid():N}.db");
        _factory = factory.WithWebHostBuilder(b =>
            b.UseSetting("PillPal:DatabaseConnectionString", $"Data Source={dbPath}"));
    }

    [Fact]
    public async Task SsoLogin_SupportsGoogleMicrosoftAndApple()
    {
        var client = _factory.CreateClient();

        foreach (var provider in new[] { "google", "microsoft", "apple" })
        {
            var resp = await client.PostAsJsonAsync($"/api/v1/auth/sso/{provider}", new
            {
                email = $"priya.{provider}.{Guid.NewGuid():N}@example.com",
                full_name = $"Priya ({provider})",
                preferred_language = "en",
                timezone = "Asia/Kolkata"
            });
            resp.EnsureSuccessStatusCode();
            var doc = await resp.Content.ReadFromJsonAsync<JsonElement>();
            Assert.False(string.IsNullOrWhiteSpace(doc.GetProperty("access_token").GetString()));
            Assert.Equal(provider, doc.GetProperty("user").GetProperty("auth_provider").GetString());
        }
    }

    [Fact]
    public async Task CareCircleConsent_GatesAccessAndEnforcesViewerReadOnly()
    {
        var client = _factory.CreateClient();

        var pReg = await client.PostAsJsonAsync("/api/v1/auth/register", new
        {
            email = $"parent_{Guid.NewGuid():N}@example.com",
            full_name = "Asha Devi",
            password = "StrongPassword123"
        });
        pReg.EnsureSuccessStatusCode();
        var pToken = (await pReg.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;

        var cReg = await client.PostAsJsonAsync("/api/v1/auth/sso/google", new
        {
            email = $"child_{Guid.NewGuid():N}@gmail.com",
            full_name = "Priya Devi"
        });
        cReg.EnsureSuccessStatusCode();
        var cDoc = await cReg.Content.ReadFromJsonAsync<JsonElement>();
        var cToken = cDoc.GetProperty("access_token").GetString()!;
        var cUserId = cDoc.GetProperty("user").GetProperty("id").GetString()!;
        var cEmail = cDoc.GetProperty("user").GetProperty("email").GetString()!;

        var vReg = await client.PostAsJsonAsync("/api/v1/auth/sso/microsoft", new
        {
            email = $"viewer_{Guid.NewGuid():N}@outlook.com",
            full_name = "Uncle Raj"
        });
        vReg.EnsureSuccessStatusCode();
        var vDoc = await vReg.Content.ReadFromJsonAsync<JsonElement>();
        var vToken = vDoc.GetProperty("access_token").GetString()!;
        var vUserId = vDoc.GetProperty("user").GetProperty("id").GetString()!;
        var vEmail = vDoc.GetProperty("user").GetProperty("email").GetString()!;

        var pClient = _factory.CreateClient();
        pClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", pToken);
        var cClient = _factory.CreateClient();
        cClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", cToken);
        var vClient = _factory.CreateClient();
        vClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", vToken);

        var personResp = await pClient.PostAsJsonAsync("/api/v1/persons", new { display_name = "Asha Devi", senior_mode = true });
        personResp.EnsureSuccessStatusCode();
        var personId = (await personResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;

        // Invite caregiver and viewer
        (await pClient.PostAsJsonAsync($"/api/v1/persons/{personId}/members", new { email = cEmail, role = "caregiver", relationship_label = "daughter" })).EnsureSuccessStatusCode();
        (await pClient.PostAsJsonAsync($"/api/v1/persons/{personId}/members", new { email = vEmail, role = "viewer", relationship_label = "brother" })).EnsureSuccessStatusCode();

        // Blocked before consent
        Assert.Equal(HttpStatusCode.Forbidden, (await cClient.GetAsync($"/api/v1/persons/{personId}/members")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await vClient.GetAsync($"/api/v1/persons/{personId}/members")).StatusCode);

        // Grant consent
        (await pClient.PostAsJsonAsync($"/api/v1/persons/{personId}/consents", new { grantee_user_id = cUserId })).EnsureSuccessStatusCode();
        (await pClient.PostAsJsonAsync($"/api/v1/persons/{personId}/consents", new { grantee_user_id = vUserId })).EnsureSuccessStatusCode();

        Assert.Equal(HttpStatusCode.OK, (await cClient.GetAsync($"/api/v1/persons/{personId}/members")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await vClient.GetAsync($"/api/v1/persons/{personId}/members")).StatusCode);

        // Viewer cannot edit patient profile (403), Caregiver can (200)
        Assert.Equal(HttpStatusCode.Forbidden, (await vClient.PatchAsJsonAsync($"/api/v1/persons/{personId}", new { senior_mode = false })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await cClient.PatchAsJsonAsync($"/api/v1/persons/{personId}", new { senior_mode = true })).StatusCode);

        // Revoke caregiver consent -> immediately blocked (403)
        (await pClient.PostAsync($"/api/v1/persons/{personId}/consents/{cUserId}/revoke", null)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Forbidden, (await cClient.GetAsync($"/api/v1/persons/{personId}/members")).StatusCode);

        // Audit logs recorded
        var logs = await pClient.GetFromJsonAsync<JsonElement[]>($"/api/v1/persons/{personId}/audit-logs");
        Assert.NotEmpty(logs!);
    }

    [Fact]
    public async Task PasswordReset_EmailLinkCreatesSingleUseTokenAndUpdatesPassword()
    {
        var capture = new CapturingResetEmailSender();
        var customFactory = _factory.WithWebHostBuilder(b => b.ConfigureServices(services =>
        {
            services.RemoveAll<IPasswordResetEmailSender>();
            services.AddSingleton<IPasswordResetEmailSender>(capture);
        }));
        var client = customFactory.CreateClient();

        var email = $"reset_{Guid.NewGuid():N}@gmail.com";
        var registerResp = await client.PostAsJsonAsync("/api/v1/auth/register", new
        {
            email,
            full_name = "Ramesh Patel",
            password = "OldPassword123"
        });
        registerResp.EnsureSuccessStatusCode();
        var verifyTok = Uri.UnescapeDataString(capture.LastVerifyUrl!.Split("verify_token=", 2)[1]);
        (await client.PostAsJsonAsync("/api/v1/auth/verify-email", new { token = verifyTok })).EnsureSuccessStatusCode();

        // Request reset link -> email sender captures reset URL with single-use token
        var forgotResp = await client.PostAsJsonAsync("/api/v1/auth/forgot-password", new
        {
            email,
            app_base_url = "https://web-production-5430aa28.up.railway.app"
        });
        forgotResp.EnsureSuccessStatusCode();
        Assert.NotNull(capture.LastResetUrl);
        Assert.Contains("reset_token=", capture.LastResetUrl);
        var token = Uri.UnescapeDataString(capture.LastResetUrl!.Split("reset_token=", 2)[1]);

        // Mismatched confirm_password is rejected cleanly
        var mismatchResp = await client.PostAsJsonAsync("/api/v1/auth/reset-password", new
        {
            token,
            new_password = "NewPassword999",
            confirm_password = "DifferentPassword"
        });
        Assert.Equal(HttpStatusCode.BadRequest, mismatchResp.StatusCode);

        // Matching password resets cleanly
        var resetResp = await client.PostAsJsonAsync("/api/v1/auth/reset-password", new
        {
            token,
            new_password = "NewPassword999",
            confirm_password = "NewPassword999"
        });
        resetResp.EnsureSuccessStatusCode();

        // Reusing the same reset link token is blocked
        var reuseResp = await client.PostAsJsonAsync("/api/v1/auth/reset-password", new
        {
            token,
            new_password = "AnotherPassword1",
            confirm_password = "AnotherPassword1"
        });
        Assert.Equal(HttpStatusCode.BadRequest, reuseResp.StatusCode);

        // Old password rejected, new password succeeds
        var oldLogin = await client.PostAsJsonAsync("/api/v1/auth/login", new { email, password = "OldPassword123" });
        Assert.Equal(HttpStatusCode.Unauthorized, oldLogin.StatusCode);

        var newLogin = await client.PostAsJsonAsync("/api/v1/auth/login", new { email, password = "NewPassword999" });
        newLogin.EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task EmailVerification_BlocksLoginUntilVerified_AndAllowsProfileUpdate()
    {
        var capture = new CapturingResetEmailSender();
        var customFactory = _factory.WithWebHostBuilder(b => b.ConfigureServices(services =>
        {
            services.RemoveAll<IPasswordResetEmailSender>();
            services.AddSingleton<IPasswordResetEmailSender>(capture);
        }));
        var client = customFactory.CreateClient();

        var email = $"verify_{Guid.NewGuid():N}@gmail.com";
        var regResp = await client.PostAsJsonAsync("/api/v1/auth/register", new
        {
            email,
            full_name = "Kavita Shah",
            password = "StrongPassword123",
            app_base_url = "https://web-production-5430aa28.up.railway.app"
        });
        regResp.EnsureSuccessStatusCode();
        var regDoc = await regResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(regDoc.GetProperty("requires_verification").GetBoolean());
        Assert.Equal(JsonValueKind.Null, regDoc.GetProperty("access_token").ValueKind);
        Assert.NotNull(capture.LastVerifyUrl);
        Assert.Contains("verify_token=", capture.LastVerifyUrl);

        // Login before clicking verification link -> 403 Forbidden
        var blockedLogin = await client.PostAsJsonAsync("/api/v1/auth/login", new { email, password = "StrongPassword123" });
        Assert.Equal(HttpStatusCode.Forbidden, blockedLogin.StatusCode);

        // Verify email via token -> activates account and returns access token
        var token = Uri.UnescapeDataString(capture.LastVerifyUrl!.Split("verify_token=", 2)[1]);
        var verifyResp = await client.PostAsJsonAsync("/api/v1/auth/verify-email", new { token });
        verifyResp.EnsureSuccessStatusCode();
        var verifyDoc = await verifyResp.Content.ReadFromJsonAsync<JsonElement>();
        var accessToken = verifyDoc.GetProperty("access_token").GetString()!;
        Assert.False(string.IsNullOrWhiteSpace(accessToken));
        Assert.True(verifyDoc.GetProperty("user").GetProperty("email_verified").GetBoolean());

        // Login after verification succeeds
        var okLogin = await client.PostAsJsonAsync("/api/v1/auth/login", new { email, password = "StrongPassword123" });
        okLogin.EnsureSuccessStatusCode();

        // Update user profile picture and personal details
        var authed = customFactory.CreateClient();
        authed.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        var tinyPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
        var patchResp = await authed.PatchAsJsonAsync("/api/v1/auth/me", new
        {
            full_name = "Kavita R. Shah",
            phone_number = "+91 98765 43210",
            date_of_birth = "1986-05-14",
            gender = "female",
            blood_group = "B+",
            city = "Ahmedabad",
            emergency_contact_name = "Rohan Shah",
            emergency_contact_phone = "+91 98250 11223",
            avatar_url = tinyPng
        });
        patchResp.EnsureSuccessStatusCode();
        var updated = await patchResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Kavita R. Shah", updated.GetProperty("full_name").GetString());
        Assert.Equal("+91 98765 43210", updated.GetProperty("phone_number").GetString());
        Assert.Equal("B+", updated.GetProperty("blood_group").GetString());
        Assert.Equal("Ahmedabad", updated.GetProperty("city").GetString());
        Assert.Equal(tinyPng, updated.GetProperty("avatar_url").GetString());
    }

    [Fact]
    public async Task AssistantChat_DraftsGujaratiMedicineWithoutFillingStock_UntilConfirmed_AndEnforcesSafety()
    {
        var regClient = _factory.CreateClient();
        var regResp = await regClient.PostAsJsonAsync("/api/v1/auth/sso/google", new
        {
            email = $"assistant_{Guid.NewGuid():N}@gmail.com",
            full_name = "Assistant Tester",
            preferred_language = "gu",
            timezone = "Asia/Kolkata"
        });
        regResp.EnsureSuccessStatusCode();
        var regToken = (await regResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;

        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", regToken);
        var personResp = await client.PostAsJsonAsync("/api/v1/persons", new { display_name = "Assistant Tester", preferred_language = "gu", timezone = "Asia/Kolkata" });
        personResp.EnsureSuccessStatusCode();
        var personId = (await personResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;

        // 1. Medical advice questions are blocked deterministically by SafetyGuardrailService
        var unsafeResp = await client.PostAsJsonAsync($"/api/v1/persons/{personId}/assistant/chat", new
        {
            message = "Should I double my dose?",
            language = "en"
        });
        unsafeResp.EnsureSuccessStatusCode();
        var unsafeDoc = await unsafeResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(unsafeDoc.GetProperty("blocked").GetBoolean());
        Assert.Equal("safety_blocked", unsafeDoc.GetProperty("intent").GetString());

        // 2. Spoken Gujarati medicine entry returns preview draft ONLY — stock remains empty until user confirms
        var chatResp = await client.PostAsJsonAsync($"/api/v1/persons/{personId}/assistant/chat", new
        {
            message = "સવારે જમ્યા પહેલા પૅન-ડી ૪૦ ૧૫ દિવસ માટે ઉમેરો",
            language = "gu"
        });
        chatResp.EnsureSuccessStatusCode();
        var chatDoc = await chatResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(chatDoc.GetProperty("blocked").GetBoolean());
        Assert.True(chatDoc.GetProperty("needs_user_confirmation").GetBoolean());
        Assert.Equal("add_medication", chatDoc.GetProperty("intent").GetString());
        var firstDraft = chatDoc.GetProperty("medications")[0];
        Assert.Equal("40 mg", firstDraft.GetProperty("strength").GetString());
        Assert.Equal("before_food", firstDraft.GetProperty("food_timing").GetString());
        Assert.Equal(15, firstDraft.GetProperty("duration_days").GetInt32());
        Assert.Equal(15, firstDraft.GetProperty("quantity").GetDouble());

        // Verify zero medications exist in DB before user confirms
        var medsBefore = await client.GetFromJsonAsync<List<JsonElement>>($"/api/v1/persons/{personId}/medications");
        Assert.Empty(medsBefore!);

        // 3. After user confirms, manual endpoint fills stock and creates active schedule
        var confirmResp = await client.PostAsJsonAsync($"/api/v1/persons/{personId}/prescriptions/manual", new
        {
            medications = new[]
            {
                new
                {
                    drug_name_as_written = "Pan-D",
                    strength = "40 mg",
                    form = "tablet",
                    frequency = "1-0-0",
                    schedule_times = new[] { "08:00" },
                    food_timing = "before_food",
                    duration_days = 15,
                    quantity = 15.0,
                    dose_units_per_intake = 1.0
                }
            },
            activate_immediately = true,
            extraction_provider = "voice_chat_confirmed"
        });
        confirmResp.EnsureSuccessStatusCode();

        var medsAfter = await client.GetFromJsonAsync<List<JsonElement>>($"/api/v1/persons/{personId}/medications");
        Assert.Single(medsAfter!);
        Assert.Equal(15.0, medsAfter![0].GetProperty("quantity_remaining").GetDouble());

        // 4. Routine question answers from saved schedule
        var qResp = await client.PostAsJsonAsync($"/api/v1/persons/{personId}/assistant/chat", new
        {
            message = "What medicines do I take tonight?",
            language = "en"
        });
        qResp.EnsureSuccessStatusCode();
        var qDoc = await qResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("routine_question", qDoc.GetProperty("intent").GetString());
        Assert.False(qDoc.GetProperty("blocked").GetBoolean());
    }

    [Fact]
    public async Task AssistantPhoto_CreatesDraftWithTranslatedSummary_FillsStockOnlyAfterConfirm_AndCleansUpAbandonedDraft()
    {
        var regClient = _factory.CreateClient();
        var regResp = await regClient.PostAsJsonAsync("/api/v1/auth/sso/google", new
        {
            email = $"phototest_{Guid.NewGuid():N}@gmail.com",
            full_name = "Photo Translator",
            preferred_language = "gu",
            timezone = "Asia/Kolkata"
        });
        regResp.EnsureSuccessStatusCode();
        var regToken = (await regResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;

        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", regToken);
        var personResp = await client.PostAsJsonAsync("/api/v1/persons", new { display_name = "Photo Translator", preferred_language = "gu", timezone = "Asia/Kolkata" });
        personResp.EnsureSuccessStatusCode();
        var personId = (await personResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;

        // 1. Upload Rx text file in Chat as photo draft and translate to Gujarati
        using var form = new MultipartFormDataContent();
        var rxContent = new ByteArrayContent(System.Text.Encoding.UTF8.GetBytes("Dr. R. Mehta\n1) Tab. Pantocid 40 mg OD before breakfast x 15 days"));
        rxContent.Headers.ContentType = new MediaTypeHeaderValue("text/plain");
        form.Add(rxContent, "file", "rx.txt");
        form.Add(new StringContent("gu"), "language");
        form.Add(new StringContent(""), "message");

        var photoResp = await client.PostAsync($"/api/v1/persons/{personId}/assistant/photo", form);
        photoResp.EnsureSuccessStatusCode();
        var photoDoc = await photoResp.Content.ReadFromJsonAsync<JsonElement>();
        var draftId = photoDoc.GetProperty("draft_prescription_id").GetString()!;
        Assert.False(string.IsNullOrWhiteSpace(draftId));
        var summary = photoDoc.GetProperty("translated_summary").GetString()!;
        Assert.Contains("સવારે", summary);
        Assert.Contains("જમ્યા પહેલાં", summary);
        Assert.Equal("Pantocid", photoDoc.GetProperty("medications")[0].GetProperty("drug_name_as_written").GetString());

        // Draft should NOT create active medications yet
        var medsBefore = await client.GetFromJsonAsync<List<JsonElement>>($"/api/v1/persons/{personId}/medications");
        Assert.Single(medsBefore!);
        Assert.Equal("draft", medsBefore![0].GetProperty("status").GetString());

        // 2. Confirm translated card & fill stock atomically
        var confirmResp = await client.PostAsJsonAsync($"/api/v1/prescriptions/{draftId}/confirm-chat", new
        {
            doctor_name = "Dr. R. Mehta",
            extraction_provider = "voice_chat_photo_confirmed",
            medications = new[]
            {
                new
                {
                    drug_name_as_written = "Pantocid",
                    strength = "40 mg",
                    form = "tablet",
                    frequency = "1-0-0",
                    schedule_times = new[] { "08:00" },
                    food_timing = "before_food",
                    duration_days = 20,
                    quantity = 20.0,
                    dose_units_per_intake = 1.0
                }
            }
        });
        confirmResp.EnsureSuccessStatusCode();

        var medsAfter = await client.GetFromJsonAsync<List<JsonElement>>($"/api/v1/persons/{personId}/medications");
        Assert.Single(medsAfter!);
        Assert.Equal("active", medsAfter![0].GetProperty("status").GetString());
        Assert.Equal(20.0, medsAfter![0].GetProperty("quantity_remaining").GetDouble());

        // 3. Upload another draft and discard cleanly
        using var form2 = new MultipartFormDataContent();
        var rxContent2 = new ByteArrayContent(System.Text.Encoding.UTF8.GetBytes("Tab. Dolo 650 mg OD"));
        rxContent2.Headers.ContentType = new MediaTypeHeaderValue("text/plain");
        form2.Add(rxContent2, "file", "rx2.txt");
        form2.Add(new StringContent("en"), "language");
        var draft2 = await (await client.PostAsync($"/api/v1/persons/{personId}/assistant/photo", form2)).Content.ReadFromJsonAsync<JsonElement>();
        var discardId = draft2.GetProperty("draft_prescription_id").GetString()!;

        var delResp = await client.DeleteAsync($"/api/v1/prescriptions/{discardId}/draft");
        Assert.Equal(HttpStatusCode.NoContent, delResp.StatusCode);

        var rxList = await client.GetFromJsonAsync<List<JsonElement>>($"/api/v1/persons/{personId}/prescriptions");
        Assert.Single(rxList!);
    }

    [Fact]
    public async Task LoginHistory_TracksCurrentPreviousAndAllLogins()
    {
        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36");
        client.DefaultRequestHeaders.Add("X-Forwarded-For", "203.0.113.42");

        var email = $"loginhist_{Guid.NewGuid():N}@example.com";
        var regResp = await client.PostAsJsonAsync("/api/v1/auth/register", new
        {
            email,
            full_name = "Harish Patel",
            password = "StrongPassword123"
        });
        regResp.EnsureSuccessStatusCode();
        var regJson = await regResp.Content.ReadFromJsonAsync<JsonElement>();
        var firstLoginAt = regJson.GetProperty("user").GetProperty("last_login_at").GetDateTimeOffset();
        Assert.Equal("email", regJson.GetProperty("user").GetProperty("last_login_provider").GetString());
        Assert.Equal("Chrome · Windows", regJson.GetProperty("user").GetProperty("last_login_device").GetString());
        Assert.Equal("203.0.113.42", regJson.GetProperty("user").GetProperty("last_login_ip").GetString());
        Assert.Equal(JsonValueKind.Null, regJson.GetProperty("user").GetProperty("previous_login_at").ValueKind);

        var secondClient = _factory.CreateClient();
        secondClient.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (Linux; Android 14) PillPal/1.0 Capacitor");
        secondClient.DefaultRequestHeaders.Add("X-Forwarded-For", "198.51.100.7");

        var loginResp = await secondClient.PostAsJsonAsync("/api/v1/auth/login", new
        {
            email,
            password = "StrongPassword123"
        });
        loginResp.EnsureSuccessStatusCode();
        var loginJson = await loginResp.Content.ReadFromJsonAsync<JsonElement>();
        var user = loginJson.GetProperty("user");
        var token = loginJson.GetProperty("access_token").GetString()!;

        Assert.Equal("Android App", user.GetProperty("last_login_device").GetString());
        Assert.Equal("198.51.100.7", user.GetProperty("last_login_ip").GetString());
        Assert.Equal(firstLoginAt, user.GetProperty("previous_login_at").GetDateTimeOffset());
        Assert.Equal("Chrome · Windows", user.GetProperty("previous_login_device").GetString());
        Assert.Equal("203.0.113.42", user.GetProperty("previous_login_ip").GetString());

        secondClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var logins = await secondClient.GetFromJsonAsync<List<JsonElement>>("/api/v1/auth/logins");
        Assert.NotNull(logins);
        Assert.Equal(2, logins!.Count);
        Assert.Equal("Android App", logins[0].GetProperty("device").GetString());
        Assert.Equal("198.51.100.7", logins[0].GetProperty("ip_address").GetString());
        Assert.Equal("Chrome · Windows", logins[1].GetProperty("device").GetString());
    }

    [Fact]
    public async Task AppVersionEndpoint_ReturnsValidUpdateMetadataAndParsesBuild()
    {
        Assert.Equal(47, PillPal.Api.Endpoints.PillPalEndpoints.ParseBuildNumberFromReleaseBody("Latest automated builds from commit abc1234 · Build #47."));
        Assert.Equal(1, PillPal.Api.Endpoints.PillPalEndpoints.ParseBuildNumberFromReleaseBody("No build tag"));

        var client = _factory.CreateClient();
        var resp = await client.GetAsync("/api/v1/app/version");
        resp.EnsureSuccessStatusCode();
        var json = await resp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(json.GetProperty("latest_android_version_code").GetInt32() >= 1);
        Assert.False(string.IsNullOrWhiteSpace(json.GetProperty("android_apk_url").GetString()));
        Assert.Contains("/ota/version.json", json.GetProperty("ota_version_url").GetString());
    }

    [Fact]
    public async Task PillAppearanceAndVitals_PersistAndAppearInHistoryAndCsv()
    {
        var client = _factory.CreateClient();
        var reg = await client.PostAsJsonAsync("/api/v1/auth/sso/google", new
        {
            email = $"vitals_{Guid.NewGuid():N}@example.com",
            full_name = "Meera Shah"
        });
        reg.EnsureSuccessStatusCode();
        var token = (await reg.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        var personResp = await client.PostAsJsonAsync("/api/v1/persons", new { display_name = "Meera Shah" });
        personResp.EnsureSuccessStatusCode();
        var personId = (await personResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;

        var rxResp = await client.PostAsJsonAsync($"/api/v1/persons/{personId}/prescriptions/manual", new
        {
            activate_immediately = true,
            medications = new[]
            {
                new
                {
                    drug_name_as_written = "Telma",
                    strength = "40 mg",
                    form = "tablet",
                    frequency = "OD",
                    food_timing = "after_food",
                    pill_color = "pink",
                    pill_shape = "round"
                }
            }
        });
        rxResp.EnsureSuccessStatusCode();
        var rxDoc = await rxResp.Content.ReadFromJsonAsync<JsonElement>();
        var med = rxDoc.GetProperty("medications")[0];
        Assert.Equal("pink", med.GetProperty("pill_color").GetString());
        Assert.Equal("round", med.GetProperty("pill_shape").GetString());

        var vResp = await client.PostAsJsonAsync($"/api/v1/persons/{personId}/vitals", new
        {
            systolic = 128,
            diastolic = 82,
            blood_sugar_mg_dl = 114,
            sugar_context = "fasting",
            weight_kg = 64.5,
            note = "Morning check"
        });
        Assert.Equal(HttpStatusCode.Created, vResp.StatusCode);
        var vDoc = await vResp.Content.ReadFromJsonAsync<JsonElement>();
        var vitalId = vDoc.GetProperty("id").GetString()!;
        Assert.Equal(128, vDoc.GetProperty("systolic").GetInt32());

        var histDoc = await client.GetFromJsonAsync<JsonElement>($"/api/v1/persons/{personId}/history");
        var vitals = histDoc.GetProperty("vitals");
        Assert.Equal(1, vitals.GetArrayLength());
        Assert.Equal(114, vitals[0].GetProperty("blood_sugar_mg_dl").GetInt32());

        var csv = await client.GetStringAsync($"/api/v1/persons/{personId}/history?export=csv");
        Assert.Contains("128/82", csv);
        Assert.Contains("114", csv);

        var delResp = await client.DeleteAsync($"/api/v1/vitals/{vitalId}");
        Assert.Equal(HttpStatusCode.NoContent, delResp.StatusCode);
    }

    [Fact]
    public async Task MissedDoseDigest_AndCaregiverReadReceipt_WorkEndToEnd()
    {
        var patientClient = _factory.CreateClient();
        var patReg = await patientClient.PostAsJsonAsync("/api/v1/auth/sso/google", new
        {
            email = $"pat_digest_{Guid.NewGuid():N}@example.com",
            full_name = "Ramesh Patel"
        });
        patReg.EnsureSuccessStatusCode();
        var patToken = (await patReg.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        patientClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", patToken);

        var personResp = await patientClient.PostAsJsonAsync("/api/v1/persons", new { display_name = "Ramesh Patel" });
        personResp.EnsureSuccessStatusCode();
        var personId = (await personResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;

        var cgEmail = $"cg_digest_{Guid.NewGuid():N}@example.com";
        var cgClient = _factory.CreateClient();
        var cgReg = await cgClient.PostAsJsonAsync("/api/v1/auth/sso/google", new
        {
            email = cgEmail,
            full_name = "Anita Caregiver"
        });
        cgReg.EnsureSuccessStatusCode();
        var cgDoc = await cgReg.Content.ReadFromJsonAsync<JsonElement>();
        var cgToken = cgDoc.GetProperty("access_token").GetString()!;
        var cgUserId = cgDoc.GetProperty("user").GetProperty("id").GetString()!;
        cgClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", cgToken);

        var invResp = await patientClient.PostAsJsonAsync($"/api/v1/persons/{personId}/members", new
        {
            email = cgEmail,
            role = "caregiver",
            relationship_label = "daughter"
        });
        invResp.EnsureSuccessStatusCode();
        var consentResp = await patientClient.PostAsJsonAsync($"/api/v1/persons/{personId}/consents", new { grantee_user_id = cgUserId });
        consentResp.EnsureSuccessStatusCode();

        // Trigger digest notification to patient & consented caregiver
        var digestResp = await patientClient.PostAsJsonAsync($"/api/v1/persons/{personId}/caregiver-digest", new { });
        Assert.Equal(HttpStatusCode.Created, digestResp.StatusCode);

        var cgNotifs = await cgClient.GetFromJsonAsync<List<JsonElement>>("/api/v1/notifications");
        Assert.NotNull(cgNotifs);
        var digest = cgNotifs!.FirstOrDefault(n => n.GetProperty("category").GetString() == "missed_dose_digest");
        Assert.Equal(JsonValueKind.Object, digest.ValueKind);
        var alertId = digest.GetProperty("id").GetString()!;
        Assert.Equal(JsonValueKind.Null, digest.GetProperty("acknowledged_at").ValueKind);

        // Caregiver acknowledges alert -> Read-Receipt becomes visible to Patient too
        var ackResp = await cgClient.PostAsJsonAsync($"/api/v1/notifications/{alertId}/acknowledge", new { });
        ackResp.EnsureSuccessStatusCode();
        var ackDoc = await ackResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Anita Caregiver", ackDoc.GetProperty("acknowledged_by_name").GetString());
        Assert.NotEqual(JsonValueKind.Null, ackDoc.GetProperty("acknowledged_at").ValueKind);

        var patNotifs = await patientClient.GetFromJsonAsync<List<JsonElement>>("/api/v1/notifications");
        var patDigest = patNotifs!.First(n => n.GetProperty("category").GetString() == "missed_dose_digest");
        Assert.Equal("Anita Caregiver", patDigest.GetProperty("acknowledged_by_name").GetString());
    }

    [Fact]
    public async Task TalkToLog_RxDiff_And_PreVisitInsights_WorkEndToEnd()
    {
        var client = _factory.CreateClient();
        var reg = await client.PostAsJsonAsync("/api/v1/auth/sso/google", new
        {
            email = $"ai_features_{Guid.NewGuid():N}@example.com",
            full_name = "Suresh Mehta",
            preferred_language = "en"
        });
        reg.EnsureSuccessStatusCode();
        var token = (await reg.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        var personResp = await client.PostAsJsonAsync("/api/v1/persons", new { display_name = "Suresh Mehta", preferred_language = "en" });
        personResp.EnsureSuccessStatusCode();
        var personId = (await personResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;

        // 1. Existing active Metformin 500 mg
        var rx1Resp = await client.PostAsJsonAsync($"/api/v1/persons/{personId}/prescriptions/manual", new
        {
            activate_immediately = true,
            medications = new[]
            {
                new { drug_name_as_written = "Metformin", strength = "500 mg", form = "tablet", frequency = "1-0-1", food_timing = "after_food" }
            }
        });
        rx1Resp.EnsureSuccessStatusCode();

        // 2. Upload new Rx changing Metformin -> 1000 mg & adding Dolo
        using var form = new MultipartFormDataContent();
        var rxBytes = new ByteArrayContent(System.Text.Encoding.UTF8.GetBytes("1) Tab. Metformin 1000 mg 1-0-1 after food\n2) Tab. Dolo 650 mg OD"));
        rxBytes.Headers.ContentType = new MediaTypeHeaderValue("text/plain");
        form.Add(rxBytes, "file", "rx.txt");
        var uploadResp = await client.PostAsync($"/api/v1/persons/{personId}/prescriptions/upload", form);
        uploadResp.EnsureSuccessStatusCode();
        var rx2Id = (await uploadResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;

        var diff = await client.GetFromJsonAsync<JsonElement>($"/api/v1/persons/{personId}/prescriptions/{rx2Id}/diff?lang=en");
        var items = diff.GetProperty("items").EnumerateArray().ToList();
        var metforminDiff = items.First(i => i.GetProperty("drug_name").GetString()!.Contains("Metformin"));
        var doloDiff = items.First(i => i.GetProperty("drug_name").GetString()!.Contains("Dolo"));
        Assert.Equal("strength_changed", metforminDiff.GetProperty("change_type").GetString());
        Assert.Equal("added", doloDiff.GetProperty("change_type").GetString());

        // 3. Talk-to-Log parse + commit BP & Sugar
        var chatResp = await client.PostAsJsonAsync($"/api/v1/persons/{personId}/assistant/chat", new
        {
            message = "I took morning medicine and BP 134/84 sugar 116",
            language = "en"
        });
        chatResp.EnsureSuccessStatusCode();
        var chatDoc = await chatResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("log_action", chatDoc.GetProperty("intent").GetString());
        var logDraft = chatDoc.GetProperty("log_draft");
        Assert.Equal(134, logDraft.GetProperty("systolic").GetInt32());

        var commitResp = await client.PostAsJsonAsync($"/api/v1/persons/{personId}/assistant/commit-log", new
        {
            mark_dose_taken = true,
            dose_slot = "morning",
            systolic = 134,
            diastolic = 84,
            blood_sugar_mg_dl = 116,
            sugar_context = "fasting"
        });
        commitResp.EnsureSuccessStatusCode();
        var commitDoc = await commitResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(134, commitDoc.GetProperty("vital_saved").GetProperty("systolic").GetInt32());

        // 4. Doctor Pre-Visit Brief
        var brief = await client.GetFromJsonAsync<JsonElement>($"/api/v1/persons/{personId}/insights?lang=en");
        Assert.Contains("134/84", brief.GetProperty("summary").GetString());
        Assert.Contains("not medical advice", brief.GetProperty("disclaimer").GetString(), StringComparison.OrdinalIgnoreCase);
    }

    private sealed class CapturingResetEmailSender : IPasswordResetEmailSender
    {
        public bool IsConfigured => true;
        public string? LastResetUrl { get; private set; }
        public string? LastVerifyUrl { get; private set; }

        public Task<bool> SendResetLinkAsync(string toEmail, string fullName, string resetUrl, CancellationToken ct = default)
        {
            LastResetUrl = resetUrl;
            return Task.FromResult(true);
        }

        public Task<bool> SendVerificationLinkAsync(string toEmail, string fullName, string verifyUrl, CancellationToken ct = default)
        {
            LastVerifyUrl = verifyUrl;
            return Task.FromResult(true);
        }
    }
}
