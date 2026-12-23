import { useEffect, useState } from "react";
import { Button } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { useRoute } from "@/router";
import { discordInboxId, useChannelStore } from "@/stores/channel";
import { useLurkingStore } from "@/stores/lurking";
import { useSelectedChannelId } from "@/stores/selected";
import { useUserStore } from "@/stores/user";
import { acknowledgeUrgentInbox, hasUrgentMessages, openUrgentInbox } from "./urgentInbox";

const image = "https://cdn.discordapp.com/assets/content/88cde2b0ab4c8015cee8fdb8732b85b01df4fc78a75b3aa5e621539ea94b1803.svg";

export function UrgentMessage() {
  const owner = useUserStore((s) => s.currentUserId && hasUrgentMessages(s.users.get(s.currentUserId)) ? s.currentUserId : null);
  const auth = useUserStore((s) => s.authSession);
  const generation = useLurkingStore((s) => s.connected ? s.generation : null);
  if (!owner || !auth || generation == null) return null;
  return <Alert key={`${owner}:${generation}`} owner={owner} auth={auth} generation={generation} />;
}

function Alert({ owner, auth, generation }: { owner: string; auth: { hash: string }; generation: number }) {
  const channel = useChannelStore(discordInboxId);
  const selected = useSelectedChannelId();
  const route = useRoute();
  const opened = channel && selected === channel && route.name === "channel" && route.guildId === null && route.channelId === channel;
  const [dismissed, dismiss] = useState<typeof auth>();
  useEffect(() => {
    if (!opened || !channel) return;
    dismiss(auth);
    void acknowledgeUrgentInbox({ owner, auth, generation, channel }).catch(() => {
      if (useUserStore.getState().authSession === auth && useLurkingStore.getState().generation === generation) {
        showToast(t("TDRvqs"), { kind: "error" });
      }
    });
  }, [auth, owner, generation, channel, opened]);
  if (opened || dismissed === auth) return null;
  return <IllustratedModal title={t("bAhz9l")} subtitle={t("7KjxW3")} graphic={proxied(image)} className="urgentMessage"
    dismissable={false} onClose={() => dismiss(auth)} footer={<Button fullWidth onClick={() => {
      if (channel) openUrgentInbox({ owner, auth, generation, channel });
      dismiss(auth);
    }}>{t("BddRzS")}</Button>} />;
}
