import { beforeEach, expect, test } from "vitest";
import type { ApexAssignment, ApexUnitAssignments } from "@/discord/experiments";
import { murmurhash3 } from "@/utils/murmurhash";
import { emit } from "./dispatcher";
import { getGuildExperimentBucket, getUserExperimentBucket } from "./experiments";
import { activityShimVersion, isEmbeddedActivityContentFilterEnabled } from "./embeddedActivityAccess";
import type { ReadyPayload } from "./normalize";

const hash = murmurhash3("2026-09-guild-spaces");
const unit = (...assignments: ApexAssignment[]): ApexUnitAssignments => ({ assignments });
function ready(user: ApexAssignment[], guild: ApexAssignment[], userId = "viewer", assignmentOwner = userId) {
  emit("READY", {
    user: { id: userId }, guilds: [{ id: "guild", experiments: unit(...guild) }],
    apex_experiments: { assignments: { 1: { [assignmentOwner]: unit(...user) } } },
  } as ReadyPayload);
}

beforeEach(() => emit("LOGOUT", {}));

test("a guild rollout cannot grant access without the current user's eligibility", () => {
  ready([[hash, 1, 0]], [[hash, 2]]);
  expect(getGuildExperimentBucket("guild", hash)).toBe(-1);
  ready([[hash, 0, 8]], [[hash, 2]]);
  expect(getGuildExperimentBucket("guild", hash)).toBe(2);
  expect(getGuildExperimentBucket("other-guild", hash)).toBe(-1);
});

test("user overrides win, but eligibility-only assignments never become a configuration", () => {
  ready([[hash, 2, 1]], [[hash, 0]]);
  expect(getGuildExperimentBucket("guild", hash)).toBe(2);
  ready([[hash, 2, 9]], [[hash, 1]]);
  expect(getGuildExperimentBucket("guild", hash)).toBe(-1);
  ready([[hash, 0, 8]], [[hash, 2, 8]]);
  expect(getGuildExperimentBucket("guild", hash)).toBe(-1);
});

test("guild updates replace assignments while temporary unavailability preserves them", () => {
  ready([[hash, 0, 8]], [[hash, 1]]);
  emit("GUILD_CREATE", { id: "guild", experiments: unit([hash, 0]) });
  expect(getGuildExperimentBucket("guild", hash)).toBe(0);
  emit("GUILD_CREATE", { id: "guild" });
  expect(getGuildExperimentBucket("guild", hash)).toBe(0);
  emit("GUILD_DELETE", { id: "guild", unavailable: true });
  expect(getGuildExperimentBucket("guild", hash)).toBe(0);
  emit("GUILD_DELETE", { id: "guild" });
  expect(getGuildExperimentBucket("guild", hash)).toBe(-1);
});

test("only the current user's shim treatment selects private ports", () => {
  const shim = murmurhash3("2026-10-embedded-app-shim-v2");
  ready([[shim, 1]], []);
  expect(activityShimVersion()).toBe("2");
  ready([[shim, 1]], [], "next", "previous");
  expect(activityShimVersion()).toBe("1");
  ready([[shim, 1, 8]], [[shim, 1]]);
  expect(activityShimVersion()).toBe("1");
});

test("a refreshed rollout replaces this account's assignments without a new sign-in", () => {
  const other = murmurhash3("2026-10-embedded-app-shim-v2");
  const refresh = (assignments: unknown) => emit("STATE_UPDATE", { apex_experiments: { assignments } });
  ready([[hash, 0, 8], [other, 1]], [[hash, 2]]);
  refresh({ 1: { someone: unit([other, 3]) } });
  refresh({ 2: { guild: unit([hash, 3]) } });
  emit("STATE_UPDATE", {});
  emit("STATE_UPDATE", { apex_experiments: null });
  expect(getUserExperimentBucket(other)).toBe(1);
  expect(getGuildExperimentBucket("guild", hash)).toBe(2);
  refresh({ 1: { viewer: unit([hash, 4, 1]) } });
  expect(getUserExperimentBucket(other)).toBe(-1);
  expect(getGuildExperimentBucket("guild", hash)).toBe(4);
  emit("LOGOUT", {});
  refresh({ 1: { viewer: unit([other, 1]) } });
  expect(getUserExperimentBucket(other)).toBe(-1);
});

test("the activity content filter uses only a current-user configuration, not guild eligibility", () => {
  const filter = murmurhash3("2026-06-content-classification-embedded-activity-filter");
  ready([], [[filter, 1]]);
  expect(isEmbeddedActivityContentFilterEnabled()).toBe(false);
  ready([[filter, 1]], []);
  expect(getUserExperimentBucket(filter)).toBe(1);
  expect(isEmbeddedActivityContentFilterEnabled()).toBe(true);
  ready([[filter, 1, 8]], [[filter, 1]]);
  expect(isEmbeddedActivityContentFilterEnabled()).toBe(false);
  ready([[filter, 1, 1]], []);
  expect(isEmbeddedActivityContentFilterEnabled()).toBe(true);
  ready([[filter, 1]], [], "replacement", "viewer");
  expect(isEmbeddedActivityContentFilterEnabled()).toBe(false);
  ready([[filter, 1]], []);
  emit("LOGOUT", {});
  expect(isEmbeddedActivityContentFilterEnabled()).toBe(false);
});

test("another account cannot inherit a prior account's eligibility or guild assignments", () => {
  ready([[hash, 0, 8]], [[hash, 2]]);
  ready([[hash, 2, 1]], [[hash, 2]], "new-viewer", "viewer");
  expect(getGuildExperimentBucket("guild", hash)).toBe(-1);
  ready([[hash, 0, 8]], [[hash, 1]]);
  emit("LOGOUT", {});
  expect(getGuildExperimentBucket("guild", hash)).toBe(-1);
});
