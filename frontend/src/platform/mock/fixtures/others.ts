import type { Message } from "@/discord/types";
import { MessageFlags } from "@/views/chat/constants";
import { DAY, MINUTE, NOW, pick, rng } from "../util";
import { pixelStore } from "./channelActivity";
import { DMS } from "./dms";
import { E } from "./emoji";
import { G, type GuildFixture } from "./guilds";
import { MEDIA, Writer, file, image, reaction, replyTo } from "./kit";
import { accounts, U } from "./users";

const CHAT = [
  "hey!",
  "how's everyone doing",
  "pretty good, you?",
  "just finished a long week",
  "same lol",
  "anyone have recommendations?",
  "check the pinned messages",
  "oh nice, thanks",
  "that looks great",
  "I'll try it tonight",
  "let me know how it goes",
  "will do",
];

function chatter(guild: GuildFixture, seed: number, out: Map<string, Message[]>): void {
  const r = rng(seed);
  const authors = guild.members.map((m) => Object.values(U).find((u) => u.id === m.user_id)).filter((u) => u != null && u.id !== U.me.id);
  for (const c of guild.channels) {
    if (c.type !== 0) continue;
    const w = new Writer(c.id, guild);
    let t = 3 * DAY / MINUTE + Math.floor(r() * 2000);
    const n = 3 + Math.floor(r() * 6);
    for (let i = 0; i < n; i++) {
      t -= 20 + Math.floor(r() * 400);
      const author = authors.length > 0 ? pick(r, authors) : U.nova;
      if (author != null) w.say(t, author, pick(r, CHAT));
    }
    out.set(c.id, w.out);
  }
}

function guildSpecials(out: Map<string, Message[]>): void {
  const pixel = new Writer(G.pixel.ch.wip, G.pixel);
  pixel.say(400, "rhea", "work in progress, feedback welcome", { attachments: [image("wip.png", 1200, 900)] });
  pixel.say(30, "yuki", "the lighting is so good");
  pixel.say(12, "lena", `agreed ${E.sparkles}`);
  out.set(G.pixel.ch.wip, pixel.out);
  const rustHelp = new Writer(G.rust.ch.help, G.rust);
  rustHelp.say(300, "otto", "```rust\nlet v: Vec<i32> = Vec::new();\nv.push(1); // error\n```\nwhy does this not compile?");
  const answer = rustHelp.say(280, "kai", "`v` needs to be `let mut v`");
  rustHelp.say(270, "otto", "oh. thanks!", replyTo(answer));
  rustHelp.say(25, "milo", `<@${U.me.id}> you asked about borrowck errors yesterday, this thread is a good read`);
  rustHelp.say(5, "ada", `<@${U.me.id}> also see the book chapter on ownership ${E.crab}`);
  out.set(G.rust.ch.help, rustHelp.out);
  const alerts = new Writer(G.homelab.ch.alerts, G.homelab);
  alerts.say(200, "warden", "", { embeds: [{ type: "rich", title: "Disk usage above 90%", description: "`/dev/sda1` on **nas-01** is at 93%.", color: 0xed4245, footer: { text: "Warden monitoring" }, timestamp: new Date(NOW - 200 * MINUTE).toISOString() }] });
  alerts.say(20, "warden", "", { embeds: [{ type: "rich", title: "Resolved", description: "Disk usage back to 71%.", color: 0x57f287 }] });
  const embed = (type: string, fields: Record<string, string>, description?: string) =>
    ({ embeds: [{ type, description, fields: Object.entries(fields).map(([name, value]) => ({ name, value, inline: false })) }] });
  alerts.system(16, "bram", 24, "", embed("auto_moderation_message", {
    rule_name: "Block Commonly Flagged Words", channel_id: G.homelab.ch.general, decision_id: "homelab-1", decision_outcome: "blocked",
    keyword: "free nitro*", keyword_matched_content: "free nitro", timeout_duration: "60",
  }, "get free nitro at this totally real site"));
  alerts.system(12, "warden", 24, "", embed("auto_moderation_notification", {
    notification_type: "raid", raid_type: "JOIN_RAID", join_attempts: "48", raid_datetime: new Date(NOW - 12 * MINUTE).toISOString(),
  }));
  alerts.system(8, "kai", 24, "", embed("auto_moderation_notification", { notification_type: "mention_raid", raid_datetime: new Date(NOW - 8 * MINUTE).toISOString() }));
  out.set(G.homelab.ch.alerts, alerts.out);
}

function directMessages(out: Map<string, Message[]>): void {
  const nova = new Writer(DMS.nova.id, null);
  nova.system(3010, "me", 67, "Loved your latest drawing. Can we catch up?");
  nova.say(3000, "nova", "hey, got a minute for a quick call?");
  nova.system(2998, "nova", 3, "", { call: { participants: [U.nova.id], ended_timestamp: new Date(NOW - 2997 * MINUTE).toISOString() } });
  nova.say(2995, "me", "sure");
  nova.system(2990, "nova", 3, "", { call: { participants: [U.nova.id, U.me.id], ended_timestamp: new Date(NOW - 2950 * MINUTE).toISOString() } });
  nova.say(2900, "nova", "thanks, that helped a lot");
  nova.say(1000, "me", "sent you the build", { attachments: [file("wailscord-0.4.0-beta.zip", "https://example.com/files/wailscord-0.4.0-beta.zip", 44_812_331, "application/zip")] });
  nova.say(980, "nova", `got it ${E.thumbsup}`, { reactions: [reaction(E.heart, 1, { me: true })] });
  nova.system(480, "nova", 51, "", { application_id: pixelStore.id });
  nova.system(400, "me", 3, "", { call: { participants: [U.me.id], ended_timestamp: new Date(NOW - 399 * MINUTE).toISOString() } });
  out.set(DMS.nova.id, nova.out);
  const lena = new Writer(DMS.lena.id, null);
  lena.system(5010, "lena", 67);
  lena.say(5000, "lena", "this song has been on repeat all week");
  lena.say(4990, "lena", "", { attachments: [file("demo.mp3", MEDIA.audio, 88_000, "audio/mpeg")] });
  lena.say(4900, "me", "it's so good");
  lena.system(1, "lena", 3, "", { call: { participants: [U.lena.id], ended_timestamp: null } });
  out.set(DMS.lena.id, lena.out);
  const pingu = new Writer(DMS.pingu.id, null);
  pingu.say(9000, "pingu", "Thanks for adding Pingu! Type `/help` in a server to get started.", { embeds: [{ type: "rich", title: "Getting started", description: "Use `/ping`, `/remind` and `/poll`.", color: 0x5865f2 }] });
  pingu.say(130, "pingu", "", { application_id: U.pingu.id, embeds: [{ type: "components", components: [
    { type: 17, accent_color: 0x57f287, components: [
      { type: 10, content: "### Tournament bracket\nThe first match is **Blue vs. Green**." },
      { type: 24, items: [{ label: "Match rules", components: [{ type: 10, content: "Best of three. The winner plays Red." }] }] },
      { type: 1, components: [{ type: 2, label: "Join team", style: 1, custom_id: "bracket:join" }] },
    ] },
  ] }] });
  pingu.say(120, "pingu", "", { embeds: [{ type: "audio", title: "Tournament chime", url: "https://example.org/tournament",
    provider: { name: "Pingu Radio" }, description: "Listen for this sound when your match starts.",
    audio: { url: "https://example.org/bell.mp3", proxy_url: "https://media.discordapp.net/assets/bell.mp3", content_type: "audio/mpeg" },
    thumbnail: { url: "https://cdn.discordapp.com/attachments/42/43/chime.png", width: 80, height: 80 },
  }] });
  const invitation = pingu.say(95, "pingu", "", {
    flags: MessageFlags.IS_COMPONENTS_V2, application_id: U.pingu.id,
    components: [{ type: 17, accent_color: 0x5865f2, components: [
      { type: 29, components: [{ type: 10, content: "### Friday game night\nThe first round starts at **7 PM**." }],
        trailing_accessory: { type: 25, groups: [{ components: [
          { type: 26, style: 1, label: "Event notifications", custom_id: "role:events" },
          { type: 26, style: 3, label: "Help Center", url: "https://support.discord.com/" },
        ] }] } },
      { type: 24, items: [
        { label: "How to join", expanded: true, components: [{ type: 10, content: "Meet in the Lounge voice channel." }] },
        { label: "What are we playing?", components: [{ type: 10, content: "We'll vote for a game before the first round." }] },
        { label: "Bonus round", spoiler: true, expanded: true, components: [{ type: 10, content: "The secret word is penguin." }] },
      ] },
    ] }, { type: 1, components: [{ type: 2, label: "Count me in", style: 1, custom_id: "attend" }] }],
  });
  pingu.say(90, "me", "See you there!", replyTo(invitation));
  out.set(DMS.pingu.id, pingu.out);
  const otto = new Writer(DMS.otto.id, null);
  otto.say(100, "me", "did the NAS survive?");
  otto.say(8, "otto", "barely lol");
  otto.say(7, "otto", "replacing the disk this weekend");
  out.set(DMS.otto.id, otto.out);
  const kai = new Writer(DMS.kai.id, null);
  kai.say(20 * DAY / MINUTE, "kai", "welcome to the team!");
  out.set(DMS.kai.id, kai.out);

  const cleo = new Writer(DMS.cleo.id, null);
  cleo.say(35, "cleo", "Hey, Juno said you might have room for one more this weekend?");
  const vex = new Writer(DMS.vex.id, null);
  vex.say(42, "vex", "You won a giveaway! Reply to claim your prize.");
  if (new URLSearchParams(globalThis.location?.search).has("requestPreview")) {
    cleo.say(34, "cleo", "[Game schedule](https://example.invalid/weekend) <:wave:123456789012345678>", {
      attachments: [image("schedule.png", 320, 180)],
    });
    cleo.say(33, "cleo", "", { flags: MessageFlags.HAS_SNAPSHOT, message_reference: { type: 1 },
      message_snapshots: [{ message: { content: "Map: https://example.invalid/map", attachments: [image("treasure-map.png", 320, 180)] } }] });
    vex.say(41, "vex", "https://example.invalid/prize");
  }
  out.set(DMS.cleo.id, cleo.out);
  out.set(DMS.vex.id, vex.out);
}

function groupMessages(out: Map<string, Message[]>): void {
  const weekend = new Writer(DMS.weekend.id, null);
  weekend.system(4000, "juno", 1, "", { mentions: [{ ...U.me }] });
  weekend.system(3990, "juno", 4, "Weekend plans");
  weekend.say(3980, "juno", "board games on saturday?");
  weekend.say(3970, "milo", "I'm in");
  weekend.say(3960, "cleo", "only if we play something short this time");
  weekend.say(40, "juno", `${E.game} confirmed for 7pm`, { reactions: [reaction(E.thumbsup, 2)] });
  weekend.system(12, "juno", 3, "", { call: { participants: [U.juno.id, U.milo.id], ended_timestamp: null } });
  out.set(DMS.weekend.id, weekend.out);
  const unnamed = new Writer(DMS.unnamed.id, null);
  unnamed.say(2000, "me", "making a group for the release");
  unnamed.say(1990, "kai", "nice");
  unnamed.system(18, "kai", 3, "", { call: { participants: [U.kai.id, U.me.id], ended_timestamp: null } });
  out.set(DMS.unnamed.id, unnamed.out);
}

export function otherMessages(): Map<string, Message[]> {
  const out = new Map<string, Message[]>();
  const seeds: Record<string, number> = { pixel: 11, lofi: 12, rust: 13, speedrun: 14, boardgames: 15, cafe: 16, homelab: 17 };
  for (const [key, seed] of Object.entries(seeds)) chatter(G[key as keyof typeof G], seed, out);
  guildSpecials(out);
  if (accounts.primary) {
    directMessages(out);
    groupMessages(out);
  }
  return out;
}

