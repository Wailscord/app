import type { ReactNode } from "react";
import { Avatar, Text, Tooltip } from "@/components/common";
import { DM_WINDOW } from "@/discord/memberSearch";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import {
  BookCheckIcon, ChatIcon, ChatWarningIcon, CheckmarkLargeBoldIcon, ClockWarningIcon, ClydeIcon, GroupPlusIcon, HammerIcon, IdIcon, ShieldUserIcon, UserMinusIcon,
  XLargeBoldIcon, XSmallIcon,
} from "@/icons";
import { openPrivateChannel } from "@/stores/actions/misc";
import type { MemberReview } from "@/stores/actions/modView";
import { channelPath, navigate } from "@/router";
import { useAccess } from "@/stores/channelAccess";
import { useGuild } from "@/stores/guild";
import type { StoredMember } from "@/stores/member";
import { canAccessMemberSafety, useJoinFilter } from "@/stores/memberSafety";
import { dateFromId, formatDate, guildIconURL, userTag } from "@/utils";
import { canModerateMember } from "@/views/composer/autocomplete/moderationCommands";
import { copyText } from "@/views/menus/shared";
import { Countdown, openModerationModal, openRemoveTimeout } from "@/views/profile/moderation";
import { presenceToAvatarStatus, type ProfileData } from "@/views/profile/useProfileData";
import { UserServerTag } from "../ServerTag";
import { guildAcronym } from "../ordering";
import { JoinMethod, type JoinInfo } from "../review/JoinMethod";
import { since } from "../review/memberDates";
import type { Result } from "./Activity";
import { Row, RowSpinner, Section } from "./Rows";
import { openModView, useModView } from "./state";

const small = { size: "custom", width: 16, height: 16 } as const;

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
      <button type="button" className="modClose wc-focus-ring" aria-label={t("ti7FrI")} onClick={close}><XSmallIcon size="md" /></button>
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
  const { unusual_dm_activity_until: unusual, communication_disabled_until: until } = member;
  const recent = typeof unusual === "string" && Date.parse(unusual) >= now - DM_WINDOW;
  if (!timedOut && !recent) return null;
  return <Section title={t("7V3759")}>
    {recent && <Row strong icon={<ChatWarningIcon {...small} />} name={t("ZRnON3")}>{since(Math.max(0, now - Date.parse(unusual)) / 1000)}</Row>}
    {timedOut && until && <Row strong icon={<ClockWarningIcon {...small} />} name={t("TJ8/tE")}><Countdown deadline={Date.parse(until)} /></Row>}
  </Section>;
}

function Check({ ok }: { ok: boolean }) {
  return ok ? <CheckmarkLargeBoldIcon {...small} color="var(--status-positive)" /> : <XLargeBoldIcon {...small} color="var(--icon-feedback-critical)" />;
}

function ServerIcon({ guildId }: { guildId: string }) {
  const guild = useGuild(guildId);
  if (!guild) return null;
  return guild.icon ? <img className="modServerIcon" src={guildIconURL(guild, 32)} width={16} height={16} alt="" /> : <span className="modServerIcon" aria-hidden>{guildAcronym(guild.name).slice(0, 2)}</span>;
}

export type Source = Awaited<ReturnType<MemberReview["source"]>> | JoinInfo;
export function Account({ review, member, source, hidden, close, leave }: {
  close(): void; leave(): void; review: MemberReview; member?: StoredMember; source: Result<Source>; hidden: boolean;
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
  return <Section title={t("ldCE/p")}>
    {member && <Row icon={<ShieldUserIcon {...small} />} name={t("nzGai4")}><Check ok={bypass || member.joined_at != null} /></Row>}
    {member && guild?.features.includes("MEMBER_VERIFICATION_GATE_ENABLED") && <Row icon={<BookCheckIcon {...small} />} name={t("93hqln")}><Check ok={ready} /></Row>}
    <Row icon={<ClydeIcon {...small} />} name={t("SaDIpL")}>{formatDate(dateFromId(review.userId), "MMM D, YYYY")}</Row>
    {member && <Row icon={<ServerIcon guildId={review.guildId} />} name={t("NQJ+WG")}>{member.joined_at && formatDate(member.joined_at, "MMM D, YYYY")}</Row>}
    {member && <Row icon={<GroupPlusIcon {...small} />} name={t("eJOq+Z")}>
      {!source ? <RowSpinner /> : source === "error" ? t("Ww5Tjy") :
        <JoinMethod guildId={review.guildId} info={source} hidden={hidden} footer onFilter={showMembers} onInviter={(id) => openModView(review.guildId, id)} />}
    </Row>}
  </Section>;
}
