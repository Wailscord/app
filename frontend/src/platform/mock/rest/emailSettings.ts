import type { EmailCategory, EmailSettings } from "@/stores/emailSettings";
import type { MockState } from "../state";
import { fail, isRecord, ok, type Route } from "./core";

const sessions = new WeakMap<MockState, EmailSettings>();
const categories: Record<EmailCategory, true> = {
  communication: true, social: true, updates_and_announcements: true,
  tips: true, recommendations_and_events: true, family_center_digest: true,
};

function settingsFor(state: MockState): EmailSettings {
  let settings = sessions.get(state);
  if (!settings) {
    settings = {
      initialized: true,
      categories: {
        communication: true, social: true, updates_and_announcements: true,
        tips: false, recommendations_and_events: false, family_center_digest: false,
      },
    };
    sessions.set(state, settings);
  }
  return settings;
}

function response(settings: EmailSettings) {
  return ok({ initialized: settings.initialized, categories: { ...settings.categories } });
}

export const emailSettingsRoutes: Route[] = [
  { method: "GET", pattern: /^\/users\/@me\/email-settings$/, handler: (_, state) => response(settingsFor(state)) },
  { method: "PATCH", pattern: /^\/users\/@me\/email-settings$/, handler: ({ body }, state) => {
    const settings = body.settings;
    if (!isRecord(settings) || !isRecord(settings.categories) || !Object.keys(settings.categories).length ||
        Object.entries(settings.categories).some(([key, value]) => !Object.hasOwn(categories, key) || typeof value !== "boolean")) {
      return fail(400, 50035, "Invalid email settings.");
    }
    const current = settingsFor(state);
    Object.assign(current.categories, settings.categories);
    return response(current);
  } },
];
