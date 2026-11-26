import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { LanguageCode, SPEECH_LOCALES } from '../i18n/translations';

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

  async sendPrivacySafeTestAlarm(timeLabel = '8:00 AM'): Promise<string> {
    const body = `Time for your ${timeLabel} medicines.`;
    if (Capacitor.isNativePlatform()) {
      const perm = await LocalNotifications.requestPermissions();
      if (perm.display !== 'granted') return 'Notification permission denied on device.';
      await LocalNotifications.schedule({
        notifications: [
          {
            id: 1001,
            title: 'PillPal Medicine Reminder',
            body,
            schedule: { at: new Date(Date.now() + 3000), allowWhileIdle: true },
          },
        ],
      });
      return `Offline native alarm scheduled in 3 seconds: "${body}"`;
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

  async scheduleDailySlots(hhmmList: string[]): Promise<number> {
    const uniqueSlots = Array.from(new Set(hhmmList)).slice(0, this.rollingWindowLimit);
    if (!Capacitor.isNativePlatform()) {
      localStorage.setItem('pillpal_scheduled_slots', JSON.stringify(uniqueSlots));
      return uniqueSlots.length;
    }

    const perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') return 0;

    const notifications = uniqueSlots.map((hhmm, idx) => {
      const [hStr, mStr] = hhmm.split(':');
      const hour = Number(hStr) || 8;
      const minute = Number(mStr) || 0;
      return {
        id: 2000 + idx,
        title: 'PillPal Medicine Reminder',
        body: `Time for your ${hhmm} medicines.`,
        schedule: { on: { hour, minute }, repeats: true, allowWhileIdle: true },
      };
    });
    if (notifications.length > 0) {
      await LocalNotifications.schedule({ notifications });
    }
    return notifications.length;
  }

  speakSample(personName: string, lang: LanguageCode): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const text =
      lang === 'hi'
        ? `${personName} के लिए याद दिलाना। कृपया अपनी सुबह 8 बजे की दवा लें।`
        : lang === 'es'
          ? `Recordatorio para ${personName}. Por favor tome sus medicinas de las 8 de la mañana.`
          : `Reminder for ${personName}. Please take your 8 AM medicines.`;

    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = SPEECH_LOCALES[lang] || 'en-US';
    utter.rate = 0.9;
    window.speechSynthesis.speak(utter);
  }
}
