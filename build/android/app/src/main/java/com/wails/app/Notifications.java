package com.wails.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationChannelGroup;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;

import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import androidx.core.app.RemoteInput;
import androidx.core.graphics.drawable.IconCompat;

import org.json.JSONException;
import org.json.JSONObject;

final class Notifications {
    static final String CONNECTED = "mediaConnections";
    static final String DATA = "wailscord.notification.data";
    private static final String RINGING = "calls_default", SOCIAL = "social";
    private static final String ID = "wailscord.notification.id";
    private static final String THREAD = "wailscord.notification.thread";
    private static final String MESSAGE = "wailscord.notification.message";
    private static final String TITLE = "wailscord.notification.title";
    private static final String CALLER = "wailscord.notification.caller";
    private static final String CALL = "call-";
    private static final String[] RETIRED = {"calls", "connection"};
    private static final long REPLY_SETTLES = 600;
    private static final long LONGEST_RING = 120_000;

    static final class Entry {
        String kind = "", channel = "", id = "", thread = "", message = "", title = "", conversation = "", body = "", caller = "", link = "";
        String label;
        long time = System.currentTimeMillis();
        boolean silent, own, onlyImage;
        boolean reply = true;
        Bitmap icon;
        Uri image;
        JSONObject data;
    }

    private final Context context;
    private final NotificationManager manager;
    private final PushStore store;

    Notifications(Context context) {
        this.context = context;
        manager = context.getSystemService(NotificationManager.class);
        store = new PushStore(context);
        for (String id : RETIRED) manager.deleteNotificationChannel(id);
        createChannels();
    }

    private void createChannels() {
        int high = NotificationManager.IMPORTANCE_HIGH, normal = NotificationManager.IMPORTANCE_DEFAULT, low = NotificationManager.IMPORTANCE_LOW;
        String realtime = group("111_realtime", R.string.group_realtime), social = group("222_social", R.string.group_social);
        String server = group("333_server", R.string.group_server), other = group("444_other", R.string.group_other);
        NotificationChannel calls = channel(RINGING, R.string.channel_calls, high, realtime);
        calls.setSound(Settings.System.DEFAULT_RINGTONE_URI, new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        calls.enableVibration(true);
        manager.createNotificationChannel(calls);
        add(CONNECTED, R.string.channel_connected, low, realtime);
        add("directMessages", R.string.channel_direct, high, social);
        add("friendRequests", R.string.channel_friends, high, social);
        add("reactions", R.string.channel_reactions, normal, social);
        add("polls", R.string.channel_polls, normal, social);
        add(SOCIAL, R.string.channel_social, low, social);
        add("messages", R.string.channel_messages, high, server);
        add("forumThreadCreated", R.string.channel_forum, high, server);
        add("guildEventLive", R.string.channel_events, high, server);
        add("stageLive", R.string.channel_stages, high, server);
        add("other", R.string.channel_server, low, server);
        add("systemMessages", R.string.channel_system, high, other);
        add("default", R.string.channel_other, low, other);
    }

    private String group(String id, int name) {
        manager.createNotificationChannelGroup(new NotificationChannelGroup(id, context.getString(name)));
        return id;
    }

    private NotificationChannel channel(String id, int name, int importance, String group) {
        NotificationChannel channel = new NotificationChannel(id, context.getString(name), importance);
        channel.setGroup(group);
        return channel;
    }

    private void add(String id, int name, int importance, String group) { manager.createNotificationChannel(channel(id, name, importance, group)); }

    boolean allowed() { return manager.areNotificationsEnabled(); }

    void show(JSONObject in) {
        if (!WailscordHost.foreground() && !in.optBoolean("background")) return;
        Entry entry = new Entry();
        entry.channel = in.optString("channel");
        entry.id = in.optString("id");
        entry.thread = in.optString("thread");
        entry.message = in.optString("message");
        entry.title = in.optString("title");
        entry.conversation = in.optString("conversation");
        entry.body = in.optString("body");
        entry.silent = in.optBoolean("silent");
        entry.icon = in.optString("icon").isEmpty() ? null : BitmapFactory.decodeFile(in.optString("icon"));
        entry.data = in.optJSONObject("data") == null ? new JSONObject() : in.optJSONObject("data");
        post(entry);
    }

    void post(Entry entry) {
        if (entry.kind.equals("call")) {
            ring(entry);
            return;
        }
        boolean conversation = !entry.message.isEmpty();
        if (conversation && !store.firstTime(entry.message)) return;
        NotificationCompat.Builder notification = builder(entry).setCategory(conversation ? NotificationCompat.CATEGORY_MESSAGE : NotificationCompat.CATEGORY_SOCIAL)
                .setAutoCancel(true).setSilent(entry.silent);
        String tag = conversation ? entry.thread : entry.id;
        if (conversation) {
            notification.setStyle(style(tag, entry));
            if (entry.reply) notification.addAction(reply(tag, entry.data));
            notification.addAction(action(R.string.mark_read, NotificationActions.READ, tag, entry.data)
                    .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_MARK_AS_READ).build());
        } else {
            notification.setStyle(new NotificationCompat.BigTextStyle().bigText(entry.body)).setLargeIcon(entry.icon);
        }
        manager.notify(tag, 0, notification.build());
    }

    private NotificationCompat.Builder builder(Entry entry) {
        NotificationCompat.Builder notification = new NotificationCompat.Builder(context, entry.channel)
                .setSmallIcon(R.drawable.ic_notification).setContentTitle(entry.title).setContentText(entry.body).setSubText(entry.label)
                .setPriority(NotificationCompat.PRIORITY_HIGH).setWhen(entry.time).setShowWhen(true).setContentIntent(open(entry));
        notification.getExtras().putString(ID, entry.id);
        notification.getExtras().putString(THREAD, entry.thread);
        notification.getExtras().putString(MESSAGE, entry.message);
        return notification;
    }

    private PendingIntent open(Entry entry) {
        Intent open = new Intent(context, MainActivity.class).setAction("notification:" + entry.id)
                .putExtra(ID, entry.id).putExtra(DATA, entry.data.toString());
        return PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private void ring(Entry entry) {
        entry.id = CALL + entry.thread;
        entry.channel = RINGING;
        String tag = entry.id;
        entry.thread = "";
        PendingIntent open = open(entry);
        NotificationCompat.Builder notification = builder(entry).setCategory(NotificationCompat.CATEGORY_CALL).setLargeIcon(entry.icon)
                .setPriority(NotificationCompat.PRIORITY_MAX).setOngoing(true).setTimeoutAfter(LONGEST_RING)
                .addAction(action(R.string.decline, NotificationActions.DECLINE, tag, entry.data).build())
                .addAction(new NotificationCompat.Action.Builder(0, context.getString(R.string.open_call), open).build());
        notification.getExtras().putString(TITLE, entry.title);
        notification.getExtras().putString(CALLER, entry.caller);
        notification.getExtras().putString(DATA, entry.data.toString());
        Notification ring = notification.build();
        ring.flags |= Notification.FLAG_INSISTENT;
        manager.notify(tag, 0, ring);
    }

    void stopRing(String thread, boolean missed) {
        String tag = CALL + thread;
        StatusBarNotification shown = find(tag);
        if (shown == null || !shown.isOngoing()) return;
        if (!missed) {
            manager.cancel(tag, 0);
            return;
        }
        Entry entry = new Entry();
        String caller = extra(shown, CALLER);
        entry.id = tag;
        entry.channel = SOCIAL;
        entry.time = shown.getPostTime();
        entry.title = extra(shown, TITLE);
        entry.body = caller.isEmpty() ? context.getString(R.string.call_missed) : context.getString(R.string.call_missed_from, caller);
        try {
            entry.data = new JSONObject(extra(shown, DATA));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        manager.notify(tag, 0, builder(entry).setCategory(NotificationCompat.CATEGORY_MISSED_CALL).setSilent(true).setAutoCancel(true).build());
    }

    void stopRings() {
        for (StatusBarNotification shown : manager.getActiveNotifications()) {
            if (shown.getTag() != null && shown.getTag().startsWith(CALL) && shown.isOngoing()) manager.cancel(shown.getTag(), shown.getId());
        }
    }

    void acknowledge(String thread, long newest) {
        StatusBarNotification shown = find(thread);
        String message = shown == null ? null : extra(shown, MESSAGE);
        if (message != null && !message.isEmpty() && Long.parseLong(message) <= newest) manager.cancel(thread, 0);
    }

    private NotificationCompat.MessagingStyle style(String tag, Entry entry) {
        StatusBarNotification shown = find(tag);
        NotificationCompat.MessagingStyle style = shown == null ? null
                : NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(shown.getNotification());
        if (style == null) style = new NotificationCompat.MessagingStyle(new Person.Builder().setName(context.getString(R.string.you)).build());
        if (!entry.conversation.isEmpty()) style.setConversationTitle(entry.conversation).setGroupConversation(true);
        Person person = entry.own ? null : new Person.Builder().setName(entry.title).setKey(entry.title)
                .setIcon(entry.icon == null ? null : IconCompat.createWithBitmap(entry.icon)).build();
        if (entry.image == null || !entry.onlyImage) style.addMessage(entry.body, entry.time, person);
        if (entry.image != null) {
            style.addMessage(new NotificationCompat.MessagingStyle.Message(entry.body, entry.time, person).setData("image/*", entry.image));
        }
        return style;
    }

    private NotificationCompat.Action reply(String tag, JSONObject data) {
        RemoteInput input = new RemoteInput.Builder(NotificationActions.TEXT).setLabel(context.getString(R.string.reply)).build();
        return action(R.string.reply, NotificationActions.REPLY, tag, data).addRemoteInput(input).setAllowGeneratedReplies(true)
                .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY).build();
    }

    private NotificationCompat.Action.Builder action(int label, String name, String tag, JSONObject data) {
        boolean typed = name.equals(NotificationActions.REPLY) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S;
        Intent intent = new Intent(context, NotificationActions.class).setAction(name).setData(Uri.fromParts("wailscord", tag, null))
                .addFlags(Intent.FLAG_RECEIVER_FOREGROUND).putExtra(DATA, data.toString());
        PendingIntent run = PendingIntent.getBroadcast(context, 0, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | (typed ? PendingIntent.FLAG_MUTABLE : name.equals(NotificationActions.REPLY) ? 0 : PendingIntent.FLAG_IMMUTABLE));
        return new NotificationCompat.Action.Builder(0, context.getString(label), run).setShowsUserInterface(false);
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
