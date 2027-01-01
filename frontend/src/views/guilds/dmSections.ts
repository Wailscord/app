import type { Channel } from "@/discord/types";
import type { DMSection } from "@/extensions/api";
import { applyHooks } from "@/extensions/hooks";
import { getChannel } from "@/stores/channel";
import { getPrivateSidebar } from "@/stores/sidebar";

export function recentSection(channels: readonly Channel[]): DMSection[] {
  return [{ id: "recent", channelIds: channels.map(({ id }) => id) }];
}

export function splitSections(sections: readonly DMSection[]) {
  return {
    labeled: sections.filter(({ label, channelIds }) => label && channelIds.length > 0),
    rest: sections.flatMap(({ label, channelIds }) => label ? [] : channelIds),
  };
}

export function adjacentDM(channelId: string): string | undefined {
  const { labeled, rest } = splitSections(applyHooks("dms.sections", recentSection(getPrivateSidebar().channels)));
  const ids = [...labeled.flatMap(({ channelIds }) => channelIds), ...rest].filter(getChannel);
  const index = ids.indexOf(channelId);
  return index < 0 ? undefined : ids[index - 1] ?? ids[index + 1];
}
