package com.manticore.assetengine.geofence;

import android.Manifest;
import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Native bridge for true background geofencing.
 *
 * The JS layer decides which buildings deserve fences (only those with
 * carried gear inbound) and calls {@link #syncGeofences} whenever buildings
 * or carrying state change. The OS then wakes
 * {@link GeofenceBroadcastReceiver} on entry — even with the app killed.
 */
@CapacitorPlugin(
    name = "ManticoreGeofence",
    permissions = {
        @Permission(
            alias = ManticoreGeofencePlugin.ALIAS_LOCATION,
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            }
        ),
        @Permission(
            alias = ManticoreGeofencePlugin.ALIAS_BACKGROUND,
            strings = { Manifest.permission.ACCESS_BACKGROUND_LOCATION }
        )
    }
)
public class ManticoreGeofencePlugin extends Plugin {

    static final String ALIAS_LOCATION = "location";
    static final String ALIAS_BACKGROUND = "backgroundLocation";

    private static ManticoreGeofencePlugin instance;

    @Override
    public void load() {
        instance = this;
        if (getActivity() != null) {
            handleArrivalIntent(getActivity().getIntent());
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handleArrivalIntent(intent);
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) instance = null;
        super.handleOnDestroy();
    }

    /** Notification tap → stash the building id and ping JS. */
    private void handleArrivalIntent(Intent intent) {
        if (intent == null) return;
        String buildingId = intent.getStringExtra(GeofenceBroadcastReceiver.EXTRA_BUILDING_ID);
        if (buildingId == null) return;
        intent.removeExtra(GeofenceBroadcastReceiver.EXTRA_BUILDING_ID);
        GeofenceStore.setPendingArrival(getContext(), buildingId);
        JSObject data = new JSObject();
        data.put("buildingId", buildingId);
        notifyListeners("arrival", data, true);
    }

    /**
     * Called by the receiver when a fence fires while the app is in the
     * foreground; delivers the arrival as a JS event instead of a
     * notification. Returns false when the app is not in the foreground.
     */
    static boolean notifyArrivalIfActive(String buildingId) {
        ManticoreGeofencePlugin plugin = instance;
        if (plugin == null || plugin.getBridge() == null) return false;

        ActivityManager.RunningAppProcessInfo state = new ActivityManager.RunningAppProcessInfo();
        ActivityManager.getMyMemoryState(state);
        if (state.importance != ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND) {
            return false;
        }

        JSObject data = new JSObject();
        data.put("buildingId", buildingId);
        plugin.notifyListeners("arrival", data, true);
        return true;
    }

    // ----------------------------------------------------------- JS methods

    @PluginMethod
    public void syncGeofences(PluginCall call) {
        JSArray fencesArg = call.getArray("fences");
        if (fencesArg == null) {
            call.reject("fences array is required");
            return;
        }

        List<GeofenceStore.Fence> fences = new ArrayList<>();
        try {
            for (int i = 0; i < fencesArg.length(); i++) {
                JSONObject o = fencesArg.getJSONObject(i);
                fences.add(
                    new GeofenceStore.Fence(
                        o.getString("id"),
                        o.optString("label", ""),
                        o.getDouble("latitude"),
                        o.getDouble("longitude"),
                        (float) o.optDouble("radius", 100),
                        o.optString("notifyTitle", "You arrived"),
                        o.optString("notifyBody", "Move your mobile containers here?")
                    )
                );
            }
        } catch (JSONException e) {
            call.reject("Invalid fence payload: " + e.getMessage());
            return;
        }

        GeofenceStore.saveFences(getContext(), fences);
        GeofenceStore.registerAll(getContext());

        JSObject result = new JSObject();
        result.put("registered", fences.size());
        call.resolve(result);
    }

    @PluginMethod
    public void getPendingArrival(PluginCall call) {
        String buildingId = GeofenceStore.consumePendingArrival(getContext());
        JSObject result = new JSObject();
        result.put("buildingId", buildingId);
        call.resolve(result);
    }

    @PluginMethod
    public void checkBackgroundPermission(PluginCall call) {
        call.resolve(permissionStates());
    }

    @PluginMethod
    public void requestBackgroundPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || isBackgroundGranted()) {
            call.resolve(permissionStates());
            return;
        }
        // Android 10: normal runtime dialog. Android 11+: the system opens the
        // app's location settings page where the user picks "Allow all the time".
        requestPermissionForAlias(ALIAS_BACKGROUND, call, "backgroundPermissionCallback");
    }

    @PermissionCallback
    private void backgroundPermissionCallback(PluginCall call) {
        call.resolve(permissionStates());
    }

    // -------------------------------------------------------------- helpers

    private boolean isForegroundGranted() {
        Context ctx = getContext();
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
    }

    private boolean isBackgroundGranted() {
        // Before Android 10 there is no separate background permission.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            return isForegroundGranted();
        }
        return ContextCompat.checkSelfPermission(
                getContext(),
                Manifest.permission.ACCESS_BACKGROUND_LOCATION
            ) == PackageManager.PERMISSION_GRANTED;
    }

    private JSObject permissionStates() {
        JSObject result = new JSObject();
        result.put(ALIAS_LOCATION, isForegroundGranted() ? "granted" : "denied");
        result.put(ALIAS_BACKGROUND, isBackgroundGranted() ? "granted" : "denied");
        return result;
    }
}
