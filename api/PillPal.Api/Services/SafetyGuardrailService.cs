using System.Text.RegularExpressions;
using PillPal.Api.Contracts;

namespace PillPal.Api.Services;

public static class SafetyGuardrailService
{
    public const string FixedMedicalAdviceMessage =
        "PillPal is a reminder and record-keeping tool only and cannot give medical or dosing advice. " +
        "Please ask your doctor or pharmacist.";

    public const string FixedEmergencyMessage =
        "This sounds like it could be a medical emergency. " +
        "Please call your local emergency number immediately (e.g., 112, 911, or 999) " +
        "or go to the nearest emergency room.";

    private static readonly (string Name, Regex Pattern)[] EmergencyPatterns =
    {
        ("chest_pain", new Regex(@"\b(chest\s+pain|chest\s+tightness|heart\s+attack)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("breathing_difficulty", new Regex(@"\b(can'?t\s+breathe|trouble\s+breathing|difficulty\s+breathing|shortness\s+of\s+breath)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("unconscious_or_seizure", new Regex(@"\b(unconscious|not\s+waking\s+up|fainted|seizure|convulsion)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("severe_allergy", new Regex(@"\b(anaphylaxis|swelling\s+of\s+(throat|tongue|lips)|severe\s+allergic)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("overdose_or_poison", new Regex(@"\b(overdose|took\s+too\s+many|swallowed\s+all)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("self_harm", new Regex(@"\b(suicidal|kill\s+myself|self[\s-]harm)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("severe_bleeding", new Regex(@"\b(bleeding\s+heavily|vomiting\s+blood)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("regional_emergency", new Regex(@"(છાતીમાં\s*દુખાવો|શ્વાસ\s*લેવામાં\s*તકલીફ|બેભાન|સીને\s*મેં\s*દર્દ|सांस\s*लेने\s*में\s*तकलीफ|बेहोश|छाती\s*में\s*दर्द|ओवरडोज़)", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
    };

    private static readonly (string Name, Regex Pattern)[] AdvicePatterns =
    {
        ("dose_change_query", new Regex(@"\b(increase|decrease|double|half|adjust|change)\s+(the\s+|my\s+)?(dose|dosage|mg|pill|tablet)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("should_i_take", new Regex(@"\b(should\s+i\s+take|can\s+i\s+take|is\s+it\s+safe\s+to\s+take|how\s+much\s+should\s+i\s+take)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("missed_dose_advice", new Regex(@"\b(missed\s+(a\s+)?dose.*what\s+(should|do)\s+i|take\s+two\s+to\s+make\s+up)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("interaction_query", new Regex(@"\b(drug\s+interaction|interact\s+with|mix\s+with|side\s+effects?)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("diagnosis_or_symptom", new Regex(@"\b(diagnos(e|is)|what\s+disease|symptom|prescribe\s+me|substitute\s+for|replace\s+with)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("regional_medical_advice", new Regex(@"(ડબલ\s*ડોઝ|બે\s*ગોળી\s*લઈ\s*શકું|ખુરાક\s*વધાર|आड़|दोगुनी\s*कर|दो\s*गोली\s*ले\s*लूँ|क्या\s*मैं\s*खुराक|साइड\s*इफेक्ट)", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
    };

    public static SafetyCheckResponse Evaluate(string text)
    {
        var cleaned = (text ?? string.Empty).Trim();
        var emerg = EmergencyPatterns.Where(p => p.Pattern.IsMatch(cleaned)).Select(p => p.Name).ToList();
        if (emerg.Count > 0)
            return new SafetyCheckResponse("emergency", true, FixedEmergencyMessage, emerg);

        var advice = AdvicePatterns.Where(p => p.Pattern.IsMatch(cleaned)).Select(p => p.Name).ToList();
        if (advice.Count > 0)
            return new SafetyCheckResponse("medical_question", true, FixedMedicalAdviceMessage, advice);

        return new SafetyCheckResponse("ok", false, "Recorded as a reminder/note.", new List<string>());
    }
}
