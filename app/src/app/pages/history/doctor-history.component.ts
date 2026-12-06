import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { IonButton, IonIcon } from '@ionic/angular/standalone';
import { LanguageCode, tr } from '../../core/i18n/translations';
import { AdherenceHistoryDto, PillPalApiService, VitalReadingDto } from '../../core/services/pillpal-api.service';

@Component({
  selector: 'app-doctor-history',
  standalone: true,
  imports: [CommonModule, IonButton, IonIcon],
  templateUrl: './doctor-history.component.html',
})
export class DoctorHistoryComponent implements OnChanges {
  @Input({ required: true }) token!: string;
  @Input({ required: true }) personId!: string;
  @Input() lang: LanguageCode = 'en';
  @Output() deleteRequested = new EventEmitter<void>();
  @Output() openGuide = new EventEmitter<void>();

  history: AdherenceHistoryDto | null = null;

  constructor(private readonly api: PillPalApiService) {}

  t(key: string): string {
    return tr(this.lang, key);
  }

  get disclaimerText(): string {
    if (this.lang === 'en' && this.history?.disclaimer) return this.history.disclaimer;
    return this.t('doctorDisclaimer');
  }

  get vitals(): VitalReadingDto[] {
    return this.history?.vitals ?? [];
  }

  async ngOnChanges(): Promise<void> {
    if (this.token && this.personId) {
      this.history = await this.api.getHistory(this.token, this.personId);
    }
  }

  async exportCsv(): Promise<void> {
    const blob = await this.api.downloadHistoryCsv(this.token, this.personId);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pillpal-history-${this.personId.slice(0, 8)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  printReport(): void {
    window.print();
  }
}
