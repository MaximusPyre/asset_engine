package com.manticore.assetengine.ar;

import android.app.Activity;
import android.content.Intent;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.ar.core.ArCoreApk;

import org.json.JSONArray;
import org.json.JSONException;

/**
 * Bridge for AR room scanning. `scanRoom()` launches the ARCore corner-marking
 * activity and resolves with a normalized floor polygon plus real-world
 * dimensions in meters.
 */
@CapacitorPlugin(name = "ManticoreARScan")
public class ManticoreARScanPlugin extends Plugin {

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            ArCoreApk.Availability availability =
                ArCoreApk.getInstance().checkAvailability(getContext());
            // Transient states resolve during requestInstall, so count them in.
            ret.put("supported", availability.isSupported() || availability.isTransient());
        } catch (Exception e) {
            ret.put("supported", false);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void scanRoom(PluginCall call) {
        launchScan(call);
    }

    /** Building / location footprint scan — same ARCore flow as scanRoom. */
    @PluginMethod
    public void scanStructure(PluginCall call) {
        launchScan(call);
    }

    private void launchScan(PluginCall call) {
        Intent intent = new Intent(getContext(), ARScanActivity.class);
        startActivityForResult(call, intent, "onScanResult");
    }

    @ActivityCallback
    private void onScanResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("cancelled");
            return;
        }
        String json = result.getData().getStringExtra(ARScanActivity.EXTRA_POINTS);
        try {
            JSONArray arr = new JSONArray(json);
            double minX = Double.MAX_VALUE, maxX = -Double.MAX_VALUE;
            double minZ = Double.MAX_VALUE, maxZ = -Double.MAX_VALUE;
            double[][] pts = new double[arr.length()][2];
            for (int i = 0; i < arr.length(); i++) {
                JSONArray p = arr.getJSONArray(i);
                pts[i][0] = p.getDouble(0);
                pts[i][1] = p.getDouble(1);
                minX = Math.min(minX, pts[i][0]);
                maxX = Math.max(maxX, pts[i][0]);
                minZ = Math.min(minZ, pts[i][1]);
                maxZ = Math.max(maxZ, pts[i][1]);
            }
            double width = Math.max(maxX - minX, 0.01);
            double depth = Math.max(maxZ - minZ, 0.01);

            JSArray points = new JSArray();
            for (double[] p : pts) {
                JSObject point = new JSObject();
                point.put("x", (p[0] - minX) / width);
                point.put("y", (p[1] - minZ) / depth);
                points.put(point);
            }
            JSObject ret = new JSObject();
            ret.put("points", points);
            ret.put("widthMeters", width);
            ret.put("depthMeters", depth);
            call.resolve(ret);
        } catch (JSONException e) {
            call.reject("Bad scan data");
        }
    }
}
