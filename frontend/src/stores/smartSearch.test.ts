import { expect, test } from "vitest";
import type { ApexAssignment } from "@/discord/experiments";
import { ChannelType } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { emit } from "./dispatcher";
import { canSmartSearch, smartChannel } from "./smartSearch";

const util = murmurhash3("2026-03-conversation-highlighting-utility");
const userNLP = murmurhash3("2026-09-mobile-nlp-search-user-flag");
const guildNLP = murmurhash3("2026-09-mobile-nlp-search-guild-experiment");
const processing = "CONVERSATIONS_EXTRACTION_PROCESSING";
const scope = { guildId: "100", channelIds: ["101"] };
function ready(user: ApexAssignment[], features: string[], guild: ApexAssignment[] = [], id = "100") {
  emit("READY", { user: { id: "1" }, auth_session_id_hash: "a", session_id: "gateway",
    apex_experiments: { assignments: { 1: { "1": { assignments: user } } } },
    private_channels: [{ id: "301", type: ChannelType.DM, recipient_ids: ["3"] }],
    guilds: [{ id, owner_id: "4", joined_at: "2026-01-01", features, experiments: { assignments: guild },
      roles: [{ id, permissions: "66560" }], members: [{ user_id: "1", roles: [] }],
      channels: [{ id: "101", type: ChannelType.GUILD_TEXT }, { id: "102", type: ChannelType.GUILD_TEXT }],
      threads: [{ id: "104", type: ChannelType.PUBLIC_THREAD, parent_id: "101" }],
    }],
  });
}

test("conversation processing alone, staff and invisible guilds don't qualify", () => {
  ready([[util, 2]], [processing]);
  expect(canSmartSearch(scope)).toBe(false);
  ready([[util, 2]], ["DISCOVERABLE"]);
  expect(canSmartSearch(scope)).toBe(false);
  ready([[util, 1], [murmurhash3("2026-04-topical-navigation-staff-control"), 1]], ["DISCOVERABLE", processing]);
  expect(canSmartSearch(scope)).toBe(false);
  ready([[util, 2]], ["DISCOVERABLE", processing], [], "373");
  expect(canSmartSearch({ guildId: "373", channelIds: [] })).toBe(false);
  ready([[util, 2]], ["DISCOVERABLE", processing]);
  expect(canSmartSearch(scope)).toBe(true);
});

test("the alternate rollout requires both assignments and does not require conversation extraction", () => {
  const both: ApexAssignment[] = [[userNLP, 1], [guildNLP, 0, 8]];
  ready(both, ["DISCOVERABLE"]);
  expect(canSmartSearch(scope)).toBe(false);
  ready([[guildNLP, 0, 8]], ["DISCOVERABLE"], [[guildNLP, 1]]);
  expect(canSmartSearch(scope)).toBe(false);
  ready(both, [], [[guildNLP, 1]]);
  expect(canSmartSearch(scope)).toBe(false);
  ready(both, ["DISCOVERABLE"], [[guildNLP, 1]]);
  expect(canSmartSearch(scope)).toBe(true);
});

test("one inaccessible filter disables the whole request, including threads in opted-out channels", () => {
  ready([[util, 2]], ["DISCOVERABLE", processing]);
  expect(smartChannel("100", "104")).toBe(true);
  expect(canSmartSearch({ ...scope, channelIds: ["101", "301"] })).toBe(false);
  expect(canSmartSearch({ guildId: "@me", channelIds: [] })).toBe(false);
  emit("CHANNEL_UPDATE", { id: "101", guild_id: "100", flags: 2048 });
  expect(smartChannel("100", "104")).toBe(false);
  expect(canSmartSearch({ ...scope, channelIds: ["101", "102"] })).toBe(false);
  expect(canSmartSearch({ ...scope, channelIds: ["102"] })).toBe(true);
  emit("GUILD_ROLE_UPDATE", { guild_id: "100", role: { id: "100", permissions: "1024" } });
  expect(canSmartSearch({ ...scope, channelIds: ["102"] })).toBe(false);
});
