import { useEffect, useMemo } from "react";
import type { User } from "@/discord/types";
import { t } from "@/i18n";
import { api } from "@/stores/actions/messages";
import type { UserProfile } from "@/stores/actions/misc";
import { canMessageFromProfile } from "@/stores/actions/profileReply";
import { observeMyWishlist, requestWishlist, wishlistSettings } from "@/stores/actions/wishlist";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { defineStore, touch } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { getUserExperimentBucket, useExperimentBucket } from "@/stores/experiments";
import { useGuildStore } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { useMemberStore } from "@/stores/member";
import { isBlockedOrIgnored, isFriend, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUserId, getUser } from "@/stores/user";
import { useUserSetting } from "@/stores/userSettings";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake, timestampFromId } from "@/utils/snowflake";
import type { ProfileContentSection, ProfileReadState, ProfileWidget, ProfileWishlist } from "./contentTypes";
import type { ProfileData } from "./useProfileData";

const experiments = { widgets: "2026-12-profile-widget-read-state", wishlist: "2026-10-profile-read-state" };
const emptyWidgets: ProfileWidget[] = [];
const noIds: ReadonlySet<string> = new Set();
const labels = { current_games: "zs6NsE", favorite_games: "Rpf6Ak", want_to_play_games: "I509Dl", played_games: "QTq6Pf", clips_gallery: "zY8Ghg" } as const;

export function widgetName({ data }: ProfileWidget) {
  return data.type === "application" ? getApplication(data.application_id)?.name : t(labels[data.type]);
}

export function profileWidgets(value: unknown, includeEmptyGallery = false): ProfileWidget[] {
  if (!Array.isArray(value)) return emptyWidgets;
  const result: ProfileWidget[] = [];
  for (const widget of value as ProfileWidget[]) {
    if (!snowflake(widget?.id) || !widget.data) continue;
    const { data } = widget;
    switch (data.type) {
      case "application":
        if (snowflake(data.application_id)) result.push(widget);
        break;
      case "clips_gallery":
        if (includeEmptyGallery && (data.clips == null || (Array.isArray(data.clips) && !data.clips.length))) {
          result.push({ ...widget, data: { type: data.type, clips: [] } });
        } else if (Array.isArray(data.clips)) {
          const clips = data.clips.filter((clip) => clip && typeof clip === "object" && "id" in clip && clip.id && clip.file_id &&
            !("upload_filename" in clip) && (clip.game_id == null || snowflake(clip.game_id)) &&
            (clip.title == null || typeof clip.title === "string") && (clip.video_url == null || typeof clip.video_url === "string") &&
            (clip.thumbnail_url == null || typeof clip.thumbnail_url === "string"));
          if (clips.length) result.push({ ...widget, data: { type: data.type, clips } });
        }
        break;
      case "current_games": case "favorite_games": case "played_games": case "want_to_play_games": {
        if (!Array.isArray(data.games)) break;
        const seen = new Set<string>();
        const games = data.games.filter((game) => {
          if (!snowflake(game?.game_id) || seen.has(game.game_id) || (game.comment != null && typeof game.comment !== "string") ||
            (game.tags != null && (!Array.isArray(game.tags) || game.tags.some((tag) => typeof tag !== "string")))) return false;
          seen.add(game.game_id);
          return true;
        });
        if (games.length) result.push({ ...widget, data: { type: data.type, games } });
      }
    }
  }
  return result;
}

function timestamp(value: unknown) {
  return typeof value === "string" ? Date.parse(value) : NaN;
}

export function mergeProfileReads(current: ProfileReadState | undefined, response: unknown) {
  if (!response || typeof response !== "object" || !("sections" in response)) return current;
  const { sections } = response as { sections?: Partial<Record<ProfileContentSection, { acked_at: string }>> };
  if (!sections) return current;
  const merged = { ...current };
  for (const key of ["widgets", "wishlist"] as const) {
    const time = timestamp(sections[key]?.acked_at);
    if (time > (merged[key] ?? -Infinity)) merged[key] = time;
  }
  return merged;
}

interface WishlistResource {
  id: string;
  updatedAt?: string;
  value?: ProfileWishlist;
  pending?: Promise<void>;
  failed?: boolean;
}
interface Content {
  owner: string;
  widgets: ProfileWidget[];
  wishlist?: WishlistResource;
  read?: ProfileReadState;
  acknowledgments: Partial<Record<ProfileContentSection, Promise<void>>>;
}
const useContentStore = defineStore(() => ({ v: 0, owners: new Map<string, Content>(), reads: new Map<string, ProfileReadState>() }));
const owners = () => useContentStore.getState().owners;
export const getProfileContent = (owner: string) => owners().get(owner);

export function discardProfileContent(userId?: string) {
  if (userId == null) useContentStore.setState({ owners: new Map() });
  else if (owners().delete(userId)) touch(useContentStore);
}
on(["READY", "AUTH_SESSION_CHANGE"], () => useContentStore.setState({ owners: new Map(), reads: new Map() }));

function receiveReads(owner: string, value: unknown) {
  const { reads } = useContentStore.getState();
  const next = mergeProfileReads(reads.get(owner), value);
  if (next) reads.set(owner, next);
  return next;
}

function publicList(profile: UserProfile, previous?: WishlistResource): WishlistResource | undefined {
  let settings;
  try { settings = wishlistSettings(profile); } catch { return; }
  if (settings?.visibility !== 1) return;
  const { id, updatedAt } = settings;
  return previous?.id === id && previous.updatedAt === updatedAt ? previous : { id, updatedAt };
}

function otherUser(id: string) {
  const me = getCurrentUserId();
  return !!me && me !== id && useLurkingStore.getState().connected && !isBlockedOrIgnored(id);
}

export function acceptProfileContent(profile: UserProfile) {
  const owner = profile.user.id;
  if (owner === getCurrentUserId()) return observeMyWishlist(profile);
  if (!otherUser(owner) || profile.private || profile.user.bot || !snowflake(owner)) return discardProfileContent(owner);
  const prev = getProfileContent(owner);
  const wishlist = publicList(profile, prev?.wishlist);
  const widgets = profileWidgets(profile.widgets);
  if (!widgets.length && !wishlist) return discardProfileContent(owner);
  owners().set(owner, { owner, widgets, wishlist, read: receiveReads(owner, profile.profile_read_state), acknowledgments: prev?.acknowledgments ?? {} });
  touch(useContentStore);
}

export function canViewWishlist(user: User) {
  if (!otherUser(user.id) || user.bot) return false;
  if (isFriend(user.id)) return true;
  if (user.nsfw_allowed === false) return false;
  return canMessageFromProfile(user.id);
}

function availableList(owner: string) {
  const user = getUser(owner);
  return user && canViewWishlist(user) ? getProfileContent(owner)?.wishlist : undefined;
}

export async function fetchProfileWishlist(owner: string): Promise<void> {
  const list = availableList(owner);
  if (!list || list.value) return;
  if (list.pending) return list.pending;
  if (list.failed) {
    list.failed = false;
    const content = getProfileContent(owner);
    if (content) {
      owners().set(owner, { ...content });
      touch(useContentStore);
    }
  }
  list.pending = requestWishlist(owner, list.id).then((value) => {
    if (availableList(owner) === list) list.value = value;
  }).catch(() => { list.failed = true; }).finally(() => {
    list.pending = undefined;
    const content = getProfileContent(owner);
    if (content?.wishlist === list) {
      owners().set(owner, { ...content });
      touch(useContentStore);
    }
  });
  return list.pending;
}

export function unreadWidgets(widgets: ProfileWidget[], read?: number) {
  return read == null ? emptyWidgets : widgets.filter((widget) => timestampFromId(widget.id) > read);
}
function needsRead(content: Content, section: ProfileContentSection) {
  if (!content.read) return false;
  const last = content.read[section];
  if (section === "widgets") return last != null && content.widgets.some((widget) => timestamp(widget.updated_at) > last);
  const list = availableList(content.owner);
  return !!list?.value?.wishlist_items.length && (last == null || timestamp(list.updatedAt) > last);
}

export async function acknowledgeProfileSection(owner: string, section: ProfileContentSection): Promise<void> {
  const content = getProfileContent(owner);
  if (!content || !otherUser(owner)) return;
  const bucket = getUserExperimentBucket(murmurhash3(experiments[section]));
  if ((bucket !== 0 && bucket !== 1) || !needsRead(content, section)) return;
  const pending = content.acknowledgments;
  if (pending[section]) return pending[section];
  pending[section] = api("PUT", `/users/@me/profile-read-states/${owner}`, { sections: [section] }).then((response) => {
    const latest = getProfileContent(owner);
    if (latest?.acknowledgments !== pending) return;
    owners().set(owner, { ...latest, read: receiveReads(owner, response) });
    touch(useContentStore);
  }).finally(() => { delete pending[section]; });
  return pending[section];
}

export function useProfileContent(data: ProfileData, surface: "modal" | "sidebar" | "popout") {
  const user = data.user;
  const owner = !user || user.bot || data.isSelf || data.ignored || data.failed || data.loading ||
    data.profile?.user.id !== user.id || data.profile.private ? "" : user.id;
  const content = useContentStore((s) => s.owners.get(owner));
  const widgetBucket = useExperimentBucket(experiments.widgets), listBucket = useExperimentBucket(experiments.wishlist);
  const connected = useLurkingStore((s) => s.connected);
  const visible = !!content && connected && otherUser(owner);
  const eligible = () => !!content?.wishlist && !!user && canViewWishlist(user);
  useRelationshipStore(eligible);
  useUserSetting(eligible);
  useGuildStore(eligible);
  const list = useMemberStore(eligible) && visible ? content.wishlist : undefined;
  const widgets = visible ? content.widgets : emptyWidgets;
  const widgetRead = widgetBucket === 1 ? content?.read?.widgets : undefined;
  const listRead = content?.read?.wishlist;
  const needList = list && (surface !== "popout" || ((listBucket === 0 || listBucket === 1) && listRead != null && timestamp(list.updatedAt) > listRead));
  useEffect(() => {
    if (needList && !list.value) void fetchProfileWishlist(owner);
  }, [needList, owner, list, surface]);
  const fresh = useMemo(() => unreadWidgets(widgets, widgetRead), [widgets, widgetRead]);
  const newWidgetIds = useMemo(() => fresh.length ? new Set(fresh.map((widget) => widget.id)) : noIds, [fresh]);
  const wishlist = list?.value?.wishlist_items.length ? list.value : undefined;
  const newSkuIds = useMemo(() => {
    if (!wishlist || listBucket !== 1 || listRead == null) return noIds;
    return new Set(wishlist.wishlist_items.filter((item) => timestamp(item.added_at) > listRead).map((item) => item.sku_id));
  }, [wishlist, listRead, listBucket]);
  const named = surface === "modal" ? widgets : fresh;
  useEffect(() => {
    for (const { data } of named) {
      if (data.type === "application" && !getApplication(data.application_id)) void loadApplication(data.application_id).catch(() => undefined);
    }
  }, [named]);
  return { owner, widgets, wishlist, fresh, newWidgetIds, newSkuIds, loading: needList && !list.failed && !list.value, failed: list?.failed };
}

export function useWidgetTitle(widgets: ProfileWidget[]) {
  const application = useApplications(() => widgets.find((widget) => widget.data.type === "application" && getApplication(widget.data.application_id)?.name));
  const widget = widgets.find((widget) => widget.data.type !== "application") ?? application;
  return widget ? { name: widgetName(widget), id: widget.id } : undefined;
}
