import { beforeEach, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type * as React from "react";
import type { ReactNode } from "react";
import type * as TestMode from "@/stores/testMode";
import type { ApplicationRecord } from "@/discord/games";
import { t } from "@/i18n";
import { useUserStore } from "@/stores/user";
import { isApplicationInTestMode, resetApplicationTestMode, useApplicationTestMode } from "@/stores/testMode";
import { emit } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { ApplicationTestModeDialog, ApplicationTestModeSetting } from "./ApplicationTestMode";
import { AdvancedPage } from "./Appearance";

const harness = vi.hoisted(() => ({
  states: [] as unknown[], cursor: 0, developer: false,
  buttons: new Map<string, () => void>(), inputs: new Map<string, (value: string) => void>(),
  select: undefined as ((value: "localhost" | "proxy") => void) | undefined,
  toggle: undefined as ((value: boolean) => void) | undefined,
  dismiss: undefined as (() => void) | undefined,
  authorize: vi.fn(), reset: vi.fn(), clearError: vi.fn(), request: vi.fn(),
  realAuthorize: undefined as typeof TestMode.authorizeApplicationTestMode | undefined,
  application: undefined as ApplicationRecord | undefined,
}));
vi.mock("react", async (original) => ({
  ...await original<typeof React>(),
  useState: (initial: unknown) => {
    const index = harness.cursor++;
    if (!(index in harness.states)) harness.states[index] = typeof initial === "function" ? initial() : initial;
    return [harness.states[index], (value: unknown) => { harness.states[index] = typeof value === "function" ? value(harness.states[index]) : value; }];
  },
}));
vi.mock("@/platform/native", () => ({ DiscordService: { request: harness.request }, proxied: (url: string) => url }));
vi.mock("@/stores", async (original) => ({ ...await original<object>(), useUserSetting: () => harness.developer }));
vi.mock("@/stores/testMode", async (original) => {
  const actual = await original<typeof TestMode>();
  harness.realAuthorize = actual.authorizeApplicationTestMode;
  harness.reset.mockImplementation(actual.resetApplicationTestMode);
  harness.clearError.mockImplementation(actual.resetApplicationTestModeError);
  return {
    ...actual,
    authorizeApplicationTestMode: harness.authorize,
    resetApplicationTestMode: harness.reset,
    resetApplicationTestModeError: harness.clearError,
  };
});
vi.mock("./controls", () => ({ ProtoToggle: () => null, ProtoSelect: () => null }));
vi.mock("./ui", () => ({
  Panel: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  Category: ({ children }: { children: ReactNode }) => <section>{children}</section>,
  ToggleSetting: ({ title, value, onChange }: { title: string; value: boolean; onChange(value: boolean): void }) => {
    harness.toggle = onChange;
    return <button role="switch" aria-checked={value}>{title}</button>;
  },
  SliderSetting: () => null, RadioSetting: () => null, SelectSetting: () => null, SettingRow: () => null, FieldSet: () => null,
}));
vi.mock("@/components/common", () => ({
  Modal: ({ children, footer, onClose }: { children: ReactNode; footer: ReactNode; onClose(): void }) => {
    harness.dismiss = onClose;
    return <section>{children}{footer}</section>;
  },
  Button: ({ children, onClick, disabled, submitting }: { children: ReactNode; onClick(): void; disabled?: boolean; submitting?: boolean }) => {
    if (!disabled) harness.buttons.set(String(children), onClick);
    return <button disabled={disabled} aria-busy={submitting}>{children}</button>;
  },
  TextInput: ({ label, value, onChange, disabled, error }: { label: string; value: string; onChange(value: string): void; disabled?: boolean; error?: string }) => {
    if (!disabled) harness.inputs.set(label, onChange);
    return <label>{label}<input value={value} disabled={disabled} readOnly />{error}</label>;
  },
  Select: ({ value, disabled, onChange }: { value: string; disabled: boolean; onChange(value: "localhost" | "proxy"): void }) => {
    if (!disabled) harness.select = onChange;
    return <button role="combobox" disabled={disabled}>{value}</button>;
  },
  Text: ({ children }: { children: ReactNode }) => <p role="alert">{children}</p>,
  Field: ({ children }: { children: ReactNode }) => children,
  Heading: () => null, Slider: () => null, Tooltip: () => null, useFieldIds: () => ({}), springEasing: () => "",
}));

const close = vi.fn();
function render(element = <ApplicationTestModeDialog onClose={close} />) {
  harness.cursor = 0;
  harness.buttons.clear();
  harness.inputs.clear();
  harness.select = undefined;
  Object.assign(useApplicationTestMode.getInitialState(), useApplicationTestMode.getState());
  Object.assign(useUserStore.getInitialState(), useUserStore.getState());
  return renderToStaticMarkup(element);
}
function requireControl<T>(control: T | undefined): T {
  if (control === undefined) throw new Error("The requested control is unavailable");
  return control;
}
function change(label: Parameters<typeof t>[0], value: string) { requireControl(harness.inputs.get(t(label)))(value); return render(); }
async function activate() { requireControl(harness.buttons.get(t("qwuK5I")))(); await Promise.resolve(); await Promise.resolve(); }
async function authorizeCurrentApplication() {
  const application = await requireControl(harness.realAuthorize)("123", "https://localhost:8080");
  expect(application?.id).toBe("123");
  expect(isApplicationInTestMode("123")).toBe(true);
}
beforeEach(() => {
  harness.states = [];
  emit("LOGOUT", null);
  resetApplicationTestMode();
  harness.application = { id: "123", name: "Development application", embedded_surfaces: [0] };
  harness.request.mockReset().mockImplementation(async (method: string, path: string) => {
    if (method === "GET" && path === "/activities/123/test-mode") return { status: 204 };
    if (method === "GET" && path === "/applications/123/public") return { status: 200, body: harness.application };
    if (method === "GET" && path === "/applications/123/branches") return { status: 503, body: { message: "Could not load branches" } };
    throw new Error(`Unexpected request: ${method} ${path}`);
  });
  harness.developer = false;
  harness.authorize.mockReset().mockResolvedValue(null);
  harness.reset.mockClear();
  harness.clearError.mockClear();
  close.mockReset();
  useUserStore.setState({ currentUserId: "1", authSession: { hash: "current" } });
  useLurkingStore.setState({ connected: true, sessionId: "current", generation: useLurkingStore.getState().generation + 1 });
});

test("Developer Mode gates the real test-mode toggle", () => {
  expect(render(<AdvancedPage />)).not.toContain(t("erOqlh"));
  harness.developer = true;
  expect(render(<AdvancedPage />)).toContain(t("erOqlh"));
});

test("the initial toggle reflects the single active application and switching off removes it", async () => {
  await authorizeCurrentApplication();
  expect(render(<ApplicationTestModeSetting />)).toContain('aria-checked="true"');
  requireControl(harness.toggle)(false);
  expect(render(<ApplicationTestModeSetting />)).toContain('aria-checked="false"');
});

test("invalid and empty application IDs cannot submit and ports accept digits only", async () => {
  render();
  expect(harness.buttons.has(t("qwuK5I"))).toBe(false);
  expect(change("P6TzgI", "abc")).toContain(t("gPNgKO"));
  expect(harness.buttons.has(t("qwuK5I"))).toBe(false);
  change("P6TzgI", "12345678901234567890");
  expect(harness.buttons.has(t("qwuK5I"))).toBe(false);
  change("P6TzgI", "123");
  change("fF4zxq", "");
  expect(harness.buttons.has(t("qwuK5I"))).toBe(false);
  expect(change("fF4zxq", "bad")).toContain('value=""');
  expect(change("fF4zxq", "123456")).toContain('value=""');
  change("fF4zxq", "9090");
  await activate();
  expect(harness.authorize).toHaveBeenCalledWith("123", "https://localhost:9090", expect.any(AbortSignal));
});

test("localhost defaults to 8080 and selecting Discord Proxy uses the canonical application origin", async () => {
  render(); change("P6TzgI", "123");
  await activate();
  expect(harness.authorize).toHaveBeenLastCalledWith("123", "https://localhost:8080", expect.any(AbortSignal));
  requireControl(harness.select)("proxy");
  expect(render()).not.toContain(t("fF4zxq"));
  await activate();
  expect(harness.authorize).toHaveBeenLastCalledWith("123", "https://123.discordsays.com", expect.any(AbortSignal));
});

test("authorization denial stays open and shows the shared server error", async () => {
  render(); change("P6TzgI", "123");
  harness.authorize.mockImplementation(async () => { useApplicationTestMode.setState({ error: "Access denied" }); return null; });
  await activate();
  expect(close).not.toHaveBeenCalled();
  expect(render()).toContain("Access denied");
});

test.each(["account", "session", "close"])("a late successful authorization cannot close the modal after %s changes", async (kind) => {
  let resolve: ((value: object) => void) | undefined;
  harness.authorize.mockReturnValue(new Promise((done) => { resolve = done; }));
  render(); change("P6TzgI", "123");
  await activate();
  if (kind === "account") useUserStore.setState({ currentUserId: "2" });
  if (kind === "session") useUserStore.setState({ authSession: { hash: "replacement" } });
  if (kind === "close") requireControl(harness.dismiss)();
  const closed = close.mock.calls.length;
  requireControl(resolve)({ id: "123" });
  await Promise.resolve(); await Promise.resolve();
  expect(close).toHaveBeenCalledTimes(closed);
});

test.each(["close", "cancel"])("%s while permission is pending prevents a late server grant", async (action) => {
  let resolve!: (response: { status: number }) => void;
  harness.request.mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  harness.authorize.mockImplementation(requireControl(harness.realAuthorize));
  render(); change("P6TzgI", "123");
  await activate();
  expect(useApplicationTestMode.getState().authorizing.has("123")).toBe(true);
  if (action === "close") requireControl(harness.dismiss)(); else requireControl(harness.buttons.get(t("4gTnU0")))();
  expect(useApplicationTestMode.getState().authorizing.size).toBe(0);
  resolve({ status: 204 });
  await harness.authorize.mock.results[0].value;
  expect(isApplicationInTestMode("123")).toBe(false);
  expect(harness.request).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledOnce();
});

test("pending authorization disables all inputs and activation", () => {
  render(); change("P6TzgI", "123");
  useApplicationTestMode.setState({ authorizing: new Set(["123"]) });
  expect(render()).toContain('aria-busy="true"');
  expect(harness.inputs.size).toBe(0);
  expect(harness.select).toBeUndefined();
  expect(harness.buttons.has(t("qwuK5I"))).toBe(false);
});

test.each(["close", "cancel"])("%s never submits an application", (action) => {
  render(); change("P6TzgI", "123");
  if (action === "close") requireControl(harness.dismiss)(); else requireControl(harness.buttons.get(t("4gTnU0")))();
  expect(harness.authorize).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledOnce();
});

test("the current app opens with Clear and removal stays open with an empty application ID", async () => {
  await authorizeCurrentApplication();
  render();
  requireControl(harness.buttons.get(t("d6TR3I")))();
  expect(harness.reset).toHaveBeenCalledOnce();
  expect(render()).toContain('value=""');
  expect(harness.authorize).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});

test("a branch failure remains visible after authorization closes the dialog", async () => {
  harness.application = { id: "123", name: "Development application", embedded_surfaces: [], primary_sku_id: "124" };
  await authorizeCurrentApplication();
  if (useApplicationTestMode.getState().branchesLoading) await new Promise<void>((resolve) => {
    const unsubscribe = useApplicationTestMode.subscribe((next) => {
      if (next.branchesLoading) return;
      unsubscribe();
      resolve();
    });
  });
  expect(render(<ApplicationTestModeSetting />)).toContain("Could not load branches");
});

test("only a confirmed successful authorization closes the dialog", async () => {
  harness.authorize.mockResolvedValue({ id: "123" });
  render(); change("P6TzgI", "123"); await activate();
  expect(close).toHaveBeenCalledOnce();
});
