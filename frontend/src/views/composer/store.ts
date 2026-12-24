import { create } from "zustand";
import type { StickerItem } from "@/discord/types";
import { t } from "@/i18n";
import { on } from "@/stores/dispatcher";
import { readJSON, writeJSON } from "@/stores/core";
import type { SendMessageInput } from "@/platform/types";
import type { ClipSession, LocalClip } from "@/views/clips/library";
import type { ExpressionView } from "@/views/expression";
import { fileProblem, withImageType } from "@/views/forum/files";
import type { EditorHandle } from "./editor/Editor";
import { openUploadError } from "./uploadErrors";

export interface PendingUpload {
  id: string;
  file: File;
  clip?: never;
  filename: string;
  description: string;
  spoiler: boolean;
  isThumbnail?: boolean;
  preview: string | null;
}

export interface PendingClip extends Omit<PendingUpload, "file" | "clip"> {
  file?: never;
  clip: LocalClip;
  owner: ClipSession;
  channelId: string;
  audience: NonNullable<SendMessageInput["clip_audience"]>;
}

export type TrayUpload = PendingUpload | PendingClip;

export function ordinaryFiles(list: TrayUpload[]): list is PendingUpload[] {
  return list.every(item => !item.clip);
}

interface UploadIssue {
  message: string;
  retry: boolean;
}

interface ComposerState {
  uploads: Record<string, TrayUpload[] | undefined>;
  stickers: Record<string, StickerItem | undefined>;
  attachSticker(channelId: string, sticker: StickerItem | undefined): void;
  uploading: Record<string, { files: TrayUpload[] } | undefined>;
  uploadIssues: Record<string, UploadIssue | undefined>;
  setUploadIssue(channelId: string, issue?: UploadIssue): void;
  picker: { channelId: string; view: ExpressionView } | null;
  addUploads(channelId: string, files: File[], maxMB?: number): boolean;
  stageClips(channelId: string, items: PendingClip[], replace?: PendingClip): boolean;
  retireClips(owner: ClipSession): void;
  setThumbnail(tray: string, file: File, maxMB: number): boolean;
  updateUpload(channelId: string, id: string, patch: Partial<Pick<PendingUpload, "filename" | "description" | "spoiler">>): void;
  replaceUpload(channelId: string, file: File, next: File, maxMB: number): boolean;
  removeUpload(channelId: string, id: string): void;
  clearUploads(channelId: string): void;
  moveUploads(from: string, to: string): void;
  togglePicker(channelId: string, view: ExpressionView): void;
  closePicker(): void;
}

let uploadSeq = 0;

function pendingUpload(file: File): PendingUpload {
  return {
    id: String(++uploadSeq),
    file,
    filename: file.name,
    description: "",
    spoiler: false,
    preview: previewURL(file),
  };
}

function previewURL(file: File) {
  return file.type.startsWith("image/") ? URL.createObjectURL(file) : null;
}

export function trayBytes(items: TrayUpload[], replace?: TrayUpload) {
  let total = 0;
  for (const item of items) if (item !== replace) total += (item.clip ?? item.file).size;
  return total;
}

function thumbnailName(name: string) {
  return name.trim().replace(/^(?:SPOILER_\s*)+/, "");
}

function withEndingOf(name: string, other: string) {
  const ending = /\.[^.]*$/;
  return name.replace(ending, "") + (ending.exec(other)?.[0] ?? "");
}

function revoke(list: TrayUpload[] | undefined) {
  for (const u of list ?? []) if (u.preview != null) URL.revokeObjectURL(u.preview);
}

function changeTray(state: ComposerState, channelId: string, files: TrayUpload[] | undefined) {
  const job = state.uploading[channelId];
  const canceled = job && !job.files.every((u, i) => files?.[i] === u);
  return {
    uploads: { ...state.uploads, [channelId]: files },
    uploading: canceled ? { ...state.uploading, [channelId]: undefined } : state.uploading,
    uploadIssues: state.uploadIssues[channelId] ? { ...state.uploadIssues, [channelId]: undefined } : state.uploadIssues,
  };
}

export const useComposerStore = create<ComposerState>()((set, get) => ({
  uploads: {},
  stickers: {},
  uploading: {},
  uploadIssues: {},
  picker: null,
  setUploadIssue: (channelId, issue) => set((s) => ({ uploadIssues: { ...s.uploadIssues, [channelId]: issue } })),
  attachSticker: (channelId, sticker) => set((s) => ({ stickers: { ...s.stickers, [channelId]: sticker } })),
  addUploads: (channelId, files, maxMB = Infinity) => {
    if (!files.length) return false;
    const existing = get().uploads[channelId] ?? [];
    const problem = fileProblem(files, existing.length, maxMB, trayBytes(existing));
    if (problem) {
      openUploadError(problem);
      return false;
    }
    const added = files.map((input) => pendingUpload(withImageType(input)));
    set((s) => changeTray(s, channelId, [...existing, ...added]));
    return true;
  },
  stageClips: (channelId, items, replace) => {
    const state = get();
    const list = state.uploads[channelId] ?? [];
    if (state.uploading[channelId]) return false;
    const index = replace ? list.indexOf(replace) : -1;
    if (replace && (index < 0 || items.length !== 1)) return false;
    const next = index < 0 ? [...list, ...items] : list.with(index, items[0]);
    set(changeTray(state, channelId, next));
    return true;
  },
  retireClips: owner => {
    for (const [id, list] of Object.entries(get().uploads)) {
      if (!list?.some(item => item.clip && item.owner === owner)) continue;
      const remaining = list.filter(item => !item.clip || item.owner !== owner);
      set(changeTray(get(), id, remaining.length ? remaining : undefined));
    }
  },
  setThumbnail: (tray, input, maxMB) => {
    const existing = get().uploads[tray] ?? [];
    const index = existing.findIndex((u) => u.isThumbnail);
    const file = withImageType(input);
    const valid = /\.(?:jpe?g|png|gif|webp)$/i.test(file.name) && /^image\/(?:jpeg|png|gif|webp)$/.test(file.type);
    const problem = valid ? fileProblem([file], index < 0 ? existing.length : existing.length - 1, maxMB, trayBytes(existing, existing[index])) : { title: t("B3vFdU"), help: t("azO1Pe") };
    if (problem) {
      openUploadError(problem);
      return false;
    }
    const thumbnail = pendingUpload(file);
    thumbnail.isThumbnail = true;
    thumbnail.filename = thumbnailName(file.name);
    const old = existing[index]?.preview;
    if (old) URL.revokeObjectURL(old);
    set((s) => changeTray(s, tray, index < 0 ? [thumbnail, ...existing] : existing.with(index, thumbnail)));
    return true;
  },
  updateUpload: (channelId, id, patch) => {
    const list = get().uploads[channelId];
    if (!list) return;
    const index = list.findIndex((u) => u.id === id);
    if (index < 0) return;
    const item = list[index];
    if (item.clip && (patch.filename != null || patch.description != null)) return;
    const updated = { ...item, ...patch };
    if (updated.isThumbnail) {
      updated.spoiler = false;
      updated.filename = thumbnailName(updated.filename) || list[index].filename;
    }
    set((s) => changeTray(s, channelId, list.with(index, updated)));
  },
  replaceUpload: (channelId, file, next, maxMB) => {
    const list = get().uploads[channelId];
    const index = list?.findIndex((u) => u.file === file) ?? -1;
    if (!list || index < 0 || get().uploading[channelId]) return false;
    const old = list[index];
    const accepted = next.size > 0 && next.size <= file.size;
    const problem = accepted ? null : fileProblem([next], list.length - 1, maxMB, trayBytes(list, old));
    if (problem) {
      openUploadError(problem);
      return false;
    }
    if (old.preview) URL.revokeObjectURL(old.preview);
    const { id, description, spoiler, isThumbnail } = old;
    const nameOf = ({ name }: File) => isThumbnail ? thumbnailName(name) : name;
    const filename = old.filename === nameOf(file) ? nameOf(next) : withEndingOf(old.filename, next.name);
    const added = { ...pendingUpload(withImageType(next)), id, filename, description, spoiler, isThumbnail };
    set((s) => changeTray(s, channelId, list.with(index, added)));
    return true;
  },
  removeUpload: (channelId, id) => {
    const list = get().uploads[channelId];
    if (!list) return;
    const index = list.findIndex((u) => u.id === id);
    if (index < 0) return;
    const { preview } = list[index];
    if (preview) URL.revokeObjectURL(preview);
    set((s) => changeTray(s, channelId, list.toSpliced(index, 1)));
  },
  clearUploads: (channelId) => {
    revoke(get().uploads[channelId]);
    set((s) => changeTray(s, channelId, undefined));
  },
  moveUploads: (from, to) => set((s) => ({ uploads: { ...s.uploads, [from]: undefined, [to]: s.uploads[from] } })),
  togglePicker: (channelId, view) => {
    const { picker, closePicker } = get();
    if (picker?.channelId === channelId && picker.view === view) closePicker();
    else set({ picker: { channelId, view } });
  },
  closePicker: () => {
    const { picker } = get();
    if (picker == null) return;
    set({ picker: null });
    focusComposer(picker.channelId);
  },
}));

const lastViewKey = "expression-picker-last-active-view";
useComposerStore.subscribe(({ picker }, previous) => {
  if (previous.picker && !picker) writeJSON(lastViewKey, previous.picker.view);
});

export function toggleCombinedPicker(channelId: string) {
  const { picker, togglePicker } = useComposerStore.getState();
  const saved = readJSON<unknown>(lastViewKey, null);
  togglePicker(channelId, picker?.view ?? (saved === "gif" || saved === "sticker" || saved === "soundmoji" ? saved : "emoji"));
}

export function takeUploads(channelId: string, submitted: TrayUpload[]) {
  revoke(submitted);
  useComposerStore.setState((s) => {
    const list = s.uploads[channelId];
    return changeTray(s, channelId, list === submitted ? undefined : list?.slice(submitted.length));
  });
}

export function finishUpload(channelId: string, submitted: TrayUpload[]) {
  if (useComposerStore.getState().uploading[channelId]?.files === submitted) takeUploads(channelId, submitted);
}

export function restoreUploads(channelId: string, files: PendingUpload[]) {
  const restored = files.map((item) => ({ ...item, preview: previewURL(item.file) }));
  useComposerStore.setState((s) => changeTray(s, channelId, restored));
}

on("READY", () => useComposerStore.setState({ uploading: {} }));
on("AUTH_SESSION_CHANGE", () => useComposerStore.setState({ picker: null }));

const editors = new Map<string, EditorHandle>();
interface ComposerShortcuts {
  emojiOnly?: boolean;
  upload?(): void;
  createThread?(): void;
  recordVoice?(): void;
}
const shortcutTargets = new Map<string, ComposerShortcuts>();

on("LOGOUT", () => {
  for (const list of Object.values(useComposerStore.getState().uploads)) revoke(list);
  useComposerStore.setState(useComposerStore.getInitialState());
  editors.clear();
  shortcutTargets.clear();
});

export function registerEditor(channelId: string, handle: EditorHandle | null): void {
  if (handle == null) editors.delete(channelId);
  else editors.set(channelId, handle);
}

export function hasComposer(channelId: string): boolean {
  return editors.has(channelId);
}

export function focusComposer(channelId: string): void {
  editors.get(channelId)?.focus();
}

export function registerComposerShortcuts(channelId: string, target: ComposerShortcuts) {
  shortcutTargets.set(channelId, target);
  return () => {
    if (shortcutTargets.get(channelId) === target) shortcutTargets.delete(channelId);
  };
}

export function runComposerShortcut(channelId: string, action: ExpressionView | "upload" | "createThread" | "recordVoice"): void {
  const target = shortcutTargets.get(channelId);
  if (!target || (target.emojiOnly && action !== "emoji")) return;
  if (action === "upload" || action === "createThread" || action === "recordVoice") target[action]?.();
  else useComposerStore.getState().togglePicker(channelId, action);
}

export interface InsertTextRequest {
  channelId: string;
  plainText: string;
  rawText?: string;
}

export function insertComposerText({ channelId, plainText, rawText }: InsertTextRequest): void {
  const editor = editors.get(channelId);
  if (editor == null) return;
  editor.focus();
  editor.insert(`${rawText ?? plainText} `);
}
