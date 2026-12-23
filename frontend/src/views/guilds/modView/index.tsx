import { useEffect, useLayoutEffect, useState } from "react";
import { Button, Scroller, Text, Tooltip, useEscapeLayer, useRestoreFocus } from "@/components/common";
import { t } from "@/i18n";
import { ArrowSmallLeftIcon, ModerationIcon, RefreshIcon } from "@/icons";
import { requestMembers } from "@/stores/actions/members";
import type { ActivityCounts, ActivityKind, MemberReview } from "@/stores/actions/modView";
import type { AuditPage } from "@/stores/actions/moderation";
import { useAccess } from "@/stores/channelAccess";
import { onDispatch } from "@/stores/dispatcher";
import { getGuild, useSortedRoles } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { canSearchMembers } from "@/stores/memberSafety";
import { useOfficialGuild } from "@/stores/officialMessages";
import { can } from "@/stores/permission";
import { getCurrentUserId, getUser } from "@/stores/user";
import { Permissions, type PermissionName } from "@/utils/permissions";
import { useProfileData } from "@/views/profile/useProfileData";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { ActivityHistory, activityNames, ActivitySummary, MemberLog, type Result } from "./Activity";
import { Account, Identity, Signals, type Source } from "./Identity";
import { GrantedPermissions, ModGrants, Roles } from "./Permissions";
import "./modView.css";

interface Target { review: MemberReview; close: () => void; leave: () => void }
export default function ModView(props: Target) {
  const { review: { guildId, userId }, close } = props;
  const connected = useLurkingStore((s) => s.connected);
  const allowed = useAccess(() => canSearchMembers(guildId) && !!getUser(userId));
  const manager = useAccess(() => can(Permissions.MANAGE_GUILD, getGuild(guildId)));
  const audit = useAccess(() => can(Permissions.VIEW_AUDIT_LOG, getGuild(guildId)));
  const hidden = useStreamerMode(hideInstantInvites);
  useLayoutEffect(() => {
    if (!allowed || !connected) return close();
    requestMembers(guildId, [userId]);
  }, [guildId, userId, allowed, connected, close]);
  useRestoreFocus();
  if (!allowed || !connected) return null;
  return <Panel {...props} key={`${manager}:${audit}:${hidden}`} manager={manager} audit={audit} hidden={hidden} />;
}

type PanelProps = Target & { manager: boolean; audit: boolean; hidden: boolean };
type Page = "info" | "permissions" | "audit" | ActivityKind;

function useSummary({ review, manager, audit, hidden }: PanelProps, member: boolean) {
  const [revision, reset] = useState(0);
  const [counts, setCounts] = useState<Result<ActivityCounts>>();
  const [logs, setLogs] = useState<Result<AuditPage>>();
  const [source, setSource] = useState<Result<Source>>();
  useLayoutEffect(() => {
    let mounted = true;
    setCounts(undefined);
    setLogs(undefined);
    setSource(undefined);
    function load<T>(pending: Promise<T>, publish: (result: Result<T>) => void) {
      void pending.then((result) => { if (mounted) publish(result); }, () => { if (mounted) publish("error"); });
    }
    load(review.counts(), setCounts);
    if (audit) load(review.logs(), setLogs);
    if (member && manager) load(review.source(!hidden), setSource);
    return () => { mounted = false; };
  }, [review, manager, member, audit, hidden, revision]);
  useEffect(() => onDispatch(({ t, d }) => {
    const change = d as { guild_id?: string; user?: { id: string }; user_id?: string };
    if (change?.guild_id !== review.guildId) return;
    if (t === "GUILD_MEMBER_UPDATE" && (change.user?.id ?? change.user_id) === getCurrentUserId() ||
      t === "GUILD_ROLE_UPDATE" || t === "GUILD_ROLE_DELETE" || t === "CHANNEL_UPDATE" || t === "CHANNEL_DELETE" || t === "THREAD_DELETE") {
      reset((n) => n + 1);
    }
  }), [review]);
  const busy = !counts || (audit && !logs) || (manager && member && !source);
  return { counts, logs, source, busy, revision, refresh: () => reset((n) => n + 1) };
}

function Panel(props: PanelProps) {
  const { review, close, leave, manager, audit, hidden } = props;
  const { guildId, userId } = review;
  const data = useProfileData(userId, guildId);
  const { member, theme } = data;
  const [page, open] = useState<Page>("info");
  const [initial, select] = useState<PermissionName>();
  const { counts, logs, source, busy, revision, refresh } = useSummary(props, !!member);
  const [now, setNow] = useState(Date.now);
  const until = member?.communication_disabled_until;
  const timedOut = !!until && Date.parse(until) > now;
  useEffect(() => {
    if (!timedOut && !member?.unusual_dm_activity_until) return;
    const timer = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(timer);
  }, [timedOut, member?.unusual_dm_activity_until]);
  useSortedRoles(guildId);
  useOfficialGuild(guildId);
  const info = page === "info" || (page === "permissions" && !member);
  useEscapeLayer(() => info ? close() : open("info"));
  const label = page === "permissions" ? "BBWnpr" : page === "info" ? "cf5lgh" : page === "audit" ? "flCxLo" : activityNames[page];
  return <aside aria-label={t("cf5lgh")} className={`modView up-outer up-themeContainer ${theme.className ?? ""}`} style={theme.style}>
    <Identity data={data} review={review} close={close} leave={leave} timedOut={timedOut} />
    <div className="modBar">
      {info ? <ModerationIcon size="xs" /> : <Button size="small" variant="icon-only" icon={ArrowSmallLeftIcon} aria-label={t("13/7kX")} onClick={() => open("info")} />}
      <Text variant="heading-sm/semibold">{t(info ? "cf5lgh" : label)}</Text>
      {info && <Tooltip text={t("wzzjk9")}><Button variant="icon-only" size="small" icon={RefreshIcon} disabled={busy} aria-label={t("wzzjk9")} onClick={refresh} /></Tooltip>}
      <button type="button" className="modEsc wc-focus-ring" onClick={close} aria-label={t("ti7FrI")}>esc</button>
    </div>
    {info ? <Scroller className="modScroll">
      {member && <Signals member={member} now={now} timedOut={timedOut} />}
      <ActivitySummary counts={counts} logs={logs} audit={audit} open={open} />
      {member ? <>
        <ModGrants guildId={guildId} userId={userId} open={(name) => { select(name); open("permissions"); }} />
        <Roles data={data} guildId={guildId} />
      </> : !data.loading && <Text variant="body-sm/normal" color="text-muted">{t("UsD2YP")}</Text>}
      <Account review={review} member={member} source={source} manager={manager} hidden={hidden} close={close} leave={leave} />
    </Scroller> : page === "permissions" ? <GrantedPermissions guildId={guildId} userId={userId} initial={initial} /> :
      page === "audit" ? <MemberLog guildId={guildId} logs={logs} /> :
        <ActivityHistory key={revision} review={review} kind={page} leave={leave} />}
  </aside>;
}
