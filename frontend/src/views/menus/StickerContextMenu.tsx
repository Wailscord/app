import type { MouseEvent } from "react";
import { ContextMenu, openContextMenu, type MenuEntry } from "@/components/common";
import type { Sticker, StickerItem } from "@/discord/types";
import { menuItems, useContributions } from "@/extensions/registry";
import { IdIcon, LinkExternalSmallIcon, LinkIcon, StarIcon, StarOutlineIcon } from "@/icons";
import { t } from "@/i18n";
import { openContentLink } from "@/markdown/links";
import { getGuilds, isDeveloperMode, useGuildStore, useUserSetting } from "@/stores";
import { knownSticker } from "@/stores/stickerAccess";
import { stickerAssetURL } from "@/utils";
import { sheetIcon } from "@/views/chat/message/popouts";
import { toggleFavoriteSticker, usePickerSettings } from "@/views/expression/pickerSettings";
import { copyText } from "./shared";

type MenuSticker = StickerItem & Pick<Sticker, "guild_id" | "pack_id">;

function useFavoriteEntry(sticker: MenuSticker | undefined): MenuEntry[] {
  const known = useGuildStore(() => sticker != null && knownSticker(sticker.id) != null);
  const { favoriteStickers } = usePickerSettings(known);
  if (!sticker || !known) return [];
  const favorite = favoriteStickers?.stickerIds?.includes(sticker.id) ?? false;
  return [{
    type: "item", id: favorite ? "unfavorite" : "favorite", label: t(favorite ? "XhzKyF" : "kWmiPW"),
    icon: sheetIcon(favorite ? StarOutlineIcon : StarIcon), action: () => toggleFavoriteSticker(sticker.id, !favorite),
  }];
}

function useExtensionEntries(sticker: MenuSticker | undefined): MenuEntry[] {
  const menus = useContributions((s) => s.menus);
  if (!sticker) return [];
  const guildId = sticker.guild_id ?? (sticker.pack_id ? undefined : getGuilds().find((g) => g.stickers?.some((s) => s.id === sticker.id))?.id);
  return menuItems(menus, "sticker", { sticker, guildId });
}

const copyIdEntry = (id: string): MenuEntry => ({ type: "item", id: "copy-sticker-id", label: t("SJ3249"), icon: IdIcon, action: () => copyText(id) });
const copyLinkEntry = (link: string): MenuEntry => ({ type: "item", id: "copy-sticker-link", label: t("B1ubHx"), icon: LinkIcon, action: () => copyText(link) });

export function useStickerMenu(sticker: MenuSticker | undefined, developer: boolean): MenuEntry[] {
  const favorite = useFavoriteEntry(sticker), extra = useExtensionEntries(sticker);
  if (!sticker) return [];
  if (developer) return [...favorite, ...extra];
  const link = stickerAssetURL(sticker, 4096, false);
  return [...favorite,
    { type: "item", id: "open-sticker", label: t("qAEi+C"), icon: LinkExternalSmallIcon, action: () => openContentLink(link) },
    copyLinkEntry(link), ...extra];
}

function StickerContextMenu({ sticker, onClose }: { sticker: StickerItem; onClose(): void }) {
  const developer = useUserSetting(isDeveloperMode);
  const favorite = useFavoriteEntry(sticker), extra = useExtensionEntries(sticker);
  const items = [...favorite, ...developer ? [copyIdEntry(sticker.id), copyLinkEntry(stickerAssetURL(sticker, 4096, false))] : [], ...extra];
  return <ContextMenu items={items} aria-label={t("XoasSC")} onClose={onClose} />;
}

export function openStickerMenu(event: MouseEvent, sticker: StickerItem) {
  openContextMenu(event, (close) => <StickerContextMenu sticker={sticker} onClose={close} />);
}
