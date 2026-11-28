using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Options;
using PillPal.Api.Contracts;
using PillPal.Api.Options;

namespace PillPal.Api.Services;

public sealed class PrivateBlobStorageService
{
    private readonly string _baseDir;
    private readonly byte[] _secret;
    private readonly int _ttlSeconds;

    public PrivateBlobStorageService(IOptions<PillPalOptions> options)
    {
        var opt = options.Value;
        _baseDir = Path.GetFullPath(opt.BlobDir);
        Directory.CreateDirectory(_baseDir);
        _secret = Encoding.UTF8.GetBytes(opt.SecretKey);
        _ttlSeconds = opt.SignedUrlTtlSeconds;
    }

    public async Task<string> SaveAsync(byte[] data, string extension, CancellationToken ct = default)
    {
        var cleanExt = new string(extension.ToLowerInvariant().Where(c => char.IsLetterOrDigit(c) || c == '.').ToArray());
        if (!string.IsNullOrEmpty(cleanExt) && !cleanExt.StartsWith('.')) cleanExt = "." + cleanExt;
        var blobId = $"{Guid.NewGuid():N}{cleanExt}";
        await File.WriteAllBytesAsync(SafePath(blobId), data, ct);
        return blobId;
    }

    public async Task<byte[]?> ReadAsync(string blobId, CancellationToken ct = default)
    {
        var path = SafePath(blobId);
        return File.Exists(path) ? await File.ReadAllBytesAsync(path, ct) : null;
    }

    public void Delete(string blobId)
    {
        var path = SafePath(blobId);
        if (File.Exists(path)) File.Delete(path);
    }

    public string GenerateSignedUrl(string blobId, int? ttlSeconds = null)
    {
        var expires = DateTimeOffset.UtcNow.ToUnixTimeSeconds() + (ttlSeconds ?? _ttlSeconds);
        var sig = ComputeSig(blobId, expires);
        return $"/api/v1/blobs/{blobId}?expires={expires}&sig={sig}";
    }

    public (bool Ok, string Reason) VerifySignedUrl(string blobId, long expires, string sig)
    {
        if (DateTimeOffset.UtcNow.ToUnixTimeSeconds() > expires) return (false, "Signed URL expired");
        var expected = ComputeSig(blobId, expires);
        var ok = CryptographicOperations.FixedTimeEquals(
            Encoding.UTF8.GetBytes(expected),
            Encoding.UTF8.GetBytes(sig ?? string.Empty));
        return ok ? (true, "ok") : (false, "Invalid signature");
    }

    private string ComputeSig(string blobId, long expires)
    {
        using var hmac = new HMACSHA256(_secret);
        var hash = hmac.ComputeHash(Encoding.UTF8.GetBytes($"{blobId}:{expires}"));
        return Convert.ToHexString(hash).ToLowerInvariant();
    }

    private string SafePath(string blobId)
    {
        var name = Path.GetFileName(blobId);
        if (name != blobId || blobId.Contains("..")) throw new InvalidOperationException("Invalid blob id");
        return Path.Combine(_baseDir, name);
    }
}

public static class MedicationRuleValidator
{
    private static readonly Dictionary<string, List<string>> FrequencyTimes = new(StringComparer.OrdinalIgnoreCase)
    {
        ["OD"] = new() { "08:00" },
        ["1-0-0"] = new() { "08:00" },
        ["0-1-0"] = new() { "13:00" },
        ["0-0-1"] = new() { "21:00" },
        ["HS"] = new() { "21:00" },
        ["BD"] = new() { "08:00", "20:00" },
        ["BID"] = new() { "08:00", "20:00" },
        ["1-0-1"] = new() { "08:00", "20:00" },
        ["1-1-0"] = new() { "08:00", "13:00" },
        ["0-1-1"] = new() { "13:00", "20:00" },
        ["TDS"] = new() { "08:00", "13:00", "20:00" },
        ["TID"] = new() { "08:00", "13:00", "20:00" },
        ["1-1-1"] = new() { "08:00", "13:00", "20:00" },
        ["QID"] = new() { "08:00", "12:00", "16:00", "20:00" },
        ["1-1-1-1"] = new() { "08:00", "12:00", "16:00", "20:00" },
        ["WEEKLY"] = new() { "09:00" },
        ["CUSTOM"] = new() { "08:00" },
    };

    private static readonly Regex StrengthRegex = new(
        @"^\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|ml|iu|units?|%)(?:\s*(?:/|\+)\s*\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|ml|iu|units?|%))?$",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public static string NormalizeFrequency(string? freq)
    {
        var cleaned = (freq ?? string.Empty).Trim().ToUpperInvariant().Replace(" ", "");
        return cleaned switch
        {
            "ONCEDAILY" or "ONCE" or "QD" => "OD",
            "TWICEDAILY" or "TWICE" => "BD",
            "THRICEDAILY" => "TDS",
            "BEDTIME" or "ATNIGHT" => "HS",
            "" => "OD",
            _ => cleaned,
        };
    }

    public static List<string> DefaultTimesForFrequency(string freq)
    {
        var norm = NormalizeFrequency(freq);
        return FrequencyTimes.TryGetValue(norm, out var times) ? new List<string>(times) : new List<string> { "08:00" };
    }

    public static (List<string> Flags, bool NeedsConfirmation) ValidateAndGround(
        string drugName,
        string strength,
        string frequency,
        List<string> scheduleTimes,
        int? durationDays,
        double? quantity,
        Dictionary<string, string> snippets,
        Dictionary<string, string> origins,
        double confidence,
        string? rawOcrText)
    {
        var flags = new List<string>();
        if (string.IsNullOrWhiteSpace(drugName) || drugName.Trim().Length < 2)
            flags.Add("missing_drug_name");
        if (string.IsNullOrWhiteSpace(strength) || !StrengthRegex.IsMatch(strength.Trim()))
            flags.Add("unverified_or_missing_strength");
        if (!FrequencyTimes.ContainsKey(NormalizeFrequency(frequency)))
            flags.Add("unrecognized_frequency_pattern");
        if (scheduleTimes.Count == 0 || scheduleTimes.Any(t => !Regex.IsMatch(t, @"^(?:[01]\d|2[0-3]):[0-5]\d$")))
            flags.Add("invalid_schedule_times");
        if (durationDays is < 1 or > 365)
            flags.Add("implausible_duration_days");
        if (quantity is <= 0 or > 2000)
            flags.Add("implausible_quantity");
        if (confidence < 0.85)
            flags.Add("low_extraction_confidence");

        foreach (var (field, val) in new[] { ("drug_name_as_written", drugName), ("strength", strength), ("frequency", frequency) })
        {
            if (string.IsNullOrWhiteSpace(val)) continue;
            if (origins.TryGetValue(field, out var orig) && orig == "user_edit") continue;
            if (!snippets.TryGetValue(field, out var snip) || string.IsNullOrWhiteSpace(snip))
                flags.Add($"ungrounded_{field}");
            else if (!string.IsNullOrWhiteSpace(rawOcrText) && !rawOcrText.Contains(snip.Trim(), StringComparison.OrdinalIgnoreCase))
                flags.Add($"ungrounded_{field}");
        }

        var needsConfirmation = flags.Count > 0 ||
            new[] { "drug_name_as_written", "strength", "frequency" }
                .Any(k => !origins.TryGetValue(k, out var o) || o == "ai_extracted");

        return (flags, needsConfirmation);
    }
}

public sealed class ExtractionClient
{
    private readonly HttpClient _http;
    private readonly string _baseUrl;

    public ExtractionClient(HttpClient http, IOptions<PillPalOptions> options)
    {
        _http = http;
        var rawUrl = (options.Value.ExtractionServiceUrl ?? string.Empty).Trim().TrimEnd('/');
        if (!string.IsNullOrEmpty(rawUrl)
            && !rawUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
            && !rawUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            rawUrl = rawUrl.Contains(':') ? $"http://{rawUrl}" : $"https://{rawUrl}";
        }
        _baseUrl = rawUrl;
    }

    public async Task<FastApiExtractionResult> ExtractAsync(
        byte[]? fileBytes,
        string? filename,
        string? contentType,
        string? ocrTextOverride,
        CancellationToken ct = default)
    {
        try
        {
            using var form = new MultipartFormDataContent();
            if (fileBytes is not null && fileBytes.Length > 0)
            {
                var fc = new ByteArrayContent(fileBytes);
                fc.Headers.ContentType = new MediaTypeHeaderValue(contentType ?? "application/octet-stream");
                form.Add(fc, "file", filename ?? "prescription");
            }
            if (!string.IsNullOrWhiteSpace(ocrTextOverride))
                form.Add(new StringContent(ocrTextOverride), "ocr_text_override");

            var resp = await _http.PostAsync($"{_baseUrl}/api/v1/extract", form, ct);
            if (resp.IsSuccessStatusCode)
            {
                var json = await resp.Content.ReadAsStringAsync(ct);
                var parsed = JsonSerializer.Deserialize<FastApiExtractionResult>(json);
                if (parsed is not null) return parsed;
            }
        }
        catch
        {
            // Fall through to deterministic fallback when FastAPI microservice is offline
        }

        var text = ocrTextOverride ??
                   (contentType == "text/plain" && fileBytes is not null
                       ? Encoding.UTF8.GetString(fileBytes)
                       : string.Empty);
        return ParseFallback(text);
    }

    private static FastApiExtractionResult ParseFallback(string rawText)
    {
        var result = new FastApiExtractionResult { RawText = rawText ?? string.Empty, Provider = "dotnet_fallback_parser" };
        if (string.IsNullOrWhiteSpace(rawText)) return result;

        var docMatch = Regex.Match(rawText, @"\bDr\.?\s+[A-Z][A-Za-z.\s]{2,40}");
        if (docMatch.Success) result.DoctorName = docMatch.Value.Trim().Split('\n')[0];

        var strengthRe = new Regex(@"(\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|mL|ml|IU|units?|%))", RegexOptions.IgnoreCase);
        var freqRe = new Regex(@"\b(1-0-1|1-1-1|1-0-0|0-1-0|0-0-1|OD|BD|BID|TDS|TID|QID|HS|WEEKLY)\b", RegexOptions.IgnoreCase);
        var durRe = new Regex(@"(?:x|for)\s*(\d{1,3})\s*(days?|d)", RegexOptions.IgnoreCase);
        var qtyRe = new Regex(@"(?:qty|quantity|#)\s*[:\-]?\s*(\d+(?:\.\d+)?)", RegexOptions.IgnoreCase);
        var followRe = new Regex(@"(?:follow[\s-]?up|review|revisit)\s*(?:in|after)?\s*(\d{1,3})\s*(days?|weeks?|months?)", RegexOptions.IgnoreCase);

        foreach (var rawLine in rawText.Split('\n'))
        {
            var line = rawLine.Trim();
            if (string.IsNullOrEmpty(line)) continue;

            var fu = followRe.Match(line);
            if (fu.Success)
            {
                var dVal = int.Parse(fu.Groups[1].Value);
                var unit = fu.Groups[2].Value.ToLowerInvariant();
                var days = unit.StartsWith('w') ? dVal * 7 : unit.StartsWith('m') ? dVal * 30 : dVal;
                result.AppointmentsOrTests.Add(new FastApiExtractedAppt
                {
                    Kind = "doctor_visit",
                    Title = "Doctor follow-up visit",
                    DaysFromNow = days,
                    ScheduledDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(days)),
                    Notes = line,
                    SourceSnippet = line
                });
                continue;
            }

            if (line.StartsWith("Lab:", StringComparison.OrdinalIgnoreCase))
            {
                result.AppointmentsOrTests.Add(new FastApiExtractedAppt
                {
                    Kind = "lab_test",
                    Title = line[4..].Trim(),
                    DaysFromNow = 30,
                    ScheduledDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(30)),
                    Notes = line,
                    SourceSnippet = line
                });
                continue;
            }

            var sm = strengthRe.Match(line);
            var fm = freqRe.Match(line);
            if (!sm.Success && !fm.Success) continue;

            var clean = Regex.Replace(line, @"^\d+[\).]\s*", "");
            var form = clean.StartsWith("Cap.", StringComparison.OrdinalIgnoreCase) ? "capsule"
                : clean.StartsWith("Syp.", StringComparison.OrdinalIgnoreCase) ? "syrup"
                : clean.StartsWith("Inj.", StringComparison.OrdinalIgnoreCase) ? "injection"
                : "tablet";
            clean = Regex.Replace(clean, @"^(?:Tab|Cap|Syp|Inj)\.?\s+", "", RegexOptions.IgnoreCase);

            var strength = sm.Success ? sm.Groups[1].Value.Trim() : "";
            var name = sm.Success && clean.Contains(strength, StringComparison.OrdinalIgnoreCase)
                ? clean[..clean.IndexOf(strength, StringComparison.OrdinalIgnoreCase)].Trim(' ', '-', ':')
                : clean.Split(' ')[0];

            var freq = fm.Success ? MedicationRuleValidator.NormalizeFrequency(fm.Groups[1].Value) : "OD";
            var times = MedicationRuleValidator.DefaultTimesForFrequency(freq);
            var dm = durRe.Match(line);
            int? durDays = dm.Success ? int.Parse(dm.Groups[1].Value) : null;
            var qm = qtyRe.Match(line);
            double? qty = qm.Success ? double.Parse(qm.Groups[1].Value) : (durDays.HasValue ? durDays.Value * times.Count : null);

            var food = line.Contains("after food", StringComparison.OrdinalIgnoreCase) ? "after_food"
                : line.Contains("before breakfast", StringComparison.OrdinalIgnoreCase) || line.Contains("before food", StringComparison.OrdinalIgnoreCase) ? "before_food"
                : "unspecified";

            result.Medications.Add(new FastApiExtractedMed
            {
                DrugNameAsWritten = name,
                Strength = strength,
                Form = form,
                Frequency = freq,
                ScheduleTimes = times,
                FoodTiming = food,
                DurationDays = durDays,
                Quantity = qty,
                Confidence = (sm.Success && fm.Success) ? 0.94 : 0.72,
                SourceSnippets = new Dictionary<string, string>
                {
                    ["drug_name_as_written"] = name,
                    ["strength"] = strength,
                    ["frequency"] = fm.Success ? fm.Groups[1].Value : ""
                }
            });
        }
        return result;
    }
}
