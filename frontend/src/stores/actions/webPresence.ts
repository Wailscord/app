import { snowflake } from "@/utils/snowflake";
import { DiscordAPIError, api } from "./messages";

export const webFeatures = ["channel_summaries", "channel_messages"] as const;
export type WebFeature = typeof webFeatures[number];

interface WebChannel { channel_id: string; eligible: boolean; included: boolean }
interface WebFeatureState { enabled: boolean; channels: WebChannel[] }
export type WebContent = Record<WebFeature, WebFeatureState>;
export interface WebFeatureDraft { enabled: boolean; included: ReadonlySet<string> }
export type WebDraft = Record<WebFeature, WebFeatureDraft>;
type WebFeaturePatch = { enabled?: boolean; channels?: Omit<WebChannel, "eligible">[] };
export type WebPatch = Partial<Record<WebFeature, WebFeaturePatch>>;

export interface WebSummary {
  id: string;
  title: string;
  brief_summary: string;
  key_points?: { point: string }[];
  channel: { id: string };
  activity: { user_count: number; message_count: number; ended_at: string };
  detail_url: string;
  reactions?: { emoji: { id: string | null; name: string; animated?: boolean }; count: number }[];
}
export type SummaryState = "live" | "off" | "not_live" | "empty" | "unavailable";
export interface WebSummaries { state: SummaryState; summaries: WebSummary[]; public_status: "not_live_yet" | "disabled" | null }

const path = (guildId: string) => `/guilds/${guildId}/discoverable-content`;

function checked(content: WebContent): WebContent {
  if (!webFeatures.every((key) => Array.isArray(content?.[key]?.channels))) throw new Error("Invalid web content settings");
  return content;
}

export const loadWebContent = async (guildId: string) => checked(await api<WebContent>("GET", path(guildId)));
export const saveWebContent = async (guildId: string, patch: WebPatch) => checked(await api<WebContent>("PATCH", path(guildId), patch));

const featureDraft = ({ enabled, channels }: WebFeatureState): WebFeatureDraft =>
  ({ enabled, included: new Set(channels.filter(({ included }) => included).map(({ channel_id }) => channel_id)) });

export const webDraft = (content: WebContent): WebDraft =>
  ({ channel_summaries: featureDraft(content.channel_summaries), channel_messages: featureDraft(content.channel_messages) });

export function webPatch(content: WebContent, draft: WebDraft): WebPatch | undefined {
  const patch: WebPatch = {};
  for (const key of webFeatures) {
    const saved = content[key], { enabled, included } = draft[key];
    const channels = saved.channels.filter((channel) => channel.eligible && channel.included !== included.has(channel.channel_id))
      .map(({ channel_id }) => ({ channel_id, included: included.has(channel_id) }));
    if (saved.enabled === enabled && !channels.length) continue;
    patch[key] = { ...(saved.enabled !== enabled && { enabled }), ...(channels.length > 0 && { channels }) };
  }
  return Object.keys(patch).length ? patch : undefined;
}

export async function loadWebSummaries(guildId: string): Promise<WebSummaries> {
  try { return await api<WebSummaries>("GET", `${path(guildId)}/summaries`); }
  catch { return { state: "unavailable", summaries: [], public_status: null }; }
}

const topicPath = /^\/topics\/(\d+)\/(\d+)\/?$/, discordHost = /(?:^|\.)(?:discordapp|discord|discordmerch)\.com$/i;
const maxId = 9223372036854775807n;
const validId = (id: string) => snowflake(id) && BigInt(id) <= maxId;

export function topicLink(text: string) {
  const value = text.trim(), url = URL.parse(value, value.startsWith("/topics/") ? "https://discord.com" : undefined);
  const [, channelId, id] = url?.pathname.match(topicPath) ?? [];
  if (!url || url.protocol !== "https:" || !discordHost.test(url.hostname) || url.port || url.username || url.password ||
    !channelId || !validId(channelId) || !validId(id)) return;
  return { channelId, id };
}

export interface SummaryLookup {
  summary?: WebSummary;
  error?: "rMTw10" | "/L1Zem" | "g307sl" | "zWelAV" | "PlmztH";
}

export async function findWebSummary(guildId: string, text: string): Promise<SummaryLookup> {
  const link = topicLink(text);
  if (!link) return { error: "/L1Zem" };
  try {
    const { state, summary } = await api<{ state: string; summary?: WebSummary | null }>("GET", `${path(guildId)}/summaries/${link.id}`, undefined, { channel_id: [link.channelId] });
    if (state === "found" && summary) return { summary };
    return { error: state === "removed" ? "zWelAV" : "PlmztH", summary: summary ?? undefined };
  } catch (error) {
    const status = error instanceof DiscordAPIError ? error.status : 0;
    return { error: status === 404 ? "rMTw10" : status === 400 ? "/L1Zem" : "g307sl" };
  }
}

export const removeWebSummary = (guildId: string, { id, channel }: WebSummary) =>
  api<void>("POST", `${path(guildId)}/summaries/${id}/remove`, { channel_id: channel.id });
