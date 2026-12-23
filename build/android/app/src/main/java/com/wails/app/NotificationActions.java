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

public final class NotificationActions extends BroadcastReceiver {
    static final String REPLY = "reply";
    static final String READ = "read";
    static final String TEXT = "text";
    private static final long SIGN_IN_TIME = 9000;

    @Override public void onReceive(Context context, Intent intent) {
        String data = intent.getStringExtra(Notifications.DATA);
        if (data == null) return;
        boolean cold = WailscordHost.start(context);
        Bundle input = RemoteInput.getResultsFromIntent(intent);
        CharSequence text = input == null ? null : input.getCharSequence(TEXT);
        try {
            WailscordHost.event(new JSONObject().put("type", "action").put("action", intent.getAction())
                    .put("text", text == null ? "" : text.toString()).put("data", new JSONObject(data)));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        if (cold) new Handler(Looper.getMainLooper()).postDelayed(goAsync()::finish, SIGN_IN_TIME);
    }
}
