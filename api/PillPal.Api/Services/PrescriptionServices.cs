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

        var strengthRe = new Regex(@"(\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|mL|ml|IU|units?|%)(?:\s*(?:/|\+)\s*\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|mL|ml|IU|units?|%))?)", RegexOptions.IgnoreCase);
        var freqRe = new Regex(@"\b(1-0-1|1-1-1|1-0-0|0-1-0|0-0-1|1-1-0|0-1-1|1-1-1-1|OD|BD|BID|TDS|TID|QID|HS|WEEKLY|two\s+times(?:\s+(?:a\s+)?day)?|2\s*times(?:\s+(?:a\s+)?day)?|three\s+times(?:\s+(?:a\s+)?day)?|3\s*times(?:\s+(?:a\s+)?day)?|once(?:\s+(?:a\s+)?(?:day|daily))?|twice(?:\s+(?:a\s+)?(?:day|daily))?|thrice(?:\s+(?:a\s+)?(?:day|daily))?)\b", RegexOptions.IgnoreCase);
        var durRe = new Regex(@"(?:x|for)[\s;]*(\d{1,3})[\s;]*(days?|d|weeks?|wks?|months?|mos?)", RegexOptions.IgnoreCase);
        var qtyRe = new Regex(@"(?:qty|quantity|total|#)\s*[:\-]?\s*(\d+(?:\.\d+)?)", RegexOptions.IgnoreCase);
        var followRe = new Regex(@"(?:follow[\s-]?up|review|revisit)\s*(?:in|after)?\s*(\d{1,3})\s*(days?|weeks?|months?)", RegexOptions.IgnoreCase);
        var verbPrefixRe = new Regex(@"^(?:Start|Take|Continue|Resume|Give|Apply|Use|Rx\s*:?)\s+", RegexOptions.IgnoreCase);
        var formPrefixRe = new Regex(@"^(Tab|Tablet|Tabs|Cap|Capsule|Caps|Syp|Syrup|Inj|Injection|Inh|Inhaler|Drop|Drops|Cream|Oint|Patch)\.?\s+", RegexOptions.IgnoreCase);
        var clauseCutRe = new Regex(@"(?:\b(?:two\s+times|three\s+times|once|twice|thrice|OD|BD|BID|TDS|TID|QID|HS|WEEKLY|before\s+(?:food|breakfast|meals)|after\s+(?:food|breakfast|meals|dinner)|with\s+(?:food|meal)|empty\s+stomach)\b|\b(?:1-0-1|1-1-1|1-0-0|0-1-0|0-0-1|1-1-0|0-1-1|1-1-1-1)\b|(?:x|for)[\s;]*\d+|\(?\bqty\b|#\s*\d)", RegexOptions.IgnoreCase);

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

            var clean = Regex.Replace(line, @"^\s*(?:\d+[\).:\-]\s*|[•\-*]\s*)", "");
            clean = verbPrefixRe.Replace(clean, "").Trim();

            var formMatch = formPrefixRe.Match(clean);
            var form = "tablet";
            if (formMatch.Success)
            {
                var fk = formMatch.Groups[1].Value.ToLowerInvariant();
                form = fk.StartsWith("cap") ? "capsule"
                    : fk.StartsWith("syp") || fk.StartsWith("syr") ? "syrup"
                    : fk.StartsWith("inj") ? "injection"
                    : fk.StartsWith("inh") ? "inhaler"
                    : fk.StartsWith("drop") ? "drops"
                    : fk.StartsWith("cream") || fk.StartsWith("oint") ? "cream"
                    : fk.StartsWith("patch") ? "patch"
                    : "tablet";
                clean = clean[formMatch.Length..].Trim();
            }

            var sm = strengthRe.Match(line);
            var freqMatches = freqRe.Matches(line);
            if (!sm.Success && freqMatches.Count == 0 && !formMatch.Success) continue;

            // Pick explicit code (e.g. 1-0-1 / BD / OD) if present, else phrase (two times day / once)
            Match? chosenFreq = null;
            foreach (Match candidate in freqMatches)
            {
                if (Regex.IsMatch(candidate.Value, @"^(?:1-0-1|1-1-1|1-0-0|0-1-0|0-0-1|1-1-0|0-1-1|1-1-1-1|OD|BD|BID|TDS|TID|QID|HS|WEEKLY)$", RegexOptions.IgnoreCase))
                    chosenFreq = candidate;
            }
            chosenFreq ??= freqMatches.Count > 0 ? freqMatches[0] : null;

            var cutIdx = clean.Length;
            var cleanStrengthMatch = strengthRe.Match(clean);
            if (cleanStrengthMatch.Success && cleanStrengthMatch.Index > 0)
                cutIdx = Math.Min(cutIdx, cleanStrengthMatch.Index);
            var cutMatch = clauseCutRe.Match(clean);
            if (cutMatch.Success && cutMatch.Index > 0)
                cutIdx = Math.Min(cutIdx, cutMatch.Index);

            var headPart = clean[..cutIdx].Trim(' ', '-', ':', '.', ',');
            var strength = sm.Success ? sm.Groups[1].Value.Trim() : "";
            var strengthSnippet = strength;
            if (string.IsNullOrEmpty(strength))
            {
                var bareStrength = Regex.Match(headPart, @"\s+(\d{1,4}(?:\.\d+)?)$");
                if (bareStrength.Success && double.TryParse(bareStrength.Groups[1].Value, out var mgVal) && mgVal is >= 1 and <= 2000)
                {
                    strengthSnippet = bareStrength.Groups[1].Value;
                    strength = $"{strengthSnippet} mg";
                    headPart = headPart[..bareStrength.Index].Trim(' ', '-', ':', '.', ',');
                }
            }

            var name = Regex.Replace(headPart, @"\s+", " ").Trim(' ', '-', ':', '.', ',');
            if (string.IsNullOrWhiteSpace(name)) continue;
            if (name == name.ToLowerInvariant())
            {
                name = string.Join(" ", name.Split(' ', StringSplitOptions.RemoveEmptyEntries)
                    .Select(w => char.ToUpperInvariant(w[0]) + w[1..]));
            }

            var rawFreq = chosenFreq is not null ? chosenFreq.Value : "OD";
            var lowerFreq = rawFreq.ToLowerInvariant();
            var normFreq = lowerFreq.Contains("two") || lowerFreq.Contains("2") || lowerFreq.Contains("twice")
                ? "BD"
                : lowerFreq.Contains("three") || lowerFreq.Contains("3") || lowerFreq.Contains("thrice")
                    ? "TDS"
                    : lowerFreq.Contains("once")
                        ? "OD"
                        : MedicationRuleValidator.NormalizeFrequency(rawFreq);
            var times = MedicationRuleValidator.DefaultTimesForFrequency(normFreq);

            var durMatches = durRe.Matches(line);
            int? durDays = null;
            if (durMatches.Count > 0)
            {
                var dmLast = durMatches[^1];
                var dv = int.Parse(dmLast.Groups[1].Value);
                var du = dmLast.Groups[2].Value.ToLowerInvariant();
                durDays = du.StartsWith('w') ? dv * 7 : du.StartsWith('m') ? dv * 30 : dv;
            }
            var qm = qtyRe.Match(line);
            double? qty = qm.Success ? double.Parse(qm.Groups[1].Value) : (durDays.HasValue ? durDays.Value * times.Count : null);

            var food = line.Contains("after food", StringComparison.OrdinalIgnoreCase) || line.Contains("after meal", StringComparison.OrdinalIgnoreCase) ? "after_food"
                : line.Contains("before breakfast", StringComparison.OrdinalIgnoreCase) || line.Contains("before food", StringComparison.OrdinalIgnoreCase) || line.Contains("empty stomach", StringComparison.OrdinalIgnoreCase) ? "before_food"
                : line.Contains("with food", StringComparison.OrdinalIgnoreCase) || line.Contains("with meal", StringComparison.OrdinalIgnoreCase) ? "with_food"
                : "unspecified";

            var snippets = new Dictionary<string, string>();
            snippets["drug_name_as_written"] = name;
            if (!string.IsNullOrWhiteSpace(strengthSnippet)) snippets["strength"] = strengthSnippet;
            if (chosenFreq is not null) snippets["frequency"] = rawFreq;

            result.Medications.Add(new FastApiExtractedMed
            {
                DrugNameAsWritten = name,
                Strength = strength,
                Form = form,
                Frequency = normFreq,
                ScheduleTimes = times,
                FoodTiming = food,
                DurationDays = durDays,
                Quantity = qty,
                Confidence = (!string.IsNullOrWhiteSpace(strength) && chosenFreq is not null) ? 0.94 : 0.72,
                SourceSnippets = snippets
            });
        }
        return result;
    }
}
