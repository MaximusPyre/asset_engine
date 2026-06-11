package com.manticore.assetengine.geofence;

import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import com.google.android.gms.location.Geofence;
import com.google.android.gms.location.GeofencingClient;
import com.google.android.gms.location.GeofencingRequest;
import com.google.android.gms.location.LocationServices;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * SharedPreferences-backed registry of active geofences, shared between the
 * Capacitor plugin, the geofence transition receiver, and the boot receiver.
 *
 * The JS layer owns the decision of WHICH buildings get fences (only those
 * with carried containers that still need a transfer); this class just
 * persists them and mirrors them into the OS GeofencingClient.
 */
public final class GeofenceStore {

    private static final String PREFS = "manticore_geofence";
    private static final String KEY_FENCES = "fences";
    private static final String KEY_PENDING = "pending_arrival";
    private static final String KEY_COOLDOWN_PREFIX = "cooldown.";

    /** Mirrors ARRIVAL_COOLDOWN_MS in src/features/location/config.ts. */
    public static final long ARRIVAL_COOLDOWN_MS = 30L * 60L * 1000L;

    /** How quickly the OS should report an entry (ms). */
    private static final int NOTIFICATION_RESPONSIVENESS_MS = 30_000;

    private GeofenceStore() {}

    /** One registered arrival fence (a building with carried gear inbound). */
    public static final class Fence {
        public final String id;
        public final String label;
        public final double latitude;
        public final double longitude;
        public final float radius;
        public final String notifyTitle;
        public final String notifyBody;

        public Fence(
            String id,
            String label,
            double latitude,
            double longitude,
            float radius,
            String notifyTitle,
            String notifyBody
        ) {
            this.id = id;
            this.label = label;
            this.latitude = latitude;
            this.longitude = longitude;
            this.radius = radius;
            this.notifyTitle = notifyTitle;
            this.notifyBody = notifyBody;
        }

        JSONObject toJson() throws JSONException {
            JSONObject o = new JSONObject();
            o.put("id", id);
            o.put("label", label);
            o.put("latitude", latitude);
            o.put("longitude", longitude);
            o.put("radius", radius);
            o.put("notifyTitle", notifyTitle);
            o.put("notifyBody", notifyBody);
            return o;
        }

        static Fence fromJson(JSONObject o) throws JSONException {
            return new Fence(
                o.getString("id"),
                o.optString("label", ""),
                o.getDouble("latitude"),
                o.getDouble("longitude"),
                (float) o.optDouble("radius", 100),
                o.optString("notifyTitle", "You arrived"),
                o.optString("notifyBody", "Move your mobile containers here?")
            );
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // ---------------------------------------------------------------- fences

    public static void saveFences(Context context, List<Fence> fences) {
        JSONArray arr = new JSONArray();
        for (Fence f : fences) {
            try {
                arr.put(f.toJson());
            } catch (JSONException ignored) {
            }
        }
        prefs(context).edit().putString(KEY_FENCES, arr.toString()).apply();
    }

    public static List<Fence> getFences(Context context) {
        List<Fence> out = new ArrayList<>();
        String raw = prefs(context).getString(KEY_FENCES, null);
        if (raw == null) return out;
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                out.add(Fence.fromJson(arr.getJSONObject(i)));
            }
        } catch (JSONException ignored) {
        }
        return out;
    }

    public static Fence findFence(Context context, String id) {
        for (Fence f : getFences(context)) {
            if (f.id.equals(id)) return f;
        }
        return null;
    }

    // ------------------------------------------------------------- cooldowns

    /** True when this fence triggered within the cooldown window. */
    public static boolean isCoolingDown(Context context, String fenceId, long nowMs) {
        long last = prefs(context).getLong(KEY_COOLDOWN_PREFIX + fenceId, 0L);
        return nowMs - last < ARRIVAL_COOLDOWN_MS;
    }

    public static void markTriggered(Context context, String fenceId, long nowMs) {
        prefs(context).edit().putLong(KEY_COOLDOWN_PREFIX + fenceId, nowMs).apply();
    }

    // -------------------------------------------------------- pending arrival

    public static void setPendingArrival(Context context, String buildingId) {
        prefs(context).edit().putString(KEY_PENDING, buildingId).apply();
    }

    /** Returns and clears the pending arrival building id, if any. */
    public static String consumePendingArrival(Context context) {
        SharedPreferences p = prefs(context);
        String id = p.getString(KEY_PENDING, null);
        if (id != null) {
            p.edit().remove(KEY_PENDING).apply();
        }
        return id;
    }

    // ------------------------------------------------------- OS registration

    public static PendingIntent geofencePendingIntent(Context context) {
        Intent intent = new Intent(context, GeofenceBroadcastReceiver.class);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        // GeofencingClient fills in the broadcast intent, so it must stay mutable.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            flags |= PendingIntent.FLAG_MUTABLE;
        }
        return PendingIntent.getBroadcast(context, 9001, intent, flags);
    }

    /**
     * Replace all OS geofences with the currently stored fences.
     * Safe to call without location permission (it just no-ops).
     */
    @SuppressLint("MissingPermission")
    public static void registerAll(Context context) {
        GeofencingClient client = LocationServices.getGeofencingClient(context);
        PendingIntent pi = geofencePendingIntent(context);
        List<Fence> fences = getFences(context);

        try {
            client.removeGeofences(pi);
            if (fences.isEmpty()) return;

            List<Geofence> geofences = new ArrayList<>();
            for (Fence f : fences) {
                geofences.add(
                    new Geofence.Builder()
                        .setRequestId(f.id)
                        .setCircularRegion(f.latitude, f.longitude, f.radius)
                        .setExpirationDuration(Geofence.NEVER_EXPIRE)
                        .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER)
                        .setNotificationResponsiveness(NOTIFICATION_RESPONSIVENESS_MS)
                        .build()
                );
            }

            GeofencingRequest request = new GeofencingRequest.Builder()
                .setInitialTrigger(GeofencingRequest.INITIAL_TRIGGER_ENTER)
                .addGeofences(geofences)
                .build();

            client.addGeofences(request, pi);
        } catch (SecurityException ignored) {
            // Location permission revoked — JS surfaces this in Settings.
        }
    }
}
