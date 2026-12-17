import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { IonIcon } from '@ionic/angular/standalone';
import { PillPalSelectComponent, SelectOption } from '../../core/components/pillpal-select.component';
import { LanguageCode, tr } from '../../core/i18n/translations';
import { AppointmentDto, MedicationDto, PillPalApiService } from '../../core/services/pillpal-api.service';

@Component({
  selector: 'app-refills-visits',
  standalone: true,
  imports: [CommonModule, FormsModule, IonIcon, PillPalSelectComponent],
  templateUrl: './refills-visits.component.html',
})
export class RefillsVisitsComponent implements OnChanges {
  @Input({ required: true }) token!: string;
  @Input({ required: true }) personId!: string;
  @Input() personName = 'Family';
  @Input() isReadOnly = false;
  @Input() lang: LanguageCode = 'en';
  @Input() refreshSeq = 0;
  @Output() statusChanged = new EventEmitter<string>();
  @Output() errorOccurred = new EventEmitter<string>();
  @Output() openGuide = new EventEmitter<void>();
  @Output() openChat = new EventEmitter<void>();

  medications: MedicationDto[] = [];
  appointments: AppointmentDto[] = [];
  private _cachedLang: LanguageCode | null = null;
  private _cachedKindOpts: SelectOption[] = [];
  apptKind: 'doctor_visit' | 'lab_test' = 'doctor_visit';
  apptTitle = '';
  apptDate = '';

  constructor(private readonly api: PillPalApiService) {}

  get visitKindOptions(): SelectOption[] {
    if (this._cachedLang !== this.lang) {
      this._cachedLang = this.lang;
      this._cachedKindOpts = [
        { value: 'doctor_visit', label: this.t('doctorVisitOpt'), icon: 'calendar-outline' },
        { value: 'lab_test', label: this.t('labTestOpt'), icon: 'flask-outline' },
      ];
    }
    return this._cachedKindOpts;
  }

  async ngOnChanges(): Promise<void> {
    if (this.token && this.personId) {
      await this.refresh();
    }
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

  formLabel(form: string | undefined): string {
    if (!form) return this.t('unitsLeft');
    const key = 'form_' + form.toLowerCase();
    const out = tr(this.lang, key);
    return out !== key ? out : form;
  }

  visitStatusLabel(status: string | undefined): string {
    const key = 'status_' + (status || 'scheduled').toLowerCase();
    const out = tr(this.lang, key);
    return out !== key ? out : (status || 'Scheduled');
  }

  stockPercent(m: MedicationDto): number {
    if (m.quantity_remaining !== null && m.quantity_remaining !== undefined && m.quantity_remaining <= 0) {
      return 0;
    }
    const days = m.days_until_refill ?? 18;
    return Math.max(8, Math.min(100, Math.round((days / 30) * 100)));
  }

  private todayIso(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  isCourseEndedWithStock(m: MedicationDto): boolean {
    return Boolean(m.end_date && m.end_date < this.todayIso() && (m.quantity_remaining ?? 0) > 0);
  }

  isLowStock(m: MedicationDto): boolean {
    if (m.quantity_remaining !== null && m.quantity_remaining !== undefined) {
      const doseUnit = Math.max(1, m.dose_units_per_intake || 1);
      if (m.quantity_remaining <= 0 || m.quantity_remaining <= doseUnit) return true;
      if (this.isCourseEndedWithStock(m)) return true;
    }
    return m.days_until_refill !== null && m.days_until_refill !== undefined && m.days_until_refill <= 5;
  }

  refillBadge(m: MedicationDto): { text: string; cls: string } | null {
    const qty = m.quantity_remaining;
    const doseUnit = Math.max(1, m.dose_units_per_intake || 1);
    if (qty !== null && qty !== undefined) {
      if (qty <= 0) return { text: this.t('outOfStockBadge'), cls: 'st-missed' };
      if (this.isCourseEndedWithStock(m)) return { text: this.t('courseEndedLeftBadge', { qty }), cls: 'st-due' };
      if (qty <= doseUnit) return { text: this.t('lastLeftBadge', { qty }), cls: 'st-due' };
    }
    if (m.days_until_refill !== null && m.days_until_refill !== undefined) {
      return m.days_until_refill <= 5
        ? { text: this.t('runsOutInDays', { days: m.days_until_refill }), cls: 'st-missed' }
        : { text: this.t('daysLeftLabel', { days: m.days_until_refill }), cls: 'st-taken' };
    }
    return null;
  }

  async markCourseCompleted(med: MedicationDto): Promise<void> {
    if (!window.confirm(`${med.drug_name_as_written}: ${this.t('markCompletedBtn')}?`)) return;
    await this.api.updateMedication(this.token, med.id, { status: 'completed' });
    await this.refresh();
    this.statusChanged.emit(`${med.drug_name_as_written}: ${this.t('courseCompletedMsg')}`);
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

  get activeMedications(): MedicationDto[] {
    return this.medications.filter((m) => m.status === 'active');
  }

  get lowStockCount(): number {
    return this.activeMedications.filter((m) => this.isLowStock(m)).length;
  }

  async shareRefillListWhatsApp(): Promise<void> {
    const active = this.activeMedications;
    if (active.length === 0) return;
    const lowStock = active.filter((m) => m.days_until_refill !== null && m.days_until_refill !== undefined && m.days_until_refill <= 5);
    const list = lowStock.length > 0 ? lowStock : active;
    const lines = [
      `PillPal Refill List · ${this.personName}`,
      ...list.map((m, idx) => {
        const rem = m.quantity_remaining !== null && m.quantity_remaining !== undefined ? `${m.quantity_remaining} ${this.formLabel(m.form)} left` : '';
        const days = m.days_until_refill !== null && m.days_until_refill !== undefined ? `${m.days_until_refill}d left` : '';
        const meta = [rem, days].filter(Boolean).join(' · ');
        return `${idx + 1}. ${m.drug_name_as_written} ${m.strength || ''}${meta ? ` (${meta})` : ''}`.trim();
      }),
    ];
    const url = `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
    if (Capacitor.isNativePlatform()) {
      await Browser.open({ url }).catch(() => window.open(url, '_blank'));
    } else {
      window.open(url, '_blank');
    }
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
