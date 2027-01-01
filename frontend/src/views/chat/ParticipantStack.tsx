import type { Channel, User } from "@/discord/types";
import { OverflowCount, Popout, Scroller, Text, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { getMember } from "@/stores/member";
import { displayAvatarURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { UserPopout } from "@/views/profile";
import "./participantStack.css";

interface Props {
  users: User[];
  channel: Pick<Channel, "id" | "guild_id">;
  name?(user: User): string;
}

function participant(user: User, { channel, name }: Props, size: number) {
  const member = channel.guild_id ? getMember(channel.guild_id, user.id) : undefined;
  return { name: name?.(user) ?? displayName(user, member), src: displayAvatarURL(user, member, channel.guild_id, false, size) };
}

export function ParticipantList(props: Props) {
  const { users, channel } = props;
  return <Scroller className="participantList" role="list" aria-label={t("jNqDh/")} onClick={(event) => event.stopPropagation()}>
    {users.map((user) => {
      const { name, src } = participant(user, props, 24);
      return <div key={user.id} role="listitem">
        <Popout position="left" renderPopout={({ closePopout }) => <UserPopout userId={user.id} guildId={channel.guild_id} channelId={channel.id} onClose={closePopout} />}>
          <button type="button" className="participantRow">
            <img width={24} height={24} src={src} alt="" />
            <Text variant="body-sm/semibold" lineClamp={1}>{name}</Text>
          </button>
        </Popout>
      </div>;
    })}
  </Scroller>;
}

export function ParticipantStack({ max, className = "", ...props }: Props & { max: number; className?: string }) {
  const { users } = props;
  if (!users.length) return null;
  const overflow = users.length > max ? users.length - max + 1 : 0;
  return <div className={`participantStack ${className}`} role="group" aria-label={t("jNqDh/")}>
    {(overflow ? users.slice(0, max - 1) : users).map((user) => {
      const { name, src } = participant(user, props, 32);
      return <Tooltip key={user.id} text={name}><img width={32} height={32} src={src} alt={name} draggable={false} /></Tooltip>;
    })}
    {overflow > 0 && <Popout renderPopout={() => <ParticipantList {...props} />}>
      <button type="button" aria-label={t("R8Z8Qr", { count: overflow })} className="body-sm/medium" onClick={(event) => event.stopPropagation()}><OverflowCount count={overflow} /></button>
    </Popout>}
  </div>;
}
