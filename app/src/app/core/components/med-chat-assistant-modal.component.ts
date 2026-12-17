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
  AssistantPhotoResponse,
  LabVitalDraftDto,
  LogActionDraftDto,
  ManualMedicationInput,
  PersonDto,
  PillPalApiService,
} from '../services/pillpal-api.service';
import { OfflineAlarmService } from '../services/offline-alarm.service';
import { PillPalSelectComponent, SelectOption } from './pillpal-select.component';

interface ChatMessageItem {
  role: 'user' | 'assistant' | 'translation' | 'safety' | 'confirmed';
  text: string;
  imageUrl?: string | null;
  unclearNotes?: string[];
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
              <img *ngIf="m.imageUrl" [src]="m.imageUrl" class="pp-chat-thumb" alt="Prescription photo" />
              <div class="pp-chat-bubble-body">
                <div class="pp-chat-bubble-top">
                  <ion-icon *ngIf="m.role === 'safety'" name="shield-checkmark-outline"></ion-icon>
                  <ion-icon *ngIf="m.role === 'confirmed'" name="checkmark-circle-outline"></ion-icon>
                  <ion-icon *ngIf="m.role === 'translation'" name="document-text-outline"></ion-icon>
                  <span style="white-space:pre-line;flex:1;">{{ m.text }}</span>
                  <button
                    *ngIf="m.role === 'translation'"
                    type="button"
                    class="pp-icon-mini-speak"
                    (click)="hearText(m.text)"
                    [title]="t('chatHearTranslation')"
                    [attr.aria-label]="t('chatHearTranslation')"
                  >
                    <ion-icon name="volume-high-outline"></ion-icon>
                  </button>
                </div>
                <div *ngIf="m.unclearNotes && m.unclearNotes.length > 0" class="pp-chat-unclear">
                  {{ t('chatUnclearNote') }} {{ m.unclearNotes.join(' · ') }}
                </div>
              </div>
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
            <div class="pp-confirm-icon-bar">
              <button
                type="button"
                class="pp-circle-action-btn warn"
                (click)="retryVoice()"
                [title]="t('voiceSpeakAgain')"
                [attr.aria-label]="t('voiceSpeakAgain')"
              >
                <ion-icon name="mic-outline"></ion-icon>
              </button>
              <button
                type="button"
                class="pp-confirm-circle md"
                [class.bursting]="voiceBursting"
                [disabled]="parsing || !pendingVoiceTranscript.trim()"
                (click)="confirmVoiceTranscript()"
                [title]="t('voiceYesParseBtn')"
                [attr.aria-label]="t('voiceYesParseBtn')"
              >
                <ion-icon name="checkmark-outline"></ion-icon>
              </button>
            </div>
          </section>

          <!-- TALK-TO-LOG CONFIRMATION CARD (Dose Taken + BP / Sugar / Weight) -->
          <section *ngIf="pendingLogDraft as ld" class="pp-talklog-card">
            <div class="pp-card-head" style="margin-bottom:8px;">
              <strong><ion-icon name="checkmark-circle-outline"></ion-icon> {{ t('talkLogTitle') }}</strong>
              <button type="button" class="pp-close-btn" (click)="pendingLogDraft = null" aria-label="Close">
                <ion-icon name="close-outline"></ion-icon>
              </button>
            </div>
            <label class="pp-toggle-row" style="margin-bottom:8px;">
              <span>{{ t('talkLogMarkTaken') }}</span>
              <input type="checkbox" class="pp-switch" [(ngModel)]="ld.mark_dose_taken" name="ldTaken" />
            </label>
            <div *ngIf="ld.mark_dose_taken" class="pp-chip-row compact" style="margin-bottom:10px;">
              <button type="button" class="pp-chip sm" [class.on]="ld.dose_slot === 'morning'" (click)="ld.dose_slot = 'morning'">{{ t('morning') }}</button>
              <button type="button" class="pp-chip sm" [class.on]="ld.dose_slot === 'noon'" (click)="ld.dose_slot = 'noon'">{{ t('noon') }}</button>
              <button type="button" class="pp-chip sm" [class.on]="ld.dose_slot === 'night'" (click)="ld.dose_slot = 'night'">{{ t('night') }}</button>
              <button type="button" class="pp-chip sm" [class.on]="ld.dose_slot === 'all' || !ld.dose_slot" (click)="ld.dose_slot = 'all'">{{ t('allDueLbl') }}</button>
            </div>
            <div class="pp-field-row pp-field-row-3">
              <label class="pp-field">
                <span class="pp-label">{{ t('bpSysLbl') }}</span>
                <input class="pp-input" type="number" [(ngModel)]="ld.systolic" name="ldSys" placeholder="120" />
              </label>
              <label class="pp-field">
                <span class="pp-label">{{ t('bpDiaLbl') }}</span>
                <input class="pp-input" type="number" [(ngModel)]="ld.diastolic" name="ldDia" placeholder="80" />
              </label>
              <label class="pp-field">
                <span class="pp-label">{{ t('sugarShortLbl') }}</span>
                <input class="pp-input" type="number" [(ngModel)]="ld.blood_sugar_mg_dl" name="ldSug" placeholder="110" />
              </label>
            </div>
            <button type="button" class="pp-primary-btn" style="margin-top:8px;" [disabled]="savingLog || !canCommitStock" (click)="commitTalkLog()">
              {{ savingLog ? t('saving') : t('saveTalkLogBtn') }}
            </button>
          </section>

          <!-- LAB REPORT / VITALS DETECTED CARD -->
          <section *ngIf="pendingLabVitals as lv" class="pp-talklog-card lab">
            <div class="pp-card-head" style="margin-bottom:6px;">
              <strong><ion-icon name="flask-outline"></ion-icon> {{ t('labVitalsFoundTitle') }}</strong>
              <button type="button" class="pp-close-btn" (click)="pendingLabVitals = null" aria-label="Close">
                <ion-icon name="close-outline"></ion-icon>
              </button>
            </div>
            <div class="pp-vitals-latest">
              <span *ngIf="lv.systolic && lv.diastolic" class="pp-vital-chip">BP {{ lv.systolic }}/{{ lv.diastolic }}</span>
              <span *ngIf="lv.blood_sugar_mg_dl" class="pp-vital-chip sugar">{{ t('sugarShortLbl') }} {{ lv.blood_sugar_mg_dl }} mg/dL</span>
              <span *ngIf="lv.weight_kg" class="pp-vital-chip">{{ lv.weight_kg }} kg</span>
              <span *ngFor="let ln of lv.lab_notes || []" class="pp-vital-chip">{{ ln }}</span>
            </div>
            <button
              *ngIf="lv.systolic || lv.blood_sugar_mg_dl || lv.weight_kg"
              type="button"
              class="pp-primary-btn"
              [disabled]="savingLog || !canCommitStock"
              (click)="saveExtractedLabVitals()"
            >
              {{ savingLog ? t('saving') : t('saveLabVitalsBtn') }}
            </button>
          </section>

          <!-- STEP 2: Plain-Words Confirmation Card (new-s4-voice) + Inline Edit Toggle -->
          <section *ngIf="drafts.length > 0" class="pp-chat-draft-zone">
            <div *ngFor="let d of drafts; let i = index" class="pp-med-form pp-chat-draft-card">
              <!-- PLAIN SUMMARY VIEW (default so non-technical/elder users see 4 crystal-clear rows) -->
              <ng-container *ngIf="editingDraftIndex !== i">
                <div class="pp-voice-plain-head">
                  <div class="pp-inline" style="gap:7px;">
                    <ion-icon name="sparkles-outline"></ion-icon>
                    <strong>{{ t('voiceConfirmTitle') }}</strong>
                  </div>
                  <button
                    type="button"
                    class="pp-icon-mini-speak"
                    (click)="readDraftAloud(d)"
                    [title]="t('listenBtn')"
                    [attr.aria-label]="t('listenBtn')"
                  >
                    <ion-icon name="volume-high-outline"></ion-icon>
                  </button>
                </div>

                <div class="pp-voice-plain-rows">
                  <div class="pp-voice-plain-row">
                    <span class="pp-vp-lbl"><ion-icon name="medkit-outline"></ion-icon> {{ t('voiceMedRowLbl') }}</span>
                    <strong>{{ d.drug_name_as_written }} {{ d.strength }}</strong>
                  </div>
                  <div class="pp-voice-plain-row" *ngIf="d.action_mode === 'add'">
                    <span class="pp-vp-lbl"><ion-icon name="sunny-outline"></ion-icon> {{ t('voiceWhenRowLbl') }}</span>
                    <strong>{{ plainWhenSummary(d) }}</strong>
                  </div>
                  <div class="pp-voice-plain-row" *ngIf="d.action_mode === 'add'">
                    <span class="pp-vp-lbl"><ion-icon name="restaurant-outline"></ion-icon> {{ t('voiceFoodRowLbl') }}</span>
                    <strong>{{ plainFoodSummary(d) }}</strong>
                  </div>
                  <div class="pp-voice-plain-row">
                    <span class="pp-vp-lbl"><ion-icon name="calendar-outline"></ion-icon> {{ t('voiceForRowLbl') }}</span>
                    <strong>{{ plainForSummary(d) }}</strong>
                  </div>
                </div>

                <div class="pp-voice-plain-actions">
                  <button
                    type="button"
                    class="pp-voice-yes-save"
                    [disabled]="saving || !canCommitStock"
                    (click)="confirmAndFillStock()"
                  >
                    <ion-icon name="checkmark-circle-outline"></ion-icon>
                    <span>{{ saving ? t('saving') : t('voiceYesSaveBtn') }}</span>
                  </button>
                  <button
                    type="button"
                    class="pp-voice-change-btn"
                    (click)="editingDraftIndex = i"
                  >
                    <ion-icon name="create-outline"></ion-icon>
                    <span>{{ t('voiceChangeBtn') }}</span>
                  </button>
                </div>
              </ng-container>

              <!-- DETAILED EDITOR VIEW (opened via "Change") -->
              <ng-container *ngIf="editingDraftIndex === i">
                <div class="pp-med-form-head">
                  <strong>{{ t('medicineLabel') }} {{ i + 1 }}</strong>
                  <div class="pp-badge-row">
                    <button type="button" class="pp-link-btn" (click)="editingDraftIndex = null">
                      <ion-icon name="checkmark-outline"></ion-icon>
                      <span>{{ t('voiceConfirmStep') }}</span>
                    </button>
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
              </ng-container>
            </div>

            <div *ngIf="commitError" class="pp-alert pp-alert-error">{{ commitError }}</div>
            <div *ngIf="!canCommitStock" class="pp-alert pp-alert-warn">{{ t('chatViewerCannotSave') }}</div>

            <div *ngIf="editingDraftIndex !== null || drafts.length > 1" class="pp-confirm-icon-bar">
              <button
                type="button"
                class="pp-circle-action-btn danger"
                (click)="discardDrafts()"
                [title]="t('cancelBtn')"
                [attr.aria-label]="t('cancelBtn')"
              >
                <ion-icon name="close-outline"></ion-icon>
              </button>
              <button
                type="button"
                class="pp-confirm-circle lg"
                [class.bursting]="stockBursting"
                [disabled]="saving || !canCommitStock"
                (click)="confirmAndFillStock()"
                [title]="confirmButtonLabel"
                [attr.aria-label]="confirmButtonLabel"
              >
                <ion-icon name="checkmark-outline"></ion-icon>
                <span *ngIf="totalDraftStock > 0" class="pp-confirm-qty-badge">+{{ totalDraftStock }}</span>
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

        <!-- Attached Doctor Prescription Photo Preview Strip -->
        <div *ngIf="attachedFile" class="pp-chat-attach-preview">
          <img *ngIf="attachedPreviewUrl" [src]="attachedPreviewUrl" alt="Selected prescription" />
          <ion-icon *ngIf="!attachedPreviewUrl" name="document-text-outline"></ion-icon>
          <div class="pp-chat-attach-info">
            <strong>{{ attachedFile.name }}</strong>
            <span class="pp-muted-sm">{{ t('chatPhotoReadyHint') }}</span>
          </div>
          <button type="button" class="pp-close-btn" (click)="clearAttachedFile()" aria-label="Remove attachment">
            <ion-icon name="close-outline"></ion-icon>
          </button>
        </div>

        <!-- Bottom Composer: Camera + Mic + Text + Send -->
        <form (ngSubmit)="submitTypedMessage()" class="pp-chat-composer">
          <label class="pp-chat-attach-btn" [title]="t('chatAttachPhotoBtn')" [attr.aria-label]="t('chatAttachPhotoBtn')">
            <input type="file" accept="image/*,.pdf" (change)="onPhotoPicked($event)" />
            <ion-icon name="camera-outline"></ion-icon>
          </label>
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
            [placeholder]="attachedFile ? t('chatPhotoNotePh') : t('chatInputPh')"
            autocomplete="off"
          />
          <button
            type="submit"
            class="pp-primary-btn pp-btn-auto"
            [disabled]="parsing || (!chatInput.trim() && !attachedFile)"
          >
            <ion-icon name="send-outline"></ion-icon>
            <span>{{ parsing ? '...' : (attachedFile ? t('chatTranslatePhotoBtn') : t('sendBtn')) }}</span>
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
  attachedFile: File | null = null;
  attachedPreviewUrl: string | null = null;
  activePhotoDraftId: string | null = null;
  activePhotoDoctorName: string | null = null;
  messages: ChatMessageItem[] = [];
  drafts: EditableAssistantDraft[] = [];
  editingDraftIndex: number | null = null;
  pendingLogDraft: LogActionDraftDto | null = null;
  pendingLabVitals: LabVitalDraftDto | null = null;
  canCommitStock = true;
  listening = false;
  parsing = false;
  saving = false;
  savingLog = false;
  voiceBursting = false;
  stockBursting = false;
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
        { label: 'ઝડપી લૉગ', text: 'સવારની દવા લીધી અને બીપી ૧૩૦/૮૫' },
        { label: 'ગુજરાતી બોલી', text: 'સવારે જમ્યા પહેલા પૅન-ડી ૪૦ ૧૫ દિવસ માટે ઉમેરો' },
        { label: 'સવાર-રાત', text: 'Dolo 650 savare ane raatre jamya pachi 5 divas mate' },
        { label: 'રિફિલ / સ્ટોક', text: 'Refill Pantocid 15 tablets' },
      ];
    }
    if (this.lang === 'hi') {
      return [
        { label: 'बोलकर लॉग', text: 'सुबह की दवा ली और बीपी 130/85' },
        { label: 'हिन्दी में बोलें', text: 'सुबह खाने से पहले पैन-डी 40 15 दिन के लिए जोड़ें' },
        { label: 'सुबह-रात', text: 'Dolo 650 सुबह और रात खाने के बाद 5 दिन के लिए' },
        { label: 'स्टॉक रिफिल', text: 'Refill Dolo 650 15 tablets' },
      ];
    }
    return [
      { label: 'Talk to Log', text: 'I took morning medicine and BP 130/85' },
      { label: 'Add Tablet', text: 'Add Pantocid 40 mg morning before food for 15 days' },
      { label: 'Refill Stock', text: 'Refill Dolo 650 15 tablets' },
      { label: 'Check Schedule', text: 'What medicines do I take tonight?' },
    ];
  }

  get totalDraftStock(): number {
    return this.drafts.reduce((sum, d) => sum + Math.max(0, Number(d.quantity || 0)), 0);
  }

  get confirmButtonLabel(): string {
    const total = this.totalDraftStock;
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
    if (this.token && this.activePhotoDraftId) {
      const idToDiscard = this.activePhotoDraftId;
      this.activePhotoDraftId = null;
      void this.api.discardAssistantDraft(this.token, idToDiscard).catch(() => undefined);
    }
    this.closed.emit();
  }

  onPhotoPicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] || null;
    input.value = '';
    if (!file) return;
    this.clearAttachedFile();
    this.attachedFile = file;
    if (file.type.startsWith('image/')) {
      this.attachedPreviewUrl = URL.createObjectURL(file);
    }
  }

  clearAttachedFile(): void {
    if (this.attachedPreviewUrl) {
      URL.revokeObjectURL(this.attachedPreviewUrl);
      this.attachedPreviewUrl = null;
    }
    this.attachedFile = null;
  }

  private async compressImageIfNeeded(file: File): Promise<File> {
    if (!file.type.startsWith('image/') || file.size <= 1_100_000) {
      return file;
    }
    return new Promise<File>((resolve) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const maxSide = 1600;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve(file);
              return;
            }
            const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
            resolve(new File([blob], name, { type: 'image/jpeg' }));
          },
          'image/jpeg',
          0.86,
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(file);
      };
      img.src = url;
    });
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
    this.voiceBursting = true;
    await new Promise((r) => setTimeout(r, 300));
    this.voiceBursting = false;
    this.pendingVoiceTranscript = null;
    if (this.attachedFile) {
      await this.uploadAndTranslatePhoto(text);
    } else {
      await this.parseUserText(text);
    }
  }

  async submitTypedMessage(): Promise<void> {
    const text = this.chatInput.trim();
    if (this.attachedFile) {
      this.chatInput = '';
      await this.uploadAndTranslatePhoto(text);
      return;
    }
    if (!text) return;
    this.chatInput = '';
    await this.parseUserText(text);
  }

  private async uploadAndTranslatePhoto(noteText: string): Promise<void> {
    if (!this.token || !this.person || !this.attachedFile) return;
    const rawFile = this.attachedFile;
    const thumbUrl = this.attachedPreviewUrl;
    this.attachedFile = null;
    this.attachedPreviewUrl = null;
    this.parsing = true;
    this.commitError = null;
    this.voiceNotice = null;

    // Discard any prior unconfirmed chat photo draft before replacing
    if (this.activePhotoDraftId) {
      const oldId = this.activePhotoDraftId;
      this.activePhotoDraftId = null;
      await this.api.discardAssistantDraft(this.token, oldId).catch(() => undefined);
    }

    const userLabel = noteText ? `${rawFile.name} · ${noteText}` : rawFile.name;
    this.messages = [...this.messages, { role: 'user', text: userLabel, imageUrl: thumbUrl }];

    try {
      const uploadFile = await this.compressImageIfNeeded(rawFile);
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('message', noteText);
      fd.append('language', this.lang);

      const res: AssistantPhotoResponse = await this.api.assistantPhoto(
        this.token,
        this.person.id,
        fd,
        this.lang,
        noteText,
      );

      if (res.blocked) {
        this.drafts = [];
        this.messages = [...this.messages, { role: 'safety', text: res.reply }];
        return;
      }

      this.canCommitStock = res.can_commit_stock;
      this.activePhotoDraftId = res.draft_prescription_id || null;
      this.activePhotoDoctorName = res.doctor_name || null;
      if (res.raw_ocr_text) {
        this.initialOcrContext = res.raw_ocr_text;
      }

      this.messages = [
        ...this.messages,
        {
          role: 'translation',
          text: res.translated_summary || res.reply,
          imageUrl: res.signed_image_url || thumbUrl || null,
          unclearNotes: res.unclear_notes,
        },
      ];

      if (res.medications && res.medications.length > 0) {
        this.drafts = res.medications.map((m) => this.toEditableDraft(m));
      }
      this.pendingLabVitals = res.vitals_draft ?? null;
    } catch (err: unknown) {
      const msg = (err as { error?: { detail?: string } })?.error?.detail || 'Could not read or translate prescription photo.';
      this.messages = [...this.messages, { role: 'safety', text: msg }];
    } finally {
      this.parsing = false;
    }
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

      if (res.log_draft && res.intent === 'log_action') {
        this.pendingLogDraft = { ...res.log_draft };
      }

      if (res.medications && res.medications.length > 0) {
        this.drafts = res.medications.map((m) => this.toEditableDraft(m));
        this.editingDraftIndex = null;
        this.readDraftAloud(this.drafts[0]);
      }
    } catch (err: unknown) {
      const msg = (err as { error?: { detail?: string } })?.error?.detail || 'Could not process message.';
      this.messages = [...this.messages, { role: 'safety', text: msg }];
    } finally {
      this.parsing = false;
    }
  }

  async commitTalkLog(): Promise<void> {
    if (!this.token || !this.person || !this.pendingLogDraft) return;
    this.savingLog = true;
    try {
      const res = await this.api.commitAssistantLog(this.token, this.person.id, this.pendingLogDraft);
      this.pendingLogDraft = null;
      this.messages = [...this.messages, { role: 'confirmed', text: res.message }];
      this.saved.emit(res.message);
    } catch (err: unknown) {
      this.commitError = (err as { error?: { detail?: string } })?.error?.detail || 'Could not save voice log.';
    } finally {
      this.savingLog = false;
    }
  }

  plainWhenSummary(d: EditableAssistantDraft): string {
    const slots: string[] = [];
    if (d.morning) slots.push(this.t('morning'));
    if (d.noon) slots.push(this.t('noon'));
    if (d.night) slots.push(this.t('night'));
    return slots.length > 0 ? slots.join(' · ') : this.t('errPickTime');
  }

  plainFoodSummary(d: EditableAssistantDraft): string {
    switch (d.food_timing) {
      case 'before_food':
        return this.t('beforeFoodOpt');
      case 'after_food':
        return this.t('afterFoodOpt');
      case 'with_food':
        return this.t('withFoodOpt');
      default:
        return this.t('anyTimeOpt');
    }
  }

  plainForSummary(d: EditableAssistantDraft): string {
    if (d.action_mode === 'refill') {
      return `+${d.quantity ?? 15} ${this.t('stockShort')}`;
    }
    const daysPart = d.duration_days ? `${d.duration_days} ${this.t('daysShort')}` : this.t('ongoing');
    const qtyPart = d.quantity ? ` (${d.quantity} ${this.t('stockShort')})` : '';
    return `${daysPart}${qtyPart}`;
  }

  readDraftAloud(d: EditableAssistantDraft): void {
    const sentence = `${d.drug_name_as_written} ${d.strength || ''}, ${this.plainWhenSummary(d)}, ${this.plainFoodSummary(d)}, ${this.plainForSummary(d)}.`;
    void this.hearText(sentence);
  }

  async saveExtractedLabVitals(): Promise<void> {
    if (!this.token || !this.person || !this.pendingLabVitals) return;
    const lv = this.pendingLabVitals;
    this.savingLog = true;
    try {
      await this.api.addVital(this.token, this.person.id, {
        systolic: lv.systolic ?? null,
        diastolic: lv.diastolic ?? null,
        blood_sugar_mg_dl: lv.blood_sugar_mg_dl ?? null,
        sugar_context: lv.sugar_context || 'fasting',
        weight_kg: lv.weight_kg ?? null,
        note: lv.lab_notes && lv.lab_notes.length > 0 ? lv.lab_notes.join(' · ') : 'From lab report scan',
      });
      this.pendingLabVitals = null;
      const okMsg = this.t('labVitalsSavedMsg');
      this.messages = [...this.messages, { role: 'confirmed', text: okMsg }];
      this.saved.emit(okMsg);
    } catch (err: unknown) {
      this.commitError = (err as { error?: { detail?: string } })?.error?.detail || 'Could not save lab vitals.';
    } finally {
      this.savingLog = false;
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
    if (this.token && this.activePhotoDraftId) {
      const oldId = this.activePhotoDraftId;
      this.activePhotoDraftId = null;
      this.activePhotoDoctorName = null;
      void this.api.discardAssistantDraft(this.token, oldId).catch(() => undefined);
    }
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
    this.stockBursting = true;
    try {
      await new Promise((r) => setTimeout(r, 340));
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

        if (this.activePhotoDraftId) {
          await this.api.confirmAssistantPhotoDraft(this.token, this.activePhotoDraftId, {
            doctor_name: this.activePhotoDoctorName,
            medications: meds,
            extraction_provider: 'voice_chat_photo_confirmed',
          });
          this.activePhotoDraftId = null;
          this.activePhotoDoctorName = null;
        } else {
          await this.api.createManualPrescription(this.token, this.person.id, {
            medications: meds,
            activate_immediately: true,
            extraction_provider: 'voice_chat_confirmed',
          });
        }
      } else if (this.activePhotoDraftId) {
        const oldId = this.activePhotoDraftId;
        this.activePhotoDraftId = null;
        this.activePhotoDoctorName = null;
        await this.api.discardAssistantDraft(this.token, oldId).catch(() => undefined);
      }

      const confirmedMsg = this.t('chatStockFilledOk');
      this.drafts = [];
      this.messages = [...this.messages, { role: 'confirmed', text: confirmedMsg }];
      this.saved.emit(confirmedMsg);
    } catch (err: unknown) {
      this.commitError = (err as { error?: { detail?: string } })?.error?.detail || 'Could not save medicine stock.';
    } finally {
      this.saving = false;
      this.stockBursting = false;
    }
  }
}
