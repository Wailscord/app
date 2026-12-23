import type { Attachment, Embed, Emoji, Member, Message, Reaction, User } from "@/discord/types";
import { MINUTE, NOW, iso, sf } from "../util";
import type { GuildFixture } from "./guilds";
import { ALL_USERS, U, type UserKey } from "./users";

const USERS_BY_ID = new Map(ALL_USERS.map((u) => [u.id, u]));
let counter = 0;

export function userOf(who: UserKey | User): User {
  return typeof who === "string" ? U[who] : who;
}

export function messageMember(guild: GuildFixture | null, userId: string): Member | undefined {
  const m = guild?.members.find((x) => x.user_id === userId);
  if (m == null) return undefined;
  const { user_id: _userId, ...rest } = m;
  return rest;
}

function mentionsOf(content: string, guild: GuildFixture | null): Message["mentions"] {
  const ids = new Set([...content.matchAll(/<@!?(\d+)>/g)].map((x) => x[1]));
  const out: Message["mentions"] = [];
  for (const id of ids) {
    const u = USERS_BY_ID.get(id);
    if (u != null) out.push({ ...u, member: messageMember(guild, id) });
  }
  return out;
}

export class Writer {
  readonly out: Message[] = [];

  constructor(
    readonly channelId: string,
    readonly guild: GuildFixture | null,
  ) {}

  say(minutesAgo: number, who: UserKey | User, content: string, extra: Partial<Message> = {}): Message {
    const author = userOf(who);
    const at = NOW - minutesAgo * MINUTE;
    const msg: Message = {
      type: 0,
      content,
      mentions: mentionsOf(content, this.guild),
      mention_roles: [...content.matchAll(/<@&(\d+)>/g)].map((x) => x[1]),
      attachments: [],
      embeds: [],
      timestamp: iso(at),
      edited_timestamp: null,
      flags: 0,
      components: [],
      id: sf(at, ++counter),
      channel_id: this.channelId,
      author,
      pinned: false,
      mention_everyone: /@(everyone|here)\b/.test(content),
      tts: false,
      ...extra,
    };
    if (this.guild != null) {
      msg.guild_id = this.guild.id;
      const member = messageMember(this.guild, author.id);
      if (member != null && msg.webhook_id == null) msg.member = member;
    }
    this.out.push(msg);
    return msg;
  }

  system(minutesAgo: number, who: UserKey | User, type: number, content = "", extra: Partial<Message> = {}): Message {
    return this.say(minutesAgo, who, content, { type, ...extra });
  }
}

export function replyTo(target: Message): Partial<Message> {
  const { referenced_message: _nested, ...ref } = target;
  return {
    type: 19,
    message_reference: { type: 0, channel_id: target.channel_id, message_id: target.id, guild_id: target.guild_id },
    referenced_message: ref,
  };
}

type EmojiRef = string | { id: string; name: string; animated?: boolean };

export function reaction(e: EmojiRef, normal: number, o: { me?: boolean; burst?: number; meBurst?: boolean; colors?: string[] } = {}): Reaction {
  const emoji: Emoji = typeof e === "string" ? { id: null, name: e } : { id: e.id, name: e.name, animated: e.animated ?? false };
  const burst = o.burst ?? 0;
  return {
    emoji,
    count: normal,
    count_details: { burst, normal },
    burst_colors: burst > 0 ? (o.colors ?? ["#ffd166", "#ef476f"]) : [],
    me_burst: o.meBurst ?? false,
    me: o.me ?? false,
    ...{ burst_me: o.meBurst ?? false, burst_count: burst },
  };
}

let attachmentCounter = 0;

export function image(name: string, width: number, height: number, extra: Partial<Attachment> = {}): Attachment {
  const url = `https://picsum.photos/seed/${encodeURIComponent(name)}/${width}/${height}`;
  return {
    id: sf(NOW - 10 * MINUTE, 2000 + ++attachmentCounter),
    filename: name,
    size: width * height * 0.4,
    url,
    proxy_url: url,
    width,
    height,
    content_type: name.endsWith(".png") ? "image/png" : "image/jpeg",
    placeholder: "3PcNA4AId4iJd4eHeHiIeHd4BwAAAAAA",
    placeholder_version: 1,
    content_scan_version: 3,
    ...extra,
  };
}

export function file(name: string, url: string, size: number, contentType: string, extra: Partial<Attachment> = {}): Attachment {
  return {
    id: sf(NOW - 10 * MINUTE, 2000 + ++attachmentCounter),
    filename: name,
    size,
    url,
    proxy_url: url,
    content_type: contentType,
    content_scan_version: 3,
    ...extra,
  };
}

export const MEDIA = {
  video: "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
  audio: "https://interactive-examples.mdn.mozilla.net/media/cc0-audio/t-rex-roar.mp3",
};

export function picsum(seed: string, width: number, height: number): NonNullable<Embed["image"]> {
  const url = `https://picsum.photos/seed/${seed}/${width}/${height}`;
  return { url, proxy_url: url, width, height, flags: 0, placeholder: "3PcNA4AId4iJd4eHeHiIeHd4BwAAAAAA", placeholder_version: 1 };
}

export function customEmoji(guild: GuildFixture, name: string): { id: string; name: string; animated: boolean } {
  const e = guild.emojis.find((x) => x.name === name);
  if (e?.id == null || e.name == null) throw new Error(`fixture emoji ${name} is missing`);
  return { id: e.id, name: e.name, animated: e.animated === true };
}

export function emojiTag(guild: GuildFixture, name: string): string {
  const e = customEmoji(guild, name);
  return `<${e.animated ? "a" : ""}:${e.name}:${e.id}>`;
}
