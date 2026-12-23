import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import type * as PendingConnection from "@/stores/familyPendingConnection";
import type { Embed, Message } from "@/discord/types";
import { t } from "@/i18n";
import { emit } from "@/stores/dispatcher";
import { useUserStore } from "@/stores/user";
import { useChannelStore } from "@/stores/channel";
import { useLurkingStore } from "@/stores/lurking";
import { clearPendingFamilyConnection, setPendingFamilyConnection } from "@/stores/familyPendingConnection";
import { closeSettings, useSettingsModal } from "@/views/settings/store";
import { FamilyConnectionCTA } from "./FamilyConnectionCTA";

const harness = vi.hoisted(() => ({
  message: undefined as Message | undefined,
  click: undefined as (() => void) | undefined,
  resume: vi.fn(() => true),
}));
vi.mock("@/views/familyCenter/FamilyPendingConnectionDialog", () => ({ resumeFamilyConnection: harness.resume }));
vi.mock("@/stores/message", () => ({ getMessage: () => harness.message, useMessage: () => harness.message }));
vi.mock("@/stores/familyPendingConnection", async (original) => {
  const actual = await original<typeof PendingConnection>();
  return { ...actual, usePendingFamilyConnection: actual.getPendingFamilyConnection };
});
vi.mock("@/components/common", () => ({ Button: ({ children, onClick }: { children: ReactNode; onClick: () => void }) => {
  harness.click = onClick;
  return <button>{children}</button>;
} }));
const sender = { id: "643945264868098049", username: "Discord", discriminator: "0000", avatar: null, system: true, bot: true, global_name: null };
function notification(ctas = "connect_to_teen", type = "age_verification_system_notification", fields?: Embed["fields"]) {
  harness.message = { id: "10", channel_id: "20", author: sender, embeds: [{ type, fields: fields ?? [{ name: "ctas", value: ctas }] }] } as Message;
}
function render() {
  for (const store of [useLurkingStore, useUserStore]) Object.assign(store.getInitialState(), store.getState());
  return renderToStaticMarkup(<FamilyConnectionCTA channelId="20" messageId="10" />);
}
beforeEach(() => {
  emit("LOGOUT", null);
  useUserStore.setState({ currentUserId: "1", authSession: { hash: "cta" } });
  useChannelStore.setState({ channels: new Map([["20", { id: "20", type: 1, recipients: [sender] }]]) });
  useLurkingStore.setState({ connected: true });
  setPendingFamilyConnection("123", "private");
  harness.resume.mockReset().mockReturnValue(true);
  harness.click = undefined;
  notification();
});
afterEach(() => { closeSettings(); emit("LOGOUT", null); });

test("the native notification CTA resumes review only after an explicit click", () => {
  expect(render()).toContain(t("n8a49k"));
  expect(render()).not.toContain("private");
  expect(harness.resume).not.toHaveBeenCalled();
  harness.click?.();
  expect(harness.resume).toHaveBeenCalledOnce();
});

test.each(["retry,connect_to_teen", "connect_to_teen,retry", "connect_to_teen_extra", " connect_to_teen", "CONNECT_TO_TEEN", ""])("native comma-separated CTA parsing rejects %s", (ctas) => {
  notification(ctas);
  expect(render()).toBe("");
});

test("only the first native embed and first ctas field determine eligibility", () => {
  notification("connect_to_teen", "rich");
  harness.message?.embeds.push({ type: "age_verification_system_notification", fields: [{ name: "ctas", value: "connect_to_teen" }] });
  expect(render()).toBe("");
  notification("", undefined, [{ name: "ctas", value: "retry" }, { name: "ctas", value: "connect_to_teen" }]);
  expect(render()).toBe("");
  notification("", undefined, [{ name: "content_type", value: "connect_to_teen" }]);
  expect(render()).toBe("");
});

test("removed, missing or account-owned pending choices never render a connection action", () => {
  clearPendingFamilyConnection();
  expect(render()).toBe("");
  setPendingFamilyConnection("123", "private");
  useUserStore.setState({ currentUserId: "2" });
  expect(render()).toBe("");
});

test("a notification edit or deletion retires its displayed click action", () => {
  render();
  const click = harness.click;
  notification("retry");
  click?.();
  harness.message = undefined;
  click?.();
  expect(harness.resume).not.toHaveBeenCalled();
});

test.each(["account", "session", "code", "teen"])("a changed %s cannot transfer the click to another invitation", (reason) => {
  expect(render()).toContain(t("n8a49k"));
  const click = harness.click;
  if (reason === "account") useUserStore.setState({ currentUserId: "2" });
  if (reason === "session") useUserStore.setState({ authSession: { hash: "cta" } });
  if (reason === "code" || reason === "teen") setPendingFamilyConnection(reason === "code" ? "123" : "234", "new");
  click?.();
  expect(harness.resume).not.toHaveBeenCalled();
  expect(useSettingsModal.getState().open).toBe(false);
});

test("a pending choice cleared after rendering falls back to native Family Center settings", () => {
  render();
  clearPendingFamilyConnection();
  harness.resume.mockReturnValue(false);
  harness.click?.();
  expect(useSettingsModal.getState()).toMatchObject({ open: true, requested: "family-center" });
});
