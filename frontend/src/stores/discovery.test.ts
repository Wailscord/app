import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { idFromTimestamp } from "@/utils/snowflake";
import { murmurhash3 } from "@/utils/murmurhash";
import { emit } from "./dispatcher";
import { writeJSON } from "./core";
import { setting } from "./userSettings";
import { acceptSettingsPatch } from "./actions/settingsTestServer";
import { canShowDiscoveryContent, DiscoveryContent as D, dismissDiscoveryContent, gameServerConsent, isDiscoveryContentDismissed } from "./discovery";

const service = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: { updateUserSettings: service.update } }));
const now = Date.parse("2026-10-25T12:00:00Z");
const day = 86_400_000;
function ready(age = 3 * day, settings: Record<string, unknown> | null = {}, bucket?: number) {
  const id = idFromTimestamp(now - age);
  const hash = murmurhash3("2026-08-dcf-new-user-cooldown");
  emit("READY", { user: { id }, guilds: [], user_settings: settings ?? undefined,
    apex_experiments: bucket === undefined ? undefined : { assignments: { 1: { [id]: { assignments: [[hash, bucket]] } } } } });
  return id;
}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(now);
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) });
  emit("LOGOUT", {});
  service.update.mockReset().mockImplementation(acceptSettingsPatch);
});
afterEach(() => { emit("LOGOUT", {}); vi.useRealTimers(); vi.unstubAllGlobals(); });

test("discovery waits for loaded settings and the native account-age cooldown", () => {
  ready(12 * 3600000);
  expect(canShowDiscoveryContent(D.GUILD_SPACE_COACHMARK)).toBe(false);
  ready(3 * day, null);
  expect(canShowDiscoveryContent(D.GUILD_SPACE_COACHMARK)).toBe(false);
  emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: {} });
  expect(canShowDiscoveryContent(D.GUILD_SPACE_COACHMARK)).toBe(true);
  ready(3 * day, {}, 3);
  expect(canShowDiscoveryContent(D.GUILD_SPACE_COACHMARK)).toBe(false);
  ready(3 * day, {}, 1);
  expect(canShowDiscoveryContent(D.GUILD_SPACE_COACHMARK)).toBe(true);
});

test("only a saved hosting agreement for the current connected account unlocks connection details", async () => {
  ready(3 * day, null);
  expect(gameServerConsent()).toBe(false);
  ready();
  service.update.mockRejectedValueOnce(new Error("Offline"));
  const pending = dismissDiscoveryContent(D.GAME_SERVER_HOSTING_PORTKEY_TOS);
  expect(gameServerConsent()).toBe(false);
  await expect(pending).rejects.toThrow("Offline");
  expect(gameServerConsent()).toBe(false);
  await dismissDiscoveryContent(D.GAME_SERVER_HOSTING_PORTKEY_TOS);
  expect(atob(String(setting("userContent", "dismissedContents"))).charCodeAt(76)).toBe(64);
  expect(gameServerConsent()).toBe(true);
  emit("CONNECTION_CLOSED", null);
  expect(gameServerConsent()).toBe(false);
  ready(7 * day);
  expect(gameServerConsent()).toBe(false);
});
test("the passkey notice waits for account eligibility and records only this account's dismissal", async () => {
  const notice = D.NAGBAR_NOTICE_PASSKEY_BACKUP;
  ready(3 * day, {}, 3);
  expect(canShowDiscoveryContent(notice)).toBe(false);
  ready(8 * day, null);
  expect(canShowDiscoveryContent(notice)).toBe(false);
  ready(8 * day, { userContent: { dismissedContents: btoa(String.fromCharCode(128)) } });
  emit("CONNECTION_CLOSED", null);
  expect(canShowDiscoveryContent(notice)).toBe(false);
  emit("CONNECTION_OPEN", null);
  expect(canShowDiscoveryContent(notice)).toBe(true);
  await dismissDiscoveryContent(notice);
  expect(canShowDiscoveryContent(notice)).toBe(false);
  const bytes = atob(String(setting("userContent", "dismissedContents")));
  expect(bytes.charCodeAt(0)).toBe(128);
  expect(bytes.charCodeAt(78)).toBe(1);
  expect(canShowDiscoveryContent(D.NAGBAR_BOUNCED_EMAIL_NOTICE)).toBe(true);
  await dismissDiscoveryContent(D.NAGBAR_BOUNCED_EMAIL_NOTICE);
  const both = atob(String(setting("userContent", "dismissedContents")));
  expect(both.charCodeAt(18)).toBe(8);
  expect(both.charCodeAt(78)).toBe(1);
  ready(9 * day);
  expect(canShowDiscoveryContent(D.NAGBAR_BOUNCED_EMAIL_NOTICE)).toBe(true);
  expect(canShowDiscoveryContent(notice)).toBe(true);
});

test("temporary connection loss suppresses coaching without discarding the unread row highlight", () => {
  ready();
  emit("CONNECTION_CLOSED", null);
  expect(canShowDiscoveryContent(D.GUILD_SPACE_COACHMARK)).toBe(false);
  expect(canShowDiscoveryContent(D.GUILD_SPACE_ROW_HIGHLIGHT)).toBe(true);
  emit("CONNECTION_OPEN", null);
  expect(canShowDiscoveryContent(D.GUILD_SPACE_COACHMARK)).toBe(true);
});

test.each([D.USER_PROFILE_WISHLIST_RECOMMENDATIONS, D.APP_WIDGET_V2_PROFILE_UPSELL_COACHMARK, D.APP_WIDGET_V2_PROFILE_UPSELL_SUGGESTED])("dismissing profile recommendation %i updates its recurring counter without disabling it forever", async (id) => {
  const previous = { lastDismissedAtMs: String(now - 100 * day), numTimesDismissed: 2 };
  ready(120 * day, { userContent: { recurringDismissibleContentStates: { [id]: previous, "18": previous } } });
  await dismissDiscoveryContent(id);
  expect(setting("userContent", "recurringDismissibleContentStates", String(id))).toMatchObject({ lastDismissedAtMs: String(now), numTimesDismissed: 3 });
  expect(setting("userContent", "recurringDismissibleContentStates", "18")).toEqual(previous);
  expect(setting("userContent", "dismissedContents")).toBeUndefined();
});

test("closing the Games rail coachmark persists its own dismissal without marking the server hub", async () => {
  ready();
  await dismissDiscoveryContent(D.GLOBAL_DISCOVERY_GAMES_TAB_COACHMARK);
  const bytes = atob(String(setting("userContent", "dismissedContents")));
  expect(bytes.charCodeAt(110) & 2).toBe(2);
  expect(isDiscoveryContentDismissed(D.GUILD_SPACE_COACHMARK)).toBe(false);
  expect(canShowDiscoveryContent(D.GLOBAL_DISCOVERY_GAMES_TAB_COACHMARK)).toBe(false);
});

test("queued discovery dismissals preserve other bits and each other's accepted settings", async () => {
  ready(3 * day, { userContent: { dismissedContents: btoa(String.fromCharCode(128)) } });
  await Promise.all([dismissDiscoveryContent(D.GUILD_SPACE_COACHMARK), dismissDiscoveryContent(D.GUILD_SPACE_ROW_HIGHLIGHT), dismissDiscoveryContent(D.QUEST_HOME_ENTRYPOINT_ONBOARDING)]);
  const bytes = atob(String(setting("userContent", "dismissedContents")));
  expect(bytes.charCodeAt(0)).toBe(128);
  expect(bytes.charCodeAt(104) & 4).toBe(4);
  expect(bytes.charCodeAt(112) & 4).toBe(4);
  expect(bytes.charCodeAt(79) & 1).toBe(1);
  expect(isDiscoveryContentDismissed(D.QUEST_HOME_ENTRYPOINT_ONBOARDING)).toBe(true);
  expect(canShowDiscoveryContent(D.GUILD_SPACE_COACHMARK)).toBe(false);
  expect(canShowDiscoveryContent(D.GUILD_SPACE_ROW_HIGHLIGHT)).toBe(false);
});

test("a rejected save does not claim that discovery was persistently dismissed", async () => {
  ready();
  service.update.mockRejectedValue(new Error("Offline"));
  await expect(dismissDiscoveryContent(D.GUILD_SPACE_COACHMARK)).rejects.toThrow("Offline");
  expect(setting("userContent", "dismissedContents")).toBeUndefined();
  expect(canShowDiscoveryContent(D.GUILD_SPACE_COACHMARK)).toBe(true);
});

test("a replacement account cannot receive an old queued discovery dismissal", async () => {
  ready();
  let release: (() => void) | undefined;
  service.update.mockReturnValue(new Promise<void>((resolve) => { release = resolve; }));
  const pending = dismissDiscoveryContent(D.GUILD_SPACE_COACHMARK);
  ready(4 * day);
  if (!release) throw new Error("Missing pending settings request");
  release();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(setting("userContent", "dismissedContents")).toBeUndefined();
  expect(canShowDiscoveryContent(D.GUILD_SPACE_COACHMARK)).toBe(true);
});

test("the daily fatigue cap suppresses the coachmark but not the native exempt New badge", () => {
  const date = new Date(now); date.setHours(0, 0, 0, 0);
  writeJSON("DismissibleContentFrameworkStore", { numberOfDCsShownToday: 3, dailyCapPeriodStart: date.getTime() });
  emit("LOGOUT", {});
  ready();
  expect(canShowDiscoveryContent(D.GUILD_SPACE_COACHMARK)).toBe(false);
  expect(canShowDiscoveryContent(D.GUILD_SPACE_ROW_HIGHLIGHT)).toBe(true);
  expect(canShowDiscoveryContent(D.DISPLAY_NAME_STYLES_FLYWHEEL_EDIT_PROFILE_NEW_BADGE)).toBe(true);
  expect(canShowDiscoveryContent(D.PRIVATE_PROFILE_INLINE_NOTICE)).toBe(true);
  expect(canShowDiscoveryContent(D.APP_WIDGET_V2_PROFILE_UPSELL_COACHMARK)).toBe(false);
  expect(canShowDiscoveryContent(D.QUEST_HOME_ENTRYPOINT_ONBOARDING)).toBe(false);
  expect(isDiscoveryContentDismissed(D.QUEST_HOME_ENTRYPOINT_ONBOARDING)).toBe(false);
  expect(canShowDiscoveryContent(D.NAGBAR_NOTICE_PASSKEY_BACKUP)).toBe(true);
});
