using Microsoft.Extensions.Options;
using PillPal.Api.Contracts;
using PillPal.Api.Options;

namespace PillPal.Api.Services;

/// <summary>
/// Abstraction for future billing providers (Razorpay, Stripe, Google Play Billing, Apple IAP).
/// Currently ships unconfigured as an architectural scaffold until gateway credentials are added.
/// </summary>
public interface IPaymentGatewayService
{
    SubscriptionCatalogResponse GetCatalog();
    Task<CheckoutIntentResponse> CreateCheckoutIntentAsync(string userId, CheckoutIntentRequest req, CancellationToken ct = default);
}

public sealed class SubscriptionAndPaymentService : IPaymentGatewayService
{
    private readonly PillPalOptions _opts;

    public SubscriptionAndPaymentService(IOptions<PillPalOptions> opts)
    {
        _opts = opts.Value;
    }

    private bool IsGatewayConfigured =>
        !string.IsNullOrWhiteSpace(_opts.PaymentGatewayProvider)
        && !string.Equals(_opts.PaymentGatewayProvider.Trim(), "none", StringComparison.OrdinalIgnoreCase)
        && !string.IsNullOrWhiteSpace(_opts.PaymentGatewayKeyId);

    private string NormalizedProvider =>
        string.IsNullOrWhiteSpace(_opts.PaymentGatewayProvider)
            ? "none"
            : _opts.PaymentGatewayProvider.Trim().ToLowerInvariant();

    public static IReadOnlyList<SubscriptionPlanDto> DefaultPlans { get; } = new List<SubscriptionPlanDto>
    {
        new(
            Code: "starter_free",
            BillingCycle: "free",
            Name: "Family Starter",
            Tagline: "Essential daily medicine reminders & local tracking",
            PriceInr: 0,
            PriceUsdCents: 0,
            PriceLabelInr: "₹0",
            PriceLabelUsd: "$0",
            PeriodSuffix: "forever",
            SavingsPercent: 0,
            Highlighted: false,
            Features: new List<string>
            {
                "Up to 2 family member profiles",
                "Offline lock-screen alarms & spoken voice (8 languages)",
                "Manual & text Rx schedules + vitals tracking",
                "Emergency Medical Card & WhatsApp daily summary"
            }),
        new(
            Code: "premium_monthly",
            BillingCycle: "monthly",
            Name: "Premium Monthly",
            Tagline: "Flexible month-to-month family & AI care",
            PriceInr: 149,
            PriceUsdCents: 299,
            PriceLabelInr: "₹149",
            PriceLabelUsd: "$2.99",
            PeriodSuffix: "/ month",
            SavingsPercent: 0,
            Highlighted: false,
            Features: new List<string>
            {
                "Unlimited family profiles & caregiver consent seats",
                "AI Prescription handwriting & lab report extraction",
                "Talk-to-Log voice assistant & pill photo scanner",
                "Rx change diff, salt alerts & Doctor Pre-Visit Brief"
            }),
        new(
            Code: "premium_quarterly",
            BillingCycle: "quarterly",
            Name: "Premium Quarterly",
            Tagline: "3-month continuity for ongoing care & refills",
            PriceInr: 379,
            PriceUsdCents: 749,
            PriceLabelInr: "₹379",
            PriceLabelUsd: "$7.49",
            PeriodSuffix: "/ 3 months",
            SavingsPercent: 15,
            Highlighted: false,
            Features: new List<string>
            {
                "Everything in Premium Monthly",
                "Save 15% compared to monthly billing",
                "Caregiver missed-dose digests & read receipts",
                "Priority backup & 30-day doctor adherence reports"
            }),
        new(
            Code: "premium_annual",
            BillingCycle: "annual",
            Name: "Premium Annual",
            Tagline: "Best value for parents & long-term family care",
            PriceInr: 1199,
            PriceUsdCents: 2399,
            PriceLabelInr: "₹1,199",
            PriceLabelUsd: "$23.99",
            PeriodSuffix: "/ year",
            SavingsPercent: 33,
            Highlighted: true,
            Features: new List<string>
            {
                "Everything in Premium Monthly & Quarterly",
                "Best value — save 33% every year",
                "Full year unlimited AI scans, voice & family sync",
                "Early access to upcoming family care automations"
            })
    };

    public SubscriptionCatalogResponse GetCatalog()
    {
        var configured = IsGatewayConfigured;
        var provider = configured ? NormalizedProvider : "none";
        var statusMsg = configured
            ? $"Active payment gateway: {provider}"
            : "Payment gateway is not configured yet. All plans are currently unlocked while checkout stays in preview mode.";

        return new SubscriptionCatalogResponse(
            PaymentGatewayConfigured: configured,
            GatewayProvider: provider,
            GatewayStatusMessage: statusMsg,
            Plans: DefaultPlans.ToList());
    }

    public Task<CheckoutIntentResponse> CreateCheckoutIntentAsync(string userId, CheckoutIntentRequest req, CancellationToken ct = default)
    {
        var code = (req.PlanCode ?? string.Empty).Trim().ToLowerInvariant();
        var plan = DefaultPlans.FirstOrDefault(p => p.Code == code) ?? DefaultPlans[1];

        if (!IsGatewayConfigured)
        {
            return Task.FromResult(new CheckoutIntentResponse(
                PaymentGatewayConfigured: false,
                GatewayProvider: "none",
                Status: "payment_gateway_not_configured",
                Message: $"Selected {plan.Name} ({plan.PriceLabelInr} {plan.PeriodSuffix}). Payment gateway is not configured yet — checkout is disabled for now.",
                Plan: plan));
        }

        // Future hook: create Razorpay Subscription / Stripe Checkout Session / Play Billing Order here using _opts.
        return Task.FromResult(new CheckoutIntentResponse(
            PaymentGatewayConfigured: true,
            GatewayProvider: NormalizedProvider,
            Status: "gateway_adapter_ready",
            Message: $"Gateway '{NormalizedProvider}' session ready for {plan.Name}.",
            Plan: plan));
    }
}
