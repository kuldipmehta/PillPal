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
}

app.UseCors();
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/health", () => Results.Ok(new { status = "ok", module = "complete-v1", service = "pillpal-api" }));

app.MapModule1Endpoints();
app.MapModule2Endpoints();
app.MapModule3to5Endpoints();

app.Run();

public partial class Program { }
