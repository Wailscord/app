import type { Channel, Message } from "@/discord/types";
import { linkDemoMessages } from "./linkDemos";
import { DAY, MINUTE, NOW, iso, rng, pick, sf } from "../util";
import { channelActivity, gameInvite, orbitApp, pixelStore } from "./channelActivity";
import { gameCommerceApplication } from "./gameCommerce";
import { GAME_COMMUNITY_FIXTURE } from "./gameCommunities";
import { E } from "./emoji";
import { G, inviteForum, restrictedMode, spoilerMode, type GuildFixture } from "./guilds";
import { MEDIA, Writer, customEmoji, emojiTag, file, image, picsum, reaction, replyTo } from "./kit";
import { CROWD, U, type UserKey } from "./users";
import { oauthLinks } from "../rest/oauth";
import { DAYLIGHT_PRODUCT, ROLE_SUBSCRIPTION_FIXTURE } from "./roleSubscriptions";

const g = G.lounge;

export function thread(
  guild: GuildFixture,
  id: string,
  parentKey: string,
  name: string,
  owner: UserKey,
  o: { type?: 11 | 12; joined?: boolean; tags?: string[]; flags?: number; messageCount?: number; memberCount?: number } = {},
): Channel {
  const created = Number((BigInt(id) >> 22n) + 1420070400000n);
  return {
    id,
    type: o.type ?? 11,
    guild_id: guild.id,
    parent_id: guild.ch[parentKey],
    owner_id: U[owner].id,
    name,
    last_message_id: id,
    message_count: o.messageCount ?? 0,
    member_count: o.memberCount ?? 3,
    total_message_sent: o.messageCount ?? 0,
    rate_limit_per_user: 0,
    flags: o.flags ?? 0,
    applied_tags: o.tags ?? [],
    thread_metadata: {
      archived: false,
      auto_archive_duration: 4320,
      archive_timestamp: iso(created),
      locked: false,
      invitable: o.type === 12 ? true : undefined,
      create_timestamp: iso(created),
    },
    member: o.joined === true ? { join_timestamp: iso(created), flags: 1, muted: false } : undefined,
  };
}

const FILLER = [
  "morning everyone",
  "has anyone tried the new build yet?",
  "lol",
  "that's wild",
  "I think the scroll position jumps when images load",
  "same here",
  "pushed a fix, can someone confirm",
  "works for me now",
  "brb",
  "what theme are you all using",
  "midnight, always",
  "nice",
  "the member list feels much faster",
  "agreed",
  "anyone up for a voice call later?",
  "sure, after dinner",
  "ty!",
  "gg",
  "can't reproduce on linux",
  "ok it was my cache",
];

function generalFiller(w: Writer): void {
  const r = rng(0xf111);
  const authors: (UserKey | (typeof CROWD)[number])[] = ["milo", "ada", "juno", "kai", "lena", "otto", "taro", "yuki", "iris", "gus", ...CROWD.slice(0, 12)];
  let t = 10 * DAY / MINUTE;
  for (let i = 0; i < 150; i++) {
    t -= 5 + Math.floor(r() * 70);
    w.say(t, pick(r, authors), pick(r, FILLER));
  }
}

function generalMarkdown(w: Writer): void {
  w.system(2900, "otto", 7);
  w.say(2895, "nova", `Welcome <@${U.otto.id}>! Grab a role in <#${g.ch.rules}> and say hi.`);
  w.say(2893, "otto", `hey all ${E.wave}`);
  w.say(2892, "otto", "found this server through the github readme");
  w.say(2880, "milo", "**Markdown check**\n*italics*, __underline__, ~~strike~~, `inline code`, ||spoiler|| and a [masked link](https://github.com)");
  w.say(2879, "milo", '```go\nfunc main() {\n\tfmt.Println("hello from wailscord")\n}\n```');
  w.say(2870, "ada", '```ts\nconst sum = (a: number, b: number): number => a + b;\nexport default sum;\n```\nand some rust:\n```rust\nfn main() {\n    println!("{}", 42);\n}\n```');
  w.say(2868, "ada", "> quoted line\n> second quoted line\nnot quoted");
  w.say(2860, "juno", ">>> a multi\nline\nblock quote");
  w.say(2850, "kai", "# Header 1\n## Header 2\n### Header 3\n-# subtext looks like this");
  w.say(2849, "kai", "- bullet one\n- bullet two\n  - nested bullet\n1. first\n2. second\n3. third");
  w.say(2840, "rhea", `${E.sparkles}${E.tada}${E.fire}`);
  w.say(2839, "rhea", `${emojiTag(g, "wailscord")} ${emojiTag(g, "partyblob")} custom emoji inline`);
  w.say(2838, "rhea", `${emojiTag(g, "catjam")}${emojiTag(g, "catjam")}`);
  const ts = Math.floor((NOW + 2 * DAY) / 1000);
  w.say(2800, "lena", `release party <t:${ts}:F> (<t:${ts}:R>), times: <t:${ts}:t> <t:${ts}:d>`);
  w.say(2700, "milo", "@everyone server maintenance tonight at 22:00 UTC, expect a short outage");
  w.say(2650, "ada", `<@&${g.role.Contributors}> please review the gateway PR when you can`);
  w.say(2600, "iris", `see <#${g.ch.announcements}> and <#${g.ch.help}> for details`);
}

function generalMedia(w: Writer): Message {
  w.say(1500, "yuki", "new wallpaper", { attachments: [image("wallpaper.png", 1920, 1080)] });
  w.say(1495, "rhea", "sketchbook dump", { attachments: [image("sketch-1.jpg", 800, 1000), image("sketch-2.jpg", 1000, 800), image("sketch-3.jpg", 900, 900)] });
  w.say(1490, "kai", "screen recording of the bug", {
    attachments: [file("recording.mp4", MEDIA.video, 1_215_000, "video/mp4", { width: 1280, height: 720, placeholder: "3PcNA4AId4iJd4eHeHiIeHd4BwAAAAAA", placeholder_version: 1 })],
  });
  w.say(1485, "lena", "", { attachments: [file("roar.mp3", MEDIA.audio, 88_000, "audio/mpeg")] });
  w.say(1484, "lena", "", {
    flags: 8192,
    attachments: [file("voice-message.ogg", MEDIA.audio, 44_000, "audio/ogg", { duration_secs: 4.2, waveform: "AAAWLlNtbFdRTkdGPzk3NjQyMC8tKykoJyUjIR8dGxkYFhQTEhEQDw4NDAsKCQgHBgUEAwIBAA==" })],
  });
  w.say(1480, "otto", "logs from last night", {
    attachments: [file("wailscord-0.3.2.log", "https://example.com/files/wailscord-0.3.2.log", 482_113, "text/plain; charset=utf-8"), file("wailscord-0.3.2.dmg", "https://example.com/files/wailscord-0.3.2.dmg", 98_123_456, "application/x-apple-diskimage")],
  });
  w.say(1470, "cleo", "don't look", { attachments: [image("SPOILER_cat.jpg", 1024, 768, { flags: 8 })] });
  w.say(1460, "iris", "", { sticker_items: [{ id: g.stickers[0].id, name: g.stickers[0].name, format_type: 1 }] });
  return w.say(1450, "pingu", "", {
    embeds: [
      {
        type: "rich",
        title: "Build 700444 deployed",
        url: "https://github.com",
        description: "The web client was updated. **3** new features and **12** fixes.\nSee the [changelog](https://github.com) for details.",
        color: 0x5865f2,
        timestamp: iso(NOW - 1450 * MINUTE),
        author: { name: "Release bot", url: "https://github.com", icon_url: "https://picsum.photos/seed/author/64/64", proxy_icon_url: "https://picsum.photos/seed/author/64/64" },
        thumbnail: picsum("thumb", 256, 256),
        fields: [
          { name: "Host", value: "0.0.429", inline: true },
          { name: "Web", value: "700444", inline: true },
          { name: "Channel", value: "stable", inline: true },
          { name: "Notes", value: "Gateway compression switched to zstd-stream.\nVoice uses the new DAVE protocol." },
        ],
        footer: { text: "Pingu CI", icon_url: "https://picsum.photos/seed/footer/32/32", proxy_icon_url: "https://picsum.photos/seed/footer/32/32" },
        image: picsum("embed-image", 1200, 630),
      },
    ],
  });
}

function generalEmbeds(w: Writer): void {
  w.say(1400, "milo", "https://github.com/wailsapp/wails", {
    embeds: [
      {
        type: "article",
        url: "https://github.com/wailsapp/wails",
        title: "GitHub - wailsapp/wails: Create beautiful applications using Go",
        description: "Create beautiful applications using Go. Contribute to wailsapp/wails development by creating an account on GitHub.",
        color: 0x1e2327,
        provider: { name: "GitHub" },
        thumbnail: picsum("gh", 400, 200),
      },
    ],
  });
  w.say(1390, "juno", "studying music https://www.youtube.com/watch?v=jfKfPfyJRdk", {
    embeds: [
      {
        type: "video",
        url: "https://www.youtube.com/watch?v=jfKfPfyJRdk",
        title: "lofi hip hop radio - beats to relax/study to",
        description: "Listen on Spotify, Apple music and more.",
        color: 0xff0000,
        provider: { name: "YouTube", url: "https://www.youtube.com" },
        author: { name: "Lofi Girl", url: "https://www.youtube.com/@LofiGirl" },
        thumbnail: { url: "https://i.ytimg.com/vi/jfKfPfyJRdk/maxresdefault.jpg", proxy_url: "https://images-ext-1.discordapp.net/external/lofi/https/i.ytimg.com/vi/jfKfPfyJRdk/maxresdefault.jpg", width: 1280, height: 720 },
        video: { url: "https://www.youtube.com/embed/jfKfPfyJRdk", width: 1280, height: 720 },
      },
    ],
  });
  if (new URLSearchParams(globalThis.location?.search).get("videoEmbed") === "tiktok") {
    w.say(1387, "cleo", "Harvest time on the ranch", {
      embeds: [{ type: "video", title: "Orbit Ranch (offline preview)", provider: { name: "TikTok" },
        video: { url: "https://www.tiktok.com/player/v1/1400000000000081000", width: 540, height: 960 } }],
    });
  }
  w.say(1385, "juno", "https://soundcloud.com/wailscord-demo/moonvale", {
    embeds: [{
      type: "video", title: "Moonvale (offline cover preview)", url: "https://soundcloud.com/wailscord-demo/moonvale",
      provider: { name: "SoundCloud", url: "https://soundcloud.com" },
      thumbnail: picsum("moonvale", 400, 144),
      video: { url: "https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fwailscord-demo%2Fmoonvale", width: 640, height: 166 },
    }],
  });
  w.say(1380, "cleo", "https://tenor.com/view/cat-typing-gif-12002364", {
    embeds: [
      {
        type: "gifv",
        url: "https://tenor.com/view/cat-typing-gif-12002364",
        provider: { name: "Tenor", url: "https://tenor.co" },
        thumbnail: picsum("gif", 498, 280),
        video: { url: MEDIA.video, proxy_url: MEDIA.video, width: 498, height: 280, placeholder: "3PcNA4AId4iJd4eHeHiIeHd4BwAAAAAA", placeholder_version: 1 },
      },
    ],
  });
  w.say(1370, "gus", "https://picsum.photos/seed/direct/800/500.jpg", {
    embeds: [{ type: "image", url: "https://picsum.photos/seed/direct/800/500.jpg", thumbnail: picsum("direct", 800, 500) }],
  });
}

function generalInteractive(w: Writer, mentionMe: Message): void {
  w.say(1300, "ada", "", {
    poll: {
      question: { text: "Which theme should be the default?" },
      answers: [
        { answer_id: 1, poll_media: { text: "Dark", emoji: { id: null, name: E.moon } } },
        { answer_id: 2, poll_media: { text: "Midnight" } },
        { answer_id: 3, poll_media: { text: "Light" } },
      ],
      expiry: iso(NOW + DAY),
      allow_multiselect: false,
      layout_type: 1,
      results: { is_finalized: false, answer_counts: [ { id: 1, count: 14, me_voted: true }, { id: 2, count: 9, me_voted: false }, { id: 3, count: 2, me_voted: false } ] },
    },
  });
  w.say(1290, "pingu", "Pick your notification roles:", {
    components: [
      {
        type: 1,
        id: 1,
        components: [
          { type: 2, id: 2, style: 1, label: "Announcements", custom_id: "role:ann", emoji: { name: E.tada } },
          { type: 2, id: 3, style: 2, label: "Events", custom_id: "role:events" },
          { type: 2, id: 4, style: 3, label: "Accept", custom_id: "accept" },
          { type: 2, id: 5, style: 4, label: "Remove all", custom_id: "remove" },
          { type: 2, id: 6, style: 5, label: "Docs", url: "https://github.com" },
        ],
      },
      {
        type: 1,
        id: 7,
        components: [
          {
            type: 3,
            id: 8,
            custom_id: "pronouns",
            placeholder: "Choose your pronouns",
            min_values: 1,
            max_values: 1,
            options: [
              { label: "she/her", value: "she" },
              { label: "he/him", value: "he" },
              { label: "they/them", value: "they", description: "Default" },
            ],
          },
        ],
      },
    ],
  });
  const command = { id: sf(NOW - 1280 * MINUTE, 1), type: 2, user: U.me, name: "ping", command_type: 1, authorizing_integration_owners: { "0": g.id } };
  w.say(1280, "pingu", "Pong! Gateway latency is **42 ms**.", { type: 20, application_id: U.pingu.id, interaction_metadata: command, interaction: { id: command.id, type: 2, name: "ping", user: U.me } });
  w.say(1200, "me", "on it! give me an hour", replyTo(mentionMe));
  w.say(1190, "gus", "", {
    message_reference: { type: 1, channel_id: g.ch.announcements, message_id: sf(NOW - 3 * DAY, 77), guild_id: g.id },
    message_snapshots: [{ message: { type: 0, content: "Wailscord 0.3.2 is out with a faster member list.", timestamp: iso(NOW - 3 * DAY), edited_timestamp: null, flags: 0, mentions: [], attachments: [], embeds: [], components: [] } }],
  });
  w.say(1180, "taro", "replying to something that is gone now", {
    type: 19,
    message_reference: { type: 0, channel_id: w.channelId, message_id: sf(NOW - 1185 * MINUTE, 99), guild_id: g.id },
    referenced_message: null,
  });
  w.say(1170, "milo", "this message has been edited", { edited_timestamp: iso(NOW - 1165 * MINUTE) });
}

function generalRecent(w: Writer): Message {
  w.system(900, "lena", 8);
  w.system(899, "cleo", 11, "", {});
  w.say(46, "milo", `Here's the [moderation app](https://discord.com/oauth2/authorize?client_id=${U.warden.id}) for your server.`);
  if (new URLSearchParams(globalThis.location?.search).has("appInstall")) {
    const link = `https://discord.com/oauth2/authorize?client_id=${pixelStore.id}`;
    w.say(46, "ada", `[Add to Homelab](${link}&scope=bot&permissions=2048&guild_id=${G.homelab.id}&disable_guild_select=true) or [get personal commands](${link}&scope=applications.commands&integration_type=1).`);
  }
  if (new URLSearchParams(globalThis.location?.search).has("oauth")) {
    w.say(45, "kai", oauthLinks.map((link, i) => `[${["Sign in", "Post to a channel", "Connect the game", "Enter a TV code", "Sign in to an adult app"][i]}](${link})`).join(", "));
  }
  const store = `https://discord.com/discovery/applications/${pixelStore.id}/store`;
  w.say(45, "ada", `Here's the Pixel Foundry store: ${store}`);
  w.say(44, "kai", `[Forest tiles](${store}/${pixelStore.item}) for the new world`);
  w.say(43, "lena", `These are the [personal](${store}/${pixelStore.personal}) and [server](${store}/${pixelStore.server}) plans.`);
  const shop = `https://discord.com/channels/${G.lounge.id}/shop`;
  w.say(42, "lena", `The new prints are up. ${shop}`);
  w.say(41, "ada", `My favorite set: ${shop}/${DAYLIGHT_PRODUCT.id}`);
  const application = { id: sf(NOW - DAY), name: "Midnight Rally", bot: U.pingu };
  w.system(40, "lena", 32, "", { application });
  w.system(39, "kai", 33, "", { application });
  w.system(38, "kai", 34, "", { application });
  w.system(37, "lena", 32);
  w.system(36.5, "ada", 44, "", { purchase_notification: {
    type: 0, guild_product_purchase: { listing_id: DAYLIGHT_PRODUCT.id, product_name: DAYLIGHT_PRODUCT.name },
  } });
  w.system(36, "lena", 25, "", { role_subscription_data: {
    role_subscription_listing_id: ROLE_SUBSCRIPTION_FIXTURE.supporter,
    tier_name: "Supporter",
    total_months_subscribed: 1,
    is_renewal: false,
  } });
  w.system(35, "kai", 25, "", { role_subscription_data: {
    role_subscription_listing_id: ROLE_SUBSCRIPTION_FIXTURE.contributor,
    tier_name: "Contributor",
    total_months_subscribed: 6,
    is_renewal: true,
  } });
  w.system(34, "lena", 69, "", { guild_space_data: {
    whiteboard_busy: { sampled_user_ids: [U.lena.id, U.kai.id], connected_user_count: 4 },
  } });
  w.system(33, "kai", 69, "", { guild_space_data: {
    leaderboard: { event: 1, stat: 1, user_id: U.kai.id, value: 14400000 },
  } });
  w.system(32, "lena", 69, "", { guild_space_data: {
    music: { event: 1, user_id: U.lena.id, track_title: "Night Drive" },
  } });
  const starter = w.say(800, "kai", "Let's plan the 0.4 release in a thread");
  w.system(799, "kai", 18, "Release planning", { message_reference: { channel_id: starter.id, guild_id: g.id } });
  w.say(600, "milo", "grouping test: first message");
  w.say(598, "milo", "second one, two minutes later (same group)");
  w.say(586, "milo", "third one, twelve minutes later (new group)");
  w.say(300, "nova", "pinned the release checklist");
  w.system(299, "nova", 6, "", { message_reference: { channel_id: w.channelId, message_id: starter.id, guild_id: g.id } });
  if (restrictedMode) {
    w.say(85, "dax", "Did the signups close?");
    const question = w.say(84, "dax", "Can I still join the night shift?");
    w.say(83, "iris", "There are two spots left.");
    w.say(82, "sol", "The roster is pinned.", replyTo(question));
    w.say(81, "gus", "Use the old schedule", { flags: 1 << 17 });
  }
  for (const [i, line] of ["anyone around?", "ok I'll wait", "wb!", "the typing indicator looks right now", "nice work everyone", `<@${U.me.id}> new build is up, can you test the composer?`].entries()) {
    w.say(60 - i * 9, (["juno", "juno", "sol", "ada", "nova", "kai"] as UserKey[])[i], line);
  }
  return starter;
}

function generalReactions(msgs: Message[]): void {
  const at = (i: number) => msgs[msgs.length - i];
  at(1).reactions = [reaction(E.thumbsup, 3, { me: true }), reaction(E.eyes, 1)];
  const byContent = (s: string) => msgs.find((m) => m.content.startsWith(s));
  const md = byContent("**Markdown check**");
  if (md != null) md.reactions = [reaction(E.fire, 4, { burst: 2, meBurst: true }), reaction(customEmoji(g, "partyblob"), 7, { me: true }), reaction(customEmoji(g, "kekw"), 2), reaction(E.joy, 12)];
  const wall = byContent("new wallpaper");
  if (wall != null) wall.reactions = [reaction(E.heart, 9, { me: true, burst: 3, colors: ["#ff5c8a", "#ffd1dc"] })];
}

function makeGeneral(): { messages: Message[]; release: Channel; starter: Message } {
  const w = new Writer(g.ch.general, g);
  generalFiller(w);
  generalMarkdown(w);
  const mentionMe = w.say(2550, "nova", `<@${U.me.id}> can you take a look at the member list virtualization?`);
  generalMedia(w);
  generalEmbeds(w);
  generalInteractive(w, mentionMe);
  const starter = generalRecent(w);
  generalReactions(w.out);
  const release = thread(g, starter.id, "general", "Release planning", "kai", { joined: true, messageCount: 5, memberCount: 4, flags: spoilerMode ? 1 << 21 : 0 });
  starter.thread = release;
  starter.pinned = true;
  mentionMe.pinned = true;
  linkDemoMessages(w);
  const preview = new URLSearchParams(globalThis.location?.search).get("filePreview");
  if (preview) {
    const text = preview === "large" ? "Every row of this report is stored locally.\n".repeat(1500)
      : preview === "code" ? Array.from({ length: 111 }, (_, i) => `const row${i} = ${i};`).join("\n")
      : "# Weekend plans\n\nBring **maps** and a compass.\n\n- Meet at 10\n- Share the route\n\n| Day | Miles |\n| --- | ---: |\n| Sat | 12 |\n\nDistance: $d = vt$.\n\n```ts\nconst miles = 12;\n```";
    const name = preview === "large" ? "report.txt" : preview === "code" ? "rows.js" : preview === "spoiler" ? "SPOILER_plans.md" : "plans.md";
    w.say(0, "nova", "", { attachments: [file(name, `data:text/plain;base64,${btoa(text)}`, text.length, "text/plain; charset=utf-8")] });
  }
  if (new URLSearchParams(globalThis.location?.search).has("spotifyInvite")) {
    w.say(0, "lena", "", { activity: { type: 3, party_id: `spotify:${U.lena.id}` } });
  } else if (gameInvite) {
    const application = gameInvite === "room" ? orbitApp : gameCommerceApplication;
    w.say(0, gameInvite === "outgoing" ? "me" : "nova", "", { application, activity: {
      type: gameInvite.startsWith("request") || gameInvite === "outgoing" ? 5 : gameInvite.startsWith("watch") ? 4 : 1,
      party_id: gameInvite.endsWith("expired") ? "past-party" : "moon-party",
    } });
  } else if (channelActivity && channelActivity !== "dm") {
    w.say(0, "nova", "", { application: orbitApp, activity_instance: { id: `gc:${g.ch.general}:810` } });
  }
  return { messages: w.out, release, starter };
}

function releaseThread(t: Channel, starter: Message): Message[] {
  const w = new Writer(t.id, g);
  w.say(800, "kai", "", { ...replyTo(starter), type: 21 });
  w.say(799, "kai", "Scope: member list, forum view, settings search");
  w.say(780, "nova", "I'd add the update gate too");
  w.say(770, "milo", "+1, and the QR login");
  w.say(700, "me", "I can take the composer");
  w.say(650, "kai", `great, ${E.rocket}`);
  const mention = new URLSearchParams(globalThis.location?.search).get("roleMention");
  if (mention) {
    const sent = Date.now() - (mention === "expired" ? 16 * MINUTE : MINUTE);
    w.say(0, "me", `<@&${g.role.Contributors}> can you check the mobile layout?`,
      { id: sf(sent, 51), timestamp: iso(sent), flags: 1 << 8, mention_roles: [g.role.Contributors] });
    t.message_count = t.total_message_sent = w.out.length;
  }
  t.last_message_id = w.out.at(-1)?.id;
  t.member_ids_preview = [U.kai.id, U.nova.id, U.milo.id, U.me.id];
  return w.out;
}

function forum(): { posts: Channel[]; messages: Map<string, Message[]> } {
  const tag = (name: string) => g.channels.find((c) => c.id === g.ch.help)?.available_tags?.find((x) => x.name === name)?.id ?? "";
  const specs: [number, UserKey, string, string, string[], number, string[], Partial<Message>?][] = [
    [6 * DAY / MINUTE, "nova", "Read before posting", "Include your OS, the app version and steps to reproduce.", [], 2, []],
    [400, "sol", "Member list shows the wrong online count", "After a reconnect the count is off by a few. macOS 15, 0.3.2.", [tag("Bug"), tag("macOS")], 0, ["It's the INVALIDATE op, fixed in main", "confirmed fixed, thanks!"], { attachments: [image("member-list.png", 900, 600)] }],
    [200, "otto", "How do I enable developer mode?", "I want the Copy ID entries.", [tag("Question"), tag("Solved")], 0, ["Settings, Advanced, Developer Mode"]],
    [50, "gus", "Window does not remember its size", "Every launch opens at 940x500.", [tag("Bug")], 0, []],
  ];
  if (restrictedMode) specs.push(
    [45, "iris", "How do I share a window?", "These are my display settings.", [], 0, [], { attachments: [image("settings.png", 900, 600)] }],
    [40, "dax", "Where are chat logs stored?", "My cache is full.", [], 0, [], { attachments: [image("cache.png", 900, 600)] }],
    [35, "gus", "Weekly meetup", "Here's the old schedule.", [], 0, [], { flags: 1 << 17 }],
  );
  if (inviteForum) specs.push([14, "nova", "Moonberry co-op", "Two seats left for the **harvest run**. Bring a lantern, we start at the greenhouse and finish before the frost.", [], 0, ["On my way"],
    { application: gameCommerceApplication, activity: { type: 1, party_id: "moon-party" } }]);
  const posts: Channel[] = [];
  const messages = new Map<string, Message[]>();
  specs.forEach(([ago, owner, name, body, tags, flags, replies, starter], i) => {
    const id = sf(NOW - ago * MINUTE, 500 + i);
    const w = new Writer(id, g);
    const first = w.say(ago, owner, body, { id, ...starter });
    first.reactions = [reaction(E.thumbsup, 2 + i)];
    replies.forEach((text, j) => w.say(ago - 10 - j * 5, j % 2 === 0 ? "milo" : owner, text));
    const post = thread(g, id, "help", name, owner, { tags, flags, messageCount: replies.length, memberCount: 2 + replies.length });
    if (g.properties.features.includes("ROLE_SUBSCRIPTIONS_ENABLED")) post.type = 19;
    if (restrictedMode === "reports" && tags.includes(tag("Solved")) && post.thread_metadata) post.thread_metadata.archived = true;
    post.last_message_id = w.out.at(-1)?.id;
    posts.push(post);
    messages.set(id, w.out);
  });
  return { posts, messages };
}

function addForwards(off: Writer, source: Message) {
  off.say(13, "lena", "", { flags: 1 << 14,
    message_reference: { type: 1, guild_id: g.id, channel_id: source.channel_id, message_id: source.id },
    message_snapshots: [{ message: { content: source.content, timestamp: source.timestamp } }],
  });
  off.say(12, "ada", "", { flags: 1 << 14,
    message_reference: { type: 1, guild_id: G.pixel.id, channel_id: G.pixel.ch.wip, message_id: sf(NOW - DAY, 54) },
    message_snapshots: [{ message: { content: "Post your sketches in the workshop thread.", timestamp: iso(NOW - DAY) } }],
  });
  const guildId = GAME_COMMUNITY_FIXTURE.guildIds[1];
  off.say(11, "nova", "", { flags: 1 << 14,
    message_reference: { type: 1, guild_id: guildId, channel_id: String(BigInt(guildId) + 100n), message_id: sf(NOW - 80 * MINUTE, 56) },
    message_snapshots: [{ message: { content: "Co-op playtest starts at six.", timestamp: iso(NOW - 80 * MINUTE) } }],
  });
}

function addOffTopicPreviews(off: Writer, source: Message) {
  const options = new URLSearchParams(globalThis.location?.search);
  if (options.has("premiumCommand")) {
    const bot = { id: pixelStore.id, username: "Pixel Foundry", avatar: null, global_name: null, discriminator: "0", bot: true };
    const command = { id: sf(NOW - MINUTE, 891), type: 2, name: "expand", user: U.me };
    off.say(1, bot, "This command requires Pixel Foundry Plus.", { type: 26, application_id: bot.id,
      interaction: command, interaction_metadata: { ...command, authorizing_integration_owners: { "0": g.id } } });
  }
  if (options.has("mediaPosts")) {
    const post = g.threads.find((t) => t.type === 19 && t.owner_id === U.sol.id);
    if (post) {
      const url = `https://discord.com/channels/${g.id}/${post.parent_id}/threads/${post.id}/${post.id}`;
      off.say(1, "sol", url, { embeds: [{ type: "post_preview", url }] });
    }
  }
  if (options.has("attachment-edits")) {
    off.say(26, "ada", "Stage plan", { attachments: [image("plan.png", 300, 180)] });
    off.say(25, "me", "", { attachments: [image("evening.png", 430, 210, { description: "Evening show" }),
      file("lineup.zip", "https://cdn.discordapp.com/attachments/42/43/lineup.zip", 2401, "application/zip")] });
    off.say(24, "me", "Map of the gardens", { attachments: [image("garden.png", 320, 140)] });
  }
  if (options.has("embed-links")) {
    off.say(23, "ada", "Here's the tournament schedule: https://example.org/rounds", {
      embeds: [{ type: "link", title: "Tournament schedule", url: "https://example.org/rounds" }],
    });
    off.say(22, "me", "Two venues: https://example.org/hall https://example.org/garden", { embeds: [
      { type: "link", title: "Concert Hall", description: "Doors open at 7pm.", url: "https://example.org/hall" },
      { type: "components", components: [{ type: 17, components: [{ type: 10, content: "**Garden Stage** opens at 9pm." }] }] },
    ] });
  }
  if (options.has("social-links")) {
    off.say(21, "lena", `Meet the host: https://discord.com/users/${U.nova.id}`);
    off.say(20, "ada", `https://discord.com/users/${U.iris.id} https://discord.com/users/${U.dax.id}`);
    off.say(19, "lena", `||https://discord.com/users/${U.kai.id}||`);
    off.say(18, "nova", `https://discord.com/channels/${g.id}/${g.ch.vc_general}\nhttps://discord.com/channels/${g.id}/${g.ch.stage}`);
    off.say(17, "kai", `https://discord.com/users/${U.me.id}?tab=wishlist`);
  }
  if (options.has("template-links")) {
    off.say(16, "lena", "||https://discord.new/garden||");
    off.say(15, "ada", "https://discord.new/expired");
    off.say(14, "nova", "https://discord.new/garden");
  }
  if (options.has("forward-links")) addForwards(off, source);
  if (!options.has("forward-stickers")) return;
  const stickers = [g.stickers[0]];
  const original = off.say(10, "iris", "", { sticker_items: [], stickers });
  off.say(9, "ada", "", { flags: 1 << 14,
    message_reference: { type: 1, guild_id: g.id, channel_id: original.channel_id, message_id: original.id },
    message_snapshots: [{ message: { content: "", timestamp: original.timestamp, stickers } }],
  });
}

function smallChannels(out: Map<string, Message[]>): void {
  if (g.ch["pingu-games"]) {
    const room = new Writer(g.ch["pingu-games"], g);
    room.say(3, "nova", "Anyone up for a round?");
    room.say(2, "milo", "I’m in!");
    room.say(1, "nova", `Join my table: https://discord.com/channels/${g.id}/${room.channelId}#table/4`);
    out.set(room.channelId, room.out);
  }
  const ann = new Writer(g.ch.announcements, g);
  ann.say(4 * DAY / MINUTE, "nova", "**Wailscord 0.3.2** is out with a faster member list. Grab it from the releases page.", { flags: 1 });
  ann.say(2 * DAY / MINUTE, "nova", "Community call this Friday in the Town Hall stage.", { flags: 1, reactions: [reaction(E.tada, 31, { me: true })] });
  ann.say(30, "nova", `<@${U.me.id}> thanks for the composer work, it ships in 0.4!`, { flags: 1 });
  out.set(g.ch.announcements, ann.out);
  const rules = new Writer(g.ch.rules, g);
  rules.say(30 * DAY / MINUTE, "nova", "## Rules\n1. Be kind.\n2. No spam or self promotion.\n3. Keep NSFW in <#" + g.ch.afterdark + ">.\n4. Use threads for long discussions.");
  out.set(g.ch.rules, rules.out);
  const off = new Writer(g.ch.offtopic, g);
  off.system(450, "juno", 13, "", { message_reference: { guild_id: g.id, channel_id: g.ch.vc_general },
    call: { participants: [U.juno.id], ended_timestamp: iso(NOW - 409 * MINUTE) } });
  off.system(310, "ada", 65, "", { message_reference: { guild_id: g.id, channel_id: g.ch.vc_general },
    call: { participants: [U.ada.id, U.lena.id, U.kai.id, U.sol.id], ended_timestamp: iso(NOW - 248 * MINUTE) } });
  ["anyone watching the game tonight?", "no spoilers pls", "it's a 0-0 so far", `${E.pizza} pizza or tacos`].forEach((t, i) => off.say(240 - i * 20, (["juno", "lena", "taro", "cleo"] as UserKey[])[i], t));
  off.system(30, "kai", 65, "", { message_reference: { guild_id: g.id, channel_id: g.ch.vc_general },
    call: { participants: [U.kai.id, U.milo.id], ended_timestamp: null } });
  off.system(25, "kai", 13, "", { message_reference: { guild_id: g.id, channel_id: g.ch.vc_general } });
  addOffTopicPreviews(off, ann.out[1]);
  out.set(g.ch.offtopic, off.out);
  const bots = new Writer(g.ch.botspam, g);
  for (let i = 0; i < 8; i++) bots.say(500 - i * 30, "pingu", `Level up! <@${CROWD[i].id}> reached level ${i + 3}.`);
  out.set(g.ch.botspam, bots.out);
  const staff = new Writer(g.ch.staff, g);
  staff.say(100, "milo", "Heads up, raid wave from new accounts yesterday. Verification level is now High.");
  staff.say(95, "ada", "noted");
  staff.system(89, "milo", 38);
  staff.system(88, "nova", 36, iso(NOW - 22 * MINUTE));
  staff.system(82, "milo", 58);
  staff.system(80, "ada", 59, "", { mentions: [U.otto] });
  staff.system(76, "nova", 60, "", { mentions: [U.iris] });
  staff.system(73, "ada", 61, "", { mentions: [U.dax] });
  staff.system(72, "ada", 62);
  staff.system(54, "milo", 39);
  staff.system(51, "nova", 37);
  staff.system(22, "pingu", 16);
  staff.system(21, "pingu", 17);
  staff.system(20, "pingu", 14);
  out.set(g.ch.staff, staff.out);
  const show = new Writer(g.ch.showcase, g);
  show.say(700, "yuki", "made a custom theme", { attachments: [image("theme.png", 1600, 1000)], reactions: [reaction(E.sparkles, 14, { me: true })] });
  if (new URLSearchParams(globalThis.location?.search).has("clips")) {
    const screen = { width: 480, height: 270 };
    const clip = {
      ...screen, flags: 1, clip_created_at: iso(NOW - 32 * MINUTE),
      application: { id: sf(NOW - DAY), name: "Midnight Rally" },
      clip_participants: [U.iris, U.ada, U.dax, U.yuki, U.lena, U.milo, U.kai, U.sol],
    };
    show.say(30, "ada", "", { attachments: [
      file("rally.mp4", MEDIA.video, 20000, "video/mp4", clip),
      file("replay.mp4", MEDIA.video, 20000, "video/mp4", screen),
      file("SPOILER_final.mp4", MEDIA.video, 20000, "video/mp4", { ...clip, title: "Final score" }),
    ] });
    show.say(25, "kai", "", { attachments: [file("match.mp4", MEDIA.video, 20000, "video/mp4", { ...clip, title: "Overtime" })] });
  }
  out.set(g.ch.showcase, show.out);
  const old = new Writer(g.ch.oldgeneral, g);
  old.say(300 * DAY / MINUTE, "nova", "This channel is archived. Head over to <#" + g.ch.general + ">.");
  const linked = g.channels.find((channel) => channel.id === g.ch.oldgeneral)?.linked_lobby;
  if (linked) old.system(14 * DAY / MINUTE, "nova", 49, "", { application_id: linked.application_id });
  out.set(g.ch.oldgeneral, old.out);
}

export function loungeMessages(): Map<string, Message[]> {
  const out = new Map<string, Message[]>();
  const { messages, release, starter } = makeGeneral();
  out.set(g.ch.general, messages);
  out.set(release.id, releaseThread(release, starter));
  const { posts, messages: postMessages } = forum();
  for (const [id, msgs] of postMessages) out.set(id, msgs);
  const modId = sf(NOW - 90 * MINUTE, 600);
  const mod = thread(g, modId, "staff", "raid follow-up", "milo", { type: 12, messageCount: 1, memberCount: 2 });
  const mw = new Writer(modId, g);
  mw.say(90, "milo", "Collected the account IDs here.");
  out.set(modId, mw.out);
  g.threads = [release, mod, ...posts];
  smallChannels(out);
  const stage = new Writer(g.ch.stage, g);
  stage.system(150, "ada", 28, "Community questions");
  if (g.stages.has(g.ch.stage)) {
    stage.system(30, "nova", 27, "Weekly community call");
    stage.system(27, "ada", 29);
    stage.system(20, "nova", 31, "Weekly community call: member questions");
    stage.system(5, "cleo", 30);
  }
  out.set(g.ch.stage, stage.out);
  return out;
}
