package com.pillpal.familyapp;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Re-arms PillPal alarms after reboot, app update, clock change or time-zone change. */
public class PillAlarmBootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        PillAlarmScheduler.rearmAll(context);
    }
}
