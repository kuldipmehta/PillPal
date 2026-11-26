import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonBadge, IonButton, IonChip, IonIcon, IonLabel } from '@ionic/angular/standalone';
import { LanguageCode, tr } from '../../core/i18n/translations';
import { DoseEventDto, Module3to5ApiService, NotificationDto, SafetyCheckResponse } from '../../core/services/module3to5-api.service';
import { AlarmDiagnostics, OfflineAlarmService } from '../../core/services/offline-alarm.service';

@Component({
  selector: 'app-today-routine',
  standalone: true,
  imports: [CommonModule, FormsModule, IonButton, IonIcon, IonBadge, IonChip, IonLabel],
  templateUrl: './today-routine.component.html',
})
export class TodayRoutineComponent implements OnChanges {
  @Input({ required: true }) token!: string;
  @Input({ required: true }) personId!: string;
  @Input() personName = 'Parent';
  @Input() isReadOnly = false;
  @Input() seniorMode = false;
  @Input() lang: LanguageCode = 'en';
  @Output() statusChanged = new EventEmitter<string>();
  @Output() errorOccurred = new EventEmitter<string>();

  doses: DoseEventDto[] = [];
  notifications: NotificationDto[] = [];
  safetyInput = '';
  safetyResult: SafetyCheckResponse | null = null;
  alarmDiagnostics: AlarmDiagnostics = {
    platform: 'web',
    permissionStatus: 'default',
    exactAlarmStatus: 'not_required',
    iosCapLimit: 64,
    rollingWindowLimit: 60,
    scheduledCount: 0,
  };

  constructor(
    private readonly api: Module3to5ApiService,
    private readonly alarms: OfflineAlarmService,
  ) {}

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
      const [d, notifs, diag] = await Promise.all([
        this.api.listDoses(this.token, this.personId),
        this.api.listNotifications(this.token),
        this.alarms.getDiagnostics(),
      ]);
      this.doses = d;
      this.notifications = notifs;
      this.alarmDiagnostics = diag;
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Failed to load daily schedule.');
    }
  }

  async act(doseId: string, action: 'taken' | 'snooze' | 'skip'): Promise<void> {
    try {
      await this.api.actOnDose(this.token, doseId, action);
      await this.refresh();
      this.statusChanged.emit(`Dose marked as ${action}.`);
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Could not update dose.');
    }
  }

  speakDose(d?: DoseEventDto): void {
    const label = d ? `${d.drug_name_as_written || 'your medicine'} ${d.strength || ''}` : 'your scheduled medicines';
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(`Reminder for ${this.personName}. Please take ${label}.`);
      u.lang = this.lang === 'hi' ? 'hi-IN' : this.lang === 'es' ? 'es-ES' : 'en-US';
      u.rate = 0.9;
      window.speechSynthesis.speak(u);
    }
  }

  async testAlarm(): Promise<void> {
    const msg = await this.alarms.sendPrivacySafeTestAlarm('8:00 AM');
    this.statusChanged.emit(msg);
  }

  async openExactAlarmSettings(): Promise<void> {
    await this.alarms.openExactAlarmSettings();
    this.alarmDiagnostics = await this.alarms.getDiagnostics();
  }

  async syncAlerts(): Promise<void> {
    await this.api.runSchedulerTick(this.token);
    await this.refresh();
  }

  async checkSafety(): Promise<void> {
    if (!this.safetyInput.trim()) return;
    this.safetyResult = await this.api.safetyCheck(this.token, this.safetyInput.trim());
  }
}
