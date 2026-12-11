package com.pillpal.familyapp;

import android.animation.ObjectAnimator;
import android.animation.PropertyValuesHolder;
import android.animation.ValueAnimator;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

/**
 * Full-screen lock-screen reminder UI shown when a medicine dose alarm fires.
 * Displays Taken and Snooze actions directly over the lock screen while PillVoiceService rings and vibrates.
 */
public class PillAlarmActivity extends AppCompatActivity {

    private int alarmId = 0;
    private String title = "PillPal Medicine Reminder";
    private String body = "Time for your scheduled medicines.";
    private String speechText = "";
    private String speechLocale = "en-US";
    private String fallbackSpeech = "";
    private String doseIdsJson = "[]";
    private ObjectAnimator pulseAnim;
    private PowerManager.WakeLock screenWakeLock;

    private final BroadcastReceiver dismissReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (PillAlarmScheduler.ACTION_ALARM_DISMISSED.equals(intent.getAction())) {
                finishAndRemoveSafe();
            }
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        configureLockScreenFlags();
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_pill_alarm);
        acquireBriefScreenWakeLock();

        readIntentExtras(getIntent());
        bindViews();

        ContextCompat.registerReceiver(
            this,
            dismissReceiver,
            new IntentFilter(PillAlarmScheduler.ACTION_ALARM_DISMISSED),
            ContextCompat.RECEIVER_NOT_EXPORTED
        );
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        configureLockScreenFlags();
        acquireBriefScreenWakeLock();
        readIntentExtras(intent);
        bindViews();
    }

    private void configureLockScreenFlags() {
        // Show directly over the keyguard without prompting to unlock first.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        getWindow().addFlags(
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_ALLOW_LOCK_WHILE_SCREEN_ON
        );
    }

    @SuppressWarnings("deprecation")
    private void acquireBriefScreenWakeLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm == null) return;
            if (screenWakeLock != null && screenWakeLock.isHeld()) {
                screenWakeLock.release();
            }
            screenWakeLock = pm.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK
                    | PowerManager.ACQUIRE_CAUSES_WAKEUP
                    | PowerManager.ON_AFTER_RELEASE,
                "PillPal:AlarmScreenWake"
            );
            screenWakeLock.setReferenceCounted(false);
            screenWakeLock.acquire(15_000L);
        } catch (Exception ignored) {}
    }

    private void readIntentExtras(Intent intent) {
        if (intent == null) return;
        alarmId = intent.getIntExtra(PillAlarmScheduler.EXTRA_ID, 0);
        String t = intent.getStringExtra(PillAlarmScheduler.EXTRA_TITLE);
        String b = intent.getStringExtra(PillAlarmScheduler.EXTRA_BODY);
        String st = intent.getStringExtra(PillAlarmScheduler.EXTRA_SPEECH_TEXT);
        String sl = intent.getStringExtra(PillAlarmScheduler.EXTRA_SPEECH_LOCALE);
        String fs = intent.getStringExtra(PillAlarmScheduler.EXTRA_FALLBACK_SPEECH);
        String dj = intent.getStringExtra(PillAlarmScheduler.EXTRA_DOSE_IDS);

        if (t != null && !t.isEmpty()) title = t;
        if (b != null && !b.isEmpty()) body = b;
        speechText = st != null && !st.isEmpty() ? st : body;
        speechLocale = sl != null && !sl.isEmpty() ? sl : "en-US";
        fallbackSpeech = fs != null && !fs.isEmpty() ? fs : body;
        doseIdsJson = dj != null && !dj.isEmpty() ? dj : "[]";
    }

    private void bindViews() {
        TextView titleView = findViewById(R.id.pillAlarmTitle);
        TextView bodyView = findViewById(R.id.pillAlarmBody);
        Button takenBtn = findViewById(R.id.pillAlarmTakenBtn);
        Button snoozeBtn = findViewById(R.id.pillAlarmSnoozeBtn);
        Button replayBtn = findViewById(R.id.pillAlarmReplayBtn);
        View halo = findViewById(R.id.pillAlarmPulseHalo);

        titleView.setText(title);
        bodyView.setText(body);
        boolean isMultiLine = body != null && (body.contains("\n") || body.contains("• "));
        bodyView.setGravity(isMultiLine ? Gravity.START : Gravity.CENTER);
        bodyView.setTextSize(TypedValue.COMPLEX_UNIT_SP, isMultiLine ? 15.5f : 17f);

        if (pulseAnim != null) pulseAnim.cancel();
        pulseAnim = ObjectAnimator.ofPropertyValuesHolder(
            halo,
            PropertyValuesHolder.ofFloat(View.SCALE_X, 1f, 1.12f, 1f),
            PropertyValuesHolder.ofFloat(View.SCALE_Y, 1f, 1.12f, 1f)
        );
        pulseAnim.setDuration(1100L);
        pulseAnim.setRepeatCount(ValueAnimator.INFINITE);
        pulseAnim.start();

        takenBtn.setOnClickListener(v -> {
            PillAlarmReceiver.handleUserResponse(
                this,
                alarmId,
                doseIdsJson,
                "taken",
                title,
                body,
                speechText,
                speechLocale,
                fallbackSpeech
            );
            finishAndRemoveSafe();
        });

        snoozeBtn.setOnClickListener(v -> {
            PillAlarmReceiver.handleUserResponse(
                this,
                alarmId,
                doseIdsJson,
                "snooze",
                title,
                body,
                speechText,
                speechLocale,
                fallbackSpeech
            );
            finishAndRemoveSafe();
        });

        replayBtn.setOnClickListener(v -> {
            Intent svc = new Intent(this, PillVoiceService.class);
            svc.putExtra(PillAlarmScheduler.EXTRA_ID, alarmId);
            svc.putExtra(PillAlarmScheduler.EXTRA_TITLE, title);
            svc.putExtra(PillAlarmScheduler.EXTRA_BODY, body);
            svc.putExtra(PillAlarmScheduler.EXTRA_SPEECH_TEXT, speechText);
            svc.putExtra(PillAlarmScheduler.EXTRA_SPEECH_LOCALE, speechLocale);
            svc.putExtra(PillAlarmScheduler.EXTRA_FALLBACK_SPEECH, fallbackSpeech);
            svc.putExtra(PillAlarmScheduler.EXTRA_DOSE_IDS, doseIdsJson);
            ContextCompat.startForegroundService(this, svc);
        });
    }

    private void finishAndRemoveSafe() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            finishAndRemoveTask();
        } else {
            finish();
        }
    }

    @Override
    protected void onDestroy() {
        if (pulseAnim != null) pulseAnim.cancel();
        try {
            if (screenWakeLock != null && screenWakeLock.isHeld()) screenWakeLock.release();
        } catch (Exception ignored) {}
        try {
            unregisterReceiver(dismissReceiver);
        } catch (Exception ignored) {}
        super.onDestroy();
    }
}
