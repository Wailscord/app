import type { Message } from "@/discord/types";
import { t } from "@/i18n";
import {
  can, getChannel, getCurrentUser, getDMChannelId, getMessage, getUser, isBlocked, isBlockedOrIgnored,
  isChannelMuted, isLurkingGuild, isPrivateChannel, isSystemDM, queueGuildSettings, setting,
} from "@/stores";
import { api, blockUser, deleteMessage, updateUserSettings } from "@/stores/actions";
import { ignoreUser } from "@/stores/actions/people";
import { spamFilter } from "@/stores/actions/privacy";
import { canReadHistory } from "@/stores/channelAccess";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { familyIsManaged, useFamilyCenter } from "@/stores/familyCenter";
import { Permissions } from "@/utils/permissions";
import {
  sensitiveMediaDisabled, sensitiveMediaPatch, sensitiveMediaScopes, sensitiveMediaValues,
  type SensitiveMediaKind, type SensitiveMediaScope,
} from "@/views/settings/sensitiveMediaPolicy";
import { canDeleteMessage } from "./actions";
import type { ReportElement } from "./reportMenu";

export interface ReportFollowUpScope {
  message: Message;
  elements: ReportElement[];
  subtype?: string;
  assertCurrent: () => void;
  cachedOnOpen?: boolean;
}

type ReportProtection = "spam" | SensitiveMediaKind;
export type ReportAction = "ignore" | "block" | "mute" | "delete" | ReportProtection;

const groupElements = ["ignore_users", "share_with_parents", "block_users", "delete_message", "leave_guild", "leave_voice_call", "deauthorize_app"];

export function reportActionAccess({ message, elements }: ReportFollowUpScope) {
  const channel = getChannel(message.channel_id);
  if (!channel || isLurkingGuild(channel.guild_id) || !canReadHistory(channel)) return;
  return elements.some(({ type }) => type === "delete_message") && !isPrivateChannel(channel) &&
    can(Permissions.MANAGE_MESSAGES, channel) && canDeleteMessage(message) ? "manage" : "read";
}

export function reportActions(scope: ReportFollowUpScope, access = reportActionAccess(scope)) {
  const { message, elements, subtype } = scope;
  const me = getCurrentUser(), channel = getChannel(message.channel_id);
  if (!me || !channel || !access) return;
  const offered = (type: string) => elements.some((element) => element.type === type);
  const user = message.author;
  const contact = user.id !== me.id && /^\d+$/.test(user.id) && !user.system && !getUser(user.id)?.system && !message.webhook_id && !isSystemDM(channel);
  const ignore = contact && offered("ignore_users");
  const mute = contact && !ignore && offered("mute_users") && elements.some(({ type }) => groupElements.includes(type));
  return {
    ignore,
    share: offered("share_with_parents"),
    block: contact && offered("block_users"),
    mute: mute ? getDMChannelId(user.id) : undefined,
    delete: access === "manage",
    settings: offered("settings_upsells") ? reportProtection(subtype, isPrivateChannel(channel)) : undefined,
  };
}

function mediaProtection(kind: SensitiveMediaKind) {
  const me = getCurrentUser();
  const { teenDefaults, ageGates } = useDataRestrictions.getState();
  const policy = { nsfwAllowed: me?.nsfw_allowed, ageVerificationStatus: me?.age_verification_status, teenDefaults, ageGates, managed: familyIsManaged() };
  const raw = setting("textAndImages", kind === "explicit" ? "explicitContentSettings" : "goreContentSettings");
  const values = sensitiveMediaValues(kind, raw as Record<string, unknown> | undefined, setting("textAndImages", "explicitContentFilter"), policy);
  let changed: SensitiveMediaScope | undefined;
  for (const scope of sensitiveMediaScopes) {
    if (values[scope] !== 1 || sensitiveMediaDisabled(policy, scope)) continue;
    values[scope] = 2;
    changed = scope;
  }
  if (changed) return { kind, patch: sensitiveMediaPatch(kind, values, changed, 2) };
}

export function reportSettingsLocked(family = useFamilyCenter.getState()) {
  return familyIsManaged(family) || getCurrentUser()?.nsfw_allowed === false && (!family.linksInitialized || family.linksError != null);
}

function reportProtection(subtype: string | undefined, privateChannel: boolean) {
  if (reportSettingsLocked()) return;
  switch (subtype) {
    case "sub_spam":
      if (privateChannel && spamFilter() === "DISABLED") {
        return { kind: "spam" as const, patch: { textAndImages: { dmSpamFilterV2: "NON_FRIENDS" } } };
      }
      return;
    case "sub_gore":
    case "sub_glorifying_violence": return mediaProtection("gore");
    case "sub_csam":
    case "sub_loli":
    case "sub_ncp":
    case "sub_sexually_degrading_content":
    case "sub_unsolicited_porn": return mediaProtection("explicit");
  }
}

export async function applyReportAction(scope: ReportFollowUpScope, action: ReportAction) {
  const { message, assertCurrent } = scope;
  const userId = message.author.id;
  const unavailable = () => new Error(t("RW4lJz"));
  assertCurrent();
  const offers = reportActions(scope);
  if (!offers) throw unavailable();
  switch (action) {
    case "ignore":
      if (!offers.ignore || isBlockedOrIgnored(userId)) throw unavailable();
      await ignoreUser(userId, "web_iar_ignore_user_element");
      break;
    case "block":
      if (!offers.block || isBlocked(userId)) throw unavailable();
      await blockUser(userId, "ReportMenuBlockUser-iOS", assertCurrent);
      break;
    case "mute": {
      const dm = offers.mute;
      if (!dm || isChannelMuted(null, dm)) throw unavailable();
      await queueGuildSettings(null, () => ({ channel_overrides: { [dm]: { muted: true } } }), (patch) => {
        assertCurrent();
        if (reportActions(scope)?.mute !== dm) throw unavailable();
        return api("PATCH", "/users/@me/guilds/@me/settings", patch);
      });
      break;
    }
    case "delete": {
      const current = getMessage(message.channel_id, message.id);
      if (!offers.delete || (!current && scope.cachedOnOpen !== false) || (current && (current.author.id !== userId || !canDeleteMessage(current)))) throw unavailable();
      await deleteMessage(message.channel_id, message.id);
      break;
    }
    default:
      if (offers.settings?.kind !== action) throw unavailable();
      await updateUserSettings(() => {
        assertCurrent();
        const latest = reportActions(scope)?.settings;
        if (!latest || latest.kind !== action) throw unavailable();
        return latest.patch;
      });
  }
  assertCurrent();
}
