import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { discordInboxId } from "@/stores/channel";
import { emit } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { select } from "@/stores/selected";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { acknowledgeUrgentInbox, hasUrgentMessages, openUrgentInbox } from "./urgentInbox";

const env = vi.hoisted(() => ({ request: vi.fn(), navigate: vi.fn(), route: { name: "channel", guildId: null, channelId: "40" } }));
vi.mock("@/platform/native", () => ({ DiscordService: { request: env.request }, AppService: {}, proxied: (s: string) => s }));
vi.mock("@/router", () => ({ getRoute: () => env.route, navigate: env.navigate,
  channelPath: (guild: string | null, channel: string) => `/channels/${guild ?? "@me"}/${channel}` }));
const sender = { id: "643945264868098049", username: "Discord", system: true };
const preserved = 2 ** 45 + 32 + 16;
const urgent = 8192;
function ready(recipient = sender, flags = preserved + urgent) {
  emit("READY", { user: { id: "1", username: "me", flags, public_flags: 2 }, guilds: [],
    users: [recipient], session_id: "session", auth_session_id_hash: "account",
    private_channels: [{ id: "40", type: 1, recipient_ids: [recipient.id] }] });
  const auth = useUserStore.getState().authSession;
  if (!auth) throw new Error("Missing test session");
  return { owner: "1", auth, channel: "40", generation: useLurkingStore.getState().generation };
}
beforeEach(() => {
  env.route.channelId = "40";
  env.request.mockResolvedValue({ status: 200, body: { id: "1", flags: preserved, username: "stale", email: "unrelated" } });
});
afterEach(() => {
  emit("LOGOUT", null);
  vi.resetAllMocks();
});

test("only visiting Discord's own DM acknowledges the flag, preserving wide flags and private account fields", async () => {
  const inbox = ready();
  expect(hasUrgentMessages(getCurrentUser())).toBe(true);
  expect(discordInboxId()).toBe("40");
  select(null, "30");
  openUrgentInbox(inbox);
  expect(env.navigate).toHaveBeenCalledWith("/channels/@me/40");
  await acknowledgeUrgentInbox(inbox);
  select(null, "40");
  env.route.channelId = "30";
  await acknowledgeUrgentInbox(inbox);
  expect(env.request).not.toHaveBeenCalled();
  env.route.channelId = "40";
  await Promise.all([acknowledgeUrgentInbox(inbox), acknowledgeUrgentInbox(inbox)]);
  await acknowledgeUrgentInbox(inbox);
  expect(env.request.mock.calls).toEqual([["PATCH", "/users/@me", null, { flags: preserved }]]);
  expect(getCurrentUser()).toMatchObject({ flags: preserved, public_flags: 2, username: "me" });
  expect(getCurrentUser()?.email).toBeUndefined();
  expect(hasUrgentMessages(getCurrentUser())).toBe(false);
  emit("USER_UPDATE", { id: "1", flags: preserved + urgent });
  await acknowledgeUrgentInbox(inbox);
  expect(env.request).toHaveBeenCalledTimes(2);
});

test("neither other system accounts nor a Discord lookalike can receive the action", async () => {
  for (const recipient of [{ ...sender, system: false }, { ...sender, id: "1232523165893132288" }]) {
    const inbox = ready(recipient);
    select(null, "40");
    expect(discordInboxId()).toBeUndefined();
    openUrgentInbox(inbox);
    await acknowledgeUrgentInbox(inbox);
  }
  expect(env.navigate).not.toHaveBeenCalled();
  expect(env.request).not.toHaveBeenCalled();
});

test.each(["read", "replaced", "removed", "disconnected", "switched", "unsafe"])("a %s inbox cannot write account flags", async (reason) => {
  const inbox = ready();
  select(null, "40");
  if (reason === "read") emit("USER_UPDATE", { id: "1", flags: preserved });
  if (reason === "replaced") ready();
  if (reason === "removed") emit("CHANNEL_DELETE", { id: "40", type: 1 });
  if (reason === "disconnected") emit("CONNECTION_CLOSED", null);
  if (reason === "switched") useUserStore.setState({ currentUserId: "2" });
  if (reason === "unsafe") emit("USER_UPDATE", { id: "1", flags: 2 ** 54 + urgent });
  openUrgentInbox(inbox);
  await acknowledgeUrgentInbox(inbox);
  if (reason !== "unsafe") expect(env.navigate).not.toHaveBeenCalled();
  expect(env.request).not.toHaveBeenCalled();
});

test("a later account update wins over a delayed response, and an unavailable acknowledgement can retry", async () => {
  const inbox = ready();
  select(null, "40");
  const pending = acknowledgeUrgentInbox(inbox);
  emit("USER_UPDATE", { id: "1", flags: urgent + 1 });
  await pending;
  expect(getCurrentUser()?.flags).toBe(urgent + 1);
  env.request.mockResolvedValueOnce({ status: 503, body: {} });
  await expect(acknowledgeUrgentInbox(inbox)).rejects.toMatchObject({ status: 503 });
  expect(getCurrentUser()?.flags).toBe(urgent + 1);
  env.request.mockResolvedValueOnce({ status: 200, body: { id: "1", flags: 1 } });
  await acknowledgeUrgentInbox(inbox);
  expect(getCurrentUser()?.flags).toBe(1);
});
