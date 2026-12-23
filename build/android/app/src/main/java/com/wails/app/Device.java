package com.wails.app;

import android.annotation.SuppressLint;
import android.app.ActivityManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;

import org.json.JSONException;
import org.json.JSONObject;

final class Device {
    private Device() {}

    static void watch(Context app) {
        IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        filter.addAction(Intent.ACTION_USER_PRESENT);
        filter.addAction(PowerManager.ACTION_DEVICE_IDLE_MODE_CHANGED);
        app.registerReceiver(new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) { changed(context, String.valueOf(intent.getAction())); }
        }, filter);
        app.getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network network) { network(true); }
            @Override public void onLost(Network network) { network(false); }
        }, new Handler(Looper.getMainLooper()));
    }

    private static void changed(Context context, String action) {
        if (!PowerManager.ACTION_DEVICE_IDLE_MODE_CHANGED.equals(action)) {
            report("screen", "locked", Intent.ACTION_SCREEN_OFF.equals(action));
        } else if (!context.getSystemService(PowerManager.class).isDeviceIdleMode()) {
            wake();
        }
    }

    static void wake() { report("wake", "awake", true); }

    private static void network(boolean online) {
        BackgroundService.setOnline(online);
        report("network", "online", online);
    }

    private static void report(String type, String key, boolean value) {
        try {
            WailscordHost.event(new JSONObject().put("type", type).put(key, value));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    static JSONObject status(Context app) throws JSONException {
        boolean restricted = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && app.getSystemService(ActivityManager.class).isBackgroundRestricted();
        return new JSONObject().put("restricted", restricted)
                .put("batteryExempt", app.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(app.getPackageName()));
    }

    @SuppressLint("BatteryLife")
    static void openSettings(Context context, String page) {
        Uri self = Uri.fromParts("package", context.getPackageName(), null);
        Intent settings;
        switch (page) {
            case "battery": settings = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, self); break;
            case "notifications":
                settings = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
                break;
            default: settings = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, self);
        }
        context.startActivity(settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }
}
