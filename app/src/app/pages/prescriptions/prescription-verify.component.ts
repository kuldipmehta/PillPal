import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonBadge, IonButton, IonIcon } from '@ionic/angular/standalone';
import { LanguageCode, tr } from '../../core/i18n/translations';
import { MedicationDto, PillPalApiService, PrescriptionDto } from '../../core/services/pillpal-api.service';

const SAMPLE_RX_TEXT = `Dr. S. Nair (MD Medicine)
Date: 2026-11-24
1) Tab. Metformin 500 mg 1-0-1 after food x 30 days (Qty: 60)
2) Tab. Amlodipine 5 mg OD before breakfast x 30 days #30
3) Tab. Glimepiride OD before breakfast`;

@Component({
  selector: 'app-prescription-verify',
  standalone: true,
  imports: [CommonModule, FormsModule, IonButton, IonIcon, IonBadge],
  templateUrl: './prescription-verify.component.html',
})
export class PrescriptionVerifyComponent implements OnChanges {
  @Input({ required: true }) token!: string;
  @Input({ required: true }) personId!: string;
  @Input() isReadOnly = false;
  @Input() lang: LanguageCode = 'en';
  @Output() statusChanged = new EventEmitter<string>();
  @Output() errorOccurred = new EventEmitter<string>();

  prescriptions: PrescriptionDto[] = [];
  selectedRxId = '';
  rxFile: File | null = null;
  rxOcrText = '';
  loading = false;

  constructor(private readonly api: PillPalApiService) {}

  async ngOnChanges(): Promise<void> {
    if (this.token && this.personId) {
      await this.loadPrescriptions();
    }
  }

  get selectedRx(): PrescriptionDto | null {
    return this.prescriptions.find((r) => r.id === this.selectedRxId) ?? this.prescriptions[0] ?? null;
  }

  t(key: string): string {
    return tr(this.lang, key);
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.rxFile = input.files?.[0] ?? null;
  }

  loadSample(): void {
    this.rxOcrText = SAMPLE_RX_TEXT;
  }

  async loadPrescriptions(): Promise<void> {
    try {
      this.prescriptions = await this.api.listPrescriptions(this.token, this.personId);
      if (this.prescriptions.length > 0 && !this.prescriptions.some((r) => r.id === this.selectedRxId)) {
        this.selectedRxId = this.prescriptions[0].id;
      }
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Failed to load prescriptions.');
    }
  }

  async uploadAndExtract(): Promise<void> {
    if (!this.rxFile && !this.rxOcrText.trim()) {
      this.errorOccurred.emit('Choose a prescription photo/PDF or enter text to extract.');
      return;
    }
    this.loading = true;
    try {
      const fd = new FormData();
      if (this.rxFile) fd.append('file', this.rxFile);
      if (this.rxOcrText.trim()) fd.append('ocr_text_override', this.rxOcrText.trim());
      fd.append('source_type', 'photo');

      const created = await this.api.uploadPrescription(this.token, this.personId, fd);
      this.selectedRxId = created.id;
      this.rxFile = null;
      await this.loadPrescriptions();
      this.statusChanged.emit('Draft extracted. Verify each field against the source prescription before confirming.');
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Extraction failed.');
    } finally {
      this.loading = false;
    }
  }

  async editField(med: MedicationDto, field: keyof MedicationDto, rawValue: string): Promise<void> {
    const value = field === 'quantity' ? Number(rawValue) : rawValue.trim();
    if (String(med[field] ?? '') === String(value)) return;
    try {
      await this.api.updateMedication(this.token, med.id, { [field]: value });
      if (med.status === 'active') {
        await this.api.syncPersonAlarms(this.token, this.personId);
      }
      await this.loadPrescriptions();
      this.statusChanged.emit(`Saved edit to ${med.drug_name_as_written} (logged in Audit Trail).`);
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Could not save edit.');
    }
  }

  async confirmSchedule(rxId: string): Promise<void> {
    try {
      await this.api.confirmPrescription(this.token, rxId);
      await this.loadPrescriptions();
      this.statusChanged.emit('Prescription confirmed & activated! Ready for dose reminders.');
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Confirmation failed.');
    }
  }

  snippetEntries(med: MedicationDto): Array<[string, string]> {
    return Object.entries(med.source_snippets || {});
  }
}
