import { t, type MessageKey } from "@/i18n";
import type { AuditChange } from "@/stores/actions/moderation";
import type { AuditLog, TargetType } from "./records";

type Text = MessageKey | ((change: AuditChange) => MessageKey | undefined);
type Texts = Record<string, Text>;

const set = (first: MessageKey, changed: MessageKey): Text => ({ old_value }) => old_value == null ? first : changed;
const clear = (cleared: MessageKey, saved: MessageKey): Text => ({ new_value }) => new_value == null ? cleared : saved;
const swap = (changed: MessageKey, added: MessageKey, removed: MessageKey): Text => ({ old_value, new_value }) =>
  new_value == null ? (old_value == null ? undefined : removed) : old_value == null ? added : changed;
const toggle = (on: MessageKey, off: MessageKey): Text => ({ new_value }) => new_value ? on : off;
const choose = (choices: Partial<Record<string, MessageKey>>, other?: MessageKey): Text => ({ new_value }) => choices[String(new_value)] ?? other;

const reason = "2IW3C5";
const triggeredRule = "YbouFH";
const slowmode = set("7lirhF", "j4CCJR");
const privacy = choose({ 1: "pK/WG0", 2: "EC+CDt" });
const description = set("XeYKWJ", "PSfeIj");

const guild: Texts = {
  name: "CkDiNH", description: clear("RP3Ey3", "QAVj1Y"), icon_hash: "iLZ8Q9", splash_hash: "4VV6dn", discovery_splash_hash: "2pds6p",
  banner_hash: clear("Cxq4zO", "H7eE/9"), owner_id: "8ltsLT", region: "X9r5Kf", preferred_locale: "UnXuDS",
  afk_channel_id: clear("ClBuA4", "ms+xtL"), afk_timeout: "q21fHa", system_channel_id: clear("H1VXaa", "XhtmxJ"),
  rules_channel_id: clear("OI6MG2", "lik3tI"), public_updates_channel_id: clear("YxBKrY", "Ehsnij"), mfa_level: choose({ 0: "voaCCQ", 1: "pRNVwz" }),
  widget_enabled: toggle("ADIty8", "nf58VY"), widget_channel_id: clear("6SBsDc", "deQ5wO"),
  verification_level: choose({ 0: "W27rsc", 1: "V8P+Pw", 2: "ERQFau", 3: "83fN0j", 4: "PnkQJE" }),
  default_message_notifications: choose({ 0: "LDi76A", 1: "6K83ba" }), vanity_url_code: clear("Zplsov", "u6cArh"),
  explicit_content_filter: choose({ 0: "fmOeL3", 1: "4FghYw", 2: "olyrSm" }), premium_progress_bar_enabled: toggle("rBT0sn", "gc+te5"),
  triggered_rule_name: triggeredRule, join_notifications: "g3DMjB", premium_subscriptions: "+fQAel", reminder_notifications: "E1fc4v",
  join_notification_replies: "XbwtSA",
};

const channel: Texts = {
  name: set("f8Rh0U", "ebD4Qp"), position: set("isS8te", "t5uBis"), parent_id: swap("UzQe83", "XbS++5", "JmRY4R"),
  topic: swap("esQcxn", "m+veAn", "ws/1FA"), bitrate: set("fw81ak", "MFNlgZ"), rtc_region: swap("6kajxx", "eGOlmU", "0JMZdz"),
  user_limit: set("wk5t7p", "XgjCEh"), rate_limit_per_user: slowmode, application_id: set("fnhin8", "mcNs5B"),
  reset: "+vSBFY", allow: "EKLJv8", deny: "U3rO5X", nsfw: toggle("H8Ri2Y", "WW6cJw"), type: set("Vn5zn2", "aq4uWI"),
  video_quality_mode: set("e68fAU", "djbES0"), default_auto_archive_duration: set("nYz2mg", "oczvRI"),
  default_thread_rate_limit_per_user: swap("tOJ8h7", "WaSgzk", "lj+A4u"), flags: "ImCQko",
  available_tag_add: "H86QQU", available_tag_edit: "YtUzls", available_tag_delete: "8QOseg", linked_lobby: clear("+/3TkD", "5kDYS3"),
};

const user: Texts = {
  nick: swap("qXDsHv", "m+qury", "DvLvjF"), deaf: toggle("mArLlW", "ddvVYG"), mute: toggle("bxs/lS", "FjecQM"),
  $remove: "+2SDWV", $add: "B3/3IJ", prune_delete_days: "+Cvc+D", communication_disabled_until: swap("LXTQr5", "LXTQr5", "ULSdnE"),
  bypasses_verification: toggle("NBPBui", "zATost"), triggered_rule_name: triggeredRule,
};

const role: Texts = {
  name: set("QBmlaD", "Lfs4r+"), description, allow: "9i/DvE", deny: "pa1ZVh", color: choose({ "#000000": "TK6E1H" }, "2FQFiw"),
  colors: ({ new_value }) => (new_value as { secondary_color?: number | null } | null)?.secondary_color == null ? "U44ttm" : "WnSwL/",
  hoist: toggle("gWfe24", "+tb8kN"), mentionable: toggle("LL8VFF", "Z7xzmC"), icon_hash: "iEE79/", unicode_emoji: "KiLMM0",
};

const event: Texts = {
  name: "21EXHW", description: "Vm1ofw", privacy_level: privacy, status: choose({ 1: "hXKDgq", 2: "lRX1nz", 3: "/eFIhq", 4: "NWIYhj" }),
  entity_type: choose({ 0: "6sO3Ss", 1: "Wo+s1y", 2: "XCVaIL", 3: "IvhAj2" }), channel_id: clear("yJBIcX", "+PqSsi"),
  location: clear("GaMBHy", "PsICk0"), image_hash: clear("S3vcRK", "KQu47I"),
};

const eventException: Texts = {
  scheduled_start_time: clear("zMIYVg", "fzF8Gd"), scheduled_end_time: clear("vONSQA", "IlIti3"),
  is_canceled: ({ old_value, new_value }) => !old_value && new_value ? "7RkicW" : old_value && !new_value ? "dRNTWW" : undefined,
};

const thread: Texts = {
  parent_id: clear("NeUd53", "p/Rd4u"), name: set("tUKRzX", "kPCHON"), archived: toggle("jDi9FK", "F6dvbT"), locked: toggle("JSy1QW", "C7Jgo8"),
  invitable: toggle("dxNUs9", "biJvYG"), auto_archive_duration: set("LuaG3y", "18d9qr"), rate_limit_per_user: slowmode, flags: "sSAQtj",
  available_tag_add: "H86QQU", available_tag_delete: "8QOseg",
};

const rule: Texts = {
  name: "XwxAJT", trigger_type: "fx0pyl", event_type: "46Y+L5", actions: "8efxfv",
  enabled: ({ old_value, new_value }) => (new_value ?? old_value) === true ? "fCmxC2" : "Wrg9Jn",
  exempt_roles: "TRb7Nx", exempt_channels: "mzitLE", trigger_metadata: "h/lM65",
  $add_keyword_filter: "9V2yaC", $remove_keyword_filter: "4Qe9ny", $add_regex_patterns: "GyZtxp", $remove_regex_patterns: "OQDadc",
  $add_allow_list: "FvvR+K", $remove_allow_list: "p5nSvy",
};

const changes: Partial<Record<TargetType, Texts>> = {
  guild, channel, overwrite: channel, user, role, event, eventException, thread, rule,
  prompt: {
    title: set("sNpuy/", "3Ukc/g"), description: set("PP1q0x", "z7pYLg"), options: "3G5C9+", single_select: toggle("v4WnR3", "6Qg3uC"),
    required: toggle("0MPAM6", "pwsXir"),
  },
  onboarding: {
    default_channel_ids: "8M+D2s", enable_default_channels: toggle("EYd/ls", "36OZeQ"), enable_onboarding_prompts: toggle("V3u8PV", "r66lc/"),
    enabled: toggle("SODVIs", "u8HY5U"), mode: choose({ 0: "aCgU0S", 1: "JbzVsh" }),
  },
  homeSettings: { welcome_message: "dKQ1xd", new_member_actions: "jDUIno", resource_channels: "SIX0mr" },
  invite: {
    code: "rrRHgb", channel_id: "Q1vd5q", max_uses: choose({ 0: "Yx8LNm" }, "3ygnwU"),
    max_age: ({ new_value }) => new_value === t("PqEzn8") ? "uWrLvw" : "Q+5kcO", temporary: toggle("MWp6H7", "omiqTH"),
    flags: choose({ 1: "XYZMbL" }), role_ids: "gb1Owj",
  },
  webhook: { channel_id: set("jhPprR", "ar4qYO"), name: set("ZVGrzU", "tywdZR"), avatar_hash: "KB52Uj" },
  emoji: { name: set("ahU1o5", "wxs+vZ") },
  sticker: { name: set("cdl0Yo", "o3W2ly"), tags: set("zwL+S2", "VYfKA+"), description },
  integration: { enable_emoticons: toggle("FI0m5x", "olpKC6"), expire_behavior: choose({ 0: "1Bb1+u", 1: "vjlW6m" }), expire_grace_period: "iovXMa" },
  stage: { topic: set("m+veAn", "esQcxn"), privacy_level: privacy },
  sound: {
    name: set("VOtRSO", "OK7B8E"), volume: set("igrDB9", "L5lDFJ"), emoji_name: swap("IIanaY", "z4w4U/", "V8TfyU"),
    emoji_id: swap("ainxMB", "2NPsYu", "8crtns"),
  },
  voiceStatus: { status: "HyCSnI" },
  verification: { verification_enabled: toggle("fnkzDY", "WYT6ka"), manual_approval_enabled: toggle("jzSvVd", "WxyOtj") },
  profile: {
    description: "nsUZKY", brand_color_primary: "qe9mgN", custom_banner_hash: "04b5KC", traits: "dEy9WO", game_application_ids: "8BOT3x",
    visibility: "bCl1Ep", server_tag: clear("ix1dnX", "4LKpKb"),
  },
};

export function changeKey({ targetType }: AuditLog, change: AuditChange): MessageKey | undefined {
  if (targetType === "command") {
    const value = change.new_value as { permission?: boolean } | null | undefined;
    if (change.key !== "reason") return value ? (value.permission ? "JH+89C" : "HUrFDu") : "vynxnV";
  }
  if (change.key === "reason") return targetType === "profile" ? undefined : reason;
  const texts = changes[targetType];
  const text = texts && Object.hasOwn(texts, change.key) ? texts[change.key] : undefined;
  return typeof text === "function" ? text(change) : text;
}
