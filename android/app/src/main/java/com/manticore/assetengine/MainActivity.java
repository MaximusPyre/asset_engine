package com.manticore.assetengine;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;
import com.manticore.assetengine.ar.ManticoreARScanPlugin;
import com.manticore.assetengine.geofence.ManticoreGeofencePlugin;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ManticoreGeofencePlugin.class);
        registerPlugin(ManticoreARScanPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
