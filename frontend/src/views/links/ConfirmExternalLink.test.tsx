import type { ReactElement } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { LinkSecurityDecision } from "@/utils/linkSecurity";
import { confirmActivityLink, confirmExternalLink } from "./ConfirmExternalLink";

const model = vi.hoisted(() => ({
  account: "first", listeners: new Set<() => void>(), render: undefined as (() => ReactElement) | undefined,
  close: vi.fn(), security: vi.fn<(url: URL, signal?: AbortSignal) => Promise<LinkSecurityDecision>>(),
  trusted: vi.fn<() => boolean>(), rememberHost: vi.fn(), rememberProtocol: vi.fn(),
}));
vi.mock("@/components/common", () => ({ Button: "button", Checkbox: "input", Modal: "dialog", Text: "span" }));
vi.mock("@/i18n", () => ({ t: (key: string) => key, tx: (key: string) => key }));
vi.mock("@/markdown/links", () => ({ setTrusted: model.rememberHost, setTrustedProtocol: model.rememberProtocol }));
vi.mock("@/stores/user", () => ({ getCurrentUserId: () => model.account, useUserStore: { subscribe: (listener: () => void) => {
  model.listeners.add(listener);
  return () => model.listeners.delete(listener);
} } }));
vi.mock("@/utils/externalLinkTrust", () => ({ isTrustedExternalLink: model.trusted }));
vi.mock("@/utils/linkSecurity", () => ({ checkExternalLinkSecurity: model.security }));
vi.mock("@/views/menus/shared", () => ({ openModal: (render: () => ReactElement) => { model.render = render; return model.close; } }));

type Confirmation = ReactElement<{ confirm(remember: boolean): void; cancel(): void }>;
function dialog(): Confirmation {
  if (!model.render) throw new Error("No confirmation opened");
  return model.render() as Confirmation;
}
beforeEach(() => {
  vi.clearAllMocks();
  model.account = "first";
  model.listeners.clear();
  model.render = undefined;
  model.security.mockResolvedValue("continue");
  model.trusted.mockReturnValue(false);
});

afterEach(() => vi.unstubAllGlobals());

test.each(["continue", "confirmed"] as const)("activities require one-use destination consent after a %s decision", async (security) => {
  vi.stubGlobal("document", new EventTarget());
  model.trusted.mockReturnValue(true);
  model.security.mockResolvedValue(security);
  const result = confirmActivityLink("https://EXAMPLE.org:443/project", "first", new AbortController().signal);
  await Promise.resolve();
  const prompt = dialog();
  expect(prompt.props).toMatchObject({ allowTrust: false });
  prompt.props.confirm(true);
  expect(await result).toBe("https://example.org/project");
  expect(model.rememberHost).not.toHaveBeenCalled();
  expect(model.trusted).not.toHaveBeenCalled();
});

test.each(["file:///tmp/thing", "steam://run/123", "https://name:secret@example.com", "https://host.example/\u202eabc", "https://host.example\\@evil.example/"])("reject activity destination %s before the warning", async (raw) => {
  vi.stubGlobal("document", new EventTarget());
  expect(await confirmActivityLink(raw, "first", new AbortController().signal)).toBeNull();
  expect(model.security).not.toHaveBeenCalled();
});

test("blocked and backgrounded guest links cannot be confirmed after the warning", async () => {
  const page = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal("document", page);
  const ask = () => confirmActivityLink("https://example.org/", "first", new AbortController().signal);
  model.security.mockResolvedValueOnce("cancel");
  expect(await ask()).toBeNull();
  expect(model.render).toBeUndefined();
  const result = ask();
  await Promise.resolve();
  const prompt = dialog();
  page.hidden = true;
  page.dispatchEvent(new Event("visibilitychange"));
  page.hidden = false;
  prompt.props.confirm(true);
  expect(await result).toBeNull();
  expect(model.close).toHaveBeenCalledOnce();
});

test("trusted links cannot bypass blocked-link security", async () => {
  model.trusted.mockReturnValue(true);
  model.security.mockResolvedValue("cancel");
  expect(await confirmExternalLink(new URL("https://discord.com/tool.exe"), "first")).toBe(false);
  expect(model.trusted).not.toHaveBeenCalled();
  expect(model.render).toBeUndefined();
});

test.each(["file:///tmp/app.exe", "ms-officecmd:run", "ms-settings:camera?cameraId=%2f"])("native host restrictions survive stored trust and approval (%s)", async (href) => {
  model.trusted.mockReturnValue(true);
  model.security.mockResolvedValue("confirmed");
  expect(await confirmExternalLink(new URL(href), "first")).toBe(false);
  expect(model.security).not.toHaveBeenCalled();
  expect(model.render).toBeUndefined();
});

test("an explicitly approved download does not trigger a second trust prompt", async () => {
  model.security.mockResolvedValue("confirmed");
  expect(await confirmExternalLink(new URL("https://downloads.example/tool.exe"), "first")).toBe(true);
  expect(model.render).toBeUndefined();
  expect(model.rememberHost).not.toHaveBeenCalled();
});

test.each(["cancel", "abort", "account"] as const)("%s prevents a retained link confirmation from authorizing a launch", async (reason) => {
  const controller = new AbortController(), launch = vi.fn();
  const consumer = (async () => { if (await confirmExternalLink(new URL("https://game.example/link"), "first", controller.signal)) launch(); })();
  await Promise.resolve();
  const pending = dialog();
  expect(launch).not.toHaveBeenCalled();
  if (reason === "cancel") pending.props.cancel();
  else if (reason === "abort") controller.abort();
  else { model.account = "second"; for (const listener of [...model.listeners]) listener(); }
  pending.props.confirm(true);
  await consumer;
  expect(launch).not.toHaveBeenCalled();
  expect(model.rememberHost).not.toHaveBeenCalled();
  expect(model.close).toHaveBeenCalledOnce();
});

test.each(["https://game.example:8080/link", "steam://run/123"])("explicit remembered approval stores only its actual trust kind (%s)", async (href) => {
  const result = confirmExternalLink(new URL(href), "first");
  await Promise.resolve();
  dialog().props.confirm(true);
  expect(await result).toBe(true);
  if (href.startsWith("https:")) {
    expect(model.rememberHost).toHaveBeenCalledWith("first", "https://game.example:8080", true);
    expect(model.rememberProtocol).not.toHaveBeenCalled();
  } else {
    expect(model.rememberProtocol).toHaveBeenCalledWith("first", "steam:", true);
    expect(model.rememberHost).not.toHaveBeenCalled();
  }
});
