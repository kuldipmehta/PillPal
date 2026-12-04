import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
} from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import { LanguageCode } from '../i18n/translations';
import {
  GUIDE_MODULE_ORDER,
  GuideModuleId,
  GuidePlayerStrings,
  ModuleGuide,
  getGuideUi,
  getModuleGuide,
} from '../i18n/translations-guides';
import { OfflineAlarmService } from '../services/offline-alarm.service';

@Component({
  selector: 'app-module-guide-modal',
  standalone: true,
  imports: [CommonModule, IonIcon],
  template: `
    <div *ngIf="activeModule" class="pp-guide-backdrop" (click)="close()">
      <div class="pp-guide-dialog" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <div class="pp-guide-head">
          <div class="pp-guide-head-left">
            <span class="pp-guide-badge"><ion-icon name="play-circle-outline"></ion-icon></span>
            <div>
              <h3>{{ guide.title }}</h3>
              <p>{{ guide.subtitle }}</p>
            </div>
          </div>
          <button type="button" class="pp-close-btn" (click)="close()" aria-label="Close">
            <ion-icon name="close-outline"></ion-icon>
          </button>
        </div>

        <!-- Module Switcher so user can explore any screen guide without closing -->
        <div class="pp-guide-mod-tabs" role="tablist">
          <button
            *ngFor="let mod of moduleOrder"
            type="button"
            role="tab"
            class="pp-guide-mod-tab"
            [class.active]="activeModule === mod"
            (click)="switchModule(mod)"
          >
            {{ moduleTabLabel(mod) }}
          </button>
        </div>

        <!-- Animated Explainer Video Stage -->
        <div class="pp-guide-stage" (click)="togglePlay()" [attr.aria-label]="playing ? ui.pause : ui.play">
          <div class="pp-guide-stage-top">
            <span class="pp-guide-scene-pill">{{ stepLabel }}</span>
            <span class="pp-guide-tap-hint">{{ ui.tapHint }}</span>
          </div>

          <div class="pp-guide-canvas" [ngSwitch]="activeScene.id">
            <!-- TODAY: Scene 1 -->
            <div *ngSwitchCase="'today-ring'" class="pp-anim-box">
              <div class="pp-anim-hero-row">
                <div class="pp-anim-ring">
                  <svg viewBox="0 0 64 64">
                    <circle cx="32" cy="32" r="25" class="a-track" />
                    <circle cx="32" cy="32" r="25" class="a-fill" />
                  </svg>
                  <span>75%</span>
                </div>
                <div class="pp-anim-mini-kpis">
                  <div class="pp-anim-kpi ok"><ion-icon name="checkmark-circle-outline"></ion-icon> 3 Taken</div>
                  <div class="pp-anim-kpi due"><ion-icon name="time-outline"></ion-icon> 1 Due</div>
                  <div class="pp-anim-kpi"><ion-icon name="partly-sunny-outline"></ion-icon> <ion-icon name="sunny-outline"></ion-icon> <ion-icon name="moon-outline"></ion-icon></div>
                </div>
              </div>
            </div>

            <!-- TODAY: Scene 2 -->
            <div *ngSwitchCase="'today-act'" class="pp-anim-box">
              <div class="pp-anim-card">
                <div class="pp-anim-card-top">
                  <span class="pp-anim-ico"><ion-icon name="medkit-outline"></ion-icon></span>
                  <div>
                    <strong>Metformin 500 mg</strong>
                    <div class="pp-anim-sub">8:30 AM · After food</div>
                  </div>
                </div>
                <div class="pp-anim-btn-row">
                  <span class="pp-anim-btn primary pulse-tap"><ion-icon name="checkmark-outline"></ion-icon> Taken</span>
                  <span class="pp-anim-btn outline"><ion-icon name="alarm-outline"></ion-icon> 15m</span>
                </div>
                <span class="pp-anim-cursor tap-left"><span class="pp-anim-ripple"></span></span>
              </div>
            </div>

            <!-- TODAY: Scene 3 -->
            <div *ngSwitchCase="'today-voice'" class="pp-anim-box">
              <div class="pp-anim-voice-demo">
                <div class="pp-anim-speaker-wrap">
                  <span class="pp-wave w1"></span>
                  <span class="pp-wave w2"></span>
                  <span class="pp-anim-spk-circle"><ion-icon name="volume-high-outline"></ion-icon></span>
                </div>
                <div class="pp-anim-speech-bubble">"Time for Metformin 500 mg · After food"</div>
                <div class="pp-anim-meals-strip">
                  <span><ion-icon name="partly-sunny-outline"></ion-icon> 8:00 AM</span>
                  <span><ion-icon name="sunny-outline"></ion-icon> 1:00 PM</span>
                  <span><ion-icon name="moon-outline"></ion-icon> 8:00 PM</span>
                </div>
              </div>
            </div>

            <!-- TODAY: Scene 4 -->
            <div *ngSwitchCase="'today-alarms-perm'" class="pp-anim-box">
              <div class="pp-anim-card">
                <div class="pp-anim-perm-row">
                  <ion-icon name="notifications-outline"></ion-icon>
                  <span>Alarms &amp; Battery Unrestricted</span>
                  <span class="pp-anim-btn primary sm pulse-tap">Allow</span>
                </div>
                <div class="pp-anim-alarm-ready">
                  <ion-icon name="alarm-outline"></ion-icon>
                  <span>Works offline without Wi-Fi or data</span>
                </div>
              </div>
            </div>

            <!-- TODAY: Scene 5 -->
            <div *ngSwitchCase="'today-safe'" class="pp-anim-box">
              <div class="pp-anim-card">
                <div class="pp-anim-switch-row">
                  <span><ion-icon name="eye-outline"></ion-icon> Senior Mode</span>
                  <span class="pp-anim-toggle on"></span>
                </div>
                <div class="pp-anim-safety-banner">
                  <ion-icon name="shield-checkmark-outline"></ion-icon>
                  <span>Emergency check + doctor-guided safety boundaries.</span>
                </div>
              </div>
            </div>

            <!-- PRESCRIPTIONS: Scene 1 -->
            <div *ngSwitchCase="'rx-add'" class="pp-anim-box">
              <div class="pp-anim-btn-row wide-row">
                <div class="pp-anim-card mini grounded">
                  <ion-icon name="create-outline"></ion-icon>
                  <strong>Add medicine</strong>
                </div>
                <div class="pp-anim-card mini pulse-tap">
                  <ion-icon name="camera-outline"></ion-icon>
                  <strong>Scan prescription</strong>
                </div>
              </div>
            </div>

            <!-- PRESCRIPTIONS: Scene 2 -->
            <div *ngSwitchCase="'rx-manual-form'" class="pp-anim-box">
              <div class="pp-anim-card">
                <div class="pp-anim-select-bar" style="margin-bottom:8px;">
                  <ion-icon name="medkit-outline"></ion-icon>
                  <span>Metformin · 500 mg · Tablet</span>
                </div>
                <div class="pp-anim-chips" style="margin-bottom:8px;">
                  <span class="on"><ion-icon name="partly-sunny-outline"></ion-icon> Morning</span>
                  <span><ion-icon name="sunny-outline"></ion-icon> Noon</span>
                  <span class="on"><ion-icon name="moon-outline"></ion-icon> Night</span>
                </div>
                <div class="pp-anim-btn primary wide pulse-tap">Save &amp; start reminders</div>
              </div>
            </div>

            <!-- PRESCRIPTIONS: Scene 3 -->
            <div *ngSwitchCase="'rx-upload-step'" class="pp-anim-box">
              <div class="pp-anim-scan-wrap">
                <div class="pp-anim-doc">
                  <ion-icon name="document-text-outline"></ion-icon>
                  <div class="pp-anim-lines">
                    <span></span><span></span><span></span>
                  </div>
                  <div class="pp-scan-beam"></div>
                </div>
                <div class="pp-anim-arrow">→</div>
                <div class="pp-anim-card mini">
                  <ion-icon name="sparkles-outline"></ion-icon>
                  <strong>Extract Draft</strong>
                </div>
              </div>
            </div>

            <!-- PRESCRIPTIONS: Scene 4 -->
            <div *ngSwitchCase="'rx-verify'" class="pp-anim-box">
              <div class="pp-anim-split">
                <div class="pp-anim-card mini">
                  <small>Original Rx</small>
                  <div class="pp-anim-lines"><span></span><span></span></div>
                </div>
                <div class="pp-anim-card mini grounded">
                  <small>Extracted Draft</small>
                  <strong>Pantocid 40 mg</strong>
                  <span class="pp-anim-ok-chip"><ion-icon name="checkmark-circle-outline"></ion-icon> Matched</span>
                </div>
              </div>
            </div>

            <!-- PRESCRIPTIONS: Scene 5 -->
            <div *ngSwitchCase="'rx-slots'" class="pp-anim-box">
              <div class="pp-anim-card">
                <div class="pp-anim-chips">
                  <span class="on"><ion-icon name="partly-sunny-outline"></ion-icon> Morning</span>
                  <span><ion-icon name="sunny-outline"></ion-icon> Noon</span>
                  <span class="on pulse-tap"><ion-icon name="moon-outline"></ion-icon> Night</span>
                </div>
                <div class="pp-anim-select-bar">
                  <ion-icon name="restaurant-outline"></ion-icon>
                  <span>500 mg · After food</span>
                  <ion-icon name="chevron-down-outline"></ion-icon>
                </div>
              </div>
            </div>

            <!-- PRESCRIPTIONS: Scene 6 -->
            <div *ngSwitchCase="'rx-confirm'" class="pp-anim-box">
              <div class="pp-anim-card">
                <div class="pp-anim-btn primary wide pulse-tap">
                  <ion-icon name="checkmark-circle-outline"></ion-icon>
                  <span>Confirm &amp; Activate Schedule</span>
                </div>
                <div class="pp-anim-alarm-ready">
                  <ion-icon name="alarm-outline"></ion-icon>
                  <span>Voice reminders start automatically</span>
                </div>
              </div>
            </div>

            <!-- REFILLS: Scene 1 -->
            <div *ngSwitchCase="'ref-stock'" class="pp-anim-box">
              <div class="pp-anim-card">
                <div class="pp-anim-card-top">
                  <span class="pp-anim-ico warn"><ion-icon name="medkit-outline"></ion-icon></span>
                  <div>
                    <strong>Metformin 500 mg</strong>
                    <div class="pp-anim-sub danger">Runs out in 5 days</div>
                  </div>
                </div>
                <div class="pp-anim-progress"><div class="pp-anim-fill low"></div></div>
              </div>
            </div>

            <!-- REFILLS: Scene 2 -->
            <div *ngSwitchCase="'ref-log'" class="pp-anim-box">
              <div class="pp-anim-card">
                <div class="pp-anim-btn primary wide pulse-tap">+ Log Refill (+30)</div>
                <div class="pp-anim-progress"><div class="pp-anim-fill full"></div></div>
                <div class="pp-anim-sub ok">35 days left · Stock updated</div>
              </div>
            </div>

            <!-- REFILLS: Scene 3 -->
            <div *ngSwitchCase="'ref-visit'" class="pp-anim-box">
              <div class="pp-anim-card">
                <div class="pp-anim-select-bar" style="margin-bottom:8px;">
                  <ion-icon name="flask-outline"></ion-icon>
                  <span>Lab Test · HbA1c</span>
                  <ion-icon name="chevron-down-outline"></ion-icon>
                </div>
                <div class="pp-anim-btn primary wide pulse-tap">Add Follow-up</div>
              </div>
            </div>

            <!-- REFILLS: Scene 4 -->
            <div *ngSwitchCase="'ref-track'" class="pp-anim-box">
              <div class="pp-anim-card">
                <div class="pp-anim-card-top">
                  <span class="pp-anim-ico"><ion-icon name="calendar-outline"></ion-icon></span>
                  <div>
                    <strong>Dr. Mehta Follow-up</strong>
                    <div class="pp-anim-sub">Dec 12 · 10:30 AM · Scheduled</div>
                  </div>
                </div>
              </div>
            </div>

            <!-- CARE CIRCLE: Scene 1 -->
            <div *ngSwitchCase="'care-add-profile'" class="pp-anim-box">
              <div class="pp-anim-card">
                <div class="pp-anim-perm-row" style="margin-bottom:8px;">
                  <ion-icon name="person-add-outline"></ion-icon>
                  <span>Add Parent / Family Profile</span>
                </div>
                <div class="pp-anim-select-bar pill">
                  <ion-icon name="person-circle-outline"></ion-icon>
                  <span>Asha Devi (Parent)</span>
                  <ion-icon name="chevron-down-outline"></ion-icon>
                </div>
              </div>
            </div>

            <!-- CARE CIRCLE: Scene 2 -->
            <div *ngSwitchCase="'care-invite'" class="pp-anim-box">
              <div class="pp-anim-card">
                <div class="pp-anim-select-bar">
                  <ion-icon name="people-outline"></ion-icon>
                  <span>Caregiver (alerts + edits)</span>
                </div>
                <div class="pp-anim-btn primary wide pulse-tap" style="margin-top:8px;">Send Invite</div>
              </div>
            </div>

            <!-- CARE CIRCLE: Scene 3 -->
            <div *ngSwitchCase="'care-consent'" class="pp-anim-box">
              <div class="pp-anim-card">
                <div class="pp-anim-switch-row">
                  <span><ion-icon name="lock-open-outline"></ion-icon> Consent Active</span>
                  <span class="pp-anim-toggle on pulse-tap"></span>
                </div>
                <div class="pp-anim-sub">Turn off anytime to revoke access immediately</div>
              </div>
            </div>

            <!-- CARE CIRCLE: Scene 4 -->
            <div *ngSwitchCase="'care-audit'" class="pp-anim-box">
              <div class="pp-anim-audit-list">
                <div class="pp-anim-audit-row"><ion-icon name="checkmark-circle-outline"></ion-icon> Dose taken · 8:30 AM</div>
                <div class="pp-anim-audit-row"><ion-icon name="lock-open-outline"></ion-icon> Consent granted · 10:15 AM</div>
              </div>
            </div>

            <!-- DOCTOR HISTORY: Scene 1 -->
            <div *ngSwitchCase="'doc-kpi'" class="pp-anim-box">
              <div class="pp-anim-doc-stats">
                <div class="pp-anim-stat teal"><strong>92%</strong><span>Adherence</span></div>
                <div class="pp-anim-stat green"><strong>55</strong><span>Taken</span></div>
                <div class="pp-anim-stat red"><strong>2</strong><span>Missed</span></div>
              </div>
            </div>

            <!-- DOCTOR HISTORY: Scene 2 -->
            <div *ngSwitchCase="'doc-log'" class="pp-anim-box">
              <div class="pp-anim-audit-list">
                <div class="pp-anim-audit-row"><ion-icon name="checkmark-outline"></ion-icon> Metformin 500 mg · Taken</div>
                <div class="pp-anim-audit-row warn"><ion-icon name="time-outline"></ion-icon> Pantocid 40 mg · Snoozed</div>
              </div>
            </div>

            <!-- DOCTOR HISTORY: Scene 3 -->
            <div *ngSwitchCase="'doc-export'" class="pp-anim-box">
              <div class="pp-anim-btn-row wide-row">
                <span class="pp-anim-btn outline pulse-tap"><ion-icon name="download-outline"></ion-icon> Export CSV</span>
                <span class="pp-anim-btn primary"><ion-icon name="print-outline"></ion-icon> Print</span>
              </div>
            </div>

            <!-- DOCTOR HISTORY: Scene 4 -->
            <div *ngSwitchDefault class="pp-anim-box">
              <div class="pp-anim-safety-banner">
                <ion-icon name="shield-checkmark-outline"></ion-icon>
                <span>Original prescription is always the source of truth.</span>
              </div>
            </div>
          </div>

          <div class="pp-guide-caption-box">
            <strong>{{ activeScene.title }}</strong>
            <p>{{ activeScene.caption }}</p>
          </div>
        </div>

        <!-- Video Player Scrubber & Controls -->
        <div class="pp-guide-controls">
          <div class="pp-guide-scrubber">
            <button
              *ngFor="let sc of guide.scenes; let i = index"
              type="button"
              class="pp-scrub-seg"
              (click)="jumpTo(i)"
              [attr.aria-label]="sc.title"
            >
              <span
                class="pp-scrub-fill"
                [style.width.%]="i < sceneIndex ? 100 : i === sceneIndex ? sceneProgress : 0"
              ></span>
            </button>
          </div>

          <div class="pp-guide-ctrl-row">
            <div class="pp-guide-ctrl-left">
              <button type="button" class="pp-guide-play-btn" (click)="ended ? replay() : togglePlay()" [attr.aria-label]="playing ? ui.pause : ui.play">
                <ion-icon [name]="ended ? 'refresh-outline' : playing ? 'pause-outline' : 'play-outline'"></ion-icon>
              </button>
              <button type="button" class="pp-icon-circle-btn sm" [disabled]="sceneIndex === 0" (click)="jumpTo(sceneIndex - 1)" aria-label="Previous">
                <ion-icon name="chevron-back-outline"></ion-icon>
              </button>
              <button type="button" class="pp-icon-circle-btn sm" [disabled]="sceneIndex >= guide.scenes.length - 1" (click)="jumpTo(sceneIndex + 1)" aria-label="Next">
                <ion-icon name="chevron-forward-outline"></ion-icon>
              </button>
              <span class="pp-guide-timer">{{ stepLabel }}</span>
            </div>

            <button type="button" class="pp-pill-btn" [class.on]="soundEnabled" (click)="toggleSound()">
              <ion-icon [name]="soundEnabled ? 'volume-high-outline' : 'volume-mute-outline'"></ion-icon>
              <span>{{ soundEnabled ? ui.soundOn : ui.soundOff }}</span>
            </button>
          </div>

          <div class="pp-guide-chapters">
            <button
              *ngFor="let sc of guide.scenes; let i = index"
              type="button"
              class="pp-guide-chap"
              [class.active]="i === sceneIndex"
              (click)="jumpTo(i)"
            >
              {{ sc.title }}
            </button>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class ModuleGuideModalComponent implements OnChanges, OnDestroy {
  @Input() moduleId: GuideModuleId | null = null;
  @Input() lang: LanguageCode = 'en';
  @Output() closed = new EventEmitter<void>();

  readonly moduleOrder = GUIDE_MODULE_ORDER;
  private readonly minDwellWithVoiceMs = 8500;
  private readonly dwellMutedMs = 10500;
  private readonly pauseBetweenScenesMs = 1100;
  private readonly tickMs = 80;

  private timer: ReturnType<typeof setInterval> | null = null;
  private advanceTimeout: ReturnType<typeof setTimeout> | null = null;
  private playbackGen = 0;
  private sceneElapsedMs = 0;
  private minDwellReached = false;
  private speechFinished = false;

  activeModule: GuideModuleId | null = null;
  sceneIndex = 0;
  sceneProgress = 0;
  playing = false;
  ended = false;
  soundEnabled = true;

  constructor(private readonly alarms: OfflineAlarmService) {}

  get ui(): GuidePlayerStrings {
    return getGuideUi(this.lang);
  }

  get guide(): ModuleGuide {
    return getModuleGuide(this.lang, this.activeModule ?? 'today');
  }

  get englishGuide(): ModuleGuide {
    return getModuleGuide('en', this.activeModule ?? 'today');
  }

  get activeScene() {
    return this.guide.scenes[this.sceneIndex] ?? this.guide.scenes[0];
  }

  get stepLabel(): string {
    return this.ui.stepOf
      .replace('{n}', String(this.sceneIndex + 1))
      .replace('{total}', String(this.guide.scenes.length));
  }

  moduleTabLabel(mod: GuideModuleId): string {
    return getModuleGuide(this.lang, mod).shortTab;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['moduleId']) {
      this.activeModule = this.moduleId;
      if (this.activeModule) {
        this.startFromBeginning();
      } else {
        this.haltAll();
      }
    }
  }

  ngOnDestroy(): void {
    this.haltAll();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.activeModule) this.close();
  }

  switchModule(mod: GuideModuleId): void {
    this.activeModule = mod;
    this.startFromBeginning();
  }

  togglePlay(): void {
    if (this.ended) {
      this.replay();
      return;
    }
    this.playing = !this.playing;
    if (this.playing) {
      this.runScene(this.sceneIndex);
    } else {
      this.clearTimers();
      this.playbackGen += 1;
      this.alarms.stopSpeech();
    }
  }

  replay(): void {
    this.startFromBeginning();
  }

  jumpTo(index: number): void {
    if (index < 0 || index >= this.guide.scenes.length) return;
    this.runScene(index);
  }

  toggleSound(): void {
    this.soundEnabled = !this.soundEnabled;
    if (!this.soundEnabled) {
      this.alarms.stopSpeech();
      this.speechFinished = true;
      this.tryAdvance(this.playbackGen);
    } else if (this.playing) {
      this.runScene(this.sceneIndex);
    }
  }

  close(): void {
    this.haltAll();
    this.activeModule = null;
    this.closed.emit();
  }

  private startFromBeginning(): void {
    this.runScene(0);
  }

  private haltAll(): void {
    this.playbackGen += 1;
    this.playing = false;
    this.clearTimers();
    this.alarms.stopSpeech();
  }

  private clearTimers(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.advanceTimeout) {
      clearTimeout(this.advanceTimeout);
      this.advanceTimeout = null;
    }
  }

  private runScene(index: number): void {
    if (!this.activeModule) return;
    this.clearTimers();
    this.playbackGen += 1;
    const gen = this.playbackGen;

    this.sceneIndex = index;
    this.sceneProgress = 0;
    this.sceneElapsedMs = 0;
    this.ended = false;
    this.playing = true;
    this.minDwellReached = false;
    this.speechFinished = !this.soundEnabled;

    const targetDwell = this.soundEnabled ? this.minDwellWithVoiceMs : this.dwellMutedMs;
    this.timer = setInterval(() => {
      if (gen !== this.playbackGen || !this.playing) return;
      this.sceneElapsedMs += this.tickMs;
      const pct = Math.min(96, (this.sceneElapsedMs / targetDwell) * 96);
      this.sceneProgress = pct;
      if (this.sceneElapsedMs >= targetDwell && !this.minDwellReached) {
        this.minDwellReached = true;
        this.tryAdvance(gen);
      }
    }, this.tickMs);

    if (this.soundEnabled) {
      const sc = this.activeScene;
      const enSc = this.englishGuide.scenes[this.sceneIndex] ?? sc;
      void this.alarms.speakGuideStep(sc.speech, this.lang, enSc.speech).then((status) => {
        if (gen !== this.playbackGen || !this.playing || !this.soundEnabled) return;
        if (status === 'cancelled') return;
        this.advanceTimeout = setTimeout(() => {
          if (gen !== this.playbackGen || !this.playing) return;
          this.speechFinished = true;
          this.tryAdvance(gen);
        }, this.pauseBetweenScenesMs);
      });
    }
  }

  private tryAdvance(gen: number): void {
    if (gen !== this.playbackGen || !this.playing) return;
    if (!this.minDwellReached) return;
    if (this.soundEnabled && !this.speechFinished) return;

    this.clearTimers();
    this.sceneProgress = 100;

    if (this.sceneIndex < this.guide.scenes.length - 1) {
      this.advanceTimeout = setTimeout(() => {
        if (gen !== this.playbackGen || !this.playing) return;
        this.runScene(this.sceneIndex + 1);
      }, 260);
    } else {
      this.playing = false;
      this.ended = true;
    }
  }
}
