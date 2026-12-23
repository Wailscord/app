import { computeFromInputs } from "@/stores/permission";
import type { GuideDraft, GuideResource } from "@/stores/actions/serverOnboardingGuide";
import { allowsGuideTarget, guideImage, guideManagement, validGuide, validGuideEmoji } from "@/stores/actions/serverOnboardingGuidePolicy";
import { hasPermission, Permissions } from "@/utils/permissions";
import { dispatch } from "../emitter";
import { type GuildFixture, GUILDS } from "../fixtures/guilds";
import { ME } from "../fixtures/users";
import { saveImage } from "../media";
import { channelPermissions, guildPermissions, visibleGuild } from "../permissions";
import type { MockState } from "../state";
import { fail, isRecord, ok, type Route } from "./core";
import { guideRoutes } from "./guide";

const guides = new WeakMap<MockState, WeakMap<GuildFixture, GuideDraft>>();
const settingsPath = /^\/guilds\/(\d+)\/new-member-welcome$/;
const denied = () => fail(403, 50013, "Missing Permissions");
const invalid = () => fail(400, 50035, "Invalid server guide");

function editableGuild(id: string) {
  const guild = visibleGuild(id);
  return guild?.properties.features.includes("COMMUNITY") && guild.members.some((m) => m.user_id === ME.id && !m.pending) &&
    hasPermission(guildPermissions(guild), guideManagement) ? guild : undefined;
}

function validSettings(state: MockState, guild: GuildFixture, draft: GuideDraft) {
  const roles = new Map(guild.roles.map((role) => [role.id, role]));
  const view = channelPermissions(state);
  return validGuide(draft, guild.emojis, (userId) => {
    const member = guild.members.find((m) => m.user_id === userId);
    return !!member && hasPermission(computeFromInputs({
      guild: guild.properties, member, roles, overwrites: [], userId, currentUserId: ME.id,
      currentUserMfa: !!ME.mfa_enabled, currentUserIsGuest: false,
    }), guideManagement);
  }, (id, type) => {
    const channel = state.channels.get(id);
    return !!channel && state.guildOf.get(id) === guild && hasPermission(view(channel), Permissions.VIEW_CHANNEL) &&
      allowsGuideTarget(channel, roles.get(guild.id), type);
  });
}

function store(state: MockState, guild: GuildFixture, draft: GuideDraft) {
  let saved = guides.get(state);
  if (!saved) guides.set(state, saved = new WeakMap());
  saved.set(guild, draft);
}

function updateGuideVisibility(state: MockState, guild: GuildFixture, draft: GuideDraft) {
  const { features } = guild.properties;
  if (features.includes("GUILD_SERVER_GUIDE") !== draft.enabled) {
    guild.properties.features = draft.enabled ? [...features, "GUILD_SERVER_GUIDE"] : features.filter((value) => value !== "GUILD_SERVER_GUIDE");
    dispatch("GUILD_UPDATE", { id: guild.id, features: guild.properties.features });
  }
  const resources = new Set(draft.resource_channels.map((row) => row.channel_id));
  for (const channel of guild.channels) {
    if (state.guildOf.get(channel.id) !== guild) continue;
    const enabled = resources.has(channel.id);
    const flags = channel.flags ?? 0;
    if (enabled === !!(flags & 128)) continue;
    channel.flags = enabled ? flags | 128 : flags & ~128;
    dispatch("CHANNEL_UPDATE", channel);
  }
}

function iconRoute(task: boolean): Route {
  const kind = task ? "new-member-actions" : "resource-channels";
  return {
    method: task ? "PATCH" : "PUT", pattern: new RegExp(`^/guilds/(\\d+)/${kind}/(\\d+)$`),
    handler(req, state) {
      const { params: [id, channelId], body } = req;
      const guild = editableGuild(id);
      if (!guild) return denied();
      const current = guides.get(state)?.get(guild) ?? guideRoutes[0].handler({ ...req, method: "GET", params: [id] }, state).body as GuideDraft;
      const action = task ? current.new_member_actions?.find((entry) => entry.channel_id === channelId) : undefined;
      const row = task ? action : current.resource_channels?.find((entry) => entry.channel_id === channelId);
      if (!row) return fail(404, 10003, "Unknown guide channel");
      const channel = state.channels.get(channelId);
      if (!channel || state.guildOf.get(channelId) !== guild || !hasPermission(channelPermissions(state)(channel), Permissions.VIEW_CHANNEL) ||
        !allowsGuideTarget(channel, guild.roles.find((role) => role.id === id), action?.action_type ?? "resource")) return denied();
      if (Object.keys(body).length !== 1) return invalid();
      const emoji = body.emoji as GuideResource["emoji"];
      const icon = "emoji" in body ? null : body.icon;
      if (!guideImage(icon) || "emoji" in body && (!task || !emoji?.name || !validGuideEmoji(emoji, guild.emojis))) return invalid();
      row.icon = saveImage(`/${kind}/${channelId}/`, row.icon, icon);
      row.emoji = emoji ? { ...emoji } : null;
      store(state, guild, current);
      return ok(structuredClone(row));
    },
  };
}

export const serverOnboardingGuideRoutes: Route[] = [
  {
    method: "GET", pattern: settingsPath,
    matches: ({ params: [id] }, state) => GUILDS.some((g) => g.id === id && guides.get(state)?.has(g)),
    handler({ params: [id] }, state) {
      const guild = visibleGuild(id);
      if (!guild?.properties.features.includes("COMMUNITY")) return denied();
      return ok(structuredClone(guides.get(state)?.get(guild)));
    },
  },
  {
    method: "PUT", pattern: settingsPath,
    handler({ params: [id], body }, state) {
      const guild = editableGuild(id);
      if (!guild) return denied();
      const { guild_id, enabled, welcome_message, new_member_actions, resource_channels } = body;
      if (guild_id !== id || !isRecord(welcome_message) || Object.keys(body).length !== 5) return invalid();
      const draft = { guild_id, enabled, welcome_message, new_member_actions, resource_channels } as GuideDraft;
      if (!validSettings(state, guild, draft)) return invalid();
      const previous = guides.get(state)?.get(guild);
      for (const key of ["new_member_actions", "resource_channels"] as const) {
        for (const row of draft[key]) {
          if ("pendingIcon" in row || row.icon && !previous?.[key].some((old) => old.channel_id === row.channel_id && old.icon === row.icon)) return invalid();
        }
      }
      store(state, guild, structuredClone(draft));
      updateGuideVisibility(state, guild, draft);
      return ok(draft);
    },
  },
  iconRoute(true), iconRoute(false),
];
