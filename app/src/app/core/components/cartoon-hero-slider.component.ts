import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
} from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import { LanguageCode } from '../i18n/translations';
import {
  CartoonActContent,
  CartoonLang,
  CartoonPlayerUi,
  CartoonStoryContent,
  getCartoonUi,
} from '../i18n/translations-cartoon';
import { OfflineAlarmService } from '../services/offline-alarm.service';

@Component({
  selector: 'app-cartoon-hero-slider',
  standalone: true,
  imports: [CommonModule, IonIcon],
  template: `
    <!-- Collapsed Bar (Home screen optional compact mode) -->
    <div *ngIf="collapsible && collapsed" class="pp-cartoon-collapsed" [class.light]="theme === 'light'">
      <button type="button" class="pp-cartoon-collapsed-btn" (click)="setCollapsed(false)">
        <span class="pp-cartoon-collapsed-ico"><ion-icon name="play-circle-outline"></ion-icon></span>
        <span class="pp-cartoon-collapsed-text">
          <strong>{{ ui.expandBtn }}</strong>
          <small>{{ story.title }}</small>
        </span>
        <span class="pp-cartoon-collapsed-pill">EN · ગુજ · हिन्दी</span>
        <ion-icon name="chevron-down-outline"></ion-icon>
      </button>
    </div>

    <!-- Full Animated Cartoon Video Hero Slider -->
    <section
      *ngIf="!collapsible || !collapsed"
      class="pp-cartoon-slider"
      [class.light]="theme === 'light'"
      [class.dark]="theme === 'dark'"
      [class.is-problem]="act === 'problem'"
      [class.is-solved]="act === 'solved'"
      (touchstart)="onTouchStart($event)"
      (touchend)="onTouchEnd($event)"
      aria-label="PillPal Cartoon Explainer Stories"
    >
      <!-- Top Bar: Kicker + Voice Language Switch + Collapse -->
      <div class="pp-cs-top">
        <div class="pp-cs-kicker">
          <ion-icon name="sparkles-outline"></ion-icon>
          <span>{{ ui.kicker }}</span>
        </div>

        <div class="pp-cs-top-right">
          <div class="pp-cs-lang" role="group" aria-label="Cartoon voice language">
            <button
              *ngFor="let ql of quickLangs"
              type="button"
              [class.active]="activeVoiceLang === ql.code"
              (click)="selectVoiceLang(ql.code)"
            >
              {{ ql.short }}
            </button>
          </div>
          <button
            *ngIf="collapsible"
            type="button"
            class="pp-cs-min-btn"
            (click)="setCollapsed(true)"
            [title]="ui.collapseBtn"
            [attr.aria-label]="ui.collapseBtn"
          >
            <ion-icon name="close-outline"></ion-icon>
          </button>
        </div>
      </div>

      <!-- Story Switcher Tabs -->
      <div class="pp-cs-tabs" role="tablist">
        <button
          *ngFor="let s of ui.stories; let i = index"
          type="button"
          role="tab"
          class="pp-cs-tab"
          [class.active]="i === activeIndex"
          (click)="goToSlide(i, true)"
        >
          {{ s.shortLabel }}
        </button>
      </div>

      <!-- Animated Cartoon Stage -->
      <div class="pp-cs-stage">
        <button type="button" class="pp-cs-nav prev" (click)="prevSlide()" [attr.aria-label]="ui.prevAria">
          <ion-icon name="chevron-back-outline"></ion-icon>
        </button>

        <div class="pp-cs-viewport">
          <!-- Problem vs Solved Toggle Bar inside Video -->
          <div class="pp-cs-act-bar">
            <button
              type="button"
              class="pp-cs-act-btn problem"
              [class.active]="act === 'problem'"
              (click)="switchAct('problem', true)"
            >
              <ion-icon name="warning-outline"></ion-icon>
              <span>{{ ui.withoutPill }}</span>
            </button>
            <span class="pp-cs-act-arrow" aria-hidden="true">→</span>
            <button
              type="button"
              class="pp-cs-act-btn solved"
              [class.active]="act === 'solved'"
              (click)="switchAct('solved', true)"
            >
              <ion-icon name="checkmark-circle-outline"></ion-icon>
              <span>{{ ui.withPill }}</span>
            </button>
          </div>

          <!-- Animated Cartoon SVG Scenes -->
          <div class="pp-cs-scene-box" [ngSwitch]="story.id + '-' + act" (click)="togglePlay()">
            <!-- STORY 1 · PROBLEM: Illegible Handwritten Rx -->
            <svg *ngSwitchCase="'rx-confusion-problem'" viewBox="0 0 360 170" class="pp-cartoon-svg" aria-hidden="true">
              <defs>
                <linearGradient id="bgP1" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#fff1f2" />
                  <stop offset="100%" stop-color="#ffe4e6" />
                </linearGradient>
              </defs>
              <rect width="360" height="170" rx="16" fill="url(#bgP1)" />
              <!-- Messy Prescription Paper -->
              <g class="anim-float-slow">
                <rect x="200" y="24" width="128" height="122" rx="10" fill="#ffffff" stroke="#fca5a5" stroke-width="2.5" />
                <text x="214" y="45" font-size="11" font-weight="800" fill="#b91c1c">Rx · Doctor Note</text>
                <path d="M214 64 Q232 56 248 64 T282 62 T310 66" fill="none" stroke="#64748b" stroke-width="3" stroke-linecap="round" />
                <text x="214" y="88" font-size="14" font-weight="800" fill="#dc2626" font-style="italic">1-0-1 BD A/F ??</text>
                <path d="M214 106 Q238 98 260 107 T305 104" fill="none" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round" />
                <circle cx="298" cy="126" r="13" fill="#fee2e2" />
                <text x="294" y="131" font-size="14" font-weight="900" fill="#dc2626">!</text>
              </g>
              <!-- Floating Question Marks -->
              <text x="155" y="42" font-size="22" font-weight="900" fill="#dc2626" class="anim-bob-q">?</text>
              <text x="176" y="64" font-size="16" font-weight="900" fill="#ea580c" class="anim-bob-q2">?</text>
              <!-- Confused Cartoon Elder -->
              <g class="anim-head-shake">
                <!-- Shoulders / Kurta -->
                <path d="M44 168 C46 130 68 118 96 118 C124 118 146 130 148 168 Z" fill="#0f766e" />
                <path d="M84 118 L96 138 L108 118" fill="#ccfbf1" />
                <!-- Neck & Face -->
                <rect x="86" y="96" width="20" height="26" rx="8" fill="#f3c6a5" />
                <circle cx="96" cy="70" r="34" fill="#fcd5b5" stroke="#e5a97f" stroke-width="2" />
                <!-- White Hair & Mustache -->
                <path d="M62 66 C62 40 80 30 96 30 C112 30 130 40 130 66 C122 50 110 46 96 46 C82 46 70 50 62 66 Z" fill="#e2e8f0" />
                <!-- Glasses -->
                <circle cx="83" cy="69" r="9" fill="#ffffff" stroke="#334155" stroke-width="2.2" />
                <circle cx="109" cy="69" r="9" fill="#ffffff" stroke="#334155" stroke-width="2.2" />
                <line x1="92" y1="69" x2="100" y2="69" stroke="#334155" stroke-width="2.2" />
                <!-- Confused Pupils & Wavy Mouth -->
                <circle cx="84" cy="69" r="3" fill="#0f172a" />
                <circle cx="110" cy="69" r="3" fill="#0f172a" />
                <path d="M83 89 Q90 83 96 89 Q102 95 109 88" fill="none" stroke="#991b1b" stroke-width="2.6" stroke-linecap="round" />
                <!-- Magnifying glass hand -->
                <circle cx="146" cy="108" r="14" fill="rgba(255,255,255,0.7)" stroke="#475569" stroke-width="3" />
                <line x1="136" y1="118" x2="124" y2="132" stroke="#475569" stroke-width="4" stroke-linecap="round" />
              </g>
            </svg>

            <!-- STORY 1 · SOLVED: Photo + Chat Translation & Check Confirm -->
            <svg *ngSwitchCase="'rx-confusion-solved'" viewBox="0 0 360 170" class="pp-cartoon-svg" aria-hidden="true">
              <defs>
                <linearGradient id="bgS1" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#ecfdf5" />
                  <stop offset="100%" stop-color="#d1fae5" />
                </linearGradient>
              </defs>
              <rect width="360" height="170" rx="16" fill="url(#bgS1)" />
              <!-- Sparkling PillPal Phone -->
              <g class="anim-float-slow">
                <rect x="192" y="16" width="140" height="138" rx="18" fill="#0f172a" />
                <rect x="200" y="24" width="124" height="122" rx="12" fill="#ffffff" />
                <rect x="200" y="24" width="124" height="24" rx="8" fill="#0c625b" />
                <text x="210" y="40" font-size="10" font-weight="800" fill="#ffffff">PillPal AI · Clear Rx</text>
                <!-- Translated Meal Icons -->
                <rect x="208" y="56" width="108" height="26" rx="8" fill="#f0fdfa" stroke="#99f6e4" />
                <text x="216" y="72" font-size="10.5" font-weight="800" fill="#0c625b">☀ 1 Tab · Breakfast</text>
                <rect x="208" y="88" width="108" height="26" rx="8" fill="#f0fdfa" stroke="#99f6e4" />
                <text x="216" y="104" font-size="10.5" font-weight="800" fill="#0c625b">🌙 1 Tab · Dinner</text>
                <!-- Big Green Check Confirm Pill -->
                <g class="anim-pulse-scale">
                  <rect x="220" y="120" width="84" height="20" rx="10" fill="#16a34a" />
                  <path d="M254 130 L260 135 L270 125" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
                </g>
              </g>
              <!-- Sparkles -->
              <circle cx="176" cy="40" r="5" fill="#10b981" class="anim-sparkle" />
              <circle cx="164" cy="70" r="3.5" fill="#0d9488" class="anim-sparkle2" />
              <!-- Happy Cartoon Elder -->
              <g class="anim-nod-happy">
                <path d="M44 168 C46 130 68 118 96 118 C124 118 146 130 148 168 Z" fill="#0c625b" />
                <path d="M84 118 L96 138 L108 118" fill="#99f6e4" />
                <rect x="86" y="96" width="20" height="26" rx="8" fill="#f3c6a5" />
                <circle cx="96" cy="70" r="34" fill="#fcd5b5" stroke="#e5a97f" stroke-width="2" />
                <path d="M62 66 C62 40 80 30 96 30 C112 30 130 40 130 66 C122 50 110 46 96 46 C82 46 70 50 62 66 Z" fill="#f1f5f9" />
                <circle cx="83" cy="69" r="9" fill="#ffffff" stroke="#0c625b" stroke-width="2.2" />
                <circle cx="109" cy="69" r="9" fill="#ffffff" stroke="#0c625b" stroke-width="2.2" />
                <line x1="92" y1="69" x2="100" y2="69" stroke="#0c625b" stroke-width="2.2" />
                <circle cx="84" cy="69" r="3" fill="#0f172a" />
                <circle cx="110" cy="69" r="3" fill="#0f172a" />
                <!-- Big Relieved Smile -->
                <path d="M82 85 Q96 98 110 85" fill="none" stroke="#15803d" stroke-width="3" stroke-linecap="round" />
                <!-- Thumbs Up / Check Badge -->
                <circle cx="152" cy="116" r="16" fill="#16a34a" class="anim-pulse-scale" />
                <path d="M145 116 L150 121 L160 111" fill="none" stroke="#ffffff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
              </g>
            </svg>

            <!-- STORY 2 · PROBLEM: Silent Phone & Missed Night Pill -->
            <svg *ngSwitchCase="'missed-alarm-problem'" viewBox="0 0 360 170" class="pp-cartoon-svg" aria-hidden="true">
              <defs>
                <linearGradient id="bgP2" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#1e1b4b" />
                  <stop offset="100%" stop-color="#312e81" />
                </linearGradient>
              </defs>
              <rect width="360" height="170" rx="16" fill="url(#bgP2)" />
              <!-- Crescent Moon & Stars -->
              <circle cx="52" cy="36" r="14" fill="#fde047" />
              <circle cx="58" cy="32" r="12" fill="#1e1b4b" />
              <circle cx="96" cy="24" r="2.2" fill="#fef08a" class="anim-sparkle" />
              <circle cx="136" cy="34" r="1.8" fill="#fef08a" class="anim-sparkle2" />
              <!-- Sleeping Elder in Bed -->
              <rect x="26" y="122" width="166" height="36" rx="12" fill="#334155" />
              <rect x="34" y="106" width="44" height="22" rx="10" fill="#e2e8f0" />
              <circle cx="64" cy="96" r="24" fill="#f3c6a5" />
              <path d="M44 90 C46 72 62 68 78 74 C70 80 56 80 44 90 Z" fill="#e2e8f0" />
              <!-- Closed eyes -->
              <path d="M56 96 Q61 100 66 96" fill="none" stroke="#334155" stroke-width="2" stroke-linecap="round" />
              <path d="M70 96 Q75 100 80 96" fill="none" stroke="#334155" stroke-width="2" stroke-linecap="round" />
              <path d="M84 114 Q140 108 188 122 L188 152 L76 152 Z" fill="#6366f1" />
              <!-- Floating Zzz -->
              <text x="98" y="64" font-size="16" font-weight="800" fill="#c7d2fe" class="anim-bob-q">Z</text>
              <text x="116" y="48" font-size="20" font-weight="800" fill="#a5b4fc" class="anim-bob-q2">z</text>
              <!-- Silent Ignored Phone on Nightstand -->
              <rect x="220" y="42" width="108" height="106" rx="16" fill="#0f172a" stroke="#475569" stroke-width="2" />
              <rect x="230" y="54" width="88" height="82" rx="10" fill="#1e293b" />
              <text x="242" y="76" font-size="14" font-weight="800" fill="#94a3b8">10:30 PM</text>
              <!-- Red Bell Crossed Out (SILENT) -->
              <rect x="236" y="88" width="76" height="34" rx="8" fill="#450a0a" stroke="#dc2626" />
              <text x="246" y="109" font-size="11" font-weight="800" fill="#fca5a5">🔕 SILENT · MISSED</text>
            </svg>

            <!-- STORY 2 · SOLVED: Full-Screen Loud Alarm + Vibration -->
            <svg *ngSwitchCase="'missed-alarm-solved'" viewBox="0 0 360 170" class="pp-cartoon-svg" aria-hidden="true">
              <defs>
                <linearGradient id="bgS2" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#064e3b" />
                  <stop offset="100%" stop-color="#0c625b" />
                </linearGradient>
              </defs>
              <rect width="360" height="170" rx="16" fill="url(#bgS2)" />
              <!-- Expanding Sound Waves -->
              <circle cx="258" cy="85" r="56" fill="none" stroke="#5eead4" stroke-width="2" opacity="0.45" class="anim-wave-ring" />
              <circle cx="258" cy="85" r="74" fill="none" stroke="#5eead4" stroke-width="1.8" opacity="0.25" class="anim-wave-ring2" />
              <!-- Awake Smiling Elder -->
              <g class="anim-nod-happy">
                <path d="M36 168 C38 128 60 116 90 116 C120 116 142 128 144 168 Z" fill="#0f766e" />
                <circle cx="90" cy="68" r="32" fill="#fcd5b5" />
                <path d="M58 64 C58 38 76 30 90 30 C104 30 122 38 122 64 C112 48 102 46 90 46 C78 46 68 48 58 64 Z" fill="#f1f5f9" />
                <circle cx="78" cy="66" r="4" fill="#0f172a" />
                <circle cx="102" cy="66" r="4" fill="#0f172a" />
                <path d="M77 83 Q90 95 103 83" fill="none" stroke="#14532d" stroke-width="3" stroke-linecap="round" />
                <!-- Cup of water & pill -->
                <rect x="134" y="108" width="22" height="28" rx="4" fill="#bae6fd" stroke="#ffffff" stroke-width="2" />
              </g>
              <!-- Shaking Full-Screen Alarm Phone -->
              <g class="anim-ring-vibrate">
                <rect x="192" y="16" width="132" height="138" rx="18" fill="#0f172a" stroke="#5eead4" stroke-width="2.5" />
                <rect x="200" y="24" width="116" height="122" rx="12" fill="#062c28" />
                <circle cx="258" cy="48" r="13" fill="#14b8a6" />
                <text x="251" y="53" font-size="14">🔔</text>
                <text x="218" y="76" font-size="11" font-weight="800" fill="#ffffff">Metformin 500</text>
                <text x="220" y="90" font-size="9" font-weight="700" fill="#99f6e4">🔊 FULL VOLUME</text>
                <rect x="210" y="102" width="96" height="18" rx="9" fill="#16a34a" />
                <text x="234" y="114" font-size="9.5" font-weight="800" fill="#ffffff">✓ TAKEN</text>
                <rect x="210" y="124" width="96" height="16" rx="8" fill="rgba(255,255,255,0.16)" />
                <text x="231" y="135" font-size="9" font-weight="700" fill="#e2e8f0">⏰ SNOOZE</text>
              </g>
            </svg>

            <!-- STORY 3 · PROBLEM: Empty Strip at Night -->
            <svg *ngSwitchCase="'empty-stock-problem'" viewBox="0 0 360 170" class="pp-cartoon-svg" aria-hidden="true">
              <defs>
                <linearGradient id="bgP3" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#fff7ed" />
                  <stop offset="100%" stop-color="#ffedd5" />
                </linearGradient>
              </defs>
              <rect width="360" height="170" rx="16" fill="url(#bgP3)" />
              <!-- Empty Blister Strip -->
              <g class="anim-head-shake">
                <rect x="196" y="34" width="132" height="84" rx="12" fill="#e2e8f0" stroke="#94a3b8" stroke-width="2.5" />
                <circle cx="222" cy="60" r="11" fill="#ffffff" stroke="#cbd5e1" stroke-dasharray="3 2" stroke-width="2" />
                <circle cx="262" cy="60" r="11" fill="#ffffff" stroke="#cbd5e1" stroke-dasharray="3 2" stroke-width="2" />
                <circle cx="302" cy="60" r="11" fill="#ffffff" stroke="#cbd5e1" stroke-dasharray="3 2" stroke-width="2" />
                <circle cx="222" cy="92" r="11" fill="#ffffff" stroke="#cbd5e1" stroke-dasharray="3 2" stroke-width="2" />
                <circle cx="262" cy="92" r="11" fill="#ffffff" stroke="#cbd5e1" stroke-dasharray="3 2" stroke-width="2" />
                <circle cx="302" cy="92" r="11" fill="#fee2e2" stroke="#ef4444" stroke-width="2" />
                <text x="298" y="96" font-size="11" font-weight="900" fill="#dc2626">0</text>
              </g>
              <!-- Closed Pharmacy Sign -->
              <rect x="210" y="128" width="104" height="26" rx="8" fill="#dc2626" />
              <text x="220" y="145" font-size="10.5" font-weight="800" fill="#ffffff">PHARMACY CLOSED</text>
              <!-- Worried Elder -->
              <g class="anim-bob-q">
                <path d="M44 168 C46 130 68 118 96 118 C124 118 146 130 148 168 Z" fill="#b45309" />
                <circle cx="96" cy="70" r="34" fill="#fcd5b5" stroke="#e5a97f" stroke-width="2" />
                <path d="M62 66 C62 40 80 30 96 30 C112 30 130 40 130 66 C122 50 110 46 96 46 C82 46 70 50 62 66 Z" fill="#e2e8f0" />
                <!-- Sweat drop -->
                <path d="M132 52 C137 60 137 66 132 68 C127 66 127 60 132 52 Z" fill="#38bdf8" />
                <circle cx="83" cy="69" r="3.8" fill="#0f172a" />
                <circle cx="109" cy="69" r="3.8" fill="#0f172a" />
                <!-- Open shocked mouth -->
                <ellipse cx="96" cy="89" rx="8" ry="6" fill="#991b1b" />
              </g>
            </svg>

            <!-- STORY 3 · SOLVED: Auto-Count & 5-Day Refill Alert -->
            <svg *ngSwitchCase="'empty-stock-solved'" viewBox="0 0 360 170" class="pp-cartoon-svg" aria-hidden="true">
              <defs>
                <linearGradient id="bgS3" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#f0fdfa" />
                  <stop offset="100%" stop-color="#ccfbf1" />
                </linearGradient>
              </defs>
              <rect width="360" height="170" rx="16" fill="url(#bgS3)" />
              <!-- Full Green Stock Card + Calendar -->
              <g class="anim-float-slow">
                <rect x="190" y="20" width="144" height="130" rx="16" fill="#ffffff" stroke="#14b8a6" stroke-width="2.5" />
                <rect x="202" y="32" width="120" height="26" rx="8" fill="#fef3c7" stroke="#f59e0b" />
                <text x="211" y="49" font-size="10.5" font-weight="800" fill="#92400e">🔔 Refill Alert · 4d left</text>
                <!-- Fresh Pill Strip -->
                <rect x="206" y="68" width="112" height="44" rx="9" fill="#ecfdf5" stroke="#16a34a" stroke-width="2" />
                <circle cx="226" cy="82" r="6" fill="#16a34a" />
                <circle cx="248" cy="82" r="6" fill="#16a34a" />
                <circle cx="270" cy="82" r="6" fill="#16a34a" />
                <circle cx="292" cy="82" r="6" fill="#16a34a" />
                <circle cx="226" cy="99" r="6" fill="#16a34a" />
                <circle cx="248" cy="99" r="6" fill="#16a34a" />
                <circle cx="270" cy="99" r="6" fill="#bbf7d0" />
                <circle cx="292" cy="99" r="6" fill="#bbf7d0" />
                <rect x="206" y="120" width="112" height="20" rx="10" fill="#0c625b" class="anim-pulse-scale" />
                <text x="220" y="133" font-size="9.5" font-weight="800" fill="#ffffff">✓ Auto-Stock Ready</text>
              </g>
              <!-- Happy Caregiver / Grandfather -->
              <g class="anim-nod-happy">
                <path d="M44 168 C46 130 68 118 96 118 C124 118 146 130 148 168 Z" fill="#0c625b" />
                <circle cx="96" cy="70" r="34" fill="#fcd5b5" stroke="#e5a97f" stroke-width="2" />
                <path d="M62 66 C62 40 80 30 96 30 C112 30 130 40 130 66 C122 50 110 46 96 46 C82 46 70 50 62 66 Z" fill="#f1f5f9" />
                <circle cx="83" cy="69" r="3.8" fill="#0f172a" />
                <circle cx="109" cy="69" r="3.8" fill="#0f172a" />
                <path d="M82 85 Q96 98 110 85" fill="none" stroke="#15803d" stroke-width="3" stroke-linecap="round" />
                <circle cx="152" cy="116" r="16" fill="#16a34a" class="anim-pulse-scale" />
                <text x="145" y="121" font-size="14" font-weight="900" fill="#ffffff">✓</text>
              </g>
            </svg>
          </div>

          <!-- Dialogue Speech Bubble & Live Subtitles -->
          <div class="pp-cs-copy">
            <div class="pp-cs-badge-row">
              <span class="pp-cs-act-badge" [class.problem]="act === 'problem'" [class.solved]="act === 'solved'">
                {{ currentAct.badge }}
              </span>
              <span class="pp-cs-speech-bubble">{{ currentAct.bubble }}</span>
            </div>
            <h4>{{ currentAct.headline }}</h4>
            <p>{{ currentAct.caption }}</p>
          </div>
        </div>

        <button type="button" class="pp-cs-nav next" (click)="nextSlide()" [attr.aria-label]="ui.nextAria">
          <ion-icon name="chevron-forward-outline"></ion-icon>
        </button>
      </div>

      <!-- Mini-Video Progress Bar & Controls -->
      <div class="pp-cs-controls">
        <button type="button" class="pp-cs-play-btn" (click)="togglePlay()">
          <ion-icon [name]="playing ? 'pause-outline' : 'play-outline'"></ion-icon>
          <span>{{ playing ? ui.pause : ui.watchListen }}</span>
        </button>

        <button
          type="button"
          class="pp-cs-voice-btn"
          [class.on]="!muted"
          (click)="toggleMute()"
          [attr.aria-label]="muted ? ui.voiceOff : ui.voiceOn"
        >
          <ion-icon [name]="muted ? 'volume-mute-outline' : 'volume-high-outline'"></ion-icon>
          <span>{{ muted ? ui.voiceOff : ui.voiceOn }}</span>
        </button>

        <div class="pp-cs-dots" aria-label="Story slides">
          <button
            *ngFor="let s of ui.stories; let i = index"
            type="button"
            class="pp-cs-dot"
            [class.active]="i === activeIndex"
            (click)="goToSlide(i, true)"
            [attr.aria-label]="s.title"
          ></button>
        </div>

        <button type="button" class="pp-cs-replay-btn" (click)="replayStory()" [title]="ui.replay">
          <ion-icon name="refresh-outline"></ion-icon>
        </button>
      </div>

      <div *ngIf="!hasSpokenYet" class="pp-cs-hint">
        {{ ui.tapVoiceHint }}
      </div>
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
      }

      .pp-cartoon-collapsed {
        margin-bottom: 12px;
      }

      .pp-cartoon-collapsed-btn {
        width: 100%;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 14px;
        border-radius: 16px;
        border: 1px solid #bfdbfe;
        background: linear-gradient(90deg, #eff6ff 0%, #f0fdfa 100%);
        color: #0c625b;
        cursor: pointer;
        text-align: left;
      }

      .pp-cartoon-collapsed-ico {
        width: 32px;
        height: 32px;
        border-radius: 10px;
        background: #0c625b;
        color: #ffffff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 18px;
        flex-shrink: 0;
      }

      .pp-cartoon-collapsed-text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }

      .pp-cartoon-collapsed-text strong {
        font-size: 0.88em;
      }

      .pp-cartoon-collapsed-text small {
        font-size: 0.76em;
        color: #475569;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .pp-cartoon-collapsed-pill {
        font-size: 0.72em;
        font-weight: 800;
        padding: 3px 8px;
        border-radius: 999px;
        background: #ffffff;
        border: 1px solid #cbd5e1;
        color: #0c625b;
        flex-shrink: 0;
      }

      .pp-cartoon-slider {
        position: relative;
        z-index: 1;
        border-radius: 18px;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .pp-cartoon-slider.dark {
        background: rgba(6, 36, 34, 0.52);
        border: 1px solid rgba(94, 234, 212, 0.28);
        color: #ffffff;
        backdrop-filter: blur(8px);
      }

      .pp-cartoon-slider.light {
        background: #ffffff;
        border: 1px solid var(--pp-border, #dce5e6);
        color: var(--pp-text, #0f1f24);
        box-shadow: 0 6px 20px rgba(12, 98, 91, 0.08);
        margin-bottom: 14px;
      }

      .pp-cs-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }

      .pp-cs-kicker {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 0.76em;
        font-weight: 800;
        letter-spacing: 0.02em;
      }

      .dark .pp-cs-kicker {
        color: #99f6e4;
      }

      .light .pp-cs-kicker {
        color: #0c625b;
      }

      .pp-cs-top-right {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .pp-cs-lang {
        display: inline-flex;
        padding: 2px;
        border-radius: 999px;
        gap: 2px;
      }

      .dark .pp-cs-lang {
        background: rgba(255, 255, 255, 0.14);
      }

      .light .pp-cs-lang {
        background: #eef4f3;
      }

      .pp-cs-lang button {
        border: 0;
        background: transparent;
        font-size: 11px;
        font-weight: 800;
        padding: 3px 8px;
        border-radius: 999px;
        cursor: pointer;
      }

      .dark .pp-cs-lang button {
        color: #e2e8f0;
      }

      .dark .pp-cs-lang button.active {
        background: #ffffff;
        color: #0c625b;
      }

      .light .pp-cs-lang button {
        color: #475569;
      }

      .light .pp-cs-lang button.active {
        background: #0c625b;
        color: #ffffff;
      }

      .pp-cs-min-btn {
        width: 26px;
        height: 26px;
        border-radius: 999px;
        border: 1px solid #cbd5e1;
        background: #f8fafc;
        color: #475569;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }

      .pp-cs-tabs {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 6px;
      }

      .pp-cs-tab {
        border-radius: 10px;
        padding: 5px 6px;
        font-size: 0.72em;
        font-weight: 700;
        cursor: pointer;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        border: 1px solid transparent;
        transition: all 0.15s ease;
      }

      .dark .pp-cs-tab {
        background: rgba(255, 255, 255, 0.08);
        color: #cbd5e1;
        border-color: rgba(255, 255, 255, 0.12);
      }

      .dark .pp-cs-tab.active {
        background: rgba(94, 234, 212, 0.24);
        color: #ffffff;
        border-color: #5eead4;
      }

      .light .pp-cs-tab {
        background: #f1f5f9;
        color: #475569;
        border-color: #e2e8f0;
      }

      .light .pp-cs-tab.active {
        background: #e6f6f4;
        color: #0c625b;
        border-color: #0c625b;
      }

      .pp-cs-stage {
        position: relative;
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .pp-cs-nav {
        width: 28px;
        height: 28px;
        border-radius: 999px;
        border: 1px solid transparent;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
      }

      .dark .pp-cs-nav {
        background: rgba(255, 255, 255, 0.14);
        color: #ffffff;
      }

      .light .pp-cs-nav {
        background: #f1f5f9;
        border-color: #cbd5e1;
        color: #0c625b;
      }

      .pp-cs-viewport {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .pp-cs-act-bar {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .pp-cs-act-btn {
        flex: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        padding: 5px 8px;
        border-radius: 999px;
        font-size: 0.72em;
        font-weight: 800;
        cursor: pointer;
        border: 1px solid transparent;
        transition: all 0.18s ease;
      }

      .dark .pp-cs-act-btn {
        background: rgba(255, 255, 255, 0.08);
        color: #cbd5e1;
      }

      .light .pp-cs-act-btn {
        background: #f8fafc;
        color: #475569;
        border-color: #e2e8f0;
      }

      .pp-cs-act-btn.problem.active {
        background: #dc2626;
        color: #ffffff;
        border-color: #dc2626;
      }

      .pp-cs-act-btn.solved.active {
        background: #16a34a;
        color: #ffffff;
        border-color: #16a34a;
      }

      .pp-cs-act-arrow {
        font-weight: 800;
        font-size: 0.82em;
        opacity: 0.7;
      }

      .pp-cs-scene-box {
        width: 100%;
        border-radius: 14px;
        overflow: hidden;
        cursor: pointer;
        box-shadow: 0 4px 12px rgba(15, 23, 42, 0.14);
      }

      .pp-cartoon-svg {
        display: block;
        width: 100%;
        height: auto;
        max-height: 164px;
      }

      .pp-cs-copy {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .pp-cs-badge-row {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
      }

      .pp-cs-act-badge {
        font-size: 0.68em;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        padding: 2px 8px;
        border-radius: 999px;
      }

      .pp-cs-act-badge.problem {
        background: #fee2e2;
        color: #b91c1c;
      }

      .pp-cs-act-badge.solved {
        background: #dcfce7;
        color: #15803d;
      }

      .pp-cs-speech-bubble {
        font-size: 0.74em;
        font-weight: 700;
        font-style: italic;
        padding: 2px 8px;
        border-radius: 10px;
      }

      .dark .pp-cs-speech-bubble {
        background: rgba(255, 255, 255, 0.12);
        color: #fef08a;
      }

      .light .pp-cs-speech-bubble {
        background: #fef9c3;
        color: #854d0e;
      }

      .pp-cs-copy h4 {
        margin: 0;
        font-size: 0.92em;
        line-height: 1.3;
        font-weight: 800;
      }

      .pp-cs-copy p {
        margin: 0;
        font-size: 0.78em;
        line-height: 1.4;
        opacity: 0.9;
      }

      .pp-cs-controls {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        padding-top: 2px;
      }

      .pp-cs-play-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        border: 0;
        border-radius: 999px;
        padding: 6px 12px;
        font-size: 0.76em;
        font-weight: 800;
        cursor: pointer;
        background: linear-gradient(135deg, #10b981 0%, #059669 100%);
        color: #ffffff;
      }

      .pp-cs-voice-btn,
      .pp-cs-replay-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        border-radius: 999px;
        padding: 5px 10px;
        font-size: 0.73em;
        font-weight: 700;
        cursor: pointer;
        border: 1px solid transparent;
      }

      .dark .pp-cs-voice-btn,
      .dark .pp-cs-replay-btn {
        background: rgba(255, 255, 255, 0.12);
        color: #e2e8f0;
      }

      .dark .pp-cs-voice-btn.on {
        background: rgba(94, 234, 212, 0.22);
        border-color: #5eead4;
        color: #ffffff;
      }

      .light .pp-cs-voice-btn,
      .light .pp-cs-replay-btn {
        background: #f1f5f9;
        border-color: #cbd5e1;
        color: #334155;
      }

      .light .pp-cs-voice-btn.on {
        background: #e6f6f4;
        border-color: #0c625b;
        color: #0c625b;
      }

      .pp-cs-dots {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
      }

      .pp-cs-dot {
        width: 8px;
        height: 8px;
        border-radius: 999px;
        border: 0;
        padding: 0;
        cursor: pointer;
        transition: width 0.2s ease, opacity 0.2s ease;
        opacity: 0.45;
      }

      .dark .pp-cs-dot {
        background: #ffffff;
      }

      .light .pp-cs-dot {
        background: #0c625b;
      }

      .pp-cs-dot.active {
        width: 22px;
        opacity: 1;
      }

      .pp-cs-hint {
        font-size: 0.7em;
        text-align: center;
        opacity: 0.8;
      }

      /* Cartoon SVG Animations */
      .anim-head-shake {
        transform-origin: 96px 86px;
        animation: ppHeadShake 2.6s ease-in-out infinite;
      }

      .anim-nod-happy {
        transform-origin: 96px 105px;
        animation: ppNodHappy 2.2s ease-in-out infinite;
      }

      .anim-float-slow {
        animation: ppFloatSlow 3.2s ease-in-out infinite;
      }

      .anim-bob-q {
        animation: ppBobQ 1.8s ease-in-out infinite;
      }

      .anim-bob-q2 {
        animation: ppBobQ 2.2s ease-in-out 0.4s infinite;
      }

      .anim-pulse-scale {
        transform-origin: center;
        transform-box: fill-box;
        animation: ppPulseScale 1.7s ease-in-out infinite;
      }

      .anim-ring-vibrate {
        transform-origin: 258px 85px;
        animation: ppVibrate 0.75s ease-in-out infinite;
      }

      .anim-wave-ring {
        transform-origin: 258px 85px;
        animation: ppWaveExpand 1.9s ease-out infinite;
      }

      .anim-wave-ring2 {
        transform-origin: 258px 85px;
        animation: ppWaveExpand 1.9s ease-out 0.65s infinite;
      }

      .anim-sparkle {
        animation: ppTwinkle 1.6s ease-in-out infinite;
      }

      .anim-sparkle2 {
        animation: ppTwinkle 1.6s ease-in-out 0.8s infinite;
      }

      @keyframes ppHeadShake {
        0%,
        100% {
          transform: rotate(0deg);
        }
        25% {
          transform: rotate(-3deg);
        }
        75% {
          transform: rotate(3deg);
        }
      }

      @keyframes ppNodHappy {
        0%,
        100% {
          transform: translateY(0px);
        }
        50% {
          transform: translateY(-4px);
        }
      }

      @keyframes ppFloatSlow {
        0%,
        100% {
          transform: translateY(0px);
        }
        50% {
          transform: translateY(-5px);
        }
      }

      @keyframes ppBobQ {
        0%,
        100% {
          transform: translateY(0px);
        }
        50% {
          transform: translateY(-6px);
        }
      }

      @keyframes ppPulseScale {
        0%,
        100% {
          transform: scale(1);
        }
        50% {
          transform: scale(1.06);
        }
      }

      @keyframes ppVibrate {
        0%,
        100% {
          transform: rotate(0deg);
        }
        20% {
          transform: rotate(-2.5deg) translateX(-1px);
        }
        40% {
          transform: rotate(2.5deg) translateX(1px);
        }
        60% {
          transform: rotate(-2deg);
        }
        80% {
          transform: rotate(2deg);
        }
      }

      @keyframes ppWaveExpand {
        0% {
          transform: scale(0.78);
          opacity: 0.7;
        }
        100% {
          transform: scale(1.18);
          opacity: 0;
        }
      }

      @keyframes ppTwinkle {
        0%,
        100% {
          opacity: 0.3;
        }
        50% {
          opacity: 1;
        }
      }

      @media (max-width: 860px) {
        .pp-cartoon-slider {
          padding: 10px;
          text-align: left;
        }
      }
    `,
  ],
})
export class CartoonHeroSliderComponent implements OnInit, OnChanges, OnDestroy {
  @Input() lang: LanguageCode = 'en';
  @Input() theme: 'dark' | 'light' = 'dark';
  @Input() collapsible = false;
  @Input() storageKey = 'pillpal_cartoon_collapsed';
  @Output() langChange = new EventEmitter<LanguageCode>();

  readonly quickLangs: Array<{ code: CartoonLang; short: string }> = [
    { code: 'en', short: 'EN' },
    { code: 'gu', short: 'ગુજ' },
    { code: 'hi', short: 'हिन्दी' },
  ];

  activeVoiceLang: CartoonLang = 'en';
  activeIndex = 0;
  act: 'problem' | 'solved' = 'problem';
  playing = false;
  muted = false;
  collapsed = false;
  hasSpokenYet = false;

  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  private playbackGen = 0;
  private touchStartX: number | null = null;

  constructor(private readonly alarmService: OfflineAlarmService) {}

  get ui(): CartoonPlayerUi {
    return getCartoonUi(this.activeVoiceLang);
  }

  get story(): CartoonStoryContent {
    return this.ui.stories[this.activeIndex] || this.ui.stories[0];
  }

  get currentAct(): CartoonActContent {
    return this.act === 'problem' ? this.story.withoutApp : this.story.withApp;
  }

  ngOnInit(): void {
    this.syncLanguageFromInput();
    if (this.collapsible && typeof localStorage !== 'undefined') {
      this.collapsed = localStorage.getItem(this.storageKey) === '1';
    }
    this.scheduleSilentAutoAdvance();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['lang'] && !changes['lang'].firstChange) {
      this.syncLanguageFromInput();
      if (this.playing && !this.muted) {
        void this.playNarratedSequence();
      }
    }
  }

  ngOnDestroy(): void {
    this.clearPreviewTimer();
    this.playbackGen += 1;
    if (this.playing) {
      this.alarmService.stopSpeech();
    }
  }

  setCollapsed(next: boolean): void {
    this.collapsed = next;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(this.storageKey, next ? '1' : '0');
    }
    if (next && this.playing) {
      this.pausePlayback();
    } else if (!next && !this.playing) {
      this.scheduleSilentAutoAdvance();
    }
  }

  selectVoiceLang(code: CartoonLang): void {
    this.activeVoiceLang = code;
    this.langChange.emit(code);
    if (this.playing) {
      void this.playNarratedSequence();
    } else {
      // Tapping language inside hero also plays current act with voice right away!
      this.hasSpokenYet = true;
      this.muted = false;
      this.playing = true;
      void this.playNarratedSequence();
    }
  }

  switchAct(nextAct: 'problem' | 'solved', fromUser = false): void {
    this.act = nextAct;
    if (fromUser && this.playing) {
      void this.playNarratedSequence();
    } else if (fromUser) {
      this.scheduleSilentAutoAdvance();
    }
  }

  goToSlide(index: number, fromUser = false): void {
    const total = this.ui.stories.length;
    this.activeIndex = ((index % total) + total) % total;
    this.act = 'problem';
    if (fromUser && this.playing) {
      void this.playNarratedSequence();
    } else {
      this.scheduleSilentAutoAdvance();
    }
  }

  prevSlide(): void {
    this.goToSlide(this.activeIndex - 1, true);
  }

  nextSlide(): void {
    this.goToSlide(this.activeIndex + 1, true);
  }

  togglePlay(): void {
    if (this.playing) {
      this.pausePlayback();
      return;
    }
    this.hasSpokenYet = true;
    this.playing = true;
    void this.playNarratedSequence();
  }

  toggleMute(): void {
    this.muted = !this.muted;
    if (this.muted) {
      this.alarmService.stopSpeech();
    } else {
      this.hasSpokenYet = true;
      if (this.playing) {
        void this.playNarratedSequence();
      }
    }
  }

  replayStory(): void {
    this.act = 'problem';
    this.hasSpokenYet = true;
    this.playing = true;
    void this.playNarratedSequence();
  }

  onTouchStart(e: TouchEvent): void {
    this.touchStartX = e.changedTouches?.[0]?.clientX ?? null;
  }

  onTouchEnd(e: TouchEvent): void {
    if (this.touchStartX === null) return;
    const endX = e.changedTouches?.[0]?.clientX ?? this.touchStartX;
    const delta = endX - this.touchStartX;
    this.touchStartX = null;
    if (Math.abs(delta) < 42) return;
    if (delta < 0) {
      this.nextSlide();
    } else {
      this.prevSlide();
    }
  }

  private syncLanguageFromInput(): void {
    if (this.lang === 'gu' || this.lang === 'hi' || this.lang === 'en') {
      this.activeVoiceLang = this.lang;
    } else {
      this.activeVoiceLang = 'en';
    }
  }

  private pausePlayback(): void {
    this.playing = false;
    this.playbackGen += 1;
    this.clearPreviewTimer();
    this.alarmService.stopSpeech();
    this.scheduleSilentAutoAdvance();
  }

  private scheduleSilentAutoAdvance(): void {
    this.clearPreviewTimer();
    if (this.playing || (this.collapsible && this.collapsed)) return;
    this.previewTimer = setTimeout(() => {
      if (this.playing || (this.collapsible && this.collapsed)) return;
      if (this.act === 'problem') {
        this.act = 'solved';
      } else {
        this.activeIndex = (this.activeIndex + 1) % this.ui.stories.length;
        this.act = 'problem';
      }
      this.scheduleSilentAutoAdvance();
    }, 5200);
  }

  private clearPreviewTimer(): void {
    if (this.previewTimer) {
      clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
  }

  private async playNarratedSequence(): Promise<void> {
    this.clearPreviewTimer();
    const gen = ++this.playbackGen;

    while (this.playing && gen === this.playbackGen) {
      const uiNow = getCartoonUi(this.activeVoiceLang);
      const storyNow = uiNow.stories[this.activeIndex] || uiNow.stories[0];
      const enStory = getCartoonUi('en').stories[this.activeIndex] || getCartoonUi('en').stories[0];
      const actContent = this.act === 'problem' ? storyNow.withoutApp : storyNow.withApp;
      const enFallback = this.act === 'problem' ? enStory.withoutApp.spoken : enStory.withApp.spoken;

      if (!this.muted) {
        const res = await this.alarmService.speakGuideStep(actContent.spoken, this.activeVoiceLang, enFallback);
        if (!this.playing || gen !== this.playbackGen || res === 'cancelled') {
          break;
        }
      } else {
        await this.sleep(4800);
        if (!this.playing || gen !== this.playbackGen) break;
      }

      if (!this.playing || gen !== this.playbackGen) break;
      await this.sleep(450);
      if (!this.playing || gen !== this.playbackGen) break;

      if (this.act === 'problem') {
        this.act = 'solved';
      } else {
        this.activeIndex = (this.activeIndex + 1) % uiNow.stories.length;
        this.act = 'problem';
      }
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
