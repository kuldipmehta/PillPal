package com.pillpal.familyapp;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/** Shows the notification and speaks the scheduled medicine reminder when a PillPal alarm fires. */
public class PillAlarmReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !PillAlarmScheduler.ACTION_DOSE.equals(intent.getAction())) return;

        int id = intent.getIntExtra(PillAlarmScheduler.EXTRA_ID, 0);
        String title = intent.getStringExtra(PillAlarmScheduler.EXTRA_TITLE);
        String body = intent.getStringExtra(PillAlarmScheduler.EXTRA_BODY);
        String speechText = intent.getStringExtra(PillAlarmScheduler.EXTRA_SPEECH_TEXT);
        String speechLocale = intent.getStringExtra(PillAlarmScheduler.EXTRA_SPEECH_LOCALE);
        String fallbackSpeech = intent.getStringExtra(PillAlarmScheduler.EXTRA_FALLBACK_SPEECH);
        boolean speakEnabled = intent.getBooleanExtra(PillAlarmScheduler.EXTRA_SPEAK_ENABLED, true);

        if (title == null || title.isEmpty()) title = "PillPal Medicine Reminder";
        if (body == null || body.isEmpty()) body = "Time for your scheduled medicines.";

        PillAlarmScheduler.ensureChannel(context);

        NotificationCompat.Builder b = new NotificationCompat.Builder(context, PillAlarmScheduler.CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_pillpal)
            .setColor(0xFF0C625B)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(PillAlarmScheduler.openAppIntent(context, 60000 + id))
            .setVibrate(new long[] { 0, 450, 220, 450 })
            .setDefaults(Notification.DEFAULT_LIGHTS);

        // Silence notification sound when voice TTS is about to speak so the tablet name is crystal clear.
        if (speakEnabled) {
            b.setSilent(true);
        }

        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(70000 + id, b.build());
        } catch (SecurityException se) {
            Log.e(PillAlarmScheduler.TAG, "Notification permission missing", se);
            PillAlarmScheduler.setLastError(context, "Notifications are blocked for PillPal.");
        }

        if (speakEnabled) {
            try {
                Intent svc = new Intent(context, PillVoiceService.class);
                svc.putExtra(PillAlarmScheduler.EXTRA_TITLE, title);
                svc.putExtra(PillAlarmScheduler.EXTRA_BODY, body);
                svc.putExtra(PillAlarmScheduler.EXTRA_SPEECH_TEXT, (speechText != null && !speechText.isEmpty()) ? speechText : body);
                svc.putExtra(PillAlarmScheduler.EXTRA_SPEECH_LOCALE, speechLocale != null ? speechLocale : "en-US");
                svc.putExtra(PillAlarmScheduler.EXTRA_FALLBACK_SPEECH, (fallbackSpeech != null && !fallbackSpeech.isEmpty()) ? fallbackSpeech : body);
                ContextCompat.startForegroundService(context, svc);
            } catch (Exception ex) {
                Log.w(PillAlarmScheduler.TAG, "Could not start PillVoiceService", ex);
            }
        }

        PillAlarmScheduler.markFired(context, id);
    }
}
