import { useState, type ReactElement } from "react";
import { Button, Text } from "@/components/common";
import { t } from "@/i18n";
import { navigate, navigateToGuild } from "@/router";
import { isJoinedGuild } from "@/stores/guild";
import { CheckmarkLargeIcon, HourglassIcon, ListViewIcon, XSmallBoldIcon } from "@/icons";
import { guildIconURL, guildSplashURL } from "@/utils/cdn";
import { useCurrentUser, useGuild, useGuildStore, useMember } from "@/stores";
import { changeApplication, loadApplicationGuilds, useScreeningStore, type ApplicationGuild, type ApplicationStatus } from "@/stores/actions/memberScreening";
import { ChatBlocker } from "@/views/composer/ChatBlocker";
import { ApplicationDialog, RejectionReason, useReapplication } from "./ApplicationActions";
import { ScreeningModal } from "./ScreeningModal";
import "./memberScreening.css";

export function MemberScreening({ guildId, noticeFallback }: { guildId: string; noticeFallback?: ReactElement }) {
  const user = useCurrentUser();
  const member = useMember(guildId, user?.id);
  const guild = useGuild(guildId);
  const unavailable = useGuildStore((store) => store.unavailable.has(guildId));
  const request = useScreeningStore((store) => store.requests.get(guildId));
  const busy = useScreeningStore((store) => store.busy.has(guildId));
  const [dialog, setDialog] = useState<"form" | ApplicationStatus>();
  if (!member?.pending || !user) return noticeFallback ?? null;
  if (!guild || unavailable) return noticeFallback ?? <Text className="memberScreening-bar" role="alert">{t("RW4lJz")}</Text>;
  const close = () => setDialog(undefined);
  const open = () => setDialog("form");
  const review = request && request.state !== "STARTED" ? request : undefined;
  const rejected = review?.state === "REJECTED";
  const waiting = review?.state === "waiting" || review?.state === "APPROVED";
  const claim = !!noticeFallback && user.email == null && user.phone == null;
  const message = review ? t(review.state === "APPROVED" ? "WXHcq5" : waiting ? "qv5o56" : rejected ? "lk30cY" : "5iLvSx")
    : t(claim ? "f+Zaol" : noticeFallback ? "G5YKXP" : "rEBKvg");
  const label = t(review ? rejected ? "8RrsHr" : "mqtdmQ" : claim ? "fiNVin" : "r8/DT+");
  const show = () => review ? setDialog(review) : open();
  const modal = review ? dialog === review && <ApplicationDialog guild={guild} userId={user.id} request={review} pendingMember close={close} reopen={open} />
    : dialog === "form" && <ScreeningModal key={request?.id} guild={guild} userId={user.id} close={close} />;
  if (noticeFallback) {
    const visible = claim ? !review && guild.features.includes("MEMBER_VERIFICATION_GATE_ENABLED") : !guild.features.includes("GUILD_ONBOARDING");
    return <>
      {visible ? <div className={`notice_notice ${claim ? "notice_colorDanger" : "notice_colorInfo"}`} role="status">
        {!claim && guild.icon && <img className="memberScreening-noticeIcon" alt="" src={guildIconURL(guild, 24)} />}
        {message}
        {!waiting && <button className="notice_button wc-focus-ring" disabled={busy} onClick={show}>{label}</button>}
      </div> : noticeFallback}
      {modal}
    </>;
  }
  return <>
    <ChatBlocker title={message} subtitle={review?.state === "SUBMITTED" && t("FdsK4h")}>
      {!waiting && <Button size="small" variant={review ? "secondary" : "brand"} disabled={busy} submitting={!review && busy} onClick={show}>{label}</Button>}
    </ChatBlocker>
    {modal}
  </>;
}

export function ApplicationPage({ guildId }: { guildId: string }) {
  const request = useScreeningStore((s) => s.requests.get(guildId));
  const prompt = useScreeningStore((s) => s.prompt);
  const guild = useScreeningStore((s) => s.guilds.get(guildId));
  const error = useScreeningStore((s) => s.error);
  const user = useCurrentUser();
  const joined = useGuild(guildId);
  const member = useMember(guildId, user?.id);
  const splash = guild && guildSplashURL(guild);
  if (user && !request && prompt?.guildId === guildId && !isJoinedGuild(guildId)) {
    return <ScreeningModal guild={guild ?? joined ?? guildId} userId={user.id} external close={() => {
      if (useScreeningStore.getState().prompt === prompt && !useScreeningStore.getState().requests.has(guildId)) {
        navigate(prompt.returnTo, { replace: true });
      }
    }} />;
  }
  if (user && joined && isJoinedGuild(guildId) && member?.pending && (!request || request.state === "STARTED")) {
    return <ScreeningModal guild={joined} userId={user.id} close={() => navigateToGuild(guildId)} />;
  }
  return <div className="application-page">
    {splash && <><img className="application-splash" alt="" src={splash} /><div className="application-shade" /></>}
    {guild && user && request
      ? <ApplicationCard key={`${user.id}:${guildId}`} guild={guild} userId={user.id} request={request} />
      : <section className="application-card" role="status">
        <Text>{error || t("lfzt24")}</Text>
        {error && <Button onClick={() => void loadApplicationGuilds()}>{t("w3ND8L")}</Button>}
      </section>}
  </div>;
}

function ApplicationCard({ guild, userId, request }: { guild: ApplicationGuild; userId: string; request: ApplicationStatus }) {
  const busy = useScreeningStore((s) => s.busy.has(guild.id));
  const [form, setForm] = useState(false);
  const [confirm, setConfirm] = useState<ApplicationStatus>();
  const [error, setError] = useState("");
  const started = request.state === "STARTED";
  const rejected = request.state === "REJECTED";
  const reapply = useReapplication(guild.id, request);
  const closed = rejected && !reapply.loading && !reapply.error && !reapply.open;
  const approved = request.state === "APPROVED";
  const waiting = request.state === "waiting" || approved;
  const Icon = approved ? CheckmarkLargeIcon : started ? ListViewIcon : rejected ? XSmallBoldIcon : HourglassIcon;
  const title = waiting ? t(approved ? "WXHcq5" : "qv5o56")
    : t(started ? "f5Jaw7" : rejected ? "P+/gzA" : "0Qlu/6", { guildName: guild.name });

  async function change(action: "reapply" | "withdraw") {
    setError("");
    try {
      if (await changeApplication(guild.id, userId, request, action) && action === "reapply") setForm(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  return <section className="application-card" aria-labelledby="application-title">
    <div className="application-icon"><Icon size="md" /></div>
    <div className="application-status" role="status">
      <Text tag="h1" id="application-title" variant="heading-lg/semibold" color="text-strong">{title}</Text>
      {rejected && <RejectionReason reason={request.reason} />}
      {request.state === "SUBMITTED" && <Text variant="body-md/medium">{t("FdsK4h")}</Text>}
    </div>
    {!waiting && <div className={started ? "application-buttons" : "application-buttons application-row"}>
      {started && <Button fullWidth size="medium" variant="secondary" disabled={busy} onClick={() => setForm(true)}>{t("h3aGmv")}</Button>}
      {rejected && !closed && <Button fullWidth size="medium" variant="secondary" disabled={busy || reapply.loading} submitting={reapply.loading}
        onClick={reapply.error ? reapply.retry : () => void change("reapply")}>{t(reapply.error ? "w3ND8L" : "I1LYVk")}</Button>}
      <Button fullWidth size="medium" variant="danger" disabled={busy} onClick={() => closed ? void change("withdraw") : setConfirm(request)}>
        {t(started ? "OQFlFD" : "g9tK0o")}
      </Button>
    </div>}
    {(error || reapply.error) && <Text role="alert" color="text-feedback-critical">{error || reapply.error}</Text>}
    {started && form && <ScreeningModal key={request.id} guild={guild} userId={userId} external close={() => setForm(false)} />}
    {confirm === request && <ApplicationDialog guild={guild} userId={userId} request={request} close={() => setConfirm(undefined)} />}
  </section>;
}
