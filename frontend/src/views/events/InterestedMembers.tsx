import { useEffect, useState } from "react";
import { Avatar, Clickable, Heading, openContextMenu, Popout, Spinner, Text, cx } from "@/components/common";
import { GroupIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { useActivities, useStatus } from "@/stores";
import { loadEventMembers, type EventMember } from "@/stores/actions/eventMembers";
import type { User } from "@/discord/types";
import { eventAttendance, type ScheduledEvent } from "@/stores/events";
import { displayAvatarURL, displayName } from "@/utils";
import { isStreaming } from "@/views/members/activity";
import { UserContextMenu, UserPopout } from "@/views/profile";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import { Sparkles } from "./Sparkles";

function MemberRow({ entry: { user, member }, guildId }: { entry: EventMember & { user: User }; guildId: string }) {
  const status = presenceToAvatarStatus(useStatus(user.id), isStreaming(useActivities(user.id)));
  return <Popout position="left" align="top" spacing={16}
    renderPopout={({ closePopout }) => <UserPopout userId={user.id} guildId={guildId} onClose={closePopout} />}>
    <Clickable className="events-member" onContextMenu={(e) =>
      openContextMenu(e, (close) => <UserContextMenu user={user} guildId={guildId} onClose={close} />)}>
      <Avatar size={24} src={displayAvatarURL(user, member ?? undefined, guildId)} aria-label={user.username} status={status} />
      <Text tag="span" variant="body-md/normal" className="events-memberName">{displayName(user, member)}</Text>
      {user.discriminator && user.discriminator !== "0" && <span className="events-discriminator">#{user.discriminator}</span>}
    </Clickable>
  </Popout>;
}

const known = (entry: EventMember): entry is EventMember & { user: User } => "username" in entry.user;

export function InterestedMembers({ event, occurrenceId }: { event: ScheduledEvent; occurrenceId?: string }) {
  const { guild_id: guildId, id } = event;
  const { count = 0 } = eventAttendance(event, occurrenceId);
  const [members, setMembers] = useState<EventMember[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let closed = false;
    loadEventMembers(guildId, id, undefined, occurrenceId).then((page) => { if (!closed) setMembers(page.members); },
      () => { if (!closed) setFailed(true); });
    return () => { closed = true; };
  }, [guildId, id, occurrenceId]);
  if (!members && !failed) return <div className="events-people"><Spinner type="spinningCircle" /></div>;
  if (!members?.length) return <div className="events-people">
    <Sparkles><span className="events-circle"><GroupIcon size="custom" width={40} height={40} /></span></Sparkles>
    <Heading variant={failed ? "heading-sm/semibold" : "heading-xl/semibold"} color={failed ? "text-default" : "text-strong"} role={failed ? "alert" : undefined}>
      {t(failed ? "obChXk" : "hW0mBR")}
    </Heading>
  </div>;
  const remaining = members.length >= 100 ? Math.max(count - members.length, 0) : 0;
  return <div>
    {members.filter(known).map((entry) => <MemberRow key={entry.user.id} entry={entry} guildId={guildId} />)}
    {remaining > 0 && <div className={cx("events-member", "events-remaining")}>
      <span className="events-circle"><GroupIcon size="custom" width={14} height={14} /></span>
      <Text variant="body-md/normal">{tx("BdQTfR", { userRemainCount: remaining })}</Text>
    </div>}
  </div>;
}
