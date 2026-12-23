import type { MockState } from "../state";
import { DAY, iso } from "../util";
import { fail, noContent, ok, type Route } from "./core";

interface PrivacyState {
  consents: { usage_statistics: { consented: boolean }; personalization: { consented: boolean } };
  harvest?: { created_at: string; backends: string[] };
  dismissed?: { target_id: string; dismissed_at_ms: string };
}

const sessions = new WeakMap<MockState, PrivacyState>();
const backends = ["Account", "Analytics", "Activities", "Ads", "Messages", "Servers", "Zendesk"];

function privacy(state: MockState): PrivacyState {
  let data = sessions.get(state);
  if (!data) {
    const params = new URLSearchParams(globalThis.location?.search);
    const personal = params.get("gameDiscovery") === "personal" || params.get("gifts") === "anniversary";
    data = { consents: { usage_statistics: { consented: true }, personalization: { consented: personal } } };
    sessions.set(state, data);
  }
  return data;
}

export function mockConsents(state: MockState) {
  return privacy(state).consents;
}

export const consentRoutes: Route[] = [
  { method: "PUT", pattern: /^\/tutorial\/indicators\/[a-z-]+$/, handler: () => noContent() },
  { method: "POST", pattern: /^\/tutorial\/indicators\/suppress$/, handler: () => noContent() },
  {
    method: "GET", pattern: /^\/users\/@me\/gift-intent-dismissals$/,
    handler: (_, state) => {
      const { dismissed } = privacy(state);
      return ok({ dismissals: dismissed ? [dismissed] : [] });
    },
  },
  {
    method: "POST", pattern: /^\/users\/@me\/gift-intents\/dismiss$/,
    handler: ({ body }, state) => {
      if (body.intent_type !== 1 || !state.relationships.some((r) => r.type === 1 && r.user_id === body.target_id)) return fail(400, 50035, "Unknown intent.");
      privacy(state).dismissed = { target_id: String(body.target_id), dismissed_at_ms: String(Date.now()) };
      return noContent();
    },
  },
  {
    method: "GET", pattern: /^\/users\/@me\/consent$/,
    handler: (_, state) => ok(privacy(state).consents),
  },
  {
    method: "POST", pattern: /^\/users\/@me\/consent$/,
    handler: ({ body: { grant, revoke } }, state) => {
      if (!Array.isArray(grant) || !Array.isArray(revoke) || grant.length + revoke.length !== 1) {
        return fail(400, 50035, "Choose one consent to change.");
      }
      const key: unknown = grant[0] ?? revoke[0];
      if (key !== "personalization" && key !== "usage_statistics") return fail(400, 50035, "Unknown consent.");
      const { consents } = privacy(state);
      consents[key].consented = grant.length === 1;
      return ok(consents);
    },
  },
  {
    method: "GET", pattern: /^\/users\/@me\/harvest$/,
    handler: (_, state) => {
      const { harvest } = privacy(state);
      return harvest ? ok(harvest) : noContent();
    },
  },
  {
    method: "POST", pattern: /^\/users\/@me\/harvest$/,
    handler: ({ body }, state) => {
      const selected = body.backends;
      if (!Array.isArray(selected) || !selected.length || selected.some((key) => !backends.includes(key)) || new Set(selected).size !== selected.length) {
        return fail(400, 50035, "Choose which data to include in your request.");
      }
      const data = privacy(state);
      const now = Date.now();
      if (data.harvest && Date.parse(data.harvest.created_at) + 30 * DAY > now) {
        return fail(429, 0, "You recently requested a copy of your data.");
      }
      data.harvest = { created_at: iso(now), backends: [...selected] };
      return ok(data.harvest);
    },
  },
];
