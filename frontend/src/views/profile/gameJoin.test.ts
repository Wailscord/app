import { expect, test } from "vitest";
import type { ApplicationRecord } from "@/discord/games";
import type { Activity, User } from "@/discord/types";
import { profileGameAction } from "./gameJoin";

const app: ApplicationRecord = { id: "42", name: "Moonvale" };
const playing: Activity = { application_id: app.id, name: app.name, type: 0, flags: 2, session_id: "host", party: { id: "room", size: [1, 4] } };
const me = { id: "10", username: "local", discriminator: "0", avatar: null, global_name: null, nsfw_allowed: false };
const host: User = { ...me, id: "11", username: "friend" };
const access = { friend: false, sharedVoice: false, own: [] };

test("only current desktop games with a host session permit requests", () => {
  expect(profileGameAction(playing, app, me, host, access)).toBe("ask");
  const mobile = { ...playing, platform: "ios", supported_platforms: ["desktop"] };
  expect(profileGameAction(mobile, app, me, host, access)).toBe("ask");
  for (const patch of [{ supported_platforms: ["web"] }, { flags: 0 }, { flags: 258 }, { type: 1 }, { application_id: "43" }, { session_id: "" }, { session_id: undefined }]) {
    expect(profileGameAction({ ...mobile, ...patch }, app, me, host, access)).toBeUndefined();
  }
  for (const peer of [me, { ...host, bot: true }, { ...host, system: true }]) {
    expect(profileGameAction(playing, app, me, peer, access)).toBeUndefined();
  }
  expect(profileGameAction(playing, { ...app, embedded_surfaces: [0] }, me, host, access)).toBeUndefined();
  expect(profileGameAction(playing, { ...app, content_classification: { developer_age_restricted: true } }, me, host, access)).toBeUndefined();
});

test("only the same game and party count as joined", () => {
  const own = [{ ...playing, application_id: "43" }, { ...playing, party: { id: "other" } }];
  expect(profileGameAction(playing, app, me, host, { ...access, own })).toBe("ask");
  expect(profileGameAction(playing, app, me, host, { ...access, own: [playing] })).toBe("joined");
});

test("privacy grants select direct join instead of sending a DM only while the party has room", () => {
  for (const [flags, grant] of [[66, "friend"], [130, "sharedVoice"]] as const) {
    const allowed = { ...access, [grant]: true };
    const activity = { ...playing, flags };
    expect(profileGameAction(activity, app, me, host, access)).toBe("ask");
    expect(profileGameAction(activity, app, me, host, allowed)).toBe("join");
    expect(profileGameAction({ ...activity, party: { size: [3, 0] } }, app, me, host, allowed)).toBe("join");
    expect(profileGameAction({ ...activity, party: { size: [4, 4] } }, app, me, host, allowed)).toBe("ask");
    expect(profileGameAction({ ...activity, party: undefined }, app, me, host, allowed)).toBe("ask");
  }
});
