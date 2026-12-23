import { memo, useContext } from "react";
import { Avatar, Popout, Scroller, Tooltip } from "@/components/common";
import type { Channel, User } from "@/discord/types";
import { t } from "@/i18n";
import { ClipsIcon } from "@/icons";
import { isBlockedOrIgnored, useChannel, useMember, useRelationship, useRelationshipStore, useUser } from "@/stores";
import { applicationIconURL, shortCalendarTimestamp, displayAvatarURL, displayName } from "@/utils";
import { UserPopout } from "@/views/profile";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { AttachmentMessage } from "./AttachmentActions";
import type { GalleryMedia } from "./gallery";

function Participant({ person, channel, row }: { person: User; channel?: Channel; row?: boolean }) {
  const user = useUser(person.id) ?? person;
  const guildId = channel?.guild_id;
  const member = useMember(guildId, user.id);
  const relationship = useRelationship(user.id);
  const name = displayName(user, member, guildId ? undefined : relationship);
  return <Popout position={row ? "right" : "bottom"}
    renderPopout={({ closePopout }) => <UserPopout userId={user.id} guildId={guildId} channelId={channel?.id} onClose={closePopout} />}>
    <button className={row ? "clipParticipantRow" : "clipParticipant"} title={name} aria-label={name} onClick={(event) => event.stopPropagation()}>
      <Avatar size={24} src={displayAvatarURL(user, member, guildId, false, 24)} aria-hidden />
      {row && <span>{name}</span>}
    </button>
  </Popout>;
}

function Participants({ people }: { people: User[] }) {
  const scope = useContext(AttachmentMessage);
  const channel = useChannel(scope?.message.channel_id);
  const hidden = useStreamerMode(hidePersonalInformation);
  useRelationshipStore((state) => state.v);
  if (hidden) return null;
  const visible = people.filter((user) => !isBlockedOrIgnored(user.id));
  if (!visible.length) return null;
  const extra = visible.length - 4;
  return <div className="clipParticipants" role="group" aria-label={t("WTozwe")}>
    {visible.slice(0, 4).map((person) => <Participant key={person.id} person={person} channel={channel} />)}
    {extra > 0 && <Popout position="right" renderPopout={() => <Scroller className="clipParticipantList" fade aria-label={t("WTozwe")}>
      {visible.map((person) => <Participant key={person.id} person={person} channel={channel} row />)}
    </Scroller>}>
      <button className="clipParticipant clipParticipantCount body-xs/medium" aria-label={t("CJ0I6C", { count: extra })} onClick={(event) => event.stopPropagation()}>+{extra}</button>
    </Popout>}
  </div>;
}

export const ClipHeader = memo(function ClipHeader({ clip, showParticipants }: { clip: GalleryMedia; showParticipants: boolean }) {
  const game = clip.application;
  const date = clip.clip_created_at && shortCalendarTimestamp(clip.clip_created_at);
  const title = clip.title?.trim() || t("Cyxddp");
  return <div className="clipHeader">
    <div className="clipInfo">
      <div className="clipTitleRow">
        <Tooltip text={t("/fgfWh")}><span className="clipIcon"><ClipsIcon size="xs" color="white" /></span></Tooltip>
        <span className="clipTitle body-md/semibold" title={title}>{title}</span>
      </div>
      {(game?.name || date) && <div className="clipMeta body-sm/normal">
        {game?.name && <>
          {game.icon && <img width={16} height={16} src={applicationIconURL(game.id, game.icon, 16)} alt="" />}
          <span className="clipGame">{game.name}</span>
          {date && <span aria-hidden>·</span>}
        </>}
        {date && <time dateTime={clip.clip_created_at}>{date}</time>}
      </div>}
    </div>
    {showParticipants && clip.clip_participants && <Participants people={clip.clip_participants} />}
  </div>;
});
