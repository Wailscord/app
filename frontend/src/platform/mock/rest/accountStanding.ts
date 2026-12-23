import type { FlaggedMessage, StandingLevel, Violation } from "@/discord/accountStanding";
import type { Channel, Message } from "@/discord/types";
import type { SuspendedReply, SuspendedRequest } from "../../types";
import { Writer } from "../fixtures/kit";
import { accounts, U } from "../fixtures/users";
import type { MockState } from "../state";
import { DAY, HOUR, NOW, iso, msOf, sf } from "../util";
import { fail, noContent, ok, type Route } from "./core";

type Classification = Omit<Violation, "flagged_content"> & { flagged_content?: (FlaggedMessage & { type: "message" })[] };
interface Hub {
  account_standing: { state: StandingLevel };
  classifications: Classification[];
  guild_classifications: Classification[];
  is_appeal_eligible: boolean;
  is_dsa_eligible: boolean;
  appeal_eligibility: number[];
}

const sessions = new WeakMap<MockState, { owner: string; mode: string; hub: Hub }>();

function classification(age: number, description: string, action: number, text: string, extra?: Partial<Classification>): Classification {
  return {
    id: sf(NOW - age), description, max_expiration_time: iso(NOW - age + 180 * DAY),
    actions: [{ action_type: action, descriptions: [text] }], explainer_link: "https://discord.com/guidelines",
    ...extra,
  };
}

function fixture(mode: string): Hub {
  const hub: Hub = {
    account_standing: { state: 100 }, classifications: [], guild_classifications: [],
    is_appeal_eligible: false, is_dsa_eligible: false, appeal_eligibility: [],
  };
  if (mode === "suspended") {
    hub.account_standing.state = 500;
    hub.appeal_eligibility = [4];
    hub.classifications.push(classification(DAY, "minimum age requirements", 0, "Your account has been suspended.", {
      has_indefinite_suspension: true, is_coppa: true, appeal_ingestion_type: 1,
    }));
    return hub;
  }
  if (mode === "external") {
    hub.account_standing.state = 300;
    hub.classifications.push(classification(3 * DAY, "unwanted messages", 9, "Your account has limited access.", { appeal_ingestion_type: 0 }));
    return hub;
  }
  if (mode !== "limited" && mode !== "risk" && mode !== "deflected" && mode !== "expired") return hub;
  hub.is_appeal_eligible = true;
  hub.is_dsa_eligible = mode !== "risk";
  hub.appeal_eligibility = hub.is_dsa_eligible ? [1, 2] : [2];
  if (mode === "limited" || mode === "expired") {
    hub.classifications.push(classification(210 * DAY, "disruptive behavior", 4, "You received a warning."));
  }
  if (mode === "expired") return hub;

  hub.account_standing.state = mode === "risk" ? 400 : 200;
  const id = sf(NOW - 3 * HOUR, 1);
  hub.classifications.push(classification(HOUR, "spam", 16, "We removed your message.", {
    appeal_ingestion_type: 2,
    flagged_content: [{
      type: "message", id: sf(NOW - 3 * HOUR), content: "Here’s the trail map for Saturday’s walk.",
      attachments: [{ id, filename: "SPOILER_trail-map.png", url: `https://cdn.discordapp.com/attachments/123/${id}/SPOILER_trail-map.png`, width: 800, height: 500 }],
    }],
  }));
  if (mode === "limited") {
    hub.guild_classifications.push(
      classification(4 * DAY, "server spam", 12, "We disabled invites for this server.", { guild_metadata: { name: "Weekend Workshop", member_type: 1 } }),
      classification(9 * DAY, "platform manipulation", 20, "We removed this server.", { guild_metadata: { name: "Indie Makers", member_type: 2 } }),
    );
    hub.classifications.push(classification(14 * DAY, "unsolicited messages", 4, "You received a warning.", { appeal_status: { status: 1 } }));
  } else if (mode === "risk") {
    hub.classifications.push(
      classification(4 * DAY, "developer policy", 4, "You received a warning.", { is_developer_classification: true }),
      classification(8 * DAY, "minimum age requirements", 3, "Confirm your age.", { is_coppa: true, appeal_ingestion_type: 1 }),
      classification(12 * DAY, "deceptive practices", 9, "Your account has limited access.", { appeal_ingestion_type: 0 }),
    );
  }
  return hub;
}

function safetyNotices(dm: Writer) {
  dm.say(59, "system", "", { embeds: [{ type: "safety_policy_notice", fields: [
    { name: "classification_id", value: sf(NOW - HOUR) }, { name: "incident_time", value: String((NOW - HOUR) / 1000) },
  ] }] });
  dm.say(10, "system", "", { embeds: [{ type: "safety_system_notification", fields: [
    { name: "header", value: "A previous warning has expired" }, { name: "body", value: "This warning no longer affects your account standing." },
    { name: "timestamp", value: String((NOW - 30 * DAY) / 1000) }, { name: "icon_type", value: "default" },
    { name: "classification_id", value: sf(NOW - 210 * DAY) }, { name: "ctas", value: "policy_violation_detail,learn_more_link" },
    { name: "learn_more_link", value: "https://discord.com/guidelines" },
  ] }] });
}

type InboxOptions = { safety: boolean; family: string | null; urgent: boolean };
export function officialInbox(messages: Map<string, Message[]>, { safety, family, urgent }: InboxOptions): Channel {
  const id = sf(Date.UTC(2023, 5, 1), 10);
  const dm = new Writer(id, null);
  if (safety) safetyNotices(dm);
  if (family) {
    const ctas = family === "connect" ? "connect_to_teen" : family === "both" ? "retry,connect_to_teen"
      : family === "review" ? "retry,request_manual_review" : "retry";
    dm.say(1, "system", "Offline age-verification notification", { embeds: [{ type: "age_verification_system_notification", fields: [
      { name: "ctas", value: ctas }, { name: "content_type", value: family === "confirm" ? "tns_set_unconfirmed" : "error" },
    ] }] });
  }
  if (urgent) dm.say(0, "system", "This is an urgent message in the offline preview.", { flags: 1 << 4 });
  messages.set(id, dm.out);
  return { id, type: 1, recipient_ids: [U.system.id], is_message_request: false, is_spam: false };
}

export function configureAccountStanding(state: MockState, owner: string, mode: string): void {
  sessions.set(state, { owner, mode, hub: fixture(mode) });
}

function current(state: MockState) {
  const session = sessions.get(state);
  return accounts.primary && session?.owner === accounts.me.id ? session : undefined;
}

export const accountStandingRoutes: Route[] = [
  {
    method: "GET", pattern: /^\/safety-hub\/@me$/,
    handler: (_, state) => {
      const session = current(state);
      if (session?.mode === "failed") return fail(503, 0, "Account standing unavailable.");
      return ok(session?.hub ?? fixture(""));
    },
  },
  {
    method: "PUT", pattern: /^\/safety-hub\/request-review\/(\d+)$/,
    handler: ({ params: [id], body, query }, state) => {
      const session = current(state);
      if (!session?.hub.is_appeal_eligible) return fail(403, 50001, "Missing Access");
      const { hub } = session;
      const row = hub.classifications.find((v) => v.id === id) ?? hub.guild_classifications.find((v) => v.id === id);
      if (!row || row.appeal_status || row.is_coppa || row.is_developer_classification ||
        (row.appeal_ingestion_type != null && row.appeal_ingestion_type !== 2) || Date.now() - msOf(id) > 182 * DAY) {
        return fail(403, 50001, "Review unavailable.");
      }
      const { signal, user_input } = body;
      if (Object.keys(query).length || Object.keys(body).length !== 2 || typeof signal !== "number" || !Number.isInteger(signal) || signal < 0 || signal > 3 ||
        typeof user_input !== "string" || user_input.length > 1024 || (user_input && !hub.is_dsa_eligible)) {
        return fail(400, 50035, "Invalid review request.");
      }
      if (session.mode === "deflected") return fail(400, 522001, "Review request declined.");
      row.appeal_status = { status: 1 };
      return noContent();
    },
  },
];

let checks = 0;

export function suspendedAccount(request: SuspendedRequest): SuspendedReply {
  switch (request.action) {
    case "standing": return { status: 200, body: checks > 1 ? fixture("") : fixture("suspended") };
    case "methods": return { status: 200, body: { methods: [{ method: 3, vendor: 1, title: "Video selfie", description: "Estimates your age. The video stays on your device." }] } };
    case "verify": return { status: 200, body: { verification_webview_url: "https://verification.example/session" } };
    case "check": return { status: 200, body: { status: ++checks > 1 ? 2 : 1 } };
    default: return { status: 200, body: { status: "submitted" } };
  }
}
