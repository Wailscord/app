import { useEffect, useState } from "react";
import { Avatar, Button, Heading, Modal, Spinner, Text } from "@/components/common";
import type { AccountStanding, StandingLevel, Violation } from "@/discord/accountStanding";
import { t, tx } from "@/i18n";
import { ChevronLargeRightIcon, ChevronSmallDownIcon, CircleCheckIcon, CircleErrorIcon, CircleQuestionIcon, CircleXIcon, TrophyIcon, WarningIcon } from "@/icons";
import { useCurrentUser, useUserStore } from "@/stores";
import { refreshed } from "@/stores/copyRefresh";
import { fetchAccountStanding } from "@/stores/actions/accountStanding";
import { userAvatarURL } from "@/utils/cdn";
import { relativeTime } from "@/utils/dates";
import { timestampFromId } from "@/utils/snowflake";
import { AccountAgeGroup, AccountAgeNotice, useAgeSection } from "./AccountAgeGroup";
import { policyLinks, StandingViolation, violationTitle } from "./StandingViolation";
import { useSettingsNavigation } from "./navigation";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import { Category, ControlItem, Panel } from "./ui";
import "./accountStanding.css";

const levels = [100, 200, 300, 400, 500] as const;
const status = {
  100: { label: "/Idfao", title: "uaKrRi", description: "pEdBD4", Icon: CircleCheckIcon, color: "var(--status-positive)" },
  200: { label: "umleq4", title: "epkcmS", description: "774juc", Icon: CircleErrorIcon, color: "var(--status-warning)" },
  300: { label: "WBtMHf", title: "crzE2X", description: "T/Ufh9", Icon: CircleErrorIcon, color: "var(--orange-345)" },
  400: { label: "7f+4Lg", title: "XRNVzO", description: "hbH+9S", Icon: CircleErrorIcon, color: "var(--icon-feedback-critical)" },
  500: { label: "0OONGB", title: "MExFkz", description: "2liUvt", Icon: CircleXIcon, color: "var(--icon-muted)" },
} as const;

function useStanding(load = fetchAccountStanding) {
  const session = useUserStore((s) => s.authSession);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ session: typeof session; report: AccountStanding | null }>();
  useEffect(() => {
    let live = true;
    load().then(
      (report) => { if (live) setResult({ session, report }); },
      () => { if (live) setResult({ session, report: null }); },
    );
    return () => { live = false; };
  }, [session, revision, load]);
  function refresh() {
    setResult(undefined);
    setRevision((value) => value + 1);
  }
  return { report: result?.session === session ? result.report : undefined, refresh };
}

function SummaryRow() {
  const { navigate } = useSettingsNavigation();
  const { report } = useStanding();
  const current = report && status[report.state];
  const Icon = !current ? CircleQuestionIcon : report.state === 200 || report.state === 300 ? WarningIcon : current.Icon;
  return <ControlItem role="link" title={t(refreshed("16r9jm", "0r8iD3"))} onClick={() => navigate("account", null, "account-standing")}
    leading={<span className="settingsIconDecoration standingIcon" style={{ color: current?.color }}><Icon size="sm" color="currentColor" /></span>}
    description={current ? tx(current.description, policyLinks) : t(report === null ? "TDRvqs" : "9m2Bkk")}
    trailing={<span className="standingSummary">{current ? t(current.label) : report === null ? t("R1AN4F") : t("ZTNur7")}<ChevronLargeRightIcon size="md" /></span>} />;
}

export function AccountStandingSummary() {
  const hidden = useStreamerMode(hidePersonalInformation);
  const ageSection = useAgeSection();
  return <Category id="account-standing" title={t(ageSection === "account-standing" ? "GI2mea" : "16r9jm")}>
    {hidden ? <Text color="text-muted">{t("q9K7jp")}</Text> : <>
      <AccountAgeNotice />
      <AccountAgeGroup section="account-standing" />
      <SummaryRow />
    </>}
  </Category>;
}

function Health({ level }: { level: StandingLevel }) {
  const user = useCurrentUser();
  const { color, title, description, Icon } = status[level];
  return <div className="standingHealth">
    {user && <Avatar size={80} aria-hidden src={userAvatarURL(user)} />}
    <div className="standingStatus">
      <Heading variant="heading-lg/medium">{tx(title, { hook: (children, key) => <strong key={key} style={{ color }}>{children}</strong> })}</Heading>
      <Text variant="body-sm/normal">{tx(description, policyLinks)}</Text>
      <ol className="standingScale" aria-label={t("GI2mea")}>
        {levels.map((step) => <li key={step} aria-current={level === step ? "step" : undefined}>
          <span className="standingMarker">{level === step ? <Icon size="md" color={color} /> : <span />}</span>
          <Text variant="body-sm/normal">{t(status[step].label)}</Text>
        </li>)}
      </ol>
    </div>
  </div>;
}

function ViolationGroup({ expired = false, items, now, show }: { expired?: boolean; items: Violation[]; now: number; show(item: Violation): void }) {
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(3);
  const nextPageSize = Math.min(3, items.length - limit);
  return <section className="standingGroup">
    <button type="button" className="standingGroupToggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <span className="standingGroupIcon"><WarningIcon size="md" color={expired ? "var(--icon-muted)" : "var(--interactive-text-active)"} /></span>
      <span className="standingGroupTitle">
        <Text variant="heading-md/medium" color="text-strong">{t(expired ? "fZAHBT" : "IeV2oY", { count: String(items.length) })}</Text>
        <Text variant="body-sm/normal" color="text-muted">{t(expired ? "SzGV0g" : "XJ2YVR")}</Text>
      </span>
      <ChevronSmallDownIcon size="sm" />
    </button>
    {expanded && <div className="standingItems">
      {items.slice(0, limit).map((item) => {
        const timestamp = timestampFromId(item.id);
        const recent = Math.abs(now - timestamp) < 86_400_000;
        return <button type="button" className="standingItem" key={item.id} data-recent={recent} onClick={() => show(item)}>
          <Text variant={recent ? "body-xs/semibold" : "body-xs/normal"} className="standingTime">{recent ? t("QKMRC4") : relativeTime(timestamp, now)}</Text>
          <Text variant="heading-lg/medium">{violationTitle(item)}</Text>
        </button>;
      })}
      {nextPageSize > 0 && <button type="button" className="standingMore" onClick={() => setLimit(limit + nextPageSize)}>{t("9Ml56H", { nextPageSize })}</button>}
      {!items.length && <div className="standingEmpty">
        {!expired && <><TrophyIcon size="lg" /><Text variant="heading-sm/semibold">{t("reLFaV")}</Text></>}
        <Text variant="body-xs/normal">{t(expired ? "RV3AXf" : "ERdH1o")}</Text>
      </div>}
    </div>}
  </section>;
}

function Report({ standing, refresh }: { standing: AccountStanding; refresh(): void }) {
  const [selected, setSelected] = useState<Violation>();
  const [submitted, setSubmitted] = useState<ReadonlySet<string>>();
  const now = Date.now();
  const active: Violation[] = [], expired: Violation[] = [];
  for (const item of standing.violations) {
    if (item.max_expiration_time === undefined) continue;
    if (item.max_expiration_time && Date.parse(item.max_expiration_time) > now) active.push(item);
    else expired.push(item);
  }
  return <div className="standingReport">
    <Health level={standing.state} />
    {(active.length > 0 || expired.length > 0) && <>
      <ViolationGroup items={active} show={setSelected} now={now} />
      <ViolationGroup items={expired} expired show={setSelected} now={now} />
    </>}
    {selected && <StandingViolation standing={standing} violation={selected} submitted={submitted?.has(selected.id) ?? false}
      onSubmitted={() => setSubmitted((old) => new Set(old).add(selected.id))} refresh={refresh} onClose={() => setSelected(undefined)} />}
  </div>;
}

export function StandingNoticeDetail({ id, onClose }: { id: string; onClose(): void }) {
  const { report, refresh } = useStanding();
  const [submitted, setSubmitted] = useState(false);
  const violation = report?.violations.find((item) => item.id === id);
  if (report && violation) return <StandingViolation standing={report} violation={violation} submitted={submitted}
    onSubmitted={() => setSubmitted(true)} refresh={refresh} onClose={onClose} />;
  return <Modal title={t("16r9jm")} onClose={onClose} size="small">
    {report === undefined ? <Spinner type="spinningCircle" aria-label={t("9m2Bkk")} /> :
      <div className="accountNotice critical" role="alert">
        <CircleErrorIcon size="md" /><Text>{t("TDRvqs")}</Text><Button size="small" variant="secondary" onClick={refresh}>{t("R1AN4F")}</Button>
      </div>}
  </Modal>;
}

export function StandingPanel({ load, revision = 0 }: { load?: () => Promise<AccountStanding>; revision?: number }) {
  const { report, refresh } = useStanding(load);
  const [seen, setSeen] = useState(revision);
  if (seen !== revision) {
    setSeen(revision);
    refresh();
  }
  if (report === undefined) return <Spinner type="spinningCircle" aria-label={t("9m2Bkk")} />;
  if (report === null) return <div className="accountNotice critical" role="alert">
    <CircleErrorIcon size="md" /><Text>{t("TDRvqs")}</Text><Button size="small" variant="secondary" onClick={refresh}>{t("R1AN4F")}</Button>
  </div>;
  return <Report standing={report} refresh={refresh} />;
}

export function AccountStandingPage() {
  const hidden = useStreamerMode(hidePersonalInformation);
  return <Panel>{hidden ? <Text color="text-muted">{t("q9K7jp")}</Text> : <StandingPanel />}</Panel>;
}
