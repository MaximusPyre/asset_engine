package com.manticore.assetengine.geofence;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.core.app.NotificationCompat;

import com.google.android.gms.location.Geofence;
import com.google.android.gms.location.GeofencingEvent;

import java.util.List;

/**
 * Fired by the OS GeofencingClient on geofence entry — including when the app
 * is backgrounded or fully killed. Posts an arrival notification that deep
 * links back into the arrival transfer flow, or hands the event straight to
 * the running app when it is in the foreground.
 */
public class GeofenceBroadcastReceiver extends BroadcastReceiver {

    public static final String EXTRA_BUILDING_ID = "geofenceBuildingId";
    private static final String CHANNEL_ID = "arrivals";

    @Override
    public void onReceive(Context context, Intent intent) {
        GeofencingEvent event = GeofencingEvent.fromIntent(intent);
        if (event == null || event.hasError()) return;

        int transition = event.getGeofenceTransition();
        if (transition != Geofence.GEOFENCE_TRANSITION_ENTER) return;

        List<Geofence> triggering = event.getTriggeringGeofences();
        if (triggering == null) return;

        long now = System.currentTimeMillis();
        for (Geofence geofence : triggering) {
            handleEnter(context, geofence.getRequestId(), now);
        }
    }

    private void handleEnter(Context context, String fenceId, long nowMs) {
        if (GeofenceStore.isCoolingDown(context, fenceId, nowMs)) return;

        GeofenceStore.Fence fence = GeofenceStore.findFence(context, fenceId);
        if (fence == null) return;

        GeofenceStore.markTriggered(context, fenceId, nowMs);

        // App in foreground with a live bridge → open the arrival modal directly.
        if (ManticoreGeofencePlugin.notifyArrivalIfActive(fenceId)) return;

        postArrivalNotification(context, fence);
    }

    private void postArrivalNotification(Context context, GeofenceStore.Fence fence) {
        NotificationManager manager =
            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Arrival reminders",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Reminders to transfer gear when you arrive at a saved location");
            manager.createNotificationChannel(channel);
        }

        Intent launch = context
            .getPackageManager()
            .getLaunchIntentForPackage(context.getPackageName());
        if (launch == null) return;
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        launch.putExtra(EXTRA_BUILDING_ID, fence.id);

        int requestCode = Math.abs(fence.id.hashCode() % 100000);
        PendingIntent contentIntent = PendingIntent.getActivity(
            context,
            requestCode,
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification notification = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(context.getApplicationInfo().icon)
            .setContentTitle(fence.notifyTitle)
            .setContentText(fence.notifyBody)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(fence.notifyBody))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(contentIntent)
            .build();

        manager.notify(requestCode, notification);
    }
}
