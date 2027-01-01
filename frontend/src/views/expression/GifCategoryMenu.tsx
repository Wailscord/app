import { useEffect, useMemo, type MouseEvent } from "react";
import { ContextMenu, Text, openContextMenu, type MenuEntry } from "@/components/common";
import { t } from "@/i18n";
import { LinkIcon, StarIcon } from "@/icons";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { copyText, openModal } from "@/views/menus/shared";
import { sheetIcon } from "@/views/chat/message/popouts";
import { GifCategoryEditor, GifCategoryManager } from "./GifCategoryDialogs";
import { gifCategoriesEnabled, maxGifCategories, sortedGifCategories, useGifCategoriesEnabled, type FavoriteGifEdit } from "./gifCategories";
import { favoriteGifKey, type Gif, type GifFavorites, type SavedGifCategory } from "./gifs";
import { editFavoriteGifs, usePickerSettings } from "./pickerSettings";
import "./gifCategoryMenu.css";

type Dialog = { kind: "manage" } | { kind: "create"; gif?: Gif; url?: string } | { kind: "rename"; category: SavedGifCategory };
interface OverlayProps {
  target: { kind: "menu"; gif: Gif } | Dialog;
  current: () => boolean;
  onClose: () => void;
}

function gifSession() {
  const { currentUserId, authSession } = useUserStore.getState();
  const { generation } = useLurkingStore.getState();
  return () => {
    const user = useUserStore.getState();
    return user.currentUserId === currentUserId && user.authSession === authSession && useLurkingStore.getState().generation === generation;
  };
}

function openDialog(current: () => boolean, target: Dialog) {
  if (!current() || !gifCategoriesEnabled()) return;
  openModal((close) => <GifOverlay target={target} current={current} onClose={close} />);
}

export function ManageGifCategories() {
  const current = gifSession();
  return (
    <button type="button" className="gifManageCategories wc-focus-ring" data-mana-component="text-button" onClick={(event) => {
      event.currentTarget.focus();
      openDialog(current, { kind: "manage" });
    }}>
      <Text tag="span" variant="body-sm/medium" color="none" lineClamp={1}>{t("qSVpwd")}</Text>
    </button>
  );
}

export function openGifMenu(event: MouseEvent, gif: Gif): void {
  const current = gifSession();
  openContextMenu(event, (close) => <GifOverlay target={{ kind: "menu", gif }} current={current} onClose={close} />);
}

function GifOverlay({ target, current, onClose }: OverlayProps) {
  const account = useUserStore(current);
  const session = useLurkingStore(current);
  const enabled = useGifCategoriesEnabled();
  const active = account && session && (enabled || target.kind === "menu");
  const { favoriteGifs } = usePickerSettings(active && enabled);
  const categories = useMemo(() => sortedGifCategories(favoriteGifs ?? {}), [favoriteGifs]);
  useEffect(() => { if (!active) onClose(); }, [active, onClose]);
  if (!active) return null;

  const edit = (change: FavoriteGifEdit) => {
    if (current() && gifCategoriesEnabled()) editFavoriteGifs(change, current);
  };
  const full = categories.length >= maxGifCategories;
  if (target.kind === "manage") {
    return <GifCategoryManager categories={categories} edit={edit} onClose={onClose}
      onEdit={(category) => openDialog(current, category ? { kind: "rename", category } : { kind: "create" })} />;
  }
  if (target.kind !== "menu") {
    const category = target.kind === "rename" ? target.category : undefined;
    return <GifCategoryEditor category={category} full={full} onClose={onClose} onSave={(name) => {
      edit(target.kind === "rename" ? { kind: "rename", id: target.category.id, name } : { ...target, name });
      onClose();
    }} />;
  }

  const { gif } = target;
  const items: MenuEntry[] = [{ type: "item", id: "gif-picker-copy-link", label: t("WqhZss"), icon: LinkIcon,
    action: () => { if (current()) copyText(gif.url, t("+5kSoW")); },
  }];
  if (enabled) items.push(favoriteItem(gif, favoriteGifs ?? {}, categories, current));
  return <ContextMenu className="gifPickerMenu" onClose={onClose} aria-label={t("XoasSC")} items={items} />;
}

function favoriteItem(gif: Gif, favorites: GifFavorites, categories: SavedGifCategory[], current: () => boolean): MenuEntry {
  const url = favoriteGifKey(gif.url, favorites);
  const saved = favorites.gifs?.[url];
  const edit = (change: FavoriteGifEdit) => {
    if (current() && gifCategoriesEnabled()) editFavoriteGifs(change, current);
  };
  const create: MenuEntry = { type: "group", items: [{ type: "item",
    id: saved ? "favorite-gif-add-to-new-category" : "favorite-gif-new-category", label: t("QPvddI"),
    disabled: categories.length >= maxGifCategories,
    action: () => openDialog(current, saved ? { kind: "create", url } : { kind: "create", gif }),
  }] };
  if (saved) return {
    type: "item", id: "favorite-gif-add-to-category", label: t("bUJQNG"),
    children: [{ type: "group", items: categories.map(({ id, name }) => {
      const checked = saved.categoryIds?.includes(id) ?? false;
      return { type: "checkbox", id: `favorite-gif-category-${id}`, label: name, checked,
        action: () => edit({ kind: "membership", url, id, checked: !checked }) };
    }) }, create],
  };
  const add = (categoryId?: string) => edit({ kind: "add", gif, categoryId });
  return {
    type: "item", id: "favorite-gif", label: t("nIH0v8"), icon: sheetIcon(StarIcon), action: () => add(),
    children: categories.length ? [
      { type: "group", items: [{ type: "item", id: "favorite-gif-uncategorized", label: t("GSfOoo"), action: () => add() }] },
      { type: "group", items: categories.map(({ id, name }) => ({ type: "item", id: `favorite-gif-${id}`, label: name, action: () => add(id) })) },
      create,
    ] : undefined,
  };
}

export function useGifCategoryItem(gif: Gif | undefined, valid: () => boolean) {
  const enabled = useGifCategoriesEnabled();
  const { favoriteGifs = {} } = usePickerSettings(enabled && !!gif);
  if (!enabled || !gif) return null;
  const session = gifSession();
  return favoriteItem(gif, favoriteGifs, sortedGifCategories(favoriteGifs), () => session() && valid());
}
