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
import { FormsModule } from '@angular/forms';
import { IonIcon } from '@ionic/angular/standalone';
import { LanguageCode, tr } from '../i18n/translations';
import {
  AssistantChatResponse,
  AssistantMedicationDraftDto,
  ManualMedicationInput,
  PersonDto,
  PillPalApiService,
} from '../services/pillpal-api.service';
import { OfflineAlarmService } from '../services/offline-alarm.service';
import { PillPalSelectComponent, SelectOption } from './pillpal-select.component';

interface ChatMessageItem {
  role: 'user' | 'assistant' | 'safety' | 'confirmed';
  text: string;
}

interface EditableAssistantDraft {
  drug_name_as_written: string;
  strength: string;
  form: string;
  morning: boolean;
  noon: boolean;
  night: boolean;
  food_timing: 'before_food' | 'after_food' | 'with_food' | 'unspecified';
  duration_days: number | null;
  quantity: number | null;
  dose_units_per_intake: number;
  matched_existing_med_id?: string | null;
  matched_existing_med_name?: string | null;
  action_mode: 'add' | 'refill';
  manualQtyEdited: boolean;
}

interface ExamplePrompt {
  label: string;
  text: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

@Component({
  selector: 'app-med-chat-assistant-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, IonIcon, PillPalSelectComponent],
  template: `
    <div *ngIf="open" class="pp-guide-backdrop" (click)="close()">
      <div class="pp-guide-dialog pp-chat-dialog" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <div class="pp-guide-head">
          <div class="pp-guide-head-left">
            <span class="pp-guide-badge"><ion-icon name="chatbubbles-outline"></ion-icon></span>
            <div>
              <h3>{{ t('chatModalTitle') }}</h3>
              <p>{{ t('chatModalSub') }}</p>
            </div>
          </div>
          <button type="button" class="pp-close-btn" (click)="close()" aria-label="Close">
            <ion-icon name="close-outline"></ion-icon>
          </button>
        </div>

        <div class="pp-chat-body">
          <!-- Context notice when repairing a blurry / low-confidence scan -->
          <div *ngIf="initialOcrContext" class="pp-alert pp-alert-warn pp-chat-ocr-ctx">
            <ion-icon name="document-text-outline"></ion-icon>
            <div>
              <strong>{{ t('chatFixScanTitle') }}</strong>
              <div class="pp-muted-sm">{{ t('chatFixScanHint') }}</div>
            </div>
          </div>

          <!-- Built-in Spoken / Typed Examples so users always know what to say -->
          <section class="pp-chat-examples-card">
            <div class="pp-chat-ex-head">
              <strong><ion-icon name="sparkles-outline"></ion-icon> {{ t('chatExamplesTitle') }}</strong>
              <span class="pp-muted-sm">{{ t('chatSpeakFormula') }}</span>
            </div>
            <div class="pp-chat-ex-list">
              <div *ngFor="let ex of examplePrompts" class="pp-chat-ex-item">
                <button type="button" class="pp-chat-ex-text" (click)="useExample(ex.text)">
                  <span class="pp-chat-ex-tag">{{ ex.label }}</span>
                  <span>“{{ ex.text }}”</span>
                </button>
                <button
                  type="button"
                  class="pp-icon-mini-speak"
                  (click)="hearText(ex.text)"
                  [title]="t('chatHearExample')"
                  [attr.aria-label]="t('chatHearExample')"
                >
                  <ion-icon name="volume-high-outline"></ion-icon>
                </button>
              </div>
            </div>
          </section>

          <!-- Conversation History -->
          <div *ngIf="messages.length > 0" class="pp-chat-thread">
            <div
              *ngFor="let m of messages"
              class="pp-chat-bubble"
              [ngClass]="'role-' + m.role"
            >
              <ion-icon
                *ngIf="m.role === 'safety'"
                name="shield-checkmark-outline"
              ></ion-icon>
              <ion-icon
                *ngIf="m.role === 'confirmed'"
                name="checkmark-circle-outline"
              ></ion-icon>
              <span>{{ m.text }}</span>
            </div>
          </div>

          <!-- MANDATORY STEP 1 FOR VOICE: Verify what the mic recognized BEFORE parsing or touching stock -->
          <section *ngIf="pendingVoiceTranscript !== null" class="pp-voice-check-card">
            <div class="pp-voice-check-head">
              <span class="pp-pill-status st-due">
                <ion-icon name="mic-outline"></ion-icon> {{ t('voiceConfirmStep') }}
              </span>
              <button
                type="button"
                class="pp-pill-btn"
                (click)="hearText(pendingVoiceTranscript)"
              >
                <ion-icon name="volume-high-outline"></ion-icon>
                <span>{{ t('voiceHearBack') }}</span>
              </button>
            </div>
            <label class="pp-field" style="margin-bottom:8px;">
              <span class="pp-label">{{ t('voiceHeardLabel') }}</span>
              <textarea
                class="pp-input"
                rows="2"
                [(ngModel)]="pendingVoiceTranscript"
                name="pendingVoiceTranscript"
              ></textarea>
            </label>
            <div class="pp-voice-check-actions">
              <button type="button" class="pp-secondary-btn" (click)="retryVoice()">
                <ion-icon name="mic-outline"></ion-icon>
                <span>{{ t('voiceSpeakAgain') }}</span>
              </button>
              <button
                type="button"
                class="pp-primary-btn"
                [disabled]="parsing || !pendingVoiceTranscript.trim()"
                (click)="confirmVoiceTranscript()"
              >
                <ion-icon name="checkmark-circle-outline"></ion-icon>
                <span>{{ parsing ? t('chatParsing') : t('voiceYesParseBtn') }}</span>
              </button>
            </div>
          </section>

          <!-- STEP 2: Preview & Confirm Draft BEFORE Stock & Reminders Are Filled -->
          <section *ngIf="drafts.length > 0" class="pp-chat-draft-zone">
            <div class="pp-draft-banner">
              <ion-icon name="alert-circle-outline"></ion-icon>
              <span>{{ t('chatStockPendingWarning') }}</span>
            </div>

            <div *ngFor="let d of drafts; let i = index" class="pp-med-form pp-chat-draft-card">
              <div class="pp-med-form-head">
                <strong>{{ t('medicineLabel') }} {{ i + 1 }}</strong>
                <div class="pp-badge-row">
                  <button
                    *ngIf="d.matched_existing_med_id"
                    type="button"
                    class="pp-pill-btn"
                    [class.on]="d.action_mode === 'refill'"
                    (click)="toggleActionMode(d)"
                  >
                    <ion-icon name="refresh-outline"></ion-icon>
                    <span>{{ d.action_mode === 'refill' ? t('chatModeRefill') : t('chatModeNew') }}</span>
                  </button>
                  <button
                    *ngIf="drafts.length > 1"
                    type="button"
                    class="pp-link-btn danger"
                    (click)="removeDraft(i)"
                  >
                    <ion-icon name="trash-outline"></ion-icon>
                  </button>
                </div>
              </div>

              <div *ngIf="d.action_mode === 'refill' && d.matched_existing_med_name" class="pp-alert pp-alert-ok" style="margin-bottom:8px;">
                <ion-icon name="medkit-outline"></ion-icon>
                <span>{{ t('chatRefillTarget', { name: d.matched_existing_med_name }) }}</span>
              </div>

              <label class="pp-field">
                <span class="pp-label">{{ t('medNameLabel') }} *</span>
                <input class="pp-input" [(ngModel)]="d.drug_name_as_written" [name]="'cdName' + i" />
              </label>

              <div *ngIf="d.action_mode === 'add'" class="pp-field-row">
                <label class="pp-field">
                  <span class="pp-label">{{ t('strengthLabel') }}</span>
                  <input class="pp-input" [(ngModel)]="d.strength" [name]="'cdStrength' + i" placeholder="500 mg" />
                </label>
                <div class="pp-field">
                  <span class="pp-label">{{ t('typeLabel') }}</span>
                  <app-select
                    variant="field"
                    [ariaLabel]="t('typeLabel')"
                    [options]="formOptions"
                    [(ngModel)]="d.form"
                    [name]="'cdForm' + i"
                  ></app-select>
                </div>
              </div>

              <div *ngIf="d.action_mode === 'add'" class="pp-field">
                <span class="pp-label">{{ t('whenToTake') }} *</span>
                <div class="pp-chip-row">
                  <button type="button" class="pp-chip" [class.on]="d.morning" (click)="toggleSlot(d, 'morning')">
                    <ion-icon name="partly-sunny-outline" class="pp-chip-ico"></ion-icon>{{ t('morning') }}
                  </button>
                  <button type="button" class="pp-chip" [class.on]="d.noon" (click)="toggleSlot(d, 'noon')">
                    <ion-icon name="sunny-outline" class="pp-chip-ico"></ion-icon>{{ t('noon') }}
                  </button>
                  <button type="button" class="pp-chip" [class.on]="d.night" (click)="toggleSlot(d, 'night')">
                    <ion-icon name="moon-outline" class="pp-chip-ico"></ion-icon>{{ t('night') }}
                  </button>
                </div>
              </div>

              <div *ngIf="d.action_mode === 'add'" class="pp-field">
                <span class="pp-label">{{ t('foodLabel') }}</span>
                <div class="pp-seg">
                  <button type="button" [class.on]="d.food_timing === 'before_food'" (click)="d.food_timing = 'before_food'">
                    {{ t('beforeFoodOpt') }}
                  </button>
                  <button type="button" [class.on]="d.food_timing === 'after_food'" (click)="d.food_timing = 'after_food'">
                    {{ t('afterFoodOpt') }}
                  </button>
                  <button type="button" [class.on]="d.food_timing === 'with_food'" (click)="d.food_timing = 'with_food'">
                    {{ t('withFoodOpt') }}
                  </button>
                  <button type="button" [class.on]="d.food_timing === 'unspecified'" (click)="d.food_timing = 'unspecified'">
                    {{ t('anyTimeOpt') }}
                  </button>
                </div>
              </div>

              <div class="pp-field-row" [class.pp-field-row-3]="d.action_mode === 'add'">
                <label *ngIf="d.action_mode === 'add'" class="pp-field">
                  <span class="pp-label">{{ t('daysLabel') }}</span>
                  <input
                    class="pp-input"
                    type="number"
                    min="1"
                    max="365"
                    [(ngModel)]="d.duration_days"
                    [name]="'cdDays' + i"
                    (ngModelChange)="recomputeSuggestedQty(d)"
                    [placeholder]="t('ongoing')"
                  />
                </label>
                <label class="pp-field">
                  <span class="pp-label">{{ t('chatStockQtyLabel') }} *</span>
                  <input
                    class="pp-input"
                    type="number"
                    min="1"
                    max="2000"
                    [(ngModel)]="d.quantity"
                    [name]="'cdQty' + i"
                    (ngModelChange)="d.manualQtyEdited = true"
                    placeholder="15"
                  />
                </label>
                <label *ngIf="d.action_mode === 'add'" class="pp-field">
                  <span class="pp-label">{{ t('dosePerTime') }}</span>
                  <input
                    class="pp-input"
                    type="number"
                    min="0.25"
                    step="0.25"
                    [(ngModel)]="d.dose_units_per_intake"
                    [name]="'cdDose' + i"
                    (ngModelChange)="recomputeSuggestedQty(d)"
                  />
                </label>
              </div>

              <!-- One-tap quick chips for Days & Stock Quantity -->
              <div class="pp-chip-row compact" style="margin-top:6px;">
                <ng-container *ngIf="d.action_mode === 'add'">
                  <button type="button" class="pp-chip sm" (click)="applyQuickDays(d, 7)">7 {{ t('daysShort') }}</button>
                  <button type="button" class="pp-chip sm" (click)="applyQuickDays(d, 15)">15 {{ t('daysShort') }}</button>
                  <button type="button" class="pp-chip sm" (click)="applyQuickDays(d, 30)">30 {{ t('daysShort') }}</button>
                </ng-container>
                <button type="button" class="pp-chip sm" (click)="applyQuickQty(d, 10)">+10 {{ t('stockShort') }}</button>
                <button type="button" class="pp-chip sm" (click)="applyQuickQty(d, 15)">+15 {{ t('stockShort') }}</button>
                <button type="button" class="pp-chip sm" (click)="applyQuickQty(d, 30)">+30 {{ t('stockShort') }}</button>
              </div>
            </div>

            <div *ngIf="commitError" class="pp-alert pp-alert-error">{{ commitError }}</div>
            <div *ngIf="!canCommitStock" class="pp-alert pp-alert-warn">{{ t('chatViewerCannotSave') }}</div>

            <div class="pp-voice-check-actions">
              <button type="button" class="pp-secondary-btn" (click)="discardDrafts()">
                <ion-icon name="close-outline"></ion-icon>
                <span>{{ t('cancelBtn') }}</span>
              </button>
              <button
                type="button"
                class="pp-primary-btn"
                [disabled]="saving || !canCommitStock"
                (click)="confirmAndFillStock()"
              >
                <ion-icon name="checkmark-circle-outline"></ion-icon>
                <span>{{ saving ? t('saving') : confirmButtonLabel }}</span>
              </button>
            </div>
          </section>
        </div>

        <!-- Listening Status Strip -->
        <div *ngIf="listening" class="pp-chat-listening-bar">
          <span class="pp-mic-pulse"></span>
          <div style="flex:1;">
            <strong>{{ t('voiceListening') }}</strong>
            <div class="pp-muted-sm">{{ t('chatSpeakFormula') }}</div>
          </div>
          <button type="button" class="pp-pill-btn danger" (click)="stopMic()">
            <ion-icon name="stop-outline"></ion-icon>
            <span>{{ t('stopBtn') }}</span>
          </button>
        </div>

        <div *ngIf="voiceNotice" class="pp-alert pp-alert-warn" style="margin:0 0 8px;">{{ voiceNotice }}</div>

        <!-- Bottom Composer: Mic + Text + Send -->
        <form (ngSubmit)="submitTypedMessage()" class="pp-chat-composer">
          <button
            type="button"
            class="pp-chat-mic-btn"
            [class.active]="listening"
            (click)="listening ? stopMic() : startMic()"
            [title]="t('voiceSpeakBtn')"
            [attr.aria-label]="t('voiceSpeakBtn')"
          >
            <ion-icon [name]="listening ? 'mic-off-outline' : 'mic-outline'"></ion-icon>
          </button>
          <input
            class="pp-input"
            [(ngModel)]="chatInput"
            name="chatInput"
            [placeholder]="t('chatInputPh')"
            autocomplete="off"
          />
          <button
            type="submit"
            class="pp-primary-btn pp-btn-auto"
            [disabled]="parsing || !chatInput.trim()"
          >
            <ion-icon name="send-outline"></ion-icon>
            <span>{{ parsing ? '...' : t('sendBtn') }}</span>
          </button>
        </form>
      </div>
    </div>
  `,
})
export class MedChatAssistantModalComponent implements OnChanges, OnDestroy {
  @Input() open = false;
  @Input() token: string | null = null;
  @Input() person: PersonDto | null = null;
  @Input() lang: LanguageCode = 'en';
  @Input() initialOcrContext: string | null = null;
  @Output() closed = new EventEmitter<void>();
  @Output() saved = new EventEmitter<string>();

  readonly forms = ['tablet', 'capsule', 'syrup', 'drops', 'injection', 'inhaler', 'other'];

  chatInput = '';
  pendingVoiceTranscript: string | null = null;
  messages: ChatMessageItem[] = [];
  drafts: EditableAssistantDraft[] = [];
  canCommitStock = true;
  listening = false;
  parsing = false;
  saving = false;
  voiceNotice: string | null = null;
  commitError: string | null = null;

  private recognition: SpeechRecognitionInstance | null = null;
  private _cachedLang: LanguageCode | null = null;
  private _cachedFormOptions: SelectOption[] = [];

  constructor(
    private readonly api: PillPalApiService,
    private readonly alarms: OfflineAlarmService,
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['open'] && this.open) {
      this.commitError = null;
      this.voiceNotice = null;
    }
    if (changes['open'] && !this.open) {
      this.stopMic();
    }
  }

  ngOnDestroy(): void {
    this.stopMic();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.open) this.close();
  }

  get formOptions(): SelectOption[] {
    if (this._cachedLang !== this.lang) {
      this._cachedLang = this.lang;
      this._cachedFormOptions = this.forms.map((f) => ({
        value: f,
        label: this.t('form_' + f),
        icon: 'medkit-outline',
      }));
    }
    return this._cachedFormOptions;
  }

  get examplePrompts(): ExamplePrompt[] {
    if (this.lang === 'gu') {
      return [
        { label: 'ગુજરાતી બોલી', text: 'સવારે જમ્યા પહેલા પૅન-ડી ૪૦ ૧૫ દિવસ માટે ઉમેરો' },
        { label: 'સવાર-રાત', text: 'Dolo 650 savare ane raatre jamya pachi 5 divas mate' },
        { label: 'રિફિલ / સ્ટોક', text: 'Refill Pantocid 15 tablets' },
        { label: 'આજનું શેડ્યૂલ', text: 'આજે રાત્રે કઈ દવા લેવાની છે?' },
      ];
    }
    if (this.lang === 'hi') {
      return [
        { label: 'हिन्दी में बोलें', text: 'सुबह खाने से पहले पैन-डी 40 15 दिन के लिए जोड़ें' },
        { label: 'सुबह-रात', text: 'Dolo 650 सुबह और रात खाने के बाद 5 दिन के लिए' },
        { label: 'स्टॉक रिफिल', text: 'Refill Dolo 650 15 tablets' },
        { label: 'आज की दवा', text: 'आज रात कौन सी दवा लेनी है?' },
      ];
    }
    return [
      { label: 'Add Tablet', text: 'Add Pantocid 40 mg morning before food for 15 days' },
      { label: 'Twice Daily', text: 'Add Metformin 500 mg morning and night after food for 30 days' },
      { label: 'Refill Stock', text: 'Refill Dolo 650 15 tablets' },
      { label: 'Check Schedule', text: 'What medicines do I take tonight?' },
    ];
  }

  get confirmButtonLabel(): string {
    const total = this.drafts.reduce((sum, d) => sum + Math.max(0, Number(d.quantity || 0)), 0);
    if (total > 0) {
      return `${this.t('chatConfirmFillBtn')} (+${total})`;
    }
    return this.t('chatConfirmFillBtn');
  }

  t(key: string, params?: Record<string, string | number>): string {
    let text = tr(this.lang, key);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replace(`{${k}}`, String(v));
      }
    }
    return text;
  }

  close(): void {
    this.stopMic();
    this.alarms.stopSpeech();
    this.closed.emit();
  }

  async hearText(text: string): Promise<void> {
    if (!text.trim()) return;
    await this.alarms.speakCustomText(text, this.lang);
  }

  useExample(text: string): void {
    this.chatInput = text;
    void this.parseUserText(text);
  }

  startMic(): void {
    this.voiceNotice = null;
    this.commitError = null;
    if (typeof window === 'undefined') return;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const RecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!RecCtor) {
      this.voiceNotice = this.t('voiceUnsupported');
      return;
    }

    try {
      this.stopMic();
      const rec = new RecCtor();
      rec.lang = this.lang === 'gu' ? 'gu-IN' : this.lang === 'hi' ? 'hi-IN' : 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.continuous = false;

      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim() || '';
        this.listening = false;
        if (transcript) {
          // Always pause at Voice Confirmation step before parsing or filling stock!
          this.pendingVoiceTranscript = transcript;
        } else {
          this.voiceNotice = this.t('voiceNoSpeech');
        }
      };

      rec.onerror = (ev) => {
        this.listening = false;
        this.voiceNotice =
          ev?.error === 'not-allowed' ? this.t('voicePermDenied') : this.t('voiceNoSpeech');
      };

      rec.onend = () => {
        this.listening = false;
      };

      this.recognition = rec;
      this.listening = true;
      rec.start();
    } catch {
      this.listening = false;
      this.voiceNotice = this.t('voiceUnsupported');
    }
  }

  stopMic(): void {
    this.listening = false;
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // ignore cleanup error
      }
      this.recognition = null;
    }
  }

  retryVoice(): void {
    this.pendingVoiceTranscript = null;
    this.startMic();
  }

  async confirmVoiceTranscript(): Promise<void> {
    const text = (this.pendingVoiceTranscript || '').trim();
    if (!text) return;
    this.pendingVoiceTranscript = null;
    await this.parseUserText(text);
  }

  async submitTypedMessage(): Promise<void> {
    const text = this.chatInput.trim();
    if (!text) return;
    this.chatInput = '';
    await this.parseUserText(text);
  }

  private async parseUserText(text: string): Promise<void> {
    if (!this.token || !this.person) return;
    this.parsing = true;
    this.commitError = null;
    this.voiceNotice = null;
    this.messages = [...this.messages, { role: 'user', text }];

    try {
      const res: AssistantChatResponse = await this.api.assistantChat(this.token, this.person.id, {
        message: text,
        language: this.lang,
        ocr_context: this.initialOcrContext,
      });

      if (res.blocked) {
        this.drafts = [];
        this.messages = [...this.messages, { role: 'safety', text: res.reply }];
        return;
      }

      this.canCommitStock = res.can_commit_stock;
      if (res.reply) {
        this.messages = [...this.messages, { role: 'assistant', text: res.reply }];
      }

      if (res.medications && res.medications.length > 0) {
        this.drafts = res.medications.map((m) => this.toEditableDraft(m));
      }
    } catch (err: unknown) {
      const msg = (err as { error?: { detail?: string } })?.error?.detail || 'Could not process message.';
      this.messages = [...this.messages, { role: 'safety', text: msg }];
    } finally {
      this.parsing = false;
    }
  }

  private toEditableDraft(m: AssistantMedicationDraftDto): EditableAssistantDraft {
    const morning = !!m.morning;
    const noon = !!m.noon;
    const night = !!m.night;
    const activeSlots = Math.max(1, (morning ? 1 : 0) + (noon ? 1 : 0) + (night ? 1 : 0));
    const days = m.duration_days ?? null;
    const qty = m.quantity ?? (days ? days * activeSlots * (m.dose_units_per_intake || 1) : 15);
    return {
      drug_name_as_written: m.drug_name_as_written || '',
      strength: m.strength || '',
      form: m.form || 'tablet',
      morning: morning || (!noon && !night),
      noon,
      night,
      food_timing: m.food_timing || 'after_food',
      duration_days: days,
      quantity: qty,
      dose_units_per_intake: m.dose_units_per_intake || 1,
      matched_existing_med_id: m.matched_existing_med_id || null,
      matched_existing_med_name: m.matched_existing_med_name || null,
      action_mode: m.action_mode || 'add',
      manualQtyEdited: m.quantity !== null && m.quantity !== undefined && days === null,
    };
  }

  toggleActionMode(d: EditableAssistantDraft): void {
    d.action_mode = d.action_mode === 'refill' ? 'add' : 'refill';
  }

  toggleSlot(d: EditableAssistantDraft, slot: 'morning' | 'noon' | 'night'): void {
    d[slot] = !d[slot];
    this.recomputeSuggestedQty(d);
  }

  recomputeSuggestedQty(d: EditableAssistantDraft): void {
    if (d.manualQtyEdited || !d.duration_days || d.duration_days <= 0) return;
    const slots = Math.max(1, (d.morning ? 1 : 0) + (d.noon ? 1 : 0) + (d.night ? 1 : 0));
    d.quantity = Math.ceil(d.duration_days * slots * (d.dose_units_per_intake || 1));
  }

  applyQuickDays(d: EditableAssistantDraft, days: number): void {
    d.duration_days = days;
    d.manualQtyEdited = false;
    this.recomputeSuggestedQty(d);
  }

  applyQuickQty(d: EditableAssistantDraft, qty: number): void {
    d.quantity = qty;
    d.manualQtyEdited = true;
  }

  removeDraft(idx: number): void {
    this.drafts = this.drafts.filter((_, i) => i !== idx);
  }

  discardDrafts(): void {
    this.drafts = [];
    this.commitError = null;
  }

  async confirmAndFillStock(): Promise<void> {
    if (!this.token || !this.person || this.drafts.length === 0) return;
    this.commitError = null;

    for (const d of this.drafts) {
      if (!d.drug_name_as_written.trim()) {
        this.commitError = this.t('errMedName');
        return;
      }
      if (d.action_mode === 'add' && !d.morning && !d.noon && !d.night) {
        this.commitError = `${d.drug_name_as_written}: ${this.t('errPickTime')}`;
        return;
      }
      if (!d.quantity || d.quantity <= 0) {
        this.commitError = `${d.drug_name_as_written}: ${this.t('chatErrStockQty')}`;
        return;
      }
    }

    this.saving = true;
    try {
      const refillDrafts = this.drafts.filter((d) => d.action_mode === 'refill' && d.matched_existing_med_id);
      const newDrafts = this.drafts.filter((d) => !(d.action_mode === 'refill' && d.matched_existing_med_id));

      for (const r of refillDrafts) {
        await this.api.addRefill(
          this.token,
          r.matched_existing_med_id!,
          Number(r.quantity || 0),
          'Refilled via PillPal Voice/Chat Assistant',
        );
      }

      if (newDrafts.length > 0) {
        const meds: ManualMedicationInput[] = newDrafts.map((d) => {
          const times: string[] = [];
          if (d.morning) times.push('08:00');
          if (d.noon) times.push('13:00');
          if (d.night) times.push('20:00');
          return {
            drug_name_as_written: d.drug_name_as_written.trim(),
            strength: d.strength.trim(),
            form: d.form || 'tablet',
            frequency: `${d.morning ? 1 : 0}-${d.noon ? 1 : 0}-${d.night ? 1 : 0}`,
            schedule_times: times,
            food_timing: d.food_timing || 'after_food',
            duration_days: d.duration_days && d.duration_days > 0 ? Math.round(d.duration_days) : null,
            quantity: d.quantity && d.quantity > 0 ? Number(d.quantity) : null,
            dose_units_per_intake: d.dose_units_per_intake > 0 ? d.dose_units_per_intake : 1,
          };
        });

        await this.api.createManualPrescription(this.token, this.person.id, {
          medications: meds,
          activate_immediately: true,
          extraction_provider: 'voice_chat_confirmed',
        });
      }

      const confirmedMsg = this.t('chatStockFilledOk');
      this.drafts = [];
      this.messages = [...this.messages, { role: 'confirmed', text: confirmedMsg }];
      this.saved.emit(confirmedMsg);
    } catch (err: unknown) {
      this.commitError = (err as { error?: { detail?: string } })?.error?.detail || 'Could not save medicine stock.';
    } finally {
      this.saving = false;
    }
  }
}
