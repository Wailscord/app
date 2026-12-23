import { ChannelType } from "@/discord/types";
import { createNonce } from "@/utils/snowflake";
import { scenes, validPosition, type Background } from "@/views/audio/living/scene";
import { noteLimit, validNote, type RoomNote } from "@/views/audio/living/objects";
import { dispatch } from "../emitter";
import { ME } from "../fixtures/users";
import type { MockState } from "../state";
import { fail, notFound, ok, type Handler, type Route } from "./core";

interface Selection {
  background: Background;
  seat: number;
  status: number;
  notes: (RoomNote & { object_type: 1 })[];
  plant: { object_type: 2; object_id: string; updated_at: string };
}
const selection = new WeakMap<MockState, Map<string, Selection>>();
const experiment = Number(new URLSearchParams(globalThis.location?.search).get("livingRoom"));

const handle: Handler = ({ params: [guild, channel, action, id], method, body }, state) => {
  const server = state.guildOf.get(channel);
  if (!experiment || server?.key !== "lounge" || server.id !== guild || state.channels.get(channel)?.type !== ChannelType.GUILD_VOICE) {
    return notFound("Living Room");
  }
  const voices = server.voiceStates.filter(v => v.channel_id === channel);
  if (action && !voices.some(v => v.user_id === ME.id)) return fail(403, 50001, "Missing Access");
  let rooms = selection.get(state);
  if (!rooms) selection.set(state, rooms = new Map());
  let local = rooms.get(channel);
  if (!local) {
    local = {
      background: experiment === 5 ? 1 : 0, seat: 9, status: 0,
      plant: { object_type: 2, object_id: createNonce(), updated_at: new Date(Date.now() - 2_400_000).toISOString() },
      notes: voices.filter(v => v.user_id !== ME.id).slice(0, 1).map(v => ({
        object_type: 1, object_id: createNonce(), created_by: v.user_id, content: "Movie night at eight!", position: { x: 36, y: 28 },
      })),
    };
    rooms.set(channel, local);
  }
  const occupied = [1, 7, 11, 14, 16, 20];
  const seat = Number(action === "connect" ? body.seat : body.user_seat);
  if (action === "connect") local.status = 0;
  if (seat && Number.isInteger(seat) && scenes[local.background].seats[seat - 1]) {
    if (occupied.slice(0, voices.length - 1).includes(seat)) return fail(409, 0, "Occupied");
    local.seat = seat;
  } else if (action === "connect") local.seat = 9;
  if (action === "update") {
    if (body.background === 0 || body.background === 1) local.background = body.background;
    if (typeof body.user_status_id === "number") local.status = body.user_status_id;
  }
  if (action === "objects") {
    if (experiment === 2) return fail(403, 50013, "Missing Permissions");
    if (method === "DELETE" && body.object_type === 1 && id) {
      const index = local.notes.findIndex(n => n.object_id === id);
      if (index < 0) return notFound("Note");
      local.notes.splice(index, 1);
    } else if (method === "POST" && !id && body.object_type === 1 && validPosition(body.position) && typeof body.content === "string" &&
      validNote(body.content) && local.notes.length < noteLimit) {
      local.notes.push({ object_type: 1, object_id: createNonce(), created_by: ME.id, content: body.content, position: body.position });
    } else if (method === "POST" && id === local.plant.object_id && body.object_type === 2) {
      local.plant = { ...local.plant, updated_at: new Date().toISOString() };
    } else return fail(400, 50035, "Invalid room object");
  }
  const { background, seat: selected, status } = local;
  let other = 0;
  const users = voices.map(v => {
    const self = v.user_id === ME.id;
    const seat = self ? selected : occupied[other++];
    return { user_id: v.user_id, seat, status_id: self ? status : seat === 1 ? 4 : 0, position: scenes[background].seats[seat - 1] };
  });
  const snapshot = { room_id: channel, background, users, objects: { 1: local.notes, 2: [local.plant] } };
  if (action === "objects") dispatch("GUILD_ROOM_UPDATE", snapshot);
  return ok(snapshot);
};

export const livingRoomRoutes: Route[] = [
  { method: "POST", pattern: /^\/guilds\/(\d+)\/rooms\/(\d+)\/(objects)(?:\/(\d+)\/update)?$/, handler: handle },
  { method: "DELETE", pattern: /^\/guilds\/(\d+)\/rooms\/(\d+)\/(objects)\/(\d+)$/, handler: handle },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/rooms\/(\d+)$/, handler: handle },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/rooms\/(\d+)\/(connect|update)$/, handler: handle },
];
