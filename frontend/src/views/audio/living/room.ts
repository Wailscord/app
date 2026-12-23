import type { Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { requestInSession } from "@/stores/actions/messages";
import { getLocalVoiceState, getVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getChannel, useChannelStore } from "@/stores/channel";
import { subscribeAgreements } from "@/stores/channelAccess";
import { defineStore, touch } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { useExperimentStore } from "@/stores/experiments";
import { useGuildStore } from "@/stores/guild";
import { useMemberStore } from "@/stores/member";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { snowflake } from "@/utils/snowflake";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { isBlockedOrIgnored } from "@/stores/relationship";
import { noteLimit, readObjects, validNote, type RawObjects } from "./objects";
import { changeRoomView, roomTreatment, useRoomView } from "./layout";
import { postures, scenes, seatAt, validPosition, variant, type Background, type Placement, type Position } from "./scene";

export interface RoomEntry {
  seat?: number;
  background?: Background;
  watch?: { user_id: string; session_id: string };
}

export interface RoomMember extends Placement {
  user_id: string;
  status_id?: number;
}

interface Snapshot {
  room_id: string;
  background: Background;
  users: RoomMember[];
  objects?: RawObjects;
}

interface RoomData extends ReturnType<typeof readObjects> {
  background: Background;
  users: Map<string, RoomMember>;
}

export interface Room {
  readonly id: string;
  readonly guild: string;
  readonly account: string;
  readonly bucket: number;
  readonly controller: AbortController;
  readonly joined: boolean;
  readonly creating: Set<Position>;
  readonly changing: Set<string>;
  current(): boolean;
  data?: RoomData;
  failed?: boolean;
  saving?: boolean;
  watch?: RoomEntry["watch"];
}

const rooms = defineStore(() => ({ v: 0, active: undefined as Room | undefined, preview: undefined as Room | undefined }));

export function activeRoom(channelId: string) {
  const room = rooms.getState().active;
  if (room?.id === channelId && room.current()) return room;
}

export function useLivingRoom(id: string, joined: boolean) {
  rooms(s => s.v);
  const room = joined ? activeRoom(id) : rooms.getState().preview;
  return room && room.id === id && room.current() ? room : undefined;
}

function readRoom(room: Room, value: Snapshot | undefined): RoomData | undefined {
  if (!value || room.id !== value.room_id || !Array.isArray(value.users) || value.background !== 0 && value.background !== 1) return;
  const users = new Map<string, RoomMember>();
  for (const user of value.users) {
    if (!snowflake(user?.user_id) || users.has(user.user_id)) return;
    const seat = user.seat ?? 0;
    if (!Number.isInteger(seat) || seat < 0 || seat > scenes[value.background].seats.length) return;
    const position = user.position ?? scenes[value.background].seats[seat - 1];
    if (!validPosition(position)) return;
    users.set(user.user_id, { user_id: user.user_id, seat, position, status_id: user.status_id });
  }
  return { background: value.background, users, ...readObjects(room.bucket === 2 ? undefined : value.objects) };
}

function discard(room: Room) {
  const slot = room.joined ? "active" : "preview";
  if (rooms.getState()[slot] !== room) return;
  rooms.getState()[slot] = undefined;
  room.controller.abort();
  room.creating.clear();
  room.changing.clear();
  room.data = undefined;
  if (room.joined && !useRoomView.getState().remember) changeRoomView(room.account, { grid: false });
  touch(rooms);
}

function capture(channel: Channel, joined: boolean) {
  const guild = channel.guild_id;
  const id = channel.id;
  const account = getCurrentUserId();
  const bucket = roomTreatment(id);
  const auth = useUserStore.getState().authSession;
  const session = getVoiceSessionId();
  if (!account || !guild || !bucket || !session || !auth || getChannel(id)?.guild_id !== guild) return;
  const slot = joined ? "active" : "preview";
  const previous = rooms.getState()[slot];
  if (previous) discard(previous);
  const controller = new AbortController();
  const current = () => !controller.signal.aborted && getCurrentUserId() === account && useUserStore.getState().authSession === auth &&
    session === getVoiceSessionId() && getChannel(id)?.guild_id === guild && roomTreatment(id) === bucket &&
    (!joined || getLocalVoiceState(guild)?.channel_id === id);
  if (!current()) return;
  const room: Room = { id, guild, account, bucket, controller, joined, current, creating: new Set(), changing: new Set() };
  rooms.getState()[slot] = room;
  function sync() {
    if (!current()) return discard(room);
    if (!room.data) return;
    let changed = false;
    for (const user of room.data.users.keys()) {
      if (user !== account && getVoiceState(guild, user)?.channel_id !== id) changed = room.data.users.delete(user) || changed;
    }
    if (changed) touch(rooms);
  }
  const off = [useChannelStore, useUserStore, useGuildStore, useMemberStore, useRolePreviewStore, useExperimentStore]
    .map(store => store.subscribe(() => { if (!current()) discard(room); }));
  off.push(subscribeAgreements(sync), useVoiceStateStore.subscribe(sync));
  controller.signal.addEventListener("abort", () => { for (const stop of off) stop(); }, { once: true });
  touch(rooms);
  return room;
}

function roomRequest(room: Room, path: string, body?: unknown) {
  return requestInSession<Snapshot>(body ? "POST" : "GET", `/guilds/${room.guild}/rooms/${room.id}${path}`,
    body, undefined, undefined, room.controller.signal, () => {
      if (!room.current()) throw new DOMException("Room closed", "AbortError");
    });
}

async function requestRoom(room: Room, path: string, body?: unknown): Promise<RoomData | undefined> {
  try {
    const result = await roomRequest(room, path, body);
    return result.status === 200 ? readRoom(room, result.body) : undefined;
  } catch { return undefined; }
}

async function enter(room: Room, selection?: Placement) {
  const snapshot = await (room.joined ? requestRoom(room, "/connect", selection) : requestRoom(room, ""));
  if (!room.current() || room.data) return;
  if (snapshot && (!room.joined || snapshot.users.has(room.account))) room.data = snapshot;
  else {
    room.failed = true;
    if (room.joined) showToast(t("iufib1"), { kind: "error" });
  }
  touch(rooms);
}

export function visitRoom(channel: Channel) {
  const room = capture(channel, false);
  if (!room) return;
  queueMicrotask(() => { if (room.current()) void enter(room); });
  return () => discard(room);
}

export function connectRoom(channel: Channel, signal: AbortSignal, entry?: RoomEntry) {
  const { guild_id: guild, id } = channel;
  if (!guild || !roomTreatment(id) || signal.aborted) return;
  const account = getCurrentUserId();
  const session = getVoiceSessionId();
  const auth = useUserStore.getState().authSession;
  if (!account || !session || !auth) return;
  const stop = useVoiceStateStore.subscribe(accept);
  signal.addEventListener("abort", stop, { once: true });
  function accept() {
    if (!guild || !account) return;
    const self = getVoiceState(guild, account);
    if (!self) return;
    stop();
    signal.removeEventListener("abort", stop);
    if (signal.aborted || getCurrentUserId() !== account || getVoiceSessionId() !== session || auth !== useUserStore.getState().authSession ||
      self.channel_id !== id || self.session_id !== session) return;
    const seat = entry?.seat ?? 0;
    const position = Number.isInteger(seat) && entry?.background != null ? scenes[entry.background].seats[seat - 1] : undefined;
    const room = capture(channel, true);
    if (!room) return;
    room.watch = entry?.watch;
    signal.addEventListener("abort", () => discard(room), { once: true });
    void enter(room, position ? { position, seat } : { position: { x: 0, y: 0 }, seat: 0 });
  }
  accept();
}

export function seatOpen(data: RoomData, seat: number) {
  const position = scenes[data.background].seats[seat - 1];
  if (!Number.isInteger(seat) || !position) return false;
  for (const user of data.users.values()) {
    if (seatAt(data.background, user) === seat || user.position.x === position.x && user.position.y === position.y) return false;
  }
  return true;
}

export function roomGrid(room: Room, grid: boolean) {
  if (!room.joined || !room.current()) return;
  changeRoomView(room.account, { grid });
}

type Change = { background: Background } | { seat: number } | { status: number };

export async function updateRoom(room: Room, change: Change) {
  const data = room.data;
  const self = data?.users.get(room.account);
  if (!room.joined || !room.current() || room.saving || !data || !self) return;
  let body: Record<string, unknown>;
  if ("seat" in change) {
    if (!seatOpen(data, change.seat)) return;
    const position = scenes[data.background].seats[change.seat - 1];
    body = { user_position: position, user_seat: change.seat };
    data.users.set(room.account, { ...self, position, seat: change.seat });
  } else if ("background" in change) {
    if (!variant(room.bucket) || change.background === data.background || !scenes[change.background]) return;
    body = { background: change.background };
    room.data = { ...data, background: change.background };
  } else {
    const posture = postures.find(p => p.id === change.status);
    if (room.bucket === 4 || !posture && change.status !== 0) return;
    body = { user_status_id: change.status, user_status_text: posture ? t(posture.name) : "" };
    data.users.set(room.account, { ...self, status_id: change.status });
  }
  room.saving = true;
  touch(rooms);
  const pending = room.data;
  const confirmed = await requestRoom(room, "/update", body);
  if (!room.current() || !room.data) return;
  room.saving = false;
  const saved = confirmed?.users.get(room.account);
  if ("background" in change) {
    if (room.data === pending) room.data.background = saved && confirmed ? confirmed.background : data.background;
  } else if (room.data.users.has(room.account)) room.data.users.set(room.account, saved ?? self);
  if (!confirmed || !saved) showToast(t("iufib1"), { kind: "error" });
  touch(rooms);
}

export function canInteract(room: Room) {
  return room.bucket !== 2 && room.joined && room.current() && !!room.data?.users.has(room.account);
}

function notesAllowed(room: Room) {
  return canInteract(room) && !hidePersonalInformation(useStreamerMode.getState());
}

async function writeObject(room: Room, method: "POST" | "DELETE", suffix: string, body: unknown, allowed: () => boolean) {
  try {
    await requestInSession(method, `/guilds/${room.guild}/rooms/${room.id}/objects${suffix}`, body,
      undefined, undefined, room.controller.signal, () => {
        if (!allowed()) throw new DOMException("Room object unavailable", "AbortError");
      });
    return true;
  } catch {
    if (allowed()) showToast(t("iufib1"), { kind: "error" });
    return false;
  }
}

export async function createNote(room: Room, content: string, position: Position) {
  if (!notesAllowed(room) || !room.data || !validPosition(position) || !validNote(content) ||
    room.creating.has(position) || room.data.notes.size + room.creating.size >= noteLimit) return;
  room.creating.add(position);
  touch(rooms);
  const ok = await writeObject(room, "POST", "", { object_type: 1, content, position },
    () => notesAllowed(room) && room.creating.has(position) && !!room.data && room.data.notes.size < noteLimit);
  if (!ok && room.creating.delete(position)) touch(rooms);
}

export async function changeObject(room: Room, action: "water" | "delete", id: string) {
  const remove = action === "delete";
  const author = room.data?.notes.get(id)?.created_by;
  const allowed = () => remove ? notesAllowed(room) && !!author && !isBlockedOrIgnored(author) && room.data?.notes.get(id)?.created_by === author
    : canInteract(room) && room.data?.plant?.id === id;
  if (!allowed() || room.changing.has(id)) return;
  room.changing.add(id);
  touch(rooms);
  await writeObject(room, remove ? "DELETE" : "POST", remove ? `/${id}` : `/${id}/update`,
    { object_type: remove ? 1 : 2 }, allowed);
  if (room.changing.delete(id)) touch(rooms);
}

function forRoom(id: string, update: (room: Room) => void) {
  const { active, preview } = rooms.getState();
  if (active?.id === id && active.current()) update(active);
  if (preview?.id === id && preview.current()) update(preview);
}

on<Snapshot>(["GUILD_ROOM_UPDATE", "GUILD_ROOM_CONNECT"], value => {
  forRoom(value.room_id, room => {
    const data = readRoom(room, value);
    if (!data) return;
    const self = room.joined && room.data?.users.get(room.account);
    if (self) data.users.set(room.account, self);
    if (room.joined && !data.users.has(room.account)) return;
    if (room.creating.size) for (const note of data.notes.values()) {
      if (note.created_by !== room.account || room.data?.notes.has(note.object_id)) continue;
      for (const pin of room.creating) if (note.position.x === pin.x && note.position.y === pin.y) {
        room.creating.delete(pin);
        break;
      }
    }
    room.data = data;
    room.failed = false;
    touch(rooms);
  });
});
on<{ room_id: string; user_id: string }>("GUILD_ROOM_DISCONNECT", ({ room_id, user_id }) => {
  forRoom(room_id, room => {
    if (room.joined && room.account === user_id) return discard(room);
    if (room.data?.users.delete(user_id)) touch(rooms);
  });
});
on(["READY", "LOGOUT", "CONNECTION_CLOSED"], () => {
  const { active, preview } = rooms.getState();
  if (active) discard(active);
  if (preview) discard(preview);
}, "first");
