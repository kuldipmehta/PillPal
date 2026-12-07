import { CommonModule } from '@angular/common';
import { Component, EventEmitter, HostListener, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import { LanguageCode, tr } from '../i18n/translations';
import {
  CheckoutIntentResponse,
  DEFAULT_CARE_PLANS,
  PillPalApiService,
  SubscriptionCatalogResponse,
  SubscriptionPlanDto,
} from '../services/pillpal-api.service';

@Component({
  selector: 'app-plans-modal',
  standalone: true,
  imports: [CommonModule, IonIcon],
  template: `
    <div *ngIf="open" class="pp-guide-backdrop" (click)="close()">
      <div class="pp-guide-dialog pp-plans-dialog" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <div class="pp-guide-head">
          <div class="pp-guide-head-left">
            <span class="pp-guide-badge"><ion-icon name="card-outline"></ion-icon></span>
            <div>
              <h3>{{ t('plansModalTitle') }}</h3>
              <p>{{ t('plansModalSub') }}</p>
            </div>
          </div>
          <button type="button" class="pp-close-btn" (click)="close()" aria-label="Close">
            <ion-icon name="close-outline"></ion-icon>
          </button>
        </div>

        <div class="pp-plans-toolbar">
          <div class="pp-alert pp-alert-warn pp-plans-gw-note">
            <ion-icon name="lock-closed-outline"></ion-icon>
            <span>{{ catalog.gateway_status_message }}</span>
          </div>

          <div class="pp-seg pp-seg-2" role="group" aria-label="Currency">
            <button type="button" [class.on]="currency === 'INR'" (click)="currency = 'INR'">₹ INR</button>
            <button type="button" [class.on]="currency === 'USD'" (click)="currency = 'USD'">$ USD</button>
          </div>
        </div>

        <div *ngIf="intentResult as res" class="pp-alert pp-alert-ok pp-plans-intent-msg">
          <ion-icon name="information-circle-outline"></ion-icon>
          <div>
            <strong>{{ res.plan.name }}</strong>
            <div>{{ res.message }}</div>
          </div>
        </div>

        <div class="pp-plans-body">
          <div *ngIf="loading" class="pp-muted-sm">{{ t('loading') }}</div>

          <!-- Paid Billing Plans: Monthly, Quarterly & Annual -->
          <div class="pp-plans-grid">
            <article
              *ngFor="let plan of paidPlans"
              class="pp-plan-card"
              [class.featured]="plan.highlighted"
              [class.selected]="selectedCode === plan.code"
            >
              <div class="pp-plan-top">
                <span class="pp-plan-cycle">{{ cycleBadge(plan.billing_cycle) }}</span>
                <span *ngIf="plan.savings_percent > 0" class="pp-plan-save">
                  {{ plan.highlighted ? t('bestValueBadge') : t('savePctBadge', { pct: plan.savings_percent }) }}
                </span>
              </div>

              <h4 class="pp-plan-name">{{ plan.name }}</h4>
              <p class="pp-plan-tagline">{{ plan.tagline }}</p>

              <div class="pp-plan-price">
                <strong>{{ currency === 'INR' ? plan.price_label_inr : plan.price_label_usd }}</strong>
                <span *ngIf="plan.period_suffix">{{ plan.period_suffix }}</span>
              </div>

              <ul class="pp-plan-features">
                <li *ngFor="let feat of plan.features">
                  <ion-icon name="checkmark-circle-outline"></ion-icon>
                  <span>{{ feat }}</span>
                </li>
              </ul>

              <button
                type="button"
                class="pp-primary-btn"
                [class.pp-rect-btn]="!plan.highlighted"
                [disabled]="submittingCode === plan.code"
                (click)="choosePlan(plan)"
              >
                <ion-icon name="sparkles-outline"></ion-icon>
                <span>
                  {{
                    submittingCode === plan.code
                      ? t('loading')
                      : catalog.payment_gateway_configured
                        ? t('subscribeNowBtn')
                        : t('previewPlanBtn')
                  }}
                </span>
              </button>
            </article>
          </div>

          <!-- Free Family Starter Reference Card -->
          <div *ngIf="starterPlan as free" class="pp-plan-free-card">
            <div class="pp-plan-free-head">
              <div>
                <strong>{{ free.name }} ({{ currency === 'INR' ? free.price_label_inr : free.price_label_usd }})</strong>
                <div class="pp-muted-sm">{{ free.tagline }}</div>
              </div>
              <span class="pp-pill-status st-taken">{{ t('activeNowBadge') }}</span>
            </div>
            <ul class="pp-plan-features compact">
              <li *ngFor="let feat of free.features">
                <ion-icon name="checkmark-outline"></ion-icon>
                <span>{{ feat }}</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class PlansModalComponent implements OnChanges {
  @Input() open = false;
  @Input() token: string | null = null;
  @Input() lang: LanguageCode = 'en';
  @Output() closed = new EventEmitter<void>();

  catalog: SubscriptionCatalogResponse = DEFAULT_CARE_PLANS;
  currency: 'INR' | 'USD' = 'INR';
  loading = false;
  submittingCode: string | null = null;
  selectedCode: string | null = null;
  intentResult: CheckoutIntentResponse | null = null;

  constructor(private readonly api: PillPalApiService) {}

  t(key: string, vars?: Record<string, string | number>): string {
    return tr(this.lang, key, vars);
  }

  get paidPlans(): SubscriptionPlanDto[] {
    return this.catalog.plans.filter((p) => p.billing_cycle !== 'free');
  }

  get starterPlan(): SubscriptionPlanDto | null {
    return this.catalog.plans.find((p) => p.billing_cycle === 'free') || null;
  }

  cycleBadge(cycle: string): string {
    switch (cycle) {
      case 'monthly':
        return this.t('cycleMonthly');
      case 'quarterly':
        return this.t('cycleQuarterly');
      case 'annual':
        return this.t('cycleAnnual');
      default:
        return cycle;
    }
  }

  async ngOnChanges(changes: SimpleChanges): Promise<void> {
    if (changes['open'] && this.open) {
      this.intentResult = null;
      this.loading = true;
      try {
        this.catalog = await this.api.getCarePlans();
      } finally {
        this.loading = false;
      }
    }
  }

  async choosePlan(plan: SubscriptionPlanDto): Promise<void> {
    this.selectedCode = plan.code;
    this.submittingCode = plan.code;
    try {
      this.intentResult = await this.api.createCheckoutIntent(this.token, plan, this.currency);
    } finally {
      this.submittingCode = null;
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.open) this.close();
  }

  close(): void {
    this.closed.emit();
  }
}
