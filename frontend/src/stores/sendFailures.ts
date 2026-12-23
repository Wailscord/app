import type { Channel, Emoji } from "@/discord/types";
import { t } from "@/i18n";
import type { DiscordError } from "@/platform/types";
import { Permissions } from "@/utils/permissions";
import { createNonce } from "@/utils/snowflake";
import { MessageFlags } from "@/views/chat/constants";
import { rememberRefusedMedia } from "./actions/falsePositives";
import { autoModText, isAutoModBlock, setAutoModNotice } from "./autoModNotices";
import { getChannel, isForumLike, isForumPost } from "./channel";
import { receiveMessage } from "./message";
import { startSlowmode } from "./slowmode";
import { can } from "./permission";
import { getCurrentUser, getUser } from "./user";

const undeliverableHelp = "https://support.discord.com/hc/articles/360060145013";
const slowmodeCode = 20016, explicitCode = 20009, poggermodeCode = 170008;

export function sendClyde(channelId: string, content: string): string {
  const id = createNonce();
  receiveMessage({
    id, channel_id: channelId, timestamp: new Date().toISOString(), flags: MessageFlags.EPHEMERAL,
    author: { id: "1", username: "Clyde", global_name: null, avatar: "clyde", discriminator: "0000", bot: true },
    type: 0, content, edited_timestamp: null, attachments: [], embeds: [], mentions: [], mention_roles: [],
    mention_everyone: false, pinned: false, tts: false,
  });
  return id;
}

let explainedEmoji = false;

export function explainLockedEmoji(channel: Channel, emojis: readonly Emoji[]) {
  if (explainedEmoji) return;
  explainedEmoji = true;
  const animated = emojis.some((emoji) => emoji.animated) && !getCurrentUser()?.premium_type;
  const external = !channel.guild_id || can(Permissions.USE_EXTERNAL_EMOJIS, channel);
  sendClyde(channel.id, t(animated ? "msFJy8" : external ? "FzugNl" : "Q87rI/"));
}

function noMutualServers(channel: Channel) {
  const recipients = channel.recipients?.length ? channel.recipients : channel.recipient_ids?.map((id) => getUser(id));
  const bot = channel.type === 1 && recipients?.length === 1 && recipients[0]?.bot;
  return t(bot ? "SkGL7l" : "llTkqr", { helpUrl: undeliverableHelp });
}

export function sendFailureText(channel: Channel, code?: number): string {
  switch (code) {
    case slowmodeCode: return t("IWntYg", { seconds: channel.rate_limit_per_user ?? 0 });
    case 50278: return noMutualServers(channel);
    case 160006: return t(isForumLike(channel) || isForumPost(channel, getChannel(channel.parent_id)) ? "/jUd2+" : "5EMPA7");
    case 160007: return t("aY+lLC");
    case 240000: return t("zSG3Qy", { helpUrl: "https://dis.gd/phish" });
    case 240001: return t("WxX2Fd");
    case 40002: return t("k1Cjqr");
    case 400005: return t("Z5SUuv");
    case 40003: return t("E8nbNb");
    case 40004: return t("aRUbah");
    case 50251: return t("/meGhR");
    case 50252: return t("Oc1Zjw");
    case 30053: return t("DYFPg2", { maxSizeMb: 500 });
    case 50146: return t("bQldfH");
    case 50013: return t("zl4Weq");
    default: return t("SkGL7l", { helpUrl: undeliverableHelp });
  }
}

export function explainSendFailure(channelId: string, nonce: string, status: number, body: DiscordError | undefined, quiet: boolean) {
  const channel = getChannel(channelId);
  if (!channel || !body || status < 400 || status >= 500) return;
  const { code, retry_after: retry } = body;
  if (status === 429 && code !== slowmodeCode) return;
  if (code === slowmodeCode) {
    if (retry) startSlowmode(channelId, retry * 1000);
  } else if (isAutoModBlock(code)) setAutoModNotice(nonce, { text: autoModText(channelId, body), edit: false });
  else if (code === explicitCode) rememberRefusedMedia(sendClyde(channelId, t(channel.guild_id ? "i4AbAS" : "mktny/")), body.attachments);
  else if (code !== poggermodeCode && !quiet) sendClyde(channelId, sendFailureText(channel, code));
}
