import type { HTMLAttributes, MouseEvent } from "react";
import { ContextMenu, cx, openContextMenu, Tooltip, type MenuEntry } from "@/components/common";
import { WindowImage } from "@/components/common/WindowImage";
import type { EmojiContext } from "@/extensions/api";
import { useExtensionMenuItems } from "@/extensions/Slot";
import { IdIcon, LinkIcon, LockIcon, StarIcon, StarOutlineIcon } from "@/icons";
import { t } from "@/i18n";
import { emojiImageURL } from "@/markdown";
import { getGuild } from "@/stores";
import { isDeveloperMode } from "@/stores/userSettings";
import { emojiURL } from "@/utils";
import { sheetIcon } from "@/views/chat/message/popouts";
import { copyText } from "@/views/menus/shared";
import { emojiName, type PickerEmoji } from "./emojiData";

function copyEntries(emoji: PickerEmoji): MenuEntry[] {
  if (!isDeveloperMode()) return [];
  if (emoji.type === "unicode") return [{ type: "item", id: "copy", label: t("ad58UB"), action: () => copyText(emoji.surrogates) }];
  const { id, name, animated } = emoji;
  return [
    { type: "item", id: "devmode-copy-id", label: t("Ap2oVy"), icon: IdIcon,
      action: (event) => copyText(event?.shiftKey ? `<${animated ? "a" : ""}:${name}:${id}>` : id) },
    { type: "item", id: "copy-image-link", label: t("cIoudn"), icon: LinkIcon, action: () => copyText(emojiURL(id, animated, 48)) },
  ];
}

function EmojiMenu({ context, entries, onClose }: { context: EmojiContext; entries: MenuEntry[]; onClose(): void }) {
  const items = useExtensionMenuItems("emoji", context);
  return <ContextMenu onClose={onClose} aria-label={t("XoasSC")} items={items.length ? [...entries, { type: "separator" }, ...items] : entries} />;
}

export interface EmojiCellProps {
  id: string;
  emoji: PickerEmoji;
  locked: boolean;
  lockShown?: boolean;
  favorite: boolean;
  inspected: boolean;
  onSelect(event: MouseEvent): void;
  onInspect(): void;
  onFavorite(): void;
  hint?: boolean;
  pulse?: boolean;
  drag?: "carried" | "held" | "shaking";
  attributes?: HTMLAttributes<HTMLElement>;
}

export function EmojiCell({ id, emoji, locked, lockShown = locked, favorite, inspected, onSelect, onInspect, onFavorite, hint, pulse, drag, attributes }: EmojiCellProps) {
  const src = emoji.type === "custom" ? emojiURL(emoji.id, emoji.animated, 48) : emojiImageURL(emoji.surrogates);
  const guild = emoji.type === "custom" ? getGuild(emoji.guildId) : undefined;
  const names = guild ? t("nXv4/B", { names: emojiName(emoji), guildName: guild.name }) : emojiName(emoji);
  const cell = (
    <button
      type="button"
      id={id}
      tabIndex={-1}
      className={cx("emojiItem", inspected && "emojiItemSelected", pulse && "showPulse")}
      data-drag={drag}
      aria-label={favorite ? t("9FI9Z0", { names }) : names}
      aria-disabled={locked}
      onMouseMove={onInspect}
      onFocus={onInspect}
      onClick={onSelect}
      onContextMenu={(event) => openContextMenu(event, (close) => {
        const action: MenuEntry = {
          type: "item", id: favorite ? "unfavorite" : "favorite", label: t(favorite ? "Ay49KA" : "nNsr67"),
          icon: sheetIcon(favorite ? StarOutlineIcon : StarIcon), disabled: locked && !favorite, action: onFavorite,
        };
        const entries = [action, ...copyEntries(emoji)];
        if (emoji.type === "custom") {
          const source = getGuild(emoji.guildId)?.emojis.find((e) => e.id === emoji.id);
          if (source) return <EmojiMenu context={{ emoji: source, guildId: emoji.guildId }} entries={entries} onClose={close} />;
          return <ContextMenu onClose={close} aria-label={t("XoasSC")} items={entries} />;
        }
        return <EmojiMenu context={{ emoji: { id: null, name: emoji.surrogates } }} entries={entries} onClose={close} />;
      })}
    >
      <WindowImage className={cx("emojiSpriteImage", lockShown && "lockedEmoji")} src={src} alt={emojiName(emoji)} loading="lazy" draggable={false} />
      {lockShown && <span className="emojiLockIconContainer"><LockIcon size="xs" color="currentColor" className="emojiLockIcon" /></span>}
    </button>
  );
  return <li {...attributes} role="gridcell" aria-selected={inspected}>
    {hint ? <Tooltip text={t("glqNsf", { key: "Opt" })} delay={200}>{cell}</Tooltip> : cell}
  </li>;
}
