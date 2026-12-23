import { ApplicationFlag, applicationFlags } from "@/discord/applicationFlags";
import { canOpenGameProfile, gameIsRestricted, type ApplicationRecord, type GameRecord } from "@/discord/games";
import { mainActivitySupported } from "@/discord/mainActivity";
import { snowflake } from "@/utils/snowflake";
import { getPublicActivity } from "./applications";
import { getCurrentUser, useUserStore } from "./user";

export type CloudPlaySource = string | GameRecord;
const NVIDIA = 3;

export function activityAvailableHere(app: ApplicationRecord): boolean {
  const country = useUserStore.getState().countryCode;
  const config = app.embedded_activity_config;
  if (!country || !config) return true;
  return !config.blocked_locales?.includes(country) && (!config.supported_locales?.length || config.supported_locales.includes(country));
}

export function cloudPlayTarget(source: CloudPlaySource): string | undefined {
  const user = getCurrentUser();
  if (!user) return;
  if (typeof source !== "string") {
    if (!snowflake(source.id) || !canOpenGameProfile(source, user.nsfw_allowed === true)) return;
    return source.linked_applications?.find((link) => link.type === NVIDIA)?.id;
  }
  const app = getPublicActivity(source);
  if (!app || !activityAvailableHere(app) || gameIsRestricted(app, user.nsfw_allowed === true)) return;
  if (app.embedded_surfaces?.includes(0) && snowflake(app.bot?.id) && (applicationFlags(app) & ApplicationFlag.CloudGamingDemo) !== 0n) return app.id;
  return app.linked_games?.find((link) => link.type === NVIDIA)?.id;
}

export function cloudPlayApplication(source: CloudPlaySource): ApplicationRecord | undefined {
  const id = cloudPlayTarget(source);
  const app = snowflake(id) ? getPublicActivity(id) : undefined;
  if (app && snowflake(app.bot?.id) && activityAvailableHere(app) && mainActivitySupported(app, getCurrentUser()?.nsfw_allowed)) return app;
}
