import { dispatch } from "../emitter";
import { G, GUILDS } from "../fixtures/guilds";
import { onboardingSettings } from "./serverOnboarding";
import { ME } from "../fixtures/users";
import { fail, isRecord, notFound, ok, type Route } from "./core";

const { lounge } = G;
const loadError = new URLSearchParams(globalThis.location?.search).get("serverOnboarding") === "loadError";
const prompts = [
  {
    id: "1300000000000000900", title: "What do you like working on?", single_select: false, required: false, type: 0, in_onboarding: true,
    options: [
      { id: "1300000000000000901", title: "Development", emoji: { id: null, name: "\u{1F6E0}\uFE0F", animated: false }, description: "Help other members build and debug their clients.", role_ids: [lounge.role.Contributors], channel_ids: [lounge.ch.help] },
      { id: "1300000000000000902", title: "Art and design", emoji: { id: null, name: "\u{1F3A8}", animated: false }, description: "Share illustrations, themes and mockups.", role_ids: [lounge.role.Artists], channel_ids: [lounge.ch.showcase] },
    ],
  },
  {
    id: "1300000000000000910", title: "Which updates do you want to follow?", single_select: true, required: true, type: 0, in_onboarding: true,
    options: [
      { id: "1300000000000000911", title: "Release notes", role_ids: [], channel_ids: [lounge.ch.announcements] },
      { id: "1300000000000000912", title: "Release notes and community calls", role_ids: [], channel_ids: [lounge.ch.announcements, lounge.ch.events, lounge.ch.stage] },
    ],
  },
  {
    id: "1300000000000000920", title: "Where do you use Discord?", single_select: false, required: false, type: 1, in_onboarding: true,
    options: ["Windows", "macOS", "Linux", "Android", "iOS", "Web browser"].map((title, index) => ({ id: `130000000000000092${index + 1}`, title, role_ids: [], channel_ids: [lounge.ch.help] })),
  },
];
const existingAnswers = prompts.map((prompt) => prompt.options[0].id);

export const onboardingRoutes: Route[] = [
  {
    method: "GET", pattern: /^\/guilds\/(\d+)\/onboarding$/,
    handler: ({ params: [id] }, state) => {
      if (!GUILDS.some((g) => g.id === id && g.properties.features.includes("COMMUNITY"))) return notFound("Guild Onboarding");
      if (loadError) return fail(503, 0, "Unavailable");
      const settings = onboardingSettings(state, id, prompts);
      const responses = id === lounge.id ? state.onboardingResponses ?? (state.applications.screening === "onboarding" ? [] : existingAnswers) : [];
      const seen = new URLSearchParams(globalThis.location?.search).get("customize") === "new" ? 1 : prompts.length;
      const known = settings.prompts.slice(0, seen);
      return ok({ ...settings, responses, onboarding_prompts_seen: Object.fromEntries(known.map((prompt) => [prompt.id, 1])),
        onboarding_responses_seen: Object.fromEntries(known.flatMap((prompt) => seen === 1 ? prompt.options.slice(0, 1) : prompt.options).map((option) => [option.id, 1])) });
    },
  },
  ...["POST", "PUT"].map((method): Route => ({
    method, pattern: /^\/guilds\/(\d+)\/onboarding-responses$/,
    handler: ({ params: [id], body }, state) => {
      const member = lounge.members.find((entry) => entry.user_id === ME.id);
      if (id !== lounge.id || !member) return notFound("Guild Member");
      const incomplete = !!((member.flags ?? 0) & 8) && !((member.flags ?? 0) & 2);
      if (member.pending || (method === "POST") !== incomplete) return fail(403, 50001, "Onboarding unavailable");
      const answers = body.onboarding_responses;
      const settings = onboardingSettings(state, id, prompts);
      if (!settings.enabled) return fail(403, 50001, "Onboarding disabled");
      const questions = settings.prompts.filter((prompt) => !prompt.disabled && (!incomplete || prompt.in_onboarding));
      const options = questions.flatMap((prompt) => prompt.options);
      if (!Array.isArray(answers) || !isRecord(body.onboarding_prompts_seen) || !isRecord(body.onboarding_responses_seen) ||
          answers.some((answer) => !options.some((option) => option.id === answer)) ||
          questions.some((prompt) => {
            const count = prompt.options.filter((option) => answers.includes(option.id)).length;
            return (prompt.required && !count) || (prompt.single_select && count > 1);
          })) return fail(400, 50035, "Invalid onboarding responses");
      state.onboardingResponses = answers;
      if (method === "POST") member.flags = (member.flags ?? 0) | 2;
      const roles = new Set(member.roles);
      for (const option of options) for (const role of option.role_ids ?? []) {
        if (answers.includes(option.id)) roles.add(role);
        else roles.delete(role);
      }
      member.roles = [...roles];
      dispatch("GUILD_MEMBER_UPDATE", { ...member, guild_id: id });
      return ok(body);
    },
  })),
];
