package com.wails.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

public final class PushMessageTest {
    private static final PushMessage.Texts TEXTS = (id, values) -> id + Arrays.toString(values);

    private static PushMessage push(String... pairs) {
        Map<String, String> data = new HashMap<>();
        data.put("type", "MESSAGE_CREATE");
        for (int i = 0; i < pairs.length; i += 2) data.put(pairs[i], pairs[i + 1]);
        return new PushMessage(data);
    }

    private static String text(int id, Object... values) { return TEXTS.get(id, values); }

    @Test public void messageInAServer() {
        PushMessage push = push("guild_id", "1029315212005888060", "guild_name", "My Server", "channel_id", "1029315212521771020",
                "channel_name", "general", "channel_type", "0", "message_id", "1536922843542192240", "message_type_", "0",
                "message_content", "hey <:wave:123> \u2068@River\u2069", "user_id", "852892297661906993", "user_username", "dolfies",
                "user_avatar", "14733482e560d9267c0a414b21b2fb8d", "notif_type_id", "1", "__category", "can_reply");
        assertEquals("My Server #general", push.conversation());
        assertEquals("hey :wave: \u2068@River\u2069", push.body(TEXTS));
        assertEquals("messages", push.channel());
        assertEquals("/channels/1029315212005888060/1029315212521771020/1536922843542192240", push.path());
        assertEquals("https://cdn.discordapp.com/avatars/852892297661906993/14733482e560d9267c0a414b21b2fb8d.png?size=128", push.avatar());
        assertEquals((1536922843542192240L >>> 22) + 1420070400000L, push.time());
        assertTrue(push.canReply());
        assertFalse(push.silent());
    }

    @Test public void privateMessages() {
        PushMessage direct = push("channel_id", "20", "channel_type", "1", "user_id", "4194304", "user_avatar", "null");
        assertEquals("", direct.conversation());
        assertEquals("directMessages", direct.channel());
        assertEquals("/channels/@me/20", direct.path());
        assertEquals("https://cdn.discordapp.com/embed/avatars/1.png", direct.avatar());
        assertFalse(direct.canReply());
        assertEquals("Hikers", push("channel_type", "3", "channel_name", "Hikers").conversation());
        assertEquals("River", push("channel_type", "3", "channel_name", "", "user_username", "River").conversation());
    }

    @Test public void messagesWithoutText() {
        assertEquals(text(R.string.message_images, "3"), push("attachment_text_variant", "2", "image_count", "3").body(TEXTS));
        assertEquals(text(R.string.message_voice), push("message_flags", "8192").body(TEXTS));
        assertEquals(text(R.string.message_forwarded), push("message_reference_type", "1").body(TEXTS));
        assertEquals(text(R.string.message_sticker, "Wave"), push("message", "{\"sticker_items\":[{\"name\":\"Wave\"}]}").body(TEXTS));
        assertEquals(text(R.string.message_poll, "Lunch?"), push("message", "{\"poll\":{\"question\":{\"text\":\"Lunch?\"}}}").body(TEXTS));
        assertEquals(text(R.string.message_joined), push("message_type_", "7", "channel_type", "0").body(TEXTS));
        assertEquals(text(R.string.message_hidden), push("message", "broken").body(TEXTS));
    }

    @Test public void spoilersStayHidden() {
        PushMessage push = push("is_spoiler_channel", "true", "message_content", "secret", "image_url", "https://cdn.discordapp.com/a.png",
                "__category", "can_reply");
        assertEquals(text(R.string.message_hidden), push.body(TEXTS));
        assertEquals("", push.image());
        assertFalse(push.canReply());
    }

    @Test public void acknowledgements() {
        PushMessage push = push("type", "CHANNEL_ACK", "channel_ids", "[\"1029315212521771020\",\"20\"]", "sent_at_ms", "1786502869340");
        assertEquals(Arrays.asList("1029315212521771020", "20"), push.channels());
        assertEquals(1786502869340L - 1420070400000L << 22, push.acknowledged(1420070400001L));
        assertEquals(1L << 22, push("sent_at_ms", "").acknowledged(1420070400001L));
        assertEquals(Collections.singletonList("20"), push("channel_id", "20").channels());
        assertEquals(Collections.emptyList(), push().channels());
    }

    @Test public void channelsFollowTheNotificationType() {
        String[][] types = {{"3", "friendRequests"}, {"6", "social"}, {"7", "stageLive"}, {"8", "guildEventLive"}, {"9", "forumThreadCreated"},
                {"11", "other"}, {"15", "polls"}, {"23", "reactions"}, {"28", "systemMessages"}, {"41", "default"}, {"x", "default"}};
        for (String[] type : types) {
            assertEquals(type[1], push("type", "GENERIC_PUSH_NOTIFICATION_SENT", "notif_type_id", type[0]).channel());
        }
    }

    @Test public void identifiersAreNumbers() {
        assertEquals("", push("channel_id", "../1").id("channel_id"));
        assertEquals("", push("guild_id", "null").id("guild_id"));
        assertEquals("", push("channel_id", "0").path());
        assertEquals("/channels/5", push("guild_id", "5").path());
    }

    @Test public void timestamps() {
        Locale before = Locale.getDefault();
        Locale.setDefault(Locale.UK);
        try {
            assertEquals("at 01/01/1970!", PushMessage.times("at <t:0:d>!", ZoneOffset.UTC));
            assertEquals("no <t:x>", PushMessage.times("no <t:x>", ZoneOffset.UTC));
        } finally {
            Locale.setDefault(before);
        }
    }

    @Test public void invitesAreHidden() {
        for (String invite : new String[] {"discord.gg/abc", "https://discord.com/invite/abc?x=1", "discord://-/invite/abc"}) {
            assertEquals("join [link] now", PushMessage.hideInvites("join " + invite + " now", "[link]"));
        }
        assertEquals("notdiscord.gg/abc", PushMessage.hideInvites("notdiscord.gg/abc", "[link]"));
    }
}
