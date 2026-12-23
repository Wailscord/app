package com.wails.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;

import androidx.core.app.RemoteInput;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

public final class NotificationActions extends BroadcastReceiver {
    static final String REPLY = "reply";
    static final String READ = "read";
    static final String DECLINE = "decline";
    static final String TEXT = "text";
    private static final long LIMIT = 9000;

    private static final Map<Integer, PendingResult> running = new ConcurrentHashMap<>();
    private static final AtomicInteger requests = new AtomicInteger();

    @Override public void onReceive(Context context, Intent intent) {
        String data = intent.getStringExtra(Notifications.DATA), action = intent.getAction();
        if (data == null || action == null) return;
        if (action.equals(DECLINE) && intent.getData() != null) new Notifications(context).cancel(intent.getData().getSchemeSpecificPart());
        Bundle input = RemoteInput.getResultsFromIntent(intent);
        CharSequence text = input == null ? null : input.getCharSequence(TEXT);
        int request = requests.incrementAndGet();
        running.put(request, goAsync());
        new Handler(Looper.getMainLooper()).postDelayed(() -> end(request), LIMIT);
        WailscordHost.init(context);
        try {
            WailscordHost.event(new JSONObject().put("type", "action").put("request", request).put("action", action)
                    .put("text", text == null ? "" : text.toString()).put("data", new JSONObject(data)));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    static void end(int request) {
        PendingResult result = running.remove(request);
        if (result != null) result.finish();
    }
}
