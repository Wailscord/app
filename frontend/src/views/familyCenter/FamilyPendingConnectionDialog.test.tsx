import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { PendingFamilyConnection } from "@/stores/familyPendingConnection";
import { clearPendingFamilyConnection, getPendingFamilyConnection, setPendingFamilyConnection } from "@/stores/familyPendingConnection";
import { emit } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { useContributions } from "@/extensions/registry";
import { resumeFamilyConnection } from "./FamilyPendingConnectionDialog";

const harness = vi.hoisted(() => ({
  close: undefined as (() => void) | undefined,
  current: undefined as (() => boolean) | undefined,
  invitation: undefined as PendingFamilyConnection | undefined,
}));
vi.mock("./FamilyConnectionDialog", () => ({ FamilyConnectionDialog: ({ invitation, onClose, isCurrent }: {
  invitation: PendingFamilyConnection; onClose(): void; isCurrent(): boolean;
}) => {
  harness.close = onClose;
  harness.current = isCurrent;
  harness.invitation = invitation;
  return <section>Review invitation</section>;
} }));
function render() {
  const modal = useContributions.getState().modals.at(-1);
  return modal ? renderToStaticMarkup(modal.render(modal.close)) : "";
}
beforeEach(() => {
  emit("LOGOUT", null);
  useUserStore.setState({ currentUserId: "1", authSession: { hash: "resume" } });
  useLurkingStore.setState({ connected: true, sessionId: "resume", generation: useLurkingStore.getState().generation + 1 });
  setPendingFamilyConnection("123", "private");
  harness.close = undefined;
  harness.current = undefined;
  harness.invitation = undefined;
});
afterEach(() => { harness.close?.(); emit("LOGOUT", null); });

test("explicit resume opens one modal over the existing view and closing keeps the saved choice", () => {
  const before = useContributions.getState().modals.length;
  expect(resumeFamilyConnection()).toBe(true);
  expect(render()).toBe("<section>Review invitation</section>");
  expect(harness.current?.()).toBe(true);
  expect(harness.invitation).toBe(getPendingFamilyConnection());
  expect(resumeFamilyConnection()).toBe(true);
  render();
  expect(useContributions.getState().modals).toHaveLength(before + 1);
  harness.close?.();
  expect(useContributions.getState().modals).toHaveLength(before);
  expect(harness.current?.()).toBe(false);
  expect(getPendingFamilyConnection()).toEqual({ teenId: "123", linkCode: "private" });
});

test.each(["logout", "account", "reauth", "gateway", "replacement"])("a resumed modal retires immediately on %s", (change) => {
  const before = useContributions.getState().modals.length;
  resumeFamilyConnection();
  render();
  if (change === "logout") emit("LOGOUT", null);
  if (change === "account") useUserStore.setState({ currentUserId: "2" });
  if (change === "reauth") useUserStore.setState({ authSession: { hash: "resume" } });
  if (change === "gateway") useLurkingStore.setState({ connected: false });
  if (change === "replacement") setPendingFamilyConnection("123", "replacement");
  expect(useContributions.getState().modals).toHaveLength(before);
  expect(harness.current?.()).toBe(false);
  if (change === "replacement") expect(getPendingFamilyConnection()?.linkCode).toBe("replacement");
});

test("successful request clearing preserves the modal's reviewed identity for its sent result", () => {
  const invitation = getPendingFamilyConnection();
  resumeFamilyConnection();
  render();
  clearPendingFamilyConnection();
  expect(render()).toBe("<section>Review invitation</section>");
  expect(harness.invitation).toBe(invitation);
  expect(harness.current?.()).toBe(true);
});

test("the overlay registry closing a modal also retires its pending request authority", () => {
  resumeFamilyConnection();
  render();
  useContributions.getState().modals.at(-1)?.close();
  expect(harness.current?.()).toBe(false);
  expect(getPendingFamilyConnection()).not.toBeNull();
});

test("there is no resume modal when the account has no pending choice", () => {
  clearPendingFamilyConnection();
  const before = useContributions.getState().modals.length;
  expect(resumeFamilyConnection()).toBe(false);
  expect(useContributions.getState().modals).toHaveLength(before);
});
