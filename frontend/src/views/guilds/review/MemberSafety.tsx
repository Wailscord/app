import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ContextMenu, Heading, Popout, Scroller, TabBar, type TabBarItem } from "@/components/common";
import { ChevronSmallDownIcon, ChevronSmallUpIcon, GroupIcon } from "@/icons";
import { t } from "@/i18n";
import { useCurrentUser } from "@/stores";
import { useCanReviewApplications, usePendingCount, useReviewRequest, type ReviewStatus } from "@/stores/actions/applicationReview";
import { useAccess } from "@/stores/channelAccess";
import { canAccessMemberSafety } from "@/stores/memberSafety";
import { MemberIncident } from "../IncidentNotice";
import { NoticeRegion } from "../settings/SaveBar";
import { Members } from "./Members";
import { ApplicationDetails } from "./ApplicationDetails";
import { ApplicationQueue } from "./ApplicationQueue";
import "./memberSafety.css";

type Tab = "ALL_MEMBERS" | ReviewStatus;

function ReviewTabs({ count, selected, select }: { count: number; selected: Tab; select: (tab: Tab) => void }) {
  const tabs: (TabBarItem & { id: Tab })[] = [
    { id: "ALL_MEMBERS", label: t("NOOm1Z") },
    { id: "SUBMITTED", label: count ? t("Wo+zL0", { count }) : t("4eQVBO") },
    { id: "REJECTED", label: t("bSZkla") },
    { id: "APPROVED", label: t("aURgY2") },
  ];
  const container = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(tabs.length);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const area = container.current;
    const widths = measure.current;
    if (!area || !widths) return;
    const resize = new ResizeObserver(() => {
      const items = widths.children;
      let space = area.clientWidth;
      let n = 0;
      const last = items.length - 1;
      const extra = items[last].getBoundingClientRect().width + 16;
      for (; n < last; n++) {
        space -= items[n].getBoundingClientRect().width + 16;
        if (space < (n === last - 1 ? 0 : extra)) break;
      }
      setVisible(n);
      if (n === last) setOpen(false);
    });
    resize.observe(area);
    resize.observe(widths);
    return () => resize.disconnect();
  }, []);
  const hidden = tabs.slice(visible);
  const Chevron = open ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  const more = <>{t("UKOtz+")}<Chevron size="sm" /></>;
  return <div className="reviewTabs" ref={container}>
    <div className="reviewMeasure tabBar topPill" ref={measure} aria-hidden="true">
      {tabs.map((item) => <span className="tabBarItem" key={item.id}>{item.label}</span>)}
      <span className="tabBarItem reviewMore">{more}</span>
    </div>
    {visible > 0 && <TabBar type="top-pill" items={tabs.slice(0, visible)} selected={selected} aria-label={t("tcvVXM")} onSelect={(id) => select(id as Tab)} />}
    {hidden.length > 0 && <Popout position="bottom" align="right" shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)}
      renderPopout={({ closePopout }) => <ContextMenu inline onClose={closePopout} aria-label={t("tcvVXM")} items={hidden.map(({ id, label }) => ({
        type: "radio", id, label, checked: selected === id, action: () => select(id),
      }))} />}>
      <button className="reviewMore wc-focus-ring" aria-pressed={hidden.some((tab) => tab.id === selected)} aria-haspopup="menu">{more}</button>
    </Popout>}
  </div>;
}

function MemberPage({ guildId, review }: { guildId: string; review: boolean }) {
  const pending = usePendingCount(guildId);
  const [tab, select] = useState<Tab>();
  const [ascending, setAscending] = useState(false);
  const [requestId, openRequest] = useState("");
  const request = useReviewRequest(guildId, requestId);
  const selected = tab ?? (pending ? "SUBMITTED" : "ALL_MEMBERS");
  if (tab == null && pending != null) select(selected);
  const [region, setRegion] = useState<HTMLElement | null>(null);
  const notices = useMemo(() => ({ element: region, refused: 0 }), [region]);
  const choose = (next: Tab) => { select(next); openRequest(""); };
  return <><section className="memberSafety" aria-label={t("oclz3Z")}>
    <header className="memberSafetyHeader">
      <GroupIcon size="md" color="var(--icon-muted)" />
      <Heading level={1} variant="heading-md/semibold">{t("oclz3Z")}</Heading>
      {review && <ReviewTabs count={pending ?? 0} selected={selected} select={choose} />}
    </header>
    {selected === "ALL_MEMBERS" ? <><Scroller className="memberDirectory"><div className="memberDirectoryContent">
      <MemberIncident guildId={guildId} /><NoticeRegion value={notices}><Members guildId={guildId} /></NoticeRegion>
    </div></Scroller><div ref={setRegion} className="memberSafetyNotices" /></>
      : <ApplicationQueue key={selected} guildId={guildId} status={selected} ascending={ascending} selected={requestId} select={openRequest} sort={() => setAscending(!ascending)} />}
  </section>{request && <ApplicationDetails request={request} onSelect={openRequest} onClose={() => openRequest("")} />}</>;
}

export function MemberSafety({ guildId }: { guildId: string }) {
  const me = useCurrentUser();
  const access = useAccess(() => canAccessMemberSafety(guildId));
  const review = useCanReviewApplications(guildId);
  return access && me ? <MemberPage key={`${guildId}:${me.id}:${review}`} guildId={guildId} review={review} /> : null;
}
