import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Anchor, Button, Checkbox, ConfirmModal, Heading, Modal, RadioGroup, Text, TextArea, TextButton, TextInput, Tooltip } from "@/components/common";
import type { CurrentUser } from "@/discord/types";
import { t, tx } from "@/i18n";
import { CircleCheckIcon, EnvelopeIcon, MobilePhoneIcon, type IconProps } from "@/icons";
import { Markdown, parseGuildEvent } from "@/markdown";
import { createAccountCredentialsSession, credentialFieldError } from "@/stores/accountCredentials";
import { resendVerificationEmail } from "@/stores/actions/account";
import { fetchGuildProfile, type GuildProfile } from "@/stores/actions/guilds";
import {
  fetchScreening, needsManualReview, submitScreening, useScreeningStore, validResponse, verificationRequirement,
  type ApplicationGuild, type ScreeningAnswer, type ScreeningField, type ScreeningForm,
} from "@/stores/actions/memberScreening";
import { DiscordAPIError } from "@/stores/actions/messages";
import { refreshed } from "@/stores/copyRefresh";
import { isJoinedGuild } from "@/stores/guild";
import { useCurrentUser } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { openAlert } from "@/views/menus/alert";
import { VerificationDialog } from "@/views/settings/ResendVerification";
import { GuildArt, GuildCounts } from "./Community";
import { FadingScroller } from "./FadingScroller";
import { ProfileDetails } from "./ProfileDetails";
import "./serverProfile.css";
import "./memberScreening.css";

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

function VerifyEmail({ userId }: { userId: string }) {
  const [state, setState] = useState<"ready" | "pending" | "sent" | "resend">("ready");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (state !== "sent") return;
    const timer = setTimeout(() => setState("resend"), 2000);
    return () => clearTimeout(timer);
  }, [state]);
  async function send() {
    setState("pending");
    setFailed(false);
    try { await resendVerificationEmail(userId); setState("sent"); }
    catch (error) {
      setFailed(!(error instanceof DOMException && error.name === "AbortError"));
      setState("ready");
    }
  }
  if (state === "sent") return <Text role="status" variant="body-sm/normal" color="text-feedback-positive" className="memberScreening-sent">{t(refreshed("H3Q7U8", "A5I8Zo"))}</Text>;
  return <>
    {failed && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{t("XcrQN5")}</Text>}
    <Button size="small" onClick={send} submitting={state === "pending"}>{t(state === "resend" ? "WnX4J2" : "13ofGu")}</Button>
  </>;
}

function Requirement({ icon: Icon, text, met, children }: { icon: ComponentType<IconProps>; text: string; met: boolean; children: ReactNode }) {
  return <div>
    <div className="memberScreening-requirement">
      <Icon size="custom" width={20} height={20} color="var(--interactive-text-default)" />
      <Text>{text}</Text>
      {met ? <CircleCheckIcon size="md" color="var(--green-360)" secondaryColor="var(--white)" /> : children}
    </div>
    <Text variant="body-xs/normal" className="memberScreening-footnote">{t("jMh+TY")}</Text>
  </div>;
}

function AccountCheck({ kind, met, userId, verifyPhone }: { kind: "phone" | "email"; met: boolean; userId: string; verifyPhone(): void }) {
  return kind === "phone" ? <Requirement icon={MobilePhoneIcon} text={t(met ? "WWzQta" : "woMjLV")} met={met}><Button size="small" onClick={verifyPhone}>{t("13ofGu")}</Button></Requirement>
    : <Requirement icon={EnvelopeIcon} text={t(met ? "qY1jHN" : "c6EUJI")} met={met}><VerifyEmail userId={userId} /></Requirement>;
}

interface ClaimState { email: string; password: string; error?: unknown; busy: boolean }
function useClaim(userId: string, claimed: () => void) {
  const [state, setState] = useState<ClaimState>({ email: "", password: "", busy: false });
  const patch = (next: Partial<ClaimState>) => setState((prior) => ({ ...prior, ...next }));
  async function submit() {
    patch({ busy: true, error: undefined });
    const session = createAccountCredentialsSession(userId);
    try {
      await session.claim(state.email, state.password);
      patch({ password: "" });
      claimed();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) patch({ error });
    } finally {
      session.close();
      patch({ busy: false });
    }
  }
  return { ...state, patch, submit };
}

function ClaimStep({ claim, apply }: { claim: ReturnType<typeof useClaim>; apply: boolean }) {
  const { email, password, error, patch } = claim;
  const emailError = credentialFieldError(error, "email"), passwordError = credentialFieldError(error, "password");
  return <div className="memberScreening-claim">
    <img className="memberScreening-art" src={assetURL("138ad5b31e172be7.svg")} alt={t("ewGfjv")} />
    <Heading variant="heading-xl/semibold">{t(apply ? "qQYF6z" : "MhcDLz")}</Heading>
    <Text variant="body-sm/normal">{t("SPlaR/")}</Text>
    <hr />
    <TextInput label={t("dI4d4S")} type="email" autoComplete="email" autoFocus value={email} error={emailError} onChange={(email) => patch({ email })} />
    <TextInput label={t("CIGa+7")} type="password" autoComplete="new-password" revealable value={password} error={passwordError} onChange={(password) => patch({ password })} />
    {error != null && !emailError && !passwordError && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{error instanceof Error ? error.message : String(error)}</Text>}
  </div>;
}

function ConfirmEmailStep({ userId, email }: { userId: string; email: string }) {
  const resend = () => void resendVerificationEmail(userId).catch((error: unknown) => console.warn("[screening] Could not resend the email", error));
  return <div className="memberScreening-claim">
    <img className="memberScreening-art" src={assetURL("733e8e16d7ff7288.svg")} alt={t("wNAblz")} />
    <Heading variant="heading-xl/semibold">{tx("v01XgL", { email })}</Heading>
    <Text variant="body-sm/normal">{t("/Hw5ad")}</Text>
    <div className="memberScreening-resend"><TextButton onClick={resend}>{t("MLk/mK")}</TextButton></div>
  </div>;
}

function Sidebar({ guildId, guild, description }: { guildId: string; guild?: ApplicationGuild; description?: string | null }) {
  const [profile, setProfile] = useState<GuildProfile>();
  const joined = isJoinedGuild(guildId);
  useEffect(() => {
    if (!joined) return;
    let active = true;
    fetchGuildProfile(guildId).then((result) => { if (active) setProfile(result); }, (error: unknown) => console.warn("[screening] Could not load the server profile", error));
    return () => { active = false; };
  }, [guildId, joined]);
  const brand = profile?.brand_color_primary;
  return <aside className="memberScreening-sidebar">
    <div className="memberScreening-gradient" style={brand ? { background: `linear-gradient(-45deg, var(--border-subtle), ${brand})` } : undefined} />
    {profile ? <div className="discovery-profile memberScreening-card"><ProfileDetails guild={profile} /></div> : guild && <div className="memberScreening-profile">
      <GuildArt guild={guild} fallback />
      <Text variant="body-md/semibold" color="text-strong" lineClamp={1}>{guild.name}</Text>
      <Text variant="body-sm/normal" lineClamp={3}>{guild.description || description}</Text>
      <GuildCounts guild={guild} />
    </div>}
  </aside>;
}

function FormStep({ form, guild, manual, disabled, check, change }: {
  form: ScreeningForm; guild?: ApplicationGuild; manual: boolean; disabled: boolean; check: ReactNode; change(form: ScreeningForm): void;
}) {
  const fields = form.form_fields;
  return <div className="memberScreening-form">
    <Heading variant="heading-xxl/medium">{manual && guild ? tx("cgX47Z", { guildName: guild.name }) : t("DrEEC8")}</Heading>
    <Text variant="body-sm/normal">{t(manual ? "3smSPP" : "7D3C5p")}</Text>
    {check}
    {fields.map((field, index) => <Question key={index} field={field} disabled={disabled} autoFocus={index === 0}
      change={(response) => change({ ...form, form_fields: fields.with(index, { ...field, response }) })} />)}
  </div>;
}

function useStep(user: CurrentUser) {
  const claimed = user.email != null || user.phone != null;
  const [step, setStep] = useState<"claim" | "confirm" | "form">(claimed ? "form" : "claim");
  const verified = !!user.verified;
  if (step === "confirm" && verified) setStep("form");
  return { step, setStep };
}

const supported = ["TERMS", "MULTIPLE_CHOICE", "TEXT_INPUT", "PARAGRAPH"];
interface FormProps { guild: ApplicationGuild | string; userId: string; external?: boolean; close: () => void }
export function ScreeningModal(props: FormProps) {
  const user = useCurrentUser();
  return user?.id === props.userId ? <ScreeningContent {...props} user={user} /> : null;
}

function ScreeningContent({ guild: target, user, external, close }: FormProps & { user: CurrentUser }) {
  const guildId = typeof target === "string" ? target : target.id;
  const guild = typeof target === "string" ? undefined : target;
  const { form, setForm, error, sending, submit, retry } = useScreeningForm(guildId, user.id, close);
  const { step, setStep } = useStep(user);
  const claim = useClaim(user.id, () => setStep("confirm"));
  const [confirm, setConfirm] = useState(false);
  const [phone, setPhone] = useState(false);
  const pending = verificationRequirement(user, guild?.verification_level);
  const initial = useRef(pending === "claim" ? undefined : pending);
  const fields = form?.form_fields, manual = !!form && needsManualReview(form);
  const kind = pending === "claim" ? undefined : pending ?? initial.current;
  const unsupported = fields?.find((field) => field.required && !supported.includes(field.field_type));
  const complete = !!fields?.every(validResponse), ready = complete && (manual || !pending);
  const missingTerms = fields?.some((field) => field.field_type === "TERMS" && !validResponse(field));
  function onClosing() {
    if (!fields?.some((field) => field.field_type !== "TERMS" && field.response != null && field.response !== "")) return;
    setConfirm(true);
    return false;
  }
  const footer = step === "claim" ? <>
    <Button submitting={claim.busy} disabled={!claim.email || !claim.password} onClick={() => void claim.submit()}>{t("PDTjLN")}</Button>
    <Text variant="body-xs/normal">{t("9GPiR6")}</Text>
  </> : step === "confirm" ? null : unsupported ? <Anchor href={`https://discord.com/${external ? "member-verification" : "channels"}/${guildId}`}>{t("qsI+EH")}</Anchor> : <>
    {!form && error ? <Button onClick={retry}>{t("w3ND8L")}</Button> : <Tooltip shouldShow={manual && !complete} text={t(missingTerms ? "PLNbh3" : "brWmV2")} labelChild={false}>
      <span><Button variant="success" submitting={sending} disabled={!ready} onClick={() => void submit()}>{t("geKm7t")}</Button></span>
    </Tooltip>}
    {error ? <Text role="alert" variant="body-xs/normal" color="text-feedback-critical">{error}</Text> : manual && <div className="memberScreening-disclaimer">
      <Text variant="body-xs/normal">{t("+fPCTZ")}</Text>
      <Text variant="body-xs/normal">{t("VjgH0c")}</Text>
    </div>}
  </>;
  return <>
    <Modal size="xxl" aria-label={guild?.name ?? t("r8/DT+")} className="memberScreening-modal" onClosing={onClosing} onClose={close} dismissable={!sending}>
      <Sidebar guildId={guildId} guild={guild} description={form?.description} />
      <div className="memberScreening-main">
        <FadingScroller className="memberScreening-questions scroller-base scroller-thin">
          {step === "claim" ? <ClaimStep claim={claim} apply={manual && !!external} /> : step === "confirm" ? <ConfirmEmailStep userId={user.id} email={claim.email} /> :
            unsupported ? <Text role="alert">{unsupported.label}</Text> : form ? <FormStep form={form} guild={guild} manual={manual} disabled={sending} change={setForm}
              check={!manual && kind && <AccountCheck kind={kind} met={!pending} userId={user.id} verifyPhone={() => setPhone(true)} />} /> :
              !error && <Text role="status">{t("lfzt24")}</Text>}
        </FadingScroller>
        {footer && <div className="memberScreening-footer">{footer}</div>}
      </div>
    </Modal>
    {phone && <VerificationDialog action="phone" onClose={() => setPhone(false)} />}
    {confirm && <ConfirmModal title={t("8g514U")} confirmText={t("Xt+Uab")} cancelText={t("ETE/oC")} onConfirm={close} onClose={() => setConfirm(false)} />}
  </>;
}

function Terms({ rules }: { rules: readonly string[] }) {
  return <div className="memberScreening-rules">{rules.map((rule, index) => <div key={index}>
    <Text color="text-muted">{index + 1}.</Text>
    <Text className="memberScreening-rule"><Markdown nodes={parseGuildEvent(rule)} /></Text>
  </div>)}</div>;
}

export function Question({ field, disabled, autoFocus, change }: { field: ScreeningField; disabled: boolean; autoFocus?: boolean; change: (answer: ScreeningAnswer) => void }) {
  const { field_type, response, required, label } = field;
  const title = field_type === "TERMS" ? t(refreshed("Q8OFN+", "dzonkk")) : label;
  const question = (children: ReactNode) => <div className="memberScreening-field"><Text color="text-strong">{title}</Text>{children}</div>;
  const text = { "aria-label": title, value: typeof response === "string" ? response : "", placeholder: t("Sqn+Wh"), required, disabled, autoFocus, onChange: change };
  switch (field_type) {
    case "TERMS": return question(<><Terms rules={field.values ?? []} />
      <div className="memberScreening-agree"><Checkbox checked={response === true} onChange={change} disabled={disabled}>{t("2EXfGJ")}</Checkbox></div></>);
    case "MULTIPLE_CHOICE": return question(<RadioGroup aria-label={title} options={(field.choices ?? []).map((choice, index) => ({ label: choice, value: String(index) }))}
      value={response == null ? null : String(response)} onChange={(value) => change(Number(value))} disabled={disabled} />);
    case "PARAGRAPH": return question(<TextArea {...text} maxLength={1000} showCharacterCount autosize />);
    case "TEXT_INPUT": return question(<TextInput {...text} maxLength={150} />);
    default: return <Text role="alert">{title}: This question isn't supported.</Text>;
  }
}
