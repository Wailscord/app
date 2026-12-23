import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, RelationshipType } from "@/discord/types";
import type { ActivityInventoryEntry } from "@/platform/native";
import { DISCORD_EPOCH, idFromTimestamp } from "@/utils/snowflake";
import { getActivityHistory, subscribeActivityHistory } from "./activityInventory";
import { emit } from "./dispatcher";

interface Request {
  account: string;
  session: string;
  resolve: (rows: ActivityInventoryEntry[]) => void;
}
const native = vi.hoisted(() => ({ requests: [] as Request[], listeners: new Set<() => void>() }));
vi.mock("@/platform/native", () => ({
  AppService: {
    activityInventory(account: string, session: string) {
      return new Promise<ActivityInventoryEntry[]>((resolve) => native.requests.push({ account, session, resolve }));
    },
  },
  NativeEvents: {
    onActivityInventory(notify: () => void) {
      native.listeners.add(notify);
      return () => native.listeners.delete(notify);
    },
  },
}));

const hidden = { friends: [], trending: false };
const user = (id: string) => ({ id, username: `player${id}`, avatar: null, global_name: null, discriminator: "0" });
function ready(account = "1", session = "first") {
  emit("READY", {
    user: user(account), session_id: session, guilds: [], users: ["2", "3", "4"].map(user),
    relationships: [
      ...["2", "3", "4", "5"].map((id) => ({ id, type: RelationshipType.FRIEND })),
      { id: "7", type: RelationshipType.BLOCKED },
    ],
  });
}
function row(ms: number, authorId: string, fields: Partial<ActivityInventoryEntry> = {}): ActivityInventoryEntry {
  return { id: idFromTimestamp(DISCORD_EPOCH + ms), applicationId: "10", authorId, participants: [authorId], ...fields };
}
function respond(index: number, ...entries: ActivityInventoryEntry[]) {
  native.requests[index].resolve(entries);
  return Promise.resolve();
}

const mounted = new Set<() => void>();
function mount(applicationId = "10") {
  const off = subscribeActivityHistory(applicationId, () => { card.history = getActivityHistory(applicationId); });
  const card = { history: getActivityHistory(applicationId), unmount() { mounted.delete(off); off(); } };
  mounted.add(off);
  return card;
}

beforeEach(() => ready());
afterEach(() => {
  for (const off of mounted) off();
  mounted.clear();
  emit("LOGOUT", null);
  native.requests.length = 0;
  vi.useRealTimers();
});

test("the first eligible ID wins across games and equal snowflake times retain source order", async () => {
  const game = mount();
  const other = mount("20");
  const tie = (BigInt(idFromTimestamp(DISCORD_EPOCH + 3)) + 1n).toString();
  await respond(0,
    row(1, "2"), row(4, "3", { applicationId: "20" }), row(4, "3"),
    row(3, "4"), row(3, "3"), row(3, "2", { id: tie }),
    row(2, "8", { trending: true }), row(5, "8"),
  );
  expect(other.history).toEqual({ friends: [user("3")], trending: false });
  expect(game.history).toEqual({ friends: [user("4"), user("2")], trending: false });
  emit("RELATIONSHIP_REMOVE", { id: "4" });
  emit("RELATIONSHIP_REMOVE", { id: "2" });
  expect(game.history).toEqual(hidden);
});

test("only the first five distinct authors can supply friends, but the sixth can supply trending", async () => {
  const game = mount();
  await respond(0, row(1, "2", { trending: true }), row(5, "9"), row(4, "10"), row(3, "11"), row(6, "8"), row(7, "8"), row(2, "5"));
  expect(game.history).toEqual({ friends: [], trending: true });
  emit("USER_UPDATE", user("5"));
  expect(game.history).toEqual({ friends: [user("5")], trending: false });
  emit("RELATIONSHIP_ADD", { id: "8", type: RelationshipType.FRIEND, user: user("8") });
  expect(game.history.friends).toEqual([user("8"), user("5")]);
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "8" });
  expect(game.history.friends).toEqual([user("5"), user("2")]);
});

test("hidden authors and muted co-players cannot contribute friends or trending", async () => {
  vi.useFakeTimers();
  const game = mount();
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "3" });
  await respond(0,
    row(1, "2", { trending: true, expiresAt: Date.now() }), row(2, "3", { trending: true }),
    row(3, "4", { trending: true, live: true, participants: ["4", "8"] }), row(4, "7", { trending: true }),
  );
  expect(game.history).toEqual(hidden);
  const presence = (status: string) => emit("PRESENCE_UPDATE", { user: { id: "4" }, status });
  presence("invisible");
  expect(game.history).toEqual(hidden);
  presence("online");
  expect(game.history.friends).toEqual([user("4")]);
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: null, channel_overrides: [{ channel_id: "80", muted: true }] });
  emit("CHANNEL_CREATE", { id: "80", type: ChannelType.DM, recipient_ids: ["8"] });
  expect(game.history).toEqual(hidden);
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: null, channel_overrides: [] });
  expect(game.history.friends).toEqual([user("4")]);
  presence("offline");
  expect(game.history).toEqual(hidden);
  emit("RELATIONSHIP_UNIGNORE_USER_SUCCESS", { userId: "3" });
  expect(game.history).toEqual({ friends: [user("3")], trending: false });
  expect(native.requests).toHaveLength(1);
});

test("expiry reveals the next eligible copy and eventually removes trending without a gateway event", async () => {
  vi.useFakeTimers();
  const now = Date.now();
  const game = mount();
  await respond(0,
    row(2, "4", { expiresAt: now + 50 }), row(2, "3", { expiresAt: now + 100 }),
    row(1, "8", { trending: true, expiresAt: now + 150 }),
  );
  expect(game.history.friends).toEqual([user("4")]);
  vi.advanceTimersByTime(50);
  expect(game.history.friends).toEqual([user("3")]);
  vi.advanceTimersByTime(50);
  expect(game.history).toEqual({ friends: [], trending: true });
  vi.advanceTimersByTime(50);
  expect(game.history).toEqual(hidden);
});

test("simultaneous cards share one read and subscription until the last unmount", async () => {
  expect(native.requests).toHaveLength(0);
  expect(native.listeners.size).toBe(0);
  const first = mount();
  const second = mount();
  const other = mount("20");
  const [invalidate] = native.listeners;
  expect(native.listeners.size).toBe(1);
  expect(native.requests).toHaveLength(1);
  first.unmount();
  await respond(0, row(1, "2"), row(2, "4", { applicationId: "20" }));
  expect(second.history.friends).toEqual([user("2")]);
  second.unmount();
  expect(getActivityHistory("10")).toEqual(hidden);
  expect(other.history.friends).toEqual([user("4")]);
  invalidate();
  expect(other.history).toEqual(hidden);
  other.unmount();
  expect(native.listeners.size).toBe(0);
  const remount = mount();
  invalidate();
  expect(native.requests).toHaveLength(3);
  await respond(2, row(3, "3"));
  await respond(1, row(4, "4"));
  expect(remount.history.friends).toEqual([user("3")]);
});

test("invalidations, repeated READY and logout retire pending history even with reused session IDs", async () => {
  const game = mount();
  const [invalidate] = native.listeners;
  invalidate();
  await respond(1, row(2, "3"));
  await respond(0, row(1, "2"));
  expect(game.history.friends).toEqual([user("3")]);
  invalidate();
  ready();
  await respond(3, row(3, "4"));
  await respond(2, row(2, "3"));
  expect(game.history.friends).toEqual([user("4")]);
  ready("1", "second");
  expect(game.history).toEqual(hidden);
  expect(native.requests[4]).toMatchObject({ account: "1", session: "second" });
  emit("LOGOUT", null);
  expect(native.listeners.size).toBe(0);
  ready("6", "first");
  expect(native.requests[5]).toMatchObject({ account: "6", session: "first" });
  await respond(4, row(4, "4"));
  expect(game.history).toEqual(hidden);
  await respond(5, row(5, "2"));
  expect(game.history.friends).toEqual([user("2")]);
  emit("LOGOUT", null);
  expect(game.history).toEqual(hidden);
});
