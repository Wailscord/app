import type { MenuEntry } from "@/components/common";
import type { Channel, User } from "@/discord/types";
import { BrowserIcon, CircleInformationIcon, IdIcon, LinkIcon, StarIcon, StarOutlineIcon } from "@/icons";
import { t } from "@/i18n";
import { openContentLink } from "@/markdown/links";
import { useUsablePacks } from "@/stores/emojiPacks";
import { getMember, useGuild, useUser, type ClientMessage } from "@/stores";
import { useFetchedUser } from "@/stores/actions/people";
import { displayAvatarURL, guildIconURL } from "@/utils";
import { copyText } from "@/views/menus/shared";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import { customEmojiById, favoriteKey, favoriteKeys, unicodeByFirstName } from "@/views/expression/emojiData";
import { toggleFavoriteEmoji, usePickerSettings } from "@/views/expression/pickerSettings";
import { sheetIcon } from "./popouts";

export interface MessageEmoji { id?: string; name?: string; animated: boolean }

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
    iconLeft: menuImage(displayAvatarURL(user, getMember(guildId, user.id), guildId, false, 32)),
  });
  const children: MenuEntry[] = [];
  const installed = t("ShLXXB", { application: message.author.username });
  if (guild) {
    const icon = guildIconURL(guild, 32);
    children.push({ type: "item", id: "integration-owner", disabled: true, label: guild.name, subtext: installed, iconLeft: icon ? menuImage(icon) : undefined });
  } else if (installer) children.push(person("integration-owner", installer, installed));
  const user = known ?? metadata.user;
  if (user?.username) children.push(person("interaction-user", user as User, t("04gxNg")));
  return { type: "item", id: "view-interaction-info", label: t("Rjezbz"), icon: sheetIcon(CircleInformationIcon), children };
}

const detailLabels = {
  emoji: { id: "Ap2oVy", copy: "cIoudn", open: "gDAM2n" },
  sticker: { id: "SJ3249", copy: "B1ubHx", open: "qAEi+C" },
} as const;

export function itemDetails(copyMessage: MenuEntry, kind: keyof typeof detailLabels, id: string, link: string): MenuEntry {
  const labels = detailLabels[kind];
  return { type: "item", id: "message-details", label: t("IqqJNI"), icon: sheetIcon(CircleInformationIcon), children: [
    copyMessage.type === "item" ? { ...copyMessage, icon: sheetIcon(copyMessage.icon) } : copyMessage,
    { type: "item", id: "copy-item-id", label: t(labels.id), icon: sheetIcon(IdIcon), action: () => copyText(id) },
    { type: "item", id: "copy-image-link", label: t(labels.copy), icon: sheetIcon(LinkIcon), action: () => copyText(link) },
    { type: "item", id: "open-image-link", label: t(labels.open), icon: sheetIcon(BrowserIcon), action: () => openContentLink(link) },
  ] };
}

export function useFavoriteEmojiItem(emoji: MessageEmoji | undefined): MenuEntry | null {
  const packs = useUsablePacks();
  const { favoriteEmojis } = usePickerSettings(emoji != null);
  const known = emoji?.id ? customEmojiById(packs).get(emoji.id) : emoji?.name ? unicodeByFirstName(emoji.name) : undefined;
  if (!known) return null;
  const favorite = favoriteKeys(favoriteEmojis?.emojis ?? []).has(favoriteKey(known));
  return { type: "item", id: favorite ? "unfavorite" : "favorite", label: t(favorite ? "Ay49KA" : "nNsr67"),
    icon: sheetIcon(favorite ? StarOutlineIcon : StarIcon), action: () => toggleFavoriteEmoji(known) };
}
