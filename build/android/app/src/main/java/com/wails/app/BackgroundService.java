package com.wails.app;

import android.app.ForegroundServiceStartNotAllowedException;
import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

public final class BackgroundService extends Service {
    private static final int ID = 2;

    private static BackgroundService running;
    private static boolean connected;
    private static boolean online;

    private PowerManager.WakeLock awake;

    static void start(Context context) {
        if (running == null) ContextCompat.startForegroundService(context, new Intent(context, BackgroundService.class));
    }

    static boolean active() { return running != null; }

    static void setConnected(boolean value) {
        connected = value;
        if (running != null) running.getSystemService(android.app.NotificationManager.class).notify(ID, running.notification());
    }

    static void setOnline(boolean value) {
        online = value;
        if (running != null) running.holdProcessor();
    }

    @Override public void onCreate() {
        super.onCreate();
        awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "wailscord:connection");
        awake.setReferenceCounted(false);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            ServiceCompat.startForeground(this, ID, notification(),
                    Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0);
        } catch (IllegalStateException e) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || !(e instanceof ForegroundServiceStartNotAllowedException)) throw e;
            Log.w("Wailscord", "Android refused the background connection");
            stopSelf();
            return START_NOT_STICKY;
        }
        running = this;
        WailscordHost.start(this);
        holdProcessor();
        return START_STICKY;
    }

    private void holdProcessor() {
        if (online) awake.acquire();
        else awake.release();
    }

    private Notification notification() {
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, Notifications.CONNECTION).setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(getString(connected ? R.string.connected : R.string.connecting))
                .setContentText(getString(connected ? R.string.connected_detail : R.string.connecting_detail))
                .setContentIntent(open).setOngoing(true).setSilent(true).setShowWhen(false).build();
    }

    @Override public void onDestroy() {
        running = null;
        awake.release();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
