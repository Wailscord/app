import type { Message } from "@/discord/types";
import { usesEmbed } from "@/views/discoverGames/personal";
import { messageText, previewEmbed } from "@/views/chat/constants";

export interface AnnouncementParts {
  title?: string;
  body: string;
  embed?: { url?: string; author?: string; authorIcon?: string; provider?: string; providerIcon?: string; color?: string };
}

export function announcementParts(message: Message): AnnouncementParts {
  let content = messageText(message, "summary");
  let source: AnnouncementParts["embed"];
  if (usesEmbed(message, content)) {
    const embed = message.embeds?.find(previewEmbed);
    const text = [embed?.title && `# ${embed.title}`, embed?.description].filter(Boolean).join("\n");
    if (embed && text) {
      content = text;
      const author = embed.author?.name, provider = embed.footer?.text ?? embed.provider?.name;
      if (author || provider || embed.url) source = { url: embed.url, author, provider,
        authorIcon: embed.author?.proxy_icon_url ?? embed.author?.icon_url, providerIcon: embed.footer?.proxy_icon_url ?? embed.footer?.icon_url,
        color: embed.color == null ? undefined : `#${embed.color.toString(16).padStart(6, "0")}` };
    }
  }
  const end = content.indexOf("\n");
  const title = /^#{1,3}\s+(.+)$/.exec(end < 0 ? content : content.slice(0, end))?.[1].trim();
  if (!title) return { body: content, embed: source };
  return { title, body: end < 0 ? "" : content.slice(end + 1).trimStart(), embed: source };
}
