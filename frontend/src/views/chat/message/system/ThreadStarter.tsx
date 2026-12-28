import { useMemo, type ReactNode } from "react";
import { cx } from "@/components/common";
import type { Message } from "@/discord/types";
import { t } from "@/i18n";
import { channelPath, navigate } from "@/router";
import { useChannel, useMessage } from "@/stores";
import { MessagePreview } from "../../MessagePreview";
import "./threadStarter.css";

export function ThreadStarter({ message, highlighted, fallback }: { message: Message; highlighted: boolean; fallback: ReactNode }) {
  const { message_reference: reference, referenced_message: embedded } = message;
  const channel = useChannel(reference?.channel_id ?? embedded?.channel_id);
  const stored = useMessage(channel?.id ?? "", reference?.message_id ?? "");
  const source = embedded === null ? null : stored ?? embedded;
  const shown = useMemo(() => source && { ...source, reactions: undefined }, [source]);
  if (!channel || !shown) return fallback;
  return <div className="threadStarterMessage">
    <MessagePreview message={shown} channel={channel} className={cx("groupStart", highlighted && "backgroundFlash")} rich />
    <button type="button" className="threadStarterJump" onClick={() => navigate(channelPath(channel.guild_id ?? null, channel.id, shown.id))}>{t("k5WiPf")}</button>
  </div>;
}
