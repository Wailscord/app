import { useEffect, useState } from "react";
import { Button, Text } from "@/components/common";
import { t } from "@/i18n";
import { FriendsIcon, GiftIcon, GifIcon } from "@/icons";
import { AppService } from "@/platform/native";
import { openPrivateChannel } from "@/stores/actions";
import { useDataConsents } from "@/stores/actions/consent";
import { getChannel } from "@/stores/channel";
import { useLurkingStore } from "@/stores/lurking";
import { useUserSetting } from "@/stores/userSettings";
import { getCurrentUserId } from "@/stores/user";
import { openGift } from "@/views/composer/Creation";
import { Celebration } from "@/views/chat/message/system/PremiumNotice";
import { anniversaryEnabled, anniversaryYears, celebrate } from "@/views/chat/message/system/anniversary";
import { openModal } from "@/views/menus/shared";
import { hidePersonalInformation, useStreamerMode } from "../settings/streamerMode";
import type { FriendRow } from "./filter";
import { ActionButton, run } from "./RowActions";

export function useFriendAnniversaries(rows: readonly Pick<FriendRow, "user" | "relationship">[], open: boolean) {
  const consented = useDataConsents((s) => s.values?.personalization === true && !s.saving);
  const enabled = useUserSetting(anniversaryEnabled);
  const hidden = useStreamerMode(hidePersonalInformation);
  const { connected, sessionId } = useLurkingStore();
  const [close, setClose] = useState<{ session: string; ids: Set<string> }>();
  const now = new Date();
  const years = new Map<string, number>();
  if (open && consented && enabled && !hidden && connected) {
    for (const { user, relationship } of rows) {
      const count = relationship.type === 1 ? anniversaryYears(relationship.since, now) : 0;
      if (count) years.set(user.id, count);
    }
  }
  const candidates = [...years.keys()].sort().join(",");
  useEffect(() => {
    const account = getCurrentUserId();
    if (!account || !candidates) return;
    let mounted = true;
    const ids = candidates.split(",");
    void Promise.all(ids.map((id) => AppService.hasDMAffinity(account, sessionId, id).catch(() => false))).then((known) => {
      if (mounted) setClose({ session: sessionId, ids: new Set(ids.filter((_, i) => known[i])) });
    });
    return () => { mounted = false; };
  }, [candidates, sessionId]);
  for (const id of years.keys()) if (close?.session !== sessionId || !close.ids.has(id)) years.delete(id);
  return years;
}

export function AnniversaryYears({ years }: { years: number }) {
  return <div className="fp-anniversary"><FriendsIcon size="xxs" color="currentColor" /><Text variant="body-xs/normal" color="text-subtle">{t("S3fdq7", { numberOfYears: years })}</Text></div>;
}

async function conversation(userId: string) {
  return getChannel(await openPrivateChannel(userId, false, "Friends"));
}

export function AnniversaryActions({ userId }: { userId: string }) {
  const sendGif = () => openModal((close) => <Celebration close={close} send={async (text, gif, sentText, current) => {
    const channel = await conversation(userId);
    return !!channel && celebrate(channel.id, text, gif, sentText, () => current() && getChannel(channel.id) === channel);
  }} />);
  const gift = async () => {
    const channel = await conversation(userId);
    if (channel) openGift(channel);
  };
  return <>
    <ActionButton label={t("I61IsE")} onClick={sendGif}><GifIcon size="refresh_sm" color="currentColor" /></ActionButton>
    <Button size="small" icon={GiftIcon} onClick={() => run(gift())}>{t("PEjaCx")}</Button>
  </>;
}
