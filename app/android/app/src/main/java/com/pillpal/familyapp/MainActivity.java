package com.pillpal.familyapp;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Native exact-alarm reminders (AlarmManager.setAlarmClock) — see PillAlarmScheduler.
        registerPlugin(PillAlarmPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
