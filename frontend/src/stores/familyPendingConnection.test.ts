import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit, onDispatch } from "./dispatcher";
import { useUserStore } from "./user";
import { clearPendingFamilyConnection, getPendingFamilyConnection, setPendingFamilyConnection } from "./familyPendingConnection";

const saved = new Map<string, string>();
const key = (account: string) => `FamilyCenterPendingConnectionStore:${account}`;
beforeEach(() => {
  emit("LOGOUT", null);
  saved.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => { saved.set(key, value); },
    removeItem: (key: string) => { saved.delete(key); },
  });
});
afterEach(() => { emit("LOGOUT", null); vi.unstubAllGlobals(); });
function login(account = "1") {
  useUserStore.setState({ currentUserId: account, authSession: { hash: `login-${account}` } });
}

test("saving a choice persists its owner privately without a public dispatch", () => {
  login();
  const listener = vi.fn(), stop = onDispatch(listener);
  try {
    const choice = setPendingFamilyConnection("123", "private/link");
    expect(getPendingFamilyConnection()).toBe(choice);
    expect(JSON.parse(saved.get(key("1")) ?? "null")).toEqual({ ownerId: "1", teenId: "123", linkCode: "private/link" });
    expect(listener).not.toHaveBeenCalled();
  } finally { stop(); }
});

test("restart restores only the authenticated owner's saved choice", () => {
  saved.set(key("1"), JSON.stringify({ ownerId: "1", teenId: "123", linkCode: "saved" }));
  login();
  expect(getPendingFamilyConnection()).toEqual({ teenId: "123", linkCode: "saved" });
});

test("logout, same-hash reauthentication and switching accounts retire the saved credential", () => {
  login();
  setPendingFamilyConnection("123", "first");
  useUserStore.setState({ authSession: { hash: "login-1" } });
  expect(getPendingFamilyConnection()).toBeNull();
  expect(saved.has(key("1"))).toBe(false);
  setPendingFamilyConnection("123", "second");
  login("2");
  expect(getPendingFamilyConnection()).toBeNull();
  expect(saved.has(key("1"))).toBe(false);
  setPendingFamilyConnection("123", "third");
  emit("LOGOUT", null);
  expect(getPendingFamilyConnection()).toBeNull();
  expect(saved.has(key("2"))).toBe(false);
  login("1");
  expect(getPendingFamilyConnection()).toBeNull();
});

test("a late success cannot clear a replacement token or another teen", () => {
  login();
  const first = setPendingFamilyConnection("123", "first");
  const replacement = setPendingFamilyConnection("123", "replacement");
  if (!first || !replacement) throw new Error("Missing invitation");
  clearPendingFamilyConnection(first);
  expect(getPendingFamilyConnection()).toBe(replacement);
  const other = setPendingFamilyConnection("234", "other");
  clearPendingFamilyConnection(replacement);
  expect(getPendingFamilyConnection()).toBe(other);
  emit("FAMILY_CENTER_PENDING_CONNECTION_CLEAR", null);
  expect(getPendingFamilyConnection()).toBeNull();
});

test.each([
  { ownerId: "2", teenId: "123", linkCode: "wrong-owner" },
  { ownerId: "1", teenId: "1", linkCode: "self" },
  { ownerId: "1", teenId: "../123", linkCode: "invalid" },
  { ownerId: "1", teenId: "18446744073709551616", linkCode: "overflow" },
  { ownerId: "1", teenId: "123", linkCode: "private\ncode" },
  { ownerId: "1", teenId: "123", linkCode: "" },
])("invalid or wrong-owner persisted choices never restore (%#)", (choice) => {
  saved.set(key("1"), JSON.stringify(choice));
  login();
  expect(getPendingFamilyConnection()).toBeNull();
  expect(saved.has(key("1"))).toBe(false);
});

test("unreadable private persistence is removed without logging its contents", () => {
  saved.set(key("1"), '{"linkCode":"private');
  const warn = vi.spyOn(console, "warn");
  login();
  expect(getPendingFamilyConnection()).toBeNull();
  expect(saved.has(key("1"))).toBe(false);
  expect(warn).not.toHaveBeenCalled();
  warn.mockRestore();
});

test("anonymous and self-targeted captures cannot create pending authority", () => {
  expect(setPendingFamilyConnection("123", "anonymous")).toBeNull();
  login();
  expect(setPendingFamilyConnection("1", "self")).toBeNull();
  expect(getPendingFamilyConnection()).toBeNull();
  expect(saved.size).toBe(0);
});
