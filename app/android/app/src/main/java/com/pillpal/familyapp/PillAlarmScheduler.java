package com.pillpal.familyapp;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Schedules PillPal dose reminders with AlarmManager.setAlarmClock().
 * Speaks scheduled tablet name(s) and meal instructions cleanly via PillVoiceService.
 */
public final class PillAlarmScheduler {

    static final String TAG = "PillAlarm";
    static final String ACTION_DOSE = "com.pillpal.familyapp.DOSE_ALARM";
    static final String CHANNEL_ID = "pillpal_dose_voice_v2";
    static final String EXTRA_ID = "pillpal_alarm_id";
    static final String EXTRA_TITLE = "pillpal_alarm_title";
    static final String EXTRA_BODY = "pillpal_alarm_body";
    static final String EXTRA_SPEECH_TEXT = "pillpal_speech_text";
    static final String EXTRA_SPEECH_LOCALE = "pillpal_speech_locale";
    static final String EXTRA_FALLBACK_SPEECH = "pillpal_fallback_speech";
    static final String EXTRA_SPEAK_ENABLED = "pillpal_speak_enabled";

    private static final String PREFS = "pillpal_alarms";
    private static final String KEY_ALARMS = "alarms";
    private static final String KEY_LAST_FIRED = "last_fired";
    private static final String KEY_LAST_ERROR = "last_error";

    private PillAlarmScheduler() {}

    static final class Alarm {
        final int id;
        final long at;
        final String title;
        final String body;
        final String speechText;
        final String speechLocale;
        final String fallbackSpeech;
        final boolean speakEnabled;

        Alarm(int id, long at, String title, String body, String speechText, String speechLocale, String fallbackSpeech, boolean speakEnabled) {
            this.id = id;
            this.at = at;
            this.title = title;
            this.body = body;
            this.speechText = speechText != null ? speechText : body;
            this.speechLocale = speechLocale != null && !speechLocale.isEmpty() ? speechLocale : "en-US";
            this.fallbackSpeech = fallbackSpeech != null && !fallbackSpeech.isEmpty() ? fallbackSpeech : body;
            this.speakEnabled = speakEnabled;
        }

        JSONObject toJson() throws Exception {
            JSONObject o = new JSONObject();
            o.put("id", id);
            o.put("at", at);
            o.put("title", title);
            o.put("body", body);
            o.put("speechText", speechText);
            o.put("speechLocale", speechLocale);
            o.put("fallbackSpeech", fallbackSpeech);
            o.put("speakEnabled", speakEnabled);
            return o;
        }

        static Alarm fromJson(JSONObject o) {
            String body = o.optString("body", "");
            return new Alarm(
                o.optInt("id"),
                o.optLong("at"),
                o.optString("title", "PillPal"),
                body,
                o.optString("speechText", body),
                o.optString("speechLocale", "en-US"),
                o.optString("fallbackSpeech", body),
                o.optBoolean("speakEnabled", true)
            );
        }
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static List<Alarm> load(Context ctx) {
        List<Alarm> out = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(prefs(ctx).getString(KEY_ALARMS, "[]"));
            for (int i = 0; i < arr.length(); i++) out.add(Alarm.fromJson(arr.getJSONObject(i)));
        } catch (Exception e) {
            Log.w(TAG, "Could not read stored alarms", e);
        }
        return out;
    }

    private static void save(Context ctx, List<Alarm> alarms) {
        try {
            JSONArray arr = new JSONArray();
            for (Alarm a : alarms) arr.put(a.toJson());
            prefs(ctx).edit().putString(KEY_ALARMS, arr.toString()).apply();
        } catch (Exception e) {
            Log.w(TAG, "Could not store alarms", e);
        }
    }

    static void setLastError(Context ctx, String msg) {
        prefs(ctx).edit().putString(KEY_LAST_ERROR, msg).apply();
    }

    static String getLastError(Context ctx) {
        return prefs(ctx).getString(KEY_LAST_ERROR, null);
    }

    static long getLastFired(Context ctx) {
        return prefs(ctx).getLong(KEY_LAST_FIRED, 0L);
    }

    static boolean canScheduleExact(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        return am != null && am.canScheduleExactAlarms();
    }

    private static int immutableFlag() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0;
    }

    private static PendingIntent alarmIntent(Context ctx, Alarm a) {
        Intent i = new Intent(ctx, PillAlarmReceiver.class);
        i.setAction(ACTION_DOSE);
        i.putExtra(EXTRA_ID, a.id);
        i.putExtra(EXTRA_TITLE, a.title);
        i.putExtra(EXTRA_BODY, a.body);
        i.putExtra(EXTRA_SPEECH_TEXT, a.speechText);
        i.putExtra(EXTRA_SPEECH_LOCALE, a.speechLocale);
        i.putExtra(EXTRA_FALLBACK_SPEECH, a.fallbackSpeech);
        i.putExtra(EXTRA_SPEAK_ENABLED, a.speakEnabled);
        return PendingIntent.getBroadcast(ctx, a.id, i, PendingIntent.FLAG_UPDATE_CURRENT | immutableFlag());
    }

    static PendingIntent openAppIntent(Context ctx, int requestCode) {
        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (launch == null) launch = new Intent(ctx, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(ctx, requestCode, launch, PendingIntent.FLAG_UPDATE_CURRENT | immutableFlag());
    }

    private static void arm(Context ctx, AlarmManager am, Alarm a) {
        PendingIntent pi = alarmIntent(ctx, a);
        try {
            am.setAlarmClock(new AlarmManager.AlarmClockInfo(a.at, openAppIntent(ctx, 50000 + a.id)), pi);
            return;
        } catch (SecurityException se) {
            Log.w(TAG, "setAlarmClock not allowed, falling back", se);
            setLastError(ctx, "Exact alarm permission missing — reminders may be late.");
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, a.at, pi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, a.at, pi);
            }
        } catch (Exception e) {
            Log.e(PillAlarmScheduler.TAG, "Could not schedule alarm", e);
            setLastError(ctx, "Could not schedule alarm: " + e.getMessage());
        }
    }

    /** One-off spoken alarm for the "ring in 1 minute" test. */
    static void armTest(Context ctx, long at, String speechText, String speechLocale, String fallbackSpeech) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        ensureChannel(ctx);
        String msg = (speechText != null && !speechText.isEmpty())
            ? speechText
            : "PillPal test reminder. Time for your scheduled medicine.";
        String fb = (fallbackSpeech != null && !fallbackSpeech.isEmpty())
            ? fallbackSpeech
            : "PillPal test reminder. Time for your scheduled medicine.";
        arm(ctx, am, new Alarm(1001, at, "PillPal spoken test reminder", msg, msg, speechLocale, fb, true));
    }

    private static void disarm(Context ctx, AlarmManager am, Alarm a) {
        PendingIntent pi = alarmIntent(ctx, a);
        am.cancel(pi);
        pi.cancel();
    }

    /** Replaces every stored PillPal alarm with the given list. Returns how many are armed. */
    static synchronized int replaceAll(Context ctx, List<Alarm> next) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return 0;
        for (Alarm old : load(ctx)) disarm(ctx, am, old);

        long now = System.currentTimeMillis();
        List<Alarm> future = new ArrayList<>();
        for (Alarm a : next) if (a.at > now) future.add(a);

        prefs(ctx).edit().remove(KEY_LAST_ERROR).apply();
        ensureChannel(ctx);
        for (Alarm a : future) arm(ctx, am, a);
        save(ctx, future);
        return future.size();
    }

    /** Re-arms stored alarms after reboot, app update, time or time-zone change. */
    static synchronized void rearmAll(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        long now = System.currentTimeMillis();
        List<Alarm> keep = new ArrayList<>();
        for (Alarm a : load(ctx)) {
            if (a.at > now) {
                arm(ctx, am, a);
                keep.add(a);
            }
        }
        save(ctx, keep);
    }

    static synchronized void markFired(Context ctx, int id) {
        List<Alarm> keep = new ArrayList<>();
        for (Alarm a : load(ctx)) if (a.id != id) keep.add(a);
        save(ctx, keep);
        prefs(ctx).edit().putLong(KEY_LAST_FIRED, System.currentTimeMillis()).apply();
    }

    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Spoken medicine reminders", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Speaks scheduled medicine names loudly when dose reminders trigger.");
        ch.enableVibration(true);
        ch.setVibrationPattern(new long[] { 0, 450, 220, 450 });
        ch.enableLights(true);
        ch.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        ch.setBypassDnd(true);
        ch.setSound(null, null);
        nm.createNotificationChannel(ch);
    }
}
