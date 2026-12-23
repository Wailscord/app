import { Avatar, Text, type MenuEntry } from "@/components/common";
import type { User } from "@/discord/types";
import { t } from "@/i18n";
import { sendMessage } from "@/stores/actions/messages";
import { userAvatarURL } from "@/utils/cdn";
import { displayName, userTag } from "@/utils/names";
import { planCardShare } from "@/views/chat/message/cardDelivery";
import { ShareCard } from "@/views/chat/message/ShareCard";
import { openModal } from "@/views/menus/shared";
import "./shareProfile.css";

function ShareProfile({ user, close }: { user: User; close(): void }) {
  const link = `https://discord.com/users/${user.id}`;
  return <ShareCard title={t("sFN1/M")} close={close}
    preview={<div className="shareProfile">
      <Avatar size={40} src={userAvatarURL(user)} aria-hidden />
      <div><Text variant="body-md/medium">{displayName(user)}</Text><Text variant="body-sm/medium" color="text-muted">{userTag(user)}</Text></div>
    </div>}
    plan={(rows, comment, cancelled) => planCardShare(rows, comment, () => !cancelled(), (channel, text, nonce) =>
      sendMessage(channel.id, text ? `${link}\n\n${text}` : link, { nonce, optimistic: false }))} />;
}

export const shareProfileEntry = (user: User): MenuEntry =>
  ({ type: "item", id: "share-profile", label: t("sFN1/M"), action: () => openModal((close) => <ShareProfile user={user} close={close} />) });
