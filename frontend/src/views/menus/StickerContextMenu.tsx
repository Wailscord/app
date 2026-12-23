import type { MouseEvent } from "react";
import { ContextMenu, openContextMenu, type MenuEntry } from "@/components/common";
import type { Sticker, StickerItem } from "@/discord/types";
import { menuItems, useContributions } from "@/extensions/registry";
import { CopyIcon, IdIcon, LinkIcon, StarIcon, StarOutlineIcon } from "@/icons";
import { t } from "@/i18n";
import { openContentLink } from "@/markdown/links";
import { getGuilds, isDeveloperMode, useGuildStore, useUserSetting } from "@/stores";
import { knownSticker } from "@/stores/stickerAccess";
import { stickerAssetURL } from "@/utils";
import { toggleFavoriteSticker, usePickerSettings } from "@/views/expression/pickerSettings";
import { copyText } from "./shared";

export function useStickerMenu(sticker: StickerItem & Pick<Sticker, "guild_id" | "pack_id"> | undefined, developer: boolean): MenuEntry[] {
  const menus = useContributions((s) => s.menus);
  const known = useGuildStore(() => sticker != null && knownSticker(sticker.id) != null);
  const { favoriteStickers } = usePickerSettings(known);
  if (!sticker) return [];
  const link = stickerAssetURL(sticker, 4096, false);
  const guildId = sticker.guild_id ?? (sticker.pack_id ? undefined : getGuilds().find((g) => g.stickers?.some((s) => s.id === sticker.id))?.id);
  const items: MenuEntry[] = [];
  if (known) {
    const favorite = favoriteStickers?.stickerIds?.includes(sticker.id) ?? false;
    items.push({
      type: "item", id: favorite ? "unfavorite" : "favorite", label: t(favorite ? "XhzKyF" : "kWmiPW"),
      icon: favorite ? StarOutlineIcon : StarIcon, action: () => toggleFavoriteSticker(sticker.id, !favorite),
    });
  }
  items.push(
    { type: "item", id: "open-sticker", label: t("qAEi+C"), icon: LinkIcon, action: () => openContentLink(link) },
    { type: "item", id: "copy-sticker-link", label: t("B1ubHx"), icon: CopyIcon, action: () => copyText(link) },
    ...menuItems(menus, "sticker", { sticker, guildId }),
  );
  if (developer) items.push({ type: "item", id: "copy-sticker-id", label: t("SJ3249"), icon: IdIcon, action: () => copyText(sticker.id) });
  return items;
}

function StickerContextMenu({ sticker, onClose }: { sticker: StickerItem; onClose(): void }) {
  const developer = useUserSetting(isDeveloperMode);
  const items = useStickerMenu(sticker, developer);
  return <ContextMenu items={items} aria-label={sticker.name} onClose={onClose} />;
}

export function openStickerMenu(event: MouseEvent, sticker: StickerItem) {
  openContextMenu(event, (close) => <StickerContextMenu sticker={sticker} onClose={close} />);
}
