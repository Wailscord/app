import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { getCurrentUser } from "../user";
import { privatePanelSession } from "./privatePanelSession";
import { canEditServerProfile } from "./serverEditor";

export function canDeleteServer(guild: Guild) {
  const me = getCurrentUser();
  return !!me && guild.owner_id === me.id && (!guild.mfa_level || me.mfa_enabled === true) && canEditServerProfile(guild.id);
}

export async function deleteServer(guild: Guild, confirmation: string | null, mounted: () => boolean) {
  const session = privatePanelSession(mounted);
  function check() {
    const current = getGuild(guild.id);
    if (!current || current.name !== guild.name || !canDeleteServer(current)) throw new Error(t("RW4lJz"));
    if (getCurrentUser()?.mfa_enabled ? confirmation !== null : confirmation?.toLowerCase() !== guild.name.toLowerCase()) {
      throw new Error(t("c2/DS/"));
    }
  }
  await session.request("POST", `/guilds/${guild.id}/delete`, undefined, undefined, check);
  session.assertCurrent();
  if (getGuild(guild.id)) emit("GUILD_DELETE", { id: guild.id });
}
