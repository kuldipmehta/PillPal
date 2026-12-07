package com.pillpal.familyapp;

import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.audiofx.LoudnessEnhancer;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Log;
import java.util.Locale;

/**
 * Persistent foreground alarm service triggered when a PillPal dose alarm fires.
 * Plays PillPal's own loud application chime directly (no harsh system clock ringtone) followed by
 * louder spoken medicine reminders at max STREAM_ALARM volume until the user taps Taken or Snooze.
 */
public class PillVoiceService extends Service implements TextToSpeech.OnInitListener {

    private static final int FOREGROUND_ID = PillAlarmScheduler.FOREGROUND_ALARM_ID;
    private static final long MAX_DURATION_MS = 180_000L;
    private static final long CHIME_BURST_MS = 1950L;
    private static final long LOOP_GAP_MS = 1100L;

    private TextToSpeech tts;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private Handler handler;
    private Vibrator vibrator;
    private MediaPlayer chimePlayer;
    private LoudnessEnhancer loudnessEnhancer;

    private int alarmId = 0;
    private String title = "PillPal Medicine Reminder";
    private String body = "Time for your scheduled medicines.";
    private String speechText = "";
    private String speechLocale = "en-US";
    private String fallbackSpeech = "";
    private String doseIdsJson = "[]";
    private boolean speakEnabled = true;

    private boolean ttsReady = false;
    private boolean chimeInProgress = false;
    private boolean stopped = false;
    private int savedAlarmVolume = -1;
    private String activeTextToSpeak = "";

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        stopped = false;
        chimeInProgress = false;
        if (handler == null) handler = new Handler(Looper.getMainLooper());
        handler.removeCallbacksAndMessages(null);
        stopChimePlayer();

        if (intent != null) {
            alarmId = intent.getIntExtra(PillAlarmScheduler.EXTRA_ID, 0);
            String t = intent.getStringExtra(PillAlarmScheduler.EXTRA_TITLE);
            String b = intent.getStringExtra(PillAlarmScheduler.EXTRA_BODY);
            speechText = safe(intent.getStringExtra(PillAlarmScheduler.EXTRA_SPEECH_TEXT));
            speechLocale = safe(intent.getStringExtra(PillAlarmScheduler.EXTRA_SPEECH_LOCALE));
            fallbackSpeech = safe(intent.getStringExtra(PillAlarmScheduler.EXTRA_FALLBACK_SPEECH));
            String dj = intent.getStringExtra(PillAlarmScheduler.EXTRA_DOSE_IDS);
            speakEnabled = intent.getBooleanExtra(PillAlarmScheduler.EXTRA_SPEAK_ENABLED, true);

            if (t != null && !t.isEmpty()) title = t;
            if (b != null && !b.isEmpty()) body = b;
            if (dj != null && !dj.isEmpty()) doseIdsJson = dj;
        }

        if (fallbackSpeech.isEmpty()) fallbackSpeech = body;
        if (speechText.isEmpty()) speechText = body;
        if (speechLocale.isEmpty()) speechLocale = "en-US";

        Notification notif = PillAlarmScheduler.buildAlarmNotification(
            this, alarmId, title, body, speechText, speechLocale, fallbackSpeech, doseIdsJson
        );

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(FOREGROUND_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(FOREGROUND_ID, notif);
        }

        boostAlarmVolume();
        startContinuousVibration();
        requestAudioFocus();
        handler.postDelayed(this::finishService, MAX_DURATION_MS);

        if (speakEnabled) {
            ttsReady = false;
            if (tts != null) {
                tts.shutdown();
                tts = null;
            }
            try {
                tts = new TextToSpeech(this, this);
            } catch (Exception e) {
                Log.e(PillAlarmScheduler.TAG, "Failed to initialize TextToSpeech", e);
            }
        }

        // Play PillPal's custom louder application ring directly (instead of system alarm ringtone), then speak.
        playChimeThenSpeak();

        return START_STICKY;
    }

    @Override
    public void onInit(int status) {
        if (stopped) return;
        if (status != TextToSpeech.SUCCESS || tts == null) {
            Log.w(PillAlarmScheduler.TAG, "TTS init failed (" + status + "), continuing with PillPal app chime.");
            return;
        }

        Locale target = Locale.forLanguageTag(speechLocale.isEmpty() ? "en-US" : speechLocale);
        int avail = tts.isLanguageAvailable(target);
        activeTextToSpeak = speechText;
        if (avail < TextToSpeech.LANG_AVAILABLE) {
            target = Locale.US;
            activeTextToSpeak = fallbackSpeech;
        }
        tts.setLanguage(target);
        tts.setSpeechRate(0.90f);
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
                if ("pillpal_loop_utter".equals(utteranceId) && !stopped && handler != null) {
                    handler.postDelayed(PillVoiceService.this::playChimeThenSpeak, LOOP_GAP_MS);
                }
            }

            @Override
            public void onError(String utteranceId) {
                if (!stopped && handler != null) {
                    handler.postDelayed(PillVoiceService.this::playChimeThenSpeak, LOOP_GAP_MS);
                }
            }
        });

        ttsReady = true;
        // If initial app chime burst already finished while TTS was loading, speak immediately.
        if (!chimeInProgress) {
            speakCycle();
        }
    }

    private void playChimeThenSpeak() {
        if (stopped || handler == null) return;
        chimeInProgress = true;
        startChimePlayer();
        handler.postDelayed(() -> {
            chimeInProgress = false;
            stopChimePlayer();
            if (!stopped && handler != null) {
                speakCycle();
            }
        }, CHIME_BURST_MS);
    }

    private void speakCycle() {
        if (stopped || handler == null) return;
        if (speakEnabled && ttsReady && tts != null) {
            Bundle params = new Bundle();
            params.putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_ALARM);
            params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f);
            tts.speak(activeTextToSpeak, TextToSpeech.QUEUE_FLUSH, params, "pillpal_loop_utter");
        } else {
            handler.postDelayed(this::playChimeThenSpeak, LOOP_GAP_MS);
        }
    }

    private void startChimePlayer() {
        stopChimePlayer();
        try (AssetFileDescriptor afd = getResources().openRawResourceFd(R.raw.pillpal_chime)) {
            if (afd == null) return;
            chimePlayer = new MediaPlayer();
            chimePlayer.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                chimePlayer.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build());
            } else {
                chimePlayer.setAudioStreamType(AudioManager.STREAM_ALARM);
            }
            chimePlayer.setVolume(1.0f, 1.0f);
            chimePlayer.setLooping(false);
            chimePlayer.prepare();
            try {
                loudnessEnhancer = new LoudnessEnhancer(chimePlayer.getAudioSessionId());
                loudnessEnhancer.setTargetGain(650); // +6.5 dB clear application ring boost
                loudnessEnhancer.setEnabled(true);
            } catch (Exception ignored) {}
            chimePlayer.start();
        } catch (Exception e) {
            Log.w(PillAlarmScheduler.TAG, "Could not play custom PillPal chime", e);
            stopChimePlayer();
        }
    }

    private void stopChimePlayer() {
        if (loudnessEnhancer != null) {
            try {
                loudnessEnhancer.release();
            } catch (Exception ignored) {}
            loudnessEnhancer = null;
        }
        if (chimePlayer != null) {
            try {
                if (chimePlayer.isPlaying()) chimePlayer.stop();
            } catch (Exception ignored) {}
            try {
                chimePlayer.release();
            } catch (Exception ignored) {}
            chimePlayer = null;
        }
    }

    private void boostAlarmVolume() {
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (audioManager == null) return;
        try {
            int max = audioManager.getStreamMaxVolume(AudioManager.STREAM_ALARM);
            if (savedAlarmVolume < 0) {
                savedAlarmVolume = audioManager.getStreamVolume(AudioManager.STREAM_ALARM);
            }
            if (max > 0) {
                audioManager.setStreamVolume(AudioManager.STREAM_ALARM, max, 0);
            }
        } catch (SecurityException se) {
            Log.w(PillAlarmScheduler.TAG, "Could not adjust STREAM_ALARM volume (DND policy)", se);
        } catch (Exception ignored) {}
    }

    private void restoreAlarmVolume() {
        if (audioManager != null && savedAlarmVolume >= 0) {
            try {
                audioManager.setStreamVolume(AudioManager.STREAM_ALARM, savedAlarmVolume, 0);
            } catch (Exception ignored) {}
            savedAlarmVolume = -1;
        }
    }

    private void startContinuousVibration() {
        stopVibration();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) vibrator = vm.getDefaultVibrator();
            } else {
                vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vibrator == null || !vibrator.hasVibrator()) return;

            long[] pattern = new long[] { 0, 700, 350, 700, 900 };
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                VibrationEffect effect = VibrationEffect.createWaveform(pattern, 0);
                VibrationAttributes attrs = new VibrationAttributes.Builder()
                    .setUsage(VibrationAttributes.USAGE_ALARM)
                    .build();
                vibrator.vibrate(effect, attrs);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                VibrationEffect effect = VibrationEffect.createWaveform(pattern, 0);
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                vibrator.vibrate(effect, attrs);
            } else {
                vibrator.vibrate(pattern, 0);
            }
        } catch (Exception e) {
            Log.w(PillAlarmScheduler.TAG, "Could not start alarm vibration", e);
        }
    }

    private void stopVibration() {
        if (vibrator != null) {
            try {
                vibrator.cancel();
            } catch (Exception ignored) {}
        }
    }

    private void requestAudioFocus() {
        if (audioManager == null) audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build();
            focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(attrs)
                .build();
            audioManager.requestAudioFocus(focusRequest);
        }
    }

    private void finishService() {
        stopped = true;
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        stopped = true;
        if (handler != null) handler.removeCallbacksAndMessages(null);
        stopChimePlayer();
        stopVibration();
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
        }
        restoreAlarmVolume();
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
