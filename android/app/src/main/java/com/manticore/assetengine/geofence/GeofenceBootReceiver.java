package com.manticore.assetengine.geofence;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * OS geofences do not survive a reboot, so re-register the stored fences
 * after the device boots.
 */
public class GeofenceBootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) return;
        GeofenceStore.registerAll(context);
    }
}
