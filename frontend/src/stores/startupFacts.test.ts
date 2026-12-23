import { beforeEach, expect, it, vi } from "vitest";
import { emit } from "./dispatcher";
import { acknowledgeMaintenance, activeMaintenance, getPendingFriendCount, useStartupFacts } from "./startupFacts";

vi.mock("@/platform/native", () => ({ NativeEvents: {}, AppService: {}, DiscordService: {}, proxied: (url: string) => url }));
const saved = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) });
const now = Date.parse("2026-12-10T12:00:00Z");

beforeEach(() => { saved.clear(); useStartupFacts.setState({ suggestions: new Map(), maintenance: { id: "m1", scheduled_for: "2026-12-10T13:00:00Z", scheduled_until: "2026-12-10T15:00:00Z" } }); });

it("shows a maintenance until it ends or the reader dismisses it", () => {
  expect(activeMaintenance(now)?.id).toBe("m1");
  expect(activeMaintenance(now + 4 * 3_600_000)).toBeUndefined();
  acknowledgeMaintenance("m1");
  expect(activeMaintenance(now)).toBeUndefined();
  useStartupFacts.setState({ maintenance: { id: "m2", scheduled_for: "2026-12-10T13:00:00Z", scheduled_until: "2026-12-10T15:00:00Z" } });
  expect(activeMaintenance(now)?.id).toBe("m2");
});

it("drops a suggestion once the person was added", () => {
  emit("FRIEND_SUGGESTION_CREATE", { suggested_user: { id: "9", username: "nine" }, reasons: [] });
  expect(useStartupFacts.getState().suggestions.has("9")).toBe(true);
  emit("RELATIONSHIP_ADD", { id: "9", type: 1 });
  expect(useStartupFacts.getState().suggestions.has("9")).toBe(false);
});

it("counts requests and suggestions together, without spam", async () => {
  const { useRelationshipStore } = await import("./relationship");
  const row = (id: string, spam = false) => [id, { id, type: 3, is_spam_request: spam }] as const;
  useRelationshipStore.setState({ relationships: new Map([row("1"), row("2", true)]) as never, v: 5 });
  emit("FRIEND_SUGGESTION_CREATE", { suggested_user: { id: "9", username: "nine" }, reasons: [] });
  expect(getPendingFriendCount()).toBe(2);
});
