import type { ReactNode } from "react";
import { t, tx, type MessageKey, type TagHandler } from "@/i18n";
import { can, getChannel, getRole } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { Permissions } from "@/utils/permissions";
import type { Choice, Question } from "./channelRoleAnswers";

const item: TagHandler = (children, key) => <strong key={key}>{children}</strong>;

const roleValues = (names: string[]) => ({ role1: names[0], role2: names[1], itemHook: item });
const channelValues = (names: string[]) => ({ channel1: names[0], channel2: names[1], itemHook: item });
const counted = (names: string[]) => ({ count: names.length, extraCount: Math.max(names.length - 2, 0) });

export function answerHelp(prompt: Question, channels: string[], roles: string[], received: boolean): ReactNode {
  if (!channels.length && !roles.length) return prompt.single_select ? null : t("JshhEl");
  const withRoles = (key: MessageKey) => tx(key, { ...counted(roles), ...roleValues(roles) });
  const withChannels = (key: MessageKey) => tx(key, { ...counted(channels), ...channelValues(channels) });
  if (!received) {
    if (!channels.length) return withRoles("Kj5GIT");
    return <>{withChannels("Rj841R")}{roles.length > 0 && <> {withRoles("cJZxWf")}</>}</>;
  }
  if (!channels.length) return withRoles("vdtNYa");
  if (!roles.length) return withChannels("ZKywGU");
  return tx("WewRHM", {
    channelCount: channels.length, extraChannelCount: Math.max(channels.length - 2, 0),
    roleCount: roles.length, extraRoleCount: Math.max(roles.length - 2, 0), ...channelValues(channels), ...roleValues(roles),
  });
}

export function AnswerHelp({ guildId, prompt, chosen, received = false }: { guildId: string; prompt: Question; chosen: Choice[]; received?: boolean }) {
  const ids = (field: "channel_ids" | "role_ids") => [...new Set(chosen.flatMap((option) => option[field] ?? []))];
  const names = useAccess(() => JSON.stringify([
    ids("channel_ids").map(getChannel).filter((channel) => channel != null && can(Permissions.VIEW_CHANNEL, channel)).map((channel) => `#${channel?.name}`),
    ids("role_ids").flatMap((id) => getRole(guildId, id) ?? []).map((role) => `@${role.name}`),
  ]));
  const [channels, roles] = JSON.parse(names) as [string[], string[]];
  return answerHelp(prompt, channels, roles, received);
}
