import { useEffect, useLayoutEffect, useState } from "react";
import { create } from "zustand";
import { DiscordService } from "@/platform/native";
import type { LocalClip as Recording, LocalClipEdit } from "@/platform/types";
import { readJSON, writeJSON } from "@/stores/core";
import { useLurkingStore } from "@/stores/lurking";
import { getCurrentUser, useCurrentUser, useUserStore } from "@/stores/user";
import { unbase64 } from "@/utils/mediaBytes";
import { decodeSound } from "@/views/audio/soundPreview";
import { toBase64 } from "@/views/composer/toBase64";
import { encodeOgg } from "@/views/guilds/settings/soundFile";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { expiredClips, useClipSettings, type ClipSettings } from "./clipSettings";
import { clipEncoding, clipLimits } from "./recorder";

export interface LocalClip extends Recording { isFavorite?: boolean }
export interface ClipSession { account: string; session: string; signal: AbortSignal; nitro: boolean }
interface ClipMarks { newClipIds: readonly string[]; favorites: readonly string[]; posted?: readonly string[] }
const empty: readonly LocalClip[] = [];
const unmarked: ClipMarks = { newClipIds: [], favorites: [] };
const useLibrary = create(() => ({ clips: empty, marks: unmarked, loading: false, error: false, loaded: false }));
let current: ClipSession | undefined;
let revision = 0;
let available: Promise<boolean> | undefined;
let beforeMove: ReadonlySet<string> | undefined;

function loadMarks(account: string): ClipMarks {
  const saved = readJSON<ClipMarks | null>(`ClipsStore:${account}`, null);
  return {
    newClipIds: Array.isArray(saved?.newClipIds) ? saved.newClipIds : [],
    favorites: Array.isArray(saved?.favorites) ? saved.favorites : [],
    posted: Array.isArray(saved?.posted) ? saved.posted : undefined,
  };
}

function saveMarks(owner: ClipSession, marks: ClipMarks) {
  try {
    writeJSON(`ClipsStore:${owner.account}`, marks);
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
  }
}

function checkSupport() {
  return available ??= typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined" || typeof VideoEncoder.isConfigSupported !== "function"
    ? Promise.resolve(false)
    : VideoEncoder.isConfigSupported(clipEncoding(clipLimits)).then((result) => !!result.supported, () => false);
}

export function useClipSupport(enabled = true) {
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    void checkSupport().then((result) => { if (mounted) setSupported(result); });
    return () => { mounted = false; };
  }, [enabled]);
  return enabled && supported;
}

export function clipSession() {
  if (current) return current;
  const { currentUserId: account, authSession } = useUserStore.getState();
  const { connected, sessionId: session, generation } = useLurkingStore.getState();
  if (!connected || !account || !authSession || !session) return;
  const controller = new AbortController();
  const nitro = getCurrentUser()?.premium_type === 2;
  function check() {
    const user = useUserStore.getState(), gateway = useLurkingStore.getState();
    if (user.currentUserId === account && user.authSession === authSession && gateway.connected && gateway.generation === generation &&
      gateway.sessionId === session && nitro === (getCurrentUser()?.premium_type === 2)) return;
    offAccount(); offGateway();
    current = undefined;
    revision++;
    beforeMove = undefined;
    controller.abort();
    useLibrary.setState(useLibrary.getInitialState(), true);
  }
  const offAccount = useUserStore.subscribe(check), offGateway = useLurkingStore.subscribe(check);
  current = { account, session, nitro, signal: controller.signal };
  useLibrary.setState({ marks: loadMarks(account) });
  return current;
}

function currentMarks(marks: ClipMarks, files: readonly Recording[]): ClipMarks {
  const ids = new Set(files.map((clip) => clip.id));
  const known = beforeMove;
  const found = known ? files.filter((clip) => !known.has(clip.id)).map((clip) => clip.id) : [];
  const posted = marks.posted ? [...new Set([...marks.posted.filter((id) => ids.has(id)), ...found])] : [...ids];
  const newClipIds = marks.newClipIds.filter((id) => ids.has(id));
  return posted.length === marks.posted?.length && !found.length && newClipIds.length === marks.newClipIds.length ? marks : { ...marks, newClipIds, posted };
}

async function reload(moved = false) {
  const scope = clipSession();
  if (!scope || useLibrary.getState().loading && !moved) return;
  const request = ++revision;
  useLibrary.setState({ loading: true, error: false });
  try {
    const files = await DiscordService.localClips(scope.account, scope.session, scope.signal);
    if (request !== revision) return;
    const saved = useLibrary.getState().marks;
    const marks = currentMarks(saved, files);
    beforeMove = undefined;
    if (marks !== saved) saveMarks(scope, marks);
    const starred = marks.favorites.length ? new Set(marks.favorites) : undefined;
    const clips = starred ? files.map((clip) => starred.has(clip.id) ? { ...clip, isFavorite: true } : clip) : files;
    useLibrary.setState({ clips, marks, loading: false, loaded: true });
    void deleteExpiredClips();
  } catch {
    if (request === revision) useLibrary.setState({ error: true, loading: false, loaded: true });
  }
}

export async function moveClipGallery(owner: ClipSession, reset: boolean) {
  const { account, session, signal } = owner;
  const location = await (reset ? DiscordService.resetClipFolder(account, session, signal) : DiscordService.chooseClipFolder(account, session, signal));
  signal.throwIfAborted();
  if (location && owner === current) {
    beforeMove = new Set(useLibrary.getState().clips.map((clip) => clip.id));
    await reload(true);
  }
  return location;
}

export function recordSavedClip(clip: LocalClip) {
  if (!current) return;
  const { loaded, loading, clips, marks } = useLibrary.getState();
  const next = { ...marks, newClipIds: [...marks.newClipIds, clip.id] };
  saveMarks(current, next);
  if (loading) revision++;
  useLibrary.setState({ marks: next, clips: loaded && !loading ? [clip, ...clips] : clips, loading: false });
  if (loading) void reload();
}

export function markGallerySeen(owner: ClipSession, id?: string) {
  const { marks } = useLibrary.getState();
  if (current !== owner || !marks.newClipIds.length || hidePersonalInformation(useStreamerMode.getState())) return;
  if (id && !marks.newClipIds.includes(id)) return;
  const next = { ...marks, newClipIds: id ? marks.newClipIds.filter((item) => item !== id) : [] };
  saveMarks(owner, next);
  useLibrary.setState({ marks: next });
}

export function toggleClipFavorite(selected: readonly LocalClip[]) {
  const owner = current;
  if (!owner || !currentClips(owner, selected)) return;
  const { marks, clips } = useLibrary.getState();
  const on = !selected.every(clip => clip.isFavorite);
  const favorites = new Set(marks.favorites);
  const changed = new Set(selected.filter(clip => !!clip.isFavorite !== on));
  for (const clip of changed) {
    if (on) favorites.add(clip.id);
    else favorites.delete(clip.id);
  }
  const next = { ...marks, favorites: [...favorites] };
  saveMarks(owner, next);
  useLibrary.setState({ marks: next, clips: clips.map(item => changed.has(item) ? { ...item, isFavorite: on } : item) });
}

export function markClipsPosted(account: string | undefined, ids: readonly string[]) {
  const owner = current;
  const { marks } = useLibrary.getState();
  if (!owner || owner.account !== account || !marks.posted) return;
  const posted = [...new Set([...marks.posted, ...ids])];
  if (posted.length === marks.posted.length) return;
  const next = { ...marks, posted };
  saveMarks(owner, next);
  useLibrary.setState({ marks: next });
}

export function clipsToDelete(settings: Pick<ClipSettings, "autoDeleteScope" | "autoDeleteAfterDays">) {
  const { clips, marks, loaded } = useLibrary.getState();
  return loaded && marks.posted ? expiredClips(clips, new Set(marks.posted), settings) : [];
}

let deleting = false;
export async function deleteExpiredClips() {
  const owner = current;
  if (deleting || !owner) return;
  deleting = true;
  try {
    while (current === owner && useClipSettings.getState().autoDeleteEnabled) {
      const clip = clipsToDelete(useClipSettings.getState())[0];
      if (!clip) return;
      const deleted = await deleteLocalClip(clip).then(() => true, () => false);
      if (!deleted) return;
    }
  } finally { deleting = false; }
}

export function useShowClipsSettings(open: boolean) {
  const account = useCurrentUser();
  const login = useUserStore((s) => s.authSession);
  const connected = useLurkingStore((s) => s.connected && !!s.sessionId);
  const { loaded, loading, clips } = useLibrary();
  const entitled = useClipSupport(account?.premium_type === 2);
  useEffect(() => {
    if (open && login && connected && !entitled && !loaded && !loading) void reload();
  }, [open, login, connected, entitled, loaded, loading]);
  return entitled || clips.length > 0;
}

export interface ClipLibrary {
  owner?: ClipSession;
  newClipIds: readonly string[];
  available: boolean;
  clips: readonly LocalClip[];
  loading: boolean;
  error: boolean;
  reload(): Promise<void>;
}

const reloadGallery = () => reload();

export function useClipLibrary(enabled = true): ClipLibrary {
  const { clips, marks, loading, error, loaded } = useLibrary();
  const account = useCurrentUser();
  const login = useUserStore((s) => s.authSession);
  const connected = useLurkingStore((s) => s.connected && !!s.sessionId);
  const hidden = useStreamerMode(hidePersonalInformation);
  const visible = enabled && connected && !!login && !!account && !hidden;
  const available = useClipSupport(visible && account?.premium_type === 2);
  useEffect(() => { if (visible && !loaded && !loading) void reload(); }, [visible, login, loaded, loading]);
  return {
    owner: visible ? current : undefined, available, clips: visible ? clips : empty,
    newClipIds: visible && loaded && !error ? marks.newClipIds : unmarked.newClipIds,
    loading: visible && (loading || !loaded), error: visible && error, reload: reloadGallery,
  };
}

function clipOwner(clip: LocalClip) {
  return useLibrary.getState().clips.includes(clip) && !hidePersonalInformation(useStreamerMode.getState()) ? current : undefined;
}

function requireClip(clip: LocalClip) {
  const owner = clipOwner(clip);
  if (!owner) throw new DOMException("The clip is no longer available", "AbortError");
  return owner;
}

export function useClipPreview(clip?: LocalClip) {
  const [preview, setPreview] = useState<{ owner: ClipSession; id: string; version: number; url: string }>();
  const id = useLibrary((s) => clip && s.clips.includes(clip) ? clip.id : undefined);
  const version = clip?.revision ?? 0;
  const owner = useStreamerMode(hidePersonalInformation) ? undefined : current;
  useLayoutEffect(() => {
    if (!owner || !id || owner.signal.aborted) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, owner.signal]);
    let url: string | undefined;
    void DiscordService.readLocalClip(owner.account, owner.session, id, version, signal).then((data) => {
      if (signal.aborted) return;
      url = URL.createObjectURL(new Blob([unbase64(data)], { type: "video/mp4" }));
      setPreview({ owner, id, version, url });
    }).catch(() => { if (!signal.aborted) setPreview({ owner, id, version, url: "" }); });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
      setPreview(undefined);
    };
  }, [owner, id, version]);
  return preview && preview.owner === owner && preview.id === id && preview.version === version ? preview.url : undefined;
}

export function savedRevision(owner: ClipSession, reviewed: LocalClip) {
  if (owner !== current || owner.signal.aborted || hidePersonalInformation(useStreamerMode.getState())) return;
  return useLibrary.getState().clips.find(clip => clip.id === reviewed.id && clip.revision === reviewed.revision);
}

export function currentClips(owner: ClipSession, clips: readonly LocalClip[]) {
  return owner === current && !owner.signal.aborted && clips.length > 0 && !hidePersonalInformation(useStreamerMode.getState()) &&
    clips.every(clip => useLibrary.getState().clips.includes(clip));
}

export async function editorSource(clip: LocalClip, signal: AbortSignal) {
  const owner = requireClip(clip);
  const active = AbortSignal.any([owner.signal, signal]);
  active.throwIfAborted();
  const source = await DiscordService.readClipSource(owner.account, owner.session, clip.id, clip.revision ?? 0, active);
  active.throwIfAborted();
  requireClip(clip);
  return { blob: new Blob([unbase64(source.data)], { type: "video/mp4" }), duration: source.durationMs, edits: source.edits };
}

export async function saveClipEdit(clip: LocalClip, change: Omit<LocalClipEdit, "revision">, signal: AbortSignal) {
  const owner = requireClip(clip);
  const active = AbortSignal.any([owner.signal, signal]);
  active.throwIfAborted();
  const version = clip.revision ?? 0;
  const edited = await DiscordService.editLocalClip(owner.account, owner.session, clip.id, { ...change, revision: version }, active);
  owner.signal.throwIfAborted();
  if (edited.id !== clip.id || edited.revision !== version + 1) throw new Error("This clip changed.");
  const { clips } = useLibrary.getState();
  const previous = clips.find(item => item.id === clip.id && (item.revision ?? 0) === version);
  if (!previous) throw new DOMException("The clip is no longer available", "AbortError");
  const next = { ...edited, isFavorite: previous.isFavorite };
  revision++;
  useLibrary.setState({ clips: clips.map(item => item === previous ? next : item), loading: false });
  active.throwIfAborted();
  return next;
}

export async function uploadBoardClip(clip: LocalClip, signal: AbortSignal) {
  const owner = requireClip(clip);
  if (!owner.nitro || !clip.applicationId || !await checkSupport()) throw new Error("This clip is not eligible.");
  const active = AbortSignal.any([owner.signal, signal]);
  active.throwIfAborted();
  requireClip(clip);
  const filename = await DiscordService.uploadBoardClip(owner.account, owner.session, clip.id, clip.revision ?? 0, active);
  active.throwIfAborted();
  requireClip(clip);
  markClipsPosted(owner.account, [clip.id]);
  return filename;
}

export async function exportLocalClip(clip: LocalClip) {
  const owner = requireClip(clip);
  return DiscordService.exportLocalClip(owner.account, owner.session, clip.id, clip.revision ?? 0, owner.signal);
}

async function clipBytes(clip: LocalClip) {
  const owner = requireClip(clip);
  const data = await DiscordService.readLocalClip(owner.account, owner.session, clip.id, clip.revision ?? 0, owner.signal);
  owner.signal.throwIfAborted();
  return unbase64(data);
}

export async function clipFile(clip: LocalClip) {
  return new File([await clipBytes(clip)], `clip-${clip.id}.mp4`, { type: "video/mp4" });
}

export async function copyLocalClip(clip: LocalClip) {
  const owner = requireClip(clip);
  await DiscordService.copyLocalClip(owner.account, owner.session, clip.id, clip.revision ?? 0, owner.signal);
}

export async function exportClipAudio(clip: LocalClip) {
  const owner = requireClip(clip);
  const buffer = await decodeSound(await clipFile(clip), owner.signal);
  const audio = await toBase64(await encodeOgg(buffer, 0, buffer.length));
  requireClip(clip);
  return DiscordService.saveClipAudio(owner.account, owner.session, clip.id, clip.revision ?? 0, audio, owner.signal);
}

export async function deleteLocalClip(clip: LocalClip) {
  const owner = requireClip(clip);
  await DiscordService.deleteLocalClip(owner.account, owner.session, clip.id, clip.revision ?? 0, owner.signal);
  owner.signal.throwIfAborted();
  revision++;
  const { clips, marks } = useLibrary.getState();
  const next = { favorites: marks.favorites.filter((id) => id !== clip.id), newClipIds: marks.newClipIds.filter((id) => id !== clip.id),
    posted: marks.posted?.filter((id) => id !== clip.id) };
  saveMarks(owner, next);
  useLibrary.setState({ clips: clips.filter((item) => item.id !== clip.id), marks: next, loading: false });
}
