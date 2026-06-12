package com.manticore.assetengine.widgets;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;

import com.manticore.assetengine.R;

/**
 * Quick-actions homescreen widget (Pro): one-tap jumps into the flows that
 * matter — scan a code, find an item, browse items, enter your world.
 */
public class QuickActionsWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] widgetIds) {
        WidgetStats stats = WidgetStats.load(context);
        for (int id : widgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_quick);

            boolean unlocked = stats.available && stats.pro;
            views.setViewVisibility(R.id.widget_quick_actions, unlocked ? View.VISIBLE : View.GONE);
            views.setViewVisibility(R.id.widget_quick_locked, unlocked ? View.GONE : View.VISIBLE);

            if (unlocked) {
                views.setOnClickPendingIntent(R.id.widget_action_scan, StatsWidgetProvider.openApp(context, "manticore://scan"));
                views.setOnClickPendingIntent(R.id.widget_action_find, StatsWidgetProvider.openApp(context, "manticore://find"));
                views.setOnClickPendingIntent(R.id.widget_action_items, StatsWidgetProvider.openApp(context, "manticore://items"));
                views.setOnClickPendingIntent(R.id.widget_action_world, StatsWidgetProvider.openApp(context, "manticore://world"));
            } else {
                views.setTextViewText(
                    R.id.widget_quick_locked,
                    stats.available
                        ? "🔒 Manticore Pro unlocks quick actions"
                        : "Open the app once to sync"
                );
                views.setOnClickPendingIntent(R.id.widget_quick_root, StatsWidgetProvider.openApp(context, "manticore://home"));
            }
            manager.updateAppWidget(id, views);
        }
    }
}
