package com.pillpal.familyapp;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.RingtoneManager;
import android.util.Log;
import androidx.core.app.NotificationCompat;

/** Shows the dose reminder when a PillPal alarm fires. */
public class PillAlarmReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !PillAlarmScheduler.ACTION_DOSE.equals(intent.getAction())) return;

        int id = intent.getIntExtra(PillAlarmScheduler.EXTRA_ID, 0);
        String title = intent.getStringExtra(PillAlarmScheduler.EXTRA_TITLE);
        String body = intent.getStringExtra(PillAlarmScheduler.EXTRA_BODY);
        if (title == null || title.isEmpty()) title = "PillPal Medicine Reminder";
        if (body == null) body = "Time for your medicines.";

        PillAlarmScheduler.ensureChannel(context);

        NotificationCompat.Builder b = new NotificationCompat.Builder(context, PillAlarmScheduler.CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_pillpal)
            .setColor(0xFF0A5C63)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(PillAlarmScheduler.openAppIntent(context, 60000 + id))
            .setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM))
            .setVibrate(new long[] { 0, 600, 300, 600, 300, 600 })
            .setDefaults(Notification.DEFAULT_LIGHTS);

        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(70000 + id, b.build());
        } catch (SecurityException se) {
            Log.e(PillAlarmScheduler.TAG, "Notification permission missing", se);
            PillAlarmScheduler.setLastError(context, "Notifications are blocked for PillPal.");
        }
        PillAlarmScheduler.markFired(context, id);
    }
}
