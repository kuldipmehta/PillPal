namespace PillPal.Api.Options;

public sealed class PillPalOptions
{
    public const string SectionName = "PillPal";

    public string SecretKey { get; set; } = "dev-insecure-change-me-pillpal-module1-secret-key-32bytes";
    public string DatabaseConnectionString { get; set; } = "Data Source=pillpal_app.db";
    public string BlobDir { get; set; } = "./storage/blobs";
    public string ExtractionServiceUrl { get; set; } = "http://127.0.0.1:8000";
    public int SignedUrlTtlSeconds { get; set; } = 900;
    public int MissedGraceMinutes { get; set; } = 45;
    public int SchedulerIntervalSeconds { get; set; } = 60;
    public bool AllowDevSsoSimulation { get; set; } = true;
    public string GoogleClientId { get; set; } = string.Empty;
    public string GoogleClientSecret { get; set; } = string.Empty;
    public string MicrosoftClientId { get; set; } = string.Empty;
    public string MicrosoftClientSecret { get; set; } = string.Empty;
    public string AppleClientId { get; set; } = string.Empty;
    public string AppleClientSecret { get; set; } = string.Empty;
    public string AllowedOrigins { get; set; } = string.Empty;
}
