import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Avatar, openContextMenu, Text, Tooltip } from "@/components/common";
import { springAnimation } from "@/components/common/layer/motion";
import { DM_WINDOW, type MemberHit, type MemberOrder } from "@/discord/memberSearch";
import { t, useLocale } from "@/i18n";
import { dateFormatter } from "@/i18n/format";
import { ChatWarningIcon, ChatXIcon, ClockWarningIcon, MoreVerticalIcon, PlusSmallIcon, UserWarningIcon } from "@/icons";
import { openModView, useModView } from "../modView/state";
import { can, getGuild, getUser, upsertUser, useSortedRoles } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { canSearchMembers } from "@/stores/memberSafety";
import { QUARANTINE_FLAGS } from "@/stores/permission";
import { Permissions } from "@/utils/permissions";
import { displayAvatarURL, timestampFromId, userTag } from "@/utils";
import { openUserProfileModal, UserContextMenu } from "@/views/profile";
import { Countdown } from "@/views/profile/moderation";
import { MemberRolesMenu } from "@/views/profile/UserContextMenu";
import { UserServerTag } from "../ServerTag";
import { SelectMember } from "./BulkBan";
import { JoinMethod } from "./JoinMethod";
import { MemberName, RolePill } from "./MemberName";
import { since } from "./memberDates";
import { ModViewIcon } from "./ModViewIcon";

function Signals({ member: m, now }: { member: MemberHit["member"]; now: number }) {
  const until = m.communication_disabled_until;
  const spam = ((m.user.public_flags ?? 0) | (m.user.flags ?? 0)) & (1 << 20);
  const size = { size: "custom", width: 20, height: 20 } as const;
  return <div className="memberSignals">
    {typeof m.unusual_dm_activity_until === "string" && Date.parse(m.unusual_dm_activity_until) >= now - DM_WINDOW &&
      <Tooltip text={t("QrfVTp")}><span><ChatWarningIcon {...size} color="var(--text-muted)" /></span></Tooltip>}
    {until && Date.parse(until) > now && <Tooltip text={<span className="memberTimeout"><span>{t("xfJP+u")}</span><Countdown deadline={Date.parse(until)} /></span>}>
      <span><ClockWarningIcon {...size} color="var(--text-feedback-critical)" /></span>
    </Tooltip>}
    {!!spam && <Tooltip text={t("PK9FQ2")}><span><UserWarningIcon {...size} color="var(--text-feedback-critical)" /></span></Tooltip>}
    {!!((m.flags ?? 0) & QUARANTINE_FLAGS) && <Tooltip text={t("qOVbaX")}><span><ChatXIcon {...size} color="var(--text-muted)" /></span></Tooltip>}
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

function useDetailKeys() {
  const [detail, setDetail] = useState(false);
  useEffect(() => {
    const change = (event: globalThis.KeyboardEvent) => setDetail(event.shiftKey && (event.ctrlKey || event.metaKey));
    const clear = () => setDetail(false);
    window.addEventListener("blur", clear);
    window.addEventListener("keydown", change);
    window.addEventListener("keyup", change);
    return () => {
      window.removeEventListener("blur", clear);
      window.removeEventListener("keydown", change);
      window.removeEventListener("keyup", change);
    };
  }, []);
  return detail;
}

function useChangeFlash(member: MemberHit["member"]) {
  const row = useRef<HTMLTableRowElement>(null);
  const { roles, nick, avatar, flags, communication_disabled_until } = member;
  const value = JSON.stringify([roles, nick, avatar, flags, communication_disabled_until]), shown = useRef(value);
  useEffect(() => {
    if (shown.current === value) return;
    shown.current = value;
    const color = "color-mix(in srgb, var(--control-brand-foreground) 15%, transparent)";
    row.current?.animate([{ backgroundColor: "transparent" }, { backgroundColor: color, offset: .04 }, { backgroundColor: color, offset: .12 }, { backgroundColor: "transparent" }], 2400);
  }, [value]);
  return row;
}

const DATE_FORMAT = { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" } as const;
function MemberDate({ time, account, sorted, detail, now }: { time: number; account: boolean; sorted: boolean; detail: boolean; now: number }) {
  const full = dateFormatter(useLocale(), "member-directory", DATE_FORMAT).format(time);
  const text = <Text tag="span" variant="body-sm/medium" color={sorted ? "text-brand" : "text-default"}>{detail ? full : since((now - time) / 1000, account)}</Text>;
  return detail ? text : <Tooltip text={full} align="left">{text}</Tooltip>;
}

function MemberRoles({ guildId, member, edit }: { guildId: string; member: MemberHit["member"]; edit: boolean }) {
  const locale = useLocale(), roles = useSortedRoles(guildId);
  const own = roles.filter((role) => role.id !== guildId && member.roles.includes(role.id));
  const open = (event: MouseEvent, mode: "view" | "edit") => { event.stopPropagation(); openMember(guildId, member, event, mode); };
  return <div className="memberResultRoles">
    {own.length > 0 && <RolePill role={own[0]} guildId={guildId} />}
    {own.length > 1 && <Tooltip text={t("DY6n4q")}><button type="button" aria-label={t("DY6n4q")} className="memberRoleButton wc-focus-ring"
      onClick={(event) => open(event, "view")}><Text tag="span" variant="body-xs/medium" color="text-strong">+{(own.length - 1).toLocaleString(locale)}</Text></button></Tooltip>}
    {edit && <Tooltip text={t("h3pSLR")}><button type="button" aria-label={t("h3pSLR")} className="memberRoleButton memberAddRole wc-focus-ring"
      onClick={(event) => open(event, "edit")}><PlusSmallIcon size="custom" width={16} height={16} /></button></Tooltip>}
  </div>;
}

interface Props {
  guildId: string;
  manager: boolean;
  showCodes: boolean;
  rows: MemberHit[];
  sort?: MemberOrder;
  selectable: boolean;
  anyone: boolean;
  loading: boolean;
  notice?: ReactNode;
  onFilter: (source: number, invite?: string) => void;
}
interface RowProps extends Omit<Props, "rows" | "loading" | "notice"> { hit: MemberHit; index: number; many: boolean; editRoles: boolean; detail: boolean; now: number; viewed: boolean }

function MemberRow({ guildId, hit, index, many, manager, showCodes, sort = 1, selectable, anyone, editRoles, detail, now, viewed, onFilter }: RowProps) {
  const { member } = hit, { user, joined_at } = member;
  const row = useChangeFlash(member);
  const enter = springAnimation(many ? "member-row-near" : "member-row-far", { mass: 1.1, friction: 24, tension: 260 }, index * (many ? 5 : 15));
  const act = (run: (event: MouseEvent) => void) => (event: MouseEvent) => { event.stopPropagation(); run(event); };
  return <tr ref={row} className="memberRow" tabIndex={0} data-viewed={viewed || undefined} style={{ animation: enter }} onContextMenu={(event) => openMember(guildId, member, event)}
    onKeyDown={(event: KeyboardEvent) => { if (event.key === "Enter" && event.target === event.currentTarget) openMember(guildId, member); }}
    onClick={() => openMember(guildId, member)}>
    {selectable && <SelectMember guildId={guildId} member={member} anyone={anyone} />}
    <td className="memberMedium"><div className="memberResultName">
      <Avatar size={32} src={displayAvatarURL(user, member, guildId, false, 64)} />
      <Text tag="span" variant="body-sm/medium" className="memberNameRow"><MemberName user={user} member={member} guildId={guildId} /><span onClick={(event) => event.stopPropagation()}><UserServerTag user={user} member={member} /></span></Text>
      <Text tag="span" variant="body-xs/normal" className="memberTag">{userTag(user)}</Text>
    </div></td>
    <td className="memberSmall">{joined_at && <MemberDate time={Date.parse(joined_at)} account={false} sorted={sort === 2} detail={detail} now={now} />}</td>
    <td className="memberSmall"><MemberDate time={timestampFromId(user.id)} account sorted={sort > 2} detail={detail} now={now} /></td>
    {manager && <td className="memberSmall"><JoinMethod guildId={guildId} info={hit} hidden={!showCodes} onFilter={onFilter} /></td>}
    <td className="memberMedium"><MemberRoles guildId={guildId} member={member} edit={editRoles} /></td>
    <td className="memberSmall"><Signals member={member} now={now} /></td>
    <td className="memberFill"><div className="memberRowActions">
      <Tooltip text={t("nHfkf4")}><button type="button" className="memberAction wc-focus-ring" aria-label={t("nHfkf4")} aria-pressed={viewed}
        onClick={act(() => openMember(guildId, member, "mod"))}><ModViewIcon width={18} height={18} /></button></Tooltip>
      <Tooltip text={t("x8Nn4M")}><button type="button" className="memberAction wc-focus-ring" aria-label={t("x8Nn4M")} aria-haspopup="menu"
        onClick={act((event) => openMember(guildId, member, event))}><MoreVerticalIcon size="custom" width={18} height={18} /></button></Tooltip>
    </div></td>
  </tr>;
}

export function MemberResults({ rows, loading, notice, ...props }: Props) {
  const { guildId } = props;
  const viewed = useModView(({ target }) => target?.review.guildId === guildId ? target.review.userId : null);
  const editRoles = useAccess(() => can(Permissions.MANAGE_ROLES, getGuild(guildId)));
  const detail = useDetailKeys();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);
  return <tbody data-loading={loading || undefined}>
    {notice}
    {rows.map((hit, index) => <MemberRow key={hit.member.user.id} {...props} hit={hit} index={index} many={rows.length > 30} editRoles={editRoles}
      detail={detail} now={now} viewed={viewed === hit.member.user.id} />)}
  </tbody>;
}
