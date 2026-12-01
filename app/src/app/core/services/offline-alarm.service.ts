import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { buildDoseSpeech, buildSampleSpeech, LanguageCode, SPEECH_LOCALES } from '../i18n/translations';

export interface AlarmDiagnostics {
  platform: string;
  permissionStatus: string;
  exactAlarmStatus: 'granted' | 'denied' | 'not_required' | 'unknown';
  iosCapLimit: number;
  rollingWindowLimit: number;
  scheduledCount: number;
}

@Injectable({ providedIn: 'root' })
export class OfflineAlarmService {
  readonly iosCapLimit = 64;
  readonly rollingWindowLimit = 60;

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
    const pending = await LocalNotifications.getPending();
    return {
      platform,
      permissionStatus: perm.display,
      exactAlarmStatus: exactStatus,
      iosCapLimit: this.iosCapLimit,
      rollingWindowLimit: this.rollingWindowLimit,
      scheduledCount: pending.notifications.length,
    };
  }

  async openExactAlarmSettings(): Promise<void> {
    if (Capacitor.getPlatform() === 'android') {
      await LocalNotifications.changeExactNotificationSetting();
    }
  }

  /** Android notification channel used for all dose reminders (high importance = heads-up + sound). */
  readonly channelId = 'pillpal_doses';
  /** Notification id ranges owned by PillPal reminders (cancelled and rebuilt on every sync). */
  private readonly doseIdBase = 2000;
  private readonly keepAliveId = 3999;
  private channelReady = false;
  private syncChain: Promise<unknown> = Promise.resolve();
  private webTimers: ReturnType<typeof setTimeout>[] = [];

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

  private formatClock(dt: Date): string {
    return dt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  async sendPrivacySafeTestAlarm(timeLabel = '8:00 AM'): Promise<string> {
    const body = `Time for your ${timeLabel} medicines.`;
    if (Capacitor.isNativePlatform()) {
      const perm = await LocalNotifications.requestPermissions();
      if (perm.display !== 'granted') return 'Notification permission denied on device. Enable notifications for PillPal in phone Settings.';
      await this.ensureChannel();
      await LocalNotifications.schedule({
        notifications: [
          {
            id: 1001,
            title: 'PillPal Medicine Reminder',
            body,
            channelId: this.channelId,
            schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true },
          },
        ],
      });
      return `Test alarm scheduled in 5 seconds. Lock your phone to check it appears: "${body}"`;
    }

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
  scheduleUpcomingDoses(dueTimes: Date[]): Promise<number> {
    const run = () => this.doScheduleUpcoming(dueTimes);
    const next = this.syncChain.then(run, run);
    this.syncChain = next.catch(() => undefined);
    return next;
  }

  private async doScheduleUpcoming(dueTimes: Date[]): Promise<number> {
    const now = Date.now();
    const byMinute = new Map<number, Date>();
    for (const t of dueTimes) {
      const ms = t.getTime();
      if (!Number.isFinite(ms) || ms <= now + 15000) continue;
      const minuteKey = Math.floor(ms / 60000) * 60000;
      if (!byMinute.has(minuteKey)) byMinute.set(minuteKey, new Date(minuteKey));
    }
    // Keep one slot free for the "open PillPal" keep-alive reminder (stays under iOS's 64 cap).
    const upcoming = Array.from(byMinute.values())
      .sort((a, b) => a.getTime() - b.getTime())
      .slice(0, this.rollingWindowLimit - 1);

    if (!Capacitor.isNativePlatform()) {
      this.scheduleWebTimers(upcoming);
      localStorage.setItem('pillpal_scheduled_slots', JSON.stringify(upcoming.map((d) => d.toISOString())));
      return upcoming.length;
    }

    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') return 0;
    await this.ensureChannel();

    // Cancel every PillPal reminder we created before (including old repeating daily slots).
    const pending = await LocalNotifications.getPending();
    const stale = pending.notifications.filter((n) => n.id >= this.doseIdBase && n.id <= this.keepAliveId);
    if (stale.length > 0) {
      await LocalNotifications.cancel({ notifications: stale.map((n) => ({ id: n.id })) });
    }

    const notifications = upcoming.map((at, idx) => ({
      id: this.doseIdBase + idx,
      title: 'PillPal Medicine Reminder',
      body: `Time for your ${this.formatClock(at)} medicines.`,
      channelId: this.channelId,
      schedule: { at, allowWhileIdle: true },
    }));

    if (upcoming.length > 0) {
      const last = upcoming[upcoming.length - 1];
      notifications.push({
        id: this.keepAliveId,
        title: 'PillPal',
        body: 'Open PillPal to keep your medicine reminders running.',
        channelId: this.channelId,
        schedule: { at: new Date(last.getTime() + 2 * 3600 * 1000), allowWhileIdle: true },
      });
    }

    if (notifications.length > 0) {
      await LocalNotifications.schedule({ notifications });
    }
    return upcoming.length;
  }

  /** While the web app is open, show browser notifications for doses due in the next 24 hours. */
  private scheduleWebTimers(upcoming: Date[]): void {
    this.webTimers.forEach((t) => clearTimeout(t));
    this.webTimers = [];
    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') return;
    const horizon = Date.now() + 24 * 3600 * 1000;
    for (const at of upcoming) {
      if (at.getTime() > horizon) break;
      this.webTimers.push(
        setTimeout(() => {
          new Notification('PillPal Medicine Reminder', { body: `Time for your ${this.formatClock(at)} medicines.` });
        }, at.getTime() - Date.now()),
      );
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
