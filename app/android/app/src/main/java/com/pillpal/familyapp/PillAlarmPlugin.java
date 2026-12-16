package com.pillpal.familyapp;

import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** JavaScript bridge: window.Capacitor.Plugins.PillAlarm */
@CapacitorPlugin(name = "PillAlarm")
public class PillAlarmPlugin extends Plugin {

    private BroadcastReceiver actionReceiver;

    @Override
    public void load() {
        super.load();
        actionReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                JSObject data = new JSObject();
                data.put("action", intent != null ? intent.getStringExtra("action") : "");
                notifyListeners("alarmAction", data);
            }
        };
        ContextCompat.registerReceiver(
            getContext(),
            actionReceiver,
            new IntentFilter(PillAlarmScheduler.ACTION_ALARM_ACTION_QUEUED),
            ContextCompat.RECEIVER_NOT_EXPORTED
        );
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (PillAlarmScheduler.hasPendingActions(getContext())) {
            JSObject data = new JSObject();
            data.put("action", "resume");
            notifyListeners("alarmAction", data);
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (actionReceiver != null) {
            try {
                getContext().unregisterReceiver(actionReceiver);
            } catch (Exception ignored) {}
            actionReceiver = null;
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void schedule(PluginCall call) {
        JSArray arr = call.getArray("alarms");
        List<PillAlarmScheduler.Alarm> list = new ArrayList<>();
        try {
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.getJSONObject(i);
                    String body = o.optString("body", "Time for your medicines.");
                    String doseIdsJson = o.optString("doseIdsJson", "[]");
                    list.add(
                        new PillAlarmScheduler.Alarm(
                            o.getInt("id"),
                            o.getLong("at"),
                            o.optString("title", "PillPal Medicine Reminder"),
                            body,
                            o.optString("speechText", body),
                            o.optString("speechLocale", "en-US"),
                            o.optString("fallbackSpeech", body),
                            o.optBoolean("speakEnabled", true),
                            doseIdsJson
                        )
                    );
                }
            }
        } catch (Exception e) {
            call.reject("Invalid alarms: " + e.getMessage());
            return;
        }
        int armed = PillAlarmScheduler.replaceAll(getContext(), list);
        JSObject ret = status(getContext());
        ret.put("scheduled", armed);
        call.resolve(ret);
    }

    @PluginMethod
    public void scheduleTest(PluginCall call) {
        int seconds = call.getInt("seconds", 10);
        String speechText = call.getString("speechText", "PillPal test reminder. Please take your scheduled medicine.");
        String speechLocale = call.getString("speechLocale", "en-US");
        String fallbackSpeech = call.getString("fallbackSpeech", "PillPal test reminder. Please take your scheduled medicine.");
        PillAlarmScheduler.armTest(getContext(), System.currentTimeMillis() + seconds * 1000L, speechText, speechLocale, fallbackSpeech);
        call.resolve(status(getContext()));
    }

    @PluginMethod
    public void consumePendingActions(PluginCall call) {
        JSONArray actions = PillAlarmScheduler.consumePendingActions(getContext());
        JSObject ret = new JSObject();
        ret.put("actions", actions);
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelAll(PluginCall call) {
        PillAlarmScheduler.replaceAll(getContext(), new ArrayList<>());
        call.resolve(status(getContext()));
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(status(getContext()));
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        Context ctx = getContext();
        Intent i;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + ctx.getPackageName()));
        } else {
            i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.getPackageName()));
        }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(i);
        } catch (ActivityNotFoundException e) {
            Intent details = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.getPackageName()));
            details.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(details);
        }
        call.resolve();
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Context ctx = getContext();
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.getPackageName()));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(i);
        call.resolve();
    }

    @PluginMethod
    public void openFullScreenIntentSettings(PluginCall call) {
        Context ctx = getContext();
        Intent i;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            i = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + ctx.getPackageName()));
        } else {
            i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.getPackageName()));
        }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(i);
        } catch (ActivityNotFoundException e) {
            Intent details = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.getPackageName()));
            details.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(details);
        }
        call.resolve();
    }

    static JSObject status(Context ctx) {
        JSObject ret = new JSObject();
        List<PillAlarmScheduler.Alarm> alarms = PillAlarmScheduler.load(ctx);
        long next = 0;
        long now = System.currentTimeMillis();
        int count = 0;
        for (PillAlarmScheduler.Alarm a : alarms) {
            if (a.at <= now) continue;
            count++;
            if (next == 0 || a.at < next) next = a.at;
        }
        ret.put("count", count);
        ret.put("nextAt", next);
        ret.put("exactAllowed", PillAlarmScheduler.canScheduleExact(ctx));
        ret.put("notificationsEnabled", NotificationManagerCompat.from(ctx).areNotificationsEnabled());
        boolean fullScreenIntentAllowed = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            fullScreenIntentAllowed = nm != null && nm.canUseFullScreenIntent();
        }
        ret.put("fullScreenIntentAllowed", fullScreenIntentAllowed);
        boolean batteryUnrestricted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            batteryUnrestricted = pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        }
        ret.put("batteryUnrestricted", batteryUnrestricted);
        ret.put("lastFiredAt", PillAlarmScheduler.getLastFired(ctx));
        String err = PillAlarmScheduler.getLastError(ctx);
        if (err != null) ret.put("lastError", err);
        ret.put("manufacturer", Build.MANUFACTURER);
        ret.put("sdk", Build.VERSION.SDK_INT);
        return ret;
    }
}
