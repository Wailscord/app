import { hash, sf } from "../util";

export const channelActivity = new URLSearchParams(globalThis.location?.search).get("channelActivity");
export const cloudPlay = new URLSearchParams(globalThis.location?.search).get("cloudPlay");
export const gameInvite = new URLSearchParams(globalThis.location?.search).get("gameInvite");
const storeEpoch = Date.UTC(2025, 6, 12);
export const pixelStore = { id: sf(storeEpoch, 1_000), item: sf(storeEpoch, 30), personal: sf(storeEpoch, 33), server: sf(storeEpoch, 41) };
export const orbitApp = { id: sf(Date.UTC(2025, 6, 12), 1_001), name: "Orbit Ranch", icon: hash("Orbit Ranch") };
export const liveOrbit = channelActivity === "join" || channelActivity === "joined";
