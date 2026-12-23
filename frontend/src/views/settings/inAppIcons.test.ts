import { afterEach, beforeEach, expect, test } from "vitest";
import { createState } from "@/platform/mock/state";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { emit } from "@/stores/dispatcher";
import { animateStickers, gifAutoPlay, useUserSettingsStore } from "@/stores/userSettings";
import { APP_ICONS, closeIconPreview, openIconPreview, selectAppIcon, useAppIcon } from "./inAppIcons";
import { setReducedMotion } from "./prefs";

const ready = (premium_type: number) => {
  const snapshot = buildSnapshot(createState());
  emit("READY", { ...snapshot, user: { ...snapshot.user as object, premium_type } });
};
beforeEach(() => ready(2));
afterEach(() => { closeIconPreview(); emit("LOGOUT", {}); });

test("Reduced Motion covers the synced animation choices without changing them", () => {
  const before = structuredClone(useUserSettingsStore.getState().settings);
  expect(gifAutoPlay()).toBe(true);
  setReducedMotion(true);
  expect([gifAutoPlay(), animateStickers()]).toEqual([false, "interaction"]);
  expect(useUserSettingsStore.getState().settings).toEqual(before);
  setReducedMotion(false);
  expect(gifAutoPlay()).toBe(true);
});

test("losing Nitro resets the app icon, and a pick without it is only a preview", () => {
  const [standard, dark, manga] = APP_ICONS;
  selectAppIcon(dark.id);
  expect(useAppIcon.getState().saved).toBe(dark.id);
  ready(0);
  selectAppIcon(manga.id);
  expect(useAppIcon.getState()).toMatchObject({ saved: standard.id, preview: undefined });
  openIconPreview();
  selectAppIcon(manga.id);
  expect(useAppIcon.getState()).toMatchObject({ saved: standard.id, preview: manga.id });
});
