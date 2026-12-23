import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { can } from "../permission";
import { getCurrentUser } from "../user";
import { canReviewApplications } from "./applicationReview";
import type { GuildProfileData } from "./guilds";
import type { ScreeningForm } from "./memberScreening";
import { DiscordAPIError } from "./messages";
import { privatePanelSession, type PrivatePanelSession } from "./privatePanelSession";
import { canEditServerProfile } from "./serverEditor";
import { assertListingCurrent, discoveryChanged, discoveryEligible, saveMetadata, validListing, type DiscoveryEditor } from "./serverAccessDiscovery";
import {
  accessSnapshot, enforcedAgeRestriction, formChange, gate, joinMode, listed, manual, sameFields, sameList, validFields,
  type AccessDraft, type AccessSnapshot, type BulkAction,
} from "./serverAccessPolicy";

export interface AccessSession extends PrivatePanelSession { guildId: string }

export function accessSession(guildId: string, mounted: () => boolean): AccessSession {
  return { guildId, ...privatePanelSession(() => mounted() && snowflake(guildId) && canEditServerProfile(guildId)) };
}

function accessGuild(id: string) {
  const guild = getGuild(id);
  if (!guild) throw new DOMException("Server unavailable", "AbortError");
  return guild;
}

function readForm(id: string, result: ScreeningForm & { guild_id?: string; guild?: { id: string } }): ScreeningForm {
  if (!result || (result.guild_id != null && id !== result.guild_id) || (result.guild != null && result.guild.id !== id) ||
    !validFields(result.form_fields) || typeof result.version !== "string") throw new Error("Invalid verification form");
  return { form_fields: result.form_fields, version: result.version };
}

export async function loadAccess(session: AccessSession): Promise<AccessSnapshot> {
  const { guildId: id } = session;
  session.assertCurrent();
  const before = accessGuild(id);
  let form: ScreeningForm;
  try {
    form = readForm(id, await session.request("GET", `/guilds/${id}/member-verification`, undefined, { with_guild: ["false"] }));
  } catch (error) {
    if (!(error instanceof DiscordAPIError) || error.status !== 404 || before.features.includes(gate)) throw error;
    form = { version: "", form_fields: [] };
  }
  session.assertCurrent();
  const guild = accessGuild(id);
  if (joinMode(before.features) !== joinMode(guild.features) || before.features.includes(gate) !== guild.features.includes(gate)) {
    throw new Error("Access changed while loading");
  }
  return accessSnapshot(guild, form);
}

export async function loadAccessProfile(session: AccessSession) {
  const { guildId: id } = session;
  const profile = await session.request<GuildProfileData>("GET", `/guilds/${id}/profile`);
  if (profile?.id !== id || !profile.name || profile.visibility == null || ![0, 1, 2, 3].includes(profile.visibility)) throw new Error("Invalid profile");
  return profile;
}

export async function pendingApplications(session: AccessSession) {
  const { guildId: id } = session;
  session.assertCurrent();
  if (!canReviewApplications(id)) throw new Error("Cannot review applications");
  const result = await session.request<{ total: number; guild_join_requests: { guild_id: string; application_status: string }[] }>(
    "GET", `/guilds/${id}/requests`, undefined, { status: ["SUBMITTED"], limit: ["1"] });
  if (!canReviewApplications(id) || !Number.isSafeInteger(result?.total) || result.total < 0 || !Array.isArray(result.guild_join_requests) ||
    result.guild_join_requests.length !== Math.min(result.total, 1) ||
    result.guild_join_requests.some((row) => row?.guild_id !== id || row.application_status !== "SUBMITTED")) throw new Error("Invalid application count");
  return result.total;
}

export interface AccessChanges {
  base: AccessSnapshot;
  draft: AccessDraft;
  discovery?: DiscoveryEditor;
  recruitment?: { from: number; to: number };
}
export interface AccessConfirmation {
  confirmed?: boolean;
  guidelines?: boolean;
  pending?: number;
  action?: BulkAction;
}

export function needsConfirmation({ base, draft }: AccessChanges) {
  return base.mode !== draft.mode || base.restricted !== draft.restricted || (draft.mode !== "apply" && base.enabled && !draft.requireTerms);
}

async function patchAccess(session: AccessSession, patch: Partial<Guild>, check: () => Guild, publishing: boolean) {
  const before = check();
  const id = session.guildId;
  const result = await session.request<Guild>("PATCH", `/guilds/${id}`, patch, undefined, () => {
    const guild = check();
    if (patch.features && !sameList(before.features, guild.features)) throw new Error("Features changed");
  });
  session.assertCurrent();
  if (result?.id !== id) throw new Error("Unexpected server");
  const current = accessGuild(id);
  if (current.features.includes(gate) !== before.features.includes(gate) || current.features.includes(manual) !== before.features.includes(manual) ||
    (!patch.features && current.features.includes(listed) !== before.features.includes(listed))) throw new Error("Access changed");
  const update: Partial<Guild> = { id };
  for (const key of Object.keys(patch)) {
    if (key === "features") {
      if (!Array.isArray(result.features) || result.features.includes(listed) !== publishing) throw new Error("Unexpected listing");
      if (current.features.includes(listed) !== publishing) {
        update.features = publishing ? [...current.features, listed] : current.features.filter((f) => f !== listed);
      }
    } else {
      if ((key === "discovery_splash" && patch[key] != null ? typeof result[key] !== "string" : result[key] !== patch[key]) ||
        current[key] !== before[key] && current[key] !== result[key]) throw new Error("Unexpected server change");
      update[key] = result[key];
    }
  }
  emit("GUILD_UPDATE", update);
}

function checkConsent(changes: AccessChanges, confirmation: AccessConfirmation) {
  const { base, draft, discovery, recruitment } = changes;
  const { pending, action } = confirmation;
  const closing = base.mode === "apply" && draft.mode !== "apply";
  if (needsConfirmation(changes) && !confirmation.confirmed) throw new Error("Unconfirmed access change");
  if (draft.mode === "discovery" && (!discovery || !validListing(discovery, base.mode !== "discovery") ||
      base.mode !== "discovery" && !confirmation.guidelines)) throw new Error("Invalid Discovery change");
  if (closing ? pending == null || (pending > 0 ? action !== "REJECTED" && (action !== "APPROVED" || pending > 200) : !!action) : !!action) {
    throw new Error("Invalid pending application decision");
  }
  if (recruitment && (draft.mode !== "apply" || ![1, 3].includes(recruitment.from) || ![1, 3].includes(recruitment.to))) {
    throw new Error("Invalid visibility");
  }
}

export async function saveAccess(session: AccessSession, changes: AccessChanges, confirmation: AccessConfirmation,
  checkpoint: (base: AccessSnapshot) => void, discoveryProgress: (editor: DiscoveryEditor) => void) {
  let { base } = changes;
  const { draft, discovery, recruitment } = changes;
  const { guildId: id } = session;
  const path = `/guilds/${id}`;
  const publishing = draft.mode === "discovery";
  const form = formChange(base, draft, t("9suSIA"));
  const closing = base.mode === "apply" && draft.mode !== "apply";
  const { pending, action } = confirmation;
  function check() {
    session.assertCurrent();
    const guild = accessGuild(id);
    const current = accessSnapshot(guild, base.form);
    if (base.id !== id || current.mode !== base.mode || current.enabled !== base.enabled || current.restricted !== base.restricted ||
      (publishing && (!guild.features.includes("COMMUNITY") || draft.restricted || enforcedAgeRestriction(guild))) ||
      (publishing !== guild.features.includes(listed) && !can(Permissions.ADMINISTRATOR, guild)) ||
      (base.restricted !== draft.restricted && (getCurrentUser()?.nsfw_allowed !== true || enforcedAgeRestriction(guild))) ||
      (base.mode === "apply" && closing && !canReviewApplications(id))) throw new DOMException("Access changed", "AbortError");
    if (publishing && discovery) assertListingCurrent(guild, discovery);
    return guild;
  }
  check();
  checkConsent(changes, confirmation);
  if (form && (!validFields(form.form_fields) || form.enabled && !form.form_fields.length ||
    draft.mode === "apply" && !form.form_fields.some((field) => field.field_type !== "TERMS"))) throw new Error("Invalid access change");

  if (form) {
    const latest = await loadAccess(session);
    if (latest.form.version !== base.form.version || !sameFields(latest.form.form_fields, base.form.form_fields)) throw new Error("Form changed");
  }
  if (recruitment && (await loadAccessProfile(session)).visibility !== recruitment.from) throw new Error("Visibility changed");
  if (publishing && discovery) {
    if (!await discoveryEligible(session)) throw new Error("Not eligible for Discovery");
    if (discoveryChanged(discovery) || base.mode !== "discovery") await saveMetadata(session, discovery, check, discoveryProgress);
  }

  async function patchGuild(patch: Partial<Guild>) {
    await patchAccess(session, patch, check, publishing);
    base = accessSnapshot(accessGuild(id), base.form);
    checkpoint(base);
  }

  if (!publishing && base.mode === "discovery") await patchGuild({ features: check().features.filter((f) => f !== listed) });
  if (form) {
    if (closing && await pendingApplications(session) !== pending) throw new Error("Pending applications changed");
    check();
    const result = readForm(id, await session.request("PATCH", `${path}/member-verification`,
      action ? { ...form, bulk_action: action } : form, undefined, check));
    session.assertCurrent();
    if (!sameFields(result.form_fields, form.form_fields)) throw new Error("Unexpected form change");
    const guild = accessGuild(id);
    const enabled = form.enabled, applying = draft.mode === "apply";
    const features = guild.features.filter((feature) => feature !== gate && feature !== manual);
    if (enabled) features.push(gate);
    if (applying) features.push(manual);
    const mode = joinMode(guild.features);
    if ((mode !== base.mode && mode !== (applying ? "apply" : "invite")) || (guild.owner_configured_content_level === 3) !== base.restricted) {
      throw new Error("Server changed during form update");
    }
    if (guild.features.includes(gate) !== enabled || guild.features.includes(manual) !== applying) emit("GUILD_UPDATE", { id, features });
    base = accessSnapshot(accessGuild(id), result);
    checkpoint(base);
  }
  const patch: Partial<Guild> = {};
  if (draft.restricted !== base.restricted) patch.owner_configured_content_level = draft.restricted ? 3 : 0;
  if (publishing && discovery) {
    if (base.mode !== "discovery") patch.features = [...check().features, listed];
    const { base: previous, draft: next } = discovery;
    for (const key of ["description", "preferred_locale", "discovery_splash"] as const) {
      if (next[key] !== previous[key]) Object.assign(patch, { [key]: next[key] });
    }
  }
  if (Object.keys(patch).length) await patchGuild(patch);
  if (recruitment) {
    check();
    const result = await session.request<GuildProfileData>("PATCH", `${path}/profile`, { visibility: recruitment.to }, undefined, check);
    check();
    if (result?.id !== id || result.visibility !== recruitment.to) throw new Error("Unexpected profile visibility");
  }
  return base;
}
