package com.wails.app;

import android.graphics.Bitmap;
import android.util.Log;

import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONException;
import org.json.JSONObject;

public final class Push extends FirebaseMessagingService {
    private static final int REQUESTED = 3, ACCEPTED = 1, EXTERNAL = 3;

    private PushStore store;
    private Notifications notifications;

    static void requestToken() {
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
            if (task.isSuccessful()) WailscordHost.pushToken(task.getResult());
            else Log.w("Wailscord", "no push token: " + task.getException());
        });
    }

    @Override public void onCreate() {
        super.onCreate();
        store = new PushStore(this);
        notifications = new Notifications(this);
    }

    @Override public void onNewToken(String token) { WailscordHost.pushToken(token); }

    @Override public void onMessageReceived(RemoteMessage message) {
        PushMessage push = new PushMessage(message.getData());
        String account = store.account(push.id("receiving_user_id"));
        if (account.isEmpty()) return;
        switch (push.type()) {
            case "CHANNEL_ACK":
                long acknowledged = push.acknowledged(message.getSentTime());
                for (String channel : push.channels()) notifications.acknowledge(thread(account, channel), acknowledged);
                break;
            case "CALL_ACK":
                for (String channel : push.channels()) notifications.stopRing(thread(account, channel), false);
                break;
            case "CALL_RING_END":
                for (String channel : push.channels()) notifications.stopRing(thread(account, channel), true);
                break;
            default:
                if (WailscordHost.foreground() || !store.enabled() || !notifications.allowed()) return;
                Notifications.Entry entry = entry(push, account);
                if (entry != null && !WailscordHost.foreground()) notifications.post(entry);
        }
    }

    private static String thread(String account, String channel) { return account + "-" + channel; }

    private Notifications.Entry entry(PushMessage push, String account) {
        Notifications.Entry entry = new Notifications.Entry();
        String channel = push.id("channel_id");
        entry.channel = push.channel();
        entry.thread = thread(account, channel.isEmpty() ? push.id("guild_id") : channel);
        entry.label = store.label(account);
        entry.silent = push.silent() || store.silent();
        entry.time = push.time();
        if (!describe(push, entry, account)) return null;
        if (store.hidesInvites()) {
            String hidden = getString(R.string.invite_link);
            entry.title = PushMessage.hideInvites(entry.title, hidden);
            entry.conversation = PushMessage.hideInvites(entry.conversation, hidden);
            entry.body = PushMessage.hideInvites(entry.body, hidden);
        }
        String link = entry.link.isEmpty() ? push.path() : entry.link;
        try {
            entry.data = new JSONObject().put("push", "1").put("accountId", account).put("channelId", channel)
                    .put("messageId", push.id("message_id")).put("kind", entry.kind).put("link", link).put("fallback", push.path());
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        return entry;
    }

    private boolean describe(PushMessage push, Notifications.Entry entry, String account) {
        String name = push.get("user_username"), guild = push.id("guild_id"), channel = push.id("channel_id");
        switch (push.type()) {
            case PushMessage.MESSAGE: return message(push, entry, account);
            case PushMessage.CALL:
                if (channel.isEmpty()) return false;
                entry.kind = "call";
                entry.title = push.direct() || push.get("channel_name").isEmpty() ? name : push.get("channel_name");
                entry.body = getString(R.string.call_incoming, name);
                entry.caller = push.direct() ? "" : name;
                entry.icon = Pictures.round(this, push.avatar());
                return true;
            case "RELATIONSHIP_ADD":
                int relation = push.number("rel_type");
                if (relation != REQUESTED && relation != ACCEPTED) return false;
                entry.kind = "friend";
                entry.id = "friend-" + thread(account, push.id("user_id"));
                entry.title = name;
                entry.body = getString(relation == REQUESTED ? R.string.friend_request : R.string.friend_accepted);
                entry.link = relation == REQUESTED ? "/feature/pendingFriends" : "/feature/friends";
                entry.icon = Pictures.round(this, push.avatar());
                return true;
            case "FORUM_THREAD_CREATED":
                return resource(push, entry, "forum-" + channel, push.get("guild_name") + " #" + push.get("parent_name"),
                        getString(R.string.forum_post, name, push.get("channel_name")), push.avatar());
            case "STAGE_INSTANCE_CREATE":
                return resource(push, entry, "stage-" + channel, getString(R.string.stage_live, push.get("guild_name")),
                        push.get("stage_instance_topic"), push.guildIcon());
            case "GUILD_SCHEDULED_EVENT_UPDATE":
                String event = push.id("guild_scheduled_event_id");
                if (event.isEmpty() || push.number("guild_scheduled_event_entity_type") == EXTERNAL) return false;
                entry.link = "/events/" + guild + "/" + event;
                return resource(push, entry, "event-" + event, getString(R.string.event_live), push.get("guild_scheduled_event_entity_name"),
                        push.guildIcon());
            case "GUILD_STREAM_START":
                return resource(push, entry, "stream-" + thread(channel, push.id("user_id")),
                        name.isEmpty() ? getString(R.string.app_name) : name, getString(R.string.stream_live), push.avatar());
            case "GENERIC_PUSH_NOTIFICATION_SENT": return generic(push, entry);
            default: return false;
        }
    }

    private boolean message(PushMessage push, Notifications.Entry entry, String account) {
        String id = push.id("message_id");
        if (id.isEmpty() || push.id("channel_id").isEmpty()) return false;
        entry.id = "wailscord-" + thread(account, id);
        entry.message = id;
        entry.title = push.get("user_username");
        entry.conversation = push.conversation();
        entry.body = push.body(this::getString);
        entry.reply = push.canReply();
        entry.own = push.flag("is_from_current_user");
        entry.icon = Pictures.round(this, push.avatar());
        if (!push.image().isEmpty()) {
            entry.image = Pictures.image(this, push.image(), id);
            entry.onlyImage = push.onlyImage();
        }
        return true;
    }

    private boolean resource(PushMessage push, Notifications.Entry entry, String id, String title, String body, String icon) {
        entry.kind = "resource";
        entry.id = id;
        entry.title = push.get("title").isEmpty() ? title : push.get("title");
        entry.body = push.get("subtitle").isEmpty() ? body : push.get("subtitle");
        entry.icon = Pictures.round(this, icon);
        return true;
    }

    private boolean generic(PushMessage push, Notifications.Entry entry) {
        String instance = push.get("notif_instance_id"), icon = push.get("icon_url");
        entry.kind = "generic";
        entry.id = "generic-" + (instance.isEmpty() ? push.type() + push.path() + push.time() : instance);
        entry.title = push.get("title").isEmpty() ? getString(R.string.app_name) : push.get("title");
        entry.body = push.get("subtitle");
        entry.link = push.get("deeplink");
        Bitmap picture = icon.isEmpty() ? null : Pictures.round(this, icon);
        entry.icon = picture == null && !push.get("user_avatar").isEmpty() ? Pictures.round(this, push.avatar()) : picture;
        return !push.get("title").isEmpty() || !entry.body.isEmpty();
    }
}
