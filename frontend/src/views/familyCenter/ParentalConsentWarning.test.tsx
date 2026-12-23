import { Children, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME, U } from "@/platform/mock/fixtures/users";
import { emit } from "@/stores/dispatcher";
import { presentFamilyConsentWarning, useFamilyCenter } from "@/stores/familyCenter";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { ParentalConsentWarning } from "./ParentalConsentWarning";
import { LinkStatus, LinkType } from "./types";

const actions = vi.hoisted(() => ({ dismiss: vi.fn(), settings: vi.fn(), entry: vi.fn(), request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: { request: actions.request }, proxied: (url: string) => url }));
vi.mock("@/stores/discovery", () => ({ DiscoveryContent: { PARENTAL_CONSENT_GRACE_WARNING: 762 }, dismissDiscoveryContent: actions.dismiss }));
vi.mock("@/components/common", () => ({ Modal: "dialog", Button: "button", Heading: "h2", Text: "span" }));
vi.mock("@/components/common/Modal", () => ({ useModalOpen: () => false }));
vi.mock("@/views/settings/store", () => ({ openSettings: actions.settings, closeSettings: vi.fn() }));
vi.mock("@/views/menus/shared", () => ({ openModal: actions.entry }));
vi.mock("./FamilyInviteActions", () => ({ FamilyConnectionEntry: "family-connection-entry" }));
vi.mock("react", async (original) => ({
  ...await original<object>(), useRef: (current: unknown) => ({ current }),
  useLayoutEffect: (setup: () => void) => setup(),
}));

type Dialog = ReactElement<{ onClose(): void; onClosing(): void; children: ReactNode }>;
type Action = ReactElement<{ onClick(): void }>;
function mount() {
  const presentation = presentFamilyConsentWarning();
  if (!presentation) throw new Error("Missing warning");
  const onClose = vi.fn();
  const dialog = ParentalConsentWarning({ presentation, onClose }) as Dialog;
  const group = Children.toArray(dialog.props.children)[2] as ReactElement<{ children: ReactNode }>;
  const buttons = Children.toArray(group.props.children) as Action[];
  return { presentation, dialog, buttons, onClose };
}

beforeEach(() => {
  emit("LOGOUT", null);
  useUserStore.setState({ currentUserId: ME.id, users: new Map([[ME.id, ME], [U.nova.id, U.nova]]), authSession: { hash: "warning-modal" } });
  useLurkingStore.setState({ connected: true, sessionId: "warning-modal", generation: useLurkingStore.getState().generation + 1 });
  emit("READY", { user: ME, guilds: [], linked_users: [], session_id: "warning-modal", user_settings: {} });
  const day = new Date(); day.setHours(0, 0, 0, 0);
  useFamilyCenter.setState({ warningAccount: ME.id, warning: { in_grace: true, days_remaining: 0, surfaces: ["modal"] },
    users: new Map([[U.nova.id, U.nova]]), lastWarningFetchDayStart: day.getTime(), lastModalShownDayStart: null });
  actions.dismiss.mockReset().mockResolvedValue(undefined);
  actions.settings.mockReset();
  actions.entry.mockReset();
  actions.request.mockReset();
});
afterEach(() => { emit("LOGOUT", null); });

test("the warning is marked only when displayed and its primary action opens the explicit connection entry", () => {
  expect(useFamilyCenter.getState().lastModalShownDayStart).toBeNull();
  const { buttons, onClose } = mount();
  expect(presentFamilyConsentWarning()).toBeNull();
  buttons[0].props.onClick();
  expect(onClose).toHaveBeenCalledOnce();
  expect(actions.dismiss).toHaveBeenCalledExactlyOnceWith(762);
  expect(actions.settings).not.toHaveBeenCalled();
  const entry = actions.entry.mock.calls[0][0] as (close: () => void) => ReactElement;
  expect(entry(vi.fn()).type).toBe("family-connection-entry");
  expect(actions.request).not.toHaveBeenCalled();
});

test("an incoming parent request arriving while open sends the primary action to the actual Requests tab", () => {
  const { buttons } = mount();
  emit("CURRENT_USER_UPDATE", { user: { id: ME.id, linked_users: [{ user_id: U.nova.id, requestor_id: U.nova.id,
    link_type: LinkType.Parent, link_status: LinkStatus.Pending, created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z" }] } });
  buttons[0].props.onClick();
  expect(useFamilyCenter.getState().tab).toBe("requests");
  expect(actions.settings).toHaveBeenCalledExactlyOnceWith("family-center");
  expect(actions.entry).not.toHaveBeenCalled();
  expect(actions.request).not.toHaveBeenCalled();
});

test("secondary, escape and final close share one native-framework dismissal without opening a connection", () => {
  const { buttons, dialog } = mount();
  dialog.props.onClosing();
  buttons[1].props.onClick();
  dialog.props.onClose();
  buttons[0].props.onClick();
  expect(actions.dismiss).toHaveBeenCalledExactlyOnceWith(762);
  expect(actions.settings).not.toHaveBeenCalled();
  expect(actions.entry).not.toHaveBeenCalled();
});

test.each(["auth", "guardian", "replacement-warning"] as const)("%s retires retained actions without dismissing or navigating for the new state", (change) => {
  const { buttons, dialog } = mount();
  if (change === "auth") useUserStore.setState({ authSession: { hash: "warning-modal" } });
  else if (change === "guardian") emit("CURRENT_USER_UPDATE", { user: { id: ME.id, linked_users: [{ user_id: U.nova.id, requestor_id: U.nova.id,
    link_type: LinkType.Parent, link_status: LinkStatus.Active, created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z" }] } });
  else useFamilyCenter.setState({ warning: { in_grace: false, days_remaining: null, surfaces: [] } });
  buttons[0].props.onClick();
  dialog.props.onClosing();
  dialog.props.onClose();
  expect(actions.dismiss).not.toHaveBeenCalled();
  expect(actions.settings).not.toHaveBeenCalled();
  expect(actions.entry).not.toHaveBeenCalled();
});
