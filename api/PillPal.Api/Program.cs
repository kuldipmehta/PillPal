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

builder.Services.AddDbContext<PillPalDbContext>(opts =>
    opts.UseSqlite(pillPalOpts.DatabaseConnectionString));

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
builder.Services.AddCors(opts =>
{
    opts.AddDefaultPolicy(policy =>
        policy.WithOrigins("http://localhost:4200", "http://localhost:8100", "capacitor://localhost", "http://localhost")
            .AllowAnyHeader()
            .AllowAnyMethod()
            .AllowCredentials());
});

builder.Services.AddSingleton<AuthTokenService>();
builder.Services.AddSingleton<PrivateBlobStorageService>();
builder.Services.AddHttpClient<ExternalSsoService>();
builder.Services.AddHttpClient<ExtractionClient>();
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

static void EnsurePersonMealColumns(PillPalDbContext db)
{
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
}

public partial class Program { }
