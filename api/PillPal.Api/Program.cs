using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using PillPal.Api.Data;
using PillPal.Api.Endpoints;
using PillPal.Api.Options;
using PillPal.Api.Services;

var builder = WebApplication.CreateBuilder(args);

builder.Services.Configure<PillPalOptions>(builder.Configuration.GetSection(PillPalOptions.SectionName));
var pillPalOpts = builder.Configuration.GetSection(PillPalOptions.SectionName).Get<PillPalOptions>() ?? new PillPalOptions();

builder.Services.ConfigureHttpJsonOptions(opts =>
{
    opts.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower;
    opts.SerializerOptions.DictionaryKeyPolicy = JsonNamingPolicy.SnakeCaseLower;
});

var rawConn = Environment.GetEnvironmentVariable("DATABASE_URL")
    ?? builder.Configuration.GetConnectionString("DefaultConnection")
    ?? pillPalOpts.DatabaseConnectionString;

if (IsPostgresConnection(rawConn))
{
    var npgsqlConn = BuildPostgresConnectionString(rawConn);
    builder.Services.AddDbContext<PillPalDbContext>(opts => opts.UseNpgsql(npgsqlConn));
}
else
{
    builder.Services.AddDbContext<PillPalDbContext>(opts => opts.UseSqlite(rawConn));
}

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(opts =>
    {
        opts.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = false,
            ValidateAudience = false,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(pillPalOpts.SecretKey)),
        };
    });

builder.Services.AddAuthorization();
var defaultOrigins = new[] { "http://localhost:4200", "http://localhost:8100", "capacitor://localhost", "https://localhost", "http://localhost" };
var extraOrigins = (pillPalOpts.AllowedOrigins ?? string.Empty)
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
var allowAnyOrigin = extraOrigins.Contains("*");
var allowedOrigins = defaultOrigins.Concat(extraOrigins.Where(o => o != "*")).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();

builder.Services.AddCors(opts =>
{
    opts.AddDefaultPolicy(policy =>
    {
        if (allowAnyOrigin)
            policy.SetIsOriginAllowed(_ => true).AllowAnyHeader().AllowAnyMethod().AllowCredentials();
        else
            policy.WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod().AllowCredentials();
    });
});

builder.Services.AddSingleton<AuthTokenService>();
builder.Services.AddSingleton<PrivateBlobStorageService>();
builder.Services.AddHttpClient<ExternalSsoService>();
builder.Services.AddHttpClient<ExtractionClient>();
builder.Services.AddHttpClient<IPasswordResetEmailSender, PasswordResetEmailSender>();
builder.Services.AddScoped<CareAccessService>();
builder.Services.AddScoped<DoseSchedulerService>();
builder.Services.AddHostedService<DoseSchedulerHostedService>();

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<PillPalDbContext>();
    db.Database.EnsureCreated();
    EnsurePersonMealColumns(db);
}

app.UseCors();
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/health", () => Results.Ok(new { status = "ok", module = "unified-v1", service = "pillpal-api" }));

app.MapPillPalEndpoints();

app.Run();

static bool IsPostgresConnection(string conn) =>
    conn.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase)
    || conn.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase)
    || conn.Contains("Host=", StringComparison.OrdinalIgnoreCase);

static string BuildPostgresConnectionString(string raw)
{
    if (!raw.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase)
        && !raw.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase))
        return raw;

    var uri = new Uri(raw);
    var userInfo = uri.UserInfo.Split(':', 2);
    var username = Uri.UnescapeDataString(userInfo[0]);
    var password = userInfo.Length > 1 ? Uri.UnescapeDataString(userInfo[1]) : string.Empty;
    var dbName = uri.AbsolutePath.TrimStart('/');
    var port = uri.Port > 0 ? uri.Port : 5432;
    var sslMode = "Prefer";
    if (!string.IsNullOrWhiteSpace(uri.Query))
    {
        var query = uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries);
        foreach (var pair in query)
        {
            var kv = pair.Split('=', 2);
            if (kv.Length == 2 && string.Equals(kv[0], "sslmode", StringComparison.OrdinalIgnoreCase))
            {
                sslMode = Uri.UnescapeDataString(kv[1]).ToLowerInvariant() switch
                {
                    "disable" => "Disable",
                    "allow" => "Allow",
                    "require" => "Require",
                    "verify-ca" => "VerifyCA",
                    "verify-full" => "VerifyFull",
                    _ => "Prefer"
                };
            }
        }
    }
    return $"Host={uri.Host};Port={port};Database={dbName};Username={username};Password={password};SSL Mode={sslMode};Trust Server Certificate=true";
}

static void EnsurePersonMealColumns(PillPalDbContext db)
{
    if (db.Database.IsNpgsql())
    {
        var pgStatements = new[]
        {
            "ALTER TABLE \"Persons\" ADD COLUMN IF NOT EXISTS \"BreakfastTime\" text NOT NULL DEFAULT '08:00';",
            "ALTER TABLE \"Persons\" ADD COLUMN IF NOT EXISTS \"LunchTime\" text NOT NULL DEFAULT '13:00';",
            "ALTER TABLE \"Persons\" ADD COLUMN IF NOT EXISTS \"DinnerTime\" text NOT NULL DEFAULT '20:00';",
            "ALTER TABLE \"Persons\" ADD COLUMN IF NOT EXISTS \"BeforeFoodOffsetMinutes\" integer NOT NULL DEFAULT 30;",
            "ALTER TABLE \"Persons\" ADD COLUMN IF NOT EXISTS \"AfterFoodOffsetMinutes\" integer NOT NULL DEFAULT 30;",
            """
            CREATE TABLE IF NOT EXISTS "PasswordResetTokens" (
                "Id" text PRIMARY KEY,
                "UserId" text NOT NULL REFERENCES "Users"("Id") ON DELETE CASCADE,
                "TokenHash" text NOT NULL UNIQUE,
                "ExpiresAt" timestamp with time zone NOT NULL,
                "UsedAt" timestamp with time zone NULL,
                "CreatedAt" timestamp with time zone NOT NULL
            );
            """
        };
        foreach (var sql in pgStatements)
            db.Database.ExecuteSqlRaw(sql);
        return;
    }

    var conn = db.Database.GetDbConnection();
    if (conn.State != System.Data.ConnectionState.Open) conn.Open();
    var existing = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    using (var cmd = conn.CreateCommand())
    {
        cmd.CommandText = "PRAGMA table_info(\"Persons\");";
        using var reader = cmd.ExecuteReader();
        while (reader.Read()) existing.Add(reader.GetString(1));
    }
    var alters = new (string Col, string Sql)[]
    {
        ("BreakfastTime", "ALTER TABLE \"Persons\" ADD COLUMN \"BreakfastTime\" TEXT NOT NULL DEFAULT '08:00';"),
        ("LunchTime", "ALTER TABLE \"Persons\" ADD COLUMN \"LunchTime\" TEXT NOT NULL DEFAULT '13:00';"),
        ("DinnerTime", "ALTER TABLE \"Persons\" ADD COLUMN \"DinnerTime\" TEXT NOT NULL DEFAULT '20:00';"),
        ("BeforeFoodOffsetMinutes", "ALTER TABLE \"Persons\" ADD COLUMN \"BeforeFoodOffsetMinutes\" INTEGER NOT NULL DEFAULT 30;"),
        ("AfterFoodOffsetMinutes", "ALTER TABLE \"Persons\" ADD COLUMN \"AfterFoodOffsetMinutes\" INTEGER NOT NULL DEFAULT 30;"),
    };
    foreach (var (col, sql) in alters)
    {
        if (existing.Contains(col)) continue;
        using var alterCmd = conn.CreateCommand();
        alterCmd.CommandText = sql;
        alterCmd.ExecuteNonQuery();
    }
    using (var resetTableCmd = conn.CreateCommand())
    {
        resetTableCmd.CommandText = """
            CREATE TABLE IF NOT EXISTS "PasswordResetTokens" (
                "Id" TEXT PRIMARY KEY,
                "UserId" TEXT NOT NULL REFERENCES "Users"("Id") ON DELETE CASCADE,
                "TokenHash" TEXT NOT NULL UNIQUE,
                "ExpiresAt" TEXT NOT NULL,
                "UsedAt" TEXT NULL,
                "CreatedAt" TEXT NOT NULL
            );
            """;
        resetTableCmd.ExecuteNonQuery();
    }
}

public partial class Program { }
