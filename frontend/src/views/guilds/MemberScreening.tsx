import { useEffect, useState, type ReactElement } from "react";
import { Anchor, Button, Checkbox, ConfirmModal, Heading, Modal, RadioGroup, Text, TextArea, TextInput, Tooltip } from "@/components/common";
import { t, tx } from "@/i18n";
import { navigate, navigateToGuild } from "@/router";
import { isJoinedGuild } from "@/stores/guild";
import { CheckmarkLargeIcon, EnvelopeIcon, HourglassIcon, ListViewIcon, MobilePhoneIcon, XSmallBoldIcon } from "@/icons";
import { guildIconURL, guildSplashURL } from "@/utils/cdn";
import { resendVerificationEmail } from "@/stores/actions/account";
import { VerificationDialog } from "@/views/settings/ResendVerification";
import { useCurrentUser, useGuild, useGuildStore, useMember } from "@/stores";
import {
  changeApplication, fetchScreening, loadApplicationGuilds, submitScreening,
  useScreeningStore, validResponse, verificationRequirement,
  type ApplicationGuild, type ApplicationStatus, type ScreeningAnswer, type ScreeningField, type ScreeningForm,
} from "@/stores/actions/memberScreening";
import { DiscordAPIError } from "@/stores/actions/messages";
import { openAlert } from "@/views/menus/alert";
import { ApplicationDialog, RejectionReason, useReapplication } from "./ApplicationActions";
import { GuildArt, GuildCounts } from "./Community";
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
  return <div className="memberScreening-bar" role="status">
    <div className="memberScreening-message">
      <Text variant="body-md/semibold">{message}</Text>
      {review?.state === "SUBMITTED" && <Text variant="body-sm/normal" color="text-subtle">{t("FdsK4h")}</Text>}
    </div>
    {!waiting && <Button variant={review ? "secondary" : "brand"} disabled={busy} submitting={!review && busy} onClick={show}>{label}</Button>}
    {modal}
  </div>;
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

interface FormProps {
  guild: ApplicationGuild | string;
  userId: string;
  external?: boolean;
  close: () => void;
}

function useScreeningForm(guildId: string, userId: string, close: () => void) {
  const sending = useScreeningStore((s) => s.busy.has(guildId));
  const [form, setForm] = useState<ScreeningForm>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    void fetchScreening(guildId, userId).then((result) => {
      if (active) setForm(result);
    }, (reason) => {
      if (active) setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => { active = false; };
  }, [guildId, userId, attempt]);

  async function submit() {
    if (!form || sending) return;
    setError("");
    try {
      await submitScreening(guildId, userId, form);
      close();
    } catch (reason) {
      if (reason instanceof DiscordAPIError && reason.status === 403) setError(t("8T1rxN"));
      else if (reason instanceof DiscordAPIError && reason.status === 429) {
        setError(t("yjpDQ3"));
        openAlert({ title: t("MmIrpf"), body: t("yjpDQ3"), confirmText: t("XNGT1O") });
      }
      else if (reason instanceof DiscordAPIError && reason.body.errors && typeof reason.body.errors === "object" &&
          ("version" in reason.body.errors || "form_fields" in reason.body.errors)) setError(t("PD09Sl"));
      else setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  return { form, setForm, error, sending, submit, retry: () => setAttempt(attempt + 1) };
}

function ScreeningEmail({ userId }: { userId: string }) {
  const [state, setState] = useState<"ready" | "pending" | "sent" | "resend" | "error">("ready");
  useEffect(() => {
    if (state !== "sent") return;
    const timer = setTimeout(() => setState("resend"), 2000);
    return () => clearTimeout(timer);
  }, [state]);
  async function send() {
    setState("pending");
    try { await resendVerificationEmail(userId); setState("sent"); }
    catch (error) { setState(error instanceof DOMException && error.name === "AbortError" ? "ready" : "error"); }
  }
  if (state === "sent") return <Text role="status" color="text-feedback-positive">{t("H3Q7U8")}</Text>;
  return <>
    <Button size="small" onClick={send} disabled={state === "pending"} submitting={state === "pending"}>{t(state === "resend" ? "WnX4J2" : "13ofGu")}</Button>
    {state === "error" && <Text className="memberScreening-emailError" role="alert" color="text-feedback-critical">{t("XcrQN5")}</Text>}
  </>;
}

function ScreeningModal({ guild: target, userId, external, close }: FormProps) {
  const guildId = typeof target === "string" ? target : target.id;
  const guild = typeof target === "string" ? undefined : target;
  const { form, setForm, error, sending, submit, retry } = useScreeningForm(guildId, userId, close);
  const [confirm, setConfirm] = useState(false);
  const user = useCurrentUser();
  const requirement = user && verificationRequirement(user, guild?.verification_level);
  const [action, setAction] = useState<"phone" | "claim">();
  const fields = form?.form_fields;
  const manual = fields?.some((field) => field.field_type !== "TERMS");
  const unsupported = fields?.find((field) => field.required &&
    !["TERMS", "MULTIPLE_CHOICE", "TEXT_INPUT", "PARAGRAPH"].includes(field.field_type));
  const claim = requirement === "claim";
  const valid = !requirement && fields?.every(validResponse);
  const missingTerms = fields?.some((field) => field.field_type === "TERMS" && !validResponse(field));

  function onClosing() {
    if (fields?.some((field) => field.field_type !== "TERMS" && field.response != null && field.response !== "")) {
      setConfirm(true);
      return false;
    }
  }

  return <>
    <Modal size="xxl" aria-label={guild?.name ?? t("r8/DT+")} className="memberScreening-modal" onClosing={onClosing} onClose={close} dismissable={!sending}>
      <aside className="memberScreening-sidebar">
        {guild && <div className="memberScreening-profile">
          <GuildArt guild={guild} fallback />
          <Text variant="body-md/semibold" color="text-strong" lineClamp={1}>{guild.name}</Text>
          <Text variant="body-sm/normal" lineClamp={3}>{guild.description || form?.description}</Text>
          <GuildCounts guild={guild} />
        </div>}
      </aside>
      <div className="memberScreening-main">
        <div className="memberScreening-questions scroller-base scroller-thin">
          {form ? <>
            {claim ? <div>
              <Heading variant="heading-xl/semibold">{t(manual && external ? "qQYF6z" : "MhcDLz")}</Heading>
              <Text variant="body-sm/normal">{t("gP/vPe")}</Text>
            </div> : <div>
              <Heading variant="heading-xxl/medium">{manual && guild ? tx("cgX47Z", { guildName: guild.name }) : t("DrEEC8")}</Heading>
              <Text variant="body-sm/normal">{t(manual ? "3smSPP" : "7D3C5p")}</Text>
            </div>}
            {!claim && requirement && user && <div className="memberScreening-verify">
              {requirement === "phone" ? <MobilePhoneIcon size="md" /> : <EnvelopeIcon size="md" />}
              <div>
                <Text variant="body-md/semibold">{t(requirement === "phone" ? "woMjLV" : "c6EUJI")}</Text>
                <Text variant="body-xs/normal" color="text-subtle">{t("jMh+TY")}</Text>
              </div>
              {requirement === "phone" ? <Button size="small" onClick={() => setAction("phone")}>{t("13ofGu")}</Button> :
                <ScreeningEmail key={user.email} userId={userId} />}
            </div>}
            {unsupported && <Text role="alert">{unsupported.label}</Text>}
            {!claim && !unsupported && form.form_fields.map((field, index) => <Question key={index} field={field} disabled={sending} change={(response) => {
              const next = form.form_fields.slice();
              next[index] = { ...field, response };
              setForm({ ...form, form_fields: next });
            }} />)}
          </> : !error && <Text role="status">{t("lfzt24")}</Text>}
        </div>
        <div className="memberScreening-footer">
          {unsupported ? <Anchor href={`https://discord.com/${external ? "member-verification" : "channels"}/${guildId}`}>{t("qsI+EH")}</Anchor>
            : !form && error ? <Button onClick={retry}>{t("w3ND8L")}</Button>
            : claim && form ? <Button onClick={() => setAction("claim")}>{t("fiNVin")}</Button>
            : <Tooltip shouldShow={!!manual && !requirement && !valid} text={t(missingTerms ? "PLNbh3" : "brWmV2")} labelChild={false}>
              <span><Button submitting={sending} disabled={!valid || sending} onClick={() => void submit()}>{t("geKm7t")}</Button></span>
            </Tooltip>}
          {error ? <Text role="alert" color="text-feedback-critical">{error}</Text>
            : manual && !claim && !unsupported && <div className="memberScreening-disclaimer">
              <Text variant="body-xs/normal">{t("+fPCTZ")}</Text>
              <Text variant="body-xs/normal">{t("VjgH0c")}</Text>
            </div>}
        </div>
      </div>
    </Modal>
    {action && <VerificationDialog action={action} onClose={() => setAction(undefined)} />}
    {confirm && <ConfirmModal title={t("8g514U")} confirmText={t("Xt+Uab")} cancelText={t("ETE/oC")}
      onConfirm={close} onClose={() => setConfirm(false)} />}
  </>;
}

export function Question({ field, disabled, change }: { field: ScreeningField; disabled: boolean; change: (answer: ScreeningAnswer) => void }) {
  const { field_type, response, required, label } = field;
  const title = required ? label : `${label} (${t("5C107K")})`;
  switch (field_type) {
    case "TERMS": return <div className="memberScreening-field">
      <Text variant="body-md/semibold" color="text-strong">{title}</Text>
      <ol className="memberScreening-rules">{field.values?.map((rule, index) => <li key={index}><Text>{rule}</Text></li>)}</ol>
      <Checkbox checked={response === true} onChange={change} disabled={disabled}>{t("2EXfGJ")}</Checkbox>
    </div>;
    case "MULTIPLE_CHOICE": return <div className="memberScreening-field">
      <Text variant="body-md/semibold" color="text-strong">{title}</Text>
      <RadioGroup aria-label={title} options={(field.choices ?? []).map((choice, index) => ({ label: choice, value: String(index) }))}
        value={response == null ? null : String(response)} onChange={(value) => change(Number(value))} disabled={disabled} />
    </div>;
    case "PARAGRAPH":
    case "TEXT_INPUT": {
      const props = { label: title, value: typeof response === "string" ? response : "", placeholder: t("Sqn+Wh"), required, disabled, onChange: change };
      return field_type === "PARAGRAPH" ? <TextArea {...props} maxLength={1000} showCharacterCount autosize /> : <TextInput {...props} maxLength={150} />;
    }
    default: return <Text role="alert">{title}: This question isn't supported.</Text>;
  }
}
