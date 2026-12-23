import type { ReactNode } from "react";
import { Avatar, Button, Spinner, Text, Tooltip } from "@/components/common";
import { DM_WINDOW } from "@/discord/memberSearch";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { ChatIcon, ChatWarningIcon, CircleCheckIcon, CircleXIcon, ClockWarningIcon, HammerIcon, IdIcon, UserMinusIcon, XSmallIcon } from "@/icons";
import { openPrivateChannel } from "@/stores/actions/misc";
import type { MemberReview } from "@/stores/actions/modView";
import { channelPath, navigate } from "@/router";
import { useAccess } from "@/stores/channelAccess";
import { useGuild } from "@/stores/guild";
import type { StoredMember } from "@/stores/member";
import { canAccessMemberSafety, useJoinFilter } from "@/stores/memberSafety";
import { dateFromId, formatDate, relativeTime, userTag } from "@/utils";
import { canModerateMember } from "@/views/composer/autocomplete/moderationCommands";
import { copyText } from "@/views/menus/shared";
import { openModerationModal, openRemoveTimeout } from "@/views/profile/moderation";
import { presenceToAvatarStatus, type ProfileData } from "@/views/profile/useProfileData";
import { UserServerTag } from "../ServerTag";
import { JoinMethod } from "../review/JoinMethod";
import type { Result } from "./Activity";
import { useModView } from "./state";

function Action({ label, children, disabled, run }: { label: string; children: ReactNode; disabled?: boolean; run: () => void }) {
  return <Tooltip text={label}><button type="button" className="wc-focus-ring" aria-label={label} disabled={disabled} onClick={run}>{children}</button></Tooltip>;
}

interface HeaderProps { data: ProfileData; review: MemberReview; close: () => void; leave: () => void; timedOut: boolean }
export function Identity({ data, review, close, leave, timedOut }: HeaderProps) {
  const { user, name, member } = data;
  const { guildId, userId } = review;
  const kick = useAccess(() => canModerateMember(guildId, "kick", userId));
  const ban = useAccess(() => canModerateMember(guildId, "ban", userId));
  const timeout = useAccess(() => canModerateMember(guildId, "timeout", userId));
  const failed = () => showToast(t("4sILBU"), { kind: "error" });
  if (!user) return null;
  return <header className="modIdentity">
    <div className="modName">
      <Avatar size={48} aria-label={user.username} src={data.avatar} status={presenceToAvatarStatus(data.status)} />
      <div>
        <div><Text variant="body-lg/medium" color="text-strong" lineClamp={1}>{name}</Text><UserServerTag user={user} member={member} /></div>
        <Text variant="body-md/medium" lineClamp={1}>{userTag(user)}</Text>
      </div>
      <Button variant="icon-only" icon={XSmallIcon} aria-label={t("ti7FrI")} onClick={close} />
    </div>
    <div className="modActions">
      <Action label={t("g33r/P")} disabled={data.isSelf} run={() => { leave(); void openPrivateChannel(userId).catch(failed); }}><ChatIcon /></Action>
      {member && <Action label={t("3glT6Z")} disabled={!kick} run={() => openModerationModal("kick", guildId, user)}><UserMinusIcon /></Action>}
      <Action label={t("5MBJ5M")} disabled={!ban} run={() => openModerationModal("ban", guildId, user)}><HammerIcon /></Action>
      {member && <Action label={t(timedOut ? "N86XcP" : "kTlLrz")} disabled={!timeout} run={() => {
        if (timedOut) openRemoveTimeout(guildId, user);
        else openModerationModal("timeout", guildId, user);
      }}><ClockWarningIcon /></Action>}
      <Action label={t("IHTjzA")} disabled={!navigator.clipboard} run={() => copyText(userId)}><IdIcon /></Action>
    </div>
  </header>;
}

export function Signals({ member, now, timedOut }: { member: StoredMember; now: number; timedOut: boolean }) {
  const unusual = member.unusual_dm_activity_until;
  const recent = typeof unusual === "string" && Date.parse(unusual) >= now - DM_WINDOW;
  if (!timedOut && !recent) return null;
  return <section className="modGroup"><h3>{t("7V3759")}</h3><div className="modCard">
    {recent && <div className="modLine"><ChatWarningIcon size="xs" /><span>{t("ZRnON3")}</span>{formatDate(unusual, "LLL")}</div>}
    {timedOut && member.communication_disabled_until && <div className="modLine"><ClockWarningIcon size="xs" /><span>{t("TJ8/tE")}</span>
      <time title={formatDate(member.communication_disabled_until, "LLL")}>{relativeTime(member.communication_disabled_until, now)}</time></div>}
  </div></section>;
}

function Check({ ok }: { ok: boolean }) {
  return ok ? <CircleCheckIcon size="xs" color="var(--status-positive)" /> : <CircleXIcon size="xs" color="var(--status-danger)" />;
}

export type Source = Awaited<ReturnType<MemberReview["source"]>>;
export function Account({ review, member, source, manager, hidden, close, leave }: {
  close(): void; leave(): void; review: MemberReview; member?: StoredMember; source: Result<Source>; manager: boolean; hidden: boolean;
}) {
  const guild = useGuild(review.guildId);
  const listed = useModView((state) => !!state.target?.host);
  const showMembers = listed || canAccessMemberSafety(review.guildId) ? (source: number, invite?: string) => {
    useJoinFilter.setState({ request: { guildId: review.guildId, source, invite } });
    if (listed) return close();
    leave();
    navigate(channelPath(review.guildId, "member-safety"));
  } : undefined;
  const bypass = !!((member?.flags ?? 0) & 4);
  const ready = bypass || !!((member?.flags ?? 0) & 2) || member?.pending === false;
  return <section className="modGroup"><h3>{t("ldCE/p")}</h3><div className="modCard">
    {member && <div className="modLine"><span>{t("nzGai4")}</span><Check ok={bypass || member.joined_at != null} /></div>}
    {member && guild?.features.includes("MEMBER_VERIFICATION_GATE_ENABLED") && <div className="modLine"><span>{t("93hqln")}</span><Check ok={ready} /></div>}
    <div className="modLine"><span>{t("SaDIpL")}</span>{formatDate(dateFromId(review.userId), "LL")}</div>
    {member?.joined_at && <div className="modLine"><span>{t("NQJ+WG")}</span>{formatDate(member.joined_at, "LL")}</div>}
    {manager && member && <div className="modLine"><span>{t("eJOq+Z")}</span>
      {!source ? <Spinner type="spinningCircle" /> : source === "error" ? t("Ww5Tjy") :
        <JoinMethod guildId={review.guildId} info={source} hidden={hidden} footer onFilter={showMembers} />}
    </div>}
  </div></section>;
}
