import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "@/stores/dispatcher";
import { useEmailSettings } from "@/stores/emailSettings";
import { useExperimentStore } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { murmurhash3 } from "@/utils/murmurhash";
import { EmailNotificationsPage } from "./EmailNotifications";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, isMock: false, proxied: (url: string) => url }));
vi.mock("@/extensions/registry", () => ({ showToast: vi.fn() }));

beforeEach(() => {
  emit("LOGOUT", null);
  useUserStore.setState({ currentUserId: "email-ui-account" });
  useLurkingStore.setState({ connected: true, sessionId: "email-ui-session" });
  useEmailSettings.setState({ settings: { initialized: true, categories: { social: true, family_center_digest: true } } });
});
function syncServerSnapshots() {
  for (const store of [useEmailSettings, useExperimentStore, useLurkingStore, useUserStore]) {
    Object.assign(store.getInitialState(), store.getState());
  }
}
afterEach(() => { emit("LOGOUT", null); syncServerSnapshots(); });

const render = () => {
  syncServerSnapshots();
  return renderToStaticMarkup(<EmailNotificationsPage />);
};

test("shows the native five controls in order and keeps family digest outside marketing preferences", () => {
  const html = render();
  const labels = ["Communication Emails", "Social Emails", "Announcements and Update Emails", "Tip Emails", "Recommendations Emails", "Unsubscribe from all marketing emails"];
  for (let i = 1; i < labels.length; i++) expect(html.indexOf(labels[i])).toBeGreaterThan(html.indexOf(labels[i - 1]));
  expect(html).toContain("Receive emails for missed calls, messages, and message digests.");
  expect(html).toContain("Receive emails with recommended servers and suggested events.");
  expect(html.match(/role="switch"/g)).toHaveLength(5);
  expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
  expect(html).not.toMatch(/family_center_digest|Family Center|We track email opens/);
});

test("marketing unsubscribe is disabled when only family digests remain enabled", () => {
  useEmailSettings.setState({ settings: { initialized: true, categories: { family_center_digest: true } } });
  const html = render();
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?Unsubscribe/);
  expect(html).not.toContain('aria-checked="true"');
});

test("the tracking notice follows the native email-copy experiment assignment", () => {
  const hash = murmurhash3("2026-09-update-email-settings-copy-subtext");
  useExperimentStore.setState({ user: new Map([[hash, [hash, 1, 0]]]) });
  expect(render()).toContain("We track email opens and clicks to see what’s useful and improve the emails we send.");
  useExperimentStore.setState({ user: new Map([[hash, [hash, 0, 0]]]) });
  expect(render()).not.toContain("We track email opens");
});

test("failed reads expose a retry without enabling unloaded preference controls", () => {
  useEmailSettings.setState({ settings: null, error: "fetch" });
  const html = render();
  expect(html).toContain("Try Again");
  expect(html).toContain("Uh oh, something went wrong. Please try again later.");
  expect(html.match(/role="switch"[^>]*disabled=""/g)).toHaveLength(5);
});
