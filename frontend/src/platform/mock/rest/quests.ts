import type { Quest, QuestStatus } from "@/views/quests/data";
import { dispatch, later } from "../emitter";
import { ME } from "../fixtures/users";
import { fail, notFound, ok, q1, type Route } from "./core";
import { mockConnections } from "./connections";

const DISMISSED: Record<string, number> = { "10": 2, "4": 4, "5": 8 };
function publish(status: QuestStatus) { const user_status = structuredClone(status); later(0, () => dispatch("QUESTS_USER_STATUS_UPDATE", { user_status })); }
function available(quest: Quest) { return Date.parse(quest.config.starts_at) <= Date.now() && Date.parse(quest.config.expires_at) > Date.now(); }
export const questRoutes: Route[] = [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/profile$/, matches: (r, s) => [...s.quests.quests.values()].some((quest) => quest.config.task_config_v2?.tasks.ACHIEVEMENT_IN_PLATFORM?.entity_ids?.includes(r.params[0])), handler: (r, s) => {
    const guild = s.gameCommunities.guilds.get(r.params[0]);
    return guild ? ok({ id: guild.id, name: guild.properties.name, description: guild.properties.description, icon_hash: guild.properties.icon, online_count: 38, member_count: guild.memberCount }) : notFound("offline Quest server");
  } },
  { method: "GET", pattern: /^\/quests\/@me$/, handler: (_r, s) => ok({ quests: structuredClone([...s.quests.quests.values()].filter((quest) => !s.quests.excluded.has(quest.id))), excluded_quests: [...s.quests.excluded].map((id) => ({ id })), quest_enrollment_blocked_until: s.quests.enrollmentBlockedUntil, quest_access_suspended_until: s.quests.suspendedUntil }) },
  { method: "GET", pattern: /^\/quests\/@me\/claimed$/, handler: (_r, s) => ok({ quests: structuredClone([...s.quests.quests.values()].filter((quest) => quest.user_status?.claimed_at)) }) },
  { method: "GET", pattern: /^\/quests\/get-decisions$/, handler: (_r, s) => {
    if (!s.quests.hero) return ok({ decisions: [] });
    const { starts_at, ends_at, ...creative_content } = structuredClone(s.quests.hero);
    return ok({ decisions: [{ creative: { creative_type: 2, creative_content, starts_at, ends_at } }] });
  } },
  { method: "GET", pattern: /^\/quests\/decision$/, handler: (_r, s) => {
    const quest = [...s.quests.quests.values()].find((entry) => !s.quests.excluded.has(entry.id) && available(entry) && !entry.user_status?.claimed_at);
    return ok({ creative: quest ? { creative_type: 1, creative_content: { id: quest.id } } : null, request_id: "offline-decision", response_ttl_seconds: 21_600 });
  } },
  { method: "GET", pattern: /^\/quests\/earned-decision$/, handler: (r, s) => {
    const ids = q1(r, "quest_ids")?.split(",") ?? [];
    return ok({ quests: Object.fromEntries(ids.filter((id) => s.quests.quests.has(id) && !s.quests.excluded.has(id)).map((id) => [id, {}])), response_ttl_seconds: 21_600 });
  } },
  { method: "POST", pattern: /^\/quests\/(\d+)\/dismissible-content\/(4|5|10)\/dismiss$/, handler: (r, s) => {
    const quest = s.quests.quests.get(r.params[0]);
    if (!quest) return notFound("offline Quest");
    quest.user_status ??= { user_id: ME.id, quest_id: quest.id };
    quest.user_status.dismissed_quest_content = (quest.user_status.dismissed_quest_content ?? 0) | DISMISSED[r.params[1]];
    publish(quest.user_status);
    return ok(structuredClone(quest.user_status));
  } },
  { method: "GET", pattern: /^\/quests\/(\d+)$/, handler: (r, s) => { const quest = s.quests.quests.get(r.params[0]); return quest ? ok(structuredClone(quest.config)) : notFound("offline Quest"); } },
  { method: "POST", pattern: /^\/quests\/(\d+)\/enroll$/, handler: (r, s) => {
    const quest = s.quests.quests.get(r.params[0]);
    if (!quest) return notFound("offline Quest");
    if (!available(quest) || s.quests.excluded.has(quest.id) || s.quests.enrollmentBlockedUntil && Date.parse(s.quests.enrollmentBlockedUntil) > Date.now() || s.quests.suspendedUntil && Date.parse(s.quests.suspendedUntil) > Date.now()) return fail(403, 50001, "This offline Quest is unavailable.");
    if (!quest.user_status?.enrolled_at) quest.user_status = { user_id: ME.id, quest_id: quest.id, enrolled_at: new Date().toISOString(), completed_at: null, claimed_at: null, progress: {} };
    publish(quest.user_status);
    return ok(structuredClone(quest.user_status));
  } },
  { method: "POST", pattern: /^\/quests\/(\d+)\/video-progress$/, handler: (r, s) => {
    const quest = s.quests.quests.get(r.params[0]), timestamp = r.body.timestamp;
    if (!quest) return notFound("offline Quest");
    const task = quest.config.task_config_v2?.tasks.WATCH_VIDEO;
    if (!available(quest) || !task || !quest.user_status?.enrolled_at) return fail(403, 50001, "Accept an available offline video Quest first.");
    if (typeof timestamp !== "number" || !Number.isFinite(timestamp) || timestamp < 0) return fail(400, 50035, "Invalid offline video timestamp.");
    const status = quest.user_status;
    status.progress ??= {};
    status.progress.WATCH_VIDEO = { event_name: "WATCH_VIDEO", value: Math.max(status.progress.WATCH_VIDEO?.value ?? 0, timestamp), updated_at: new Date().toISOString() };
    if (timestamp >= task.target && !status.completed_at) status.completed_at = new Date().toISOString();
    publish(status);
    return ok(null);
  } },
  { method: "POST", pattern: /^\/quests\/(\d+)\/heartbeat$/, handler: (r, s) => {
    const quest = s.quests.quests.get(r.params[0]), status = quest?.user_status;
    if (!quest || !status?.enrolled_at || status.completed_at || !available(quest)) return fail(403, 50001, "Accept an available offline Quest first.");
    const task = Object.values(quest.config.task_config_v2?.tasks ?? {}).find((entry) => entry.type === "PLAY_ON_DESKTOP" || entry.type === "PLAY_ACTIVITY");
    if (!task || !r.body.terminal && !task.applications?.some(({ id }) => id === r.body.application_id)) return fail(400, 50035, "This offline Quest needs another game.");
    const now = Date.now(), previous = status.progress?.[task.type], since = Date.parse(previous?.heartbeat?.last_beat_at ?? "");
    const value = Math.min(task.target, (previous?.value ?? 0) + (now - since < 90_000 ? (now - since) / 1000 : 0));
    status.progress = { [task.type]: { event_name: task.type, value, updated_at: new Date(now).toISOString(),
      heartbeat: r.body.terminal ? null : { last_beat_at: new Date(now).toISOString(), expires_at: new Date(now + 90_000).toISOString() } } };
    if (value >= task.target) status.completed_at = new Date(now).toISOString();
    publish(status);
    return ok(structuredClone(status));
  } },
  { method: "POST", pattern: /^\/quests\/(\d+)\/console\/(start|stop)$/, handler: (r, s) => {
    const quest = s.quests.quests.get(r.params[0]);
    if (!quest) return notFound("offline Quest");
    if (!quest.user_status?.enrolled_at || !available(quest)) return fail(403, 50001, "Accept an available offline console Quest first.");
    if (r.params[1] === "stop") return ok(null);
    const tasks = quest.config.task_config_v2?.tasks;
    const connected = mockConnections(s).accounts.some((account) => account.revoked === false &&
      (account.type === "xbox" && tasks?.PLAY_ON_XBOX || account.type === "playstation" && tasks?.PLAY_ON_PLAYSTATION));
    return ok({ error_hints_v2: [{ message: connected
      ? "No console launch has been reported in this fictional offline demo."
      : "No console account is connected in this fictional offline demo." }] });
  } },
  { method: "POST", pattern: /^\/quests\/(\d+)\/in-platform\/check$/, handler: (r, s) => {
    const quest = s.quests.quests.get(r.params[0]);
    if (!quest?.user_status?.enrolled_at || !available(quest)) return fail(400, 50035, "Accept an available offline Quest first.");
    const id = quest.config.task_config_v2?.tasks.ACHIEVEMENT_IN_PLATFORM?.entity_ids?.[0];
    const guild = id ? s.gameCommunities.guilds.get(id) : undefined;
    if (guild?.members.some((member) => member.user_id === ME.id) && !s.gameCommunities.lurking.has(guild.id) && guild.properties.joined_at) {
      quest.user_status.completed_at ??= new Date().toISOString();
      quest.user_status.progress = { ACHIEVEMENT_IN_PLATFORM: { event_name: "ACHIEVEMENT_IN_PLATFORM", value: 1 } };
      publish(quest.user_status);
    }
    return ok({ quest_user_status: structuredClone(quest.user_status) });
  } },
  { method: "POST", pattern: /^\/quests\/creatives\/(\d+)\/claim-reward$/, handler: (r, s) => {
    const hero = s.quests.hero, series = hero?.quest_series, status = series?.reward_config_user_status;
    const rewards = series?.reward_config_quest.rewards_config;
    if (!hero || hero.id !== r.params[0] || !hero.features?.includes(2) || !rewards || !status || status.user_id !== ME.id || r.body.ad_creative_type !== 2) return notFound("offline Quest series");
    if (!hero.quest_ids?.length || !hero.quest_ids.every((id) => !s.quests.excluded.has(id) && s.quests.quests.get(id)?.user_status?.completed_at) ||
      Date.parse(hero.ends_at ?? "") <= Date.now() || Date.parse(rewards.rewards_expire_at) <= Date.now() || Date.parse(s.quests.suspendedUntil ?? "") > Date.now()) {
      return fail(403, 50001, "This offline series reward isn't available.");
    }
    if (s.quests.pendingClaims.has(status.quest_id)) return ok(null, 202);
    if (!status.claimed_at) {
      status.claimed_at = new Date().toISOString();
      s.orbs.balance += rewards.rewards.reduce((sum, entry) => sum + (entry.type === 4 ? entry.orb_quantity ?? 0 : 0), 0);
      publish(status);
      later(0, () => dispatch("VIRTUAL_CURRENCY_BALANCE_UPDATE", { balance: s.orbs.balance, totalRedeemed: s.orbs.totalRedeemed }));
    }
    return ok({ claimed_at: status.claimed_at, errors: [], entitlements: rewards.rewards.map((entry) => ({ sku_id: entry.sku_id, consumed: false })) });
  } },
  { method: "POST", pattern: /^\/quests\/(\d+)\/claim-reward$/, handler: (r, s) => {
    const quest = s.quests.quests.get(r.params[0]);
    if (!quest) return notFound("offline Quest");
    const reward = quest.config.rewards_config, status = quest.user_status;
    if (!reward || !status?.completed_at || Date.parse(reward.rewards_expire_at) <= Date.now()) return fail(403, 50001, "This offline reward isn't available.");
    if (r.body.platform !== 0) return fail(400, 50035, "Choose an offline reward platform.");
    if (s.quests.pendingClaims.has(quest.id)) return ok(null, 202);
    if (!status.claimed_at) {
      status.claimed_at = new Date().toISOString();
      s.orbs.balance += reward.rewards.reduce((sum, entry) => sum + (entry.type === 4 ? entry.orb_quantity ?? 0 : 0), 0);
      if (reward.rewards.some((entry) => entry.type === 1)) s.quests.codes.set(quest.id, { user_id: ME.id, quest_id: quest.id, code: "OFFLINE-NOT-REDEEMABLE", platform: reward.platforms[0] ?? 0, claimed_at: status.claimed_at });
      publish(status);
      later(0, () => dispatch("VIRTUAL_CURRENCY_BALANCE_UPDATE", { balance: s.orbs.balance, totalRedeemed: s.orbs.totalRedeemed }));
    }
    return ok({ claimed_at: status.claimed_at, errors: [], entitlements: reward.rewards.map((entry) => ({ sku_id: entry.sku_id, consumed: false,
      ...(entry.type === 1 && { tenant_metadata: { quest_rewards: { reward: { tag: 1, reward_code: structuredClone(s.quests.codes.get(quest.id)) } } } }) })) });
  } },
  { method: "GET", pattern: /^\/quests\/(\d+)\/reward-code$/, handler: (r, s) => { const code = s.quests.codes.get(r.params[0]); return code ? ok(structuredClone(code)) : notFound("offline reward code"); } },
];
