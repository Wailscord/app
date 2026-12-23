import type { Asset } from "@/views/audio/background/choices";
import { hasNitroPerk } from "@/discord/nitroPerk";
import { ME } from "../fixtures/users";
import { iso, sf } from "../util";
import type { MockState } from "../state";
import { fail, noContent, notFound, ok, type Route } from "./core";

const inventories = new WeakMap<MockState, Map<string, { asset: Asset; data: string }>>();
const collection = /^\/users\/@me\/video-filters\/assets$/;

export function backgroundImage(state: MockState, id: string, hash: string) {
  const entry = inventories.get(state)?.get(id);
  return entry?.asset.asset === hash ? entry.data : undefined;
}

export const backgroundRoutes: Route[] = [
  { method: "GET", pattern: collection, handler: (_, state) => ok(Array.from(inventories.get(state)?.values() ?? [], row => row.asset)) },
  { method: "POST", pattern: collection, handler: ({ body }, state) => {
    if (!hasNitroPerk(ME, 12)) return fail(403, 50013, "Missing background perk.");
    const data = body.asset;
    if (body.type !== 0 || typeof data !== "string" || !/^data:(?:image\/(?:png|jpeg|gif)|video\/mp4);base64,/.test(data)) {
      return fail(400, 50035, "Invalid background.");
    }
    let inventory = inventories.get(state);
    if (!inventory) inventories.set(state, inventory = new Map());
    if (inventory.size >= 25) return fail(400, 50035, "Too many backgrounds.");
    const id = sf(Date.now(), inventory.size);
    const prefix = data.startsWith("data:video/") ? "v_" : data.startsWith("data:image/gif") ? "a_" : "";
    const asset: Asset = { id, user_id: ME.id, type: 0, asset: prefix + id.padStart(32, "0") };
    inventory.set(id, { asset, data });
    return ok(asset);
  } },
  { method: "DELETE", pattern: /^\/users\/@me\/video-filters\/assets\/(\d+)$/, handler: ({ params }, state) =>
    inventories.get(state)?.delete(params[0]) ? noContent() : notFound("Background") },
  { method: "POST", pattern: /^\/users\/@me\/video-filters\/assets\/(\d+)\/last-used$/, handler: ({ params }, state) => {
    const row = inventories.get(state)?.get(params[0]);
    if (!row) return notFound("Background");
    row.asset.last_used = iso(Date.now());
    return ok(row.asset);
  } },
];
