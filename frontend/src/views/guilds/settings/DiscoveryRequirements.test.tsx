import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Guild } from "@/discord/types";
import { discoveryRequirements, setModeratorMFA, type DiscoveryChecklist } from "@/stores/actions/guildDiscovery";
import { emit } from "@/stores/dispatcher";
import { getGuild } from "@/stores/guild";
import { Permissions } from "@/utils/permissions";
import { DiscoveryRequirements } from "./DiscoveryRequirements";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, proxied: (url: string) => url }));
const guild: Guild = {
  id: "716803198156800000", owner_id: "1", name: "Kitchen", icon: null, features: ["COMMUNITY"], roles: [], emojis: [], mfa_level: 0,
};
const data: DiscoveryChecklist = {
  guild_id: guild.id, sufficient: false, safe_environment: true, healthy: false, engagement_healthy: false,
  retention_healthy: false, size: false, age: false, protected: false, minimum_size: 1250, minimum_age: 15,
  nsfw_properties: {}, health_score_pending: false,
};
function ready(owner = "1", session = "a") {
  emit("READY", { user: { id: "1", mfa_enabled: true }, session_id: session, auth_session_id_hash: session, guilds: [{
    ...guild, owner_id: owner, channels: [{ type: ChannelType.GUILD_TEXT, id: "8", name: "visible" }],
    roles: [{ id: guild.id, permissions: String(Permissions.VIEW_CHANNEL | Permissions.MANAGE_GUILD) }],
    members: [{ user_id: "1", joined_at: "2025-01-01", roles: [] }],
  }] });
}
beforeEach(() => { ready(); });
afterEach(() => { request.mockReset(); emit("LOGOUT", null); });

function render(overrides: Partial<DiscoveryChecklist> = {}, features = guild.features) {
  return renderToStaticMarkup(<DiscoveryRequirements guild={{ ...guild, features }} data={{ ...data, ...overrides }} onSafety={vi.fn()} />)
    .replaceAll(/<[^>]+>/g, "").replaceAll("&#x27;", "'");
}

test("checklist uses server-specific thresholds and shows only findings in readable channels", () => {
  const result = render({ nsfw_properties: { channels_banned_keywords: { 8: ["visible-term"], 9: ["hidden-term"] }, icon: true } });
  expect(result).toContain("Fewer Than 1,250 Members");
  expect(result).toContain("at least 3 weeks old");
  expect(result).toContain("#visible: visible-term");
  expect(result).not.toContain("hidden-term");
  expect(result).toContain("One or more of your server assets");
  expect(result).toContain("Enable at the bottom of the Safety Setup tab.");
  expect(render({ age: true, size: true, protected: true })).not.toMatch(/Fewer Than|Server Too Young|Safety Setup/);
});

test("unavailable health, failed health and genuine activity shortfalls have different actions", () => {
  expect(render({ health_score_pending: true })).toContain("at least 200 members");
  expect(render({ health_score_pending: true, size: true })).toContain("so check back in about a week");
  expect(render()).not.toContain("Click here for more details");
  const health_score = { avg_nonnew_participators: 40, avg_nonnew_communicators: 20 };
  expect(render({ health_score })).not.toContain("Click here for more details");
  expect(render({ health_score: { ...health_score, avg_nonnew_communicators: 19 } })).toContain("Click here for more details");
  expect(render({ health_score: { perc_ret_w1_intentful: 0 } })).toContain("Click here for more details");
});

test("a listed server retains eligibility during the allowed grace period only", () => {
  const features = ["COMMUNITY", "DISCOVERABLE"];
  const future = { sufficient_without_grace_period: true, grace_period_end_date: "2099-01-01T00:00:00Z" };
  expect(render(future, features)).not.toContain("removed from Discovery");
  expect(render({ ...future, grace_period_end_date: "2020-01-01T00:00:00Z" }, features)).toContain("removed from Discovery");
  expect(render({}, ["COMMUNITY", "VERIFIED"])).toContain("passes all the requirements");
});

test("private reads require current Community access and reject unrelated data and in-flight account changes", async () => {
  const get = () => discoveryRequirements(guild.id, () => true);
  request.mockResolvedValueOnce({ status: 200, body: data });
  await expect(get()).resolves.toEqual(data);
  expect(request).toHaveBeenCalledWith("GET", `/guilds/${guild.id}/discovery-requirements`, null, undefined);
  request.mockResolvedValueOnce({ status: 200, body: { ...data, guild_id: "10" } });
  await expect(get()).rejects.toThrow(/Invalid Discovery/);
  emit("GUILD_UPDATE", { id: guild.id, features: [] });
  await expect(get()).rejects.toMatchObject({ name: "AbortError" });
  expect(request).toHaveBeenCalledTimes(2);
  ready();
  request.mockImplementationOnce(() => { ready("1", "b"); return { status: 200, body: data }; });
  await expect(get()).rejects.toMatchObject({ name: "AbortError" });
});

test("only the MFA-enabled owner can enable the requirement and a listed server cannot turn it off", async () => {
  const change = (level: boolean) => setModeratorMFA(guild.id, level, () => true);
  ready("2");
  await expect(change(true)).rejects.toMatchObject({ name: "AbortError" });
  ready();
  emit("USER_UPDATE", { id: "1", mfa_enabled: false });
  await expect(change(true)).rejects.toMatchObject({ name: "AbortError" });
  emit("USER_UPDATE", { id: "1", mfa_enabled: true });
  request.mockResolvedValueOnce({ status: 200, body: { level: 1 } });
  await change(true);
  expect(getGuild(guild.id)?.mfa_level).toBe(1);
  emit("GUILD_UPDATE", { id: guild.id, features: ["COMMUNITY", "DISCOVERABLE"] });
  await expect(change(false)).rejects.toMatchObject({ name: "AbortError" });
  expect(request).toHaveBeenCalledExactlyOnceWith("POST", `/guilds/${guild.id}/mfa`, null, { level: 1 });
  emit("GUILD_UPDATE", { id: guild.id, features: ["COMMUNITY"] });
  request.mockResolvedValueOnce({ status: 200, body: { level: 1 } });
  await expect(change(false)).rejects.toThrow(/Unexpected/);
  expect(getGuild(guild.id)?.mfa_level).toBe(1);
  request.mockResolvedValueOnce({ status: 200, body: { level: 0 } });
  await change(false);
  expect(getGuild(guild.id)?.mfa_level).toBe(0);
});
