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
    public string FrontendBaseUrl { get; set; } = "https://web-production-5430aa28.up.railway.app";
    public string EmailWebhookUrl { get; set; } = string.Empty;
    public string EmailWebhookSecret { get; set; } = string.Empty;
    public string ResendApiKey { get; set; } = string.Empty;
    public string BrevoApiKey { get; set; } = string.Empty;
    public string EmailFromAddress { get; set; } = "PillPal <onboarding@resend.dev>";
    public string SmtpHost { get; set; } = string.Empty;
    public int SmtpPort { get; set; } = 587;
    public string SmtpUsername { get; set; } = string.Empty;
    public string SmtpPassword { get; set; } = string.Empty;
    public bool SmtpUseSsl { get; set; } = true;

    // Payment Gateway (Leave blank while payment gateway is not configured yet)
    public string PaymentGatewayProvider { get; set; } = "none";
    public string PaymentGatewayKeyId { get; set; } = string.Empty;
    public string PaymentGatewayKeySecret { get; set; } = string.Empty;
    public string PaymentWebhookSecret { get; set; } = string.Empty;
}
