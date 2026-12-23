import { Children, isValidElement, type FunctionComponent, type ReactElement, type ReactNode, type SetStateAction } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CurrentUser } from "@/discord/types";
import type { AccountCredentialAction, AccountCredentialsHostProps } from "./AccountCredentials";
import { AccountPage } from "./Account";

type Effect = { setup(): void | (() => void); cleanup?: void | (() => void) };
type Frame = { slots: unknown[]; cursor: number; effects: Effect[] };
const harness = vi.hoisted(() => ({
  frame: { slots: [], cursor: 0, effects: [] } as Frame,
  user: { id: "account-a", username: "account", discriminator: "0", global_name: null, avatar: null } as CurrentUser,
  state: { currentUserId: "account-a", authSession: { hash: "session-a" } as { hash: string } | null },
  session: { generation: 1 },
  listeners: new Set<() => void>(),
  sessionListeners: new Set<() => void>(),
  subpage: "mfa" as string | null,
  completeRemoval: vi.fn<(accountId: string, action: "disable" | "delete") => Promise<void>>(),
}));
vi.mock("react", async (original) => ({
  ...await original<object>(),
  useState<T,>(initial: T | (() => T)) {
    const frame = harness.frame;
    const index = frame.cursor++;
    if (!(index in frame.slots)) frame.slots[index] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [frame.slots[index], (next: SetStateAction<T>) => { frame.slots[index] = typeof next === "function" ? (next as (value: T) => T)(frame.slots[index] as T) : next; }];
  },
  useRef<T,>(initial: T) {
    const frame = harness.frame;
    const index = frame.cursor++;
    return frame.slots[index] ??= { current: initial };
  },
  useEffect(setup: Effect["setup"]) {
    const frame = harness.frame;
    const index = frame.cursor++;
    if (!(index in frame.slots)) {
      const effect = { setup };
      frame.slots[index] = effect;
      frame.effects.push(effect);
    }
  },
}));
vi.mock("@/stores", () => ({
  useCurrentUser: () => harness.user,
  useUserStore: Object.assign((select: (state: typeof harness.state) => unknown) => select(harness.state), {
    getState: () => harness.state,
    subscribe: (listener: () => void) => { harness.listeners.add(listener); return () => harness.listeners.delete(listener); },
  }),
  useGuilds: vi.fn(), useGuild: vi.fn(), useMember: vi.fn(), useSelectedGuildId: vi.fn(),
}));
vi.mock("@/stores/lurking", () => ({
  useLurkingStore: Object.assign((select: (state: typeof harness.session) => unknown) => select(harness.session), {
    getState: () => harness.session,
    subscribe: (listener: () => void) => { harness.sessionListeners.add(listener); return () => harness.sessionListeners.delete(listener); },
  }),
}));
vi.mock("@/platform/native", () => ({ AppService: { completeAccountRemoval: harness.completeRemoval } }));
vi.mock("@/components/common", () => ({ Avatar: "avatar", Button: "button", EmptyState: "empty", TabBar: "tabs", Text: "text", TextInput: "input", TextArea: "textarea", Select: "select", Heading: "heading", cx: vi.fn(), useEscapeLayer: vi.fn() }));
vi.mock("@/icons", () => ({ LockIcon: "lock" }));
vi.mock("@/stores/actions/account", () => ({ saveProfile: vi.fn() }));
vi.mock("@/views/profile/profileStore", () => ({ profileImages: vi.fn(), profilePronouns: vi.fn(), useUserProfile: vi.fn() }));
vi.mock("./ProfilePreview", () => ({ ProfilePreview: "profile-preview" }));
vi.mock("./ProfileCollectibles", () => ({ ProfileCollectibles: "profile-collectibles" }));
vi.mock("./profileWear", () => ({ useProfileWear: vi.fn() }));
vi.mock("@/views/profile/UserProfileModal", () => ({ openUserProfileModal: vi.fn() }));
vi.mock("@/views/profile/useAvatarPalette", () => ({ useAvatarPalette: vi.fn() }));
vi.mock("@/utils", () => ({ defaultAvatarURL: vi.fn(), displayAvatarURL: vi.fn(), userBannerURL: vi.fn(), memberBannerURL: vi.fn() }));
vi.mock("@/views/familyCenter", () => ({ FamilyCenterPage: "family-center" }));
vi.mock("./AccountInfo", () => ({ AccountInfo: "account-info" }));
vi.mock("./AccountCredentials", () => ({ AccountCredentialsHost: "credentials" }));
vi.mock("./AccountSecurity", () => ({ AccountSecurityPage: "security" }));
vi.mock("./AccountStanding", () => ({ AccountStandingSummary: "standing-summary", AccountStandingPage: "standing" }));
vi.mock("./FamilyCenterSummary", () => ({ FamilyCenterSummary: "family-summary" }));
vi.mock("./ProfileColorSettings", () => ({ ProfileColorSettings: "profile-colors" }));
vi.mock("./profileUpsells", () => ({ BadgesSetting: "badges", NoServers: "no-servers", ServerProfileGate: "gate", ServerProfileHelp: "help", ShopBanner: "shop" }));
vi.mock("./TryNitro", () => ({ TryNitro: "try-nitro" }));
vi.mock("./prefs", () => ({ settingError: vi.fn() }));
vi.mock("@/stores/copyRefresh", () => ({ refreshed: (key: string) => key }));
vi.mock("@/stores/discovery", () => ({ DiscoveryContent: {}, dismissDiscoveryContent: vi.fn(), useDiscoveryContentDismissed: vi.fn() }));
vi.mock("@/stores/permission", () => ({ useCan: vi.fn() }));
vi.mock("./ProfileImagePicker", () => ({ ProfileImagePicker: "profile-images" }));
vi.mock("./LoggedInDevices", () => ({ DeviceSummary: "device-summary", LoggedInDevices: "devices" }));
vi.mock("@/i18n", () => ({ t: (key: string) => key }));
vi.mock("./ui", () => ({ Category: "category", Panel: "panel", ButtonSetting: "button-setting", NavigatorSetting: "navigator" }));
vi.mock("./navigation", () => ({ useSettingsNavigation: () => ({ subpage: harness.subpage, navigate: vi.fn() }) }));
vi.mock("./streamerMode", () => ({ hidePersonalInformation: vi.fn(), useStreamerMode: vi.fn() }));
vi.mock("./store", () => ({ useSettingsModal: vi.fn() }));

function* elements(node: ReactNode): Generator<ReactElement<Record<string, unknown>>> {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<Record<string, unknown>>(child)) continue;
    yield child;
    yield* elements(child.props.children as ReactNode);
  }
}
function find<P>(node: ReactNode, predicate: (element: ReactElement<Record<string, unknown>>) => boolean): ReactElement<P> {
  const element = Array.from(elements(node)).find(predicate);
  if (!element) throw new Error("Account control was not rendered");
  return element as ReactElement<P>;
}
const mounted: { unmount(): void }[] = [];
function mount() {
  const frame: Frame = { slots: [], cursor: 0, effects: [] };
  const page = AccountPage() as ReactElement<Record<string, unknown>>;
  function render() {
    harness.frame = frame;
    frame.cursor = 0;
    return (page.type as FunctionComponent<Record<string, unknown>>)(page.props) as ReactNode;
  }
  render();
  for (const effect of frame.effects) effect.cleanup = effect.setup();
  const view = {
    render,
    unmount() { for (const effect of frame.effects) { effect.cleanup?.(); effect.cleanup = undefined; } },
    addPhone: () => find<{ onAddPhone(): Promise<string> }>(render(), (element) => typeof element.props.onAddPhone === "function").props.onAddPhone(),
    credentials: () => find<Required<AccountCredentialsHostProps>>(render(), (element) => element.type === "credentials").props,
    edit(action: AccountCredentialAction) {
      find<{ edit(action: AccountCredentialAction): void }>(render(), (element) => element.type === "account-info").props.edit(action);
    },
  };
  mounted.push(view);
  return view;
}
function publish() { for (const listener of harness.listeners) listener(); }

beforeEach(() => {
  harness.user = { id: "account-a", username: "account", discriminator: "0", global_name: null, avatar: null };
  harness.state = { currentUserId: "account-a", authSession: { hash: "session-a" } };
  harness.session = { generation: 1 };
  harness.subpage = "mfa";
  harness.completeRemoval.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { for (const view of mounted.splice(0)) view.unmount(); });

test("the SMS prerequisite waits for canonical phone verification while its credentials dialog remains on the security subpage", async () => {
  const view = mount();
  let verified = false;
  const pending = view.addPhone().then((phone) => { verified = true; return phone; });
  const dialog = view.credentials();
  expect(dialog.action).toBe("phone");
  harness.user.phone = "+12025550199";
  await Promise.resolve();
  expect(verified).toBe(false);
  dialog.onPhoneVerified("+12025550199");
  harness.user.phone = "+12025550200";
  dialog.onClose();
  await expect(pending).resolves.toBe("+12025550199");
  expect(verified).toBe(true);
});

test("closing without canonical phone verification rejects even when the account now has a phone", async () => {
  const view = mount();
  const pending = expect(view.addPhone()).rejects.toMatchObject({ name: "AbortError" });
  harness.user.phone = "+12025550199";
  view.credentials().onClose();
  await pending;
});

test("superseded phone callbacks cannot complete or close the newer prerequisite", async () => {
  const view = mount();
  const canceled = expect(view.addPhone()).rejects.toMatchObject({ name: "AbortError" });
  const old = view.credentials();
  let verified = false;
  const current = view.addPhone().then(() => { verified = true; });
  await canceled;
  old.onClose();
  old.onPhoneVerified("+12025550190");
  await Promise.resolve();
  expect(verified).toBe(false);
  const next = view.credentials();
  next.onPhoneVerified("+12025550199");
  next.onClose();
  await current;
});

test.each(["account", "auth-session", "same-hash", "connection"] as const)("%s replacement aborts the pending phone prerequisite and invalidates retained verification", async (change) => {
  const view = mount();
  const pending = expect(view.addPhone()).rejects.toMatchObject({ name: "AbortError" });
  const old = view.credentials();
  if (change === "account") harness.state.currentUserId = "account-b";
  else if (change === "auth-session") harness.state.authSession = { hash: "session-b" };
  else if (change === "same-hash") harness.state.authSession = { hash: "session-a" };
  else harness.session.generation++;
  if (change === "connection") for (const listener of harness.sessionListeners) listener();
  else publish();
  old.onPhoneVerified("+12025550190");
  await pending;
  await expect(view.addPhone()).rejects.toMatchObject({ name: "AbortError" });
});

test("settings unmount rejects the prerequisite and late callers cannot reopen the dialog", async () => {
  const view = mount();
  const pending = expect(view.addPhone()).rejects.toMatchObject({ name: "AbortError" });
  const old = view.credentials();
  view.unmount();
  old.onPhoneVerified("+12025550190");
  old.onClose();
  await pending;
  await expect(view.addPhone()).rejects.toMatchObject({ name: "AbortError" });
});

test("native account removal waits for cleanup and propagates cleanup failure without dismissing the dialog", async () => {
  harness.subpage = null;
  const view = mount();
  view.edit("disable");
  const dialog = view.credentials();
  expect(harness.completeRemoval).not.toHaveBeenCalled();
  const error = new Error("Native cleanup failed");
  harness.completeRemoval.mockRejectedValueOnce(error);
  await expect(dialog.onAccountRemoved({ accountId: "account-a", action: "disable" })).rejects.toBe(error);
  expect(view.credentials().action).toBe("disable");
  let finish: () => void = () => { throw new Error("Native cleanup was not requested"); };
  harness.completeRemoval.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  let completed = false;
  const completion = Promise.resolve(dialog.onAccountRemoved({ accountId: "account-a", action: "delete" })).then(() => { completed = true; });
  await Promise.resolve();
  await Promise.resolve();
  expect(completed).toBe(false);
  finish();
  await completion;
  expect(completed).toBe(true);
  expect(harness.completeRemoval.mock.calls).toEqual([["account-a", "disable"], ["account-a", "delete"]]);
});

test("a replaced auth session cannot reactivate a retained removal confirmation when its old hash returns", async () => {
  harness.subpage = null;
  const view = mount();
  view.edit("delete");
  const old = view.credentials();
  harness.state.authSession = { hash: "session-b" };
  publish();
  harness.state.authSession = { hash: "session-a" };
  publish();
  await old.onAccountRemoved({ accountId: "account-a", action: "delete" });
  expect(harness.completeRemoval).not.toHaveBeenCalled();
});

test("stale removal and close callbacks cannot affect a newly selected account", async () => {
  harness.subpage = null;
  const oldView = mount();
  oldView.edit("delete");
  const old = oldView.credentials();
  harness.user = { ...harness.user, id: "account-b" };
  harness.state = { currentUserId: "account-b", authSession: { hash: "session-b" } };
  publish();
  const current = mount();
  current.edit("password");
  old.onClose();
  await old.onAccountRemoved({ accountId: "account-a", action: "delete" });
  await current.credentials().onAccountRemoved({ accountId: "account-a", action: "delete" });
  expect(current.credentials().action).toBe("password");
  expect(harness.completeRemoval).not.toHaveBeenCalled();
});
