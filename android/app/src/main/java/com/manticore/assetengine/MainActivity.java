package com.manticore.assetengine;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;
import com.manticore.assetengine.ar.ManticoreARScanPlugin;
import com.manticore.assetengine.files.ManticoreFilesPlugin;
import com.manticore.assetengine.geofence.ManticoreGeofencePlugin;
import com.manticore.assetengine.print.ManticoreLabelPrintPlugin;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ManticoreGeofencePlugin.class);
        registerPlugin(ManticoreARScanPlugin.class);
        registerPlugin(ManticoreFilesPlugin.class);
        registerPlugin(ManticoreLabelPrintPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
