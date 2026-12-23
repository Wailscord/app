import { beforeEach, expect, test, vi } from "vitest";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } });

const { emit } = await import("./dispatcher");
const { clearVerification, isKeyVerified, verifyKey } = await import("./voiceVerification");
const { useUserStore } = await import("./user");

function login(id: string) {
  useUserStore.setState({ currentUserId: id });
  emit("READY", { user: { id }, guilds: [], private_channels: [], relationships: [] });
}

beforeEach(() => { store.clear(); login("1"); });

test("a lasting device survives a restart, but a key for one call never reaches storage", () => {
  verifyKey("1", "2", "device", true);
  verifyKey("1", "3", "one-call", false);
  expect([...store.values()].join()).not.toContain("one-call");
  login("1");
  expect(isKeyVerified("2", "device")).toBe(true);
  expect(isKeyVerified("2", "other")).toBe(false);
});

test("verification belongs to the account that confirmed it", () => {
  verifyKey("1", "2", "device", true);
  login("9");
  expect(isKeyVerified("2", "device")).toBe(false);
  verifyKey("1", "2", "late", true);
  expect(isKeyVerified("2", "late")).toBe(false);
  login("1");
  expect(isKeyVerified("2", "device")).toBe(true);
});

test("one device or every device of a user can be cleared", () => {
  verifyKey("1", "2", "a", true);
  verifyKey("1", "2", "b", true);
  clearVerification("1", "2", "a");
  expect([isKeyVerified("2", "a"), isKeyVerified("2", "b")]).toEqual([false, true]);
  clearVerification("1", "2");
  expect(isKeyVerified("2", "b")).toBe(false);
});
