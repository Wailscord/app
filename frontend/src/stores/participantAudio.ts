import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { snowflake } from "@/utils/snowflake";
import { volumeSetting } from "@/utils/volume";
import { updateUserSettings } from "./actions/misc";
import { afterBatch, defineStore, touch, type Versioned } from "./core";
import { on } from "./dispatcher";
import { getCurrentUserId } from "./user";
import { setting, useUserSettingsStore } from "./userSettings";

export interface ParticipantAudio {
  muted: boolean;
  soundboardMuted?: boolean;
  volume: number;
}

type Edit = Partial<ParticipantAudio>;
type Saved = Edit & { modifiedAt?: string; soundboardMutedUntilMs?: string };
const contexts = ["user", "stream"] as const;
type Context = typeof contexts[number];
type Edits = Record<Context, Map<string, Edit>>;
interface AudioState extends Versioned {
  users: Map<string, ParticipantAudio>;
  streams: Map<string, ParticipantAudio>;
}

export const defaultStreamVolume = 18;
const defaults = { user: 100, stream: defaultStreamVolume };

export const useParticipantAudio = defineStore<AudioState>(() => ({ v: 0, users: new Map(), streams: new Map() }));

export function speakerGain(userId: string) {
  const user = useParticipantAudio.getState().users.get(userId);
  return user?.muted ? 0 : (user?.volume ?? 100) / 100;
}

const maxVolume = volumeSetting(200);
let pending: Edits = { user: new Map(), stream: new Map() };
let writing: Edits | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let flushAgain = false;

function savedLevels(context: Context) {
  return setting("audioContextSettings", context) as Record<string, Saved> | undefined;
}

function mix(context: Context, saved?: Saved, sent?: Edit, edit?: Edit): ParticipantAudio {
  const volume = edit?.volume ?? sent?.volume ?? saved?.volume ?? (saved ? 0 : defaults[context]);
  return {
    volume: Number.isFinite(volume) ? Math.min(maxVolume, Math.max(0, volume)) : 0,
    muted: edit?.muted ?? sent?.muted ?? saved?.muted ?? false,
    soundboardMuted: edit?.soundboardMuted ?? sent?.soundboardMuted ?? saved?.soundboardMuted ?? false,
  };
}

function refreshContext(context: Context, users: Map<string, ParticipantAudio>) {
  const saved = savedLevels(context);
  const ids = new Set(users.keys());
  for (const id of Object.keys(saved ?? {})) ids.add(id);
  for (const id of pending[context].keys()) ids.add(id);
  let changed = false;
  for (const id of ids) {
    const next = mix(context, saved?.[id], writing?.[context].get(id), pending[context].get(id));
    const previous = users.get(id);
    if (!next.muted && !next.soundboardMuted && next.volume === defaults[context]) {
      if (users.delete(id)) changed = true;
    } else if (previous?.volume !== next.volume || previous.muted !== next.muted || previous.soundboardMuted !== next.soundboardMuted) {
      users.set(id, next);
      changed = true;
    }
  }
  return changed;
}

function refresh() {
  const { users, streams } = useParticipantAudio.getState();
  const changed = refreshContext("user", users);
  if (refreshContext("stream", streams) || changed) touch(useParticipantAudio);
}

useUserSettingsStore.subscribe((next, prev) => {
  if (next.settings.audioContextSettings !== prev.settings.audioContextSettings) afterBatch(refresh);
});

on(["READY", "LOGOUT"], () => {
  clearTimeout(timer);
  for (const context of contexts) pending[context].clear();
  writing = undefined;
  flushAgain = false;
  afterBatch(refresh);
});

function patch(edits: Edits) {
  const audioContextSettings: Partial<Record<Context, Record<string, Saved>>> = {};
  const modifiedAt = String(Date.now());
  for (const context of contexts) {
    if (!edits[context].size) continue;
    const levels = { ...savedLevels(context) };
    for (const [id, edit] of edits[context]) {
      const saved = levels[id];
      const next = mix(context, saved, edit);
      const until = saved?.soundboardMutedUntilMs ?? "0";
      if (next.volume === defaults[context] && !next.muted && !next.soundboardMuted && until === "0") delete levels[id];
      else levels[id] = { ...saved, ...next, modifiedAt };
    }
    const ids = Object.keys(levels);
    if (ids.length > 300) {
      ids.sort((a, b) => Number(levels[a].modifiedAt ?? 0) - Number(levels[b].modifiedAt ?? 0));
      for (let i = 0; i < ids.length - 300; i++) delete levels[ids[i]];
    }
    audioContextSettings[context] = levels;
  }
  return { audioContextSettings };
}

async function flush() {
  if (writing) {
    flushAgain = true;
    return;
  }
  clearTimeout(timer);
  const edits = pending;
  pending = { user: new Map(), stream: new Map() };
  writing = edits;
  try {
    await updateUserSettings(() => patch(edits));
  } catch (error) {
    if (writing !== edits) return;
    for (const context of contexts) {
      const next = pending[context];
      for (const [id, edit] of edits[context]) next.set(id, { ...edit, ...next.get(id) });
    }
    console.error("[voice] could not save participant audio", error);
    showToast(t("iLdiqY"), { kind: "error" });
  }
  if (writing !== edits) return;
  writing = undefined;
  refresh();
  if (flushAgain) {
    flushAgain = false;
    void flush();
  }
}

function change(context: Context, accountId: string, userId: string, edit: Edit) {
  if (accountId !== getCurrentUserId() || userId === accountId || !snowflake(userId)) return;
  const state = useParticipantAudio.getState();
  const users = context === "stream" ? state.streams : state.users;
  const current = users.get(userId) ?? mix(context);
  if (edit.volume === current.volume) return;
  users.set(userId, { ...current, ...edit });
  const changes = pending[context];
  changes.set(userId, { ...changes.get(userId), ...edit });
  clearTimeout(timer);
  if (edit.muted != null || edit.soundboardMuted != null) void flush();
  else timer = setTimeout(flush, 2000);
  touch(useParticipantAudio);
}

export function setParticipantVolume(accountId: string, userId: string, percent: number, context: Context = "user") {
  if (!Number.isFinite(percent)) return;
  change(context, accountId, userId, { volume: volumeSetting(Math.min(200, Math.max(0, percent))) });
}

export function toggleParticipantMute(accountId: string, userId: string, context: Context = "user") {
  const { users, streams } = useParticipantAudio.getState();
  change(context, accountId, userId, { muted: !(context === "stream" ? streams : users).get(userId)?.muted });
}

export function toggleSoundboardMute(accountId: string, userId: string) {
  change("user", accountId, userId, { soundboardMuted: !useParticipantAudio.getState().users.get(userId)?.soundboardMuted });
}
