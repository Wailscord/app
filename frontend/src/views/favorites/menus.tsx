import { ContextMenu, type MenuEntry } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { EyeSlashIcon, FolderPlusIcon, PlusMediumIcon, StarIcon, ThreadIcon, TrashIcon } from "@/icons";
import { channelPath, isFavoritesRoute, navigate, useRoute } from "@/router";
import { getGuild, isDeveloperMode, isPrivateChannel, useUserSetting } from "@/stores";
import { bulkAck } from "@/stores/actions/channels";
import { moveFavorites, removeFavorite } from "@/stores/actions/favorites";
import { favoriteCategories, favoriteLimit, getFavorites, useFavorites } from "@/stores/favorites";
import { favoriteMoves, favoritePeers, getFavoriteGroups } from "@/stores/favoritesSidebar";
import { canTrackUnreads, getMentionCount, hasUnread, useReadStateStore } from "@/stores/readState";
import { report } from "@/views/menus/notifications";
import { copyText } from "@/views/menus/shared";
import { addToFavorites, clearFavorites, saveFavorite, showFavoriteLimit, toggleFavoritesServer } from "./actions";
import { confirmRemoveCategory, openFavoriteCategory, openFavoriteName, openFavoritePicker, openFavoriteThreads } from "./dialogs";

const group = (...items: MenuEntry[]): MenuEntry => ({ type: "group", items });

export function FavoritesMenu({ inline, onClose }: { inline?: boolean; onClose: () => void }) {
  const developer = useUserSetting(isDeveloperMode);
  return <ContextMenu inline={inline} onClose={onClose} aria-label={t("HpQykc")} items={[
    group({ type: "item", id: "favorites-thread-settings", label: t("hklnjs"), icon: ThreadIcon, action: openFavoriteThreads }),
    group({ type: "item", id: "hide-favorites", label: t("8FO0y9"), subtext: t("FaHxWl"), color: "danger", icon: EyeSlashIcon, action: () => toggleFavoritesServer(false) }),
    ...developer ? [group({ type: "item", id: "reset-favorites", label: t("YkET6R"), subtext: t("ZzcwNk"), color: "danger", icon: TrashIcon, action: clearFavorites })] : [],
  ]} />;
}

export function FavoritesAddMenu({ inline, onClose }: { inline?: boolean; onClose: () => void }) {
  function add() {
    const { full, limit, canUpsell } = favoriteLimit();
    if (full && canUpsell) showFavoriteLimit({ limit, canUpsell });
    else openFavoritePicker();
  }
  return <ContextMenu inline={inline} onClose={onClose} aria-label={t("liqwPJ")} items={[
    group({ type: "item", id: "add-to-favorites", label: t("G9fGlP"), icon: PlusMediumIcon, action: add }),
    group({ type: "item", id: "create-favorites-category", label: t("ISN+NM"), icon: FolderPlusIcon, action: openFavoriteCategory }),
  ]} />;
}

const place = (id: string, parentId: string | null, first?: boolean) => saveFavorite(moveFavorites(favoriteMoves(id, { parentId, first })));

export function moveFavoriteEntry(id: string): MenuEntry[] {
  const favorite = getFavorites()[id];
  if (!favorite) return [];
  const { category } = favorite;
  const categories = category ? [] : favoriteCategories();
  const parentId = categories.some((entry) => entry.id === favorite.parentId) ? favorite.parentId : null;
  const peers = favoritePeers(id, parentId);
  const children: MenuEntry[] = [];
  if (categories.length) children.push(group({ type: "item", id: "move-to-category", label: t("RZY2fr"), children: [
    group({ type: "item", id: "null", label: t("uIzfCE"), disabled: parentId === null, action: () => place(id, null) }),
    group(...categories.map((entry): MenuEntry => ({
      type: "item", id: entry.id, label: entry.nickname ?? "", disabled: entry.id === parentId, action: () => place(id, entry.id),
    }))),
  ] }));
  if (peers.length > 1) {
    const root = category || !parentId;
    children.push(group(
      { type: "item", id: "move-to-first", label: t(root ? "IMqgs9" : "Q9TKt6"), disabled: peers[0].id === id, action: () => place(id, parentId, true) },
      { type: "item", id: "move-to-last", label: t(root ? "8fQe3x" : "/Pkxmw"), disabled: peers.at(-1)?.id === id, action: () => place(id, parentId) },
    ));
  }
  return children.length ? [{ type: "item", id: "move-to", label: t("A95Fzm"), children }] : [];
}

export function useFavoriteEntries(channel: Channel | undefined) {
  const favorites = useFavorites();
  const inside = isFavoritesRoute(useRoute());
  const entry = channel && favorites[channel.id];
  const guild = getGuild(channel?.guild_id);
  const none = { inside, add: [], remove: [], list: [] } satisfies Record<string, MenuEntry[] | boolean>;
  if (!channel || channel.type === ChannelType.GUILD_CATEGORY) return none;
  const remove: MenuEntry[] = entry ? [{ type: "item", id: "favorite-channel", label: t("TN4nAX"), color: "danger", action: () => saveFavorite(removeFavorite(channel.id)) }] : [];
  const list: MenuEntry[] = inside && entry ? [
    ...guild ? [{ type: "item" as const, id: "go-to-original-guild", label: t("3KruG3"), action: () => navigate(channelPath(guild.id, channel.id), { exact: true }) }] : [],
    ...moveFavoriteEntry(channel.id),
    { type: "item", id: "set-channel-nickname", label: t("dilOF6"), action: () => openFavoriteName(channel.id) },
  ] : [];
  if (entry || !isPrivateChannel(channel) && (!guild || guild.joined_at === null)) return { inside, add: [], remove, list };
  const put = (parentId: string | null) => addToFavorites([channel.id], { parentId });
  const categories = favoriteCategories(favorites);
  const add: MenuEntry[] = [{
    type: "item", id: "favorite-channel", label: t("G9fGlP"), iconLeft: StarIcon, action: () => put(null),
    children: categories.length ? [
      group({ type: "item", id: "favorite-null", label: t("CgmkFJ"), action: () => put(null) }),
      group(...categories.map((category): MenuEntry => ({ type: "item", id: `favorite-${category.id}`, label: category.nickname ?? "", action: () => put(category.id) }))),
    ] : undefined,
  }];
  return { inside, add, remove, list };
}

function unreadIn(categoryId: string) {
  const rows = getFavoriteGroups().find(({ category }) => category?.id === categoryId)?.rows ?? [];
  return rows.map(({ channel }) => channel.id).filter((id) => canTrackUnreads(id) && (hasUnread(id) || getMentionCount(id) > 0));
}

export function FavoriteCategoryMenu({ id, onClose }: { id: string; onClose: () => void }) {
  const developer = useUserSetting(isDeveloperMode);
  useFavorites();
  const unread = useReadStateStore(() => unreadIn(id).length > 0);
  const move = moveFavoriteEntry(id);
  return <ContextMenu onClose={onClose} aria-label={t("Xm41aV")} items={[
    group({ type: "item", id: "mark-channel-read", label: t("e6RscS"), disabled: !unread, action: () => report(bulkAck(unreadIn(id))) }),
    group(
      { type: "item", id: "add-channel-to-category", label: t("1QJmIL"), icon: PlusMediumIcon, action: () => openFavoritePicker(id) },
      { type: "item", id: "set-channel-nickname", label: t("xXYKiP"), action: () => openFavoriteName(id) },
    ),
    ...move.length ? [group(...move)] : [],
    group({ type: "item", id: "delete-channel", label: t("Jg0R7Q"), subtext: t("+mNKM9"), color: "danger", action: () => confirmRemoveCategory(id) }),
    ...developer ? [group({ type: "item", id: "copy-channel-id", label: t("2visC6"), action: () => copyText(id) })] : [],
  ]} />;
}
