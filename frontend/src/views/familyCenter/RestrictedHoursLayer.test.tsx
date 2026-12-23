import { afterEach, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { emit } from "@/stores/dispatcher";
import { useUserStore } from "@/stores/user";
import { RestrictedHoursLayer } from "./RestrictedHoursLayer";

vi.mock("@/platform/native", () => ({ AppService: { logout: vi.fn() }, errorText: (error: unknown) => String(error), proxied: (url: string) => url }));
vi.mock("@/stores/notifications", () => ({ getNotificationSettings: () => ({ screenDowntimeReminder: true }), useNotificationSettingsStore: { subscribe: () => () => undefined } }));

const schedule = { rules: [{ rule_id: "monday", label: "Morning", days: [1], enabled: true, start_time: { hours: 9, minutes: 0 }, end_time: { hours: 10, minutes: 0 } }] };

function render() {
  Object.assign(useUserStore.getInitialState(), useUserStore.getState());
  return renderToStaticMarkup(<RestrictedHoursLayer><main>Conversations</main></RestrictedHoursLayer>);
}

afterEach(() => {
  emit("LOGOUT", null);
  Object.assign(useUserStore.getInitialState(), useUserStore.getState());
  vi.useRealTimers();
});

test("an active own schedule blocks the actual shell subtree and provides only the captured logout exit", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 5, 9, 15));
  emit("READY", { user: { id: "alice", username: "Alice", restricted_schedule: schedule }, guilds: [] });
  const html = render();
  expect(html).toContain('class="restrictedHoursContent" inert="" aria-hidden="true"');
  expect(html).toContain('role="alertdialog"');
  expect(html).toContain("Downtime until");
  expect(html).toContain("Not Alice?");
  expect(html).toContain("Login here");
  expect(html).not.toContain('aria-label="Close"');
});

test("a different account and a disabled own rule leave conversations usable", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 5, 9, 15));
  emit("READY", { user: { id: "alice", username: "Alice", restricted_schedule: schedule }, guilds: [] });
  emit("READY", { user: { id: "bob", username: "Bob" }, guilds: [] });
  expect(render()).not.toContain('role="alertdialog"');
  emit("USER_UPDATE", { id: "bob", restricted_schedule: { rules: [{ ...schedule.rules[0], enabled: false }] } });
  const html = render();
  expect(html).toContain("Conversations");
  expect(html).not.toContain("inert");
});
