import { beforeEach, expect, test, vi } from "vitest";
import type { Preferences } from "@/platform/native";

const phone = vi.hoisted(() => ({ android: true }));
vi.mock("@/platform/phone", async (original) => ({
  ...await original<typeof import("@/platform/phone")>(), get isAndroid() { return phone.android; },
}));
vi.mock("@/views/menus/shared", () => ({ openModal: vi.fn() }));
vi.mock("@/platform/native", () => ({
  AppService: { preferences: vi.fn(), setPreferences: vi.fn(async () => undefined), hostStatus: vi.fn(), openHostSettings: vi.fn(async () => undefined) },
  errorText: String,
  proxied: (url: string) => url,
}));

const { askAboutBackground, turnOnBackground } = await import("./BackgroundQuestion");
const { loadPreferences, savePreferences } = await import("./hostPreferences");
const { AppService } = await import("@/platform/native");
const { openModal } = await import("@/views/menus/shared");

const fresh: Preferences = {
  background: false, backgroundAsked: false, detectGames: false, loginLinks: true, minimizeToTray: true, openAtLogin: false, startMinimized: false,
};
const status = { tray: false, notifications: true, batteryExempt: false, restricted: false };

beforeEach(async () => {
  phone.android = true;
  vi.clearAllMocks();
  vi.mocked(AppService.hostStatus).mockResolvedValue(status);
  vi.mocked(AppService.preferences).mockResolvedValue(fresh);
  await loadPreferences();
});

async function ask(saved: Preferences) {
  vi.mocked(AppService.preferences).mockResolvedValue(saved);
  askAboutBackground();
  await new Promise((resolve) => setTimeout(resolve));
}

test("only an unanswered question on Android opens", async () => {
  await ask({ ...fresh, backgroundAsked: true });
  await ask({ ...fresh, background: true });
  phone.android = false;
  await ask(fresh);
  expect(openModal).not.toHaveBeenCalled();
  phone.android = true;
  await ask(fresh);
  expect(openModal).toHaveBeenCalledOnce();
});

test("a screen that closes before the answer arrives does not ask", async () => {
  vi.mocked(AppService.preferences).mockResolvedValue(fresh);
  askAboutBackground()?.();
  await new Promise((resolve) => setTimeout(resolve));
  expect(openModal).not.toHaveBeenCalled();
});

test("yes keeps the other switches and offers the battery exemption once", async () => {
  await turnOnBackground();
  expect(AppService.setPreferences).toHaveBeenCalledExactlyOnceWith({ ...fresh, background: true, backgroundAsked: true });
  expect(AppService.openHostSettings).toHaveBeenCalledExactlyOnceWith("battery");
  vi.mocked(AppService.hostStatus).mockResolvedValue({ ...status, batteryExempt: true });
  await turnOnBackground();
  expect(AppService.openHostSettings).toHaveBeenCalledOnce();
});

test("a denied permission is remembered as an answer and leaves the switch off", async () => {
  vi.mocked(AppService.setPreferences).mockRejectedValueOnce(new Error("Allow notifications first."));
  await expect(turnOnBackground()).rejects.toThrow("Allow notifications first.");
  expect(AppService.setPreferences).toHaveBeenLastCalledWith({ ...fresh, backgroundAsked: true });
  expect(AppService.openHostSettings).not.toHaveBeenCalled();
});

test("a refused switch does not undo or overwrite the others", async () => {
  await savePreferences({ detectGames: true });
  vi.mocked(AppService.setPreferences).mockRejectedValueOnce(new Error("no"));
  await expect(savePreferences({ openAtLogin: true })).rejects.toThrow("no");
  await savePreferences({ loginLinks: false });
  expect(AppService.setPreferences).toHaveBeenLastCalledWith({ ...fresh, detectGames: true, loginLinks: false });
});
