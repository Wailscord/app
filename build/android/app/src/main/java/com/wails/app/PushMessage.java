package com.wails.app;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.FormatStyle;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class PushMessage {
    static final String MESSAGE = "MESSAGE_CREATE";
    static final String CALL = "CALL_RING";
    private static final String CDN = "https://cdn.discordapp.com/";
    private static final long EPOCH = 1420070400000L;
    private static final int DIRECT = 1, GROUP = 3;
    private static final int JOINED = 7, POLL_CLOSED = 46, FORWARDED = 1, VOICE = 1 << 13, SILENT = 1 << 12;
    private static final Pattern ID = Pattern.compile("[1-8]\\d{18}|\\d{1,18}");
    private static final Pattern EMOJI = Pattern.compile("<a?:(\\w+):\\d+>");
    private static final Pattern TIME = Pattern.compile("<t:(-?\\d{1,12})(?::([tTdDfFsSR]))?>");
    private static final Pattern INVITE = Pattern.compile(
            "(?<![\\w./-])(?:(?:(?:https?|discord)://)?(?:(?:www|canary|ptb)\\.)?(?:discord\\.gg/|discord(?:app)?\\.com/invite/)|discord://(?:-/)?invite/)"
                    + "[\\w-]+(?:[/?#][^\\s<>()]*)?"
                    + "|(?<![\\w./@-])(?:(?:https?://)?(?:(?:www\\.)?discord(?:app)?\\.com|(?:canary|ptb)\\.discord\\.com)/|discord://(?:-?/)?)"
                    + "member-verification-for-hub/\\d{1,20}/[\\w-]{1,128}/?(?:[?#][^\\s<>()]*)?",
            Pattern.CASE_INSENSITIVE);

    interface Texts {
        String get(int id, Object... values);
    }

    private final Map<String, String> data;

    PushMessage(Map<String, String> data) { this.data = data; }

    String get(String key) {
        String value = data.get(key);
        return value == null || "null".equals(value) ? "" : value;
    }

    String id(String key) {
        String value = get(key);
        return ID.matcher(value).matches() && !value.equals("0") ? value : "";
    }

    int number(String key) {
        try {
            return Integer.parseInt(get(key));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    boolean flag(String key) { return "true".equalsIgnoreCase(get(key)) || "1".equals(get(key)); }

    String type() { return get("type"); }

    boolean direct() { return number("channel_type") == DIRECT; }

    private boolean privateChannel() { return direct() || number("channel_type") == GROUP; }

    boolean silent() { return flag("silent") || (number("message_flags") & SILENT) != 0; }

    boolean canReply() { return "can_reply".equals(get("__category")) && !flag("is_spoiler_channel"); }

    long acknowledged(long received) {
        String sent = get("sent_at_ms");
        long time = received;
        try {
            if (!sent.isEmpty()) time = Long.parseLong(sent);
        } catch (NumberFormatException e) {
            time = received;
        }
        return time - EPOCH << 22;
    }

    List<String> channels() {
        List<String> ids = new ArrayList<>();
        for (Matcher match = ID.matcher(get("channel_ids")); match.find(); ) ids.add(match.group());
        if (ids.isEmpty() && !id("channel_id").isEmpty()) ids.add(id("channel_id"));
        return ids;
    }

    long time() {
        String message = id("message_id");
        return message.isEmpty() ? System.currentTimeMillis() : (Long.parseLong(message) >>> 22) + EPOCH;
    }

    String path() {
        String channel = id("channel_id"), guild = id("guild_id"), message = id("message_id");
        if (channel.isEmpty()) return guild.isEmpty() ? "" : "/channels/" + guild;
        return "/channels/" + (guild.isEmpty() ? "@me" : guild) + "/" + channel + (message.isEmpty() ? "" : "/" + message);
    }

    String avatar() {
        String user = id("user_id"), guild = id("guild_id"), own = get("user_guild_avatar"), hash = get("user_avatar");
        if (user.isEmpty()) return "";
        if (!own.isEmpty() && !guild.isEmpty()) return CDN + "guilds/" + guild + "/users/" + user + "/avatars/" + own + ".png?size=128";
        if (!hash.isEmpty()) return CDN + "avatars/" + user + "/" + hash + ".png?size=128";
        return CDN + "embed/avatars/" + (Long.parseLong(user) >>> 22) % 6 + ".png";
    }

    String guildIcon() {
        String guild = id("guild_id"), hash = get("guild_icon");
        return guild.isEmpty() || hash.isEmpty() ? "" : CDN + "icons/" + guild + "/" + hash + ".png?size=128";
    }

    String image() {
        if (flag("is_spoiler_channel")) return "";
        String fitted = get("image_url_ergo_android");
        return fitted.isEmpty() ? get("image_url") : fitted;
    }

    boolean onlyImage() { return get("message_content").isEmpty() || number("attachment_text_variant") > 0; }

    String conversation() {
        if (direct()) return "";
        String channel = get("channel_name");
        if (number("channel_type") == GROUP) return channel.isEmpty() ? get("user_username") : channel;
        return get("guild_name") + " #" + channel;
    }

    String channel() {
        switch (number("notif_type_id")) {
            case 1: return privateChannel() ? "directMessages" : "messages";
            case 3: return "friendRequests";
            case 4: case 6: case 13: case 16: return "social";
            case 7: return "stageLive";
            case 8: return "guildEventLive";
            case 9: return "forumThreadCreated";
            case 10: case 11: case 14: return "other";
            case 15: return "polls";
            case 23: return "reactions";
            case 27: case 28: return "systemMessages";
            default: return MESSAGE.equals(type()) ? privateChannel() ? "directMessages" : "messages" : "default";
        }
    }

    String body(Texts texts) {
        if (flag("is_spoiler_channel")) return texts.get(R.string.message_hidden);
        if (number("message_type_") == JOINED && !privateChannel()) return texts.get(R.string.message_joined);
        String game = get("message_application_name");
        if (number("message_activity_type") == 1 && !game.isEmpty()) return texts.get(R.string.message_play, game);
        String sticker = nested("sticker_items");
        if (!sticker.isEmpty()) return texts.get(R.string.message_sticker, sticker);
        switch (number("attachment_text_variant")) {
            case 1: return texts.get(R.string.message_image);
            case 2: return texts.get(R.string.message_images, get("image_count"));
            case 3: return texts.get(R.string.message_gif);
            case 4: return texts.get(R.string.message_video);
            case 5: return texts.get(R.string.message_videos, get("video_count"));
            default: return content(texts);
        }
    }

    private String content(Texts texts) {
        if (number("message_reference_type") == FORWARDED) return texts.get(R.string.message_forwarded);
        if ((number("message_flags") & VOICE) != 0) return texts.get(R.string.message_voice);
        String poll = get("poll_question").isEmpty() ? nested("poll") : get("poll_question");
        if (!poll.isEmpty()) return texts.get(R.string.message_poll, poll);
        if (number("message_type_") == POLL_CLOSED) return texts.get(R.string.message_poll_closed);
        if (!get("invite_guild_name").isEmpty()) return texts.get(R.string.message_invite, get("invite_guild_name"));
        String content = get("message_content");
        return content.isEmpty() ? texts.get(R.string.message_hidden) : times(EMOJI.matcher(content).replaceAll(":$1:"), ZoneId.systemDefault());
    }

    private String nested(String key) {
        try {
            JSONObject message = new JSONObject(get("message").isEmpty() ? "{}" : get("message"));
            if (key.equals("poll")) {
                JSONObject poll = message.optJSONObject("poll"), question = poll == null ? null : poll.optJSONObject("question");
                return question == null ? "" : question.optString("text");
            }
            JSONArray items = message.optJSONArray(key);
            JSONObject first = items == null ? null : items.optJSONObject(0);
            return first == null ? "" : first.optString("name");
        } catch (JSONException e) {
            return "";
        }
    }

    static String times(String text, ZoneId zone) {
        Matcher match = TIME.matcher(text);
        StringBuffer out = new StringBuffer();
        while (match.find()) {
            String style = match.group(2) == null ? "f" : match.group(2);
            Instant time = Instant.ofEpochSecond(Long.parseLong(match.group(1)));
            match.appendReplacement(out, Matcher.quoteReplacement(format(style).withZone(zone).format(time)));
        }
        return match.appendTail(out).toString();
    }

    private static DateTimeFormatter format(String style) {
        switch (style) {
            case "t": return DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT);
            case "T": return DateTimeFormatter.ofLocalizedTime(FormatStyle.MEDIUM);
            case "d": return DateTimeFormatter.ofLocalizedDate(FormatStyle.SHORT);
            case "D": return DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG);
            case "F": return DateTimeFormatter.ofLocalizedDateTime(FormatStyle.FULL, FormatStyle.SHORT);
            default: return DateTimeFormatter.ofLocalizedDateTime(FormatStyle.LONG, FormatStyle.SHORT);
        }
    }

    static String hideInvites(String text, String replacement) {
        return INVITE.matcher(text).replaceAll(Matcher.quoteReplacement(replacement));
    }
}
