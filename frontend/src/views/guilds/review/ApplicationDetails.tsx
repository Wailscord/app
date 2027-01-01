import { useId, useRef, useState, type ComponentType } from "react";
import { Avatar, Button, Modal, Scroller, Text, TextArea, TextInput, Tooltip, useEscapeLayer, useRestoreFocus } from "@/components/common";
import { showActionError } from "@/views/menus/alert";
import { t } from "@/i18n";
import { BookCheckIcon, ChatIcon, CircleCheckIcon, CircleXIcon, HourglassIcon, XSmallIcon, type IconProps } from "@/icons";
import { channelPath, navigate } from "@/router";
import { getUser, isInterviewChannel, upsertUser, useChannel } from "@/stores";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import {
  canReviewApplications, decideApplication, openInterview, useApplicationHistory, useCanReviewApplications,
  useGuildFull, useReviewBusy, useReviewRequest, type ReviewRequest, type ReviewStatus,
} from "@/stores/actions/applicationReview";
import { dateFromId, formatDate, guildTagBadgeURL, userAvatarURL, userName, userTag } from "@/utils";
import "./applicationDetails.css";

interface DetailsProps {
  request: ReviewRequest;
  onSelect: (requestId: string) => void;
  onClose: () => void;
}

export function ApplicantTag({ user }: Pick<ReviewRequest, "user">) {
  const tag = user.primary_guild ?? user.clan;
  if (!tag?.identity_enabled || !tag.identity_guild_id || !tag.tag) return null;
  return <Text tag="span" className="applicationDetails-tag" variant="heading-sm/semibold">
    {tag.badge && <img width={16} height={16} alt="" src={guildTagBadgeURL(tag.identity_guild_id, tag.badge)} />}
    {tag.tag}
  </Text>;
}

export function openApplicant({ user, guild_id }: ReviewRequest) {
  if (!getUser(user.id)) upsertUser(user);
  openUserProfileModal(user.id, guild_id);
}

function ApplicantHeader({ request, onClose }: Pick<DetailsProps, "request" | "onClose">) {
  const { user } = request;
  return <header className="applicationDetails-header">
    <button type="button" className="applicationDetails-person wc-focus-ring" aria-label={t("uTre2y")} onClick={() => openApplicant(request)}>
      <Avatar size={48} src={userAvatarURL(user, false, 48)} aria-label={user.username} />
    </button>
    <div className="applicationDetails-names">
      <div className="applicationDetails-displayName">
        {user.global_name && <Text variant="body-lg/medium" lineClamp={1} className="applicationDetails-person" onClick={() => openApplicant(request)}>{user.global_name}</Text>}
        <ApplicantTag user={user} />
      </div>
      <Text variant="body-md/medium" lineClamp={1} className="applicationDetails-person" onClick={() => openApplicant(request)}>{userTag(user)}</Text>
    </div>
    <button type="button" className="applicationDetails-close wc-focus-ring" aria-label={t("ti7FrI")} autoFocus onClick={onClose}>
      <XSmallIcon size="md" />
    </button>
  </header>;
}

function statusLabel(status: ReviewStatus) {
  if (status === "APPROVED") return t("aURgY2");
  if (status === "REJECTED") return t("bSZkla");
  return t("4eQVBO");
}

function StatusIcon({ status, size }: { status: ReviewStatus; size: "sm" | "lg" }) {
  if (status === "APPROVED") return <CircleCheckIcon size={size} color="var(--status-positive-background)" secondaryColor="var(--status-positive-text)" />;
  if (status === "REJECTED") return <CircleXIcon size={size} color="var(--background-base-lower)" secondaryColor="var(--interactive-text-default)" />;
  return size === "lg" ? <HourglassIcon size="lg" color="var(--status-warning)" /> : null;
}

function ApplicationStatus({ request, busy, onInterview }: { request: ReviewRequest; busy: boolean; onInterview: () => void }) {
  const { application_status: status, actioned_at, actioned_by_user, rejection_reason } = request;
  const channel = useChannel(request.join_request_id);
  const pending = status === "SUBMITTED";
  const canOpen = pending || isInterviewChannel(channel);
  return <div className="applicationDetails-status">
    <StatusIcon status={status} size="lg" />
    <div className="applicationDetails-statusInfo" role="status">
      <Text variant="body-md/medium" color="text-strong">{pending ? t("Vr+7eO") : statusLabel(status)}</Text>
      {!pending && actioned_by_user && actioned_at && <div className="applicationDetails-actioned">
        <Text variant="body-sm/normal" color="text-muted">{t("qnimbL", { username: userName(actioned_by_user) })}</Text>
        <div className="applicationDetails-dot" />
        <Text variant="body-sm/normal" color="text-muted">{formatDate(dateFromId(actioned_at), "LL")}</Text>
      </div>}
      {status === "REJECTED" && rejection_reason && <Text variant="body-sm/normal" color="text-muted" selectable>
        {t("fU5PPM", { rejectionReason: rejection_reason })}
      </Text>}
    </div>
    {canOpen && <div className="applicationDetails-open">
      <Button variant="secondary" size="small" icon={ChatIcon} fullWidth disabled={busy} onClick={onInterview}>
        {pending ? t("rcqdhN") : t("2simqN")}
      </Button>
    </div>}
  </div>;
}

function RejectDialog({ request, busy, onClose }: Pick<DetailsProps, "request" | "onClose"> & { busy: boolean }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const title = t("mFP/qw");

  async function reject() {
    setError("");
    try {
      await decideApplication(request, "REJECTED", reason || undefined);
      onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : t("R0RpRX"));
    }
  }

  return <Modal title={title} size="small" dismissable={!busy} onClose={onClose} footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>
    <Button variant="danger" disabled={busy} submitting={busy} onClick={() => void reject()}>{t("hDtbsz")}</Button>
  </>}>
    <TextArea aria-label={title} value={reason} onChange={setReason} maxLength={160} autoFocus disabled={busy} error={error} />
  </Modal>;
}

interface DecisionProps {
  request: ReviewRequest;
  compact?: boolean;
}

export function ReviewDecisions({ request, compact = false }: DecisionProps) {
  const current = useReviewRequest(request.guild_id, request.join_request_id);
  if (current !== request || (compact && request.application_status !== "SUBMITTED")) return null;
  return <DecisionControls key={request.join_request_id} request={request} compact={compact} />;
}

function ReviewAction({ icon: Icon, label, disabled, onClick }: {
  icon: ComponentType<IconProps>;
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return <button type="button" className="applicationDetails-action wc-focus-ring" disabled={disabled} onClick={onClick}>
    <Icon size="refresh_sm" />
    <Text tag="span" variant="body-sm/normal" color="none">{label}</Text>
  </button>;
}

function DecisionControls({ request, compact }: DecisionProps) {
  const controls = useRef<HTMLDivElement>(null);
  const [rejecting, setRejecting] = useState<ReviewRequest>();
  const busy = useReviewBusy(request.guild_id, request.join_request_id);
  const full = useGuildFull(request.guild_id);
  const pending = request.application_status === "SUBMITTED";

  async function act(action: "APPROVED" | "INTERVIEW") {
    try {
      if (action === "APPROVED") {
        await decideApplication(request, action);
      } else {
        const channelId = await openInterview(request);
        if (controls.current && canReviewApplications(request.guild_id)) navigate(channelPath(null, channelId));
      }
    } catch (error) {
      if (controls.current) showActionError(error);
    }
  }

  const approval = pending && (compact
    ? <Button variant="success" size="small" disabled={busy || full} submitting={busy} onClick={() => void act("APPROVED")}>{t("BzjDQJ")}</Button>
    : <ReviewAction icon={CircleCheckIcon} label={t("BzjDQJ")} disabled={busy || full} onClick={() => void act("APPROVED")} />);

  return <div ref={controls} className="applicationDecisions">
    {!compact && (!pending || request.interview_channel_id) &&
      <ApplicationStatus request={request} busy={busy} onInterview={() => void act("INTERVIEW")} />}
    {pending && <div className={compact ? "applicationDecisions-compact" : "applicationDetails-actions"} aria-busy={busy}>
      {full ? <Tooltip text={t("cdPGbE")}>
        <span tabIndex={0} className="applicationDecisions-full wc-focus-ring">{approval}</span>
      </Tooltip> : approval}
      {compact
        ? <Button variant="danger" size="small" disabled={busy} onClick={() => setRejecting(request)}>{t("hDtbsz")}</Button>
        : <ReviewAction icon={CircleXIcon} label={t("hDtbsz")} disabled={busy} onClick={() => setRejecting(request)} />}
      {!compact && !request.interview_channel_id &&
        <ReviewAction icon={ChatIcon} label={t("KQeYoC")} disabled={busy} onClick={() => void act("INTERVIEW")} />}
    </div>}
    {pending && rejecting === request && <RejectDialog request={request} busy={busy} onClose={() => setRejecting(undefined)} />}
  </div>;
}

export function ReviewAnswers({ request, interview = false }: { request: ReviewRequest; interview?: boolean }) {
  const id = useId();
  return <div className="applicationAnswers">
    {request.form_responses?.map(({ field_type, label, response, choices }, index) => {
      if (field_type === "TERMS") {
        if (interview) return null;
        return <div className="applicationAnswers-terms" key={index}>
          <BookCheckIcon size="xs" />
          <Text variant="body-sm/medium">{t("2xbmoG")}</Text>
          {response === true ? <CircleCheckIcon size="sm" color="var(--green-360)" secondaryColor="var(--white)" aria-label={t("p89ACt")} />
            : <CircleXIcon size="sm" color="var(--text-feedback-critical)" secondaryColor="var(--white)" aria-label={t("gm1Vej")} />}
        </div>;
      }
      if (field_type !== "TEXT_INPUT" && field_type !== "PARAGRAPH" && field_type !== "MULTIPLE_CHOICE") return null;
      const fieldId = `${id}-${index}`;
      return <div key={index} className="applicationAnswers-question">
        <Text tag="label" htmlFor={fieldId} variant="body-sm/medium" color="text-muted">{label}</Text>
        {field_type === "MULTIPLE_CHOICE"
          ? <TextInput id={fieldId} value={typeof response === "number" ? choices?.[response] ?? "" : ""} disabled />
          : <TextArea id={fieldId} value={typeof response === "string" ? response : ""} autosize={field_type === "PARAGRAPH"} disabled />}
      </div>;
    })}
  </div>;
}

function ApplicationHistory({ request, onSelect }: Pick<DetailsProps, "request" | "onSelect">) {
  const { history, loading, error, retry } = useApplicationHistory(request);
  if (!history.length && !loading && !error) return null;
  return <>
    <Text tag="h3" className="applicationDetails-label" variant="body-sm/medium" color="text-muted">{t("hxa+G3")}</Text>
    <div className="applicationDetails-info" aria-busy={loading}>
      {history.map((entry) => <button key={entry.join_request_id} type="button" className="applicationDetails-row wc-focus-ring" onClick={() => onSelect(entry.join_request_id)}>
        <Text tag="span" variant="body-sm/normal">{formatDate(entry.created_at, "LL")}</Text>
        <span className="hiddenVisually">{statusLabel(entry.application_status)}</span>
        <StatusIcon status={entry.application_status} size="sm" />
      </button>)}
      {loading && <Text className="applicationDetails-row" role="status" variant="body-sm/normal">{t("lfzt24")}</Text>}
      {error && <div className="applicationDetails-row">
        <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{error}</Text>
        <Button size="small" variant="secondary" onClick={retry} disabled={loading}>{t("w3ND8L")}</Button>
      </div>}
    </div>
  </>;
}

export function ApplicationDetails({ request, onSelect, onClose }: DetailsProps) {
  const allowed = useCanReviewApplications(request.guild_id);
  const busy = useReviewBusy(request.guild_id, request.join_request_id);
  useRestoreFocus();
  useEscapeLayer(() => { if (!busy) onClose(); }, allowed);
  if (!allowed) return null;
  return <section className="applicationDetails" aria-label={t("nqrK8X")}>
    <Scroller key={request.join_request_id}>
      <div className="applicationDetails-inner">
        <div className="applicationDetails-card">
          <ApplicantHeader request={request} onClose={onClose} />
          <ReviewDecisions request={request} />
        </div>
        <div className="applicationDetails-card applicationDetails-responses">
          <ReviewAnswers request={request} />
          <Text tag="h3" className="applicationDetails-label" variant="body-sm/medium" color="text-muted">{t("ldCE/p")}</Text>
          <div className="applicationDetails-info">
            <Text className="applicationDetails-row" variant="body-sm/normal">
              <span>{t("SaDIpL")}</span><span>{formatDate(dateFromId(request.user.id), "LL")}</span>
            </Text>
            <Text className="applicationDetails-row" variant="body-sm/normal">
              <span>{t("Vt4cn+")}</span><span>{formatDate(request.created_at, "LL")}</span>
            </Text>
          </div>
          <ApplicationHistory request={request} onSelect={onSelect} />
        </div>
      </div>
    </Scroller>
  </section>;
}
