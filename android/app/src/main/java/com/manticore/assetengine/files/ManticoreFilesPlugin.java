package com.manticore.assetengine.files;

import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * "Save as…" via the Android Storage Access Framework: opens the system
 * file-creation dialog so the user can pick ANY folder (internal storage,
 * SD card, even cloud providers) and writes the file there by streaming
 * from a source file we already wrote to app cache — no base64 over the
 * bridge, so multi-hundred-MB backups work fine.
 */
@CapacitorPlugin(name = "ManticoreFiles")
public class ManticoreFilesPlugin extends Plugin {

    private String pendingSourcePath;

    @PluginMethod
    public void saveAs(PluginCall call) {
        String sourcePath = call.getString("sourcePath");
        String filename = call.getString("filename", "export.bin");
        String mimeType = call.getString("mimeType", "application/octet-stream");

        if (sourcePath == null) {
            call.reject("sourcePath is required");
            return;
        }
        // Filesystem.writeFile returns file:// URIs; keep just the path part.
        if (sourcePath.startsWith("file://")) {
            sourcePath = Uri.parse(sourcePath).getPath();
        }
        File src = new File(sourcePath);
        if (!src.exists()) {
            call.reject("Source file not found: " + sourcePath);
            return;
        }
        pendingSourcePath = sourcePath;

        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mimeType);
        intent.putExtra(Intent.EXTRA_TITLE, filename);
        startActivityForResult(call, intent, "onSaveAsResult");
    }

    @ActivityCallback
    private void onSaveAsResult(PluginCall call, ActivityResult result) {
        if (call == null) return;

        JSObject ret = new JSObject();
        if (result.getResultCode() != android.app.Activity.RESULT_OK
                || result.getData() == null
                || result.getData().getData() == null) {
            ret.put("saved", false);
            ret.put("canceled", true);
            call.resolve(ret);
            return;
        }

        Uri target = result.getData().getData();
        try (InputStream in = new FileInputStream(pendingSourcePath);
             OutputStream out = getContext().getContentResolver().openOutputStream(target, "wt")) {
            if (out == null) throw new java.io.IOException("Could not open output stream");
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
            out.flush();
            ret.put("saved", true);
            ret.put("canceled", false);
            ret.put("uri", target.toString());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to write file: " + e.getMessage());
        } finally {
            pendingSourcePath = null;
        }
    }
}
