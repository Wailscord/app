import { useState } from "react";
import { Avatar, Button, ContextMenu, Heading, Popout, Scroller, Text, Tooltip, type MenuEntry } from "@/components/common";
import { ArrowSmallDownIcon, ArrowSmallUpIcon, CheckmarkLargeIcon, HammerIcon, IdIcon, MoreVerticalIcon } from "@/icons";
import { t, useLocale } from "@/i18n";
import { dateFormatter } from "@/i18n/format";
import { fetchReviewPage, useReviewPage, useReviewRequest, type ReviewRequest, type ReviewStatus } from "@/stores/actions/applicationReview";
import { useAccess } from "@/stores/channelAccess";
import { dateFromId, userAvatarURL, userName, userTag } from "@/utils";
import { canModerateMember } from "@/views/composer/autocomplete/moderationCommands";
import { copyText } from "@/views/menus/shared";
import { openModerationModal } from "@/views/profile/moderation";
import { ApplicationDetails, ApplicantTag } from "./ApplicationDetails";

interface QueueProps {
  guildId: string;
  status: ReviewStatus;
  ascending: boolean;
  sort: () => void;
}

function ApplicantMenu({ request, close }: { request: ReviewRequest; close: () => void }) {
  const { guild_id, user } = request;
  const canBan = useAccess(() => canModerateMember(guild_id, "ban", user.id));
  const items: MenuEntry[] = [];
  if (canBan) items.push({ type: "item", id: "ban", label: t("I+Cbum"), icon: HammerIcon, color: "danger",
    action: () => openModerationModal("ban", guild_id, user) });
  items.push({ type: "item", id: "copyUserId", label: t("/AXYnE"), icon: IdIcon, action: () => copyText(user.id) });
  return <ContextMenu inline items={items} onClose={close} aria-label={t("x8Nn4M")} />;
}

function EmptyQueue({ status }: { status: ReviewStatus }) {
  return <div className="reviewEmpty" role="status">
    <CheckmarkLargeIcon size="md" />
    <Heading level={2} variant="heading-md/semibold">{t(status === "APPROVED" ? "bv82GS" : status === "REJECTED" ? "7YSJ6f" : "/wqiSv")}</Heading>
    <Text variant="body-sm/normal" color="text-muted">{t(status === "APPROVED" ? "D4OUHT" : status === "REJECTED" ? "i05OUR" : "o47YZs")}</Text>
  </div>;
}

function PendingRows() {
  return Array.from({ length: 5 }, (_, i) => <tr key={i} className="reviewLoading" aria-hidden="true">
    <td><div className="applicantName"><span /><span /><span /></div></td><td><span /></td><td />
  </tr>);
}

interface RowProps {
  request: ReviewRequest;
  selected: boolean;
  select: (id: string) => void;
  dates: Intl.DateTimeFormat;
}

function RequestRow({ request, selected, select, dates }: RowProps) {
  const { join_request_id, user, application_status, created_at, actioned_at } = request;
  const pending = application_status === "SUBMITTED";
  const date = !pending && actioned_at ? dateFromId(actioned_at) : new Date(created_at);
  return <tr className="applicationRow" aria-selected={selected} onClick={() => select(join_request_id)}>
    <td>
      <button className="applicantName wc-focus-ring" aria-pressed={selected}>
        <Avatar size={32} src={userAvatarURL(user, false, 32)} />
        <span className="applicantDisplayName">
          <Text tag="span" variant="body-sm/medium" lineClamp={1}>{userName(user)}</Text>
          <ApplicantTag user={user} />
        </span>
        <Text tag="span" variant="body-xs/normal" lineClamp={1}>{userTag(user)}</Text>
      </button>
    </td>
    <td><Text variant="body-sm/normal"><time dateTime={date.toISOString()}>{dates.format(date)}</time></Text></td>
    <td onClick={(event) => event.stopPropagation()}>{pending && <Popout align="right" renderPopout={({ closePopout }) => <ApplicantMenu request={request} close={closePopout} />}>
      <button className="reviewOptions wc-focus-ring" aria-label={t("x8Nn4M")} aria-haspopup="menu">
        <Tooltip text={t("x8Nn4M")}><span><MoreVerticalIcon size="custom" width={18} height={18} /></span></Tooltip>
      </button>
    </Popout>}</td>
  </tr>;
}

export function ApplicationQueue({ guildId, status, ascending, sort }: QueueProps) {
  const [selected, select] = useState("");
  const request = useReviewRequest(guildId, selected);
  const { rows, loading, error, more } = useReviewPage(guildId, status, ascending);
  const dates = dateFormatter(useLocale(), "application-row", { dateStyle: "medium", timeStyle: "short" });
  const SortIcon = ascending ? ArrowSmallUpIcon : ArrowSmallDownIcon;
  const loadMore = () => void fetchReviewPage(guildId, status, ascending, true);
  return <div className="applicationQueue">
    <Scroller key={String(ascending)} className="reviewScroll" onScroll={({ currentTarget: el }) => {
      if (more && !error && !loading && el.scrollHeight - el.scrollTop - el.clientHeight < 200) loadMore();
    }}>
      <div className="reviewTable">
        <table aria-label={t("tcvVXM")} aria-busy={loading}>
          <thead><tr>
            <th scope="col"><Text variant="body-sm/medium" color="interactive-text-default">{t("Es7n9c")}</Text></th>
            <th scope="col" aria-sort={ascending ? "ascending" : "descending"}>
              <button className="reviewSort wc-focus-ring" onClick={sort}>
                <Text tag="span" variant="body-sm/medium" color="none">{t(status === "SUBMITTED" ? "EZ5QWL" : "Z2L8V2")}</Text>
                <SortIcon size="custom" width={20} height={20} />
              </button>
            </th>
            <th scope="col"><span className="hiddenVisually">{t("x8Nn4M")}</span></th>
          </tr></thead>
          <tbody>
            {rows.map((entry) => <RequestRow key={entry.join_request_id} request={entry} selected={entry.join_request_id === selected} select={select} dates={dates} />)}
            {!rows.length && loading && <PendingRows />}
            {!rows.length && !loading && !error && <tr><td colSpan={3}><EmptyQueue status={status} /></td></tr>}
          </tbody>
        </table>
        {error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>}
        {(error || (more && (!loading || rows.length > 0))) && <Button variant="link" submitting={loading} onClick={loadMore}>{t(error ? "w3ND8L" : "ZDRyuq")}</Button>}
      </div>
    </Scroller>
    {request && <ApplicationDetails request={request} onSelect={select} onClose={() => select("")} />}
  </div>;
}
