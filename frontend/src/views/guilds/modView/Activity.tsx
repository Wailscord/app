import { useLayoutEffect, useState, type ReactNode } from "react";
import { Button, Scroller, Spinner, Text, Tooltip } from "@/components/common";
import type { Message, User } from "@/discord/types";
import { t, useLocale } from "@/i18n";
import { ChatIcon, ImagesIcon, LinkIcon, ShieldUserIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { searchHitChannel } from "@/stores/actions/channels";
import type { ActivityCounts, ActivityKind, MemberReview } from "@/stores/actions/modView";
import type { AuditPage } from "@/stores/actions/moderation";
import { isThread } from "@/stores/channel";
import { refreshed } from "@/stores/copyRefresh";
import { useMember } from "@/stores/member";
import { watchPageEdits } from "@/stores/pageEdits";
import { openUserProfileModal } from "@/views/profile";
import { SearchResultList } from "@/views/search/SearchResultList";
import { lastSearchPage, PAGE_SIZE, PageLimitWarning, SearchPagination } from "@/views/search/SearchPagination";
import { searchResultParent } from "@/views/search/resolver";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { ChangeDetails } from "../settings/auditLog/ChangeDetails";
import { memberContext, memberTitle, roleSummary } from "../settings/auditLog/memberTitle";
import { groupEntries, hasDetails, type AuditLog } from "../settings/auditLog/records";
import { resolveLog, type AuditContext, type ResolvedLog } from "../settings/auditLog/resolve";
import { MemberName } from "../review/MemberName";
import { Row, RowSpinner, Section } from "./Rows";
import "../settings/auditLog/auditLog.css";
import "@/views/search/search.css";

export const activityNames = { messages: "OIgYlQ", links: "DFSvTt", media: "Aw9+/M", audit: "SPWLyT" } as const;
const categories = [["messages", ChatIcon], ["links", LinkIcon], ["media", ImagesIcon], ["audit", ShieldUserIcon]] as const;
export type Result<T> = T | "error" | undefined;

export function ActivitySummary({ counts, logs, open }: { counts: Result<ActivityCounts>; logs: Result<AuditPage>; open: (kind: keyof typeof activityNames) => void }) {
  const locale = useLocale();
  return <Section title={t("vCn2Tn")}>
    {categories.map(([kind, Icon]) => {
      const count = kind === "audit" ? logs === "error" ? logs : logs?.entries.length : counts === "error" ? 0 : counts?.[kind];
      const name = kind === "audit" ? t(refreshed("SPWLyT", "HghdBY")) : t(activityNames[kind]);
      return <Row key={kind} strong icon={<Icon size="custom" width={16} height={16} />} name={name} open={typeof count === "number" && count > 0 ? () => open(kind) : undefined}>
        {count === undefined ? <RowSpinner /> : count === "error" ? <span className="modError">{t("Ww5Tjy")}</span> : count.toLocaleString(locale)}
      </Row>;
    })}
  </Section>;
}

function LogActor({ guildId, user }: { guildId: string; user: User }) {
  const member = useMember(guildId, user.id);
  return <Tooltip text={t("mvsi9n")}>
    <button type="button" className="modLogActor wc-focus-ring" onClick={() => openUserProfileModal(user.id, guildId)}>
      @<MemberName user={user} member={member} guildId={guildId} />
    </button>
  </Tooltip>;
}

function LogEntry({ log, context, hidden }: { log: ResolvedLog; context: AuditContext; hidden: boolean }) {
  const locale = useLocale();
  const reason = log.changes.find(({ key }) => key === "reason")?.new_value;
  const text = typeof reason === "string" ? reason : roleSummary(log);
  const summary = memberContext(log);
  return <article className="modRow modLog">
    <header>
      <Text variant="body-sm/semibold" color="text-strong">{memberTitle(log)}</Text>
      {summary && <Text variant="body-sm/normal">({summary})</Text>}
      <Text tag="time" variant="body-sm/medium" color="text-strong">{new Date(log.start).toLocaleDateString(locale, { month: "numeric", day: "numeric", year: "numeric" })}</Text>
    </header>
    {(text != null || hasDetails(log)) && <div>
      {text != null && log.user && <LogActor guildId={context.guildId} user={log.user} />}
      {text != null ? <Text tag="span" variant="body-sm/normal" color="text-muted">{hidden ? redactInvites(text) : text}</Text> :
        <ChangeDetails log={log} context={context} />}
    </div>}
  </article>;
}

function redact({ changes, ...log }: AuditLog): AuditLog {
  const clean = (value: unknown) => typeof value === "string" ? redactInvites(value) : value;
  return { ...log, changes: changes.map(({ key, old_value, new_value }) => ({ key, old_value: clean(old_value), new_value: clean(new_value) })) };
}

export function MemberLog({ guildId, logs }: { guildId: string; logs: Result<AuditPage> }) {
  const hidden = useStreamerMode(hideInstantInvites);
  const list = (children: ReactNode) => <Scroller className="modContent">
    <Text variant="body-sm/medium" className="modLogTitle">{t("flCxLo")}</Text><div className="modRows">{children}</div>
  </Scroller>;
  if (!logs) return list(<div className="modRow"><Spinner type="spinningCircle" /></div>);
  if (logs === "error") return list(<div className="modRow" role="alert"><Text variant="body-sm/semibold">{t("Ww5Tjy")}</Text><Text variant="body-sm/normal" color="text-muted">{t("tzkaD7")}</Text></div>);
  const context: AuditContext = { guildId, users: logs.users, names: logs.names, deleted: new Map() };
  const rows = groupEntries(logs.entries, context.deleted).map((log) => resolveLog(hidden ? redact(log) : log, context)).filter((log) => log != null);
  return list(rows.map((log) => <LogEntry key={log.id} log={log} context={context} hidden={hidden} />));
}

interface Page { hits: Message[]; total: number }
export function ActivityHistory({ review, kind, leave }: { review: MemberReview; kind: ActivityKind; leave: () => void }) {
  const [page, change] = useState(0);
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<Result<Page> | "indexing">();
  const offset = page * PAGE_SIZE;
  useLayoutEffect(() => {
    setResult(undefined);
    const controller = new AbortController();
    const edits = watchPageEdits((channel_id) => !!searchHitChannel({ channel_id }, review.origin));
    let timer: ReturnType<typeof setTimeout>;
    async function load(polls: number) {
      try {
        const response = await review.history(kind, offset, PAGE_SIZE, controller.signal);
        if (controller.signal.aborted) return;
        if (response.status === "indexing") {
          if (polls >= 5 || response.delay > 2147483647) throw new Error("Index unavailable");
          setResult("indexing");
          timer = setTimeout(() => void load(polls + 1), response.delay);
          return;
        }
        edits.follow(response.hits, (hits) => {
          const total = Math.max(0, response.total - (response.hits.length - hits.length));
          if (page > lastSearchPage(total)) change(lastSearchPage(total));
          else setResult({ hits: hits.filter(review.matches), total });
        });
      } catch {
        if (!controller.signal.aborted) setResult("error");
        edits.stop();
      }
    }
    void load(0);
    return () => { controller.abort(); clearTimeout(timer); edits.stop(); };
  }, [review, kind, attempt, offset, page]);
  if (result === "error") return <div className="searchStatus" role="alert"><Text>{t("uvDZBZ")}</Text>
    <Button size="small" variant="secondary" onClick={() => retry(attempt + 1)}>{t("w3ND8L")}</Button></div>;
  if (!result || result === "indexing") return <div className="searchStatus"><Spinner />{result && t("AXPbZr")}</div>;
  return <>
    <Scroller key={page} className="modContent modHistory searchResultsScroller">
      <SearchResultList hits={result.hits} search={review.origin} offset={offset} total={result.total} jump={(hit, destination) => {
        review.assertCurrent();
        const channel = searchHitChannel(hit, review.origin);
        if (!channel || !review.matches(hit)) return;
        if (destination && destination !== channel.id && (!isThread(channel) || searchResultParent(channel)?.id !== destination)) return;
        leave();
        navigate(channelPath(review.guildId, destination ?? channel.id, destination ? undefined : hit.id));
      }} />
      <PageLimitWarning page={page} total={result.total} />
    </Scroller>
    <SearchPagination page={page} total={result.total} busy={false} change={change} />
  </>;
}
