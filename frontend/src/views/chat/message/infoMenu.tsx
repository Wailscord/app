import type { MenuEntry } from "@/components/common";
import type { Channel, User } from "@/discord/types";
import { CircleInformationIcon, IdIcon, LinkIcon } from "@/icons";
import { t } from "@/i18n";
import { openContentLink } from "@/markdown/links";
import { getMember, useGuild, useUser, type ClientMessage } from "@/stores";
import { useFetchedUser } from "@/stores/actions/people";
import { displayAvatarURL, emojiURL, guildIconURL } from "@/utils";
import { copyText } from "@/views/menus/shared";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";

const OWNER_GUILD = "0", OWNER_USER = "1";

function menuImage(src: string) {
  return () => <img className="menuReactionIcon messageInteractionIcon" src={src} alt="" />;
}

export function useInteractionInfo(message: ClientMessage, channel: Channel): MenuEntry | null {
  const metadata = message.interaction_metadata;
  const owners = metadata?.authorizing_integration_owners;
  const guild = useGuild(owners?.[OWNER_GUILD]);
  const installer = useFetchedUser(guild ? undefined : owners?.[OWNER_USER]);
  const known = useUser(metadata?.user?.id);
  if (!metadata) return null;
  const guildId = channel.guild_id ?? undefined;
  const person = (id: string, user: User, subtext: string): MenuEntry => ({
    type: "item", id, label: user.username, subtext, action: () => openUserProfileModal(user.id, guildId),
    icon: menuImage(displayAvatarURL(user, getMember(guildId, user.id), guildId, false, 32)),
  });
  const children: MenuEntry[] = [];
  const installed = t("ShLXXB", { application: message.author.username });
  if (guild) {
    const icon = guildIconURL(guild, 32);
    children.push({ type: "item", id: "integration-owner", disabled: true, label: guild.name, subtext: installed, icon: icon ? menuImage(icon) : undefined });
  } else if (installer) children.push(person("integration-owner", installer, installed));
  const user = known ?? metadata.user;
  if (user?.username) children.push(person("interaction-user", user as User, t("04gxNg")));
  return { type: "item", id: "view-interaction-info", label: t("Rjezbz"), icon: CircleInformationIcon, children };
}

export function emojiDetails(copyMessage: MenuEntry, emoji: { id: string; animated: boolean }): MenuEntry {
  const link = emojiURL(emoji.id, emoji.animated, 128);
  return { type: "item", id: "message-details", label: t("IqqJNI"), icon: CircleInformationIcon, children: [
    copyMessage,
    { type: "item", id: "copy-item-id", label: t("Ap2oVy"), icon: IdIcon, action: () => copyText(emoji.id) },
    { type: "item", id: "copy-image-link", label: t("cIoudn"), icon: LinkIcon, action: () => copyText(link) },
    { type: "item", id: "open-image-link", label: t("gDAM2n"), icon: LinkIcon, action: () => openContentLink(link) },
  ] };
}
