import { dispatch } from "../emitter";
import { fields } from "../fixtures/applications";
import { G, GUILDS } from "../fixtures/guilds";
import { ME } from "../fixtures/users";
import { reviewRoutes } from "./applicationReview";
import { managedGuild, savedForm, serverAccessRoutes } from "./serverAccess";
import { fail, isRecord, noContent, notFound, ok, type Route } from "./core";

const version = "2026-11-18T16:00:00.000000+00:00";

export const screeningRoutes: Route[] = [
  ...reviewRoutes,
  ...serverAccessRoutes,
  {
    method: "PUT", pattern: /^\/guilds\/(\d+)\/members\/@me$/,
    matches: ({ params: [id] }, { applications: { guild } }) => id === guild.id && guild.features.includes("DISCOVERABLE"),
    handler: (_, { applications: { guild, requests } }) => ok({ id: guild.id, show_verification_form: true, join_request: requests.get(guild.id) }),
  },
  {
    method: "GET", pattern: /^\/users\/@me\/join-request-guilds$/,
    handler: (_, { applications: { guild, requests } }) => ok(requests.has(guild.id) ? [guild] : []),
  },
  {
    method: "DELETE", pattern: /^\/guilds\/(\d+)\/requests\/@me$/,
    handler: ({ params: [id] }, { applications: { requests, screening } }) => {
      const current = requests.get(id);
      if (!current) return notFound("Join Request");
      if (id === G.lounge.id && screening === "error") return fail(500, 0, "Could not withdraw your application.");
      requests.delete(id);
      dispatch("GUILD_JOIN_REQUEST_DELETE", { guild_id: id, user_id: ME.id, id: current.join_request_id });
      return noContent();
    },
  },
  {
    method: "POST", pattern: /^\/guilds\/(\d+)\/requests\/@me$/,
    handler: ({ params: [id] }, { applications: { guild, requests, update } }) => {
      if (id !== guild.id || requests.get(id)?.application_status !== "REJECTED") return notFound("Rejected Application");
      if (!guild.features.includes("MEMBER_VERIFICATION_MANUAL_APPROVAL")) return fail(403, 50001, "Applications are closed.");
      return ok(update(id, "STARTED"));
    },
  },
  {
    method: "GET", pattern: /^\/guilds\/(\d+)\/member-verification$/,
    handler: ({ params: [id], query }, state) => {
      const { guild, screening } = state.applications;
      const lounge = id === G.lounge.id && GUILDS.includes(G.lounge);
      const managed = managedGuild(id);
      if (!lounge && id !== guild.id && !managed) return notFound("Guild Member Verification");
      const saved = savedForm(state, id);
      if (saved && (managed || lounge && screening)) return ok({ ...saved, ...(query.with_guild?.[0] === "true" && { guild: (managed ?? G.lounge).properties }) });
      if (managed && !lounge) return ok({ version, form_fields: [] });
      const extra = lounge && screening === "unsupported";
      const rulesOnly = screening === "rules" || screening === "onboarding" || (!screening && !G.lounge.properties.features.includes("MEMBER_VERIFICATION_MANUAL_APPROVAL"));
      const form_fields = lounge && rulesOnly ? fields.slice(0, 1)
        : extra ? [...fields, { field_type: "VERIFICATION", required: true, label: "Verify your membership" }] : fields;
      const description = lounge ? "Welcome to the lounge! Read the rules and tell us a bit about yourself." : "What would you like to study at Night School?";
      return ok({ version, description, form_fields, ...(query.with_guild?.[0] === "true" && { guild: lounge ? G.lounge.properties : guild }) });
    },
  },
  {
    method: "POST", pattern: /^\/guilds\/(\d+)\/requests\/(\d+)\/ack$/,
    handler: ({ params: [id, requestId] }, { applications: { requests } }) => {
      const current = requests.get(id);
      if (current?.application_status !== "APPROVED" || current.join_request_id !== requestId) return notFound("Approval");
      requests.delete(id);
      dispatch("GUILD_JOIN_REQUEST_UPDATE", { guild_id: id, request: { ...current, last_seen: new Date().toISOString() } });
      return noContent();
    },
  },
  {
    method: "PUT", pattern: /^\/guilds\/(\d+)\/requests\/@me$/,
    handler: ({ params: [id], body }, state) => {
      const { applications } = state;
      const { guild, requests, screening, update, closeOnSubmit } = applications;
      const member = id === G.lounge.id && GUILDS.includes(G.lounge) ? G.lounge.members.find((entry) => entry.user_id === ME.id) : undefined;
      const current = requests.get(id);
      if (id !== guild.id && !member?.pending) return notFound("Pending Member");
      const recruiting = !current && guild.features.includes("DISCOVERABLE");
      if (id === guild.id ? !recruiting && current?.application_status !== "STARTED" : current) {
        return fail(400, 50035, "You don't have an open application.");
      }
      if (member && screening === "changed") applications.screening = "rules";
      const answers = body.form_fields;
      const saved = savedForm(state, id);
      const prompts = saved?.form_fields ?? (member && (applications.screening === "rules" || screening === "onboarding") ? fields.slice(0, 1) : fields);
      if (Array.isArray(answers) && answers.length !== prompts.length) {
        return { status: 400, body: { code: 50035, message: "Invalid Form Body", errors: { form_fields: { _errors: [{ message: "Fields changed" }] } } } };
      }
      if (body.version !== (saved?.version ?? version) || !Array.isArray(answers) || prompts.some((field, index) => {
        const answer: unknown = answers[index];
        if (!isRecord(answer) || answer.field_type !== field.field_type || answer.label !== field.label) return true;
        const value = answer.response;
        if (field.values) return value !== true;
        if (field.choices) return typeof value !== "number" || !Number.isInteger(value) || !field.choices[value];
        if (!field.required && value == null) return false;
        return typeof value !== "string" || (field.required && !value.trim()) || value.length > (field.field_type === "TEXT_INPUT" ? 150 : 1000);
      })) return fail(400, 50035, "Check your answers and agree to the server rules.");
      if (!member && closeOnSubmit) {
        guild.features = [];
        return ok(update(id, "REJECTED"));
      }
      if (!member || screening === "pending" || screening === "submitted" || screening === "denied" || screening === "error") {
        return ok(update(id, "SUBMITTED"));
      }
      const request = update(id, screening === "rejected" ? "REJECTED" : "APPROVED");
      if (request.application_status === "APPROVED") {
        member.pending = false;
        dispatch("GUILD_MEMBER_UPDATE", { ...member, guild_id: id });
      }
      return ok(request);
    },
  },
];
