import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonBadge, IonButton, IonIcon } from '@ionic/angular/standalone';
import { LanguageCode, tr } from '../../core/i18n/translations';
import { MedicationDto } from '../../core/services/module2-api.service';
import { AppointmentDto, Module3to5ApiService } from '../../core/services/module3to5-api.service';

@Component({
  selector: 'app-refills-visits',
  standalone: true,
  imports: [CommonModule, FormsModule, IonButton, IonIcon, IonBadge],
  templateUrl: './refills-visits.component.html',
})
export class RefillsVisitsComponent implements OnChanges {
  @Input({ required: true }) token!: string;
  @Input({ required: true }) personId!: string;
  @Input() isReadOnly = false;
  @Input() lang: LanguageCode = 'en';
  @Output() statusChanged = new EventEmitter<string>();
  @Output() errorOccurred = new EventEmitter<string>();

  medications: MedicationDto[] = [];
  appointments: AppointmentDto[] = [];
  apptKind: 'doctor_visit' | 'lab_test' = 'doctor_visit';
  apptTitle = '';
  apptDate = '';

  constructor(private readonly api: Module3to5ApiService) {}

  async ngOnChanges(): Promise<void> {
    if (this.token && this.personId) {
      await this.refresh();
    }
  }

  t(key: string): string {
    return tr(this.lang, key);
  }

  async refresh(): Promise<void> {
    try {
      const [meds, appts] = await Promise.all([
        this.api.listMedications(this.token, this.personId),
        this.api.listAppointments(this.token, this.personId),
      ]);
      this.medications = meds;
      this.appointments = appts;
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Failed to load refills.');
    }
  }

  async logRefill(med: MedicationDto): Promise<void> {
    const val = window.prompt(`Add refill units for ${med.drug_name_as_written}:`, '30');
    const qty = val ? Number(val) : 0;
    if (!qty || qty <= 0) return;
    await this.api.addRefill(this.token, med.id, qty, 'Refilled in PillPal');
    await this.refresh();
    this.statusChanged.emit(`Added ${qty} units to ${med.drug_name_as_written}.`);
  }

  async addAppointment(): Promise<void> {
    if (!this.apptTitle.trim() || !this.apptDate) return;
    await this.api.createAppointment(this.token, this.personId, {
      kind: this.apptKind,
      title: this.apptTitle.trim(),
      scheduled_at: new Date(this.apptDate).toISOString(),
    });
    this.apptTitle = '';
    this.apptDate = '';
    await this.refresh();
    this.statusChanged.emit('Follow-up reminder added.');
  }
}
