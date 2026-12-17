import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonIcon } from '@ionic/angular/standalone';
import { PillPalSelectComponent, SelectOption } from '../../core/components/pillpal-select.component';
import { LanguageCode, SPEECH_LOCALES, tr } from '../../core/i18n/translations';
import {
  ManualMedicationInput,
  MedicationDto,
  PersonDto,
  PillPalApiService,
  PrescriptionDto,
  RxDiffResultDto,
} from '../../core/services/pillpal-api.service';

type FoodTiming = 'before_food' | 'after_food' | 'with_food' | 'unspecified';

interface MedDraft {
  name: string;
  strength: string;
  form: string;
  morning: boolean;
  noon: boolean;
  night: boolean;
  food: FoodTiming;
  dosePerTime: number;
  days: number | null;
  quantity: number | null;
  pillColor: string;
  pillShape: string;
}

@Component({
  selector: 'app-prescription-verify',
  standalone: true,
  imports: [CommonModule, FormsModule, IonIcon, PillPalSelectComponent],
  templateUrl: './prescription-verify.component.html',
})
export class PrescriptionVerifyComponent implements OnChanges {
  @Input({ required: true }) token!: string;
  @Input({ required: true }) personId!: string;
  @Input() person: PersonDto | null = null;
  @Input() isReadOnly = false;
  @Input() lang: LanguageCode = 'en';
  @Input() refreshSeq = 0;
  @Input() initialMode: 'scan' | 'manual' | null = null;
  @Output() statusChanged = new EventEmitter<string>();
  @Output() errorOccurred = new EventEmitter<string>();
  @Output() openGuide = new EventEmitter<void>();
  @Output() openChat = new EventEmitter<string | null>();

  readonly forms = ['tablet', 'capsule', 'syrup', 'drops', 'injection', 'inhaler', 'other'];
  readonly pillColors = ['white', 'pink', 'blue', 'yellow', 'green', 'orange'];
  readonly pillShapes = ['round', 'oval', 'capsule', 'liquid'];
  readonly dayPresets: Array<number | null> = [5, 10, 15, 30, null];
  readonly visualForms: Array<{ value: string; emoji: string }> = [
    { value: 'tablet', emoji: '💊' },
    { value: 'capsule', emoji: '🧪' },
    { value: 'syrup', emoji: '🧴' },
    { value: 'drops', emoji: '💧' },
    { value: 'injection', emoji: '💉' },
    { value: 'inhaler', emoji: '🌬️' },
  ];

  prescriptions: PrescriptionDto[] = [];
  selectedRxId = '';
  rxDiff: RxDiffResultDto | null = null;
  rxFile: File | null = null;
  rxPreviewUrl: string | null = null;
  rxOcrText = '';
  loading = false;
  saving = false;
  confirmBurstKey: string | null = null;

  /** 'manual' = Add medicine form, 'scan' = photo / PDF extraction */
  mode: 'manual' | 'scan' | null = null;
  wizardStep: 1 | 2 | 3 = 1;
  showAllManualFields = false;
  doctorName = '';
  drafts: MedDraft[] = [this.blankDraft()];
  formError: string | null = null;
  scanNotice: string | null = null;

  constructor(private readonly api: PillPalApiService) {}

  async ngOnChanges(): Promise<void> {
    if (this.token && this.personId) {
      await this.loadPrescriptions();
      if (this.initialMode) {
        this.mode = this.initialMode;
      } else if (this.mode === null && this.prescriptions.length === 0 && !this.isReadOnly) {
        this.mode = 'manual';
      }
    }
  }

  get selectedRx(): PrescriptionDto | null {
    return this.prescriptions.find((r) => r.id === this.selectedRxId) ?? this.prescriptions[0] ?? null;
  }

  t(key: string, params?: Record<string, string | number | null | undefined>): string {
    return tr(this.lang, key, params);
  }

  // ------------------------------------------------------------------
  // Manual "Add medicine" form
  // ------------------------------------------------------------------

  blankDraft(): MedDraft {
    return {
      name: '',
      strength: '',
      form: 'tablet',
      morning: true,
      noon: false,
      night: false,
      food: 'after_food',
      dosePerTime: 1,
      days: null,
      quantity: null,
      pillColor: 'white',
      pillShape: 'round',
    };
  }

  pillColorHex(color: string | null | undefined): string {
    switch ((color || 'white').toLowerCase()) {
      case 'pink':
        return '#f472b6';
      case 'blue':
        return '#38bdf8';
      case 'yellow':
        return '#facc15';
      case 'green':
        return '#4ade80';
      case 'orange':
        return '#fb923c';
      default:
        return '#ffffff';
    }
  }

  /** Duplicate Medicine Guard: warns cleanly if the drug name matches an already-active medicine in this profile. */
  duplicateWarningFor(rawName: string | null | undefined, excludeMedId?: string): string | null {
    const clean = (rawName || '')
      .toLowerCase()
      .replace(/\b\d+(\.\d+)?\s*(mg|mcg|ml|g|iu)\b/gi, ' ')
      .replace(/\b(tab|tablet|cap|capsule|syp|syrup|inj|dr)\b/gi, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    if (clean.length < 3) return null;
    const token = clean.split(/\s+/)[0];
    if (!token || token.length < 3) return null;

    for (const rx of this.prescriptions) {
      for (const m of rx.medications) {
        if (m.status !== 'active' || (excludeMedId && m.id === excludeMedId)) continue;
        const existingNorm = (m.drug_name_as_written || '').toLowerCase();
        if (existingNorm.includes(token)) {
          return `${m.drug_name_as_written} ${m.strength || ''}`.trim();
        }
      }
    }
    return null;
  }

  openMode(next: 'manual' | 'scan'): void {
    this.mode = this.mode === next ? null : next;
    this.formError = null;
    this.scanNotice = null;
    if (this.mode === 'manual') {
      this.wizardStep = 1;
    }
  }

  nextWizardStep(): void {
    this.formError = null;
    if (this.wizardStep === 1) {
      if (this.drafts.some((d) => !d.name.trim())) {
        this.formError = this.t('errMedName');
        return;
      }
      this.wizardStep = 2;
      return;
    }
    if (this.wizardStep === 2) {
      const noTime = this.drafts.find((d) => this.timesPerDay(d) === 0);
      if (noTime) {
        this.formError = `${noTime.name || this.t('medicineLabel')}: ${this.t('errPickTime')}`;
        return;
      }
      this.wizardStep = 3;
    }
  }

  prevWizardStep(): void {
    this.formError = null;
    if (this.wizardStep > 1) {
      this.wizardStep = (this.wizardStep - 1) as 1 | 2 | 3;
    }
  }

  addDraft(): void {
    this.drafts = [...this.drafts, this.blankDraft()];
  }

  removeDraft(idx: number): void {
    this.drafts = this.drafts.filter((_, i) => i !== idx);
    if (this.drafts.length === 0) this.drafts = [this.blankDraft()];
  }

  timesPerDay(d: MedDraft): number {
    return (d.morning ? 1 : 0) + (d.noon ? 1 : 0) + (d.night ? 1 : 0);
  }

  suggestedQuantity(d: MedDraft): number | null {
    if (!d.days || d.days <= 0) return null;
    return Math.ceil(d.days * this.timesPerDay(d) * (d.dosePerTime || 1));
  }

  private toMinutes(hhmm: string | undefined, fallback: number): number {
    const m = (hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
  }

  private fmt(total: number): string {
    const t = ((total % 1440) + 1440) % 1440;
    const h24 = Math.floor(t / 60);
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${String(t % 60).padStart(2, '0')} ${h24 >= 12 ? 'PM' : 'AM'}`;
  }

  /** Shows exactly when reminders will ring, using this person's meal times + before/after food offsets. */
  reminderPreview(d: MedDraft): string {
    const p = this.person;
    const shift =
      d.food === 'before_food'
        ? -(p?.before_food_offset_minutes ?? 30)
        : d.food === 'after_food'
          ? p?.after_food_offset_minutes ?? 30
          : 0;
    const out: string[] = [];
    if (d.morning) out.push(this.fmt(this.toMinutes(p?.breakfast_time, 480) + shift));
    if (d.noon) out.push(this.fmt(this.toMinutes(p?.lunch_time, 780) + shift));
    if (d.night) out.push(this.fmt(this.toMinutes(p?.dinner_time, 1200) + shift));
    return out.join(' · ');
  }

  private toInput(d: MedDraft): ManualMedicationInput {
    const pattern = `${d.morning ? 1 : 0}-${d.noon ? 1 : 0}-${d.night ? 1 : 0}`;
    const times: string[] = [];
    if (d.morning) times.push('08:00');
    if (d.noon) times.push('13:00');
    if (d.night) times.push('20:00');
    const qty = d.quantity && d.quantity > 0 ? d.quantity : this.suggestedQuantity(d);
    return {
      drug_name_as_written: d.name.trim(),
      strength: d.strength.trim(),
      form: d.form,
      frequency: pattern,
      schedule_times: times,
      food_timing: d.food,
      duration_days: d.days && d.days > 0 ? Math.round(d.days) : null,
      quantity: qty,
      dose_units_per_intake: d.dosePerTime > 0 ? d.dosePerTime : 1,
      pill_color: d.pillColor || null,
      pill_shape: d.pillShape || null,
    };
  }

  async saveManual(): Promise<void> {
    this.formError = null;
    const filled = this.drafts.filter((d) => d.name.trim());
    if (filled.length === 0) {
      this.formError = this.t('errMedName');
      return;
    }
    const noTime = filled.find((d) => this.timesPerDay(d) === 0);
    if (noTime) {
      this.formError = `${noTime.name}: ${this.t('errPickTime')}`;
      return;
    }
    this.saving = true;
    this.confirmBurstKey = 'manual';
    try {
      await new Promise((r) => setTimeout(r, 320));
      await this.api.createManualPrescription(this.token, this.personId, {
        doctor_name: this.doctorName.trim() || null,
        medications: filled.map((d) => this.toInput(d)),
        activate_immediately: true,
      });
      const names = filled.map((d) => d.name.trim()).join(', ');
      this.drafts = [this.blankDraft()];
      this.doctorName = '';
      this.wizardStep = 1;
      this.mode = null;
      this.scanNotice = null;
      this.rxFile = null;
      if (this.rxPreviewUrl) URL.revokeObjectURL(this.rxPreviewUrl);
      this.rxPreviewUrl = null;
      await this.loadPrescriptions();
      this.statusChanged.emit(`${this.t('savedMeds')}: ${names}`);
    } catch (err: unknown) {
      this.formError = (err as { error?: { detail?: string } })?.error?.detail || 'Could not save medicines.';
    } finally {
      this.saving = false;
      if (this.confirmBurstKey === 'manual') this.confirmBurstKey = null;
    }
  }

  // ------------------------------------------------------------------
  // Photo / PDF extraction
  // ------------------------------------------------------------------

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.rxFile = input.files?.[0] ?? null;
    this.scanNotice = null;
    if (this.rxPreviewUrl) URL.revokeObjectURL(this.rxPreviewUrl);
    const looksLikeImg = !!this.rxFile && (this.rxFile.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|bmp)$/i.test(this.rxFile.name));
    this.rxPreviewUrl = this.rxFile && looksLikeImg ? URL.createObjectURL(this.rxFile) : null;
  }

  private async normalizePhotoForUpload(file: File): Promise<File> {
    const isImg = file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|bmp)$/i.test(file.name);
    if (!isImg) return file;
    // Keep crisp clarity (up to 2000px) while keeping payload fast and standard image/jpeg for Vision & Tesseract OCR.
    if (file.type === 'image/jpeg' && file.size <= 1_400_000) return file;
    return new Promise<File>((resolve) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const maxSide = 2000;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(file);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve(file);
              return;
            }
            const cleanName = (file.name || 'prescription.jpg').replace(/\.[^.]+$/, '') + '.jpg';
            resolve(new File([blob], cleanName, { type: 'image/jpeg' }));
          },
          'image/jpeg',
          0.90,
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(file);
      };
      img.src = url;
    });
  }

  async loadPrescriptions(): Promise<void> {
    try {
      this.prescriptions = await this.api.listPrescriptions(this.token, this.personId);
      if (this.prescriptions.length > 0 && !this.prescriptions.some((r) => r.id === this.selectedRxId)) {
        this.selectedRxId = this.prescriptions[0].id;
      }
      await this.loadSelectedRxDiff();
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Failed to load prescriptions.');
    }
  }

  async loadSelectedRxDiff(): Promise<void> {
    const rx = this.selectedRx;
    if (!rx || !this.token || !this.personId || rx.medications.length === 0) {
      this.rxDiff = null;
      return;
    }
    this.rxDiff = await this.api.getPrescriptionDiff(this.token, this.personId, rx.id, this.lang).catch(() => null);
  }

  async uploadAndExtract(): Promise<void> {
    if (!this.rxFile && !this.rxOcrText.trim()) {
      this.scanNotice = this.t('errPickPhoto');
      return;
    }
    this.loading = true;
    this.scanNotice = null;
    try {
      const fd = new FormData();
      if (this.rxFile) {
        const prepared = await this.normalizePhotoForUpload(this.rxFile);
        fd.append('file', prepared, prepared.name || 'prescription.jpg');
      }
      if (this.rxOcrText.trim()) fd.append('ocr_text_override', this.rxOcrText.trim());
      fd.append('source_type', this.rxFile?.type === 'application/pdf' ? 'pdf' : 'photo');

      const created = await this.api.uploadPrescription(this.token, this.personId, fd);
      this.selectedRxId = created.id;
      await this.loadPrescriptions();

      if (created.medications.length === 0) {
        // Could not read the photo (handwritten / blurry / no AI key): keep the photo & OCR text and offer manual or Voice/Chat entry.
        if (created.doctor_name) this.doctorName = created.doctor_name;
        if (created.raw_ocr_text && !this.rxOcrText.trim()) this.rxOcrText = created.raw_ocr_text;
        this.mode = 'manual';
        this.scanNotice = this.t('scanNoMeds');
      } else {
        this.mode = null;
        this.rxFile = null;
        this.rxOcrText = '';
        this.statusChanged.emit(this.t('scanFound').replace('{n}', String(created.medications.length)));
      }
    } catch (err: unknown) {
      this.scanNotice = (err as { error?: { detail?: string } })?.error?.detail || 'Extraction failed.';
    } finally {
      this.loading = false;
    }
  }

  // ------------------------------------------------------------------
  // Review & confirm extracted drafts
  // ------------------------------------------------------------------

  async editField(med: MedicationDto, field: keyof MedicationDto, rawValue: string): Promise<void> {
    const value = field === 'quantity' ? Number(rawValue) : rawValue.trim();
    if (String(med[field] ?? '') === String(value)) return;
    try {
      await this.api.updateMedication(this.token, med.id, { [field]: value });
      if (med.status === 'active') {
        await this.api.syncAllAlarms(this.token);
      }
      await this.loadPrescriptions();
      this.statusChanged.emit(`Saved edit to ${med.drug_name_as_written} (logged in Audit Trail).`);
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Could not save edit.');
    }
  }

  /** Morning / noon / night toggles for an extracted medicine (edits its schedule pattern). */
  hasSlot(med: MedicationDto, slot: 0 | 1 | 2): boolean {
    const times = med.schedule_times || [];
    return times.some((hhmm) => {
      const h = Number(hhmm.split(':')[0]);
      return slot === 0 ? h < 11 : slot === 1 ? h >= 11 && h < 16 : h >= 16;
    });
  }

  async toggleSlot(med: MedicationDto, slot: 0 | 1 | 2): Promise<void> {
    const flags = [0, 1, 2].map((s) => (s === slot ? !this.hasSlot(med, s as 0 | 1 | 2) : this.hasSlot(med, s as 0 | 1 | 2)));
    if (!flags.some(Boolean)) return;
    const times = [flags[0] ? '08:00' : null, flags[1] ? '13:00' : null, flags[2] ? '20:00' : null].filter(Boolean) as string[];
    try {
      await this.api.updateMedication(this.token, med.id, {
        frequency: flags.map((f) => (f ? 1 : 0)).join('-'),
        schedule_times: times,
      });
      if (med.status === 'active') await this.api.syncAllAlarms(this.token);
      await this.loadPrescriptions();
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Could not save edit.');
    }
  }

  async confirmSchedule(rxId: string): Promise<void> {
    try {
      this.confirmBurstKey = rxId;
      await new Promise((r) => setTimeout(r, 340));
      await this.api.confirmPrescription(this.token, rxId);
      await this.loadPrescriptions();
      this.statusChanged.emit(this.t('confirmedMsg'));
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Confirmation failed.');
    } finally {
      if (this.confirmBurstKey === rxId) this.confirmBurstKey = null;
    }
  }

  async stopMedicine(med: MedicationDto): Promise<void> {
    if (!window.confirm(`${this.t('stopConfirm')} ${med.drug_name_as_written}?`)) return;
    try {
      await this.api.updateMedication(this.token, med.id, { status: 'stopped' });
      await this.api.syncAllAlarms(this.token);
      await this.loadPrescriptions();
      this.statusChanged.emit(`${med.drug_name_as_written}: ${this.t('stoppedMsg')}`);
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Could not stop medicine.');
    }
  }

  snippetEntries(med: MedicationDto): Array<[string, string]> {
    return Object.entries(med.source_snippets || {})
      .filter(([, val]) => Boolean(val && String(val).trim()))
      .map(([k, val]) => [this.snippetLabel(k), String(val).trim()]);
  }

  snippetLabel(key: string): string {
    const tKey = 'snippet_' + key.toLowerCase();
    const out = tr(this.lang, tKey);
    return out !== tKey ? out : key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  }

  foodLabel(f: string | undefined): string {
    switch (f) {
      case 'before_food':
        return this.t('beforeFoodOpt');
      case 'after_food':
        return this.t('afterFoodOpt');
      case 'with_food':
        return this.t('withFoodOpt');
      case 'empty_stomach':
        return this.t('beforeFoodOpt');
      default:
        return this.t('anyTimeOpt');
    }
  }

  private _cachedFormLang: LanguageCode | null = null;
  private _cachedFoodLang: LanguageCode | null = null;
  private _cachedRxLang: LanguageCode | null = null;
  private _cachedRx: PrescriptionDto[] | null = null;
  private _cachedFormOpts: SelectOption[] = [];
  private _cachedFoodOpts: SelectOption[] = [];
  private _cachedRxOpts: SelectOption[] = [];

  get formOptions(): SelectOption[] {
    if (this._cachedFormLang !== this.lang) {
      this._cachedFormLang = this.lang;
      this._cachedFormOpts = this.forms.map((f) => ({
        value: f,
        label: this.t('form_' + f),
        icon: 'medkit-outline',
      }));
    }
    return this._cachedFormOpts;
  }

  get foodOptions(): SelectOption[] {
    if (this._cachedFoodLang !== this.lang) {
      this._cachedFoodLang = this.lang;
      this._cachedFoodOpts = [
        { value: 'before_food', label: this.t('beforeFoodOpt'), icon: 'restaurant-outline' },
        { value: 'after_food', label: this.t('afterFoodOpt'), icon: 'restaurant-outline' },
        { value: 'with_food', label: this.t('withFoodOpt'), icon: 'restaurant-outline' },
        { value: 'unspecified', label: this.t('anyTimeOpt'), icon: 'time-outline' },
      ];
    }
    return this._cachedFoodOpts;
  }

  get rxOptions(): SelectOption[] {
    if (this._cachedRx !== this.prescriptions || this._cachedRxLang !== this.lang) {
      this._cachedRx = this.prescriptions;
      this._cachedRxLang = this.lang;
      const locale = SPEECH_LOCALES[this.lang] || 'en-US';
      this._cachedRxOpts = this.prescriptions.map((r) => {
        const title = r.doctor_name || (r.source_type === 'manual' ? this.t('addedByYou') : this.t('prescriptionLabel'));
        const stKey = 'status_' + (r.status || 'draft').toLowerCase();
        const translatedSt = this.t(stKey);
        const st =
          translatedSt && translatedSt !== stKey
            ? translatedSt
            : r.status
              ? r.status.charAt(0).toUpperCase() + r.status.slice(1)
              : 'Draft';
        const dt = r.created_at ? new Date(r.created_at).toLocaleDateString(locale, { day: 'numeric', month: 'short' }) : '';
        return {
          value: r.id,
          label: `${title} · ${st}${dt ? ' · ' + dt : ''}`,
          icon: r.status === 'active' ? 'checkmark-circle-outline' : 'document-text-outline',
        };
      });
    }
    return this._cachedRxOpts;
  }

  providerMeta(provider: string | undefined): { icon: string; label: string } {
    switch ((provider || '').toLowerCase()) {
      case 'fastapi_extractor':
        return { icon: 'sparkles-outline', label: this.t('providerAuto') };
      case 'voice_chat_confirmed':
        return { icon: 'chatbubbles-outline', label: this.t('providerVoiceChat') };
      case 'rule_fallback':
      case 'dotnet_fallback_parser':
      case 'local_parser':
        return { icon: 'document-text-outline', label: this.t('providerFallback') };
      default: {
        const clean = (provider || this.t('providerAuto')).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
        return { icon: 'document-text-outline', label: clean };
      }
    }
  }

  formatFlags(flags: string[]): string {
    return (flags || [])
      .map((f) => {
        const k = 'flag_' + f.toLowerCase();
        const translated = tr(this.lang, k);
        return translated !== k ? translated : f.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
      })
      .join(', ');
  }
}
