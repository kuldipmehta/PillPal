import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonBadge, IonButton, IonIcon } from '@ionic/angular/standalone';
import { LanguageCode, tr } from '../../core/i18n/translations';
import { DoseEventDto, NotificationDto, PersonDto, PillPalApiService, SafetyCheckResponse } from '../../core/services/pillpal-api.service';
import { AlarmDiagnostics, OfflineAlarmService } from '../../core/services/offline-alarm.service';

@Component({
  selector: 'app-today-routine',
  standalone: true,
  imports: [CommonModule, FormsModule, IonButton, IonIcon, IonBadge],
  templateUrl: './today-routine.component.html',
})
export class TodayRoutineComponent implements OnChanges {
  @Input({ required: true }) token!: string;
  @Input({ required: true }) personId!: string;
  @Input() personName = 'Parent';
  @Input() person: PersonDto | null = null;
  @Input() isReadOnly = false;
  @Input() seniorMode = false;
  @Input() lang: LanguageCode = 'en';
  @Output() personUpdated = new EventEmitter<PersonDto>();
  @Output() statusChanged = new EventEmitter<string>();
  @Output() errorOccurred = new EventEmitter<string>();

  doses: DoseEventDto[] = [];
  notifications: NotificationDto[] = [];
  safetyInput = '';
  safetyResult: SafetyCheckResponse | null = null;
  showMealSettings = false;
  savingMeals = false;
  breakfastTime = '08:00';
  lunchTime = '13:00';
  dinnerTime = '20:00';
  beforeFoodOffset = 30;
  afterFoodOffset = 30;
  alarmDiagnostics: AlarmDiagnostics = {
    platform: 'web',
    permissionStatus: 'default',
    exactAlarmStatus: 'not_required',
    iosCapLimit: 64,
    rollingWindowLimit: 60,
    scheduledCount: 0,
  };

  constructor(
    private readonly api: PillPalApiService,
    private readonly alarms: OfflineAlarmService,
  ) {}

  async ngOnChanges(): Promise<void> {
    if (this.person) {
      this.breakfastTime = this.person.breakfast_time || '08:00';
      this.lunchTime = this.person.lunch_time || '13:00';
      this.dinnerTime = this.person.dinner_time || '20:00';
      this.beforeFoodOffset = this.person.before_food_offset_minutes ?? 30;
      this.afterFoodOffset = this.person.after_food_offset_minutes ?? 30;
    }
    if (this.token && this.personId) {
      await this.refresh();
    }
  }

  t(key: string): string {
    return tr(this.lang, key);
  }

  formatShiftedMeal(hhmm: string, deltaMinutes: number): string {
    const m = (hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return hhmm;
    const total = (((Number(m[1]) * 60 + Number(m[2]) + deltaMinutes) % 1440) + 1440) % 1440;
    const h24 = Math.floor(total / 60);
    const min = String(total % 60).padStart(2, '0');
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${min} ${ampm}`;
  }

  async saveMealTimes(): Promise<void> {
    if (!this.token || !this.personId || this.isReadOnly) return;
    this.savingMeals = true;
    try {
      const updated = await this.api.updatePerson(this.token, this.personId, {
        breakfast_time: this.breakfastTime || '08:00',
        lunch_time: this.lunchTime || '13:00',
        dinner_time: this.dinnerTime || '20:00',
        before_food_offset_minutes: Math.max(0, Math.min(180, Number(this.beforeFoodOffset) || 0)),
        after_food_offset_minutes: Math.max(0, Math.min(180, Number(this.afterFoodOffset) || 0)),
      });
      this.personUpdated.emit(updated);
      this.showMealSettings = false;
      await this.refresh();
      this.statusChanged.emit('Meal times saved and before/after food dose reminders updated.');
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Could not update meal schedule.');
    } finally {
      this.savingMeals = false;
    }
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

  async speakDose(d?: DoseEventDto): Promise<void> {
    const label = d ? `${d.drug_name_as_written || 'your medicine'} ${d.strength || ''}`.trim() : 'your scheduled medicines';
    const note = d
      ? await this.alarms.speakDose(this.personName, label, this.lang)
      : await this.alarms.speakSample(this.personName, this.lang);
    if (note) this.statusChanged.emit(note);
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
