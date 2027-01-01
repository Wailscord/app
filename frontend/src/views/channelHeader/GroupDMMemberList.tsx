import { useRef, useState } from "react";
import { Button, Clickable, Popout, Scroller, Tag, Text, Tooltip, cx, openContextMenu } from "@/components/common";
import type { Channel } from "@/discord/types";
import { CrownIcon, GroupPlusIcon } from "@/icons";
import { t } from "@/i18n";
import { useActivities, useCurrentUser, useOnlineDevice, useRelationship, useStatus, useUser } from "@/stores";
import { groupMemberLimit } from "@/stores/actions/groupDM";
import { visibleServerTag } from "@/stores/primaryGuild";
import { isTyping, useTypingStore } from "@/stores/typing";
import { avatarDecorationURL, displayName, userAvatarURL } from "@/utils";
import { DMActivity } from "@/views/guilds/DMActivity";
import { StatusAvatar } from "@/views/guilds/DMAvatar";
import { Nameplate, useNameplate, usePlateMotion } from "@/views/guilds/DMIdentity";
import { TagLabel } from "@/views/guilds/ServerTag";
import { InviteNonFriendsTip } from "@/views/guilds/InviteNonFriendsTip";
import { NewDMModal } from "@/views/guilds/NewDMModal";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { isStreaming } from "@/views/members/activity";
import { UserContextMenu, UserPopout } from "@/views/profile";
import { StyledName } from "@/views/profile/StyledName";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import "@/views/members/members.css";

function GroupMember({ channel, id }: { channel: Channel; id: string }) {
  const user = useUser(id) ?? channel.recipients?.find((u) => u.id === id);
  const relationship = useRelationship(id);
  const activities = useActivities(id);
  const status = presenceToAvatarStatus(useStatus(id), isStreaming(activities));
  const device = useOnlineDevice(id);
  const typing = useTypingStore(() => isTyping(channel.id, id));
  const plate = useNameplate(user);
  const tag = user && visibleServerTag(user);
  const [selected, setSelected] = useState(false);
  const [hovered, setHovered] = useState(false);
  const animatePlate = usePlateMotion(hovered || selected);
  if (user == null) return <div className="ml-member ml-placeholder">{t("30mdIx")}</div>;
  return (
    <Popout position="left" align="top" spacing={16} shouldShow={selected} onRequestOpen={() => setSelected(true)} onRequestClose={() => setSelected(false)} renderPopout={({ closePopout }) => <UserPopout userId={id} channelId={channel.id} onClose={closePopout} />}>
      <Clickable className={cx("ml-member ml-container ml-clickable", status === "offline" && !selected && "ml-offline", selected && "ml-selected")}
        onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
        data-user-id={id} aria-expanded={selected} onContextMenu={(e) => openContextMenu(e, (close) => <UserContextMenu user={user} channelId={channel.id} onClose={close} />)}>
        <div className={cx("ml-childContainer", plate && "ml-plated")}><Nameplate plate={plate} animate={animatePlate} placement="member" /><div className="ml-layout ml-memberInner">
          <div className="ml-avatar"><StatusAvatar name={user.username} src={userAvatarURL(user, hovered || selected, 64)} status={status === "offline" ? null : status} device={device} typing={typing && status !== "offline"} decoration={avatarDecorationURL(user.avatar_decoration_data?.asset, 38, hovered)} /></div>
          <div className="ml-content">
            <div className="ml-nameAndDecorators">
              <div className="ml-name"><StyledName className="ml-nameText" name={displayName(user, null, relationship)} styles={user.display_name_styles} animated={hovered} />{tag && <span className="ml-clanTag"><TagLabel tag={tag} /></span>}</div>
              {user.bot === true && <Tag type="BOT" verified={((user.public_flags ?? 0) & 65536) !== 0} className="ml-botTag" />}
              {channel.owner_id === id && <Tooltip text={t("MRXZ+x")}><CrownIcon className="ml-ownerIcon" size="custom" width={14} height={14} color="currentColor" aria-label={t("MRXZ+x")} /></Tooltip>}
            </div>
            <div className="ml-subText"><DMActivity user={user} animate={hovered} /></div>
          </div>
        </div></div>
      </Clickable>
    </Popout>
  );
}

function InviteToGroup({ channel }: { channel: Channel }) {
  const button = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  return <div ref={button} className="ml-invite">
    <Button fullWidth variant="secondary" size="small" icon={GroupPlusIcon} onClick={() => setOpen(true)}>{t("NB5DFD")}</Button>
    {open ? <NewDMModal channel={channel} location="Member List" onClose={() => setOpen(false)} /> : <InviteNonFriendsTip target={button} />}
  </div>;
}

export function GroupDMMemberList({ channel }: { channel: Channel }) {
  const me = useCurrentUser();
  const ids = dmRecipientIds(channel);
  if (me != null) ids.add(me.id);
  return (
    <div className="ml-containerOuter"><aside className="ml-membersWrap" aria-label={t("9Oq93m")}>
      <Scroller className="ml-members" fade>
        <Text tag="h3" variant="body-sm/medium" color="none" className="ml-membersGroup">{t("CxSA5N", { members: ids.size })}</Text>
        <div role="list" aria-label={t("9Oq93m")}>
          {Array.from(ids, (id) => <div key={id} role="listitem"><GroupMember channel={channel} id={id} /></div>)}
        </div>
        {ids.size < groupMemberLimit(me) && <InviteToGroup channel={channel} />}
      </Scroller>
    </aside></div>
  );
}
