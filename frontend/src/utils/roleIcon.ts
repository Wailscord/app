import type { Role } from "@/discord/types";
import { emojiImageURL } from "@/markdown/emojiImage";
import { roleIconURL } from "./cdn";

export function roleIconSource(role: Role, size: number) {
  return roleIconURL(role, size) ?? (role.unicode_emoji ? emojiImageURL(role.unicode_emoji) || undefined : undefined);
}
