import { expect, test } from "vitest";
import { authorizedPermissions } from "./authorizedPermissions";

const identity = "Update your profile on Discord with your application activity";
const friends = "Manage your Discord friends list and blocked users";
const presence = "Access your Friends list and their online status";
const activity = "Update your activity status on Discord";

test("full Social SDK access discloses membership and messages; limited access discloses invites instead", () => {
  expect(authorizedPermissions(["sdk.social_layer"])).toEqual([
    friends, "Access your server and channel membership details", presence, activity, "Send and receive messages from Discord", identity,
  ]);
  expect(authorizedPermissions(["sdk.social_layer_presence"])).toEqual([
    friends, presence, activity, "Send and receive game invites", identity,
  ]);
});

test.each(["sdk.social_layer", "sdk.social_layer_presence"])("%s preserves explicit identity grant position without double-counting it", (sdk) => {
  const permissions = authorizedPermissions(["application_identities.write", sdk]);
  expect(permissions[0]).toBe(identity);
  expect(permissions.filter((label) => label === identity)).toEqual([identity]);
});

test("the permission count includes direct messages for commands and preserves unrecognized scopes", () => {
  expect(authorizedPermissions(["applications.commands", "__proto__", "new.scope", "activities.invites.write", "dm_channels.messages.write"])).toEqual([
    "Create commands", "Send you direct messages", "__proto__", "new.scope", "Send activity invites", "Send messages in your DMs",
  ]);
});

test("voice changes the member disclosure; status and activity updates grant different access", () => {
  expect(authorizedPermissions(["guilds.members.read", "voice"])[0]).toMatch(/^Read member info/);
  expect(authorizedPermissions(["guilds.members.read"])[0]).toMatch(/^Read your member info/);
  expect(authorizedPermissions(["activities.write", "presences.write"])).toEqual([
    "Update your current activity", "Set your online status and current activity",
  ]);
});
