import { MINUTE, NOW, sf } from "../util";
import type { Writer } from "./kit";
import { projectBots } from "./users";

const options = new URLSearchParams(globalThis.location?.search);
export const organizationInviteMode = options.get("orgInvites");
export const storeCardMode = options.has("storeCards");
export const linkedEventMode = options.get("events") === "linked";
export const linkedEventGuild = "716803198156899999";
export const linkedEventIds = [sf(NOW - 90 * MINUTE, 61), sf(NOW - 95 * MINUTE, 62), sf(NOW - 99 * MINUTE, 63)] as const;
export const projectId = "1400000000000000651";
export const closedProjectApp = "1400000000000082001";
const ticket = (exp: number) => `${btoa(JSON.stringify({ exp })).replaceAll("=", "")}.${"a".repeat(24)}`;

export function linkDemoMessages(w: Writer) {
  if (organizationInviteMode != null) for (const code of ["characters", "single", "full", "mine", "accepted", "gone"]) {
    w.say(0, "nova", `https://discord.com/game-organizations/invite/${code}`);
  }
  if (storeCardMode) for (const id of ["521842831262875101", "521842831262875102"]) {
    const url = `https://discord.com/store/skus/${id}`;
    w.say(0, "nova", url, { embeds: [{ type: "article", url, title: "Store", provider: { name: "Discord" } }] });
  }
  if (linkedEventMode) for (const id of linkedEventIds) w.say(0, "nova", `https://discord.com/events/${linkedEventGuild}/${id}`);
  if (projectBots.length) {
    w.say(0, "nova", `https://conjure.town/${projectBots[0].id}/sketch-pad/${ticket(4_000_000_000)}`);
    w.say(0, "nova", `https://conjure.town/${closedProjectApp}/closed`);
    w.say(0, "nova", `https://conjure.town/${closedProjectApp}/closed/${ticket(1_700_000_000)}`);
  }
}
