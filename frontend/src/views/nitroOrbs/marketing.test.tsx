import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { t } from "@/i18n";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import { NitroOrbsSection } from ".";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: service, isMock: true, proxied: (url: string) => url }));
vi.mock("@wailsio/runtime", () => ({ Browser: { OpenURL: vi.fn() } }));
beforeEach(() => {
  vi.spyOn(React, "useSyncExternalStore").mockImplementation((_subscribe, getSnapshot) => getSnapshot());
});
afterEach(() => { emit("LOGOUT", {}); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test.each([false, true])("native Orbs marketing is explicit in the offline scenario (%s), without manufacturing monthly rewards", (enabled) => {
  vi.stubGlobal("location", { search: enabled ? "?mock&orbs-marketing=1" : "?mock" });
  emit("READY", buildSnapshot(createState()));
  const markup = renderToStaticMarkup(<NitroOrbsSection search="?section=orbs" />);
  if (enabled) {
    expect(markup).toContain(t("Csf5Ol"));
    expect(markup).toContain(t("jVcuVY"));
  } else {
    expect(markup).not.toContain(t("Csf5Ol"));
  }
  expect(markup).not.toContain(t("hx5AFp"));
});
