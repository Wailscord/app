import { snowflake } from "@/utils/snowflake";
import { api } from "./actions/messages";
import { queueCodedLink, visibleLinkLookups } from "./codedLinks";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { getGuild, isUnavailable } from "./guild";

interface BasicGuild { id: string; name: string; icon: string | null }
const initial = () => ({ v: 0, guilds: new Map<string, BasicGuild | null>() });
export const useBasicGuilds = defineStore(initial);
const pending = visibleLinkLookups();

on(["READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => useBasicGuilds.setState(initial(), true));
on<{ id: string }>(["GUILD_CREATE", "GUILD_DELETE"], ({ id }) => {
  pending.cancel(id);
  if (useBasicGuilds.getState().guilds.delete(id)) touch(useBasicGuilds);
});

export function watchBasicGuild(id: string, visible: () => boolean) {
  const { guilds } = useBasicGuilds.getState();
  if (!snowflake(id) || guilds.has(id) || getGuild(id) || isUnavailable(id) || !visible()) return;
  return pending.watch(id, visible, async (signal, current) => {
    let info: BasicGuild | null = null;
    const guild = await queueCodedLink(signal, async () => current() ?
      api<BasicGuild>("GET", `/guilds/${id}/basic`, undefined, undefined, undefined, signal) : undefined).catch(() => undefined);
    if (guild?.id === id && typeof guild.name === "string" && guild.name) {
      const icon = typeof guild.icon === "string" && /^(?:a_)?[\da-f]{32}$/i.test(guild.icon) ? guild.icon : null;
      info = { id, name: guild.name, icon };
    }
    if (!current()) return;
    guilds.set(id, info);
    touch(useBasicGuilds);
  });
}
