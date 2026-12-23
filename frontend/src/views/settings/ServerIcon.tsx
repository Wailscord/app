import { useGuild } from "@/stores";
import { guildIconURL } from "@/utils/cdn";
import { guildAcronym } from "@/views/guilds/ordering";
import "./activityPrivacy.css";

export function ServerIcon({ id, size }: { id: string; size: number }) {
  const guild = useGuild(id);
  if (!guild) return null;
  const src = guildIconURL(guild, size);
  return <span className="settingsServerIcon" style={{ width: size, height: size, fontSize: size > 24 ? 16 : 10 }} aria-hidden>
    {src ? <img src={src} width={size} height={size} alt="" /> : Array.from(guildAcronym(guild.name)).slice(0, 3).join("")}
  </span>;
}
