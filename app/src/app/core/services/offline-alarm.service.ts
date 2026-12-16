import { Injectable } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotificationSchema, LocalNotifications } from '@capacitor/local-notifications';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { BehaviorSubject } from 'rxjs';
import { buildDoseSpeech, buildSampleSpeech, LanguageCode, SPEECH_LOCALES } from '../i18n/translations';

export interface AlarmDiagnostics {
  platform: string;
  permissionStatus: string;
  exactAlarmStatus: 'granted' | 'denied' | 'not_required' | 'unknown';
  fullScreenIntentStatus?: 'granted' | 'denied';
  iosCapLimit: number;
  rollingWindowLimit: number;
  scheduledCount: number;
  /** Next reminder actually armed on this phone (ms since epoch), 0 if none. */
  nextAt?: number;
  /** Android: is PillPal exempt from battery optimisation? */
  batteryUnrestricted?: boolean;
  manufacturer?: string;
  lastError?: string;
}

interface PillAlarmStatus {
  count: number;
  nextAt: number;
  exactAllowed: boolean;
  notificationsEnabled: boolean;
  fullScreenIntentAllowed?: boolean;
  batteryUnrestricted: boolean;
  lastFiredAt: number;
  lastError?: string;
  manufacturer?: string;
  scheduled?: number;
}

export interface DoseSpeechSlot {
  at: Date;
  title: string;
  body: string;
  speechText: string;
  speechLocale: string;
  fallbackSpeech: string;
  speakEnabled: boolean;
  doseIds?: string[];
}

export interface PendingNativeAlarmAction {
  doseIds: string[];
  action: 'taken' | 'snooze';
  actedAt: number;
}

export interface ActiveWebAlarm {
  title: string;
  body: string;
  speechText: string;
  speechLocale: string;
  fallbackSpeech: string;
  doseIds: string[];
}

export interface RefillAlertCandidate {
  medId: string;
  personName: string;
  drugName: string;
  strength?: string | null;
  form?: string | null;
  quantityRemaining: number;
  doseUnitsPerIntake: number;
  daysUntilRefill?: number | null;
  endDate?: string | null;
}

/** Native Android exact-alarm plugin (AlarmManager.setAlarmClock) — see android/.../PillAlarmPlugin.java */
interface PillAlarmPlugin {
  schedule(opts: {
    alarms: Array<{
      id: number;
      at: number;
      title: string;
      body: string;
      speechText: string;
      speechLocale: string;
      fallbackSpeech: string;
      speakEnabled: boolean;
      doseIdsJson?: string;
    }>;
  }): Promise<PillAlarmStatus>;
  scheduleTest(opts: { seconds: number; speechText?: string; speechLocale?: string; fallbackSpeech?: string }): Promise<PillAlarmStatus>;
  consumePendingActions(): Promise<{ actions: PendingNativeAlarmAction[] }>;
  cancelAll(): Promise<PillAlarmStatus>;
  getStatus(): Promise<PillAlarmStatus>;
  openBatterySettings(): Promise<void>;
  openFullScreenIntentSettings(): Promise<void>;
  openAppSettings(): Promise<void>;
  addListener(eventName: 'alarmAction', listenerFunc: (info: { action?: string }) => void): Promise<{ remove: () => Promise<void> }>;
}

const PillAlarm = registerPlugin<PillAlarmPlugin>('PillAlarm');

@Injectable({ providedIn: 'root' })
export class OfflineAlarmService {
  readonly iosCapLimit = 64;
  readonly rollingWindowLimit = 60;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private speechGeneration = 0;

  async getDiagnostics(): Promise<AlarmDiagnostics> {
    const platform = Capacitor.getPlatform();
    if (!Capacitor.isNativePlatform()) {
      const perm = typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported';
      return {
        platform: 'web',
        permissionStatus: perm,
        exactAlarmStatus: 'not_required',
        iosCapLimit: this.iosCapLimit,
        rollingWindowLimit: this.rollingWindowLimit,
        scheduledCount: 0,
      };
    }

    const perm = await LocalNotifications.checkPermissions();
    let exactStatus: AlarmDiagnostics['exactAlarmStatus'] = 'not_required';
    if (platform === 'android') {
      try {
        const res = await LocalNotifications.checkExactNotificationSetting();
        exactStatus = res.exact_alarm === 'granted' ? 'granted' : 'denied';
      } catch {
        exactStatus = 'unknown';
      }
    }
    if (platform === 'android' && this.nativeAlarmAvailable()) {
      try {
        const st = await PillAlarm.getStatus();
        return {
          platform,
          permissionStatus: st.notificationsEnabled ? 'granted' : 'denied',
          exactAlarmStatus: st.exactAllowed ? 'granted' : 'denied',
          fullScreenIntentStatus: st.fullScreenIntentAllowed === false ? 'denied' : 'granted',
          iosCapLimit: this.iosCapLimit,
          rollingWindowLimit: this.rollingWindowLimit,
          scheduledCount: st.count,
          nextAt: st.nextAt,
          batteryUnrestricted: st.batteryUnrestricted,
          manufacturer: st.manufacturer,
          lastError: st.lastError || this.lastSyncError || undefined,
        };
      } catch {
        // fall through to the plugin-agnostic diagnostics below
      }
    }
    const pending = await LocalNotifications.getPending();
    const doseTimes = pending.notifications
      .filter((n) => n.id >= 2000 && n.id < 3999)
      .map((n) => (n.schedule?.at ? new Date(n.schedule.at).getTime() : 0))
      .filter((t) => t > Date.now())
      .sort((a, b) => a - b);
    return {
      platform,
      permissionStatus: perm.display,
      exactAlarmStatus: exactStatus,
      iosCapLimit: this.iosCapLimit,
      rollingWindowLimit: this.rollingWindowLimit,
      scheduledCount: doseTimes.length,
      nextAt: doseTimes[0] || 0,
      lastError: this.lastSyncError || undefined,
    };
  }

  /** Last error while rebuilding alarms (shown on the Today screen). */
  lastSyncError: string | null = null;

  private nativeAlarmAvailable(): boolean {
    return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('PillAlarm');
  }

  async openBatterySettings(): Promise<void> {
    if (this.nativeAlarmAvailable()) await PillAlarm.openBatterySettings();
  }

  async openFullScreenIntentSettings(): Promise<void> {
    if (this.nativeAlarmAvailable()) await PillAlarm.openFullScreenIntentSettings();
  }

  /** Real end-to-end test: arms a native lock-screen alarm/notification 10 s from now (or opens ringing UI on web). */
  async scheduleTestInOneMinute(personName = 'Family', lang: LanguageCode = 'en', medLabel = 'Metformin 500 mg'): Promise<string> {
    const speechText = buildDoseSpeech(lang, personName, medLabel);
    const fallbackSpeech = buildDoseSpeech('en', personName, medLabel);
    const speechLocale = SPEECH_LOCALES[lang] || 'en-US';
    if (this.nativeAlarmAvailable()) {
      const perm = await LocalNotifications.requestPermissions();
      if (perm.display !== 'granted') return 'Notifications are blocked for PillPal. Turn them on in phone Settings → Apps → PillPal → Notifications.';
      await PillAlarm.scheduleTest({ seconds: 10, speechText, speechLocale, fallbackSpeech });
      return `Lock-screen alarm set for 10 seconds from now (${medLabel}). Lock your phone now to see Taken & Snooze ring at full volume!`;
    }
    if (Capacitor.isNativePlatform()) {
      const perm = await LocalNotifications.requestPermissions();
      if (perm.display !== 'granted') return 'Notifications are blocked for PillPal. Turn them on in iPhone Settings → PillPal → Notifications.';
      await this.ensureChannel();
      await this.ensureDoseActionTypes();
      await LocalNotifications.schedule({
        notifications: [
          {
            id: 1001,
            title: `PillPal · ${medLabel}`,
            body: speechText,
            channelId: this.channelId,
            actionTypeId: this.doseActionTypeId,
            extra: {
              speechText,
              speechLocale,
              fallbackSpeech,
              speakEnabled: true,
              doseIds: [],
            },
            schedule: { at: new Date(Date.now() + 10000), allowWhileIdle: true },
          },
        ],
      });
      return `Lock-screen notification set for 10 seconds from now (${medLabel}). Lock your phone to see Taken & Snooze 15m!`;
    }
    this.triggerWebAlarm({
      title: `PillPal · ${medLabel}`,
      body: speechText,
      speechText,
      speechLocale,
      fallbackSpeech,
      doseIds: [],
    });
    return `Ringing test alarm launched (${medLabel}). Tap Taken ✓ or Snooze 15m.`;
  }

  async consumePendingNativeActions(): Promise<PendingNativeAlarmAction[]> {
    if (this.nativeAlarmAvailable()) {
      try {
        const res = await PillAlarm.consumePendingActions();
        return Array.isArray(res?.actions) ? res.actions : [];
      } catch {
        return [];
      }
    }
    if (Capacitor.isNativePlatform() && typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(this.iosPendingActionsKey);
        if (!raw) return [];
        localStorage.removeItem(this.iosPendingActionsKey);
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [];
  }

  async onNativeAlarmAction(cb: () => void): Promise<() => void> {
    if (this.nativeAlarmAvailable()) {
      try {
        const handle = await PillAlarm.addListener('alarmAction', () => cb());
        return () => void handle.remove().catch(() => undefined);
      } catch {
        return () => undefined;
      }
    }
    if (Capacitor.isNativePlatform()) {
      this.localActionListeners.add(cb);
      return () => {
        this.localActionListeners.delete(cb);
      };
    }
    return () => undefined;
  }

  async openExactAlarmSettings(): Promise<void> {
    if (Capacitor.getPlatform() === 'android') {
      await LocalNotifications.changeExactNotificationSetting();
    }
  }

  /** Android notification channel used for all dose reminders (high importance = heads-up + spoken voice). */
  readonly channelId = 'pillpal_dose_voice_v2';
  /** Separate quieter notification channel for low-stock / refill alerts. */
  readonly refillChannelId = 'pillpal_refill_alert_v1';
  /** Notification id ranges owned by PillPal reminders (cancelled and rebuilt on every sync). */
  private readonly doseActionTypeId = 'PILLPAL_DOSE_ACTIONS';
  private readonly iosPendingActionsKey = 'pillpal_ios_pending_actions_v1';
  private readonly doseIdBase = 2000;
  private readonly keepAliveId = 3999;
  private readonly refillIdBase = 4500;
  private readonly refillIdMax = 4549;
  private channelReady = false;
  private refillChannelReady = false;
  private actionTypesReady = false;
  private localActionListeners = new Set<() => void>();
  private syncChain: Promise<unknown> = Promise.resolve();
  private webTimers: ReturnType<typeof setTimeout>[] = [];
  private webLoopTimer: ReturnType<typeof setInterval> | null = null;
  readonly activeWebAlarm$ = new BehaviorSubject<ActiveWebAlarm | null>(null);

  constructor() {
    if (Capacitor.isNativePlatform() && !this.nativeAlarmAvailable()) {
      void this.ensureDoseActionTypes();
      void LocalNotifications.addListener('localNotificationReceived', (n) => {
        const extra = (n.extra || {}) as Partial<DoseSpeechSlot>;
        if (extra.speakEnabled !== false && extra.speechText) {
          void this.speakText(extra.speechText, (localStorage.getItem('pillpal_lang') as LanguageCode) || 'en', extra.fallbackSpeech || extra.speechText);
        }
      });
      void LocalNotifications.addListener('localNotificationActionPerformed', (act) => {
        const extra = (act.notification.extra || {}) as Partial<DoseSpeechSlot>;
        if (act.actionId === 'taken' || act.actionId === 'snooze') {
          const doseIds = Array.isArray(extra.doseIds) ? extra.doseIds : [];
          if (doseIds.length > 0 && typeof localStorage !== 'undefined') {
            try {
              const raw = localStorage.getItem(this.iosPendingActionsKey);
              const queue = raw ? (JSON.parse(raw) as PendingNativeAlarmAction[]) : [];
              queue.push({ doseIds, action: act.actionId, actedAt: Date.now() });
              localStorage.setItem(this.iosPendingActionsKey, JSON.stringify(queue));
            } catch {
              /* ignore storage errors */
            }
          }
          if (act.actionId === 'snooze') {
            const snoozeId = 9000 + Math.floor(Math.random() * 500);
            void LocalNotifications.schedule({
              notifications: [
                {
                  id: snoozeId,
                  title: act.notification.title || 'PillPal Medicine Reminder',
                  body: act.notification.body || 'Snoozed reminder — time for your medicine.',
                  channelId: this.channelId,
                  actionTypeId: this.doseActionTypeId,
                  extra,
                  schedule: { at: new Date(Date.now() + 15 * 60000), allowWhileIdle: true },
                },
              ],
            }).catch(() => undefined);
          }
          this.localActionListeners.forEach((fn) => {
            try {
              fn();
            } catch {
              /* ignore */
            }
          });
          return;
        }
        if (extra.speakEnabled !== false && extra.speechText) {
          void this.speakText(extra.speechText, (localStorage.getItem('pillpal_lang') as LanguageCode) || 'en', extra.fallbackSpeech || extra.speechText);
        }
      });
    }
  }

  private async ensureDoseActionTypes(): Promise<void> {
    if (this.actionTypesReady || !Capacitor.isNativePlatform() || this.nativeAlarmAvailable()) return;
    try {
      await LocalNotifications.registerActionTypes({
        types: [
          {
            id: this.doseActionTypeId,
            actions: [
              { id: 'taken', title: 'Taken ✓' },
              { id: 'snooze', title: 'Snooze 15m' },
            ],
          },
        ],
      });
      this.actionTypesReady = true;
    } catch {
      /* ignore */
    }
  }

  private async ensureChannel(): Promise<void> {
    if (this.channelReady || Capacitor.getPlatform() !== 'android') return;
    try {
      await LocalNotifications.createChannel({
        id: this.channelId,
        name: 'Medicine reminders',
        description: 'Dose reminders at the scheduled time (no medicine names shown).',
        importance: 5,
        visibility: 1,
        vibration: true,
        lights: true,
        lightColor: '#0A5C63',
      });
      this.channelReady = true;
    } catch {
      // Older Android versions without channels
    }
  }

  private async ensureRefillChannel(): Promise<void> {
    if (this.refillChannelReady || Capacitor.getPlatform() !== 'android') return;
    try {
      await LocalNotifications.createChannel({
        id: this.refillChannelId,
        name: 'Refill & Stock Alerts',
        description: 'Notifications when medicine stock is about to finish or runs out.',
        importance: 4,
        visibility: 1,
        vibration: true,
        lights: true,
        lightColor: '#D97706',
      });
      this.refillChannelReady = true;
    } catch {
      // Older Android versions without channels
    }
  }

  clearRefillAlertState(medId: string): void {
    try {
      const raw = localStorage.getItem('pillpal_refill_notified_v1');
      if (!raw) return;
      const map = JSON.parse(raw) as Record<string, number>;
      for (const k of Object.keys(map)) {
        if (k.startsWith(`${medId}:`)) delete map[k];
      }
      localStorage.setItem('pillpal_refill_notified_v1', JSON.stringify(map));
    } catch {
      // Ignore storage errors
    }
  }

  async syncRefillAlerts(candidates: RefillAlertCandidate[], lang: LanguageCode = 'en'): Promise<number> {
    const d = new Date();
    const todayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    type Tier = 'out' | 'ended' | 'last' | 'low';
    const flagged: Array<RefillAlertCandidate & { tier: Tier; title: string; body: string }> = [];

    for (const c of candidates) {
      const qty = Number(c.quantityRemaining);
      if (!Number.isFinite(qty)) continue;
      const doseUnit = Math.max(0.25, Number(c.doseUnitsPerIntake) || 1);
      const days = c.daysUntilRefill ?? 0;
      const ended = Boolean(c.endDate && c.endDate < todayStr && qty > 0);
      const medLabel = `${c.drugName} ${c.strength || ''}`.trim();

      let tier: Tier | null = null;
      let title = '';
      let body = '';

      if (qty <= 0) {
        tier = 'out';
        title =
          lang === 'gu' ? `સ્ટોક પૂરો થઈ ગયો · ${medLabel}`
          : lang === 'hi' ? `स्टॉक खत्म · ${medLabel}`
          : `Out of stock · ${medLabel}`;
        body =
          lang === 'gu' ? `${c.personName}: 0 બાકી છે. રિફિલ નોંધો અથવા કોર્સ પૂર્ણ કરો.`
          : lang === 'hi' ? `${c.personName}: 0 बाकी। रिफिल दर्ज करें या कोर्स पूर्ण करें।`
          : `${c.personName}: 0 left. Tap Refills to restock or mark course completed.`;
      } else if (ended) {
        tier = 'ended';
        title =
          lang === 'gu' ? `કોર્સની તારીખ પૂરી (${qty} બાકી) · ${medLabel}`
          : lang === 'hi' ? `कोर्स की तारीख पूरी (${qty} बाकी) · ${medLabel}`
          : `Course ended (${qty} left) · ${medLabel}`;
        body =
          lang === 'gu' ? `${c.personName}: ચૂકી ગયેલા ડોઝના ${qty} બાકી છે. રિફિલ કરો અથવા પૂર્ણ કરો.`
          : lang === 'hi' ? `${c.personName}: छूटी हुई खुराक के ${qty} बाकी हैं। रिफिल या पूर्ण करें।`
          : `${c.personName}: ${qty} leftover from missed dose(s). Refill or mark completed.`;
      } else if (qty <= Math.max(1, doseUnit)) {
        tier = 'last';
        title =
          lang === 'gu' ? `છેલ્લો ડોઝ બાકી (${qty}) · ${medLabel}`
          : lang === 'hi' ? `आखिरी खुराक बाकी (${qty}) · ${medLabel}`
          : `Last ${qty} left · ${medLabel}`;
        body =
          lang === 'gu' ? `${c.personName}: માત્ર ${qty} બાકી છે. દવા ન ચૂકાય તે માટે જલ્દી રિફિલ કરો.`
          : lang === 'hi' ? `${c.personName}: केवल ${qty} बाकी है। जल्द रिफिल करें।`
          : `${c.personName}: only ${qty} remaining. Refill soon so no dose is missed.`;
      } else if (c.daysUntilRefill !== null && c.daysUntilRefill !== undefined && days <= 5) {
        tier = 'low';
        title =
          lang === 'gu' ? `દવા પૂરી થવા આવી છે · ${medLabel}`
          : lang === 'hi' ? `दवा खत्म होने वाली है · ${medLabel}`
          : `Refill soon · ${medLabel}`;
        body =
          lang === 'gu' ? `${c.personName}: ${qty} બાકી છે (~${days} દિવસ).`
          : lang === 'hi' ? `${c.personName}: ${qty} बाकी (~${days} दिन)।`
          : `${c.personName}: ${qty} left (~${days} day(s)).`;
      }

      if (tier) flagged.push({ ...c, tier, title, body });
    }

    let notifiedMap: Record<string, number> = {};
    try {
      const raw = localStorage.getItem('pillpal_refill_notified_v1');
      if (raw) notifiedMap = JSON.parse(raw) as Record<string, number>;
    } catch {
      notifiedMap = {};
    }

    const nowMs = Date.now();
    const cooldownMs = 24 * 3600 * 1000;
    const toNotifyNow = flagged.filter((f) => {
      const prev = notifiedMap[`${f.medId}:${f.tier}`] || 0;
      return nowMs - prev >= cooldownMs;
    });

    if (Capacitor.isNativePlatform()) {
      try {
        const pending = await LocalNotifications.getPending();
        const staleRefill = pending.notifications.filter((n) => n.id >= this.refillIdBase && n.id <= this.refillIdMax);
        if (staleRefill.length > 0) {
          await LocalNotifications.cancel({ notifications: staleRefill.map((n) => ({ id: n.id })) });
        }

        const perm = await LocalNotifications.checkPermissions();
        if (perm.display === 'granted' && flagged.length > 0) {
          await this.ensureRefillChannel();
          const notifs: Array<{ id: number; title: string; body: string; channelId: string; schedule: { at: Date; allowWhileIdle: boolean } }> = [];

          toNotifyNow.slice(0, 6).forEach((item, idx) => {
            notifs.push({
              id: this.refillIdBase + idx,
              title: item.title,
              body: item.body,
              channelId: this.refillChannelId,
              schedule: { at: new Date(nowMs + (idx + 1) * 1500), allowWhileIdle: true },
            });
            notifiedMap[`${item.medId}:${item.tier}`] = nowMs;
          });

          // Schedule one daily 10:00 AM summary refill check while any medicine stays low
          const nextMorning = new Date();
          nextMorning.setHours(10, 0, 0, 0);
          if (nextMorning.getTime() <= nowMs + 5 * 60000) {
            nextMorning.setDate(nextMorning.getDate() + 1);
          }
          const summaryTitle =
            lang === 'gu' ? `PillPal રિફિલ યાદ (${flagged.length})`
            : lang === 'hi' ? `PillPal रिफिल याद (${flagged.length})`
            : `PillPal Refill Check (${flagged.length})`;
          const summaryBody = flagged
            .slice(0, 3)
            .map((f) => `${f.drugName}: ${f.quantityRemaining} left`)
            .join(' · ');
          notifs.push({
            id: this.refillIdBase + 20,
            title: summaryTitle,
            body: summaryBody,
            channelId: this.refillChannelId,
            schedule: { at: nextMorning, allowWhileIdle: true },
          });

          if (notifs.length > 0) {
            await LocalNotifications.schedule({ notifications: notifs });
          }
        }
      } catch {
        // Ignore if notification plugin is unavailable
      }
    } else if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      toNotifyNow.slice(0, 3).forEach((item) => {
        try {
          new Notification(item.title, { body: item.body });
          notifiedMap[`${item.medId}:${item.tier}`] = nowMs;
        } catch {
          /* ignore */
        }
      });
    }

    try {
      localStorage.setItem('pillpal_refill_notified_v1', JSON.stringify(notifiedMap));
    } catch {
      /* ignore */
    }
    return flagged.length;
  }

  private formatClock(dt: Date): string {
    return dt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  async sendPrivacySafeTestAlarm(timeLabel = '8:00 AM', personName = 'Family', lang: LanguageCode = 'en'): Promise<string> {
    if (Capacitor.isNativePlatform()) {
      return this.scheduleTestInOneMinute(personName, lang);
    }
    const body = `Time for your ${timeLabel} medicines.`;

    if (typeof window !== 'undefined' && 'Notification' in window) {
      let perm = Notification.permission;
      if (perm === 'default') perm = await Notification.requestPermission();
      if (perm === 'granted') {
        new Notification('PillPal Medicine Reminder', { body });
        return `Privacy-safe browser notification shown: "${body}"`;
      }
    }
    return `Privacy-safe reminder preview ready: "${body}"`;
  }

  /**
   * Schedules one exact, wake-up notification per upcoming dose time (grouped by minute).
   *
   * We deliberately use one-shot `at` schedules instead of repeating `on: {hour, minute}` schedules:
   * on Android the plugin re-arms repeating alarms with a non-wakeup `setExact(RTC)` after the first
   * fire, so from day 2 onward reminders were delayed until the phone woke up. One-shot alarms use
   * `setExactAndAllowWhileIdle(RTC_WAKEUP)` every time. The window is rebuilt on every app open/resume.
   */
  scheduleUpcomingDoses(dueTimesOrSlots: Date[] | DoseSpeechSlot[]): Promise<number> {
    const run = () => this.doScheduleUpcoming(dueTimesOrSlots);
    const next = this.syncChain.then(run, run);
    this.syncChain = next.catch(() => undefined);
    return next;
  }

  private async doScheduleUpcoming(dueTimesOrSlots: Date[] | DoseSpeechSlot[]): Promise<number> {
    const now = Date.now();
    const byMinute = new Map<number, DoseSpeechSlot>();
    for (const item of dueTimesOrSlots) {
      const slot: DoseSpeechSlot = item instanceof Date
        ? {
            at: item,
            title: 'PillPal Medicine Reminder',
            body: `Time for your ${this.formatClock(item)} medicines.`,
            speechText: `Reminder. Time for your ${this.formatClock(item)} medicines.`,
            speechLocale: 'en-US',
            fallbackSpeech: `Reminder. Time for your ${this.formatClock(item)} medicines.`,
            speakEnabled: true,
          }
        : item;
      const ms = slot.at.getTime();
      if (!Number.isFinite(ms) || ms <= now + 15000) continue;
      const minuteKey = Math.floor(ms / 60000) * 60000;
      const existing = byMinute.get(minuteKey);
      if (!existing) {
        byMinute.set(minuteKey, { ...slot, at: new Date(minuteKey) });
      } else {
        const mergedDoseIds = Array.from(new Set([...(existing.doseIds || []), ...(slot.doseIds || [])]));
        const mergedBody = existing.body === slot.body ? existing.body : `${existing.body}\n${slot.body}`;
        const mergedSpeech =
          existing.speechText === slot.speechText ? existing.speechText : `${existing.speechText} ${slot.speechText}`;
        const mergedFallback =
          existing.fallbackSpeech === slot.fallbackSpeech
            ? existing.fallbackSpeech
            : `${existing.fallbackSpeech} ${slot.fallbackSpeech}`;
        byMinute.set(minuteKey, {
          ...existing,
          title:
            mergedDoseIds.length > 1
              ? `PillPal · ${mergedDoseIds.length} (${this.formatClock(existing.at)})`
              : existing.title,
          body: mergedBody,
          speechText: mergedSpeech,
          fallbackSpeech: mergedFallback,
          speakEnabled: existing.speakEnabled || slot.speakEnabled,
          doseIds: mergedDoseIds,
        });
      }
    }
    // Keep one slot free for the "open PillPal" keep-alive reminder (stays under iOS's 64 cap).
    const upcoming = Array.from(byMinute.values())
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      .slice(0, this.rollingWindowLimit - 1);

    if (!Capacitor.isNativePlatform()) {
      this.scheduleWebTimers(upcoming);
      localStorage.setItem('pillpal_scheduled_slots', JSON.stringify(upcoming.map((s) => s.at.toISOString())));
      return upcoming.length;
    }

    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') {
      this.lastSyncError = 'Notifications are blocked for PillPal.';
      return 0;
    }

    if (this.nativeAlarmAvailable()) {
      // Android: exact AlarmManager.setAlarmClock alarms speaking the tablet name & meal instructions.
      const alarms = upcoming.map((s, idx) => ({
        id: this.doseIdBase + idx,
        at: s.at.getTime(),
        title: s.title,
        body: s.body,
        speechText: s.speechText,
        speechLocale: s.speechLocale,
        fallbackSpeech: s.fallbackSpeech,
        speakEnabled: s.speakEnabled,
        doseIdsJson: JSON.stringify(s.doseIds || []),
      }));
      if (upcoming.length > 0) {
        const last = upcoming[upcoming.length - 1];
        alarms.push({
          id: this.keepAliveId,
          at: last.at.getTime() + 2 * 3600 * 1000,
          title: 'PillPal',
          body: 'Open PillPal to keep your medicine reminders running.',
          speechText: '',
          speechLocale: 'en-US',
          fallbackSpeech: '',
          speakEnabled: false,
          doseIdsJson: '[]',
        });
      }
      try {
        // Remove any reminders created by the older notification-based scheduler.
        const pendingOld = await LocalNotifications.getPending();
        const staleOld = pendingOld.notifications.filter((n) => n.id >= this.doseIdBase && n.id <= this.keepAliveId);
        if (staleOld.length > 0) await LocalNotifications.cancel({ notifications: staleOld.map((n) => ({ id: n.id })) });
      } catch {
        /* ignore */
      }
      try {
        const res = await PillAlarm.schedule({ alarms });
        this.lastSyncError = res.lastError || null;
        return upcoming.length;
      } catch (err) {
        this.lastSyncError = `Could not set alarms: ${(err as Error)?.message || err}`;
        return 0;
      }
    }

    await this.ensureChannel();
    await this.ensureDoseActionTypes();

    // Cancel every PillPal reminder we created before (including old repeating daily slots).
    const pending = await LocalNotifications.getPending();
    const stale = pending.notifications.filter((n) => n.id >= this.doseIdBase && n.id <= this.keepAliveId);
    if (stale.length > 0) {
      await LocalNotifications.cancel({ notifications: stale.map((n) => ({ id: n.id })) });
    }

    const notifications: LocalNotificationSchema[] = upcoming.map((s, idx) => ({
      id: this.doseIdBase + idx,
      title: s.title,
      body: s.body,
      channelId: this.channelId,
      actionTypeId: this.doseActionTypeId,
      extra: {
        speechText: s.speechText,
        speechLocale: s.speechLocale,
        fallbackSpeech: s.fallbackSpeech,
        speakEnabled: s.speakEnabled,
        doseIds: s.doseIds || [],
      },
      schedule: { at: s.at, allowWhileIdle: true },
    }));

    if (upcoming.length > 0) {
      const last = upcoming[upcoming.length - 1];
      notifications.push({
        id: this.keepAliveId,
        title: 'PillPal',
        body: 'Open PillPal to keep your medicine reminders running.',
        channelId: this.channelId,
        extra: { speechText: '', speechLocale: 'en-US', fallbackSpeech: '', speakEnabled: false, doseIds: [] },
        schedule: { at: new Date(last.at.getTime() + 2 * 3600 * 1000), allowWhileIdle: true },
      });
    }

    if (notifications.length > 0) {
      await LocalNotifications.schedule({ notifications });
    }
    return upcoming.length;
  }

  /** While the web app is open, show browser notifications for doses due in the next 24 hours. */
  private scheduleWebTimers(upcoming: DoseSpeechSlot[]): void {
    this.webTimers.forEach((t) => clearTimeout(t));
    this.webTimers = [];
    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') return;
    const horizon = Date.now() + 24 * 3600 * 1000;
    for (const s of upcoming) {
      if (s.at.getTime() > horizon) break;
      this.webTimers.push(
        setTimeout(() => {
          this.triggerWebAlarm({
            title: s.title,
            body: s.body,
            speechText: s.speechText,
            speechLocale: s.speechLocale,
            fallbackSpeech: s.fallbackSpeech,
            doseIds: s.doseIds || [],
          });
          if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
            new Notification(s.title, { body: s.body });
          }
        }, s.at.getTime() - Date.now()),
      );
    }
  }

  triggerWebAlarm(alarm: ActiveWebAlarm): void {
    this.stopWebAlarm();
    this.activeWebAlarm$.next(alarm);
    const ringOnce = () => {
      this.playWebChimeBurst();
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate([700, 350, 700]);
        } catch {
          /* ignore */
        }
      }
      const lang = (localStorage.getItem('pillpal_lang') as LanguageCode) || 'en';
      void this.speakText(alarm.speechText || alarm.body, lang, alarm.fallbackSpeech || alarm.body);
    };
    ringOnce();
    this.webLoopTimer = setInterval(ringOnce, 5200);
  }

  stopWebAlarm(): void {
    if (this.webLoopTimer) {
      clearInterval(this.webLoopTimer);
      this.webLoopTimer = null;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(0);
      } catch {
        /* ignore */
      }
    }
    this.stopSpeech();
    this.activeWebAlarm$.next(null);
  }

  private playWebChimeBurst(): void {
    if (typeof window === 'undefined') return;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const now = ctx.currentTime;
      const tones: Array<[number, number, number]> = [
        [0.0, 587.33, 0.36],
        [0.16, 739.99, 0.36],
        [0.32, 880.0, 0.4],
        [0.5, 1174.66, 0.44],
      ];
      tones.forEach(([offset, freq, vol]) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + offset);
        gain.gain.setValueAtTime(vol, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.42);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.44);
      });
      setTimeout(() => void ctx.close().catch(() => undefined), 1300);
    } catch {
      /* Web Audio blocked without gesture */
    }
  }

  /** @deprecated kept for compatibility; daily repeating slots are no longer used. */
  async scheduleDailySlots(hhmmList: string[]): Promise<number> {
    const today = new Date();
    const times: Date[] = [];
    for (let d = 0; d < 7; d++) {
      for (const hhmm of hhmmList) {
        const [h, m] = hhmm.split(':').map(Number);
        times.push(new Date(today.getFullYear(), today.getMonth(), today.getDate() + d, h || 8, m || 0));
      }
    }
    return this.scheduleUpcomingDoses(times);
  }

  async speakSample(personName: string, lang: LanguageCode): Promise<string | null> {
    const primary = buildSampleSpeech(lang, personName);
    const fallback = lang === 'en' ? primary : buildSampleSpeech('en', personName);
    return this.speakText(primary, lang, fallback);
  }

  async speakDose(personName: string, medLabel: string, lang: LanguageCode): Promise<string | null> {
    const primary = buildDoseSpeech(lang, personName, medLabel);
    const fallback = lang === 'en' ? primary : buildDoseSpeech('en', personName, medLabel);
    return this.speakText(primary, lang, fallback);
  }

  async speakGuideStep(text: string, lang: LanguageCode, englishFallback: string): Promise<'completed' | 'cancelled'> {
    const gen = ++this.speechGeneration;
    const targetLocale = SPEECH_LOCALES[lang] || 'en-US';

    if (Capacitor.isNativePlatform()) {
      try {
        await TextToSpeech.stop().catch(() => undefined);
        if (gen !== this.speechGeneration) return 'cancelled';

        let useLocale = targetLocale;
        let useText = text;
        if (lang !== 'en') {
          const check = await TextToSpeech.isLanguageSupported({ lang: targetLocale }).catch(() => ({ supported: true }));
          if (gen !== this.speechGeneration) return 'cancelled';
          if (!check.supported) {
            useLocale = 'en-US';
            useText = englishFallback;
          }
        }

        await TextToSpeech.speak({
          text: useText,
          lang: useLocale,
          rate: 0.84,
          pitch: 1.0,
          volume: 1.0,
          category: 'playback',
        });
        return gen === this.speechGeneration ? 'completed' : 'cancelled';
      } catch {
        if (gen !== this.speechGeneration) return 'cancelled';
        try {
          await TextToSpeech.speak({
            text: englishFallback,
            lang: 'en-US',
            rate: 0.84,
            pitch: 1.0,
            volume: 1.0,
            category: 'playback',
          });
          return gen === this.speechGeneration ? 'completed' : 'cancelled';
        } catch {
          return 'cancelled';
        }
      }
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return 'cancelled';
    }

    return new Promise<'completed' | 'cancelled'>((resolve) => {
      try {
        window.speechSynthesis.cancel();
        const voices = typeof window.speechSynthesis.getVoices === 'function' ? window.speechSynthesis.getVoices() : [];
        const langPrefix = targetLocale.split('-')[0].toLowerCase();
        const matchedVoice =
          voices.find((v) => v.lang.toLowerCase() === targetLocale.toLowerCase()) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix + '-')) ||
          voices.find((v) => v.lang.toLowerCase() === langPrefix);

        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = targetLocale;
        if (matchedVoice) utter.voice = matchedVoice;
        utter.rate = 0.88;
        this.activeUtterance = utter;

        let settled = false;
        const finish = (status: 'completed' | 'cancelled') => {
          if (settled) return;
          settled = true;
          clearTimeout(guard);
          if (this.activeUtterance === utter) this.activeUtterance = null;
          resolve(status);
        };

        const guard = setTimeout(() => finish(gen === this.speechGeneration ? 'completed' : 'cancelled'), 35000);
        utter.onend = () => finish(gen === this.speechGeneration ? 'completed' : 'cancelled');
        utter.onerror = () => {
          if (gen === this.speechGeneration && lang !== 'en' && englishFallback && englishFallback !== text) {
            const fbUtter = new SpeechSynthesisUtterance(englishFallback);
            fbUtter.lang = 'en-US';
            fbUtter.rate = 0.88;
            this.activeUtterance = fbUtter;
            fbUtter.onend = () => finish(gen === this.speechGeneration ? 'completed' : 'cancelled');
            fbUtter.onerror = () => finish('cancelled');
            try {
              window.speechSynthesis.speak(fbUtter);
              return;
            } catch {
              /* fall through */
            }
          }
          finish('cancelled');
        };
        window.speechSynthesis.speak(utter);
      } catch {
        resolve('cancelled');
      }
    });
  }

  stopSpeech(): void {
    this.speechGeneration += 1;
    this.activeUtterance = null;
    if (Capacitor.isNativePlatform()) {
      void TextToSpeech.stop().catch(() => undefined);
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  speakCustomText(text: string, lang: LanguageCode, englishFallback?: string): Promise<string | null> {
    return this.speakText(text, lang, englishFallback || text);
  }

  private async speakText(text: string, lang: LanguageCode, englishFallback: string): Promise<string | null> {
    const targetLocale = SPEECH_LOCALES[lang] || 'en-US';

    if (Capacitor.isNativePlatform()) {
      try {
        await TextToSpeech.stop().catch(() => undefined);
        let useLocale = targetLocale;
        let useText = text;
        let fellBack = false;

        if (lang !== 'en') {
          const check = await TextToSpeech.isLanguageSupported({ lang: targetLocale }).catch(() => ({ supported: true }));
          if (!check.supported) {
            useLocale = 'en-US';
            useText = englishFallback;
            fellBack = true;
          }
        }

        await TextToSpeech.speak({
          text: useText,
          lang: useLocale,
          rate: 0.9,
          pitch: 1.0,
          volume: 1.0,
          category: 'playback',
        });

        return fellBack
          ? `Spoke in English (install ${targetLocale} voice in your phone's Text-to-Speech settings for native speech).`
          : null;
      } catch {
        try {
          await TextToSpeech.speak({
            text: englishFallback,
            lang: 'en-US',
            rate: 0.9,
            pitch: 1.0,
            volume: 1.0,
            category: 'playback',
          });
          return 'Spoke reminder using fallback English voice.';
        } catch {
          return 'Could not start phone voice engine. Check Media Volume and Text-to-Speech settings.';
        }
      }
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return 'Voice synthesis is not available in this browser.';
    }

    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = targetLocale;
    utter.rate = 0.9;
    window.speechSynthesis.speak(utter);
    return null;
  }
}
