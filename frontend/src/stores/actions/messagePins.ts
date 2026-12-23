import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { isPrivateChannel } from "../channel";
import { reopenThread } from "./channels";
import { ActionError, api, DiscordAPIError } from "./messages";

const MAX_PINS = 250;

function pinError(error: DiscordAPIError, channel: Channel) {
  const explain = (title: string, message: string) => new ActionError(error, title, message);
  switch (error.code) {
    case 30003: return explain(t("HI88Q3"), isPrivateChannel(channel) ? t("Q89oQU", { maxPins: MAX_PINS })
      : t("NnO1S5", { maxPins: MAX_PINS, channelName: channel.name ?? "" }));
    case 50001: return explain(t("25gfQX"), t("QNnTwN"));
    case 50019: return explain(t("Q5G6+m"), t("5hgPfC"));
    case 50083: return explain(t("fu6Lbl"), t("FmrcZM"));
    case 50021: return explain(t("zV0/FC"), t("C4a7xI"));
    case 10008: return explain(t("fkqPro"), t("H6fRIg"));
    case undefined: return explain(t("j2d6Km"), t("fEptJP"));
    default: return explain(t("HI88Q3"), error.body.message ?? t("fEptJP"));
  }
}

export async function pinMessage(channel: Channel, messageId: string) {
  await reopenThread(channel.id);
  try { await api("PUT", `/channels/${channel.id}/messages/pins/${messageId}`); }
  catch (error) { throw error instanceof DiscordAPIError ? pinError(error, channel) : error; }
}

export async function unpinMessage(channel: Channel, messageId: string) {
  await reopenThread(channel.id);
  try { await api("DELETE", `/channels/${channel.id}/messages/pins/${messageId}`); }
  catch (error) { throw error instanceof DiscordAPIError ? new ActionError(error, t("xFjByk"), t("0R/Toc")) : error; }
}
