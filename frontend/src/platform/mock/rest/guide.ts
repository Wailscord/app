import { G, GUILDS } from "../fixtures/guilds";
import { fail, ok, type Route } from "./core";

const completed = new Map<string, Set<string>>();

export const guideRoutes: Route[] = [{
  method: "GET",
  pattern: /^\/guilds\/(\d+)\/new-member-welcome$/,
  handler({ params: [guildId] }) {
    const guild = GUILDS.find((g) => g.id === guildId);
    if (!guild) return fail(404, 10004, "Unknown Guild");
    if (guild !== G.lounge) return ok({ guild_id: guildId, enabled: false, welcome_message: null, new_member_actions: [], resource_channels: [] });
    const { ch, properties } = guild;
    return ok({
      guild_id: guildId,
      enabled: true,
      welcome_message: {
        author_ids: [properties.owner_id],
        message: "Welcome to the Lounge, [@username]! What are you building? We'd love to see your work, even if it's still a sketch.",
      },
      new_member_actions: [
        { channel_id: ch.general, action_type: 1, title: "Introduce yourself", description: "Tell us how you found Wailscord." },
        { channel_id: ch.showcase, action_type: 0, title: "See what others are building", description: "" },
        { channel_id: ch.events, action_type: 0, title: "Find the next community call", description: "" },
      ],
      resource_channels: [
        { channel_id: ch.rules, title: "Community rules", description: "Read these before posting." },
        { channel_id: ch.announcements, title: "Release notes", description: "What's new in Wailscord" },
      ],
    });
  },
}, {
  method: "GET",
  pattern: /^\/guilds\/(\d+)\/new-member-actions$/,
  handler({ params: [guildId] }) {
    const channel_actions = Object.fromEntries([...completed.get(guildId) ?? []].map((id) => [id, { completed: true }]));
    return ok({ guild_id: guildId, channel_actions });
  },
}, {
  method: "POST",
  pattern: /^\/guilds\/(\d+)\/new-member-action\/(\d+)$/,
  handler({ params: [guildId, channelId] }) {
    completed.set(guildId, (completed.get(guildId) ?? new Set()).add(channelId));
    return ok(null, 204);
  },
}];
