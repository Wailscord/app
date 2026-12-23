import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { announce } from "@/components/common/announce";
import type { GameRecord } from "@/discord/games";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { api } from "@/stores/actions/messages";
import type { UserProfile } from "@/stores/actions/misc";
import { touch } from "@/stores/core";
import { useLurkingStore } from "@/stores/lurking";
import { getCurrentUser, getCurrentUserId } from "@/stores/user";
import { openAlert } from "@/views/menus/alert";
import { addToRotation, boardChanged, boardKey, boardSubmission, canSaveBoard, readBoard, settleBoardUpload, withoutUploads } from "./boardDraft";
import type { BoardClipUpload, ProfileWidget } from "./contentTypes";
import { useProfileStore } from "./profileStore";

const saving = new WeakSet<object>();
const empty: ProfileWidget[] = [];

function currentBoard(profile: UserProfile, generation: number) {
  const session = useLurkingStore.getState();
  if (!session.connected || generation !== session.generation || getCurrentUserId() !== profile.user.id) return false;
  for (const entry of useProfileStore.getState().profiles.values()) {
    if (entry.profile === profile && !entry.refreshing && !entry.failed) return true;
  }
  return false;
}

function clipsAllowed() {
  return !!useLurkingStore.getState().sessionId && getCurrentUser()?.premium_type === 2;
}

function ownsSavedClips(saved: ProfileWidget[], draft: ProfileWidget[]) {
  const gallery = draft.find(({ data }) => data.type === "clips_gallery")?.data;
  if (gallery?.type !== "clips_gallery") return true;
  const before = saved.find(({ data }) => data.type === "clips_gallery")?.data;
  return gallery.clips.every((clip) => !("id" in clip) || (before?.type === "clips_gallery" &&
    before.clips.some((row) => "id" in row && row.id === clip.id && row.file_id === clip.file_id &&
      row.game_id === clip.game_id && row.local_clip_id === clip.local_clip_id)));
}

export async function saveBoard(profile: UserProfile, draft: ProfileWidget[]) {
  const owner = getCurrentUserId();
  const { profiles } = useProfileStore.getState();
  const { generation, sessionId } = useLurkingStore.getState();
  const addingClips = draft.some(({ data }) => data.type === "clips_gallery" && data.clips.some((clip) => !("id" in clip)));
  function current() {
    return profiles === useProfileStore.getState().profiles && currentBoard(profile, generation) &&
      (!addingClips || (clipsAllowed() && sessionId === useLurkingStore.getState().sessionId));
  }
  if (!owner || !current() || saving.has(profiles)) throw new DOMException("The profile changed", "AbortError");
  const saved = readBoard(profile.widgets);
  if (!saved || !canSaveBoard(draft) || !ownsSavedClips(saved, draft) || !boardChanged(saved, draft)) throw new Error("Invalid Board changes.");
  const widgets = boardSubmission(draft);
  saving.add(profiles);
  try {
    const result = await api<{ widgets: unknown[] }>("PUT", "/users/@me/widgets", { widgets });
    if (!current()) throw new DOMException("The profile changed", "AbortError");
    const updated = Array.isArray(result?.widgets) && readBoard(result.widgets);
    if (!updated || boardChanged(updated, draft, true)) throw new Error("Discord did not confirm these widgets.");
    for (const [key, entry] of profiles) {
      if (!key.startsWith(`${owner}:`)) continue;
      if (entry.refreshing || !entry.profile) profiles.delete(key);
      else entry.profile = { ...entry.profile, widgets: result.widgets };
    }
    touch(useProfileStore);
  } catch (error) {
    if (!current()) throw new DOMException("The profile changed", "AbortError");
    throw error;
  } finally { saving.delete(profiles); }
}

interface Changes { base: UserProfile; generation: number; widgets: ProfileWidget[] }
export type BoardEditor = ReturnType<typeof useBoardEditor>;

export function useBoardEditor(profile?: UserProfile, initialGame?: GameRecord) {
  const gameHandled = useRef(false);
  const generation = useLurkingStore((state) => state.generation);
  const [changes, setChanges] = useState<Changes>();
  const [pending, setPending] = useState(false);
  const [emphasized, emphasize] = useState(false);
  const timer = useRef<number>(undefined);
  const saved = useMemo(() => profile ? readBoard(profile.widgets) : undefined, [profile]);
  const widgets = changes && changes.base === profile && changes.generation === generation ? changes.widgets : saved ?? empty;
  const dirty = saved != null && widgets !== saved && boardChanged(saved, widgets);
  const writable = !!profile && !!saved && !pending;
  const valid = dirty && canSaveBoard(widgets);
  useLayoutEffect(() => {
    if (!initialGame || gameHandled.current || !profile || !saved) return;
    gameHandled.current = true;
    const next = addToRotation(saved, initialGame);
    if (!next) showToast(t("PnKwcR", { maxWidgets: 10 }), { kind: "error" });
    else if (next !== saved) setChanges({ base: profile, generation, widgets: next });
  }, [initialGame, profile, saved, generation]);
  useEffect(() => {
    if (changes && (changes.base !== profile || changes.generation !== generation)) setChanges(undefined);
  }, [changes, profile, generation]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  function update(next: ProfileWidget[]) {
    if (writable) setChanges({ base: profile, generation, widgets: next });
  }
  function canUpload() {
    return writable && currentBoard(profile, generation) && clipsAllowed();
  }
  function settleUpload(upload: BoardClipUpload, filename?: string) {
    setChanges((latest) => {
      if (!latest || latest.base !== profile || latest.generation !== generation) return latest;
      const next = settleBoardUpload(latest.widgets, upload, filename);
      return next === latest.widgets ? latest : { ...latest, widgets: next };
    });
  }
  function add(data: ProfileWidget["data"]) {
    const key = boardKey(data);
    if (!writable || widgets.length >= 10 || widgets.some((row) => boardKey(row.data) === key)) return;
    update([{ id: `draft:${key}`, data }, ...widgets]);
    showToast(t("fFP1Uy"), { kind: "success" });
  }
  function remove(widget: ProfileWidget) {
    if (!writable) return;
    update(widgets.filter((row) => row !== widget));
    showToast(t("zzsK7h"), { kind: "success" });
  }
  function edit(widget: ProfileWidget, data: ProfileWidget["data"]) {
    update(widgets.map((row) => row === widget ? { ...row, data } : row));
  }
  async function save() {
    if (!writable || !valid) return;
    setPending(true);
    try {
      await saveBoard(profile, widgets);
      setChanges(undefined);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("84MExs"), { kind: "error" });
    } finally { setPending(false); }
  }
  function canLeave(leave: () => void) {
    if (!dirty && !pending) return true;
    if (!pending && saved && !boardChanged(saved, withoutUploads(widgets))) {
      openAlert({ title: t("PqpqTp"), body: t("ByJmnc"), confirmText: t("ETE/oC"), cancelText: t("3ilveh"), onConfirm: () => { reset(); leave(); } });
      return false;
    }
    announce(`${t("GP7JLE")} ${t("gKoO1D")}`);
    emphasize(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => emphasize(false), 2500);
    return false;
  }
  function reset() {
    if (pending) return;
    emphasize(false);
    setChanges(undefined);
  }
  return { profile, saved, widgets, pending, writable, valid, dirty, emphasized, edit, add, remove, update, save, reset, canLeave, canUpload, settleUpload };
}
