import { expect, test, vi } from "vitest";
import { filterQuests, sponsorLink, questInviteCode, questCollectibleNotice, questConsoleConnected, questDefaultTask, questRewardDuration, questRewardName, questTaskRunning, type Quest, type QuestReward } from "./data";
import type { ConnectedAccount } from "@/discord/connections";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, proxied: (url: string) => url }));

function rewardQuest(reward: QuestReward): Quest {
  return {
    id: "quest", config: {
      id: "quest", config_version: 2, starts_at: "2029-12-01T12:00:00Z", expires_at: "2030-01-01T12:00:00Z", features: [], assets: {},
      messages: { quest_name: "Quest", game_title: "Game", game_publisher: "Publisher" },
      rewards_config: { rewards: [reward], rewards_expire_at: "2030-02-01T12:00:00Z", platforms: [0] },
    },
  };
}

test("collectible durations follow the native week and approximate month boundaries", () => {
  const reward: QuestReward = { type: 3, sku_id: "decoration", messages: { name: "Decoration" } };
  const quest = rewardQuest(reward);
  expect(questRewardDuration(quest)).toBeNull();
  for (const [days, expected] of [[6, "6 days"], [7, "1 week"], [8, "2 weeks"], [24, "4 weeks"], [25, "1 month"], [54, "1 month"], [55, "2 months"], [355, "1 year"], [720, "2 years"]] as const) {
    reward.expires_at = new Date(Date.parse("2030-01-01T12:00:00Z") + days * 86_400_000).toISOString();
    expect(questRewardDuration(quest)).toBe(expected);
  }
});

test("Nitro extension and permanent rewards describe their actual expiration policy", () => {
  const reward: QuestReward = {
    type: 3, sku_id: "decoration", messages: { name: "Decoration" }, expiration_mode: 2,
    expires_at: new Date(2030, 0, 31, 12).toISOString(), expires_at_premium: new Date(2031, 0, 1, 12).toISOString(),
  };
  const quest = rewardQuest(reward);
  quest.config.expires_at = new Date(2030, 0, 1, 12).toISOString();
  expect(questCollectibleNotice(quest, false)).toBe("You just earned the Decoration! It's yours to show off for the next 1 month. If you think it's extra cool, keep it for longer with Nitro.");
  expect(questCollectibleNotice(quest, true)).toBe("You just earned the Decoration! With Nitro, you get to keep it until 1/1/31. Enjoy!");
  reward.expiration_mode = 3;
  expect(questCollectibleNotice(quest, true)).toBe("You just earned the Decoration! With Nitro you get to keep it. Enjoy!");
  expect(questCollectibleNotice(quest, false)).toBe("You just earned the Decoration! It's yours to show off for the next 1 month. If you think it's extra cool, keep it with Nitro.");
});

test("reward names use the claimed tier and eligible Nitro Orb amount", () => {
  const quest = rewardQuest({ type: 1, sku_id: "first", messages: { name: "First", name_with_article: "a first reward" } });
  const config = quest.config.rewards_config;
  if (!config) throw new Error("Missing reward configuration");
  config.rewards.push({ type: 1, sku_id: "second", messages: { name: "Second", name_with_article: "a second reward" } });
  quest.user_status = { user_id: "user", quest_id: quest.id, claimed_tier: 1 };
  expect(questRewardName(quest, false, true)).toBe("a second reward");
  config.rewards = [{ type: 4, sku_id: "orbs", orb_quantity: 500, premium_orb_quantity: 1000, messages: { name: "Orbs" } }];
  expect(questRewardName(quest, false)).toBe("500 Orbs");
  expect(questRewardName(quest, true)).toBe("1,000 Orbs");
});

test("fractional Nitro rewards add each SKU quantity before choosing a duration unit", () => {
  const quest = rewardQuest({ type: 5, sku_id: "1271583180566036480", quantity: 4, messages: { name: "Nitro" } });
  expect(questRewardName(quest, false)).toBe("4 hours of Nitro");
  const config = quest.config.rewards_config;
  if (!config) throw new Error("Missing reward configuration");
  config.rewards.push({ type: 5, sku_id: "1298745361602449479", quantity: 2, messages: { name: "Nitro" } });
  expect(questRewardName(quest, false)).toBe("2 days of Nitro");
});

test("console linking requires the task's provider and rejects revoked or staging connections", () => {
  const task = { type: "PLAY_ON_PLAYSTATION", target: 60 } as const;
  const account: ConnectedAccount = { type: "xbox", id: "account", name: "Player", verified: true, revoked: false, settings: {} };
  expect(questConsoleConnected(task, [account])).toBe(false);
  account.type = "playstation-stg";
  expect(questConsoleConnected(task, [account])).toBe(false);
  account.type = "playstation";
  account.revoked = true;
  expect(questConsoleConnected(task, [account])).toBe(false);
  account.revoked = false;
  account.verified = false;
  expect(questConsoleConnected(task, [account])).toBe(true);
});

test("a running console takes precedence over desktop progress only until its heartbeat expires", () => {
  const quest = rewardQuest({ type: 4, sku_id: "orbs", messages: { name: "Orbs" } });
  const desktop = { type: "PLAY_ON_DESKTOP", target: 60 } as const, console = { type: "PLAY_ON_XBOX", target: 60 } as const;
  quest.config.task_config_v2 = { join_operator: "or", tasks: { PLAY_ON_DESKTOP: desktop, PLAY_ON_XBOX: console } };
  const progress = {
    PLAY_ON_DESKTOP: { event_name: "PLAY_ON_DESKTOP", value: 30, updated_at: "2030-01-01T12:00:00Z" },
    PLAY_ON_XBOX: { event_name: "PLAY_ON_XBOX", value: 10, updated_at: "2030-01-01T12:00:00Z", heartbeat: { expires_at: "2030-01-01T12:01:00Z" } },
  };
  quest.user_status = { user_id: "user", quest_id: quest.id, progress };
  expect(questDefaultTask(quest, Date.parse("2030-01-01T12:00:00Z"))).toBe(console);
  expect(questTaskRunning(quest, console, Date.parse("2030-01-01T12:00:59Z"))).toBe(true);
  expect(questTaskRunning(quest, console, Date.parse("2030-01-01T12:01:00Z"))).toBe(false);
  expect(questDefaultTask(quest, Date.parse("2030-01-01T12:01:00Z"))).toBe(desktop);
  progress.PLAY_ON_XBOX.updated_at = "2030-01-01T12:02:00Z";
  expect(questDefaultTask(quest, Date.parse("2030-01-01T12:03:00Z"))).toBe(console);
});
test("join-server Quest links preserve the actual invite code across native and web URLs", () => {
  expect(questInviteCode("https://discord.gg/moonvale?source=quest")).toBe("moonvale");
  expect(questInviteCode("https://discord.com/invite/moonvale")).toBe("moonvale");
  expect(questInviteCode("discord://-/invite/moonvale")).toBe("moonvale");
  expect(questInviteCode("/invite/moonvale")).toBe("moonvale");
});
test("a Quest never derives an invitation from a guild ID or accepts lookalike domains and credential URLs", () => {
  expect(questInviteCode("https://discord.com/channels/1400000000000090001")).toBeNull();
  expect(questInviteCode("https://discord.gg.attacker.invalid/moonvale")).toBeNull();
  expect(questInviteCode("https://attacker.invalid@discord.gg/moonvale")).toBeNull();
  expect(questInviteCode("javascript:alert(1)")).toBeNull();
  expect(questInviteCode("1400000000000090001")).toBeNull();
});

test("a search lists fuzzy matches and puts the most similar Quest first", () => {
  const { config } = rewardQuest({ type: 4, sku_id: "orbs", messages: { name: "Orbs" } });
  const named = (id: string, quest_name: string, game_title: string): Quest => ({ id, config: { ...config, id, expires_at: "2099-01-01T00:00:00Z", messages: { quest_name, game_title, game_publisher: "Studio" } } });
  const quests = [named("1", "Harbor of Moss", "Tidewater"), named("2", "Moonvale", "Moonvale"), named("3", "Drive", "Rally")];
  expect(filterQuests(quests, "all", [], "suggested", "mos").map(({ id }) => id)).toEqual(["1"]);
  expect(filterQuests(quests, "all", [], "suggested", "mo").map(({ id }) => id)).toEqual(["2", "1"]);
});

test("a sponsor click gets its own ID and other links stay as written", () => {
  const link = "https://ad.example/click?dclid=shared&src=1";
  const first = sponsorLink(link), second = sponsorLink(link);
  expect(first).not.toContain("shared");
  expect(first).not.toBe(second);
  expect(first).toContain("src=1");
  expect(sponsorLink("https://example.com/?a=b%20c")).toBe("https://example.com/?a=b%20c");
});
