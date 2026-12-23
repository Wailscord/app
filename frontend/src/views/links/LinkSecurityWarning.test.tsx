import { Children, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { confirmDangerousDownload, showBlockedLinkWarning } from "./LinkSecurityWarning";

type Effect = { setup(): void | (() => void); cleanup?: void | (() => void) };
const modal = vi.hoisted(() => ({ render: undefined as (() => ReactNode) | undefined, close: vi.fn(), effects: [] as Effect[] }));
vi.mock("@/views/menus/shared", () => ({ openModal: (render: () => ReactNode) => { modal.render = render; return modal.close; } }));
vi.mock("@/components/common", async () => ({ Button: "button", Text: (await import("@/components/common/Text")).Text }));
vi.mock("@/i18n", async (original) => ({ ...await original<object>(), useLocale: () => {} }));
vi.mock("react", async (original) => ({
  ...await original<object>(),
  useRef: (current: unknown) => ({ current }),
  useState: (initial: unknown) => [initial, vi.fn()],
  useLayoutEffect: () => {},
  useEffect: (setup: Effect["setup"]) => { modal.effects.push({ setup, cleanup: setup() }); },
}));

type Dialog = ReactElement<{ onClose(): void; onClosing(): void; footer: ReactElement<{ children: ReactNode }>; children: ReactNode }>;
type Action = ReactElement<{ onClick(): void; children: ReactNode }>;

function mount(): Dialog {
  if (!modal.render) throw new Error("No warning opened");
  const element = modal.render() as ReactElement;
  return (element.type as (props: unknown) => Dialog)(element.props);
}
function actions(dialog: Dialog): Action[] {
  return Children.toArray(dialog.props.footer.props.children) as Action[];
}
function unmount() {
  for (const effect of modal.effects) effect.cleanup?.();
}

beforeEach(() => { modal.render = undefined; modal.close.mockReset(); modal.effects = []; });
afterEach(() => { unmount(); });

test("revoking a download request closes its warning and invalidates retained approval", async () => {
  const controller = new AbortController();
  const result = confirmDangerousDownload(controller.signal);
  const buttons = actions(mount());
  controller.abort();
  buttons[1].props.onClick();
  expect(await result).toBe(false);
  expect(modal.close).toHaveBeenCalledOnce();
});

test("revoking a blocked-link request releases its paused caller", async () => {
  const controller = new AbortController();
  const result = showBlockedLinkWarning(new URL("https://blocked.example/"), controller.signal);
  mount();
  controller.abort();
  await result;
  expect(modal.close).toHaveBeenCalledOnce();
});

test("already revoked requests never mount a warning", async () => {
  const controller = new AbortController();
  controller.abort();
  expect(await confirmDangerousDownload(controller.signal)).toBe(false);
  await showBlockedLinkWarning(new URL("https://blocked.example/"), controller.signal);
  expect(modal.render).toBeUndefined();
});

test("the download consumer remains paused until explicit Continue to download", async () => {
  const download = vi.fn();
  const consumer = (async () => { if (await confirmDangerousDownload()) download(); })();
  const dialog = mount(), buttons = actions(dialog);
  expect(buttons.map((button) => button.props.children)).toEqual(["Close", "Continue to download"]);
  await Promise.resolve();
  expect(download).not.toHaveBeenCalled();
  buttons[1].props.onClick();
  dialog.props.onClose();
  unmount();
  await consumer;
  expect(download).toHaveBeenCalledOnce();
  expect(modal.close).toHaveBeenCalledOnce();
});

test.each(["close", "escape", "unmount"] as const)("%s declines the download consumer and a retained continue handler cannot approve it", async (dismissal) => {
  const download = vi.fn();
  const consumer = (async () => { if (await confirmDangerousDownload()) download(); })();
  const dialog = mount(), continueDownload = actions(dialog)[1].props.onClick;
  if (dismissal === "close") actions(dialog)[0].props.onClick();
  if (dismissal === "escape") dialog.props.onClosing();
  if (dismissal === "unmount") unmount();
  continueDownload();
  await consumer;
  expect(download).not.toHaveBeenCalled();
  expect(modal.close).toHaveBeenCalledOnce();
});

test("React's effect cleanup replay does not dismiss a mounted warning", async () => {
  const approval = confirmDangerousDownload(), dialog = mount();
  unmount();
  for (const effect of modal.effects) effect.cleanup = effect.setup();
  await Promise.resolve();
  expect(modal.close).not.toHaveBeenCalled();
  actions(dialog)[1].props.onClick();
  expect(await approval).toBe(true);
});

test.each(["close", "escape", "unmount"] as const)("the blocked warning has only Go Back and settles after %s", async (dismissal) => {
  let settled = false;
  const warning = showBlockedLinkWarning(new URL("https://abusive.example:8443/path?q=1#fragment")).then((value) => { settled = true; return value; });
  const dialog = mount(), buttons = actions(dialog);
  expect(buttons.map((button) => button.props.children)).toEqual(["Go Back"]);
  await Promise.resolve();
  expect(settled).toBe(false);
  if (dismissal === "close") buttons[0].props.onClick();
  if (dismissal === "escape") dialog.props.onClosing();
  if (dismissal === "unmount") unmount();
  expect(await warning).toBeUndefined();
  expect(modal.close).toHaveBeenCalledOnce();
});

test("the blocked URL separates its muted protocol and suffix from the emphasized hostname", async () => {
  const warning = showBlockedLinkWarning(new URL("https://abusive.example:8443/path?q=1#fragment")), dialog = mount();
  const html = renderToStaticMarkup(dialog.props.children);
  expect(html).toMatch(/<span[^>]*body-md\/normal[^>]*text-muted[^>]*>https:\/\/<\/span>/);
  expect(html).toMatch(/<span[^>]*body-md\/semibold[^>]*text-default[^>]*>abusive\.example<\/span>/);
  expect(html).toMatch(/<span[^>]*body-md\/normal[^>]*text-muted[^>]*>:8443\/path\?q=1#fragment<\/span>/);
  dialog.props.onClose();
  await warning;
});
