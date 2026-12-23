import type { Activity } from "@/discord/types";
import { t } from "@/i18n";
import { ActivityType, isSpotify } from "@/views/members/activity";
import { providers } from "@/views/settings/connectionProviders";

export const CRUNCHYROLL_APP = "981509069309354054";
export const STAGE_APP = "834488117758001152";
const XBOX_APP = "438122941302046720";
const HORIZON_APP = "1417273808645259344";
const META = "meta_quest_or_horizon";
const named = ["leagueoflegends", "roblox", "twitch", "youtube"];

export const isXbox = ({ application_id: id, platform }: Activity) => id === XBOX_APP || platform === "xbox";
export const isPlayStation = ({ platform }: Activity) => platform === "ps4" || platform === "ps5";
const isHorizon = ({ application_id: id, platform }: Activity) => id === HORIZON_APP && (platform === "android" || platform === "ios");

function sessionProvider({ session_id: session }: Activity) {
  const type = typeof session === "string" && session.startsWith("h:") ? session.slice(2).split(",")[0] : "";
  return Object.hasOwn(providers, type) ? type : undefined;
}

export function activityProvider(activity: Activity) {
  const session = sessionProvider(activity);
  if (session) return session;
  if (isSpotify(activity)) return "spotify";
  if (activity.application_id === CRUNCHYROLL_APP) return "crunchyroll";
  if (isXbox(activity)) return "xbox";
  if (isPlayStation(activity)) return "playstation";
  if (activity.platform === "meta_quest" || isHorizon(activity)) return META;
  return named.find((type) => providers[type][0] === activity.name);
}

function platformName(provider: string, activity: Activity) {
  if (provider === "xbox") return t("Nfvo72");
  if (provider === "playstation") return t("fFl4jo");
  if (provider === META) return t(isHorizon(activity) ? "BrHQaq" : "p6vL0e");
  return providers[provider][0];
}

function onPlatform(activity: Activity, provider: string) {
  const { type } = activity, platform = platformName(provider, activity);
  const session = sessionProvider(activity) === provider;
  const console = provider === "xbox" || provider === "playstation" || provider === META;
  if (type === ActivityType.PLAYING && (session || console)) return t("A17aM8", { platform });
  if (type === ActivityType.WATCHING && (session || provider === META)) return t("ENbTKQ", { platform });
  if (type === ActivityType.STREAMING && provider === "twitch") return t("4CQq9Q", { name: t("q4pBG3") });
  if (type === ActivityType.STREAMING && provider === "youtube") return t("4CQq9Q", { name: t("aS6cK4") });
  if (!session) return;
  if (type === ActivityType.LISTENING) return t("EcHzWI", { platform });
  if (type === ActivityType.COMPETING) return t("ikpHeS", { platform });
  if (type === ActivityType.STREAMING) return t("Dzgz4u", { platform });
}

export function activityHeading(activity: Activity) {
  const provider = activityProvider(activity);
  const platform = provider && onPlatform(activity, provider);
  if (platform) return platform;
  const { type, name, details } = activity;
  if (type === ActivityType.PLAYING) return t("BMTj28");
  if (type === ActivityType.STREAMING) return t("Jpkr/q");
  if (activity.application_id === STAGE_APP) return t("pW3Ip3", { name });
  if (type === ActivityType.LISTENING) return details == null ? t("dBISa6") : t("b+lA5+", { name });
  if (type === ActivityType.WATCHING) return details == null ? t("GpNXjC") : t("mqdfDc", { name });
  if (type === ActivityType.COMPETING) return details == null ? t("OzCsIA") : t("oHF7Ch", { name });
}
