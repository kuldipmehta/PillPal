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
builder.Services.AddSingleton<IPaymentGatewayService, SubscriptionAndPaymentService>();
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
            "ALTER TABLE \"Persons\" ADD COLUMN IF NOT EXISTS \"UiMode\" text NOT NULL DEFAULT 'adult';",
            "ALTER TABLE \"Persons\" ADD COLUMN IF NOT EXISTS \"TextScale\" double precision NOT NULL DEFAULT 1.0;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"EmailVerified\" boolean NOT NULL DEFAULT true;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"PhoneNumber\" text NULL;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"DateOfBirth\" date NULL;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"Gender\" text NULL;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"BloodGroup\" text NULL;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"City\" text NULL;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"EmergencyContactName\" text NULL;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"EmergencyContactPhone\" text NULL;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"AvatarDataUrl\" text NULL;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"LastLoginAt\" timestamp with time zone NULL;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"LastLoginProvider\" text NULL;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"LastLoginDevice\" text NULL;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"LastLoginIp\" text NULL;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"PreviousLoginAt\" timestamp with time zone NULL;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"PreviousLoginProvider\" text NULL;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"PreviousLoginDevice\" text NULL;",
            "ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"PreviousLoginIp\" text NULL;",
            "ALTER TABLE \"Medications\" ADD COLUMN IF NOT EXISTS \"PillColor\" text NULL;",
            "ALTER TABLE \"Medications\" ADD COLUMN IF NOT EXISTS \"PillShape\" text NULL;",
            "ALTER TABLE \"NotificationEvents\" ADD COLUMN IF NOT EXISTS \"AcknowledgedAt\" timestamp with time zone NULL;",
            "ALTER TABLE \"NotificationEvents\" ADD COLUMN IF NOT EXISTS \"AcknowledgedByUserId\" text NULL;",
            "ALTER TABLE \"NotificationEvents\" ADD COLUMN IF NOT EXISTS \"AcknowledgedByName\" text NULL;",
            """
            CREATE TABLE IF NOT EXISTS "VitalReadings" (
                "Id" text PRIMARY KEY,
                "PersonId" text NOT NULL REFERENCES "Persons"("Id") ON DELETE CASCADE,
                "RecordedByUserId" text NULL,
                "Systolic" integer NULL,
                "Diastolic" integer NULL,
                "BloodSugarMgDl" integer NULL,
                "SugarContext" text NULL,
                "WeightKg" double precision NULL,
                "Note" text NULL,
                "RecordedAt" timestamp with time zone NOT NULL
            );
            """,
            """
            CREATE TABLE IF NOT EXISTS "EmailVerificationTokens" (
                "Id" text PRIMARY KEY,
                "UserId" text NOT NULL REFERENCES "Users"("Id") ON DELETE CASCADE,
                "TokenHash" text NOT NULL UNIQUE,
                "ExpiresAt" timestamp with time zone NOT NULL,
                "UsedAt" timestamp with time zone NULL,
                "CreatedAt" timestamp with time zone NOT NULL
            );
            """,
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
        ("UiMode", "ALTER TABLE \"Persons\" ADD COLUMN \"UiMode\" TEXT NOT NULL DEFAULT 'adult';"),
        ("TextScale", "ALTER TABLE \"Persons\" ADD COLUMN \"TextScale\" REAL NOT NULL DEFAULT 1.0;"),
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

    var userCols = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    using (var uInfo = conn.CreateCommand())
    {
        uInfo.CommandText = "PRAGMA table_info(\"Users\");";
        using var rdr = uInfo.ExecuteReader();
        while (rdr.Read()) userCols.Add(rdr.GetString(1));
    }
    var userAlters = new (string Col, string Sql)[]
    {
        ("EmailVerified", "ALTER TABLE \"Users\" ADD COLUMN \"EmailVerified\" INTEGER NOT NULL DEFAULT 1;"),
        ("PhoneNumber", "ALTER TABLE \"Users\" ADD COLUMN \"PhoneNumber\" TEXT NULL;"),
        ("DateOfBirth", "ALTER TABLE \"Users\" ADD COLUMN \"DateOfBirth\" TEXT NULL;"),
        ("Gender", "ALTER TABLE \"Users\" ADD COLUMN \"Gender\" TEXT NULL;"),
        ("BloodGroup", "ALTER TABLE \"Users\" ADD COLUMN \"BloodGroup\" TEXT NULL;"),
        ("City", "ALTER TABLE \"Users\" ADD COLUMN \"City\" TEXT NULL;"),
        ("EmergencyContactName", "ALTER TABLE \"Users\" ADD COLUMN \"EmergencyContactName\" TEXT NULL;"),
        ("EmergencyContactPhone", "ALTER TABLE \"Users\" ADD COLUMN \"EmergencyContactPhone\" TEXT NULL;"),
        ("AvatarDataUrl", "ALTER TABLE \"Users\" ADD COLUMN \"AvatarDataUrl\" TEXT NULL;"),
        ("LastLoginAt", "ALTER TABLE \"Users\" ADD COLUMN \"LastLoginAt\" TEXT NULL;"),
        ("LastLoginProvider", "ALTER TABLE \"Users\" ADD COLUMN \"LastLoginProvider\" TEXT NULL;"),
        ("LastLoginDevice", "ALTER TABLE \"Users\" ADD COLUMN \"LastLoginDevice\" TEXT NULL;"),
        ("LastLoginIp", "ALTER TABLE \"Users\" ADD COLUMN \"LastLoginIp\" TEXT NULL;"),
        ("PreviousLoginAt", "ALTER TABLE \"Users\" ADD COLUMN \"PreviousLoginAt\" TEXT NULL;"),
        ("PreviousLoginProvider", "ALTER TABLE \"Users\" ADD COLUMN \"PreviousLoginProvider\" TEXT NULL;"),
        ("PreviousLoginDevice", "ALTER TABLE \"Users\" ADD COLUMN \"PreviousLoginDevice\" TEXT NULL;"),
        ("PreviousLoginIp", "ALTER TABLE \"Users\" ADD COLUMN \"PreviousLoginIp\" TEXT NULL;"),
    };
    foreach (var (col, sql) in userAlters)
    {
        if (userCols.Contains(col)) continue;
        using var alterCmd = conn.CreateCommand();
        alterCmd.CommandText = sql;
        alterCmd.ExecuteNonQuery();
    }

    var medCols = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    using (var mInfo = conn.CreateCommand())
    {
        mInfo.CommandText = "PRAGMA table_info(\"Medications\");";
        using var mRdr = mInfo.ExecuteReader();
        while (mRdr.Read()) medCols.Add(mRdr.GetString(1));
    }
    foreach (var (col, sql) in new (string Col, string Sql)[]
    {
        ("PillColor", "ALTER TABLE \"Medications\" ADD COLUMN \"PillColor\" TEXT NULL;"),
        ("PillShape", "ALTER TABLE \"Medications\" ADD COLUMN \"PillShape\" TEXT NULL;"),
    })
    {
        if (medCols.Contains(col)) continue;
        using var alterCmd = conn.CreateCommand();
        alterCmd.CommandText = sql;
        alterCmd.ExecuteNonQuery();
    }
    using (var vitalsTableCmd = conn.CreateCommand())
    {
        vitalsTableCmd.CommandText = """
            CREATE TABLE IF NOT EXISTS "VitalReadings" (
                "Id" TEXT PRIMARY KEY,
                "PersonId" TEXT NOT NULL REFERENCES "Persons"("Id") ON DELETE CASCADE,
                "RecordedByUserId" TEXT NULL,
                "Systolic" INTEGER NULL,
                "Diastolic" INTEGER NULL,
                "BloodSugarMgDl" INTEGER NULL,
                "SugarContext" TEXT NULL,
                "WeightKg" REAL NULL,
                "Note" TEXT NULL,
                "RecordedAt" TEXT NOT NULL
            );
            """;
        vitalsTableCmd.ExecuteNonQuery();
    }
    using (var verifyTableCmd = conn.CreateCommand())
    {
        verifyTableCmd.CommandText = """
            CREATE TABLE IF NOT EXISTS "EmailVerificationTokens" (
                "Id" TEXT PRIMARY KEY,
                "UserId" TEXT NOT NULL REFERENCES "Users"("Id") ON DELETE CASCADE,
                "TokenHash" TEXT NOT NULL UNIQUE,
                "ExpiresAt" TEXT NOT NULL,
                "UsedAt" TEXT NULL,
                "CreatedAt" TEXT NOT NULL
            );
            """;
        verifyTableCmd.ExecuteNonQuery();
    }
    var notifCols = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    using (var nInfo = conn.CreateCommand())
    {
        nInfo.CommandText = "PRAGMA table_info(\"NotificationEvents\");";
        using var nRdr = nInfo.ExecuteReader();
        while (nRdr.Read()) notifCols.Add(nRdr.GetString(1));
    }
    foreach (var (col, sql) in new (string Col, string Sql)[]
    {
        ("AcknowledgedAt", "ALTER TABLE \"NotificationEvents\" ADD COLUMN \"AcknowledgedAt\" TEXT NULL;"),
        ("AcknowledgedByUserId", "ALTER TABLE \"NotificationEvents\" ADD COLUMN \"AcknowledgedByUserId\" TEXT NULL;"),
        ("AcknowledgedByName", "ALTER TABLE \"NotificationEvents\" ADD COLUMN \"AcknowledgedByName\" TEXT NULL;"),
    })
    {
        if (notifCols.Contains(col)) continue;
        using var alterCmd = conn.CreateCommand();
        alterCmd.CommandText = sql;
        alterCmd.ExecuteNonQuery();
    }
}

public partial class Program { }
