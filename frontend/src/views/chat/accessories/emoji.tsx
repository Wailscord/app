import { WindowImage } from "@/components/common/WindowImage";
import type { Emoji } from "@/discord/types";
import { emojiImageURL } from "@/markdown";
import { emojiURL } from "@/utils";
import { animateEmoji, useUserSetting } from "@/stores";

export function AccessoryEmoji({ emoji, size = 20 }: { emoji: Pick<Emoji, "id" | "name" | "animated">; size?: number }) {
  const animate = useUserSetting(animateEmoji);
  return <WindowImage className="emoji" src={emoji.id ? emojiURL(emoji.id, animate && emoji.animated === true, size * 2) : emojiImageURL(emoji.name ?? "")} alt={emoji.id ? `:${emoji.name}:` : emoji.name ?? ""} draggable={false} width={size} height={size} />;
}
