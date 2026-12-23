import type { Guild } from "@/discord/types";
import { guildIconURL } from "@/utils";
import { guildAcronym } from "@/views/guilds/ordering";

export function HubGuildIcon({ guild, size }: { guild: Pick<Guild, "id" | "name"> & { icon?: string | null }; size: number }) {
  return <span className="hubGuildIcon" style={{ width: size, height: size }} aria-hidden>{guild.icon
    ? <img src={guildIconURL({ id: guild.id, icon: guild.icon }, size * 2)} alt="" /> : guildAcronym(guild.name)}</span>;
}
