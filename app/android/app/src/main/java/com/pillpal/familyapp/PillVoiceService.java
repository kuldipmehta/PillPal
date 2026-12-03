package com.pillpal.familyapp;

import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import java.util.Locale;

/**
 * Short-lived foreground service triggered when a PillPal dose alarm fires.
 * Speaks the scheduled tablet name(s), dosage, and meal instruction in the user's app language.
 */
public class PillVoiceService extends Service implements TextToSpeech.OnInitListener {

    private static final int FOREGROUND_ID = 79001;
    private static final long MAX_DURATION_MS = 28_000L;

    private TextToSpeech tts;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private Handler handler;
    private String speechText = "";
    private String speechLocale = "en-US";
    private String fallbackSpeech = "";
    private Ringtone fallbackTone;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String title = intent != null ? intent.getStringExtra(PillAlarmScheduler.EXTRA_TITLE) : null;
        String body = intent != null ? intent.getStringExtra(PillAlarmScheduler.EXTRA_BODY) : null;
        speechText = intent != null ? safe(intent.getStringExtra(PillAlarmScheduler.EXTRA_SPEECH_TEXT)) : "";
        speechLocale = intent != null ? safe(intent.getStringExtra(PillAlarmScheduler.EXTRA_SPEECH_LOCALE)) : "en-US";
        fallbackSpeech = intent != null ? safe(intent.getStringExtra(PillAlarmScheduler.EXTRA_FALLBACK_SPEECH)) : "";

        if (title == null || title.isEmpty()) title = "PillPal Medicine Reminder";
        if (body == null || body.isEmpty()) body = speechText.isEmpty() ? "Time for your medicine." : speechText;
        if (fallbackSpeech.isEmpty()) fallbackSpeech = body;
        if (speechText.isEmpty()) speechText = body;

        PillAlarmScheduler.ensureChannel(this);
        Notification notif = new NotificationCompat.Builder(this, PillAlarmScheduler.CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_pillpal)
            .setColor(0xFF0C625B)
            .setContentTitle(title)
            .setContentText(body)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setSilent(true)
            .setContentIntent(PillAlarmScheduler.openAppIntent(this, 79002))
            .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(FOREGROUND_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(FOREGROUND_ID, notif);
        }

        handler = new Handler(Looper.getMainLooper());
        handler.postDelayed(this::finishService, MAX_DURATION_MS);

        if (tts != null) {
            tts.shutdown();
            tts = null;
        }
        try {
            tts = new TextToSpeech(this, this);
        } catch (Exception e) {
            Log.e(PillAlarmScheduler.TAG, "Failed to initialize TextToSpeech", e);
            playFallbackTone();
        }

        return START_NOT_STICKY;
    }

    @Override
    public void onInit(int status) {
        if (status != TextToSpeech.SUCCESS || tts == null) {
            Log.w(PillAlarmScheduler.TAG, "TTS init failed (" + status + "), falling back to notification chime.");
            playFallbackTone();
            return;
        }

        requestAudioFocus();
        Locale target = Locale.forLanguageTag(speechLocale.isEmpty() ? "en-US" : speechLocale);
        int avail = tts.isLanguageAvailable(target);
        String textToSpeak = speechText;
        if (avail < TextToSpeech.LANG_AVAILABLE) {
            target = Locale.US;
            textToSpeak = fallbackSpeech;
        }
        tts.setLanguage(target);
        tts.setSpeechRate(0.9f);
        tts.setPitch(1.0f);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            tts.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build());
        }

        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String utteranceId) {}

            @Override
            public void onDone(String utteranceId) {
                if ("pillpal_utter_2".equals(utteranceId)) {
                    handler.post(PillVoiceService.this::finishService);
                }
            }

            @Override
            public void onError(String utteranceId) {
                handler.post(PillVoiceService.this::playFallbackTone);
            }
        });

        Bundle params = new Bundle();
        params.putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_ALARM);
        tts.speak(textToSpeak, TextToSpeech.QUEUE_FLUSH, params, "pillpal_utter_1");
        tts.playSilentUtterance(650L, TextToSpeech.QUEUE_ADD, "pillpal_pause");
        tts.speak(textToSpeak, TextToSpeech.QUEUE_ADD, params, "pillpal_utter_2");
    }

    private void requestAudioFocus() {
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build();
            focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(attrs)
                .build();
            audioManager.requestAudioFocus(focusRequest);
        }
    }

    private void playFallbackTone() {
        try {
            Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (uri != null) {
                fallbackTone = RingtoneManager.getRingtone(this, uri);
                if (fallbackTone != null) fallbackTone.play();
            }
        } catch (Exception ignored) {}
        if (handler != null) handler.postDelayed(this::finishService, 3500L);
    }

    private void finishService() {
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (handler != null) handler.removeCallbacksAndMessages(null);
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
        }
        if (fallbackTone != null && fallbackTone.isPlaying()) {
            fallbackTone.stop();
        }
        if (audioManager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
            audioManager.abandonAudioFocusRequest(focusRequest);
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private static String safe(String s) {
        return s == null ? "" : s.trim();
    }
}
