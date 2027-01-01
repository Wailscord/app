import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Scroller, Spinner, Text, Tooltip, useEscapeLayer, useRestoreFocus } from "@/components/common";
import { springEasing } from "@/components/common/layer/motion";
import { t } from "@/i18n";
import { RefreshIcon } from "@/icons";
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
import { Permissions } from "@/utils/permissions";
import { useProfileData } from "@/views/profile/useProfileData";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { ModViewIcon } from "../review/ModViewIcon";
import { ActivityHistory, ActivitySummary, MemberLog, type Result } from "./Activity";
import { Account, Identity, Signals, type Source } from "./Identity";
import { GrantedPermissions, ModGrants, Roles } from "./Permissions";
import { EscapeKey, PanelHeader } from "./Rows";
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
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setWaiting(false), 1000);
    return () => clearTimeout(timer);
  }, [waiting]);
  const busy = waiting || !!revision && (!counts || audit && !logs || manager && member && !source);
  const refresh = () => { setWaiting(true); reset((n) => n + 1); };
  return { counts, logs: audit ? logs : "error" as const, source, busy, revision, refresh };
}

function InfoHeader({ busy, refresh, close }: { busy: boolean; refresh(): void; close(): void }) {
  return <header className="modHeader">
    <ModViewIcon width={16} height={16} />
    <Text tag="h2" variant="heading-sm/semibold" color="text-strong">{t("cf5lgh")}</Text>
    <Tooltip text={t("wzzjk9")}><button type="button" className="modRefresh wc-focus-ring" disabled={busy} aria-label={t("wzzjk9")} onClick={refresh}>
      {busy ? <Spinner type="pulsingEllipsis" /> : <RefreshIcon size="xs" />}
    </button></Tooltip>
    <EscapeKey run={close} />
  </header>;
}

function useClock(active: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

type Side = "left" | "right";
interface PanelView { key: number; page: Page; from?: Side; to?: Side }

function usePages() {
  const [views, setViews] = useState<PanelView[]>([{ key: 0, page: "info" }]);
  const last = useRef(0);
  const open = (page: Page) => {
    const key = ++last.current;
    const [from, to]: Side[] = page === "info" ? ["left", "right"] : ["right", "left"];
    setViews((prior) => [...prior.map((view) => view.to ? view : { ...view, to }), { key, page, from }]);
    setTimeout(() => setViews((prior) => prior.filter((view) => view.key >= key)), slide.duration);
  };
  return { views, page: views.at(-1)?.page ?? "info", open };
}

const slide = springEasing({ tension: 170, friction: 26 });
const slideStyle: CSSProperties = { transitionDuration: `${slide.duration}ms`, transitionTimingFunction: slide.easing };
function Panels({ views, render }: { views: PanelView[]; render(page: Page): ReactNode }) {
  return <div className="modPanels">{views.map(({ key, page, from, to }) => <div key={key} className="modPanel" style={slideStyle}
    data-from={from} data-to={to} inert={!!to}>{render(page)}</div>)}</div>;
}

function Panel(props: PanelProps) {
  const { review, close, leave, hidden } = props;
  const { guildId, userId } = review;
  const data = useProfileData(userId, guildId);
  const { member, theme } = data;
  const { views, page, open } = usePages();
  const { counts, logs, source, busy, revision, refresh } = useSummary(props, !!member);
  const until = member?.communication_disabled_until;
  const now = useClock(!!until || !!member?.unusual_dm_activity_until);
  const timedOut = !!until && Date.parse(until) > now;
  useSortedRoles(guildId);
  useOfficialGuild(guildId);
  const back = () => open("info");
  useEscapeLayer(() => page === "info" ? close() : back());
  return <aside aria-label={t("cf5lgh")} className={`modView up-outer up-themeContainer ${theme.className ?? ""}`} style={theme.style}>
    <Identity data={data} review={review} close={close} leave={leave} timedOut={timedOut} />
    <Panels views={views} render={(page) => page === "info" ? <>
        <InfoHeader busy={busy} refresh={refresh} close={close} />
        <Scroller className="modContent">
          {member && <Signals member={member} now={now} timedOut={timedOut} />}
          <ActivitySummary counts={counts} logs={logs} open={open} />
          {member && <ModGrants guildId={guildId} userId={userId} open={() => open("permissions")} />}
          {member && <Roles member={member} guildId={guildId} />}
          <Account review={review} member={member} source={props.manager ? source : {}} hidden={hidden} close={close} leave={leave} />
        </Scroller>
      </> : <>
        <PanelHeader back={back} />
        {page === "permissions" ? <GrantedPermissions guildId={guildId} userId={userId} member={!!member} /> :
          page === "audit" ? <MemberLog guildId={guildId} logs={logs} /> :
            <ActivityHistory key={revision} review={review} kind={page} leave={leave} />}
      </>} />
  </aside>;
}
