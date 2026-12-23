import { Window } from "@wailsio/runtime";
import { useEffect } from "react";
import { t } from "@/i18n";
import { isMock } from "@/platform/native";
import { useRoute, type Route } from "@/router";
import { getFriendNickname, getUser, isPrivateChannel, isVoiceChannel, useChannel, useGuild, useRelationshipStore, useUserStore } from "@/stores";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { privateChannelName } from "@/utils/names";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";

type Part = string | null | undefined;

function channelTitle(channel: Channel): Part {
  if (!isPrivateChannel(channel)) return isVoiceChannel(channel) ? channel.name : `#${channel.name ?? ""}`;
  const people = [...dmRecipientIds(channel)].flatMap((id) => getUser(id) ?? []);
  const name = privateChannelName(channel, people, getFriendNickname);
  return channel.type === ChannelType.DM ? `@${name}` : name;
}

function pageTitle(route: Route, channel?: Channel, guild?: Guild): Part[] {
  switch (route.name) {
    case "channel":
      if (channel) return [channelTitle(channel), guild?.name];
      return [guild?.name ?? t("TdEu5X")];
    case "community":
      if (route.page === "@home" || !guild) return [guild?.name];
      return [t(guild.features.includes("GUILD_ONBOARDING_HAS_PROMPTS") ? "uqZgYe" : "velJea", { guildName: guild.name })];
    case "member-safety": return [t("oclz3Z"), guild?.name];
    case "member-verification": return [t("nqrK8X"), guild?.name];
    case "role-subscriptions": return [t("KzCF/6"), guild?.name];
    case "library": return [t(route.tab === "settings" ? "3D5yo/" : "p7ARTB"), t("cw57ar")];
    case "message-requests": return [t("e7GWjQ")];
    case "quest-home": return [t("JALI2K")];
    case "shop": return [t("pWG4ze")];
    case "guild-discovery": return [t(route.tab === "apps" ? "bGwCoR" : route.tab === "games" ? "NTv8WZ" : "+Anbp9")];
    default: return [guild?.name];
  }
}

export function windowTitle(parts: Part[]) {
  const title = parts.filter(Boolean).join(" | ");
  return title ? `${title} - Wailscord` : "Wailscord";
}

export function useWindowTitle() {
  const route = useRoute();
  const channel = useChannel(route.name === "channel" ? route.threadId ?? route.channelId : undefined);
  const guild = useGuild("guildId" in route ? route.guildId : undefined);
  useUserStore((state) => state.v);
  useRelationshipStore((state) => state.v);
  const title = windowTitle(pageTitle(route, channel, guild));
  useEffect(() => {
    document.title = title;
    if (!isMock) void Window.SetTitle(title);
  }, [title]);
}
