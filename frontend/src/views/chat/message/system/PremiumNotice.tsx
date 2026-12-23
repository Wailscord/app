import { useEffect, useRef, useState } from "react";
import { Avatar, Button, Modal, Text, TextInput } from "@/components/common";
import type { Channel, Message } from "@/discord/types";
import { t } from "@/i18n";
import { BellIcon, FriendsIcon, GiftIcon, NitroWheelIcon } from "@/icons";
import { useDataConsents } from "@/stores/actions/consent";
import { useLurkingStore } from "@/stores/lurking";
import { useIsIgnored, useRelationship } from "@/stores/relationship";
import { useSelectedChannelId } from "@/stores/selected";
import { useCurrentUser, useUser } from "@/stores/user";
import { useUserSetting } from "@/stores/userSettings";
import { userAvatarURL } from "@/utils";
import { messageLengthLimit } from "@/discord/nitroPerk";
import { openGift } from "@/views/composer/Creation";
import { validGif } from "@/utils/gif";
import { GifPicker } from "@/views/expression/GifPicker";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { hasFlag, MessageFlags, MessageType } from "../../constants";
import { anniversaryCandidate, anniversaryEnabled, clearAnniversary, currentAnniversary, dismissalVersion, sendCelebration, showAnniversary } from "./anniversary";
import { SystemRow } from "./SystemRow";
import "./premiumNotice.css";

interface Props { channel: Channel; message: Message; compact: boolean }

export function AnniversaryReminder({ channel }: { channel: Channel }) {
  const id = channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id ?? "";
  const selected = useSelectedChannelId() === channel.id;
  const session = useLurkingStore((s) => s.connected ? s.sessionId : "");
  const version = useUserSetting(dismissalVersion);
  const saving = useDataConsents((s) => s.saving);
  useDataConsents((s) => s.values?.personalization);
  useUserSetting(anniversaryEnabled);
  useStreamerMode(hidePersonalInformation);
  useRelationship(id);
  useIsIgnored(id);
  useUser(id);
  const eligible = !!anniversaryCandidate(channel);
  useEffect(() => {
    if (!selected || !session || saving) return;
    if (!eligible) { clearAnniversary(channel.id, id); return; }
    let cancelled = false;
    const timer = setTimeout(() => {
      void showAnniversary(channel, id, () => cancelled).catch(() => {
      });
    }, 1000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [channel, id, selected, session, eligible, version, saving]);
  return null;
}

export function Celebration({ send: deliver, close }: {
  send(text: string, gif: string, sentText: () => void, current: () => boolean): Promise<boolean>; close: () => void;
}) {
  const [text, setText] = useState("");
  const [gif, choose] = useState("");
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const me = useCurrentUser();
  const cancelled = useRef(false);
  useEffect(() => {
    cancelled.current = false;
    return () => { cancelled.current = true; };
  }, []);
  async function send() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      const sent = await deliver(text, gif, () => setText(""), () => !cancelled.current);
      if (sent) close(); else setFailed(true);
    } catch { setFailed(true); }
    finally { setPending(false); }
  }
  return <Modal title={t("0VinIJ")} className="celebrationModal" onClose={close} dismissable={!pending} footer={<>
    <Button fullWidth variant="secondary" disabled={pending} onClick={close}>{t("ETE/oC")}</Button>
    <Button fullWidth disabled={pending || !validGif(gif)} onClick={send}>{t("TXNS7S")}</Button>
  </>}>
    <div inert={pending} className="celebrationControls">
      <TextInput value={text} onChange={setText} maxLength={messageLengthLimit(me?.premium_type)} placeholder={t("OrwKgi")} aria-label={t("OrwKgi")} />
      <GifPicker selected={gif} initialQuery={t("jrtJi4")} onSelect={(item) => choose(item.url)} />
      {failed && <Text color="text-feedback-critical" role="alert">{t("LdlH2M")}</Text>}
    </div>
  </Modal>;
}

function AnniversaryNotice({ channel, message, compact }: Props) {
  const me = useCurrentUser();
  const [open, setOpen] = useState(false);
  const data = currentAnniversary(message);
  if (!data || !me) return null;
  const { user, years } = data;
  return <SystemRow message={message} compact={compact} timestamp={false} icon={<BellIcon size="sm" color="var(--brand-500)" />}>
    <div className="anniversaryNotice">
      <div className="anniversaryInfo">
        <div className="anniversaryAvatars">
          <Avatar size={56} src={userAvatarURL(user)} aria-label={user.username} />
          <Avatar size={24} src={userAvatarURL(me)} aria-label={me.username} />
        </div>
        <div className="anniversaryCopy">
          <Text variant="body-md/medium" color="text-strong" lineClamp={3}>{t("CeQIwZ")}</Text>
          <div className="anniversaryYears"><FriendsIcon size="xs" /><Text variant="body-md/normal" color="text-subtle" lineClamp={1}>{t("PpG27s", { numberOfYears: years })}</Text></div>
        </div>
      </div>
      <div className="anniversaryActions">
        <Button size="small" variant="secondary" onClick={() => { if (currentAnniversary(message)) setOpen(true); }}>{t("nffuyb")}</Button>
        <Button size="small" icon={GiftIcon} onClick={() => { if (currentAnniversary(message)) openGift(channel); }}>{t("ilhtIa")}</Button>
      </div>
    </div>
    {open && <Celebration send={(text, gif, sentText, current) => sendCelebration(message, text, gif, sentText, () => !current())} close={() => setOpen(false)} />}
  </SystemRow>;
}

export function PremiumNotice(props: Props) {
  const { message, channel, compact } = props;
  if (message.channel_id !== channel.id || message.author.id !== "1" || !message.author.bot || message.webhook_id || !hasFlag(message.flags, MessageFlags.EPHEMERAL)) return null;
  if (message.type === MessageType.GIFTING_PROMPT) return <AnniversaryNotice {...props} />;
  if (message.type !== MessageType.NITRO_NOTIFICATION || !message.content) return null;
  return <SystemRow message={message} compact={compact} timestamp={false} icon={<BellIcon size="sm" color="var(--premium-nitro-pink-light)" />}>
    <div className="nitroNotice">
      <div>
        <Text variant="body-sm/medium" color="text-strong">{message.content}</Text>
        <div className="nitroNoticeBadge"><NitroWheelIcon size="xs" /><Text variant="body-xs/medium" color="premium-nitro-pink-light">{t("BMw+7I")}</Text></div>
      </div>
      <Button size="small" icon={NitroWheelIcon} onClick={openNitroPurchase}>{t("Y2WKTl")}</Button>
    </div>
  </SystemRow>;
}
