import { snowflake, timestampFromId } from "@/utils/snowflake";
import { validPosition, type Position } from "./scene";

export const noteLimit = 20;
export const noteLength = 512;

export interface RoomNote {
  object_id: string;
  created_by: string;
  position: Position;
  content: string;
}

export interface Plant {
  id: string;
  watered: number;
}

interface RawPlant { object_type: number; object_id: string; updated_at?: string | null }
export interface RawObjects { 1?: (RoomNote & { object_type: number })[]; 2?: RawPlant[] }

export function validNote(text: string) {
  return typeof text === "string" && text.length <= noteLength && !!text.trim();
}

export function readObjects(objects?: RawObjects) {
  const notes = new Map<string, RoomNote>();
  if (Array.isArray(objects?.[1])) for (const note of objects[1]) {
    if (notes.size === noteLimit) break;
    if (note?.object_type !== 1 || !snowflake(note.object_id) || !snowflake(note.created_by) ||
      !validPosition(note.position) || !validNote(note.content)) continue;
    notes.set(note.object_id, note);
  }
  let plant: Plant | undefined;
  const first = Array.isArray(objects?.[2]) ? objects[2][0] : undefined;
  if (first?.object_type === 2 && snowflake(first.object_id) && !notes.has(first.object_id)) {
    const watered = first.updated_at == null ? timestampFromId(first.object_id) : Date.parse(first.updated_at);
    if (Number.isFinite(watered)) plant = { id: first.object_id, watered };
  }
  return { notes, plant };
}

const halfHour = 30 * 60_000;

export function growth(watered: number | undefined, now: number) {
  if (watered == null) return { stage: 0 };
  const age = now - watered;
  if (age < halfHour) return { stage: 0, next: halfHour - age };
  if (age < 2 * halfHour) return { stage: 1, next: 2 * halfHour - age };
  return { stage: 2 };
}
