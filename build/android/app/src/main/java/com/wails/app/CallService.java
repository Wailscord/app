package com.wails.app;

import android.Manifest;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

import org.json.JSONException;
import org.json.JSONObject;

public final class CallService extends Service {
    static final String CALL = "wailscord.call";
    private static final int ID = 1;

    private int type;
    private long since;

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            if (intent.getAction() != null) {
                WailscordHost.event(new JSONObject().put("type", "call").put("action", intent.getAction()));
            } else {
                show(new JSONObject(intent.getStringExtra(CALL)));
            }
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        return START_NOT_STICKY;
    }

    private PendingIntent action(String name) {
        return PendingIntent.getService(this, 0, new Intent(this, CallService.class).setAction(name), PendingIntent.FLAG_IMMUTABLE);
    }

    private void show(JSONObject call) throws JSONException {
        NotificationCompat.Builder notification = new NotificationCompat.Builder(this, Notifications.CONNECTED)
                .setSmallIcon(R.drawable.ic_notification).setContentTitle(call.getString("title")).setContentText(getString(R.string.call_active))
                .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE))
                .setCategory(NotificationCompat.CATEGORY_CALL).setOngoing(true).setSilent(true).setUsesChronometer(true).setWhen(started());
        if (call.getBoolean("canMute")) notification.addAction(0, call.getString("mute") + (call.getBoolean("muted") ? " \u2713" : ""), action("mute"));
        notification.addAction(0, call.getString("disconnect"), action("disconnect"));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && (type == 0 || WailscordHost.activity() != null)) {
            type = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                    ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE : ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
        }
        ServiceCompat.startForeground(this, ID, notification.build(), type);
    }

    private long started() {
        if (since == 0) since = System.currentTimeMillis();
        return since;
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
