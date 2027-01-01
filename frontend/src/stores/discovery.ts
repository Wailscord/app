import { useEffect, useLayoutEffect, useState } from "react";
import { timestampFromId } from "@/utils/snowflake";
import { murmurhash3 } from "@/utils/murmurhash";
import { updateUserSettings } from "./actions/misc";
import { defineStore, readJSON, touch, writeJSON, type Versioned } from "./core";
import { on } from "./dispatcher";
import { getUserExperimentBucket, useExperimentStore } from "./experiments";
import { getCurrentUserId, useUserStore } from "./user";
import { setting, useUserSettingsStore } from "./userSettings";
import type { ReadyPayload } from "./normalize";

export const DiscoveryContent = {
  NAGBAR_NOTICE_PREMIUM_TIER_0_TRIAL_ENDING: 166, CHECKOUT_RECOVERY_NAGBAR: 409, CHURN_DISCOUNT_PREMIUM_TAB_COACHMARK: 591, CHURN_DISCOUNT_PREMIUM_TAB_BADGE: 592,
  INVITE_NONFRIENDS_TO_GDM_COACHMARK: 759, FOR_LATER_POPOUT_COACHMARK: 445, WISHLIST_SHOP_BUTTON_POPOVER: 621, REFERRAL_PROGRAM_POPOVER_V2: 686,
  CHANNEL_LINKED_LOBBY_EDUCATION_TOOLTIP: 429, SERVER_SHOP_PHANTOM_PREVIEW: 295,
  CONSOLE_PTT_DISABLE_ALERT: 152, VC_TILE_ACTIVITIES_ENTRY_POINT: 167, SOUNDBOARD_DESKTOP_NUX: 805, VOICE_PANEL_ACTIVITIES_SHAPES_BUTTON_EDUCATION_TOOLTIP: 439, CHANNEL_NOTICE_INVITE: 6, CHANNEL_NOTICE_QUICKSWITCHER: 8,
  BADGE_CUSTOMIZATION_WEB_COACHMARK: 826, NITRO_BADGE_UNHIDDEN_NOTICE: 871,
  CHANNEL_NOTICE_HUBLINK: 7, GUILD_HEADER_ROLE_SUBSCRIPTION_UPSELL: 37, GUILD_DISCOVERY_LANDING_PAGE_SETTINGS_UPSELL: 39, SERVER_SUBSCRIPTION_TIER_TEMPLATE_UPSELL: 252,
  ACTIVITY_GDM_CALL_TOOLTIP: 196, CONTENT_INVENTORY_ONE_CLICK_REPLY_COACHTIP: 384,
  CHANNEL_BROWSER_NUX: 98, GUILD_HEADER_COMMUNITY_ONBOARDING_ADMIN_UPSELL: 124,
  BUILD_A_BEAR_INTRO: 875, FAVORITES_GUILD_SUGGESTIONS: 807,
  SUPER_REACTION_TOGGLE_EDUCATION_DESKTOP: 316, EMOJI_PICKER_FAVORITE_EMOJIS_TIP: 253,
  USER_PROFILE_PREMIUM_AND_SHOP_ENTRY_POINTS: 458, PRIVATE_PROFILE_INLINE_NOTICE: 721,
  DEFAULT_EMOJIS_POPOVER: 856, DEFAULT_EMOJIS_PACKS_DISCOVERY_DOT: 867,
  CLOUD_PLAY_NEW_BADGE: 580, CLOUD_PLAY_POPOVER: 585,
  GAME_SERVER_HOSTING_PORTKEY_TOS: 614,
  WISHLIST_NUX_TOOLTIP_AND_MODAL: 611, USER_PROFILE_WISHLIST_RECOMMENDATIONS: 703,
  APP_WIDGET_V2_PROFILE_UPSELL_COACHMARK: 761, NITRO_TENURE_BADGE_LEVEL_UP: 544,
  GAME_SHOP_NEW_BADGE: 640, GAME_SHOP_NEW_DROP_POPOVER: 725, VC_GIFTING_STREAM_HEADER_NEW_BADGE: 733, VC_GIFTING_PANEL_APP_WIDGET_CTA: 739,
  DISPLAY_NAME_STYLES_FLYWHEEL_EDIT_PROFILE_NEW_BADGE: 773,
  APP_WIDGET_V2_PROFILE_UPSELL_SUGGESTED: 763, USER_PROFILE_WIDGET_SUGGESTIONS: 858,
  QUEST_HOME_ENTRYPOINT_ONBOARDING: 632, QUEST_ACTIVITY_HEADER_INTRO: 705, TINY_BRONCO: 812, TINY_BRONCO_SETTINGS: 820, TINY_BRONCO_NOTICE: 821,
  ORB_WALLET_SHOP_CTA_CARD: 836, ORB_WALLET_NITRO_UPSELL_CTA_CARD: 837,
  GUILD_SPACE_COACHMARK: 834, GUILD_SPACE_NUX_MODAL: 835, GUILD_SPACE_ROW_HIGHLIGHT: 898,
  SCHEDULED_MESSAGES_DRAFT_COACHMARK: 814, ECLAIR_ANNOUNCEMENT: 917, ECLAIR_UPSELL: 918,
  CHANNEL_TABS_UPSELL_POPOVER: 914,
  STREAM_DRAWING_VIEWER_EDUCATION_POPOVER: 919, STREAM_DRAWING_STREAMER_EDUCATION_POPOVER: 920,
  FRIENDS_SIDEBAR_APP_BAR_TOGGLE_COACHMARK: 846, STUDENT_HUB_PRIVACY_SETTINGS_TOOLTIP: 86, FORUM_CHANNEL_UPSELL_MODAL: 44,
  RESTRICTED_ACCOUNTS_SETTING_NOTICE: 479, NOW_PLAYING_CONSENT_CARD: 41, NAGBAR_BOUNCED_EMAIL_NOTICE: 147, NAGBAR_NOTICE_PASSKEY_BACKUP: 624, NAGBAR_NOTICE_PREMIUM_REACTIVATE: 23,
  XBOX_ONE_WAY_RECONNECT: 82, PS_ONE_WAY_RECONNECT: 112, XBOX_PERKS_RECONNECT_UPSELL: 756,
  DISPLAY_NAME_STYLES_FLYWHEEL_NEW_BADGE_PROFILE_PAGE: 774, PROFILE_FRAME_USER_PROFILE_NEW_BADGE: 750, PINOT_MEMBER_SETTING_NEW_BADGE: 848, PINOT_MEMBER_COACHMARK: 864,
  GLOBAL_DISCOVERY_GAMES_TAB_COACHMARK: 881, PARENTAL_CONSENT_GRACE_WARNING: 762,
  ML_REVERSE_TRIAL_UPSELL_MODAL: 723, ML_REVERSE_TRIAL_FOLLOWUP_UPSELL_MODAL: 724,
  COLLECTIBLES_SHOP_GAME_SERVER_HOSTING_BANNER: 797,
  MESSAGE_REQUEST_SETTINGS_COACH_MARK: 100, SEARCH_AUTHOR_TYPE_SEARCH_RESULTS_HINT: 576, CROSS_DM_SEARCH_SETTING_EDUCATION_POPOVER: 627,
  DEFAULT_NITRO_SOUNDS_COACHMARK: 872, DEFAULT_NITRO_SOUNDS_SUGGESTED_POPOVER: 873, DEFAULT_NITRO_SOUNDS_CAROUSEL_PREVIEW: 880,
  TRIAL_NUX_EMOJI_BUTTON: 486, TRIAL_NUX_EMOJI_PICKER: 487, TRIAL_NUX_STREAM_COACH_MARK: 488, NEW_GIFTING_BADGES_COACHMARK: 743,
  SHARE_ACTIVITY_COACHMARK_V2: 496, ACCOUNT_LINK_INVITE_FRIENDS: 601, GAME_ACCOUNT_LINK_RECURRING_UPSELL: 698,
  DISPLAY_NAME_STYLES_FLYWHEEL_COACHMARK: 772, BADGE_DIRECTORY_NUX_POPOVER: 781, PRIVATE_PROFILE_COACHMARK: 720,
  CLIPS_PROFILE_WIDGET_NUX_BADGE: 927, GUILD_POWERUP_PERKS_COACHMARK: 531, GUILD_POWERUPS_OVERVIEW_SIDEBAR_VIDEO_CARD: 701,
} as const;
type Content = typeof DiscoveryContent[keyof typeof DiscoveryContent];
interface DailyCap { numberOfDCsShownToday: number; dailyCapPeriodStart: number | null }
interface DiscoveryState extends Versioned { account: string | null; loaded: boolean; connected: boolean; locallyDismissed: Set<number>; seen: Set<number>; cap: DailyCap }
const capKey = "DismissibleContentFrameworkStore";
const cooldownExperiment = murmurhash3("2026-08-dcf-new-user-cooldown");
const gamesExperiment = murmurhash3("2026-10-game-discovery");

export function gamesDiscoveryEnabled() {
  return getUserExperimentBucket(gamesExperiment) === 1;
}

export function useGamesDiscoveryEnabled() {
  return useExperimentStore(gamesDiscoveryEnabled);
}
const empty = new Uint8Array();
let encoded: unknown;
let decoded = empty;
let epoch = 0;

const useDiscoveryStore = defineStore<DiscoveryState>(() => ({ v: 0, account: null, loaded: false, connected: false, locallyDismissed: new Set(), seen: new Set(),
  cap: readJSON<DailyCap>(capKey, { numberOfDCsShownToday: 0, dailyCapPeriodStart: null }) }));
function dismissedBytes(): Uint8Array {
  const value = setting("userContent", "dismissedContents");
  if (value !== encoded) {
    encoded = value;
    decoded = typeof value === "string" && value.length ? Uint8Array.from(atob(value), (char) => char.charCodeAt(0)) : empty;
  }
  return decoded;
}
function savedDismissal(id: Content): boolean {
  return ((dismissedBytes()[Math.floor(id / 8)] ?? 0) & 1 << id % 8) !== 0;
}
function dismissed(id: Content): boolean {
  return useDiscoveryStore.getState().locallyDismissed.has(id) || savedDismissal(id);
}

export function gameServerConsent(): boolean {
  const state = useDiscoveryStore.getState();
  return state.loaded && state.connected && !!state.account && state.account === getCurrentUserId() &&
    savedDismissal(DiscoveryContent.GAME_SERVER_HOSTING_PORTKEY_TOS);
}
function today(): number { const date = new Date(); date.setHours(0, 0, 0, 0); return date.getTime(); }
export function isDiscoveryContentDismissed(id: Content): boolean {
  const state = useDiscoveryStore.getState(), account = getCurrentUserId();
  return !account || state.account !== account || !state.loaded || dismissed(id);
}
export function useDiscoveryContentDismissed(id: Content): boolean {
  useUserStore((state) => state.v);
  useUserSettingsStore((state) => state.v);
  useDiscoveryStore((state) => state.v);
  return isDiscoveryContentDismissed(id);
}
function isNotice(id: Content) {
  return id === DiscoveryContent.NAGBAR_NOTICE_PASSKEY_BACKUP || id === DiscoveryContent.NAGBAR_BOUNCED_EMAIL_NOTICE ||
    id === DiscoveryContent.NAGBAR_NOTICE_PREMIUM_REACTIVATE || id === DiscoveryContent.CHECKOUT_RECOVERY_NAGBAR ||
    id === DiscoveryContent.NAGBAR_NOTICE_PREMIUM_TIER_0_TRIAL_ENDING;
}
const exempt = new Set<Content>([
  DiscoveryContent.SUPER_REACTION_TOGGLE_EDUCATION_DESKTOP,
  DiscoveryContent.USER_PROFILE_PREMIUM_AND_SHOP_ENTRY_POINTS,
  DiscoveryContent.DEFAULT_EMOJIS_PACKS_DISCOVERY_DOT,
  DiscoveryContent.CLOUD_PLAY_NEW_BADGE,
  DiscoveryContent.CLIPS_PROFILE_WIDGET_NUX_BADGE,
  DiscoveryContent.WISHLIST_NUX_TOOLTIP_AND_MODAL,
  DiscoveryContent.GAME_SERVER_HOSTING_PORTKEY_TOS,
  DiscoveryContent.DISPLAY_NAME_STYLES_FLYWHEEL_EDIT_PROFILE_NEW_BADGE,
  DiscoveryContent.USER_PROFILE_WISHLIST_RECOMMENDATIONS,
  DiscoveryContent.USER_PROFILE_WIDGET_SUGGESTIONS,
  DiscoveryContent.PRIVATE_PROFILE_INLINE_NOTICE,
  DiscoveryContent.GUILD_SPACE_ROW_HIGHLIGHT,
  DiscoveryContent.TINY_BRONCO_SETTINGS,
  DiscoveryContent.TINY_BRONCO_NOTICE,
]);
export function canShowDiscoveryContent(id: Content): boolean {
  const account = getCurrentUserId();
  const state = useDiscoveryStore.getState();
  if (!account || account !== state.account || !state.loaded || dismissed(id)) return false;
  if (id === DiscoveryContent.GUILD_SPACE_COACHMARK && !state.connected) return false;
  const bucket = getUserExperimentBucket(cooldownExperiment);
  const days = [1, 2, 3, 7][bucket] ?? 1;
  if (Date.now() - timestampFromId(account) < days * 86_400_000) return false;
  if (isNotice(id)) return state.connected;
  if (exempt.has(id) || state.seen.has(id)) return true;
  return state.cap.dailyCapPeriodStart == null || state.cap.dailyCapPeriodStart < today() || state.cap.numberOfDCsShownToday < 3;
}
function markShown(id: Content): void {
  const state = useDiscoveryStore.getState();
  if (exempt.has(id) || state.seen.has(id) || !canShowDiscoveryContent(id)) return;
  state.seen.add(id);
  const period = today();
  const count = state.cap.dailyCapPeriodStart === period ? state.cap.numberOfDCsShownToday : 0;
  state.cap = { numberOfDCsShownToday: count + 1, dailyCapPeriodStart: period };
  writeJSON(capKey, state.cap);
  touch(useDiscoveryStore);
}
const channelTips = new Set<Content>([
  DiscoveryContent.GUILD_SPACE_COACHMARK, DiscoveryContent.QUEST_HOME_ENTRYPOINT_ONBOARDING,
  DiscoveryContent.DEFAULT_EMOJIS_POPOVER, DiscoveryContent.FRIENDS_SIDEBAR_APP_BAR_TOGGLE_COACHMARK,
  DiscoveryContent.GLOBAL_DISCOVERY_GAMES_TAB_COACHMARK, DiscoveryContent.SCHEDULED_MESSAGES_DRAFT_COACHMARK,
  DiscoveryContent.ECLAIR_ANNOUNCEMENT, DiscoveryContent.ECLAIR_UPSELL,
  DiscoveryContent.NITRO_TENURE_BADGE_LEVEL_UP, DiscoveryContent.TRIAL_NUX_EMOJI_BUTTON, DiscoveryContent.NEW_GIFTING_BADGES_COACHMARK,
  DiscoveryContent.DISPLAY_NAME_STYLES_FLYWHEEL_COACHMARK, DiscoveryContent.BADGE_DIRECTORY_NUX_POPOVER, DiscoveryContent.PRIVATE_PROFILE_COACHMARK,
  DiscoveryContent.ACTIVITY_GDM_CALL_TOOLTIP, DiscoveryContent.CLOUD_PLAY_POPOVER,
  DiscoveryContent.STUDENT_HUB_PRIVACY_SETTINGS_TOOLTIP, DiscoveryContent.GUILD_HEADER_ROLE_SUBSCRIPTION_UPSELL,
  DiscoveryContent.GUILD_DISCOVERY_LANDING_PAGE_SETTINGS_UPSELL, DiscoveryContent.SERVER_SUBSCRIPTION_TIER_TEMPLATE_UPSELL,
  DiscoveryContent.CHURN_DISCOUNT_PREMIUM_TAB_COACHMARK, DiscoveryContent.WISHLIST_SHOP_BUTTON_POPOVER, DiscoveryContent.FOR_LATER_POPOUT_COACHMARK,
]);
const waiting = new Set<(active: boolean) => void>();
function useChannelTip(eligible: boolean) {
  const [active, setActive] = useState(false);
  useLayoutEffect(() => {
    if (!eligible) { setActive(false); return; }
    waiting.add(setActive);
    setActive(waiting.size === 1);
    return () => {
      const first = waiting.values().next().value === setActive;
      waiting.delete(setActive);
      if (first) waiting.values().next().value?.(true);
    };
  }, [eligible]);
  return active;
}

export function useDiscoveryContent(id: Content, enabled = true): boolean {
  useUserStore((state) => state.v);
  useUserSettingsStore((state) => state.v);
  useExperimentStore((state) => state.v);
  useDiscoveryStore((state) => state.v);
  const eligible = enabled && canShowDiscoveryContent(id);
  const queued = channelTips.has(id);
  const active = useChannelTip(eligible && queued);
  const visible = eligible && (!queued || active);
  useEffect(() => { if (visible && !isNotice(id)) markShown(id); }, [id, visible]);
  return visible;
}
export const SHOP_WIDE_BANNER = 650, NEW_BOOST_PERK = 564, SHOP_ENTRY_MARKETING = 422, SHOP_ENTRY_COACHMARK = 869, VOICE_LAUNCHER_BADGE = 558, CHANNEL_REORDER_PROMPT = 547;
type VersionedContent = typeof VOICE_LAUNCHER_BADGE | typeof SHOP_WIDE_BANNER | typeof NEW_BOOST_PERK | typeof SHOP_ENTRY_MARKETING | typeof SHOP_ENTRY_COACHMARK | typeof CHANNEL_REORDER_PROMPT;
export function useVersionDismissed(id: VersionedContent, version: number): boolean {
  const seen = useUserSettingsStore(() => setting("userContent", "recurringDismissibleContentStates", String(id), "lastDismissedVersion"));
  return seen != null && Number(seen) >= version;
}
export function dismissVersion(id: VersionedContent, version: number) {
  return updateUserSettings(() => {
    const states = setting("userContent", "recurringDismissibleContentStates");
    const count = setting("userContent", "recurringDismissibleContentStates", String(id), "numTimesDismissed");
    return { userContent: { recurringDismissibleContentStates: {
      ...(states && typeof states === "object" ? states : {}),
      [id]: { lastDismissedVersion: version, lastDismissedAtMs: String(Date.now()), lastDismissedObjectId: "0", numTimesDismissed: Number(count ?? 0) },
    } } };
  });
}
function dismissalPatch(id: Content) {
  if (id === DiscoveryContent.USER_PROFILE_WISHLIST_RECOMMENDATIONS || id === DiscoveryContent.APP_WIDGET_V2_PROFILE_UPSELL_COACHMARK ||
    id === DiscoveryContent.NITRO_TENURE_BADGE_LEVEL_UP ||
    id === DiscoveryContent.APP_WIDGET_V2_PROFILE_UPSELL_SUGGESTED) {
    const states = setting("userContent", "recurringDismissibleContentStates");
    const count = setting("userContent", "recurringDismissibleContentStates", String(id), "numTimesDismissed");
    return { userContent: { recurringDismissibleContentStates: {
      ...(states && typeof states === "object" ? states : {}),
      [id]: { lastDismissedVersion: 0, lastDismissedAtMs: String(Date.now()), lastDismissedObjectId: "0", numTimesDismissed: Number(count ?? 0) + 1 },
    } } };
  }
  const before = dismissedBytes();
  const bytes = new Uint8Array(Math.max(before.length, Math.floor(id / 8) + 1));
  bytes.set(before);
  bytes[Math.floor(id / 8)] |= 1 << id % 8;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return { userContent: { dismissedContents: btoa(binary) } };
}
export function isDiscoveryObjectDismissed(id: number, object: string): boolean {
  const state = useDiscoveryStore.getState();
  if (!getCurrentUserId() || state.account !== getCurrentUserId() || !state.loaded) return true;
  const last = setting("userContent", "recurringDismissibleContentStates", String(id), "lastDismissedObjectId");
  return last != null && /^\d+$/.test(String(last)) && BigInt(String(last)) >= BigInt(object);
}
export async function dismissDiscoveryObject(id: number, object: string): Promise<void> {
  if (!isDiscoveryObjectDismissed(id, object)) await dismissRecurring(id, object);
}
export const FRIENDS_TAB_BADGE = 474, OUTBOUND_PROMO_NOTICE = 532, OFFER_ENDING_NOTICE = 574, SHOP_TAB_TOOLTIP = 850, NITRO_NUDGE = 925,
  GUILD_TAG_AVAILABLE = 662, GUILD_TAG_UPDATED = 663;
const recurring = (id: number, field: string) => setting("userContent", "recurringDismissibleContentStates", String(id), field);
export const lastDismissedObject = (id: number) => String(recurring(id, "lastDismissedObjectId") ?? "0");
export function dismissedWithin(id: number, pause: number): boolean {
  const { account, loaded } = useDiscoveryStore.getState();
  const at = Number(recurring(id, "lastDismissedAtMs") ?? 0);
  return !account || account !== getCurrentUserId() || !loaded || at > 0 && at > Date.now() - pause;
}
export function useDismissedWithin(id: number, pause: number): boolean {
  useUserStore((state) => state.v);
  useUserSettingsStore((state) => state.v);
  useDiscoveryStore((state) => state.v);
  return dismissedWithin(id, pause);
}
export function dismissRecurring(id: number, object = "0") {
  return updateUserSettings(() => {
    const states = setting("userContent", "recurringDismissibleContentStates");
    return { userContent: { recurringDismissibleContentStates: { ...(states && typeof states === "object" ? states : {}),
      [id]: { lastDismissedVersion: 0, lastDismissedAtMs: String(Date.now()), lastDismissedObjectId: object, numTimesDismissed: Number(recurring(id, "numTimesDismissed") ?? 0) + 1 } } } };
  });
}
export async function dismissDiscoveryContent(id: Content): Promise<void> {
  const state = useDiscoveryStore.getState();
  if (!getCurrentUserId() || !state.loaded || dismissed(id)) return;
  const started = epoch;
  state.locallyDismissed.add(id);
  touch(useDiscoveryStore);
  try { await updateUserSettings(() => dismissalPatch(id)); }
  finally {
    if (started === epoch) {
      useDiscoveryStore.getState().locallyDismissed.delete(id);
      touch(useDiscoveryStore);
    }
  }
}

on<ReadyPayload>("READY", (ready) => {
  epoch++;
  const state = useDiscoveryStore.getState();
  if (state.account !== ready.user.id) state.seen.clear();
  state.account = ready.user.id;
  state.connected = true;
  state.loaded = typeof ready.user_settings === "object" && ready.user_settings !== null;
  state.locallyDismissed.clear();
  touch(useDiscoveryStore);
});
on<{ settings?: { type: number }; decoded?: unknown }>("USER_SETTINGS_PROTO_UPDATE", (event) => {
  if (event.settings?.type === 2 || typeof event.decoded !== "object" || event.decoded === null) return;
  useDiscoveryStore.getState().loaded = true;
  touch(useDiscoveryStore);
});
on("CONNECTION_CLOSED", () => { useDiscoveryStore.getState().connected = false; touch(useDiscoveryStore); });
on("CONNECTION_OPEN", () => { useDiscoveryStore.getState().connected = true; touch(useDiscoveryStore); });
on("LOGOUT", () => { epoch++; });
