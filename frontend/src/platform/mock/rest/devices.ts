import type { MockState } from "../state";
import { DAY, NOW, iso } from "../util";
import { accountCredentialsUser } from "./accountCredentials";
import { fail, noContent, ok, type Route } from "./core";
import { ACCOUNT_MFA_FIXTURE, fixtureMFAError, verifyFixtureMFA, fixtureMFARequired } from "./mfa";

export const currentDeviceHash = "bW9jay1hdXRoLXNlc3Npb24taWQtaGFzaC1mb3Itd2hpcGNvcmQ=";
const devices = [
  { id_hash: "fixture-web", approx_last_used_time: iso(NOW - 4 * DAY), client_info: { os: "Windows", platform: "Firefox", location: "Utrecht, Netherlands" } },
  { id_hash: currentDeviceHash, approx_last_used_time: iso(NOW), client_info: { os: "macOS", platform: "Wailscord", location: "Amsterdam, Netherlands" } },
  { id_hash: "fixture-phone", approx_last_used_time: iso(NOW), client_info: { os: "iOS", platform: "Discord iOS", location: "Amsterdam, Netherlands" } },
];
const lists = new WeakMap<MockState, typeof devices>();
const mfaTickets = new WeakSet<MockState>();

export function clearDeviceMFAFixture(state: MockState): void {
  mfaTickets.delete(state);
}

export function deviceMFATicketIssued(state: MockState, ticket: unknown): boolean {
  return mfaTickets.has(state) && ticket === ACCOUNT_MFA_FIXTURE.deviceTicket;
}

export const deviceRoutes: Route[] = [
  { method: "GET", pattern: /^\/auth\/sessions$/, handler: (_, s) => ok({ user_sessions: lists.get(s) ?? devices }) },
  { method: "POST", pattern: /^\/auth\/sessions\/logout$/, handler: ({ body, mfa }, s) => {
    const hashes = body.session_id_hashes;
    const rows = lists.get(s) ?? devices;
    if (!Array.isArray(hashes) || !hashes.length || hashes.includes(currentDeviceHash) ||
      hashes.some((hash) => !rows.some((row) => row.id_hash === hash))) return fail(400, 50035, "Invalid device selection.");
    const mode = new URLSearchParams(globalThis.location?.search).get("devices");
    if (mfa) {
      if (!deviceMFATicketIssued(s, mfa.ticket)) return fixtureMFAError(60006, "The verification request expired.");
      const error = verifyFixtureMFA(mfa, ACCOUNT_MFA_FIXTURE.deviceTicket);
      if (error) return error;
      if (mode === "mfa-captcha") return { status: 400, mfaError: true, body: { captcha_key: ["captcha-required"], captcha_service: "offline-unavailable" } };
    } else if (mode === "mfa" || mode === "mfa-captcha") {
      mfaTickets.add(s);
      const user = accountCredentialsUser(s);
      return fixtureMFARequired(ACCOUNT_MFA_FIXTURE.deviceTicket, !!user.phone && ((user.flags ?? 0) & 16) !== 0);
    }
    lists.set(s, rows.filter((row) => !hashes.includes(row.id_hash)));
    return noContent();
  } },
];
