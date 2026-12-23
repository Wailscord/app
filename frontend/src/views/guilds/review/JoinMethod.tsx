import { useEffect, type ReactNode } from "react";
import { Avatar, Text, Tooltip } from "@/components/common";
import { t, tx } from "@/i18n";
import { CompassIcon, GameControllerIcon, HubIcon, LinkIcon, PencilIcon, RobotIcon, WebhookIcon } from "@/icons";
import { useChannel, useMember, useUser } from "@/stores";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { requestMembers } from "@/stores/actions/members";
import { displayAvatarURL, displayName } from "@/utils";
import { methodName } from "./MemberFilters";
import "./joinMethod.css";

export const JoinSource = { Bot: 1, Integration: 2, Discovery: 3, Hub: 4, Invite: 5, Vanity: 6, Manual: 7, LinkedChannel: 8 } as const;
const icons: Partial<Record<number, typeof LinkIcon>> = {
  [JoinSource.Bot]: RobotIcon, [JoinSource.Integration]: WebhookIcon, [JoinSource.Discovery]: CompassIcon, [JoinSource.Hub]: HubIcon,
  [JoinSource.Invite]: LinkIcon, [JoinSource.Vanity]: LinkIcon, [JoinSource.Manual]: PencilIcon, [JoinSource.LinkedChannel]: GameControllerIcon,
};

export interface JoinInfo {
  join_source_type?: number | null;
  source_invite_code?: string | null;
  integration_type?: string | null;
  inviter_id?: string | null;
  join_source_channel_id?: string | null;
  join_source_application_id?: string | null;
}

export function joinLabel(source: number, code?: string | null, integration?: string | null) {
  if (code && (source === JoinSource.Invite || source === JoinSource.Vanity)) return code;
  if (code && source === JoinSource.Manual) return t("VHLp+u", { code });
  return methodName(source, integration);
}

function Inviter({ guildId, id, bot }: { guildId: string; id: string; bot: boolean }) {
  const user = useUser(id), member = useMember(guildId, id);
  if (!user) return null;
  return <Text tag="span" variant="body-xs/medium" className="joinMethod-inviter">{t(bot ? "2ByN2n" : "azhY2u")}
    <Avatar size={16} src={displayAvatarURL(user, member, guildId, false, 32)} />{displayName(user, member)}
  </Text>;
}

function LinkedOrigin({ channelId }: { channelId?: string | null }) {
  const channel = useChannel(channelId);
  return <Text tag="span" variant="body-xs/medium">{tx("2VQq2p", { channelName: channel?.name ? `#${channel.name}` : t("zLZPmk") })}</Text>;
}

interface Props { guildId: string; info: JoinInfo; hidden: boolean; footer?: boolean; onFilter?: (source: number, invite?: string) => void }

export function JoinMethod({ guildId, info, hidden, footer, onFilter }: Props) {
  const { source_invite_code: code, integration_type: integration, inviter_id: inviterId, join_source_channel_id: channelId, join_source_application_id: appId } = info;
  const source = info.join_source_type || (code ? JoinSource.Invite : 0);
  const linked = source === JoinSource.LinkedChannel;
  useApplications((s) => s.revision);
  const inviter = useUser(inviterId);
  useEffect(() => { if (inviterId) requestMembers(guildId, [inviterId]); }, [guildId, inviterId]);
  useEffect(() => { if (linked && appId) void loadApplication(appId).catch(() => undefined); }, [linked, appId]);
  if (hidden && (source === JoinSource.Invite || source === JoinSource.Vanity || source === JoinSource.Manual && code)) {
    return <Tooltip text={t("OrCp9h")}><span><Text tag="span" variant="body-sm/medium" color="text-muted">{t("4upToT")}</Text></span></Tooltip>;
  }
  const Icon = icons[source];
  if (!Icon) return <Tooltip text={t("vu/MiQ")}><span><Text tag="span" variant="body-sm/medium" color="text-muted">{t("yobFdm")}</Text></span></Tooltip>;
  const game = linked && appId ? getApplication(appId)?.name : undefined;
  const label = joinLabel(source, code, integration);
  let details: ReactNode = null;
  if (linked) details = <LinkedOrigin channelId={channelId} />;
  else if (inviter && (footer || source === JoinSource.Bot || source === JoinSource.Invite || source === JoinSource.Manual)) {
    details = <Inviter guildId={guildId} id={inviter.id} bot={source === JoinSource.Bot} />;
  }
  const content = <><Icon size="custom" width={12} height={12} color={source === JoinSource.Bot ? "var(--text-link)" : "currentColor"} />
    <Text tag="span" variant="body-sm/medium" lineClamp={1}>{game ?? label}</Text></>;
  const chip = onFilter ? <button type="button" className="joinMethod wc-focus-ring" aria-label={label} onClick={(event) => {
    event.stopPropagation();
    onFilter(source, source === JoinSource.Invite ? code?.trim() : undefined);
  }}>{content}</button> : <span className="joinMethod">{content}</span>;
  if (footer) return <span className="joinMethod-footer">{chip}{details}</span>;
  return details ? <Tooltip text={details}>{chip}</Tooltip> : chip;
}
