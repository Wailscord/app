import type { ReactNode } from "react";
import { t, tx, type MessageKey, type TagHandler } from "@/i18n";
import { DiscordAPIError } from "./actions/messages";
import { getGuilds } from "./guild";
import { getCurrentUser } from "./user";

const invitesPausedURL = "https://support.discord.com/hc/articles/8458903738647";
const guildLimit = 100;

export function atGuildLimit() {
  const user = getCurrentUser();
  if (!user || user.premium_type === 2 || (((user.flags ?? 0) | (user.public_flags ?? 0)) & 1) !== 0) return false;
  return getGuilds().length >= guildLimit;
}

export function transientInviteFailure(error: unknown) {
  return !(error instanceof DiscordAPIError) ? !(error instanceof Error) || error.name === "TypeError"
    : error.status === 0 || error.status === 429 || error.status >= 500;
}

export function underageForServer(error: unknown) {
  return error instanceof DiscordAPIError && error.code === 700000;
}

const messages: Record<number, MessageKey> = {
  30001: "iLyuDO", 30019: "M6unNJ", 50095: "sRJGR1", 50096: "mY2R+F", 20024: "vRw5lm", 20086: "8Ow7Xi",
};

export function inviteErrorText(error: unknown, link: TagHandler): ReactNode {
  const code = error instanceof DiscordAPIError ? error.code : undefined;
  if (code === 40069) return tx("RXSeLl", { articleLink: invitesPausedURL, $link: link });
  return t(code != null && messages[code] || "dDZRdy");
}
