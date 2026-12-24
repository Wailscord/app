import { expect, test, vi } from "vitest";
import type { Preferences } from "@/platform/native";

vi.mock("@/platform/native", () => ({
  AppService: { preferences: vi.fn(), setPreferences: vi.fn(async () => undefined) },
  errorText: String,
}));

const { savePreferences } = await import("./hostPreferences");
const { AppService } = await import("@/platform/native");

const fresh: Preferences = { checkForUpdates: true, detectGames: false, loginLinks: true, minimizeToTray: true, openAtLogin: false, startMinimized: false };

test("a refused switch does not undo or overwrite the others", async () => {
  vi.mocked(AppService.preferences).mockResolvedValue(fresh);
  await savePreferences({ detectGames: true });
  vi.mocked(AppService.setPreferences).mockRejectedValueOnce(new Error("no"));
  await expect(savePreferences({ openAtLogin: true })).rejects.toThrow("no");
  await savePreferences({ loginLinks: false });
  expect(AppService.setPreferences).toHaveBeenLastCalledWith({ ...fresh, detectGames: true, loginLinks: false });
});
