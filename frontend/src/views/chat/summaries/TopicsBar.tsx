import { useMemo, useRef, useState, type RefObject } from "react";
import { cx, useClickOutside, useEscapeLayer } from "@/components/common";
import { ChatCheckIcon, ChevronSmallDownIcon, ChevronSmallUpIcon, TopicsIcon } from "@/icons";
import { t } from "@/i18n";
import { markChannelRead } from "@/stores/actions";
import type { ConversationSummary } from "@/stores/summaries";
import { unreadTopic } from "./position";
import { TopicsPanel } from "./TopicsPanel";
import { useTopicIndex, type Topics } from "./useTopics";
import "./topics.css";

interface BarProps {
  channelId: string;
  guildId: string;
  topics: Topics;
  scroller: RefObject<HTMLDivElement | null>;
  oldestUnreadId: string | null;
  unread: number;
  estimated: boolean;
  jump(id: string): void;
}

function Arrows({ index, topics }: { index: number; topics: Topics }) {
  const older = topics.rows[index + 1], newer = topics.rows[index - 1];
  return <div className="topicArrows">
    <button className="wc-focus-ring" disabled={!older} aria-label={t("4huCnC")} onClick={() => topics.choose(older)}><ChevronSmallUpIcon size="xs" /></button>
    <button className="wc-focus-ring" disabled={!newer} aria-label={t("58KOoF")} onClick={() => topics.choose(newer)}><ChevronSmallDownIcon size="xs" /></button>
  </div>;
}

function TopicUnread({ channelId, topics, unread, estimated, oldestUnreadId, jump }: BarProps) {
  const summaries = topics.rows.reduce((total, row) => total + Number(unreadTopic(row, oldestUnreadId)), 0);
  return <>
    <button className="topicUnreadJump body-sm/medium wc-focus-ring" onClick={() => oldestUnreadId && jump(oldestUnreadId)}>
      <span>{t(estimated ? "vaPWFe" : "4H8ldG", { count: unread })}
        {summaries > 0 && <><span className="topicDot" />{t("CBftDc", { count: summaries })}</>}
      </span>
    </button>
    <button className="barButtonAlt wc-focus-ring" onClick={() => markChannelRead(channelId)} aria-label={t("e6RscS")}>
      <span className="markAsReadText">{t("e6RscS")}</span><ChatCheckIcon size="xs" className="barButtonIcon" />
    </button>
  </>;
}

export function TopicsBar(props: BarProps) {
  const { channelId, guildId, topics, scroller, oldestUnreadId, unread } = props;
  const index = useTopicIndex(channelId, scroller, topics);
  const title = topics.rows.length ? topics.rows[index]?.topic || t("DwnFuG") : t("38qwgO");
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const refs = useMemo(() => [bar], []);
  const scrollTop = useRef(0);
  const close = () => setOpen(false);
  useEscapeLayer(close, open);
  useClickOutside(refs, close, open, ".menuLayer");
  return <div ref={bar} className={cx("historyBar barBase topicsBar", unread > 0 && "unreadTopicsBar")}>
    <button className="currentTopic wc-focus-ring" onClick={() => setOpen(!open)} aria-label={t("RT3MPz")} aria-expanded={open} aria-haspopup="dialog">
      <span><TopicsIcon size="xs" /><span className="body-sm/medium">{title}</span><ChevronSmallDownIcon size="xs" /></span>
    </button>
    {unread > 0 ? <TopicUnread {...props} /> : <Arrows index={index} topics={topics} />}
    {open && <TopicsPanel topics={topics} guildId={guildId} close={close} oldestUnreadId={oldestUnreadId} scrollTop={scrollTop} />}
  </div>;
}

export function TopicDivider({ row, end }: { row: ConversationSummary; end?: boolean }) {
  return <div className={cx("messageDivider divider topicDivider", end && "topicEnd")} role="separator" aria-label={row.topic}>
    <span className="body-sm/semibold"><TopicsIcon size="xs" />{!end && <span>{row.topic}</span>}</span>
  </div>;
}
