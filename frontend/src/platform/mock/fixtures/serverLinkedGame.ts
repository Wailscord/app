import type { GuildFixture } from "./guilds";

export const linkedGameDemo = { application_id: "1520000000000000101", game_organization_id: "test-clan" };
export const linkedGameScenarios = new WeakMap<GuildFixture, string>();

export function setupLinkedGame(guild: GuildFixture, scenario: string) {
  if (scenario !== "linked" && scenario !== "error" && scenario !== "missing") return;
  linkedGameScenarios.set(guild, scenario);
  guild.properties.linked_game_organization = linkedGameDemo;
  guild.roles.push({
    id: "1520000000000000102", name: "Navigator", color: 0x64b5f6, position: guild.roles.length, managed: true,
    hoist: false, permissions: "0", mentionable: false,
    tags: { game_organization_id: linkedGameDemo.game_organization_id, game_organization_application_id: linkedGameDemo.application_id },
  });
  const channel = guild.channels.find((row) => row.id === guild.ch.general);
  if (channel) {
    const lobby = { ...linkedGameDemo, lobby_id: "1520000000000000103", lobby_name: "Campfire",
      linked_by: guild.properties.owner_id, linked_at: guild.joinedAt };
    channel.linked_lobby = lobby;
  }
}
