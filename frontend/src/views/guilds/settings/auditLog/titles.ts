import { ChannelType } from "@/discord/types";
import type { MessageKey } from "@/i18n";
import { Trigger } from "@/stores/actions/autoModRules";
import { Action, type AuditLog } from "./records";

const titles: Partial<Record<number, MessageKey>> = {
  [Action.GUILD_UPDATE]: "LjZO31", [Action.CHANNEL_UPDATE]: "nTYk6B", [Action.CHANNEL_DELETE]: "ynfvkm",
  [Action.CHANNEL_OVERWRITE_CREATE]: "l5Cu1a", [Action.CHANNEL_OVERWRITE_UPDATE]: "uhtbNU", [Action.CHANNEL_OVERWRITE_DELETE]: "HASt/3",
  [Action.CHANNEL_POSITION_UPDATE]: "d3aX5b", [Action.MEMBER_KICK]: "B5hDZX", [Action.MEMBER_PRUNE]: "qKOZTP", [Action.MEMBER_BAN_ADD]: "XklUm/",
  [Action.MEMBER_BAN_REMOVE]: "o3Y6HD", [Action.MEMBER_UPDATE]: "pznhLN", [Action.MEMBER_ROLE_UPDATE]: "Vngfia", [Action.BOT_ADD]: "fWvX0G",
  [Action.ROLE_CREATE]: "UTLTx6", [Action.ROLE_UPDATE]: "NRbN18", [Action.ROLE_DELETE]: "4s63tb", [Action.ROLE_POSITION_UPDATE]: "jZeaoW",
  [Action.INVITE_CREATE]: "YHOXWy", [Action.INVITE_UPDATE]: "ja3kGS", [Action.INVITE_DELETE]: "3n/iWk",
  [Action.WEBHOOK_CREATE]: "MhYhil", [Action.WEBHOOK_UPDATE]: "6GTlWB", [Action.WEBHOOK_DELETE]: "in0VjZ",
  [Action.EMOJI_CREATE]: "7vekRO", [Action.EMOJI_UPDATE]: "IsCKfh", [Action.EMOJI_DELETE]: "JnUaVG",
  [Action.STICKER_CREATE]: "DRZifq", [Action.STICKER_UPDATE]: "bhujGc", [Action.STICKER_DELETE]: "rGEP9U",
  [Action.MESSAGE_DELETE]: "HPkD+M", [Action.MESSAGE_BULK_DELETE]: "3RIvLE", [Action.MESSAGE_PIN]: "Yna7E7", [Action.MESSAGE_UNPIN]: "NCxXUW",
  [Action.INTEGRATION_CREATE]: "HYvCb3", [Action.INTEGRATION_UPDATE]: "ibCCOS", [Action.INTEGRATION_DELETE]: "8zScWY",
  [Action.STAGE_INSTANCE_CREATE]: "n7x/DF", [Action.STAGE_INSTANCE_UPDATE]: "0hQYU4",
  [Action.EVENT_CREATE]: "S7k52p", [Action.EVENT_UPDATE]: "ebTK11", [Action.EVENT_DELETE]: "/ARPKQ",
  [Action.EVENT_EXCEPTION_CREATE]: "8qCI36", [Action.EVENT_EXCEPTION_UPDATE]: "8qCI36", [Action.EVENT_EXCEPTION_DELETE]: "zYb2da",
  [Action.THREAD_UPDATE]: "PSsy4t", [Action.THREAD_DELETE]: "s3Khn8", [Action.COMMAND_PERMISSION_UPDATE]: "uzCqBm",
  [Action.AUTOMOD_BLOCK]: "NqWv2K", [Action.AUTOMOD_TIMEOUT]: "Vk4TwX", [Action.AUTOMOD_QUARANTINE]: "/W5u5o",
  [Action.MONETIZATION_REQUEST]: "ONvWyr", [Action.MONETIZATION_TERMS]: "ryGLk+",
  [Action.RULE_CREATE]: "NKljj+", [Action.RULE_UPDATE]: "3wEA9u", [Action.RULE_DELETE]: "umua3n",
  [Action.PROMPT_CREATE]: "/8A1g2", [Action.PROMPT_UPDATE]: "ArIrWI", [Action.PROMPT_DELETE]: "IuBTao",
  [Action.ONBOARDING_CREATE]: "wDaq3/", [Action.ONBOARDING_UPDATE]: "yONu/l",
  [Action.HOME_SETTINGS_CREATE]: "dSdCjG", [Action.HOME_SETTINGS_UPDATE]: "XHE8qv", [Action.HOME_REMOVE_ITEM]: "kPReun",
  [Action.SOUND_CREATE]: "0PD83V", [Action.SOUND_UPDATE]: "CM8n1w", [Action.SOUND_DELETE]: "kVz4/0",
  [Action.VOICE_STATUS_CREATE]: "MWjnU7", [Action.VOICE_STATUS_DELETE]: "aS8Krq",
  [Action.VERIFICATION_UPDATE]: "NUKUb+", [Action.PROFILE_UPDATE]: "Ed6hF1",
  [Action.MIGRATE_PIN_PERMISSION]: "3Ne7MA", [Action.MIGRATE_SLOWMODE_PERMISSION]: "naflH+",
};

const createdChannels: Partial<Record<number, MessageKey>> = {
  [ChannelType.GUILD_STAGE_VOICE]: "OKp4+o", [ChannelType.GUILD_VOICE]: "NPOy4G", [ChannelType.GUILD_CATEGORY]: "T3KIjz",
  [ChannelType.GUILD_FORUM]: "VvNgHX", [ChannelType.GUILD_MEDIA]: "4NWSxa", [ChannelType.GUILD_ANNOUNCEMENT]: "eYP6UV",
};
const createdThreads: Partial<Record<number, MessageKey>> = {
  [ChannelType.PRIVATE_THREAD]: "Br0y5w", [ChannelType.ANNOUNCEMENT_THREAD]: "6uaMmO",
};
const featured: Partial<Record<string, MessageKey>> = { message: "PyEa+J", forum_post: "hCuAb1" };

interface VoiceTitles { legacy: MessageKey; named: MessageKey; users: MessageKey; overflow: MessageKey }
const moved: VoiceTitles = { legacy: "Yt6NkU", named: "VW2XVd", users: "hEqea3", overflow: "qXazAb" };
const disconnected: VoiceTitles = { legacy: "K4eCZw", named: "tTwGD8", users: "lODaeu", overflow: "xuGjhY" };

function voiceTitle({ options }: AuditLog, titles: VoiceTitles, memberKnown: boolean) {
  const unique = Number(options.unique_count);
  if (!(unique >= 1)) return titles.legacy;
  if (options.unique_overflow === "1") return titles.overflow;
  return unique === 1 && memberKnown ? titles.named : titles.users;
}

export function titleKey(log: AuditLog, memberKnown: boolean): MessageKey | undefined {
  const created = (key: string) => log.changes.find((change) => change.key === key)?.new_value;
  switch (log.action) {
    case Action.CHANNEL_CREATE: return createdChannels[Number(created("type"))] ?? "wrYNG2";
    case Action.THREAD_CREATE: return createdThreads[Number(created("type"))] ?? "2cxQ7G";
    case Action.MEMBER_MOVE: return voiceTitle(log, moved, memberKnown);
    case Action.MEMBER_DISCONNECT: return voiceTitle(log, disconnected, memberKnown);
    case Action.STAGE_INSTANCE_DELETE: return log.userId == null ? "7ZIFm9" : "Oi/in9";
    case Action.AUTOMOD_FLAG: return log.options.auto_moderation_rule_trigger_type === String(Trigger.Profile) ? "YQsjej" : "SD0PwJ";
    case Action.HOME_FEATURE_ITEM: return featured[String(created("entity_type"))] ?? "UZ+U3A";
    default: return titles[log.action];
  }
}
