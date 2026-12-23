package com.wails.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.service.notification.StatusBarNotification;

import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import androidx.core.app.RemoteInput;
import androidx.core.graphics.drawable.IconCompat;

import org.json.JSONException;
import org.json.JSONObject;

final class Notifications {
    static final String CALLS = "calls";
    static final String CONNECTION = "connection";
    static final String DATA = "wailscord.notification.data";
    private static final String MESSAGES = "messages";
    private static final String ID = "wailscord.notification.id";
    private static final String THREAD = "wailscord.notification.thread";
    private static final String MESSAGE = "wailscord.notification.message";
    private static final long REPLY_SETTLES = 600;

    private final Context context;
    private final NotificationManager manager;

    Notifications(Context context) {
        this.context = context;
        manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(MESSAGES, context.getString(R.string.channel_messages), NotificationManager.IMPORTANCE_HIGH));
        manager.createNotificationChannel(new NotificationChannel(CALLS, context.getString(R.string.channel_calls), NotificationManager.IMPORTANCE_LOW));
        manager.createNotificationChannel(new NotificationChannel(CONNECTION, context.getString(R.string.channel_connection), NotificationManager.IMPORTANCE_MIN));
    }

    boolean allowed() { return manager.areNotificationsEnabled(); }

    void show(JSONObject in) {
        String id = in.optString("id"), thread = in.optString("thread"), message = in.optString("message"), body = in.optString("body");
        String data = in.optJSONObject("data") == null ? "{}" : in.optJSONObject("data").toString();
        boolean conversation = !message.isEmpty();
        String tag = conversation ? thread : id;
        Intent open = new Intent(context, MainActivity.class).setAction("notification:" + id).putExtra(ID, id).putExtra(DATA, data);
        NotificationCompat.Builder notification = new NotificationCompat.Builder(context, MESSAGES)
                .setSmallIcon(R.drawable.ic_notification).setContentTitle(in.optString("title")).setContentText(body)
                .setPriority(NotificationCompat.PRIORITY_HIGH).setSilent(in.optBoolean("silent"))
                .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
                .setCategory(NotificationCompat.CATEGORY_MESSAGE).setAutoCancel(true);
        notification.getExtras().putString(ID, id);
        notification.getExtras().putString(THREAD, thread);
        notification.getExtras().putString(MESSAGE, message);
        Bitmap icon = in.optString("icon").isEmpty() ? null : BitmapFactory.decodeFile(in.optString("icon"));
        if (conversation) {
            notification.setStyle(style(tag, in, icon)).addAction(reply(tag, data)).addAction(read(tag, data));
        } else {
            notification.setStyle(new NotificationCompat.BigTextStyle().bigText(body)).setLargeIcon(icon);
        }
        manager.notify(tag, 0, notification.build());
    }

    private NotificationCompat.MessagingStyle style(String tag, JSONObject in, Bitmap icon) {
        StatusBarNotification shown = find(tag);
        NotificationCompat.MessagingStyle style = shown == null ? null
                : NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(shown.getNotification());
        if (style == null) style = new NotificationCompat.MessagingStyle(new Person.Builder().setName(context.getString(R.string.you)).build());
        String conversation = in.optString("conversation"), sender = in.optString("title");
        if (!conversation.isEmpty()) style.setConversationTitle(conversation).setGroupConversation(true);
        Person.Builder person = new Person.Builder().setName(sender).setKey(sender);
        if (icon != null) person.setIcon(IconCompat.createWithBitmap(icon));
        return style.addMessage(in.optString("body"), System.currentTimeMillis(), person.build());
    }

    private NotificationCompat.Action reply(String tag, String data) {
        RemoteInput input = new RemoteInput.Builder(NotificationActions.TEXT).setLabel(context.getString(R.string.reply)).build();
        int mutable = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0;
        return new NotificationCompat.Action.Builder(0, context.getString(R.string.reply), action(NotificationActions.REPLY, tag, data, mutable))
                .addRemoteInput(input).setAllowGeneratedReplies(true).setShowsUserInterface(false)
                .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY).build();
    }

    private NotificationCompat.Action read(String tag, String data) {
        return new NotificationCompat.Action.Builder(0, context.getString(R.string.mark_read), action(NotificationActions.READ, tag, data, PendingIntent.FLAG_IMMUTABLE))
                .setShowsUserInterface(false).setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_MARK_AS_READ).build();
    }

    private PendingIntent action(String name, String tag, String data, int mutability) {
        Intent intent = new Intent(context, NotificationActions.class).setAction(name).setData(Uri.fromParts("wailscord", tag, null));
        return PendingIntent.getBroadcast(context, 0, intent.putExtra(DATA, data), PendingIntent.FLAG_UPDATE_CURRENT | mutability);
    }

    private StatusBarNotification find(String tag) {
        for (StatusBarNotification shown : manager.getActiveNotifications()) if (tag.equals(shown.getTag())) return shown;
        return null;
    }

    void cancel(String id) {
        for (StatusBarNotification shown : manager.getActiveNotifications()) {
            if (shown.getTag() != null && (id.isEmpty() || id.equals(extra(shown, ID)))) manager.cancel(shown.getTag(), shown.getId());
        }
    }

    void cancelConversation(String thread) {
        for (StatusBarNotification shown : manager.getActiveNotifications()) {
            if (thread.equals(extra(shown, THREAD))) manager.cancel(shown.getTag(), shown.getId());
        }
    }

    void endReply(String thread, boolean sent) {
        StatusBarNotification shown = find(thread);
        if (shown == null) return;
        Notification notification = shown.getNotification();
        notification.flags |= Notification.FLAG_ONLY_ALERT_ONCE;
        manager.notify(thread, 0, notification);
        if (sent) new Handler(Looper.getMainLooper()).postDelayed(() -> cancelConversation(thread), REPLY_SETTLES);
    }

    JSONObject conversations() throws JSONException {
        JSONObject threads = new JSONObject();
        for (StatusBarNotification shown : manager.getActiveNotifications()) {
            String thread = extra(shown, THREAD), message = extra(shown, MESSAGE);
            if (thread != null && !thread.isEmpty() && (!threads.has(thread) || !message.isEmpty())) threads.put(thread, message);
        }
        return threads;
    }

    private static String extra(StatusBarNotification shown, String key) {
        Notification notification = shown.getNotification();
        return notification.extras.getString(key);
    }

    static JSONObject tapped(Intent intent) throws JSONException {
        String id = intent.getStringExtra(ID), data = intent.getStringExtra(DATA);
        if (id == null || data == null) return null;
        return new JSONObject().put("type", "notification").put("id", id).put("data", new JSONObject(data));
    }
}
