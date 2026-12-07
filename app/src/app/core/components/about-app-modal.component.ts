import { CommonModule } from '@angular/common';
import { Component, EventEmitter, HostListener, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import { LanguageCode, tr } from '../i18n/translations';
import { AppRuntimeInfo, AppUpdateService } from '../services/app-update.service';
import { PillPalLogoComponent } from './pillpal-logo.component';

@Component({
  selector: 'app-about-app-modal',
  standalone: true,
  imports: [CommonModule, IonIcon, PillPalLogoComponent],
  template: `
    <div *ngIf="open" class="pp-guide-backdrop" (click)="close()">
      <div class="pp-guide-dialog pp-profile-dialog" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <div class="pp-guide-head">
          <div class="pp-guide-head-left">
            <app-pill-logo [size]="42"></app-pill-logo>
            <div>
              <h3>{{ t('aboutAppModalTitle') }}</h3>
              <p>{{ t('appSubtitle') }}</p>
            </div>
          </div>
          <button type="button" class="pp-close-btn" (click)="close()" aria-label="Close">
            <ion-icon name="close-outline"></ion-icon>
          </button>
        </div>

        <div class="pp-about-info-body">
          <div class="pp-about-hero-card">
            <div class="pp-about-hero-row">
              <strong>{{ info?.appName || 'PillPal' }}</strong>
              <span class="pp-pill-status st-taken">v{{ info?.appVersion || '1.0' }}</span>
            </div>
            <p class="pp-muted-sm" style="margin-top:4px;line-height:1.45;">
              {{ t('safetyBanner') }}
            </p>
          </div>

          <div class="pp-about-kv-list" *ngIf="info as v">
            <div class="pp-about-kv">
              <span>{{ t('aboutVersionLbl') }}</span>
              <strong>{{ v.appVersion }} <small *ngIf="v.buildCode !== 'web'">(Build {{ v.buildCode }})</small></strong>
            </div>
            <div class="pp-about-kv">
              <span>{{ t('aboutWebBundleLbl') }}</span>
              <strong>{{ v.webBundleVersion }}</strong>
            </div>
            <div class="pp-about-kv">
              <span>{{ t('aboutPlatformLbl') }}</span>
              <strong>{{ v.platform | uppercase }} · {{ v.packageId }}</strong>
            </div>
            <div class="pp-about-kv">
              <span>{{ t('aboutLatestCloudLbl') }}</span>
              <strong>{{ v.latestReleaseVersion }}</strong>
            </div>
            <div class="pp-about-kv">
              <span>{{ t('aboutServerLbl') }}</span>
              <strong class="pp-about-url">{{ v.apiBaseUrl }}</strong>
            </div>
            <div *ngIf="showPlansLink" class="pp-about-kv">
              <span>{{ t('aboutPaymentLbl') }}</span>
              <strong>{{ t('aboutPaymentNotConfigured') }}</strong>
            </div>
          </div>

          <div *ngIf="checkMessage" class="pp-alert pp-alert-ok" style="margin:0;">
            {{ checkMessage }}
          </div>

          <div class="pp-about-actions" [class.single]="!showPlansLink">
            <button type="button" class="pp-pill-btn guide" [disabled]="checking" (click)="checkNow()">
              <ion-icon name="refresh-outline"></ion-icon>
              <span>{{ checking ? t('loading') : t('checkUpdatesBtn') }}</span>
            </button>

            <button *ngIf="showPlansLink" type="button" class="pp-pill-btn" (click)="openPlansClicked()">
              <ion-icon name="card-outline"></ion-icon>
              <span>{{ t('carePlansBtn') }}</span>
            </button>
          </div>

          <div class="pp-about-links">
            <a href="/about.html" target="_blank" rel="noopener" class="pp-pill-btn full" style="text-decoration:none;">
              <ion-icon name="globe-outline"></ion-icon>
              <span>{{ t('aboutSiteBtn') }}</span>
            </a>
            <div class="pp-about-legal-links">
              <a href="/privacy.html" target="_blank" rel="noopener">Privacy Policy</a>
              <span>·</span>
              <a href="/terms.html" target="_blank" rel="noopener">Terms of Use</a>
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class AboutAppModalComponent implements OnChanges {
  @Input() open = false;
  @Input() lang: LanguageCode = 'en';
  @Input() showPlansLink = false;
  @Output() closed = new EventEmitter<void>();
  @Output() openPlans = new EventEmitter<void>();

  info: AppRuntimeInfo | null = null;
  checking = false;
  checkMessage: string | null = null;

  constructor(private readonly appUpdate: AppUpdateService) {}

  t(key: string, vars?: Record<string, string | number>): string {
    return tr(this.lang, key, vars);
  }

  async ngOnChanges(changes: SimpleChanges): Promise<void> {
    if (changes['open'] && this.open) {
      this.checkMessage = null;
      this.info = await this.appUpdate.getAboutAppInfo();
    }
  }

  async checkNow(): Promise<void> {
    this.checking = true;
    this.checkMessage = null;
    try {
      const res = await this.appUpdate.checkForUpdates(true);
      this.info = await this.appUpdate.getAboutAppInfo();
      if (res === 'ota_ready') {
        this.checkMessage = this.t('otaUpdateReadyMsg');
      } else if (res === 'apk_ready') {
        this.checkMessage = this.t('apkUpdateFoundMsg');
      } else if (res === 'web') {
        this.checkMessage = this.t('webUpToDateMsg');
      } else {
        this.checkMessage = this.t('appUpToDateMsg');
      }
    } finally {
      this.checking = false;
    }
  }

  openPlansClicked(): void {
    this.close();
    this.openPlans.emit();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.open) this.close();
  }

  close(): void {
    this.closed.emit();
  }
}
