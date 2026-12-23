import type { Attachment, Channel } from "@/discord/types";
import { AttachmentFlags } from "@/views/chat/constants";
import type { ClipLocation, ClipSourceData, LocalClip, LocalClipEdit, LocalClipInput, SendMessageInput } from "../types";
import { activeAccount } from "./app";
import { hubGames } from "./fixtures/guildSpace";
import rally from "./fixtures/rally.mp4?inline";
import { ME } from "./fixtures/users";
import { SESSION_ID } from "./session";
import { mockState } from "./state";
import { sf } from "./util";
import { previewCapture } from "./voice";

interface FileEntry { clip: LocalClip; data: string; source?: ClipSourceData }
interface Upload { id: string; file_id: string; url: string; applicationId: string; localId: string }
export interface ClipDrive {
  files: Map<string, FileEntry>;
  uploads: Map<string, Upload>;
  media: Map<string, string>;
  location: ClipLocation;
}

const defaultLocation: ClipLocation = { folder: "/Users/wren/Library/Application Support/wailscord/clips-1", chosen: false, missing: false };
const chosenLocation: ClipLocation = { folder: "/Volumes/Studio/Recordings", chosen: true, missing: false };

function drive(): ClipDrive {
  const state = mockState();
  if (state.clips) return state.clips;
  const files = new Map<string, FileEntry>();
  const preview = new URLSearchParams(globalThis.location?.search).get("localClips");
  if (preview === "recent") {
    const data = rally.slice(rally.indexOf(",") + 1), size = atob(data).length, now = Date.now();
    for (let i = 0; i < 17; i++) {
      const id = crypto.randomUUID(), game = hubGames[i % hubGames.length];
      files.set(id, { data, clip: { id, createdAt: now - (17 - i) * 60_000, size, durationMs: 5000,
        applicationId: game.id, applicationName: game.name } });
    }
  }
  return state.clips = { files, uploads: new Map(), media: new Map(), location: preview === "missing" ? { ...chosenLocation, missing: true } : defaultLocation };
}

export function savedBoardClip(filename: string) {
  return mockState().clips?.uploads.get(filename);
}

function editClip(entry: FileEntry, edit: LocalClipEdit) {
  const { clip, data } = entry;
  const revision = clip.revision ?? 0;
  if (revision !== edit.revision || edit.title.length > 200 || /[\p{Cc}]/u.test(edit.title)) throw new Error("Invalid clip edit.");
  if (edit.reset) {
    if (edit.data || edit.edits || edit.durationMs) throw new Error("Invalid reset.");
    if (entry.source) {
      entry.data = entry.source.data;
      entry.clip = { ...clip, size: atob(entry.data).length, durationMs: entry.source.durationMs };
      delete entry.source;
    }
  } else if (edit.data || edit.edits || edit.durationMs) {
    if (!edit.data || !edit.edits || !edit.durationMs || edit.durationMs <= 0 ||
      edit.durationMs > (entry.source?.durationMs ?? clip.durationMs)) throw new Error("Invalid clip edit.");
    const size = atob(edit.data).length;
    if (!size || size > 64 << 20) throw new Error("Invalid clip size.");
    entry.source = { data: entry.source?.data ?? data, durationMs: entry.source?.durationMs ?? clip.durationMs, edits: edit.edits };
    entry.data = edit.data;
    entry.clip = { ...clip, durationMs: edit.durationMs, size };
  }
  return entry.clip = { ...entry.clip, title: edit.title, revision: revision + 1 };
}

export function clipAttachments(channel: Channel, input: SendMessageInput): Attachment[] {
  const target = input.clip_audience;
  const members = channel.recipient_ids ?? channel.recipients?.map(user => user.id) ?? [];
  const files = input.local_clips;
  if (!target || target.type !== channel.type || target.guildId !== channel.guild_id || members.length !== (target.recipientIds?.length ?? 0) ||
    members.some((member, index) => target.recipientIds?.[index] !== member)) throw new Error("The audience changed.");
  if (!files && input.content.trim()) return [];
  if (!files?.length || files.length > 10 || new Set(files.map(item => item.id)).size !== files.length) throw new Error("Invalid clip share.");
  const state = drive();
  return files.map(({ id, revision, title }, i) => {
    const entry = state.files.get(id);
    if (!entry || (entry.clip.revision ?? 0) !== revision || (entry.clip.title && entry.clip.title !== title)) throw new Error("Stale clip.");
    const { clip, data } = entry;
    const path = `/attachments/clip/${crypto.randomUUID()}.mp4`;
    const url = `https://cdn.discordapp.com${path}`;
    state.media.set(path, `data:video/mp4;base64,${data}`);
    return { id: sf(Date.now(), i), filename: `${title.trim().replaceAll(" ", "_").replace(/[^a-zA-Z0-9_.-]/g, "") || clip.createdAt}.mp4`,
      title, flags: AttachmentFlags.IS_CLIP, size: clip.size, content_type: "video/mp4", width: 1280, height: 720,
      clip_created_at: new Date(clip.createdAt).toISOString(), clip_participants: [], url, proxy_url: url,
      application: clip.applicationId ? { id: clip.applicationId, name: clip.applicationName } : undefined };
  });
}

export function clipCall(method: string, [account, session, id, share, value]: unknown[]) {
  if (!activeAccount(account) || session !== SESSION_ID) throw new Error("Clips session ended.");
  const state = drive();
  const { files, uploads, media } = state;
  if (method === "ClipLocation") return state.location;
  if (method === "ChooseClipFolder") return state.location = chosenLocation;
  if (method === "ResetClipFolder") return state.location = defaultLocation;
  if (state.location.missing) throw new Error("Your clips folder isn't available.");
  if (method === "SetClipCapture") {
    if (!previewCapture(id, share, value === true) && value === true) throw new Error("Screen sharing ended.");
    return;
  }
  if (method === "SaveLocalClip") {
    if (!previewCapture(id, share)) throw new Error("Recording stopped.");
    const { data, durationMs, applicationId, applicationName } = value as LocalClipInput;
    const size = atob(data).length;
    if (!size || size > 64 << 20 || durationMs <= 0 || durationMs > 120_000) throw new Error("Invalid recording.");
    const game = hubGames.find((game) => game.id === applicationId && game.name === applicationName);
    const clip = { id: crypto.randomUUID(), createdAt: Date.now(), durationMs, size, applicationId: game?.id, applicationName: game?.name };
    files.set(clip.id, { clip, data });
    return clip;
  }
  if (method === "LocalClips") return Array.from(files.values(), (f) => f.clip).reverse();
  const entry = files.get(String(id));
  if (!entry) throw new Error("Recording unavailable.");
  const { clip, data } = entry;
  if (method === "EditLocalClip") return editClip(entry, share as LocalClipEdit);
  if (share !== (clip.revision ?? 0)) throw new Error("This clip changed.");
  if (method === "ReadClipSource") return entry.source ?? { data, durationMs: clip.durationMs, edits: "" };
  if (method === "ReadLocalClip") return data;
  if (method === "DeleteLocalClip") { files.delete(clip.id); return; }
  if (method === "CopyLocalClip") return;
  if (method === "SaveClipAudio") return true;
  if (method === "ExportLocalClip") {
    const link = document.createElement("a");
    link.href = `data:video/mp4;base64,${data}`;
    link.download = `${clip.id}.mp4`;
    link.click();
    return true;
  }
  if (method !== "UploadBoardClip" || ME.premium_type !== 2 || !clip.applicationId) throw new Error("Ineligible clip.");
  const filename = `clips/${crypto.randomUUID()}/clip.mp4`;
  const path = `/attachments/board/${clip.id}.mp4`;
  media.set(path, `data:video/mp4;base64,${data}`);
  uploads.set(filename, { id: sf(Date.now(), uploads.size * 2), file_id: sf(Date.now(), uploads.size * 2 + 1),
    url: `https://cdn.discordapp.com${path}`, applicationId: clip.applicationId, localId: clip.id });
  return filename;
}
