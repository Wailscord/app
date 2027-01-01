import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import type * as React from "react";
import { t } from "@/i18n";
import { emit } from "@/stores/dispatcher";
import { useUserStore } from "@/stores/user";
import { useLurkingStore } from "@/stores/lurking";
import { getPendingFamilyConnection, setPendingFamilyConnection } from "@/stores/familyPendingConnection";
import { useFamilyCenter } from "@/stores/familyCenter";
import { FamilyConnectionDialog } from "./FamilyConnectionDialog";

const harness = vi.hoisted(() => ({
  step: null as unknown,
  effect: null as (() => void | (() => void)) | null,
  route: {} as { name?: string; connection?: { teenId: string; linkCode: string } },
  buttons: new Map<string, () => void>(),
  request: vi.fn(),
}));
vi.mock("react", async (original) => {
  const actual = await original<typeof React>();
  return {
    ...actual,
    useLayoutEffect: (effect: () => void | (() => void)) => { harness.effect = effect; },
    useState: (initial: unknown) => {
      if (initial && typeof initial === "object" && "kind" in initial) {
        return [harness.step ?? initial, (value: unknown) => { harness.step = typeof value === "function" ? value(harness.step) : value; }];
      }
      return actual.useState(initial);
    },
  };
});
vi.mock("@/platform/native", () => ({ DiscordService: { request: harness.request }, proxied: (url: string) => url }));
vi.mock("@/router", () => ({ getRoute: () => harness.route, channelPath: () => "/channels/@me", navigate: vi.fn() }));
vi.mock("@/stores/actions/ageGroup", () => ({ watchGuardianAge: () => ({ close: vi.fn(), cancel: vi.fn(), complete: vi.fn() }) }));
vi.mock("./AgeVerification", () => ({ AgeVerification: () => null }));
vi.mock("./Connections", () => ({ FamilyDisclosure: () => <p>Disclosure</p> }));
vi.mock("@/components/common/IllustratedModal", () => ({
  IllustratedModal: ({ title, subtitle, footer }: Record<"title" | "subtitle" | "footer", ReactNode>) => <section>{title}{subtitle}{footer}</section>,
}));
vi.mock("@/components/common", () => ({
  Avatar: () => null,
  Spinner: () => <span>Loading</span>,
  Heading: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  Text: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Modal: ({ children, title, subtitle, footer, footerInput }: Record<"children" | "title" | "subtitle" | "footer" | "footerInput", ReactNode>) => <section>{title}{subtitle}{children}{footerInput}{footer}</section>,
  Button: ({ children, onClick, disabled }: { children?: ReactNode; onClick: () => void; disabled?: boolean }) => {
    if (!disabled) harness.buttons.set(String(children), onClick);
    return <button disabled={disabled}>{children}</button>;
  },
}));

let close: (() => void) | undefined;
const invitation = () => {
  const pending = getPendingFamilyConnection();
  if (!pending) throw new Error("Missing invitation");
  return pending;
};
function render() {
  harness.buttons.clear();
  return renderToStaticMarkup(<FamilyConnectionDialog invitation={harness.route.connection ?? invitation()} onClose={() => undefined} />);
}
async function settle() { for (let i = 0; i < 40; i++) await Promise.resolve(); }
async function mount() {
  render();
  const cleanup = harness.effect?.();
  close = typeof cleanup === "function" ? cleanup : undefined;
  await settle();
  return render();
}
function send() {
  const button = harness.buttons.get(t("ISg34l"));
  if (!button) throw new Error("Request is not available");
  button();
}
beforeEach(() => {
  emit("LOGOUT", null);
  harness.step = null;
  harness.effect = null;
  close = undefined;
  useUserStore.setState({ currentUserId: "1", authSession: { hash: "dialog-login" } });
  useLurkingStore.setState({ generation: useLurkingStore.getState().generation + 1, sessionId: "dialog", connected: true });
  useFamilyCenter.setState({ ageGroup: "adult" });
  harness.route = { name: "family-center", connection: setPendingFamilyConnection("123", "private") ?? undefined };
  harness.request.mockReset().mockImplementation(async (method: string) => ({ status: 200, body: method === "GET" ? { ready: {}, teen_identity: { id: "123", username: "Teen" } } : { linked_users: [] } }));
});
afterEach(() => { close?.(); emit("LOGOUT", null); });

test("review never sends implicitly, and an explicitly successful request clears the saved choice", async () => {
  expect(await mount()).toContain(t("ISg34l"));
  expect(harness.request.mock.calls.map(([method]) => method)).toEqual(["GET"]);
  expect(getPendingFamilyConnection()).not.toBeNull();
  send();
  await settle();
  expect(render()).toContain(t("EpwfZl"));
  expect(getPendingFamilyConnection()).toBeNull();
  expect(harness.request.mock.calls.map(([method]) => method)).toEqual(["GET", "POST"]);
});

test("failed explicit requests retain the choice and do not claim success", async () => {
  await mount();
  harness.request.mockResolvedValueOnce({ status: 500, body: {} });
  send();
  await settle();
  expect(render()).toContain(t("nGX8Co"));
  expect(render()).not.toContain(t("EpwfZl"));
  expect(getPendingFamilyConnection()).toEqual({ teenId: "123", linkCode: "private" });
});

test.each(["invalid_link_code", "verified_teen_blocked", "requires_adult_verification"])("%s never offers a request or sends a link", async (kind) => {
  harness.request.mockResolvedValueOnce({ status: 200, body: { [kind]: {} } });
  const html = await mount();
  expect(html).not.toContain(t("ISg34l"));
  expect(harness.request.mock.calls.map(([method]) => method)).toEqual(["GET"]);
});

test("a restricted teen account cannot even inspect an invitation", async () => {
  useFamilyCenter.setState({ ageGroup: "teen" });
  await mount();
  expect(harness.request).not.toHaveBeenCalled();
  expect(harness.buttons.has(t("ISg34l"))).toBe(false);
});

test.each(["replacement", "account", "logout", "unmount"])("late successful responses cannot clear or acknowledge a newer choice after %s", async (change) => {
  await mount();
  let finish: ((value: unknown) => void) | undefined;
  harness.request.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  send();
  await settle();
  if (change === "replacement") setPendingFamilyConnection("123", "replacement");
  if (change === "account") useUserStore.setState({ currentUserId: "2", authSession: { hash: "other" } });
  if (change === "logout") emit("LOGOUT", null);
  if (change === "unmount") close?.();
  if (!finish) throw new Error("Request did not start");
  finish({ status: 200, body: { linked_users: [] } });
  await settle();
  expect(render()).not.toContain(t("EpwfZl"));
  if (change === "replacement") expect(getPendingFamilyConnection()?.linkCode).toBe("replacement");
  if (change === "account" || change === "logout") expect(getPendingFamilyConnection()).toBeNull();
});

test("a late prerequisite response cannot authorize a replacement token", async () => {
  let finish: ((value: unknown) => void) | undefined;
  harness.request.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  await mount();
  setPendingFamilyConnection("123", "replacement");
  if (!finish) throw new Error("Prerequisite read did not start");
  finish({ status: 200, body: { ready: {}, teen_identity: { id: "123", username: "Teen" } } });
  await settle();
  expect(render()).not.toContain(t("ISg34l"));
  expect(harness.request.mock.calls.map(([method]) => method)).toEqual(["GET"]);
  expect(getPendingFamilyConnection()?.linkCode).toBe("replacement");
});

test("a displayed request action loses authority when its teen or token is replaced", async () => {
  await mount();
  setPendingFamilyConnection("234", "new");
  send();
  await settle();
  expect(harness.request.mock.calls.map(([method]) => method)).toEqual(["GET"]);
  expect(getPendingFamilyConnection()).toEqual({ teenId: "234", linkCode: "new" });
});
