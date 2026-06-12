package com.manticore.assetengine.widgets;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;

import com.manticore.assetengine.R;

/**
 * "Vault at a glance" homescreen widget (Pro): item count, estimated value,
 * and current streak. Tapping anywhere opens the app. Non-Pro installs see a
 * lock prompt instead of numbers.
 */
public class StatsWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] widgetIds) {
        WidgetStats stats = WidgetStats.load(context);
        for (int id : widgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_stats);

            if (stats.available && stats.pro) {
                views.setViewVisibility(R.id.widget_stats_row, View.VISIBLE);
                views.setViewVisibility(R.id.widget_stats_locked, View.GONE);
                views.setTextViewText(R.id.widget_items, String.valueOf(stats.items));
                views.setTextViewText(R.id.widget_value, stats.value);
                views.setTextViewText(R.id.widget_streak, stats.streak + "d");
            } else {
                views.setViewVisibility(R.id.widget_stats_row, View.GONE);
                views.setViewVisibility(R.id.widget_stats_locked, View.VISIBLE);
                views.setTextViewText(
                    R.id.widget_stats_locked,
                    stats.available
                        ? "🔒 Manticore Pro unlocks live stats"
                        : "Open the app once to sync"
                );
            }

            views.setOnClickPendingIntent(R.id.widget_stats_root, openApp(context, "manticore://home"));
            manager.updateAppWidget(id, views);
        }
    }

    static PendingIntent openApp(Context context, String deepLink) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(deepLink));
        intent.setPackage(context.getPackageName());
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(
            context,
            deepLink.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}
