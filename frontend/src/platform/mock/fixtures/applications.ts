import type { User } from "@/discord/types";
import type { ReviewRequest } from "@/stores/actions/applicationReview";
import { dispatch } from "../emitter";
import { DAY, HOUR, MINUTE, NOW, iso, sf } from "../util";
import { G, reviewMode } from "./guilds";
import { accounts, ME, U } from "./users";

export const fields = [
  { field_type: "TERMS", required: true, label: "Read and agree to the server rules", values: [
    "Be respectful. Give feedback on the work, not the person.",
    "Keep private messages, personal details and account tokens out of screenshots.",
    "Ask troubleshooting questions in #help.",
  ] },
  { field_type: "MULTIPLE_CHOICE", required: true, label: "How did you hear about us?", choices: ["A friend", "An open source project", "Somewhere else"] },
  { field_type: "TEXT_INPUT", required: true, label: "What are you working on?" },
  { field_type: "PARAGRAPH", required: false, label: "What would you like to learn here?" },
];

type Status = "STARTED" | "SUBMITTED" | "REJECTED" | "APPROVED";

interface Applicant {
  guild_id: string;
  user_id: string;
  join_request_id: string;
  application_status: Status;
  rejection_reason: string | null;
}

export interface ApplicationFixture {
  screening: string | null;
  guild: { id: string; name: string; icon: null; splash: null; features: string[] };
  closeOnSubmit: boolean;
  requests: Map<string, Applicant>;
  update(guildId: string, status: Status): Applicant;
}

export function applicationFixture(params: URLSearchParams): ApplicationFixture {
  const screening = accounts.primary ? params.get("screening") : null;
  const application = accounts.primary ? params.get("application") : null;
  const open = application !== "closed";
  const guild = {
    id: "1250000000000000001", name: "Night School", icon: null, splash: null,
    features: application === "recruiting" ? ["MEMBER_VERIFICATION_GATE_ENABLED", "MEMBER_VERIFICATION_MANUAL_APPROVAL", "DISCOVERABLE"]
      : open ? ["MEMBER_VERIFICATION_MANUAL_APPROVAL"] : [],
  };
  let sequence = 0;
  function make(guild_id: string, application_status: Status, join_request_id = sf(NOW, ++sequence)) {
    return {
      guild_id, user_id: ME.id, join_request_id, application_status,
      rejection_reason: application_status !== "REJECTED" ? null : guild_id === guild.id && !guild.features.length
        ? "Applications are closed for this month." : "Please tell us more about your project.",
    };
  }
  const requests = new Map<string, Applicant>();
  if (screening !== null) {
    const member = G.lounge.members.find((m) => m.user_id === ME.id);
    if (member) {
      member.pending = screening !== "approved";
      if (screening === "onboarding") member.flags = 8;
      if (screening === "approved") requests.set(G.lounge.id, make(G.lounge.id, "APPROVED"));
      if (screening === "submitted" || screening === "error" || screening === "denied") {
        requests.set(G.lounge.id, make(G.lounge.id, screening === "denied" ? "REJECTED" : "SUBMITTED"));
      }
    }
  }
  switch (application) {
    case "started": requests.set(guild.id, make(guild.id, "STARTED")); break;
    case "submitted": requests.set(guild.id, make(guild.id, "SUBMITTED")); break;
    case "approved": requests.set(guild.id, make(guild.id, "APPROVED")); break;
    case "closed":
    case "rejected": requests.set(guild.id, make(guild.id, "REJECTED")); break;
  }

  function update(guild_id: string, status: Status) {
    const previous = requests.get(guild_id);
    const request = make(guild_id, status, status === "STARTED" ? undefined : previous?.join_request_id);
    requests.set(guild_id, request);
    dispatch(previous ? "GUILD_JOIN_REQUEST_UPDATE" : "GUILD_JOIN_REQUEST_CREATE", { guild_id, request });
    return request;
  }
  return { screening, guild, closeOnSubmit: application === "closing", requests, update };
}

export function reviewFixture(): ReviewRequest[] | undefined {
  if (!reviewMode) return;
  const submitted = Date.UTC(2026, 11, 14, 10);
  const maya = { id: sf(Date.UTC(2022, 2, 10)), username: "maya.ink", global_name: "Maya Chen", discriminator: "0", avatar: null };
  const rowan = { id: sf(Date.UTC(2023, 1, 25)), username: "rowan_keys", global_name: "Rowan Dale", discriminator: "0", avatar: null };

  function application(user: User, date: number, source: number, project: string, goal = ""): ReviewRequest {
    const answers = [true, source, project, goal];
    return {
      guild_id: G.lounge.id, user_id: user.id, user, join_request_id: sf(date), created_at: iso(date),
      application_status: "SUBMITTED", rejection_reason: null, interview_channel_id: null,
      form_responses: fields.map((field, i) => ({ ...field, response: answers[i] })),
    };
  }

  const requests: ReviewRequest[] = [
    application(maya, submitted, 0, "A shared sketchbook for my illustration class.",
      "I'd like to learn how to sync drawings when two people edit the same page.\nI can help with icons and accessibility reviews."),
    application(rowan, submitted - DAY, 1, "Keyboard shortcuts for a music player."),
    {
      ...application(maya, submitted - 15 * DAY, 0, "A side project."),
      application_status: "REJECTED", actioned_at: sf(submitted - 13 * DAY), actioned_by_user: U.ada,
      rejection_reason: "Please tell us more about your project.",
    },
    {
      ...application(U.iris, submitted - 4 * DAY, 2, "A color picker for dark themes.", "How to test contrast for small text."),
      application_status: "APPROVED", actioned_at: sf(submitted - DAY + HOUR), actioned_by_user: U.milo,
    },
  ];
  if (reviewMode === "many") {
    for (let i = 0; i < 103; i++) {
      const user = { id: sf(Date.UTC(2024, 0, 1) + i * DAY), username: `maker_${i + 1}`, global_name: null, discriminator: "0", avatar: null };
      requests.push(application(user, submitted - DAY - (i + 1) * MINUTE, i % 3, "A small chat client."));
    }
  }
  return requests;
}
