import { useEffect, useState, type MouseEvent } from "react";
import { Avatar, Button, openContextMenu, Text, Tooltip } from "@/components/common";
import { DM_WINDOW, type MemberHit, type MemberOrder } from "@/discord/memberSearch";
import { t, useLocale } from "@/i18n";
import { dateFormatter } from "@/i18n/format";
import { ChatWarningIcon, ChatXIcon, ClockWarningIcon, ModerationIcon, MoreVerticalIcon, PlusSmallIcon, WarningIcon } from "@/icons";
import { openModView, useModView } from "../modView/state";
import { can, getGuild, getUser, upsertUser, useSortedRoles } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { canSearchMembers } from "@/stores/memberSafety";
import { QUARANTINE_FLAGS } from "@/stores/permission";
import { Permissions } from "@/utils/permissions";
import { displayAvatarURL, displayName, intToHex, timestampFromId } from "@/utils";
import { openUserProfileModal, UserContextMenu } from "@/views/profile";
import { Countdown } from "@/views/profile/moderation";
import { MemberRolesMenu } from "@/views/profile/UserContextMenu";
import { SelectMember } from "./BulkBan";
import { JoinMethod } from "./JoinMethod";

function since(seconds: number, account: boolean) {
  if (account && seconds < 86400) return t("JZP2Rs");
  if (seconds < 60) return t("FsBhl/");
  if (seconds < 3600) return t("4d1mgT", { count: Math.floor(seconds / 60) });
  if (seconds < 86400) return t("2wkczD", { count: Math.floor(seconds / 3600) });
  if (seconds < 2592000) return t(account ? "3moSHc" : "ocdS+f", { count: Math.floor(seconds / 86400) });
  if (seconds < 31104000) return t(account ? "0Ddwr1" : "az14+h", { count: Math.floor(seconds / 2592000) });
  return t(account ? "cR7lcs" : "5Gk1ns", { count: Math.floor(seconds / 31104000) });
}

function Signals({ member: m, now }: { member: MemberHit["member"]; now: number }) {
  const until = m.communication_disabled_until;
  const spam = ((m.user.public_flags ?? 0) | (m.user.flags ?? 0)) & (1 << 20);
  return <div className="memberSignals">
    {typeof m.unusual_dm_activity_until === "string" && Date.parse(m.unusual_dm_activity_until) >= now - DM_WINDOW &&
      <Tooltip text={t("QrfVTp")}><span><ChatWarningIcon size="sm" /></span></Tooltip>}
    {until && Date.parse(until) > now && <Tooltip text={<>{t("xfJP+u")} <Countdown deadline={Date.parse(until)} /></>}>
      <span><ClockWarningIcon size="sm" color="var(--text-feedback-critical)" /></span>
    </Tooltip>}
    {!!spam && <Tooltip text={t("PK9FQ2")}><span><WarningIcon size="sm" color="var(--text-feedback-critical)" /></span></Tooltip>}
    {!!((m.flags ?? 0) & QUARANTINE_FLAGS) && <Tooltip text={t("qOVbaX")}><span><ChatXIcon size="sm" /></span></Tooltip>}
  </div>;
}

function openMember(guildId: string, { user }: MemberHit["member"], action?: MouseEvent | "mod", roles?: "view" | "edit") {
  if (!canSearchMembers(guildId)) return;
  const { id, username, global_name, discriminator, avatar, bot, public_flags } = user;
  const existing = getUser(id);
  const identity = existing ?? { id, username, global_name, discriminator, avatar, bot, public_flags };
  if (!existing) upsertUser(identity);
  if (action === "mod") openModView(guildId, id);
  else if (action && roles) openContextMenu(action, (close) => <MemberRolesMenu guildId={guildId} userId={id} edit={roles === "edit"} onClose={close} />);
  else if (action) openContextMenu(action, (close) => <UserContextMenu ownership user={identity} guildId={guildId} onClose={close} />);
  else openUserProfileModal(id, guildId);
}

interface Props {
  guildId: string;
  manager: boolean;
  showCodes: boolean;
  rows: MemberHit[];
  sort?: MemberOrder;
  selectable: boolean;
  onFilter: (source: number, invite?: string) => void;
}
export function MemberResults({ guildId, manager, showCodes, rows, sort, selectable, onFilter }: Props) {
  const selected = useModView(({ target }) => target?.review.guildId === guildId ? target.review.userId : null);
  const roles = useSortedRoles(guildId);
  const locale = useLocale();
  const editRoles = useAccess(() => can(Permissions.MANAGE_ROLES, getGuild(guildId)));
  const dates = dateFormatter(locale, "member-directory", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  const [detail, setDetail] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    const change = (e: KeyboardEvent) => setDetail(e.shiftKey && (e.ctrlKey || e.metaKey));
    const clear = () => setDetail(false);
    window.addEventListener("blur", clear);
    window.addEventListener("keydown", change);
    window.addEventListener("keyup", change);
    return () => {
      clearInterval(timer);
      window.removeEventListener("blur", clear);
      window.removeEventListener("keydown", change);
      window.removeEventListener("keyup", change);
    };
  }, []);
  function date(ms: number, account: boolean) {
    const title = dates.format(ms);
    return <td data-sorted={account ? (sort ?? 1) > 2 : sort === 2}>
      <time dateTime={new Date(ms).toISOString()} title={title}>{detail ? title : since((now - ms) / 1000, account)}</time>
    </td>;
  }
  return <tbody>{rows.map((row) => {
    const { member } = row;
    const { user, joined_at } = member;
    const memberRoles = roles.filter((role) => member.roles.includes(role.id) && role.id !== guildId);
    const top = memberRoles[0];
    const color = top && intToHex(top.colors?.primary_color ?? top.color);
    return <tr key={user.id} data-selected={selected === user.id || undefined} onContextMenu={(e) => openMember(guildId, member, e)} onClick={() => openMember(guildId, member)}>
      {selectable && <SelectMember guildId={guildId} member={member} />}
      <td><button className="memberResultName wc-focus-ring" type="button" title={t("uTre2y")}>
        <Avatar size={32} src={displayAvatarURL(user, member, guildId, false, 64)} />
        <Text tag="span" variant="body-sm/medium" lineClamp={1}>{displayName(user, member)}</Text>
        <Text tag="span" variant="body-xs/normal" color="text-muted" lineClamp={1}>@{user.username}</Text>
      </button></td>
      {joined_at ? date(Date.parse(joined_at), false) : <td />}
      {date(timestampFromId(user.id), true)}
      {manager && <td><JoinMethod guildId={guildId} info={row} hidden={!showCodes} onFilter={onFilter} /></td>}
      <td><div className="memberResultRoles">
        {top && <><span className="guildSettingsRoleColor" style={{ backgroundColor: color ?? "var(--primary-300)" }} />
          <Text tag="span" variant="body-sm/medium" lineClamp={1}>{top.name}</Text></>}
        {memberRoles.length > 1 && <Tooltip text={t("DY6n4q")}><button type="button" aria-label={t("DY6n4q")} className="memberRoleButton wc-focus-ring"
          onClick={(event) => { event.stopPropagation(); openMember(guildId, member, event, "view"); }}>+{(memberRoles.length - 1).toLocaleString(locale)}</button></Tooltip>}
        {editRoles && <Tooltip text={t("h3pSLR")}><button type="button" aria-label={t("h3pSLR")} className="memberRoleButton wc-focus-ring"
          onClick={(event) => { event.stopPropagation(); openMember(guildId, member, event, "edit"); }}><PlusSmallIcon size="xs" /></button></Tooltip>}
      </div></td>
      <td><Signals member={member} now={now} /></td>
      <td><div className="memberRowActions">
        <Tooltip text={t("nHfkf4")}><Button variant="icon-only" size="small" icon={ModerationIcon} aria-label={t("nHfkf4")} aria-pressed={selected === user.id}
          onClick={(event) => { event.stopPropagation(); openMember(guildId, member, "mod"); }} /></Tooltip>
        <Button variant="icon-only" size="small" icon={MoreVerticalIcon} aria-label={t("x8Nn4M")} aria-haspopup="menu"
          onClick={(event) => { event.stopPropagation(); openMember(guildId, member, event); }} />
      </div></td>
    </tr>;
  })}</tbody>;
}
