import { useEffect, useState } from "react";
import { Button, Modal, Spinner, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { AnnouncementsIcon, CircleCheckIcon } from "@/icons";
import { useCan, useChannel, useMessage, type ClientMessage } from "@/stores";
import { DiscordAPIError } from "@/stores/actions";
import { api } from "@/stores/actions/messages";
import { openGuildSettings } from "@/views/guilds/settings";
import { openAlert } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";
import { MessagePreview } from "../MessagePreview";
import { publishMessage } from "./actions";
import { publishPermissions, publishState } from "./publishing";

function PublishMessage({ channelId, messageId, onClose }: { channelId: string; messageId: string; onClose: () => void }) {
  const channel = useChannel(channelId);
  const message = useMessage(channelId, messageId);
  const [busy, setBusy] = useState(false);
  const [servers, setServers] = useState<number>();
  useEffect(() => {
    let active = true;
    api<{ guilds_following?: number }>("GET", `/channels/${channelId}/follower-stats`)
      .then((stats) => stats.guilds_following ?? 0, () => 0).then((count) => { if (active) setServers(count); });
    return () => { active = false; };
  }, [channelId]);
  const guildId = channel?.guild_id;
  const insights = () => { onClose(); if (guildId) openGuildSettings(guildId, "analytics"); };
  const state = channel && message ? publishState(message, channel) : null;
  const confirm = async () => {
    setBusy(true);
    try {
      await publishMessage(channelId, messageId);
      showToast(t("0MUzM2"), { kind: "success" });
      onClose();
    } catch (failure) {
      if (failure instanceof DiscordAPIError && failure.status === 429 && failure.body.retry_after != null) {
        openAlert({ title: t("Vd1hs6"), body: t("77cuqz", { retryAfter: Math.floor(failure.body.retry_after / 60) }) });
      } else {
        openAlert({ title: t("Vd1hs6"), body: t("z2gyNF") });
      }
      setBusy(false);
    }
  };
  return <Modal title={t("NRzOyJ")} size="small" onClose={onClose} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>
    <Button submitting={busy} disabled={busy || state !== "publish"} onClick={() => void confirm()}>{t(state === "published" ? "1kWJAr" : "MFGE51")}</Button>
  </>}>
    {channel && message ? <>
      <div className="publishReach">{servers === undefined ? <Spinner type="spinningCircle" /> : servers > 0 ? <>
        <Text variant="body-sm/normal">{tx("GCGrNP", { numGuildsFollowing: servers })}</Text>
        <Text variant="body-sm/normal">{tx("IMhGZz", { $link: (children, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={insights}>{children}</button> })}</Text>
      </> : <Text>{t("8FpqOs")}</Text>}</div>
      <MessagePreview message={message} channel={channel} />
    </> : <Text role="alert">{t("U8Rr2l")}</Text>}
  </Modal>;
}

export function usePublishAction(message: ClientMessage, channel: Channel, own: boolean) {
  const state = publishState(message, channel);
  const allowed = useCan(publishPermissions(own), state == null ? null : channel);
  if (!allowed || state == null) return null;
  if (state === "published") return { label: t("1kWJAr"), icon: CircleCheckIcon, disabled: true };
  return {
    label: t("MFGE51"), icon: AnnouncementsIcon,
    action: () => openModal((close) => <PublishMessage channelId={channel.id} messageId={message.id} onClose={close} />),
  };
}
