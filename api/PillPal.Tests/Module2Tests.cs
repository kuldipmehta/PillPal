using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace PillPal.Tests;

public sealed class Module2Tests : IClassFixture<WebApplicationFactory<Program>>
{
    private readonly WebApplicationFactory<Program> _factory;

    public Module2Tests(WebApplicationFactory<Program> factory)
    {
        var dbPath = Path.Combine(Path.GetTempPath(), $"pillpal_m2_test_{Guid.NewGuid():N}.db");
        var blobDir = Path.Combine(Path.GetTempPath(), $"pillpal_m2_blobs_{Guid.NewGuid():N}");
        _factory = factory.WithWebHostBuilder(b =>
        {
            b.UseSetting("PillPal:DatabaseConnectionString", $"Data Source={dbPath}");
            b.UseSetting("PillPal:BlobDir", blobDir);
            b.UseSetting("PillPal:ExtractionServiceUrl", "http://127.0.0.1:59999");
        });
    }

    [Fact]
    public async Task UploadDraft_SignedBlob_EditAudit_AndHumanConfirm()
    {
        var client = _factory.CreateClient();
        var reg = await client.PostAsJsonAsync("/api/v1/auth/sso/google", new
        {
            email = $"rx_owner_{Guid.NewGuid():N}@gmail.com",
            full_name = "Ramesh Patel"
        });
        reg.EnsureSuccessStatusCode();
        var token = (await reg.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        var personResp = await client.PostAsJsonAsync("/api/v1/persons", new { display_name = "Ramesh Patel" });
        personResp.EnsureSuccessStatusCode();
        var personId = (await personResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;

        using var form = new MultipartFormDataContent();
        var rxText = "Dr. S. Nair\n1) Tab. Metformin 500 mg 1-0-1 after food x 30 days (Qty: 60)";
        form.Add(new ByteArrayContent(Encoding.UTF8.GetBytes(rxText))
        {
            Headers = { ContentType = new MediaTypeHeaderValue("text/plain") }
        }, "file", "rx.txt");

        var upResp = await client.PostAsync($"/api/v1/persons/{personId}/prescriptions/upload", form);
        upResp.EnsureSuccessStatusCode();
        var rx = await upResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("draft", rx.GetProperty("status").GetString());
        var rxId = rx.GetProperty("id").GetString()!;
        var med = rx.GetProperty("medications")[0];
        var medId = med.GetProperty("id").GetString()!;
        Assert.Equal("draft", med.GetProperty("status").GetString());
        Assert.True(med.GetProperty("needs_confirmation").GetBoolean());

        // Signed blob URL works and tampered URL is rejected
        var signedUrl = rx.GetProperty("signed_image_url").GetString()!;
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync(signedUrl)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(signedUrl + "tamper")).StatusCode);

        // Edit strength -> logs edit and updates origin to user_edit
        var editResp = await client.PatchAsJsonAsync($"/api/v1/medications/{medId}", new { strength = "850 mg" });
        editResp.EnsureSuccessStatusCode();
        var editedMed = await editResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("user_edit", editedMed.GetProperty("field_origins").GetProperty("strength").GetString());
        Assert.Equal(2, editedMed.GetProperty("version").GetInt32());

        // Confirm prescription -> activates meds
        var confResp = await client.PostAsJsonAsync($"/api/v1/prescriptions/{rxId}/confirm", new { });
        confResp.EnsureSuccessStatusCode();
        var confirmed = await confResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("confirmed", confirmed.GetProperty("status").GetString());
        var activeMed = confirmed.GetProperty("medications")[0];
        Assert.Equal("active", activeMed.GetProperty("status").GetString());
        Assert.False(activeMed.GetProperty("needs_confirmation").GetBoolean());

        // Audit logs capture upload, edit, and confirm
        var logs = await client.GetFromJsonAsync<JsonElement[]>($"/api/v1/persons/{personId}/audit-logs");
        var actions = logs!.Select(l => l.GetProperty("action").GetString()).ToHashSet();
        Assert.Contains("upload_and_extract_draft", actions);
        Assert.Contains("edit_medication", actions);
        Assert.Contains("confirm_and_activate", actions);
    }

    [Fact]
    public async Task FallbackParser_StripsVerbsAndParsesBareStrengthLines()
    {
        var client = _factory.CreateClient();
        var reg = await client.PostAsJsonAsync("/api/v1/auth/sso/google", new
        {
            email = $"rx_fb_{Guid.NewGuid():N}@gmail.com",
            full_name = "Test Patient"
        });
        reg.EnsureSuccessStatusCode();
        var token = (await reg.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        var personResp = await client.PostAsJsonAsync("/api/v1/persons", new { display_name = "Test Patient" });
        personResp.EnsureSuccessStatusCode();
        var personId = (await personResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;

        using var form = new MultipartFormDataContent();
        var rxText =
            "Dr Ashish Sheth\n" +
            "Date: 2026-11-30\n" +
            "1) Start tab aceclo para two times day for 15;days after food 1-0-1 after food x 6 days (Qty: 12)\n" +
            "2) Tab. Pantocid. 40 once for before breakfast x 6 days #6";
        form.Add(new ByteArrayContent(Encoding.UTF8.GetBytes(rxText))
        {
            Headers = { ContentType = new MediaTypeHeaderValue("text/plain") }
        }, "file", "rx.txt");

        var upResp = await client.PostAsync($"/api/v1/persons/{personId}/prescriptions/upload", form);
        upResp.EnsureSuccessStatusCode();
        var rx = await upResp.Content.ReadFromJsonAsync<JsonElement>();
        var meds = rx.GetProperty("medications");
        Assert.Equal(2, meds.GetArrayLength());
        Assert.Equal("Aceclo Para", meds[0].GetProperty("drug_name_as_written").GetString());
        Assert.Equal("1-0-1", meds[0].GetProperty("frequency").GetString());
        Assert.Equal("after_food", meds[0].GetProperty("food_timing").GetString());
        Assert.Equal(12, meds[0].GetProperty("quantity").GetDouble());
        Assert.Equal("Pantocid", meds[1].GetProperty("drug_name_as_written").GetString());
        Assert.Equal("40 mg", meds[1].GetProperty("strength").GetString());
        Assert.Equal("OD", meds[1].GetProperty("frequency").GetString());
        Assert.Equal("before_food", meds[1].GetProperty("food_timing").GetString());
        Assert.Equal(6, meds[1].GetProperty("quantity").GetDouble());
    }
}
