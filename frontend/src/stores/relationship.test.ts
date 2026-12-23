import { expect, test, vi } from "vitest";

vi.mock("@/platform/native", () => ({
  DiscordService: {},
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (u: string) => u,
}));

const { emit } = await import("./dispatcher");
await import("./index");
const r = await import("./relationship");

const user = (id: string) => ({ id, username: id, discriminator: "0", global_name: null, avatar: null });

test("ignoring keeps the relationship, marks it and drops it from the pending count", () => {
  emit("READY", {
    user: user("me"),
    users: [user("a"), user("b")],
    guilds: [],
    relationships: [
      { id: "a", type: 3, user_id: "a", nickname: null },
      { id: "b", type: 1, user_id: "b", nickname: null, user_ignored: true },
    ],
  });
  expect(r.isIgnored("b")).toBe(true);
  expect(r.getPendingIncomingCount()).toBe(1);
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "a", timestamp: "2026-12-15T00:00:00Z" });
  expect(r.getRelationship("a")).toMatchObject({ type: 3, user_ignored: true });
  expect(r.getPendingIncomingCount()).toBe(0);
  emit("RELATIONSHIP_UNIGNORE_USER_SUCCESS", { userId: "a" });
  expect(r.getRelationship("a")?.user_ignored).toBe(false);
  expect(r.getPendingIncomingCount()).toBe(1);
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "stranger" });
  expect(r.isIgnored("stranger")).toBe(true);
  expect(r.getRelationship("stranger")).toBeUndefined();
});

test("gateway updates replace request notes and clear omitted notes and spam flags", () => {
  const request = { id: "a", type: 3, user_id: "a", nickname: null };
  emit("READY", { user: user("me"), users: [user("a")], guilds: [], relationships: [{ ...request, note: "Hi!" }] });
  expect(r.getRelationship("a")?.note).toBe("Hi!");

  emit("RELATIONSHIP_UPDATE", { ...request, note: "We met yesterday", is_spam_request: true });
  expect(r.getRelationship("a")?.note).toBe("We met yesterday");
  expect(r.getPendingIncomingCount()).toBe(0);

  emit("RELATIONSHIP_UPDATE", request);
  expect(r.getRelationship("a")).not.toHaveProperty("note");
  expect(r.getRelationship("a")).not.toHaveProperty("is_spam_request");
  expect(r.getPendingIncomingCount()).toBe(1);
});

test("ignored requests don’t count as pending and replacement adds discard old notes", () => {
  emit("READY", { user: user("me"), guilds: [] });
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "a" });
  emit("RELATIONSHIP_ADD", { id: "a", type: 3, user: user("a"), nickname: null, note: "Want to play?" });
  expect(r.getRelationship("a")).toMatchObject({ note: "Want to play?", user_ignored: true });
  expect(r.getPendingIncomingCount()).toBe(0);

  emit("RELATIONSHIP_ADD", { id: "a", type: 3, nickname: null, user_ignored: false });
  expect(r.getRelationship("a")?.note).toBeUndefined();
  expect(r.getPendingIncomingCount()).toBe(1);
});
