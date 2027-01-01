import { Button, Modal, Text } from "@/components/common";
import type { Channel, Message } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { ShieldIcon } from "@/icons";
import { getChannel, useChannel } from "@/stores/channel";
import { on } from "@/stores/dispatcher";
import { getSelectedChannelId } from "@/stores/selected";
import { openModal } from "@/views/menus/shared";
import { MessagePreview } from "./MessagePreview";

interface Removal { message?: Message; thread?: Channel; notice: string }

function RemovalNotice({ removal: { message, thread, notice }, close }: { removal: Removal; close(): void }) {
  const channel = useChannel(message?.channel_id) ?? thread;
  return <Modal size="small" title={t(thread ? "8czF24" : "StrErG")} subtitle={thread?.name} onClose={close}
    footer={<Button autoFocus onClick={close}>{t("BddRzS")}</Button>}>
    {message && channel ? <div inert><MessagePreview message={message} channel={channel} cozy /></div> : <Text variant="body-md/normal">{notice}</Text>}
  </Modal>;
}

on<Removal>("AUTO_MODERATION_CONTENT_DELETED", (removal) => {
  const { message, thread } = removal;
  if (thread || !message) return void openModal((close) => <RemovalNotice removal={removal} close={close} />);
  if (message.channel_id === getSelectedChannelId()) return;
  const name = getChannel(message.channel_id)?.name;
  if (name) showToast(t("9U3Wb3", { channel: `#${name}` }), { kind: "error" }, ShieldIcon);
});
