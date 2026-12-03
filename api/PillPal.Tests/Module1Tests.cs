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

    private sealed class CapturingResetEmailSender : IPasswordResetEmailSender
    {
        public bool IsConfigured => true;
        public string? LastResetUrl { get; private set; }

        public Task<bool> SendResetLinkAsync(string toEmail, string fullName, string resetUrl, CancellationToken ct = default)
        {
            LastResetUrl = resetUrl;
            return Task.FromResult(true);
        }
    }
}
