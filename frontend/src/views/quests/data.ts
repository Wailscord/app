import { proxied } from "@/platform/native";
import { getLocale, t } from "@/i18n";
import type { ConnectedAccount } from "@/discord/connections";
import { fuzzy } from "@/utils/fuzzy";
import { jaroWinkler } from "@/utils/jaroWinkler";

const fractionalPremiumHours: Readonly<Record<string, number>> = { "1271583180566036480": 1, "1298745361602449479": 24, "1333912750274904064": 72 };

export type QuestTaskType = "WATCH_VIDEO" | "WATCH_VIDEO_ON_MOBILE" | "PLAY_ON_DESKTOP" | "STREAM_ON_DESKTOP" | "PLAY_ON_XBOX" | "PLAY_ON_PLAYSTATION" | "PLAY_ACTIVITY" | "ACHIEVEMENT_IN_GAME" | "ACHIEVEMENT_IN_ACTIVITY" | "ACHIEVEMENT_IN_PLATFORM";
export interface QuestVideoAsset { url: string; width?: number; height?: number; thumbnail?: string; caption?: string; transcript?: string }
export interface QuestTask {
  type: QuestTaskType; target: number; applications?: { id: string }[]; event_name?: string; entity_ids?: string[]; deep_link?: string;
  account_link_instructions?: string;
  assets?: { video?: QuestVideoAsset; video_low_res?: QuestVideoAsset; video_hls?: QuestVideoAsset };
  messages?: { video_title?: string; task_title?: string; task_description?: string };
}
export interface QuestReward {
  type: number; sku_id: string; asset?: string; asset_video?: string; orb_quantity?: number; premium_orb_quantity?: number;
  redemption_link?: string; expires_at?: string; expiration_mode?: 1 | 2 | 3; expires_at_premium?: string; quantity?: number;
  messages: { name: string; name_with_article?: string; redemption_instructions_by_platform?: Record<string, string> };
}
export interface QuestStatus {
  user_id: string; quest_id: string; enrolled_at?: string | null; completed_at?: string | null; claimed_at?: string | null;
  stream_progress_seconds?: number; orb_quantity_claimed?: number | null; claimed_tier?: number | null; dismissed_quest_content?: number;
  progress?: Record<string, { event_name: string; value: number; completed_at?: string | null; updated_at?: string; heartbeat?: { last_beat_at?: string; expires_at?: string } | null }>;
}
export interface QuestConfig {
  id: string; config_version: number; starts_at: string; expires_at: string; features: (number | string)[];
  assets: {
    hero?: string; hero_video?: string; quest_bar_hero?: string; quest_bar_hero_video?: string;
    game_tile?: string; game_tile_light?: string; game_tile_dark?: string;
    logotype?: string; logotype_light?: string; logotype_dark?: string;
  };
  cosponsor_metadata?: { name: string; logotype?: string; logotype_light?: string; logotype_dark?: string };
  colors?: { primary: string; secondary: string };
  messages: { quest_name: string; game_title: string; game_publisher: string };
  task_config_v2?: { join_operator: string; tasks: Partial<Record<QuestTaskType, QuestTask>> };
  rewards_config?: { assignment_method?: number; rewards: QuestReward[]; rewards_expire_at: string; platforms: number[] };
  rewards?: { type: number; sku_id: string; name: string; name_with_article?: string; asset?: string; orb_quantity?: number }[];
  cta_config?: { link?: string; button_label?: string; subtitle?: string }; share_policy?: "shareable_everywhere" | "not_shareable";
}
export interface Quest { id: string; config: QuestConfig; user_status?: QuestStatus | null; preview?: boolean; traffic_metadata_sealed?: string | null }
export interface QuestRewardCode { user_id: string; quest_id: string; code: string; platform: number; claimed_at: string }
export interface QuestClaim {
  claimed_at?: string | null; entitlements: { sku_id: string; consumed?: boolean; tenant_metadata?: { quest_rewards?: { reward: { tag: number; reward_code?: QuestRewardCode } } } }[];
  errors: unknown[];
}
export interface QuestList { quests: Quest[]; excluded_quests?: { id: string; replacement_id?: string | null }[]; quest_enrollment_blocked_until?: string | null; quest_access_suspended_until?: string | null }
export interface QuestHeroEntrypoint {
  linear_gradient?: { start?: string; end?: string };
  radial_gradient?: { start?: string; end?: string };
  gradient_preset?: number;
  image?: string;
  tooltip_image?: string;
  tooltip_title?: string;
  tooltip_subtitle?: string;
}
export interface QuestHero {
  id: string; label_title: string; label_subtitle: string; hero_image?: string; hero_video?: string; sponsor_image?: string; shelf_image?: string; shelf_video?: string;
  cta?: { url: string; button_label: string }; quest_ids?: string[];
  features?: number[];
  quest_series?: { reward_config_quest: QuestConfig; reward_config_user_status?: QuestStatus | null };
  starts_at?: string; ends_at?: string; quest_home_entrypoint?: QuestHeroEntrypoint;
}
function heroGradient(value: QuestHeroEntrypoint["linear_gradient"]): boolean { return !!value?.start && !!value.end; }
export function questHeroHasEntrypoint(hero: QuestHero | null): boolean {
  const entry = hero?.quest_home_entrypoint;
  return !!entry && (!!entry.image || heroGradient(entry.linear_gradient) || heroGradient(entry.radial_gradient) || !!entry.tooltip_title && !!entry.tooltip_subtitle);
}
export type QuestTheme = "light" | "dark";
type ThemedAsset = Pick<QuestConfig["assets"], "game_tile" | "logotype" | "game_tile_light" | "game_tile_dark" | "logotype_light" | "logotype_dark">;
export function questThemedAsset(id: string, assets: ThemedAsset | undefined, kind: "game_tile" | "logotype", theme: QuestTheme): string | undefined {
  const own = assets?.[`${kind}_${theme}`], shared = assets?.[kind];
  if (own) return questAsset(id, own);
  return shared && !/[/:]/.test(shared) ? questAsset(id, `quests/${id}/${theme}/${shared}`) : questAsset(id, shared);
}
export const isVideoAsset = (asset?: string) => !!asset && /\.(?:webm|mp4)(?:\?|$)/i.test(asset);

export type QuestSort = "suggested" | "most_recent" | "expiring_soon" | "recently_enrolled";
export const questFilters = ["task_play", "task_video", "reward_virtual_currency", "reward_collectible", "reward_in_game"] as const;
export type QuestFilter = typeof questFilters[number];
export const questTasks = (quest: Quest) => Object.values(quest.config.task_config_v2?.tasks ?? {}) as QuestTask[];
export const questRewards = (quest: Quest): QuestReward[] => quest.config.rewards_config?.rewards ?? quest.config.rewards?.map((reward) => ({ ...reward, messages: { name: reward.name, name_with_article: reward.name_with_article } })) ?? [];
export function questConsoleProvider(task: QuestTask): "xbox" | "playstation" | null {
  return task.type === "PLAY_ON_XBOX" ? "xbox" : task.type === "PLAY_ON_PLAYSTATION" ? "playstation" : null;
}
export function questConsoleConnected(task: QuestTask, accounts: readonly ConnectedAccount[]): boolean {
  const provider = questConsoleProvider(task);
  return provider != null && accounts.some((account) => account.type === provider && !account.revoked);
}
export function questTaskRunning(quest: Quest, task: QuestTask, now = Date.now()): boolean {
  return Date.parse(quest.user_status?.progress?.[task.event_name ?? task.type]?.heartbeat?.expires_at ?? "") > now;
}
export function questDefaultTask(quest: Quest, now = Date.now()): QuestTask | undefined {
  const tasks = questTasks(quest), platform = tasks.find((task) => task.type === "ACHIEVEMENT_IN_PLATFORM");
  if (platform) return platform;
  if (tasks.some((task) => questConsoleProvider(task) != null)) {
    const running = tasks.some((task) => questConsoleProvider(task) != null && questTaskRunning(quest, task, now));
    let selected: QuestTask | undefined, latest: NonNullable<QuestStatus["progress"]>[string] | undefined;
    for (const progress of Object.values(quest.user_status?.progress ?? {})) {
      const task = tasks.find((entry) => (entry.event_name ?? entry.type) === progress.event_name);
      if (!task || running && questConsoleProvider(task) == null) continue;
      const beat = progress.heartbeat?.last_beat_at, previousBeat = latest?.heartbeat?.last_beat_at;
      if (!latest || beat != null && (previousBeat == null || Date.parse(beat) > Date.parse(previousBeat))
        || beat == null && previousBeat == null && progress.updated_at != null && latest.updated_at != null && Date.parse(progress.updated_at) > Date.parse(latest.updated_at)) {
        selected = task;
        latest = progress;
      }
    }
    return selected ?? tasks[0];
  }
  return tasks.find((task) => task.type === "WATCH_VIDEO") ?? tasks.find((task) => task.type === "WATCH_VIDEO_ON_MOBILE")
    ?? tasks.find((task) => task.type === "PLAY_ON_DESKTOP") ?? tasks.find((task) => task.type === "PLAY_ACTIVITY") ?? tasks[0];
}
export function questRewardName(quest: Quest, hasNitro: boolean, withArticle = false): string {
  const rewards = questRewards(quest), orbs = rewards.find((reward) => reward.type === 4);
  if (orbs) {
    const premium = orbs.premium_orb_quantity ?? 0;
    return t("nLXlh+", { orbAmount: hasNitro && premium > 0 ? premium : orbs.orb_quantity ?? 0 });
  }
  const reward = rewards[quest.user_status?.claimed_tier ?? 0];
  const name = (withArticle ? reward?.messages.name_with_article : reward?.messages.name) ?? reward?.messages.name ?? "";
  let hours = 0, fractional = false;
  for (const entry of rewards) {
    if (entry.type !== 5) continue;
    const duration = fractionalPremiumHours[entry.sku_id];
    if (duration == null || entry.quantity == null) return name;
    fractional = true;
    hours += duration * entry.quantity;
  }
  if (!fractional) return name;
  return t("4SqnVD", { time: hours >= 24 ? t("fYmirx", { days: Math.floor(hours / 24), hours: hours % 24 }) : hours > 0 ? t("C3RO+g", { hours, minutes: 0 }) : t("r77oHc", { minutes: 1 }) });
}
export function questRewardDuration(quest: Quest): string | null {
  const reward = questRewards(quest).find((entry) => entry.type === 3);
  if (!reward?.expires_at) return null;
  const end = new Date(quest.config.expires_at), expiry = new Date(reward.expires_at);
  const days = Math.trunc((expiry.getTime() - end.getTime() - (expiry.getTimezoneOffset() - end.getTimezoneOffset()) * 60_000) / 86_400_000);
  const months = Math.floor(days / 30) + Number(days % 30 >= 25);
  return months >= 12 ? t("PClsrw", { years: Math.floor(months / 12) })
    : months > 0 ? t("kridzK", { months })
    : days >= 7 ? t("EmoBD2", { weeks: Math.ceil(days / 7) })
    : t("k2UNz+", { days });
}
export function questCollectibleNotice(quest: Quest, hasNitro: boolean): string | null {
  const reward = questRewards(quest).find((entry) => entry.type === 3);
  if (!reward) return null;
  const rewardName = reward.messages.name, duration = questRewardDuration(quest);
  if (duration == null) return t("l9uXL8", { decorationName: rewardName });
  if (reward.expiration_mode === 3) return t(hasNitro ? "o97tNn" : "ie4YK0", { rewardName, duration });
  if (reward.expiration_mode === 2) return t(hasNitro ? "PkyRZo" : "yCpc0U", {
    rewardName, duration, expirationDate: reward.expires_at_premium ? new Intl.DateTimeFormat(getLocale(), { dateStyle: "short" }).format(new Date(reward.expires_at_premium)) : "",
  });
  return t("tTlItm", { decorationName: rewardName, duration });
}
export function questAsset(questId: string, asset?: string): string | undefined {
  if (!asset) return;
  if (asset.startsWith("/")) return asset.startsWith("//") ? undefined : asset;
  if (/^https:\/\//.test(asset)) return proxied(asset);
  if (/^[\w./-]+$/.test(asset) && !asset.split("/").includes("..")) return proxied(`https://cdn.discordapp.com/${asset.includes("/") ? asset : `quests/${questId}/${asset}`}`);
}
const FULL_EPISODE = 35;
export function questVideoSource(quest: Quest, task: QuestTask): string | undefined {
  const { video, video_hls: hls } = task.assets ?? {};
  if (!hls?.url || video?.url && !quest.config.features.some((feature) => Number(feature) === FULL_EPISODE)) return questAsset(quest.id, video?.url);
  const path = hls.url.includes("/") ? hls.url : `quests/${quest.id}/${hls.url}`;
  return questLink(new URL(path, "https://cdn.discordapp.com").href);
}
export function questLink(link?: string): string | undefined {
  if (!link) return;
  try { const url = new URL(link); if (url.protocol === "https:" && !url.username && !url.password) return url.href; } catch { return; }
}
export function sponsorLink(link?: string): string | undefined {
  const safe = questLink(link);
  if (!safe) return;
  const url = new URL(safe);
  if (!url.searchParams.has("dclid")) return safe;
  url.searchParams.set("dclid", crypto.randomUUID());
  return url.href;
}
export function questInviteCode(link?: string): string | null {
  if (!link) return null;
  try {
    const url = new URL(link, "https://discord.com");
    if (url.username || url.password) return null;
    const allowed = url.protocol === "https:" && ["discord.gg", "discord.com", "discordapp.com"].includes(url.hostname) || url.protocol === "discord:" && url.hostname === "-";
    if (!allowed) return null;
    const match = url.hostname === "discord.gg" ? /^\/([\w-]+)\/?$/.exec(url.pathname) : /^\/invite\/([\w-]+)\/?$/.exec(url.pathname);
    return match?.[1] ?? null;
  } catch { return null; }
}
export function questEnded(quest: Quest, now = Date.now()): boolean { return new Date(quest.config.expires_at).getTime() <= now; }
export function rewardEnded(quest: Quest, now = Date.now()): boolean { return new Date(quest.config.rewards_config?.rewards_expire_at ?? quest.config.expires_at).getTime() <= now; }
export function questProgress(quest: Quest, task: QuestTask): number {
  if (quest.user_status?.completed_at) return 1;
  const value = quest.user_status?.progress?.[task.event_name ?? task.type]?.value ?? quest.user_status?.stream_progress_seconds ?? 0;
  return task.target > 0 ? Math.max(0, Math.min(0.99, value / task.target)) : 0;
}
const searchTexts = ({ config: { messages } }: Quest) =>
  [messages.quest_name, messages.game_title, messages.game_publisher].filter(Boolean).map((text) => text.toLocaleLowerCase());

export function filterQuests(quests: Quest[], tab: string, filters: readonly QuestFilter[], sort: QuestSort, query: string, now = Date.now()): Quest[] {
  const normalized = query.trim().toLocaleLowerCase();
  const tasks = filters.filter((filter) => filter.startsWith("task_"));
  const rewards = filters.filter((filter) => filter.startsWith("reward_"));
  const result = quests.filter((quest) => {
    if (tab === "claimed" ? !quest.user_status?.claimed_at : !!quest.user_status?.claimed_at || questEnded(quest, now) && !quest.user_status?.completed_at) return false;
    if (normalized && !searchTexts(quest).some((text) => fuzzy(normalized, text))) return false;
    if (tasks.length && !tasks.some((filter) => questTasks(quest).some((task) => filter === "task_video" ? task.type.startsWith("WATCH_VIDEO") : !task.type.startsWith("WATCH_VIDEO")))) return false;
    return !rewards.length || rewards.some((filter) => questRewards(quest).some((reward) => filter === "reward_virtual_currency" ? reward.type === 4 : filter === "reward_collectible" ? reward.type === 3 : reward.type === 1 || reward.type === 2));
  });
  if (normalized) {
    const similarity = new Map(result.map((quest) => [quest, Math.max(...searchTexts(quest).map((text) => jaroWinkler(normalized, text)))]));
    return result.sort((a, b) => (similarity.get(b) ?? 0) - (similarity.get(a) ?? 0));
  }
  return result.sort((a, b) => {
    if (sort === "most_recent") return b.config.starts_at.localeCompare(a.config.starts_at);
    if (sort === "expiring_soon") return a.config.expires_at.localeCompare(b.config.expires_at);
    if (sort === "recently_enrolled") return (b.user_status?.enrolled_at ?? "").localeCompare(a.user_status?.enrolled_at ?? "");
    const priority = (quest: Quest) => quest.user_status?.completed_at ? 2 : quest.user_status?.enrolled_at ? 1 : 0;
    return priority(b) - priority(a) || a.config.expires_at.localeCompare(b.config.expires_at);
  });
}
