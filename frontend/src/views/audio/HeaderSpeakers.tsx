import { Avatar, Tooltip } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { useMember, useUser } from "@/stores";
import { displayAvatarURL } from "@/utils";
import { useLongestSpeakers } from "./speaking";

function SpeakerFace({ id, guildId }: { id: string; guildId?: string | null }) {
  const user = useUser(id);
  const member = useMember(guildId, id);
  if (!user) return null;
  const label = t("JjdizN", { username: user.username });
  return <Tooltip text={label} position="bottom"><span className="callSpeakerFace" role="img" aria-label={label}>
    <Avatar size={24} src={displayAvatarURL(user, member, guildId)} aria-hidden />
  </span></Tooltip>;
}

export function HeaderSpeakers({ channel }: { channel: Channel }) {
  const speakers = useLongestSpeakers(channel.id);
  return speakers.length > 0 && <div className="callSpeakers">
    {speakers.map((id) => <SpeakerFace key={id} id={id} guildId={channel.guild_id} />)}
  </div>;
}
