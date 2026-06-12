package com.manticore.assetengine.widgets;

import android.content.Context;
import org.json.JSONObject;
import java.io.File;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;

/**
 * Reads the stats summary the web app publishes into the app's private files
 * dir (Capacitor Filesystem Directory.Data == context.getFilesDir()). Widgets
 * stay dumb: they just render whatever the app last wrote.
 */
final class WidgetStats {

    final boolean available;
    final boolean pro;
    final int items;
    final int containers;
    final String value;
    final int streak;

    private WidgetStats(boolean available, boolean pro, int items, int containers, String value, int streak) {
        this.available = available;
        this.pro = pro;
        this.items = items;
        this.containers = containers;
        this.value = value;
        this.streak = streak;
    }

    static WidgetStats load(Context context) {
        try {
            File file = new File(context.getFilesDir(), "widget-stats.json");
            if (!file.exists()) return empty();
            byte[] buf = new byte[(int) file.length()];
            try (FileInputStream in = new FileInputStream(file)) {
                int off = 0;
                while (off < buf.length) {
                    int read = in.read(buf, off, buf.length - off);
                    if (read < 0) break;
                    off += read;
                }
            }
            JSONObject json = new JSONObject(new String(buf, StandardCharsets.UTF_8));
            return new WidgetStats(
                true,
                json.optBoolean("pro", false),
                json.optInt("items", 0),
                json.optInt("containers", 0),
                json.optString("value", "$0"),
                json.optInt("streak", 0)
            );
        } catch (Exception e) {
            return empty();
        }
    }

    private static WidgetStats empty() {
        return new WidgetStats(false, false, 0, 0, "$0", 0);
    }
}
