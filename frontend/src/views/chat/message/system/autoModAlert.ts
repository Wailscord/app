import type { ReactNode } from "react";
import type { Message } from "@/discord/types";
import { t, tx, type MessageKey, type TagHandler } from "@/i18n";
import { moderationChoices } from "@/views/composer/autocomplete/moderationCommands";

export type AlertFields = Partial<Record<string, string>>;

export function alertFields({ embeds: [embed] }: Pick<Message, "embeds">): AlertFields {
  return Object.fromEntries((embed?.fields ?? []).map(({ name, value }) => [name, value]));
}

const blockedUpdates: AlertFields = { nickname_update: "t98DPb", nickname_reset: "7u/rlU" };
const quarantines: AlertFields = { message_send: "PmSMMS", guild_join: "m9wWzo", username_update: "KNSkC6", clan_tag_update: "qV4K6j" };

function quarantineText(fields: AlertFields) {
  if (fields.quarantine_user == null) return;
  switch (fields.quarantine_user_action) {
    case "block_profile_update": return blockedUpdates[fields.block_profile_update_type ?? ""];
    case "quarantine_user": return quarantines[fields.quarantine_event ?? ""];
    case "block_guest_join": return "MrYeyS";
  }
}

interface Hooks { channelHook: TagHandler; interactionUserHook?: TagHandler; integrationOwnerHook: TagHandler }

export function alertHeading(fields: AlertFields, channelName: string, hooks: Hooks): ReactNode {
  const quarantine = quarantineText(fields) as MessageKey | undefined;
  if (quarantine) return t(quarantine);
  const { application_name: applicationName, voice_channel_status_outcome: status, guild_room_note_outcome: note } = fields;
  const values = { channelName, applicationName, ...hooks };
  if (status != null) return tx(status === "blocked" ? "cLQrqz" : "bma6cs", values);
  if (note != null) return tx(note === "blocked" ? "9x7Jdd" : "srla2+", values);
  const blocked = fields.decision_outcome === "blocked";
  if (applicationName == null) return tx(blocked ? "lOIOSK" : "IZg0VQ", values);
  if (fields.interaction_callback_type === "MODAL" && hooks.interactionUserHook) return tx(blocked ? "S3lNIT" : "4xL9Sk", values);
  return tx(blocked ? "s3tjMN" : "AXQufN", values);
}

const profileFields: Partial<Record<string, MessageKey>> = { nickname: "fkBQa/", display_name: "V9eJ85", clan_tag: "Rtum01" };
export const profileField = (name: string) => t(profileFields[name] ?? "pJQVnr");

export const timeoutLabel = (seconds: string | undefined) => moderationChoices("timeout").find(({ value }) => value === Number(seconds))?.name;

export const AlertAction = { Complete: 1, Reopen: 2, DeleteMessage: 3, Report: 4 } as const;
export interface TakenAction { type: number; actor: string; ts: string }

export function takenActions(json: string | undefined): TakenAction[] | undefined {
  if (!json) return;
  try {
    const { actions } = JSON.parse(json) as { actions?: Record<string, Omit<TakenAction, "type">> };
    return actions && Object.entries(actions).map(([type, { actor, ts }]) => ({ type: Number(type), actor, ts })).sort((a, b) => b.type - a.type);
  } catch {
    return;
  }
}

const resolutions: Partial<Record<string, MessageKey>> = { LEGITIMATE_ACTIVITY: "riQ+HH", DM_SPAM: "j5V0ij", JOIN_RAID: "qhaRbG" };
export const resolutionLabel = (reason: string | undefined) => t(reason == null ? "Gh3A0O" : resolutions[reason] ?? "GPg6JM");
