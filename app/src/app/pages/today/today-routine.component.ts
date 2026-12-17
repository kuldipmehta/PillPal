import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { IonIcon } from '@ionic/angular/standalone';
import { LANGUAGES, LanguageCode, SPEECH_LOCALES, tr } from '../../core/i18n/translations';
import { PillPalLogoComponent } from '../../core/components/pillpal-logo.component';
import { PillVisualComponent } from '../../core/components/pill-visual.component';
import {
  AdherenceHistoryDto,
  DoseEventDto,
  MedicationDto,
  NotificationDto,
  PersonDto,
  PillPalApiService,
  SafetyCheckResponse,
  VitalReadingDto,
} from '../../core/services/pillpal-api.service';
import { AlarmDiagnostics, OfflineAlarmService } from '../../core/services/offline-alarm.service';

@Component({
  selector: 'app-today-routine',
  standalone: true,
  imports: [CommonModule, FormsModule, IonIcon, PillPalLogoComponent, PillVisualComponent],
  templateUrl: './today-routine.component.html',
})
export class TodayRoutineComponent implements OnChanges {
  @Input({ required: true }) token!: string;
  @Input({ required: true }) personId!: string;
  @Input() personName = 'Parent';
  @Input() currentUserName = '';
  @Input() person: PersonDto | null = null;
  @Input() isReadOnly = false;
  @Input() viewMode: 'home' | 'today' = 'today';
  @Input() seniorMode = false;
  @Input() uiMode: 'adult' | 'elder' | 'child' = 'adult';
  @Input() kidsSection: 'today' | 'stars' = 'today';
  @Input() emergencyContactName = 'Family';
  @Input() emergencyContactPhone = '';
  @Input() lang: LanguageCode = 'en';
  @Input() refreshSeq = 0;
  @Output() personUpdated = new EventEmitter<PersonDto>();
  @Output() statusChanged = new EventEmitter<string>();
  @Output() errorOccurred = new EventEmitter<string>();
  @Output() openGuide = new EventEmitter<void>();
  @Output() openChat = new EventEmitter<void>();
  @Output() openPrescriptions = new EventEmitter<'scan' | 'manual' | void>();
  @Output() openEmergency = new EventEmitter<void>();
  @Output() openToday = new EventEmitter<void>();
  @Output() openRefills = new EventEmitter<void>();
  @Output() openFamily = new EventEmitter<void>();
  @Output() openDoctor = new EventEmitter<void>();
  @Output() openAdd = new EventEmitter<void>();
  @Output() openModePicker = new EventEmitter<void>();

  showAlarmDetails = false;
  takingSlotKey: string | null = null;
  kidsHoldPct = 0;
  private kidsHoldTimer: ReturnType<typeof setInterval> | null = null;
  private kidsHoldDoseId: string | null = null;

  doses: DoseEventDto[] = [];
  medications: MedicationDto[] = [];
  notifications: NotificationDto[] = [];
  loadedOnce = false;
  skipWelcomeHome = false;
  private lastPersonId = '';
  welcomeCareTarget: 'self' | 'elder' = 'self';
  elderProfileName = '';
  savingPersona = false;
  sendingDigest = false;
  acknowledgingId: string | null = null;
  history: AdherenceHistoryDto | null = null;
  vitals: VitalReadingDto[] = [];
  vitalSystolic: number | null = null;
  vitalDiastolic: number | null = null;
  vitalSugar: number | null = null;
  vitalSugarContext: 'fasting' | 'after_meal' | 'random' = 'fasting';
  vitalWeight: number | null = null;
  savingVital = false;
  vitalError: string | null = null;
  safetyInput = '';
  safetyResult: SafetyCheckResponse | null = null;
  burstDoseId: string | null = null;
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
    if (this.personId !== this.lastPersonId) {
      this.lastPersonId = this.personId;
      this.loadedOnce = false;
      this.skipWelcomeHome = false;
      this.welcomeCareTarget = this.person?.senior_mode || this.seniorMode ? 'elder' : 'self';
      const curName = (this.person?.display_name || this.personName || '').trim();
      this.elderProfileName = curName && curName !== 'My Family Routine' ? curName : '';
    }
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

  get activeMedicationsCount(): number {
    return this.medications.filter((m) => m.status === 'active').length;
  }

  get isSeniorView(): boolean {
    return this.uiMode === 'elder' || (this.seniorMode && this.uiMode !== 'child');
  }

  get isKidsView(): boolean {
    return this.uiMode === 'child';
  }

  get showWelcomeHome(): boolean {
    return !this.isSeniorView && !this.isKidsView && this.viewMode === 'home' && !this.skipWelcomeHome;
  }

  async chooseWelcomeTarget(target: 'self' | 'elder'): Promise<void> {
    this.welcomeCareTarget = target;
    if (!this.token || !this.personId || this.isReadOnly || this.savingPersona) return;
    if (target === 'self') {
      if (this.person?.senior_mode) {
        this.savingPersona = true;
        try {
          const updated = await this.api.updatePerson(this.token, this.personId, { senior_mode: false });
          this.personUpdated.emit(updated);
          this.statusChanged.emit(this.t('homeSelfSavedMsg'));
        } catch {
          /* keep responsive */
        } finally {
          this.savingPersona = false;
        }
      }
      return;
    }
    if (!this.person?.senior_mode || this.person?.voice_reminders_enabled === false) {
      this.savingPersona = true;
      try {
        const updated = await this.api.updatePerson(this.token, this.personId, {
          senior_mode: true,
          voice_reminders_enabled: true,
        });
        this.personUpdated.emit(updated);
        this.statusChanged.emit(this.t('homeElderSavedMsg', { name: updated.display_name || this.firstName }));
      } catch {
        /* keep responsive */
      } finally {
        this.savingPersona = false;
      }
    }
  }

  async saveElderProfileName(): Promise<void> {
    const nextName = this.elderProfileName.trim();
    if (!nextName || !this.token || !this.personId || this.isReadOnly || this.savingPersona) return;
    this.savingPersona = true;
    try {
      const updated = await this.api.updatePerson(this.token, this.personId, {
        display_name: nextName,
        senior_mode: true,
        voice_reminders_enabled: true,
      });
      this.personUpdated.emit(updated);
      this.statusChanged.emit(this.t('homeElderSavedMsg', { name: nextName }));
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Could not update profile.');
    } finally {
      this.savingPersona = false;
    }
  }

  t(key: string, params?: Record<string, string | number | null | undefined>): string {
    let text = tr(this.lang, key);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replace(`{${k}}`, String(v ?? ''));
      }
    }
    return text;
  }

  get locale(): string {
    return SPEECH_LOCALES[this.lang] || 'en-US';
  }

  /** Doses grouped by day (today, tomorrow, …) for a compact mobile list. */
  get doseGroups(): Array<{ label: string; items: DoseEventDto[] }> {
    const groups = new Map<string, DoseEventDto[]>();
    const today = new Date();
    const keyOf = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const todayKey = keyOf(today);
    const tomorrowKey = keyOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1));
    const cutoff = Date.now() - 12 * 3600 * 1000;
    for (const d of this.doses) {
      const at = new Date(d.planned_at);
      // Hide yesterday's finished doses; keep anything still needing action.
      if (at.getTime() < cutoff && d.status !== 'pending' && d.status !== 'snoozed') continue;
      const k = keyOf(at);
      const label =
        k === todayKey
          ? this.t('todayLabel')
          : k === tomorrowKey
            ? this.t('tomorrowLabel')
            : at.toLocaleDateString(this.locale, { weekday: 'short', day: 'numeric', month: 'short' });
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label)!.push(d);
    }
    return Array.from(groups.entries())
      .slice(0, 2)
      .map(([label, items]) => ({ label, items }));
  }

  /** Action buttons only for doses that are due now / overdue / within the next hour. */
  isActionable(d: DoseEventDto): boolean {
    if (d.status === 'missed') return true;
    if (d.status !== 'pending' && d.status !== 'snoozed') return false;
    const due = new Date(d.status === 'snoozed' && d.snoozed_until ? d.snoozed_until : d.planned_at).getTime();
    return due <= Date.now() + 60 * 60000;
  }

  get nextDose(): DoseEventDto | null {
    const now = Date.now();
    return (
      this.doses.find(
        (d) => (d.status === 'pending' || d.status === 'snoozed') && new Date(d.snoozed_until || d.planned_at).getTime() >= now - 45 * 60000,
      ) ?? null
    );
  }

  get firstName(): string {
    return (this.personName || 'Family').trim().split(/\s+/)[0];
  }

  get greetingTitle(): string {
    if (this.isReadOnly) return this.t('personDay', { name: this.firstName });
    const hr = new Date().getHours();
    const key = hr < 12 ? 'goodMorning' : hr < 17 ? 'goodAfternoon' : 'goodEvening';
    return `${this.t(key)}, ${this.firstName}`;
  }

  get todayFormatted(): string {
    return new Date().toLocaleDateString(this.locale, { weekday: 'long', day: 'numeric', month: 'long' });
  }

  get todayOnlyDoses(): DoseEventDto[] {
    const now = new Date();
    const k = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
    const today = this.doses.filter((d) => {
      const dt = new Date(d.planned_at);
      return `${dt.getFullYear()}-${dt.getMonth()}-${dt.getDate()}` === k;
    });
    return today.length > 0 ? today : this.doseGroups[0]?.items || [];
  }

  readonly ringCircumference = 213.63; // 2 * pi * 34

  get totalTodayCount(): number {
    return this.todayOnlyDoses.length;
  }

  get takenTodayCount(): number {
    return this.todayOnlyDoses.filter((d) => d.status === 'taken').length;
  }

  get missedTodayCount(): number {
    return this.todayOnlyDoses.filter((d) => d.status === 'missed').length;
  }

  get pendingTodayCount(): number {
    return this.todayOnlyDoses.filter((d) => d.status === 'pending' || d.status === 'snoozed').length;
  }

  get progressPercent(): number {
    if (this.totalTodayCount === 0) return 0;
    return Math.round((this.takenTodayCount / this.totalTodayCount) * 100);
  }

  get streakDays(): number {
    const events = this.history?.events;
    if (!events || events.length === 0) return 0;

    const nowMs = Date.now();
    const byDay = new Map<string, { taken: number; missedOrPendingPast: number }>();
    const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    for (const ev of events) {
      const dt = new Date(ev.planned_at);
      const k = keyOf(dt);
      const entry = byDay.get(k) || { taken: 0, missedOrPendingPast: 0 };
      if (ev.status === 'taken') {
        entry.taken += 1;
      } else if (ev.status === 'missed' || ev.status === 'skipped' || (dt.getTime() < nowMs && (ev.status === 'pending' || ev.status === 'snoozed'))) {
        entry.missedOrPendingPast += 1;
      }
      byDay.set(k, entry);
    }

    const cursor = new Date();
    const todayRec = byDay.get(keyOf(cursor));
    let streak = 0;
    const todayComplete =
      this.totalTodayCount > 0 && this.takenTodayCount === this.totalTodayCount && (!todayRec || todayRec.missedOrPendingPast === 0);
    if (todayComplete) {
      streak = 1;
    }

    for (let i = 1; i <= 30; i++) {
      const d = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - i);
      const rec = byDay.get(keyOf(d));
      if (!rec) break;
      if (rec.taken > 0 && rec.missedOrPendingPast === 0) {
        streak += 1;
      } else {
        break;
      }
    }
    return streak;
  }

  get ringDashOffset(): number {
    return this.ringCircumference * (1 - this.progressPercent / 100);
  }

  get daySlotStats(): Array<{ key: string; label: string; icon: string; tone: 'morning' | 'noon' | 'night'; total: number; taken: number; pct: number }> {
    const defs: Array<{ key: string; label: string; icon: string; tone: 'morning' | 'noon' | 'night'; match: (h: number) => boolean }> = [
      { key: 'morning', label: this.t('morning'), icon: 'partly-sunny-outline', tone: 'morning', match: (h) => h < 12 },
      { key: 'noon', label: this.t('noon'), icon: 'sunny-outline', tone: 'noon', match: (h) => h >= 12 && h < 17 },
      { key: 'night', label: this.t('night'), icon: 'moon-outline', tone: 'night', match: (h) => h >= 17 },
    ];
    return defs.map((slot) => {
      const items = this.todayOnlyDoses.filter((d) => slot.match(new Date(d.planned_at).getHours()));
      const total = items.length;
      const taken = items.filter((d) => d.status === 'taken').length;
      const pct = total > 0 ? Math.round((taken / total) * 100) : 0;
      return { key: slot.key, label: slot.label, icon: slot.icon, tone: slot.tone, total, taken, pct };
    });
  }

  get daySlotGroups(): Array<{
    key: 'morning' | 'noon' | 'night';
    label: string;
    icon: string;
    tone: 'morning' | 'noon' | 'night';
    items: DoseEventDto[];
    actionableItems: DoseEventDto[];
    takenCount: number;
    allDone: boolean;
    nextTimeLabel: string;
  }> {
    const defs: Array<{ key: 'morning' | 'noon' | 'night'; label: string; icon: string; match: (h: number) => boolean }> = [
      { key: 'morning', label: this.t('morning'), icon: 'partly-sunny-outline', match: (h) => h < 12 },
      { key: 'noon', label: this.t('noon'), icon: 'sunny-outline', match: (h) => h >= 12 && h < 17 },
      { key: 'night', label: this.t('night'), icon: 'moon-outline', match: (h) => h >= 17 },
    ];
    return defs
      .map((slot) => {
        const items = this.todayOnlyDoses.filter((d) => slot.match(new Date(d.planned_at).getHours()));
        const actionableItems = !this.isReadOnly ? items.filter((d) => this.isActionable(d)) : [];
        const takenCount = items.filter((d) => d.status === 'taken').length;
        const firstDt = items[0] ? new Date(items[0].snoozed_until || items[0].planned_at) : null;
        return {
          key: slot.key,
          label: slot.label,
          icon: slot.icon,
          tone: slot.key,
          items,
          actionableItems,
          takenCount,
          allDone: items.length > 0 && takenCount === items.length,
          nextTimeLabel: firstDt ? firstDt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '',
        };
      })
      .filter((g) => g.items.length > 0);
  }

  get upcomingLaterGroups(): Array<{ label: string; items: DoseEventDto[] }> {
    if (this.todayOnlyDoses.length === 0) return [];
    const todayIds = new Set(this.todayOnlyDoses.map((d) => d.id));
    return this.doseGroups.filter((g) => g.items.some((i) => !todayIds.has(i.id)));
  }

  medForDose(d: DoseEventDto): MedicationDto | undefined {
    return this.medications.find((m) => m.id === d.medication_id);
  }

  doseUnitsFor(d: DoseEventDto): number {
    const u = this.medForDose(d)?.dose_units_per_intake;
    return u && u > 0 ? Math.min(5, Math.max(1, Math.round(u))) : 1;
  }

  doseDots(d: DoseEventDto): number[] {
    return Array.from({ length: this.doseUnitsFor(d) }, (_, i) => i);
  }

  doseFormEmoji(d: DoseEventDto): string {
    const f = (this.medForDose(d)?.form || '').toLowerCase();
    if (f.includes('cap')) return '🧪';
    if (f.includes('syrup') || f.includes('liq')) return '🧴';
    if (f.includes('drop')) return '💧';
    if (f.includes('inj')) return '💉';
    if (f.includes('inhal')) return '🌬️';
    return '💊';
  }

  doseFormKey(d: DoseEventDto): string {
    return this.medForDose(d)?.form || 'tablet';
  }

  pillDescription(d: DoseEventDto): string {
    const units = this.doseUnitsFor(d);
    const formKey = `form_${this.doseFormKey(d)}`;
    const formWord = this.t(formKey);
    const colorKey = d.pill_color ? `color_${d.pill_color.toLowerCase()}` : '';
    const colorWord = colorKey ? this.t(colorKey) : '';
    const colorSeg = colorWord && colorWord !== colorKey ? `${colorWord.toLowerCase()} ` : '';
    return `${units} ${colorSeg}${formWord.toLowerCase()}`.trim();
  }

  get seniorNextUpcoming(): DoseEventDto | null {
    const cur = this.seniorTargetDose;
    return this.todayOnlyDoses.find((d) => d.id !== cur?.id && (d.status === 'pending' || d.status === 'snoozed')) ?? null;
  }

  get kidsWeekStars(): Array<{ label: string; earned: boolean }> {
    const now = new Date();
    const events = this.history?.events || [];
    const byDay = new Map<string, { taken: number; missed: number }>();
    const keyOf = (dt: Date) => `${dt.getFullYear()}-${dt.getMonth()}-${dt.getDate()}`;

    for (const ev of events) {
      const dt = new Date(ev.planned_at);
      const k = keyOf(dt);
      const rec = byDay.get(k) || { taken: 0, missed: 0 };
      if (ev.status === 'taken') rec.taken += 1;
      else if (ev.status === 'missed' || ev.status === 'skipped') rec.missed += 1;
      byDay.set(k, rec);
    }

    const todayK = keyOf(now);
    const todayTakenAll = this.totalTodayCount > 0 && this.takenTodayCount === this.totalTodayCount;
    const out: Array<{ label: string; earned: boolean }> = [];
    for (let i = 6; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const k = keyOf(dt);
      const rec = byDay.get(k);
      const letter = dt.toLocaleDateString(this.locale, { weekday: 'narrow' });
      const earned = k === todayK ? todayTakenAll : Boolean(rec && rec.taken > 0 && rec.missed === 0);
      out.push({ label: letter, earned });
    }
    return out;
  }

  get kidsStarsEarnedCount(): number {
    return this.kidsWeekStars.filter((s) => s.earned).length;
  }

  onKidsHoldStart(dose: DoseEventDto): void {
    if (this.isReadOnly || !this.isActionable(dose)) return;
    this.clearKidsHold();
    this.kidsHoldDoseId = dose.id;
    this.kidsHoldPct = 10;
    const started = Date.now();
    this.kidsHoldTimer = setInterval(() => {
      const elapsed = Date.now() - started;
      this.kidsHoldPct = Math.min(100, Math.round((elapsed / 900) * 100));
      if (elapsed >= 900) {
        const id = this.kidsHoldDoseId;
        this.clearKidsHold();
        if (id) {
          void this.act(id, 'taken', true);
        }
      }
    }, 45);
  }

  onKidsHoldEnd(): void {
    if (this.kidsHoldDoseId && this.kidsHoldPct < 100) {
      this.statusChanged.emit(this.t('kidsParentModeMsg'));
    }
    this.clearKidsHold();
  }

  private clearKidsHold(): void {
    if (this.kidsHoldTimer) {
      clearInterval(this.kidsHoldTimer);
      this.kidsHoldTimer = null;
    }
    this.kidsHoldDoseId = null;
    this.kidsHoldPct = 0;
  }

  get nextDueTimeLabel(): string {
    const nd = this.nextDose;
    if (!nd) return '';
    return new Date(nd.snoozed_until || nd.planned_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  get latestMissedDose(): DoseEventDto | null {
    return this.todayOnlyDoses.find((d) => d.status === 'missed') ?? this.doses.find((d) => d.status === 'missed') ?? null;
  }

  isOverdue(d: DoseEventDto): boolean {
    if (d.status === 'missed') return true;
    if (d.status !== 'pending' && d.status !== 'snoozed') return false;
    const dueMs = new Date(d.status === 'snoozed' && d.snoozed_until ? d.snoozed_until : d.planned_at).getTime();
    return Number.isFinite(dueMs) && dueMs < Date.now() - 15 * 60000;
  }

  get overdueTodayCount(): number {
    return this.todayOnlyDoses.filter((d) => this.isOverdue(d)).length;
  }

  get consecutiveMissedCount(): number {
    const now = Date.now();
    const dayAgo = now - 24 * 3600 * 1000;
    const recent = this.doses
      .filter((d) => {
        const ts = new Date(d.planned_at).getTime();
        return ts >= dayAgo && ts <= now;
      })
      .sort((a, b) => new Date(b.planned_at).getTime() - new Date(a.planned_at).getTime());

    let streak = 0;
    for (const d of recent) {
      if (this.isOverdue(d)) streak++;
      else if (d.status === 'taken' || d.status === 'skipped') break;
    }
    return streak;
  }

  get personAlerts(): NotificationDto[] {
    return this.notifications.filter((n) => n.person_id === this.personId || !n.person_id);
  }

  get seniorTargetDose(): DoseEventDto | null {
    const todayMissed = this.todayOnlyDoses.find((d) => d.status === 'missed');
    if (todayMissed) return todayMissed;
    const todayActionable = this.todayOnlyDoses.find((d) => this.isActionable(d));
    if (todayActionable) return todayActionable;
    const todayPending = this.todayOnlyDoses.find((d) => d.status === 'pending' || d.status === 'snoozed');
    return todayPending ?? null;
  }

  isTargetDoseToday(d: DoseEventDto): boolean {
    const now = new Date();
    const dt = new Date(d.snoozed_until || d.planned_at);
    return dt.getFullYear() === now.getFullYear() && dt.getMonth() === now.getMonth() && dt.getDate() === now.getDate();
  }

  get seniorVoiceLabel(): string {
    const langOpt = LANGUAGES.find((l) => l.code === this.lang);
    return this.t('playVoiceBtn', { lang: langOpt?.label.split(' ')[0] || 'English' });
  }

  isDueNow(d: DoseEventDto): boolean {
    if (d.status === 'snoozed') return true;
    if (d.status !== 'pending') return false;
    const due = new Date(d.planned_at).getTime();
    return due <= Date.now() + 45 * 60000;
  }

  slotLabel(d: DoseEventDto): string {
    const h = new Date(d.planned_at).getHours();
    if (h < 12) return this.t('morning');
    if (h < 17) return this.t('noon');
    return this.t('night');
  }

  slotIcon(d: DoseEventDto): string {
    const h = new Date(d.planned_at).getHours();
    if (h < 12) return 'partly-sunny-outline';
    if (h < 17) return 'sunny-outline';
    return 'moon-outline';
  }

  slotTone(d: DoseEventDto): 'morning' | 'noon' | 'night' {
    const h = new Date(d.planned_at).getHours();
    if (h < 12) return 'morning';
    if (h < 17) return 'noon';
    return 'night';
  }

  doseRowStatus(d: DoseEventDto): { label: string; cls: string } {
    if (d.status === 'taken') {
      if (this.isReadOnly && d.acted_at) {
        const tm = new Date(d.acted_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        return { label: `${this.t('taken')} ${tm}`, cls: 'taken' };
      }
      return { label: this.t('taken'), cls: 'taken' };
    }
    if (d.status === 'missed') return { label: this.t('status_missed'), cls: 'missed' };
    if (d.status === 'skipped') return { label: this.t('status_skipped'), cls: 'later' };
    if (d.status === 'snoozed') return { label: this.t('status_snoozed'), cls: 'due' };
    if (this.isDueNow(d)) return { label: this.t('status_pending'), cls: 'due' };
    return { label: this.t('status_pending'), cls: 'later' };
  }

  async sendCareReminder(): Promise<void> {
    await this.syncAlerts();
    this.statusChanged.emit(this.t('reminderNudgeMsg', { name: this.firstName }));
  }

  callCarePatient(): void {
    this.statusChanged.emit(this.t('callPatientMsg', { name: this.firstName }));
  }

  alertMeta(category: string): { icon: string; label: string; tone: 'teal' | 'warn' | 'bad' } {
    switch ((category || '').toLowerCase()) {
      case 'refill_low':
        return { icon: 'medkit-outline', label: this.t('alertCat_refill'), tone: 'warn' };
      case 'missed_dose_digest':
        return { icon: 'people-outline', label: this.t('alertCat_digest'), tone: 'bad' };
      case 'missed_dose':
      case 'missed_dose_caregiver':
        return { icon: 'alert-circle-outline', label: this.t('alertCat_missed'), tone: 'bad' };
      case 'dose_reminder':
        return { icon: 'alarm-outline', label: this.t('alertCat_reminder'), tone: 'teal' };
      default:
        return { icon: 'notifications-outline', label: this.t('alertCat_alert'), tone: 'teal' };
    }
  }

  formatAlertMessage(msg: string): string {
    const raw = (msg || '').trim();
    const doseMatch = raw.match(/^Time for your (.+?) medicines\.?$/i);
    if (doseMatch) {
      return this.t('alertDoseReminderMsg', { time: doseMatch[1] });
    }
    const refillMatch = raw.match(/^Refill check:\s*a medicine in (.+?)'s routine runs out in (\d+) day\(s\)\.?$/i);
    if (refillMatch) {
      return this.t('alertRefillMsg', { name: refillMatch[1], days: refillMatch[2] });
    }
    const consecMatch = raw.match(/^Family digest:\s*(.+?) has missed (\d+) consecutive/i);
    if (consecMatch) {
      return this.t('digestConsecMsg', { name: consecMatch[1], count: consecMatch[2] });
    }
    const unloggedMatch = raw.match(/^Family digest:\s*(.+?) has (\d+) unlogged/i);
    if (unloggedMatch) {
      return this.t('digestUnloggedMsg', { name: unloggedMatch[1], count: unloggedMatch[2] });
    }
    if (/^Missed dose/i.test(raw)) {
      return this.t('alertMissedDoseMsg', { name: this.firstName });
    }
    return raw;
  }

  async sendDigestNow(): Promise<void> {
    if (!this.token || !this.personId || this.sendingDigest) return;
    this.sendingDigest = true;
    try {
      await this.api.sendCaregiverDigest(this.token, this.personId);
      await this.refresh();
      this.statusChanged.emit(this.t('digestSentMsg', { name: this.firstName }));
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Could not send family digest.');
    } finally {
      this.sendingDigest = false;
    }
  }

  async acknowledgeAlert(notificationId: string): Promise<void> {
    if (!this.token || this.acknowledgingId) return;
    this.acknowledgingId = notificationId;
    try {
      const updated = await this.api.acknowledgeNotification(
        this.token,
        notificationId,
        this.currentUserName || 'Caregiver',
      );
      this.notifications = this.notifications.map((n) => (n.id === notificationId ? { ...n, ...updated } : n));
      this.statusChanged.emit(this.t('alertAckedToast'));
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Could not acknowledge alert.');
    } finally {
      this.acknowledgingId = null;
    }
  }

  async shareDigestWhatsApp(): Promise<void> {
    const overdue = this.todayOnlyDoses.filter((d) => this.isOverdue(d));
    const lines = [
      `⚠️ PillPal Family Check-In · ${this.personName}`,
      overdue.length > 0
        ? this.t('digestUnloggedMsg', { name: this.personName, count: overdue.length })
        : this.t('dosesTakenOf', { taken: this.takenTodayCount, total: this.totalTodayCount }),
    ];
    for (const d of overdue.slice(0, 4)) {
      const tm = new Date(d.planned_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      lines.push(`• ${tm}: ${d.drug_name_as_written || 'Medicine'} ${d.strength || ''}`.trim());
    }
    const url = `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
    if (Capacitor.isNativePlatform()) {
      await Browser.open({ url }).catch(() => window.open(url, '_blank'));
    } else {
      window.open(url, '_blank');
    }
  }

  platformLabel(platform: string): string {
    const p = (platform || 'web').toLowerCase();
    const k = 'platform_' + p;
    const translated = tr(this.lang, k);
    return translated === k ? platform : translated;
  }

  safetyCategoryLabel(category: string): string {
    const c = (category || 'informational').toLowerCase();
    const k = 'safetyCat_' + c;
    const translated = tr(this.lang, k);
    if (translated !== k) return translated;
    return (category || 'Notice').replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
  }

  formatSafetyMessage(res: SafetyCheckResponse): string {
    const c = (res.category || '').toLowerCase();
    const k = 'safetyMsg_' + c;
    const translated = tr(this.lang, k);
    return translated !== k ? translated : res.message;
  }

  get isNative(): boolean {
    return this.alarmDiagnostics.platform === 'android' || this.alarmDiagnostics.platform === 'ios';
  }

  get notificationsBlocked(): boolean {
    return this.isNative && this.alarmDiagnostics.permissionStatus !== 'granted';
  }

  get batteryRestricted(): boolean {
    return this.alarmDiagnostics.platform === 'android' && this.alarmDiagnostics.batteryUnrestricted === false;
  }

  get nextAlarmLabel(): string {
    const at = this.alarmDiagnostics.nextAt;
    if (!at) return '';
    const d = new Date(at);
    const today = new Date();
    const sameDay = d.toDateString() === today.toDateString();
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).toDateString() === d.toDateString();
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return sameDay
      ? `${this.t('todayLabel')} ${time}`
      : tomorrow
        ? `${this.t('tomorrowLabel')} ${time}`
        : `${d.toLocaleDateString(this.locale, { weekday: 'short', day: 'numeric', month: 'short' })} ${time}`;
  }

  /** Doses exist but nothing is armed on the phone — the reminder would silently not ring. */
  get alarmsMissing(): boolean {
    const hasFuture = this.doses.some((d) => (d.status === 'pending' || d.status === 'snoozed') && new Date(d.snoozed_until || d.planned_at).getTime() > Date.now());
    return this.isNative && hasFuture && this.alarmDiagnostics.scheduledCount === 0;
  }

  async fixBattery(): Promise<void> {
    await this.alarms.openBatterySettings();
  }

  async ringTest(): Promise<void> {
    const sampleMed = this.nextDose
      ? `${this.nextDose.drug_name_as_written || 'Medicine'} ${this.nextDose.strength || ''}`.trim()
      : 'Metformin 500 mg';
    this.statusChanged.emit(await this.alarms.scheduleTestInOneMinute(this.personName, this.lang, sampleMed));
  }

  async resyncAlarms(): Promise<void> {
    await this.api.syncAllAlarms(this.token).catch((err) => {
      this.alarms.lastSyncError = `Could not refresh reminders: ${(err as Error)?.message || 'offline'}`;
    });
    this.alarmDiagnostics = await this.alarms.getDiagnostics();
  }

  get exactAlarmsBlocked(): boolean {
    return this.alarmDiagnostics.platform === 'android' && this.alarmDiagnostics.exactAlarmStatus === 'denied';
  }

  get fullScreenIntentBlocked(): boolean {
    return this.alarmDiagnostics.platform === 'android' && this.alarmDiagnostics.fullScreenIntentStatus === 'denied';
  }

  get hasAlarmWarning(): boolean {
    return (
      this.notificationsBlocked ||
      this.exactAlarmsBlocked ||
      this.fullScreenIntentBlocked ||
      this.batteryRestricted ||
      this.alarmsMissing ||
      Boolean(this.alarmDiagnostics.lastError)
    );
  }

  foodLabel(f: string | undefined): string {
    switch (f) {
      case 'before_food':
      case 'empty_stomach':
        return this.t('beforeFoodOpt');
      case 'after_food':
        return this.t('afterFoodOpt');
      case 'with_food':
        return this.t('withFoodOpt');
      default:
        return '';
    }
  }

  async enableNotifications(): Promise<void> {
    const msg = await this.alarms.sendPrivacySafeTestAlarm('test');
    await this.api.syncAllAlarms(this.token).catch(() => 0);
    this.alarmDiagnostics = await this.alarms.getDiagnostics();
    this.statusChanged.emit(msg);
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
      const [d, meds, notifs, diag, hist, vits] = await Promise.all([
        this.api.listDoses(this.token, this.personId),
        this.api.listMedications(this.token, this.personId).catch(() => [] as MedicationDto[]),
        this.api.listNotifications(this.token),
        this.alarms.getDiagnostics(),
        this.api.getHistory(this.token, this.personId).catch(() => null),
        this.api.listVitals(this.token, this.personId).catch(() => [] as VitalReadingDto[]),
      ]);
      this.doses = d;
      this.medications = meds;
      this.notifications = notifs;
      this.alarmDiagnostics = diag;
      this.history = hist;
      this.vitals = vits;
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Failed to load daily schedule.');
    } finally {
      this.loadedOnce = true;
    }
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

  get latestVital(): VitalReadingDto | null {
    return this.vitals[0] ?? null;
  }

  async logVitalReading(): Promise<void> {
    if (!this.token || !this.personId || this.isReadOnly) return;
    this.vitalError = null;
    if (!this.vitalSystolic && !this.vitalDiastolic && !this.vitalSugar && !this.vitalWeight) {
      this.vitalError = this.t('vitalsNeedOneErr');
      return;
    }
    this.savingVital = true;
    try {
      await this.api.addVital(this.token, this.personId, {
        systolic: this.vitalSystolic ? Math.round(Number(this.vitalSystolic)) : null,
        diastolic: this.vitalDiastolic ? Math.round(Number(this.vitalDiastolic)) : null,
        blood_sugar_mg_dl: this.vitalSugar ? Math.round(Number(this.vitalSugar)) : null,
        sugar_context: this.vitalSugar ? this.vitalSugarContext : null,
        weight_kg: this.vitalWeight ? Number(this.vitalWeight) : null,
      });
      this.vitalSystolic = null;
      this.vitalDiastolic = null;
      this.vitalSugar = null;
      this.vitalWeight = null;
      this.vitals = await this.api.listVitals(this.token, this.personId).catch(() => this.vitals);
      this.statusChanged.emit(this.t('vitalsSavedMsg'));
    } catch (err: unknown) {
      this.vitalError = (err as { error?: { detail?: string } })?.error?.detail || 'Could not save vital reading.';
    } finally {
      this.savingVital = false;
    }
  }

  async shareTodayWhatsApp(): Promise<void> {
    const lines = [
      `PillPal · ${this.personName} (${this.todayFormatted})`,
      `${this.t('dosesTakenOf', { taken: this.takenTodayCount, total: this.totalTodayCount })} (${this.progressPercent}%)`,
    ];
    if (this.streakDays > 0) {
      lines.push(`🔥 ${this.t('streakDaysPill', { days: this.streakDays })}`);
    }
    if (this.missedTodayCount > 0) {
      lines.push(`⚠️ ${this.t('missedCountLabel', { count: this.missedTodayCount })}`);
    }
    const next = this.nextDose;
    if (next) {
      const tm = new Date(next.snoozed_until || next.planned_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      lines.push(`⏰ ${this.t('nextDoseLabel')}: ${next.drug_name_as_written || ''} ${next.strength || ''} at ${tm}`.trim());
    }
    const url = `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
    if (Capacitor.isNativePlatform()) {
      await Browser.open({ url }).catch(() => window.open(url, '_blank'));
    } else {
      window.open(url, '_blank');
    }
  }

  async act(doseId: string, action: 'taken' | 'snooze' | 'skip', fromKidsLock = false): Promise<void> {
    try {
      if (action === 'taken') {
        this.burstDoseId = doseId;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(25);
        }
        await new Promise((r) => setTimeout(r, 320));
      }
      const match = this.doses.find((d) => d.id === doseId);
      const label = match ? `${match.drug_name_as_written || ''} ${match.strength || ''}`.trim() : 'Medicine dose';
      await this.api.actOnDose(this.token, doseId, action, 15, this.personId, label);
      await this.refresh();
      this.statusChanged.emit(fromKidsLock ? this.t('kidsParentUnlockedToast') : this.t('doseMarkedMsg'));
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Could not update dose.');
    } finally {
      if (this.burstDoseId === doseId) this.burstDoseId = null;
    }
  }

  async takeSlotAll(slotKey: string, items: DoseEventDto[]): Promise<void> {
    if (this.isReadOnly || this.takingSlotKey) return;
    const actionable = items.filter((d) => this.isActionable(d));
    if (actionable.length === 0) return;
    this.takingSlotKey = slotKey;
    try {
      for (const d of actionable) {
        const label = `${d.drug_name_as_written || ''} ${d.strength || ''}`.trim() || 'Medicine dose';
        await this.api.actOnDose(this.token, d.id, 'taken', 15, this.personId, label);
      }
      await this.refresh();
      this.statusChanged.emit(this.t('doseMarkedMsg'));
    } catch (err: unknown) {
      this.errorOccurred.emit((err as { error?: { detail?: string } })?.error?.detail || 'Could not update doses.');
    } finally {
      this.takingSlotKey = null;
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

  async openFullScreenIntentSettings(): Promise<void> {
    await this.alarms.openFullScreenIntentSettings();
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
