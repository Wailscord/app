import { useId, useLayoutEffect, useRef, useState, type ReactNode, type SubmitEvent } from "react";
import { Button, Heading, Modal, SearchBar, Spinner, Text, TextInput, TextButton } from "@/components/common";
import { t, tx, type TagHandler } from "@/i18n";
import { ChevronSmallRightIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import { navigateToGuild, onRouteChange } from "@/router";
import { useAccountSecurityGeneration } from "@/stores/accountSecurity";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { invitedSchool, lookupStudentHub, studentHubError, type HubLookup, type InvitedSchool } from "@/stores/actions/studentHubs";
import { on } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { guildIconURL } from "@/utils/cdn";
import { fuzzy } from "@/utils/fuzzy";
import { openModal } from "@/views/menus/shared";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { guildAcronym } from "./ordering";
import "./studentHub.css";

type Props = { onClose: () => void; invite?: { guildId: string; code: string } };
type Selection = Extract<HubLookup, { kind: "select" }>;
type Step = { kind: "email" } | (HubLookup & { previous?: Selection }) | { kind: "done"; school: string };
const termsURL = "https://discord.com/terms", privacyURL = "https://discord.com/privacy";

let linkedHub: { invite?: Props["invite"]; close(): void } | undefined;

export function openStudentHub(guildId: string, code?: string) {
  linkedHub?.close();
  const invite = code ? { guildId, code } : undefined;
  const close = () => {
    if (linkedHub?.close !== close) return;
    linkedHub = undefined;
    off();
    remove();
  };
  const remove = openModal(() => <StudentHubModal invite={invite} onClose={close} />);
  const off = onRouteChange(close);
  linkedHub = { invite, close };
}

on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => linkedHub?.close());
on<{ code: string }>("INVITE_DELETE", ({ code }) => { if (code && linkedHub?.invite?.code === code) linkedHub.close(); });

export function StudentHubModal({ onClose, invite }: Props) {
  const generation = useAccountSecurityGeneration();
  const [opened] = useState(generation);
  const hidden = useStreamerMode(hidePersonalInformation);
  const signedIn = useUserStore((s) => !!s.currentUserId && !!s.authSession);
  const connected = useLurkingStore((s) => s.connected);
  useLayoutEffect(() => { if (opened !== generation) onClose(); }, [opened, generation, onClose]);
  if (opened !== generation) return null;
  if (hidden || !signedIn || !connected) return <Modal title={t("8vmKO0")} size="small" onClose={onClose}>
    <Text>{t(hidden ? "Br1ls3" : "+gWbn7")}</Text>
  </Modal>;
  return <Enrollment onClose={onClose} invite={invite} />;
}

interface PickerProps {
  step: Selection;
  busy: string;
  error: string;
  waitlist(): void;
  select(school: Selection["schools"][number]): void;
  onClosing(): void;
  onClose(): void;
}

function SchoolPicker({ step, busy, error, waitlist, select, ...modal }: PickerProps) {
  const [query, setQuery] = useState("");
  const link: TagHandler = (children, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover wc-focus-ring"
    disabled={!!busy} onClick={waitlist}>{children}</button>;
  const needle = query.trim().toLowerCase();
  const matches = needle ? step.schools.filter(({ name }) => fuzzy(needle, name.toLowerCase())) : step.schools;
  return <Modal {...modal} title={t("mOMeiR")} subtitle={tx("dZeiTJ", { $link: link })}>
    <SearchBar query={query} onChange={(text) => { if (!busy) setQuery(text); }} autoFocus placeholder={t("5h0QOP")} />
    {error && <Text variant="body-xs/normal" color="text-feedback-critical" role="alert">{error}</Text>}
    <div className="studentHubSchools scroller-base scroller-thin">
      {matches.length === 0 && <div className="studentHubEmpty">
        <Heading variant="heading-xl/semibold">{t("1eUrDc")}</Heading>
        <Text>{tx("flgDKM", { $link: link })}</Text>
      </div>}
      {matches.map((school) => {
        const src = guildIconURL(school, 40);
        return <button key={school.id} type="button" className="studentHubSchool wc-focus-ring" disabled={!!busy}
          onClick={() => select(school)}>
          {src ? <img className="studentHubIcon" alt="" src={src} /> : <span aria-hidden className="studentHubIcon">{guildAcronym(school.name).slice(0, 4)}</span>}
          <Text tag="span" variant="body-md/semibold">{school.name}</Text>
          {busy === school.id ? <Spinner type="pulsingEllipsis" aria-label={t("pfChQr")} /> : <ChevronSmallRightIcon size="md" />}
        </button>;
      })}
    </div>
  </Modal>;
}

function useEnrollmentRequest(invite?: Props["invite"]) {
  const active = useRef(false);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [session] = useState(() => privatePanelSession(() =>
    active.current && (!invite || linkedHub?.invite === invite) && !hidePersonalInformation(useStreamerMode.getState())));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const pending = useRef(false);

  async function run<T>(action: string, request: () => Promise<T>, accept: (result: T) => void) {
    if (pending.current || !active.current) return;
    pending.current = true;
    setBusy(action);
    setError("");
    try {
      const result = await request();
      session.assertCurrent();
      accept(result);
    } catch (reason) {
      if (active.current && !(reason instanceof DOMException && reason.name === "AbortError")) {
        setError(studentHubError(reason, action === "email" || action === "verify" ? action : "other"));
      }
    } finally {
      pending.current = false;
      if (active.current) setBusy("");
    }
  }

  return { session, run, active, error, setError, busy };
}

function Enrollment({ onClose, invite }: Props) {
  const { session, run, active, error, setError, busy } = useEnrollmentRequest(invite);
  const [school, setSchool] = useState<InvitedSchool | null | undefined>(invite ? null : undefined);
  useLayoutEffect(() => {
    if (invite) void run("invite", () => invitedSchool(session, invite.guildId, invite.code), setSchool);
  }, [invite, session]);
  const [step, setStep] = useState<Step>({ kind: "email" });
  const [email, setEmail] = useState("");
  const [value, setValue] = useState("");
  const [resent, setResent] = useState(false);
  const formId = useId();

  function change(next: Step) {
    setStep(next);
    setError("");
    setValue("");
    setResent(false);
    if (next.kind === "done" || next.kind === "pin") setEmail("");
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step.kind === "email" && school !== null) void run("email", () => lookupStudentHub(session, email, school), change);
    if (step.kind === "waitlist") void run("signup", () => step.signup(value), (school) => change({ kind: "done", school }));
    if (step.kind === "pin") void run("verify", () => step.verify(value), (id) => {
      active.current = false;
      onClose();
      navigateToGuild(id);
    });
  }

  const modal = { className: "studentHubModal", onClose, onClosing: () => { active.current = false; } };
  if (school === null) return <Modal {...modal} size="small" title={t(error ? "kux01N" : "8vmKO0")}>
    {error ? <Text role="alert">{t("+qUJAj")}</Text> : <Spinner />}
  </Modal>;
  if (step.kind === "done") return <Modal {...modal} title={t("OaloU5")} subtitle={tx("Rs7MXJ", { school: step.school })}>
    <TextButton textVariant="body-sm/medium" autoFocus onClick={() => change({ kind: "email" })}>{t("Zg63h4")}</TextButton>
  </Modal>;

  if (step.kind === "select") return <SchoolPicker {...modal} step={step} error={error} busy={busy}
    waitlist={() => change({ kind: "waitlist", signup: step.signup, previous: step })}
    select={(school) => void run(school.id, school.select, change)} />;

  let subtitle: ReactNode;
  if (step.kind === "waitlist") subtitle = t("/4y6ox");
  if (step.kind === "pin") subtitle = tx("b+W0oq", {
    email: step.email,
    $link: (children, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover wc-focus-ring" disabled={!!busy}
      onClick={() => void run("resend", step.resend, () => { setValue(""); setResent(true); })}>{children}</button>,
  });
  const isEmail = step.kind === "email", isPin = step.kind === "pin";
  const text = isEmail ? email : value;
  const footer = <>
    {step.kind === "waitlist" && <Button variant="secondary" disabled={!!busy} onClick={() => change(step.previous ?? { kind: "email" })}>{t("13/7kX")}</Button>}
    <Button type="submit" form={formId} submitting={!!busy && busy !== "resend"} disabled={!!busy || !text.trim()}>
      {t(isEmail ? "8vmKO0" : isPin ? "geKm7t" : "PDsYAo")}
    </Button>
  </>;
  const title = isEmail && school ? t("4T4+p1", { guildName: school.name, count: school.count ?? 0 }) :
    t(isEmail ? "H1jCHH" : isPin ? "SJ3Lxc" : "2FNWBG");
  return <Modal {...modal} title={title} subtitle={subtitle} footer={footer}>
    <form key={step.kind} id={formId} onSubmit={submit} autoComplete="off" noValidate>
      <TextInput autoFocus label={t(isEmail ? "kmCxkf" : isPin ? "rpWT1s" : "L+AfJr")} value={text}
        placeholder={isEmail ? t("ImAOh5") : isPin ? undefined : t("Y1btJd")} type={isEmail ? "email" : isPin ? "password" : "text"}
        autoComplete={isPin ? "one-time-code" : "off"} autoCapitalize="off" autoCorrect="off" spellCheck={false} readOnly={!!busy}
        onChange={(input) => { (isEmail ? setEmail : setValue)(input); setError(""); setResent(false); }} error={error} />
      {isEmail && <Text className="studentHubTerms" variant="body-xs/normal" color="text-muted">{tx("cgT481", {
        termsURL, privacyURL, $link: (children, key, href) => <a key={key} {...contentLink(href)}>{children}</a>,
      })}</Text>}
      {resent && !busy && !error && <Text variant="body-xs/normal" color="text-feedback-positive" role="status">{t("84yeoz")}</Text>}
    </form>
  </Modal>;
}
