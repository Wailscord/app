import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import type { Message } from "@/discord/types";
import { useChannelStore } from "@/stores/channel";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { AgeVerificationRetryCTA } from "./AgeVerificationRetryCTA";

const state = vi.hoisted(() => ({
  message: undefined as Message | undefined,
  user: { id: "1", age_verification_status: undefined as number | undefined },
  open: vi.fn(),
  review: vi.fn(),
  enabled: false,
  buttons: new Map<string, () => void>(),
}));
vi.mock("@/stores/message", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/stores/message")>();
  return { ...actual, getMessage: () => state.message, useMessage: () => state.message };
});
vi.mock("@/stores/user", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/stores/user")>();
  return { ...actual, getCurrentUser: () => state.user, useCurrentUser: () => state.user };
});
vi.mock("@/views/familyCenter/AgeVerification", () => ({ AgeVerification: () => null }));
vi.mock("@/views/familyCenter/ManualAgeReview", () => ({ openManualAgeReview: state.review }));
vi.mock("@/stores/experiments", async (original) => ({
  ...await original<typeof import("@/stores/experiments")>(),
  useExperimentBucket: (name: string) => name === "2026-07-manual-age-assurance-fallback" && state.enabled ? 1 : 0,
}));
vi.mock("@/components/common", async (original) => ({
  ...await original<typeof import("@/components/common")>(),
  Button: ({ children, disabled, onClick }: { children: string; disabled: boolean; onClick(): void }) => {
    if (!disabled) state.buttons.set(children, onClick);
    return <button disabled={disabled}>{children}</button>;
  },
}));
vi.mock("@/views/menus/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/views/menus/shared")>();
  return { ...actual, openModal: state.open };
});
vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: {}, NativeEvents: { onConnection: () => vi.fn() }, proxied: (url: string) => url }));

const sender = { id: "643945264868098049", username: "Discord", discriminator: "0000", avatar: null, system: true, bot: true, global_name: null };
function notice(ctas = "retry", contentType = "error"): Message {
  return { id: "3", channel_id: "2", author: sender, embeds: [{ type: "age_verification_system_notification", fields: [
    { name: "ctas", value: ctas }, { name: "content_type", value: contentType },
  ] }] } as Message;
}
function render() {
  state.buttons.clear();
  for (const store of [useLurkingStore, useUserStore, useStreamerMode]) Object.assign(store.getInitialState(), store.getState());
  return renderToStaticMarkup(<AgeVerificationRetryCTA channelId="2" messageId="3" />);
}
beforeEach(() => {
  useChannelStore.setState({ channels: new Map([["2", { id: "2", type: 1, recipients: [sender] }]]) });
  useUserStore.setState({ currentUserId: "1", authSession: { hash: "one" } });
  useLurkingStore.setState({ connected: true });
  useStreamerMode.setState({ enabled: false });
  state.message = notice();
  state.user = { id: "1", age_verification_status: undefined };
  state.open.mockClear();
  state.enabled = false;
  state.review.mockClear();
});
afterEach(() => { state.message = undefined; });

test("only an exact retry action on the first notification embed is offered", () => {
  expect(render()).toContain("Retry");
  for (const ctas of ["connect_to_teen", " retry", "RETRY", "retry "]) {
    state.message = notice(ctas);
    expect(render()).toBe("");
  }
  state.message = { ...notice(), embeds: [{ type: "rich" }, ...notice().embeds] };
  expect(render()).toBe("");
  state.message = undefined;
  expect(render()).toBe("");
});

test.each(["tns_set_unconfirmed", "tns_set_unconfirmed_fraud"])("%s uses the native confirmation wording", (contentType) => {
  state.message = notice("retry", contentType);
  expect(render()).toContain("Confirm Age");
  expect(render()).not.toContain(">Retry<");
});

test.each([1, 2, 3, 4, 5])("age status %s preserves the native adult retry restriction", (status) => {
  state.user.age_verification_status = status;
  if (status === 3 || status === 4) expect(render()).toContain("disabled");
  else expect(render()).not.toContain("disabled");
});

test.each(["account", "adult", "withdrawn"])("a %s change before the click cannot open verification", (reason) => {
  render();
  const click = state.buttons.get("Retry");
  assert(click);
  if (reason === "account") state.user = { id: "9", age_verification_status: undefined };
  if (reason === "adult") state.user = { id: "1", age_verification_status: 4 };
  if (reason === "withdrawn") state.message = notice("connect_to_teen");
  click();
  expect(state.open).not.toHaveBeenCalled();
});

test.each(["session", "reconnect", "streamer", "removed", "substituted"])("a late %s change retires an age verification button", (reason) => {
  render();
  const click = state.buttons.get("Retry");
  assert(click);
  if (reason === "session") useUserStore.setState({ authSession: { hash: "one" } });
  if (reason === "reconnect") useLurkingStore.setState((s) => ({ generation: s.generation + 1 }));
  if (reason === "streamer") useStreamerMode.setState({ enabled: true, hidePersonalInformation: true });
  if (reason === "removed") useChannelStore.setState({ channels: new Map() });
  if (reason === "substituted") state.message = notice();
  click();
  expect(state.open).not.toHaveBeenCalled();
});

test("manual review needs the assigned experiment, retry, and the exact secondary action", () => {
  state.message = notice("retry,request_manual_review");
  expect(render()).not.toContain("Request Manual Review");
  state.enabled = true;
  for (const actions of ["request_manual_review", "retry", "retry, request_manual_review", "retry,REQUEST_MANUAL_REVIEW"]) {
    state.message = notice(actions);
    expect(render()).not.toContain("Request Manual Review");
  }
  state.message = notice("request_manual_review,retry", "tns_set_unconfirmed");
  expect(render()).toMatch(/Confirm Age.*Request Manual Review/);
  expect(state.review).not.toHaveBeenCalled();
  state.buttons.get("Request Manual Review")?.();
  expect(state.review).toHaveBeenCalledOnce();
  expect(state.open).not.toHaveBeenCalled();
});

test.each([3, 4])("adult status %s disables both verification actions", (status) => {
  state.enabled = true;
  state.user.age_verification_status = status;
  state.message = notice("retry,request_manual_review");
  expect(render().match(/disabled/g)).toHaveLength(2);
});

test.each(["account", "adult", "withdrawn", "retry removed", "deleted"])("manual review rechecks the notification on %s", (change) => {
  state.enabled = true;
  state.message = notice("retry,request_manual_review");
  render();
  const click = state.buttons.get("Request Manual Review");
  assert(click);
  if (change === "account") state.user = { id: "9", age_verification_status: undefined };
  if (change === "adult") state.user.age_verification_status = 3;
  if (change === "withdrawn") state.message = notice();
  if (change === "retry removed") state.message = notice("request_manual_review");
  if (change === "deleted") state.message = undefined;
  click();
  expect(state.review).not.toHaveBeenCalled();
});
