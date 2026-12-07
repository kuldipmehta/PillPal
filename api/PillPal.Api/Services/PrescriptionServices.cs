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

    public async Task<FastApiAssistantParseResult> ParseAssistantAsync(
        string message,
        string language,
        IEnumerable<(string Id, string Name, string Strength)> existingMeds,
        string? ocrContext,
        CancellationToken ct = default)
    {
        var existingList = existingMeds.Select(m => new { id = m.Id, drug_name_as_written = m.Name, strength = m.Strength }).ToList();
        try
        {
            if (!string.IsNullOrWhiteSpace(_baseUrl))
            {
                var body = JsonSerializer.Serialize(new
                {
                    message,
                    language,
                    existing_medications = existingList,
                    ocr_context = ocrContext
                });
                using var content = new StringContent(body, Encoding.UTF8, "application/json");
                var resp = await _http.PostAsync($"{_baseUrl}/api/v1/assistant/parse", content, ct);
                if (resp.IsSuccessStatusCode)
                {
                    var json = await resp.Content.ReadAsStringAsync(ct);
                    var parsed = JsonSerializer.Deserialize<FastApiAssistantParseResult>(json);
                    if (parsed is not null) return parsed;
                }
            }
        }
        catch
        {
            // Fall through to local deterministic .NET assistant parser
        }

        return ParseAssistantFallback(message, language, existingMeds.ToList());
    }

    private static readonly Dictionary<string, string> SaltGroups = new(StringComparer.OrdinalIgnoreCase)
    {
        ["metformin"] = "metformin", ["glycomet"] = "metformin", ["gluconorm"] = "metformin", ["obimet"] = "metformin",
        ["telmisartan"] = "telmisartan", ["telma"] = "telmisartan", ["telmikind"] = "telmisartan", ["tazloc"] = "telmisartan",
        ["amlodipine"] = "amlodipine", ["amlogard"] = "amlodipine", ["stamlo"] = "amlodipine",
        ["atorvastatin"] = "atorvastatin", ["atorva"] = "atorvastatin", ["tonact"] = "atorvastatin",
        ["rosuvastatin"] = "rosuvastatin", ["rosuvas"] = "rosuvastatin",
        ["pantoprazole"] = "pantoprazole", ["pantocid"] = "pantoprazole", ["pan"] = "pantoprazole",
        ["paracetamol"] = "paracetamol", ["dolo"] = "paracetamol", ["crocin"] = "paracetamol",
        ["glimepiride"] = "glimepiride", ["amaryl"] = "glimepiride",
        ["losartan"] = "losartan", ["losar"] = "losartan",
        ["ecosprin"] = "aspirin", ["aspirin"] = "aspirin",
    };

    public async Task<RxDiffResultDto> ComputeRxDiffAsync(
        string language,
        IEnumerable<(string Name, string Strength, string Frequency, string FoodTiming)> incomingMeds,
        IEnumerable<(string Id, string Name, string Strength, string Frequency, string FoodTiming)> existingMeds,
        CancellationToken ct = default)
    {
        var incList = incomingMeds.Select(m => new
        {
            drug_name_as_written = m.Name,
            strength = m.Strength,
            frequency = m.Frequency,
            food_timing = m.FoodTiming
        }).ToList();
        var exList = existingMeds.Select(m => new
        {
            id = m.Id,
            drug_name_as_written = m.Name,
            strength = m.Strength,
            frequency = m.Frequency,
            food_timing = m.FoodTiming
        }).ToList();

        try
        {
            if (!string.IsNullOrWhiteSpace(_baseUrl))
            {
                var body = JsonSerializer.Serialize(new { language, incoming_medications = incList, existing_medications = exList });
                using var content = new StringContent(body, Encoding.UTF8, "application/json");
                var resp = await _http.PostAsync($"{_baseUrl}/api/v1/rx/diff", content, ct);
                if (resp.IsSuccessStatusCode)
                {
                    var json = await resp.Content.ReadAsStringAsync(ct);
                    var parsed = JsonSerializer.Deserialize<RxDiffResultDto>(json);
                    if (parsed is not null) return parsed;
                }
            }
        }
        catch
        {
            // Fall through to deterministic .NET diff fallback
        }

        var lang = (language ?? "en").ToLowerInvariant();
        var existingList = existingMeds.ToList();
        var items = new List<RxDiffItemDto>();
        foreach (var inc in incomingMeds)
        {
            var (incClean, incSalt) = NormDrugToken(inc.Name);
            var incLabel = $"{inc.Name} {inc.Strength}".Trim();
            var matched = existingList.FirstOrDefault(ex =>
            {
                var (exClean, _) = NormDrugToken(ex.Name);
                return !string.IsNullOrEmpty(incClean) && !string.IsNullOrEmpty(exClean) &&
                       (incClean == exClean || (incClean.Length >= 4 && (incClean.Contains(exClean) || exClean.Contains(incClean))));
            });

            if (matched != default)
            {
                var exLabel = $"{matched.Name} {matched.Strength}".Trim();
                if (!string.Equals(matched.Strength?.Trim(), inc.Strength?.Trim(), StringComparison.OrdinalIgnoreCase))
                {
                    items.Add(new RxDiffItemDto
                    {
                        ChangeType = "strength_changed",
                        DrugName = inc.Name,
                        PreviousLabel = exLabel,
                        NewLabel = incLabel,
                        Summary = lang == "gu" ? $"{matched.Name}: માપ બદલાયું ({matched.Strength} → {inc.Strength})"
                            : lang == "hi" ? $"{matched.Name}: खुराक बदली ({matched.Strength} → {inc.Strength})"
                            : $"{matched.Name}: strength changed ({matched.Strength} → {inc.Strength})"
                    });
                }
                else if (!string.Equals(matched.Frequency, inc.Frequency, StringComparison.OrdinalIgnoreCase))
                {
                    items.Add(new RxDiffItemDto
                    {
                        ChangeType = "schedule_changed",
                        DrugName = inc.Name,
                        PreviousLabel = exLabel,
                        NewLabel = incLabel,
                        Summary = $"{matched.Name}: schedule changed ({matched.Frequency} → {inc.Frequency})"
                    });
                }
                else
                {
                    items.Add(new RxDiffItemDto
                    {
                        ChangeType = "unchanged",
                        DrugName = inc.Name,
                        PreviousLabel = exLabel,
                        NewLabel = incLabel,
                        Summary = $"{incLabel} matches active routine"
                    });
                }
                continue;
            }

            var sameSalt = incSalt is null ? default : existingList.FirstOrDefault(ex => NormDrugToken(ex.Name).Salt == incSalt);
            if (sameSalt != default)
            {
                var exLabel = $"{sameSalt.Name} {sameSalt.Strength}".Trim();
                items.Add(new RxDiffItemDto
                {
                    ChangeType = "possible_duplicate_salt",
                    DrugName = inc.Name,
                    PreviousLabel = exLabel,
                    NewLabel = incLabel,
                    Summary = lang == "gu" ? $"{incLabel} અને ચાલુ {exLabel} માં સમાન ઘટક ({incSalt}) હોઈ શકે છે."
                        : lang == "hi" ? $"{incLabel} और सक्रिय {exLabel} में समान सॉल्ट ({incSalt}) हो सकता है।"
                        : $"{incLabel} may share active ingredient ({incSalt}) with active {exLabel}."
                });
            }
            else
            {
                items.Add(new RxDiffItemDto
                {
                    ChangeType = "added",
                    DrugName = inc.Name,
                    NewLabel = incLabel,
                    Summary = lang == "gu" ? $"નવી દવા ઉમેરાઈ: {incLabel}"
                        : lang == "hi" ? $"नई दवा जोड़ी गई: {incLabel}"
                        : $"New medicine added: {incLabel}"
                });
            }
        }

        var changes = items.Count(i => i.ChangeType != "unchanged");
        return new RxDiffResultDto
        {
            Provider = "dotnet_rx_diff",
            Summary = lang == "gu" ? $"ચાલુ દવાઓ સાથે સરખામણી: {changes} ફેરફાર / નવી દવા."
                : lang == "hi" ? $"सक्रिय रूटीन से तुलना: {changes} बदलाव / नई दवा।"
                : $"Compared with your active routine: {changes} change(s) or new item(s) detected.",
            Items = items
        };
    }

    private static (string Clean, string? Salt) NormDrugToken(string name)
    {
        var clean = Regex.Replace((name ?? "").ToLowerInvariant(), @"\b\d+(?:\.\d+)?\s*(?:mg|mcg|ml|g|iu)\b", " ");
        clean = Regex.Replace(clean, @"\b(?:tab|tablet|tablets|cap|capsule|syp|syrup|inj|dr)\b", " ");
        clean = Regex.Replace(clean, @"[^a-z0-9]+", " ").Trim();
        var first = clean.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? string.Empty;
        SaltGroups.TryGetValue(first, out var salt);
        return (clean, salt);
    }

    public async Task<PreBriefResultDto> GeneratePreBriefAsync(
        string personName,
        string language,
        int days,
        int totalEvents,
        int taken,
        int skipped,
        int missed,
        double adherenceRatePercent,
        int morningMissed,
        int noonMissed,
        int nightMissed,
        string? latestBp,
        string? avgBp,
        string? latestSugar,
        int? avgSugarMgDl,
        double? latestWeightKg,
        CancellationToken ct = default)
    {
        try
        {
            if (!string.IsNullOrWhiteSpace(_baseUrl))
            {
                var body = JsonSerializer.Serialize(new
                {
                    person_name = personName,
                    language,
                    days,
                    total_events = totalEvents,
                    taken,
                    skipped,
                    missed,
                    adherence_rate_percent = adherenceRatePercent,
                    morning_missed = morningMissed,
                    noon_missed = noonMissed,
                    night_missed = nightMissed,
                    latest_bp = latestBp,
                    avg_bp = avgBp,
                    latest_sugar = latestSugar,
                    avg_sugar_mg_dl = avgSugarMgDl,
                    latest_weight_kg = latestWeightKg
                });
                using var content = new StringContent(body, Encoding.UTF8, "application/json");
                var resp = await _http.PostAsync($"{_baseUrl}/api/v1/insights/pre-brief", content, ct);
                if (resp.IsSuccessStatusCode)
                {
                    var json = await resp.Content.ReadAsStringAsync(ct);
                    var parsed = JsonSerializer.Deserialize<PreBriefResultDto>(json);
                    if (parsed is not null) return parsed;
                }
            }
        }
        catch
        {
            // Fall through to deterministic .NET pre-brief fallback
        }

        var lang = (language ?? "en").ToLowerInvariant();
        string? weakest = null;
        var maxMiss = Math.Max(morningMissed, Math.Max(noonMissed, nightMissed));
        if (maxMiss > 0)
            weakest = maxMiss == nightMissed ? "night" : maxMiss == noonMissed ? "noon" : "morning";

        var tips = new List<string>();
        string summary;
        string disclaimer;
        if (lang == "gu")
        {
            summary = $"છેલ્લા {days} દિવસમાં {personName} નું દવા પાલન {adherenceRatePercent}% રહ્યું ({taken} લીધી, {missed} ચૂકી).";
            if (!string.IsNullOrEmpty(avgBp ?? latestBp)) summary += $" BP: {avgBp ?? latestBp} mmHg.";
            if (avgSugarMgDl.HasValue) summary += $" સરેરાશ શુગર: {avgSugarMgDl} mg/dL.";
            if (weakest is not null) tips.Add($"{(weakest == "night" ? "રાત" : weakest == "noon" ? "બપોર" : "સવાર")} ના ડોઝ વધુ ({maxMiss} વખત) ચૂક્યા છે — ભોજનનો સમય ૧૫-૩૦ મિનિટ ખસેડો.");
            disclaimer = "આ માત્ર નોંધાયેલા રિમાઇન્ડર અને હેલ્થ રીડિંગ્સનો સારાંશ છે — કોઈ તબીબી સલાહ નથી.";
        }
        else if (lang == "hi")
        {
            summary = $"पिछले {days} दिनों में {personName} का दवा पालन {adherenceRatePercent}% रहा ({taken} ली गईं, {missed} छूटीं)।";
            if (!string.IsNullOrEmpty(avgBp ?? latestBp)) summary += $" BP: {avgBp ?? latestBp} mmHg।";
            if (avgSugarMgDl.HasValue) summary += $" औसत शुगर: {avgSugarMgDl} mg/dL।";
            if (weakest is not null) tips.Add($"{(weakest == "night" ? "रात" : weakest == "noon" ? "दोपहर" : "सुबह")} की खुराक अधिक ({maxMiss} बार) छूटी — भोजन समय 15-30 मिनट समायोजित करें।");
            disclaimer = "यह केवल दर्ज रिमाइंडर और वाइटल्स का सारांश है — चिकित्सीय सलाह नहीं है।";
        }
        else
        {
            summary = $"Over the last {days} days, {personName} achieved {adherenceRatePercent}% adherence ({taken} taken, {missed} missed, {skipped} skipped).";
            if (!string.IsNullOrEmpty(avgBp ?? latestBp)) summary += $" BP avg/latest: {avgBp ?? latestBp} mmHg.";
            if (avgSugarMgDl.HasValue) summary += $" Sugar avg: {avgSugarMgDl} mg/dL.";
            if (weakest is not null) tips.Add($"{char.ToUpperInvariant(weakest[0])}{weakest[1..]} doses were missed most often ({maxMiss}x) — consider adjusting Meal Settings by 15–30 minutes.");
            disclaimer = "Summary of recorded reminders and vitals only — not medical advice. Discuss changes with your doctor.";
        }

        return new PreBriefResultDto
        {
            Provider = "dotnet_insights_summarizer",
            Summary = summary,
            RoutineTips = tips,
            WeakestSlot = weakest,
            Disclaimer = disclaimer
        };
    }

    private static string NormalizeIndicDigits(string input)
    {
        if (string.IsNullOrEmpty(input)) return string.Empty;
        var sb = new StringBuilder(input.Length);
        foreach (var ch in input)
        {
            if (ch is >= '૦' and <= '૯') sb.Append((char)('0' + (ch - '૦')));
            else if (ch is >= '०' and <= '९') sb.Append((char)('0' + (ch - '०')));
            else sb.Append(ch);
        }
        return sb.ToString();
    }

    private static FastApiAssistantParseResult ParseAssistantFallback(
        string message,
        string language,
        List<(string Id, string Name, string Strength)> existingMeds)
    {
        var norm = NormalizeIndicDigits(message).Trim();
        var lower = norm.ToLowerInvariant();

        var hasTook = (Regex.IsMatch(lower, @"\b(took|i\s+took|taken|already\s+took|lidhi|lidhu|khadhi|le\s+li|le\s+liya|kha\s+li)\b") ||
                       lower.Contains("લીધી") || lower.Contains("લીધું") || lower.Contains("ખાધી") ||
                       lower.Contains("ली है") || lower.Contains("लिया") || lower.Contains("खाई") || lower.Contains("दवा ली")) &&
                      !Regex.IsMatch(lower, @"\b(add|start|prescribe)\b") && !lower.Contains("ઉમેરો") && !lower.Contains("जोड़ें");
        var bpLogMatch = Regex.Match(lower, @"(?:\bbp\b|blood\s*pressure|બીપી|बीपी)\s*[:\-is]*\s*(\d{2,3})\s*/\s*(\d{2,3})");
        if (!bpLogMatch.Success) bpLogMatch = Regex.Match(lower, @"\b(\d{2,3})\s*/\s*(\d{2,3})\b");
        var sugLogMatch = Regex.Match(lower, @"(?:\bsugar\b|\bglucose\b|\bfbs\b|\bppbs\b|\brbs\b|શુગર|સુગર|शुगर)\s*[:\-is]*\s*(\d{2,3})");
        var wtLogMatch = Regex.Match(lower, @"(?:\bweight\b|\bwt\b|વજન|वजन)\s*[:\-is]*\s*(\d{2,3}(?:\.\d+)?)\s*(?:kg|kgs)?");
        int? logSys = null, logDia = null, logSugar = null;
        double? logWt = null;
        if (bpLogMatch.Success && int.TryParse(bpLogMatch.Groups[1].Value, out var sv) && int.TryParse(bpLogMatch.Groups[2].Value, out var dv) && sv is >= 60 and <= 260 && dv is >= 30 and <= 180)
        {
            logSys = sv; logDia = dv;
        }
        if (sugLogMatch.Success && int.TryParse(sugLogMatch.Groups[1].Value, out var sgv) && sgv is >= 30 and <= 800)
            logSugar = sgv;
        if (wtLogMatch.Success && double.TryParse(wtLogMatch.Groups[1].Value, out var wtv) && wtv is >= 10 and <= 300)
            logWt = wtv;

        if (hasTook || logSys.HasValue || logSugar.HasValue || logWt.HasValue)
        {
            string? slot = null;
            if (hasTook)
            {
                if (Regex.IsMatch(lower, @"\b(morning|savare|savar|subah|breakfast)\b") || lower.Contains("સવાર") || lower.Contains("सुबह")) slot = "morning";
                else if (Regex.IsMatch(lower, @"\b(noon|afternoon|bapore|dopahar|lunch)\b") || lower.Contains("બપોર") || lower.Contains("दोपहर")) slot = "noon";
                else if (Regex.IsMatch(lower, @"\b(night|bedtime|dinner|raatre|raat|sham)\b") || lower.Contains("રાત") || lower.Contains("रात")) slot = "night";
                else slot = "all";
            }
            var sugCtx = lower.Contains("after") || lower.Contains("pp") || lower.Contains("જમ્યા પછી") || lower.Contains("खाने के बाद") ? "after_meal" : "fasting";
            return new FastApiAssistantParseResult
            {
                Intent = "log_action",
                Provider = "dotnet_talk_to_log",
                Reply = language == "gu" ? "નોંધ તૈયાર છે. સેવ કરવા નીચે 'Save Log' દબાવો."
                    : language == "hi" ? "लॉग तैयार है। सेव करने के लिए नीचे 'Save Log' दबाएँ।"
                    : "Ready to log. Review below and tap Save Log to record it.",
                LogDraft = new LogActionDraftDto
                {
                    MarkDoseTaken = hasTook,
                    DoseSlot = slot,
                    Systolic = logSys,
                    Diastolic = logDia,
                    BloodSugarMgDl = logSugar,
                    SugarContext = sugCtx,
                    WeightKg = logWt,
                    Note = norm.Length > 140 ? norm[..140] : norm
                },
                NeedsUserConfirmation = true
            };
        }

        var isQuestion = lower.Contains('?') ||
                         Regex.IsMatch(lower, @"\b(what|which|when|how many|missed|running out|tonight|today|tomorrow|schedule|summary)\b") ||
                         lower.Contains("કઈ દવા") || lower.Contains("આજે") || lower.Contains("ક્યારે") ||
                         lower.Contains("कौन सी दवा") || lower.Contains("आज") || lower.Contains("कब");

        if (isQuestion)
        {
            return new FastApiAssistantParseResult
            {
                Intent = "routine_question",
                Provider = "dotnet_fallback_assistant",
                Reply = string.Empty,
                NeedsUserConfirmation = false
            };
        }

        var isRefill = Regex.IsMatch(lower, @"\b(refill|stock|add more|bought|restock)\b") ||
                       lower.Contains("રિફિલ") || lower.Contains("સ્ટોક") ||
                       lower.Contains("रिफिल") || lower.Contains("स्टॉक");

        var morning = Regex.IsMatch(lower, @"\b(morning|savare|savar|subah|breakfast|1-0-0|1-0-1|1-1-1|1-1-0|od|bd|bid|tds|tid)\b") ||
                      lower.Contains("સવારે") || lower.Contains("સવાર") || lower.Contains("सुबह");
        var noon = Regex.IsMatch(lower, @"\b(noon|afternoon|bapore|bapor|dopahar|lunch|0-1-0|1-1-1|1-1-0|0-1-1|tds|tid)\b") ||
                   lower.Contains("બપોરે") || lower.Contains("બપોર") || lower.Contains("दोपहर");
        var night = Regex.IsMatch(lower, @"\b(night|bedtime|dinner|evening|raatre|ratre|raat|sham|0-0-1|1-0-1|1-1-1|0-1-1|bd|bid|tds|tid|hs)\b") ||
                    lower.Contains("રાત્રે") || lower.Contains("રાતે") || lower.Contains("રાત") || lower.Contains("સાંજે") ||
                    lower.Contains("रात") || lower.Contains("शाम");
        var slotExplicit = morning || noon || night;
        if (!slotExplicit) morning = true;

        var times = new List<string>();
        if (morning) times.Add("08:00");
        if (noon) times.Add("13:00");
        if (night) times.Add("20:00");

        var food = (Regex.IsMatch(lower, @"\b(before\s+food|before\s+breakfast|before\s+meal|empty\s+stomach|b/f|jamya\s+pahela|jamya\s+pehla|khane\s+se\s+pehle|bhukhya\s+pete|khali\s+pet)\b") ||
                    lower.Contains("જમ્યા પહેલા") || lower.Contains("નાસ્તા પહેલા") || lower.Contains("ભૂખ્યા પેટે") ||
                    lower.Contains("खाने से पहले") || lower.Contains("खाली पेट"))
            ? "before_food"
            : (Regex.IsMatch(lower, @"\b(with\s+food|with\s+meal)\b") || lower.Contains("જમવા સાથે") || lower.Contains("खाने के साथ"))
                ? "with_food"
                : "after_food";

        int? durDays = null;
        var dm = Regex.Match(norm, @"\b(\d{1,3})\s*(days?|divas|din|weeks?|wks?|months?|mos?|દિવસ|दिन|અઠવાડિયા|हफ्ते|મહિના|महीने)", RegexOptions.IgnoreCase);
        if (dm.Success && int.TryParse(dm.Groups[1].Value, out var dVal))
        {
            var u = dm.Groups[2].Value.ToLowerInvariant();
            durDays = u.StartsWith('w') || u.Contains("અઠવાડ") || u.Contains("हफ्त") ? dVal * 7
                : u.StartsWith('m') || u.Contains("મહિન") || u.Contains("महीन") ? dVal * 30
                : dVal;
        }

        double? qty = null;
        var qm = Regex.Match(norm, @"(?:qty|quantity|stock|total|refill|add)?\s*[:\-]?\s*(\d{1,4}(?:\.\d+)?)\s*(tablets?|tabs?|capsules?|caps?|goli|golis|strips?|units?|ગોળી|ગોળીઓ|गोली|गोलियां)", RegexOptions.IgnoreCase);
        if (qm.Success && double.TryParse(qm.Groups[1].Value, out var qVal))
        {
            qty = qm.Groups[2].Value.ToLowerInvariant().Contains("strip") ? qVal * 10 : qVal;
        }
        else if (durDays.HasValue)
        {
            qty = durDays.Value * times.Count;
        }

        var stripped = norm;
        if (dm.Success) stripped = stripped.Replace(dm.Value, " ");
        if (qm.Success) stripped = stripped.Replace(qm.Value, " ");

        var sm = Regex.Match(stripped, @"\b(\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|ml|iu|units?|%))\b", RegexOptions.IgnoreCase);
        var strength = sm.Success ? sm.Groups[1].Value.Trim() : "";
        if (sm.Success) stripped = stripped.Replace(sm.Value, " ");

        stripped = Regex.Replace(stripped, @"\b(please|add|start|take|refill|stock|umero|lakho|jodo|che|chhe|hai|hain|mate|liye|for|with|and|ane|aur|tab|tablet|tablets|cap|capsule|syp|syrup|goli|golis|morning|afternoon|noon|night|evening|savare|bapore|raatre|raat|subah|dopahar|sham|before|after|food|meal|meals|breakfast|dinner|jamya|pahela|pachi|pehle|baad|od|bd|bid|tds|tid|hs|1-0-1|1-1-1|1-0-0|0-1-0|0-0-1)\b", " ", RegexOptions.IgnoreCase);
        foreach (var gu in new[] { "સવારે", "બપોરે", "રાત્રે", "રાતે", "જમ્યા", "પહેલા", "પછી", "દિવસ", "માટે", "ઉમેરો", "ગોળી", "રિફિલ", "સ્ટોક", "સુબહ", "सुबह", "दोपहर", "रात", "खाने", "से", "पहले", "बाद", "दिन", "के", "लिए", "जोड़ें", "रिफिल", "स्टॉक" })
            stripped = stripped.Replace(gu, " ");

        if (string.IsNullOrEmpty(strength))
        {
            var bare = Regex.Match(stripped, @"\b(\d{1,4}(?:\.\d+)?)\b");
            if (bare.Success && double.TryParse(bare.Groups[1].Value, out var bv) && bv is >= 1 and <= 2000)
            {
                strength = $"{bare.Groups[1].Value} mg";
                stripped = stripped.Replace(bare.Value, " ");
            }
        }

        var drugName = Regex.Replace(stripped, @"[\s,.:;\-]+", " ").Trim();
        var matched = existingMeds.FirstOrDefault(m =>
            !string.IsNullOrWhiteSpace(m.Name) &&
            (string.Equals(m.Name, drugName, StringComparison.OrdinalIgnoreCase) ||
             (m.Name.Length >= 4 && lower.Contains(m.Name.ToLowerInvariant()))));

        if (string.IsNullOrWhiteSpace(drugName) && matched != default)
            drugName = matched.Name;

        if (string.IsNullOrWhiteSpace(drugName) || drugName.Length < 2)
        {
            return new FastApiAssistantParseResult
            {
                Intent = "clarify",
                Provider = "dotnet_fallback_assistant",
                Reply = language == "gu"
                    ? "કૃપા કરીને દવાનું નામ, સમય (સવાર/રાત) અને દિવસ લખો અથવા બોલો."
                    : language == "hi"
                        ? "कृपया दवा का नाम, समय (सुबह/रात) और दिन लिखें या बोलें।"
                        : "Please say or type the medicine name, timing, and days.",
                MissingFields = new() { "drug_name" },
                SuggestedChips = new() { "morning", "after_food", "15_days" },
                NeedsUserConfirmation = true
            };
        }

        if (drugName == drugName.ToLowerInvariant())
            drugName = char.ToUpperInvariant(drugName[0]) + drugName[1..];

        var mode = matched != default && (isRefill || !slotExplicit) ? "refill" : "add";
        var draft = new AssistantMedicationDraftDto
        {
            DrugNameAsWritten = drugName,
            Strength = string.IsNullOrEmpty(strength) && matched != default ? matched.Strength : strength,
            Form = lower.Contains("syrup") || lower.Contains("syp") || lower.Contains("સીરપ") || lower.Contains("सिरप") ? "syrup" : "tablet",
            Frequency = $"{(morning ? 1 : 0)}-{(noon ? 1 : 0)}-{(night ? 1 : 0)}",
            Morning = morning,
            Noon = noon,
            Night = night,
            ScheduleTimes = times,
            FoodTiming = food,
            DurationDays = durDays,
            Quantity = qty,
            MatchedExistingMedId = matched != default ? matched.Id : null,
            MatchedExistingMedName = matched != default ? matched.Name : null,
            ActionMode = mode
        };

        return new FastApiAssistantParseResult
        {
            Intent = mode == "refill" ? "refill" : "add_medication",
            Provider = "dotnet_fallback_assistant",
            Reply = language == "gu"
                ? $"{draft.DrugNameAsWritten} {draft.Strength} માટે ડ્રાફ્ટ તૈયાર છે. Confirm દબાવશો ત્યારે જ સ્ટોક ભરાશે."
                : language == "hi"
                    ? $"{draft.DrugNameAsWritten} {draft.Strength} का ड्राफ्ट तैयार है। Confirm दबाने पर ही स्टॉक भरेगा।"
                    : $"Draft ready for {draft.DrugNameAsWritten} {draft.Strength}. Review below and tap Confirm to fill stock.",
            Medications = new() { draft },
            SuggestedChips = new() { "morning", "noon", "night", "before_food", "after_food", "15_days", "30_days" },
            NeedsUserConfirmation = true
        };
    }

    public async Task<FastApiAssistantPhotoResult> ParseAssistantPhotoAsync(
        byte[]? fileBytes,
        string? filename,
        string? contentType,
        string? ocrTextOverride,
        string message,
        string language,
        IEnumerable<(string Id, string Name, string Strength)> existingMeds,
        CancellationToken ct = default)
    {
        var existingList = existingMeds.Select(m => new { id = m.Id, drug_name_as_written = m.Name, strength = m.Strength }).ToList();
        try
        {
            if (!string.IsNullOrWhiteSpace(_baseUrl))
            {
                using var form = new MultipartFormDataContent();
                if (fileBytes is not null && fileBytes.Length > 0)
                {
                    var fc = new ByteArrayContent(fileBytes);
                    fc.Headers.ContentType = new MediaTypeHeaderValue(contentType ?? "application/octet-stream");
                    form.Add(fc, "file", filename ?? "prescription.jpg");
                }
                form.Add(new StringContent(message ?? string.Empty), "message");
                form.Add(new StringContent(string.IsNullOrWhiteSpace(language) ? "en" : language), "language");
                form.Add(new StringContent(JsonSerializer.Serialize(existingList)), "existing_medications_json");
                if (!string.IsNullOrWhiteSpace(ocrTextOverride))
                    form.Add(new StringContent(ocrTextOverride), "ocr_text_override");

                var resp = await _http.PostAsync($"{_baseUrl}/api/v1/assistant/parse-photo", form, ct);
                if (resp.IsSuccessStatusCode)
                {
                    var json = await resp.Content.ReadAsStringAsync(ct);
                    var parsed = JsonSerializer.Deserialize<FastApiAssistantPhotoResult>(json);
                    if (parsed is not null) return parsed;
                }
            }
        }
        catch
        {
            // Fall through to deterministic .NET photo/text fallback
        }

        var text = ocrTextOverride ??
                   (contentType == "text/plain" && fileBytes is not null
                       ? Encoding.UTF8.GetString(fileBytes)
                       : string.Empty);
        var extracted = ParseFallback(text);
        var existingListTuple = existingMeds.ToList();
        var drafts = extracted.Medications.Select(item =>
        {
            var freq = MedicationRuleValidator.NormalizeFrequency(item.Frequency);
            var m = freq is "OD" or "1-0-0" or "1-0-1" or "1-1-0" or "1-1-1" or "BD" or "BID" or "TDS" or "TID" or "QID" or "1-1-1-1";
            var n = freq is "0-1-0" or "1-1-0" or "0-1-1" or "1-1-1" or "TDS" or "TID" or "QID" or "1-1-1-1";
            var e = freq is "0-0-1" or "HS" or "1-0-1" or "0-1-1" or "1-1-1" or "BD" or "BID" or "TDS" or "TID" or "QID" or "1-1-1-1";
            if (!m && !n && !e) m = true;
            var matched = existingListTuple.FirstOrDefault(x =>
                !string.IsNullOrWhiteSpace(x.Name) &&
                string.Equals(x.Name.Trim(), item.DrugNameAsWritten.Trim(), StringComparison.OrdinalIgnoreCase));
            return new AssistantMedicationDraftDto
            {
                DrugNameAsWritten = item.DrugNameAsWritten,
                Strength = item.Strength,
                Form = item.Form,
                Frequency = freq,
                Morning = m,
                Noon = n,
                Night = e,
                ScheduleTimes = item.ScheduleTimes,
                FoodTiming = item.FoodTiming == "unspecified" ? "after_food" : item.FoodTiming,
                DurationDays = item.DurationDays,
                Quantity = item.Quantity ?? (item.DurationDays.HasValue ? item.DurationDays.Value * Math.Max(1, item.ScheduleTimes.Count) : null),
                DoseUnitsPerIntake = item.DoseUnitsPerIntake,
                MatchedExistingMedId = matched != default ? matched.Id : null,
                MatchedExistingMedName = matched != default ? matched.Name : null,
                ActionMode = "add",
                Confidence = item.Confidence
            };
        }).ToList();

        if (drafts.Count == 0 && !string.IsNullOrWhiteSpace(message))
        {
            var noteParsed = ParseAssistantFallback(message, language, existingListTuple);
            drafts = noteParsed.Medications;
        }

        var lang = (language ?? "en").ToLowerInvariant();
        var summary = BuildLocalizedPhotoSummary(lang, extracted.DoctorName, drafts);
        var reply = drafts.Count > 0
            ? (lang == "gu"
                ? "પ્રિસ્ક્રિપ્શનનું ભાષાંતર તૈયાર છે. સ્ટોક ભરવા નીચે વિગતો તપાસી Confirm દબાવો."
                : lang == "hi"
                    ? "पर्चे का अनुवाद तैयार है। स्टॉक भरने के लिए नीचे विवरण जांचकर Confirm दबाएँ।"
                    : "Prescription translated. Review medicines and quantity below, then tap Confirm to fill stock.")
            : summary;

        return new FastApiAssistantPhotoResult
        {
            Provider = "dotnet_fallback_translator",
            DoctorName = extracted.DoctorName,
            PrescriptionDate = extracted.PrescriptionDate,
            RawText = extracted.RawText,
            TranslatedSummary = summary,
            Reply = reply,
            Medications = drafts,
            VitalsDraft = extracted.VitalsDraft
        };
    }

    private static string BuildLocalizedPhotoSummary(string lang, string? doctorName, List<AssistantMedicationDraftDto> meds)
    {
        if (meds.Count == 0)
        {
            return lang == "gu"
                ? "ફોટોમાંથી દવા સ્પષ્ટ વંચાઈ નથી. કૃપા કરીને માઇકથી બોલો અથવા ટાઇપ કરો."
                : lang == "hi"
                    ? "फोटो से दवा स्पष्ट नहीं पढ़ी जा सकी। कृपया माइक से बोलें या टाइप करें।"
                    : "Could not read medicines clearly from this photo. Please speak or type what the doctor wrote.";
        }

        var hdr = lang == "gu" ? "પ્રિસ્ક્રિપ્શનનો સરળ અનુવાદ" : lang == "hi" ? "पर्चे का सरल अनुवाद" : "Translated Prescription";
        var docPrefix = lang == "gu" ? "ડૉ." : lang == "hi" ? "डॉ." : "Dr.";
        var lines = new List<string> { string.IsNullOrWhiteSpace(doctorName) ? $"{hdr}:" : $"{hdr} ({docPrefix} {doctorName.Trim()}):" };
        for (var i = 0; i < meds.Count; i++)
        {
            var d = meds[i];
            var slots = new List<string>();
            if (d.Morning) slots.Add(lang == "gu" ? "સવારે" : lang == "hi" ? "सुबह" : "Morning");
            if (d.Noon) slots.Add(lang == "gu" ? "બપોરે" : lang == "hi" ? "दोपहर" : "Afternoon");
            if (d.Night) slots.Add(lang == "gu" ? "રાત્રે" : lang == "hi" ? "रात" : "Night");
            var food = d.FoodTiming == "before_food"
                ? (lang == "gu" ? "જમ્યા પહેલાં" : lang == "hi" ? "खाने से पहले" : "Before food")
                : d.FoodTiming == "with_food"
                    ? (lang == "gu" ? "જમવા સાથે" : lang == "hi" ? "खाने के साथ" : "With food")
                    : (lang == "gu" ? "જમ્યા પછી" : lang == "hi" ? "खाने के बाद" : "After food");
            var daysLbl = lang == "gu" ? "દિવસ" : lang == "hi" ? "दिन" : "days";
            var stockLbl = lang == "gu" ? "સ્ટોક" : lang == "hi" ? "स्टॉक" : "Stock";
            var segs = new List<string> { $"{i + 1}) {d.DrugNameAsWritten} {d.Strength}".Trim(), string.Join(" + ", slots), food };
            if (d.DurationDays.HasValue) segs.Add($"{d.DurationDays} {daysLbl}");
            if (d.Quantity.HasValue) segs.Add($"{stockLbl}: {d.Quantity}");
            lines.Add(string.Join(" · ", segs));
        }
        return string.Join("\n", lines);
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
        result.VitalsDraft = ExtractVitalsFallback(rawText);
        return result;
    }

    private static LabVitalDraftDto? ExtractVitalsFallback(string rawText)
    {
        var text = NormalizeIndicDigits(rawText ?? "");
        if (string.IsNullOrWhiteSpace(text)) return null;
        int? sys = null, dia = null, sug = null;
        double? wt = null;
        var bpM = Regex.Match(text, @"(?:\bBP\b|blood\s*pressure)\s*[:\-]?\s*(\d{2,3})\s*/\s*(\d{2,3})", RegexOptions.IgnoreCase);
        if (bpM.Success && int.TryParse(bpM.Groups[1].Value, out var sv) && int.TryParse(bpM.Groups[2].Value, out var dv) && sv is >= 60 and <= 260 && dv is >= 30 and <= 180)
        {
            sys = sv; dia = dv;
        }
        var sgM = Regex.Match(text, @"\b(FBS|Fasting\s+(?:Blood\s+)?Sugar|PPBS|PP\s*Sugar|Post\s*Prandial|RBS|Random\s+(?:Blood\s+)?Sugar|Blood\s+Sugar|Glucose)\b(?:\s*\([^)\n]{1,45}\))?\s*[:\-]?\s*(\d{2,3}(?:\.\d+)?)\s*(?:mg\s*/?\s*dL)?", RegexOptions.IgnoreCase);
        var ctx = "fasting";
        if (sgM.Success && double.TryParse(sgM.Groups[2].Value, out var sgv) && sgv is >= 30 and <= 800)
        {
            sug = (int)Math.Round(sgv);
            var lbl = sgM.Groups[1].Value.ToLowerInvariant();
            if (lbl.Contains("pp") || lbl.Contains("post")) ctx = "after_meal";
            else if (lbl.Contains("rbs") || lbl.Contains("random")) ctx = "random";
        }
        var wtM = Regex.Match(text, @"\b(?:Wt|Weight)\b\s*[:\-]?\s*(\d{2,3}(?:\.\d+)?)\s*(?:kg|kgs)?", RegexOptions.IgnoreCase);
        if (wtM.Success && double.TryParse(wtM.Groups[1].Value, out var wtv) && wtv is >= 10 and <= 300)
            wt = wtv;
        var notes = new List<string>();
        foreach (var (pat, lbl, unit) in new[] { (@"\bHbA1c\b\s*[:\-]?\s*(\d{1,2}(?:\.\d+)?)\s*%?", "HbA1c", "%"), (@"\bTSH\b\s*[:\-]?\s*(\d{1,2}(?:\.\d+)?)", "TSH", "") })
        {
            var m = Regex.Match(text, pat, RegexOptions.IgnoreCase);
            if (m.Success) notes.Add($"{lbl}: {m.Groups[1].Value}{unit}");
        }
        if (!sys.HasValue && !sug.HasValue && !wt.HasValue && notes.Count == 0) return null;
        return new LabVitalDraftDto { Systolic = sys, Diastolic = dia, BloodSugarMgDl = sug, SugarContext = ctx, WeightKg = wt, LabNotes = notes };
    }
}
