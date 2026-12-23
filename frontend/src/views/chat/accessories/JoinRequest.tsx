import { useState } from "react";
import { Button, Text } from "@/components/common";
import { ChannelType, type Activity, type Channel, type Message } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { AppService } from "@/platform/native";
import { responseInSession } from "@/stores/actions/messages";
import { isPrivateChannel } from "@/stores/channel";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { useRelationshipStore } from "@/stores/relationship";
import { getSelectedChannelId } from "@/stores/selected";
import { useUser } from "@/stores/user";
import { userName } from "@/utils/names";
import { canInviteToGame } from "@/views/activities/activityInvite";
import { confirmGameInvite } from "@/views/activities/inviteToGame";

interface RequestProps { channel: Channel; message: Message; account: string; appName: string }

export function RequestDetails({ channel, message, account, appName, expired }: RequestProps & { expired: boolean }) {
  const peer = useUser(channel.type === ChannelType.DM ? channel.recipient_ids?.[0] : undefined);
  const incoming = message.author.id !== account;
  const key = incoming ? expired ? "XE8axA" : "hgcjOn" : peer ? expired ? "JddpN2" : "gYVkSW" : expired ? "2N1kNS" : "IA6uDV";
  return <Text tag="span" variant="body-xs/normal" color="none" className="appEmbedCategory" lineClamp={3}>
    {tx(key, { appName, username: userName(incoming ? message.author : peer) })}
  </Text>;
}

function writable({ account, channel, message }: RequestProps) {
  if (!canReadHistory(channel) || message.webhook_id || message.author.id === account) return false;
  return canInviteToGame(channel, account) && (!isPrivateChannel(channel) || channel.recipient_ids?.includes(message.author.id) === true);
}

interface ButtonProps extends RequestProps { activity: Activity; applicationId: string; current(): boolean }

export function ReplyToRequest(props: ButtonProps) {
  const { channel, message, account, activity, applicationId, appName, current } = props;
  const session = useEmbeddedActivitiesStore((s) => s.sessionId);
  const partyId = activity.party?.id;
  const activitySessionId = activity.session_id ?? "";
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  useRelationshipStore(() => writable(props));
  const allowed = useAccess(() => writable(props));
  if (!allowed || !session || !partyId || typeof activitySessionId !== "string") return null;

  const send = async () => {
    if (!current() || !writable(props) || session !== useEmbeddedActivitiesStore.getState().sessionId || getSelectedChannelId() !== channel.id) {
      showToast(t("I9hCsP"), { kind: "error" });
      return;
    }
    setBusy(true);
    try {
      await responseInSession(AppService.sendGameInvite(account, session, { channelId: channel.id, messageId: message.id,
        applicationId, partyId, activitySessionId }));
      setSent(true);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("I9hCsP"), { kind: "error" });
    } finally { setBusy(false); }
  };
  return <Button variant="overlay-primary" fullWidth submitting={busy} disabled={sent || busy} onClick={(event) => {
    event.stopPropagation();
    if (busy || sent || !current()) return;
    confirmGameInvite(channel, appName, send);
  }}>{t(sent ? "i6A1Xw" : "hC/Zey")}</Button>;
}
