import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { snowflake } from "@/utils/snowflake";
import { Permissions as P } from "@/utils/permissions";
import { getChannel } from "../channel";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { can } from "../permission";
import { canSendAlerts } from "./guildSafety";
import { canSetSystemChannel } from "./guildSettings";
import { privatePanelSession } from "./privatePanelSession";
import { disabledGrants, getRoleRisks, saveRole } from "./roles";
import { canEditServerProfile } from "./serverEditor";
import { DESCRIPTION_LIMIT } from "./serverProfileData";

type CommunityFields = Pick<Guild, "rules_channel_id" | "public_updates_channel_id" | "safety_alerts_channel_id" | "description" | "preferred_locale">;
export type CommunityDraft = CommunityFields & { disable?: boolean };
const removed = new Set(["COMMUNITY", "DISCOVERABLE", "PREVIEW_ENABLED"]);
const fields = ["rules_channel_id", "public_updates_channel_id", "safety_alerts_channel_id", "description", "preferred_locale"] as const;

export function communityChanges(guild: Guild, draft: CommunityDraft): CommunityDraft {
  const patch: CommunityDraft = {};
  for (const key of fields) {
    const value = draft[key];
    if (value !== undefined && value !== (guild[key] ?? null)) Object.assign(patch, { [key]: value });
  }
  if (draft.disable) patch.disable = true;
  return patch;
}

function guard(ok: unknown): asserts ok {
  if (!ok) throw new Error(t("RW4lJz"));
}

function checkChannel(id: string, value: string | null | undefined, create: boolean) {
  if (value != null && !(create && value === "1")) guard(canSetSystemChannel(id, getChannel(value)));
}

function sameFeatures(a: Guild, b: Guild) {
  return a.features.length === b.features.length && a.features.every((feature) => b.features.includes(feature));
}

function currentGuild(original: Guild, community: boolean) {
  const guild = getGuild(original.id);
  guard(guild && canEditServerProfile(original.id) && guild.features.includes("COMMUNITY") === community);
  return guild;
}

function applySaved(before: Guild, saved: Guild, patch: Partial<Guild>) {
  const current = getGuild(before.id);
  guard(current && saved?.id === before.id);
  const update: Partial<Guild> = { id: before.id };
  for (const key of Object.keys(patch)) {
    if (key === "features") {
      guard(Array.isArray(saved.features) && saved.features.includes("COMMUNITY") === patch.features?.includes("COMMUNITY"));
    } else if ((key === "rules_channel_id" || key === "public_updates_channel_id") && patch[key] === "1") {
      guard(typeof saved[key] === "string" && snowflake(saved[key]) && saved[key] !== "1");
    } else guard(saved[key] === patch[key]);
    if (current[key] === before[key]) update[key] = saved[key];
  }
  if (Object.keys(update).length > 1) emit("GUILD_UPDATE", update);
}

export async function saveCommunity(original: Guild, draft: CommunityDraft, mounted: () => boolean) {
  const { disable, ...patch } = communityChanges(original, draft);
  const body: Partial<Guild> = patch;
  const check = () => {
    const guild = currentGuild(original, true);
    guard(!disable && body.public_updates_channel_id === undefined || can(P.ADMINISTRATOR, guild));
    for (const key of fields) if (body[key] !== undefined) guard(guild[key] === original[key]);
    if (disable) guard(sameFeatures(guild, original));
    checkChannel(guild.id, body.rules_channel_id, false);
    checkChannel(guild.id, body.public_updates_channel_id, false);
    if (body.safety_alerts_channel_id !== undefined) guard(canSendAlerts(guild.id, getChannel(body.safety_alerts_channel_id)));
    if (body.description != null) guard(body.description.length <= DESCRIPTION_LIMIT);
  };
  if (disable) {
    body.features = original.features.filter((feature) => !removed.has(feature));
    body.rules_channel_id = body.public_updates_channel_id = null;
  }
  check();
  if (!Object.keys(body).length) return;
  const session = privatePanelSession(() => mounted() && canEditServerProfile(original.id));
  const saved = await session.request<Guild>("PATCH", `/guilds/${original.id}`, body, undefined, check);
  session.assertCurrent();
  applySaved(original, saved, body);
}

export interface CommunitySetup {
  rules: string | null;
  updates: string | null;
  reviewed: bigint;
  accepted: boolean;
}

export async function enableCommunity(original: Guild, setup: CommunitySetup, mounted: () => boolean) {
  const id = original.id;
  const session = privatePanelSession(() => mounted() && canEditServerProfile(id) && can(P.ADMINISTRATOR, getGuild(id)));
  const check = () => {
    session.assertCurrent();
    const guild = currentGuild(original, false);
    guard(setup.accepted && can(P.ADMINISTRATOR, guild));
    guard(sameFeatures(guild, original));
    for (const key of ["verification_level", "explicit_content_filter", "default_message_notifications", "rules_channel_id", "public_updates_channel_id"] as const) {
      guard(guild[key] === original[key]);
    }
    checkChannel(id, setup.rules, true);
    checkChannel(id, setup.updates, true);
  };
  check();
  const risks = getRoleRisks(id);
  guard(risks && (risks.enabled === setup.reviewed || !risks.enabled));
  if (risks.enabled) {
    guard(risks.permitted);
    await saveRole(id, id, { permissions: disabledGrants(risks.enabled) }, () => { check(); return true; });
  }
  const beforeWrite = () => { check(); guard(getRoleRisks(id)?.enabled === 0n); };
  const patch: Partial<Guild> = {
    features: [...original.features, "COMMUNITY"], rules_channel_id: setup.rules, public_updates_channel_id: setup.updates,
  };
  if (!original.verification_level) patch.verification_level = 1;
  if (original.explicit_content_filter !== 2) patch.explicit_content_filter = 2;
  if (original.default_message_notifications !== 1) patch.default_message_notifications = 1;
  const saved = await session.request<Guild>("PATCH", `/guilds/${id}`, patch, undefined, beforeWrite);
  session.assertCurrent();
  applySaved(original, saved, patch);
}
