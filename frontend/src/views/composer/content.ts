import { nameToSurrogate } from "@/markdown";
import type { Channel, Emoji } from "@/discord/types";
import { getCurrentUser, getEmojis, getGuilds } from "@/stores";
import { replyEmojiAllowed } from "@/stores/actions/activityReply";
import { convertEmoticons } from "@/stores/userSettings";
import { markdownLeaves } from "./editor/markdown";

const EMOTICONS: Record<string, string> = {
  ":)": "slight_smile", ":(": "slight_frown", ";)": "wink", ":d": "smiley",
  ":p": "stuck_out_tongue", ";p": "stuck_out_tongue_winking_eye", ":o": "open_mouth",
  ":/": "confused", ":|": "neutral_face", ":*": "kissing_heart", "8)": "sunglasses",
  ":'(": "cry", ":')": "joy", "xd": "laughing", ">:(": "angry", "o:)": "innocent",
  "<3": "heart", "</3": "broken_heart",
};

const EMOJI = /(?<!<a?):([\w+-]{2,32}):(?!\d)|(?<![^\s*_~|])(?:[>o]?:'?-?[()dop/|*]|;-?[)p]|8-?\)|xd|<\/?3)(?=$|[\s!?,.*_~|])/gi;

export function messageFile(text: string, extension = "txt") {
  return new File([text], `message.${extension}`, { type: "text/plain" });
}

export function draftAttachment(value: string) {
  const fence = value.includes("```") && /^(.*)```(\w+)\n(.*)```(.*)$/s.exec(value);
  return fence ? { file: messageFile(fence[3], fence[2]), caption: fence[1] + fence[4] } : { file: messageFile(value), caption: "" };
}

export function pasteLongText(text: string, addFiles: (files: File[]) => void) {
  if (text.length <= 4000) return false;
  addFiles([messageFile(text)]);
  return true;
}

interface EmojiContext {
  channel: Channel;
  locked(emoji: Emoji): void;
}

function externalEmoji(name: string, { channel, locked }: EmojiContext) {
  let refused: Emoji | undefined;
  for (const guild of getGuilds()) {
    if (guild.id === channel.guild_id) continue;
    for (const emoji of getEmojis(guild.id)) {
      if (emoji.id == null || emoji.name !== name || emoji.available === false) continue;
      if (replyEmojiAllowed(channel, emoji.id, name, emoji.animated === true)) return emoji;
      refused ??= emoji;
    }
  }
  if (refused) locked(refused);
}

export function prepareContent(content: string, guildId: string | null, context?: EmojiContext): string {
  if (!/[:;8]|<\/?3|xd/i.test(content)) return content;
  const convert = convertEmoticons();
  const custom = guildId == null ? [] : getEmojis(guildId);
  const leaves = markdownLeaves(content);
  let index = 0;
  let end = leaves[0].content.length;
  return content.replaceAll(EMOJI, (whole, name: string | undefined, offset: number) => {
    while (end <= offset) end += leaves[++index].content.length;
    if (leaves[index].literal) return whole;
    if (name == null) {
      const emoji = convert && EMOTICONS[whole.toLowerCase().replace("-", "")];
      return emoji ? nameToSurrogate(emoji) : whole;
    }
    const own = custom.find((e) => e.id != null && e.name === name);
    if (own?.animated && context && !getCurrentUser()?.premium_type) {
      context.locked(own);
      return whole;
    }
    const surrogate = own ? "" : nameToSurrogate(name);
    if (surrogate) return surrogate;
    const e = own ?? (context && externalEmoji(name, context));
    return e ? `<${e.animated === true ? "a" : ""}:${name}:${e.id}>` : whole;
  });
}
