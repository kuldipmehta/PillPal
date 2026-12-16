package com.pillpal.familyapp;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.PowerManager;
import android.util.Log;
import androidx.core.content.ContextCompat;

/**
 * Handles firing exact dose alarms (waking lock screen + posting fullScreenIntent + starting PillVoiceService)
 * and user responses (Taken / Snooze 15m) from either the lock-screen UI or notification buttons.
 */
public class PillAlarmReceiver extends BroadcastReceiver {

    @SuppressWarnings("deprecation")
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();

        int id = intent.getIntExtra(PillAlarmScheduler.EXTRA_ID, 0);
        String title = intent.getStringExtra(PillAlarmScheduler.EXTRA_TITLE);
        String body = intent.getStringExtra(PillAlarmScheduler.EXTRA_BODY);
        String speechText = intent.getStringExtra(PillAlarmScheduler.EXTRA_SPEECH_TEXT);
        String speechLocale = intent.getStringExtra(PillAlarmScheduler.EXTRA_SPEECH_LOCALE);
        String fallbackSpeech = intent.getStringExtra(PillAlarmScheduler.EXTRA_FALLBACK_SPEECH);
        String doseIdsJson = intent.getStringExtra(PillAlarmScheduler.EXTRA_DOSE_IDS);
        boolean speakEnabled = intent.getBooleanExtra(PillAlarmScheduler.EXTRA_SPEAK_ENABLED, true);

        if (title == null || title.isEmpty()) title = "PillPal Medicine Reminder";
        if (body == null || body.isEmpty()) body = "Time for your scheduled medicines.";

        if (PillAlarmScheduler.ACTION_TAKEN.equals(action)) {
            handleUserResponse(context, id, doseIdsJson, "taken", title, body, speechText, speechLocale, fallbackSpeech);
            return;
        }
        if (PillAlarmScheduler.ACTION_SNOOZE.equals(action)) {
            handleUserResponse(context, id, doseIdsJson, "snooze", title, body, speechText, speechLocale, fallbackSpeech);
            return;
        }
        if (!PillAlarmScheduler.ACTION_DOSE.equals(action)) return;

        String effSpeech = (speechText != null && !speechText.isEmpty()) ? speechText : body;
        String effLocale = speechLocale != null ? speechLocale : "en-US";
        String effFallback = (fallbackSpeech != null && !fallbackSpeech.isEmpty()) ? fallbackSpeech : body;
        String effDoseIds = doseIdsJson != null ? doseIdsJson : "[]";

        // Wake the screen immediately so fullScreenIntent displays directly over the lock screen.
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                PowerManager.WakeLock wl = pm.newWakeLock(
                    PowerManager.SCREEN_BRIGHT_WAKE_LOCK
                        | PowerManager.ACQUIRE_CAUSES_WAKEUP
                        | PowerManager.ON_AFTER_RELEASE,
                    "PillPal:DoseReceiverWake"
                );
                wl.setReferenceCounted(false);
                wl.acquire(10_000L);
            }
        } catch (Exception ex) {
            Log.w(PillAlarmScheduler.TAG, "Could not wake screen in receiver", ex);
        }

        // Post the high-priority full-screen notification immediately before foreground service startup.
        try {
            Notification notif = PillAlarmScheduler.buildAlarmNotification(
                context, id, title, body, effSpeech, effLocale, effFallback, effDoseIds
            );
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(PillAlarmScheduler.FOREGROUND_ALARM_ID, notif);
            }
        } catch (Exception ex) {
            Log.w(PillAlarmScheduler.TAG, "Could not post fullScreenIntent notification", ex);
        }

        try {
            Intent svc = new Intent(context, PillVoiceService.class);
            svc.putExtra(PillAlarmScheduler.EXTRA_ID, id);
            svc.putExtra(PillAlarmScheduler.EXTRA_TITLE, title);
            svc.putExtra(PillAlarmScheduler.EXTRA_BODY, body);
            svc.putExtra(PillAlarmScheduler.EXTRA_SPEECH_TEXT, effSpeech);
            svc.putExtra(PillAlarmScheduler.EXTRA_SPEECH_LOCALE, effLocale);
            svc.putExtra(PillAlarmScheduler.EXTRA_FALLBACK_SPEECH, effFallback);
            svc.putExtra(PillAlarmScheduler.EXTRA_DOSE_IDS, effDoseIds);
            svc.putExtra(PillAlarmScheduler.EXTRA_SPEAK_ENABLED, speakEnabled);
            ContextCompat.startForegroundService(context, svc);
        } catch (Exception ex) {
            Log.w(PillAlarmScheduler.TAG, "Could not start PillVoiceService", ex);
        }

        // Direct activity fallback when device is unlocked or OEM permits background activity launch.
        try {
            Intent ui = new Intent(context, PillAlarmActivity.class);
            ui.setFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
                    | Intent.FLAG_ACTIVITY_NO_USER_ACTION
            );
            ui.putExtra(PillAlarmScheduler.EXTRA_ID, id);
            ui.putExtra(PillAlarmScheduler.EXTRA_TITLE, title);
            ui.putExtra(PillAlarmScheduler.EXTRA_BODY, body);
            ui.putExtra(PillAlarmScheduler.EXTRA_SPEECH_TEXT, effSpeech);
            ui.putExtra(PillAlarmScheduler.EXTRA_SPEECH_LOCALE, effLocale);
            ui.putExtra(PillAlarmScheduler.EXTRA_FALLBACK_SPEECH, effFallback);
            ui.putExtra(PillAlarmScheduler.EXTRA_DOSE_IDS, effDoseIds);
            context.startActivity(ui);
        } catch (Exception ex) {
            Log.d(PillAlarmScheduler.TAG, "Direct activity start deferred to fullScreenIntent", ex);
        }

        PillAlarmScheduler.markFired(context, id);
    }

    static void handleUserResponse(
        Context context,
        int id,
        String doseIdsJson,
        String action,
        String title,
        String body,
        String speechText,
        String speechLocale,
        String fallbackSpeech
    ) {
        try {
            context.stopService(new Intent(context, PillVoiceService.class));
        } catch (Exception ignored) {}

        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(79001);
                nm.cancel(70000 + id);
            }
        } catch (Exception ignored) {}

        long now = System.currentTimeMillis();
        PillAlarmScheduler.queuePendingAction(context, doseIdsJson, action, now);

        if ("snooze".equals(action)) {
            long snoozeAt = now + 15L * 60_000L;
            PillAlarmScheduler.armSnooze(
                context,
                id,
                snoozeAt,
                title,
                body,
                speechText,
                speechLocale,
                fallbackSpeech,
                doseIdsJson
            );
        }

        Intent closeUi = new Intent(PillAlarmScheduler.ACTION_ALARM_DISMISSED);
        closeUi.setPackage(context.getPackageName());
        context.sendBroadcast(closeUi);

        Intent notifyApp = new Intent(PillAlarmScheduler.ACTION_ALARM_ACTION_QUEUED);
        notifyApp.setPackage(context.getPackageName());
        notifyApp.putExtra("action", action);
        context.sendBroadcast(notifyApp);
    }
}
