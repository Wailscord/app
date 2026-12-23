package com.wails.app;

import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import org.json.JSONException;
import org.json.JSONObject;

final class Device {
    private Device() {}

    static void watch(Context app) {
        app.getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network network) { report("network", "online", true); }
            @Override public void onLost(Network network) { report("network", "online", false); }
        }, new Handler(Looper.getMainLooper()));
    }

    static void active(boolean value) { report("active", "active", value); }

    private static void report(String type, String key, boolean value) {
        try {
            WailscordHost.event(new JSONObject().put("type", type).put(key, value));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    static void openNotificationSettings(Context context) {
        context.startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }
}
