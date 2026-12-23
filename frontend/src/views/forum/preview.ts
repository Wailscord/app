import type { Channel, Emoji, Message, Reaction } from "@/discord/types";
import { emptyReaction } from "@/stores/messageList";
import { t } from "@/i18n";
import { mediaWarning } from "@/views/chat/accessories/gallery";
import { AttachmentFlags, hasFlag, messageText, previewEmbed, showsEmbeds } from "@/views/chat/constants";
import type { Restriction } from "@/views/chat/restrictions";

export function defaultPostReaction(setting: Channel["default_reaction_emoji"], emojis: readonly Emoji[], roles: readonly string[]) {
  if (!setting) return;
  if (!setting.emoji_id) return setting.emoji_name ? emptyReaction({ name: setting.emoji_name, id: null }) : undefined;
  const emoji = emojis.find((item) => item.id === setting.emoji_id);
  if (!emoji?.name || emoji.available === false || (emoji.roles?.length && !emoji.roles.some((role) => roles.includes(role)))) return;
  return emptyReaction(emoji);
}

function topReaction(reactions: readonly Reaction[]) {
  let top: Reaction | undefined;
  let best = 0;
  let bestBurst = 0;
  for (const reaction of reactions) {
    const burst = reaction.count_details?.burst ?? 0;
    const total = (reaction.count_details?.normal ?? reaction.count) + burst;
    if (total > best || (total === best && burst > bestBurst)) {
      top = reaction;
      best = total;
      bestBurst = burst;
    }
  }
  return top;
}

export function hiddenMediaLabel(warning: "explicit" | "spoiler") {
  return t(warning === "spoiler" ? "XpfDH+" : "SEgHFh");
}

export function postPreview(first: Message | undefined, restriction: Restriction | null, media: boolean, fallback?: Reaction) {
  if (!first) return { showAuthor: true };
  if (restriction === "suspended") return { showAuthor: false };
  const reaction = first.reactions?.length ? topReaction(first.reactions) : fallback;
  if (restriction) return { showAuthor: media || restriction === "ignored", reaction };

  const custom = media && first.attachments.find((a) => hasFlag(a.flags, AttachmentFlags.IS_THUMBNAIL) && a.content_type?.startsWith("image/") && !mediaWarning(a, false));
  const image = custom || first.attachments.find((a) => a.content_type?.startsWith("image/") && !mediaWarning(a, false));
  const embed = image || !showsEmbeds(first.flags) ? undefined : first.embeds.find((e) => {
    const poster = e.thumbnail ?? e.image;
    return poster && previewEmbed(e) && !mediaWarning(poster, false) && !(e.video && mediaWarning(e.video, false));
  });
  const hidden = !image && first.attachments.find((a) => a.content_type?.startsWith("image/"));
  return {
    showAuthor: true,
    warning: hidden ? mediaWarning(hidden, false) : null,
    reaction,
    text: messageText(first, "summary"),
    filename: first.attachments.find((a) => !hasFlag(a.flags, AttachmentFlags.IS_THUMBNAIL))?.filename,
    thumbnail: image?.proxy_url ?? image?.url ?? (embed?.thumbnail ?? embed?.image)?.proxy_url,
  };
}
