import { hash, sf } from "../util";

const pixelId = sf(Date.UTC(2025, 6, 12), 1_000);

export function pixelRoleConnection(username: string) {
  return {
    application: { id: pixelId, name: "Pixel Foundry", bot: { id: pixelId, avatar: hash("Pixel Foundry") } },
    platform_name: "Foundry Gallery", platform_username: username,
    metadata: { worlds: "1234", builder: "1", joined: "2025-08-03T12:00:00Z" },
    application_metadata: {
      worlds: { key: "worlds", name: "Worlds built", type: 2 },
      builder: { key: "builder", name: "Featured builder", type: 7 },
      joined: { key: "joined", name: "Member since", type: 6 },
    },
  };
}
